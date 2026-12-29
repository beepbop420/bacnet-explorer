"""A Statsbygg plant read from its list: buildings, systems, components, rooms, circuits, and what each thing is for.

The marks say where a thing is, 04_RTB02 is a water sensor on the supply side, and the texts say which one it is: the
supply of the radiator circuit. Both are used, for the numbers differ from plant to plant and the words do not."""
from __future__ import annotations

import re

NAVN = {"3601": "Luftbehandlingsaggregat", "3602": "Avtrekksvifte", "3620": "Avtrekksvifte", "3200": "Varmekurs", "3500": "Kjølekurs", "3103": "Tappevannskurs", "3101": "Pumpekum", "7320": "Snøsmelteanlegg",
        "4320": "Hovedfordeling", "4330": "Underfordeling el-kraft", "4340": "Underfordeling driftstekniske anlegg", "4430": "Nødlys", "4610": "Reservekraft", "4620": "UPS", "4710": "Solceller", "5420": "Brannalarm",
        "5460": "Nødsignal", "5640": "Romstyring", "6210": "Heis", "7310": "Avløp og pumpekum", "7440": "Utelys", "7450": "Varmekabler", "3810": "Basseng", "2370": "Solavskjerming"}


class P:
    """A point: where it is, seen from its system, and what it is."""

    def __init__(self, o: str, slot: str, beskr: str, art: str, tilst: str, enh: str):
        self.o, self.slot, self.beskr, self.art, self.tilst, self.enh = o, slot, beskr, art, tilst, enh
        self.abs, self.leses = "", False                  # an input can be read and never set
        auto = next((int(m[1]) for x in (tilst or "").split("|") if (m := re.match(r"\s*(\d+)\s*=\s*auto", x, re.I))), 1)
        self.auto = auto


class K:
    """A component: RTB02 under 04."""

    def __init__(self, under: str, komp: str, mappe: str, navn: str):
        self.under, self.komp, self.mappe, self.navn = under, komp, mappe, navn
        self.a, self.nn = komp[:2], int((re.search(r"\d+$", komp) or ["0"])[0][-2:])
        self.punkter: dict[str, P] = {}
        self.merker: list[str] = []

    def sett_navn(self, s: "System") -> None:
        """The mark on the thing: what most of its points say, as long as it is that kind of thing. A curve that was
        marked with the valve it runs does not make a valve of the sensor."""
        import nabu_statsbygg as sb
        rette = [m for m in self.merker if m[:2] == self.a]
        self.navn = max(set(rette), key=lambda m: (rette.count(m), m)) if rette else sb._fysisk_komp({"komp": self.komp, "kode": s.kode, "under": self.under}) or self.komp

    def p(self, *navn: str) -> P | None:
        return next((self.punkter[n] for n in navn if n in self.punkter), None)

    def maalt(self) -> P | None:
        return self.p("PV", "MV", "MV1", "KV") or next((p for n, p in self.punkter.items() if re.match(r"(MV|PV)", n)), None) or (self.p("A", "AL", "D") if self.a in ("QD", "QT", "RY", "QF", "QH") else None)

    @property
    def tekst(self) -> str:
        return " ".join(p.beskr for p in self.punkter.values()).lower()


class System:
    def __init__(self, bygg: str, kode: str, nr: str, base: str):
        self.bygg, self.kode, self.nr, self.base = bygg, kode, nr, base
        self.k: dict[tuple[str, str], K] = {}
        self.felles: dict[str, P] = {}
        self.navn = ""

    @property
    def id(self) -> str:
        return f"{self.kode[:3]}.{self.nr}"


