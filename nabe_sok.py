"""NABE - the search for BACnet devices.

One socket and one thread. Every address is asked the same small question, "which device are you", the questions leave
evenly spaced, and nobody waits for anybody: the answers are taken as they come. An address that says nothing is asked
again a few times, for over a VPN the same controller answers one question out of two. The one that answers is asked for
its name and its maker at once, and is handed on while the rest are still being asked.

Asking one after the other and waiting for each was what took the time: most addresses in a range have nobody there, and
every one of them cost a full wait. A /24 that took half a minute takes three or four seconds.

Only reading. The questions are ReadProperty, Who-Is and Read-Broadcast-Distribution-Table, nothing else.
"""
from __future__ import annotations

import select
import socket
import struct
import threading
import time
from collections import deque
from typing import Any, Callable, Dict, List, Optional, Sequence

JOKER = 4194303                 # "whichever device you are": the standard's own wildcard
HVEM, NAVN, LEVERANDOR, LEV_ID = 75, 77, 121, 120
_HVEM_ER = b"\x01\x00\x10\x08"  # Who-Is, no limits
_BDT = b"\x81\x02\x00\x04"


# ------------------------------------------------------------------------------------------------------- the frames
def ramme(kropp: bytes) -> bytes:
    return b"\x81\x0a" + struct.pack(">H", len(kropp) + 4) + kropp


def spor(invoke: int, instans: int, egenskap: int) -> bytes:
    """ReadProperty of one property of the device object."""
    return ramme(b"\x01\x04\x00\x05" + bytes([invoke & 0xFF, 0x0C, 0x0C]) + struct.pack(">I", (8 << 22) | instans) + bytes([0x19, egenskap]))


def _tekst(b: bytes) -> str:
    if not b:
        return ""
    sett, d = b[0], b[1:]
    koding = {0: "utf-8", 3: "utf-32-be", 4: "utf-16-be", 5: "latin-1"}.get(sett, "latin-1")
    try:
        t = d.decode(koding)
    except UnicodeDecodeError:
        t = d.decode("latin-1", "replace")
    return t.replace("\x00", "").strip()


def _verdi(d: bytes, i: int):
    """One application-tagged value: (value, next). Only the kinds a device gives about itself."""
    tag = d[i]
    slag, lang = tag >> 4, tag & 0x07
    i += 1
    if lang == 5:
        lang = d[i]
        i += 1
        if lang == 254:
            lang = struct.unpack(">H", d[i:i + 2])[0]
            i += 2
    rå = d[i:i + lang]
    if slag == 7:
        return _tekst(rå), i + lang
    if slag == 2:
        return int.from_bytes(rå, "big"), i + lang
    if slag == 12 and lang == 4:
        n = struct.unpack(">I", rå)[0]
        return (n >> 22, n & 0x3FFFFF), i + lang
    return rå, i + lang


def tolk(d: bytes) -> Optional[Dict[str, Any]]:
    """What a frame says: {slag: 'svar'|'nei'|'iam'|'bdt'|'ikke-bbmd', ...}. None for what is not for us."""
    try:
        if len(d) < 4 or d[0] != 0x81:
            return None
        if d[1] == 0x03:
            return {"slag": "bdt", "andre": [f"{d[i]}.{d[i + 1]}.{d[i + 2]}.{d[i + 3]}" + ("" if (p := int.from_bytes(d[i + 4:i + 6], "big")) == 47808 else f":{p}")
                                             for i in range(4, len(d) - 9, 10)]}
        if d[1] == 0x00:
            return {"slag": "ikke-bbmd"}
        i = 10 if d[1] == 0x04 else 4
        if d[1] not in (0x0A, 0x0B, 0x04) or d[i] != 0x01:
            return None
        k = d[i + 1]
        i += 2
        if k & 0x80:                      # a message between routers
            return None
        if k & 0x20:
            i += 3 + d[i + 2]
        bak = None
        if k & 0x08:                      # it comes from a device behind a router
            n, l = struct.unpack(">H", d[i:i + 2])[0], d[i + 2]
            bak = f"{n}:{d[i + 3:i + 3 + l].hex() if l > 1 else d[i + 3]}"
            i += 3 + l
        if k & 0x20:
            i += 1
        a = d[i] >> 4
        if a == 3:                        # ComplexACK
            if d[i] & 0x08 or d[i + 2] != 0x0C:
                return None
            inv, j = d[i + 1], i + 3 + 5
            egenskap = d[j + 1]
            j += 2
            if d[j] >> 4 == 2:            # an array index that nobody asked for
                j += 1 + (d[j] & 7)
            return {"slag": "svar", "inv": inv, "egenskap": egenskap, "verdi": _verdi(d, j + 1)[0], "bak": bak}
        if a in (5, 6, 7):
            return {"slag": "nei", "inv": d[i + 1], "bak": bak}
        if a == 1 and d[i + 1] == 0x00:
            (typ, inst), j = _verdi(d, i + 2)
            _, j = _verdi(d, j)
            _, j = _verdi(d, j)
            return {"slag": "iam", "instans": inst, "leverandor": _verdi(d, j)[0], "bak": bak} if typ == 8 else None
    except (IndexError, struct.error, TypeError, ValueError):
        pass
    return None


