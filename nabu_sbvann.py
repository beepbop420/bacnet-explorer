"""The water of a Statsbygg building in one picture: what makes the heat, what carries it, and what uses it.

Parts, symbols, type and greys are those of the delivered plant (nabu_maler/statsbygg). What is not kept is the way its
largest picture runs: pipes in loops round the page, two distribution lines at two heights, supply and return trading
sides. Here the energy goes one way. Wells and heat pumps, or the exchanger, to the left; then the tank, the boilers for
the cold days, the pumps and the meter; the circuits in a row; tap water to the right. One supply line and one return
line go straight through all of it, and small arrows say which way."""
from __future__ import annotations

import copy
import re
import xml.etree.ElementTree as ET

import nabu_ur
from nabu_sbanlegg import Anlegg, K, System, _kursord, _retur, kurser
from nabu_sbmal import INC, MOD, Side, _bytt, _felt_her, _lerret, _logg, _mal, _mellom, _skriv, _tekst, _ur, boks, felles_p, flytt, inkl, kloss, kort_nr, linje, rader

YT, YR = 510.0, 580.0                                             # the supply and the return, the same in every template
KURSNAVN = {"radiator": ("Radiatorer", "Radiatorkurs", "Radiator"), "gulvvarme": ("Gulvvarme", "Gulvvarmekurs", "Gulvvarme"), "ventilasjon": ("Ventilasjon", "Ventilasjonskurs", "Ventilasjon"), "gatevarme": ("Gatevarme", "Gatevarmekurs", "Gatevarme"),
            "snøsmelt": ("Snøsmelting", "Snøsmeltekurs", "Snøsmelting"), "tappevann": ("Tappevann", "Tappevannskurs", "Tappevann"), "fancoil": ("Fancoil", "Fancoilkurs", "Fancoil"), "kjølebaf": ("Kjølebafler", "Kjølebaffelkurs", "Kjølebafler"), "datarom": ("Datarom", "Dataromkurs", "Datarom"),
            "bygg": ("Til øvrige bygg", "Øvrige bygg", "Øvrige bygg")}


# --------------------------------------------------------------------------- what is there
class Kurs:
    """A circuit: what it is called, and what it has."""

    def __init__(self, s: System, ordet: str, nr: int, tur=None, ret=None, pumpe=None, ventil=None):
        self.s, self.ordet, self.nr, self.tur, self.ret, self.pumpe, self.ventil, self.oe = s, ordet, nr, tur, ret, pumpe, ventil, None
        self.skille = ""

    @property
    def id(self) -> str:
        """What the choices for it are kept under."""
        k = self.ventil or self.pumpe or self.tur or self.ret or self.oe
        return f"sb|{self.s.bygg}|{self.s.id}|{k.under}/{k.komp}" if k else f"sb|{self.s.bygg}|{self.s.id}"

    @property
    def navn(self) -> tuple[str, str, str]:
        """On the pipe, on the card and in the list. Two of the same kind are told apart by what the plant calls them."""
        if self.ordet in KURSNAVN:
            return tuple(f"{x} {self.skille}".strip() for x in KURSNAVN[self.ordet])
        n = str(self.s.navn or "") if self.nr < 0 else ""
        return (n, n, n) if n and n not in ("Varmekurs", "Kjølekurs") else (f"{self.nr:02d}", f"Kurs {self.nr:02d}", f"Kurs {self.nr:02d}") if self.nr >= 0 else (self.s.id, f"Kurs {self.s.id}", self.s.id)


def koblet(q: Kurs, valg: dict) -> dict:
    """How the valve and the pump of a circuit are piped, as nabu_sentral.kobling says it for the other plants. The template
    has a two-way valve with the bleed between it and the pump, and that is the guess."""
    import nabu_sentral as ns
    v = (valg.get("sys") or {}).get(q.id) or {}
    t, plant = q.ventil.tekst if q.ventil else "", str(valg.get("ventiler") or "")
    ventil, sikker = str(v.get("ventil") or ""), True
    if ventil not in ns.VENTILER:
        ventil = "3" if ns._TREVEIS.search(t) else "2b" if ns._BLODER.search(t) else plant if plant in ns.VENTILER else ""
        ventil, sikker = ventil or "2b", bool(ventil)
    paa = lambda k, navn: v.get(navn) if v.get(navn) in ("tur", "retur") else "retur" if k and k.under == "05" else "tur"
    return {"id": q.id, "nr": q.s.id, "navn": q.navn[1], "rolle": "", "ventil": ventil if q.ventil else "", "side": paa(q.ventil, "ventilside") if q.ventil else "",
            "pumpested": paa(q.pumpe, "pumpeside") if q.pumpe else "", "ventilSikker": sikker or not q.ventil}


_IKKE_KURS = re.compile(r"hovedpumpe|hovedstokk|hovedkurs|akk?um|kjel|påfyll|varmepumpe|brønn|vvc")


