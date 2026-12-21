"""NABU: what the points are, which slot names fit the modules, and the pictures drawn around them.

Everything here is built from the 34-field Variabel rows that NABO holds. Nothing reaches a plant.
The pictures are drawn as a plain list of shapes, so the same list becomes the .px file and the
preview in the page: what you look at is what is written.
"""
from __future__ import annotations

import re
import unicodedata
from pathlib import Path
from xml.sax.saxutils import quoteattr

import nabo_bog as nb
import nabu_kilder
import nabu_fasit as nf


def _modulnavn() -> str:
    """The module's name as stations know it (module://<name>/...), read from the module on this PC."""
    return nabu_kilder.modulnavn()


SYSTEMER = {"310": "Tappevann", "320": "Varme", "330": "Kjøling", "340": "Sprinkler", "360": "Ventilasjon",
            "370": "Kulde", "380": "Prosess", "400": "Elkraft", "430": "Belysning", "500": "Tele"}
# Components by the letters in front of the number (TFM-style).
KOMP = {"JV": "vifte", "LK": "vifte", "FV": "vifte", "JP": "pumpe", "SB": "ventil", "SM": "ventil", "SV": "ventil",
        "RT": "foler", "RF": "foler", "RY": "foler", "RP": "foler", "QT": "foler", "QD": "foler", "QP": "foler",
        "LV": "batteri", "LX": "batteri", "VGV": "veksler", "KA": "veksler", "XS": "bryter", "XA": "bryter",
        "JK": "kompressor", "JKZ": "kompressor", "JPA": "pumpe", "RG": "foler"}
# What each module slot is, and the words in a point name that point to it. First match wins.
SLOT_ORD = [
    ("KMD", r"\b(vender|kmd|hand.?auto|auto.?man|driftsvelger|modus)\b", "enum"),
    ("MAN", r"manuell|manuelt", "num"),
    ("MDT", r"driftstid|driftstimer|timeteller|\bmdt\b", "num"),
    ("SERVICE_A", r"service", "bool"),
    ("FF", r"frost", "bool"),
    ("A", r"alarm|feil|trip|vakt|fault|utl[øo]st|overlast|filter|brann|r[øo]yk", "bool"),
    ("SPK", r"kalkulert|aktivt.?(b[øo]r|sett)|b[øo]rverdi.?kalk", "num"),
    ("SP", r"settpunkt|b[øo]rverdi|\bsp\b|setpoint", "num"),
    ("KV", r"virkningsgrad|gjenvinn", "num"),
    ("C", r"p[åa]drag|styresignal|ventilstilling|turtall|utsignal|\bcmd\b|\bc\b", "num"),
    ("S", r"start|stopp|\bdrift\b|status|g[åa]r|tilbakemelding|\bgang\b|k[øo]rer", "bool"),
    ("MV", r"m[åa]ling|temperatur|\btemp\b|f[øo]ler|\bmv\b|\bpv\b", "num"),
]
MODUL_SLOTS = {"S", "D", "C", "KMD", "MAN", "MDT", "A", "A1", "A2", "A3", "AL", "AL1", "AL2", "KV_AL", "FF", "SERVICE_A",
               "RST", "COM", "MV", "MV1", "MV2", "MV3", "MV4", "MV5", "MV6", "PV", "SP", "SP1", "SP2", "SP_MAX", "SPK",
               "SPA", "AG", "KV", "FKJ_S"}


def tolk_tag(tag: str) -> dict:
    """360.001.JV401.Start  or  A_320_031_A126_RT05_PV -> system, nr, kurs-gruppe, komponent, slot."""
    deler = [d for d in re.split(r"[._]", str(tag)) if d != ""]
    ut = {"system": "", "nr": "", "ledd": [], "komp": "", "slot": "", "type": "", "tall": "", "pre": ""}
    i = next((k for k, d in enumerate(deler) if re.fullmatch(r"\d{3}", d)), None)
    if i is None:
        ut["slot"] = deler[-1] if deler else ""
        if len(deler) > 1:
            ut["komp"] = deler[-2]
    else:
        ut["system"] = deler[i]
        ut["pre"] = ".".join(deler[:i])     # a building or block letter in front, kept as it is: not every plant has one
        rest = deler[i + 1:]
        if rest and re.fullmatch(r"\d{2,4}", rest[0]):
            ut["nr"] = rest[0]; rest = rest[1:]
        if len(rest) >= 2:
            ut["komp"] = rest[-2]; ut["ledd"] = rest[:-2]; ut["slot"] = rest[-1]
        elif rest:
            ut["slot"] = rest[-1]
    _sett_type(ut)
    return ut


def _tokens(tag: str) -> list[str]:
    t = str(tag).strip()
    return [re.sub(r"\s+", "_", x.strip()) for x in (t.split(".") if "." in t else t.split("_")) if x.strip()]


def _hode_lengde(d: list[str]) -> int:
    """How many leading tokens are building letters, system and number. 0 when the tag does not look like a system tag."""
    i = 0
    q = next((k for k, x in enumerate(d[:3]) if re.fullmatch(r"\d{3}", x)), None)
    if q is not None and q > 0 and q < len(d) - 1 and all(not re.fullmatch(r"\d{2,4}", x) for x in d[:q]):
        i = q                                   # whatever stands before the system is the building: TB, +[14]TB, CDE
    while i < len(d) - 1 and i < 2 and re.fullmatch(r"[A-Za-z]{1,4}", d[i]) and d[i].upper() != "SYSTEM":
        i += 1
    j = i
    if j < len(d) and d[j].upper() == "SYSTEM":
        return j + 1
    n = 0
    while j < len(d) and n < 2 and re.fullmatch(r"\d{2,5}", d[j]):
        j += 1
        n += 1
    return j if j > i else 0


def _rom_deler(x: str) -> list[str]:
    """A026/A159 and A154_A156 are two rooms in one folder, A026/159 (the repeated letter dropped). SK41/51 is a pair
    of VAV boxes, SK41_51."""
    m = re.fullmatch(r"([A-Za-z]\d+)[/_]([A-Za-z]?)(\d+)", x)
    if m and (not m.group(2) or m.group(2).upper() == m.group(1)[0].upper()):
        return [f"{m.group(1)}/{m.group(3)}"]
    m = re.fullmatch(r"([A-Za-z]{2,}\d+)[/](\d+)", x)
    if m:
        return [f"{m.group(1)}_{m.group(2)}"]
    return [x]


def _prefiks_av(d: list[str]) -> str:
    k = next((q for q, x in enumerate(d) if re.fullmatch(r"\d{2,5}", x)), 0)
    return ".".join(d[:k])


def _prefiks_regler(tagger: list) -> tuple[str, dict]:
    """The building letters of a device: (the one the loose tags get, a map to the spelling each variant is written as).
    +_14_TB, +[14]TB and TB are one building. A tag with no letters gets them only when a good share of the tags have them."""
    fra: dict[str, int] = {}
    uten = 0
    for t in tagger:
        d = _tokens(t)
        if not d or not _hode_lengde(d):
            continue
        p = _prefiks_av(d)
        if p:
            fra[p] = fra.get(p, 0) + 1
        else:
            uten += 1
    if not fra:
        return "", {}
    nok = lambda x: re.sub(r"[\W_]", "", x).upper()
    kanon = {}
    for p in fra:
        gruppe = [q for q in fra if nok(q) and (nok(q) == nok(p) or (nok(q).endswith(nok(p)) and re.search(r"[\d\W_]", q)))]
        lengst = max(gruppe, key=lambda q: (len(nok(q)), fra[q]))
        kanon[p] = max((q for q in gruppe if nok(q) == nok(lengst)), key=lambda q: fra[q])
    topp = max(fra, key=fra.get)
    felles = kanon[topp] if sum(fra.values()) >= 0.4 * (sum(fra.values()) + uten) else ""
    return felles, kanon


def _med_prefiks(d: list[str], felles: str, kanon: dict) -> str:
    p = _prefiks_av(d)
    rest = d[len(_tokens(p)) if p else 0:] if p else d
    if p:
        p = kanon.get(p, p)
    elif felles and d[0].upper() != "SYSTEM":      # the plant-wide SYSTEM signals carry no building
        p = felles
    return ".".join(([p] if p else []) + rest)


def stasjon_deler(tag: str, sb_for=None, rom_for=None) -> tuple[list[str], str]:
    """Folders and slot the way the stations built from these tags have them: the first part after the system is the
    folder (a component, a room), everything after it is one slot joined with _, and a lone signal goes to Diverse.
    The heating curve (Utekomp) with no component of its own sits in the first shunt valve of its system. In a room
    system, where the number is the room, the signals sit straight in the room's folder."""
    d = _tokens(tag)
    if not d:
        return [], "_"
    j = _hode_lengde(d)
    if j == 0 or j >= len(d):
        return d[:-1], d[-1]
    head, rest = d[:j], d[j:]
    system = head[-1].upper() == "SYSTEM"
    if len(rest) == 1:
        return (head if system or (rom_for and rom_for(head)) else head + ["Diverse"]), rest[0]
    if system:
        return (head + rest[:-1] + ["Diverse"] if len(rest) == 2 else head + rest[:-1]), rest[-1]
    if rest[0].lower() == "utekomp" and sb_for:
        sb = sb_for(head)
        if sb:
            return head + [sb], "_".join(rest)
    mapper = _rom_deler(rest[0])
    k = 1
    while k < len(rest) - 1 and mapper[-1].lower() == "rom":          # Rom is a folder of its own, the room follows
        mapper += _rom_deler(rest[k])
        k += 1
    if k < len(rest) - 1 and re.fullmatch(r"[A-Za-z]{2,}\d+", rest[0]) and re.fullmatch(r"\d{2,3}", rest[k]):
        mapper = [f"{rest[0]}_{rest[k]}"]                              # SK402.502: the pair of VAV boxes is one folder
        k += 1
    while k < len(rest) - 1 and re.fullmatch(r"\d+", rest[k]):
        mapper.append(rest[k])
        k += 1
    if k < len(rest) - 1 and re.fullmatch(r"[A-Z]", rest[k]) and re.fullmatch(r"[A-Za-z]\d{2,}", mapper[-1]):
        mapper[-1] += rest[k]                                         # A219.A is the room A219A
        k += 1
    return head + mapper, "_".join(rest[k:])


def _sett_type(ut: dict) -> None:
    m = re.fullmatch(r"([A-Za-zÆØÅæøå]+?)(\d+)", ut["komp"] or "")
    ut["type"], ut["tall"] = "", ""
    if m:
        pre = m.group(1).upper()
        ut["type"] = KOMP.get(pre) or KOMP.get(pre[:2], "")
        ut["tall"] = m.group(2)


_GRENSE = re.compile(r"h[øo]y|lav|max|min|grense|vav|nedre|[øo]vre|hyst|diff", re.I)


def _slotvalg(slot: str, beskr: str, art: str, komptype: str = "") -> tuple[str, str] | None:
    """The module slot that fits this point, or None when nothing is certain."""
    tekst = f"{slot} {beskr}".lower()
    for navn, mønster, grunnart in SLOT_ORD:
        if re.search(mønster, tekst):
            if grunnart == "bool" and art not in ("bool", "enum"):
                continue
            if grunnart == "enum" and art != "enum":
                continue
            if grunnart == "num" and art == "bool":
                continue
            if navn in ("SP", "SPK", "C", "MV", "KV") and _GRENSE.search(tekst):
                continue
            if navn == "MV" and komptype != "foler":
                continue
            return navn, f"«{slot}» og «{beskr}»".strip() if beskr else f"«{slot}»"
    return None


def _art(typ: int) -> str:
    return {0: "num", 1: "num", 2: "num", 3: "bool", 4: "bool", 5: "bool", 13: "enum", 14: "enum", 19: "enum"}.get(typ, "num")


