"""NABU: the list pages, made from the user's own templates and fitted to each controller.

Three pages: the room list, the damper list and the technical signals. The user drew them once, for a plant whose rooms
all have the same names in them (RT, RT_SP, SQ4_POS). A row there gets one variable, the room folder, and finds the rest
by name. Other controllers call the same things RT04_PV or SB12_AO, a different number in every room, and keep the
temperature in the air system and the valve in the heating system. So:

* the rooms are collected across the systems, and each signal is recognised by its name first and its text second;
* a plant with the template's names gets the template's row as it is;
* any other plant gets the same row with one variable per signal, and the page hands each row the full paths, so
  everything lands where it should and what a room does not have stays hidden.

The templates themselves go along in Maler, so whoever opens the package in the station sees where it came from.
"""
from __future__ import annotations

import re
from xml.sax.saxutils import quoteattr

import nabu_kilder as nk
import nabu_modul as nm
import nabu_regler as nr

ROM, SPJELD, TEKN, MAL = "Romliste", "Spjeldliste", "Tekniske_Signaler", "Maler"
_ROMKODE = re.compile(r"^[A-ZÆØÅ]\d{3}\w?(?:\$2f\d{2,3}|/\d{2,3})?$")
_SIGN = ("RT", "RT_WSP", "RT_SP", "RT_SP_ADJ", "SB_Gn", "RY", "RY_SP", "SQ4_POS", "SQ5_POS", "SK4_POS", "SK5_POS", "SQ4_FLOW", "SQ5_FLOW", "SK4_FLOW", "SK5_FLOW", "SQ_Gn")
_NAVN_I_TEKST = re.compile(r"\brom\s+([A-ZÆØÅ]?\d{3}\w?(?:/[A-ZÆØÅ]?\d{2,3}\w?)?(?:-[A-Z])?)", re.I)


_MAAL = r"M[åa]l|Volum|Sett|Maks|Min|P[åa]drag|Feil|Nomin|Pos|Akt|VAV|CAV|Drift|Alarm|Luft|Temp|Bevegelse|Varme|Kj[øo]l|Auto|Man|Romtemp|CO2|Status|Komf|Natt|Dag|Av|Overstyr|Komm|Modus|Ur|Bryter|Regul|Kontroll|Set|Frekv|Hast|Trykk|Fukt|Lys|Gulv|Radiator|Vender|Reset|Tid|Sum|Snitt|Delta|Ventil|Spjeld|Vifte|Pumpe|Rom\b|Utgang|H[øo]y"
# RT601 Temperaturføler Rom 10110 Lager Målt verdi: the word after the number is what the room is
_ROMBRUK = re.compile(r"\brom\s+([A-ZÆØÅ]?\d{2,5}\w?)[ ,:-]+(?!(?:" + _MAAL + r")\w*)([A-ZÆØÅ][\w/æøåÆØÅ-]{2,}(?:\s+(?!(?:" + _MAAL + r"))[\w/æøåÆØÅ-]+){0,2})", re.I)


class Rom:
    def __init__(self, kode: str, bygg: str):
        self.kode, self.bygg, self.mappe, self.sign, self.art = kode, bygg, "", {}, {}
        self.navn = ""                        # what the room is used for, when a text says it
        self.bruk: dict[str, int] = {}
        self.mapper: dict[str, int] = {}

    @property
    def plan(self) -> str:
        n = re.sub(r"\D", "", self.kode) or "0"
        return n[:2] if len(n) == 5 else n[0]                                # 10110 is room 110 on floor 10

    def har(self, *n: str) -> bool:
        return any(x in self.sign for x in n)


def _rolle(navn: str, b: str, art: str) -> str | None:
    """Which column a room's signal belongs in."""
    n, t = navn.upper().replace("/", "_"), (b or "").lower()
    m = re.match(r"S([QK])([45])\d*_?(POS|PV_POS|FLOW|LUFT|M3H|MV_FLOW|VOL)$", n)
    if m:
        return f"S{m.group(1)}{m.group(2)}_{'POS' if 'POS' in m.group(3) else 'FLOW'}"
    if re.fullmatch(r"VAV_(GN|C|AO)|SQ_?(GN|C|AO)|SQ\d+_(GN|C|AO)", n) or (re.match(r"S[QK]\d+", n) and re.search(r"p[åa]drag|vav-?enhet", t) and art != "bool"):
        return "SQ_Gn"
    if art != "bool":
        if re.fullmatch(r"RT\d*(_PV|_MV)?", n) and "tilluft" not in t:
            return "RT"
        if re.fullmatch(r"RT\d*_(SPK|WSP|SP_AKT|AKT)|SPK|SP_AKT", n) or re.search(r"arbeidende settp|aktuelt (settp|sp)", t) and not n.startswith("RY"):
            return "RT_WSP"
        if re.search(r"ADJ|JUST|LOKAL", n) or "lokal justering" in t:
            return "RT_SP_ADJ"
        if re.fullmatch(r"RT\d*_SP|RT_SP_KF|SP_KF|SP_DAG|DAG_SP|KF_SP|SP|(RT\d*_)?SPV_KOMF", n):
            return "RT_SP"
        if re.fullmatch(r"(RY|CO)\d*(_PV|_MV)?", n) and "røyk" not in t:
            return "RY"
        if re.fullmatch(r"RY\d*_SP|SP_CO2", n):
            return "RY_SP"
    if re.fullmatch(r"SB\d*_(C|AO|AU|GN|BO|S)|SB_VARM|VARM|SB_GN", n) or (n in ("C", "AO", "BO") and re.search(r"varme", t)):
        return "SB_Gn"
    return None


