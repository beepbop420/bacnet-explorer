"""NABU: the heating, cooling and tap water pictures, made from the module's templates the way the plants use them.

The module's heating template (view_system_320.px) is a whole central: the main line on the left, one column 270 px
wide per circuit rising from it (320.002, 320.003 ...), and a card per system under Betjening. The plants use it as it
is: one picture on the 320 folder of each controller, the circuits being the systems 320.031, 320.032 ..., the main
line 320.030, the side before the heat exchanger 320.012, and the canvas made wider when there are more circuits than
columns. Cooling (cool_central.px) and tap water (sanitary_central.px) are built the same way. So here:

* the systems of one kind on one controller are one group (…/A/$3320);
* the system before the exchanger, the main line and the circuits are told apart by their descriptions and parts;
* each circuit gets a copy of the template column, side by side 270 px apart, and the canvas grows with them;
* the parts stand where the plants' own pages have them (see HUS below): the exchanger, the main line's sensors, its
  differential pressure and its pump in fixed places, a valve numbered 4x as a three-way valve on the supply, one
  numbered 5x on the return with the bypass above it, and a circuit that serves one room ends in a box for that room;
* circuits that live on another controller but belong to this main line by number (320.041 to 320.040) stand here too;
* what the plant does not have is taken out: includes with no signal, the empty placeholders (energy and water
  meters), the drafting guides (the 270 px and 70 px marks), and symbols whose code (IE001, NW001) is not in the plant;
* each system gets the template's card under Betjening, with its curve and setpoints, and the log shows the
  temperatures of the main line and the circuits.

The user chooses: 'spredt' gives one picture per kind (320, 370 ...) per controller, 'samlet' one Energisentral per
controller with every kind but ventilation. Nothing is drawn that the templates do not have.
"""
from __future__ import annotations

import copy
import functools
import posixpath
import re
import xml.etree.ElementTree as ET

import nabu_inc
import nabu_kilder as nk
import nabu_modul as nm
import nabu_regler

TYPER = ("320", "370", "330", "310")          # all but ventilation
KJOLIG = ("370", "330", "350")                 # drawn in the colours of cooling
MAL = {"320": "view_system_320.px", "370": "thermal/cool_central.px", "330": "thermal/cool_central.px", "350": "thermal/cool_central.px",
       "310": "thermal/sanitary_central.px"}
ENERGI = "320/Energisentral.px"
_KOL = re.compile(r"^3[1-7]0\.\d{3}$")
_UTSTYR = re.compile(r"^([A-Za-z]{2,4})(\d{2,4})")          # a component of the system itself, not a room (A044)
_ROM = re.compile(r"(^|\.)(Rom|[A-Z]\d{3})(\.|$)")
_SYSMAPPE = re.compile(r"^\$3\d{3}$")
# where the plants' own heating pages place things when there is a side before the exchanger (canvas x)
HUS = {"veksler": 180.0, "RT": 250.0, "RP": 320.0, "JP": 420.0}
KURSORD = (("radiator", "Radiatorkurs"), ("gulvvarme", "Gulvvarmekurs"), ("takvarme", "Takvarmekurs"), ("ventilasjon", "Ventilasjonskurs"),
           ("snøsmelt", "Snøsmeltekurs"), ("gatevarme", "Gatevarmekurs"), ("bereder", "Berederkurs"), ("varmtvann", "Berederkurs"),
           ("tappevann", "Tappevannskurs"), ("konvektor", "Konvektorkurs"), ("aerotemper", "Aerotemperkurs"), ("luftport", "Luftportkurs"),
           ("varmebatteri", "Ventilasjonskurs"), ("fancoil", "Fancoilkurs"), ("kjølebaffel", "Kjølebaffelkurs"), ("kjølebatteri", "Ventilasjonskurs"))


# the same said with a folder: RAD_SYD.SB_AO, Gulvvarme.JP401, Hovedstokk.SB
KURSMAPPE = ((r"hovedstokk|hovedkurs|hovedpumper?", "Hovedstokk"), (r"rad(?:iator(?:er|kurs)?|kurs)?", "Radiatorkurs"), (r"gulv(?:varme|v)?(?:kurs)?", "Gulvvarmekurs"), (r"takvarme(?:kurs)?|str[åa]levarme", "Takvarmekurs"),
             (r"vent(?:ilasjon|kurs|ilasjonskurs)?", "Ventilasjonskurs"), (r"sn[øo](?:smelt(?:e(?:anlegg)?)?)?", "Snøsmeltekurs"), (r"konvektor(?:er|kurs)?", "Konvektorkurs"), (r"aerotemper(?:e|kurs)?", "Aerotemperkurs"),
             (r"fancoil(?:s|kurs)?", "Fancoilkurs"), (r"kj[øo]lebaff(?:el|ler)|bafler|baffel", "Kjølebaffelkurs"), (r"bereder(?:kurs)?", "Berederkurs"))
_HVOR = {"nord": "nord", "syd": "syd", "sor": "sør", "sør": "sør", "soer": "sør", "ost": "øst", "øst": "øst", "oest": "øst", "vest": "vest"}


@functools.lru_cache(maxsize=8192)
def _kursord(x: str) -> str | None:
    return next((n for m, n in KURSMAPPE if re.fullmatch(m, x, re.I)), None)


def _navn_i_mapper(s: dict) -> str:
    """Radiatorkurs syd from RAD_SYD.SB_AO: what a circuit is called in its tags, when its descriptions say no more than valve
    and pump. Two folders with different names are two things, and then none of them is the name of the system."""
    funnet: dict[str, set] = {}
    for k in s["komp"].values():
        d = [x for q in (*k.get("ledd", ()), k["navn"] or "") for x in re.split(r"[_. -]+", nm._dec(str(q))) if x]
        for i, x in enumerate(d):
            navn = _kursord(x)
            if navn:
                funnet.setdefault(navn, set()).add(" ".join(_HVOR[q.lower()] for q in d[i + 1:i + 2] if q.lower() in _HVOR))
    if len(funnet) != 1:
        return ""
    navn, steder = next(iter(funnet.items()))
    sted = next(iter(steder)) if len(steder) == 1 else ""
    return f"{navn} {sted}".strip()


# --------------------------------------------------------------------------- geometry of a canvas child
def _boks(el: ET.Element) -> tuple[float, float, float, float] | None:
    if "layout" in el.attrib:
        try:
            x, y, w, h = (float(v) for v in el.attrib["layout"].split(",")[:4])
        except ValueError:
            return None
        return x, y, x + w, y + h
    if el.tag in ("Rect", "Ellipse") and "geom" in el.attrib:
        n = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", el.attrib["geom"])]
        return (n[0], n[1], n[0] + n[2], n[1] + n[3]) if len(n) >= 4 else None
    if "geom" in el.attrib:
        n = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", el.attrib["geom"])]
        if len(n) >= 4:
            return min(n[0::2]), min(n[1::2]), max(n[0::2]), max(n[1::2])
    return None


def _flytt(el: ET.Element, dx: float, dy: float = 0.0) -> None:
    if "layout" in el.attrib:
        d = el.attrib["layout"].split(",")
        d[0], d[1] = f"{float(d[0]) + dx:.1f}", f"{float(d[1]) + dy:.1f}"
        el.attrib["layout"] = ",".join(d)
    if el.tag in ("Rect", "Ellipse") and "geom" in el.attrib:        # x, y and then the size, which stays
        n = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", el.attrib["geom"])]
        el.attrib["geom"] = ",".join(f"{v:.1f}" for v in [n[0] + dx, n[1] + dy, *n[2:]])
    elif "geom" in el.attrib:
        el.attrib["geom"] = re.sub(r"(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)",
                                   lambda m: f"{float(m.group(1)) + dx:.1f},{float(m.group(2)) + dy:.1f}", el.attrib["geom"])


def _strekk(el: ET.Element, x_fra: float | None, x_til: float | None) -> None:
    """A horizontal line given new ends."""
    n = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", el.attrib["geom"])]
    y = n[1]
    a, b = min(n[0], n[2]), max(n[0], n[2])
    el.attrib["geom"] = f"{x_fra if x_fra is not None else a:.1f},{y:.1f} {x_til if x_til is not None else b:.1f},{y:.1f}"


def _midt(b) -> tuple[float, float]:
    return (b[0] + b[2]) / 2, (b[1] + b[3]) / 2


def _over(a, b, luft: float = 0.0) -> bool:
    return a[0] - luft < b[2] and b[0] - luft < a[2] and a[1] - luft < b[3] and b[1] - luft < a[3]


# --------------------------------------------------------------------------- the plant: groups and roles
class _Sys:
    """One system as a part of a central: its folder, its components and what it is."""

    def __init__(self, spec: dict, an: dict, s: dict):
        self.s, self.nr = s, s["id"].split(" ")[0]
        self.plant = nm.plant_for(spec, an, s)
        self.base = self.plant.base if self.plant else None
        self.komp: dict[str, str] = {}                    # code as written (RT41, JP41/JP42) -> station path
        steder = [(self.base, self.plant.under)] if self.plant else []
        if self.plant and len(s["enheter"]) > 1:
            # the meter on one controller and the sensors on another: one system, with a folder on each
            for e in s["enheter"]:
                del_ = {"id": s["id"], "komp": {n: dict(k, punkter=q) for n, k in s["komp"].items() if (q := [p for p in k["punkter"] if p["enhet"] == e])}}
                p2 = nm.plant_for(spec, an, del_) if del_["komp"] else None
                if p2 and p2.base not in [b for b, _ in steder]:
                    steder.append((p2.base, p2.under))
            self.plant.under = sorted({o for _, u in steder for o in u})
        for b, under in steder:
            for o in under:
                d = o[len(b) + 1:].split("/")
                over = b
                if d[0] == "Diverse" and len(d) > 1:
                    d, over = d[1:], f"{b}/Diverse"
                if m_ := _UTSTYR.match(nm._dec(d[0])):
                    flat = re.match(r"^([A-Za-z]{2,4}\d{2,4})_[A-Za-z]", d[0]) if len(d) == 1 else None     # JP401_S: a signal of JP401
                    kode = flat.group(1) if flat else d[0]
                    self.komp.setdefault(nm._dec(kode), f"{over}/{kode}")
        # Hovedstokk/SB_AO, RAD/SYD_SB_AO: a valve with no number, in a folder named after what it serves. One of a kind, and it is the system's
        for pre in ("SB", "JP"):
            uten = {o[:m_.end()] for b, under in steder for o in under if (m_ := re.match(rf"{re.escape(b)}(?:/[^/]+)*?/(?:[^/]*_)?{pre}(?=[/_])", o))}
            if len(uten) == 1 and not any(re.match(rf"{pre}\d", c, re.I) for c in self.komp):
                self.komp[f"{pre}401"] = next(iter(uten))
        tekst = " ".join(str(p.get("beskr") or "") for k in s["komp"].values() for p in k["punkter"]).lower()
        self.tekst = tekst
        self.beskr: dict[str, str] = {}
        self.art: dict[str, str] = {}
        import nabu_px as nx
        for k in s["komp"].values():
            for p in k["punkter"]:
                o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])
                o = o[5:] if o.startswith("slot:") else o
                self.beskr[o], self.art[o] = str(p.get("beskr") or ""), p["art"]
        if self.plant:
            self.plant.art = self.art                     # nabu_inc asks whether a lone point is on/off or a value
        self.alle_v = (spec.get("valg") or {}).get("sys") or {}
        self.v = self.alle_v.get(s["id"]) or {}      # what the user chose for this system
        i_mapper = _navn_i_mapper(s)
        if i_mapper and i_mapper.lower() not in tekst:
            self.tekst = tekst = f"{tekst} {i_mapper.lower()}"
        self.auto_navn = _systemnavn(s, tekst)
        if i_mapper.startswith(self.auto_navn + " "):                 # Radiatorkurs syd says more than Radiatorkurs
            self.auto_navn = i_mapper
        self.navn = self.v.get("navn") or self.auto_navn
        self.rom = self._rom()

    def _rom(self) -> dict[str, str]:
        """The rooms the system serves, by name: a folder named after a room (E137), or one inside Rom."""
        ut: dict[str, str] = {}
        if not self.plant:
            return ut
        for o in self.plant.under:
            d = o[len(self.base) + 1:].split("/")
            if len(d) > 1 and re.match(r"^[A-ZÆØÅ]?\d{3}\w?(\D|$)", nm._dec(d[0])):
                ut.setdefault(nm._dec(d[0]), f"{self.base}/{d[0]}")
            elif len(d) > 2 and d[0] == "Rom":
                ut.setdefault(nm._dec(d[1]), f"{self.base}/Rom/{d[1]}")
        return ut

    def tvilling(self, o: str) -> bool:
        """Two pumps in one: JP41/JP42 as one component, or signals for an A and a B."""
        navn = nm._dec(o.rsplit("/", 1)[-1])
        under = [nm._dec(p[len(o) + 1:]) for p in self.plant.under if p.startswith(o + "/")] if self.plant else []
        return bool(re.search(r"/", navn)) or (any(re.search(r"(Drift|Feil|Au|Start)_?B$", u) for u in under))

    def er_kurs(self, hoved: "_Sys | None") -> bool:
        """A circuit: something that flows, or rooms fed from this main line (320.044 to 320.040)."""
        return (self.har("RT", "4") or self.har("RT", "5") or self.har("JP") or self.har("SB")
                or bool(self.rom and hoved and _dekade(self.nr) == _dekade(hoved.nr)))

    def bereder(self) -> bool:
        if self.v.get("rolle"):
            return self.v["rolle"] == "bereder"
        return "bereder" in self.navn.lower() or bool(re.search(r"\bbereder|varmtvannsber|\bvvb\b", self.tekst))

    def har(self, pre: str, forste: str | None = None) -> bool:
        if pre == "SB" and forste is None:
            return bool(self._av("SB", "4") or self._av("SB", "5"))
        return bool(self._av(pre, forste))

    def _av(self, pre: str, forste: str | None = None) -> list[tuple[str, str]]:
        ut = []
        for c, o in self.komp.items():
            m = _UTSTYR.match(c)
            if m and m.group(1).upper() == pre and (forste is None or m.group(2)[0] == forste):
                ut.append((c, o))
        return sorted(ut, key=lambda x: (int(_UTSTYR.match(x[0]).group(2)), x[0]))

    def rolle(self, kode: str) -> str | None:
        """The plant's part in the place of the template's: its RT401 is the supply sensor, RT501 the return, JP401 the
        first pump and JP501 the second, SB401 the valve. Other codes only as written (IE001 is an IE001)."""
        m = _UTSTYR.match(kode)
        if not m:
            return None
        pre, nr = m.group(1).upper(), m.group(2)
        if pre == "RT":
            kand = self._av("RT", nr[0])
            return kand[0][1] if kand else None
        if pre in ("JP", "SB", "RP", "LV"):
            kand = [x for x in self._av(pre) if pre != "SB" or _UTSTYR.match(x[0]).group(2)[0] in "45"]
            i = 1 if (pre == "JP" and nr[0] == "5") or nr[-1] == "2" else 0
            return kand[i][1] if len(kand) > i else None
        return None

    def punkt_ord(self, o: str) -> bool:
        """Whether a station path is a point (nothing under it)."""
        return bool(self.plant) and not any(x.startswith(o + "/") for x in self.plant.under)


