"""NABO: build a Niagara .bog file from the rows NABO already holds.

A .bog is a zip with one file, file.xml. The XML here follows the patterns of
stations that were exported from Niagara 4: BACnet proxy points inside folders,
optional history and alarm extensions, nothing that writes a fallback.

Two things sit outside the public code on purpose:
  * the access code for the module: only a salted hash lives here;
  * local conventions (point types, extra slots): read from bog_profil.json,
    which stays out of version control. Without it the standard types are used.

Nothing in this file talks to a plant. It turns rows into a file.
"""
from __future__ import annotations

import hashlib
import hmac
import io
import functools
import json
import os
import re
import secrets
import time
import zipfile
from pathlib import Path

HER = Path(__file__).resolve().parent

# ---------------------------------------------------------------- access ---
# PBKDF2-HMAC-SHA256. Only the salt and the result are kept; the code itself is not in any file.
_SALT = "6e59ec7bd88eeb4acac666c23f57b4f2"
_HASH = "d7dec02dcdc409babed8fd0d9338e502cfb3b7c98940b4e7a8cbf0eac81c53aa"
_ITER = 240_000

_TOKENS: dict[str, float] = {}
_FEIL: list[float] = []
TOKEN_LEVETID = 12 * 3600


def _hash_av(pw: str, salt: str, iters: int = _ITER) -> str:
    return hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), bytes.fromhex(salt), iters).hex()


def _fasit() -> tuple[str, str, int]:
    # The self-test brings its own pair so the real one is never needed there.
    s, h = os.environ.get("NABE_BOG_SALT"), os.environ.get("NABE_BOG_HASH")
    if s and h:
        return s, h, int(os.environ.get("NABE_BOG_ITER", "1000"))
    return _SALT, _HASH, _ITER


def lag_hash(pw: str) -> tuple[str, str]:
    salt = secrets.token_hex(16)
    return salt, _hash_av(pw, salt)


def laas_opp(pw: str) -> tuple[str | None, str]:
    """(token, melding). Wrong codes are slowed down: five misses in a minute shuts the door for a minute."""
    naa = time.time()
    _FEIL[:] = [x for x in _FEIL if naa - x < 60]
    if len(_FEIL) >= 5:
        return None, "For mange forsøk. Vent ett minutt."
    salt, fasit, iters = _fasit()
    if not salt or salt.startswith("__") or not hmac.compare_digest(_hash_av(pw or "", salt, iters), fasit):
        _FEIL.append(naa)
        return None, "Feil kode."
    _FEIL.clear()
    tok = secrets.token_urlsafe(24)
    _TOKENS[tok] = naa + TOKEN_LEVETID
    return tok, ""


def token_ok(tok: str | None) -> bool:
    if not tok:
        return False
    for k in [k for k, v in _TOKENS.items() if v < time.time()]:
        _TOKENS.pop(k, None)
    return tok in _TOKENS


# ----------------------------------------------------------------- units ---
# Niagara's own encoding of units, as found in exported stations.
_ENHET = {
    "null": "u:null;;;;",
    "percent": "u:percent;%;;;",
    "celsius": "u:celsius;°C;(K);+273.15;",
    "kelvin": "u:kelvin;K;(K);;",
    "celsius degrees": "u:celsius degrees;Δ°C;(K);;",
    "pascal": "u:pascal;Pa;(m-1)(kg)(s-2);;",
    "kilopascal": "u:kilopascal;kPa;(m-1)(kg)(s-2);*1000.0;",
    "bar": "u:bar;bar;(m-1)(kg)(s-2);*100000.0;",
    "millibar": "u:millibar;mbar;(m-1)(kg)(s-2);*100.0;",
    "cubic meters per hour": "u:cubic meters per hour;m³/t;(m3)(s-1);*2.777777777777778E-4;",
    "cubic meter": "u:cubic meter;m³;(m3);;",
    "liter": "u:liter;L;(m3);*0.001;",
    "liters per second": "u:liters per second;L/s;(m3)(s-1);*0.001;",
    "cubic feet per minute": "u:cubic feet per minute;cfm;(m3)(s-1);*4.719474432E-4;",
    "parts per million": "u:parts per million;ppm;;*1.0E-6;",
    "percent relative humidity": "u:percent relative humidity;%RH;;;",
    "lux": "u:lux;lx;(m-2)(cd);;",
    "kilowatt": "u:kilowatt;kW;(m2)(kg)(s-3);*1000.0;",
    "watt": "u:watt;W;(m2)(kg)(s-3);;",
    "kilowatt hour": "u:kilowatt hour;kW-hr;(m2)(kg)(s-2);*3600000.0;",
    "megawatt hour": "u:megawatt hour;MWt;(m2)(kg)(s-2);*3.6E9;",
    "watt hour": "u:watt hour;W-hr;(m2)(kg)(s-2);*3600.0;",
    "volt": "u:volt;V;(m2)(kg)(s-3)(A-1);;",
    "ampere": "u:ampere;A;(A);;",
    "volt ampere": "u:volt ampere;VA;(m2)(kg)(s-3);;",
    "volt ampere reactive": "u:volt ampere reactive;var;(m2)(kg)(s-3);;",
    "hertz": "u:hertz;Hz;(s-1);;",
    "revolutions per minute": "u:revolutions per minute;rpm;(s-1);*0.10471975511965977;",
    "meters per second": "u:meters per second;m/s;(m)(s-1);;",
    "millimeter": "u:millimeter;mm;(m);*0.001;",
    "millisecond": "u:millisecond;ms;(s);*0.001;",
    "second": "u:second;s;(s);;",
    "minute": "u:minute;min;(s);*60.0;",
    "hour": "u:hour;hr;(s);*3600.0;",
    "day": "u:day;day;(s);*86400.0;",
}

# BACnet object type number -> (Niagara object-id name, proxy kind, data type, always writable)
_OBJ = {
    0: ("analogInput", "Numeric", "REAL", False),
    1: ("analogOutput", "Numeric", "REAL", True),
    2: ("analogValue", "Numeric", "REAL", None),
    3: ("binaryInput", "Boolean", "ENUMERATED", False),
    4: ("binaryOutput", "Boolean", "ENUMERATED", True),
    5: ("binaryValue", "Boolean", "ENUMERATED", None),
    13: ("multiStateInput", "Enum", "Unsigned", False),
    14: ("multiStateOutput", "Enum", "Unsigned", True),
    19: ("multiStateValue", "Enum", "Unsigned", None),
}
_MODUL = {"b": "baja", "bac": "bacnet", "c": "control", "a": "alarm", "h": "history"}

