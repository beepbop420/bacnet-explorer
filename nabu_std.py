"""NABU: system pictures built the way the module's own pages are.

A ventilation picture is a header, one canvas with two ducts and the module's includes along them, then the sections
Betjening (cards), Tidsstyring (the two schedules) and Logger (one trend chart). The includes and their variables are
the ones the module ships (beckhoff/TC2/include/...), so the page opens and works like a hand built one.

Everything here binds to absolute station paths, so the page works wherever it is opened from. A component that has no
folder of its own in the station gets a small drawn box instead of an include, never a broken one.
"""
from __future__ import annotations

import re
from xml.sax.saxutils import quoteattr

import nabu_kilder
import nabu_px as nx


def _modulnavn() -> str:
    """The module's name as stations know it (module://<name>/...), read from the module on this PC."""
    return nabu_kilder.modulnavn()


INC = "beckhoff/TC2/include/"
GUL, BLAA, ROED = "#cea537", "#378bce", "#ce4e37"
TEKST = "#404040"


def har_vifte(s: dict) -> bool:
    """A picture of the unit only makes sense when the unit has a fan to draw."""
    return any(nx._pre(k) == "JV" and not k["ledd"] for k in s["komp"].values())


def _enc(s: str) -> str:
    return nx._esc_var(s)


def _nr(k: dict) -> int:
    t = re.sub(r"\D", "", k.get("tall") or "")
    return int(t) if t else 0


def _side(k: dict) -> str:
    """Supply air numbers start on 4, extract air on 5."""
    return "avtrekk" if (k.get("tall") or "")[:1] == "5" else "tilluft"


def _hoved(s: dict) -> dict[str, list[dict]]:
    """The components of the unit by what they are, in number order."""
    r: dict[str, list[dict]] = {}
    for k in s["komp"].values():
        if k["ledd"] or not re.match(r"^[A-ZÆØÅ]{2}\d+$", k["navn"] or ""):
            continue
        r.setdefault(nx._pre(k), []).append(k)
    for v in r.values():
        v.sort(key=_nr)
    return r


def _pkt_ord(spec: dict, p: dict | None) -> str:
    return nx._ord(spec, p["enhet"], p["sti"], p["slot"]) if p else ""


def _maal(k: dict) -> dict | None:
    return nx._punkt(k, "MV", "PV", "A", "SP") or (k["punkter"][0] if k["punkter"] else None)


def _mappe_ord(spec: dict, k: dict | None) -> str | None:
    """The folder of a component, when the station has one for it and it holds more than one signal."""
    if not k:
        return None
    f = nx._ko_modul(spec, k)
    if f:
        return f
    if len(k["punkter"]) >= 2:
        return nx._komp_ord(spec, k)
    return None


def _sub(s: dict, over: dict, pre: str) -> dict | None:
    """A part kept inside another component's folder: JP and QT inside SB40, LX_AO inside LX40."""
    for k in s["komp"].values():
        if k["ledd"] and k["ledd"][-1] == over["navn"] and k["navn"] == pre:
            return k
    return None


def _punkt_navn(k: dict | None, *navn: str) -> dict | None:
    if not k:
        return None
    for n in navn:
        for p in k["punkter"]:
            if p["slot"].lower() == n.lower() or (p.get("rolle") or "").lower() == n.lower():
                return p
    return None


def _iv(s: dict) -> dict | None:
    for navn in ("IV001", "SYSTEM"):
        for k in s["komp"].values():
            if k["navn"] == navn and not k["ledd"]:
                return k
    return None


def _utetemp(spec: dict, an: dict, s: dict) -> str:
    """The outdoor sensor of the same controller, RT01 in the heating system."""
    dev = (s.get("enheter") or [""])[0]
    for sy in an["systemer"]:
        if sy["system"] not in ("320", "330", "310"):
            continue
        for k in sy["komp"].values():
            if k["navn"] == "RT01" and not k["ledd"]:
                for p in k["punkter"]:
                    if p["enhet"] == dev:
                        return _pkt_ord(spec, p)
    return ""


# --------------------------------------------------------------------------- the diagram
def _legg_til(t, spec: dict, s: dict, k: dict, x: int, y: int, fil: str, w: int, h: int, vars_: dict, navn: str = "", **kw):
    t.inkl(x, y, w, h, INC + fil, vars_, navn or k["navn"], **kw)


def _liten(t, spec: dict, k: dict, x: int, y: int) -> None:
    """A component the module cannot draw here: its name and its value in a small box."""
    p = _maal(k)
    t.boks(x, y + 10, 70, 56, c="#a0a0a0", stiplet=False)
    t.tekst(x, y + 12, 70, 18, k["navn"], 10, fet=True, hal="center")
    if p:
        t.verdi(x, y + 34, 70, 20, _pkt_ord(spec, p), 11, hal="center")


def _sensor(t, spec: dict, k: dict, x: int, y: int, sp: str = "") -> None:
    p = _maal(k)
    if not p:
        return
    ord_ = _pkt_ord(spec, p)
    if p["art"] == "bool":
        t.inkl(x, y, 60, 90, INC + "digital/inc_O.px", {"slotPath": ord_}, k["navn"])
    else:
        t.inkl(x, y, 60, 90, INC + "sensor/inc_O.px", {"slotPath": ord_, "slotPathSp": sp}, k["navn"])


def _filter(t, spec: dict, k: dict, x: int, y: int) -> None:
    p = _maal(k)
    if p:
        t.inkl(x, y, 90, 90, INC + "sensor/inc_delta_hori_airfilter_up.px", {"slotPath": _pkt_ord(spec, p)}, k["navn"], lokal=True)


def _er_filter(k: dict) -> bool:
    p = _maal(k)
    return bool(p and p["art"] == "bool")


def _vifte(t, spec: dict, s: dict, k: dict, x: int, y: int, retning: str) -> None:
    f = _mappe_ord(spec, k)
    if f:
        t.inkl(x, y, 90, 100, INC + f"fan/inc_{retning}.px", {"slotPath": f, "slotPathXS": ""}, k["navn"])
    else:
        _liten(t, spec, k, x, y)


def _veksler(t, spec: dict, s: dict, k: dict, x: int) -> None:
    f = _mappe_ord(spec, k)
    if not f:
        _liten(t, spec, k, x, 300)
        return
    ao = _punkt_navn(_sub(s, k, "LX"), "AO") or _punkt_navn(k, "AO", "LX_AO")
    kv = _punkt_navn(k, "Virkningsgrad")
    t.inkl(x, 160, 120, 330, INC + "coil/inc_vgv_rot.px",
           {"slotPath": f, "slotPathC": _pkt_ord(spec, ao) or nx._ingen(f), "slotPathKV": _pkt_ord(spec, kv) or nx._ingen(f)}, k["navn"])


