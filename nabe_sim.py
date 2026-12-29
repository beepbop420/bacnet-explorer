r"""
NABE simulator: a scanned site, run as BACnet devices on this PC.

    python nabe_sim.py anlegg.json [--fra=2] [--pendling] [--periode=120]
                       [--nett=10.0.0.5/24 --port=47809] [--pluss=900000] [--eier=PID]

The file is a snapshot of devices NABE has read: names, descriptions, units,
values, state texts. Each device is started on its own loopback address
(127.0.0.2, .3, ...) with the same instance number, name and points, so NABE
can scan, read, write and release them exactly as it would at the plant. It is
for practice, demonstrations and testing name checks and hunting detection
without a VPN. By default nothing here ever leaves the PC. With --nett the
devices answer on that network adapter instead, one UDP port each.

While it runs, <file>.styr says how it is to behave: the speed of simulated
time, the outdoor temperature, and per point a profile (fixed, sine, ramp,
step, outdoor curve) or a forced alarm or fault.

Values move a little, so Live and the trend look alive. With --pendling the
room sensor (RT) and the valve (SB) of every loop swing together, which is
what the hunting detector is for.

When every device is up, <file>.klar is written with the address each one got.
The process runs until it is stopped (NABE stops it, or Ctrl+C). With --eier it
also stops when that process is gone, so a NABE that was killed leaves nothing
behind on the addresses.
"""
import asyncio
import json
import math
import os
import random
import re
import sys
import time
import zlib
from pathlib import Path

import bacnet_core  # noqa: F401  (keeps the UDP socket alive on Windows)
from bacpypes3.ipv4.app import NormalApplication
from bacpypes3.local.analog import AnalogInputObject, AnalogOutputObject, AnalogValueObjectCmd
from bacpypes3.local.binary import BinaryInputObject, BinaryOutputObject, BinaryValueObjectCmd
from bacpypes3.local.device import DeviceObject
from bacpypes3.local.multistate import (MultiStateInputObject, MultiStateOutputObject,
                                        MultiStateValueObject)
from bacpypes3.pdu import IPv4Address
from bacpypes3.apdu import ReadRangeACK
from bacpypes3.basetypes import (DailySchedule, DateTime, DeviceObjectPropertyReference, LogRecord, LogRecordLogDatum,
                                 TimeValue)
from bacpypes3.constructeddata import SequenceOf
from bacpypes3.errors import ExecutionError
from bacpypes3.local.object import Object as LokaltObjekt
from bacpypes3.object import ScheduleObject, TrendLogObject
from bacpypes3.primitivedata import Boolean

KLASSER = {
    "analog-input": AnalogInputObject, "analog-output": AnalogOutputObject,
    "analog-value": AnalogValueObjectCmd,
    "binary-input": BinaryInputObject, "binary-output": BinaryOutputObject,
    "binary-value": BinaryValueObjectCmd,
    "multi-state-input": MultiStateInputObject, "multi-state-output": MultiStateOutputObject,
    "multi-state-value": MultiStateValueObject,
}
KOMMANDERBAR = {"analog-output", "analog-value", "binary-output", "binary-value", "multi-state-output"}
PEND_RE = re.compile(r"(?:^|[^A-Za-z0-9])(RT|SB)(\d{2,4})(?!\d)", re.I)
PEND_SYS = re.compile(r"(?:^|\D)(\d{3})[._\-](\d{3})(?!\d)")
SP_RE = re.compile(r"(?:[-_.\s]SPT?|Sp|Spt)$")
HJERTE_RE = re.compile(r"(?:^|[._\-])(HB|HEARTBEAT)(?:_[A-Z]+)?$", re.I)


def enhet(tekst):
    """degrees-celsius -> degreesCelsius, the spelling bacpypes3 uses."""
    if not tekst or tekst == "no-units":
        return "noUnits"
    return re.sub(r"-(\w)", lambda m: m.group(1).upper(), str(tekst))


def tall(v, standard=0.0):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else standard


def revisjon(d):
    """The number a controller counts up when its objects change. Here it follows from what they are called, so another
    simulation at the same address is not taken for the one that was there before."""
    hva = [[p.get("objid"), p.get("name"), p.get("description"), p.get("units"), p.get("state_text")] for p in d.get("punkter") or []]
    return zlib.crc32(json.dumps(hva, ensure_ascii=False, default=str).encode("utf-8")) & 0x7FFFFFFF


