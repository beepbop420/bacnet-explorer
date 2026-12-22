"""The pages over the systems of a Statsbygg plant: the property, the building, systems, rooms, meters, technical signals
and controllers. The frame, the cards and the rows are those of the delivered plant (nabu_maler/statsbygg); a row that
looks for a signal another place than this plant has it, is written once more with the right place in it."""
from __future__ import annotations

import copy
import re
import xml.etree.ElementTree as ET

import nabu_kilder
from nabu_sbanlegg import NAVN, Anlegg, K, P, System
from nabu_sbmal import ALIAS, INC, MAPPE, MOD, Side, _absolutt, _logg, _luftroller, _tekst, felles_p, med_modul
from nabu_sbvann import Stokk, hoved, kursene


def _kort_i(rot: ET.Element) -> list[tuple[ET.Element, ET.Element]]:
    """The cards with a table in them: (what holds the card, the card). A frame around several cards is not one."""
    er = lambda e: e.tag == "ResponsivePane" and any(list(g) for g in e.iter("GridPane"))
    return [(far, e) for far in rot.iter() for e in far if er(e) and not any(er(x) for x in e.iter() if x is not e)]


def _rad_px(fil: str) -> str:
    """A row of the delivered plant, or one of the module's."""
    f = MAPPE / "rader" / f"{fil}.px"
    if f.is_file():
        return f.read_text(encoding="utf-8")
    return nabu_kilder.modul_fil(f"px/statsbygg/include/{fil}") or ""


class Oversikt(Side):
    """An overview: the frame and one card of the template, and as many cards as the plant needs."""

    def __init__(self, mal: str, base: str, an: Anlegg, mappe: str):
        super().__init__(mal, base)
        self.an, self.mappe, self.filer = an, mappe, {}
        kort = _kort_i(self.rot)
        self.kortmal = copy.deepcopy(kort[0][1])
        self.ny_rad = self.kortmal.attrib.pop("forceNewRow", None)          # the first card starts a row under the heading
        for far, e in kort:
            far.remove(e)
        self.sted = kort[0][0]
        for i in self.rot.iter("PxInclude"):
            if "mal:" in (i.get("variables") or ""):
                self.fyll(i, {"eiendommer": an.eiendommer, "oversikt": an.oversikt})

    def eget(self, fil: str, xml: str | None = None) -> str:
        """A row file of the plant. Rows that look into other places are another file, not another copy."""
        x, navn, n = med_modul(xml or _rad_px(fil)), f"Include/{fil}.px", 1
        while navn in self.filer and self.filer[navn] != x:
            n += 1
            navn = f"Include/{fil}_{n}.px"
        self.filer[navn] = x
        return f"file:^{self.mappe}/{navn}"

    def rad(self, fil: str, var: dict[str, str] | None = None, xml: str | None = None, **felt) -> ET.Element:
        """A row. One of the plant's own goes along as a file, one of the module's is there already."""
        egen = xml is not None or (MAPPE / "rader" / f"{fil}.px").is_file()
        e = ET.Element("PxInclude", {"ord": self.eget(fil, xml) if egen else INC + fil})
        if var:
            e.set("variables", "\n".join(f"{n}={v or ''}" for n, v in var.items()))
        for n, v in felt.items():
            ET.SubElement(e, "Boolean" if isinstance(v, bool) else "String", {"name": "EkistererPumpe$3f" if n == "Finnes" else n, "value": str(v).lower() if isinstance(v, bool) else str(v)})
        return e

    def kort(self, tittel: str, rader: list[ET.Element], foran: ET.Element | None = None) -> ET.Element:
        d = copy.deepcopy(self.kortmal)
        g = next(g for g in d.iter("GridPane") if g.get("columnCount") == "1")
        t = next(iter(d.iter("BoundLabel")))
        t.set("text", tittel)
        inni = t in list(g.iter())                                  # the heading stands over the table in one of them
        for e in list(g):
            g.remove(e)
        if inni:
            g.append(t)
        for e in rader:
            g.append(e)
        if self.ny_rad:
            d.set("forceNewRow", self.ny_rad)
            self.ny_rad = None
        if foran is None:
            self.sted.append(d)
        else:
            self.sted.insert(list(self.sted).index(foran), d)
        return d

    def mellomtittel(self, tekst: str) -> ET.Element:
        t = copy.deepcopy(next(iter(self.kortmal.iter("BoundLabel"))))
        t.set("text", tekst)
        return t


def sti(p) -> str:
    """The whole path, for a page that belongs to no system."""
    return "" if p is None else "station:|slot:" + (p.abs if isinstance(p, P) else _absolutt(p) if isinstance(p, K) else p)