def _batteri(t, spec: dict, s: dict, k: dict, by: dict, x: int, ydukt: int) -> list[str]:
    """A heating or cooling coil with its valve, pump, frost thermostat and the two water temperatures."""
    f = _mappe_ord(spec, k)
    sb = _under_sb(s, k)
    if not sb and not f:
        _liten(t, spec, k, x, ydukt - 60)
        return []
    n = _nr(k)
    a = n + 1
    rt4, rt5 = by.get(f"RT{a}"), by.get(f"RT{a + 10}")
    sbf = nx._komp_ord(spec, sb) if sb else None
    jp = _sub(s, sb, "JP") if sb else None
    qt = _sub(s, sb, "QT") if sb else None
    sb5 = by.get(f"SB{n + 10}")
    kjol = nx._pre(k) == "LK"
    pumpe = "3v" if jp else "2v"
    fil = f"coil/inc_{'kb' if kjol else 'vb'}_{pumpe}.px"
    v = {"slotJP4": (sbf or "") if jp else "", "slotJP5": "", "slotQT": _pkt_ord(spec, _maal(qt)) if qt else "",
         "slotRT4": _pkt_ord(spec, _maal(rt4)) if rt4 else "", "slotRT5": _pkt_ord(spec, _maal(rt5)) if rt5 else "",
         "slotSB4": sbf or "", "slotSB5": (nx._komp_ord(spec, sb5) or "") if sb5 else ""}
    tekst = {"RT4": rt4["navn"] if rt4 else "", "RT5": rt5["navn"] if rt5 else "", "QT": f"QT{n}1" if qt else "",
             "SB4": sb["navn"] if sb else "", "SB5": sb5["navn"] if sb5 else "", "JP4": f"JP{n}" if jp else "", "JP5": "", "LV": k["navn"]}
    t.inkl(x, ydukt - 60, 160, 250, INC + fil, v, k["navn"], tekster=tekst)
    return [x_["navn"] for x_ in (rt4, rt5, sb, sb5) if x_]


def _under_sb(s: dict, k: dict) -> dict | None:
    """The valve of a coil: the SB with the same number, or the next one up."""
    n = _nr(k)
    for kk in s["komp"].values():
        if nx._pre(kk) == "SB" and not kk["ledd"] and _nr(kk) in (n, n + 0):
            return kk
    return None


def diagram(spec: dict, an: dict, s: dict) -> tuple:
    """The canvas of a ventilation unit. Returns (drawing, the components it draws)."""
    h = _hoved(s)
    by = {k["navn"]: k for ks in h.values() for k in ks}
    brukt: set[str] = set()
    jv = h.get("JV", [])
    til_v = [k for k in jv if _side(k) == "tilluft"]
    avt_v = [k for k in jv if _side(k) == "avtrekk"]
    lx = (h.get("LX") or [None])[0]
    spj = [k for k in h.get("SK", []) if len(k["punkter"]) <= 2]       # the duct dampers, not the room dampers
    rt = h.get("RT", [])
    rp = h.get("RP", [])
    ry = h.get("RY", [])
    coils = h.get("LV", []) + h.get("LK", [])
    # a coil has no signals of its own: it shows as the valve with the same number, SB40 is the coil LV40
    har = {_nr(k) for k in coils}
    for sb in h.get("SB", []):
        n = _nr(sb)
        if n >= 40 and (sb.get("tall") or "")[:1] == "4" and n not in har and len(sb["punkter"]) >= 2:
            coils.append({"navn": f"LV{sb['tall']}", "tall": sb["tall"], "ledd": [], "type": "batteri", "punkter": [], "virt": True})
            har.add(n)
    til_rt = [k for k in rt if _side(k) == "tilluft"]
    avt_rt = [k for k in rt if _side(k) == "avtrekk"]
    til_rp = [k for k in rp if _side(k) == "tilluft"]
    avt_rp = [k for k in rp if _side(k) == "avtrekk"]

    ekstra = max(0, len(coils) - 1)
    bredde = 1300 + ekstra * 180
    ut_y, inn_y = 200, 450          # extract above, supply below
    t = nx.Tegning(bredde, 650, f"Ventilasjon {s['id']}")
    x_slutt = bredde - 180          # the right hand end, where the sensors after the fan sit

    # --- the ducts
    xl = 440 if lx else (570 if coils else bredde - 120)
    t.ror(70, ut_y, bredde - 120, ut_y, GUL)
    t.ror(xl, inn_y, 70, inn_y, BLAA)
    if xl < bredde - 120:
        t.ror(xl, inn_y, bredde - 120, inn_y, ROED)
    t.bilde(40, ut_y - 9.5, 20, 20, "arrow/filled_left_yellow.svg", "ventLines")
    t.bilde(40, inn_y - 9.5, 20, 20, "arrow/filled_right_blue.svg", "ventLines")
    t.bilde(bredde - 110, ut_y - 9.5, 20, 20, "arrow/filled_left_yellow.svg", "ventLines")
    t.bilde(bredde - 110, inn_y - 9.5, 20, 20, "arrow/filled_right_red.svg", "ventLines")

    # --- the unit's own parts
    if lx:
        _veksler(t, spec, s, lx, 350); brukt.add(lx["navn"])
    # supply air, left to right
    filtre = [k for k in til_rp if _er_filter(k)]
    trykk = [k for k in til_rp if not _er_filter(k)]
    t_inn = til_rt[0] if til_rt else None
    t_ut = til_rt[-1] if len(til_rt) > 1 else None
    mid = [k for k in til_rt[1:-1]]
    if t_inn:
        _sensor(t, spec, t_inn, 70, inn_y - 100); brukt.add(t_inn["navn"])
    for i, k in enumerate(spj):
        if _side(k) == "tilluft":
            _spjeld(t, spec, k, 130, inn_y - 90); brukt.add(k["navn"]); break
    if filtre:
        _filter(t, spec, filtre[0], 225, inn_y - 100); brukt.add(filtre[0]["navn"])
        t.symbol(245, inn_y - 40, 50, 80, "filter/air_horizontal.svg")
    x = 570
    for i, k in enumerate(coils):
        if _side(k) == "avtrekk":
            continue
        brukt.add(k["navn"])
        for n_ in _batteri(t, spec, s, k, by, x, inn_y + 0):
            brukt.add(n_)
        x += 180
    if mid:
        _sensor(t, spec, mid[0], 490, inn_y - 100); brukt.add(mid[0]["navn"])
    for k in til_v[:1]:
        _vifte(t, spec, s, k, x + 20 if coils else 750, inn_y - 70, "H"); brukt.add(k["navn"])
    for i, k in enumerate(ry):
        _sensor(t, spec, k, x_slutt - 120 - i * 60, inn_y - 100); brukt.add(k["navn"])
    for i, k in enumerate(trykk[:1]):
        sp = _pkt_ord(spec, _punkt_navn(til_v[0], "SpAkt")) if til_v else ""
        _sensor(t, spec, k, x_slutt - 60, inn_y - 100, sp); brukt.add(k["navn"])
    if t_ut:
        _sensor(t, spec, t_ut, x_slutt, inn_y - 100); brukt.add(t_ut["navn"])
    # extract air, right to left
    t_inn_a = avt_rt[0] if avt_rt else None
    t_ut_a = avt_rt[-1] if len(avt_rt) > 1 else None
    filtre_a = [k for k in avt_rp if _er_filter(k)]
    trykk_a = [k for k in avt_rp if not _er_filter(k)]
    if t_inn_a:
        _sensor(t, spec, t_inn_a, 70, ut_y - 100); brukt.add(t_inn_a["navn"])
    for k in spj:
        if _side(k) == "avtrekk":
            _spjeld(t, spec, k, 130, ut_y - 90); brukt.add(k["navn"]); break
    for k in avt_v[:1]:
        _vifte(t, spec, s, k, 225, ut_y - 70, "V"); brukt.add(k["navn"])
    if filtre_a:
        _filter(t, spec, filtre_a[0], 575, ut_y - 100); brukt.add(filtre_a[0]["navn"])
        t.symbol(595, ut_y - 40, 50, 80, "filter/air_horizontal.svg")
    for k in trykk_a[:1]:
        sp = _pkt_ord(spec, _punkt_navn(avt_v[0], "SpAkt")) if avt_v else ""
        _sensor(t, spec, k, x_slutt - 60, ut_y - 100, sp); brukt.add(k["navn"])
    if t_ut_a:
        sp = _pkt_ord(spec, _punkt_navn(_iv(s), "SpAvtrekk"))
        _sensor(t, spec, t_ut_a, x_slutt, ut_y - 100, sp); brukt.add(t_ut_a["navn"])
    # outdoor sensor in the corner
    ute = _utetemp(spec, an, s)
    if ute:
        t.inkl(0, 0, 100, 60, INC + "sensor/inc_vegg_H.px", {"slotPath": ute, "slotPathSp": ""}, "RT01")
    # what is left: shown below the ducts so nothing disappears
    rest = [k for k in (h.get("RT", []) + h.get("RP", []) + h.get("RY", []) + h.get("SK", []) + h.get("QD", [])) if k["navn"] not in brukt]
    for i, k in enumerate(rest[:14]):
        _liten(t, spec, k, 80 + i * 90, 540)
    return t, brukt


