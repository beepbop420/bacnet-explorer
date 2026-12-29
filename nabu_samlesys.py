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
import nabu_maskin
import nabu_modul as nm
import nabu_regler as nr

_KILDEKODE = re.compile(r"^(IK|IE|IP|IB|IG|IO|EK|VP|KM|LB)\d+")
_KILDEORD = re.compile(r"\b(ik\d{2,3}|ie\d{2,3}|ip\d{2,3}|vp\s?\d|el\.?\s?kjele?|gasskjele?|oljekjele?|varmepumpe \d|t[øo]rrkj[øo]ler)", re.I)
_HOVED = re.compile(r"hovedkurs|hovedvarmekurs|hovedkj[øo]lekurs|hovedstokk|fordelingsstokk|hovedpumpe|felles|main", re.I)
_KJEL = ((r"el\.?\s?kjel", "Elkjel"), (r"oljekjel", "Oljekjel"), (r"gasskjel", "Gasskjel"), (r"biokjel|flisfyr|pellets", "Biokjel"))
_PRIMAR = re.compile(r"prim[æa]r|fjernvarme|n[æa]rvarme|f[øo]r (hoved)?veksler", re.I)
_TANK = re.compile(r"akku|akkumul|buffertank|\bnt\d{3}|lagertank", re.I)
_STOY = re.compile(r"\b(sirk\.?\s?pumpe|sirkulasjonspumpe|pumpe|kurs|driftsignal|alarmsignal|feilsignal|sd-vender|temperatur(f[øo]ler)?|p[åa]drag|posisjon|reg\.?\s?ventil|tur|retur|sekund[æa]rside|prim[æa]rside|varm side|kald side|"
                   r"status|settpunkt|start|stopp|rt\d+|jp\d+|sb\d+|vp|temp|trykk|for|p[åa]|av|\d)\b\.?", re.I)


def _grunn(x, o: str) -> str:
    """The words of a component, its own point first."""
    b = [x.beskr.get(o, "")] + [t for p, t in x.beskr.items() if p.startswith((o + "/", o + "_"))]
    return " ".join(b)


def _ord(t: str) -> set[str]:
    return {w for w in re.findall(r"[a-zæøå]{4,}", _STOY.sub(" ", t.lower()))}


def _samme(a: str, b: str) -> bool:
    """Two pumps for the same thing: pump 1 and 2 of the main circuit are, those for radiators east and radiators south are not."""
    def rest(t):
        t = re.sub(r"pumpe\s?\d\b|\bjp_?\d+\w?\b", "pumpe", t.lower())
        return set(re.findall(r"[a-zæøå]+|\d+", re.sub(r"\b(sirk\w*|sirkulasjonspumpe|pumpe|kurs|\w*signal|sd-vender|for|p[åa]|av)\b\.?", " ", t)))
    ra, rb = rest(a), rest(b)
    return bool(_ord(a)) and ra == rb


