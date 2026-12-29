"""NABU: what the little Niagara in the browser needs from this PC.

The page draws the .px files itself (js/nabu-px.js). From here it gets
* the module's includes and pictures, read from the Niagara installation when a page asks for them, and
* the plant as the bog builds it: every point by its station path with name, description and which value belongs to it,
  and every folder, so a binding can be told from a broken one.
Reading only: nothing here writes, and nothing leaves the PC.
"""
from __future__ import annotations

import base64
import functools
import glob
import os
import re
import struct
import zipfile

import nabu_kilder as nk

_MODUL = re.compile(r"^module://([\w]+)/([\w\-./ ()+&,]+)$")
_TYPER = {"svg": "image/svg+xml", "png": "image/png", "gif": "image/gif", "jpg": "image/jpeg", "jpeg": "image/jpeg"}


@functools.lru_cache(maxsize=32)
def _jar_for(modul: str) -> tuple[str, ...]:
    """The jars of another Niagara module (icons, baja ...) on this PC."""
    ut: list[str] = []
    for r in nk._niagara_rotter():
        ut += [j for j in glob.glob(os.path.join(r, "modules", f"{modul}-*.jar"))] + glob.glob(os.path.join(r, "modules", f"{modul}.jar"))
    return tuple(ut)


@functools.lru_cache(maxsize=2048)
def _bytes(modul: str, sti: str) -> bytes | None:
    if ".." in sti:
        return None
    if modul == nk.modulnavn():
        return nk.modul_bytes(sti)
    for j in _jar_for(modul):
        try:
            with zipfile.ZipFile(j) as z:
                if sti in z.namelist():
                    return z.read(sti)
        except (OSError, zipfile.BadZipFile):
            continue
    return None


def _maal(raa: bytes, art: str) -> tuple[float, float]:
    """The natural size of a picture, as a browser would find it."""
    if art == "png" and raa[:8] == b"\x89PNG\r\n\x1a\n":
        w, h = struct.unpack(">II", raa[16:24])
        return float(w), float(h)
    if art == "gif" and raa[:3] == b"GIF":
        w, h = struct.unpack("<HH", raa[6:10])
        return float(w), float(h)
    if art == "svg":
        t = raa[:6000].decode("utf-8", "replace")
        m = re.search(r"<svg\b[^>]*>", t, re.S)
        hode = m.group(0) if m else t
        vb = re.search(r'viewBox\s*=\s*"\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)', hode)
        w = re.search(r'\bwidth\s*=\s*"\s*([\d.]+)\s*(px|pt|mm|)\s*"', hode)
        h = re.search(r'\bheight\s*=\s*"\s*([\d.]+)\s*(px|pt|mm|)\s*"', hode)
        if w and h:
            f = {"mm": 96 / 25.4, "pt": 96 / 72}.get(w.group(2), 1.0)
            return float(w.group(1)) * f, float(h.group(1)) * f
        if vb:
            return float(vb.group(1)), float(vb.group(2))
    return 24.0, 24.0


def ressurser(ords: list[str]) -> dict:
    """{ord: {"px": xml} | {"img": data uri, "w", "h"}} for what a page asks for; what is not here is left out."""
    ut: dict[str, dict] = {}
    for o in ords[:3000]:
        m = _MODUL.match(str(o))
        if not m:
            continue
        raa = _bytes(m.group(1), m.group(2))
        if raa is None:
            continue
        art = m.group(2).rsplit(".", 1)[-1].lower()
        if art == "px":
            ut[o] = {"px": raa.decode("utf-8", "replace")}
        elif art in _TYPER:
            w, h = _maal(raa, art)
            ut[o] = {"img": f"data:{_TYPER[art]};base64,{base64.b64encode(raa).decode('ascii')}", "w": round(w, 2), "h": round(h, 2)}
    return ut