def byggnavn(an: Anlegg, b: str) -> str:
    """Bygg D: what the person calls it, else what its controller is called."""
    if n := (an.valg.get("bygg") or {}).get(b):
        return str(n)
    for u in an.enheter:
        if u["bygg"] and max(u["bygg"], key=u["bygg"].get) == b and (m := re.search(r"bygg[ _-]?([A-ZÆØÅ]{1,2}|\d{1,2})(?![a-zæøå])", u["navn"], re.I)):
            return f"Bygg {m[1].upper()}"
    return ""


def _medbygg(an: Anlegg, foran: str, b: str) -> str:
    return f"{foran} - {byggnavn(an, b)}" if byggnavn(an, b) else foran


def _teller(an: Anlegg, b: str, kode: str) -> str:
    import nabo_bog as nb
    return f"station:|slot:/Services/AlarmService/{an.alarmmappe}/{nb.slot(b)}/dynamicTfmAlarmCount/DAC_{b}_{kode[:3]}"


def _et_punkt(s: System) -> P | None:
    """Any point of a system: the rows read the number of the system from it."""
    alle = [p for k in s.k.values() for p in k.punkter.values()] + list(s.felles.values())
    return min(alle, key=lambda p: (p.slot not in ("PV", "MV", "KMD", "C"), p.abs), default=None)


# --------------------------------------------------------------------------- systems
def _luftrad(o: Oversikt, s: System, b: str) -> ET.Element:
    """The row of a unit. The file looks into the places this kind of unit has its signals, so units made alike share it."""
    r = _luftroller(s)
    varme = r["v4SBB"] or r["v5SBB"] or r["h4SBB"] or r["h5SBB"] or r["el"]
    pumpe = r["v4JPA"] or r["v5JPA"] or r["h4JPA"] or r["h5JPA"]
    t, m4, m5 = r["tilluft"], r["mengde_inn"], r["mengde_av"]
    hva = {"$300/SYSTEM/KMD_AKT": _et_punkt(s), "$300/Diverse/KMD": felles_p(s, r"00//KMD", r"sd-vender|systemvender"), "BetjeningsOmrade": s.base + "/BetjeningsOmrade", "$304/RTA04/PV": t and t.maalt(), "$305/RTA01/PV": r["avtrekk"] and r["avtrekk"].maalt(),
           "$304/RTA04/SP_Akt": t and t.p("SPK", "SP_Akt", "SPA", "K_Y_AKT", "SP"), "$304/SBB10": varme, "$304/JPA10": pumpe, "$305/LRA04/C": r["vgv"] and r["vgv"].p("C", "KV"), "$304/RFA01/KV": m4 and m4.p("KV", "MV", "PV"), "$305/RFA01/KV": m5 and m5.p("KV", "MV", "PV")}

    def en(m: re.Match) -> str:
        for n in sorted(hva, key=len, reverse=True):
            if m[1] != n and not m[1].startswith(n + "/"):
                continue
            v, rest = hva[n], m[1][len(n):]
            if v is None:
                return f"$(slotPath)/mangler{rest}"                 # a cell with nothing in it stays empty
            o_ = v if isinstance(v, str) else v.abs if isinstance(v, P) else _absolutt(v)
            if isinstance(v, K) and rest and (p := v.p(rest[1:], *ALIAS.get(rest[1:], ()), *(("KV_C", "S") if rest == "/C" else ()))):
                o_, rest = p.abs, ""
            return "$(slotPath)/" + o_[len(s.base) + 1:] + rest
        return m[0]
    x = re.sub(r"\$\(slotPath\)/([\w$/]+)", en, _rad_px("Oversikt_luft"))
    return o.rad("Oversikt_luft", {"slotAlarmTeller": _teller(o.an, b, s.kode), "slotPath": sti(s.base)}, xml=x)


