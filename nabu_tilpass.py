"""NABU: when a picture asks for a name the component does not have.

The module's includes and component views read their signals by name under a folder: $(slotPath)/SB_AU, slot:JP_Feil. A
controller that calls the same thing AO or Alarm leaves the picture empty, and no include family covers every spelling.
So each picture that is put on a component is compared with the points the component has. What it asks for and does not
find is looked up by what it means: an output, a start, a fault, a mode, for the pump, the valve or the fan. When there
is such a point under another name, a copy of the picture that asks for that name goes along in the package, in Include
for what sits in other pages and in Komponentbilder for what opens on a component, and is used in its place. One copy
serves every component with the same names. A picture that fits is left alone, so the plant uses the module wherever it
can.
"""
from __future__ import annotations

import functools
import posixpath
import re
import xml.etree.ElementTree as ET

import nabu_kilder as nk
import nabu_modul as nm

INC, KOMP = "Include", "Komponentbilder"
_ROLLE = {
    "UT": r"AU|AO|C|Aur|P[aå]a?drag|Gn|Out|Utg|RelPerf",
    "MODUS": r"Auto|AM|KMD|HOA|Vender|Modus|Sw",
    "MAN": r"Manuell|MAN|Man|ManVerdi",
    "START": r"DO|Start|S|BO|Cmd|Kommando|St",
    "DRIFT": r"Drift|D|Run|DI|Status|InD",
    "FEIL": r"Feil|A|Al|Alarm|AL|Fault|Err|Trip",
}
_ROLLE = {k: re.compile(f"(?:{v})", re.I if k in ("UT", "MAN") else 0) for k, v in _ROLLE.items()}
_ELLERS = {"DRIFT": ("START",), "START": ("DRIFT",)}                 # a pump with one signal shows it for both
_LIKE = (
    ("SpAkt", "SPK", "SP_Akt", "Sp_Akt", "SpK", "AktSp"), ("SpHoy", "SP2", "SP_Hoy", "SP"), ("SpLav", "SP1", "SP_Lav"),
    ("Energy", "kWh", "KWhTot", "Energi", "Energy_kWh", "MV1", "MWh"), ("KWhTot", "kWh", "Energy", "Energi"), ("Power", "kW", "Effekt", "SumWatt"), ("SumWatt", "kW", "Power", "Effekt"),
    ("Volum", "Volume", "m3", "Vol"), ("Flow", "m3h", "M3H", "FLOW", "Mengde"), ("TurTemp", "RT4", "RT401", "Tur", "FTemp"), ("ReturTemp", "RT5", "RT501", "Retur", "RTemp"),
    ("DiffTemp", "DT", "dT", "Diff"), ("M3H", "FLOW", "Flow", "MV_FLOW", "m3h"), ("POS", "Pos", "PV_POS", "MV_POS"), ("Virkningsgrad", "KV"), ("Virkningsgrad_Alarm", "KV_AL", "KV_Feil", "KV_A"),
    ("Frost", "FF", "Frost_Feil", "FrostVakt", "QT_A"), ("QT_DI", "QT", "QT_A", "Frost_Feil", "FrostEkst_Feil"), ("RP", "MV", "PV"), ("FiltAl", "A", "Feil", "Alarm"),
    ("Utekomp_rAkt", "SPK", "SP_Akt", "Utekomp_SPK"), ("Utekomp_Offsett", "Utekomp_Offset", "Utekomp_OffSett"), ("Err", "Feil", "A", "Alarm", "KomErr", "COM"),
)
_PRE = r"(SB|JP|JV|LX|LR|LV|LK|QT|XS|SM)"
_DATA = re.compile(r"Data[_/](?=\w)")                                  # the structure the signals came out of, not a part of what they are


@functools.lru_cache(maxsize=512)
def behov(sti: str) -> tuple[tuple[str, str], ...]:
    """What a module picture reads: ((variable or "" for the page's own folder, slot path under it), ...)."""
    return behov_xml(nk.modul_fil(sti) or "")