def er_samlet(x) -> bool:
    """Several circuit pumps and no system number of their own to tell them apart."""
    if not x.plant or not x.komp:
        return False
    jp = [c for c in x.komp if re.match(r"JP\d", c)]
    kilder = [c for c in x.komp if re.fullmatch(_KILDEKODE.pattern, c)]
    if len(jp) >= 3 or (len(jp) >= 1 and len(kilder) >= 1) or len(kilder) >= 2:
        return True
    # the valve of the exchanger from the street and the pump of a circuit, all in one number
    T = {c: _grunn(x, o) for c, o in x.komp.items() if c.startswith(("JP", "SB"))}
    return any(c.startswith("SB") and _PRIMAR.search(t) for c, t in T.items()) and any(c.startswith("SB") and not _PRIMAR.search(t) for c, t in T.items()) and any(c.startswith("JP") and not _PRIMAR.search(t) for c, t in T.items())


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
        # what the points call it goes before what the letters usually mean
        sagt = next((n for m_, n in _KJEL if slag == "elkjel" and re.search(m_, T[c], re.I)), None)
        navn = sagt or {"IE": "Elkjel", "EK": "Elkjel", "IP": "Gasskjel", "IG": "Gasskjel", "IO": "Oljekjel", "IB": "Biokjel", "LB": "Tørrkjøler"}.get(c[:2]) or ("Kjølemaskin" if r and r.id == "kjolemaskin" else "Varmepumpe")
        kilder.append({"kode": c, "o": fri.pop(c), "slag": slag, "navn": navn, "pumpe": None, "foler": None, "ret": None, "ventil": None})
    for q in kilder:
        nor = re.sub(r"\D", "", q["kode"])
        ordet = {"Elkjel": r"el\.?\s?kjel", "Gasskjel": r"gasskjel", "Oljekjel": r"oljekjel", "Biokjel": r"biokjel|flisfyr|pellets", "Tørrkjøler": r"t[øo]rrkj[øo]ler"}.get(q["navn"])
        merke = re.compile(rf"\b{q['kode']}\b" + (rf"|\bvp\s?{int(nor)}\b|varmepumpe {int(nor)}\b" if q["slag"] == "kompressor" else rf"|{ordet}" if ordet else ""), re.I)
        for c in sorted(fri):
            # a sensor is where its own words say, not where the setpoints under it are used
            if not merke.search((x.beskr.get(fri[c]) if c.startswith("RT") else "") or T[c]):
                continue
            if c.startswith("JP") and not q["pumpe"]:
                q["pumpe"] = fri.pop(c)
            elif c.startswith("RT") and re.search(r"retur", T[c], re.I) and not q["ret"]:
                q["ret"] = fri.pop(c)
            elif c.startswith("RT") and not q["foler"] and x.beskr.get(fri[c]) is not None:
                q["foler"] = fri.pop(c)
        # of two valves the one with the number of the pump is the one on the pipe
        sb = sorted((c for c in fri if c.startswith("SB") and q["slag"] in ("elkjel", "torrkjoler") and merke.search(T[c]) and not _PRIMAR.search(T[c])), key=lambda c: (not q["pumpe"] or q["pumpe"].rsplit("/", 1)[-1][-2:] != c[-2:], c))
        if sb:
            q["ventil"] = fri.pop(sb[0])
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
    else:
        # between the two pipes, or on one of them. No point says which
        sagt = re.search(r"tank\w* (?:p[åa]|i) (tur|retur)", " ".join(T.values()), re.I)
        hvor = x.v.get("tank") if x.v.get("tank") in ("mellom", "tur", "retur") else ""
        tank |= {"hvor": hvor or (sagt[1].lower() if sagt else "mellom"), "sikker": bool(hvor or sagt)}
    hoved: dict[str, str] = {}
    # what is said to be after the tank stands after the tank
    for c in sorted(fri):
        if c.startswith("RT") and re.search(r"etter akk|etter tank|ut av tank", x.beskr.get(fri[c], ""), re.I):
            hoved["RT402"] = fri.pop(c)
            break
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
        elif c.startswith("RP") and (k := "RP501" if c.startswith("RP5") else "RP401") not in hoved and not re.search(r"elkjel|gass", t, re.I):
            hoved[k] = fri.pop(c)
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
        tvil = par[c] if par.get(c) in fri else next((d for d in sorted(fri) if d.startswith("JP") and _ord(T[d]) == ord_ and _samme(t, T[d])), None)
        deler = {"JP401": o}
        if tvil:
            deler["JP402"] = fri.pop(tvil)
        siffer = re.sub(r"\D", "", c)
        kand: dict[str, list[tuple[float, str]]] = {}
        for d in sorted(fri):
            k = "RT" if d.startswith("RT") and not d.startswith("RT9") else "SB501" if d.startswith("SB") else "OE501" if d.startswith("OE") else None
            if not k:
                continue
            td = x.beskr.get(fri[d]) or T[d]
            od, sd = _ord(td), re.sub(r"\D", "", d)
            felles = ord_ & od or {w.lower() for w in re.findall(r"\bIK\d{2,3}\b", t)} & {w.lower() for w in re.findall(r"\bIK\d{2,3}\b", td)}
            likt = sd[-1:] == siffer[-1:] and len(sd) == len(siffer)
            if felles or (likt and not od):
                # the one with the most words in common is the one, and the number settles it between equals
                k = ("RT501" if re.search(r"\bretur", td, re.I) else "RT401") if k == "RT" else k
                kand.setdefault(k, []).append((-len(felles) / max(1, len(ord_ | od)) - 0.3 * (sd[1:] == siffer[1:]), d))
        for k, l in kand.items():
            deler[k] = fri.pop(min(l)[1])
        kurser.append(_pseudo(x, _navn(t) or _felles_navn(x, o) or re.sub(r"(?<=\d)_(?=\w*\d)", "/", c), deler))
    # what stands before the exchanger, on the pipes from the street
    primar: dict[str, str] = {}
    for c in sorted(fri):
        if (m := re.match(r"(RT|SB|OE)(\d)", c)) and _PRIMAR.search(x.beskr.get(fri[c]) or T[c]) and (k := f"{m[1]}501" if m[1] != "RT" else f"RT{m[2]}01") not in primar:
            primar[k] = fri.pop(c)
    # with several exchangers, the sensor that goes with the valve is the one that names the same exchanger
    if (lv := re.search(r"\bLV\d{3}\b", T.get(next((c for c, o in x.komp.items() if o == primar.get("SB501")), ""), ""))):
        for n, w in (("4", r"\btur"), ("5", r"\bretur")):
            c = next((c for c in sorted(x.komp) if c.startswith("RT") and (c in fri or x.komp[c] == primar.get(f"RT{n}01")) and lv[0] in T[c] and re.search(w, T[c], re.I)), None)
            if primar.get(f"RT{n}01") and (not c or x.komp[c] != primar[f"RT{n}01"]):
                g = primar.pop(f"RT{n}01")
                fri[next(k for k, o in x.komp.items() if o == g)] = g
            if c and c in fri:
                primar[f"RT{n}01"] = fri.pop(c)
    kurser += _uten_pumpe(x, fri, T)
    # a valve with a curve and no pump of its own serves the circuit that lacks one
    for c in sorted(c for c in fri if c.startswith("SB")):
        k = next((k for k in kurser if "SB501" not in k.komp), None)
        if k and len([q for q in kurser if "SB501" not in q.komp]) == 1 or (k and re.search(r"gulv", k.navn, re.I)):
            k.komp["SB501"] = fri.pop(c)
    for c in sorted(fri):
        if re.fullmatch(r"RT[45]01", c) and c not in hoved and not re.search(r"kurs\b|batteri|radiator|gulv|\bute|\brom\b|kjel", x.beskr.get(fri[c]) or T[c], re.I):       # the first supply and return, that no circuit has asked for
            hoved[c] = fri.pop(c)
        elif c.startswith("RD") and _HOVED.search(x.beskr.get(fri[c]) or T[c]) and "RD401" not in hoved:
            hoved["RD401"] = fri.pop(c)
    # the meter of the whole: said to be the main one, or numbered first and said to be nothing in particular
    if not primar.get("OE501"):
        oe = [c for c in sorted(fri) if c.startswith("OE")]
        c = next((c for c in oe if _HOVED.search(T[c])), None) or next((c for c in oe if re.fullmatch(r"OE[045]01", c) and not re.search(r"\w+kurs\b|kjel|varmepumpe|br[øo]nn", T[c], re.I)), None)
        if c:
            hoved["OE501"] = fri.pop(c)
    h = _pseudo(x, "Hovedkurs", hoved)
    skjulte = [k for k in kurser if k.v.get("rolle") == "skjult"]
    kurser = [k for k in kurser if k not in skjulte]
    kurser.sort(key=lambda k: k.v["rekke"] if isinstance(k.v.get("rekke"), (int, float)) else 500)
    return {"hoved": h, "kurser": kurser, "kilder": kilder, "tank": tank, "rest": fri, "skjulte": skjulte, "fra_gata": primar}


