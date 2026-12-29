"""NABE - what is there that does not speak BACnet.

A controller that is missing from the list is often not missing: it stands there, has power and an address, and answers to
something else. This asks each address who it is, in the three languages building controllers introduce themselves in:

  ADS      Beckhoff's own (UDP 48899). The router in TwinCAT gives its machine name and version. It answers also when the
           PLC program stands still, which is what you want to know when BACnet is silent.
  Fox      Niagara's own (TCP 1911, or 4911 inside TLS). A station greets with its name, its version and what it runs on.
  OPC UA   (TCP 4840) only that it is there.

One question each, the same as the maker's own tools begin with. Nothing is logged in to, no password is tried, and there is no
frame in here that changes anything: the ADS service that is asked for is number 1, identify, and it is the only one that can be."""
from __future__ import annotations

import asyncio
import functools
import os
import re
import socket
import ssl
import struct
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence

# The ports are the makers' own. A test gives others, since a PC with TwinCAT or a station on it has these in use already.
ADS_PORT, FOX_PORT, FOXS_PORT, UA_PORT = (int(x) for x in (os.environ.get("NABE_ANNET_PORTER") or "48899,1911,4911,4840").split(","))


# ------------------------------------------------------------ Beckhoff
def ads_sporsmal(min_ip: str = "0.0.0.0") -> bytes:
    """Who are you: cookie, service 1, our own address. The service is a constant on purpose."""
    try:
        eget = socket.inet_aton(min_ip) + b"\x01\x01"
    except OSError:
        eget = bytes(6)
    return b"\x03\x66\x14\x71" + bytes(4) + struct.pack("<I", 1) + eget + struct.pack("<H", 10000) + bytes(4)


def les_ads(d: bytes) -> Optional[Dict[str, Any]]:
    if len(d) < 24 or d[:4] != b"\x03\x66\x14\x71" or struct.unpack_from("<I", d, 8)[0] != 0x80000001:
        return None
    ut: Dict[str, Any] = {"slag": "ads", "netid": ".".join(str(b) for b in d[12:18])}
    o = 24
    for _ in range(min(32, struct.unpack_from("<I", d, 20)[0])):
        if o + 4 > len(d):
            break
        merke, n = struct.unpack_from("<HH", d, o)
        v = d[o + 4:o + 4 + n]
        o += 4 + n
        if merke == 5:
            ut["navn"] = v.split(b"\0")[0].decode("latin-1").strip()
        elif merke == 3 and len(v) >= 4:
            ut["versjon"] = f"{v[0]}.{v[1]}.{struct.unpack_from('<H', v, 2)[0]}"
        elif merke == 4 and len(v) >= 20:
            ut["os"] = _windows(*struct.unpack_from("<IIII", v, 4))
    return ut


def _windows(a: int, b: int, build: int, plattform: int) -> str:
    if plattform == 3:
        return f"Windows CE {a}.{b}"
    if plattform == 2:
        return {(5, 1): "Windows XP", (6, 1): "Windows 7", (10, 0): "Windows 10"}.get((a, b), f"Windows {a}.{b}") + (f" ({build})" if build else "")
    return "TwinCAT/BSD" if plattform > 3 else ""


async def ads(hosts: Sequence[str], min_ip: str = "0.0.0.0", tid: float = 1.6, port: Optional[int] = None) -> Dict[str, Dict[str, Any]]:
    """One datagram to each address, asked again once for those that did not answer."""
    loop = asyncio.get_running_loop()
    ut: Dict[str, Dict[str, Any]] = {}
    vil = set(hosts)

    class P(asyncio.DatagramProtocol):
        def datagram_received(self, data: bytes, fra) -> None:
            r = les_ads(data)
            if r and fra[0] in vil:
                ut[fra[0]] = r

        def error_received(self, exc) -> None:            # an address that says no port is no reason to go deaf
            pass
    tr, _p = await loop.create_datagram_endpoint(P, local_addr=(min_ip or "0.0.0.0", 0))
    if hasattr(socket, "SIO_UDP_CONNRESET"):
        try:
            tr.get_extra_info("socket").ioctl(socket.SIO_UDP_CONNRESET, False)
        except Exception:
            pass
    try:
        sp = ads_sporsmal(min_ip)
        for runde in range(2):
            for n, h in enumerate(h for h in hosts if h not in ut):
                try:
                    tr.sendto(sp, (h, port or ADS_PORT))
                except OSError:
                    pass
                if n % 40 == 39:
                    await asyncio.sleep(0.02)
            await asyncio.sleep(tid if runde else tid * .6)
    finally:
        tr.close()
    return ut