def systemer(an: Anlegg, mappe: str, plan: list, sidebase) -> Oversikt:
    """Units, heating and cooling, each under its own bar, one card per building."""
    o = Oversikt("oversikt_system", an.oversikt + "/Systemer", an, mappe)
    o.sted = o.flyt
    bar = {t: next((e for e in o.flyt if _tekst(e) == t), None) for t in ("Luftbehandlingsanlegg", "Varmeanlegg", "Kjøleanlegg")}
    ingen = next((e for e in o.flyt if _tekst(e).startswith("Det finnes ingen")), None)
    slutt = next((e for e in reversed(list(o.flyt)) if e.tag == "WebWidget"), None)
    if slutt is None:
        slutt = ET.SubElement(o.flyt, "ResponsivePane")
    luft = [s for art, l_ in plan if art in ("luft", "avtrekk") for s in l_]
    for b in sorted({s.bygg for s in luft}):
        her = [s for s in luft if s.bygg == b]
        o.kort(_medbygg(an, f"{b}.{her[0].kode[:3]}", b), [o.rad("tables/systems/ventilation/headerWaterHeat.px", Tekst="")] + [_luftrad(o, s, b) for s in her], bar["Varmeanlegg"])
    for tittel, koder, foran in (("Varmeanlegg", ("3200", "3103", "7320"), bar["Kjøleanlegg"]), ("Kjøleanlegg", ("3500",), slutt)):
        n = 0
        for art, l_ in plan:
            if art in ("varme", "tapp") and l_[0].kode in koder:
                n += 1
                o.kort(_medbygg(an, f"{l_[0].bygg}.{hoved(l_).kode[:3]}", l_[0].bygg), _vannrader(o, l_, sti(sidebase(art, l_)) + "|view:Systembilde", "cool" if tittel == "Kjøleanlegg" else "heat"), foran)
        if tittel == "Varmeanlegg" and not n:
            o.flyt.remove(bar[tittel])
        if tittel == "Kjøleanlegg" and n and ingen is not None:
            o.flyt.remove(ingen)
    if not luft:
        o.flyt.remove(bar["Luftbehandlingsanlegg"])
    return o


def _vannrader(o: Oversikt, l_: list[System], lenke: str, mod: str) -> list[ET.Element]:
    b, h = l_[0].bygg, hoved(l_)
    en, hode = ("contentMan.px", "header.px") if mod == "cool" else ("contentWaterHeatMan.px", "headerWaterHeat.px")
    ut = [o.rad(f"tables/systems/{mod}/{hode}", Tekst="", Systemnavn="")]

    def rad(navn: str, s: System, tur, ret, pumper: list, sp, c) -> None:
        info = next((p for k in (tur, ret, *pumper) if k and (p := k.maalt() or next(iter(k.punkter.values()), None))), None) or _et_punkt(s)
        f = {"slotAlarmTeller": _teller(o.an, b, s.kode), "slotPath": lenke, "slotPathC": sti(c), "slotPathInfo": sti(info), "slotPathReurTemp": sti(ret and ret.maalt()), "slotPathSP": sti(sp), "slotPathTurTemp": sti(tur and tur.maalt())}
        if len(pumper) > 1:
            ut.append(o.rad("tables/systems/heat/contentWaterHeatManDuo.px", f | {"slotPathPumpe1": sti(pumper[0]), "slotPathPumpe2": sti(pumper[1])}, Systemnavn=navn))
        else:
            ut.append(o.rad(f"tables/systems/{mod}/{en}", f | {"slotPathPumpe": sti(pumper[0]) if pumper else ""}, Systemnavn=navn, Tekst="", Finnes=bool(pumper)))
    if h.kode != "3103":
        ks = kursene(l_, h)
        st = Stokk(l_, h, ks)
        t = st.regulert or st.ptur
        if t or st.pumper:
            ret = next((k for k in st.ret if "hoved" in k.tekst), None) or (st.ret[0] if st.ret else st.pret)
            rad("Hovedstokk", h, t, ret, st.pumper, t and t.p("SPK", "SPA", "SP"), st.pventil and st.pventil.p("C"))
        for q in ks:
            rad(q.navn[2], q.s, q.tur, q.ret, [q.pumpe] if q.pumpe else [], q.tur and q.tur.p("SPK", "SPA", "SP"), q.ventil and q.ventil.p("C"))
    for s in [s for s in l_ if s.kode == "3103"]:
        rt = [k for (u, c), k in sorted(s.k.items()) if c.startswith("RTB") and k.maalt()]
        tur = next((k for k in rt if k.under == "04" and re.search("vvb|tappevann", k.tekst)), None) or next((k for k in rt if k.under == "04"), None)
        rad("Tappevann", s, tur, next((k for k in rt if k.under == "05"), None), [k for (u, c), k in sorted(s.k.items()) if c.startswith("JPA")][:1], None, None)
    return ut


# --------------------------------------------------------------------------- rooms
def etasje(rom: str, nuller: bool) -> str:
    """The floor of a room. Where the rooms of the ground floor start with a nought, that floor is number one."""
    d = re.sub(r"\D", "", rom)
    if len(d) < 3 or re.fullmatch(r"9+", d):                       # the corridor, and the room somebody uses for testing
        return ""
    return str(int(d[:-2] if len(d) == 3 or d[0] == "0" else d[:-3]) + (1 if nuller else 0))


