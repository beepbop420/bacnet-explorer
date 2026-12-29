"""NABU: system pages made from templates, never drawn from scratch.

For every system the candidates are the module's own standard pages (read from the Niagara installation) and the
pages in the user's library (nabu_maler, and the folders it lists in kilder.txt, such as earlier plants). Each
candidate is fitted to the plant:

* every path in it, relative to the system folder the way the pages are written (slot:Diverse/RT401, slot:JV401,
  slot:SYSTEM/yAktMod) or absolute to the plant it was made for, is looked up in this plant. Found as written, or by
  the component it names (RT401 somewhere in the system, or RT41 where the plant uses two digits), it is bound there;
* a part whose component the plant does not have is taken out (an include) or hidden (a value, a button);
* the title and the schedule names get this system's number, and the page's own includes are copied along.

The paths stay relative to the system folder, so the page is the system folder's Systembilde, as in the plants.
The candidate that finds the most of this plant, and misses the least, is the page. Nothing new is drawn.
"""
from __future__ import annotations

import contextvars
import bisect
import functools
import hashlib
import os
import posixpath
import re
import xml.etree.ElementTree as ET
from pathlib import Path

import nabu_kilder as nk
import nabu_ur

MODUL_MALER = {
    "360": ["ventilation/rotary.px", "ventilation/cross.px", "ventilation/glycol.px", "view_system_360.px", "view_system_360_cross.px"],
    "320": ["view_system_320.px", "thermal/heat_central.px"],
    "370": ["thermal/cool_central.px"],
    "330": ["thermal/cool_central.px"],
    "310": ["thermal/sanitary_central.px"],
}
_KODE = re.compile(r"^([A-Za-zÆØÅ]{1,4})(\d{2,4})([A-Za-z]?)$")
_PRIM = ("slotPath", "slotPathDig", "slotDevice")
_WIDGET = {"Label", "BoundLabel", "ImageButton", "Picture", "ToggleButton", "Button", "CheckBox", "Ellipse", "Rect",
           "Polygon", "Path", "Line", "ActionButton", "TextField", "Spinner", "Slider"}


def nb_slot(s: str) -> str:
    import nabo_bog
    return nabo_bog.slot(s)


# the location code all of the plant shares, while its pages are made: it says nothing about which system is which
STED: contextvars.ContextVar[str] = contextvars.ContextVar("sted", default="")


def sted_tekst(ledd: list[str]) -> str:
    """What stands before the system number, as words: A, CDE, 21 AB. Nothing when the whole plant is that one place."""
    t = re.sub(r"[+\[\]_]+", " ", " ".join(ledd)).strip()
    return "" if t and re.sub(r"\W", "", t).upper() == re.sub(r"[\W_]", "", STED.get()).upper() else t


def _dec(s: str) -> str:
    return _avkod(s) if "$" in s else s


@functools.lru_cache(maxsize=32768)
def _avkod(s: str) -> str:
    return re.sub(r"\$([0-9a-fA-F]{2})", lambda m: chr(int(m.group(1), 16)), s)


# how wide the letters of the pages are, in hundredths of the size (regular, bold)
_BREDDER = ({23: "il", 28: "j", 30: ",.'", 31: " ", 32: "f", 33: "!t", 35: ":;", 36: "-r", 37: "I", 38: "()/[]|", 42: "J", 44: "z", 45: "s", 46: "c", 47: "?", 50: "Lkvxy", 52: "Fa", 53: "eå",
             56: "ESZhnu", 58: "TXY", 59: "BK", 60: "ACVÅ", 62: "R", 66: "U", 67: "&GN", 68: "DH", 71: "OQØ", 73: "+<=>", 74: "w", 77: "M", 84: "mæ", 90: "WÆ", 98: "%"},
            {29: " ", 30: "il", 31: ",.'", 36: ":;j", 38: "f", 42: "t", 43: "-r", 45: "()[]", 48: "I", 50: "J", 51: "s", 53: "cz", 57: "?L", 58: "/Fvy", 59: "e", 60: "akxå", 61: "T", 67: "CVY", 68: "AXÅ",
             69: "B", 70: "K", 73: "R", 74: "U", 75: "G", 76: "DH", 77: "NOQØ", 82: "+<=>", 89: "Mw", 95: "mæ", 100: "WÆ", 120: "%"})