@functools.lru_cache(maxsize=512)
def behov_xml(x: str) -> tuple[tuple[str, str], ...]:
    ut = {(v, s) for v, s in re.findall(r'\$\((\w+)\)/([\w$/]+?)(?=[|"<]|/set)', x)}
    ut |= {("", re.sub(r"/set$", "", s)) for s in re.findall(r'ord="slot:([\w$][\w$/]*?)(?:\|[^"]*)?"', x)}
    ut |= {("", nm._dec(s)) for s in re.findall(r"=s:slot\$3a([\w$]+)", x) if s != "NA"}
    return tuple(sorted(ut))


def _del(navn: str) -> tuple[str, str | None]:
    """(the part it belongs to, what it is) of a slot name: SB_AU is (SB, UT), Drift is ("", DRIFT)."""
    m = re.match(_PRE + r"_(.+)$", navn)
    pre, rest = (m.group(1), m.group(2)) if m else ("", navn)
    for r, mm in _ROLLE.items():
        if mm.fullmatch(rest):
            return pre, r
    return pre, None


def finn(navn: str, har: set[str] | dict, hint: str = "") -> str | None:
    """The component's own name for what a picture calls `navn`, or None when it has no such thing.
    `hint` is the part in question (JP for $(slotJP4)), else the letters of the folder."""
    if navn in har:
        return navn
    lav = {h.lower(): h for h in har}
    if navn.lower() in lav:
        return lav[navn.lower()]
    for h in sorted(har):
        if _DATA.match(h) and _DATA.sub("", h, count=1) == navn:
            return h
    if m := re.fullmatch(r"Au([AB])", navn):                          # the speed of the one pump of two, as the bus says it
        return next((h for h in sorted(har) if re.fullmatch(rf"(?:Agg|Pumpe|JP)_?{m[1]}[_/](?:RelPerf|P[aå]a?drag|Speed|Hastighet|AU|AO|C)", h, re.I)), None)
    for g in _LIKE:
        if navn == g[0]:
            for a in g[1:]:
                if a in har:
                    return a
    pre, rolle = _del(navn)
    if rolle is None:
        return None
    vil = pre or hint
    kand = {h: _del(_DATA.sub("", h, count=1) if _DATA.match(h) else h) for h in har}
    for r in (rolle, *_ELLERS.get(rolle, ())):
        for h, (p, q) in sorted(kand.items()):
            if q == r and p and p == vil:
                return h
        # a name with no part of its own belongs to the folder it is in, not to a pump that sits beside the valve
        if not pre or pre == hint:
            for h, (p, q) in sorted(kand.items()):
                if q == r and not p:
                    return h
    return None


_BLOKK = re.compile(r"[ \t]*<(Picture|BoundLabel|Label|ImageButton)\b[^>]*?(?:/>|>.*?</\1>)\r?\n?", re.S)
_LEST = re.compile(r'<(?!ToolTip|Popup|Action)\w*Binding\b[^>]*?\bord="\$\((\w+)\)(?:/([^"|]*))?"[^>]*?(?:/>|>(.*?)</\w*Binding>)', re.S)


def _lyver(blokk: str) -> set[tuple[str, str]]:
    """The signals a widget says something untrue without: the yellow hand that only a value can hide, the lamp of a start signal, the words the
    module has standing there until a value comes. The symbol of a valve or a motor is true whether it has a signal or not."""
    hode = blokk[:blokk.index(">")]
    ut = set()
    for m in _LEST.finditer(blokk):
        if 'degradeBehavior="hide"' not in m[0][:m[0].index(">")]:
            gir = set(re.findall(r'<\w+ name="(visible|image|text)"', m[3] or ""))
            if ("visible" in gir and re.search(r'\b(image|text)="(?!null")[^"]', hode)) or ("image" in gir and re.search(r'\bimage="[^"]*/symbols/box/', hode)) or ("text" in gir and re.search(r'\btext="[^"]*[^"\s]', hode)):
                ut.add((m[1], m[2] or ""))
    return ut