# The ports BACnet/IP is found on besides 47808 (BAC0): the fifteen after it, BAC1 to BACF.
ANDRE_PORTER = tuple(range(47809, 47824))


def andre_porter(lokal: str, ip: str, tid: float = 0.8, runder: int = 2) -> Dict[int, int]:
    """One address, silent on 47808: does it speak BACnet on one of the ports after it? {port: device instance}."""
    s, ut, inv = _sokkel(lokal), {}, 0
    try:
        for _ in range(runder):
            for p in ANDRE_PORTER:
                if p not in ut:
                    inv = (inv + 1) & 0xFF
                    try:
                        s.sendto(spor(inv, JOKER, HVEM), (ip, p))
                        s.sendto(ramme(_HVEM_ER), (ip, p))
                    except OSError:
                        pass
            slutt = time.perf_counter() + tid
            while (igjen := slutt - time.perf_counter()) > 0:
                if not select.select([s], [], [], igjen)[0]:
                    break
                try:
                    d, fra = s.recvfrom(2048)
                except OSError:
                    continue
                r = tolk(d)
                if fra[0] == ip and fra[1] in ANDRE_PORTER and r:
                    v = r.get("instans") if r["slag"] == "iam" else r["verdi"][1] if r["slag"] == "svar" and isinstance(r.get("verdi"), tuple) else None
                    if v is not None or r["slag"] == "nei":
                        ut[fra[1]] = v if v is not None else ut.get(fra[1])
            if ut:
                break
    finally:
        s.close()
    return ut


# ------------------------------------------------------------------------------------------------------- the search
def _sokkel(lokal: str) -> socket.socket:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        import ctypes
        from ctypes import wintypes
        # "Nobody listens there" from one address must not stop the reading of the others.
        av, svar = wintypes.BOOL(False), wintypes.DWORD(0)
        ctypes.windll.ws2_32.WSAIoctl(ctypes.c_size_t(s.fileno()), wintypes.DWORD(0x9800000C), ctypes.byref(av), ctypes.sizeof(av), None, 0, ctypes.byref(svar), None, None)
    except (AttributeError, ImportError, OSError):
        pass
    s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 1 << 20)
    s.bind((lokal, 0))
    s.setblocking(False)
    return s


def _delt(a: str):
    ip, _, port = a.partition(":")
    return ip, int(port or 47808)


def rekkefolge(adresser: Sequence[str], kjente: Sequence[str] = ()) -> List[str]:
    """The ones known from before first. In a large range then the addresses controllers usually have, in every network,
    so that the first answers come from all of it and not from the first corner."""
    k = set(kjente)
    foerst = [a for a in adresser if a in k]
    resten = [a for a in adresser if a not in k]
    if len(resten) > 1024:
        def rang(a):
            n = int(_delt(a)[0].rsplit(".", 1)[1])
            return 0 if 1 <= n <= 60 else 1 if 100 <= n <= 130 or n >= 200 else 2
        resten.sort(key=rang)
    return foerst + resten


