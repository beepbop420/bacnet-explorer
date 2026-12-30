"""NABU: the right include for the signals a component really has.

The module draws a pump, a valve or a sensor in three families of includes that look the same and read differently:

* TC2     reads the names of the older controllers under the component folder: Start, Drift, Feil, Auto, AO, SB_AU ...
* the module's standard reads S, D, A, C, KMD, MV ...
* freeTag takes one path per signal and a name to show, and so works with any names at all.

A page asks for the TC2 one, since that is what the templates are drawn with. Here the component's own points are looked
at, and the family that reads them is put in its place, moved so its symbol stands exactly where the other's stood.
With freeTag the points are found by what they are: a start, an alarm, an output, by name first and description second.
"""
from __future__ import annotations

import functools
import re
import xml.etree.ElementTree as ET

import nabu_kilder as nk
import nabu_modul as nm

# the TC2 include by what it draws -> the same symbol in the standard family and in freeTag
_STD = {
    "pump/inc_O_V": ("pump/JP_up_left", "pump/up_left"), "pump/inc_O_H": ("pump/JP_up_right", "pump/up_right"),
    "pump/inc_N_V": ("pump/JP_down_left", "pump/down_left"), "pump/inc_N_H": ("pump/JP_down_right", "pump/down_right"),
    "pump/inc_H_O": ("pump/JP_right_up", "pump/right_up"), "pump/inc_H_N": ("pump/JP_right_down", "pump/right_down"),
    "pump/inc_V_O": ("pump/JP_left_up", "pump/left_up"), "pump/inc_V_N": ("pump/JP_left_down", "pump/left_down"),
    "valve/inc_3_O_V": ("valve/analog/3_up_left", "valve/analog/3_up_left"), "valve/inc_3_O_H": ("valve/analog/3_up_right", "valve/analog/3_up_right"),
    "valve/inc_3_N_V": ("valve/analog/3_down_left", "valve/analog/3_down_left"), "valve/inc_3_N_H": ("valve/analog/3_down_right", "valve/analog/3_down_right"),
    "valve/inc_3_H_O": ("valve/analog/3_right_up", "valve/analog/3_right_up"), "valve/inc_3_H_N": ("valve/analog/3_right_down", "valve/analog/3_right_down"),
    "valve/inc_3_V_O": ("valve/analog/3_left_up", "valve/analog/3_left_up"), "valve/inc_3_V_N": ("valve/analog/3_left_down", "valve/analog/3_left_down"),
    "valve/inc_2_V_H": ("valve/analog/2_vert_right", "valve/analog/2_vert_right"), "valve/inc_2_V_V": ("valve/analog/2_vert_left", "valve/analog/2_vert_left"),
    "valve/inc_2_H_O": ("valve/analog/2_hori_up", "valve/analog/2_hori_up"), "valve/inc_2_H_N": ("valve/analog/2_hori_down", "valve/analog/2_hori_down"),
    "fan/inc_H": ("fan/fan_right", "fan/right"), "fan/inc_V": ("fan/fan_left", "fan/left"),
    "damper/duct/inc_hori_O": ("damper/duct_hori_O", "damper/hori_up"),
}
# which slot names make a family worth using: the ones that carry the state of the thing
_TRENGER = {"pump": ({"Start", "Drift"}, {"S", "D"}), "fan": ({"Start", "Drift", "JV_AU"}, {"S", "D", "C"}),
            "valve": ({"AO", "SB_AO", "C"}, {"C"}), "damper": ({"AO"}, {"C", "S"})}
_NAVN = {
    "S": r"start|s|do|bo|cmd|kommando|start_?a|jp_do|jp_start|aktiver", "D": r"drift|d|op|run|status|driftsignal|di|fbk?|st",
    "A": r"feil|a|a1|al|alarm|fault|trip|jp_feil|motorvern|mv_feil|err", "C": r"ao|c|au|sb_ao|sb_au|jv_au|p[aå]drag|gn|utg|out|paadrag|stgn|pos",
    "KMD": r"auto|kmd|am|sb_auto|jp_auto|modus|vender|hoa|sw", "PV": r"pv|mv|verdi|ai|m[aå]ling|temp|tmp", "SP": r"sp|settpunkt|set",
    "SPK": r"spk|rakt|utekomp_rakt|aktsp|spakt|beregnet|wsp|sp_akt",
}
_TEKST = {
    "S": r"\bstart(signal)?\b", "D": r"\bdrift(sindikering|ssignal|status)?\b", "A": r"\b(feil|alarm|motorvern|utl[øo]st)\b",
    "C": r"p[åa]drag|utgangssignal|hastighet|turtall", "KMD": r"vender|auto|manuell", "PV": r"temperatur|trykk|m[åa]ling",
    "SP": r"\bsettpunkt\b|\bsp\b", "SPK": r"kalkulert|utregnet|arbeidende",
}


