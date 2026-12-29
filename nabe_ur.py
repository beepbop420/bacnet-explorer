"""
Unntak, kalendere og gyldighetsperiode for BACnet-ur.

Det vanlige ukeprogrammet er bare halve sannheten: en juleuke i exception-schedule
eller en helligdagskalender går foran, og et ur utenfor sin effective-period
gjør ingenting. Her leses, skrives og regnes dette ut.

På JSON-siden er en dato en streng "ÅÅÅÅ-MM-DD" der hver del kan være "*" (alle),
og dessuten måned "odd"/"even" og dag "last"/"odd"/"even". Et unntak er

    {"type": "dato", "dato": "2026-12-24"}
    {"type": "periode", "fra": "2026-12-22", "til": "2027-01-02"}
    {"type": "monster", "maaned": "*", "uke": "last", "ukedag": 5}
    {"type": "kalender", "kalender": "calendar,1"}

med "prioritet" 1-16 og "tider": [{"time": "08:00", "value": ...}].
"""
import asyncio
import datetime
from typing import Any, Dict, List, Optional, Sequence

from bacnet_core import COMM_ERRORS, decode_weekly_schedule, klokkeslett, serialize, skrivefeil, verdimerke

UKE_SPESIAL = {6: "last", 7: "last-1", 8: "last-2", 9: "last-3"}


# ------------------------------------------------------------------ datoer
def dato_ut(d: Any) -> str:
    """BACnet Date (aar-1900, maaned, dag, ukedag) til strengen."""
    try:
        aar, mnd, dag = int(d[0]), int(d[1]), int(d[2])
    except (TypeError, ValueError, IndexError):
        return "*-*-*"
    a = "*" if aar == 255 else str(aar + 1900 if aar < 255 else aar)
    m = {255: "*", 13: "odd", 14: "even"}.get(mnd, f"{mnd:02d}")
    g = {255: "*", 32: "last", 33: "odd", 34: "even"}.get(dag, f"{dag:02d}")
    return f"{a}-{m}-{g}"


def dato_inn(s: str) -> tuple:
    deler = str(s or "").strip().split("-")
    if len(deler) != 3:
        raise ValueError(f"Datoen {s!r} må være ÅÅÅÅ-MM-DD")
    a, m, g = deler
    aar = 255 if a == "*" else int(a) - 1900
    mnd = {"*": 255, "odd": 13, "even": 14}.get(m)
    mnd = int(m) if mnd is None else mnd
    dag = {"*": 255, "last": 32, "odd": 33, "even": 34}.get(g)
    dag = int(g) if dag is None else dag
    if aar != 255 and not 0 <= aar <= 254:
        raise ValueError(f"Året i {s!r} er utenfor det BACnet kan lagre")
    if mnd != 255 and not 1 <= mnd <= 14:
        raise ValueError(f"Måneden i {s!r} finnes ikke")
    if dag != 255 and not 1 <= dag <= 34:
        raise ValueError(f"Dagen i {s!r} finnes ikke")
    ukedag = 255
    if aar != 255 and 1 <= mnd <= 12 and 1 <= dag <= 31:
        ukedag = datetime.date(aar + 1900, mnd, dag).isoweekday()     # kaster for 30. februar
    return (aar, mnd, dag, ukedag)


def _siste_dag(d: datetime.date) -> int:
    return ((d.replace(day=28) + datetime.timedelta(days=4)).replace(day=1) - datetime.timedelta(days=1)).day


def dato_treffer(s: str, d: datetime.date) -> bool:
    try:
        a, m, g = s.split("-")
    except ValueError:
        return False
    if a != "*" and int(a) != d.year:
        return False
    if m == "odd":
        if d.month % 2 != 1:
            return False
    elif m == "even":
        if d.month % 2 != 0:
            return False
    elif m != "*" and int(m) != d.month:
        return False
    if g == "last":
        return d.day == _siste_dag(d)
    if g == "odd":
        return d.day % 2 == 1
    if g == "even":
        return d.day % 2 == 0
    return g == "*" or int(g) == d.day


def _grense(s: str, d: datetime.date, nedre: bool) -> bool:
    """Er d på riktig side av grensen s? En grense med joker i året sperrer ikke."""
    try:
        a, m, g = (int(x) for x in s.split("-"))
        grense = datetime.date(a, m, g)
    except ValueError:
        return True
    return d >= grense if nedre else d <= grense