def kursene(klynge: list[System], hoved: System) -> list[Kurs]:
    ut: list[Kurs] = []
    tatt: set[int] = set()

    def ta(k: K | None) -> K | None:
        if k is None or id(k) in tatt:
            return None
        tatt.add(id(k))
        return k
    for s in klynge:
        if s.kode == "3103":
            continue
        kn = kurser(s)
        for n in kn if s is hoved or len(kn) > 1 else []:
            t = " ".join(k.tekst for (u, q), k in sorted(s.k.items()) if k.nn == n and k.a in ("JP", "SB") and u != "05")
            if not _kursord(t) and _IKKE_KURS.search(t + " " + " ".join(k.tekst for (u, q), k in s.k.items() if k.nn == n and q.startswith("RTB") and u == "04")):
                continue                                       # the pump of a boiler, the second of the main pumps
            ordet = _kursord(t) or _kursord(" ".join(k.tekst for (u, q), k in sorted(s.k.items()) if k.nn == n and k.a == "RT" and u != "05"))
            f = lambda *h: ta(next((s.k[(u, f"{c}{n:02d}")] for u, c in h if (u, f"{c}{n:02d}") in s.k), None))
            ut.append(Kurs(s, ordet, n, f(("04", "RTB")), ta(_retur(s, n)), f(("04", "JPA"), ("05", "JPA")), f(("04", "SBB"), ("05", "SBB"))))
        if s is not hoved and len(kn) < 2 and any(k.a in ("RT", "JP", "SB") for k in s.k.values()):
            alle = [k for _, k in sorted(s.k.items())]
            f = lambda u, a, krav=lambda k: True: ta(next((k for k in alle if k.under in u and k.komp.startswith(a) and id(k) not in tatt and krav(k)), None))
            ut.append(Kurs(s, _kursord(" ".join(k.tekst for k in alle)), -1, f(("04",), "RTB", lambda k: bool(k.maalt())), f(("05",), "RTB", lambda k: bool(k.maalt())), f(("04", "05"), "JPA"), f(("04", "05", "00"), "SBB")))
    # a circuit that only has a sensor: the ventilation, most of the time
    har = {k.ordet for k in ut if k.ordet}
    for (u, n), k in sorted(hoved.k.items()):
        if n.startswith("RTB") and u in ("04", "05") and id(k) not in tatt and (o := _kursord(k.tekst)) and o not in har and k.maalt():
            q = next((x for x in ut if x.ordet == o and x.s is hoved and not (x.tur if u == "04" else x.ret)), None)
            if q is None:
                q = Kurs(hoved, o, k.nn)
                ut.append(q)
            setattr(q, "tur" if u == "04" else "ret", ta(k))
    # water that goes on to other buildings from a plant that makes it
    if any(k.a in KILDENAVN for k in hoved.k.values()):
        ut_ = {u: next((k for (v, n), k in sorted(hoved.k.items()) if v == u and n.startswith("RTB") and k.maalt() and id(k) not in tatt and re.search(r"øvrige bygg|til bygg|andre bygg", k.tekst)), None) for u in ("04", "05")}
        if any(ut_.values()):
            ut.append(Kurs(hoved, "bygg", 0, ta(ut_["04"]), ta(ut_["05"])))
    for q in ut:
        like = [x for x in ut if x.ordet == q.ordet and q.ordet]
        if len(like) > 1:
            t = next((k.tekst for k in (q.tur, q.pumpe, q.ventil, q.ret) if k), "")
            m = re.search(re.escape(q.ordet) + r"\w*[\s:-]+((?:(?!knekk|settpunkt|pådrag|ventil|start|feil|temp|pumpe|kalk|tur\b|retur\b|rt\d|k_)[\w.]+)(?: \d+)?)", t)
            q.skille = m[1] if m else f"{int(q.s.nr):02d}" if q.nr < 0 and q.s.nr.isdigit() else f"{q.nr:02d}"
    maalere = [k for s in klynge if s.kode != "3103" for _, k in sorted(s.k.items()) if k.a == "OE" and k.maalt()]
    for q in ut:
        q.oe = next((k for k in maalere if q.ordet and _kursord(k.tekst) == q.ordet), None) or (next((k for k in maalere if k in q.s.k.values()), None) if q.s is not hoved else None)
    # a second meter with nothing written on it is the one towards the other buildings
    ute, brukt = next((q for q in ut if q.ordet == "bygg" and not q.oe), None), [q.oe for q in ut]
    uten = [k for k in maalere if not _kursord(k.tekst) and k not in brukt]
    if ute and len({k.komp for k in uten}) > 1:
        ute.oe = next(k for k in uten if k.komp != uten[0].komp)
    return ut


def hoved(l_: list[System]) -> System:
    """The one the others hang on: it makes the heat, or its pump and its sensors say so."""
    def vekt(s: System) -> tuple:
        t = " ".join(k.tekst for k in s.k.values())
        return (any(k.a in KILDENAVN for k in s.k.values()), bool(re.search(r"hovedstokk|hovedpumpe|hovedkurs", t)), len(s.k))
    return max((s for s in l_ if s.kode != "3103"), key=vekt, default=l_[0])


KILDENAVN = {"IK": "Varmepumpe", "IE": "El.kjel", "IP": "Gasskjel", "IF": "Biokjel", "IB": "Oljekjel", "IO": "Kjel", "LB": "Tørrkjøler"}
_BRONN = re.compile(r"brønn|kollektor|sjøvann|energiopptak")
_PRIM = re.compile(r"primær|fjernvarme|(fra|mot|til) bygg|(tur|retur) bygg \w\b", re.I)


def _hel(s: System, k: K) -> K:
    """A component with all its points, wherever under its system they are."""
    andre = [q for q in s.k.values() if q is not k and q.komp == k.komp]
    if not andre:
        return k
    ny = copy.copy(k)
    ny.punkter = dict(k.punkter)
    for q in andre:
        for n, p in q.punkter.items():
            ny.punkter.setdefault(n, p)
    ny.deler = {id(k), *map(id, andre)}
    return ny