def _spjeld(t, spec: dict, k: dict, x: int, y: int) -> None:
    p = _maal(k)
    if not p:
        return
    o = _pkt_ord(spec, p)
    t.inkl(x, y, 60, 130, INC + "damper/duct/inc_hori_O.px", {"slotPath": o, "slotPathTilb": o}, k["navn"])


# --------------------------------------------------------------------------- the page around it
def _a(**kw) -> str:
    return " ".join(f"{k.replace('_', '')}={quoteattr(str(v))}" for k, v in kw.items())


def _lbl(x, y, w, h, tekst, font="12.0pt Tahoma", c=TEKST) -> str:
    return f'<Label layout="{x:.1f},{y:.1f},{w:.1f},{h:.1f}" text={quoteattr(tekst)} font="{font}" foreground="{c}" halign="left"/>'


def _bound(x, y, w, h, ord_: str, c=TEKST) -> str:
    return (f'<BoundLabel layout="{x:.1f},{y:.1f},{w:.1f},{h:.1f}" font="12.0pt Tahoma" foreground="{c}" wordWrapEnabled="true" padding="0.0 5.0 0.0 8.0">'
            f'<BoundLabelBinding ord={quoteattr(ord_)} popupEnabled="false" statusEffect="none"><ObjectToString name="text" format="%out.value%"/></BoundLabelBinding></BoundLabel>')


def _verdi_inc(x, y, ord_: str, fil: str = "other/inc_value_sp_80.px", view: str = "") -> str:
    v = f"slotPath=s:{_enc(ord_)}" + (f"|slotPathView=s:{_enc(view)}" if view else "")
    return f'<PxInclude layout="{x:.1f},{y:.1f},80.0,20.0" ord="module://{_modulnavn()}/px/{INC}{fil}" variables={quoteattr(v)}/>'


class Kort:
    """One card under Betjening: an icon, a title and rows of a label and a value."""

    def __init__(self, tittel: str, ikon: str):
        self.tittel, self.ikon, self.rader, self.y = tittel, ikon, [], 50

    def gruppe(self, tekst: str) -> None:
        self.rader.append(_lbl(30, self.y, 200, 20, tekst)); self.y += 20

    def verdi(self, tekst: str, ord_: str, fil: str = "other/inc_value_sp_80.px", view: str = "", x: int = 150) -> None:
        if not ord_:
            return
        self.rader.append(_lbl(40, self.y, x - 45, 20, "○ " + tekst))
        self.rader.append(_verdi_inc(x, self.y, ord_, fil, view)); self.y += 20

    def tekstrad(self, tekst: str, ord_: str, c: str = "dodgerBlue", x: int = 150) -> None:
        if not ord_:
            return
        self.rader.append(_lbl(40, self.y, x - 45, 20, "○ " + tekst))
        self.rader.append(_bound(x, self.y, 120, 20, ord_, c)); self.y += 20

    def knapp(self, tekst: str, ord_: str, x: int = 150) -> None:
        if not ord_:
            return
        self.rader.append(_lbl(40, self.y, x - 45, 20, "○ " + tekst))
        self.rader.append(f'<ImageButton layout="{x:.1f},{self.y:.1f},120.0,20.0" styleClasses="toolbar" font="12.0pt Tahoma" foreground="darkOrange" textToIconAlign="center" buttonStyle="toolBar">'
                          f'<ActionBinding ord={quoteattr(ord_ + "/set")} widgetEvent="actionPerformed"/>'
                          f'<ValueBinding ord={quoteattr(ord_)} popupEnabled="false"><ObjectToString name="text" format="%out.value%"/></ValueBinding></ImageButton>')
        self.y += 20

    def tom(self) -> bool:
        return not self.rader

    def xml(self) -> str:
        hode = (f'<WebWidget layout="0.0,0.0,10.0,10.0" js="file:^web/scripts/shadowFloatingCard.js" preferredSize="0.0,0.0"><Boolean name="enabled" f="3" value="true"/></WebWidget>\n'
                f'{_lbl(60, 20, 240, 30, self.tittel, "bold 14.0pt Tahoma")}\n'
                f'<Picture layout="30.0,20.0,30.0,30.0" image="module://{_modulnavn()}/icons/24/{self.ikon}" scale="fitRatio"/>')
        kropp = "\n".join(self.rader)
        return ('<ResponsivePane minWidth="pref"><BorderPane name="content" margin="5.0 5.0 5.0 15.0" padding="0.0" border="1.0 solid null">'
                f'<CanvasPane name="content" viewSize="350.0,{max(250, self.y + 20)}.0">\n{hode}\n{kropp}\n</CanvasPane></BorderPane></ResponsivePane>')