@functools.lru_cache(maxsize=512)
def _uten(x: str) -> frozenset:
    """{(variable, name)} a picture can not be without, or it says something that is not so."""
    return frozenset(q for m in _BLOKK.finditer(x) for q in _lyver(m[0]))


# The yellow hand of the module goes away at state 3, where the Beckhoff programs have their Auto. Others count differently.
_HAAND = re.compile(r'(map="baja:Boolean )3=false;(?:[\d,]+=true;)?default=true;|(map="gx:Image )3=;default=([^";]*hand_yellow[^";]*);')
_VENDER = re.compile(r'<(\w*Binding)\b[^>]*?\bord="\$\((\w+)\)(?:/([^"|]*))?"(?:[^>]*[^/>])?>(.*?)</\1>', re.S)


@functools.lru_cache(maxsize=512)
def _hender(x: str) -> frozenset:
    """{(variable, name)} of the switches a picture shows a hand for."""
    return frozenset((m[2], m[3] or "") for m in _VENDER.finditer(x) if _HAAND.search(m[4]))


def _med_auto(x: str, auto: dict[tuple[str, str], str]) -> str:
    """The hands of a picture with the states that mean Auto on the switch they look at, and never a hand where the switch has no Auto."""
    def ny(m: re.Match) -> str:
        n = auto.get((m[2], m[3] or ""))
        if n is None:
            return m[0]
        return _HAAND.sub(lambda h: (f"{h[1]}{n or 3}=false;default={'true' if n else 'false'};" if h[1] else f"{h[2]}{n or 3}=;default={h[3] if n else 'null'};"), m[0])
    return _VENDER.sub(ny, x)


def autotilstander(punkter) -> dict[str, str]:
    """{path: "1" or "1,4", or "" for a switch with no Auto} for the switches where Auto is something else than 3; (path, [(number, words)])."""
    ut = {}
    for sti, tilst in punkter:
        if len(tilst) > 1:
            n = ",".join(str(i) for i, t in tilst if re.match(r"auto", t, re.I))
            if n != "3":
                ut[sti] = n
    return ut


class Bibliotek:
    """The adapted copies of one package: {file inside the plant's folder: xml}, one per picture and set of names."""

    def __init__(self, mappe: str, auto: dict[str, str] | None = None):
        self.mappe, self.filer, self._sett, self.auto = mappe, {}, {}, auto or {}

    def fil(self, sti: str, bytt: dict[tuple[str, str], str], slags: str, borte: frozenset = frozenset(), xml: str | None = None,
            auto: dict[tuple[str, str], str] | None = None) -> str:
        """The ord of a copy of module picture `sti` where the names in `bytt` are exchanged, and what would say something untrue without the
        signals in `borte` is taken out. With `xml` it is a picture that came with the page, `sti` is its place in the plant's folder."""
        nok = (sti, tuple(sorted(bytt.items())), tuple(sorted(borte)), tuple(sorted((auto or {}).items())))
        if nok in self._sett:
            return self._sett[nok]
        x = nk.modul_fil(sti) or "" if xml is None else xml
        if auto:
            x = _med_auto(x, auto)
        if borte:
            x = _BLOKK.sub(lambda m: "" if _lyver(m[0]) & borte else m[0], x)
        for (var, fra), til in sorted(bytt.items(), key=lambda i: -len(i[0][1])):
            if var:
                x = re.sub(rf"(\$\({var}\)/){re.escape(fra)}(?=[|\"<]|/set)", lambda m: m.group(1) + til, x)
            else:
                x = re.sub(rf'(ord="slot:){re.escape(fra)}(?=[|"]|/set)', lambda m: m.group(1) + til, x)
                x = re.sub(rf"(=s:slot\$3a){re.escape(nm._esc_var(fra))}(?=[|\"])", lambda m: m.group(1) + nm._esc_var(til), x)
        navn = sti.rsplit("/", 1)[-1][:-3]
        n = 1 + sum(1 for f in self.filer if re.match(rf"{slags}/{re.escape(navn)}(_\d+)?\.px$", f))
        f = f"{slags}/{navn}{'' if n == 1 else f'_{n}'}.px"
        ord_mod = "module://" + nk.modulnavn() + "/" + sti if xml is None else sti
        les = ", ".join(f"{b} for {a}" for (_, a), b in sorted(bytt.items()))
        hva = [f"Leser {les}, for det er det punktene heter her."] if bytt else []
        if borte:
            hva.append(f"Uten {', '.join(sorted({b or a for a, b in borte}))}, som ikke finnes her.")
        if auto:
            hva.append(f"Auto er tilstand {', '.join(sorted({n for n in auto.values() if n}))} her." if any(auto.values()) else "Venderen har ingen Auto her.")
        x = re.sub(r"(<px\b)", lambda m: f"<!-- NABU: kopi av {ord_mod}. {' '.join(hva)} -->\n" + m.group(1), x, count=1)
        self.filer[f] = x
        self._sett[nok] = f"file:^{self.mappe}/{f}"
        return self._sett[nok]


    def egen(self, navn: str, x: str, bytt: dict[str, str], mappe: str) -> str:
        """As fil, for a picture of the user's own (its text x): names under the page's folder exchanged."""
        nok = (navn, tuple(sorted(bytt.items())))
        if nok not in self._sett:
            for fra, til in sorted(bytt.items(), key=lambda i: -len(i[0])):
                x = re.sub(rf'(ord="slot:){re.escape(fra)}(?=[|"]|/set)', lambda m: m.group(1) + "\x00" + til, x)
            x = x.replace("\x00", "")
            n = 1 + sum(1 for f in self.filer if f.startswith(f"{mappe}/{navn}"))
            f = f"{mappe}/{navn}{'' if n == 1 else f'_{n}'}.px"
            self.filer[f] = x
            self._sett[nok] = f"file:^{self.mappe}/{f}"
        return self._sett[nok]