class Stokk:
    """The common part: what comes in, what is made here, and what goes out on the pipes."""

    def __init__(self, klynge: list[System], s: System, kurser_: list[Kurs]):
        tatt = {id(k) for q in kurser_ for k in (q.tur, q.ret, q.pumpe, q.ventil, q.oe) if k}
        fri = [k for _, k in sorted(s.k.items()) if id(k) not in tatt]
        rt = lambda u: [k for k in fri if k.under == u and k.komp.startswith("RTB") and k.maalt()]
        self.kilder = []                                        # a source under two sub numbers is one source
        for k in sorted((k for k in fri if k.a in KILDENAVN and k.p("S", "D", "A", "C", "KMD", "D1", "S1")), key=lambda k: -len(k.punkter)):
            if not any(q.a == k.a and q.nn == k.nn for q in self.kilder):
                self.kilder.append(_hel(s, k))
        self.kilder.sort(key=lambda k: (k.a, k.nn))
        self.vp = [k for k in self.kilder if k.a in ("IK", "LB")]
        self.kjeler = [k for k in self.kilder if k not in self.vp]
        ta = lambda l_, m: next((k for k in l_ if m(k)), None)
        self.btur, self.bret = ta(rt("04"), lambda k: _BRONN.search(k.tekst)), ta(rt("05"), lambda k: _BRONN.search(k.tekst))
        self.tank = ta(rt("04") + rt("05"), lambda k: re.search(r"akk?um|tank|buffer", k.tekst))
        self.kjeltur = ta(rt("04"), lambda k: self.kjeler and re.search(r"kjel", k.tekst) and "etter" not in k.tekst)
        opptatt = lambda: [self.btur, self.bret, self.tank, self.kjeltur]
        prim = lambda k: k not in opptatt() and _PRIM.search(k.tekst) and not re.search(r"hovedstokk (?!mot|fra)", k.tekst)
        self.ptur, self.pret = ta(rt("04"), prim), ta(rt("05"), prim)
        self.veksler = ta(fri, lambda k: k.komp.startswith("LV"))
        ventiler = [k for k in fri if k.a == "SB" and k.komp[2:3] == "B"]
        self.pventil = ta(ventiler, lambda k: re.search(r"primær|fjernvarme|hoved", k.tekst)) or (ventiler[0] if ventiler and not self.kjeler else None)
        self.kjelventiler = [k for k in ventiler if k is not self.pventil][:2] if self.kjeler else []
        self.har_veksler = bool(self.veksler or not self.kilder and not self.tank and (self.ptur or self.pret or self.pventil and re.search(r"primær|fjernvarme", self.pventil.tekst)))
        resten = lambda u: sorted((k for k in rt(u) if k not in (*opptatt(), self.ptur, self.pret)), key=lambda k: ("hoved" not in k.tekst, k.nn))
        self.tur, self.ret = resten("04"), resten("05")
        # the sensor before the boiler, when there is one after it as well
        self.foer = next((k for k in self.tur if "etter" not in k.tekst), None) if self.kjeler and len(self.tur) > 1 else None
        if self.foer:
            self.tur.remove(self.foer)
        pumper = [k for k in fri if k.komp.startswith("JPA") and len(k.komp) == 5 and k.p("S", "D", "A", "C", "KMD")]
        self.kjelpumpe = ta(pumper, lambda k: self.kjeler and re.search(r"kjel", k.tekst))
        self.pumper = [k for k in pumper if k is not self.kjelpumpe and not re.search(r"påfyll|vvc|sirkulasjon tapp", k.tekst)][:2]
        oe = sorted((k for k in fri if k.a == "OE" and k.maalt()), key=lambda k: ("hoved" not in k.tekst, k.nn, -len(k.punkter)))
        andre = [k for q in klynge if q is not s and q.kode != "3103" for _, k in sorted(q.k.items()) if k.a == "OE" and k.maalt() and id(k) not in tatt]
        self.oe = oe[0] if oe else andre[0] if andre else None
        self.dp = ta(fri, lambda k: k.under in ("00", "04") and k.komp.startswith(("RDB", "RPB")) and k.maalt())
        self.trykk = ta(fri, lambda k: k is not self.dp and k.komp.startswith(("RDB", "RPB")) and k.maalt())
        alle = self.tur + ([self.foer] if self.foer else [])
        self.regulert = next((k for k in alle if k.p("SPK", "SP", "K_X1")), None) or (alle[0] if alle else None)
        self.teknisk = ta(fri, lambda k: k.under == "01" and k.komp.startswith("RT") and k.maalt())

    def fra(self) -> str:
        """Where the water comes from, in the words of the sensor."""
        t = " ".join(p.beskr for k in (self.ptur, self.pret, self.pventil, self.oe) if k for p in k.punkter.values())
        if m := re.search(r"(?:fra|mot|tur|retur|til) bygg (\w{1,3})\b", t, re.I):
            return f"Fra Bygg {m[1].upper()}"
        return "Fjernvarme" if re.search("fjernvarme", t, re.I) else "Primærside"


# --------------------------------------------------------------------------- the picture
V = lambda n: "3200/-/" + n


def vann(klynge: list[System], h: System, an: Anlegg, ute: K | None, base: str) -> tuple[Side, list[Kurs], list[K]]:
    """The whole picture, put together from left to right. Every part returns where the next one may begin."""
    ks = kursene(klynge, h)
    tapp = [s for s in klynge if s.kode == "3103"]
    # the parts of a meter lie under several sub numbers, and are one meter
    ikke_vist = lambda side: [k for s in klynge for k in s.k.values() if k.maalt() and id(k) not in side.brukt and not (k.a == "OE" and any(q.komp == k.komp and id(q) in side.brukt for q in s.k.values()))]
    st = Stokk(klynge, h, ks)
    side = Side("varme", base)
    side.tom()
    side.hoved, side.x0, side.inn, side.tankx = h, None, False, None
    for e in side.rot.iter("BorderPane"):                        # dark pipes on a light ground, as in the largest of the templates
        if e.get("fill") == "#d6d6d6":
            e.set("fill", "#f9f9f9")
    if ute:
        side.legg(kloss("varme", 10, 10, 120, 80), {"ute": ute})
    x = _inn(side, st)
    x = _varmepumper(side, st, x)
    side.tankvalg = tankvalg(h, st, an.spec.get("valg") or {})
    x = _tank(side, st, x, side.tankvalg["hvor"] if side.tankvalg else "mellom")
    x = _kjeler(side, st, x, _effekt(an, h))
    x = _stokk(side, st, x)
    if st.teknisk:
        side.legg([inkl("sensor/analog/wall_right.px", 10, 625, 110, 70, slotPath="mal:t")], {"t": st.teknisk})
        side.lerret.append(_etikett("Teknisk rom", 10, 612, 100))
    grense = x + 20.0
    if len({q.s.nr for q in ks}) > 1:
        x += 70                                                  # room for the line between the parts
    if len({q.s.nr for q in ks}) > 1:                           # the systems of their own first, what the main one feeds itself after them
        ks = [q for q in ks if q.s is not h] + [q for q in ks if q.s is h]
    ror = _kursene(side, ks, h, x, an.spec.get("valg") or {})
    if tapp:
        _tappevann(side, tapp[0], ror + 200 if ks else x + 60)
    slutt = _hovedror(side, x)
    for e in side.lerret:                                      # round ends, so a corner is a corner
        if e.tag == "Line" and e.get("stroke") in ("grey", "darkGrey"):
            e.set("pen", "3.0 capRound joinRound")
    _overskrifter(side, ks, h, grense)
    _piler(side, slutt)
    rest = [k for k in ikke_vist(side) if k.a in ("RT", "RP", "RD", "RF", "RH", "OE", "RY")]
    for k in list(rest):                                       # what no part has a place for gets one on the pipe it sits on
        if k.a in ("RT", "RP") and k.under in ("04", "05") and k.komp[2:3] == "B" and not any(k in s.k.values() for s in tapp) and (p := _ledig(side, k.under == "05", slutt)):
            side.legg([inkl("sensor/analog/up.px" if k.under == "04" else "sensor/analog/down.px", p, 410 if k.under == "04" else 580, 80, 100, slotPath="mal:x")], {"x": k})
            rest.remove(k)
    b_ = [boks(e) for e in side.lerret if boks(e) and e.tag != "WebWidget"]
    side.lerret.set("viewSize", f"{max(1700.0, max(b[2] for b in b_) + 20):.1f},{max(700.0, max(b[3] for b in b_) + 10):.1f}")
    # the meters have a page of their own
    return side, ks, [k for k in rest if not (k.a == "OE" or k.a == "RF" and any(k in s.k.values() for s in tapp))]


