"""NABU: the home page and the topology, the way the plants have them.

The home page starts with the building: a picture of it, its name and address, on a card. Under that one table per kind
of system with the few values people look for first, and the name of each row opens its picture. Heating has a row per
main line, not per circuit. The topology is the network with one include per controller, five to a row, the line in the
colour of the protocol, and a legend with the protocols the plant really has.
"""
from __future__ import annotations

import base64
import html
import re
from xml.sax.saxutils import quoteattr

import nabu_inc
import nabu_kilder as nk
import nabu_modul as nm
import nabu_std as std

BILDE = "Hjem/Bygg"


def byggbilde(spec: dict) -> tuple[str, bytes] | None:
    """(file name inside the plant's folder, bytes) of the picture the user gave of the building."""
    b = ((spec.get("valg") or {}).get("byggbilde") or "")
    m = re.match(r"data:image/(png|jpe?g);base64,(.+)$", b, re.S)
    if not m or len(b) > 12_000_000:
        return None
    try:
        return f"{BILDE}.{'png' if m.group(1) == 'png' else 'jpg'}", base64.b64decode(m.group(2), validate=False)
    except ValueError:
        return None


def _navn(spec: dict) -> str:
    import nabu_px as nx
    return spec.get("anlegg") or (spec.get("valg") or {}).get("bygg") or nx._anlegg_fra_rader(spec) or "Anlegg"


def _bygg_av(base: str) -> str:
    """Bygg A, from the folders before the system."""
    d = [nm._dec(x) for x in base.split("/points/", 1)[-1].split("/")]
    i = next((i for i, x in enumerate(d) if re.match(r"[A-Z]?\d{2,3}(_\d+)?$", x)), 0)
    pre = nm.sted_tekst(d[:i])
    return f"Bygg {pre}" if re.fullmatch(r"[A-ZÆØÅ/]{1,4}", pre) else "" if re.fullmatch(r"\d[\d ]{3,}", pre) else pre          # the number of the building in a register serves nobody


_STEDSORD = re.compile(r"\b(Blokk|Bygg|Fl[øo]y|Plan|Etasje|Etg|Sone|Del|Seksjon)[ _.]?([A-ZÆØÅ]{1,2}|U?\d{1,2})(?![A-Za-zÆØÅæøå\d])", re.I)
_SAKSORD = re.compile(r"(?:vent|varm|kj[øo]l|kuld|energi|aggregat|anlegg|teknisk|rom|m[åa]l|under|automa|tavle|bacnet|modbus|server|gateway|router|controller|kontroller|device|enhet|sentral|hoved|beckhoff|regin|siemens|schneider|"
                      r"honeywell|swegon|systemair|daikin|carrier|corrigo|climatix|desigo|deos|wago|trend|distech|tridium|niagara|plc|pls|bms|sd|test|heat|pump|chill|cool|air|fan|unit|system|floor|main|panel|sprinkler|sanit|lys|snø)", re.I)


def _omrade(navn: str, alle: tuple[str, ...] = ()) -> str:
    """What the name of a controller says of where it belongs: Møtesenter out of 434_003_Møtesenter, Fløy B out of Kontor_GR_2B_07_Fløy_B.
    A word for what the thing is says nothing of that, and neither does one that half the controllers have."""
    t = nm._dec(navn).replace("_", " ")
    if m := _STEDSORD.search(t):
        return f"{m[1][:1].upper()}{m[1][1:].lower()} {m[2].upper()}"
    if m := re.search(r"(?<![\w.])(U?\d{1,2})\.? ?(?:etasje|etg)\b", t, re.I):
        return f"{m[1].upper()}. etasje"
    if not re.search(r"\d{3}|[+=]", t):                                  # Heat pump is a name, and not a place
        return ""
    deler = lambda x: [w for w in re.split(r"[^A-Za-zÆØÅæøå]+", re.sub(r"\S*\d\S*", " ", nm._dec(x).replace("_", " "))) if len(w) > 3]
    felles = {w.lower() for a in alle if a != navn for w in deler(a)}
    return " ".join(w for w in deler(navn) if not _SAKSORD.match(w) and w.lower() not in felles)


def _alle_enh(spec: dict) -> tuple[str, ...]:
    return tuple(str(e.get("navn") or "") for e in spec.get("enheter", []))


def _staar(spec: dict, navn: str) -> str:
    """Where the controller says itself that it stands, when it has been told."""
    return next((str(e.get("sted") or "") for e in spec.get("enheter", []) if (e.get("navn") or "Enhet").strip() == navn), "")


def _celle(o: str | None) -> str:
    return "station:|slot:" + o if o else ""


def _vent_rader(spec: dict, an: dict, sider: dict) -> list[list[tuple]]:
    import nabu_luft
    import nabu_px as nx
    ut = []
    for s in an["systemer"]:
        side = nx._sidenavn(s) if s["system"] == "360" else None
        if not side or side not in sider:
            continue
        a = nabu_luft.Aggregat(spec, an, s)
        if not a.x.plant:
            continue

        def ut_(d):
            if d is None:
                return ""
            if d.enkel:
                return _celle(d.o)
            r = nabu_inc.roller(a.x.plant, d.o, a.x.beskr)
            return _celle(r.get("C") or r.get("S") or r.get("D"))
        til = next((d for d in a.til if d.er("temperatur")), None)
        ut.append([(80, "lnk", (a.nr, nx._lenke(spec, side)), "left"), (200, "txt", (a.x.v.get("betjener") or _bygg_av(a.x.base) or _omrade(a.enhetnavn, _alle_enh(spec)) or _tavle(a.enhetnavn)), "left", a.enhetnavn), (70, "val", ut_(a.vifte_til), "right"), (70, "val", ut_(a.vifte_av), "right"),
                   (70, "val", ut_(a.kjol), "right"), (70, "val", ut_(a.gjenvinner), "right"), (70, "val", ut_(a.varme or a.el), "right"),
                   (70, "val", _celle(til.o if til and til.enkel else None), "right"), (70, "sp", _celle(a.settpunkt(til)) if til and a.settpunkt(til) else "", "right")])
    return _skilt_ad(ut)