def _kort(spec: dict, an: dict, s: dict, h: dict) -> list[Kort]:
    iv = _iv(s)
    ivf = nx._komp_ord(spec, iv) if iv else None
    po = lambda *n: _pkt_ord(spec, _punkt_navn(iv, *n)) if iv else ""
    kort: list[Kort] = []
    # Drift
    k = Kort("Drift", "hvac/mode_off_on.svg")
    k.gruppe("Drift")
    k.knapp("SD-vender", po("SysVenderSD"))
    k.tekstrad("Tavlevender", po("SysTavle"))
    os_ = next((kk for kk in s["komp"].values() if kk["navn"] == "OS01" and not kk["ledd"]), None)
    k.tekstrad("Brannvender", _pkt_ord(spec, _punkt_navn(os_, "AM")))
    k.tekstrad("Systemfeil", po("Systemfeil"), TEKST)
    k.tekstrad("Overtidstablå", _pkt_ord(spec, _punkt_navn(next((kk for kk in s["komp"].values() if kk["navn"] == "DI8001" and not kk["ledd"]), None), "Time")), TEKST)
    if not k.tom():
        kort.append(k)
    # Temperatur
    k = Kort("Temperatur", "ui/thermostat.svg")
    ut = next((kk for kk in s["komp"].values() if kk["navn"] == "Utekomp" and kk["ledd"][:1] == [iv["navn"] if iv else ""]), None)
    akt = None
    for kk in s["komp"].values():
        if kk["navn"] == "X" and "Utekomp" in kk["ledd"]:
            akt = _punkt_navn(kk, "Akt")
    if akt and ivf:
        k.gruppe("Utekomp. tilluft")
        k.verdi("Utekompensering", _pkt_ord(spec, akt), "other/inc_value_sp_utek_80.px", ivf + "|view:UtekompKurve")
    if po("SpAvtrekk") or po("SpMax") or po("SpMin"):
        k.gruppe("Avtrekksregulering")
        k.verdi("Ønsket avtrekk", po("SpAvtrekk")); k.verdi("Maksimum tilluft", po("SpMax")); k.verdi("Minimum tilluft", po("SpMin"))
    if po("SpFast"):
        k.gruppe("Fast tilluftsregulering"); k.verdi("Ønsket settpunkt", po("SpFast"))
    if not k.tom():
        kort.append(k)
    # Vifteregulering
    k = Kort("Vifteregulering", "hvac/airwave.svg")
    for vk, navn in ((next(iter([x for x in h.get("JV", []) if _side(x) == "tilluft"]), None), "Tilluftvifte"),
                     (next(iter([x for x in h.get("JV", []) if _side(x) == "avtrekk"]), None), "Avtrekksvifte")):
        if not vk:
            continue
        hoy, lav, akt_ = (_pkt_ord(spec, _punkt_navn(vk, n)) for n in ("SpHoy", "SpLav", "SpAkt"))
        if hoy or lav or akt_:
            k.gruppe(navn)
            k.verdi("Høy", hoy, x=120); k.verdi("Lav", lav, x=120)
            k.verdi("Aktuell SP.", akt_, "other/inc_value_spk_80.px", akt_, x=120)
    if not k.tom():
        kort.append(k)
    # Gjenvinning
    k = Kort("Gjenvinningsfunksjoner", "hvac/energy_savings_leaf.svg")
    nk = {n: _pkt_ord(spec, _punkt_navn(next((kk for kk in s["komp"].values() if kk["navn"] == "NK" and kk["ledd"][:1] == [iv["navn"] if iv else ""]), None), n)) for n in ("start", "NK1", "NK2")}
    if any(nk.values()):
        k.gruppe("Kjølegjenvinning")
        k.verdi("Start", nk["start"]); k.verdi("Diff. mot rom/ute", nk["NK1"]); k.verdi("Stopp hysterese", nk["NK2"])
        kort.append(k)
    return kort


def _ur(navn: str, enhet_ord: str) -> str:
    o = f"{enhet_ord}/schedules/{navn}"      # a direct link is the easiest and safest way to bind a schedule
    return ('<ResponsivePane maxWidth="1000.0" minWidth="pref"><BorderPane name="content" margin="0.0 5.0 5.0 15.0" padding="20.0 10.0 0.0 10.0" fill="whiteSmoke">'
            f'<BoundLabel name="label" text={quoteattr(navn.split(" |")[0])} font="bold 14.0pt Tahoma" foreground="darkOrange" background="whiteSmoke" halign="left" valign="bottom" mouseOver="outline" padding="5.0 5.0 0.0 5.0">'
            f'<PopupBinding ord={quoteattr(o)}/><ToolTipBinding ord={quoteattr(o)} toolTip="Trykk her for å endre tidsplanen"/></BoundLabel>'
            f'<CurrentDaySummary name="content" foreground="#aaaaaa" background="white" backgroundText="#404040" hyperlinkActive="false"><WbViewBinding ord={quoteattr(o)}/></CurrentDaySummary>'
            '</BorderPane></ResponsivePane>')


def _overskrift(tekst: str) -> str:
    return ('<ResponsivePane maxWidth="100.0%" forceNewRow="true"><BorderPane name="content" margin="5.0 5.0 5.0 10.0" padding="5.0" border="1.0 solid null" fill="#eeeeee">'
            f'<BoundLabel name="content" text={quoteattr(tekst)} font="bold 20.0pt Tahoma" foreground="#404040" halign="left" wordWrapEnabled="true" padding="5.0"/></BorderPane></ResponsivePane>')


def _logger(spec: dict, s: dict, h: dict) -> str:
    punkt = [k for k in h.get("RT", []) if _maal(k)]
    punkt = [k for k in punkt if _maal(k)["art"] != "bool"][:6]
    if not punkt:
        return ""
    bind = "".join(f'<WbViewBinding ord={quoteattr(_pkt_ord(spec, _maal(k)))}/>' for k in punkt)
    return (_overskrift("Logger - Predefinert") +
            '<ResponsivePane maxWidth="100.0%" minWidth="20.0%"><BorderPane name="content" margin="10.0" padding="0.0" border="1.0 solid null">'
            '<WebWidget name="content" js="view:webChart:ChartWidget" preferredSize="300.0,500.0"><Boolean name="enabled" f="3" value="true"/>'
            '<Ord name="defaultOptions" f="3" value="file:^charts/defaultOptions.chart"/><String name="title" f="3" value="Temperaturer"/>'
            '<String name="dashboardChartData" f="rh3" value=""/><DisplayVisibility name="titleVisibility" f="3" value="responsive"/>'
            '<DisplayVisibility name="legendVisibility" f="3" value="responsive"/><TimeZone name="TimeZone" f="3" value="NULL;0;0;null;null"/>'
            f'<Double name="hideHeaderWidth" f="3" value="300.0"/>{bind}</WebWidget></BorderPane></ResponsivePane>')


