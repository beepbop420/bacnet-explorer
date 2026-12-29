"""NABU: a heat pump or a chiller that came with its own controls.

NABE knows every point of such a machine by the name the maker gave it: what it is called in words, which part of the machine
it is about, and what each of its states means (tilNabu in js/nabe-maskin.js). That comes along with the device, and here the
machine is put where the plants have theirs: a folder under the heating or the cooling, 320.001.IK001, with the maker's own
names in it, and a page in two columns that says what the machine does, what it is controlled by, the water, each refrigerant
circuit, the alarms and the hours. On the energy centre it is a compressor that shows whether it runs and how hard, and opens
that page."""
from __future__ import annotations

import posixpath
import re
from collections import Counter
from xml.sax.saxutils import quoteattr

import nabu_kilder as nk
import nabu_modul as nm

HODE = "#e8e7e7"
_ENHET = {"%": ("percent", "0"), "kPa": ("kilopascal", "0"), "bar": ("bar", "1"), "kW": ("kilowatt", "1"), "h": ("hour", "0"), "l/s": ("liters per second", "1"), "m³/h": ("cubic meters per hour", "1"),
          "K": ("celsius degrees", "1"), "°C": ("celsius", "1"), "A": ("ampere", "1"), "V": ("volt", "0"), "Hz": ("hertz", "1"), "rpm": ("revolutions per minute", "0"), "kWh": ("kilowatt hour", "0"), "MWh": ("megawatt hour", "1")}
_KODE = re.compile(r"(?<![A-Za-zÆØÅæøå])(IK|VP|KM|IS)\D?(\d{1,3})(?!\d)", re.I)
_SYSTEM = re.compile(r"(?:^|[^\d])(3[2357]0)[._](\d{2,3})(?=[._])")
_VALGT = re.compile(r"\s*(3[1-7]\d)\D?(\d{2,3})(?:\W+([A-ZÆØÅ]{2}\d{2,4}))?\s*", re.I)


def _t(x, maks: int = 90) -> str:
    """A text that came along, safe to stand in a map: the signs that part one state from the next are taken out of it."""
    return re.sub(r"\s+", " ", re.sub(r"[|;=]", ",", str(x if isinstance(x, (str, int, float)) else ""))).strip()[:maks]


def kjenn(e: dict) -> dict | None:
    """What came along about the machine, read once and with nothing in it that was not asked for. None for any other device."""
    m = e.get("maskin")
    if not isinstance(m, dict) or not isinstance(m.get("rader"), list):
        return m if isinstance(m, dict) and isinstance(m.get("pkt"), dict) else None
    pkt: dict[str, dict] = {}
    for r in m["rader"][:3000]:
        o = str(r.get("o") or "") if isinstance(r, dict) else ""
        if not re.fullmatch(r"\d{1,2}:\d{1,7}", o) or o in pkt or not (helt := _t(r.get("helt"), 160)):
            continue
        st = {int(k): t for k, v in (r.get("stater") if isinstance(r.get("stater"), dict) else {}).items() if re.fullmatch(r"-?\d{1,5}", str(k)) and (t := _t(v))}
        f = r.get("feil") if isinstance(r.get("feil"), list) and len(r["feil"]) == 2 else None
        pkt[o] = {"gruppe": _t(r.get("gruppe"), 20), "del": _t(r.get("del"), 20), "nr": _t(r.get("nr"), 6), "rolle": _t(r.get("rolle"), 20), "helt": helt, "ord": _t(r.get("ord"), 160) or helt, "enhet": _t(r.get("e"), 8),
                  "stater": st, "al": _t(r.get("al"), 12), "sum": bool(r.get("sum")), "tom": bool(r.get("tom")), "feil": (_t(f[0], 10), _t(f[1], 30)) if f else None}
    if len(pkt) < 6:
        return None
    tall = lambda l: sorted({int(x) for x in l or () if isinstance(x, (int, float))}) if isinstance(l, list) else []
    st = str(m.get("status") or "")
    return {"lev": _t(m.get("lev"), 40), "varmer": bool(m.get("varmer")), "luft": bool(m.get("luft")), "status": st if st in pkt else "", "gaar": tall(m.get("gaar")), "pkt": pkt}


def navn(m: dict) -> str:
    return "Varmepumpe" if m["varmer"] else "Kjølemaskin"


def samme(a: str, b: str) -> bool:
    """IK01 on the plant's controller and IK001 on the machine itself are one machine."""
    x, y = _KODE.fullmatch(a), _KODE.fullmatch(b)
    return bool(x and y) and int(x[2]) == int(y[2])