def rom(an: Anlegg, mappe: str) -> Oversikt | None:
    """The rooms by building and floor. The columns are those of the template that fits what the rooms have."""
    if not an.rom:
        return None
    o = Oversikt("oversikt_rom", an.oversikt + "/Romstyring", an, mappe)
    nuller = {b: any(re.sub(r"\D", "", r).startswith("0") for q, r in an.rom if q == b) for b, _ in an.rom}
    per: dict[tuple, list] = {}
    laveste = {b: min((e for q, r in an.rom if q == b and (e := etasje(r, nuller[b]))), key=int, default="") for b in nuller}
    for (b, r_), r in sorted(an.rom.items()):
        per.setdefault((b, etasje(r_, nuller[b]) or laveste[b]), []).append(dict(r, navn=r_))
    for (b, et), l_ in sorted(per.items(), key=lambda i: (i[0][0], int(i[0][1] or 0))):
        har = {f"{u}/{k}/{f}" for r in l_ for (u, k, f) in r["p"]}
        if any(re.match(r"0[45]/S[QK]|01/RY[AC]|0[16]/RBA", n) for n in har):
            fil, hode = "tables/roomKnxContent_V2.px", "tables/roomKnxHeader_V2.px"
        elif any("PlantMode" in n for n in har):
            fil, hode = "Oversikt_rom_ny", "Oversikt_rom_overskrift_ny"
        else:
            fil, hode = "Oversikt_rom", "Oversikt_rom_overskrift"
        o.kort(_medbygg(an, f"{b} - {et}. Etasje" if et else b, b), [o.rad(hode)] + [_romrad(o, fil, r) for r in l_])
    return o


def _romrad(o: Oversikt, fil: str, r: dict) -> ET.Element:
    """A room, with the row that looks where this room has its points."""
    x = _rad_px(fil)
    var = "Rommappe" if "$(Rommappe)" in x else "slotPath"
    ny = re.sub(r"\$\(" + var + r"\)/([\w$]+(?:/[\w$]+)*?)(?=(?:/set)?[\"|])", lambda m: f"$({var})/" + (romsti(r, m[1]) or m[1]), x)
    if not re.search(r"\d{3}", r["navn"]):
        ny = ny.replace("%displayName.substring(-3)%", "%displayName%")
    v = {var: sti(r["mappe"])} | ({"slotAlarmTeller": ""} if "slotAlarmTeller" in x else {})
    return o.rad(fil, v) if ny == x else o.rad("Oversikt_rom_luft" if "/" in fil else fil, v, xml=ny)


_ROMALIAS = {"SPV_Komf": ("SP_Komf", "SPV", "SP"), "SPV_Pre": ("SP_Pre", "SPV_Sby"), "SP": ("SPV_Komf", "SPV", "SP_Komf"), "SPK": ("SPA", "SP_Akt"), "Vol": ("MV", "MV1"), "FB": ("C",), "PV": ("MV", "KGS")}


def romsti(r: dict, sti_: str) -> str | None:
    """Where a room has what a template asks for, when that is another place than the template looks."""
    d = [re.sub(r"^\$3", "", x) for x in sti_.split("/")]
    if d[0].startswith("OU"):
        u, k, f = "", d[0], "_".join(d[1:])
    elif len(d) >= 3:
        u, k, f = d[0], d[1], "_".join(d[2:])
    else:
        return None
    if (u, k, f) in r["p"]:
        return None
    kand = [(q, p) for q, p in sorted(r["p"].items()) if q[1][:3] == k[:3] and (q[0] == u or not u or q[1].startswith("OU"))]
    return next((p.abs[len(r["mappe"]) + 1:] for slot in (f, *_ROMALIAS.get(f, ())) for (_, _, s), p in kand if s == slot), None)


