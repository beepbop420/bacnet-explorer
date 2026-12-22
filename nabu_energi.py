"""NABU: where the heat comes in and where it goes, and the pictures that show it.

Several buildings are often fed from one: the district heating comes into building B, and from its exchanger the heat goes
on to exchangers in A, C and G. The plants draw that as a page of its own, Hovedfordeling, with one column per building.
An energy centre has to branch out from the same place. So the supply is worked out first, from the descriptions (what is
said to be before a district heating exchanger feeds what is said to be before a local one), and the person who knows the
plant can say otherwise.

* hovedfordeling(): the heating template's own page, the columns being the buildings.
* energisentral(): one large canvas. The source stands at the top, a pair of risers runs down from it, and each building
  is a row of its own with its exchanger, main line and circuits, in a dashed frame with its name, as the plants frame
  their technical rooms. Cooling and tap water are rows under them. It is looked at with the station's zoom script.

Everything drawn is the same includes, symbols and lines as on the other pages, on the same ten pixel grid.
"""
from __future__ import annotations

import copy
import re
import xml.etree.ElementTree as ET

import nabu_sentral as ns

RAD = 680.0                 # the height of a building's row
VENSTRE = 720.0             # where a row starts when it is fed from the risers
STIGE = (620.0, 690.0)      # the risers, supply and return


def forsyning(spec: dict, an: dict, deler: list[dict]) -> dict:
    """{"bygg": [names], "kilde": the building the heat comes into or "", "fra": {building: feeding building}}."""
    valg = (spec.get("valg") or {}).get("forsyning") or {}
    varme = [d for d in deler if d["typ"] == "320"]
    navn = [_navn(d) for d in varme]

    def poeng(d: dict) -> int:
        x = d["primar"]
        if not x:
            return 0
        t = x.tekst
        return 4 * ("fjernvarme" in t) + 2 * x.har("JP") + 2 * ("hovedforsyning" in t or "hovedveksler" in t) - 1
    kilde = valg.get("kilde")
    if kilde == "-":
        return {"bygg": navn, "kilde": "", "fra": {}}
    if kilde not in navn:
        best = max(varme, key=poeng, default=None)
        kilde = _navn(best) if best is not None and poeng(best) >= 4 and len(varme) > 1 else ""
    fra = {}
    for d in varme:
        n = _navn(d)
        if kilde and n != kilde and (d["primar"] or (valg.get("fra") or {}).get(n)):
            fra[n] = (valg.get("fra") or {}).get(n) or kilde
    return {"bygg": navn, "kilde": kilde if fra else "", "fra": fra}


def _navn(d: dict) -> str:
    return "/".join(dict.fromkeys([d["pref"]] + d.get("ekstra_pref", [])))


def byggnavn(d: dict) -> str:
    """Bygg C/DE for a letter, the name itself for anything else."""
    n = _navn(d)
    return f"Bygg {n}" if re.fullmatch(r"[A-ZÆØÅ/]{1,5}", n) else n


class _Avgang:
    """A building as a column on the main distribution: its number and name, and the temperatures of what it gets."""

    def __init__(self, d: dict):
        x = d["hoved"] or d["primar"] or d["kurser"][0]
        maal = next((q for q in [d["primar"], *d.get("primar_mer", []), d["hoved"]] if q and (q.har("RT", "4") or q.har("RT", "5"))), x)
        self.nr, self.navn, self.s, self.v = x.nr, f"Varme {byggnavn(d)}", x.s, {}
        self.plant, self.base, self.beskr, self.komp, self.rom, self.tekst = maal.plant, maal.base, maal.beskr, maal.komp, {}, x.tekst
        self._maal, self.hoved, self.bygg = maal, x, byggnavn(d)

    def rolle(self, kode: str) -> str | None:
        return self._maal.rolle(kode) if kode.startswith("RT") else None

    def har(self, pre: str, forste: str | None = None) -> bool:
        return pre == "RT" and self._maal.har(pre, forste)

    def bereder(self) -> bool:
        return False


def _kilde_del(d: dict) -> dict:
    """The part before the buildings: what the source building has before its exchanger, as a main line of its own."""
    p = d["primar"]
    return {"typ": "320", "primar": None, "hoved": p, "kurser": [], "alle": [p, *d.get("primar_mer", [])], "pref": d["pref"], "inn": True}