# --------------------------------------------------------------------------- where it stands
def nummerer(enheter: list[dict], mask: dict[int, dict], valg: dict) -> dict[int, tuple[str, str, str, bool]]:
    """{device: (system, number, code, is it a guess)}. What the user wrote wins, then the name of the device, then the line the
    plant has for heating or for cooling: the one its texts call the main, or the first. The machines there are IK001 and up.
    A machine the user has not touched keeps its number when another is moved, unless that one takes it."""
    finnes: dict[str, Counter] = {}
    hoved, koder = Counter(), {}
    for i, e in enumerate(enheter):
        if i in mask:
            continue
        for f in e.get("rader", []):
            if g := _SYSTEM.search(str(f[3]) if len(f) > 3 else ""):
                finnes.setdefault(g[1], Counter())[g[2].zfill(3)] += 1
                hoved[(g[1], g[2].zfill(3))] += bool(re.search(r"hoved", str(f[10]) if len(f) > 10 else "", re.I))
                if k := _KODE.search(str(f[3])[g.end():]):
                    koder.setdefault((g[1], g[2].zfill(3)), set()).add(f"{k[1].upper()}{int(k[2]):03d}")

    def del_ut(onsker: list[tuple]) -> dict[int, tuple[str, str, str, bool]]:
        """onsker: (device, place, code or "", is it certain), the ones that go first standing first."""
        ut: dict[int, tuple[str, str, str, bool]] = {}
        tatt: set[tuple] = set()
        vent = []
        for i, sted, kode, sikkert in onsker:
            if kode and (*sted, kode) not in tatt:
                tatt.add((*sted, kode))
                ut[i] = (*sted, kode, not sikkert)
            else:
                vent.append((i, sted, sikkert))
        for i, sted, sikkert in vent:
            n = 1
            while (*sted, f"IK{n:03d}") in tatt:
                n += 1
            tatt.add((*sted, f"IK{n:03d}"))
            flere = sum(s == sted for _, s, _ in vent) > 1 and len(koder.get(sted) or ()) > 1      # the plant has numbers of its own for them, and nothing says which is which
            ut[i] = (*sted, f"IK{n:03d}", not sikkert or flere)
        return ut

    foerst, egne = [], []
    for i, m in mask.items():
        n = str(enheter[i].get("navn") or "")
        eget = _VALGT.fullmatch(str((valg.get(n) or {}).get("system") or ""))
        sagt, g = re.search(r"(?<!\d)(3[2357]\d)[._ -]?(\d{3})(?!\d)", n), _KODE.search(n)
        if sagt:
            sted, sikkert = (sagt[1], sagt[2]), True
        else:
            typ = "320" if m["varmer"] else next((t for t in ("370", "350", "330") if t in finnes), "370")
            l = sorted(finnes.get(typ) or {})
            best = max(l, key=lambda nr: (hoved[(typ, nr)], -int(nr))) if l else "001"
            sted, sikkert = (typ, best), len(l) < 2 or hoved[(typ, best)] > 0
        kode = f"IK{int(g[2]):03d}" if g else ""
        foerst.append((i, sted, kode, sikkert))
        if eget:
            egne.append((i, (eget[1], eget[2].zfill(3)), (eget[3] or kode).upper(), True))
    selv = del_ut(foerst)
    if not egne:
        return selv
    valgt = {x[0] for x in egne}
    return del_ut(egne + [(i, selv[i][:2], selv[i][2], not selv[i][3]) for i in selv if i not in valgt])


def vanlige(m: dict) -> list[str]:
    """The points a machine like this is watched by. Left out are the faults one by one, for the machine says which of them it
    is with a number, a sensor nobody has mounted, the language of its own display, and what is said twice."""
    kode = any(r["feil"] and r["feil"][0] == "kode" for r in m["pkt"].values())
    ut, sett = [], set()
    for o, r in m["pkt"].items():
        if r["tom"] or r["helt"] in sett or re.search(r"eget display$|^Koblet fra$", r["helt"]):
            continue
        if r["gruppe"] == "alarm" and not (r["sum"] or r["feil"] and r["feil"][0] == "kode") or r["feil"] and r["feil"][0] != "kode" and (kode or r["feil"][0] == "bit"):
            continue
        sett.add(r["helt"])
        ut.append(o)
    return ut


def _sumalarm(m: dict) -> str | None:
    """The one point that says the machine has a fault, whichever it is."""
    l = [o for o, r in m["pkt"].items() if r["gruppe"] == "alarm" and r["sum"] and r["al"] and not r["feil"]]
    return next((o for o in l if o[0] in "345" and ":" in o[:2]), l[0] if l else None)


_LOGG = {"pv", "sp", "maal", "paadrag", "status", "avgitt", "tilfort", "virkning", "grense", "hTrykk", "lTrykk", "hTemp", "lTemp", "overhet", "sugegass", "trykkgass", "stilling", "tilstand"}


