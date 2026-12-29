"""NABU: the user's own changes to a page, kept apart from the page.

A page is made again every time a choice changes, so a moved pump cannot live in the page itself. It is kept as a change:
which element, and what it got. Every element of a canvas has a key made of what it is (the include and what it is bound
to, the text of a label, the pipe and where it runs), so the change finds its element in the next version of the page.
A change whose element is gone is left alone; it comes back if the element does.

A change is {"k": key, "a": {attribute: value}}, {"k": key, "slett": true}, {"k": key, "lag": "for" | "bak"} (order) or
{"ny": id, "lerret": key of the canvas, "xml": one element, "lag": "bak"}. What stands last in the list lies in front.
"""
from __future__ import annotations

import functools
import re
import xml.etree.ElementTree as ET

import nabu_kilder as nk
import nabu_modul as nm

# what may be changed on an element from the page, and what a value may look like
_TALL = r"-?\d{1,5}(?:\.\d{1,3})?"
_PENN = r"\d{1,3}(?:\.\d{1,3})?"
_BILDE = r"module://\w+/[\w\-./]+\.(?:svg|png|jpe?g|gif)"
_LOV = {
    "layout": re.compile(rf"^{_TALL},{_TALL},{_TALL},{_TALL}$"),
    "geom": re.compile(rf"^(?:{_TALL}[ ,]?){{2,400}}$"),
    "viewSize": re.compile(rf"^{_TALL},{_TALL}$"),
    "text": re.compile(r"^[^\x00-\x08]{0,400}$"),
    "font": re.compile(r"^(?:bold )?(?:italic )?(?:underline )?\d{1,2}(?:\.\d)?pt [A-Za-z ]{2,30}$"),
    "foreground": re.compile(r"^(?:#[0-9a-fA-F]{3,8}|[A-Za-z]{3,30}|)$"),
    "background": re.compile(r"^(?:#[0-9a-fA-F]{3,8}|[A-Za-z]{3,30}|null|)$"),
    "stroke": re.compile(r"^(?:#[0-9a-fA-F]{3,8}|[A-Za-z]{3,30}|linearGradient\([^<>\"]{5,200}\))$"),
    "fill": re.compile(r"^(?:#[0-9a-fA-F]{3,8}|[A-Za-z]{3,30}|null|linearGradient\([^<>\"]{5,200}\)|)$"),
    "pen": re.compile(rf"^{_PENN}(?: cap(?:Round|Square|Butt))?(?: join(?:Round|Bevel|Miter))?(?: dash\({_PENN}(?:,{_PENN}){{0,7}}\))?$"),          # as gx:Pen writes it
    "halign": re.compile(r"^(?:left|center|right|fill)$"), "valign": re.compile(r"^(?:top|center|bottom|fill)$"),
    "scale": re.compile(r"^(?:none|fit|fitRatio|fitWidth|fitHeight)$"),
    "visible": re.compile(r"^(?:true|false)$"), "wordWrapEnabled": re.compile(r"^(?:true|false)$"),
    "ord": re.compile(r"^(?:module://[\w]+/[\w\-./]+\.px|file:\^px/[^<>\"|]{3,200}\.px|slot:[^<>\"]{0,300})$"),
    "image": re.compile(rf"^(?:(?:local:\|)?(?:module://\w+\|)*{_BILDE}(?:\|{_BILDE})*|file:\^[^<>\"|]{{3,200}}\.(?:svg|png|jpe?g|gif))$", re.I),
    "variables": re.compile(r"^[^<>\"]{0,1500}$"),
}
# What a new element may be made of: the types the module's own pages are made of. A part that is copied comes from such a page, with its
# layer, its button or the colour it changes to, and is to come along whole.
_NYE = set("""ActionBinding ActiveStateSimple Bargraph Boolean Border BorderPane BoundLabel BoundLabelBinding Brush CanvasPane CheckBox Color
    CurrentDaySummary DisplayVisibility Double DynamicTimeRange EdgePane Ellipse EnhancedHyperlinkBinding EnhancedPopupBinding EnhancedValueBinding
    FlowPane Font FormFactorEnum GenericFieldEditor GridPane IBooleanToSimple IEnumToSimple INumericToNumber INumericToSimple IStatusToBrush IStatusToSimple Image
    ImageButton Integer Label LabelPane LayerTag Line List ListDropDown ListDropDownDisplay MouseOverBinding ObjectToString Ord Path Picture Polygon
    PopupBinding PxInclude Rect ResponsivePane SaveButton ScrollPane SetPointBinding SpectrumBinding SpectrumSetpointBinding String TimeZone
    ToolTipBinding TransformPane ValueBinding ValueToString WbFieldEditorBinding WbViewBinding WebWidget WsAnnotation""".split())