def rombilde(r: dict, an: Anlegg) -> tuple[str, tuple]:
    """The picture of a room without what the room has not got. Rooms alike share a page."""
    side = Side("rombilde", r["mappe"])
    finnes = {p.abs[len(r["mappe"]) + 1:] for p in r["p"].values()}
    mapper = {f.rsplit("/", 1)[0] for f in finnes}

    def ord_(v: str) -> str | None:
        m = re.match(r"slot:([^|]*?)(/set)?(\|.*)?$", v)
        if not m or not m[1]:
            return v
        s = m[1] if m[1] in finnes or m[1] in mapper else romsti(r, m[1]) or ""
        return f"slot:{s}{m[2] or ''}{m[3] or ''}" if s else None
    for far in list(side.rot.iter()):
        for e in list(far):
            if "Kort/300x250" in (e.get("image") or ""):
                far.remove(e)
                continue
            b = [x for x in e if x.tag.endswith("Binding") and re.match(r"slot:.", x.get("ord") or "")]
            if not b:
                continue
            ny = [ord_(x.get("ord")) for x in b]
            if e.tag not in ("FlowPane", "BorderPane", "ResponsivePane", "ScrollPane", "CanvasPane") and not any(ny):       # what shows a thing goes with the thing
                far.remove(e)
                continue
            for x, v in zip(b, ny):
                if v is None:
                    e.remove(x)
                else:
                    x.set("ord", v)
    for i in side.rot.iter("PxInclude"):
        side.fyll(i, {"eiendommer": an.eiendommer, "oversikt": an.oversikt})
    return side.xml(), tuple(sorted(r["p"]))


# --------------------------------------------------------------------------- meters, technical signals, controllers
def maalere(an: Anlegg, mappe: str) -> Oversikt | None:
    """Heat, current and water, by building and by the system they belong to."""
    per: dict[str, dict] = {}
    for (b, kode, n, _), s in sorted(an.systemer.items()):
        sett: set[str] = set()
        for (u, c), k in sorted(s.k.items(), key=lambda i: (i[0][1], -len(i[1].punkter))):
            slag = "el" if k.a == "OE" and (c[2:3] in "BC" or kode[:2] in ("43", "46", "47")) else "termisk" if k.a == "OE" else "vann" if k.a == "RF" and kode[:2] == "31" else ""
            if slag and c not in sett and (k.maalt() or k.p("W", "KWh", "kWh", "kW")):
                sett.add(c)
                per.setdefault(b, {}).setdefault((kode, n), {}).setdefault(slag, []).append(k)
    if not per:
        return None
    o = Oversikt("maalere", an.oversikt + "/Malere", an, mappe)
    m = "tables/otherSignalsAndMeters/"
    navn = {"32": "Varmeanlegg", "35": "Kjøleanlegg", "31": "Tappevann", "43": "Underfordeling", "36": "Ventilasjonsanlegg", "73": "Snøsmelteanlegg"}
    for b, syst in per.items():
        rader = []
        for (kode, n), slag in sorted(syst.items(), key=lambda i: (i[0][0][:2] == "31", i[0])):
            nr = f"{int(n):02d}" if n.isdigit() and int(n) < 100 and kode[:2] in ("32", "35", "31") else n
            rader.append(o.mellomtittel(f"{kode[:3]}.{nr} - {navn.get(kode[:2], 'System')}"))
            for t, hode in (("termisk", "energyThermalHeader.px"), ("el", "energyThermalHeader.px"), ("vann", "waterMeterHeader.px")):
                if t in slag:
                    rader.append(o.rad(m + hode))
                    rader += [_maalerrad(o, m, t, k) for k in slag[t]]
        o.kort(_medbygg(an, b, b), rader)
    return o


def _maalerrad(o: Oversikt, m: str, slag: str, k: K) -> ET.Element:
    """The row that finds the values where this meter has them."""
    fil, navn = {"termisk": ("energyThermal_MVx.px", "Maaler_termisk"), "el": ("energyThermal_KWh_W.px", "Maaler_el"), "vann": ("waterMeterContent_MV1.px", "Maaler_vann")}[slag]
    valg = {"KWh": ("KWh", "kWh", "MV1", "MV01", "MV"), "W": ("W", "kW", "KW", "MV2", "MV02")} if slag == "el" else {"MV1": ("MV1", "KWh", "kWh", "MV"), "MV2": ("MV2", "kW", "KW", "W")}
    x = _rad_px(m + fil)
    ny = re.sub(r"\$\(slotPath\)/(\w+)", lambda t: "$(slotPath)/" + next((q for q in valg.get(t[1], (t[1],)) if q in k.punkter), t[1]), x)
    return o.rad(m + fil, {"slotPath": sti(k)}) if ny == x else o.rad(navn, {"slotPath": sti(k)}, xml=ny)