def plasser(rader: list, m: dict, system: str, nr: str, kode: str, alle: bool = False) -> tuple[list, int]:
    """The rows in the folder of the machine, and how many were left out. The names are the maker's: they are what the manual
    says and what the display shows. What each of them is stands in the text."""
    vanlig, sum_ = set(vanlige(m)), _sumalarm(m)
    ut, utelatt, sett = [], 0, set()
    for f in rader:
        f = list(f) + [""] * (39 - len(f))
        o = f"{f[4]}:{f[5]}"
        r = m["pkt"].get(o)
        if o not in vanlig and not alle:
            utelatt += 1
            continue
        n = re.sub(r"\W+", "_", str(f[30] or f[3])).strip("_") or o.replace(":", "_")
        under = () if o in vanlig else ("Alarmer",) if r and r["gruppe"] == "alarm" else ("Flere",)
        while (*under, n) in sett:
            n += "_2"
        sett.add((*under, n))
        f[3], f[35], f[37] = ".".join((system, nr, kode, *under, n)), "sti", kode
        if r:
            f[36] = f[36] or f[10]
            f[10] = r["helt"]
            typ = str(f[4])
            if r["stater"] and typ in ("3", "4", "5", "13", "14", "19"):
                f[9] = "|".join(f"{k}={t}" for k, t in r["stater"].items())
            if r["enhet"] in _ENHET and str(f[7] or "null") == "null":
                f[7], f[8] = _ENHET[r["enhet"]]
            if typ in ("0", "1", "2") and (r["feil"] or r["stater"] or re.match(r"Driftstimer|Antall ", r["helt"])):
                f[8] = "0"                                         # 17318 hours and fault 12: nobody counts them in tenths
            elif typ in ("0", "1", "2") and r["rolle"] in ("virkning", "overhet") and str(f[8] or "0") == "0":
                f[8] = "1"                                         # a heat factor of 4 and one of 3.6 are not the same machine
            if o in vanlig and (r["rolle"] in _LOGG and r["gruppe"] != "alarm" or o == sum_) and not f[11]:
                f[11] = "Interval|00:05:00"
            if (o == sum_ or under == ("Alarmer",) and typ in ("3", "4", "5")) and not f[12]:
                f[12], f[13] = "2", f[13] or r["helt"]
                f[38] = "0.5" if typ in ("0", "1", "2") else ""
        ut.append(f)
    return ut, utelatt


# --------------------------------------------------------------------------- in a plant that has been read
def for_system(spec: dict, s: dict) -> dict | None:
    """The machine a system is made of: what is known of it, its code, its folder, and where each of its points stands."""
    import nabu_px as nx
    kode = (s.get("maskin") or {}).get((s.get("enheter") or [""])[0])
    if not kode or len(s["enheter"]) != 1:
        return None
    if "_m" in s:
        return s["_m"]
    e = next((e for e in spec.get("enheter", []) if (e.get("navn") or "Enhet").strip() == s["enheter"][0]), None)
    m = kjenn(e) if e else None
    if m:
        sted = {p["obj"]: nx._ord(spec, p["enhet"], p["sti"], p["slot"])[5:] for k in s["komp"].values() for p in k["punkter"]}
        mappe = nm.system_base(spec, s) or ""
        m = dict(m, kode=kode, enhet=s["enheter"][0], sted=sted, mappe=mappe, nr=s["id"].split(" ")[0], skrivbar=(spec.get("valg") or {}).get("skrivbare", "alle")) if mappe else None
    s["_m"] = m
    return m


def _pkt(m: dict, del_: str = "", rolle: str = "", gruppe: str = "", ord_: str = "") -> str | None:
    """The first point of the machine that is this, and is in the station."""
    return next((o for o, r in m["pkt"].items() if o in m["sted"] and (not del_ or r["del"] == del_) and (not rolle or r["rolle"] == rolle) and (not gruppe or r["gruppe"] == gruppe) and re.search(ord_, r["helt"])), None)


def sidenavn(s: dict, an: dict) -> str:
    """320/Varmepumpe_IK001.px, with the number of the system too where two systems have an IK001."""
    kode, nr = s["_m"]["kode"], s["_m"]["nr"]
    flere = sum(q["nummer"] == s["nummer"] and kode in (q.get("maskin") or {}).values() for q in an["systemer"]) > 1
    return f"{s['nummer']}/{navn(s['_m']).replace('ø', 'o')}_{nr.replace('.', '_') + '_' if flere else ''}{kode}.px"


# --------------------------------------------------------------------------- its page
# what a point with no part of its own is about. The words are ours, all of them (js/nabe-skjema-ordbok.js)
_OM = (("styring", r"\bfra SD-anlegget$|^Kvitter "), ("timer", r"^Driftstimer"), ("starter", r"^Antall starter"), ("avriminger", r"^Antall avriminger"), ("krets", r", krets \w+$"), ("regulering", r"det reguleres etter"),
       ("energi", r"[Ee]nergi\b|[Ee]ffekt|^Strøm\b|^Strømforbruk|^Spenning"), ("innst", r"^Settpunkt|, valgt$|som brukes$|^Stille|^Koblet|[Gg]rense"), ("status", r"^(?:Avriming|Frikjøling|Varmegjenvinning)$|gjør nå$"), ("vann", r"[Vv]ann|tappevann"))