def _bytter(leser: tuple[tuple[str, str], ...], mappe_for, har_i) -> dict[tuple[str, str], str]:
    """{(variable, name asked for): the name that is there} for a picture that reads `leser`; mappe_for(variable) -> (folder, hint)."""
    ut = {}
    spurt: dict[str, set[str]] = {}
    for var, slot in leser:
        spurt.setdefault(var, set()).add(slot)
    for var, slot in leser:
        m = mappe_for(var)
        if not m:
            continue
        mappe, hint = m
        har = har_i(mappe)
        if not har or slot in har:
            continue
        ny = finn(nm._dec(slot), har, hint)
        if ny and ny != slot and ny not in spurt[var]:       # AO or SB_AO: the picture asks for both and shows the one there is
            ut[(var, slot)] = ny
    return ut


_INC = re.compile(r'<PxInclude\b[^>]*?>')


_TRE: list[tuple[set, int, dict[str, list[str]], dict[str, frozenset]]] = []


def _treet(kjente: set[str]) -> tuple[dict[str, list[str]], dict[str, frozenset]]:
    """What lies in each folder, and what has been asked about it. Every page of a plant asks about the same set of paths."""
    for k, n, barn, husk in _TRE:
        if k is kjente and n == len(kjente):
            return barn, husk
    barn, husk = {}, {}
    for o in kjente:
        barn.setdefault(o.rsplit("/", 1)[0], []).append(o)
    _TRE.insert(0, (kjente, len(kjente), barn, husk))
    del _TRE[2:]
    return barn, husk


_EGET = {"out", "status", "enabled", "facets", "fallback", "proxyExt", "Alarm", "Logg", "description"}               # what every point has under it


