"""NABU: the energy centre as one drawing that hangs together.

A plant is not a row of separate loops. The wells give the heat pump its cold side, the heat pump and the boilers give the
main line its heat, the main line goes on from system to system, and each circuit hangs on the line it is fed from. The two
energy centres this is drawn after do it in two ways that go together: one lets the line run from the source to the last
circuit, the other puts a dashed frame with a number and a name around each system and lets the line go straight through the
frames. Here both are done: the line goes on through the frames for what is joined, and what is a circuit of its own stands
in a frame of its own, with arrows that say its energy comes from somewhere else.

First comes who feeds whom (nettverk). It is read from what the plant says, and every answer carries its reason:

* the same system number on another controller is the same line;
* a pump called after a heat pump is that heat pump's cold side, and a line that mentions wells or an evaporator is cold;
* a description that names another system's number points at it;
* where there is one place the heat comes from, what has no source of its own hangs there;
* data and room cooling hangs on the chilled water its controllers work with, tap water on the line that heats the tanks;
* where nothing says so, it is separate. A person who knows better says so beside the page, and that wins.

Then the drawing (lerret). A line has its source at the left, its own parts, its circuits, and then the systems that hang on
it. What does not fit beside goes on rows below, from a pair of risers where the line branches. Heating lies on top, cooling
below it, and the heat pumps stand between the two with a leg in each.
"""
from __future__ import annotations

import copy
import math
import re
import xml.etree.ElementTree as ET

import nabu_inc
import nabu_kilder as nk
import nabu_modul as nm
import nabu_samlesys as ny
import nabu_sentral as ns

YT, YR = 460.0, 530.0                 # the main lines of a row, as the template has them
OPP = 44.0                            # room for a frame's name above what is in it
RAD = 666.0                           # from one row to the next
STIGE = 110.0                         # the width a pair of risers takes
PEN = "2.0 dash(8.0,2.0)"
_KALDT = re.compile(r"fordamper|br[øo]nn|isvann|kj[øo]lemodus|kuldeb[æa]r", re.I)
_VARMT = re.compile(r"gulvvarme|radiator|bereder|tappevann|varmtvann|fjernvarme|kondensator|varmekurs|hovedvarme|kurs varme|kjel\b|kjele\b", re.I)
_VEKSLER = re.compile(r"\bvvx\b|veksler|\bLV\d{3}\b", re.I)
_TAPP = re.compile(r"bereder|tappevann|\btapp\b|varmtvann|forbruksvann|\bvvb\b", re.I)
_VP = re.compile(r"^(IK|VP|KM|JK)\d{2,3}")
_ENERGI = ("310", "320", "330", "350", "370")


class Node:
    """One system on the drawing, or a building's main line: what it is, and what it hangs on."""

    def __init__(self, nr: str, typ: str, d: dict, kurser: list, hoved: bool):
        self.nr, self.typ, self.d, self.kurser, self.hoved = nr, typ, d, list(kurser), hoved
        self.id, self.navn, self.bygg = nr, "", ""
        self.kald = typ in ns.KJOLIG
        self.kilder: list[tuple] = []                    # (system that has it, source)
        self.mor: Node | None = None
        self.barn: list[Node] = []
        self.hvorfor, self.sikker, self.tekst = "", True, ""
        self.enheter: set[str] = set()
        self.fjernvarme = self.veksler = False
        self.plass, self.egen = 0, False
        self.gren, self.rekke, self.tegnet = "", None, ""          # what the person chose: a branch or on the line, and the place in the order; how it was drawn

    @property
    def eget(self) -> bool:
        """Has parts on its own main line that the line of another cannot run through: a pump, an exchanger, a tank."""
        x = self.d.get("hoved") if self.hoved else None
        return bool(self.kilder or self.veksler) or self.hoved and bool(self.d.get("tank") or (x is not None and x.har("JP")) or (self.d.get("primar") and not self.d.get("uten_veksler")))

    @property
    def tapp(self) -> bool:
        """The tap water with its own exchanger and pumps, drawn from a template of its own."""
        return self.typ == "310" and self.hoved and not self.d.get("samlesys")

    @property
    def dump(self) -> bool:
        """What gets rid of heat is no source of it."""
        return bool(self.kilder) and not (self.kald and self.kurser) and all(q["slag"] == "torrkjoler" for _, q in self.kilder)


class Egen:
    """A circuit the person has written in: it is in the building, and there is not one signal from it. Its pipes, its number and
    its name are drawn like any other, and the parts it is said to have as symbols with their tags, bound to nothing."""

    def __init__(self, e: dict, v: dict):
        self.id, self.nr, self.navn = str(e["id"]), str(e.get("nr") or "").strip()[:20], str(e.get("navn") or "").strip()[:60]
        self.auto_navn, self.tekst, self.v = self.navn, self.navn, v
        self.typ = str(e.get("typ") or "320")
        self.s = {"id": self.id, "system": self.typ, "nummer": self.typ, "enheter": [], "komp": {}}
        self.deler = {k: str(t or "").strip()[:14] for k, t in (e.get("deler") or {}).items()} if isinstance(e.get("deler"), dict) else {}
        self.plant = self.base = None
        self.komp, self.beskr, self.art, self.rom = {}, {}, {}, {}

    def har(self, pre: str, forste: str | None = None) -> bool:
        return False

    def rolle(self, kode: str) -> None:
        return None

    def _av(self, pre: str, forste: str | None = None) -> list:
        return []

    def tvilling(self, o: str) -> bool:
        return False

    def bereder(self) -> bool:
        return False

    def tegn(self, modul: str, kald: bool) -> list[ET.Element]:
        """The parts, where the bound ones stand on a circuit."""
        d, ut, xt, xr = self.deler, [], 100.0, 170.0
        ret = _farge(kald)[1]

        def del_(bilde: str, x: float, y: float, w: float, h: float, tagg: str, tx: float, ty: float) -> None:
            ut.append(ET.Element("Picture", {"layout": f"{x:.1f},{y:.1f},{w:.1f},{h:.1f}", "image": f"module://{modul}/symbols/{bilde}", "scale": "fitRatio"}))
            if tagg:
                e = ns._etikett(tx, ty, 56, 20, tagg)
                e.set("font", "bold 12.0pt Tahoma")
                ut.append(e)
        if "tur" in d:
            del_("sensors/left.svg", xt - 30, 110, 30, 20, d["tur"], xt - 90, 103)
        if "retur" in d:
            del_("sensors/right.svg", xr, 110, 30, 20, d["retur"], xr + 34, 103)
        if "ventil3" in d:
            ut.append(ns._linje(xr, 400, xt, 400, ret))
            del_("valve/three_way_up_left.svg", xt - 20, 380, 40, 40, d["ventil3"], xt - 78, 383)
        if "ventil2" in d:
            if "pumpe" in d:
                ut.append(ns._linje(xr, 350, xt, 350, ret))
            del_("valve/two_way_vertical_right.svg", xr - 10, 375, 30, 30, d["ventil2"], xr + 24, 378)
        if "pumpe" in d:
            del_("pump/up_off.svg", xt - 15, 305, 30, 30, d["pumpe"], xt - 76, 310)
        return ut