def _systemnavn(s: dict, tekst: str) -> str:
    """What the people call it, from the descriptions: Radiatorkurs, Gulvvarmekurs, Hovedstokk, Før nærvarmeveksler."""
    if re.search(r"fjernvarme", tekst) and re.search(r"pumpe|nett|inntak|hovedveksler", tekst):
        return "Fjernvarme inn"
    m = re.search(r"\bf(?:ø|o)r (?:(nær|fjern)varme)?veksler(?: (nær|fjern)varme)?", tekst)
    if m:
        k = m.group(1) or m.group(2)
        return f"Før {k}varmeveksler" if k else "Før veksler"
    teller: dict[str, int] = {}
    kald = s["system"] in KJOLIG
    tekst = re.sub(r"\bvent\w*\.?\s?kurs\b", "ventilasjonskurs", tekst)               # Turtemperatur Vent.kurs
    for w in re.findall(r"[a-zæøå]+", tekst):
        if kald and re.match(r"(varme|radiator|gulvvarme)", w):                      # a text that came along from the heating does not name the cooling
            continue
        if (w.endswith("kurs") and len(w) > 5 and w != "varmekurs") or w == "hovedstokk":
            teller[w] = teller.get(w, 0) + 1
    if teller:
        w = max(teller.items(), key=lambda x: x[1])[0]
        return w[:1].upper() + w[1:]
    treff = [(len(re.findall(ordet, tekst)), navn) for ordet, navn in KURSORD if ordet in tekst]
    if treff:
        return max(treff, key=lambda x: x[0])[1]
    if re.search(r"romtemperatur|rommodus|varmep[åa]drag", tekst):
        return "Radiatorkurs"
    return "Varmekurs" if "varmekurs" in tekst and not kald else ""


def _er_primar(x: _Sys) -> bool:
    return bool(re.search(r"\bf(?:ø|o)r (?:nærvarme)?veksler|\bnærvarme|\bfjernvarme|\bprimær", x.tekst))


def _er_en_kurs(x: _Sys) -> bool:
    """One the people themselves call a circuit for something: it is not the main line of the others because it stands first."""
    return bool(re.search(r"kurs$", x.auto_navn, re.I)) and not re.search(r"^(hoved|varme|kj[øo]le)\w*kurs$", x.auto_navn, re.I)


def _bare_ute(x: _Sys) -> bool:
    """A system that only holds the outdoor sensors."""
    return not (x.har("JP") or x.har("SB") or x.har("RT", "4") or x.har("RT", "5"))


def _roller(medl: list[_Sys], sentral: bool = False) -> tuple[_Sys | None, _Sys | None, list[_Sys]]:
    """(the side before the exchanger, the main line, the circuits) of one group. What the user chose wins. sentral: the main
    line is in a central beside them, so none of these has to be it."""
    medl = [x for x in medl if x.v.get("rolle") != "skjult"]

    def valgt(r: str) -> _Sys | None:
        return next((x for x in medl if x.v.get("rolle") == r), None)
    fri = [x for x in medl if not x.v.get("rolle")]
    primar = valgt("primar") or next((x for x in fri if _er_primar(x) and (x.har("RT", "4") or x.har("SB"))), None)
    rest = [x for x in fri if x is not primar]

    def hoved_poeng(x: _Sys) -> float:
        return (3 * ("hovedstokk" in x.tekst) + 2 * x.har("JP") + x.har("RP") + (x.nr.endswith("0"))
                - 0.01 * int(re.sub(r"\D", "", x.nr) or 0) / 1000)
    kandidater = [x for x in rest if (x.har("JP") and x.nr.endswith("0")) or "hovedstokk" in x.tekst or x.har("RP")]
    if not kandidater and not valgt("hoved"):
        kandidater = [x for x in rest if x.nr.endswith("0") and not x.rom] or [x for x in rest if not sentral and x.har("JP") and len(rest) > 1 and x is rest[0] and not _er_en_kurs(x)]
    hoved = valgt("hoved") or (max(kandidater, key=hoved_poeng) if kandidater else None)
    if primar and hoved is None and not primar.v.get("rolle"):
        primar, hoved = None, primar                 # the district heating comes in and nothing stands after it: that is the line the circuits hang on
    kurser = [x for x in medl if x is not hoved and x is not primar and (x.v.get("rolle") in ("kurs", "bereder") or x.er_kurs(hoved))]
    return primar, hoved, _sorter(kurser)


def _sorter(kurser: list[_Sys]) -> list[_Sys]:
    """In the user's order where there is one, else by number with the tap water last."""
    return sorted(kurser, key=lambda x: (x.v["rekke"] if isinstance(x.v.get("rekke"), (int, float)) else 500 + 400 * x.bereder(), x.nr))


def _dekade(nr: str) -> str:
    """320.041 and 320.044 hang on 320.040: the number without its last digit."""
    return nr[:-1]


def _utefoler(spec: dict, an: dict, enhet: str | None) -> str | None:
    """The outdoor sensor: a temperature whose description says outdoor, of this controller or else of another one.
    Every system asks, so the answer is kept with the analysis."""
    husk = an.setdefault("_ute", {})
    nokkel = (nx_sted(spec), enhet)
    if nokkel not in husk:
        if (felles := (nokkel[0], None)) not in husk:
            husk[felles] = _utefoler_i(spec, an, None) or _utefoler_navn(spec, an)
        husk[nokkel] = (enhet is not None and _utefoler_i(spec, an, enhet)) or husk[felles]
    return husk[nokkel]


def nx_sted(spec: dict) -> tuple[str, str]:
    import nabu_px as nx
    return nx._sted(spec)


def _utefoler_navn(spec: dict, an: dict) -> str | None:
    """A value that comes over another bus has no component code, and is simply called Utetemp."""
    import nabu_px as nx
    for s in sorted(an["systemer"], key=lambda q: q["id"]):
        for k in s["komp"].values():
            for p in k["punkter"]:
                if p["art"] == "num" and re.fullmatch(r"ute_?temp(eratur)?([_.][PM]V)?", str(p.get("orig") or p["slot"] or ""), re.I):
                    o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])
                    return o[5:] if o.startswith("slot:") else o
    return None


def _utefoler_i(spec: dict, an: dict, enhet: str | None) -> str | None:
    import nabu_px as nx
    for s in sorted(an["systemer"], key=lambda q: q["id"]):
        if not s["system"].startswith("3"):
            continue
        for k in s["komp"].values():
            for p in k["punkter"]:
                if (enhet is not None and p["enhet"] != enhet) or p["art"] == "bool":
                    continue
                kode = (p.get("orig") or p["slot"] or "").upper()
                if kode in ("PV", "MV"):                       # RT901.PV: the sensor is the folder
                    kode = (k["navn"] or "").upper()
                b = str(p.get("beskr") or "").lower()
                if re.match(r"RT\d", kode) and re.search(r"\bute(temp|temperatur)?\b|utendørs|outdoor", b) and not re.search(r"\b(tur|retur)\b", b):
                    o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])
                    return o[5:] if o.startswith("slot:") else o
    return None


def plan(spec: dict, an: dict) -> list[dict]:
    """The central pictures to make: [{"side", "base", "typer": {typ: [system]}, "tittel", "pref"}]. Cached on the analysis."""
    valg = spec.get("valg") or {}
    inn = valg.get("bilder") or {}
    if not inn.get("varme", True) or not valg.get("maler", True):
        return []
    nokkel = ("_sentral", valg.get("energi", "spredt"))
    if an.get("_sentral_n") == nokkel:
        return an["_sentral"]
    grupper: dict[str, dict[str, list[_Sys]]] = {}
    samlet = valg.get("energi", "spredt") == "samlet"
    smaa: dict[str, list[_Sys]] = {"350": [], "310": []}          # what is no central of its own, for the one picture that has everything
    import nabu_samlesys
    for s in an["systemer"]:
        typ_ = s["system"]
        if s.get("maskin"):                     # a machine is a source on a line, never the line
            continue
        if samlet and typ_ == "350":
            x = next(q for q in alle_sys(spec, an) if q.s is s)
            if x.base and nabu_samlesys.er_samlet(x):
                typ_ = "370"                    # process cooling with a machine and circuits of its own is a cooling central like any other
            elif x.base and x.er_kurs(None):
                smaa["350"].append(x)
        if typ_ not in TYPER:
            continue
        x = next(q for q in alle_sys(spec, an) if q.s is s)
        if not x.base or x.base.count("/") < 3:
            continue
        typmappe = x.base.rsplit("/", 1)[0]
        grupper.setdefault(typmappe.rsplit("/", 1)[0], {}).setdefault(typ_, []).append(x)
    deler: list[dict] = []
    for enhet_mappe, typer in sorted(grupper.items()):
        for typ in TYPER:
            medl = typer.get(typ)
            if not medl or not nk.modul_fil(f"{nk.TC2}/view/templates/{MAL[typ]}"):
                continue
            # a central kept in one system is a page of its own, taken apart by its descriptions
            for x in [x for x in medl if nabu_samlesys.er_samlet(x)]:
                q = nabu_samlesys.del_opp(x, valg.get("sys") or {})
                if not (q["kurser"] or q["kilder"] or q["skjulte"]):
                    continue
                medl = [y for y in medl if y is not x]
                deler.append({"i_gruppa": [x], "primar_mer": [], "enhet_mappe": enhet_mappe, "typ": typ, "typmappe": x.base, "primar": None, "hoved": q["hoved"], "kurser": q["kurser"],
                              "alle": [x], "pref": x.nr, "kilder": q["kilder"], "tank": q["tank"], "samlesys": x, "skjulte": q["skjulte"], "fra_gata": q["fra_gata"]})
            if not medl:
                continue
            primar, hoved, kurser = _roller(medl, len(medl) < len(typer[typ]))
            if typ != "320":
                primar = None                   # only heating has a side before an exchanger
                if hoved is None and typ == "310":
                    hoved = max(medl, key=lambda x: len(x.komp))
                    kurser = [x for x in kurser if x is not hoved]
            if not (hoved or kurser or primar) and not any(x.rom for x in medl):
                continue
            if typ == "310" and hoved and sum((hoved.har("JP", "4") or hoved.har("JP", "5"), hoved.har("RT", "4"), hoved.har("RT", "5"), hoved.har("SB"))) + bool(kurser) < 2:
                if samlet:
                    smaa["310"] += [x for x in medl if x.er_kurs(None)]
                continue                        # one pump is not a tap water system to draw: its signals stand in a table
            mer = [x for x in kurser if primar and _dekade(x.nr) == _dekade(primar.nr) and not x.v.get("rolle")
                   and not (x.har("JP") or x.har("SB"))] if hoved and primar and _dekade(hoved.nr) != _dekade(primar.nr) else []
            kurser = [g for x in kurser if x not in mer for g in _grener(x) if g.v.get("rolle") != "skjult"]
            deler.append({"i_gruppa": medl, "primar_mer": mer, "enhet_mappe": enhet_mappe, "typ": typ, "typmappe": medl[0].base.rsplit("/", 1)[0],
                          "primar": primar, "hoved": hoved, "kurser": kurser, "alle": medl,
                          "pref": nm._dec(enhet_mappe.rsplit("/", 1)[1] if not enhet_mappe.endswith("/points") else enhet_mappe.rsplit("/", 2)[1])})
    # a circuit on another controller than its main line stands on the main line's page: 320.041 to 320.040
    for d in [d for d in deler if not d.get("samlesys") and (d["hoved"] is None or _bare_ute(d["hoved"]))]:
        for maal in deler:
            if maal is d or maal.get("samlesys") or maal["typ"] != d["typ"] or not maal["hoved"] or _bare_ute(maal["hoved"]) or not maal["hoved"].nr.endswith("0"):
                continue
            har = {x.nr for x in [maal["primar"], maal["hoved"], *maal["kurser"]] if x}
            flytt = [x for x in d["alle"] if _dekade(x.nr) == _dekade(maal["hoved"].nr) and x.nr not in har and x.er_kurs(maal["hoved"])
                     and x.v.get("rolle") != "skjult"]
            if not flytt:
                continue
            maal["kurser"] = _sorter(maal["kurser"] + flytt)
            maal["alle"] = maal["alle"] + flytt
            maal["ekstra_pref"] = maal.get("ekstra_pref", []) + [d["pref"]]
            d["kurser"] = [x for x in d["kurser"] if x not in flytt]
    deler = [d for d in deler if d.get("samlesys") or d["kurser"] or d["primar"] or (d["hoved"] and not _bare_ute(d["hoved"]))]
    for typ, l in smaa.items() if samlet else ():
        # process cooling is many small circuits on many controllers
        q = _sorter([x for x in l if x.v.get("rolle") != "skjult"])
        if q:
            deler.append({"i_gruppa": l, "primar_mer": [], "enhet_mappe": q[0].base.rsplit("/", 2)[0], "typ": typ, "typmappe": q[0].base.rsplit("/", 1)[0], "primar": None, "hoved": None,
                          "kurser": q, "alle": q, "pref": typ, "kursdel": True})
    sider: list[dict] = []
    import nabu_energi
    ekstra = nabu_energi.sider(spec, an, sider, deler)
    if samlet and deler:
        # one canvas for the whole plant; it sits where the heat comes in
        f = an.get("_forsyning") or {}
        rot = next((d for d in deler if d["typ"] == "320" and nabu_energi._navn(d) == f.get("kilde")), deler[0])
        sider.append({"deler": deler, "base": rot["enhet_mappe"], "pref": rot["pref"], "samlet": True})
    else:
        for d in deler:
            sider.append({"deler": [d], "base": d["typmappe"], "pref": d["pref"], "samlet": False}
                         | ({"tittel": f"{d['samlesys'].nr} - {'Varme' if d['typ'] == '320' else 'Tappevann' if d['typ'] == '310' else 'Kjøle'}{'sentral' if d['kilder'] or d['tank'] else 'anlegg'}"} if d.get("samlesys") else {}))
    # every controller of one building has the same place in front: then the controller is what tells them apart
    for typ in {d["typ"] for d in deler}:
        l_ = [sd for sd in sider if not sd["samlet"] and not sd["deler"][0].get("samlesys") and sd["deler"][0]["typ"] == typ]
        for sd in l_:
            if sum(q["pref"] == sd["pref"] for q in l_) > 1 or sd.get("_enh"):
                sd["_enh"] = True
        for sd in [q for q in l_ if q.get("_enh")]:
            sd["pref"] = nm._dec(sd["base"].split("/points", 1)[0].rsplit("/", 1)[-1])
    # file names: 320/320.px when there is one, 320/320_A.px per controller when there are more
    brukt: set[str] = set()
    for sd in sider:
        typ = sd["deler"][0]["typ"]
        likt = [x for x in sider if (x["samlet"] or x["deler"][0]["typ"] == typ) and not x["deler"][0].get("samlesys")]
        pref = re.sub(r"[^\w]+", "_", sd["pref"]).strip("_")[:60] or "1"
        if sd["samlet"]:
            navn = ENERGI
        else:
            navn = f"{sd['deler'][0]['samlesys'].nr.replace('.', '_')}.px" if sd["deler"][0].get("samlesys") else f"{typ}.px" if len(likt) == 1 else f"{typ}_{pref}.px"
            navn = f"{typ}/{navn}"
        if navn in brukt:                              # the same system on two controllers: the controller goes in the name
            rot_ = f"{navn[:-3]}_{re.sub(r'[^\w]+', '_', nm._dec(sd['base'].split('/points', 1)[0].rsplit('/', 1)[-1])).strip('_')[:60]}"
            navn, i = f"{rot_}.px", 2
            while navn in brukt:
                navn, i = f"{rot_}_{i}.px", i + 1
        brukt.add(navn)
        sd["side"] = navn
        sd["flere"] = len(likt) > 1 and not sd["samlet"]
    if not samlet:
        sider += ekstra
    an["_sentral"], an["_sentral_n"] = sider, nokkel
    dekt = {x.s["id"]: sd["side"] for sd in sider if not sd.get("hovedfordeling") for d in sd["deler"] for x in d["alle"]
            if x is d["hoved"] or x is d["primar"] or x in d["kurser"] or x in d["primar_mer"] or x is d.get("samlesys")}
    # the same system on another controller (its rooms), and a system of nothing but outdoor sensors, need no page either
    per_nr = {x.nr: sd["side"] for sd in sider if not sd.get("hovedfordeling") for d in sd["deler"] for x in [d["hoved"], d["primar"], *d["kurser"]] if x}
    for medl in (m for typer in grupper.values() for m in typer.values()):
        for x in medl:
            if x.s["id"] not in dekt and (x.nr in per_nr or _bare_ute(x)) and sider:
                hjemme = [sd["side"] for sd in sider if not sd.get("hovedfordeling") and any(d.get("enhet_mappe") == x.base.rsplit("/", 2)[0] for d in sd["deler"])]
                if x.nr in per_nr or hjemme:
                    dekt[x.s["id"]] = per_nr.get(x.nr) or hjemme[0]
    an["_sentral_sys"] = dekt
    return sider


