"""NABU: the ventilation pictures, drawn from what the unit has and what the user says it has.

The plants' own pages of an air handling unit are all the same drawing: extract air on a yellow duct at the top, fresh
air on a blue one below that turns red after the heat recovery, 20 px wide and 250 px apart, and the parts along them
in the order the air meets them. What differs is the recovery (a wheel, a cross flow exchanger, two coils with glycol
between, none at all), the coils (water with a two or three way valve, electric, none; cooling the same or DX) and
where the fan stands. Those are the choices. Everything else follows from the components:

* the sensors go where their descriptions say: intake, after the recovery, supply, extract, exhaust, coil return;
* the active setpoint of a sensor or a fan pressure stands under it, as on the plants' pages;
* dampers at the intake and exhaust sit on the ducts, a pair for one zone (the after school club) gets its own branch;
* each part takes the include family that reads the names it has (see nabu_inc);
* what the rule book knows but the drawing has no place for gets a row of its own below the ducts.

The rest of the page, its title, cards, schedules and logs, comes from the best fitting page of the library or the
module, or from the unit's own setpoints when no page fits.
"""
from __future__ import annotations

import re
from pathlib import Path
import xml.etree.ElementTree as ET

import nabu_gold
import nabu_inc
import nabu_kilder as nk
import nabu_modul as nm
import nabu_regler as nr
import nabu_sentral as ns

YAV, YTIL, HOYDE, BREDDE = 200.0, 450.0, 650.0, 1300.0        # extract duct, supply duct, canvas
GUL, BLA, ROD = "#cea537", "#378bce", "#ce4e37"
_ROMMAPPE = re.compile(r"^(Rom|[A-ZÆØÅ]\d{3})")
_IKKE_UTSTYR = re.compile(r"^(IV\d|SYSTEM|SP$|Diverse$|temp$|schedules?|ur\d|OS\d|DI8|XO\d)", re.I)

GJENVINNERE = ("rotary", "cross", "glycol", "ingen")
VARME = ("3v", "2b", "2v", "el", "ingen")           # 2b is a two-way valve with a bleed between the pipes
KJOL = ("3v", "2b", "2v", "dx", "ingen")


class _Del:
    """One component of the unit: its code, folder or point, the words about it and what the rule book calls it."""

    def __init__(self, kode: str, o: str, x: ns._Sys):
        self.kode, self.o = kode, o
        pkt = [p for p in x.beskr if p == o or p.startswith(o + "/") or p.startswith(o + "_")]
        if x.plant and not o.endswith("/Diverse") and (l := nabu_inc.loest(x.plant, o)) in x.beskr and pkt:
            pkt.append(l)
        self.pkt = pkt
        self.enkel = o in x.beskr                               # it is a point itself, whatever stands beside it
        self.tekst = (x.beskr[o] if self.enkel and kode[:1] == "R" else " ".join(x.beskr[p] for p in pkt)).lower()
        self.regel = nr.kjenn(kode, self.tekst)
        if kode[:2] == "RY" and re.search(r"brannalarm|fire alarm", self.tekst):             # the detector in the duct, by what it sets off
            self.regel = nr._VED_ID["roykdetektor"]
        m = re.match(r"^([A-Za-zÆØÅ]+)(\d*)", kode)
        self.pre, self.nr = (m.group(1).upper(), m.group(2)) if m else (kode.upper(), "")
        self.brukt = False

    def er(self, *id_: str) -> bool:
        return bool(self.regel) and self.regel.id in id_