def monster_treffer(e: Dict[str, Any], d: datetime.date) -> bool:
    m = str(e.get("maaned", "*"))
    if m == "odd" and d.month % 2 != 1:
        return False
    if m == "even" and d.month % 2 != 0:
        return False
    if m not in ("*", "odd", "even") and int(m) != d.month:
        return False
    uke = str(e.get("uke", "*"))
    if uke != "*":
        fra_slutten = _siste_dag(d) - d.day              # 0 for siste dag
        if uke.startswith("last"):
            n = int(uke.split("-")[1]) if "-" in uke else 0
            if not n * 7 <= fra_slutten < (n + 1) * 7:
                return False
        else:
            n = int(uke)
            if not (n - 1) * 7 < d.day <= n * 7:
                return False
    ukedag = str(e.get("ukedag", "*"))
    return ukedag == "*" or int(ukedag) == d.isoweekday()


def oppforing_treffer(e: Dict[str, Any], d: datetime.date, kalendere: Dict[str, List[Dict[str, Any]]]) -> bool:
    t = e.get("type")
    if t == "dato":
        return dato_treffer(e.get("dato", ""), d) and str(e.get("ukedag") or "*") in ("*", str(d.isoweekday()))
    if t == "periode":
        return _grense(e.get("fra", "*-*-*"), d, True) and _grense(e.get("til", "*-*-*"), d, False)
    if t == "monster":
        return monster_treffer(e, d)
    if t == "kalender":
        return any(oppforing_treffer(x, d, {}) for x in kalendere.get(e.get("kalender", ""), []))
    return False


def _minutt(t: str) -> int:
    h, m = str(t).split(":")[:2]
    return int(h) * 60 + int(m)


def dagsforlop(d: datetime.date, uke: Sequence[Dict[str, Any]], unntak: Sequence[Dict[str, Any]],
               kalendere: Dict[str, List[Dict[str, Any]]], periode: Optional[Dict[str, str]],
               standard: Any) -> Dict[str, Any]:
    """Hva uret faktisk gjør denne datoen: skiftene etter at unntak og periode er regnet inn."""
    if periode and not (_grense(periode.get("fra", "*-*-*"), d, True) and _grense(periode.get("til", "*-*-*"), d, False)):
        return {"dato": d.isoformat(), "utenfor_periode": True, "unntak": [], "skift": []}
    aktive = [(i, u) for i, u in enumerate(unntak) if oppforing_treffer(u, d, kalendere)]
    aktive.sort(key=lambda x: (int(x[1].get("prioritet") or 16), x[0]))
    ukedag = (uke[d.weekday()].get("entries") or []) if len(uke) == 7 else []
    kilder = [u.get("tider") or [] for _, u in aktive] + [ukedag]
    grenser = sorted({0} | {_minutt(e["time"]) for k in kilder for e in k})

    def gjeldende(liste, minutt):
        verdi, funnet = None, False
        for e in sorted(liste, key=lambda x: _minutt(x["time"])):
            if _minutt(e["time"]) <= minutt:
                verdi, funnet = e.get("value"), True
        return verdi if funnet else None

    skift, forrige = [], object()
    for m in grenser:
        verdi = None
        for k in kilder:                         # unntakene først, så uka; null slipper til neste
            verdi = gjeldende(k, m)
            if verdi is not None:
                break
        if verdi is None:
            verdi = standard
        if verdi != forrige:
            skift.append({"time": f"{m // 60:02d}:{m % 60:02d}", "value": verdi})
            forrige = verdi
    return {"dato": d.isoformat(), "utenfor_periode": False, "unntak": [i for i, _ in aktive], "skift": skift}


def paaske(aar: int) -> datetime.date:
    a, b, c = aar % 19, aar // 100, aar % 100
    d, e = b // 4, b % 4
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    el = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 19 * el) // 433
    mnd = (h + el - 7 * m + 90) // 25
    dag = (h + el - 7 * m + 33 * mnd + 19) % 32
    return datetime.date(aar, mnd, dag)


