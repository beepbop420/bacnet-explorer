"""NABU: a whole heating or cooling central in one folder, taken apart.

Some controllers number the circuits (320.031, 320.032), and then every system is one circuit. Others keep the plant in
one system: V320_001 with the heat pumps, the electric boiler, the storage tank, the twin main pumps and every circuit
pump side by side, and only the descriptions tell what is what. Here such a system is divided the way a person reads
it:

* a source is a heat pump, a chiller or a boiler, and it takes the pump and the sensor that mention it;
* what mentions the storage tank belongs to the tank;
* what is called main, or serves the distribution, is the main line;
* every other pump is a circuit, named by the words after the pump, and it takes the valve and sensors with the same
  words or the same number.

The circuits are then drawn like any other circuits. The sources stand below the main lines, supply up and return
down, in the order of their numbers, with the tank between them and the main pump.
"""
from __future__ import annotations

import copy
import re
import xml.etree.ElementTree as ET

import nabu_inc
import nabu_kilder as nk
import nabu_modul as nm
import nabu_regler as nr

_KILDEKODE = re.compile(r"^(IK|IE|IP|IB|IG|IO|EK|VP|KM|LB)\d+")
_KILDEORD = re.compile(r"\b(ik\d{2,3}|ie\d{2,3}|ip\d{2,3}|vp\s?\d|el\.?\s?kjele?|gasskjele?|oljekjele?|varmepumpe \d|t[øo]rrkj[øo]ler)", re.I)
_HOVED = re.compile(r"hovedkurs|hovedvarmekurs|hovedkj[øo]lekurs|hovedstokk|fordelingsstokk|hovedpumpe|felles|main", re.I)
_TANK = re.compile(r"akku|akkumul|buffertank|\bnt\d{3}|lagertank", re.I)
_STOY = re.compile(r"\b(sirk\.?\s?pumpe|sirkulasjonspumpe|pumpe|kurs|driftsignal|alarmsignal|feilsignal|sd-vender|temperatur(f[øo]ler)?|p[åa]drag|posisjon|reg\.?\s?ventil|tur|retur|sekund[æa]rside|prim[æa]rside|varm side|kald side|"
                   r"status|settpunkt|start|stopp|rt\d+|jp\d+|sb\d+|vp|temp|trykk|for|p[åa]|av|\d)\b\.?", re.I)


def _grunn(x, o: str) -> str:
    """The words of a component, its own point first."""
    b = [x.beskr.get(o, "")] + [t for p, t in x.beskr.items() if p.startswith((o + "/", o + "_"))]
    return " ".join(b)


def _ord(t: str) -> set[str]:
    return {w for w in re.findall(r"[a-zæøå]{4,}", _STOY.sub(" ", t.lower()))}


def er_samlet(x) -> bool:
    """Several circuit pumps and no system number of their own to tell them apart."""
    if not x.plant or not x.komp:
        return False
    jp = [c for c in x.komp if re.match(r"JP\d", c)]
    kilder = [c for c in x.komp if re.fullmatch(_KILDEKODE.pattern, c)]
    return len(jp) >= 3 or (len(jp) >= 1 and len(kilder) >= 1) or len(kilder) >= 2


def _pseudo(x, navn: str, deler: dict[str, str]):
    """A circuit of its own: the parts under the names the drawing asks for, the points under the system it is in."""
    k = copy.copy(x)
    k.navn = k.auto_navn = navn
    k.komp = {c: o for c, o in deler.items() if o}
    k.rom = {}
    k.s = dict(x.s, komp={n: q for n, q in x.s["komp"].items() if any(_i(x, q, o) for o in k.komp.values())}, id=f"{x.s['id']}#{navn}")
    k.v = ((getattr(x, "_valg_sys", None) or {}).get(k.s["id"])) or {}
    if k.v.get("navn"):
        k.navn = k.v["navn"]
    return k


def _i(x, q: dict, o: str) -> bool:
    kode = nm._dec(o.rsplit("/", 1)[-1])
    return any(p["sti"].split(".")[-1].startswith(kode) or kode in re.split(r"[._/]", p["sti"]) for p in q["punkter"])