_FYLL = re.compile(r"^(sirk\w*\.?|pumpe\w*\.?|\w*pumpe|temp\w*\.?|tur|retur|f[øo]ler|reg\w*\.?|ventil(en|er|p[åa]drag|posisjon)?|p[åa]drag|posisjon|kalkulert|settpunkt|for|til|p[åa]|av|\d|[A-ZÆØÅ]{2}_?\d+\w?|[-–|:,.]+)$", re.I)


def _felles_navn(x, *deler: str) -> str:
    """Radiatorkurs nord, from what «Sirkp. radiatorkurs nord - Start» and «Sirkp. radiatorkurs nord - Feil» have in common."""
    l = [re.findall(r"[\wæøåÆØÅ./-]*\w\.?", t) for o in deler for p, t in x.beskr.items() if p == o or p.startswith((o + "/", o + "_")) if t]
    if len(l) < 2:
        return ""
    best: list[str] = []
    kort = min(l, key=len)
    for i in range(len(kort)):
        for j in range(len(kort), i + len(best), -1):
            bit = [w.lower() for w in kort[i:j]]
            if all(any([w.lower() for w in q[a:a + len(bit)]] == bit for a in range(len(q) - len(bit) + 1)) for q in l):
                best = kort[i:j]
                break
    while best and _FYLL.match(best[0]):
        best = best[1:]
    while best and _FYLL.match(best[-1]) and not (best[-1].isdigit() and len(best) > 1 and re.fullmatch(r"plan|etg\w*\.?|bygg|fl[øo]y|sone|del|hus|blokk|kurs|\w*kurs", best[-2], re.I)):
        best = best[:-1]
    n = " ".join(best).strip(" -.,")
    if n.lower() == "kurs":
        return "Varmekurs" if x.nr.startswith("32") else "Kjølekurs"
    return n[:1].upper() + n[1:] if len(n) > 3 and re.search(r"[a-zæøå]{4}", n, re.I) and not _HOVED.search(n) else ""