_BRED = tuple({c: w for w, s in t.items() for c in s} for t in _BREDDER)


def tekst_px(t: str, px: float = 12.0, fet: bool = False) -> float:
    """How many pixels a line takes, so a text gets the room it needs."""
    b = _BRED[1 if fet else 0]
    return sum(b.get(c, 64 if fet else 55) for c in t) * px / 100


def kort_tekst(t: str, plass: float, px: float = 12.0) -> str:
    """The same words in less room: the usual short forms first, then cut at a word."""
    for a, k in ((r"\btemperatur(en)?\b", "temp."), (r"temperatur", "temp."), (r"\bsettpunkt\b", "SP"), (r"\bmaksimum\b", "Maks."), (r"\bminimum\b", "Min."), (r"\bhastighet\b", "hast."), (r"\bfrekvensomformer\b", "Frekvensomf."), (r"\bvarmegjenvinner\b", "gjenvinner")):
        if tekst_px(t, px) <= plass:
            return t
        t = re.sub(a, k, t, flags=re.I)
    if tekst_px(t, px) <= plass:
        return t[:1].upper() + t[1:]
    while t and tekst_px(t + "…", px) > plass:
        t = t.rsplit(" ", 1)[0] if " " in t[8:] else t[:-1]
    return t[:1].upper() + t[1:].rstrip(" ,.-+") + "…"


def _esc_var(s: str) -> str:
    """A value inside a PxInclude variables list: the characters Niagara escapes there."""
    return "".join(f"${ord(c):02x}" if c in ":|/$.=;? " or ord(c) > 126 else c for c in s)


def _dec_var(s: str) -> str:
    """The other way: what a value in a variables list says once, still with the slot name's own escapes in it."""
    return _avkod_var(s) if "$" in s else s


@functools.lru_cache(maxsize=32768)
def _avkod_var(s: str) -> str:
    return re.sub(r"\$([0-9a-f]{2})", lambda m: chr(int(m.group(1), 16)), s)


def systype(navn: str, xml: str) -> str | None:
    """Which system a page is for: by its file name or folder, else by its title."""
    m = re.search(r"(?<!\d)(3[1-7]\d)(?:[_.]\d{2,3})?(?!\d)", Path(navn).name) or re.search(r"(?<!\d)(3[1-7]\d)(?!\d)", navn)
    if m:
        return m.group(1)[:2] + "0"
    low = navn.lower()
    if "ventilasjon" in low or Path(low).stem == "vent":
        return "360"
    if "energisentral" in low:
        return "320"
    m = re.search(r'text="(3[1-7]\d)\.\d{2,3} ?\|', xml)
    return m.group(1)[:2] + "0" if m else None


@functools.lru_cache(maxsize=512)
def _les(sti: str, mtid: float) -> str | None:
    try:
        x = Path(sti).read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return None
    if "<!-- NABU" in x[:400]:          # NABU's own output is not a template
        return None
    return x


def kandidater(sys: str) -> list[dict]:
    """The templates for a kind of system. Read once while a plant is made: glem_filer() lets go of them."""
    return list(_kandidater(sys))


def glem_filer() -> None:
    """The user may have changed a page in the library since the last plant was made."""
    _kandidater.cache_clear()
    _finn_fil.cache_clear()
    nk.px_prefiks.cache_clear()


@functools.lru_cache(maxsize=32)
def _kandidater(sys: str) -> list[dict]:
    ut = []
    for rel in MODUL_MALER.get(sys, []):
        x = nk.modul_fil(f"{nk.TC2}/view/templates/{rel}")
        if x:
            ut.append({"navn": f"modul:{rel}", "xml": x, "fil": None})
    for navn, sti in nk.egne_sider():
        try:
            x = _les(sti, os.path.getmtime(sti))
        except OSError:
            continue
        if x and systype(navn, x) == sys:
            ut.append({"navn": navn, "xml": x, "fil": sti})
    return ut


def _alias(kode: str) -> list[str]:
    """The same component written with three digits or with two: RT401 and RT41, JV501 and JV51."""
    m = _KODE.match(kode)
    if not m:
        return []
    a, n, b = m.groups()
    if len(n) == 3 and n[1] == "0":
        return [f"{a}{n[0]}{n[2]}{b}"]
    if len(n) == 2:
        return [f"{a}{n[0]}0{n[1]}{b}"]
    return []


