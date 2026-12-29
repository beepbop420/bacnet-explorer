"""The pages of a Statsbygg plant, made by fitting the pages of a plant that is delivered. Nothing is drawn here.

The templates are in nabu_maler/statsbygg and stay on the machine. In them every path is a role: mal:3200/-/04/RTB02/PV
is the value of a sensor in the system the picture belongs to. This module says which component in the plant at hand has
which role, takes out what the plant has not got, repeats the circuits it has more of, and moves the rest along. A
source, a tank or a coil the first template lacks is cut out of the template that has it, with its own pipes.

The plant the templates come from gets its own pages back, element by element: that is the test of the whole module."""
from __future__ import annotations

import copy
import functools
import posixpath
import re
import xml.etree.ElementTree as ET
from pathlib import Path

import nabu_kilder
import nabu_ur
from nabu_sbanlegg import Anlegg, K, P, System, gjenvinner

MAPPE = next((m / "statsbygg" for m in nabu_kilder.mal_mapper() if (m / "statsbygg" / "varme.px").is_file()), Path(__file__).with_name("nabu_maler") / "statsbygg")
MOD = "module://MODUL/"                                           # the name of the module is put in when a page is written
INC = MOD + "px/statsbygg/include/"
UR = "neql:traverse n:child-> where n:ur{}|single:|slot:"
ALIAS = {"SPK": ("SPA", "SP_Akt", "SP_AKT", "KV_SP"), "SP_Akt": ("SPK", "SPA", "SP_AKT"), "SPA": ("SPK", "SP_Akt"), "PV": ("MV", "MV1"), "MV": ("PV", "KV", "MV1"), "KV": ("MV", "PV"), "SP": ("SP1", "SP_Fast"), "C": ("MV",), "D": ("S", "D1", "S1"), "S": ("D", "S1", "D1"), "A": ("AL", "FLT", "A1")}


@functools.lru_cache(maxsize=None)
def _mal(navn: str) -> ET.Element:
    return ET.fromstring((MAPPE / f"{navn}.px").read_bytes())


def med_modul(x: str) -> str:
    return x.replace(MOD, f"module://{nabu_kilder.modulnavn()}/")


_VARIANTER: dict[str, str] = {}
_VERDI = ("PV", "MV", "KV", "MV1", "C", "S", "D", "A", "AL")


def _passende(ord_: str, inn: dict[str, K]) -> str:
    """The part of the module a component is shown with, or one like it that looks where this component has its value.
    A part that asks for MV shows neither name nor number on a sensor whose value is called PV."""
    egen = re.fullmatch(r"@Include/(water_\w+_(?:uten|navnlos))\.px", ord_)
    if not ord_.startswith(INC) and not egen:
        return ord_
    x = _smaafil(egen[1]) if egen else nabu_kilder.modul_fil(ord_.removeprefix(MOD)) or ""
    ny = f"{ord_.rsplit('/', 1)[-1][:-3]}"
    ut = x
    for var, k in inn.items():
        navn = re.findall(rf'ord="\$\({var}\)/(\w+)"[^>]*>\s*<ObjectToString name="text" format="%tfmKomponent%"', x)
        har = next((n for n in _VERDI if n in k.punkter), None)
        if navn and har and not any(n in k.punkter for n in navn):
            ut = re.sub(rf"\$\({var}\)/{navn[0]}(?=[\"|])", f"$({var})/{har}", ut)
            ny += f"_{var.removeprefix('slotPath')}{navn[0]}_{har}"
    if ut == x:
        return ord_
    _VARIANTER[ny] = ut
    return f"@Include/{ny}.px"


def _smaafil(navn: str) -> str:
    """A small part a picture brings along. The cross exchanger is the wheel of the module with other plates in it."""
    if navn in _VARIANTER:
        return _VARIANTER[navn]
    f = MAPPE / "rader" / f"{navn}.px"
    if f.is_file():
        return med_modul(f.read_text(encoding="utf-8"))
    if m := re.fullmatch(r"(water_(?:heat|cool)_2v)_uten", navn):    # a two-way valve with no bleed: the module's own always has one
        return re.sub(r'\s*<Line(?=[^>]*geom="[\d.]+,210\.0 [\d.]+,210\.0")[^>]*?(?:/>|>.*?</Line>)', "", nabu_kilder.modul_fil(f"px/statsbygg/include/coil/{m[1]}.px") or "", flags=re.S)
    if navn == "water_cool_3v_navnlos":                           # the module writes LV401 over it whatever it is called
        return (nabu_kilder.modul_fil("px/statsbygg/include/coil/water_cool_3v.px") or "").replace('text="LV401"', 'text=""')
    if navn == "inc_vb_el_C":                                   # an electric coil whose signal is called C
        return _smaafil("inc_vb_el").replace("/KV_C", "/C")
    rot = ET.fromstring((nabu_kilder.modul_fil("px/statsbygg/include/coil/vgv_rot.px") or "<px><content><CanvasPane/></content></px>").encode("utf-8"))
    c = next(rot.iter("CanvasPane"))
    for e in list(c):
        if any("heat_recovery/" in (x.get(a) or "") or "spin" in (x.get(a) or "") for x in e.iter() for a in ("image", "map", "value")):
            c.remove(e)
    strek = {"stroke": "#404040", "pen": "1.5 capRound joinRound"}
    boks_ = "M158.0,1.0 Q168.0,1.0 168.0,11.0 L168.0,309.0 Q168.0,319.0 158.0,319.0 L112.0,319.0 Q102.0,319.0 102.0,309.0 L102.0,11.0 Q102.0,1.0 112.0,1.0 Z"
    for i, e in enumerate((ET.Element("Path", {**strek, "fill": "white", "geom": boks_}), ET.Element("Line", {**strek, "geom": "105.0,4.0 165.0,316.0"}), ET.Element("Line", {**strek, "geom": "165.0,4.0 105.0,316.0"}))):
        c.insert(i, e)
    return '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n' + ET.tostring(rot, encoding="unicode")


def har_maler() -> bool:
    return all((MAPPE / f"{n}.px").is_file() for n in ("varme", "varme_kilder", "varme_sentral", "luft", "luft_kjol", "luft_el", "avtrekk", "oversikt_luft", "oversikt_bygg", "startside"))