@functools.lru_cache(maxsize=512)
def _anker(sti: str) -> tuple[float, float, float, float] | None:
    """(view width, view height, x, y) with the middle of the symbol, for an include by its path in the module."""
    x = nk.modul_fil(sti)
    if not x:
        return None
    try:
        rot = ET.fromstring(x.encode("utf-8"))
    except ET.ParseError:
        return None
    c = rot.find("content/CanvasPane")
    if c is None:
        return None
    try:
        w, h = (float(v) for v in (c.get("viewSize") or "").split(",")[:2])
    except ValueError:
        return None
    for p in c.iter("Picture"):
        bilder = [p.get("image") or ""] + [i.get("value") or "" for i in p.iter("Image")] + [v.get("map") or "" for v in p.iter() if v.get("map")]
        if any(re.search(r"/symbols/(pump|valve|fan|sensors|damper|compressor|coil|heat_recovery)/", b) for b in bilder):
            try:
                a, b, d, e = (float(v) for v in (p.get("layout") or "").split(",")[:4])
            except ValueError:
                continue
            return w, h, a + d / 2, b + e / 2
    return w, h, w / 2, h / 2


def _under(plant, o: str) -> dict[str, str]:
    """{name under the component: path} of its points, as the station spells them."""
    n = len(o) + 1
    ut = {nm._dec(p[n:]): p for p in plant.under if p.startswith(o + "/") and not any(q.startswith(p + "/") for q in plant.under)}
    if not ut and virtuell(plant, o):                    # JP401_S, JP401_Op ... side by side: together they are JP401
        ut = {nm._dec(p[n:]): p for p in plant.under if p.startswith(o + "_") and "/" not in p[n:]}
        if o in plant.kjent:
            ut["PV"] = o
    return ut


def virtuell(plant, o: str) -> bool:
    """A component that is not a folder: its signals share the first part of their names (IK001_Al, IK001_S)."""
    return not any(p.startswith(o + "/") for p in plant.under) and any(p.startswith(o + "_") for p in plant.under)


# controllers that name the signals in English, in one word: SupMotorON, SplyFanVarPos
_ENG = {"S": r"(Cmd|Start|OnOff)$", "D": r"(Motor|Fan|Pump)?(ON|On|Run|Running)$|OpSta$", "A": r"(Alarm|Alm|Fault|Trip)$", "C": r"(Motor|Fan|Var)(Set|Pos|Out|Output|Speed)$|ActVal$"}
_GRENSE = r"minimum|maks|maximum|grense|for kalkulering|manuel|h[øo]y\b|lav\b|forsinkelse"


def roller(plant, o: str, tekst: dict[str, str] | None = None) -> dict[str, str]:
    """{S, D, A, C, KMD, PV, SP, SPK: path} of a component's points, by name first and description second."""
    pkt = _under(plant, o)
    if not pkt:                                          # the component is one point: it is its own signal
        art = getattr(plant, "art", {}).get(o)
        return {"S": o, "D": o, "A": o, "PV": o} if art == "bool" else {"PV": o, "C": o} if art else {"PV": o, "C": o, "S": o}
    ut = _roller_av(pkt, o, tekst)
    navn = nm._dec(o.rsplit("/", 1)[-1])
    if (e := next((p for n, p in pkt.items() if nm._dec(n) == navn), None)) and getattr(plant, "art", {}).get(e) == "num":
        ut["PV"] = e                                     # QD40/QD40: the one that has the name of the folder is what it measures
    if (l := loest(plant, o)) and l not in ut.values():
        t = (tekst or {}).get(l, "").lower()
        if getattr(plant, "art", {}).get(l) == "bool":
            rolle = "A" if re.search(r"feil|alarm|utl[øo]st", t) else "D" if re.search(r"\bdrift", t) else "S"
        else:
            rolle = "C" if re.search(r"p[åa]drag|styresignal|utgang|hastighet", t) else "PV"
        ut.setdefault(rolle, l)
    return ut


def loest(plant, o: str) -> str:
    """The one signal of a component that lies in Diverse under its own name, while the rest lie in its folder."""
    mor, _, navn = o.rpartition("/")
    l = f"{mor}/Diverse/{navn}"
    return l if l in plant.kjent and not mor.endswith("/Diverse") else ""