# --------------------------------------------------------------------------- who feeds whom
def nettverk(spec: dict, an: dict, deler: list[dict]) -> list[Node]:
    import nabu_energi as ne
    import nabu_maskin
    valg = (spec.get("valg") or {}).get("henger") or {}
    linje = {k: v for k, v in ((spec.get("valg") or {}).get("linje") or {}).items() if isinstance(v, dict)}
    tekst: dict[str, str] = {}
    enheter: dict[str, set[str]] = {}
    for s in an["systemer"]:
        if s["system"] in _ENERGI and not s.get("maskin"):           # a machine speaks of both its sides, and says nothing about the line
            nr = s["id"].split(" ")[0]
            tekst[nr] = tekst.get(nr, "") + " " + " ".join(str(p.get("beskr") or "") for k in s["komp"].values() for p in k["punkter"])
            enheter.setdefault(nr, set()).update(s["enheter"])
    noder: list[Node] = []
    for d in deler:
        d.setdefault("ekstra", {})                                                   # the files a page needs with it: shared by every copy of the part
    f = an.get("_forsyning") or {}
    rot_d = next((d for d in deler if d["typ"] == "320" and ne._navn(d) == f.get("kilde")), None) if f.get("kilde") else None
    for d in deler:
        x = d["hoved"]
        har = bool(x and (x.komp or d.get("samlesys")) and (d.get("kilder") or d.get("tank") or d["primar"] or x.har("RT", "4") or x.har("RT", "5") or x.har("JP") or x.har("RP")))
        if d is rot_d:
            # the part before the first exchanger is a line of its own, and the building it stands in is the first on it
            k = ne._kilde_del(d)
            n = Node(d["primar"].nr, "320", k, [], True)
            n.navn, n.fjernvarme, n.veksler = d["primar"].navn or "Hovedforsyning", True, True
            noder.append(n)
            d = dict(d, primar=None, inn=True, uten_veksler=True)
        if har:
            n = Node(x.nr, d["typ"], d, d["kurser"], True)
            n.kilder = [(x, q) for q in d.get("kilder") or []]
            n.bygg = ne.byggnavn(d) if re.match(r"Bygg ", ne.byggnavn(d)) else ""
            noder.append(n)
        else:
            etter: dict[str, list] = {}
            for k in d["kurser"]:
                etter.setdefault(k.nr, []).append(k)
            noder += [Node(nr, d["typ"], d, l, False) for nr, l in etter.items()]
    # the same number on another controller is the same line, unless both have a main line to show for it
    for n in list(noder):
        if n.hoved:
            continue
        m = next((q for q in noder if q is not n and q.nr == n.nr and q.typ == n.typ and (q.hoved or noder.index(q) < noder.index(n))), None)
        if m:
            for k in [k for k in n.kurser if k not in m.kurser]:
                t = next((i for i, q in enumerate(m.kurser) if q.nr == k.nr and not any(q.har(p) and k.har(p) for p in ("JP", "SB")) and (k.har("JP") or k.har("SB"))), None)
                if t is not None:                                             # the pump on one controller and the valve on another: one circuit
                    m.kurser[t] = _slaa_sammen(m.kurser[t], k)
                elif k.har("JP") or k.har("SB") or not m.kurser:              # a lone setpoint is not a circuit
                    m.kurser.append(k)
            noder.remove(n)
    for n in noder:
        if any(k.har("JP") or k.har("SB") for k in n.kurser):                 # beside circuits that flow, a sensor or a setpoint alone is not one
            n.kurser = [k for k in n.kurser if k.har("JP") or k.har("SB") or k.nr != n.nr or k.har("RT", "4") and k.har("RT", "5")]
    brukt: dict[str, int] = {}
    for n in noder:
        t = n.tekst = tekst.get(n.nr, "")
        n.enheter = enheter.get(n.nr, set())
        if n.typ == "320" and len(_KALDT.findall(t)) > len(_VARMT.findall(t)):
            n.kald = True
        n.fjernvarme = n.fjernvarme or (n.typ == "320" and bool(re.search(r"fjernvarme", t, re.I)))
        x = n.d.get("hoved") if n.hoved else None
        if n.fjernvarme and x is not None and not n.d.get("primar") and not n.d.get("inn") and not n.d.get("samlesys") and not n.d.get("fra_gata") and (sb := x.rolle("SB401")):
            n.d = dict(n.d, fra_gata={"SB501": sb})                            # it holds back the district heating, in the return before the exchanger
        if not n.veksler:
            n.veksler = n.hoved and (bool(n.d.get("primar")) or bool(n.d.get("samlesys") and _VEKSLER.search(t) and not n.d.get("kilder")))
        brukt[n.nr] = brukt.get(n.nr, 0) + 1
        if brukt[n.nr] > 1 or sum(q.nr == n.nr and q.typ == n.typ for q in noder) > 1:
            n.id = f"{n.nr} {n.d['pref']}"
    # what the person has written in: a circuit in a system, or a system of its own
    sysv = (spec.get("valg") or {}).get("sys") or {}
    for e in (spec.get("valg") or {}).get("egne") or []:
        if not isinstance(e, dict) or not str(e.get("id") or "").startswith("egen:") or str(e.get("typ") or "320") not in _ENERGI:
            continue
        k = Egen(e, sysv.get(str(e["id"])) or {})
        if k.v.get("rolle") == "skjult":
            continue
        if e.get("slag") == "kurs":
            m = next((n for n in noder if n.id == e.get("node") and not n.tapp), None)
            if m:
                m.kurser.append(k)
        else:
            n = Node(k.nr, k.typ, {"typ": k.typ, "kursdel": True, "kurser": [], "hoved": None, "primar": None, "alle": [], "pref": "", "enhet_mappe": ""}, [k], False)
            n.id, n.navn, n.egen = k.id, k.navn, True
            noder.append(n)
    # what the person has moved: a circuit to another system, the circuits in another order
    for n in list(noder):
        for k in list(n.kurser):
            m = next((q for q in noder if q.id == k.v.get("til") and q.kald == n.kald and q is not n and not q.tapp), None)
            if m:
                n.kurser.remove(k)
                m.kurser.append(k)
    noder = [n for n in noder if n.kurser or n.hoved or n.kilder]
    for n in noder:
        n.kurser = [k for _, _, k in sorted(((k.v["rekke"] if isinstance(k.v.get("rekke"), (int, float)) else 500 + i, i, k) for i, k in enumerate(n.kurser)), key=lambda z: z[:2])]
        v = linje.get(n.id) or {}
        n.gren = v.get("gren") if v.get("gren") in ("gren", "linje") else ""
        n.rekke = v.get("rekke") if isinstance(v.get("rekke"), (int, float)) and not isinstance(v.get("rekke"), bool) else None
        if isinstance(v.get("veksler"), bool):
            n.veksler, n.d = v["veksler"], dict(n.d, uten_veksler=not v["veksler"], _bestemt=True)
    # a machine with its own controls stands under the line it works for: the one with its number, or else as below
    for x in ns.alle_sys(spec, an):
        q = nabu_maskin.kilde(spec, x.s) if x.s.get("maskin") and x.plant else None
        if not q:
            continue
        kald = x.s["system"] != "320"
        maal = [n for n in noder if n.kald == kald and n.typ != "350" and not n.tapp]
        m = max(maal, key=lambda n: (n.nr == x.nr, n.fjernvarme, n.nr == _forste(maal), n.hoved), default=None)
        if not m:
            continue
        # the plant's controller may have a start signal and a fault of the same machine: one symbol, that tells what the machine says itself
        like = [i for i, (_, z) in enumerate(m.kilder) if z["slag"] == "kompressor" and not z.get("maskin") and nabu_maskin.samme(z["kode"], q["kode"])]
        if len(like) == 1:
            eier, z = m.kilder[like[0]]
            m.kilder[like[0]] = (eier, dict(z, maskin=q["maskin"], ut=q["ut"], inn=q["inn"]))
        else:
            m.kilder.append((x, q))
    # a system that is nothing but a heat pump or a chiller stands under the line it works for
    for x in ns.alle_sys(spec, an):
        if x.s.get("maskin"):
            continue
        if x.s["system"] in ("320", "330", "350", "370") and x.plant and (not any(x.nr == n.nr for n in noder)) and (vp := sorted(c for c in x.komp if _VP.match(c) and not c.startswith("JK")) or sorted(c for c in x.komp if _VP.match(c))):       # the compressors of a heat pump are in it
            kald = x.s["system"] != "320"
            maal = [n for n in noder if n.kald == kald and n.typ != "350" and not n.tapp]
            m = max(maal, key=lambda n: (bool(n.enheter & set(x.s["enheter"])), n.fjernvarme, n.nr == _forste(maal), n.hoved), default=None)
            if m:
                navn = "Kjølemaskin" if kald else "Varmepumpe"
                m.kilder += [(x, {"kode": c, "o": x.komp[c], "slag": "kompressor", "navn": f"{navn} {x.nr}" if x.nr else navn, "pumpe": None, "foler": None, "ret": None}) for c in vp]
    for n in noder:
        n.auto = n.bygg or n.navn or _nodenavn(n)
        n.navn = n.navn or ("" if n.egen else _nodenavn(n))
        if egen := str((linje.get(n.id) or {}).get("navn") or "").strip():
            n.navn, n.bygg = egen, egen if n.bygg else ""
        for k in n.kurser:
            if not k.v.get("navn") and not isinstance(k, Egen) and (n.typ == "350" or not k.navn and not (n.hoved and k.nr == n.nr)):
                k.navn = _navn_av(tekst.get(k.nr, ""), n) or k.navn
    for kald in (False, True):
        _slekt([n for n in noder if n.kald == kald], noder, valg, f, kald)
    for n in noder:
        if (linje.get(n.id) or {}).get("skjult"):                              # taken out: what hung on it hangs where it hung
            n.tegnet = "ute"
    for n in noder:
        if n.mor and n.mor.tapp:
            n.mor, n.hvorfor = n.mor.mor, n.mor.hvorfor
        while n.mor and n.mor.tegnet == "ute":
            n.mor = n.mor.mor
        if n.tegnet == "ute":
            continue
        if n.mor:
            n.mor.barn.append(n)
    return noder


def _slaa_sammen(a, b):
    """One circuit of two halves. The halves themselves are left as they were: they are kept from one drawing to the next."""
    ut, p = copy.copy(a), copy.copy(a.plant)
    p.under = sorted({*a.plant.under, *b.plant.under})
    ut.plant, ut.komp = p, {**b.komp, **a.komp}
    ut.beskr, ut.art = {**b.beskr, **a.beskr}, {**b.art, **a.art}
    ut.navn = a.navn or b.navn
    return ut


def _forste(l: list[Node]) -> str:
    return min((n.nr for n in l), default="")