def side(xml: str, base: str, kjente: set[str], bib: Bibliotek, egne: dict[str, str] | None = None) -> str:
    """A page with every include that asks for missing names pointed at a copy that asks for the right ones. `egne` are the pictures that came
    with the page, {place in the plant's folder: xml}: they were made for another plant's names, and are looked at the same way."""
    barn, husk = _treet(kjente)
    foran = f"file:^{bib.mappe}/"

    def har_i(mappe: str) -> frozenset:
        if mappe not in husk:
            n, ut, ko = len(mappe) + 1, [], [mappe]
            while ko:
                for b in barn.get(ko.pop(), ()):
                    ut.append(b[n:])
                    ko.append(b)
            husk[mappe] = frozenset(ut)
        return husk[mappe]

    def bytt(m: re.Match) -> str:
        t = m.group(0)
        o = re.search(r'\bord="(?:local:\|)?module://\w+/(px/[^"]+\.px)"', t)
        v = re.search(r'\bvariables="([^"]*)"', t)
        eget = None
        if not o and egne and (o := re.search(rf'\bord="{re.escape(foran)}([^"]+\.px)"', t)):
            eget = egne.get(o.group(1))
            if eget is None or "NABU: kopi av" in eget:
                return t
        if not o or not v:
            return t
        x = nk.modul_fil(o.group(1)) or "" if eget is None else eget
        vars_, tomme = {}, set()
        for d in v.group(1).split("|"):
            k, _, s = d.partition("=")
            p = nm._dec(s[2:]) if s.startswith("s:") else ""
            p = re.sub(r"\|view:.*$", "", p.replace("station:|", ""))
            if p in ("", "slot:NA"):
                tomme.add(k)
            if p.startswith("slot:") and p != "slot:NA":
                p = p[5:]
                vars_[k] = posixpath.normpath(p if p.startswith("/") else base + "/" + p)

        def mappe_for(var: str):
            f = vars_.get(var)
            if not f or f not in kjente:
                return None
            h = re.search(r"(SB|JP|JV|LX)\d*$", var) or re.match(r"(SB|JP|JV|LX|LR|LV)", nm._dec(f.rsplit("/", 1)[-1]))
            return f, h.group(1) if h else ""
        b = _bytter(behov(o.group(1)) if eget is None else behov_xml(eget), mappe_for, har_i)
        # not said at all, a point or a folder that is not there, or a folder without this one in it
        borte = frozenset((k, s) for k, s in _uten(x) if (k, s) not in b and (k in tomme or k in vars_ and "/points/" in vars_[k] and (
            vars_[k] not in kjente and vars_[k].rpartition("/")[0] not in kjente or vars_[k] not in kjente and vars_[k].rsplit("/", 1)[-1] not in _EGET or vars_[k] in kjente and s and s not in har_i(vars_[k]))))
        auto = {(k, s): bib.auto[p] for k, s in _hender(x) if k in vars_ and (p := vars_[k] + (f"/{b.get((k, s), s)}" if s else "")) in bib.auto} if bib.auto else {}
        if not b and not borte and not auto:
            return t
        ny = bib.fil(o.group(1), b, INC, borte, eget, auto)
        return re.sub(r'\bord="[^"]*"', lambda _: f'ord="{ny}"', t, count=1)
    return _INC.sub(bytt, xml)


_FAST = ("text", "image")                                              # what a widget shows on its own, without a binding


def _uten_signal(m: re.Match) -> str:
    """A fan with no start, no running signal and no output: the include draws nothing then, so its symbol stands under it
    as it is, and the name and the alarm still come from the include."""
    t = m.group(0)
    o = re.search(r'\bord="(module://\w+)/(px/freeTag/include/(?:fan|compressor)/\w+\.px)"', t)
    if not o or any(f"slotPath{n}=s:slot$3aNA" not in t for n in "SDC" if f"slotPath{n}=" in t):
        return t
    x = nk.modul_fil(o.group(2)) or ""
    p = next((p for p in re.findall(r"<Picture\b[^>]*>", x) if re.search("/symbols/(fan|compressor)/", p)), None)
    lay, plass = re.search(r'layout="([^"]*)"', p) if p else None, re.search(r'\blayout="([^"]*)"', t)
    if not lay or not plass:
        return t
    (a, b, w, h), (X, Y) = (float(v) for v in lay.group(1).split(",")), [float(v) for v in plass.group(1).split(",")[:2]]
    bilde = re.search(r"/symbols/(?:fan|compressor)/\w+\.svg", p).group(0)
    return f'<Picture layout="{X + a:.1f},{Y + b:.1f},{w:.1f},{h:.1f}" image="{o.group(1)}{bilde}" scale="fitRatio"/>{t}'