def del_opp(x, valg_sys: dict | None = None) -> dict:
    """{"hoved": pseudo system, "kurser": [...], "kilder": [{kode, o, pumpe, foler, slag, navn}], "tank": {...}}"""
    x._valg_sys = valg_sys or {}
    T = {c: _grunn(x, o) for c, o in x.komp.items()}
    fri = dict(x.komp)
    kilder = []
    for c in sorted(c for c in fri if re.fullmatch(_KILDEKODE.pattern[:-1] if _KILDEKODE.pattern.endswith("$") else _KILDEKODE.pattern, c)):
        r = nr.kjenn(c, T[c].lower())
        slag = "elkjel" if c.startswith(("IE", "EK", "IP", "IB", "IG", "IO")) else "torrkjoler" if c.startswith("LB") or (r and r.id == "torrkjoler") else "kompressor"
        navn = {"IE": "Elkjel", "EK": "Elkjel", "IP": "Gasskjel", "IG": "Gasskjel", "IO": "Oljekjel", "IB": "Biokjel", "LB": "Tørrkjøler"}.get(c[:2]) or ("Kjølemaskin" if r and r.id == "kjolemaskin" else "Varmepumpe")
        kilder.append({"kode": c, "o": fri.pop(c), "slag": slag, "navn": navn, "pumpe": None, "foler": None, "ret": None})
    for q in kilder:
        nor = re.sub(r"\D", "", q["kode"])
        merke = re.compile(rf"\b{q['kode']}\b" + (rf"|\bvp\s?{int(nor)}\b|varmepumpe {int(nor)}\b" if q["slag"] == "kompressor" else r"|el\.?\s?kjel" if q["navn"] == "Elkjel" else r"|gasskjel" if q["navn"] == "Gasskjel" else r"|t[øo]rrkj[øo]ler"), re.I)
        for c in sorted(fri):
            if not merke.search(T[c]):
                continue
            if c.startswith("JP") and not q["pumpe"]:
                q["pumpe"] = fri.pop(c)
            elif c.startswith("RT") and re.search(r"retur", T[c], re.I) and not q["ret"]:
                q["ret"] = fri.pop(c)
            elif c.startswith("RT") and not q["foler"] and x.beskr.get(fri[c]) is not None:
                q["foler"] = fri.pop(c)
    tank = {"foler": [], "tur": None, "ret": None}
    for c in sorted(fri):
        if c.startswith("RT") and _TANK.search(x.beskr.get(fri[c], "")):
            if re.match(r"RT0", c):
                tank["foler"].append(fri.pop(c))
            elif re.search(r"\bretur", T[c], re.I) and not tank["ret"]:
                tank["ret"] = fri.pop(c)
            elif not tank["tur"]:
                tank["tur"] = fri.pop(c)
    if not (tank["foler"] or tank["tur"]):
        tank = None
    hoved: dict[str, str] = {}
    hp = [c for c in sorted(fri) if c.startswith("JP") and _HOVED.search(T[c])]
    if hp:
        hoved["JP401"] = fri.pop(hp[0])
        if len(hp) > 1:
            hoved["JP402"] = fri.pop(hp[1])
    for c in sorted(fri):
        t = x.beskr.get(fri[c], T[c])
        if c.startswith("RT") and _HOVED.search(t) and "ute" not in t.lower():
            k = "RT501" if re.search(r"\bretur", t, re.I) else "RT401"
            if k not in hoved:
                hoved[k] = fri.pop(c)
        elif c.startswith("RP") and "RP401" not in hoved and not re.search(r"elkjel|gass", t, re.I):
            hoved["RP401"] = fri.pop(c)
        elif c.startswith("SB") and _HOVED.search(T[c]) and "SB501" not in hoved:
            hoved["SB501"] = fri.pop(c)
    kurser = []
    # JP501_JP502 beside JP501 and JP502: what the two pumps share. They are one circuit with a twin pump
    par: dict[str, str] = {}
    for c in list(fri):
        m = re.fullmatch(r"(JP\d+)[_/](JP\d+)", c)
        if m and (m.group(1) in fri or m.group(1) in x.komp):
            fri.pop(c)
            if m.group(1) in fri and m.group(2) in fri:
                par[m.group(1)] = m.group(2)
    for c in sorted(c for c in fri if c.startswith("JP")):
        if c not in fri:
            continue
        o = fri.pop(c)
        t = T[c]
        ord_ = _ord(t)
        tvil = par[c] if par.get(c) in fri else next((d for d in sorted(fri) if d.startswith("JP") and _ord(T[d]) == ord_ and ord_), None)
        deler = {"JP401": o}
        if tvil:
            deler["JP402"] = fri.pop(tvil)
        nor = re.sub(r"\D", "", c)[-1:]
        for d in sorted(fri):
            if d.startswith(("RT9", "RP", "RF")):
                continue
            td = x.beskr.get(fri[d]) or T[d]
            felles = ord_ & _ord(td) or {w.lower() for w in re.findall(r"\bIK\d{2,3}\b", t)} & {w.lower() for w in re.findall(r"\bIK\d{2,3}\b", td)}
            likt = re.sub(r"\D", "", d)[-1:] == nor and len(re.sub(r"\D", "", d)) == len(re.sub(r"\D", "", c)) and not _ord(td)
            if not (felles or likt):
                continue
            k = ("RT501" if re.search(r"\bretur", td, re.I) else "RT401") if d.startswith("RT") else "SB501" if d.startswith("SB") else None
            if k and k not in deler:
                deler[k] = fri.pop(d)
        kurser.append(_pseudo(x, _navn(t) or re.sub(r"(?<=\d)_(?=\w*\d)", "/", c), deler))
    # a valve with a curve and no pump of its own serves the circuit that lacks one
    for c in sorted(c for c in fri if c.startswith("SB")):
        k = next((k for k in kurser if "SB501" not in k.komp), None)
        if k and len([q for q in kurser if "SB501" not in q.komp]) == 1 or (k and re.search(r"gulv", k.navn, re.I)):
            k.komp["SB501"] = fri.pop(c)
    h = _pseudo(x, "Hovedkurs", hoved)
    skjulte = [k for k in kurser if k.v.get("rolle") == "skjult"]
    kurser = [k for k in kurser if k not in skjulte]
    kurser.sort(key=lambda k: k.v["rekke"] if isinstance(k.v.get("rekke"), (int, float)) else 500)
    return {"hoved": h, "kurser": kurser, "kilder": kilder, "tank": tank, "rest": fri, "skjulte": skjulte}