def annet_sted(plant, o: str) -> dict[str, str]:
    """A machine with a controller of its own: the signals of the same component of the same system on another controller,
    {name under the component: path}. The central knows the heat pump by one switch, the heat pump knows the rest."""
    hode, _, hale = o.partition("/points/")
    ut: dict[str, str] = {}
    for p in plant.kjent:
        h, _, t = p.partition("/points/")
        if h != hode and t.startswith(hale) and t[len(hale):len(hale) + 1] in ("_", "/") and p + "/" not in plant.kjent:
            ut[nm._dec(t[len(hale) + 1:])] = p
    return ut


def _roller_av(pkt: dict[str, str], o: str, tekst: dict[str, str] | None = None) -> dict[str, str]:
    ut: dict[str, str] = {}
    egen = re.match(r"[A-Za-zÆØÅæøå]*", nm._dec(o.rsplit("/", 1)[-1])).group(0).upper()      # SB40: its own signals are SB_AU and SB_Auto
    rekke = sorted(pkt.items(), key=lambda x: (x[0].count("/"), len(x[0])))
    for rolle, m in _NAVN.items():
        treff = []
        for n, p in rekke:
            siste = n.rsplit("/", 1)[-1]
            if p in ut.values():
                continue
            if re.fullmatch(m, siste, re.I) or re.fullmatch(m, n.replace("/", "_"), re.I):
                treff.append((0, p))
            elif (d := re.fullmatch(r"([A-ZÆØÅ]{2})_(.+)", siste)) and re.fullmatch(m, d.group(2), re.I):    # LX_AO, LX_DO, SB_AU
                treff.append((1 if d.group(1) == egen or egen not in ("SB", "LV", "LR", "JV", "JP") else 2, p))
        if treff:
            ut[rolle] = min(treff, key=lambda x: x[0])[1]
    for rolle, m in _ENG.items():
        if rolle not in ut and (p := next((p for n, p in rekke if p not in ut.values() and re.search(m, n.rsplit("/", 1)[-1])), None)):
            ut[rolle] = p
    if tekst:
        for rolle, m in _TEKST.items():
            if rolle not in ut:
                p = next((p for p in pkt.values() if p not in ut.values() and re.search(m, tekst.get(p, ""), re.I) and not (rolle in ("C", "PV", "S", "D") and re.search(_GRENSE, tekst.get(p, ""), re.I))), None)
                if p:
                    ut[rolle] = p
    return ut