def sider(spec: dict, an: dict, plan: list[dict], deler: list[dict]) -> list[dict]:
    """The extra pages the supply gives: the main distribution, when one building feeds the others."""
    f = forsyning(spec, an, deler)
    an["_forsyning"] = f
    if not f["kilde"]:
        return []
    varme = [d for d in deler if d["typ"] == "320"]
    rot = next(d for d in varme if _navn(d) == f["kilde"])
    if not rot["primar"]:
        return []
    with_ = sorted((d for d in varme if d is rot or _navn(d) in f["fra"]), key=lambda d: (d["hoved"] or d["primar"] or d["kurser"][0]).nr)
    k = _kilde_del(rot)
    k["kurser"] = [_Avgang(d) for d in with_]
    navn = [_navn(d) for d in with_]
    return [{"deler": [k], "base": rot["primar"].base, "pref": "", "samlet": False, "flere": False, "side": "320/Hovedfordeling.px", "hovedfordeling": True,
             "tittel": f"{rot['primar'].nr} - Hovedfordeling til bygg " + (", ".join(navn[:-1]) + " & " + navn[-1] if len(navn) > 1 else navn[0]), "under": "Hovedfordeling"}]


# --------------------------------------------------------------------------- one canvas for everything
def _lerret_deler(spec: dict, an: dict, sd: dict, b) -> tuple[list[ET.Element], float, float, list[dict]]:
    """(elements, width, height, the parts for the cards and the log) of the energy centre."""
    valg = spec.get("valg") or {}
    f = an.get("_forsyning") or {}
    deler = sd["deler"]
    varme = [d for d in deler if d["typ"] == "320"]
    rot = next((d for d in varme if _navn(d) == f.get("kilde")), None) if f.get("kilde") else None
    ut: list[ET.Element] = []
    bygde: list[dict] = []
    y = 0.0
    bredde = 1300.0
    if rot:
        # the source at the top left, and the risers down from it
        k = ns._bygg_del(_kilde_del(rot), b, valg)
        yt, yr = k["mal"].ytur, k["mal"].yret
        dy = 200.0 - yt
        ut += [_etikett(300, 40, 270, 20, rot["primar"].nr, fet=True), _etikett(300, 60, 270, 30, rot["primar"].navn or "Hovedforsyning")]
        for e in k["elementer"]:
            bx = ns._boks(e)
            if e.tag == "Line" and bx and bx[2] - bx[0] > 300:
                x = STIGE[0] if abs(bx[1] - yt) < 1 else STIGE[1]
                ns._strekk(e, None, x)
            elif e.tag == "Line" and bx and bx[0] == bx[2] and "linearGradient" in e.get("stroke", ""):
                continue                                      # the end cap: here the lines go on down
            if not (e.tag == "WebWidget" or "inc_vegg" in e.get("ord", "")):
                ns._flytt(e, 0, dy)
            ut.append(e)
        bygde.append(k)
        topp = {0: 200.0, 1: 200.0 + (yr - yt)}
        rekke = [rot] + sorted((d for d in varme if d is not rot), key=lambda d: (d["hoved"] or d["primar"] or d["kurser"][0]).nr)
        y = 420.0
        siste = 0.0
        greiner: list[tuple[float, float]] = []
        for d in rekke:
            matet = d is rot or _navn(d) in f.get("fra", {})
            dd = dict(d, primar=None, inn=True, uten_veksler=True) if d is rot else d
            p = ns._bygg_del(dd, b, valg)
            w = _rad(p, ut, y, VENSTRE - 40.0 if matet else 0.0, matet, d, bredde)
            bygde.append(p)
            bredde = max(bredde, w)
            if matet:
                greiner.append((y + p["mal"].ytur, y + p["mal"].yret))
                siste = y
            y += max(RAD, _radhoyde(p))
        # the risers, with a gap where a branch crosses the other line
        tur, retur = ns._farger("320")
        ut.insert(0, ns._linje(STIGE[0], topp[0], STIGE[0], greiner[-1][0], tur))
        yy = topp[1]
        for gt, gr in greiner:
            ut.insert(0, ns._linje(STIGE[1], yy, STIGE[1], gt - 10, retur))
            yy = gt + 10
        ut.insert(0, ns._linje(STIGE[1], yy, STIGE[1], greiner[-1][1], retur))
        pil = bygde[0]["mal"].bilde_prefiks + "arrow/small_red_{}.svg"
        for gt, gr in greiner:
            ut += [_bilde(STIGE[1] + 5, gt - 10, pil.format("right")), _bilde(STIGE[1] + 5, gr - 10, pil.format("left"))]
        rester = [d for d in deler if d["typ"] != "320"]
    else:
        rester = deler
    for d in rester:
        p = ns._bygg_del(d, b, valg)
        if not p:
            continue
        w = _rad(p, ut, y, 0.0, False, d, bredde)
        bygde.append(p)
        bredde = max(bredde, w)
        y += _radhoyde(p) if p.get("bunn") else RAD if p["h"] >= RAD else p["h"] + 40
    # the frames are as wide as the widest row, so they line up
    for e in ut:
        if e.get("nabu") == "ramme":
            del e.attrib["nabu"]
            n = [float(v) for v in e.get("geom").split(",")]
            e.set("geom", f"{n[0]:.1f},{n[1]:.1f},{bredde - n[0] - 20:.1f},{n[3]:.1f}")
    return ut, bredde, y + 20, bygde