def lag_objekt(p):
    """One point as a bacpypes3 object, or None when its type is not simulated."""
    typ = p.get("type")
    klasse = KLASSER.get(typ)
    if klasse is None or p.get("instance") is None:
        return None
    navn = p.get("name") or f"{typ}-{p['instance']}"
    kw = dict(objectIdentifier=(typ, int(p["instance"])), objectName=navn,
              description=p.get("description") or "", statusFlags=[0, 0, 0, 0])
    v = p.get("value")
    tekster = [str(x) for x in (p.get("state_text") or [])]
    if typ.startswith("analog"):
        verdi = tall(v)
        kw.update(presentValue=verdi, units=enhet(p.get("units")), covIncrement=max(0.1, abs(verdi) * 0.005))
        if typ != "analog-input":
            kw["relinquishDefault"] = verdi
    elif typ.startswith("binary"):
        pv = "active" if v == "active" else "inactive"
        kw["presentValue"] = pv
        if typ != "binary-value":
            kw["polarity"] = "normal"
        if typ in KOMMANDERBAR:
            kw["relinquishDefault"] = pv
        if len(tekster) >= 2:
            kw["inactiveText"], kw["activeText"] = tekster[0], tekster[1]
    else:
        n = len(tekster) or max(int(tall(v, 1)), 2)
        pv = min(max(int(tall(v, 1)), 1), n)
        kw.update(presentValue=pv, numberOfStates=n)
        if len(tekster) == n:
            kw["stateText"] = tekster
        if typ in KOMMANDERBAR:
            kw["relinquishDefault"] = pv
    try:
        return klasse(**kw)
    except Exception:
        # An odd unit or text should not cost the point: try again without them.
        for k in ("units", "stateText", "inactiveText", "activeText", "description"):
            kw.pop(k, None)
        try:
            return klasse(**kw)
        except Exception:
            return None


POSTER = {}  # trend log object -> its records


class Trendlogg(LokaltObjekt, TrendLogObject):
    """A trend log with its history made up at start. Read with ReadRange."""


class Ur(LokaltObjekt, ScheduleObject):
    """A schedule holds its week and says what it is on now. It names the point it runs, and leaves it alone."""

    def naa(self, t: time.struct_time) -> None:
        """What the week says at this moment: the last change today, or the last one before today."""
        for i in range(7):
            har = [x for x in self._uke[(t.tm_wday - i) % 7] if i or x[0] <= f"{t.tm_hour:02d}:{t.tm_min:02d}"]
            if har:
                self.presentValue = Boolean(bool(max(har)[1]))
                return


def lag_logg(p):
    """{"logg": {"av": "analog-input,1", "verdier": [...], "intervall": 900}}: the last value is from now."""
    d = p["logg"]
    steg = max(int(d.get("intervall") or 900), 1)
    naa = time.time()
    poster = []
    for i, v in enumerate(d.get("verdier") or []):
        t = time.localtime(naa - steg * (len(d["verdier"]) - 1 - i))
        poster.append(LogRecord(
            timestamp=DateTime(date=(t.tm_year - 1900, t.tm_mon, t.tm_mday, t.tm_wday + 1),
                               time=(t.tm_hour, t.tm_min, t.tm_sec, 0)),
            logDatum=LogRecordLogDatum(realValue=float(v))))
    o = Trendlogg(objectIdentifier=("trend-log", int(p["instance"])), objectName=p.get("name") or "",
                  logInterval=steg * 100, bufferSize=len(poster), recordCount=len(poster), totalRecordCount=len(poster),
                  logDeviceObjectProperty=DeviceObjectPropertyReference(objectIdentifier=d["av"], propertyIdentifier="presentValue"))
    POSTER[o] = poster
    return o


