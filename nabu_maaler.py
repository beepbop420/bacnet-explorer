"""NABU: the page of the meters, on the user's own page for them.

A card per kind of system with its icon, the unit once under each heading, the colour of the pipe in front of supply and
return, and a meter that has failed saying so in its own row. The templates are the user's, kept with the others: a head and
a row for heat, the same in the colours of cooling, one for electricity and one for water. What a plant has no signal for is
taken out of them, and the unit in the heading is the one the meters give, not the one the template was drawn with."""
from __future__ import annotations

import math
import re
from xml.sax.saxutils import quoteattr

import nabu_kilder as nk
import nabu_modul as nm

SIDE = "Energimaalere.px"
MAPPE = "Maalere"

# slot names first, in the order they win, then words in the description
_ROLLER = {
    "termisk": (("Err", r"ERR|FEIL|A|AL|ALARM|ERROR|FAULT|STATUS", r"\bfeil|\bfault|\berror"), ("RT4", r"RT4\w*|TURTEMP|TUR|FT|T1|TFORWARD|SUPPLYTEMP", r"(?<!re)turtemp|\btur\b|supply temp"),
                ("RT5", r"RT5\w*|RETURTEMP|RETUR|RT|T2|TRETURN|RETURNTEMP", r"returtemp|\bretur\b|return temp"), ("kWh", r"[KM]?WH\w*|ENERGY\w*|ENERGI\w*", r"(?:total|akk\w*|sum)\w* energi|energiforbruk|m[åa]lerstand|\b[km]wh\b"),
                ("kW", r"[KM]?W|POWER|EFFEKT", r"\beffekt|\bpower\b"), ("m3", r"M3|M3H|FLOW\w*|QV|VOLUMSTR\w*", r"gjennomstr|volumstr|vannmengde|\bflow\b"), ("Volume", r"VOLUME?|VOL|M3TOT|V1", r"\bvolum\b|vannvolum")),
    "el": (("Err", r"ERR|FEIL|A|AL|ALARM|ERROR|FAULT", r"\bfeil|\bfault|\berror"), ("KWhTot", r"KWHTOT|[KM]?WH|ENERGY\w*|ENERGI\w*", r"(?:total|akk\w*|sum)\w* energi|energiforbruk|m[åa]lerstand"),
           ("SumWatt", r"SUMWATT|[KM]?W|POWER|EFFEKT|WATTSUM", r"(?:total|sum)\w* (?:aktiv )?effekt|^effekt|aktiv effekt")),
    "vann": (("Err", r"ERR|FEIL|A|AL|ALARM|ERROR|FAULT", r"\bfeil|\bfault|\berror"), ("AktDag", r"AKTDAG|DAG", r"i dag|d[øo]gn"), ("AktUke", r"AKTUKE|UKE", r"denne uke"), ("AktMnd", r"AKTMND|MND", r"denne m[åa]ned"),
             ("AktAar", r"AKTAAR|AAR", r"i [åa]r\b"), ("Flow", r"FLOW\w*|M3H", r"gjennomstr|volumstr|\bflow\b"), ("Mengde", r"MENGDE|TOTAL|VOLUME?|VOL|M3|M3TOT", r"m[åa]lerstand|\bvolum\b|totalt?\b")),
}
# the columns of each row: from, to, and what fills it. The line in the pipe's colour goes with its column.
_KOL = {"termisk": ((450, 550, "kWh"), (550, 640, "Volume"), (640, 725, "kW"), (725, 815, "m3"), (815, 880, "RT4"), (880, 945, "RT5")),
        "el": ((665, 810, "KWhTot"), (810, 950, "SumWatt")),
        "vann": ((460, 565, "Mengde"), (565, 665, "AktDag"), (665, 765, "AktUke"), (765, 865, "AktMnd"), (865, 950, "AktAar"))}
