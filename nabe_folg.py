"""NABE - the whole plant followed, for as long as somebody is looking at it.

A device is read from end to end when the plant is opened. After that only the one on the screen was read again, and the front
page stands on all of them: a pump that failed a minute after the plant was opened was not on it, under a line that said «read now».

So what the front page says is read again, round and round, for every device that is open. The page tells which points that is, and
for the alarm points which value means alarm. The words are read in one place, by the page (js/nabe-tolk.js), and in here there is
only comparing. The page and the phone ask what has changed, and when nobody has asked for a while nothing is read.

This is the account: what was read when, whose turn it is, which alarms stand and since when. An alarm that was there when the
plant was opened has no time, for nobody saw it come. One that comes later is known to within a round, and both ends of that are
kept, so that nothing more exact is said than what is known.

No network and no clock of its own in here: times come in from outside, so all of it can be tested."""
from __future__ import annotations

import collections
import functools
import math
import re
from typing import Any, Container, Deque, Dict, Iterable, List, Optional, Tuple

BASE = 15.0                       # seconds between two looks at the same device, when there is room for it
TAKT = 3.0                        # requests a second at the most, for all of them together
BUNT = 36                         # points in one request
BEHOV = 45.0                      # seconds after somebody last asked before the round stands still
BEHOV_ROLIG = 200.0               # the same, for a window that lies behind the others: the browser lets it ask once a minute
ROLIG = 4                         # and then there is this much longer between two looks, and as much fewer questions
MAKS_PUNKT = 1500                 # points of one device
BORTE_MAKS = 60                   # alarms that have gone again, kept to be told of
BORTE_ALDER = 12 * 3600.0


class _Enhet:
    __slots__ = ("navn", "gruppe", "instans", "punkter", "ord", "alarm", "summer", "stille", "mistro", "tvilling", "verdi", "flagg", "nr", "lest", "forsok", "bom", "brukt", "spurt", "inne", "ganger", "hendelser")

    def __init__(self) -> None:
        self.navn, self.gruppe, self.instans = "", "", None  # type: str, str, Optional[int]
        self.punkter: List[str] = []
        self.ord: Dict[str, Dict[str, Any]] = {}         # point -> what it is called, for the phone
        self.alarm: Dict[str, str] = {}                  # point -> the value it has in alarm, or >0 for one that is a number
        self.summer: Dict[str, int] = {}                 # those that stand whenever one of the others does, the widest at 0
        self.stille: Dict[str, List[Any]] = {}           # point -> when a flag on it says nothing (stilleRegel in js/nabe-tolk.js)
        self.mistro = False                              # it flags whatever is switched on
        self.tvilling = False                            # the same machine on another bus: only what somebody looked at there, and it is counted once
        self.verdi: Dict[str, Any] = {}
        self.flagg: Dict[str, List[str]] = {}
        self.nr: Dict[str, int] = {}                     # point -> the number of its last change
        self.lest = 0.0                                  # when all of it was read, by the page or by the round
        self.forsok = 0.0
        self.bom = 0
        self.brukt = 0.0                                 # seconds it took the last time,
        self.spurt = 0                                   # and questions
        self.inne: Dict[str, Dict[str, Any]] = {}        # the alarms that stand
        self.ganger: Dict[str, int] = {}
        self.hendelser: set = set()                      # those only its own event list tells about