def _slekt(l: list[Node], alle: list[Node], valg: dict, f: dict, kald: bool) -> None:
    """Gives each line of one kind the line it hangs on."""
    import nabu_energi as ne
    if not l:
        return
    etter_id = {n.id: n for n in alle}

    def over(n: Node, m: Node) -> bool:                                       # m already hangs on n: it cannot feed n too
        while m:
            if m is n:
                return True
            m = m.mor
        return False

    def heng(n: Node, m: Node | None, hvorfor: str, sikker: bool = True) -> bool:
        if m is None or over(n, m):
            return False
        n.mor, n.hvorfor, n.sikker = m, hvorfor, sikker
        return True
    kilde = [n for n in l if (n.kilder and not n.dump) or (not kald and n.fjernvarme and n.typ == "320")]
    if kald and not kilde:
        kilde = [n for n in l if n.typ == "320"] or [n for n in l if any(re.search(r"varmepumpe|\bIK\d|\bVP\s?\d", k.navn) for k in n.kurser)]
    def nevner(n: Node) -> Node | None:
        """The line of its own kind that a system's descriptions point at: the one before it in the numbers, or a source."""
        ref: dict[str, int] = {}
        for r in re.findall(r"\b3[1-7]\d[._]\d{2,3}\b", n.tekst):
            ref[r.replace("_", ".")] = ref.get(r.replace("_", "."), 0) + 1
        return next((q for r, _ in sorted(ref.items(), key=lambda z: -z[1]) for q in l if q is not n and q.nr == r and q.typ != "350" and not q.tapp and (q.nr < n.nr or q in kilde)), None)
    # what has boilers or heat pumps is a source. That district heating is mentioned is one too, unless it points at another line
    kilde = [n for n in kilde if (n.kilder and not n.dump) or n.d.get("inn") or kald or not nevner(n)]
    rot = kilde[0] if len(kilde) == 1 else None

    def kilde_for(n: Node) -> tuple[Node | None, str]:
        if rot:
            return rot, f"{rot.nr} er det eneste stedet {'kulden' if kald else 'varmen'} kommer inn|{rot.nr} is the only place the {'cold' if kald else 'heat'} comes in"
        naer = [q for q in kilde if q.enheter & n.enheter]                  # more than one source: the one on the same controller, or it is not known
        return (naer[0], f"{naer[0].nr} er kilden på samme undersentral|{naer[0].nr} is the source on the same controller") if len(naer) == 1 else (None, "")
    hoved: dict[str, Node] = {}                                             # the first of each kind: what the others of that kind hang on
    for typ in {n.typ for n in l}:
        q = [n for n in l if n.typ == typ and not n.dump]
        if q:
            hoved[typ] = rot if rot and rot.typ == typ else min(q, key=lambda n: (not re.search(r"hovedkurs|\bhoved\b|hovedstokk", n.tekst, re.I), n.nr))
    kjol = [n for n in l if n.typ in ("370", "330")]
    for n in sorted(l, key=lambda n: (n is not rot, n.typ == "350", n.typ == "310", n.nr)):
        egen = valg.get(n.id)
        if egen == "-":
            n.hvorfor = "Valgt av deg|Chosen by you"
            continue
        if egen and egen in etter_id and etter_id[egen] in l and heng(n, etter_id[egen], "Valgt av deg|Chosen by you"):
            continue
        if n.egen:
            n.hvorfor = "Skrevet inn av deg|Written in by you"
            continue
        if n.typ == "310" and not n.hoved and all(_los(k) for k in n.kurser):
            n.hvorfor = "En pumpe på selve vannet, den henger ikke på varmen|A pump on the water itself, not on the heating"
            continue
        if n is rot or n in kilde:
            n.hvorfor = "Her kommer kulden inn|The cold comes in here" if kald else "Her kommer varmen inn|The heat comes in here"
            continue
        # a building fed from another, as worked out for the main distribution
        if n.d.get("primar") or n.d.get("uten_veksler"):
            k = next((q for q in l if q.d.get("inn") and q.fjernvarme and q.hoved and not q.kurser and q is not n), None) if f.get("kilde") else None
            if k and heng(n, k, "Står etter hovedveksleren|Stands after the main exchanger" if n.d.get("uten_veksler") else f"Har en veksler på linja fra {k.nr}|Has an exchanger on the line from {k.nr}"):
                continue
        if n.d.get("primar") and len([q for q in l if q.d.get("primar")]) > 1:
            n.hvorfor = "Har sitt eget inntak|Has its own supply"
            continue
        # what it says itself
        nevnt = nevner(n)
        if nevnt and heng(n, nevnt, f"Beskrivelsene nevner {nevnt.nr}|The descriptions mention {nevnt.nr}"):
            continue
        if n.typ == "350" and kjol:
            m = max(kjol, key=lambda q: (len(q.enheter & n.enheter) > 0, len(q.enheter), q.hoved, q.nr))
            felles = m.enheter & n.enheter
            if heng(n, m, f"Ligger på samme undersentral som {m.nr}|On the same controller as {m.nr}" if felles else f"{m.nr} går til flest undersentraler|{m.nr} reaches the most controllers", bool(felles)):
                continue
        if n.typ == "310":
            m = next((q for q in sorted(l, key=lambda q: q.nr) if q.typ == "320" and re.search(r"bereder", q.tekst, re.I) and q is not rot), None)
            if m and heng(n, m, f"{m.nr} varmer beredere|{m.nr} heats the tanks"):
                continue
        k, hvorfor = kilde_for(n)
        if n.dump and k and heng(n, k, f"Kvitter seg med varme fra {k.nr}|Gets rid of heat from {k.nr}"):
            continue
        m = hoved.get(n.typ)
        if m is not None and m is not n and m not in kilde and not (n.eget and not kilde):
            if (m.hoved or re.search(r"hovedkurs|\bhoved\b|hovedstokk", m.tekst, re.I)) and heng(n, m, f"{m.nr} er hovedkursen|{m.nr} is the main line", bool(k) or bool(m.enheter & n.enheter)):
                continue
            if not k and m.enheter & n.enheter and heng(n, m, f"Ligger på samme undersentral som {m.nr}|On the same controller as {m.nr}"):
                continue
        if k and heng(n, k, hvorfor):
            continue
        n.hvorfor = "Ingenting sier hvor den får kulden fra|Nothing says where its cold comes from" if kald else "Ingenting sier hvor den får varmen fra|Nothing says where its heat comes from"
        n.sikker = False


def _los(k) -> bool:
    """A pump on the water itself, with no supply and return of its own."""
    return not isinstance(k, Egen) and not (k.har("RT", "4") or k.har("RT", "5") or k.har("SB"))


def _navn_av(t: str, n: Node) -> str:
    """The name of a circuit whose own words are few, from the meters and sensors with the same number: the room it cools,
    or what it goes to."""
    rom = re.search(r"\brom (\d{3,5}\w?)(?:[ ,]+((?!m[åa]lt|AO\b|p[åa]drag)[A-Za-zÆØÅæøå][\wÆØÅæøå/\- ]{1,18}?))?(?=\s+(?:M[åa]lt|AO|P[åa]drag)|\s*[-,|]|\s*$)", t, re.I)
    if n.typ in ns.KJOLIG and rom:
        return f"{rom.group(1)} {rom.group(2)[:1].upper()}{rom.group(2)[1:]}".strip() if rom.group(2) else f"Rom {rom.group(1)}"
    for m, navn in ((r"varme hoved(stokk|kurs)|hovedkurs varme", "Hovedkurs varme"), (r"gulvvarme", "Gulvvarme"), (r"radiator", "Radiatorkurs"), (r"sn[øo]smelt", "Snøsmelt"), (r"gr[åa]vann", "Gråvannsgjenvinner"),
                    (r"komfortkj[øo]l", "Komfortkjøling"), (r"fancoil", "Fancoilkurs"), (r"bereder", "Berederkurs"), (r"utebasseng", "Utebasseng")):
        if re.search(m, t, re.I):
            return navn
    return ""


def _nodenavn(n: Node) -> str:
    x = n.d.get("hoved") if n.hoved else None
    if x is not None and x.v.get("navn"):
        return x.v["navn"]
    t = n.tekst
    if n.dump:
        return "Tørrkjølerkurs"
    if n.typ == "310":
        return "Tappevann"
    if n.typ == "350":
        return "Prosesskjøling"
    if n.kald:
        if n.typ == "320":
            return "Brønnkrets" if re.search(r"br[øo]nn", t, re.I) else "Kald side"
        if n.nr.startswith("350"):
            return "Prosesskjøling"
        return "Komfortkjøling" if re.search(r"komfortkj", t, re.I) else "Hovedkurs kjøling" if re.search(r"hoved", t, re.I) or n.kilder else "Kjøling"
    if n.kilder or n.fjernvarme:
        return "Varmesentral"
    if n.hoved and re.search(r"bereder|til tapp", t, re.I):
        return "Varmtvann"
    if not n.hoved and len(n.kurser) == 1 and re.search(r"[a-zæøå]{3}", n.kurser[0].navn or ""):
        return n.kurser[0].navn
    return _navn_av(t, n) or (x.navn if x is not None and x.navn not in ("", "Hovedkurs") else "Varme")


# --------------------------------------------------------------------------- the pieces, each drawn from x = 0
class _Bit:
    """Elements drawn from x = 0 on a row's own height, and how wide they are."""

    def __init__(self, el: list[ET.Element], w: float, bunn: float = YR + 80, **kw):
        self.el, self.w, self.bunn = el, w, bunn
        self.kw = kw


def _farge(kald: bool) -> tuple[str, str]:
    return ("dodgerBlue", "lightSkyBlue") if kald else ("orangeRed", "salmon")


