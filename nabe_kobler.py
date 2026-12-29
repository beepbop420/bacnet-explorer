"""
Bus couplers: the box at the end of a row of terminals, with the sensors on them and no name for any of it.

A coupler on Modbus answers 256 registers of zeros and a few numbers, and there are buildings with fifty of them. What it does not say in the
registers it says elsewhere: which coupler it is, how many bits it has of each kind, and which terminals stand on its rail, in their order.
With the list of terminals each register is a channel of one of them, with the scale the terminal has, and a sensor that is not there is told
from one that is cold.

    who it is     holding registers 0x1000 (Beckhoff), 0x2012 (WAGO)
    how much      holding registers 0x1010 to 0x1013, in bits (0x1022 to 0x1025 at WAGO)
    the rail      Beckhoff BK, BC and BX: table 9 in the coupler, over ADS. EK9000: holding registers from 0x6000. WAGO: 0x2030

What is put together has to add up to exactly the number of bits the coupler says it has. Where it does not, the terminals that can not be
placed are numbered words and nothing more: a number with the name of another sensor on it is worse than a number.

It only reads. Over Modbus function 1, 2, 3 and 4, over ADS the one command that reads, and only the tables of the coupler itself: a question
to a terminal goes over the bus that the measured values go over, and is not asked. The first one to connect over Modbus is the only one that
may write, and that is the controller. So the connection is closed after each reading (`Innebygd.kort_besok`), and there is a pause between
the questions.

A channel with nothing on it is spare, and nothing is wrong. One that had a number yesterday has lost its sensor, and that is a fault. What each
channel last said is kept, so the two can be told apart (`Innebygd.vurder`).

Sources: Beckhoff BK9000, BK9050 and BK9100, version 4.7.0; EK9000, version 2.4.0; the documents of KL30xx, KL32xx, KL34xx, KL40xx and KL44xx.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import struct
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

import nabe_modbus as nm

FORSTE = "kobler_"
ADS_PORT = int(os.environ.get("NABE_ADS_PORT") or 48898)
PUST = 0.1                                   # seconds between two questions to a coupler
DOGN = 86400


# ------------------------------------------------------------------ the terminals
# What a channel is: the kind, the number that is the end of its scale in the register, and what that is in its own unit.
_MAL = {"v10": ("0 til 10 V|0 to 10 V", 32767, 10.0, "V"), "pm10": ("−10 til 10 V|−10 to 10 V", 32767, 10.0, "V"), "v2": ("0 til 2 V|0 to 2 V", 32767, 2.0, "V"), "pm2": ("−2 til 2 V|−2 to 2 V", 32767, 2.0, "V"),
        "ma20": ("0 til 20 mA|0 to 20 mA", 32767, 20.0, "mA"), "ma4": ("4 til 20 mA|4 to 20 mA", 32767, 16.0, "mA"),
        "t10": ("Temperatur|Temperature", 10, 1.0, "°C"), "t100": ("Temperatur|Temperature", 100, 1.0, "°C"), "": ("", 1, 1.0, "")}
# The third digit of a Beckhoff analog terminal is what it measures, and the fourth how many channels it has.
_INN30 = {"0": "pm10", "1": "ma20", "2": "ma4", "4": "ma20", "5": "ma4", "6": "v10"}
_INN31 = {"0": "pm10", "1": "ma20", "2": "ma4", "3": "pm10", "4": "ma20", "5": "ma4", "6": "v10", "7": "v2", "8": "pm2"}
_UT = {"0": "v10", "1": "ma20", "2": "ma4", "3": "pm10"}
# WAGO 750 by its item number: the voltage or the current of each, and how many channels. Those there is any doubt about are not here.
_WAGO = {"ma20": ((452, 2), (453, 4), (465, 2), (472, 2), (480, 2)), "ma4": ((454, 2), (455, 4), (466, 2), (474, 2), (485, 2), (492, 2)), "v10": ((459, 4), (467, 2), (468, 4), (477, 2), (478, 2)), "pm10": ((456, 2), (457, 4), (476, 2), (479, 2)),
         "t10": ((460, 4), (461, 2), (469, 2))}
_WAGO_UT = {"ma20": ((552, 2), (553, 4), (585, 2)), "ma4": ((554, 2), (555, 4)), "v10": ((550, 2), (559, 4)), "pm10": ((556, 2), (557, 4))}
_ANDRE = {6001: "RS232", 6021: "RS422/RS485", 6031: "RS232", 6041: "RS422/RS485", 6051: "Dataveksling|Data exchange", 6201: "AS-i", 6211: "AS-i", 6301: "KNX", 6401: "LON", 6581: "EnOcean", 6583: "EnOcean", 6771: "MP-Bus", 6781: "M-Bus", 6811: "DALI", 6821: "DALI",
          3403: "Effektmåling|Power measurement", 3413: "Effektmåling|Power measurement", 1501: "Teller|Counter", 5001: "Giver|Encoder", 5101: "Giver|Encoder", 5111: "Giver|Encoder", 5121: "Giver|Encoder", 5151: "Giver|Encoder", 2502: "PWM", 2512: "PWM"}


def klemme(nr: int, slag: str = "BK") -> Optional[Dict[str, Any]]:
    """What a terminal with this number is: how many channels in and out, and what they are. Nothing for one that is not known, and then it is
    the sum of the bits that has to tell how much room it takes."""
    if slag == "WAGO":
        x = next(((n, m, inn) for tab, inn in ((_WAGO, True), (_WAGO_UT, False)) for m, l in tab.items() for vare, n in l if vare == nr), None)
        return {"inn": x[0] if x[2] else 0, "ut": 0 if x[2] else x[0], "mal": x[1]} if x else None
    s, el = str(nr), slag == "EK"
    n = int(s[-1]) if len(s) == 4 else 0
    if n not in (1, 2, 4, 8):
        return None
    if s[:3] in ("320", "321", "322"):
        return {"inn": n, "ut": 0, "mal": "t100" if s[:3] == "320" and n == 8 and not el else "t10"}
    if s[:3] in ("330", "331"):
        return {"inn": n, "ut": 0, "mal": "t10"}
    if s[0] == "3" and s[1] in ("01" if el else "014"):
        m = (_INN31 if s[1] == "1" and not el else _INN30).get(s[2])
        if m and not (s[1] == "4" and s[2] in "12"):
            return {"inn": n, "ut": 0, "mal": m}
    if s[0] == "4" and s[1] in ("01" if el else "014") and s[2] in _UT:
        return {"inn": 0, "ut": n, "mal": _UT[s[2]]}
    return None


def _digital(kode: int, slag: str = "BK") -> Optional[Tuple[int, int]]:
    """A digital terminal says no number: an entry with the highest bit set is how many bits it has, and whether they go in, out or both ways.
    On EtherCAT it has its number, 1xxx in and 2xxx out, and the number says how many. Nothing for one that is not digital."""
    if kode & 0x8000:
        n = kode >> 8 & 0x7F
        return (n if kode & 1 else 0, n if kode & 2 else 0)
    if slag != "EK" or not 1000 <= kode <= 2999:
        return None
    n = 16 if kode % 10 == 9 else kode % 10
    return (8, 8) if kode in (1852, 1859) else (n, 0) if kode < 2000 else (0, n)


def rekke(typer: Sequence[int], slag: str = "BK") -> List[Dict[str, Any]]:
    """The terminals from the list in the coupler. One with eight analog channels takes two places in it, four channels in each."""
    ut: List[Dict[str, Any]] = []
    i = 0
    while i < len(typer):
        t = typer[i]
        dig = _digital(t, slag)
        if dig:
            ut.append({"nr": len(ut) + 1, "type": 0, "tall": 0 if t & 0x8000 else t, "di": dig[0], "do": dig[1]})
        else:
            k = klemme(t, slag)
            if k and max(k["inn"], k["ut"]) == 8 and typer[i + 1:i + 2] == [t] and slag == "BK":
                i += 1
            ut.append({"nr": len(ut) + 1, "type": t, "kjent": bool(k), **(k or {"inn": 0, "ut": 0, "mal": ""})})
        i += 1
    return ut


# Words for each channel of a terminal in the two halves of the image: in from it, and out to it, and which word of them has the number.
_FULL = lambda k: (2 * (k["inn"] + k["ut"]), 2 * (k["inn"] + k["ut"]))
_KORT = lambda k: (k["inn"], k["ut"])
_ETHERCAT = lambda k: (2 * k["inn"], k["ut"])


def legg_ut(klemmer: List[Dict[str, Any]], lengder: Sequence[int], slag: str = "BK") -> Optional[str]:
    """Where in the image each terminal has its words: the analog ones first in the order they stand, and then the digital ones, bit by bit.
    The coupler shows the control and status of each channel beside its number, or the numbers alone. The one that adds up is the one it is.
    Returns which it was, and None when neither does. A terminal that is not known gets the room that is left, when there is only that one kind."""
    ao, ai, do, di = lengder
    inn = ut = 0
    for k in klemmer:
        if not k["type"]:
            k["di_fra"], k["do_fra"], inn, ut = inn, ut, inn + k["di"], ut + k["do"]
    if (inn, ut) != (di, do):
        for k in klemmer:
            k.pop("di_fra", None), k.pop("do_fra", None)
    analoge = [k for k in klemmer if k["type"]]
    ukjente = [k for k in analoge if not k["kjent"]]
    if not analoge:
        return "" if ai == ao == 0 else None
    for navn, bredde in (("ethercat", _ETHERCAT),) if slag == "EK" else (("verdi", _KORT),) if slag == "WAGO" else (("full", _FULL), ("verdi", _KORT)):
        si, so = ai // 16 - sum(bredde(k)[0] for k in analoge if k["kjent"]), ao // 16 - sum(bredde(k)[1] for k in analoge if k["kjent"])
        n = len(ukjente)
        if si < 0 or so < 0 or ai % 16 or ao % 16 or (not n and (si or so)) or (n and (len({k["type"] for k in ukjente}) > 1 or si % n or so % n or not si + so)):
            continue
        a = u = 0
        for k in analoge:
            b = bredde(k) if k["kjent"] else (si // n, so // n)
            k["ord"], a, u = [a, b[0], u, b[1]], a + b[0], u + b[1]
        return navn
    return None


# ------------------------------------------------------------------ who is it, and what is on the rail
_HVEM = re.compile(r"^(BK|BC|BX|EK|LC)\s?(\d{4})\s*([A-Z0-9.]*)")


def _tekst(ordene: Sequence[int], bytt: bool) -> str:
    raa = b"".join(struct.pack("<H" if bytt else ">H", o) for o in ordene)
    return re.sub(r"[^\x20-\x7e]+", " ", raa.decode("latin-1")).strip()


def les_navn(ordene: Sequence[int]) -> Optional[Dict[str, str]]:
    """Seven registers with the type and the edition of the program, two letters in each and the last of them first: KB0905B .300."""
    for bytt in (True, False):
        m = _HVEM.match(_tekst(ordene, bytt))
        if m:
            return {"lev": "Beckhoff", "navn": f"{m[1]}{m[2]}", "slag": "EK" if m[1] == "EK" else "BK", "fw": m[3]}
    return None


async def _reg(client: "nm.ModbusClient", unit: int, start: int, antall: int) -> List[int]:
    """Registers, or nothing where the device says it does not have them. Any other refusal is one: a coupler whose terminals have stopped
    answering says so to every question, and it is a coupler all the same."""
    try:
        return await client.read_registers(unit, "holding", start, antall)
    except nm.ModbusException as e:
        if e.code in (1, 2, 3, 10, 11):
            return []
        raise


async def hvem(client: "nm.ModbusClient", unit: int, vendor: str = "") -> Optional[Dict[str, Any]]:
    """Is it a coupler? Two questions for what is not, and none for one that has said who made it."""
    v = str(vendor or "").lower()
    if v and not re.search(r"beckhoff|wago", v):
        return None
    d = les_navn(await _reg(client, unit, 0x1000, 7))
    if d:
        client.pust = PUST
        L = await _reg(client, unit, 0x1010, 4)
        return {**d, "lengder": L} if len(L) == 4 else None
    # Constants that are the same in every WAGO: 0x1234, and then the bits every other way. Each of its registers has to be asked for by itself.
    if (await _reg(client, unit, 0x2002, 1))[:1] != [0x1234] or (await _reg(client, unit, 0x2003, 1))[:1] != [0xAAAA] or (await _reg(client, unit, 0x2004, 1))[:1] != [0x5555]:
        return None
    serie, vare = (await _reg(client, unit, 0x2011, 1))[:1], (await _reg(client, unit, 0x2012, 1))[:1]
    if serie != [750] or not vare or not 300 <= vare[0] <= 999:
        return None
    L = [x for r in range(0x1022, 0x1026) for x in (await _reg(client, unit, r, 1))[:1]]
    st = [(await _reg(client, unit, r, 1))[:1] for r in (0x2013, 0x2014)]
    return {"lev": "WAGO", "navn": f"750-{vare[0]}", "slag": "WAGO", "fw": ".".join(str(x[0]) for x in st if x), "lengder": L if len(L) == 4 else [0, 0, 0, 0]}


async def les_tabell(host: str, tabell: int = 9, antall: int = 65, port: int = 48898, tid: float = 3.0) -> List[int]:
    """A table of the coupler over ADS: command 2, which reads, from the registers of the coupler itself. Its address is made of its IP address,
    and needs no route set up in it. OSError when nobody opens, and an empty list when it says no."""
    r, w = await asyncio.wait_for(asyncio.open_connection(host, port), tid)
    try:
        eget = w.get_extra_info("sockname")[0]
        nett = lambda a, slutt: bytes(int(x) for x in a.split(".")) + bytes(slutt)
        spor = struct.pack("<III", 0, tabell << 16, antall * 2)
        ams = nett(w.get_extra_info("peername")[0], (1, 1)) + struct.pack("<H", 100) + nett(eget, (1, 77)) + struct.pack("<H", 32900) + struct.pack("<HHIII", 2, 4, len(spor), 0, 1)
        w.write(struct.pack("<HI", 0, len(ams) + len(spor)) + ams + spor)
        await asyncio.wait_for(w.drain(), tid)
        hode = await asyncio.wait_for(r.readexactly(6), tid)
        n = struct.unpack("<I", hode[2:])[0]
        if not 32 <= n <= 4096:
            return []
        b = await asyncio.wait_for(r.readexactly(n), tid)
        if struct.unpack("<I", b[24:28])[0] or len(b) < 40 or struct.unpack("<I", b[32:36])[0]:
            return []
        data = b[40:40 + struct.unpack("<I", b[36:40])[0]]
        return list(struct.unpack(f"<{len(data) // 2}H", data[:len(data) // 2 * 2]))
    except asyncio.IncompleteReadError as e:
        raise OSError("closed") from e
    finally:
        w.close()
        try:
            await asyncio.wait_for(w.wait_closed(), 1.0)
        except Exception:
            pass


async def _typer(client: "nm.ModbusClient", unit: int, d: Dict[str, Any], host: str) -> Optional[List[int]]:
    """The list of terminals, or None when it was not to be had. The first in it is the coupler."""
    if d["slag"] == "WAGO":
        l = await _reg(client, unit, 0x2030, 65)
    elif d["slag"] == "EK":
        l = await _reg(client, unit, 0x6000, 1)
        l = l + await _reg(client, unit, 0x6001, 64) if l == [9000] else []
    elif host:
        try:
            l = await les_tabell(host, port=ADS_PORT)
        except (OSError, ValueError, asyncio.TimeoutError):
            return None
    else:
        return None
    while l and not l[-1]:
        l.pop()
    return l[1:] if l else None


async def les(client: "nm.ModbusClient", unit: int, host: str = "", vendor: str = "", kjent: Optional[Dict[str, Any]] = None, paa_nytt: bool = False) -> Optional[Dict[str, Any]]:
    """All there is to know about what stands on the rail. `kjent` is what was found the last time: the list of terminals is not asked for
    again within a day while the coupler is the same and has as many bits as it had, and within ten minutes when it was not to be had."""
    try:
        d = await hvem(client, unit, vendor)
    except nm.ModbusException:
        return kjent                             # it answers, and can not say more than that now
    except nm.ModbusError as e:
        if kjent or str(e) != "timeout":
            raise
        return None                              # silent to that question, and there are devices that are to what they do not have
    if not d:
        return None
    naa, samme = time.time(), bool(kjent) and all(kjent.get(k) == d[k] for k in ("navn", "fw", "lengder"))
    if samme and not paa_nytt and naa - kjent.get("lest", 0) < (DOGN if kjent.get("typer") else 600):
        return kjent
    d["typer"] = await _typer(client, unit, d, host)
    d["lest"] = naa
    if samme and (d["typer"] is None or d["typer"] == kjent.get("typer") and not paa_nytt):
        return {**kjent, "lest": naa}            # the same rail, or one that did not say what is on it this time
    if d["typer"] and any(k.get("mal") == "t100" for k in rekke(d["typer"], d["slag"])):
        d["tideler"] = await _tideler(client, unit, d)
    return d


async def _tideler(client: "nm.ModbusClient", unit: int, d: Dict[str, Any]) -> List[int]:
    """KL3208 gives hundredths of a degree, and tenths where somebody has set it so. It ends at 150 degrees: a channel with nothing on it
    stands at 15000 or at 1500, and that tells which of the two it is. Returns the numbers of the terminals that give tenths."""
    klemmer = rekke(d["typer"], d["slag"])
    if legg_ut(klemmer, d["lengder"], d["slag"]) != "full":
        return []
    ut = []
    for k in klemmer:
        if k.get("mal") == "t100":
            o = await _regi(client, unit, k["ord"][0], k["ord"][1])
            if any(o[i] & 0xC2 == 0x42 and o[i + 1] == 1500 for i in range(0, len(o) - 1, 2)):
                ut.append(k["nr"])
    return ut


async def _regi(client: "nm.ModbusClient", unit: int, start: int, antall: int) -> List[int]:
    try:
        return await client.read_registers(unit, "input", start, antall)
    except nm.ModbusException:
        return []


# ------------------------------------------------------------------ the rail as points
def _oppsett(d: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    klemmer = rekke(d.get("typer") or [], d["slag"])
    for k in klemmer:
        if k["nr"] in (d.get("tideler") or ()):
            k["mal"] = "t10"
    return klemmer, legg_ut(klemmer, d["lengder"], d["slag"])


# Bits of the status register of a Beckhoff coupler, and each of them is a fault. The one that says a terminal is wrong is set by the terminal.
_STATUS = (
    (15, "Status.FB", "Kobleren hører ikke PLS-en lenger, vakthunden har løst ut|The coupler no longer hears its controller, the watchdog has elapsed"),
    (1, "Status.CNF", "Feil i oppsettet av kobleren|Fault in the configuration of the coupler"),
    (0, "Status.KB", "Feil på en av klemmene|Fault on one of the terminals"))


def merkelapp(k: Dict[str, Any], slag: str = "BK") -> str:
    """What stands on the terminal itself. The list does not say which digital terminal it is, only how many bits it has."""
    nr = k["type"] or k.get("tall")
    return "" if not nr else f"750-{nr}" if slag == "WAGO" else f"{'EL' if slag == 'EK' else 'KL'}{nr}"


# Compact, a temperature has no status beside it, and stands at the end of its scale where there is nothing
_ENDE = {"t100": [15000], "t10": [8500]}


def punkter(d: Dict[str, Any], en: bool = False) -> List[Dict[str, Any]]:
    """Every channel of every terminal, in the order they stand, and then what the coupler says of itself."""
    s = lambda nb, eng: eng if en else nb
    del_ = lambda t: t.split("|")[-1 if en else 0]
    ao, ai, do, di = d["lengder"]
    klemmer, form = _oppsett(d)
    ut_base = 0x200 if d["slag"] == "WAGO" else 0x800
    ut: List[Dict[str, Any]] = []
    teller = {"AI": 0, "AO": 0, "DI": 0, "DO": 0, "X": 0}
    digitale = bool(klemmer) and all("di_fra" in k for k in klemmer if not k["type"])

    def kanal(k, navn, tekst, **mer):
        ut.append({"name": navn, "description": tekst, "klemme": [k["nr"], mer.pop("kanal"), lapp, mer.pop("ende", 0)], **mer})

    for k in klemmer:
        lapp = merkelapp(k, d["slag"])
        if not k["type"]:
            if not digitale:
                continue
            for ant, fra, kode, fn, ord_ in ((k["di"], k["di_fra"], "DI", "discrete", s("Digital inngang", "Digital input")), (k["do"], k["do_fra"], "DO", "coil", s("Digital utgang", "Digital output"))):
                if ant:
                    teller[kode] += 1
                for n in range(ant):
                    hvor = lapp or s(f"klemme {k['nr']}", f"terminal {k['nr']}")
                    kanal(k, f"{kode}{teller[kode]}.{n + 1}", f"{ord_}, {hvor} {s('kanal', 'channel')} {n + 1}", kanal=n + 1, function=fn, address=fra + n + (ut_base if d["slag"] == "WAGO" and kode == "DO" else 0), type="bool", ut=kode == "DO")
        elif form is not None:
            fra_i, n_i, fra_u, n_u = k["ord"]
            hva, ende, full, enhet = _MAL[k["mal"]]
            skala, start = full / ende, 4.0 if k["mal"] == "ma4" else 0.0
            topp = full + start if enhet in ("V", "mA") else 0
            if k["kjent"]:
                kode, ant = ("AI", k["inn"]) if k["inn"] else ("AO", k["ut"])
                teller[kode] += 1
                for n in range(ant):
                    tekst = f"{del_(hva)}, {lapp} {s('kanal', 'channel')} {n + 1}" if k["inn"] else f"{s('Utgang', 'Output')} {del_(hva)}, {lapp} {s('kanal', 'channel')} {n + 1}"
                    steg = 1 if form == "verdi" or (form == "ethercat" and kode == "AO") else 2
                    if kode == "AI" and steg == 2:
                        kanal(k, f"AI{teller['AI']}.{n + 1}", tekst, kanal=n + 1, function="input", address=fra_i + 2 * n, type="kl16", kl="temp" if enhet == "°C" else k["mal"], scale=skala, offset=start, unit=enhet, ende=topp, el=d["slag"] == "EK")
                    else:
                        kanal(k, f"{kode}{teller[kode]}.{n + 1}", tekst, kanal=n + 1, function="input" if kode == "AI" else "holding", address=(fra_i if kode == "AI" else ut_base + fra_u) + steg * n + steg - 1, type="s16", scale=skala, offset=start, unit=enhet, ende=topp, ut=kode == "AO", tomt=_ENDE.get(k["mal"]) if kode == "AI" and d["slag"] == "BK" else None)
            else:
                hva = del_(_ANDRE.get(k["type"], ""))
                teller["X"] += 1
                for n in range(n_i):
                    kanal(k, f"X{teller['X']}.I{n + 1}", ", ".join(x for x in (hva, f"{lapp} {s('ord inn', 'word in')} {n + 1}") if x), kanal=n + 1, function="input", address=fra_i + n, type="u16")
                for n in range(n_u):
                    kanal(k, f"X{teller['X']}.O{n + 1}", ", ".join(x for x in (hva, f"{lapp} {s('ord ut', 'word out')} {n + 1}") if x), kanal=n_i + n + 1, function="holding", address=ut_base + fra_u + n, type="u16")
    # What could not be placed: how many there are is known, and nothing else
    if form is None or not klemmer:
        full = d["slag"] == "BK" and ai == ao and ai % 32 == 0         # both ways alike: the status of each channel stands beside its number
        for n in range(ai // 16):
            if not full or n % 2:
                ut.append({"name": f"AI{n // 2 + 1}" if full else f"IW{n + 1}", "description": s(f"Analog kanal {n // 2 + 1}, inn", f"Analog channel {n // 2 + 1}, in") if full else s(f"Ord {n + 1} inn", f"Word {n + 1} in"), "function": "input", "address": n, "type": "s16"})
        for n in range(ao // 16):
            if not full or n % 2:
                ut.append({"name": f"AO{n // 2 + 1}" if full else f"QW{n + 1}", "description": s(f"Analog kanal {n // 2 + 1}, ut", f"Analog channel {n // 2 + 1}, out") if full else s(f"Ord {n + 1} ut", f"Word {n + 1} out"), "function": "holding", "address": ut_base + n, "type": "s16", "ut": True})
    if not digitale:
        ut += [{"name": f"DI{n + 1}", "description": s(f"Digital inngang {n + 1}", f"Digital input {n + 1}"), "function": "discrete", "address": n, "type": "bool"} for n in range(di)]
        ut += [{"name": f"DO{n + 1}", "description": s(f"Digital utgang {n + 1}", f"Digital output {n + 1}"), "function": "coil", "address": n + (ut_base if d["slag"] == "WAGO" else 0), "type": "bool", "ut": True} for n in range(do)]
    if d["slag"] == "BK":
        ut += [{"name": n, "description": del_(t), "function": "holding", "address": 0x100C, "type": "bool", "bit": b, "varsel": "active"} for b, n, t in _STATUS]
    elif d["slag"] == "EK":
        ut.append({"name": "Status.EBus", "description": s("Klemmebussen går", "The terminal bus is running"), "function": "holding", "address": 0x1040, "type": "bool", "hel": True, "varsel": "inactive"})
    if d["lev"] == "Beckhoff":
        ut.append({"name": "Status.WD", "description": s("Så lenge venter kobleren på PLS-en før den slipper utgangene", "How long the coupler waits for its controller before it lets go of the outputs"), "function": "holding", "address": 0x1120, "type": "u16", "scale": .001, "unit": "s"})
    return [nm.normalise_point(p) for p in ut]


def antall(d: Dict[str, Any]) -> int:
    """How many terminals stand on the rail, or nought where the list could not be read."""
    return len(_oppsett(d)[0])


def flyttet(gammel: Dict[str, Any], ny: Dict[str, Any]) -> Dict[str, Optional[str]]:
    """Somebody has been at the rail, and the channels have other addresses. Where each of them went, by the identity of the point, and None
    for one that is gone or that nobody can say where is. The terminals are the same as far as they are the same from either end."""
    a, b = punkter(gammel), punkter(ny)
    oid = lambda p: nm.point_record(p)["objid"]
    if not gammel.get("typer") or not ny.get("typer"):               # nothing is moved: it is only now that it is known what stands there
        sted = lambda p: (p["function"], p["address"] + (p["type"] == "kl16"), p["bit"])
        nye = {sted(p): oid(p) for p in b} if gammel["lengder"] == ny["lengder"] else {}
        return {oid(p): nye.get(sted(p)) for p in a}
    f, e = [[(k["type"], k.get("tall"), k.get("di"), k.get("do")) for k in rekke(d["typer"], d["slag"])] for d in (gammel, ny)]
    n = 0
    while n < min(len(f), len(e)) and f[n] == e[n]:
        n += 1
    m = 0
    while m < min(len(f), len(e)) - n and f[-1 - m] == e[-1 - m]:
        m += 1
    plass = {**{i + 1: i + 1 for i in range(n)}, **{len(f) - i: len(e) - i for i in range(m)}}
    hvor = lambda p, nr: (nr, p["klemme"][1], p["function"]) if p.get("klemme") else (p["function"], p["address"], p["bit"])
    nye = {hvor(p, p.get("klemme", [0])[0]): oid(p) for p in b}
    return {oid(p): nye.get(hvor(p, plass.get(p.get("klemme", [0])[0]))) for p in a}


# ------------------------------------------------------------------ kept, and handed out as a register map
class Innebygd:
    """The register maps that are not files: the lists of the makers (nabe_fabrikk), and the rail of each coupler that has been read. It
    answers what `nm.MapStore` asks of either of them."""

    def __init__(self, folder: Path, fabrikk: Any):
        self.fabrikk, self.fil, self.laas = fabrikk, Path(folder) / "modbus" / "koblere.json", threading.RLock()
        self._alle: Optional[Dict[str, Dict[str, Any]]] = None
        self._laget: Dict[Tuple[str, bool], Tuple[float, List[Dict[str, Any]]]] = {}
        self._skrevet: Dict[str, float] = {}

    # --- what has been read
    def alle(self) -> Dict[str, Dict[str, Any]]:
        with self.laas:
            if self._alle is None:
                try:
                    d = json.loads(self.fil.read_text(encoding="utf-8"))
                    self._alle = {k: v for k, v in d.items() if isinstance(v, dict) and len(v.get("lengder") or ()) == 4} if isinstance(d, dict) else {}
                except (OSError, ValueError):
                    self._alle = {}
            return self._alle

    @staticmethod
    def kart_for(adresse: str) -> str:
        return FORSTE + re.sub(r"[^A-Za-z0-9.-]+", "_", adresse).strip("_")

    def kobler(self, kart_id: Optional[str]) -> Optional[Dict[str, Any]]:
        return self.alle().get(kart_id) if kart_id and str(kart_id).startswith(FORSTE) else None

    def _lagre(self, kid: str) -> None:
        self._skrevet[kid] = time.time()
        self.fil.parent.mkdir(parents=True, exist_ok=True)
        nm.skriv_hel(self.fil, json.dumps(self.alle(), ensure_ascii=False))

    def husk(self, adresse: str, d: Dict[str, Any]) -> Tuple[str, Dict[str, Optional[str]]]:
        """Kept by the address of the coupler, so the names somebody has given its channels are of that coupler and no other. Returns whether it
        is "ny", "endret" or "" for the same as before, and where the points went when it was changed."""
        kid = self.kart_for(adresse)
        with self.laas:
            var = self.alle().get(kid)
            if var == d:
                return "", {}
            skinne = lambda x: [x.get(k) for k in ("navn", "lengder", "typer")]
            endret, til = var is not None and skinne(var) != skinne(d), {}
            if endret and not d.get("typer"):
                d["forrige"] = var if var.get("typer") else var.get("forrige")        # it will not say what is on it now: what was there is needed when it does
            elif endret:
                til = {**flyttet(var, d), **(flyttet(var["forrige"], d) if var.get("forrige") else {})}
            self.alle()[kid] = {**d, "adr": adresse}
            for k in ("sett", "hvem", "hvemT"):                 # on a rail that is changed the wires are not where they were
                if not endret and var and var.get(k):
                    self.alle()[kid][k] = var[k]
            self._laget.pop((kid, True), None), self._laget.pop((kid, False), None)
            self._lagre(kid)
        return "ny" if var is None else "endret" if endret else "", til

    def kort_besok(self, adresse: str) -> bool:
        """Is it one whose connection is to be closed as soon as it has answered? Asked by the address: it is a coupler whatever list somebody
        has given it."""
        return self.kart_for(adresse) in self.alle()

    def vurder(self, kart_id: str, lest: List[Dict[str, Any]], verdier: Dict[str, Any], grunn: Dict[str, str]) -> Dict[str, Dict[str, Any]]:
        """What there is to say of the channels that gave no number: {objid: {"r": why, "f": whether that is a fault, "sist": [the last number, when]}}.
        A channel that never had one is spare. One that had a number within the last month is a sensor that has come loose."""
        d = self.kobler(kart_id)
        if not d:
            return {}
        naa, ut, sett, nytt = time.time(), {}, d.setdefault("sett", {}), False
        for p in lest:
            if p["type"] != "kl16":
                continue
            oid = nm.point_record(p)["objid"]
            if oid not in verdier:
                continue
            k = "{}.{}".format(*p["klemme"])
            if grunn.get(oid):
                var = sett.get(k)
                mistet = bool(var) and naa - var[1] < 30 * DOGN
                ut[oid] = {"r": grunn[oid], "f": mistet or grunn[oid] == "register-access", **({"sist": var} if mistet else {})}
            elif verdier[oid] is not None and p.get("kl") in ("temp", "ma4"):
                nytt = nytt or k not in sett
                sett[k] = [verdier[oid], round(naa)]
        if sett and (nytt or naa - self._skrevet.get(kart_id, 0) > 3600):
            with self.laas:
                self._lagre(kart_id)
        return ut

    def hvem_er(self, adresse: str, hvem: Dict[str, Any]) -> bool:
        """Which sensor a channel is, as the page has found out by comparing it with what a controller reads at the same time:
        {"7.1": {"a": the controller, "o": its point, "n": what it is called, "b": what it is}}. None takes one back."""
        kid = self.kart_for(adresse)
        with self.laas:
            d = self.alle().get(kid)
            if d is None:
                return False
            ny = dict(d.get("hvem") or {})
            for k, v in list(hvem.items())[:600]:
                if not re.fullmatch(r"\d{1,3}\.\d{1,2}[io]?", str(k)):
                    continue
                if v is None:
                    ny.pop(k, None)
                elif isinstance(v, dict) and v.get("a") and v.get("o") and v.get("n"):
                    ny[k] = {f: str(v.get(f) or "")[:n] for f, n in (("a", 64), ("o", 48), ("n", 60), ("b", 90))}
            if ny == (d.get("hvem") or {}):
                return True
            d["hvem"], d["hvemT"] = ny, time.time()
            self._lagre(kid)
        return True

    # --- what a map store wants to know
    def produkt(self, kart_id: Optional[str]) -> Optional[Dict[str, Any]]:
        d = self.kobler(kart_id)
        return {"lev": d["lev"], "navn": d["navn"], "kobler": True, "maks": 0, "kilde": f"{d['navn']} {d.get('fw', '')}".strip()} if d else self.fabrikk.produkt(kart_id)

    def navn(self, kart_id: str, en: bool = False) -> str:
        d = self.kobler(kart_id)
        return f"{d['lev']} {d['navn']}" if d else self.fabrikk.navn(kart_id, en)

    def punkter(self, kart_id: str, en: bool = False) -> Optional[List[Dict[str, Any]]]:
        d = self.kobler(kart_id)
        if not d:
            return self.fabrikk.punkter(kart_id, en)
        nk = (kart_id, bool(en))
        if self._laget.get(nk, (0, []))[0] != d.get("lest"):
            self._laget[nk] = (d.get("lest"), punkter(d, en))
        ut, hvem = [dict(p) for p in self._laget[nk][1]], d.get("hvem") or {}
        for p in ut if hvem else ():
            # a contact is told apart by which way it goes: a terminal can have both an input and an output with the same number
            h = p.get("klemme") and hvem.get("{}.{}".format(*p["klemme"]) + ("" if p["type"] != "bool" else "o" if p.get("ut") else "i"))
            if h:
                p["til"], p["description"] = h, f'{h["n"]}{" " + h["b"] if h["b"] else ""}, {p["description"].split(", ", 1)[-1]}'
        return ut

    def liste(self, en: bool = False) -> List[Dict[str, Any]]:
        """The lists of the makers, to choose among, and the couplers, which are nothing to choose for any other than the one they are."""
        return self.fabrikk.liste(en) + [{"id": k, "name": self.navn(k, en), "points": len(self.punkter(k, en) or []), "fabrikk": True, "kobler": True, "adr": d.get("adr", ""), "lev": d["lev"], "hvem": d.get("hvem") or {}}
                                         for k, d in list(self.alle().items())]

    def utgave(self, kart_id: str) -> Any:
        """Changes when the points of a map do. The lists of the makers never do while the program runs."""
        d = self.kobler(kart_id)
        return (d.get("lest"), d.get("hvemT")) if d else 0

    def rett(self, adresse: str, kart_id: str, lest: List[Dict[str, Any]], verdier: Dict[str, Any]) -> None:
        if not self.kobler(kart_id):
            self.fabrikk.rett(adresse, kart_id, lest, verdier)