class Aggregat:
    """The unit read once: which parts it has and where they belong."""

    def __init__(self, spec: dict, an: dict, s: dict):
        self.spec, self.an, self.s = spec, an, s
        self.x = ns._Sys(spec, an, s)
        self.nr, self.id, self.enhetnavn = self.x.nr, s["id"], (s["enheter"] or [""])[0]
        import nabu_px as nx
        self.mappe = nx._mappe_for(spec)
        self.ventiler = str((spec.get("valg") or {}).get("batterier") or "")              # what the person has said of all the coils
        self.deler: list[_Del] = []
        if not self.x.plant:
            return
        b, sett = self.x.base, set()
        for o in self.x.beskr:
            if not o.startswith(b + "/"):
                continue
            d = o[len(b) + 1:].split("/")
            if d[0] == "Diverse" and len(d) > 1:
                d = d[1:]
                rot = f"{b}/Diverse/{d[0]}"
                if len(d) == 1 and any(q.startswith(f"{b}/{d[0]}/") for q in self.x.beskr):      # the start signal of a fan that has a folder
                    continue
            else:
                rot = f"{b}/{d[0]}"
            kode = nm._dec(d[0])
            if kode == "Damper" and len(d) == 2 and self.x.art.get(o) == "bool" and re.search(r"spjeld", self.x.beskr[o], re.I) and o not in sett:
                sett.add(o)                                     # one signal for the damper on each side
                for k_ in ("KA40", "KA50"):
                    self.deler.append(_Del(k_, o, self.x))
                continue
            if kode == "temp" and len(d) > 1:                   # sensors kept in a folder of their own
                rot, kode = "/".join(o.split("/")[:len(rot.split("/")) + 1]), nm._dec(o.split("/")[len(rot.split("/"))])
                kode = kode.split("_")[-1]
            flat = re.match(r"^([A-Za-z]{2,4}\d{2,4}|CO2)_[A-Za-z]", d[0]) if len(d) == 1 else None
            if flat:                                            # RT401 and RT401_SP are one sensor and its setpoint
                kode = nm._dec(flat.group(1))
                rot = f"{rot.rsplit('/', 1)[0]}/{flat.group(1)}"
            if re.fullmatch(r"S[QK][45]99", kode):                              # all the dampers at once is a command, not a damper
                continue
            if " " in kode or re.fullmatch(r"[A-ZÆØÅ]{4,}(_\d+)?|[A-ZÆØÅ]{2}\d{2,3}_\d{1,2}|(SP|PV|MV|KMD|MAN|AO|AI|BO|BI)_?\d*", kode):        # ALARMS_18 is a list, and LV400_5 the sixth point that was called LV400
                continue
            if rot in sett or _ROMMAPPE.match(kode) or _IKKE_UTSTYR.match(kode) or not (re.search(r"\d", kode) or re.fullmatch(r"VB|KB|VGV|LX|LV|LK|LR|VV|TV|AV|GV", kode.split("/")[0])):
                continue
            sett.add(rot)
            self.deler.append(_Del(kode, rot, self.x))
        self._les()

    # ---- reading
    def _finn(self, f) -> _Del | None:
        d = next((d for d in self.deler if not d.brukt and f(d)), None)
        if d:
            d.brukt = True
        return d

    def _les(self) -> None:
        D = self.deler
        D.sort(key=lambda d: bool(re.fullmatch(r"JV\d+[_/]JV\d+", d.kode)))          # the fan itself before what it shares with its twin
        self.gjenvinner = self._finn(lambda d: any(re.search(r"virkningsgrad|gjenvinn", nm._dec(p).lower()[len(self.x.base):]) for p in d.pkt) and not d.enkel) \
            or self._finn(lambda d: d.er("gjenvinner") and not d.enkel) or self._finn(lambda d: d.er("gjenvinner") and d.pre in ("LX", "LR", "VGV", "VX"))
        # smoke fans take air out, however many they are and whatever they are numbered
        self.royk = bool(v_ := [d for d in D if self._vifte(d)]) and all(re.search(r"r[øo]yk(gass|avtrekk|vifte)", d.tekst) for d in v_)
        self.vifte_til = None if self.royk else self._finn(lambda d: self._vifte(d) and (("tilluft" in d.tekst and "avtrekk" not in d.tekst) or d.nr[:1] == "4" or d.pre == "TV"))
        self.vifte_av = self._finn(lambda d: self._vifte(d) and ("avtrekk" in d.tekst or d.nr[:1] == "5" or d.pre == "AV")) or (None if self.vifte_til and self.vifte_til.nr[:1] == "4" and all(d.nr[:1] == "4" for d in D if self._vifte(d)) else self._finn(lambda d: self._vifte(d)))
        self.vifte_til = self.vifte_til or (None if self.royk else self._finn(lambda d: self._vifte(d)))
        # two fans side by side in one section: JV401 and JV402
        for d in D:                                        # JV401_JV402 beside JV401 and JV402 is what the two share
            m = re.fullmatch(r"(JV\d+)[_/](JV\d+)", d.kode)
            if m and any(q.kode == m.group(1) for q in D) and not d.brukt:
                d.brukt = True
        make = lambda v: self._finn(lambda d: self._vifte(d) and d.pre == v.pre and len(d.nr) == len(v.nr) and d.nr[:1] == v.nr[:1] and not d.enkel and not v.enkel) if v is not None and v.nr and not self.x.tvilling(v.o) else None
        self.vifte_til2, self.vifte_av2 = make(self.vifte_til), make(self.vifte_av)
        kj = lambda d: d.pre in ("LK", "KB") or bool(re.search(r"kj[øo]le?-?\s?(batteri|ventil|p[åa]drag|sekvens)|\bdx\b|kj[øo]ling", d.tekst)) and not re.search(r"natt-?kj|gjenvinn|kj[øo]legjen", d.tekst)
        self.kjol = self._finn(lambda d: kj(d) and d.pre in ("LK", "KB", "SB", "LV", "SV", "IK", "JK", "VB", "DX") and (not d.enkel or self._paadrag(d)))
        el = lambda d: d.er("elbatteri") or bool(re.search(r"el[_ .-]?batteri|el-?vb|el-?varmeb", d.tekst))
        self.el = self._finn(lambda d: el(d) and self._paadrag(d)) or self._finn(lambda d: el(d) and not d.enkel) or self._finn(el)
        for d in D:
            if el(d):
                d.brukt = True
        ekstra = lambda d: bool(re.search(r"extra|ekstra|reserve|spare", d.tekst))
        self.varme = self._finn(lambda d: d.pre in ("LV", "VB") and not d.enkel and not ekstra(d)) or self._finn(lambda d: d.pre in ("SB", "LV", "SV", "VB") and not ekstra(d) and (not d.enkel or self._paadrag(d)) and d.nr[:1] in ("4", "5", "0", "", "1"))
        self.frost = self._finn(lambda d: d.er("frostvakt") and d.enkel or d.pre == "QT")
        self.jp = [d for d in D if not d.brukt and d.pre == "JP"]
        for d in self.jp:
            d.brukt = True
        # ---- sensors by where they are in the air
        self.til: list[_Del] = []
        self.av: list[_Del] = []
        # the guard that says the recovery is icing up stands on the recovery
        self.vakt_gj = self._finn(lambda d: d.pre in ("QD", "QP", "RD", "RP", "GP") and re.search(r"gjenvinn|veksler|rotor|\bvgv\b|recovery", d.tekst) and not re.search(r"temp", d.tekst)) if self.gjenvinner else None
        self.inntak = self.etter = self.avkast = self.retur = self.tur = self.retur_kjol = self.tur_kjol = None
        self.filter_til, self.filter_av, self.dp_til, self.dp_av = None, None, None, None
        self.spjeld_inn, self.spjeld_ut, self.spjeld_av = None, None, None
        foler = [d for d in D if not d.brukt and d.pre in ("RT", "GT", "TE", "TT") and not d.er("romfoler", "utefoler", "co2")]
        for d in foler:
            t = d.tekst
            if re.search(r"\bvann ?temp|water temp", t) and re.search(r"batteri|\bcoil\b", t):       # the water of the coil, and the number says which pipe
                k = ("tur" if d.nr[:1] == "4" else "retur") + ("_kjol" if re.search(r"kj[øo]l|cool", t) else "")
            elif re.search(r"\bretur|returtemp", t) and not re.search(r"avtrekk|fraluft", t):
                k = "retur_kjol" if re.search(r"kj[øo]l", t) else "retur"
            elif re.search(r"\btur(temp)?\b", t) and "luft" not in t:
                k = "tur_kjol" if re.search(r"kj[øo]l", t) else "tur"
            elif re.search(r"inntak|uteluft|friskluft|intake|fresh air|outdoor air", t):
                k = "inntak"
            elif re.search(r"etter.{0,8}(varme)?(gj\.?env|gj\.?v|gjenv|vgv|veksler)|gjenvunnet|after (heat )?(recovery|exchanger)|efficiency sensor|\bbland(et|ings)[ -]?luft|mixed air", t):
                k = "etter"
            elif re.search(r"avkast|exhaust", t):
                k = "avkast"
            else:
                continue
            if getattr(self, k) is None:
                setattr(self, k, d)
                d.brukt = True
        rest = [d for d in foler if not d.brukt]
        uten = [d for d in rest if not re.search(r"tilluft|innbl|avtrekk|fraluft|supply|extract", d.tekst)]
        for d in sorted(uten, key=lambda d: d.nr):             # nothing said in words: the module's own numbering
            if re.match(r"[45]1\d", d.nr):
                k = "tur" if d.nr[0] == "4" else "retur"
            elif d.nr in ("401", "40") and self.inntak is None:
                k = "inntak"
            elif d.nr in ("402",) and self.etter is None and self.gjenvinner:
                k = "etter"
            elif d.nr == "502" and self.avkast is None:
                k = "avkast"
            else:
                continue
            if getattr(self, k) is None:
                setattr(self, k, d)
                d.brukt = True
        # a guard nobody has described: RD is the filter's and RF the fan's, by what the code means
        uten_tekst = lambda d, pre: d.pre == pre and not d.enkel and not re.search(r"[a-zæøå]{4}", d.tekst)
        for d in sorted([d for d in D if not d.brukt and (d.er("filter") or uten_tekst(d, "RD"))], key=lambda d: ("filter" not in d.tekst, d.pre != "RD")):
            k = "filter_av" if re.search(r"avtrekk|fraluft|avkast|extract|exhaust|\beaf\b", d.tekst) or (d.nr[:1] == "5" and not re.search(r"tilluft|inntak", d.tekst)) else "filter_til"
            if getattr(self, k) is None:
                setattr(self, k, d)
                d.brukt = True
        for d in [d for d in D if not d.brukt and (d.er("luftmengde", "viftevakt", "dp") and d.pre in ("RF", "RD", "QF", "QP", "QD", "RP") or uten_tekst(d, "RF"))]:
            if not re.search(r"vifte|luftmengde|m3|fan flow|air ?flow", d.tekst) and not uten_tekst(d, "RF"):
                continue
            k = "dp_av" if re.search(r"avtrekk|fraluft|extract|exhaust", d.tekst) or d.nr[:1] == "5" else "dp_til"
            if getattr(self, k) is None:
                setattr(self, k, d)
                d.brukt = True
        spj = [d for d in D if not d.brukt and (d.er("spjeld") or d.pre in ("SK", "KA", "ST", "SM"))]
        for d in spj:
            k = "spjeld_ut" if "avkast" in d.tekst else "spjeld_inn" if re.search(r"inntak|uteluft", d.tekst) else None
            if k and getattr(self, k) is None:
                setattr(self, k, d)
                d.brukt = True
        spj = [d for d in spj if not d.brukt and not re.search(r"\bvav\b|\bcav\b", d.tekst)]
        if not self.spjeld_inn and not self.spjeld_ut:
            for d in spj:
                if d.pre in ("KA", "ST", "SM") or re.search(r"kanal|hoved", d.tekst):
                    k = "spjeld_ut" if d.nr[:1] == "5" or d.nr == "2" else "spjeld_inn"
                    if getattr(self, k) is None:
                        setattr(self, k, d)
                        d.brukt = True
        # The program keeps the two signals with the rest of the system: SYSTEM/KaInntak and SYSTEM/KaAvtrekk. The extract damper stands where the air leaves the building.
        for k, hva in (("spjeld_inn", "inntak"), ("spjeld_av", "avtrekk")):
            o = next((o for o in self.x.beskr if o.startswith(self.x.base + "/") and self.x.art.get(o) == "bool"
                      and re.fullmatch(rf"(?i)ka_?{hva}(/S)?", nm._dec(o[len(self.x.base) + 1:].split("/", 1)[-1]))), None)
            if o and getattr(self, k) is None and not (hva == "avtrekk" and self.spjeld_ut):
                v = self.vifte_til if hva == "inntak" else self.vifte_av                 # the mark on it follows the fan: KA40 beside JV40, KA501 beside JV501
                setattr(self, k, _Del("KA" + v.nr if v is not None and re.match(r"4\d" if hva == "inntak" else r"5\d", v.nr) else hva.capitalize(), o, self.x))
        gren_t = next((d for d in spj if not d.brukt and (("tilluft" in d.tekst) or d.nr[:1] == "4")), None)
        gren_a = next((d for d in spj if not d.brukt and d is not gren_t and (("avtrekk" in d.tekst) or d.nr[:1] == "5")), None)
        self.gren = (gren_t, gren_a) if gren_t and gren_a else None
        if self.gren:
            gren_t.brukt = gren_a.brukt = True
        # ---- the rest of what is in the ducts, from the room inwards
        for d in D:
            if d.pre in ("XX", "OS"):                                    # a signal to or from something else, whatever it says it is about
                continue
            if d.brukt or not d.regel or d.regel.id not in ("trykk", "temperatur", "roykdetektor", "fukt", "co2", "luftmengde", "fukter", "dp", "bevegelse") or d.pre in ("SK", "SB", "XS"):
                continue
            if re.search(r"extra ?sensor|extra unit|ekstra (f[øo]ler|sensor|inngang)|reserve|spare|outdoor|\brom\b|room", d.tekst):
                continue
            if d.er("co2", "bevegelse") and not re.search(r"avtrekk|fraluft|kanal|tilluft", d.tekst):
                continue
            (self.av if re.search(r"avtrekk|fraluft|extract|\beaf\b", d.tekst) or (d.nr[:1] == "5" and not re.search(r"tilluft|innbl|supply|\bsaf\b", d.tekst)) or self.royk else self.til).append(d)
            d.brukt = True
        rang = {"temperatur": 0, "trykk": 1, "dp": 1, "luftmengde": 2, "roykdetektor": 3}
        self.til.sort(key=lambda d: (rang.get(d.regel.id, 4), [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", d.kode)]))
        self.av.sort(key=lambda d: (rang.get(d.regel.id, 4), d.kode))

    @staticmethod
    def _vifte(d: _Del) -> bool:
        return d.pre in ("JV", "JW", "LF", "TV", "AV", "AF", "FF") and (not d.enkel or d.er("vifte")) or (d.er("vifte") and not d.enkel and d.pre not in ("FO", "XS", "QP"))

    def _paadrag(self, d: _Del) -> bool:
        return bool(re.search(r"p[åa]drag|ventil|styresignal", d.tekst))

    def er_aggregat(self) -> bool:
        """A picture of ducts needs something that moves the air. A controller with dampers and rooms only has none."""
        return bool(self.vifte_til or self.vifte_av)

    # ---- the choices, and what the words say when nobody has chosen
    def styring(self) -> dict:
        v = self.x.v
        egen, t = self.gjenvinner.tekst if self.gjenvinner else "", self.x.tekst
        slag = [m for m in (r"kryss|plateveksler|motstr[øo]m", r"glykol|v[æa]skekob|batterigjenvinn|run.?around", r"roter|rotor") if re.search(m, egen)]
        # its own words first. A list of alarms names every kind there is, and then it says nothing about this one
        t = egen if slag else egen + " " + t if sum(bool(re.search(m, t)) for m in (r"kryss|plateveksler|motstr[øo]m", r"glykol|v[æa]skekob|batterigjenvinn|run.?around", r"roter|rotor")) < 2 else egen
        usikker_g = usikker_v = False
        if not self.gjenvinner:
            gj = "ingen"
        elif re.search(r"kryss|plateveksler|motstr[øo]m", t):
            gj = "cross"
        elif re.search(r"glykol|v[æa]skekob|batterigjenvinn|run.?around", t) or (self.gjenvinner.pre in ("VV", "GV")):
            gj = "glycol"
        elif re.search(r"roter|rotor", t):
            gj = "rotary"
        else:
            # the letters say something: a damper (SK) bypasses an exchanger, a drive (FO) or a start signal turns a wheel
            gj = "cross" if self.gjenvinner.pre in ("SK", "KA", "SM") else "rotary"
            usikker_g = not (self.gjenvinner.pre in ("LR", "FO", "SK") or any(re.search(r"DO$|/S$|Start$", p) for p in self.gjenvinner.pkt))
        sagt_v = sagt_k = True
        if self.el and not self.varme:
            va = "el"
        elif self.varme:
            va, sagt_v = self._ventil(self.varme)
            usikker_v = False
        elif self.el:
            va = "el"
        else:
            va = "ingen"
        if self.kjol:
            maskin = re.search(r"kj[øo]lemaskin", self.kjol.tekst) and not any(re.match(r"SB", nm._dec(p.rsplit("/", 1)[-1])) for p in self.kjol.pkt)          # KM1 and KM2 and no valve: the machine cools the air itself
            kj = "dx" if re.search(r"\bdx\b|kompressor|direkte", self.kjol.tekst) or self.kjol.pre in ("JK", "IK") or maskin else ""
            if not kj:
                kj, sagt_k = self._ventil(self.kjol)
        else:
            kj = "ingen"
        return {"type": "luft", "id": self.id, "enhet": self.enhetnavn, "nr": self.nr, "gjenvinner": v.get("gjenvinner") or gj, "varme": v.get("varme") or va, "kjol": v.get("kjol") or kj,
                "vifte": v.get("vifte") or "etter", "auto": {"gjenvinner": gj, "varme": va, "kjol": kj, "vifte": "etter"},
                "ventilside": {k: v.get(f"{k}side") or ("retur" if d and d.pre == "SB" and re.match(r"5\d\d", d.nr) else "tur") for k, d in (("varme", self.varme), ("kjol", self.kjol))},
                "pumper": {k: v.get(f"{k}pumpeside") or ("retur" if re.fullmatch(r"5\d\d", j.nr) else "tur") if (j := self._pumpe(k == "kjol")) else "" for k in ("varme", "kjol")},
                "ventilSikker": {"varme": sagt_v or bool(v.get("varme")), "kjol": sagt_k or bool(v.get("kjol"))},
                "usikker_gjenvinner": usikker_g and not v.get("gjenvinner"), "usikker_varme": usikker_v and not v.get("varme")}

    def _pumpe(self, kjol: bool):
        """The pump of a coil."""
        return next((j for j in self.jp if bool(re.search(r"kj[øo]l", j.tekst)) == kjol and not re.search(r"gjenvinn|glykol", j.tekst)), None)

    def _ventil(self, d) -> tuple[str, bool]:
        """(the kind of valve on a coil, whether anybody has said so): the words of the points, then what the person says of
        all the coils of the plant, then a guess from the pipe the valve is numbered for."""
        if ns._TREVEIS.search(d.tekst):
            return "3v", True
        if ns._BLODER.search(d.tekst):
            return "2b", True
        if ns._TOVEIS.search(d.tekst):
            return "2v", True
        if self.ventiler in ("3v", "2b", "2v"):
            return self.ventiler, True
        return ("2b" if d.pre == "SB" and d.nr[:1] == "5" else "3v"), False

    # ---- setpoints
    def _sp(self, navn: str, tekst: str, under: str | None = None) -> str:
        for o in self.x.beskr:
            if (under is None or o.startswith(under + "/")) and re.fullmatch(navn, nm._dec(o.rsplit("/", 1)[-1]), re.I):
                return o
        for o, t in self.x.beskr.items():
            if tekst and (under is None or o.startswith(under + "/")) and re.search(tekst, t, re.I) and not re.search(r"minimum|maks|maximum", t, re.I):
                return o
        return ""

    def settpunkt(self, d: _Del) -> str:
        """The setpoint that belongs under a sensor in the duct."""
        if d in self.til:
            egen = self._sp(re.escape(d.kode) + r"_(SPK|SP_Akt|SpAkt|SP)", "")
            if egen:
                return egen
            if d.er("temperatur"):
                return self._sp(r"AktSpTill?|SpAktTill?|TilluftSPK|SPK_?Tilluft", r"(aktuelt|arbeidende|kalkulert|utregnet).{0,12}(settp|sp).{0,14}tilluft")
            if d.er("trykk") and self.vifte_til:
                return self._sp(r"SpAkt|SPK|SP", "", self.vifte_til.o)
        elif d in self.av:
            egen = self._sp(re.escape(d.kode) + r"_(SPK|SP_Akt|SpAkt|SP)", "")
            if egen:
                return egen
            if d.er("temperatur"):
                return self._sp(r"SpAvtrekk", r"([øo]nsket|settp|sp).{0,12}avtrekkstemp")
            if d.er("trykk") and self.vifte_av:
                return self._sp(r"SpAkt|SPK|SP", "", self.vifte_av.o)
        return ""


# --------------------------------------------------------------------------- the canvas
def _el(tag: str, layout: str = "", barn: list | None = None, **a) -> ET.Element:
    e = ET.Element(tag, ({"layout": layout} if layout else {}) | a)
    for b in barn or []:
        e.append(b)
    return e


def _lag(e: ET.Element) -> ET.Element:
    ET.SubElement(e, "LayerTag", {"name": "LayerTag", "layerName": "ventLines"})
    return e


def _kanal(x1: float, y1: float, x2: float, y2: float, farge: str) -> ET.Element:
    return _lag(ET.Element("Line", {"stroke": farge, "pen": "20.0 joinRound", "geom": f"{x1:.1f},{y1:.1f} {x2:.1f},{y2:.1f}"}))


def _bilde(x: float, y: float, w: float, h: float, svg: str) -> ET.Element:
    return ET.Element("Picture", {"layout": f"{x:.1f},{y:.1f},{w:.1f},{h:.1f}", "image": f"module://{nk.modulnavn()}/symbols/{svg}", "scale": "fitRatio"})


class _Tegner:
    def __init__(self, a: Aggregat, b: ns._Binder):
        self.a, self.b, self.ut = a, b, []
        self.modul = nk.modulnavn()
        self.ekstra: dict[str, str] = {}
        self.side: dict[str, str] = {}                     # which pipe the valve of a coil is on
        self.pumper: dict[str, str] = {}                   # and its pump

    def inc(self, fil: str, x: float, y: float, w: float, h: float, d: _Del, sp: str = "") -> None:
        e = ET.Element("PxInclude", {"layout": f"{x:.1f},{y:.1f},{w:.1f},{h:.1f}"})
        self.b.funnet.update(d.pkt or [d.o])
        nabu_inc.sett(e, fil, self.a.x.plant, d.o, self.b.ord, self.modul, self.a.x.beskr)
        if sp and "slotPathSp=s:" in e.get("variables", ""):
            self.b.funnet.add(sp)
            e.set("variables", re.sub(r"slotPathSp=s:[^|]*", lambda _: "slotPathSp=s:" + nm._esc_var(self.b.ord(sp)), e.get("variables")))
        elif sp and "slotPathSPK=s:slot$3aNA" in e.get("variables", "") and "slotPathSP=s:slot$3aNA" in e.get("variables", ""):
            self.b.funnet.add(sp)
            e.set("variables", e.get("variables").replace("slotPathSPK=s:slot$3aNA", "slotPathSPK=s:" + nm._esc_var(self.b.ord(sp))))
        self.ut.append(e)

    def fil(self, sti: str, x: float, y: float, w: float, h: float, vars_: dict[str, str], tekst: dict[str, str] | None = None) -> None:
        e = ET.Element("PxInclude", {"layout": f"{x:.1f},{y:.1f},{w:.1f},{h:.1f}", "ord": f"module://{self.modul}/px/{sti}",
                                     "variables": "|".join(f"{k}=s:{nm._esc_var(v) if v else ''}" for k, v in vars_.items())})
        for k, v in (tekst or {}).items():
            ET.SubElement(e, "String", {"name": k, "value": v})
        self.ut.append(e)

    def o(self, p: str | None) -> str:
        if not p:
            return "slot:NA"
        self.b.funnet.add(p)
        return self.b.ord(p)

    def foler(self, d: _Del, x: float, y: float) -> None:
        """A sensor or a guard standing on a duct, with its setpoint under the value."""
        if d.er("roykdetektor", "filter", "frostvakt", "viftevakt", "bevegelse") and not d.er("filter"):
            under = {nm._dec(p.rsplit("/", 1)[-1]) for p in d.pkt} if not d.enkel else set()
            if d.enkel:
                self.b.funnet.add(d.o)
                self.fil("beckhoff/TC2/include/digital/inc_O.px", x, y, 60, 90, {"slotPath": self.b.ord(d.o)})
            elif {"Alarm", "Service"} & under:
                self.b.funnet.update(d.pkt)
                self.fil("beckhoff/TC2/include/digital/inc_smoke_O.px", x, y, 60, 90, {"slotPath": self.b.ord(d.o)})
            else:
                r = nabu_inc.roller(self.a.x.plant, d.o, self.a.x.beskr)
                p = r.get("A") or r.get("S") or r.get("D") or d.pkt[0]
                self.fil("freeTag/include/sensor/up_digital.px", x, y + 40, 60, 50, {"slotPathA": self.o(p), "slotPathService": self.o(next((q for q in d.pkt if re.search(r"service", q, re.I)), None))}, {"Tag": d.kode})
            return
        kort = re.split(r"[/+ ]", d.kode)[0]
        if d.enkel and nm._dec(d.o.rsplit("/", 1)[-1]) != kort:
            sp = self.a.settpunkt(d)
            self.b.funnet.update(d.pkt)
            self.fil("freeTag/include/sensor/up.px", x, y, 60, 90, {"slotPathPV": self.o(d.o), "slotPathSPK": self.o(sp), "slotPathSP": "slot:NA", "slotPathA": "slot:NA", "slotPathUteKomp": "slot:NA"}, {"Tag": kort})
            return
        self.inc("sensor/inc_O.px", x, y, 60, 90, d, self.a.settpunkt(d))
        e = self.ut[-1]
        st = e.find("String[@name='Tag']")
        if st is not None and len(st.get("value")) > 7:
            st.set("value", kort)

    def vakt(self, d: _Del, x: float, y: float) -> None:
        """A guard standing on a casing: x is its middle, y the top of what it stands on."""
        if not all(self.a.x.art.get(p) == "bool" for p in d.pkt):
            self.inc("sensor/inc_O.px", x - 30, y - 90, 60, 90, d)
        elif d.enkel:
            self.b.funnet.add(d.o)
            self.fil("beckhoff/TC2/include/digital/inc_O.px", x - 30, y - 90, 60, 90, {"slotPath": self.b.ord(d.o)})
        else:
            r = nabu_inc.roller(self.a.x.plant, d.o, self.a.x.beskr)
            self.b.funnet.update(d.pkt)
            self.fil("freeTag/include/sensor/up_digital.px", x - 30, y - 50, 60, 50, {"slotPathA": self.o(r.get("A") or r.get("S") or r.get("D") or d.pkt[0]), "slotPathService": "slot:NA"}, {"Tag": d.kode})

    def filter(self, d: _Del | None, x: float, y: float) -> None:
        """The filter symbol in the duct, and its guard above."""
        self.ut.append(ET.Element("Label", {"layout": f"{x:.1f},{y - 40:.1f},50.0,80.0", "image": f"module://{self.modul}/symbols/filter/air_horizontal.svg"}))
        if d is None:
            return
        if d.enkel:
            self.b.funnet.add(d.o)
            self.fil("beckhoff/TC2/include/sensor/inc_delta_hori_airfilter_up.px", x - 20, y - 100, 90, 90, {"slotPath": self.b.ord(d.o)})
        else:
            r = nabu_inc.roller(self.a.x.plant, d.o, self.a.x.beskr)
            self.fil("freeTag/include/sensor/delta/hori_filter_up.px", x - 25, y - 110, 100, 100, {"slotPathMV": self.o(r.get("PV") or r.get("A") or d.pkt[0]), "slotPathKV": "slot:NA",
                                                                                                  "slotPathSP": self.o(r.get("SP")), "slotPathSPK": self.o(r.get("SPK")), "slotPathPopup": self.o(d.o)}, {"Tag": d.kode})

    def vifte(self, d: _Del | None, dp: _Del | None, x: float, y: float, hoyre: bool, d2: _Del | None = None) -> None:
        if d is None:
            return
        if d2 is not None:
            v = {}
            for i, q in ((1, d), (2, d2)):
                r = nabu_inc.roller(self.a.x.plant, q.o, self.a.x.beskr)
                v |= {f"slotPath{i}{k}": self.o(r.get(k)) for k in ("S", "D", "A", "C", "XS", "KMD")} | {f"slotPath{i}Popup": self.o(q.o)}
                self.b.funnet.update(q.pkt)
            self.fil(f"freeTag/include/fan/duo/{'right' if hoyre else 'left'}.px", x + 5, y - 100, 80, 200, v, {"Tag1": d.kode, "Tag2": d2.kode})
        elif self.a.x.tvilling(d.o):
            self._vifte_duo(d, x, y, hoyre)
        else:
            self.inc("fan/inc_H.px" if hoyre else "fan/inc_V.px", x, y - 70, 90, 100, d)
        if dp is not None:
            if d2 is not None or self.a.x.tvilling(d.o):
                # two fans above each other: the guard stands over the name of the upper one, and its legs go down to the duct
                for q in (x, x + 90):
                    self.ut.append(ET.Element("Line", {"stroke": "#404040", "pen": "1.5 capRound joinRound", "geom": f"{q:.1f},{y - 52:.1f} {q:.1f},{y - 10:.1f}"}))
                y -= 40
            if dp.enkel:
                self.b.funnet.add(dp.o)
                # the other family reads FLOW in a folder, and this is a point with no folder
                self.fil("freeTag/include/sensor/delta/hori_fan_up.px", x - 15, y - 140, 120, 130, {"slotPathMV": self.b.ord(dp.o), "slotPathKV": "slot:NA", "slotPathSP": "slot:NA", "slotPathSPK": "slot:NA", "slotPathPopup": self.b.ord(dp.o)}, {"Tag": dp.kode})
            else:
                r = nr.roller_mer(self.a.x.plant, dp.o, self.a.x.beskr)
                self.fil("freeTag/include/sensor/delta/hori_fan_up.px", x - 15, y - 140, 120, 130, {"slotPathMV": self.o(r.get("PV") or r.get("FLOW") or r.get("DP")), "slotPathKV": self.o(r.get("KV")), "slotPathSP": self.o(r.get("SP")),
                                                                                                  "slotPathSPK": self.o(r.get("SPK")), "slotPathPopup": self.o(dp.o)}, {"Tag": dp.kode})

    def _vifte_duo(self, d: _Del, x: float, y: float, hoyre: bool) -> None:
        """Two fans in one section, one above the other on the duct."""
        _, v, navn, _ = nabu_inc._duo("pump/inc_H_duo", "", self.a.x.plant, d.o, self.o, self.a.x.beskr)
        if not any(k.startswith("slotPath1") for k in v):
            v = {f"slotPath{i}{r}": "slot:NA" for i in (1, 2) for r in ("S", "D", "A", "C", "XS", "KMD")} | {f"slotPath{i}Popup": self.o(d.o) for i in (1, 2)}
            r = nabu_inc.roller(self.a.x.plant, d.o, self.a.x.beskr)
            v |= {f"slotPath1{k}": self.o(r.get(k)) for k in ("S", "D", "A", "C", "KMD")}
        v.setdefault("slotPath2KMD", "slot:NA")
        v.pop("slotPathXSA", None), v.pop("slotPathXSB", None)
        self.b.funnet.update(d.pkt)
        self.fil(f"freeTag/include/fan/duo/{'right' if hoyre else 'left'}.px", x + 5, y - 100, 80, 200, v, {"Tag1": navn.get("Tag1") or navn.get("nameJpA") or d.kode + "A", "Tag2": navn.get("Tag2") or navn.get("nameJpB") or d.kode + "B"})

    def spjeld(self, d: _Del | None, x: float, y: float) -> None:
        if d is not None and d.enkel and re.search(r"(?i)/ka_?(inntak|avtrekk)(/S)?$", nm._dec(d.o)):             # nothing but the signal to it: that is what tells which way it stands
            self.b.funnet.update(d.pkt)
            self.fil("freeTag/include/damper/hori_up.px", x, y - 110, 60, 150, {"slotPathC": "", "slotPathS": self.o(d.o)}, {"Tag": d.kode})
        elif d is not None:
            self.inc("damper/duct/inc_hori_O.px", x, y - 90, 60, 130, d)

    # ---- the recovery: x is its left side, the ducts are YAV and YTIL
    def gjenvinner(self, d: _Del | None, slag: str, x: float) -> float:
        """Draws it and returns how far right it reaches."""
        if slag == "ingen":
            return x - 20
        r = nabu_inc.roller(self.a.x.plant, d.o, self.a.x.beskr) if d and not d.enkel else {"C": d.o} if d else {}
        if d:
            c = next((p for p in d.pkt if re.fullmatch(r"(LX_|LR_|LV_|SM_)?(AO|C|AU|Aur)", nm._dec(p.rsplit("/", 1)[-1]))), None) or r.get("C")
            kv = next((p for p in d.pkt if re.fullmatch(r"Virkningsgrad|KV", nm._dec(p.rsplit("/", 1)[-1]))), None) or \
                next((p for p in d.pkt if re.search(r"virkningsgrad|gjenvinningsgrad", self.a.x.beskr.get(p, ""), re.I) and not re.search(r"lav|grense|minimum|alarm", self.a.x.beskr.get(p, ""), re.I)), None)
            self.b.funnet.update(d.pkt)
        else:
            c = kv = None
        feil = [p for p in d.pkt if self.a.x.art.get(p) == "bool" and re.search(r"(?:^|_)(?:A\d?|AL|Alarm|F|FF|Frost\w*)$|[Ff]eil$|[Ff]rostfare$", nm._dec(p.rsplit("/", 1)[-1]))] if d and not d.enkel else []
        feil.sort(key=lambda p: p != r.get("A"))
        if slag == "rotary":
            if d and c and kv:
                self.fil("beckhoff/TC2/include/coil/inc_vgv_rot.px", x, YAV - 40, 120, 330, {"slotPath": self.o(d.o), "slotPathC": self.o(c), "slotPathKV": self.o(kv)})
                self.feilmerker(feil, x + 31, YAV + 65, True)
            elif d:
                self.fil("freeTag/include/coil/vgv_rot.px", x + 50, YAV - 40, 80, 420, {"slotPathA": self.o(r.get("A")), "slotPathC": self.o(c), "slotPathKV": self.o(kv), "slotPathPopup": self.o(d.o)}, {"kompNavn": d.kode})
                self.feilmerker([p for p in feil if p != r.get("A")], x + 70, YAV + 307)
            else:
                self.ut.append(_bilde(x + 65, YAV - 40, 50, 330, "heat_recovery/rotary.svg"))
            return x + 120
        if slag == "cross":
            if d and c and kv:
                self.fil("beckhoff/TC2/include/coil/inc_vgv_cross.px", x, YAV - 40, 150, 330, {"slotPath": self.o(d.o), "slotPathC": self.o(c), "slotPathKV": self.o(kv)})
            else:
                self.ut.append(_bilde(x + 60, YAV - 40, 90, 330, "heat_recovery/cross.svg"))
                if d:
                    self.ut += self._navn_verdi(d.kode, x - 5, YAV + 60, c or kv, d.o)
            self.feilmerker(feil, x + 6, YAV + 65, True)
            return x + 150
        # two coils with a pumped loop between them
        deler = {k: None for k in ("4JP", "4QT", "4RT1", "4RT2", "4SB", "5RT1", "5RT2", "5SB")}
        v = {f"slotPath{k}": "slot:NA" for k in ("4JP", "4QT", "4RPb", "4RPbMV", "4RPbMV1", "4RPbSP", "4RPbSPK", "4RPbUteKomp", "4RT1", "4RT2", "4SB", "4XS", "5JpAlarm", "5JpStart", "5JpView", "5QT", "5RT1", "5RT2",
                                                "5SB", "5XS", "A", "AL", "AL1", "AL2", "CalculatedRecoveredEnergy", "CalculatedRecoveredPower", "CalculatedRecoveryEfficiency", "CalculatedRecoveryEfficiencyAlarm",
                                                "ControlOutput", "RunSignal", "Switch")}
        if d:
            v |= {"slotPathA": self.o(r.get("A")), "slotPathControlOutput": self.o(c), "slotPathRunSignal": self.o(r.get("S") or r.get("D")), "slotPathSwitch": self.o(r.get("KMD")), "slotPathCalculatedRecoveryEfficiency": self.o(kv)}
        jp = next((j for j in self.a.jp if j.nr.endswith("2") or re.search(r"gjenvinn|glykol", j.tekst)), None)
        if jp:
            jr = nabu_inc.roller(self.a.x.plant, jp.o, self.a.x.beskr)
            v |= {"slotPath5JpAlarm": self.o(jr.get("A")), "slotPath5JpStart": self.o(jr.get("S") or jr.get("D")), "slotPath5JpView": self.o(jp.o)}
        del deler
        self.fil("freeTag/include/coil/vgv_water_combi.px", x + 90 - 109.5, YAV - 70, 360, 360, v, {"CompName": d.kode if d else ""})
        if all(v[k] == "slot:NA" for k in ("slotPathControlOutput", "slotPathCalculatedRecoveryEfficiency", "slotPathCalculatedRecoveredPower", "slotPathCalculatedRecoveredEnergy")):
            # the module keeps its box for output and efficiency also when there is nothing to put in it: a copy without the box goes along
            xml = nk.modul_fil("px/freeTag/include/coil/vgv_water_combi.px") or ""
            uten = re.sub(r'\s*<BorderPane name="GridPane1".*?</BorderPane>', "", xml, count=1, flags=re.S)
            if uten != xml:
                self.ekstra["Include/vgv_water_combi.px"] = uten
                self.ut[-1].set("ord", f"file:^{self.a.mappe}/Include/vgv_water_combi.px")
        return x + 180

    def feilmerker(self, l: list[str], x: float, y: float, bort: bool = False) -> None:
        """The faults of one thing, under each other, or away from it to the left where the value stands under.
        More than four of them is a list, and a list has a page of its own."""
        for i, p in enumerate(l[:4]):
            self.feilmerke(p, x - 12 * i * bort, y + 12 * i * (not bort))

    def feilmerke(self, p: str, x: float, y: float) -> None:
        """Red when there is a fault, and nothing at all when there is none."""
        e = ET.Element("Picture", {"layout": f"{x:.1f},{y:.1f},10.0,10.0"})
        b = ET.SubElement(ET.SubElement(e, "ValueBinding", {"ord": self.o(p), "degradeBehavior": "hide", "popupEnabled": "false"}), "IBooleanToSimple", {"name": "image"})
        ET.SubElement(b, "Image", {"name": "trueValue", "value": f"module://{self.modul}/symbols/box/box_10x10_red.svg"})
        ET.SubElement(b, "Image", {"name": "falseValue", "value": "null"})
        ET.SubElement(e, "PopupBinding", {"ord": self.o(p), "degradeBehavior": "hide"})
        ET.SubElement(e, "ToolTipBinding", {"ord": self.o(p), "degradeBehavior": "hide", "toolTip": "%displayName%\n%description%\n%out.value%"})
        self.ut.append(e)

    def sfp(self, p: str, x: float, y: float) -> list[ET.Element]:
        """The specific fan power stands under the recovery."""
        n = ET.Element("Label", {"layout": f"{x:.1f},{y:.1f},50.0,20.0", "text": "SFP", "font": "12.0pt Tahoma", "foreground": "#404040", "halign": "right"})
        v = ET.Element("BoundLabel", {"layout": f"{x + 55:.1f},{y:.1f},110.0,20.0", "font": "12.0pt Tahoma", "foreground": "#404040", "halign": "left", "mouseOver": "highlight"})
        bl = ET.SubElement(v, "BoundLabelBinding", {"ord": self.o(p), "degradeBehavior": "hide", "popupEnabled": "false", "statusEffect": "none"})
        ET.SubElement(bl, "ObjectToString", {"name": "text", "format": "%out.value%"})
        ET.SubElement(v, "PopupBinding", {"ord": self.b.ord(p)})
        return [n, v]

    def sumalarmer(self, rader: list[tuple[str, str]], x: float, y: float) -> None:
        """The unit's own summed alarms: the word, a square, and what the square says."""
        boks = f"module://{self.modul}/symbols/box/box_10x10_"
        for i, (p, tekst) in enumerate(rader):
            self.ut.append(ET.Element("Label", {"layout": f"{x:.1f},{y + 24 * i:.1f},70.0,20.0", "text": tekst, "font": "bold 12.0pt Tahoma", "foreground": "#404040", "halign": "left"}))
            v = ET.Element("BoundLabel", {"layout": f"{x + 75:.1f},{y + 24 * i:.1f},120.0,20.0", "font": "12.0pt Tahoma", "foreground": "#404040", "halign": "left", "mouseOver": "highlight"})
            bl = ET.SubElement(v, "BoundLabelBinding", {"ord": self.o(p), "degradeBehavior": "hide", "popupEnabled": "false", "statusEffect": "none"})
            ET.SubElement(bl, "ObjectToString", {"name": "text", "format": "%out.value%"})
            im = ET.SubElement(bl, "IBooleanToSimple", {"name": "image"})
            ET.SubElement(im, "Image", {"name": "trueValue", "value": boks + "red.svg"})
            ET.SubElement(im, "Image", {"name": "falseValue", "value": boks + "white.svg"})
            ET.SubElement(v, "PopupBinding", {"ord": self.b.ord(p)})
            self.ut.append(v)

    def _navn_verdi(self, navn: str, x: float, y: float, p: str | None, popup: str) -> list[ET.Element]:
        n = nr._navn(x, y, 60, navn)
        ET.SubElement(n, "PopupBinding", {"ord": self.b.ord(popup)})
        ut = [n]
        if p:
            v = ET.Element("BoundLabel", {"layout": f"{x:.1f},{y + 20:.1f},60.0,20.0", "font": "12.0pt Tahoma", "foreground": "#404040", "mouseOver": "highlight"})
            bl = ET.SubElement(v, "BoundLabelBinding", {"ord": self.o(p), "degradeBehavior": "hide", "popupEnabled": "false", "statusEffect": "none"})
            ET.SubElement(bl, "ObjectToString", {"name": "text", "format": "%out.value%"})
            ET.SubElement(v, "PopupBinding", {"ord": self.b.ord(popup)})
            ut.append(v)
        return ut

    # ---- the coils: x is the left side of a 160 px column, the coil's middle is x + 80
    def batteri(self, kjol: bool, slag: str, x: float) -> None:
        a, d = self.a, (self.a.kjol if kjol else self.a.varme)
        if slag == "el" or slag == "dx":
            d = a.el or d if not kjol else d
            r = nabu_inc.roller(a.x.plant, d.o, a.x.beskr) if d and not d.enkel else {"C": d.o} if d else {}
            if d:
                self.b.funnet.update(d.pkt)
            if d and slag == "el":
                self.fil("freeTag/include/coil/el_boiler.px", x + 45, YTIL - 60, 70, 150, {"slotPathC": self.o(r.get("C")), "slotPathS": self.o(r.get("S")), "slotPathA": self.o(r.get("A")), "slotPathKMD": self.o(r.get("KMD"))},
                         {"KompNavn": self._kode(d)})
            else:
                self.ut.append(_bilde(x + 55, YTIL - 40, 50, 80, "coil/cool.svg" if kjol else "coil/heat_electric.svg"))
                self.ut += self._navn_verdi((d.kode if kjol else self._kode(d)) if d else ("DX" if kjol else "LE401"), x + 50, YTIL - 62, None, d.o if d else self.b.base)
                if d and r.get("C"):
                    self.ut += self._navn_verdi("", x + 50, YTIL + 22, r["C"], d.o)[1:]
            return
        # water: the include that shows the valve, the pump, the return sensor and the frost guard together
        bl, slag = slag == "2b", "2v" if slag == "2b" else slag
        rt5, rt4 = (a.retur_kjol, a.tur_kjol) if kjol else (a.retur, a.tur)
        for p in d.pkt if d else []:                                # LV400/RT55: the sensor on the pipe is kept with the coil
            if m := re.fullmatch(r"RT([45])\d+", nm._dec(p[len(d.o) + 1:])):
                if m.group(1) == "5" and rt5 is None:
                    rt5 = _Del(m.group(0), p, a.x)
                elif m.group(1) == "4" and rt4 is None:
                    rt4 = _Del(m.group(0), p, a.x)
        vakter = [] if kjol else [p for m in (r"QT_DI|QT", r"Frost_?Feil", r"Frost", r"Frost_?[Ff]are|FF") for p in (d.pkt if d else []) if a.x.art.get(p) == "bool" and re.fullmatch(m, nm._dec(p.rsplit("/", 1)[-1]))]
        qt = None if kjol else (a.frost.o if a.frost and not (vakter and re.search(r"QT(_DI)?$", vakter[0])) else None) or (vakter or [None])[0]
        jp = a._pumpe(kjol)
        under = {nm._dec(p.rsplit("/", 1)[-1]): p for p in d.pkt} if d else {}
        punkt = lambda q: "" if q is None else self.o(q.o if q.enkel else nabu_inc.roller(a.x.plant, q.o, a.x.beskr).get("PV") or q.pkt[0])
        kode = d.kode if d else ("SB402" if kjol else "SB401")
        if d and not kode.startswith("SB") and (sb := next((n for n in under if re.fullmatch(r"SB\d+", n)), None)):
            kode = sb                                            # LV400 with a valve in it that has a name of its own
        tall = re.sub(r"\D", "", kode) or "401"
        n5 = "5" + tall[1:]
        if d:
            self.b.funnet.update(d.pkt)
        # SB5xx and JP5xx stand in the return, unless the person says otherwise
        v_retur = self.side.get("kjol" if kjol else "varme") == "retur"
        p_retur = self.pumper.get("kjol" if kjol else "varme") == "retur"
        har_std = "SB_AU" in under and not (kjol and slag == "3v")
        if har_std:
            sti = "beckhoff/TC2/include/coil/" + ("inc_kb_2v.px" if kjol else f"inc_vb_{slag}.px")
            v = {"slotJP4": self.o(jp.o) if jp and {"Drift", "Feil"} & {nm._dec(p.rsplit("/", 1)[-1]) for p in jp.pkt} else self.o(d.o), "slotJP5": "slot:NA"}
            if not kjol:
                v["slotQT"] = self.o(qt)
            v |= {"slotRT4": punkt(rt4) or "slot:NA", "slotRT5": punkt(rt5) or "slot:NA", "slotSB4": self.o(d.o), "slotSB5": "slot:NA"}
            for ja, k4, k5 in ((v_retur, "slotSB4", "slotSB5"), (p_retur, "slotJP4", "slotJP5")):
                if ja:
                    v[k4], v[k5] = v[k5], v[k4]
        else:
            sti = f"freeTag/include/coil/water_{'cool' if kjol else 'heat'}_{slag}.px"
            r = nabu_inc.roller(a.x.plant, d.o, a.x.beskr) if d and not d.enkel else {"C": d.o} if d else {}
            if d and not r.get("C") and (c := next((p for p in d.pkt if re.search(r"(?:Pos|Pct|Output|Out)$", nm._dec(p.rsplit("/", 1)[-1])) and a.x.plant.art.get(p) == "num"), None)):
                r["C"] = c                                                  # ExtraClgPos
            jr = nabu_inc.roller(a.x.plant, jp.o, a.x.beskr) if jp else {k[3:]: under[q] for k, q in (("JP_S", "JP_DO"), ("JP_A", "JP_Feil"), ("JP_S", "JP_S"), ("JP_A", "JP_A")) if q in under}
            NA = "slot:NA"
            v = {"JP4slotPathS": self.o(jr.get("S") or jr.get("D")), "JP4slotPathA": self.o(jr.get("A")), "JP5slotPathS": NA, "JP5slotPathA": NA, "RT4slotPathPV": punkt(rt4) or NA, "RT5slotPathPV": punkt(rt5) or NA,
                 "SB4slotPathC": self.o(r.get("C")), "SB5slotPathC": NA}
            for ja, k4, k5 in ((v_retur, "SB4slotPathC", "SB5slotPathC"), (p_retur, "JP4slotPathS", "JP5slotPathS"), (p_retur, "JP4slotPathA", "JP5slotPathA")):
                if ja:
                    v[k4], v[k5] = v[k5], v[k4]
            if not (kjol and slag == "2v"):
                v["QTslotPathA"] = self.o(qt)
            if slag == "3v":
                v["slotPathPopup"] = self.o(d.o) if d else NA
        t = {"RT4": rt4.kode if rt4 else "RT4" + tall[1:], "RT5": rt5.kode if rt5 else "RT" + n5, "SB4": kode if kode.startswith("SB") else "SB" + tall, "SB5": "SB" + n5,
             "JP4": jp.kode if jp else "JP" + tall, "JP5": "JP" + n5}
        for ja, k4, k5 in ((v_retur, "SB4", "SB5"), (p_retur, "JP4", "JP5")):
            if ja:
                t[k4], t[k5] = t[k5], t[k4]
        if sti.endswith(("inc_kb_2v.px", "cool_2v.px")):
            t["LK"] = "LK" + tall
        else:
            t |= {"QT": a.frost.kode if a.frost else "QT" + tall, "LV": ("LK" if kjol else "LV") + tall}
        if d and re.fullmatch(r"L[VK]\d+", d.kode):                      # the coil has a name: it is not made from the valve's
            t |= {k: d.kode for k in ("LV", "LK") if k in t}
        if d and not re.search(r"\d", d.kode):                          # VB with SB_AU and JP_DO in it: the plant has no SB401, so the page shall not name one
            t |= {k: re.sub(r"\d+", "", t[k]) for k in ("SB4", "JP4") if k in t and (k == "SB4" or not jp or not re.search(r"\d", jp.kode))}
            t |= {k: d.kode for k in ("LV", "LK") if k in t}
            if "QT" in t and not a.frost:
                t["QT"] = "QT"
        self.fil(sti, x, YTIL - 60, 160, 250, v, t)
        if kjol and slag == "3v":
            # the module's three way cooling coil is drawn with the heating symbol: a copy with the right one goes along
            xml = nk.modul_fil("px/" + sti) or ""
            if "coil/heat.svg" in xml:
                self.ekstra["Include/water_cool_3v.px"] = xml.replace("coil/heat.svg", "coil/cool.svg")
                self.ut[-1].set("ord", f"file:^{self.a.mappe}/Include/water_cool_3v.px")
        if sti.startswith("freeTag") and slag == "3v":
            # the module's third way stops five short of the pipe on each side
            tur, ret = ns._farger("370" if kjol else "320")
            self.ut[-1:-1] = [ns._linje(x + 65, YTIL + 145, x + 70, YTIL + 145, ret), ns._linje(x + 90, YTIL + 145, x + 95, YTIL + 145, tur)]
        if slag == "2v":
            # one of the module's two families draws a line between the pipes here and the other hides it: it is there when there
            # is a bleed. With a pump it is between the pump and the valve, without one it keeps the pipes warm up to the valve
            xml = nk.modul_fil("px/" + sti) or ""
            strek = re.search(r'\s*<Line(?![^>]*visible="false")[^>]*geom="70\.0,185\.0 90\.0,185\.0"[^>]*/>', xml)
            y = 185.0 if jp or "JP_DO" in under else 227.0
            if strek and not (bl and y == 185.0):
                navn = sti.rsplit("/", 1)[-1].replace(".px", "_uten.px")
                self.ekstra[f"Include/{navn}"] = xml.replace(strek[0], "", 1)
                self.ut[-1].set("ord", f"file:^{self.a.mappe}/Include/{navn}")
            if bl and not (strek and y == 185.0):
                self.ut.append(ns._linje(x + 70, YTIL - 60 + y, x + 90, YTIL - 60 + y, "dodgerBlue" if kjol else "salmon"))
        self.feilmerker([p for p in vakter if p != qt], x + 146, YTIL - 38)

    @staticmethod
    def _kode(d: _Del) -> str:
        return d.kode if re.search(r"\d", d.kode) else d.kode + "/" + nm._dec(d.pkt[0][len(d.o) + 1:].split("/")[0]).split("_")[0] if d.pkt and len(d.pkt[0]) > len(d.o) else d.kode


def lerret(a: Aggregat, b: ns._Binder, s: dict) -> tuple[list[ET.Element], float, float, dict[str, str]]:
    """The ducts and everything on them: (elements, width, height, the px files they need)."""
    t = _Tegner(a, b)
    t.side, t.pumper = s.get("ventilside") or {}, s.get("pumper") or {}
    # ---- how far right things reach decides the width
    foran = 570.0 if s["gjenvinner"] != "glycol" else 640.0
    if s["gjenvinner"] == "ingen":
        foran = 380.0
    pos = foran
    koler = [("varme", s["varme"]), ("kjol", s["kjol"])]
    plass: list[tuple[str, str, float]] = []
    if s["vifte"] == "foer" and a.vifte_til:
        plass.append(("vifte", "", pos + 10))
        pos += 120
    for k, v in koler:
        if v != "ingen":
            plass.append((k, v, pos))
            pos += 160
    if s["vifte"] != "foer" and a.vifte_til:
        plass.append(("vifte", "", max(pos + 20, foran + 180 if s["varme"] != "ingen" or s["kjol"] != "ingen" else pos + 20)))
        pos = plass[-1][2] + 100
    til, av = list(a.til), list(a.av)
    gren = 140.0 if a.gren else 0.0
    ka = 65.0 if a.spjeld_av else 0.0
    w = max(BREDDE, pos + 10 + 60 * max(0, len(til) - 1) + 60 + gren + 120, 700 + 60 * len(av) + ka + 120 + gren)
    slutt = w - 120.0
    # a unit that only takes air out, or only brings it in, has the one duct
    bare_av = not a.vifte_til and bool(a.vifte_av) and not (til or a.inntak or a.etter or a.spjeld_inn or a.filter_til or a.gren) and s["gjenvinner"] == s["varme"] == s["kjol"] == "ingen"
    bare_til = not a.vifte_av and bool(a.vifte_til) and not (av or a.avkast or a.spjeld_ut or a.spjeld_av or a.filter_av or a.gren) and s["gjenvinner"] == "ingen"
    a.kun = "av" if bare_av else "til" if bare_til else ""
    # ---- the ducts first, so everything stands on top of them
    skille = 350.0 + (120 if s["gjenvinner"] == "rotary" else 105 if s["gjenvinner"] == "cross" else 122) - 32 if s["gjenvinner"] != "ingen" else next((x for k, _, x in plass if k == "varme"), foran) + 80
    kryss = s["gjenvinner"] == "cross"
    yinn, yut = (YAV, YTIL) if kryss else (YTIL, YAV)
    if kryss:
        # the two streams change place in the exchanger: fresh air in at the top left, exhaust out at the bottom left,
        # the ducts in the colours the symbol has where they meet it
        t.ut += [_kanal(slutt, YAV, 480, YAV, GUL), _kanal(430, YAV, 70, YAV, BLA), _kanal(slutt, YTIL, 480, YTIL, ROD), _kanal(430, YTIL, 70, YTIL, GUL)]
    else:
        t.ut += [_kanal(70, YAV, slutt, YAV, GUL), _kanal(skille, YTIL, 70, YTIL, BLA), _kanal(skille, YTIL, slutt, YTIL, ROD)]
        if s["gjenvinner"] == "ingen" and s["varme"] == "ingen":
            t.ut[-1].set("stroke", BLA)
        if bare_av:
            del t.ut[1:]
        elif bare_til:
            del t.ut[0]
    if bare_av or bare_til:
        t.ut += [_lag(_bilde(40, yut - 9.5, 20, 20, "arrow/filled_left_yellow.svg")), _lag(_bilde(slutt + 10, YAV - 9.5, 20, 20, "arrow/filled_left_yellow.svg"))] if bare_av else \
            [_lag(_bilde(40, yinn - 9.5, 20, 20, "arrow/filled_right_blue.svg")), _lag(_bilde(slutt + 10, YTIL - 9.5, 20, 20, "arrow/filled_right_red.svg"))]
    else:
        t.ut += [_lag(_bilde(40, yut - 9.5, 20, 20, "arrow/filled_left_yellow.svg")), _lag(_bilde(40, yinn - 9.5, 20, 20, "arrow/filled_right_blue.svg")),
             _lag(_bilde(slutt + 10, YAV - 9.5, 20, 20, "arrow/filled_left_yellow.svg")), _lag(_bilde(slutt + 10, YTIL - 9.5, 20, 20, "arrow/filled_right_red.svg"))]
    if a.gren:
        gx = slutt - 110
        t.ut += [_kanal(slutt, YTIL + 110, gx - 10, YTIL + 110, ROD), _kanal(gx, YTIL + 120, gx, YTIL, ROD), _kanal(gx, YAV - 90, gx, YAV + 10, GUL), _kanal(gx - 10, YAV - 90, slutt, YAV - 90, GUL),
                 _lag(_bilde(slutt + 10, YTIL + 100.5, 20, 20, "arrow/filled_right_red.svg")), _lag(_bilde(slutt + 10, YAV - 99.5, 20, 20, "arrow/filled_left_yellow.svg"))]
        t.spjeld(a.gren[0], gx + 30, YTIL + 110)
        t.spjeld(a.gren[1], gx + 30, YAV - 90)
    # ---- outside
    if b.ute:
        t.b.funnet.add(b.ute)
        t.fil("beckhoff/TC2/include/sensor/inc_vegg_H.px", 0, 0, 100, 60, {"slotPath": b.ord(b.ute), "slotPathSp": ""})
    if a.inntak:
        t.foler(a.inntak, 70, yinn - 100)
    if a.avkast:
        t.foler(a.avkast, 70, yut - 100)
    t.spjeld(a.spjeld_inn, 130, yinn)
    t.spjeld(a.spjeld_ut, 130, yut)
    if not bare_av and (a.filter_til or not bare_til):
        t.filter(a.filter_til, 245, yinn)
    t.vifte(a.vifte_av, a.dp_av, 225, yut, False, a.vifte_av2)
    # ---- the recovery and what comes after it
    ende = t.gjenvinner(a.gjenvinner, s["gjenvinner"], 350)
    if a.vakt_gj is not None:
        t.vakt(a.vakt_gj, 350 + (105 if s["gjenvinner"] == "cross" else 90), YAV - 40)
    if a.etter:
        t.foler(a.etter, 335.0 if s["gjenvinner"] == "ingen" else max(490.0, ende + 5), YTIL - 100)      # mixed air stands before the coils
    if not bare_til and (a.filter_av or not bare_av):
        t.filter(a.filter_av, 595 if s["gjenvinner"] != "glycol" else 680, YAV)
    for k, v, x in plass:
        if k == "vifte":
            t.vifte(a.vifte_til, a.dp_til, x, YTIL, True, a.vifte_til2)
        else:
            t.batteri(k == "kjol", v, x)
    # ---- the sensors towards the building, from the end inwards
    kant = slutt - 60 - gren
    for i, d in enumerate(til):
        t.foler(d, kant - 60 * i, YTIL - 100)
    t.spjeld(a.spjeld_av, kant - 5, YAV)
    for i, d in enumerate(av):
        t.foler(d, kant - ka - 60 * i, YAV - 100)
    if (sfp := next((p for p in a.x.beskr if p.startswith(a.x.base + "/") and re.fullmatch(r"SFP(_\w+)?", nm._dec(p.rsplit("/", 1)[-1])) and a.x.art.get(p) == "num"), None)) and s["gjenvinner"] != "ingen":
        t.ut += t.sfp(sfp, 350 if s["gjenvinner"] == "rotary" else 380, YTIL + 60)
    if nabu_gold.er_gold(a.x.beskr, a.x.base):
        t.sumalarmer([(q, tekst) for sti, tekst in nabu_gold.SUMALARM if (q := next((p for p in a.x.beskr if nm._dec(p) == f"{a.x.base}/{sti}" or nm._dec(p[len(a.x.base) + 1:]) == sti), None))], 40, HOYDE - 60)
    # ---- the rest of what the rule book knows: a row under the ducts
    h = HOYDE
    rest = [d for d in a.deler if not d.brukt and d.regel and d.regel.sted in ("kanal", "eget", "hoved", "topp", "batteri") and d.regel.slag in nr.SLAG
            and not re.search(r"\bvav\b|\bcav\b|extra ?sensor|extra (unit|sequence)|reserve|room|\brom\b|manual", d.tekst) and d.pre not in ("XO", "XX", "OS")]
    if rest:
        x, y = 40.0, HOYDE + 10
        t.ut.append(ET.Element("Label", {"layout": f"20.0,{y:.1f},300.0,20.0", "text": "Annet på aggregatet", "font": "bold 12.0pt Tahoma", "foreground": "silver", "halign": "left"}))
        n0 = len(t.ut)
        hoyest = max(nr.SLAG[d.regel.slag].h for d in rest[:14])                 # they stand on one line, as they do along a duct
        for d in rest[:14]:
            sl = nr.SLAG[d.regel.slag]
            r = nr.roller_mer(a.x.plant, d.o, a.x.beskr) if not d.enkel else {"PV": d.o, "C": d.o, "S": d.o, "A": d.o}
            t.b.funnet.update(d.pkt)
            t.ut += nr.lag_del(d.regel.slag, d.kode, x, y + 24 + hoyest - sl.h, r, d.o, b.ord)
            d.brukt = True
            x += max(110.0, sl.w + 30)
        h += 40 + max([nr.SLAG[d.regel.slag].h for d in rest[:14]] + [bx[3] - y - 30 for e in t.ut[n0:] if (bx := ns._boks(e))])
    return t.ut, w, h, t.ekstra


# --------------------------------------------------------------------------- the page
def _hovedlerret(rot: ET.Element) -> ET.Element | None:
    for c in rot.iter("CanvasPane"):
        try:
            w, h = (float(v) for v in (c.get("viewSize") or "0,0").split(",")[:2])
        except ValueError:
            continue
        if h >= 500 and w >= 900:
            return c
    return None


def _lagdef(rot: ET.Element) -> None:
    """The duct layer the lines are tagged with has to be declared in the page."""
    if any(l.get("name") == "ventLines" for l in rot.iter("layer")):
        return
    l = rot.find("layers")
    if l is None:
        l = ET.Element("layers")
        i = next((i for i, e in enumerate(rot) if e.tag == "content"), len(rot))
        rot.insert(i, l)
    ET.SubElement(l, "layer", {"name": "ventLines", "status": "normal"})


def _har_kort(rot: ET.Element) -> int:
    return sum(1 for c in rot.iter("CanvasPane") if (c.get("viewSize") or "").startswith(("350.0,", "350,")) and c.find("PxInclude") is not None)


def _egne_kort(spec: dict, a: Aggregat, b: ns._Binder) -> list[ET.Element]:
    """Cards from the unit's own points, for a unit whose names no page knows: one for the unit, one per part."""
    x = nk.modul_fil(f"px/{nk.px_prefiks()}/view/templates/view_system_320.px") or nk.modul_fil("px/beckhoff/TC2/view/templates/view_system_320.px")
    if not x:
        return []
    mal = ns._Mal(x)
    ut = []
    grupper: list[tuple[str, list[str]]] = []
    dekket: set[str] = set()
    for navn, d in (("Tilluftsvifte", a.vifte_til), ("Avtrekksvifte", a.vifte_av), ("Varmegjenvinner", a.gjenvinner), ("Varmebatteri", a.varme or a.el), ("Kjølebatteri", a.kjol)):
        if d and not d.enkel:
            grupper.append((f"{navn} {d.kode}", d.pkt))
            dekket |= set(d.pkt)
    if nabu_gold.er_gold(a.x.beskr, a.x.base):
        sti = {nm._dec(p[len(a.x.base) + 1:]): p for p in a.x.beskr if p.startswith(a.x.base + "/")}
        sti = {re.sub(r"^(JV[45]0)\d/", r"\1/", k): p for k, p in sti.items()} | sti
        for tittel, linjer in nabu_gold.KORT:
            rader = [(art, tekst, sti[n], "") for art, tekst, n in linjer if n in sti]
            for r in rader:
                b.funnet.add(r[2])
            k = ns._kort(mal, a.x, rader, b) if rader else None
            if k is not None:
                if (tt := next((e for e in k.iter("BoundLabel") if "bold 14" in e.get("font", "")), None)) is not None:
                    tt.set("text", tittel)
                    ikon = nabu_gold.IKON.get(tittel, "")
                    if nk.modul_fil(ikon) and (cv := k.find(".//CanvasPane")) is not None:
                        lx = [float(v) for v in tt.get("layout").split(",")]
                        tt.set("layout", f"{lx[0] + 32:.1f},{lx[1]:.1f},{lx[2] - 32:.1f},{lx[3]:.1f}")
                        cv.append(ET.Element("Picture", {"layout": f"{lx[0]:.1f},{lx[1]:.1f},28.0,28.0", "image": f"module://{nk.modulnavn()}/{ikon}", "scale": "fitRatio"}))
                ut.append(k)
        return ut
    system = [p for p in a.x.beskr if p not in dekket and not _ROMMAPPE.match(nm._dec(p[len(a.x.base) + 1:].split("/")[0] if p.startswith(a.x.base + "/") else ""))]
    grupper.insert(0, ("Drift og temperatur", system))
    for tittel, pkt in grupper:
        rader = []
        for p in pkt:
            n = nm._dec(p.rsplit("/", 1)[-1])
            t = a.x.beskr.get(p, "").split(" - ")[-1].strip() or n
            if a.x.art.get(p) == "bool":
                continue
            if re.search(r"^sp(?!enn)|_sp$|settp|^SP\d?$", n, re.I) and not re.search(r"spk|akt", n, re.I):
                rader.append(("sp", t[:1].upper() + t[1:], p, ""))
            elif re.search(r"spk$|sp_?akt|akt_?sp", n, re.I):
                rader.append(("spk", t[:1].upper() + t[1:], p, p.rsplit("/", 1)[0]))
            elif re.fullmatch(r"kmd|auto|am|modus|vender|sysvender\w*", n, re.I):
                rader.append(("sp", t[:1].upper() + t[1:], p, ""))
        if not rader:
            continue
        rader = ns._i_rekke(ns._radnavn(rader)) if tittel != "Drift og temperatur" else rader
        rader = rader[:12]
        for r in rader:
            b.funnet.add(r[2])
        k = ns._kort(mal, a.x, rader, b)
        if k is not None:
            tt = next((e for e in k.iter("BoundLabel") if "bold 14" in e.get("font", "")), None)
            if tt is not None:
                tt.set("text", tittel)
            ut.append(k)
    return ut


def side(spec: dict, an: dict, s: dict):
    """The finished page of one unit, or None when there is no module to draw from or no unit to draw."""
    import nabu_px as nx
    if not nk.har_modul():
        return None
    a = Aggregat(spec, an, s)
    if not a.x.plant or not a.er_aggregat():
        return None
    st = a.styring()
    # a unit with controls of its own has cards made for it. The pages of earlier plants were made for theirs
    t = nm.beste(spec, an, s) if (spec.get("valg") or {}).get("maler", True) and not nabu_gold.er_gold(a.x.beskr, a.x.base) else None
    kilde = getattr(t, "kilde", None)
    if t is None:
        mal = next((k for k in nm.kandidater("360") if k["navn"].startswith("modul:") and {"cross": "cross", "glycol": "glycol"}.get(st["gjenvinner"], "rotary") in k["navn"]), None)
        r = nm.tilpass(mal, a.x.plant, a.nr, nx._mappe_for(spec)) if mal else None
        if not r:
            return None
        t = nx.Tegning(1300, 650, a.nr)
        t.xml, t.mangler, t.ekstra, kilde = r["xml"], [], r["ekstra"], mal["navn"]
    p0 = next((p for k in s["komp"].values() for p in k["punkter"]), None)
    b = ns._Binder(a.x.base, ns._utefoler(spec, an, p0["enhet"] if p0 else None))
    rot = ET.fromstring(t.xml.encode("utf-8"))
    c = _hovedlerret(rot)
    if c is None:
        return None
    el, w, h, ekstra = lerret(a, b, st)
    if kilde and not kilde.startswith("modul:"):
        deres, vaar = _leser(c), _leser(el)
        borte = [q for q in t.mangler if not q.startswith("..") and not q.startswith("notat")]
        kjent = any(q.get("fra") and q["navn"] in s["enheter"] for q in spec.get("_aggregat") or ())
        if deres >= 12 and len(borte) <= (0.25 if kjent else 0.05) * deres:
            # somebody has drawn this very kind of unit, and it is all here. When it shows more than ours it is used as it is
            egen = a.x.v.get("tegning") or ("egen" if deres > 1.3 * vaar else "nabu")
            st = dict(st, tegning=egen, tegnet=Path(t.fil or "").stem)
            if egen == "egen":
                ny = _som_den_er(rot, t, a)
                ny.styring = st
                return ny
    skygge = [e for e in c if e.tag == "WebWidget"]
    for e in list(c):
        c.remove(e)
    for e in el + skygge:
        c.append(e)
    c.set("viewSize", f"{w:.1f},{h:.1f}")
    c.attrib.pop("visible", None)                        # the page it is made from may have had its drawing turned off
    _lagdef(rot)
    _tittel(rot, a, an)
    if _har_kort(rot) < 2:
        _bytt_kort(rot, ns._jevnhoye(_egne_kort(spec, a, b)))
    ny = nx.Tegning(int(w), int(h), a.nr)
    ET.indent(rot, space="  ")
    ny.xml = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n' + ET.tostring(rot, encoding="unicode")
    ny.mangler = sorted(b.mangler)
    ny.ekstra = {k: v for k, v in (getattr(t, "ekstra", None) or {}).items() if "/" + k in ny.xml} | ekstra
    ny.kilde = kilde
    ny.relativ = ny.base = a.x.base
    ny.styring = dict(st, kapasitet="%Kapasitet%" in ny.xml)
    funnet = set(b.funnet)
    for o in re.findall(r"=s:slot\$3a([^|\"]+)", ny.xml) + re.findall(r'ord="slot:([^"/|][^"|]*)', ny.xml):
        funnet.add(ns.posixpath.normpath(a.x.base + "/" + nm._dec(o)) if "$" in o else ns.posixpath.normpath(a.x.base + "/" + o))
    ny.f = [{"t": "inc", "fil": "mal", "x": 0, "y": 0, "w": 0, "h": 0, "navn": a.nr, "vars": {str(i): "slot:" + o for i, o in enumerate(sorted(funnet)) if not o.endswith("/NA")}}]
    return ny


def _leser(deler) -> int:
    """How many signals a drawing shows."""
    x = "".join(ET.tostring(e, encoding="unicode") for e in deler)
    return len(set(re.findall(r"=s:slot\$3a([^|\"]+)", x)) | set(re.findall(r'ord="slot:([^"/|][^"|]*)', x)))


def _som_den_er(rot: ET.Element, t, a: Aggregat):
    """A page of the user's own that fits the unit signal for signal is used as it stands. What it says about the place it
    was drawn for goes: the floor, and the rooms, which get the name of the zone they are bound to."""
    import nabu_px as nx
    c = _hovedlerret(rot)
    lx = lambda e: [float(v) for v in (e.get("layout") or "0,0,0,0").split(",")]
    soner = [(lx(e), m.group(1)) for e in c.iter("PxInclude") if (m := re.search(r"=s:slot\$3a([A-Za-zÆØÅæøå]+_?\d*)\$2f", e.get("variables", ""))) and not re.match(r"[A-ZÆØÅ]{2,3}\d", m.group(1))]
    for e in c.iter():
        if e.tag in ("Label", "BoundLabel") and re.match(r"\s*(Rom|Plan)\s+\S+\s*$", e.get("text") or ""):
            x, y = lx(e)[:2]
            n = min(soner, key=lambda q: abs(q[0][0] - x) + abs(q[0][1] - y), default=None)
            e.set("text", n[1].replace("_", " ") if n and abs(n[0][0] - x) + abs(n[0][1] - y) < 150 else "")
    for p in list(rot.iter()):
        for e in list(p):
            if e.tag in ("Label", "BoundLabel") and re.fullmatch(r"\s*(Plan|Etasje|Etg\.?|\d+\.? ?etg\.?)\s*\w{0,3}\s*", e.get("text") or "") and not len(e):
                p.remove(e)
    ny = nx.Tegning(*(int(float(v)) for v in c.get("viewSize").split(",")[:2]), a.nr)
    ny.xml = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n' + ET.tostring(rot, encoding="unicode")
    # the number of the unit it was drawn for, in the title and wherever it stands: 365.012, and AGG-012
    if g := re.search(r'text="\s*(3[1-7]\d)[._](\d{2,4})\s*\|?\s*(?=[^"]*"[^>]*bold (?:2[4-9]|3\d))', ny.xml):
        ny.xml = ny.xml.replace(g.group(0), f'text="{a.nr} | ')
        ny.xml = re.sub(r'((?:text|value)="[^"]*?)\b' + g.group(1) + r"([._])" + g.group(2) + r"\b", lambda m: m.group(1) + a.nr.replace(".", m.group(2)), ny.xml)
        if len(g.group(2)) == 3:
            ny.xml = re.sub(r'(text="[^"\d]*[A-Za-zÆØÅ][- ]?)' + g.group(2) + r"(?=\D)", lambda m: m.group(1) + a.nr.rsplit(".", 1)[-1], ny.xml)
    steder = {w for d in Path(t.fil or "").parts for w in re.findall(r"\w{3,}", d.lower().replace("_", " "))}
    if (m := re.search(r'text="' + re.escape(a.nr) + r'\s*\|([^"|]+)"', ny.xml)) and (a.x.v.get("navn") or {w.lower() for w in re.findall(r"\w{3,}", m.group(1))} & steder):
        ny.xml = ny.xml.replace(m.group(0), f'text="{a.nr} | {a.x.v.get("navn") or "Ventilasjonsaggregat"}"')
    ny.mangler, ny.ekstra, ny.kilde, ny.f = [], t.ekstra, t.kilde, t.f
    ny.relativ = ny.base = a.x.base
    return ny


def bare_soner(spec: dict, an: dict, s: dict) -> bool:
    """A controller that only has the dampers and rooms of a unit: no fan, no coil, no recovery."""
    if not nk.har_modul():
        return False
    a = Aggregat(spec, an, s)
    return bool(a.x.plant) and not a.er_aggregat() and not a.gjenvinner and not a.varme


def _tittel(rot: ET.Element, a: Aggregat, an: dict) -> None:
    """360.001 | Ventilasjonsaggregat Bygg A, or the name the user gave it."""
    e = next((e for e in rot.iter("BoundLabel") if re.match(r"^\s*3\d\d[.\d]*\s*[|\-]", e.get("text", ""))), None) or \
        next((e for e in rot.iter("BoundLabel") if re.search(r"\b3\d\d[.\d]*\b", e.get("text", "")) and re.match(r"bold (2[4-9]|3\d)", e.get("font", ""))), None)      # Eksempelgata 1 | 360.001: the place first
    if e is None:
        return
    navn = a.x.v.get("navn")
    if not navn:
        ledd = [nm._dec(d) for d in a.x.base.split("/points/", 1)[-1].split("/")]
        i = next((i for i, d in enumerate(ledd) if re.fullmatch(r"3\d\d", d)), 0)
        pre = nm.sted_tekst(ledd[:i])
        bygg = (f" Bygg {pre}" if re.fullmatch(r"[A-ZÆØÅ/]{1,4}", pre) else f" {pre}") if pre else ""
        kompakt = "Røykavtrekk" if getattr(a, "royk", False) else {"av": "Avtrekksvifte", "til": "Tilluftsvifte"}[a.kun] if getattr(a, "kun", "") else "Kompakt-ventilasjonsaggregat" if re.search(r"kompakt", e.get("text", ""), re.I) else "Ventilasjonsaggregat"
        navn = kompakt + bygg
    e.set("text", f"{a.nr} | {navn}")
    for st in rot.iter("String"):                           # and the log goes by the same name, not by the floor of another building
        if st.get("name") == "title" and re.match(r"^\s*3\d\d\.\d+(?!\d)", st.get("value", "")):
            st.set("value", f"{a.nr} | {navn}")
    # the title runs as wide as the drawing under it, with the line about the controller at its right end
    cv, hoved = next((c for c in rot.iter("CanvasPane") if e in list(c)), None), _hovedlerret(rot)
    if cv is None or hoved is None:
        return
    w, h = hoved.get("viewSize").split(",")[0], cv.get("viewSize", "0,80").split(",")[1]
    cv.set("viewSize", f"{w},{h}")
    hoyre = next((x for x in cv if x.tag == "BoundLabel" and x.get("halign") == "right" and x.get("layout")), None)
    if hoyre is not None:
        lx = [float(v) for v in hoyre.get("layout").split(",")]
        hoyre.set("layout", f"{float(w) - lx[2]:.1f},{lx[1]:.1f},{lx[2]:.1f},{lx[3]:.1f}")
        lx = [float(v) for v in e.get("layout", "0,0,0,0").split(",")]
        e.set("layout", f"{lx[0]:.1f},{lx[1]:.1f},{float(w) - 380 - lx[0]:.1f},{lx[3]:.1f}")


def _bytt_kort(rot: ET.Element, kort: list[ET.Element]) -> None:
    """The unit's own cards where the template's stood, after the bar that says Betjening."""
    flyt = rot.find(".//FlowPane")
    if flyt is None or not kort:
        return
    barn = list(flyt)
    i = next((i for i, rp in enumerate(barn) if any(e.get("text") == "Betjening" for e in rp.iter("BoundLabel"))), None)
    if i is None:
        return
    j = i + 1
    while j < len(barn) and (cv := barn[j].find(".//CanvasPane")) is not None and (cv.get("viewSize") or "").startswith(("350.0,", "350,")):
        flyt.remove(barn[j])
        j += 1
    for n, k in enumerate(kort):
        flyt.insert(i + 1 + n, k)