STANDARD = {"punkttype": "standard", "beskrivelseTyped": True, "ekstra": [], "device": "bac:BacnetDevice",
            "tuning": "", "pref": {}}


def les_profil() -> dict:
    """The local profile, if there is one. Same keys as STANDARD; anything missing falls back."""
    p = dict(STANDARD)
    f = HER / "bog_profil.json"
    try:
        if f.exists():
            p.update(json.loads(f.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        pass
    return p


# --------------------------------------------------------------- escaping ---
@functools.lru_cache(maxsize=65536)
def slot(n: str) -> str:
    """A name as Niagara writes it as a slot: anything but letters, digits and _ becomes $xx, and the first must be a letter:
    a digit or a _ there is escaped too. Niagara refuses the whole file for one name that breaks this."""
    ut = []
    for i, ch in enumerate(n):
        if ch.isascii() and (ch.isalpha() or i > 0 and (ch == "_" or ch.isdigit())):
            ut.append(ch)
        elif ord(ch) < 256:
            ut.append("$%02x" % ord(ch))
        else:                                                 # as Java counts them: a sign past FFFF is two
            b = ch.encode("utf-16-be", "replace")
            ut += ["$u%02x%02x" % (b[k], b[k + 1]) for k in range(0, len(b), 2)]
    return "".join(ut) or "$5f"


def fts(s: str) -> str:
    """Text inside a facets string: everything but plain letters, digits and _ is escaped."""
    return "".join(c if (c.isascii() and (c.isalnum() or c == "_")) else ("$%02x" % ord(c) if ord(c) < 256 else "$u%04x" % ord(c)) for c in s)


def namemap_v(s: str) -> str:
    """A shown name inside a NameMap: the five signs the map is written with take a backslash, and % starts a lookup unless it is doubled."""
    return re.sub(r"[\\{}=;]", lambda m: "\\" + m.group(), str(s).replace("%", "%%"))


def xml(s: str) -> str:
    ut = []
    for c in str(s):
        o = ord(c)
        if c == "&": ut.append("&amp;")
        elif c == "<": ut.append("&lt;")
        elif c == ">": ut.append("&gt;")
        elif c == '"': ut.append("&quot;")
        elif o < 32 and c not in "\t\n\r" or 0xD800 <= o <= 0xDFFF or o >= 0xFFFE: continue          # not allowed in XML, or more than Niagara's own reader takes
        elif o > 126 or o < 32: ut.append("&#x%x;" % o)
        else: ut.append(c)
    return "".join(ut)


def trygg_tekst(s: str) -> str:
    """Text for a Format property: % starts a lookup there, so it never goes in."""
    return re.sub(r"\s+", " ", str(s or "").replace("%", " prosent ")).strip()


# ------------------------------------------------------------------- tree ---
class N:
    __slots__ = ("n", "t", "v", "f", "h", "m", "barn")

    def __init__(self, n, t=None, v=None, f=None):
        self.n, self.t, self.v, self.f, self.h, self.m, self.barn = n, t, v, f, None, None, []

    def add(self, *b):
        self.barn.extend(b)
        return self


class Tre:
    def __init__(self):
        self.neste = 0

    def h(self, n: N) -> N:
        self.neste += 1
        n.h = "%x" % self.neste
        return n


def _skriv(n: N, ut: list, dyp: int) -> None:
    a = [f'n="{xml(n.n)}"']
    if n.h: a.append(f'h="{n.h}"')
    if n.f: a.append(f'f="{n.f}"')
    if n.m: a.append(f'm="{xml(n.m)}"')
    if n.t: a.append(f't="{xml(n.t)}"')
    if n.v is not None: a.append(f'v="{xml(n.v)}"')
    rykk = " " * dyp
    if not n.barn:
        ut.append(f"{rykk}<p {' '.join(a)}/>")
    else:
        ut.append(f"{rykk}<p {' '.join(a)}>")
        for b in n.barn:
            _skriv(b, ut, dyp + 1)
        ut.append(f"{rykk}</p>")


def _prefikser(rot: N, hon_modul: str | None) -> None:
    """The module prefix is declared on the first element, in document order, that uses it."""
    sett = {"b"}
    kjent = dict(_MODUL)
    def gaa(n: N):
        if n.t and ":" in n.t:
            pre = n.t.split(":", 1)[0]
            if pre not in sett:
                mod = kjent.get(pre) or (hon_modul if pre == hon_modul_pre[0] else None)
                if mod:
                    n.m = f"{pre}={mod}"
                    sett.add(pre)
        for b in n.barn:
            gaa(b)
    hon_modul_pre = [""]
    if hon_modul and ":" in hon_modul:
        hon_modul_pre[0], hon_modul = hon_modul.split(":", 1)
    rot.m = "b=baja"
    gaa(rot)


# ------------------------------------------------------------ row parsing ---
def _rad(f: list[str]) -> dict:
    f = list(f) + [""] * (34 - len(f))
    try: typ = int(f[4])
    except (TypeError, ValueError): typ = -1
    return {"anlegg": f[1], "enhet": f[2], "sti": f[3], "type": typ, "inst": f[5], "verdi": f[6],
            "enh": f[7], "des": f[8], "tilst": f[9], "beskr": f[10], "trend": f[11],
            "klasse": f[12], "alarmTekst": f[13], "alarmKilde": f[14], "navn": f[30], "fysisk": f[34] if len(f) > 34 else ""}


def _tilstander(s: str) -> list[tuple[int, str]]:
    ut = []
    for d in (s or "").split("|"):
        m = re.match(r"^\s*(\d+)\s*=(.*)$", d)
        if m: ut.append((int(m.group(1)), m.group(2).strip()))
    return ut


def vanlig_tekst(art: str, navn: str, beskr: str, alarm: bool) -> list[tuple[int, str]]:
    """The state texts a point gets when the device has none: what the plants write, by what the point is."""
    t, n = (beskr or "").lower(), (navn or "").lower()
    if art == "Boolean":
        if re.search(r"feil\b", t) or re.search(r"feil$", n):
            return [(0, "Normal"), (1, "Feil")]
        if alarm or re.search(r"alarm|utl[øo]st|frostfare|frostvakt|lekkasje|avvik", t):
            return [(0, "Normal"), (1, "Alarm")]
        if re.search(r"endebryter|\b[åa]pen\b|\b[åa]pent\b", t):
            return [(0, "Stengt"), (1, "Åpen")]
        return [(0, "Av"), (1, "På")]
    if art == "Enum" and (re.search(r"vender|auto\W+manuell|manuell\W+auto", t) or re.search(r"(^|_)(am|auto|hoa)$", n)):
        return [(1, "Av"), (2, "Manuell"), (3, "Auto")]
    return []


def _ms(trend: str, standard: int) -> int:
    m = re.search(r"(\d+):(\d+):(\d+)", trend or "")
    if not m: return standard
    return max(1000, (int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3))) * 1000)


