"""NABU: a picture of a .px file, drawn from its XML.

The preview in NABU shows what the file will look like in Niagara, not what NABU meant to draw: the same XML that goes into the
zip is read back and drawn. Lines, texts, pictures and panes are drawn as they are; the module's includes are drawn as a small
symbol of what they are (sensor, pump, valve, fan, ...) with the name of the component, since the include files themselves
live in the station. Values are never faked: a bound label shows a dash.
"""
from __future__ import annotations

import re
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
    def __init__(self) -> None:
        self.d: list[str] = []

    def add(self, s: str) -> None:
        self.d.append(s)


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
            bw, bh = _storrelse(b)
            w, h = max(w, bw), h + bh
        return w, h
    return 0.0, 0.0


_PANER = {"CanvasPane", "BorderPane", "ResponsivePane", "ScrollPane", "FlowPane", "GridPane"}
_INNH = {"BoundLabel", "CurrentDaySummary", "WebWidget"}


def _innhold_storrelse(b: ET.Element) -> tuple[float, float]:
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


def _inkl(e: ET.Element, ox: float, oy: float, ut: _Ut) -> None:
    n = _nums(e.get("layout"))
    if len(n) < 4:
        return
    x, y, w, h = ox + n[0], oy + n[1], n[2], n[3]
    fil = _dec(e.get("ord") or "")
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
        elif t == "Picture":
            _bilde(c, ox, oy, ut)
        elif t in ("Label", "BoundLabel"):
            n = _nums(c.get("layout"))
            if len(n) < 4:
                continue
            x, y, w, h = ox + n[0], oy + n[1], n[2], n[3]
            if c.get("image") and not c.get("text"):
                ut.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="4" fill="none" stroke="{LINE}" stroke-dasharray="3 3"/>')
                continue
            tekst = c.get("text")
            fs, fet = _font(c.get("font"))
            if t == "BoundLabel" and not tekst:
                ut.add(f'<rect x="{x}" y="{y + 1}" width="{min(w, 90)}" height="{h - 2}" rx="4" fill="#fff" stroke="{LINE}"/>'
                       f'<text x="{x + 8}" y="{y + h * .7}" font-size="{fs}" fill="{MUTED}">–</text>')
                continue
            if not tekst:
                continue
            ha = c.get("halign") or "left"
            tx = x + (w / 2 if ha == "center" else w - 2 if ha == "right" else 4)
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
        ut.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{FLATE}" stroke="none"/>')
        _lerret(e, x, y, ut)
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


def px_til_svg(xml: str) -> dict:
    """{'svg': ..., 'w': ..., 'h': ...} for a .px file, or an empty picture when it cannot be read."""
    try:
        rot = ET.fromstring(xml.encode("utf-8") if isinstance(xml, str) else xml)
    except ET.ParseError:
        return {"svg": "", "w": 0, "h": 0}
    innh = rot.find("content")
    if innh is None:
        return {"svg": "", "w": 0, "h": 0}
    ut = _Ut()
    bredde = 1330.0
    h = 0.0
    for b in innh:
        if b.tag in _PANER:
            h += _rut(b, 0, h, bredde, ut)
    w = max(bredde, 400.0)
    h = max(h, 100.0)
    svg = (f'<svg class="bog-svg" viewBox="0 0 {w:.0f} {h:.0f}" xmlns="http://www.w3.org/2000/svg" font-family="Tahoma, Segoe UI, sans-serif">'
           f'<rect width="{w:.0f}" height="{h:.0f}" fill="{FLATE}"/>{"".join(ut.d)}</svg>')
    return {"svg": svg, "w": w, "h": h}