_HEL_INC = re.compile(r"<PxInclude\b[^>]*?(?:/>|>.*?</PxInclude>)", re.S)


def _bilde_i_modulen(m: re.Match) -> str:
    """A card or a symbol that lay among the pictures of another plant: the module has its own of the same name."""
    navn = m.group(1).rsplit("/", 1)[-1]
    for q in (f"symbols/background/{navn}", f"symbols/background/card_{navn}"):
        if nk.modul_bytes(q):
            return f'image="module://{nk.modulnavn()}/{q}"'
    return 'image="null"'


def _uten_alt(m: re.Match) -> str:
    """A file from the plant a page was made for is not in this package: what asks for it goes."""
    t = m.group(0)
    return "" if re.search(r'\bord="file:\^(?!px/Bygg/)', t) else t


def rydd(xml: str, base: str, kjente: set[str]) -> str:
    """The last look at a page: nothing on it may ask for a point that is not there.

    A binding to a missing point goes, and the widget goes with it when that was all it had to show. An include keeps its
    place and gets slot:NA for what is missing, which is how the module says that a part is not there. `slot:device` is the
    controller, which has no such name from a point folder, so it is written as the way up to it. The action is /set."""
    def abs_(o: str) -> str | None:
        """The path when it is one this can judge: a point of the plant. None for all else."""
        o = re.sub(r"\|.*$", "", o.replace("station:|", ""), flags=re.S)
        if not o.startswith("slot:") or o in ("slot:", "slot:NA") or "$(" in o:
            return None
        o = o[5:]
        if not o.startswith("/") and not base:
            return None
        p = posixpath.normpath(o if o.startswith("/") else base + "/" + o)
        return p if "/points/" in p and not p.endswith("/NA") else None

    if base and 'ord="slot:device"' in xml and "/points/" in base:
        xml = xml.replace('ord="slot:device"', f'ord="slot:{"/".join([".."] * (base.split("/points/", 1)[1].count("/") + 2))}"')
    xml = re.sub(r'(\bord="[^"]*)/Set"', r'\1/set"', xml)
    # what the module's templates say to whoever draws by hand
    xml = re.sub(r'\s*<(?:Bound)?Label\b[^>]*text="[^"]*Delete this[^>]*/>', "", xml)
    xml = _HEL_INC.sub(_uten_alt, xml)
    xml = re.sub(r'\bimage="file:\^(?!px/Bygg/|images/)([^"]*)"', _bilde_i_modulen, xml)
    xml = _INC.sub(_uten_signal, xml)

    def dod(o: str) -> bool:
        p = abs_(re.sub(r"/set$", "", o))
        return p is not None and p not in kjente and not eget(p)

    def eget(p: str) -> bool:                                              # what every point has under it is the point's own
        mor, _, navn = p.rpartition("/")
        return mor in kjente and re.fullmatch(r"out|status|enabled|facets|fallback|in\d+|proxyExt|Alarm|Logg|description", navn) is not None

    ords = {o for o in re.findall(r'<\w*Binding\b[^>]*?\bord="([^"]*)"', xml) if dod(o)}

    def var(m: re.Match) -> str:
        o = "slot:" + nm._dec_var(m.group(3))
        p = abs_(o)
        if p is None or p in kjente or eget(p):
            return m.group(0)
        naer = min((q for q in kjente if q.startswith(p + "_") and "/" not in q[len(p):]), default=None) if m.group(1) == "slotPathPopup" else None
        if naer:                                                          # IK001 is IK001_S and IK001_A side by side: open the first of them
            return f"{m.group(1)}=s:{nm._esc_var('station:|slot:' + naer) if m.group(2) else nm._esc_var('slot:' + posixpath.relpath(naer, base))}"
        return f"{m.group(1)}=s:slot$3aNA"
    xml = re.sub(r'(\w+)=s:(station\$3a\$7c)?slot\$3a([^|"]+)', var, xml)
    if not ords:
        return xml
    try:
        rot = ET.fromstring(xml.encode("utf-8"))
    except ET.ParseError:
        return xml

    def gaa(e: ET.Element) -> None:
        for c in list(e):
            b = [x for x in c if x.tag.endswith("Binding")]
            dode = [x for x in b if x.get("ord") in ords]
            for x in dode:
                c.remove(x)
            if dode and len(dode) == len(b) and (not any(c.get(k) for k in _FAST) or any(y.get("name") == "visible" for x in dode for y in x)):
                e.remove(c)
                continue
            if dode and any(x.tag in ("ActionBinding", "ValueBinding", "BoundLabelBinding") for x in dode) and all(x.tag in ("ToolTipBinding", "PopupBinding") for x in b if x not in dode) and c.tag == "ImageButton":
                e.remove(c)                                                # a button that does nothing
                continue
            gaa(c)
    gaa(rot)
    ut = re.sub(r"^<\?xml[^>]*\?>\s*", "", ET.tostring(rot, encoding="us-ascii").decode("ascii"))
    return '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n' + ut