def _hovedror(side: Side, x: float) -> float:
    """The supply and the return through all of it. Each begins and ends where something is joined to it, and not a
    bit further. Where nothing is, an arrow says that it goes on."""
    c, slutt = side.lerret, 0.0
    for y, retur in ((YT, False), (YR, True)):
        paa = sorted(boks(e)[0] for e in c if e.tag == "Line" and boks(e)[0] == boks(e)[2] and (e.get("stroke") == "darkGrey") == retur and e.get("stroke") != "silver" and y in (boks(e)[1], boks(e)[3]))
        fra = side.x0 if side.x0 is not None and side.inn else paa[0] if paa else 80.0
        if side.tankx is not None and not side.inn:                                  # it leaves the store, when the store is first
            fra = min(fra, side.tankx)
        til = paa[-1] if paa and paa[-1] > x else x + 40.0
        if not (paa and paa[-1] > x):
            c.append(_pil("left" if retur else "right", til + 12, y))
        if not side.inn and not paa:
            c.append(_pil("left" if retur else "right", fra - 12, y))
        c.append(linje(fra, y, til, y, retur))
        slutt = max(slutt, til)
    return slutt


def _etikett(tekst: str, x: float, y: float, b: float, fet: bool = False) -> ET.Element:
    """A word in the picture, in the type of the template."""
    e = copy.deepcopy(next(e for e in _lerret(_mal("varme")) if e.get("text") == ("320.05" if fet else "VVX")))
    e.set("text", tekst)
    e.set("layout", f"{x:.1f},{y:.1f},{b:.1f},{30.0 if fet else 20.0 * (1 + tekst.count(chr(10))):.1f}")
    return e


def _pil(retn: str, x: float, y: float) -> ET.Element:
    """The arrow head of the template, with its middle at a point."""
    e = copy.deepcopy(next(e for e in _lerret(_mal("varme")) if e.tag == "Picture" and "arrow/" in (e.get("image") or "")))
    e.set("image", f"{MOD}symbols/arrow/simple_{retn}_black.svg")
    e.set("layout", f"{x - 7.5:.1f},{y - 7.5:.1f},15.0,15.0")
    return e


def _inn(side: Side, st: Stokk) -> float:
    """What comes from outside: through an exchanger, or straight in on the pipes."""
    if st.har_veksler:
        side.legg(kloss("varme", 0, 400, 420, 680), {V("04/RTB04"): st.ptur, V("05/RTB03"): st.pret, V("05/SBB01"): st.pventil, V("04/RTB00"): st.regulert, V("05/OEA01"): st.oe})
        st.oe = None
    elif st.ptur or st.pret or not st.kilder:
        side.legg([e for e in kloss("varme_kilder", 0, 400, 190, 680) if "RTB02" not in (e.get("variables") or "")], {V("04/RTB01"): st.ptur, V("05/RTB01"): st.pret})
    else:
        return 60.0
    side.x0, side.inn = 50.0 if st.har_veksler else 65.0, True
    for e in side.lerret.iter("Label"):
        if e.get("text") == "Fra Bygg B":
            e.set("text", st.fra())
    return 420.0 if st.har_veksler else 190.0


def _varmepumper(side: Side, st: Stokk, x: float) -> float:
    """The heat pumps side by side over the pipes. What they take the heat from comes in on top, and the heat goes out
    below: down to the supply, and up again from the return."""
    if not st.vp:
        return x
    c = side.lerret
    y1, y2 = 150.0, 220.0                                       # the pipes of the wells, as far apart as the two below
    bronn = bool(st.btur or st.bret)
    x0 = max(x + 10, 230.0 if bronn else 80.0)
    for i, k in enumerate(st.vp):
        bx = x0 + i * 170
        xt, xr = bx + 20, bx + 90
        side.legg(_vp(side, k), {V("04/IKZ01"): k, "vp": k}, bx - 210, 270 - 715)
        c.append(linje(xt, 400, xt, YT, False))
        c.append(linje(xr, 400, xr, YT - 5, True))
        c.append(linje(xr, YT + 5, xr, YR, True))
        c.append(_pil("down", xt, 455))
        c.append(_pil("up", xr, 455))
        if bronn:
            c.append(linje(xt, y1, xt, y2 - 5, False))
            c.append(linje(xt, y2 + 5, xt, 270, False))
            c.append(linje(xr, y2, xr, 270, True))
    if bronn:
        siste = x0 + (len(st.vp) - 1) * 170
        c.append(linje(65, y1, siste + 20, y1, False))
        c.append(linje(65, y2, siste + 90, y2, True))
        c.append(_pil("right", 52, y1))
        c.append(_pil("left", 52, y2))
        c.append(_etikett("Fra brønn", 5, 175, 80))
        side.legg([inkl("sensor/analog/up.px", 130, y1 - 100, 80, 100, slotPath="mal:t"), inkl("sensor/analog/down.px", 130, y2, 80, 100, slotPath="mal:r")], {"t": st.btur, "r": st.bret})
    return x0 + len(st.vp) * 170 - 30


def _vp(side: Side, k: K) -> list[ET.Element]:
    """The box of a heat pump in the template, with the name and the kind of the one that stands here."""
    ut = kloss("varme_sentral", 205, 710, 325, 850)
    for e in ut:
        t = e.get("text") or ""
        if re.fullmatch(r"IK\d+", t):
            e.set("text", k.navn)
        elif t == "Varmepumpe":
            e.set("text", "Kjølemaskin" if side.hoved.kode == "3500" and k.a == "IK" else KILDENAVN[k.a])
        elif "tank/horizontal_rounded" in (e.get("image") or ""):
            e.set("image", MOD + "symbols/heat/boiler.svg")
            e.set("scale", "fit")
        for b in e.iter():                                      # what the box opens is the one it shows
            if (b.get("ord") or "").startswith("mal:annet") or b.get("ord") == "mal:nabosystem":
                b.set("ord", "mal:vp")
    return ut


