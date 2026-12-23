"""NABE - M-Bus (EN 13757): the bus of the energy meters.

Heat, cooling, water and electricity meters in a building hang on two wires, and a level converter with a network port puts
those wires on the LAN. What goes over the network is the bus itself, byte for byte, so this speaks M-Bus through a plain TCP
socket: it wakes a meter, asks for its data, and reads the telegram that comes back.

There is one master on the bus. When an SD system reads through the same converter at the same time the answers get mixed, so
nothing here is asked on its own: a meter is read when somebody looks at it.

Read only, and by construction. The only frames that can be made here are the three that ask: SND_NKE (reset the link),
REQ_UD2 (give me your data) and the selection of a meter by its serial number. There is no frame that writes to a meter.

The telegram tells what each number is, so a meter needs no register map: `les_telegram` gives name, value and unit."""
from __future__ import annotations

import asyncio
import re
import time
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

PORTER = (10001, 4001, 2001)            # the usual ports of converters that pass the bytes through
MEDIUM = {0x00: ("Annet", "Other"), 0x01: ("Olje", "Oil"), 0x02: ("Elmåler", "Electricity meter"), 0x03: ("Gassmåler", "Gas meter"), 0x04: ("Varmemåler", "Heat meter"), 0x05: ("Dampmåler", "Steam meter"),
          0x06: ("Varmtvannsmåler", "Warm water meter"), 0x07: ("Vannmåler", "Water meter"), 0x08: ("Fordelingsmåler", "Heat cost allocator"), 0x09: ("Trykkluft", "Compressed air"),
          0x0A: ("Kjølemåler", "Cooling meter"), 0x0B: ("Kjølemåler", "Cooling meter"), 0x0C: ("Varmemåler", "Heat meter"), 0x0D: ("Varme- og kjølemåler", "Heat and cooling meter"), 0x0E: ("Bus/system", "Bus/system"),
          0x15: ("Varmtvannsmåler", "Hot water meter"), 0x16: ("Kaldtvannsmåler", "Cold water meter"), 0x17: ("Vannmåler", "Water meter"), 0x18: ("Trykkmåler", "Pressure meter"), 0x19: ("Inngangsmodul", "Input module"),
          0x1A: ("Røykvarsler", "Smoke detector"), 0x1B: ("Romføler", "Room sensor"), 0x1C: ("Gassvarsler", "Gas detector"), 0x20: ("Bryter", "Breaker"), 0x21: ("Ventil", "Valve"), 0x25: ("Kundeenhet", "Customer unit")}
# The three letters a maker has in the telegram, for those that are met here.
PRODUSENT = {"KAM": "Kamstrup", "SON": "Sontex", "LUG": "Landis+Gyr", "LSE": "Landis+Staefa", "ELS": "Elster", "DME": "Diehl Metering", "HYD": "Hydrometer", "ITW": "Itron", "ACW": "Itron", "ZRI": "Zenner", "ZRM": "Zenner",
             "SEN": "Sensus", "EFE": "Engelmann", "QDS": "Qundis", "TCH": "Techem", "ABB": "ABB", "GAV": "Carlo Gavazzi", "SBC": "Saia", "SCH": "Schneider Electric", "SIE": "Siemens", "EMH": "EMH", "REL": "Relay", "AMT": "Aquametro",
             "ELV": "Elvaco", "DZG": "DZG", "BMT": "BMETERS", "MAD": "Maddalena", "APA": "Apator", "ISK": "Iskraemeco", "JAN": "Janitza", "WEI": "Weidmüller", "BER": "Berg", "FIN": "Finder", "PAD": "Relay", "NZR": "NZR", "DWZ": "Lorenz", "AXI": "Axioma", "UNK": ""}
STILLE = 0.27                           # seconds before no answer is silence: 330 bit times and 50 ms at 2400 baud, and some to spare


class MBusFeil(Exception):
    """No answer, or an answer that is not a telegram."""