class _Tegner:
    def __init__(self, b, valg: dict):
        self.b, self.valg = b, valg
        self.m = ns._Mal(nk.modul_fil(f"{nk.TC2}/view/templates/{ns.MAL['320']}"))
        self.kol: dict[int, list[_Bit]] = {}
        self.pre: dict[int, _Bit] = {}

    def symbol(self, x: float, y: float, navn: str) -> ET.Element:
        return ET.Element("Picture", {"layout": f"{x:.1f},{y:.1f},20.0,20.0", "image": f"module://{self.m.modul}/symbols/arrow/{navn}.svg", "scale": "fitRatio"})

    def vekslersymbol(self, x: float) -> ET.Element:
        return ET.Element("Picture", {"layout": f"{x:.1f},{YT - 20:.1f},60.0,110.0", "image": f"module://{self.m.modul}/symbols/heat/exchanger_horizontal.svg", "scale": "fitRatio"})

    # ---- circuits
    def kolonner(self, n: Node) -> list[_Bit]:
        if id(n) in self.kol:
            return self.kol[id(n)]
        ut = []
        for k in n.kurser:
            if k in n.d.get("_vp", ()):
                continue
            if n.typ == "320" and not n.kald and k.bereder() and k is n.kurser[-1] and len(self.m.kol) > 2 and n.hoved:
                e, w = ns._bereder(self.m, self.b, k, 0.0, ns._koder(n.d["alle"]))
                ut.append(_Bit(e, w + 30, slutt=230.0, sys=k))
                continue
            if n.typ == "310" and _los(k) and not isinstance(k, Egen):
                ut.append(self.vannpumpe(k))
                continue
            e = ns._kurs(self.m, self.b, k, 0.0, "370" if n.kald else "320", self.valg)
            if n.kald:
                for q in e:
                    if q.tag == "Line":
                        q.set("stroke", q.get("stroke", "").replace("orangeRed", "dodgerBlue").replace("salmon", "lightSkyBlue"))
            if isinstance(k, Egen):
                e += k.tegn(self.m.modul, n.kald)
            ut.append(_Bit(e, float(self.valg.get("kursAvstand") or self.m.kolb), slutt=210.0, sys=k))
        self.kol[id(n)] = ut
        return ut

    def vannpumpe(self, k) -> _Bit:
        """A pump on the water itself, a booster or a circulation pump: it stands on one pipe and heats nothing."""
        kaldt = bool(re.search(r"trykk[øo]k|hydrofor|kaldt|brannvann|spyle", k.tekst, re.I))
        el = [ns._linje(40, 230, 230, 230, _farge(kaldt)[0]), self.symbol(20, 220, "simple_right_black"), self.symbol(230, 220, "simple_right_black")]
        hva = next((h for t in k.beskr.values() if (h := re.search(r"(?:sirkp?\.?|pumpe)\s+([a-zæøå][a-zæøå ]{3,28}?)(?=\s+(?:kommando|start|p[åa]drag|drift|feil|status|alarm)|\s*$)", t, re.I))
                    and not re.search(r"start|drift|feil|settp|aktuel|alarm|status|signal|\bav\b|\bp[åa]\b|hyst|vender|kommando", h.group(1), re.I)), None)
        navn = k.v.get("navn") or (hva.group(1).strip().capitalize() if hva else "")
        if navn:
            el.append(ns._etikett(0, 120, 270, 40, navn))
        jp = k.rolle("JP401")
        if jp:
            self.b.funnet.add(jp)
            el.append(ns._del("pump/inc_H_O.px", 105, 170, 60, 80, k, jp, self.b, self.m))
        return _Bit(el, 270.0, 320.0, los=True, sys=k)

    # ---- what stands on a line before its circuits
    def ledd(self, n: Node) -> _Bit:
        if id(n) in self.pre:
            return self.pre[id(n)]
        d, el, x = n.d, [], 0.0
        if n.hoved and not d.get("samlesys") and not n.tapp:
            m = self.m
            h, skyv = ns._hoveddel(m, self.b, dict(d, inn=True, uten_veksler=not n.veksler if d.get("_bestemt") else d.get("uten_veksler") or not n.veksler), ns._koder(d["alle"]))
            h = [e for e in h if e.tag != "WebWidget" and "inc_vegg" not in e.get("ord", "") and not ("arrow/simple" in e.get("image", "") and (q := ns._boks(e)) and q[0] < 60)]
            if n.kald:
                for q in h:
                    if q.tag == "Line":
                        q.set("stroke", q.get("stroke", "").replace("orangeRed", "dodgerBlue").replace("salmon", "lightSkyBlue"))
            el, x = h, (m.kol[0][0] + skyv if n.kurser else max([q[2] for e in h if (q := ns._boks(e))] + [300.0]) + 30)
            hv = d["hoved"]
            q = hv._av("OE") if hv is not None and hv.plant else []
            eier, oe = d.get("_oe") or ((hv, q[0][1]) if q else (None, None))
            kant = max([z[2] for e in h if e.tag == "PxInclude" and (z := ns._boks(e)) and z[1] < YR and z[3] > YT] + [0.0])          # a pump that reaches past the first circuit
            x0 = max(x + 10, kant + 15)
            if oe and (del_ := ny.maaler(eier, oe, self.b, "energimaler_r", x0, YT - 50)):
                self.b.funnet.update(o for _, o in q if hv.punkt_ord(o))
                el, x = el + del_, x0 + 130
        elif n.hoved and not n.tapp:
            if n.veksler and not n.fjernvarme:
                el.append(self.vekslersymbol(20.0))
                x = 70.0
            h = d["hoved"].komp
            if any(h.get(k) for k in ("RT401", "RT402", "RT501", "RP401", "RP501", "JP401", "SB501", "OE501", "RD401")) or d.get("_oe"):
                e, x2 = ny.hoveddel(d if not n.kald else dict(d, typ="370"), self.b, YT, YR, x)
                el, x = el + e, (x2 if h.get("JP401") or h.get("SB501") or h.get("OE501") or h.get("RD401") or d.get("_oe") else x + 120)
        elif n.veksler:
            el, x = [self.vekslersymbol(20.0)], 90.0
        self.pre[id(n)] = _Bit(el, x)
        return self.pre[id(n)]

    def dumpledd(self, n: Node) -> _Bit:
        """What stands on the line of a dry cooler, with the exchanger it gives its heat away through when it has one."""
        gata, bit = n.d.get("fra_gata") or {}, self.ledd(n)
        if not gata.get("SB501") or n.veksler or "RT401v" in bit.kw:
            return bit
        x, el = bit.w + 10, [*bit.el, self.vekslersymbol(bit.w + 10)]
        for kode, fil, dx, dy in (("SB501", "valve/inc_2_H_N.px", 65, YR - 20), ("RT501", "sensor/inc_N.px", 125, YR), ("RT401", "sensor/inc_O.px", 125, YT - 90)):
            if gata.get(kode):
                self.b.funnet.add(gata[kode])
                el.append(ns._del(fil, x + dx, dy, 60, 90, n.d["hoved"], gata[kode], self.b, self.m))
        ny_ = _Bit(el, x + (190.0 if gata.get("RT501") or gata.get("RT401") else 135.0), **{**bit.kw, "RT401v": True})
        self.pre[id(n)] = ny_
        return ny_

    # ---- the sources under the line
    def kilder(self, n: Node, vp: bool) -> tuple[_Bit, list[float]]:
        """The sources of a line, its tank after them, and where the legs of the heat pumps come down."""
        el, x, bunn, bein, start = [], 0.0, YR + 80, [], None
        if n.fjernvarme and not n.d.get("inn") and not n.d.get("primar") and not n.kald:
            el, v = ny.gatedel(n.d, self.b, YT, YR)
            x, start = v, 20.0
        eiere: list[tuple] = []
        for s, q in n.kilder:
            if eiere and eiere[-1][0] is s:
                eiere[-1][1].append(q)
            else:
                eiere.append((s, [q]))
        egen = n.d.get("hoved")
        if n.d.get("tank") and not any(s is egen for s, _ in eiere):
            eiere.append((egen, []))
        for s, l in sorted(eiere, key=lambda z: z[0] is egen):                      # the tank comes last, after every source
            tank = n.d.get("tank") if s is egen else None
            d = {"typ": n.typ, "hoved": s, "kilder": l, "tank": tank}
            e, w, bn = ny.kildedel(d, self.b, YT, YR, _farge(n.kald))
            if d.get("ekstra"):
                n.d.setdefault("ekstra", {}).update(d["ekstra"])
            dx = x - 40.0
            for i, q in enumerate(l):
                xk = (90.0 if ny.har_foler(l[0]) else 70.0) + dx + sum(ny.bredde(z) for z in l[:i])
                if start is None:
                    start = xk + 20
                if q["slag"] == "kompressor" and vp:
                    bein.append((xk, q))
                    for z in e:                                                      # its name stands beside it, the legs go down where it stood
                        if z.get("text") == q["navn"] and abs(ns._boks(z)[0] + dx - (xk - 25)) < 2:
                            z.set("layout", f"{xk - dx + 82:.1f},{YR + 206:.1f},80.0,20.0" if len(q["navn"]) < 12 else f"{xk - dx + 82:.1f},{YR + 196:.1f},80.0,40.0")
                            z.set("halign", "left")
                            z.set("wordWrapEnabled", "true")
                elif vp:
                    for z in e:
                        if z.get("text") == q["navn"] and abs(ns._boks(z)[0] + dx - (xk - 25)) < 2:
                            z.set("layout", f"{xk - dx + 74:.1f},{YR + 206:.1f},80.0,20.0")
                            z.set("halign", "left")
            for z in e:
                ns._flytt(z, dx)
            el += e
            x += w - 40.0 + (40.0 if vp and l and not tank else 0.0)
            bunn = max(bunn, d.get("tankbunn", 0.0))
            if l:
                bunn = max(bunn, bn if not vp else YR + (300 if any(q["slag"] != "kompressor" for q in l) else 270))
        return _Bit(el, x, bunn, start=start if start is not None else 0.0), bein

    def tappevann(self, n: Node) -> _Bit:
        """The tap water as the template draws it, set so that the line that heats it can be led up to its exchanger."""
        p = ns._bygg_del(n.d, self.b, self.valg)
        el = [e for e in p["elementer"] if e.tag != "WebWidget" and "inc_vegg" not in e.get("ord", "") and not ("arrow/simple" in e.get("image", "") and (q := ns._boks(e)) and q[0] < 30 and q[1] < 300)]
        for e in el:
            if (e.get("text") or "").startswith("Fjernvarmeveksler"):
                e.set("text", "Veksler")
        inn = [q for e in el if e.tag == "Line" and (q := ns._boks(e)) and q[1] == q[3] and q[0] < 60 and q[1] < 300]
        ys = sorted({q[1] for q in inn})
        x = max(q[2] for e in el if (q := ns._boks(e)))
        for e in el:
            ns._flytt(e, 60.0)
        x += 80
        for k in n.kurser:
            if _los(k):
                v = self.vannpumpe(k)
                for e in v.el:
                    ns._flytt(e, x)
                el, x = el + v.el, x + v.w
        return _Bit(el, x, max(q[3] for e in el if (q := ns._boks(e))), inn=ys if len(ys) == 2 else [160.0, 230.0], fra=min([q[0] for q in inn] or [60.0]) + 60)