class Anlegg:
    """The plant read from the list: buildings, systems, rooms, meters, controllers."""

    def __init__(self, spec: dict, kart):
        import nabo_bog as nb
        import nabu_px as nx
        import nabu_statsbygg as sb
        self.spec, self.systemer, self.rom, self.enheter = spec, {}, {}, []
        self.valg = (spec.get("valg") or {}).get("statsbygg") or {}
        self.alarmmappe = nb.slot(nx._mappe_for(spec).rsplit("/", 1)[-1])
        self.eiendommer = "/Drivers/Eiendommer"                    # where their stations keep the pages that belong to no controller
        self.oversikt = f"{self.eiendommer}/{self.alarmmappe}/Bygg$20oversikt"
        egne = (spec.get("valg") or {}).get("sys") or {}
        for e in spec.get("enheter") or []:
            navn = (e.get("navn") or "Enhet").strip() or "Enhet"
            rot = nx._enhet_ord(spec, navn)[5:]
            us = {"navn": navn, "rot": rot, "bygg": {}, "syst": set(), "p": {}}
            self.enheter.append(us)
            for f in e.get("rader") or []:
                if len(f) < 36 or f[35] not in kart.plass:
                    continue
                deler, c = kart.plass[f[35]]
                m = sb.les(".".join(deler))
                if not m:
                    continue
                o = rot + "/points/" + "/".join(nb.slot(x) for x in deler)
                art = {"3": "bool", "4": "bool", "5": "bool", "13": "enum", "14": "enum", "19": "enum"}.get(str(f[4]), "num")
                b = nb.vis_tekst(str(f[10] or "")) if f[10] else ""
                if re.fullmatch(r"\d{6}_\w+", b):                                # the name of the object, where nobody wrote a text
                    b = ""
                us["bygg"][m["bygg"]] = us["bygg"].get(m["bygg"], 0) + 1
                if m["ou"]:
                    us["p"]["_".join(m["rest"])] = o
                    continue
                us["syst"].add(f"{m['kode'][:3]}.{m['nr']}")
                merke = sb.tfm(".".join(deler), c)
                if m["rom"]:
                    r = self.rom.setdefault((m["bygg"], m["rom"]), {"mappe": rot + "/points/" + "/".join(nb.slot(x) for x in deler[:4]), "p": {}, "k": {}})
                    p = P("", m["funk"], b, art, str(f[9]), str(f[7]))
                    p.abs = o
                    r["p"].setdefault((m["under"], m["komp"], m["funk"]), p)
                    r["k"].setdefault((m["under"], m["komp"]), merke.get("tfmKomponent") or m["komp"])
                    continue
                n = (m["bygg"], m["kode"], m["nr"], navn if self._flere(spec, m, navn) else "")
                base = rot + "/points/" + "/".join(nb.slot(x) for x in deler[:3])
                s = self.systemer.setdefault(n, System(m["bygg"], m["kode"], m["nr"], base))
                p = P("slot:" + o[len(base) + 1:] if o.startswith(base + "/") else "station:|slot:" + o, m["funk"], b, art, str(f[9]), str(f[7]))
                p.abs, p.leses = o, str(f[4]) in ("0", "3", "13", "12", "23", "24")
                if not m["komp"] or not re.fullmatch(r"[A-ZÆØÅ]{2,3}\d{2,6}", m["komp"]):
                    s.felles[(m["under"], m["komp"], m["funk"])] = p
                    continue
                k = s.k.get((m["under"], m["komp"]))
                if k is None:
                    k = s.k[(m["under"], m["komp"])] = K(m["under"], m["komp"], p.o.rsplit("/", 1)[0], merke.get("tfmKomponent") or m["komp"])
                k.punkter.setdefault(m["funk"], p)
                k.merker.append(merke.get("tfmKomponent") or "")
        for s in self.systemer.values():
            for k in s.k.values():
                k.sett_navn(s)
            # two things with the mark of one: the number tells them apart
            for k in s.k.values():
                if any(q is not k and q.a == k.a and q.navn == k.navn and q.nn != k.nn for q in s.k.values()) and re.search(r"\d\d$", k.navn):
                    k.nytt = f"{k.navn[:-2]}{k.nn:02d}"
            for k in s.k.values():
                k.navn = getattr(k, "nytt", k.navn)
            v = egne.get(s.id) or {}
            s.navn = str(v.get("navn") or "") or self._navn(s)
            s.betjener = str(v.get("betjener") or "")

    @staticmethod
    def _flere(spec: dict, m: dict, navn: str) -> bool:
        return False

    @staticmethod
    def _navn(s: System) -> str:
        t = " ".join(k.tekst for k in s.k.values())
        if s.kode == "3601":
            g = gjenvinner(s)
            return NAVN["3601"] + {"rotor": " med roterende varmegjenvinner", "kryss": " med kryssveksler", "batteri": " med batteriveksler"}.get(g, "")
        if s.kode == "3200":
            if any(k.a in ("IK", "IE", "IF", "IB", "IP", "IO") for k in s.k.values()):
                kilder = [n for a, n in (("IK", "varmepumpe"), ("IE", "elkjel"), ("IP", "gasskjel"), ("IF", "biokjel"), ("IB", "oljekjel"), ("IO", "tilskuddskjel")) if any(k.a == a for k in s.k.values())]
                return "Energisentral, " + " og ".join(kilder)
            if re.search(r"fjernvarme", t):
                return "Energisentral, fjernvarme"
            if len(kurser(s)) > 1:
                return "Varmekurs hovedkrets"
            for ordet, navn in (("gulvvarme", "Gulvvarmekurs"), ("radiator", "Radiatorkurs"), ("ventilasjon", "Varmekurs ventilasjon"), ("gatevarme", "Gatevarmekurs"), ("snøsmelt", "Snøsmeltekurs")):
                if ordet in t:
                    return navn
        return NAVN.get(s.kode, "System")