def side_vent(spec: dict, an: dict, s: dict):
    t = _fra_mal(spec, an, s)
    if t is not None:
        return t
    t, brukt = diagram(spec, an, s)
    h = _hoved(s)
    p0 = next((p for k in s["komp"].values() for p in k["punkter"]), None)
    enhet_ord = nx._enhet_ord(spec, p0["enhet"]) if p0 else "slot:/"
    nr = s["id"].split(" ")[0]
    dev = s.get("dev") or ""
    tittel = f"{nr} | Ventilasjonsaggregat" + (f" {dev}" if dev else "")
    lenke_hjem = nx._lenke(spec, "Hjemside.px")
    lenke_tekn = nx._lenke(spec, nx._teknisk_navn(s))
    kort = "".join(k.xml() for k in _kort(spec, an, s, h))
    ur = _ur(f"Drifts UR | {nr}", enhet_ord) + _ur(f"Hastighets UR | {nr}", enhet_ord)
    topp = (f'<BorderPane name="content" margin="5.0" padding="5.0" border="0.0 solid null" fill="whiteSmoke"><CanvasPane name="content" viewSize="1300.0,80.0" halign="left" background="#f9f9f9">'
            f'<BoundLabel layout="0.0,0.0,1300.0,50.0" text={quoteattr(tittel)} font="bold 30.0pt Tahoma" foreground="#404040" halign="left" wordWrapEnabled="true" padding="0.0 0.0 0.0 10.0"/>'
            f'<Label layout="10.0,50.0,300.0,24.0" text="Hjemside" font="12.0pt Tahoma" foreground="dodgerBlue" halign="left">'
            f'<ValueBinding ord="slot:" hyperlink={quoteattr(lenke_hjem)} summary="" popupEnabled="false"/></Label>'
            f'<BoundLabel layout="940.0,0.0,360.0,50.0" font="12.0pt Tahoma" foreground="silver" halign="right" wordWrapEnabled="true" mouseOver="outline" padding="0.0 10.0 0.0 0.0">'
            f'<BoundLabelBinding ord={quoteattr(enhet_ord)} summary="HEI" statusEffect="none"><ObjectToString name="text" format="Integrert automatikk fra %device.config.deviceObject.vendorName% %config.deviceObject.modelName%\\nBACnet TCP/IP integrasjon"/></BoundLabelBinding>'
            f'<PopupBinding ord={quoteattr(enhet_ord)}/></BoundLabel>'
            '</CanvasPane></BorderPane>')
    # the diagram canvas: the shapes and includes written by the shared emitter
    felt = "\n".join(nx._elementer(t))
    skjema = (f'<ResponsivePane maxWidth="100.0%"><BorderPane name="content" margin="5.0" padding="5.0" border="0.0 solid null" fill="whiteSmoke"><ScrollPane name="content">'
              f'<CanvasPane name="content" viewSize="{t.w:.1f},{t.h:.1f}" halign="left" valign="top" background="#f9f9f9">\n{felt}\n</CanvasPane></ScrollPane></BorderPane></ResponsivePane>')
    betj = (_overskrift("Betjening") + kort) if kort else ""
    tid = (_overskrift("Tidsstyring") + ur)
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n'
           f'<!-- NABU: {nx.nb.xml(t.navn)}. Bygget på modulens include (beckhoff/TC2). -->\n'
           '<px version="1.0" media="hx:HxPxMedia">\n<import>\n' + "".join(f'  <module name="{m}"/>\n' for m in ("baja", "bajaui", "bajaux", "converters", "gx", "kitPx", "schedule", "vykonPro", "workbench")) +
           '</import>\n<layers>\n  <layer name="ventLines" status="normal"/>\n</layers>\n<content>\n'
           '<ScrollPane viewportBackground="whiteSmoke" borderPolicy="asNeeded">\n<BorderPane name="content" margin="5.0" padding="0.0">\n<FlowPane name="content" align="fill" background="whiteSmoke">\n'
           f'<ResponsivePane maxWidth="100.0%">{topp}</ResponsivePane>\n{skjema}\n{betj}\n{tid}\n{_logger(spec, s, h)}\n'
           '</FlowPane>\n</BorderPane>\n</ScrollPane>\n</content>\n</px>\n')
    t.xml = xml
    return t


# --------------------------------------------------------------------------- heating and cooling distribution
VARME_TUR, VARME_RET = "orangeRed", "salmon"
KJOL_TUR, KJOL_RET = "#3a8fd6", "#9fd0f2"


def _tr(k: dict) -> tuple[str, str]:
    """(supply colour, return colour): cooling circuits are blue, the rest red."""
    return (KJOL_TUR, KJOL_RET) if (k.get("system") in ("370", "371", "372")) else (VARME_TUR, VARME_RET)


def _pumpe_var(spec: dict, k: dict, f: str) -> dict:
    """Both generations of the pump includes: slotPath/slotPathXS, and Drift/Feil/Gn/Start."""
    o = lambda *n: _pkt_ord(spec, _punkt_navn(k, *n))
    return {"slotPath": f, "slotPathXS": "", "slotPathDrift": o("Drift", "Start"), "slotPathFeil": o("Feil"),
            "slotPathGn": o("Auto", "KMD"), "slotPathStart": o("Start")}