def teknisk(an: Anlegg, mappe: str, vist: set[int]) -> Oversikt | None:
    """The systems without a picture: a card each, a row for every signal."""
    o = Oversikt("oversikt_teknisk", an.oversikt + "/Teknisk", an, mappe)
    t = "tables/tekniskeSignaler/tekniskSimple"
    n = 0
    for (b, kode, nr, _), s in sorted(an.systemer.items()):
        alle = [p for (u, c), k in sorted(s.k.items()) if k.a != "OE" for _, p in sorted(k.punkter.items())] + [p for _, p in sorted(s.felles.items())]
        if id(s) in vist or not alle:
            continue
        rader = [o.rad(t + "Header.px")]
        for p in alle:
            rader.append(o.rad("Teknisk_analog" if p.art != "bool" else t + ("Content.px" if p.leses else "Content_S.px"), {"slotPath": sti(p)}))
        n += 1
        o.kort(f"{b} - {s.navn if s.navn != 'System' else NAVN.get(kode, f'{kode[:3]}.{nr}')} {byggnavn(an, b)}".strip(), rader)
    return o if n else None


def undersentraler(an: Anlegg, mappe: str) -> Oversikt:
    """A row per controller, by the building it serves most."""
    o = Oversikt("oversikt_us", an.oversikt + "/Undersentraler", an, mappe)
    per: dict[str, list] = {}
    for u in an.enheter:
        per.setdefault(max(u["bygg"], key=u["bygg"].get) if u["bygg"] else "", []).append(u)
    for b, l_ in sorted(per.items()):
        rader = [o.rad("Oversikt_undersentral_overskrift", Tekst="", Systemnavn="")]
        for u in l_:
            f = lambda q, u=u: next((sti(v) for n, v in sorted(u["p"].items()) if re.search(q, n, re.I)), "")
            rader.append(o.rad("Oversikt_undersentral", {"slotPath": sti(u["rot"]), "slotPathCPU": f(r"cpu"), "slotPathLagring": f(r"MenStor|disk|lagring"), "slotPathRAM": f(r"MenProg|ram\b"), "slotPathTidUS": ""}, Systemer_US="|" + "|".join(sorted({x[:3] for x in u["syst"]})) + "|"))
        o.kort(_medbygg(an, b, b) if b else "Uten bygg", rader)
    return o


# --------------------------------------------------------------------------- the building and the property
def byggoversikt(an: Anlegg, mappe: str, plan: list, sidebase, bilde: str) -> Oversikt:
    """The page of the property: its picture, the alarms by system, the ten buttons, and the first log."""
    from nabu_hjem import _navn
    o = Oversikt("oversikt_bygg", an.oversikt, an, mappe)
    v = an.spec.get("valg") or {}
    for e in o.rot.iter():
        t = e.get("text") or ""
        if e.tag == "Picture" and "^EIENDOM/" in (e.get("image") or ""):
            e.set("image", bilde or MOD + "icons/24/ui/home.svg")
            if not bilde:
                e.set("scale", "fitRatio")
        elif t == "EIENDOM NR":
            e.set("text", str(an.valg.get("eiendomsnr") or ""))
        elif t == "EIENDOM NAVN":
            e.set("text", _navn(an.spec))
        elif t == "EIENDOM ADRESSE":
            e.set("text", str(v.get("adresse") or ""))
    rader = [o.rad("tables/byggAlarmHeader.px")]
    for art, l_ in plan:
        for kode in sorted({s.kode for s in l_}):
            s = next(s for s in l_ if s.kode == kode)
            rader.append(o.rad("Byggalarm", {"slotPath": sti(_et_punkt(s)), "slotPathAlarmTeller": _teller(an, s.bygg, kode), "slotSystembilde": sti(sidebase(art, l_)) + "|view:Systembilde"}))
    for b in sorted({b for b, _ in an.rom}):
        r = next(r for (q, _), r in sorted(an.rom.items()) if q == b)
        rader.append(o.rad("Byggalarm", {"slotPath": sti(next(iter(r["p"].values()))), "slotPathAlarmTeller": _teller(an, b, "5640"), "slotSystembilde": sti(an.oversikt + "/Romstyring") + "|view:Systembilde"}))
    o.sted = o.flyt
    knapp1 = next(e for e in o.flyt if any("slotPathHyperlink" in (i.get("variables") or "") for i in e.iter("PxInclude")))
    d = o.kort("Aktive alarmer", rader, knapp1)
    for e in d.iter():
        for x in [x for x in e if x.tag == "PopupBinding"]:
            e.remove(x)
    for i in o.rot.iter("PxInclude"):
        if "slotPathHyperlink" in (i.get("variables") or ""):
            x = dict(q.partition("=")[::2] for q in i.get("variables").split("\n"))
            navn = x["slotPath"].removeprefix("slot:")
            x["slotPathHyperlink"] = f"station:|slot:/Services/AlarmService/{an.alarmmappe}/Alarmkonsoll|view:honAlarmConsole:HonAlarmConsole" if navn == "AlarmLogg" else f"slot:{navn}|view:?fullScreen=true"
            i.set("variables", "\n".join(f"{n}={w}" for n, w in x.items()))
    for e in o.rot.iter("EnhancedHyperlinkBinding"):
        if "AuditHistory" in (e.get("hyperlinkFormat") or ""):
            e.set("hyperlinkFormat", "station:|slot:/Services/AuditHistory")
    _forste_logg(o, an, plan)
    return o