# --------------------------------------------------------------------------- the layout
class _Plan:
    """Where everything goes for one width of canvas. Only sizes are asked for here: nothing is drawn twice."""

    def __init__(self, t: _Tegner, maks: float):
        self.t, self.maks = t, maks
        self.biter: list[tuple[_Bit, float, float]] = []
        self.rammer: list[tuple] = []                                 # (x, y, w, h, name) or a list of corners
        self.linjer: list[tuple] = []                                 # (x1, x2, y, cold, cap at the left, cap at the right)
        self.stiger: list[tuple] = []                                 # (x, y of the line, [(y of the row, left, right)], cold)
        self.skjoter: list[tuple] = []                                # (x, y, cold): the line goes on from one frame to the next
        self.rette: list[tuple] = []                                  # single pipes: (x1, y1, x2, y2, colour)
        self.bein: list[tuple] = []                                   # what stands on the legs of the heat pumps
        self.pil_inn: list[tuple] = []                                # where a line comes in from somewhere else
        self.w, self.tomrom = 0.0, 0

    def ta(self, q: "_Plan", dx: float, dy: float) -> None:
        """Takes what another plan has laid out, moved."""
        def s(x):
            return tuple(v + dx for v in x) if isinstance(x, tuple) else x + dx         # two places: where the supply and the return turn off
        self.biter += [(b, x + dx, y + dy) for b, x, y in q.biter]
        self.linjer += [(x1 + dx, s(x2), y + dy, k, v) for x1, x2, y, k, v in q.linjer]
        self.stiger += [(x + dx, y + dy, [(r + dy, None if v is None else v + dx, s(h)) for r, v, h in rader], k) for x, y, rader, k in q.stiger]
        self.skjoter += [(x + dx, y + dy, *r) for x, y, *r in q.skjoter]
        self.rette += [(x1 + dx, y1 + dy, x2 + dx, y2 + dy, f) for x1, y1, x2, y2, f in q.rette]
        self.bein += [(fil, x + dx, y + dy, sy, o) for fil, x, y, sy, o in q.bein]
        self.pil_inn += [(x + dx, y + dy) for x, y in q.pil_inn]
        for r in q.rammer:
            if r[0] is None:
                self.rammer.append((None, r[1], r[2] + dx, r[3] + dy))
            elif isinstance(r[0], list):
                self.rammer.append(([(a + dx, b + dy) for a, b in r[0]], r[1], r[2] + dx, r[3] + dy))
            else:
                self.rammer.append((r[0] + dx, r[1] + dy, *r[2:]))
        self.w, self.tomrom = max(self.w, q.w + dx), self.tomrom + q.tomrom

    def bredde(self, n: Node) -> float:
        if n.tapp:
            return self.t.tappevann_bit(n).w
        return (self.t.kilder_bit(n, False)[0].w + 20 if n.kilder else 0) + self.t.ledd(n).w + sum(k.w for k in self.t.kolonner(n))

    def tre(self, n: Node) -> float:
        return self.bredde(n) + 20 + sum(self.tre(q) for q in n.barn)

    def ramme(self, x: float, y: float, w: float, navn: str, h: float = RAD - 20) -> None:
        self.rammer.append((x, y + 8, w, h, navn))
        self.w = max(self.w, x + w + 10)

    def node(self, n: Node, x: float, y: float) -> float:
        """A system in its frame from x. Returns where the next one starts."""
        t = self.t
        if n.tapp:
            p = t.tappevann_bit(n)
            self.biter.append((p, x, y))
            self.ramme(x, y, p.w, f"{n.nr} - {n.navn}")
            return x + p.w + 20
        p, kol = t.ledd(n), t.kolonner(n)
        cx, h = x, RAD - 20
        if n.kilder:                                                     # a source further out on the line hangs under it, and its frame reaches down around it
            q, _ = t.kilder_bit(n, False)
            self.biter.append((q, cx + 20, y))
            cx, h = cx + q.w + 20, max(h, OPP + q.bunn + 16)
        if p.el:
            self.biter.append((p, cx, y))
        cx += p.w
        for k in kol:
            self.biter.append((k, cx, y))
            cx += k.w
        w = max(cx - x, 120.0)
        self.ramme(x, y, w, f"{n.nr} - {n.bygg}" if n.bygg else ("" if len(kol) == 1 and not p.el and not n.kilder and kol[0].kw["sys"].nr == n.nr and n.typ != "350" else f"{n.nr} - {n.navn}"), h)
        return x + w + 20

    def under(self, i: int, y: float) -> float:
        """Where the next row can start: below the lowest of the frames put up since the i-th."""
        return max([y + RAD] + [r[1] + r[3] + 12 for r in self.rammer[i:] if len(r) == 5 and isinstance(r[0], float)])

    def slutt(self, n: Node, x: float) -> float:
        """Where the line ends in the last frame, which starts the next one at x."""
        kol = self.t.kolonner(n)
        return x - 20 - (kol[-1].w - kol[-1].kw.get("slutt", 210.0)) if kol else x - 60

    def barna(self, n: Node, x: float, xl: float, y: float, siste: float) -> tuple[float, float]:
        """What hangs on n, from x where n's frame ended, on a line that started at xl. siste: where the line ends if
        nothing comes. Returns (the bottom, where the line of this row ends)."""
        t, kald, i0 = self.t, n.kald, max(len(self.rammer) - 1, 0)
        egen = lambda q: q.rekke if q.rekke is not None else 500.0
        tving = [q for q in n.barn if q.gren == "gren"]
        enkle = sorted([q for q in n.barn if not (q.eget or q.barn or q.tapp or q in tving)], key=lambda q: (egen(q), q.typ == "350", q.nr))
        store = sorted([q for q in n.barn if q not in enkle], key=lambda q: (egen(q), q.tapp, bool(q.barn), q.nr))
        # one of those with a main line of their own can go on from the end of this one: the one that is told to, or the only one
        ledige = [q for q in store if q not in tving]
        videre = next((q for q in ledige if q.gren == "linje"), None) or (ledige[0] if len(ledige) == 1 else None)
        for i, q in enumerate([*enkle, *([videre] if videre else []), *(q for q in store if q is not videre)]):
            q.tegnet, q.plass = "linje" if q in enkle or q is videre else "gren", i
        if not n.barn:
            return self.under(i0, y), siste
        grupper: list[list[Node]] = []                                    # the data and room cooling stands together in one frame
        for q in enkle:
            if q.typ == "350" and grupper and grupper[-1][0].typ == "350":
                grupper[-1].append(q)
            else:
                grupper.append([q])
        full = sum(sum(self.bredde(q) for q in g) + 20 for g in grupper)

        def gruppe(g: list[Node], xx: float, yy: float) -> float:
            if len(g) == 1 and g[0].typ != "350":
                return self.node(g[0], xx, yy)
            x0 = xx
            for q in g:
                for k in t.kolonner(q):
                    self.biter.append((k, xx, yy))
                    xx += k.w
            self.ramme(x0, yy, xx - x0, (f"{g[0].nr} til {g[-1].nr}" if len(g) > 1 else g[0].nr) + f" - {g[0].navn}")
            return xx + 20
        if not tving and len(store) <= 1 and x + full + (self.bredde(store[0]) if store else 0) <= self.maks:
            for g in grupper:
                self.skjoter.append((x, y, kald))
                x = gruppe(g, x, y)
                siste = self.slutt(g[-1], x)
            if store:
                self.skjoter.append((x, y, kald))
                bunn, siste = self.gren(store[0], x, y)
                return max(bunn, self.under(i0, y)), siste
            return self.under(i0, y), siste
        # more than the row has room for, or more than one with a main line of its own: a pair of risers, and rows from it
        xs = x
        x += STIGE
        rader: list[tuple[float, float, float]] = []
        yy, bunn, slutt1 = y, self.under(i0, y), None
        kø = [q for g in grupper for q in g]
        forste = True
        while kø:
            xx, tatt, igjen = x, [], []
            if not forste and x + sum(self.bredde(z) for z in kø) > self.maks:   # below the first row there is room on the other side of the risers too
                rom = xs - 20.0 - self.vmin
                while len(kø) > 1 and self.bredde(kø[0]) + sum(self.bredde(z) for z in igjen) + 20 * len(igjen) <= rom:
                    igjen.append(kø.pop(0))
            while kø and (not tatt or xx + sum(self.bredde(z) for z in [*tatt, kø[0]]) + 20 * len(tatt) <= self.maks):
                tatt.append(kø.pop(0))
            xh = xx
            for g in _grupper(tatt):
                self.skjoter.append((xh, yy, kald))
                xh = gruppe(g, xh, yy)
            hoyre, venstre = self.slutt(tatt[-1], xh), None
            if igjen:
                xv = xs - sum(self.bredde(z) for z in igjen) - 20 * (len(_grupper(igjen)) - 1) - 10
                venstre = xv + 60
                for g in _grupper(igjen):
                    xv = gruppe(g, xv, yy)
                    self.skjoter.append((xv, yy, kald, True))
            if forste and not kø and videre and xh + self.bredde(videre) <= self.maks:
                self.skjoter.append((xh, yy, kald))
                store.remove(videre)
                bunn, hoyre = self.gren(videre, xh, yy)
            if forste:
                slutt1 = hoyre
            else:
                rader.append((yy, venstre, hoyre))
            forste = False
            yy = bunn = max(bunn, self.under(i0, yy))
        store.sort(key=lambda q: q is not videre)
        if forste and store and (store[0] in tving or x + self.bredde(store[0]) > self.maks and x > self.vmin + 700):      # nothing goes on along the line: it turns down into the branches
            slutt1, forste, yy = (xs + 15, xs + 65), False, bunn
        for q in store:
            self.skjoter.append((x, yy, kald))
            bn, hoyre = self.gren(q, x, yy)
            if forste:
                slutt1, forste = hoyre, False
            else:
                rader.append((yy, None, hoyre))
            yy = bunn = max(bn, self.under(i0, yy))
        if rader:
            self.stiger.append((xs, y, rader, kald))
        else:
            self.tomrom += 1                                                  # room was made for risers that were not needed: another width does it better
        return bunn, slutt1

    vmin = 10.0

    def gren(self, n: Node, x: float, y: float) -> tuple[float, float]:
        """A system with a main line of its own, and what hangs on it in turn."""
        if n.tapp:
            p, i0 = self.t.tappevann_bit(n), len(self.rammer)
            self.node(n, x, y)
            (a, b), xi = p.kw["inn"], x + p.kw["fra"]
            tur, ret = _farge(False)
            # the line rises to the height of the exchanger, the return inside the supply
            self.rette += [(x + 20, y + OPP + YT, x + 20, y + OPP + a, tur), (x + 20, y + OPP + a, xi, y + OPP + a, tur),
                           (x + 50, y + OPP + YR, x + 50, y + OPP + YT + 10, ret), (x + 50, y + OPP + YT - 10, x + 50, y + OPP + b, ret), (x + 50, y + OPP + b, xi, y + OPP + b, ret)]
            return self.under(i0, y), (x + 20, x + 50)                                          # the line turns here and has no end cap
        x2 = self.node(n, x, y)
        return self.barna(n, x2, x, y, self.slutt(n, x2))