# ------------------------------------------------------------------ build ---
VALG_STANDARD = {
    "nettverk": "BacnetNetwork",      # name of the network in the station (for history sources)
    "samlemappe": "",                 # optional folder around the devices
    "struktur": "ledd",               # ledd | enkel | flat
    "punktvisninger": "behov",        # behov | alle   (alarm and trend views where there is an alarm and a log, or on every point)
    "skrivbare": "alle",              # alle | utganger | ingen   (what becomes Writable)
    "logg": "trend",                  # trend | alle | ingen
    "loggIntervall": 300,             # seconds, when the row has none
    "loggKapasitet": 210240,
    "loggPrefiks": "",
    "visninger": True,               # px views on points, components and systems
    "systemVisninger": None,         # station path of a system folder -> the page drawn for it (filled in by NABU)
    "alarm": "merket",                # merket | ingen
    "alarmAnalog": "hopp",            # hopp | grenser
    "alarmLav": -40.0, "alarmHoy": 100.0,
    "alarmForsinkelse": 5, "alarmTilbake": 1,
    "alarmKlasseMal": "{bygg}_Pri_{n}",
    "bygg": "",
    "enheter": "kjente",              # kjente | ingen
    "enhetsId": True,                 # write the device's object id
    "profil": True,                   # use the local profile when there is one
}


_SDKODE = re.compile(r"^\s*SD\d[A-Z0-9]\s+")
_UTSTYRSORD = re.compile(r"^(Frekvensomf(?:ormer|\.)?|Ventilmotor|Spjeldmotor|Motorventil|Temperaturføler|Trykkgiver)\s+(?=[A-ZÆØÅ][^-]{2,40} - )")


def vis_tekst(beskr: str) -> str:
    """The description as the pictures should show it (nmDescription): without the alarm code the controller puts in
    front (SD2T), and without the kind of motor when the text goes on to say what it drives."""
    t = _SDKODE.sub("", str(beskr or "")).replace("\t", " ").strip()
    t = _UTSTYRSORD.sub("", t)
    return (t[:1].upper() + t[1:]) if t else str(beskr or "")


class Stedslotter(dict):
    """{station path: {slot name: text}}: Betjener on a system or a room, Plassering and Tavle on a controller. The pages
    show them with %Betjener%, and a page that asks for a slot that is not there shows an error in the station."""


def _valg(v: dict | None) -> dict:
    ut = dict(VALG_STANDARD)
    for k, x in (v or {}).items():
        if k in ut and x is not None and (ut[k] is None or isinstance(x, bool) == isinstance(ut[k], bool)):
            if isinstance(ut[k], (int, float)) and not isinstance(ut[k], bool):
                try: x = type(ut[k])(float(x))
                except (TypeError, ValueError): continue
            elif isinstance(ut[k], str):
                x = _celle(x)
            ut[k] = x
    bib = (v or {}).get("_bibliotek")
    ut["_bibliotek"] = bib if hasattr(bib, "filer") else None       # set by nabu_px, never by what came over the wire
    k_ = (v or {}).get("_kart")
    ut["_kart"] = k_ if hasattr(k_, "v2r") else None                 # a Statsbygg plant: set by nabu_px as well
    ut["_flerevis"] = ((v or {}).get("_flerevis") or {}) if ut["_kart"] else {}
    ut["_sbbog"] = ((v or {}).get("_sbbog") or {}) if ut["_kart"] else {}         # the folders behind the buttons of their pages
    sl = (v or {}).get("_stedslotter")
    ut["_stedslotter"] = sl if isinstance(sl, Stedslotter) else {}
    return ut


def _mapper(sti: str, struktur: str) -> tuple[list[str], str]:
    ledd = [x for x in str(sti).split(".") if x != ""] or ["_"]
    if struktur == "flat":
        return [], ".".join(ledd)
    if struktur == "enkel" and len(ledd) > 1:
        return [".".join(ledd[:-1])], ledd[-1]
    return ledd[:-1], ledd[-1]


def _modul_vis() -> str:
    """Where the module keeps its views, by the name the module on this PC has."""
    import nabu_kilder
    return f"module://{nabu_kilder.modulnavn()}/px/beckhoff/TC2/view"


def _sb_vis(fil: str) -> str:
    """A view of the family the module has for Statsbygg."""
    import nabu_kilder
    return f"module://{nabu_kilder.modulnavn()}/px/statsbygg/view/{fil}"


def modul_vis_fil(fil: str) -> str | None:
    """The view file as the module on this PC has it. Some module versions renamed a view (view_360_settings.px is
    view_360_settings_settings.px in newer ones): the closest name in the same folder is used, and a view the module
    does not have at all gives None, so no view points at nothing. Without the module the name is trusted."""
    import nabu_kilder
    filer = nabu_kilder.modul_filer()
    if not filer:
        return fil
    rot = "px/beckhoff/TC2/view/"
    if rot + fil in filer:
        return fil
    mappe, _, navn = (rot + fil).rpartition("/")
    stamme = navn[:-3] if navn.endswith(".px") else navn
    like = [f for f in filer if f.startswith(mappe + "/" + stamme + "_") and f.endswith(".px") and "/" not in f[len(mappe) + 1:]]
    # view_360_settings -> view_360_settings_settings before view_360_settings_utek
    sist = stamme.rsplit("_", 1)[-1]
    like.sort(key=lambda f: (not f.endswith(f"_{sist}.px"), len(f)))
    return like[0][len(rot):] if like else None


def _pxview(navn: str, fil: str):
    v = N(navn, "b:PxView")
    v.add(N("media", "b:TypeSpec", "hx:HxPxMedia"), N("pxFile", "b:Ord", _vis_ord(fil)))
    return v