def lag_ur(p):
    """{"uke": [[["06:00", 1], ["17:00", 0]], ...seven days, Monday first], "styrer": ["multi-state-value,1"]}."""
    dager = []
    for skift in p["uke"]:
        liste = [TimeValue(time=(int(k[:2]), int(k[3:5]), 0, 0), value=Boolean(bool(v))) for k, v in skift]
        dager.append(DailySchedule(daySchedule=liste))
    o = Ur(objectIdentifier=("schedule", int(p["instance"])), objectName=p.get("name") or "",
           description=p.get("description") or "", presentValue=Boolean(False), weeklySchedule=dager,
           scheduleDefault=Boolean(False),
           listOfObjectPropertyReferences=[DeviceObjectPropertyReference(objectIdentifier=s, propertyIdentifier="presentValue") for s in p.get("styrer") or []])
    o._uke = p["uke"]
    o.naa(time.localtime())
    return o


class SimApp(NormalApplication):
    """bacpypes3 has no server side for ReadRange; a trend log needs one."""

    async def do_ReadRangeRequest(self, apdu):
        o = self.get_object_id(apdu.objectIdentifier)
        poster = POSTER.get(o)
        if poster is None or not apdu.range or not apdu.range.byPosition:
            raise ExecutionError(errorClass="property", errorCode="propertyIsNotAList")
        fra, antall = apdu.range.byPosition.referenceIndex, min(apdu.range.byPosition.count, 40)
        biten = poster[fra - 1:fra - 1 + antall]
        svar = ReadRangeACK(context=apdu)
        svar.objectIdentifier = apdu.objectIdentifier
        svar.propertyIdentifier = apdu.propertyIdentifier
        svar.resultFlags = [int(fra <= 1), int(fra - 1 + len(biten) >= len(poster)), int(fra - 1 + len(biten) < len(poster))]
        svar.itemCount = len(biten)
        svar.itemData = SequenceOf(LogRecord)(biten)
        await self.response(svar)


def utetemp(ts):
    """A day and a night: 2 degrees on average, 8 either way, warmest at three in the afternoon."""
    return 2.0 + 8.0 * math.sin(2 * math.pi * (ts % 86400 - 32400) / 86400)


def kurve_verdi(kurve, x):
    """Straight lines between the points, flat outside the ends."""
    pkt = sorted((float(a), float(b)) for a, b in kurve)
    if not pkt:
        return None
    if x <= pkt[0][0]:
        return pkt[0][1]
    for (x0, y0), (x1, y1) in zip(pkt, pkt[1:]):
        if x <= x1:
            return y0 if x1 == x0 else y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return pkt[-1][1]


def profil_verdi(p, ts, ute):
    """The value a profile gives at simulated time ts, or None when the profile says nothing."""
    hva = p.get("profil")
    lav, hoy = tall(p.get("min"), 0.0), tall(p.get("maks"), 100.0)
    per = max(tall(p.get("periode"), 600.0), 2.0)
    if hva == "fast":
        return tall(p.get("verdi"))
    if hva == "sinus":
        return (lav + hoy) / 2 + (hoy - lav) / 2 * math.sin(2 * math.pi * ts / per)
    if hva == "rampe":
        return lav + (hoy - lav) * ((ts % per) / per)
    if hva == "sprang":
        return hoy if (ts % per) >= per / 2 else lav
    if hva == "ute":
        return ute
    if hva == "utekomp":
        return kurve_verdi(p.get("kurve") or [], ute)
    return None


def sett(o, navn, verdi):
    try:
        setattr(o, navn, verdi)
    except Exception:
        pass