_REGISTER: list[tuple[set, int, list[str], dict[str, list[str]], dict]] = []


def _register(kjent: set[str]) -> tuple[list[str], dict[str, list[str]], dict]:
    """Every path in order, and by its last name, and what has been looked for before. The same set of paths is asked about for
    every system of a plant, and by every template that is tried on it."""
    for k, n, l, d, m in _REGISTER:
        if k is kjent and n == len(kjent):
            return l, d, m
    alle, etter = sorted(kjent), {}
    for o in alle:
        etter.setdefault(o.rsplit("/", 1)[1], []).append(o)
    minne: dict = {}
    _REGISTER.insert(0, (kjent, len(kjent), alle, etter, minne))
    del _REGISTER[2:]
    return alle, etter, minne


class _Plant:
    """What exists under one system folder, and how to find a component by its code."""

    def __init__(self, base: str, kjent: set[str], enhet: str):
        self.base, self.kjent, self.enhet, self.ute = base, kjent, enhet, ""
        alle, self.etter_navn, self._minne = _register(kjent)
        self.under = alle[bisect.bisect_left(alle, base + "/"):bisect.bisect_left(alle, base + "0")]       # 0 comes right after the slash
        self.koder = {d for o in self.under for d in o[len(base) + 1:].split("/") if _KODE.match(_dec(d))}

    def _hale(self, hale: str, scope: str | None = None) -> str | None:
        scope = scope or self.base
        treff = [x for x in self.etter_navn.get(hale.rsplit("/", 1)[-1], []) if x.endswith("/" + hale) and x.startswith(scope + "/")]
        if not treff:
            return None
        treff.sort(key=len)
        if len(treff) == 1 or len(treff[0]) < len(treff[1]):
            return treff[0]
        return None

    def finn(self, rel: str) -> str | None:
        """The station path for a path relative to the system folder, or None when the plant has nothing there."""
        nokkel = (self.base, self.ute, self.enhet, rel)
        try:
            return self._minne[nokkel]
        except KeyError:
            svar = self._minne[nokkel] = self._let(rel)
            return svar

    def _let(self, rel: str) -> str | None:
        if rel in ("", "."):
            return self.base
        deler = [d for d in rel.split("/") if d and d != "."]
        if deler and all(d == ".." for d in deler):
            # above the system folder: the system type folder, the points, the device, as in a standard plant
            return [self.base.rsplit("/", 1)[0], self.base.rsplit("/", 2)[0], self.enhet][min(len(deler), 3) - 1] or None
        opp = ".." in deler
        o = posixpath.normpath(self.base + "/" + rel) if opp else self.base + "/" + "/".join(deler)
        if o in self.kjent:
            return o
        if self.ute and rel.startswith("../../") and re.fullmatch(r"RT9\d{1,2}(_[PM]V)?", _dec(deler[-1])):
            return self.ute                                # the outdoor sensor, whichever controller it is on
        scope = self.base
        if opp:
            # a neighbour system (../../$3320/$3010/Diverse/RT01): look for the component inside that folder
            n = 0
            while deler and deler[0] == "..":
                deler, n = deler[1:], n + 1
            scope = self.base.rsplit("/", n)[0] if n else self.base
            if ".." in deler:
                return None
            while deler and not _KODE.match(_dec(deler[0])):
                d = deler.pop(0)
                if scope + "/" + d in self.kjent:        # a folder the plant has (Diverse may not be there)
                    scope = scope + "/" + d
            if deler and scope + "/" + "/".join(deler) in self.kjent:
                return scope + "/" + "/".join(deler)
        for j, d in enumerate(deler):
            if not _KODE.match(_dec(d)):
                continue
            for kode in [d] + _alias(d):
                if not opp and kode not in self.koder:      # nothing under this system carries the code
                    continue
                funnet = self._hale("/".join([kode] + deler[j + 1:]), scope)
                if funnet:
                    return funnet
            break
        return None


def _rebase_abs(v: str, plant: _Plant) -> str | None:
    """An absolute path to the plant the template was made for: what comes after its system folder, here."""
    m = re.search(r"/points/(?:[^/]+/)*?\$3\d{3}/\$3\d{2,3}(/.*)?$", v)
    if not m:
        return None
    return plant.finn((m.group(1) or "").lstrip("/"))


