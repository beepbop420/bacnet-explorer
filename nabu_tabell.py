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

import math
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
        self.spjeld: dict[tuple[str, str], dict[str, tuple[str, str]]] = {}      # (Q, 01) -> {SQ4_POS: (signal, kind)}: a big room has many
        self.mapper: dict[str, int] = {}

    @property
    def plan(self) -> str:
        if m := re.match(r"(U\d|\d{2})_", self.kode):
            return m.group(1).lstrip("0") or "0"                                # 05_30 is room 30 on floor 5
        n = re.sub(r"\D", "", re.sub(r"_\d$", "", self.kode)) or "0"            # 02200_2 is the second set in room 02200
        return n[:2] if len(n) == 5 else n[0]                                # 10110 is room 110 on floor 10

    def har(self, *n: str) -> bool:
        return any(x in self.sign for x in n)


def _planrang(p: str) -> tuple:
    """U2, U1, 1, 2, 10: the cellars from the bottom, then the floors as numbers."""
    m = re.fullmatch(r"U(\d+)", p, re.I)
    return (0, -int(m.group(1)), "") if m else (1, int(p), "") if p.isdigit() else (2, 0, p)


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


_FLERE_ROM = re.compile(r"\brom\s+([A-ZÆØÅ]?\d{2,5}[A-Z]?(?:\s*(?:/|,|\bog\b|&)\s*[A-ZÆØÅ]?\d{2,5}[A-Z]?)*)(?!\d)", re.I)


def rom_i_tekst(b: str) -> list[str]:
    """The rooms a text names: Rom C123/C124 is both, and A026/159 is A026 and A159."""
    m = _FLERE_ROM.search(b or "")
    if not m:
        return []
    ut, bokstav = [], ""
    for x in re.split(r"\s*(?:/|,|\bog\b|&)\s*", m.group(1).upper()):
        bokstav = x[0] if x[:1].isalpha() else bokstav
        ut.append(x if x[:1].isalpha() else bokstav + x)
    return ut


def _digital(b: str) -> str | None:
    """What an on/off signal of a room says: a damper that is open on the supply (DT) or the extract (DA), somebody there (PIR)."""
    t = (b or "").lower()
    if re.search(r"bevegelse|tilstede|\bpir\b", t):
        return "PIR"
    if re.search(r"endebryter|spjeld (?:[åa]pent?|stilling)|spjeldstilling", t) and "spjeld" in t and "brann" not in t:
        return "DA" if re.search(r"avtrekk|fraluft", t) else "DT" if re.search(r"tilluft", t) else None
    return None