# ------------------------------------------------------------ frames: only the ones that ask
def _kort(c: int, adr: int) -> bytes:
    return bytes([0x10, c, adr, (c + adr) & 0xFF, 0x16])


def snd_nke(adr: int) -> bytes:
    return _kort(0x40, adr)


def req_ud2(adr: int, fcb: bool = False) -> bytes:
    return _kort(0x7B if fcb else 0x5B, adr)


def velg(nummer: str, man: int = 0xFFFF, ver: int = 0xFF, med: int = 0xFF) -> bytes:
    """Select the meter with this serial number (F stands for any digit), so that it answers on address 253."""
    n = nummer.upper().rjust(8, "0")
    inn = bytes([0x53, 0xFD, 0x52]) + bytes(int(n[i:i + 2], 16) for i in (6, 4, 2, 0)) + man.to_bytes(2, "little") + bytes([ver, med])
    return bytes([0x68, len(inn), len(inn), 0x68]) + inn + bytes([sum(inn) & 0xFF, 0x16])


# ------------------------------------------------------------ the telegram
_T10 = {}


def _bcd(b: bytes) -> Optional[int]:
    s = "".join(f"{x:02X}" for x in reversed(b))
    neg = s[:1] == "F"
    if neg:
        s = s[1:]
    return (-1 if neg else 1) * int(s) if s.isdigit() else None


def _dato(b: bytes) -> Optional[str]:
    try:
        if len(b) == 2:
            d, m, a = b[0] & 0x1F, b[1] & 0x0F, ((b[0] & 0xE0) >> 5) | ((b[1] & 0xF0) >> 1)
            return f"{2000 + a if a < 80 else 1900 + a:04d}-{m:02d}-{d:02d}" if 1 <= d <= 31 and 1 <= m <= 12 else None
        if len(b) == 4 and not b[0] & 0x80:
            d, m, a = b[2] & 0x1F, b[3] & 0x0F, ((b[2] & 0xE0) >> 5) | ((b[3] & 0xF0) >> 1)
            return f"{2000 + a if a < 80 else 1900 + a:04d}-{m:02d}-{d:02d} {b[1] & 0x1F:02d}:{b[0] & 0x3F:02d}" if 1 <= d <= 31 and 1 <= m <= 12 else None
    except IndexError:
        pass
    return None


# (first code, how many, name no, name en, unit, exponent of the first, kind)
_VIF = [(0x00, 8, "Energi", "Energy", "Wh", -3, "energi"), (0x08, 8, "Energi", "Energy", "J", 0, "energi"), (0x10, 8, "Volum", "Volume", "m³", -6, "volum"), (0x18, 8, "Masse", "Mass", "kg", -3, "masse"),
        (0x28, 8, "Effekt", "Power", "W", -3, "effekt"), (0x30, 8, "Effekt", "Power", "J/h", 0, "effekt"), (0x38, 8, "Vannmengde", "Flow", "m³/h", -6, "mengde"), (0x40, 8, "Vannmengde", "Flow", "m³/min", -7, "mengde"),
        (0x48, 8, "Vannmengde", "Flow", "m³/s", -9, "mengde"), (0x50, 8, "Massestrøm", "Mass flow", "kg/h", -3, "masse"), (0x58, 4, "Turtemperatur", "Flow temperature", "°C", -3, "tur"), (0x5C, 4, "Returtemperatur", "Return temperature", "°C", -3, "retur"),
        (0x60, 4, "Temperaturdifferanse", "Temperature difference", "K", -3, "dt"), (0x64, 4, "Temperatur", "Temperature", "°C", -3, "temp"), (0x68, 4, "Trykk", "Pressure", "bar", -3, "trykk")]