_TIT = {"styring": "Styring fra SD-anlegget", "regulering": "Regulering", "energi": "Effekt og energi", "kald": "Kald side", "varm": "Varm side", "vann": "Vann", "alarm": "Alarmer", "timer": "Driftstimer", "starter": "Antall starter",
        "avriminger": "Antall avriminger", "innst": "Innstillinger på maskinen", "annet": "Andre målinger", "enkeltfeil": "Feil, én for én"}
# what one looks for first stands first: does it run, what is it told to do, and only then who tells it
_REKKE = {"status": ("status", "modus", "slattPaa", "klar", "behov", "holdt", "start", "kilde"), "regulering": ("maal", "sp", "pv", "paadrag", "grense"), "energi": ("avgitt", "tilfort", "virkning")}
_VANN = ("temp", "strom", "mengde", "pumpe")
_ALARM = (r"^Alarm på maskinen", r"^Feil", r"^Problem", r"^Varsel")
_VENSTRE = ("status", "regulering", "styring", "varm", "kald", "vann", "energi")
RAD, BRED = 24.0, 500.0


def _seksjon(r: dict) -> str:
    g, o = r["gruppe"], r["helt"]
    if re.match(r"^(Driftstimer|Antall starter)", o):
        return "timer" if o[0] == "D" else "starter"
    if g == "maskin":
        return "status" if r["rolle"] in ("status", "modus", "kilde", "slattPaa", "start", "klar", "behov", "holdt") else "energi" if r["rolle"] in ("avgitt", "tilfort", "virkning", "annet") else "regulering"
    if g in ("vann", "kald", "varm"):
        return "regulering" if r["rolle"] == "sp" else g
    if g == "ute":
        return "regulering"
    if g[:5] in ("krets", "komp "):
        return "krets " + g.split(" ", 1)[1]
    if g == "alarm":
        return "alarm" if r["sum"] or r["feil"] and r["feil"][0] == "kode" else "enkeltfeil"
    for navn_, m in _OM:
        if re.search(m, o):
            return "krets " + o.rsplit(" ", 1)[1] if navn_ == "krets" else navn_
    return "annet"


def _i_rekke(l: list, sek: str) -> list:
    """The rows of a section in the order one reads them. What has no place of its own keeps the one the maker gave it."""
    def plass(x) -> tuple:
        r = x[1]
        if sek in _REKKE:
            return (_REKKE[sek].index(r["rolle"]) if r["rolle"] in _REKKE[sek] else 50,)
        if sek in ("vann", "varm", "kald"):
            d = _VANN.index(r["del"]) if r["del"] in _VANN else 50
            return (d, r["nr"], r["rolle"] == "alarm", r["rolle"] == "paadrag") if d == 3 else (d,)
        if sek == "alarm":
            return (next((i for i, m in enumerate(_ALARM) if re.search(m, r["helt"])), 50),)
        if sek.startswith("krets "):
            return (r["rolle"] != "tilstand", r["gruppe"].startswith("komp "), r["nr"], r["rolle"] not in ("sier", "drift"))
        return ()
    return sorted(l, key=plass)


def _radtekst(r: dict, sek: str) -> str:
    """What the row is called under its heading, without saying the heading over again."""
    t = r["ord"] if r["gruppe"] not in ("annet", "alarm") else r["helt"]
    if sek in ("timer", "starter", "avriminger"):
        t = re.sub(r"^[^,]+, ", "", r["helt"])
    elif sek.startswith("krets "):
        t = re.sub(r", krets \w+$", "", t)
    elif sek == "styring":
        t = re.sub(r" fra SD-anlegget$", "", t)
    return t[:1].upper() + t[1:]


def _kart(stater: dict[int, str], ellers: str, faktor: int = 1, bredde: float = 0.5) -> str:
    """A number as the word it stands for: the way the plants write it, with half a step to each side."""
    n = lambda v: f"{v:.1f}"
    return "baja:String " + "".join(f"{n(k * faktor - 0.5)}:{n(k * faktor + (faktor - 1) + bredde)}={t};" for k, t in sorted(stater.items())) + f"default={ellers};"


def _hode() -> list[str]:
    return ['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML -->", '<px version="1.0" media="hx:HxPxMedia">', "<import>",
            *(f'  <module name="{q}"/>' for q in ("baja", "bajaui", "converters", "gx", "kitPx", "vykonPro")), "</import>"]


