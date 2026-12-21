"""NABU: a picture of a .px file, drawn from its XML.

The preview in NABU shows what the file will look like in Niagara, not what NABU meant to draw: the same XML that goes into the
zip is read back and drawn. Lines, texts, pictures and panes are drawn as they are; the module's includes are drawn as a small
symbol of what they are (sensor, pump, valve, fan, ...) with the name of the component, since the include files themselves
live in the station. Values are never faked: a bound label shows a dash.
"""
from __future__ import annotations

import base64
import functools
import hashlib
import re
import threading
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape

INK, MUTED, LINE, ACCENT = "#404040", "#8a8f98", "#b9bec7", "#2f6fd6"
FLATE = "#f5f5f5"


def _dec(s: str) -> str:
    return re.sub(r"\$([0-9a-fA-F]{2})", lambda m: chr(int(m.group(1), 16)), s or "")


def _nums(s: str) -> list[float]:
    return [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", s or "")]


def _farge(c: str | None, std: str = INK) -> str:
    c = (c or "").strip()
    if not c or c == "null":
        return std
    if c.startswith("linearGradient"):
        m = re.findall(r"stop\([\d.]+%\s+([#\w]+)\)", c)
        return m[0] if m else std
    return c


def _font(f: str | None) -> tuple[float, bool]:
    m = re.search(r"(\d+(?:\.\d+)?)pt", f or "")
    return (float(m.group(1)) * 1.333 if m else 16.0), "bold" in (f or "")


def _pad(s: str | None) -> tuple[float, float, float, float]:
    n = _nums(s)
    if not n:
        return 0, 0, 0, 0
    if len(n) == 1:
        return n[0], n[0], n[0], n[0]
    if len(n) == 2:
        return n[0], n[1], n[0], n[1]
    if len(n) == 3:
        return n[0], n[1], n[2], n[1]
    return n[0], n[1], n[2], n[3]


class _Ut:
    def __init__(self, filer: dict | None = None) -> None:
        self.d: list[str] = []
        self.filer = filer or {}          # the page's own includes, by their path in the plant folder
        self.vars: dict = {}              # the variables of the include being drawn
        self.dybde = 0
        self.defs: dict[str, str] = {}    # picture -> symbol id, each picture embedded once
        self.pref = "pxs"

    def add(self, s: str) -> None:
        self.d.append(s)


@functools.lru_cache(maxsize=256)
def _parse(tekst: str):
    try:
        return ET.fromstring(tekst.encode("utf-8"))
    except ET.ParseError:
        return None


def _include_xml(ord_: str, ut: "_Ut") -> str | None:
    """The px of an include: from the module on this PC, or from the files that go with the page."""
    o = _dec(ord_)
    if "module://" in o:
        o = "module://" + o.rsplit("module://", 1)[1]          # local:|module://x|module://x/px/... -> the last one
    m = re.match(r"module://[^/|]+/(.+)$", o)
    if m:
        try:
            import nabu_kilder
            return nabu_kilder.modul_fil(m.group(1))
        except Exception:
            return None
    m = re.match(r"file:\^px/Bygg/[^/]+/(.+)$", o)
    if m:
        return ut.filer.get(m.group(1))
    return None


def _bilde_ref(img: str, ut: "_Ut") -> str | None:
    """The id of an embedded picture from the module, or None when it cannot be had."""
    if img in ut.defs:
        return ut.defs[img] or None
    o = "module://" + img.rsplit("module://", 1)[1] if "module://" in img else img
    m = re.match(r"module://[^/|]+/(.+\.(svg|png))$", o, re.I)
    data = None
    f = re.match(r"file:\^px/Bygg/[^/]+/(.+\.svg)$", img, re.I)
    if f and ut.filer.get(f.group(1)):
        data = f"data:image/svg+xml;base64,{base64.b64encode(ut.filer[f.group(1)].encode('utf-8')).decode('ascii')}"
    elif m:
        try:
            import nabu_kilder
            raa = nabu_kilder.modul_bytes(m.group(1))
        except Exception:
            raa = None
        if raa:
            mime = "image/svg+xml" if m.group(2).lower() == "svg" else "image/png"
            data = f"data:{mime};base64,{base64.b64encode(raa).decode('ascii')}"
    if not data:
        ut.defs[img] = ""
        return None
    i = f"{ut.pref}{len(ut.defs)}"
    ut.defs[img] = i
    ut.defs["#" + i] = (f'<symbol id="{i}" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">'
                        f'<image href="{data}" width="100" height="100" preserveAspectRatio="xMidYMid meet"/></symbol>')
    return i


def _var_navn(ord_: str | None, ut: "_Ut") -> str | None:
    """The name a binding shows for %displayName%: the last part of the path its variable holds. None when the
    variable points nowhere (the include hides that part)."""
    if not ord_:
        return None
    m = re.match(r"\$\((\w+)\)(.*)$", ord_)
    if m:
        v = _dec(ut.vars.get(m.group(1), ""))
        if not v or v in ("null", "slot:") or v.endswith("/NA") or v.endswith(":NA"):
            return None
        v = v + m.group(2)
    else:
        v = _dec(ord_)
    v = re.sub(r"\|view:.*$|/set$", "", v).rstrip("/")
    return _dec(v.rsplit("/", 1)[-1].rsplit(":", 1)[-1]) or None


def _sti_deler(ord_: str | None, ut: "_Ut") -> list[str]:
    """The path a binding points at, as its parts (slot names decoded)."""
    if not ord_ or _var_navn(ord_, ut) is None:
        return []
    m = re.match(r"\$\((\w+)\)(.*)$", ord_)
    v = _dec(ut.vars.get(m.group(1), "")) + m.group(2) if m else _dec(ord_)
    v = re.sub(r"\|view:.*$|/set$", "", v).rstrip("/").rsplit("|", 1)[-1]
    v = re.sub(r"^(slot|station):", "", v)
    return [_dec(d) for d in v.split("/") if d and d != ".."]


def _navn_tekst(fmt: str, ord_: str | None, ut: "_Ut") -> str:
    """A format like %parent.displayName%.%displayName% filled from the path; values the station gives become empty."""
    deler = _sti_deler(ord_, ut)
    if not deler:
        return ""

    def fyll(m_: re.Match) -> str:
        k = m_.group(1)
        opp = k.count("parent.")
        if re.fullmatch(r"(parent\.)*(displayName|name)", k) and len(deler) > opp:
            return deler[-1 - opp]
        return ""
    return re.sub(r"%([^%]*)%", fyll, fmt).strip(" -|")


def _storrelse(e: ET.Element) -> tuple[float, float]:
    """The natural size of a pane: a canvas has its view size, the others hold their content."""
    t = e.tag
    if t == "CanvasPane":
        n = _nums(e.get("viewSize"))
        return (n[0], n[1]) if len(n) >= 2 else (400.0, 200.0)
    barn = [b for b in e if b.tag in _PANER or b.tag in _INNH]
    if t == "BorderPane":
        top, hoyre, bunn, venstre = _pad(e.get("margin"))
        pt, ph, pb, pv = _pad(e.get("padding"))
        w = h = 0.0
        for b in barn:
            bw, bh = _storrelse(b) if b.tag in _PANER else _innhold_storrelse(b)
            w, h = max(w, bw), h + bh
        return w + venstre + hoyre + ph + pv, h + top + bunn + pt + pb
    if t == "ResponsivePane":
        w = h = 0.0
        for b in barn:
            bw, bh = _storrelse(b) if b.tag in _PANER else _innhold_storrelse(b)
            w, h = max(w, bw), h + bh
        mx = _nums(e.get("maxWidth"))
        if mx and "%" not in (e.get("maxWidth") or ""):
            w = min(w, mx[0]) if w else mx[0]
        return w, h
    if t in ("ScrollPane", "FlowPane", "GridPane"):
        w = h = 0.0
        for b in barn:
            bw, bh = _storrelse(b) if b.tag in _PANER else _innhold_storrelse(b)
            w, h = max(w, bw), h + bh
        return w, h
    return 0.0, 0.0


_PANER = {"CanvasPane", "BorderPane", "ResponsivePane", "ScrollPane", "FlowPane", "GridPane"}
_INNH = {"BoundLabel", "CurrentDaySummary", "WebWidget", "PxInclude"}
_LOKAL = threading.local()     # the drawing under way, for sizes that depend on the page's own includes


def _inkl_storrelse(b: ET.Element) -> tuple[float, float]:
    """An include placed by its pane rather than by a layout takes the size of its own canvas."""
    ut = getattr(_LOKAL, "ut", None)
    if ut is None:
        return 0.0, 0.0
    tekst = _include_xml(b.get("ord") or "", ut)
    rot = _parse(tekst) if tekst else None
    c = rot.find("content/CanvasPane") if rot is not None else None
    n = _nums(c.get("viewSize")) if c is not None else []
    return (n[0], n[1]) if len(n) >= 2 else (0.0, 0.0)


def _innhold_storrelse(b: ET.Element) -> tuple[float, float]:
    if b.tag == "PxInclude":
        return _inkl_storrelse(b)
    if b.tag == "BoundLabel":
        fs, _ = _font(b.get("font"))
        return max(200.0, len(b.get("text") or "") * fs * .6 + 30), fs + 16
    if b.tag == "CurrentDaySummary":
        return 950.0, 70.0
    n = _nums(b.get("preferredSize"))
    return (n[0], n[1]) if len(n) >= 2 else (300.0, 200.0)


def _sti_navn(v: dict) -> str:
    for n in ("slotPath", "slotPathSp", "slotSB4", "slotRT4", "slotPathDrift", "slotPathGn"):
        o = v.get(n)
        if o:
            return _dec(o).rstrip("/").rsplit("/", 1)[-1]
    return ""


def _vars(e: ET.Element) -> dict:
    ut = {}
    for kv in (e.get("variables") or "").split("|"):
        if "=" in kv:
            k, v = kv.split("=", 1)
            ut[k] = v[2:] if v.startswith("s:") else v
    return ut


def _symbol(fil: str, x: float, y: float, w: float, h: float, ut: _Ut) -> None:
    """A small drawing of what an include is, in the module's own spirit: outline only, no colour that carries meaning."""
    f = fil.lower()
    cx, cy = x + w / 2, y + h / 2
    r = min(w, h) / 2 - 8
    st = f'fill="none" stroke="{INK}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"'
    if "/pump/" in f:
        ut.add(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="#fff" stroke="{INK}" stroke-width="2"/>'
               f'<path d="M{cx - r * .55},{cy - r * .5} L{cx + r * .7},{cy} L{cx - r * .55},{cy + r * .5} Z" {st}/>')
    elif "/valve/" in f:
        ut.add(f'<path d="M{cx - r},{cy - r * .6} L{cx + r},{cy + r * .6} L{cx + r},{cy - r * .6} L{cx - r},{cy + r * .6} Z" fill="#fff" stroke="{INK}" stroke-width="2"/>')
    elif "/fan/" in f:
        ut.add(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="#fff" stroke="{INK}" stroke-width="2"/>'
               f'<path d="M{cx},{cy} L{cx + r * .8},{cy - r * .3} M{cx},{cy} L{cx - r * .8},{cy - r * .3} M{cx},{cy} L{cx},{cy + r * .85}" {st}/>')
    elif "/damper/" in f:
        ut.add(f'<rect x="{cx - 8}" y="{y + 12}" width="16" height="{h - 24}" fill="#fff" stroke="{INK}" stroke-width="2"/>'
               f'<path d="M{cx - 8},{y + 12 + (h - 24) * .8} L{cx + 8},{y + 12 + (h - 24) * .2}" {st}/>')
    elif "airfilter" in f:
        ut.add(f'<rect x="{x + 14}" y="{y + 10}" width="{w - 28}" height="{h - 20}" rx="4" fill="#fff" stroke="{INK}" stroke-width="2"/>'
               f'<path d="M{x + 24},{y + h - 20} L{cx},{y + 20} L{x + w - 24},{y + h - 20}" {st}/>')
    elif "/coil/" in f:
        ut.add(f'<rect x="{x + w * .2}" y="{y + h * .12}" width="{w * .3}" height="{h * .5}" fill="#fff" stroke="{INK}" stroke-width="2"/>'
               f'<path d="M{x + w * .2},{y + h * .22} l{w * .3},{h * .07} l-{w * .3},{h * .07} l{w * .3},{h * .07} l-{w * .3},{h * .07} l{w * .3},{h * .07}" {st}/>'
               f'<circle cx="{x + w * .75}" cy="{y + h * .78}" r="{min(w, h) * .09}" fill="#fff" stroke="{INK}" stroke-width="2"/>')
        if "vgv" in f:
            ut.add(f'<path d="M{x + 14},{y + 14} L{x + w - 14},{y + h - 14} M{x + w - 14},{y + 14} L{x + 14},{y + h - 14}" {st}/>')
    elif "vgv" in f:
        ut.add(f'<rect x="{x + 10}" y="{y + 10}" width="{w - 20}" height="{h - 20}" fill="#fff" stroke="{INK}" stroke-width="2"/>'
               f'<path d="M{x + 10},{y + 10} L{x + w - 10},{y + h - 10} M{x + w - 10},{y + 10} L{x + 10},{y + h - 10}" {st}/>')
    elif "/sensor/" in f or "/digital/" in f:
        ut.add(f'<circle cx="{cx}" cy="{y + 18}" r="10" fill="#fff" stroke="{INK}" stroke-width="2"/>'
               f'<line x1="{cx}" y1="{y + 28}" x2="{cx}" y2="{y + h}" stroke="{INK}" stroke-width="2"/>')
    elif "energy" in f or "meter" in f:
        ut.add(f'<rect x="{x + 6}" y="{y + 6}" width="{w - 12}" height="{h - 12}" rx="4" fill="#fff" stroke="{INK}" stroke-width="2"/>'
               f'<path d="M{x + 14},{cy} l8,-8 l8,16 l8,-16 l8,8" {st}/>')
    elif "/other/" in f or "value" in f:
        ut.add(f'<rect x="{x}" y="{y + 1}" width="{w}" height="{h - 2}" rx="4" fill="#fff" stroke="{LINE}"/>')
    else:
        ut.add(f'<rect x="{x + 3}" y="{y + 3}" width="{w - 6}" height="{h - 6}" rx="6" fill="#fff" stroke="{ACCENT}" stroke-width="1.5" stroke-dasharray="5 4"/>')


def _inkl(e: ET.Element, ox: float, oy: float, ut: _Ut, boks: tuple | None = None) -> None:
    n = list(boks) if boks else _nums(e.get("layout"))
    if len(n) < 4:
        return
    x, y, w, h = ox + n[0], oy + n[1], n[2], n[3]
    fil = _dec(e.get("ord") or "")
    if ut.dybde < 3:
        tekst = _include_xml(e.get("ord") or "", ut)
        rot = _parse(tekst) if tekst else None
        lerret = rot.find("content/CanvasPane") if rot is not None else None
        if lerret is not None:
            vw, vh = (_nums(lerret.get("viewSize")) + [w, h])[:2]
            sx, sy = w / (vw or w), h / (vh or h)
            if (lerret.get("scale") or "fitRatio") == "fitRatio":
                sx = sy = min(sx, sy)
            dx, dy = (w - vw * sx) / 2, (h - vh * sy) / 2
            gml = ut.vars
            nye = {}
            for k, v in _vars(e).items():
                m_ = re.match(r"\$\((\w+)\)(.*)$", v)
                nye[k] = (gml.get(m_.group(1), "") + m_.group(2)) if m_ else _dec(v)
            ut.vars = nye
            ut.dybde += 1
            ut.add(f'<g transform="translate({x + dx:.1f},{y + dy:.1f}) scale({sx:.4f},{sy:.4f})"><title>{escape(fil.split("include/")[-1])}</title>')
            _lerret(lerret, 0, 0, ut)
            ut.add("</g>")
            ut.dybde -= 1
            ut.vars = gml
            return
    kort = fil.split("include/")[-1] if "include/" in fil else fil.rsplit("/", 1)[-1]
    _symbol(fil, x, y, w, h, ut)
    v = _vars(e)
    navn = next((s.get("value") for s in e.findall("String") if s.get("name") in ("LV", "RT4")), None) or _sti_navn(v)
    if w >= 60 and h >= 40 and navn:
        ut.add(f'<text x="{x + w / 2}" y="{y + h - 3}" font-size="11" fill="{MUTED}" text-anchor="middle">{escape(navn)}</text>')
    elif navn and h < 40:
        pass
    ut.add(f'<title>{escape(kort)}</title>')


def _bilde(e: ET.Element, ox: float, oy: float, ut: _Ut) -> None:
    n = _nums(e.get("layout"))
    if len(n) < 4:
        return
    x, y, w, h = ox + n[0], oy + n[1], n[2], n[3]
    img = _dec(e.get("image") or "")
    if e.get("visible") == "false":
        return
    # a picture its binding swaps by status shows what it shows when all is well
    for k in e.iter():
        if k.get("name") == "image" and k.tag.endswith("ToSimple"):
            ok = next((i.get("value") for i in k if i.get("name") in ("ok", "falseValue", "false")), None)
            if ok is not None:
                img = "" if ok == "null" else _dec(ok)
            break
    if not img:
        return
    ref = _bilde_ref(img, ut)
    if ref:
        ut.add(f'<use href="#{ref}" x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}"/>')
        return
    nm = img.rsplit("/", 1)[-1].lower()
    m = re.match(r"(?:filled|simple)_(left|right|up|down)_?(\w*)\.svg", nm)
    if m:
        d, c = m.group(1), {"yellow": "#cea537", "blue": "#378bce", "red": "#ce4e37", "black": INK}.get(m.group(2), INK)
        cx, cy = x + w / 2, y + h / 2
        p = {"left": f"{x},{cy} {x + w},{y} {x + w},{y + h}", "right": f"{x + w},{cy} {x},{y} {x},{y + h}",
             "up": f"{cx},{y} {x},{y + h} {x + w},{y + h}", "down": f"{cx},{y + h} {x},{y} {x + w},{y}"}[d]
        ut.add(f'<polygon points="{p}" fill="{c}"/>')
        return
    m = re.match(r"small_(red|blue)_(left|right|up|down)\.svg", nm)
    if m:
        c = {"red": "#d9452c", "blue": "#2f78c2"}[m.group(1)]
        cx, cy = x + w / 2, y + h / 2
        p = {"left": f"{x},{cy} {x + w},{y} {x + w},{y + h}", "right": f"{x + w},{cy} {x},{y} {x},{y + h}",
             "up": f"{cx},{y} {x},{y + h} {x + w},{y + h}", "down": f"{cx},{y + h} {x},{y} {x + w},{y}"}[m.group(2)]
        ut.add(f'<polygon points="{p}" fill="{c}"/>')
        return
    ut.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="4" fill="none" stroke="{LINE}" stroke-dasharray="3 3"/>')


def _lerret(e: ET.Element, ox: float, oy: float, ut: _Ut) -> None:
    for c in e:
        t = c.tag
        if t == "Line":
            n = _nums(c.get("geom"))
            if len(n) >= 4:
                pen = _nums(c.get("pen"))
                bredde = pen[0] if pen else 1.0
                da = ' stroke-dasharray="8 3"' if "dash" in (c.get("pen") or "") else ""
                ut.add(f'<line x1="{ox + n[0]}" y1="{oy + n[1]}" x2="{ox + n[2]}" y2="{oy + n[3]}" stroke="{_farge(c.get("stroke"))}" '
                       f'stroke-width="{bredde}" stroke-linecap="round"{da}/>')
        elif t == "Rect":
            n = _nums(c.get("geom"))
            if len(n) >= 4:
                fy = c.get("fill")
                ut.add(f'<rect x="{ox + n[0]}" y="{oy + n[1]}" width="{n[2]}" height="{n[3]}" fill="{_farge(fy, "none") if fy else "none"}" '
                       f'stroke="{_farge(c.get("stroke"))}" stroke-width="{(_nums(c.get("pen")) or [1])[0]}"/>')
        elif t == "Ellipse":
            n = _nums(c.get("geom"))
            if len(n) >= 4:
                ut.add(f'<ellipse cx="{ox + n[0] + n[2] / 2}" cy="{oy + n[1] + n[3] / 2}" rx="{n[2] / 2}" ry="{n[3] / 2}" fill="none" stroke="{_farge(c.get("stroke"))}" stroke-width="2"/>')
        elif t == "Polygon":
            n = _nums(c.get("geom"))
            pts = " ".join(f"{ox + n[i]},{oy + n[i + 1]}" for i in range(0, len(n) - 1, 2))
            ut.add(f'<polygon points="{pts}" fill="none" stroke="{_farge(c.get("stroke"))}" stroke-width="2"/>')
        elif t == "PxInclude":
            _inkl(c, ox, oy, ut)
        elif t == "GridPane" and _nums(c.get("layout")):
            n = _nums(c.get("layout"))
            gx, gy, gw, gh = ox + n[0], oy + n[1], n[2], n[3]
            kol = max(1, int((_nums(c.get("columnCount")) or [1])[0]))
            barn = [b for b in c if b.tag in ("BoundLabel", "Label") and b.get("visible") != "false"]
            rader = []
            for b in barn:
                bb = b.find("BoundLabelBinding")
                tekst = b.get("text") or ""
                if bb is not None and not tekst:
                    if "$(" in (bb.get("ord") or "") and _var_navn(bb.get("ord"), ut) is None:
                        continue
                    o2s = bb.find("ObjectToString")
                    fmt = o2s.get("format") if o2s is not None else ""
                    tekst = (_var_navn(bb.get("ord"), ut) or "") if "%displayName%" in (fmt or "") else "–"
                if tekst:
                    rader.append((tekst, _font(b.get("font")), _farge(b.get("foreground"))))
            if kol == 1 and rader:
                lh = sum(f[0] + 3 for _, f, _ in rader)
                yy = gy + (gh - lh if (c.get("valign") or "") == "bottom" else 0)
                for tekst, (fs, fet), farge in rader:
                    yy += fs + 1
                    ut.add(f'<text x="{gx + gw / 2:.1f}" y="{yy:.1f}" font-size="{fs:.1f}" font-weight="{700 if fet else 400}" fill="{farge}" text-anchor="middle">{escape(_dec(tekst))}</text>')
                    yy += 2
            elif rader:
                cw = gw / kol
                for i, (tekst, (fs, fet), farge) in enumerate(rader):
                    ut.add(f'<text x="{gx + cw * (i % kol) + cw / 2:.1f}" y="{gy + (i // kol + 1) * (fs + 4):.1f}" font-size="{fs:.1f}" font-weight="{700 if fet else 400}" fill="{farge}" text-anchor="middle">{escape(_dec(tekst))}</text>')
        elif t == "Picture":
            _bilde(c, ox, oy, ut)
        elif t in ("Label", "BoundLabel"):
            n = _nums(c.get("layout"))
            if len(n) < 4:
                continue
            x, y, w, h = ox + n[0], oy + n[1], n[2], n[3]
            if c.get("image") and not c.get("text"):
                ref = _bilde_ref(_dec(c.get("image")), ut)
                if ref:
                    ut.add(f'<use href="#{ref}" x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}"/>')
                continue
            tekst = c.get("text")
            fs, fet = _font(c.get("font"))
            if c.get("visible") == "false":
                continue
            bb = c.find("BoundLabelBinding")
            if t == "BoundLabel" and not tekst and bb is not None:
                fmt = (bb.find("ObjectToString").get("format") if bb.find("ObjectToString") is not None else "") or ""
                if "$(" in (bb.get("ord") or "") and _var_navn(bb.get("ord"), ut) is None:
                    continue
                if re.search(r"%(parent\.)*(displayName|name)%", fmt):
                    tekst = _navn_tekst(fmt, bb.get("ord"), ut)
            if t == "BoundLabel" and not tekst:
                ut.add(f'<rect x="{x}" y="{y + 1}" width="{min(w, 90)}" height="{h - 2}" rx="4" fill="#fff" stroke="{LINE}"/>'
                       f'<text x="{x + 8}" y="{y + h * .7}" font-size="{fs}" fill="{MUTED}">–</text>')
                continue
            if not tekst:
                continue
            ha = c.get("halign") or "left"
            tx = x + (w / 2 if ha == "center" else w - 2 if ha == "right" else 4)
            if c.get("wordWrapEnabled") != "true" and w > 20 and not ut.dybde:
                # a label is clipped to its own box in Niagara
                plass = int((w - 2) / (fs * (0.55 if fet else 0.5))) + 1
                tekst = _dec(tekst)
                if len(tekst) > plass > 3:
                    tekst = tekst[:plass]
            an = {"center": "middle", "right": "end"}.get(ha, "start")
            lenke = " text-decoration=\"underline\"" if c.find("ValueBinding") is not None and (c.find("ValueBinding").get("hyperlink")) else ""
            ut.add(f'<text x="{tx}" y="{y + h / 2 + fs * .35}" font-size="{fs}" font-weight="{700 if fet else 400}" fill="{_farge(c.get("foreground"))}" '
                   f'text-anchor="{an}"{lenke}>{escape(_dec(tekst))}</text>')
        elif t == "ImageButton":
            n = _nums(c.get("layout"))
            if len(n) >= 4:
                ut.add(f'<rect x="{ox + n[0]}" y="{oy + n[1] + 1}" width="{min(n[2], 110)}" height="{n[3] - 2}" rx="10" fill="#fff" stroke="{LINE}"/>'
                       f'<text x="{ox + n[0] + 10}" y="{oy + n[1] + n[3] * .7}" font-size="14" fill="{MUTED}">–</text>')
        elif t == "WebWidget":
            n = _nums(c.get("layout"))
            if len(n) >= 4 and n[2] > 20:
                ut.add(f'<rect x="{ox + n[0]}" y="{oy + n[1]}" width="{n[2]}" height="{n[3]}" fill="none" stroke="{LINE}"/>')


def _rut(e: ET.Element, x: float, y: float, bredde: float, ut: _Ut) -> float:
    """Draws a pane at (x, y) and returns the height it took."""
    t = e.tag
    if t == "CanvasPane":
        w, h = _storrelse(e)
        # a canvas clips what lies outside it, as in Niagara
        ut.add(f'<svg x="{x}" y="{y}" width="{w}" height="{h}" overflow="hidden"><rect width="{w}" height="{h}" fill="{FLATE}" stroke="none"/>')
        _lerret(e, 0, 0, ut)
        ut.add('</svg>')
        return h
    if t == "BorderPane":
        top, hoyre, bunn, venstre = _pad(e.get("margin"))
        pt, ph, pb, pv = _pad(e.get("padding"))
        fyll = e.get("fill")
        w, h = _storrelse(e)
        if fyll and fyll != "null":
            ut.add(f'<rect x="{x + venstre}" y="{y + top}" width="{w - venstre - hoyre}" height="{h - top - bunn}" fill="{_farge(fyll)}"/>')
        yy = y + top + pt
        for b in e:
            if b.tag in _PANER:
                yy += _rut(b, x + venstre + pv, yy, bredde, ut)
            elif b.tag == "BoundLabel":
                fs, fet = _font(b.get("font"))
                ut.add(f'<text x="{x + venstre + pv + 8}" y="{yy + fs + 4}" font-size="{fs}" font-weight="{700 if fet else 400}" fill="{_farge(b.get("foreground"))}">{escape(_dec(b.get("text") or ""))}</text>')
                yy += fs + 16
            elif b.tag == "CurrentDaySummary":
                ut.add(f'<rect x="{x + venstre + pv + 5}" y="{yy + 6}" width="880" height="44" rx="4" fill="#fff" stroke="{LINE}"/>'
                       f'<text x="{x + venstre + pv + 16}" y="{yy + 34}" font-size="13" fill="{MUTED}">Dagens plan (hentes fra tidsplanen i stasjonen)</text>')
                yy += 70
            elif b.tag == "PxInclude":
                bw, bh = _inkl_storrelse(b)
                if bh:
                    _inkl(b, x + venstre + pv, yy, ut, (0.0, 0.0, bw, bh))
                    yy += bh
            elif b.tag == "WebWidget":
                bw, bh = _innhold_storrelse(b)
                ut.add(f'<rect x="{x + venstre + pv}" y="{yy}" width="{max(bw, 900)}" height="{bh}" fill="#fff" stroke="{LINE}"/>'
                       f'<text x="{x + venstre + pv + 16}" y="{yy + 28}" font-size="13" fill="{MUTED}">Trendgraf (tegnes av Niagara)</text>')
                yy += bh
        return max(h, yy - y + bunn + pb)
    if t in ("ScrollPane", "GridPane"):
        return _stable(e, x, y, bredde, ut)
    if t == "FlowPane":
        return _flyt(e, x, y, bredde, ut)
    if t == "ResponsivePane":
        h = 0.0
        for b in e:
            if b.tag in _PANER:
                h += _rut(b, x, y + h, bredde, ut)
        return h
    return 0.0


def _stable(e: ET.Element, x: float, y: float, bredde: float, ut: _Ut) -> float:
    h = 0.0
    for b in e:
        if b.tag in _PANER:
            h += _rut(b, x, y + h, bredde, ut)
        elif b.tag == "PxInclude":
            bw, bh = _inkl_storrelse(b)
            if bh:
                _inkl(b, x, y + h, ut, (0.0, 0.0, bw, bh))
                h += bh
    return h


def _flyt(e: ET.Element, x: float, y: float, bredde: float, ut: _Ut) -> float:
    """Panes that sit beside each other while they fit, and start a new row on forceNewRow."""
    xx, yy, rad_h = 0.0, 0.0, 0.0
    for b in e:
        if b.tag not in _PANER:
            continue
        w, h = _storrelse(b)
        mw = _nums(b.get("maxWidth")) if b.tag == "ResponsivePane" else []
        if b.tag == "ResponsivePane" and mw and "%" in (b.get("maxWidth") or ""):
            w = max(w, 1300.0)
        ny = b.get("forceNewRow") == "true"
        if xx and (ny or xx + w > bredde + 1):
            yy += rad_h
            xx, rad_h = 0.0, 0.0
        used = _rut(b, x + xx, y + yy, bredde, ut)
        xx += w
        rad_h = max(rad_h, used)
    return yy + rad_h


def px_til_svg(xml: str, filer: dict | None = None) -> dict:
    """{'svg': ..., 'w': ..., 'h': ...} for a .px file, or an empty picture when it cannot be read. filer: the
    includes that go with the page, by their path inside the plant folder."""
    try:
        rot = ET.fromstring(xml.encode("utf-8") if isinstance(xml, str) else xml)
    except ET.ParseError:
        return {"svg": "", "w": 0, "h": 0}
    innh = rot.find("content")
    if innh is None:
        return {"svg": "", "w": 0, "h": 0}
    ut = _Ut(filer)
    ut.pref = "px" + hashlib.md5(xml.encode("utf-8") if isinstance(xml, str) else xml).hexdigest()[:6] + "_"
    _LOKAL.ut = ut
    try:
        return _tegn(innh, ut)
    finally:
        _LOKAL.ut = None


def _tegn(innh: ET.Element, ut: _Ut) -> dict:
    bredde = 1330.0
    h = 0.0
    for b in innh:
        if b.tag in _PANER:
            h += _rut(b, 0, h, bredde, ut)
    w = max(bredde, 400.0)
    h = max(h, 100.0)
    svg = (f'<svg class="bog-svg" viewBox="0 0 {w:.0f} {h:.0f}" xmlns="http://www.w3.org/2000/svg" font-family="Tahoma, Segoe UI, sans-serif">'
           f'<defs>{"".join(v for k, v in ut.defs.items() if k.startswith("#"))}</defs>'
           f'<rect width="{w:.0f}" height="{h:.0f}" fill="{FLATE}"/>{"".join(ut.d)}</svg>')
    return {"svg": svg, "w": w, "h": h}