def helligdager(aar: int) -> List[Dict[str, str]]:
    """Norske offentlige fridager. De faste gjelder hvert år, de som følger påska får årstall."""
    p = paaske(aar)
    flytende = [(-3, "Skjærtorsdag"), (-2, "Langfredag"), (0, "1. påskedag"), (1, "2. påskedag"),
                (39, "Kristi himmelfartsdag"), (49, "1. pinsedag"), (50, "2. pinsedag")]
    ut = [{"navn": n, "dato": (p + datetime.timedelta(days=x)).isoformat()} for x, n in flytende]
    for dato, navn in (("*-01-01", "1. nyttårsdag"), ("*-05-01", "1. mai"), ("*-05-17", "17. mai"),
                       ("*-12-25", "1. juledag"), ("*-12-26", "2. juledag")):
        ut.append({"navn": navn, "dato": dato})
    return sorted(ut, key=lambda x: x["dato"].replace("*", str(aar)))


# ------------------------------------------------------------------ BACnet inn og ut
def _uke_ut(u: int) -> str:
    return "*" if u == 255 else UKE_SPESIAL.get(u, str(u))


def _uke_inn(s: str) -> int:
    s = str(s)
    if s == "*":
        return 255
    for k, v in UKE_SPESIAL.items():
        if v == s:
            return k
    n = int(s)
    if not 1 <= n <= 5:
        raise ValueError("Uka må være 1-5, last eller *")
    return n


def oppforing_ut(c: Any) -> Dict[str, Any]:
    """CalendarEntry til JSON."""
    if getattr(c, "date", None) is not None:
        d = dato_ut(c.date)
        dag = int(c.date[3]) if len(c.date) > 3 else 255
        # «Every Monday» is a date where only the weekday is given. Without the weekday it says every day of the year.
        if dag != 255 and "*" in d:
            a, m, g = d.split("-")
            if a == g == "*":
                return {"type": "monster", "maaned": m.lstrip("0") if m.isdigit() else m, "uke": "*", "ukedag": dag}
            return {"type": "dato", "dato": d, "ukedag": dag}
        return {"type": "dato", "dato": d}
    if getattr(c, "dateRange", None) is not None:
        return {"type": "periode", "fra": dato_ut(c.dateRange.startDate), "til": dato_ut(c.dateRange.endDate)}
    w = getattr(c, "weekNDay", None)
    if w is not None:
        mnd, uke, ukedag = bytes(w)[:3]
        return {"type": "monster", "maaned": {255: "*", 13: "odd", 14: "even"}.get(mnd, str(mnd)),
                "uke": _uke_ut(uke), "ukedag": "*" if ukedag == 255 else ukedag}
    return {"type": "ukjent"}


def oppforing_inn(e: Dict[str, Any]):
    from bacpypes3.basetypes import CalendarEntry, DateRange, WeekNDay
    from bacpypes3.primitivedata import Date
    t = e.get("type")
    if t == "dato":
        d = dato_inn(e.get("dato"))
        if str(e.get("ukedag") or "*") != "*" and "*" in str(e.get("dato")):
            d = (*d[:3], int(e["ukedag"]))
        return CalendarEntry(date=Date(d))
    if t == "periode":
        return CalendarEntry(dateRange=DateRange(startDate=Date(dato_inn(e.get("fra"))), endDate=Date(dato_inn(e.get("til")))))
    if t == "monster":
        m = str(e.get("maaned", "*"))
        mnd = {"*": 255, "odd": 13, "even": 14}.get(m)
        mnd = int(m) if mnd is None else mnd
        dag = str(e.get("ukedag", "*"))
        return CalendarEntry(weekNDay=WeekNDay(bytes([mnd, _uke_inn(e.get("uke", "*")), 255 if dag == "*" else int(dag)])))
    raise ValueError(f"Ukjent type unntak: {t!r}")


def _tid(t: Any) -> str:
    """Seconds are shown when there are any: 23:59:59 is not 23:59. What is left open (255) starts at nought."""
    try:
        h, m, s = (0 if int(x) == 255 else int(x) for x in t[:3])
        return f"{h:02d}:{m:02d}" + (f":{s:02d}" if s else "")
    except (TypeError, ValueError, IndexError):
        d = str(t).split(":")
        return f"{d[0].zfill(2)}:{d[1].zfill(2)}" if len(d) > 1 else str(t)


def unntak_ut(se: Any, serialiser) -> Dict[str, Any]:
    """SpecialEvent til JSON."""
    periode = se.period
    if getattr(periode, "calendarReference", None) is not None:
        o = periode.calendarReference
        ut: Dict[str, Any] = {"type": "kalender", "kalender": f"calendar,{o[1]}"}
    else:
        ut = oppforing_ut(periode.calendarEntry)
    ut["prioritet"] = int(se.eventPriority)
    ut["tider"] = [{"time": _tid(tv.time), "value": serialiser(tv.value)} for tv in (se.listOfTimeValues or [])]
    return ut