def _radfil(slag: str, kart: str = "") -> str:
    """One row: the text to the left, the value to the right, and a line under. The same measures whatever the value is."""
    pop = '    <PopupBinding ord="$(slotPath)" degradeBehavior="hide"/>\n    <ToolTipBinding ord="$(slotPath)" degradeBehavior="hide" toolTip="%displayName%&#xa;%description%&#xa;%out.value%"/>\n'
    sted, felles = f'layout="300.0,0.0,200.0,{RAD:.1f}"', 'font="12.0pt Tahoma" halign="right" mouseOver="highlight" padding="0.0 5.0"'
    if slag == "sp":                                               # what is set from here opens its question, in the colour the plants have for it
        v = (f'  <ImageButton {sted} styleClasses="toolbar" font="12.0pt Tahoma" foreground="darkOrange" halign="right" textToIconAlign="center" buttonStyle="toolBar">\n    <ActionBinding ord="$(slotPath)/set" widgetEvent="actionPerformed" degradeBehavior="hide"/>\n'
             '    <ValueBinding ord="$(slotPath)" degradeBehavior="hide" popupEnabled="false">\n      <ObjectToString name="text" format="%out.value%"/>\n    </ValueBinding>\n'
             + pop.split("\n", 1)[1] + "  </ImageButton>\n")
    elif slag == "ord":
        v = f'  <Label {sted} foreground="#404040" {felles}>\n    <ValueBinding ord="$(slotPath)" degradeBehavior="hide" popupEnabled="false">\n      <INumericToSimple name="text" map={quoteattr(kart)}/>\n    </ValueBinding>\n{pop}  </Label>\n'
    else:
        bilde = ""
        if slag in ("dig", "al"):                                  # the square the plants use, with the word beside it
            b = f"module://{nk.modulnavn()}/symbols/box/box_10x10_"
            bilde = f'      <IBooleanToSimple name="image"><Image name="trueValue" value="{b}{"green" if slag == "dig" else "red"}.svg"/><Image name="falseValue" value="{b}white.svg"/></IBooleanToSimple>\n'
        v = (f'  <BoundLabel {sted} foreground="#404040" {felles}{" textToIconAlign=" + quoteattr("left") if bilde else ""}>\n    <BoundLabelBinding ord="$(slotPath)" degradeBehavior="hide" popupEnabled="false" statusEffect="none">\n'
             f'      <ObjectToString name="text" format="%out.value%"/>\n{bilde}    </BoundLabelBinding>\n{pop}  </BoundLabel>\n')
    return "\n".join([*_hode(), "<properties>", '  <property name="Tekst" type="baja:String" value="">', '    <target ord="slot:Navn/text"/>', "  </property>", "</properties>", "<content>",
                      f'<CanvasPane viewSize="{BRED:.1f},{RAD:.1f}">', f'  <Line stroke="silver" geom="0.0,{RAD - 1:.1f} {BRED:.1f},{RAD - 1:.1f}"/>',
                      f'  <BoundLabel name="Navn" layout="0.0,0.0,300.0,{RAD:.1f}" text="" font="12.0pt Tahoma" foreground="#404040" halign="left" padding="0.0 5.0"/>', v.rstrip("\n"), "</CanvasPane>", "</content>", "</px>", ""])


def _hvordan(m: dict, o: str, r: dict, sek: str, feilord: dict) -> tuple[str, str]:
    """(file, its text) for the row of this point: a word, a number, on and off, or something that is set from here."""
    typ = o.split(":")[0]
    tall = typ in ("0", "1", "2")
    if sek == "styring" and m["skrivbar"] == "alle" and typ in ("1", "2", "4", "5", "14", "19") and not (tall and r["stater"]):
        return "maskin_sett.px", _radfil("sp")
    if tall and r["feil"] and (l := feilord.get(r["feil"][1])):
        navn_ = re.sub(r"\W", "_", r["feil"][1])
        if r["feil"][0] == "kode":                                 # the fault stands from the eighth bit and up
            return f"maskin_feil_{navn_}.px", _radfil("ord", _kart({0: "Ingen"} | {k: t for k, t in l.items() if k > 0}, "Ukjent, se displayet på maskinen", 256))
        if r["feil"][0] == "nummer":
            return f"maskin_feilnr_{navn_}.px", _radfil("ord", _kart({0: "Ingen"} | {k: t for k, t in l.items() if k > 0}, "Ukjent, se displayet på maskinen"))
        return f"maskin_bit_{navn_}.px", _radfil("ord", _kart({0: "Ingen"} | {2 ** k: t for k, t in l.items() if 0 <= k < 16}, "Flere, se displayet på maskinen"))
    if tall and len(r["stater"]) > 1:
        kart = _kart(r["stater"], "Ukjent")
        return f"maskin_ord_{sum(ord(c) * (i + 7) for i, c in enumerate(kart)) % 99991:05d}.px", _radfil("ord", kart)
    if typ in ("3", "4", "5"):
        return ("maskin_alarm.px", _radfil("al")) if r["al"] else ("maskin_av_paa.px", _radfil("dig"))
    return "maskin_verdi.px", _radfil("verdi")


def _feilord(spec: dict) -> dict[str, dict[int, str]]:
    """The fault numbers of the makers in this plant, in words: said once for each maker."""
    ut = {}
    for n, l in (spec.get("feilord") if isinstance(spec.get("feilord"), dict) else {}).items():
        if isinstance(l, list):
            ut[_t(n, 30)] = {int(q[0]): t for q in l[:600] if isinstance(q, list) and len(q) == 2 and isinstance(q[0], (int, float)) and (t := _t(q[1], 80))}
    return ut