def rom(spec: dict, an: dict) -> list[Rom]:
    """Every room of the plant with its signals, the temperature from one system and the valve from another put together."""
    if "_rom" in an:
        return an["_rom"]
    import nabu_px as nx
    ut: dict[tuple[str, str], Rom] = {}
    vent: list[tuple[str, str, str, str]] = []
    talls = nx._rom_id(an)         # 563.101: the number is the room
    for s in an["systemer"]:
        for k in s["komp"].values():
            for p in k["punkter"]:
                o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])
                o = o[5:] if o.startswith("slot:") else o
                hode, _, rest = o.partition("/points/")
                d = rest.split("/")
                b, art = str(p.get("beskr") or p.get("navn") or ""), p["art"]
                i = next((i for i, x in enumerate(d[:-1]) if (_ROMKODE.match(nm._dec(x)) and i > 0)
                          or (i and nm._dec(d[i - 1]) == "Rom")), None)
                if (j := next((j for j in range(2, len(d) - 1) if d[j] == "Rom" and re.fullmatch(r"\$3\d{2,4}\w?", d[j - 1]) and re.fullmatch(r"\$356[34]", d[j - 2])), None)) is not None:
                    i = j - 1                                                 # 563/10110/Rom/RT601_PV
                elif i is None and len(d) >= 4 and re.fullmatch(r"\$356[34]", d[-4]) and re.fullmatch(r"\$3\d{2,4}\w?", d[-3]) and re.match(r"S[KQ]\d", d[-2]):
                    i = len(d) - 3                                            # 563/10110/SQ401/POS
                if i is None and s["id"] in talls and len(d) >= 3:
                    i = len(d) - 2
                bygg = " ".join(nm._dec(x) for x in d[: next((j for j, x in enumerate(d) if re.match(r"\$?3?\d", x)), 0)])
                if i is None:
                    m = _NAVN_I_TEKST.search(b)
                    if m and re.match(r"S[KQ]\d", nm._dec(d[-2] if len(d) > 1 else "")):
                        vent.append((bygg, m.group(1).upper(), o, art))       # a damper that names its room
                    continue
                kode = nm._dec(d[i])
                r = ut.setdefault((bygg if not kode[0].isalpha() else "", kode), Rom(kode, bygg))
                mappe = hode + "/points/" + "/".join(d[: i + 1])
                r.mapper[mappe] = r.mapper.get(mappe, 0) + 1
                navn = nm._dec("_".join(x for x in d[i + 1:] if x != "Rom"))
                if (g := _ROMBRUK.search(b)) and g.group(1).upper() == kode.split("/")[0].upper():
                    r.bruk[g.group(2).strip()] = r.bruk.get(g.group(2).strip(), 0) + 1
                ro = _rolle(navn, b, art)
                if ro and (ro not in r.sign or (ro == "SB_Gn" and r.art.get(ro) == "bool" and art != "bool")):
                    r.sign[ro], r.art[ro] = o, art
    norm = lambda x: re.sub(r"[^A-Z0-9]", "", x.upper())
    paa = {}
    for (_, kode), r in ut.items():
        paa.setdefault(norm(kode), r)
        for del_ in re.split(r"/", kode):
            paa.setdefault(norm(del_), r)
    for bygg, kode, o, art in vent:
        r = paa.get(norm(kode)) or paa.get(norm(kode.split("/")[0]))
        if r and art == "num" and re.search(r"/(C|AO|AU|SK\d+_C)$", nm._dec(o)):
            r.sign.setdefault("SQ_Gn", o)
            r.art.setdefault("SQ_Gn", art)
    liste = []
    for r in ut.values():
        if not r.har("RT", "SB_Gn", "RY", *(x for x in _SIGN if x[0] == "S")):
            continue
        r.navn = max(r.bruk, key=r.bruk.get) if r.bruk else ""
        r.navn = r.navn[:1].upper() + r.navn[1:]
        r.mappe = max(r.mapper, key=lambda m: (r.sign.get("RT", "").startswith(m + "/"), r.mapper[m]))
        liste.append(r)
    liste.sort(key=lambda r: (r.bygg, r.plan, [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", r.kode)]))
    an["_rom"] = liste
    return liste


# --------------------------------------------------------------------------- rows
def _er_standard(liste: list[Rom]) -> bool:
    return all(o == f"{r.mappe}/{n}" for r in liste for n, o in r.sign.items()) if liste else True


def _med_variabler(xml: str) -> str:
    """The user's row with a variable per signal in the place of a name under the room folder. The VAV and CAV marks
    follow the kind of damper, which other plants tell in other ways than by the letters."""
    x = re.sub(r"\$\(Rommappe\)/(\w+)", r"$(\1)", xml)
    x = re.sub(r'(<BoundLabel name="Badge(VAV|CAV)(\d?)".*?</BoundLabel>)', lambda m: re.sub(r"\$\(\w+\)", f"$({m.group(2)})", m.group(1)), x, flags=re.S)
    x = re.sub(r'(<Bargraph name="SB_Gn_Soyle".*?</Bargraph>)', lambda m: m.group(1).replace("$(SB_Gn)", "$(SB_Soyle)"), x, flags=re.S)
    return re.sub(r"(<px\b)", "<!-- NABU: samme rad som malen, men med én variabel per signal, for punktene heter ikke det samme i alle rom her. -->\n\\1", x, count=1)


def _utvid(xml: str, fra: float, d: float) -> str:
    """Everything from x = fra moved d to the right, and the page that much wider: room for longer names in the first column."""
    def lay(m: re.Match) -> str:
        x, y, w, h = (float(v) for v in m.group(1).split(","))
        return f'layout="{x + (d if x >= fra else 0):.1f},{y:.1f},{w + (d if x < fra <= x + w + 1 else 0):.1f},{h:.1f}"'

    def geo(m: re.Match) -> str:
        n = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", m.group(1))]
        return 'geom="' + " ".join(f"{x + (d if x >= fra else 0):.1f},{y:.1f}" for x, y in zip(n[0::2], n[1::2])) + '"'
    x = re.sub(r'layout="([\d.,-]+)"', lay, xml)
    x = re.sub(r'geom="([^"]+)"', geo, x)
    return re.sub(r'viewSize="([\d.]+),', lambda m: f'viewSize="{float(m.group(1)) + d:.1f},', x, count=1)


def _var(o: str | None) -> str:
    import nabu_px as nx
    return "s:" + nx._esc_var("station:|slot:" + o) if o else "s:" + nx._esc_var("slot:NA")


def _rad(r: Rom, std: bool, kol: tuple[str, ...]) -> str:
    v = [("Rommappe", _var(r.mappe))]
    if not std:
        s = dict(r.sign)
        if "SQ_Gn" in s:                       # a damper that only has its output: that is how far it is open
            for n in ("SQ4_POS", "SQ5_POS"):
                if not r.har("SQ4_POS", "SQ5_POS", "SK4_POS", "SK5_POS"):
                    s[n] = r.sign["SQ_Gn"]
        v += [(n, _var(s.get(n))) for n in kol]
        v += [("VAV", _var(next((r.sign[n] for n in _SIGN if n[:2] == "SQ" and n in r.sign), None))),
              ("CAV", _var(next((r.sign[n] for n in _SIGN if n[:2] == "SK" and n in r.sign), None))),
              ("SB_Soyle", _var(r.sign.get("SB_Gn") if r.art.get("SB_Gn") != "bool" else None))]
    return quoteattr("|".join(f"{a}={b}" for a, b in v))


def _kolonner(xml: str) -> tuple[str, ...]:
    return tuple(sorted(set(re.findall(r"\$\(Rommappe\)/(\w+)", xml))))


def _grupper(liste: list[Rom]) -> list[tuple[str, list[Rom]]]:
    """Plan 1, or Bygg A, plan 1 when the plant has several buildings."""
    flere = len({r.bygg for r in liste}) > 1
    ut: dict[str, list[Rom]] = {}
    for r in liste:
        b = (f"Bygg {r.bygg}" if re.fullmatch(r"[A-ZÆØÅ]{1,3}", r.bygg) else r.bygg) if flere and nm.sted_tekst([r.bygg]) else ""
        ut.setdefault(f"{b}, plan {r.plan}" if b else f"Plan {r.plan}", []).append(r)
    return list(ut.items())


def _systittel(s: dict, o: str, navn: str = "") -> str:
    """360.001 Ventilasjon, bygg A: the system, what it is, and which building or controller when it says."""
    d = [nm._dec(x) for x in o.split("/points/", 1)[-1].split("/")]
    nr_ = s["id"].split(" ")[0]
    i = next((i for i, x in enumerate(d) if re.fullmatch(r"\d{2,3}", x)), 0)
    if s["system"] == "-" or not re.fullmatch(r"\d{3}(\.\d+)?", nr_) or s["system"] < "200":
        nr_ = ".".join(d[i:i + 2]) if i < len(d) - 2 and re.fullmatch(r"\d{2,3}", d[i]) else ""
    pre = nm.sted_tekst(d[:i])
    hale = f", bygg {pre}" if re.fullmatch(r"[A-ZÆØÅ]{1,3}", pre) else f", {pre}" if pre else ""
    return (f"{nr_} {navn or s['navn']}" if nr_ else "Tavle og undersentral") + hale


def _uten_kommentar(x: str) -> str:
    return re.sub(r"<!--(?:(?!-->).)*-->", lambda m: m.group(0) if "Niagara Presentation" in m.group(0) else "", x, flags=re.S)


def _side(tittel: str, xml: str, filer: dict, base: str | None, ords: list[str], navn: str, h: int = 900, w: int = 1160):
    import nabu_px as nx
    t = nx.Tegning(w, h, navn)
    t.xml, t.ekstra = xml, filer
    t.kilde = "mal:" + navn
    t.mangler = []
    t.f = [{"t": "inc", "fil": "mal", "x": 0, "y": 0, "w": 0, "h": 0, "navn": navn, "vars": {str(i): "slot:" + o for i, o in enumerate(ords)}}]
    return t


def romliste(spec: dict, an: dict):
    """Oversikt romstyring, on the user's template."""
    import nabu_px as nx
    side, hode, rad = nk.mal("Romoversikt.px"), nk.mal("inc_romliste_overskrift_v7.px"), nk.mal("inc_romliste_rad_v7.px")
    liste = [r for r in rom(spec, an) if r.har("RT", "RY", "SB_Gn")]
    if not (side and hode and rad and liste):
        return None
    m, std, kol = nx._mappe_for(spec), _er_standard(liste), _kolonner(rad)
    f1, f2 = side.index("      <!-- ===================== Plan "), side.rindex("    </FlowPane>")
    start = _uten_kommentar(side[:f1])
    rader = []
    for tit, l in _grupper(liste):
        rader += ['      <ResponsivePane minWidth="pref" forceNewRow="true">',
                  '        <BorderPane name="content" margin="8.0 5.0 12.0 5.0" padding="8.0 12.0 10.0 12.0" border="1.0 solid #dcdcdc" fill="white">',
                  '          <GridPane name="content" columnCount="1" halign="left" valign="top" rowGap="0.0">',
                  f'            <BoundLabel text={quoteattr(tit)} font="bold 14.0pt Tahoma" foreground="#404040" halign="left" padding="5.0 5.0 3.0 1.0"/>',
                  f'            <PxInclude ord="file:^{m}/{ROM}/inc_romliste_overskrift_v7.px"/>']
        for r in l:
            rader += [f"            <!-- {r.kode} -->", f'            <PxInclude ord="file:^{m}/{ROM}/inc_romliste_rad_v7.px" variables={_rad(r, std, kol)}/>']
        rader += ["          </GridPane>", "        </BorderPane>", "      </ResponsivePane>", ""]
    xml = "\n".join([start.rstrip(), "", *rader, side[f2:].lstrip("\n")]).replace("\r\n", "\n")
    if not std:
        rad = _med_variabler(rad)
        if max(len(r.kode) for r in liste) > 5:
            hode, rad = _utvid(hode, 99, 34), _utvid(rad, 44, 34)
    filer = {f"{ROM}/inc_romliste_overskrift_v7.px": hode, f"{ROM}/inc_romliste_rad_v7.px": rad}
    return _side("Oversikt romstyring", xml, filer, None, [o for r in liste for o in r.sign.values()], "Romoversikt", 160 + sum(110 + 28 * len(l) for _, l in _grupper(liste)))


def spjeldliste(spec: dict, an: dict):
    """Spjeldoversikt, on the user's template: a row per room with dampers, then the dampers that belong to no room."""
    import nabu_px as nx
    side, hode, rad = nk.mal("Spjeldoversikt.px"), nk.mal("Spjeld_Oversikt_Overskrift.px"), nk.mal("Spjeld_Oversikt_spjeldType1.px")
    if not (side and hode and rad):
        return None
    kjent = [r for r in rom(spec, an) if any(n[0:2] in ("SQ", "SK") for n in r.sign)]
    brukt = {o.rsplit("/", 1)[0] for r in kjent for n, o in r.sign.items() if n[:2] in ("SQ", "SK")}
    andre = []
    for s in an["systemer"]:
        for k in s["komp"].values():
            g = re.match(r"S([KQ])(\d)", k["navn"] or "")
            if not g:
                continue
            r = Rom(k["navn"], "")
            for p in k["punkter"]:
                o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])
                o = o[5:] if o.startswith("slot:") else o
                b = str(p.get("beskr") or "")
                n = nm._dec(o.rsplit("/", 1)[-1])
                kol = None
                if re.search(r"POS$", n, re.I):
                    kol = f"S{g.group(1)}{'5' if g.group(2) == '5' else '4'}_POS"
                elif re.search(r"FLOW|LUFT|M3H$", n, re.I) and not re.search(r"MIN|MAX|NOM", n, re.I):
                    kol = f"S{g.group(1)}{'5' if g.group(2) == '5' else '4'}_FLOW"
                elif re.fullmatch(r"C|AO|AU|GN", n, re.I) and p["art"] != "bool":
                    kol = "SQ_Gn"
                elif p["art"] == "bool" and re.fullmatch(r"BO|DO|S|" + re.escape(k["navn"]), n) and "vav" not in b.lower():
                    kol = f"SK{'5' if g.group(2) == '5' else '4'}_POS"
                if kol:
                    r.sign.setdefault(kol, o)
                    r.mappe = o.rsplit("/", 1)[0] if not n.startswith(k["navn"]) else o
            if r.sign and r.mappe not in brukt:
                andre.append((s, r))
    if not kjent and not andre:
        return None
    m, kol = nx._mappe_for(spec), _kolonner(rad)
    std = _er_standard([*kjent, *(r for _, r in andre)])
    i = side.index("<ResponsivePane", side.index('text="Konstant luftmengde"'))        # the first plan
    start, slutt = side[: i], side[side.rindex("</FlowPane>"):]
    ov = next((nx._ord(spec, p["enhet"], p["sti"], p["slot"]) for s in an["systemer"] for k in s["komp"].values() for p in k["punkter"]
               if re.search(r"OVERSTYR.?VAV|VAV.?OVERSTYR", p["sti"], re.I)), None)
    if ov:
        start = re.sub(r"station:\|slot:/Drivers[^\"]*?OVERSTYR_VAV", lambda _: "station:|" + ov, start)
    else:
        start = re.sub(r"<CanvasPane viewSize=\"290\.0,20\.0\">.*?</CanvasPane>", "", start, flags=re.S)
    rader = []

    def gruppe(tit: str, l: list[Rom]) -> None:
        rader.extend(['        <ResponsivePane minWidth="pref" forceNewRow="true">',
                      '          <BorderPane name="content" margin="5.0" border="1.0 solid #949494" fill="#f9f9f9">',
                      '            <GridPane name="content" columnCount="1" valign="top" rowGap="0.0">',
                      f'              <BoundLabel text={quoteattr(tit)} font="bold 14.0pt Tahoma" foreground="#404040" halign="left" padding="5.0 5.0 1.0 1.0"/>',
                      f'              <PxInclude ord="file:^{m}/{SPJELD}/Spjeld_Oversikt_Overskrift.px"/>'])
        for r in l:
            rader.extend([f"              <!-- {r.kode} -->", f'              <PxInclude ord="file:^{m}/{SPJELD}/Spjeld_Oversikt_spjeldType1.px" variables={_rad(r, std, kol)}/>'])
        rader.extend(["            </GridPane>", "          </BorderPane>", "        </ResponsivePane>", ""])
    for tit, l in _grupper(kjent):
        gruppe(tit, l)
    per: dict[str, list[Rom]] = {}
    for s, r in andre:
        per.setdefault(_systittel(s, r.mappe), []).append(r)
    for tit, l in per.items():
        gruppe(tit, sorted(l, key=lambda r: r.kode))
    xml = "\n".join([_uten_kommentar(start).rstrip(), "", *rader, slutt]).replace("\r\n", "\n")
    r2 = rad if std else _med_variabler(re.sub(r'\s*<property name="(RTnr|SBnr)".*?</property>', "", rad, flags=re.S))
    lengst = max(len(r.kode) for r in [*kjent, *(r for _, r in andre)])
    if not std and lengst > 4:
        d = 14.0 if lengst < 6 else 40.0
        hode, r2 = _utvid(hode, 40, d), _utvid(r2, 40, d)
    start = start.replace('text="Spjeldoversikt" font="bold 20.0pt Tahoma" foreground="#404040"', 'text="Spjeldoversikt" font="bold 30.0pt Tahoma" foreground="#404040" halign="left"')
    alle = [*kjent, *(r for _, r in andre)]
    return _side("Spjeldoversikt", xml, {f"{SPJELD}/Spjeld_Oversikt_Overskrift.px": hode, f"{SPJELD}/Spjeld_Oversikt_spjeldType1.px": r2}, None, [o for r in alle for o in r.sign.values()], "Spjeldoversikt",
                 140 + sum(90 + 21 * len(l) for _, l in _grupper(kjent)) + sum(90 + 21 * len(l) for l in per.values()), 760)


# --------------------------------------------------------------------------- the technical signals
_ALARM = re.compile(r"feil|alarm|utl[øo]s|\bfare\b|vakt\b|brudd|lekkasje|n[øo]dstopp|brann|r[øo]yk|lavtrykk|h[øo]ytrykk|overopphet|branntermostat|frost|fault|malfunction|trip|kommunikasjon|kom\.?feil|servicebehov", re.I)
_STATUS = re.compile(r"drift|start|status|\bp[åa]\b|[åa]pen|lukket|aktiv|bevegelse|tilstede|endebryter|puls|bryter|varmekabel|\blys\b|running|open", re.I)
_IKKE = re.compile(r"settp|\bsp\b|vender|manuel|auto-|knekkpunkt|heartbeat|reboot|reset|urstyring|sd ur|for sd", re.I)


def vist(an: dict, sider: dict) -> set[str]:
    """The points the pictures already show, one by one: what each include reads, not all that is in its folder."""
    import posixpath
    import nabu_tilpass as nt
    ut: set[str] = set()
    for t in sider.values():
        x, base = getattr(t, "xml", None), getattr(t, "base", None)
        if not x or not base:
            continue
        ab = lambda p: posixpath.normpath(p[5:] if p.startswith("slot:/") else base + "/" + p[5:])
        for o in re.findall(r'ord="(?:station:\|)?(slot:[^"|]+)', x):
            ut.add(ab(re.sub(r"/set$", "", o)))
        for inc in re.findall(r"<PxInclude\b[^>]*>", x):
            f, v = re.search(r'ord="([^"]+)"', inc), re.search(r'variables="([^"]*)"', inc)
            if not f or not v:
                continue
            fil = f.group(1)
            les = nt.behov(fil.split("/", 3)[-1]) if fil.startswith("module://") else nt.behov_xml((t.ekstra or {}).get(fil.split("/Include/", 1)[-1] and "Include/" + fil.split("/Include/", 1)[-1], "") if "/Include/" in fil else "")
            for d in v.group(1).split("|"):
                k, _, s = d.partition("=")
                p = nm._dec(s[2:]).replace("station:|", "") if s.startswith("s:") else ""
                p = re.sub(r"\|.*$", "", p)
                if not p.startswith("slot:") or p == "slot:NA":
                    continue
                m = ab(p)
                ut.add(m)
                ut |= {f"{m}/{sl}" for var, sl in les if var == k}
    return ut


def _tekn_type(k: dict, p: dict, o: str) -> str | None:
    """Al, On, En or Num for a signal that belongs among the technical ones, else None."""
    b, n = str(p.get("beskr") or p.get("navn") or ""), nm._dec(o.rsplit("/", 1)[-1])
    if _IKKE.search(b) or re.search(r"(_|^)(KMD|AM|Auto|MAN|Manuell|SP\w*|RST|SET|HB\w*|Reboot)$", n):
        return None
    t = f"{b} {n}"
    if p["art"] == "bool":
        return "Al" if _ALARM.search(t) or p.get("alarm") else "On" if _STATUS.search(t) else None
    if p["art"] == "enum":
        return "En" if _ALARM.search(b) else None
    return "Num" if re.search(r"driftstid|timeteller|driftstimer|feilkode|error code", b, re.I) or (nr.kjenn(k["navn"] or "", b.lower()) or nr.regel("trykk")).sted == "eget" else None


def tekniske(spec: dict, an: dict, sider: dict):
    """TekniskeSignaler, on the user's template: the alarms and states that stand in no picture, a section per system."""
    import nabu_px as nx
    hode, rad = nk.mal("tekniskSignalHode.px"), nk.mal("tekniskSignalRad.px")
    if not hode or not rad:
        return None
    sett, m = vist(an, sider), nx._mappe_for(spec)
    navn = {x.s["id"]: x for x in an.get("_alle_sys") or []}
    seksj: list[tuple[str, list]] = []
    alle = []
    for s in sorted(an["systemer"], key=lambda q: (q["system"] == "-", q["id"])):
        rader = []
        for k in s["komp"].values():
            for p in k["punkter"]:
                o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])
                o = o[5:] if o.startswith("slot:") else o
                d = [nm._dec(x) for x in o.split("/points/", 1)[-1].split("/")]
                if o in sett or any(_ROMKODE.match(x) for x in d[1:-1]) or "Rom" in d[:-1] or (nx._rom_system(s) and "Diverse" not in d):
                    continue
                a = _tekn_type(k, p, o)
                if a:
                    rader.append((k["navn"] or "", {"Al": 0, "En": 1, "On": 2, "Num": 3}[a], d, o, a))
        if not rader:
            continue
        rader.sort(key=lambda r: (r[0], r[1], r[2]))
        x = navn.get(s["id"])
        if re.fullmatch(r"[3-9]\d\d", s["system"]):
            seksj.append((_systittel(s, rader[0][3], x.navn if x and s["system"] in ("310", "320", "330", "370") else ""), rader))
        else:                                   # what stands outside the systems is told apart by its own folders
            for r in rader:
                seksj.append((_systittel(s, r[3]), [r]))
        alle += [r[3] for r in rader]
    # the same system on several controllers of one building is one section
    samlet: dict[str, list] = {}
    for tit, r in seksj:
        samlet.setdefault(tit, []).extend(r)
    samlet = dict(sorted(samlet.items(), key=lambda x: (not re.match(r"3\d\d", x[0]), not re.match(r"\d", x[0]), x[0])))
    ut = ['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML -->", '<px version="1.0" media="hx:HxPxMedia">', "<import>",
          *(f'  <module name="{q}"/>' for q in ("baja", "bajaui", "converters", "gx", "kitPx", "vykonPro")), "</import>", "<content>",
          '<ScrollPane viewportBackground="whiteSmoke" borderPolicy="asNeeded">', '  <BorderPane name="content" margin="5.0" padding="0.0">',
          '    <FlowPane name="content" align="fill" background="whiteSmoke">', '      <ResponsivePane maxWidth="100.0%">',
          '        <BorderPane name="content" margin="5.0" padding="5.0" border="0.0 solid null" fill="whiteSmoke">',
          '          <BoundLabel name="content" text="Tekniske signaler" font="bold 30.0pt Tahoma" foreground="#404040" halign="left" wordWrapEnabled="true" padding="5.0"/>',
          "        </BorderPane>", "      </ResponsivePane>", ""]
    for tit, rader in samlet.items():
        ut += ['      <ResponsivePane minWidth="pref">', '        <BorderPane name="content" margin="5.0" border="1.0 solid #949494" fill="#f9f9f9">',
               '          <GridPane name="content" columnCount="1" rowGap="0.0">', '            <GridPane columnGap="514.0">',
               f'              <BoundLabel text={quoteattr(tit)} font="bold 14.0pt Tahoma" foreground="#404040" halign="left" valign="bottom" textToIconAlign="bottom" textIconGap="0.0" border="0.0 solid null" padding="10.0 10.0 5.0 5.0"/>',
               "            </GridPane>", f'            <PxInclude ord="file:^{m}/{TEKN}/tekniskSignalHode.px"/>']
        for _, _, d, o, a in rader:
            ut.append(f'            <PxInclude ord="file:^{m}/{TEKN}/tekniskSignalRad.px" variables={quoteattr(_tekn_var(d, o, a))}/>')
        ut += ["          </GridPane>", "        </BorderPane>", "      </ResponsivePane>", ""]
    if not samlet:
        ut += ['      <ResponsivePane maxWidth="100.0%" forceNewRow="true">', '        <BoundLabel name="content" text="Alle alarmer og driftssignaler står i systembildene." font="12.0pt Tahoma" foreground="#404040" halign="left" padding="10.0"/>', "      </ResponsivePane>"]
    ut += ["    </FlowPane>", "  </BorderPane>", "</ScrollPane>", "</content>", "</px>", ""]
    h = 120 + sum(75 + 24 * len(r) for r in samlet.values()) // (2 if len(samlet) > 3 else 1)
    return _side("Tekniske signaler", "\n".join(ut), {f"{TEKN}/tekniskSignalHode.px": hode, f"{TEKN}/tekniskSignalRad.px": rad}, None, alle, "TekniskeSignaler", max(400, h), 1480 if len(samlet) > 3 else 760)