def side_varme(spec: dict, an: dict, s: dict):
    """Rails along the bottom, supply above return, each circuit rising from them with its sensors, pump and valve as the
    module's includes, the way the heat distribution pages of a plant are drawn."""
    valg = spec.get("valg") or {}
    kurser = s["kurser"]
    tilordning = valg.get("kursStokk") or {}
    navnkurs = valg.get("kursNavn") or {}
    stokker = valg.get("stokker") or [{"id": "S1", "navn": "Hovedstokk"}]
    ider = [x["id"] for x in stokker]
    bander: dict[str, list] = {i: [] for i in ider}
    for k in kurser:
        st = tilordning.get(f"{s['id']}|{k['id']}") or ider[0]
        bander.setdefault(st if st in bander else ider[0], []).append(k)
    maks = max([len(b) for b in bander.values()] + [1])
    bredde = max(1550, 260 + maks * 220)
    bh = 700
    nb_ = max(1, len([b for b in bander.values() if b]))
    t = nx.Tegning(bredde, 140 + nb_ * bh, f"{s['id']} {s['navn']}")
    t.tekst(30, 20, bredde - 400, 50, f"{s['id'].split(' ')[0]} - {s['navn']}", 28, fet=True)
    t.tekst(bredde - 330, 30, 300, 24, "Tekniske signaler", 12, c="dodgerBlue", hal="right", lenke=nx._lenke(spec, nx._teknisk_navn(s)))
    t.tekst(bredde - 330, 56, 300, 24, "Hjemside", 12, c="dodgerBlue", hal="right", lenke=nx._lenke(spec, "Hjemside.px"))
    tur, ret = _tr(s)
    rekke = 0
    for st in stokker:
        liste = bander.get(st["id"], [])
        if not liste:
            continue
        y0 = 90 + rekke * bh
        rekke += 1
        ytur, yret = y0 + 460, y0 + 530
        x1 = 100 + len(liste) * 220 + 120
        t.f.append({"t": "line", "x1": 40, "y1": ytur, "x2": x1, "y2": ytur, "c": tur, "w": 3.0, "st": False})
        t.f.append({"t": "line", "x1": 40, "y1": yret, "x2": x1, "y2": yret, "c": ret, "w": 3.0, "st": False})
        t.bilde(40, ytur - 10, 20, 20, "arrow/simple_right_black.svg")
        t.bilde(40, yret - 10, 20, 20, "arrow/simple_left_black.svg")
        t.tekst(60, yret + 30, 400, 26, st["navn"], 13, fet=True)
        for i, kurs in enumerate(liste):
            xs = 140 + i * 220                 # supply riser, the return riser is 70 further right
            xr = xs + 70
            ytopp = y0 + 90
            t.f.append({"t": "line", "x1": xs, "y1": ytopp, "x2": xs, "y2": ytur, "c": tur, "w": 3.0, "st": False})
            t.f.append({"t": "line", "x1": xr, "y1": yret - 10, "x2": xr, "y2": ytopp, "c": ret, "w": 3.0, "st": False})
            t.f.append({"t": "line", "x1": xr, "y1": yret - 60, "x2": xr, "y2": yret, "c": ret, "w": 3.0, "st": False})
            t.bilde(xs - 10, ytopp - 15, 20, 20, "arrow/simple_up_black.svg")
            t.bilde(xr - 10, ytopp - 15, 20, 20, "arrow/simple_down_black.svg")
            navn = navnkurs.get(f"{s['id']}|{kurs['id']}") or kurs["navn"]
            t.tekst(xs - 100, y0 + 10, 270, 20, f"{s['id'].split(' ')[0].split('.')[0]}.{kurs['id'].split(':')[-1]}", 12, fet=True, hal="center")
            t.tekst(xs - 100, y0 + 30, 270, 30, navn, 12, hal="center")
            kompene = sorted((s["komp"][n] for n in kurs["komp"] if n in s["komp"]), key=lambda q: q["tall"])
            pumper = [k for k in kompene if k["type"] == "pumpe"]
            ventiler = [k for k in kompene if k["type"] == "ventil"]
            foler = [k for k in kompene if k["type"] == "foler"]
            for k in pumper[:1]:
                f = _mappe_ord(spec, k)
                if f:
                    t.inkl(xs - 70, y0 + 230, 90, 60, INC + "pump/inc_O_V.px", _pumpe_var(spec, k, f), k["navn"])
                else:
                    _liten(t, spec, k, xs - 70, y0 + 220)
            for k in ventiler[:1]:
                f = _mappe_ord(spec, k)
                if f:
                    t.inkl(xr - 20, y0 + 380, 90, 60, INC + "valve/inc_2_V_H.px", {"slotPath": f, "slotPathGn": _pkt_ord(spec, _punkt_navn(k, "AO", "MV", "C")) or f}, k["navn"])
                else:
                    _liten(t, spec, k, xr - 20, y0 + 370)
            for k in foler:
                p = _maal(k)
                if not p:
                    continue
                supply = (k["tall"] or "")[:1] in ("4", "3", "2", "1")
                o = _pkt_ord(spec, p)
                if supply:
                    t.inkl(xs - 90, ytopp, 90, 60, INC + "sensor/inc_V.px", {"slotPath": o, "slotPathSp": ""}, k["navn"])
                else:
                    t.inkl(xr, ytopp, 90, 60, INC + "sensor/inc_H.px", {"slotPath": o, "slotPathSp": ""}, k["navn"])
                if len(foler) > 2:
                    break
    return t


# --------------------------------------------------------------------------- the home page
# Built like the home pages of the plants: the building at the top, then a section per kind of system, one table row per
# system or circuit with its main values, the name of each row a link to its picture. Closing with the weather widget.
def _rad_celler(x_slutt: int, celler: list[tuple]) -> tuple[list[str], int]:
    """celler: (width, kind, content, halign). kind 'txt' for a label, 'val' for a value bound to an ord, 'lnk' for a link."""
    ut: list[str] = []
    x = 0
    for bredde, art, innh, ha in celler:
        if art in ("val", "sp") and innh:                    # a number under its heading, the setpoint in blue as on the user's own page
            ut.append(_bound(x, 0, bredde, 20, innh, "dodgerBlue" if art == "sp" else TEKST).replace('padding="0.0 5.0 0.0 8.0"', f'halign="{ha}" padding="0.0 5.0"'))
        elif art == "lnk":
            tekst, lenke = innh
            ut.append(f'<BoundLabel layout="{x:.1f},0.0,{bredde:.1f},20.0" text={quoteattr(tekst)} font="12.0pt Tahoma" foreground="dodgerBlue" halign="left" mouseOver="outline" padding="0.0 5.0">'
                      + (f'<ValueBinding ord="slot:" hyperlink={quoteattr(lenke)} summary="" popupEnabled="false"/>' if lenke else "") + '</BoundLabel>')
        elif art == "txt":
            ut.append(f'<BoundLabel layout="{x:.1f},0.0,{bredde:.1f},20.0" text={quoteattr(innh)} font="12.0pt Tahoma" foreground="#404040" halign="{ha}" padding="0.0 5.0"/>')
        elif art == "hode":
            ut.append(f'<BoundLabel layout="{x:.1f},0.0,{bredde:.1f},20.0" text={quoteattr(innh)} font="bold 12.0pt Tahoma" foreground="#404040" halign="{ha}" padding="0.0 5.0"/>')
        if x:
            ut.append(f'<Line stroke="silver" geom="{x:.1f},24.0 {x:.1f},0.0"/>')
        x += bredde
    ut.append(f'<Line stroke="silver" geom="{x:.1f},21.0 0.0,21.0"/>')
    return ut, x


def _rad(celler: list[tuple]) -> str:
    inn, b = _rad_celler(0, celler)
    return (f'<CanvasPane viewSize="{b:.1f},22.0" halign="left" valign="top" background="whiteSmoke">' + "".join(inn) + '</CanvasPane>')


