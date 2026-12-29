"""NABU: Tekniske signaler, the page for what no picture draws.

Snow melting and ground sensors, outdoor light, the fire panel, leaks, insulation monitoring, lifts, UPS: a building is full
of signals with no drawing to stand in. The plants gather them on one page, a section per system with its number and name
(542.001 Brannsentral), and a section with a name alone for what is spread over the heating and ventilation (heating cables,
faults on meters). What can be set does not stand among the readings: it opens from the gear beside the title."""
from __future__ import annotations

import re
from collections import Counter
from xml.sax.saxutils import quoteattr

import nabu_kilder as nk
import nabu_modul as nm


class Tema:
    def __init__(self, navn: str, r: str, fil: str = "", alt: bool = False, overalt: bool = False, bare: str = ""):
        self.navn, self.r = navn, re.compile(r, re.I)
        self.fil = fil                      # the end of the file name of its settings
        self.alt = alt                      # every signal of it, readings and settings too, not only alarms and states
        self.overalt = overalt              # taken out of a heating or ventilation system as well, drawn there or not
        self.bare = re.compile(bare, re.I) if bare else None      # only for these components


# The first that fits wins, so the narrow ones come first.
TEMA: tuple[Tema, ...] = (
    Tema("Feil på målere og vakuumutskillere", r"feil|alarm|\berr\b|utl[øo]st|lekk|fault|lavt", bare=r"(?:OE|ML)\d{2,4}", overalt=True),
    Tema("Snøsmelt", r"sn[øo]\s?-?smelt|bakkef[øo]ler|bakketemp|bakkevarme|gatevarme|is-?f[øo]ler|sn[øo]-?f[øo]ler|f[øo]ler i (?:bakke|asfalt)|utvendig varme", "Snosmelt", True, True),
    Tema("Varmekabler", r"varmekabel|varmekabler|\bvk\b.{0,20}(?:rist|renne|nedl[øo]p)|inntaksrist|takrenne", "Varmekabler", True, True),
    Tema("Utelys", r"utelys|utebelysning|utvendig (?:lys|belysning)|fasadelys|parkeringslys|skiltlys|solf[øo]ler|skumring|astro", "Utelys", True, True),
    Tema("Overspenningsvern", r"overspenning", overalt=True),
    Tema("Isolasjonsovervåkning", r"isolasjons?.?(?:overv|vakt|feil|m[åa]l)|jordfeil", overalt=True),
    Tema("Sprinkler", r"sprinkler|\bsm\d+\b.{0,30}stengt", overalt=True),
    Tema("Røykluker", r"r[øo]yk ?luke"),
    Tema("Slokkeanlegg", r"aerosol|inergen|slokke|slukkeanl|slukkesentral"),
    Tema("Brannsentral", r"brann ?sentr|brann ?alarm|brann ?melde|brann ?feil|utl[øo]st brann|fire (?:alarm|panel)", overalt=True),
    Tema("Nødlys", r"n[øo]dlys|ledelys|ledesystem"),
    Tema("Lekkasje", r"lekkasje|vannvakt|vannstopp", overalt=True),
    Tema("UPS", r"\bups\b|avbruddsfri"),
    Tema("Nødstrøm", r"n[øo]dstr[øo]m|reservekraft|diesel|n[øo]daggregat"),
    Tema("Heis", r"heis"),
    Tema("Solcelleanlegg", r"solcelle|inverter"),
    Tema("Solavskjerming", r"solavskj|persienne|markise"),
    Tema("Porter og dører", r"\bport(?:er|en)?\b|skyved[øo]r|karuselld[øo]r|\bd[øo]r(?:er)?\b"),
    Tema("Kloakkpumpe", r"kloakk|pumpekum", overalt=True),
    Tema("Utskillere", r"fettutskiller|oljeutskiller|spillvann", overalt=True),
    Tema("Drenering", r"drenering|drenskum|drenspumpe", overalt=True),
    Tema("Adgang og innbrudd", r"innbrudd|overfall|adgangskontroll"),
    Tema("Trykkluft", r"trykkluft"),
    Tema("Gassalarm", r"gass ?(?:alarm|detektor|sentral|varsl)"),
    Tema("Lys", r"\blys\b|\blys_|_lys\b|belysning|lysstyring", "Lys", True),
)
VVS = {"310", "320", "330", "350", "360", "370"}
_AV_SYSTEM = {"331": "Slokkeanlegg", "332": "Sprinkler", "453": "Varmekabler", "461": "Nødstrøm", "462": "UPS", "471": "Solcelleanlegg", "542": "Brannsentral", "621": "Heis", "712": "Drenering",
              "744": "Utelys", "745": "Varmekabler"}             # what a system is by its number, for the signals whose text does not say it