def _maalere(spec: dict, an: dict) -> dict[str, list[tuple[str, str, str]]]:
    """{thermal|electric|water: [(name, folder, description)]}: the meters of the plant by what they measure."""
    if "_maalere" in an:
        return an["_maalere"]
    import nabu_px as nx
    ut: dict[str, list] = {"thermal": [], "electric": [], "water": []}
    for s in an["systemer"]:
        for k in s["komp"].values():
            kode = k["navn"] or ""
            if not re.match(r"(OE|EM|OF|QM|RE|XQ|EL|VM|ML)\d", kode) or len(k["punkter"]) < (4 if k["ledd"][:1] == ["Diverse"] else 2):
                continue
            p = k["punkter"][0]
            o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])[5:]
            i = o.rfind("/" + nm.nb_slot(kode) + "/")
            if i < 0:
                continue
            t = " ".join(f"{q['beskr']} {q['slot']}" for q in k["punkter"]).lower()
            r = nr.kjenn(kode, t)
            slag = "water" if re.search(r"vannm[åa]ler|water meter|forbruksvann|spedevann", t) or kode.startswith("OF") else "electric" if re.search(r"spenning|str[øo]m l|ampl|voltl|kwhtot|elm[åa]ler|el-m[åa]ler|cosphi", t) \
                else "thermal" if (r and r.id == "energimaler") or re.search(r"\bmwh\b|kwh|turtemp|returtemp|rt4|energi", t) else None
            if slag:
                b = re.split(r" - |, ", next((q["beskr"] for q in k["punkter"] if q["beskr"]), ""))[0]
                b = re.sub(r"^(?:SD\w+ )?energim[åa]ler(?: m-?bus)?\s*[,.:-]\s*(?=\w{3})", "", b, flags=re.I)
                b = (b[:1].upper() + b[1:]).strip()
                b = re.sub(r"^(?:SD\w+ )?(?:delta t|m[åa]lerstand|flow(?:temp)?|tur(?:temp)?|retur(?:temp)?|effekt|volum|feil)\w*\s+(m[åa]ler)", lambda g: g.group(1).capitalize(), b, flags=re.I)
                ut[slag].append((s["id"].split(" ")[0] + " " + kode, o[: i + 1] + nm.nb_slot(kode), re.sub(r"^SD\w+ ", "", b)))
    for l in ut.values():
        l.sort()
    an["_maalere"] = ut
    return ut