@functools.lru_cache(maxsize=16384)
def _finn_fil(side: str | None, ord_: str) -> Path | None:
    """The file a page's file:^px/Bygg/... ord points at, looked for next to the page in the library."""
    if not side:
        return None
    m = re.match(r"file:\^px/Bygg/(.+)$", ord_)
    if not m:
        return None
    deler = [d for d in m.group(1).split("/") if d]
    for opp in list(Path(side).parents)[:6]:
        for i in range(len(deler) - 1):
            f = opp.joinpath(*deler[i:])
            if f.is_file():
                return f
    return None


def tilpass(mal: dict, plant: _Plant, nr: str, mappe: str) -> dict | None:
    """The template fitted to the plant: {xml, funnet, mangler, ekstra, dekket}."""
    try:
        rot = ET.fromstring(mal["xml"].encode("utf-8"))
    except ET.ParseError:
        return None
    funnet: set[str] = set()
    mangler: set[str] = set()
    ekstra: dict[str, str] = {}
    foreldre = {c: p for p in rot.iter() for c in p}
    def relativ(o: str) -> str:
        if o == plant.base:
            return ""
        if o.startswith(plant.base + "/"):
            return o[len(plant.base) + 1:]
        return posixpath.relpath(o, plant.base)

    def los(v: str) -> tuple[str | None, bool]:
        """(new ord, understood) for an ord the template wrote."""
        hale = ""
        m = re.search(r"(\|view:.*|/set|\|bql:.*)$", v)
        if m and v.startswith(("slot:", "station:|slot:/Drivers", "slot:/Drivers")):
            hale, v = m.group(1), v[:m.start()]
        if v.startswith("slot:") and not v.startswith("slot:/"):
            rel = v[5:]
            if "/schedules/" in rel or rel.startswith("schedules/"):
                # the controller's own schedule: the same name with this system's number
                return "slot:" + nabu_ur.med_nr(rel, nr) + hale, True
            if rel in ("device",):
                return "slot:" + rel + hale, True
            o = plant.finn(rel)
            if o is None:
                mangler.add(_dec(rel))
                return None, True
            funnet.add(o)
            return "slot:" + relativ(o) + hale, True
        if v.startswith(("station:|slot:/Drivers", "slot:/Drivers")):
            o = _rebase_abs(v.replace("station:|", ""), plant)
            if o is None:
                mangler.add(_dec(v.rsplit("/points/", 1)[-1]))
                return None, True
            funnet.add(o)
            return "slot:" + relativ(o) + hale, True
        return v, False

    def kopier(o: str) -> str | None:
        """A file the page uses from its own plant, copied into this plant's folder. None when it is not there."""
        f = _finn_fil(mal.get("fil"), o)
        if f is None:
            return None
        try:
            innhold = f.read_text(encoding="utf-8") if f.suffix.lower() in (".px", ".svg", ".txt") else None
        except (OSError, UnicodeDecodeError):
            return None
        if innhold is None:
            return None
        navn = f"Include/{f.parent.name}/{f.name}"
        if navn in ekstra and ekstra[navn] != innhold:
            navn = f"Include/{f.parent.name}/{f.stem}_{hashlib.md5(innhold.encode()).hexdigest()[:4]}{f.suffix}"
        ekstra[navn] = innhold
        return f"file:^{mappe}/{navn}"

    skjul: set[ET.Element] = set()
    fjern: set[ET.Element] = set()
    for el in list(rot.iter()):
        for attr in ("image", "hyperlink"):
            v = el.attrib.get(attr, "")
            if v.startswith("file:^px/Bygg/"):
                if attr == "hyperlink":
                    if re.search(r"(hjem|home|forside)[^/]*\.px$", v, re.I):
                        el.attrib[attr] = f"file:^{mappe}/Hjemside.px"
                    else:
                        del el.attrib[attr]
                else:
                    ny = kopier(v)
                    if ny:
                        el.attrib[attr] = ny
        if "ord" in el.attrib and el.tag.endswith("Binding"):
            ny, forstod = los(el.attrib["ord"])
            if forstod:
                if ny is None:
                    w = foreldre.get(el)
                    if w is not None and (w.tag in _WIDGET or w.tag.endswith(("Label", "Button"))):
                        skjul.add(w)
                    else:
                        fjern.add(el)
                else:
                    el.attrib["ord"] = ny
        if el.tag == "PxInclude":
            o = el.attrib.get("ord", "")
            if o.startswith("file:^px/Bygg/"):
                ny = kopier(o)
                if ny:
                    el.attrib["ord"] = ny
                else:
                    fjern.add(el)
                    continue
            if "variables" in el.attrib:
                par, prim_ok, noen, ingen = [], None, 0, 0
                for d in el.attrib["variables"].split("|"):
                    k, _, v = d.partition("=")
                    if not v.startswith("s:") or _dec(v[2:]) in ("", "null"):
                        par.append(d)
                        continue
                    ny, forstod = los(_dec(v[2:]))
                    if not forstod:
                        par.append(d)
                        continue
                    if ny is None:
                        ingen += 1
                        ny = "slot:NA"            # a path that does not exist hides that part of the include
                    else:
                        noen += 1
                    if k in _PRIM and prim_ok is None:
                        prim_ok = ny != "slot:NA"
                    par.append(f"{k}=s:{_esc_var(ny)}")
                el.attrib["variables"] = "|".join(par)
                if prim_ok is False or (prim_ok is None and ingen and not noen):
                    fjern.add(el)
    for el in fjern:
        p = foreldre.get(el)
        if p is not None and el in list(p):
            p.remove(el)
    for w in skjul - fjern:
        w.attrib["visible"] = "false"
    _tett_hull(rot)
    # non-ASCII as character references, the way Workbench writes them
    ut = re.sub(r"^<\?xml[^>]*\?>\s*", "", ET.tostring(rot, encoding="us-ascii").decode("ascii"))
    m = re.search(r'text="(3[1-7]\d\.\d{2,3}) ?\|', ut)
    if m and m.group(1) != nr:
        ut = ut.replace(f'text="{m.group(1)}', f'text="{nr}').replace(m.group(1).replace(".", "$2e"), nr.replace(".", "$2e"))
    # the building the page was drawn for is not this one: "360.001 | Ventilasjonsaggregat Bygg G" keeps the kind only
    ut = re.sub(r'(text="3[1-7]\d\.\d{2,3} ?\|[^"]*?)\s+(?:Bygg|Blokk|Fl&#248;y|Fløy|Hus|Del)\s+[\w&#;-]{1,12}(?=")', r"\1", ut, count=1)
    ut = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n' + ut
    dekket = {d for o in funnet for d in o[len(plant.base) + 1:].split("/") if d in plant.koder}
    return {"xml": ut, "funnet": len(funnet), "mangler": sorted(mangler), "ekstra": ekstra, "dekket": len(dekket)}