def _bilder(e: ET.Element) -> str:
    """Every image an element can show."""
    return " ".join((z.get("image") or "") + (z.get("value") or "") for z in e.iter())


def tankvalg(h: System, st: Stokk, valg: dict) -> dict | None:
    """Where the store stands: across both pipes, or on one of them. The words of its sensors say it now and then, and the
    person always knows."""
    if not st.tank:
        return None
    id_ = f"sb|{h.bygg}|{h.id}|tank"
    egen = ((valg.get("sys") or {}).get(id_) or {}).get("tank")
    egen = egen if egen in ("mellom", "tur", "retur") else ""
    sagt = re.search(r"(?:akk?um\w*|tank|buffer\w*)\W+(?:på |i )(tur|retur)\b", st.tank.tekst)
    return {"slag": "tank", "id": id_, "nr": h.id, "navn": "Akkumulatortank", "hvor": egen or (sagt[1] if sagt else "mellom"), "sikker": bool(egen or sagt), "kald": h.kode in ("3500", "3700")}


def _tank(side: Side, st: Stokk, x: float, hvor: str = "mellom") -> float:
    """The store: standing across both pipes, or with the one it is on running through it and the other one going clear."""
    if not st.tank:
        return x
    deler, dy = [e for e in kloss("varme_kilder", 255, 395, 345, 600) if e.tag != "Line"], {"tur": -45.0, "retur": 45.0}.get(hvor, 0.0)
    deler.sort(key=lambda e: "Tank" in (e.get("text") or ""))              # its name on top of it: the template has it behind
    for e in deler:
        if "Tank" in (e.get("text") or ""):                     # between the outlets, or on the side of the pipe where there is room
            y = {"tur": 456.0, "retur": 600.0}.get(hvor, 527.0) - dy
            e.set("layout", f"275.0,{y:.1f},60.0,36.0")
            e.set("halign", "center")
        elif dy and "rounded_outlets" in (e.get("image") or ""):
            e.set("image", e.get("image").replace("_outlets", ""))
        elif hvor == "retur" and e.tag == "PxInclude":          # the supply passes over it, so its sensor hangs below
            e.set("ord", e.get("ord").replace("/analog/up.px", "/analog/down.px"))
            flytt(e, 0, 600.0 - boks(e)[1])
    side.legg(deler, {V("04/RTB02"): st.tank}, x - 235, dy)
    side.tankx = x + 65.0 if hvor == "mellom" else x - 10.0
    return x + 130


def _effekt(an: Anlegg, h: System):
    """What the electric boiler draws, when the meter in the switchboard says it is for the boiler."""
    alle = [k for q in an.systemer.values() if q.bygg == h.bygg and q.kode[:2] in ("43", "44", "46") for k in q.k.values() if k.a == "OE" and re.search(r"el-?\s?kjel", k.tekst)]
    return next((p for k in alle if (p := k.p("W", "kW", "KW", "MV2"))), None)


def _service(h: System, k: K):
    """The service switch of a pump: the one that names it."""
    alle = [q for q in h.k.values() if q.a == "XS" and (k.navn.lower() in q.tekst or re.search(rf"\bjp ?\d?{k.nn}\b", q.tekst))]
    alle = alle or [q for q in h.k.values() if q.a == "XS" and "pumpe" in q.tekst and sum(1 for z in h.k.values() if z.a == "JP") == 1]
    return next((p for q in alle if (p := q.p("D1", "D", "A", "S", "D2"))), None)


def _kjeler(side: Side, st: Stokk, x: float, effekt=None) -> float:
    """The boilers, over the supply. One with a pump and valves of its own takes water off the supply and puts it back,
    with the valve between the two that sends it that way."""
    if st.foer:
        side.legg([inkl("sensor/analog/up.px", x, 410, 80, 100, slotPath="mal:t")], {"t": st.foer})
        x += 80
    for i, k in enumerate(st.kjeler):
        egne = [st.kjelpumpe, *st.kjelventiler, st.kjeltur] if i == 0 else []
        box = [e for e in kloss("varme_kilder", 500, 355, 590, 530)]
        for e in box:
            if e.get("text") == "IE01":
                e.set("text", k.navn)
            for z in e.iter() if k.a != "IE" else ():           # the box without the flash on it
                for a in ("value", "image"):
                    if "electric_boiler" in (z.get(a) or ""):
                        z.set(a, MOD + "symbols/heat/boiler.svg")
        r = {V("04/IEZ01"): k, V("05/IEZ01"): k, "annet": (effekt if k.a == "IE" else None) or k.p("C", "MV")}
        navn = _etikett(KILDENAVN[k.a], 495, 338, 100)
        if not any(egne) and not (side.inn or st.vp or st.tank):   # the only thing that makes heat: out on the supply, in from the return
            side.legg([e for e in box if e.tag != "Line" and "valve/manual" not in _bilder(e)] + [navn], r, x - 495)
            side.lerret.extend([linje(x + 25, 456, x + 25, YT, False), linje(x + 75, 456, x + 75, YT - 5, True), linje(x + 75, YT + 5, x + 75, YR, True)])
            x += 130
            continue
        if not any(egne):                                       # on the supply, for the cold days
            for e in box:
                if e.get("stroke") == "darkGrey":               # hot water goes in and hotter comes out: it is supply all the way
                    e.set("stroke", "grey")
            side.legg(box + [navn], r, x - 495)
            x += 130
            continue
        xl, xr = x + 110, x + 174
        midt = (xl + xr) / 2
        side.legg([e for e in box if e.tag != "Line" and "valve/manual" not in _bilder(e)] + [navn], r, midt - 544.5, -170)
        side.lerret.append(linje(xl, 286, xl, YT, False))
        side.lerret.append(linje(xr, 286, xr, YT, False))
        v1, v2 = (st.kjelventiler + [None, None])[:2]
        side.legg([inkl("pump/JP_up_left.px", xl - 100, 315, 120, 60, slotPath="mal:p", slotPathXS=""), inkl("valve/analog/2_vert_left.px", xl - 100, 395, 110, 60, slotPath="mal:v1", slotPathUK=""), inkl("valve/analog/2_hori_up.px", midt - 40, 440, 80, 90, slotPath="mal:v2", slotPathUK=""),
                   inkl("sensor/analog/right.px", xr, 330, 110, 80, slotPath="mal:t")], {"p": st.kjelpumpe, "v1": v1, "v2": v2, "t": st.kjeltur})
        side.lerret.append(_pil("down", xr, 440))
        x += 290 if st.kjeltur else 210
    return x