def energimaalere(spec: dict, an: dict):
    """One page of all the meters, on the module's own meter tables."""
    import nabu_px as nx
    m = _maalere(spec, an)
    if not any(m.values()) or not nk.har_modul():
        return None
    ut, ords, h = [], [], 110
    for slag, w in (("thermal", 830), ("electric", 500), ("water", 500)):
        l = m[slag]
        rot = f"px/beckhoff/TC2/include/tables/meters/{slag}_"
        if not l or not nk.modul_fil(rot + "header.px"):
            continue
        inc = f"module://{nk.modulnavn()}/{rot}"
        ut += ['      <ResponsivePane minWidth="pref" forceNewRow="true">', '        <BorderPane name="content" margin="5.0" padding="8.0 12.0" border="1.0 solid #949494" fill="#f9f9f9">',
               '          <GridPane name="content" columnCount="1" halign="left" rowGap="0.0">', f'            <PxInclude ord="{inc}header.px"/>']
        for navn, o, b in l:
            ut.append(f'            <PxInclude ord="{inc}content_freeDesc.px" variables="slotPath={_var(o)}"><String name="description" value={quoteattr(b[:34])}/></PxInclude>')
            ords.append(o)
        ut += ["          </GridPane>", "        </BorderPane>", "      </ResponsivePane>"]
        h += 60 + 21 * len(l)
    if not ut:
        return None
    t = _side("Energimålere", _enkel_side("Energimålere", ut), {}, None, ords, "Energimaalere", h, 900)
    t.absolutt, t.kilde = True, "modul:energimålere"
    return t