def _forste_logg(o: Oversikt, an: Anlegg, plan: list) -> None:
    """What goes out to the heating, beside the weather."""
    logg = next(e for e in o.flyt if any(b.tag == "WbViewBinding" for b in e.iter()))
    i = list(o.flyt).index(logg)
    o.flyt.remove(logg)
    varme = next((l_ for art, l_ in plan if art == "varme"), None)
    pkt = []
    if varme:
        h = hoved(varme)
        ute = next((k for s in an.systemer.values() for (u, n), k in sorted(s.k.items()) if n.startswith("RTD") and k.maalt()), None)
        pkt = [k.maalt() for k in (ute, Stokk(varme, h, kursene(varme, h)).regulert) if k]
    if not pkt:
        o.flyt.remove(o.flyt[i - 1])
        return
    for x in logg.iter():                                           # the heading of the template opens a plant that is not here
        for q in [q for q in x if q.tag in ("ValueBinding", "PopupBinding", "ToolTipBinding") and x.tag in ("BoundLabel", "BorderPane")]:
            x.remove(q)
    o.flyt.insert(i, _logg(o, logg, "Turtemperatur hovedstokk og utetemperatur", pkt))


def startside(an: Anlegg, mappe: str, bygg: list[str], kart: str) -> Side:
    """The buildings of the property as buttons, on the map when there is one."""
    from nabu_hjem import _navn
    o = Side("startside", an.eiendommer)
    o.filer = {}
    c = max(o.rot.iter("CanvasPane"), key=lambda e: len(list(e.iter("PxInclude"))))
    kn = [e for e in c if e.tag == "PxInclude"]
    for e in kn:
        c.remove(e)
    for i in o.rot.iter("PxInclude"):
        o.fyll(i, {"eiendommer": an.eiendommer, "oversikt": an.oversikt})
    for e in list(c):
        if "^EIENDOM/" in (e.get("image") or ""):
            if kart:
                e.set("image", kart)
            else:
                c.remove(e)
    for x in o.rot.iter("BoundLabel"):
        if x.get("text") == "EIENDOM NAVN":
            x.set("text", _navn(an.spec))
    for i, b in enumerate(bygg):
        e = copy.deepcopy(kn[0])
        e.set("layout", f"{40 + i % 6 * 200:.1f},{40 + i // 6 * 100:.1f},160.0,60.0")
        e.set("variables", f"slotPath=station:|slot:{_rot_for(an, b)}/points/$3{b}")
        c.append(e)
    return o


def _rot_for(an: Anlegg, b: str) -> str:
    """The controller that serves a building."""
    egne = [u for u in an.enheter if u["bygg"] and max(u["bygg"], key=u["bygg"].get) == b]
    return (egne or [u for u in an.enheter if b in u["bygg"]])[0]["rot"]


# their words on the buttons, and what they say when somebody points at them
KNAPPER = (("forrigeSysBilde", " Forrige \n systembilde", "Naviger til forrige systembilde"), ("tavleOgSysVender", "Tavle og\nsystem vender", "Naviger til tavle og systemvender"), ("alarmOversikt", "Alarm\noversikt", "Naviger til alarm oversikt"), ("regModus", "Regulerings\nmodus", "Naviger til reguleringsmodus"),
           ("uteKompKurve", "Utekomp\nkurve", "Naviger til utekompenserings-kurve"), ("tidsProgram", "Tidsprogram", "Naviger til tidsprogram"), ("notater", "Notater", "Naviger til notater"), ("fdvDok", "FDV\ndokumentasjon", "Naviger til FDV dokumentasjon"), ("innstillinger", "Innstillinger", "Naviger til innstillinger"), ("nesteSysBilde", "Neste  \n systembilde", "Naviger til neste systembilde"))