def _stokk(side: Side, st: Stokk, x: float) -> float:
    """The pumps for all of it, the meter, the sensors, the expansion and the pressure across the pipes."""
    if len(st.pumper) == 1:
        side.legg(kloss("varme", 420, 450, 500, 530), {V("04/JPA01"): st.pumper[0]}, x - 420)
        x += 80
    elif st.pumper:
        side.legg(kloss("varme_kilder", 830, 440, 910, 580), {V("04/JPA01"): st.pumper[0], V("04/JPA02"): st.pumper[1], V("00/XSD01/D1"): _service(side.hoved, st.pumper[0]), V("00/XSD01/D2"): _service(side.hoved, st.pumper[1])}, x - 830)
        x += 90
    if st.oe:
        side.legg(kloss("varme_kilder", 660, 460, 820, 630), {V("04/OEA01"): st.oe}, x - 660)
        x += 160
    tur, ret = list(st.tur), list(st.ret)
    if st.regulert in tur:                                      # the one that is regulated first, beside the pump
        tur.insert(0, tur.pop(tur.index(st.regulert)))
    while tur or ret:
        side.legg(kloss("varme", 500, 409, 580, 680), {V("04/RTB00"): tur.pop(0) if tur else None, V("05/RTB02"): ret.pop(0) if ret else None}, x - 500)
        x += 80
    if st.trykk:
        x += 30
        side.legg([e for e in kloss("varme_kilder", 390, 580, 540, 730) if e.tag != "PxInclude" or "RDB01" in (e.get("variables") or "")], {V("05/RDB01"): st.trykk}, x - 440)
        if not any(e.tag == "Line" and boks(e)[1] == YR and boks(e)[3] > 680 for e in side.lerret):
            side.lerret.append(linje(x + 60, YR, x + 60, 710, False))
        x += 90
    else:
        side.legg(kloss("varme", 560, 360, 640, 510), {}, x - 580)
        x += 60
    if st.dp:
        side.legg(kloss("varme_kilder", 920, 510, 1010, 580), {V("04/RDB01"): st.dp}, x - 920)
        x += 90
    return x


def _slik(deler: list[ET.Element], q: Kurs, kob: dict) -> list[ET.Element]:
    """The parts of the template's circuit, piped as this one is: the valve and the pump on their pipe, and the line between
    the pipes where it belongs."""
    ut = []
    for e in deler:
        inc = e.get("ord") or ""
        if "/valve/" in inc and q.ventil:
            fil, x = {("3", "tur"): ("3_up_left", 619.0), ("3", "retur"): ("3_down_right", 770.0)}.get((kob["ventil"], kob["side"])) or (("2_vert_left", 620.0) if kob["side"] == "tur" else ("2_vert_right", 775.0))
            e.set("ord", re.sub(r"/valve/.*$", f"/valve/analog/{fil}.px", inc))
            e.set("layout", f"{x:.1f},340.0,{120 if kob['ventil'] == '3' else 110}.0,60.0")
        elif "/pump/" in inc and q.pumpe and kob["pumpested"] == "retur":
            e.set("ord", re.sub(r"/pump/.*$", "/pump/JP_down_right.px", inc))
            e.set("layout", "771.0,240.0,120.0,60.0")
        elif e.tag == "Line" and boks(e)[1] == boks(e)[3]:
            y = 370.0 if q.ventil and kob["ventil"] == "3" else 330.0 if q.pumpe else 430.0
            if q.ventil and kob["ventil"] == "2":
                continue
            e.set("geom", f"790.0,{y:.1f} 720.0,{y:.1f}")
        ut.append(e)
    return ut


def _kursene(side: Side, ks: list[Kurs], h: System, x: float, valg: dict) -> float:
    """The circuits, one after the other. Returns where the supply pipe of the last one stands."""
    ror = x + 80 - 290.0
    for i, q in enumerate(ks):
        venstre = bool(q.tur or q.ventil or q.pumpe or q.oe)
        ror += 340 if i == 0 and q.oe else 300 if q.oe else 290 if i == 0 or venstre else 260
        ror += 60 if i and q.s is not ks[i - 1].s else 0        # room for a line between two systems
        r = {V("04/RTB02"): q.tur, V("05/RTB00"): q.ret, V("04/JPA02"): q.pumpe, V("04/SBB02"): q.ventil}
        deler = kloss("varme", 610, 60, 900, 580)
        if not q.ventil and not (q.pumpe and q.tur):            # nothing to mix with
            deler = [e for e in deler if not (e.tag == "Line" and boks(e)[1] == boks(e)[3])]
        foer = len(side.lerret)
        side.legg(_slik(deler, q, koblet(q, valg)), r, ror - 720)
        for e in list(side.lerret)[foer:]:
            if e.get("text") == "Varmekurs Radiatorer":
                e.set("text", q.navn[0] if q.ordet == "bygg" or not (q.ordet or q.nr >= 0) else f"{'Varmekurs' if h.kode != '3500' else 'Kjølekurs'} {q.navn[0]}")
        if q.oe:
            side.legg(kloss("varme_kilder", 1240, 410, 1530, 500), {V("04/OEA03"): q.oe}, ror - 1370)
    return ror


def _turror(side: Side) -> list[float]:
    return sorted(boks(e)[0] for e in side.lerret if e.tag == "Line" and e.get("stroke") == "grey" and boks(e)[1] == 120 and boks(e)[3] == YT and boks(e)[0] == boks(e)[2])


def _overskrifter(side: Side, ks: list[Kurs], h: System, grense: float) -> None:
    """The numbers of the systems, each over its own part, with a dashed line between the parts."""
    if not ks:
        return
    ror = _turror(side)[:len(ks)]
    if len({q.s.nr for q in ks}) < 2:                           # one system: its number over its circuits, as in the template
        x = ror[min(1, len(ror) - 1)] - 25 if len(ks) <= 3 else (ror[0] + ror[-1]) / 2 - 20
        side.lerret.append(_etikett(kort_nr(ks[0].s), x, 10, 110, True))
        return
    grupper: list[list] = []
    for q, x in zip(ks, ror):
        if grupper and grupper[-1][0] is q.s:
            grupper[-1][2] = x
        else:
            grupper.append([q.s, x, x])
    for s, a, b in grupper:
        side.lerret.append(_etikett(kort_nr(s), (a + b) / 2 - 20, 10, 110, True))
    for _, a, _ in grupper[1:]:
        _strek(side, a - 140)
    midt = max((130 + grense) / 2, 260.0)
    side.lerret.append(_etikett(kort_nr(h), midt - 55, 10, 110, True))
    side.lerret.append(_etikett("Hovedanlegg", midt - 60, 40, 120))
    _strek(side, grense)