def alle_sys(spec: dict, an: dict) -> list["_Sys"]:
    """Every system of the plant with its folder and parts, worked out once."""
    if "_alle_sys" not in an:
        an["_alle_sys"] = [_Sys(spec, an, s) for s in an["systemer"]]
    return an["_alle_sys"]


def kursinfo(x, r: str, valg: dict) -> dict:
    """A system or a circuit as the panel beside the page shows it."""
    kob = kobling(x, valg) if r in ("", "bereder") and hasattr(x, "tvilling") and x.komp else {}
    rom = r == "" and (len(x.rom) == 1 or bool(re.search(r"\brom [a-zæøå]?\d{3}", x.tekst)))
    return {"id": x.s["id"], "nr": x.nr, "navn": x.v.get("navn") or x.navn, "auto": x.auto_navn, "rolle": r,
            "ventil": kob.get("ventil", "") if r == "" else "", "side": kob.get("side", ""), "pumpested": kob.get("pumpe", ""), "ventilSikker": bool(kob.get("sikker", True)), "rom": rom,
            "boks": bool(x.v.get("boks", valg.get("romBoks", True) and bool(re.match(r"(gulv|tak)varme", x.navn, re.I)))) if rom else False}


def _mer(d: dict, kald: bool = False) -> list[dict]:
    """What there is to say about a part besides its circuits: where the tank is, and how the hot water is made."""
    ut = []
    if d.get("tank") and d.get("samlesys") is not None:
        x = d["samlesys"]
        ut.append({"slag": "tank", "id": x.s["id"], "nr": x.nr, "navn": "Akkumulatortank", "hvor": d["tank"]["hvor"], "sikker": d["tank"]["sikker"], "kald": d["typ"] != "320"})
    if d["typ"] == "310" and d.get("hoved") is not None and not d.get("samlesys"):
        x = d["hoved"]
        ut.append({"slag": "tapp", "id": x.s["id"], "nr": x.nr, "navn": "Tappevann", "kald": False, **tappvalg(x, " ".join(q.tekst for q in d["alle"]), _koder(d["alle"]))})
    return ut


def _styring(sd: dict, valg: dict) -> dict:
    """What the page was made from, for the panel beside it: the systems in order with name, part, valve and room."""
    if sd.get("hovedfordeling"):
        return {"type": "fordeling", "tittel": "Hovedfordeling", "under": "320", "deler": []}
    deler = []
    for d in sd["deler"]:
        rekke = [(d["primar"], "primar")] + [(d["hoved"], "hoved")] + [(k, "bereder" if k.bereder() else "") for k in d["kurser"]]
        med = {x.s["id"] for x, _ in rekke if x}
        skjult = [x for x in d.get("i_gruppa", d["alle"]) if x.v.get("rolle") == "skjult" and x.s["id"] not in med]
        ut = []
        for x, r in rekke + [(x, "skjult") for x in skjult]:
            if not x:
                continue
            ut.append(kursinfo(x, r, valg))
        deler.append({"navn": {"320": "Varme", "370": "Kjøling", "330": "Kjøling", "350": "Prosesskjøling", "310": "Tappevann"}.get(d["typ"], d["typ"]) + f" {d['typ']}", "systemer": ut})
    navn = _byggnavn(sd).strip()
    typ = "/".join(dict.fromkeys(d["typ"] for d in sd["deler"]))
    return {"type": "varme", "mer": [q for d in sd["deler"] for q in _mer(d)], "tittel": (navn or f"{typ} {deler[0]['navn'].rsplit(' ', 1)[0]}") if not sd["samlet"] else "Energisentral", "under": typ if navn else "", "deler": deler} | ({"koblinger": sd["noder"], "tattut": sd.get("tattut") or [], "former": bool(sd.get("former"))} if "noder" in sd else {})


def side_for(spec: dict, an: dict, s: dict) -> str | None:
    plan(spec, an)
    return (an.get("_sentral_sys") or {}).get(s["id"])


# --------------------------------------------------------------------------- the template, taken apart
class _Mal:
    def __init__(self, xml: str):
        self.rot = ET.fromstring(xml.encode("utf-8"))
        self.flyt = self.rot.find(".//FlowPane")
        self.lerret = next((c for c in self.rot.iter("CanvasPane") if float((c.get("viewSize") or "0,0").split(",")[0]) >= 800), None)
        w, h = (float(v) for v in self.lerret.get("viewSize").split(","))
        self.w, self.h = w, h
        self.kort = next((copy.deepcopy(rp) for rp in self.flyt if (c := rp.find(".//CanvasPane")) is not None
                          and (c.get("viewSize") or "").startswith(("350.0,", "350,"))), None)
        barn = list(self.lerret)
        self.kol = sorted([(b[0], b[2]) for el in barn if el.tag == "Label" and _KOL.match(el.get("text", "")) and (b := _boks(el))])
        self.kolb = (self.kol[1][0] - self.kol[0][0]) if len(self.kol) > 1 else (self.kol[0][1] - self.kol[0][0] if self.kol else 270.0)
        ror = [el for el in barn if el.tag == "Line" and (b := _boks(el)) and b[1] == b[3] and b[2] - b[0] >= 0.4 * w]
        self.ror = ror
        ys = sorted({_boks(el)[1] for el in ror})
        self.ytur, self.yret = (ys[0], ys[-1]) if ys else (h * 0.65, h * 0.75)
        self.ror_slutt = max((_boks(el)[2] for el in ror), default=w - 300)
        x0 = self.kol[0][0] if self.kol else float("inf")     # no circuit columns: the whole canvas is the main part
        self.region: dict[int, object] = {}
        for el in barn:
            self.region[id(el)] = self._region(el, x0)
        self.bilde_prefiks = next((mm.group(1) for el in self.rot.iter("Picture") if (mm := re.match(r"(module://[^/]+/symbols/)", el.get("image", "")))), "")
        self.modul = nk.modulnavn()
        self.inc_prefiks = next((m.group(1) for el in self.rot.iter("PxInclude")
                                 if (m := re.match(r"(module://[^/]+/px/.+?/include/)", el.get("ord", "")))), "")

    def _region(self, el: ET.Element, x0: float):
        b = _boks(el)
        if el.tag == "WebWidget" or b is None:
            return "ramme"
        if (el.tag == "Label" and re.fullmatch(r"\d+\s*px", el.get("text", "").strip())) or \
                (el.tag == "Line" and el.get("stroke", "").lower() in ("grey", "gray")):
            return "guide"
        if el in self.ror:
            return "ror"
        if el.tag == "Line" and b[0] == b[2] and abs(b[0] - self.ror_slutt) < 3 and b[1] <= self.ytur + 2 and b[3] >= self.yret - 2:
            return "ende"
        fot = b[1] > self.yret + 3 or (el.tag == "Line" and b[1] >= self.yret - 1 and b[3] > self.yret + 5)
        cx = _midt(b)[0]
        if cx < x0:
            return "fot_H" if fot else "H"
        for i, (a, z) in enumerate(self.kol):
            if a <= cx < a + self.kolb:
                return "fot" if fot else ("K", i)
        return "fot" if fot else "R"

    def kol_med_lv(self, i: int) -> bool:
        return any(self.region[id(el)] == ("K", i) and el.tag == "Label" and re.match(r"^LV\d", el.get("text", ""))
                   for el in self.lerret)


# --------------------------------------------------------------------------- binding
def _hale(raw: str) -> tuple[str, str] | None:
    """(the path after the template's system folder, what follows it: |view:..., /set) of an ord the template wrote."""
    v = raw.replace("station:|", "")
    if not v.startswith("slot:"):
        return None
    v = v[5:]
    hale = ""
    m = re.search(r"(\|view:.*|/set|\|bql:.*)$", v)
    if m:
        hale, v = m.group(1), v[:m.start()]
    deler = [d for d in v.split("/") if d and d != "."]
    idx = max((i for i, d in enumerate(deler) if _SYSMAPPE.match(d)), default=None)
    if idx is not None:
        deler = deler[idx + 1:]
    else:
        deler = [d for d in deler if d != ".."]
    return "/".join(deler), hale


class _Binder:
    def __init__(self, side_base: str, ute: str | None):
        self.base, self.ute = side_base, ute
        self.funnet: set[str] = set()
        self.mangler: set[str] = set()
        self.ekstra: dict[str, str] = {}                  # copies of the module's files that go along with the page

    def ord(self, o: str) -> str:
        if o == self.base:
            return "slot:"
        if o.startswith(self.base + "/"):
            return "slot:" + o[len(self.base) + 1:]
        if o.split("/")[1:3] == self.base.split("/")[1:3]:
            return "slot:" + posixpath.relpath(o, self.base)
        return "station:|slot:" + o

    def finn(self, raw: str, x: _Sys | None) -> str | None:
        """The station path in the plant for a path the template wrote, in the place of system x."""
        h = _hale(raw)
        if h is None:
            return None
        hale, _ = h
        deler = hale.split("/") if hale else []
        kode = next((nm._dec(d) for d in deler if _UTSTYR.match(nm._dec(d))), None)
        if kode and re.match(r"RT9\d\d", kode):
            o = self.ute
        elif x is None or not x.plant:
            o = None
        else:
            o = posixpath.normpath(x.base + "/" + hale) if hale else x.base
            if o not in x.plant.kjent:
                o = None
                j = next((i for i, d in enumerate(deler) if _UTSTYR.match(nm._dec(d))), None)
                if j is not None:
                    k = x.rolle(nm._dec(deler[j]))
                    if k:
                        rest = deler[j + 1:]
                        o = k + ("/" + "/".join(rest) if rest else "")
                        if rest and o not in x.plant.kjent:
                            o = None
                if o is None and kode and not re.match(r"(RT|JP|SB|RP|LV)\d", kode):
                    o = x.plant.finn(hale)
        if o is None:
            self.mangler.add(nm._dec(hale or raw))
            return None
        self.funnet.add(o)
        return o

    def ny_ord(self, raw: str, x: _Sys | None) -> str | None:
        o = self.finn(raw, x)
        if o is None:
            return None
        return self.ord(o) + (_hale(raw) or ("", ""))[1]


def _bind_inc(el: ET.Element, b: _Binder, x: _Sys | None) -> tuple[bool, str | None]:
    """Rebinds an include. (kept, the station path of its main signal)."""
    if "inc_vegg" in el.get("ord", ""):         # the outdoor sensor, whatever the template wrote there
        if not b.ute:
            return False, None
        b.funnet.add(b.ute)
        el.set("variables", f"slotPath=s:{nm._esc_var(b.ord(b.ute))}|slotPathSp=s:")
        return True, b.ute
    if el.get("ord", "").startswith("file:^px/Bygg/"):
        return False, None
    vars_ = el.get("variables")
    if vars_ is None:
        return False, None                      # a placeholder with nothing bound (an energy meter, a water meter)
    par, prim, noen = [], None, 0
    for d in vars_.split("|"):
        k, _, v = d.partition("=")
        if not v.startswith("s:") or nm._dec(v[2:]) in ("", "null"):
            par.append(d)
            continue
        o = b.finn(nm._dec(v[2:]), x)
        if o is None:
            if k in nm._PRIM and prim is None:
                return False, None
            par.append(f"{k}=s:" if k == "slotPathSp" else f"{k}=s:{nm._esc_var('slot:NA')}")
            continue
        noen += 1
        if k in nm._PRIM and prim is None:
            prim = o
        if k == "slotPathSp" and o == prim:
            par.append(f"{k}=s:")                # the template's sample: a sensor is not its own setpoint
            continue
        par.append(f"{k}=s:{nm._esc_var(b.ord(o) + (_hale(nm._dec(v[2:])) or ('', ''))[1])}")
    if not noen:
        return False, None
    el.set("variables", "|".join(par))
    if prim:
        # a twin pump include names its two pumps
        navn = nm._dec(prim.rsplit("/", 1)[-1])
        ab = navn.split("/") if "/" in navn else [navn, navn]
        for st in el.findall("String"):
            if st.get("name") == "nameJpA":
                st.set("value", ab[0])
            elif st.get("name") == "nameJpB":
                st.set("value", ab[-1])
    return True, prim


def _bind_widget(el: ET.Element, b: _Binder, x: _Sys | None) -> bool:
    """A widget with bindings of its own (a chiller symbol, a value): rebound, or False when the plant lacks it."""
    bindinger = [e for e in el.iter() if e.tag.endswith("Binding") and "ord" in e.attrib]
    if not bindinger:
        return True
    for e in bindinger:
        o = e.get("ord")
        if not (o.startswith("slot:") or o.startswith("station:|slot:")) or o in ("slot:", "slot:device"):
            continue
        ny = b.ny_ord(o, x)
        if ny is None:
            return False
        e.set("ord", ny)
    return True


def _dobbel(el: ET.Element) -> bool:
    return "duo" in el.get("ord", "")


def _velg_blant(inc: list[tuple[ET.Element, str]], x: _Sys | None) -> set[int]:
    """When the template offers the same part more than once (a single pump and a twin, a value and a symbol), one stays:
    the twin only for a twin pump, the symbol over the bare value, else the one most to the left."""
    bort: set[int] = set()
    per: dict[str, list[ET.Element]] = {}
    for el, prim in inc:
        per.setdefault(prim, []).append(el)
    for prim, liste in per.items():
        if len(liste) < 2:
            continue
        navn = nm._dec(prim.rsplit("/", 1)[-1])
        tvilling = "/" in navn or bool(x and x.plant and any(re.search(r"/(Drift|Feil|Au|Start)B$", o) for o in x.plant.under if o.startswith(prim + "/")))
        def poeng(e):
            f = e.get("ord", "")
            return ((0 if _dobbel(e) == tvilling else 10) + (0 if ("delta" in f or not navn.upper().startswith("RP")) else 5)
                    + _boks(e)[0] / 10000)
        liste.sort(key=poeng)
        bort |= {id(e) for e in liste[1:]}
    return bort