def analyser(spec: dict) -> dict:
    """Group the points into systems, components and circuits, and propose slot names for the modules."""
    v = nb._valg(spec.get("valg"))
    overstyr = (spec.get("valg") or {}).get("slotOverstyr") or {}
    bruk_slot = (spec.get("valg") or {}).get("slotNavn", "modul") == "modul" and (spec.get("valg") or {}).get("oppsett", "modul") != "stasjon"
    systemer: dict[str, dict] = {}
    forslag: list[dict] = []
    enheter: list[dict] = []
    for e in spec.get("enheter", []):
        navn = (e.get("navn") or "Enhet").strip() or "Enhet"
        rader = e.get("rader", [])
        enheter.append({"navn": navn, "instans": e.get("instans"), "punkter": len(rader)})
        alle: dict[tuple, set] = {}
        for f in rader:
            r = nb._rad(f)
            t = tolk_tag(r["sti"])
            art = _art(r["type"])
            nokkel = f"{navn}|{r['sti']}"
            slot0 = t["slot"]
            rolle = None
            if t["komp"].lower() == "diverse":
                # a single signal kept in Diverse: RT90, SM001_A, QD40 ... the part before _ is the component
                a_, _, b_ = slot0.partition("_")
                t["komp"] = a_
                _sett_type(t)
                rolle = b_ or ("A" if art == "bool" else "MV")
            ny = slot0
            valg = overstyr.get(nokkel)
            if valg == "-":
                pass
            elif valg:
                ny = valg
            elif bruk_slot and slot0.upper() not in MODUL_SLOTS:
                s = _slotvalg(slot0, r["beskr"], art, t["type"])
                if s:
                    ny = s[0]
                    forslag.append({"key": nokkel, "komp": t["komp"], "fra": slot0, "til": ny, "grunn": s[1]})
            kk = (navn, t["system"], t["nr"], tuple(t["ledd"]), t["komp"])
            if kk not in alle:
                alle[kk] = {nb._rad(g)["sti"].split(".")[-1].upper() if "." in nb._rad(g)["sti"] else re.split(r"[._]", nb._rad(g)["sti"])[-1].upper()
                            for g in rader if tolk_tag(nb._rad(g)["sti"])["komp"] == t["komp"] and tolk_tag(nb._rad(g)["sti"])["nr"] == t["nr"]
                            and tolk_tag(nb._rad(g)["sti"])["system"] == t["system"]}
            brukt = alle[kk]
            if ny != slot0 and not valg:
                kand, n = ny, 0
                while kand.upper() in brukt:
                    n += 1
                    if ny.upper() != "A" or n > 3:
                        kand = slot0
                        break
                    kand = f"A{n}"
                ny = kand
                if ny != slot0:
                    brukt.add(ny.upper())
                if forslag and forslag[-1]["key"] == nokkel:
                    if ny == slot0:
                        forslag.pop()
                    else:
                        forslag[-1]["til"] = ny
            s_id = t["system"] or "-"
            key = f"{s_id}.{t['nr']}" if t["nr"] else s_id
            sy = systemer.setdefault(key, {"id": key, "system": s_id, "nr": t["nr"], "navn": SYSTEMER.get(s_id, "Annet"),
                                           "komp": {}, "enheter": set()})
            sy["enheter"].add(navn)
            kn = ".".join(t["ledd"] + [t["komp"]]) if t["komp"] else "(uten komponent)"
            ko = sy["komp"].setdefault(kn, {"navn": t["komp"] or kn, "ledd": t["ledd"], "type": t["type"], "tall": t["tall"],
                                            "punkter": []})
            ko["punkter"].append({"key": nokkel, "orig": slot0, "slot": ny, "navn": r["navn"] or r["sti"], "beskr": r["beskr"],
                                  "art": art, "type": r["type"], "pre": t["pre"], "rolle": rolle or ny, "enhet": navn, "sti": r["sti"], "alarm": bool(r["klasse"]),
                                  "trend": bool(r["trend"])})
    for sy in systemer.values():
        sy["enheter"] = sorted(sy["enheter"])
        sy["kurser"] = _kurser(sy)
    return {"systemer": _per_enhet(list(systemer.values())), "enheter": enheter, "forslag": forslag}


def _per_enhet(systemer: list[dict]) -> list[dict]:
    """The same ventilation system number on several controllers is several air handling units. A picture draws one unit,
    so those systems are split, one per controller, and the id says which."""
    ut: list[dict] = []
    for sy in systemer:
        if sy["system"] not in ("360", "320", "330", "310", "370") or len(sy["enheter"]) < 2:
            ut.append(sy)
            continue
        for dev in sy["enheter"]:
            komp = {}
            for kn, ko in sy["komp"].items():
                pk = [p for p in ko["punkter"] if p["enhet"] == dev]
                if pk:
                    komp[kn] = dict(ko, punkter=pk)
            if komp:
                ny = dict(sy, id=f"{sy['id']} {dev}", enheter=[dev], komp=komp, dev=dev)
                ny["kurser"] = _kurser(ny)
                ut.append(ny)
    return ut


def _kurser(sy: dict) -> list[dict]:
    """Circuits in a heating or cooling system: the components that share the last two digits (JP401, SB401, RT401 are one)."""
    kurser: dict[str, dict] = {}
    for kn, ko in sy["komp"].items():
        if sy["system"] not in ("320", "330", "310"):
            continue
        if ko["type"] not in ("pumpe", "ventil", "foler", "bryter", "batteri"):
            continue
        id_ = (ko["tall"] or "")[-2:] or "00"
        if ko["ledd"]:
            id_ = ".".join(ko["ledd"]) + ":" + id_
        k = kurser.setdefault(id_, {"id": id_, "navn": f"Kurs {id_.split(':')[-1]}", "komp": []})
        k["komp"].append(kn)
    return sorted(kurser.values(), key=lambda k: k["id"])


# --------------------------------------------------------------------------- the drawing
class Tegning:
    def __init__(self, w: int, h: int, navn: str):
        self.w, self.h, self.navn, self.f = w, h, navn, []

    def linje(self, x1, y1, x2, y2, c="#404040", w=3.0, stiplet=False):
        self.f.append({"t": "line", "x1": x1, "y1": y1, "x2": x2, "y2": y2, "c": c, "w": w, "st": stiplet})

    def boks(self, x, y, w, h, c="grey", stiplet=True, fyll=""):
        self.f.append({"t": "rect", "x": x, "y": y, "w": w, "h": h, "c": c, "st": stiplet, "fyll": fyll})

    def sirkel(self, x, y, w, h, c="#404040", fyll=""):
        self.f.append({"t": "ell", "x": x, "y": y, "w": w, "h": h, "c": c, "fyll": fyll})

    def poly(self, pts, c="#404040", fyll=""):
        self.f.append({"t": "poly", "pts": pts, "c": c, "fyll": fyll})

    def tekst(self, x, y, w, h, tekst, stor=12, c="#404040", fet=False, hal="left", lenke="", bind=""):
        self.f.append({"t": "txt", "x": x, "y": y, "w": w, "h": h, "tekst": tekst, "s": stor, "c": c, "fet": fet, "hal": hal,
                       "lenke": lenke, "bind": bind})

    def inkl(self, x, y, w, h, fil, vars_, navn="", tekster=None, lokal=False):
        """A module include. Drawn as a labelled box in the preview. `tekster` are the String children some
        includes read (the names printed on the coil); `lokal` writes the module path the way the station's own pages do."""
        self.f.append({"t": "inc", "x": x, "y": y, "w": w, "h": h, "fil": fil, "vars": vars_, "navn": navn or fil.rsplit("/", 1)[-1],
                       "str": tekster or {}, "lokal": lokal})

    def ror(self, x1, y1, x2, y2, c, w=20.0, lag="ventLines"):
        """A duct or pipe, as wide as the module's pages draw it, on a layer the page can switch."""
        self.f.append({"t": "ror", "x1": x1, "y1": y1, "x2": x2, "y2": y2, "c": c, "w": w, "lag": lag})

    def bilde(self, x, y, w, h, svg, lag=""):
        self.f.append({"t": "bilde", "x": x, "y": y, "w": w, "h": h, "svg": svg, "lag": lag})

    def symbol(self, x, y, w, h, svg):
        self.f.append({"t": "sym", "x": x, "y": y, "w": w, "h": h, "svg": svg})

    def verdi(self, x, y, w, h, ord_, stor=12, c="#404040", hal="left", lenke=""):
        self.f.append({"t": "val", "x": x, "y": y, "w": w, "h": h, "ord": ord_, "s": stor, "c": c, "hal": hal, "lenke": lenke})


def _f(x) -> str:
    return f"{float(x):.1f}"


def _esc_var(ord_: str) -> str:
    """slot:/a/b|view:X  ->  slot$3a$2fa$2fb$7cview$3aX, the way a PxInclude variable is written."""
    return ord_.replace("$", "$24").replace(":", "$3a").replace("/", "$2f").replace("|", "$7c")


def tegning_til_px(t: Tegning) -> str:
    ut = ['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML -->",
          f"<!-- NABU: {nb.xml(t.navn)}. Tegnet uten includes, så den virker uten modulen. -->",
          '<px version="1.0" media="hx:HxPxMedia">', "<import>"]
    for m in ("baja", "bajaui", "converters", "gx", "kitPx", "vykonPro", "workbench"):
        ut.append(f'  <module name="{m}"/>')
    ut += ["</import>", "<content>", f'<CanvasPane viewSize="{_f(t.w)},{_f(t.h)}" scale="fitRatio">', ""]
    ut += _elementer(t)
    ut += ["</CanvasPane>", "</content>", "</px>", ""]
    return "\n".join(ut)


def _elementer(t: Tegning) -> list[str]:
    """The XML of everything drawn on a canvas, one block per element."""
    ut: list[str] = []
    for s in t.f:
        k = s["t"]
        if k == "line":
            pen = f"{_f(s['w'])}" + (" dash(8.0,2.0)" if s["st"] else "")
            ut.append(f'  <Line stroke={quoteattr(s["c"])} pen={quoteattr(pen)} geom="{_f(s["x1"])},{_f(s["y1"])} {_f(s["x2"])},{_f(s["y2"])}"/>')
        elif k == "rect":
            pen = "3.0" + (" dash(8.0,2.0)" if s["st"] else "")
            fyll = f' fill={quoteattr(s["fyll"])}' if s["fyll"] else ""
            ut.append(f'  <Rect stroke={quoteattr(s["c"])} pen={quoteattr(pen)}{fyll} geom="{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}"/>')
        elif k == "ell":
            fyll = f' fill={quoteattr(s["fyll"])}' if s["fyll"] else ""
            ut.append(f'  <Ellipse stroke={quoteattr(s["c"])} pen="3.0"{fyll} geom="{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}"/>')
        elif k == "poly":
            pts = " ".join(f"{_f(a)},{_f(b)}" for a, b in s["pts"])
            fyll = f' fill={quoteattr(s["fyll"])}' if s["fyll"] else ""
            ut.append(f'  <Polygon stroke={quoteattr(s["c"])}{fyll} geom="{pts}"/>')
        elif k == "inc":
            v = "|".join(f"{n}=s:{_esc_var(o)}" for n, o in s["vars"].items())
            fil = s["fil"] if s["fil"].startswith(("file:", "module:", "local:")) else f"module://{_modulnavn()}/px/{s['fil']}"
            lay = f'{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}'
            if s.get("str"):
                barn = "".join(f'\n    <String name={quoteattr(n)} value={quoteattr(str(o))}/>' for n, o in s["str"].items())
                ut.append(f'  <PxInclude layout="{lay}" ord={quoteattr(fil)} variables={quoteattr(v)}>{barn}\n  </PxInclude>')
            else:
                ut.append(f'  <PxInclude layout="{lay}" ord={quoteattr(fil)} variables={quoteattr(v)}/>')
        elif k == "ror":
            lag = f'\n    <LayerTag name="LayerTag" layerName={quoteattr(s["lag"])}/>\n  ' if s["lag"] else ""
            ut.append(f'  <Line stroke={quoteattr(s["c"])} pen="{_f(s["w"])} joinRound" geom="{_f(s["x1"])},{_f(s["y1"])} {_f(s["x2"])},{_f(s["y2"])}">{lag}</Line>')
        elif k == "bilde":
            lag = f'\n    <LayerTag name="LayerTag" layerName={quoteattr(s["lag"])}/>\n  ' if s["lag"] else ""
            ut.append(f'  <Picture layout="{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}" image="module://{_modulnavn()}/symbols/{s["svg"]}" scale="fitRatio">{lag}</Picture>')
        elif k == "sym":
            ut.append(f'  <Label layout="{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}" image="module://{_modulnavn()}/symbols/{s["svg"]}"/>')
        elif k == "txt":
            font = ("bold " if s["fet"] else "") + f"{_f(s['s'])}pt Tahoma"
            lay = f'{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}'
            a = f'layout="{lay}" text={quoteattr(s["tekst"])} font="{font}" foreground={quoteattr(s["c"])} halign="{s["hal"]}"'
            if s["lenke"]:
                ut.append(f'  <Label {a}>\n    <ValueBinding ord="slot:" hyperlink={quoteattr(s["lenke"])} summary="" popupEnabled="false"/>\n  </Label>')
            else:
                ut.append(f"  <Label {a}/>")
        elif k == "val":
            font = f"{_f(s['s'])}pt Tahoma"
            lay = f'{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}'
            ut.append(f'  <BoundLabel layout="{lay}" font="{font}" foreground={quoteattr(s["c"])} halign="{s["hal"]}">\n'
                      f'    <BoundLabelBinding ord={quoteattr(s["ord"])} statusEffect="none" popupEnabled="false">\n'
                      f'      <ObjectToString name="text" format="%out.value%"/>\n    </BoundLabelBinding>\n  </BoundLabel>')
        ut.append("")
    return ut


# --------------------------------------------------------------------------- station paths
def bytt_siste(sti: str, nytt: str) -> str:
    """The tag with its last real part swapped, separators kept."""
    deler = re.split(r"([._])", str(sti))
    for i in range(len(deler) - 1, -1, -1):
        if deler[i] not in (".", "_", ""):
            deler[i] = nytt
            break
    return "".join(deler)


def _ord(spec: dict, enhet: str, sti: str, slotnavn: str) -> str:
    """Where this point ends up in the station, built the same way as the bog is."""
    v = nb._valg(spec.get("valg"))
    mapper, punkt = nb._mapper(bytt_siste(sti, slotnavn), v["struktur"])
    p = f"/Drivers/{v['nettverk'] or 'BacnetNetwork'}"
    if (v["samlemappe"] or "").strip():
        p += "/" + nb.slot(v["samlemappe"].strip())
    return "slot:" + p + "/" + nb.slot(enhet) + "/points/" + "/".join(nb.slot(m) for m in mapper + [punkt])


def _enhet_ord(spec: dict, enhet: str) -> str:
    v = nb._valg(spec.get("valg"))
    p = f"/Drivers/{v['nettverk'] or 'BacnetNetwork'}"
    if (v["samlemappe"] or "").strip():
        p += "/" + nb.slot(v["samlemappe"].strip())
    return "slot:" + p + "/" + nb.slot(enhet)