_VIF_FB = [(0x00, 2, "Energi", "Energy", "MWh", -1, "energi"), (0x02, 2, "Reaktiv energi", "Reactive energy", "kVArh", 0, "reaktiv"), (0x08, 2, "Energi", "Energy", "GJ", -1, "energi"), (0x0C, 4, "Energi", "Energy", "MCal", -1, "energi"),
           (0x10, 2, "Volum", "Volume", "m³", 2, "volum"), (0x14, 4, "Reaktiv effekt", "Reactive power", "kVAr", -3, "reaktiv"), (0x18, 2, "Masse", "Mass", "t", 2, "masse"), (0x1A, 2, "Luftfuktighet", "Humidity", "%RH", -1, "fukt"),
           (0x28, 2, "Effekt", "Power", "MW", -1, "effekt"), (0x2C, 4, "Frekvens", "Frequency", "Hz", -3, "frekvens"), (0x30, 2, "Effekt", "Power", "GJ/h", -1, "effekt")]
_VIF_FD = [(0x40, 16, "Spenning", "Voltage", "V", -9, "spenning"), (0x50, 16, "Strøm", "Current", "A", -12, "strom")]
_TID = {0: ("s", 1), 1: ("min", 60), 2: ("h", 3600), 3: ("d", 86400)}
BACNET = {"Wh": "watt-hours", "kWh": "kilowatt-hours", "MWh": "megawatt-hours", "J": "joules", "MJ": "megajoules", "GJ": "gigajoules", "m³": "cubic-meters", "W": "watts", "kW": "kilowatts", "m³/h": "cubic-meters-per-hour", "°C": "degrees-celsius", "K": "degrees-kelvin",
          "bar": "bars", "V": "volts", "A": "amperes", "Hz": "hertz", "h": "hours", "d": "days", "s": "seconds", "min": "minutes", "%RH": "percent-relative-humidity", "kg": "kilograms", "kg/h": "kilograms-per-hour", "kVAr": "kilovolt-amperes-reactive"}


def _enhet(vif: int, ekst: List[int], tekst: str) -> Dict[str, Any]:
    """What a record is about: name, unit and the power of ten its number is to be multiplied with."""
    v = vif & 0x7F
    rest = list(ekst)
    ut: Dict[str, Any] = {"no": "", "en": "", "u": "", "e": 0, "slag": "", "dato": False}
    if vif == 0xFB or vif == 0xFD:
        kode = (rest.pop(0) if rest else 0) & 0x7F
        for a, n, no, en, u, e, slag in (_VIF_FB if vif == 0xFB else _VIF_FD):
            if a <= kode < a + n:
                ut.update(no=no, en=en, u=u, e=e + kode - a, slag=slag)
                break
        else:
            navn = {0x08: ("Avlesning nr.", "Access number"), 0x0B: ("Parametersett", "Parameter set"), 0x0C: ("Modell", "Model"), 0x0D: ("Maskinvare", "Hardware version"), 0x0E: ("Fastvare", "Firmware version"), 0x0F: ("Programvare", "Software version"),
                    0x10: ("Kundested", "Customer location"), 0x11: ("Kunde", "Customer"), 0x17: ("Feilkoder", "Error flags"), 0x1A: ("Digital utgang", "Digital output"), 0x1B: ("Digital inngang", "Digital input"), 0x3A: ("Uten enhet", "Dimensionless"),
                    0x60: ("Nullstilt", "Reset"), 0x61: ("Pulser", "Cumulation counter")}.get(kode) if vif == 0xFD else None
            ut.update(no=navn[0] if navn else f"VIF {vif:02X} {kode:02X}", en=navn[1] if navn else f"VIF {vif:02X} {kode:02X}", slag="feil" if navn and kode == 0x17 else "info")
    elif v == 0x7C:
        ut.update(no=tekst or "Verdi", en=tekst or "Value", u=tekst, slag="fukt" if tekst.replace(" ", "") == "%RH" else "")
        if ut["slag"] == "fukt":
            ut.update(no="Luftfuktighet", en="Humidity", u="%RH")
    elif v in (0x6C, 0x6D):
        ut.update(no="Tidspunkt" if v == 0x6D else "Dato", en="Time" if v == 0x6D else "Date", dato=True, slag="tid")
    elif 0x20 <= v <= 0x27:
        ut.update(no="Driftstid" if v >= 0x24 else "Tid på nett", en="Operating time" if v >= 0x24 else "On time", u=_TID[v & 3][0], slag="drift")
    elif 0x70 <= v <= 0x77:
        ut.update(no="Midlingstid" if v < 0x74 else "Alder på verdi", en="Averaging duration" if v < 0x74 else "Actuality", u=_TID[v & 3][0], slag="info")
    elif v in (0x78, 0x79, 0x7A, 0x6E):
        n = {0x78: ("Serienummer", "Fabrication number"), 0x79: ("Identifikasjon", "Identification"), 0x7A: ("Bussadresse", "Bus address"), 0x6E: ("Varmeenheter", "Units for H.C.A.")}[v]
        ut.update(no=n[0], en=n[1], slag="info")
    elif v == 0x7F:
        ut.update(no="Leverandørens egen", en="Manufacturer specific", slag="egen")
    else:
        for a, n, no, en, u, e, slag in _VIF:
            if a <= v < a + n:
                ut.update(no=no, en=en, u=u, e=e + v - a, slag=slag)
                break
        else:
            ut.update(no=f"VIF {v:02X}", en=f"VIF {v:02X}", slag="info")
    for x in rest:
        k = x & 0x7F
        if 0x70 <= k <= 0x77:                       # a correction of the number by a power of ten
            ut["e"] += k - 0x76
        elif k == 0x7D:
            ut["e"] += 3
        elif k == 0x3C:
            ut["bakover"] = True
        elif k == 0x3B:
            ut["framover"] = True
    return ut