def _skilt_ad(rader: list[list[tuple]]) -> list[list[tuple]]:
    """In order by number. Where one number stands on several rows, the controller says which is which."""
    nr = [r[0][2][0] for r in rader]
    tekst = [r[1][2] for r in rader]
    ut = []
    for r in sorted(rader, key=lambda r: ([int(x) if x.isdigit() else 0 for x in re.split(r"\D+", r[0][2][0])], r[1][2], r[1][4] if len(r[1]) > 4 else "")):
        b, t = r[1][:4], r[1][2]
        enh_ = (r[1][4] if len(r[1]) > 4 else "").replace("_", " ")
        if enh_ and nr.count(r[0][2][0]) > 1 and (not t or sum(1 for n, q in zip(nr, tekst) if (n, q) == (r[0][2][0], t)) > 1):
            b = (b[0], b[1], f"{t}, {enh_}" if t and re.sub(r"\W", "", t) not in re.sub(r"\W", "", enh_) else enh_, b[3])
        ut.append([r[0], b, *r[2:]])
    return ut


def _hva(t) -> str:
    """What the title of a page says after its number."""
    m = re.search(r'text="\d{3}[\d.]*\s*[|\-]\s*([^"]+)" font="bold 30', getattr(t, "xml", None) or "")
    return html.unescape(m.group(1)).strip() if m else ""


def _andre_rader(spec: dict, an: dict, sider: dict, vist: set[str]) -> list[list[tuple]]:
    """The systems that have a page and stand in none of the other lists."""
    import nabu_px as nx
    navn = {s["id"]: s for s in an["systemer"]}
    ut = []
    for n, t in sider.items():
        s = navn.get(getattr(t, "sys_id", None) or "")
        if n in vist or not re.match(r"\d{3}/", n) or s is None:
            continue
        ut.append([(80, "lnk", (s["id"].split(" ")[0], nx._lenke(spec, n)), "left"), (300, "txt", _hva(t) or (s["navn"] if s["navn"] != "Annet" else ""), "left", (s["enheter"] or [""])[0])])
    return _skilt_ad(ut)


def _sentral_rader(an: dict, spec: dict, typer: tuple[str, ...]) -> list[list[tuple]]:
    import nabu_px as nx
    ut = []
    for sd in an.get("_sentral") or []:
        if sd.get("hovedfordeling"):
            continue
        for d in sd["deler"]:
            if d["typ"] not in typer:
                continue
            x = d["hoved"] or d["primar"] or (d["kurser"] or [None])[0]
            if x is None:
                continue
            f = lambda k: next((o for o in (x.komp.get(k), x.rolle(k)) if o and x.punkt_ord(o)), None)
            b = x.v.get("betjener") or _bygg_av(x.base or "")
            navn = "" if x.navn in ("Hovedstokk", "Hovedkurs") else x.navn
            ut.append([(80, "lnk", (x.nr, nx._lenke(spec, sd["side"])), "left"), (200, "txt", ", ".join(t for t in (b, navn) if t) or x.navn, "left"), (70, "val", _celle(f("RT401")), "right"), (70, "val", _celle(f("RT501")), "right")])
            ut[-1][1] = (*ut[-1][1], (x.s["enheter"] or [""])[0])
    return _skilt_ad(ut + _maskinrader(an, spec, typer))


def _maskinrader(an: dict, spec: dict, typer: tuple[str, ...]) -> list[list[tuple]]:
    """The heat pumps and chillers with their own controls, each under its number, with the water out of it and into it."""
    import nabu_maskin
    import nabu_px as nx
    ut = []
    for s in an["systemer"]:
        q = nabu_maskin.kilde(spec, s) if s.get("maskin") and s["system"] in typer else None
        side_ = (spec.get("_sentral_sys") or {}).get(s["id"])
        if q and side_:
            ut.append([(80, "lnk", (s["id"].split(" ")[0], nx._lenke(spec, side_)), "left"), (200, "txt", f"{q['navn']} {q['kode']}", "left", s["enheter"][0]), (70, "val", _celle(q["ut"]), "right"), (70, "val", _celle(q["inn"]), "right")])
    return ut