def _navn(t: str) -> str:
    """Gulvvarme sekundær, from «Alarmsignal pumpe gulvvarme sekundær»."""
    m = re.search(r"pumpe\s?\d?\s+(?:kurs\s+)?([a-zæøåA-ZÆØÅ][\wæøåÆØÅ ]{2,28}?)(?:\s+(?:driftsignal|alarmsignal|feilsignal|sd-vender|pumpe|settpunkt)|\s*$|,|\()", t, re.I)
    n = (m.group(1) if m else "").strip()
    n = re.sub(r"\s+(pumpe|sirk|p\b).*$", "", n, flags=re.I)
    ik = re.search(r"\b(IK\d{2,3})\b", t)
    if ik:
        return f"Varmepumpe {ik.group(1)}"
    if re.match(r"(?:[A-B][. ]|start|drift|feil|auto|alarm|signal)", n, re.I):                   # what the signal is, not what the circuit is for
        return ""
    if n.lower().endswith("kurs"):
        return n[:1].upper() + n[1:]
    return (n[:1].upper() + n[1:] + {"ventilasjon": "skurs", "radiator": "kurs", "gulvvarme": "kurs", "takvarme": "kurs"}.get(n.lower(), "")) if n else ""


# --------------------------------------------------------------------------- the drawing of the sources
KOL = 150.0