def unntak_inn(e: Dict[str, Any], lag_verdi):
    from bacpypes3.basetypes import SpecialEvent, SpecialEventPeriod, TimeValue
    from bacpypes3.primitivedata import ObjectIdentifier, Time
    if e.get("type") == "kalender":
        periode = SpecialEventPeriod(calendarReference=ObjectIdentifier(str(e.get("kalender"))))
    else:
        periode = SpecialEventPeriod(calendarEntry=oppforing_inn(e))
    pri = int(e.get("prioritet") or 16)
    if not 1 <= pri <= 16:
        raise ValueError("Prioriteten må være 1-16")
    tider = []
    for tid, x in sorted(((klokkeslett(x.get("time")), x) for x in e.get("tider") or []), key=lambda x: x[0]):
        tider.append(TimeValue(time=Time((*tid, 0)), value=lag_verdi(x.get("value"))))
    return SpecialEvent(period=periode, listOfTimeValues=tider, eventPriority=pri)


# ------------------------------------------------------------------ lesing og skriving
async def _les(app, addr, objid, prop, timeout, feil, ulest: Optional[List[str]] = None, som: str = ""):
    """None where there is nothing to have. One that did not answer is put in `ulest` as `som`: that is not the same as not having it."""
    try:
        return await asyncio.wait_for(app.read_property(addr, objid, prop), timeout=timeout)
    except feil as e:
        if ulest is not None and "unknown-property" not in str(e).lower():
            ulest.append(som)
        return None


class Ulest(Exception):
    """What stands there could not be read, and what is not touched can then not be sent back as it was."""


async def _staar(app, addr, objid: str, prop: str, timeout: float) -> List[Any]:
    try:
        return list(await asyncio.wait_for(app.read_property(addr, objid, prop), timeout=timeout) or [])
    except COMM_ERRORS as e:
        if "unknown-property" in str(e).lower():
            return []
        raise Ulest() from e


def _merke(e: Dict[str, Any]) -> str:
    """An entry as it reads, whatever the page has hung on it."""
    ren = {k: str(e[k]).lower() for k in ("type", "dato", "fra", "til", "maaned", "uke", "ukedag", "kalender", "prioritet") if e.get(k) is not None}
    return repr(sorted(ren.items())) + repr([(str(x.get("time")), verdimerke(x.get("value"))) for x in e.get("tider") or []])


class Endret(Exception):
    """Somebody else has saved since the page read it."""


def _som_lest(staar: Sequence[Any], ut, lest: Optional[Sequence[Dict[str, Any]]]) -> None:
    if lest is not None and [_merke(ut(x)) for x in staar] != [_merke(e) for e in lest]:
        raise Endret()


def _uendret(staar: Sequence[Any], ut) -> Any:
    """What the page did not touch is sent back as the very thing that was read: a list is written whole, and what NABE cannot show of it
    (a weekday in a date, hundredths, an entry of a kind it does not know) must not be lost because something else was changed."""
    igjen: Dict[str, List[Any]] = {}
    for x in staar:
        igjen.setdefault(_merke(ut(x)), []).append(x)
    def finn(e):
        l = igjen.get(_merke(e))
        return l.pop(0) if l else None
    return finn