def _fjern_symboler(elementer: list[ET.Element], koder: set[str]) -> list[ET.Element]:
    """Takes out a drawn part whose code the plant does not have (IE001 El.kjele, NW001 tank): its code label, the
    picture under it, the texts in it, and the short pipes and valves that only lead to it."""
    bort: set[int] = set()
    merke = lambda e: e.tag == "Label" and re.fullmatch(r"[A-Z]{2,3}\d{3}", e.get("text", ""))
    # what stands under a code the plant has, is not taken along when its neighbour goes
    vern = {id(e) for lab in elementer if merke(lab) and lab.get("text").upper() in koder for e in elementer if e.tag == "Picture" and (q := _boks(e)) and _over(q, _boks(lab))}
    for lab in elementer:
        t = lab.get("text", "")
        if lab.tag != "Label" or not re.fullmatch(r"[A-Z]{2,3}\d{3}", t) or t.upper() in koder or t.upper()[:2] in ("LV",):
            continue
        lb = _boks(lab)
        omr = list(lb)
        for el in elementer:
            b = _boks(el)
            if el.tag == "Picture" and b and _over(b, lb) and (b[2] - b[0]) * (b[3] - b[1]) <= 12000:
                bort.add(id(el))
                omr = [min(omr[0], b[0]), min(omr[1], b[1]), max(omr[2], b[2]), max(omr[3], b[3])]
        bort.add(id(lab))
        for el in elementer:
            b = _boks(el)
            if b is None or id(el) in bort or id(el) in vern:
                continue
            if el.tag in ("Label", "Picture") and _over(b, omr) and _midt(b)[0] >= omr[0] and _midt(b)[0] <= omr[2] and _midt(b)[1] <= omr[3]:
                bort.add(id(el))
        # pipes that start at the part, and what sits between them
        for el in elementer:
            b = _boks(el)
            if el.tag == "Line" and b and id(el) not in bort and (b[2] - b[0] + b[3] - b[1]) < 250 and _over(b, omr, 12):
                bort.add(id(el))
                omr = [min(omr[0], b[0]), min(omr[1], b[1]), max(omr[2], b[2]), max(omr[3], b[3])]
        for el in elementer:
            b = _boks(el)
            if el.tag == "Picture" and b and id(el) not in bort and id(el) not in vern and "arrow" not in el.get("image", "") \
                    and omr[0] - 15 <= _midt(b)[0] <= omr[2] + 15 and omr[1] - 15 <= _midt(b)[1] <= omr[3] + 15:
                bort.add(id(el))
    return _lukk_hull([el for el in elementer if id(el) not in bort], [el for el in elementer if id(el) in bort])


def _lukk_hull(igjen: list[ET.Element], borte: list[ET.Element]) -> list[ET.Element]:
    """Where a tank on the line was taken out, the line goes on. With one of two tanks left, it goes out of the top of that one."""
    hull = [q for e in borte if (e.tag == "Line" or "tank/" in e.get("image", "")) and (q := _boks(e))]
    ror: dict[tuple[str, float], list[tuple[float, float]]] = {}
    for e in igjen:
        if e.tag == "Line" and (q := _boks(e)) and q[3] - q[1] < 0.5:
            ror.setdefault((e.get("stroke", ""), q[1]), []).append((q[0], q[2]))
    for (farge, y), l in ror.items():
        l.sort()
        for (_, a), (c, _) in zip(l, l[1:]):
            if not 1 < c - a <= 200 or not any(h[0] < c and h[2] > a and h[1] <= y + 1 and h[3] >= y - 1 for h in hull):
                continue
            tank = next((q for e in igjen if "tank/" in e.get("image", "") and (q := _boks(e)) and q[0] < c and q[2] > a - 5 and q[1] < y < q[3]), None)
            if tank and _midt(tank)[0] <= a + 5:
                m = _midt(tank)[0]
                igjen = igjen + [_linje(m, tank[1] + 20, tank[2] + 15, tank[1] + 20, farge), _linje(tank[2] + 15, tank[1] + 20, tank[2] + 15, y, farge), _linje(tank[2] + 15, y, c, y, farge)]
            else:
                igjen = igjen + [_linje(a, y, c, y, farge)]
    return igjen


def strom(el: list[ET.Element], modul: str, mot: list[tuple[float, float]] = (), avstand: float = 70.0) -> list[ET.Element]:
    """Which way it flows along the main lines: a small arrow on both pipes where they lie bare, and not closer than the
    eye needs. A main line is a supply with its return right under it. mot: (x, y) where what stands to the left is given heat
    and gives none. The exchangers come last: they are white boxes, and the pipes go in behind them."""
    ut: list[ET.Element] = []

    def pil(x, y, navn):
        return ET.Element("Picture", {"layout": f"{x:.1f},{y:.1f},20.0,20.0", "image": f"module://{modul}/symbols/arrow/{navn}.svg", "scale": "fitRatio"})
    boks = [(e, q) for e in el if e.tag not in ("WebWidget", "Rect") and e.get("stroke") != "silver" and (q := _boks(e))]
    ror: dict[str, dict[float, list]] = {}
    for e, q in boks:
        if e.tag == "Line" and q[3] - q[1] < 0.5 and q[2] - q[0] > 1:
            ror.setdefault(e.get("stroke", ""), {}).setdefault(round(q[1], 1), []).append((q[0], q[2]))

    def hele(l):
        """Pieces that go on into each other, as one."""
        ut_: list[list[float]] = []
        for a, c in sorted(l):
            if ut_ and a <= ut_[-1][1] + 1:
                ut_[-1][1] = max(ut_[-1][1], c)
            else:
                ut_.append([a, c])
        return ut_
    for tur, ret, f in ((*_farger("320"), "red"), (*_farger("370"), "blue")):
        for ys, l in ror.get(tur, {}).items():
            yr = round(ys + avstand, 1)
            for x1, x2 in [(max(a, c), min(b_, d)) for a, b_ in hele(l) for c, d in hele(ror.get(ret, {}).get(yr, []))]:
                if x2 - x1 < 120:
                    continue
                tatt = sorted((max(x1, a - 14), min(x2, c + 14)) for e, (a, b_, c, d) in boks if a - 14 < x2 and c + 14 > x1 and any(b_ < q + 11 and d > q - 11 for q in (ys, yr)) and not (e.tag == "Line" and d - b_ < 0.5))
                har = [(q[0] + q[2]) / 2 for e, q in boks if "arrow/small_" in e.get("image", "") and q[1] < ys < q[3]]       # where a line goes on into the next frame it has its arrow already
                fri, x = [], x1 + 14
                for a, c in [*tatt, (x2 - 14, x2)]:
                    if a - x >= 24:
                        fri.append((x, a))
                    x = max(x, c)
                for a, c in fri:
                    m_ = (a + c) / 2
                    if c - a < 40 or any(abs(m_ - h) < 280 for h in har):
                        continue
                    har.append(m_)
                    bak = any(m_ < x_ and abs(y_ - ys) < 1 for x_, y_ in mot)
                    ut += [pil(m_ - 10, ys - 10, f"small_{f}_{'left' if bak else 'right'}"), pil(m_ - 10, yr - 10, f"small_{f}_{'right' if bak else 'left'}")]
    return [e for e in el if "heat/exchanger" not in e.get("image", "")] + [e for e in el if "heat/exchanger" in e.get("image", "")] + ut


def _tanknavn(elementer: list[ET.Element]) -> list[ET.Element]:
    """The names of the tanks under them: the pipes go across where the template has the names."""
    tanker = [q for e in elementer if "tank/horizontal_outlets" in e.get("image", "") and (q := _boks(e))]
    for e in elementer:
        if e.tag == "Label" and re.fullmatch(r"NW\d{3}", e.get("text", "")) and (q := _boks(e)) and (t := next((t for t in tanker if _over(q, t)), None)):
            e.set("layout", f"{t[0] - 5:.1f},{t[3]:.1f},{t[2] - t[0] + 10:.1f},20.0")
    return elementer


# --------------------------------------------------------------------------- one part (one kind on one controller)
def _koder(medl: list[_Sys]) -> set[str]:
    ut = set()
    for x in medl:
        for c in x.komp:
            m = _UTSTYR.match(c)
            ut.add(c.upper())
            if m:
                ut |= {a.upper() for a in nm._alias(m.group(0))}
    return ut


def _inc(fil: str, x: float, y: float, w: float, h: float, vars_: dict[str, str], m: _Mal) -> ET.Element:
    """One of the module's includes, bound."""
    return ET.Element("PxInclude", {"layout": f"{x:.1f},{y:.1f},{w:.1f},{h:.1f}", "ord": m.inc_prefiks + fil,
                                    "variables": "|".join(f"{k}=s:{nm._esc_var(v) if v else ''}" for k, v in vars_.items())})


def _del(fil: str, x: float, y: float, w: float, h: float, k: _Sys, o: str, b: "_Binder", m: _Mal) -> ET.Element:
    """An include for one component, from the family that reads the names it has (see nabu_inc)."""
    b.funnet.add(o)
    e = ET.Element("PxInclude", {"layout": f"{x:.1f},{y:.1f},{w:.1f},{h:.1f}"})
    e = nabu_inc.sett(e, fil, k.plant, o, b.ord, m.modul, k.beskr)
    # a setpoint kept beside the sensor (RT02 and RT02/SP) shows under its value
    kode = o.rsplit("/", 1)[-1]
    if fil.startswith("sensor/") and "slotPathSp=s:|" in e.get("variables", "") + "|":
        sp = next((p for n in ("SPK", "SP") for p in (f"{k.base}/{kode}/{n}", f"{k.base}/Diverse/{kode}_{n}", f"{k.base}/{kode}_{n}") if p in k.plant.kjent), None)
        if sp:
            b.funnet.add(sp)
            e.set("variables", e.get("variables").replace("slotPathSp=s:", "slotPathSp=s:" + nm._esc_var(b.ord(sp))))
    return e


def _linje(x1: float, y1: float, x2: float, y2: float, farge: str) -> ET.Element:
    return ET.Element("Line", {"stroke": farge, "pen": "3.0 capRound joinRound", "geom": f"{x1:.1f},{y1:.1f} {x2:.1f},{y2:.1f}"})


def _etikett(x: float, y: float, w: float, h: float, tekst: str) -> ET.Element:
    return ET.Element("Label", {"layout": f"{x:.1f},{y:.1f},{w:.1f},{h:.1f}", "text": tekst, "font": "12.0pt Tahoma", "foreground": "#404040"})


_ETT_TRYKK = re.compile(r"trykk ?(giver|f[øo]ler|transm\w*)? ?(varmekurs|kj[øo]lekurs|ekspansjon\w*|anlegg|statisk|p[åa]fyll\w*)|statisk trykk|anleggstrykk|systemtrykk", re.I)      # Trykkgiver ekspansjonskar


def _farger(typ: str) -> tuple[str, str]:
    return ("dodgerBlue", "lightSkyBlue") if typ in KJOLIG else ("orangeRed", "salmon")


def _hoveddel(m: _Mal, b: _Binder, d: dict, koder: set[str]) -> tuple[list[ET.Element], float]:
    """The main part, left of the circuits, and how far to the right it pushes them."""
    primar, hoved, inn = d["primar"], d["hoved"], bool(d.get("inn"))
    inc: list[tuple[ET.Element, str]] = []
    ut: list[ET.Element] = []
    kjenn: dict[int, str] = {}
    enkle: list[tuple[ET.Element, str]] = []
    for el in m.lerret:
        r = m.region[id(el)]
        if r not in ("H", "fot_H", "ramme"):
            continue
        e = copy.deepcopy(el)
        if e.tag == "PxInclude":
            kode = re.search(r"/([A-Z]{2})(\d)\d\d\b", nm._dec(e.get("variables", "")))
            ok, prim = _bind_inc(e, b, hoved)
            if not ok:
                continue
            inc.append((e, prim))
            if prim and "/pump/" in e.get("ord", "") and hoved and hoved.tvilling(prim):
                # two pumps on one line: the include that draws both, the line running between them
                bx = _boks(e)
                e.set("layout", f"{bx[0]:.1f},{m.ytur - 70:.1f},60.0,140.0")
                nabu_inc.sett(e, "pump/inc_H_duo.px", hoved.plant, prim, b.ord, m.modul, hoved.beskr)
            elif prim and hoved and "inc_vegg" not in e.get("ord", "") and "duo" not in e.get("ord", ""):
                mm = re.search(r"/TC2/include/((?:pump|valve|sensor)/inc_[A-Za-z0-9_]+\.px)$", e.get("ord", ""))
                if mm and "delta" not in mm.group(1):
                    nabu_inc.sett(e, mm.group(1), hoved.plant, prim, b.ord, m.modul, hoved.beskr)
            if prim and "inc_delta" in e.get("ord", "") and (t := (hoved.beskr.get(prim) or "").lower() if hoved else "") and _ETT_TRYKK.search(t) and not re.search(r"diff|\bdp\b|over (pumpe|veksler)", t):
                # the pressure of the plant and not the difference between its pipes: one sensor, on the pipe it names
                paa_tur = bool(re.search(r"\btur\b", t))
                ny = _del("sensor/inc_O.px" if paa_tur else "sensor/inc_N.px", _midt(_boks(e))[0] - 45, m.ytur - 90 if paa_tur else m.yret, 60, 90, hoved, prim, b, m)
                inc[-1] = (ny, prim)
                enkle.append(inc[-1])
                e = ny
            kjenn[id(e)] = "ute" if "inc_vegg" in e.get("ord", "") else (kode.group(1) if kode else "")
        elif r == "fot_H" or not _bind_widget(e, b, hoved):
            continue
        elif e.tag == "Picture" and "exchanger" in e.get("image", ""):
            if d.get("uten_veksler"):
                continue
            kjenn[id(e)] = "veksler"
        ut.append(e)
    # the twin takes the place of whatever other pump the template had there
    for e, _ in [x for x in inc if "duo" in x[0].get("ord", "")]:
        bx = _boks(e)
        ut = [q for q in ut if q is e or "/pump/" not in q.get("ord", "") or (qb := _boks(q)) is None or qb[2] <= bx[0] or qb[0] >= bx[2] or qb[3] <= bx[1] or qb[1] >= bx[3]]
    # a sensor that was moved to the pipe it measures: the template's other places for it are left empty
    for e, q in enkle:
        bort_ = {id(z) for z, o in inc if o == q and z is not e}
        inc[:] = [z for z in inc if id(z[0]) not in bort_]
        ut = [z for z in ut if id(z) not in bort_]
    if d["typ"] == "310" and hoved and hoved.plant:
        ut = _etter_mening(ut, inc, hoved, b, m)
    bort = _velg_blant(inc, hoved)
    ut = _fjern_symboler([e for e in ut if id(e) not in bort], koder)
    if not primar and not inn:
        return ut, 0.0
    # with a side before the exchanger the parts go to the places the plants use; a drawn part of its own (a boiler)
    # needs the template's room, and then everything moves right instead
    egne = [e for e in ut if e.tag != "WebWidget" and id(e) not in kjenn]
    skyv = 165.0 if egne else 0.0
    for e in ut:
        k = kjenn.get(id(e))
        if e.tag == "WebWidget" or k == "ute":
            continue
        if not egne and k in HUS:
            _flytt(e, HUS[k] - _boks(e)[0])
        else:
            _flytt(e, 165.0)
    # the side before the exchanger: the same sensor includes at the start of the lines, its valve on the return
    for kode, fil, y in (("RT401", "sensor/inc_O.px", m.ytur - 90), ("RT501", "sensor/inc_N.px", m.yret)) if primar else ():
        eier = next((x for x in [primar, *d.get("primar_mer", [])] if x.rolle(kode)), None)
        if eier:
            ut.append(_del(fil, 40, y, 60, 90, eier, eier.rolle(kode), b, m))
    foer = primar or (hoved if not d.get("uten_veksler") else None)         # the valve before the exchanger
    sb = foer.rolle("SB401") if foer else None
    if sb:
        ut.append(_del("valve/inc_2_H_N.px", 110, m.yret - 20, 60, 90, foer, sb, b, m))
    elif not foer and not egne and hoved and not d.get("fra_gata") and (sb := hoved.rolle("SB401")) and not any(o == sb or o.startswith(sb + "/") for _, o in inc if o):
        # no exchanger: the valve mixes the return into the supply, before the sensor and the pump
        ut.append(_linje(HUS["veksler"] + 30, m.ytur, HUS["veksler"] + 30, m.yret, _farger(d["typ"])[1]))
        ut.append(_del("valve/inc_3_H_O.px", HUS["veksler"], m.ytur - 70, 60, 90, hoved, sb, b, m))
    pil = m.bilde_prefiks + "arrow/simple_{}_black.svg"
    for retn, y in (("right", m.ytur), ("left", m.yret)):
        ut.append(ET.Element("Picture", {"layout": f"25.0,{y - 10:.1f},20.0,20.0", "image": pil.format(retn), "scale": "fitRatio"}))
    return ut, skyv


