"""NABU: the schedules.

In a controller a schedule is an object of its own, and in the station it lies under schedules on the device, with the name it has
there. A schedule that came in with the bog would write itself down into the controller the moment it was pasted (docBacnet,
«Exporting a schedule»), so NABU never makes one. The names they get when they are fetched with Discover are known, though, and so
is which system each of them runs: the pages are tied to them beforehand. A page with none gets no empty heading.

A device whose schedules nobody has read (a Variabel file) says nothing here, and its pages are left as the template has them.

A device brings them as ur: [[number, name, description, [the points it runs, as "5:12"], how many different values its week has]]."""

from __future__ import annotations

import copy
import posixpath
import re
import xml.etree.ElementTree as ET
from collections import Counter

import nabo_bog as nb

HODER = ("Tidsstyring", "Tidprogram", "Tidsprogram")
_NR = re.compile(r"(?<!\d)(?:(\d{3})\d_(\d{3})|(3[1-9]\d|4[3-9]\d|5\d\d|73\d)[ ._-]?(\d{1,3}))(?!\d)")          # 3601_001 is how Statsbygg writes 360.001
_FAMILIE = re.compile(r"(?<!\d)(?:3[1-9]\d|43[0-35-9]|4[4-9]\d|5\d\d|73\d)(?!\d)")                              # 434 is a panel, all else is a system
_ANNET = re.compile(r"lys(?!t)|light|d[øo]r(?![a-z]{4})|door|l[åa]s(?![a-zæøå])|(?<![a-z])port|gate|sn[øo]|heis|vanning|legion|persienn|solavsk|(?<![a-z])rom|flagg|tappevann|pumpe", re.I)
_HVA = (("hastighet", r"lav.?h[øo]y|h[øo]y.?lav|hastighet|(high|low|fan).?speed|(?<![a-z\d])s2(?!\d)|redusert|h[øo]yfart|(?<![a-z])(msv|h[øo]y|lav)(?![a-z])"),
        ("natt", r"natt|night|shed.?ns|(?<![a-z])ns(?![a-z])|set.?back|senk"),
        ("drift", r"on.?off|drift|(?<![a-z])kmd|normal|start|occup|tilstede"))
ORD = {"drift": "Tidsplan / Uke-ur (På/Av)", "hastighet": "Tidsplan / Uke-ur (Lav/Høy)", "natt": "Tidsplan / Nattsenkning", "": "Tidsplan / Uke-ur"}


def numre(*tekster: str) -> list[tuple[str, int]]:
    """[('360', 41)] out of s36041.SYSTEM.ShedOnOff.UR, Drifts UR | 360.041 or A_360_41_UR. The panel's own number is not a system."""
    return [(m[1] or m[3], int(m[2] or m[4])) for t in tekster for m in _NR.finditer(t) if (m[1] or m[3]) != "434"]


def hva(*tekster: str) -> str:
    """What it decides: on and off, slow and fast, or day and night. '' when neither the name nor the words say."""
    return next((slag for slag, r in _HVA if any(re.search(r, t, re.I) for t in tekster)), "")


def _lest(spec: dict, an: dict, t) -> bool:
    """Whether NABE has read the schedules of a controller this page is about."""
    lest = {(e.get("navn") or "Enhet").strip() or "Enhet" for e in spec.get("enheter", []) if isinstance(e.get("ur"), list)}
    ider = _systemene(t)
    return bool(lest) and any(s["id"] in ider and lest & set(s["enheter"]) for s in an["systemer"])


def _systemene(t) -> list[str]:
    return [i for i in (getattr(t, "systemer", None) or [getattr(t, "sys_id", None)]) if i]