_FORST, _SIST = ("Utelys", "Varmekabler", "Snøsmelt"), "Feil på målere og vakuumutskillere"
_STILLES = re.compile(r"(?:_|^)(?:KMD|AM|SW|MAN|Manuell|SP\w*|\w+_SP|Settpunkt|Ettertid|Offset\w*)$|settpunkt|\bsp\b|vender|offset|ettertid", re.I)


def tema(system: str, komp: str, tekst: str) -> Tema | None:
    for t in TEMA:
        if (system in VVS and not t.overalt) or (t.bare and not t.bare.match(komp or "")):
            continue
        if t.r.search(tekst):
            return t
    return None


_GAAR = {"Utelys", "Varmekabler", "Snøsmelt", "Lys"}            # what is on or off: a stop is no alarm, whatever class the point has


def _art(k: dict, p: dict, o: str, t: Tema | None) -> str | None:
    """Al, On, En, Num as the row has it, Sett for what stands behind the gear, None for what does not belong here."""
    import nabu_tabell as nt
    b, n = str(p.get("beskr") or p.get("navn") or ""), nm._dec(o.rsplit("/", 1)[-1])
    if t is None or not t.alt:
        a = nt._tekn_type(k, p, o)
        if a == "Al" and re.search(r"brann(?:manns?)?(?:bryter|vender|panel)", b, re.I) and not re.search(r"utl[øo]st|alarm|feil", b, re.I):
            return "On"                                                        # the fire brigade's switch is in a position, not in alarm
        if a or t is None:
            return a
        if re.search(r"reset|kvitt|vender|manuell|settpunkt", f"{b} {n}", re.I) or p["art"] != "bool" and not t.bare:
            return None
        return {"bool": "Al", "enum": "En"}.get(p["art"], "Num")                # a stop valve that is shut says neither fault nor alarm, and is one
    if p["art"] != "bool" and (_STILLES.search(n) or _STILLES.search(b)) and not re.search(r"\bstatus\b|aktuelt|kalkulert", b, re.I):
        return "Sett"
    if p["art"] == "bool":
        return "Al" if nt._ALARM.search(f"{b} {n}") or (p.get("alarm") and t.navn not in _GAAR) else "On"
    return "En" if p["art"] == "enum" and nt._ALARM.search(b) else "Num"


# --------------------------------------------------------------------------- the light that follows the sun
_ASTRO = (("OffsetOpp", r"offset.*(?:soloppg|morgen|\bav\b)|(?:soloppg|morgen).*offset"), ("OffsetNed", r"offset.*(?:solnedg|kveld|\bp(?:å|aa)\b)|(?:solnedg|kveld).*offset"),
          ("LysAvKl", r"\b(?:av|slukk\w*)\b.*(?:\bkl\b|tt\.?mm)"), ("LysPaaKl", r"\b(?:p(?:å|aa)|tenn\w*)\b.*(?:\bkl\b|tt\.?mm)"),
          ("Soloppgang", r"soloppgang|sunrise"), ("Solnedgang", r"solnedgang|sunset"))