def spjeldstyringer(spec: dict, an: dict) -> list[dict]:
    """Dampers that are open or shut, run by motion in the rooms: one component with the motion, the end switches, a switch
    and an alarm each way. [{navn, mappe, PIR, V, DT, DT2, DA, DA2, OA, LA, alle}]"""
    if "_spjeldst" in an:
        return an["_spjeldst"]
    import nabu_px as nx
    ut = []
    for s in an["systemer"]:
        for k in s["komp"].values():
            slag = [(p, _digital(str(p.get("beskr") or ""))) for p in k["punkter"] if p["art"] == "bool"]
            if not any(x in ("DT", "DA") for _, x in slag):
                continue
            rom_ = next((r for p, x in slag if x and (r := rom_i_tekst(str(p.get("beskr") or "")))), [])
            if not rom_:
                continue
            ord_ = lambda p: nx._ord(spec, p["enhet"], p["sti"], p["slot"])[5:]
            g = {"navn": "/".join(rom_), "rom": rom_}
            g["mappe"] = min((ord_(p) for p in k["punkter"]), key=len).rsplit("/", 1)[0]
            hele = [p for q in s["komp"].values() for p in q["punkter"] if ord_(p).startswith(g["mappe"] + "/")]           # S1_AL is read as a part of S1, and is in the same folder
            g["alle"] = [ord_(p) for p in hele]
            for p, x in slag:
                if x:
                    g.setdefault(x if x not in g else x + "2", ord_(p))
            for p in hele:
                b, o = str(p.get("beskr") or ""), ord_(p)
                if p["art"] == "enum" and (re.search(r"auto", b, re.I) or re.search(r"(KMD|AM|Auto|Tvang\w*)$", o)):
                    g.setdefault("V", o)
                elif p["art"] == "num" and re.search(r"ettergang|forsinkelse|holdetid", b, re.I):
                    g.setdefault("T", o)
                elif p["art"] == "bool" and (v := "OA" if re.search(r"\b[åa]pne\b", b, re.I) else "LA" if re.search(r"\b(steng|lukke?)\b", b, re.I) else ""):
                    g.setdefault(v, next((q for q in g["alle"] if re.fullmatch(re.escape(o) + r"[_/](AL?|Alarm|Feil|Err)", q, re.I)), None) or "")
            ut.append(g)
    ut.sort(key=lambda g: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", g["navn"])])
    an["_spjeldst"] = ut
    return ut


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
                if (j := next((j for j in range(2, len(d) - 1) if d[j] == "Rom" and re.fullmatch(r"\$3\d{2,4}\w?(?:_\d)?", d[j - 1]) and re.fullmatch(r"\$356[34]", d[j - 2])), None)) is not None:
                    i = j - 1                                                 # 563/10110/Rom/RT601_PV
                elif i is None and len(d) >= 4 and re.fullmatch(r"\$356[34]", d[-4]) and re.fullmatch(r"\$3\d{2,4}\w?(?:_\d)?", d[-3]) and re.match(r"S[KQ]\d", d[-2]):
                    i = len(d) - 3                                            # 563/10110/SQ401/POS
                if i is None and (j := next((j for j in range(2, len(d) - 1) if re.fullmatch(r"\$3\d{2,4}\w?", d[j]) and re.fullmatch(r"\$3\d{3}", d[j - 1]) and re.fullmatch(r"\$356[34]", d[j - 2]) and re.match(r"[A-ZÆØÅ]{2}\d{3}(_|$)", d[j + 1])), None)) is not None:
                    i = j                                                         # 564/001/1001/RT601_PV: the number after the system number
                if i is None and (j := next((j for j in range(2, len(d) - 1) if d[j - 1].startswith("Plan_") and re.fullmatch(r"\$356[34]", d[j - 2])), None)) is not None:
                    i = j                                                         # 563/Plan_5/05_30/SQ401/POS
                if i is None and s["id"] in talls and len(d) >= 3:
                    i = len(d) - 2
                bygg = nm._dec(d[0])[1:] if re.fullmatch(r"\$2b\d{6}", d[0]) else " ".join(nm._dec(x) for x in d[: next((j for j, x in enumerate(d) if re.match(r"\$?3?\d", x)), 0)])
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
                if ro and (g := re.match(r"S([QK])([45])(\d{2})_", navn.upper())) and "/" in o[len(mappe) + 1:]:
                    r.spjeld.setdefault((g.group(1), g.group(3)), {}).setdefault(ro, (o, art))
                if ro and (ro not in r.sign or (ro == "SB_Gn" and r.art.get(ro) == "bool" and art != "bool")):
                    r.sign[ro], r.art[ro] = o, art
    # on or off, and said to be of a room: motion, and dampers with end switches, wherever they are wired
    for s in an["systemer"]:
        for k in s["komp"].values():
            for p in k["punkter"]:
                if p["art"] == "bool" and (x := _digital(str(p.get("beskr") or ""))):
                    for kode in rom_i_tekst(str(p.get("beskr") or "")):
                        for (_, q), r in ut.items():
                            if kode in [y if y[:1].isalpha() else q[:1] + y for y in q.upper().split("/")]:
                                o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])[5:]
                                r.sign.setdefault(x, o)
                                r.art.setdefault(x, "bool")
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
    import nabu_fasit
    egne = (spec.get("valg") or {}).get("romnavn") or {}
    liste = []
    # 563/301 with the rooms A301, A302 under it is where the rooms are, not a room
    over = {m.rsplit("/", 1)[0] for r in ut.values() for m in r.mapper} | {m.rsplit("/", 2)[0] for r in ut.values() for m in r.mapper if m.endswith("/Rom")}
    for r in ut.values():
        if r.kode.isdigit() and set(r.mapper) & over:
            continue
        if not r.har("RT", "SB_Gn", "RY", *(x for x in _SIGN if x[0] == "S")):
            continue
        r.navn = max(r.bruk, key=r.bruk.get) if r.bruk else ""
        r.navn = r.navn[:1].upper() + r.navn[1:]
        r.mappe = max(r.mapper, key=lambda m: (r.sign.get("RT", "").startswith(m + "/"), r.mapper[m]))
        # what is written here comes first, then what the station says, then what a text on a point says
        r.auto = nabu_fasit.tekst(spec, r.mappe).get("Betjener") or r.navn
        r.navn = str(egne.get(f"{r.bygg}|{r.kode}") or r.auto)
        liste.append(r)
    liste.sort(key=lambda r: (r.bygg, _planrang(r.plan), [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", r.kode)]))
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


def _topp(xml: str) -> tuple[str, list[str], str]:
    """What stands directly on the canvas of an include, each with the space in front of it, and what is around."""
    a = re.search(r"<CanvasPane\b[^>]*>", xml).end()
    b = xml.rindex("</CanvasPane>")
    ut, i = [], a
    while (m := re.compile(r"\s*<(!--|\w+)").match(xml, i)):
        if m.group(1) == "!--":
            j = xml.index("-->", m.end()) + 3
        else:
            dyp, j = 0, m.start(1) - 1
            for t in re.compile(rf"<(/?){m.group(1)}\b[^>]*?(/?)>").finditer(xml, j):
                dyp += -1 if t.group(1) else 0 if t.group(2) else 1
                if dyp == 0:
                    j = t.end()
                    break
        if j > b:
            break
        ut.append(xml[i:j])
        i = j
    return xml[:a], ut, xml[i:]


def _sett_sammen(foer: str, deler: list[str], etter: str) -> str:
    """Back together, without the comments that no longer have anything under them."""
    kom = lambda x: x.lstrip().startswith("<!--")
    return foer + "".join(d for i, d in enumerate(deler) if not (kom(d) and (i + 1 == len(deler) or kom(deler[i + 1])))) + etter


def _uten_kolonner(xml: str, hull: list[tuple[float, float]], bort: tuple[str, ...] = ()) -> str:
    """A row or its heading with some of its columns taken out and the rest moved together. A heading over several
    columns gets narrower; one that is over none, or in bort, goes."""
    ny = lambda x: x - sum(max(0.0, min(x, b) - a) for a, b in hull)
    foer, deler, etter = _topp(xml)
    ut = []
    for d in deler:
        if (m := re.search(r'^\s*<\w+[^>]*?\blayout="([\d.,-]+)"', d)):
            x, y, w, h = (float(v) for v in m.group(1).split(","))
            x1, x2 = ny(x), ny(x + w)
            if x2 - x1 < min(w, 6.0) or any(f'text="{t}"' in d for t in bort):
                continue
            d = d[:m.start(1)] + f"{x1:.1f},{y:.1f},{x2 - x1:.1f},{h:.1f}" + d[m.end(1):]
        elif (m := re.search(r'^\s*<Line\b[^>]*?\bgeom="([^"]+)"', d)):
            n = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", m.group(1))]
            p = [(ny(x), y) for x, y in zip(n[0::2], n[1::2])]
            if len({y for _, y in p}) == 1 and abs(p[0][0] - p[-1][0]) < 6.0 or any(n[0] >= a and n[-2] <= b for a, b in (GRUPPER[t] for t in bort)):
                continue
            d = d[:m.start(1)] + " ".join(f"{x:.1f},{y:.1f}" for x, y in p) + d[m.end(1):]
        ut.append(d)
    foer = re.sub(r'viewSize="([\d.]+),', lambda m: f'viewSize="{ny(float(m.group(1))):.1f},', foer, count=1)
    return _sett_sammen(foer, ut, etter)


# the columns of the user's room list: where each stands, and the signals that fill it. The gap after a group goes with it.
KOLONNER = (("VAV", 44, 100, ("SQ4_POS", "SQ5_POS", "SK4_POS", "SK5_POS", "SQ4_FLOW", "SQ5_FLOW", "SK4_FLOW", "SK5_FLOW", "SQ_Gn"), ""), ("Navn", 100, 265, (), ""),
            ("RT", 265, 365, ("RT",), "T"), ("RT_WSP", 365, 445, ("RT_WSP",), "T"), ("RT_SP", 445, 525, ("RT_SP",), "T"), ("RT_SP_ADJ", 525, 605, ("RT_SP_ADJ",), "T"),
            ("SB_Gn", 615, 710, ("SB_Gn",), "V"), ("RY", 720, 835, ("RY",), "C"), ("RY_SP", 835, 915, ("RY_SP",), "C"),
            ("T", 925, 1020, ("SQ4_POS", "SK4_POS", "SQ_Gn", "DT"), "S"), ("A", 1020, 1115, ("SQ5_POS", "SK5_POS", "SQ_Gn", "DA"), "S"))
GRUPPER = {"Temperaturregulering": (265, 610), "Varme": (615, 715), "CO2-regulering": (720, 920), "Spjeldstilling": (925, 1115)}
GRUPPE = {"T": ("Temperaturregulering", 605, 615), "V": ("Varme", 710, 720), "C": ("CO2-regulering", 915, 925), "S": ("Spjeldstilling", 1115, 1125)}


def _tomme(liste: list[Rom]) -> tuple[list[tuple[float, float]], tuple[str, ...]]:
    """The columns no room in the plant has anything for, and the headings that then say no more than the column does."""
    bruk = {n for r in liste for n in r.sign}
    hull, bort = [], []
    igjen: dict[str, int] = {}
    for navn, a, b, sign, g in KOLONNER:
        if any(r.navn for r in liste) if navn == "Navn" else bruk & set(sign):
            igjen[g] = igjen.get(g, 0) + 1
        else:
            hull.append((float(a), float(b)))
    for g, (tekst, a, b) in GRUPPE.items():
        if not igjen.get(g):
            hull.append((float(a), float(b)))
        elif igjen[g] == 1 and g in "TC":                       # «Temperaturregulering» over the one column Temperatur
            bort.append(tekst)
    return sorted(hull), tuple(bort)


def _forklaring(xml: str, bruk: set[str]) -> str:
    """The key at the top, with only what is on the page: no mark for constant air in a plant that has none."""
    m = re.search(r'(<GridPane[^>]*columnCount=")(\d+)("[^>]*>)((?:\s*<BoundLabel\b[^>]*/>)+)(\s*</GridPane>)', xml)
    if not m:
        return xml
    lab = re.findall(r"\s*<BoundLabel\b[^>]*/>", m.group(4))
    par, ut = [lab[i:i + 2] for i in range(0, len(lab) - 1, 2)], []
    for a, b in par:
        if ('text="VAV"' in a and "VAV" not in bruk) or ('text="CAV"' in a and "CAV" not in bruk) or ("darkOrange" in a and "SP" not in bruk) or ("dodgerBlue" in a and "WSP" not in bruk):
            continue
        if "dodgerBlue" in a and "ADJ" not in bruk:
            b = re.sub(r'text="[^"]*"', 'text="Aktivt settpunkt"', b)
        ut += [a, b]
    if len(ut) == len(lab) and "ADJ" in bruk:
        return xml
    if not ut:                                                    # nothing to explain: the line goes, and the pane around it
        i, j = xml.rfind("<ResponsivePane", 0, m.start()), xml.index("</ResponsivePane>", m.end()) + len("</ResponsivePane>")
        return xml[:i].rstrip() + "\n\n      " + xml[j:].lstrip() if i > 0 and "<ResponsivePane" not in xml[i + 5:m.start()] else xml
    return xml[:m.start()] + m.group(1) + str(len(ut)) + m.group(3) + "".join(ut) + m.group(5) + xml[m.end():]


def _bruk_av(liste: list[Rom]) -> set[str]:
    n = {x for r in liste for x in r.sign}
    luft = {x[:2] for r in liste if not getattr(r, "hoved", False) for x in r.sign}
    return {b for b, p in (("VAV", "SQ"), ("CAV", "SK")) if p in luft} | ({"SP"} if n & {"RT_SP", "RY_SP"} else set()) | ({"WSP"} if "RT_WSP" in n else set()) | ({"ADJ"} if "RT_SP_ADJ" in n else set())


def _var(o: str | None) -> str:
    import nabu_px as nx
    return "s:" + nx._esc_var("station:|slot:" + o) if o else "s:" + nx._esc_var("slot:NA")


def _rad(r: Rom, std: bool, kol: tuple[str, ...]) -> str:
    sm = getattr(r, "spjeldmappe", "")
    v = [("Rommappe", _var(None if sm else r.mappe)), *([("Spjeldmappe", _var(sm))] if sm else [])]
    if not std:
        s = dict(r.sign)
        if "SQ_Gn" in s:                       # a damper that only has its output: that is how far it is open
            for n in ("SQ4_POS", "SQ5_POS"):
                if not r.har("SQ4_POS", "SQ5_POS", "SK4_POS", "SK5_POS"):
                    s[n] = r.sign["SQ_Gn"]
        v += [(n, _var(s.get(n))) for n in kol]
        v += [("VAV", _var(next((r.sign[n] for n in _SIGN if n[:2] == "SQ" and n in r.sign), None))),
              ("CAV", _var(None if getattr(r, "hoved", False) else next((r.sign[n] for n in _SIGN if n[:2] == "SK" and n in r.sign), None))),
              ("SB_Soyle", _var(r.sign.get("SB_Gn") if r.art.get("SB_Gn") != "bool" else None))]
    return quoteattr("|".join(f"{a}={b}" for a, b in v))


def _kolonner(xml: str) -> tuple[str, ...]:
    return tuple(sorted(set(re.findall(r"\$\(Rommappe\)/(\w+)", xml))))


def _grupper(liste: list[Rom], alle: list[Rom] = ()) -> list[tuple[str, list[Rom]]]:
    """Plan 1, or Bygg A, plan 1 when the plant has several buildings, also where only one of them is in this list."""
    flere = len({r.bygg for r in alle or liste}) > 1
    ut: dict[str, list[Rom]] = {}
    for r in liste:
        b = (f"Bygg {r.bygg}" if re.fullmatch(r"[A-ZÆØÅ]{1,3}", r.bygg) else r.bygg) if flere and nm.sted_tekst([r.bygg]) else ""
        ut.setdefault(f"{b}, plan {r.plan}" if b else f"Plan {r.plan}", []).append(r)
    return list(ut.items())


def _systittel(s: dict, o: str, navn: str = "") -> str:
    """360.001 Ventilasjon, bygg A: the system, what it is, and which building or controller when it says."""
    d = [nm._dec(x) for x in o.split("/points/", 1)[-1].split("/")]
    nr_ = s["id"].split(" ")[0]
    i = next((i for i, x in enumerate(d) if re.fullmatch(r"s?\d{2,3}", x)), 0)
    if s["system"] == "-" or not re.fullmatch(r"\d{3}(\.\d+)?", nr_) or s["system"] < "200":
        nr_ = ".".join(d[i:i + 2]) if i < len(d) - 2 and re.fullmatch(r"\d{2,3}", d[i]) else ""
    pre = nm.sted_tekst(d[:i])
    hale = f", bygg {pre}" if re.fullmatch(r"[A-ZÆØÅ]{1,3}", pre) else f", {pre}" if pre else ""
    return (f"{nr_} {navn or s['navn']}" if nr_ else "Tavle og undersentral") + hale


def strek(tit: str) -> str:
    """542.001 - Brannsentral, bygg A: a system with its name, as the plants write it over a card."""
    t = re.sub(r"^(\d+\.\d+) (?=bygg )", r"\1, ", tit)
    t = re.sub(r"^(\S+) Annet\b(,?) ?", r"\1\2 ", t)
    return re.sub(r"^(\d{3}(?:\.\w+)?) (?=\S)", r"\1 - ", t).strip(" -,")


def _ti(d: float, mest: float) -> float:
    """What a column lacks, in whole tens, and never more than mest."""
    return float(math.ceil(max(0.0, min(d, mest)) / 10) * 10)


# the name of a row that says where it is: the building in front, or the controller when the tag has no building
_TEKN_STED = {"slotPathLN": "%displayName%",
              "slotPathLC4": "%parent.parent.parent.parent.displayName%.%parent.parent.parent.displayName%.%parent.parent.displayName%-%parent.displayName%_%displayName%",
              "slotPathLD4": "%parent.parent.parent.parent.displayName%.%parent.parent.parent.displayName%.%parent.parent.displayName%-%displayName%",
              "slotPathLK4": "%parent.parent.parent.parent.displayName%.%parent.parent.parent.displayName%.%parent.parent.displayName%-%parent.displayName%",
              "slotPathLUC": "%parent.device.displayName%  %parent.displayName%_%displayName%", "slotPathLUD": "%parent.device.displayName%  %displayName%",
              "slotPathLUE": "%parent.device.displayName%  %parent.parent.displayName%_%displayName%",
              "slotPathLUS": "%parent.device.displayName%  %parent.parent.parent.displayName%.%parent.parent.displayName%-%parent.displayName%_%displayName%",
              "slotPathLUT": "%parent.device.displayName%  %parent.parent.parent.displayName%.%parent.parent.displayName%-%displayName%"}


def tekn_navn(d: list[str], enhet: str, hvor: str) -> tuple[str, str]:
    """(variable, the name as it will stand) for a row in a section that covers more than one place."""
    diverse = len(d) < 2 or d[-2] in ("Diverse", "SYSTEM")
    if hvor == "bygg" and len(d) >= 5:
        if not diverse and re.fullmatch(r"B[IO]|D[IO]", d[-1]):          # the contactor itself: A.744.001-K36, as the plants write it
            return "slotPathLK4", f"{d[-5]}.{d[-4]}.{d[-3]}-{d[-2]}"
        return ("slotPathLD4", f"{d[-5]}.{d[-4]}.{d[-3]}-{d[-1]}") if diverse else ("slotPathLC4", f"{d[-5]}.{d[-4]}.{d[-3]}-{d[-2]}_{d[-1]}")
    if hvor == "system" and len(d) >= 4:
        return ("slotPathLUT", f"{enhet}  {d[-4]}.{d[-3]}-{d[-1]}") if diverse else ("slotPathLUS", f"{enhet}  {d[-4]}.{d[-3]}-{d[-2]}_{d[-1]}")
    if diverse and len(d) >= 3 and (re.match(r"[A-ZÆØÅ]{2,3}\d{2}", d[-3]) or d[-4:-3] == ["SYSTEM"]):                 # SYSTEM/OU001/Diverse/AL
        return "slotPathLUE", f"{enhet}  {d[-3]}_{d[-1]}"
    return ("slotPathLUD", f"{enhet}  {d[-1]}") if diverse else ("slotPathLUC", f"{enhet}  {d[-2]}_{d[-1]}")


def tekn_rader_for(navn: list[str], tekster: list[str], steder: set[str]) -> tuple[str, str]:
    """The head and the row of the technical signals, as wide as what stands on the page needs and no wider."""
    hode, rad = nk.mal("tekniskSignalHode.px"), nk.mal("tekniskSignalRad.px")
    if not (hode and rad):
        return "", ""
    if steder:
        lab = re.search(r'\n\s*<BoundLabel\b(?:(?!</BoundLabel>).)*\$\(slotPathLC3\)(?:(?!</BoundLabel>).)*</BoundLabel>', rad, re.S).group(0)
        rad = rad.replace(lab, lab + "".join(re.sub(r'format="[^"]*"', lambda _: f'format="{_TEKN_STED[s]}"', lab.replace("$(slotPathLC3)", f"$({s})"), count=1) for s in sorted(steder)))
    d = max(-120.0, min(220.0, math.ceil((max(map(nm.tekst_px, tekster), default=0) + 24 - 305) / 10) * 10.0))
    d2 = max(-140.0, min(180.0, math.ceil((max((nm.tekst_px(n, 12, True) for n in navn), default=0) + 26 - 292) / 10) * 10.0))
    return tuple(_utvid(_utvid(x, 597, d), 292, d2) for x in (hode, rad))


def _tekn_rader(spec: dict, an: dict) -> tuple[str, str]:
    """The head and the row for a system no drawing fits, with the column for the description as wide as the plant's own
    descriptions. One size for all such pages, since they share the files."""
    if "_tekn_rader" not in an:
        import nabo_bog as nb
        hode, rad = nk.mal("tekniskSignalHode.px"), nk.mal("tekniskSignalRad.px")
        lengst = max((nm.tekst_px(nb.vis_tekst(str(p.get("beskr") or ""))) for s in an["systemer"] for k in s["komp"].values() for p in k["punkter"]), default=0)
        d = _ti(lengst + 14 - 305, 220)
        # the name as the row writes it: system.number-component_slot, or system.number-slot for what lies in Diverse
        import nabu_px as nx
        lengst = 0.0
        for s in an["systemer"]:
            for k in s["komp"].values():
                for p in k["punkter"]:
                    q = [nm._dec(x) for x in nx._ord(spec, p["enhet"], p["sti"], p["slot"]).split("/points/", 1)[-1].split("/")]
                    lengst = max(lengst, nm.tekst_px(".".join(q[-4:-2]) + "-" + ("" if q[-2:-1] == ["Diverse"] else (q[-2] if len(q) > 1 else "") + "_") + q[-1], 12, True))
        d2 = _ti(lengst + 16 - 292, 160)
        if hode and rad:
            hode, rad = (_utvid(_utvid(x, 597, d), 292, d2) for x in (hode, rad))
        an["_tekn_rader"] = (hode, rad)
    return an["_tekn_rader"]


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


# --------------------------------------------------------------------------- a list too long for one page
MAKS_RADER = 220


def _med_seksjoner(t, foer: str, seksjoner: list[tuple[str, int, str]], etter: str):
    """The page put together, with its sections kept so it can be cut in several."""
    t.foer, t.seksjoner, t.etter = foer.rstrip(), seksjoner, etter
    t.xml = "\n".join([t.foer, "", *(x for _, _, x in seksjoner), etter]).replace("\r\n", "\n")
    return t


def _kortnavn(a: str, b: str) -> str:
    """Plan 1 til 3, 310.001 til 330.002: what stands on a page, from its first section to its last."""
    a, b = (re.sub(r"^Felles – ", "", q) for q in (a, b))
    if a == b:
        return a
    x, y = re.match(r"\d{3}(?:\.\d+)?", a), re.match(r"\d{3}(?:\.\d+)?", b)
    if x and y:
        return x.group(0) if x.group(0) == y.group(0) else f"{x.group(0)} til {y.group(0)}"
    if x:
        return f"{x.group(0)} og resten"
    if a.startswith("Plan ") and b.startswith("Plan "):
        return f"{a} til {b[5:]}"
    return f"{a} til {y.group(0) if y else b[:1].lower() + b[1:] if not b[:2].isupper() else b}"


def i_sider(t, sti: str, mappe: str) -> dict:
    """{path: page}. A station takes a second for every couple of hundred rows, so a long list becomes pages, cut
    between its sections, with the others one click away at the top."""
    seks = getattr(t, "seksjoner", None) or []
    if sum(n for _, n, _ in seks) <= MAKS_RADER * 1.3 or len(seks) < 2:
        return {sti: t}
    deler: list[list] = [[]]
    for s in seks:
        if deler[-1] and sum(x[1] for x in deler[-1]) + s[1] > MAKS_RADER:
            deler.append([])
        deler[-1].append(s)
    navn = [_kortnavn(d[0][0], d[-1][0]) for d in deler]
    navn = [n if navn.count(n) == 1 else f"{n} ({navn[:i + 1].count(n)})" for i, n in enumerate(navn)]
    stier = [sti if i == 0 else f"{sti[:-3]}_{i + 1}.px" for i in range(len(deler))]
    ut = {}
    import copy
    for i, d in enumerate(deler):
        lenker = [f'            <BoundLabel text={quoteattr(n)} font="{"bold " if j == i else ""}12.0pt Tahoma" foreground="{"#404040" if j == i else "dodgerBlue"}" halign="left"' +
                  (' padding="4.0 5.0"/>' if j == i else f' mouseOver="outline" padding="4.0 5.0"><ValueBinding ord="slot:" hyperlink={quoteattr(f"file:^{mappe}/{stier[j]}")} summary="" popupEnabled="false"/></BoundLabel>') for j, n in enumerate(navn)]
        topp = "\n".join(['      <ResponsivePane maxWidth="100.0%" forceNewRow="true">', '        <BorderPane name="content" margin="5.0" padding="0.0" border="0.0 solid null">',
                          f'          <GridPane name="content" columnCount="{min(6, len(navn))}" halign="left" columnGap="24.0" rowGap="4.0">', *lenker, "          </GridPane>", "        </BorderPane>", "      </ResponsivePane>", ""])
        q = copy.copy(t)
        q.seksjoner = d
        q.navn = t.navn if i == 0 else f"{t.navn} {i + 1}"
        q.xml = "\n".join([t.foer, "", topp, *(x for _, _, x in d), t.etter]).replace("\r\n", "\n")
        q.h = int(200 + sum(95 + 24 * n for _, n, _ in d) // (2 if t.w > 1300 and len(d) > 3 else 1))
        q.sidene = [s for s in stier if s != stier[i]]
        ut[stier[i]] = q
    return ut


def _firkant(x: float, w: float, var: str, tips: str, sann: str = "green", usann: str = "white", h: float = 28.0, tekst: bool = True) -> str:
    """The small square the plants use for on and off, with the word beside it: the colour never says it alone."""
    b = f"module://{nk.modulnavn()}/symbols/box/box_10x10_"
    return (f'  <BoundLabel layout="{x:.1f},0.0,{w:.1f},{h:.1f}" font="12.0pt Tahoma" foreground="#404040" halign="left" mouseOver="highlight">\n'
            f'    <BoundLabelBinding ord="$({var})" degradeBehavior="hide" popupEnabled="false" statusEffect="none">\n'
            + ('      <ObjectToString name="text" format="%out.value%"/>\n' if tekst else "") +
            f'      <IBooleanToSimple name="image"><Image name="trueValue" value="{b}{sann}.svg"/><Image name="falseValue" value="{b}{usann}.svg"/></IBooleanToSimple>\n'
            f'    </BoundLabelBinding>\n    <PopupBinding ord="$({var})" degradeBehavior="hide"/>\n    <ToolTipBinding ord="$({var})" degradeBehavior="hide" toolTip="{tips}"/>\n  </BoundLabel>\n')


def _gruppehode(x: float, w: float, t: str) -> str:
    """A heading over columns that belong together, with its line, the way the user's template has it."""
    return (f'  <BoundLabel layout="{x:.1f},0.0,{w:.1f},18.0" text="{t}" font="bold 10.0pt Tahoma" foreground="#707070" halign="center"/>\n'
            f'  <Line stroke="silver" geom="{x + 5:.1f},19.0 {x + w - 5:.1f},19.0"/>\n')


def _kolonnehode(x: float, w: float, t: str) -> str:
    return f'  <BoundLabel layout="{x:.1f},22.0,{w:.1f},22.0" text="{t}" font="bold 12.0pt Tahoma" foreground="#404040" halign="left" padding="0.0 0.0 0.0 8.0"/>\n'


def _med_digitale(hode: str, rad: str, digi: set[str]) -> tuple[str, str]:
    """The room list for a plant where dampers are open or shut: the square in the place of the percent, and a column for motion."""
    inn = ""
    if "DT" in digi:
        inn += _firkant(933, 87, "DT", "Endebryter tilluftsspjeld: %out.value%")
    if "DA" in digi:
        inn += _firkant(1028, 87, "DA", "Endebryter avtrekksspjeld: %out.value%")
    if "PIR" in digi:
        inn += _firkant(1133, 102, "PIR", "Bevegelse: %out.value%")
        bred = lambda x: re.sub(r'(viewSize=")1115\.0', r"\g<1>1235.0", re.sub(r'(geom="0\.0,[\d.]+ )1115\.0', r"\g<1>1235.0", x))
        hode, rad = bred(hode), bred(rad)
        hode = re.sub(r"(</CanvasPane>)", (_gruppehode(1125, 110, "Tilstedeværelse") + _kolonnehode(1125, 110, "Bevegelse")).replace("\\", "\\\\") + r"\1", hode, count=1)
    i = rad.rindex("</CanvasPane>")
    return hode, rad[:i] + inn + rad[i:]


def _spjeldstyring(styr: list[dict], m: str, navn_w: float, felles: float, bredde: float, pir: bool) -> tuple[str, dict[str, str], int]:
    """The dampers of the rooms as a table of their own under the rooms: the switch and the time it waits, whether the
    dampers got there in time, where they stand, and motion. The dampers and the motion stand in the columns they have
    in the table above (felles is where the first is), so the page reads as one. A column nobody fills is not there."""
    imp = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n<px version="1.0" media="hx:HxPxMedia">\n<import>\n' + "".join(f'  <module name="{q}"/>\n' for q in ("baja", "bajaui", "converters", "gx", "kitPx", "vykonPro")) + "</import>\n"
    slutt = "</CanvasPane>\n</content>\n</px>\n"
    har = lambda *n: any(g.get(q) for g in styr for q in n)
    sett = lambda x, w, v: (f'  <ImageButton layout="{x:.1f},0.0,{w:.1f},28.0" styleClasses="toolbar" font="12.0pt Tahoma" foreground="darkOrange" halign="left" textToIconAlign="center" buttonStyle="toolBar"><ActionBinding ord="$({v})/set" degradeBehavior="hide" widgetEvent="actionPerformed"/>'
                            f'<ValueBinding ord="$({v})" degradeBehavior="hide" popupEnabled="false"><ObjectToString name="text" format="%out.value%"/></ValueBinding><ToolTipBinding ord="$({v})" degradeBehavior="hide" toolTip="%nmDescription%"/></ImageButton>\n')
    boks = lambda x, w, v, *f: _firkant(x + 8, w - 8, v, "%nmDescription%: %out.value%", *f)
    hode, rad, vari, x = "", "", [], navn_w
    for tit, kol in (("Styring", (("Vender", 95.0, "V", sett), ("Ettergang", 95.0, "T", sett))), ("Nådde ikke fram", (("Åpning", 95.0, "OA", lambda *q: boks(*q, "red", "white")), ("Lukking", 95.0, "LA", lambda *q: boks(*q, "red", "white"))))):
        l = [k for k in kol if har(k[2])]
        w = max(sum(k[1] for k in l), 130.0 if len(l) == 1 and tit[0] == "N" else 0.0)
        if not l:
            continue
        hode += _gruppehode(x, w, tit)
        for t, b, v, tegn in l:
            hode += _kolonnehode(x, b, t)
            rad += tegn(x, b, v)
            vari.append(v)
            x += b
        x += 10 + w - sum(k[1] for k in l)
    x = max(x, felles)
    l = [k for k in (("Tilluft", "DT"), ("Avtrekk", "DA")) if har(k[1])]
    hode += _gruppehode(x, 95.0 * len(l), "Spjeldstilling")
    for t, v in l:
        hode += _kolonnehode(x, 95, t)
        rad += boks(x, 95, v)
        vari.append(v)
        x += 95
    if pir and har("PIR"):
        x += 10
        hode += _gruppehode(x, 110, "Tilstedeværelse") + _kolonnehode(x, 110, "Bevegelse")
        rad += boks(x, 110, "PIR")
        vari.append("PIR")
        x += 110
    x = max(x, bredde)
    hode = (imp + f'<content>\n<CanvasPane viewSize="{x:.1f},46.0" scale="fitRatio">\n  <BoundLabel layout="0.0,22.0,{navn_w - 5:.1f},22.0" text="Rom" font="bold 12.0pt Tahoma" foreground="#404040" halign="left" padding="0.0 0.0 0.0 4.0"/>\n'
            + hode + f'  <Line stroke="grey" pen="1.5" geom="0.0,45.0 {x:.1f},45.0"/>\n' + slutt)
    rad = (imp + '<properties>\n  <property name="Rom" type="baja:String" value="Rom">\n    <target ord="slot:RomNavn/text"/>\n  </property>\n</properties>\n<content>\n' + f'<CanvasPane viewSize="{x:.1f},29.0" scale="fitRatio">\n  <Line stroke="#dcdcdc" geom="0.0,28.0 {x:.1f},28.0"/>\n'
           f'  <BoundLabel name="RomNavn" layout="0.0,0.0,{navn_w - 5:.1f},28.0" text="Rom" font="bold 12.0pt Tahoma" foreground="#404040" halign="left" mouseOver="highlight" padding="0.0 0.0 0.0 4.0"><PopupBinding ord="$(slotPath)"/><ToolTipBinding ord="$(slotPath)" toolTip="%displayName%"/></BoundLabel>\n'
           + rad + slutt)
    ut = ['      <ResponsivePane minWidth="pref" forceNewRow="true">', '        <BorderPane name="content" margin="8.0 5.0 12.0 5.0" padding="8.0 12.0 10.0 12.0" border="1.0 solid #dcdcdc" fill="white">',
          '          <GridPane name="content" columnCount="1" halign="left" valign="top" rowGap="0.0">',
          '            <BoundLabel text="Spjeldstyring" font="bold 14.0pt Tahoma" foreground="#404040" halign="left" padding="5.0 5.0 3.0 1.0"/>', f'            <PxInclude ord="file:^{m}/{ROM}/inc_spjeldstyring_overskrift.px"/>']
    n = 0
    for g in styr:
        for navn, v in ((g["navn"], g), *([(f"{g['navn']}, spjeld 2", {"DT": g.get("DT2"), "DA": g.get("DA2")})] if g.get("DT2") or g.get("DA2") else [])):
            v_ = "|".join([f"slotPath={_var(g['mappe'])}"] + [f"{q}={_var(v.get(q) or None)}" for q in vari])
            ut += [f"            <!-- {navn} -->", f'            <PxInclude ord="file:^{m}/{ROM}/inc_spjeldstyring_rad.px" variables={quoteattr(v_)}><String name="Rom" value={quoteattr(navn)}/></PxInclude>']
            n += 1
    ut += ["          </GridPane>", "        </BorderPane>", "      </ResponsivePane>", ""]
    return "\n".join(ut), {f"{ROM}/inc_spjeldstyring_overskrift.px": hode, f"{ROM}/inc_spjeldstyring_rad.px": rad}, n


def romliste(spec: dict, an: dict):
    """Oversikt romstyring, on the user's template."""
    import nabu_px as nx
    side, hode, rad = nk.mal("Romoversikt.px"), nk.mal("inc_romliste_overskrift_v7.px"), nk.mal("inc_romliste_rad_v7.px")
    liste = [r for r in rom(spec, an) if r.har("RT", "RY", "SB_Gn")]
    if not (side and hode and rad and liste):
        return None
    m, std = nx._mappe_for(spec), _er_standard(liste)
    digi = {x for r in liste for x in ("DT", "DA", "PIR") if x in r.sign}
    std = std and not digi
    hull, bort = _tomme(liste)
    egne = (spec.get("valg") or {}).get("romnavn") or {}
    f1, f2 = side.index("      <!-- ===================== Plan "), side.rindex("    </FlowPane>")
    start = _forklaring(_uten_kommentar(side[:f1]), _bruk_av(liste))
    d = 0.0
    if not std:
        rad = _med_variabler(rad)
        if digi:
            hode, rad = _med_digitale(hode, rad, digi)
        trenger = max(nm.tekst_px(r.kode, 12, True) for r in liste)
        if trenger > 40:
            d = float(min(90, round(trenger - 30)))
            hode, rad = _utvid(hode, 99, d), _utvid(rad, 44, d)
    # a column nobody in the plant fills is taken out, not left standing empty
    flytt = lambda x: x + (d if x >= 44 else 0)
    hull = [(flytt(a), flytt(b)) for a, b in hull]
    if hull:
        gr = dict(GRUPPER)
        try:
            GRUPPER.update({k: (flytt(a), flytt(b)) for k, (a, b) in gr.items()})
            hode, rad = _uten_kolonner(hode, hull, bort), _uten_kolonner(rad, hull)
        finally:
            GRUPPER.update(gr)
    kol = tuple(sorted(set(re.findall(r"\$\((\w+)\)", rad)) - {"Rommappe", "VAV", "CAV", "SB_Soyle"}))
    seksjoner: list[tuple[str, int, str]] = []
    for tit, l in _grupper(liste):
        rader = ['      <ResponsivePane minWidth="pref" forceNewRow="true">',
                  '        <BorderPane name="content" margin="8.0 5.0 12.0 5.0" padding="8.0 12.0 10.0 12.0" border="1.0 solid #dcdcdc" fill="white">',
                  '          <GridPane name="content" columnCount="1" halign="left" valign="top" rowGap="0.0">',
                  f'            <BoundLabel text={quoteattr(tit)} font="bold 14.0pt Tahoma" foreground="#404040" halign="left" padding="5.0 5.0 3.0 1.0"/>',
                  f'            <PxInclude ord="file:^{m}/{ROM}/inc_romliste_overskrift_v7.px"/>']
        for r in l:
            rader += [f"            <!-- {r.kode} -->", f'            <PxInclude ord="file:^{m}/{ROM}/inc_romliste_rad_v7.px" variables={_rad(r, std, kol)}/>']
        rader += ["          </GridPane>", "        </BorderPane>", "      </ResponsivePane>", ""]
        seksjoner.append((tit, len(l), "\n".join(rader)))
    filer = {f"{ROM}/inc_romliste_overskrift_v7.px": hode, f"{ROM}/inc_romliste_rad_v7.px": rad}
    styr = spjeldstyringer(spec, an)
    if styr:
        ny = lambda x: flytt(x) - sum(max(0.0, min(flytt(x), b) - a) for a, b in hull)
        trenger = max(nm.tekst_px(g["navn"] + (", spjeld 2" if g.get("DT2") or g.get("DA2") else ""), 12, True) for g in styr) + 16
        x, filer_, n_ = _spjeldstyring(styr, m, max(trenger, ny(265)), ny(925), float(re.search(r'viewSize="([\d.]+)', rad).group(1)), "PIR" in digi)
        seksjoner.append(("Spjeldstyring", n_, x))
        filer |= filer_
    an["_romvist"] = {o for r in liste for o in r.sign.values()} | {o for g in styr for o in g["alle"]}
    t = _side("Oversikt romstyring", "", filer, None, [o for r in liste for o in r.sign.values()], "Romoversikt", 160 + sum(110 + 28 * len(l) for _, l in _grupper(liste)))
    t.styring = {"type": "rom", "rom": [{"id": f"{r.bygg}|{r.kode}", "kode": r.kode, "gruppe": tit, "navn": egne.get(f"{r.bygg}|{r.kode}") or "", "auto": r.auto} for tit, l in _grupper(liste) for r in l]}
    return _med_seksjoner(t, start, seksjoner, side[f2:].lstrip("\n"))


def spjeldliste(spec: dict, an: dict):
    """Spjeldoversikt, on the user's template: a row per room with dampers, then the dampers that belong to no room."""
    import nabu_px as nx
    side, hode, rad = nk.mal("Spjeldoversikt.px"), nk.mal("Spjeld_Oversikt_Overskrift.px"), nk.mal("Spjeld_Oversikt_spjeldType1.px")
    if not (side and hode and rad):
        return None
    kjent = [r for r in rom(spec, an) if any(n[0:2] in ("SQ", "SK") for n in r.sign)]
    brukt = {o.rsplit("/", 1)[0] for r in kjent for n, o in r.sign.items() if n[:2] in ("SQ", "SK")} | {o.rsplit("/", 1)[0] for r in kjent for sg in r.spjeld.values() for o, _ in sg.values()}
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
            t = " ".join(str(p.get("beskr") or "") for p in k["punkter"]).lower()
            r.hoved = bool(re.search(r"inntak|avkast|spjeldmotor|sjalusi", t)) and not re.search(r"\bcav\b|\bvav\b|konstant", t)          # the damper to the outside of a unit is open or shut, and no constant air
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
    start = _forklaring(start, _bruk_av([*kjent, *(r for _, r in andre)]) | {"ADJ"})
    seksjoner: list[tuple[str, int, str]] = []

    # the same title as on the other pages, and a heading that says damper over the rows that are no rooms
    start = re.sub(r'(<BoundLabel [^>]*text="Spjeldoversikt" )font="[^"]*"( [^>]*?)padding="[^"]*"', r'\1font="bold 30.0pt Tahoma"\2halign="left" padding="0.0 0.0 0.0 5.0"', start, count=1)

    def gruppe(tit: str, l: list[Rom], fil: str = "Spjeld_Oversikt_Overskrift") -> None:
        rader: list[str] = []
        rader.extend(['        <ResponsivePane minWidth="pref" forceNewRow="true">',
                      '          <BorderPane name="content" margin="5.0" border="1.0 solid #949494" fill="#f9f9f9">',
                      '            <GridPane name="content" columnCount="1" valign="top" rowGap="0.0">',
                      f'              <BoundLabel text={quoteattr(tit)} font="bold 14.0pt Tahoma" foreground="#404040" halign="left" padding="5.0 5.0 1.0 1.0"/>',
                      f'              <PxInclude ord="file:^{m}/{SPJELD}/{fil}.px"/>'])
        for r in l:
            rader.extend([f"              <!-- {r.kode} -->", f'              <PxInclude ord="file:^{m}/{SPJELD}/Spjeld_Oversikt_spjeldType1.px" variables={_rad(r, std, kol)}/>'])
        rader.extend(["            </GridPane>", "          </BorderPane>", "        </ResponsivePane>", ""])
        seksjoner.append((tit, len(l), "\n".join(rader)))
    def utvidet(l: list[Rom]) -> list[Rom]:
        """A row per damper pair for the rooms that have several: SQ401 and SQ501 are one, SQ402 the next."""
        ut_ = []
        for r in l:
            if len(r.spjeld) < 2:
                ut_.append(r)
                continue
            for (_, nr_), sg in sorted(r.spjeld.items(), key=lambda x: (x[0][1], x[0][0])):
                q = Rom(r.kode, r.bygg)
                q.sign, q.art = {n: o for n, (o, _) in sg.items()}, {n: a for n, (_, a) in sg.items()}
                q.spjeldmappe = min(sg.values())[0].rsplit("/", 1)[0]
                q.mappe = r.mappe
                ut_.append(q)
        return ut_
    flere = False
    for tit, l in _grupper(kjent, rom(spec, an)):
        l = utvidet(l)
        flere = flere or any(getattr(r, "spjeldmappe", "") for r in l)
        gruppe(tit, l)
    per: dict[str, list[Rom]] = {}
    for s, r in andre:
        per.setdefault(_systittel(s, r.mappe), []).append(r)
    for tit, l in sorted(per.items()):
        gruppe(strek(tit), sorted(l, key=lambda r: r.kode), "Spjeld_Oversikt_Overskrift_aggregat")
    std = std and not flere
    r2 = rad if std else _med_variabler(re.sub(r'\s*<property name="(RTnr|SBnr)".*?</property>', "", rad, flags=re.S))
    d = 0.0
    lengst = max(len(r.kode) for r in [*kjent, *(r for _, r in andre)])
    if not std and lengst > 4:
        navn_ = lambda r: nm._dec(r.mappe.rsplit("/", 1)[-1]) + (" SQ401" if len(r.spjeld) > 1 else "")
        d = float(max(14, min(120, round(max(nm.tekst_px(navn_(r), 12, True) for r in [*kjent, *(r for _, r in andre)]) - 30))))
        hode, r2 = _utvid(hode, 40, d), _utvid(r2, 40, d)
    if flere:
        # the row of one damper in a room with several says both: 05_30 SQ402
        lab = re.search(r'<BoundLabel name="BoundLabel1".*?</BoundLabel>', r2, re.S).group(0)
        skjul = lab.replace('ord="$(Rommappe)"', 'ord="$(Rommappe)" degradeBehavior="hide"')
        r2 = r2.replace(lab, skjul + "\n\n  " + skjul.replace("$(Rommappe)", "$(Spjeldmappe)").replace("BoundLabel1", "BoundLabel1b").replace("%displayName%", "%parent.displayName% %displayName%"))
    alle = [*kjent, *(r for _, r in andre)]
    bruk = {n for r in alle for n in r.sign}
    flytt = lambda x: x + (d if x >= 40 else 0)
    hull = [(flytt(a), flytt(b)) for a, b, s_ in ((100, 190, ("SQ4_FLOW", "SK4_FLOW")), (190, 280, ("SQ4_POS", "SK4_POS", "SQ_Gn")), (280, 370, ("SQ5_FLOW", "SK5_FLOW")), (370, 460, ("SQ5_POS", "SK5_POS", "SQ_Gn")), (460, 550, ("SQ_Gn",)))
            if not bruk & set(s_)]
    if hull and not std:
        hode, r2 = _uten_kolonner(hode, hull), _uten_kolonner(r2, hull)
    aggr = {f"{SPJELD}/Spjeld_Oversikt_Overskrift_aggregat.px": hode.replace('text="Rom"', 'text="Spjeld"')} if per else {}
    t = _side("Spjeldoversikt", "", {**({f"{SPJELD}/Spjeld_Oversikt_Overskrift.px": hode} if kjent else {}), **aggr, f"{SPJELD}/Spjeld_Oversikt_spjeldType1.px": r2}, None, [o for r in alle for o in r.sign.values()], "Spjeldoversikt",
                 140 + sum(90 + 21 * n for _, n, _ in seksjoner), 760)
    return _med_seksjoner(t, _uten_kommentar(start), seksjoner, slutt)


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
        gaar = re.search(r"\bdrift\b|driftsignal|\bstart\b|utelys|varmekabel", t.replace("_", " "), re.I)            # it runs or it does not, whatever class the point has
        return "Al" if _ALARM.search(t) or (p.get("alarm") and not gaar) else "On" if _STATUS.search(t) else None
    if p["art"] == "enum":
        return "En" if _ALARM.search(b) else None
    return "Num" if re.search(r"driftstid|timeteller|driftstimer|feilkode|error code", b, re.I) or (nr.kjenn(k["navn"] or "", b.lower()) or nr.regel("trykk")).sted == "eget" else None


def _maalere(spec: dict, an: dict) -> dict[str, list[tuple[str, str, str]]]:
    """{thermal|electric|water: [(name, folder, description)]}: the meters of the plant by what they measure."""
    if "_maalere" in an:
        return an["_maalere"]
    import nabu_px as nx
    ut: dict[str, list] = {"thermal": [], "electric": [], "water": []}
    for s in an["systemer"]:
        for k in s["komp"].values():
            kode = k["navn"] or ""
            if not re.match(r"(OE|EM|OF|QM|RE|XQ|EL|VM|ML|RF)\d", kode) or len(k["punkter"]) < (4 if k["ledd"][:1] == ["Diverse"] else 2):
                continue
            p = k["punkter"][0]
            o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])[5:]
            i = o.rfind("/" + nm.nb_slot(kode) + "/")
            if i < 0:
                continue
            t = " ".join(f"{q['beskr']} {q['slot']}" for q in k["punkter"]).lower()
            r = nr.kjenn(kode, t)
            slag = "water" if re.search(r"vannm[åa]ler|water meter|forbruksvann|spedevann|vannforbruk", t) or kode.startswith("OF") else "electric" if re.search(r"spenning|str[øo]m l|ampl|voltl|kwhtot|elm[åa]ler|el-m[åa]ler|cosphi", t) \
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


def _samme_kant(hode: str, rad: str) -> str:
    """The heading of a table with the same space inside its cells as the rows have under it."""
    luft = {m.group(1): p.group(1) for m in re.finditer(r'<BoundLabel\b[^>]*?layout="([^"]+)"[^>]*>', rad) if (p := re.search(r'padding="([^"]+)"', m.group(0)))}

    def en(m: re.Match) -> str:
        l = re.search(r'layout="([^"]+)"', m.group(0))
        return re.sub(r'padding="[^"]*"', f'padding="{luft[l.group(1)]}"', m.group(0)) if l and l.group(1) in luft else m.group(0)
    return re.sub(r"<BoundLabel\b[^>]*>", en, hode)


def energimaalere(spec: dict, an: dict):
    """One page of all the meters, on the module's own meter tables."""
    import nabu_px as nx
    m = _maalere(spec, an)
    if not any(m.values()) or not nk.har_modul():
        return None
    ut, ords, h, filer = [], [], 110, {}
    for slag, w in (("thermal", 830), ("electric", 500), ("water", 500)):
        l = m[slag]
        rot = f"px/beckhoff/TC2/include/tables/meters/{slag}_"
        if not l or not nk.modul_fil(rot + "header.px"):
            continue
        inc = f"module://{nk.modulnavn()}/{rot}"
        # with longer descriptions than the module's column holds, a wider copy of its two rows goes along
        xs = sorted({float(g) for g in re.findall(r'layout="([\d.]+),', nk.modul_fil(rot + "content_freeDesc.px"))})
        plass = xs[2] - xs[1] if len(xs) > 3 else 120.0
        d = _ti(max(nm.tekst_px(b) for _, _, b in l) + 14 - plass, 180) if len(xs) > 3 else 0.0
        innh = nk.modul_fil(rot + "content_freeDesc.px")
        rett = _samme_kant(nk.modul_fil(rot + "header.px"), innh)
        if slag == "thermal":                                    # the box for a fault stood against the last number
            rett, innh = _utvid(rett, 805, 8), _utvid(innh, 805, 8)
        if d or rett != nk.modul_fil(rot + "header.px"):
            for q, x_ in (("header.px", rett), ("content_freeDesc.px", innh)):
                filer[f"Include/maaler_{slag}_{q}"] = _utvid(x_, xs[2], d) if d else x_
            inc = f"file:^{nx._mappe_for(spec)}/Include/maaler_{slag}_"
        ut += ['      <ResponsivePane minWidth="pref" forceNewRow="true">', '        <BorderPane name="content" margin="5.0" padding="8.0 12.0" border="1.0 solid #949494" fill="#f9f9f9">',
               '          <GridPane name="content" columnCount="1" halign="left" rowGap="0.0">', f'            <PxInclude ord="{inc}header.px"/>']
        for navn, o, b in l:
            ut.append(f'            <PxInclude ord="{inc}content_freeDesc.px" variables="slotPath={_var(o)}"><String name="description" value={quoteattr(nm.kort_tekst(b, plass + d - 8))}/></PxInclude>')
            ords.append(o)
        ut += ["          </GridPane>", "        </BorderPane>", "      </ResponsivePane>"]
        h += 60 + 21 * len(l)
    if not ut:
        return None
    t = _side("Energimålere", _enkel_side("Energimålere", ut), filer, None, ords, "Energimaalere", h, 900)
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
    hode, rad = _tekn_rader(spec, an)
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
    if len(grupper) > 3 and sum(map(len, grupper.values())) < 4 * len(grupper):
        # many components with a signal or two each: one list, for the row names its component itself
        grupper = {"Diverse": [r for _, l in sorted(grupper.items(), key=lambda x: (x[0] == "Diverse", x[0])) for r in l]}
    n = 0
    for navn, l in sorted(grupper.items(), key=lambda x: (x[0] != "Diverse", x[0])):
        ut += ['      <ResponsivePane minWidth="pref">', '        <BorderPane name="content" margin="5.0" border="1.0 solid #949494" fill="#f9f9f9">', '          <GridPane name="content" columnCount="1" rowGap="0.0">',
               f'            <BoundLabel text={quoteattr("Målinger og signaler" if navn == "Diverse" else navn or "Signaler")} font="bold 14.0pt Tahoma" foreground="#404040" halign="left" padding="10.0 10.0 5.0 5.0"/>',
               f'            <PxInclude ord="file:^{m}/{TEKN}/systemSignalHode.px"/>']
        for d, o, a in l[:120]:
            ut.append(f'            <PxInclude ord="file:^{m}/{TEKN}/systemSignalRad.px" variables={quoteattr(_tekn_var(d, o, a))}/>')
            ords.append(o)
            n += 1
        ut += ["          </GridPane>", "        </BorderPane>", "      </ResponsivePane>"]
    tittel = s.get("tittel") or _systittel(s, ords[0])
    if len(grupper) == 1 and "Diverse" not in grupper:                  # a heat pump with its own controller
        kode = next(iter(grupper))
        r = nr.kjenn(kode, " ".join(str(p.get("beskr") or "") for k in s["komp"].values() for p in k["punkter"])[:4000].lower()) if re.match(r"(?:IK|VP|KM)\d", kode) else None
        tittel = f"{tittel.split(' ')[0]} {r.navn if r and r.id in ('varmepumpe', 'kjolemaskin') else tittel.partition(' ')[2] + ','} {kode}".replace(" ,", ",")
    t = _side(tittel, _enkel_side(tittel.replace(" ", " | ", 1), ut), {f"{TEKN}/systemSignalHode.px": hode, f"{TEKN}/systemSignalRad.px": rad}, None, ords, "systemtabell", 140 + 24 * n // 2 + 40 * len(grupper), 1480)
    return t


def grenspjeld(spec: dict, an: dict) -> dict:
    """The dampers of the branches of a floor on one page, the view of the folder they stand in: {file: page}."""
    import nabu_px as nx
    per: dict[tuple[str, str], dict] = {}
    for s in an["systemer"]:
        for kn, k in s["komp"].items():
            for p in k["punkter"]:
                o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])[5:]
                m = re.match(r"(.*/\$356[34]/(Plan_\w+)/Grenspjeld)/", o)
                if m:
                    q = per.setdefault((m.group(1), m.group(2)), {"id": m.group(2), "system": s["system"], "nummer": s["nummer"], "nr": "", "navn": "Grenspjeld", "enheter": s["enheter"], "komp": {}})
                    q["komp"].setdefault(kn, dict(k, punkter=[]))["punkter"].append(p)
    ut = {}
    for (base, plan), q in sorted(per.items()):
        q["tittel"] = f"{q['nummer']} Grenspjeld {plan.replace('_', ' ').lower()}"
        if (t := systemtabell(spec, an, q)) is not None:
            t.base = base
            n = f"{q['nummer']}/{plan}_Grenspjeld.px"
            ut[n if n not in ut else n[:-3] + "_2.px"] = t
    return ut


def _tekn_var(d: list[str], o: str, a: str, sted: str = "", steder: tuple[str, ...] = ()) -> str:
    """The row picks one way to build the name from the folders around the point, and one box for its value."""
    import nabu_px as nx
    diverse = len(d) > 1 and d[-2] == "Diverse"
    if diverse:
        modus = "slotPathLD3" if len(d) >= 4 else "slotPathLD2"
        if modus == "slotPathLD3" and "$" in o.rsplit("/", 1)[-1]:
            modus = "slotPathLD3N"
    else:
        modus = "slotPathLC3" if len(d) >= 4 else "slotPathLF1"
    modus = sted or modus
    verdi = {"Al": "slotPathAl", "On": "slotPathOn", "En": "slotPathEn", "Num": "slotPathNum"}.get(a, "")
    fullt = "station:|slot:" + o
    return "|".join(f"{n}=s:{nx._esc_var(fullt if n in ('slotPath', modus, verdi) else fullt + '/NA')}" for n in (*nx._TEKN_VAR, *steder))


# --------------------------------------------------------------------------- the floor plans
def _lerret(p: list[tuple[float, float]], merke: float) -> float:
    """How wide a floor plan has to be for the marks to stand clear of each other: from 1600 on a small floor to 2900 on a dense one. One in ten
    may stand closer, for two rooms on one number do."""
    naer = sorted(min(max(abs(a[0] - b[0]), abs(a[1] - b[1])) for j, b in enumerate(p) if j != i) for i, a in enumerate(p)) if len(p) > 1 else [1.0]
    d = max(naer[len(naer) // 10], 1e-4)
    return float(min(2900, max(1600, -(-(merke + 6) / d // 100) * 100)))


def _gi_plass(p: list[list], bw: float, bh: float, w: float, h: float) -> None:
    """Marks that lie on each other are moved apart, the shortest way and never more than half a mark: each is still in its room."""
    fra = [(q[0], q[1]) for q in p]
    for _ in range(40):
        rort = False
        for i, a in enumerate(p):
            for b in p[i + 1:]:
                ox, oy = bw + 2 - abs(b[0] - a[0]), bh + 2 - abs(b[1] - a[1])
                if ox <= 0.5 or oy <= 0.5:
                    continue
                n = 0 if ox <= oy else 1
                s = (ox, oy)[n] / 2 * (1 if b[n] >= a[n] else -1)
                a[n] -= s
                b[n] += s
                rort = True
        for q, (x, y) in zip(p, fra):
            q[0], q[1] = min(max(q[0], x - bw / 2, bw / 2), x + bw / 2, w - bw / 2), min(max(q[1], y - bh / 2, bh / 2), y + bh / 2, h - bh / 2)
        if not rort:
            break


def _navnebredde(s: str) -> float:
    """Roughly how wide a room's name is in the mark: bold Tahoma, 14 points."""
    return sum(0.64 if c.isdigit() or c.isupper() or c == "_" else 0.35 if c in "ijlt.,-' " else 0.57 for c in s) * 14 * 4 / 3


def _planmerke(rad: str, bw: float, slag: str) -> str:
    """The user's room mark, wider where the rooms have long names. The colour behind the temperature says how far it is from the setpoint, and
    is not there for a room without one, nor where it is the air that stands in the mark. The bar for the radiator hides where there is none, and
    the one for CO2 gets the scale it has in the user's room table: on 0 to 100 it is full in every room, always."""
    if slag != "luft":
        rad = re.sub(r'(<Bargraph\b(?![^>]*\bmin=)[^>]*)(>\s*<ValueBinding ord="\$\((?:slotPath\)/RY|RY\))")', r'\1 min="400.0" max="700.0"\2', rad)
    if slag:
        rad = re.sub(r"[ \t]*<SpectrumBinding\b[^>]*/>\r?\n?", "", rad)
    rad = re.sub(r'(<ValueBinding ord="\$\((?:slotPath\)/SB_Gn|SB_Gn\))")(?! degrade)', r'\1 degradeBehavior="hide"', rad)
    vs = re.search(r'viewSize="([\d.]+),([\d.]+)"', rad)
    if not vs or bw <= float(vs[1]):
        return rad
    gml = float(vs[1])

    def plass(m: re.Match) -> str:
        x, y, w, h = (float(q) for q in m[1].split(","))
        return f'layout="0.0,{y:.1f},{bw:.1f},{h:.1f}"' if w == gml else f'layout="{x + (bw - gml) / 2:.1f},{y:.1f},{w:.1f},{h:.1f}"'
    return re.sub(r'layout="([\d.]+,[\d.]+,[\d.]+,[\d.]+)"', plass, rad).replace(vs[0], f'viewSize="{bw:.1f},{float(vs[2]):.1f}"', 1)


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
    alle = rom(spec, an)
    liste = {r.kode: r for r in reversed(alle)} | {f"{r.bygg}|{r.kode}": r for r in alle}          # two buildings can have a room 101 each
    satt = [(r, float(mk["x"]), float(mk["y"])) for mk in pl.get("markorer") or [] if (r := liste.get(str(mk.get("rom"))))]
    if not satt:
        return None
    vs = re.search(r'viewSize="([\d.]+),([\d.]+)"', rad)
    bw, bh = (float(vs.group(1)), float(vs.group(2))) if vs else (60.0, 60.0)
    forhold = max(float(pl.get("h") or 700), 1) / max(float(pl.get("w") or 1000), 1)
    skrevet = {r.mappe: nm._dec(r.mappe.rsplit("/", 1)[-1]) for r in alle}                         # what the mark says: the name of the room's folder
    bred = float(min(120, max([-(-_navnebredde(t) // 10) * 10 for t in skrevet.values()] + [bw])))
    lang = {o for o, t in skrevet.items() if _navnebredde(t) > bw}
    B = _lerret([(x, y * forhold) for _, x, y in satt], bred if any(r.mappe in lang for r, *_ in satt) else bw)
    H = float(round(B * forhold))
    punkt = [[x * B, y * H] for _, x, y in satt]
    _gi_plass(punkt, bw, bh, B, H)
    fil = re.sub(r"[^\w\-]", "_", str(pl.get("navn") or f"Plan_{nr_}")) or f"Plan_{nr_}"
    mappe, std = nx._mappe_for(spec), _er_standard(alle) and all(r.har("RT_WSP") for r in alle if r.har("RT"))
    kol = tuple(sorted(set(re.findall(r"\$\(slotPath\)/(\w+)", rad))))
    merker, ords, slag = [], [], {}
    for (r, *_), (x, y) in zip(satt, punkt):
        b = bred if r.mappe in lang else bw
        x, y = x - b / 2, y - bh / 2
        luft = [] if r.har("RT", "RY") else [r.sign[n] for l in (("SQ4_FLOW", "SK4_FLOW", "SQ5_FLOW", "SK5_FLOW"), ("SQ4_POS", "SK4_POS", "SQ5_POS", "SK5_POS", "SQ_Gn")) for n in [next((q for q in l if q in r.sign), None)] if n]
        har = dict(zip(("RT", "RY"), luft)) if luft else dict(r.sign, RT_WSP=next((r.sign[n] for n in ("RT_WSP", "RT_SP", "RT_SP_ADJ") if n in r.sign), None))
        form = "luft" if luft else "" if har.get("RT_WSP") else "enkel"
        v = [("slotPath", _var(r.mappe))] + ([] if std and not form else [(n, _var(har.get(n))) for n in kol])
        navn_ = "plan_rom" + (f"_{form}" if form else "") + ("_bred" if b > bw else "") + ".px"
        slag[f"Planbilder/{navn_}"] = (b, form)
        merker += [f"    <!-- {r.kode} -->", f'    <PxInclude layout="{x:.1f},{y:.1f},{b:.1f},{bh:.1f}" ord="file:^{mappe}/Planbilder/{navn_}" variables={quoteattr("|".join(f"{a}={b}" for a, b in v))}/>']
        ords += list(r.sign.values())
    tittel = str(pl.get("navn") or f"Plan {nr_}").replace("_", " ")
    xml = "\n".join(['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML -->", '<px version="1.0" media="hx:HxPxMedia">', "<import>",
                     *(f'  <module name="{q}"/>' for q in ("baja", "bajaui", "converters", "gx", "jxBrowser", "kitPx", "vykonPro", "workbench")), "</import>", "<content>", "<EdgePane>",
                     '  <FlowPane name="top" align="fill">', '    <ResponsivePane maxWidth="100.0%" forceNewRow="true">', '      <CanvasPane name="content" viewSize="1300.0,80.0" halign="left" background="#f9f9f9">',
                     f'        <BoundLabel layout="0.0,0.0,1300.0,50.0" text={quoteattr(tittel + " | Romregulering")} font="bold 30.0pt Tahoma" foreground="#404040" halign="left" valign="bottom" wordWrapEnabled="true" padding="0.0 0.0 0.0 10.0"/>',
                     "      </CanvasPane>", "    </ResponsivePane>", "  </FlowPane>", f'  <CanvasPane name="center" viewSize="{B:.1f},{H:.1f}" scale="fit" minScaleFactor="0.5" maxScaleFactor="2.5">',
                     f'    <Picture layout="0.0,0.0,{B:.1f},{H:.1f}" image="file:^{mappe}/Planbilder/{fil}.{ext}" scale="fitRatio"/>', *merker, "  </CanvasPane>", "</EdgePane>", "</content>", "</px>", ""])
    egne = re.sub(r"\$\(slotPath\)/(\w+)", r"$(\1)", rad)
    t = _side(tittel, xml, {n: _planmerke(rad if std and not form else egne, b, form) for n, (b, form) in slag.items()}, None, ords, fil, int(H + 100), int(B))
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
              "tekniskSignalHode.px", "tekniskSignalRad.px", "inc_astrour_kort.px", "maaler_hode.px", "maaler_rad.px", "maaler_rad_tall.px", "maaler_el_hode.px", "maaler_el_rad.px", "maaler_vann_hode.px", "maaler_vann_rad.px", "view_room_overview_radiator.px"):
        x = _uten_kommentar(nk.mal(f) or "")
        if x and not re.search(r'"station:\|slot:/\w', x):           # a page with the path of the plant it was made for would work on that plant
            ut[f"{MAL}/{f}"] = x
    if ut:
        ut[f"{MAL}/LESMEG.txt"] = ("Malene sidene er laget fra, slik de var før NABU tilpasset dem. De brukes ikke av noe annet bilde.\r\n"
                                   "Romliste, Spjeldliste og Tekniske_Signaler har de tilpassede utgavene. Skal du lage noe eget, ta en kopi herfra til Custom.\r\n")
    return ut