def _ko_modul(spec: dict, ko: dict) -> str | None:
    """The component folder an include may be given. In the station layout a component only gets the module's include when
    it really is a folder of its own that holds slots with the module's names, so the picture looks the same either way."""
    f = _komp_ord(spec, ko)
    if not f or (spec.get("valg") or {}).get("oppsett", "modul") != "stasjon":
        return f
    siste = f.rsplit("/", 1)[-1]
    egne = sum(1 for p in ko["punkter"] if p["orig"].upper() in MODUL_SLOTS)
    return f if siste == nb.slot(ko["navn"]) and egne >= 2 else None


def _komp_ord(spec: dict, ko: dict) -> str | None:
    """The folder of a component in the station, or None when the structure has no folder for it."""
    if (nb._valg(spec.get("valg"))["struktur"]) == "flat" or not ko["punkter"]:
        return None
    p = ko["punkter"][0]
    return _ord(spec, p["enhet"], p["sti"], p["slot"]).rsplit("/", 1)[0]


def _ingen(ko_ord: str | None, nav: str = "NA") -> str:
    """A path that does not exist, to hide a part of an include (an empty variable would bind to the base)."""
    return (ko_ord or "slot:/") + "/" + nav


def _del_av(s: dict, ko: dict, *typer: str, tall: str | None = None) -> dict | None:
    """The sub-component of the same circuit: same system, same last two digits."""
    siste = (tall or ko["tall"])[-2:]
    for k in s["komp"].values():
        if k is not ko and k["type"] in typer and (k["tall"] or "")[-2:] == siste and k["ledd"] == ko["ledd"]:
            return k
    return None


def _punkt(ko: dict, *prefs: str) -> dict | None:
    for pref in prefs:
        for p in ko["punkter"]:
            if (p.get("rolle") or p["slot"]).upper() == pref.upper():
                return p
    return None


def _alarm(ko: dict) -> dict | None:
    return _punkt(ko, "A", "A1", "AL", "FF", "SERVICE_A")


# --------------------------------------------------------------------------- pages
def _anlegg_fra_rader(spec: dict) -> str:
    """The plant name the rows carry (the second column), when nothing else names it."""
    import collections
    c = collections.Counter(str(r[1]).strip() for e in spec.get("enheter") or [] for r in (e.get("rader") or [])[:400]
                            if len(r) > 1 and str(r[1]).strip())
    return c.most_common(1)[0][0] if c else ""


def _mappe_for(spec: dict) -> str:
    navn = (spec.get("valg") or {}).get("bygg") or spec.get("anlegg") or _anlegg_fra_rader(spec) or "Anlegg"
    bygg = re.sub(r"[^\w\-. ]", "_", navn).strip() or "Anlegg"
    return f"px/Bygg/{bygg}"


def _lenke(spec: dict, side: str) -> str:
    return f"file:^{_mappe_for(spec)}/{side}"


def _varme_bilde(spec: dict, s: dict) -> bool:
    inn = (spec.get("valg") or {}).get("bilder") or {}
    return s["system"] in ("320", "330", "310") and bool(inn.get("varme", True)) and (len(s["komp"]) >= 3 or bool(s["kurser"]))


def _samlet(spec: dict, s: dict) -> bool:
    """Heating, cooling and tap water on one main picture, the Energisentral, instead of a page each."""
    return _varme_bilde(spec, s) and bool(s["kurser"]) and (spec.get("valg") or {}).get("energi", "spredt") == "samlet"


ENERGI_SIDE = "320/Energisentral.px"


def _lager_side(spec: dict, s: dict) -> bool:
    """Whether a system gets a picture of its own. A heating system of one or two components is not worth a page."""
    inn = (spec.get("valg") or {}).get("bilder") or {}
    if s["system"] == "-":
        return False
    if s["system"] == "360":
        return bool(inn.get("ventilasjon", True))
    if s["system"] in ("320", "330", "310"):
        return _varme_bilde(spec, s) and not _samlet(spec, s)
    return bool(inn.get("annet", False))


def _side_for(spec: dict, s: dict) -> str | None:
    """The page that shows the system: its own, or the Energisentral."""
    if _lager_side(spec, s):
        return _sidenavn(s)
    return ENERGI_SIDE if _samlet(spec, s) else None


def _flytt(f: dict, dy: float) -> dict:
    g = dict(f)
    for k in ("y", "y1", "y2"):
        if k in g:
            g[k] = g[k] + dy
    if "pts" in g:
        g["pts"] = [(a, b + dy) for a, b in g["pts"]]
    return g


def side_energisentral(spec: dict, an: dict, systemer: list[dict]) -> Tegning:
    """Every heating, cooling and tap water system under one another on one picture, each with its title."""
    deler = [(s_, side_varme(spec, an, s_)) for s_ in systemer]
    w = max([d.w for _, d in deler] + [1600])
    t = Tegning(w, 140 + sum(d.h + 70 for _, d in deler), "Energisentral")
    t.tekst(30, 20, w - 400, 50, "Energisentral", 28, fet=True)
    t.tekst(w - 330, 30, 300, 24, "Hjemside", 12, c="dodgerBlue", hal="right", lenke=_lenke(spec, "Hjemside.px"))
    y = 100.0
    for s_, d in deler:
        t.linje(30, y, w - 30, y, "#d0d0d0", 2)
        t.tekst(30, y + 8, w - 400, 36, f"{s_['id']}  {s_['navn']}", 20, fet=True)
        t.f.extend(_flytt(f, y + 30) for f in d.f[1:] if not (f["t"] == "txt" and f["tekst"] == "Hjemside"))
        y += d.h + 70
    return t


GEN_MAPPE = "Custom/Generert"   # what NABU drew to fill the gaps; yours go next to it in Custom


def _gap_rader(spec: dict, an: dict, s: dict) -> list[tuple[str, dict]]:
    """The points no system picture shows: everything in a system with no picture of its own, and in the others the
    signals with no component type, the loose ones and the unknown components."""
    ut = []
    for k in sorted(s["komp"].values(), key=lambda q: (q["tall"].zfill(5), q["navn"])):
        ukjent = (not k["type"]) or k["navn"].startswith("(") or k["navn"] in ("Diverse", "SYSTEM")
        if not _side_for(spec, s) or ukjent:
            ut.extend((k["navn"] if not k["navn"].startswith("(") else "Uten komponent", p) for p in k["punkter"])
    return ut


def _gap_navn(s: dict) -> str:
    return f"{GEN_MAPPE}/" + (_grunnnavn(s) if s["system"] != "-" else "Annet.px")


def _gap_sider(spec: dict, an: dict) -> dict[str, tuple[str, list]]:
    """{file: (title, rows)} for the pages that fill the gaps. Systems without a tag system go together in Annet."""
    ut: dict[str, tuple[str, list]] = {}
    for s in an["systemer"]:
        rader = _gap_rader(spec, an, s)
        if not rader:
            continue
        navn = _gap_navn(s)
        tittel = s["id"] if s["system"] != "-" else "Annet"
        ut.setdefault(navn, (tittel, []))[1].extend(rader)
    return ut


def side_gap(spec: dict, tittel: str, rader: list, tilbake: str) -> Tegning:
    """One table of the points nothing else shows, grouped by component. The user takes it from here in Custom."""
    t = Tegning(1600, 230 + len(rader) * 30 + len({k for k, _ in rader}) * 20, f"Generert {tittel}")
    t.tekst(30, 20, 1100, 50, f"{tittel} | Punkter uten eget bilde", 28, fet=True)
    t.tekst(30, 68, 1300, 24, "Tegnet av NABU av punktene som ikke vises andre steder. Ta kopi til Custom og tilpass.", 11, c="silver")
    t.tekst(40, 120, 260, 22, "Komponent", 11, c="silver")
    t.tekst(320, 120, 640, 22, "Signal", 11, c="silver")
    t.tekst(980, 120, 220, 22, "Verdi", 11, c="silver")
    t.tekst(1220, 120, 160, 22, "Merket", 11, c="silver")
    t.linje(30, 146, 1400, 146, "#d0d0d0", 2)
    y, forrige = 156, None
    for kn, p in rader:
        if kn != forrige:
            y += 14 if forrige is not None else 0
            t.tekst(40, y, 260, 26, kn, 12, fet=True)
            forrige = kn
        t.tekst(320, y, 640, 26, p["beskr"] or p["navn"], 12)
        t.verdi(980, y, 220, 26, _ord(spec, p["enhet"], p["sti"], p["slot"]), 12)
        t.tekst(1220, y, 160, 26, ("Alarm" if p["alarm"] else "") + (" Logg" if p["trend"] else ""), 11, c="#808080")
        y += 30
    t.tekst(1100, 30, 460, 24, "Tilbake", 12, c="dodgerBlue", hal="right", lenke=_lenke(spec, tilbake))
    return t