def _tilstander(p: dict) -> list[tuple[int, str]]:
    import nabo_bog as nb
    return nb._tilstander(str(p.get("tekst") or "")) or [(int(i), t) for i, t in re.findall(r"(\d+)\s*=\s*([^\d=]+?)(?=\s+\d+\s*=|$)", str(p.get("beskr") or ""))]


def astrour(spec: dict, an: dict) -> list[dict]:
    """Outdoor light run by the sun: the component that says when the light goes off and on today, with the sun, the
    offsets, the switch and the output. [{mappe, sys, sign: {name: ord}, foler, auto}]"""
    import nabu_px as nx
    if "_astro" in an:
        return an["_astro"]
    ut, folere = [], []
    ord_ = lambda p: nx._ord(spec, p["enhet"], p["sti"], p["slot"])[5:]
    for s in an["systemer"]:
        for k in s["komp"].values():
            folere += [(p["enhet"], ord_(p)) for p in k["punkter"] if p["art"] == "bool" and re.search(r"solf[øo]ler|skumring", str(p.get("beskr") or ""), re.I)]
    for s in an["systemer"]:
        mapper: dict[str, list] = {}
        for k in s["komp"].values():
            for p in k["punkter"]:
                mapper.setdefault(ord_(p).rsplit("/", 1)[0], []).append(p)
        for mappe, l in mapper.items():
            sign: dict[str, str] = {}
            for p in l:
                b, o = str(p.get("beskr") or ""), ord_(p)
                n = nm._dec(o.rsplit("/", 1)[-1])
                navn = next((q for q, r in _ASTRO if p["art"] == "num" and (n == q or re.search(r, b, re.I))), None)
                if not navn and p["art"] == "enum" and re.fullmatch(r"AM|KMD|SW|MAN", n):
                    navn = "AM"
                elif not navn and p["art"] == "bool" and re.fullmatch(r"BO|DO|S|D|C", n):
                    navn = "BO"
                if navn:
                    sign.setdefault(navn, o)
            if "LysAvKl" in sign and "LysPaaKl" in sign:
                e = l[0]["enhet"]
                ut.append({"mappe": mappe, "sys": s, "sign": sign, "foler": next((o for q, o in folere if q == e), folere[0][1] if folere else None),
                           "auto": next((i for p in l if p["art"] == "enum" for i, t in _tilstander(p) if re.match(r"auto", t, re.I)), 3)})
    an["_astro"] = ut
    return ut