def _rett_kant(p: _Plan) -> None:
    """Frames that stand under one another from the same edge end at the same edge, where nothing stands beside them."""
    like: dict[int, list[int]] = {}
    for i, r in enumerate(p.rammer):
        if len(r) == 5 and isinstance(r[0], float):
            like.setdefault(round(r[0]), []).append(i)
    for l in like.values():
        hoyre = max(p.rammer[i][0] + p.rammer[i][2] for i in l)
        for i in l if len(l) > 1 else ():
            x, y, w, h, navn = p.rammer[i]
            if not any(j != i and len(q) == 5 and isinstance(q[0], float) and q[0] > x + w - 1 and q[0] < hoyre + 10 and q[1] < y + h and q[1] + q[3] > y for j, q in enumerate(p.rammer)):
                p.rammer[i] = (x, y, hoyre - x, h, navn)


def _grupper(l: list[Node]) -> list[list[Node]]:
    ut: list[list[Node]] = []
    for q in l:
        if q.typ == "350" and ut and ut[-1][0].typ == "350":
            ut[-1].append(q)
        else:
            ut.append([q])
    return ut


def _legg(t: _Tegner, blokker: list[tuple[Node, Node | None]], maks: float, y0: float) -> tuple[_Plan, float]:
    """Each plant that hangs together laid out by itself, and the plants beside each other as far as the width goes."""
    p = _Plan(t, maks)
    x, y, bunn = 0.0, y0, y0
    for varm, kald in blokker:
        q = None
        if x and maks - x - 20 > 1400:                                     # beside the one before, if it can be laid out in what is left and grows no taller
            q = _Plan(t, maks - x - 20)
            h = _blokk(q, varm, kald, 0.0) + 20
            q = q if q.w <= maks - x - 20 and h <= max(bunn - y, 1500.0) else None
        if q is None:
            q = _Plan(t, maks)
            h = _blokk(q, varm, kald, 0.0) + 20
            if x:
                x, y = 0.0, bunn
        dx = x + 20 if x else 0.0
        p.ta(q, dx, y)
        x, bunn = dx + q.w, max(bunn, y + h)
    return p, bunn


def _blokk(p: _Plan, n: Node, kald: Node | None, y: float) -> float:
    """One plant that hangs together: the line from its sources, and below it the cooling its heat pumps stand in."""
    t = p.t
    x, dumpbunn = 10.0, 0.0
    dump = next((q for q in n.barn if q.dump and not q.barn and not q.kurser and q.gren != "gren"), None)
    k, bein = t.kilder_bit(n, bool(kald))
    fra = None
    if dump and not (n.fjernvarme and not n.d.get("inn")):
        # the dry cooler stands first on the line, as far from the circuits as it can
        dk, _ = t.kilder_bit(dump, False)
        dp = t.dumpledd(dump)
        p.biter += [(dk, x + 20, y)] + ([(dp, x + 20 + dk.w, y)] if dp.el else [])
        w = max(dk.w + dp.w + 40, 270.0)
        p.ramme(x, y, w, f"{dump.nr} - {dump.navn}", OPP + dk.bunn + 16)
        fra = x + 20 + dk.kw["start"]
        dump.tegnet, dump.plass, dumpbunn = "linje", -1, y + 8 + OPP + dk.bunn + 16
        x += w + 20
        p.skjoter.append((x, y, n.kald, True))
        n.barn = [q for q in n.barn if q is not dump]
        gjenopprett = dump
    else:
        gjenopprett = None
    x0 = x
    har_kilder = bool(k.el)
    if har_kilder:
        p.biter.append((k, x + 20, y))
        if fra is None:
            fra = x + 20 + k.kw["start"]
        x += k.w + 20
    xk = x                                                                    # where the sources end and the line's own parts begin
    pre, kol = t.ledd(n), t.kolonner(n)
    if fra is None:
        fra = x + 45
        p.pil_inn.append((x + 25, y))
    if pre.el:
        p.biter.append((pre, x, y))
    x += pre.w or (0 if har_kilder else 60)
    for q in kol:
        p.biter.append((q, x, y))
        x += q.w
    w = x - x0
    navn = f"{n.nr} - {n.bygg or n.navn}"
    dyp = OPP + k.bunn + 16 if har_kilder and k.bunn > YR + 100 else RAD - 20
    x += 20
    if dyp > RAD - 10:
        # the sources reach below the row: the frame goes down around them and is short where the circuits are
        if xk - x0 >= w - 60:
            p.ramme(x0, y, w, navn, dyp)
        else:
            p.rammer.append(([(x0, y + 8), (x0 + w, y + 8), (x0 + w, y + RAD - 12), (xk, y + RAD - 12), (xk, y + 8 + dyp), (x0, y + 8 + dyp)], navn, x0, y + 8))
            p.w = max(p.w, x0 + w + 10)
    else:
        p.ramme(x0, y, w, navn)
    slutt = p.slutt(n, x) if kol else x - 60
    p.vmin = max(xk, x0) if dyp > RAD - 10 or dumpbunn else 10.0
    bunn, siste = p.barna(n, x, fra, y, slutt)
    p.linjer.append((fra, siste, y, n.kald, bool(har_kilder or dump) and not (n.fjernvarme and not dump)))
    if gjenopprett:
        n.barn = n.barn + [gjenopprett]
    p.vmin = 10.0
    ned = y + 8 + dyp if dyp > RAD - 10 else bunn
    if not kald:
        return max(bunn, ned, dumpbunn)
    # the cooling: its line lies below, and each heat pump has two legs down to it
    yk = max(bunn, ned + 190 - (OPP + YT))
    vps = [(re.sub(r"\D", "", q["kode"]).lstrip("0"), xk0 + x0 + 20) for xk0, q in bein]
    tur, ret = _farge(True)
    for nrx, xb in vps:
        s = next((z for z in kald.kurser if (m_ := re.search(r"\b(?:IK|VP)\s?0*(\d+)", z.navn)) and m_.group(1) == nrx), None)
        ytop = y + OPP + YR + 262
        p.rette += [(xb + 20, ytop, xb + 20, yk + OPP + YT, tur), (xb + 70, ytop, xb + 70, yk + OPP + YT - 10, ret), (xb + 70, yk + OPP + YT + 10, xb + 70, yk + OPP + YR, ret)]
        if s:
            el = []
            for kode, fil, xx, yy in (("RT401", "sensor/inc_V.px", xb - 70, 10), ("RT501", "sensor/inc_H.px", xb + 70, 10), ("JP401", "pump/inc_O_V.px", xb - 50, 70)):
                o = s.rolle(kode)
                if o:
                    if kode == "JP401":                                             # the cold goes down from the machine, and the water it is taken from comes up: the pump is on one of them
                        fil, xx = ("pump/inc_O_H.px", xb + 50) if ns.kobling(s, t.valg)["pumpe"] == "retur" else ("pump/inc_N_V.px", xb - 50)
                    t.b.funnet.add(o)
                    el.append((fil, xx, ned + 12 + yy, s, o))
            p.bein += el
    x = max(xk, x0 + 200)
    kx0 = x0
    pk, kk = t.ledd(kald), t.kolonner(kald)
    kb, _ = t.kilder_bit(kald, False)
    fra = min(xb for _, xb in vps) + 20
    xt = x
    if kb.el:
        p.biter.append((kb, x, yk))
        x += kb.w
    if pk.el:
        p.biter.append((pk, x, yk))
        x += pk.w
    for q in kk:
        p.biter.append((q, x, yk))
        x += q.w
    dypk = OPP + kb.bunn + 16 if kb.el and kb.bunn > YR + 100 else RAD - 20
    ov = ned + 12
    if ov < yk + 8:
        p.rammer.append((kx0, yk + 8, x - kx0, dypk, "", xt))
        p.rammer.append((None, f"{kald.nr} - {kald.navn}", xt, yk + 8))
    else:
        p.rammer.append(([(kx0, ov), (xt - 10, ov), (xt - 10, yk + 8), (x, yk + 8), (x, yk + 8 + dypk), (kx0, yk + 8 + dypk)], f"{kald.nr} - {kald.navn}", xt - 10, yk + 8))
    p.w = max(p.w, x + 10)
    x += 20
    bunnk, sistek = p.barna(kald, x, fra, yk, p.slutt(kald, x) if kk else x - 60)
    p.linjer.append((fra, sistek, yk, True, True))
    return max(bunnk, yk + 8 + dypk, dumpbunn)