# The unit a person reads: Wh by the thousand, and power and heat the same way.
def _pen(verdi: float, u: str) -> Tuple[float, str]:
    if u == "Wh":
        return (verdi / 1000, "kWh")
    if u == "J":
        return (verdi / 1e9, "GJ")
    if u == "W":
        return (verdi / 1000, "kW")
    if u == "J/h":
        return (verdi / 3.6e6, "kW")
    if u == "MW":
        return (verdi * 1000, "kW")
    if u == "GJ/h":
        return (verdi / 0.0036, "kW")
    if u == "MCal":
        return (verdi * 1.163, "kWh")
    if u == "m³/min":
        return (verdi * 60, "m³/h")
    if u == "m³/s":
        return (verdi * 3600, "m³/h")
    return (verdi, u)


def _tall(felt: int, b: bytes, u: Dict[str, Any]) -> Any:
    import struct
    if u["dato"]:
        return _dato(b)
    if felt == 5:
        v: Any = struct.unpack("<f", b)[0]
        if v != v or abs(v) == float("inf"):
            return None
    elif felt in (9, 10, 11, 12, 14):
        v = _bcd(b)
    else:
        v = int.from_bytes(b, "little", signed=True) if b else None
    if v is None:
        return None
    return v


_LENGDE = {0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 4, 6: 6, 7: 8, 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 14: 6}