def _tekstblokk(tre: Tre, navn: str, tekst: str) -> N:
    """A text the buttons of a Statsbygg page read: %text% of a block in the folder they open."""
    return tre.h(N(navn, "b:WsTextBlock")).add(N("text", None, tekst.replace("\n", "\\n")))


def _knappemapper(tre: Tre, mappe: dict, rot: str, sb: dict) -> None:
    """The ten buttons under a system picture are folders under the system, and a building has a button of its own."""
    for nk, node in mappe.items():
        o = rot + "".join("/" + slot(x) for x in nk)
        har = {b_.n for b_ in node.barn}
        for n, tittel, tips in sb.get("system", {}).get(o, ()):
            if n not in har:
                node.add(tre.h(N(n, "b:Folder")).add(_tekstblokk(tre, "tips", tips), _tekstblokk(tre, "tittel", tittel)))
        if o in sb.get("bygg", {}):
            tittel, tips, lenke = sb["bygg"][o]
            node.add(*(_tekstblokk(tre, n, t) for n, t in (("lenke", lenke), ("tips", tips), ("tittel", tittel)) if n not in har))
        if (t := sb.get("omrade", {}).get(o)) and "BetjeningsOmrade" not in har:
            node.add(tre.h(N("BetjeningsOmrade", "c:StringWritable")).add(N("fallback", "b:StatusString").add(N("value", None, trygg_tekst(t)))))


def _eiendommer(tre: Tre, sb: dict) -> N:
    """Drivers/Eiendommer: the pages that belong to no controller. A folder each, with its page and the words on its button."""
    alle: dict[str, N] = {"": tre.h(N("Eiendommer", "b:Folder"))}
    for sti, tittel, tips, fil in sb.get("eiendom", ()):
        if sti:
            alle[sti] = tre.h(N(sti.rsplit("/", 1)[-1], "b:Folder"))
            alle[sti.rpartition("/")[0]].add(alle[sti])
        if tittel:
            alle[sti].add(_tekstblokk(tre, "tips", tips), _tekstblokk(tre, "tittel", tittel))
        if fil:
            alle[sti].add(_pxview("Systembilde", fil))
    return alle[""]


def komponent_visninger(navn: str, beskr: str, i_360: bool) -> list[tuple[str, str]]:
    """The views a component folder gets, by the letters of its name and the words in its description: the same rules
    the import tool the plants are built with follows, so a pasted bog looks like one made there."""
    n, b = navn.upper(), (beskr or "").lower()
    if n.startswith("JP"):
        return [("Komponentbilde", "equipment/pump_double.px" if "_JP" in n else "equipment/pump_single.px")]
    if n.startswith("JV"):
        return [("Komponentbilde", "equipment/fan_single.px")]
    if n.startswith("SQ"):
        return [("Komponentbilde", "damper/mp/vav.px")]
    if n.startswith("SK"):
        return [("Komponentbilde", "damper/mp/cav.px")]
    if n.startswith("OE"):
        return [("Komponentbilde", "meters/view_thermal.px")]
    if n.startswith(("RE", "RF")):
        return [("Komponentbilde", "meters/view_electrical.px")]
    if n.startswith("RD") and i_360:
        return [("Komponentbilde", "equipment/filter.px")]
    if n.startswith(("LX", "LR")) and i_360:
        if "roterende varmegj" in b:
            return [("Komponentbilde", "equipment/heatexchanger.px")]
        if "vifte" in b:
            return [("Komponentbilde", "equipment/fan_single.px")]
        return []
    if n.startswith("SB"):
        if i_360:
            if "varmebatteri" in b:
                return [("Komponentbilde", "equipment/coil_heating_water.px")]
            if "kjølebatteri" in b or "kjolebatteri" in b:
                return [("Komponentbilde", "equipment/coil_cool_water.px")]
            return [("Komponentbilde", "equipment/valve.px")]
        if "kurs" in b:
            return [("Komponentbilde", "equipment/valve_radiator.px"), ("KomponentbildeUtekomp", "equipment/valve_radiator_utek.px"),
                    ("KomponentbildeSettings", "equipment/valve_radiator_settings.px"), ("KomponentbildeTidkanal", "equipment/valve_radiator_schedule.px")]
        return [("Komponentbilde", "equipment/valve.px")]
    if n.startswith("SYSTEM") and i_360:
        return [("Komponentbilde", "system/ventilation/view_360_settings.px"), ("Utekompensering", "system/ventilation/view_360_settings_utek.px")]
    return []


def _vis_ord(fil: str) -> str:
    return fil if fil.startswith(("module:", "file:")) else f"{_modul_vis()}/{fil}"


def _navn_under(node, foran: str = "") -> set[str]:
    """The slot names under a folder of the bog, with the folders between."""
    ut: set[str] = set()
    for b in node.barn:
        t = b.t or ""
        if re.search(r"(Point|Writable|Folder)$", t) and b.n:
            ut.add(foran + b.n)
            if t.endswith("Folder"):
                ut |= _navn_under(b, foran + b.n + "/")
    return ut