def _strek(side: Side, x: float) -> None:
    e = copy.deepcopy(next(e for e in _lerret(_mal("varme")) if e.get("stroke") == "silver"))
    e.set("geom", f"{x:.1f},670.0 {x:.1f},20.0")
    side.lerret.append(e)


def _piler(side: Side, slutt: float) -> None:
    """Which way it goes, where the pipes run free: before the first circuit and between the others."""
    ror = _turror(side)
    # an arrow head has to stand on bare pipe, or it is one more thing in the way
    for y, retn, y0, y1 in ((YT, "right", 495, 525), (YR, "left", 565, 595)):
        hoved_ = next((boks(e) for e in side.lerret if e.tag == "Line" and boks(e)[1] == boks(e)[3] == y), (0, 0, 0, 0))
        opptatt = [b for e in side.lerret if e.tag != "WebWidget" and (b := boks(e)) and b[3] > y0 and b[1] < y1 and not (e.tag == "Line" and b[1] == b[3] == y)]
        for a, b in zip([(ror[0] if ror else slutt) - 190, *ror], [*ror, slutt]):
            fri = next((x for x in (a + (b - a) * f for f in (0.62, 0.7, 0.5, 0.8, 0.4, 0.3)) if not any(o[0] < x + 14 and o[2] > x - 14 for o in opptatt)), None)
            if fri and hoved_[0] + 20 < fri < hoved_[2] - 20:
                side.lerret.append(_pil(retn, fri, y))


def _tappevann(side: Side, s: System, x: float) -> None:
    """The hot water, to the right of a dashed line. With circulation or a meter it is the larger of the two there is."""
    g = lambda n, *h: next((k for q in h for (u, c), k in sorted(s.k.items()) if re.fullmatch(q, f"{u}/{c}") and (not n or re.search(n, k.tekst))), None)
    vvc, oe, rf = g("", r"0[45]/JPA\d+"), g("", r"0\d/OEA\d+"), g("", r"0\d/RFB\d+")
    _strek(side, x)
    if not (vvc or oe):
        dx = x - 1440
        side.legg([e for e in kloss("varme", 1440, 0, 1700, 670) if e.get("stroke") != "silver"], {"3103/-/04/RTB03": g(r"vvb(?!.*retur)|bereder", r"04/RTB\d+") or g("", r"04/RTB\d+"), "3103/-/05/RTB00": g("", r"05/RTB\d+"), "3103/-/04/RFB01": rf}, dx)
        for e in side.lerret:
            if e.get("text") == "310.05":
                e.set("text", kort_nr(s))
            if e.get("text") == "KV":
                flytt(e, 0, 22)
                side.lerret.append(_pil("up", boks(e)[0] + 15, 513))
        return
    dx, dy = x - 27 + 50, 90.0                                 # ninety down, so its pipes end where those of the circuits do
    tatt: set[int] = set()

    def en(*valg: tuple[str, str]) -> K | None:
        k = next((k for n, m in valg for (u, c), k in sorted(s.k.items()) if id(k) not in tatt and re.fullmatch(m, f"{u}/{c}") and k.maalt() and (not n or re.search(n, k.tekst))), None)
        tatt.add(id(k))
        return k
    r = {"3103/-/04/RTB03": en((r"(?<!inn til )(?<!inn )vvb|bereder", r"04/RTB\d+"), ("", r"04/RTB03")), "3103/-/05/RTB02": en((r"vvc|sirk", r"05/RTB\d+"), ("", r"05/RTB02")), "3103/-/04/RTB01": en((r"\binn", r"04/RTB\d+"), ("", r"04/RTB01")), "3103/-/05/RTB01": en((r"tank|akk|fra vvb", r"05/RTB\d+"), ("", r"05/RTB0[01]")),
         "3103/-/04/RTB04": en((r"tappevann|ut\b", r"04/RTB\d+"), ("", r"04/RTB\d+")), "3103/-/04/JPA01": vvc, "3103/-/00/XSA001/A": _service(s, vvc) if vvc else None, "3103/-/00/OEA01": oe}
    c = side.lerret
    side.legg([e for e in kloss("varme_kilder", 27, 0, 500, 402) if e.tag not in ("Line", "Picture") and "ute" not in (e.get("variables") or "") and (e.get("text") or "") not in ("310.01", "Sanitæranlegg")], r, dx, dy)
    for x1, y1, x2, y2, ret in ((155, 120, 155, 230, True), (165, 270, 435, 270, False), (165, 315, 270.5, 315, False), (270.5, 315, 270.5, YT, False), (165, 245, 340, 245, True), (340, 245, 340, 265, True), (340, 275, 340, YT - 5, True), (340, YT + 5, 340, YR, True)):
        c.append(linje(x1 + dx, y1, x2 + dx, y2, ret))
    c.append(_pil("down", 155 + dx, 107))
    c.append(_etikett("VVC", 135 + dx, 70, 40))
    c.append(_pil("right", 450 + dx, 270))
    c.append(_etikett("VV", 460 + dx, 260, 30))
    c.append(_etikett(kort_nr(s), 255 + dx, 10, 110, True))
    c.append(_etikett("Sanitæranlegg", 250 + dx, 40, 120))
    if rf:                                                      # the cold water comes in at the bottom, through its meter
        c.append(linje(40 + dx, 355, 165 + dx, 355, True))
        c.append(linje(165 + dx, 333, 165 + dx, 355, True))
        c.append(_pil("right", 27 + dx, 355))
        c.append(_etikett("KV", 8 + dx, 362, 40))
        side.legg([inkl("watermeter/RF_hori_down.px", 55, 344, 80, 90, slotPath="mal:rf")], {"rf": rf}, dx)


