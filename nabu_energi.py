"""NABU: where the heat comes in and where it goes, and the pictures that show it.

Several buildings are often fed from one: the district heating comes into building B, and from its exchanger the heat goes
on to exchangers in A, C and G. The plants draw that as a page of its own, Hovedfordeling, with one column per building.
An energy centre has to branch out from the same place. So the supply is worked out first, from the descriptions (what is
said to be before a district heating exchanger feeds what is said to be before a local one), and the person who knows the
plant can say otherwise.

* hovedfordeling(): the heating template's own page, the columns being the buildings.
* bygg_side(): one large canvas with everything but the ventilation, laid out by nabu_stamme: the line runs through what
  hangs together. What hangs on nothing stands in frames of its own (_hyller). It is looked at with the station's zoom script.

Everything drawn is the same includes, symbols and lines as on the other pages, on the same ten pixel grid.
"""
from __future__ import annotations

import copy
import math
import re
import xml.etree.ElementTree as ET

import nabu_sentral as ns



def forsyning(spec: dict, an: dict, deler: list[dict]) -> dict:
    """{"bygg": [names], "kilde": the building the heat comes into or "", "fra": {building: feeding building}}."""
    valg = (spec.get("valg") or {}).get("forsyning") or {}
    varme = [d for d in deler if d["typ"] == "320"]
    navn = [_navn(d) for d in varme]
    inntak = sum(1 for d in varme if d["primar"])                  # with less than two exchangers there is nothing to ask about

    def poeng(d: dict) -> int:
        x = d["primar"]
        if not x:
            return 0
        t = x.tekst
        return 4 * ("fjernvarme" in t) + 2 * x.har("JP") + 2 * ("hovedforsyning" in t or "hovedveksler" in t) - 1
    kilde = valg.get("kilde")
    if kilde == "-":
        return {"bygg": navn, "kilde": "", "fra": {}, "inntak": inntak}
    if kilde not in navn:
        best = max(varme, key=poeng, default=None)
        kilde = _navn(best) if best is not None and poeng(best) >= 4 and len(varme) > 1 else ""
    fra = {}
    for d in varme:
        n = _navn(d)
        if kilde and n != kilde and (d["primar"] or (valg.get("fra") or {}).get(n)):
            fra[n] = (valg.get("fra") or {}).get(n) or kilde
    return {"bygg": navn, "kilde": kilde if fra else "", "fra": fra, "inntak": inntak}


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
             "tittel": f"{rot['primar'].nr} - Hovedfordeling" + (" til bygg " + (", ".join(navn[:-1]) + " & " + navn[-1] if len(navn) > 1 else navn[0]) if all(re.fullmatch(r"[A-ZÆØÅa-z/]{1,5}\d{0,2}", n) for n in navn) else ""), "under": "Hovedfordeling"}]


# --------------------------------------------------------------------------- one canvas for everything
REKKE = ("350", "370", "330", "320", "310")
SLAG = {"350": "Prosesskjøling", "370": "Kjøling", "330": "Kjøling", "320": "Varme", "310": "Tappevann"}


def _rekke(d: dict) -> tuple:
    x = d["hoved"] or d["primar"] or (d["kurser"] or [None])[0]
    return REKKE.index(d["typ"]), not d.get("kilder"), x.nr if x else ""


def _rammenavn(deler: list[dict]) -> list[str]:
    """320.001 - Varmesentral, 350 - Prosesskjøling, and the building or the controller when two would be called the same."""
    import nabu_hjem
    ut = []
    for d in deler:
        nr = list(dict.fromkeys(x.nr for x in [d["primar"], d["hoved"], *d["kurser"]] if x))
        n = nr[0] if len(nr) == 1 else f"{nr[0]} til {nr[-1]}" if d.get("kursdel") else (d["hoved"].nr if d["hoved"] else d["typ"])
        en = d["kurser"][0] if len(d["kurser"]) == 1 and not d["hoved"] and not d["primar"] else None
        if d.get("kilder") and all(q["slag"] == "torrkjoler" for q in d["kilder"]):
            navn = "Tørrkjølerkurs"                                           # what gets rid of heat is no heating central
        elif d["typ"] == "320" and (d.get("kilder") or d.get("tank")):
            navn = "Varmesentral"
        else:
            navn = d.get("_navn") or (en.navn if en and en.navn and not ns._UTSTYR.match(en.navn) else SLAG[d["typ"]])
        ut.append(f"{n} - {navn}")
    for i, d in enumerate(deler):
        if sum(1 for q in ut if q.split(",")[0] == ut[i]) > 1:
            x = d["hoved"] or d["primar"] or d["kurser"][0]
            e = x.s["enheter"][0] if x.s["enheter"] else ""
            sted = byggnavn(d) if re.match(r"Bygg ", byggnavn(d)) else (f"tavle {t}" if (t := nabu_hjem._tavle(e)) else e.replace("_", " "))
            ut[i] += f", {sted}" if sted else ""
    return ut