def velg(fil: str, plant, o: str, ord_, tekst: dict[str, str] | None = None) -> tuple[str, dict[str, str], dict[str, str], tuple[float, float, float, float] | None]:
    """The include for what `fil` (pump/inc_O_V.px) draws, given the component at station path o.

    Returns (path inside px/, its variables, its texts, (w, h, dx, dy) where it is not the size and place of the TC2 one)."""
    kort = re.sub(r"\.px$", "", fil)
    art = kort.split("/", 1)[0]
    tc2 = f"beckhoff/TC2/include/{kort}.px"
    if art == "sensor":
        # the TC2 sensors take the point itself; a sensor with a folder shows its measurement
        pkt = _under(plant, o)
        if pkt:
            maal = next((pkt[n] for n in ("MV", "PV", "Verdi", "AI") if n in pkt), None) or roller(plant, o, tekst).get("PV") or next(iter(pkt.values()))
            sp = next((pkt[n] for n in ("SPK", "SP") if n in pkt), "")
            fri = {"inc_O": "up", "inc_N": "down", "inc_V": "left", "inc_H": "right", "inc_free_H": "free_right", "inc_free_V": "free_left",
                   "inc_vegg_H": "right_wall_outside"}.get(kort.split("/")[-1])
            if fri:
                alarm = next((pkt[n] for n in ("A", "A1", "AL") if n in pkt), "")
                til = f"freeTag/include/sensor/{fri}.px"
                return (til, {"slotPathPV": ord_(maal), "slotPathSPK": ord_(sp) if sp.endswith("SPK") else "slot:NA", "slotPathSP": ord_(sp) if sp.endswith("/SP") else "slot:NA",
                              "slotPathA": ord_(alarm) if alarm else "slot:NA", "slotPathUteKomp": "slot:NA"}, {"Tag": nm._dec(o.rsplit("/", 1)[-1])}, _flytt(tc2, til))
            return tc2, {"slotPath": ord_(maal), "slotPathSp": ord_(sp) if sp else ""}, {}, None
        return tc2, {"slotPath": ord_(o), "slotPathSp": ""}, {}, None
    if art == "pump" and "duo" in kort:
        return _duo(kort, tc2, plant, o, ord_, tekst)
    if kort not in _STD or art not in _TRENGER:
        return tc2, {"slotPath": ord_(o)}, {}, None
    har = {n for n in _under(plant, o)} if not virtuell(plant, o) else set()
    a, b = _TRENGER[art]
    if art in ("pump", "fan"):                             # Data_Start and Data_Drift are Start and Drift in a structure: the page gets a copy that reads them
        har |= {n[5:] for n in har if n.startswith("Data_") and n[5:] in a | b}
    std_vars = {"slotPath": ord_(o)} | ({"slotPathXS": ""} if art in ("pump", "fan") else {})
    if har & a and not (art == "valve" and har & a == {"C"} and "KMD" in har):
        return tc2, std_vars, {}, None
    std = f"{nk.px_prefiks()}/include/{_STD[kort][0]}.px"
    if har & b and nk.modul_fil("px/" + std):
        v = {"slotPath": ord_(o)} | ({"slotPathXS": "slot:NA"} if art in ("pump", "fan") else {}) | ({"slotPathUK": "slot:NA"} if art == "valve" else {})
        return std, v, {}, _flytt(tc2, std)
    fri = f"freeTag/include/{_STD[kort][1]}.px"
    if nk.modul_fil("px/" + fri):
        r = roller(plant, o, tekst)
        x = lambda k: ord_(r[k]) if r.get(k) else "slot:NA"        # a path that is not there hides that part
        navn = {"Tag": re.sub(r"^.*_(?=(SB|JP)$)", "", nm._dec(o.rsplit("/", 1)[-1]))}        # SYD_SB in the folder RAD: the circuit has its own heading
        if art in ("pump", "fan"):
            v = {"slotPathS": x("S"), "slotPathD": x("D"), "slotPathA": x("A"), "slotPathC": x("C"), "slotPathKMD": x("KMD"),
                 "slotPathXS": "slot:NA", "slotPathPopup": ord_(o) if o in plant.kjent else next((x(k) for k in ("S", "D", "C", "A") if r.get(k)), "slot:NA")}      # nothing to open hides the whole symbol
            if r.get("PV") == o:
                v |= {"slotPathC": "slot:NA"} if r.get("S") else {}
                v |= {"slotPathD": "slot:NA", "slotPathA": "slot:NA"}
        elif art == "valve":
            dig = fri.replace("/analog/", "/digital/")
            if not r.get("C") and (r.get("S") or r.get("D")):              # open or closed, nothing between
                if nk.modul_fil("px/" + dig):
                    return dig, {"slotPathS": x("S") if r.get("S") else x("D"), "slotPathUteKompSPK": x("SPK")}, navn, _flytt(tc2, dig)
                r["C"] = r.get("S") or r["D"]
            v = {"slotPathC": x("C"), "slotPathUteKompSPK": x("SPK")}
        else:
            v = {"slotPathC": x("C"), "slotPathS": x("S") if r.get("S") else x("D")}
        return fri, v, navn, _flytt(tc2, fri)
    return tc2, std_vars, {}, None