def _etikett(x: float, y: float, w: float, h: float, tekst: str, fet: bool = False, farge: str = "#404040") -> ET.Element:
    e = ns._etikett(x, y, w, h, tekst)
    e.set("foreground", farge)
    if fet:
        e.set("font", "bold 12.0pt Tahoma")
    if not fet:
        e.set("valign", "top")
    return e


def _bilde(x: float, y: float, bilde: str) -> ET.Element:
    return ET.Element("Picture", {"layout": f"{x:.1f},{y:.1f},20.0,20.0", "image": bilde, "scale": "fitRatio"})


def _radhoyde(p: dict) -> float:
    """A central with its sources under the lines reaches as far down as they do."""
    return p.get("bunn") or min(RAD, p["h"])


def _rad(p: dict, ut: list[ET.Element], y: float, dx: float, matet: bool, d: dict, bredde: float) -> float:
    """Puts one building's part on the canvas as a row, framed and named. Returns how far right it goes."""
    m = p["mal"]
    navn = {"320": "", "370": "Kjøling ", "330": "Kjøling ", "310": "Tappevann "}[d["typ"]] + byggnavn(d)
    x0 = dx + 20 if matet else 10.0
    ramme = ET.Element("Rect", {"stroke": "silver", "pen": "2.0 [8.0,2.0]", "geom": f"{x0:.1f},{y + 8:.1f},{p['w']:.1f},{_radhoyde(p) - 24:.1f}", "nabu": "ramme"})
    ut.append(ramme)
    ut.append(_etikett(x0 + 16, y + 20, 260, 20, navn.strip(), fet=True, farge="silver"))
    x = d["hoved"] or d["primar"]
    if x and d["typ"] == "320":
        ut += [_etikett(x0 + 90, y + 280, 270, 20, x.nr, fet=True), _etikett(x0 + 90, y + 300, 270, 30, x.navn)]
    for e in p["elementer"]:
        if e.tag == "WebWidget" or "inc_vegg" in e.get("ord", ""):
            if any(q.tag == "WebWidget" for q in ut) or "inc_vegg" in e.get("ord", ""):
                continue
            ut.append(e)
            continue
        bx = ns._boks(e)
        ns._flytt(e, dx, y)
        if matet and e.tag == "Line" and bx and bx[2] - bx[0] > 300 and (abs(bx[1] - m.ytur) < 1 or abs(bx[1] - m.yret) < 1):
            ns._strekk(e, STIGE[0] if abs(bx[1] - m.ytur) < 1 else STIGE[1], None)
        if matet and e.tag == "Picture" and "arrow/simple" in e.get("image", "") and bx and bx[0] < 60:
            continue                                          # the arrows that say "from somewhere else": here it is seen
        ut.append(e)
    return dx + p["w"]


def bygg_side(spec: dict, an: dict, sd: dict, b) -> tuple[str, int, int]:
    """The energy centre's page: (xml, width, height)."""
    elementer, w, h, bygde = _lerret_deler(spec, an, sd, b)
    xml = ns._side(sd, bygde, b, spec, ferdig=(elementer, w, h))
    return xml, int(w), int(h)