def _legg_visninger(mappe: dict, sti: str, beskr: dict, systemer: dict, bib=None, kart=None, flere=None) -> dict[str, list[tuple[str, str]]]:
    """Component and system pictures on the folders. A system gets the page NABU drew for it (systemer: station path of
    the folder -> file ord); a component gets the module's view, which reads its signals by relative path.
    Returns what was set: {station path: [(view, file)]}."""
    import re as _re
    ut: dict[str, list[tuple[str, str]]] = {}
    for nk, node in mappe.items():
        if not nk:
            continue
        o = "slot:/Drivers/" + sti + "/" + "/".join(slot(x) for x in nk)
        for vn, fil in (flere or {}).get(o, ()):
            node.add(_pxview(vn, fil))
            ut.setdefault(o, []).append((vn, fil))
        if o in systemer:                                  # V320_001 is a system in one folder, right under points
            node.add(_pxview("Systembilde", systemer[o]))
            ut.setdefault(o, []).insert(0, ("Systembilde", systemer[o]))
            continue
        if len(nk) < 2:
            continue
        if kart:                                          # 100501/3200/002/04/RTB02: their component folders, with the views made for them
            import nabu_kilder
            import nabu_statsbygg
            if _re.fullmatch(r"[A-ZÆØÅ]{3}\d{2,4}", nk[-1]) and not nk[-1].startswith("OU"):
                har = nabu_kilder.modul_filer()
                for vn, fil in nabu_statsbygg.visninger(nk[-1], beskr.get(nk, ""), nk[1].startswith("36")):
                    if not har or f"px/statsbygg/view/{fil}" in har:
                        node.add(_pxview(vn, _sb_vis(fil)))
                        ut.setdefault(o, []).append((vn, _sb_vis(fil)))
            continue
        if len(nk) >= 3 and nk[-1] == "Rom" and _re.fullmatch(r"56[34]", nk[-3]):              # the module's own room pages
            for vn, fil in (("Komponentbilde", "overview"), ("KomponentbildeTrendTemp", "trend_Temp"), ("KomponentbildeTrendCO2", "trend_CO2"), ("KomponentbildeSpjeld", "spjeld")):
                fil = modul_vis_fil(f"system/knxio/view_room_{fil}.px")
                if fil:
                    node.add(_pxview(vn, fil))
                    ut.setdefault(o, []).append((vn, _vis_ord(fil)))
            continue
        for i in range(len(nk) - 1):
            if _re.fullmatch(r"\d{3}", nk[i]) and _re.fullmatch(r"\d{2,3}|Diverse", nk[i + 1]):
                if i + 2 == len(nk) - 1 or (i + 3 == len(nk) - 1 and nk[i + 2] == "Diverse"):
                    for vn, fil in komponent_visninger(nk[-1], beskr.get(nk, ""), nk[i] == "360"):
                        fil = modul_vis_fil(fil)
                        if fil and bib is not None:
                            import nabu_tilpass
                            fil = nabu_tilpass.visning(_vis_ord(fil), nk[-1], _navn_under(node), bib)
                        if fil:
                            node.add(_pxview(vn, fil))
                            ut.setdefault(o, []).append((vn, _vis_ord(fil)))
                break
    return ut


_STYR = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufffe\uffff\ud800-\udfff\U00010000-\U0010ffff]")
# nothing one can see, and half of it no file may hold. The last are the signs past FFFF, emoji most of them: Niagara reads
# them as something else in a bog and cannot open a page that has one
_VALGTYPE = {"bilder": dict, "sys": dict, "planer": list, "bare": dict, "slotOverstyr": dict, "forsyning": dict, "enhet": dict, "svar": dict, "endringer": dict,
             "systemVisninger": dict, "romnavn": dict, "henger": dict, "linje": dict, "egne": list, "energiForm": str, "statsbygg": dict, "byggbilde": str, "adresse": str, "prefiks": str, "romsystem": str, "fasit": bool}


def _celle(x) -> str:
    if x is None or isinstance(x, (dict, list, tuple)):
        return ""
    if isinstance(x, float) and x.is_integer():
        x = int(x)
    x = str(x)
    return re.sub(r"[\t\r\n]+", " ", _STYR.sub("", x)) if not x.isascii() or not x.isprintable() else x


def rene_tekster(x):
    """Every text inside a set of choices, as _celle has it. A picture (data:) is left as it is."""
    if isinstance(x, str):
        return x if x.startswith("data:") or x.isascii() and x.isprintable() else _STYR.sub("", x)
    if isinstance(x, dict):
        return {k: rene_tekster(q) for k, q in x.items()}
    if isinstance(x, list):
        return [rene_tekster(q) for q in x]
    return x


def vask(spec: dict) -> dict:
    """The list as it may come from a hand-made file, made into what the rest can count on: text in every cell, a name, a
    number that can be a BACnet object. What cannot be a point is left out, and said (rapport feil)."""
    if spec.get("_vasket") is not None:
        return spec
    ut, feil = [], []
    for e in spec.get("enheter") or []:
        if not isinstance(e, dict):
            continue
        navn = _celle(e.get("navn")).strip() or "Enhet"
        try:
            inst = int(str(e.get("instans")).strip())
        except ValueError:
            inst = None
        rader = []
        for i, f in enumerate(e.get("rader") or [], 1):
            f = [_celle(x) for x in f] if isinstance(f, (list, tuple)) else []
            f += [""] * (34 - len(f))
            sti, typ, nr = f[3].strip(), f[4].strip(), f[5].strip()
            if not sti and not typ and not nr:
                continue                                       # an empty line
            if not re.search(r"\w", sti):
                feil.append(f"{navn}: rad {i} har ikke noe navn")
                continue
            if not nr.isdigit() or int(nr) > 4194302:
                feil.append(f"{navn}: {sti} har ikke et gyldig objektnummer ({nr or 'tomt'})")
                continue
            f[3], f[4], f[5] = sti, typ, str(int(nr))
            rader.append(f)
        ut.append(dict(e, navn=navn, instans=inst if inst is not None and 0 <= inst <= 4194302 else None, rader=rader))
    v = spec.get("valg")
    v = {k: rene_tekster(x) for k, x in v.items() if x is None or k not in _VALGTYPE or isinstance(x, _VALGTYPE[k])} if isinstance(v, dict) else {}
    if "sys" in v:
        v["sys"] = {k: x for k, x in (v["sys"] or {}).items() if isinstance(x, dict)}
    if "egne" in v:
        v["egne"] = [e for e in v["egne"] or [] if isinstance(e, dict)][:200]
    if "planer" in v:
        v["planer"] = [p for p in v["planer"] or [] if isinstance(p, dict)]
    if v.get("romsystem") and not re.fullmatch(r"56\d", v["romsystem"]):
        v.pop("romsystem")
    for k in ("bilder", "bare", "slotOverstyr", "forsyning", "enhet", "svar", "endringer", "romnavn", "henger", "linje"):
        if k in v and v[k] is None:
            v.pop(k)
    return dict(spec, enheter=ut, valg=v, anlegg=_celle(spec.get("anlegg")).strip(), _vasket=feil)


def bygg_bog(spec: dict) -> tuple[bytes, dict]:
    """spec = {"enheter": [{"navn", "instans", "rader": [[34 fields]...]}], "valg": {...}}"""
    return _bygg(spec, lag_fil=True)


def forhandsvis(spec: dict) -> dict:
    return _bygg(spec, lag_fil=False)[1]