def plante(spec: dict, an: dict) -> dict:
    """Every point by its station path, as short as it can be sent: {path: [device, object, description, art, shown description, words, decimals,
    alarm class, how it is logged, what of the two NABU has decided]}, and the folders. The page finds the value by device and object in what NABE has read."""
    import nabo_bog as nb
    import nabu_modul as nm
    import nabu_px as nx
    punkt: dict[str, list] = {}
    mapper: set[str] = set()
    v = nb._valg(spec.get("valg"))
    for s in an["systemer"]:
        for k in s["komp"].values():
            for p in k["punkter"]:
                o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])
                o = o[5:] if o.startswith("slot:") else o
                b = p.get("beskr") or p.get("navn") or ""
                nm_ = nb.vis_tekst(b)
                punkt[o] = [p["enhet"], p.get("obj") or "", b, p["art"]] + ([nm_] if nm_ != b else [])
                if p["art"] != "num" and not p.get("tekst"):          # the text the bog gives it, so the page says the same
                    t = nb.vanlig_tekst("Boolean" if p["art"] == "bool" else "Enum", nm._dec(p["slot"]), b, bool(p.get("alarm")))
                    if t:
                        punkt[o] = (punkt[o] + [""])[:5] + ["|".join(f"{i}={x}" for i, x in t)]
                elif p["art"] != "num":                                # what the list says goes before what the controller says: the bog gets it from there
                    punkt[o] = (punkt[o] + [""])[:5] + [p["tekst"]]
                else:                                                  # and a number has the decimals the bog gives it
                    d = str(p.get("des") or "0")
                    punkt[o] = (punkt[o] + ["", ""])[:6] + [int(d) if d.isdigit() else 0]
                art, r_ = {"num": "Numeric", "bool": "Boolean"}.get(p["art"], "Enum"), p.get("rad")
                if r_ and p["art"] in ("num", "bool", "enum"):
                    ord_ = punkt[o][5] if p["art"] == "enum" and len(punkt[o]) > 5 else ""
                    vei, lo = nb.alarmvei(art, r_, v, nb._tilstander(ord_)), nb.loggslag(art, r_, v)
                    al = str(r_["klasse"]).strip() if vei not in ("", "ingen") else ""
                    if lo == "fast":                                 # in seconds: how far it is between two
                        lo = str(nb._ms(r_["trend"], int(v["loggIntervall"]) * 1000) // 1000)
                    if al or lo:
                        mer = [al, lo, r_["selv"], "|".join("" if x is None else f"{x:g}" for x in nb.grensene(r_, v)) if vei == "grenser" else ""]
                        while not mer[-1]:
                            mer.pop()
                        punkt[o] = (punkt[o] + [""] * 6)[:7] + mer
                m = o.rsplit("/", 1)[0]
                while m and m not in mapper:
                    mapper.add(m)
                    m = m.rsplit("/", 1)[0]
    return {"punkt": punkt, "mapper": sorted(mapper)}


@functools.lru_cache(maxsize=1)
def varianter() -> list[list[str]]:
    """The includes that draw the same part turned another way, in groups: what the page offers to swap between."""
    gr: dict[str, list[str]] = {}
    for f in nk.modul_filer():
        m = re.match(r"(px/[\w]+(?:/TC2)?/include/(pump|valve|sensor|fan|damper|digital)(?:/[\w]+)*)/([\w]+)\.px$", f)
        if not m or re.search(r"table|header|custom|_v\d", f, re.I):
            continue
        n = m.group(3)
        art = "duo" if "duo" in f else "delta" if "delta" in f else "3" if re.search(r"(^|_)3_", n) else "2" if re.search(r"(^|_)2_", n) else "vegg" if re.search(r"wall|vegg", n) else ""
        if "filter" in n or "fan" in n and m.group(2) == "sensor":
            continue
        gr.setdefault(f"{m.group(1)}|{art}|{'d' if 'digital' in f else ''}", []).append(f)
    return [sorted(v) for v in gr.values() if 1 < len(v) <= 16]


@functools.lru_cache(maxsize=1)
def symbolbibliotek() -> list[str]:
    """Every symbol of the module, for the search in the palette: symbols/pump/up_off.svg ..."""
    return sorted(f[8:] for f in nk.modul_filer() if f.startswith("symbols/") and f.endswith(".svg") and "weather/" not in f and "/legend" not in f)


def _innenfra(sist: dict, side: str, sti: str):
    """(the path as the engine knows it, the folder of the page likewise, what writes the part back the way the station has it)."""
    import nabu_modul as nm
    base, kart = getattr((sist.get("tegninger") or {}).get(side), "base", None) or "", sist.get("kart")
    if not kart:
        return sti, base, lambda x: x
    inn: dict[str, str] = {}
    for o in nm.kjente_stier(sist["spec"], sist["an"]):
        inn.setdefault(kart.hjem(o), o)
    vb = inn.get(base, base)
    if sti not in inn:                                            # a sensor of theirs is a folder with the value in it, and the engine knows it as the value
        under = sorted((o for o in inn if o.startswith(sti + "/")), key=lambda o: (o.rsplit("/", 1)[-1] not in ("MV", "PV"), o.count("/"), o))
        sti = under[0] if under else sti
    return inn.get(sti, sti), vb, lambda x: kart.px(x, vb)


def nytt_symbol(sist: dict, side: str, slag: str, sti: str, x: float, y: float) -> list[str]:
    """What the palette puts on the page: one of the kinds in the rule book, or any symbol of the module by its path.
    With a station path it is connected to that component, without one it is the bare symbol and its name."""
    import xml.etree.ElementTree as ET
    import nabu_modul as nm
    import nabu_regler as nr
    import nabu_sentral as ns
    if slag.startswith("symbols/"):
        if slag not in nk.modul_filer():
            return []
        w, h = _maal(nk.modul_bytes(slag) or b"", "svg")
        return [f'<Picture layout="{x - w / 2:.1f},{y - h / 2:.1f},{w:.1f},{h:.1f}" image="module://{nk.modulnavn()}/{slag}" scale="fitRatio"/>']
    if slag not in nr.SLAG:
        return []
    s = nr.SLAG[slag]
    navn = next((n for _, _, ting in nr.PALETT for i, n, _ in ting if i == slag), slag)
    roller, ord_, ut = None, None, lambda x: x
    if sti and sist:
        an, spec = sist["an"], sist["spec"]
        sti, base, ut = _innenfra(sist, side, sti)
        kjent = nm.kjente_stier(spec, an)
        if sti not in kjent:
            return []
        eier = max((q for q in ns.alle_sys(spec, an) if q.base and (sti == q.base or sti.startswith(q.base + "/"))), key=lambda q: len(q.base), default=None)
        plant = eier.plant if eier else nm._Plant(sti.rsplit("/", 1)[0], kjent, "")
        b = ns._Binder(base or sti.rsplit("/", 1)[0], None)
        roller, ord_ = nr.roller_mer(plant, sti, eier.beskr if eier else {}), b.ord
        navn = nm._dec(sti.rsplit("/", 1)[-1])
    return [ut(ET.tostring(e, encoding="unicode")) for e in nr.lag_del(slag, navn, round((x - s.w / 2) / 10) * 10, round((y - s.h / 2) / 10) * 10, roller, sti, ord_)]


def ny_del(sist: dict, side: str, sti: str, x: float, y: float) -> str | None:
    """One component or point of the plant as the element a page would have for it, with its symbol at (x, y)."""
    import xml.etree.ElementTree as ET
    import nabu_inc
    import nabu_modul as nm
    import nabu_sentral as ns
    an, spec = sist["an"], sist["spec"]
    sti, base, ut = _innenfra(sist, side, sti)
    kjent = nm.kjente_stier(spec, an)
    if sti not in kjent:
        return None
    eier = max((s for s in ns.alle_sys(spec, an) if s.base and (sti == s.base or sti.startswith(s.base + "/"))), key=lambda s: len(s.base), default=None)
    plant = eier.plant if eier else nm._Plant(sti.rsplit("/", 1)[0], kjent, "")
    b = ns._Binder(base or sti.rsplit("/", 1)[0], None)
    navn = nm._dec(sti.rsplit("/", 1)[-1]).upper()
    under = any(k.startswith(sti + "/") for k in kjent)
    tekst = eier.beskr if eier else {}
    fil = next((f for m, f in ((r"JP", "pump/inc_O_V.px"), (r"(SB|SC|SD)\d", "valve/inc_2_V_H.px"), (r"JV", "fan/inc_H.px"), (r"(SQ|SK|KA)\d", "damper/duct/inc_hori_O.px"),
                                (r"(RT|RP|RY|RH|RF|RD|RJ|QD|QT)\d", "sensor/inc_O.px")) if re.match(m, navn)), None)
    e = ET.Element("PxInclude", {"layout": f"{x - 45:.1f},{y - 30:.1f},90.0,60.0"})
    if m_ := re.fullmatch(r"KA(INNTAK|AVTREKK)", navn):                          # the program's own damper signals have no number: the word stands there, as on the unit's page
        o = next((k for k in (sti + "/S", sti + "/C") if k in kjent), sti)
        e.attrib.update(layout=f"{x - 30:.1f},{y - 75:.1f},60.0,150.0", ord=f"module://{nk.modulnavn()}/px/freeTag/include/damper/hori_up.px", variables=f"slotPathC=s:|slotPathS=s:{nm._esc_var(b.ord(o))}")
        ET.SubElement(e, "String", {"name": "Tag", "value": "Inntak" if m_[1] == "INNTAK" else "Avtrekk"})
    elif fil:
        w, h = {"sensor": (60, 90), "fan": (90, 100), "damper": (60, 130)}.get(fil.split("/")[0], (90, 60))
        e.set("layout", f"{x - w / 2:.1f},{y - h / 2:.1f},{w}.0,{h}.0")
        nabu_inc.sett(e, fil, plant, sti, b.ord, nk.modulnavn(), tekst)
    elif not under:
        return ut(f'<BoundLabel layout="{x - 60:.1f},{y - 10:.1f},120.0,20.0" font="12.0pt Tahoma" foreground="#404040" halign="left"><BoundLabelBinding ord="{b.ord(sti)}" popupEnabled="false" '
                f'statusEffect="none"><ObjectToString name="text" format="%out.value%"/></BoundLabelBinding><PopupBinding ord="{b.ord(sti)}"/><ToolTipBinding ord="{b.ord(sti)}" toolTip="%displayName%&#10;%description%&#10;%out.value%"/></BoundLabel>')
    else:
        return ut(f'<BoundLabel layout="{x - 60:.1f},{y - 10:.1f},120.0,20.0" text="{nm._dec(sti.rsplit("/", 1)[-1])}" font="bold 12.0pt Tahoma" foreground="#404040" halign="left">'
                f'<PopupBinding ord="{b.ord(sti)}"/></BoundLabel>')
    return ut(ET.tostring(e, encoding="unicode"))