def _poeng(r: dict, plant: _Plant) -> float:
    return r["funnet"] - 0.7 * len(r["mangler"]) + 4.0 * r["dekket"] / max(1, len(plant.koder))


def _tett_hull(rot: ET.Element) -> None:
    """A tank or a heater the plant does not have leaves the pipe it stood in cut in two: the pipe is joined again. A gap
    where something still stands, or a narrow one where another pipe crosses, is left as it was drawn."""
    for c in rot.iter("CanvasPane"):
        try:
            if float((c.get("viewSize") or "0,0").split(",")[0]) < 900:
                continue
        except ValueError:
            continue
        linjer, bokser = [], []
        for e in c:
            if e.tag == "Line" and e.get("geom"):
                p = [tuple(float(v) for v in q.split(",")) for q in e.get("geom").split()]
                linjer.append((e, p))
                xs, ys = [q[0] for q in p], [q[1] for q in p]
                bokser.append((min(xs), min(ys), max(xs), max(ys)))
            elif e.get("layout") and (e.tag in ("Picture", "PxInclude") or e.get("image")):
                try:
                    x, y, w, h = (float(v) for v in e.get("layout").split(",")[:4])
                except ValueError:
                    continue
                bokser.append((x, y, x + w, y + h))
        vann = [(e, min(p[0][0], p[1][0]), max(p[0][0], p[1][0]), p[0][1]) for e, p in linjer if len(p) == 2 and abs(p[0][1] - p[1][1]) < 1 and abs(p[0][0] - p[1][0]) > 60]
        for e, _, slutt, y in vann:
            for e2, start, _, y2 in vann:
                if e2 is e or abs(y - y2) > 1 or e.get("stroke") != e2.get("stroke") or not 25 < start - slutt < 160:
                    continue
                if any(a < start - 2 and b > slutt + 2 and t < y + 25 and u > y - 25 for a, t, b, u in bokser):
                    continue
                ny = ET.Element("Line", {k: v for k, v in e.attrib.items() if k in ("stroke", "pen")} | {"geom": f"{slutt:.1f},{y:.1f} {start:.1f},{y:.1f}"})
                c.insert(list(c).index(e), ny)
                break