# --------------------------------------------------------------------------- where things are, and moving them
def _tall(s: str) -> list[float]:
    return [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", s or "")]


def boks(e: ET.Element) -> tuple[float, float, float, float] | None:
    if e.get("layout"):
        t = _tall(e.get("layout"))
        return (t[0], t[1], t[0] + t[2], t[1] + t[3]) if len(t) >= 4 else None
    t = _tall(e.get("geom"))
    return (min(t[::2]), min(t[1::2]), max(t[::2]), max(t[1::2])) if len(t) >= 4 else None


def flytt(e: ET.Element, dx: float, dy: float = 0.0) -> ET.Element:
    if not (dx or dy):
        return e
    if e.get("layout"):
        t = _tall(e.get("layout"))
        if len(t) >= 4:
            e.set("layout", f"{t[0] + dx:.1f},{t[1] + dy:.1f},{t[2]:.1f},{t[3]:.1f}")
    elif e.get("geom"):
        t = _tall(e.get("geom"))
        e.set("geom", " ".join(f"{x + dx:.1f},{y + dy:.1f}" for x, y in zip(t[::2], t[1::2])))
    return e


def _lerret(rot: ET.Element) -> ET.Element:
    return max(rot.iter("CanvasPane"), key=lambda c: len(list(c)), default=rot)        # a page of tables has no picture


def kloss(mal: str, x0: float, y0: float, x1: float, y1: float) -> list[ET.Element]:
    """What stands inside a frame of a template, as copies."""
    return [copy.deepcopy(e) for e in _lerret(_mal(mal)) if (b := boks(e)) and b[0] >= x0 and b[1] >= y0 and b[2] <= x1 and b[3] <= y1 and e.tag != "WebWidget"]


def linje(x0: float, y0: float, x1: float, y1: float, retur: bool) -> ET.Element:
    """A pipe, a copy of one in the template with other ends."""
    e = copy.deepcopy(next(e for e in _lerret(_mal("varme")) if e.tag == "Line" and e.get("stroke") == ("darkGrey" if retur else "grey")))
    e.set("geom", f"{x0:.1f},{y0:.1f} {x1:.1f},{y1:.1f}")
    return e


def inkl(fil: str, x: float, y: float, b: float, h: float, **var) -> ET.Element:
    e = ET.Element("PxInclude", {"layout": f"{x:.1f},{y:.1f},{b:.1f},{h:.1f}", "ord": INC + fil, "variables": "\n".join(f"{n}={v}" for n, v in var.items())})
    return e


def _absolutt(k: K) -> str:
    return next(iter(k.punkter.values())).abs.rsplit("/", 1)[0]


def samlet(s: System, k: K | None) -> K | None:
    """A sensor with what the plant says about it under no sub number: 04/RTA04 measures, 00/RTA04 has its set point."""
    q = k and s.k.get(("00", k.komp))
    if not q or q is k:
        return k
    ny = copy.copy(k)
    ny.punkter = {**k.punkter, **{n: p for n, p in q.punkter.items() if n not in k.punkter}}
    ny.deler = {id(k), id(q)}
    return ny


class Side:
    """A page under way: a copy of a template, and the folder it is the picture of."""

    def __init__(self, mal: str, base: str):
        self.mal, self.base = mal, base
        self.rot = copy.deepcopy(_mal(mal))
        self.brukt: set[int] = set()                             # the components that ended up on it
        self.lerret = _lerret(self.rot)                          # the picture itself, also when it is empty

    @property
    def flyt(self) -> ET.Element:
        return next(self.rot.iter("FlowPane"))

    def sti(self, o: str) -> str:
        """Seen from the folder of the page, as far as the building goes. Beyond that the whole path."""
        if not o.startswith("/"):
            return o
        if o == self.base:
            return "slot:"
        if o.startswith(self.base + "/"):
            return "slot:" + o[len(self.base) + 1:]
        a, b = self.base.partition("/points/"), o.partition("/points/")
        if b[1] and a[0] == b[0] and a[2].split("/")[0] == b[2].split("/")[0]:
            return "slot:" + posixpath.relpath(o, self.base)
        return "station:|slot:" + o

    def los(self, v: str, roller: dict) -> str | None:
        """The path for a role, or None when the plant has nothing in it."""
        hode, _, hale = v.partition("|")
        hale = "|" + hale if hale else ""
        d = hode.split("/")
        if "*" in roller and not any("/".join(d[:n]) in roller for n in range(1, len(d) + 1)) and (r := roller["*"](d)):
            return self.sti(r.abs) + ("/set" if d[-1] == "set" else "") + hale if isinstance(r, P) else self.sti(_absolutt(r)) + hale
        for n in range(len(d), 0, -1):
            if "/".join(d[:n]) not in roller:
                continue
            r, rest = roller["/".join(d[:n])], d[n:]
            if r is None:
                return None
            if isinstance(r, P):
                return self.sti(r.abs) + ("/set" if rest[-1:] == ["set"] else "") + hale
            if isinstance(r, str):
                return self.sti(r) + "".join("/" + x for x in rest) + hale
            sett = rest[-1:] == ["set"]
            slot = "_".join(rest[:-1] if sett else rest)
            self.brukt |= getattr(r, "deler", {id(r)})
            if not slot:
                if "Kompensering" in hale:                      # the curve is where its points are
                    k_ = next((q for n_, q in r.punkter.items() if n_.startswith("K_X")), None)
                    return self.sti(k_.abs.rsplit("/", 1)[0]) + hale if k_ else None
                return self.sti(_absolutt(r)) + hale
            p = r.p(slot, *ALIAS.get(slot, ()))
            return self.sti(p.abs) + ("/set" if sett else "") + hale if p else None
        return None

    def fyll(self, e: ET.Element, roller: dict) -> bool:
        """Every role in an element written as a path. False when what it shows is not here: then it does not belong."""
        borte: list[tuple[ET.Element, ET.Element]] = []
        fant = 0
        for far in [e, *[x for x in e.iter() if x is not e]]:
            for s in ([far] if far is e else []) + list(far):
                for a in ("ord", "hyperlink"):
                    v = s.get(a) or ""
                    if v.startswith("mal:"):
                        ny = self.los(v[4:], roller)
                        if ny is None:
                            borte.append((far, s))
                        else:
                            s.set(a, ny)
                            fant += 1
                v = s.get("variables") or ""
                if "mal:" in v:
                    ut, treff, tapt = [], 0, 0
                    if s.tag == "PxInclude":
                        s.set("ord", _passende(s.get("ord") or "", {n: k_ for n, _, w in (q.partition("=") for q in v.split("\n")) if isinstance(k_ := roller.get(w.removeprefix("mal:")), K)}))
                    for linje_ in v.split("\n"):
                        n, _, w = linje_.partition("=")
                        if w.startswith("mal:"):
                            w = self.los(w[4:], roller)
                            treff, tapt = treff + (w is not None), tapt + (w is None)
                            if w is None and n == "slotPath" and "coil/" not in (s.get("ord") or ""):
                                treff = -99
                        ut.append(f"{n}={w or ''}")
                    if treff <= 0:
                        borte.append((far, s))
                    else:
                        fant += 1
                        s.set("variables", "\n".join(ut))
        for far, s in borte:
            if s is e or s.tag in ("BoundLabelBinding", "ValueBinding", "ActionBinding", "WbViewBinding") or not fant:
                return False
            if s in list(far):
                far.remove(s)
        return True

    def legg(self, elementer: list[ET.Element], roller: dict, dx: float = 0.0, dy: float = 0.0) -> bool:
        """Elements into the picture. True when anything with a value in it came along."""
        verdier = 0
        for e in elementer:
            har = any("mal:" in (s.get(a) or "") for s in e.iter() for a in ("ord", "hyperlink", "variables"))
            if har and not self.fyll(e, roller):
                continue
            verdier += har
            self.lerret.append(flytt(e, dx, dy))
        return verdier > 0

    def tom(self) -> None:
        """The picture emptied, and the frame of the page left as it is."""
        c = self.lerret
        for e in [x for x in c if x.tag != "WebWidget"]:
            c.remove(e)
        c.set("viewSize", c.get("viewSize"))

    def erstatt(self, *par: tuple[str, str]) -> None:
        bildet = set(self.lerret.iter())
        for e in self.rot.iter():
            if e in bildet:
                continue
            for a in ("text", "format", "value"):
                if v := e.get(a):
                    for f, t in par:
                        v = v.replace(f, t)
                    e.set(a, v)

    def xml(self) -> str:
        import nabu_modul as nm
        rot = self.rot
        c = self.lerret
        if any(e.tag == "Line" for e in c):                      # pipes behind what stands on them
            l_ = list(c)
            ror = lambda e: e.tag == "Line" and e.get("stroke") != "black"
            tegn = lambda e: e.tag == "Line" and not ror(e)      # the flash on a heater, on top of the heater
            c[:] = [e for e in l_ if e.tag == "WebWidget"] + [e for e in l_ if ror(e)] + [e for e in l_ if e.tag not in ("Line", "WebWidget")] + [e for e in l_ if tegn(e)]
        for e in rot.iter():
            for b in list(e):
                if any("mal:" in (b.get(a) or "") for a in ("ord", "hyperlink", "variables")):
                    e.remove(b)
            if (v := e.get("variables")) is not None:
                e.set("variables", "|".join(f"{n}=s:{nm._esc_var(w).replace('->', '$2d$3e')}" for n, _, w in (x.partition("=") for x in v.split("\n")) if n))
        return med_modul('<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n' + ET.tostring(rot, encoding="unicode"))


# --------------------------------------------------------------------------- the frame around the picture
def _tekst(e: ET.Element) -> str:
    return " ".join(x.get("text") or (x.get("format") or "" if x.tag == "ObjectToString" and "Logger" in (x.get("format") or "") else "") for x in e.iter()).strip()


def _felt(s: Side, tekst: str) -> int:
    """The place of a heading across the page."""
    return next((i for i, e in enumerate(s.flyt) if e.tag == "ResponsivePane" and re.match(tekst, _tekst(e).strip()) and not list(e.iter("CanvasPane"))), -1)


def _mellom(s: Side, fra: str, til: str) -> list[ET.Element]:
    a, b = _felt(s, fra), _felt(s, til) if til else -1
    alle = list(s.flyt)
    if a < 0:
        return []
    b = b if b > a else next((i for i in range(a + 1, len(alle)) if _felt_her(alle[i])), len(alle))
    return alle[a + 1:b]


def _felt_her(e: ET.Element) -> bool:
    return bool(e.tag == "ResponsivePane" and e.get("forceNewRow") == "true" and re.match(r"(Betjening|Tidprogram|Logger)", _tekst(e).strip()) and not list(e.iter("CanvasPane")))


def _bytt(s: Side, fra: str, til: str, nye: list[ET.Element]) -> None:
    """The cards of a section, and its heading along with them when there is nothing to put there."""
    i = _felt(s, fra)
    if i < 0:
        return
    for e in _mellom(s, fra, til):
        s.flyt.remove(e)
    if not nye:
        s.flyt.remove(s.flyt[i])
        return
    for n, e in enumerate(nye):
        s.flyt.insert(i + 1 + n, e)


def kort_nr(s: System) -> str:
    return f"{s.kode[:3]}.{int(s.nr):02d}" if s.nr.isdigit() and int(s.nr) < 100 else f"{s.kode[:3]}.{s.nr}"


def knapper(side: Side, s: System, an: Anlegg, foer: str, etter: str, kurve: K | None) -> None:
    """The two buttons on top and the ten below the picture. They are the same everywhere, and so are their folders."""
    roller = {"eiendommer": an.eiendommer, "oversikt": an.oversikt, "alarm": f"/Services/AlarmService/{an.alarmmappe}"}
    for e in side.flyt:
        for i in e.iter("PxInclude"):
            v = dict(x.partition("=")[::2] for x in (i.get("variables") or "").split("\n"))
            navn = (v.get("slotPath") or "").removeprefix("slot:")
            if "slotPathNav" in v:
                side.fyll(i, roller)
                continue
            if "slotPathHyperlink" not in v:
                continue
            v["slotPathHyperlink"], v["slotPathPopUp"] = {"forrigeSysBilde": (foer, ""), "nesteSysBilde": (etter, ""), "alarmOversikt": (f"station:|slot:/Services/AlarmService/{an.alarmmappe}/Alarmkonsoll|view:honAlarmConsole:HonAlarmConsole", ""), "fdvDok": ("slot:fdvDok", ""),
                                                             "uteKompKurve": ("", side.sti(_absolutt(kurve)) + "|view:Kompensering?fullScreen=true" if kurve else ""), "tidsProgram": ("", UR.format(1) + "|view:Tidkanal")}.get(navn, ("", ""))
            i.set("variables", "\n".join(f"{n}={w}" for n, w in v.items()))
        for i in e.iter("String"):                             # the notes are kept by the number of the system
            if re.fullmatch(r"\+?\d{6}=\d{3}(?:\.\d+)?", i.get("value") or "") and i.get("value") != "123456=321.123":
                i.set("value", f"{s.bygg}={s.id}")


def _skriv(e: ET.Element, inneholder: str, ny: str) -> None:
    for x in e.iter():
        if inneholder in (x.get("text") or ""):
            x.set("text", ny)
            return


def _ur(mal: ET.Element, navn: str, i: int, o: str = "") -> ET.Element:
    """A schedule: straight to it when its name is known, else by the mark their stations put on it."""
    d = copy.deepcopy(mal)
    for x in d.iter():
        if (x.get("ord") or "").startswith("mal:ur"):
            x.set("ord", o or UR.format(i) + "|view:Tidkanal")
        if x.get("text"):
            x.set("text", navn)
    return d


def _logg(side: Side, mal: ET.Element, navn: str, punkter: list[P]) -> ET.Element:
    d = copy.deepcopy(mal)
    w = next(x for x in d.iter("WebWidget") if any(b.tag == "WbViewBinding" for b in x))
    b0 = next(b for b in w if b.tag == "WbViewBinding")
    i = list(w).index(b0)
    for b in [b for b in w if b.tag == "WbViewBinding"]:
        w.remove(b)
    for n, p in enumerate(punkter):
        b = copy.deepcopy(b0)
        b.set("name", f"WbViewBinding{n or ''}")
        b.set("ord", side.sti(p.abs))
        w.insert(i + n, b)
    for x in d.iter():
        if x.tag == "BoundLabel" and x.get("text"):
            gammel = x.get("text")
            x.set("text", navn)
            for q in w.iter("String"):
                if q.get("value") == gammel or q.get("name") == "title":
                    q.set("value", navn)
    return d


def felles_p(s: System, *monstre: str) -> P | None:
    """A signal of the system by its place, 00//KMD, or by the words of its text."""
    alle = [(f"{u}/{'' if c == 'Diverse' else c}/{f}", p) for (u, c, f), p in s.felles.items()] + [(f"{u}/{c}/{f}", p) for (u, c), k in s.k.items() for f, p in k.punkter.items()]
    for m in monstre:
        for n, p in sorted(alle, key=lambda q: q[0]):
            if re.fullmatch(m, n) or "/" not in m and re.search(m, p.beskr, re.I):
                return p
    return None


def rader(side: Side, kort: ET.Element, roller: dict) -> int:
    """A card with only the lines the plant has something in. What is below a line that goes moves up."""
    c = next(kort.iter("CanvasPane"))
    ut: dict[float, list] = {}
    for e in list(c):
        b = boks(e)
        if b and e.tag != "WebWidget":
            ut.setdefault(b[1], []).append(e)
    verdi = lambda e: any("mal:" in (x.get(a) or "") for x in e.iter() for a in ("ord", "variables"))
    vekk, igjen = [], 0
    for y, l_ in sorted(ut.items()):
        med = [e for e in l_ if verdi(e)]
        ok = [side.fyll(e, roller) for e in med]
        for e, o in zip(med, ok):
            if not o:
                c.remove(e)
        if med and not any(ok):
            for e in l_:
                if e in list(c):
                    c.remove(e)
            vekk += [y] if y > 45 else []
        igjen += any(ok)
    # a heading with nothing left under it goes too
    ys = sorted({boks(e)[1] for e in c if boks(e) and e.tag != "WebWidget"})
    over = lambda y: [e for e in c if boks(e) and boks(e)[1] == y and e.tag != "WebWidget"]
    er_hode = lambda y: y > 25 and all(e.tag == "Label" and not (e.get("text") or "").startswith("○") and not list(e) for e in over(y))
    for i, y in enumerate(ys):
        if er_hode(y) and y not in (50.0,) and (i + 1 == len(ys) or er_hode(ys[i + 1])):
            for e in over(y):
                c.remove(e)
            vekk.append(y)
    if vekk:
        for e in c:
            b = boks(e)
            if b and e.tag != "WebWidget" and b[1] > 25:
                flytt(e, 0, -20.0 * sum(1 for y in vekk if y < b[1]))
    return igjen


# --------------------------------------------------------------------------- air
def _luftroller(s: System) -> dict[str, K | None]:
    """Which component stands where along the two ducts. The words first, since the numbers are used in other ways."""
    alle = [k for _, k in sorted(s.k.items())]
    tatt: set[int] = set()

    def f(u: str, a: str, ord_: str = "", ikke: str = "", krav=None, nn: range | None = None, kun: bool = False) -> K | None:
        l_ = [k for v in u.split() for k in alle if k.under == v and k.komp.startswith(tuple(a.split())) and id(k) not in tatt and (nn is None or k.nn in nn) and (not ikke or not re.search(ikke, k.tekst)) and (krav is None or krav(k))]
        k = next((k for k in l_ if ord_ and re.search(ord_, k.tekst)), None) or (None if kun else next(iter(l_), None))
        if k:
            tatt.add(id(k))
        return k
    maalt = lambda k: bool(k.maalt())
    r: dict[str, K | None] = {}
    r["vgv"] = f("00 03 04 05", "LRA LXZ", r"roter|gjenvinner|varmegjv|rotor", kun=True) or f("00", "LXZ LRA XMZ")
    r["dpvgv"] = f("00 05 04", "QDA RDA", r"gjen|vgv|veksler", kun=True) or f("00", "QDA RDA")
    for navn, nn in (("v", range(10, 20)), ("k", range(20, 30)), ("h", range(40, 50))):
        for u in ("4", "5"):
            for a in ("RTB", "JPA", "SBB"):
                r[f"{navn}{u}{a}"] = f("0" + u, a, nn=nn, krav=(maalt if a == "RTB" else lambda k: bool(k.p("C", "S", "D")))) or f("0" + u, a if a != "RTB" else "RTA", r"batteri", nn=nn, kun=a == "RTB", krav=maalt if a == "RTB" else lambda k: bool(k.p("C", "KMD", "S", "D", "A", "MAN")))
    r["etter"] = f("04", "RTA", r"e\. ?vgj|etter (gjen|veksler|vgv|varmegj)|gjenvinner|vgj", krav=maalt, kun=True) or (s.k.get(("04", "RTA02")) if ("04", "RTA02") in s.k and maalt(s.k[("04", "RTA02")]) else None)
    if r["etter"]:
        tatt.add(id(r["etter"]))
    r["tilluft"] = f("04", "RTA", krav=lambda k: maalt(k) and bool(k.p("SPK", "SP", "SP_Akt", "K_X1"))) or f("04", "RTA", krav=maalt)
    r["avtrekk"] = f("05", "RTA", r"avtrekk|fraluft", krav=maalt)
    r["avkast"] = f("02 05", "RTA", r"avkast", krav=maalt, kun=True) or f("02", "RTA", krav=maalt)
    r["inntak"] = f("01", "RTA", krav=maalt) or f("04 00", "RTA", r"inntak|uteluft", krav=maalt, kun=True)
    r["spj_inn"], r["spj_av"] = f("01 04 00", "KAA KAZ", r"inntak|inn\b") , f("02 05 00", "KAA KAZ", r"avkast|avtrekk")
    r["filt_inn"], r["filt_av"] = f("01 04", "QDA RDA", r"filter"), f("05 02", "QDA RDA", r"filter")
    r["filt_av2"] = f("05 02", "QDA RDA", r"filter", kun=True)
    r["vifte_inn"], r["vifte_av"] = f("04", "LRA JVZ JV"), f("05 02", "LRA JVZ JV", ikke=r"gjenvinner|roter")
    r["mengde_inn"], r["mengde_av"] = f("04", "RFA"), f("05 02", "RFA")
    r["trykk_inn"], r["trykk_av"] = f("04", "RPA"), f("05", "RPA")
    r["royk"] = f("04 00", "RYE QHA", ikke="co2")
    r["frost"] = f("04 05", "QTA QTB")
    r["el"] = f("04", "LVA SIZ") if not any(r[f"v{u}{a}"] for u in "45" for a in ("RTB", "JPA", "SBB")) else None
    r["kryss"] = f("00 03", "KAA")
    r["tilluft"] = samlet(s, r["tilluft"])
    return r


def _batterier(s: System, r: dict, valg: dict) -> dict:
    """How the coils are piped, as nabu_luft says it for the other plants: {varme, kjol, ventilside, pumper, ventilSikker}."""
    import nabu_sentral as ns
    v, ut = (valg.get("sys") or {}).get(f"sb|{s.bygg}|{s.id}") or {}, {"type": "luft", "sb": True, "id": f"sb|{s.bygg}|{s.id}", "nr": s.id, "ventilside": {}, "pumper": {}, "ventilSikker": {}}
    for slag, n, mal in (("varme", "v", "3v"), ("kjol", "k", "2b")):
        sb, jp = r[f"{n}4SBB"] or r[f"{n}5SBB"], r[f"{n}4JPA"] or r[f"{n}5JPA"]
        t, plant = sb.tekst if sb else "", str(valg.get("batterier") or "")
        sagt = str(v.get(slag) or "") or ("3v" if ns._TREVEIS.search(t) else "2b" if ns._BLODER.search(t) else plant)
        sagt = sagt if sagt in ("3v", "2b", "2v") else ""
        ut[slag] = (sagt or mal) if sb else "ingen"
        # 04 and 05 are the supply and the extract of the air here, not of the water: the template has the valve of the heating
        # coil on the supply pipe and that of the cooling coil on the return
        mal_v, mal_p = ("tur" if bool(r[f"{n}4SBB"]) == (slag == "varme") else "retur"), "tur" if r[f"{n}4JPA"] else "retur"
        ut["ventilside"][slag] = v.get(f"{slag}side") or mal_v
        ut["pumper"][slag] = (v.get(f"{slag}pumpeside") or mal_p) if jp else ""
        ut["ventilSikker"][slag] = bool(sagt) or not sb
        ut["bytt"] = [*ut.get("bytt", []), *([f"{slag}SB"] if sb and ut["ventilside"][slag] != mal_v else []), *([f"{slag}JP"] if jp and ut["pumper"][slag] != mal_p else [])]
    return ut


def luft(s: System, ute: K | None, valg: dict | None = None) -> tuple[Side, list[K]]:
    r = _luftroller(s)
    batteri = _batterier(s, r, valg or {})
    g = gjenvinner(s)
    kjol = any(r[f"k{u}{a}"] for u in "45" for a in ("RTB", "JPA", "SBB"))
    varme = any(r[f"{q}{u}{a}"] for q in "vh" for u in "45" for a in ("RTB", "JPA", "SBB"))
    el = not varme and bool(r["el"] or r["frost"] and "el" in r["frost"].tekst)
    mal = "luft_kjol" if kjol else "luft_el" if el else "luft"
    side = Side(mal, s.base)
    side.styring = batteri
    c = side.lerret
    q = lambda n: "3601/-/" + n
    hv = "h" if any(r[f"h{u}{a}"] for u in "45" for a in ("RTB", "JPA", "SBB")) else "v"
    rolle = {"ute": ute, q("01/QDA01"): r["filt_inn"], q("00/QDA01"): r["dpvgv"], q("00/QDA02"): r["dpvgv"], q("01/RTA01"): r["inntak"], q("04/RTA04"): r["tilluft"], q("04/RYE01"): r["royk"], q("04/RPA01"): r["trykk_inn"], q("05/RPA01"): r["trykk_av"],
             q("04/RFA01"): r["mengde_inn"], q("05/RFA01"): r["mengde_av"], q("05/LRA04"): r["vgv"], q("01/KAA01"): r["spj_inn"], q("00/KAA01"): r["spj_inn"], q("05/KAA01"): r["spj_av"], q("04/LRA01"): r["vifte_inn"], q("05/LRA01"): r["vifte_av"],
             q("05/QDA01"): r["filt_av"], q("05/RDA01"): r["filt_av2"], q("05/RTA01"): r["avtrekk"], q("02/RTA01"): r["avkast"], q("04/RTA01"): r["etter"], q("01/RTA02"): None, q("01/RTA03"): None}
    for navn, t in ((hv, "10"), ("k", "20")):
        for u in ("4", "5"):
            for a in ("RTB", "JPA", "SBB"):
                rolle[q(f"0{u}/{a}{t}")] = r[f"{navn}{u}{a}"]
    if mal == "luft_el":
        rolle[q("00")] = r["vgv"]
    filt = lambda e: "filter/air_horizontal" in (e.get("image") or "")
    for e in list(c):
        b = boks(e)
        if e.tag == "WebWidget" or b is None:
            continue
        inc = e.get("ord") or ""
        if filt(e):
            if b[1] < 200 and not r["filt_av2" if b[0] < 700 else "filt_av"] or b[1] > 200 and not r["filt_inn"]:
                c.remove(e)
                continue
        if "coil/water" in inc:
            mitt = "k" if "cool" in inc else hv
            if not any(r[f"{mitt}{u}{a}"] for u in "45" for a in ("RTB", "JPA", "SBB")):
                c.remove(e)
                continue
            if mitt == "h":
                e.set("ord", INC + "coil/water_combi_3v.px")
            elif (vil := batteri["kjol" if mitt == "k" else "varme"]) in ("3v", "2b", "2v"):
                # the coils of the module have their pipes in different places in a frame of different width
                hva, bred = "cool" if mitt == "k" else "heat", (mitt == "k") != (vil == "3v")
                midt = b[0] + 110
                e.set("ord", f"@Include/water_{hva}_2v_uten.px" if vil == "2v" else "@Include/water_cool_3v_navnlos.px" if (hva, vil) == ("cool", "3v") else INC + f"coil/water_{hva}_{'3v' if vil == '3v' else '2v'}.px")
                e.set("layout", f"{midt - (110 if bred else 80):.1f},{b[1]:.1f},{220 if bred else 160}.0,{b[3] - b[1]:.1f}")
                for st in e.findall("String"):                          # some of them have a name over the coil and some have not: the page has none
                    e.remove(st)
                ET.SubElement(e, "String", {"name": "CompName" if vil == "3v" else "compName", "value": ""})
                for a in ("SB", "JP"):                                  # on the other pipe than the template has it
                    if ("kjol" if mitt == "k" else "varme") + a in batteri["bytt"]:
                        e.set("variables", re.sub(rf"slotPath([45]){a}=", lambda m: f"slotPath{9 - int(m[1])}{a}=", e.get("variables")))
            foran = next(k for k in (r[f"{mitt}{u}{a}"] for a in ("JPA", "SBB", "RTB") for u in "45") if k)
            e.set("variables", re.sub(r"^slotPath=.*$", "slotPath=mal:batteri", e.get("variables"), flags=re.M))
            rolle["batteri"] = foran
        if "inc_vb_el" in inc:
            if not el:
                c.remove(e)
                continue
            if r["el"]:
                if not r["el"].p("KV_C"):
                    e.set("ord", "@Include/inc_vb_el_C.px")
                e.set("variables", "slotPath=mal:el")
                rolle["el"] = r["el"]
            else:
                e.set("variables", "slotPath=")
        if "coil/vgv_rot" in inc and g == "batteri":
            c.remove(e)
            continue
        if "coil/vgv_rot" in inc and g == "kryss":              # the same exchanger with the plates in it instead of the wheel
            e.set("ord", "@Include/Gjenvinner_kryss.px")
            e.set("variables", "slotPath=mal:vgv")
            rolle["vgv"] = r["vgv"] or r["kryss"]
        if "coil/vgv_rot" in inc and not r["vgv"]:
            e.set("variables", "slotPath=" + "slot:")
            continue
        if "sensor/digital/delta_up_60x30" in inc and (k_ := next((rolle.get(v_) for v_ in rolle if f"slotPath=mal:{v_}" == e.get("variables")), None)) and k_.p("PV", "MV") and not k_.p("A", "AL"):
            e.set("ord", inc.replace("sensor/digital/", "sensor/analog/"))       # a filter that is measured, and not only watched
        if any("mal:" in (x.get(a) or "") for x in e.iter() for a in ("ord", "variables")) and not side.fyll(e, rolle):
            c.remove(e)
    if g == "batteri":                                          # two coils with a circuit between them take more room than a wheel
        for e in list(c):
            if e.tag != "WebWidget" and (q_ := boks(e)):
                if e.tag == "Line" and q_[1] == q_[3]:
                    t_ = _tall(e.get("geom"))
                    e.set("geom", f"{min(t_[0], t_[2]):.1f},{t_[1]:.1f} {max(t_[0], t_[2]) + (110 if max(t_[0], t_[2]) > 460 else 0):.1f},{t_[3]:.1f}")
                elif q_[0] >= 460:
                    flytt(e, 110)
        v_ = _tall(c.get("viewSize"))
        c.set("viewSize", f"{v_[0] + 110:.1f},{v_[1]:.1f}")
    if r["filt_av2"] and mal != "luft_el":
        x_ = inkl("sensor/analog/delta_up_60x30.px", 640, 30, 80, 120, slotPath="mal:x")
        if side.fyll(x_, {"x": r["filt_av2"]}):
            c.append(x_)
    if g == "batteri":
        _batterigjenvinner(side, s, r)
    # the ones without a place of their own, on the duct they sit on
    rest = [k for k in s.k.values() if k.maalt() and k.a in ("RT", "RP", "RH", "RY", "RF", "RD", "QD") and id(k) not in side.brukt and k.komp[2:3] != "B"]
    for k in list(rest):
        if k.under not in ("01", "02", "04", "05") or k.a in ("QD",):
            continue
        y = 60.0 if k.under in ("02", "05") else 310.0
        forst, sist = (40, 300) if k.under == "01" else (320, 420) if k.under == "02" else (800, 1140) if k.under == "05" else (460, 1140)
        p = _luftplass(c, y, forst, sist)
        if p is not None:
            side.legg([inkl("sensor/analog/up.px", p, y - 10, 80, 100, slotPath="mal:x")], {"x": k})
            rest.remove(k)
    side.r = r
    return side, rest


def _luftplass(c: ET.Element, y: float, x0: float, x1: float) -> float | None:
    b_ = []
    for e in c:
        if (b := boks(e)) and e.tag not in ("Line", "WebWidget", "Polygon"):
            o = e.get("ord") or ""                              # over the duct a coil is its symbol, and the wheel is what is right of its words
            b_.append(((b[0] + b[2]) / 2 - 30, b[1] + 30, (b[0] + b[2]) / 2 + 30, b[3]) if "coil/water" in o or "Include/water" in o else (b[0] + 100, b[1], b[0] + 170, b[3]) if "vgv_rot" in o or "Gjenvinner" in o else b)
    x = x0
    while x + 80 <= x1 + 40:
        if not any(b[0] < x + 66 and b[2] > x + 14 and b[1] < y + 96 and b[3] > y + 10 for b in b_):
            return x
        x += 10
    return None


def _batterigjenvinner(side: Side, s: System, r: dict) -> None:
    g = lambda u, a, *n: next((k for i in (n or range(30, 40)) if (k := s.k.get((u, f"{a}{i:02d}")))), None)
    rolle = {"v": r["vgv"], "4RT1": g("04", "RTB"), "5RT1": g("05", "RTB"), "4RT2": g("04", "RTB", 31, 32), "5RT2": g("05", "RTB", 31, 32), "4JP": g("04", "JPA"), "5JP": g("05", "JPA"), "4SB": g("04", "SBB"), "5SB": g("05", "SBB"),
             "4RPB": next((k for (u, n), k in s.k.items() if n.startswith("RPB")), None), "4QT": None, "5QT": None, "4XS": None, "5XS": None}
    e = inkl("coil/vgv_water_3v.px", 310, 90, 360, 360, slotPath="mal:v", **{f"slotPath{n}": f"mal:{n}" for n in rolle if n != "v"})
    rolle["v"] = rolle["v"] or next((k for n, k in rolle.items() if k and n in ("4SB", "5SB", "4JP", "5JP")), None)
    if side.fyll(e, rolle):
        side.lerret.append(e)


def _luftkort(side: Side, s: System, spec: dict) -> None:
    r = side.r
    q = lambda n: "3601/-/" + n
    p = lambda *m: felles_p(s, *m)
    viften = lambda u: r["trykk_" + u] if r["trykk_" + u] and r["trykk_" + u].p("SP", "SP1", "SP2", "SPA", "SPK") else r["mengde_" + u] if r["mengde_" + u] and r["mengde_" + u].p("SP", "SP1", "SP2", "SPA", "SPK") else r["vifte_" + u]
    til, av, t = viften("inn"), viften("av"), r["tilluft"]
    roller = {q("00/Diverse/KMD"): p(r"00//KMD", r"sd-vender|systemvender|driftsvender"), q("00/Diverse/LKMD"): p(r"00//LKMD", r"0\d/XSA\d+/SV", r"tavlevender"), q("00/RTA04/PlantMode_A"): p(r"00/RTA04/PlantMode_A", r"00//(A|AL|FLT)", r"systemfeil|fellesfeil"), q("00/XSA001/D5"): p(r"00/XSA\d+/D\d?", r"servicebryter"),
              q("00/ChgOver/V_SP"): p(r"00/ChgOver/V_SP", r"veksl\w* (fra|mellom)"), q("00/SYSTEM/KMD_AKT"): p(r"00/SYSTEM/KMD_AKT"), q("00/SYSTEM/Temp_KMD"): p(r"00/SYSTEM/Temp_KMD"), q("00/RTA51/SP"): p(r"00/RTA51/SP", r"settpunkt avtrekk", r"05/RTA\d+/SP\w*(?<!MIN)(?<!MAX)"), q("00/SP/MIN"): p(r"00/SP/MIN", r"0[04]/RTA\d+/(SP_?)?MIN", r"min\w* tilluft"), q("00/SP/MAX"): p(r"00/SP/MAX", r"0[04]/RTA\d+/(SP_?)?MAX", r"ma[kx]\w* tilluft"),
              q("00/KMD/NK_SP1"): p(r"00/KMD/NK_SP1", r"aktiver nattkjøl"), q("00/KMD/NK_SP2"): p(r"00/KMD/NK_SP2", r"aktiver kjølegj"), q("00/KMD/NK_SP3"): p(r"00/KMD/NK_SP3"), q("00/KMD/NK_SP4"): p(r"00/KMD/NK_SP4"), q("00/KMD/NK_SP5"): p(r"00/KMD/NK_SP5"),
              q("04/RTA04/SPK"): t and t.p("SPK", "SP_Akt", "SPA"), q("04/RTA04"): t, "nabosystem": None, "annet": t.p("SP", "SP_Fast") if t else None}
    for u, k in (("04", til), ("05", av)):
        roller |= {q(f"{u}/RPA01/SP2"): k and k.p("SP2", "SP_HOY", "SP_Hoy", "SP_max", "AirFlowReg_SP_max", "SP"), q(f"{u}/RPA01/SP1"): k and k.p("SP1", "SP_LAV", "SP_Lav", "SP_min", "AirFlowReg_SP_min"), q(f"{u}/RPA01/SPA"): k and k.p("SPA", "SPK", "SP_Akt")}
    alt = {"/".join(x for x in ((u, c, f) if c else (u, "Diverse", f))): x_ for (u, c, f), x_ in s.felles.items()} | {f"{u}/{c}/{n.replace('_', '/')}": x_ for (u, c), k in s.k.items() for n, x_ in k.punkter.items()} | {f"{u}/{c}/{n}": x_ for (u, c), k in s.k.items() for n, x_ in k.punkter.items()}
    # what the template says straight out, for a unit that keeps its signals in the same places
    roller["*"] = lambda d: alt.get("/".join(x for x in d[2:] if x != "set")) or (s.k.get((d[2], d[3])) if len(d) == 4 else None)
    egne = side.mal == "luft_el" and sum(1 for m in set(re.findall(r"mal:3601/-/([\w/]+?)(?:/set)?[\"|]", ET.tostring(_mal("luft_el"), encoding="unicode"))) if m in alt) >= 12
    kort = _mellom(Side("luft_el" if egne else "luft", s.base), "Betjening", "Tidprogram")
    nye = [d for d in (copy.deepcopy(e) for e in kort) if rader(side, d, roller)]
    ur = _mellom(Side("luft", s.base), "Tidprogram", "Logger")[0]
    if egne:
        nye = [d for d in nye if _tekst(d)]
    har_hoy = bool(til and til.p("SP2", "SP_HOY", "SP_Hoy") or p(r"\w*/\w*/\w*(HOY|MSV)\w*"))
    if (lest := nabu_ur.statsbyggs(spec, s)) is None:
        urer = [_ur(ur, n, i + 1) for i, n in enumerate(["Drifts-UR"] + (["Hastighets-UR"] if har_hoy else []))]
    else:
        urer = [_ur(ur, {"drift": "Drifts-UR", "hastighet": "Hastighets-UR", "natt": "Natt-UR"}.get(u["hva"]) or u["beskr"] or "Tids-UR", i + 1, side.sti(u["o"])) for i, u in enumerate(lest)]
    mal = _mellom(Side("luft", s.base), "Logger", "")
    logger = []
    pv = ("PV", "MV", "KV")
    paadrag = [k.p("C") for k in (r["v4SBB"], r["v5SBB"], r["h4SBB"], r["h5SBB"], r["k4SBB"], r["k5SBB"], r["el"], r["vgv"]) if k]
    pkt = [x for x in ([t.p("K_Y_AKT", "SPK", "SP_Akt", "SPA", "SP")] if t else []) + [k.p(*pv) for k in (t, r["etter"]) if k] + paadrag if x]
    if pkt and mal:
        logger.append(_logg(side, mal[0], "Temperatur", pkt))
    _bytt(side, "Betjening", "Tidprogram", nye)
    _bytt(side, "Tidprogram", "Logger", urer)
    _bytt(side, "Logger", "", logger)
    for e in side.flyt:
        if _felt_her(e) and "Logger" in _tekst(e):
            for x in e.iter():
                if x.get("text"):
                    x.set("text", f"Logger - predefinert for {s.id}")


def avtrekk(l_: list[System], ute: K | None, base: str) -> tuple[Side, list[K]]:
    """The fans that only draw air out, under one another. The template has two."""
    side = Side("avtrekk", base)
    side.tom()
    for e in side.rot.iter("BorderPane"):
        if e.get("fill") == "#d6d6d6":
            e.set("fill", "#f9f9f9")
    for i, s in enumerate(l_):
        alle = [k for _, k in sorted(s.k.items())]
        g = lambda *a: next((k for k in alle if k.komp.startswith(a) and (k.maalt() or k.a in ("LR", "JV"))), None)
        r = {"3620/001/05/RHA01": g("RHA"), "3620/001/05/LRA01": g("LRA", "JV"), "3620/001/05/RTA01": g("RTA")}
        foer = len(side.lerret)
        side.legg([e for e in kloss("avtrekk", 60, 0, 910, 205) if "ute" not in (e.get("variables") or "")], r, 0, 200 * i)
        for e in list(side.lerret)[foer:]:
            if e.get("text") == "362.001":
                e.set("text", s.id if s.navn in ("", "Avtrekksvifte") else f"{s.id} {s.navn}")
        x = 500.0
        for k in alle:
            if k.maalt() and id(k) not in side.brukt and k.a in ("RT", "RP", "RF", "RH", "RY", "RD") and x < 780:
                side.legg([inkl("sensor/analog/up.px", x, 40 + 200 * i, 80, 100, slotPath="mal:x")], {"x": k})
                x += 80
    if ute:
        side.legg(kloss("avtrekk", 10, 10, 120, 80), {"ute": ute})
    side.lerret.set("viewSize", f"910.0,{200.0 * max(len(l_), 2):.1f}")
    return side, [k for s in l_ for k in s.k.values() if k.maalt() and id(k) not in side.brukt]


def _avtrekkskort(side: Side, l_: list[System]) -> None:
    v = Side("avtrekk", side.base)
    mal = _mellom(v, "Betjening", "Logger")[0]
    logg = next(e for e in _mellom(v, "Logger", "") if any(b.tag == "WbViewBinding" for b in e.iter()))
    nye, pkt = [], []
    for s in l_:
        d = copy.deepcopy(mal)
        alle = [k for _, k in sorted(s.k.items())]
        fukt = next((k for k in alle if k.a == "RH"), None)
        r = {"3620/001/05/LRA01": next((k for k in alle if k.a in ("LR", "JV") and k.p("KMD", "MAN")), None), "3620/001/05/RHA01": fukt}
        if rader(side, d, r):
            _skriv(d, "362.001", f"Drift \u2013 {s.id}")
            nye.append(d)
        pkt += [p for k in alle if (p := k.maalt()) and (k is fukt or not fukt)][:3]
    _bytt(side, "Betjening", "Logger", nye)
    _bytt(side, "Logger", "", [_logg(side, logg, "Avtrekk", pkt[:8])] if pkt else [])
    side.erstatt(("320.01", l_[0].kode[:3]), ("320.04", l_[0].kode[:3]))


# --------------------------------------------------------------------------- the whole plant
def lag(spec: dict, kart, mappe: str) -> dict:
    """{file: page} for a plant that is theirs."""
    import nabu_px as nx
    import nabu_sboversikt as ov
    from nabu_sbvann import Stokk, _vannkort, hoved, koblet, vann
    an = Anlegg(spec, kart)
    inn = (spec.get("valg") or {}).get("bilder") or {}
    ut: dict = {}
    bygg = sorted({s.bygg for s in an.systemer.values()} | {b for b, _ in an.rom})
    ute_alle = [k for s in an.systemer.values() for (u, n), k in sorted(s.k.items()) if u == "00" and n.startswith("RTD") and k.maalt()]
    ute = lambda b: next((k for s in an.systemer.values() if s.bygg == b for (u, n), k in sorted(s.k.items()) if u == "00" and n.startswith("RTD") and k.maalt()), None) or next(iter(ute_alle), None)

    def ny(navn: str, side: Side, w: float, h: float, sid: str = "", mangler: list[K] | None = None, sted: str = ""):
        t = nx.Tegning(int(w), int(h), navn)
        t.xml, t.kilde, t.mangler, t.ekstra, t.filer, t.sys_id = side.xml(), "modul:statsbygg", sorted({k.navn for k in mangler or []}), {}, {}, sid
        t.base, t.sted = side.base, sted
        t.f = [{"t": "inc", "fil": "mal", "x": 0, "y": 0, "w": 0, "h": 0, "navn": navn, "vars": {}}]
        return t
    # which pictures there are, in the order they follow one another
    plan: list[tuple[str, list[System]]] = []
    for b in bygg:
        her = [s for _, s in sorted(an.systemer.items()) if s.bygg == b and any(k.punkter for k in s.k.values())]
        kode = lambda *k: [s for s in her if s.kode in k]
        if inn.get("varme", True):
            if kode("3200"):
                plan.append(("varme", kode("3200") + kode("3103")))
            elif kode("3103"):
                plan.append(("tapp", kode("3103")))
            for k in ("3500", "7320"):
                if kode(k):
                    plan.append(("varme", kode(k)))
        if inn.get("ventilasjon", True):
            plan += [("luft", [s]) for s in kode("3601")]
            for k in ("3602", "3620"):
                if kode(k):
                    plan.append(("avtrekk", kode(k)))
    # one or two loose signals are not a picture: they stand among the technical signals
    plan = [(art, l_) for art, l_ in plan if sum(1 for s in l_ for k in s.k.values() if k.a != "OE" and (k.maalt() or k.p("C", "S", "D", "KMD"))) >= (2 if art != "avtrekk" else 1)]
    base = lambda art, l_: l_[0].base.rsplit("/", 1)[0] if art == "avtrekk" else hoved(l_).base
    rommene = f"station:|slot:{an.oversikt}/Romstyring|view:Systembilde" if inn.get("rom", True) else ""
    for i, (art, l_) in enumerate(plan):
        lenke = lambda j: f"station:|slot:{base(*plan[j])}|view:Systembilde" if 0 <= j < len(plan) else ""
        h, b = hoved(l_), l_[0].bygg
        if art in ("varme", "tapp"):
            side, ks, rest = vann(l_, h, an, ute(b), base(art, l_))
            styring = {"type": "sb", "tittel": h.id, "under": "", "kurser": [koblet(q, spec.get("valg") or {}) for q in ks if q.ventil or q.pumpe], "mer": [side.tankvalg] if side.tankvalg else []}
            _vannkort(side, ks, h, l_, spec)
            kurve = next((k for k in [Stokk(l_, h, ks).regulert, *(q.tur for q in ks)] if k and any(n.startswith("K_X") for n in k.punkter)), None)
            slag = {"3500": "Kj\u00f8leanlegg", "7320": "Sn\u00f8smelteanlegg", "3103": "Tappevann"}.get(h.kode, "Varmeanlegg")
            side.erstatt((" Varmeanlegg", " " + slag))
            w, hh = 1760, 1500
        elif art == "luft":
            side, rest = luft(h, ute(b), spec.get("valg") or {})
            styring = side.styring
            _luftkort(side, h, spec)
            kurve = next((k for k in side.r.values() if isinstance(k, K) and any(n.startswith("K_X") for n in k.punkter)), None) or next((k for _, k in sorted(h.k.items()) if any(n.startswith("K_X") for n in k.punkter)), None)
            slag, w, hh = "Ventilasjonsanlegg", 1760, 1500
        else:
            side, rest = avtrekk(l_, ute(b), base(art, l_))
            styring = None
            _avtrekkskort(side, l_)
            kurve, slag, w, hh = None, "Avtrekk", 1760, 1100
        knapper(side, h, an, lenke(i - 1) if i and plan[i - 1][1][0].bygg == b else "", lenke(i + 1) if i + 1 < len(plan) and plan[i + 1][1][0].bygg == b else rommene if any(q == b for q, _ in an.rom) else "", kurve)
        n = f"{h.kode[:3]}/{h.kode[:3]}_{h.nr}_{b}.px"
        ut[n] = ny(f"{h.id if art != 'avtrekk' else h.kode[:3]} {slag}", side, w, hh, h.id, rest, ov.byggnavn(an, b) or b)
        ut[n].styring = styring
    # the pages over them, and the small files they share
    import nabu_hjem
    b_ = nabu_hjem.byggbilde(spec)
    foran: dict = {}
    for n, (navn, o, hh) in ov.alle(an, mappe, plan, base, bygg, inn, f"file:^{mappe}/{b_[0]}" if b_ else "").items():
        foran[n] = ny(navn, o, 1760, hh)
        foran[n].ekstra = dict(o.filer)
    if b_:
        foran["Oversikt/Bygg.px"].filer = {b_[0]: b_[1]}
    ekstra = ov.samle_rader(foran)
    for t in ut.values():
        for m in set(re.findall(r"@Include/(\w+)\.px", t.xml)):
            ekstra[f"Include/{m}.px"] = _smaafil(m)
        t.xml = t.xml.replace("@Include/", f"file:^{mappe}/Include/")
    h = foran["Hjemside.px"]
    h.ekstra, h.rom, like = ekstra, {}, {}
    for r in an.rom.values() if inn.get("rom", True) else ():
        x, nokkel = ov.rombilde(r, an)
        if nokkel not in like:
            like[nokkel] = f"Rombilder/Rombilde{f'_{len(like) + 1}' if like else ''}.px"
            h.ekstra[like[nokkel]] = x
        h.rom[r["mappe"]] = f"file:^{mappe}/{like[nokkel]}"
    h.bog = ov.bogmapper(an, plan, base, bygg, foran, mappe)
    return {**foran, **ut}