def _uten_pumpe(x, fri: dict[str, str], T: dict[str, str]) -> list:
    """The circuits that have sensors and a valve and no pump: the parts with the same number and the same words."""
    ut, grupper = [], {}
    for c in sorted(fri):
        if m := re.match(r"(RT|SB)([45])(\d+)$", c):
            grupper.setdefault(m[3], []).append(c)
    for nr_, l in grupper.items():
        deler: dict[str, str] = {}
        for c in l:
            deler.setdefault("SB501" if c.startswith("SB") else "RT501" if c.startswith("RT5") else "RT401", c)
        ordene = [_ord(x.beskr.get(fri[c]) or T[c]) for c in deler.values()]
        if len(deler) < 2 or not set.intersection(*ordene):
            continue
        navn = _felles_navn(x, *(fri[c] for c in deler.values()))
        if navn and re.search(r"kurs|varme|kj[øo]l|ventilasjon|radiator|batteri|aerotemper|fancoil|sn[øo]smelt", navn, re.I):
            ut.append(_pseudo(x, navn, {k: fri.pop(c) for k, c in deler.items()}))
    return ut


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


def bredde(q: dict) -> float:
    """How much room one source takes along the line: more where something hangs on its return."""
    return KOL + (80 if q["ret"] or q.get("inn") or q.get("ventil") or q["pumpe"] and re.match(r"JP5\d\d", nm._dec(q["pumpe"].rsplit("/", 1)[-1])) else 0)