def ure(spec: dict, an: dict) -> list[dict]:
    """Every schedule of the plant: {enhet, inst, navn, beskr, o (its path in the station), hva, sys (the system it runs, or '')}."""
    if "_ur" in an:
        return an["_ur"]
    import nabu_px as nx
    sys_ = [s for s in an["systemer"] if re.fullmatch(r"\d{3}", s["system"]) and not s.get("maskin")]
    tall = lambda s: int(s["nr"]) if str(s["nr"]).isdigit() else None
    pkt = {(p["enhet"], p["obj"]): (s["id"], f'{p["orig"]} {p["beskr"]}') for s in sys_ for k in s["komp"].values() for p in k["punkter"] if p.get("obj")}
    ut = []
    for e in spec.get("enheter", []):
        dev = (e.get("navn") or "Enhet").strip() or "Enhet"
        her = [s for s in sys_ if dev in s["enheter"]]
        for u in e.get("ur") or []:
            if not isinstance(u, (list, tuple)) or len(u) < 2 or not str(u[0]).isdigit():
                continue
            navn, beskr = str(u[1] or "") or f"schedule_{u[0]}", str((u[2] if len(u) > 2 else "") or "")
            styrer = [pkt[k] for o in (u[3] if len(u) > 3 else None) or [] if (k := (dev, str(o))) in pkt]
            sagt = Counter(i for i, _ in styrer)                          # what it runs says it best
            med = sagt.most_common(1)[0][0] if sagt else ""
            nr = numre(navn, beskr)
            for q in () if med else nr:
                like = [s for s in sys_ if (s["system"], tall(s)) == q]
                like = [s for s in like if s in her] or (like if len(like) == 1 else [])      # a unit another controller runs: only when the number is one of a kind
                if like:
                    med = like[0]["id"]
                    break
            if not med and not nr and not _FAMILIE.search(f"{navn} {beskr}") and not _ANNET.search(f"{navn} {beskr}"):
                luft = [s for s in her if s["system"] == "360"]           # Schedule #1 in the controller of one unit is that unit's
                med = (luft if len(luft) == 1 else her if len(her) == 1 else [{"id": ""}])[0]["id"]
            flere = len(u) > 4 and str(u[4]).isdigit() and int(u[4]) > 2                       # off, low and high in one and the same
            uten = lambda t: re.sub(r"\d", " ", t)
            ut.append({"enhet": dev, "inst": int(u[0]), "navn": navn, "beskr": beskr, "sys": med, "hva": "" if flere else hva(uten(navn), uten(beskr)) or hva(*(t for _, t in styrer)),
                       "o": f"{nx._enhet_ord(spec, dev)[5:]}/schedules/{nb.slot(navn)}"})
    an["_ur"] = ut
    return ut


def statsbyggs(spec: dict, s) -> list[dict] | None:
    """The schedules of one of Statsbygg's systems, whose names say building, system and number: 123456_3601_001_00_KMD_BV.
    None when nobody has read the controller, and the page keeps the mark it looks for them by."""
    import nabu_px as nx
    dev = s.base.split("/points/")[0]
    e = next((e for e in spec.get("enheter", []) if nx._enhet_ord(spec, (e.get("navn") or "Enhet").strip() or "Enhet")[5:] == dev), None)
    if e is None or not isinstance(e.get("ur"), list):
        return None
    ut = []
    for u in e["ur"]:
        navn, beskr = str(u[1]), str((u[2] if len(u) > 2 else "") or "")
        if m := re.match(rf"\+?{re.escape(s.bygg)}[_.]{re.escape(s.kode)}[_.]{re.escape(s.nr)}[_.](?:\d\d[_.])?(.*)", navn):
            ut.append({"navn": navn, "beskr": beskr, "rest": m[1], "hva": hva(re.sub(r"\d", " ", m[1]), beskr), "o": f"{dev}/schedules/{nb.slot(navn)}"})
    return sorted(ut, key=lambda u: (("drift", "hastighet", "natt", "").index(u["hva"]), u["navn"]))


def visnavn(dev: str) -> str:
    """434_001_Varmesentral as it stands on the panel: 434.001 Varmesentral."""
    return re.sub(r"(?<!\d)(43\d)_(\d{3})(?!\d)", r"\1.\2", dev).replace("_", " ")


def plante(spec: dict, an: dict) -> dict:
    """{path: [controller, number, name, the system it runs]} for the preview."""
    return {u["o"]: [u["enhet"], u["inst"], u["navn"], u["sys"]] for u in ure(spec, an)}