def _i_to(sek: dict[str, list]) -> tuple[list[str], list[str]]:
    """The sections in two columns of much the same height, what the machine does to the left and its circuits to the right."""
    h = lambda l: sum(len(sek[k]) * RAD + 42 for k in l)
    v = [k for k in _VENSTRE if k in sek]
    hoyre = sorted((k for k in sek if k not in v and k != "enkeltfeil"), key=lambda k: (0 if k.startswith("krets ") else ("alarm", "timer", "starter", "avriminger", "innst", "annet").index(k) + 1, k))
    for fra, til in ((hoyre, v), (v, hoyre)):
        while len(fra) > 1 and max(h(fra[:-1]), h(til) + h(fra[-1:])) < max(h(fra), h(til)):
            til.append(fra.pop())
    return v, hoyre


def side(spec: dict, an: dict, s: dict):
    """The page of the machine, set up the way the plants have theirs."""
    import nabu_px as nx
    import nabu_tabell as nt
    m = for_system(spec, s)
    if not m or not nk.har_modul():
        return None
    mappe, tit, feilord = m["mappe"], f"{m['nr']} | {navn(m)} {m['kode']}", _feilord(spec)
    sek: dict[str, list] = {}
    for o, r in m["pkt"].items():
        if o in m["sted"]:
            sek.setdefault(_seksjon(r), []).append((o, r))
    sek = {k: _i_rekke(l, k) for k, l in sek.items()}
    filer: dict[str, str] = {}
    ords: list[str] = []
    inn: list[str] = []
    fil = lambda f: f"file:^{nx._mappe_for(spec)}/Include/{f}"
    rel = lambda o: "slot:" + posixpath.relpath(m["sted"][o], mappe)

    def bolk(k: str, x: float, y: float, w: float = BRED) -> float:
        t = f"Status {navn(m).lower()}" if k == "status" else "Krets " + k[6:] if k.startswith("krets ") else _TIT[k]
        inn.append(f'  <BoundLabel layout="{x:.1f},{y:.1f},{w:.1f},{RAD:.1f}" text={quoteattr(t)} font="bold 12.0pt Tahoma" foreground="#404040" background="{HODE}" halign="left" padding="0.0 5.0"/>')
        y += RAD
        for i, (o, r) in enumerate(sek[k]):
            f, x_ = _hvordan(m, o, r, k, feilord)
            filer[f"Include/{f}"] = x_
            kol = i % 2 if w > BRED else 0
            inn.append(f'  <PxInclude layout="{x + kol * 530:.1f},{y:.1f},{BRED:.1f},{RAD:.1f}" ord="{fil(f)}" variables={quoteattr("slotPath=s:" + nx._esc_var(rel(o)))}><String name="Tekst" value={quoteattr(_radtekst(r, k))}/></PxInclude>')
            ords.append(m["sted"][o])
            y += RAD if w <= BRED or kol or i + 1 == len(sek[k]) else 0
        return y + 18
    y = []
    for x, l in zip((10.0, 540.0), _i_to(sek)):
        y_ = 0.0
        for k in l:
            y_ = bolk(k, x, y_)
        y.append(y_)
    h = max(y)
    if "enkeltfeil" in sek:
        h = bolk("enkeltfeil", 10.0, h, 1030.0)
    dev = posixpath.relpath(mappe.split("/points/")[0], mappe)
    topp = ['      <ResponsivePane maxWidth="100.0%">', '        <BorderPane name="content" margin="5.0" padding="5.0" border="0.0 solid null" fill="whiteSmoke">', '          <CanvasPane name="content" viewSize="1050.0,50.0" halign="left">',
            f'            <BoundLabel layout="0.0,0.0,690.0,50.0" text={quoteattr(tit)} font="bold 30.0pt Tahoma" foreground="#404040" halign="left" padding="0.0 0.0 0.0 5.0"/>',
            '            <BoundLabel layout="690.0,0.0,350.0,50.0" font="12.0pt Tahoma" foreground="#707070" halign="right" mouseOver="outline">',
            f'              <BoundLabelBinding ord="slot:{dev}" degradeBehavior="hide" popupEnabled="false" statusEffect="none"><ObjectToString name="text" format="Integrert automatikk fra %config.deviceObject.vendorName% %config.deviceObject.modelName%"/></BoundLabelBinding>',
            f'              <PopupBinding ord="slot:{dev}" degradeBehavior="hide"/>', f'              <ToolTipBinding ord="slot:{dev}" degradeBehavior="hide" toolTip="Trykk for mer om enheten"/>', "            </BoundLabel>",
            "          </CanvasPane>", "        </BorderPane>", "      </ResponsivePane>",
            '      <ResponsivePane maxWidth="100.0%" forceNewRow="true">', '        <BorderPane name="content" margin="5.0 10.0" padding="10.0 0.0" border="1.0 solid null" fill="#f9f9f9">',
            f'          <CanvasPane name="content" viewSize="1050.0,{h:.1f}" halign="left" valign="top" minScaleFactor="0.5" maxScaleFactor="1.0">', *inn, "          </CanvasPane>", "        </BorderPane>", "      </ResponsivePane>", *_logg(m, rel, ords)]
    x_ = "\n".join([*_hode(), "<content>", '<ScrollPane viewportBackground="whiteSmoke" borderPolicy="asNeeded">', '  <BorderPane name="content" margin="5.0" padding="0.0">', '    <FlowPane name="content" align="fill" background="whiteSmoke">',
                    *topp, "    </FlowPane>", "  </BorderPane>", "</ScrollPane>", "</content>", "</px>", ""])
    t = nt._side(f"{navn(m)} {m['kode']}", x_, filer, mappe, ords, navn(m), int(h + 160 + (560 if "ChartWidget" in x_ else 0)), 1100)
    t.kilde, t.base, t.sys_id = "modul:maskin", mappe, s["id"]
    return t