def har_foler(q: dict) -> bool:
    """Whether the supply of a source has a sensor, whose name takes room to the left of it."""
    return bool(q["foler"] or q.get("ut"))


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

    def pil(x, y, retn):
        return ET.Element("Picture", {"layout": f"{x - 10:.1f},{y - 10:.1f},20.0,20.0", "image": f"module://{nk.modulnavn()}/symbols/arrow/small_{'red' if d['typ'] == '320' else 'blue'}_{retn}.svg", "scale": "fitRatio"})
    x, bunn = 70.0, yret + 250
    if d["kilder"] and har_foler(d["kilder"][0]):
        x += 20                                                       # room for the name of the first sensor
    d["start"] = x + 20
    # what they are, on one line under them all: under the value of a boiler where there is one, and its warning that it is not in auto
    ynavn = yret + (306 if any(q["slag"] not in ("kompressor", "torrkjoler") for q in d["kilder"]) else 294 if any(q["slag"] == "torrkjoler" for q in d["kilder"]) else 274)
    for q in d["kilder"]:
        xt, xr = x + 20, x + 70                                       # supply up on the left, return down on the right
        dumper = q["slag"] == "torrkjoler" and d["typ"] == "320"      # a cooler on a heating line is given what is left over: down on the left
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
        if q.get("maskin") and (el := nabu_maskin.symbol(q, x + 10, yret + 172, b.ord, d.setdefault("ekstra", {}))):
            ut += [*el, _tekst(x - 25, ynavn, 140, q["navn"])]
        elif q["slag"] == "kompressor":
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
        # JP5xx is a pump in the return, and there the water runs the other way
        i_retur = bool(q["pumpe"] and re.match(r"JP5\d\d", nm._dec(q["pumpe"].rsplit("/", 1)[-1])) and not q.get("ventil"))
        if i_retur:
            inc("pump/inc_O_H.px" if dumper else "pump/inc_N_H.px", xr - 20, yret + 95, 90, 60, q["pumpe"])
        if q["pumpe"] and not i_retur:
            inc("pump/inc_N_V.px" if dumper else "pump/inc_O_V.px", xt - 70, yret + 95, 90, 60, q["pumpe"])
        else:
            ut.append(pil(xt, yret + 125, "down" if dumper else "up"))
        if q["foler"]:
            inc("sensor/inc_V.px", xt - 90, yret + 30, 90, 60, q["foler"])
        elif q.get("ut"):
            ut += nabu_maskin.vannfoler(q["ut"], xt - 90, yret + 30, "ut", b.ord, d.setdefault("ekstra", {}))
        if q["ret"]:
            inc("sensor/inc_H.px", xr, yret + 30, 90, 60, q["ret"])
        elif q.get("inn"):
            ut += nabu_maskin.vannfoler(q["inn"], xr, yret + 30, "inn", b.ord, d.setdefault("ekstra", {}))
        if q.get("ventil"):
            inc("valve/inc_2_V_H.px", xr - 20, yret + 95, 90, 60, q["ventil"])
        elif not i_retur:
            ut.append(pil(xr, yret + 125, "up" if dumper else "down"))
        x += bredde(q)
        bunn = max(bunn, ynavn + 26)
    # the tank stands across both lines, its sensors beside it from the top down
    if d.get("tank"):
        t = d["tank"]
        # the sensors touch the tank and keep off the two pipes. More than four of them, and the tank grows down for the rest.
        # A tank between the pipes stands across both. One in the supply or in the return stands on that one alone
        n, hvor = len(t["foler"]), t.get("hvor") or "mellom"
        mer = max(0, n - 4) * (34.0 if hvor == "mellom" else 28.0)
        topp, bunn_ = {"mellom": (ytur - 40, yret + 40 + mer), "tur": (ytur - 125 - mer, ytur + 25), "retur": (yret - 25, yret + 125 + mer)}[hvor]
        ut.append(ET.Element("Picture", {"layout": f"{x + 20:.1f},{topp:.1f},80.0,{bunn_ - topp:.1f}", "image": f"module://{nk.modulnavn()}/symbols/tank/horizontal_rounded.svg", "scale": "fit"}))
        ut.append(_tekst(x + 5, topp - 22 if hvor != "retur" else bunn_ + 2, 110, next((m.group(0) for p in t["foler"] if (m := re.search(r"\bNT\d{3}", x_.beskr.get(p, "")))), "Akk.tank"), True))
        if hvor == "mellom":
            hoyder = {0: [], 1: [ytur + 35], 2: [ytur + 20, ytur + 50], 3: [ytur - 24, ytur + 35, ytur + 94]}.get(n) or [ytur + q for q in (-24, 20, 50, *(94 + 34 * i for i in range(n - 3)))]
        else:                                                       # clear of the one pipe it stands on
            hoyder = [(topp + 16 if hvor == "tur" else yret + 26) + 28 * i for i in range(n)]
        for y_, o in zip(hoyder, reversed(t["foler"])):
            inc("sensor/inc_H.px", x + 98, y_ - 30, 90, 60, o)
        d["tankbunn"] = bunn_ + 24
        bunn = max(bunn, bunn_ + 24)
        if t["tur"]:
            inc("sensor/inc_O.px", x - 45, ytur - 90, 60, 90, t["tur"])
        if t["ret"]:
            inc("sensor/inc_N.px", x - 45, yret, 60, 90, t["ret"])
        x += 210 if t["foler"] else 130
    return ut, x, bunn


