"""NABU: the home page and the topology, the way the plants have them.

The home page starts with the building: a picture of it, its name and address, on a card. Under that one table per kind
of system with the few values people look for first, and the name of each row opens its picture. Heating has a row per
main line, not per circuit. The topology is the network with one include per controller, five to a row, the line in the
colour of the protocol, and a legend with the protocols the plant really has.
"""
from __future__ import annotations

import base64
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
    return f"Bygg {pre}" if re.fullmatch(r"[A-ZÆØÅ/]{1,4}", pre) else pre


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
        ut.append([(80, "lnk", (a.nr, nx._lenke(spec, side)), "left"), (200, "txt", (a.x.v.get("betjener") or _bygg_av(a.x.base) or _tavle(a.enhetnavn)), "left"), (70, "val", ut_(a.vifte_til), "right"), (70, "val", ut_(a.vifte_av), "right"),
                   (70, "val", ut_(a.kjol), "right"), (70, "val", ut_(a.gjenvinner), "right"), (70, "val", ut_(a.varme or a.el), "right"),
                   (70, "val", _celle(til.o if til and til.enkel else None), "right"), (70, "val", _celle(a.settpunkt(til)) if til and a.settpunkt(til) else "", "right")])
    return ut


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
            ut.append([(80, "lnk", (x.nr, nx._lenke(spec, sd["side"])), "left"), (200, "txt", ", ".join(t for t in (b, navn) if t), "left"), (70, "val", _celle(f("RT401")), "right"), (70, "val", _celle(f("RT501")), "right")])
    return ut