def med_nr(sti: str, nr: str) -> str:
    """The template's own schedule with this system's number: …/schedules/s36099.SYSTEM.ShedOnOff.UR on the page of 360.41 is s36041's.
    A guess, for a plant whose schedules nobody has read."""
    foer, _, navn = sti.rpartition("schedules/")
    sy, _, n = nr.partition(".")
    if not foer and not navn or not n.isdigit():
        return sti
    navn, skille, rest = navn.partition("/")
    klar = re.sub(r"\$([0-9a-fA-F]{2})", lambda m: chr(int(m[1], 16)), navn)
    return f"{foer}schedules/" + nb.slot(_NR.sub(lambda m: m[0] if not m[3] else sy + m[0][3:len(m[0]) - len(m[4])] + str(int(n)).zfill(len(m[4])), klar)) + skille + rest


# --------------------------------------------------------------------------- on the page
def _hode(e: ET.Element) -> str:
    """The words of a section heading (bold, 20 pt), '' for anything else."""
    return next((x.get("text") or "" for x in e.iter("BoundLabel") if "20.0pt" in (x.get("font") or "") and (x.get("text") or "")), "") if e.find(".//CanvasPane") is None else ""


def _blokk(tekst: str, o: str) -> ET.Element:
    """One schedule as the module's templates show it: its name to press, and today under it."""
    rp = ET.Element("ResponsivePane", {"maxWidth": "1000.0", "minWidth": "pref"})
    bp = ET.SubElement(rp, "BorderPane", {"name": "content", "margin": "0.0 5.0 5.0 15.0", "padding": "20.0 10.0 0.0 10.0", "fill": "whiteSmoke"})
    l = ET.SubElement(bp, "BoundLabel", {"name": "label", "text": tekst, "font": "bold 14.0pt Tahoma", "foreground": "darkOrange", "background": "whiteSmoke", "halign": "left", "valign": "bottom",
                                         "mouseOver": "outline", "padding": "5.0 5.0 0.0 5.0"})
    ET.SubElement(l, "PopupBinding", {"ord": o})
    ET.SubElement(l, "ToolTipBinding", {"ord": o, "toolTip": "Trykk her for å endre tidsplanen"})
    ET.SubElement(ET.SubElement(bp, "CurrentDaySummary", {"name": "content", "foreground": "#aaaaaa", "background": "white", "backgroundText": "#404040", "hyperlinkActive": "false"}), "WbViewBinding", {"ord": o})
    return rp


def _overskrift() -> ET.Element:
    rp = ET.Element("ResponsivePane", {"maxWidth": "100.0%", "forceNewRow": "true"})
    bp = ET.SubElement(rp, "BorderPane", {"name": "content", "margin": "5.0 5.0 5.0 10.0", "padding": "5.0", "border": "1.0 solid null", "fill": "#eeeeee"})
    ET.SubElement(bp, "BoundLabel", {"name": "content", "text": HODER[0], "font": "bold 20.0pt Tahoma", "foreground": "#404040", "halign": "left", "wordWrapEnabled": "true", "padding": "5.0"})
    return rp


def _bind(e: ET.Element, o: str) -> None:
    for x in e.iter():
        if x.tag.endswith("Binding") and (q := x.get("ord")) is not None:
            hale = re.search(r"\|view:.*$", q)
            x.set("ord", o + (hale[0] if hale else ""))


def _navn(l: list[dict], kurser: dict[str, str]) -> list[str]:
    """What stands over each of them. On a page with circuits that is the circuit, and two with the same words are told apart by the rest of their names."""
    ut = []
    for u in l:
        if (k := kurser.get(u["sys"])) is not None:
            ut.append(k + ("" if u["hva"] in ("natt", "") else " (På/Av)" if u["hva"] == "drift" else " (Lav/Høy)"))
        else:
            ut.append(ORD[u["hva"]])
    like = Counter(ut)
    for i, u in enumerate(l):
        if like[ut[i]] > 1 and (e := u["beskr"].strip() or u["navn"]):
            ut[i] = f"{ut[i]} - {e}"
    return ut


def _kurser(t) -> dict[str, str]:
    """{system id: '320.002 Radiatorkurs'} for a page of circuits."""
    return {x["id"]: " ".join(q for q in (x.get("nr") or "", x.get("navn") or x.get("auto") or "") if q) for d in ((getattr(t, "styring", None) or {}).get("deler") or []) for x in d.get("systemer") or []}