def les_poster(d: bytes) -> Tuple[List[Dict[str, Any]], bool]:
    """The data records of a telegram, and whether the meter has more to give in the next one."""
    ut: List[Dict[str, Any]] = []
    i, mer = 0, False
    while i < len(d):
        dif = d[i]
        i += 1
        if dif == 0x2F:
            continue
        if dif in (0x0F, 0x1F):
            mer = dif == 0x1F
            break
        lager, tariff, under, k, x = (dif >> 6) & 1, 0, 0, 0, dif
        while x & 0x80 and i < len(d):
            x = d[i]
            i += 1
            lager |= (x & 0x0F) << (1 + 4 * k)
            tariff |= ((x >> 4) & 3) << (2 * k)
            under |= ((x >> 6) & 1) << k
            k += 1
        if i >= len(d):
            break
        vif = d[i]
        i += 1
        tekst = ""
        if vif & 0x7F == 0x7C and i < len(d):
            n = d[i]
            tekst = bytes(reversed(d[i + 1:i + 1 + n])).decode("latin-1").strip()
            i += 1 + n
        ekst, x = [], vif
        if vif & 0x7F == 0x7C and not vif & 0x80:
            x = 0
        while x & 0x80 and i < len(d):
            x = d[i]
            i += 1
            ekst.append(x)
        felt = dif & 0x0F
        if felt == 0x0D:
            if i >= len(d):
                break
            n = d[i]
            i += 1
            if n > 0xBF:
                n = n - 0xC0 if n < 0xE0 else 0
            b = d[i:i + n]
            i += n
        else:
            n = _LENGDE.get(felt, 0)
            b = d[i:i + n]
            i += n
        if len(b) < n:
            break
        u = _enhet(vif, ekst, tekst)
        verdi: Any = bytes(reversed(b)).decode("latin-1", "replace").strip("\x00 ") if felt == 0x0D else _tall(felt, b, u)
        enh = u["u"]
        if isinstance(verdi, (int, float)) and not isinstance(verdi, bool) and u["slag"] not in ("info", "feil", "egen"):
            verdi = verdi * 10.0 ** u["e"] if u["e"] else float(verdi)
            verdi, enh = _pen(verdi, enh)
            verdi = round(verdi, 6)
        ut.append({"no": u["no"], "en": u["en"], "slag": u["slag"], "verdi": verdi, "enhet": enh, "lager": lager, "tariff": tariff, "under": under, "art": ("", "maks", "min", "feil")[(dif >> 4) & 3], "bakover": u.get("bakover", False)})
    return ut, mer


def les_telegram(t: bytes) -> Dict[str, Any]:
    """A whole answer: who the meter is and everything it says."""
    if len(t) < 9 or t[0] != 0x68 or t[3] != 0x68 or t[1] != t[2] or len(t) < t[1] + 6 or t[t[1] + 5] != 0x16:
        raise MBusFeil("not a telegram")
    inn = t[4:4 + t[1]]
    if sum(inn) & 0xFF != t[4 + t[1]]:
        raise MBusFeil("checksum")
    ci = inn[2]
    ut: Dict[str, Any] = {"adresse": inn[1], "ci": ci, "poster": [], "mer": False}
    if ci in (0x72, 0x76) and len(inn) >= 15:
        h = inn[3:15]
        man = h[4] | h[5] << 8
        kode = "".join(chr(((man >> s) & 0x1F) + 64) for s in (10, 5, 0))
        ut.update(nummer="".join(f"{x:02X}" for x in reversed(h[:4])), kode=kode, produsent=PRODUSENT.get(kode, kode), versjon=h[6], medium=h[7], status=h[9])
        ut["poster"], ut["mer"] = les_poster(inn[15:])
    elif ci in (0x73, 0x77) and len(inn) >= 19:                 # the old fixed form: two counters
        h = inn[3:19]
        ut.update(nummer="".join(f"{x:02X}" for x in reversed(h[:4])), kode="", produsent="", versjon=0, medium=((h[6] & 0xC0) >> 6) | ((h[7] & 0xC0) >> 4), status=h[5])
        for nr, b in enumerate((h[8:12], h[12:16])):
            v = _bcd(b) if not h[5] & 1 else int.from_bytes(b, "little")
            ut["poster"].append({"no": f"Teller {nr + 1}", "en": f"Counter {nr + 1}", "slag": "info", "verdi": v, "enhet": "", "lager": 0, "tariff": 0, "under": 0, "art": "", "bakover": False})
    else:
        raise MBusFeil(f"CI {ci:02X}")
    return ut


STATUS = ((0x04, "Lavt batteri", "Low battery"), (0x08, "Varig feil", "Permanent error"), (0x10, "Midlertidig feil", "Temporary error"))