def _astro_kort(har: set[str], bredde: float, auto: int, std: bool) -> str:
    """The user's card for the outdoor light, the bar with the day in it, as wide as the other cards on the page, and
    without the lines for what this plant does not have."""
    import nabu_tabell as nt
    x = nt._uten_kommentar(nk.mal("inc_astrour_kort.px")).replace('media="workbench:WbPxMedia"', 'media="hx:HxPxMedia"')
    d = bredde - 630.0
    lin = lambda v: 5.0 + (v - 5.0) * (bredde - 10.0) / 620.0                      # on the bar, and what stands under it
    foer, deler, etter = nt._topp(x)
    tekst = {"Soloppgang": "Soloppgang", "Solnedgang": "Solnedgang", "OffsetOpp": "Offset morgen", "OffsetNed": "Offset kveld"}
    borte = {n for n in (*tekst, "AM", "BO") if n not in har}
    ut = []
    for e in deler:
        if any(f"$(slotPath)/{n}" in e for n in borte) or any(n in borte and f'text="{t}"' in e for n, t in tekst.items()) or ("$(slotPathFoler)" in e and "foler" not in har):
            continue
        if (m := re.search(r'^\s*<\w+[^>]*?\blayout="([\d.,-]+)"', e)):
            a, y, w, h = (float(v) for v in m.group(1).split(","))
            if y < 36:                                                       # what stands to the right in the title ends where the bar ends
                a, w = (0.0, w + max(0.0, min(d, 160.0))) if a < 1 else (a + d + 30, w)
            elif w > 600:
                w = bredde - 10
            elif y >= 170:
                a = a + d if a > 430 else a
            elif 'text="24"' in e:
                a += d
            elif 'text="00"' not in e:
                a = lin(a + w / 2) - w / 2
            e = e[:m.start(1)] + f"{a:.1f},{y:.1f},{w:.1f},{h:.1f}" + e[m.end(1):]
        elif (m := re.search(r'^\s*<Line\b[^>]*?\bgeom="([^"]+)"', e)):
            n = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", m.group(1))]
            e = e[:m.start(1)] + " ".join(f"{lin(p):.1f},{q:.1f}" for p, q in zip(n[0::2], n[1::2])) + e[m.end(1):]
        ut.append(e)
    x = nt._sett_sammen(foer.replace('viewSize="630.0,196.0"', f'viewSize="{bredde:.1f},196.0"'), ut, etter)
    # the title comes from the page: a folder has no description of its own before somebody writes one
    x = re.sub(r'<BoundLabel (layout="[^"]*"[^>]*?)>\s*<BoundLabelBinding ord="\$\(slotPath\)"[^>]*>\s*<ObjectToString name="text" format="%nmDescription%"/>\s*</BoundLabelBinding>\s*</BoundLabel>',
               r'<BoundLabel name="Tittel" \1 text="Utelys"/>', x, count=1)
    x = x.replace("<content>", '<properties>\n  <property name="Tittel" type="baja:String" value="Utelys">\n    <target ord="slot:Tittel/text"/>\n  </property>\n</properties>\n<content>', 1)
    # nothing to hold on to when a signal is missing: every binding hides then, not only some of them
    x = re.sub(r'(<(?:Value|BoundLabel|ToolTip|Action)Binding ord="[^"]*")(?![^>]*degradeBehavior)', r'\1 degradeBehavior="hide"', x)
    x = x.replace("baja:Boolean 3=false;default=true;", f"baja:Boolean {auto}=false;default=true;")
    x = re.sub(r"module://[\w-]+/", f"module://{nk.modulnavn()}/", x)
    return x if std else re.sub(r"\$\(slotPath\)/(\w+)", r"$(\1)", x)