def side_hjem(spec: dict, an: dict) -> Tegning:
    if (spec.get("valg") or {}).get("tegning", "standard") == "standard":
        import nabu_std
        return nabu_std.side_hjem(spec, an)
    gap_ = _gap_sider(spec, an) if ((spec.get("valg") or {}).get("bilder") or {}).get("custom", True) else {}
    sy = [s for s in an["systemer"] if s["system"] != "-"] or an["systemer"]
    kol = 3
    rad = (len(sy) + kol - 1) // kol
    t = Tegning(1600, 240 + max(rad, 1) * 200 + 120, "Hjemside")
    t.tekst(40, 30, 1100, 60, (spec.get("anlegg") or (spec.get("valg") or {}).get("bygg") or _anlegg_fra_rader(spec) or "Anlegg"), 30, fet=True)
    t.tekst(40, 95, 1100, 30, "Velg et system", 13, c="silver")
    for i, s in enumerate(sy):
        x, y = 40 + (i % kol) * 520, 160 + (i // kol) * 200
        t.boks(x, y, 480, 160, c="#cfcfcf", stiplet=False)
        t.tekst(x + 20, y + 14, 440, 34, f"{s['id']}  {s['navn']}", 17, fet=True, lenke=(_lenke(spec, _side_for(spec, s)) if _side_for(spec, s) else (_lenke(spec, _gap_navn(s)) if _gap_navn(s) in gap_ else "")))
        t.tekst(x + 20, y + 54, 440, 24, f"{sum(len(k['punkter']) for k in s['komp'].values())} punkter · {len(s['komp'])} komponenter", 11, c="silver")
        alarm = [(k, _alarm(k)) for k in s["komp"].values()]
        for j, (k, a) in enumerate([x_ for x_ in alarm if x_[1]][:3]):
            t.tekst(x + 20, y + 84 + j * 22, 200, 20, f"{k['navn']} alarm", 11)
            t.verdi(x + 230, y + 84 + j * 22, 230, 20, _ord(spec, a["enhet"], a["sti"], a["slot"]), 11)
    ly = 160 + max(rad, 1) * 200
    t.tekst(40, ly, 300, 30, "Oversikt over enhetene", 13, c="dodgerBlue", lenke=_lenke(spec, "Topologi.px"))
    return t


def _grunnnavn(s: dict) -> str:
    return re.sub(r"[^\w.\-]", "_", s["id"]).replace(".", "_") + ".px"


def _sidenavn(s: dict) -> str:
    """Pages sit in a folder per system, 360/360_001.px, the way the plants are laid out."""
    return f"{re.sub(r'[^0-9A-Za-z]', '_', s['system']) or 'Annet'}/{_grunnnavn(s)}"


def _teknisk_navn(s: dict) -> str:
    return _sidenavn(s).replace("/", "/Teknisk_", 1)


def _pre(k: dict) -> str:
    m = re.match(r"[A-Za-zÆØÅ]+", k["navn"] or "")
    return m.group(0).upper() if m else ""


def _under(s: dict, ko: dict, pre: str) -> dict | None:
    """A part that belongs to this component: kept inside its folder, or sharing the last two digits."""
    for k in s["komp"].values():
        if k is not ko and _pre(k) == pre and k["ledd"] and k["ledd"][-1] == ko["navn"]:
            return k
    siste = (ko["tall"] or "")[-2:]
    for k in s["komp"].values():
        if k is not ko and _pre(k) == pre and (k["tall"] or "")[-2:] == siste and k["ledd"] == ko["ledd"] and siste:
            return k
    return None


def side_vent(spec: dict, an: dict, s: dict) -> Tegning:
    """One duct for supply air above, one for extract air below, the components along it in number order.
    The module draws what it has an include for; the rest is drawn here."""
    modul = (spec.get("valg") or {}).get("modul", True)
    alle = sorted(s["komp"].values(), key=lambda k: (k["tall"].zfill(5), k["navn"]))
    brukt: set[str] = set()
    deler: list = []          # (kind, comp, extra)
    for k in alle:
        pre = _pre(k)
        ko = _ko_modul(spec, k)
        if k["navn"] in brukt:
            continue
        if modul and ko and pre in ("LV", "LX", "LK") and k["type"] == "batteri" and not k["ledd"]:
            sb, jp, rt, qt, xs = (_under(s, k, p) for p in ("SB", "JP", "RT", "QT", "XS"))
            if sb:
                for x_ in (sb, jp, rt, qt, xs):
                    if x_:
                        brukt.add(x_["navn"])
                deler.append(("coil", k, (sb, jp, rt, qt, xs)))
                continue
        if modul and ko and pre == "QD":
            deler.append(("filter", k, None)); continue
        if modul and ko and pre == "RY":
            deler.append(("royk", k, None)); continue
        if modul and ko and pre == "VGV":
            deler.append(("vgv", k, None)); continue
        if k["type"] in ("vifte", "batteri", "veksler", "ventil", "pumpe", "kompressor"):
            deler.append(("kort", k, None))
        else:
            deler.append(("liten", k, None))
    store = [d for d in deler if d[0] in ("coil", "vgv", "kort")]
    w = max(1600, 140 + len(store) * 250)
    t = Tegning(w, 900, f"{s['id']} {s['navn']}")
    t.tekst(30, 20, w - 60, 50, f"{s['id']} | {s['navn']}", 28, fet=True)
    t.tekst(30, 68, 700, 24, "Tilluft over, avtrekk under", 11, c="silver")
    ytil, yavt = 330, 600
    t.linje(40, ytil, w - 40, ytil, "#378bce", 6)
    t.linje(40, yavt, w - 40, yavt, "#cea537", 6)
    t.tekst(46, ytil - 34, 260, 24, "Tilluft", 11, c="#378bce")
    t.tekst(46, yavt + 8, 260, 24, "Avtrekk", 11, c="#cea537")
    i = 0
    for kind, k, ex in deler:
        if kind in ("coil", "vgv", "kort"):
            x = 90 + i * 250
            i += 1
            if kind == "coil":
                sb, jp, rt, qt, xs = ex
                v = {"slotPath": _komp_ord(spec, k)}
                for pre, x_ in (("SB", sb), ("JP", jp), ("RT", rt), ("QT", qt), ("XS", xs)):
                    v[f"slotPath4{pre}"] = _komp_ord(spec, x_) if x_ else _ingen(_komp_ord(spec, k))
                    v[f"slotPath5{pre}"] = _ingen(_komp_ord(spec, k))
                if xs:
                    v["slotPath4XS"] = (_komp_ord(spec, xs) or "") if xs else v["slotPath4XS"]
                kjol = bool(re.search(r"kj[øo]l|cool", (k["punkter"][0]["beskr"] if k["punkter"] else "") + k["navn"], re.I))
                t.inkl(x, ytil - 125, 220, 250, _modul() + "/include/coil/" + ("water_cool_3v.px" if kjol else "water_heat_3v.px"), v,
                       "Kjølebatteri" if kjol else "Varmebatteri")
                t.tekst(x, ytil + 128, 220, 22, k["navn"], 11, c="silver", hal="center")
            elif kind == "vgv":
                v = {"slotPath": _komp_ord(spec, k), "slotPathRDA": _ingen(_komp_ord(spec, k))}
                t.inkl(x, ytil - 20, 220, 310, _modul() + "/include/coil/vgv_cross_v2.px", v, "Kryssveksler")
                t.tekst(x, ytil + 296, 220, 22, k["navn"], 11, c="silver", hal="center")
            else:
                _komponent(t, spec, k, x, ytil - 170 if i % 2 else ytil + 40, 200)
        elif kind == "filter":
            x = 90 + i * 250 - 110
            t.inkl(x, ytil - 15, 60, 30, _modul() + "/include/sensor/digital/delta_up_60x30.px", {"slotPath": _komp_ord(spec, k)}, "Filter")
            t.tekst(x - 10, ytil + 20, 80, 18, k["navn"], 9, c="silver", hal="center")
        elif kind == "royk":
            x = 90 + i * 250 - 110
            t.inkl(x, ytil - 70, 60, 60, _modul() + "/include/sensor/digital/smoke_up.px", {"slotPath": _komp_ord(spec, k)}, "Røyk")
            t.tekst(x - 10, ytil - 90, 80, 18, k["navn"], 9, c="silver", hal="center")
    smaa = [d for d in deler if d[0] == "liten"]
    y0 = yavt + 70
    for j, (kind, k, ex) in enumerate(smaa[:18]):
        x, y = 40 + (j % 6) * 250, y0 + (j // 6) * 82
        t.boks(x, y, 230, 68, c="#d0d0d0", stiplet=False)
        t.tekst(x + 10, y + 5, 210, 22, k["navn"], 12, fet=True)
        p = _punkt(k, "MV", "PV", "SP", "S", "A") or (k["punkter"][0] if k["punkter"] else None)
        if p:
            t.verdi(x + 10, y + 32, 210, 24, _ord(spec, p["enhet"], p["sti"], p["slot"]), 13)
    # setpoints with the module's own row
    sp = [(k, _punkt(k, "SP")) for k in alle if _punkt(k, "SP")]
    if modul and sp:
        for j, (k, p) in enumerate(sp[:8]):
            x, y = w - 360, 110 + j * 34
            t.tekst(x, y, 150, 24, f"{k['navn']} settpunkt", 11, c="silver", hal="right")
            t.inkl(x + 160, y, 80, 24, _modul() + "/include/other/value_sp_80.px", {"slotPath": _ord(spec, p["enhet"], p["sti"], p["slot"])}, "SP")
    t.tekst(30, 100, 300, 24, "Tekniske signaler", 12, c="dodgerBlue", lenke=_lenke(spec, _teknisk_navn(s)))
    t.tekst(30, 126, 300, 24, "Hjemside", 12, c="dodgerBlue", lenke=_lenke(spec, "Hjemside.px"))
    return t


def _komponent(t: Tegning, spec: dict, k: dict, x: float, y: float, w: float):
    t.boks(x, y, w, 140, c="#bdbdbd", stiplet=False)
    t.tekst(x + 10, y + 6, w - 20, 22, k["navn"], 13, fet=True)
    ty = k["type"]
    cx, cy = x + 34, y + 76
    if ty == "pumpe" or ty == "vifte" or ty == "kompressor":
        t.sirkel(cx - 22, cy - 22, 44, 44)
        t.poly([(cx - 8, cy - 11), (cx - 8, cy + 11), (cx + 12, cy)], fyll="")
    elif ty == "ventil":
        t.poly([(cx - 20, cy - 14), (cx + 20, cy + 14), (cx + 20, cy - 14), (cx - 20, cy + 14)])
    elif ty == "batteri":
        t.boks(cx - 22, cy - 22, 44, 44, c="#404040", stiplet=False)
        t.linje(cx - 22, cy + 22, cx + 22, cy - 22, "#404040", 2)
    else:
        t.boks(cx - 18, cy - 18, 36, 36, c="#404040", stiplet=False)
    rader = [("Status", ("S", "D", "KMD")), ("Pådrag", ("C",)), ("Måling", ("MV", "PV")), ("Settpunkt", ("SP", "SPK")), ("Alarm", ("A", "A1", "FF", "AL"))]
    n = 0
    for navn, slots in rader:
        p = _punkt(k, *slots)
        if not p or n >= 3:
            continue
        t.tekst(x + 70, y + 34 + n * 30, 52, 22, navn, 10, c="silver")
        t.verdi(x + 124, y + 34 + n * 30, w - 132, 22, _ord(spec, p["enhet"], p["sti"], p["slot"]), 12, c="darkOrange" if navn == "Settpunkt" else "#404040")
        n += 1
    if not n and k["punkter"]:
        p = k["punkter"][0]
        t.tekst(x + 70, y + 34, 120, 22, p["slot"], 10, c="silver")
        t.verdi(x + 70, y + 58, w - 80, 22, _ord(spec, p["enhet"], p["sti"], p["slot"]), 12)


def side_varme(spec: dict, an: dict, s: dict) -> Tegning:
    """The main line along the bottom, supply above return, and each circuit rising from it."""
    valg = spec.get("valg") or {}
    if valg.get("tegning", "standard") == "standard":
        import nabu_std
        return nabu_std.side_varme(spec, an, s)
    kurser = s["kurser"]
    tilordning = valg.get("kursStokk") or {}
    navnkurs = valg.get("kursNavn") or {}
    stokker = valg.get("stokker") or [{"id": "S1", "navn": "Hovedstokk"}]
    ider = [x["id"] for x in stokker]
    bander: dict[str, list] = {i: [] for i in ider}
    for k in kurser:
        st = tilordning.get(f"{s['id']}|{k['id']}") or ider[0]
        bander.setdefault(st if st in bander else ider[0], []).append(k)
    maks = max([len(b) for b in bander.values()] + [1])
    bredde = max(1600, 220 + maks * 230)
    bh = 760
    nb_ = max(1, len([b for b in bander.values() if b]))
    t = Tegning(bredde, 140 + nb_ * bh, f"{s['id']} {s['navn']}")
    t.tekst(30, 20, bredde - 60, 50, f"{s['id']} | {s['navn']}", 28, fet=True)
    t.tekst(bredde - 330, 30, 300, 24, "Tekniske signaler", 12, c="dodgerBlue", hal="right", lenke=_lenke(spec, _teknisk_navn(s)))
    t.tekst(bredde - 330, 56, 300, 24, "Hjemside", 12, c="dodgerBlue", hal="right", lenke=_lenke(spec, "Hjemside.px"))
    rekke = 0
    for st in stokker:
        liste = bander.get(st["id"], [])
        if not liste:
            continue
        y0 = 110 + rekke * bh
        rekke += 1
        ytur, yret = y0 + 640, y0 + 700
        x1 = 80 + len(liste) * 230
        t.linje(50, ytur, x1, ytur, "#ff4040", 6)
        t.linje(50, yret, x1, yret, "#ff8c8c", 6)
        t.tekst(50, yret + 20, 400, 26, st["navn"], 13, fet=True)
        t.tekst(50, ytur - 26, 200, 22, "Tur", 10, c="#ff4040")
        for i, kurs in enumerate(liste):
            cx = 190 + i * 230
            t.boks(cx - 95, y0, 190, 590, c="grey")
            t.tekst(cx - 90, y0 + 6, 180, 26, navnkurs.get(f"{s['id']}|{kurs['id']}") or kurs["navn"], 14, fet=True, hal="center")
            t.linje(cx - 20, y0 + 60, cx - 20, ytur, "#ff4040", 4)
            t.linje(cx + 20, y0 + 60, cx + 20, yret, "#ff8c8c", 4)
            t.linje(cx - 20, y0 + 60, cx + 20, y0 + 60, "#ff4040", 4)
            kompene = [s["komp"][n] for n in kurs["komp"] if n in s["komp"]]
            sirkel_y = y0 + 440
            for ko in sorted(kompene, key=lambda q: q["tall"]):
                if ko["type"] == "pumpe":
                    t.sirkel(cx - 42, sirkel_y - 22, 44, 44, fyll="white")
                    t.poly([(cx - 30, sirkel_y - 11), (cx - 30, sirkel_y + 11), (cx - 10, sirkel_y)])
                    t.tekst(cx - 90, sirkel_y + 26, 80, 20, ko["navn"], 10, hal="right")
                    p = _punkt(ko, "S", "D", "KMD")
                    if p:
                        t.verdi(cx + 30, sirkel_y - 18, 60, 22, _ord(spec, p["enhet"], p["sti"], p["slot"]), 11)
                elif ko["type"] == "ventil":
                    vy = y0 + 270
                    t.poly([(cx - 40, vy - 14), (cx, vy + 14), (cx, vy - 14), (cx - 40, vy + 14)])
                    t.tekst(cx - 90, vy + 18, 80, 20, ko["navn"], 10, hal="right")
                    p = _punkt(ko, "C", "MV")
                    if p:
                        t.verdi(cx + 30, vy - 12, 60, 22, _ord(spec, p["enhet"], p["sti"], p["slot"]), 11)
                elif ko["type"] == "foler":
                    siste = ko["tall"][:1] in ("5", "6")
                    fx = cx + 30 if siste else cx - 92
                    fy = y0 + 150 if not siste else y0 + 190
                    t.tekst(fx, fy, 62, 18, ko["navn"], 10, c="silver", hal="right" if not siste else "left")
                    p = _punkt(ko, "MV", "PV") or (ko["punkter"][0] if ko["punkter"] else None)
                    if p:
                        t.verdi(fx, fy + 18, 62, 22, _ord(spec, p["enhet"], p["sti"], p["slot"]), 12, hal="right" if not siste else "left")
            # one alarm line at the foot of the circuit
            for ko in kompene:
                a = _alarm(ko)
                if a and ko["type"] in ("pumpe", "ventil"):
                    t.tekst(cx - 90, y0 + 520, 70, 20, f"{ko['navn']} A", 10, c="silver")
                    t.verdi(cx - 18, y0 + 520, 100, 20, _ord(spec, a["enhet"], a["sti"], a["slot"]), 11)
                    break
    return t


def side_topologi(spec: dict, an: dict) -> Tegning:
    n = len(an["enheter"])
    kol = min(6, max(n, 1))
    rader = (n + kol - 1) // kol
    t = Tegning(max(1600, 100 + kol * 250), 260 + rader * 190, "Topologi")
    t.tekst(30, 20, 900, 50, "Topologi", 28, fet=True)
    t.tekst(30, 68, 900, 24, "Enhetene på nettverket", 11, c="silver")
    v = nb._valg(spec.get("valg"))
    t.tekst(40, 120, 500, 26, v["nettverk"] or "BacnetNetwork", 13, fet=True)
    t.linje(40, 160, t.w - 40, 160, "#404040", 5)
    for i, e in enumerate(an["enheter"]):
        x, y = 50 + (i % kol) * 250, 210 + (i // kol) * 190
        t.linje(x + 100, 160, x + 100, y, "#404040", 3)
        t.boks(x, y, 210, 130, c="#bdbdbd", stiplet=False)
        t.tekst(x + 10, y + 8, 190, 24, e["navn"], 13, fet=True)
        t.tekst(x + 10, y + 36, 190, 20, f"{e['punkter']} punkter" + (f" · ID {e['instans']}" if e.get("instans") else ""), 10, c="silver")
        t.tekst(x + 10, y + 70, 60, 20, "Status", 10, c="silver")
        t.verdi(x + 70, y + 70, 130, 22, _enhet_ord(spec, e["navn"]) + "/status", 11)
    t.tekst(t.w - 330, 30, 300, 24, "Hjemside", 12, c="dodgerBlue", hal="right", lenke=_lenke(spec, "Hjemside.px"))
    return t


def side_teknisk(spec: dict, an: dict, s: dict) -> Tegning:
    """Alarms, run times and service signals of one system, in a table."""
    rader = []
    for k in sorted(s["komp"].values(), key=lambda q: (q["tall"].zfill(5), q["navn"])):
        for p in k["punkter"]:
            if p["slot"].upper() in ("A", "A1", "A2", "A3", "AL", "AL1", "AL2", "FF", "SERVICE_A", "MDT", "COM", "RST", "KV_AL") or p["alarm"]:
                rader.append((k["navn"], p))
    t = Tegning(1600, 200 + max(len(rader), 1) * 34, f"Teknisk {s['id']}")
    t.tekst(30, 20, 1000, 50, f"{s['id']} | Tekniske signaler", 28, fet=True)
    t.tekst(30, 68, 1000, 24, "Alarmer, driftstid og service", 11, c="silver")
    t.tekst(40, 120, 200, 22, "Komponent", 11, c="silver")
    t.tekst(260, 120, 500, 22, "Signal", 11, c="silver")
    t.tekst(800, 120, 200, 22, "Verdi", 11, c="silver")
    t.linje(30, 146, 1000, 146, "#d0d0d0", 2)
    for i, (kn, p) in enumerate(rader):
        y = 156 + i * 34
        t.tekst(40, y, 200, 26, kn, 12, fet=True)
        t.tekst(260, y, 520, 26, p["beskr"] or p["navn"], 12)
        t.verdi(800, y, 200, 26, _ord(spec, p["enhet"], p["sti"], p["slot"]), 12)
    if not rader:
        t.tekst(40, 160, 800, 26, "Ingen tekniske signaler funnet i dette systemet", 12, c="silver")
    t.tekst(1200, 30, 330, 24, "Tilbake til systembildet", 12, c="dodgerBlue", hal="right", lenke=_lenke(spec, _sidenavn(s)))
    return t


# --------------------------------------------------------------------------- technical signals, in the user's own format
TEKN_MAPPE = "Tekniske_Signaler"
INC_MAPPE = "Include"      # the building blocks other pages ask for; the pages themselves are the views
CUSTOM_MAPPE = "Custom"    # yours: NABU never writes into it, and a new run can replace everything else
_MAL_MAPPE = Path(__file__).parent / "nabu_maler"
_TEKN_VAR = ("slotPath", "slotPathLF1", "slotPathLD3", "slotPathLD3N", "slotPathLC3", "slotPathLD2",
             "slotPathNum", "slotPathEn", "slotPathOn", "slotPathAl")


def _modul() -> str:
    """The folder of the module's older includes under px/ (nabu_maler/modul_prefiks.txt, else found in the module)."""
    return nabu_kilder.px_prefiks()


def _mal(navn: str) -> str | None:
    f = _MAL_MAPPE / navn
    return f.read_text(encoding="utf-8") if f.is_file() else None


def _tekn_art(k: dict, p: dict) -> tuple[str, str] | None:
    """(Art, which value variable) for a point that belongs on the technical signals page, else None."""
    rolle = (p.get("rolle") or p["slot"]).upper()
    if rolle in ALARM_SLOTS or p["alarm"]:
        return ("Alarm", "En" if p["type"] in (13, 14, 19) else "Al")
    if rolle in ("S", "D") and p["art"] == "bool" and k["type"] in ("vifte", "pumpe"):
        return ("Status", "On")
    if rolle == "MDT":
        return ("Verdi", "Num")
    return None


def _tekn_modus(spec: dict, p: dict) -> str:
    """Which name variant of the row include fits where the point ends up in the station."""
    v = nb._valg(spec.get("valg"))
    mapper, punkt = nb._mapper(bytt_siste(p["sti"], p["slot"]), v["struktur"])
    if mapper and mapper[-1].lower() == "diverse":
        if len(mapper) >= 3:
            return "LD3N" if "$" in nb.slot(punkt) else "LD3"
        return "LD2"
    return "LC3" if len(mapper) >= 3 else "LF1"


def _tekn_navn(spec: dict, p: dict, modus: str) -> str:
    """The name the row shows, so the preview matches what Niagara builds from the folders."""
    v = nb._valg(spec.get("valg"))
    mapper, punkt = nb._mapper(bytt_siste(p["sti"], p["slot"]), v["struktur"])
    if modus in ("LD3", "LD3N"):
        return f"{mapper[-3]}.{mapper[-2]}-{punkt}" if len(mapper) >= 3 else punkt
    if modus == "LC3":
        return f"{mapper[0]}.{mapper[1]}-{mapper[-1]}_{punkt}"
    if modus == "LD2":
        return f"{mapper[-2]}-{punkt}" if len(mapper) >= 2 else punkt
    return f"{mapper[-1] if mapper else ''}-{punkt}"


def _vist(an: dict, spec: dict, p: dict) -> bool:
    brukt = an.get("_brukt")
    if not brukt:
        return False
    o = _ord(spec, p["enhet"], p["sti"], p["slot"])
    return o in brukt[0] or any(o.startswith(m) for m in brukt[1])


def _brukt_i(bilder: dict) -> tuple[set, set]:
    """What the system pictures bind to: single points, and the component folders their includes read from."""
    enkelt: set = set()
    mapper: set = set()
    def gaa(v):
        if isinstance(v, str):
            if v.startswith("slot:"):
                enkelt.add(v)
                mapper.add(v.rstrip("/") + "/")
        elif isinstance(v, dict):
            for x in v.values():
                gaa(x)
        elif isinstance(v, (list, tuple)):
            for x in v:
                gaa(x)
    for t in bilder.values():
        for f in getattr(t, "f", []):
            gaa(f)
    return enkelt, mapper


def _tekn_rader(spec: dict, an: dict) -> list[dict]:
    """Rows per system, in the order a person would look for them: component, then alarm, status, value."""
    seksjoner = []
    orden = {"Alarm": 0, "Status": 1, "Verdi": 2}
    for s in sorted(an["systemer"], key=lambda q: (q["system"], q["nr"])):
        if s["system"] == "-":
            continue
        rader = []
        for k in s["komp"].values():
            for p in k["punkter"]:
                if _vist(an, spec, p):      # a signal a system picture already shows does not belong here
                    continue
                a = _tekn_art(k, p)
                if a:
                    m = _tekn_modus(spec, p)
                    rader.append({"komp": k["navn"], "p": p, "art": a[0], "var": a[1], "modus": m,
                                  "navn": _tekn_navn(spec, p, m), "ord": "station:|" + _ord(spec, p["enhet"], p["sti"], p["slot"])})
        rader.sort(key=lambda r: (r["komp"], orden[r["art"]], r["p"]["slot"]))
        if rader:
            seksjoner.append({"tittel": f"{s['id']} {s['navn']}", "rader": rader})
    return seksjoner


def _tekn_rad_variabler(r: dict) -> str:
    pkt = r["ord"]
    ingen = pkt + "/NA"
    mod = {"LF1": "slotPathLF1", "LD3": "slotPathLD3", "LD3N": "slotPathLD3N", "LC3": "slotPathLC3", "LD2": "slotPathLD2"}[r["modus"]]
    verdi = {"Num": "slotPathNum", "En": "slotPathEn", "On": "slotPathOn", "Al": "slotPathAl"}[r["var"]]
    deler = []
    for n in _TEKN_VAR:
        o = pkt if n == "slotPath" or n == mod or n == verdi else ingen
        deler.append(f"{n}=s:{_esc_var(o)}")
    return "|".join(deler)


def side_teknisk_hosp(spec: dict, an: dict) -> Tegning | None:
    """TekniskeSignaler.px as the user's own page is built: one section per system, every row an include of
    tekniskSignalRad.px that picks its name and its value box from the point. The two templates are the user's own,
    kept next to the program (nabu_maler); without them this returns None and the plain table is used."""
    hode, rad = _mal("tekniskSignalHode.px"), _mal("tekniskSignalRad.px")
    if not hode or not rad:
        return None
    seksjoner = _tekn_rader(spec, an)
    mappe = f"{_mappe_for(spec)}/{TEKN_MAPPE}"
    ut = ['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML. Laget av NABU. -->",
          '<px version="1.0" media="hx:HxPxMedia">', "<import>"]
    ut += [f'  <module name="{m}"/>' for m in ("baja", "bajaui", "converters", "gx", "kitPx", "vykonPro")]
    ut += ["</import>", "<content>", '<ScrollPane viewportBackground="whiteSmoke" borderPolicy="asNeeded">', "",
           '  <BorderPane name="content" margin="5.0" padding="0.0">', "",
           '    <FlowPane name="content" align="fill" background="whiteSmoke">', "",
           '      <ResponsivePane maxWidth="100.0%">', "",
           '        <BorderPane name="content" margin="5.0" padding="5.0" border="0.0 solid null" fill="whiteSmoke">', "",
           '          <BoundLabel name="content" text="Tekniske signaler" font="bold 30.0pt Tahoma" foreground="#404040" halign="left" wordWrapEnabled="true" padding="5.0"/>',
           "", "        </BorderPane>", "", "      </ResponsivePane>", ""]
    for sek in seksjoner:
        ut += ['      <ResponsivePane minWidth="pref">', "",
               '        <BorderPane name="content" margin="5.0" border="1.0 solid #949494" fill="#f9f9f9">', "",
               '          <GridPane name="content" columnCount="1" rowGap="0.0">', "",
               '            <GridPane columnGap="514.0">', "",
               f'              <BoundLabel text={quoteattr(sek["tittel"])} font="bold 14.0pt Tahoma" foreground="#404040" halign="left" valign="bottom" textToIconAlign="bottom" textIconGap="0.0" border="0.0 solid null" padding="10.0 10.0 5.0 5.0"/>',
               "", "              <PopupBinding/>", "", "            </GridPane>", "",
               f'            <PxInclude ord="file:^{_mappe_for(spec)}/{INC_MAPPE}/tekniskSignalHode.px"/>', ""]
        for r in sek["rader"]:
            ut += [f'            <PxInclude ord="file:^{mappe}/tekniskSignalRad.px" variables={quoteattr(_tekn_rad_variabler(r))}/>', ""]
        ut += ["          </GridPane>", "", "        </BorderPane>", "", "      </ResponsivePane>", ""]
    ut += ["    </FlowPane>", "", "  </BorderPane>", "", "</ScrollPane>", "</content>", "</px>", ""]
    # the preview: the same sections, drawn as a table
    h = 120 + sum(70 + len(x["rader"]) * 28 for x in seksjoner) or 200
    t = Tegning(760, h, "Tekniske signaler")
    t.tekst(20, 14, 600, 44, "Tekniske signaler", 26, fet=True)
    y = 70
    for sek in seksjoner:
        t.boks(10, y, 740, 62 + len(sek["rader"]) * 28, c="#949494", stiplet=False)
        t.tekst(24, y + 8, 600, 28, sek["tittel"], 14, fet=True)
        t.tekst(24, y + 38, 280, 20, "Komponent", 11, c="silver", fet=True)
        t.tekst(310, y + 38, 280, 20, "Beskrivelse", 11, c="silver", fet=True)
        t.tekst(640, y + 38, 90, 20, "Verdi", 11, c="silver", fet=True)
        for i, r in enumerate(sek["rader"]):
            yy = y + 62 + i * 28
            t.tekst(24, yy, 280, 22, r["navn"], 12, fet=True)
            t.tekst(310, yy, 300, 22, (r["p"]["beskr"] or r["p"]["navn"])[:32], 12)
            t.boks(612, yy + 2, 18, 18, c="#949494", stiplet=False)
            t.tekst(640, yy, 90, 22, {"Alarm": "Normal", "Status": "Av", "Verdi": "0"}[r["art"]], 12)
        y += 74 + len(sek["rader"]) * 28
    if not seksjoner:
        t.tekst(24, 80, 600, 24, "Ingen alarmer eller driftssignaler funnet", 12, c="silver")
    t.xml = "\n".join(ut)
    t.ekstra = {f"{INC_MAPPE}/tekniskSignalHode.px": hode, f"{INC_MAPPE}/tekniskSignalRad.px": rad}
    return t


# --------------------------------------------------------------------------- room list and damper list
ROM_MAPPE = "Romliste"
_ROM_KJENT = {"RT", "RT_SP", "RT_WSP", "RT_SP_ADJ", "RY", "RY_SP", "SB_GN"}


def _siste(p: dict) -> str:
    return re.split(r"[.]", p["sti"])[-1].upper()


def _rom_system(s: dict) -> bool:
    """A system whose number groups are rooms: the room temperature and its setpoint or output sit right in the folder."""
    if not s["nr"]:
        return False
    navn = {_siste(p) for k in s["komp"].values() for p in k["punkter"]}
    return "RT" in navn and len(navn & _ROM_KJENT) >= 3


def _rom_id(an: dict) -> set:
    return {s["id"] for s in an["systemer"] if _rom_system(s)}


def _rom_rader(spec: dict, an: dict) -> list[dict]:
    rom = []
    for s in an["systemer"]:
        if not _rom_system(s):
            continue
        for k in s["komp"].values():
            for p in k["punkter"]:
                if _siste(p) == "RT":
                    o = _ord(spec, p["enhet"], p["sti"], p["orig"]).rsplit("/", 1)[0]
                    rom.append({"nr": s["nr"], "navn": s["navn"], "sys": s["system"], "ord": "station:|" + o,
                                "p": p, "plan": (re.sub(r"\D", "", s["nr"]) or "0")[0]})
    return sorted(rom, key=lambda r: (r["plan"], r["nr"]))


def side_romliste(spec: dict, an: dict) -> Tegning | None:
    """Oversikt romstyring as the user built it: a page of plans, a header include and one row include per room that
    gets the room folder as its one variable. Needs the three templates kept in nabu_maler."""
    side, hode, rad = _mal("Romoversikt.px"), _mal("inc_romliste_overskrift_v7.px"), _mal("inc_romliste_rad_v7.px")
    rom = _rom_rader(spec, an)
    if not (side and hode and rad and rom):
        return None
    mappe = f"{_mappe_for(spec)}/{ROM_MAPPE}"
    f1 = side.index("      <!-- ===================== Plan ")
    f2 = side.rindex("    </FlowPane>")
    start = re.sub(r"<!--(?:(?!-->).)*-->", lambda m: m.group(0) if "Niagara Presentation" in m.group(0) else "", side[:f1], flags=re.S)
    start = start.replace("<content>", "<content>\n<!-- NABU: Oversikt romstyring. Én PxInclude per rom: inc_romliste_rad_v7.px med Rommappe = rommappa. -->", 1)
    slutt = side[f2:]
    planer: dict[str, list] = {}
    for r in rom:
        planer.setdefault(r["plan"], []).append(r)
    mid = []
    for pl, lst in planer.items():
        mid += [f"      <!-- ===================== Plan {pl} ({len(lst)} rom) ===================== -->",
                '      <ResponsivePane minWidth="pref" forceNewRow="true">',
                '        <BorderPane name="content" margin="8.0 5.0 12.0 5.0" padding="8.0 12.0 10.0 12.0" border="1.0 solid #dcdcdc" fill="white">',
                '          <GridPane name="content" columnCount="1" halign="left" valign="top" rowGap="0.0">', "",
                f'            <BoundLabel text="Plan {pl}" font="bold 14.0pt Tahoma" foreground="#404040" halign="left" padding="5.0 5.0 3.0 1.0"/>', "",
                f'            <PxInclude ord="file:^{_mappe_for(spec)}/{INC_MAPPE}/inc_romliste_overskrift_v7.px"/>', ""]
        for r in lst:
            v = "Rommappe=s:" + _esc_var(r["ord"])
            mid += [f"            <!-- {r['nr']} -->",
                    f'            <PxInclude ord="file:^{_mappe_for(spec)}/{INC_MAPPE}/inc_romliste_rad_v7.px" variables={quoteattr(v)}/>', ""]
        mid += ["          </GridPane>", "        </BorderPane>", "      </ResponsivePane>", ""]
    t = Tegning(1160, 100 + sum(60 + len(l) * 28 for l in planer.values()), "Oversikt romstyring")
    t.tekst(20, 14, 700, 44, "Oversikt romstyring", 26, fet=True)
    y = 70
    for pl, lst in planer.items():
        t.boks(10, y, 1140, 52 + len(lst) * 28, c="#dcdcdc", stiplet=False)
        t.tekst(24, y + 6, 300, 26, f"Plan {pl}", 14, fet=True)
        for i, c in enumerate(("Rom", "Temperatur", "Aktiv SP", "Settpunkt", "Varme", "CO2", "Spjeld")):
            t.tekst(24 + i * 150, y + 30, 140, 18, c, 11, c="silver", fet=True)
        for i, r in enumerate(lst):
            t.tekst(24, y + 52 + i * 28, 120, 22, r["nr"], 12, fet=True)
            t.verdi(174, y + 52 + i * 28, 120, 22, r["ord"][len("station:|"):] + "/RT", 12)
        y += 66 + len(lst) * 28
    t.xml = "\n".join([start.rstrip("\n"), "", *mid, slutt.lstrip("\n")]).replace("\r\n", "\n")
    t.ekstra = {f"{INC_MAPPE}/inc_romliste_overskrift_v7.px": hode, f"{INC_MAPPE}/inc_romliste_rad_v7.px": rad}
    return t


_SPJ_KOL = (("Luftmengde", ("FLOW", "LUFT", "MV_FLOW")), ("Posisjon", ("POS", "PV_POS")), ("Settpunkt", ("SP", "SP_POS", "SETP")),
            ("Min m³/h", ("MIN", "FLOWMIN", "FLOW_MIN")), ("Maks m³/h", ("MAX", "FLOWMAX", "FLOW_MAX")), ("Nominell", ("NOM", "NOMINAL", "FLOW_NOM")))


def _spjeld(an: dict) -> list[dict]:
    """Dampers: components SK or SQ with a number, wherever they sit (in the air system or in a room folder)."""
    ut = []
    for s in an["systemer"]:
        for k in s["komp"].values():
            if _pre(k) not in ("SK", "SQ") or not k["tall"]:
                continue
            kol = {}
            for p in k["punkter"]:
                sl = p["orig"].upper()
                for navn, alt in _SPJ_KOL:
                    if sl in alt and navn not in kol:
                        kol[navn] = p
            if not kol:
                continue
            ut.append({"navn": k["navn"], "sys": s["id"], "nr": s["nr"], "kol": kol,
                       "luft": {"4": "Tilluft", "5": "Avtrekk"}.get(k["tall"][0], "Annet"),
                       "type": "Trykkuavhengig (SQ)" if _pre(k) == "SQ" else "Spjeld (SK)"})
    return sorted(ut, key=lambda d: (d["luft"], d["sys"], d["navn"]))


def side_spjeldliste(spec: dict, an: dict) -> Tegning | None:
    """One row per damper with air flow, position, setpoint, minimum, maximum and nominal flow, grouped as supply and extract."""
    sp = _spjeld(an)
    if not sp:
        return None
    grupper: dict[str, list] = {}
    for d in sp:
        grupper.setdefault(d["luft"], []).append(d)
    x0 = (30, 330, 420, 510, 600, 690, 780)
    t = Tegning(900, 120 + sum(60 + len(l) * 24 for l in grupper.values()), "Spjeldliste")
    t.tekst(30, 10, 700, 40, "Spjeldliste", 24, fet=True)
    y = 60
    for g, lst in grupper.items():
        t.boks(30, y, 840, 22, c="#e0e0e0", stiplet=False, fyll="#e0e0e0")
        t.tekst(35, y + 1, 280, 20, {"Tilluft": "Tilluftsspjeld CAV/VAV", "Avtrekk": "Avtrekksspjeld CAV/VAV"}.get(g, "Andre spjeld"), 12)
        for i, (c, _) in enumerate(_SPJ_KOL):
            t.tekst(x0[i + 1], y + 1, 85, 20, c, 12, hal="right")
        for j, d in enumerate(lst):
            yy = y + 28 + j * 24
            t.tekst(35, yy, 290, 20, f"{d['sys']} {d['navn']}", 12, hal="left")
            for i, (c, _) in enumerate(_SPJ_KOL):
                pk = d["kol"].get(c)
                if pk:
                    t.verdi(x0[i + 1], yy, 85, 20, _ord(spec, pk["enhet"], pk["sti"], pk["slot"]), 12, hal="right")
        y += 40 + len(lst) * 24
    return t


# --------------------------------------------------------------------------- floor plans with the rooms placed on them
PLAN_MAPPE = "Planbilder"


def side_planbilde(spec: dict, an: dict, pl: dict, nr: int) -> Tegning | None:
    """A floor plan picture with a small label per placed room: the room number and the measured temperature.
    The user placed the markers (the page suggests, the user moves); here they only become coordinates."""
    import base64
    m = re.match(r"data:image/(png|jpeg|jpg|svg\+xml);base64,(.*)", pl.get("bilde") or "", re.S)
    if not m:
        return None
    try:
        bytes_ = base64.b64decode(m.group(2), validate=False)
    except Exception:
        return None
    if len(bytes_) > 12_000_000:
        return None
    ext = {"png": "png", "jpeg": "jpg", "jpg": "jpg", "svg+xml": "svg"}[m.group(1)]
    rom = {r["nr"]: r for r in _rom_rader(spec, an)}
    w0, h0 = max(float(pl.get("w") or 1000), 1), max(float(pl.get("h") or 700), 1)
    B = 1400.0
    H = B * h0 / w0
    fil = re.sub(r"[^\w\-]", "_", str(pl.get("navn") or f"Plan_{nr}")) or f"Plan_{nr}"
    stasjon = f"images/{_mappe_for(spec).split('/', 1)[1]}/{fil}.{ext}"
    ut = ['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML. Laget av NABU. -->",
          '<px version="1.0" media="hx:HxPxMedia">', "<import>"]
    ut += [f'  <module name="{x}"/>' for x in ("baja", "bajaui", "converters", "gx", "kitPx", "vykonPro")]
    ut += ["</import>", "<content>", f'<CanvasPane viewSize="{_f(B)},{_f(H)}" scale="fitRatio">', "",
           f'  <Picture layout="0.0,0.0,{_f(B)},{_f(H)}" image="file:^{stasjon}" scale="fitRatio"/>', ""]
    t = Tegning(int(B), int(H), f"Planbilde {fil}")
    plassert = 0
    for mk in pl.get("markorer") or []:
        r = rom.get(str(mk.get("rom")))
        if not r:
            continue
        cx, cy = float(mk["x"]) * B, float(mk["y"]) * H
        ordr = r["ord"][len("station:|"):] + "/RT"
        ut += [f'  <Label layout="{_f(cx - 30)},{_f(cy - 18)},60.0,14.0" text={quoteattr(r["nr"])} font="bold 8.0pt Tahoma" foreground="#404040" background="white" halign="center"/>',
               f'  <BoundLabel layout="{_f(cx - 30)},{_f(cy - 4)},60.0,18.0" font="10.0pt Tahoma" foreground="#404040" background="white" halign="center">',
               f'    <BoundLabelBinding ord={quoteattr(ordr)} degradeBehavior="hide" statusEffect="none">',
               '      <ObjectToString name="text" format="%out.value%"/>', "    </BoundLabelBinding>",
               f'    <PopupBinding ord={quoteattr(ordr)}/>', "  </BoundLabel>", ""]
        t.boks(cx - 30, cy - 18, 60, 36, c="#404040", stiplet=False)
        t.tekst(cx - 30, cy - 18, 60, 14, r["nr"], 8, fet=True, hal="center")
        t.verdi(cx - 30, cy - 4, 60, 18, ordr, 10, hal="center")
        plassert += 1
    ut += ["</CanvasPane>", "</content>", "</px>", ""]
    if not plassert:
        return None
    t.xml = "\n".join(ut)
    t.filer = {stasjon: bytes_}
    return t


def bygg_bilder(spec: dict, an: dict | None = None) -> dict:
    """{filnavn: Tegning} for what the user asked for."""
    valg = spec.get("valg") or {}
    inn = valg.get("bilder") or {}
    an = an or analyser(spec)
    ut: dict[str, Tegning] = {}
    if inn.get("hjem", True):
        ut["Hjemside.px"] = side_hjem(spec, an)
    if inn.get("topologi", False):
        ut["Topologi.px"] = side_topologi(spec, an)
    samlet_ = [s for s in an["systemer"] if _samlet(spec, s) and s["kurser"]]
    if samlet_:
        ut[ENERGI_SIDE] = side_energisentral(spec, an, samlet_)
    import nabu_modul
    for s in an["systemer"]:
        if not _lager_side(spec, s):
            continue
        t_ = None
        if valg.get("maler", True) and s["system"] in nabu_modul.MODUL_MALER:
            # a page from the module or the library, fitted to this system, when one fits well
            t_ = nabu_modul.beste(spec, an, s)
        if t_ is not None:
            pass
        elif s["system"] in ("320", "330", "310") and s["kurser"]:
            t_ = side_varme(spec, an, s)
        elif s["system"] == "360" and (valg.get("tegning", "standard") == "standard") and __import__("nabu_std").har_vifte(s):
            import nabu_std
            t_ = nabu_std.side_vent(spec, an, s)
        else:
            t_ = side_vent(spec, an, s)
        t_.base = nabu_modul.system_base(spec, s)
        t_.sys_id = s["id"]
        ut[_sidenavn(s)] = t_
    if inn.get("rom", True):
        r_ = side_romliste(spec, an)
        if r_ is not None:
            ut[f"{ROM_MAPPE}/Romoversikt.px"] = r_
    if inn.get("spjeld", True):
        sp_ = side_spjeldliste(spec, an)
        if sp_ is not None:
            ut["Spjeldliste.px"] = sp_
    for i_, pl_ in enumerate(valg.get("planer") or [], 1):
        pt = side_planbilde(spec, an, pl_, i_)
        if pt is not None:
            ut[f"{PLAN_MAPPE}/{re.sub(r'[^\w\-]', '_', str(pl_.get('navn') or f'Plan_{i_}')) or f'Plan_{i_}'}.px"] = pt
    if inn.get("custom", True):
        for n_, (tittel_, rader_) in _gap_sider(spec, an).items():
            ut[n_] = side_gap(spec, tittel_, rader_, "Hjemside.px")
    an["_brukt"] = _brukt_i({n: t for n, t in ut.items() if re.match(r"\d{3}/", n) or n == ENERGI_SIDE})
    if inn.get("teknisk", False):
        samlet = side_teknisk_hosp(spec, an)
        if samlet is not None:
            ut[f"{TEKN_MAPPE}/TekniskeSignaler.px"] = samlet
        else:
            for s in an["systemer"]:
                if s["system"] != "-" and (s["system"] in ("360", "320", "330", "310") or inn.get("annet")):
                    ut[_teknisk_navn(s)] = side_teknisk(spec, an, s)
    return ut


def rader_med_slotnavn(spec: dict, an: dict | None = None) -> list[dict]:
    """The device list with the last tag part swapped for the module slot name, where the user said yes."""
    an = an or analyser(spec)
    nytt = {}
    for s in an["systemer"]:
        for k in s["komp"].values():
            for p in k["punkter"]:
                if p["slot"] != p["orig"]:
                    nytt[p["key"]] = p["slot"]
    ut = []
    for e in spec.get("enheter", []):
        navn = (e.get("navn") or "Enhet").strip() or "Enhet"
        rader = []
        for f in e.get("rader", []):
            f = list(f) + [""] * (34 - len(f))
            sl = nytt.get(f"{navn}|{f[3]}")
            if sl:
                f[3] = bytt_siste(f[3], sl)
            rader.append(f)
        ut.append(dict(e, rader=rader))
    return ut


# --------------------------------------------------------------------------- what to suggest, and the whole build
def _oppsett(an: dict) -> str:
    """Plants that already name their slots after the module (S, A, MAN, KMD ...) get the module's layout; the rest are
    laid out the way the tag says, which is how the stations built from them look."""
    alle = [p for s in an["systemer"] for k in s["komp"].values() for p in k["punkter"]]
    if not alle:
        return "modul"
    modul = sum(1 for p in alle if p["orig"].upper() in MODUL_SLOTS)
    return "modul" if modul / len(alle) >= 0.5 else "stasjon"


def anbefaling(an: dict, spec: dict) -> dict:
    """What the plant looks like, and the choices that fit it. The page starts from this, so most of it is already answered."""
    sys_ = [s for s in an["systemer"] if s["system"] != "-"]
    def navn(sn):
        return [s["id"] for s in sys_ if s["system"] in sn]
    dybde = []
    for e in spec.get("enheter", []):
        for f in e.get("rader", [])[:400]:
            dybde.append(len([d for d in str(f[3] if len(f) > 3 else "").split(".") if d]))
    dybde.sort()
    median = dybde[len(dybde) // 2] if dybde else 1
    kurser = sum(len(s["kurser"]) for s in sys_)
    alarm = sum(1 for s in an["systemer"] for k in s["komp"].values() for p in k["punkter"] if p["alarm"])
    trend = sum(1 for s in an["systemer"] for k in s["komp"].values() for p in k["punkter"] if p["trend"])
    return {
        "vent": navn(("360",)), "varme": navn(("320",)), "kjol": navn(("330",)), "tappevann": navn(("310",)),
        "annet": [s["id"] for s in sys_ if s["system"] not in ("360", "320", "330", "310")],
        "kurser": kurser, "enheter": len(an["enheter"]),
        "struktur": "ledd" if median >= 3 else ("enkel" if median == 2 else "flat"),
        "punkter": sum(e["punkter"] for e in an["enheter"]),
        "alarm": alarm, "trend": trend,
        "beckhoff": any(re.match(r"^[A-Za-z]{1,4}[._]\d{3}[._]", str(f[3] if len(f) > 3 else "")) for e in spec.get("enheter", []) for f in e.get("rader", [])[:400]),
        "forslag": len(an["forslag"]),
        "oppsett": _oppsett(an),
        "energi": "samlet" if 1 <= sum(1 for s in sys_ if s["system"] in ("320", "330", "310") and s["kurser"]) <= 6 else "spredt",   # beyond six it is a very long page
        "rom": len(_rom_rader(spec, an)), "spjeld": len(_spjeld(an)),
        "romliste": [{"nr": r["nr"], "plan": r["plan"]} for r in _rom_rader(spec, an)],
    }


def _scene(t: Tegning) -> dict:
    return {"w": t.w, "h": t.h, "navn": t.navn, "f": t.f}


def _med_fasit(spec: dict) -> tuple[dict, dict]:
    """With a station export as the answer sheet, the points go where the station has them and the module's own
    renaming is left alone: the plant is the standard here."""
    if (spec.get("valg") or {}).get("fasit") and nf.aktiv():
        enheter, rap = nf.bruk(spec.get("enheter", []))
        return dict(spec, enheter=enheter, valg=dict(spec.get("valg") or {}, standard=False, slotNavn="original")), rap
    return spec, {"aktiv": False}


def kilde_tekst(t) -> str:
    """Where a page came from, in words for the person choosing."""
    k = getattr(t, "kilde", None)
    if not k:
        return ""
    if k.startswith("modul:"):
        navn = {"ventilation/rotary.px": "ventilasjon med roterende gjenvinner", "ventilation/cross.px": "ventilasjon med kryssveksler",
                "ventilation/glycol.px": "ventilasjon med batterigjenvinner", "view_system_360.px": "ventilasjon",
                "view_system_360_cross.px": "ventilasjon med kryssveksler", "view_system_320.px": "varme",
                "thermal/heat_central.px": "varmesentral", "thermal/cool_central.px": "kjølesentral",
                "thermal/sanitary_central.px": "tappevann"}.get(k[6:], k[6:])
        return f"Modulens mal for {navn}"
    if k.startswith("mal:"):
        return f"Din mal for {k[4:]}"
    return "Ditt bilde " + "/".join(k.replace("\\", "/").split("/")[-4:])


def forhand(spec: dict) -> dict:
    spec, fasit = _med_fasit(spec)
    an = analyser(spec)
    spec2 = rader_ferdig(spec, an)
    rapport = nb.forhandsvis(spec2)
    an2 = analyser(dict(spec2, valg=dict(spec2.get("valg") or {}, slotNavn="original")))
    import nabu_vis
    bilder = {n: dict(_scene(t), svg=nabu_vis.px_til_svg(getattr(t, "xml", None) or tegning_til_px(t), getattr(t, "ekstra", None))["svg"],
                      kilde=kilde_tekst(t), mangler=len(getattr(t, "mangler", []) or []))
              for n, t in bygg_bilder(spec2, an2).items()}
    sl = [{k: v for k, v in s.items() if k != "komp"} | {"komp": [{"navn": k["navn"], "type": k["type"], "n": len(k["punkter"])} for k in s["komp"].values()]} for s in an["systemer"]]
    return {"rapport": rapport, "systemer": sl, "enheter": an["enheter"], "forslag": an["forslag"],
            "anbefalt": anbefaling(an, spec), "bilder": bilder, "mappe": _mappe_for(spec), "fasit": fasit}


def sjekkliste(spec: dict, an: dict, rapport: dict, kontroll: list, fasit: dict, bilder: dict) -> list[dict]:
    """What the person who pastes the files must look at, most important first. Each item says what and why, once.
    Every item carries its English words too, so the report is never half translated."""
    v = spec.get("valg") or {}
    ut: list[dict] = []

    def add(niva, tittel, tekst, tittel_en, tekst_en):
        ut.append({"niva": niva, "tittel": tittel, "tekst": tekst, "tittelEn": tittel_en, "tekstEn": tekst_en})

    if kontroll:
        liste = "; ".join(str(x) for x in kontroll[:4]) + (f" (+{len(kontroll) - 4})" if len(kontroll) > 4 else "")
        add("maa", "Kontrollen fant feil i bog-fila", liste, "The check found errors in the bog file", liste)
    if rapport.get("dobbelObjekt"):
        n, eks = len(rapport["dobbelObjekt"]), rapport["dobbelObjekt"][0]
        add("maa", "Samme BACnet-objekt to ganger", f"{n} punkter peker på et objekt som allerede er lagt inn. Eksempel: {eks}",
            "The same BACnet object twice", f"{n} points point at an object that is already in. Example: {eks}")
    if rapport.get("navnekonflikt"):
        n, eks = len(rapport["navnekonflikt"]), rapport["navnekonflikt"][0]
        add("maa", "Like navn ble nummerert", f"{n} punkter fikk samme sti og er nummerert med _2, _3. Bildene bindes til nummerert navn, så sjekk at riktig punkt er koblet. Eksempel: {eks}",
            "Equal names were numbered", f"{n} points got the same path and are numbered _2, _3. The pictures bind to the numbered name, so check that the right point is linked. Example: {eks}")
    if rapport.get("alarmklasser"):
        liste = ", ".join(f"{n} ({c})" for n, c in rapport["alarmklasser"].items())
        add("maa", "Alarmklassene må finnes i stasjonen", liste, "The alarm classes must exist in the station", liste)
    if v.get("visninger", True):
        add("info", "Bildene ligger som visninger i bogen", "Hvert system får sitt bilde som Systembilde på systemmappa, og komponentene (pumpe, vifte, ventil, veksler, batteri, spjeld, målere) får modulens Komponentbilde etter navn og beskrivelse. Punktene får Punktbilde, Alarm, Trend og Innstillinger. Bildene leser signalene med relative stier, så mappene må ligge slik bogen har dem.",
            "The pictures sit as views in the bog", "Each system gets its picture as Systembilde on the system folder, and the components (pump, fan, valve, exchanger, coil, damper, meters) get the module's Komponentbilde by name and description. The points get Punktbilde, Alarm, Trend and Innstillinger. The pictures read the signals by relative paths, so the folders must stay as the bog has them.")
    fra_mal = [t for t in bilder.values() if getattr(t, "kilde", None)]
    if fra_mal:
        add("info", "Systembilder fra maler", f"{len(fra_mal)} systembilder er laget av en mal som passet: modulens egne eller dine tidligere anlegg. Deler anlegget ikke har er tatt bort, resten er koblet om.",
            "System pictures from templates", f"{len(fra_mal)} system pictures are made from a template that fitted: the module's own or your earlier plants. Parts the plant does not have are taken out, the rest is linked anew.")
    mgl = [(n, m) for n, t in bilder.items() for m in getattr(t, "mangler", [])]
    if mgl:
        add("bor", "Deler av malene er tatt bort", f"{len(mgl)} koblinger i malene fant ikke noe i dette anlegget, og de delene er fjernet eller skjult. Eksempel: {mgl[0][1]} i {mgl[0][0]}",
            "Parts of the templates are taken out", f"{len(mgl)} links in the templates found nothing in this plant, and those parts are removed or hidden. Example: {mgl[0][1]} in {mgl[0][0]}")
    inc = sum(1 for t in bilder.values() for f in t.f if f["t"] == "inc")
    if inc:
        add("maa", "Modulen må ligge i stasjonen", f"{inc} steder i bildene henter inn komponenter fra modulen. Uten modulen blir de tomme.",
            "The module must be in the station", f"{inc} places in the pictures bring in components from the module. Without the module they are empty.")
    if rapport.get("ukjenteEnheter"):
        par = list(rapport["ukjenteEnheter"].items())[:4]
        add("bor", "Enheter NABU ikke kjente igjen", ", ".join(f"{n} ({c} punkter)" for n, c in par),
            "Devices NABU did not recognise", ", ".join(f"{n} ({c} points)" for n, c in par))
    if fasit.get("aktiv"):
        if fasit.get("ukjent"):
            add("bor", "Punkter uten treff i eksporten", f"{fasit['ukjent']} punkter fantes ikke i stasjonseksporten og er plassert etter taggen. {fasit.get('ekstra', 0)} punkter står bare i stasjonen.",
                "Points not found in the export", f"{fasit['ukjent']} points were not in the station export and are placed by their tag. {fasit.get('ekstra', 0)} points are only in the station.")
    elif v.get("oppsett", "modul") == "stasjon":
        add("bor", "Mappene er utledet av taggene", "Komponenten er mappe og resten av navnet slot. Sjekk bokstavprefikset (A, B, CDE), at enkeltsignaler ligger i Diverse, og rommene. Stasjoner som er rettet for hånd kan avvike.",
            "The folders come from the tags", "The component is the folder and the rest of the name the slot. Check the letter prefix (A, B, CDE), that single signals sit in Diverse, and the rooms. Stations fixed by hand can differ.")
    if v.get("oppsett", "modul") != "stasjon" and an.get("forslag"):
        n = len(an["forslag"])
        add("bor", "Slotnavn er endret etter modulen", f"{n} slots har fått modulens navn. De står under Forslag, og bildene bruker dem.",
            "Slot names follow the module", f"{n} slots got the module's names. They are listed under Suggestions, and the pictures use them.")
    ukjent = [p for s_ in an["systemer"] if s_["system"] == "-" for k in s_["komp"].values() for p in k["punkter"]]
    if ukjent:
        add("bor", "Tagger uten system", f"{len(ukjent)} punkter har tagger NABU ikke leste som system.nummer.komponent. De ligger samlet i Custom/Generert/Annet.px.",
            "Tags without a system", f"{len(ukjent)} points have tags NABU did not read as system.number.component. They are gathered in Custom/Generert/Annet.px.")
    gap = _gap_sider(spec, an) if (v.get("bilder") or {}).get("custom", True) else {}
    if gap:
        n_ = sum(len(r_) for _, r_ in gap.values())
        add("bor", "Punkter uten eget bilde", f"{n_} punkter vises i {len(gap)} tabeller i Custom/Generert. Kopier de du vil beholde opp i Custom og tilpass dem, for Generert byttes ut ved neste kjøring.",
            "Points without a picture of their own", f"{n_} points show in {len(gap)} tables in Custom/Generert. Copy the ones you want to keep up into Custom and adjust them, as Generert is replaced on the next run.")
    if any(n.startswith(f"{ROM_MAPPE}/") for n in bilder):
        add("bor", "Romlisten", "Rommene er funnet av systemene med romsignaler og delt i plan etter første siffer. Sjekk at planinndelingen stemmer.",
            "The room list", "The rooms are found from the systems with room signals and split into floors by the first digit. Check that the floors are right.")
    if v.get("planer"):
        n = len(v["planer"])
        add("bor", "Planbilder", f"{n} planbilder. Markørene er foreslått, så sjekk at hver sitter på riktig rom. Bildefilene ligger i images/Bygg i zip-en og må kopieres sammen med px-mappa.",
            "Plan pictures", f"{n} plan pictures. The markers are suggested, so check that each sits on the right room. The image files are in images/Bygg in the zip and must be copied along with the px folder.")
    if rapport.get("utenTekst"):
        n = rapport["utenTekst"]
        add("bor", "Punkter uten tekst", f"{n} punkter mangler beskrivelse eller tilstandstekst.",
            "Points without text", f"{n} points have no description or state text.")
    if rapport.get("lange"):
        n = rapport["lange"]
        add("bor", "Lange navn", f"{n} navn er lengre enn Niagara liker.", "Long names", f"{n} names are longer than Niagara likes.")
    add("info", "Etter innliming", "Slett punkter med samme navn først. Slå på loggene (Batch Editor, history:HistoryExt, enabled). Match enheten mot riktig device. Åpne ett bilde av hver type i Workbench og oppdater.",
        "After pasting", "Delete points with the same name first. Turn the histories on (Batch Editor, history:HistoryExt, enabled). Match the device to the right one. Open one picture of each kind in Workbench and refresh.")
    return ut


def rapport_tekst(anlegg: str, punkter: int, liste: list[dict]) -> str:
    navn = {"maa": "MÅ SJEKKES", "bor": "BØR SJEKKES", "info": "HUSK"}
    ut = [f"NABU-rapport for {anlegg or 'anlegget'}", f"{punkter} punkter", ""]
    for niva in ("maa", "bor", "info"):
        rader = [x for x in liste if x["niva"] == niva]
        if rader:
            ut.append(navn[niva])
            ut += [f"  - {x['tittel']}: {x['tekst']}" for x in rader]
            ut.append("")
    return "\r\n".join(ut)


def nav_fil(spec: dict, mappe: str, bilder: dict) -> str:
    """The navigation file the plants have (auto_gen.nav): Hjem with the overview pages, then one node per system,
    pointing at the system folder so it opens on its Systembilde."""
    from xml.sax.saxutils import quoteattr as q
    hjem = f"file:^{mappe}/Hjemside.px" if "Hjemside.px" in bilder else "null"
    ut = ['<?xml version="1.0" encoding="UTF-8" standalone="no"?><nav version="1.0">',
          f'<node icon="module://icons/x16/home.png" name="Hjem" ord={q(hjem)}>']
    for n, navn, ikon in (("Topologi.px", "Topologi", "module://icons/x16/tree.png"),
                          (ENERGI_SIDE, "Energisentral", "module://icons/x16/folder.png"),
                          (f"{TEKN_MAPPE}/TekniskeSignaler.px", "Tekniske signaler", "module://icons/x16/list.png"),
                          (f"{ROM_MAPPE}/Romoversikt.px", "Romoversikt", "module://icons/x16/list.png"),
                          ("Spjeldliste.px", "Spjeldliste", "module://icons/x16/list.png")):
        if n in bilder:
            ut.append(f'<node icon="{ikon}" name={q(navn)} ord={q(f"file:^{mappe}/{n}")}/>')
    sett = set()
    for n, t in sorted(bilder.items(), key=lambda x: x[0]):
        b_ = getattr(t, "base", None)
        if not b_ or b_ in sett:
            continue
        sett.add(b_)
        navn = getattr(t, "sys_id", None) or re.sub(r"_", ".", Path(n).stem, count=1)
        ut.append(f'<node icon="module://icons/x16/folder.png" name={q(navn)} ord={q("station:|slot:" + b_)}/>')
    ut.append("</node></nav>")
    return "".join(ut)


def lag(spec: dict) -> dict:
    spec, fasit = _med_fasit(spec)
    an = analyser(spec)
    spec2 = rader_ferdig(spec, an)
    an2 = analyser(dict(spec2, valg=dict(spec2.get("valg") or {}, slotNavn="original")))
    bilder = bygg_bilder(spec2, an2)
    # every system page is the Systembilde of its system folder, the way the plants are set up
    mappe = _mappe_for(spec)
    sv = {"slot:" + t.base: f"file:^{mappe}/{n}" for n, t in bilder.items() if getattr(t, "base", None)}
    spec3 = dict(spec2, valg=dict(spec2.get("valg") or {}, systemVisninger=sv))
    data, rapport = nb.bygg_bog(spec3) if (spec.get("valg") or {}).get("lagBog", True) else (b"", {})
    px, filer = {}, {}
    px[f"{CUSTOM_MAPPE}/LESMEG.txt"] = ("Her legger du egne PX-er.\r\n\r\nCustom/Generert er tegnet av NABU av punktene ingen andre bilder viser (systemer uten bilde, signaler uten komponent). "
                                         "Ta en kopi opp i Custom og tilpass den, for Generert byttes ut ved hver kjøring. NABU skriver aldri andre steder i Custom. "
                                         "Resten av mappa (systembilder, Tekniske_Signaler, Romliste, Planbilder og Include) kan byttes ut med en ny kjøring. Slett den gamle mappa i stasjonen før du limer inn en ny, men ta vare på Custom først.\r\n\r\n"
                                         "Include = byggeklosser andre bilder henter inn (PxInclude). Alt ellers er bilder du åpner (views).\r\n")
    for n, t in bilder.items():
        px[n] = getattr(t, "xml", None) or tegning_til_px(t)
        px.update(getattr(t, "ekstra", {}))
        filer.update(getattr(t, "filer", {}))
    px["auto_gen.nav"] = nav_fil(spec, mappe, bilder)
    rapport = dict(rapport or {}, fasit=fasit)
    kontroll = nb.valider(data) if data else []
    sjekk = sjekkliste(spec2, an2, rapport, kontroll, fasit, bilder)
    px[f"{CUSTOM_MAPPE}/Rapport.txt"] = rapport_tekst(spec.get("anlegg") or "", int(rapport.get("punkter") or 0), sjekk)
    return {"bog": data, "rapport": rapport, "px": px, "filer": filer, "kontroll": kontroll, "mappe": _mappe_for(spec), "sjekk": sjekk}


# --------------------------------------------------------------------------- the standard Beckhoff profile
ALARM_SLOTS = {"A", "A1", "A2", "A3", "AL", "AL1", "AL2", "KV_AL", "FF", "SERVICE_A"}
LOGG_SLOTS = {"MV", "PV", "C", "S", "D", "SP", "SPK", "MDT", "MV1", "MV2", "MV3", "MV4", "MV5", "MV6"}
# state texts by slot, as the standard has them
TEKST_SLOT = {"A": "Normal|Alarm", "A1": "Normal|Alarm", "A2": "Normal|Alarm", "A3": "Normal|Alarm", "AL": "Normal|Alarm",
              "FF": "Normal|Alarm", "SERVICE_A": "Normal|Service", "KV_AL": "Normal|Alarm", "S": "Av|Start", "D": "Av|Drift",
              "RST": "Normal|Kvitter", "COM": "Feil|OK"}
STD_DELER = ("SB", "JP", "RT", "QT", "XS", "SM")


def standardiser(spec: dict, an: dict) -> list[dict]:
    """The device list in the shape the module expects: system / number / component / slot, loose single signals in
    Diverse, the parts of a coil inside its folder. Text, trend and alarm class are filled in where they are empty."""
    v = spec.get("valg") or {}
    std = v.get("standard", True)
    tellere: dict[tuple, int] = {}
    for s in an["systemer"]:
        for k in s["komp"].values():
            tellere[(s["system"], s["nr"], tuple(k["ledd"]), k["navn"])] = len(k["punkter"])
    rom_id = _rom_id(an)
    stasjon = std and v.get("oppsett", "modul") == "stasjon"
    sider: dict[str, dict] = {}
    for s in an["systemer"]:
        for k in s["komp"].values():
            for p in k["punkter"]:
                sider[p["key"]] = {"s": s, "k": k, "p": p}
    klasse_for = {"FF": 2, "A": 2, "A1": 2, "A2": 3, "A3": 3, "AL": 2, "KV_AL": 3, "SERVICE_A": 3}
    ut = []
    for e in spec.get("enheter", []):
        navn = (e.get("navn") or "Enhet").strip() or "Enhet"
        rader = []
        sb_hode: dict[tuple, str] = {}
        rom_nr: dict[str, set] = {}
        system_er = lambda h: bool(h) and h[-1].upper() == "SYSTEM"
        felles, kanon = "", {}
        if stasjon:
            felles, kanon = _prefiks_regler([f[3] for f in e.get("rader", []) if len(f) > 3])
            for f in e.get("rader", []):
                d = _tokens(f[3] if len(f) > 3 else "")
                j = _hode_lengde(d)
                if j and j < len(d) and re.fullmatch(r"SB\d+", d[j]):
                    sb_hode.setdefault(tuple(d[j - 2:j]), d[j])
                if j and j == len(d) - 1 and not system_er(d[:j]):
                    rom_nr.setdefault(d[j - 2], {}).setdefault(d[j - 1], 0)
                    rom_nr[d[j - 2]][d[j - 1]] += 1
        for f in e.get("rader", []):
            f = list(f) + [""] * (34 - len(f))
            info = sider.get(f"{navn}|{f[3]}")
            if stasjon:
                tag_ = str(f[3]).strip()
                d_ = _tokens(tag_)
                tag_ = _med_prefiks(d_, felles, kanon) if d_ and _hode_lengde(d_) else tag_
                mapper, slot_ = stasjon_deler(tag_, lambda h: sb_hode.get(tuple(h[-2:])), lambda h: len(h) >= 2 and len(rom_nr.get(h[-2], ())) >= 5 and sum(rom_nr[h[-2]].values()) >= 5 * len(rom_nr[h[-2]]))
                f[3] = ".".join([*mapper, slot_])
                info = None
            if info:
                p, k, s = info["p"], info["k"], info["s"]
                if p["slot"] != p["orig"]:
                    f[3] = bytt_siste(f[3], p["slot"])
                sl = p["slot"].upper()
                if std and s["system"] != "-" and s["nr"] and s["id"] not in rom_id:
                    pre = _pre(k)
                    fore = (p["pre"] + ".") if p.get("pre") else ""
                    enkel = tellere.get((s["system"], s["nr"], tuple(k["ledd"]), k["navn"]), 0) < 2 and not k["ledd"] and k["navn"] != "SYSTEM"
                    if k["navn"].startswith("("):
                        f[3] = f"{fore}{s['system']}.{s['nr']}.Diverse.{p['slot']}"   # a signal with no component of its own
                    elif k["navn"] and enkel and pre not in ("LV", "LX", "VGV"):
                        nm = k["navn"] if sl in ("MV", "S", "A", "C", "PV") else f"{k['navn']}_{p['slot']}"
                        f[3] = f"{fore}{s['system']}.{s['nr']}.Diverse.{nm}"
                    elif k["navn"]:
                        ledd = k["ledd"]
                        if not ledd and pre in STD_DELER:
                            over = next((q for q in s["komp"].values() if _pre(q) in ("LV", "LX") and (q["tall"] or "")[-2:] == (k["tall"] or "")[-2:] and not q["ledd"]), None)
                            if over:
                                ledd = [over["navn"]]
                        f[3] = fore + ".".join([s["system"], s["nr"], *ledd, k["navn"], p["slot"]])
                if std:
                    if not f[9] and p["art"] in ("bool",) and sl in TEKST_SLOT:
                        a, b = TEKST_SLOT[sl].split("|")
                        f[9] = f"0={a}|1={b}"
                    if not f[11] and sl in LOGG_SLOTS and (v.get("logg", "trend") != "ingen"):
                        f[11] = "Interval|00:05:00"
                    if sl in ALARM_SLOTS and p["art"] == "bool" and not f[12]:
                        f[12] = str(klasse_for.get(sl, 2))
                        f[13] = f[13] or (f[10] or f"{k['navn']} {p['slot']}")
                    if not f[10]:
                        f[10] = f"{k['navn']} {p['slot']}".strip()
                    if not f[8]:
                        f[8] = "1" if re.search(r"celsius|kelvin|degc|°", (f[7] or "").lower()) else ("0" if "percent" in (f[7] or "").lower() else f[8])
            rader.append(f)
        ut.append(dict(e, rader=rader))
    return ut


def rader_ferdig(spec: dict, an: dict) -> dict:
    """The spec the bog is built from: slot names, structure and standard texts applied."""
    v = spec.get("valg") or {}
    if v.get("slotNavn", "modul") == "modul" or v.get("standard", True):
        spec2 = dict(spec, enheter=standardiser(spec, an))
        if v.get("standard", True):
            spec2["valg"] = dict(v, struktur="ledd", alarm="merket", logg=v.get("logg", "trend"))
        return spec2
    return spec