def _etter_mening(ut: list[ET.Element], inc: list, x: _Sys, b: _Binder, m: _Mal) -> list[ET.Element]:
    """The sensors and pumps of the tap water by what they are said to measure: the hot water on the hot line, the
    circulation on the return, the cold on the intake. The template's numbers seldom are the plant's."""
    kode = lambda o: _UTSTYR.match(nm._dec(o.rsplit("/", 1)[-1])) if o else None
    # the valve that mixes hot and cold, whatever letters it has: the template keeps a place for it
    if not any("/valve/" in e.get("ord", "") for e, _ in inc) and (sa := next((o for pre in ("SA", "SV", "SB") for _, o in x._av(pre)), None)):
        e = _del("valve/inc_3_H_O.px", 630, 90, 60, 90, x, sa, b, m)
        ut.append(e)
        inc.append((e, sa))
    egne = [(c, o) for pre in ("JP", "RT") for c, o in x._av(pre) if not c.startswith("RT9")]
    if not egne:
        return ut
    bort = {id(e) for e, o in inc if (q := kode(o)) and q.group(1).upper() in ("JP", "RT") and "inc_vegg" not in e.get("ord", "")}
    inc[:] = [z for z in inc if id(z[0]) not in bort]
    ut = [e for e in ut if id(e) not in bort]
    y_inn = max((q[1] for e in ut if e.tag == "Line" and (q := _boks(e)) and q[3] - q[1] < 0.5), default=530.0)
    plass = {("JP", "vv"): [("pump/inc_H_O.px", 260, 100, 60, 80)], ("JP", "vvc"): [("pump/inc_V_N.px", 260, 210, 60, 80)], ("JP", "kv"): [],
             ("RT", "vv"): [("sensor/inc_O.px", q, 70, 60, 90) for q in (720, 380, 800, 180, 880)], ("RT", "vvc"): [("sensor/inc_N.px", q, 230, 60, 90) for q in (380, 180, 460)],
             ("RT", "kv"): [("sensor/inc_O.px", q, y_inn - 90, 60, 90) for q in (530, 430, 210)]}
    # before the hot and the cold are mixed, and after
    foer, etter = r"etter veksler|f[øo]r bland|ut av (veksler|bereder)", r"etter bland|blandet|ut p[åa] nett|til forbruk"
    for c, o in egne:
        t = " ".join(v for p, v in x.beskr.items() if p == o or p.startswith((o + "/", o + "_"))).lower()
        hva = "kv" if re.search(r"kaldt|\bkv\b|inntak|nettvann", t) else "vvc" if re.search(r"\bvvc|sirkulasjon(?!s?pumpe)|\bretur", t) or _UTSTYR.match(c).group(2)[0] == "5" else "vv"
        ledig = plass[c[:2].upper(), hva]
        if not ledig:
            continue
        i = next((i for i, q in enumerate(ledig) if q[1] < 600), 0) if re.search(foer, t) and hva == "vv" else next((i for i, q in enumerate(ledig) if q[1] > 700), 0) if re.search(etter, t) and hva == "vv" else 0
        e = _del(*ledig.pop(i), x, o, b, m)
        ut.append(e)
        inc.append((e, o))
    return ut


def _rom_boks(k: _Sys, b: _Binder, m: _Mal, x0: float, valg: dict) -> tuple[list[ET.Element], bool]:
    """The box at the top of a circuit that serves one room: what it heats, which room, the room's temperature, and a
    click that opens the room."""
    if not k.v.get("boks", valg.get("romBoks", True) and bool(re.match(r"(gulv|tak)varme", k.navn, re.I))) or k.bereder():
        return [], False
    navn = sti = None
    temp = ""
    if len(k.rom) == 1:
        navn, sti = next(iter(k.rom.items()))
        temp = next((o for o in k.plant.under if o.startswith(sti + "/") and re.search(r"/RT\d{2,3}(/|_)(PV|MV)$", o)), "")
        if not temp:
            temp = next((o for c, o in k._av("RT") if re.search(rf"\brom {re.escape(navn)}\b", k.beskr.get(o, ""), re.I)), "")
    else:
        # a sensor said to be in one room: 320.042.RT401 «Temp. rom E137»
        for ko in k.s["komp"].values():
            for p in ko["punkter"]:
                r = re.search(r"\brom ([A-ZÆØÅ]?\d{3}\w?)\b", str(p.get("beskr") or ""), re.I)
                if r and re.match(r"RT\d", p.get("orig") or "") and p["art"] != "bool" and not k.rom:
                    if navn and navn != r.group(1):
                        return [], False              # more than one room: no box
                    navn = r.group(1)
                    kode = nm._dec(p.get("orig") or "")
                    temp = k.komp.get(kode, "") or temp
    if not navn:
        return [], False
    ut: list[ET.Element] = []
    for y, h in ((85.0, 120.0), (165.0, 40.0)):
        ut.append(ET.Element("Rect", {"fill": "whiteSmoke", "stroke": "black", "geom": f"{x0 + 90:.1f},{y},90.0,{h}"}))
    hva = re.sub(r"kurs$", "", k.navn) or "Rom"
    ut += [_etikett(x0 + 90, 160, 90, 40, hva), _etikett(x0 + 90, 175, 90, 40, navn)]
    if temp:
        b.funnet.add(temp)
        ut.append(_inc("sensor/inc_free_H.px", x0 + 90, 95, 90, 60, {"slotPath": b.ord(temp), "slotPathSp": ""}, m))
    if sti:
        klikk = ET.Element("PxInclude", {"layout": f"{x0 + 80:.1f},80.0,110.0,130.0"})
        ET.SubElement(klikk, "EnhancedPopupBinding", {"ord": b.ord(sti) + "|view:Systembilde"})
        ET.SubElement(klikk, "ToolTipBinding", {"ord": b.ord(sti), "toolTip": f"Trykk for å se rom {navn}"})
        ut.append(klikk)
    return ut, True


_SNO = re.compile(r"sn[øo]\s?-?smelt|gatevarme|bakkevarme|isfri|snow ?melt", re.I)


def _sno_felt(k: _Sys, b: _Binder, m: _Mal, x0: float) -> list[ET.Element]:
    """A circuit that keeps the ground free of snow ends in the ground: the module's own part, with the ground sensor, the
    surface, the snow and the moisture in it where the plant has them."""
    egne = {o: t for o, t in k.beskr.items() if k.base and o.startswith(k.base + "/")}
    # one of several circuits in a system answers for its own parts, not for what its neighbours say
    sine = [t for o, t in egne.items() if "#" not in k.s["id"] or any(o == q or o.startswith((q + "/", q + "_")) for q in k.komp.values())]
    if not k.plant or k.v.get("boks") is False or not (_SNO.search(k.navn or "") or any(_SNO.search(t) for t in sine)):
        return []
    r: dict[str, str] = {}
    for o, t in egne.items():
        t, art = t.lower(), k.plant.art.get(o) if hasattr(k.plant, "art") else None
        if re.search(r"settp|\bsp\b|grense|hyst|start|stopp|forsink|alarm|feil|\btur|\bretur|pumpe|ventil", t):
            continue
        for var, m_ in (("slotPathTempSurface", r"overflate|surface"), ("slotPathTempGround", r"(bakke|mark|grunn|ground).{0,12}(temp|f[øo]ler)|temp\w*.{0,14}(bakke|mark|grunn)"),
                        ("slotPathMoisture", r"fukt|nedb[øo]r|moist"), ("slotPathSnow", r"sn[øo].{0,3}(f[øo]ler|indik|sensor|is)|\bis(f[øo]ler|varsel)?\b")):
            if var not in r and re.search(m_, t) and (var[8:12] != "Temp" or art != "bool"):
                r[var] = o
                break
    paa = next((o for o, t in egne.items() if _SNO.search(t) and re.search(r"drift|aktiv|p[åa]\b|i drift", t, re.I)), None) or (nabu_inc.roller(k.plant, k.rolle("JP401"), k.beskr).get("S") if k.rolle("JP401") else None)
    v = {n: "slot:NA" for n in ("slotPath", "slotPathMoisture", "slotPathSnow", "slotPathSnowMelt", "slotPathTempGround", "slotPathTempSurface")}
    for n, o in {**r, **({"slotPathSnowMelt": paa} if paa else {})}.items():
        b.funnet.add(o)
        v[n] = b.ord(o)
    v["slotPath"] = b.ord(k.base)
    if not nk.modul_fil(f"px/freeTag/include/coil/snowmelt.px"):
        return []
    e = ET.Element("PxInclude", {"layout": f"{x0 + 85:.1f},75.0,100.0,120.0", "ord": f"module://{m.modul}/px/freeTag/include/coil/snowmelt.px", "variables": "|".join(f"{n}=s:{nm._esc_var(o)}" for n, o in v.items())})
    jord = r.get("slotPathTempGround") or r.get("slotPathTempSurface")
    ET.SubElement(e, "String", {"name": "Tag", "value": nm._dec(jord[len(k.base) + 1:].split("/")[-1 if "Diverse" in jord else 0]) if jord else "Bakke"})
    for n, t in (("Snow", "Snø" if "slotPathSnow" in r else ""), ("Moisture", "Fukt" if "slotPathMoisture" in r else "")):
        ET.SubElement(e, "String", {"name": n, "value": t})
    return [e]


VENTILER = ("3", "2b", "2")                      # three-way, two-way with a bleed between the pipes, two-way alone
_TREVEIS = re.compile(r"\b(3|tre)-?\s?veis|\b3-?way|three-?way|blandeventil|shuntventil", re.I)
_TOVEIS = re.compile(r"\b(2|to)-?\s?veis|\b2-?way|two-?way", re.I)
_BLODER = re.compile(r"bl[øo]der|by-?pass|oml[øo]p|bleed", re.I)


def _av_paa(k, o: str) -> str:
    """The signal of a valve that is only open or shut: it has a yes or no and nothing in between. "" for one that regulates."""
    pkt = [p for p in k.beskr if p == o or p.startswith((o + "/", o + "_"))]
    if not pkt or any(k.art.get(p) == "num" for p in pkt):
        return ""
    ja = [p for p in pkt if k.art.get(p) == "bool"]
    return next((p for p in ja if re.search(r"(^|_)(BO|DO|S|Start|C)$", nm._dec(p.rsplit("/", 1)[-1]))), "") or next((p for p in ja if not re.search(r"feil|alarm", k.beskr[p], re.I)), "")


def kobling(k, valg: dict | None = None) -> dict:
    """How the valve and the pump of a circuit are piped: {ventil, side, pumpe, sikker}. What the person has said goes first,
    then what the points say in words, then what the person has said about the whole plant. The number of a valve only tells
    which pipe it is on: whether it has two ways or three, and a bleed or not, nobody can read from a point."""
    sb, jp, v = k.rolle("SB401"), k.rolle("JP401"), k.v
    nr = lambda o: (m_.group(2) if o and (m_ := _UTSTYR.match(nm._dec(o.rsplit("/", 1)[-1]))) else "")
    t = " ".join(x for p, x in k.beskr.items() if sb and (p == sb or p.startswith((sb + "/", sb + "_")))) if sb else ""
    ventil, sikker = str(v.get("ventil") or ""), True
    if ventil not in VENTILER:
        plant = str((valg or {}).get("ventiler") or "")
        if _TREVEIS.search(t):
            ventil = "3"
        elif sb and _av_paa(k, sb):                                     # open or shut: it cannot mix, so it has two ways
            ventil = "2"
        elif _BLODER.search(t):
            ventil = "2b"
        elif _TOVEIS.search(t):
            ventil = "2b" if jp else "2"
            sikker = not jp
        elif plant in VENTILER:
            ventil = plant
        else:
            ventil, sikker = ("2b" if jp else "2") if nr(sb)[:1] == "5" else "3", False
    side = v.get("ventilside") if v.get("ventilside") in ("tur", "retur") else "retur" if nr(sb)[:1] == "5" else "tur"
    pumpe = v.get("pumpeside") if v.get("pumpeside") in ("tur", "retur") else "retur" if re.fullmatch(r"5\d\d", nr(jp)) else "tur"
    return {"ventil": ventil if sb else "", "side": side if sb else "", "pumpe": pumpe if jp else "", "sikker": sikker or not sb}


def bloder(modul: str, xt: float, xr: float, y: float, farge: str) -> list[ET.Element]:
    """The bleed: a small line between the two pipes, with the valve it is set by."""
    return [_linje(xr, y, xt, y, farge), ET.Element("Picture", {"layout": f"{(xt + xr) / 2 - 15:.1f},{y - 10:.1f},30.0,20.0", "image": f"module://{modul}/symbols/valve/manual_horizontal_up.svg", "scale": "fitRatio"})]


def _bred_maaler(b: "_Binder", mer: float = 14.0) -> str:
    """The module's energy meter is as wide as the pipes usually stand apart. Where the return has moved out for a twin
    pump, a copy goes along with its right half moved as much, and the loop between the two sensors stretched."""
    navn = "energimaler_bred.px"
    if navn not in b.ekstra:
        x = nk.modul_fil("px/freeTag/include/energymeter/vert_right.px") or ""
        flytt = lambda v: v + (mer if v >= 130 else mer / 2 if v > 110 else 0)

        def geom(g):
            if re.fullmatch(r"[\d.]+(,[\d.]+){3}", g[2]) and "Rect" in x[max(0, g.start() - 160):g.start()].rsplit("<", 1)[-1]:
                a, resten = g[2].split(",", 1)
                return f'{g[1]}"{flytt(float(a)):.1f},{resten}"'
            return f'{g[1]}"' + re.sub(r"(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)", lambda q: f"{flytt(float(q[1])):.1f},{q[2]}", g[2]) + '"'
        ny = re.sub(r'(geom=)"([^"]*)"', geom, x)
        ny = re.sub(r'layout="([\d.]+),', lambda g: f'layout="{float(g[1]) + (mer if float(g[1]) >= 95 else 0):.1f},', ny)
        b.ekstra[navn] = re.sub(r'viewSize="290\.0,', f'viewSize="{290 + mer:.1f},', ny, count=1)
    return navn