def _bygg(spec: dict, lag_fil: bool) -> tuple[bytes, dict]:
    spec = vask(spec)
    v = _valg(spec.get("valg"))
    prof = les_profil() if v["profil"] else dict(STANDARD)
    hon = prof.get("punkttype") == "hon"
    hon_mod = prof.get("modul") if hon else None          # "pre:modul", from the profile
    typ_pre = prof.get("pointPrefix", "c")
    tre = Tre()
    rot = N("root", "b:UnrestrictedFolder")
    bygg = (v["bygg"] or "").strip()
    rapport: dict = {"enheter": [], "punkter": 0, "logger": 0, "alarmer": 0, "skrivbare": 0, "ukjenteEnheter": {},
                     "alarmklasser": {}, "navnekonflikt": [], "hoppetAlarm": 0, "utenTekst": 0, "lange": 0,
                     "dobbelObjekt": [], "mapper": 0, "forhandsvisning": [], "feil": list(spec["_vasket"])}
    ytre = rot
    if (v["samlemappe"] or "").strip():
        ytre = tre.h(N(slot(v["samlemappe"].strip()), "bac:BacnetDeviceFolder"))
        rot.add(ytre)
    navnebruk: set[str] = set()
    for e in spec.get("enheter", []):
        enavn = (e.get("navn") or "Enhet").strip() or "Enhet"
        rader = [_rad(f) for f in e.get("rader", [])]
        if not rader:
            continue
        eslot = slot(enavn)
        k = eslot; i = 2
        while k in navnebruk:
            k = f"{eslot}_{i}"; i += 1
        navnebruk.add(k); eslot = k
        dev = tre.h(N(eslot, prof.get("device", STANDARD["device"])))
        ytre.add(dev)
        info = tre.h(N("alarmSourceInfo", "a:AlarmSourceInfo")).add(
            N("sourceName", "b:Format", "%parent.parent.displayName% %parent.displayName%"),
            N("toOffnormalText", "b:Format", "%lexicon(driver:pingFail)%"),
            N("toNormalText", "b:Format", "%lexicon(driver:pingSuccess)%"))
        dev.add(info)
        if v["enhetsId"] and e.get("instans") not in (None, "", 0):
            dev.barn.insert(0, N("objectId", "bac:BacnetObjectIdentifier", f"device:{int(e['instans'])}"))
        pts = tre.h(N("points", "bac:BacnetPointDeviceExt"))
        dev.add(pts)
        mappe: dict[tuple, N] = {(): pts}
        mappe_beskr: dict[tuple, str] = {}
        brukt: dict[tuple, set] = {}
        navnmap: dict[tuple, dict] = {}
        slotsti = f"{v['nettverk'] or 'BacnetNetwork'}"
        if (v["samlemappe"] or "").strip():
            slotsti += "/" + slot(v["samlemappe"].strip())
        slotsti += f"/{eslot}/points"
        ant = 0
        # a folder and a point share one namespace: a point "1" next to a folder "1" would be a duplicate slot in Niagara
        mappenavn: dict[tuple, set] = {}
        for r in rader:
            if r["type"] in _OBJ:
                ml, _ = _mapper(r["sti"], v["struktur"])
                for i_, m_ in enumerate(ml):
                    mappenavn.setdefault(tuple(ml[:i_]), set()).add(slot(m_))
        for r in rader:
            if r["type"] not in _OBJ:
                rapport["feil"].append(f"{enavn}: {r['sti']} har ukjent objekttype {r['type']}")
                continue
            obj, art, dtype, alltid = _OBJ[r["type"]]
            mapper, punkt = _mapper(r["sti"], v["struktur"])
            # folders
            nokkel: tuple = ()
            forelder = pts
            for m_ in mapper:
                nokkel = nokkel + (m_,)
                if nokkel not in mappe:
                    ms = slot(m_)
                    nm = N(ms, "bac:BacnetPointFolder")
                    tre.h(nm)
                    # displayNames sit on the parent folder and map child slot name -> shown name
                    if ms != m_:
                        navnmap.setdefault(nokkel[:-1], {})[ms] = m_
                    forelder.add(nm)
                    mappe[nokkel] = nm
                    rapport["mapper"] += 1
                forelder = mappe[nokkel]
            # name, unique inside its folder
            ps = slot(punkt)
            bruktHer = brukt.setdefault(nokkel, set())
            bruktHer |= mappenavn.get(nokkel, set())
            ps0 = ps; n = 2
            while ps in bruktHer:
                ps = f"{ps0}_{n}"; n += 1
            if ps != ps0:
                rapport["navnekonflikt"].append(f"{enavn}: {r['sti']}")
            bruktHer.add(ps)
            if ps != punkt:
                navnmap.setdefault(nokkel, {})[ps] = punkt
            if len(ps) > 60:
                rapport["lange"] += 1
            # inputs are read-only; outputs are writable unless you say none; values follow the choice
            if alltid is True:
                sk = v["skrivbare"] != "ingen"
            elif alltid is None:
                sk = v["skrivbare"] == "alle"
            else:
                sk = False
            if hon:
                tnavn = f"{typ_pre}:{prof.get('pointPrefix2', 'HonBacnet')}{art}{'Writable' if sk else 'Point'}"
            else:
                tnavn = f"c:{art}{'Writable' if sk else 'Point'}"
            pt = tre.h(N(ps, tnavn))
            tilst = _tilstander(r["tilst"])
            # facets
            if art == "Numeric":
                try: des = int(float(r["des"] or 0))
                except ValueError: des = 0
                enh = (r["enh"] or "").strip().lower()
                if re.search(r"\btt\.mm\b", str(r["beskr"] or ""), re.I):                 # a time of day written as a number: 9.37 is 09:37, so both digits, and no unit
                    des, enh = max(des, 2), ""
                if v["enheter"] == "ingen" or not enh:
                    u = _ENHET["null"]
                elif enh in _ENHET:
                    u = _ENHET[enh]
                else:
                    u = _ENHET["null"]
                    rapport["ukjenteEnheter"][enh] = rapport["ukjenteEnheter"].get(enh, 0) + 1
                fac = f"units={u}|precision=i:{max(0, des)}|min=d:-inf|max=d:+inf"
                vfac = fac
            elif art == "Boolean":
                nul = next((t for i, t in tilst if i == 0), "")
                en = next((t for i, t in tilst if i == 1), "")
                if not (nul or en):
                    rapport["utenTekst"] += 1
                    (_, nul), (_, en) = vanlig_tekst(art, punkt, r["beskr"], bool(r["klasse"]))
                fac = f"trueText=s:{fts(en or 'true')}|falseText=s:{fts(nul or 'false')}"
                vfac = fac
            else:
                if not tilst:
                    rapport["utenTekst"] += 1
                    tilst = vanlig_tekst(art, punkt, r["beskr"], bool(r["klasse"])) or [(1, "Verdi 1"), (2, "Verdi 2")]
                fac = "range=E:{" + ",".join(f"{fts(t)}={i}" for i, t in tilst) + "}"
                vfac = fac
            pt.add(N("facets", "b:Facets", fac))
            if sk:
                rapport["skrivbare"] += 1
            px = tre.h(N("proxyExt", f"bac:Bacnet{art}ProxyExt"))
            px.add(N("deviceFacets", "b:Facets", "priPV=b:true|statusFlags=b:true" if sk else "statusFlags=b:true"))
            if prof.get("tuning"):
                px.add(N("tuningPolicyName", None, prof["tuning"]))
            px.add(N("objectId", "bac:BacnetObjectIdentifier", f"{obj}:{int(float(r['inst'] or 0))}"),
                   N("dataType", None, dtype))
            pt.add(px)
            beskr = trygg_tekst(r["beskr"] or r["navn"] or punkt)
            if nokkel:
                mappe_beskr[nokkel] = (mappe_beskr.get(nokkel, "") + " " + beskr.lower())[:2000]
            pt.add(N("description", "b:String" if prof.get("beskrivelseTyped", True) else None, beskr))
            ekstra_ = list(prof.get("ekstra", []))
            if v["visninger"] and "nmDescription" not in ekstra_:
                ekstra_.append("nmDescription")                  # the list pages and popups show this one
            for ex in ekstra_:
                if ex == "nmDescription":
                    pt.add(N("nmDescription", "b:String", vis_tekst(beskr)))
                elif ex == "btgPath":
                    pt.add(N("btgPath", "b:String", r["sti"], f="r"))
            if v["_kart"]:                                        # what the Statsbygg includes show, instead of the names of the slots
                import nabu_statsbygg
                for tn_, tv_ in nabu_statsbygg.tfm(r["sti"], r["fysisk"]).items():
                    pt.add(N(tn_, "b:String", trygg_tekst(tv_)))
            # history
            logg = v["logg"] == "alle" or (v["logg"] == "trend" and bool(r["trend"]))
            if logg:
                ms = _ms(r["trend"], int(v["loggIntervall"]) * 1000)
                hn = {"Numeric": ("Numeric", "Double"), "Boolean": ("Boolean", "Boolean"), "Enum": ("Enum", "DynamicEnum")}[art]
                he = tre.h(N("Logg", f"h:{hn[0]}IntervalHistoryExt"))
                he.add(N("enabled", None, "true"))
                kjede = []
                for dyp in range(len(mapper) + 1):
                    kjede.append("%" + "parent." * (dyp + 1) + "displayName%")
                kjede.reverse()
                navnf = ((v["loggPrefiks"] + " ") if v["loggPrefiks"] else "") + "%" + "parent." * (len(mapper) + 3) + "displayName%_" + "_".join(kjede)
                hc = tre.h(N("historyConfig", "h:HistoryConfig"))
                he.add(N("historyName", "b:Format", navnf), hc)
                pathordl = "/".join([slot(x) for x in mapper] + [ps])
                hc.add(N("source", "b:OrdList", f"station:|slot:/Drivers/{slotsti}/{pathordl}/Logg"),
                       N("sourceHandle", "b:Ord", f"h:{he.h}"),
                       N("recordType", "b:TypeSpec", f"history:{hn[0]}TrendRecord"),
                       N("schema", "h:HistorySchema", f"timestamp,baja:AbsTime;trendFlags,history:TrendFlags;status,baja:Status;value,baja:{hn[1]}"),
                       N("capacity", "h:Capacity", f"1:{int(v['loggKapasitet'])}"),
                       N("interval", "h:CollectionInterval", f"false:{ms}"),
                       N("valueFacets", "b:Facets", vfac))
                he.add(N("interval", "b:RelTime", str(ms)))
                pt.add(he)
                rapport["logger"] += 1
            # alarm
            if v["alarm"] == "merket" and str(r["klasse"]).strip() not in ("", "0"):
                kl = str(r["klasse"]).strip()
                algo = None
                if art == "Boolean":
                    algo = tre.h(N("offnormalAlgorithm", "a:BooleanChangeOfStateAlgorithm"))
                elif art == "Numeric" and v["alarmAnalog"] == "grenser":
                    algo = tre.h(N("offnormalAlgorithm", "a:OutOfRangeAlgorithm")).add(
                        N("highLimit", None, repr(float(v["alarmHoy"]))), N("lowLimit", None, repr(float(v["alarmLav"]))))
                if algo is None:
                    rapport["hoppetAlarm"] += 1
                else:
                    kn = (v["alarmKlasseMal"] or "{bygg}_Pri_{n}").replace("{bygg}", bygg or (spec.get("anlegg") or "") or r["anlegg"] or "Anlegg").replace("{n}", kl)
                    kn = slot(kn)
                    rapport["alarmklasser"][kn] = rapport["alarmklasser"].get(kn, 0) + 1
                    tekst = trygg_tekst(r["alarmTekst"] or beskr)
                    kilde = trygg_tekst(r["alarmKilde"])
                    al = tre.h(N("Alarm", "a:AlarmSourceExt"))
                    al.add(N("timeDelay", "b:RelTime", str(int(float(v["alarmForsinkelse"]) * 1000))),
                           N("timeDelayToNormal", "b:RelTime", str(int(float(v["alarmTilbake"]) * 1000))),
                           N("sourceName", "b:Format", kilde or "%parent.parent.displayName% %parent.displayName%"),
                           N("toOffnormalText", "b:Format", tekst), N("toNormalText", "b:Format", tekst),
                           tre.h(N("faultAlgorithm", "a:FaultAlgorithm")), algo,
                           N("alarmClass", None, kn))
                    pt.add(al)
                    rapport["alarmer"] += 1
            if v["visninger"]:
                digital = art in ("Boolean", "Enum")
                grunn = f"{_modul_vis()}/point/{'digital' if digital else 'analog'}"
                fire = {"Punktbilde": f"{grunn}.px", "PunktbildeAlarm": f"{grunn}Alarm.px", "PunktbildeTrendTabell": f"{grunn}TrendTable.px", "PunktbildeSettings": f"{grunn}Settings.px"}
                if v["_kart"]:
                    fire = {k_: _sb_vis(x_) for k_, x_ in nabu_statsbygg.PUNKT.items()}
                har_alarm = any(b_.n == "Alarm" for b_ in pt.barn)
                pt.add(_pxview("Punktbilde", fire["Punktbilde"]))
                alle4 = v.get("punktvisninger") == "alle"
                if har_alarm or alle4:
                    pt.add(_pxview("PunktbildeAlarm", fire["PunktbildeAlarm"]))
                if logg or alle4:
                    pt.add(_pxview("PunktbildeTrendTabell", fire["PunktbildeTrendTabell"]))
                pt.add(_pxview("PunktbildeSettings", fire["PunktbildeSettings"]))
            forelder.add(pt)
            ant += 1
            rapport["punkter"] += 1
            if len(rapport["forhandsvisning"]) < 14:
                rapport["forhandsvisning"].append("/".join(mapper + [punkt]) if mapper else punkt)
        rot_ = "slot:/Drivers/" + slotsti
        for nk_, node_ in [*mappe.items(), (None, dev)]:
            o_ = rot_.rsplit("/points", 1)[0] if nk_ is None else rot_ + "".join("/" + slot(x) for x in nk_)
            for n_, t_ in (v["_stedslotter"].get(o_[5:]) or {}).items():
                if not any(b_.n == n_ for b_ in node_.barn):
                    node_.add(N(n_, "b:String", trygg_tekst(t_)))
        if v["visninger"]:
            rapport.setdefault("visninger", {}).update(_legg_visninger(mappe, slotsti, mappe_beskr, v.get("systemVisninger") or {}, v.get("_bibliotek"), v["_kart"], v["_flerevis"]))
        if v["_sbbog"]:
            _knappemapper(tre, mappe, "/Drivers/" + slotsti, v["_sbbog"])
        # displayNames, as one NameMap in each folder that has children whose slot name differs
        for nk, mp in navnmap.items():
            mappe_n = mappe.get(nk)
            if mappe_n is None:
                continue
            verdi = "{" + "".join(f"{k}={namemap_v(x)};" for k, x in mp.items()) + "}"
            mappe_n.barn.insert(0, N("displayNames", "b:NameMap", verdi))
        rapport["enheter"].append({"navn": enavn, "slot": eslot, "punkter": ant})
        # object ids that appear twice
        sett: set[str] = set()
        for r in rader:
            k = f"{r['type']}:{r['inst']}"
            if k in sett:
                rapport["dobbelObjekt"].append(f"{enavn}: {r['sti']}")
            sett.add(k)
    if v["_sbbog"]:
        rot.add(_eiendommer(tre, v["_sbbog"]))
    if not lag_fil:
        return b"", rapport
    _prefikser(rot, hon_mod)
    ut = ['<?xml version="1.0" encoding="UTF-8"?>',
          '<bajaObjectGraph version="4.0" reversibleEncodingKeySource="none" FIPSEnabled="false" reversibleEncodingValidator="[null.1]=" >']
    # the root keeps no name attribute, like an exported folder
    ut.append('<p m="b=baja" t="b:UnrestrictedFolder">')
    for b in rot.barn:
        _skriv(b, ut, 1)
    ut.append("</p>")
    ut.append("</bajaObjectGraph>")
    data = "\n".join(ut) + "\n"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("file.xml", data.encode("utf-8"))
    rapport["storrelse"] = len(data)
    return buf.getvalue(), rapport