def _enkel_side(tittel: str, inn: list[str]) -> str:
    return "\n".join(['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML -->", '<px version="1.0" media="hx:HxPxMedia">', "<import>",
                      *(f'  <module name="{q}"/>' for q in ("baja", "bajaui", "converters", "gx", "kitPx", "vykonPro")), "</import>", "<content>",
                      '<ScrollPane viewportBackground="whiteSmoke" borderPolicy="asNeeded">', '  <BorderPane name="content" margin="5.0" padding="0.0">',
                      '    <FlowPane name="content" align="fill" background="whiteSmoke">', '      <ResponsivePane maxWidth="100.0%">',
                      '        <BorderPane name="content" margin="5.0" padding="5.0" border="0.0 solid null" fill="whiteSmoke">',
                      f'          <BoundLabel name="content" text={quoteattr(tittel)} font="bold 30.0pt Tahoma" foreground="#404040" halign="left" wordWrapEnabled="true" padding="5.0"/>',
                      "        </BorderPane>", "      </ResponsivePane>", *inn, "    </FlowPane>", "  </BorderPane>", "</ScrollPane>", "</content>", "</px>", ""])


def bare_maalere(spec: dict, an: dict, s: dict) -> bool:
    """A system of nothing but meters: the meter page has it."""
    med = {(o.rsplit("/", 1)[-1]) for l in _maalere(spec, an).values() for n, o, _ in l if n.split(" ")[0] == s["id"].split(" ")[0]}
    andre = [k for k in s["komp"].values() if nm.nb_slot(k["navn"] or "") not in med]
    return bool(med) and sum(len(k["punkter"]) for k in andre) <= 6