class Vinduer:
    """Whose window has what open. Two windows on the same PC may look at a plant each, and the one that spoke last is not to make the other
    one's plant forgotten: what is followed is what any of them has open. A window that has not been heard from for a while is closed."""
    TAUS = 150.0                                         # a hidden window is let through once a minute

    def __init__(self) -> None:
        self.sist: Dict[str, float] = {}
        self.har: Dict[Tuple[str, str], List[Any]] = {}

    def hort(self, vindu: str, naa: float) -> bool:
        """It is still here. True when somebody else is not, and what is followed must be told again."""
        self.sist[vindu] = naa
        borte = {v for v, t in self.sist.items() if naa - t > self.TAUS}
        if not any(v not in borte for _, v in self.har):
            return False                                 # the only one there was: the phone may still be out there, looking at its alarms
        for v in borte:
            del self.sist[v]
        n = len(self.har)
        self.har = {k: l for k, l in self.har.items() if k[1] not in borte}
        return len(self.har) != n

    def sett(self, hva: str, vindu: str, liste: List[Any]) -> None:
        self.har.pop((hva, vindu), None)                 # and last again: of two that say something of the same device the newest counts
        self.har[(hva, vindu)] = list(liste)

    def mitt(self, hva: str, vindu: str) -> Optional[List[Any]]:
        return self.har.get((hva, vindu))

    def alle(self, hva: str) -> List[Any]:
        return [x for (h, _), l in self.har.items() if h == hva for x in l]