# ------------------------------------------------------------- validation ---
_SLOTNAVN = re.compile(r"(?:[A-Za-z]|\$[0-9a-fA-F]{2}|\$u[0-9a-fA-F]{4})(?:[A-Za-z0-9_]|\$[0-9a-fA-F]{2}|\$u[0-9a-fA-F]{4})*")


def valider(bog: bytes) -> list[str]:
    """What the sheet of checks in the delivery notes asks for: loads, unique handles, prefixes declared first, no fallback."""
    import xml.etree.ElementTree as ET
    feil: list[str] = []
    try:
        z = zipfile.ZipFile(io.BytesIO(bog))
        data = z.read("file.xml").decode("utf-8")
    except Exception as e:
        return [f"Ikke en gyldig zip med file.xml: {e}"]
    try:
        rot = ET.fromstring(data.encode("utf-8"))
    except ET.ParseError as e:
        return [f"XML lastes ikke: {e}"]
    alle_h: set[str] = set()
    for el in rot.iter("p"):
        h = el.get("h")
        if h:
            if h in alle_h:
                feil.append(f"Handle brukt to ganger: {h}")
            alle_h.add(h)
    # and one with a name it cannot have: a letter first, then letters, digits, _ and what is written as $xx
    for el in rot.iter("p"):
        n_ = el.get("n")
        if n_ is not None and not _SLOTNAVN.fullmatch(n_):
            feil.append(f"Ugyldig navn: {n_ or '(tomt)'}")
    # Niagara refuses a file with two slots of the same name under one parent ("Duplicate slot")
    for el in rot.iter("p"):
        navn: dict[str, int] = {}
        for b in el:
            if b.tag == "p" and b.get("n"):
                navn[b.get("n")] = navn.get(b.get("n"), 0) + 1
        for n_, k_ in navn.items():
            if k_ > 1:
                feil.append(f"Duplicate slot {n_} under {el.get('n') or 'root'}")
    dekl: dict[str, str] = {"b": "baja"}
    def gaa(el):
        # a declaration holds for the rest of the document, from the element that carries it
        m = el.get("m")
        if m:
            p, _, mod = m.partition("=")
            dekl[p] = mod
        t = el.get("t")
        if t and ":" in t and t.split(":", 1)[0] not in dekl:
            feil.append(f"Modulprefiks ikke deklarert før bruk: {t}")
        if el.get("n") == "fallback" and el.get("t") != "b:StatusString":        # a text no controller gets
            feil.append("Fallback funnet")
        if el.get("n") == "sourceHandle" and (el.get("v") or "").replace("h:", "") not in alle_h:
            feil.append(f"sourceHandle peker på ukjent handle {el.get('v')}")
        for b in el:
            gaa(b)
    gaa(rot[0] if len(rot) else rot)
    return feil