def _tekst(x: float, y: float, w: float, t: str, fet: bool = False) -> ET.Element:
    return ET.Element("BoundLabel", {"layout": f"{x:.1f},{y:.1f},{w:.1f},20.0", "text": t, "font": ("bold " if fet else "") + "12.0pt Tahoma", "foreground": "#404040"})


def maaler(x, o: str, b, slag: str, px: float, py: float) -> list[ET.Element]:
    """An energy meter across the two pipes, with what it measures."""
    r = nr.roller_mer(x.plant, o, x.beskr)
    if not r or not nk.modul_fil("px/" + nr.SLAG[slag].px):
        return []
    b.funnet.update([o, *r.values()])
    return nr.lag_del(slag, nm._dec(o.rsplit("/", 1)[-1]), px, py, r, o, b.ord)


def gatedel(d: dict, b, ytur: float, yret: float) -> tuple[list[ET.Element], float]:
    """What comes in from the street, from x = 0: the arrows, the sensors, the meter and the valve in the return, and the
    exchanger. (elements, how wide)"""
    gata, x_, modul = d.get("fra_gata") or {}, d["hoved"], nk.modulnavn()
    ut = [ET.Element("Picture", {"layout": f"0.0,{y - 10:.1f},20.0,20.0", "image": f"module://{modul}/symbols/arrow/simple_{r}_black.svg", "scale": "fitRatio"}) for r, y in (("right", ytur), ("left", yret))]

    def inc(fil, x, y, o):
        b.funnet.add(o)
        ut.append(nabu_inc.sett(ET.Element("PxInclude", {"layout": f"{x:.1f},{y:.1f},60.0,90.0"}), fil, x_.plant, o, b.ord, modul, x_.beskr))
    x = 25.0
    if gata.get("RT401"):
        inc("sensor/inc_O.px", x, ytur - 90, gata["RT401"])
    if gata.get("RT501"):
        inc("sensor/inc_N.px", x, yret, gata["RT501"])
    x += 55 if gata.get("RT401") or gata.get("RT501") else 0
    if gata.get("OE501") and (el := maaler(x_, gata["OE501"], b, "energimaler_r", x, ytur - 50)):
        ut += el
        x += 130
    if gata.get("SB501"):
        inc("valve/inc_2_H_N.px", x + 5, yret - 20, gata["SB501"])
        x += 60
    x += 20
    ut += [ET.Element("Picture", {"layout": f"{x:.1f},{ytur - 20:.1f},60.0,{yret - ytur + 40:.1f}", "image": f"module://{modul}/symbols/heat/exchanger_horizontal.svg", "scale": "fitRatio"}), _tekst(x - 40, ytur - 44, 140, "Fjernvarme")]
    return ut, x + 60