# --------------------------------------------------------------------------- the page
def side(spec: dict, an: dict, sider: dict) -> dict | None:
    """{path: page}: the page, more of them when it is long, and a page of settings for the sections that have any."""
    import nabo_bog as nb
    import nabu_px as nx
    import nabu_tabell as nt
    if not (nk.mal("tekniskSignalHode.px") and nk.mal("tekniskSignalRad.px")):
        return None
    sett, m, rommene = nt.vist(an, sider), nx._mappe_for(spec), an.get("_romvist") or set()
    navn = {x.s["id"]: x for x in an.get("_alle_sys") or []}
    seksj: dict[str, dict] = {}
    alle: list[str] = []
    astro = astrour(spec, an) if nk.mal("inc_astrour_kort.px") else []
    per_navn = {t.navn: t for t in TEMA}
    i_kortet = {o for q in astro for n, o in q["sign"].items() if n != "BO"}

    def legg(tit: str, rad_: dict, t: Tema | None, eget: str = "") -> None:
        s_ = seksj.setdefault(tit, {"rader": [], "sett": [], "tema": t, "eget": set()})
        s_["eget"].add(eget)
        (s_["sett"] if rad_["a"] == "Sett" else s_["rader"]).append(rad_)
        alle.append(rad_["o"])
    for s in sorted(an["systemer"], key=lambda q: (q["system"] == "-", q["id"])):
        rader = []
        antall = 0
        for k in s["komp"].values():
            # a component is of one kind: when one signal says heating cable, the switch in its panel is the cable's too
            hele = tema(s["system"], k["navn"] or "", " ".join(str(p.get("beskr") or "") for p in k["punkter"])) if re.match(r"[A-ZÆØÅ]{2,3}\d{2,4}", k["navn"] or "") else None
            for p in k["punkter"]:
                o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])
                o = o[5:] if o.startswith("slot:") else o
                d = [nm._dec(x) for x in o.split("/points/", 1)[-1].split("/")]
                antall += 1
                if o in rommene or o in i_kortet:      # motion and end switches stand by their room, the hours of the light in its card
                    continue
                if any(nt._ROMKODE.match(x) for x in d[1:-1]) or "Rom" in d[:-1] or (nx._rom_system(s) and "Diverse" not in d):
                    continue
                komp = k["navn"] or ""
                t = hele if hele and hele.alt else tema(s["system"], komp, f"{p.get('beskr') or ''} {' '.join(d).replace('_', ' ')}") or per_navn.get(_AV_SYSTEM.get(s["system"], ""))
                if o in sett and not (t and t.overalt and (t.alt or t.bare)):
                    continue
                a = _art(k, p, o, t)
                if a == "Num" and o in sett and re.match(r"OE\d", komp):          # the readings of a meter stand on the page for meters
                    continue
                if a == "On" and not t and re.match(r"VGV|L[XR]\d*$|LRA\d", komp) and o.rsplit("/", 1)[0] in sett:          # the recovery runs when its motor is green
                    continue
                if a:
                    rader.append(({"komp": komp, "nr": {"Al": 0, "En": 1, "On": 2, "Num": 3, "Sett": 4}[a], "d": d, "o": o, "a": a, "b": nb.vis_tekst(str(p.get("beskr") or "")), "enhet": p["enhet"], "sys": s}, t))
        serie = lambda r: re.sub(r"\d+", "#", ".".join(r["d"][-2:])) if re.search(r"(?:ekstra|extra|spare|reserve|ledig|exp)\w*?\d", ".".join(r["d"][-2:]), re.I) else ""
        mange = Counter(serie(r) for r, _ in rader)
        rader = [q for q in rader if not (serie(q[0]) and mange[serie(q[0])] >= 4)]
        if not rader:
            continue
        x = navn.get(s["id"])
        eget_nr = bool(re.fullmatch(r"[1-9]\d\d", s["system"])) and s["system"] not in ("563", "564") and int(s["system"]) >= 200
        flest = max({t for _, t in rader if t}, key=lambda q: sum(1 for _, t in rader if t is q), default=None)
        # a whole system of one kind keeps its number: 320.044 Snøsmelt. A ground sensor in the main line does not make it one.
        helt = flest is not None and not flest.bare and sum(1 for _, t in rader if t is flest) * 2 > (antall if s["system"] in VVS else len(rader))
        for r, t in rader:
            egen = eget_nr and helt and (t is flest or t is None)
            if t or egen:                               # one section for all the outdoor light, whichever system and building it is in
                legg("\0" + (flest if egen else t).navn, r, flest if egen else t, nt._systittel(s, r["o"], flest.navn) if egen else "")
            elif eget_nr:
                legg(nt._systittel(s, r["o"], x.navn if x and s["system"] in ("310", "320", "330", "370") else ""), r, None)
            else:
                legg(nt._systittel(s, r["o"]), r, None)
    for q in astro:                                                # a plant with nothing but the clock still has a section for it
        seksj.setdefault("\0Utelys", {"rader": [], "sett": [], "tema": per_navn["Utelys"], "eget": {""}})
        alle += [o for n, o in q["sign"].items() if n != "BO"]

    def tittel(q: str, x: dict) -> str:
        """Felles – Utelys for what is spread over the plant, 744.001 - Utelys when it is one system."""
        if not q.startswith("\0"):
            return nt.strek(q)
        if len(x["eget"]) == 1 and "" not in x["eget"]:
            return nt.strek(next(iter(x["eget"])))
        return f"Felles – {q[1:]}" if not x["tema"].bare and len({(r["sys"]["id"], r["enhet"], r["d"][-5] if len(r["d"]) >= 5 else "") for r in (*x["rader"], *x["sett"])}) > 1 else q[1:]
    orden = {n: i for i, n in enumerate((*_FORST, *(t.navn for t in TEMA if t.navn not in (*_FORST, _SIST)), _SIST))}
    vvs = lambda q: q[:3] in VVS or bool(re.match(r"3[1-7]\.", q))
    rekke = sorted(seksj.items(), key=lambda q: (not q[0].startswith("\0"), orden.get(q[0][1:], 99) if q[0].startswith("\0") else 0, vvs(q[0]), q[0] == "Tavle og undersentral", not re.match(r"\d", q[0]), q[0]))         # what has no picture at all first, then what the pictures left out
    # where a row is, when its section covers more than one place: the building, or the controller where the tag has no building
    for q, x in rekke:
        l = [*x["rader"], *x["sett"]]

        def plain(r: dict) -> tuple[str, str]:
            e = r["d"]
            if len(e) < 2:
                return "slotPathLN", e[-1]
            return "", ".".join(e[-4:-2]) + "-" + ("" if e[-2:-1] == ["Diverse"] else (e[-2] if len(e) > 1 else "") + "_") + e[-1]
        maater = [lambda r: nt.tekn_navn(r["d"], r["enhet"], "bygg") if len(r["d"]) >= 5 else plain(r)] if len({r["d"][-5] for r in l if len(r["d"]) >= 5}) > 1 else [plain]
        if len({r["enhet"] for r in l}) > 1:
            maater += [lambda r: nt.tekn_navn(r["d"], r["enhet"], "us"), lambda r: nt.tekn_navn(r["d"], r["enhet"], "system")]
            maater = maater[1:] if q == "Tavle og undersentral" else maater
        # the first way that tells all the rows apart, or the one that comes closest
        best = max(maater, key=lambda f: (len({(f(r)[1], r["b"]) for r in l}), -maater.index(f)))
        for r in l:
            r["sted"], r["navn"] = best(r)
    viste = [r for _, x in rekke for r in (*x["rader"], *x["sett"])]
    steder = tuple(sorted({r["sted"] for r in viste} - {""}))
    hode, rad = nt.tekn_rader_for([r["navn"] for r in viste], [r["b"] for r in viste], set(steder))
    verdi_x = lambda: float(re.search(r'layout="([\d.]+),[^"]*" text="Verdi"', hode).group(1))
    bredde = float(re.search(r'viewSize="([\d.]+),', rad).group(1))
    if astro and bredde < 630:                                       # room for the bar, and all the cards as wide as each other
        fra, mer = verdi_x() - 30, 630 - bredde
        hode, rad, bredde = nt._utvid(hode, fra, mer), nt._utvid(rad, fra, mer), 630.0
    start = "\n".join(['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML -->", '<px version="1.0" media="hx:HxPxMedia">', "<import>",
                       *(f'  <module name="{q}"/>' for q in ("baja", "bajaui", "converters", "gx", "kitPx", "vykonPro")), "</import>", "<content>",
                       '<ScrollPane viewportBackground="whiteSmoke" borderPolicy="asNeeded">', '  <BorderPane name="content" margin="5.0" padding="0.0">',
                       '    <FlowPane name="content" align="fill" rowAlign="top" background="whiteSmoke">', '      <ResponsivePane maxWidth="100.0%">',
                       '        <BorderPane name="content" margin="5.0" padding="5.0" border="0.0 solid null" fill="whiteSmoke">',
                       '          <BoundLabel name="content" text="Tekniske signaler" font="bold 30.0pt Tahoma" foreground="#404040" halign="left" wordWrapEnabled="true" padding="5.0"/>',
                       "        </BorderPane>", "      </ResponsivePane>", ""])
    topp = ['      <ResponsivePane minWidth="pref">', '        <BorderPane name="content" margin="5.0" border="1.0 solid #949494" fill="#f9f9f9">', '          <GridPane name="content" columnCount="1" rowGap="0.0">']
    bunn = ["          </GridPane>", "        </BorderPane>", "      </ResponsivePane>", ""]
    seksjoner, stilling, filer = [], {}, {f"{nt.TEKN}/tekniskSignalHode.px": hode, f"{nt.TEKN}/tekniskSignalRad.px": rad}
    rekkefolge = lambda r: (*((r["d"][-5] if len(r["d"]) >= 5 else "", r["enhet"]) if r["sted"] else ("", "")), r["komp"], r["nr"], r["d"])
    for q, s_ in rekke:
        tit = tittel(q, s_)
        rader = sorted(s_["rader"], key=rekkefolge)
        gir = ""
        if s_["sett"]:
            fil = f"Innstillinger_{(s_['tema'].fil if s_['tema'] else '') or 'System'}"
            stilling[fil] = (tit, sorted(s_["sett"], key=rekkefolge))
            o1 = quoteattr("station:|slot:" + s_["sett"][0]["o"])
            gir = (f'              <Picture image="module://{nk.modulnavn()}/icons/24/ui/settings.svg" halign="right" valign="bottom"><PopupBinding ord={quoteattr(f"file:^{m}/{nt.TEKN}/{fil}.px")} size="{bredde + 60:.1f},{min(700, 170 + 24 * len(s_["sett"])):.1f}"/>'
                   f'<ValueBinding ord={o1}/><ToolTipBinding ord={o1} toolTip="Innstillinger"/></Picture>')
        if rader or gir:
            tittel_ = f'              <BoundLabel text={quoteattr(tit)} font="bold 14.0pt Tahoma" foreground="#404040" halign="left" valign="bottom" textToIconAlign="bottom" textIconGap="0.0" border="0.0 solid null" padding="10.0 10.0 5.0 5.0"/>'
            mellom = max(20.0, bredde - nm.tekst_px(tit, 14, True) - 15 - 24 - 5)
            ut = [*topp, f'            <GridPane columnCount="2" columnGap="{mellom:.1f}">' if gir else '            <GridPane columnCount="1">', tittel_, *([gir] if gir else []), "            </GridPane>",
                  f'            <PxInclude ord="file:^{m}/{nt.TEKN}/tekniskSignalHode.px"/>',
                  *(f'            <PxInclude ord="file:^{m}/{nt.TEKN}/tekniskSignalRad.px" variables={quoteattr(nt._tekn_var(r["d"], r["o"], r["a"], r["sted"], steder))}/>' for r in rader), *bunn]
            seksjoner.append((tit, len(rader), "\n".join(ut)))
        for i, c in enumerate(astro if q == "\0Utelys" else ()):
            std = all(o == f"{c['mappe']}/{n}" for n, o in c["sign"].items())
            x = _astro_kort(set(c["sign"]) | ({"foler"} if c["foler"] else set()), bredde, c["auto"], std)
            fil = next((n for n, y in filer.items() if y == x), f"{nt.TEKN}/inc_astrour_kort{f'_{i + 1}' if i else ''}.px")
            filer[fil] = x
            hvor = "Astrour" + (nt._systittel(c["sys"], next(iter(c["sign"].values())), "Astrour").partition("Astrour")[2] if len(astro) > 1 else "")
            v = [("slotPath", c["mappe"]), *([] if std else c["sign"].items()), *([("slotPathFoler", c["foler"])] if c["foler"] else [])]
            seksjoner.append((hvor, 7, "\n".join([*topp, f'            <PxInclude ord="file:^{m}/{fil}" variables={quoteattr("|".join(f"{n}={nt._var(o)}" for n, o in v))}><String name="Tittel" value={quoteattr(hvor)}/></PxInclude>', *bunn])))
    slutt = [] if seksjoner else ['      <ResponsivePane maxWidth="100.0%" forceNewRow="true">', '        <BoundLabel name="content" text="Alle alarmer og driftssignaler står i systembildene." font="12.0pt Tahoma" foreground="#404040" halign="left" padding="10.0"/>', "      </ResponsivePane>"]
    slutt += ["    </FlowPane>", "  </BorderPane>", "</ScrollPane>", "</content>", "</px>", ""]
    h = 120 + sum(75 + 24 * n for _, n, _ in seksjoner) // (2 if len(seksjoner) > 3 else 1)
    t_ = nt._side("Tekniske signaler", "", filer, None, alle, "TekniskeSignaler", max(400, h), max(1480, int(2 * bredde + 80)) if len(seksjoner) > 3 else 760)
    ut_ = nt.i_sider(nt._med_seksjoner(t_, start, seksjoner, "\n".join(slutt)), f"{nt.TEKN}/TekniskeSignaler.px", m)
    for fil, (tit, l) in stilling.items():
        ut_[f"{nt.TEKN}/{fil}.px"] = _innstillinger(tit, l, hode, rad, bredde, verdi_x(), m, steder)
    return ut_