def _logg(m: dict, rel, ords: list[str]) -> list[str]:
    """The curve under the page: the water it delivers, what it is asked for, and how hard it works."""
    l = [_pkt(m, "temp", "pv", "", r"ut av|^Tur"), _pkt(m, "temp", "pv", "", r"inn på|^Retur"), _pkt(m, "", "maal") or _pkt(m, "", "sp"), _pkt(m, "varmepumpe", "paadrag")]
    l = [o for o in dict.fromkeys(l) if o]
    if not l:
        return []
    return ['      <ResponsivePane maxWidth="100.0%" forceNewRow="true">', '        <BorderPane name="content" margin="5.0 5.0 5.0 10.0" padding="5.0" border="1.0 solid null" fill="#eeeeee">',
            '          <BoundLabel name="content" text="Logger" font="bold 20.0pt Tahoma" foreground="#404040" halign="left" wordWrapEnabled="true" padding="5.0"/>', "        </BorderPane>", "      </ResponsivePane>",
            '      <ResponsivePane maxWidth="100.0%" forceNewRow="true">', '        <BorderPane name="content" margin="5.0" padding="0.0" border="0.0 solid null">', '          <WebWidget name="content" js="view:webChart:ChartWidget" preferredSize="300.0,500.0">',
            '            <Ord name="defaultOptions" f="3" value="file:^charts/defaultOptions.chart"/>', '            <String name="title" f="3" value="Temperaturer og kapasitet"/>', *(f'            <WbViewBinding ord="{rel(o)}"/>' for o in l),
            "          </WebWidget>", "        </BorderPane>", "      </ResponsivePane>"]


# --------------------------------------------------------------------------- on the energy centre
def kilde(spec: dict, s: dict) -> dict | None:
    """The machine as a source on the line it works for: what kildedel in nabu_samlesys draws."""
    m = for_system(spec, s)
    if not m:
        return None
    lever = next((r["gruppe"] for r in m["pkt"].values() if r["gruppe"] in ("vann", "kald", "varm")), "")
    ut, inn = _pkt(m, "temp", "pv", lever, r"ut av|^Tur"), _pkt(m, "temp", "pv", lever, r"inn på|^Retur")
    return {"kode": m["kode"], "o": m["mappe"], "slag": "kompressor", "navn": navn(m), "pumpe": None, "foler": None, "ret": None, "maskin": m, "ut": m["sted"][ut] if ut else None, "inn": m["sted"][inn] if inn else None}


def _bilde(xml: str, var: str, omform: str) -> str:
    """The picture that follows this signal, following it by another rule: a number or a list of states instead of on and off."""
    return re.sub(rf'(<ValueBinding\b[^>]*ord="\$\({var}\)"[^>]*>)\s*<IBooleanToSimple name="image">.*?</IBooleanToSimple>', lambda g: g[1] + omform(g[0]), xml, flags=re.S)