def _penn(v: str) -> str:
    """A dashed pen as Niagara reads it. Changes that were kept before 2.75 have the dashes in brackets."""
    return re.sub(r"\[\s*([\d.]+)\s*,\s*([\d.]+)\s*\]", r"dash(\1,\2)", v)


@functools.lru_cache(maxsize=1)
def _modulens() -> frozenset:
    return frozenset(f.rsplit("/", 1)[-1] for f in nk.modul_filer() if f.endswith(".px"))


def _del_navn(o: str) -> str:
    """The name of an include. A copy fitted to the plant is the part it was made of, whichever number it got this time."""
    b = o.rsplit("/", 1)[-1]
    m = re.fullmatch(r"(.+)_\d{1,2}\.px", b) if o.startswith("file:^") else None
    return f"{m[1]}.px" if m and f"{m[1]}.px" in _modulens() and b not in _modulens() else b


def _ident(e: ET.Element) -> str:
    """What an element is, in words that stay the same when the page is made again."""
    if e.tag == "PxInclude":
        o = _del_navn(e.get("ord") or "klikk")
        v = nm._dec(next((d.split("=s:", 1)[1] for d in (e.get("variables") or "").split("|") if "=s:" in d and d.split("=s:", 1)[1] not in ("", "null")), ""))
        b = next((c.get("ord") or "" for c in e if c.tag.endswith("Binding")), "")
        return f"{o}|{v or b}"
    if e.tag in ("Line", "Rect", "Polygon", "Path", "Ellipse"):
        return f"{e.get('stroke') or e.get('fill') or ''}|{e.get('geom') or ''}"
    b = next((c.get("ord") or "" for c in e if c.tag.endswith("Binding") and c.get("ord")), "")
    return f"{e.get('text') or re.sub(r'^.*/', '', e.get('image') or '')}|{b}"


def _lerret(rot: ET.Element) -> list[tuple[str, ET.Element]]:
    """The canvases of a page with a key each: the drawing first, a card by its title."""
    ut: list[tuple[str, ET.Element]] = []
    sett: dict[str, int] = {}

    def flate(c: ET.Element) -> float:
        try:
            w, h = (float(v) for v in (c.get("viewSize") or "0,0").split(",")[:2])
        except ValueError:
            return 0.0
        return w * h if w >= 500 else 0.0
    alle = list(rot.iter("CanvasPane"))
    storst = max(alle, key=flate, default=None)              # the drawing itself, not the title above it
    for c in alle:
        t = next((e.get("text") for e in c if e.tag in ("Label", "BoundLabel") and "bold 14" in (e.get("font") or "") and e.get("text")), "")
        k = "tegning" if c is storst and flate(c) else (t or "lerret")
        sett[k] = sett.get(k, 0) + 1
        ut.append((k if sett[k] == 1 else f"{k}~{sett[k]}", c))
    return ut