def sok(lokal: str, adresser: Sequence[str], *, runder: int = 3, maks: int = 9, takt: float = 600.0, taalmodig: bool = False,
        kjente: Sequence[str] = (), stopp: Optional[threading.Event] = None, meld: Optional[Callable[[Dict[str, Any]], None]] = None) -> Dict[str, Any]:
    """Ask every address who it is. `meld` is told how it goes, at most twenty times a second.

    At least `runder` rounds over the silent ones, and then as long as new ones keep turning up, to `maks`: a good link is
    done after the third, a tunnel that loses every other question is given the time it needs. Whether answers are being lost
    is seen from those already found: they were asked before they answered, or had to be asked again for their name.

    Returns {"funnet": {address: device}, "avviste": [addresses that answer but will not say who they are], "bbmd": {address: [the others]},
    "sendt": how many frames went out, "tider": {address: milliseconds to the first answer}}.
    """
    rekke = rekkefolge(adresser, kjente)
    T: Dict[str, Dict[str, Any]] = {a: {"inst": None, "nei": False, "svar": 0.0, "sendt": 0.0, "runder": 0, "inv": 0, "ute": {}, "vil": {}, "d": None} for a in rekke}
    paa_ip = {_delt(a)[0]: a for a in rekke}
    funnet: Dict[str, Dict[str, Any]] = {}
    bbmd: Dict[str, List[str]] = {}
    rtt: List[float] = []
    hast: deque = deque()
    stopp = stopp or threading.Event()
    s = _sokkel(lokal)
    naa = time.perf_counter
    status = {"done": 0, "total": len(rekke), "runde": 0, "funnet": funnet, "fase": "sok"}
    sist_meldt = [0.0]

    def fortell(alltid: bool = False) -> None:
        if meld and (alltid or naa() - sist_meldt[0] > .05):
            sist_meldt[0] = naa()
            meld(status)

    antall = [0]
    tap = [0, 0, 0]                      # questions a device that is there did not answer, those it did, and how many devices came late

    def mister() -> bool:
        if maks <= runder or len(rekke) > 1024:
            return False                 # a quick look, or a range where every round costs many seconds
        return (tap[0] >= 3 and tap[0] > .15 * (tap[0] + tap[1])) or (tap[2] > 0 and tap[2] >= .1 * len(funnet))

    tider: Dict[str, float] = {}

    def send(a: str, d: bytes) -> None:
        antall[0] += 1
        try:
            s.sendto(d, _delt(a))
        except (BlockingIOError, OSError):
            pass                         # a full buffer or no way there: it is asked again in the next round

    def spor_om(a: str, instans: int, egenskap: int) -> None:
        x = T[a]
        x["inv"] = (x["inv"] + 1) & 0xFF
        x["ute"][x["inv"]] = (egenskap, naa())
        send(a, spor(x["inv"], instans, egenskap))

    def kjent(a: str, instans: int, lev_id: Optional[int] = None, andre: bool = False) -> None:
        """It has said who it is. Now for its name and who made it."""
        x = T[a]
        if x["inst"] is None:
            x["inst"], x["svar"] = instans, naa()
            # Some answer only the Who-Is of the second round, and that is not late. One that answers the same question the second time is:
            # a slow one would have answered the first, and the number on the answer says which one it was.
            tap[2] += x["runder"] > 2 or andre
            x["d"] = {"device_instance": instans, "address": a, "object_name": None, "vendor_name": None}
            funnet[a] = x["d"]
            x["vil"] = {NAVN: 0, LEVERANDOR: 0, **({} if lev_id is not None else {LEV_ID: 0}), "bdt": 0}
            for hva in x["vil"]:
                hast.append((a, hva))
        elif instans != x["inst"]:
            x["d"].setdefault("flere_id", [])
            if instans not in x["d"]["flere_id"]:
                x["d"]["flere_id"].append(instans)
        if lev_id is not None:
            x["d"]["vendor_id"] = lev_id
            x["vil"].pop(LEV_ID, None)

    def ta_imot(vent: float) -> None:
        try:
            if not select.select([s], [], [], vent)[0]:
                return
        except (OSError, ValueError):
            return
        for _ in range(400):
            try:
                d, fra = s.recvfrom(2048)
            except BlockingIOError:
                return
            except OSError:
                continue
            a = paa_ip.get(fra[0])
            if a is None:
                continue
            x, m = T[a], tolk(d)
            if m is None or m.get("bak"):
                continue
            if m["slag"] == "bdt":
                bbmd[a] = [p for p in m["andre"] if _delt(p)[0] != fra[0]]
                x["vil"].pop("bdt", None)
            elif m["slag"] == "ikke-bbmd":
                x["vil"].pop("bdt", None)
            elif m["slag"] == "iam":
                kjent(a, m["instans"], m["leverandor"] if isinstance(m["leverandor"], int) else None)
            else:
                sporsmal = x["ute"].pop(m["inv"], None)
                if sporsmal is None:
                    continue
                egenskap, da = sporsmal
                rtt.append(naa() - da)
                tap[1] += 1
                tider.setdefault(a, (naa() - da) * 1000)
                if m["slag"] == "nei":
                    if egenskap == HVEM and x["inst"] is None:
                        if not x["nei"]:
                            hast.append((a, "hvem"))
                        x["nei"] = True
                    else:
                        x["vil"].pop(egenskap, None)
                elif egenskap == HVEM:
                    v = m["verdi"]
                    if isinstance(v, tuple) and v[0] == 8:
                        kjent(a, v[1], andre=m["inv"] > 1)
                elif x["d"] is not None and m["verdi"] not in (None, "", b""):
                    x["d"][{NAVN: "object_name", LEVERANDOR: "vendor_name", LEV_ID: "vendor_id"}[egenskap]] = m["verdi"]
                    x["vil"].pop(egenskap, None)

    def detalj(a: str, hva) -> None:
        x = T[a]
        if hva == "hvem":
            send(a, ramme(_HVEM_ER))
        elif hva == "bdt":
            send(a, _BDT)
        else:
            spor_om(a, x["inst"], hva)

    def mas() -> None:
        """What was asked for and never came is asked for again, a few times."""
        t = naa()
        gr = ventetid()
        for a, x in T.items() if len(T) < 400 else [(a, T[a]) for a in funnet]:
            for hva in list(x["vil"]):
                n = x["vil"][hva]
                if t - x.get(("s", hva), 0) > gr:
                    if n >= (2 if hva == "bdt" else 5):
                        x["vil"].pop(hva)
                        continue
                    x["vil"][hva] = n + 1
                    x[("s", hva)] = t
                    if n:
                        tap[0] += hva != "bdt"       # most devices say nothing to that one
                        hast.append((a, hva))

    def ventetid() -> float:
        tregest = sorted(rtt)[int(len(rtt) * .95)] if rtt else .2
        return max(.3, min(1.5, 2.5 * tregest + .12))

    def gaa(ko: deque, til: float, tell: bool = False) -> None:
        """Send what is in line, evenly, and take in what comes, until the line is empty and the time is out."""
        start, sendt, sist_mas = naa(), 0, 0.0
        while not stopp.is_set():
            t = naa()
            lov = min(24, int((t - start) * takt) + 1 - sendt)
            while lov > 0 and (hast or ko):
                if hast:
                    detalj(*hast.popleft())
                else:
                    a = ko.popleft()
                    x = T[a]
                    if tell:
                        status["done"] += 1
                    if x["inst"] is None:
                        x["sendt"] = t
                        x["runder"] += 1
                        if not x["nei"]:
                            spor_om(a, JOKER, HVEM)
                        if x["nei"] or status["runde"] % 2 == 1:
                            send(a, ramme(_HVEM_ER))
                sendt, lov = sendt + 1, lov - 1
            if t - sist_mas > .1:
                sist_mas = t
                mas()
            fortell()
            if not ko and not hast:
                start, sendt = naa(), 0
                if t >= til or not any(x["inst"] is None or x["vil"] for x in (T.values() if len(T) < 400 else [T[a] for a in stille[:1]] + [T[a] for a in funnet])):
                    return
            ta_imot(.004 if ko or hast else .02)
            if not ko and til < t:
                til = t

    try:
        stille = list(rekke)
        r = tomme = 0
        while r < maks + (3 if taalmodig or mister() else 0):
            stille = [a for a in stille if T[a]["inst"] is None]
            if stopp.is_set() or not stille:
                break
            if r >= runder and tomme >= 2 and not (taalmodig and tomme < 5) and not (mister() and tomme < 6):
                break
            for_ = len(funnet)
            status.update(runde=r, done=0, total=len(stille), fase="sok" if r == 0 else "stille")
            fortell(True)
            # The breath between two rounds: long enough for the slowest that has answered so far, longer towards the end.
            pust = ventetid() * (1 + .2 * min(r, 5)) if not (taalmodig and r >= runder) else 2.2
            gaa(deque(stille), naa() + len(stille) / takt + pust, tell=True)
            tomme = 0 if len(funnet) > for_ else tomme + 1
            r += 1
        status["fase"] = "navn"
        frist = naa() + 2.5
        while funnet and naa() < frist and not stopp.is_set() and any(T[a]["vil"] for a in funnet):
            gaa(deque(), naa() + .15)
        fortell(True)
    finally:
        s.close()
    return {"sendt": antall[0], "tider": tider, "funnet": funnet, "avviste": [a for a, x in T.items() if x["nei"] and x["inst"] is None], "bbmd": bbmd}