_BESKR = {"termisk": 270.0, "el": 490.0, "vann": 280.0}                      # how wide the template's description is
_FILER = {"termisk": ("maaler_hode.px", "maaler_rad.px"), "el": ("maaler_el_hode.px", "maaler_el_rad.px"), "vann": ("maaler_vann_hode.px", "maaler_vann_rad.px")}
_SEKSJON = (("Ventilasjon", "hvac/mode_fan", ("360",)), ("Varmeanlegg", "hvac/thermometer", ("320",)), ("Tappevann", "climate/water_drop", ("310",)), ("Kjøling", "hvac/mode_cool", ("330", "350", "370")))
_ENHET = {"kilowatt-hours": "kWh", "megawatt-hours": "MWh", "watt-hours": "Wh", "kilowatts": "kW", "watts": "W", "megawatts": "MW", "cubic-meters": "m³", "cubic-meters-per-hour": "m³/h", "liters-per-hour": "l/h",
          "liters-per-second": "l/s", "liters-per-minute": "l/min", "degrees-celsius": "°C", "liters": "l", "m3": "m³", "m3/h": "m³/h", "c": "°C", "°c": "°C", "degc": "°C", "gigajoules": "GJ"}


def _roller(slag: str, punkter: list[tuple[str, dict]]) -> dict[str, tuple[str, dict]]:
    """{column: (path, point)}: the name of the slot decides, the words when the name says nothing."""
    ut: dict[str, tuple[str, dict]] = {}
    for i in (0, 1):
        for rolle, navn, ord_ in _ROLLER[slag]:
            if rolle in ut:
                continue
            for o, p in punkter:
                if any(o == x[0] for x in ut.values()) or (p["art"] != "num" and rolle != "Err"):
                    continue
                n = nm._dec(o.rsplit("/", 1)[-1])
                b = str(p.get("beskr") or "")
                if (re.fullmatch(navn, n, re.I) if i == 0 else re.search(ord_, b, re.I)) and not (rolle != "Err" and re.search(r"settp|grense|reset|preset|forrige|for(?:uke|mnd|dag|aar)", f"{b} {n}", re.I)):
                    ut[rolle] = (o, p)
                    break
    return ut


def _enhet(liste: list[dict], rolle: str) -> str:
    """The unit all of them give, or nothing: a heading that says kWh over a meter in MWh is worse than none."""
    ut = set()
    for m in liste:
        if rolle in m["sign"]:
            o, p = m["sign"][rolle]
            e = str(p.get("enh") or "").strip()
            n = nm._dec(o.rsplit("/", 1)[-1])
            ut.add(_ENHET.get(e.lower(), e if len(e) < 7 else "") or (n if re.fullmatch(r"[kM]Wh?", n) else "°C" if rolle in ("RT4", "RT5") else ""))
    return ut.pop() if len(ut) == 1 else ""


# what a text on a signal says about the signal and not about the meter
_OM_SIGNALET = re.compile(r"(?:differanse|delta|tur|retur)?-?temp\w*|delta[- ]?t|total\w*|akk\w*|energi\w*|effekt\w*|volum\w*|flow|gjennomstr\w*|vannmengde|m[åa]lerstand|feil\w*|alarm\w*|status|aktiv|momentan|sum|spenning\w*|str[øo]m\w*|[km]wh?|m3|l[1-3]|kommunikasjon\w*", re.I)


def _tekst(tekster: list[str], kode: str) -> str:
    """What the texts of a meter have in common is what the meter is for: Fjernvarme hoved out of «Energimåler M-bus.
    Fjernvarme hoved - Total energi» and its sisters. «Differansetemperatur» is the first signal and no meter."""
    l = [re.sub(r"^SD\w+ ", "", t).split() for t in tekster if t]
    if not l:
        return ""
    n = 0
    while all(len(x) > n for x in l) and len({x[n].lower() for x in l}) == 1:
        n += 1
    ord_ = l[0][:n] if len(l) > 1 else re.split(r"\s+-\s+", " ".join(l[0]))[0].split()
    if len(l) > 1 and n < 1:                                              # one of them says something else: what most of them start with
        forst = max({x[0].lower() for x in l}, key=lambda w: sum(1 for x in l if x[0].lower() == w))
        m = [x for x in l if x[0].lower() == forst]
        return _tekst([" ".join(x) for x in m], kode) if len(m) >= max(3, len(l) * .6) else ""
    while ord_ and (_OM_SIGNALET.fullmatch(ord_[-1].strip(".,:;-–")) or not re.search(r"\w", ord_[-1])):
        ord_ = ord_[:-1]
    t = " ".join(ord_).strip(" -–,.:;")
    t = re.sub(r"^energim[åa]ler(?: m-?bus)?\s*[,.:-]?\s*(?=\S{2})", "", t, flags=re.I)
    t = re.sub(r"^vannm[åa]ler\s*[,.:-]?\s*(?=\S{3})", "", t, flags=re.I)
    t = re.sub(rf"^{re.escape(kode)}\b[\s,.:-]*", "", t, flags=re.I)
    return "" if len(t) < 3 or re.fullmatch(r"energim[åa]ler|m[åa]ler|(?:kamstrup )?el\.?[- ]?m[åa]ler|vannm[åa]ler|m-?bus", t, re.I) else t[:1].upper() + t[1:]