class Enhet:
    """One simulated device and the points that move."""

    def __init__(self, app, data, pendling, periode):
        self.app, self.data, self.pendling, self.periode = app, data, pendling, periode
        self.levende = []        # (objekt, base, enhet, brukes av sløyfe)
        self.hjerter = []
        self.urer = []
        self.par = []            # (rt, rt-base, sb, sb-base, rt-enhet)
        self.hoppet = 0
        self.antall = 0
        self.objekter = {}       # objid -> (objekt, type)
        self.adresse = ""
        self.tvunget = {}        # objid -> "alarm" | "feil"
        self.styrte = set()      # id() of the objects a profile drives

    def styr(self, punkter, ts, ute):
        mine = {k.split("|", 1)[1]: v for k, v in punkter.items() if k.startswith(self.adresse + "|")}
        self.styrte = set()
        for objid, p in mine.items():
            o, typ = self.objekter.get(objid, (None, ""))
            if o is None:
                continue
            v = profil_verdi(p, ts, ute)
            if v is not None:
                self.styrte.add(id(o))
                if typ.startswith("analog"):
                    sett(o, "presentValue", round(v, 3))
                elif typ.startswith("binary"):
                    sett(o, "presentValue", "active" if v > (tall(p.get("min"), 0.0) + tall(p.get("maks"), 1.0)) / 2
                         or (p.get("profil") == "fast" and v >= 1) else "inactive")
                else:
                    sett(o, "presentValue", max(1, int(round(v))))
        for objid, (o, _) in self.objekter.items():
            ny = (mine.get(objid) or {}).get("tilstand")
            ny = ny if ny in ("alarm", "feil") else None
            if ny == self.tvunget.get(objid):
                continue
            sett(o, "statusFlags", [int(ny == "alarm"), int(ny == "feil"), 0, 0])
            sett(o, "eventState", "offnormal" if ny == "alarm" else "fault" if ny == "feil" else "normal")
            sett(o, "reliability", "noSensor" if ny == "feil" else "noFaultDetected")
            if ny:
                self.tvunget[objid] = ny
            else:
                self.tvunget.pop(objid, None)

    def bygg(self):
        navn = {}
        for p in self.data.get("punkter") or []:
            if p.get("logg") or p.get("uke"):
                self.app.add_object(o := lag_logg(p) if p.get("logg") else lag_ur(p))
                if p.get("uke"):
                    self.urer.append(o)
                self.antall += 1
                continue
            o = lag_objekt(p)
            if o is None:
                self.hoppet += 1
                continue
            try:
                self.app.add_object(o)
            except Exception:
                self.hoppet += 1
                continue
            self.antall += 1
            self.objekter[f"{p['type']},{int(p['instance'])}"] = (o, p["type"])
            navn[p.get("name") or ""] = (p, o)
            if p["type"] == "analog-input":
                self.levende.append([o, tall(p.get("value")), str(p.get("units") or "")])
            if p["type"].startswith("binary") and HJERTE_RE.search(p.get("name") or ""):
                self.hjerter.append(o)
        if self.pendling:
            rt, sb = {}, {}
            for n, (p, o) in navn.items():
                m = PEND_RE.search(n)
                # RT401-SP is the setpoint of the loop, not its sensor.
                if not m or not p["type"].startswith("analog") or SP_RE.search(n):
                    continue
                s = PEND_SYS.search(n)
                nokkel = ((s.group(1) + "." + s.group(2)) if s else "", m.group(2))
                (rt if m.group(1).upper() == "RT" else sb)[nokkel] = (p, o)
            for k, (p, o) in rt.items():
                if k in sb:
                    q, so = sb[k]
                    self.par.append((o, tall(p.get("value")), so, tall(q.get("value")), str(p.get("units") or "")))
            # A swinging loop is driven by the swing, not by the random walk.
            brukt = {id(x[0]) for x in self.par} | {id(x[2]) for x in self.par}
            self.levende = [x for x in self.levende if id(x[0]) not in brukt]

    def tikk(self, t, hjerte):
        for o in self.urer:
            o.naa(time.localtime())
        for x in self.levende:
            o, base, u = x
            if id(o) in self.styrte:
                continue
            ny = tall(o.presentValue) + (base - tall(o.presentValue)) * 0.08 + random.gauss(0, max(abs(base) * 0.003, 0.01))
            if "percent" in u:
                ny = min(100.0, max(0.0, ny))
            try:
                o.presentValue = round(ny, 3)
            except Exception:
                pass
        for o in self.hjerter:
            try:
                o.presentValue = "active" if hjerte else "inactive"
            except Exception:
                pass
        w = 2 * math.pi * t / max(self.periode, 5)
        for rt, rt_base, sb, sb_base, u in self.par:
            if id(rt) in self.styrte or id(sb) in self.styrte:
                continue
            amp = 1.0 if "celsius" in u else max(abs(rt_base) * 0.03, 0.5)
            try:
                rt.presentValue = round(rt_base + amp * math.sin(w), 3)
                sb.presentValue = round(min(100.0, max(0.0, sb_base + 30.0 * math.sin(w + math.pi / 2))), 3)
            except Exception:
                pass