BYGGKNAPPER = (("Systemer", "Oversikt\nsystemer", "Naviger til oversikt systemer", "Systemer"), ("Romstyring", "Oversikt\nromstyring", "Naviger til oversikt romstyring", "Romstyring"), ("Teknisk", "Tekniske\nsignaler", "Naviger til tekniske signaler", "Tekniske_signaler"), ("Undersentraler", "Oversikt\nundersentraler", "Naviger til oversikt undersentraler", "Undersentraler"),
               ("Malere", "Oversikt\nmålere", "Naviger til oversikt målere", "Maalere"), ("Kalender", "Kalender", "Naviger til kalender", ""), ("AlarmLogg", "Alarmlogg", "Naviger til alarmlogg", ""), ("HendelseLogg", "Hendelses-\nlogg", "Naviger til hendelseslogg", ""), ("Rapporter", "Rapporter", "Naviger til rapporter", ""),
               ("fdvDok", "FDV\ndokumentasjon", "Naviger til FDV dokumentasjon", ""), ("Innstillinger", "Innstillinger", "Naviger til innstillinger", ""))


def alle(an: Anlegg, mappe: str, plan: list, sidebase, bygg: list[str], inn: dict, bilde: str) -> dict[str, tuple[str, Side, int]]:
    """{file: (name, page, height)} for the pages over the systems, in the order of the buttons."""
    ut = {"Hjemside.px": ("Oversikt over eiendommer", startside(an, mappe, bygg, ""), 850), "Oversikt/Bygg.px": ("Oversikt bygg", byggoversikt(an, mappe, plan, sidebase, bilde), 1400)}
    if plan:
        ut["Oversikt/Systemer.px"] = ("Oversikt systemer", systemer(an, mappe, plan, sidebase), 1300)
    for n, navn, s, h in (("Romstyring", "Oversikt romstyring", rom(an, mappe) if inn.get("rom", True) else None, 1300), ("Tekniske_signaler", "Tekniske signaler", teknisk(an, mappe, {id(s) for _, l_ in plan for s in l_}) if inn.get("teknisk", True) else None, 1100),
                          ("Undersentraler", "Oversikt undersentraler", undersentraler(an, mappe) if inn.get("topologi", True) else None, 800), ("Maalere", "Oversikt målere", maalere(an, mappe) if inn.get("maalere", True) else None, 1000)):
        if s is not None:
            ut[f"Oversikt/{n}.px"] = (navn, s, h)
    return ut


def samle_rader(sider: dict) -> dict[str, str]:
    """The row files of all the pages under one roof: the same row once, different rows by different names."""
    felles: dict[str, str] = {}
    for t in sider.values():
        for n, x in sorted(t.ekstra.items()):
            ny, i = n, 1
            while ny in felles and felles[ny] != x:
                i += 1
                ny = re.sub(r"(?:_\d+)?\.px$", f"_{i}.px", n)
            felles[ny] = x
            if ny != n:
                t.xml = t.xml.replace(f'/{n}"', f'/{ny}"')
        t.ekstra = {}
    return felles


def bogmapper(an: Anlegg, plan: list, sidebase, bygg: list[str], sider: dict, mappe: str) -> dict:
    """What the station needs besides points: the folders behind the buttons, with the words on them."""
    fil = lambda n: f"file:^{mappe}/{n}" if n in sider else ""
    ut: dict = {"system": {}, "bygg": {}, "eiendom": [], "omrade": {}}
    for art, l_ in plan:
        ut["system"][sidebase(art, l_)] = KNAPPER
        for s in l_ if art in ("luft", "avtrekk") else ():
            ut["omrade"][s.base] = s.betjener or byggnavn(an, s.bygg) or s.bygg
    for b in bygg:
        forste = next(((art, l_) for art, l_ in plan if l_[0].bygg == b), None)
        ut["bygg"][f"{_rot_for(an, b)}/points/$3{b}"] = (_medbygg(an, b, b).replace(" - ", "\n"), "Naviger til bygg", sti(sidebase(*forste) if forste else an.oversikt) + "|view:Systembilde")
    ut["eiendom"] = [("", "Hovedside", "Naviger til hovedside", fil("Hjemside.px")), (an.alarmmappe, "", "", ""), (an.alarmmappe + "/Bygg$20oversikt", "Oversikt bygg", "Naviger til oversikt bygg", fil("Oversikt/Bygg.px"))]
    ut["eiendom"] += [(f"{an.alarmmappe}/Bygg$20oversikt/{n}", tittel, tips, fil(f"Oversikt/{f}.px")) for n, tittel, tips, f in BYGGKNAPPER]
    # the overviews in the older frame have two buttons of their own at the bottom
    ut["eiendom"] += [(f"{an.alarmmappe}/Bygg$20oversikt/{n}/{k}", tittel, tips, "") for n in ("Romstyring", "Undersentraler", "Malere") for k, tittel, tips in (("fdv", "FDV\ndokumentasjon", "Naviger til FDV dokumentasjon"), ("innstillinger", "Innstillinger", "Naviger til innstillinger"))]
    return ut