async def les_detalj(app, addr, objid: str, kalender_ids: Sequence[str], uke: Sequence[Dict[str, Any]],
                     serialiser, feil, i_dag: Optional[datetime.date] = None, dager: int = 14,
                     timeout: float = 10.0) -> Dict[str, Any]:
    """Alt rundt uka for ett ur, og hva det gjør de neste dagene. Egenskaper enheten ikke har blir None.
    `ulest` er det den ikke svarte på. Mangler noe av det som avgjør dagene, er `forlop` tom: da vet ingen hva uret gjør."""
    ulest: List[str] = []
    if len(uke) != 7:
        ws = await _les(app, addr, objid, "weekly-schedule", timeout, feil, ulest, "uke")
        uke = [] if ws is None else decode_weekly_schedule(ws)
    unntak = await _les(app, addr, objid, "exception-schedule", timeout, feil, ulest, "unntak")
    periode = await _les(app, addr, objid, "effective-period", timeout, feil, ulest, "periode")
    standard = await _les(app, addr, objid, "schedule-default", timeout, feil, ulest, "standard")
    ut: Dict[str, Any] = {
        "unntak": None if unntak is None else [unntak_ut(x, serialiser) for x in unntak],
        "periode": None if periode is None else {"fra": dato_ut(periode.startDate), "til": dato_ut(periode.endDate)},
        "standard": None if standard is None else serialiser(standard),
        "kalendere": [],
    }
    ider = list(kalender_ids)
    for u in (ut["unntak"] or []):
        if u["type"] == "kalender" and u["kalender"] not in ider:
            ider.append(u["kalender"])
    for k in ider[:40]:
        navn = await _les(app, addr, k, "object-name", timeout, feil)
        # Only a calendar the exceptions follow decides anything here
        liste = await _les(app, addr, k, "date-list", timeout, feil,
                           ulest if any(u["type"] == "kalender" and u["kalender"] == k for u in ut["unntak"] or []) else None, k)
        aktiv = await _les(app, addr, k, "present-value", timeout, feil)
        ut["kalendere"].append({"objid": k, "navn": None if navn is None else str(navn),
                                "aktiv": None if aktiv is None else bool(aktiv),
                                "datoer": None if liste is None else [oppforing_ut(x) for x in liste]})
    kart = {k["objid"]: k["datoer"] or [] for k in ut["kalendere"]}
    start = i_dag or datetime.date.today()
    ut["ulest"] = ulest
    ut["forlop"] = [] if ulest else [dagsforlop(start + datetime.timedelta(days=n), uke, ut["unntak"] or [], kart, ut["periode"], ut["standard"])
                    for n in range(dager)]
    return ut


async def skriv_unntak(app, addr, objid: str, unntak: Sequence[Dict[str, Any]], lag_verdi, feil,
                       timeout: float = 15.0, lest: Optional[Sequence[Dict[str, Any]]] = None) -> Dict[str, Any]:
    try:
        staar, ut = await _staar(app, addr, objid, "exception-schedule", timeout), lambda x: unntak_ut(x, serialize)
        _som_lest(staar, ut, lest)
        som_foer = _uendret(staar, ut)
        liste = [som_foer(u) or unntak_inn(u, lag_verdi) for u in unntak]
    except Ulest:
        return {"status": "error", "ulest": True}
    except Endret:
        return {"status": "error", "endret": True}
    except (ValueError, TypeError, KeyError) as e:
        return {"status": "error", "error": str(e)}
    try:
        await asyncio.wait_for(app.write_property(addr, objid, "exception-schedule", liste), timeout=timeout)
    except feil as e:
        return skrivefeil(e)
    return {"status": "done", "antall": len(liste)}


async def skriv_periode(app, addr, objid: str, fra: str, til: str, feil, timeout: float = 12.0,
                        lest: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    from bacpypes3.basetypes import DateRange
    from bacpypes3.primitivedata import Date
    try:
        verdi = DateRange(startDate=Date(dato_inn(fra)), endDate=Date(dato_inn(til)))
    except (ValueError, TypeError) as e:
        return {"status": "error", "error": str(e)}
    if lest is not None:
        try:
            p = await asyncio.wait_for(app.read_property(addr, objid, "effective-period"), timeout=timeout)
        except feil:
            return {"status": "error", "ulest": True}
        if (dato_ut(p.startDate), dato_ut(p.endDate)) != (lest.get("fra"), lest.get("til")):
            return {"status": "error", "endret": True}
    try:
        await asyncio.wait_for(app.write_property(addr, objid, "effective-period", verdi), timeout=timeout)
    except feil as e:
        return skrivefeil(e)
    return {"status": "done"}


async def skriv_kalender(app, addr, objid: str, datoer: Sequence[Dict[str, Any]], feil,
                         timeout: float = 15.0, lest: Optional[Sequence[Dict[str, Any]]] = None) -> Dict[str, Any]:
    try:
        staar = await _staar(app, addr, objid, "date-list", timeout)
        _som_lest(staar, oppforing_ut, lest)
        som_foer = _uendret(staar, oppforing_ut)
        liste = [som_foer(x) or oppforing_inn(x) for x in datoer]
    except Ulest:
        return {"status": "error", "ulest": True}
    except Endret:
        return {"status": "error", "endret": True}
    except (ValueError, TypeError, KeyError) as e:
        return {"status": "error", "error": str(e)}
    try:
        await asyncio.wait_for(app.write_property(addr, objid, "date-list", liste), timeout=timeout)
    except feil as e:
        return skrivefeil(e)
    return {"status": "done", "antall": len(liste)}