def _ledig(side: Side, nede: bool, slutt: float) -> float | None:
    """A free place along the pipe, eighty wide."""
    y0, y1 = (581, 680) if nede else (420, 508)
    opptatt = [b for e in side.lerret if (b := boks(e)) and b[3] > y0 and b[1] < y1]
    fra = min((boks(e)[0] for e in side.lerret if e.tag == "Line" and boks(e)[1] == boks(e)[3] == (YR if nede else YT)), default=0.0)
    x = max(130.0, fra + 20)
    while x + 80 < slutt:
        if not any(b[0] < x + 74 and b[2] > x + 6 for b in opptatt):
            return x
        x += 10
    return None


# --------------------------------------------------------------------------- the cards under the picture
def _vannkort(side: Side, ks: list[Kurs], hoved: System, klynge: list[System], spec: dict) -> None:
    """The cards, the time programs and the logs, one for each thing that has it."""
    v = Side("varme", hoved.base)
    nr = kort_nr(hoved)
    kort = _mellom(v, "Betjening", "Tidprogram")
    drift, komp = kort[0], kort[1]
    nye = []
    if (p := felles_p(hoved, r"00//KMD", r"systemvender|driftsvender")) and side.fyll(d := copy.deepcopy(drift), {"3200/-/00/Diverse/KMD": p}):
        nye.append(d)
    st = Stokk(klynge, hoved, ks)
    regulerte = ([("Hovedstokk", st.regulert, hoved)] if st.regulert else []) + [(q.navn[1], q.tur, q.s) for q in ks if q.tur]
    for navn, k, s in regulerte:
        if k.p("SPK", "SPA", "SP_Akt"):
            d = copy.deepcopy(komp)
            if side.fyll(d, {"3200/-/04/RTB00": k}):
                _skriv(d, " - Hovedstokk", f"{kort_nr(s)} - {navn}")
                nye.append(d)
        elif k.p("SP"):
            d = copy.deepcopy(komp)
            for e in d.iter("PxInclude"):
                e.set("ord", INC + "other/value_sp_80.px")
                e.set("variables", "slotPath=mal:3200/-/04/RTB00/SP")
            if side.fyll(d, {"3200/-/04/RTB00": k}):
                _skriv(d, " - Hovedstokk", f"{kort_nr(s)} - {navn}")
                _skriv(d, "Utekompensert", "Fast settpunkt")
                _skriv(d, "Kalkulert", "○ Settpunkt:")
                nye.append(d)
    c = Side("varme_kilder", hoved.base)
    elkort = next((e for e in _mellom(c, "Betjening", "Logger") if "Elkjele" in _tekst(e)), None)
    for k in st.kilder if elkort is not None else []:
        d = copy.deepcopy(elkort)
        if rader(side, d, {"3200/-/04/IEZ01": k}):
            _skriv(d, "Elkjele", f"{k.navn} {'Kjølemaskin' if hoved.kode == '3500' and k.a == 'IK' else KILDENAVN.get(k.a, '')}".strip())
            nye.append(d)
    ur = _mellom(v, "Tidprogram", "Logger")[0]
    tid = [(q.navn[2], q) for q in ks if q.tur and (q.tur.p("K_UR", "K_Offnatt", "UR") or q.s.k.get(("04", q.tur.komp + "_UR")))]
    urer = []
    lest = [nabu_ur.statsbyggs(spec, s) for s in klynge]
    if all(l_ is None for l_ in lest):
        for i, (navn, _) in enumerate(tid):
            urer.append(_ur(ur, f"{navn}-UR", i + 1))
    for u in (u for l_ in lest for u in l_ or []):
        q = next((q for q in ks if any(k and re.search(rf"(^|[_.]){k.komp}(?![A-Z0-9])", u["rest"]) for k in (q.tur, q.pumpe, q.ventil, q.ret))), None)      # the circuit whose sensor, pump or valve it is named after
        urer.append(_ur(ur, f"{q.navn[2]}-UR" if q else "Drifts-UR" if u["hva"] == "drift" else u["beskr"] or "Tids-UR", 0, side.sti(u["o"])))
    mal = _mellom(v, "Logger", "")[0]
    logger = []
    if st.regulert or st.tur:
        logger.append(_logg(side, mal, "Hovedstokk", [p for k, n in ((st.regulert or st.tur[0], ("PV", "MV")), (next((q for q in st.ret if "hoved" in q.tekst), st.ret[0] if st.ret else None), ("PV", "MV")), (st.pventil, ("C",))) if k and (p := k.p(*n))]))
    for q in ks:
        if not q.tur:
            continue
        pkt = [p for k, n in ((q.tur, ("PV", "MV")), (q.tur, ("SPK", "SPA")), (q.ventil, ("C",)), (q.ret, ("PV", "MV"))) if k and (p := k.p(*n))]
        if pkt:
            logger.append(_logg(side, mal, "Gulvvarme" if q.ordet == "gulvvarme" else q.navn[1], pkt))
    for navn, k in [("Hovedstokk", st.oe)] + [(q.navn[1], q.oe) for q in ks]:
        # the parts of a meter may lie under several sub numbers: all of it in one log
        pkt = [p for n in ("MV2", "MV5", "MV6") for q in (hoved.k.values() if k else ()) if q.komp == k.komp and (p := q.p(n))] if k else []
        if pkt:
            logger.append(_logg(side, mal, f"Energi {navn}", pkt))
    tapp = next((s for s in klynge if s.kode == "3103"), None)
    vvb = [p for (u, n), k in sorted(tapp.k.items()) for p in ([k.p("PV", "MV")] if n.startswith("RTB") else [k.p("MV_ED"), k.p("MV_EU")] if n.startswith("RFB") else []) if p] if tapp else []
    _bytt(side, "Betjening", "Tidprogram", nye)
    _bytt(side, "Tidprogram", "Logger", urer)
    _bytt(side, "Logger", "Logger", logger)
    i = next((n for n, e in enumerate(side.flyt) if _felt_her(e) and "310" in _tekst(e)), -1)
    hode = copy.deepcopy(side.flyt[i]) if i >= 0 else None
    for e in list(side.flyt)[i:] if i >= 0 else []:
        side.flyt.remove(e)
    if vvb and hode is not None:
        side.flyt.append(hode)
        side.flyt.append(_logg(side, mal, "Varmtvannsbereder", vvb[:6]))
        side.erstatt(("310.05", kort_nr(tapp)))
    side.erstatt(("320.05", nr))