def kildedel(d: dict, b, ytur: float, yret: float, farger: tuple[str, str]) -> tuple[list[ET.Element], float, float]:
    """(elements, how far right they reach, how far down) for the sources and the tank, from x = 40."""
    x_ = d["hoved"]
    ut: list[ET.Element] = []
    tur, ret = farger

    def linje(x1, y1, x2, y2, f):
        ut.append(ET.Element("Line", {"stroke": f, "pen": "3.0 capRound joinRound", "geom": f"{x1:.1f},{y1:.1f} {x2:.1f},{y2:.1f}"}))

    def inc(fil, x, y, w, h, o):
        b.funnet.add(o)
        e = ET.Element("PxInclude", {"layout": f"{x:.1f},{y:.1f},{w:.1f},{h:.1f}"})
        ut.append(nabu_inc.sett(e, fil, x_.plant, o, b.ord, nk.modulnavn(), x_.beskr))
    x, bunn = 70.0, yret + 250
    if d["kilder"] and d["kilder"][0]["foler"]:
        x += 20                                                       # room for the name of the first sensor
    d["start"] = x + 20
    # what they are, on one line under them all: under the value of a boiler where there is one, and its warning that it is not in auto
    ynavn = yret + (306 if any(q["slag"] not in ("kompressor", "torrkjoler") for q in d["kilder"]) else 294 if any(q["slag"] == "torrkjoler" for q in d["kilder"]) else 274)
    for q in d["kilder"]:
        xt, xr = x + 20, x + 70                                       # supply up on the left, return down on the right
        if q["slag"] == "elkjel":                                      # the boiler is narrower than the space between the pipes: they turn into it
            for x1, x2, f in ((xt, x + 28, tur), (xr, x + 62, ret)):
                linje(x1, yret + 197, x2, yret + 197, f)
        ned = yret + (197 if q["slag"] == "elkjel" else 200)
        linje(xt, ned, xt, yret + 10, tur)
        linje(xt, yret - 10, xt, ytur, tur)
        linje(xr, yret, xr, ned, ret)
        r = nr.roller_mer(x_.plant, q["o"], x_.beskr)
        if q["slag"] == "kompressor" and not {"S", "D"} & set(r) and (fjern := nabu_inc.annet_sted(x_.plant, q["o"])):
            r = {**nabu_inc._roller_av(fjern, q["o"], x_.beskr), **r}
        b.funnet.update(p for p in r.values())
        if q["slag"] == "kompressor":
            ut += nr.lag_del("kompressor", q["kode"], x + 10, yret + 172, r, q["o"] if q["o"] in x_.plant.kjent else r.get("S") or r.get("A") or q["o"], b.ord)
            ut.append(_tekst(x - 25, ynavn, 140, q["navn"]))
        elif q["slag"] == "torrkjoler":
            deler = nr.lag_del("torrkjoler", q["kode"], x, yret + 162, r, r.get("C") or r.get("S") or q["o"], b.ord)
            for e in deler:
                if e.get("text") == q["kode"]:                         # the pipes come in where the name would stand: under the cooler instead
                    e.set("layout", f"{x - 25:.1f},{ynavn - 18:.1f},140.0,20.0")
                    e.set("halign", "center")
            ut += deler
            ut.append(_tekst(x - 25, ynavn, 140, q["navn"]))
        else:
            ut += nr.lag_del("elkjel", q["kode"], x + 10, yret + 160, r, q["o"], b.ord)
            if q["navn"] != "Elkjel" and ut[-1].tag == "PxInclude" and (kjel := nk.modul_fil("px/freeTag/include/coil/el_boiler.px")):
                # the module has a boiler for electricity only: the same with the plain boiler in it goes along for the others
                d.setdefault("ekstra", {})["Include/boiler.px"] = re.sub(r"coil/heat_electric(_on)?\.svg", "coil/heat.svg", kjel)
                ut[-1].set("ord", "file:^@MAPPE@/Include/boiler.px")
            ut.append(_tekst(x - 25, ynavn, 140, q["navn"]))
        if q["pumpe"]:
            inc("pump/inc_O_V.px", xt - 70, yret + 95, 90, 60, q["pumpe"])
        if q["foler"]:
            inc("sensor/inc_V.px", xt - 90, yret + 30, 90, 60, q["foler"])
        if q["ret"]:
            inc("sensor/inc_H.px", xr, yret + 30, 90, 60, q["ret"])
        x += KOL + (80 if q["ret"] else 0)
        bunn = max(bunn, ynavn + 26)
    # the tank stands across both lines, its sensors beside it from the top down
    if d.get("tank"):
        t = d["tank"]
        ut.append(ET.Element("Picture", {"layout": f"{x + 20:.1f},{ytur - 40:.1f},80.0,{yret - ytur + 80:.1f}", "image": f"module://{nk.modulnavn()}/symbols/tank/horizontal_rounded.svg", "scale": "fit"}))
        ut.append(_tekst(x + 5, ytur - 62, 110, next((m.group(0) for p in t["foler"] if (m := re.search(r"\bNT\d{3}", x_.beskr.get(p, "")))), "Akk.tank"), True))
        # the names stand between the pipes and outside them, never on them
        n = len(t["foler"])
        midt = [14 + 32 * i / max(1, n - 3) for i in range(n - 2)] if n > 3 else [28][: max(0, n - 2)]
        hoyder = ([-46] + midt + [yret - ytur + 14] if n > 1 else [28]) if n <= 6 else [-46 + i * (yret - ytur + 60) / (n - 1) for i in range(n)]
        for y_, o in zip(hoyder, reversed(t["foler"])):
            inc("sensor/inc_free_H.px", x + 105, ytur + y_ - 24, 100, 60, o)
        if t["tur"]:
            inc("sensor/inc_O.px", x - 45, ytur - 90, 60, 90, t["tur"])
        if t["ret"]:
            inc("sensor/inc_N.px", x - 45, yret, 60, 90, t["ret"])
        x += 210 if t["foler"] else 130
    return ut, x, bunn