def sett(spec: dict, an: dict, t) -> None:
    """The schedules of a page: its own, by their names, in the template's own form. The heading goes when there are none."""
    ider = _systemene(t)
    if not getattr(t, "xml", None) or not _lest(spec, an, t):
        return
    alle = ure(spec, an)
    mine = sorted((u for u in alle if u["sys"] in ider), key=lambda u: (ider.index(u["sys"]), ("drift", "hastighet", "natt", "").index(u["hva"]), u["inst"]))
    if not mine and "CurrentDaySummary" not in t.xml and not any(f'text="{h}"' in t.xml for h in HODER):
        return
    try:
        rot = ET.fromstring(t.xml.encode("utf-8"))
    except ET.ParseError:
        return
    base = getattr(t, "base", None) or ""
    dev = base.split("/points/")[0]
    rel = lambda o: "slot:" + posixpath.relpath(o, base) if dev and o.startswith(dev + "/") else "station:|slot:" + o
    tekster = _navn(mine, _kurser(t))
    flyt = next((f for f in rot.iter("FlowPane") if any(_hode(x) in HODER or (x.tag == "ResponsivePane" and x.find(".//CurrentDaySummary") is not None) for x in f)), None)
    if flyt is None:
        if not mine:
            return
        flyt = next((f for f in rot.iter("FlowPane") if sum(1 for x in f if x.tag == "ResponsivePane") > 1), None)
        if flyt is None:
            return
        her = next((i for i, x in enumerate(flyt) if _hode(x).startswith("Logge")), len(flyt))
        for i, e in enumerate([_overskrift()] + [_blokk(n, rel(u["o"])) for n, u in zip(tekster, mine)]):
            flyt.insert(her + i, e)
    else:
        barn = list(flyt)
        h = next((i for i, x in enumerate(barn) if _hode(x) in HODER), None)
        fra = h + 1 if h is not None else next(i for i, x in enumerate(barn) if x.find(".//CurrentDaySummary") is not None)
        til = next((i for i in range(fra, len(barn)) if _hode(barn[i])), len(barn))
        grupper: list[list[ET.Element]] = []
        for x in barn[fra:til]:
            if x.find(".//CurrentDaySummary") is not None:
                grupper.append([x])
            elif grupper and any(b.tag.endswith("Binding") for b in x.iter()):       # the line under it that says what it is now, and when it changes
                grupper[-1].append(x)
        for x in barn[fra:til]:
            flyt.remove(x)
        if h is not None and not mine:
            flyt.remove(barn[h])
        nye: list[ET.Element] = []
        for i, (n, u) in enumerate(zip(tekster, mine)):
            g = [copy.deepcopy(x) for x in (grupper[i] if i < len(grupper) else grupper[0][:1])] if grupper else [_blokk(n, "")]
            for x in g:
                _bind(x, rel(u["o"]))
            if (l := next((x for x in g[0].iter("BoundLabel") if x.get("name") == "label" or x.get("text")), None)) is not None:
                l.set("text", n)
            nye += g
        for i, x in enumerate(([] if h is not None else [_overskrift()]) + nye if mine else []):
            flyt.insert(fra + i, x)
    ut = re.sub(r"^<\?xml[^>]*\?>\s*", "", ET.tostring(rot, encoding="us-ascii").decode("ascii"))
    t.xml = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n' + ut


def paa_sidene(spec: dict, an: dict, sider: dict) -> None:
    """All the pages, when their folders have the names they get in the station."""
    for t in sider.values():
        if t is not None:
            sett(spec, an, t)


def rapport(spec: dict, an: dict, sider: dict) -> dict:
    """What is left to do in the station: {hent: [[device, how many, how many a page asks for]], gjett: [pages with a schedule nobody has read]}."""
    hent: dict[str, list] = {}
    xml = "".join(getattr(t, "xml", None) or "" for t in sider.values())
    for u in ure(spec, an):
        r = hent.setdefault(u["enhet"], [u["enhet"], 0, 0])
        r[1] += 1
        r[2] += f"/schedules/{nb.slot(u['navn'])}\"" in xml
    gjett = [n for n, t in sider.items() if "CurrentDaySummary" in (getattr(t, "xml", None) or "") and not _lest(spec, an, t)]
    return {"hent": list(hent.values()), "gjett": sorted(gjett)}