def lever(pid):
    """Is the process there still? In doubt, yes."""
    try:
        if sys.platform != "win32":
            os.kill(pid, 0)
            return True
        import ctypes
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.OpenProcess.restype = ctypes.c_void_p
        h = k.OpenProcess(0x00100000, False, pid)            # SYNCHRONIZE: enough to ask whether it has ended
        if not h:
            return ctypes.get_last_error() == 5              # access denied: somebody is there
        try:
            return k.WaitForSingleObject(ctypes.c_void_p(h), 0) != 0
        finally:
            k.CloseHandle(ctypes.c_void_p(h))
    except ProcessLookupError:
        return False
    except Exception:
        return True


async def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    fil = Path(sys.argv[1])
    valg = {a.split("=")[0]: (a.split("=", 1)[1] if "=" in a else True) for a in sys.argv[2:]}
    fra = int(valg.get("--fra", 2))
    periode = float(valg.get("--periode", 120))
    snap = json.loads(fil.read_text(encoding="utf-8"))
    enheter = snap.get("enheter") or []
    if fra + len(enheter) > 250:
        print("For mange enheter for 127.0.0.x", file=sys.stderr)
        return 1
    apper, kart = [], []
    nett = valg.get("--nett")
    port = int(valg.get("--port", 47809))
    pluss = int(valg.get("--pluss", 0))
    eier = int(valg.get("--eier", 0))
    for i, d in enumerate(enheter):
        if nett:
            vert, maske = str(nett).split("/")
            adresse = f"{vert}:{port + i}"
            binding = f"{vert}/{maske}:{port + i}"
        else:
            adresse = f"127.0.0.{fra + i}"
            binding = f"{adresse}/8"
        instans = int(d["device_instance"]) + pluss
        if instans >= 4194303:
            instans = int(d["device_instance"])
        navnet = d.get("object_name") or f"SIM-{fra + i}"
        # On a real network it must never pass for the controller it was copied from.
        if nett and not navnet.upper().startswith("SIM"):
            navnet = "SIM " + navnet
        dev = DeviceObject(objectIdentifier=("device", instans),
                           objectName=navnet,
                           vendorIdentifier=int(d.get("vendor_id") or 999), maxApduLengthAccepted=1476,
                           segmentationSupported="noSegmentation", databaseRevision=revisjon(d),
                           vendorName=d.get("vendor_name") or "NABE Simulator")
        app = SimApp(dev, IPv4Address(binding))
        e = Enhet(app, d, "--pendling" in valg, periode)
        e.adresse = adresse
        e.bygg()
        apper.append(e)
        kart.append({"address": adresse, "original": d.get("address"), "device_instance": instans,
                     "navn": navnet, "punkter": e.antall, "hoppet": e.hoppet})
    await asyncio.sleep(0.5)
    # Whole or not at all: NABE reads it the moment it appears.
    ny = fil.with_suffix(".klar-ny")
    ny.write_text(json.dumps({"enheter": kart, "fra": fra}), encoding="utf-8")
    ny.replace(fil.with_suffix(".klar"))
    print(f"KLAR {len(kart)} enheter", flush=True)
    styrfil = fil.with_suffix(".styr")
    styr, lest = {}, None
    # Simulated time starts at the real time of day and then runs as fast as asked.
    naa = time.localtime()
    ts = naa.tm_hour * 3600 + naa.tm_min * 60 + naa.tm_sec
    sist, t_sim, n = time.time(), 0.0, 0
    while True:
        await asyncio.sleep(1)
        n += 1
        if eier and n % 3 == 0 and not lever(eier):
            return 0
        try:
            m = styrfil.stat().st_mtime_ns
            if m != lest:
                styr, lest = json.loads(styrfil.read_text(encoding="utf-8")), m
        except (OSError, ValueError):
            pass
        fart = min(max(tall(styr.get("fart"), 1.0), 1.0), 60.0)
        dt = (time.time() - sist) * fart
        sist = time.time()
        ts += dt
        t_sim += dt
        ute = tall(styr.get("ute"), None) if isinstance(styr.get("ute"), (int, float)) else utetemp(ts)
        for e in apper:
            e.styr(styr.get("punkter") or {}, t_sim, ute)
            if n % 2 == 0 or fart > 1:
                e.tikk(t_sim, (n // 2) % 3 == 0)


if __name__ == "__main__":
    try:
        sys.exit(asyncio.run(main()) or 0)
    except KeyboardInterrupt:
        pass