def _tekst(x: float, y: float, w: float, t: str, fet: bool = False) -> ET.Element:
    return ET.Element("BoundLabel", {"layout": f"{x:.1f},{y:.1f},{w:.1f},20.0", "text": t, "font": ("bold " if fet else "") + "12.0pt Tahoma", "foreground": "#404040"})


def hoveddel(d: dict, b, ytur: float, yret: float, x: float) -> tuple[list[ET.Element], float]:
    """The main line after the sources: its sensors, pressure and pump, where the plants have them."""
    h, ut = d["hoved"], []

    def inc(fil, xx, y, w, hh, o):
        b.funnet.add(o)
        e = ET.Element("PxInclude", {"layout": f"{xx:.1f},{y:.1f},{w:.1f},{hh:.1f}"})
        ut.append(nabu_inc.sett(e, fil, h.plant, o, b.ord, nk.modulnavn(), h.beskr))
    if h.komp.get("RT401"):
        inc("sensor/inc_O.px", x + 10, ytur - 90, 60, 90, h.komp["RT401"])
    if h.komp.get("RT501"):
        inc("sensor/inc_N.px", x + 10, yret, 60, 90, h.komp["RT501"])
    if h.komp.get("RP401"):
        inc("sensor/inc_O.px", x + 65, ytur - 90, 60, 90, h.komp["RP401"])
    jp = [h.komp[k] for k in ("JP401", "JP402") if h.komp.get(k)]
    if len(jp) == 2:
        ut.append(ET.Element("Rect", {"stroke": "orangeRed" if d["typ"] == "320" else "dodgerBlue", "pen": "3.0", "geom": f"{x + 145:.1f},{ytur - 40:.1f},70.0,40.0"}))
        inc("pump/inc_H_O.px", x + 150, ytur - 100, 60, 80, jp[0])
        inc("pump/inc_H_N.px", x + 150, ytur - 20, 60, 80, jp[1])
        x += 40
    elif jp:
        inc("pump/inc_H_O.px", x + 130, ytur - 60, 60, 80, jp[0])
    if h.komp.get("SB501"):
        inc("valve/inc_2_H_N.px", x + 130, yret - 20, 60, 90, h.komp["SB501"])
    return ut, x + 200