def system_base(spec: dict, s: dict) -> str | None:
    """The station folder of a system: the folder pair named after it (…/$3320/$3012), else the folder its
    components share."""
    import nabo_bog as nb
    import nabu_mal
    import nabu_px as nx
    husk = s.setdefault("_mappe", {})                    # asked for many times over, and the answer is the same for one list of points
    if (n_ := id(spec.get("enheter"))) in husk:
        return husk[n_]
    nr = s["id"].split(" ")[0]
    antall: dict[str, int] = {}
    if "." in nr:
        a, b = (nb.slot(x) for x in nr.split(".", 1))
        en_mappe = re.compile(rf"[A-Z]{re.escape(nr.replace('.', '_'))}")
        for k in s["komp"].values():
            for p in k["punkter"]:
                d = nx._ord(spec, p["enhet"], p["sti"], p["slot"])[5:].split("/")
                en = next((i for i, x in enumerate(d[:-1]) if en_mappe.fullmatch(x)), None)
                if en is not None:                      # V320_001: one folder for the system and its number
                    antall["/".join(d[:en + 1])] = antall.get("/".join(d[:en + 1]), 0) + 1
                    continue
                for i in range(len(d) - 2):
                    if d[i] in (a, "s" + nr.split(".")[0]) and d[i + 1] == b:             # s335/001 is how some controllers must spell a name that starts with a digit
                        antall["/".join(d[:i + 2])] = antall.get("/".join(d[:i + 2]), 0) + 1
                        break
    if antall:                                           # the number stands in several places: the one with most of its signals is the system
        husk[n_] = max(antall, key=antall.get)
        return husk[n_]
    m = nabu_mal.system_mappe(spec, s)
    husk[n_] = m[5:] if m and m.startswith("slot:") else m
    return husk[n_]


def system_mapper(spec: dict, s: dict) -> set[str]:
    """Every folder that is this system: b11/320/001 and bDMPARK/320/001 have the same number and signals on one page."""
    import nabo_bog as nb
    import nabu_px as nx
    nr = s["id"].split(" ")[0]
    ut = {system_base(spec, s)} - {None}
    if "." in nr:
        a, b = (nb.slot(x) for x in nr.split(".", 1))
        for k in s["komp"].values():
            for p in k["punkter"]:
                d = nx._ord(spec, p["enhet"], p["sti"], p["slot"])[5:].split("/")
                if (i := next((i for i in range(len(d) - 2) if d[i] in (a, "s" + nr.split(".")[0]) and d[i + 1] == b), None)) is not None:
                    ut.add("/".join(d[: i + 2]))
    return ut


def kjente_stier(spec: dict, an: dict) -> set[str]:
    """Every folder and point of the plant by station path."""
    import nabu_mal
    if "_kjent" not in an:
        an["_kjent"] = {k[5:] if k.startswith("slot:") else k for k in nabu_mal.kjente(spec, an)}
    return an["_kjent"]


def plant_for(spec: dict, an: dict, s: dict) -> _Plant | None:
    import nabu_px as nx
    base = system_base(spec, s)
    if not base:
        return None
    kjente_stier(spec, an)
    p0 = next((p for k in s["komp"].values() for p in k["punkter"]), None)
    enhet = nx._enhet_ord(spec, p0["enhet"]) if p0 else ""
    import nabu_sentral
    pl = _Plant(base, an["_kjent"], enhet[5:] if enhet.startswith("slot:") else enhet)
    pl.ute = nabu_sentral._utefoler(spec, an, p0["enhet"] if p0 else None) or ""
    return pl