def symbol(q: dict, x: float, y: float, ord_, ekstra: dict[str, str]) -> list:
    """The compressor of the module for a machine that tells its state with a number. Green when it runs, red at a fault, a
    hand when it is controlled at the machine itself, and how hard it works. A press opens its page."""
    from xml.etree import ElementTree as ET
    m, mod = q["maskin"], nk.modulnavn()
    x_ = nk.modul_fil("px/freeTag/include/compressor/vp_kjol.px")
    if not x_:
        return []
    st, al, ki, pa = m["status"] if m["status"] in m["sted"] else "", _sumalarm(m), _pkt(m, "varmepumpe", "kilde"), _pkt(m, "varmepumpe", "paadrag")
    al = al if al in m["sted"] else None
    slag, tall = [], lambda o: o.split(":")[0] in ("0", "1", "2")

    def gaar(bit: str) -> str:
        paa, av = re.findall(r'value="([^"]+)"', bit)[:2]
        if tall(st):
            return f'<INumericToSimple name="image" map="gx:Image -inf:-0.5={av};' + "".join(f"{n - .5:.1f}:{n + .5:.1f}={paa};" for n in m["gaar"]) + f'default={av};"/>'
        return f'<IEnumToSimple name="image" map="gx:Image {",".join(map(str, m["gaar"]))}={paa};default={av};"/>'
    if st and m["gaar"]:
        x_ = _bilde(x_, "slotPathS", gaar)
        slag.append(("n" if tall(st) else "e") + "_".join(map(str, m["gaar"])))
    if al and tall(al):
        x_ = _bilde(x_, "slotPathA", lambda bit: '<INumericToSimple name="image" map="gx:Image -inf:0.5=null;0.5:+inf=' + re.search(r'value="([^"]+)"', bit)[1] + ';default=null;"/>')
        slag.append("a")
    # the hand: controlled at the machine, and then nothing that is set from here does anything
    lokal = [n for n, t in (m["pkt"][ki]["stater"] if ki else {}).items() if t == "På maskinen"]
    if lokal:
        n = lokal[0]
        vis = (f'<INumericToSimple name="visible" map="baja:Boolean {n - .5:.1f}:{n + .5:.1f}=true;default=false;"/>' if tall(ki) else f'<IBooleanToSimple name="visible"><Boolean name="trueValue" value="{str(n == 1).lower()}"/><Boolean name="falseValue" value="{str(n == 0).lower()}"/></IBooleanToSimple>'
               if ki.split(":")[0] in ("3", "4", "5") else f'<IEnumToSimple name="visible" map="baja:Boolean {n}=true;default=false;"/>')
        x_ = re.sub(r'<IEnumToSimple name="visible"[^>]*/>', lambda _: vis, x_)
        x_ = re.sub(r'(ord="\$\(slotPathKMD\)" degradeBehavior="hide" toolTip=")[^"]*"', r'\1Styres på maskinen, ikke fra SD-anlegget"', x_)
        slag.append(f"h{ki.split(':')[0]}_{n}")
    x_ = re.sub(r'layout="35\.0,65\.0,24\.0,24\.0"', 'layout="3.0,28.0,20.0,20.0"', x_)
    x_ = re.sub(r'(<PopupBinding\b[^>]*ord="\$\()slotPath[SA](\)")', r"\1slotPathPopup\2", x_)
    x_ = re.sub(r'layout="15\.0,35\.0,40\.0,40\.0"', 'layout="15.0,31.0,40.0,40.0"', x_).replace('layout="45.0,30.0,10.0,10.0"', 'layout="49.0,30.0,10.0,10.0"')
    x_ = x_.replace("</CanvasPane>", '  <BoundLabel layout="5.0,72.0,60.0,18.0" font="12.0pt Tahoma" foreground="#404040" textIconGap="0.0" mouseOver="highlight">\n        <BoundLabelBinding ord="$(slotPathC)" degradeBehavior="hide" popupEnabled="false" statusEffect="none">\n'
                    '          <ObjectToString name="text" format="%out.value%"/>\n        </BoundLabelBinding>\n        <PopupBinding ord="$(slotPathPopup)"/>\n        <ToolTipBinding ord="$(slotPathC)" degradeBehavior="hide" toolTip="Kapasitet nå&#xa;%out.value%"/>\n      </BoundLabel>\n\n    </CanvasPane>', 1)
    fil = "Include/maskin_" + ("_".join(slag) or "enkel") + ".px"
    ekstra[fil] = x_
    v = {"slotPathS": st, "slotPathA": al, "slotPathKMD": ki, "slotPathC": pa}
    var = "|".join([*(f"{k}=s:{nm._esc_var(ord_(m['sted'][o]) if o and o in m['sted'] else 'slot:NA')}" for k, o in v.items()), f"slotPathPopup=s:{nm._esc_var(ord_(m['mappe']) + '|view:Systembilde')}"])
    e = ET.Element("PxInclude", {"layout": f"{x:.1f},{y:.1f},70.0,100.0", "ord": f"file:^@MAPPE@/{fil}", "variables": var})
    ET.SubElement(e, "String", {"name": "Tag", "value": m["kode"]})
    return [e]


def vannfoler(o: str, x: float, y: float, side_: str, ord_, ekstra: dict[str, str]) -> list:
    """The water out of the machine or into it, on its pipe. The point is called what the maker called it, so the sensor of the
    module gets a name one can read."""
    from xml.etree import ElementTree as ET
    kort, navn_ = ("V", "Ut") if side_ == "ut" else ("H", "Inn")
    x_ = nk.modul_fil(f"px/beckhoff/TC2/include/sensor/inc_{kort}.px")
    if not x_:
        return []
    fil = f"Include/maskin_vann_{side_}.px"
    ekstra[fil] = re.sub(r'(<ObjectToString name="text" format=")%displayName%(")', rf"\1{navn_}\2", x_, count=1)
    return [ET.Element("PxInclude", {"layout": f"{x:.1f},{y:.1f},90.0,60.0", "ord": f"file:^@MAPPE@/{fil}", "variables": f"slotPath=s:{nm._esc_var(ord_(o))}|slotPathSp=s:{nm._esc_var('slot:NA')}"})]