# ------------------------------------------------------------ Niagara
FOX_HILSEN = b"fox a 1 -1 fox hello\n{\nfox.version=s:1.0\nid=i:1\n};;\n"


def les_fox(d: bytes) -> Optional[Dict[str, Any]]:
    s = d.decode("utf-8", "replace")
    if not s.startswith("fox a 0"):
        return None
    felt = dict(re.findall(r"^([\w.]+)=\w:(.*)$", s, re.M))
    ut = {"slag": "fox", "navn": felt.get("station.name", ""), "versjon": felt.get("app.version", ""), "vert": felt.get("hostName", ""), "os": " ".join(x for x in (felt.get("os.name", ""), felt.get("os.version", "")) if x), "merke": felt.get("brandId", "")}
    return {k: v for k, v in ut.items() if v}


@functools.lru_cache(maxsize=None)
def tls_for_hvem() -> ssl.SSLContext:
    """For asking who answers, and nothing else: nobody is trusted and nothing is sent that needs to be. One for all of them, without the
    certificates of the machine, for to read those of Windows takes fifty milliseconds a time in which nothing else in the program gets to
    go on. A controller from 2008 speaks as they did in 2008, and is heard too."""
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE
    ctx.minimum_version = ssl.TLSVersion.MINIMUM_SUPPORTED
    ctx.options |= 0x4                                   # OP_LEGACY_SERVER_CONNECT, which has no name before Python 3.12
    try:
        ctx.set_ciphers("ALL:@SECLEVEL=0")
    except ssl.SSLError:
        pass
    return ctx


async def _apne(vert: str, port: int, tid: float, tls: bool = False):
    return await asyncio.wait_for(asyncio.open_connection(vert, port, ssl=tls_for_hvem() if tls else None), tid)


async def fox(vert: str, tid: float = 0.9) -> Optional[Dict[str, Any]]:
    for port in (FOX_PORT, FOXS_PORT):
        w = None
        try:
            r, w = await _apne(vert, port, tid if port != FOXS_PORT else tid * 2, port == FOXS_PORT)
            w.write(FOX_HILSEN)
            await w.drain()
            d = b""
            while b"};;" not in d and len(d) < 20000:
                b = await asyncio.wait_for(r.read(4096), tid * 2)
                if not b:
                    break
                d += b
            ut = les_fox(d)
            if ut:
                return {**ut, "port": port}
        except (OSError, asyncio.TimeoutError, ssl.SSLError, ValueError):
            continue
        finally:
            if w is not None:
                w.close()
    return None


# ------------------------------------------------------------ OPC UA
async def opcua(vert: str, tid: float = 0.9) -> Optional[Dict[str, Any]]:
    """Hello and Acknowledge, which is before anything is opened."""
    w, port = None, UA_PORT
    try:
        r, w = await _apne(vert, port, tid)
        url = f"opc.tcp://{vert}:{port}".encode()
        inn = struct.pack("<IIIII", 0, 65536, 65536, 0, 0) + struct.pack("<i", len(url)) + url
        w.write(b"HELF" + struct.pack("<I", 8 + len(inn)) + inn)
        await w.drain()
        d = await asyncio.wait_for(r.readexactly(8), tid * 2)
        return {"slag": "opcua", "port": port} if d[:3] in (b"ACK", b"ERR") else None
    except (OSError, asyncio.TimeoutError, asyncio.IncompleteReadError):
        return None
    finally:
        if w is not None:
            w.close()


# ------------------------------------------------------------ all of it
async def hvem(hosts: Iterable[str], min_ip: str = "0.0.0.0", funnet: Optional[Callable[[str, Dict[str, Any]], None]] = None, framdrift: Optional[Callable[[int, int], None]] = None) -> Dict[str, List[Dict[str, Any]]]:
    """Address -> what it says it is, in each of the languages it answered in."""
    hosts = list(dict.fromkeys(hosts))
    ut: Dict[str, List[Dict[str, Any]]] = {}

    def legg(h: str, r: Dict[str, Any]) -> None:
        ut.setdefault(h, []).append(r)
        if funnet:
            funnet(h, r)
    sem = asyncio.Semaphore(64)
    ferdig = 0

    async def tcp(h: str) -> None:
        nonlocal ferdig
        async with sem:
            for r in await asyncio.gather(fox(h), opcua(h)):
                if r:
                    legg(h, r)
        ferdig += 1
        if framdrift:
            framdrift(ferdig, len(hosts))

    async def udp() -> None:
        for h, r in (await ads(hosts, min_ip)).items():
            legg(h, r)
    await asyncio.gather(udp(), *[tcp(h) for h in hosts])
    return ut