def _nummer(mappe: str, ellers: str) -> str:
    """433.1001 for s433/1001/OE001: the two folders over the meter, or the one when the other says nothing."""
    d = [nm._dec(x) for x in mappe.split("/points/", 1)[-1].split("/")][:-1]
    d = [x for x in d if x not in ("Diverse", "SYSTEM")]
    if len(d) >= 2 and (m := re.fullmatch(r"[A-Za-z]?(\d{3})", d[-2])) and len(d[-1]) <= 5:
        return f"{m.group(1)}.{d[-1]}"
    return ellers if re.match(r"\d", ellers) else (d[-1] if d else "")


def finn(spec: dict, an: dict) -> list[dict]:
    """The meters with what each of them measures: [{slag, sys, mappe, kode, nr, tekst, sign}]."""
    import nabu_fasit
    import nabu_px as nx
    import nabu_tabell as nt
    if "_maalerliste" in an:
        return an["_maalerliste"]
    m = nt._maalere(spec, an)
    egne = (spec.get("valg") or {}).get("romnavn") or {}
    under: dict[str, list] = {}
    for s in an["systemer"]:
        for k in s["komp"].values():
            for p in k["punkter"]:
                o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])[5:]
                under.setdefault(o.rsplit("/", 1)[0], []).append((o, p, s))
    ut = []
    for slag, navn in (("thermal", "termisk"), ("electric", "el"), ("water", "vann")):
        for tag, mappe, b in m[slag]:
            l = under.get(mappe) or []
            sign = _roller(navn, [(o, p) for o, p, _ in l])
            if not any(n != "Err" for n in sign):
                continue
            kode = nm._dec(mappe.rsplit("/", 1)[-1])
            auto = nabu_fasit.tekst(spec, mappe).get("Betjener") or _tekst([str(p.get("beskr") or "") for _, p, _ in l], kode)
            id_ = "maaler|" + mappe.split("/Drivers/", 1)[-1].split("/", 1)[-1]
            egen = str(egne.get(id_) or "")
            tekst = egen or auto
            ut.append({"id": id_, "egen": egen, "auto": auto, "slag": navn, "sys": l[0][2], "mappe": mappe, "kode": kode, "nr": _nummer(mappe, tag.split(" ")[0]), "tekst": tekst, "sign": sign})
    an["_maalerliste"] = ut
    return ut


def _bytt_tekst(hode: str, x: float, tittel: str | None, enhet: str) -> str:
    """The unit under the heading that stands at x, and another heading when the column shows something else."""
    def en(m: re.Match) -> str:
        l = re.search(r'layout="([\d.]+),([\d.]+)', m.group(0))
        if not l or abs(float(l.group(1)) - x) > 6:
            return m.group(0)
        ny = enhet if float(l.group(2)) > 15 else tittel
        return m.group(0) if ny is None else re.sub(r'text="[^"]*"', lambda _: f"text={quoteattr(ny)}", m.group(0), count=1)
    return re.sub(r"<BoundLabel\b[^>]*>", en, hode)


TALL = "maaler_rad_tall.px"             # the row for a meter that tells its fault as a code (0 is well, 130 no answer) and not as on or off


def _kode(q: dict) -> bool:
    return q["slag"] == "termisk" and "Err" in q["sign"] and q["sign"]["Err"][1]["art"] != "bool"