def _nokler(lerret: list[tuple[str, ET.Element]]) -> dict[int, str]:
    """{id(element): key} for every canvas and everything lying on it."""
    ut: dict[int, str] = {}
    for lk, c in lerret:
        ut[id(c)] = lk
        sett: dict[str, int] = {}
        for e in c:
            i = f"{e.tag}|{_ident(e)}"
            sett[i] = sett.get(i, 0) + 1
            ut[id(e)] = f"{lk}>{i}" + (f"~{sett[i]}" if sett[i] > 1 else "")
    return ut


def _trygg(xml: str) -> ET.Element | None:
    """A new element from the page: one widget of the plain kinds, with attributes that pass the same rules."""
    try:
        e = ET.fromstring(xml)
    except ET.ParseError:
        return None
    for x in e.iter():
        if x.tag not in _NYE:
            return None
        if x.get("pen"):
            x.set("pen", _penn(x.get("pen")))
        for a, v in x.attrib.items():
            if x.tag in ("Label", "BoundLabel", "Line", "Rect", "Ellipse", "Picture", "PxInclude") and a in _LOV and not _LOV[a].match(v):
                return None
    return e


def bruk(xml: str, endringer: list[dict]) -> tuple[str, list[str], int]:
    """(the page with the changes, the key of every canvas and canvas child in document order, how many changes took)."""
    hode = re.match(r"^(?:\s*<\?xml[^>]*\?>)?\s*((?:<!--.*?-->\s*)*)", xml, re.S)
    try:
        rot = ET.fromstring(xml.encode("utf-8"))
    except ET.ParseError:
        return xml, [], 0
    lerret = _lerret(rot)
    nokkel = _nokler(lerret)
    paa = {k: i for i, k in nokkel.items()}
    elem = {id(e): (c, e) for _, c in lerret for e in c} | {id(c): (None, c) for _, c in lerret}
    traff = 0
    for d in endringer or []:
        if d.get("ny"):
            c = next((c for k, c in lerret if k == d.get("lerret")), lerret[0][1] if lerret else None)
            e = _trygg(str(d.get("xml") or ""))
            if c is not None and e is not None:
                c.insert(0, e) if d.get("lag") == "bak" else c.append(e)
                nokkel[id(e)] = f"ny:{d['ny']}"
                elem[id(e)] = (c, e)
                traff += 1
            continue
        k = str(d.get("k"))
        i = paa.get(k, paa.get(re.sub(r"(>PxInclude\|[^|]+?)_\d{1,2}(\.px\|)", r"\1\2", k)))          # as it was called before the number was left out
        if i is None or i not in elem:
            continue
        c, e = elem[i]
        if d.get("slett") and c is not None:
            c.remove(e)
            nokkel.pop(id(e), None)
            traff += 1
            continue
        for a, v in (d.get("a") or {}).items():
            v = _penn(str(v)) if a == "pen" else v
            if a in _LOV and _LOV[a].match(str(v)):
                e.set(a, str(v))
        for n, v in (d.get("p") or {}).items():               # the texts an include takes: <String name="LV" value="LV40"/>
            s = next((x for x in e if x.tag == "String" and x.get("name") == n), None)
            if s is None and re.fullmatch(r"\w{1,30}", n):
                s = ET.SubElement(e, "String", {"name": n})
            if s is not None:
                s.set("value", str(v)[:200])
        if d.get("lag") in ("for", "bak") and c is not None:
            c.remove(e)
            c.append(e) if d["lag"] == "for" else c.insert(0, e)
        traff += 1
    rekke: list[str] = []
    for c in rot.iter("CanvasPane"):
        rekke.append(nokkel.get(id(c), ""))
        rekke += [nokkel.get(id(e), "") for e in c]
    if not traff:
        return xml, rekke, 0
    kropp = ET.tostring(rot, encoding="us-ascii").decode("ascii")
    kropp = re.sub(r"^<\?xml[^>]*\?>\s*", "", kropp)
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + (hode.group(1).strip() + "\n" if hode and hode.group(1).strip() else "") + kropp, rekke, traff