def _duo(kort: str, tc2: str, plant, o: str, ord_, tekst: dict[str, str] | None) -> tuple:
    """Twin pumps: the TC2 include where the names are DriftA, FeilB ..., else freeTag with the signals told apart by
    the A or B, or the 1 or 2, they end in, or by the pump they name in their description."""
    pkt = _under(plant, o)
    navn = nm._dec(o.rsplit("/", 1)[-1])
    ab = [x.strip() for x in re.split(r"[/_+]", navn) if re.search(r"\d", x)] if re.search(r"[/_+]", navn) else []
    ab = ab[:2] if len(ab) >= 2 else [navn + "A", navn + "B"]
    if ab[1].isdigit():                                    # JP40_41 is JP40 and JP41
        ab[1] = re.match(r"\D*", ab[0]).group(0) + ab[1]
    if {"DriftA", "FeilA", "StartA"} & {re.sub(r"^Data_", "", n) for n in pkt}:
        xs = {i: next((pkt[n] for n in (f"XS{i}", f"Data_XS{i}") if n in pkt), "") for i in "AB"}
        return tc2, {"slotPath": ord_(o)} | {f"slotPathXS{i}": ord_(p) if p else "" for i, p in xs.items()}, {"nameJpA": ab[0], "nameJpB": ab[1]}, None
    retn = {"H": "right", "V": "left", "O": "up", "N": "down"}.get(kort.split("inc_")[-1][:1], "up")
    fri = f"freeTag/include/pump/duo/{retn}.px"

    def finn(rolle: str, i: int) -> str:
        m_ = _NAVN[rolle]
        for n, p in pkt.items():
            s = n.replace("/", "_")
            g = re.fullmatch(rf"(?:{m_})_?(?:{'AB'[i]}|{i + 1})", s, re.I) or (re.fullmatch(rf"(?:{'AB'[i]}|{i + 1})_?(?:{m_})", s, re.I))
            if g and not (rolle in ("S", "D") and re.fullmatch(r"A[12]", s)):
                return p
        if tekst:
            p = next((p for p in pkt.values() if re.search(re.escape(ab[i]) + r"\b", tekst.get(p, "").rsplit("-", 1)[-1], re.I) and re.search(_TEKST.get(rolle, "$^"), tekst.get(p, ""), re.I)), None)
            if p:
                return p
        return ""
    v: dict[str, str] = {}
    for i in (0, 1):
        for r in ("S", "D", "A", "C"):
            p = finn(r, i)
            v[f"slotPath{i + 1}{r}"] = ord_(p) if p else "slot:NA"
        v[f"slotPath{i + 1}XS"], v[f"slotPath{i + 1}Popup"] = "slot:NA", ord_(o)
    felles = roller(plant, o, tekst).get("KMD")
    v["slotPath1KMD"] = ord_(felles) if felles else "slot:NA"
    # freeTag shows the names only where there is a start signal; without one the TC2 twin draws both pumps named
    if nk.modul_fil("px/" + fri) and all(v[f"slotPath{i}S"] != "slot:NA" for i in (1, 2)):
        return fri, v, {"Tag1": ab[0], "Tag2": ab[1]}, _flytt_duo(tc2, fri)
    return tc2, {"slotPath": ord_(o), "slotPathXSA": "", "slotPathXSB": ""}, {"nameJpA": ab[0], "nameJpB": ab[1]}, None


def _flytt_duo(fra: str, til: str) -> tuple[float, float, float, float] | None:
    """As _flytt, by the middle between the two pumps."""
    def midt(sti: str):
        x = nk.modul_fil("px/" + sti) or ""
        vs = re.search(r'viewSize="([\d.]+),([\d.]+)"', x)
        p = {(float(a), float(b)) for a, b in re.findall(r'<Picture[^>]*?layout="([\d.]+),([\d.]+),30\.0,30\.0"[^>]*?symbols/pump/', x)}
        if not vs or not p:
            return None
        return float(vs.group(1)), float(vs.group(2)), sum(a for a, _ in p) / len(p) + 15, sum(b for _, b in p) / len(p) + 15
    a, b = midt(fra), midt(til)
    return (b[0], b[1], a[2] - b[2], a[3] - b[3]) if a and b else None


def _flytt(fra: str, til: str) -> tuple[float, float, float, float] | None:
    """(w, h, dx, dy) that puts the symbol of `til` where the symbol of `fra` is, or None when they are alike."""
    a, b = _anker("px/" + fra), _anker("px/" + til)
    if not a or not b or a == b:
        return None
    return b[0], b[1], a[2] - b[2], a[3] - b[3]


def sett(el: ET.Element, fil: str, plant, o: str, ord_, modul: str, tekst: dict[str, str] | None = None, behold: dict[str, str] | None = None) -> ET.Element:
    """Fills a PxInclude element (with its layout as for the TC2 include) for the component at o."""
    sti, vars_, navn, flytt = velg(fil, plant, o, ord_, tekst)
    if behold:
        vars_ = {k: (behold[k] if k in behold and v in ("", "slot:NA") else v) for k, v in vars_.items()} | {k: v for k, v in behold.items() if sti.startswith("beckhoff/")}
    el.set("ord", f"module://{modul}/px/{sti}")
    el.set("variables", "|".join(f"{k}=s:{nm._esc_var(v) if v else ''}" for k, v in vars_.items()))
    for st in [c for c in el if c.tag == "String"]:
        el.remove(st)
    for k, v in navn.items():
        ET.SubElement(el, "String", {"name": k, "value": v})
    if flytt and el.get("layout"):
        x, y, *_ = (float(v) for v in el.get("layout").split(","))
        w, h, dx, dy = flytt
        el.set("layout", f"{x + dx:.1f},{y + dy:.1f},{w:.1f},{h:.1f}")
    return el