def visning(fil: str, mappenavn: str, har: set[str], bib: Bibliotek) -> str:
    """The view of a component folder: the module's own when it finds its names there, else a copy that does."""
    if not fil.startswith("module://"):
        return fil
    sti = fil.split("/", 3)[-1]
    h = re.match(r"(SB|JP|JV|LX|LR|LV)", mappenavn)
    b = _bytter(behov(sti), lambda var: ("", h.group(1) if h else "") if not var else None, lambda _: har)
    return bib.fil(sti, b, KOMP) if b else fil


# --------------------------------------------------------------------------- the cards under a picture
_PYNT = {"WebWidget", "Picture", "Line", "Rect"}


def _tall4(e: ET.Element) -> list[float] | None:
    try:
        v = [float(x) for x in (e.get("layout") or "").split(",")]
    except ValueError:
        return None
    return v if len(v) == 4 else None


def rene_kort(xml: str, base: str, kjente: set[str]) -> str:
    """The cards of a page with only what this plant has: a line that says SD-vender with nothing after it goes, so does a
    small heading with no lines left under it, a card with nothing but words, and Betjening over no cards at all. The lines
    that are left move together."""
    if not base:
        return xml
    try:
        rot = ET.fromstring(xml.encode("utf-8"))
    except ET.ParseError:
        return xml
    finnes = set(kjente)
    for p in kjente:
        while p and (p := p.rpartition("/")[0]) not in finnes:
            finnes.add(p)

    def lever(o: str) -> bool:
        """Whether there is something at this path. What cannot be judged from here is taken to be there."""
        o = re.sub(r"\|(?!slot:).*$", "", (o or "").replace("station:|", ""), flags=re.S)
        if o in ("", "slot:NA"):
            return False
        if not o.startswith("slot:") or "$(" in o:
            return True
        o = re.sub(r"/set$", "", o[5:])
        p = posixpath.normpath(o if o.startswith("/") else base + "/" + o)
        return "/points/" not in p or p in finnes or p.rpartition("/")[0] in kjente

    def art(e: ET.Element) -> str:
        """lever, dod, tekst or pynt."""
        if e.tag == "PxInclude":
            v = re.findall(r"=s:([^|]*)", e.get("variables") or "")
            return "lever" if not v or any(lever("slot:" + nm._dec_var(x)[5:] if nm._dec_var(x).startswith("slot:") else nm._dec_var(x)) for x in v) else "dod"
        if e.tag in ("CurrentDaySummary", "Bargraph") or (e.tag == "WebWidget" and "Chart" in (e.get("js") or "")):
            return "lever"
        if e.tag == "WebWidget":
            return "pynt"
        b = [x for x in e.iter() if x.tag.endswith("Binding")]
        if e.get("visible") == "false" and not any(x.get("name") == "visible" for x in e.iter()):
            return "dod"                                                  # drawn, and turned off for good
        if any(x.get("ord") and lever(x.get("ord")) for x in b if x.tag not in ("ToolTipBinding", "PopupBinding")) or (e.tag == "ImageButton" and any(lever(x.get("ord")) for x in b)):
            return "lever"
        if b and not (e.get("text") or "").strip():
            return "dod"
        return "tekst" if (e.get("text") or "").strip() else "dod" if e.tag in ("Label", "BoundLabel", "ImageButton") and not e.get("image") else "pynt"
    endret = False
    for flyt in rot.iter("FlowPane"):
        for rp in list(flyt):
            c = next(iter(rp.iter("CanvasPane")), None) if rp.tag == "ResponsivePane" else None
            try:
                w = float((c.get("viewSize") or "0,0").split(",")[0]) if c is not None else 0
            except ValueError:
                w = 0
            if not 280 <= w <= 520 or len(list(rp.iter("CanvasPane"))) > 1:
                continue
            ting = [(e, l, art(e)) for e in c if (l := _tall4(e))]
            midt = lambda l: l[1] + l[3] / 2
            liv = [l for _, l, a in ting if a == "lever"]
            tekster = [(e, l) for e, l, a in ting if a == "tekst" and "14.0pt" not in (e.get("font") or "") and "bold" not in (e.get("font") or "")]
            if not tekster:
                continue
            if not liv:
                flyt.remove(rp)
                endret = True
                continue
            har = lambda l: any(abs(midt(q) - midt(l)) < 11 for q in liv)
            rad = lambda e, l: (e.get("text") or "").lstrip()[:1] in "\u25cb\u25ef" or any(a == "dod" and abs(midt(q) - midt(l)) < 11 for _, q, a in ting)
            borte = [(e, l) for e, l in tekster if rad(e, l) and not har(l)]
            if not borte:
                continue
            vekk = {id(e) for e, _ in borte}
            # a small heading: words alone on a line, with lines under it that stand further in
            hoder = sorted(((e, l) for e, l in tekster if id(e) not in vekk and not har(l) and not rad(e, l)), key=lambda q: q[1][1])
            for i, (e, l) in enumerate(hoder):
                slutt = hoder[i + 1][1][1] if i + 1 < len(hoder) else 1e9
                under = [(q, m) for q, m in tekster if l[1] < m[1] < slutt and q is not e]
                if under and all(id(q) in vekk for q, _ in under) and not any(l[1] < midt(m) < slutt for m in liv):
                    vekk.add(id(e))
                    borte.append((e, l))
            rader: list[float] = []
            for _, l in borte:
                if not any(abs(midt(l) - r) < 11 for r in rader):
                    rader.append(midt(l))
            for e, l, a in ting:
                if id(e) in vekk or (a == "dod" and any(abs(midt(l) - r) < 11 for r in rader)):
                    c.remove(e)
                elif a != "pynt" or midt(l) > 50:
                    opp = 20.0 * sum(1 for r in rader if r < midt(l) - 5)
                    if opp and midt(l) > 45:
                        e.set("layout", f"{l[0]:.1f},{l[1] - opp:.1f},{l[2]:.1f},{l[3]:.1f}")
            endret = True
        # a section heading with nothing under it
        l = list(flyt)
        stor = lambda x: any("20.0pt" in (e.get("font") or "") and (e.get("text") or "") for e in x.iter("BoundLabel")) and sum(1 for _ in x.iter("BoundLabel")) == 1
        for i, x in enumerate(l):
            if x.tag == "ResponsivePane" and stor(x) and (i + 1 == len(l) or stor(l[i + 1])) and any((e.get("text") or "") == "Betjening" for e in x.iter("BoundLabel")):
                flyt.remove(x)
                endret = True
    if not endret:
        return xml
    ut = re.sub(r"^<\?xml[^>]*\?>\s*", "", ET.tostring(rot, encoding="us-ascii").decode("ascii"))
    return '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n' + ut