def _grener(x: _Sys) -> list[_Sys]:
    """A circuit that divides after its meter: SB401 with RT401 for the radiators, SB402 with RT402 for the air curtain. Each
    valve with a sensor that says something else than the first is drawn as a circuit, under the number they share."""
    if hasattr(x, "gren_"):
        return x.gren_
    import nabu_samlesys as ns
    x.gren_ = [x]
    sb, rt = [c for c, _ in x._av("SB")], [c for c, _ in x._av("RT", "4")]
    if x.har("JP") or len(sb) < 2 or len(rt) < 2:
        return x.gren_
    ord_ = lambda c: ns._ord(x.beskr.get(x.komp[c]) or ns._grunn(x, x.komp[c]))
    for c, r in zip(sb[1:], rt[1:]):
        o, forste = ord_(r) - ord_(rt[0]), ord_(rt[0]) - ord_(r)                   # what the one says and the other does not
        if not o or not forste or c[-1] != r[-1]:
            continue
        navn = max(o, key=len)
        q = ns._pseudo(x, navn[:1].upper() + navn[1:], {c: x.komp[c], r: x.komp[r]})
        q.v = ((getattr(x, "alle_v", None) or {}).get(q.s["id"])) or {}
        q.navn, q.gren = q.v.get("navn") or q.navn, True
        x.gren_.append(q)
    for q in x.gren_[1:]:
        for c in q.komp:
            x.komp.pop(c, None)
    return x.gren_


def _kurs(m: _Mal, b: _Binder, k: _Sys, x0: float, typ: str, valg: dict) -> list[ET.Element]:
    """One circuit: the template's column with this circuit's parts in the places the plants use."""
    tur, retur = _farger(typ)
    egen_navn = "#" in str(k.s.get("id") or "") and not getattr(k, "gren", False) and bool(re.search(r"[a-zæøå]{3}", k.navn or ""))
    lv = k.har("LV") and any(m.kol_med_lv(i) for i in range(len(m.kol)))
    i = next((i for i in range(len(m.kol)) if m.kol_med_lv(i) == lv), 0)
    dx = x0 - m.kol[i][0]
    ut: list[ET.Element] = []
    rom, i_rom = _rom_boks(k, b, m, x0, valg)
    ende = 90.0
    if not i_rom and typ == "320" and (sno := _sno_felt(k, b, m, x0)):
        rom, i_rom, ende = sno, True, 140.0
    xt, xr = x0 + 100, x0 + 170                          # the supply riser and the return riser
    if ende == 140.0:                                    # in on one side of the ground and out on the other
        ut += [_linje(xt, ende, x0 + 113, ende, tur), _linje(x0 + 157, ende, xr, ende, retur)]
    jp, sb = k.rolle("JP401"), k.rolle("SB401")
    kob = kobling(k, valg) if hasattr(k, "tvilling") else {"ventil": "", "side": "", "pumpe": "", "sikker": True}
    for el in m.lerret:
        if m.region[id(el)] != ("K", i):
            continue
        t = el.get("text", "")
        e = copy.deepcopy(el)
        if e.tag == "PxInclude":
            # the pump, the valve and the sensors are placed below; the template's are only alternatives to pick from
            if not lv or re.search(r"/(pump|valve|sensor|energymeter|watermeter)/", e.get("ord", "")):
                continue
        if not lv and e.tag == "Line" and "linearGradient" in e.get("stroke", ""):
            continue                                     # the template's bypass, drawn again with the valve
        if i_rom and e.tag == "Picture" and "arrow/" in e.get("image", ""):
            continue                                     # the risers end in the room, not on the next page
        if not _bind_widget(e, b, k):
            continue
        if e.tag == "Label" and _KOL.match(t):
            # several circuits under one number: the number is the name of the frame, and each circuit goes by its own
            e.set("text", k.navn if egen_navn else k.nr)
        elif e.tag == "Label" and t == "Kursnavn":
            if egen_navn:
                continue
            e.set("text", k.navn)
        elif e.tag == "Label" and re.fullmatch(r"LV\d{3}", t):
            lvk = k.rolle("LV401")
            e.set("text", nm._dec(lvk.rsplit("/", 1)[-1]) if lvk else t)
        if i_rom and e.tag == "Line" and _boks(e)[1] < ende:
            e.set("geom", re.sub(r",(\d+(?:\.\d+)?)", lambda mm: f",{max(ende, float(mm.group(1))):.1f}", e.get("geom")))
        _flytt(e, dx)
        ut.append(e)
    # the sensors at the top, below the box when there is one
    ys = 220.0 if i_rom else 90.0
    brukt = {nm._dec(v) for e in rom for v in re.findall(r"slotPath=s:([^|]+)", e.get("variables", ""))}
    for kode, fil, x in (("RT401", "sensor/inc_V.px", xt - 90), ("RT501", "sensor/inc_H.px", xr)):
        o = k.rolle(kode)
        if o and b.ord(o) not in brukt:
            ut.append(_del(fil, x, ys, 90, 60, k, o, b, m))
    # the energy meter across the two pipes, between the sensors and the pump
    if k.plant and not i_rom and hasattr(k, "_av") and (oe := k._av("OE")):
        import nabu_samlesys
        ut += nabu_samlesys.maaler(k, oe[0][1], b, "energimaler_v", xt - 90, 175)
    # the pump on the pipe its number says; its texts on the free side when a three-way valve stands to the left of it
    if jp:
        b.funnet.add(jp)
        if kob["pumpe"] == "retur":
            ut.append(_del("pump/inc_N_duo.px", xr - 70, 290, 150, 60, k, jp, b, m) if k.tvilling(jp) else _del("pump/inc_N_H.px", xr - 20, 290, 90, 60, k, jp, b, m))
        elif k.tvilling(jp):
            ut.append(_del("pump/inc_O_duo.px", xt - 70, 290, 150, 60, k, jp, b, m))
        elif sb and kob["side"] == "tur" and len(nm._dec(jp.rsplit("/", 1)[-1])) <= 4:          # JP401 is too long to stand between the two pipes
            ut.append(_del("pump/inc_O_H.px", xt - 20, 290, 90, 60, k, jp, b, m))
        else:
            ut.append(_del("pump/inc_O_V.px", xt - 70, 290, 90, 60, k, jp, b, m))
    # the valve: three-way with its third way to the other pipe, or two-way, with or without a bleed. With a pump the bleed
    # is on the pump's side of the valve, so the pump has somewhere to take water from. Without one it keeps the pipe warm up to the valve
    if sb:
        b.funnet.add(sb)
        tur_ = kob["side"] == "tur"
        if kob["ventil"] == "3":
            ut.append(_linje(xr, 400, xt, 400, retur))
            ut.append(_del("valve/inc_3_O_V.px", xt - 70, 370, 90, 60, k, sb, b, m) if tur_ else _del("valve/inc_3_N_H.px", xr - 20, 370, 90, 60, k, sb, b, m))
        else:
            vy = 360.0 if jp else 330.0
            if dig := _av_paa(k, sb):
                e = ET.Element("PxInclude", {"layout": f"{xt - 70 if tur_ else xr - 10:.1f},{vy:.1f},90.0,60.0", "ord": f"module://{m.modul}/px/freeTag/include/valve/digital/2_vert_{'right' if tur_ else 'left'}.px",
                                             "variables": f"slotPathS=s:{nm._esc_var(b.ord(dig))}|slotPathUteKompSPK=s:slot$3aNA"})
                ET.SubElement(e, "String", {"name": "Tag", "value": nm._dec(sb.rsplit("/", 1)[-1])})
                b.funnet.add(dig)
                ut.append(e)
            else:
                ut.append(_del("valve/inc_2_V_V.px", xt - 70, vy, 90, 60, k, sb, b, m) if tur_ else _del("valve/inc_2_V_H.px", xr - 20, vy, 90, 60, k, sb, b, m))
            if kob["ventil"] == "2b":
                ut += bloder(m.modul, xt, xr, 350.0 if jp else 425.0, retur)
    if jp and k.tvilling(jp) and len(nm._dec(jp.rsplit("/", 1)[-1])) > 4 and not i_rom:
        # two pumps side by side have a name on each side, and the return stood in the last of them: it moves out a little
        for e in ut:
            if e.tag == "Line":
                p = [q.split(",") for q in (e.get("geom") or "").split()]
                e.set("geom", " ".join(f"{float(x) + (14 if abs(float(x) - xr) < 1.5 else 0):.1f},{y}" for x, y in p))
            elif e.tag == "PxInclude" and e.get("ord", "").endswith("energymeter/vert_right.px"):
                e.set("ord", f"file:^@MAPPE@/Include/{_bred_maaler(b)}")
                lx = e.get("layout").split(",")
                e.set("layout", ",".join([lx[0], lx[1], f"{float(lx[2]) + 14:.1f}", lx[3]]))
            elif e.get("layout") and ("arrow/" in e.get("image", "") and abs(_boks(e)[0] + (_boks(e)[2] - _boks(e)[0]) / 2 - xr) < 12 or (e.tag == "PxInclude" and _boks(e)[0] >= xr - 21)):
                _flytt(e, 14)
    # lines first, then what stands on them
    return [e for e in ut if e.tag == "Line"] + rom + [e for e in ut if e.tag != "Line"]


def _bereder(m: _Mal, b: _Binder, k: _Sys, x0: float, koder: set[str]) -> tuple[list[ET.Element], float]:
    """The circuit that makes the tap water, last to the right: the template's own tanks, with the plant's valve and
    sensors on them. Returns the elements and how wide they are."""
    i = len(m.kol) - 1
    dx = x0 - m.kol[i][0]
    ut: list[ET.Element] = []
    vv = next((_boks(el)[1] + 10 for el in m.lerret if el.get("text") == "V.V."), None)          # its arrow stands ten under its name
    for el in m.lerret:
        if m.region[id(el)] not in (("K", i), "R"):
            continue
        t = el.get("text", "")
        if el.tag == "PxInclude" or (el.tag == "Label" and re.fullmatch(r"LV\d{3}|\d+ L", t)) \
                or (el.tag == "Picture" and re.search(r"exchanger|expansion", el.get("image", ""))):
            continue
        e = copy.deepcopy(el)
        if e.tag == "Label" and _KOL.match(t):
            e.set("text", k.nr)
        elif e.tag == "Label" and t == "Kursnavn":
            e.set("text", k.navn)
        elif e.tag == "Line" and _boks(e)[2] - _boks(e)[0] < 2 and abs(_boks(e)[0] - 1370) < 2 and _boks(e)[3] <= 212:
            continue                                     # the pipe up to the expansion vessel that was taken out
        elif e.tag == "Picture" and _boks(e)[1] == vv and "simple_left" in e.get("image", ""):
            e.set("image", e.get("image").replace("simple_left", "simple_right"))              # the hot water goes out to the taps: the template has it coming in
        _flytt(e, dx)
        ut.append(e)
    xt, xr = x0 + 110, x0 + 180
    for kode, fil, x, y in (("RT401", "sensor/inc_V.px", xt - 90, 270), ("RT501", "sensor/inc_H.px", xr, 270)):
        o = k.rolle(kode)
        if o:
            b.funnet.add(o)
            ut.append(_del(fil, x, y, 90, 60, k, o, b, m))
    jp, sb = k.rolle("JP401"), k.rolle("SB401")
    if jp:
        ut.append(_del("pump/inc_O_V.px", xt - 70, 330, 90, 60, k, jp, b, m))
    if sb:
        ut.append(_del("valve/inc_2_V_H.px", xr - 20, 370, 90, 60, k, sb, b, m))
    # the tank's own sensors: the outlet, then the tank
    fri = [(c, o) for c, o in k._av("RT") if _UTSTYR.match(c).group(2)[0] not in "459"]
    tank = min((q for e in ut if "tank/" in e.get("image", "") and (q := _boks(e))), default=None)
    for (c, o), (fil, x, y, w, h) in zip(fri, (("sensor/inc_O.px", x0 + 410, 120, 60, 90), ("sensor/inc_V.px", tank[0] - 88, tank[1] + 5, 90, 60) if tank else ("sensor/inc_free_H.px", x0 + 220, 60, 90, 60))):
        ut.append(_del(fil, x, y, w, h, k, o, b, m))
    _tanknavn(ut)
    return ut, max(_boks(e)[2] for e in ut) - x0


def _samlesys_del(m: _Mal, b: _Binder, d: dict, valg: dict, tittel: str) -> dict:
    """A central kept in one system: the sources under the main lines, the tank, the main pump, then the circuits."""
    import nabu_samlesys as ny
    tur, ret = _farger(d["typ"])
    if not m.kol:                                   # the cooling and tap water templates have no circuit columns: heating's, in their colours
        m = _Mal(nk.modul_fil(f"{nk.TC2}/view/templates/{MAL['320']}"))
    ut = [copy.deepcopy(el) for el in m.lerret if m.region[id(el)] == "ramme" and el.tag == "WebWidget"]
    if b.ute:
        b.funnet.add(b.ute)
        ut.append(ET.Element("PxInclude", {"layout": "0.0,0.0,100.0,60.0", "ord": f"module://{m.modul}/px/beckhoff/TC2/include/sensor/inc_vegg_H.px", "variables": f"slotPath=s:{nm._esc_var(b.ord(b.ute))}|slotPathSp=s:"}))
    kilde, x, bunn = ny.kildedel(d, b, m.ytur, m.yret, (tur, ret))
    gate = bool(d.get("fra_gata") and not d["kilder"] and re.search(r"fjernvarme|n[æa]rvarme", d["samlesys"].tekst))
    if gate:
        g, x = ny.gatedel(d, b, m.ytur, m.yret)
        for e in g:
            _flytt(e, 20)
        kilde, x = kilde + g, x + 20
    ledd, x = ny.hoveddel(d, b, m.ytur, m.yret, x)
    kol: list[ET.Element] = []
    x0 = x + 10
    for k in d["kurser"]:
        for e in _kurs(m, b, k, x0, d["typ"], valg):
            if d["typ"] != "320" and e.tag == "Line":
                e.set("stroke", e.get("stroke", "").replace("orangeRed", "dodgerBlue").replace("salmon", "lightSkyBlue"))
            kol.append(e)
        x0 += m.kolb
    slutt = x0 - 60 if d["kurser"] else x + 40
    start = d.get("start", 90.0) if d["kilder"] else 40.0
    if not d["kilder"] and not gate:                 # what heats it is not here: the pipes come from somewhere, and say so
        for y_, pil in ((m.ytur, "right"), (m.yret, "left")):
            ut.append(ET.Element("Picture", {"layout": f"20.0,{y_ - 10:.1f},20.0,20.0", "image": f"module://{m.modul}/symbols/arrow/simple_{pil}_black.svg", "scale": "fitRatio"}))
    linjer = [_linje(start, m.ytur, slutt, m.ytur, tur), _linje(start + (50 if d["kilder"] else 0), m.yret, slutt, m.yret, ret), _linje(slutt, m.ytur, slutt, m.yret, f"linearGradient( angle(90.0) stop(0.0% {tur}) stop(100.0% {ret}) )")]
    return {"typ": d["typ"], "mal": m, "elementer": linjer + kol + kilde + ledd + ut, "w": max(1300.0, slutt + 80), "h": max(m.h, bunn + 20), "bunn": bunn + 45, "deler": d, "tittel": tittel}