def _innstillinger(tit: str, l: list, hode: str, rad: str, bredde: float, x: float, m: str, steder: tuple[str, ...]):
    """What can be set, in the same columns as the signals it was opened from: the name, what it is, and the value in
    orange. It opens as a small window from the gear, so it needs no way back."""
    import nabu_tabell as nt
    foer, deler, etter = nt._topp(rad)
    behold = [d for d in deler if not d.lstrip().startswith("<!--") and not re.search(r"slotPath(?:Num|En|On|Al)\)", d)]
    knapp = (f'\n  <ImageButton layout="{x - 8:.1f},0.0,{bredde - x + 8:.1f},20.0" styleClasses="toolbar" font="12.0pt Tahoma" foreground="darkOrange" halign="left" textToIconAlign="center" buttonStyle="toolBar">\n'
             '    <ActionBinding ord="$(slotPath)/set" widgetEvent="actionPerformed"/>\n    <ValueBinding ord="$(slotPath)" popupEnabled="false">\n      <ObjectToString name="text" format="%out.value%"/>\n    </ValueBinding>\n'
             '    <ToolTipBinding ord="$(slotPath)" toolTip="Trykk for å endre"/>\n  </ImageButton>\n')
    fil = f"{nt.TEKN}/tekniskInnstillingRad.px"
    inn = ['      <ResponsivePane minWidth="pref">', '        <BorderPane name="content" margin="5.0" border="1.0 solid #949494" fill="#f9f9f9">', '          <GridPane name="content" columnCount="1" rowGap="0.0">',
           f'            <PxInclude ord="file:^{m}/{nt.TEKN}/tekniskSignalHode.px"/>',
           *(f'            <PxInclude ord="file:^{m}/{fil}" variables={quoteattr(nt._tekn_var(r["d"], r["o"], "Sett", r["sted"], steder))}/>' for r in l), "          </GridPane>", "        </BorderPane>", "      </ResponsivePane>"]
    tit = re.sub(r"^Felles – ", "", tit)
    navn = "Innstillinger, " + (tit[:1].lower() + tit[1:] if not tit[:2].isupper() else tit)
    xml = nt._enkel_side(navn, inn).replace('font="bold 30.0pt Tahoma"', 'font="bold 18.0pt Tahoma"')
    return nt._side(navn, xml, {f"{nt.TEKN}/tekniskSignalHode.px": hode, fil: nt._sett_sammen(foer, [*behold, knapp], etter)}, None, [r["o"] for r in l], "TekniskeSignaler", int(130 + 24 * len(l)), int(bredde + 60))