class Folg:
    def __init__(self) -> None:
        self.enheter: Dict[str, _Enhet] = {}
        self.nr = 0
        self.spurt = 0.0
        self.sovner = 0.0                                # when a window nobody looks at last asked,
        self.rolig = False                               # and whether that is the only one there is
        self.ledig = 0.0                                 # when there is room for the next one
        self.borte: Deque[Dict[str, Any]] = collections.deque(maxlen=BORTE_MAKS)

    # ------------------------------------------------------------ what is followed
    def sett(self, enheter: List[Dict[str, Any]], alle: List[str], naa: float) -> None:
        """`alle` is every device that is open, and the others are let go. `enheter` is those the page has read since last time: what to
        follow of each, and what it said when the page read it."""
        har = set(alle)
        for a in [a for a in self.enheter if a not in har]:
            del self.enheter[a]
        self.borte = collections.deque((b for b in self.borte if b["address"] in har), maxlen=BORTE_MAKS)
        for d in enheter:
            adr = str(d.get("adr") or "")
            if adr not in har:
                continue
            if adr in self.enheter and d.get("instans") is not None and self.enheter[adr].instans not in (None, d["instans"]):
                del self.enheter[adr]                    # the same address in another plant is another device, and has no past here
            ny = adr not in self.enheter
            e = self.enheter.setdefault(adr, _Enhet())
            e.navn, e.gruppe, e.instans = str(d.get("navn") or ""), str(d.get("gruppe") or ""), d.get("instans")
            e.punkter = list(dict.fromkeys(str(o) for o in d.get("punkter") or []))[:MAKS_PUNKT]
            er = set(e.punkter)
            e.ord = {str(o): dict(x) for o, x in (d.get("ord") or {}).items() if o in er}
            e.alarm = {str(o): str(v) for o, v in (d.get("alarm") or {}).items() if o in er}
            e.summer = {str(o): int(n) for o, n in (d.get("summer") or {}).items() if o in er}
            e.stille = {str(o): list(r) for o, r in (d.get("stille") or {}).items() if o in er and r}
            e.mistro, e.tvilling = bool(d.get("mistro")), bool(d.get("tvilling"))
            # What was taken for an alarm until it was seen that the plant flags whatever is switched on. It has not cleared, for it never was one.
            for o in [o for o in e.inne if self._stille(e, o) and not (o in e.alarm and self._staar(e, o, e.alarm[o]))]:
                e.inne.pop(o)
                e.hendelser.discard(o)
                self.nr += 1
            verdi = {str(o): v for o, v in (d.get("verdi") or {}).items() if o in er}
            flagg = {str(o): [str(x) for x in f] for o, f in (d.get("flagg") or {}).items() if o in er}
            for o in [o for o in e.verdi if o not in er]:
                e.verdi.pop(o, None), e.flagg.pop(o, None), e.nr.pop(o, None)
            t = min(naa, float(d.get("t") or naa))
            if t < e.lest:
                continue                                 # the round has read it after the page did
            foer, e.lest = e.lest, t
            # They were all read at once, and are not to be due at once: a new one begins somewhere in the round.
            e.forsok = t - BASE * (len(self.enheter) * .618 % 1) if ny else max(e.forsok, t)
            e.bom = 0
            e.verdi.update(verdi)                        # known to the page already: no new number
            e.flagg.update(flagg)
            self._alarmer(adr, e, t, foer, set(verdi), None, grunnlag=ny)

    # ------------------------------------------------------------ whose turn it is
    def trengs(self, naa: float) -> bool:
        vaken = naa - self.spurt < BEHOV
        self.rolig = not vaken
        return vaken or naa - self.sovner < BEHOV_ROLIG

    @staticmethod
    def _kostnad(e: _Enhet) -> int:
        return 0 if not e.punkter else e.spurt or math.ceil(len(e.punkter) / BUNT) + 1

    def runde(self) -> float:
        """Seconds the whole round takes. The larger the plant, the longer between two looks at the same device."""
        r = max(BASE, sum(self._kostnad(e) for e in self.enheter.values()) / TAKT)
        return r * ROLIG if self.rolig else r

    def mellom(self, e: _Enhet, runde: float) -> float:
        # A slow one is left alone for longer, and one that does not answer for longer and longer.
        return min(600.0, max(runde, 12 * e.brukt) * min(8, 2 ** e.bom))

    def neste(self, naa: float, opptatt: Container[str] = ()) -> Optional[str]:
        """The one that has waited longest past its time. None when nobody has, and while the last one asked is given the time it is
        allowed: they were all read at once when the plant was opened, and would else be read at once ever after."""
        if naa < self.ledig:
            return None
        runde, best, mest = self.runde(), None, 1.0
        for adr, e in self.enheter.items():
            if adr in opptatt or not e.punkter:
                continue
            over = (naa - e.forsok) / self.mellom(e, runde)
            if over >= mest:
                best, mest = adr, over
        return best

    def startet(self, adr: str, naa: float) -> None:
        e = self.enheter.get(adr)
        if e:
            # Somebody who comes back after a while is not to wait a whole round for each of them: then it goes faster until they are caught up with.
            fort = 4 if naa - e.lest > 2.5 * self.runde() and not e.bom else 1
            e.forsok = naa
            self.ledig = max(naa - 1.0, self.ledig) + self._kostnad(e) / (TAKT * fort)        # it is looked at now and then, and what is lost in between is made up for

    def bommet(self, adr: str, naa: float) -> None:
        """It was asked and nothing came back. What it said last still stands, with the time it was said."""
        e = self.enheter.get(adr)
        if e:
            e.forsok, e.bom = naa, min(e.bom + 1, 8)

    # ------------------------------------------------------------ what it said
    def ta_imot(self, adr: str, verdi: Dict[str, Any], flagg: Dict[str, List[str]], naa: float, brukt: float = 0.0, spurt: int = 0, hendelser: Optional[List[Dict[str, Any]]] = None, hel: bool = True) -> int:
        """The values and flags of one device, and its own event list where it keeps one (None: it does not, or did not answer; `hel` False: only the first part of it came).
        `brukt` is the seconds it took and `spurt` the questions. Returns how many alarms came and went."""
        e = self.enheter.get(adr)
        if e is None:
            return 0
        if not verdi:
            self.bommet(adr, naa)
            return 0
        foer, e.lest, e.forsok, e.bom, e.brukt, e.spurt = e.lest, naa, naa, 0, brukt, spurt
        for o, v in verdi.items():
            if v is None:
                continue
            f = flagg.get(o)
            if e.verdi.get(o) != v or (f is not None and f != e.flagg.get(o, [])):
                self.nr += 1
                e.nr[o] = self.nr
            e.verdi[o] = v
            if f is not None:
                e.flagg[o] = f
        return self._alarmer(adr, e, naa, foer, set(verdi), hendelser, hel=hel)

    @staticmethod
    def _staar(e: _Enhet, o: str, v: str) -> bool:
        x = e.verdi.get(o)
        return isinstance(x, (int, float)) and not isinstance(x, bool) and x > int(v[1:]) if v in (">0", ">1", ">2") else x == v

    @staticmethod
    def _stille(e: _Enhet, o: str) -> bool:
        """Whether a flag on this point is only that it is switched on. A run signal that is gone while the start command stands is not that."""
        r = e.stille.get(o)
        if not r or (r[0] == 2 and e.verdi.get(o) != "active"):
            return False
        return len(r) < 4 or not (e.verdi.get(r[1]) == "active" and e.verdi.get(r[2]) == r[3])

    def _alarmer(self, adr: str, e: _Enhet, naa: float, foer: float, lest: set, hendelser: Optional[List[Dict[str, Any]]], grunnlag: bool = False, hel: bool = True) -> int:
        staar: Dict[str, Dict[str, Any]] = {o: {} for o, v in e.alarm.items() if self._staar(e, o, v)}
        for o, f in e.flagg.items():
            if "in-alarm" in f and not self._stille(e, o):
                staar.setdefault(o, {})
        if hendelser is not None:
            if hel:
                e.hendelser = set()
            for h in hendelser:
                o = str(h.get("objid") or "")
                e.hendelser.discard(o)
                if o and h.get("tilstand") not in (None, "normal") and not self._stille(e, o):
                    e.hendelser.add(o)
                    staar.setdefault(o, {}).update({k: h[k] for k in ("tilstand", "ukvittert", "kom") if h.get(k)})
        # Not told is not over: what only the list has said stands until the list has been read again, all of it
        if hendelser is None or not hel:
            for o in e.hendelser:
                if not self._stille(e, o):
                    staar.setdefault(o, {})
        n = 0
        # One dirty filter is one alarm. The common ones step back while it stands, and have not cleared for that.
        naermest = max((e.summer.get(o, 99) for o in staar), default=0) if e.summer else 0
        for o, trinn in e.summer.items():
            if trinn < naermest:
                staar.pop(o, None)
                if e.inne.pop(o, None):
                    self.nr += 1
        for o, mer in staar.items():
            x = e.inne.get(o)
            if x is None:
                self.nr += 1
                n += 1
                e.ganger[o] = e.ganger.get(o, 0) + 1
                # `siden` is the look that found it, `etter` the one before, when it was not there.
                e.inne[o] = {"nr": self.nr, "siden": None if grunnlag else naa, "etter": None if grunnlag or not foer else foer, "sett": naa, **mer}
                self.borte = collections.deque((b for b in self.borte if (b["address"], b["objid"]) != (adr, o)), maxlen=BORTE_MAKS)
            else:
                x.update(mer)
        for o in [o for o in e.inne if o not in staar and (o in lest or (hendelser is not None and hel and o not in e.verdi))]:
            x = e.inne.pop(o)
            self.nr += 1
            n += 1
            self.borte.append({"address": adr, "objid": o, "nr": self.nr, "siden": x["siden"], "etter": x["etter"], "til": naa, "ganger": e.ganger.get(o, 1)})
        return n

    # ------------------------------------------------------------ what is told
    def endret(self, etter: int, naa: float, rolig: bool = False) -> Dict[str, Any]:
        """What has changed since the number `etter`, for the page that has the points already. Asking is what keeps the round going. `rolig`:
        nobody is looking, and it goes slowly on only so that what happens meanwhile is known."""
        if rolig:
            self.sovner = naa
        else:
            self.spurt = naa
            self.rolig = False
        verdier: Dict[str, Dict[str, Any]] = {}
        for adr, e in self.enheter.items():
            nye = {o: [e.verdi.get(o), e.flagg.get(o)] for o, n in e.nr.items() if n > etter}
            if nye:
                verdier[adr] = nye
        return {"nr": self.nr, "runde": round(self.runde(), 1), "verdier": verdier,
                "enheter": {a: {"lest": round(e.lest, 1), "bom": e.bom, "hendelser": sorted(e.hendelser),
                                "alarm": {o: [x["siden"] and round(x["siden"], 1), x["etter"] and round(x["etter"], 1), e.ganger.get(o, 1), x.get("kom")] for o, x in e.inne.items()}} for a, e in self.enheter.items()}}

    def alarmer(self, naa: float) -> Dict[str, Any]:
        """The alarms that stand, those that have gone again, and the devices they are looked for in: for the phone."""
        self.spurt = naa
        while self.borte and naa - self.borte[0]["til"] > BORTE_ALDER:
            self.borte.popleft()
        staar = [{"address": a, "objid": o, **e.ord.get(o, {}), "siden": x["siden"], "etter": x["etter"], "ganger": e.ganger.get(o, 1), "value": e.verdi.get(o), "status": e.flagg.get(o) or [],
                  **{k: x[k] for k in ("tilstand", "ukvittert", "kom") if x.get(k)}} for a, e in self.enheter.items() for o, x in e.inne.items()]
        return {"nr": self.nr, "runde": round(self.runde(), 1), "alarmer": staar, "borte": [{**self.enheter[b["address"]].ord.get(b["objid"], {}), **b} for b in reversed(self.borte)],
                "enheter": [{"address": a, "navn": e.navn, "gruppe": e.gruppe, "instans": e.instans, "mistro": e.mistro, "lest": round(e.lest, 1) if e.lest else None, "bom": e.bom, "alarm": len(e.inne), "vakter": len(e.alarm)} for a, e in self.enheter.items() if not e.tvilling]}