def _kursdel(b: _Binder, d: dict, valg: dict) -> dict:
    """Circuits with no main line of their own on this plant: side by side on a pair of lines that say with arrows that
    what feeds them is somewhere else."""
    m = _Mal(nk.modul_fil(f"{nk.TC2}/view/templates/{MAL['320']}"))
    tur, ret = _farger(d["typ"])
    x0, kol = 40.0, []
    for k in d["kurser"]:
        for e in _kurs(m, b, k, x0, "320" if d["typ"] == "310" else d["typ"], valg):
            if d["typ"] in KJOLIG and e.tag == "Line":
                e.set("stroke", e.get("stroke", "").replace("orangeRed", "dodgerBlue").replace("salmon", "lightSkyBlue"))
            kol.append(e)
        x0 += m.kolb
    slutt = x0 - 60
    ut = [ET.Element("Picture", {"layout": f"20.0,{y_ - 10:.1f},20.0,20.0", "image": f"module://{m.modul}/symbols/arrow/simple_{pil}_black.svg", "scale": "fitRatio"}) for y_, pil in ((m.ytur, "right"), (m.yret, "left"))]
    linjer = [_linje(40, m.ytur, slutt, m.ytur, tur), _linje(40, m.yret, slutt, m.yret, ret), _linje(slutt, m.ytur, slutt, m.yret, f"linearGradient( angle(90.0) stop(0.0% {tur}) stop(100.0% {ret}) )")]
    return {"typ": d["typ"], "mal": m, "elementer": linjer + kol + ut, "w": slutt + 80, "h": m.h, "deler": d, "tittel": ""}


def tappvalg(x, tekst: str, koder: set[str]) -> dict:
    """How the hot water is made, and what goes round: {varme: veksler/bereder/begge, vvc, kvsirk, sikker}. The person first,
    then the parts the plant has, then its words."""
    v = x.v if x is not None else {}
    tank = any(re.match(r"NW\d", c) for c in koder) or bool(re.search(r"\bbereder|\bvvb\b|varmtvannsber|akk\w*tank", tekst))
    veksler = any(re.match(r"LV\d", c) for c in koder) or "veksler" in tekst
    varme = v.get("tappvarme") if v.get("tappvarme") in ("veksler", "bereder", "begge") else ""
    vvc, kv = v.get("vvc"), v.get("kvsirk")
    har_vvc = bool(re.search(r"\bvvc\b|varmtvannssirk|sirkulasjon varmt", tekst)) or (x is not None and (x.har("RT", "5") or x.har("JP", "5")))
    return {"varme": varme or ("begge" if tank and veksler else "bereder" if tank else "veksler"), "vvc": vvc if isinstance(vvc, bool) else True, "kvsirk": kv if isinstance(kv, bool) else bool(re.search(r"(kaldt?vann|\bkv)\w*[ .-]*sirk", tekst)),
            "sikker": bool(varme or tank or veksler) and (isinstance(vvc, bool) or har_vvc)}


def _vannmaalere(x: _Sys | None) -> list[tuple[str, str, dict[str, str]]]:
    """(name, folder, its signals) of the water meters of a tap water system: what has run, and how much runs now."""
    ut = []
    for c, o in x._av("RF") + x._av("OF") + x._av("VM") if x is not None else []:
        pkt = [p for p in x.beskr if p.startswith(o + "/") and x.art.get(p) == "num"]
        if not pkt or not re.search(r"forbruk|vannm|volum|liter|m3|lekkasje", " ".join(x.beskr[p] for p in pkt), re.I):
            continue
        navn = {nm._dec(p.rsplit("/", 1)[-1]): p for p in pkt}
        finn = lambda *m_: next((p for w in m_ for n, p in navn.items() if re.fullmatch(w, n, re.I)), None)
        r = {"FLOW": finn(r"flow|mengde|m3h|\w*m3_T", r"\w*forbruk_l_T"), "VOLUM": finn(r"total\w*|volum\w*|m3|sum\w*", r"PV|MV|verdi", r"aktdag")}
        a = next((p for p in x.beskr if p.startswith(o + "/") and x.art.get(p) == "bool" and re.search(r"alarm|lekkasje|feil", nm._dec(p.rsplit("/", 1)[-1]) + x.beskr[p], re.I)), None)
        ut.append((c, o, {k: p for k, p in (r | {"A": a}).items() if p}))
    return ut


def _tappevann(ut: list[ET.Element], tekst: str, v: dict | None = None) -> list[ET.Element]:
    """The template of the tap water is of one building, with cold water to offices and to flats, and its arrows point the
    wrong way in two places. What every plant has stays, and the rest is there when this one has it."""
    v = v or {"varme": "veksler", "vvc": True, "kvsirk": True}
    ut = [e for e in ut if not re.fullmatch(r"\d+ L", e.get("text") or "")]          # how large the tank of the template is
    if v["varme"] == "bereder":                             # the supply goes through the tank itself
        ut = [e for e in ut if "heat/exchanger" not in e.get("image", "") and not (e.get("text") or "").startswith("Fjernvarmeveksler")]
    if not v["kvsirk"]:
        ut = [e for e in ut if e.get("text") != "K.V sirk." and not ((q := _boks(e)) and (e.tag == "Line" and q[1] == q[3] == 320.0 or e.tag == "Picture" and q[:2] == (1125.0, 310.0)))]
    if not v["vvc"]:                                         # nothing comes back from the taps: the cold water is what goes in at the bottom
        ut = [e for e in ut if e.get("text") != "VVC" and not ((q := _boks(e)) and e.tag == "Picture" and q[:2] == (1125.0, 220.0))]
        for e in ut:
            if e.tag == "Line" and (q := _boks(e)) and q[1] == q[3] == 230.0 and q[2] > 1000:
                _strekk(e, None, 690.0)
    bort = set() if v.get("grener") else {id(e) for e in ut if (bx := _boks(e)) and (e.get("text") == "K.V bolig" or e.tag == "Line" and bx[1] == bx[3] == 490.0 or e.tag == "Picture" and bx[:2] == (1126.0, 480.0))}
    ut = [e for e in ut if id(e) not in bort]
    for e in ut:
        bx = _boks(e)
        if e.get("text") in ("K.V kontor", "K.V bolig"):
            e.set("text", "K.V.")
        elif (e.get("text") or "").startswith("Fjernvarmeveksler"):
            e.set("text", "Fjernvarmeveksler" if "fjernvarme" in tekst else "Veksler")
        elif e.tag == "Picture" and bx and bx[:2] == (1125.0, 150.0):
            e.set("image", e.get("image", "").replace("simple_left", "simple_right"))
        elif e.tag == "Picture" and bx and bx[:2] == (8.0, 220.0):
            e.set("image", e.get("image", "").replace("simple_right", "simple_left"))
    return ut


def _bygg_del(d: dict, b: _Binder, valg: dict | None = None) -> dict | None:
    p = _en_del(d, b, valg)
    if p:
        p["elementer"] = strom(_tanknavn(p["elementer"]), p["mal"].modul)
    return p


def _en_del(d: dict, b: _Binder, valg: dict | None = None) -> dict | None:
    xml = nk.modul_fil(f"{nk.TC2}/view/templates/{MAL[d['typ']]}")
    if not xml:
        return None
    valg = valg or {}
    if d.get("kursdel"):
        return _kursdel(b, d, valg)
    m = _Mal(xml)
    koder = _koder(d["alle"])
    tittel = m.rot.find(".//BoundLabel").get("text", "")
    if d.get("samlesys"):
        return _samlesys_del(m, b, d, valg, tittel)
    if d["typ"] == "310":
        tekst = " ".join(x.tekst for x in d["alle"])
        tapp = tappvalg(d["hoved"], tekst, koder)
        # the two tanks of the template go by the plant's own marks. One that is there by choice and not by signals is a tank all the same
        tanker = sorted(c for c in koder if re.match(r"NW\d", c)) if tapp["varme"] != "veksler" else []
        uten_merke = not tanker and tapp["varme"] != "veksler"
        navn = dict(zip(("NW001", "NW002"), ["NW001"] if uten_merke else tanker[:2]))
        koder = {c for c in koder if not re.match(r"NW\d", c)} | set(navn.values())
        for el in m.lerret:
            if el.get("text") in navn:
                el.set("text", navn[el.get("text")])
    ut, skyv = _hoveddel(m, b, d, koder)
    if not m.kol:
        for el in m.lerret:
            if m.region[id(el)] in ("ror", "ende"):
                ut.append(copy.deepcopy(el))
        if d["typ"] == "310":
            if sum("tank/horizontal_outlets" in e.get("image", "") for e in ut) < 2:           # the hot line is whole only now, so now it is seen whether it hangs together
                ut = _lukk_hull(ut, [e for e in m.lerret if "tank/horizontal_outlets" in e.get("image", "") or e.tag == "Line" and (q := _boks(e)) and q[2] - q[0] > 1 and q[3] - q[1] > 1])
            maalere = _vannmaalere(d["hoved"])
            ut = _tanknavn(_tappevann(ut, tekst, tapp | {"grener": len(maalere) > 1}))
            for (c, o, r), slag, x_, y in zip(maalere, ("vannmaler", "vannmaler_ned"), (840.0, 840.0), (420.0 - 79, 490.0 - 11)):      # one above its pipe and one below, for the pipes are close
                b.funnet.update([o, *r.values()])
                ut += nabu_regler.lag_del(slag, c, x_, y, r, o, b.ord)
            for el in ut:
                if uten_merke and el.get("text") == "NW001":
                    el.set("text", "Bereder")
        return {"typ": d["typ"], "mal": m, "elementer": ut, "w": m.w, "h": m.h, "deler": d, "tittel": tittel}
    x0 = m.kol[0][0] + skyv
    x = x0
    slutt = x0 - 20
    bredde = 0.0
    kolonner: list[ET.Element] = []
    avstand = float(valg.get("kursAvstand") or m.kolb)
    for k in d["kurser"]:
        if d["typ"] == "320" and k.bereder() and k is d["kurser"][-1] and len(m.kol) > 2:
            e, w = _bereder(m, b, k, x, koder)
            kolonner += e
            slutt = max(slutt, x + 230)
            bredde = x + w + 40
            x += w
            continue
        kolonner += _kurs(m, b, k, x, d["typ"], valg)
        x += avstand
        slutt = x - (m.kolb - (m.ror_slutt - m.kol[-1][0]))
    # the main lines, from their start to the last circuit, and their end
    ror = []
    for el in m.lerret:
        r = m.region[id(el)]
        if r in ("ror", "ende"):
            e = copy.deepcopy(el)
            if r == "ror":
                _strekk(e, None, slutt)
            else:
                _flytt(e, slutt - _boks(e)[0])
            ror.append(e)
    return {"typ": d["typ"], "mal": m, "elementer": ror + kolonner + ut, "w": max(1300.0, slutt + 100.0, bredde), "h": m.h, "deler": d, "tittel": tittel}


# --------------------------------------------------------------------------- cards and log
def _kortrader(spec: dict, x: _Sys, b: _Binder) -> list[tuple[str, str, str, str]]:
    """(kind, label, signal, view) for a system's card: its setpoints, then its curve, in the plants' own words."""
    import nabu_px as nx
    rader: list[tuple[str, str, str, str]] = []
    kurve: list[tuple[str, str, str, str]] = []
    sett: set[str] = set()
    for k in x.s["komp"].values():
        if _ROM.search(".".join(k["ledd"] + [k["navn"]])):
            continue
        for p in k["punkter"]:
            o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])
            o = o[5:] if o.startswith("slot:") else o
            orig, slot = (p.get("orig") or ""), (p["slot"] or "")
            hele = ".".join(k["ledd"] + [k["navn"], orig])
            if p["art"] == "bool":
                continue
            if re.search(r"utekomp", hele, re.I):
                if re.fullmatch(r"(utekomp[._]?)?(rakt|spk)", orig, re.I) and not re.search(r"\.X\b", hele):
                    # the curve opens on the component that holds it, on its settings
                    mappe = o.rsplit("/", 1)[0]
                    mappe = mappe[:-len("/Utekomp")] if mappe.endswith("/Utekomp") else mappe
                    if mappe == x.base and x.rolle("SB401"):
                        mappe = x.rolle("SB401")
                    kurve.append(("kurve", "Kurve", o, mappe))
                continue
            if slot.upper() == "SPK" or orig.upper() == "SPK":
                rader.append(("spk", "Aktuelt settpunkt", o, o.rsplit("/", 1)[0]))
            elif re.match(r"^sp(?!enn)", orig, re.I) or re.match(r"^SP", slot) or re.search(r"(start|hyst|stopp)$", orig, re.I):
                rad = _ord_paa(str(p.get("beskr") or ""), hele, orig)
                if rad.lower() in sett:
                    continue
                sett.add(rad.lower())
                rader.append(("sp", rad, o, ""))
    ut = sorted(rader, key=lambda r: ("start" not in r[1].lower(), "hyst" not in r[1].lower()))[:6] + kurve[:1]
    for _, _, o, _ in ut:
        b.funnet.add(o)
    return ut


def _ord_paa(beskr: str, hele: str, orig: str) -> str:
    """The label of a setpoint row: Utetemperatur start, Utehysterese stopp, or what the description says."""
    if re.search(r"ute", hele, re.I):
        if re.search(r"hyst", orig, re.I):
            return "Utehysterese stopp"
        if re.search(r"start", orig, re.I):
            return "Utetemperatur start"
    t = beskr.split(" - ")[-1].strip()
    t = re.sub(r"^(sp\.?|settp\.?|settpunkt)\s+", "", t, flags=re.I).strip() or nm._dec(orig)
    return t[:1].upper() + t[1:]


_SLOTORD = {"KMD": "Vender", "AM": "Vender", "AUTO": "Vender", "HOA": "Vender", "SB_AUTO": "Ventilvender", "JP_AUTO": "Pumpevender", "LX_AUTO": "Gjenvinnervender",
            "SP": "Settpunkt", "SYSVENDERSD": "SD-vender", "SYSTAVLE": "Tavlevender", "SPK": "Aktuelt settpunkt", "SP_AKT": "Aktuelt settpunkt", "AKT_SP": "Aktuelt settpunkt", "SP_MAX": "Høyeste settpunkt", "SP_MIN": "Laveste settpunkt"}