def gjenvinner(s: System) -> str:
    t = " ".join(k.tekst for k in s.k.values() if k.a in ("LX", "LR", "XM", "KA", "JP", "SB"))
    if any(k.a in ("JP", "SB") and 30 <= k.nn < 40 for k in s.k.values()):
        return "batteri"
    if re.search(r"kryss|bypass", t) or any(u == "03" and n.startswith("KAA") for u, n in s.k):
        return "kryss"
    if re.search(r"roter|rotor", t) or any(k.a in ("LX", "XM") for k in s.k.values()) or any(k.a == "LR" and re.search(r"gjenvinner|varmegjv", k.tekst) for k in s.k.values()):
        return "rotor"
    return ""


def kurser(s: System) -> list[int]:
    """The circuits in a water system: the numbers that have a valve or a pump of their own besides the main one."""
    v = {k.nn for (u, n), k in s.k.items() if n.startswith("SBB") and u in ("04", "05") and k.nn < 10}
    pu = {k.nn for (u, n), k in s.k.items() if n.startswith("JPA") and u == "04"}
    f = {k.nn for (u, n), k in s.k.items() if n.startswith("RTB") and u == "04"}
    ut = sorted((v & (pu | f)) | ((pu & f) - {1} if len(pu) > 1 else set()))
    # the one that says it is the main line is the main line, when there are others
    hoved = {n for n in ut if re.search(r"hovedstokk|hovedpumpe|hovedkurs|hovedkrets", " ".join(k.tekst for k in s.k.values() if k.nn == n and k.a in ("JP", "SB")))}
    return [n for n in ut if n not in hoved] if len(ut) - len(hoved) > 0 else ut


_KURSORD = (("gulvvarme", "GULVVARMEKURS"), ("radiator", "RADIATORKURS"), ("ventilasjon", "VENTILASJON"), ("gatevarme", "GATEVARMEKURS"), ("snøsmelt", "SNØSMELTEKURS"), ("tappevann", "TAPPEVANN"), ("fancoil", "FANCOILS"), ("kjølebaf", "KJØLEBAFLER"), ("datarom", "DATAROM"))


def _kursord(t: str) -> str:
    return next((ordet for ordet, _ in _KURSORD if ordet in t), "")


def _kursnavn(s: System, n: int) -> str:
    """What the circuit is called: what its pump and its valve say, then what its sensor says."""
    for slag in (("JP", "SB"), ("RT",)):
        o = _kursord(" ".join(k.tekst for (u, q), k in sorted(s.k.items()) if k.nn == n and k.a in slag and u != "05"))
        if o:
            return dict(_KURSORD)[o]
    return f"KURS {n:02d}"


def _retur(s: System, n: int) -> K | None:
    """The return sensor of a circuit: the one with its name, else the one with its number when that says nothing else."""
    navn = _kursnavn(s, n)
    fri = [k for (u, q), k in sorted(s.k.items()) if u == "05" and q.startswith("RTB")]
    samme = lambda k: (o := _kursord(k.tekst)) and dict(_KURSORD)[o] == navn
    k = next((k for k in fri if samme(k) and k.nn == n), None) or next((k for k in fri if samme(k)), None) or next((k for k in fri if k.nn == n and not _kursord(k.tekst) and "hoved" not in k.tekst), None)
    return k