def lerret(spec: dict, an: dict, sd: dict, b) -> tuple[list[ET.Element], float, float, list[dict]]:
    """(elements, width, height, the parts for the cards and the log) of the energy centre."""
    import nabu_energi as ne
    valg = spec.get("valg") or {}
    noder = nettverk(spec, an, sd["deler"])
    t = _Tegner(b, valg)
    ute = [n for n in noder if n.tegnet == "ute"]
    noder = [n for n in noder if n.tegnet != "ute"]
    # a meter that reports to another controller than the one that runs the line is still the meter of that line
    for n in noder:
        if n.hoved and n.d.get("hoved") is not None and not n.tapp and all(n.d["hoved"].punkt_ord(o) for c, o in n.d["hoved"].komp.items() if c.startswith("OE")) and "OE501" not in (n.d.get("fra_gata") or {}):
            for x in ns.alle_sys(spec, an):
                if x.nr == n.nr and x.plant and x.base != n.d["hoved"].base and not x.har("JP") and (oe := [o for c, o in x._av("OE") if re.fullmatch(r"OE\d?01", c)]):
                    n.d["_oe"] = (x, oe[0])
                    break
    rotter = [n for n in noder if not n.mor]
    # the heat pumps join the cooling to the heating: the line their pumps are called after, or the one with the wells
    par: list[tuple[Node, Node | None]] = []
    kalde = [n for n in rotter if n.kald]
    linje = valg.get("linje") or {}
    under = lambda q: (linje.get(q.id) or {}).get("vp") or ""
    for n in [q for q in rotter if not q.kald]:
        k = None
        if any(q["slag"] == "kompressor" for _, q in n.kilder):
            k = next((q for q in kalde if under(q) == n.id), None)
        if not k and any(q["slag"] == "kompressor" for _, q in n.kilder):
            fri = [q for q in kalde if not under(q)]
            k = next((q for q in fri if any(re.search(r"\b(IK|VP)\s?\d", z.navn) for z in q.kurser)), None) or next((q for q in fri if q.typ == "320" and not q.kilder), None)
        if k:
            kalde.remove(k)
            k.vp = n.id
            k.hvorfor = "Valgt av deg|Chosen by you" if under(k) else f"Kald side av varmepumpene i {n.nr}|The cold side of the heat pumps in {n.nr}"
            k.d = dict(k.d, _vp=[z for z in k.kurser if re.search(r"\b(IK|VP)\s?\d", z.navn)])
        par.append((n, k))
    par += [(n, None) for n in kalde]
    # a line with a machine from somewhere else is drawn like the rest of the network: on its own page nobody knows of the machine
    utenfra = lambda n: {q["kode"] for _, q in n.kilder} - {q["kode"] for q in n.d.get("kilder") or []}
    blokker = [(n, k) for n, k in par if n.barn or k or utenfra(n)]
    lose = [n for n, k in par if not (n.barn or k or utenfra(n))]
    ut: list[ET.Element] = []
    p: _Plan | None = None
    y0 = 70.0 if b.ute else 0.0
    w = y = 0.0
    if not noder:
        w, y = 800.0, 300.0
    if blokker:
        best, former = None, set()
        for maks in range(1800, 9001, 100):
            p, y = _legg(t, blokker, float(maks), y0)
            form = abs(math.log(p.w / (max(y, 400.0) * {"bred": 4.5, "hoy": 1.1}.get(valg.get("energiForm"), 2.2)))) + p.w / 6000 + max(0.0, p.w - 5600) / 1500 + p.tomrom + 1.5 * (1 - min(1.0, _fylt(p) / (p.w * max(y, 400.0))))
            former.add((round(p.w / 200), round(y / 200)))
            if best is None or form < best[0] - 0.001:
                best = (form, maks)
        p, y = _legg(t, blokker, float(best[1]), y0)
        _rett_kant(p)
        sd["former"] = len(former) > 1
        w = p.w
        ut = _tegn(t, p)
    for i, n in enumerate([z for b_ in blokker for z in b_ if z] + [n for n in noder if not n.mor and not (n.barn or getattr(n, "vp", ""))]):
        if not n.mor:
            n.plass = i
    _til_panelet(sd, noder, ute, valg)
    bygde = [{"typ": d["typ"], "mal": ns._Mal(nk.modul_fil(f"{nk.TC2}/view/templates/{ns.MAL['320']}")), "deler": d, "elementer": [], "w": 0, "h": 0, "tittel": ""} for d in sd["deler"]]
    if lose:
        egne = []
        for n in list(lose) if blokker else ():
            # a small one stands where there is room on the canvas already
            if n.hoved:
                continue
            bw = sum(k.w for k in t.kolonner(n)) + 40
            bt, bb = (120.0, 250.0) if any(k.kw.get("los") for k in t.kolonner(n)) else (10.0, YR + 80)
            v = _plass(p, bw, bb - bt + 84)
            if not v:
                continue
            q, _ = _alene(t, n)
            ut.append(ET.Element("Rect", {"stroke": "silver", "pen": PEN, "geom": f"{v[0]:.1f},{v[1]:.1f},{bw:.1f},{bb - bt + 84:.1f}"}))
            ut += [ne._rammetekst(v[0] + 20, v[1] + 12, bw - 40, f"{n.nr} - {n.navn}"), _under(v[0] + 20, v[1] + 34)]
            for e in q["elementer"]:
                ns._flytt(e, v[0] + 10, v[1] + 64 - bt)
            ut += q["elementer"]
            p.rammer.append((*v, bw, bb - bt + 84, ""))
            lose.remove(n)
        if blokker and lose:
            e = ns._etikett(20, y + 4, 600, 24, "Separate kurser")
            e.attrib.update({"font": "bold 14.0pt Tahoma", "foreground": "silver", "halign": "left"})
            ut.append(e)
            y += 26
        for n in lose:
            if not n.hoved:
                egne.append(_alene(t, n))
                continue
            d = n.d
            if len(n.kurser) > len(d["kurser"]):
                d = dict(d, kurser=n.kurser)
            if q := ns._bygg_del(d, b, valg):
                egne.append((q, dict(d, _navn=n.navn)))
        if egne:
            _, w2, y = ne._hyller(sorted(egne, key=lambda z: ne._rekke(z[1])), ut, 0.0, y if blokker else y0, 0.0)
            w = max(w, w2)
    ut = ns.strom(ut, t.m.modul, [(x, y + OPP + YT) for x, y, _k, *mot in p.skjoter if mot] if p else [])
    mal = bygde[0]["mal"]
    if not any(e.tag == "WebWidget" for e in ut):
        ut[:0] = [copy.deepcopy(e) for e in mal.lerret if e.tag == "WebWidget"]
    if b.ute and not any("inc_vegg" in e.get("ord", "") for e in ut):
        b.funnet.add(b.ute)
        ut.append(ET.Element("PxInclude", {"layout": "0.0,0.0,100.0,60.0", "ord": f"module://{mal.modul}/px/beckhoff/TC2/include/sensor/inc_vegg_H.px", "variables": f"slotPath=s:{nm._esc_var(b.ord(b.ute))}|slotPathSp=s:"}))
    return ut, w, y, bygde


def _til_panelet(sd: dict, noder: list[Node], ute: list[Node], valg: dict) -> None:
    """The plan as the person sees it and changes it: every system with what it hangs on, how it stands there, and its circuits."""
    linje, henger = valg.get("linje") or {}, valg.get("henger") or {}
    vp = [n.id for n in noder if not n.kald and any(q["slag"] == "kompressor" for _, q in n.kilder)]

    def en(n: Node) -> dict:
        v = linje.get(n.id) or {}
        return {"id": n.id, "nr": n.nr, "typ": n.typ, "egen": n.egen, "navn": n.bygg or n.navn, "auto": n.auto, "mor": n.mor.id if n.mor else "", "hvorfor": n.hvorfor.split("|")[0], "hvorforEn": n.hvorfor.split("|")[-1],
                "sikker": n.sikker, "kald": n.kald, "tapp": n.tapp, "valgt": n.id in henger, "eget": n.eget and not n.dump, "gren": n.gren, "tegnet": n.tegnet or "egen", "veksler": n.veksler or bool(n.fjernvarme and not n.d.get("samlesys")),
                "plass": n.plass, "hoved": n.hoved, "vekslerValgt": isinstance(v.get("veksler"), bool), "rekke": n.rekke, "vp": getattr(n, "vp", ""), "vpValg": vp if n.kald and not n.mor else [], "vpValgt": bool(v.get("vp")),
                "kilder": [{"kode": q["kode"], "navn": q["navn"]} for _, q in n.kilder] + ([{"kode": "", "navn": "Fjernvarme"}] if n.fjernvarme else []) + ([{"kode": "", "navn": "Tank"}] if n.d.get("tank") else []),
                "kurser": [dict(ns.kursinfo(k, "bereder" if k.bereder() else "", valg), pumpe=k in n.d.get("_vp", ()), flyttet=bool(k.v.get("til")), pseudo="#" in k.s["id"], egen=isinstance(k, Egen)) for k in n.kurser],
                "kan": [q.id for q in noder if q is not n and q.kald == n.kald and q.typ != "350" and not q.tapp]}
    sd["noder"] = [en(n) for n in noder]
    skjulte = {k.s["id"]: k for d in sd["deler"] for k in [*(d.get("skjulte") or ()), *(x for x in d.get("i_gruppa") or () if x.v.get("rolle") == "skjult")]}
    sd["tattut"] = [{"id": n.id, "node": True, "nr": n.nr, "navn": n.bygg or n.navn, "kald": n.kald} for n in ute] + [{"id": i, "node": False, "nr": k.nr, "navn": k.navn, "kald": k.s["system"] in ns.KJOLIG} for i, k in skjulte.items()]