def _rad(slag: str, std: bool, lenke: str, system: bool, fil: str = "") -> str:
    """The user's row, with a variable per signal when the slots have other names than the template asks for."""
    import nabu_tabell as nt
    x = nk.mal(fil or _FILER[slag][1]) or ""
    if slag != "termisk":
        # the same places in the cells as the rows for heat, which stand on the same page
        x = x.replace('layout="16.0,4.0,58.0,20.0"', 'layout="18.0,4.0,56.0,20.0"')
        x = re.sub(r'(<BoundLabel layout="(?:18\.0|74\.0),4\.0,[^>]*?) padding="0\.0 2\.0"', r"\1", x)
        # the page of the meter itself is made by hand in the plants that have one; here the name opens its system
        x = re.sub(r' hyperlink="\$\(slotPath\)\|view:Komponentbilde"', "", x)
        x = x.replace("</CanvasPane>", lenke.rstrip() + "\n\n</CanvasPane>", 1)
    if system:                                                               # V320_001/OE001: the number is not made of the two folders over it
        x = re.sub(r'<BoundLabel (layout="[^"]*"[^>]*?)>\s*<BoundLabelBinding ord="\$\(slotPath\)"[^>]*>\s*<ObjectToString name="text" format="%parent\.parent\.displayName%\.%parent\.displayName%"/>\s*</BoundLabelBinding>\s*</BoundLabel>',
                   r'<BoundLabel name="System" \1 text=""/>', x, count=1)
        x = x.replace("<content>", '<properties>\n  <property name="System" type="baja:String" value="">\n    <target ord="slot:System/text"/>\n  </property>\n</properties>\n<content>', 1)
    if not std:
        x = re.sub(r"\$\(slotPath\)/(\w+)", r"$(\1)", x)
    # the heading Beskrivelse has 4 inside its cell, so the texts under it have too
    x = re.sub(r'(<BoundLabel layout="170\.0,4\.0,[\d.]+,20\.0"(?![^>]*padding=)[^>]*?)(\s*/?>)', r'\1 padding="0.0 4.0"\2', x)
    # what cannot be found is not shown, in every binding and not only in some
    x = re.sub(r'(<(?:Value|BoundLabel|ToolTip|Popup)Binding ord="\$\((?!slotPath\))[^"]*")(?![^>]*degradeBehavior)', r'\1 degradeBehavior="hide"', x)
    return re.sub(r"module://[\w-]+/", f"module://{nk.modulnavn()}/", nt._uten_kommentar(x) if "<!--" in x else x)