@functools.lru_cache(maxsize=1024)
def _refs(xml: str) -> tuple[str, ...]:
    """The paths a page reads, relative or absolute, as written (decoded once)."""
    ut = set(re.findall(r'ord="(slot:[^"]*)"', xml))
    ut |= {_dec(v) for v in re.findall(r"=s:(slot\$3a[^|\"]+|station\$3a\$7cslot\$3a\$2fDrivers[^|\"]+)", xml)}
    ut = {re.sub(r"(\|view:.*|/set|\|bql:.*)$", "", o.replace("station:|", "")) for o in ut}
    return tuple(sorted(o for o in ut if o not in ("slot:", "slot:device") and "schedules" not in o))


def _forhand(xml: str, plant: _Plant) -> float:
    """A quick guess of how well a page fits, before it is fitted: found minus missing of the paths it reads."""
    f = m = 0
    for o in _refs(xml):
        v = o[5:]
        hit = _rebase_abs(v, plant) if v.startswith("/Drivers") else plant.finn(v)
        if hit:
            f += 1
        else:
            m += 1
    return f - 0.7 * m


def gjenvinner(s: dict) -> str | None:
    """The kind of heat recovery of a ventilation unit, from its components and texts: rotary, cross or glycol."""
    tekst = " ".join(f"{k['navn']} {p.get('beskr') or ''} {p.get('navn') or ''}" for k in s["komp"].values()
                     for p in k["punkter"] if re.match(r"(LX|LR|LV|VGV|VV)", (k["navn"] or "").upper())
                     or re.search(r"gjenvinn|veksler|rotor", (p.get("beskr") or "").lower())).lower()
    if not tekst:
        return None
    if re.search(r"kryss|plate|motstr", tekst):
        return "cross"
    if re.search(r"glykol|væske|vaeske|batterigjenvinn|run.?around", tekst):
        return "glycol"
    if re.search(r"roter|rotor", tekst):
        return "rotary"
    return None


def beste(spec: dict, an: dict, s: dict):
    """The page for system s from the best fitting template, or None when no template fits well enough."""
    import nabu_px as nx
    plant = plant_for(spec, an, s)
    if plant is None:
        return None
    nr = s["id"].split(" ")[0]
    mappe = nx._mappe_for(spec)
    best = None
    utkast = lambda k: bool(re.search(r"(?<![a-zæøå])(master|mal|test\w*|kopi|copy|gammel|utkast|draft)(?![a-zæøå])", Path(k["navn"]).stem, re.I))
    kand = sorted(kandidater(s["system"]), key=lambda k: -_forhand(k["xml"], plant) + 60 * utkast(k))[:4]
    for k in kand:
        r = tilpass(k, plant, nr, mappe)
        if not r or r["funnet"] < 6 or r["funnet"] / (r["funnet"] + len(r["mangler"])) < 0.5:
            continue
        r["poeng"], r["kilde"], r["fil"] = _poeng(r, plant) - 60 * utkast(k), k["navn"], k["fil"]          # a draft beside the finished page
        if k["navn"].startswith("modul:"):
            # the module's ventilation pages differ only in the heat recovery they draw
            gj = gjenvinner(s) if s["system"] == "360" else None
            if gj and gj in k["navn"]:
                r["poeng"] += 3
            elif gj and any(x in k["navn"] for x in ("rotary", "cross", "glycol")):
                r["poeng"] -= 3
            if "view_system_" in k["navn"]:
                r["poeng"] -= 0.5           # the older pages, when a newer one fits as well
        if best is None or r["poeng"] > best["poeng"]:
            best = r
    if best is None:
        return None
    t = nx.Tegning(1300, 650, nr)
    t.xml = best["xml"]
    t.mangler = best["mangler"]
    t.ekstra = best["ekstra"]
    t.kilde, t.fil = best["kilde"], best.get("fil")
    t.relativ = plant.base          # the page reads its signals relative to this folder: it is that folder's view
    ords = sorted({posixpath.normpath(plant.base + "/" + _dec(o)) for o in re.findall(r'ord="slot:([^"/|][^"|]*)', t.xml)}
                  | {posixpath.normpath(plant.base + "/" + _dec(o)) for o in re.findall(r"=s:slot\$3a([^|\"]+)", t.xml) if o != "NA"})
    t.f = [{"t": "inc", "fil": "mal", "x": 0, "y": 0, "w": 0, "h": 0, "navn": nr, "vars": {str(i): "slot:" + o for i, o in enumerate(ords)}}]
    return t