def _tabell(overskrift: list[tuple], rader: list[list[tuple]]) -> str:
    if not rader:
        return ""
    # a column no row has anything in is not there: no KB in a plant without cooling
    med = [i for i in range(len(overskrift)) if i < 2 or any(i >= len(r) or r[i][2] for r in rader)]
    overskrift, rader = [overskrift[i] for i in med], [[r[i] for i in med if i < len(r)] for r in rader]
    kropp = _rad(overskrift) + "".join(_rad(r) for r in rader)
    return ('<ResponsivePane minWidth="pref" forceNewRow="true"><BorderPane name="content" margin="5.0 5.0 5.0 10.0" padding="5.0" border="1.0 solid #949494">'
            f'<GridPane name="content" columnCount="1" halign="left" rowGap="0.0">{kropp}</GridPane></BorderPane></ResponsivePane>')


def _lenke_for(spec: dict, s: dict) -> str:
    sd = nx._side_for(spec, s)
    if sd:
        return nx._lenke(spec, sd)
    g = nx._gap_navn(s)
    return nx._lenke(spec, g)


def _vent_rad(spec: dict, s: dict) -> list[tuple]:
    h = _hoved(s)
    jv = h.get("JV", [])
    til = next((k for k in jv if _side(k) == "tilluft"), None)
    avt = next((k for k in jv if _side(k) == "avtrekk"), None)
    po = lambda k: _pkt_ord(spec, _maal(k)) if k else ""
    kb = (h.get("LK") or [None])[0]
    vgv = (h.get("LX") or [None])[0]
    vb = next((k for k in h.get("SB", []) if (k.get("tall") or "")[:1] == "4"), None) or (h.get("LV") or [None])[0]
    rt = [k for k in h.get("RT", []) if _side(k) == "tilluft" and _maal(k) and _maal(k)["art"] != "bool"]
    iv = _iv(s)
    sp = _pkt_ord(spec, _punkt_navn(til, "SpAkt")) if til else ""
    ao = lambda k: _pkt_ord(spec, _punkt_navn(k, "AO", "MV", "C")) if k else ""
    nr = s["id"].split(" ")[0]
    return [(80, "lnk", (nr, _lenke_for(spec, s)), "left"), (200, "txt", s["navn"], "left"),
            (70, "val", po(til), "right"), (70, "val", po(avt), "right"), (70, "val", ao(kb), "right"), (70, "val", ao(vgv), "right"),
            (70, "val", ao(vb), "right"), (70, "val", po(rt[-1]) if rt else "", "right"), (70, "val", sp, "right")]


def _kurs_rader(spec: dict, s: dict) -> list[list[tuple]]:
    ut = []
    navn = (spec.get("valg") or {}).get("kursNavn") or {}
    for kurs in s["kurser"]:
        kompene = sorted((s["komp"][n] for n in kurs["komp"] if n in s["komp"]), key=lambda q: q["tall"])
        foler = [k for k in kompene if k["type"] == "foler" and _maal(k)]
        tur, ret = (foler + [None, None])[:2]
        po = lambda k: _pkt_ord(spec, _maal(k)) if k else ""
        ut.append([(80, "lnk", (f"{s['id'].split(' ')[0].split('.')[0]}.{kurs['id'].split(':')[-1]}", _lenke_for(spec, s)), "left"),
                   (200, "txt", navn.get(f"{s['id']}|{kurs['id']}") or kurs["navn"], "left"), (70, "val", po(tur), "right"), (70, "val", po(ret), "right")])
    return ut


def side_hjem(spec: dict, an: dict):
    t = _hjem_fra_mal(spec, an)
    if t is not None:
        return t
    anlegg = spec.get("anlegg") or (spec.get("valg") or {}).get("bygg") or nx._anlegg_fra_rader(spec) or "Anlegg"
    sy = [s for s in an["systemer"] if s["system"] != "-"]
    vent = [s for s in sy if s["system"] == "360" and har_vifte(s)]
    varme = [s for s in sy if s["system"] in ("320", "330", "310") and s["kurser"]]
    kjol = [s for s in sy if s["system"] in ("370", "371", "372") and s["kurser"]]
    brukt = {id(s) for s in vent + varme + kjol}
    annet = [s for s in sy if id(s) not in brukt]
    topp = ('<ResponsivePane minWidth="pref"><BorderPane name="content" margin="5.0" padding="0.0" border="0.0 solid null">'
            '<CanvasPane name="content" viewSize="1080.0,300.0" halign="left" valign="top">'
            f'<Picture layout="0.0,0.0,530.0,300.0" image={quoteattr("file:^Bilder/Bygg/" + anlegg + "/Bygg.png")} scale="fitRatio"/>'
            f'<BoundLabel layout="540.0,60.0,520.0,40.0" text={quoteattr(anlegg)} font="bold 30.0pt Tahoma" foreground="#404040" halign="left" padding="0.0 5.0"/>'
            f'<Label layout="550.0,150.0,300.0,24.0" text="Oversikt over enhetene" font="12.0pt Tahoma" foreground="dodgerBlue" halign="left">'
            f'<ValueBinding ord="slot:" hyperlink={quoteattr(nx._lenke(spec, "Topologi.px"))} summary="" popupEnabled="false"/></Label>'
            '<WebWidget layout="0.0,0.0,10.0,10.0" js="file:^web/scripts/shadowFloatingCard.js" preferredSize="0.0,0.0"><Boolean name="enabled" f="3" value="true"/></WebWidget>'
            '</CanvasPane></BorderPane></ResponsivePane>')
    deler = [topp]
    if vent:
        deler += [_overskrift("Ventilasjon"), _tabell(
            [(80, "hode", "Navn", "left"), (200, "hode", "Betjener", "left"), (70, "hode", "Tilluft", "right"), (70, "hode", "Avtrekk", "right"), (70, "hode", "KB", "right"),
             (70, "hode", "VGV", "right"), (70, "hode", "VB", "right"), (70, "hode", "Tilluft", "right"), (70, "hode", "SP", "right")],
            [_vent_rad(spec, s) for s in vent])]
    for tittel, liste in (("Varmesentral", varme), ("Kjøling", kjol)):
        rader = [r for s in liste for r in _kurs_rader(spec, s)]
        if rader:
            deler += [_overskrift(tittel), _tabell([(80, "hode", "Navn", "left"), (200, "hode", "Betjener", "left"), (70, "hode", "Tur", "right"), (70, "hode", "Retur", "right")], rader)]
    if annet:
        rader = [[(80, "lnk", (s["id"].split(" ")[0], _lenke_for(spec, s)), "left"), (200, "txt", s["navn"], "left"),
                  (120, "txt", f"{sum(len(k['punkter']) for k in s['komp'].values())} punkter", "right")] for s in annet]
        deler += [_overskrift("Andre systemer"), _tabell([(80, "hode", "Navn", "left"), (200, "hode", "System", "left"), (120, "hode", "Omfang", "right")], rader)]
    deler += [_overskrift("Værdata"),
              '<ResponsivePane maxWidth="100.0%" minWidth="pref" forceNewRow="true"><BorderPane name="content" margin="10.0" padding="0.0">'
              '<WebWidget name="content" js="view:nmCore:StagWeatherWidget"><Boolean name="enabled" f="3" value="true"/><WbViewBinding ord="slot:Facility/weather"/></WebWidget>'
              '</BorderPane></ResponsivePane>']
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n<px version="1.0" media="hx:HxPxMedia">\n<import>\n'
           + "".join(f'  <module name="{m}"/>\n' for m in ("baja", "bajaui", "converters", "gx", "jxBrowser", "kitPx", "vykonPro", "workbench"))
           + '</import>\n<content>\n<ScrollPane viewportBackground="whiteSmoke" borderPolicy="asNeeded">\n<BorderPane name="content" margin="5.0" padding="0.0">\n'
           '<FlowPane name="content" rowAlign="top" background="whiteSmoke">\n' + "\n".join(deler) + '\n</FlowPane>\n</BorderPane>\n</ScrollPane>\n</content>\n</px>\n')
    t = nx.Tegning(1100, 600, "Hjemside")
    t.xml = xml
    return t