def _hyller(par: list[tuple[dict, dict]], ut: list[ET.Element], x0: float, y0: float, hoyde: float) -> tuple[list[dict], float, float]:
    """The parts in frames, left to right and then down, on the shelves that leave the least empty and make the canvas
    about as wide for its height as a screen is. On a shelf the main lines run at one height, the frames are equally tall,
    and what is over is shared between them."""
    if not par:
        return [], x0, y0
    pakker = []
    for (p, d), navn in zip(par, _rammenavn([d for _, d in par])):
        el = [e for e in p["elementer"] if e.tag != "WebWidget" and "inc_vegg" not in e.get("ord", "")]
        bx = [q for e in el if (q := ns._boks(e))]
        x1, x2, t, u = min(q[0] for q in bx), max(q[2] for q in bx), min(q[1] for q in bx), max(q[3] for q in bx)
        linje = p["linje"] if "linje" in p else p["mal"].ytur if p["mal"].kol or d.get("samlesys") else None                     # the template for tap water has no main line to go by
        pakker.append({"p": p, "d": d, "navn": navn, "el": el, "x": x1, "w": max(x2 - x1 + 60, 260.0), "opp": (linje - t) if linje else 0.0, "ned": (u - linje) if linje else u - t, "y": linje if linje else t, "linje": bool(linje)})

    def legg(maks: float, fyll: bool) -> list[list[dict]]:
        hyller, rest = [], list(pakker)
        while rest:                                                           # the next one, and those after it that fit beside it
            l = []
            for q in list(rest):
                if not l or vid(l) + q["w"] + 20 <= maks + 1:
                    l.append(q)
                    rest.remove(q)
                elif not fyll:
                    break
            hyller.append(l)
        return hyller

    def hoy(l: list[dict]) -> float:
        med = [q for q in l if q["linje"]]
        return 80.0 + max([max(q["opp"] for q in med) + max(q["ned"] for q in med) if med else 0.0] + [q["ned"] for q in l if not q["linje"]])

    def vid(l: list[dict]) -> float:
        return sum(q["w"] + 20 for q in l)

    def form(h: list[list[dict]]) -> float:
        b, s = max(map(vid, h)), max(hoyde, sum(hoy(l) + 20 for l in h))
        rekke = [REKKE.index(q["d"]["typ"]) for l in h for q in l]
        ulage = sum(a > b_ for i, a in enumerate(rekke) for b_ in rekke[i + 1:])            # cooling, heating, tap water: in that order
        tomt = 1 - sum(q["w"] * (q["opp"] + q["ned"] + 80) for l in h for q in l) / (b * s)
        strekk = max(1 - vid(l) / b for l in h)                                             # one small frame drawn out over the whole width
        return abs(math.log((b + x0) / (s * 1.9))) + 2 * tomt + 0.5 * strekk + 0.04 * ulage
    kandidater = {round(sum(q["w"] + 20 for q in pakker[i:j]), 1) for i in range(len(pakker)) for j in range(i + 1, len(pakker) + 1)}
    hyller = min((legg(m, fyll) for m in sorted(kandidater) if m >= max(q["w"] for q in pakker) for fyll in (False, True)), key=form)
    bredde, y = max(map(vid, hyller)), y0
    for p in par:                                                             # the zoom script and the outdoor sensor, once
        for e in p[0]["elementer"]:
            if (e.tag == "WebWidget" and not any(q.tag == "WebWidget" for q in ut)) or ("inc_vegg" in e.get("ord", "") and not any("inc_vegg" in q.get("ord", "") for q in ut)):
                ut.append(e)
    for l in hyller:
        x, h, opp, over = x0 + 10.0, hoy(l), max(q["opp"] for q in l), (bredde - vid(l)) / len(l)
        for q in l:
            w = q["w"] + over
            ut.append(ET.Element("Rect", {"stroke": "silver", "pen": "2.0 dash(8.0,2.0)", "geom": f"{x:.1f},{y + 8:.1f},{w:.1f},{h:.1f}"}))
            ut.append(_rammetekst(x + 20, y + 20, w - 40, q["navn"]))
            for e in q["el"]:
                ns._flytt(e, x + 30 - q["x"], y + 58 + (opp if q["linje"] else 0.0) - q["y"])
                ut.append(e)
            x += w + 20
        y += h + 20
    return [q["p"] for q in pakker], x0 + bredde, y


def _etikett(x: float, y: float, w: float, h: float, tekst: str, fet: bool = False, farge: str = "#404040") -> ET.Element:
    e = ns._etikett(x, y, w, h, tekst)
    e.set("foreground", farge)
    if fet:
        e.set("font", "bold 12.0pt Tahoma")
    if not fet:
        e.set("valign", "top")
    return e


def _rammetekst(x: float, y: float, w: float, tekst: str) -> ET.Element:
    """What a frame holds, in its corner."""
    e = _etikett(x, y, w, 24, tekst, fet=True)
    e.set("halign", "left")
    e.set("font", "bold 14.0pt Tahoma")
    return e


def bygg_side(spec: dict, an: dict, sd: dict, b) -> tuple[str, int, int]:
    """The energy centre's page: (xml, width, height)."""
    import nabu_stamme
    elementer, w, h, bygde = nabu_stamme.lerret(spec, an, sd, b)
    xml = ns._side(sd, bygde, b, spec, ferdig=(elementer, w, h))
    return xml, int(w), int(h)