# ------------------------------------------------------------ where is it
_SKILLE = re.compile(r"[\s_.\-/]+")
_TALL = re.compile(r"(\d+)")
_ROM = {"rom", "room", "romnr"}
# «Avtrekkstemperatur» is RT5xx, and that is all the tag says. The page on the PC reads the whole of it (js/nabe-tolk.js); of the words a
# telephone is asked with, these are enough. A side is a number: which it is, and in what systems the word is used.
_SIDER = (("tilluft", "4", "36"), ("supply", "4", "36"), ("avtrekk", "5", "36"), ("fraluft", "5", "36"), ("extract", "5", "36"), ("retur", "5", "3[1257]"), ("return", "5", "3[1257]"),
          ("tur", "4", "3[1257]"), ("flow", "4", "3[1257]"), ("ute", "9", ""), ("outdoor", "9", ""), ("rom", "6", ""), ("room", "6", ""))
_DELER = (("temp", "rt"), ("føler", "rt"), ("trykk", "rp|rd"), ("pressure", "rp|rd"), ("vift", "jv"), ("fan", "jv"), ("pump", "jp"), ("ventil", "sb|sc"), ("valve", "sb|sc"), ("spjeld", "sk|ka|sq"), ("damper", "sk|ka|sq"),
          ("filter", "qd|qf"), ("frost", "qt"), ("røyk", "ry"), ("smoke", "ry"), ("co2", "ry"), ("gjenvinn", "lx"), ("varmegjenvinn", "lx"), ("recovery", "lx"), ("bevegelse", "rb"), ("motion", "rb"), ("fukt", "rh"), ("humidity", "rh"),
          ("varmepump", "ik"), ("elkjel", "ie"), ("kjel", "ib|ie"), ("boiler", "ib|ie"), ("energimåler", "oe"), ("måler", "oe"), ("meter", "oe"))