def hoveddel(d: dict, b, ytur: float, yret: float, x: float) -> tuple[list[ET.Element], float]:
    """The main line after the sources: its sensors, pressure and pump, where the plants have them."""
    h, ut = d["hoved"], []

    def inc(fil, xx, y, w, hh, o):
        b.funnet.add(o)
        e = ET.Element("PxInclude", {"layout": f"{xx:.1f},{y:.1f},{w:.1f},{hh:.1f}"})
        ut.append(nabu_inc.sett(e, fil, h.plant, o, b.ord, nk.modulnavn(), h.beskr))
    if h.komp.get("RT402"):
        inc("sensor/inc_O.px", x + 10, ytur - 90, 60, 90, h.komp["RT402"])
        x += 60 if h.komp.get("RT401") or h.komp.get("RP401") else 0
    if h.komp.get("RT401"):
        inc("sensor/inc_O.px", x + 10, ytur - 90, 60, 90, h.komp["RT401"])
    if h.komp.get("RT501"):
        inc("sensor/inc_N.px", x + 10, yret, 60, 90, h.komp["RT501"])
    if h.komp.get("RP401"):
        inc("sensor/inc_O.px", x + 65, ytur - 90, 60, 90, h.komp["RP401"])
    if h.komp.get("RP501"):                                           # the expansion side is the return, before the pump
        inc("sensor/inc_N.px", x + 65, yret, 60, 90, h.komp["RP501"])
    jp = [h.komp[k] for k in ("JP401", "JP402") if h.komp.get(k)]
    i_retur = bool(jp) and all(re.match(r"JP5\d\d", nm._dec(o.rsplit("/", 1)[-1])) for o in jp)
    farge = ("salmon" if i_retur else "orangeRed") if d["typ"] == "320" else ("lightSkyBlue" if i_retur else "dodgerBlue")
    if len(jp) == 2:
        y = yret + 40 if i_retur else ytur
        ut.append(ET.Element("Rect", {"stroke": farge, "pen": "3.0", "geom": f"{x + 145:.1f},{y - 40:.1f},70.0,40.0"}))
        inc("pump/inc_V_O.px" if i_retur else "pump/inc_H_O.px", x + 150, y - 100, 60, 80, jp[0])
        inc("pump/inc_V_N.px" if i_retur else "pump/inc_H_N.px", x + 150, y - 20, 60, 80, jp[1])
        x += 40
    elif jp:
        inc("pump/inc_V_N.px" if i_retur else "pump/inc_H_O.px", x + 130, yret - 20 if i_retur else ytur - 60, 60, 80, jp[0])
    if i_retur and h.komp.get("SB501"):
        x += 80
    if h.komp.get("SB501"):
        inc("valve/inc_2_H_N.px", x + 130, yret - 20, 60, 90, h.komp["SB501"])
    eier, oe = (h, h.komp["OE501"]) if h.komp.get("OE501") else d.get("_oe") or (None, None)
    if oe and (el := maaler(eier, oe, b, "energimaler_r", x + 190, ytur - 50)):          # in the return, after the last circuit has come back
        ut += el
        x += 140
    if h.komp.get("RD401"):                                           # across the two pipes, after the pump
        inc("sensor/inc_delta_H_H.px", x + 195, ytur, 90, 70, h.komp["RD401"])
        x += 90
    return ut, x + 200