# --------------------------------------------------------------------------- from your own templates
def _fra_mal(spec: dict, an: dict, s: dict):
    """The template page edited for this unit: same layout and includes, this plant's paths, title and schedules."""
    import nabu_mal
    xml = nabu_mal.les("vent.px")
    base = nabu_mal.system_mappe(spec, s)
    if not xml or not base:
        return None
    nr = s["id"].split(" ")[0]
    dev = s.get("dev") or ""
    mappe = nx._mappe_for(spec)
    xml = re.sub(r'file:\^px/Bygg/[^"|<]*?/Custom/Include/', lambda _m: f"file:^{mappe}/Custom/Include/", xml)
    bytt = {"360.001 | Ventilasjonsaggregat Bygg A": f"{nr} | Ventilasjonsaggregat" + (f" {dev}" if dev else ""),
            "360$2e001": nr.replace(".", "$2e")}
    kjent = nabu_mal.kjente(spec, an)
    ut, mangler = nabu_mal.tilpass(xml, base, kjent, bytt)
    # only where it fits: most of what the template shows must be in this unit
    funnet = {re.sub(r"\|view:.*$|/set$", "", o) for o in re.findall(r"slot:/Drivers[^|\"<]*", nabu_mal._dec(ut))} & kjent
    if len(funnet) < 6 or len(funnet) < len(mangler):
        return None
    t = nx.Tegning(1300, 650, f"Ventilasjon {s['id']}")
    t.xml = ut
    t.mangler = mangler
    t.kilde = "mal:ventilasjon"
    t.ekstra = {}
    inc = nabu_mal.les("inc_hori_O_D.px")
    if inc:
        t.ekstra["Custom/Include/inc_hori_O_D.px"] = inc
    ords = set(re.findall(r"slot:/Drivers[^|\"<]*", nabu_mal._dec(ut)))
    t.f = [{"t": "inc", "fil": "mal", "x": 0, "y": 0, "w": 0, "h": 0, "navn": nr, "vars": {str(i): o for i, o in enumerate(sorted(ords))}}]
    return t


def _hjem_fra_mal(spec: dict, an: dict):
    """The home page template edited: building name and picture, one row per ventilation unit and per heating circuit."""
    import nabu_mal
    xml = nabu_mal.les("home.px")
    if not xml:
        return None
    anlegg = spec.get("anlegg") or (spec.get("valg") or {}).get("bygg") or nx._anlegg_fra_rader(spec) or "Anlegg"
    mappe = nx._mappe_for(spec)
    sy = [s for s in an["systemer"] if s["system"] != "-"]
    vent = [s for s in sy if s["system"] == "360" and har_vifte(s)]
    varme = [s for s in sy if s["system"] in ("320", "330", "310")
             and any(k["navn"] in ("RT41", "RT51") for k in s["komp"].values())]
    xml = re.sub(r'file:\^px/Bygg/[^"|<]*?/Hjem/', lambda _m: f"file:^{mappe}/Hjem/", xml)
    xml = re.sub(r'file:\^Bilder/Bygg/[^"]*', lambda _m: f"file:^Bilder/Bygg/{anlegg}/Bygg.png", xml)
    # the template's building name is its largest label up top, the address the small one beside it
    xml = re.sub(r'(<BoundLabel layout="540\.0,60\.0,[^"]*" )text="[^"]*"', lambda m_: m_.group(1) + f"text={quoteattr(anlegg)}", xml, count=1)
    xml = re.sub(r'(<Label layout="550\.0,100\.0,[^"]*" )text="[^"]*"', lambda m_: m_.group(1) + 'text=""', xml, count=1)
    xml = re.sub(r'\s*<BorderPane layout="540\.0,150\.0,500\.0,130\.0".*?</BorderPane>', "", xml, flags=re.S)

    def rad(fil: str, s: dict) -> str:
        b = nabu_mal.system_mappe(spec, s)
        if not b:
            return ""
        o = nx._esc_var("station:|" + b)
        return (f'<PxInclude ord="file:^{mappe}/Hjem/{fil}" variables="slotPath=s:{o}|slotPathLink=s:{o}">\n'
                f'              <String name="Betjener" value=""/>\n            </PxInclude>\n')
    deler = re.split(r"(<GridPane .*?>)(.*?)(</GridPane>)", xml, flags=re.S)
    # deler: [før, åpen, innhold, lukk, før, åpen, innhold, lukk, resten]
    for i, (liste, hode, fil) in zip((2, 6), ((vent, "Oversikt_Overskrifter.px", "OversiktTC3.px"), (varme, "VsTurReturOverskrift.px", "VsTurReturTC3.px"))):
        if len(deler) > i:
            første = re.search(r"<PxInclude .*?</PxInclude>", deler[i], flags=re.S)
            deler[i] = "\n            " + (første.group(0) if første else "") + "\n            " + "            ".join(rad(fil, s) for s in liste)
    ut = "".join(deler)
    t = nx.Tegning(1100, 600, "Hjemside")
    t.xml = ut
    t.kilde = "mal:hjemside"
    t.ekstra = {f"Hjem/{f}": nabu_mal.les(f) for f in ("Oversikt_Overskrifter.px", "OversiktTC3.px", "VsTurReturOverskrift.px", "VsTurReturTC3.px") if nabu_mal.les(f)}
    return t