_HALER = (("feil", r"err|error|feil|fault|al|alarm|a\d?"), ("fault", r"err|error|feil|fault|al|alarm|a\d?"), ("drift", "d|drift|run"), ("running", "d|drift|run"), ("settpunkt", r"sp\w*"), ("setpoint", r"sp\w*"), ("pådrag", r"ao|au|c|gn|pos|\w\w_a[ou]"), ("output", r"ao|au|c|gn|pos|\w\w_a[ou]"))


@functools.lru_cache(maxsize=256)
def _kode(o: str) -> Optional[Tuple[Optional["re.Pattern[str]"], "re.Pattern[str]"]]:
    """What a word is in a tag: the system it has to stand in, if it matters, and the part. None when it is only a word."""
    hale = next((h for s, h in _HALER if o.startswith(s)), None)
    if hale:
        return None, re.compile(rf"[._\s-](?:{hale})$")
    side, sys_, rest = next(((nr, s, o[len(p):]) for p, nr, s in _SIDER if o.startswith(p)), ("", "", o))
    k = next((k for r in ([rest, rest[1:]] if side and rest.startswith("s") else [rest]) for s, k in _DELER if r.startswith(s)), "")
    if not k and (rest or not side):
        return None
    k = k or ("rt|rp|rf|rd|rh|ry|jv|sk|ka|sq|qd" if sys_ == "36" else "rt|rp|rf")            # «tur» alone is what is read on the flow
    # The usual tag, and the one of the state's buildings, where the side stands in front (04_RTA04) or in the letter behind (RTC in a room, RTD out of doors).
    pa = "|".join("rta" if x == "rt" and sys_ == "36" else x + "[a-z]" for x in (k.replace("jv", "jv|lr") if side in ("4", "5") else k).split("|"))
    andre = rf"[._]0{side}[._](?:{pa})\d\d" if side in ("4", "5") else rf"rt{'d' if side == '9' else 'c'}\d\d" if side else rf"(?<![a-z])(?:{pa})\d\d(?!\d)" + (r"|36\d\d[._]\d{3}[._]0[45][._]lra\d\d" if k == "jv" else "")
    return re.compile(rf"(?<!\d){sys_}") if sys_ else None, re.compile(rf"(?<![a-z])(?:{k}){side}\d{{1,3}}(?!\d)|{andre}")