def side(spec: dict, an: dict, sider: dict) -> dict | None:
    """{path: page}, or None when the plant has no meters or the templates are not here."""
    import nabu_modul
    import nabu_px as nx
    import nabu_tabell as nt
    liste = finn(spec, an)
    if not liste or not nk.mal(_FILER["termisk"][0]):
        return None
    liste = [m for m in liste if nk.mal(_FILER[m["slag"]][0])]
    m_ = nx._mappe_for(spec)
    har_side = {getattr(t, "base", None) for t in sider.values()} - {None, ""}
    for q in liste:
        b = nabu_modul.system_base(spec, q["sys"]) if q["sys"]["system"] != "-" else None
        q["side"] = b if b in har_side else None
        d = [nm._dec(x) for x in q["mappe"].split("/points/", 1)[-1].split("/")]
        q["vanlig"] = len(d) >= 3 and re.fullmatch(r"\d{3}", d[-3]) is not None and re.fullmatch(r"\d{2,4}", d[-2]) is not None
    lenke = next((d for d in nt._topp(nt._uten_kommentar(nk.mal(_FILER["termisk"][1]) or ""))[1] if "slotSystem" in d), "")
    uten = not any(q["tekst"] for q in liste)                                 # nobody has written what any of them is for
    feil = [t for q in liste if "Err" in q["sign"] for t in (("Ingen svar fra måler – siste kjente verdier",) if _kode(q) else ("Feil på måler – siste kjente verdier",))]
    plass = max([nm.tekst_px(q["tekst"]) for q in liste] + [nm.tekst_px(t) for t in feil] + [nm.tekst_px("Beskrivelse", 12, True)]) + 24
    plass = max(150.0, min(460.0, math.ceil(plass / 10) * 10.0))
    nrw = max(0.0, math.ceil((max(nm.tekst_px(q["nr"], 11) for q in liste) - 50) / 2) * 2.0)                # 433.1001 is wider than 320.001
    filer: dict[str, str] = {}
    ord_var: dict[str, tuple[bool, bool, list[str]]] = {}
    bredder: dict[str, float] = {}

    for slag in ("termisk", "el", "vann"):
        l = [q for q in liste if q["slag"] == slag]
        if not l:
            continue
        hode = nk.mal(_FILER[slag][0]).replace('layout="16.0,2.0,144.0,18.0"', 'layout="14.0,2.0,146.0,18.0"')
        kol = list(_KOL[slag])
        flytt = None
        if slag == "vann" and not any(n in q["sign"] for q in l for n in ("AktDag", "AktUke", "AktMnd", "AktAar")) and any("Flow" in q["sign"] for q in l):
            flytt = ("AktDag", "Flow")                                      # no sums per day, but the flow: it takes their place
            for q in l:
                if "Flow" in q["sign"]:
                    q["sign"]["AktDag"] = q["sign"]["Flow"]
        navn = [n for _, _, n in kol]
        std = flytt is None and all(o == f"{q['mappe']}/{n}" for q in l for n, (o, _) in q["sign"].items() if n in navn or n == "Err") and all(q["vanlig"] for q in l)
        system = not all(q["vanlig"] for q in l)
        rad = _rad(slag, std, lenke, system)
        for a, _, n in kol:
            if any(n in q["sign"] for q in l):
                hode = _bytt_tekst(hode, a, "Vannmengde" if flytt and n == "AktDag" else None, _enhet(l, n))
        hull = [(float(a), float(b)) for a, b, n in kol if not any(n in q["sign"] for q in l)]
        # as much room for the descriptions as they need, taken from or given to that column alone
        d = 180.0 + plass - kol[0][0]                                      # the first number at the same place on every card
        ord_var[slag] = (std, system, [n for n in dict.fromkeys(re.findall(r"\$\((\w+)\)", rad)) if n not in ("slotPath", "slotSystem")])
        filer[f"h:{slag}"], filer[f"r:{slag}"] = hode, rad
        if any(map(_kode, l)):
            filer["t:termisk"] = _rad(slag, std, lenke, system, TALL)
        for q in l:
            if slag != "termisk" and "Err" in q["sign"] and q["sign"]["Err"][1]["art"] != "bool":
                del q["sign"]["Err"]                                        # these two rows only know on and off
        w = 950.0 - sum(b - a for a, b in hull) + d
        bredder[slag] = w
        ord_var[slag] += (hull, d)                                           # type: ignore[assignment]
    full = max(bredder.values())
    ferdig: dict[str, str] = {}
    for slag, (std, system, vari, hull, d) in ord_var.items():               # type: ignore[misc]
        fra = 170.0 + _BESKR[slag] + 1
        for q, fil in (("h", _FILER[slag][0]), ("r", _FILER[slag][1]), ("t", TALL)):
            if f"{q}:{slag}" not in filer:
                continue
            x = filer[f"{q}:{slag}"]
            if uten:                                                      # the heading goes, the room for the text of a fault stays
                x = re.sub(r'(<BoundLabel [^>]*)text="Beskrivelse"', r'\1text=""', x)
            x = nt._uten_kolonner(x, hull) if hull else x
            x = nt._utvid(x, fra, d) if d else x
            w = bredder[slag]
            x = nt._utvid(x, w - 1, full - w) if full > w else x            # the cards as wide as each other
            ferdig[f"{MAPPE}/{fil}"] = nt._utvid(x, 73, nrw) if nrw else x
    if any(q["slag"] == "termisk" and q["nr"][:3] in ("330", "350", "370") for q in liste):
        for fil in (f for f in (*_FILER["termisk"], TALL) if f"{MAPPE}/{f}" in ferdig):
            ferdig[f"{MAPPE}/{fil[:-3]}_kjoling.px"] = ferdig[f"{MAPPE}/{fil}"].replace('stroke="orangeRed"', 'stroke="dodgerBlue"').replace('stroke="salmon"', 'stroke="lightSkyBlue"')

    seksjoner, ords = [], []

    def seksjon(tit: str, ikon: str, l: list[dict], kald: bool = False) -> None:
        slag = l[0]["slag"]
        std, system, vari = ord_var[slag][:3]
        h, r, r2 = (f"{MAPPE}/{f[:-3]}{'_kjoling' if kald else ''}.px" for f in (*_FILER[slag], TALL))
        ut = ['      <ResponsivePane minWidth="pref">', '        <BorderPane name="content" margin="5.0" border="1.0 solid #949494" fill="#f9f9f9">', '          <GridPane name="content" columnCount="1" rowGap="0.0">',
              f'            <BoundLabel text={quoteattr(tit)} image="module://{nk.modulnavn()}/icons/24/{ikon}.svg" font="bold 14.0pt Tahoma" foreground="#404040" halign="left" valign="bottom" textIconGap="8.0" padding="10.0 10.0 5.0 5.0"/>',
              f'            <PxInclude ord="file:^{m_}/{h}"/>']
        for q in l:
            q["i"] = tit
            v = [("slotPath", q["mappe"]), ("slotSystem", q["side"])] + ([] if std else [(n, (q["sign"].get(n) or (None,))[0]) for n in vari])
            v_ = quoteattr("|".join(f"{n}={nt._var(o)}" for n, o in v))
            ut.append(f'            <PxInclude ord="file:^{m_}/{r2 if _kode(q) else r}" variables={v_}' + (f'><String name="System" value={quoteattr(q["nr"])}/></PxInclude>' if system else "/>"))
            ords.extend(o for n, (o, _) in q["sign"].items())
        ut += ["          </GridPane>", "        </BorderPane>", "      </ResponsivePane>", ""]
        seksjoner.append((tit, len(l) + 1, "\n".join(ut)))
    rest = [q for q in liste if q["slag"] == "termisk"]
    for tit, ikon, sys_ in _SEKSJON:
        l = [q for q in rest if q["nr"][:3] in sys_]
        rest = [q for q in rest if q not in l]
        if l:
            seksjon(tit, ikon, l, tit == "Kjøling")
    if rest:
        seksjon("Andre termiske målere", "hvac/thermometer", rest)
    for slag, tit, ikon in (("el", "Elektriske målere", "hvac/electric_meter"), ("vann", "Vannmålere", "climate/water_drop")):
        l = [q for q in liste if q["slag"] == slag]
        if l:
            seksjon(tit, ikon, l)
    slagene = {q["slag"] for q in liste}
    tittel = {frozenset({"termisk"}): "Termiske målere", frozenset({"el"}): "Elektriske målere", frozenset({"vann"}): "Vannmålere"}.get(frozenset(slagene), "Energimålere")
    under = "Trykk på komponenten for å åpne systembildet" if any(q["side"] for q in liste) else ""
    start = "\n".join(['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML -->", '<px version="1.0" media="hx:HxPxMedia">', "<import>",
                       *(f'  <module name="{q}"/>' for q in ("baja", "bajaui", "converters", "gx", "kitPx", "vykonPro")), "</import>", "<content>",
                       '<ScrollPane viewportBackground="whiteSmoke" borderPolicy="asNeeded">', '  <BorderPane name="content" margin="5.0" padding="0.0">',
                       '    <FlowPane name="content" align="fill" rowAlign="top" background="whiteSmoke">', '      <ResponsivePane maxWidth="100.0%">',
                       '        <BorderPane name="content" margin="5.0" padding="5.0" fill="whiteSmoke">', '          <GridPane name="content" columnCount="1" halign="left" rowGap="0.0">',
                       f'            <BoundLabel text={quoteattr(tittel)} font="bold 30.0pt Tahoma" foreground="#404040" halign="left" wordWrapEnabled="true" padding="5.0 5.0 0.0 5.0"/>',
                       *([f'            <BoundLabel text={quoteattr(under)} font="12.0pt Tahoma" foreground="grey" halign="left" padding="0.0 5.0 5.0 7.0"/>'] if under else []),
                       "          </GridPane>", "        </BorderPane>", "      </ResponsivePane>", ""])
    slutt = "\n".join(["    </FlowPane>", "  </BorderPane>", "</ScrollPane>", "</content>", "</px>", ""])
    n = sum(k for _, k, _ in seksjoner)
    t = nt._side(tittel, "", ferdig, None, ords, "Energimaalere", 130 + 28 * n + 60 * len(seksjoner), int(full + nrw + 60))
    t.absolutt, t.kilde = True, "mal:Termiske målere"
    t.styring = {"type": "maaler", "rom": [{"id": q["id"], "kode": f"{q['nr']} {q['kode']}".strip(), "gruppe": tit, "navn": q["egen"], "auto": q["auto"]} for tit, _, _ in seksjoner for q in liste if q.get("i") == tit]}
    return nt.i_sider(nt._med_seksjoner(t, start, seksjoner, slutt), SIDE, m_)