# ------------------------------------------------------------ the line
class MBusKlient:
    """One converter. The bus takes one question at a time, so everything goes through one lock."""

    def __init__(self, vert: str, port: int = 10001, tid: float = 1.2):
        self.vert, self.port, self.tid = vert, int(port), float(tid)
        self._r: Optional[asyncio.StreamReader] = None
        self._w: Optional[asyncio.StreamWriter] = None
        self.las = asyncio.Lock()
        self.fcb: Dict[int, bool] = {}
        self.sist = 0.0
        self.stille = max(STILLE, min(self.tid, 1.0) * .5)      # and what the network takes, once it is known

    async def koble(self) -> None:
        if self._w is not None and not self._w.is_closing():
            return
        try:
            t0 = time.monotonic()
            self._r, self._w = await asyncio.wait_for(asyncio.open_connection(self.vert, self.port), 2.5)
            self.stille = max(self.stille, STILLE + 2.5 * (time.monotonic() - t0))
        except (OSError, asyncio.TimeoutError) as e:
            raise MBusFeil(f"connect {self.vert}:{self.port}: {e}") from e

    async def lukk(self) -> None:
        w, self._w, self._r = self._w, None, None
        if w is not None:
            w.close()
            try:
                await asyncio.wait_for(w.wait_closed(), 1.0)
            except Exception:
                pass

    async def _tom(self) -> None:
        """What is left of an answer nobody waited for is thrown away before the next question."""
        while self._r is not None:
            try:
                if not await asyncio.wait_for(self._r.read(512), 0.002):
                    break
            except asyncio.TimeoutError:
                break

    async def _byte(self, tid: float) -> int:
        assert self._r is not None
        try:
            b = await asyncio.wait_for(self._r.readexactly(1), max(0.005, tid))
        except asyncio.TimeoutError:
            raise MBusFeil("no answer") from None
        except (asyncio.IncompleteReadError, OSError) as e:
            await self.lukk()
            raise MBusFeil("closed") from e
        return b[0]

    async def _send(self, ramme: bytes) -> None:
        await self.koble()
        await self._tom()
        assert self._w is not None
        try:
            self._w.write(ramme)
            await self._w.drain()
        except OSError as e:
            await self.lukk()
            raise MBusFeil("closed") from e
        self.sist = time.monotonic()

    async def kvittering(self, ramme: bytes, tid: Optional[float] = None) -> Optional[bool]:
        """Send, and wait for the one sign that says yes. True for a clean one, False for noise (two that answer at once), None for silence."""
        await self._send(ramme)
        try:
            b = await self._byte(tid or self.tid)
        except MBusFeil as e:
            if str(e) == "closed":
                raise
            return None
        if b != 0xE5:
            await asyncio.sleep(0.12)
            await self._tom()
            return False
        # One more right behind it is a second meter on the same address.
        try:
            await self._byte(0.03)
        except MBusFeil:
            return True
        await self._tom()
        return False

    async def telegram(self, adr: int, fcb: bool = False) -> bytes:
        await self._send(req_ud2(adr, fcb))
        slutt = time.monotonic() + self.tid + 0.6
        while True:
            b = await self._byte(slutt - time.monotonic())
            if b == 0x68:
                break
            if b == 0xE5:
                raise MBusFeil("no data")
            if time.monotonic() > slutt:
                raise MBusFeil("no answer")
        hode = bytes([0x68, await self._byte(0.6), await self._byte(0.6), await self._byte(0.6)])
        if hode[1] != hode[2] or hode[3] != 0x68:
            raise MBusFeil("not a telegram")
        assert self._r is not None
        try:
            # At 300 baud a full telegram takes nine seconds; at the usual 2400 a little over one.
            rest = await asyncio.wait_for(self._r.readexactly(hode[1] + 2), 10.0)
        except (asyncio.TimeoutError, asyncio.IncompleteReadError, OSError) as e:
            raise MBusFeil("cut short") from e
        return hode + rest

    async def les(self, adr: str) -> Dict[str, Any]:
        """Everything one meter has to say. `adr` is 1 to 250, or eight digits for its serial number."""
        async with self.las:
            tall = 253 if len(adr) == 8 else int(adr)
            if len(adr) == 8:
                if not await self.kvittering(velg(adr)):
                    raise MBusFeil("no answer")
            else:
                await self.kvittering(snd_nke(tall))
            forste: Optional[Dict[str, Any]] = None
            fcb = True
            for _ in range(8):
                for forsok in range(2):
                    try:
                        t = les_telegram(await self.telegram(tall, fcb))
                        break
                    except MBusFeil:
                        if forsok:
                            if forste:
                                return forste
                            raise
                if forste is None:
                    forste = t
                else:
                    forste["poster"].extend(t["poster"])
                if not t["mer"]:
                    break
                fcb = not fcb
            assert forste is not None
            forste["mer"] = False
            return forste

    # -------------------------------------------------------- who is there
    async def noen(self) -> bool:
        """Is there a meter on the wires at all? Address 254 is everybody: any sign of life is a yes."""
        async with self.las:
            for _ in range(2):
                if await self.kvittering(snd_nke(254), self.stille + 0.2) is not None:
                    return True
        return False

    async def skann(self, adresser: Sequence[int] = range(1, 251), funnet: Optional[Callable[[Dict[str, Any]], None]] = None, framdrift: Optional[Callable[[str, int, int], None]] = None, sekundaer: bool = True) -> List[Dict[str, Any]]:
        """Ask every primary address, and then look for the ones that have none (0) or share one, by their serial numbers."""
        ut: List[Dict[str, Any]] = []
        delte = 0

        async def ta(adr: str, t: Optional[Dict[str, Any]] = None) -> None:
            t0 = time.monotonic()
            if t is None or t["mer"]:
                try:
                    t = await self.les(adr)
                except MBusFeil:
                    return
                t["svartid"] = round((time.monotonic() - t0) * 1000)
            if any(x.get("nummer") == t.get("nummer") and x.get("kode") == t.get("kode") for x in ut):
                return
            t["adr"] = adr
            ut.append(t)
            if funnet:
                funnet(t)
        liste = list(adresser)
        for n, a in enumerate(liste):
            if framdrift:
                framdrift("adresse", a, len(liste))
            async with self.las:
                k = await self.kvittering(snd_nke(a), self.stille)
            if k:
                await ta(str(a))
            elif k is False:
                delte += 1                                # two on the same address: only the serial number tells them apart
        if sekundaer:
            async with self.las:
                null = await self.kvittering(snd_nke(0), self.stille)
            if delte or null is not None:
                await self._let("", ta, framdrift)
        return ut

    async def _let(self, start: str, ta, framdrift) -> None:
        """The serial numbers, digit by digit: a digit nobody has is silence, one that a single meter has is a clean yes."""
        for s in "0123456789":
            if framdrift:
                framdrift("nummer", int(start + s), len(start) + 1)
            async with self.las:
                k = await self.kvittering(velg((start + s).ljust(8, "F")), self.stille)
                t: Optional[Dict[str, Any]] = None
                if k:
                    t0 = time.monotonic()
                    try:
                        t = les_telegram(await self.telegram(253))
                        t["svartid"] = round((time.monotonic() - t0) * 1000)
                    except MBusFeil:
                        t = None
            if k and t is not None:
                await ta(t["nummer"], t)
            elif k is not None and len(start) < 7:
                await self._let(start + s, ta, framdrift)