def finn(enheter: Iterable[Tuple[str, str, Dict[str, Dict[str, Any]]]], q: str, maks: int = 60) -> Tuple[List[Dict[str, Any]], int]:
    """The points that go by all the words in `q`, in the name, the description or the name of the device, and how many there were. A word
    that is a part of the tag by itself (JP401, A101) counts for more than one that only stands inside another. 360001 and 360.001 is
    the same number. `enheter` is (address, name, {point: what it is called})."""
    alle = q.lower().split()
    ord_ = [o for o in alle if o not in _ROM] or alle           # «rom 213» is asked for by somebody who wants 213
    if not ord_:
        return [], 0
    treff, koder = [], [(o, _kode(o)) for o in ord_]
    for adr, navn, punkter in enheter:
        hvem = navn.lower()
        for oid, p in punkter.items():
            n, b = str(p.get("name") or "").lower(), str(p.get("description") or "").lower()
            hel = f"{n} {b} {hvem}"
            tett, deler, poeng = "", None, 0
            for o, kode in koder:
                if o in hel:
                    if deler is None:
                        deler = set(_SKILLE.split(f"{n} {b}"))
                    poeng += 4 if o in deler else 3 if any(d.startswith(o) for d in deler) else 2 if o in n or o in b else 1
                    continue
                if kode and kode[1].search(n) and (kode[0] is None or kode[0].search(n)):
                    poeng += 2
                    continue
                tett = tett or _SKILLE.sub("", hel)
                if _SKILLE.sub("", o) not in tett:
                    break
                poeng += 2
            else:
                treff.append((-poeng, [int(x) if x.isdigit() else x for x in _TALL.split(f"{hvem} {n}")], {"address": adr, "enhet": navn, "objid": oid, **p}))
    # The words of two names can differ in kind at the same place (a number against a letter), and those are not to be compared.
    treff.sort(key=lambda x: (x[0], [(0, y, "") if isinstance(y, int) else (1, 0, y) for y in x[1]]))
    return [x[2] for x in treff[:maks]], len(treff)