def _under(x: float, y: float) -> ET.Element:
    e = ns._etikett(x, y, 220, 20, "Egen krets")
    e.attrib.update({"foreground": "silver", "halign": "left"})
    return e


def _fylt(p: _Plan) -> float:
    """The area the frames cover: a page with a large empty corner is a page to scroll for nothing."""
    ut = 0.0
    for r in p.rammer:
        if isinstance(r[0], list):
            h = r[0]
            ut += abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(h, h[1:] + h[:1]))) / 2
        elif r[0] is not None:
            ut += r[2] * r[3]
    return ut


def _plass(p: _Plan, w: float, h: float) -> tuple[float, float] | None:
    """(x, y) of a free place for a frame of this size on the canvas as it is, the uppermost one."""
    boks: list[tuple[float, float, float, float]] = []
    for r in p.rammer:
        if isinstance(r[0], list):
            # a frame with a step in it is the two rectangles it is made of
            ys = sorted({q[1] for q in r[0]})
            for a, b in zip(ys, ys[1:]):
                xs = [q[0] for (q, z) in zip(r[0], r[0][1:] + r[0][:1]) if q[0] == z[0] and min(q[1], z[1]) <= a and max(q[1], z[1]) >= b]
                if len(xs) > 1:
                    boks.append((min(xs), a, max(xs), b))
        elif r[0] is not None:
            boks.append((r[0], r[1], r[0] + r[2], r[1] + r[3]))
    boks += [(xs, y, xs + STIGE, rader[-1][0] + RAD) for xs, y, rader, _ in p.stiger]
    bunn = max(b[3] for b in boks)
    for y in sorted({b[1] for b in boks} | {b[3] + 20 for b in boks}):
        for x in sorted({10.0} | {b[2] + 20 for b in boks}):
            if x + w + 10 <= p.w and y + h <= bunn + 1 and not any(b[0] < x + w + 10 and x - 10 < b[2] and b[1] < y + h + 10 and y - 10 < b[3] for b in boks):
                return x, y
    return None


def _alene(t: _Tegner, n: Node) -> tuple[dict, dict]:
    """Circuits with nothing to hang on: on a line of their own, with arrows that say it comes from somewhere else."""
    el, x, los = [], 0.0, False
    for k in t.kolonner(n):
        for e in k.el:
            ns._flytt(e, x + (0 if k.kw.get("los") else 40))
        el, los = el + k.el, bool(k.kw.get("los"))
        x += k.w
    if not los:
        slutt, (tur, ret) = x - 20, _farge(n.kald)
        el = [ns._linje(40, YT, slutt, YT, tur), ns._linje(40, YR, slutt, YR, ret), ns._linje(slutt, YT, slutt, YR, f"linearGradient( angle(90.0) stop(0.0% {tur}) stop(100.0% {ret}) )"),
              t.symbol(20, YT - 10, "simple_right_black"), t.symbol(20, YR - 10, "simple_left_black")] + el
    d = {"typ": n.typ, "kursdel": True, "kurser": n.kurser, "hoved": None, "primar": None, "alle": n.kurser, "pref": n.d["pref"], "enhet_mappe": n.d.get("enhet_mappe", ""), "_navn": n.navn}
    return {"typ": n.typ, "mal": t.m, "elementer": el, "w": x, "h": 600.0, "deler": d, "tittel": "", "linje": None if los else YT}, d


def _kilder_bit(self: _Tegner, n: Node, vp: bool) -> tuple[_Bit, list]:
    k = self.__dict__.setdefault("_kilder", {})
    if (id(n), vp) not in k:
        k[id(n), vp] = self.kilder(n, vp)
    return k[id(n), vp]


def _tappevann_bit(self: _Tegner, n: Node) -> _Bit:
    if id(n) not in self.pre:
        self.pre[id(n)] = self.tappevann(n)
    return self.pre[id(n)]


_Tegner.kilder_bit, _Tegner.tappevann_bit = _kilder_bit, _tappevann_bit


def _tegn(t: _Tegner, p: _Plan) -> list[ET.Element]:
    """The plan made into elements: frames first, then the pipes, then what stands on them."""
    import nabu_energi as ne
    ram, ror, ting = [], [], []

    def rett(x1, y1, x2, y2, f):
        if abs(x1 - x2) > 0.5 or abs(y1 - y2) > 0.5:
            ror.append(ns._linje(x1, y1, x2, y2, f))
    for r in p.rammer:
        if r[0] is None:
            ram.append(ne._rammetekst(r[2] + 20, r[3] + 12, min(600, p.w - r[2] - 30), r[1]))
        elif isinstance(r[0], list):
            h = r[0]
            for (x1, y1), (x2, y2) in zip(h, h[1:] + h[:1]):
                ram.append(ET.Element("Line", {"stroke": "silver", "pen": PEN, "geom": f"{x1:.1f},{y1:.1f} {x2:.1f},{y2:.1f}"}))
            ram.append(ne._rammetekst(r[2] + 20, r[3] + 12, min(600, p.w - r[2] - 30), r[1]))
        else:
            ram.append(ET.Element("Rect", {"stroke": "silver", "pen": PEN, "geom": f"{r[0]:.1f},{r[1]:.1f},{r[2]:.1f},{r[3]:.1f}"}))
            if r[4]:
                ram.append(ne._rammetekst(r[0] + 20, r[1] + 12, max(r[2] - 40, 200), r[4]))

    def topp(x: float, y: float, kald: bool) -> None:                                # the end of a line, where the supply turns into the return
        tur, ret = _farge(kald)
        ror.append(ns._linje(x, y + OPP + YT, x, y + OPP + YR, f"linearGradient( angle(90.0) stop(0.0% {tur}) stop(100.0% {ret}) )"))
    for x1, x2, y, kald, _ in p.linjer:
        tur, ret = _farge(kald)
        snu, (xt, xr) = isinstance(x2, tuple), x2 if isinstance(x2, tuple) else (x2, x2)
        rett(x1, y + OPP + YT, xt, y + OPP + YT, tur)
        rett(x1 + (50 if _ else 0), y + OPP + YR, xr, y + OPP + YR, ret)
        if not snu:
            topp(x2, y, kald)
    for xs, y, rader, kald in p.stiger:
        tur, ret = _farge(kald)
        a, b = xs + 15, xs + 65
        fargenavn = "blue" if kald else "red"
        sist = rader[-1][0]
        yt, yr = y + OPP + YT, y + OPP + YR
        # the supply, broken where the return of the line it leaves and the returns to the left cross it
        brudd = [yr] + [r[0] + OPP + YR for r in rader[:-1] if r[1] is not None]
        yy = yt
        for q in brudd:
            rett(a, yy, a, q - 10, tur)
            yy = q + 10
        rett(a, yy, a, sist + OPP + YT, tur)
        yy = yr
        for r in rader:
            rett(b, yy, b, r[0] + OPP + YT - 10, ret)
            yy = r[0] + OPP + YT + 10
        rett(b, yy, b, sist + OPP + YR, ret)
        for q in [y, *[r[0] for r in rader[:-1]]]:
            ting += [t.symbol(a - 10, q + OPP + YR + 60, f"small_{fargenavn}_down"), t.symbol(b - 10, q + OPP + YR + 60, f"small_{fargenavn}_up")]
        for yy, v, h in rader:
            snu, (ht, hr) = isinstance(h, tuple), h if isinstance(h, tuple) else (h, h)
            rett(v if v is not None else a, yy + OPP + YT, ht, yy + OPP + YT, tur)
            rett(v if v is not None else b, yy + OPP + YR, hr, yy + OPP + YR, ret)
            if not snu:
                topp(h, yy, kald)
            if v is not None:
                topp(v, yy, kald)
    for x1, y1, x2, y2, f in p.rette:
        rett(x1, y1, x2, y2, f)
    for bit, x, y in p.biter:
        for e in bit.el:
            ns._flytt(e, x, y + OPP)
        ting += bit.el
    for fil, x, y, s, o in p.bein:
        ting.append(ns._del(fil, x, y, 90, 60, s, o, t.b, t.m))
    for x, y, kald, *mot in p.skjoter:                                         # mot: what hangs there stands before the source, so it flows the other way
        f = "blue" if kald else "red"
        ting += [t.symbol(x - 20, y + OPP + YT - 10, f"small_{f}_{'left' if mot else 'right'}"), t.symbol(x - 20, y + OPP + YR - 10, f"small_{f}_{'right' if mot else 'left'}")]
    for x, y in p.pil_inn:
        ting += [t.symbol(x, y + OPP + YT - 10, "simple_right_black"), t.symbol(x, y + OPP + YR - 10, "simple_left_black")]
    return ram + ror + ting