# ------------------------------------------------------------ as NABE's devices and points
def adresse(vert: str, port: int, adr: str) -> str:
    return f"mu:{vert}:{port}/{adr}"


def tolk_adresse(a: str) -> Optional[Dict[str, Any]]:
    m = re.fullmatch(r"mu:([^:/]+):(\d+)/(\d{1,3}|\d{8})", str(a))
    return {"vert": m.group(1), "port": int(m.group(2)), "adr": m.group(3), "key": f"mu:{m.group(1)}:{m.group(2)}"} if m else None


def enhet(vert: str, port: int, t: Dict[str, Any], sprak: int = 0) -> Dict[str, Any]:
    slag = MEDIUM.get(t.get("medium"), ("Måler", "Meter"))[sprak]
    return {"address": adresse(vert, port, t["adr"]), "ip": vert, "port": port, "unit": t["adr"], "device_instance": int(t["adr"]), "protocol": "mbus", "object_name": f"{slag} {t.get('nummer', '')}".strip(), "vendor_name": t.get("produsent") or "",
            "model_name": slag, "serial": False, "serienummer": t.get("nummer", ""), "firmware": str(t.get("versjon") or ""), "rtt_ms": t.get("svartid"), "medium": t.get("medium"), "detected_via": "mbus"}


_REKKE = {"energi": 0, "volum": 1, "effekt": 2, "mengde": 3, "tur": 4, "retur": 5, "dt": 6, "temp": 7, "fukt": 7, "trykk": 8, "spenning": 9, "strom": 10, "frekvens": 11, "reaktiv": 12, "drift": 13, "tid": 14, "masse": 15, "feil": 16, "info": 17, "": 18, "egen": 19}