def side(spec: dict, an: dict, sider: dict):
    """The home page, made when the other pages are there to link to."""
    import nabu_px as nx
    v = spec.get("valg") or {}
    navn, m = _navn(spec), nx._mappe_for(spec)
    b = byggbilde(spec)
    fil = f"file:^{m}/{b[0]}" if b else f"file:^{m}/{BILDE}.jpg"
    adr = str(v.get("adresse") or "")
    lenker = [(n, t) for n, t in (("Romliste/Romoversikt.px", "Romoversikt"), ("Spjeldliste/Spjeldoversikt.px", "Spjeldliste"), ("Tekniske_Signaler/TekniskeSignaler.px", "Tekniske signaler"), ("Energimaalere.px", "Energimålere"), ("Topologi.px", "Topologi")) if n in sider]
    lenker += [(n, n.rsplit("/", 1)[-1][:-3].replace("_", " ")) for n in sider if n.startswith("Planbilder/")][:4]
    kn = "".join(f'<BoundLabel layout="{545 + (i % 3) * 165:.1f},{160 + (i // 3) * 34:.1f},150.0,24.0" text={quoteattr(t)} font="12.0pt Tahoma" foreground="dodgerBlue" halign="left" mouseOver="outline" padding="0.0 5.0">'
                 f'<ValueBinding ord="slot:" hyperlink={quoteattr(nx._lenke(spec, n))} summary="" popupEnabled="false"/></BoundLabel>' for i, (n, t) in enumerate(lenker))
    x0 = 540
    topp = ('<ResponsivePane minWidth="pref"><BorderPane name="content" margin="5.0" padding="0.0" border="0.0 solid null"><CanvasPane name="content" viewSize="1080.0,300.0" halign="left" valign="top">'
            f'<Picture layout="0.0,0.0,530.0,300.0" image={quoteattr(fil)} scale="fitRatio"/>'
            f'<BoundLabel layout="{x0:.1f},60.0,520.0,40.0" text={quoteattr(navn)} font="bold 30.0pt Tahoma" foreground="#404040" halign="left" padding="0.0 5.0"/>'
            + (f'<Label layout="{x0 + 10:.1f},102.0,420.0,20.0" text={quoteattr(adr)} font="12.0pt Tahoma" foreground="#404040" halign="left"/>' if adr else "")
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
    """GR.1A.04 from Skole_GR_1A_04_Blokk_A, 434.001 from Hall_434001_1OU001: the panel, short enough for the icon."""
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
    innh = {}
    for s in an["systemer"]:
        for dev in s["enheter"]:
            if re.fullmatch(r"[1-9]\d\d", s["system"]):
                innh.setdefault(dev, set()).add(s["system"])
    kol, bredde = 5, 150.0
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
            ut.append(f'<PxInclude layout="{x:.1f},{y + 40:.1f},150.0,{h:.1f}" ord="module://{modul}/px/hardware/{f}" variables={quoteattr(var_)}>'
                      f'<String name="{a}" value={quoteattr(_tavle(e["navn"]))}/><String name="{b}" value={quoteattr(", ".join(sorted(innh.get(e["navn"], ()))[:4]))}/></PxInclude>')
        if r + 1 < len(rader):
            ut.append(f'<Line {pen} geom="30.0,{y:.1f} 30.0,{y + h_ + 60:.1f}"/>')
        y += h_ + 60
    brukt = ["nett", "bacnet"] + (["knx"] if any("knx" in str(e.get("navn", "")).lower() for e in enh) else [])
    tegn = "".join(f'<Label layout="840.0,{20 + i * 34:.1f},200.0,20.0" text={quoteattr(FARGE[k][1])} font="bold 12.0pt Tahoma" foreground="#404040" halign="left"/>'
                   f'<Line stroke="{FARGE[k][0]}" pen="3.0" geom="840.0,{42 + i * 34:.1f} 1030.0,{42 + i * 34:.1f}"/>' for i, k in enumerate(brukt))
    xml = _ramme('<FlowPane name="content" align="fill" background="whiteSmoke">\n<ResponsivePane maxWidth="100.0%"><BorderPane name="content" margin="5.0" padding="5.0" border="0.0 solid null" fill="whiteSmoke">'
                 '<BoundLabel name="content" text="Topologi" font="bold 30.0pt Tahoma" foreground="#404040" halign="left" wordWrapEnabled="true" padding="5.0"/></BorderPane></ResponsivePane>\n'
                 f'<ResponsivePane maxWidth="100.0%" forceNewRow="true"><BorderPane name="content" margin="5.0 10.0" padding="0.0" border="1.0 solid null" fill="#f9f9f9"><CanvasPane name="content" viewSize="1060.0,{y + 10:.1f}" halign="left" valign="top" background="#f9f9f9">'
                 + "\n".join(ut) + tegn + "</CanvasPane></BorderPane></ResponsivePane>\n</FlowPane>")
    t = nx.Tegning(1060, int(y + 90), "Topologi")
    t.xml, t.kilde, t.mangler, t.ekstra = xml, "modul:topologi", [], {}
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


def _mapper_vist(xml: str, base: str) -> set[str]:
    """Every folder with a signal on the page."""
    import posixpath
    ut: set[str] = set()
    for o in {m[1] for m in _ORD.findall(re.sub(r'ord="station:\|', 'ord="', xml))} | {nm._dec_var(x) for _, x in _VAR.findall(xml.replace("=s:station$3a$7cslot", "=s:slot"))}:
        o = o.split("|")[0]
        if not o or o == "NA":
            continue
        p = posixpath.normpath(o if o.startswith("/") else base + "/" + o).rsplit("/", 1)[0]
        while p.count("/") > 3 and p not in ut:
            ut.add(p)
            p = p.rsplit("/", 1)[0]
    return ut


def delte(spec: dict, an: dict, sider: dict) -> None:
    """A circuit has no page of its own when the page of its main line shows it. Its folder still gets a Systembilde, the
    page it stands on, so whoever opens the folder in the station or comes from an alarm lands on the right picture."""
    import nabu_modul
    alle = {b for s in an["systemer"] if re.fullmatch(r"[1-9]\d\d", s["system"]) and (b := nabu_modul.system_base(spec, s))}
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
    # a folder of rooms opens the room list, a folder of meters the meters
    igjen = {b: s for s in an["systemer"] if s["system"] != "-" and (b := nabu_modul.system_base(spec, s)) and b not in tatt}
    import nabu_tabell
    rom, maal = sider.get("Romliste/Romoversikt.px"), sider.get("Energimaalere.px")
    for liste in (rom, maal):
        if liste is not None and getattr(liste, "xml", None):
            vist = _mapper_vist(liste.xml, "")
            liste.delt = sorted(b for b in igjen if b not in tatt and b in vist)
            tatt |= set(liste.delt)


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
    for s in an["systemer"]:
        b = nabu_modul.system_base(spec, s) if s["system"] != "-" else None
        if b and b in egne:
            x, e = ((v.get("sys") or {}).get(s["id"]) or {}), (s["enheter"] or [""])[0]
            alle = {"Betjener": x.get("betjener") or _bygg_av(b) or "", "Kapasitet": x.get("kapasitet") or "", "Plassering": enh(e).get("plassering") or "", "Tavle": enh(e).get("tavle") or _tavle(e)}
            spor = {"Betjener", *re.findall(r"%(Betjener|Plassering|Tavle|Kapasitet)%", getattr(egne[b], "xml", None) or "")}          # what this page asks the folder itself for
            ut[b] = {k: t for k, t in alle.items() if k in spor}
    for r in nabu_tabell.rom(spec, an):
        ut.setdefault(r.mappe, {})["Betjener"] = r.navn or ""
    for e in an["enheter"]:
        x = enh(e["navn"])
        ut[nx._enhet_ord(spec, e["navn"])[5:]] = {"Plassering": x.get("plassering") or "", "Tavle": x.get("tavle") or _tavle(e["navn"])}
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