def systemtabell(spec: dict, an: dict, s: dict):
    """A system no drawing fits: its signals as rows, the way the technical signals stand, a section per component."""
    import nabu_px as nx
    hode, rad = nk.mal("tekniskSignalHode.px"), nk.mal("tekniskSignalRad.px")
    if not hode or not rad:
        return None
    m, ut, ords = nx._mappe_for(spec), [], []
    grupper: dict[str, list] = {}
    for k in s["komp"].values():
        for p in k["punkter"]:
            o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])[5:]
            d = [nm._dec(x) for x in o.split("/points/", 1)[-1].split("/")]
            a = _tekn_type(k, p, o) or ("On" if p["art"] == "bool" else "Num")
            mor = d[-2] if len(d) > 1 else ""
            if re.fullmatch(r"[A-Z]\d{3}_\d{2,3}", mor):                  # V320_001/IK001_Al: the component is in the name
                g = re.match(r"([A-ZÆØÅ]{2}\d{2,3})_", d[-1])
                mor = g.group(1) if g else "Diverse"
            grupper.setdefault(mor, []).append((d, o, a))
    if not grupper:
        return None
    n = 0
    for navn, l in sorted(grupper.items(), key=lambda x: (x[0] != "Diverse", x[0])):
        ut += ['      <ResponsivePane minWidth="pref">', '        <BorderPane name="content" margin="5.0" border="1.0 solid #949494" fill="#f9f9f9">', '          <GridPane name="content" columnCount="1" rowGap="0.0">',
               f'            <BoundLabel text={quoteattr("Målinger og signaler" if navn == "Diverse" else navn or "Signaler")} font="bold 14.0pt Tahoma" foreground="#404040" halign="left" padding="10.0 10.0 5.0 5.0"/>',
               f'            <PxInclude ord="file:^{m}/{TEKN}/tekniskSignalHode.px"/>']
        for d, o, a in l[:60]:
            ut.append(f'            <PxInclude ord="file:^{m}/{TEKN}/tekniskSignalRad.px" variables={quoteattr(_tekn_var(d, o, a))}/>')
            ords.append(o)
            n += 1
        ut += ["          </GridPane>", "        </BorderPane>", "      </ResponsivePane>"]
    tittel = _systittel(s, ords[0])
    if len(grupper) == 1 and "Diverse" not in grupper:                  # a heat pump with its own controller
        tittel += ", " + next(iter(grupper))
    t = _side(tittel, _enkel_side(tittel.replace(" ", " | ", 1), ut), {f"{TEKN}/tekniskSignalHode.px": hode, f"{TEKN}/tekniskSignalRad.px": rad}, None, ords, "systemtabell", 140 + 24 * n // 2 + 40 * len(grupper), 1480)
    return t


def _tekn_var(d: list[str], o: str, a: str) -> str:
    """The row picks one way to build the name from the folders around the point, and one box for its value."""
    import nabu_px as nx
    diverse = len(d) > 1 and d[-2] == "Diverse"
    if diverse:
        modus = "slotPathLD3" if len(d) >= 4 else "slotPathLD2"
        if modus == "slotPathLD3" and "$" in o.rsplit("/", 1)[-1]:
            modus = "slotPathLD3N"
    else:
        modus = "slotPathLC3" if len(d) >= 4 else "slotPathLF1"
    verdi = {"Al": "slotPathAl", "On": "slotPathOn", "En": "slotPathEn", "Num": "slotPathNum"}[a]
    fullt = "station:|slot:" + o
    return "|".join(f"{n}=s:{nx._esc_var(fullt if n in ('slotPath', modus, verdi) else fullt + '/NA')}" for n in nx._TEKN_VAR)


# --------------------------------------------------------------------------- the floor plans
def planbilde(spec: dict, an: dict, pl: dict, nr_: int):
    """A floor plan with the user's room mark on each room: the drawing scales with the window, and a click on a mark
    opens the room. The user put the marks where they are; here they become coordinates."""
    import base64
    import nabu_px as nx
    m = re.match(r"data:image/(png|jpeg|jpg|svg\+xml);base64,(.*)", pl.get("bilde") or "", re.S)
    rad = nk.mal("plan_rom.px")
    if not m or not rad:
        return None
    try:
        raa = base64.b64decode(m.group(2), validate=False)
    except ValueError:
        return None
    if len(raa) > 12_000_000:
        return None
    ext = {"png": "png", "jpeg": "jpg", "jpg": "jpg", "svg+xml": "svg"}[m.group(1)]
    liste = {r.kode: r for r in rom(spec, an)}
    B = 1600.0
    H = round(B * max(float(pl.get("h") or 700), 1) / max(float(pl.get("w") or 1000), 1))
    fil = re.sub(r"[^\w\-]", "_", str(pl.get("navn") or f"Plan_{nr_}")) or f"Plan_{nr_}"
    mappe, std = nx._mappe_for(spec), _er_standard(list(liste.values()))
    vs = re.search(r'viewSize="([\d.]+),([\d.]+)"', rad)
    bw, bh = (float(vs.group(1)), float(vs.group(2))) if vs else (60.0, 60.0)
    kol = tuple(sorted(set(re.findall(r"\$\(slotPath\)/(\w+)", rad))))
    merker, ords = [], []
    for mk in pl.get("markorer") or []:
        r = liste.get(str(mk.get("rom")))
        if not r:
            continue
        x, y = float(mk["x"]) * B - bw / 2, float(mk["y"]) * H - bh / 2
        v = [("slotPath", _var(r.mappe))] + ([] if std else [(n, _var(r.sign.get(n))) for n in kol])
        merker += [f"    <!-- {r.kode} -->", f'    <PxInclude layout="{x:.1f},{y:.1f},{bw:.1f},{bh:.1f}" ord="file:^{mappe}/Planbilder/plan_rom.px" variables={quoteattr("|".join(f"{a}={b}" for a, b in v))}/>']
        ords += list(r.sign.values())
    if not merker:
        return None
    tittel = str(pl.get("navn") or f"Plan {nr_}").replace("_", " ")
    xml = "\n".join(['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML -->", '<px version="1.0" media="hx:HxPxMedia">', "<import>",
                     *(f'  <module name="{q}"/>' for q in ("baja", "bajaui", "converters", "gx", "jxBrowser", "kitPx", "vykonPro", "workbench")), "</import>", "<content>", "<EdgePane>",
                     '  <FlowPane name="top" align="fill">', '    <ResponsivePane maxWidth="100.0%" forceNewRow="true">', '      <CanvasPane name="content" viewSize="1300.0,80.0" halign="left" background="#f9f9f9">',
                     f'        <BoundLabel layout="0.0,0.0,1300.0,50.0" text={quoteattr(tittel + " | Romregulering")} font="bold 30.0pt Tahoma" foreground="#404040" halign="left" valign="bottom" wordWrapEnabled="true" padding="0.0 0.0 0.0 10.0"/>',
                     "      </CanvasPane>", "    </ResponsivePane>", "  </FlowPane>", f'  <CanvasPane name="center" viewSize="{B:.1f},{H:.1f}" scale="fit" minScaleFactor="0.5" maxScaleFactor="2.5">',
                     f'    <Picture layout="0.0,0.0,{B:.1f},{H:.1f}" image="file:^{mappe}/Planbilder/{fil}.{ext}" scale="fitRatio"/>', *merker, "  </CanvasPane>", "</EdgePane>", "</content>", "</px>", ""])
    rad2 = rad if std else re.sub(r"\$\(slotPath\)/(\w+)", r"$(\1)", rad)
    t = _side(tittel, xml, {"Planbilder/plan_rom.px": rad2}, None, ords, fil, int(H + 100), int(B))
    t.kilde = "mal:planbilder"
    t.filer = {f"Planbilder/{fil}.{ext}": raa}
    return t


# --------------------------------------------------------------------------- the picture of one room
def romvisninger(spec: dict, an: dict, bib) -> dict[str, str]:
    """{room folder: the px its Systembilde is}: the user's room picture, asking for the names this room has."""
    x = nk.mal("view_room_overview_radiator.px")
    if not x:
        return {}
    ut = {}
    for r in rom(spec, an):
        n = len(r.mappe) + 1
        bytt = {k: o[n:] for k, o in r.sign.items() if o.startswith(r.mappe + "/")}
        if not any(k == "RT" or k[:2] in ("SK", "SQ") for k in bytt):
            continue
        ut[r.mappe] = bib.egen("view_room_overview", x, {k: v for k, v in bytt.items() if k != v}, "Rombilder")
    return ut


def vedlegg() -> dict[str, str]:
    """The templates as they are, to start from when something is to be drawn by hand."""
    ut = {}
    for f in ("Romoversikt.px", "inc_romliste_overskrift_v7.px", "inc_romliste_rad_v7.px", "Spjeldoversikt.px", "Spjeld_Oversikt_Overskrift.px", "Spjeld_Oversikt_spjeldType1.px",
              "tekniskSignalHode.px", "tekniskSignalRad.px", "view_room_overview_radiator.px"):
        x = nk.mal(f)
        if x:
            ut[f"{MAL}/{f}"] = x
    if ut:
        ut[f"{MAL}/LESMEG.txt"] = ("Malene sidene er laget fra, slik de var før NABU tilpasset dem. De brukes ikke av noe annet bilde.\r\n"
                                   "Romliste, Spjeldliste og Tekniske_Signaler har de tilpassede utgavene. Skal du lage noe eget, ta en kopi herfra til Custom.\r\n")
    return ut