def punkter(t: Dict[str, Any], sprak: int = 0) -> List[Dict[str, Any]]:
    """The records as points. What the meter shows now first, and what it has stored of earlier months after."""
    ut = []
    # A water meter has one temperature, that of the water. The code it uses for it is the one for a flow pipe.
    vann = t.get("medium") in (0x06, 0x07, 0x15, 0x16, 0x17) and not any(p["slag"] == "retur" for p in t.get("poster") or [])
    for n, p in enumerate(t.get("poster") or []):
        if p["slag"] == "egen" or p["verdi"] is None:
            continue
        navn = p["en" if sprak else "no"]
        if vann and p["slag"] == "tur":
            navn = ("Vanntemperatur", "Water temperature")[sprak]
        # The number behind the name tells tariff, subunit and stored value apart, as the meter's own documentation does.
        tillegg = [x for x in ((("maks", "max"), ("min", "min"), ("ved feil", "at error"))[("maks", "min", "feil").index(p["art"])][sprak] if p["art"] else "",
                               f"{('tariff', 'tariff')[sprak]} {p['tariff']}" if p["tariff"] else "", f"{('del', 'subunit')[sprak]} {p['under']}" if p["under"] else "", f"{('lagret', 'stored')[sprak]} {p['lager']}" if p["lager"] else "", ("tilbake", "backward")[sprak] if p["bakover"] else "") if x]
        numerisk = isinstance(p["verdi"], (int, float))
        ut.append({"objid": f"analog-value,{n + 1}", "type": "analog-value", "instance": n + 1, "name": ", ".join([navn] + tillegg), "value": p["verdi"], "description": MEDIUM.get(t.get("medium"), ("Måler", "Meter"))[sprak] + (f" {t.get('nummer')}" if t.get("nummer") else ""),
                   "units": (BACNET.get(p["enhet"], p["enhet"]) or "no-units") if numerisk else None, "unit_symbol": p["enhet"] if numerisk else "", "status": [], "status_lest": True, "writable": False, "numeric": numerisk,
                   "mbus": {"slag": p["slag"], "lager": p["lager"], "tariff": p["tariff"], "art": p["art"]}, "_r": (p["lager"] > 0, p["art"] != "", _REKKE.get(p["slag"], 18), p["tariff"], n)})
    ut.sort(key=lambda x: x.pop("_r"))
    s = t.get("status") or 0
    for bit, no, en in STATUS:
        ut.append({"objid": f"binary-value,{900 + bit}", "type": "binary-value", "instance": 900 + bit, "name": (no, en)[sprak], "value": "active" if s & bit else "inactive", "description": ("Statusfeltet i telegrammet", "The status field of the telegram")[sprak], "units": None, "unit_symbol": "",
                   "status": ["in-alarm"] if s & bit else [], "status_lest": True, "writable": False, "numeric": False, "mbus": {"slag": "status"}})
    return ut
