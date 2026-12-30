"""
BACnet IP Range Scanner — minimal FastAPI backend built directly on bacpypes3.

Two scan modes:
  - "broadcast": classic Who-Is directed broadcast, collects I-Am replies.
    Fast (one request for the whole range), but many firewalls/VPNs
    (Fortinet IPS/DPI, some full-tunnel setups) silently drop Who-Is
    broadcast (and even unicast Who-Is) as "scanning" traffic while still
    allowing normal point-to-point BACnet traffic through.
  - "unicast_sweep": probes every host in the range individually with a
    direct ReadProperty against the well-known wildcard device instance
    4194303 ("instance unknown" per the BACnet spec - a device receiving
    this addressed to it is expected to treat it as its own Device
    object). This is slower (one round trip per host) but works over
    connections where Who-Is is blocked, since it's indistinguishable
    from a normal property read.

Endpoints:
  POST /api/start   { local_address?: "192.168.2.50/24" }  -> starts local BACnet/IP stack
  POST /api/stop                                            -> stops it
  POST /api/scan     { subnet, timeout?, mode?, per_host_timeout?, concurrency? } -> scans and returns devices
  GET  /api/status                                          -> current proxy state
  GET  /                                                     -> serves the web UI (index.html)
"""
import asyncio
import atexit
import bisect
import collections
import errno
import functools
import hashlib
import uuid
import shutil
import sys
import threading
import datetime
import ipaddress
import random
import re
import subprocess
import json
import math
import os
import socket
import urllib.parse
import urllib.request
import time
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from fastapi import FastAPI, Form, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel

from bacpypes3.pdu import Address, IPv4Address
from bacpypes3.primitivedata import ObjectIdentifier
from bacpypes3.object import DeviceObject
from bacpypes3.ipv4.app import NormalApplication, ForeignApplication
from bacpypes3.apdu import WhoIsRequest, GetEventInformationRequest
from bacpypes3.service.device import WhoIsFuture

import bacnet_core as bc
import nabe_ur as nur
from bacnet_core import COMM_ERRORS
import nabe_modbus as nm
import nabe_fabrikk as nf
import nabe_kobler as nk
import nabe_mbus as nmu
import nabe_sok
import nabe_annet
import nabe_engelsk
import nabe_folg
import nabe_historie
import nabe_kontakt
import nabe_punktminne
import nabo_bog
import nabu_laas
import nabu_px
import nabu_fasit
import nabu_laert
import nabe_knx as nkx
import nabe_nyhetsbrev
from bacpypes3.apdu import ErrorRejectAbortNack, ErrorPDU, RejectPDU, AbortPDU



def _uten_nan(x):
    """The same, with nothing where a number was not one."""
    if isinstance(x, float):
        return x if math.isfinite(x) else None
    if isinstance(x, dict):
        return {k: _uten_nan(v) for k, v in x.items()}
    return [_uten_nan(v) for v in x] if isinstance(x, (list, tuple)) else x


class TryggJSON(JSONResponse):
    """JSON has no word for infinity. Whatever a device or a calculation comes up with, the rest of the answer is to arrive."""

    def render(self, content) -> bytes:
        if SPRAAK_VAR.get() == "en":
            content = nabe_engelsk.svar(content)
        try:
            return super().render(content)
        except ValueError:
            return super().render(_uten_nan(content))


app = FastAPI(title="NABE", default_response_class=TryggJSON)
# app.js and the page are 700 kB of text and compress to about a fifth. On
# 127.0.0.1 that is nothing; through a remote desktop or the shared server it
# is the difference between a page that is there and one that arrives.
app.add_middleware(GZipMiddleware, minimum_size=2048)

# ---------------------------------------------------------------- security
# This service commands building plant: a POST to /api/write moves a setpoint
# in a real building. It ran with allow_origins=["*"], allow_methods=["*"] and
# no authentication, which meant any web page the engineer happened to have
# open could write to whatever plant the tool was connected to - the browser
# was being told, explicitly, that this was allowed.
#
# The fix is scoped to keep everything that legitimately works: the Portal
# still probes /api/status across origins, and the local copy still syncs
# notes to the shared server (server-to-server, so no browser and no CORS).
# What is closed is a foreign page being permitted to change anything.
#
# This is origin enforcement, not authentication. It stops the browser-based
# attack; it does not stop someone who is already on the network and using
# curl. Real credentials are a separate decision - see LES MEG.txt.

# Origins allowed to read across origins. Everything else may still call the
# API same-origin, which is how the tool's own UI works.
# Where site memory, notes, the write log and projects live. Next to the
# program by default, as it always was; the installed app points this at the
# user's own folder, because the program folder is not the place for data
# that must survive an update or an uninstall.
DATA_DIR = Path(os.environ.get("NABE_DATA") or Path(__file__).parent)
DATA_DIR.mkdir(parents=True, exist_ok=True)

_FEIL_SIST: Dict[str, float] = {}


def _feil(hvor: str) -> None:
    """En svelget feil som betyr noe: en linje i nabe-feil.log, høyst en gang i fem minutter per sted. Endrer ingenting."""
    e = sys.exc_info()[1]
    # En fil som ikke finnes ennå, er ikke en feil.
    if isinstance(e, FileNotFoundError) or time.time() - _FEIL_SIST.get(hvor, 0) < 300:
        return
    _FEIL_SIST[hvor] = time.time()
    linje = f"{datetime.datetime.now():%Y-%m-%d %H:%M:%S} {hvor}: {type(e).__name__}: {e}"
    print(linje, file=sys.stderr)
    try:
        fil = DATA_DIR / "nabe-feil.log"
        if fil.exists() and fil.stat().st_size > 500_000:
            fil.replace(fil.with_suffix(".log.gammel"))
        with fil.open("a", encoding="utf-8") as f:
            f.write(linje + "\n")
    except OSError:
        pass


def _env(navn: str, standard: str = "") -> str:
    """NABE_<navn>, with the old NM_<navn> still honoured so existing
    start scripts keep working."""
    return os.environ.get("NABE_" + navn, os.environ.get("NM_" + navn, standard))


# NABE Mini: the edition for a remote desktop. No local AI, no self-update and
# no call out to the internet. Chosen by a file called MINI beside server.py
# (the mini package has one) or by NABE_MINI=1.
MINI = _env("MINI", "") == "1" or (Path(__file__).parent / "MINI").is_file()

ALLOWED_ORIGINS = {
    o.strip().rstrip("/")
    for o in _env(
        "ALLOWED_ORIGINS",
        "http://127.0.0.1:8092,http://localhost:8092",
    ).split(",")
    if o.strip()
}

# Endpoints that only read. Anything not listed changes something - the proxy
# binding, a setpoint, read-only mode, a saved site - and is refused unless
# the request comes from the tool's own page.
READ_ONLY_PATHS = {"/api/sites",
                   
    "/api/status", "/api/interfaces", "/api/readonly", "/api/mine", "/api/ny-versjon",
    "/api/anlegg", "/api/sim", "/api/vakt", "/api/storm", "/api/regler", "/api/punktlogg", "/api/arbeidsliste", "/api/laering", "/api/bevis", "/api/besok/overstyrt", "/api/oppdatering", "/api/route", "/api/var-fasit", "/api/kabelnett", "/api/object/all",
    "/api/writelog", "/api/notes", "/download", "/logo",
}


# Host names this server answers to, beside every literal IP address.
TILLATTE_VERTER = {"localhost"} | {
    o.split("//", 1)[-1].split(":")[0].lower() for o in ALLOWED_ORIGINS
} | {v.strip().lower() for v in _env("ALLOWED_HOSTS", "").split(",") if v.strip()}


def _host_ok(request) -> bool:
    """The Host header must be an address or a name we know. A web page that
    points its own domain name at 127.0.0.1 (DNS rebinding) is same-origin in
    the browser's eyes, and the Host header is the only place it shows. An IP
    address cannot be rebound, so every literal address is let through."""
    host = (request.headers.get("host") or "").strip().lower()
    if not host:
        return True
    navn = host.rsplit("]", 1)[0].lstrip("[") if host.startswith("[") else host.split(":")[0]
    if navn in TILLATTE_VERTER:
        return True
    try:
        ipaddress.ip_address(navn)
        return True
    except ValueError:
        return False


def _origin_ok(request) -> bool:
    origin = (request.headers.get("origin") or "").rstrip("/")
    if not origin:
        # No Origin header: not a browser cross-origin request. Same-origin
        # GETs and server-to-server calls (the notes sync) land here.
        return True
    if origin in ALLOWED_ORIGINS:
        return True
    # Same-origin requests carry an Origin that matches the host we answer on.
    host = request.headers.get("host", "")
    return origin.endswith("//" + host)


@app.middleware("http")
async def sprak(request, call_next):
    """The page's language, for t() in whatever this request runs."""
    tok = SPRAAK_VAR.set("en" if request.headers.get("x-sprak") == "en" else "nb")
    try:
        return await call_next(request)
    finally:
        SPRAAK_VAR.reset(tok)


@app.middleware("http")
async def guard_and_cors(request, call_next):
    """
    Answers Private Network Access preflights, keeps cross-origin reads
    working for the Portal, and refuses cross-origin writes.

    Chrome's Private Network Access rules block a page on a public/private
    origin from reaching 127.0.0.1 unless the target opts in on the preflight.
    Starlette's CORSMiddleware has no setting for this and actively rejects
    such preflights with 400 "Disallowed CORS private-network", so the
    preflight is answered here and never reaches it.
    """
    origin = (request.headers.get("origin") or "").rstrip("/")
    if not _host_ok(request):
        return Response(status_code=403, content="Host ikke tillatt")
    tillatt = _origin_ok(request)

    if request.method == "OPTIONS":
        # Preflight. Only advertise permission to origins we actually accept;
        # anything else is told plainly that it may not.
        if not tillatt:
            return Response(status_code=403, content="Origin ikke tillatt")
        headers = {
            "Access-Control-Allow-Origin": origin or "*",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": request.headers.get(
                "access-control-request-headers", "content-type"
            ),
            "Access-Control-Max-Age": "600",
        }
        if request.headers.get("access-control-request-private-network") == "true":
            headers["Access-Control-Allow-Private-Network"] = "true"
        return Response(status_code=200, headers=headers)

    sti = request.url.path
    skriver = request.method != "GET" or sti not in READ_ONLY_PATHS
    if origin and not tillatt and skriver:
        return JSONResponse(
            status_code=403,
            content={"status": "error",
                     "error": t("Avvist: forespørselen kom fra et annet nettsted.", "Rejected: the request came from another site.")},
        )

    response = await call_next(request)
    if tillatt and origin:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"
    return response

# Messages written here reach the screen. The page sends its language with
# every request (X-Sprak), and t() picks the matching half. Jobs started by a
# request run in a copy of its context, so their messages follow along.
import concurrent.futures
import contextvars
SPRAAK_VAR: "contextvars.ContextVar[str]" = contextvars.ContextVar("sprak", default="nb")


def t(nb: str, en: str) -> str:
    return en if SPRAAK_VAR.get() == "en" else nb


class SpraakTraader(concurrent.futures.ThreadPoolExecutor):
    """The threads slow work is handed to. asyncio hands it over without the context, so the language of the one who asked was lost
    on the way: the firewall check and the second round of a scan answered in Norwegian on an English page."""

    def submit(self, fn, /, *args, **kwargs):
        return super().submit(contextvars.copy_context().run, fn, *args, **kwargs)


@app.on_event("startup")
async def _spraak_i_traader():
    asyncio.get_running_loop().set_default_executor(SpraakTraader(thread_name_prefix="nabe"))


def svarfeil(e: BaseException) -> str:
    """Why a device gave no answer, in words. A timeout has no text of its own: it reached the page as an empty message."""
    tekst = str(e).strip()
    lav = tekst.lower()
    if isinstance(e, TimeoutError) or "no-response" in lav:
        return t("Enheten svarte ikke.", "The device did not answer.")
    if "unknown-object" in lav:
        return t("Enheten har ikke dette objektet lenger.", "The device no longer has this object.")
    if "unknown-property" in lav:
        return t("Objektet har ikke denne egenskapen.", "The object does not have this property.")
    if "unrecognized-service" in lav or "service-request-denied" in lav:
        return t("Enheten støtter ikke denne forespørselen.", "The device does not support this request.")
    if type(e).__name__ == "UnknownRoute" or "unknown-route" in lav:
        return t("Fant ingen vei til nettet enheten står på.", "Found no route to the network the device is on.")
    return tekst or type(e).__name__


VERSJON = "2.85"
app.version = VERSJON
app.description = ("NABE sitt eget grensesnitt. Det som leser fra anlegget (enheter, punkter, ukeprogram, trend) kan brukes fra Python, Excel eller curl mens NABE kjører. "
                   "Dokumentasjonen (Swagger) laster fra internett.")

state = {"app": None, "local_address": None, "read_only": False, "bbmd": None, "primary": None}
# The simulator: a scanned site run as devices on 127.0.0.x, in a process of its own.
SIM: Dict[str, Any] = {"proc": None, "fil": "", "navn": "", "enheter": [], "omrade": "", "start": 0.0}


def route_source_ip(target: str) -> str:
    """
    The local IP Windows would send from to reach `target`.

    connect() on a UDP socket sends nothing; it only asks the routing table.
    Asking about the plant itself is the point. The old question was "which
    adapter reaches 8.8.8.8", and on site that is Wi-Fi or the 4G modem - the
    one adapter guaranteed NOT to be the cable into the plant - and with no
    internet at all it fails outright.
    """
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect((target, 47808))
        return s.getsockname()[0]
    finally:
        s.close()


def kort_for(target: str) -> str:
    """
    The local IP to send from to reach `target`: an adapter that sits on the
    target's own subnet first, Windows' answer only when none does.

    Windows' answer alone was wrong on site. Its destination cache remembers
    the path it last used per address, so a sweep made while the cable had no
    link sent the whole subnet out through the 4G modem's default route - and
    after the cable came up, 192.168.2.1 still went to the modem while .50
    went down the cable. A subnet the cable is on is never behind the modem.
    """
    try:
        mal = ipaddress.IPv4Address(target)
        treff = [e for e in list_interfaces()
                 if e["prefix"] < 32 and mal in ipaddress.IPv4Network(e["cidr"], strict=False)]
    except Exception:
        treff = []
    if treff:
        via = route_source_ip(target)
        # Two adapters on the same subnet (cable and office Wi-Fi): Windows'
        # pick between them stands, otherwise the narrowest network wins.
        if any(e["ip"] == via for e in treff):
            return via
        return max(treff, key=lambda e: e["prefix"])["ip"]
    return route_source_ip(target)


def detect_local_ip() -> str:
    return route_source_ip("8.8.8.8")


_KORT_NYLIG: Tuple[float, List[Dict[str, Any]]] = (-1.0, [])


def list_interfaces() -> List[Dict[str, Any]]:
    """
    Every usable IPv4 interface with its REAL prefix length.

    This matters: a VPN tunnel adapter is typically /32, and assuming /24
    makes bacpypes3 treat the target as off-link, so requests are built for
    a subnet the host isn't actually on and every reply is lost - the app
    looks connected but reads nothing back.

    The answer stands for half a second. Opening a saved visit asks once for
    every device in it, and no cable is pulled and put back in that time.
    """
    global _KORT_NYLIG
    if time.monotonic() - _KORT_NYLIG[0] < .5:
        out = [dict(e) for e in _KORT_NYLIG[1]]
    else:
        out = []
        for name, oppe, addrs in ln.kortene():
            # Windows keeps a static address on an adapter with no link: Wi-Fi
            # out of range, FortiClient disconnected. Binding there sends nothing,
            # and Wi-Fi on the office subnet would compete with the cable.
            if not oppe:
                continue
            for ip, prefix in addrs:
                if not ip.startswith(("127.", "169.254.")):
                    out.append({"interface": name, "ip": ip, "prefix": prefix, "cidr": f"{ip}/{prefix}"})
        try:
            primary = detect_local_ip()
        except Exception:
            primary = None
        out.sort(key=lambda e: (e["ip"] != primary, e["interface"]))
        _KORT_NYLIG = (time.monotonic(), [dict(e) for e in out])
    if _sim_kjorer():
        # While the simulator runs, the PC's own loopback is an adapter like any
        # other: the simulated devices answer on 127.0.0.x.
        out.append({"interface": "Simulator", "ip": "127.0.0.1", "prefix": 8, "cidr": "127.0.0.1/8"})
    return out


# BACnet reserves UDP 47808-47823 so several BACnet applications can share a
# host. Where 47808 is already taken by another BACnet program, NABE can be
# given its own port with NABE_BACNET_PORT.
# It can also be changed while running (the button in the port warning), and
# that choice is kept in port.json. A port given in the environment wins.
PORT_FIL = DATA_DIR / "port.json"


def _lagret_port() -> int:
    try:
        p = int(json.loads(PORT_FIL.read_text(encoding="utf-8")).get("port"))
        return p if 1024 <= p <= 65535 else 47808
    except Exception:
        _feil("_lagret_port")
        return 47808


BACNET_PORT = int(_env("BACNET_PORT", "") or _lagret_port())


def _with_port(cidr: str) -> str:
    """Append the configured local UDP port unless one was given explicitly."""
    host = cidr.split("/")[0]
    if ":" in cidr or ":" in host:
        return cidr
    return f"{cidr}:{BACNET_PORT}" if BACNET_PORT != 47808 else cidr


def resolve_local_address(requested: Optional[str]) -> str:
    """Turn user input (or nothing) into a CIDR bacpypes3 can bind correctly."""
    ifaces = list_interfaces()
    if requested:
        req = requested.strip()
        if "/" in req:
            return _with_port(req)
        # Bare IP: attach the interface's true prefix rather than guessing /24.
        for e in ifaces:
            if e["ip"] == req:
                return _with_port(e["cidr"])
        return _with_port(req)
    if ifaces:
        return _with_port(ifaces[0]["cidr"])
    return _with_port(f"{detect_local_ip()}/24")


def build_device_object(instance: int = 599123) -> DeviceObject:
    # Advertise segmentation + the largest standard APDU so controllers may
    # send us big responses; we still batch conservatively because most
    # controllers cannot segment their own replies.
    return DeviceObject(
        objectIdentifier=("device", instance),
        objectName="nm-bacnet-explorer",
        maxApduLengthAccepted=1476,
        segmentationSupported="segmentedBoth",
        maxSegmentsAccepted=64,
        vendorIdentifier=999,
    )


def _enlarge_socket_buffers(bacnet_app, size: int = 4 * 1024 * 1024) -> int:
    """
    Grow the UDP receive buffer on the BACnet sockets.

    The default is 64 kB. A ReadPropertyMultiple reply is around 1.4 kB, so
    only about 45 of them fit before the kernel starts discarding datagrams -
    and a discarded reply is indistinguishable from a device that never
    answered. Returns the size actually granted.
    """
    import socket as _socket

    granted = 0
    seen = set()

    def walk(obj, depth=0):
        nonlocal granted
        if id(obj) in seen or depth > 6:
            return
        seen.add(id(obj))
        for name in dir(obj):
            if name.startswith("__"):
                continue
            try:
                val = getattr(obj, name)
            except Exception:
                continue
            if isinstance(val, asyncio.DatagramTransport):
                sock = val.get_extra_info("socket")
                if sock is None:
                    continue
                try:
                    sock.setsockopt(_socket.SOL_SOCKET, _socket.SO_RCVBUF, size)
                    granted = max(granted, sock.getsockopt(_socket.SOL_SOCKET, _socket.SO_RCVBUF))
                except OSError:
                    pass
            elif hasattr(val, "__dict__") and not callable(val):
                walk(val, depth + 1)

    walk(bacnet_app)
    return granted


class StartBody(BaseModel):
    local_address: Optional[str] = None


class ScanBody(BaseModel):
    subnet: str
    timeout: float = 4.0
    mode: str = "broadcast"  # "broadcast" | "unicast_sweep"
    per_host_timeout: float = 0.6
    concurrency: int = 40
    thorough: bool = True
    plan: Optional[List[List[float]]] = None
    # The adapter to send from. Left out, the routing table decides, so a cable
    # range and a VPN range each go out of their own.
    via: Optional[str] = None


class UgyldigOmraade(ValueError):
    """What was typed is not a range, or is more than can be asked one address at a time. The text is for whoever typed it."""


@app.exception_handler(nm.FilOpptatt)
async def _fil_opptatt(_: Request, e: nm.FilOpptatt):
    """Nothing is saved over a file that could not be read."""
    print(f"ADVARSEL: opptatt fil: {e}", file=sys.stderr)
    return JSONResponse({"status": "error", "error": t("Fila er opptatt akkurat nå. Ingenting er lagret. Prøv igjen.",
                                                       "The file is busy right now. Nothing was saved. Try again.")})


@app.exception_handler(UgyldigOmraade)
async def _ugyldig_omraade(_: Request, e: UgyldigOmraade):
    return JSONResponse({"status": "error", "error": str(e)})


def _ikke_omraade(spec: str) -> str:
    s = str(spec).strip()[:60]
    return t(f"«{s}» er ikke en adresse eller et område. Skriv for eksempel 10.1.2.5, 10.1.2.0/24 eller 10.1.2.10-40.",
             f"“{s}” is not an address or a range. Type for example 10.1.2.5, 10.1.2.0/24 or 10.1.2.10-40.")


def adresser_i(spec: str, maks: int) -> List[str]:
    """Every address of a range that was typed, when there are no more of them than `maks`."""
    try:
        hosts, _ = parse_target(spec)
    except ValueError as e:
        raise UgyldigOmraade(_ikke_omraade(spec)) from e
    if hosts is None or len(hosts) > maks:
        raise UgyldigOmraade(t(f"{spec} er for mye å spørre én og én adresse. Høyst {maks} om gangen.",
                               f"{spec} is too much to ask one address at a time. At most {maks} at once."))
    return [str(h) for h in hosts]


MAX_SWEEP_HOSTS = 65536
SISTE_ENHETER: List[str] = []      # addresses found this session, for router discovery


def parse_target(spec: str):
    """
    "10.1.2.0/24", "10.1.2.7", "10.1.2.10-40" or "10.1.2.10-10.1.2.40".

    Returns (hosts, net). net is the smallest network that covers the hosts:
    it is what a Who-Is is aimed at, and the sweep only ever touches `hosts`.

    Ranges exist for the VPN case. One FortiClient tunnel often reaches many
    buildings in the same address block, and a /24 or /16 would then probe
    other customers' plants. Typing exactly the addresses you mean is the
    only scan that stays inside your own building.
    """
    s = str(spec).strip()
    if "-" in s and "/" not in s:
        a, b = (x.strip() for x in s.split("-", 1))
        start = ipaddress.IPv4Address(a)
        if "." in b:
            end = ipaddress.IPv4Address(b)
        else:
            end = ipaddress.IPv4Address(int(start) - (int(start) & 0xFF) + int(b))
        if int(end) < int(start):
            raise ValueError(t(f"{s}: slutten er lavere enn starten", f"{s}: the end is lower than the start"))
        hosts = [str(ipaddress.IPv4Address(i)) for i in range(int(start), int(end) + 1)]
        # At least the /24 around it: that is the subnet a building actually
        # has, and a Who-Is aimed at a /26 would go to the wrong .63.
        net = ipaddress.ip_network(f"{start}/24", strict=False)
        while end not in net:
            net = net.supernet()
        return hosts, net
    net = ipaddress.ip_network(s, strict=False)
    if net.num_addresses > 65536:
        # Only a Who-Is can cover a block this size; listing it would not.
        return None, net
    hosts = [str(ip) for ip in net.hosts()] or [str(net.network_address)]
    return hosts, net


@app.get("/api/status")
def status():
    return {
        "running": state["app"] is not None,
        "versjon": VERSJON,
        "mini": MINI,
        "bacnet_port": BACNET_PORT,
        "local_address": state["local_address"],
        "bbmd": state.get("bbmd"),
        "port_advarsel": port_advarsel(port_naboer()) if state["app"] else None,
        # Every adapter in use, and which one each device is read through.
        "kort": _kort_liste(),
        "via": dict(DEVICE_KORT),
        "sim": _sim_kort(),
        "modbus": True,
        "knx": True,
        "lesemodus": state["read_only"],
    }


@app.get("/api/interfaces")
def interfaces():
    try:
        return {"status": "done", "interfaces": list_interfaces()}
    except Exception as e:
        return {"status": "error", "error": str(e), "interfaces": []}


def veislag(maal: str, kort: List[Dict[str, Any]], ut: str) -> str:
    """
    What kind of way it is. Windows always names one: with no VPN a plant on
    10.x goes out of the door to the internet, and that looked like a way.

    egen: on our own subnet, or a route put up for it. tunnel: only the default
    route, but that one is a point-to-point adapter, as a full-tunnel VPN is.
    vanlig: only the default route, out of an ordinary adapter. The network
    there may still know the way, so it is a likely fault and not a certain one.
    """
    if naabar(maal, kort) is not None:
        return "egen"
    e = next((k for k in kort if k["ip"] == ut), None)
    return "tunnel" if e and e["prefix"] == 32 else "vanlig"


@app.get("/api/route")
def route(target: str):
    """Which of our interfaces the OS would use to reach `target`."""
    try:
        hosts, net = parse_target(target)
        first = hosts[0] if hosts else str(net.network_address + 1)
        ip = kort_for(first)
    except Exception as e:
        return {"status": "error", "error": str(e)}
    try:
        windows = route_source_ip(first)
    except Exception:
        windows = ip
    kort = list_interfaces()
    win_navn = next((e["interface"] for e in kort if e["ip"] == windows), None)
    ekstra = {"windows": windows, "windows_interface": win_navn, "slag": veislag(first, kort, windows)}
    for e in kort:
        if e["ip"] == ip:
            return {"status": "done", "target": first, **e, **ekstra}
    return {"status": "done", "target": first, "ip": ip, "cidr": f"{ip}/32",
            "interface": None, "prefix": 32, **ekstra}


# --- Koble direkte: finn enheten på kabelen, foreslå IP i samme nett, husk og angre.
# Det eneste som endres er PC-ens eget kort, bare på trykk, og Windows ber selv om
# administrator. NABE skriver ikke til anlegg her. Se lokalnett.py.
import lokalnett as ln

LOKAL_FIL = DATA_DIR / "lokal.json"


class LokalFinnBody(BaseModel):
    ip: Optional[str] = None
    sek: float = 3.0


class LokalSettBody(BaseModel):
    kort: str
    ip: str = ""
    prefix: int = 24
    torr: bool = False


class LokalTilbakeBody(BaseModel):
    kort: str
    torr: bool = False


class LokalGlemBody(BaseModel):
    nett: str


@app.get("/api/lokal")
def lokal_status():
    kort = ln.kort_liste()
    d = ln.les(LOKAL_FIL)
    return {
        "status": "done", "windows": ln.er_windows(), "admin": ln.er_admin(), "kort": kort,
        "husket": [dict(v, nett=n) for n, v in sorted(d["husket"].items(), key=lambda x: -x[1].get("sist", 0))],
        "satt": [dict(v, kort=n) for n, v in ln.staar_fortsatt(d["satt"], kort).items()],
        "enheter": ln.kjente_enheter(SITES),
    }


@app.post("/api/lokal/finn")
def lokal_finn(body: LokalFinnBody):
    kort = ln.kort_liste()
    d = ln.les(LOKAL_FIL)
    rx = None
    if body.ip:
        try:
            hort = [{"ip": str(ipaddress.IPv4Address(body.ip.strip())), "instans": None, "via": None}]
        except ValueError:
            return {"status": "error", "error": t("Det er ikke en gyldig IP-adresse.", "That is not a valid IP address.")}
    else:
        r = ln.lytt(kort, BACNET_PORT, max(1.0, min(8.0, float(body.sek))))
        hort, rx = r["hort"], r["rx"]
    prefix_for = {}
    for n, v in d["husket"].items():
        try:
            net = ipaddress.IPv4Network(n)
            for h in hort:
                if ipaddress.IPv4Address(h["ip"]) in net:
                    prefix_for[h["ip"]] = net.prefixlen
        except ValueError:
            continue
    # En adresse en enhet har hatt før foreslås aldri, selv om enheten tier nå.
    forslag = ln.lag_forslag(hort, kort, d["husket"], prefix_for,
                             ln.naboer() + [e["ip"] for e in ln.kjente_enheter(SITES, 2000)])
    return {"status": "done", "hort": hort, "forslag": forslag, "rx": rx, "manuell": bool(body.ip),
            "kort": kort, "windows": ln.er_windows(), "admin": ln.er_admin()}


@app.post("/api/lokal/sett")
def lokal_sett(body: LokalSettBody):
    kort = ln.kort_liste()
    feil = ln.valider(body.kort, body.ip, body.prefix, [k["navn"] for k in kort])
    if feil:
        return {"status": "error", "error": feil}
    k = next(x for x in kort if x["navn"] == body.kort)
    d = ln.les(LOKAL_FIL)
    gammel = ln.staar_fortsatt(d["satt"], kort).get(body.kort)
    dhcp = ln.kort_dhcp(body.kort) if not gammel else gammel["for"].get("dhcp")
    modus = "legg_til" if dhcp is False else "static"
    fjern = gammel["ip"] if gammel and gammel["ip"] != body.ip else ""
    # Reserver om den valgte viser seg å være i bruk: alt skjer i samme administrator-godkjenning.
    unngaa = [body.ip] + ln.naboer() + [e["ip"] for e in ln.kjente_enheter(SITES, 2000)] + [a["ip"] for a in k["adresser"]]
    reserve: List[str] = []
    while len(reserve) < 4:
        neste = ln.foreslaa_ip(ln.nett_for(body.ip, body.prefix), unngaa + reserve)
        if not neste:
            break
        reserve.append(neste)
    skript = ln.bygg_skript(modus, body.kort, body.ip, body.prefix, True, fjern, reserve)
    kommando = ln.kommando_tekst(modus, body.kort, body.ip, body.prefix, True, fjern)
    if body.torr:
        return {"status": "done", "torr": True, "modus": modus, "skript": skript, "kommando": kommando, "admin": ln.er_admin()}
    nett = str(ln.nett_for(body.ip, body.prefix))
    if any(a["ip"] == body.ip for a in k["adresser"]):
        return {"status": "done", "allerede": True, "nett": nett, "ip": body.ip}
    forrige = gammel["for"] if gammel else {"dhcp": dhcp, "adresser": [a for a in k["adresser"] if not ln.er_linklokal(a["ip"])]}
    r = ln.kjor_skript(skript, DATA_DIR)
    satt_ip = None
    for _ in range(24):
        har = {a["ip"] for x in ln.kort_liste() if x["navn"] == body.kort for a in x["adresser"]}
        satt_ip = next((x for x in [body.ip] + reserve if x in har), None)
        if satt_ip or r.get("avbrutt") or r.get("kode") == 3:
            break
        time.sleep(0.5)
    if not satt_ip:
        if r.get("avbrutt"):
            return {"status": "avbrutt", "error": t("Avbrutt. Ingenting er endret.", "Cancelled. Nothing was changed."), "kommando": kommando}
        if r.get("kode") == 3:
            alle = ", ".join([body.ip] + reserve)
            return {"status": "error", "error": t(f"Alle adressene NABE prøvde er i bruk på kabelen: {alle}. Skriv en annen og prøv igjen.",
                                                 f"Every address NABE tried is in use on the cable: {alle}. Type another one and try again.")}
        return {"status": "error", "kommando": kommando,
                "error": r.get("feil") or t("Windows tok ikke imot adressen.", "Windows did not take the address.")}
    opptatt = body.ip if satt_ip != body.ip else ""
    body.ip = satt_ip
    ln.husk(d, nett, body.ip, body.prefix, body.kort)
    d["satt"][body.kort] = {"ip": body.ip, "prefix": body.prefix, "for": forrige, "modus": modus, "tid": int(time.time())}
    ln.skriv(LOKAL_FIL, d)
    return {"status": "done", "nett": nett, "ip": body.ip, "kort": body.kort, "modus": modus, "opptatt": opptatt}


@app.post("/api/lokal/tilbake")
def lokal_tilbake(body: LokalTilbakeBody):
    kort = ln.kort_liste()
    d = ln.les(LOKAL_FIL)
    s = ln.staar_fortsatt(d["satt"], kort).get(body.kort)
    if not s:
        d["satt"].pop(body.kort, None)
        ln.skriv(LOKAL_FIL, d)
        return {"status": "done", "ingenting": True}
    for_dhcp = s["for"].get("dhcp") is not False
    skript = ln.bygg_skript("tilbake", body.kort, s["ip"], s.get("prefix", 24), for_dhcp)
    kommando = ln.kommando_tekst("tilbake", body.kort, s["ip"], s.get("prefix", 24), for_dhcp)
    if body.torr:
        return {"status": "done", "torr": True, "skript": skript, "kommando": kommando}
    r = ln.kjor_skript(skript, DATA_DIR)
    borte = False
    for _ in range(24):
        if not any(a["ip"] == s["ip"] for x in ln.kort_liste() if x["navn"] == body.kort for a in x["adresser"]):
            borte = True
            break
        time.sleep(0.5)
    if not borte:
        if r.get("avbrutt"):
            return {"status": "avbrutt", "error": t("Avbrutt. Ingenting er endret.", "Cancelled. Nothing was changed."), "kommando": kommando}
        return {"status": "error", "kommando": kommando, "error": r.get("feil") or t("Adressen ligger fortsatt på kortet.", "The address is still on the adapter.")}
    d["satt"].pop(body.kort, None)
    ln.skriv(LOKAL_FIL, d)
    return {"status": "done", "kort": body.kort, "dhcp": for_dhcp}


@app.post("/api/lokal/glem")
def lokal_glem(body: LokalGlemBody):
    d = ln.les(LOKAL_FIL)
    d["husket"].pop(body.nett, None)
    ln.skriv(LOKAL_FIL, d)
    return {"status": "done"}


# --- Mobiltilgang: telefonen snakker med NABE på en egen port (nabe_mobil.py).
# Disse rutene styrer porten og er bare for denne PC-en; telefonen når dem aldri.
import nabe_mobil as nmo
import nabe_svar as nsv
nmo.PAR_FIL = DATA_DIR / "mobil_par.json"
nmo.LOGG_FIL = DATA_DIR / "mobil_logg.jsonl"
SVAR_HIST_FIL = DATA_DIR / "svar_historikk.json"


class MobilSkrivBody(BaseModel):
    tillat: bool
    varig: Optional[bool] = None


class MobilMaksBody(BaseModel):
    min: float


class MobilKastBody(BaseModel):
    id: str


@app.get("/api/mobil")
def mobil_status():
    return nmo.status()


@app.post("/api/mobil/start")
def mobil_start(request: Request):
    return nmo.start(request.url.port or 8092)


@app.post("/api/mobil/stopp")
def mobil_stopp():
    return nmo.stopp()


class DelStartBody(BaseModel):
    navn: str = ""


class DelPushBody(BaseModel):
    snap: Dict[str, Any]


# Delt visning: PC-en sender et øyeblikksbilde, kollegaen leser det på mobilporten. Ingen av disse er på hvitelista.
@app.get("/api/del")
def del_status():
    return nmo.del_status()


@app.post("/api/del/start")
def del_start(body: DelStartBody):
    return nmo.del_start(body.navn)


@app.post("/api/del/stopp")
def del_stopp():
    return nmo.del_stopp()


@app.get("/api/del/side")
def del_side():
    """Siden tilskueren ser, som ren tekst, så PC-en kan legge et øyeblikksbilde inn i den og lagre den som en fil."""
    try:
        return Response((Path(__file__).parent / "nabe_del.html").read_text(encoding="utf-8"), media_type="text/html; charset=utf-8")
    except OSError:
        return JSONResponse({"status": "error", "error": "nabe_del.html mangler"}, status_code=500)


@app.post("/api/del/push")
def del_push(body: DelPushBody):
    return nmo.del_push(body.snap)


@app.post("/api/mobil/skriv")
def mobil_skriv(body: MobilSkrivBody):
    if bool(body.tillat) != nmo.M["skriv"]:
        nmo.logg("pc", "Skriving fra mobil slått " + ("på" if body.tillat else "av"))
    nmo.M["skriv"] = bool(body.tillat)
    varig = bool(body.tillat and (nmo.M["varig"] if body.varig is None else body.varig))
    if varig != nmo.M["varig"]:
        nmo.logg("pc", "Telefonen får " + ("sette punkter fast" if varig else "bare overstyre en stund"))
    nmo.M["varig"] = varig
    return nmo.status()


@app.post("/api/mobil/maks")
def mobil_maks(body: MobilMaksBody):
    nmo.M["maks_min"] = max(0.5, min(60.0, float(body.min)))
    return nmo.status()


@app.post("/api/mobil/sjekk")
async def mobil_sjekk():
    """Test oppsettet: kabel, port, brannmur, hotspot og telefonoppslag, med hva du kan gjøre med hvert."""
    return await asyncio.to_thread(nmo.oppsettsjekk)


@app.get("/api/mobil/logg")
def mobil_logg():
    return {"status": "done", "logg": nmo.logg_historikk()}


@app.post("/api/mobil/logg/tom")
def mobil_logg_tom():
    try:
        nmo.LOGG_FIL.unlink()
    except OSError:
        pass
    nmo.M["logg"].clear()
    return {"status": "done"}


@app.post("/api/mobil/ny-kode")
def mobil_ny_kode():
    if nmo.M["server"]:
        nmo.M["kode"], nmo.M["kode_til"] = nmo.ny_kode(), time.time() + nmo.KODE_LEVETID
    return nmo.status()


@app.post("/api/mobil/kast")
def mobil_kast(body: MobilKastBody):
    nmo.kast_telefon(body.id)
    return nmo.status()


class MobilParBody(BaseModel):
    id: str


@app.post("/api/mobil/par")
def mobil_par(body: MobilParBody):
    """Husk telefonen bak en innlogget økt, så den kjennes igjen på hotspotet neste gang."""
    r = nmo.par_ny(body.id)
    if not r["ok"]:
        return {"status": "error", "error": r["feil"]}
    return nmo.status()


@app.post("/api/mobil/par/glem")
def mobil_par_glem(body: MobilParBody):
    nmo.par_glem(body.id)
    return nmo.status()


@app.post("/api/mobil/par/lan")
def mobil_par_lan(body: MobilSkrivBody):
    nmo.par_lan(bool(body.tillat))
    return nmo.status()


@app.post("/api/mobil/brannmur")
def mobil_brannmur():
    """Åpner porten i brannmuren, bare for det lokale nettet. Windows ber om administrator."""
    r = ln.kjor_skript(nmo.brannmur_skript(nmo.M["port"]), DATA_DIR)
    nmo.M["brannmur"] = (0.0, True if r.get("ok") else None)
    if not r.get("ok"):
        return {"status": "avbrutt" if r.get("avbrutt") else "error", "error": r.get("feil") or t("Avbrutt.", "Cancelled.")}
    return nmo.status()


class MobilAktivBody(BaseModel):
    address: str = ""
    device_instance: Optional[int] = None
    navn: str = ""


@app.post("/api/mobil/aktiv")
def mobil_aktiv(body: MobilAktivBody):
    """Enheten som er åpen på PC-en, så telefonen kan tilby den øverst."""
    nmo.M["aktiv"] = {"address": body.address[:120], "instans": body.device_instance, "navn": body.navn[:80], "t": int(time.time())} if body.address else None
    return {"status": "done"}


class MobilApneBody(BaseModel):
    hva: str


# Bare disse kan åpnes herfra: faste Windows-sider og nedlastingssiden for reserven
_MOBIL_APNE = {"wifi": "ms-availablenetworks:", "bluetooth": "ms-settings:bluetooth", "tailscale-last": "https://tailscale.com/download/windows"}


@app.post("/api/mobil/apne")
def mobil_apne(body: MobilApneBody):
    try:
        if body.hva == "pan":                       # «Enheter og skrivere»: Koble til via tilgangspunkt (Bluetooth-nett)
            subprocess.Popen(["control.exe", "printers"])
        elif body.hva in _MOBIL_APNE:
            os.startfile(_MOBIL_APNE[body.hva])  # type: ignore[attr-defined]
        else:
            return {"status": "error", "error": t("Ukjent side", "Unknown page")}
    except OSError as e:
        return {"status": "error", "error": str(e)}
    return {"status": "done"}


@app.post("/api/mobil/lokk")
def mobil_lokk():
    """Åpner Windows-siden der man velger hva som skjer når lokket lukkes."""
    try:
        subprocess.Popen(["control.exe", "/name", "Microsoft.PowerOptions", "/page", "pageGlobalSettings"])
    except OSError as e:
        return {"status": "error", "error": str(e)}
    return {"status": "done"}


@app.post("/api/mobil/hotspot")
def mobil_hotspot():
    """Åpner Windows' innstillinger for mobilt hotspot."""
    try:
        os.startfile("ms-settings:network-mobilehotspot")  # type: ignore[attr-defined]
    except Exception as e:
        return {"status": "error", "error": str(e)}
    return {"status": "done"}


class HotspotBody(BaseModel):
    torr: bool = False


def _hotspot_svar(r: Dict[str, Any]) -> Dict[str, Any]:
    if r.get("ok"):
        return {"status": "done", "torr": bool(r.get("torr")), "paa": bool(r.get("paa")), "kilde": r.get("kilde"),
                "kandidater": r.get("kandidater"), "mobil": nmo.status()}
    nb, en = nmo.hotspot_feiltekst(r)
    return {"status": "error", "error": t(nb, en), "kode": r.get("status")}


@app.post("/api/mobil/hotspot/paa")
def mobil_hotspot_paa(body: HotspotBody):
    """Slår på Windows' mobile hotspot, som bryteren i innstillingene. Bare PC-ens eget nett endres."""
    return _hotspot_svar(nmo.hotspot_sett(True, body.torr))


@app.post("/api/mobil/hotspot/av")
def mobil_hotspot_av(body: HotspotBody):
    return _hotspot_svar(nmo.hotspot_sett(False, body.torr))


# --- Prøv og se svar: pådrag i trinn, måleverdi lest hvert sekund, tall ut (nabe_svar.py).
# Skriver til anlegget, så det går alltid via write() (lesemodus, logg, automatisk slipp)
# og pådraget slippes alltid til slutt, også ved feil og avbrudd.
SVARTEST: Dict[str, Dict[str, Any]] = {}
_SVAR_STARTER = asyncio.Lock()


class SvarBody(BaseModel):
    address: str
    padrag: str
    maaling: str
    instans: Optional[int] = None
    maaling_address: Optional[str] = None
    trinn: List[float] = [0, 50, 100]
    pause_s: float = 30
    prioritet: int = 8
    baseline_s: int = 6
    # Navn til rapporten. Bare tekst som vises igjen, aldri brukt til å velge hva som skrives.
    enhet_navn: Optional[str] = None
    padrag_navn: Optional[str] = None
    maaling_navn: Optional[str] = None
    via: Optional[str] = None


def _tall(x: Any) -> Optional[float]:
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


async def _svar_kjor(sid: str, b: SvarBody) -> None:
    st = SVARTEST[sid]
    start = time.time()
    maal_adr = b.maaling_address or b.address

    async def les(adresse: str, objid: str) -> Optional[float]:
        app_ = await _app_for(adresse)
        if app_ is None:
            return None
        try:
            return _tall(bc.serialize(await asyncio.wait_for(
                app_.read_property(device_address(adresse), objid, "present-value"), timeout=4)))
        except COMM_ERRORS:
            return None

    def rel() -> float:
        return round(time.time() - start, 1)

    async def vent_til(t_mal: float) -> None:
        d = t_mal - time.time()
        if d > 0:
            await asyncio.sleep(d)

    skrevet = st["skrevet"] = False
    try:
        st["fase"] = "hvile"
        st["padrag_for"] = await les(b.address, b.padrag)
        baseline: List[float] = []
        for _ in range(max(0, b.baseline_s)):
            t_neste = time.time() + 1.0
            v = await les(maal_adr, b.maaling)
            if v is not None:
                baseline.append(v)
                st["serie"].append({"t": rel(), "v": v, "trinn": -1})
            if st["avbryt"]:
                raise asyncio.CancelledError()
            await vent_til(t_neste)
        if len(baseline) < min(3, b.baseline_s):
            # Nobody could see what the output does, so it is left alone
            raise RuntimeError(t("Målingen svarte ikke, så testen ble ikke kjørt. Ingenting er skrevet.", "The measurement did not answer, so the test was not run. Nothing has been written."))
        sd = nsv.stoy(baseline)
        st["stoy"] = round(sd, 4)
        siste_v = baseline[-3:] if baseline else []
        v0 = nsv.snitt(siste_v) if siste_v else None
        fra = st["padrag_for"] if st["padrag_for"] is not None else 0.0
        samlet_min = (len(b.trinn) * (b.pause_s + 2) + 20) / 60.0 + 1.0
        for i, trinn in enumerate(b.trinn):
            st["fase"] = "trinn"
            st["trinn_i"] = i
            r = await write(WriteBody(address=b.address, objid=b.padrag, value=trinn, priority=b.prioritet,
                                      auto_release_min=samlet_min, instans=b.instans))
            skrevet = st["skrevet"] = True
            if r.get("status") != "done":
                raise RuntimeError(r.get("error") or t("Skrivingen ble avvist.", "The write was refused."))
            t0 = time.time()
            serie: List[Any] = []
            while time.time() - t0 < b.pause_s:
                t_neste = time.time() + 1.0
                v = await les(maal_adr, b.maaling)
                serie.append((round(time.time() - t0, 1), v))
                st["serie"].append({"t": rel(), "v": v, "trinn": i})
                if st["avbryt"]:
                    raise asyncio.CancelledError()
                await vent_til(t_neste)
            if v0 is None:
                v0 = next((v for _, v in serie if v is not None), 0.0)
            steg = nsv.analyser_steg(v0, serie, fra, trinn, sd)
            steg["i"] = i
            st["steg"].append(steg)
            if steg["slutt"] is not None:
                v0 = steg["slutt"]
            fra = trinn
        st["resultat"] = nsv.oppsummer(st["steg"], b.pause_s)
        st["status"] = "ferdig"
    except asyncio.CancelledError:
        st["status"] = "avbrutt"
        if st["steg"]:
            st["resultat"] = nsv.oppsummer(st["steg"], b.pause_s)
    except COMM_ERRORS as e:
        st["status"] = "feil"
        st["feil"] = str(e)
    finally:
        st["fase"] = "slipper"
        if skrevet:
            for _ in range(3):
                try:
                    r = await write(WriteBody(address=b.address, objid=b.padrag, release=True, priority=b.prioritet, instans=b.instans))
                    if r.get("status") == "done":
                        st["sluppet"] = True
                        break
                except COMM_ERRORS:
                    _feil("vent_til")
                    pass
                await asyncio.sleep(1)
        else:
            st["sluppet"] = True
        st["fase"] = "ferdig"
        st["slutt_t"] = time.time()
        try:
            _svar_lagre(st, b)
        except Exception:
            _feil("vent_til")
            pass


def _kort(x: Any, n: int = 120) -> Optional[str]:
    return None if x is None else str(x)[:n]


def _svar_les() -> List[Dict[str, Any]]:
    return nm.les_hel(SVAR_HIST_FIL, [])


def _svar_lagre(st: Dict[str, Any], b: SvarBody) -> None:
    """Husker hver ferdige eller avbrutte test med tall, så du kan sammenligne før og etter en justering
    og legge resultatet ved rapporten. Bare det som ble målt; ingenting her styrer noe."""
    if not st.get("steg"):
        return
    rad = {
        "id": st["id"], "t": int(st["start"]), "status": st["status"], "address": b.address, "padrag": b.padrag,
        "maaling": b.maaling, "maaling_address": b.maaling_address or b.address, "trinn": b.trinn, "pause_s": b.pause_s,
        "enhet_navn": _kort(b.enhet_navn), "padrag_navn": _kort(b.padrag_navn), "maaling_navn": _kort(b.maaling_navn),
        "via": _kort(b.via, 24), "stoy": st.get("stoy"), "resultat": st.get("resultat"), "sluppet": bool(st.get("sluppet")), "skrevet": bool(st.get("skrevet")),
        "steg": [{k: s.get(k) for k in ("til", "endring", "reagerte", "dode_s", "t63_s")} for s in st["steg"]],
    }
    liste = (_svar_les() + [rad])[-60:]
    nm.skriv_hel(SVAR_HIST_FIL, json.dumps(liste, ensure_ascii=False))


@app.get("/api/test/svar-historikk")
def svar_historikk(padrag: str = "", address: str = "", maaling: str = "", siden: float = 0):
    """Tidligere tester, nyeste først. Filtrer på pådrag, enhet og måling, eller på tid for rapporten."""
    ut = [r for r in _svar_les()
          if (not padrag or r.get("padrag") == padrag) and (not address or r.get("address") == address)
          and (not maaling or r.get("maaling") == maaling) and r.get("t", 0) >= siden]
    return {"status": "done", "tester": ut[::-1][:30]}


async def _maaleenhet(adresse: str, objid: str) -> str:
    """What the point counts in, as it is known here, else as the device says. Empty when nobody knows."""
    u = _kjente_punkter(adresse, _instans_for(adresse)).get(objid, {}).get("units")
    if u:
        return str(u)
    try:
        app_ = await _app_for(adresse)
        return str(bc.serialize(await asyncio.wait_for(app_.read_property(device_address(adresse), objid, "units"), timeout=4)) or "") if app_ else ""
    except COMM_ERRORS:
        return ""


@app.post("/api/test/svar")
async def svar_start(body: SvarBody):
    if state["read_only"]:
        return {"status": "error", "error": t("Lesemodus er på - skriving er blokkert.", "Read-only is on - writing is blocked.")}
    if not body.padrag.startswith(("analog-output,", "analog-value,")):
        return {"status": "error", "error": t("Bare analoge pådrag kan prøves.", "Only analog outputs can be tried.")}
    if not body.maaling.startswith(("analog-input,", "analog-value,", "analog-output,")):
        return {"status": "error", "error": t("Måleverdien må være et analogt punkt.", "The measurement must be an analog point.")}
    if _SVAR_STARTER.locked() or any(s["status"] == "kjorer" for s in SVARTEST.values()):
        return {"status": "error", "error": t("En test kjører allerede.", "A test is already running.")}
    async with _SVAR_STARTER:
        return await _svar_sett_i_gang(body)


async def _svar_sett_i_gang(body: SvarBody):
    # The steps are per cent. A supply temperature is not to be told to be 0 and 100 degrees to see what happens.
    maales = await _maaleenhet(body.address, body.padrag)
    if maales not in ("", "percent", "no-units"):
        return {"status": "error", "error": t("Testen setter 0 til 100 prosent, og dette punktet måles i noe annet.", "The test sets 0 to 100 percent, and this point is measured in something else.")}
    if not (1 <= len(body.trinn) <= 8) or not (5 <= body.pause_s <= 300):
        return {"status": "error", "error": t("Mellom 1 og 8 trinn, og 5 til 300 s pause.", "1 to 8 steps and a 5 to 300 s pause.")}
    if not all(0 <= x <= 100 for x in body.trinn):
        return {"status": "error", "error": t("Trinnene må være fra 0 til 100 prosent.", "The steps must be from 0 to 100 percent.")}
    # The test lets go of the slot when it is done. What somebody has forced there would have gone with it.
    if holdt := await _holdes(body.address, body.padrag, body.prioritet):
        return {"status": "error", "error": t(f"Pådraget er allerede tvunget til {holdt[1]} på prioritet {holdt[0]}. Frigi det først, eller la det stå.",
                                              f"The output is already forced to {holdt[1]} at priority {holdt[0]}. Release it first, or leave it.")}
    for gammel in sorted(SVARTEST, key=lambda k: SVARTEST[k]["start"])[:-9]:
        SVARTEST.pop(gammel, None)
    sid = hashlib.sha1(f"{time.time()}{body.padrag}".encode()).hexdigest()[:10]
    SVARTEST[sid] = {"id": sid, "status": "kjorer", "fase": "hvile", "start": time.time(), "serie": [], "steg": [],
                     "trinn": body.trinn, "pause_s": body.pause_s, "padrag": body.padrag, "maaling": body.maaling,
                     "address": body.address, "trinn_i": -1, "avbryt": False, "sluppet": False,
                     "padrag_for": None, "resultat": None, "feil": None}
    SVARTEST[sid]["task"] = asyncio.create_task(_svar_kjor(sid, body))
    return {"status": "started", "id": sid}


def _svar_pub(s: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in s.items() if k not in ("task",)}


@app.get("/api/test/svar/{sid}")
def svar_status(sid: str):
    s = SVARTEST.get(sid)
    if not s:
        return {"status": "error", "error": t("Ukjent test.", "Unknown test.")}
    return {"status": "done", "test": _svar_pub(s), "naa": time.time()}


@app.post("/api/test/svar/{sid}/avbryt")
def svar_avbryt(sid: str):
    s = SVARTEST.get(sid)
    if not s:
        return {"status": "error", "error": t("Ukjent test.", "Unknown test.")}
    s["avbryt"] = True
    return {"status": "done"}


_RUTE_LINJE = re.compile(
    r"^\s*(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+(.+?)\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)\s*$")


_RUTETEKST: Dict[str, Any] = {"t": 0.0, "tekst": ""}
_RUTELAS = threading.Lock()


def _rutetabell() -> str:
    """`route print` takes about a second, and the start page asks once per
    adapter, twice: measured eight of them side by side. One answer serves all."""
    with _RUTELAS:
        if time.time() - _RUTETEKST["t"] > 4:
            ut = subprocess.run(["route", "print", "-4"], capture_output=True, timeout=4,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            _RUTETEKST.update(t=time.time(), tekst=ut.stdout.decode("oem" if os.name == "nt" else "utf-8", errors="replace"))
        return _RUTETEKST["tekst"]


def ruter_via(ip: str) -> List[Dict[str, Any]]:
    """
    The networks Windows sends out through the adapter that has `ip`.

    This is where the plant usually is. A WireGuard tunnel's AllowedIPs and a
    FortiClient split tunnel both end up here as routes, so the building's own
    range is in the routing table before anyone has typed it. Headers are
    localised, so lines are matched on their shape instead.
    """
    try:
        tekst = _rutetabell()
    except Exception:
        _feil("ruter_via")
        return []
    egen = ipaddress.IPv4Address(ip)
    sett, ut_liste = set(), []
    for linje in tekst.splitlines():
        m = _RUTE_LINJE.match(linje)
        if not m or m.group(4) != ip:
            continue
        try:
            net = ipaddress.IPv4Network(f"{m.group(1)}/{m.group(2)}", strict=False)
        except ValueError:
            continue
        # Hosts, the default route, multicast, loopback and link-local say
        # nothing about where a building is; a /8 is a whole company.
        if not 9 <= net.prefixlen <= 30 or net.is_multicast or net.is_loopback or net.is_link_local:
            continue
        if str(net) in sett:
            continue
        sett.add(str(net))
        ut_liste.append({"cidr": str(net), "egen": egen in net})
    # Behind the tunnel first: the adapter's own subnet is the tunnel itself
    # on a VPN, and only on a cable is it the plant.
    ut_liste.sort(key=lambda r: (r["egen"], -ipaddress.IPv4Network(r["cidr"]).prefixlen))
    return ut_liste[:8]


# ------------------------------------------------------------- saving files
# A download in the window always lands in Downloads. NABO's files belong
# where the old generator puts them, or wherever the project keeps its import files, so the
# server writes them there itself.

_ULOVLIG_FILNAVN = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def _eksport_mappe() -> Optional[str]:
    """The folder on the desktop where Variabel files are kept, if there is
    one: an export folder ("...Export", "...eksport") with a Variabel file
    in it. Found by what it holds, not by a tool's name."""
    hjem = Path.home()
    for skrivebord in [*hjem.glob("OneDrive*/Desktop"), hjem / "Desktop"]:
        try:
            mapper = [m for m in skrivebord.iterdir() if m.is_dir() and re.search(r"export|eksport", m.name, re.I)]
        except OSError:
            continue
        for m in sorted(mapper):
            try:
                if any(m.glob("*Variabel*.csv")) or any(m.glob("*/*Variabel*.csv")):
                    return str(m)
            except OSError:
                continue
    return None


def _nedlastinger() -> Optional[str]:
    """The Downloads folder Windows actually uses - often moved, sometimes
    into OneDrive, so home/Downloads is only the guess when asking fails."""
    if os.name == "nt":
        try:
            import ctypes
            from ctypes import wintypes

            class GUID(ctypes.Structure):
                _fields_ = [("a", wintypes.DWORD), ("b", wintypes.WORD), ("c", wintypes.WORD), ("d", ctypes.c_ubyte * 8)]
            fid = GUID(0x374DE290, 0x123F, 0x4565, (ctypes.c_ubyte * 8)(0x91, 0x64, 0x39, 0xC4, 0x92, 0x5E, 0x46, 0x7B))
            p = ctypes.c_wchar_p()
            if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(fid), 0, None, ctypes.byref(p)) == 0:
                sti = p.value
                ctypes.windll.ole32.CoTaskMemFree(p)
                if sti and Path(sti).is_dir():
                    return sti
        except Exception:
            pass
    d = Path.home() / "Downloads"
    return str(d) if d.is_dir() else None


_FASIT: Dict[str, Any] = {"nokkel": None, "punkter": [], "filer": 0}


@app.get("/api/var-fasit")
def var_fasit():
    """
    Every tag the old generator has written, with its description: the Variabel files in
    the old generator's export folder and under Downloads. NABO compares a point's
    description with these to suggest a tag the way this company writes
    them. Read only, and cached until a file changes.
    """
    filer: List[Path] = []
    for rot in [_eksport_mappe(), _nedlastinger()]:
        if not rot:
            continue
        try:
            # Not NABO's own test exports: a file NABO made is no key to learn from.
            filer += [f for f in Path(rot).rglob("*Variabel*.csv")
                      if f.is_file() and "fra NABO" not in str(f.parent)][:400]
        except Exception:
            pass
    filer = sorted(set(filer))
    nokkel = tuple((str(f), f.stat().st_mtime) for f in filer)
    if nokkel != _FASIT["nokkel"]:
        sett: Dict[tuple, list] = {}
        for f in filer:
            try:
                rå = f.read_bytes()
            except Exception:
                continue
            # the old generator writes UTF-8 now; older exports are Windows-1252.
            try:
                tekst = rå.decode("utf-8-sig")
            except UnicodeDecodeError:
                tekst = rå.decode("cp1252", errors="replace")
            if not tekst.startswith("BacnetNetwork"):
                continue
            for linje in tekst.splitlines():
                d = linje.split(";")
                if len(d) > 10 and d[3].strip() and d[10].strip():
                    sett[(d[3].strip(), d[10].strip())] = [d[3].strip(), d[10].strip(), d[4].strip(), d[7].strip()]
        _FASIT.update(nokkel=nokkel, punkter=list(sett.values()), filer=len(filer))
    return {"status": "done", "filer": _FASIT["filer"], "punkter": _FASIT["punkter"]}


@app.get("/api/mapper")
def mapper():
    return {"status": "done", "nedlastinger": _nedlastinger(), "eksport": _eksport_mappe()}


class BogLaasBody(BaseModel):
    kode: str = ""


class BogBody(BaseModel):
    token: str = ""
    enheter: List[Dict[str, Any]] = []
    valg: Dict[str, Any] = {}
    anlegg: str = ""
    feilord: Dict[str, Any] = {}            # the fault numbers of the makers, in words: said once for the whole plant
    vindu: str = ""                         # which window asks, and the number of the question: a newer one makes this one needless
    nr: float = 0


class NokkelBody(BaseModel):
    token: str = ""


@app.post("/api/nabo/bog/status")
def bog_status(body: NokkelBody):
    """Whether the module is open for this key, and whether a local profile is in use. The key travels in the body: an address ends up in logs."""
    return {"apen": nabu_laas.nokkel_ok(body.token), "profil": nabo_bog.les_profil().get("punkttype") != "standard", "egen": nabu_laas.har_egen()}


@app.post("/api/nabo/bog/laas")
def bog_laas(body: BogLaasBody):
    """Opens the door, or says how many misses there have been and how long it stays shut. Never anything about the code."""
    r = nabu_laas.laas_opp(body.kode)
    token = r.pop("token", "")
    return {"status": "done", "token": token, "laas": r} if token else {"status": "error", "error": "kode", "laas": r}


@app.post("/api/nabo/bog/laasigjen")
def bog_laas_igjen(body: NokkelBody):
    nabu_laas.laas_igjen(body.token)
    return {"status": "done"}


class NyKodeBody(BaseModel):
    token: str = ""
    gammel: str = ""
    ny: str = ""


@app.post("/api/nabo/bog/kode")
def bog_kode(body: NyKodeBody):
    """A code of its own for this machine."""
    r = nabu_laas.bytt_kode(body.token, body.gammel, body.ny)
    return dict(r, status="done" if r.get("token") else "error")


@app.post("/api/nabo/bog/forhand")
def bog_forhand(body: BogBody):
    if not nabu_laas.nokkel_ok(body.token):
        return {"status": "error", "error": "laast"}
    try:
        with nabu_px.alene(body.vindu, body.nr):
            return dict(nabu_px.forhand({"enheter": body.enheter, "valg": body.valg, "anlegg": body.anlegg, "feilord": body.feilord}, body.vindu), status="done")
    except nabu_px.Utdatert:
        return {"status": "utdatert"}
    except Exception as e:
        import traceback
        sist = traceback.extract_tb(e.__traceback__)[-1]
        return {"status": "error", "error": f"{type(e).__name__}: {e} ({sist.filename.split(chr(92))[-1]}:{sist.lineno})"}


class RessursBody(BaseModel):
    token: str = ""
    ords: List[str] = []


@app.post("/api/nabo/bog/ressurs")
def bog_ressurs(body: RessursBody):
    """The module's includes and pictures a page asks for, read from the Niagara installation on this PC."""
    if not nabu_laas.nokkel_ok(body.token):
        return {"status": "error", "error": "laast"}
    import nabu_niagara
    return {"status": "done", "filer": nabu_niagara.ressurser(body.ords)}


class BogSideBody(BaseModel):
    token: str = ""
    vindu: str = ""
    side: str = ""
    endringer: List[Dict[str, Any]] = []
    sti: str = ""
    slag: str = ""
    x: float = 0.0
    y: float = 0.0


@app.post("/api/nabo/bog/side")
def bog_side(body: BogSideBody):
    """One page made again with the user's changes, out of the plant that was read last."""
    if not nabu_laas.nokkel_ok(body.token):
        return {"status": "error", "error": "laast"}
    with nabu_px.alene(body.vindu):
        r = nabu_px.en_side(body.side, body.endringer, body.vindu)
    return dict(r, status="done") if r else {"status": "error", "error": "borte"}


@app.post("/api/nabo/bog/del")
def bog_del(body: BogSideBody):
    """The element for one component of the plant, to be put on a page."""
    if not nabu_laas.nokkel_ok(body.token):
        return {"status": "error", "error": "laast"}
    import nabu_niagara
    with nabu_px.alene(body.vindu):
        sist = nabu_px.sist(body.vindu)
        if body.slag:
            l = nabu_niagara.nytt_symbol(sist, body.side, body.slag, body.sti, body.x, body.y)
            return {"status": "done", "deler": l} if l else {"status": "error", "error": "borte"}
        x = nabu_niagara.ny_del(sist, body.side, body.sti, body.x, body.y) if sist else None
    return {"status": "done", "xml": x} if x else {"status": "error", "error": "borte"}


@app.post("/api/nabo/bog/lag")
def bog_lag(body: BogBody):
    """Builds the files and hands them back. Nothing is written here and nothing goes to a plant."""
    import base64
    if not nabu_laas.nokkel_ok(body.token):
        return {"status": "error", "error": "laast"}
    try:
        with nabu_px.alene(body.vindu):
            r = nabu_px.lag({"enheter": body.enheter, "valg": body.valg, "anlegg": body.anlegg, "feilord": body.feilord})
    except Exception as e:
        return {"status": "error", "error": str(e)}
    # The pictures as one zip with the folders the includes expect (px/Bygg/<bygg>/Tekniske_Signaler/...)
    zdata = ""
    if r["px"] or r.get("filer"):
        import io as _io, zipfile as _zf
        buf = _io.BytesIO()
        rot = r["mappe"].rsplit("/", 1)[-1]                                                         # the folder to paste into px/Bygg
        with _zf.ZipFile(buf, "w", _zf.ZIP_DEFLATED) as z:
            for navn, tekst in r["px"].items():
                z.writestr(f"{rot}/{navn}", tekst.encode("utf-8"))
            for navn, innhold in (r.get("filer") or {}).items():                                    # a drawing lies beside its page, unless the page asks for it under images
                z.writestr(navn if navn.startswith("images/") else f"{rot}/{navn}", innhold, _zf.ZIP_STORED if navn.lower().endswith((".png", ".jpg")) else None)
        zdata = base64.b64encode(buf.getvalue()).decode("ascii")
    return {"status": "done", "data": base64.b64encode(r["bog"]).decode("ascii") if r["bog"] else "", "rapport": r["rapport"],
            "hjem": base64.b64encode(r["hjem"]).decode("ascii") if r.get("hjem") else "",
            "klasser": base64.b64encode(r["klasser"]).decode("ascii") if r.get("klasser") else "", "kontroll": r["kontroll"], "px": r["px"], "mappe": r["mappe"], "bilderZip": zdata, "sjekk": r["sjekk"]}


class RortegningBody(BaseModel):
    token: str = ""
    enheter: List[Dict[str, Any]] = []
    filer: List[Dict[str, str]] = []        # [{navn, data: base64}]


@app.post("/api/nabo/bog/rortegning")
def bog_rortegning(body: RortegningBody):
    """What the designer's drawings say about the plant. Read in memory, nothing is kept and nothing is changed."""
    import base64
    import binascii
    if not nabu_laas.nokkel_ok(body.token):
        return {"status": "error", "error": "laast"}
    import nabu_rortegning
    try:
        filer = [(str(f.get("navn") or "")[:200], base64.b64decode(f.get("data") or "")) for f in body.filer[:20]]
    except (binascii.Error, ValueError):
        return {"status": "error", "error": "lest"}
    return dict(nabu_rortegning.tolk(filer, {"enheter": body.enheter}), status="done")


class FasitBody(BaseModel):
    token: str = ""
    navn: str = ""
    data: str = ""      # base64 of an exported station (.bog), or empty to clear


@app.post("/api/nabo/bog/fasit")
def bog_fasit(body: FasitBody):
    """A station export as the answer sheet. Kept in memory only; nothing is written and no plant is touched."""
    import base64
    if not nabu_laas.nokkel_ok(body.token):
        return {"status": "error", "error": "laast"}
    if not body.data:
        nabu_fasit.tom()
        return {"status": "done", "fasit": nabu_fasit.status()}
    try:
        raw = base64.b64decode(body.data, validate=False)
        if len(raw) > 60_000_000:
            return {"status": "error", "error": t("Fila er for stor", "The file is too large")}
        return {"status": "done", "fasit": nabu_fasit.sett(raw, body.navn)}
    except ValueError as e:
        return {"status": "error", "error": str(e)}


class LaertBody(BaseModel):
    token: str = ""
    gjor: str = "status"      # status, mappene, glem
    produkt: str = ""


@app.post("/api/nabo/bog/laert")
async def bog_laert(body: LaertBody):
    """What NABU remembers of the units that have been put in place before. Kept on this PC, never sent anywhere."""
    if not nabu_laas.nokkel_ok(body.token):
        return {"status": "error", "error": "laast"}
    if body.gjor == "mappene":
        r = await asyncio.to_thread(nabu_laert.laer_mappene)
    elif body.gjor == "glem":
        return {"status": "done", "laert": nabu_laert.glem(body.produkt)}
    elif body.gjor == "angre":
        return {"status": "done", "laert": nabu_laert.angre()}
    else:
        r = nabu_laert.status()
    return {"status": "done", "laert": r, "filer": len(await asyncio.to_thread(nabu_laert.filer))}


@app.post("/api/nabo/bog/laer")
async def bog_laer(request: Request):
    """One station export, as it is: a network can be a hundred megabytes, so it comes as bytes and not inside JSON."""
    from urllib.parse import unquote
    if not nabu_laas.nokkel_ok(request.headers.get("x-nabu", "")):
        return {"status": "error", "error": "laast"}
    if int(request.headers.get("content-length") or 0) > nabu_laert.STORST:
        return {"status": "error", "error": t("Fila er for stor", "The file is too large")}
    data, navn = await request.body(), unquote(request.headers.get("x-navn", ""))[:120]
    try:
        r = await asyncio.to_thread(nabu_laert.laer, data, re.sub(r"\.bog$", "", navn, flags=re.I) or "stasjon")
    except ValueError as e:
        return {"status": "error", "error": str(e) or t("Fikk ikke lest fila", "Could not read the file")}
    return {"status": "done", "laert": r}


@app.post("/api/nabo/bog/plan")
async def bog_plan(request: Request):
    """One sheet of the drawing of a floor: the words with their places, and the drawing without them. A picture is read by Windows.
    It comes as bytes and is read in memory. Nothing is kept and nothing is sent on."""
    if not nabu_laas.nokkel_ok(request.headers.get("x-nabu", "")):
        return {"status": "error", "error": "laast"}
    if int(request.headers.get("content-length") or 0) > 80_000_000:
        return {"status": "error", "error": "stor"}
    import nabu_plan
    data, ark = await request.body(), request.headers.get("x-ark", "0")
    try:
        r = await (asyncio.to_thread(nabu_plan.ruter, data) if request.headers.get("x-slag") == "ruter" else asyncio.to_thread(nabu_plan.pdf, data, int(ark) if ark.isdigit() else 0))
    except (ValueError, KeyError, TypeError) as e:
        return {"status": "error", "error": str(e) if isinstance(e, ValueError) and str(e) in ("stor", "tom", "pdf", "kryptert") else "lest"}
    return dict(r, status="done")


class LagreBody(BaseModel):
    mappe: str
    navn: str
    data: str      # base64


@app.post("/api/lagre")
def lagre_fil(body: LagreBody):
    """Write one file into a folder you chose. Never over an existing file:
    the same name gets (2), (3) as a browser download would."""
    import base64
    mappe = Path(body.mappe)
    if not mappe.is_absolute() or not mappe.is_dir():
        return {"status": "error", "error": t(f"Fant ikke mappa {body.mappe}", f"Folder not found: {body.mappe}")}
    navn = body.navn.strip()
    if not navn or navn in (".", "..") or _ULOVLIG_FILNAVN.search(navn):
        return {"status": "error", "error": t("Ugyldig filnavn", "Invalid file name")}
    try:
        data = base64.b64decode(body.data, validate=True)
    except Exception:
        return {"status": "error", "error": t("Ugyldig innhold", "Invalid content")}
    maal = mappe / navn
    stamme, ending = maal.stem, maal.suffix
    n = 2
    while maal.exists():
        maal = mappe / f"{stamme} ({n}){ending}"
        n += 1
    try:
        maal.write_bytes(data)
    except OSError as e:
        try:
            maal.unlink(missing_ok=True)                # half a file with the right name is worse than none
        except OSError:
            pass
        return {"status": "error", "error": str(e)}
    return {"status": "done", "sti": str(maal)}


class StiBody(BaseModel):
    sti: str = ""


@app.post("/api/vis-fil")
def vis_fil(body: StiBody):
    """Open Explorer with the file selected."""
    p = Path(body.sti)
    if not p.is_absolute() or not p.exists():
        return {"status": "error", "error": t("Fila finnes ikke", "The file does not exist")}
    if os.name == "nt":
        subprocess.Popen(["explorer", "/select,", str(p)])
    return {"status": "done"}


@app.post("/api/velg-mappe")
async def velg_mappe(body: StiBody):
    """Windows' own folder dialog, for when NABE runs in a browser and has no
    window of its own to ask. Shown on top, since nothing owns it."""
    if os.name != "nt":
        return {"status": "error", "error": t("Bare på Windows", "Windows only")}
    start = body.sti if body.sti and Path(body.sti).is_dir() else str(Path.home())
    ps = (
        "Add-Type -AssemblyName System.Windows.Forms;"
        "$f = New-Object System.Windows.Forms.Form -Property @{TopMost=$true; ShowInTaskbar=$false};"
        "$d = New-Object System.Windows.Forms.FolderBrowserDialog;"
        "$d.Description = 'Hvor skal NABO lagre filene?';"
        f"$d.SelectedPath = '{start.replace(chr(39), chr(39) * 2)}';"
        "if ($d.ShowDialog($f) -eq 'OK') { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d.SelectedPath }"
    )

    def kjor():
        ut = subprocess.run(["powershell", "-NoProfile", "-STA", "-Command", ps], capture_output=True,
                            timeout=600, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return ut.stdout.decode("utf-8", errors="replace").strip()

    try:
        valgt = await asyncio.get_event_loop().run_in_executor(None, kjor)
    except Exception as e:
        return {"status": "error", "error": str(e)}
    return {"status": "done", "mappe": valgt or None}


KABEL_IKKE = re.compile(r"wi-?fi|wlan|wireless|tr[aå]dl|vpn|forti|tap|tun|wireguard|zerotier|tailscale|"
                        r"virtual|vethernet|hyper-v|vmware|virtualbox|docker|wsl|loopback|bluetooth|mobil|cellular",
                        re.IGNORECASE)


@app.get("/api/kabelnett")
def kabelnett():
    """The networks a cable from this PC goes into, for the search on start.

    Not the adapter with internet (that is the office or 4G), not Wi-Fi,
    tunnels or virtual switches - what is left is the cable into a plant.
    A large subnet is narrowed to the /24 the PC sits in: a broadcast there
    is the whole cabinet, and a /16 would be a long sweep nobody asked for."""
    try:
        kort = list_interfaces()
        primar = detect_local_ip()
    except Exception:
        return {"status": "done", "nett": []}
    ut = []
    for k in kort:
        if k["ip"] == primar or KABEL_IKKE.search(k["interface"]) or not (16 <= k["prefix"] <= 30):
            continue
        ip = ipaddress.IPv4Address(k["ip"])
        if not ip.is_private:
            continue
        net = ipaddress.IPv4Network(f'{k["ip"]}/{max(k["prefix"], 24)}', strict=False)
        ut.append({"interface": k["interface"], "ip": k["ip"], "cidr": str(net)})
    return {"status": "done", "nett": ut[:2]}


@app.get("/api/forslag")
def forslag(ip: str):
    """Ranges worth scanning from this adapter: its routes, and the sites
    remembered here that Windows would reach through it."""
    try:
        ipaddress.IPv4Address(ip)
    except ValueError:
        return {"status": "error", "error": t("Ugyldig IP", "Invalid IP")}
    ruter = ruter_via(ip)
    nett = [ipaddress.IPv4Network(r["cidr"]) for r in ruter]
    anlegg = []
    for key, s in sorted(SITES.items(), key=lambda kv: -(kv[1].get("sist") or 0)):
        # Through a route of this adapter, or scanned from this address before.
        # Not via the default route: that would put every site of every VPN
        # under Wi-Fi as soon as the tunnel is down.
        try:
            hosts, net = parse_target((s.get("ranges") or key.split(" "))[0])
            forste = ipaddress.IPv4Address(hosts[0] if hosts else str(net.network_address + 1))
        except Exception:
            _feil("forslag")
            continue
        lokal = str(s.get("lokal") or "").split("/")[0]
        if lokal != ip and not any(forste in n for n in nett):
            continue
        anlegg.append({"key": key, "navn": s.get("navn") or "",
                       "enheter": len(s.get("enheter") or []), "sist": s.get("sist")})
        if len(anlegg) >= 4:
            break
    return {"status": "done", "ruter": ruter, "anlegg": anlegg}



# --------------------------------------------------------------- port sharing
# The failure this catches took a site visit to understand.
#
# BACnet/IP is a fixed port, so every BACnet tool on the machine wants UDP
# 47808. On Windows a second bind to it does not fail - it is accepted, and
# then one of the two processes quietly stops receiving. bacpypes3 builds its
# transports in a background task, so even a bind that does fail never reaches
# the try/except around the call; /api/start answers "done" either way.
#
# The result is a tool that says it is connected, shows the right adapter, and
# finds nothing. Which is exactly what it looks like when the cable is in the
# wrong port, so that is where you go looking.
#
# Our own colleagues hit the same shape of problem with YABE, where the fix is
# Udp_ExclusiveUseOfSocket=False. Same root: two programs, one socket.
PORT_SETT = [False]                 # whether Windows told who holds the ports the last time it was asked


def port_naboer(port: int = None) -> List[Dict[str, Any]]:
    """Other processes holding the BACnet port on the interface we are using.

    The interface matters. Two programs bound to 47808 on different adapters
    do not collide - the server copy on one NIC and this one on the VPN is a
    normal arrangement, and warning about it would teach people to ignore the
    warning that matters. Only the same address collides, or 0.0.0.0, which
    takes every adapter including ours.
    """
    port = port or BACNET_PORT
    meg = os.getpid()
    ut: List[Dict[str, Any]] = []
    PORT_SETT[0] = False
    try:
        import psutil
    except Exception:
        return ut
    mine = set(POOL) or {(state.get("local_address") or "").split("/")[0].split(":")[0]}
    mine.discard("")
    try:
        for c in psutil.net_connections(kind="udp4"):
            if not c.laddr or c.laddr.port != port:
                continue
            if not c.pid or c.pid == meg:
                continue
            deres = c.laddr.ip
            if mine and deres not in mine and deres != "0.0.0.0" and "0.0.0.0" not in mine:
                continue
            try:
                navn = psutil.Process(c.pid).name()
            except Exception:
                navn = "ukjent program"
            if not any(x["pid"] == c.pid for x in ut):
                ut.append({"pid": c.pid, "name": navn, "ip": c.laddr.ip})
        PORT_SETT[0] = True
    except Exception:
        # psutil trenger rettigheter for enkelte prosesser; da er delvis svar
        # bedre enn ingen, og ingen svar bedre enn en feilmelding.
        pass
    return ut


def port_advarsel(naboer: List[Dict[str, Any]]) -> Optional[str]:
    if not naboer:
        return None
    hvem = ", ".join(f"{n['name']} (PID {n['pid']})" for n in naboer[:3])
    return t(
        f"Et annet program lytter også på UDP {BACNET_PORT}: {hvem}. "
        "Windows tillater det, men da er det tilfeldig hvem av dere som får "
        "svarene fra anlegget - og den andre finner ingenting uten å si fra. "
        "Lukk det andre BACnet-verktøyet og trykk «Koble til på nytt», eller "
        "trykk «Bruk egen port» så bytter NABE til en ledig port selv.",
        f"Another program is also listening on UDP {BACNET_PORT}: {hvem}. "
        "Windows allows it, but then it is chance which of you gets the "
        "replies from the plant - and the other finds nothing without saying so. "
        "Close the other BACnet tool and press “Reconnect”, or "
        "press “Use own port” and NABE moves to a free port by itself.")


_BACNET_ADR = re.compile(r"(?=.*[\d*])[0-9a-fA-FxX.:*@/'\[\]]{1,60}")


class UgyldigAdresse(ValueError):
    """Something that is not a BACnet address was asked for as one: a Modbus device, a typing error, an address without a device."""

    def __init__(self, adresse: str):
        super().__init__(t(f"«{adresse[:80]}» er ikke en BACnet-adresse.", f"“{adresse[:80]}” is not a BACnet address."))


def device_address(spec) -> Address:
    """Turn whatever a device reported about itself back into an Address.

    This used to be `device_address(spec)` in eleven places, which looks
    harmless because 47808 is the default anyway. It is not harmless: it is
    string concatenation onto something that is not always a bare IP, and
    Address then refuses the result outright.

      10.121.42.84          -> fine either way, 47808 is the default
      10.121.42.84:47809    -> ValueError, a plant on a non-standard port
      50:2                  -> ValueError, a device behind a gateway

    The last one is the one that cost us a site visit. A router or a protocol
    gateway - a FieldServer ProtoNode, say - presents the equipment behind it
    as devices on its own BACnet network, and an I-Am from one of those has a
    remote station as its source, printed "network:mac", not an IP. Who-Is
    found them, they appeared in the list, and every read failed, because the
    address they came back on was never a valid address again.

    Address already understands all three forms. Handing it the string
    unchanged is both shorter and correct.
    """
    tekst = str(spec).strip()
    if not _BACNET_ADR.fullmatch(tekst):               # Address looks a name up in DNS, and the whole program waits three seconds for that
        raise UgyldigAdresse(tekst)
    try:
        return Address(tekst)
    except (ValueError, RuntimeError, TypeError) as e:
        raise UgyldigAdresse(tekst) from e


@app.exception_handler(UgyldigAdresse)
async def _ugyldig_adresse(_: Request, e: UgyldigAdresse):
    """Said like every other thing that went wrong, so the page shows a sentence and not «Internal Server Error»."""
    return JSONResponse({"status": "error", "error": str(e)})


# ------------------------------------------------------------------ adapters
# One BACnet stack per network adapter in use. A PC with a cable, a FortiClient
# tunnel and a WireGuard tunnel can talk to a plant behind each of them at the
# same time: every address is sent from the adapter it is routed through, and
# each adapter keeps its own socket, BBMD registration and traffic.
#
# `state` still names the main adapter, the one picked in the page. It is where
# a broadcast goes when nothing says otherwise, and what the rest of the page
# calls "the adapter". POOL holds all of them, keyed by the adapter's own IP.
POOL: Dict[str, Dict[str, Any]] = {}
DEVICE_KORT: Dict[str, str] = {}      # device address -> adapter IP it was found through
_POOL_LAS: Dict[str, asyncio.Lock] = {}
TILLAT_LOOPBACK = _env("TILLAT_LOOPBACK", "") == "1"      # the self-test binds 127.0.0.x


def _ip_of(spec) -> str:
    return str(spec or "").split("/")[0].split(":")[0]


def _pool_las(ip: str) -> asyncio.Lock:
    return _POOL_LAS.setdefault(ip, asyncio.Lock())


def _kort_navn(ip: str) -> str:
    try:
        return next((e["interface"] for e in list_interfaces() if e["ip"] == ip), "")
    except Exception:
        return ""


def _kort_liste() -> List[Dict[str, Any]]:
    ut = []
    try:
        finnes = {k["ip"] for k in list_interfaces()}
    except Exception:
        finnes = set()
    for ip, e in POOL.items():
        ut.append({"ip": ip, "local_address": e["local"], "interface": e.get("interface") or "",
                   "bbmd": e.get("bbmd"), "primary": ip == state.get("primary"),
                   "borte": bool(finnes) and ip not in finnes and not ip.startswith("127."),
                   "enheter": sum(1 for v in DEVICE_KORT.values() if v == ip)})
    return ut


async def _sjekk_binding(local_address: str) -> None:
    """Raise if the address and port cannot be bound. BACpypes binds in the background, so without this a
    taken port or an address the PC no longer has looks like a good connection where nothing ever answers."""
    vert, _, port = local_address.partition(":")
    mal = (vert.split("/")[0], int(port or BACNET_PORT))
    for forsok in range(6):                      # a socket just closed may need a moment
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.bind(mal)
            return
        except OSError:
            if forsok == 5:
                raise
        finally:
            s.close()
        await asyncio.sleep(0.2)


def _bindefeil(e: Exception, local_address: str) -> str:
    """What a failed bind means, in words."""
    ip = local_address.split("/")[0].split(":")[0]
    kode = getattr(e, "winerror", None) or getattr(e, "errno", None)
    if kode in (10049, errno.EADDRNOTAVAIL):
        return t(f"Adressen {ip} finnes ikke lenger på denne PC-en. VPN eller nettverkskortet har trolig fått ny adresse. Velg kortet på nytt.",
                 f"The address {ip} is no longer on this PC. The VPN or the adapter has probably got a new one. Pick the adapter again.")
    if kode in (10048, 10013, errno.EADDRINUSE, errno.EACCES):
        port = local_address.partition(":")[2] or str(BACNET_PORT)
        return t(f"UDP-port {port} er opptatt av et annet program. Lukk andre BACnet-verktøy (YABE, leverandørverktøy, en annen kopi av NABE) og prøv igjen.",
                 f"UDP port {port} is in use by another program. Close other BACnet tools (YABE, vendor tools, a second copy of NABE) and try again.")
    return str(e)


async def _open_app(local_address: str, bbmd: Optional[str] = None, primary: bool = True):
    """
    Bind the BACnet stack, as an ordinary device or as a foreign device.

    A foreign device registers with a BBMD and hands it its broadcasts, which
    the BBMD then repeats on its own network. That is how one Who-Is over a
    VPN reaches a whole building - MS/TP behind routers included - and only
    that building, however many others share the tunnel.
    """
    await _sjekk_binding(local_address)
    addr = IPv4Address(local_address)
    device_obj = build_device_object()
    if bbmd:
        bacnet_app = ForeignApplication(device_obj, addr)
        bacnet_app.register(IPv4Address(bbmd), 300)
    else:
        bacnet_app = NormalApplication(device_obj, addr)
    ip = _ip_of(local_address)
    bacnet_app._nabe_ip, bacnet_app._nabe_local, bacnet_app._nabe_bbmd = ip, local_address, bbmd
    _trafikk_installer(bacnet_app)
    # The transports are created asynchronously; give them a moment to
    # exist before resizing their buffers.
    await asyncio.sleep(0.3)
    rcvbuf = _enlarge_socket_buffers(bacnet_app)
    POOL[ip] = {"app": bacnet_app, "local": local_address, "bbmd": bbmd, "interface": _kort_navn(ip)}
    if primary or state["app"] is None:
        state["app"], state["local_address"], state["bbmd"], state["primary"] = bacnet_app, local_address, bbmd, ip
    return bacnet_app, rcvbuf


# Adapters a reconnect could not bind again: tried once more on the next one.
MISTET: Dict[str, tuple] = {}


def _close_app(ip: Optional[str] = None) -> None:
    """Close one adapter's stack, or all of them."""
    ips = [ip] if ip else list(POOL)
    if not ip:
        _cov_stopp_alle()
    for i in ips:
        e = POOL.pop(i, None)
        if e is None:
            continue
        a = e["app"]
        if ip:
            _cov_stopp_for(a)
        try:
            if e.get("bbmd"):
                a.unregister()
        except Exception:
            pass
        try:
            a.close()
        except Exception:
            pass
    if not POOL:
        state["app"] = state["local_address"] = state["bbmd"] = state["primary"] = None
    elif state.get("primary") not in POOL:
        # The main adapter went away; the next one takes over.
        nytt = next(iter(POOL))
        e = POOL[nytt]
        state["app"], state["local_address"], state["bbmd"], state["primary"] = e["app"], e["local"], e.get("bbmd"), nytt


def _lokal_for(ip: str) -> Optional[str]:
    """The CIDR (with the configured port) an adapter should be bound as."""
    for e in list_interfaces():
        if e["ip"] == ip:
            return _with_port(e["cidr"])
    if TILLAT_LOOPBACK and ip.startswith("127."):
        return _with_port(f"{ip}/8")
    return None


async def _switch_bbmd(bbmd: Optional[str], ip: Optional[str] = None):
    """Rebind one adapter, registered with `bbmd` or not. Default: the main one."""
    ip = ip or state.get("primary")
    async with _pool_las(ip):
        e = POOL.get(ip)
        if e is not None and e.get("bbmd") == bbmd:
            return e["app"]
        local = e["local"] if e else _lokal_for(ip)
        primary = ip == state.get("primary")
        _close_app(ip)
        # The old socket has to be gone before the same port is bound again.
        await asyncio.sleep(0.2)
        bacnet_app, _ = await _open_app(local, bbmd, primary=primary)
        return bacnet_app


def _adapter_for(address, via: Optional[str] = None) -> Optional[str]:
    """The adapter IP an address should be sent from: where it was found, else
    where the routing table sends it. Gateways and other non-IP addresses stay
    on the main adapter."""
    if via:
        return via
    k = DEVICE_KORT.get(str(address)) or DEVICE_KORT.get(_ip_of(address))
    if k:
        return k
    host = _ip_of(address)
    try:
        ipaddress.IPv4Address(host)
        return kort_for(host)
    except Exception:
        return state.get("primary")


IKKE_BACNET = ("mb:", "mr:", "ms:", "kx:", "mu:")          # an address that is not a BACnet one says so in its first letters


class ModbusUstottet(Exception):
    """A BACnet-only request (schedules, alarms, clock, writes) aimed at a Modbus device."""


@app.exception_handler(ModbusUstottet)
async def _modbus_ustottet(_request, _exc):
    return JSONResponse({"status": "error", "error": t(
        "Dette finnes bare for BACnet. Modbus, KNX og M-Bus er bare lesbare i NABE.",
        "This exists for BACnet only. Modbus, KNX and M-Bus are read only in NABE.")})


async def _app_for(address, via: Optional[str] = None):
    """The BACnet stack for an address, opened when it is needed. None while
    not connected at all. An adapter that cannot be bound (the port is taken on
    it, or it is gone) falls back to the main one, as before."""
    if str(address).startswith(IKKE_BACNET):
        raise ModbusUstottet()
    prim = state["app"]
    if prim is None:
        return None
    ip = _adapter_for(address, via)
    if not ip or ip == state.get("primary"):
        return prim
    e = POOL.get(ip)
    if e is not None:
        return e["app"]
    async with _pool_las(ip):
        e = POOL.get(ip)
        if e is not None:
            return e["app"]
        try:
            local = _lokal_for(ip)
            if not local:
                return prim
            bacnet_app, _ = await _open_app(local, None, primary=False)
            return bacnet_app
        except Exception:
            return prim


# When each device last answered a scan, by address. A site whose devices answered minutes ago is in reach,
# whatever the routing table says: behind a full-tunnel VPN there is no route of its own to see.
HORT: Dict[str, float] = {}


def _noter_enheter(devices: List[Dict[str, Any]], ip: Optional[str]) -> None:
    """Remember which adapter found each device, so reads go the same way."""
    if not ip:
        return
    naa = time.time()
    for d in devices:
        if d.get("address"):
            DEVICE_KORT[str(d["address"])] = ip
            HORT[str(d["address"])] = naa


def _hovedkort_etter_funn(kort: Optional[str], funnet: int) -> None:
    """The main adapter is the one the plant is on. Connecting picks an
    adapter before anything is known; when the first devices turn up behind
    another one, and the main adapter has none, that one takes over. Both
    stay open, only the label and the fallback move."""
    prim = state.get("primary")
    if not funnet or not kort or kort == prim or kort not in POOL:
        return
    if any(v == prim for v in DEVICE_KORT.values()):
        return
    e = POOL[kort]
    state["app"], state["local_address"], state["bbmd"], state["primary"] = (
        e["app"], e["local"], e.get("bbmd"), kort)


async def _vakt_kort() -> None:
    """An adapter that has gone (a tunnel taken down, a cable pulled) leaves a
    dead socket behind. It is closed here, so the next request binds afresh
    instead of sending into nothing."""
    while True:
        await asyncio.sleep(3)
        try:
            oppe = {e["ip"] for e in await asyncio.to_thread(list_interfaces)}      # Windows can be slow to answer, and nothing else is to wait for it
        except Exception:
            continue
        for ip in list(POOL):
            if ip not in oppe and not (TILLAT_LOOPBACK and ip.startswith("127.")):
                _close_app(ip)


@app.on_event("startup")
async def _start_kortvakt():
    BAKGRUNN.append(asyncio.get_running_loop().create_task(_vakt_kort()))


async def _wait_registration(bacnet_app, timeout: float = 6.0) -> int:
    """-1 no answer, 0 accepted, >0 the BBMD's NAK code."""
    loop = asyncio.get_event_loop()
    end = loop.time() + timeout
    while loop.time() < end:
        status = bacnet_app.foreign.bbmdRegistrationStatus
        if status >= 0:
            return status
        await asyncio.sleep(0.1)
    return -1


START_LAS = asyncio.Lock()


@app.post("/api/start")
async def start_proxy(body: StartBody):
    """Two windows that open at the same time both ask for this. The second waits, and finds it running: without the wait
    it was told that some other program had the port, and that program was NABE."""
    async with START_LAS:
        return await _start_proxy(body)


async def _start_proxy(body: StartBody):
    if state["app"] is not None:
        # Asking for another adapter makes it the main one. The others stay
        # up: devices already found keep being read through theirs.
        if body.local_address and _ip_of(resolve_local_address(body.local_address)) != state.get("primary"):
            try:
                local_address = resolve_local_address(body.local_address)
                ip = _ip_of(local_address)
                async with _pool_las(ip):
                    if ip not in POOL:
                        await _open_app(local_address, None, primary=True)
                    else:
                        e = POOL[ip]
                        state["app"], state["local_address"], state["bbmd"], state["primary"] = (
                            e["app"], e["local"], e.get("bbmd"), ip)
                naboer = port_naboer()
                return {"status": "done", "local_address": local_address, "rcvbuf": 0,
                        "port_naboer": naboer, "port_advarsel": port_advarsel(naboer)}
            except OSError as e:
                return {"status": "error", "error": _bindefeil(e, local_address)}
            except Exception as e:
                return {"status": "error", "error": str(e)}
        return {"status": "already-running", "local_address": state["local_address"]}
    try:
        local_address = resolve_local_address(body.local_address)
        bacnet_app, rcvbuf = await _open_app(local_address)
        naboer = port_naboer()
        return {"status": "done", "local_address": local_address,
                "rcvbuf": rcvbuf, "port_naboer": naboer,
                "port_advarsel": port_advarsel(naboer)}
    except OSError as e:
        # The one failure worth explaining rather than reporting. BACnet/IP is
        # a fixed port, so any other BACnet program on this PC - YABE, a vendor
        # tool, a second copy of this one - holds it and this bind fails.
        opptatt = getattr(e, "winerror", None) == 10048 or e.errno in (
            errno.EADDRINUSE, errno.EACCES)
        return {"status": "error", "error": _bindefeil(e, local_address), "port_opptatt": opptatt}
    except Exception as e:
        return {"status": "error", "error": str(e)}


@app.post("/api/stop")
async def stop_proxy():
    MISTET.clear()
    _close_app()
    return {"status": "done"}


class ReconnectBody(BaseModel):
    ip: Optional[str] = None


class SvarAdresserBody(BaseModel):
    adresser: List[str]


@app.post("/api/svar")
async def svarer_na(body: SvarAdresserBody):
    """Which of these known devices answer right now. Each is asked directly, with a
    retry, out of the adapter that reads it: a fast sweep over a VPN misses one device in
    a few on any given round, and "did not answer" should not rest on that."""
    adr = [a for a in dict.fromkeys(body.adresser) if _plain_ip(a)][:300]
    sv = await asyncio.gather(*[_svarer_adresse(a, 0.0, 6.0) for a in adr])
    return {"status": "done", "svar": {a: s for a, s in zip(adr, sv)}}


class PortBody(BaseModel):
    port: Optional[int] = None


@app.post("/api/port")
async def bytt_port(body: PortBody):
    """Move NABE to another local UDP port and bind every adapter in use again.
    Without a port: the first one in BACnet's own range (47808-47823) nobody
    else on this PC is listening on. The choice is kept for next start."""
    global BACNET_PORT
    port = body.port
    if port is None:
        port = next((p for p in range(47809, 47824) if not port_naboer(p)), None)
        if port is None:
            return {"status": "error", "error": t("Fant ingen ledig port mellom 47809 og 47823.",
                                                  "Found no free port between 47809 and 47823.")}
    if not 1024 <= port <= 65535:
        return {"status": "error", "error": t("Porten må være mellom 1024 og 65535.", "The port must be between 1024 and 65535.")}
    forrige = BACNET_PORT
    BACNET_PORT = port
    try:
        PORT_FIL.write_text(json.dumps({"port": port}), encoding="utf-8")
    except OSError:
        pass
    info = [(ip, e.get("bbmd"), ip == state.get("primary")) for ip, e in POOL.items()]
    ut = []
    for ip, bbmd, hoved in sorted(info, key=lambda x: not x[2]):
        async with _pool_las(ip):
            _close_app(ip)
            try:
                await _open_app(_lokal_for(ip), bbmd, primary=hoved)
                ut.append({"ip": ip, "ok": True})
            except Exception as ex:
                ut.append({"ip": ip, "ok": False, "error": str(ex)})
    _SVAR_ADR.clear()
    return {"status": "done", "port": port, "forrige": forrige, "kort": ut}


@app.post("/api/reconnect")
async def reconnect(body: ReconnectBody):
    """Bind the adapters in use again, each as it was (same address, same BBMD),
    main adapter first. One adapter when `ip` is given, otherwise all of them.

    Stopping everything and starting only the main adapter, which is what the
    button used to do, quietly dropped the other site: its devices stayed in the
    list and stopped answering until something happened to open that adapter again."""
    mal = [body.ip] if body.ip else list(POOL) + [i for i in MISTET if i not in POOL]
    info = []
    for ip in mal:
        e = POOL.get(ip)
        if not e and ip in MISTET:
            lokal, bbmd, hoved, navn = MISTET[ip]
            info.append((ip, lokal, bbmd, hoved, navn))
        if e:
            info.append((ip, e["local"], e.get("bbmd"), ip == state.get("primary"), e.get("interface") or ""))
    if not info:
        return {"status": "error", "error": t("Ingen kort er i bruk å koble til på nytt.", "No adapter in use to reconnect.")}
    ut = []
    for ip, lokal, bbmd, hoved, navn in sorted(info, key=lambda x: not x[3]):
        async with _pool_las(ip):
            _close_app(ip)
            # A VPN that has reconnected hands the same adapter a new address: follow the adapter, not the number
            ny_ip = ip
            kort = list_interfaces()
            if navn and not any(k["ip"] == ip for k in kort):
                treff = next((k for k in kort if k["interface"] == navn), None)
                if treff:
                    ny_ip = treff["ip"]
                    port = lokal.partition(":")[2]
                    lokal = f"{ny_ip}/{treff['prefix']}" + (f":{port}" if port else "")
            try:
                await _open_app(lokal, bbmd, primary=hoved)
                if ny_ip != ip:
                    for adr, k in list(DEVICE_KORT.items()):
                        if k == ip:
                            DEVICE_KORT[adr] = ny_ip
                ut.append({"ip": ny_ip, "interface": navn or _kort_navn(ny_ip), "ok": True, "ny_adresse": ny_ip if ny_ip != ip else None})
            except Exception as ex:
                # Kept in the list as it was, so it can be tried again once the cable or the VPN is back
                if ip not in POOL:
                    MISTET[ip] = (lokal, bbmd, hoved, navn)
                feil = _bindefeil(ex, lokal) if isinstance(ex, OSError) else str(ex)
                ut.append({"ip": ip, "interface": navn, "ok": False, "error": feil})
            else:
                MISTET.pop(ip, None)
    _SVAR_ADR.clear()
    return {"status": "done", "kort": ut}


def _local_network(lokal: Optional[str] = None) -> Optional[ipaddress.IPv4Network]:
    """The subnet an adapter is bound on, or None for a /32 tunnel address."""
    lokal = lokal or state.get("local_address")
    if not lokal:
        return None
    try:
        nett = ipaddress.ip_interface(lokal.split(":")[0]).network
    except ValueError:
        return None
    return nett if nett.prefixlen < 32 else None


def _is_local(net: ipaddress.IPv4Network, lokal_adresse: Optional[str] = None) -> bool:
    lokal = _local_network(lokal_adresse)
    return lokal is not None and net.subnet_of(lokal)


async def scan_broadcast(bacnet_app, net: ipaddress.IPv4Network, timeout: float,
                         hosts: Optional[List[str]] = None):
    """
    Who-Is, sent the way the network in question can actually carry it.

    On our own subnet it goes out as a real BACnet broadcast to every network
    (DNET 65535). Routers repeat that onto their MS/TP side, and devices that
    ignore a unicast frame which merely happens to be addressed to .255 still
    answer it. The directed .255 form the tool used to send alone was, as far
    as BACnet is concerned, a unicast to one odd address - so locally it
    missed exactly the controllers behind routers.

    Through a BBMD it is handed to the BBMD to repeat in its own building.
    Off-subnet without one, the directed .255 is the only thing left to try.
    """
    bbmd = getattr(bacnet_app, "_nabe_bbmd", None)
    if bbmd:
        destination = Address("*:*")
        broadcast_ip = f"BBMD {bbmd}"
    elif _is_local(net, getattr(bacnet_app, "_nabe_local", None)):
        destination = Address("*:*")
        broadcast_ip = "*:* (lokal kringkasting)"
    else:
        destination = None
        broadcast_ip = str(net.broadcast_address)
    devices = await _who_is(bacnet_app, destination or device_address(broadcast_ip), timeout)
    if hosts is not None and not bbmd:
        # A range like .10-40 still gets a whole-subnet broadcast; keep what
        # was asked for. Devices behind a router have no IP and are kept.
        wanted = set(hosts)
        if len(wanted) == 1:
            devices = [d for d in devices if d["address"] in wanted]
        else:
            devices = [d for d in devices if d["address"] in wanted
                       or not _plain_ip(d["address"])]
    return devices, broadcast_ip


def _plain_ip(a: str) -> bool:
    try:
        ipaddress.IPv4Address(a.split(":")[0])
        return ":" not in a or a.split(":")[1].isdigit()
    except ValueError:
        return False


async def _who_is(bacnet_app, destination, timeout: float):

    # Build the Who-Is request manually and send it as a *directed broadcast*
    # to the target subnet's broadcast address. We deliberately do NOT use
    # bacpypes3's app.who_is(address=...) helper here: passing a destination
    # address to who_is() also makes it *filter incoming I-Am replies by
    # that exact source address* (it assumes you're probing one specific
    # device), which would silently reject every real device response,
    # since devices reply from their own unicast IP, never from the
    # broadcast address itself. Building the WhoIsFuture with address=None
    # collects all I-Am replies while still targeting the chosen subnet.
    who_is = WhoIsRequest(destination=destination)

    if not hasattr(bacnet_app, "_who_is_futures"):
        bacnet_app._who_is_futures = []

    who_is_future = WhoIsFuture(bacnet_app, None, None, None, timeout)
    bacnet_app._who_is_futures.append(who_is_future)
    bacnet_app.request(who_is)

    try:
        i_ams = await asyncio.wait_for(who_is_future.future, timeout=timeout + 2)
    except asyncio.TimeoutError:
        i_ams = []

    devices = []
    for i_am in i_ams or []:
        try:
            devices.append({
                "device_instance": i_am.iAmDeviceIdentifier[1],
                "address": str(i_am.pduSource),
                "object_name": None,
                "max_apdu": i_am.maxAPDULengthAccepted,
                "segmentation": str(i_am.segmentationSupported),
                "vendor_id": i_am.vendorID,
            })
        except Exception:
            continue
    return devices


class Pacer:
    """Spread outgoing probes over time instead of firing them in a burst.

    A semaphore limits how many probes are *in flight*; it does nothing about
    how fast they leave. With 40 permits, 40 datagrams hit the tunnel in the
    same millisecond. This hands out send slots no closer together than
    `interval`, so the packet rate is bounded independently of concurrency.
    """

    def __init__(self, interval: float):
        self.interval = max(0.0, interval)
        self._next = 0.0
        self._lock = asyncio.Lock()

    async def wait(self):
        if not self.interval:
            return
        async with self._lock:
            now = asyncio.get_event_loop().time()
            delay = self._next - now
            self._next = max(now, self._next) + self.interval
        if delay > 0:
            await asyncio.sleep(delay)


async def probe_host_unicast(bacnet_app, ip: str, per_host_timeout: float,
                             sem: asyncio.Semaphore, pacer=None):
    async with sem:
        if pacer is not None:
            await pacer.wait()
        addr = device_address(ip)
        try:
            # 4194303 is the BACnet "instance unknown" wildcard: a device
            # receiving a request addressed to device,4194303 is expected
            # to respond as if it were addressed by its own real instance.
            oid = await asyncio.wait_for(
                bacnet_app.read_property(addr, "device,4194303", "object-identifier"),
                timeout=per_host_timeout,
            )
            device_instance = oid[1] if oid is not None else None
        except ErrorRejectAbortNack:
            # Something answered - it just refused the wildcard. Some
            # controllers (and every bacpypes3 simulator) do. A Who-Is sent
            # straight to the address gets its real instance instead.
            try:
                i_ams = await asyncio.wait_for(
                    bacnet_app.who_is(address=addr, timeout=max(1, int(per_host_timeout + 0.5))),
                    timeout=per_host_timeout + 1.5)
            except COMM_ERRORS:
                return None
            if not i_ams:
                return None
            device_instance = i_ams[0].iAmDeviceIdentifier[1]
        except COMM_ERRORS:
            return None

        # Ask for name and vendor addressed to the real instance. Some
        # controllers answer the wildcard only for object-identifier and
        # reject everything else sent to 4194303, which is how a device
        # ended up listed as "Ukjent" with no name.
        real = f"device,{device_instance}" if device_instance is not None else "device,4194303"
        object_name = None
        vendor_name = None
        for objid in (real, "device,4194303"):
            if object_name is None:
                try:
                    object_name = await bc.read_retry(
                        bacnet_app, addr, objid, "object-name",
                        attempts=2, timeout=max(per_host_timeout, 2.0))
                except COMM_ERRORS:
                    pass
            if vendor_name is None:
                try:
                    vendor_name = await bc.read_retry(
                        bacnet_app, addr, objid, "vendor-name",
                        attempts=2, timeout=max(per_host_timeout, 2.0))
                except COMM_ERRORS:
                    pass
            if object_name is not None and vendor_name is not None:
                break

        vendor_id = None
        if vendor_name is None:
            # No name: the number the vendor was given by ASHRAE is shorter to ask for and is still enough to tell who made it
            try:
                vid = await bc.read_retry(bacnet_app, addr, real, "vendor-identifier",
                                          attempts=2, timeout=max(per_host_timeout, 2.0))
                vendor_id = int(vid) if vid is not None else None
            except COMM_ERRORS:
                pass
        return {
            "device_instance": device_instance,
            "address": ip,
            "object_name": bc.enhetsnavn(object_name, device_instance) if object_name is not None else None,
            "vendor_name": str(vendor_name) if vendor_name is not None else None,
            **({"vendor_id": vendor_id} if vendor_id is not None else {}),
        }


async def berik_navn(bacnet_app, devices: List[Dict[str, Any]], timeout: float = 2.0,
                     samtidig: int = 16):
    """
    Ask each device found by Who-Is for its name and vendor.

    An I-Am carries the instance and a vendor number, nothing else. The sweep
    asks for the name as part of probing, but a Who-Is on our own subnet or
    through a BBMD did not ask at all - so a Beckhoff on the cable came up as
    "-" while the same controller over a VPN had its name.
    """
    def mangler(d):
        return d.get("device_instance") is not None and (d.get("object_name") is None or (d.get("vendor_name") is None and d.get("vendor_id") is None))

    async def runde(liste, tid, par):
        sem = asyncio.Semaphore(par)

        async def en(d):
            async with sem:
                addr = device_address(d["address"])
                objid = f"device,{d['device_instance']}"
                for prop, felt in (("object-name", "object_name"), ("vendor-name", "vendor_name"), ("vendor-identifier", "vendor_id")):
                    if d.get(felt) is not None or (felt == "vendor_id" and d.get("vendor_name") is not None):
                        continue
                    try:
                        v = await bc.read_retry(bacnet_app, addr, objid, prop, attempts=2, timeout=tid)
                        if v is not None:
                            d[felt] = int(v) if felt == "vendor_id" else bc.enhetsnavn(v, d["device_instance"]) if felt == "object_name" else str(v)
                    except ErrorRejectAbortNack:
                        pass                         # it answered, only not that
                    except COMM_ERRORS:
                        return                       # silent: two more questions into the same silence held the rest up for half a minute
                    except Exception:
                        pass

        await asyncio.gather(*(en(d) for d in liste))

    await runde([d for d in devices if mangler(d)], timeout, samtidig)
    # A second go at the ones that still said nothing, one at a time and with more patience: over a VPN, or with a busy
    # controller, the first answer is often lost, and a device left as "Ukjent" costs the technician more than a second of waiting
    igjen = [d for d in devices if mangler(d)]
    if igjen:
        await runde(igjen, max(timeout, 4.0), 3)


async def _sok_fort(bacnet_app, hosts: List[str], thorough: bool, job=None) -> Optional[List[Dict[str, Any]]]:
    """The quick search (nabe_sok): every address is asked at once and the answers are taken as they come.

    The controllers that are known from before and stay silent get a second go through the ordinary socket: some answer
    only to the port they are used to. None when the search could not get a socket at all."""
    lokal = str(getattr(bacnet_app, "_nabe_local", "") or "").split("/")[0].split(":")[0]
    if not lokal or any(not _plain_ip(h) for h in hosts):
        return None
    mine = set(hosts)
    kjente = [str(d.get("address")) for st in SITES.values() for d in (st.get("enheter") or []) if str(d.get("address")) in mine]
    stopp = threading.Event()

    def meld(st):
        if job is None:
            return
        job["phase"] = {"sok": t("søker", "searching"), "stille": t("spør de stille en gang til", "asking the silent ones again"), "navn": t("henter navn", "fetching names")}[st["fase"]]
        job["total"], job["done"], job["found"] = st["total"], st["done"], len(st["funnet"])
        if st["funnet"]:
            job["devices"] = [dict(d) for d in _sorted_devices(dict(st["funnet"]))]

    runder, maks = (3, 9) if thorough and len(hosts) <= 4096 else (2, 2)
    startet = time.time()
    try:
        ut = await asyncio.get_event_loop().run_in_executor(None, lambda: nabe_sok.sok(
            lokal, hosts, runder=runder, maks=maks, takt=600.0 if len(hosts) <= 4096 else 1500.0, taalmodig=thorough and len(hosts) <= 16,
            kjente=kjente, stopp=stopp, meld=meld))
    except asyncio.CancelledError:
        stopp.set()
        raise
    except OSError:
        return None
    finally:
        stopp.set()
    funnet = ut["funnet"]
    _trafikk_sok(ut, hosts, startet, lokal)
    if job is not None:
        job["bbmder"] = ut["bbmd"]
    igjen = [a for a in dict.fromkeys(ut["avviste"] + (kjente if thorough else [])) if a not in funnet][:64]
    if igjen:
        if job is not None:
            job["phase"] = t("spør kjente enheter en gang til", "asking known devices once more")
        sem = asyncio.Semaphore(8)
        for d in await asyncio.gather(*[probe_host_unicast(bacnet_app, a, 2.5, sem) for a in igjen]):
            if d:
                funnet[d["address"]] = d
                if job is not None:
                    job["devices"], job["found"] = [dict(x) for x in _sorted_devices(dict(funnet))], len(funnet)
    return list(funnet.values())


async def scan_unicast_sweep(bacnet_app, hosts: List[str],
                             per_host_timeout: float, concurrency: int,
                             thorough: bool = True, job=None,
                             plan_override=None):
    """
    Sweep the range, then re-probe whatever stayed silent.

    Timings come from a hotel VPN, which is the hard case. Two things were
    measured there and both shape this:

    1. A device that answers at all answers in about 90 ms. Waiting 2.5-4 s
       per address therefore buys nothing from live devices and costs the
       whole scan, because an empty address always burns the full timeout
       and most addresses in a /24 are empty. Short timeouts, not clever
       concurrency, are what make a sweep fast.
    2. Reachability of an individual device drifts minute to minute. The
       same controller answered 6/8 probes, then 0/8 half an hour later,
       while a scan running in between found it every time. So a single
       silent probe means very little, and the fix for that is more
       attempts - not a longer wait on each one.
    """
    if not plan_override and hosts:
        fort = await _sok_fort(bacnet_app, hosts, thorough, job)
        if fort is not None:
            return fort, len(hosts)

    # What follows asks through the stack itself, one request at a time per permit. It is what is left when the search
    # cannot have a socket of its own.
    found: Dict[str, Dict[str, Any]] = {}
    pending = list(hosts)

    # (concurrency, timeout) per pass.
    if plan_override:
        plan = [(int(r[0]), float(r[1]), float(r[2]) if len(r) > 2 else 0.0)
                for r in plan_override]
    else:
        plan = [(concurrency, per_host_timeout, 0.0)]
        if thorough:
            # Three short, gentle passes over the silent addresses beat one
            # long patient pass: measured 104 s against 2-4 minutes for the
            # old 4-concurrent/12-second retry, with more attempts per
            # address rather than fewer.
            # Twenty at a time is still under a third of the first pass's rate,
            # and a /24 goes from about two minutes to about thirty seconds.
            plan += [(20, 0.8, 0.0)] * 3
            # A few addresses typed one by one are meant: a big controller behind a slow tunnel can need seconds,
            # and was reported as not there. A few patient passes cost little on a list this short.
            if len(hosts) <= 16:
                plan += [(8, 3.0, 0.0)] * 3

    total_work = sum(len(hosts) if i == 0 else 0 for i in range(len(plan))) or len(hosts)
    if job is not None:
        job["total"] = len(hosts)
        job["done"] = 0

    for p, (conc, timeout, pace) in enumerate(plan):
        if not pending:
            break
        if job is not None:
            job["phase"] = t("søker", "searching") if p == 0 else t("sjekker stille adresser", "checking silent addresses")
            job["total"] = len(pending) if p else len(hosts)
            job["done"] = 0
        sem = asyncio.Semaphore(max(1, conc))
        pacer = Pacer(pace)
        done = 0

        async def one(ip):
            nonlocal done
            r = await probe_host_unicast(bacnet_app, ip, timeout, sem, pacer)
            # Record the hit immediately so the running count is truthful;
            # collecting only after the pass finished made the UI report
            # "0 funnet" for minutes while devices were being discovered.
            if r is not None:
                found[ip] = r
                # Publish the device itself, not just a count: five seconds of
                # a progress bar with an empty list beside it reads as frozen,
                # while controllers appearing one by one reads as working.
                if job is not None:
                    job["devices"] = _sorted_devices(found)
            done += 1
            if job is not None:
                job["done"] = done
                job["found"] = len(found)
            return r

        results = await asyncio.gather(*[one(ip) for ip in pending])
        pending = [ip for ip, r in zip(pending, results) if r is None]
        if job is not None:
            job["found"] = len(found)

    return list(found.values()), len(hosts)


def _les_bdt(bbmd: str, timeout: float = 2.0) -> Optional[List[str]]:
    """
    Read-Broadcast-Distribution-Table, sent straight as BVLC.

    The table lists every BBMD the building's BBMDs forward broadcasts to - in
    practice, where the rest of the plant is. bacpypes3 has the service but
    does not wire it into an application, and the request is four bytes, so it
    goes out on its own short-lived socket instead.

    Returns the peers as "ip" or "ip:port", [] for a BBMD with an empty table,
    or None when the address does not act as a BBMD at all.
    """
    host, _, port = bbmd.partition(":")
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.settimeout(timeout)
    try:
        s.sendto(bytes([0x81, 0x02, 0x00, 0x04]), (host, int(port or 47808)))
        while True:
            data, _ = s.recvfrom(1500)
            if len(data) < 4 or data[0] != 0x81:
                continue
            if data[1] == 0x00:          # BVLC-Result: a NAK, so not a BBMD
                return None
            if data[1] != 0x03:
                continue
            peers = []
            for i in range(4, len(data) - 9, 10):
                ip = ".".join(str(b) for b in data[i:i + 4])
                p = int.from_bytes(data[i + 4:i + 6], "big")
                peers.append(ip if p == 47808 else f"{ip}:{p}")
            return peers
    except OSError:
        return None
    finally:
        s.close()


async def _scan_via_bbmd(job, body: "ScanBody", hosts: List[str], kort: Optional[str] = None):
    """
    Register with the BBMD at the one address given and Who-Is through it.

    Returns (devices, note, bbmd_status). When the address turns out not to be
    a BBMD - no answer, or a NAK because foreign devices are switched off - the
    stack goes back to normal and the address is at least read on its own, so
    typing one IP never comes back with nothing to show for it.
    """
    bbmd = hosts[0]
    job["phase"] = t(f"leser BBMD-tabellen hos {bbmd}", f"reading the BBMD table at {bbmd}")
    loop = asyncio.get_event_loop()
    bdt = await loop.run_in_executor(None, _les_bdt, bbmd)
    job["bdt"] = bdt
    job["phase"] = t(f"registrerer hos BBMD {bbmd}", f"registering with BBMD {bbmd}")
    bacnet_app = await _switch_bbmd(bbmd, kort)
    status = await _wait_registration(bacnet_app)
    if status == 0:
        job["phase"] = "who-is via BBMD"
        devices = await _who_is(bacnet_app, Address("*:*"), max(body.timeout, 6.0))
        if not any(d["address"] == bbmd for d in devices):
            # A JACE acting as BBMD does not always answer its own Who-Is.
            r = await probe_host_unicast(bacnet_app, bbmd, 2.0, asyncio.Semaphore(1))
            if r:
                devices.append(r)
        return devices, t(f"Registrert hos BBMD {bbmd}", f"Registered with BBMD {bbmd}") + _bdt_tekst(bbmd, bdt), status

    bacnet_app = await _switch_bbmd(None, kort)
    if status == -1:
        note = t(f"{bbmd} svarte ikke på registrering som foreign device - "
                 "den er trolig ikke BBMD. Leste adressen alene.",
                 f"{bbmd} did not answer the foreign device registration - "
                 "it is probably not a BBMD. Read the address on its own.")
    else:
        # 0x30 is what every BACnet/IP device that is not a BBMD answers with,
        # and also what a BBMD with foreign registration switched off says.
        note = t(f"{bbmd} avviste registreringen (kode 0x{status:02X}). Den er "
                 "enten ikke BBMD, eller tar ikke imot foreign devices. "
                 "Leste adressen alene.",
                 f"{bbmd} refused the registration (code 0x{status:02X}). It is "
                 "either not a BBMD, or does not take foreign devices. "
                 "Read the address on its own.")
    job["phase"] = t(f"leser {bbmd}", f"reading {bbmd}")
    r = await probe_host_unicast(bacnet_app, bbmd, 2.0, asyncio.Semaphore(1))
    return ([r] if r else []), note + _bdt_tekst(bbmd, bdt), status


def _bdt_tekst(bbmd: str, bdt: Optional[List[str]]) -> str:
    """One sentence about the other BBMDs, or nothing."""
    andre = [p for p in (bdt or []) if p.split(":")[0] != bbmd.split(":")[0]]
    if not andre:
        return ""
    return t(f". Bygget har {len(andre) + 1} BBMD-er - de andre er "
             + ", ".join(andre) + ". Skann dem i BBMD-modus for resten av anlegget.",
             f". The building has {len(andre) + 1} BBMDs - the others are "
             + ", ".join(andre) + ". Scan them in BBMD mode for the rest of the plant.")


async def _run_scan(job, body: "ScanBody", hosts: List[str], net, kort: Optional[str] = None):
    kort = kort or state.get("primary")
    lokal_adresse = (POOL.get(kort) or {}).get("local") or _lokal_for(kort) or state.get("local_address")
    mode = body.mode
    note = None
    bbmd_status = None
    broadcast_ip = None
    hosts_scanned = len(hosts) if hosts else net.num_addresses
    # A typed range (.10-40) is answered by a whole-subnet broadcast; only
    # then are the replies trimmed back to what was asked for.
    # A single IP is a question about one device too: a broadcast on our own
    # subnet is answered by everyone on it, and only that one was asked for.
    only = hosts if hosts and ("-" in body.subnet or len(hosts) == 1) else None

    if mode == "bbmd":
        devices, note, bbmd_status = await _scan_via_bbmd(job, body, hosts, kort)
        broadcast_ip = f"BBMD {hosts[0]}" if bbmd_status == 0 else None
        bacnet_app = POOL[kort]["app"]
    else:
        # Anything else is a scan of addresses, not of a building behind a
        # BBMD, so a registration left over from earlier would only send the
        # Who-Is to the wrong place.
        bacnet_app = await _app_for("", via=kort) if kort not in POOL else POOL[kort]["app"]
        if getattr(bacnet_app, "_nabe_bbmd", None):
            bacnet_app = await _switch_bbmd(None, kort)
        if mode == "auto":
            # On our own subnet a broadcast reaches everything in seconds and
            # the link does not drift, so the patient VPN passes buy nothing.
            # Anywhere else broadcasts do not arrive and the sweep is the scan.
            mode = "lokal" if _is_local(net, lokal_adresse) else "unicast_sweep"
        if mode == "lokal":
            job["phase"] = "who-is"
            # Both at once: the call to everybody, for what stands behind routers, and the question to each address,
            # for the ones that ignore a call and for the names.
            rop = asyncio.create_task(scan_broadcast(bacnet_app, net, body.timeout, only))
            try:
                devices, _ = await scan_unicast_sweep(
                    bacnet_app, (hosts or [])[:MAX_SWEEP_HOSTS], body.per_host_timeout, body.concurrency,
                    thorough=body.thorough, job=job)
                svarte, broadcast_ip = await rop
            finally:
                rop.cancel()
            seen = {d["address"] for d in devices}
            devices += [d for d in svarte if d["address"] not in seen]
        elif mode == "unicast_sweep":
            devices, hosts_scanned = await scan_unicast_sweep(
                bacnet_app, hosts, body.per_host_timeout, body.concurrency,
                thorough=body.thorough, job=job, plan_override=body.plan,
            )
        else:
            job["phase"] = "who-is"
            devices, broadcast_ip = await scan_broadcast(bacnet_app, net, body.timeout, only)
            hosts_scanned = net.num_addresses

    if any(d.get("object_name") is None or (d.get("vendor_name") is None and d.get("vendor_id") is None) for d in devices):
        job["phase"] = t("henter navn", "fetching names")
        await berik_navn(bacnet_app, devices)
    _noter_enheter(devices, kort)
    _hovedkort_etter_funn(kort, len(devices))

    devices.sort(key=lambda d: (d["device_instance"] is None, d["device_instance"]))
    for d in devices:
        if d.get("address") and d["address"] not in SISTE_ENHETER:
            SISTE_ENHETER.append(d["address"])
    return {
        "status": "done",
        "subnet": body.subnet,
        "mode": body.mode,
        "mode_used": mode,
        "broadcast": broadcast_ip,
        "hosts_scanned": hosts_scanned,
        "count": len(devices),
        "devices": devices,
        "note": note,
        "bbmd_status": bbmd_status,
        "bdt": job.get("bdt"),
        # Which of the devices repeat broadcasts for their building, and who the others are: through one of
        # them the rest of the plant can be fetched, also what stands behind routers.
        "bbmder": [{"address": a, "andre": list(p)[:64]} for a, p in (job.get("bbmder") or {}).items() if p],
        "via": {"ip": kort, "interface": (POOL.get(kort) or {}).get("interface") or _kort_navn(kort),
                "cidr": lokal_adresse},
    }


def _velg_kort(via: Optional[str], mal: str) -> str:
    """The adapter a scan goes out of: the one asked for, else the one the
    address is routed through, else the main one."""
    gyldig = {e["ip"] for e in list_interfaces()}
    if via and (_ip_of(via) in gyldig or _ip_of(via) in POOL or (TILLAT_LOOPBACK and via.startswith("127."))):
        return _ip_of(via)
    try:
        ip = kort_for(mal)
        if ip in gyldig or ip in POOL or (TILLAT_LOOPBACK and ip.startswith("127.")):
            return ip
    except Exception:
        pass
    return state.get("primary")


@app.post("/api/scan")
async def scan_subnet(body: ScanBody):
    """
    Start the scan as a job. A thorough sweep of a /24 over a VPN takes
    minutes, and a request that just hangs for that long is indistinguishable
    from a crash - so progress and cancel are part of the contract.
    """
    if state["app"] is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    try:
        spec = body.subnet.strip()
        if body.mode == "bbmd" and spec.count(":") == 1:
            # A BBMD on a non-standard port: 10.0.0.5:47809.
            ip, port = spec.split(":")
            net = ipaddress.ip_network(ip)
            hosts = [f"{net.network_address}:{int(port)}"]
        else:
            hosts, net = parse_target(spec)
    except Exception:
        return {"status": "error", "error": _ikke_omraade(spec)}
    if body.mode == "bbmd" and (hosts is None or len(hosts) != 1):
        return {"status": "error",
                "error": t("BBMD-modus tar én IP: adressen til byggets BBMD, "
                           "som oftest JACE-en eller hovedsentralen.",
                           "BBMD mode takes one IP: the building's BBMD, "
                           "usually the JACE or the main controller.")}
    kort = _velg_kort(body.via, hosts[0] if hosts else str(net.network_address + 1))
    kort_lokal = (POOL.get(kort) or {}).get("local") or _lokal_for(kort) or state.get("local_address")
    sweep = body.mode == "unicast_sweep" or (body.mode == "auto" and not _is_local(net, kort_lokal))
    if sweep and (hosts is None or len(hosts) > MAX_SWEEP_HOSTS):
        return {
            "status": "error",
            "error": t(f"Området er for stort til å spørre én og én adresse ({net.num_addresses} adresser, "
                       f"høyst {MAX_SWEEP_HOSTS}). Bruk et mindre område.",
                       f"The range is too large for a unicast sweep ({net.num_addresses} addresses, "
                       f"max {MAX_SWEEP_HOSTS}). Use a smaller subnet."),
        }

    job = _new_job("scan")
    job["found"] = 0

    async def run():
        try:
            job["result"] = await _run_scan(job, body, hosts, net, kort)
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            raise
        except COMM_ERRORS as e:
            job["status"] = "error"
            job["error"] = f"{type(e).__name__}: {e}"
        except Exception as e:
            job["status"] = "error"
            job["error"] = f"{type(e).__name__}: {e}"

    job["task"] = asyncio.create_task(run())
    return {"status": "started", "job_id": job["id"]}


class LoadPointsBody(BaseModel):
    address: str
    device_instance: int
    include_all_types: bool = False
    # Prefetching reads devices the user has not asked for yet, so it yields
    # to any load they are actually waiting for.
    background: bool = False
    # Everything from the device itself, also what is kept from before.
    paa_nytt: bool = False


class PollBody(BaseModel):
    # {"10.20.30.10": ["analog-input,10000", ...], ...}
    targets: Dict[str, List[str]]
    cov: bool = True                  # false: every value is asked for, none is left to the device to report by itself
    behold: bool = False              # true: ask for the values and leave the subscriptions of the live view alone
    instans: Dict[str, int] = {}      # which device each address was when its points were read


class DetailBody(BaseModel):
    address: str
    objid: str


class WriteBody(BaseModel):
    address: str
    objid: str
    value: Optional[Any] = None
    prop: str = "present-value"
    priority: Optional[int] = None
    release: bool = False
    # Minutes after which the written priority is released again. Overriding
    # a point during commissioning and then being called away is how plants
    # get left in a forced state; this makes the override self-cancelling.
    auto_release_min: Optional[float] = None
    # Which device it was meant for. Many plants use the same private addresses, and with another VPN up it is another device that answers.
    instans: Optional[int] = None
    # Set for good: a setpoint that is to be what it is now, and nothing anybody is to hand back. NABE writes it and lets it be.
    varig: bool = False


class ReadOnlyBody(BaseModel):
    enabled: bool


# Every write and release is recorded so it can be handed over with the
# commissioning report - and so "who forced this?" has an answer.
#
# That promise only holds if the record outlives the process. This ran as a
# plain list for a while, which meant a colleague restarting the shared
# service erased the evidence of what had been done to a plant that day.
# It is now appended to a file as each write happens, one JSON object per
# line: an append cannot corrupt what is already there, and a half-written
# last line loses one entry rather than the whole log.
WRITE_LOG: List[Dict[str, Any]] = []
MAX_WRITE_LOG = 500
WRITE_LOG_FILE = DATA_DIR / "writelog.jsonl"
# Roughly a year of heavy use before rotation; the file is a few hundred
# bytes per entry.
MAX_WRITE_LOG_FILE = 20000
# Pending auto-releases keyed by "ip|objid|priority" so a newer write to the
# same slot supersedes an older timer instead of both firing.
#
# Written to disk as well as held in memory. The whole point of an auto-release
# is that a plant does not stay commanded because someone forgot - and a timer
# that only exists in one process breaks that promise twice over: the service
# restarts and the release is gone, or the VPN drops at the moment it fires and
# the old code simply returned, silently, leaving the point forced with nothing
# in the log to say so.
_release_tasks: Dict[str, asyncio.Task] = {}
RELEASE_FILE = DATA_DIR / "pending-releases.json"
# How long to keep trying when the plant is unreachable at release time. The
# link on a site VPN comes and goes in bursts, so giving up on the first miss
# is giving up far too early.
RELEASE_RETRY_SECONDS = float(_env("FRIGI_HVERT", "30") or 30)
RELEASE_MAX_WAIT = 6 * 3600


def _load_pending() -> Dict[str, Any]:
    """What is to be released, and when. The file is the memory across a restart, and what is known here stands in for it while it cannot be
    read or written: a point that is forgotten here is left in hand."""
    if not _VENTER["ulagret"]:
        try:
            _VENTER["d"] = nm.les_hel(RELEASE_FILE, {})
        except OSError as e:
            print(f"ADVARSEL: kunne ikke lese ventende frigivelser: {e}")
    return dict(_VENTER["d"])


_VENTER: Dict[str, Any] = {"d": {}, "ulagret": False}


def _save_pending(data: Dict[str, Any]) -> None:
    _VENTER.update(d=dict(data), ulagret=True)
    try:
        nm.skriv_hel(RELEASE_FILE, json.dumps(data, ensure_ascii=False, indent=1))
        _VENTER["ulagret"] = False
    except OSError as e:
        print(f"ADVARSEL: kunne ikke lagre ventende frigivelser: {e}")


def _frist_nokkel(ip: str, objid: str, pri: Any, instans: Optional[int]) -> str:
    """The same address in two plants is two points, and each has a release of its own."""
    return f"{ip}|{objid}|{pri}" + (f"|{instans}" if instans is not None else "")


def _start_frist(key: str, e: Dict[str, Any]) -> None:
    """The timer of a release that is owed: the time it has left, and at once if that has run out."""
    _release_tasks[key] = asyncio.create_task(
        _auto_release(device_address(e["address"]), e["objid"], e.get("prop", "present-value"), int(e["priority"]),
                      max(0.0, float(e["due_ts"]) - time.time()), e["address"], key, e.get("instans")))


def _samme_verdi(staar: Any, v: Any) -> bool:
    """Is what stands in the slot what was written there? The device rounds, and has its own words for on and off."""
    def som(x):
        return {"active": 1, "inactive": 0, True: 1, False: 0}.get(x, x) if isinstance(x, (str, bool)) else x
    staar, v = som(staar), som(v)
    if staar is None or v is None:
        return staar is v
    try:
        return abs(float(staar) - float(v)) <= max(0.011, abs(float(v)) * 1e-4)
    except (TypeError, ValueError):
        return str(staar) == str(v)


async def _holdes(adresse: str, objid: str, pri: int) -> Optional[Tuple[int, Any]]:
    """The priority up to `pri` that already holds the point, and the value it holds it at. None when none does, or the device does not say."""
    app_ = await _app_for(adresse)
    if app_ is None:
        return None
    try:
        pa = bc.serialize_priority_array(await asyncio.wait_for(app_.read_property(device_address(adresse), objid, "priority-array"), timeout=5))
    except COMM_ERRORS:
        return None
    return next(((i + 1, v) for i, v in enumerate(pa[:pri]) if v is not None), None)


async def _i_plassen(app, addr, objid: str, pri: int, tid: float = 3.0) -> Any:
    """What stands in the slot. None when it is free, and when nobody can say."""
    try:
        pa = bc.serialize_priority_array(await asyncio.wait_for(app.read_property(addr, objid, "priority-array"), timeout=tid))
        return pa[pri - 1] if len(pa) >= pri else None
    except COMM_ERRORS:
        return None


async def _landet(app, addr, body: "WriteBody", value: Any) -> Optional[bool]:
    """No answer came to the write. Did it land? Read from the slot it was meant for. None: nobody answers, so nobody knows."""
    for _ in range(2):
        try:
            if body.prop == "present-value" and body.priority is not None:
                pa = bc.serialize_priority_array(await asyncio.wait_for(app.read_property(addr, body.objid, "priority-array"), timeout=5))
                return _samme_verdi(pa[body.priority - 1], value) if len(pa) >= body.priority else None
            if value is None:
                return None
            return _samme_verdi(bc.serialize(await asyncio.wait_for(app.read_property(addr, body.objid, body.prop), timeout=5)), value)
        except COMM_ERRORS:
            continue
    return None


_SLOT_LAS: Dict[Tuple[str, str, Any], asyncio.Lock] = {}


def _uvisst(res: Dict[str, Any], hva: Tuple[str, str]) -> Dict[str, Any]:
    """The same words for every write nobody confirmed: it may have been carried out. And for one that was not sent, because what stands there
    could not be read, and would have been written over blindly."""
    if res.pop("ulest", None):
        res["error"] = t("Fikk ikke lest det som står i enheten fra før, så ingenting er skrevet. Prøv igjen.", "Could not read what is in the device already, so nothing is written. Try again.")
    if res.get("endret"):
        res["error"] = t("Noen andre har endret dette siden du åpnet det. Ingenting er skrevet.", "Somebody else has changed this since you opened it. Nothing is written.")
    if res.get("status") == "error" and res.get("uvisst"):
        res["error"] = t(f"Enheten kvitterte ikke, så det er usikkert om det kom fram. Les {hva[0]} på nytt før du prøver igjen.",
                         f"The device did not confirm, so it is not certain that it got through. Read {hva[1]} again before you try once more.")
    return res


def _avlys_frist(ip: str, objid: str, pri: Any, instans: Optional[int]) -> None:
    """What was owed on this slot is no longer owed. One from before NABE kept track of which device it was is taken with it."""
    for key in {_frist_nokkel(ip, objid, pri, None), _frist_nokkel(ip, objid, pri, instans)}:
        oppgave = _release_tasks.pop(key, None)
        if oppgave and not oppgave.done():
            oppgave.get_loop().call_soon_threadsafe(oppgave.cancel)          # asked for from another thread, see job_cancel
        _pending_remove(key)


_HVEM: Dict[Tuple[str, int], float] = {}
_HOS: Dict[str, int] = {}                 # address: the device it was the last time somebody said which


def _enhet_byttet(ip: str, instans: Optional[int]) -> None:
    """Another device than last time at this address: what the first one reported by itself, and what it could do, is not true of this one."""
    if instans is None:
        return
    foer = _HOS.get(ip)
    _HOS[ip] = instans
    if foer is None or foer == instans:
        return
    _glem_cov(ip)
    LEVENDE.pop(ip, None)
    _UTEN_LISTE.pop(ip, None)
    _SVAR_ADR.pop(ip, None)
    bc.forget_caps(str(device_address(ip)))


def _glem_cov(ip: str) -> None:
    for k, c in list(COV.items()):
        if k[0] == ip:
            if c.get("task"):
                c["task"].cancel()
            COV.pop(k, None)


async def _er_annen(ip: str, instans: Optional[int]) -> bool:
    """Has another device taken over the address? A silent one has not: that is told of by itself."""
    try:
        return await _rett_enhet(ip, instans, 30.0, 1) is False
    except asyncio.TimeoutError:
        return False


async def _rett_enhet(ip: str, instans: Optional[int], alder: float = 0.0, forsok: int = 3) -> Optional[bool]:
    """Is it still the device it was that answers at this address? Asked by reading its own device object: another device does not have it.
    None when that cannot be told (nobody said which it was, or it refuses the question). TimeoutError when nobody answers."""
    if instans is None or ip.startswith(IKKE_BACNET):
        return None
    if alder and time.time() - _HVEM.get((ip, instans), 0.0) < alder:
        return True
    app_ = await _app_for(ip)
    if app_ is None:
        return None
    for i in range(forsok):
        try:
            v = await asyncio.wait_for(app_.read_property(device_address(ip), f"device,{instans}", "object-identifier"), timeout=2.0)
        except ErrorRejectAbortNack as e:
            if "unknown-object" not in str(e).lower():
                return None
            _HVEM.pop((ip, instans), None)
            return False
        except asyncio.TimeoutError:
            continue
        except COMM_ERRORS:
            return None
        if int(v[1]) != instans:
            return False
        for k in [k for k in _HVEM if k[0] == ip and k[1] != instans]:
            del _HVEM[k]
        _HVEM[(ip, instans)] = time.time()
        _enhet_byttet(ip, instans)               # whoever finds it out, what the last one was asked to report is let go of
        return True
    raise asyncio.TimeoutError()


async def _feil_enhet(ip: str, instans: Optional[int]) -> Optional[str]:
    """The reason nothing is to be written, or None. Asked first by everything that changes something in a plant."""
    try:
        rett = await _rett_enhet(ip, instans)
    except asyncio.TimeoutError:
        return t("Enheten svarte ikke. Ingenting er skrevet.", "The device did not answer. Nothing was written.")
    if rett is False:
        return t(f"En annen enhet svarer på {ip} nå. Ingenting er skrevet. Er du på riktig anlegg?",
                 f"Another device answers at {ip} now. Nothing was written. Are you on the right plant?")
    return None


def _pending_add(key: str, entry: Dict[str, Any]) -> None:
    d = _load_pending()
    d[key] = entry
    _save_pending(d)


def _pending_remove(key: str) -> None:
    d = _load_pending()
    if d.pop(key, None) is not None:
        _save_pending(d)


def _load_write_log() -> None:
    """Read the log back at start-up so the UI shows history, not a blank slate."""
    if not WRITE_LOG_FILE.exists():
        return
    lines = []
    try:
        with WRITE_LOG_FILE.open("r", encoding="utf-8") as fh:
            lines = fh.readlines()
    except OSError:
        return
    for line in lines:
        line = line.strip()
        if not line:
            continue
        try:
            WRITE_LOG.append(json.loads(line))
        except json.JSONDecodeError:
            # A torn last line from a hard kill - skip it and keep the rest.
            continue
    _kort_logg()


def _rotate_write_log() -> None:
    """Keep the file from growing without bound, without losing the record."""
    try:
        with WRITE_LOG_FILE.open("r", encoding="utf-8") as fh:
            lines = fh.readlines()
        if len(lines) <= MAX_WRITE_LOG_FILE:
            return
        stamp = time.strftime("%Y%m%d-%H%M%S")
        WRITE_LOG_FILE.rename(WRITE_LOG_FILE.with_suffix(f".{stamp}.jsonl"))
        # The new file starts with what is still forced, or the list would be empty after the next start
        nm.skriv_hel(WRITE_LOG_FILE, "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in _aktive_skrivinger().values()))
    except OSError:
        pass


def _kort_logg() -> None:
    """The last ones are enough to look at. What is still forced is kept however long ago it was: it is the list that must be empty."""
    if len(WRITE_LOG) <= MAX_WRITE_LOG:
        return
    staar = {id(e) for e in _aktive_skrivinger().values()}
    WRITE_LOG[:] = [e for e in WRITE_LOG[:-MAX_WRITE_LOG] if id(e) in staar] + WRITE_LOG[-MAX_WRITE_LOG:]


def log_write(entry: Dict[str, Any]) -> None:
    entry["ts"] = time.time()
    WRITE_LOG.append(entry)
    _kort_logg()
    # Written as it happens rather than on shutdown: the case this exists for
    # is the one where the process does not get to shut down cleanly.
    try:
        with WRITE_LOG_FILE.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry, ensure_ascii=False) + chr(10))
            fh.flush()
            os.fsync(fh.fileno())
    except OSError as e:
        print(f"ADVARSEL: kunne ikke skrive til skriveloggen: {e}")
    _rotate_write_log()


def _require_app():
    if state["app"] is None:
        return None
    return state["app"]


# -------------------------------------------------------------------- jobs
# Loading a large controller can take a while and must be interruptible, so
# it runs as a tracked task the UI can poll and cancel rather than as one
# long blocking request.
JOBS: Dict[str, Dict[str, Any]] = {}
_job_seq = 0


def _new_job(kind: str) -> Dict[str, Any]:
    global _job_seq
    _job_seq += 1
    job = {
        "id": str(_job_seq),
        "kind": kind,
        "status": "running",   # running | done | error | cancelled
        "done": 0, "total": 0, "phase": "", "found": 0,
        "result": None, "error": None,
        "task": None,
        "started": time.time(),
    }
    JOBS[job["id"]] = job
    # Keep the table from growing without bound over a long session.
    if len(JOBS) > 40:
        for jid, j in sorted(JOBS.items(), key=lambda kv: kv[1]["started"])[:10]:
            if j["status"] != "running":
                JOBS.pop(jid, None)
    return job


def _sorted_devices(found: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Same order the finished scan returns, so the list does not reshuffle
    itself the moment the scan completes."""
    return sorted(found.values(),
                  key=lambda d: (d["device_instance"] is None, d["device_instance"]))


def _job_public(job: Dict[str, Any]) -> Dict[str, Any]:
    out = {k: job[k] for k in ("id", "kind", "status", "done", "total", "phase", "found", "result", "error")}
    # Available a second before the points are, so the wait can show it.
    for k in ("counts", "identity", "devices", "annet"):
        if job.get(k):
            out[k] = job[k]
    return out


@app.get("/api/job/{job_id}")
def job_status(job_id: str):
    job = JOBS.get(job_id)
    if not job:
        return {"status": "error", "error": t("Ukjent jobb", "Unknown job")}
    return _job_public(job)


@app.post("/api/job/{job_id}/cancel")
async def job_cancel(job_id: str):
    """Async, and it has to be: a plain def runs in another thread. A connection called off from there, just as Windows reported on it,
    took the whole event loop with it, and NABE answered nothing more. Two or three stopped Modbus scans were enough."""
    job = JOBS.get(job_id)
    if not job:
        return {"status": "error", "error": t("Ukjent jobb", "Unknown job")}
    oppgave = job.get("task")                  # not "t": that is the word for translating, and an unknown job had nothing to say with
    if oppgave and not oppgave.done():
        oppgave.cancel()
    job["status"] = "cancelled"
    return _job_public(job)


# Reads the user is waiting for take precedence over background prefetching.
# Everything shares one BACnet socket and, more to the point, the controllers
# themselves are the bottleneck - a foreground load of a 1300-point device
# reached its first rows in 2.9 s alone but 13.3 s with three background reads
# running. Rather than cancelling that background work and throwing it away,
# it parks between requests and picks up where it left off.
#
# Only on the adapter the one in front is read through, and only while a quick
# device would have been read. It used to park everything, everywhere, until
# the last word was in: one controller that took five minutes held back three
# plants, and the front page stood half empty meanwhile.
_FORAN: Dict[str, Tuple[int, float]] = {}      # job id: the adapter's app, and when it was put in front
FORRANG = 12.0


def _gate_for(job, bacnet_app=None):
    async def gate():
        while job.get("background") and any((bacnet_app is None or a == id(bacnet_app)) and time.monotonic() - t0 < FORRANG for a, t0 in list(_FORAN.values())):
            await asyncio.sleep(0.15)
    return gate


# How often a running load may push what it has to the UI. Each publish costs
# the browser a full table render, so this trades a little work for the table
# appearing seconds earlier. The first couple go out quickly - getting
# something on screen is what the wait feels like - then it backs off.
IDENTITY_PROPS = ["model-name", "firmware-revision",
                  "application-software-version", "location", "description",
                  "local-date", "local-time", "last-restart-reason", "time-of-device-restart"]


_bacnet_datetime = bc.bacnet_datetime


CLOCK_DRIFT_WARN_SECONDS = 120


def _type_counts(objids) -> Dict[str, int]:
    out: Dict[str, int] = {}
    for o in objids:
        t = o.split(",")[0]
        out[t] = out.get(t, 0) + 1
    return out


async def _read_identity(bacnet_app, addr, device_objid) -> Dict[str, Any]:
    """Model, firmware and where it sits - one request, best effort.

    Anything missing is simply left out: plenty of controllers answer only
    some of these, and a half-filled card is still worth more than none."""
    try:
        data = await bc._rpm_chunk(bacnet_app, addr, [device_objid], IDENTITY_PROPS, 4.0)
    except COMM_ERRORS:
        return {}
    vals = (data or {}).get(device_objid) or {}
    out = {}
    for k, v in vals.items():
        if k in ("local-date", "local-time", "last-restart-reason", "time-of-device-restart"):
            continue
        sv = bc.serialize(v)
        if sv not in (None, ""):
            out[k] = sv

    # A controller whose clock is wrong runs its schedules at the wrong time
    # and stamps its trend logs with fiction. It costs nothing to check here,
    # since the date and time ride along in the request we already send.
    dev_now = _bacnet_datetime(vals.get("local-date"), vals.get("local-time"))
    if dev_now is not None:
        drift = (dev_now - datetime.datetime.now()).total_seconds()
        out["device-time"] = dev_now.isoformat(timespec="seconds")
        out["clock-drift"] = round(drift)
    # When it last started, and what made it. The time is told by its own clock, so what that is wrong by is taken off.
    try:
        start = datetime.datetime.strptime(str(bc.serialize(vals.get("time-of-device-restart"))), "%Y-%m-%d %H:%M:%S") - datetime.timedelta(seconds=out.get("clock-drift", 0))
        if datetime.datetime(2000, 1, 2) < start <= datetime.datetime.now() + datetime.timedelta(minutes=2):
            out["restart"] = {"t": round(start.timestamp()), "hvorfor": str(bc.serialize(vals.get("last-restart-reason")) or "")}
    except (ValueError, OverflowError, OSError):
        pass                                         # not kept, or told as a number in a row and not as a time
    return out


class IdentBatch(BaseModel):
    enheter: List[Dict[str, Any]]


class CheckBody(BaseModel):
    enheter: List[Dict[str, Any]]


@app.post("/api/device/check")
async def device_check(body: CheckBody):
    """Devices typed in by hand or brought from another system: ask each one before it is listed. The address is "ip[:port]" or
    "network:mac" for one behind a router. Without an instance (IP only) the device is probed the way the sweep does it."""
    if state["app"] is None:
        return {"status": "error", "error": t("Ikke koblet til", "Not connected")}
    sem = asyncio.Semaphore(4)

    async def en(e: Dict[str, Any]):
        adr = str(e.get("address") or "").strip()
        inst = e.get("device_instance")
        ut = {"address": adr, "device_instance": inst, "object_name": e.get("navn") or None, "vendor_name": None, "svarer": False}
        try:
            addr = device_address(adr)
            app_ = await _app_for(adr) or state["app"]
            if inst is None:
                funnet = await probe_host_unicast(app_, adr, 3.0, sem)
                if funnet:
                    ut.update(funnet, svarer=True)
                return ut
            async with sem:
                objid = f"device,{int(inst)}"
                # A router has to be found before the first packet gets through, hence the patience.
                navn = await bc.read_retry(app_, addr, objid, "object-name", attempts=2, timeout=5.0)
                ut.update(svarer=True, object_name=bc.enhetsnavn(navn, inst), device_instance=int(inst))
                try:
                    ut["vendor_name"] = str(await bc.read_retry(app_, addr, objid, "vendor-name", attempts=2, timeout=4.0))
                except COMM_ERRORS:
                    pass
        except COMM_ERRORS:
            pass
        except Exception as exc:
            ut["feil"] = str(exc)
        return ut

    return {"status": "done", "enheter": await asyncio.gather(*[en(e) for e in body.enheter[:50]])}


@app.post("/api/identitet-batch")
async def identitet_batch(body: IdentBatch):
    """Model, firmware and description for a handful of devices, one request each, a few at a time. The client asks for the ones it
    could not tell the vendor of, because the model name ("BACnet/IP for TwinCAT") often says what the name and vendor did not."""
    if state["app"] is None:
        return {"status": "error", "error": t("Ikke koblet til", "Not connected")}
    sem = asyncio.Semaphore(4)

    async def en(e: Dict[str, Any]):
        async with sem:
            try:
                adr = str(e.get("address") or "")
                inst = int(e.get("device_instance"))
                app_ = await _app_for(adr) or state["app"]
                return adr, await _read_identity(app_, device_address(adr), f"device,{inst}")
            except Exception:
                return str(e.get("address") or ""), {}
    ut = await asyncio.gather(*[en(e) for e in body.enheter[:60]])
    return {"status": "done", "identitet": {a: i for a, i in ut if i}}


PARTIAL_PUBLISH_FIRST = 0.5
PARTIAL_PUBLISH_SECONDS = 1.5
PARTIAL_PUBLISH_EAGER = 2


PUNKTMINNE = nabe_punktminne.Punktminne(DATA_DIR / "punktminne")


async def _revisjon(bacnet_app, addr, device_objid: str) -> Tuple[Any, Optional[int], Optional[int]]:
    """(database-revision, how many objects, largest answer it can send). None for what the device does not say."""
    async def en(prop, indeks=None):
        try:
            v = await bc.read_retry(bacnet_app, addr, device_objid, prop, array_index=indeks, attempts=3, timeout=4.0)
            return int(v)
        except (*COMM_ERRORS, TypeError, ValueError):
            return None
    return tuple(await asyncio.gather(en("database-revision"), en("object-list", 0), en("max-apdu-length-accepted")))


async def _les_ukeprogram(job, bacnet_app, addr, by_id: Dict[str, Dict[str, Any]], sched: List[str]) -> None:
    """A schedule row showing "1" says nothing. What a technician needs is what it is on right now and when that changes, and both
    come out of the weekly schedule, so it is read for the handful of schedule objects a controller has."""
    job["phase"], job["done"], job["total"] = "ukeprogram", 0, len(sched)
    for i, oid in enumerate(sched):
        pt = by_id.get(oid)
        if pt is None:
            continue
        try:
            ws = await asyncio.wait_for(bacnet_app.read_property(addr, oid, "weekly-schedule"), timeout=8.0)
            pt["weekly"] = bc.decode_weekly_schedule(ws)
        except COMM_ERRORS:
            pt["weekly"] = []
        try:
            # What it runs has the words for the values: 3 is "Komfort" there, and only 3 here.
            pt["styrer"] = bc.ur_styrer(await asyncio.wait_for(bacnet_app.read_property(addr, oid, "list-of-object-property-references"), timeout=8.0))
        except COMM_ERRORS:
            pass
        job["done"] = i + 1


async def _les_arsaker(job, bacnet_app, addr, by_id: Dict[str, Dict[str, Any]]) -> None:
    """The reason behind a fault or an alarm, for the few points that have one."""
    flagget = [oid for oid, pt in by_id.items() if {"fault", "in-alarm"} & set(pt.get("status") or [])]
    if not flagget:
        return
    job["phase"] = t("årsaker til feil", "reasons for faults")
    try:
        for oid, g in (await bc.read_flag_reasons(bacnet_app, addr, flagget)).items():
            if oid in by_id:
                by_id[oid].update(g)
    except COMM_ERRORS:
        pass


# The start block of the ventilation units, in a library many Norwegian plants are built with, writes what it is doing into the description of its own status
# point, second by second: «6 Startsekvens: aapner Spjeld: 34 sek igjen». That is a state, and no description. It is kept by itself, with the time and the
# number it was read together with, and is read again whenever the value is.
LEVENDE_TEKST = re.compile(r"\s*[0-7]\s+(normal drift|venter p|startsekvens|stoppsekvens|kritisk stopp|stoppet pga)", re.I)
LEVENDE: Dict[str, Dict[str, float]] = {}               # address: the points that do so, and when each was last asked
LEVENDE_HVERT = 1.8


def _levende(adresse: str, punkter: List[Dict[str, Any]], naa: bool = True) -> List[str]:
    """Moves such a text out of the description. From what was kept the last time it says only that the point is of this kind, and not what it says now."""
    ider = []
    for p in punkter:
        b = p.get("description")
        if isinstance(b, str) and LEVENDE_TEKST.match(b):
            p["levende"], p["description"] = [b.strip() if naa else "", time.time() if naa else 0, p.get("value")], ""
            ider.append(p["objid"])
    if ider:
        LEVENDE.setdefault(adresse, {}).update({o: LEVENDE.get(adresse, {}).get(o, 0.0) for o in ider})
    return ider


async def _les_levende(bacnet_app, addr, adresse: str, ider: List[str], gate=None) -> Dict[str, str]:
    """What they say now. An answer that does not come is no news, and nothing is said about it."""
    if not ider:
        return {}
    mine = LEVENDE.setdefault(adresse, {})
    for o in ider:
        mine[o] = time.time()
    try:
        raa = await bc.read_objects_bulk(bacnet_app, addr, ider, props=("description",), use_caps=False, gate=gate)
    except COMM_ERRORS:
        return {}
    return {o: str(bc.serialize(v["description"])).strip() for o, v in raa.items() if v.get("description") is not None and not bc.is_error(v["description"])}


async def _punkter_fra_minnet(job, bacnet_app, addr, device_objid: str, body: "LoadPointsBody", m: Dict[str, Any], gate) -> Optional[Dict[str, Any]]:
    """The device has been read before: the list is shown at once from what it said then, and only the values are fetched.
    None when it has been changed since, and then everything is read as if it were new."""
    punkter = nabe_punktminne.som_punkter(m)
    nf.merk(punkter)
    by_id = {p["objid"]: p for p in punkter}
    ider = list(by_id)
    snakker = _levende(body.address, punkter, False)
    for p in punkter:
        if p.get("skala"):
            bc.SKALA[(str(addr), p["objid"])] = p["skala"]
    evner = bc.caps_for(str(addr))
    for k, v in (m.get("evner") or {}).items():
        if evner.get(k) is None:
            evner[k] = v
    job["counts"], job["identity"] = m["typer"], dict(m.get("identitet") or {})
    lest = [0]

    def resultat(partial: bool) -> Dict[str, Any]:
        return {"status": "done", "partial": partial, "minne": True, "address": body.address, "device_instance": body.device_instance,
                "total_objects": m["antall"], "type_counts": m["typer"], "count": len(punkter), "verdier": lest[0],
                "unread": sum(1 for p in punkter if p.get("unread")), "rpm": evner.get("rpm"), "identity": job.get("identity") or {}, "points": punkter}

    job["result"] = resultat(True)
    job["phase"], job["done"], job["total"] = "verdier", 0, len(ider)
    raa: Dict[str, Dict[str, Any]] = {}
    sist = [time.monotonic()]

    def fyll() -> None:
        for oid, v in list(raa.items()):
            pt = by_id.get(oid)
            if pt is None or not v or v.get("present-value") is None:      # None is nobody answered: a point without a value says so itself
                continue
            verdi = v.get("present-value")
            pt["value"] = bc.skaler(addr, oid, bc.verdi(verdi))
            pt["numeric"] = isinstance(pt["value"], (int, float)) and not isinstance(pt["value"], bool)
            pt["status"] = bc.status_flags_to_list(v.get("status-flags"))
            pt["status_lest"] = v.get("status-flags") is not None and not bc.is_error(v.get("status-flags"))
            pt.pop("unread", None)
            pt.pop("venter", None)
        lest[0] = sum(1 for p in punkter if not p.get("unread"))

    def framdrift(done, total) -> None:
        job["done"], job["total"] = done, total
        if time.monotonic() - sist[0] > .3:
            sist[0] = time.monotonic()
            fyll()
            job["result"] = resultat(True)

    # The question whether it is still the same device goes out together with the first values: on most days the answer is yes,
    # and then nothing has been waited for.
    sporsmal = asyncio.create_task(_revisjon(bacnet_app, addr, device_objid))
    verdier = asyncio.create_task(bc.read_objects_bulk(bacnet_app, addr, ider, props=("present-value", "status-flags"),
                                                       batch_size=bc.VERDI_BUNT, laert_som="bunt_verdi", progress=framdrift, out=raa, gate=gate))
    tekster = asyncio.create_task(_les_levende(bacnet_app, addr, body.address, snakker, gate))
    try:
        rev, antall, _apdu = await sporsmal
        # No answer at all is a device that is away, not one that has been changed.
        endret = (antall is not None and antall != m["antall"]) or (rev is not None and m.get("revisjon") is not None and rev != m["revisjon"])
        if endret:
            return None
        await verdier
        fyll()
        for oid, s in (await tekster).items():
            by_id[oid]["levende"] = [s, time.time(), by_id[oid].get("value")]
    finally:
        for o in (sporsmal, verdier, tekster):
            if not o.done():
                o.cancel()
    fyll()
    if not lest[0]:
        return None                       # not one value: read it the long way, which also says what is wrong
    job["result"] = resultat(True)
    job["identity"] = {**(m.get("identitet") or {}), **await _read_identity(bacnet_app, addr, device_objid)}
    uten = [o for o in ider if by_id[o].get("unread")]
    if uten:
        await bc.read_objects_bulk(bacnet_app, addr, uten[:400], props=("present-value", "status-flags"), batch_size=8, out=raa, gate=gate)
        fyll()
    sched = [o for o in ider if o.split(",")[0] == "schedule"]
    if sched:
        await _les_ukeprogram(job, bacnet_app, addr, by_id, sched)
    for p in punkter:
        p.pop("venter", None)            # what has not come by now is unread, not on its way
    await _les_arsaker(job, bacnet_app, addr, by_id)
    try:
        _systemer_husk(body.address, body.device_instance, punkter)
    except Exception:
        _feil("_punkter_fra_minnet")
    if time.time() - float(m.get("t") or 0) > nabe_punktminne.SJEKK_ETTER and not body.background:
        asyncio.create_task(_se_over_minnet(bacnet_app, addr, body, m, rev))
    return resultat(False)


async def _se_over_minnet(bacnet_app, addr, body: "LoadPointsBody", m: Dict[str, Any], rev) -> None:
    """Some controllers change a text without saying so. Once a day the names and descriptions are read through again while
    nobody waits for it, and what was changed is right the next time."""
    try:
        await asyncio.sleep(4)
        gate = _gate_for({"background": True}, bacnet_app)
        ider = [p["objid"] for p in m["punkter"]]
        raa = await bc.read_objects_bulk(bacnet_app, addr, ider, props=("object-name", "units"), gate=gate)
        beskr = await bc.read_objects_bulk(bacnet_app, addr, ider, props=("description",), gate=gate)
        for p in m["punkter"]:
            v, b = raa.get(p["objid"]) or {}, beskr.get(p["objid"]) or {}
            if v.get("object-name"):
                p["name"] = bc.serialize(v["object-name"])
            if v.get("units") is not None:
                p["units"] = bc.serialize(v["units"])
                p["unit_symbol"] = bc.unit_symbol(p["units"] if isinstance(p["units"], str) else None)
            if b.get("description") is not None and not bc.is_error(b["description"]):
                p["description"] = bc.serialize(b["description"])
        PUNKTMINNE.lagre(body.address, body.device_instance, rev if rev is not None else m.get("revisjon"), m["antall"], m["typer"], m["punkter"], m.get("identitet"), m.get("evner"))
    except asyncio.CancelledError:
        raise
    except COMM_ERRORS:
        pass


async def _load_points(job, bacnet_app, body: "LoadPointsBody"):
    addr = device_address(body.address)
    device_objid = f"device,{body.device_instance}"
    minne = None if body.include_all_types or body.paa_nytt else PUNKTMINNE.hent(body.address, body.device_instance)
    if minne:
        fort = await _punkter_fra_minnet(job, bacnet_app, addr, device_objid, body, minne, _gate_for(job, bacnet_app))
        if fort is not None:
            return fort
    revisjon = asyncio.create_task(_revisjon(bacnet_app, addr, device_objid))

    def list_progress(done, total):
        job["done"] = min(done, total)
        job["total"] = total
        job["phase"] = "objektliste"

    gate = _gate_for(job, bacnet_app)
    objids = await bc.read_object_list(
        bacnet_app, addr, device_objid, progress=list_progress, gate=gate)
    if not objids:
        raise RuntimeError(t("Enheten svarte ikke på objektlisten. Prøv igjen, over VPN hender det at svaret går tapt.",
                             "The device did not answer when asked for its objects. Try again, over a VPN an answer is sometimes lost."))
    job["phase"] = "punkter"

    # The object list already says what kind of controller this is, a second
    # before any point value arrives. Publishing it here means the wait shows
    # something true about the device instead of only a bar. The identity read
    # is one extra request and stays useful in the inspector afterwards.
    job["counts"] = _type_counts(objids)
    job["identity"] = await _read_identity(bacnet_app, addr, device_objid)

    # A schedule is a point: it has a present-value, it says what the plant is
    # doing, and an operator looking for "when does 360.003 run" expects to
    # find it in the list rather than behind a display toggle. Trend logs,
    # programs and the device object stay behind the toggle - there are 502 of
    # the first on this controller alone, and they would bury the list.
    SYNLIG = bc.VALUE_TYPES | {"schedule"}
    wanted = objids if body.include_all_types else [
        o for o in objids if o.split(",")[0] in SYNLIG
    ]
    # Reset the counter before the new total, never after: a status poll that
    # landed between the two saw the previous phase's count against the new
    # total and reported well over 100%.
    job["done"] = 0
    job["total"] = len(wanted)

    # One cheap probe decides the strategy for the whole load instead of
    # every batch failing its way to the same conclusion.
    caps = await bc.probe_capabilities(bacnet_app, addr, wanted)

    type_counts = _type_counts(objids)

    # Publish what has arrived every so often, so the table fills in while the
    # read runs instead of after it. On a 1300-point controller the read takes
    # several seconds, and a blank progress bar for that long is what makes a
    # tool feel unusable. Rate-limited because each publish costs the browser
    # a full table render.
    raw: Dict[str, Dict[str, Any]] = {}
    last_publish = [time.monotonic()]
    publishes = [0]
    skala = await bc.les_skala(bacnet_app, addr, wanted)

    def hoert(o: str) -> bool:
        """Whether the device has said anything about it. Silence is put down as a row of None."""
        return any(v is not None for v in (raw.get(o) or {}).values())

    def publish_partial():
        got = [o for o in wanted if hoert(o)]
        if not got:
            return
        publishes[0] += 1
        hittil = [bc.shape_point(o, raw[o], skala.get(o, 1.0)) for o in got]
        nf.merk(hittil)
        job["result"] = {
            "status": "done", "partial": True,
            "address": body.address, "device_instance": body.device_instance,
            "total_objects": len(objids), "type_counts": type_counts,
            "count": len(got), "unread": 0, "rpm": caps.get("rpm"),
            "identity": job.get("identity") or {},
            "points": hittil,
        }

    def on_progress(done, total):
        job["done"] = done
        job["total"] = total
        now = time.monotonic()
        gap = (PARTIAL_PUBLISH_FIRST if publishes[0] < PARTIAL_PUBLISH_EAGER
               else PARTIAL_PUBLISH_SECONDS)
        if now - last_publish[0] >= gap:
            last_publish[0] = now
            publish_partial()

    await bc.read_objects_bulk(bacnet_app, addr, wanted, progress=on_progress,
                               out=raw, gate=gate)
    # A busy controller sometimes drops the name of a few objects in the first pass. A point without its name
    # is a point the schematic cannot read, so those are asked for once more, on their own.
    uten_navn = [o for o in wanted if not (raw.get(o) or {}).get("object-name")]
    if uten_navn:
        job["phase"] = "navn"
        try:
            raw2: Dict[str, Any] = {}
            await bc.read_objects_bulk(bacnet_app, addr, uten_navn, out=raw2, gate=gate)
            for oid, vals in raw2.items():
                if vals.get("object-name"):
                    raw.setdefault(oid, {}).update(vals)
        except COMM_ERRORS:
            pass
    points = [bc.shape_point(o, raw.get(o, {}), skala.get(o, 1.0)) for o in wanted]
    nf.merk(points)                              # before the list is shown: the drawing is made of it, and goes by what the maker calls the points
    try:
        _systemer_husk(body.address, body.device_instance, points)
    except Exception:
        _feil("on_progress")
        pass

    def _points_result(partial: bool) -> Dict[str, Any]:
        # A point we never got an answer for is not the same as one that has
        # no value; flag it so the UI can say so instead of showing a blank.
        for pt in points:
            if not hoert(pt["objid"]):
                pt["unread"] = True
        return {
            "status": "done",
            "partial": partial,
            "address": body.address,
            "device_instance": body.device_instance,
            "total_objects": len(objids) + objids.hull,
            "hull": objids.hull,
            "type_counts": type_counts,
            "count": len(points),
            "unread": sum(1 for pt in points if pt.get("unread")),
            "rpm": caps.get("rpm"),
            "identity": job.get("identity") or {},
            "points": points,
        }

    # Descriptions and status flags are read in a second pass so the table can
    # be on screen while they arrive; asking for them up front doubled the
    # time before anything was visible.
    #
    # The second pass only pays off if the caller can actually use the first
    # one, so the points are published on the job now, while it keeps
    # running. The UI renders this immediately and swaps in the completed
    # set when the descriptions land. Before this, the job returned nothing
    # until all three passes were finished and the whole point of splitting
    # them was lost.
    job["result"] = _points_result(partial=True)
    job["done"] = 0
    job["total"] = len(wanted)
    job["phase"] = "beskrivelser"

    def extra_progress(done, total):
        job["done"] = done

    extra = await bc.read_objects_bulk(
        bacnet_app, addr, wanted, props=tuple(bc.EXTRA_PROPS),
        progress=extra_progress, gate=gate)

    # State texts belong with the point, not behind a click. A multi-state
    # value reading "3" means nothing on its own; "3 = Hoy hastighet" is the
    # answer. They are read here, in the pass that already runs after the
    # table is on screen, and only for the objects that can have them - so
    # they cost nothing the user waits for, and they end up in the exports
    # the same way YABE lists them.
    by_id = {p["objid"]: p for p in points}
    ms = [o for o in wanted if o.split(",")[0] in bc.MULTISTATE_TYPES]
    if ms:
        job["phase"] = "tilstandstekster"
        job["done"] = 0
        job["total"] = len(ms)

        def st_progress(done, total):
            job["done"] = done

        try:
            st = await bc.read_objects_bulk(
                bacnet_app, addr, ms, props=("state-text",),
                progress=st_progress, gate=gate)
        except COMM_ERRORS:
            st = {}
        for oid, vals in st.items():
            pt = by_id.get(oid)
            if pt is None:
                continue
            tekster = bc.serialize(vals.get("state-text"))
            if isinstance(tekster, list) and tekster:
                pt["state_text"] = [str(x) for x in tekster]

    # A binary point carries its labels as inactive-text/active-text rather
    # than a state-text array, and those are state texts too - both YABE and
    # Beckhoff put them in the same companion file, where they make up the
    # bulk of the references (on one site, 2004 of 2031). Leaving them out
    # meant our EDE said nothing about what "active" means on an alarm point.
    bins = [o for o in wanted if o.split(",")[0] in bc.BINARY_TYPES]
    if bins:
        job["phase"] = "av/pa-tekster"
        job["done"] = 0
        job["total"] = len(bins)

        def bt_progress(done, total):
            job["done"] = done

        try:
            bt = await bc.read_objects_bulk(
                bacnet_app, addr, bins, props=("inactive-text", "active-text"),
                progress=bt_progress, gate=gate)
        except COMM_ERRORS:
            bt = {}
        for oid, vals in bt.items():
            pt = by_id.get(oid)
            if pt is None:
                continue
            av = bc.serialize(vals.get("inactive-text"))
            paa = bc.serialize(vals.get("active-text"))
            # Only when the device actually named them; "inactive"/"active"
            # invented by us would be noise in the export.
            if isinstance(av, str) and isinstance(paa, str) and (av or paa):
                pt["state_text"] = [av, paa]
    # The output of a loop has a unit, and it is kept under a name of its own.
    loops = [o for o in wanted if o.startswith("loop,")]
    if loops:
        try:
            for oid, vals in (await bc.read_objects_bulk(bacnet_app, addr, loops, props=("output-units",), gate=gate)).items():
                u = bc.serialize(vals.get("output-units"))
                if isinstance(u, str) and by_id.get(oid):
                    by_id[oid]["units"], by_id[oid]["unit_symbol"] = u, bc.unit_symbol(u)
        except COMM_ERRORS:
            pass
    sched = [o for o in wanted if o.split(",")[0] == "schedule"]
    if sched:
        await _les_ukeprogram(job, bacnet_app, addr, by_id, sched)

    for oid, vals in extra.items():
        pt = by_id.get(oid)
        if not pt:
            continue
        pt["description"] = bc.serialize(vals.get("description"))
        pt["status"] = bc.status_flags_to_list(vals.get("status-flags"))
        # The first pass did not ask for the flags, so it is here they become known. Without this nobody could say that there are none.
        pt["status_lest"] = vals.get("status-flags") is not None and not bc.is_error(vals.get("status-flags"))
    _levende(body.address, points)

    await _les_arsaker(job, bacnet_app, addr, by_id)
    try:
        rev, antall, _apdu = await revisjon
        if not objids.hull and not body.include_all_types and not any(p.get("unread") for p in points):
            PUNKTMINNE.lagre(body.address, body.device_instance, rev, antall or len(objids), type_counts, points, job.get("identity"),
                             {k: bc.caps_for(str(addr)).get(k) for k in ("rpm", "batch", "batch_props", "bunt_verdi") if not (k in ("rpm", "batch") and bc.caps_for(str(addr)).get("tvil"))})
    except Exception:
        _feil("punktminne")
    nf.merk(points)
    return _points_result(partial=False)


class FlaggBody(BaseModel):
    address: str
    objids: List[str]


@app.post("/api/device/flagg")
async def device_flagg(body: FlaggBody):
    """The status flags of some points read again, with the reason for each flag
    that is a fault or an alarm. A flag that could not be read comes back with
    lest=false, and is never taken for "cleared"."""
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    addr = device_address(body.address)
    ider = body.objids[:300]
    try:
        data = await bc.read_objects_bulk(bacnet_app, addr, ider, props=("status-flags",), use_caps=False)
        ut: Dict[str, Dict[str, Any]] = {}
        for oid in ider:
            v = (data.get(oid) or {}).get("status-flags")
            lest = v is not None and not bc.is_error(v)
            ut[oid] = {"status": bc.status_flags_to_list(v) if lest else [], "lest": lest}
        flagget = [oid for oid, x in ut.items() if x["lest"] and {"fault", "in-alarm"} & set(x["status"])]
        for oid, g in (await bc.read_flag_reasons(bacnet_app, addr, flagget)).items():
            ut[oid].update(g)
    except COMM_ERRORS as e:
        return {"status": "error", "error": svarfeil(e)}
    return {"status": "done", "flagg": ut}


@app.post("/api/device/points")
async def device_points(body: LoadPointsBody):
    """Start the load as a job; the UI polls /api/job/{id} for progress."""
    if nm.parse_any(body.address):
        return _modbus_points_job(body)
    if nkx.parse_address(body.address):
        return _knx_points_job(body)
    if nmu.tolk_adresse(body.address):
        return _mbus_points_job(body)
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}

    job = _new_job("points")
    job["background"] = bool(body.background)

    async def run():
        if not job["background"]:
            _FORAN[job["id"]] = (job["app"], time.monotonic())
        try:
            job["result"] = await _load_points(job, bacnet_app, body)
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            raise
        except COMM_ERRORS as e:
            job["status"] = "error"
            job["error"] = f"{type(e).__name__}: {e}"
        finally:
            _FORAN.pop(job["id"], None)

    job["app"] = id(bacnet_app)
    job["task"] = asyncio.create_task(run())
    return {"status": "started", "job_id": job["id"]}


@app.post("/api/job/{job_id}/promote")
def job_promote(job_id: str):
    """Turn a background read into a foreground one.

    Clicking the device the prefetch happens to be reading adopts that job
    rather than starting a second read of the same controller - but it then
    has to stop yielding to other foreground work, and start holding others
    back itself."""
    job = JOBS.get(job_id)
    if not job:
        return {"status": "error", "error": t("Ukjent jobb", "Unknown job")}
    if job.get("background"):
        job["background"] = False
        if job["status"] == "running":
            _FORAN[job_id] = (job.get("app", 0), time.monotonic())
    return {"status": "done"}


@app.post("/api/job/{job_id}/demote")
def job_demote(job_id: str):
    """The other way: the user has walked away from the device. What is being read is worth keeping, so it goes on behind the others."""
    job = JOBS.get(job_id)
    if not job:
        return {"status": "error", "error": t("Ukjent jobb", "Unknown job")}
    job["background"] = True
    _FORAN.pop(job_id, None)
    return {"status": "done"}


LIVE_VENT = float(_env("LIVE_VENT", "2.5") or 2.5)       # so long a round waits for one device when there are others
_LIVE_GAAR: Dict[tuple, asyncio.Task] = {}


async def _live_svar(spor: Dict[str, Tuple[tuple, Any]], vent: float = LIVE_VENT) -> Dict[str, Any]:
    """
    One question for each device, and none of them holds up the others. The one that has not answered in time goes on being asked, and what
    it says comes with the next round. One that was silent the last time is not waited for at all, unless it is the only one.
    `spor` is {address: (what it is asked, a function that asks)}, and only those that answered are in what comes back.
    """
    if not spor:
        return {}
    lokke, oppg, nye = asyncio.get_running_loop(), {}, []

    def taus(adr: str) -> bool:
        p = nm.parse_any(adr)
        if p:
            k = _MB_KLIENTER.get(p["key"])
            return k is not None and k.taus_siden(p["unit"]) is not None
        return not adr.startswith(IKKE_BACNET) and bc.taus(device_address(adr))

    def kast(nokkel, o) -> None:
        if _LIVE_GAAR.get(nokkel) is o:
            del _LIVE_GAAR[nokkel]

    for ip, (nokkel, lag) in spor.items():
        o = _LIVE_GAAR.get(nokkel)
        if o is None:
            o = _LIVE_GAAR[nokkel] = asyncio.ensure_future(lag())
            # Nobody may come back for it: then it is thrown away, and with it an answer that has grown old
            o.add_done_callback(lambda _o, n=nokkel: lokke.call_later(20, kast, n, _o))
            if not taus(ip):
                nye.append(o)
        oppg[ip] = o
    if nye:
        await asyncio.wait(nye, timeout=vent)
    if not any(o.done() for o in oppg.values()):
        await asyncio.wait(oppg.values(), return_when=asyncio.FIRST_COMPLETED)
    ut = {}
    for ip, o in oppg.items():
        if o.done():
            _LIVE_GAAR.pop(spor[ip][0], None)
            if not o.cancelled() and o.exception() is None:
                ut[ip] = o.result()
    return ut


def _taus_siden(adr: str) -> Optional[float]:
    """Since when a device has given no answer, or None for one that does. The account of those that are open in the window decides. Of the
    others, which a phone may have opened by itself, it is known from the last questions."""
    naa = time.time()
    if adr in KONTAKT.fulgt:
        e = KONTAKT.enheter[adr]
        return round(e.sist_ok or e.borte_fra, 1) if KONTAKT.stand(e, naa) == "borte" else None
    p = nm.parse_any(adr)
    if p:
        k = _MB_KLIENTER.get(p["key"])
        siden = k.taus_siden(p["unit"]) if k is not None else None
    else:
        siden = None if adr.startswith(IKKE_BACNET) else bc.TAUSE.get(str(device_address(adr)))
    return round(siden, 1) if siden and naa - siden > 8 else None


@app.post("/api/poll")
async def poll(body: PollBody):
    targets = {a: o for a, o in body.targets.items() if not a.startswith(IKKE_BACNET)}
    tider: Dict[str, Dict[str, float]] = {}
    out: Dict[str, Dict[str, Any]] = {}
    cov_ok: Dict[str, List[str]] = {}
    grunner: Dict[str, Dict[str, Any]] = {}              # the channels of a bus coupler that gave no value, and why
    tekster: Dict[str, Dict[str, Any]] = {}              # the status points that say in words what they are doing
    bacnet_app = _require_app() if targets else None
    if targets and bacnet_app is None:
        if len(targets) == len(body.targets):
            return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
        targets = {}                                     # what is on the other buses is read all the same

    annen: List[str] = []

    async def en_buss(a: str, objids: List[str]) -> Dict[str, Any]:
        g: Dict[str, Dict[str, Any]] = {}
        if a.startswith("mu:"):
            v, naar = await _mbus_poll({a: objids})
        elif a.startswith("kx:"):
            v = await _knx_poll({a: objids})
            naar = {a: _KNX_TIDER.get(a, {})}
        else:
            v, naar = await _modbus_poll({a: objids}, g), {}
        return {"v": v.get(a) or {}, "naar": naar.get(a), "grunn": g.get(a)}

    async def one_device(ip: str, objids: List[str]) -> Dict[str, Any]:
        addr = device_address(ip)
        enhet_app = await _app_for(ip) or bacnet_app
        _enhet_byttet(ip, body.instans.get(ip))
        if body.behold:
            fra_cov, les = {}, list(objids)
        elif body.cov:
            fra_cov, les = _cov_del(enhet_app, ip, objids)
        else:
            # Polling only: anything the device was already watched for is let go, and every value is asked for
            _glem_cov(ip)
            fra_cov, les = {}, list(objids)

        async def det_som_leses():
            try:
                v = await bc.poll_values(enhet_app, addr, les) if les else {}
            except COMM_ERRORS:
                return {}
            # No answer is not a value. What was known stands, and who answers is told of by nabe_kontakt.
            return {} if bc.taus(addr) else v

        naa, mine = time.time(), LEVENDE.get(ip) or {}
        snakker = [o for o in objids if o in mine and naa - mine[o] >= LEVENDE_HVERT]
        lest, meldt, sagt, feil = await asyncio.gather(det_som_leses(), _cov_se_over(enhet_app, ip, fra_cov), _les_levende(enhet_app, addr, ip, snakker),
                                                       _er_annen(ip, body.instans.get(ip)))
        if feil:                     # the values of another plant are not to stand under the names of this one
            _glem_cov(ip)
            return {"": None}
        return {**lest, **meldt, "": (list(meldt), sagt)}

    svar = await _live_svar({a: (("live", a, body.cov, body.behold, body.instans.get(a), tuple(o)), functools.partial(one_device if a in targets else en_buss, a, o))
                             for a, o in body.targets.items() if o and (a in targets or a.startswith(IKKE_BACNET))})
    for a, v in svar.items():
        if a in targets:
            ekstra = v.pop("", ([], {}))
            if ekstra is None:
                annen.append(a)
                continue
            meldt, sagt = ekstra
            out[a] = v
            if meldt:
                cov_ok[a] = meldt
            if sagt:
                tekster[a] = {o: [s, time.time(), v.get(o)] for o, s in sagt.items()}
            continue
        out[a] = v["v"]
        if v["naar"] is not None:
            tider[a] = v["naar"]
        if v["grunn"] is not None:
            grunner[a] = v["grunn"]
    for a, v in out.items():
        HISTORIE.noter(a, v, {}, time.time(), _hull(a))
    return {"status": "done", "ts": time.time(), "values": out, "tider": tider, "taus": {a: s for a in body.targets if (s := _taus_siden(a))},
            "cov": sum(1 for c in COV.values() if c.get("ok") and c.get("har") and c.get("status") != "stille"),
            "cov_stille": _cov_stille_i(targets), "cov_ok": cov_ok, "grunner": grunner, "tekster": tekster, "annen": annen}


@app.post("/api/object/detail")
async def object_detail(body: DetailBody):
    if nm.parse_any(body.address):
        return _modbus_detail(body)
    if nkx.parse_address(body.address):
        return _knx_detail(body)
    if nmu.tolk_adresse(body.address):
        return _mbus_detail(body)
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    addr = device_address(body.address)
    try:
        props = await bc.read_object_detail(bacnet_app, addr, body.objid)
    except COMM_ERRORS as e:
        return {"status": "error", "error": svarfeil(e)}
    uten = props.pop("_uten", [])
    slippes = [{"pri": e.get("priority"), "t": e.get("due_ts")} for e in _load_pending().values() if e.get("address") == body.address and e.get("objid") == body.objid]
    # What this NABE itself holds the point at. The simulator's points too: there it behaves as it would in a plant.
    mine = [{"pri": o["priority"], "v": o["value"], "t": o["ts"]} for o in mine_overstyringer(simulert=True) if o["address"] == body.address and o["objid"] == body.objid]
    # And what it was last set to for good from here: it stands on a priority like any other, and is ours.
    satt = next(({"pri": e.get("priority") or 16, "v": e.get("value"), "t": e.get("ts")} for e in reversed(WRITE_LOG)
                 if e.get("varig") and e.get("status") == "done" and e.get("address") == body.address and e.get("objid") == body.objid), None)
    ut = {"status": "done", "objid": body.objid, "properties": props, "uten": uten, "slippes": slippes, "mine": mine, "satt": satt}
    b = props.get("description")
    if isinstance(b, str) and LEVENDE_TEKST.match(b):
        ut["levende"] = [b.strip(), time.time(), props.get("present-value")]
    return ut


@app.post("/api/object/all")
async def object_all(body: DetailBody):
    """Every property of one object, for «Alle egenskaper» in the inspector."""
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    addr = device_address(body.address)
    try:
        d = await bc.read_object_all(bacnet_app, addr, body.objid)
    except COMM_ERRORS as e:
        return {"status": "error", "error": svarfeil(e)}
    return {"status": "done", "objid": body.objid, **d}


async def _auto_release(addr: Address, objid: str, prop: str,
                        priority: int, delay_s: float, ip: str,
                        key: Optional[str] = None, instans: Optional[int] = None) -> None:
    """Release a commanded priority again after `delay_s`.

    Keeps trying if the plant is unreachable when the time comes. The previous
    version returned as soon as the proxy was disconnected, which on these
    links is a normal event - and it left the point commanded with no record
    that the release had been skipped.
    """
    key = key or _frist_nokkel(ip, objid, priority, instans)
    annen = False                    # the last who answered was somebody else
    try:
        if delay_s > 0:
            await asyncio.sleep(delay_s)
    except asyncio.CancelledError:
        return

    frist = time.time() + RELEASE_MAX_WAIT
    forsok = 0
    while True:
        bacnet_app = await _app_for(ip)
        if bacnet_app is not None:
            # With another VPN up, the same address is another plant's. It waits then, as it does for one that is out of reach.
            try:
                annen = await _rett_enhet(ip, instans, 0.0) is False
                ute = annen
            except asyncio.TimeoutError:
                ute = True
        if bacnet_app is not None and not ute:
            vaart = (_load_pending().get(key) or {}).get("staar")
            naa = await _i_plassen(bacnet_app, addr, objid, priority) if vaart is not None else None
            if naa is not None and not _samme_verdi(naa, vaart):
                # Somebody has forced it to something else since. That is theirs, and not for NABE to let go of.
                _pending_remove(key)
                log_write({"address": ip, "objid": objid, "prop": prop, "priority": priority, "instans": instans, "action": "forget", "value": None, "status": "done",
                           "error": t(f"Ikke frigitt: noen andre har satt punktet til {naa} etter deg.", f"Not released: somebody else has set the point to {naa} after you.")})
                return
            try:
                result = await bc.write_value(
                    bacnet_app, addr, objid, None, prop=prop, priority=priority
                )
            except COMM_ERRORS as e:
                result = {"status": "error", "error": f"{type(e).__name__}: {e}"}
            _cov_glem(ip, objid)
            if result.get("status") == "done":
                _pending_remove(key)
                log_write({
                    "address": ip, "objid": objid, "prop": prop, "priority": priority, "instans": instans,
                    "action": "auto-release", "value": None,
                    "status": "done", "error": None,
                    "attempts": forsok + 1,
                })
                return
        forsok += 1
        if time.time() > frist:
            # Recorded rather than dropped: someone has to be able to see that
            # this point may still be commanded.
            _pending_remove(key)
            log_write({
                "address": ip, "objid": objid, "prop": prop, "priority": priority, "instans": instans,
                "action": "auto-release", "value": None, "status": "error",
                "error": t(f"En annen enhet svarte på {ip}, så punktet ble ikke frigitt. Det kan fortsatt være tvunget på anlegget du skrev det på.",
                           f"Another device answered at {ip}, so the point was not released. It may still be forced at the plant you wrote it on.") if annen else t(f"Ga opp etter {forsok} forsøk over {RELEASE_MAX_WAIT // 3600} timer. Punktet kan fortsatt være tvunget.",
                           f"Gave up after {forsok} attempts over {RELEASE_MAX_WAIT // 3600} hours. The point may still be forced."),
                "attempts": forsok,
            })
            print(f"ADVARSEL: klarte ikke frigi {ip} {objid} @pri {priority}")
            return
        try:
            await asyncio.sleep(RELEASE_RETRY_SECONDS)
        except asyncio.CancelledError:
            return


async def _restore_pending_releases() -> None:
    """Pick up timers that were running when the service last stopped.

    Anything already overdue is released as soon as the proxy is up; the rest
    keeps the time it had left.
    """
    d = _load_pending()
    if not d:
        return
    for key, e in list(d.items()):
        try:
            _start_frist(key, e)
        except (KeyError, ValueError, TypeError):
            _pending_remove(key)
    print(f"Gjenopptok {len(d)} ventende frigivelse(r) etter omstart")


class NyhetsbrevBody(BaseModel):
    epost: str = ""
    samtykke: bool = False


@app.get("/api/nyhetsbrev")
def nyhetsbrev_status():
    st = nabe_nyhetsbrev.status(DATA_DIR)
    if MINI:
        st["oppsatt"] = False      # Mini makes no call out to the internet, so the sign-up is not offered there
    return {"status": "done", **st}


@app.post("/api/nyhetsbrev/meld")
def nyhetsbrev_meld(body: NyhetsbrevBody):
    if MINI:
        return {"status": "error", "error": t("NABE Mini kobler seg ikke til internett.", "NABE Mini does not connect to the internet.")}
    try:
        return {"status": "done", **nabe_nyhetsbrev.meld_paa(DATA_DIR, body.epost, body.samtykke)}
    except nabe_nyhetsbrev.Feil as e:
        return {"status": "error", "error": str(e)}


@app.post("/api/nyhetsbrev/glem")
def nyhetsbrev_glem():
    return {"status": "done", **nabe_nyhetsbrev.glem(DATA_DIR)}


@app.get("/api/readonly")
def get_readonly():
    return {"enabled": state["read_only"]}


@app.post("/api/readonly")
def set_readonly(body: ReadOnlyBody):
    state["read_only"] = bool(body.enabled)
    return {"enabled": state["read_only"]}


_load_write_log()


@app.get("/api/writelog")
def get_writelog():
    return {"status": "done", "entries": list(reversed(WRITE_LOG))}


def mine_overstyringer(simulert: bool = False) -> List[Dict[str, Any]]:
    """
    What this NABE has written and not handed back: the last word in the
    write log for each point and priority, where that word was a write.
    A release or an auto-release cancels it, and so does a value set for good on
    the same priority. This is the list that has to be empty before you leave a plant.
    """
    return [{"address": k[0], "objid": k[1], "priority": k[2], "instans": k[3], "value": e.get("value"), "ts": e.get("ts"),
             **({"uvisst": True} if e.get("uvisst") else {})} for k, e in _aktive_skrivinger(simulert).items()]


def _aktive_skrivinger(simulert: bool = True) -> Dict[tuple, Dict[str, Any]]:
    aktive: Dict[tuple, Dict[str, Any]] = {}
    for e in WRITE_LOG:
        if e.get("sim") and not simulert:
            continue            # written to the simulator: nothing is left commanded in a plant
        if e.get("prop", "present-value") != "present-value" or e.get("priority") is None:
            continue
        # A write nobody confirmed may stand there, so it is on the list until it is let go of. A release nobody confirmed takes nothing off it.
        if e.get("status") != "done" and not (e.get("uvisst") and e.get("action") == "write" and not e.get("varig")):
            continue
        k = (e.get("address"), e.get("objid"), e.get("priority"), e.get("instans"))
        if e.get("action") == "write" and not e.get("varig"):
            aktive.pop(k[:3] + (None,), None)
            aktive[k] = e
        elif e.get("varig") or e.get("action") in ("release", "auto-release", "forget"):
            # forget: released some other way - from Niagara, by a colleague -
            # and taken off the list by hand.
            for n in [n for n in aktive if n[:3] == k[:3] and (k[3] is None or n[3] in (None, k[3]))]:
                aktive.pop(n)
    return aktive


_RUTER = {"t": 0.0, "liste": []}


def rutetabell() -> List[tuple]:
    """(network, local ip) for every route except the default one, read at
    most every few seconds - the site list asks about all sites at once."""
    if time.time() - _RUTER["t"] < 4:
        return _RUTER["liste"]
    liste = []
    try:
        tekst = _rutetabell()
        for linje in tekst.splitlines():
            m = _RUTE_LINJE.match(linje)
            if not m:
                continue
            try:
                net = ipaddress.IPv4Network(f"{m.group(1)}/{m.group(2)}", strict=False)
            except ValueError:
                continue
            if net.prefixlen == 0 or net.is_multicast or net.is_loopback or net.is_link_local:
                continue
            liste.append((net, m.group(4)))
    except Exception:
        pass
    _RUTER.update(t=time.time(), liste=liste)
    return liste


def naabar(target: str, kort: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """The adapter that reaches `target` without the default route: one on
    its subnet, or one a VPN has put a route through. None means the only
    way there is the internet, which on site means the tunnel is down."""
    try:
        hosts, net = parse_target(target)
        mal = ipaddress.IPv4Address(hosts[0] if hosts else str(net.network_address + 1))
    except Exception:
        return None
    if mal.is_loopback:
        # Simulators and a NABE on the same PC: always there.
        return {"ip": "127.0.0.1", "interface": "Loopback", "cidr": "127.0.0.1/8"}
    oppe = {e["ip"]: e for e in kort}
    for e in sorted(kort, key=lambda e: -e["prefix"]):
        if e["prefix"] < 32 and mal in ipaddress.IPv4Network(e["cidr"], strict=False):
            return {"ip": e["ip"], "interface": e["interface"], "cidr": e["cidr"]}
    treff = [(n, ip) for n, ip in rutetabell() if mal in n and ip in oppe and n.prefixlen < 32]
    if not treff:
        return None
    n, ip = max(treff, key=lambda t: t[0].prefixlen)
    e = oppe[ip]
    return {"ip": ip, "interface": e["interface"], "cidr": e["cidr"]}


# A route is not an answer. A WireGuard tunnel keeps its routes while the
# other end is gone, so every site behind it looked in reach and the tunnel
# game never came. And a ping is not an answer either: at home the router is
# often 192.168.2.1 too, so a site there answered from the wrong building.
# So each site with a route is asked over BACnet whether one of the devices
# it remembers is still there, by its instance. In the background, every
# half minute at most, so the list stays instant. Only the game listens.
_SVARER: Dict[str, Any] = {}
_SVARER_LAS = threading.Lock()
_LOKKE: Dict[str, Any] = {"l": None}


@app.on_event("startup")
async def _husk_lokka():
    _LOKKE["l"] = asyncio.get_running_loop()


async def _sjekk_svar(key: str, enheter: List[Dict[str, Any]]) -> None:
    ok = False
    if state["app"] is None:
        _SVARER.pop(key, None)
        return
    if state["app"] is not None:
        sem = asyncio.Semaphore(2)
        for d in enheter[:2]:
            try:
                app_ = await _app_for(d["address"])
                r = await probe_host_unicast(app_, d["address"], 1.2, sem)
            except Exception:
                r = None
            if r and (d.get("device_instance") is None or r.get("device_instance") == d.get("device_instance")):
                ok = True
                break
    _SVARER[key] = {"t": time.time(), "ok": ok, "gaar": False}


def svarer(key: str, site: Dict[str, Any], hvert: float = 30.0) -> Optional[bool]:
    """True, False, or None while the first question is still out. A site
    that never had a device has nothing to answer with: False."""
    enheter = [d for d in (site.get("enheter") or []) if d.get("address")]
    if not enheter:
        return False
    with _SVARER_LAS:
        s = _SVARER.get(key)
        if _LOKKE["l"] and state["app"] is not None and (not s or (time.time() - s["t"] > hvert and not s["gaar"])):
            _SVARER[key] = dict(s or {"ok": None}, t=time.time(), gaar=True)
            asyncio.run_coroutine_threadsafe(_sjekk_svar(key, enheter), _LOKKE["l"])
        return (_SVARER.get(key) or {}).get("ok")


@app.get("/api/anlegg")
def anlegg_liste():
    """The sites panel: every remembered site, newest first, with its
    vendors, what is still overridden there, and whether it is reachable."""
    try:
        kort = list_interfaces()
    except Exception:
        _feil("anlegg_liste")
        kort = []
    overstyrt: Dict[str, int] = {}
    for o in mine_overstyringer():
        a = str(o.get("address") or "")
        overstyrt[a] = overstyrt.get(a, 0) + 1
    ut = []
    prov = 0
    for key, s in sorted(SITES.items(), key=lambda kv: -(kv[1].get("sist") or 0)):
        if str(key).startswith("127."):
            continue
        enheter = s.get("enheter") or []
        adr = {str(d.get("address") or "") for d in enheter}
        lev: Dict[str, int] = {}
        for d in enheter:
            if d.get("vendor"):
                lev[d["vendor"]] = lev.get(d["vendor"], 0) + 1
        ranges = s.get("ranges") or key.split(" ")
        nb = naabar(ranges[0], kort) if ranges else None
        sv = svarer(key, s) if ranges and nb else False
        # Devices of this site that answered a scan in the last ten minutes, through an adapter that is still up:
        # in reach now, and through that adapter. A full-tunnel VPN has no route of its own, so this is what tells.
        nylig = [str(d.get("address")) for d in enheter if time.time() - HORT.get(str(d.get("address")), 0) < 600]
        if nylig:
            e1 = next((e for e in kort if e["ip"] == DEVICE_KORT.get(nylig[0])), None)
            if e1 and not str(e1["ip"]).startswith("127."):
                nb = nb or {"ip": e1["ip"], "interface": e1["interface"], "cidr": e1["cidr"], "standard": True}
                sv = True
        if ranges and nb is None and enheter and prov < 3 and s.get("sist") and time.time() - s["sist"] < 30 * 86400:
            # No route says it is there. A full-tunnel VPN (FortiClient, say) holds
            # only the default route, and the site behind it still answers. Only
            # an answer from one of its own devices counts, and only the three
            # newest sites are asked, so a tunnel into an office is not used to
            # probe every customer ever visited.
            prov += 1
            r0 = svarer(key, s, 120.0)
            if r0 is None:
                sv = None            # the question is still out
            if r0:
                adr0 = next((str(d["address"]) for d in enheter if d.get("address")), "")
                ip0 = _adapter_for(adr0) if adr0 else None
                e0 = next((e for e in kort if e["ip"] == ip0), None)
                if e0 and not str(e0["ip"]).startswith("127."):
                    nb = {"ip": e0["ip"], "interface": e0["interface"], "cidr": e0["cidr"], "standard": True}
                    sv = True
                elif ip0 and not str(ip0).startswith("127."):
                    # It answered, so it is in reach, even when the adapter it went out on is not in the list.
                    nb = {"ip": ip0, "interface": _kort_navn(ip0) or "VPN", "cidr": f"{ip0}/32", "standard": True}
                    sv = True
        ut.append({
            "key": key, "navn": s.get("navn") or "", "enheter": len(enheter),
            "sist": s.get("sist"), "ganger": s.get("ganger", 0), "modus": s.get("modus"),
            "leverandorer": sorted(lev.items(), key=lambda kv: -kv[1])[:3],
            "overstyrt": sum(n for a, n in overstyrt.items() if a in adr),
            "naabar": nb,
            "svarer": sv,
            "navnliste": [d.get("object_name") for d in enheter if d.get("object_name")][:60],
        })
    return {"status": "done", "anlegg": ut[:40]}


_SVAR_ADR: Dict[str, Dict[str, Any]] = {}


async def _svarer_adresse(adresse: str, maks_alder: float = 30.0, vent: float = 3.5) -> Optional[bool]:
    """Does the device at this address answer right now? None when that cannot be
    asked (not connected, an address behind a gateway) or the answer did not come
    in time: unknown is never taken for "no"."""
    if state["app"] is None or not _plain_ip(adresse):
        return None
    c = _SVAR_ADR.get(adresse)
    if c and time.time() - c["t"] < maks_alder:
        return c["ok"]

    async def sporr() -> Optional[bool]:
        app_ = await _app_for(adresse)
        if app_ is None:
            return None
        for _ in range(2):
            try:
                await asyncio.wait_for(
                    app_.read_property(device_address(adresse), "device,4194303", "object-identifier"), timeout=1.5)
                return True
            except ErrorRejectAbortNack:
                return True              # it answered, it just refused the wildcard
            except COMM_ERRORS:
                continue
        return False

    try:
        ok = await asyncio.wait_for(sporr(), timeout=vent)
    except asyncio.TimeoutError:
        return None
    if ok is not None:
        _SVAR_ADR[adresse] = {"t": time.time(), "ok": ok}
    return ok


@app.get("/api/mine")
async def get_mine(fersk: int = 0):
    """What you hold, each with whether its plant can be reached from here
    now. A point on a network you have left cannot be released, and asking
    you to at the door only gets in the way.

    A route is not an answer: the PC can sit on the same subnet as a plant that is
    switched off, or a rig on another wall of the building. So the device itself is
    asked, and only one that does not answer counts as out of reach. `fersk` asks
    again instead of using an answer from the last half minute."""
    def veier() -> List[Dict[str, Any]]:
        try:
            kort = list_interfaces()
        except Exception:
            _feil("get_mine")
            kort = []
        return [{**o, "naabar": naabar(str(o.get("address") or ""), kort) is not None} for o in mine_overstyringer()]

    ut = await asyncio.to_thread(veier)        # asking Windows for its routes takes a second, and everything else waited for it
    adresser = sorted({o["address"] for o in ut if o["naabar"]})
    if adresser:
        svar = await asyncio.gather(*[_svarer_adresse(a, 0.0 if fersk else 30.0) for a in adresser])
        stille = {a for a, s in zip(adresser, svar) if s is False}
        for o in ut:
            if o["address"] in stille:
                o["naabar"] = False

        async def hos_en_annen(o: Dict[str, Any]) -> None:
            try:
                if await _rett_enhet(o["address"], o.get("instans"), 0.0 if fersk else 30.0, 1) is False:
                    o.update(naabar=False, annen=True)
            except asyncio.TimeoutError:
                pass
        await asyncio.gather(*[hos_en_annen(o) for o in ut if o["naabar"]])
    # What each is called, and when it is let go by itself: the phone has neither read the point nor set the timer.
    frist = _load_pending() if ut else {}
    for o in ut:
        o.update({k: v for k, v in _kjente_punkter(o["address"], o["instans"] if o.get("instans") is not None else _instans_for(o["address"])).get(o["objid"], {}).items() if k != "writable"})
        if o["address"] in FOLG.enheter:
            o["enhet"] = FOLG.enheter[o["address"]].navn
        slippes = (frist.get(_frist_nokkel(o["address"], o["objid"], o["priority"], o.get("instans"))) or {}).get("due_ts")
        if slippes:
            o["slippes"] = slippes
    return {"status": "done", "overstyrt": ut}


class GlemBody(BaseModel):
    address: str
    objid: str
    priority: int
    instans: Optional[int] = None


@app.post("/api/mine/glem")
def glem_mine(body: GlemBody):
    """Off the list without writing anything to the plant: the value is to stay as it is, or the point was
    released some other way. A release that is owed is dropped with it. Logged like everything else."""
    _avlys_frist(body.address, body.objid, body.priority, body.instans)
    log_write({"address": body.address, "objid": body.objid, "prop": "present-value", "instans": body.instans,
               "priority": body.priority, "action": "forget", "value": None, "status": "done"})
    return {"status": "done"}


# ------------------------------------------------------------------ self-update
# An installed NABE can fetch the newest release itself. The file is checked
# against the maintainer's signature (nabe_signatur.py) before anything is
# unpacked, and the installer inside it runs only after NABE has closed.
if MINI:
    _opp = None
else:
    import nabe_oppdater as _opp

OPPD_DIR = DATA_DIR / "oppdatering"
OPPD: Dict[str, Any] = {"status": "ledig", "tekst": "", "feil": "", "versjon": None, "gjort": 0, "total": 0}
OPPD_INFO: Dict[str, Any] = {"t": 0.0, "info": None}
_OPPD_GAAR = ("laster", "sjekker", "pakker ut", "starter", "klar")


@app.get("/api/oppdatering")
async def oppdatering():
    """The newest release, checked at most every five minutes, and what an
    update in progress is doing. Without internet the answer is "nothing known"."""
    if MINI:
        return {"status": "done", "her": VERSJON, "ny": None, "notater": "", "signert": False,
                "kanOppdatere": False, "jobb": dict(OPPD), "mini": True}
    if time.time() - OPPD_INFO["t"] > 300:
        OPPD_INFO["t"] = time.time()
        try:
            OPPD_INFO["info"] = await asyncio.get_event_loop().run_in_executor(None, _opp.siste_utgivelse)
        except Exception:
            OPPD_INFO["info"] = None
    u = OPPD_INFO["info"] or {}
    ny = u.get("versjon") if u.get("versjon") and _opp.tall(u["versjon"]) > _opp.tall(VERSJON) else None
    return {"status": "done", "her": VERSJON, "ny": ny, "notater": (u.get("notater") or "")[:4000],
            "signert": bool(u.get("sig") and u.get("zip")),
            "kanOppdatere": _opp.er_installert(Path(__file__).parent), "jobb": dict(OPPD)}


@app.post("/api/oppdater")
async def oppdater():
    if MINI or not _opp.er_installert(Path(__file__).parent):
        return {"status": "error", "error": t(
            "Oppdatering i appen virker bare for installert NABE. Last ned den nye versjonen fra GitHub.",
            "Updating from inside the app only works for an installed NABE. Download the new version from GitHub.")}
    if OPPD["status"] in _OPPD_GAAR:
        return {"status": "error", "error": t("En oppdatering pågår allerede", "An update is already in progress")}
    OPPD.update(status="laster", tekst=t("Ser etter ny versjon", "Looking for a new version"), feil="", versjon=None, gjort=0, total=0)

    def melding(tekst: str) -> None:
        OPPD["tekst"] = tekst
        OPPD["status"] = ("sjekker" if "ignatur" in tekst else "pakker ut" if "akker ut" in tekst
                          else "starter" if "tarter" in tekst else "laster")

    def fremdrift(gjort: int, total: int) -> None:
        OPPD["gjort"], OPPD["total"] = gjort, total

    def jobb() -> None:
        try:
            r = _opp.oppdater(VERSJON, Path(__file__).parent, OPPD_DIR, os.getpid(), melding, fremdrift=fremdrift)
            OPPD.update(status="klar", versjon=r["versjon"], tekst="")
        except _opp.Feil as e:
            OPPD.update(status="feil", feil=str(e), tekst="")
        except Exception as e:
            OPPD.update(status="feil", feil=f"{type(e).__name__}: {e}", tekst="")

    asyncio.get_event_loop().run_in_executor(None, jobb)
    return {"status": "started"}


@app.on_event("startup")
async def _rydd_oppdateringer():
    """Old update packages are removed a minute after start, when NABE is up and the installer that
    started it is done. Only an installed NABE has any, and never while an update is running."""
    if MINI or not _opp.er_installert(Path(__file__).parent):
        return

    async def senere():
        await asyncio.sleep(60)
        if OPPD["status"] not in _OPPD_GAAR:
            await asyncio.get_running_loop().run_in_executor(None, _opp.rydd, OPPD_DIR)

    BAKGRUNN.append(asyncio.create_task(senere()))


NY_VERSJON: Dict[str, Any] = {"t": 0.0, "versjon": None}


@app.get("/api/ny-versjon")
async def ny_versjon():
    """The version on GitHub, checked at most once an hour. Never blocks:
    without internet the answer is simply that nothing is known."""
    if not MINI and time.time() - NY_VERSJON["t"] > 3600:
        NY_VERSJON["t"] = time.time()

        def hent():
            import re as _re
            url = "https://raw.githubusercontent.com/beepbop420/bacnet-explorer/main/server.py"
            with urllib.request.urlopen(url, timeout=4) as r:
                m = _re.search(r'VERSJON = "([^"]+)"', r.read(200000).decode("utf-8", "replace"))
                return m.group(1) if m else None
        try:
            NY_VERSJON["versjon"] = await asyncio.get_event_loop().run_in_executor(None, hent)
        except Exception:
            NY_VERSJON["versjon"] = None
    return {"status": "done", "her": VERSJON, "github": NY_VERSJON["versjon"]}


class SchedBody(BaseModel):
    address: str
    device_instance: int


class TrendBody(BaseModel):
    address: str
    objid: str
    limit: int = 500


@app.post("/api/device/schedules")
async def device_schedules(body: SchedBody):
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    addr = device_address(body.address)
    try:
        objids = await bc.read_object_list(bacnet_app, addr, f"device,{body.device_instance}", krev_svar=True)
    except COMM_ERRORS as e:
        return {"status": "error", "error": svarfeil(e)}

    sched = [o for o in objids if o.startswith("schedule,")]
    trends = [o for o in objids if o.startswith("trend-log")]
    kalendere = [o for o in objids if o.startswith("calendar,")]
    if not sched:
        return {"status": "done", "schedules": [], "trend_logs": trends, "calendars": kalendere}
    items = await bc.read_schedules(bacnet_app, addr, sched)
    return {"status": "done", "schedules": items, "trend_logs": trends, "calendars": kalendere}


class AlarmveiBody(BaseModel):
    address: str
    device_instance: int
    punkter: bool = True


@app.post("/api/device/alarmvei")
async def device_alarmvei(body: AlarmveiBody):
    """Who an alarm in this device would reach: its notification classes and their recipients, and which points and
    event enrollments report through which class. Read only."""
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    addr = device_address(body.address)
    try:
        objids = await bc.read_object_list(bacnet_app, addr, f"device,{body.device_instance}", krev_svar=True)
        klasser = [o for o in objids if o.startswith("notification-class,")]
        innm = [o for o in objids if o.startswith("event-enrollment,")]
        kilder = [o for o in objids if o.split(",")[0] in bc.ALARM_KILDER_TYPER] if body.punkter else []
        d = await bc.read_alarmvei(bacnet_app, addr, klasser, innm, kilder)
    except COMM_ERRORS as e:
        return {"status": "error", "error": svarfeil(e)}
    return {"status": "done", "punkter_lest": bool(body.punkter), "antall_objekter": len(objids), **d}


@app.post("/api/object/trendlog")
async def object_trendlog(body: TrendBody):
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    addr = device_address(body.address)
    try:
        data = await bc.read_trend_log(bacnet_app, addr, body.objid, limit=body.limit)
    except COMM_ERRORS as e:
        return {"status": "error", "error": svarfeil(e)}
    return {"status": "done", **data}


class TrendKartBody(BaseModel):
    address: str
    objids: List[str]


@app.post("/api/trend/kart")
async def trend_kart(body: TrendKartBody):
    """Hvilket punkt hver trendlogg logger. Bare lesing."""
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    addr = device_address(body.address)
    kart = {}
    for objid in body.objids[:60]:
        try:
            ref = await asyncio.wait_for(bacnet_app.read_property(addr, objid, "log-device-object-property"), timeout=8)
            dev = getattr(ref, "deviceIdentifier", None)
            kart[objid] = {"objid": bc.objid_str(ref.objectIdentifier),
                           "egenskap": str(ref.propertyIdentifier),
                           "enhet": int(dev[1]) if dev else None}
        except (asyncio.TimeoutError, AttributeError, *bc.COMM_ERRORS):
            continue
    return {"status": "done", "kart": kart}


class SchedWriteBody(BaseModel):
    address: str
    objid: str
    dager: List[List[Dict[str, Any]]]
    instans: Optional[int] = None
    lest: Optional[List[List[Dict[str, Any]]]] = None            # as the page read it, to see whether somebody else has saved since


@app.post("/api/schedule/write")
async def schedule_write(body: SchedWriteBody):
    """Write a whole weekly schedule back to the controller."""
    if state["read_only"]:
        return {"status": "error", "error": t("Lesemodus er pa - skriving er blokkert.", "Read-only is on - writing is blocked.")}
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    galt = await _feil_enhet(body.address, body.instans)
    if galt:
        return {"status": "error", "error": galt}
    addr = device_address(body.address)
    try:
        res = await bc.write_weekly_schedule(bacnet_app, addr, body.objid, body.dager, lest=body.lest)
    except COMM_ERRORS as e:
        res = bc.skrivefeil(e)
    _uvisst(res, ("ukeprogrammet", "the schedule"))

    # A schedule write changes when plant runs for the rest of the week. It
    # belongs in the same log as every other write, with enough detail to see
    # afterwards what was actually sent.
    log_write({
        "address": body.address, "objid": body.objid, "prop": "weekly-schedule",
        "priority": None, "action": "schedule-write",
        "value": f"{res.get('skift', 0)} skift over 7 dager",
        "status": res.get("status"), "error": res.get("error"),
    })
    return res


class EdeBody(BaseModel):
    address: str
    device_instance: int
    objids: List[str]


EDE_PROPS = {"min-pres-value": "min", "max-pres-value": "max", "high-limit": "hi", "low-limit": "lo",
             "notification-class": "nc", "cov-increment": "covinc"}


@app.post("/api/device/ede")
async def device_ede(body: EdeBody):
    """Egenskapene EDE har egne kolonner for. Det enheten ikke har, utelates."""
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    addr = device_address(body.address)
    try:
        data = await bc.read_objects_bulk(bacnet_app, addr, body.objids[:400], props=list(EDE_PROPS), use_caps=False)
    except bc.COMM_ERRORS as e:
        return {"status": "error", "error": svarfeil(e)}
    punkter = {}
    for oid, v in data.items():
        d = {}
        for prop, k in EDE_PROPS.items():
            x = v.get(prop)
            if x is not None and not bc.is_error(x):
                x = bc.serialize(x)
                d[k] = round(x, 4) if isinstance(x, float) else x
        punkter[oid] = d
    cov = None
    try:
        s = await asyncio.wait_for(bacnet_app.read_property(addr, f"device,{body.device_instance}", "protocol-services-supported"), timeout=8)
        navn = [str(x) for x in (bc.serialize(s) or [])] if isinstance(bc.serialize(s), list) else str(s)
        cov = "subscribe-cov" in navn or "subscribeCOV" in navn
    except bc.COMM_ERRORS:
        pass
    return {"status": "done", "punkter": punkter, "cov": cov}


class UrDetaljBody(BaseModel):
    address: str
    objid: str
    kalendere: List[str] = []
    uke: List[Dict[str, Any]] = []


class UrUnntakBody(BaseModel):
    address: str
    objid: str
    unntak: List[Dict[str, Any]]
    instans: Optional[int] = None
    lest: Optional[List[Dict[str, Any]]] = None            # as the page read it, to see whether somebody else has saved since


class UrPeriodeBody(BaseModel):
    address: str
    objid: str
    fra: str
    til: str
    instans: Optional[int] = None
    lest: Optional[Dict[str, Any]] = None


class KalenderBody(BaseModel):
    address: str
    objid: str
    datoer: List[Dict[str, Any]]
    instans: Optional[int] = None
    lest: Optional[List[Dict[str, Any]]] = None            # as the page read it, to see whether somebody else has saved since


@app.post("/api/schedule/detail")
async def schedule_detail(body: UrDetaljBody):
    """Unntak, gyldighetsperiode, standardverdi, kalendere og hva uret faktisk gjør de neste 14 dagene."""
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    try:
        d = await nur.les_detalj(bacnet_app, device_address(body.address), body.objid, body.kalendere, body.uke,
                                 bc.serialize, bc.COMM_ERRORS)
    except bc.COMM_ERRORS as e:
        return {"status": "error", "error": svarfeil(e)}
    return {"status": "done", **d}


@app.get("/api/schedule/helligdager")
def schedule_helligdager(aar: int = 0):
    return {"status": "done", "dager": nur.helligdager(aar if 2000 <= aar <= 2100 else datetime.date.today().year)}


async def _ur_skriv(address: str, objid: str, prop: str, verdi: str, kjor, instans: Optional[int] = None):
    """Alle skrivinger til ur og kalendere: samme lesemodus-sperre og samme logg."""
    if state["read_only"]:
        return {"status": "error", "error": t("Lesemodus er pa - skriving er blokkert.", "Read-only is on - writing is blocked.")}
    bacnet_app = await _app_for(address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    galt = await _feil_enhet(address, instans)
    if galt:
        return {"status": "error", "error": galt}
    try:
        res = await kjor(bacnet_app, device_address(address))
    except bc.COMM_ERRORS as e:
        res = bc.skrivefeil(e)
    _uvisst(res, ("ukeprogrammet", "the schedule"))
    log_write({"address": address, "objid": objid, "prop": prop, "priority": None, "action": "schedule-write",
               "value": verdi, "status": res.get("status"), "error": res.get("error")})
    return res


@app.post("/api/schedule/exceptions/write")
async def schedule_exceptions_write(body: UrUnntakBody):
    async def kjor(a, addr):
        _, lag_verdi = await bc.schedule_value_maker(a, addr, body.objid)
        return await nur.skriv_unntak(a, addr, body.objid, body.unntak, lag_verdi, bc.COMM_ERRORS, lest=body.lest)
    return await _ur_skriv(body.address, body.objid, "exception-schedule", f"{len(body.unntak)} unntak", kjor, body.instans)


@app.post("/api/schedule/period/write")
async def schedule_period_write(body: UrPeriodeBody):
    return await _ur_skriv(body.address, body.objid, "effective-period", f"{body.fra} til {body.til}",
                           lambda a, addr: nur.skriv_periode(a, addr, body.objid, body.fra, body.til, bc.COMM_ERRORS, lest=body.lest), body.instans)


@app.post("/api/calendar/write")
async def calendar_write(body: KalenderBody):
    return await _ur_skriv(body.address, body.objid, "date-list", f"{len(body.datoer)} oppføringer",
                           lambda a, addr: nur.skriv_kalender(a, addr, body.objid, body.datoer, bc.COMM_ERRORS, lest=body.lest), body.instans)


class ClockBody(BaseModel):
    address: str
    instans: Optional[int] = None


class ForcedBody(BaseModel):
    address: str
    objids: List[str]


@app.post("/api/points/forced")
async def points_forced(body: ForcedBody):
    """
    Which priority is holding each of these points, and at what value.

    "Overridden" tells you a point is not following its own logic. It does not
    tell you who took it, and that is the question on a commissioning job -
    priority 8 is a person with a keyboard, 16 is a program. Read on demand for
    a handful of points rather than for every point on every load: a
    priority-array is sixteen values per object.
    """
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    if not body.objids:
        return {"status": "done", "forced": {}}
    addr = device_address(body.address)
    try:
        vals = await bc.read_objects_bulk(
            bacnet_app, addr, body.objids[:400], props=("priority-array",))
    except COMM_ERRORS as e:
        return {"status": "error", "error": f"{type(e).__name__}: {e}"}

    ut = {}
    for oid, v in vals.items():
        raa = v.get("priority-array")
        if raa is None or bc.is_error(raa):
            # The object answered, but not about this: an input has no
            # priority array at all.
            ut[oid] = {"pri": None, "grunn": t("ingen prioritetstabell", "no priority array")}
            continue
        arr = bc.serialize_priority_array(raa)
        # Highest slot with something in it is the one in control.
        traff = next(((i + 1, x) for i, x in enumerate(arr) if x is not None), None)
        if traff:
            ut[oid] = {"pri": traff[0], "verdi": traff[1]}
        else:
            # Every slot empty, yet the device flags it overridden. In BACnet
            # that is the local override: a hand switch on the module or the
            # controller's own out-of-service handling. No amount of releasing
            # priorities will clear it, and saying so saves a wasted trip.
            ut[oid] = {"pri": None, "grunn": t("lokal overstyring pa enheten", "local override on the device")}
    for oid in body.objids:
        # Anything the device never answered for is reported as such rather
        # than quietly left out, or it reads as "nothing is holding it".
        if oid not in ut and oid in body.objids[:400]:
            ut[oid] = {"pri": None, "grunn": t("enheten svarte ikke", "the device did not answer")}
    return {"status": "done", "forced": ut}


@app.post("/api/device/clock")
async def device_clock(body: ClockBody):
    """Set one controller's clock from this PC."""
    if state["read_only"]:
        return {"status": "error", "error": t("Lesemodus er pa - skriving er blokkert.", "Read-only is on - writing is blocked.")}
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    galt = await _feil_enhet(body.address, body.instans)
    if galt:
        return {"status": "error", "error": galt}
    addr = device_address(body.address)
    try:
        res = await bc.sync_clock(bacnet_app, addr)
    except COMM_ERRORS as e:
        res = {"status": "error", "error": f"{type(e).__name__}: {e}"}

    # A clock change moves every schedule and every trend timestamp on the
    # device, so it belongs in the same log as any other write.
    log_write({
        "address": body.address, "objid": f"device,{res.get('device_instance', '?')}",
        "prop": "local-date/local-time", "priority": None, "action": "clock-sync",
        "value": res.get("sendt"),
        "status": res.get("status"),
        "error": res.get("error") or res.get("advarsel"),
    })
    return res


async def _slipp_egne(bacnet_app, addr: Address, body: WriteBody) -> Tuple[List[int], List[int]]:
    """A value set for good is not to lie hidden under what this NABE forced on the same point a while ago. Only what still stands as
    NABE wrote it is let go of: a slot somebody else has written in since is theirs. Returns the priorities let go of, and the ones left."""
    mine = {o["priority"]: o["value"] for o in mine_overstyringer(simulert=True)
            if o["address"] == body.address and o["objid"] == body.objid and o["priority"] < (body.priority or 16)
            and (body.instans is None or o["instans"] in (None, body.instans))}
    if not mine:
        return [], []
    try:
        pa = bc.serialize_priority_array(await asyncio.wait_for(bacnet_app.read_property(addr, body.objid, "priority-array"), timeout=5))
    except COMM_ERRORS:
        return [], sorted(mine)
    slapp, igjen = [], []
    for pri, v in sorted(mine.items()):
        staar = pa[pri - 1] if len(pa) >= pri else None
        if staar is None:
            log_write({"address": body.address, "objid": body.objid, "prop": "present-value", "priority": pri, "sim": _sim_adresse(body.address), "instans": body.instans,
                       "action": "forget", "value": None, "status": "done"})
            continue
        if not _samme_verdi(staar, v):
            igjen.append(pri)
            continue
        r = await write(WriteBody(address=body.address, objid=body.objid, priority=pri, release=True, instans=body.instans))
        (slapp if r.get("status") == "done" else igjen).append(pri)
    return slapp, igjen


@app.post("/api/write")
async def write(body: WriteBody):
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    if state["read_only"]:
        return {"status": "error", "error": t("Lesemodus er på - skriving er blokkert.", "Read-only is on - writing is blocked.")}

    addr = device_address(body.address)
    value = None if body.release else body.value
    if not body.release and value is None:
        return {"status": "error", "error": t("Ingen verdi angitt.", "No value given.")}
    if body.priority is not None and not 1 <= body.priority <= 16:
        return {"status": "error", "error": t("Prioriteten må være fra 1 til 16.", "The priority must be from 1 to 16.")}
    if str(value).strip().lower().lstrip("+-") in ("nan", "inf", "infinity"):
        return {"status": "error", "error": t("Verdien er ikke et tall.", "The value is not a number.")}
    async with _SLOT_LAS.setdefault((body.address, body.objid, body.priority), asyncio.Lock()):
        result = await _skriv_slot(bacnet_app, addr, body, value)
    if result.get("status") == "done" and body.varig and not body.release and body.prop == "present-value":
        result["slapp"], result["igjen"] = await _slipp_egne(bacnet_app, addr, body)
    return result


async def _skriv_slot(bacnet_app, addr: Address, body: WriteBody, value: Any) -> Dict[str, Any]:
    galt = await _feil_enhet(body.address, body.instans)
    if galt:
        return {"status": "error", "error": galt}

    # Read the value back first so the log (and the UI's confirmation) records
    # what the point actually stood at before it was touched.
    before = None
    try:
        before = bc.serialize(await asyncio.wait_for(
            bacnet_app.read_property(addr, body.objid, body.prop), timeout=5
        ))
    except COMM_ERRORS:
        pass

    # What was owed on this slot rests while this is done, and is not to go off in the middle of it. It stays in the file: it is superseded
    # by a write or a release that got through, and by nothing else.
    key = _frist_nokkel(body.address, body.objid, body.priority, body.instans)
    venter = _load_pending()
    gamle = {k: venter[k] for k in {key, _frist_nokkel(body.address, body.objid, body.priority, None)} if k in venter}
    for k in gamle:
        oppgave = _release_tasks.pop(k, None)
        if oppgave and not oppgave.done():
            oppgave.cancel()

    ny = None
    if (
        not body.release
        and body.priority is not None
        and not body.varig
        and body.auto_release_min
        and body.auto_release_min > 0
    ):
        # Persisted before the write is sent: if the process dies a second later
        # the release is still owed, and start-up will pick it up.
        ny = {"address": body.address, "objid": body.objid, "prop": body.prop,
              "priority": body.priority, "due_ts": time.time() + float(body.auto_release_min) * 60.0, "instans": body.instans}
        _pending_add(key, ny)

    try:
        result = await bc.write_value(
            bacnet_app, addr, body.objid, value,
            prop=body.prop, priority=body.priority,
        )
        if result.get("uvisst"):
            landet = await _landet(bacnet_app, addr, body, value)
            if landet:
                result = {"status": "done", "lest": True}
            elif landet is False:
                result = {"status": "error", "error": t("Enheten svarte ikke, og punktet står som før. Prøv igjen.", "The device did not answer, and the point is as it was. Try again.")}
            else:
                _uvisst(result, ("verdien", "the value"))
    except BaseException:            # stopped in the middle: what is owed is still owed
        for k, e in {**gamle, **({key: ny} if ny else {})}.items():
            _start_frist(k, e)
        raise
    _cov_glem(body.address, body.objid)

    scheduled = None
    if result.get("status") == "done" or (result.get("uvisst") and ny):
        for k in gamle:
            if k != key or not ny:
                _pending_remove(k)
        if ny:
            ny["due_ts"] = time.time() + float(body.auto_release_min) * 60.0
            _pending_add(key, ny)
            if result.get("status") == "done" and body.prop == "present-value":
                # As the device has it, rounded and all. If something else stands there when the time is up, somebody else has put it there.
                try:
                    if (staar := await _i_plassen(bacnet_app, addr, body.objid, body.priority)) is not None:
                        ny["staar"] = staar
                        _pending_add(key, ny)
                except BaseException:
                    _start_frist(key, ny)
                    raise
            _start_frist(key, ny)
            scheduled = body.auto_release_min
    else:                            # it is as it was, and so is what was owed
        if ny and key not in gamle:
            _pending_remove(key)
        for k, e in gamle.items():
            _pending_add(k, e)
            _start_frist(k, e)

    log_write({
        "address": body.address, "objid": body.objid, "prop": body.prop,
        "priority": body.priority, "sim": _sim_adresse(body.address), "instans": body.instans,
        "action": "release" if body.release else "write",
        "before": before, "value": value,
        "auto_release_min": scheduled, **({"varig": True} if body.varig and not body.release else {}),
        "status": result.get("status"), "error": result.get("error"), **({"uvisst": True} if result.get("uvisst") else {}),
    })

    result["before"] = before
    result["auto_release_min"] = scheduled
    return result


# ---------------------------------------------------------------- projects
# A site is saved as one JSON file so a visit can be reopened later and
# compared against how the plant looked last time.
# ---------------------------------------------------------------- notes
# Notes on a controller outlive the session they were written in, which is the
# whole point: you find something at ten and write the report at four. Kept on
# the server rather than in the browser so they survive a cleared cache and a
# new laptop, and so a colleague opening the same instance sees them.
#
# Rewritten whole on each save via a temp file and an atomic replace - notes
# are edited rather than appended, so a half-written file would lose the lot.
# ---------------------------------------------------------------- sites
# What was scanned, where, and what answered.
#
# Coming back to a building a month later, the question is always the same:
# what was the range here, and what did I find. That answer lived in the
# technician's head or in a text file, and the tool started every visit blank.
# It is kept on disk rather than in the browser so it survives a cleared cache
# and follows the shared server if the tool is run from one.
SITES_FILE = DATA_DIR / "sites.json"
SITES: Dict[str, Any] = {}
SITES_MAX = 200


def _er_omraade(spec: str) -> bool:
    try:
        parse_target(spec)
        return True
    except ValueError:
        return False


def _skrivefeil(ranges: List[str], site: Dict[str, Any]) -> bool:
    """A place nobody has been: nothing answered there, nobody has named it, and what it is called is not an address. It came of
    a typing error in the scan field."""
    return not site.get("enheter") and not site.get("navn") and not any(_er_omraade(r) for r in ranges)


def _load_sites() -> None:
    try:                                     # damaged: put aside, not written over by the next one saved
        data = nm.les_hel(SITES_FILE, {})
    except OSError as e:
        print(f"ADVARSEL: kunne ikke lese anleggsminnet: {e}")
        _ULEST.add("sites")
        return
    _ULEST.discard("sites")
    SITES.update({k: s for k, s in data.items() if k not in SITES and isinstance(s, dict) and not _skrivefeil(s.get("ranges") or k.split(" "), s)})


# Files that were busy when NABE started. They are read again before anything is saved in their place.
_ULEST: set = set()


def _save_sites() -> bool:
    if "sites" in _ULEST:
        _load_sites()
    if "sites" in _ULEST:
        return False
    try:
        nm.skriv_hel(SITES_FILE, json.dumps(SITES, ensure_ascii=False, indent=1))
        return True
    except OSError as e:
        print(f"ADVARSEL: kunne ikke lagre anleggsminnet: {e}")
        return False


# Hvilke systemer (NS 3451: 310 til 380) en enhet har punkter i, lest av punktnavnene. Det kommer fra det som er lest av enheten,
# så en enhet NABE aldri har åpnet har ingen. Lagres for seg slik at mobilen kan vise dem uten å lese punktene selv.
SYSTEMER_FIL = DATA_DIR / "systemer.json"
SYSTEMER: Dict[str, List[str]] = {}
SYSTEMER_MAKS = 4000
_SYSTEM_RE = re.compile(r"(?:^|[^0-9])(3[1-8]0)[._-][0-9]{3}(?![0-9])|(?:^|[^0-9A-Za-z])[Ss]?(3[1-8]0)[0-9]{2,3}(?![0-9])|(?:^|[^0-9])[0-9]{6}[._](3[1-8])[0-9]{2}[._][0-9]{3}[._]")


def _systemer_av(punkter: List[Dict[str, Any]]) -> List[str]:
    funnet = set()
    for p in punkter:
        m = _SYSTEM_RE.search(str(p.get("name") or "")) or _SYSTEM_RE.search(str(p.get("description") or ""))
        if m:
            funnet.add(m.group(1) or m.group(2) or m.group(3) + "0")
    return sorted(funnet)


def _systemer_last() -> None:
    try:
        SYSTEMER.update({str(k): [str(x) for x in v][:12] for k, v in nm.les_hel(SYSTEMER_FIL, {}).items() if isinstance(v, list)})
    except OSError:
        pass


def _systemer_husk(adresse: str, instans: Any, punkter: List[Dict[str, Any]]) -> None:
    ny = _systemer_av(punkter)
    nokkel = f"{adresse}#{instans}"
    if SYSTEMER.get(nokkel, None) == ny or (not ny and nokkel not in SYSTEMER):
        return
    SYSTEMER[nokkel] = ny
    while len(SYSTEMER) > SYSTEMER_MAKS:
        SYSTEMER.pop(next(iter(SYSTEMER)))
    try:
        nm.skriv_hel(SYSTEMER_FIL, json.dumps(SYSTEMER, ensure_ascii=False))
    except OSError:
        pass


class SiteBody(BaseModel):
    ranges: List[str]
    devices: List[Dict[str, Any]] = []
    local_address: Optional[str] = None
    name: Optional[str] = None
    # A building reached through its BBMD has to be scanned that way again;
    # swept as an address it is one controller instead of the whole site.
    mode: Optional[str] = None
    # The tag generator's settings belong to the building, not to the PC: it is
    # the same prefix and cluster every time you come back to it.
    tagging: Optional[Dict[str, Any]] = None


def _site_key(ranges: List[str]) -> str:
    return " ".join(sorted(r.strip() for r in ranges if r.strip()))


@app.get("/api/sites")
async def sites_list():
    ut = {}
    for k, s in SITES.items():
        s2 = dict(s)
        s2["enheter"] = [dict(d, systemer=SYSTEMER.get(f"{d.get('address')}#{d.get('device_instance')}") or [])
                         for d in (s.get("enheter") or [])]
        ut[k] = s2
    return {"status": "done", "sites": ut}


@app.post("/api/sites")
async def sites_record(body: SiteBody):
    """Remember a scan: which ranges, what answered, and when."""
    key = _site_key(body.ranges)
    if not key:
        return {"status": "error", "error": t("Ingen områder oppgitt", "No ranges given")}
    if all(r.strip().startswith("127.") for r in body.ranges if r.strip()):
        return {"status": "skip"}       # the simulator is not a plant to come back to
    if body.devices and all(_sim_adresse(d.get("address")) for d in body.devices):
        return {"status": "skip"}

    if key not in SITES and _skrivefeil(body.ranges, {"enheter": body.devices, "navn": body.name}):
        return {"status": "skip"}

    naa = time.time()
    site = SITES.get(key) or {"forste": naa, "ganger": 0, "navn": ""}
    site["ranges"] = [r.strip() for r in body.ranges if r.strip()]
    # A scan that heard nothing at a site that has answered before says the
    # VPN was down or another program held the port - not that the building
    # is empty. The controllers stay remembered, and it does not count as a
    # visit. Measured: one such scan behind a port conflict wiped the six
    # controllers of a real site, and the search on start would repeat it
    # every time the tunnel was down.
    tom_igjen = not body.devices and bool(site.get("enheter"))
    if not tom_igjen:
        site["sist"] = naa
        site["ganger"] = int(site.get("ganger", 0)) + 1
    if body.local_address:
        site["lokal"] = body.local_address
    if body.name is not None:
        site["navn"] = body.name
    if body.mode:
        site["modus"] = body.mode
    if body.tagging is not None:
        site["tagging"] = body.tagging

    # Only the fields that identify a controller - a whole point list belongs
    # in a project, not in a list you skim to remember where you were.
    if not tom_igjen:
        site["enheter"] = [
            {k: d.get(k) for k in ("address", "device_instance", "object_name", "vendor")}
            for d in (body.devices or [])[:400]
        ]
    SITES[key] = site

    if len(SITES) > SITES_MAX:
        eldst = sorted(SITES.items(), key=lambda kv: kv[1].get("sist", 0))
        for k, _ in eldst[:len(SITES) - SITES_MAX]:
            SITES.pop(k, None)

    _save_sites()
    return {"status": "done", "key": key, "site": site}


class SiteNameBody(BaseModel):
    key: str
    name: str


class TaggingBody(BaseModel):
    key: str
    tagging: Dict[str, Any]


@app.post("/api/sites/tagging")
async def sites_tagging(body: TaggingBody):
    """Store the tag generator's settings against a site."""
    site = SITES.get(body.key)
    if not site:
        # A site you have not scanned in this session is still a site you may
        # want to prepare settings for.
        site = {"forste": time.time(), "sist": time.time(), "ganger": 0,
                "navn": "", "ranges": body.key.split(), "enheter": []}
        SITES[body.key] = site
    site["tagging"] = body.tagging
    if not _save_sites():
        return {"status": "error", "error": t("Fikk ikke lagret. Prøv igjen.", "Could not save. Try again.")}
    return {"status": "done", "site": site}


@app.post("/api/sites/name")
async def sites_name(body: SiteNameBody):
    site = SITES.get(body.key)
    if not site:
        return {"status": "error", "error": t("Ukjent anlegg", "Unknown site")}
    site["navn"] = body.name.strip()[:80]
    if not _save_sites():
        return {"status": "error", "error": t("Fikk ikke lagret. Prøv igjen.", "Could not save. Try again.")}
    return {"status": "done", "site": site}


class SiteStatusBody(BaseModel):
    key: str
    status: Dict[str, Any]


@app.post("/api/sites/status")
async def sites_status(body: SiteStatusBody):
    """What was open at the plant when the suggestions were last counted, for the start page. A few numbers and
    three titles: the suggestions themselves are built again from the plant at the next visit."""
    site = SITES.get(body.key)
    if not site:
        return {"status": "skip"}
    s = body.status or {}
    def tall(x):
        try:
            return max(0, min(100000, int(x)))
        except (TypeError, ValueError):
            return 0
    topp = [{"id": str(x.get("id", ""))[:40], "tittel": str(x.get("tittel", ""))[:120], "prio": tall(x.get("prio"))}
            for x in (s.get("topp") or [])[:3] if isinstance(x, dict)]
    naa = time.time()
    siden = s.get("siden") if isinstance(s.get("siden"), dict) else None
    site["status"] = {"t": naa, "p1": tall(s.get("p1")), "p2": tall(s.get("p2")), "p3": tall(s.get("p3")),
                      "nye": tall(s.get("nye")), "utfort": tall(s.get("utfort")), "laert": tall(s.get("laert")),
                      "lest": tall(s.get("lest")), "totalt": tall(s.get("totalt")), "topp": topp}
    if siden:
        site["status"]["siden"] = {"n": tall(siden.get("n")), "verst": tall(siden.get("verst"))}
    # A short history, so the start page can say whether it is getting better: counts made within six hours of each
    # other are one stretch of work and replace each other
    hist = [h for h in site.get("hist", []) if isinstance(h, dict)]
    ny = {"t": naa, "a": site["status"]["p1"] + site["status"]["p2"] + site["status"]["p3"], "p1": site["status"]["p1"]}
    if hist and naa - float(hist[-1].get("t", 0)) < 6 * 3600:
        hist[-1] = ny
    else:
        hist.append(ny)
    site["hist"] = hist[-12:]
    _save_sites()
    return {"status": "done", "site": site}


class SiteKeyBody(BaseModel):
    key: str


@app.post("/api/sites/delete")
async def sites_delete(body: SiteKeyBody):
    if (bort := SITES.pop(body.key, None)) is None:
        return {"status": "error", "error": t("Ukjent anlegg", "Unknown site")}
    if not _save_sites():
        SITES[body.key] = bort                 # still in the file, so it would have been back at the next start
        return {"status": "error", "error": t("Fikk ikke lagret. Prøv igjen.", "Could not save. Try again.")}
    return {"status": "done"}


# The local AI, for those who choose it. Nothing of it ships with NABE: the engine
# (a Python package, so no program of its own for the PC's security to judge)
# and the model are fetched into the data folder. It only ever words an answer
# from the sources it is handed; without a source it is not asked at all.
# Measured: a 4B model contradicted its source, this 8B one held to it, and
# neither can be trusted without one.
KI_DIR = DATA_DIR / "ki"
KI_VALG = DATA_DIR / "ki.json"
KI_MOTOR = "llama-cpp-python==0.3.36"
KI_INDEKS = "https://abetlen.github.io/llama-cpp-python/whl/cpu"
KI_MODELL = "qwen3-8b-q4.gguf"
KI_URL = "https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf"
KI_STOR = 5027783488
KI_SHA = "d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785"
KI_TREG = 3.0        # tokens a second; below this it is more wait than help
KI: Dict[str, Any] = {"tilstand": "av", "steg": "", "fremdrift": 0.0, "tok_s": 0.0, "feil": ""}
KI_PROSESS: Dict[str, Any] = {"p": None, "sist": 0.0}
KI_LAS = threading.Lock()


def _ki_lagre() -> None:
    KI_VALG.write_text(json.dumps({"valgt": KI["tilstand"] != "av", "tok_s": KI["tok_s"]}), encoding="utf-8")


def _ki_lest() -> Dict[str, Any]:
    try:
        return json.loads(KI_VALG.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _ki_python() -> str:
    p = Path(sys.executable)
    return str(p.with_name("python.exe")) if p.name.lower() == "pythonw.exe" else str(p)


def _ki_uten_vindu() -> Dict[str, Any]:
    return {"creationflags": 0x08000000 | 0x00004000} if os.name == "nt" else {}   # no window, below normal


def _ki_stopp() -> None:
    p = KI_PROSESS["p"]
    KI_PROSESS["p"] = None
    if p:
        try:
            p.stdin.close()
            p.wait(timeout=3)
        except (OSError, subprocess.TimeoutExpired):
            p.kill()


def _ki_spor(melding: Dict[str, Any], tidsfrist: float = 180) -> Dict[str, Any]:
    """Ask the worker, starting it if it sleeps. One question at a time."""
    with KI_LAS:
        p = KI_PROSESS["p"]
        if p is None or p.poll() is not None:
            p = subprocess.Popen([_ki_python(), "-s", str(Path(__file__).parent / "nabe_ki_arbeider.py"), str(KI_DIR), str(KI_DIR / KI_MODELL)],
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8",
                                 **_ki_uten_vindu())
            KI_PROSESS["p"] = p
            if not json.loads(p.stdout.readline() or "{}").get("klar"):
                _ki_stopp()
                return {"feil": "start"}
        vakt = threading.Timer(tidsfrist, p.kill)
        vakt.start()
        try:
            p.stdin.write(json.dumps(melding, ensure_ascii=False) + "\n")
            p.stdin.flush()
            svar = p.stdout.readline()
        except OSError:
            svar = ""
        vakt.cancel()
        KI_PROSESS["sist"] = time.time()
        return json.loads(svar) if svar else {"feil": "stopp"}


def _ki_sover() -> None:
    """Gives the memory back after ten quiet minutes."""
    while True:
        time.sleep(60)
        if KI_PROSESS["p"] and time.time() - KI_PROSESS["sist"] > 600 and not KI_LAS.locked():
            with KI_LAS:
                _ki_stopp()


def _ki_installer() -> None:
    try:
        KI_DIR.mkdir(parents=True, exist_ok=True)
        KI.update(tilstand="laster", feil="", fremdrift=0.0, steg="motor")
        if not (KI_DIR / "pakker" / "llama_cpp").is_dir():
            subprocess.run([_ki_python(), "-m", "pip", "install", "--quiet", "--disable-pip-version-check", "--target", str(KI_DIR / "pakker"),
                            "--only-binary=:all:", "--extra-index-url", KI_INDEKS, KI_MOTOR], check=True, capture_output=True, timeout=900,
                           **_ki_uten_vindu())
        fil = KI_DIR / KI_MODELL
        if not fil.exists():
            KI["steg"] = "modell"
            del_ = fil.with_suffix(".del")
            har = del_.stat().st_size if del_.exists() else 0
            req = urllib.request.Request(KI_URL, headers={"Range": f"bytes={har}-"} if har else {})
            with urllib.request.urlopen(req, timeout=60) as r, open(del_, "ab" if har and r.status == 206 else "wb") as f:
                if r.status != 206:
                    har = 0
                while True:
                    biter = r.read(1 << 20)
                    if not biter:
                        break
                    f.write(biter)
                    har += len(biter)
                    KI["fremdrift"] = har / KI_STOR
            KI["steg"] = "sjekk"
            h = hashlib.sha256()
            with open(del_, "rb") as f:
                for biter in iter(lambda: f.read(1 << 22), b""):
                    h.update(biter)
            if h.hexdigest() != KI_SHA:
                del_.unlink()
                raise ValueError("sjekksum")
            os.replace(del_, fil)
        KI["steg"] = "test"
        # Twice: the first run pays for loading and reads the prompt, and on a fast
        # PC measured 2.9 tokens a second where the true figure was 8.
        for _ in range(2):
            r = _ki_spor({"sporsmal": "Forklar BBMD i tre setninger.", "kilder": ["BBMD sender BACnet-kringkasting videre mellom IP-nett."], "maks": 64})
        if "feil" in r:
            raise RuntimeError(r["feil"])
        KI.update(tok_s=r["tok_s"], tilstand="klar" if r["tok_s"] >= KI_TREG else "treg", steg="")
    except Exception as e:
        print(f"ADVARSEL: lokal KI: {e}")
        KI.update(tilstand="feil", feil=str(e)[:200], steg="")
    _ki_lagre()


def ki_start() -> None:
    """On start: pick up where the installer's choice or last run left it."""
    valg = _ki_lest()
    threading.Thread(target=_ki_sover, daemon=True).start()
    if not valg.get("valgt"):
        return
    if (KI_DIR / KI_MODELL).exists() and (KI_DIR / "pakker" / "llama_cpp").is_dir() and valg.get("tok_s"):
        KI.update(tok_s=valg["tok_s"], tilstand="klar" if valg["tok_s"] >= KI_TREG else "treg")
    else:
        threading.Thread(target=_ki_installer, daemon=True).start()


class KiBody(BaseModel):
    sporsmal: str
    kilder: List[str] = []


@app.get("/api/ki")
async def ki_status():
    return dict(KI, stor=KI_STOR, mini=MINI)


@app.post("/api/ki/installer")
async def ki_installer_start():
    if MINI:
        return {"status": "error", "error": t("NABE Mini har ikke lokal KI.", "NABE Mini has no local AI.")}
    if KI["tilstand"] != "laster":
        threading.Thread(target=_ki_installer, daemon=True).start()
    return {"status": "done"}


@app.post("/api/ki/fjern")
async def ki_fjern():
    with KI_LAS:
        _ki_stopp()
    shutil.rmtree(KI_DIR, ignore_errors=True)
    KI.update(tilstand="av", steg="", fremdrift=0.0, tok_s=0.0, feil="")
    _ki_lagre()
    return {"status": "done"}


@app.post("/api/ki/svar")
async def ki_svar(body: KiBody):
    if not body.kilder:
        return {"status": "error", "error": t("Ingen kilde, ingen KI", "No source, no AI")}
    if KI["tilstand"] != "klar":
        return {"status": "error", "error": t("Lokal KI er ikke klar", "The local AI is not ready")}
    r = await asyncio.to_thread(_ki_spor, {"sporsmal": body.sporsmal[:400], "kilder": body.kilder[:3], "sprak": SPRAAK_VAR.get()})
    if "feil" in r:
        return {"status": "error", "error": t("Lokal KI svarte ikke", "The local AI did not answer")}
    return {"status": "done", "tekst": r["tekst"]}


if not MINI:
    ki_start()


# What is read when nobody is looking: the watch over pinned points and the recording. They take every kind of device. A gateway or a
# converter can use its time, so each device is read by itself and waited for only so long; what comes after that is there the next time.
MU_BAK_SEK = 900.0           # many meters run on a battery: a quarter of an hour between, when it is only the watch that asks
_BUSS: Dict[Tuple[str, str], Dict[str, Any]] = {}


async def _buss_verdier(adresse: str, objids: List[str], vent: float, hvem: str, trenger: bool = True) -> Optional[Dict[str, Any]]:
    """The values of points on a Modbus, KNX or M-Bus device. Empty when it did not answer, None when it was not asked.

    A KNX tunnel is opened only when somebody needs the value (`trenger`: a limit is set, or a recording runs). A gateway has few of them
    and ETS may want one, so a point that is only pinned is read as long as the tunnel is open for something else."""
    st = _BUSS.setdefault((hvem, adresse), {"jobb": None, "v": {}, "bom": 0, "sist": 0.0})
    vil = set(objids)
    # One that has not answered is left alone for a minute at a time: it may be switched off, or this PC is somewhere else now. A meter
    # that does not answer holds the whole bus up while it is waited for, so there once is enough.
    if st["bom"] >= (1 if adresse.startswith("mu:") else 3) and time.time() - st["sist"] < 60:
        return {}
    if adresse.startswith("kx:"):
        parsed = nkx.parse_address(adresse)
        tun = _KNX_ROR.get("%s:%d" % parsed) if parsed else None
        if not trenger and not (tun is not None and tun.connected):
            return None

    async def les() -> None:
        if adresse.startswith("mu:"):
            h = _MU_LEST.get(adresse)
            if hvem in ("vakt", "folg") and h and time.time() - h["t"] < MU_BAK_SEK:
                v = {p["objid"]: p["value"] for p in nmu.punkter(h["telegram"])}
            else:
                v = (await _mbus_poll({adresse: objids}))[0].get(adresse) or {}
        elif adresse.startswith("kx:"):
            brukt = tun.last_used if tun is not None else None
            v = (await _knx_poll({adresse: objids})).get(adresse) or {}
            if not trenger and brukt is not None:
                tun.last_used = brukt                               # looking in does not count as using it
        else:
            v = (await _modbus_poll({adresse: objids})).get(adresse) or {}
        st["v"] = {o: x for o, x in v.items() if o in vil}
        st["bom"] = 0 if st["v"] else st["bom"] + 1

    if st["jobb"] is None or st["jobb"].done():
        st["sist"] = time.time()
        st["jobb"] = asyncio.create_task(les())
    jobb = st["jobb"]
    await asyncio.wait({jobb}, timeout=vent)
    if not jobb.done():
        return {}
    if jobb.cancelled() or jobb.exception() is not None:
        return {}
    return dict(st["v"])


# A recording: the chosen points read on an interval, one CSV row each time,
# written as it goes so a closed window or a power cut loses nothing. Only ever
# reads. Semicolons and a decimal comma, which is what Excel wants here.
OPPTAK_DIR = DATA_DIR / "opptak"
OPPTAK: Dict[str, Any] = {"task": None, "fil": "", "punkter": [], "start": 0.0, "slutt": None,
                          "intervall": 30, "rader": 0, "bom": 0, "tomme": 0, "ko": []}


class OpptakBody(BaseModel):
    punkter: List[Dict[str, str]]
    intervall: int = 30
    timer: Optional[float] = None


def _opptak_hode(punkter: List[Tuple[str, str, str]]) -> List[str]:
    """The columns of a recording: the name and the unit, and the device where two of them would have been called the same. A mark like -RT401 is a
    sum to Excel and was shown as 0, so it is written the way Excel takes for text."""
    navn = [re.sub(r"[;\r\n]", ",", n).replace('"', "'") + (f" ({e})" if e else "") for n, e, _ in punkter]
    navn = [f"{n} [{p[2]}]" if navn.count(n) > 1 else n for n, p in zip(navn, punkter)]
    return [f'="{n}"' if re.match(r"[=+@-]", n) and len(n) < 250 else n for n in navn]


def _opptak_navn(linje: str) -> List[str]:
    """The names back again, each of them once: a column that shares its name with another would have taken its place."""
    ut: List[str] = []
    for n in linje.split(";")[1:]:
        n = re.sub(r'^="(.*)"$', r"\1", n)
        ut.append(n if n not in ut else next(f"{n} ({i})" for i in range(2, 1000) if f"{n} ({i})" not in ut))
    return ut


def _opptak_celle(v: Any) -> str:
    if v is None or (isinstance(v, float) and not math.isfinite(v)):
        return ""
    if isinstance(v, float):
        return f"{v if abs(v) >= 1 else float(f'{v:.5g}'):.{3 if abs(v) >= 1 else 9}f}".rstrip("0").rstrip(".").replace(".", ",")
    return str(v).replace(";", ",")


async def _opptak_les() -> None:
    bacnet_app = _require_app()
    grupper: Dict[str, List[str]] = {}
    for p in OPPTAK["punkter"]:
        grupper.setdefault(p["address"], []).append(p["objid"])
    verdier: Dict[str, Dict[str, Any]] = {}

    async def paa_buss(ip: str, objids: List[str]) -> None:
        verdier[ip] = await _buss_verdier(ip, objids, max(3.0, min(10.0, OPPTAK["intervall"])), "opptak") or {}

    async def les(a, ip: str) -> Dict[str, Any]:
        return {} if await _er_annen(ip, OPPTAK["hvem"].get(ip)) else await bc.poll_values(a, device_address(ip), grupper[ip])

    async def paa_bacnet() -> None:
        kort = {ip: await _app_for(ip) for ip in grupper if not ip.startswith(IKKE_BACNET)} if bacnet_app else {}
        # A row waits for the slow ones no longer than until the next one is due, and not at all for one that has been switched off
        verdier.update(await _live_svar({ip: (("opptak", ip, tuple(grupper[ip])), functools.partial(les, a, ip))
                                         for ip, a in kort.items() if a is not None}, min(12.0, max(LIVE_VENT, float(OPPTAK["intervall"])))))

    await asyncio.gather(paa_bacnet(), *[paa_buss(ip, o) for ip, o in grupper.items() if ip.startswith(IKKE_BACNET)])
    celler = [_opptak_celle(verdier.get(p["address"], {}).get(p["objid"])) for p in OPPTAK["punkter"]]
    OPPTAK["bom"] += sum(1 for c in celler if c == "")
    OPPTAK["tomme"] = 0 if any(celler) else OPPTAK["tomme"] + 1           # rows in a row where nothing answered
    OPPTAK["ko"].append(";".join([time.strftime("%Y-%m-%d %H:%M:%S")] + celler) + "\r\n")
    OPPTAK["rader"] += 1
    _opptak_skriv()


def _opptak_skriv(siste: bool = False) -> None:
    """The rows out to the file. Excel lets nobody else write to a file it has open, and a look at the file used to end the recording
    without a word. The rows wait here instead and go in when it is closed; at the end, in a file of their own if it never was."""
    if not OPPTAK["ko"]:
        return
    fil = Path(OPPTAK["fil"])
    for til in ([fil, fil.with_name(fil.stem + "-resten.csv")] if siste else [fil]):
        try:
            with open(til, "a", encoding="utf-8", newline="") as f:
                f.write("".join(OPPTAK["ko"]))
            OPPTAK["ko"].clear()
            return
        except OSError:
            continue


async def _opptak_lokke() -> None:
    try:
        while OPPTAK["slutt"] is None or time.time() < OPPTAK["slutt"]:
            t0 = time.time()
            try:
                await _opptak_les()
            except Exception:                    # one bad round is one row less, not the end of the night's recording
                _feil("_opptak_les")
                OPPTAK["bom"] += len(OPPTAK["punkter"])
            await asyncio.sleep(max(.2, OPPTAK["intervall"] - (time.time() - t0)))
    finally:
        _opptak_skriv(siste=True)
        OPPTAK["task"] = None


@app.post("/api/opptak/start")
async def opptak_start(body: OpptakBody):
    if OPPTAK["task"]:
        return {"status": "error", "error": t("Et opptak går allerede", "A recording is already running")}
    body.punkter = [p for p in body.punkter if p.get("address") and p.get("objid")]
    if not body.punkter or len(body.punkter) > 500:
        return {"status": "error", "error": t("Velg mellom 1 og 500 punkter", "Choose between 1 and 500 points")}
    if _require_app() is None and not all(p["address"].startswith(IKKE_BACNET) for p in body.punkter):
        return {"status": "error", "error": t("NABE er ikke koblet til noe nettverk.", "NABE is not connected to a network.")}
    OPPTAK_DIR.mkdir(parents=True, exist_ok=True)
    fil = OPPTAK_DIR / f"opptak-{time.strftime('%Y%m%d-%H%M%S')}.csv"
    navn = _opptak_hode([(p.get("navn") or p["objid"], p.get("enhet") or "", p["address"]) for p in body.punkter])
    try:
        fil.write_text("\ufeff" + ";".join([t("Tid", "Time")] + navn) + "\r\n", encoding="utf-8", newline="")
    except OSError as e:
        return {"status": "error", "error": t("Fikk ikke laget fila til opptaket: ", "Could not make the file for the recording: ") + str(e)[:120]}
    OPPTAK.update(fil=str(fil), punkter=body.punkter, hvem={a: e.instans for a, e in FOLG.enheter.items()}, start=time.time(), rader=0, bom=0, tomme=0, ko=[],
                  intervall=max(1, min(3600, body.intervall)),
                  slutt=time.time() + min(body.timer, 168) * 3600 if body.timer else None)
    OPPTAK["task"] = asyncio.create_task(_opptak_lokke())
    return {"status": "done", "fil": str(fil)}


@app.post("/api/opptak/stopp")
async def opptak_stopp():
    oppgave = OPPTAK["task"]
    if oppgave:
        oppgave.cancel()
    return {"status": "done", "fil": OPPTAK["fil"], "rader": OPPTAK["rader"]}


@app.get("/api/opptak")
async def opptak_status():
    return {"aktiv": bool(OPPTAK["task"]), "fil": OPPTAK["fil"], "punkter": len(OPPTAK["punkter"]), "rader": OPPTAK["rader"],
            "bom": OPPTAK["bom"], "tomme": OPPTAK["tomme"], "venter": len(OPPTAK["ko"]), "intervall": OPPTAK["intervall"], "varighet": int(time.time() - OPPTAK["start"]) if OPPTAK["start"] else 0}


# ------------------------------------------------------------- oscillation
# Hunting: a loop that swings up and down on its own, a valve working back and
# forth against a temperature that never settles. It reads what a recording
# already holds, so it also works on an old file. A swing needs at least three
# turns to count, and a size above what the sensor shows on its own.
_PEND_RE = re.compile(r"(?:^|[^A-Za-z0-9])(RT|SB)(\d{2,4})(?!\d)", re.I)
_PEND_SYS = re.compile(r"(?:^|\D)(\d{3})[._\-](\d{3})(?!\d)")


def _pend_nokkel(navn: str):
    """(RT or SB, system, loop number) from a name like 360.003-RT401."""
    m = _PEND_RE.search(navn)
    if not m:
        return None
    s = _PEND_SYS.search(navn)
    return m.group(1).upper(), (f"{s.group(1)}.{s.group(2)}" if s else ""), m.group(2)


def _pend_detrend(x: List[float]) -> List[float]:
    n = len(x)
    mx, my = (n - 1) / 2, sum(x) / n
    sxx = sum((i - mx) ** 2 for i in range(n)) or 1.0
    b = sum((i - mx) * (x[i] - my) for i in range(n)) / sxx
    return [x[i] - my - b * (i - mx) for i in range(n)]


def _pend_serie(x: List[float], dt: float, enhet: str = "") -> Dict[str, Any]:
    ut: Dict[str, Any] = {"score": 0, "periode_s": None, "amplitude": 0.0, "sykluser": 0.0, "dom": "nei"}
    x = x[-2000:]
    n = len(x)
    if n < 16 or dt <= 0:
        return ut
    d = _pend_detrend(x)
    srt = sorted(d)
    amp = (srt[int(0.95 * (n - 1))] - srt[int(0.05 * (n - 1))]) / 2
    ut["amplitude"] = round(amp, 3)
    var = sum(v * v for v in d)
    if var <= 1e-12:
        return ut
    maks = n // 2
    r = [1.0] + [(sum(d[i] * d[i + k] for i in range(n - k)) / var) * n / (n - k) for k in range(1, maks + 1)]
    k0 = next((k for k in range(1, maks + 1) if r[k] <= 0), None)
    if k0 is None:
        return ut
    topp = next((k for k in range(k0 + 1, maks) if r[k] > r[k - 1] and r[k] >= r[k + 1]), None)
    if topp is None:
        return ut
    periode = topp * dt
    # Turns counted on the signal itself, with a margin so noise does not count.
    h, opp, under = 0.1 * amp, [], d[0] < 0
    for i, v in enumerate(d):
        if under and v > h:
            opp.append(i)
            under = False
        elif not under and v < -h:
            under = True
    perioder = [(b - a) * dt for a, b in zip(opp, opp[1:])]
    if len(opp) < 3 or not perioder:
        return ut
    snitt = sum(perioder) / len(perioder)
    std = math.sqrt(sum((p - snitt) ** 2 for p in perioder) / len(perioder))
    jevn = max(0.0, 1 - std / snitt)
    u = enhet.lower()
    amin = 0.2 if ("°c" in u or "celsius" in u) else 3.0 if ("%" in u or "percent" in u) else max(0.01, 0.03 * abs(sum(x) / n))
    sykluser = n * dt / periode
    score = round(100 * max(0.0, min(1.0, r[topp])) * jevn * min(1.0, amp / amin))
    if sykluser < 3:
        score = min(score, 34)
    ut.update(score=score, periode_s=round(snitt, 1), sykluser=round(sykluser, 1),
              dom="pendler" if score >= 60 else "mulig" if score >= 35 else "nei")
    return ut


def _pend_lag(a: List[float], b: List[float], dt: float, periode: float) -> float:
    """How long after `a` moves `b` follows, in seconds (negative: it leads)."""
    a, b = _pend_detrend(a[-2000:]), _pend_detrend(b[-2000:])
    n = min(len(a), len(b))
    a, b = a[-n:], b[-n:]
    L = max(1, int(periode / dt / 2))
    beste = max(range(-L, L + 1), key=lambda g: sum(a[i] * b[i + g] for i in range(max(0, -g), min(n, n - g))))
    return round(beste * dt, 1)


def _pend_analyser(serier: Dict[str, List[Optional[float]]], dt: float, vurder=None) -> Dict[str, Any]:
    rene: Dict[str, List[float]] = {}
    enhet: Dict[str, str] = {}
    for navn, v in serier.items():
        gyldig = [x for x in v if x is not None]
        if len(gyldig) < 16:
            continue
        sist, fylt = gyldig[0], []
        for x in v:
            sist = x if x is not None else sist
            fylt.append(sist)
        m = re.match(r"^(.*) \(([^)]*)\)$", navn)
        rene[navn], enhet[navn] = fylt, (m.group(2) if m else "")
    res = {navn: (vurder(v, dt, enhet[navn]) if vurder else _pend_serie(v, dt, enhet[navn])) for navn, v in rene.items()}
    par: List[Dict[str, Any]] = []
    rt = {k: n for n in rene for k in [_pend_nokkel(n)] if k and k[0] == "RT"}
    sb = {k: n for n in rene for k in [_pend_nokkel(n)] if k and k[0] == "SB"}
    for (_, sys, nr), mn in rt.items():
        pn = sb.get(("SB", sys, nr))
        if not pn:
            continue
        a, b = res[mn], res[pn]
        ma, pa = a["dom"] != "nei", b["dom"] != "nei"
        if ma and pa:
            lik = abs(a["periode_s"] - b["periode_s"]) <= 0.2 * max(a["periode_s"], b["periode_s"])
            dom = "sloyfe" if lik else "ulik"
        else:
            dom = "forstyrrelse" if ma else "padrag" if pa else "rolig"
        lag = _pend_lag(rene[pn], rene[mn], dt, (a["periode_s"] or b["periode_s"] or dt * 4)) if (ma or pa) else None
        par.append({"maling": mn, "padrag": pn, "dom": dom, "forsinkelse_s": lag})
    rader = [{"navn": n, "enhet": enhet[n], **r} for n, r in res.items()]
    rader.sort(key=lambda r: -r["score"])
    rekke = {"sloyfe": 0, "ulik": 1, "forstyrrelse": 2, "padrag": 3}
    # How slow a swing could be and still be seen: three turns have to fit in what was recorded.
    n = max((len(v) for v in serier.values()), default=0)
    return {"status": "done", "intervall": dt, "serier": rader, "varighet_s": round(n * dt), "for_faa": [navn for navn in serier if navn not in rene],
            "par": sorted(par, key=lambda p: rekke.get(p["dom"], 4))}


def _pend_les_fil(fil: Path):
    linjer = fil.read_text(encoding="utf-8-sig").splitlines()
    hode = _opptak_navn(linjer[0])
    tider: List[float] = []
    kol: List[List[Optional[float]]] = [[] for _ in hode]
    for linje in linjer[1:]:
        c = linje.split(";")
        try:
            tider.append(time.mktime(time.strptime(c[0], "%Y-%m-%d %H:%M:%S")))
        except (ValueError, IndexError):
            continue
        for i in range(len(hode)):
            try:
                tall = float(c[i + 1].replace(",", "."))
                kol[i].append(tall if math.isfinite(tall) else None)       # older recordings can hold nan
            except (ValueError, IndexError):
                kol[i].append(None)
    diff = sorted(b - a for a, b in zip(tider, tider[1:]) if b > a)
    return dict(zip(hode, kol)), (diff[len(diff) // 2] if diff else 0.0)


class PendlingBody(BaseModel):
    fil: Optional[str] = None
    serier: Optional[Dict[str, List[Optional[float]]]] = None
    intervall: Optional[float] = None
    # On/off series with their times, for the cycling count without a file: {navn: {"t": [...], "v": [1, 0, ...]}}
    paa_av: Optional[Dict[str, Dict[str, List[Optional[float]]]]] = None
    trinn: bool = False        # the rows are changes (a trend log), not readings at an even pace
    alle: bool = False         # also the calm ones, with their numbers


def _vedlegg(navn: str) -> str:
    """The name of a file in the answer. A header holds plain letters only: a name with others in it took the whole answer with it."""
    enkel = navn.encode("ascii", "replace").decode("ascii").replace("?", "_").replace('"', "_")
    return f"attachment; filename=\"{enkel}\"; filename*=UTF-8''{urllib.parse.quote(navn)}"


class XlsxBody(BaseModel):
    filnavn: str = "nabe"
    ark: List[Dict[str, Any]]


@app.post("/api/xlsx")
def lag_xlsx(body: XlsxBody):
    """The sheets the page sends, as an Excel file. Nothing is kept here; the file goes straight back."""
    import nabe_xlsx
    if sum(len(a.get("rader") or []) for a in body.ark) > 400_000:
        return JSONResponse({"status": "error", "error": t("For mange rader til én Excel-fil", "Too many rows for one Excel file")}, status_code=413)
    navn = re.sub(r"[^\w.\- ]", "_", body.filnavn or "nabe")[:80] or "nabe"
    return Response(nabe_xlsx.skriv_xlsx(body.ark),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": _vedlegg(navn + ".xlsx")})


# ---------------------------------------------------------------- igangkjøringsprotokoll
# En protokoll fra FastEL (Excel-bok med makroer) lastes opp én gang og ligger i datamappa, så den finnes igjen
# etter omstart. Originalen røres aldri: utfylling gir alltid en ny kopi.
IGANG_DIR = DATA_DIR / "igang"


class IgangFyllBody(BaseModel):
    id: str
    fyllinger: List[Dict[str, Any]]


def _igang_fil(id_: str) -> Tuple[Path, Dict[str, Any]]:
    if not re.fullmatch(r"[0-9a-f]{12}", id_ or ""):
        raise ValueError(t("Ugyldig protokoll-id.", "Invalid protocol id."))
    fil, meta = IGANG_DIR / f"{id_}.bin", IGANG_DIR / f"{id_}.json"
    if not fil.exists():
        raise ValueError(t("Protokollen finnes ikke lenger. Åpne fila på nytt.", "The protocol is gone. Open the file again."))
    try:
        info = json.loads(meta.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        info = {}
    return fil, info


def _igang_svar(data: bytes, id_: str, navn: str) -> Dict[str, Any]:
    import nabe_igang
    r = nabe_igang.les(data)
    for a in r["ark"]:
        a.pop("sti", None)
    return {"status": "done", "id": id_, "navn": navn, **r}


@app.post("/api/igang/les")
async def igang_les(request: Request, navn: str = "protokoll.xlsm"):
    data = await request.body()
    if len(data) > 30_000_000 or data[:2] != b"PK":
        return {"status": "error", "error": t("Det ser ikke ut som en Excel-fil (.xlsm eller .xlsx).", "That does not look like an Excel file (.xlsm or .xlsx).")}
    navn = re.sub(r"[^\w.\- ]", "_", navn)[:120] or "protokoll.xlsm"
    id_ = hashlib.sha1(data).hexdigest()[:12]
    try:
        svar = _igang_svar(data, id_, navn)
    except Exception as e:
        return {"status": "error", "error": t("Fikk ikke lest fila som en Excel-bok: ", "Could not read the file as a workbook: ") + str(e)[:120]}
    if not svar["ark"]:
        return {"status": "error", "error": t("Fant ingen igangkjøringsark i fila (de har kolonnene Kanalnr., Systemnr. og Prog.-funksjon).",
                                              "Found no commissioning sheets in the file (they have the columns Kanalnr., Systemnr. and Prog.-funksjon).")}
    IGANG_DIR.mkdir(parents=True, exist_ok=True)
    try:
        nm.skriv_hel(IGANG_DIR / f"{id_}.bin", data)
        nm.skriv_hel(IGANG_DIR / f"{id_}.json", json.dumps({"navn": navn}, ensure_ascii=False))
    except OSError as e:
        return {"status": "error", "error": t("Fikk ikke tatt vare på protokollen: ", "Could not keep the protocol: ") + str(e)[:120]}
    # Kopier eldre enn to måneder ryddes bort
    for f in IGANG_DIR.glob("*.*"):
        try:
            if time.time() - f.stat().st_mtime > 60 * 86400:
                f.unlink()
        except OSError:
            pass
    return svar


@app.get("/api/igang/hent")
def igang_hent(id: str):
    try:
        fil, info = _igang_fil(id)
        return _igang_svar(fil.read_bytes(), id, info.get("navn") or "protokoll.xlsm")
    except ValueError as e:
        return {"status": "error", "error": str(e)}


@app.post("/api/igang/fyll")
def igang_fyll(body: IgangFyllBody):
    """En kopi av protokollen med feltene fylt inn. Bare tomme celler i navngitte felt skrives."""
    import nabe_igang
    try:
        fil, info = _igang_fil(body.id)
        ut, tall = nabe_igang.fyll(fil.read_bytes(), body.fyllinger[:20000])
    except ValueError as e:
        return JSONResponse({"status": "error", "error": str(e)}, status_code=400)
    navn = info.get("navn") or "protokoll.xlsm"
    stamme, _, ende = navn.rpartition(".")
    ende = ende.lower() if ende.lower() in ("xlsm", "xlsx") else "xlsm"
    nytt = f"{stamme or navn}_NABE_{datetime.date.today().isoformat()}.{ende}"
    return Response(ut, media_type="application/vnd.ms-excel.sheet.macroEnabled.12" if ende == "xlsm"
                    else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": _vedlegg(nytt), "X-Nabe-Fylt": str(tall["fylt"]), "X-Nabe-Hoppet": str(tall["hoppet"]),
                             "X-Nabe-Filnavn": urllib.parse.quote(nytt)})


@app.post("/api/pendling")
async def pendling(body: PendlingBody):
    serier, dt = body.serier, body.intervall or 0.0
    syk: List[Dict[str, Any]] = []
    if body.paa_av is not None:
        for navn, d in body.paa_av.items():
            r = _syk_serie(list(d.get("t") or []), list(d.get("v") or []), body.trinn)
            if r["dom"] in ("mange", "noen") or body.alle:
                syk.append({"navn": navn, **r})
        syk.sort(key=lambda r: -(r["per_time"] or 0))
        if serier is None:
            return {"status": "done", "intervall": dt, "serier": [], "par": [], "sykluser": syk}
    if serier is None:
        fil = Path(body.fil or OPPTAK["fil"] or "")
        try:
            fil = fil.resolve()
            ok = fil.is_file() and fil.is_relative_to(OPPTAK_DIR.resolve())
        except OSError:
            ok = False
        if not ok:
            return {"status": "error", "error": t("Fant ikke opptaket", "Recording not found")}
        serier, dt = await asyncio.to_thread(_pend_les_fil, fil)
        try:
            syk = await asyncio.to_thread(_syk_les_fil, fil)
        except (OSError, ValueError):
            syk = []
    feil = {"status": "error", "error": t("For få rader til å si noe", "Too few rows to say anything")}
    if dt <= 0 or not serier:
        return feil
    res = await asyncio.to_thread(_pend_analyser, serier, dt)
    res["sykluser"] = syk
    res["virkning"] = await asyncio.to_thread(_virkning, serier, dt, VIRKNING_MIN * 60)
    return res if (res["serier"] or syk) else feil


# The counters behind the wardrobe, what NABE and NABO wear, and the tunnel
# record live in the window's localStorage. An update leaves that alone, but
# a new PC or a reset WebView2 profile does not, so the page keeps a copy
# here next to the site memory and takes back whatever is higher.
PROGRESS_FILE = DATA_DIR / "fremgang.json"


@app.get("/api/fremgang")
async def fremgang_les():
    return {"status": "done", "fremgang": nm.les_hel(PROGRESS_FILE, {})}


@app.post("/api/fremgang")
async def fremgang_lagre(body: Dict[str, Any]):
    tekst = json.dumps(body, ensure_ascii=False)
    if len(tekst) > 200_000:
        return {"status": "error", "error": t("For stort", "Too large")}
    try:
        nm.skriv_hel(PROGRESS_FILE, tekst)
    except OSError as e:
        return {"status": "error", "error": str(e)}
    return {"status": "done"}


NOTES_FILE = DATA_DIR / "notes.json"
NOTES: Dict[str, Dict[str, Any]] = {}


def _load_notes() -> None:
    try:
        data = nm.les_hel(NOTES_FILE, {})
    except OSError as e:
        print(f"ADVARSEL: kunne ikke lese notater: {e}")
        _ULEST.add("notater")
        return
    _ULEST.discard("notater")
    for k, v in data.items():
        NOTES.setdefault(k, v)


def _save_notes() -> bool:
    if "notater" in _ULEST:
        _load_notes()
    if "notater" in _ULEST:
        return False
    try:
        nm.skriv_hel(NOTES_FILE, json.dumps(NOTES, ensure_ascii=False, indent=1))
        return True
    except OSError as e:
        print(f"ADVARSEL: kunne ikke lagre notater: {e}")
        return False


# A copy running on a technician's own PC keeps its notes on that PC, which
# would mean two people on the same plant never see each other's. So a local
# copy also talks to the shared instance: it pulls on start-up and pushes on
# every save. Measured from a customer VPN, a shared server on the office
# network answered in 30 ms - split tunnels leave it reachable - but the sync
# is strictly best-effort and never blocks saving locally.
#
# Off unless NABE_NOTES_UPSTREAM is set. Leave it empty on the shared server
# itself so it does not try to sync with itself.
NOTES_UPSTREAM = _env("NOTES_UPSTREAM", "").rstrip("/")
NOTES_SYNC: Dict[str, Any] = {"state": "av", "detail": "", "ts": 0.0, "pending": 0}
# Some public-sector sites close the network completely - no route to
# the office at all. A note written there must not be lost and must not need
# remembering: the key is queued on disk, and the queue is flushed the moment
# the shared server answers again, which is usually when the laptop is back on
# the office network.
NOTES_QUEUE_FILE = DATA_DIR / "notes-queue.json"
NOTES_QUEUE: set = set()
NOTES_FLUSH_SECONDS = 60


def _load_queue() -> None:
    try:
        NOTES_QUEUE.update(str(k) for k in nm.les_hel(NOTES_QUEUE_FILE, []))
        _ULEST.discard("ko")
    except OSError:
        _ULEST.add("ko")


def _save_queue() -> None:
    if "ko" in _ULEST:
        _load_queue()
    if "ko" in _ULEST:
        return
    try:
        nm.skriv_hel(NOTES_QUEUE_FILE, json.dumps(sorted(NOTES_QUEUE)))
    except OSError:
        pass


_load_queue()


def _merge_notes(fremmed: Dict[str, Any]) -> int:
    """Newest wins per device. Notes are short and rarely touched by two
    people at once, so a timestamp comparison is honest enough - and far
    better than one side silently overwriting the other."""
    endret = 0
    for key, note in (fremmed or {}).items():
        if not isinstance(note, dict) or "text" not in note:
            continue
        vaar = NOTES.get(key)
        if not vaar or float(note.get("updated", 0)) > float(vaar.get("updated", 0)):
            NOTES[key] = {"text": note["text"], "updated": float(note.get("updated", 0))}
            endret += 1
    return endret


async def _pull_notes() -> None:
    if not NOTES_UPSTREAM:
        return
    try:
        def hent():
            with urllib.request.urlopen(NOTES_UPSTREAM + "/api/notes", timeout=6) as r:
                return json.loads(r.read().decode("utf-8"))
        data = await asyncio.get_event_loop().run_in_executor(None, hent)
        n = _merge_notes(data.get("notes") or {})
        if n:
            _save_notes()
        NOTES_SYNC.update(state="ok", detail=f"hentet {n} fra fellesserveren", ts=time.time())
    except Exception as e:
        NOTES_SYNC.update(state="frakoblet", detail=str(e)[:120], ts=time.time())


async def _push_note(key: str, note: Optional[Dict[str, Any]]) -> bool:
    if not NOTES_UPSTREAM:
        return True
    try:
        payload = json.dumps({"key": key, "text": note["text"] if note else ""}).encode()
        def send():
            req = urllib.request.Request(
                NOTES_UPSTREAM + "/api/notes", payload,
                {"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=6) as r:
                return r.status
        await asyncio.get_event_loop().run_in_executor(None, send)
        NOTES_QUEUE.discard(key)
        _save_queue()
        NOTES_SYNC.update(state="ok", detail="delt med fellesserveren",
                          ts=time.time(), pending=len(NOTES_QUEUE))
        return True
    except Exception as e:
        # The note is already safe on disk; only the sharing failed. Queue it
        # and stop worrying about it - the flush loop will get it through.
        NOTES_QUEUE.add(key)
        _save_queue()
        NOTES_SYNC.update(state="i ko", detail=str(e)[:120],
                          ts=time.time(), pending=len(NOTES_QUEUE))
        return False


async def _flush_queue() -> int:
    """Push everything waiting. Runs on a timer and on demand."""
    if not NOTES_UPSTREAM or not NOTES_QUEUE:
        return 0
    sendt = 0
    for key in list(NOTES_QUEUE):
        if await _push_note(key, NOTES.get(key)):
            sendt += 1
        else:
            break          # upstream is still down; try again next round
    return sendt


async def _flush_loop() -> None:
    while True:
        await asyncio.sleep(NOTES_FLUSH_SECONDS)
        try:
            if NOTES_QUEUE:
                n = await _flush_queue()
                if n:
                    print(f"Notater: {n} delt med fellesserveren etter ventetid")
        except Exception:
            _feil("_flush_loop")
            pass


_load_notes()


ANLEGGSFIL_FELT = ("navn", "ranges", "enheter", "modus", "tagging")


@app.get("/api/anlegg/fil")
async def anleggsfil_ut(key: str):
    """What NABE remembers about one site, to hand to a colleague. Nothing about this PC (adapter, visits, history)."""
    site = SITES.get(key)
    if not site:
        return {"status": "error", "error": t("Ukjent anlegg", "Unknown site")}
    noekler = {f"{d.get('address')}|{'?' if d.get('device_instance') is None else d.get('device_instance')}" for d in site.get("enheter") or []}
    return {"status": "done", "data": {
        "nabe_anlegg": 1, "key": key,
        "site": {k: site[k] for k in ANLEGGSFIL_FELT if k in site},
        "notater": {k: v for k, v in NOTES.items() if k in noekler},
    }}


class AnleggsfilBody(BaseModel):
    data: Dict[str, Any]


@app.post("/api/anlegg/fil")
async def anleggsfil_inn(body: AnleggsfilBody):
    """Add a colleague's site file to the memory. It only adds: a name or tag setup already here stays, a note is replaced
    only by a newer one."""
    d = body.data or {}
    s = d.get("site")
    if d.get("nabe_anlegg") != 1 or not isinstance(s, dict) or not isinstance(s.get("ranges"), list):
        return {"status": "error", "error": t("Dette er ikke en anleggsfil", "This is not a site file")}
    ranges = [str(r).strip()[:60] for r in s["ranges"][:40] if str(r).strip()]
    key = _site_key(ranges)
    if not key:
        return {"status": "error", "error": t("Fila har ingen områder", "The file has no ranges")}
    site = SITES.get(key) or {"forste": time.time(), "sist": time.time(), "ganger": 0, "navn": "", "ranges": ranges, "enheter": []}
    kjent = {(x.get("address"), x.get("device_instance")) for x in site.get("enheter") or []}
    nye = []
    for x in (s.get("enheter") or [])[:400]:
        if not isinstance(x, dict) or not x.get("address"):
            continue
        e = {k: x.get(k) for k in ("address", "device_instance", "object_name", "vendor")}
        if (e["address"], e["device_instance"]) not in kjent:
            kjent.add((e["address"], e["device_instance"]))
            nye.append(e)
    site["enheter"] = (list(site.get("enheter") or []) + nye)[:400]
    if not site.get("navn"):
        site["navn"] = str(s.get("navn") or "")[:80]
    if s.get("modus") and not site.get("modus"):
        site["modus"] = str(s["modus"])[:20]
    if isinstance(s.get("tagging"), dict) and not site.get("tagging"):
        site["tagging"] = s["tagging"]
    SITES[key] = site
    _save_sites()
    try:
        notater = _merge_notes({str(k)[:80]: v for k, v in (d.get("notater") or {}).items()
                                if isinstance(v, dict) and isinstance(v.get("text"), str) and len(v["text"]) <= 4000})
    except (TypeError, ValueError, AttributeError):
        notater = 0
    if notater:
        _save_notes()
    return {"status": "done", "key": key, "navn": site["navn"] or key, "nye_enheter": len(nye), "notater": notater}


class ViewsBody(BaseModel):
    address: str
    device_instance: int


@app.post("/api/device/views")
async def device_views(body: ViewsBody):
    """The Structured View objects of a device: their names and what each one holds."""
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("Ikke koblet til", "Not connected")}
    addr = device_address(body.address)
    ut = {}
    try:
        alle = await bc.read_object_list(bacnet_app, addr, f"device,{body.device_instance}", krev_svar=True)
    except COMM_ERRORS as e:
        return {"status": "error", "error": svarfeil(e)}
    for objid in [o for o in alle if str(o).startswith("structured-view,")][:150]:
        async def les(prop):
            try:
                return await bc.read_retry(bacnet_app, addr, objid, prop, attempts=2, timeout=5.0)
            except COMM_ERRORS:
                return None
        liste = await les("subordinate-list")
        if liste is None:
            continue
        notater = await les("subordinate-annotations") or []
        barn = []
        for i, ref in enumerate(liste):
            oid = bc.serialize(getattr(ref, "objectIdentifier", None))
            if isinstance(oid, (list, tuple)):
                oid = f"{oid[0]},{oid[1]}"
            if oid:
                barn.append({"objid": str(oid), "notat": str(notater[i]) if i < len(notater) else ""})
        ut[objid] = {"navn": str(await les("object-name") or ""), "barn": barn}
    return {"status": "done", "visninger": ut}


class NoteBody(BaseModel):
    key: str
    text: str


@app.on_event("startup")
async def _sites_startup():
    _load_sites()
    _systemer_last()


@app.on_event("startup")
async def _releases_startup():
    await _restore_pending_releases()


@app.on_event("startup")
async def _notes_startup():
    # Pulled once at start-up rather than on a timer: notes change a few times
    # a day, and a technician opening the tool is exactly when they need to be
    # current. Anything queued from a closed site goes out in the same breath.
    NOTES_SYNC["pending"] = len(NOTES_QUEUE)
    await _flush_queue()
    await _pull_notes()
    BAKGRUNN.append(asyncio.create_task(_flush_loop()))


# ----------------------------------------------------------------- visits
# What a plant looked like when it was last read to the end, kept on this PC
# so the next visit can be compared with it. One file per plant, the last six
# visits. A rescan within the hour is the same visit and replaces the record.
BESOK_DIR = DATA_DIR / "besok"
BESOK_MAKS = 6


class BesokBody(BaseModel):
    key: str
    data: Dict[str, Any]


def _besok_fil(key: str) -> Path:
    return BESOK_DIR / (hashlib.sha256(key.encode("utf-8")).hexdigest()[:24] + ".json")


@app.post("/api/besok")
def lagre_besok(body: BesokBody):
    key = body.key.strip()
    if not key or not isinstance(body.data.get("enheter"), dict):
        return {"status": "error", "error": t("Mangler anlegg eller enheter.", "Plant or devices missing.")}
    fil = _besok_fil(key)
    liste = nm.les_hel(fil, [])              # busy: said as an error, and none of the earlier visits are saved over
    naa = time.time()
    forrige = next((b for b in reversed(liste) if naa - float(b.get("t") or 0) > 3600), None)
    ny = dict(body.data, t=naa, key=key)
    if liste and naa - float(liste[-1].get("t") or 0) <= 3600:
        liste[-1] = ny
    else:
        liste.append(ny)
    liste = liste[-BESOK_MAKS:]
    try:
        BESOK_DIR.mkdir(parents=True, exist_ok=True)
        nm.skriv_hel(fil, json.dumps(liste, ensure_ascii=False, separators=(",", ":")))
    except OSError as e:
        return {"status": "error", "error": f"{type(e).__name__}: {e}", "forrige": forrige}
    return {"status": "done", "forrige": forrige, "antall": len(liste)}


# Merker: et navngitt øyeblikksbilde av alle leste verdier, tatt før en jobb og sammenlignet med etterpå. I motsetning til besøkene
# (høyst ett i timen, de eldste forsvinner) blir et merke stående til du sletter det. Bare lesing: ingenting skrives til anlegget.
MERKE_DIR = DATA_DIR / "merker"
MERKE_MAKS = 12


class MerkeBody(BaseModel):
    key: str
    navn: str = ""
    data: dict = {}


class MerkeSlett(BaseModel):
    key: str
    id: str


def _merke_fil(key: str) -> Path:
    return MERKE_DIR / (hashlib.sha256(key.encode("utf-8")).hexdigest()[:24] + ".json")


def _merker(key: str) -> list:
    return [m for m in nm.les_hel(_merke_fil(key), []) if isinstance(m, dict) and m.get("id")]


_MERKE_LAS = threading.Lock()


def _merker_lagre(key: str, liste: list):
    """Skriver listen i ett steg. På Windows kan et virusprogram holde filen et øyeblikk, så bytte forsøkes noen ganger før feilen sies."""
    MERKE_DIR.mkdir(parents=True, exist_ok=True)
    nm.skriv_hel(_merke_fil(key), json.dumps(liste, ensure_ascii=False, separators=(",", ":")))


@app.post("/api/merke")
def merke_lag(body: MerkeBody):
    key = body.key.strip()
    if not key or not isinstance(body.data.get("enheter"), dict) or not body.data["enheter"]:
        return {"status": "error", "error": t("Mangler anlegg eller leste enheter.", "Plant or devices read missing.")}
    navn = " ".join(body.navn.split())[:60] or time.strftime("%d.%m. %H:%M")
    ny = {"id": uuid.uuid4().hex[:10], "navn": navn, "t": time.time(), "data": body.data}
    with _MERKE_LAS:
        liste = _merker(key)
        liste.append(ny)
        liste = liste[-MERKE_MAKS:]
        try:
            _merker_lagre(key, liste)
        except OSError as e:
            return {"status": "error", "error": f"{type(e).__name__}: {e}"}
    return {"status": "done", "id": ny["id"], "antall": len(liste)}


@app.get("/api/merke")
def merke_liste(key: str):
    ut = []
    for m in _merker(key.strip()):
        punkter = sum(len((e or {}).get("p") or {}) for e in ((m.get("data") or {}).get("enheter") or {}).values())
        ut.append({"id": m["id"], "navn": m.get("navn", ""), "t": m.get("t"), "enheter": len((m.get("data") or {}).get("enheter") or {}), "punkter": punkter})
    return {"status": "done", "merker": list(reversed(ut))}


@app.get("/api/merke/hent")
def merke_hent(key: str, id: str):
    for m in _merker(key.strip()):
        if m["id"] == id:
            return {"status": "done", "navn": m.get("navn", ""), "data": dict(m.get("data") or {}, t=m.get("t"))}
    return {"status": "error", "error": t("Merket finnes ikke lenger.", "That mark no longer exists.")}


@app.post("/api/merke/slett")
def merke_slett(body: MerkeSlett):
    key = body.key.strip()
    with _MERKE_LAS:
        liste = _merker(key)
        rest = [m for m in liste if m["id"] != body.id]
        if len(rest) == len(liste):
            return {"status": "error", "error": t("Merket finnes ikke lenger.", "That mark no longer exists.")}
        try:
            _merker_lagre(key, rest)
        except OSError as e:
            return {"status": "error", "error": f"{type(e).__name__}: {e}"}
    return {"status": "done", "antall": len(rest)}


@app.get("/api/besok/overstyrt")
def besok_overstyrt(key: str):
    """How long each point that is overridden in the last kept visit has been overridden, counted back through the
    visits NABE kept. BACnet does not say when an override was set; this is the earliest visit that saw it, so it is
    "at least this long"."""
    liste = nm.les_hel(_besok_fil(key.strip()), [])
    if not liste:
        return {"status": "done", "punkter": {}, "besok": 0, "sist": None}

    def over(b, ip, objid):
        g = ((b.get("enheter") or {}).get(ip) or {}).get("p", {}).get(objid)
        return bool(g) and len(g) > 2 and "overridden" in str(g[2])

    siste = liste[-1]
    ut = {}
    for ip, e in (siste.get("enheter") or {}).items():
        for objid in (e.get("p") or {}):
            if not over(siste, ip, objid):
                continue
            forste, n = float(siste.get("t") or 0), 1
            for b in reversed(liste[:-1]):
                if not over(b, ip, objid):
                    break
                forste, n = float(b.get("t") or forste), n + 1
            ut[f"{ip}|{objid}"] = {"siden": forste, "besok": n}
    return {"status": "done", "punkter": ut, "besok": len(liste), "sist": siste.get("t")}


@app.get("/api/notes")
def get_notes():
    return {"status": "done", "notes": NOTES, "sync": NOTES_SYNC,
            "upstream": NOTES_UPSTREAM}


@app.post("/api/notes/sync")
async def sync_notes():
    sendt = await _flush_queue()
    await _pull_notes()
    NOTES_SYNC["pending"] = len(NOTES_QUEUE)
    return {"status": "done", "notes": NOTES, "sync": NOTES_SYNC, "sent": sendt}


@app.post("/api/notes")
async def set_note(body: NoteBody):
    key = body.key.strip()
    if not key:
        return {"status": "error", "error": t("Mangler nøkkel.", "Missing key.")}
    text = body.text.strip()
    if text:
        NOTES[key] = {"text": text, "updated": time.time()}
    else:
        # Clearing the field deletes the note rather than storing an empty one,
        # so the device stops showing a note marker.
        NOTES.pop(key, None)
    if not _save_notes():
        return {"status": "error", "error": t("Kunne ikke skrive notatfilen.", "Could not write the notes file.")}
    # Saved locally first, shared second: the sharing is allowed to fail.
    await _push_note(key, NOTES.get(key))
    return {"status": "done", "notes": NOTES, "sync": NOTES_SYNC}


# The UI is served straight off disk and gets updated in place, so caching it
# only produces confusing half-old sessions after a deploy. These files are a
# few hundred kB on a LAN - not worth the cache.
NO_CACHE = {"Cache-Control": "no-store, must-revalidate"}




class PingBody(BaseModel):
    subnet: str
    adresser: List[str] = []            # these, instead of every address in the range
    timeout_ms: int = 700
    concurrency: int = 60


async def _ping_svar(ip: str, timeout_ms: int, sem: asyncio.Semaphore) -> Tuple[bool, str]:
    """
    One ICMP echo, through the OS ping command: (it answered, the router that said there is no way there).

    Raw ICMP sockets need administrator rights on Windows, and this tool is
    meant to run as whoever is logged in. The OS ping binary already has the
    privilege, so shelling out is the option that works without asking the
    user to elevate anything.

    The exit code is not enough. Windows counts "Destination net unreachable"
    from a router on the way as a reply received and exits with 0, so an
    address that does not exist looked alive. Only the target's own reply has
    a TTL, in every language Windows speaks.
    """
    async with sem:
        nt = os.name == "nt"
        # -W is seconds on Linux, and it will not take a fraction.
        cmd = ["ping", "-n", "1", "-w", str(timeout_ms), ip] if nt else ["ping", "-c", "1", "-W", str(max(1, timeout_ms // 1000)), ip]
        proc = None
        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) if nt else 0)
            # The timeout is ping's own, but a hung process must not hold the
            # sweep - so there is a ceiling on top of it.
            ut = (await asyncio.wait_for(proc.communicate(), timeout=(timeout_ms / 1000) + 2))[0].decode("latin-1")
            if re.search(r"\bTTL=\d+", ut, re.I):
                return True, ""
            m = re.search(r"(\d{1,3}(?:\.\d{1,3}){3}):", ut)
            return False, m.group(1) if m and m.group(1) != ip else ""
        except Exception:
            try:
                if proc is not None:
                    proc.kill()
            except Exception:
                pass
            return False, ""


async def _ping_one(ip: str, timeout_ms: int, sem: asyncio.Semaphore) -> bool:
    return (await _ping_svar(ip, timeout_ms, sem))[0]


class WebBody(BaseModel):
    address: str


@app.post("/api/webside")
async def webside(body: WebBody):
    """Opens a controller's own web page in the PC's browser. Only a plain
    IP, only http or https, whichever answers - HTTPS first, since that is
    what WAGO, Distech and most newer controllers serve."""
    host = str(body.address).split(":")[0].strip()
    try:
        ipaddress.IPv4Address(host)
    except ValueError:
        return {"status": "error", "error": t("Ikke en IP-adresse", "Not an IP address")}

    async def svarer(port: int) -> bool:
        try:
            _, w = await asyncio.wait_for(asyncio.open_connection(host, port), timeout=1.5)
            w.close()
            return True
        except Exception:
            return False
    https, http = await asyncio.gather(svarer(443), svarer(80))
    if not (https or http):
        return {"status": "error", "error": t(f"{host} har ingen webside på 443 eller 80",
                                             f"{host} has no web page on 443 or 80")}
    url = f"https://{host}/" if https else f"http://{host}/"
    import webbrowser
    webbrowser.open(url)
    return {"status": "done", "url": url}


async def _tjenester(ip: str) -> Dict[str, Any]:
    """
    Who is it, when it is not BACnet that answers?

    A PLC whose program does not run BACnet, a Niagara station, a web page, a
    remote desktop: each says something about where to look next. Nothing at
    all says that this PC does not reach the address, which is the plant you
    can only get to from a machine on the other side of the tunnel.
    """
    porter = {80: t("nettside", "web page"), 443: t("nettside", "web page"), 4911: "Niagara", 1911: "Niagara", 3011: "Niagara",
              3389: t("fjernskrivebord", "remote desktop"), 22: "SSH", 502: "Modbus", 4840: "OPC UA", 48898: "TwinCAT"}
    host = ip.split(":")[0]

    async def prov(p):
        try:
            _, w = await asyncio.wait_for(asyncio.open_connection(host, p), timeout=1.2)
            w.close()
            return p
        except Exception:
            return None

    async def hvem():
        try:
            return (await asyncio.wait_for(nabe_annet.hvem([host], str(kort_for(host) or "0.0.0.0")), timeout=8)).get(host) or []
        except (OSError, ValueError, asyncio.TimeoutError):
            return []
    *apne, svar = await asyncio.gather(*[prov(p) for p in porter], hvem())
    apne = [p for p in apne if p]
    if not apne and not svar:
        return {"status": "feil", "detalj": t("Ingenting svarer på denne adressen", "Nothing answers at this address"), "annet": [],
                "forklaring": t("Verken nettside, PLS, Niagara eller fjernskrivebord. Når du bare anlegget via fjernskrivebord til en maskin der ute, må NABE kjøre på den maskinen. Bruk den portable utgaven.",
                                "No web page, PLC, Niagara or remote desktop. If you only reach the plant by remote desktop to a machine out there, NABE has to run on that machine. Use the portable edition.")}
    navn = ", ".join(sorted({porter[p] for p in apne}))
    return {"status": "advarsel", "annet": svar, "porter": apne, "detalj": t(f"Svarer på {navn}", f"Answers on {navn}") if navn else t("Svarer", "Answers"), "forklaring": ""}


# ------------------------------------------------------------------- alarms
class AlarmBody(BaseModel):
    address: str


def _hendelse_kom(e) -> Optional[float]:
    """When it happened, by the device's own clock. None where it keeps a number instead of a time, and where that clock cannot be right."""
    try:
        ts = e.eventTimeStamps[1 if str(e.eventState) == "fault" else 0].dateTime
        s = bc.bacnet_datetime(ts.date, ts.time).timestamp()
    except Exception:
        return None
    naa = time.time()
    return round(s, 1) if naa - 3 * 365 * 86400 < s < naa + 60 else None


class _Hendelser(list):
    """A device's list of events, and whether all of it came."""
    hel = True


async def _hendelsesliste(bacnet_app, addr, vent: float = 6.0) -> List[Dict[str, Any]]:
    """The device's own list of what is not normal, or waits for somebody to acknowledge it. Raises what the network raises."""
    ut = _Hendelser()
    siste, sett = None, set()
    for _ in range(200):
        req = GetEventInformationRequest(destination=addr)
        if siste is not None:
            req.lastReceivedObjectIdentifier = siste
        ack = await asyncio.wait_for(bacnet_app.request(req), timeout=vent)
        ny = [e for e in ack.listOfEventSummaries or [] if bc.objid_str(e.objectIdentifier) not in sett]
        if not ny:
            ut.hel = not ack.moreEvents
            break                                   # it does not understand «the rest», and gave the same page once more
        for e in ny:
            siste = e.objectIdentifier
            sett.add(bc.objid_str(siste))
            kvitt = e.acknowledgedTransitions
            ukvittert = [n for i, n in enumerate(("til unormal", "til feil", "til normal"))
                         if kvitt is not None and len(kvitt) > i and not kvitt[i]]
            ut.append({
                "objid": bc.objid_str(e.objectIdentifier),
                "tilstand": str(e.eventState),
                "ukvittert": ukvittert,
                "type": str(e.notifyType),
                "kom": _hendelse_kom(e),
            })
        if not ack.moreEvents:
            break
    else:
        ut.hel = False
    return ut


@app.post("/api/device/alarms")
async def device_alarms(body: AlarmBody):
    """
    The device's own list of active and unacknowledged events.

    One GetEventInformation request returns every object that is not normal
    or still waiting for an acknowledgement - which is the list a service
    visit starts from - instead of reading status flags off every point.
    Devices that do not implement the service say so, and the page falls back
    to the flags it already has.
    """
    bacnet_app = await _app_for(body.address)
    if bacnet_app is None:
        return {"status": "error", "error": t("Ikke tilkoblet.", "Not connected.")}
    try:
        ut = await _hendelsesliste(bacnet_app, device_address(body.address))
    except asyncio.TimeoutError:
        return {"status": "error", "error": t("Ingen svar på alarmspørringen.", "No answer to the alarm request.")}
    except COMM_ERRORS as e:
        tekst = f"{type(e).__name__}: {e}"
        if "unrecognized" in tekst.lower() or "service" in tekst.lower() or "reject" in tekst.lower():
            return {"status": "unsupported", "error": t("Enheten støtter ikke alarmlister.", "The device does not support alarm lists.")}
        return {"status": "error", "error": tekst}
    return {"status": "done", "alarmer": ut, "hel": ut.hel}


# ------------------------------------------------------------------ routers
def _rutersporsmaal(hoert: bool) -> List[Tuple[str, str]]:
    """Who is left to ask about routers after the broadcast, as adapter and address. `hoert` is whether any router answered it."""
    ut = []
    for adr in [d for d in SISTE_ENHETER if _plain_ip(d)]:
        k = DEVICE_KORT.get(adr) or state.get("primary")
        nett = _local_network(POOL[k]["local"]) if k in POOL and not POOL[k].get("bbmd") else None
        if nett is not None and (not hoert or ipaddress.ip_address(adr.split(":")[0]) not in nett):
            ut.append((k, adr))
    return ut[:200]


@app.get("/api/routers")
async def routers():
    """
    Which routers are out there, and which BACnet networks sit behind them.

    On our own subnet one broadcast asks everybody. Over a VPN broadcasts do
    not arrive, so each device already found is asked directly instead -
    routers answer a unicast too. Every adapter in use is asked through its
    own stack, so a router behind the tunnel and one on the cable both show.
    """
    if _require_app() is None:
        return {"status": "error", "error": t("Ikke tilkoblet.", "Not connected.")}
    funn: Dict[str, set] = {}

    async def spor(bacnet_app, dest):
        try:
            svar = await asyncio.wait_for(
                bacnet_app.nse.who_is_router_to_network(destination=dest), timeout=3)
        except COMM_ERRORS:
            return
        for _adapter, npdu in svar or []:
            nett = getattr(npdu, "iartnNetworkList", None) or []
            funn.setdefault(str(npdu.pduSource), set()).update(int(n) for n in nett)

    jobber = []
    for ip, e in list(POOL.items()):
        lokal = _local_network(e["local"])
        if lokal is not None and not e.get("bbmd"):
            jobber.append(spor(e["app"], None))
        else:
            for adr in [d for d in SISTE_ENHETER if _plain_ip(d)][:200]:
                if (DEVICE_KORT.get(adr) or state.get("primary")) == ip:
                    jobber.append(spor(e["app"], Address(adr)))
    await asyncio.gather(*jobber)
    # The call to everybody stops at the edge of the subnet. Those beyond it are asked straight, and so is everyone when nobody heard it.
    await asyncio.gather(*[spor(POOL[k]["app"], Address(adr)) for k, adr in _rutersporsmaal(bool(funn))])
    return {"status": "done",
            "rutere": [{"ruter": r, "nett": sorted(n)} for r, n in sorted(funn.items()) if n]}


class BakRuterBody(BaseModel):
    ruter: str
    nett: int
    buss: bool = False


@app.post("/api/router/enheter")
async def router_enheter(body: BakRuterBody):
    """
    The devices on a network behind a router, fetched through the router.

    Over a VPN the call to everybody never reaches the router, so a scan of addresses found the router and not one of the thirty
    controllers behind it. First the network is called through the router, one packet. Those that answer to the one who asked are
    found at once. Many answer with a call of their own, which does not come back through a tunnel: with `buss` each address on
    the bus is asked by itself, a few at a time, since that always gets an answer sent straight back. Only reading.
    """
    if _require_app() is None:
        return {"status": "error", "error": t("Ikke tilkoblet.", "Not connected.")}
    if not _plain_ip(body.ruter) or not 1 <= body.nett <= 65534:
        return {"status": "error", "error": t("Ugyldig ruter eller nettnummer.", "Not a valid router or network number.")}
    kort = DEVICE_KORT.get(body.ruter) or state.get("primary")
    app_ = await _app_for(body.ruter, via=DEVICE_KORT.get(body.ruter))
    job = _new_job("ruter")

    async def kjor():
        funnet: Dict[str, Any] = {}
        try:
            job["phase"] = t(f"roper på nett {body.nett}", f"calling network {body.nett}")
            try:                                     # asked for by number, so the way there is known before the first question
                await asyncio.wait_for(app_.nse.who_is_router_to_network(destination=device_address(body.ruter), network=body.nett), timeout=3)
            except COMM_ERRORS:
                pass
            for d in await _who_is(app_, Address(f"{body.nett}:*"), 4.0):
                if d["address"].startswith(f"{body.nett}:"):
                    funnet[d["address"]] = d
            if funnet:                               # shown at once, the names after
                job["devices"], job["found"] = _sorted_devices(funnet), len(funnet)
                job["phase"] = t("henter navn", "fetching names")
                await berik_navn(app_, list(funnet.values()))
            if body.buss:
                job["phase"], job["total"] = t(f"spør adressene på nett {body.nett}", f"asking the addresses on network {body.nett}"), 128
                sem = asyncio.Semaphore(2)           # a serial bus waits for each address nobody has: two at a time leaves room for its own traffic

                async def en(mac: int) -> None:
                    adr = f"{body.nett}:{mac}"
                    if adr not in funnet:
                        r = await probe_host_unicast(app_, adr, 2.0, sem)
                        if r:
                            funnet[adr] = r
                            job["devices"] = _sorted_devices(funnet)
                    job["done"] += 1
                    job["found"] = len(funnet)
                await asyncio.gather(*[en(m) for m in range(128)])
            enheter = _sorted_devices(funnet)
            _noter_enheter(enheter, kort)
            for d in enheter:
                if d["address"] not in SISTE_ENHETER:
                    SISTE_ENHETER.append(d["address"])
            job["result"] = {"status": "done", "ruter": body.ruter, "nett": body.nett, "buss": body.buss, "devices": enheter}
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            job["result"] = {"status": "cancelled", "devices": _sorted_devices(funnet)}
        except COMM_ERRORS as e:
            _feil("router_enheter")
            job["status"], job["error"] = "error", svarfeil(e)
    job["task"] = asyncio.create_task(kjor())
    return {"status": "started", "job_id": job["id"]}


# ------------------------------------------------------- always-on recording
# The pinned points are read quietly in the background, whatever the page is
# doing, and the last two hours are kept (and saved, so a restart does not empty
# them). When something happens there is something to look back at without having
# started a recording first, and the hunting detector can say when a loop began to
# swing: "RT401 has been hunting since 14:10".
VAKT_SEK = max(1.0, float(_env("VAKT_SEK", "10") or 10))     # seconds between reads
VAKT_MIN = 120                                                # minutes kept
VAKT_MAKS = 120                                               # points followed
VAKT_FIL = DATA_DIR / "vakt" / "siste.json"
VAKT: Dict[str, Any] = {"punkter": {}, "start": 0.0, "bom": 0, "lagret": None, "varsler": [],
                        "sist_analyse": 0.0, "sist_lagret": 0.0, "sykluser": [], "virkning": [],
                        "hendelser": collections.deque(maxlen=200),
                        # The page remembers the last number it has told of. From the clock, so that they go on upwards after a restart and none is taken for told.
                        "hendelse_nr": int(time.time())}


def _vakt_nokkel(adresse: str, objid: str) -> str:
    return f"{adresse}|{objid}"


def _vakt_ny(adresse: str, objid: str, navn: str, enhet: str) -> Dict[str, Any]:
    lengde = int(VAKT_MIN * 60 / VAKT_SEK) + 5
    return {"address": adresse, "objid": objid, "navn": navn, "enhet": enhet, "lav": None, "hoy": None,
            "paa": None, "stille": None, "fart": None, "instans": None, "sist_ok": time.time(), "paa_siden": None, "regler": {},
            "t": collections.deque(maxlen=lengde), "v": collections.deque(maxlen=lengde)}


def _vakt_hendelse(p: Dict[str, Any], nu: float, typ: str, verdi: Any, grense: Any, regel: str = "grense") -> None:
    VAKT["hendelse_nr"] += 1
    VAKT["hendelser"].append({"id": VAKT["hendelse_nr"], "t": round(nu, 1), "address": p["address"], "objid": p["objid"],
                              "navn": p["navn"] or p["objid"], "enhet": p["enhet"], "type": typ, "regel": regel,
                              "verdi": verdi, "grense": grense})


def _vakt_regel(p: Dict[str, Any], regel: str, typ: Optional[str], nu: float, verdi: Any, grense: Any) -> None:
    """One rule on one pinned point. `typ` is what is wrong, or None when it is all right. Two readings in a
    row are needed before it is said, so one stray value is not an event, and the same again to be called back
    inside. While it stays wrong it is repeated every half hour."""
    st = p.setdefault("regler", {}).setdefault(regel, {"ut": 0, "inne": 0, "brudd": None, "t": 0.0})
    if typ:
        st["inne"] = 0
        st["ut"] += 1
        if st["ut"] >= 2:
            ny = st["brudd"] != typ
            if ny or nu - st["t"] > 1800:
                st["brudd"], st["t"] = typ, nu
                _vakt_hendelse(p, nu, typ if ny else "fortsatt", verdi, grense, regel)
    else:
        st["ut"] = 0
        if st["brudd"]:
            st["inne"] += 1
            if st["inne"] >= 2:
                _vakt_hendelse(p, nu, "tilbake", verdi, None, regel)
                st["brudd"] = None


def _vakt_grense(p: Dict[str, Any], x: Any, nu: float) -> None:
    """Outside the limits the user set on a pinned point."""
    lo, hi = p.get("lav"), p.get("hoy")
    if lo is None and hi is None:
        p.get("regler", {}).pop("grense", None)
        return
    if isinstance(x, bool) or not isinstance(x, (int, float)):
        return
    typ = "under" if (lo is not None and x < lo) else "over" if (hi is not None and x > hi) else None
    _vakt_regel(p, "grense", typ, nu, x, lo if typ == "under" else hi)


FART_VINDU = float(_env("FART_S", "50") or 50)       # seconds back that "changing too fast" looks


def _vakt_ekstra(p: Dict[str, Any], x: Any, nu: float) -> None:
    """The rules beyond the two limits: on for too long, not read for too long, changing too fast.
    `x` is what was just read, or None when the point did not answer."""
    r = p.setdefault("regler", {})
    s = p.get("stille")
    if s:
        stille = nu - p.get("sist_ok", nu)
        _vakt_regel(p, "stille", "stille" if stille >= s * 60 else None, nu, round(stille / 60.0, 1), s)
    else:
        r.pop("stille", None)
    if x is None:
        return
    pl = p.get("paa")
    if pl:
        if x == "active":
            if p.get("paa_siden") is None:
                p["paa_siden"] = nu
            minutter = (nu - p["paa_siden"]) / 60.0
            _vakt_regel(p, "paa", "paa_lenge" if minutter >= pl else None, nu, round(minutter, 1), pl)
        elif x == "inactive" or x == 0:
            p["paa_siden"] = None
            _vakt_regel(p, "paa", None, nu, 0, pl)
    else:
        r.pop("paa", None)
        p["paa_siden"] = None
    f = p.get("fart")
    if f and isinstance(x, (int, float)) and not isinstance(x, bool):
        ts, vs = list(p["t"]), list(p["v"])
        # What it did over the last minute: against a reading at least FART_VINDU seconds old
        i = bisect.bisect_right(ts, nu - FART_VINDU) - 1
        if i >= 0 and isinstance(vs[i], (int, float)) and not isinstance(vs[i], bool) and nu > ts[i]:
            rate = (x - vs[i]) / ((nu - ts[i]) / 60.0)
            _vakt_regel(p, "fart", "fort" if abs(rate) >= f else None, nu, round(rate, 3), f)
    else:
        r.pop("fart", None)


def _vakt_verdi(v: Any) -> Any:
    """A value worth keeping: a finite number, or active/inactive. Else None."""
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float)):
        return None if (v != v or v in (float("inf"), float("-inf"))) else round(float(v), 4) if abs(v) >= 1 else float(f"{v:.5g}")
    return v if v in ("active", "inactive") else None


async def _vakt_les() -> None:
    grupper: Dict[str, List[str]] = {}
    for p in VAKT["punkter"].values():
        grupper.setdefault(p["address"], []).append(p["objid"])
    nu = time.time()

    hvem = {p["address"]: p.get("instans") for p in VAKT["punkter"].values()}

    async def paa_bacnet(a, ip: str, oids: List[str]) -> Dict[str, Any]:
        if await _er_annen(ip, hvem.get(ip)):
            return {}
        fra_cov, les = _cov_del(a, ip, oids)
        lest = await bc.poll_values(a, device_address(ip), les) if les else {}
        return {**(lest or {}), **await _cov_se_over(a, ip, fra_cov)}

    async def paa_buss(ip: str, oids: List[str]):
        regel = any(p["address"] == ip and any(p.get(k) is not None for k in ("lav", "hoy", "paa", "stille", "fart")) for p in VAKT["punkter"].values())
        return ip, await _buss_verdier(ip, oids, max(3.0, VAKT_SEK * 0.8), "vakt", regel)

    async def alle_bacnet():
        kort = {ip: await _app_for(ip) for ip in grupper if not ip.startswith(IKKE_BACNET)}
        v = await _live_svar({ip: (("vakt", ip, tuple(grupper[ip])), functools.partial(paa_bacnet, a, ip, grupper[ip])) for ip, a in kort.items() if a is not None}, max(3.0, VAKT_SEK * 0.8))
        return [(ip, None if a is None else v.get(ip) or {}) for ip, a in kort.items()]

    *svar, bacnet = await asyncio.gather(*[paa_buss(ip, o) for ip, o in grupper.items() if ip.startswith(IKKE_BACNET)], alle_bacnet(), return_exceptions=True)
    svar += bacnet if isinstance(bacnet, list) else [bacnet]
    manglet = 0
    sett, ikke_spurt = set(), set()
    for r in svar:
        if not isinstance(r, tuple):
            manglet += 1
            continue
        ip, v = r
        if v is None:
            ikke_spurt.add(ip)
            continue
        for k, p in VAKT["punkter"].items():
            if p["address"] != ip:
                continue
            x = _vakt_verdi(v.get(p["objid"]))
            if x is None:
                manglet += 1
                continue
            p["t"].append(round(nu, 1))
            p["v"].append(x)
            p["sist_ok"] = nu
            sett.add(k)
            _vakt_grense(p, x, nu)
            _vakt_ekstra(p, x, nu)
    # What did not answer is also asked about: it is how "not read for too long" is found
    for k, p in VAKT["punkter"].items():
        if k not in sett and p["address"] not in ikke_spurt:
            _vakt_ekstra(p, None, nu)
    VAKT["bom"] += manglet


def _vakt_lagre() -> None:
    VAKT["sist_lagret"] = time.time()
    try:
        VAKT_FIL.parent.mkdir(parents=True, exist_ok=True)
        d = {"t": time.time(), "sek": VAKT_SEK,
             "punkter": [{"address": p["address"], "objid": p["objid"], "navn": p["navn"], "enhet": p["enhet"],
                          "lav": p.get("lav"), "hoy": p.get("hoy"), "paa": p.get("paa"), "stille": p.get("stille"), "fart": p.get("fart"), "instans": p.get("instans"), "paa_siden": p.get("paa_siden"),
                          "t": list(p["t"]), "v": list(p["v"])} for p in VAKT["punkter"].values()]}
        nm.skriv_hel(VAKT_FIL, json.dumps(d))
        VAKT["lagret"] = time.time()
    except OSError:
        pass


def _vakt_last() -> None:
    """Pick up the last two hours from the file, so a restart does not start empty."""
    try:
        d = nm.les_hel(VAKT_FIL, {})
    except OSError:
        return
    grense = time.time() - VAKT_MIN * 60
    for q in (d.get("punkter") or [])[:VAKT_MAKS]:
        try:
            p = _vakt_ny(q["address"], q["objid"], q.get("navn") or "", q.get("enhet") or "")
            p["lav"], p["hoy"] = q.get("lav"), q.get("hoy")
            p["paa"], p["stille"], p["fart"], p["instans"] = q.get("paa"), q.get("stille"), q.get("fart"), q.get("instans")
            for t, v in zip(q.get("t") or [], q.get("v") or []):
                if t >= grense:
                    p["t"].append(t)
                    p["v"].append(v)
            # On for too long is counted across a short restart, or a limit of a day would never be reached
            if q.get("paa_siden") and p["v"] and p["v"][-1] == "active" and time.time() - p["t"][-1] < 600:
                p["paa_siden"] = q["paa_siden"]
            VAKT["punkter"][_vakt_nokkel(q["address"], q["objid"])] = p
        except (KeyError, TypeError):
            continue
    if VAKT["punkter"]:
        VAKT["start"] = time.time()


atexit.register(_vakt_lagre)


def _ned(x: List[float], k: int) -> List[float]:
    """Block averages of k samples, aligned to the end, so the newest are kept whole."""
    if k <= 1:
        return list(x)
    x = x[len(x) % k:]
    return [sum(x[i:i + k]) / k for i in range(0, len(x), k)]


def _pend_oppstart(x: List[float], dt: float, periode: float) -> Optional[int]:
    """Index in `x` where the swinging began: walk back from the end through the
    turns while each one is about one period long and about as big as the
    latest ones. None if it does not go back at least two periods."""
    n = len(x)
    P = max(3, int(round(periode / dt)))
    if n < 3 * P:
        return None
    pre = [0.0]
    for v in x:
        pre.append(pre[-1] + v)
    h = P // 2
    d = []
    for i in range(n):
        a, b = max(0, i - h), min(n, i + h + 1)
        d.append(x[i] - (pre[b] - pre[a]) / (b - a))       # what is left when a period is averaged out
    hale = sorted(d[-3 * P:])
    amp = (hale[int(0.95 * (len(hale) - 1))] - hale[int(0.05 * (len(hale) - 1))]) / 2
    if amp <= 0:
        return None
    hh = 0.1 * amp
    opp: List[int] = []
    under = d[0] < 0
    for i, v in enumerate(d):
        if under and v > hh:
            opp.append(i)
            under = False
        elif not under and v < -hh:
            under = True
    if len(opp) < 3:
        return None
    start = opp[-1]
    for a, b in zip(reversed(opp[:-1]), reversed(opp[1:])):
        seg = d[a:b + 1]
        if 0.6 * P <= b - a <= 1.5 * P and (max(seg) - min(seg)) / 2 >= 0.4 * amp:
            start = a
        else:
            break
    return start if opp[-1] - start >= 2 * P else None


# ------------------------------------------------------------ short cycling
# A pump or a compressor that starts many times an hour wears out its motor and
# contactor long before it raises an alarm, and a reading of "on" now and then
# does not show it. The starts are counted from the readings that are kept.
SYK_MIN_VINDU = float(_env("SYK_MIN_S", "1200") or 1200)        # seconds of readings before a rate is quoted
SYK_MANGE = 6.0                # starts an hour: where a compressor's maker usually draws the line
SYK_NOEN = 3.0


def _syk_serie(t: List[float], v: List[Optional[float]], trinn: bool = False) -> Dict[str, Any]:
    """Starts and durations for one on/off series (1 on, 0 off, None unknown). A stretch
    with no readings is a break: it counts for nothing, neither as time nor as a start.
    `trinn`: every row is a change, as in a trend log that only writes when the value moves, so a long
    wait between two rows is the state lasting and not a gap in the readings."""
    ut: Dict[str, Any] = {"starter": 0, "vindu_s": 0.0, "per_time": None, "snitt_pa_s": None, "snitt_av_s": None,
                          "korteste_pa_s": None, "siste_start_t": None, "dom": "nei"}
    pts = [(a, b) for a, b in zip(t, v) if b is not None]
    if len(pts) < 4:
        return ut
    dts = sorted(b[0] - a[0] for a, b in zip(pts, pts[1:]) if b[0] > a[0])
    if not dts:
        return ut
    gap = float("inf") if trinn else max(90.0, 4 * dts[len(dts) // 2])
    deler: List[list] = [[pts[0]]]
    for a, b in zip(pts, pts[1:]):
        if b[0] - a[0] > gap:
            deler.append([b])
        else:
            deler[-1].append(b)
    vindu, starter, siste = 0.0, 0, None
    pa: List[float] = []
    av: List[float] = []
    for d in deler:
        if len(d) < 2:
            continue
        vindu += d[-1][0] - d[0][0]
        til, fra, forste = d[0][1] >= 0.5, d[0][0], True       # the first stretch began before we looked
        for tt, x in d[1:]:
            ny = x >= 0.5
            if ny != til:
                if not forste:
                    (pa if til else av).append(tt - fra)
                forste = False
                if ny:
                    starter += 1
                    siste = tt
                til, fra = ny, tt
    ut.update(starter=starter, vindu_s=round(vindu, 1), siste_start_t=siste,
              snitt_pa_s=round(sum(pa) / len(pa), 1) if pa else None,
              snitt_av_s=round(sum(av) / len(av), 1) if av else None,
              korteste_pa_s=round(min(pa), 1) if pa else None)
    if vindu < SYK_MIN_VINDU:
        return ut
    per = starter / (vindu / 3600.0)
    ut["per_time"] = round(per, 1)
    ut["dom"] = "mange" if per >= SYK_MANGE else "noen" if per >= SYK_NOEN else "ok"
    return ut


def _syk_binar(v: List[Any]) -> Optional[List[Optional[float]]]:
    """1/0 for a series of active/inactive, None for anything else (an analog point is not on or off)."""
    ut: List[Optional[float]] = []
    for x in v:
        if x == "active":
            ut.append(1.0)
        elif x == "inactive":
            ut.append(0.0)
        elif x is None or x == "":
            ut.append(None)
        else:
            return None
    return ut if any(x is not None for x in ut) else None


VAKT_HULL = max(45.0, 4 * VAKT_SEK)       # seconds without a reading before the last value no longer stands for the point


def _vakt_leses(p: Dict[str, Any]) -> bool:
    """Whether the point is being read now. What is said of a plant as it is, is not said from what a device showed before it went quiet."""
    return bool(p["t"]) and time.time() - p["t"][-1] <= max(120.0, 2 * VAKT_HULL)


def _vakt_sykluser() -> List[Dict[str, Any]]:
    ut: List[Dict[str, Any]] = []
    for p in VAKT["punkter"].values():
        if not _vakt_leses(p):
            continue
        b = _syk_binar(list(p["v"]))
        if b is None:
            continue
        r = _syk_serie(list(p["t"]), b)
        if r["dom"] in ("mange", "noen"):
            ut.append({"address": p["address"], "objid": p["objid"], "navn": p["navn"] or p["objid"], **r})
    ut.sort(key=lambda r: -(r["per_time"] or 0))
    return ut


def _syk_les_fil(fil: Path) -> List[Dict[str, Any]]:
    """The on/off columns of a recording, with their times. A column counts when everything in it is active or inactive."""
    linjer = fil.read_text(encoding="utf-8-sig").splitlines()
    if len(linjer) < 5:
        return []
    hode = _opptak_navn(linjer[0])
    tider: List[float] = []
    kol: List[List[str]] = [[] for _ in hode]
    for linje in linjer[1:]:
        c = linje.split(";")
        try:
            tider.append(time.mktime(time.strptime(c[0], "%Y-%m-%d %H:%M:%S")))
        except (ValueError, IndexError):
            continue
        for i in range(len(hode)):
            kol[i].append(c[i + 1].strip() if i + 1 < len(c) else "")
    ut: List[Dict[str, Any]] = []
    for navn, v in zip(hode, kol):
        b = _syk_binar(v)
        if b is None:
            continue
        r = _syk_serie(tider[:len(b)], b)
        if r["dom"] in ("mange", "noen"):
            ut.append({"navn": navn, **r})
    ut.sort(key=lambda r: -(r["per_time"] or 0))
    return ut


# ------------------------------------------------------- an actuator with no effect
# A valve that has stood at 100 % for a quarter of an hour and a room that has not moved: the loop is
# doing everything it can and nothing happens. That says more than a measurement being off its
# setpoint, because it points at the valve, the pump, the supply or the sensor, not at the control.
VIRKNING_MIN = float(_env("VIRKNING_MIN", "15") or 15)       # minutes the actuator has to stand full
_SP_RE = re.compile(r"(?i)(?:^|[^a-z0-9])(sp|spt)(?![a-z])")


def _virkning(serier: Dict[str, List[Optional[float]]], dt: float, vindu_s: float,
              kilde: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    n = max(3, int(vindu_s / dt))
    enhet = {}
    for navn in serier:
        m = re.match(r"^(.*) \(([^)]*)\)$", navn)
        enhet[navn] = (m.group(2) if m else "").lower()
    rt: Dict[Any, str] = {}
    sb: Dict[Any, str] = {}
    sp: Dict[Any, str] = {}
    for navn in serier:
        k = _pend_nokkel(navn)
        if not k:
            continue
        if _SP_RE.search(navn):
            if k[0] == "RT":
                sp[k[1:]] = navn
        elif k[0] == "RT":
            rt[k[1:]] = navn
        else:
            sb[k[1:]] = navn
    ut: List[Dict[str, Any]] = []
    for nokkel, mn in rt.items():
        pn = sb.get(nokkel)
        if not pn:
            continue
        a, b = serier[mn], serier[pn]
        if len(a) < n + 1 or len(b) < n + 1:
            continue
        ha, hb = a[-n:], b[-n:]
        if any(x is None for x in ha + hb):
            continue
        if enhet[pn] not in ("", "%", "percent", "prosent") or max(hb) > 100.5 or min(hb) < -0.5:
            continue
        if min(hb) < 95.0:
            continue                                            # it has not stood full
        k = max(2, n // 8)
        m0, m1 = sum(ha[:k]) / k, sum(ha[-k:]) / k
        e = enhet[mn]
        tol = 0.5 if ("c" in e and ("celsius" in e or "°" in e)) else 2.0 if ("%" in e or "percent" in e) else max(0.05 * abs(m1), 0.1)
        spn = sp.get(nokkel)
        sv = None
        if spn and len(serier[spn]) >= n and all(x is not None for x in serier[spn][-n:]):
            sv = sum(serier[spn][-n:]) / n
        if sv is not None:
            d0, d1 = sv - m0, sv - m1
            if abs(d1) < tol:
                continue                                        # it is where it should be
            if abs(d0) > 1e-9 and (abs(d0) - abs(d1)) / abs(d0) >= 0.2 and d0 * d1 > 0:
                continue                                        # it is getting closer
        elif abs(m1 - m0) >= tol:
            continue                                            # without a setpoint: it must at least stand still to be suspect
        siden = 0
        for x in reversed(b):
            if x is None or x < 95.0:
                break
            siden += 1
        r = {"maling": mn, "padrag": pn, "dom": "ingen", "siden_s": round(siden * dt), "endring": round(m1 - m0, 2),
             "avvik": round(sv - m1, 2) if sv is not None else None, "settpunkt": round(sv, 2) if sv is not None else None,
             "verdi": round(m1, 2), "vindu_s": round(n * dt)}
        if kilde and mn in kilde:
            r["address"], r["objid"] = kilde[mn]
        ut.append(r)
    ut.sort(key=lambda r: -r["siden_s"])
    return ut


def _vakt_virkning() -> List[Dict[str, Any]]:
    serier, _nu, kilde = _vakt_bygg(VAKT_MIN)
    return _virkning(serier, VAKT_SEK, VIRKNING_MIN * 60, kilde)


def _vakt_vurder(x: List[float], dt: float, enhet: str) -> Dict[str, Any]:
    """One series, looked at over the last 20 minutes, 40 minutes and all there is,
    each cut to about 240 samples; the window that shows the swing best wins.
    A swing that began twenty minutes ago would drown in two hours of calm."""
    n = len(x)
    ingen: Dict[str, Any] = {"score": 0, "periode_s": None, "amplitude": 0.0, "sykluser": 0.0, "dom": "nei"}
    if n < 16:
        return ingen
    snitt = sum(x) / n
    if max(x) - min(x) < max(0.05, 0.002 * abs(snitt)):
        return ingen                                        # flat: nothing to find
    beste = None
    for min_ in (20, 40, 120):
        m = min(n, int(min_ * 60 / dt))
        k = max(1, int(round(max(dt, m * dt / 240.0) / dt)))
        seg = _ned(x[-m:], k)
        r = _pend_serie(seg, dt * k, enhet)
        if beste is None or r["score"] >= beste["score"]:
            beste = r
        if m == n:
            break
    r = beste or ingen
    if r["dom"] != "nei" and r["periode_s"]:
        k = max(1, int(round(n / 360.0)))
        xx = _ned(x, k)
        i = _pend_oppstart(xx, dt * k, r["periode_s"])
        if i is not None:
            r["siden_s"] = round((len(xx) - i) * dt * k)
    return r


def _vakt_bygg(minutter: int):
    """The recorded numeric points as even series for the analysis: each value stands until the next, but not over a stretch where nothing
    was read. A device that fell out with its valve at 100 % was said to have an actuator with no effect, for both stood still ever after."""
    nu = time.time()
    fra = nu - max(1, min(VAKT_MIN, minutter)) * 60
    serier: Dict[str, List[Optional[float]]] = {}
    kilde: Dict[str, Any] = {}
    for p in VAKT["punkter"].values():
        t, v = list(p["t"]), list(p["v"])
        if not t or any(isinstance(x, str) for x in v):
            continue
        navn = (p["navn"] or p["objid"]) + (f" ({p['enhet']})" if p["enhet"] else "")
        if navn in serier:
            navn += f" @{p['address']}"
        # From the first reading there is, not from the start of the window: a
        # stretch of made-up constant before it would only dilute the swing.
        start = max(fra, t[0])
        n = int((nu - start) // VAKT_SEK) + 1
        ut: List[Optional[float]] = []
        j, siste = 0, None
        for i in range(n):
            tt = start + i * VAKT_SEK
            while j < len(t) and t[j] <= tt:
                siste = v[j]
                j += 1
            ut.append(siste if j and tt - t[j - 1] <= VAKT_HULL else None)
        serier[navn] = ut
        kilde[navn] = (p["address"], p["objid"])
    return serier, nu, kilde


def _vakt_pendling(minutter: int) -> Dict[str, Any]:
    serier, nu, _kilde = _vakt_bygg(minutter)
    res = _pend_analyser(serier, VAKT_SEK, vurder=_vakt_vurder)
    for r in res.get("serier", []):
        if r.get("siden_s"):
            r["siden_t"] = round(nu - r["siden_s"], 1)
    res["nu"] = nu
    return res


def _vakt_analyse() -> None:
    """Every five minutes: which of the followed points are hunting, and since when."""
    VAKT["sist_analyse"] = time.time()
    try:
        VAKT["sykluser"] = _vakt_sykluser()
    except Exception:
        _feil("_vakt_analyse")
        VAKT["sykluser"] = []
    try:
        VAKT["virkning"] = _vakt_virkning()
    except Exception:
        _feil("_vakt_analyse")
        VAKT["virkning"] = []
    try:
        res = _vakt_pendling(VAKT_MIN)
    except Exception:
        _feil("_vakt_analyse")
        return
    leses = {(p["navn"] or p["objid"]) + (f" ({p['enhet']})" if p["enhet"] else "") for p in VAKT["punkter"].values() if _vakt_leses(p)}
    par = {p["maling"] for p in res.get("par", []) if p["dom"] in ("sloyfe", "ulik")} | \
          {p["padrag"] for p in res.get("par", []) if p["dom"] in ("sloyfe", "ulik")}
    VAKT["varsler"] = [
        {"navn": r["navn"], "enhet": r["enhet"], "periode_s": r["periode_s"], "amplitude": r["amplitude"],
         "score": r["score"], "siden_t": r.get("siden_t"), "par": r["navn"] in par}
        for r in res.get("serier", []) if r["dom"] == "pendler" and r["navn"].split(" @")[0] in leses]


async def _vakt_lokke() -> None:
    while True:
        t0 = time.time()
        try:
            if VAKT["punkter"]:
                await _vakt_les()
                if time.time() - VAKT["sist_lagret"] > 60:
                    _vakt_lagre()
                if time.time() - VAKT["sist_analyse"] > 300:
                    await asyncio.get_event_loop().run_in_executor(None, _vakt_analyse)
        except Exception:
            _feil("_vakt_lokke")
            pass
        await asyncio.sleep(max(0.5, VAKT_SEK - (time.time() - t0)))


# The loop only holds a weak reference to a task, so one that nobody keeps can be collected in the middle of its
# work and simply stop. The background loops are kept here for as long as the server runs.
BAKGRUNN: List[Any] = []


@app.on_event("startup")
async def _start_vakt() -> None:
    _vakt_last()
    BAKGRUNN.append(asyncio.get_running_loop().create_task(_vakt_lokke()))


class VaktPunkt(BaseModel):
    address: str
    objid: str
    navn: str = ""
    enhet: str = ""
    lav: Optional[float] = None      # lower limit, if the user set one
    hoy: Optional[float] = None      # upper limit
    paa: Optional[float] = None      # minutes it may stay on
    stille: Optional[float] = None   # minutes it may stay unread
    fart: Optional[float] = None     # how much it may change in a minute (in its own unit)
    instans: Optional[int] = None    # which device it is on


class VaktSett(BaseModel):
    punkter: List[VaktPunkt]


class VaktMinutter(BaseModel):
    minutter: int = 120


@app.get("/api/vakt")
def vakt_status():
    p = VAKT["punkter"]
    eldste = min((x["t"][0] for x in p.values() if x["t"]), default=None)
    return {"status": "done", "punkter": len(p), "sek": VAKT_SEK, "eldste": eldste, "bom": VAKT["bom"],
            "lagret": VAKT["lagret"], "varsler": VAKT["varsler"], "aktiv": state["app"] is not None and bool(p),
            "sykluser": VAKT["sykluser"], "hendelser": list(VAKT["hendelser"]),
            "virkning": VAKT["virkning"],
            "grenser": sum(1 for x in p.values() if any(x.get(k) is not None for k in ("lav", "hoy", "paa", "stille", "fart")))}


@app.post("/api/vakt/sett")
async def vakt_sett(body: VaktSett):
    """The points to follow: the page's watch list. Those already followed keep what
    they have recorded; points taken off the list lose it."""
    nye: Dict[str, Dict[str, Any]] = {}
    for q in body.punkter[:VAKT_MAKS]:
        k = _vakt_nokkel(q.address, q.objid)
        p = VAKT["punkter"].get(k)
        if p is None or (q.instans is not None and p.get("instans") not in (None, q.instans)):      # the same address in another plant is another point
            p = _vakt_ny(q.address, q.objid, q.navn, q.enhet)
        p["instans"] = q.instans if q.instans is not None else p.get("instans")
        p["navn"], p["enhet"] = q.navn or p["navn"] or q.objid, q.enhet
        if tuple(p.get(k) for k in ("lav", "hoy", "paa", "stille", "fart")) != (q.lav, q.hoy, q.paa, q.stille, q.fart):
            p["lav"], p["hoy"], p["paa"], p["stille"], p["fart"] = q.lav, q.hoy, q.paa, q.stille, q.fart
            p["regler"], p["paa_siden"] = {}, None
        nye[k] = p
    VAKT["punkter"] = nye
    if not VAKT["start"]:
        VAKT["start"] = time.time()
    if not nye:
        VAKT["varsler"] = []
    _vakt_lagre()
    return {"status": "done", "punkter": len(nye)}


@app.post("/api/vakt/serier")
async def vakt_serier(body: VaktMinutter):
    nu = time.time()
    fra = nu - max(1, min(VAKT_MIN, body.minutter)) * 60
    ut = []
    for p in VAKT["punkter"].values():
        t, v = list(p["t"]), list(p["v"])
        i = bisect.bisect_left(t, fra)
        ut.append({"address": p["address"], "objid": p["objid"], "navn": p["navn"], "enhet": p["enhet"],
                   "t": t[i:], "v": v[i:]})
    return {"status": "done", "nu": nu, "sek": VAKT_SEK, "serier": ut}


@app.post("/api/vakt/pendling")
async def vakt_pendling(body: VaktMinutter):
    res = await asyncio.get_event_loop().run_in_executor(None, _vakt_pendling, body.minutter)
    if not res.get("serier"):
        return {"status": "error", "error": t("For få målinger til å si noe ennå", "Too few readings to say anything yet")}
    return res


@app.post("/api/vakt/virkning")
async def vakt_virkning_na():
    VAKT["virkning"] = await asyncio.get_event_loop().run_in_executor(None, _vakt_virkning)
    return {"status": "done", "virkning": VAKT["virkning"]}


@app.post("/api/vakt/sykluser")
async def vakt_sykluser_na():
    """Worked out now rather than at the next five-minute round."""
    VAKT["sykluser"] = await asyncio.get_event_loop().run_in_executor(None, _vakt_sykluser)
    return {"status": "done", "sykluser": VAKT["sykluser"]}


@app.post("/api/vakt/lagre")
async def vakt_lagre_na():
    _vakt_lagre()
    return {"status": "done", "lagret": VAKT["lagret"]}


@app.post("/api/vakt/eksport")
async def vakt_eksport(body: VaktMinutter):
    """The last stretch as a recording file, so it can be opened in Excel or put
    through "look for hunting" like any other."""
    nu = time.time()
    fra = nu - max(1, min(VAKT_MIN, body.minutter)) * 60
    punkter = [p for p in VAKT["punkter"].values() if len(p["t"])]
    if not punkter:
        return {"status": "error", "error": t("Ingenting er tatt opp ennå", "Nothing has been recorded yet")}
    navn = _opptak_hode([(p["navn"] or p["objid"], p["enhet"] or "", p["address"]) for p in punkter])
    OPPTAK_DIR.mkdir(parents=True, exist_ok=True)
    fil = OPPTAK_DIR / f"opptak-bakover-{time.strftime('%Y%m%d-%H%M%S')}.csv"
    start = max(fra, min(p["t"][0] for p in punkter))
    rader = 0
    with open(fil, "w", encoding="utf-8", newline="") as f:
        f.write("﻿" + ";".join([t("Tid", "Time")] + navn) + "\r\n")
        pek = [0] * len(punkter)
        siste: List[Any] = [None] * len(punkter)
        tt = start
        while tt <= nu:
            celler = []
            for i, p in enumerate(punkter):
                t_, v_ = p["t"], p["v"]
                while pek[i] < len(t_) and t_[pek[i]] <= tt:
                    siste[i] = v_[pek[i]]
                    pek[i] += 1
                celler.append(_opptak_celle(siste[i]))
            f.write(";".join([time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(tt))] + celler) + "\r\n")
            rader += 1
            tt += VAKT_SEK
    return {"status": "done", "fil": str(fil), "rader": rader}


# ----------------------------------------------------------------- simulator
# A scanned site, run as BACnet devices on this PC (nabe_sim.py, a process of its
# own so a crash there cannot take the server with it). It is for practice,
# demonstrations and for testing without a VPN. Everything stays on 127.0.0.x.
SIM_DIR = DATA_DIR / "sim"
_SIM_FIL = re.compile(r"^[A-Za-z0-9_.-]+\.json$")


def _sim_kjorer() -> bool:
    p = SIM["proc"]
    return p is not None and p.poll() is None


def _sim_adresse(adresse) -> bool:
    """Is this address one of the simulated devices that are running now?"""
    return _sim_kjorer() and any(e.get("address") == str(adresse) for e in SIM["enheter"])


def _sim_kort() -> Dict[str, Any]:
    if not _sim_kjorer():
        return {"kjorer": False}
    return {"kjorer": True, "navn": SIM["navn"], "omrade": SIM["omrade"], "enheter": SIM["enheter"],
            "start": SIM["start"], "fil": SIM["fil"]}


def _sim_stopp() -> None:
    p = SIM["proc"]
    if p is not None and p.poll() is None:
        p.terminate()
        try:
            p.wait(5)
        except subprocess.TimeoutExpired:
            p.kill()
    SIM.update(proc=None, fil="", navn="", enheter=[], omrade="", start=0.0)


atexit.register(_sim_stopp)


class SimEnhet(BaseModel):
    address: str
    device_instance: int
    object_name: Optional[str] = None
    vendor_name: Optional[str] = None
    vendor_id: Optional[int] = None
    punkter: List[Dict[str, Any]] = []


class SimStart(BaseModel):
    navn: str = ""
    enheter: List[SimEnhet] = []
    fil: Optional[str] = None          # a saved simulation to start again
    pendling: bool = False             # let each RT/SB loop swing
    periode: float = 120.0             # seconds per swing
    fra: int = 2                       # first 127.0.0.x
    nett: Optional[str] = None         # an adapter address: answer on that network instead
    port: int = 47809                  # first UDP port there
    instans_pluss: int = 0             # added to every device instance


class SimStyr(BaseModel):
    fart: Optional[float] = None
    ute: Optional[float] = None
    ute_auto: bool = False
    address: Optional[str] = None
    objid: Optional[str] = None
    punkt: Optional[Dict[str, Any]] = None     # None or {} takes the point back to normal


SIM_PROFILER = ("fast", "sinus", "rampe", "sprang", "ute", "utekomp")


def _sim_styr_fil() -> Optional[Path]:
    return (SIM_DIR / SIM["fil"]).with_suffix(".styr") if _sim_kjorer() and SIM["fil"] else None


def _sim_styr() -> Dict[str, Any]:
    f = _sim_styr_fil()
    try:
        return json.loads(f.read_text(encoding="utf-8")) if f else {}
    except (OSError, ValueError):
        return {}


@app.post("/api/sim/styr")
async def sim_styr(body: SimStyr):
    f = _sim_styr_fil()
    if f is None:
        return {"status": "error", "error": t("Simulatoren går ikke", "The simulator is not running")}
    s = _sim_styr()
    if body.fart is not None:
        s["fart"] = min(max(body.fart, 1.0), 60.0)
    if body.ute is not None:
        s["ute"] = min(max(body.ute, -60.0), 60.0)
    if body.ute_auto:
        s.pop("ute", None)
    if body.address and body.objid:
        if not _sim_adresse(body.address):
            return {"status": "error", "error": t("Det er ikke en simulert enhet", "That is not a simulated device")}
        punkter = s.setdefault("punkter", {})
        p = body.punkt or {}
        ren: Dict[str, Any] = {}
        try:
            if p.get("profil") in SIM_PROFILER:
                ren["profil"] = p["profil"]
                for k in ("verdi", "min", "maks", "periode"):
                    if p.get(k) is not None:
                        ren[k] = float(p[k])
                if p.get("kurve"):
                    ren["kurve"] = [[float(a), float(b)] for a, b in list(p["kurve"])[:12]]
        except (TypeError, ValueError):
            return {"status": "error", "error": t("Ugyldig tall i profilen", "Invalid number in the profile")}
        if p.get("tilstand") in ("alarm", "feil"):
            ren["tilstand"] = p["tilstand"]
        nokkel = f"{body.address}|{body.objid}"
        if ren:
            punkter[nokkel] = ren
        else:
            punkter.pop(nokkel, None)
    tmp = f.with_suffix(".styr-ny")
    tmp.write_text(json.dumps(s), encoding="utf-8")
    for forsok in range(5):
        try:
            os.replace(tmp, f)
            break
        except OSError:
            # The simulator is reading it just now.
            await asyncio.sleep(0.1)
    return {"status": "done", "styr": s}


def _sim_fil(navn: str) -> Optional[Path]:
    if not _SIM_FIL.match(navn or ""):
        return None
    f = SIM_DIR / navn
    return f if f.is_file() else None


@app.get("/api/sim")
def sim_status():
    filer = []
    if SIM_DIR.is_dir():
        for f in sorted(SIM_DIR.glob("sim-*.json"), reverse=True)[:30]:
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            filer.append({"fil": f.name, "navn": d.get("navn") or "", "t": d.get("opprettet"),
                          "enheter": len(d.get("enheter") or []),
                          "punkter": sum(len(e.get("punkter") or []) for e in d.get("enheter") or [])})
    return {"status": "done", **_sim_kort(), "filer": filer, "styr": _sim_styr()}


@app.post("/api/sim/start")
async def sim_start(body: SimStart):
    if _sim_kjorer():
        return {"status": "error", "error": t("Simulatoren går allerede. Stopp den først.",
                                              "The simulator is already running. Stop it first.")}
    SIM_DIR.mkdir(parents=True, exist_ok=True)
    if body.fil:
        fil = _sim_fil(body.fil)
        if fil is None:
            return {"status": "error", "error": t("Fant ikke simuleringen", "Simulation not found")}
        try:
            snap = json.loads(fil.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {"status": "error", "error": t("Simuleringen lar seg ikke lese. Lag den på nytt.", "The simulation cannot be read. Make it again.")}
    else:
        if not body.enheter:
            return {"status": "error", "error": t("Ingen enheter å simulere", "No devices to simulate")}
        if len(body.enheter) > 200:
            return {"status": "error", "error": t("Maks 200 enheter", "At most 200 devices")}
        snap = {"versjon": 1, "navn": body.navn or body.enheter[0].object_name or "",
                "opprettet": time.time(), "enheter": [e.dict() for e in body.enheter]}
        fil = SIM_DIR / f"sim-{time.strftime('%Y%m%d-%H%M%S')}.json"
        fil.write_text(json.dumps(snap, ensure_ascii=False), encoding="utf-8")
    fra = max(2, min(240, body.fra))
    klar = fil.with_suffix(".klar")
    klar.unlink(missing_ok=True)
    fil.with_suffix(".styr").unlink(missing_ok=True)
    ekstra = []
    if body.nett:
        kortet = next((e for e in list_interfaces() if e["ip"] == body.nett and not str(e["ip"]).startswith("127.")), None)
        if kortet is None:
            return {"status": "error", "error": t("Fant ikke nettverkskortet", "Network adapter not found")}
        maske = str(kortet.get("cidr") or "").rsplit("/", 1)[-1]
        antall = len(snap.get("enheter") or [])
        if body.port < 1024 or body.port + antall > 65535 or body.port <= BACNET_PORT < body.port + antall:
            return {"status": "error", "error": t(f"Velg en port over 1023 som ikke dekker {BACNET_PORT}, som NABE bruker selv",
                                                  f"Choose a port above 1023 that does not cover {BACNET_PORT}, which NABE itself uses")}
        ekstra = [f"--nett={body.nett}/{maske if maske.isdigit() else 24}", f"--port={body.port}",
                  f"--pluss={max(0, min(body.instans_pluss, 4000000))}"]
    logg = fil.with_suffix(".log")
    kmd = [sys.executable, "-s", str(Path(__file__).parent / "nabe_sim.py"), str(fil), f"--fra={fra}",
           f"--periode={max(5.0, body.periode)}", f"--eier={os.getpid()}"] + (["--pendling"] if body.pendling else []) + ekstra
    with open(logg, "w", encoding="utf-8") as lf:
        proc = subprocess.Popen(kmd, stdout=lf, stderr=subprocess.STDOUT, cwd=str(Path(__file__).parent),
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    for _ in range(100):
        await asyncio.sleep(0.15)
        if klar.exists() or proc.poll() is not None:
            break
    if not klar.exists():
        feil = ""
        try:
            feil = logg.read_text(encoding="utf-8")[-400:]
        except OSError:
            pass
        if proc.poll() is None:
            proc.terminate()
        return {"status": "error", "error": t("Simulatoren kom ikke i gang. ", "The simulator did not start. ") + feil}
    kart = json.loads(klar.read_text(encoding="utf-8")).get("enheter") or []
    siste = fra + len(kart) - 1
    omrade = f"127.0.0.{fra}" if len(kart) == 1 else f"127.0.0.{fra}-{siste}"
    if body.nett:
        omrade = ", ".join(e["address"] for e in kart[:3]) + ("…" if len(kart) > 3 else "")
    SIM.update(proc=proc, fil=fil.name, navn=snap.get("navn") or "", enheter=kart, start=time.time(), omrade=omrade)
    return {"status": "done", **_sim_kort()}


@app.post("/api/sim/stopp")
async def sim_stopp():
    _sim_stopp()
    # An adapter stack on the loopback is of no use without the simulator behind it.
    if "127.0.0.1" in POOL and not TILLAT_LOOPBACK:
        _close_app("127.0.0.1")
    return {"status": "done"}


class SimSlett(BaseModel):
    fil: str


@app.post("/api/sim/slett")
async def sim_slett(body: SimSlett):
    f = _sim_fil(body.fil)
    if f is None or (_sim_kjorer() and SIM["fil"] == body.fil):
        return {"status": "error", "error": t("Kan ikke slette den", "Cannot delete it")}
    # A simulator that has just stopped may still hold its log for a moment on Windows: ask again before giving up
    for ext in (".json", ".klar", ".log", ".styr"):
        for forsok in range(6):
            try:
                f.with_suffix(ext).unlink(missing_ok=True)
                break
            except OSError as e:
                if forsok == 5:
                    return {"status": "error", "error": str(e)}
                await asyncio.sleep(0.3)
    return {"status": "done"}


# ---------------------------------------------------------------------- COV
# Live values by subscription where the device allows it. The page keeps
# asking /api/poll as before; behind it, a point that accepted a COV
# subscription is answered from what the device last pushed, and only the
# rest are read over the wire. On a VPN that is most of the traffic gone.
COV: Dict[tuple, Dict[str, Any]] = {}
COV_IKKE_FOR = 600.0          # a refusal is not asked again for ten minutes
COV_STILLE = 90.0             # unpolled this long: the subscription is dropped
COV_LEVETID = float(_env("COV_LIFETIME", "300") or 300)
COV_FORSTE = min(10.0, COV_LEVETID / 2)     # a renewal is answered with a first notification
COV_PAA_NYTT = float(_env("COV_PAA_NYTT", "60") or 60)   # wait before subscribing again
COV_FERSK = float(_env("COV_FERSK", "20") or 20)         # nothing pushed for this long, and the value is read as well
COV_SEM: Dict[str, asyncio.Semaphore] = {}


class _CovStille(Exception):
    """The device stopped pushing: poll the point, subscribe again later."""


class _CovPoll(Exception):
    """The device never pushes, but nothing is wrong: poll without a warning."""


def _cov_likt(a: Any, b: Any, tol: Optional[float]) -> bool:
    tall = (int, float)
    if isinstance(a, tall) and isinstance(b, tall) and not isinstance(a, bool) and not isinstance(b, bool):
        return abs(a - b) <= (tol if tol and tol > 0 else max(1e-6, abs(b) * 1e-3))
    return a == b


async def _cov_kryss(bacnet_app, ip: str, oid: str):
    """One ordinary read of the point and its COV increment, to tell a quiet
    point from a subscription the device has forgotten. None if it failed."""
    sem = COV_SEM.setdefault(ip, asyncio.Semaphore(2))
    async with sem:
        try:
            r = await bc._rpm_chunk(bacnet_app, device_address(ip), [oid],
                                    ["present-value", "cov-increment"], 5.0)
        except bc.COMM_ERRORS:
            return None
    egne = next(iter((r or {}).values()), None)
    if not egne:
        return None
    pv = egne.get("present-value", egne.get("presentValue"))
    if pv is None or bc.is_error(pv):
        return None
    tol = None
    inc = egne.get("cov-increment", egne.get("covIncrement"))
    if inc is not None and not bc.is_error(inc):
        try:
            tol = float(bc.serialize(inc))
        except (TypeError, ValueError):
            tol = None
    # The same way as the notification is read, or a counter with a scale and a text would look like two values.
    return bc.skaler(device_address(ip), oid, bc.verdi(pv)), tol


def _cov_stille(c: Dict[str, Any]) -> None:
    c["har"] = False
    if c.get("status") != "stille":
        c["stille_siden"] = time.time()
    c["status"] = "stille"
    raise _CovStille()


def _cov_ikke_skjult_fornyelse(scm) -> None:
    """bacpypes3 renews in a task nobody waits for, so a failed renewal
    vanishes. NABE renews itself and sees the failure."""
    h = getattr(scm, "refresh_subscription_handle", None)
    if h:
        h.cancel()


async def _cov_okt(bacnet_app, ip: str, oid: str, c: Dict[str, Any]) -> None:
    # An ObjectIdentifier, not the text: bacpypes3 compares what a notification
    # names with this, and "analog-input,1" never equals it, so every
    # notification used to be dropped as unknown.
    async with bacnet_app.change_of_value(
            device_address(ip), ObjectIdentifier(oid), issue_confirmed_notifications=False,
            lifetime=int(COV_LEVETID)) as scm:
        c["ok"] = True
        _cov_ikke_skjult_fornyelse(scm)
        venter, bom = True, 0
        naa = time.time()
        forste = naa + COV_FORSTE
        forny = naa + COV_LEVETID * random.uniform(0.75, 0.85)
        while True:
            frist = forste if venter else forny
            try:
                prop, verdi = await asyncio.wait_for(scm.get_value(), max(0.1, frist - time.time()))
            except asyncio.TimeoutError:
                if venter:
                    # A renewal should have been answered by now.
                    if c.get("status") == "stille":
                        venter = False          # still unproven: keep polling it
                        continue
                    k = await _cov_kryss(bacnet_app, ip, oid)
                    if k is None:
                        _cov_stille(c)
                    if c.get("har") and not _cov_likt(c["verdi"], k[0], k[1]):
                        _cov_stille(c)
                    # Same value: a quiet point, not a dead subscription.
                    c["verdi"], c["har"], c["sett"], c["ink"] = k[0], True, time.time(), k[1]
                    bom += 1
                    if bom >= 3:
                        raise _CovPoll()
                    venter = False
                else:
                    try:
                        await asyncio.wait_for(scm.refresh_subscription(), 6.0)
                    except bc.COMM_ERRORS:
                        _cov_stille(c)
                    _cov_ikke_skjult_fornyelse(scm)
                    venter = True
                    naa = time.time()
                    forste = naa + COV_FORSTE
                    forny = naa + COV_LEVETID * random.uniform(0.75, 0.85)
                continue
            if str(prop) in ("present-value", "presentValue"):
                c["verdi"] = c["meldt"] = bc.skaler(device_address(ip), oid, bc.verdi(verdi))
                c["har"] = True
                c["sist_varsel"] = c["sett"] = time.time()
                c["status"], c["bommet"] = "ok", 0
                venter, bom = False, 0


async def _cov_lytt(bacnet_app, ip: str, oid: str, c: Dict[str, Any]):
    try:
        while True:
            try:
                await _cov_okt(bacnet_app, ip, oid, c)
            except _CovStille:
                pass
            except _CovPoll:
                c["ok"], c["har"], c["status"] = False, False, "poll"
                c["feilet"] = time.time()
                return
            except asyncio.CancelledError:
                raise
            # COMM_ERRORS, ikke Exception: avslag og tidsavbrudd fra BACnet er BaseException.
            except bc.COMM_ERRORS:
                if c.get("status") != "stille":
                    c["ok"], c["har"] = False, False
                    c["feilet"] = time.time()
                    return
            await asyncio.sleep(COV_PAA_NYTT)
    finally:
        # Ingen som lytter: verdien skal aldri stå igjen som om den var fersk.
        if c.get("ok"):
            c["ok"], c["har"], c["feilet"] = False, False, time.time()
        c["task"] = None


def _cov_del(bacnet_app, ip: str, objids: List[str]):
    naa = time.time()
    fra_cov: Dict[str, Any] = {}
    les: List[str] = []
    for oid in objids:
        k = (ip, oid)
        c = COV.get(k)
        if c is None or (not c.get("ok") and naa - c.get("feilet", 0) > COV_IKKE_FOR and not c.get("task")):
            COV[k] = c = {"ok": False, "verdi": None, "sist_spurt": naa, "status": "ny", "app": bacnet_app}
            c["task"] = asyncio.ensure_future(_cov_lytt(bacnet_app, ip, oid, c))
        c["sist_spurt"] = naa
        if c.get("ok") and c.get("har") and c.get("status") != "stille":
            fra_cov[oid] = c["verdi"]
        else:
            les.append(oid)
    for k, c in list(COV.items()):
        if naa - c.get("sist_spurt", 0) > COV_STILLE:
            t = c.get("task")
            if t:
                t.cancel()
            COV.pop(k, None)
    return fra_cov, les


async def _cov_se_over(bacnet_app, ip: str, fra_cov: Dict[str, Any]) -> Dict[str, Any]:
    """
    The pushed values, seen to. A notification that is lost on the way is never sent again, and a device that has been switched off pushes
    nothing at all: the last value stood as if it were fresh until the subscription was renewed, up to four minutes. So the ones that
    nobody has confirmed for a while are read, twenty in one question and the oldest first.
    Returns those that can be vouched for. When the device gives no answer, none of the old ones can.
    """
    naa = time.time()
    gamle = sorted((c.get("sett", 0.0), o) for o in fra_cov if (c := COV.get((ip, o))) is not None and naa - c.get("sett", 0.0) > COV_FERSK)
    if not gamle:
        return fra_cov
    addr, t0 = device_address(ip), time.time()
    lest = await bc.poll_values(bacnet_app, addr, [o for _t, o in gamle[:20]])
    if bc.taus(addr):
        for _t, o in gamle:
            if (c := COV.get((ip, o))) is not None:
                c["har"] = False                       # read like any other, until the device speaks again
        borte = {o for _t, o in gamle}
        return {o: v for o, v in fra_cov.items() if o not in borte}
    ut = dict(fra_cov)
    for o, v in lest.items():
        c = COV.get((ip, o))
        if c is None or v is None or c.get("sist_varsel", 0.0) >= t0:
            continue                                   # it was pushed while the question was on its way, and that is the newer of the two
        if not _cov_likt(v, c.get("meldt", c["verdi"]), c.get("ink")):
            if "ink" not in c and isinstance(v, (int, float)) and not isinstance(v, bool):
                k = await _cov_kryss(bacnet_app, ip, o)            # how much it is to move before the device says so
                c["ink"] = k[1] if k else None
            if not _cov_likt(v, c.get("meldt", c["verdi"]), c.get("ink")):
                # It should have said so. Once is a message that was lost. Twice, and it is not to be trusted to speak: then it is asked.
                c["meldt"], c["bommet"] = v, c.get("bommet", 0) + 1
                c["har"] = c["har"] and c["bommet"] < 2
        c["verdi"], c["sett"] = v, time.time()
        ut[o] = v
    return ut


def _cov_glem(ip: str, objid: str) -> None:
    """After a write the stored value may be out of date, and not every device
    pushes when a release changes it back. Read it until it pushes again."""
    c = COV.get((ip, objid))
    if c:
        c["har"] = False


def _cov_stille_i(targets: Dict[str, List[str]]) -> Dict[str, List[str]]:
    ut: Dict[str, List[str]] = {}
    for ip, oids in targets.items():
        lst = [o for o in oids if (COV.get((ip, o)) or {}).get("status") == "stille"]
        if lst:
            ut[ip] = lst
    return ut


def _cov_stopp_for(bacnet_app) -> None:
    """Stop what is watched through one adapter's stack, when it is closed."""
    for k, c in list(COV.items()):
        if c.get("app") is bacnet_app:
            t = c.get("task")
            if t:
                t.cancel()
            COV.pop(k, None)


def _cov_stopp_alle() -> None:
    for c in COV.values():
        t = c.get("task")
        if t:
            t.cancel()
    COV.clear()


# ------------------------------------------------------------ traffic log
# Every BACnet request NABE sends and what came back, newest last. It lives in
# memory only and is never written or sent anywhere: it is there so a slow or
# silent controller can be seen for what it is, with times and error codes,
# instead of guessed at. Values written are not recorded.
TRAFIKK_MAKS = int(_env("TRAFIKK_MAKS", "5000") or 5000)
TRAFIKK: "collections.deque" = collections.deque(maxlen=TRAFIKK_MAKS)
_TRAFIKK_SEQ = [0]


# ----------------------------------------------------------------- who answers, followed over time
# The account is kept in nabe_kontakt. Every answer in the traffic log goes into it, and a device that has been left alone for a
# while is asked for its state: one small read, nothing is written. Followed as long as it is open in NABE.
KONTAKT = nabe_kontakt.Kontakt(DATA_DIR)


class KontaktEnhet(BaseModel):
    adr: str
    navn: str = ""
    instans: Optional[int] = None
    gruppe: str = ""
    nett: str = ""


class KontaktBody(BaseModel):
    enheter: List[KontaktEnhet]


def _kontakt_kort(adr: str) -> str:
    p = nm.parse_any(adr) if adr[:3] in ("mb:", "mr:", "ms:") else None
    vert = (p or {}).get("host") or (nmu.tolk_adresse(adr) or {}).get("vert") or (nkx.parse_address(adr) or ("",))[0] if adr.startswith(IKKE_BACNET) else adr
    try:
        return str(_adapter_for(vert) or "") if vert else ""
    except Exception:
        return ""


@app.post("/api/kontakt/folg")
async def kontakt_folg(body: KontaktBody, request: Request):
    """The devices that are open now, with the plant and the network each belongs to."""
    VINDUER.sett("kontakt", _vindu(request), [{"adr": e.adr, "navn": e.navn[:120], "instans": e.instans, "gruppe": e.gruppe, "nett": e.nett, "kort": _kontakt_kort(e.adr),
                   "hvile": 1800 if e.adr.startswith("mu:") else 90 if e.adr.startswith(IKKE_BACNET) else 0} for e in body.enheter[:4000]])
    KONTAKT.folg(VINDUER.alle("kontakt"), time.time())
    return {"status": "done", "fulgt": len(KONTAKT.fulgt)}


@app.get("/api/kontakt")
async def kontakt(request: Request, etter: int = 0):
    """Which of them answer now, what those that do not have in common, and what has happened since the event numbered `etter`."""
    naa, v = time.time(), _vindu(request)
    ut = {"enheter": KONTAKT.status(naa), "samlet": KONTAKT.samlet(naa), "ujevne": KONTAKT.ujevne(naa), "logg": [x for x in KONTAKT.logg if x["nr"] > etter][-200:]}
    if v:                                       # what another window has open is not this one's business
        l = VINDUER.mitt("kontakt", v) or []
        har, steder = {x["adr"] for x in l}, {x["gruppe"] for x in l}
        ut = {"enheter": {a: x for a, x in ut["enheter"].items() if a in har}, **{k: [x for x in ut[k] if har & set(x["enheter"])] for k in ("samlet", "ujevne")},
              "logg": [x for x in ut["logg"] if (x["adr"] in har if x["adr"] else x["gruppe"] in steder)]}
    return {"status": "done", "t": round(naa, 1), **ut}


@app.get("/api/kontakt/historie")
async def kontakt_historie(min: int = 60, adr: str = ""):
    """One sign a minute for each device, oldest first: 0 not known, 1 answered, 2 some questions fell, 3 no answer."""
    naa = time.time()
    ut = {"status": "done", **KONTAKT.historie(naa, min)}
    if adr:
        ut["enheter"] = {adr: ut["enheter"].get(adr, "")}
        ut["ms"] = KONTAKT.tider(adr, naa, min)
    return ut


async def _kontakt_spor(adr: str) -> None:
    i = KONTAKT.fulgt.get(adr) or {}
    t0 = time.perf_counter()
    if adr.startswith("mu:"):
        try:
            await _mu_les(adr)                         # every half hour, and what it says is kept
        except Exception:
            pass
        return
    if adr.startswith("kx:"):
        p = nkx.parse_address(adr)
        KONTAKT.noter(adr, bool(p and await nkx.describe_hosts([p[0]], p[1], 2.0)), (time.perf_counter() - t0) * 1000, time.time())
        return
    if adr[:3] in ("mb:", "mr:", "ms:"):
        p = nm.parse_any(adr)
        if not p or adr.startswith("ms:"):
            return                                     # a serial line is only listened to when somebody reads on it
        # A bus coupler has three connections, and the first of them is the only one that may write. It is the controller's, and is not taken to say hello.
        if INNEBYGD.kort_besok(adr) and await _ping_one(p["host"], 1200, asyncio.Semaphore(1)):
            KONTAKT.noter(adr, True, (time.perf_counter() - t0) * 1000, time.time())
            return
        var = _MB_KLIENTER.get(p["key"])
        alene = var is None or var._writer is None
        k = _mb_klient(p)
        try:
            await asyncio.wait_for(k.read_registers(p["unit"], "holding", 0, 1), 4)
            hort = True
        except nm.ModbusException as e:
            hort = e.code not in (10, 11)              # the gateway answers for a unit it can not reach
        except COMM_ERRORS:
            hort = False
        KONTAKT.noter(adr, hort, (time.perf_counter() - t0) * 1000, time.time())
        if alene and not k._lock.locked():
            await k.close()                            # opened for this one question: the gateway gets its connection back
        return
    a = await _app_for(adr)
    if a is None:
        return
    try:
        await asyncio.wait_for(a.read_property(device_address(adr), f"device,{4194303 if i.get('instans') is None else i['instans']}", "system-status"), 3.2)
    except COMM_ERRORS:
        pass                                           # the traffic log has noted how it went


async def _kontakt_annet(adr: str) -> None:
    """A device has gone quiet. Whether the box is dead or only its BACnet is the difference between a trip with a fuse and a trip with
    a laptop, so its address is asked who it is: the makers' own hello, and a ping. Nothing in it is read or changed."""
    p = nm.parse_any(adr) if adr[:3] in ("mb:", "mr:") else None
    vert = str((p or {}).get("host") or (nkx.parse_address(adr) or ("",))[0] if adr.startswith(IKKE_BACNET) else adr).split(":")[0]
    svar = "ingen"
    try:
        ipaddress.IPv4Address(vert)
    except ValueError:
        return
    try:
        l = (await asyncio.wait_for(nabe_annet.hvem([vert], str(kort_for(vert) or "0.0.0.0")), timeout=8)).get(vert) or []
        svar = l[0]["slag"] if l else "ping" if await _ping_one(vert, 1200, asyncio.Semaphore(1)) else "ingen"
    except (asyncio.TimeoutError, OSError):
        svar = "ping" if await _ping_one(vert, 1200, asyncio.Semaphore(1)) else "ingen"
    KONTAKT.funn(adr, svar, time.time())


async def _kontakt_lokke() -> None:
    oppgaver: set = set()
    n = 0
    while True:
        await asyncio.sleep(0.33)
        n += 1
        try:
            naa = time.time()
            for adr in KONTAKT.forfall(naa):
                o = asyncio.create_task(_kontakt_spor(adr))
                oppgaver.add(o)
                o.add_done_callback(oppgaver.discard)
            if n % 9 == 0:
                hos = KONTAKT.sjekk(naa)               # also keeps the account of what went together
                if hos:
                    o = asyncio.create_task(_kontakt_annet(hos))
                    oppgaver.add(o)
                    o.add_done_callback(oppgaver.discard)
            if n % 900 == 0:
                await asyncio.to_thread(KONTAKT.lagre, naa)
        except Exception:
            _feil("_kontakt_lokke")


@app.on_event("startup")
async def _start_kontakt() -> None:
    BAKGRUNN.append(asyncio.get_running_loop().create_task(_kontakt_lokke()))


@app.on_event("shutdown")
async def _stopp_kontakt() -> None:
    try:
        KONTAKT.lagre(time.time())
    except Exception:
        _feil("_stopp_kontakt")


# ----------------------------------------------------------------- the whole plant followed
# The account is kept in nabe_folg, and here is what asks the devices. Nothing is written, and nothing is read unless the front
# page or a phone has asked for it within the last minute.
nabe_folg.BASE = float(_env("FOLG_BASE", "") or nabe_folg.BASE)
FOLG = nabe_folg.Folg()
VINDUER = nabe_folg.Vinduer()


def _vindu(request: Request) -> str:
    """The window that asks. When another one turns out to be closed, what it had open is let go of."""
    v = request.headers.get("x-vindu", "")[:40]
    if VINDUER.hort(v, time.time()):
        KONTAKT.folg(VINDUER.alle("kontakt"), time.time())
        FOLG.sett([], VINDUER.alle("folg"), time.time())
    return v
HISTORIE = nabe_historie.Historie()             # what they were, from the same readings: nothing is asked for its sake
_UTEN_LISTE: Dict[str, int] = {}                # devices that keep no list of their own events: how often they were asked in vain


class FolgEnhet(BaseModel):
    adr: str
    navn: str = ""
    gruppe: str = ""
    instans: Optional[int] = None
    alder: float = 0.0                          # seconds since the page read it
    punkter: List[str] = []
    ord: Dict[str, Dict[str, Any]] = {}
    alarm: Dict[str, str] = {}
    summer: Dict[str, int] = {}                 # the alarms that are the sum of others, the widest at 0
    stille: Dict[str, List[Any]] = {}
    mistro: bool = False
    tvilling: bool = False
    verdi: Dict[str, Any] = {}
    flagg: Dict[str, List[str]] = {}


class FolgBody(BaseModel):
    enheter: List[FolgEnhet] = []
    alle: List[str] = []


@app.post("/api/folg/sett")
async def folg_sett(body: FolgBody, request: Request):
    """Which devices are open, and what to follow of those that have been read since last time."""
    naa = time.time()
    VINDUER.sett("folg", _vindu(request), body.alle[:4000])
    alle = VINDUER.alle("folg")
    for e in body.enheter:
        _KJENTE.pop((e.adr, e.instans), None)                # it has been read since: what its points were called before that is no longer the answer
    FOLG.sett([{**e.model_dump(), "t": naa - max(0.0, e.alder)} for e in body.enheter[:4000]], alle, naa)
    for e in body.enheter[:4000]:
        HISTORIE.kjenn(e.adr, e.instans, {o: str(x.get("name") or "") for o, x in list(e.ord.items())[:40]})
        HISTORIE.noter(e.adr, e.verdi, e.flagg, naa - max(0.0, e.alder), _hull(e.adr))
    HISTORIE.rydd(alle, naa)
    return {"status": "done", "fulgt": len(FOLG.enheter), "punkter": sum(len(e.punkter) for e in FOLG.enheter.values()), "nr": FOLG.nr}


def _hull(adr: str) -> float:
    """How long a value holds when nobody has read it again: three rounds, for one can be lost on the way."""
    e = FOLG.enheter.get(adr)
    return max(90.0, 3 * FOLG.mellom(e, FOLG.runde()) + 30.0) if e and e.punkter else 90.0


@app.get("/api/historie")
async def historie(min: float = 60.0, adr: str = ""):
    """What the open plant, or the one device `adr`, has been the last `min` minutes, packed (nabe_historie.pakk). It is what others have read. Nothing is asked of the devices."""
    naa = time.time()
    return Response(HISTORIE.pakk(max(HISTORIE.fra, naa - max(1.0, min) * 60), naa, [adr] if adr else list(FOLG.enheter)), media_type="application/octet-stream",
                    headers={"Cache-Control": "no-store", "Content-Encoding": "identity"})           # to this very PC: packing it tighter takes longer than sending it


@app.get("/api/historie/punkt")
async def historie_punkt(adr: str, o: str, min: float = 120.0, til: float = 0.0):
    """The curve of one point, or of several with a semicolon between them."""
    slutt = til or time.time()
    fra = slutt - max(1.0, min) * 60
    return {"status": "done", "fra": round(fra, 1), "til": round(slutt, 1), "start": round(HISTORIE.fra, 1), "serier": {x: s for x in o.split(";")[:12] if (s := HISTORIE.serie(adr, x, fra, slutt))}}


@app.get("/api/historie/skrevet")
async def historie_skrevet(min: float = 1440.0, adr: str = ""):
    """What was written from here and what was let go of again, as far back as the time line goes. Only what the devices took."""
    fra, aapne = max(HISTORIE.fra, time.time() - max(1.0, min) * 60), {adr} if adr else set(FOLG.enheter)
    return {"status": "done", "skrevet": [
        {"t": round(e["ts"], 1), "adr": e["address"], "o": e["objid"], "v": e.get("value"), "foer": e.get("before"), "pri": e.get("priority"), "slag": e["action"], **({"varig": True} if e.get("varig") else {})}
        for e in WRITE_LOG if e.get("ts", 0) >= fra and e.get("status") == "done" and e.get("address") in aapne
        and e.get("prop", "present-value") == "present-value" and e.get("action") in ("write", "release", "auto-release")]}


@app.get("/api/historie/foer")
async def historie_foer(adr: str, t: float, min: float = 10.0):
    """What else changed on a device in the last minutes before `t`."""
    return {"status": "done", "endret": HISTORIE.endringer(adr, t - max(0.5, min) * 60, t)}


@app.get("/api/folg")
async def folg(request: Request, etter: int = 0, rolig: int = 0):
    naa, v = time.time(), _vindu(request)
    mitt, ut = VINDUER.mitt("folg", v), FOLG.endret(etter, naa, bool(rolig))
    if v:                                       # one that is not known any more gets nothing, and tells what it has open once more
        har = set(mitt or ())
        ut.update({k: {a: x for a, x in ut[k].items() if a in har} for k in ("enheter", "verdier")})
    return {"status": "done", "t": round(naa, 1), **ut}


@app.get("/api/alarmer")
async def alarmer():
    """What stands in alarm in the plant that is open, what has gone again, and which of the devices do not answer."""
    naa = time.time()
    ut = FOLG.alarmer(naa)
    svarer = KONTAKT.status(naa)
    for e in ut["enheter"]:
        k = svarer.get(e["address"]) or {}
        e["svar"], e["svar_siden"] = k.get("s") or "ukjent", k.get("siden")
    for a in ut["alarmer"]:
        if not a.get("name"):
            # An object only the event list of the device tells about: what it is called stands in what is kept from before.
            a.update(_kjente_punkter(a["address"], FOLG.enheter[a["address"]].instans).get(a["objid"]) or {})
    return {"status": "done", "t": round(naa, 1), **ut}


@app.get("/api/punktsok")
async def punktsok(q: str = "", adr: str = ""):
    """Where in the plant that is open a point is, by any part of what it is called, or in the one device `adr`. Nothing is asked of the devices."""
    q, adr = q.strip()[:80], adr.strip()[:120]
    if len(q) < 2:
        return {"status": "done", "treff": [], "antall": 0}

    def let():
        hvor = [(adr, FOLG.enheter[adr].navn if adr in FOLG.enheter else adr, _instans_for(adr))] if adr else [(a, e.navn or a, e.instans) for a, e in list(FOLG.enheter.items()) if not e.tvilling]
        return nabe_folg.finn([(a, navn, {o: {**p, "instans": i} for o, p in _kjente_punkter(a, i).items()}) for a, navn, i in hvor], q)

    treff, antall = await asyncio.to_thread(let)
    return {"status": "done", "treff": treff, "antall": antall}


def _instans_for(adr: str) -> Optional[int]:
    e = FOLG.enheter.get(adr)
    if e:
        return e.instans
    return next((d.get("device_instance") for s in SITES.values() for d in s.get("enheter") or [] if d.get("address") == adr), None)


_KJENTE: Dict[Tuple[str, Optional[int]], Tuple[float, Dict[str, Dict[str, Any]]]] = {}


def _kjente_punkter(adr: str, instans: Optional[int]) -> Dict[str, Dict[str, Any]]:
    """What the points of a device are called, as it said the last time it was read. Nothing is asked of it."""
    h = _KJENTE.get((adr, instans))
    if h and time.time() - h[0] < 60:
        return h[1]
    felt = ("name", "description", "type", "units", "unit_symbol", "state_text", "writable", "sagt", "fnavn", "alarmkode", "tekst0")
    try:
        if adr[:3] in ("mb:", "mr:", "ms:"):
            punkter = [nm.point_record(p) for p in MODBUS_KART.points_for(adr)[0]] if MODBUS_KART.points_for(adr)[1] else []
        elif adr.startswith("kx:"):
            punkter = _knx_punkter(adr, None)
        elif adr.startswith("mu:"):
            punkter = nmu.punkter(_MU_LEST[adr]["telegram"], _mu_sprak()) if adr in _MU_LEST else []
        else:
            punkter = (PUNKTMINNE.hent(adr, instans) or {}).get("punkter") or []
            nf.merk(punkter)
    except Exception:
        _feil("_kjente_punkter")
        punkter = []
    ut = {p["objid"]: {k: p[k] for k in felt if p.get(k) not in (None, "")} for p in punkter}
    e = FOLG.enheter.get(adr)
    if not ut and e and instans in (None, e.instans):
        ut = dict(e.ord)
    if len(_KJENTE) > 200:
        _KJENTE.clear()
    if ut:                                      # nothing is known yet: ask again the next time
        _KJENTE[(adr, instans)] = (time.time(), ut)
    return ut


async def _folg_les(adr: str) -> None:
    e = FOLG.enheter.get(adr)
    if e is None:
        return
    t0 = time.perf_counter()
    if adr.startswith(IKKE_BACNET):
        # A tunnel that is not open is not opened for this, and a meter on a battery is not woken: then there is nothing new, and that is fine.
        v = await _buss_verdier(adr, e.punkter, 8.0, "folg", False)
        if v is not None:
            FOLG.ta_imot(adr, v, {}, time.time(), time.perf_counter() - t0, 1 + len(e.punkter) // 40)
            HISTORIE.noter(adr, v, {}, time.time(), _hull(adr))
        return
    a = await _app_for(adr)
    if a is None:
        return
    addr = device_address(adr)
    if await _er_annen(adr, e.instans):
        FOLG.bommet(adr, time.time())
        return
    try:
        raa, spurt = await bc.les_rolig(a, addr, e.punkter, gate=_gate_for({"background": True}, a))
    except COMM_ERRORS:
        FOLG.bommet(adr, time.time())
        return
    verdi, flagg = {}, {}
    for o, x in raa.items():
        v = x.get("present-value")
        if v is None or bc.is_error(v):
            continue
        verdi[o] = bc.skaler(addr, o, bc.verdi(v))
        f = x.get("status-flags")
        if f is not None and not bc.is_error(f):
            flagg[o] = bc.status_flags_to_list(f)
    hendelser = None
    if verdi and _UTEN_LISTE.get(adr, 0) < 2:
        spurt += 1
        try:
            hendelser = await _hendelsesliste(a, addr, 4.0)
            _UTEN_LISTE[adr] = -1                                      # it keeps one: from now on it is asked every time, whatever happens
        except asyncio.TimeoutError:
            if _UTEN_LISTE.get(adr, 0) >= 0:
                _UTEN_LISTE[adr] = _UTEN_LISTE.get(adr, 0) + 1
        except COMM_ERRORS:
            if _UTEN_LISTE.get(adr, 0) >= 0:
                _UTEN_LISTE[adr] = 2
    FOLG.ta_imot(adr, verdi, flagg, time.time(), time.perf_counter() - t0, spurt, hendelser, hendelser is None or hendelser.hel)
    for o in FOLG.enheter[adr].hendelser if adr in FOLG.enheter else ():
        flagg[o] = list({*flagg.get(o, []), "in-alarm"})             # in alarm by the device's own list of events
    HISTORIE.noter(adr, verdi, flagg, time.time(), _hull(adr))


async def _folg_lokke() -> None:
    jobber: Dict[str, asyncio.Task] = {}
    while True:
        await asyncio.sleep(0.5)
        try:
            for a in [a for a, j in jobber.items() if j.done()]:
                if not jobber[a].cancelled() and jobber[a].exception() is not None:
                    FOLG.bommet(a, time.time())
                del jobber[a]
            naa = time.time()
            if not FOLG.enheter or not FOLG.trengs(naa):
                continue
            # One that is gone is asked after by nabe_kontakt, and read again when it has answered there.
            borte = {a for a in FOLG.enheter if a in KONTAKT.fulgt and KONTAKT.stand(KONTAKT.enheter[a], naa) == "borte"}
            while len(jobber) < 3:
                adr = FOLG.neste(naa, borte | set(jobber))
                if adr is None:
                    break
                FOLG.startet(adr, naa)
                jobber[adr] = asyncio.create_task(asyncio.wait_for(_folg_les(adr), 90))
        except Exception:
            _feil("_folg_lokke")


@app.on_event("startup")
async def _start_folg() -> None:
    BAKGRUNN.append(asyncio.get_running_loop().create_task(_folg_lokke()))


def _trafikk_rad(apdu, t0: float, ms: float, svar: str, kode: str, kort: str = "") -> None:
    _TRAFIKK_SEQ[0] += 1
    tjeneste = type(apdu).__name__
    tjeneste = tjeneste[:-7] if tjeneste.endswith("Request") else tjeneste
    _storm_ut(tjeneste)
    obj = getattr(apdu, "objectIdentifier", None) or getattr(apdu, "monitoredObjectIdentifier", None)
    liste = getattr(apdu, "listOfReadAccessSpecs", None)
    if liste is not None:
        try:
            obj = f"{len(liste)} obj"
        except TypeError:
            pass
    prop = getattr(apdu, "propertyIdentifier", None)
    TRAFIKK.append({
        "n": _TRAFIKK_SEQ[0], "t": round(t0, 3), "til": str(getattr(apdu, "pduDestination", "") or "broadcast"),
        "tjeneste": tjeneste, "obj": str(obj) if obj is not None else "", "prop": str(prop) if prop is not None else "",
        "ms": round(ms, 1), "svar": svar, "kode": kode, "forsok": bc.FORSOK.get(), "kort": kort,
    })


def _trafikk_sok(ut: Dict[str, Any], hosts: List[str], t0: float, kort: str) -> None:
    """The quick search has a socket of its own, so what it did is told here: a line for what went out, and one for each that answered."""
    def rad(til: str, obj: str, prop: str, ms: float, svar: str) -> None:
        _TRAFIKK_SEQ[0] += 1
        TRAFIKK.append({"n": _TRAFIKK_SEQ[0], "t": round(t0, 3), "til": til, "tjeneste": "ReadProperty", "obj": obj, "prop": prop, "ms": round(ms, 1), "svar": svar, "kode": "", "forsok": 1, "kort": kort})
    if len(hosts) > 1:
        rad(f"{hosts[0]} - {hosts[-1]}", t(f"søk, {ut.get('sendt', 0)} spørsmål", f"search, {ut.get('sendt', 0)} questions"), "", 0.0, "sendt")
    for a in sorted(ut["funnet"], key=lambda a: [int(x) if x.isdigit() else 0 for x in re.split(r"[.:]", a)]):
        rad(a, f"device,{ut['funnet'][a].get('device_instance')}", "object-name", (ut.get("tider") or {}).get(a, 0.0), "ok")


def _trafikk_svar(x) -> tuple:
    """(svar, kode) for whatever a request ended with: an answer, or one of
    the error, reject and abort PDUs, which bacpypes3 may hand back either way."""
    if isinstance(x, ErrorPDU):
        return "feil", f"{getattr(x, 'errorClass', '')}:{getattr(x, 'errorCode', '')}"
    if isinstance(x, RejectPDU):
        return "avvist", str(getattr(x, "apduAbortRejectReason", ""))
    if isinstance(x, AbortPDU):
        return "avbrutt", str(getattr(x, "apduAbortRejectReason", ""))
    if isinstance(x, BaseException):
        return "feil", type(x).__name__
    return "ok", ""


bc.EN_OM_GANGEN[:] = [lambda adr: KONTAKT.glem_tap(adr, time.time())]


def _trafikk_ferdig(apdu, t0: float, m0: float, forsok: int, fut, kort: str = "", runde: Optional[Dict[str, Any]] = None) -> None:
    ms = (time.perf_counter() - m0) * 1000
    if fut.cancelled():
        svar, kode = ("unodig" if runde and runde.get("ferdig") else "tidsgrense"), ""
    elif fut.exception() is not None:
        svar, kode = _trafikk_svar(fut.exception())
    else:
        svar, kode = _trafikk_svar(fut.result())
    _trafikk_rad(apdu, t0, ms, svar, kode, kort)
    TRAFIKK[-1]["forsok"] = forsok
    if svar != "unodig":
        # An error, a reject or an abort from the device is an answer. A timeout is not, and neither is a socket that said no.
        horte = svar == "ok" or (svar == "feil" and ":" in kode) or svar == "avvist" or (svar == "avbrutt" and not re.search(r"time-?out|no-?response|tsm", kode, re.I))
        # A read of forty values takes its time from a device in perfect health, and a scan keeps it busy. How quick it is, is told
        # by the small questions.
        liten = TRAFIKK[-1]["tjeneste"] == "ReadProperty" and not any(j["status"] == "running" and j["kind"] in ("scan", "points") for j in list(JOBS.values())[-6:])
        # Silence at a large question says nothing before it is known that this one takes large questions. The small ones tell who is there.
        if not horte and TRAFIKK[-1]["tjeneste"] == "ReadPropertyMultiple" and bc.caps_for(TRAFIKK[-1]["til"]).get("rpm") is None:
            return
        KONTAKT.noter(TRAFIKK[-1]["til"], horte, ms if liten else 0.0, time.time(), t0)


# ----------------------------------------------------------------- a storm
# Who-Is, I-Am and COV notifications that come in by the hundred a second are not a plant working, they are a
# network about to give up: a controller stuck in a loop, a second tool asking everybody the same thing, a
# subscription that is renewed over and over. What comes in is counted at the door (the application's
# indication), what NABE sends itself at the traffic log, and the rates over the last seconds are held up
# against limits. It says who sends most, so the cable to pull is the right one.
STORM_VINDU = max(2.0, float(_env("STORM_VINDU", "10") or 10))
STORM_TERSKEL = {"whois": float(_env("STORM_WHOIS", "10") or 10), "iam": float(_env("STORM_IAM", "30") or 30),
                 "cov": float(_env("STORM_COV", "80") or 80), "cov-kilde": float(_env("STORM_COV_KILDE", "20") or 20),
                 "ut-whois": float(_env("STORM_UT_WHOIS", "3") or 3), "ut": float(_env("STORM_UT", "250") or 250)}
_STORM_NAVN = {"WhoIsRequest": "whois", "IAmRequest": "iam", "UnconfirmedCOVNotificationRequest": "cov",
               "ConfirmedCOVNotificationRequest": "cov"}
STORM: Dict[str, Any] = {"inn": collections.deque(maxlen=40000), "ut_who": collections.deque(maxlen=5000),
                         "ut": collections.deque(maxlen=60000), "aktiv": {}, "hist": collections.deque(maxlen=60), "nr": 0,
                         "rolig": {}, "rater": {}, "mottatt": collections.Counter()}


def _storm_inn(apdu) -> None:
    navn = type(apdu).__name__
    if len(STORM["mottatt"]) < 60 or navn in STORM["mottatt"]:
        STORM["mottatt"][navn] += 1                       # everything that comes in, by service, since NABE started
    k = _STORM_NAVN.get(navn)
    if k:
        STORM["inn"].append((time.time(), k, str(getattr(apdu, "pduSource", "") or "")))


def _storm_ut(tjeneste: str) -> None:
    nu = time.time()
    STORM["ut"].append(nu)
    if tjeneste == "WhoIs":
        STORM["ut_who"].append(nu)


def _storm_vurder(nu: Optional[float] = None) -> Dict[str, float]:
    """The rates over the last STORM_VINDU seconds, and which of them are over their limit."""
    nu = nu or time.time()
    fra = nu - STORM_VINDU
    tall = {"whois": 0, "iam": 0, "cov": 0}
    kilder: Dict[str, Dict[str, int]] = {}
    for t, k, kilde in reversed(STORM["inn"]):
        if t < fra:
            break
        tall[k] += 1
        kk = kilder.setdefault(k, {})
        kk[kilde] = kk.get(kilde, 0) + 1
    rater = {k: v / STORM_VINDU for k, v in tall.items()}
    topp_cov = max(kilder.get("cov", {}).items(), key=lambda x: x[1], default=("", 0))
    rater["cov-kilde"] = topp_cov[1] / STORM_VINDU

    def siden(kø) -> float:
        n = 0
        for t in reversed(kø):
            if t < fra:
                break
            n += 1
        return n / STORM_VINDU
    rater["ut-whois"] = siden(STORM["ut_who"])
    rater["ut"] = siden(STORM["ut"])
    for k, r in rater.items():
        terskel = STORM_TERSKEL[k]
        akt = STORM["aktiv"].get(k)
        if k == "cov-kilde":
            topp = [[topp_cov[0], round(topp_cov[1] / STORM_VINDU, 1)]] if topp_cov[1] else []
        else:
            topp = [[a, round(c / STORM_VINDU, 1)] for a, c in sorted(kilder.get(k, {}).items(), key=lambda x: -x[1])[:3]]
        if r >= terskel:
            STORM["rolig"][k] = 0
            if not akt:
                STORM["nr"] += 1
                akt = {"id": STORM["nr"], "type": k, "start": round(nu, 1), "slutt": None, "rate": round(r, 1), "maks": round(r, 1),
                       "terskel": terskel, "topp": topp}
                STORM["aktiv"][k] = akt
                STORM["hist"].append(akt)
            else:
                akt["rate"], akt["maks"], akt["topp"] = round(r, 1), max(akt["maks"], round(r, 1)), topp
        elif akt:
            STORM["rolig"][k] = STORM["rolig"].get(k, 0) + 1 if r < terskel * 0.5 else 0
            if STORM["rolig"][k] >= 2:
                akt["slutt"] = round(nu, 1)
                del STORM["aktiv"][k]
    STORM["rater"] = rater
    return rater


async def _storm_lokke() -> None:
    while True:
        try:
            _storm_vurder()
        except Exception:
            _feil("_storm_lokke")
            pass
        await asyncio.sleep(3)


@app.on_event("startup")
async def _start_storm() -> None:
    BAKGRUNN.append(asyncio.get_running_loop().create_task(_storm_lokke()))


@app.get("/api/storm")
def storm_status():
    return {"status": "done", "vindu_s": STORM_VINDU, "terskler": STORM_TERSKEL,
            "rater": {k: round(v, 1) for k, v in STORM["rater"].items()},
            "aktiv": list(STORM["aktiv"].values()), "hist": list(STORM["hist"])[-20:], "mottatt": dict(STORM["mottatt"])}


def _trafikk_installer(bacnet_app) -> None:
    """Wrap the application's request, the one door every service goes through, and its
    indication, the door everything comes in by. Installed again whenever the stack is rebound."""
    inn = getattr(bacnet_app, "indication", None)
    if inn is not None and not getattr(inn, "_nabe_storm", False):
        async def indication(apdu, _orig=inn):
            try:
                _storm_inn(apdu)
            except Exception:
                _feil("indication")
                pass
            return await _orig(apdu)
        indication._nabe_storm = True
        bacnet_app.indication = indication
    orig = bacnet_app.request
    if getattr(orig, "_nabe_trafikk", False):
        return
    kort = getattr(bacnet_app, "_nabe_ip", "")

    def request(apdu):
        t0, m0, forsok, runde = time.time(), time.perf_counter(), bc.FORSOK.get(), bc.RUNDE.get()
        fut = orig(apdu)
        if fut.done() and not fut.cancelled() and fut.exception() is None and fut.result() is None:
            _trafikk_rad(apdu, t0, 0.0, "sendt", "", kort)        # unconfirmed: nothing comes back
        else:
            fut.add_done_callback(lambda f: _trafikk_ferdig(apdu, t0, m0, forsok, f, kort, runde))
        return fut
    request._nabe_trafikk = True
    bacnet_app.request = request


@app.get("/api/trafikk")
async def trafikk(etter: int = 0):
    rader = [r for r in TRAFIKK if r["n"] > etter][-2000:]
    per: Dict[str, List[float]] = {}
    svarte: Dict[str, List[float]] = {}
    feil: Dict[str, int] = {}

    def tider(l: List[float]) -> Dict[str, Any]:
        # The response time is what the answers took. A request that timed out is counted as a fault, not as an 8 s answer.
        l = sorted(l)
        return {"svar": len(l), "svartid": round(sum(l) / len(l), 1) if l else None, "svar95": l[min(len(l) - 1, int(len(l) * 0.95))] if l else None}
    for r in TRAFIKK:
        # Silent addresses in a sweep are not devices with trouble: left out of the summary,
        # still in the log below for anyone who wants to see them.
        if r["svar"] in ("sendt", "unodig") or str(r.get("obj", "")).endswith(",4194303"):
            continue
        per.setdefault(r["til"], []).append(r["ms"])
        if r["svar"] != "ok":
            feil[r["til"]] = feil.get(r["til"], 0) + 1
        else:
            svarte.setdefault(r["til"], []).append(r["ms"])
    oppsummering = {}
    for til, ms in per.items():
        ms.sort()
        oppsummering[til] = {"antall": len(ms), "feil": feil.get(til, 0),
                             "snitt": round(sum(ms) / len(ms), 1), "p95": ms[min(len(ms) - 1, int(len(ms) * 0.95))], **tider(svarte.get(til, []))}
    # The same per adapter, since each has its own link and its own troubles.
    pk: Dict[str, List[float]] = {}
    pkf: Dict[str, int] = {}
    pks: Dict[str, List[float]] = {}
    for r in TRAFIKK:
        # A silent address in a sweep is the sweep working, not the adapter failing.
        if r["svar"] in ("sendt", "unodig") or not r.get("kort") or str(r.get("obj", "")).endswith(",4194303"):
            continue
        pk.setdefault(r["kort"], []).append(r["ms"])
        if r["svar"] != "ok":
            pkf[r["kort"]] = pkf.get(r["kort"], 0) + 1
        else:
            pks.setdefault(r["kort"], []).append(r["ms"])
    kort = {}
    for k, ms in pk.items():
        ms.sort()
        kort[k] = {"antall": len(ms), "feil": pkf.get(k, 0), "snitt": round(sum(ms) / len(ms), 1),
                   "p95": ms[min(len(ms) - 1, int(len(ms) * 0.95))],
                   **tider(pks.get(k) or [])}
    return {"status": "done", "seq": _TRAFIKK_SEQ[0], "rader": rader, "oppsummering": oppsummering, "kort": kort}


@app.post("/api/trafikk/tom")
async def trafikk_tom():
    TRAFIKK.clear()
    return {"status": "done"}


# What NABE did to the plant, counted from the traffic log, for the visit report. The question a customer's IT
# person asks is "what did you do on our network", and the answer is already in the log: reads, writes, how long
# and how many devices. Only BACnet is logged here (Modbus and KNX are read only by construction).
_SKRIV_TJENESTER = ("Write", "Delete", "Create", "AddListElement", "RemoveListElement", "Reinitialize", "DeviceCommunicationControl",
                    "TimeSynchronization", "UTCTimeSynchronization", "AtomicWriteFile", "LifeSafetyOperation", "AcknowledgeAlarm",
                    "ConfirmedPrivateTransfer", "UnconfirmedPrivateTransfer", "ConfirmedTextMessage", "UnconfirmedTextMessage")


def _bevis_slag(tjeneste: str) -> str:
    if tjeneste.startswith(_SKRIV_TJENESTER):
        return "skriv"
    if tjeneste.startswith(("Read", "Get")):
        return "lesinger"
    if tjeneste.startswith("Subscribe"):
        return "abonnement"
    if tjeneste in ("WhoIs", "WhoHas", "IAm", "IHave"):
        return "sok"
    return "andre"


@app.get("/api/bevis")
async def bevis():
    rader = list(TRAFIKK)
    tall = {"lesinger": 0, "skriv": 0, "abonnement": 0, "sok": 0, "andre": 0}
    enheter, skrivMot, feil = set(), set(), 0
    for r in rader:
        slag = _bevis_slag(str(r.get("tjeneste", "")))
        tall[slag] += 1
        til = str(r.get("til", ""))
        if til and til != "broadcast" and slag != "sok":
            enheter.add(til.split(":")[0] if til.count(":") == 1 else til)
        if slag == "skriv":
            skrivMot.add(til)
        if r.get("svar") not in ("ok", "sendt"):
            feil += 1
    return {"status": "done", "antall": len(rader), **tall, "feil": feil, "enheter": len(enheter),
            "skrivMot": sorted(skrivMot)[:5], "fra": rader[0]["t"] if rader else None, "til": rader[-1]["t"] if rader else None,
            "avkortet": _TRAFIKK_SEQ[0] > len(rader)}


# --------------------------------------------------------- what a point has done between visits
# A sensor that has shown exactly the same number on every visit for weeks is rarely a calm room: it is a sensor that
# has been disconnected, or a reading frozen at its last value. To see it, the values seen on each visit have to be
# remembered, and in a file rather than in the browser: a cleared browser profile or a new PC must not take weeks of
# visits with it. The page keeps the picture and sends it here; one file per plant, in the data folder.
PUNKTLOGG_DIR = DATA_DIR / "punktlogg"
PUNKTLOGG_MAKS = 4_000_000          # bytes in one plant's file
PUNKTLOGG_FILER = 16                # plants kept


def _punktlogg_fil(nokkel: str) -> Path:
    return PUNKTLOGG_DIR / (hashlib.sha1(nokkel.encode("utf-8")).hexdigest()[:20] + ".json")


class PunktloggBody(BaseModel):
    nokkel: str
    data: Dict[str, Any]


ARBEIDSLISTE_DIR = DATA_DIR / "arbeidsliste"
ARBEIDSLISTE_MAKS = 400_000         # bytes in one plant's file
ARBEIDSLISTE_FILER = 64             # plants kept


def _arbeidsliste_fil(nokkel: str) -> Path:
    return ARBEIDSLISTE_DIR / (hashlib.sha1(nokkel.encode("utf-8")).hexdigest()[:20] + ".json")


def _les_anleggsfil(*filer):
    """The first of the files that can be read. None is there: empty. One is there and held by somebody else: that is an error and not
    empty, for the page saves over what it believes is empty."""
    laast = False
    for fil in filer:
        for forsok in range(3):
            try:
                return {"status": "done", "data": json.loads(fil.read_text(encoding="utf-8"))}
            except FileNotFoundError:
                break
            except ValueError:                          # damaged: put aside, so what can be saved out of it is not written over by the next save
                try:
                    os.replace(fil, fil.with_name(fil.name + ".skadet"))
                except OSError:
                    laast = True
                break
            except OSError:
                if forsok == 2:
                    laast = True
                else:
                    time.sleep(0.1)
    if laast:
        return {"status": "error", "error": t("Fila er opptatt akkurat nå.", "The file is busy right now.")}
    return {"status": "done", "data": None}


@app.get("/api/arbeidsliste")
def arbeidsliste_les(nokkel: str):
    """Which service suggestions have been marked done or put aside, per plant. A file on this PC, nothing is sent to the plant."""
    if not nokkel or len(nokkel) > 2000:
        return {"status": "error", "error": t("Ugyldig anlegg", "Invalid plant")}
    return _les_anleggsfil(_arbeidsliste_fil(nokkel))


@app.post("/api/arbeidsliste")
def arbeidsliste_lagre(body: PunktloggBody):
    if not body.nokkel or len(body.nokkel) > 2000:
        return {"status": "error", "error": t("Ugyldig anlegg", "Invalid plant")}
    tekst = json.dumps(body.data, ensure_ascii=False, separators=(",", ":"))
    if len(tekst.encode("utf-8")) > ARBEIDSLISTE_MAKS:
        return {"status": "error", "error": t("For stort", "Too large")}
    fil = _arbeidsliste_fil(body.nokkel)
    try:
        ARBEIDSLISTE_DIR.mkdir(parents=True, exist_ok=True)
        nm.skriv_hel(fil, tekst)
        alle = sorted(ARBEIDSLISTE_DIR.glob("*.json"), key=lambda f: f.stat().st_mtime)
        for g in alle[:-ARBEIDSLISTE_FILER]:
            try:
                g.unlink()
            except OSError:
                pass
    except OSError as e:
        return {"status": "error", "error": str(e)}
    return {"status": "done", "bytes": len(tekst)}


# What the technician has taught NABE about one plant: "this is not a fault here". Kept apart from the worklist because
# it is worth more: it is never pruned for age, the last version is kept beside it, and it holds nothing but the
# technician's own choices.
LAERING_DIR = DATA_DIR / "laering"
LAERING_MAKS = 600_000
LAERING_FILER = 400


def _laering_fil(nokkel: str) -> Path:
    return LAERING_DIR / (hashlib.sha1(nokkel.encode("utf-8")).hexdigest()[:20] + ".json")


@app.get("/api/laering")
def laering_les(nokkel: str):
    if not nokkel or len(nokkel) > 2000:
        return {"status": "error", "error": t("Ugyldig anlegg", "Invalid plant")}
    return _les_anleggsfil(_laering_fil(nokkel), _laering_fil(nokkel).with_suffix(".bak"))


@app.post("/api/laering")
def laering_lagre(body: PunktloggBody):
    if not body.nokkel or len(body.nokkel) > 2000:
        return {"status": "error", "error": t("Ugyldig anlegg", "Invalid plant")}
    tekst = json.dumps(body.data, ensure_ascii=False, separators=(",", ":"))
    if len(tekst.encode("utf-8")) > LAERING_MAKS:
        return {"status": "error", "error": t("For stort", "Too large")}
    fil = _laering_fil(body.nokkel)
    try:
        LAERING_DIR.mkdir(parents=True, exist_ok=True)
        try:
            forrige = fil.read_bytes()
            if forrige[:1] == b"{":                     # a damaged one does not take the place of the good copy
                nm.skriv_hel(fil.with_suffix(".bak"), forrige)
        except OSError:
            pass                                        # the first time there is none, and a copy that could not be made is no reason not to save
        nm.skriv_hel(fil, tekst)
        alle = sorted(LAERING_DIR.glob("*.json"), key=lambda f: f.stat().st_mtime)
        for g in alle[:-LAERING_FILER]:
            for h in (g, g.with_suffix(".bak")):
                try:
                    h.unlink()
                except OSError:
                    pass
    except OSError as e:
        return {"status": "error", "error": str(e)}
    return {"status": "done", "bytes": len(tekst)}


@app.get("/api/punktlogg")
def punktlogg_les(nokkel: str):
    if not nokkel or len(nokkel) > 2000:
        return {"status": "error", "error": t("Ugyldig anlegg", "Invalid plant")}
    return _les_anleggsfil(_punktlogg_fil(nokkel))


@app.post("/api/punktlogg")
def punktlogg_lagre(body: PunktloggBody):
    if not body.nokkel or len(body.nokkel) > 2000:
        return {"status": "error", "error": t("Ugyldig anlegg", "Invalid plant")}
    tekst = json.dumps(body.data, ensure_ascii=False, separators=(",", ":"))
    if len(tekst.encode("utf-8")) > PUNKTLOGG_MAKS:
        return {"status": "error", "error": t("For stort", "Too large")}
    fil = _punktlogg_fil(body.nokkel)
    try:
        PUNKTLOGG_DIR.mkdir(parents=True, exist_ok=True)
        nm.skriv_hel(fil, tekst)
        # The oldest plants go when there are too many, so the folder does not grow without end
        alle = sorted(PUNKTLOGG_DIR.glob("*.json"), key=lambda f: f.stat().st_mtime)
        for g in alle[:-PUNKTLOGG_FILER]:
            try:
                g.unlink()
            except OSError:
                pass
    except OSError as e:
        return {"status": "error", "error": str(e)}
    return {"status": "done", "bytes": len(tekst)}


# ------------------------------------------------------------ own rules
# What a technician knows about plants, written down as rules and shown with the service suggestions. The
# file is plain JSON in the data folder, made from a template the first time it is asked for and never written
# over after that. The page reads it and judges the rules against what has been read; nothing here runs code.
REGLER_FIL = DATA_DIR / "regler.json"


def _regler_mal() -> Dict[str, Any]:
    return {
        "versjon": 1,
        "_hjelp": ("Egne regler for «Forslag til service». Hver regel velger ut punkter med «naar», og vises som et forslag "
                   "når minst «minst» punkter passer. Alle reglene under står på «aktiv»: false. Slå en på ved å fjerne den "
                   "linja eller sette true. Endringer gjelder neste gang du åpner forslagene, eller når du trykker «Last på nytt». "
                   "Feil i fila vises som et forslag, med hvilken regel det gjelder. NABE har også standardregler for varme, kjøling "
                   "og ventilasjon (id-er som starter med «std-»). De er på uten at de står her. Slå en av ved å legge inn en regel "
                   "med samme id og «aktiv»: false, eller bytt den ut ved å legge inn din egen med samme id."),
        "felt": {
            "id": "Kort navn på regelen, uten mellomrom",
            "aktiv": "false hopper over regelen",
            "tittel": "Overskrift. {n} blir antall punkter og {enheter} antall enheter. {n|En pumpe|# pumper} skiller mellom én og flere. Kan være tekst eller {\"no\": \"...\", \"en\": \"...\"}",
            "hvorfor": "Én setning om hvorfor dette er verdt å se på",
            "sjekk": "Liste med ting å sjekke",
            "prio": "1 = se på først, 2 = verdt å se på, 3 = når det passer",
            "minst": "Regelen vises bare når minst så mange punkter passer (standard 1)",
            "per_enhet": "{\"minst\": 5}: bare enheter med minst så mange treff telles",
            "naar": {
                "navn": "regulært uttrykk mot punktnavnet, store og små bokstaver likt",
                "beskrivelse": "regulært uttrykk mot beskrivelsen",
                "type": "liste, for eksempel [\"analog-input\", \"binary-output\"]",
                "enhet": "måleenhet, for eksempel \"degrees-celsius\" eller \"°C\"",
                "verdi": "{\"<\": 19}, {\">\": 25}, {\"<=\": 0}, {\">=\": 100}, {\"=\": 0}, {\"!=\": 0}, {\"mellom\": [18, 24]} eller {\"utenfor\": [18, 24]}",
                "tilstand": "\"active\" eller \"inactive\" for av/på-punkter",
                "status": "liste, punktet må ha minst ett av flaggene: in-alarm, fault, overridden, out-of-service",
                "ikke_status": "liste, punktet må ikke ha noen av flaggene",
                "enhetsnavn": "regulært uttrykk mot navnet på enheten",
                "leverandor": "regulært uttrykk mot leverandøren, for eksempel \"Beckhoff\"",
                "protokoll": "\"bacnet\", \"modbus\" eller \"knx\"",
            },
        },
        "regler": [
            {"id": "rom-kaldt", "aktiv": False, "prio": 2,
             "tittel": {"no": "{n} romtemperaturer under 19 grader", "en": "{n} room temperatures below 19 degrees"},
             "hvorfor": {"no": "Under 19 grader i et rom som er i bruk er det kaldt nok til at noen klager.", "en": "Under 19 degrees in a room in use is cold enough for complaints."},
             "sjekk": ["Er varmen på og ventilen åpen?", "Står det et vindu åpent?"],
             "naar": {"navn": "(^|[^A-Za-z0-9])RT\\d{2,4}", "type": ["analog-input"], "enhet": "degrees-celsius", "verdi": {"<": 19}}},
            {"id": "pumpe-i-hand", "aktiv": False, "prio": 2,
             "tittel": "{n} pumper eller vifter står overstyrt",
             "hvorfor": "En overstyrt pumpe følger ikke reguleringen, og blir lett glemt etter en servicerunde.",
             "sjekk": ["Spør hvem som la inn overstyringen", "Slipp den hvis den ikke trengs"],
             "naar": {"navn": "pump|sirk|vifte|fan", "type": ["binary-output", "binary-value"], "status": ["overridden"]}},
            {"id": "mange-ute", "aktiv": False, "prio": 3,
             "tittel": "{enheter} enheter har mange punkter ute av drift",
             "hvorfor": "Mange punkter ute av drift på samme enhet er som regel rester fra igangkjøring.",
             "sjekk": ["Er kanalene i bruk?", "Sett dem i drift igjen eller fjern dem"],
             "naar": {"status": ["out-of-service"]}, "per_enhet": {"minst": 5}},
            {"id": "beckhoff-alarmer", "aktiv": False, "prio": 2,
             "tittel": "{n} alarmer på Beckhoff-enheter",
             "hvorfor": "Alarmer på Beckhoff er ofte driftsfeil som ikke er kvittert.",
             "sjekk": ["Åpne alarmlista til enheten"],
             "naar": {"status": ["in-alarm"], "leverandor": "Beckhoff"}, "minst": 3},
        ],
    }


def _sys_navn(nr: str) -> str:
    """Navn som har systemnummeret etter NS 3451 som eget tall: G_320_014_RT41, 320.012, A-360-001.
    320 er varme, 360 luftbehandling, 370 komfortkjøling og 350 prosesskjøling. Flere nummer skilles med |."""
    return f"(^|[^0-9])({nr})([^0-9]|$)"


def _regler_standard() -> Dict[str, Any]:
    """Allmenne regler for varmeanlegg, kjøleanlegg og ventilasjon. De er på fra start, og brukeren kan slå en av
    ved å legge en regel med samme id og «aktiv»: false i egen fil, eller bytte den ut med en egen. De sier bare hva
    som bør sees på, aldri hva som skal gjøres, og de bruker bare det punktet selv sier (navn, beskrivelse, enhet,
    verdi og flagg). Rimelige terskler i stedet for skarpe: en regel som roper ofte blir ikke lest."""
    def regel(id_, prio, tittel, hvorfor, sjekk, naar, minst=1):
        r = {"id": id_, "prio": prio, "tittel": tittel, "hvorfor": hvorfor, "sjekk": sjekk, "naar": naar}
        if minst > 1:
            r["minst"] = minst
        return r
    fa = ["fault", "in-alarm"]
    overstyrt_hvorfor = {"no": "Overstyringer fra en servicerunde blir lett stående.", "en": "Overrides from a service visit easily stay."}
    overstyrt_sjekk = [{"no": "Spør hvem som la den inn", "en": "Ask who put it in"}, {"no": "Slipp den hvis den ikke trengs", "en": "Release it if it is not needed"}]
    return {"versjon": 1, "regler": [
        regel("std-vifte-feil", 1,
              {"no": "{n|En vifte eller motor|# vifter eller motorer} i feil eller alarm", "en": "{n|A fan or motor|# fans or motors} in fault or alarm"},
              {"no": "En vifte eller motor i feil betyr som regel at luft eller varme uteblir. Se etter motorvern, frekvensomformer og feilmelding.",
               "en": "A fan or motor in fault usually means air or heat is missing. Look at the motor protection, the drive and the error message."},
              [{"no": "Er motorvernet løst ut?", "en": "Has the motor protection tripped?"}, {"no": "Står frekvensomformeren i feil?", "en": "Is the drive in fault?"}],
              {"beskrivelse": "vifte|\\bfan\\b|motor|frekvensomformer|\\bFU\\b", "status": fa}),
        regel("std-pumpe-feil", 1,
              {"no": "{n|En pumpe|# pumper} i feil eller alarm", "en": "{n|A pump|# pumps} in fault or alarm"},
              {"no": "En pumpe i feil stopper sirkulasjonen, og det merkes først som kalde rom eller for varmt vann i returen.",
               "en": "A pump in fault stops the circulation, and it shows first as cold rooms or hot water in the return."},
              [{"no": "Er motorvernet løst ut?", "en": "Has the motor protection tripped?"}, {"no": "Går den i håndmodus ved tavla?", "en": "Is it running in hand mode at the panel?"}],
              {"beskrivelse": "pumpe|\\bpump\\b|sirkulasjon|\\bsirk\\b", "status": fa}),
        regel("std-kjoling-alarm", 1,
              {"no": "{n|En alarm|# alarmer} i kjøleanlegget", "en": "{n|An alarm|# alarms} in the cooling plant"},
              {"no": "Et kjøleanlegg som faller ut merkes ofte først når det blir varmt, og da er det sent.",
               "en": "A cooling plant that drops out is often noticed when it gets warm, and then it is late."},
              [{"no": "Åpne alarmlista til enheten", "en": "Open the alarm list of the device"}, {"no": "Sjekk kompressor, flyt og trykk", "en": "Check compressor, flow and pressure"}],
              {"beskrivelse": "kompressor|kjølemaskin|kuldeanlegg|chiller|kjøle|cooling", "status": fa}),
        regel("std-frostvakt", 1,
              {"no": "{n|En frostvakt eller glykolalarm|# frostvakter eller glykolalarmer}", "en": "{n|A frost protection or glycol alarm|# frost protection or glycol alarms}"},
              {"no": "Frostvakt i alarm betyr at batteriet er nær å fryse. Det er dyrt å la stå.",
               "en": "Frost protection in alarm means the coil is close to freezing. That is expensive to leave."},
              [{"no": "Står varmeventilen åpen?", "en": "Is the heating valve open?"}, {"no": "Går sirkulasjonspumpen?", "en": "Is the circulation pump running?"}],
              {"beskrivelse": "frost|glykol|glycol", "status": ["in-alarm"]}),
        regel("std-filter", 3,
              {"no": "{n|En filteralarm|# filteralarmer}", "en": "{n|A filter alarm|# filter alarms}"},
              {"no": "Et tett filter gir mindre luft og høyere strømforbruk. Det er sjelden hastverk, men det blir glemt.",
               "en": "A clogged filter gives less air and higher power use. It is seldom urgent, but it gets forgotten."},
              [{"no": "Bytt filteret og kvitter alarmen", "en": "Change the filter and acknowledge the alarm"}],
              {"beskrivelse": "filter", "status": ["in-alarm"]}),
        regel("std-vanntrykk-lavt", 2,
              {"no": "{n|Ett|#} trykk under 0,5 bar", "en": "{n|A pressure|# pressures} below 0.5 bar"},
              {"no": "Lavt trykk i et lukket vannsystem betyr som regel lekkasje eller manglende påfylling. Et differansetrykk kan være lavt av seg selv.",
               "en": "Low pressure in a closed water system usually means a leak or a missing top-up. A differential pressure can be low by itself."},
              [{"no": "Les trykket ved ekspansjonskaret", "en": "Read the pressure at the expansion vessel"}, {"no": "Se etter lekkasje", "en": "Look for leaks"}],
              {"beskrivelse": "trykk|pressure", "type": ["analog-input"], "enhet": "bars", "verdi": {"<": 0.5}}),
        regel("std-co2-hoy", 2,
              {"no": "{n|En CO2-måling|# CO2-målinger} over 1000 ppm", "en": "{n|A CO2 reading|# CO2 readings} above 1000 ppm"},
              {"no": "Over 1000 ppm er luften brukt. Ofte står ventilasjonen på lav eller er stoppet.",
               "en": "Above 1000 ppm the air is used up. Often the ventilation is on low or stopped."},
              [{"no": "Går aggregatet, og på riktig trinn?", "en": "Is the air handling unit running, and on the right step?"}, {"no": "Er behovsstyringen i hånd?", "en": "Is the demand control in hand?"}],
              {"type": ["analog-input"], "enhet": "parts-per-million", "verdi": {">": 1000}}, 2),
        regel("std-overstyrt-varme", 3, {"no": "{n|Et overstyrt punkt|# overstyrte punkter} i varmeanlegget", "en": "{n|An overridden point|# overridden points} in the heating plant"},
              overstyrt_hvorfor, overstyrt_sjekk, {"navn": _sys_navn("320"), "status": ["overridden"]}),
        regel("std-overstyrt-kjoling", 3, {"no": "{n|Et overstyrt punkt|# overstyrte punkter} i kjøleanlegget", "en": "{n|An overridden point|# overridden points} in the cooling plant"},
              overstyrt_hvorfor, overstyrt_sjekk, {"navn": _sys_navn("370|350"), "status": ["overridden"]}),
        regel("std-overstyrt-ventilasjon", 3, {"no": "{n|Et overstyrt punkt|# overstyrte punkter} i ventilasjonen", "en": "{n|An overridden point|# overridden points} in the ventilation"},
              overstyrt_hvorfor, overstyrt_sjekk, {"navn": _sys_navn("360"), "status": ["overridden"]}),
    ]}


@app.get("/api/regler")
def regler_les():
    try:
        tekst, finnes = REGLER_FIL.read_text(encoding="utf-8-sig"), True
    except OSError:
        tekst, finnes = "", False
    try:
        endret = REGLER_FIL.stat().st_mtime
    except OSError:
        endret = 0
    return {"status": "done", "fil": str(REGLER_FIL), "finnes": finnes, "tekst": tekst, "endret": endret,
            "standard": json.dumps(_regler_standard(), ensure_ascii=False)}


@app.post("/api/regler/mal")
def regler_lag_mal():
    """The template, if there is no file yet. A file that is there is never touched."""
    if REGLER_FIL.exists():
        return {"status": "done", "fil": str(REGLER_FIL), "laget": False}
    try:
        REGLER_FIL.parent.mkdir(parents=True, exist_ok=True)
        REGLER_FIL.write_text(json.dumps(_regler_mal(), ensure_ascii=False, indent=2), encoding="utf-8")
    except OSError as e:
        return {"status": "error", "error": str(e)}
    return {"status": "done", "fil": str(REGLER_FIL), "laget": True}


@app.post("/api/regler/aapne")
def regler_aapne():
    """Opens the file in Notepad, after making the template if there is none."""
    r = regler_lag_mal()
    if r.get("status") != "done":
        return r
    if os.name == "nt":
        subprocess.Popen(["notepad.exe", str(REGLER_FIL)])
    return r


# ------------------------------------------------------------ support package
# What someone else needs to look at a plant from afar, in one file: the devices, the
# suggestions, the traffic log, the routers and how NABE is set up. The user chooses
# what goes in. It is written to the data folder and shown in Explorer, and goes
# nowhere by itself. Passwords, keys and values written to a plant are never in it.
STOTTE_START = time.time()
STOTTE_DIR = DATA_DIR / "stotte"
STOTTE_DELER = ("enheter", "forslag", "trafikk", "rutere", "alarmer", "innstillinger")


class StotteBody(BaseModel):
    med: List[str] = []
    enheter: str = ""
    forslag: str = ""
    rutere: Any = None
    alarmer: Any = None
    klient: Dict[str, Any] = {}
    merknad: str = ""


def _stotte_rens(d: Dict[str, Any]) -> Dict[str, Any]:
    """Plain values only, and short ones: what the page says about its own settings, not whatever it holds."""
    ut: Dict[str, Any] = {}
    for k, v in (d or {}).items():
        if isinstance(k, str) and len(k) <= 60 and isinstance(v, (bool, int, float)):
            ut[k] = v
        elif isinstance(k, str) and len(k) <= 60 and isinstance(v, str) and len(v) <= 120:
            ut[k] = v
    return ut


def _stotte_bygg(body: StotteBody) -> Dict[str, Any]:
    import io
    import platform
    import zipfile
    med = [x for x in (body.med or list(STOTTE_DELER)) if x in STOTTE_DELER]
    nu = time.time()
    filer: List[tuple] = []          # (name, text, what it is)
    info = {"versjon": VERSJON, "mini": MINI, "tid": time.strftime("%Y-%m-%d %H:%M:%S"), "python": platform.python_version(),
            "system": platform.platform(), "oppetid_s": int(nu - STOTTE_START), "kun_lesing": state["read_only"],
            "bacnet_port": BACNET_PORT, "kort": _kort_liste(), "protokoller": {"modbus": True, "knx": True, "mbus": True}}
    filer.append(("info.json", json.dumps(info, ensure_ascii=False, indent=2), t("Versjon, system og nettkort", "Version, system and network adapters")))
    if body.merknad.strip():
        filer.append(("merknad.txt", body.merknad.strip()[:4000], t("Din beskrivelse av problemet", "Your description of the problem")))
    if "enheter" in med and body.enheter:
        filer.append(("enheter.csv", "\ufeff" + body.enheter[:3_000_000], t("Enhetslista", "The device list")))
    if "forslag" in med and body.forslag:
        filer.append(("forslag.txt", body.forslag[:200_000], t("Forslag til service slik de sto", "Service suggestions as they stood")))
    if "trafikk" in med:
        rader = list(TRAFIKK)[-2000:]
        linjer = [";".join(["n", "tid", "til", "tjeneste", "objekt", "egenskap", "ms", "svar", "kode", "forsok", "kort"])]
        for r in rader:
            linjer.append(";".join(str(x).replace(";", ",") for x in (
                r["n"], time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(r["t"])), r["til"], r["tjeneste"], r["obj"], r["prop"],
                r["ms"], r["svar"], r["kode"], r["forsok"], r["kort"])))
        filer.append(("trafikk.csv", "\ufeff" + "\r\n".join(linjer), t("Trafikkloggen (de siste forespørslene og svarene)", "The traffic log (the latest requests and answers)")))
    if "rutere" in med and body.rutere is not None:
        filer.append(("rutere.json", json.dumps(body.rutere, ensure_ascii=False, indent=2)[:200_000], t("Rutere og nett bak dem", "Routers and the networks behind them")))
    if "alarmer" in med and body.alarmer is not None:
        filer.append(("alarmhistorikk.json", json.dumps(body.alarmer, ensure_ascii=False)[:1_000_000], t("Hva som har stått i alarm og hvor ofte", "What has stood in alarm and how often")))
    if "innstillinger" in med:
        filer.append(("innstillinger.json", json.dumps(_stotte_rens(body.klient), ensure_ascii=False, indent=2), t("Valg i NABE (bare enkle verdier)", "NABE settings (plain values only)")))
    lesmeg = [t("NABE støttepakke", "NABE support package"), info["tid"] + " · NABE " + VERSJON, "",
              t("Innhold:", "Contents:")] + [f"  {n}: {f}" for n, _, f in filer] + [
              "", t("Ikke med: passord, nøkler og verdier som er skrevet til anlegget. NABE har ikke skrevet noe for å lage denne fila.",
                    "Not included: passwords, keys and values written to a plant. NABE wrote nothing to make this file."),
              t("Med: IP-adresser og navn på enheter og punkter. Se gjennom før du sender.", "Included: IP addresses and the names of devices and points. Look through it before you send it.")]
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("LESMEG.txt", "\ufeff" + "\r\n".join(lesmeg))
        for n, tekst, _ in filer:
            z.writestr(n, ("\ufeff" + tekst) if n.endswith(".txt") else tekst)
    return {"bytes": buf.getvalue(), "innhold": ["LESMEG.txt"] + [n for n, _, _ in filer]}


@app.post("/api/stotte")
async def stotte(body: StotteBody):
    try:
        ut = await asyncio.get_event_loop().run_in_executor(None, _stotte_bygg, body)
        STOTTE_DIR.mkdir(parents=True, exist_ok=True)
        fil = STOTTE_DIR / f"NABE-stotte-{time.strftime('%Y%m%d-%H%M%S')}.zip"
        fil.write_bytes(ut["bytes"])
        gamle = sorted(STOTTE_DIR.glob("NABE-stotte-*.zip"))
        for g in gamle[:-10]:           # ten are kept, the rest would only fill the folder
            try:
                g.unlink()
            except OSError:
                pass
    except OSError as e:
        return {"status": "error", "error": str(e)}
    return {"status": "done", "fil": str(fil), "bytes": len(ut["bytes"]), "innhold": ut["innhold"]}


def _brannmur_slipper(kat: str, regler: List[Dict[str, Any]]) -> str:
    """What the inbound rules for this program mean on this kind of network: "ja", "nei" (nobody lets it in) or "stoppet". A rule that blocks
    wins over one that allows, and Windows makes one when its question is answered with Cancel. BACnet is UDP: a rule for TCP says nothing."""
    profil = "Domain" if kat.startswith("Domain") else kat
    her = [r for r in regler if str(r.get("protokoll") or "Any").upper() in ("ANY", "UDP", "17")
           and (str(r.get("profil")) == "Any" or (profil and profil in str(r.get("profil"))))]
    if any(r.get("handling") == "Block" for r in her):
        return "stoppet"
    return "ja" if any(r.get("handling") == "Allow" for r in her) else "nei"


def _brannmur_sjekk() -> Dict[str, Any]:
    """
    Will Windows let the plant's answers in?

    Replies to what we sent get in on any profile - the firewall keeps state.
    What does not get in is an I-Am a controller sends as a broadcast, which is
    how many answer Who-Is, unless an inbound rule allows it. Windows files an
    unknown plant network as Public, and the rule it offers on first start is
    often ticked for Private only. So the question is: which profile is the
    adapter on, and is there an allow rule for this Python on that profile?
    """
    if os.name != "nt":
        return {"status": "ok", "detalj": t("Ikke Windows", "Not Windows"), "forklaring": t("Ingen Windows-brannmur å sjekke.", "No Windows firewall to check.")}
    import sys
    lokal = (state.get("local_address") or "").split("/")[0].split(":")[0]
    alias = next((e["interface"] for e in list_interfaces() if e["ip"] == lokal), None)
    exe = getattr(sys, "_base_executable", None) or sys.executable
    alias_ps, exe_ps = (alias or "").replace("'", "''"), exe.replace("'", "''")
    ps = (
        "$ErrorActionPreference='SilentlyContinue';"
        f"$kat = if ('{alias_ps}') {{ (Get-NetConnectionProfile -InterfaceAlias '{alias_ps}').NetworkCategory }} else {{ '' }};"
        # No rule for the program is an error with a name of its own. Any other means that the rules were not seen.
        f"$Error.Clear(); $f = @(Get-NetFirewallApplicationFilter -Program '{exe_ps}');"
        "$lest = -not @($Error | Where-Object { $_.FullyQualifiedErrorId -notlike '*NotFound*' }).Count;"
        "$r = @($f | ForEach-Object { $_ | Get-NetFirewallRule } | Where-Object { $_.Enabled -eq 'True' -and $_.Direction -eq 'Inbound' } | "
        "ForEach-Object { @{profil=[string]$_.Profile; handling=[string]$_.Action; protokoll=[string]($_ | Get-NetFirewallPortFilter).Protocol} });"
        "@{kat=[string]$kat; lest=$lest; regler=$r} | ConvertTo-Json -Compress -Depth 4"
    )
    try:
        ut = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True,
                            text=True, timeout=20,
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        data = json.loads(ut.stdout.strip() or "{}")
    except Exception as e:
        return {"status": "advarsel", "detalj": t("Kunne ikke lese brannmuren", "Could not read the firewall"), "forklaring": str(e)}
    kat = (data.get("kat") or "").strip()
    regler = data.get("regler") or []
    if isinstance(regler, dict):
        regler = [regler]
    if data.get("lest") is not True:
        return {"status": "advarsel", "detalj": t("Kunne ikke lese brannmuren", "Could not read the firewall"),
                "forklaring": t("Windows svarte ikke på hvilke regler som gjelder. Gå videre til neste sjekk.", "Windows did not answer which rules apply. Go on to the next check.")}
    slipper = _brannmur_slipper(kat, regler)
    kommando = (f'New-NetFirewallRule -DisplayName "NABE BACnet" -Direction Inbound '
                f'-Program "{exe}" -Protocol UDP -LocalPort {BACNET_PORT} -Action Allow -Profile Any')
    if slipper == "stoppet":
        return {"status": "advarsel", "detalj": t("En regel i Windows stopper NABE", "A rule in Windows stops NABE"),
                "forklaring": t("Den blir til når noen svarer Avbryt på spørsmålet fra Windows, og den går foran regler som tillater. Svar som sendes til alle på nettet, stoppes. "
                                "Slett blokkeringen for python.exe under innkommende regler i Windows-brannmuren.",
                                "It is made when somebody answers Cancel to the question from Windows, and it goes before rules that allow. Replies sent to everybody on the network are stopped. "
                                "Delete the block for python.exe under inbound rules in the Windows firewall.")}
    if slipper == "ja":
        return {"status": "ok", "detalj": t(f"Tillatt på {kat or 'nettet'}", f"Allowed on {kat or 'the network'}"),
                "forklaring": t("Svar som kommer som kringkasting slipper inn.", "Replies sent as broadcasts get in.")}
    return {"status": "advarsel",
            "detalj": t(f"{alias or 'Kortet'} er {kat or 'ukjent'}, og Python har ingen regel der",
                        f"{alias or 'The adapter'} is {kat or 'unknown'}, and Python has no rule there"),
            "forklaring": t("Svar som kommer rett til denne PC-en slipper inn. Svar som sendes til alle på nettet, stoppes. "
                            "Skann finner enhetene likevel. Vil du åpne, kjør dette i PowerShell som administrator:",
                            "Replies sent straight to this PC get in. Replies sent to everybody on the network are stopped. "
                            "Scan finds the devices anyway. To open it, run this in PowerShell as administrator:"),
            "kommando": kommando}


class DiagnoseBody(BaseModel):
    address: str
    step: str
    timeout_ms: int = 1500


# --------------------------------------------------------------- diagnostics
# One step per call rather than one call that does everything. The steps take
# very different amounts of time - the port check is instant, a BACnet read
# against a silent address takes the full timeout - and a technician standing
# in a plant room wants to see the fast answers immediately, not stare at a
# spinner until the slowest one finishes.
#
# The order is deliberate. Each step only means something once the one before
# it passed, and the last two are the pair that actually tells you where the
# problem is: ping answers but BACnet does not is a different fault entirely
# from neither answering.
@app.post("/api/diagnose")
async def diagnose(body: DiagnoseBody):
    ip = (body.address or "").strip()
    steg = body.step

    if steg == "port":
        naboer = port_naboer()
        if not naboer and not PORT_SETT[0]:
            return {"status": "advarsel", "detalj": t("Fikk ikke sett hvem som bruker porten", "Could not see who uses the port"),
                    "forklaring": t("Windows svarte ikke på hvem som har portene. Gå videre til neste sjekk.", "Windows did not answer who holds the ports. Go on to the next check.")}
        if not naboer:
            return {"status": "ok",
                    "detalj": t(f"UDP {BACNET_PORT} er vår alene", f"UDP {BACNET_PORT} is ours alone"),
                    "forklaring": t("Ingen andre programmer kjemper om porten.", "No other program is competing for the port.")}
        hvem = ", ".join(f"{n['name']} (PID {n['pid']})" for n in naboer[:3])
        return {"status": "feil", "detalj": t(f"{hvem} har også UDP {BACNET_PORT}", f"{hvem} also has UDP {BACNET_PORT}"),
                "forklaring": port_advarsel(naboer)}

    if steg == "kort":
        lokal = state.get("local_address")
        if not lokal:
            return {"status": "feil", "detalj": t("Ingen forbindelse startet", "No connection started"),
                    "forklaring": t("Velg nettverkskort øverst til venstre og koble til.", "Pick an adapter at the top left and connect.")}
        ip = re.sub(r":\d+$", "", ip)                              # a port says nothing about the way there
        try:
            nett = ipaddress.ip_interface(re.sub(r":\d+$", "", lokal)).network
            mal = ipaddress.ip_address(ip)
        except ValueError:
            return {"status": "ok", "detalj": t(f"Sender fra {lokal}", f"Sending from {lokal}"),
                    "forklaring": t("Adressen er ikke en vanlig IP - trolig en enhet "
                                    "bak en gateway. Da går trafikken via ruteren, "
                                    "og samme subnett gjelder ikke.",
                                    "The address is not a plain IP - probably a device "
                                    "behind a gateway. Traffic then goes through the router, "
                                    "and the same subnet does not apply.")}
        try:
            via = kort_for(ip)
        except OSError:
            via = None
        bundet = lokal.split("/")[0]
        if via and via != bundet and bundet != "0.0.0.0":
            return {"status": "feil",
                    "detalj": t(f"Windows sender til {ip} fra {via}, ikke fra {bundet}",
                                f"Windows sends to {ip} from {via}, not from {bundet}"),
                    "forklaring": t("Verktøyet er koblet til feil nettverkskort for "
                                    "denne adressen, så forespørslene kommer aldri "
                                    "fram. Skann på nytt - da byttes kortet "
                                    "automatisk - eller velg kortet med " + via + ".",
                                    "The tool is on the wrong adapter for "
                                    "this address, so the requests never "
                                    "arrive. Scan again - the adapter is switched "
                                    "automatically - or pick the adapter with " + via + ".")}
        if mal in nett:
            return {"status": "ok", "detalj": t(f"{ip} er i samme subnett som {lokal}", f"{ip} is in the same subnet as {lokal}"),
                    "forklaring": t("Trafikken går direkte, uten ruter.", "Traffic goes direct, without a router.")}
        return {"status": "advarsel",
                "detalj": t(f"{ip} er utenfor {nett}", f"{ip} is outside {nett}"),
                "forklaring": t("Den må rutes. Det kan gå helt fint, men da må "
                                "ruteren slippe BACnet gjennom - og kringkasting "
                                "(Who-Is) stopper som regel her. Bruk sweep.",
                                "It has to be routed. That can work fine, but the "
                                "router has to let BACnet through - and broadcasts "
                                "(Who-Is) usually stop here. Use a sweep.")}

    if steg == "tjenester":
        return await _tjenester(ip)

    if steg == "brannmur":
        return await asyncio.get_event_loop().run_in_executor(None, _brannmur_sjekk)

    if steg == "ping":
        ip = re.sub(r":\d+$", "", ip)                              # nobody can ping a port
        sem = asyncio.Semaphore(1)
        svar, ruter = await _ping_svar(ip, body.timeout_ms, sem)
        if ruter:
            return {"status": "feil", "ruter": ruter, "detalj": t(f"{ruter} sier at det ikke finnes noen vei dit", f"{ruter} says there is no way there"),
                    "forklaring": t("Svaret kom fra en ruter på veien, ikke fra adressen. Er VPN-en på, og er adressen riktig?",
                                    "The answer came from a router on the way, not from the address. Is the VPN on, and is the address right?")}
        if svar:
            return {"status": "ok", "detalj": t(f"{ip} svarer på ping", f"{ip} answers ping"),
                    "forklaring": t("Adressen er i live og nås herfra.", "The address is alive and reachable from here.")}
        return {"status": "advarsel", "detalj": t(f"{ip} svarer ikke på ping", f"{ip} does not answer ping"),
                "forklaring": t("Det er ikke fasit. Mange regulatorer og brannmurer "
                                "slipper ikke ICMP, og svarer likevel på BACnet. "
                                "Se hva neste steg sier før du konkluderer.",
                                "That is not the final word. Many controllers and firewalls "
                                "do not let ICMP through, and still answer BACnet. "
                                "See what the next step says before you conclude.")}

    if steg == "bacnet":
        bacnet_app = await _app_for(ip)
        if bacnet_app is None:
            return {"status": "feil", "detalj": t("Ikke tilkoblet", "Not connected"),
                    "forklaring": t("Start forbindelsen først.", "Start the connection first.")}
        sem = asyncio.Semaphore(1)
        try:
            funn = await probe_host_unicast(
                bacnet_app, ip, max(1.0, body.timeout_ms / 1000.0), sem)
        except Exception as e:
            return {"status": "feil", "detalj": t("Oppslaget feilet", "The lookup failed"),
                    "forklaring": str(e)}
        port = None
        if not funn and re.fullmatch(r"[\d.]+", ip):
            # Silent on 47808 is not the same as silent. Another port is a common reason, and quick to rule out.
            try:
                lokal = kort_for(ip) or "0.0.0.0"
                port = next(iter(await asyncio.get_event_loop().run_in_executor(None, nabe_sok.andre_porter, lokal, ip)), None)
                if port:
                    funn = await probe_host_unicast(bacnet_app, f"{ip}:{port}", max(1.0, body.timeout_ms / 1000.0), sem)
            except (OSError, ValueError):
                pass
        if funn:
            navn = funn.get("object_name") or t("uten navn", "no name")
            lev = funn.get("vendor_name") or t("ukjent leverandør", "unknown vendor")
            return {"status": "ok", "port": port,
                    "detalj": t(f"Enhet {funn.get('device_instance')}, {navn}", f"Device {funn.get('device_instance')}, {navn}")
                    + (t(f", på port {port}", f", on port {port}") if port else ""),
                    "forklaring": t(f"{lev}. Den bruker UDP {port} og ikke 47808. Skriv {ip}:{port} når du skanner.", f"{lev}. It uses UDP {port} and not 47808. Write {ip}:{port} when you scan.") if port
                    else t(f"{lev}. Den svarer på BACnet og kan leses.", f"{lev}. It answers BACnet and can be read."),
                    "enhet": funn}
        return {"status": "feil", "detalj": t(f"Ingen BACnet-svar fra {ip}", f"No BACnet answer from {ip}"),
                "forklaring": t("Spurt på 47808 og på de femten portene etter. Sitter enheten bak en gateway, er det gatewayens IP du skal spørre.",
                                "Asked on 47808 and on the fifteen ports after it. If the device sits behind a gateway, ask the IP of the gateway.")}

    return {"status": "feil", "detalj": t("Ukjent steg", "Unknown step"), "forklaring": steg}


@app.post("/api/ping")
async def ping_range(body: PingBody):
    """
    Which addresses answer ICMP.

    This exists to tell two very different silences apart. A BACnet sweep that
    finds nothing can mean the addresses are empty, or that the devices are
    there and the BACnet conversation is what is failing - and over a VPN the
    second is far more common. Ping answers that question directly: if six
    addresses reply to ping but none replied to Who-Is, the network is fine and
    the discovery is not.

    Read-only, and no BACnet traffic at all.
    """
    hosts = [a for x in body.adresser[:1024] for a in adresser_i(x, 1)] if body.adresser else adresser_i(body.subnet, 1024)

    sem = asyncio.Semaphore(max(1, min(200, body.concurrency)))
    svar = await asyncio.gather(
        *[_ping_one(ip, body.timeout_ms, sem) for ip in hosts]
    )
    lever = [ip for ip, ok in zip(hosts, svar) if ok]
    return {"status": "done", "checked": len(hosts), "alive": lever}


# ---------------------------------------------------------------- Modbus
# Read only, and by construction: nabe_modbus has no function code that writes. A device is an address of the form
# mb:host:port/unit; its points have the shape of BACnet points, so the table, the watch list, recording, export and
# the schematic need nothing special. Names, types and scale come from a register map the technician imports.
INNEBYGD = nk.Innebygd(DATA_DIR, nf)                                  # the lists of the makers, and what stands on the rail of each bus coupler
MODBUS_KART = nm.MapStore(DATA_DIR, INNEBYGD, lambda: SPRAAK_VAR.get() == "en")
_MB_KLIENTER: Dict[str, "nm.ModbusClient"] = {}


_MB_OPPRYDDER: List["asyncio.Task"] = []
MB_LEDIG_SEK = float(os.environ.get("NABE_MB_LEDIG") or 300)         # a connection nobody has used for five minutes is closed


def _mb_klient(p: Dict[str, Any]) -> "nm.ModbusClient":
    """One client per gateway or serial port, whatever the unit: the bus has one master and answers one request at a time.
    A gateway has few connections to give and a Niagara station is using one, so a connection that is not used is closed
    after a few minutes and opened again when it is needed."""
    k = _MB_KLIENTER.get(p["key"])
    if k is None:
        k = _MB_KLIENTER[p["key"]] = nm.make_client(p)
    k.last_used = time.monotonic()
    if not _MB_OPPRYDDER:
        _MB_OPPRYDDER.append(asyncio.create_task(_mb_rydd()))
    return k


async def _mb_slipp(klient: "nm.ModbusClient", adr: str) -> None:
    """A bus coupler gets its connection back as soon as it has answered. The first to connect is the only one that may write to it, and that is
    the controller: one that has been away for a moment must not come back and find NABE in its place."""
    if INNEBYGD.kort_besok(adr):
        klient.pust = nk.PUST
        if not klient._lock.locked():
            await klient.close()


async def _mb_rydd():
    while True:
        await asyncio.sleep(max(1.0, min(30.0, MB_LEDIG_SEK / 3)))
        for k in list(_MB_KLIENTER.values()):
            if time.monotonic() - getattr(k, "last_used", 0) > MB_LEDIG_SEK and not k._lock.locked():
                try:
                    await k.close()
                except Exception:
                    pass


async def _mb_lukk_alle() -> int:
    n = 0
    for k in list(_MB_KLIENTER.values()):
        try:
            await k.close()
            n += 1
        except Exception:
            pass
    return n


@app.on_event("shutdown")
async def _mb_ved_stopp():
    await _mb_lukk_alle()


@app.post("/api/modbus/koble-fra")
async def modbus_koble_fra():
    """Close every Modbus connection NABE holds, so the gateways have them back."""
    return {"status": "done", "lukket": await _mb_lukk_alle()}


class ModbusScanBody(BaseModel):
    subnet: str
    port: int = nm.MODBUS_PORT
    units: Optional[List[int]] = None
    timeout: float = 1.0
    framing: str = "tcp"            # "tcp" is Modbus TCP, "rtu" is RTU bytes in a TCP socket (a serial gateway that passes them through)


class ModbusTest(BaseModel):
    host: str
    port: int = nm.MODBUS_PORT
    unit: int = 1
    funksjon: int = 3
    start: int = 0
    antall: int = 10
    framing: str = "tcp"


def _mb_test_params(host: str, port: int, framing: str) -> Optional[Dict[str, Any]]:
    host = host.strip()
    if not re.fullmatch(r"[A-Za-z0-9.\-]{1,120}", host) or not 1 <= port <= 65535:
        return None
    scheme = "mr" if framing == "rtu" else "mb"
    return nm.parse_any(f"{scheme}:{host}:{port}/1")


@app.post("/api/modbus/test")
async def modbus_test(body: ModbusTest):
    """One read for the Modbus tester: the raw registers or bits, and how long the answer took. Only reads."""
    p = _mb_test_params(body.host, body.port, body.framing)
    kind = {v: k for k, v in nm.READ_FUNCTIONS.items()}.get(body.funksjon)
    if not p or not kind or not 0 <= body.unit <= 255 or not 0 <= body.start <= 65535 or not 1 <= body.antall <= 125:
        return {"status": "error", "error": t("Sjekk adresse, enhet, start og antall.", "Check address, unit, start and count.")}
    k = _mb_klient(p)
    fra = time.monotonic()
    try:
        if body.funksjon in (3, 4):
            verdier = await k.read_registers(body.unit, kind, body.start, body.antall)
        else:
            verdier = [int(x) for x in await k.read_bits(body.unit, kind, body.start, body.antall)]
    except nm.ModbusException as e:
        grunn = {1: t("Enheten støtter ikke denne funksjonen.", "The device does not support this function."),
                 2: t("Adressen finnes ikke i enheten.", "The address does not exist in the device."),
                 3: t("Enheten godtar ikke så mange i én lesing.", "The device does not accept that many in one read."),
                 10: t("Gatewayen har ingen vei til denne enheten.", "The gateway has no path to this unit."),
                 11: t("Gatewayen får ikke svar fra enheten.", "The gateway gets no answer from the unit.")}
        return {"status": "error", "error": f"{grunn.get(e.code, t('Enheten svarte med en feil.', 'The device answered with an error.'))} (exception {e.code:02d})"}
    except nm.ModbusError as e:
        stille = "timeout" in str(e)
        return {"status": "error", "error": t("Ingen svar fra enheten.", "No answer from the device.") if stille else f"{t('Fikk ikke lest', 'Could not read')}: {e}"}
    return {"status": "done", "verdier": verdier, "ms": round((time.monotonic() - fra) * 1000)}


class ModbusSlipp(BaseModel):
    host: str
    port: int = nm.MODBUS_PORT
    framing: str = "tcp"


@app.post("/api/modbus/test/slipp")
async def modbus_test_slipp(body: ModbusSlipp):
    """Hand the gateway its connection back when the tester is done with it."""
    p = _mb_test_params(body.host, body.port, body.framing)
    k = _MB_KLIENTER.get(p["key"]) if p else None
    if k is not None and not k._lock.locked():
        await k.close()
    return {"status": "done"}


@app.post("/api/modbus/scan")
async def modbus_scan(body: ModbusScanBody):
    """Find Modbus TCP servers in an address range, and the units behind them. Only reads."""
    hosts = adresser_i(body.subnet.strip(), 2048)
    port = max(1, min(65535, body.port))
    _MB_NETTOPP_BRUKT.clear()
    job = _new_job("modbus-scan")
    job["phase"] = f"tcp {port}"
    job["total"] = len(hosts)

    async def run():
        try:
            # A host NABE is connected to is there. It is not knocked on, and it is asked over the connection there is: a unit with room for one
            # at a time was gone from the list when somebody scanned again.
            inne = {k.host: k for k in _MB_KLIENTER.values() if k.port == port and k._writer is not None and isinstance(k, nm.RtuClient) == (body.framing == "rtu") and k.host in hosts}
            open_hosts = await nm.tcp_sweep([h for h in hosts if h not in inne], port, 0.6)
            open_hosts = sorted([*open_hosts, *inne], key=lambda h: tuple(int(x) for x in h.split(".")) if re.fullmatch(r"[\d.]+", h) else (0,))
            job["done"], job["phase"], job["total"] = len(hosts), t("enheter", "units"), len(open_hosts)
            devices: List[Dict[str, Any]] = []
            job["done"] = 0
            sem = asyncio.Semaphore(24)
            funnet = _modbus_funnet(job)

            async def one(h: str):
                async with sem:
                    # Behind a gateway the whole unit range takes a few minutes, so the job says which unit it is on
                    def framdrift(u: int, runde: int, antall: int):
                        job["phase"] = t(f"{h}: spør enhet {u}", f"{h}: asking unit {u}")
                    nokkel = f"{h}:{port}"
                    sett: List[int] = []
                    alene = False

                    def meld(d: Dict[str, Any]):
                        nonlocal alene
                        alene = alene or bool(d.get("answers_any_unit"))
                        sett.append(d["unit"])
                        funnet(d)
                    try:
                        her = await nm.scan_host(h, port, body.units, max(0.3, min(5.0, body.timeout)), "rtu" if body.framing == "rtu" else "tcp",
                                                 framdrift, meld, _mb_husket().get(nokkel), patient=len(open_hosts) <= 40, after=lambda k, l: _mb_kjenn_igjen(k, l, funnet), client=inne.get(h))
                        devices.extend(her)
                    finally:
                        _mb_husk(nokkel, sett, bare=alene)      # også når skannet stoppes
                job["done"] += 1
            await asyncio.gather(*[one(h) for h in open_hosts])
            # The MAC address of each host that is on the PC's own network (a host behind a router has none to give)
            loop = asyncio.get_running_loop()
            maker = dict(zip(sorted({d["ip"] for d in devices}), await asyncio.gather(*[loop.run_in_executor(None, nm.mac_for, h) for h in sorted({d["ip"] for d in devices})])))
            for d in devices:
                d.update(maker.get(d["ip"]) or {})
            devices.sort(key=lambda d: (tuple(int(x) for x in d["ip"].split(".")) if re.fullmatch(r"[\d.]+", d["ip"]) else (0,), d["unit"]))
            _modbus_kjente(devices)
            job["result"] = {"status": "done", "subnet": body.subnet, "mode": "modbus", "hosts_scanned": len(hosts),
                             "open_hosts": open_hosts, "count": len(devices), "devices": devices, "note": None}
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            raise
        except Exception as e:                    # a scan that fails says so instead of hanging
            job["status"] = "error"
            job["error"] = _bussfeil(e)
    job["task"] = asyncio.create_task(run())
    return {"status": "started", "job_id": job["id"]}


@app.get("/api/modbus/serial/porter")
def modbus_serial_porter():
    try:
        import serial  # noqa: F401
        har = True
    except ImportError:
        har = False
    return {"status": "done", "pyserial": har, "porter": nm.serial_ports()}


class ModbusSerialBody(BaseModel):
    port: str
    baud: int = 19200
    parity: str = "N"
    stopbits: int = 1
    units: Optional[List[int]] = None
    timeout: float = 0.6


@app.post("/api/modbus/serial/skann")
async def modbus_serial_skann(body: ModbusSerialBody):
    """Find the units on a serial Modbus RTU bus, one at a time. Only reads."""
    if not re.fullmatch(r"[A-Za-z0-9_./:\\-]+", body.port) or body.parity not in ("N", "E", "O") or body.stopbits not in (1, 2):
        return {"status": "error", "error": t("Ugyldig port eller innstilling", "Invalid port or setting")}
    baud = body.baud if body.baud in (1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200) else 19200
    units = [u for u in (body.units or range(1, 33)) if 1 <= u <= 247][:247]
    _MB_NETTOPP_BRUKT.clear()
    job = _new_job("modbus-scan")
    job["phase"] = f"{body.port} {baud}"
    job["total"] = len(units)

    async def run():
        try:
            def framdrift(u: int, runde: int, antall: int):
                job["phase"] = t(f"{body.port}: spør enhet {u}", f"{body.port}: asking unit {u}")
            for nk, k in list(_MB_KLIENTER.items()):         # Windows gives a serial port to one at a time, and NABE can be the one that has it
                if nk.startswith(f"ms:{body.port}@"):
                    async with k._lock:
                        await k.close()
            devices = await nm.scan_serial(body.port, baud, body.parity, body.stopbits, units, max(0.3, min(3.0, body.timeout)),
                                           framdrift, _modbus_funnet(job))
            _modbus_kjente(devices)
            job["result"] = {"status": "done", "subnet": body.port, "mode": "modbus-rtu", "hosts_scanned": 1, "open_hosts": [body.port],
                             "count": len(devices), "devices": devices, "note": None}
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            raise
        except nm.ModbusError as e:
            job["status"] = "error"
            job["error"] = _bussfeil(e)
        except Exception as e:
            job["status"] = "error"
            job["error"] = _bussfeil(e)
    job["task"] = asyncio.create_task(run())
    return {"status": "started", "job_id": job["id"]}


_MB_NETTOPP_BRUKT: set = set()      # adresser som fikk et kjent kart i det skannet som går nå

# Hvilke enhets-ID-er som har svart på hver maskin. Neste skann spør dem først, så anlegget står i lista med en gang.
MB_ENHETER_FIL = DATA_DIR / "modbus_enheter.json"


def _mb_husket() -> Dict[str, List[int]]:
    try:
        return nm.les_hel(MB_ENHETER_FIL, {})
    except OSError:
        return {}


def _mb_husk(nokkel: str, enheter: Iterable[int], bare: bool = False) -> None:
    """Legger enhetene til dem som er kjent fra før. Ingen tas bort: en enhet kan bomme en hel runde og likevel finnes. `bare` er for den som
    svarer på alle numre: da er de andre den samme, og de skal glemmes."""
    try:
        alle = nm.les_hel(MB_ENHETER_FIL, {})
    except OSError:
        return
    nye = sorted((set() if bare else {int(u) for u in alle.get(nokkel, [])}) | {int(u) for u in enheter if 1 <= int(u) <= 247})
    if not nye or nye == alle.get(nokkel):
        return
    alle[nokkel] = nye
    try:
        nm.skriv_hel(MB_ENHETER_FIL, json.dumps(alle))
    except OSError:
        pass                              # uten fila går neste skann bare i vanlig rekkefølge


def _modbus_funnet(job: Dict[str, Any]):
    """Hver enhet legges i jobben så snart den svarer, så den står i lista mens resten av skannet går."""
    underveis: Dict[str, Dict[str, Any]] = {}

    def funnet(d: Dict[str, Any]) -> None:
        d = dict(d)
        _modbus_kjente([d])
        if d.get("answers_any_unit"):               # de som er meldt fra samme sted, var den samme
            for a in [a for a, x in underveis.items() if (x.get("ip"), x.get("port")) == (d.get("ip"), d.get("port"))]:
                del underveis[a]
        underveis[d["address"]] = d
        job["devices"] = sorted(underveis.values(), key=lambda x: (str(x.get("ip") or ""), x.get("unit") or 0))
        job["found"] = len(underveis)
    return funnet


def _mb_kalt(d: Dict[str, Any], p: Dict[str, Any]) -> None:
    """A device that did not say what it is, is called what its registers say it is."""
    d["vendor_name"] = d.get("vendor_name") or p["lev"]
    if not d.get("model_name"):
        d["model_name"], d["object_name"] = p["navn"], f"{p['lev']} {p['navn']}"


async def _mb_kobler(klient: "nm.ModbusClient", adr: str, leverandor: str = "", paa_nytt: bool = False) -> Optional[str]:
    """Reads which terminals stand on a bus coupler, and keeps them as the register map of that address. "ny" the first time, "endret" when the
    rail is another than it was, "" when it is the same, and None for what is no coupler. Only reads."""
    p, kid = nm.parse_any(adr), INNEBYGD.kart_for(adr)
    d = await nk.les(klient, p["unit"], p["host"] if p["scheme"] == "mb" else "", leverandor, kjent=INNEBYGD.kobler(kid), paa_nytt=paa_nytt)
    if not d:
        return None
    hva, til = INNEBYGD.husk(adr, d)
    if til:
        MODBUS_KART.flytt_egne(kid, til)                     # the name somebody gave a sensor goes where the sensor went
    return hva


_MB_PROVD: Dict[str, float] = {}               # held against the lists of the makers without being any of them, and when


async def _mb_hvem(klient: "nm.ModbusClient", adr: str, enhet: int, leverandor: str = "") -> bool:
    """Is it a bus coupler, or an air handling unit whose register list came with NABE? Then it is given the list. Asked of a device nobody has
    given a map, or taken one from, and not again within the hour. Only reads."""
    if adr in MODBUS_KART.assignments() or MODBUS_KART.avvist(adr) or time.monotonic() - _MB_PROVD.get(adr, -9e9) < 3600:
        return False
    try:
        treff = {"kart": INNEBYGD.kart_for(adr)} if await _mb_kobler(klient, adr, leverandor) is not None else await nf.kjenn_igjen(klient, enhet, leverandor)
    except nm.ModbusError as e:
        # It stopped answering in the middle, and that is no answer: it is asked again in five minutes, or as soon as there is a connection
        if not str(e).startswith("connect"):
            _MB_PROVD[adr] = time.monotonic() - 3300
        return False
    if not treff:
        _MB_PROVD[adr] = time.monotonic()
        return False
    MODBUS_KART.assign(adr, treff["kart"])
    _MB_NETTOPP_BRUKT.add(adr)
    return True


async def _mb_kjenn_igjen(klient: "nm.ModbusClient", enheter: List[Dict[str, Any]], funnet) -> None:
    """The units of one host have answered. A bus with many of them on it is not kept waiting: there each is looked at when it is opened."""
    if len(enheter) > 3:
        return
    klient.timeout = max(1.0, klient.timeout)
    for d in enheter:
        if d["address"] not in MODBUS_KART.assignments() and await _mb_hvem(klient, d["address"], d["unit"], d.get("vendor_name", "")):
            funnet(d)


def _modbus_kjente(devices: List[Dict[str, Any]]) -> None:
    """A device of a kind that has had a register map before gets it again, with a note on the device saying so. One that uses the list of a
    maker is called what it is."""
    tilordnet = MODBUS_KART.assignments()
    for d in devices:
        fra = MODBUS_KART.fabrikk(tilordnet.get(d["address"]))
        if fra:
            _mb_kalt(d, fra)
            if d["address"] in _MB_NETTOPP_BRUKT:
                d["forslag"] = {"kart": tilordnet[d["address"]], "navn": INNEBYGD.navn(tilordnet[d["address"]], SPRAAK_VAR.get() == "en"), "brukt": True, "fabrikk": True}
            continue
        mid = MODBUS_KART.profile_for(d.get("vendor_name", ""), d.get("model_name", ""))
        if not mid:
            continue
        brukt = d["address"] not in tilordnet or d["address"] in _MB_NETTOPP_BRUKT
        if d["address"] not in tilordnet:
            MODBUS_KART.assign(d["address"], mid)
            _MB_NETTOPP_BRUKT.add(d["address"])
        d["forslag"] = {"kart": mid, "navn": (MODBUS_KART.load_map(mid) or {}).get("name", mid), "brukt": brukt}


def _modbus_points_job(body) -> Dict[str, Any]:
    mp = nm.parse_any(body.address)
    unit = mp["unit"]
    job = _new_job("points")
    job["phase"] = "modbus"

    async def run():
        try:
            client = _mb_klient(mp)
            ident: Dict[str, Any] = {}
            i: Dict[str, Any] = {}
            klemmer = None
            if INNEBYGD.kobler(MODBUS_KART.assignments().get(body.address)):
                klemmer = await _mb_kobler(client, body.address)          # is the rail what it was the last time?
                if klemmer is None:
                    MODBUS_KART.assign(body.address, None)                # there is something else on that address now
            pts, har_kart = MODBUS_KART.points_for(body.address)
            try:
                i = await client.device_identification(unit) if klemmer is None else {}
                ident = {"model-name": " ".join(x for x in (i.get("vendor"), i.get("product_name") or i.get("model_name")) if x),
                         "firmware-revision": i.get("revision", ""), "description": "Modbus TCP"}
            except (nm.ModbusError, nm.ModbusException):
                ident = {"description": "Modbus TCP"}
            nytt = not har_kart and await _mb_hvem(client, body.address, unit, i.get("vendor") or "")
            if nytt:
                pts, har_kart = MODBUS_KART.points_for(body.address)
            kid = MODBUS_KART.assignments().get(body.address)
            fra, kobler = MODBUS_KART.fabrikk(kid), INNEBYGD.kobler(kid)
            if fra and not (i.get("product_name") or i.get("model_name")):
                ident["model-name"] = f"{fra['lev']} {fra['navn']}"
            if kobler:
                ident["firmware-revision"] = kobler.get("fw", "")
            job["identity"] = ident
            job["total"], job["done"] = len(pts), 0
            nektet: set = set()
            grunn: Dict[str, str] = {}
            vals = await nm.read_points(client, unit, pts, nektet=nektet, grunn=grunn, **MODBUS_KART.lesing(body.address))
            if fra:
                INNEBYGD.rett(body.address, kid, pts, vals)
            tomme = INNEBYGD.vurder(kid, pts, vals, grunn) if kobler else {}
            if not vals:
                # Nothing at all: is anybody there? One that says no is there, and has nothing. One that says nothing is not an empty device.
                try:
                    await client.read_registers(unit, "holding", 0, 1)
                except nm.ModbusException as e:
                    if e.code in (0x0A, 0x0B):
                        raise
            # A device whose registers were named by hand has a map of its own, and in it stand the first hundred, whether the device has them
            # or not. One that has no name and gives no answer is not there: it is neither unread nor asked for again.
            # And the list of a maker is for every size and age of the product: what this one says it does not have, it does not have.
            egen = str(kid or "").startswith("Egen_")
            records, unread = [], 0
            for p in pts:
                rec = nm.point_record(p)
                if rec["objid"] in vals:
                    v = vals[rec["objid"]]
                    rec["value"] = v
                    rec["numeric"] = isinstance(v, (int, float)) and not isinstance(v, bool)
                    if rec["objid"] in tomme:
                        g = tomme[rec["objid"]]
                        rec["reliability"], rec["status"] = g["r"], ["fault"] if g["f"] else []
                        rec["mistet"] = g.get("sist")
                elif har_kart and not (egen and nm.uten_navn(p)) and not (fra and rec["objid"] in nektet):
                    rec["unread"] = True
                    unread += 1
                else:
                    continue                      # no map: only the registers the device has
                records.append(rec)
            counts: Dict[str, int] = {}
            for r in records:
                counts[r["type"]] = counts.get(r["type"], 0) + 1
            job["counts"] = counts
            job["result"] = {"status": "done", "partial": False, "address": body.address, "device_instance": unit,
                             "total_objects": len(pts) if har_kart and not egen and not fra else len(records), "type_counts": counts, "count": len(records), "unread": unread,
                             "rpm": None, "identity": ident, "points": records,
                             "modbus": {"map": kid, "raw": not har_kart, **({"lev": fra["lev"], "modell": fra["navn"], "navn": INNEBYGD.navn(kid, SPRAAK_VAR.get() == "en"), "nytt": nytt} if fra else {}),
                                        **({"klemmer": nk.antall(kobler), "endret": klemmer == "endret"} if kobler else {})}}
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            raise
        except Exception as e:
            job["status"] = "error"
            job["error"] = _bussfeil(e)
        finally:
            await _mb_slipp(_mb_klient(mp), body.address)
    job["task"] = asyncio.create_task(run())
    return {"status": "started", "job_id": job["id"]}


async def _modbus_poll(targets: Dict[str, List[str]], grunner: Optional[Dict[str, Dict[str, Any]]] = None) -> Dict[str, Dict[str, Any]]:
    """The present values of the points asked for, per Modbus device. A point that was not read is left out. `grunner` is told of each bus
    coupler what there is to say about the channels that gave no value."""
    out: Dict[str, Dict[str, Any]] = {}

    async def one(address: str, objids: List[str]):
        parsed = nm.parse_any(address)
        if not parsed or not objids:
            return
        unit = parsed["unit"]
        pts, _kart = MODBUS_KART.points_for(address)
        want = set(objids)
        sel = [p for p in pts if nm.point_record(p)["objid"] in want]
        klient = _mb_klient(parsed)
        async with _MB_KOE.setdefault(address, asyncio.Lock()):         # one round at a time, so that they do not stand in line for one that is silent
            if not sel or klient.hviler(unit):
                out[address] = {}
                return
            try:
                t0, fra, kid, grunn = time.perf_counter(), time.monotonic(), MODBUS_KART.assignments().get(address), {}
                out[address] = await nm.read_points(klient, unit, sel, grunn=grunn, **MODBUS_KART.lesing(address))
                if MODBUS_KART.fabrikk(kid):
                    INNEBYGD.rett(address, kid, sel, out[address])
                hort = klient.svarte.get(unit, -1.0) >= fra
                if grunner is not None and hort and INNEBYGD.kobler(kid):
                    grunner[address] = INNEBYGD.vurder(kid, sel, out[address], grunn)
                KONTAKT.noter(address, hort, (time.perf_counter() - t0) * 1000, time.time())
            except Exception:
                _feil("_modbus_poll")
                out[address] = {}
                KONTAKT.noter(address, False, 0.0, time.time())
            finally:
                await _mb_slipp(klient, address)
    await asyncio.gather(*[one(a, o) for a, o in targets.items()])
    return out


_MB_KOE: Dict[str, asyncio.Lock] = {}


def _modbus_detail(body) -> Dict[str, Any]:
    pts, _kart = MODBUS_KART.points_for(body.address)
    for p in pts:
        rec = nm.point_record(p)
        if rec["objid"] == body.objid:
            props = {"object-name": p["name"], "description": rec["description"], "units": rec["units"],
                     "modbus-function": p["function"], "modbus-address": p["address"], "data-type": p["type"],
                     "scale": p["scale"], "offset": p["offset"], "word-order": p["order"]}
            if p["bit"] is not None:
                props["bit"] = p["bit"]
            if p.get("klemme"):                          # a channel is read the way its terminal says, and where it sits is what there is to know
                nr, kanal, lapp = p["klemme"][:3]
                props = {"object-name": p["name"], "description": rec["description"], "units": rec["units"], "terminal": f"{nr}, {lapp}" if lapp else nr, "channel": kanal,
                         **{k: props[k] for k in ("modbus-function", "modbus-address", "scale", "offset") if p["type"] != "bool" or k.startswith("modbus")}}
            return {"status": "done", "objid": body.objid, "properties": props}
    return {"status": "error", "error": t("Fant ikke punktet i registerkartet", "Point not found in the register map")}


# ---------------------------------------------------------------- M-Bus
# The energy meters, through a converter that puts the two wires on the network. Read only: nabe_mbus can make the three frames
# that ask, and none that tell. A device is one meter, address mu:host:port/address, where the address is 1 to 250 or the eight
# digits of its serial number. A meter is read when somebody looks at it and at most once a minute: many of them run on a battery
# that is to last twelve years, and the wires have one master, which is somebody else's.
_MU_KLIENTER: Dict[str, "nmu.MBusKlient"] = {}
_MU_LEST: Dict[str, Dict[str, Any]] = {}              # address -> {"t": when, "telegram": what it said}
MU_HVILE = float(os.environ.get("NABE_MU_HVILE") or 60)
MU_LEDIG_SEK = 3.0                                     # the converter often has one connection to give, so it is not kept
MU_KJENTE_FIL = DATA_DIR / "mbus_kjente.json"


def _mu_sprak() -> int:
    return 1 if SPRAAK_VAR.get() == "en" else 0


def _mu_klient(p: Dict[str, Any]) -> "nmu.MBusKlient":
    k = _MU_KLIENTER.get(p["key"])
    if k is None:
        k = _MU_KLIENTER[p["key"]] = nmu.MBusKlient(p["vert"], p["port"])
    return k


async def _mu_slipp(k: "nmu.MBusKlient") -> None:
    """The line goes back to whoever owns it when nobody here has used it for a few seconds."""
    await asyncio.sleep(MU_LEDIG_SEK)
    if time.monotonic() - k.sist >= MU_LEDIG_SEK - 0.2 and not k.las.locked():
        await k.lukk()


async def _mu_les(adr: str, fersk: bool = False) -> Dict[str, Any]:
    """What the meter says, from its last telegram when that is less than a minute old."""
    p = nmu.tolk_adresse(adr)
    if not p:
        raise nmu.MBusFeil("address")
    h = _MU_LEST.get(adr)
    if h and time.time() - h["t"] < (5 if fersk else MU_HVILE):
        return h["telegram"]
    if not fersk and time.time() - _MU_TAUS.get(adr, 0.0) < 20:
        raise nmu.MBusFeil("timeout")           # it said nothing a moment ago, and the others on the wires are waiting
    k = _mu_klient(p)
    t0 = time.perf_counter()
    try:
        tele = await k.les(p["adr"])
    except nmu.MBusFeil:
        _MU_TAUS[adr] = time.time()
        KONTAKT.noter(adr, False, 0.0, time.time())
        raise
    finally:
        BAKGRUNN_MU.add(o := asyncio.create_task(_mu_slipp(k)))
        o.add_done_callback(BAKGRUNN_MU.discard)
    KONTAKT.noter(adr, True, (time.perf_counter() - t0) * 1000, time.time())
    _MU_LEST[adr] = {"t": time.time(), "telegram": tele}
    return tele


BAKGRUNN_MU: set = set()
_MU_TAUS: Dict[str, float] = {}


def _mu_kjente() -> Dict[str, List[str]]:
    try:
        return nm.les_hel(MU_KJENTE_FIL, {})
    except OSError:
        return {}


def _mu_husk(nokkel: str, adresser: Iterable[str]) -> None:
    try:
        alle = nm.les_hel(MU_KJENTE_FIL, {})
    except OSError:
        return
    nye = sorted(set(alle.get(nokkel, [])) | set(adresser), key=lambda a: (len(a) > 3, int(a)))
    if not nye or nye == alle.get(nokkel):
        return
    alle[nokkel] = nye
    try:
        nm.skriv_hel(MU_KJENTE_FIL, json.dumps(alle))
    except OSError:
        pass


class MbusScanBody(BaseModel):
    subnet: str
    port: Optional[int] = None         # empty: the usual ports of a converter
    fra: int = 1
    til: int = 250
    tid: float = 1.2                   # seconds a meter has to begin its answer. 300 baud needs more
    sekundaer: bool = True             # look for the ones without an address of their own, by serial number


@app.post("/api/mbus/scan")
async def mbus_scan(body: MbusScanBody):
    """Find M-Bus converters in an address range and the meters behind them. Only asks."""
    hosts = adresser_i(body.subnet.strip(), 2048)
    porter = [max(1, min(65535, body.port))] if body.port else list(nmu.PORTER)
    spraak = _mu_sprak()
    job = _new_job("mbus-scan")
    job["phase"] = "tcp " + ", ".join(map(str, porter))
    job["total"] = len(hosts)

    async def run():
        underveis: Dict[str, Dict[str, Any]] = {}
        omformere: List[str] = []
        try:
            aapne = []
            for port in porter:
                aapne += [(h, port) for h in await nm.tcp_sweep(hosts, port, 0.6)]
            job["done"], job["total"], job["phase"] = 0, len(aapne), t("målere", "meters")

            async def en(vert: str, port: int):
                p = {"vert": vert, "port": port, "key": f"mu:{vert}:{port}"}
                k = _mu_klient(p)
                k.tid = max(0.3, min(4.0, body.tid))
                nokkel = f"{vert}:{port}"
                kjent = [a for a in _mu_kjente().get(nokkel, [])]
                sett: set = set()

                def funnet(tele: Dict[str, Any]) -> None:
                    d = nmu.enhet(vert, port, tele, spraak)
                    if any(x.get("serienummer") == d["serienummer"] and x["vendor_name"] == d["vendor_name"] and x["ip"] == vert and x["port"] == port for x in underveis.values()):
                        return
                    sett.add(tele["adr"])
                    _MU_LEST[d["address"]] = {"t": time.time(), "telegram": tele}
                    KONTAKT.noter(d["address"], True, float(tele.get("svartid") or 0), time.time())
                    underveis[d["address"]] = d
                    job["devices"], job["found"] = list(underveis.values()), len(underveis)

                def framdrift(slag: str, n: int, av: int) -> None:
                    job["phase"] = t(f"{vert}: spør adresse {n}", f"{vert}: asking address {n}") if slag == "adresse" else t(f"{vert}: leter på serienummer {n}…", f"{vert}: looking by serial number {n}…").replace(" …", "…")
                try:
                    for a in kjent:                       # the ones that were here before come first
                        job["phase"] = t(f"{vert}: de som er kjent fra før", f"{vert}: those known from before")
                        try:
                            tele = await k.les(a)
                            tele["adr"] = a
                            funnet(tele)
                        except nmu.MBusFeil:
                            pass
                    if sett or await k.noen() or (body.port and len(hosts) == 1):
                        omformere.append(nokkel)
                        await k.skann([a for a in range(max(1, body.fra), min(250, body.til) + 1) if str(a) not in sett], funnet, framdrift, body.sekundaer)
                except nmu.MBusFeil:
                    pass
                finally:
                    _mu_husk(nokkel, sett)
                    await k.lukk()
                job["done"] += 1
            await asyncio.gather(*[en(h, p) for h, p in aapne])
            job["result"] = {"status": "done", "subnet": body.subnet, "mode": "mbus", "hosts_scanned": len(hosts), "open_hosts": omformere, "count": len(underveis), "devices": list(underveis.values()), "note": None}
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            raise
        except Exception as e:
            job["status"], job["error"] = "error", f"{type(e).__name__}: {e}"
    job["task"] = asyncio.create_task(run())
    return {"status": "started", "job_id": job["id"]}


def _mbus_points_job(body) -> Dict[str, Any]:
    job = _new_job("points")
    job["phase"] = "mbus"
    spraak = _mu_sprak()

    async def run():
        try:
            tele = await _mu_les(body.address, bool(body.paa_nytt))
            punkter = nmu.punkter(tele, spraak)
            job["identity"] = {"model-name": nmu.MEDIUM.get(tele.get("medium"), ("Måler", "Meter"))[spraak], "firmware-revision": str(tele.get("versjon") or ""), "description": f"M-Bus {tele.get('nummer', '')}"}
            counts: Dict[str, int] = {}
            for r in punkter:
                counts[r["type"]] = counts.get(r["type"], 0) + 1
            job["counts"] = counts
            job["result"] = {"status": "done", "partial": False, "address": body.address, "device_instance": body.device_instance, "total_objects": len(punkter), "type_counts": counts, "count": len(punkter), "unread": 0, "rpm": None,
                             "identity": job["identity"], "points": punkter, "mbus": {"lest": _MU_LEST[body.address]["t"], "hvile": MU_HVILE, "medium": tele.get("medium"), "status": tele.get("status")}}
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            raise
        except nmu.MBusFeil as e:
            job["status"] = "error"
            job["error"] = t("Måleren svarte ikke. Leser et annet anlegg på samme omformer nå, må det vente til det er ferdig", "The meter did not answer. If another system is reading on the same converter right now, this has to wait until it is done") if str(e) in ("no answer", "no data", "cut short") else _bussfeil(e)
        except Exception as e:
            job["status"], job["error"] = "error", f"{type(e).__name__}: {e}"
    job["task"] = asyncio.create_task(run())
    return {"status": "started", "job_id": job["id"]}


async def _mbus_poll(targets: Dict[str, List[str]]) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, Dict[str, float]]]:
    """The values of the points asked for, and when each was read. One meter after the other: there is one pair of wires."""
    ut: Dict[str, Dict[str, Any]] = {}
    tider: Dict[str, Dict[str, float]] = {}
    for a, objids in targets.items():
        vil = set(objids)
        try:
            tele = await _mu_les(a)
        except nmu.MBusFeil:
            ut[a] = {}
            continue
        ut[a] = {p["objid"]: p["value"] for p in nmu.punkter(tele) if p["objid"] in vil}
        tider[a] = {o: _MU_LEST[a]["t"] for o in ut[a]}
    return ut, tider


def _mbus_detail(body) -> Dict[str, Any]:
    h = _MU_LEST.get(body.address)
    for p in nmu.punkter(h["telegram"], _mu_sprak()) if h else []:
        if p["objid"] == body.objid:
            m = p["mbus"]
            return {"status": "done", "objid": body.objid, "properties": {"object-name": p["name"], "description": p["description"], "units": p["units"], "present-value": p["value"], "serial-number": h["telegram"].get("nummer", ""),
                                                                         "manufacturer": h["telegram"].get("produsent", ""), "storage-number": m.get("lager", 0), "tariff": m.get("tariff", 0), "read-at": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(h["t"]))}}
    return {"status": "error", "error": t("Fant ikke verdien i telegrammet", "Did not find the value in the telegram")}


# ---------------------------------------------------------------- what is there that does not speak BACnet
class AnnetScanBody(BaseModel):
    subnet: str = ""
    adresser: List[str] = []           # these instead of a range


@app.post("/api/annet/scan")
async def annet_scan(body: AnnetScanBody):
    """Ask each address who it is in the languages of Beckhoff, Niagara and OPC UA. One question each, nothing is logged in to."""
    hosts = adresser_i(body.subnet.strip(), 1024) if body.subnet.strip() else [a for x in body.adresser[:1024] for a in adresser_i(x, 1)]
    egne = {k["ip"] for k in list_interfaces()}                   # this PC may have TwinCAT or a station of its own
    hosts = [h for h in hosts if h not in egne]
    job = _new_job("annet-scan")
    job["total"], job["phase"], job["annet"] = len(hosts), t("annet utstyr", "other equipment"), {}

    async def run():
        try:
            def funnet(h: str, r: Dict[str, Any]) -> None:
                job["annet"].setdefault(h, []).append(r)
                job["found"] = len(job["annet"])

            def framdrift(n: int, _av: int) -> None:
                job["done"] = n
            ut = await nabe_annet.hvem(hosts, str(kort_for(hosts[0]) or "0.0.0.0") if hosts else "0.0.0.0", funnet, framdrift)
            job["result"] = {"status": "done", "annet": ut, "count": len(ut)}
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            raise
        except Exception as e:
            job["status"], job["error"] = "error", f"{type(e).__name__}: {e}"
    job["task"] = asyncio.create_task(run())
    return {"status": "started", "job_id": job["id"]}


# ------------------------------------------------------------------ who made it, from its own web page
_WEB_LEVERANDOR = [
    ("Regin", r"\bregin\b|exo\s?(?:flex|designer|dom)|corrigo"), ("Beckhoff", r"beckhoff|twincat"), ("WAGO", r"\bwago\b"),
    ("Siemens", r"siemens|simatic|desigo|climatix"), ("Schneider Electric", r"schneider|ecostruxure|modicon|andover|satchwell"),
    ("Honeywell", r"honeywell|spyder|\bxl\s?\d{2,}"), ("Johnson Controls", r"johnson controls|metasys"), ("Distech", r"distech|eclypse"),
    ("Tridium Niagara", r"niagara|tridium|\bjace\b"), ("Carel", r"\bcarel\b"), ("Saia", r"\bsaia\b"), ("Kieback&Peter", r"kieback"),
    ("Moxa", r"\bmoxa\b"), ("ABB", r"\babb\b"), ("Eaton", r"\beaton\b"), ("Danfoss", r"danfoss"), ("Grundfos", r"grundfos"),
    ("Hitachi", r"hitachi"), ("Daikin", r"daikin"), ("Mitsubishi", r"mitsubishi"), ("Trend", r"trend control"),
]


async def _web_avtrykk(ip: str) -> Dict[str, Any]:
    """The front page of a device on port 80 or 443, read once: the title, the Server header, the name a login asks for (a page
    that wants a password still says that much), and from those who made it. Nothing is sent but the request for the page, and
    no password is tried."""
    ut: Dict[str, Any] = {}
    for port in (443, 80):
        try:
            r, w = await asyncio.wait_for(asyncio.open_connection(ip, port, ssl=nabe_annet.tls_for_hvem() if port == 443 else None), timeout=2.0)
            w.write(f"GET / HTTP/1.0\r\nHost: {ip}\r\nUser-Agent: NABE\r\nAccept: text/html\r\nConnection: close\r\n\r\n".encode())
            await w.drain()
            data = await asyncio.wait_for(r.read(40000), timeout=2.5)
            w.close()
        except Exception:
            continue
        head, _, body = data.partition(b"\r\n\r\n")
        tekst = head.decode("latin-1", "replace")
        status = (tekst.split("\r\n", 1)[0].split(" ", 2) + ["", ""])[1]
        hode = {l.split(":", 1)[0].strip().lower(): l.split(":", 1)[1].strip() for l in tekst.split("\r\n")[1:] if ":" in l}
        html = body.decode("utf-8", "replace")
        m = re.search(r"<title[^>]*>(.*?)</title>", html, re.I | re.S)
        titel = re.sub(r"\s+", " ", m.group(1)).strip()[:120] if m else ""
        realm = (re.search(r'realm="?([^",]+)', hode.get("www-authenticate", ""), re.I) or [None, ""])[1]
        samlet = " ".join([titel, hode.get("server", ""), realm, html[:6000]]).lower()
        lev = next((navn for navn, rx in _WEB_LEVERANDOR if re.search(rx, samlet)), "")
        ut = {"port": port, "status": status, "tittel": titel, "server": hode.get("server", ""), "realm": realm, "leverandor": lev,
              "innlogging": status in ("401", "403")}
        if titel or lev or realm:
            break
    return ut


class WebAvtrykkBody(BaseModel):
    adresser: List[str]


@app.post("/api/web-avtrykk")
async def web_avtrykk(body: WebAvtrykkBody):
    """Who made each device, from its web page, for a list of IP addresses (at most 80). Reads the front page and nothing else."""
    ips = []
    for a in body.adresser[:80]:
        try:
            ipaddress.IPv4Address(a)
            ips.append(a)
        except ValueError:
            pass
    sem = asyncio.Semaphore(12)

    loop = asyncio.get_running_loop()

    async def en(ip: str):
        async with sem:
            w = await _web_avtrykk(ip)
            m = await loop.run_in_executor(None, nm.mac_for, ip)          # only for a machine on the PC's own network
            return ip, {**w, **m}
    return {"status": "done", "avtrykk": dict(await asyncio.gather(*[en(i) for i in sorted(set(ips))]))}


class ModbusUtforsk(BaseModel):
    address: str
    til: int = 1200


@app.post("/api/modbus/utforsk")
async def modbus_utforsk(body: ModbusUtforsk):
    """Find which addresses of a Modbus device answer, and keep them as a register map the technician can name. Only reads."""
    p = nm.parse_any(body.address)
    if not p:
        return {"status": "error", "error": t("Ikke en Modbus-enhet", "Not a Modbus device")}
    til = max(50, min(10000, body.til))
    job = _new_job("modbus-utforsk")
    job["phase"] = t("leser registre", "reading registers")

    async def run():
        try:
            def fremdrift(n, tot):
                job["done"], job["total"] = n, tot
            await _mb_hvem(_mb_klient(p), body.address, p["unit"])
            kid = MODBUS_KART.assignments().get(body.address)
            if INNEBYGD.kobler(kid):
                # What a coupler has is what stands on it, and it tells that itself. It is asked again, and nothing is looked for between its registers.
                await _mb_kobler(_mb_klient(p), body.address, paa_nytt=True)
                pts = INNEBYGD.punkter(kid) or []
                job["result"] = {"status": "done", "count": len(pts), "kart": kid, "klemmer": nk.antall(INNEBYGD.kobler(kid)),
                                 "per_funksjon": {k: sum(1 for x in pts if x["function"] == k) for k in ("holding", "input", "coil", "discrete")}}
                job["status"] = "done"
                await _mb_slipp(_mb_klient(p), body.address)
                return
            pts = await nm.discover(_mb_klient(p), p["unit"], til, progress=fremdrift)
            if not pts:
                job["status"] = "error"
                job["error"] = t("Ingen registre svarte i dette området.", "No registers answered in this range.")
                return
            # The registers of a known product keep the names they have in its list, beside what else was found
            fra = MODBUS_KART.assignments().get(body.address)
            if MODBUS_KART.fabrikk(fra):
                svarte = {(x["function"], x["address"]) for x in pts}
                kjent = [x for x in (MODBUS_KART.load_map(fra) or {"points": []})["points"] if x["address"] >= til or (x["function"], x["address"]) in svarte]
                tatt = {(x["function"], x["address"] + n) for x in kjent for n in range(1 if x["type"] == "bool" else nm.TYPES[x["type"]])}
                pts = sorted(kjent + [x for x in pts if (x["function"], x["address"]) not in tatt], key=lambda x: (x["function"], x["address"]))
            kid = MODBUS_KART.save_map(f"Utforsket {body.address}", {"points": pts})
            MODBUS_KART.assign(body.address, kid)
            job["result"] = {"status": "done", "count": len(pts), "kart": kid,
                             "per_funksjon": {k: sum(1 for x in pts if x["function"] == k) for k in ("holding", "input", "coil", "discrete")}}
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            raise
        except Exception as e:
            job["status"] = "error"
            job["error"] = _bussfeil(e)
    job["task"] = asyncio.create_task(run())
    return {"status": "started", "job_id": job["id"]}


def _diff_kort(diff: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """What a re-imported list changed, with at most six examples of each kind. None when the list is new."""
    if diff is None:
        return None
    return {k: ({"antall": len(v), "eksempler": v[:6]} if isinstance(v, list) else v) for k, v in diff.items()}


@app.get("/api/modbus/kart")
def modbus_kart():
    return {"status": "done", "kart": MODBUS_KART.list_maps(), "tilordning": MODBUS_KART.assignments()}


@app.get("/api/modbus/kart/innhold")
def modbus_kart_innhold(id: str):
    """The points of a stored register map, for downloading it again with the changes made in the app."""
    m = MODBUS_KART.load_map(id)
    if m is None:
        return {"status": "error", "error": t("Ukjent registerkart", "Unknown register map")}
    return {"status": "done", "navn": m["name"], "punkter": m["points"]}


class ModbusKartBody(BaseModel):
    navn: str = ""
    tekst: str = ""
    innhold: str = ""                   # the file as base64 (Excel is not text); `tekst` is the same for a text file
    filnavn: str = ""
    base: Optional[int] = None          # 0 or 1: how the addresses in the file count. Left out, it is worked out.
    real_skala: float = 0.1             # Regin EXOL reals (R) are whole numbers in the register, scaled


# The list readers (register map, ETS export) say what is wrong in English. This is what a Norwegian user sees.
_LISTEFEIL = (
    (r"^row (\d+): ", "rad \\1: "), (r"unknown function (.*)", "ukjent funksjon \\1"), (r"bad address (.*)", "ugyldig adresse \\1"),
    (r"address out of range: (.*)", "adressen er utenfor området: \\1"), (r"unknown type (.*)", "ukjent type \\1"),
    (r"unknown word order (.*)", "ukjent ordrekkefølge \\1"), (r"scale and offset must be numbers", "skala og offset må være tall"),
    (r"bit must be 0 to 15", "bit må være 0 til 15"), (r"not a valid Excel file", "ikke en gyldig Excel-fil"),
    (r"the Excel sheet is too large", "Excel-arket er for stort"), (r"the Excel file has no sheets", "Excel-fila har ingen ark"),
    (r"no address column found \(the columns are: (.*?)\)\..*", "fant ingen adressekolonne (kolonnene er: \\1)"),
    (r"(\S+) (\d+) is in the map twice", "\\1 \\2 står to ganger i kartet"), (r"the map has no points", "kartet har ingen punkter"),
    (r"the file is empty", "fila er tom"), (r"no address column in the file", "fant ingen adressekolonne i fila"),
    (r"(\S+) is in the list twice", "\\1 står to ganger i lista"), (r"the list has no group addresses", "lista har ingen gruppeadresser"),
    (r"not a valid zip file", "ikke en gyldig zip-fil"), (r"the project file is too large", "prosjektfila er for stor"),
    (r"the project has no group addresses", "prosjektet har ingen gruppeadresser"),
    (r"the project is password protected or has no group addresses.*", "prosjektet har passord eller ingen gruppeadresser. Eksporter gruppeadressene fra ETS som CSV i stedet"),
)


# What a gateway or a device did, as a person says it, and what can be done about it where something can.
_BUSSFEIL = (
    (r"the gateway has no free tunnel", "Gatewayen har ingen ledig tunnel. ETS, SD-anlegget eller en NABE som nettopp ble lukket holder den. En tunnel ingen bruker, slippes som regel etter to minutter.",
     "The gateway has no free tunnel. ETS, the BMS or a NABE that was just closed is holding it. A tunnel nobody uses is usually let go after two minutes."),
    (r"the gateway did not answer the connection request", "Gatewayen svarte ikke på oppkoblingen.", "The gateway did not answer the connection request."),
    (r"the gateway does not offer a tunnel of this kind", "Gatewayen tilbyr ikke denne typen tunnel. Den kan være satt til bare KNX Secure.", "The gateway does not offer this kind of tunnel. It may be set to KNX Secure only."),
    (r"the gateway refused the connection(.*)", "Gatewayen avviste oppkoblingen\\1.", "The gateway refused the connection\\1."),
    (r"the gateway did not acknowledge the read", "Gatewayen kvitterte ikke på lesingen.", "The gateway did not acknowledge the read."),
    (r"not connected", "Forbindelsen til gatewayen er brutt.", "The connection to the gateway is gone."),
    (r"could not listen to the routing group (\S+): (.*)", "Fikk ikke lyttet på routinggruppen \\1: \\2", "Could not listen to the routing group \\1: \\2"),
    (r"timeout", "Enheten svarte ikke i tide.", "The device did not answer in time."), (r"no answer", "Enheten svarte ikke.", "The device did not answer."),
    (r"connection closed", "Enheten brøt forbindelsen.", "The device closed the connection."),
    (r"connect (\S+):(\d+): .*", "Fikk ikke kontakt med \\1 på port \\2.", "No contact with \\1 on port \\2."),
    (r"Modbus exception 0x0a .*", "Gatewayen har ingen vei til denne enheten.", "The gateway has no path to this unit."),
    (r"Modbus exception 0x0b .*", "Gatewayen får ikke svar fra enheten.", "The gateway gets no answer from the unit."),
    (r"closed", "Omformeren brøt forbindelsen.", "The converter closed the connection."), (r"not a telegram|checksum", "Svaret fra måleren var ikke et gyldig M-Bus-telegram.", "The answer from the meter was not a valid M-Bus telegram."),
    (r"CI ([0-9A-F]{2})", "Måleren svarte med et slags telegram NABE ikke leser (CI \\1).", "The meter answered with a kind of telegram NABE does not read (CI \\1)."),
    (r"bad frame length|bad register read|short register answer|bad bit read|short bit answer", "Svaret fra enheten var ikke gyldig Modbus.", "The answer from the device was not valid Modbus."),
    (r"bad CRC in the answer", "Feil sjekksum i svaret. Sjekk baudrate, paritet og terminering.", "Wrong checksum in the answer. Check the baud rate, the parity and the termination."),
    (r"the answer is from unit (\d+), not (\d+)", "Svaret kom fra enhet \\1, ikke \\2.", "The answer came from unit \\1, not \\2."),
    (r"serial port (\S+): (.*)", "Serieporten \\1: \\2", "Serial port \\1: \\2"),
    (r"pyserial is not installed.*", "pyserial mangler, så NABE får ikke åpnet en serieport.", "pyserial is missing, so NABE cannot open a serial port."),
    (r"the point is not in the register map", "Punktet finnes ikke i registerkartet.", "The point is not in the register map."),
)


def _bussfeil(e: Exception) -> str:
    """In the language asked for. What the program itself stumbled in keeps its kind of error, for whoever is to find it."""
    for monster, nb, en in _BUSSFEIL:
        m = re.fullmatch(monster, str(e))
        if m:
            return t(m.expand(nb), m.expand(en))
    return _listefeil(e) if isinstance(e, (nm.ModbusError, nm.MapError, nkx.KnxError, nmu.MBusFeil)) else f"{type(e).__name__}: {e}"


def _listefeil(e: Exception) -> str:
    en = str(e)
    nb = en
    for monster, norsk in _LISTEFEIL:
        nb = re.sub(monster, norsk, nb)
    return t(nb[:1].upper() + nb[1:], en[:1].upper() + en[1:])


@app.post("/api/modbus/kart")
def modbus_kart_lagre(body: ModbusKartBody):
    """Import a register map (JSON or CSV). It is checked, and what is wrong is said by row."""
    import base64
    try:
        data = base64.b64decode(body.innhold, validate=False) if body.innhold else body.tekst.encode("utf-8")
    except Exception:
        return {"status": "error", "error": t("Kunne ikke lese filen", "Could not read the file")}
    if len(data) > 8_000_000:
        return {"status": "error", "error": t("Registerkartet er for stort", "The register map is too large")}
    try:
        parsed = nm.parse_map_bytes(data, body.filnavn, base=body.base if body.base in (0, 1) else None, real_scale=body.real_skala or 0.1)
    except (nm.MapError, ValueError) as e:
        return {"status": "error", "error": _listefeil(e)}
    parsed["meta"] = {"filnavn": body.filnavn, "importert": time.time(), "bytes": len(data)}
    kid, diff = MODBUS_KART.save_merge(body.navn, parsed)
    return {"status": "done", "id": kid, "punkter": len(parsed["points"]), "base": parsed["base"], "merknader": parsed["notes"],
            "format": parsed["format"], "endringer": _diff_kort(diff)}


class ModbusTilordne(BaseModel):
    address: str
    kart: Optional[str] = None
    vendor: str = ""                    # what the device said it was: the map is remembered for that kind of device
    model: str = ""


@app.post("/api/modbus/tilordne")
def modbus_tilordne(body: ModbusTilordne):
    if not nm.parse_any(body.address):
        return {"status": "error", "error": t("Ikke en Modbus-enhet", "Not a Modbus device")}
    if body.kart and MODBUS_KART.load_map(body.kart) is None:
        return {"status": "error", "error": t("Ukjent registerkart", "Unknown register map")}
    MODBUS_KART.assign(body.address, body.kart)
    MODBUS_KART.avvis(body.address, not body.kart)      # said no to: it is not to be recognised as the same again the next time
    if not MODBUS_KART.fabrikk(body.kart):              # a maker's list goes with the registers it fits, not with a name
        MODBUS_KART.learn(body.vendor, body.model, body.kart)
    return {"status": "done"}


class KanalHvem(BaseModel):
    address: str
    hvem: Dict[str, Optional[Dict[str, str]]]


@app.post("/api/modbus/kobler/hvem")
def modbus_kobler_hvem(body: KanalHvem):
    """Which sensor each channel of a bus coupler is, found by the page. Kept with the coupler. Nothing is sent to it."""
    if not INNEBYGD.hvem_er(body.address, body.hvem):
        return {"status": "error", "error": t("Ikke en busskobler NABE har lest", "Not a bus coupler NABE has read")}
    pts, _kart = MODBUS_KART.points_for(body.address)
    return {"status": "done", "punkter": {nm.point_record(p)["objid"]: {"til": p.get("til"), "description": p["description"]} for p in pts if p.get("klemme")}}


class PunktRediger(BaseModel):
    address: str
    objid: str
    felter: Dict[str, Any]


@app.post("/api/modbus/punkt")
def modbus_punkt(body: PunktRediger):
    """Rename a Modbus point, or change its scale, unit, type or word order, in the register map the device uses."""
    if not nm.parse_any(body.address):
        return {"status": "error", "error": t("Ikke en Modbus-enhet", "Not a Modbus device")}
    try:
        kid, delt = MODBUS_KART.edit_point(body.address, body.objid, body.felter)
    except (nm.MapError, ValueError) as e:
        return {"status": "error", "error": _bussfeil(e)}
    return {"status": "done", "kart": kid, "delt": delt}


@app.post("/api/knx/punkt")
def knx_punkt(body: PunktRediger):
    """Rename a group address, or give it a description or a datapoint type, in the ETS list the gateway uses."""
    if not nkx.parse_address(body.address):
        return {"status": "error", "error": t("Ikke en KNX-gateway", "Not a KNX gateway")}
    try:
        ga = int(body.objid.split(",")[1])
        kid, delt = KNX_LISTER.edit_point(body.address, ga, body.felter)
    except (IndexError, ValueError, nkx.KnxError) as e:
        return {"status": "error", "error": _bussfeil(e)}
    return {"status": "done", "kart": kid, "delt": delt}


class ModbusSlett(BaseModel):
    kart: str


@app.post("/api/modbus/slett")
def modbus_slett(body: ModbusSlett):
    f = MODBUS_KART.maps / f"{re.sub(r'[^A-Za-z0-9_.-]+', '_', body.kart)}.json"
    try:
        f.unlink()
    except OSError:
        return {"status": "error", "error": t("Fant ikke registerkartet", "Register map not found")}
    for a, m in list(MODBUS_KART.assignments().items()):
        if m == body.kart:
            MODBUS_KART.assign(a, None)
    return {"status": "done"}


# ------------------------------------------------------------------------ KNX
# Read only: nabe_knx can send a GroupValueRead and nothing else. A device is a KNXnet/IP gateway, address kx:host:port;
# its points are the group addresses of an ETS list the technician imports, in the shape of BACnet points. One tunnel is
# held open per gateway and listens: KNX is event driven, so a poll returns the last value each address was heard with,
# and an address nobody has spoken on is asked for once, at a pace the bus can bear.
KNX_LISTER = nkx.GroupStore(DATA_DIR)
_KNX_ROR: Dict[str, "nkx.KnxTunnel"] = {}
_KNX_LAS: Dict[str, asyncio.Lock] = {}
_KNX_RENNER: Dict[str, "asyncio.Task"] = {}
_KNX_OPPRYDDER: List["asyncio.Task"] = []
_KNX_TIDER: Dict[str, Dict[str, float]] = {}      # gateway -> point -> when it was last heard, for the last poll
_KNX_SPURT: Dict[Any, float] = {}              # (gateway, group address) -> when it was last asked for
KNX_SPOR_PAUSE = 600.0                          # an address that did not answer is not asked again for ten minutes
KNX_MAKS_LESINGER = 120                         # reads one load may send before it answers; the rest goes on in the background
KNX_MAKS_BAKGRUNN = 4000                        # addresses the background reader asks for after a load
KNX_TEMPO = 10.0                                # questions a second by default; the bus can bear more, and the pace follows its load
_KNX_BAK: Dict[str, Dict[str, Any]] = {}        # gateway -> {kjorer, spurt, total, task}


KNX_FERSK = 900.0                               # a value heard in the last quarter hour is not asked for again


def _knx_lesekø(liste: List[Dict[str, Any]], values: Dict[int, Any], linje: str = "") -> List[int]:
    """The addresses to ask for, most useful first. Never those whose objects have the read flag off, and not those heard
    lately. Among the rest the ones with an object on the gateway's own line come first (that is where the answer comes
    from), then those the project does not place on any line, then those that live only on other lines and have to be
    reached through the couplers. Within each, an object with the read flag on comes before one that says nothing."""
    na = time.time()
    uten = [p for p in liste if p["ga"] not in values or na - values[p["ga"]]["t"] > KNX_FERSK]

    def rang(p: Dict[str, Any]) -> int:
        l = p.get("linjer")
        sted = 0 if (linje and l and linje in l) else 1 if not l or not linje else 2
        return sted * 2 + (0 if p.get("leser") is True else 1)
    ute = [p for p in uten if p.get("leser") is not False]
    return [p["ga"] for p in sorted(ute, key=rang)]


def _knx_ikke_spurt(key: str, gas: List[int]) -> List[int]:
    na = time.monotonic()
    return [g for g in gas if na - _KNX_SPURT.get((key, g), -1e9) > KNX_SPOR_PAUSE]


def _knx_noter(key: str, gas: List[int]) -> None:
    na = time.monotonic()
    for g in gas:
        _KNX_SPURT[(key, g)] = na
    if len(_KNX_SPURT) > 20000:
        for k in sorted(_KNX_SPURT, key=_KNX_SPURT.get)[:5000]:
            _KNX_SPURT.pop(k, None)


async def _knx_tunnel(host: str, port: int) -> "nkx.KnxTunnel":
    """The open tunnel to a gateway, opened when it is needed. One per gateway: a gateway has few tunnels to give."""
    key = f"{host}:{port}"
    lock = _KNX_LAS.setdefault(key, asyncio.Lock())
    async with lock:
        tun = _KNX_ROR.get(key)
        if tun is not None and tun.connected:
            tun.last_used = time.monotonic()
            return tun
        if tun is not None:
            await tun.close()
        tun = nkx.KnxRouting(host, port, 3.0, os.environ.get("NABE_KNX_IFACE", "")) if nkx.is_multicast(host) else nkx.KnxTunnel(host, port, 3.0)
        await tun.connect()
        # What this gateway heard last time is there at once, with its age; what is old is asked for again
        for ga, tel in KNX_LISTER.last_verdier(key).items():
            tun.values.setdefault(ga, tel)
        _KNX_ROR[key] = tun
        if not _KNX_OPPRYDDER:
            _KNX_OPPRYDDER.append(asyncio.create_task(_knx_rydd()))
        return tun


async def _knx_rydd():
    """A tunnel nobody has used for five minutes is closed, so the gateway gets its tunnel back."""
    while True:
        await asyncio.sleep(60)
        for key, tun in list(_KNX_ROR.items()):
            try:
                KNX_LISTER.lagre_verdier(key, dict(tun.values))
            except Exception:
                _feil("_knx_rydd")
                pass
            if time.monotonic() - tun.last_used > 300:
                _KNX_ROR.pop(key, None)
                await tun.close()


async def _knx_bakgrunn(key: str, tun: "nkx.KnxTunnel", gas: List[int]) -> None:
    """Ask the bus for each address once, without holding anything up: what answers lands in the values the tunnel keeps.

    One tunnel can only have one question out at a time, so on a slow line (a VPN) the acknowledgements, not the bus, set the
    pace. When the asking is clearly slower than what was set, a second tunnel is opened if the gateway has one to give, and the two
    share one pace, so the line carries twice as much and the bus no more than chosen. The pace also follows the bus: when much is
    being said on it, the asking slows down by itself. One lost acknowledgement does not stop the run."""
    st = _KNX_BAK[key]
    st.update(kjorer=True, total=len(gas), spurt=0, feil=0, tunneler=1, rate=0.0, bremset=False)
    loop = asyncio.get_running_loop()
    kø: asyncio.Queue = asyncio.Queue()
    for ga in gas:
        kø.put_nowait(ga)
    sty = {"pause": 1.0 / float(st.get("tempo") or KNX_TEMPO), "neste": loop.time(), "seq0": tun.seq, "t0": loop.time(), "n": 0, "start": loop.time()}
    ekstra: List["nkx.KnxTunnel"] = []

    async def plass() -> None:
        grunn = 1.0 / float(st.get("tempo") or KNX_TEMPO)
        sty["n"] += 1
        if sty["n"] % 20 == 0:
            busrate = (tun.seq - sty["seq0"]) / max(1.0, loop.time() - sty["t0"])
            if busrate > 25:
                sty["pause"] = min(0.6, sty["pause"] * 1.5)
            elif busrate < 10 and sty["pause"] > grunn:
                sty["pause"] = max(grunn, sty["pause"] / 1.25)
            elif busrate <= 15:
                sty["pause"] = grunn
            sty["seq0"], sty["t0"] = tun.seq, loop.time()
            st["bremset"] = sty["pause"] > grunn * 1.05
            st["rate"] = round(st["spurt"] / max(1.0, loop.time() - sty["start"]), 1)
        mitt = max(sty["neste"], loop.time() - 0.3)
        sty["neste"] = mitt + sty["pause"]
        if mitt > loop.time():
            await asyncio.sleep(mitt - loop.time())

    async def arbeider(tn: "nkx.KnxTunnel") -> None:
        while True:
            try:
                ga = kø.get_nowait()
            except asyncio.QueueEmpty:
                return
            if not tn.connected:
                return
            await plass()
            try:
                await tn.read(ga)
            except nkx.KnxError:
                st["feil"] += 1
                if st["feil"] > 25:          # the gateway has stopped answering: no point in asking on
                    while not kø.empty():
                        kø.get_nowait()
                    return
                await asyncio.sleep(0.8)
                continue
            st["spurt"] += 1

    async def vurder() -> None:
        await asyncio.sleep(6.0)
        maal = 1.0 / sty["pause"]
        oppnaadd = st["spurt"] / max(1.0, loop.time() - sty["start"])
        if oppnaadd < 0.7 * maal and kø.qsize() > 40 and tun.connected and not getattr(tun, "routing", False):
            t2 = nkx.KnxTunnel(tun.host, tun.port, 3.0)
            try:
                await t2.connect()
            except nkx.KnxError:
                return                          # the gateway has no tunnel to spare: the one goes on alone
            t2.values = tun.values              # what the second hears lands in the same place
            ekstra.append(t2)
            st["tunneler"] = 2
            oppgaver.append(asyncio.create_task(arbeider(t2)))

    oppgaver = [asyncio.create_task(arbeider(tun)), asyncio.create_task(vurder())]
    try:
        while oppgaver and not all(o.done() for o in oppgaver):
            await asyncio.wait(oppgaver, timeout=1.0)
        await asyncio.gather(*oppgaver, return_exceptions=True)
    except asyncio.CancelledError:
        for o in oppgaver:
            o.cancel()
        raise
    finally:
        for t2 in ekstra:
            try:
                await t2.close()
            except Exception:
                pass
        st["kjorer"] = False
        st["tunneler"] = 1


@app.get("/api/knx/lesestatus")
async def knx_lesestatus(address: str):
    """How far the background reading of a gateway has come, for the progress line."""
    parsed = nkx.parse_address(address)
    st = _KNX_BAK.get(f"{parsed[0]}:{parsed[1]}") if parsed else None
    tun = _KNX_ROR.get(f"{parsed[0]}:{parsed[1]}") if parsed else None
    return {"status": "done", "kjorer": bool(st and st.get("kjorer")), "spurt": (st or {}).get("spurt", 0), "total": (st or {}).get("total", 0),
            "verdier": len(tun.values) if tun else 0, "tempo": float((st or {}).get("tempo") or KNX_TEMPO),
            "rate": (st or {}).get("rate", 0.0), "tunneler": (st or {}).get("tunneler", 1), "bremset": bool((st or {}).get("bremset")),
            "feil": (st or {}).get("feil", 0),
            "linje": tun.linje() if tun and hasattr(tun, "linje") else ""}


class KnxTempo(BaseModel):
    address: str
    per_sekund: float = KNX_TEMPO


@app.post("/api/knx/tempo")
async def knx_tempo(body: KnxTempo):
    """How many questions a second the background reading may ask. Between 2 and 16: the bus is slow, and the pace also slows by itself
    when the bus gets busy."""
    parsed = nkx.parse_address(body.address)
    if not parsed:
        return {"status": "error", "error": t("Ikke en KNX-gateway", "Not a KNX gateway")}
    _KNX_BAK.setdefault(f"{parsed[0]}:{parsed[1]}", {})["tempo"] = max(2.0, min(16.0, body.per_sekund))
    return {"status": "done", "tempo": max(2.0, min(16.0, body.per_sekund))}


async def _knx_lukk_alle() -> int:
    for st in _KNX_BAK.values():
        if st.get("task") and not st["task"].done():
            st["task"].cancel()
    for key, tun in list(_KNX_ROR.items()):
        try:
            KNX_LISTER.lagre_verdier(key, dict(tun.values))
        except Exception:
            _feil("_knx_lukk_alle")
            pass
    n = 0
    for key, tun in list(_KNX_ROR.items()):
        _KNX_ROR.pop(key, None)
        try:
            await tun.close()
            n += 1
        except Exception:
            pass
    return n


@app.on_event("shutdown")
async def _knx_ved_stopp():
    await _knx_lukk_alle()


@app.post("/api/knx/koble-fra")
async def knx_koble_fra():
    """Close every KNX tunnel NABE holds, so the gateway has its tunnels back."""
    return {"status": "done", "lukket": await _knx_lukk_alle()}


class KnxScanBody(BaseModel):
    subnet: str
    port: int = nkx.KNX_PORT
    timeout: float = 2.0


@app.post("/api/knx/scan")
async def knx_scan(body: KnxScanBody):
    """Find KNXnet/IP gateways in an address range with a description request. Connects to nothing."""
    hosts = adresser_i(body.subnet.strip(), 4096)
    port = max(1, min(65535, body.port))
    job = _new_job("knx-scan")
    job["phase"] = f"udp {port}"
    job["total"] = len(hosts)

    async def run():
        try:
            found: List[Dict[str, Any]] = []
            for i in range(0, len(hosts), 256):
                found.extend(await nkx.describe_hosts(hosts[i:i + 256], port, max(0.5, min(6.0, body.timeout))))
                job["done"] = min(len(hosts), i + 256)
                job["found"] = len(found)
            devices = [nkx.device_record(d) for d in found]
            job["result"] = {"status": "done", "subnet": body.subnet, "mode": "knx", "hosts_scanned": len(hosts),
                             "count": len(devices), "devices": devices, "note": None}
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            raise
        except Exception as e:
            job["status"] = "error"
            job["error"] = _bussfeil(e)
    job["task"] = asyncio.create_task(run())
    return {"status": "started", "job_id": job["id"]}


def _knx_dpt(punkt: Dict[str, Any], tel: Optional[Dict[str, Any]]):
    """The datapoint type of a group address: the one ETS gave it, else a guess from the name and the telegram.
    Returns (type, guessed)."""
    dpt = nkx.parse_dpt(punkt.get("dpt"))
    if dpt[0] or tel is None:
        return dpt, False
    g = nkx.guess_dpt(f"{punkt.get('name', '')} {punkt.get('description', '')}", len(tel["raw"]), tel["small"])
    return g, bool(g[0])


def _knx_verdi(punkt: Dict[str, Any], tel: Optional[Dict[str, Any]]) -> Any:
    if tel is None:
        return None
    dpt = _knx_dpt(punkt, tel)[0]
    if not dpt[0]:
        # Nothing says what it is: a byte is a number, two bytes are most often a float, and anything longer is left alone
        # rather than shown as a number that means nothing.
        if len(tel["raw"]) > 2:
            return None
        dpt = (5, 10) if len(tel["raw"]) == 1 else (9, 0)
    return nkx.decode(dpt, tel["raw"], tel["small"])


def _knx_punkter(address: str, tun: Optional["nkx.KnxTunnel"]) -> List[Dict[str, Any]]:
    """The points of a gateway: the ETS list, then the group addresses heard on the bus that are not in it."""
    liste = KNX_LISTER.points_for(address)
    kjent = {p["ga"] for p in liste}
    ut = []
    for p in liste:
        tel = tun.values.get(p["ga"]) if tun else None
        dpt, gjettet = _knx_dpt(p, tel)
        rec = nkx.point_for(p["ga"], p["name"], dpt, p.get("description", ""), _knx_verdi(p, tel))
        if tel is not None:
            rec["sist"] = tel["t"]
        if gjettet:
            rec["description"] = (p.get("description") or f"KNX {nkx.ga_text(p['ga'])}") + t(" (type antatt: ", " (type guessed: ") + f"{dpt[0]}.{dpt[1]:03d})"
            rec["knx"]["dpt_gjettet"] = f"{dpt[0]}.{dpt[1]:03d}"
        if tel is None:
            rec["unread"] = True
        ut.append(rec)
    if tun:
        for ga, tel in sorted(tun.values.items()):
            if ga not in kjent:
                # Nothing says what it is. One or two bytes can be guessed at; longer ones are shown as they are, not as a number
                # that means nothing.
                dpt, gjettet = _knx_dpt({"dpt": "", "name": ""}, tel)
                kort = len(tel["raw"]) <= 2
                verdi = _knx_verdi({"dpt": "", "name": ""}, tel)
                tekst = t("Hørt på bussen, ikke i ETS-lista", "Heard on the bus, not in the ETS list")
                if not kort:
                    tekst += f": {tel['raw'].hex(' ')}"
                rec = nkx.point_for(ga, "", dpt if dpt[0] else (0, 0), tekst, verdi)
                # How long it is says which kinds it can be, and who said it is the only other thing there is to know.
                rec["knx"].update(lengde=0 if tel["small"] else len(tel["raw"]), fra=nkx.ia_text(tel["src"]))
                if verdi is None:
                    rec["unread"] = True
                else:
                    rec["sist"] = tel["t"]
                ut.append(rec)
    return ut


def _knx_points_job(body) -> Dict[str, Any]:
    host, port = nkx.parse_address(body.address)
    job = _new_job("points")
    job["phase"] = "knx"

    async def run():
        try:
            tun = await _knx_tunnel(host, port)
            liste = KNX_LISTER.points_for(body.address)
            job["identity"] = {"model-name": "KNXnet/IP", "description": "KNX routing" if getattr(tun, "routing", False) else f"KNX tunnel {tun.address}", "firmware-revision": ""}
            await asyncio.sleep(1.5)                       # the bus is talking: take what it says first
            nokkel = f"{host}:{port}"
            mangler = _knx_ikke_spurt(nokkel, _knx_lesekø(liste, tun.values, tun.linje() if hasattr(tun, "linje") else ""))[:KNX_MAKS_BAKGRUNN]
            if mangler and not getattr(tun, "routing", False):
                # The page does not wait for the asking: it goes on in the background, and the values appear as they answer
                _knx_noter(nokkel, mangler)
                st = _KNX_BAK.setdefault(nokkel, {})
                if not (st.get("task") and not st["task"].done()):
                    st["task"] = asyncio.create_task(_knx_bakgrunn(nokkel, tun, mangler))
                    await asyncio.sleep(1.0)
            elif not liste:
                job["phase"] = t("lytter", "listening")
                await asyncio.sleep(5.0)
            records = _knx_punkter(body.address, tun)
            counts: Dict[str, int] = {}
            for r in records:
                counts[r["type"]] = counts.get(r["type"], 0) + 1
            job["counts"] = counts
            job["result"] = {"status": "done", "partial": False, "address": body.address, "device_instance": 1,
                             "total_objects": len(records), "type_counts": counts, "count": len(records),
                             "unread": sum(1 for r in records if r.get("unread")), "rpm": None,
                             "identity": job["identity"], "points": records,
                             "knx": {"list": KNX_LISTER.lid_for(body.address), "tunnel": tun.address}}
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            raise
        except nkx.KnxError as e:
            job["status"] = "error"
            job["error"] = _bussfeil(e)
        except Exception as e:
            job["status"] = "error"
            job["error"] = _bussfeil(e)
    job["task"] = asyncio.create_task(run())
    return {"status": "started", "job_id": job["id"]}


async def _knx_les_bak(key: str, tun: "nkx.KnxTunnel", gas: List[int]) -> None:
    try:
        await tun.read_many(gas, wait=0.5)
    except Exception:
        pass
    finally:
        _KNX_RENNER.pop(key, None)


async def _knx_poll(targets: Dict[str, List[str]]) -> Dict[str, Dict[str, Any]]:
    """The last value each group address was heard with. An address with none yet is asked for in the background."""
    out: Dict[str, Dict[str, Any]] = {}

    async def one(address: str, objids: List[str]):
        parsed = nkx.parse_address(address)
        if not parsed or not objids:
            return
        try:
            tun = await _knx_tunnel(*parsed)
        except Exception:
            _feil("_knx_poll")
            out[address] = {}
            return
        dpt = {p["ga"]: p for p in KNX_LISTER.points_for(address)}
        vals: Dict[str, Any] = {}
        tider: Dict[str, float] = {}
        # Everything the bus has said, not only what is on screen: a point hidden for having no value must be able to
        # appear when it gets one.
        for ga, tel in list(tun.values.items())[:6000]:
            v = _knx_verdi(dpt.get(ga, {"dpt": "", "name": ""}), tel)
            if v is not None:
                oid = f"{'binary-value' if nkx.parse_dpt((dpt.get(ga) or {}).get('dpt'))[0] == 1 else 'analog-value'},{ga}"
                vals[oid] = v
                tider[oid] = tel["t"]
        _KNX_TIDER[address] = tider
        mangler: List[int] = []
        for oid in objids:
            try:
                ga = int(oid.split(",")[1])
            except (IndexError, ValueError):
                continue
            tel = tun.values.get(ga)
            if tel is None:
                if dpt.get(ga, {}).get("leser") is not False:
                    mangler.append(ga)
                continue
            v = _knx_verdi(dpt.get(ga, {"dpt": ""}), tel)
            if v is not None:
                vals[oid] = v
                tider[oid] = tel["t"]
        _KNX_TIDER[address] = tider
        out[address] = vals
        key = f"{parsed[0]}:{parsed[1]}"
        mangler = _knx_ikke_spurt(key, mangler)[:40]
        if mangler and key not in _KNX_RENNER and not (_KNX_BAK.get(key) or {}).get("kjorer"):
            _knx_noter(key, mangler)
            _KNX_RENNER[key] = asyncio.create_task(_knx_les_bak(key, tun, mangler))
    await asyncio.gather(*[one(a, o) for a, o in targets.items()])
    return out


def _knx_detail(body) -> Dict[str, Any]:
    try:
        ga = int(body.objid.split(",")[1])
    except (IndexError, ValueError):
        return {"status": "error", "error": t("Ugyldig punkt", "Invalid point")}
    p = next((x for x in KNX_LISTER.points_for(body.address) if x["ga"] == ga), None)
    tun = _KNX_ROR.get("%s:%d" % nkx.parse_address(body.address))
    tel = tun.values.get(ga) if tun else None
    props: Dict[str, Any] = {"object-name": (p or {}).get("name") or nkx.ga_text(ga), "description": (p or {}).get("description", ""),
                             "group-address": nkx.ga_text(ga), "datapoint-type": (p or {}).get("dpt") or t("ukjent", "unknown")}
    if tel:
        props["last-telegram"] = time.strftime("%H:%M:%S", time.localtime(tel["t"]))
        props["last-kind"] = tel["kind"]
        props["last-source"] = nkx.ia_text(tel["src"])
        props["raw"] = tel["raw"].hex()
    return {"status": "done", "objid": body.objid, "properties": props}


class KnxRoutingBody(BaseModel):
    gruppe: str = nkx.ROUTING_GROUP
    port: int = nkx.KNX_PORT


@app.post("/api/knx/routing")
async def knx_routing(body: KnxRoutingBody):
    """Listen to KNX routing on the multicast group: no tunnel is taken from any gateway. Returns the listener as a device."""
    gruppe = body.gruppe.strip() or nkx.ROUTING_GROUP
    if not nkx.is_multicast(gruppe):
        return {"status": "error", "error": t("Routing bruker en multikastadresse (224.0.23.12)", "Routing uses a multicast address (224.0.23.12)")}
    try:
        tun = await _knx_tunnel(gruppe, max(1, min(65535, body.port)))
    except nkx.KnxError as e:
        return {"status": "error", "error": _bussfeil(e)}
    await asyncio.sleep(3.0)
    dev = nkx.device_record({"ip": gruppe, "port": body.port, "name": "KNX routing", "services": ["Routing"], "routing": True, "tunnelling": True})
    dev["ruting_bare"] = True
    return {"status": "done", "device": dev, "telegrammer": tun.telegrams}


@app.get("/api/knx/monitor")
async def knx_monitor(address: str, etter: int = 0):
    """The telegrams heard on the tunnel since number `etter`, with the ETS name and the decoded value: a group monitor."""
    parsed = nkx.parse_address(address)
    if not parsed:
        return {"status": "error", "error": t("Ikke en KNX-gateway", "Not a KNX gateway")}
    try:
        tun = await _knx_tunnel(*parsed)
    except nkx.KnxError as e:
        return {"status": "error", "error": _bussfeil(e)}
    liste = {p["ga"]: p for p in KNX_LISTER.points_for(address)}
    rader = []
    for x in list(tun.log):
        if x["n"] <= etter:
            continue
        p = liste.get(x["dst"])
        tel = {"raw": x["raw"], "small": x["small"]}
        dpt, gjettet = _knx_dpt(p or {"dpt": "", "name": ""}, tel)
        v = nkx.decode(dpt, x["raw"], x["small"]) if x["kind"] != "read" else None
        rader.append({"n": x["n"], "t": x["t"], "kilde": nkx.ia_text(x["src"]), "ga": nkx.ga_text(x["dst"]), "navn": (p or {}).get("name", ""),
                      "type": x["kind"], "verdi": v, "enhet": nkx.UNITS.get(dpt, ""), "dpt": f"{dpt[0]}.{dpt[1]:03d}" if dpt[0] else "",
                      "gjettet": gjettet, "raa": x["raw"].hex()})
    return {"status": "done", "seq": tun.seq, "rader": rader[-400:]}


class KnxLesAlle(BaseModel):
    address: str
    maks: int = 1500


@app.post("/api/knx/les-alle")
async def knx_les_alle(body: KnxLesAlle):
    """Ask the bus once for every group address whose object has the read flag on and that has not been heard yet, five a
    second. It is an explicit action, since it puts one telegram on the bus for each address."""
    parsed = nkx.parse_address(body.address)
    if not parsed:
        return {"status": "error", "error": t("Ikke en KNX-gateway", "Not a KNX gateway")}
    if nkx.is_multicast(parsed[0]):
        return {"status": "error", "error": t("Routing lytter bare, og kan ikke spørre bussen. Verdiene kommer når noen på bussen sender dem.", "Routing only listens and cannot ask the bus. Values arrive when someone on the bus sends them.")}
    liste = KNX_LISTER.points_for(body.address)
    if not liste:
        return {"status": "error", "error": t("Gatewayen har ingen ETS-liste. Importer en først.", "The gateway has no ETS list. Import one first.")}
    job = _new_job("knx-les")
    job["phase"] = t("spør bussen", "asking the bus")

    async def run():
        try:
            tun = await _knx_tunnel(*parsed)
            gas = [p["ga"] for p in liste if p.get("leser") is True and p["ga"] not in tun.values][:max(1, min(3000, body.maks))]
            job["total"], job["done"] = len(gas), 0
            før = len(tun.values)

            def fremdrift(n, _t):
                job["done"] = n
            _knx_noter(f"{parsed[0]}:{parsed[1]}", gas)
            spurt = await tun.read_many(gas, wait=4.0, progress=fremdrift)
            job["result"] = {"status": "done", "spurt": spurt, "nye_verdier": len(tun.values) - før, "lesbare": sum(1 for p in liste if p.get("leser") is True)}
            job["status"] = "done"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
            raise
        except nkx.KnxError as e:
            job["status"] = "error"
            job["error"] = _bussfeil(e)
        except Exception as e:
            job["status"] = "error"
            job["error"] = _bussfeil(e)
    job["task"] = asyncio.create_task(run())
    return {"status": "started", "job_id": job["id"]}


@app.get("/api/knx/lister")
def knx_lister():
    return {"status": "done", "lister": KNX_LISTER.list_all(), "tilordning": KNX_LISTER.assignments()}


class KnxListeBody(BaseModel):
    navn: str = ""
    innhold: str            # base64, since an ETS project is a zip
    filnavn: str = ""


@app.get("/api/knx/lister/info")
def knx_liste_info(id: str):
    i = KNX_LISTER.info(id)
    return {"status": "done", **i} if i else {"status": "error", "error": t("Ukjent gruppeliste", "Unknown group list")}


@app.get("/api/modbus/kart/info")
def modbus_kart_info(id: str):
    i = MODBUS_KART.info(id)
    return {"status": "done", **i} if i else {"status": "error", "error": t("Ukjent registerkart", "Unknown register map")}


class ApneMappeBody(BaseModel):
    type: str
    id: str


@app.post("/api/apne-mappe")
def apne_mappe(body: ApneMappeBody):
    """Shows a stored list or map in the file manager of the PC, so the technician can see where it is kept. Only files inside NABE's own data folder."""
    f = (KNX_LISTER.lists if body.type == "knx" else MODBUS_KART.maps) / f"{re.sub(r'[^A-Za-z0-9_.-]+', '_', body.id)}.json"
    try:
        f = f.resolve()
        if DATA_DIR.resolve() not in f.parents or not f.is_file():
            raise OSError("utenfor")
        if os.name == "nt":
            subprocess.Popen(["explorer", "/select,", str(f)])
        else:
            subprocess.Popen(["xdg-open", str(f.parent)])
    except OSError:
        return {"status": "error", "error": t("Fant ikke filen", "Could not find the file")}
    return {"status": "done"}


@app.get("/api/knx/lister/innhold")
def knx_liste_innhold(id: str):
    """The group addresses of a stored list, for downloading it again with the changes made in the app."""
    d = KNX_LISTER.load(id)
    if d is None:
        return {"status": "error", "error": t("Ukjent gruppeliste", "Unknown group list")}
    return {"status": "done", "navn": d.get("name") or id, "punkter": d["points"]}


@app.post("/api/knx/lister")
def knx_liste_lagre(body: KnxListeBody):
    """Import the group addresses of an ETS project (.knxproj without password) or a CSV export."""
    import base64
    try:
        data = base64.b64decode(body.innhold, validate=False)
    except Exception:
        return {"status": "error", "error": t("Kunne ikke lese filen", "Could not read the file")}
    if len(data) > 60_000_000:
        return {"status": "error", "error": t("Filen er for stor", "The file is too large")}
    try:
        parsed = nkx.parse_group_list(data, body.filnavn)
    except nkx.KnxError as e:
        return {"status": "error", "error": _listefeil(e)}
    parsed["meta"] = {"filnavn": body.filnavn, "importert": time.time(), "bytes": len(data)}
    lid, diff = KNX_LISTER.save_merge(body.navn, parsed)
    # One ETS project covers the whole plant: the first list that is imported is the one every gateway uses
    if not KNX_LISTER.assignments().get("*"):
        KNX_LISTER.assign("*", lid)
    return {"status": "done", "id": lid, "punkter": len(parsed["points"]), "endringer": _diff_kort(diff)}


class KnxTilordne(BaseModel):
    address: str
    liste: Optional[str] = None


@app.post("/api/knx/tilordne")
def knx_tilordne(body: KnxTilordne):
    if body.address != "*" and not nkx.parse_address(body.address):
        return {"status": "error", "error": t("Ikke en KNX-gateway", "Not a KNX gateway")}
    if body.liste and KNX_LISTER.load(body.liste) is None:
        return {"status": "error", "error": t("Ukjent gruppeliste", "Unknown group list")}
    KNX_LISTER.assign(body.address, body.liste)
    return {"status": "done"}


class KnxSlett(BaseModel):
    liste: str


@app.post("/api/knx/slett")
def knx_slett(body: KnxSlett):
    f = KNX_LISTER.lists / f"{re.sub(r'[^A-Za-z0-9_.-]+', '_', body.liste)}.json"
    try:
        f.unlink()
    except OSError:
        return {"status": "error", "error": t("Fant ikke gruppelista", "Group list not found")}
    for a, m in list(KNX_LISTER.assignments().items()):
        if m == body.liste:
            KNX_LISTER.assign(a, None)
    return {"status": "done"}


_STATISK_GZ: Dict[str, bytes] = {}


def _statisk(request: Request, fil: Path, media: Optional[str] = None):
    """A file of the interface. It is always checked against the one on disk (so an update in place is never half old), but with an
    ETag the check costs a 304 and no transfer, and the browser can keep what it has compiled of the scripts, which is most of the
    start-up time of a page with two megabytes of JavaScript."""
    try:
        st = fil.stat()
    except OSError:
        return JSONResponse({"detail": "Not Found"}, status_code=404)
    h = {"Cache-Control": "no-cache", "ETag": f'"{st.st_mtime_ns:x}-{st.st_size:x}"'}
    # A file asked for with the version the page was built with can never be a different file under that name: the page itself is
    # checked on every load and carries the current version, so an update in place gives new addresses. Then the browser need not
    # ask at all, which is 67 questions fewer at every start.
    v = request.query_params.get("v")
    if v and v == _asset_versjon(fil):
        h["Cache-Control"] = "public, max-age=31536000, immutable"
    if request.headers.get("if-none-match") == h["ETag"]:
        return Response(status_code=304, headers=h)
    # Packed once per version of the file and kept, instead of being packed at the highest level on every request on the event loop
    if st.st_size > 2048 and "gzip" in request.headers.get("accept-encoding", ""):
        gz = _STATISK_GZ.get(h["ETag"])
        if gz is None:
            import gzip as _gzip
            try:
                gz = _gzip.compress(fil.read_bytes(), 6)
            except OSError:
                return JSONResponse({"detail": "Not Found"}, status_code=404)
            if len(_STATISK_GZ) > 120:
                _STATISK_GZ.clear()
            _STATISK_GZ[h["ETag"]] = gz
        return Response(content=gz, media_type=media, headers={**h, "Content-Encoding": "gzip", "Vary": "Accept-Encoding"})
    return FileResponse(fil, media_type=media, headers=h)


_ASSET_RE = re.compile(r'((?:src|href)=")(/(?:app\.js|nabe\.css|js/[a-z0-9-]+\.js))(")')


def _asset_versjon(fil: Path) -> str:
    try:
        st = fil.stat()
    except OSError:
        return ""
    return hashlib.sha1(f"{st.st_mtime_ns}-{st.st_size}".encode()).hexdigest()[:10]


@app.get("/")
def index(request: Request):
    """The page, with the version of every script and style sheet it loads written into the addresses. The page itself is checked on
    every load; what it points to is then fetched once per version and kept."""
    fil = Path(__file__).parent / "index.html"
    try:
        tekst = fil.read_text(encoding="utf-8")
    except OSError:
        return JSONResponse({"detail": "Not Found"}, status_code=404)
    rot = fil.parent
    tekst = _ASSET_RE.sub(lambda m: f"{m.group(1)}{m.group(2)}?v={_asset_versjon(rot / m.group(2).lstrip('/'))}{m.group(3)}", tekst)
    h = {"Cache-Control": "no-cache", "ETag": '"' + hashlib.sha1(tekst.encode()).hexdigest()[:20] + '"'}
    if request.headers.get("if-none-match") == h["ETag"]:
        return Response(status_code=304, headers=h)
    if "gzip" in request.headers.get("accept-encoding", ""):
        gz = _STATISK_GZ.get(h["ETag"])
        if gz is None:
            import gzip as _gzip
            gz = _STATISK_GZ[h["ETag"]] = _gzip.compress(tekst.encode(), 6)
        return Response(content=gz, media_type="text/html", headers={**h, "Content-Encoding": "gzip", "Vary": "Accept-Encoding"})
    return Response(content=tekst, media_type="text/html", headers=h)


@app.get("/js/{navn}.js")
def nabe_js(navn: str, request: Request):
    """The parts of the interface that live beside app.js. Only plain names
    from the js folder - nothing that walks out of it."""
    import re as _re
    fil = Path(__file__).parent / "js" / f"{navn}.js"
    if not _re.fullmatch(r"[a-z0-9-]+", navn) or not fil.is_file():
        return JSONResponse({"detail": "Not Found"}, status_code=404)
    return _statisk(request, fil, "application/javascript")


@app.get("/nabe.css")
def nabe_css(request: Request):
    return _statisk(request, Path(__file__).parent / "nabe.css", "text/css")


@app.get("/app.js")
def app_js(request: Request):
    return _statisk(request, Path(__file__).parent / "app.js", "application/javascript")


README_TXT = """NABE - Not Another BACnet Explorer
===================================

Kjør denne på din egen PC når du skal skanne et anlegg du bare når
gjennom VPN. Serverversjonen ser aldri kundens nett; det gjør din maskin.

SLIK STARTER DU
  1. Pakk ut mappen et sted du finner igjen.
  2. Dobbeltklikk start.bat
     Første gang tar det et par minutter (setter opp Python-miljø).
  3. Nettleseren åpnes på http://127.0.0.1:8092

KRAV
  Python 3.10 eller nyere fra python.org.
  Husk å huke av "Add Python to PATH" under installasjonen.

KOM I GANG
  1. Skriv området i feltet over enhetslista, f.eks. 10.75.1.0/24,
     én IP eller 10.75.1.10-40, og trykk Skann. Kortet velges selv.
  2. Bygg på delt VPN: velg «BBMD — via én IP» og skriv byggets BBMD.
  3. Klikk en enhet for å laste punktene.
  4. Klikk et punkt for detaljer, live trend og skriving.

  Auto er standard: Who-Is på eget nett, grundig sweep over VPN.

HURTIGTASTER
  /            søk i punktene
  ? / Ctrl+F   søk på tvers av alle åpnede enheter
  pil opp/ned  bla mellom punkter
  mellomrom    fest punkt til overvåking
  L            live av/på
  Z            stor visning av valgt punkt
  Ctrl-klikk   velg enkeltrad   Shift: område   Ctrl+A: alle

VELGE FLERE PUNKTER
  Ctrl-klikk eller Shift-klikk rader. Eksport (CSV/EDE) og
  festing gjelder da kun utvalget. Kopier legger dem på
  utklippstavlen klart for Excel.

MENYEN ⋯ (øverst til høyre)
  Lagre / åpne anlegg    enheter, overvåking og snapshot per kunde
  Skrivelogg             alt som er skrevet, med før- og etterverdi
  Lesemodus              blokkerer all skriving
  Tett visning           flere rader på skjermen

EKSPORT-MENYEN
  Snapshot               lagrer alle verdier for sammenligning
  CSV / EDE 2.3          punktliste for overlevering
  Sammenlign med EDE     finner avvik mot levert dokumentasjon
  Ukeprogram             viser skjema som ukesrutenett

SKRIVING - LES DETTE
  Skriving endrer et anlegg i drift. Bekreftelsen viser både
  nåværende og ny verdi. Bruk auto-frigi (standard 15 min) så
  overstyringen slipper seg selv om du blir avbrutt.
  Alt som skrives havner i skriveloggen.

IKKE VERIFISERT ENNÅ
  Ukeprogram er kun testet mot tomme skjema, og trendlogglesing
  er ikke testet mot utstyr i det hele tatt. Si fra hvis noe
  ser feil ut når du møter et anlegg som har dette.
"""


@app.get("/download")
def download():
    """
    Zip the local version on the fly from the files actually running here,
    so the download can never drift out of sync with the deployed code.
    """
    import io
    import zipfile

    here = Path(__file__).parent
    wanted = ["server.py", "bacnet_core.py", "index.html", "app.js",
              "start.bat", "start-stille.vbs", "Installer autostart.bat",
              "logo.png"]

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name in wanted:
            p = here / name
            if p.is_file():
                z.write(p, f"bacnet-explorer/{name}")
        z.writestr("bacnet-explorer/LES MEG.txt", README_TXT)

    buf.seek(0)
    return Response(
        content=buf.read(),
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="nabe.zip"',
            "Cache-Control": "no-store",
        },
    )


@app.get("/logo")
def logo():
    """
    Serve the official logo if someone drops one next to this file.
    Nothing is invented here: with no file present the UI falls back to a
    plain wordmark rather than an approximation of the real mark.
    """
    here = Path(__file__).parent
    # No-store on both branches: the file can be dropped in while the server
    # is running, and a cached 404 would otherwise keep the logo hidden until
    # the browser cache is cleared.
    headers = {"Cache-Control": "no-store"}
    for name, mime in (
        ("logo.svg", "image/svg+xml"),
        ("logo.png", "image/png"),
        ("logo.webp", "image/webp"),
    ):
        p = here / name
        if p.is_file():
            return FileResponse(p, media_type=mime, headers=headers)
    # 204, not 404: no logo is an ordinary answer, and a 404 shows as an error in the console on every start.
    return Response(status_code=204, headers=headers)