def side(spec: dict, an: dict, sider: dict):
    """The home page, made when the other pages are there to link to."""
    import nabu_px as nx
    v = spec.get("valg") or {}
    navn, m = _navn(spec), nx._mappe_for(spec)
    b = byggbilde(spec)
    # with no picture of the building the name and the links stand where it would have been
    x0, y0, kol = (540, 60, 3) if b else (0, 20, 6)
    adr = str(v.get("adresse") or "")
    lenker = [(n, t) for n, t in (("Romliste/Romoversikt.px", "Romoversikt"), ("Spjeldliste/Spjeldoversikt.px", "Spjeldliste"), ("Tekniske_Signaler/TekniskeSignaler.px", "Tekniske signaler"), ("Energimaalere.px", "Energimålere"), ("Topologi.px", "Topologi")) if n in sider]
    lenker += [(n, n.rsplit("/", 1)[-1][:-3].replace("_", " ")) for n in sider if n.startswith("Planbilder/")][:4]
    kn = "".join(f'<BoundLabel layout="{x0 + 5 + (i % kol) * 165:.1f},{y0 + 100 + (i // kol) * 34:.1f},150.0,24.0" text={quoteattr(t)} font="12.0pt Tahoma" foreground="dodgerBlue" halign="left" mouseOver="outline" padding="0.0 5.0">'
                 f'<ValueBinding ord="slot:" hyperlink={quoteattr(nx._lenke(spec, n))} summary="" popupEnabled="false"/></BoundLabel>' for i, (n, t) in enumerate(lenker))
    hoyde = 300 if b else y0 + 100 + 34 * max(1, -(-len(lenker) // kol)) + 10
    topp = ('<ResponsivePane minWidth="pref"><BorderPane name="content" margin="5.0" padding="0.0" border="0.0 solid null"><CanvasPane name="content" '
            f'viewSize="1080.0,{hoyde:.1f}" halign="left" valign="top">'
            + (f'<Picture layout="0.0,0.0,530.0,300.0" image={quoteattr(f"file:^{m}/{b[0]}")} scale="fitRatio"/>' if b else "") +
            f'<BoundLabel layout="{x0:.1f},{y0:.1f},{520 if b else 1060:.1f},40.0" text={quoteattr(navn)} font="bold 30.0pt Tahoma" foreground="#404040" halign="left" padding="0.0 5.0"/>'
            + (f'<Label layout="{x0 + 10:.1f},{y0 + 42:.1f},420.0,20.0" text={quoteattr(adr)} font="12.0pt Tahoma" foreground="#404040" halign="left"/>' if adr else "")
            + kn + '<WebWidget layout="0.0,0.0,10.0,10.0" js="file:^web/scripts/shadowFloatingCard.js" preferredSize="0.0,0.0"><Boolean name="enabled" f="3" value="true"/></WebWidget>'
            '</CanvasPane></BorderPane></ResponsivePane>')
    deler = [topp]
    H = lambda *k: [(w, "hode", t, h) for w, t, h in k]
    vent = _vent_rader(spec, an, sider)
    if vent:
        deler += [std._overskrift("Ventilasjon"), std._tabell(H((80, "Navn", "left"), (200, "Betjener", "left"), (70, "Tilluft", "right"), (70, "Avtrekk", "right"), (70, "KB", "right"), (70, "VGV", "right"), (70, "VB", "right"),
                                                               (70, "Tilluft", "right"), (70, "SP", "right")), vent)]
    for tittel, typ in (("Varmesentral", ("320",)), ("Kjøling", ("370", "330")), ("Tappevann", ("310",))):
        r = _sentral_rader(an, spec, typ)
        if r:
            deler += [std._overskrift(tittel), std._tabell(H((80, "Navn", "left"), (200, "Betjener", "left"), (70, "Tur", "right"), (70, "Retur", "right")), r)]
    r = _andre_rader(spec, an, sider, {n for n in sider if any(nx._lenke(spec, n) in x for x in map(html.unescape, deler))})
    if r:
        deler += [std._overskrift("Andre systemer"), std._tabell(H((80, "Navn", "left"), (300, "Beskrivelse", "left")), r)]
    deler += [std._overskrift("Værdata"), '<ResponsivePane maxWidth="100.0%" minWidth="pref" forceNewRow="true"><BorderPane name="content" margin="10.0" padding="0.0">'
              '<WebWidget name="content" js="view:nmCore:StagWeatherWidget"><Boolean name="enabled" f="3" value="true"/><WbViewBinding ord="slot:Facility/weather"/></WebWidget></BorderPane></ResponsivePane>']
    xml = _ramme('<FlowPane name="content" rowAlign="top" background="whiteSmoke">\n' + "\n".join(deler) + "\n</FlowPane>")
    t = nx.Tegning(1100, 420 + 24 * sum(x.count("<CanvasPane") for x in deler), "Hjemside")
    t.xml, t.kilde, t.mangler, t.ekstra = xml, "modul:hjemside", [], {}
    t.filer = {b[0]: b[1]} if b else {}
    t.f = [{"t": "inc", "fil": "mal", "x": 0, "y": 0, "w": 0, "h": 0, "navn": "Hjemside", "vars": {}}]
    return t


def _ramme(inn: str, media: str = "hx:HxPxMedia") -> str:
    return (f'<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n<px version="1.0" media="{media}">\n<import>\n'
            + "".join(f'  <module name="{m}"/>\n' for m in ("baja", "bajaui", "converters", "gx", "jxBrowser", "kitPx", "vykonPro", "workbench"))
            + '</import>\n<content>\n<ScrollPane viewportBackground="whiteSmoke" borderPolicy="asNeeded">\n<BorderPane name="content" margin="5.0" padding="0.0">\n' + inn + "\n</BorderPane>\n</ScrollPane>\n</content>\n</px>\n")


# --------------------------------------------------------------------------- the topology
FARGE = {"bacnet": ("#2196f3", "TCP/IP - Bacnet"), "modbus": ("#71d15d", "TCP/IP - Modbus TCP"), "knx": ("#2b6f60", "KNX - TP / UART"), "nett": ("#404040", "TCP/IP - Generelt nettverk")}
TYPER = {"cp": ("beckhoff_cp.px", 230, "device", "tavlenavn", "tavleinnhold"), "cx": ("beckhoff_cx.px", 230, "device", "tavlenavn", "tavleinnhold"),
         "hawk": ("inc_device_hawk.px", 210, "slotPath", "tavleNavn", "system"), "bacnet": ("inc_device_bacnet_general.px", 210, "slotPath", "tavleNavn", "system")}


def _type(e: dict, valg: str | None, beckhoff: bool) -> str:
    if valg in TYPER:
        return valg
    t = f"{e.get('modell') or ''} {e.get('leverandor') or ''}".lower()
    if re.search(r"\bcp\d|panel", t):
        return "cp"
    if "beckhoff" in t or re.search(r"\bcx\d|\bbx\d|\bbc\d", t):
        return "cx"
    if "honeywell" in t or "hawk" in t or "ciper" in t:
        return "hawk"
    return "cx" if beckhoff and not t.strip() else "bacnet"


def _tavle(navn: str) -> str:
    """GR.2B.07 from Kontor_GR_2B_07_Fløy_B, 434.001 from Hall_434001_1OU001: the panel, short enough for the icon."""
    m = re.search(r"(?<!\d)(43\d)[._]?(\d{3})(?!\d)", navn)
    if m:
        return f"{m.group(1)}.{m.group(2)}"
    m = re.search(r"([A-Z]{2})[._ ](\w{1,3})[._ ](\d{1,3})(?=[._ ]|$)", navn)
    return ".".join(m.groups()) if m else ""          # no panel in the name: the device name stands under the picture already


def topologi(spec: dict, an: dict):
    import nabu_px as nx
    v = spec.get("valg") or {}
    enh = an["enheter"]
    if not nk.har_modul() or not enh:
        return None
    ekstra = {e.get("navn"): e for e in spec.get("enheter", [])}
    beck = bool(re.search(r"\b(JV|SB)\d+ ?\.", " ".join(str(f[3]) for e in spec.get("enheter", [])[:4] for f in e.get("rader", [])[:300])))
    innh, maskiner = {}, {}
    for s in an["systemer"]:
        if s.get("maskin"):
            import nabu_maskin
            if q := nabu_maskin.kilde(spec, s):
                maskiner[s["enheter"][0]] = (q["kode"], q["navn"])
        for dev in s["enheter"]:
            if re.fullmatch(r"[1-9]\d\d", s["system"]):
                innh.setdefault(dev, set()).add(s["nummer"])
    # the module's part has 130 pixels for the name of the controller: with longer names a wider copy of it goes along
    lengst = max((nm.tekst_px(e["navn"], 12, True) for e in enh), default=0)
    mer = float(round(max(0, min(lengst + 6 - 130, 110)) / 5) * 5)
    ekstra_filer: dict[str, str] = {}
    bredde = 150.0 + mer
    kol = 5 if len(enh) <= 5 else max(5, int(1230 // bredde))          # as many beside each other as the page has room for
    ut, y, farge = [], 235.0, FARGE["bacnet"][0]
    pen = f'stroke="{farge}" pen="3.0"'
    modul = nk.modulnavn()
    navn = _navn(spec)
    ut.append(f'<Picture layout="385.0,18.0,48.0,48.0" image="module://{modul}/icons/24/hardware/dns.svg" scale="fitRatio"/>')
    ut.append('<Label layout="440.0,22.0,240.0,20.0" text="SD-anlegg" font="bold 12.0pt Tahoma" foreground="#404040" halign="left"/>')
    ut.append(f'<Label layout="440.0,42.0,320.0,20.0" text={quoteattr(navn)} font="12.0pt Tahoma" foreground="#404040" halign="left"/>')
    ut.append('<Line stroke="#404040" pen="3.0" geom="409.0,70.0 409.0,130.0"/>')
    ut.append(f'<Picture layout="385.0,130.0,48.0,30.0" image="module://{modul}/icons/hardware/Switch.jpg" scale="fitRatio"/>')
    ut.append(f'<Line {pen} geom="409.0,160.0 409.0,{y:.1f}"/>')
    rader = [enh[i:i + kol] for i in range(0, len(enh), kol)]
    for r, liste in enumerate(rader):
        x1 = 60 + (len(liste) - 1) * bredde + 45
        slutt = max(x1, 409.0) if r == 0 else x1
        ut.append(f'<Line {pen} geom="30.0,{y:.1f} {slutt:.1f},{y:.1f}"/>')
        h_ = 0
        for i, e in enumerate(liste):
            x = 60 + i * bredde
            typ = _type(ekstra.get(e["navn"], {}), ((v.get("enhet") or {}).get(e["navn"]) or {}).get("type"), beck)
            f, h, var, a, b = TYPER[typ]
            h_ = max(h_, h)
            o = nx._enhet_ord(spec, e["navn"])
            ut.append(f'<Line {pen} geom="{x + 45:.1f},{y:.1f} {x + 45:.1f},{y + 40:.1f}"/>')
            var_ = f"{var}=s:{nx._esc_var('station:|' + o)}" + ("|slotPathKB=s:|slotPathVB=s:|slotPathVgv=s:" if typ == "bacnet" else "")
            kilde_ = f"module://{modul}/px/hardware/{f}"
            if mer and (xml_ := nk.modul_fil(f"px/hardware/{f}")):
                ekstra_filer[f"Include/{f}"] = re.sub(r'viewSize="150\.0,', f'viewSize="{150 + mer:.1f},', re.sub(r'layout="(20\.0),([\d.]+),130\.0,', lambda g: f'layout="{g.group(1)},{g.group(2)},{130 + mer:.1f},', xml_))
                kilde_ = f"file:^{nx._mappe_for(spec)}/Include/{f}"
            ut.append(f'<PxInclude layout="{x:.1f},{y + 40:.1f},{150 + mer:.1f},{h:.1f}" ord="{kilde_}" variables={quoteattr(var_)}>'
                      f'<String name="{a}" value={quoteattr(maskiner[e["navn"]][0] if e["navn"] in maskiner else _tavle(e["navn"]))}/><String name="{b}" value={quoteattr(maskiner[e["navn"]][1] if e["navn"] in maskiner else ", ".join(sorted(innh.get(e["navn"], ()))[:4]))}/></PxInclude>')
        if r + 1 < len(rader):
            ut.append(f'<Line {pen} geom="30.0,{y:.1f} 30.0,{y + h_ + 60:.1f}"/>')
        y += h_ + 60
    brukt = ["nett", "bacnet"] + (["knx"] if any("knx" in str(e.get("navn", "")).lower() for e in enh) else [])
    tegn = "".join(f'<Label layout="840.0,{20 + i * 34:.1f},200.0,20.0" text={quoteattr(FARGE[k][1])} font="bold 12.0pt Tahoma" foreground="#404040" halign="left"/>'
                   f'<Line stroke="{FARGE[k][0]}" pen="3.0" geom="840.0,{42 + i * 34:.1f} 1030.0,{42 + i * 34:.1f}"/>' for i, k in enumerate(brukt))
    xml = _ramme('<FlowPane name="content" align="fill" background="whiteSmoke">\n<ResponsivePane maxWidth="100.0%"><BorderPane name="content" margin="5.0" padding="5.0" border="0.0 solid null" fill="whiteSmoke">'
                 '<BoundLabel name="content" text="Topologi" font="bold 30.0pt Tahoma" foreground="#404040" halign="left" wordWrapEnabled="true" padding="5.0"/></BorderPane></ResponsivePane>\n'
                 f'<ResponsivePane maxWidth="100.0%" forceNewRow="true"><BorderPane name="content" margin="5.0 10.0" padding="0.0" border="1.0 solid null" fill="#f9f9f9"><CanvasPane name="content" viewSize="{max(1060.0, 70 + kol * bredde):.1f},{y + 10:.1f}" halign="left" valign="top" background="#f9f9f9">'
                 + "\n".join(ut) + tegn + "</CanvasPane></BorderPane></ResponsivePane>\n</FlowPane>")
    t = nx.Tegning(int(max(1060.0, 70 + kol * bredde)), int(y + 90), "Topologi")
    t.xml, t.kilde, t.mangler, t.ekstra = xml, "modul:topologi", [], ekstra_filer
    t.f = [{"t": "inc", "fil": "mal", "x": 0, "y": 0, "w": 0, "h": 0, "navn": "Topologi", "vars": {}}]
    t.styring = {"type": "topologi", "enheter": [{"navn": e["navn"], "slag": _type(ekstra.get(e["navn"], {}), ((v.get("enhet") or {}).get(e["navn"]) or {}).get("type"), beck)} for e in enh]}
    return t


# --------------------------------------------------------------------------- one page, several folders
_ORD = re.compile(r'(\bord=")slot:([^"]*)"')
_VAR = re.compile(r"(=s:)slot\$3a([^|\"]*)")


def _via_mor(xml: str, siste: str) -> str:
    """The page's own signals read through the folder above (slot:JP401 -> slot:../$3030/JP401), so the page works from
    every folder beside it."""
    def o_(m):
        o = m.group(2)
        if o.startswith(("..", "/")) or o == "NA":
            return m.group(0)
        hale, rest = re.match(r"([^|]*)(.*)$", o, re.S).groups()
        return f'{m.group(1)}slot:../{siste}{"/" + hale if hale else ""}{rest}"'

    def v_(m):
        o = m.group(2)
        if o.startswith(("$2e$2e", "$2f")) or o in ("NA", ""):
            return m.group(0)
        return f"{m.group(1)}slot$3a{nm._esc_var('../' + siste)}{'' if o.startswith('$7c') else '$2f'}{o}"
    return _VAR.sub(v_, _ORD.sub(o_, xml))


def _fra_rota(xml: str, base: str) -> str:
    """Every signal by its whole path: for the page that shows folders from more than one controller."""
    import posixpath

    def full(o: str) -> str:
        hale, rest = re.match(r"([^|]*)(.*)$", o, re.S).groups()
        return (posixpath.normpath(base + "/" + hale) if hale else base) + rest

    def o_(m):
        return m.group(0) if m.group(2).startswith("/") or m.group(2) == "NA" else f'{m.group(1)}station:|slot:{full(m.group(2))}"'

    def v_(m):
        o = m.group(2)
        if o.startswith("$2f") or o in ("NA", ""):
            return m.group(0)
        return f"{m.group(1)}{nm._esc_var('station:|slot:' + full(nm._dec_var(o)))}"
    return _VAR.sub(v_, _ORD.sub(o_, xml))


def _mapper_vist(xml: str, base: str) -> dict[str, int]:
    """Every folder with a signal on the page, and how many."""
    import posixpath
    ut: dict[str, int] = {}
    for o in {m[1] for m in _ORD.findall(re.sub(r'ord="station:\|', 'ord="', xml))} | {nm._dec_var(x) for _, x in _VAR.findall(xml.replace("=s:station$3a$7cslot", "=s:slot"))}:
        o = o.split("|")[0]
        if not o or o == "NA":
            continue
        p = posixpath.normpath(o if o.startswith("/") else base + "/" + o).rsplit("/", 1)[0]
        while p.count("/") > 3:
            ut[p] = ut.get(p, 0) + 1
            p = p.rsplit("/", 1)[0]
    return ut


def delte(spec: dict, an: dict, sider: dict) -> None:
    """A circuit has no page of its own when the page of its main line shows it. Its folder still gets a Systembilde, the
    page it stands on, so whoever opens the folder in the station or comes from an alarm lands on the right picture."""
    import nabu_modul
    alle = {b for s in an["systemer"] if re.fullmatch(r"[1-9]\d\d", s["system"]) for b in nabu_modul.system_mapper(spec, s)}
    egne = {t.base for t in sider.values() if getattr(t, "base", None)}
    tatt: set[str] = set(egne)
    for n, t in sorted(sider.items(), key=lambda x: "Hovedfordeling" in x[0]):          # the circuit's own page before the overview
        b = getattr(t, "base", None)
        if not b or not getattr(t, "xml", None):
            continue
        mor, siste = b.rsplit("/", 1)
        vist = _mapper_vist(t.xml, b)
        med = {o for o in alle if o in vist and o not in tatt}
        if any(o.rsplit("/", 1)[0] != mor for o in med):
            t.xml = _fra_rota(t.xml, b)
        elif med:
            t.xml = _via_mor(t.xml, siste)
        t.delt = sorted(med)
        tatt |= set(getattr(t, "delt", ()))
    # the same system with some of its signals on another controller: the folder there opens the one page there is
    def delt_i(b: str) -> tuple[str, str]:
        d = [nm._dec(x) for x in b.split("/points/", 1)[-1].split("/")]
        i = next((i for i, x in enumerate(d) if re.fullmatch(r"3[1-7]\d", x)), len(d))
        return "/".join(d[:i]), "/".join(d[i:])

    def samme_sted(a: str, b: str) -> bool:
        kort, lang = sorted((a, b), key=len)
        return a == b or lang.startswith(kort) and re.fullmatch(r"/?[A-Za-zÆØÅæøå]{4,}", lang[len(kort):]) is not None
    sidene: dict[str, list] = {}
    for n, t in sider.items():
        if getattr(t, "base", None) and getattr(t, "xml", None) and re.match(r"3\d\d/", n):
            sidene.setdefault(delt_i(t.base)[1], []).append(t)
    for o in sorted(alle - tatt):
        sted, nr_ = delt_i(o)
        kand = [t for t in sidene.get(nr_, []) if nr_.count("/") == 1 and samme_sted(delt_i(t.base)[0], sted)]
        if kand:
            t = max(kand, key=lambda t: (delt_i(t.base)[0] == sted, len(_mapper_vist(t.xml, t.base))))
            t.xml = _fra_rota(t.xml, t.base)
            t.delt = sorted({*getattr(t, "delt", ()), o})
            tatt.add(o)
    # a folder of rooms opens the room list, a folder of meters the meters
    igjen = {b: s for s in an["systemer"] if s["system"] != "-" and (b := nabu_modul.system_base(spec, s)) and b not in tatt}
    import nabu_tabell
    for liste in [t for n, t in sider.items() if n.startswith("Romliste/Romoversikt")] + [sider.get("Energimaalere.px")]:
        if liste is not None and getattr(liste, "xml", None):
            vist = _mapper_vist(liste.xml, "")
            liste.delt = sorted(b for b in igjen if b not in tatt and b in vist)
            tatt |= set(liste.delt)


def med_stasjonstekst(spec: dict, an: dict) -> dict:
    """What the station already says about its systems and controllers, where nothing else is written here: somebody has
    walked the building for those words, and they shall not have to do it again."""
    if not spec.get("_stasjon"):
        return spec
    import nabu_fasit
    import nabu_modul
    import nabu_px as nx
    v = dict(spec.get("valg") or {})
    sys_, enh = dict(v.get("sys") or {}), dict(v.get("enhet") or {})
    for s in an["systemer"]:
        b = nabu_modul.system_base(spec, s) if s["system"] != "-" else None
        t = nabu_fasit.tekst(spec, b) if b else {}
        for slot_, k in (("Betjener", "betjener"), ("Kapasitet", "kapasitet")):
            if t.get(slot_) and not (sys_.get(s["id"]) or {}).get(k):
                sys_[s["id"]] = dict(sys_.get(s["id"]) or {}, **{k: t[slot_]})
    for e in an["enheter"]:
        t = nabu_fasit.tekst(spec, nx._enhet_ord(spec, e["navn"])[5:])
        for slot_, k in (("Plassering", "plassering"), ("Tavle", "tavle")):
            if t.get(slot_) and not (enh.get(e["navn"]) or {}).get(k):
                enh[e["navn"]] = dict(enh.get(e["navn"]) or {}, **{k: t[slot_]})
    return dict(spec, valg=dict(v, sys=sys_, enhet=enh))


_HODE = re.compile(r'<BoundLabel\b(?:(?!</BoundLabel>|<BoundLabel\b).)*?format="(Betjener|Plassering|Tavle|Kapasitet): %[^"]*"(?:(?!</BoundLabel>).)*?</BoundLabel>', re.S)


_FAST = re.compile(r'<(?:Bound)?Label\b(?=[^>]*font="(?:1[4-9]|2\d)\.0pt)[^>]*?\btext="([^"|]+)"[^>]*/>')


def samme_nr(kilde: str, nr: str) -> bool:
    """360_02.px is a picture of 360.002."""
    fra = re.search(r"\d{3}[_.](\d+)", kilde.replace("\\", "/").rsplit("/", 1)[-1])
    d = nr.split(" ")[0].split(".")
    return fra is not None and len(d) > 1 and d[1].isdigit() and int(fra.group(1)) == int(d[1])


def _fremmed(xml: str, kilde: str, nr: str, enhet: str, like: int) -> str:
    """A page made over a picture of another unit had that one's line under the title: Atrium over a unit in the D wing. It
    stays only when the picture was of this very number, and of this one when several share it."""
    m = re.search(r'<CanvasPane\b[^>]*viewSize="[\d.]+,(?:[4-9]\d|100)(?:\.0)?"[^>]*>.*?</CanvasPane>', xml, re.S)
    if not m or not kilde.startswith("Ditt bilde") and "/" not in kilde or not _FAST.search(m.group(0)) or "Betjeningsinformasjon" in m.group(0):
        return xml
    d = kilde.replace("\\", "/").split("/")
    samme = samme_nr(kilde, nr)
    hus = re.findall(r"\d+", d[-3]) if len(d) > 2 else []
    if samme and (like < 2 or any(re.search(rf"(?<!\d){h}(?!\d)|{h}(?=\d{{5}})", enhet) for h in hus)):
        return xml
    en = iter(range(99))
    ny = _FAST.sub(lambda q: q.group(0).replace(f'text="{q.group(1)}"', 'text="Betjeningsinformasjon"', 1) if next(en) == 0 else "", m.group(0))
    return xml.replace(m.group(0), ny, 1)


def hodetekst(spec: dict, an: dict, t, kilder: dict[str, int] | None = None) -> str:
    """The line under the title: what it serves, where it stands, which panel, each only when somebody has said it. The
    module's template has the word Betjeningsinformasjon there, for whoever draws by hand to write over."""
    xml = getattr(t, "xml", None) or ""
    s = next((s for s in an["systemer"] if s["id"] == getattr(t, "sys_id", None)), None)
    k = str(getattr(t, "kilde", "") or "")
    if xml and s is not None and k and not k.startswith(("modul:", "mal:")):
        xml = _fremmed(xml, k, s["id"].split(" ")[0], (s["enheter"] or [""])[0], (kilder or {}).get(k, 1))
    if "Betjeningsinformasjon" not in xml and not _HODE.search(xml):
        return xml
    if s is None:
        return xml
    v = spec.get("valg") or {}
    x, e = (v.get("sys") or {}).get(s["id"]) or {}, (s["enheter"] or [""])[0]
    u = (v.get("enhet") or {}).get(e) or {}
    vet = {"Betjener": x.get("betjener") or _bygg_av(getattr(t, "base", None) or "") or _omrade(e, _alle_enh(spec)), "Kapasitet": x.get("kapasitet"), "Plassering": u.get("plassering") or _staar(spec, e), "Tavle": u.get("tavle") or _tavle(e)}
    xml = _HODE.sub(lambda m: m.group(0) if vet[m.group(1)] else "", xml)

    def en(m: re.Match) -> str:
        return "".join(f'<BoundLabel font="18.0pt Tahoma" foreground="#404040" wordWrapEnabled="true" padding="0.0 10.0 0.0 0.0"><BoundLabelBinding ord="slot:" popupEnabled="false" statusEffect="none">'
                       f'<ObjectToString name="text" format="{n}: %{"" if n == "Betjener" else "parent.device."}{n}%"/></BoundLabelBinding></BoundLabel>' for n in ("Betjener", "Plassering", "Tavle") if vet[n])
    return re.sub(r'<(?:Bound)?Label\b[^>]*text="Betjeningsinformasjon"[^>]*/>', en, xml)


def stedslotter(spec: dict, an: dict, sider: dict):
    """What the pages say with %Betjener%, %Plassering% and %Tavle%: on the system, on the room, on the controller."""
    import nabo_bog as nb
    import nabu_modul
    import nabu_px as nx
    import nabu_tabell
    v = spec.get("valg") or {}
    egne = {t.base: t for t in sider.values() if getattr(t, "base", None)}
    enh = lambda n: (v.get("enhet") or {}).get(n) or {}
    ut = nb.Stedslotter()
    nr_ = [str(getattr(t, "sys_id", "") or "").split(" ")[0] for t in egne.values()]
    for s in an["systemer"]:
        b = nabu_modul.system_base(spec, s) if s["system"] != "-" else None
        if b and b in egne:
            x, e = ((v.get("sys") or {}).get(s["id"]) or {}), (s["enheter"] or [""])[0]
            alle = {"Betjener": x.get("betjener") or _bygg_av(b) or _omrade(e, _alle_enh(spec)) or (e.replace("_", " ") if nr_.count(s["id"].split(" ")[0]) > 1 else ""), "Kapasitet": x.get("kapasitet") or "", "Plassering": enh(e).get("plassering") or _staar(spec, e), "Tavle": enh(e).get("tavle") or _tavle(e)}
            spor = {"Betjener", *re.findall(r"%(Betjener|Plassering|Tavle|Kapasitet)%", getattr(egne[b], "xml", None) or "")}          # what this page asks the folder itself for
            ut[b] = {k: t for k, t in alle.items() if k in spor}
    for r in nabu_tabell.rom(spec, an):
        ut.setdefault(r.mappe, {})["Betjener"] = r.navn or ""
    if any("%Betjener%" in x for n, t in sider.items() if n.startswith("Energimaalere") for x in (getattr(t, "ekstra", None) or {}).values()):
        import nabu_maaler
        for q in nabu_maaler.finn(spec, an):
            ut.setdefault(q["mappe"], {})["Betjener"] = q["tekst"]
    for e in an["enheter"]:
        x = enh(e["navn"])
        ut[nx._enhet_ord(spec, e["navn"])[5:]] = {"Plassering": x.get("plassering") or _staar(spec, e["navn"]), "Tavle": x.get("tavle") or _tavle(e["navn"])}
    return ut


def systemvisninger(sider: dict, mappe: str) -> dict[str, str]:
    """{slot path of a system folder: the page that is its Systembilde}, the way the plants are set up."""
    ut = {"slot:" + t.base: f"file:^{mappe}/{n}" for n, t in sider.items() if getattr(t, "base", None)}
    for n, t in sider.items():
        for o in getattr(t, "delt", ()):
            ut.setdefault("slot:" + o, f"file:^{mappe}/{n}")
    return ut


# --------------------------------------------------------------------------- links
def lenker(spec: dict, sider: dict) -> None:
    """A page that is the view of a folder is opened as that view, so its relative paths have something to stand on.
    A page of its own, a list or the home page, is opened as the file it is."""
    import nabu_px as nx
    m = nx._mappe_for(spec)
    til = {f"file:^{m}/{n}": f"station:|slot:{t.base}|view:Systembilde" for n, t in sider.items() if getattr(t, "base", None)}
    if not til:
        return
    mm = re.compile("|".join(re.escape(k) for k in sorted(til, key=len, reverse=True)))
    for t in sider.values():
        if getattr(t, "xml", None):
            t.xml = re.sub(r'(hyperlink|ord)="(file:\^[^"]+)"', lambda g: f'{g.group(1)}="{mm.sub(lambda q: til[q.group(0)], g.group(2))}"', t.xml)
        for f in getattr(t, "f", []):
            if f.get("lenke") in til:
                f["lenke"] = til[f["lenke"]]


# --------------------------------------------------------------------------- the building under Hjem
# the folders a building has under Hjem, the view each of them opens, and the pages that belong there
_HJEM = (("Topologi", "Topologi", r"Topologi(_\d+)?\.px"), ("Teknisk", "Teknisk", r"Tekniske_Signaler/(TekniskeSignaler(_\d+)?|Innstillinger\w*)\.px"),
         ("Energioversikt", "Energioversikt", r"Energimaalere(_\d+)?\.px"), ("Romregulering", "Systembilde", r"Romliste/Romoversikt(_\d+)?\.px|Planbilder/(?!plan_rom)[^/]+\.px"),
         ("VAV-Oversikt", "Systembilde", r"Spjeldliste/Spjeldoversikt(_\d+)?\.px|56[34]/Plan_\w+_Grenspjeld\.px"))


def _hjemnavn(side: str) -> str:
    """What a page is called as a folder: Plan 2, Romoversikt 2, Grenspjeld plan 2."""
    n = side.rsplit("/", 1)[-1][:-3]
    if m := re.fullmatch(r"Plan_(\w+)_Grenspjeld", n):
        return f"Grenspjeld plan {m[1]}"
    return re.sub(r"(?<=[a-zæøå])(?=[A-ZÆØÅ])", " ", n).replace("_", " ").replace("Energimaalere", "Energimålere").capitalize() if not n.startswith("Plan") else n.replace("_", " ")


def hjembog(spec: dict, an: dict, bilder: dict) -> bytes:
    """The folder of the building under Hjem in the station: its front page, the network, the lists and the floors, each
    where the other buildings have theirs. A bog of its own, for it is pasted in another place than the points."""
    import nabo_bog as nb
    import nabu_px as nx
    import nabu_sentral
    if not bilder.get("Hjemside.px"):
        return b""
    mappe, tre = nx._mappe_for(spec), nb.Tre()
    rot, fil = nb.N("", "b:UnrestrictedFolder"), lambda n: f"file:^{mappe}/{n}"
    topp = tre.h(nb.N(nb.slot(mappe.rsplit("/", 1)[-1]), "b:Folder")).add(nb._pxview("Forside", fil("Hjemside.px")))
    rot.add(topp)
    for navn, visning, m in _HJEM:
        l = sorted((n for n, t in bilder.items() if t is not None and re.fullmatch(m, n)), key=lambda n: ("Innstillinger" in n, [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", n)]))
        if not l:
            continue
        f = tre.h(nb.N(nb.slot(navn), "b:Folder")).add(nb._pxview(visning, fil(l[0])))       # the folder opens the first of them
        for n in l if len(l) > 1 else ():
            f.add(tre.h(nb.N(nb.slot(_hjemnavn(n)), "b:Folder")).add(nb._pxview(visning, fil(n))))
        topp.add(f)
    if nabu_sentral._utefoler(spec, an, None):
        topp.add(tre.h(nb.N("Utetemperatur", "c:NumericWritable")).add(nb.N("facets", "b:Facets", "units=u:celsius;°C;(K);+273.15;|precision=i:1")))
    return nb.pakk(rot)