def _slotord(s: str) -> str:
    """A slot name in words: SP_VAV_MAX is Høyeste settpunkt VAV, SP_Lavtemp is Settpunkt lavtemp, SPMax is Høyeste settpunkt."""
    if s.upper() in _SLOTORD:
        return _SLOTORD[s.upper()]
    n = re.sub(r"^sP", "SP", s)
    n = re.sub(r"^SP(?=[A-ZÆØÅ][a-zæøå])", "SP_", n)
    d = [x for x in re.split(r"[_\s.]+|(?<=[a-zæøå])(?=[A-ZÆØÅ])", n) if x]
    tall = [re.sub(r"\D", "", x) for x in d if re.fullmatch(r"SP\d+", x, re.I)]
    if not any(re.fullmatch(r"SP\d*", x, re.I) for x in d):
        return s.replace("_", " ")
    foran = next((o for r, o in (("AKT|KV|KALK\\w*|SPK", "Aktuelt settpunkt"), ("MAX|MAKS", "Høyeste settpunkt"), ("MIN", "Laveste settpunkt")) if any(re.fullmatch(r, x, re.I) for x in d)), "Settpunkt")
    rest = [x for x in d if not re.fullmatch(r"SP\d*|AKT|KV|KALK\w*|MAX|MAKS|MIN", x, re.I)]
    return " ".join([foran, *tall, *(x if x.isupper() and len(x) < 4 or re.search(r"\d", x) else x.lower() for x in rest)])


def _radnavn(rader: list) -> list:
    """The rows of a card with names a person can tell apart. A description that only says what the numbers mean is no
    name, and neither is the slot: then the slot in words. Rows still alike get the code of their component."""
    ut = []
    for a, t, o, v in rader:
        s = nm._dec(o.rsplit("/", 1)[-1])
        if re.search(r"(^|\s)\d\s?=\s?\w", t) or t.strip().upper() == s.upper():
            q = re.fullmatch(r"(Tilluft|Avtrekk|Utetemp|Frost\w*|Natt|Dag)_SP_?(Akt|Max|Min|\d)?", s, re.I)
            t = _slotord(s)
            if q:
                foran = {"akt": "Aktuelt settpunkt", "max": "Høyeste settpunkt", "min": "Laveste settpunkt"}.get((q.group(2) or "").lower(), "Settpunkt")
                t = f"{foran} {q.group(1).lower()}" + (f" {q.group(2)}" if (q.group(2) or "").isdigit() else "")
        ut.append((a, t, o, v))
    like = [t.lower() for _, t, _, _ in ut]
    for i, (a, t, o, v) in enumerate(ut):
        if like.count(t.lower()) > 1:
            d = [nm._dec(q) for q in o.split("/points/", 1)[-1].split("/")]
            kode = next((q for q in reversed(d[:-1]) if _UTSTYR.match(q)), None) or next(iter(re.findall(r"^[A-ZÆØÅ]{2}\d{2,4}", d[-1])), None) \
                or next((q for q in reversed(d[:-1]) if re.search(r"[A-Za-zÆØÅæøå]{3}", q) and q not in ("Diverse", "SYSTEM")), None)
            if kode and kode.lower() not in t.lower():
                ut[i] = (a, f"{kode} {t[:1].lower() + t[1:]}", o, v)
    return ut


def _i_rekke(rader: list) -> list:
    """The switch first, then the setpoints by number, then what is reckoned from them, then the limits."""
    def nr(r):
        t = r[1].lower()
        return 0 if "vender" in t else 1 if re.search(r"settpunkt( \d+)?$", t) and not re.search(r"aktuelt|høyeste|laveste|maks|min", t) else 2 if re.search(r"aktuelt|kalkulert", t) else 3 if re.search(r"høyeste|laveste|maks|min", t) else 1.5
    return sorted(rader, key=lambda r: (nr(r), r[1].lower()))


def _jevnhoye(kort: list) -> list:
    """Cards beside each other are as tall as the tallest: the row is set by its middle, and the titles would stand unevenly."""
    cv = [c for k in kort for c in k.iter("CanvasPane") if re.match(r"[3-5]\d\d\.", c.get("viewSize", ""))]
    if cv:
        h = max(float(c.get("viewSize").split(",")[1]) for c in cv)
        for c in cv:
            c.set("viewSize", f"{c.get('viewSize').split(',')[0]},{h:.1f}")
    return kort


def _kort(mal: _Mal, x: _Sys, rader: list, b: _Binder, bygg: str = "") -> ET.Element | None:
    if mal.kort is None or not rader:
        return None
    ny = copy.deepcopy(mal.kort)
    cv = ny.find(".//CanvasPane")
    tittel = next((e for e in cv if e.tag == "BoundLabel" and re.search(r"3[1-7]0\.00n|Kursnavn", e.get("text", ""))), None)
    if tittel is not None:
        navn = x.navn + (f" {bygg}" if bygg and x.navn == "Hovedstokk" else "")
        tittel.set("text", f"{x.nr} - {navn}" if navn else x.nr)
        lay = tittel.get("layout", "").split(",")
        if len(lay) == 4:
            lay[2] = "310.0"                     # room for the longer names inside the card
            tittel.set("layout", ",".join(lay))
    mal_rad: dict[str, tuple[ET.Element, ET.Element]] = {}
    for inc in [e for e in cv if e.tag == "PxInclude"]:
        y = _boks(inc)[1]
        lab = next((e for e in cv if e.tag == "BoundLabel" and e is not tittel and abs(_boks(e)[1] - y) < 1), None)
        f = inc.get("ord", "")
        art = "kurve" if "sp_utek" in f else "spk" if "spk" in f else "sp" if "value_sp_80" in f else "verdi"
        if lab is not None:
            mal_rad.setdefault(art, (lab, inc))
            cv.remove(lab)
        cv.remove(inc)
    y = 60.0
    rader = _radnavn(rader)
    # the names decide where the values stand, and how wide the card is
    bred = max(150.0, min(330.0, max(nm.tekst_px(t) for _, t, _, _ in rader) + 12))
    skyv = bred - 150.0
    for n, (art, tekst, o, vis) in enumerate(rader):
        if art == "kurve" and n:
            y += 10.0                    # a little air before the curve, as in the plants
        par = mal_rad.get(art) or mal_rad.get("sp")
        if not par:
            continue
        lab, inc = copy.deepcopy(par[0]), copy.deepcopy(par[1])
        lab.set("text", nm.kort_tekst(tekst, bred - 8))
        for e in (lab, inc):
            bx = _boks(e)
            _flytt(e, skyv if e is inc else 0, y - bx[1])
        lx = lab.get("layout", "").split(",")
        if len(lx) == 4:
            lab.set("layout", ",".join([lx[0], lx[1], f"{bred:.1f}", lx[3]]))
        v = f"slotPath=s:{nm._esc_var(b.ord(o))}"
        if art != "sp":
            v += f"|slotPathView=s:{nm._esc_var(b.ord(vis or o))}"
        inc.set("variables", v)
        cv.append(lab)
        cv.append(inc)
        y += 20.0
    h = max(250.0, y + 30.0)
    cv.set("viewSize", f"{350.0 + skyv:.1f},{h:.1f}")
    if tittel is not None and skyv and len(lay) == 4:
        lay[2] = f"{310.0 + skyv:.1f}"
        tittel.set("layout", ",".join(lay))
    return ny


def _temperaturer(d: dict) -> list[str]:
    ut: list[str] = []
    for x, forste in ((d["hoved"], "45"), (d["primar"], "45")) + tuple((k, "4") for k in d["kurser"]):
        if not x:
            continue
        for f in forste:
            r = x.rolle(f"RT{f}01")
            if r and not any(p.startswith(r + "/") for p in x.plant.under):
                ut.append(r)
    return ut


# --------------------------------------------------------------------------- the page
def _byggnavn(sd: dict) -> str:
    """ Bygg A, or  Bygg C og DE  when circuits from another controller stand on the page."""
    alle = list(dict.fromkeys([sd["pref"]] + [p for d in sd["deler"] for p in d.get("ekstra_pref", [])]))
    if all(re.fullmatch(r"[A-ZÆØÅ]{1,3}", p) for p in alle):
        return " Bygg " + (", ".join(alle[:-1]) + " og " + alle[-1] if len(alle) > 1 else alle[0])
    t = ", ".join(dict.fromkeys(x for p in alle if (x := nm.sted_tekst([p]))))
    return " " + t if t else ""


def _side(sd: dict, deler: list[dict], b: _Binder, spec: dict, ferdig: tuple | None = None) -> str:
    frame = deler[0]["mal"]
    rot = frame.rot
    flyt = frame.flyt
    # the title
    tit = rot.find(".//BoundLabel")
    pref = _byggnavn(sd) if sd.get("flere") else ""
    if sd.get("tittel"):
        tit.set("text", sd["tittel"])
    elif sd["samlet"]:
        # by the numbers people know them under: process cooling drawn as a cooling central is still 350
        nr_ = lambda nr, typ: nr[:3] if re.match(r"3\d\d\.", nr or "") else typ
        typer = "/".join(sorted({nr_(q.nr if (q := (dl.get("deler") or dl).get("samlesys")) else "", dl["typ"]) for dl in deler} | {nr_(n["nr"], n["typ"]) for n in sd.get("noder") or ()}))
        tit.set("text", f"{typer} - Energisentral{pref}")
    else:
        nrs = {x.nr for x in deler[0]["deler"]["alle"]}
        navn_ = deler[0]["tittel"]
        if len(nrs) == 1 and re.match(r"3\d0 - ", navn_):
            navn_ = f"{next(iter(nrs))}{navn_[3:]}"
        tit.set("text", f"{navn_}{pref}")
    # the diagram: the parts under one another, each with its title when there are more
    cv = frame.lerret
    for c in list(cv):
        cv.remove(c)
    y, w = 0.0, 0.0
    sett_inc: set[str] = set()
    if ferdig:
        for e in ferdig[0]:
            cv.append(e)
        w, y = ferdig[1], ferdig[2]
    for dl in deler if not ferdig else ():
        dy = y
        if len(deler) > 1:
            dy += 40.0
            lab = ET.Element("Label", {"layout": f"10.0,{y + 5:.1f},600.0,30.0", "text": dl["tittel"], "font": "bold 16.0pt Tahoma",
                                       "foreground": "#404040", "halign": "left"})
            cv.append(lab)
        for e in dl["elementer"]:
            if e.tag == "WebWidget":
                if any(c.tag == "WebWidget" for c in cv):
                    continue
            elif e.tag == "PxInclude":
                key = e.get("variables", "")
                if "inc_vegg" in e.get("ord", "") and key in sett_inc:
                    continue
                sett_inc.add(key)
            if dy and e.tag != "WebWidget":
                _flytt(e, 0, dy)
            cv.append(e)
        y = dy + dl["h"]
        w = max(w, dl["w"])
    cv.set("viewSize", f"{w:.1f},{y:.1f}")
    # Betjening: one card per system, in the place of the template's
    rp = list(flyt)
    kortp = [x for x in rp if x.find(".//CanvasPane") is not None and (x.find(".//CanvasPane").get("viewSize") or "").startswith(("350.0,", "350,"))]
    pos = rp.index(kortp[0]) if kortp else len(rp)
    for x in kortp:
        flyt.remove(x)
    nye = []
    kort_sett: set[str] = set()
    for dl in deler:
        d = dl["deler"]
        for x in [d["primar"], d["hoved"]] + d["kurser"]:
            bygg = ""
            if x and hasattr(x, "hoved"):
                bygg, x = x.bygg, x.hoved        # a building on the main distribution: the card of its main line
            elif sd["samlet"] and x is d["hoved"]:
                import nabu_energi
                bygg = nabu_energi.byggnavn(d)
            if x and x.s["id"] not in kort_sett:
                kort_sett.add(x.s["id"])
                k = _kort(dl["mal"], x, _kortrader(spec, x, b), b, bygg)
                if k is not None:
                    nye.append(k)
    for i, k in enumerate(_jevnhoye(nye)):
        flyt.insert(pos + i, k)
    if not nye:
        for x in list(flyt):
            if any(e.get("text") == "Betjening" for e in x.iter("BoundLabel")):
                flyt.remove(x)
    # no schedule on a heating or cooling central: the template's place for one goes
    for x in list(flyt):
        tekster = [e.get("text", "") for e in x.iter("BoundLabel")]
        if "Tidsstyring" in tekster or any(t.startswith("UR-Hjelpetekst") for t in tekster) or x.find(".//CurrentDaySummary") is not None:
            flyt.remove(x)
    # the log: the temperatures of the main line and the circuits
    temp = [o for dl in deler for o in _temperaturer(dl["deler"])][:8]
    for x in list(flyt):
        ww = x.find(".//WebWidget[@js='view:webChart:ChartWidget']")
        tekster = [e.get("text", "") for e in x.iter("BoundLabel")]
        if ww is not None:
            if not temp:
                flyt.remove(x)
                continue
            for e in list(ww):
                if e.tag == "WbViewBinding":
                    ww.remove(e)
            for e in ww.findall("String"):
                if e.get("name") == "title":
                    e.set("value", "Temperaturer")
            for o in temp:
                ET.SubElement(ww, "WbViewBinding", {"ord": b.ord(o)})
                b.funnet.add(o)
        elif not temp and any(t.startswith("Logger") for t in tekster):
            flyt.remove(x)
    nm._tett_hull(rot)
    ut = re.sub(r"^<\?xml[^>]*\?>\s*", "", ET.tostring(rot, encoding="us-ascii").decode("ascii"))
    return '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n' + ut


def bygg(spec: dict, an: dict) -> dict:
    """{file name: Tegning} for the central pictures of the plan."""
    import nabu_px as nx
    ut = {}
    for sd in plan(spec, an):
        enhet = next((x.s["komp"] and next(iter(next(iter(x.s["komp"].values()))["punkter"]), {}).get("enhet")
                      for d in sd["deler"] for x in d["alle"]), None)
        b = _Binder(sd["base"], _utefoler(spec, an, enhet) if enhet else None)
        if sd["samlet"]:
            import nabu_energi
            xml, w_, h_ = nabu_energi.bygg_side(spec, an, sd, b)
        else:
            deler = [p for p in (_bygg_del(d, b, spec.get("valg")) for d in sd["deler"]) if p]
            if not deler:
                continue
            xml = _side(sd, deler, b, spec)
            w_, h_ = int(max(dl["w"] for dl in deler)), int(sum(dl["h"] for dl in deler))
        alle = [x for d in sd["deler"] for x in d["alle"]]
        t = nx.Tegning(w_, h_, sd["side"].rsplit("/", 1)[-1][:-3])
        t.xml = xml
        t.mangler = sorted(b.mangler)
        t.ekstra = {k: x for d in sd["deler"] for k, x in (d.get("ekstra") or {}).items()} | {f"Include/{k}": x for k, x in b.ekstra.items()}
        t.xml = t.xml.replace("file:^@MAPPE@/", f"file:^{nx._mappe_for(spec)}/")
        t.kilde = "modul:" + MAL[sd["deler"][0]["typ"]]
        t.relativ = sd["base"]
        t.base = sd["base"]
        t.sys_id = (" ".join(dict.fromkeys(dl["typ"] for dl in sd["deler"])) + (f" {sd['pref']}" if sd.get("flere") else "")) if not sd["samlet"] \
            else ("Energisentral" + (f" {sd['pref']}" if sd.get("flere") else ""))
        t.systemer = [x.s["id"] for x in alle]
        t.styring = _styring(sd, spec.get("valg") or {})
        t.f = [{"t": "inc", "fil": "mal", "x": 0, "y": 0, "w": 0, "h": 0, "navn": sd["side"],
                "vars": {str(i): "slot:" + o for i, o in enumerate(sorted(b.funnet))}}]
        ut[sd["side"]] = t
    return ut
