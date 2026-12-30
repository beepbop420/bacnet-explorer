"""NABU: what the points are, which slot names fit the modules, and the pictures drawn around them.

Everything here is built from the 34-field Variabel rows that NABO holds. Nothing reaches a plant.
The pictures are drawn as a plain list of shapes, so the same list becomes the .px file and the
preview in the page: what you look at is what is written.
"""
from __future__ import annotations

import contextlib
import functools
import re
import threading
import xml.etree.ElementTree as ET
import unicodedata
from pathlib import Path
from xml.sax.saxutils import quoteattr

import nabo_bog as nb
import nabu_kilder
import nabu_fasit as nf


def _modulnavn() -> str:
    """The module's name as stations know it (module://<name>/...), read from the module on this PC."""
    return nabu_kilder.modulnavn()


SYSTEMER = {"310": "Tappevann", "320": "Varme", "330": "Kjøling", "340": "Sprinkler", "360": "Ventilasjon",
            "370": "Kulde", "380": "Prosess", "400": "Elkraft", "430": "Belysning", "500": "Tele",
            # and the ones that turn up beside them, by the building parts table
            "234": "Porter", "237": "Solavskjerming", "263": "Takluker", "331": "Brannslokking", "332": "Sprinkler", "333": "Vanntåke", "334": "Brannslokking", "335": "Brannslokking", "339": "Brannslokking",
            "350": "Prosesskjøling", "369": "Røykavtrekk", "432": "Hovedfordeling", "433": "Elkraftfordeling", "434": "Automatikkfordeling", "442": "Lys", "443": "Nødlys",
            "453": "Varmekabler", "461": "Nødstrøm", "462": "UPS", "471": "Solcelleanlegg", "542": "Brannsentral", "543": "Adgang og innbrudd", "563": "Romkontroll", "564": "Romkontroll", "621": "Heis", "622": "Rulletrapp",
            "712": "Drenering", "744": "Utelys", "745": "Utvendig elvarme"}
# Components by the letters in front of the number (TFM-style).
KOMP = {"JV": "vifte", "JW": "vifte", "LK": "vifte", "FV": "vifte", "JP": "pumpe", "SB": "ventil", "SM": "ventil", "SV": "ventil",
        "RT": "foler", "RF": "foler", "RY": "foler", "RP": "foler", "QT": "foler", "QD": "foler", "QP": "foler",
        "LV": "batteri", "LX": "batteri", "VGV": "veksler", "KA": "veksler", "XS": "bryter", "XA": "bryter",
        "JK": "kompressor", "JKZ": "kompressor", "JPA": "pumpe", "RG": "foler"}
# What each module slot is, and the words in a point name that point to it. First match wins.
SLOT_ORD = [
    ("KMD", r"\b(vender|kmd|hand.?auto|auto.?man|driftsvelger|modus)\b", "enum"),
    ("MAN", r"manuell|manuelt", "num"),
    ("MDT", r"driftstid|driftstimer|timeteller|\bmdt\b", "num"),
    ("SERVICE_A", r"service", "bool"),
    ("FF", r"frost", "bool"),
    ("A", r"alarm|feil|trip|vakt|fault|utl[øo]st|overlast|filter|brann|r[øo]yk", "bool"),
    ("SPK", r"kalkulert|aktivt.?(b[øo]r|sett)|b[øo]rverdi.?kalk", "num"),
    ("SP", r"settpunkt|b[øo]rverdi|\bsp\b|setpoint", "num"),
    ("KV", r"virkningsgrad|gjenvinn", "num"),
    ("C", r"p[åa]drag|styresignal|ventilstilling|turtall|utsignal|\bcmd\b|\bc\b", "num"),
    ("S", r"start|stopp|\bdrift\b|status|g[åa]r|tilbakemelding|\bgang\b|k[øo]rer", "bool"),
    ("MV", r"m[åa]ling|temperatur|\btemp\b|f[øo]ler|\bmv\b|\bpv\b", "num"),
]
MODUL_SLOTS = {"S", "D", "C", "KMD", "MAN", "MDT", "A", "A1", "A2", "A3", "AL", "AL1", "AL2", "KV_AL", "FF", "SERVICE_A",
               "RST", "COM", "MV", "MV1", "MV2", "MV3", "MV4", "MV5", "MV6", "PV", "SP", "SP1", "SP2", "SP_MAX", "SPK",
               "SPA", "AG", "KV", "FKJ_S"}


# a plant that numbers finer than the main systems (361.005, 322.001, 375.001) has the same kinds of systems under those numbers
_FIN = re.compile(r"3[1-7][1-9]")
_LUFTIG = re.compile(r"(JV|LK|LX|LV|VGV|SM|RY|SF)\d|(Sply|Supply|Exh|Return|Extract)[A-Z]", re.A)
_SPRINKLER = ("33", "34")


def familie(s: dict) -> str:
    """What kind of system it is, whatever it is numbered: 361 and 365 with a fan are air handling, 322 is heating."""
    n = s["nummer"]
    if not _FIN.fullmatch(n) or n[:2] in _SPRINKLER:
        return n
    if n[:2] == "36":
        return "360" if sum(bool(_LUFTIG.match(k["navn"] or "")) or any(_LUFTIG.match(p["orig"]) for p in k["punkter"]) for k in s["komp"].values()) >= 2 else n
    return n[:2] + "0"


def tolk_tag(tag: str) -> dict:
    """360.001.JV401.Start  or  A_320_031_A126_RT05_PV -> system, nr, kurs-gruppe, komponent, slot."""
    ut = dict(_tolk_tag(str(tag)))
    ut["ledd"] = list(ut["ledd"])
    return ut


@functools.lru_cache(maxsize=65536)
def _tolk_tag(tag: str) -> dict:
    deler = [d for d in re.split(r"[._]", tag) if d != ""]
    ut = {"system": "", "nr": "", "ledd": [], "komp": "", "slot": "", "type": "", "tall": "", "pre": ""}
    i = next((k for k, d in enumerate(deler) if re.fullmatch(r"\d{3}", d)), None)
    v = next((k for k, d in enumerate(deler[:-2]) if re.fullmatch(r"[A-Z]3[1-7]\d|s[1-9]\d\d", d) and re.fullmatch(r"\d{3}", deler[k + 1])), None)
    if v is not None and (i is None or i == v + 1):
        deler[v], i = deler[v][1:], v              # V320_001: the system with a letter in front, one folder in the station
    if i is None:
        ut["slot"] = deler[-1] if deler else ""
        if len(deler) > 1:
            ut["komp"] = deler[-2]
    else:
        ut["system"] = deler[i]
        ut["pre"] = ".".join(deler[:i])     # a building or block letter in front, kept as it is: not every plant has one
        rest = deler[i + 1:]
        if rest and re.fullmatch(r"\d{2,4}|\dXX", rest[0]):             # 563.1XX: the rooms of the first floor in one
            ut["nr"] = rest[0]; rest = rest[1:]
        if len(rest) >= 2:
            ut["komp"] = rest[-2]; ut["ledd"] = rest[:-2]; ut["slot"] = rest[-1]
        elif rest:
            ut["slot"] = rest[-1]
    _sett_type(ut)
    return ut


_NR_KOMP = re.compile(r"(\d{2,5})_([A-ZÆØÅ]{2}\d{2,3}\w*)")


@functools.lru_cache(maxsize=65536)
def _tokens_t(t: str) -> tuple[str, ...]:
    if "." not in t and not any(re.fullmatch(r"[A-Z]?\d{3}|[A-ZÆØÅ]{2,3}\d{2,4}\w*|SYSTEM", x) for x in t.split("_")):
        return (re.sub(r"\s+", " ", t),) if t else ()                  # ALM_COOLER_LOCK_F is one name, not four folders
    r_ = [x.strip() for x in (t.split(".") if "." in t else t.split("_")) if x.strip()]
    d = [re.sub(r"\s+", "_", x) for x in r_[:-1]] + r_[-1:]      # the stations keep the spaces of a name, two of them as well
    if "." in t and len(d) > 2 and "_" in d[1] + d[2]:           # 360.003_SK403.VOL: the number and the component got the wrong mark between them
        ut: list[str] = []
        for i, x in enumerate(d):
            m = _NR_KOMP.fullmatch(x) if i < 3 and i < len(d) - 1 else None
            ut += list(m.groups()) if m else [x]
        d = ut
    return tuple(d)


def _tokens(tag: str) -> list[str]:
    return list(_tokens_t(str(tag).strip()))


def _vanlige(spec: dict) -> list[dict]:
    """The controllers named the plant's own way. One that carries Statsbygg's marks among them says nothing about the others."""
    k = spec.get("_kart")
    return [e for e in spec.get("enheter", []) if not (k and not k.hele and k.har((e.get("navn") or "Enhet").strip() or "Enhet"))]


def _anleggsprefiks(spec: dict) -> str:
    """The location the plant writes in front (+[21]AB) when it is a location code and stands on some of the tags: the
    controllers that leave it out get it too, so one building is one folder. Plain letters (A, CDE) are a block, and a
    block is only known where it is written."""
    fast = (spec.get("valg") or {}).get("prefiks")
    if isinstance(fast, str) and fast != "auto":
        return fast.strip().strip(".")
    fra: dict[str, int] = {}
    alle = 0
    for e in _vanlige(spec):
        for f in e.get("rader", []):
            d = _tokens(f[3] if len(f) > 3 else "")
            if d and _hode_lengde(d):
                alle += 1
                p = _prefiks_av(d)
                if p and re.search(r"[+\[]", p):
                    fra[p] = fra.get(p, 0) + 1
    if not fra or sum(fra.values()) < max(20, 0.05 * alle):
        return ""
    return max(fra, key=lambda p: (("[" in p), fra[p]))


def _vaner(spec: dict) -> dict:
    """How this plant writes its tags, where the plants differ: whether a sensor is a folder (RT402.PV) or a name (RT402)."""
    mappe = navn = 0
    kjol: dict[str, int] = {}                          # what the plant calls the first cooling unit of a room: LC001 or LC601
    rom: set[str] = set()
    for e in _vanlige(spec):
        for f in e.get("rader", []):
            t = str(f[3] if len(f) > 3 else "")
            if g := re.search(r"\.(LC[06]01)\b", t):
                kjol[g.group(1)] = kjol.get(g.group(1), 0) + 1
            m = re.search(r"\d{3}[._]\d{2,4}[._](?:Diverse[._])?(?:RT|RP|RY|RH|RF|QT|QD|QP|RD)\d+\s*(?:[._](\w+))?$", t)
            if ".Rom." in t and (g := re.search(r"\b56[34]\.(\w+)\.Rom\.", t)):
                rom.add(g.group(1))
            if m:
                if m.group(1) in ("PV", "MV"):
                    mappe += 1
                elif not m.group(1):
                    navn += 1
    return {"foler_mappe": mappe > navn, "rom_mappe": len(rom) >= 10, "kjol": max(kjol, key=kjol.get) if kjol and max(kjol.values()) >= 5 else "LC601"}


def _hode_lengde(d: list[str]) -> int:
    """How many leading tokens are building letters, system and number. 0 when the tag does not look like a system tag."""
    return _hodet(tuple(d))


@functools.lru_cache(maxsize=65536)
def _hodet(d: tuple[str, ...]) -> int:
    i = 0
    if len(d) > 2 and re.search(r"[+\[]", d[0]) and d[1].upper() == "SYSTEM":
        return 2                                # +[21]AB.SYSTEM: the location, then what belongs to the whole controller
    q = next((k for k, x in enumerate(d[:3]) if re.fullmatch(r"\d{3}", x)), None)
    if q is not None and q > 0 and q < len(d) - 1 and all(not re.fullmatch(r"\d{2,4}", x) for x in d[:q]):
        i = q                                   # whatever stands before the system is the building: AB, +[21]AB, CDE
    while i < len(d) - 1 and i < 2 and re.fullmatch(r"[A-Za-z]{1,4}", d[i]) and d[i].upper() != "SYSTEM":
        i += 1
    j = i
    if j < len(d) and d[j].upper() == "SYSTEM":
        return j + 1
    n = 0
    while j < len(d) and n < 2 and re.fullmatch(r"\d{2,5}|\dXX|\d{4,5}_\d" + (r"|U\d" if n else ""), d[j]):
        j += 1
        n += 1
    return j if j > i else 0


def _rom_deler(x: str) -> list[str]:
    """A026/A159 and A154_A156 are two rooms in one folder, A026/159 (the repeated letter dropped). SK41/51 is a pair
    of VAV boxes, SK41_51."""
    m = re.fullmatch(r"([A-Za-z]\d+)[/_]([A-Za-z]?)(\d+)", x)
    if m and (not m.group(2) or m.group(2).upper() == m.group(1)[0].upper()) and (m.group(2) or len(m.group(3)) > 1):          # R140_1 is a part of room 140
        return [f"{m.group(1)}/{m.group(3)}"]
    m = re.fullmatch(r"([A-Za-z]{2,}\d+)[/](\d+|[A-Za-z]{2,}\d+)", x)
    if m and not re.fullmatch(r"(RT|GT|RP)\d+/[A-Z]{2}\d+", x):        # RT403/GT1 is one sensor with two names
        return [f"{m.group(1)}_{m.group(2)}"]
    return [x]


def _prefiks_av(d: list[str]) -> str:
    return _forstavelse(tuple(d))


@functools.lru_cache(maxsize=65536)
def _forstavelse(d: tuple[str, ...]) -> str:
    k = next((q for q, x in enumerate(d) if re.fullmatch(r"\d{2,5}", x)), 0)
    return ".".join(d[:k])


def _prefiks_regler(tagger: list, anlegg: str = "") -> tuple[str, dict]:
    """The building letters of a device: (the one the loose tags get, a map to the spelling each variant is written as).
    +_21_AB, +[21]AB and AB are one building. A tag with no letters gets them only when a good share of the tags have them."""
    fra: dict[str, int] = {}
    uten = 0
    for t in tagger:
        d = _tokens(t)
        if not d or not _hode_lengde(d):
            continue
        p = _prefiks_av(d)
        if p:
            fra[p] = fra.get(p, 0) + 1
        else:
            uten += 1
    if anlegg:
        fra[anlegg] = fra.get(anlegg, 0) + uten + 1
    if not fra:
        return "", {}
    nok = lambda x: re.sub(r"[\W_]", "", x).upper()
    kanon = {}
    for p in fra:
        gruppe = [q for q in fra if nok(q) and (nok(q) == nok(p) or (nok(q).endswith(nok(p)) and re.search(r"[\d\W_]", q)))] or [p]
        lengst = max(gruppe, key=lambda q: (len(nok(q)), fra[q]))
        kanon[p] = max((q for q in gruppe if nok(q) == nok(lengst)), key=lambda q: fra[q])
    topp = max(fra, key=fra.get)
    if anlegg:
        return anlegg, {p: anlegg if nok(k) == nok(anlegg) or not re.search(r"[+\[]", k) and nok(anlegg).endswith(nok(k)) else k for p, k in kanon.items()}
    felles = kanon[topp] if sum(fra.values()) >= 0.4 * (sum(fra.values()) + uten) else ""
    return felles, kanon


def _med_prefiks(d: list[str], felles: str, kanon: dict) -> str:
    p = _prefiks_av(d)
    if not p and not re.fullmatch(r"\d{2,5}", d[0]) and "SYSTEM" in [x.upper() for x in d[1:3]]:          # A.SYSTEM.OU001: the letters stand there already
        return ".".join([kanon.get(".".join(d[:i]), ".".join(d[:i])) if (i := [x.upper() for x in d].index("SYSTEM")) else ""] + d[i:])
    rest = d[p.count(".") + 1:] if p else d          # +_21_AB is one part, however many marks it has in it
    if p:
        p = kanon.get(p, p)
    elif felles and (d[0].upper() != "SYSTEM" or re.search(r"[+\[]", felles)):      # a block letter is not put on the plant-wide SYSTEM signals
        p = felles
    return ".".join(([p] if p else []) + rest)


def _talldeler(x: str) -> list[str]:
    ut = []
    while m := re.match(r"(\d+)_(?=.)", x):
        ut.append(m.group(1))
        x = x[m.end():]
    return ut + [x]


def stasjon_deler(tag: str, sb_for=None, rom_for=None) -> tuple[list[str], str]:
    """Folders and slot the way the stations built from these tags have them: the first part after the system is the
    folder (a component, a room), everything after it is one slot joined with _, and a lone signal goes to Diverse.
    The heating curve (Utekomp) with no component of its own sits in the first shunt valve of its system. In a room
    system, where the number is the room, the signals sit straight in the room's folder."""
    d = _tokens(tag)
    if not d:
        return [], "_"
    j = _hode_lengde(d)
    if j == 0:                                                      # MP.BUS.1_5_M3H: the places on a bus are folders
        d = d[:1] + [q for x in d[1:] for q in _talldeler(x)]
    elif len(d) - j == 2 and re.fullmatch(r"[A-ZÆØÅ]{2,3}\d{2,4}\w*", d[j]) and re.match(r"\d+_", d[-1]):
        t_ = _talldeler(d[-1])
        return d[:j + 1] + t_[:-1], t_[-1]                           # SI401.1_AM and SI401.2_AM
    if j == 0 or j >= len(d):
        komp = lambda x: re.fullmatch(r"[A-ZÆØÅ]{2,3}\d{2,4}\w*", x)
        return (d[:-1] + ["Diverse"] if len(d) == 3 and not komp(d[1]) and not re.search(r"[+\[]", d[0]) else d[:-1]), d[-1]
    head, rest = d[:j], d[j:]
    system = head[-1].upper() == "SYSTEM"
    if len(rest) == 1:
        return (head if system or (rom_for and rom_for(head)) else head + ["Diverse"]), rest[0]
    if system:
        return (head + rest[:-1] + ["Diverse"] if len(rest) == 2 else head + rest[:-1]), rest[-1]
    if rest[0].lower() == "utekomp" and len(rest) == 3 and rest[2].startswith("Utekomp_"):
        return head + rest[:2], rest[2]                               # the curve of one named thing
    if rest[0].lower() == "utekomp" and sb_for:
        sb = sb_for(head)
        if sb:
            return head + [sb], "_".join(rest)
    if len(rest) > 2 and re.fullmatch(r"Plan_\w+", rest[0]):             # 563.Plan_5.05_30.SQ401.SP: floor, room, component
        return head + rest[: min(3, len(rest) - 1)], "_".join(rest[min(3, len(rest) - 1):])
    mapper = _rom_deler(rest[0])
    if len(rest) > 2 and rest[1] == "Diverse":
        return head + mapper + ["Diverse"], "_".join(rest[2:])
    k = 1
    while k < len(rest) - 1 and mapper[-1].lower() == "rom":          # Rom is a folder of its own, the room follows
        mapper += _rom_deler(rest[k])
        k += 1
    if k < len(rest) - 1 and re.fullmatch(r"[A-Za-z]{2,}\d+", rest[0]) and re.fullmatch(r"\d{2,3}", rest[k]):
        mapper = [f"{rest[0]}_{rest[k]}"]                              # SK402.502: the pair of VAV boxes is one folder
        k += 1
    elif k < len(rest) - 1 and (a_ := re.fullmatch(r"(J[PV])\d+", rest[0])) and re.fullmatch(a_.group(1) + r"\d+", rest[k]):
        mapper = [f"{rest[0]}_{rest[k]}"]                              # JP501.JP502: twin pumps
        k += 1
    while k < len(rest) - 1 and re.fullmatch(r"\d+", rest[k]):
        mapper.append(rest[k])
        k += 1
    if k < len(rest) - 1 and re.fullmatch(r"[A-Z]", rest[k]) and re.fullmatch(r"[A-Za-z]\d{2,}", mapper[-1]):
        mapper[-1] += rest[k]                                         # A219.A is the room A219A
        k += 1
    return head + mapper, "_".join(rest[k:])


def _sett_type(ut: dict) -> None:
    m = re.fullmatch(r"([A-Za-zÆØÅæøå]+?)(\d+)", ut["komp"] or "")
    ut["type"], ut["tall"] = "", ""
    if m:
        pre = m.group(1).upper()
        ut["type"] = KOMP.get(pre) or KOMP.get(pre[:2], "")
        ut["tall"] = m.group(2)


_GRENSE = re.compile(r"h[øo]y|lav|max|min|grense|vav|nedre|[øo]vre|hyst|diff", re.I)


def _slotvalg(slot: str, beskr: str, art: str, komptype: str = "") -> tuple[str, str] | None:
    """The module slot that fits this point, or None when nothing is certain."""
    tekst = f"{slot} {beskr}".lower()
    for navn, mønster, grunnart in SLOT_ORD:
        if re.search(mønster, tekst):
            if grunnart == "bool" and art not in ("bool", "enum"):
                continue
            if grunnart == "enum" and art != "enum":
                continue
            if grunnart == "num" and art == "bool":
                continue
            if navn in ("SP", "SPK", "C", "MV", "KV") and _GRENSE.search(tekst):
                continue
            if navn == "MV" and komptype != "foler":
                continue
            return navn, f"«{slot}» og «{beskr}»".strip() if beskr else f"«{slot}»"
    return None


def _art(typ: int) -> str:
    return {0: "num", 1: "num", 2: "num", 3: "bool", 4: "bool", 5: "bool", 13: "enum", 14: "enum", 19: "enum"}.get(typ, "num")


def analyser(spec: dict) -> dict:
    """Group the points into systems, components and circuits, and propose slot names for the modules."""
    v = nb._valg(spec.get("valg"))
    overstyr = (spec.get("valg") or {}).get("slotOverstyr") or {}
    bruk_slot = (spec.get("valg") or {}).get("slotNavn", "modul") == "modul" and (spec.get("valg") or {}).get("oppsett", "modul") != "stasjon"
    systemer: dict[str, dict] = {}
    forslag: list[dict] = []
    enheter: list[dict] = []

    def delt(r: dict) -> dict:
        """The tag taken apart. In the folder of a machine the dots alone do it: the maker's own names are full of _."""
        d = r["sti"].split(".") if r["maskin"] else []
        i = d.index(r["maskin"]) if r["maskin"] in d[2:-1] else 0
        if i < 2:
            return tolk_tag(r["sti"])
        t = {"system": d[i - 2], "nr": d[i - 1], "ledd": d[i:-2], "komp": d[-2], "slot": d[-1], "type": "", "tall": "", "pre": ".".join(d[: i - 2])}
        _sett_type(t)
        return t
    for e in spec.get("enheter", []):
        navn = (e.get("navn") or "Enhet").strip() or "Enhet"
        rader = e.get("rader", [])
        enheter.append({"navn": navn, "instans": e.get("instans"), "punkter": len(rader)})
        alle: dict[tuple, set] = {}
        lest = [(r, delt(r)) for r in map(nb._rad, rader)]                  # each tag read once
        siste: dict[tuple, set] = {}
        for r, t in lest:
            siste.setdefault((t["komp"], t["nr"], t["system"]), set()).add(r["sti"].split(".")[-1].upper() if "." in r["sti"] else re.split(r"[._]", r["sti"])[-1].upper())
        for r, t in lest:
            t = dict(t)
            art = _art(r["type"])
            nokkel = f"{navn}|{r['sti']}"
            slot0 = t["slot"]
            rolle = None
            if t["komp"].lower() == "diverse" and not r["maskin"]:
                # a single signal kept in Diverse: RT90, SM001_A, QD40 ... the part before _ is the component
                a_, _, b_ = slot0.partition("_")
                t["komp"] = a_
                _sett_type(t)
                rolle = b_ or ("A" if art == "bool" else "MV")
            ny = slot0
            valg = overstyr.get(nokkel)
            if valg == "-":
                pass
            elif valg:
                ny = valg
            elif bruk_slot and not r["maskin"] and slot0.upper() not in MODUL_SLOTS:
                s = _slotvalg(slot0, r["beskr"], art, t["type"])
                if s:
                    ny = s[0]
                    forslag.append({"key": nokkel, "komp": t["komp"], "fra": slot0, "til": ny, "grunn": s[1]})
            kk = (navn, t["system"], t["nr"], tuple(t["ledd"]), t["komp"])
            if kk not in alle:
                alle[kk] = set(siste.get((t["komp"], t["nr"], t["system"]), ()))
            brukt = alle[kk]
            if ny != slot0 and not valg:
                kand, n = ny, 0
                while kand.upper() in brukt:
                    n += 1
                    if ny.upper() != "A" or n > 3:
                        kand = slot0
                        break
                    kand = f"A{n}"
                ny = kand
                if ny != slot0:
                    brukt.add(ny.upper())
                if forslag and forslag[-1]["key"] == nokkel:
                    if ny == slot0:
                        forslag.pop()
                    else:
                        forslag[-1]["til"] = ny
            s_id = t["system"] or "-"
            key = (f"{s_id}.{t['nr']}" if t["nr"] else s_id) + (f" {r['maskin']}" if r["maskin"] else "")
            sy = systemer.setdefault(key, {"id": key, "system": s_id, "nummer": s_id, "nr": t["nr"], "navn": SYSTEMER.get(s_id, "Annet"),
                                           "komp": {}, "enheter": set()})
            sy["enheter"].add(navn)
            if r["maskin"]:
                sy.setdefault("maskin", {})[navn] = r["maskin"]
            kn = ".".join(t["ledd"] + [t["komp"]]) if t["komp"] else "(uten komponent)"
            ko = sy["komp"].setdefault(kn, {"navn": t["komp"] or kn, "ledd": t["ledd"], "type": t["type"], "tall": t["tall"],
                                            "punkter": []})
            ko["punkter"].append({"key": nokkel, "orig": slot0, "slot": ny, "navn": r["navn"] or r["sti"], "beskr": r["beskr"],
                                  "art": art, "type": r["type"], "pre": t["pre"], "rolle": rolle or ny, "enhet": navn, "sti": r["sti"], "alarm": str(r["klasse"]).strip() not in ("", "0"),
                                  "tekst": r["tilst"], "enh": r["enh"], "des": r["des"], "obj": f"{r['type']}:{r['inst']}",
                                  "trend": bool(r["trend"]), "rad": {k_: r[k_] for k_ in ("klasse", "meldt", "grense", "trend", "selv")}})
    for sy in systemer.values():
        sy["enheter"] = sorted(sy["enheter"])
        if (typ := familie(sy)) != sy["system"]:
            sy["system"], sy["navn"] = typ, SYSTEMER[typ] if sy["navn"] == "Annet" else sy["navn"]
        sy["kurser"] = _kurser(sy)
    return {"systemer": _per_enhet(list(systemer.values())), "enheter": enheter, "forslag": forslag}


def _per_enhet(systemer: list[dict]) -> list[dict]:
    """The same ventilation system number on several controllers is several air handling units. A picture draws one unit,
    so those systems are split, one per controller, and the id says which."""
    ut: list[dict] = []
    for sy in systemer:
        if sy["system"] not in ("360", "320", "330", "310", "370") or len(sy["enheter"]) < 2:
            ut.append(sy)
            continue
        for dev in sy["enheter"]:
            komp = {}
            for kn, ko in sy["komp"].items():
                pk = [p for p in ko["punkter"] if p["enhet"] == dev]
                if pk:
                    komp[kn] = dict(ko, punkter=pk)
            if komp:
                ny = dict(sy, id=f"{sy['id']} {dev}", enheter=[dev], komp=komp, dev=dev)
                ny["kurser"] = _kurser(ny)
                ut.append(ny)
    return ut


def _kurser(sy: dict) -> list[dict]:
    """Circuits in a heating or cooling system: the components that share the last two digits (JP401, SB401, RT401 are one)."""
    kurser: dict[str, dict] = {}
    for kn, ko in sy["komp"].items():
        if sy["system"] not in ("320", "330", "310"):
            continue
        if ko["type"] not in ("pumpe", "ventil", "foler", "bryter", "batteri"):
            continue
        id_ = (ko["tall"] or "")[-2:] or "00"
        if ko["ledd"]:
            id_ = ".".join(ko["ledd"]) + ":" + id_
        k = kurser.setdefault(id_, {"id": id_, "navn": f"Kurs {id_.split(':')[-1]}", "komp": []})
        k["komp"].append(kn)
    return sorted(kurser.values(), key=lambda k: k["id"])


# --------------------------------------------------------------------------- the drawing
class Tegning:
    def __init__(self, w: int, h: int, navn: str):
        self.w, self.h, self.navn, self.f = w, h, navn, []

    def linje(self, x1, y1, x2, y2, c="#404040", w=3.0, stiplet=False):
        self.f.append({"t": "line", "x1": x1, "y1": y1, "x2": x2, "y2": y2, "c": c, "w": w, "st": stiplet})

    def boks(self, x, y, w, h, c="grey", stiplet=True, fyll=""):
        self.f.append({"t": "rect", "x": x, "y": y, "w": w, "h": h, "c": c, "st": stiplet, "fyll": fyll})

    def sirkel(self, x, y, w, h, c="#404040", fyll=""):
        self.f.append({"t": "ell", "x": x, "y": y, "w": w, "h": h, "c": c, "fyll": fyll})

    def poly(self, pts, c="#404040", fyll=""):
        self.f.append({"t": "poly", "pts": pts, "c": c, "fyll": fyll})

    def tekst(self, x, y, w, h, tekst, stor=12, c="#404040", fet=False, hal="left", lenke="", bind=""):
        self.f.append({"t": "txt", "x": x, "y": y, "w": w, "h": h, "tekst": tekst, "s": stor, "c": c, "fet": fet, "hal": hal,
                       "lenke": lenke, "bind": bind})

    def inkl(self, x, y, w, h, fil, vars_, navn="", tekster=None, lokal=False):
        """A module include. Drawn as a labelled box in the preview. `tekster` are the String children some
        includes read (the names printed on the coil); `lokal` writes the module path the way the station's own pages do."""
        self.f.append({"t": "inc", "x": x, "y": y, "w": w, "h": h, "fil": fil, "vars": vars_, "navn": navn or fil.rsplit("/", 1)[-1],
                       "str": tekster or {}, "lokal": lokal})

    def ror(self, x1, y1, x2, y2, c, w=20.0, lag="ventLines"):
        """A duct or pipe, as wide as the module's pages draw it, on a layer the page can switch."""
        self.f.append({"t": "ror", "x1": x1, "y1": y1, "x2": x2, "y2": y2, "c": c, "w": w, "lag": lag})

    def bilde(self, x, y, w, h, svg, lag=""):
        self.f.append({"t": "bilde", "x": x, "y": y, "w": w, "h": h, "svg": svg, "lag": lag})

    def symbol(self, x, y, w, h, svg):
        self.f.append({"t": "sym", "x": x, "y": y, "w": w, "h": h, "svg": svg})

    def verdi(self, x, y, w, h, ord_, stor=12, c="#404040", hal="left", lenke=""):
        self.f.append({"t": "val", "x": x, "y": y, "w": w, "h": h, "ord": ord_, "s": stor, "c": c, "hal": hal, "lenke": lenke})


def _f(x) -> str:
    return f"{float(x):.1f}"


def _esc_var(ord_: str) -> str:
    """slot:/a/b|view:X  ->  slot$3a$2fa$2fb$7cview$3aX, the way a PxInclude variable is written."""
    return ord_.replace("$", "$24").replace(":", "$3a").replace("/", "$2f").replace("|", "$7c")


def tegning_til_px(t: Tegning) -> str:
    ut = ['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML -->",
          f"<!-- NABU: {nb.xml(t.navn)}. Tegnet uten includes, så den virker uten modulen. -->",
          '<px version="1.0" media="hx:HxPxMedia">', "<import>"]
    for m in ("baja", "bajaui", "converters", "gx", "kitPx", "vykonPro", "workbench"):
        ut.append(f'  <module name="{m}"/>')
    ut += ["</import>", "<content>", f'<CanvasPane viewSize="{_f(t.w)},{_f(t.h)}" scale="fitRatio">', ""]
    ut += _elementer(t)
    ut += ["</CanvasPane>", "</content>", "</px>", ""]
    return "\n".join(ut)


def _elementer(t: Tegning) -> list[str]:
    """The XML of everything drawn on a canvas, one block per element."""
    ut: list[str] = []
    for s in t.f:
        k = s["t"]
        if k == "line":
            pen = f"{_f(s['w'])}" + (" dash(8.0,2.0)" if s["st"] else "")
            ut.append(f'  <Line stroke={quoteattr(s["c"])} pen={quoteattr(pen)} geom="{_f(s["x1"])},{_f(s["y1"])} {_f(s["x2"])},{_f(s["y2"])}"/>')
        elif k == "rect":
            pen = "3.0" + (" dash(8.0,2.0)" if s["st"] else "")
            fyll = f' fill={quoteattr(s["fyll"])}' if s["fyll"] else ""
            ut.append(f'  <Rect stroke={quoteattr(s["c"])} pen={quoteattr(pen)}{fyll} geom="{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}"/>')
        elif k == "ell":
            fyll = f' fill={quoteattr(s["fyll"])}' if s["fyll"] else ""
            ut.append(f'  <Ellipse stroke={quoteattr(s["c"])} pen="3.0"{fyll} geom="{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}"/>')
        elif k == "poly":
            pts = " ".join(f"{_f(a)},{_f(b)}" for a, b in s["pts"])
            fyll = f' fill={quoteattr(s["fyll"])}' if s["fyll"] else ""
            ut.append(f'  <Polygon stroke={quoteattr(s["c"])}{fyll} geom="{pts}"/>')
        elif k == "inc":
            v = "|".join(f"{n}=s:{_esc_var(o)}" for n, o in s["vars"].items())
            fil = s["fil"] if s["fil"].startswith(("file:", "module:", "local:")) else f"module://{_modulnavn()}/px/{s['fil']}"
            lay = f'{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}'
            if s.get("str"):
                barn = "".join(f'\n    <String name={quoteattr(n)} value={quoteattr(str(o))}/>' for n, o in s["str"].items())
                ut.append(f'  <PxInclude layout="{lay}" ord={quoteattr(fil)} variables={quoteattr(v)}>{barn}\n  </PxInclude>')
            else:
                ut.append(f'  <PxInclude layout="{lay}" ord={quoteattr(fil)} variables={quoteattr(v)}/>')
        elif k == "ror":
            lag = f'\n    <LayerTag name="LayerTag" layerName={quoteattr(s["lag"])}/>\n  ' if s["lag"] else ""
            ut.append(f'  <Line stroke={quoteattr(s["c"])} pen="{_f(s["w"])} joinRound" geom="{_f(s["x1"])},{_f(s["y1"])} {_f(s["x2"])},{_f(s["y2"])}">{lag}</Line>')
        elif k == "bilde":
            lag = f'\n    <LayerTag name="LayerTag" layerName={quoteattr(s["lag"])}/>\n  ' if s["lag"] else ""
            ut.append(f'  <Picture layout="{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}" image="module://{_modulnavn()}/symbols/{s["svg"]}" scale="fitRatio">{lag}</Picture>')
        elif k == "sym":
            ut.append(f'  <Label layout="{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}" image="module://{_modulnavn()}/symbols/{s["svg"]}"/>')
        elif k == "txt":
            font = ("bold " if s["fet"] else "") + f"{_f(s['s'])}pt Tahoma"
            lay = f'{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}'
            a = f'layout="{lay}" text={quoteattr(s["tekst"])} font="{font}" foreground={quoteattr(s["c"])} halign="{s["hal"]}"'
            if s["lenke"]:
                ut.append(f'  <Label {a}>\n    <ValueBinding ord="slot:" hyperlink={quoteattr(s["lenke"])} summary="" popupEnabled="false"/>\n  </Label>')
            else:
                ut.append(f"  <Label {a}/>")
        elif k == "val":
            font = f"{_f(s['s'])}pt Tahoma"
            lay = f'{_f(s["x"])},{_f(s["y"])},{_f(s["w"])},{_f(s["h"])}'
            ut.append(f'  <BoundLabel layout="{lay}" font="{font}" foreground={quoteattr(s["c"])} halign="{s["hal"]}">\n'
                      f'    <BoundLabelBinding ord={quoteattr(s["ord"])} statusEffect="none" popupEnabled="false">\n'
                      f'      <ObjectToString name="text" format="%out.value%"/>\n    </BoundLabelBinding>\n  </BoundLabel>')
        ut.append("")
    return ut


# --------------------------------------------------------------------------- station paths
def bytt_siste(sti: str, nytt: str) -> str:
    """The tag with its last real part swapped, separators kept."""
    if str(sti).rpartition(".")[2] == nytt:                  # GENUNIT_STATUS is one name, and it stands there already
        return str(sti)
    deler = re.split(r"([._])", str(sti))
    for i in range(len(deler) - 1, -1, -1):
        if deler[i] not in (".", "_", ""):
            deler[i] = nytt
            break
    return "".join(deler)


def _sted(spec: dict) -> tuple[str, str]:
    """(where the devices lie, how a tag becomes folders), as the user has chosen it."""
    v = spec.get("valg") or {}
    return _sted_av(*(x if x is None or isinstance(x, (str, int, float)) else str(x) for x in (v.get("nettverk"), v.get("samlemappe"), v.get("struktur"))))


@functools.lru_cache(maxsize=64)
def _sted_av(nettverk, samlemappe, struktur) -> tuple[str, str]:
    v = nb._valg({"nettverk": nettverk, "samlemappe": samlemappe, "struktur": struktur})
    p = f"/Drivers/{v['nettverk'] or 'BacnetNetwork'}"
    if (v["samlemappe"] or "").strip():
        p += "/" + nb.slot(v["samlemappe"].strip())
    return "slot:" + p, v["struktur"]


@functools.lru_cache(maxsize=65536)
def _punkt_ord(sted: tuple[str, str], enhet: str, sti: str, slotnavn: str) -> str:
    mapper, punkt = nb._mapper(bytt_siste(sti, slotnavn), sted[1])
    return sted[0] + "/" + nb.slot(enhet) + "/points/" + "/".join(nb.slot(m) for m in mapper + [punkt])


def _ord(spec: dict, enhet: str, sti: str, slotnavn: str) -> str:
    """Where this point ends up in the station, built the same way as the bog is."""
    return _punkt_ord(_sted(spec), enhet, sti, slotnavn)


def _enhet_ord(spec: dict, enhet: str) -> str:
    return _sted(spec)[0] + "/" + nb.slot(enhet)


def _ko_modul(spec: dict, ko: dict) -> str | None:
    """The component folder an include may be given. In the station layout a component only gets the module's include when
    it really is a folder of its own that holds slots with the module's names, so the picture looks the same either way."""
    f = _komp_ord(spec, ko)
    if not f or (spec.get("valg") or {}).get("oppsett", "modul") != "stasjon":
        return f
    siste = f.rsplit("/", 1)[-1]
    egne = sum(1 for p in ko["punkter"] if p["orig"].upper() in MODUL_SLOTS)
    return f if siste == nb.slot(ko["navn"]) and egne >= 2 else None


def _komp_ord(spec: dict, ko: dict) -> str | None:
    """The folder of a component in the station, or None when the structure has no folder for it."""
    if (nb._valg(spec.get("valg"))["struktur"]) == "flat" or not ko["punkter"]:
        return None
    p = ko["punkter"][0]
    return _ord(spec, p["enhet"], p["sti"], p["slot"]).rsplit("/", 1)[0]


def _ingen(ko_ord: str | None, nav: str = "NA") -> str:
    """A path that does not exist, to hide a part of an include (an empty variable would bind to the base)."""
    return (ko_ord or "slot:/") + "/" + nav


def _del_av(s: dict, ko: dict, *typer: str, tall: str | None = None) -> dict | None:
    """The sub-component of the same circuit: same system, same last two digits."""
    siste = (tall or ko["tall"])[-2:]
    for k in s["komp"].values():
        if k is not ko and k["type"] in typer and (k["tall"] or "")[-2:] == siste and k["ledd"] == ko["ledd"]:
            return k
    return None


def _punkt(ko: dict, *prefs: str) -> dict | None:
    for pref in prefs:
        for p in ko["punkter"]:
            if (p.get("rolle") or p["slot"]).upper() == pref.upper():
                return p
    return None


def _alarm(ko: dict) -> dict | None:
    return _punkt(ko, "A", "A1", "AL", "FF", "SERVICE_A")


# --------------------------------------------------------------------------- pages
def _anlegg_fra_rader(spec: dict) -> str:
    """The plant name the rows carry (the second column), when nothing else names it."""
    import collections
    c = collections.Counter(str(r[1]).strip() for e in spec.get("enheter") or [] for r in (e.get("rader") or [])[:400]
                            if len(r) > 1 and str(r[1]).strip())
    return c.most_common(1)[0][0] if c else ""


def _mappe_for(spec: dict) -> str:
    navn = (spec.get("valg") or {}).get("bygg") or spec.get("anlegg") or _anlegg_fra_rader(spec) or "Anlegg"
    bygg = re.sub(r"[^\w\-. ]", "_", navn).strip() or "Anlegg"
    return f"px/Bygg/{bygg}"


def _lenke(spec: dict, side: str) -> str:
    return f"file:^{_mappe_for(spec)}/{side}"


def _varme_bilde(spec: dict, s: dict) -> bool:
    inn = (spec.get("valg") or {}).get("bilder") or {}
    return s["system"] in ("320", "330", "310") and bool(inn.get("varme", True)) and (len(s["komp"]) >= 3 or bool(s["kurser"]))


def _lager_side(spec: dict, s: dict) -> bool:
    """Whether a system gets a picture of its own. A heating system of one or two components is not worth a page."""
    inn = (spec.get("valg") or {}).get("bilder") or {}
    if s["system"] == "-" or s["id"] in (spec.get("_sentral_sys") or {}):
        return False
    if s["system"] == "360":
        return bool(inn.get("ventilasjon", True))
    if s["system"] in ("320", "330", "310"):
        return _varme_bilde(spec, s)
    if s["system"] in ("350", "370") and inn.get("varme", True) and sum(len(k["punkter"]) for k in s["komp"].values()) >= 3:
        return True                             # a cold room or a cooling unit: few signals, and still what the alarm opens
    return bool(inn.get("annet", False))


def _side_for(spec: dict, s: dict) -> str | None:
    """The page that shows the system: its own, or the central picture it is a part of."""
    if _lager_side(spec, s):
        return _sidenavn(s)
    return (spec.get("_sentral_sys") or {}).get(s["id"])


GEN_MAPPE = "Custom/Generert"   # what NABU drew to fill the gaps; yours go next to it in Custom


def _gap_rader(spec: dict, an: dict, s: dict) -> list[tuple[str, dict]]:
    """The points no system picture shows: everything in a system with no picture of its own, and in the others the
    signals with no component type, the loose ones and the unknown components."""
    ut = []
    for k in sorted(s["komp"].values(), key=lambda q: (q["tall"].zfill(5), q["navn"])):
        ukjent = (not k["type"]) or k["navn"].startswith("(") or k["navn"] in ("Diverse", "SYSTEM")
        if not _side_for(spec, s) or ukjent:
            ut.extend((k["navn"] if not k["navn"].startswith("(") else "Uten komponent", p) for p in k["punkter"])
    return ut


def _gap_navn(s: dict) -> str:
    return f"{GEN_MAPPE}/" + (_grunnnavn(s) if s["system"] != "-" else "Annet.px")


def _gap_sider(spec: dict, an: dict) -> dict[str, tuple[str, list]]:
    """{file: (title, rows)} for the pages that fill the gaps. Systems without a tag system go together in Annet."""
    ut: dict[str, tuple[str, list]] = {}
    for s in an["systemer"]:
        rader = _gap_rader(spec, an, s)
        if not rader:
            continue
        navn = _gap_navn(s)
        tittel = s["id"] if s["system"] != "-" else "Annet"
        ut.setdefault(navn, (tittel, []))[1].extend(rader)
    return ut


def side_gap(spec: dict, tittel: str, rader: list, tilbake: str) -> Tegning:
    """One table of the points nothing else shows, grouped by component. The user takes it from here in Custom."""
    t = Tegning(1600, 230 + len(rader) * 30 + len({k for k, _ in rader}) * 20, f"Generert {tittel}")
    t.tekst(30, 20, 1100, 50, f"{tittel} | Punkter uten eget bilde", 28, fet=True)
    t.tekst(30, 68, 1300, 24, "Tegnet av NABU av punktene som ikke vises andre steder. Ta kopi til Custom og tilpass.", 11, c="silver")
    t.tekst(40, 120, 260, 22, "Komponent", 11, c="silver")
    t.tekst(320, 120, 640, 22, "Signal", 11, c="silver")
    t.tekst(980, 120, 220, 22, "Verdi", 11, c="silver")
    t.tekst(1220, 120, 160, 22, "Merket", 11, c="silver")
    t.linje(30, 146, 1400, 146, "#d0d0d0", 2)
    y, forrige = 156, None
    for kn, p in rader:
        if kn != forrige:
            y += 14 if forrige is not None else 0
            t.tekst(40, y, 260, 26, kn, 12, fet=True)
            forrige = kn
        t.tekst(320, y, 640, 26, p["beskr"] or p["navn"], 12)
        t.verdi(980, y, 220, 26, _ord(spec, p["enhet"], p["sti"], p["slot"]), 12)
        t.tekst(1220, y, 160, 26, ("Alarm" if p["alarm"] else "") + (" Logg" if p["trend"] else ""), 11, c="#808080")
        y += 30
    t.tekst(1100, 30, 460, 24, "Tilbake", 12, c="dodgerBlue", hal="right", lenke=_lenke(spec, tilbake))
    return t


def side_hjem(spec: dict, an: dict) -> Tegning:
    if (spec.get("valg") or {}).get("tegning", "standard") == "standard":
        import nabu_std
        return nabu_std.side_hjem(spec, an)
    gap_ = _gap_sider(spec, an) if ((spec.get("valg") or {}).get("bilder") or {}).get("custom", True) else {}
    sy = [s for s in an["systemer"] if s["system"] != "-"] or an["systemer"]
    kol = 3
    rad = (len(sy) + kol - 1) // kol
    t = Tegning(1600, 240 + max(rad, 1) * 200 + 120, "Hjemside")
    t.tekst(40, 30, 1100, 60, (spec.get("anlegg") or (spec.get("valg") or {}).get("bygg") or _anlegg_fra_rader(spec) or "Anlegg"), 30, fet=True)
    t.tekst(40, 95, 1100, 30, "Velg et system", 13, c="silver")
    for i, s in enumerate(sy):
        x, y = 40 + (i % kol) * 520, 160 + (i // kol) * 200
        t.boks(x, y, 480, 160, c="#cfcfcf", stiplet=False)
        t.tekst(x + 20, y + 14, 440, 34, f"{s['id']}  {s['navn']}", 17, fet=True, lenke=(_lenke(spec, _side_for(spec, s)) if _side_for(spec, s) else (_lenke(spec, _gap_navn(s)) if _gap_navn(s) in gap_ else "")))
        t.tekst(x + 20, y + 54, 440, 24, f"{sum(len(k['punkter']) for k in s['komp'].values())} punkter · {len(s['komp'])} komponenter", 11, c="silver")
        alarm = [(k, _alarm(k)) for k in s["komp"].values()]
        for j, (k, a) in enumerate([x_ for x_ in alarm if x_[1]][:3]):
            t.tekst(x + 20, y + 84 + j * 22, 200, 20, f"{k['navn']} alarm", 11)
            t.verdi(x + 230, y + 84 + j * 22, 230, 20, _ord(spec, a["enhet"], a["sti"], a["slot"]), 11)
    ly = 160 + max(rad, 1) * 200
    t.tekst(40, ly, 300, 30, "Oversikt over enhetene", 13, c="dodgerBlue", lenke=_lenke(spec, "Topologi.px"))
    return t


def _grunnnavn(s: dict) -> str:
    n = re.sub(r"[^\w.\-]", "_", s["id"]).replace(".", "_")
    if len(n) > 90:                                      # a file name has an end, and two long names must not become one
        import hashlib
        n = f"{n[:80]}_{hashlib.sha1(n.encode('utf-8')).hexdigest()[:6]}"
    return n + ".px"


def _sidenavn(s: dict) -> str:
    """Pages sit in a folder per system, 360/360_001.px, the way the plants are laid out."""
    return f"{re.sub(r'[^0-9A-Za-z]', '_', s['nummer']) or 'Annet'}/{_grunnnavn(s)}"


def _teknisk_navn(s: dict) -> str:
    return _sidenavn(s).replace("/", "/Teknisk_", 1)


def _pre(k: dict) -> str:
    m = re.match(r"[A-Za-zÆØÅ]+", k["navn"] or "")
    return m.group(0).upper() if m else ""


def _under(s: dict, ko: dict, pre: str) -> dict | None:
    """A part that belongs to this component: kept inside its folder, or sharing the last two digits."""
    for k in s["komp"].values():
        if k is not ko and _pre(k) == pre and k["ledd"] and k["ledd"][-1] == ko["navn"]:
            return k
    siste = (ko["tall"] or "")[-2:]
    for k in s["komp"].values():
        if k is not ko and _pre(k) == pre and (k["tall"] or "")[-2:] == siste and k["ledd"] == ko["ledd"] and siste:
            return k
    return None


def side_vent(spec: dict, an: dict, s: dict) -> Tegning:
    """One duct for supply air above, one for extract air below, the components along it in number order.
    The module draws what it has an include for; the rest is drawn here."""
    modul = (spec.get("valg") or {}).get("modul", True)
    alle = sorted(s["komp"].values(), key=lambda k: (k["tall"].zfill(5), k["navn"]))
    brukt: set[str] = set()
    deler: list = []          # (kind, comp, extra)
    for k in alle:
        pre = _pre(k)
        ko = _ko_modul(spec, k)
        if k["navn"] in brukt:
            continue
        if modul and ko and pre in ("LV", "LX", "LK") and k["type"] == "batteri" and not k["ledd"]:
            sb, jp, rt, qt, xs = (_under(s, k, p) for p in ("SB", "JP", "RT", "QT", "XS"))
            if sb:
                for x_ in (sb, jp, rt, qt, xs):
                    if x_:
                        brukt.add(x_["navn"])
                deler.append(("coil", k, (sb, jp, rt, qt, xs)))
                continue
        if modul and ko and pre == "QD":
            deler.append(("filter", k, None)); continue
        if modul and ko and pre == "RY":
            deler.append(("royk", k, None)); continue
        if modul and ko and pre == "VGV":
            deler.append(("vgv", k, None)); continue
        if k["type"] in ("vifte", "batteri", "veksler", "ventil", "pumpe", "kompressor"):
            deler.append(("kort", k, None))
        else:
            deler.append(("liten", k, None))
    store = [d for d in deler if d[0] in ("coil", "vgv", "kort")]
    w = max(1600, 140 + len(store) * 250)
    t = Tegning(w, 900, f"{s['id']} {s['navn']}")
    t.tekst(30, 20, w - 60, 50, f"{s['id']} | {s['navn']}", 28, fet=True)
    t.tekst(30, 68, 700, 24, "Tilluft over, avtrekk under", 11, c="silver")
    ytil, yavt = 330, 600
    t.linje(40, ytil, w - 40, ytil, "#378bce", 6)
    t.linje(40, yavt, w - 40, yavt, "#cea537", 6)
    t.tekst(46, ytil - 34, 260, 24, "Tilluft", 11, c="#378bce")
    t.tekst(46, yavt + 8, 260, 24, "Avtrekk", 11, c="#cea537")
    i = 0
    for kind, k, ex in deler:
        if kind in ("coil", "vgv", "kort"):
            x = 90 + i * 250
            i += 1
            if kind == "coil":
                sb, jp, rt, qt, xs = ex
                v = {"slotPath": _komp_ord(spec, k)}
                for pre, x_ in (("SB", sb), ("JP", jp), ("RT", rt), ("QT", qt), ("XS", xs)):
                    v[f"slotPath4{pre}"] = _komp_ord(spec, x_) if x_ else _ingen(_komp_ord(spec, k))
                    v[f"slotPath5{pre}"] = _ingen(_komp_ord(spec, k))
                if xs:
                    v["slotPath4XS"] = (_komp_ord(spec, xs) or "") if xs else v["slotPath4XS"]
                kjol = bool(re.search(r"kj[øo]l|cool", (k["punkter"][0]["beskr"] if k["punkter"] else "") + k["navn"], re.I))
                t.inkl(x, ytil - 125, 220, 250, _modul() + "/include/coil/" + ("water_cool_3v.px" if kjol else "water_heat_3v.px"), v,
                       "Kjølebatteri" if kjol else "Varmebatteri")
                t.tekst(x, ytil + 128, 220, 22, k["navn"], 11, c="silver", hal="center")
            elif kind == "vgv":
                v = {"slotPath": _komp_ord(spec, k), "slotPathRDA": _ingen(_komp_ord(spec, k))}
                t.inkl(x, ytil - 20, 220, 310, _modul() + "/include/coil/vgv_cross_v2.px", v, "Kryssveksler")
                t.tekst(x, ytil + 296, 220, 22, k["navn"], 11, c="silver", hal="center")
            else:
                _komponent(t, spec, k, x, ytil - 170 if i % 2 else ytil + 40, 200)
        elif kind == "filter":
            x = 90 + i * 250 - 110
            t.inkl(x, ytil - 15, 60, 30, _modul() + "/include/sensor/digital/delta_up_60x30.px", {"slotPath": _komp_ord(spec, k)}, "Filter")
            t.tekst(x - 10, ytil + 20, 80, 18, k["navn"], 9, c="silver", hal="center")
        elif kind == "royk":
            x = 90 + i * 250 - 110
            t.inkl(x, ytil - 70, 60, 60, _modul() + "/include/sensor/digital/smoke_up.px", {"slotPath": _komp_ord(spec, k)}, "Røyk")
            t.tekst(x - 10, ytil - 90, 80, 18, k["navn"], 9, c="silver", hal="center")
    smaa = [d for d in deler if d[0] == "liten"]
    y0 = yavt + 70
    for j, (kind, k, ex) in enumerate(smaa[:18]):
        x, y = 40 + (j % 6) * 250, y0 + (j // 6) * 82
        t.boks(x, y, 230, 68, c="#d0d0d0", stiplet=False)
        t.tekst(x + 10, y + 5, 210, 22, k["navn"], 12, fet=True)
        p = _punkt(k, "MV", "PV", "SP", "S", "A") or (k["punkter"][0] if k["punkter"] else None)
        if p:
            t.verdi(x + 10, y + 32, 210, 24, _ord(spec, p["enhet"], p["sti"], p["slot"]), 13)
    # setpoints with the module's own row
    sp = [(k, _punkt(k, "SP")) for k in alle if _punkt(k, "SP")]
    if modul and sp:
        for j, (k, p) in enumerate(sp[:8]):
            x, y = w - 360, 110 + j * 34
            t.tekst(x, y, 150, 24, f"{k['navn']} settpunkt", 11, c="silver", hal="right")
            t.inkl(x + 160, y, 80, 24, _modul() + "/include/other/value_sp_80.px", {"slotPath": _ord(spec, p["enhet"], p["sti"], p["slot"])}, "SP")
    t.tekst(30, 100, 300, 24, "Tekniske signaler", 12, c="dodgerBlue", lenke=_lenke(spec, _teknisk_navn(s)))
    t.tekst(30, 126, 300, 24, "Hjemside", 12, c="dodgerBlue", lenke=_lenke(spec, "Hjemside.px"))
    return t


def _komponent(t: Tegning, spec: dict, k: dict, x: float, y: float, w: float):
    t.boks(x, y, w, 140, c="#bdbdbd", stiplet=False)
    t.tekst(x + 10, y + 6, w - 20, 22, k["navn"], 13, fet=True)
    ty = k["type"]
    cx, cy = x + 34, y + 76
    if ty == "pumpe" or ty == "vifte" or ty == "kompressor":
        t.sirkel(cx - 22, cy - 22, 44, 44)
        t.poly([(cx - 8, cy - 11), (cx - 8, cy + 11), (cx + 12, cy)], fyll="")
    elif ty == "ventil":
        t.poly([(cx - 20, cy - 14), (cx + 20, cy + 14), (cx + 20, cy - 14), (cx - 20, cy + 14)])
    elif ty == "batteri":
        t.boks(cx - 22, cy - 22, 44, 44, c="#404040", stiplet=False)
        t.linje(cx - 22, cy + 22, cx + 22, cy - 22, "#404040", 2)
    else:
        t.boks(cx - 18, cy - 18, 36, 36, c="#404040", stiplet=False)
    rader = [("Status", ("S", "D", "KMD")), ("Pådrag", ("C",)), ("Måling", ("MV", "PV")), ("Settpunkt", ("SP", "SPK")), ("Alarm", ("A", "A1", "FF", "AL"))]
    n = 0
    for navn, slots in rader:
        p = _punkt(k, *slots)
        if not p or n >= 3:
            continue
        t.tekst(x + 70, y + 34 + n * 30, 52, 22, navn, 10, c="silver")
        t.verdi(x + 124, y + 34 + n * 30, w - 132, 22, _ord(spec, p["enhet"], p["sti"], p["slot"]), 12, c="darkOrange" if navn == "Settpunkt" else "#404040")
        n += 1
    if not n and k["punkter"]:
        p = k["punkter"][0]
        t.tekst(x + 70, y + 34, 120, 22, p["slot"], 10, c="silver")
        t.verdi(x + 70, y + 58, w - 80, 22, _ord(spec, p["enhet"], p["sti"], p["slot"]), 12)


def side_varme(spec: dict, an: dict, s: dict) -> Tegning:
    """The main line along the bottom, supply above return, and each circuit rising from it."""
    valg = spec.get("valg") or {}
    if valg.get("tegning", "standard") == "standard":
        import nabu_std
        return nabu_std.side_varme(spec, an, s)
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
    bredde = max(1600, 220 + maks * 230)
    bh = 760
    nb_ = max(1, len([b for b in bander.values() if b]))
    t = Tegning(bredde, 140 + nb_ * bh, f"{s['id']} {s['navn']}")
    t.tekst(30, 20, bredde - 60, 50, f"{s['id']} | {s['navn']}", 28, fet=True)
    t.tekst(bredde - 330, 30, 300, 24, "Tekniske signaler", 12, c="dodgerBlue", hal="right", lenke=_lenke(spec, _teknisk_navn(s)))
    t.tekst(bredde - 330, 56, 300, 24, "Hjemside", 12, c="dodgerBlue", hal="right", lenke=_lenke(spec, "Hjemside.px"))
    rekke = 0
    for st in stokker:
        liste = bander.get(st["id"], [])
        if not liste:
            continue
        y0 = 110 + rekke * bh
        rekke += 1
        ytur, yret = y0 + 640, y0 + 700
        x1 = 80 + len(liste) * 230
        t.linje(50, ytur, x1, ytur, "#ff4040", 6)
        t.linje(50, yret, x1, yret, "#ff8c8c", 6)
        t.tekst(50, yret + 20, 400, 26, st["navn"], 13, fet=True)
        t.tekst(50, ytur - 26, 200, 22, "Tur", 10, c="#ff4040")
        for i, kurs in enumerate(liste):
            cx = 190 + i * 230
            t.boks(cx - 95, y0, 190, 590, c="grey")
            t.tekst(cx - 90, y0 + 6, 180, 26, navnkurs.get(f"{s['id']}|{kurs['id']}") or kurs["navn"], 14, fet=True, hal="center")
            t.linje(cx - 20, y0 + 60, cx - 20, ytur, "#ff4040", 4)
            t.linje(cx + 20, y0 + 60, cx + 20, yret, "#ff8c8c", 4)
            t.linje(cx - 20, y0 + 60, cx + 20, y0 + 60, "#ff4040", 4)
            kompene = [s["komp"][n] for n in kurs["komp"] if n in s["komp"]]
            sirkel_y = y0 + 440
            for ko in sorted(kompene, key=lambda q: q["tall"]):
                if ko["type"] == "pumpe":
                    t.sirkel(cx - 42, sirkel_y - 22, 44, 44, fyll="white")
                    t.poly([(cx - 30, sirkel_y - 11), (cx - 30, sirkel_y + 11), (cx - 10, sirkel_y)])
                    t.tekst(cx - 90, sirkel_y + 26, 80, 20, ko["navn"], 10, hal="right")
                    p = _punkt(ko, "S", "D", "KMD")
                    if p:
                        t.verdi(cx + 30, sirkel_y - 18, 60, 22, _ord(spec, p["enhet"], p["sti"], p["slot"]), 11)
                elif ko["type"] == "ventil":
                    vy = y0 + 270
                    t.poly([(cx - 40, vy - 14), (cx, vy + 14), (cx, vy - 14), (cx - 40, vy + 14)])
                    t.tekst(cx - 90, vy + 18, 80, 20, ko["navn"], 10, hal="right")
                    p = _punkt(ko, "C", "MV")
                    if p:
                        t.verdi(cx + 30, vy - 12, 60, 22, _ord(spec, p["enhet"], p["sti"], p["slot"]), 11)
                elif ko["type"] == "foler":
                    siste = ko["tall"][:1] in ("5", "6")
                    fx = cx + 30 if siste else cx - 92
                    fy = y0 + 150 if not siste else y0 + 190
                    t.tekst(fx, fy, 62, 18, ko["navn"], 10, c="silver", hal="right" if not siste else "left")
                    p = _punkt(ko, "MV", "PV") or (ko["punkter"][0] if ko["punkter"] else None)
                    if p:
                        t.verdi(fx, fy + 18, 62, 22, _ord(spec, p["enhet"], p["sti"], p["slot"]), 12, hal="right" if not siste else "left")
            # one alarm line at the foot of the circuit
            for ko in kompene:
                a = _alarm(ko)
                if a and ko["type"] in ("pumpe", "ventil"):
                    t.tekst(cx - 90, y0 + 520, 70, 20, f"{ko['navn']} A", 10, c="silver")
                    t.verdi(cx - 18, y0 + 520, 100, 20, _ord(spec, a["enhet"], a["sti"], a["slot"]), 11)
                    break
    return t


def side_topologi(spec: dict, an: dict) -> Tegning:
    n = len(an["enheter"])
    kol = min(6, max(n, 1))
    rader = (n + kol - 1) // kol
    t = Tegning(max(1600, 100 + kol * 250), 260 + rader * 190, "Topologi")
    t.tekst(30, 20, 900, 50, "Topologi", 28, fet=True)
    t.tekst(30, 68, 900, 24, "Enhetene på nettverket", 11, c="silver")
    v = nb._valg(spec.get("valg"))
    t.tekst(40, 120, 500, 26, v["nettverk"] or "BacnetNetwork", 13, fet=True)
    t.linje(40, 160, t.w - 40, 160, "#404040", 5)
    for i, e in enumerate(an["enheter"]):
        x, y = 50 + (i % kol) * 250, 210 + (i // kol) * 190
        t.linje(x + 100, 160, x + 100, y, "#404040", 3)
        t.boks(x, y, 210, 130, c="#bdbdbd", stiplet=False)
        t.tekst(x + 10, y + 8, 190, 24, e["navn"], 13, fet=True)
        t.tekst(x + 10, y + 36, 190, 20, f"{e['punkter']} punkter" + (f" · ID {e['instans']}" if e.get("instans") else ""), 10, c="silver")
        t.tekst(x + 10, y + 70, 60, 20, "Status", 10, c="silver")
        t.verdi(x + 70, y + 70, 130, 22, _enhet_ord(spec, e["navn"]) + "/status", 11)
    t.tekst(t.w - 330, 30, 300, 24, "Hjemside", 12, c="dodgerBlue", hal="right", lenke=_lenke(spec, "Hjemside.px"))
    return t


def side_teknisk(spec: dict, an: dict, s: dict) -> Tegning:
    """Alarms, run times and service signals of one system, in a table."""
    rader = []
    for k in sorted(s["komp"].values(), key=lambda q: (q["tall"].zfill(5), q["navn"])):
        for p in k["punkter"]:
            if p["slot"].upper() in ("A", "A1", "A2", "A3", "AL", "AL1", "AL2", "FF", "SERVICE_A", "MDT", "COM", "RST", "KV_AL") or p["alarm"]:
                rader.append((k["navn"], p))
    t = Tegning(1600, 200 + max(len(rader), 1) * 34, f"Teknisk {s['id']}")
    t.tekst(30, 20, 1000, 50, f"{s['id']} | Tekniske signaler", 28, fet=True)
    t.tekst(30, 68, 1000, 24, "Alarmer, driftstid og service", 11, c="silver")
    t.tekst(40, 120, 200, 22, "Komponent", 11, c="silver")
    t.tekst(260, 120, 500, 22, "Signal", 11, c="silver")
    t.tekst(800, 120, 200, 22, "Verdi", 11, c="silver")
    t.linje(30, 146, 1000, 146, "#d0d0d0", 2)
    for i, (kn, p) in enumerate(rader):
        y = 156 + i * 34
        t.tekst(40, y, 200, 26, kn, 12, fet=True)
        t.tekst(260, y, 520, 26, p["beskr"] or p["navn"], 12)
        t.verdi(800, y, 200, 26, _ord(spec, p["enhet"], p["sti"], p["slot"]), 12)
    if not rader:
        t.tekst(40, 160, 800, 26, "Ingen tekniske signaler funnet i dette systemet", 12, c="silver")
    t.tekst(1200, 30, 330, 24, "Tilbake til systembildet", 12, c="dodgerBlue", hal="right", lenke=_lenke(spec, _sidenavn(s)))
    return t


# --------------------------------------------------------------------------- technical signals, in the user's own format
TEKN_MAPPE = "Tekniske_Signaler"
INC_MAPPE = "Include"      # the building blocks other pages ask for; the pages themselves are the views
CUSTOM_MAPPE = "Custom"    # yours: NABU never writes into it, and a new run can replace everything else
_MAL_MAPPE = Path(__file__).parent / "nabu_maler"
_TEKN_VAR = ("slotPath", "slotPathLF1", "slotPathLD3", "slotPathLD3N", "slotPathLC3", "slotPathLD2",
             "slotPathNum", "slotPathEn", "slotPathOn", "slotPathAl")


def _modul() -> str:
    """The folder of the module's older includes under px/ (nabu_maler/modul_prefiks.txt, else found in the module)."""
    return nabu_kilder.px_prefiks()


def _mal(navn: str) -> str | None:
    f = _MAL_MAPPE / navn
    return f.read_text(encoding="utf-8") if f.is_file() else None


def _tekn_art(k: dict, p: dict) -> tuple[str, str] | None:
    """(Art, which value variable) for a point that belongs on the technical signals page, else None."""
    rolle = (p.get("rolle") or p["slot"]).upper()
    if rolle in ALARM_SLOTS or p["alarm"]:
        return ("Alarm", "En" if p["type"] in (13, 14, 19) else "Al")
    if rolle in ("S", "D") and p["art"] == "bool" and k["type"] in ("vifte", "pumpe"):
        return ("Status", "On")
    if rolle == "MDT":
        return ("Verdi", "Num")
    return None


def _tekn_modus(spec: dict, p: dict) -> str:
    """Which name variant of the row include fits where the point ends up in the station."""
    v = nb._valg(spec.get("valg"))
    mapper, punkt = nb._mapper(bytt_siste(p["sti"], p["slot"]), v["struktur"])
    if mapper and mapper[-1].lower() == "diverse":
        if len(mapper) >= 3:
            return "LD3N" if "$" in nb.slot(punkt) else "LD3"
        return "LD2"
    return "LC3" if len(mapper) >= 3 else "LF1"


def _tekn_navn(spec: dict, p: dict, modus: str) -> str:
    """The name the row shows, so the preview matches what Niagara builds from the folders."""
    v = nb._valg(spec.get("valg"))
    mapper, punkt = nb._mapper(bytt_siste(p["sti"], p["slot"]), v["struktur"])
    if modus in ("LD3", "LD3N"):
        return f"{mapper[-3]}.{mapper[-2]}-{punkt}" if len(mapper) >= 3 else punkt
    if modus == "LC3":
        return f"{mapper[0]}.{mapper[1]}-{mapper[-1]}_{punkt}"
    if modus == "LD2":
        return f"{mapper[-2]}-{punkt}" if len(mapper) >= 2 else punkt
    return f"{mapper[-1] if mapper else ''}-{punkt}"


def _vist(an: dict, spec: dict, p: dict) -> bool:
    brukt = an.get("_brukt")
    if not brukt:
        return False
    o = _ord(spec, p["enhet"], p["sti"], p["slot"])
    return o in brukt[0] or any(o.startswith(m) for m in brukt[1])


def _brukt_i(bilder: dict) -> tuple[set, set]:
    """What the system pictures bind to: single points, and the component folders their includes read from."""
    enkelt: set = set()
    mapper: set = set()
    def gaa(v):
        if isinstance(v, str):
            if v.startswith("slot:"):
                enkelt.add(v)
                mapper.add(v.rstrip("/") + "/")
        elif isinstance(v, dict):
            for x in v.values():
                gaa(x)
        elif isinstance(v, (list, tuple)):
            for x in v:
                gaa(x)
    for t in bilder.values():
        for f in getattr(t, "f", []):
            gaa(f)
    return enkelt, mapper


def _tekn_rader(spec: dict, an: dict) -> list[dict]:
    """Rows per system, in the order a person would look for them: component, then alarm, status, value."""
    seksjoner = []
    orden = {"Alarm": 0, "Status": 1, "Verdi": 2}
    for s in sorted(an["systemer"], key=lambda q: (q["system"], q["nr"])):
        if s["system"] == "-":
            continue
        rader = []
        for k in s["komp"].values():
            for p in k["punkter"]:
                if _vist(an, spec, p):      # a signal a system picture already shows does not belong here
                    continue
                a = _tekn_art(k, p)
                if a:
                    m = _tekn_modus(spec, p)
                    rader.append({"komp": k["navn"], "p": p, "art": a[0], "var": a[1], "modus": m,
                                  "navn": _tekn_navn(spec, p, m), "ord": "station:|" + _ord(spec, p["enhet"], p["sti"], p["slot"])})
        rader.sort(key=lambda r: (r["komp"], orden[r["art"]], r["p"]["slot"]))
        if rader:
            seksjoner.append({"tittel": f"{s['id']} {s['navn']}", "rader": rader})
    return seksjoner


def _tekn_rad_variabler(r: dict) -> str:
    pkt = r["ord"]
    ingen = pkt + "/NA"
    mod = {"LF1": "slotPathLF1", "LD3": "slotPathLD3", "LD3N": "slotPathLD3N", "LC3": "slotPathLC3", "LD2": "slotPathLD2"}[r["modus"]]
    verdi = {"Num": "slotPathNum", "En": "slotPathEn", "On": "slotPathOn", "Al": "slotPathAl"}[r["var"]]
    deler = []
    for n in _TEKN_VAR:
        o = pkt if n == "slotPath" or n == mod or n == verdi else ingen
        deler.append(f"{n}=s:{_esc_var(o)}")
    return "|".join(deler)


def side_teknisk_samlet(spec: dict, an: dict) -> Tegning | None:
    """TekniskeSignaler.px as the user's own page is built: one section per system, every row an include of
    tekniskSignalRad.px that picks its name and its value box from the point. The two templates are the user's own,
    kept next to the program (nabu_maler); without them this returns None and the plain table is used."""
    hode, rad = _mal("tekniskSignalHode.px"), _mal("tekniskSignalRad.px")
    if not hode or not rad:
        return None
    seksjoner = _tekn_rader(spec, an)
    mappe = f"{_mappe_for(spec)}/{TEKN_MAPPE}"
    ut = ['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML. Laget av NABU. -->",
          '<px version="1.0" media="hx:HxPxMedia">', "<import>"]
    ut += [f'  <module name="{m}"/>' for m in ("baja", "bajaui", "converters", "gx", "kitPx", "vykonPro")]
    ut += ["</import>", "<content>", '<ScrollPane viewportBackground="whiteSmoke" borderPolicy="asNeeded">', "",
           '  <BorderPane name="content" margin="5.0" padding="0.0">', "",
           '    <FlowPane name="content" align="fill" background="whiteSmoke">', "",
           '      <ResponsivePane maxWidth="100.0%">', "",
           '        <BorderPane name="content" margin="5.0" padding="5.0" border="0.0 solid null" fill="whiteSmoke">', "",
           '          <BoundLabel name="content" text="Tekniske signaler" font="bold 30.0pt Tahoma" foreground="#404040" halign="left" wordWrapEnabled="true" padding="5.0"/>',
           "", "        </BorderPane>", "", "      </ResponsivePane>", ""]
    for sek in seksjoner:
        ut += ['      <ResponsivePane minWidth="pref">', "",
               '        <BorderPane name="content" margin="5.0" border="1.0 solid #949494" fill="#f9f9f9">', "",
               '          <GridPane name="content" columnCount="1" rowGap="0.0">', "",
               '            <GridPane columnGap="514.0">', "",
               f'              <BoundLabel text={quoteattr(sek["tittel"])} font="bold 14.0pt Tahoma" foreground="#404040" halign="left" valign="bottom" textToIconAlign="bottom" textIconGap="0.0" border="0.0 solid null" padding="10.0 10.0 5.0 5.0"/>',
               "", "              <PopupBinding/>", "", "            </GridPane>", "",
               f'            <PxInclude ord="file:^{_mappe_for(spec)}/{INC_MAPPE}/tekniskSignalHode.px"/>', ""]
        for r in sek["rader"]:
            ut += [f'            <PxInclude ord="file:^{mappe}/tekniskSignalRad.px" variables={quoteattr(_tekn_rad_variabler(r))}/>', ""]
        ut += ["          </GridPane>", "", "        </BorderPane>", "", "      </ResponsivePane>", ""]
    ut += ["    </FlowPane>", "", "  </BorderPane>", "", "</ScrollPane>", "</content>", "</px>", ""]
    # the preview: the same sections, drawn as a table
    h = 120 + sum(70 + len(x["rader"]) * 28 for x in seksjoner) or 200
    t = Tegning(760, h, "Tekniske signaler")
    t.tekst(20, 14, 600, 44, "Tekniske signaler", 26, fet=True)
    y = 70
    for sek in seksjoner:
        t.boks(10, y, 740, 62 + len(sek["rader"]) * 28, c="#949494", stiplet=False)
        t.tekst(24, y + 8, 600, 28, sek["tittel"], 14, fet=True)
        t.tekst(24, y + 38, 280, 20, "Komponent", 11, c="silver", fet=True)
        t.tekst(310, y + 38, 280, 20, "Beskrivelse", 11, c="silver", fet=True)
        t.tekst(640, y + 38, 90, 20, "Verdi", 11, c="silver", fet=True)
        for i, r in enumerate(sek["rader"]):
            yy = y + 62 + i * 28
            t.tekst(24, yy, 280, 22, r["navn"], 12, fet=True)
            t.tekst(310, yy, 300, 22, (r["p"]["beskr"] or r["p"]["navn"])[:32], 12)
            t.boks(612, yy + 2, 18, 18, c="#949494", stiplet=False)
            t.tekst(640, yy, 90, 22, {"Alarm": "Normal", "Status": "Av", "Verdi": "0"}[r["art"]], 12)
        y += 74 + len(sek["rader"]) * 28
    if not seksjoner:
        t.tekst(24, 80, 600, 24, "Ingen alarmer eller driftssignaler funnet", 12, c="silver")
    t.xml = "\n".join(ut)
    t.ekstra = {f"{INC_MAPPE}/tekniskSignalHode.px": hode, f"{INC_MAPPE}/tekniskSignalRad.px": rad}
    return t


# --------------------------------------------------------------------------- room list and damper list
ROM_MAPPE = "Romliste"
_ROM_KJENT = {"RT", "RT_SP", "RT_WSP", "RT_SP_ADJ", "RY", "RY_SP", "SB_GN"}


def _siste(p: dict) -> str:
    return re.split(r"[.]", p["sti"])[-1].upper()


def _rom_system(s: dict) -> bool:
    """A system whose number groups are rooms: the room temperature and its setpoint or output sit right in the folder."""
    if not s["nr"]:
        return False
    navn = {_siste(p) for k in s["komp"].values() for p in k["punkter"]}
    return "RT" in navn and len(navn & _ROM_KJENT) >= 3


def _rom_id(an: dict) -> set:
    if "_rom_id" in an:
        return an["_rom_id"]
    ut = {s["id"] for s in an["systemer"] if _rom_system(s)}
    # where the numbers under 563 are rooms, a number with nothing but a damper is a room as well
    antall: dict[str, int] = {}
    for s in an["systemer"]:
        if s["id"] in ut:
            antall[s["system"]] = antall.get(s["system"], 0) + 1
    for s in an["systemer"]:
        if s["nr"] and s["id"] not in ut and antall.get(s["system"], 0) >= 5:
            navn = [_siste(p) for k in s["komp"].values() for p in k["punkter"]]
            if navn and all(re.fullmatch(r"S[KQ][45]\d*_\w+", n) or n in _ROM_KJENT for n in navn):
                ut.add(s["id"])
    an["_rom_id"] = ut
    return ut


def _rom_rader(spec: dict, an: dict) -> list[dict]:
    rom = []
    for s in an["systemer"]:
        if not _rom_system(s):
            continue
        for k in s["komp"].values():
            for p in k["punkter"]:
                if _siste(p) == "RT":
                    o = _ord(spec, p["enhet"], p["sti"], p["orig"]).rsplit("/", 1)[0]
                    rom.append({"nr": s["nr"], "navn": s["navn"], "sys": s["system"], "ord": "station:|" + o,
                                "p": p, "plan": (re.sub(r"\D", "", s["nr"]) or "0")[0]})
    return sorted(rom, key=lambda r: (r["plan"], r["nr"]))


def side_romliste(spec: dict, an: dict) -> Tegning | None:
    """Oversikt romstyring as the user built it: a page of plans, a header include and one row include per room that
    gets the room folder as its one variable. Needs the three templates kept in nabu_maler."""
    side, hode, rad = _mal("Romoversikt.px"), _mal("inc_romliste_overskrift_v7.px"), _mal("inc_romliste_rad_v7.px")
    rom = _rom_rader(spec, an)
    if not (side and hode and rad and rom):
        return None
    mappe = f"{_mappe_for(spec)}/{ROM_MAPPE}"
    f1 = side.index("      <!-- ===================== Plan ")
    f2 = side.rindex("    </FlowPane>")
    start = re.sub(r"<!--(?:(?!-->).)*-->", lambda m: m.group(0) if "Niagara Presentation" in m.group(0) else "", side[:f1], flags=re.S)
    start = start.replace("<content>", "<content>\n<!-- NABU: Oversikt romstyring. Én PxInclude per rom: inc_romliste_rad_v7.px med Rommappe = rommappa. -->", 1)
    slutt = side[f2:]
    planer: dict[str, list] = {}
    for r in rom:
        planer.setdefault(r["plan"], []).append(r)
    mid = []
    for pl, lst in planer.items():
        mid += [f"      <!-- ===================== Plan {pl} ({len(lst)} rom) ===================== -->",
                '      <ResponsivePane minWidth="pref" forceNewRow="true">',
                '        <BorderPane name="content" margin="8.0 5.0 12.0 5.0" padding="8.0 12.0 10.0 12.0" border="1.0 solid #dcdcdc" fill="white">',
                '          <GridPane name="content" columnCount="1" halign="left" valign="top" rowGap="0.0">', "",
                f'            <BoundLabel text="Plan {pl}" font="bold 14.0pt Tahoma" foreground="#404040" halign="left" padding="5.0 5.0 3.0 1.0"/>', "",
                f'            <PxInclude ord="file:^{_mappe_for(spec)}/{INC_MAPPE}/inc_romliste_overskrift_v7.px"/>', ""]
        for r in lst:
            v = "Rommappe=s:" + _esc_var(r["ord"])
            mid += [f"            <!-- {r['nr']} -->",
                    f'            <PxInclude ord="file:^{_mappe_for(spec)}/{INC_MAPPE}/inc_romliste_rad_v7.px" variables={quoteattr(v)}/>', ""]
        mid += ["          </GridPane>", "        </BorderPane>", "      </ResponsivePane>", ""]
    t = Tegning(1160, 100 + sum(60 + len(l) * 28 for l in planer.values()), "Oversikt romstyring")
    t.tekst(20, 14, 700, 44, "Oversikt romstyring", 26, fet=True)
    y = 70
    for pl, lst in planer.items():
        t.boks(10, y, 1140, 52 + len(lst) * 28, c="#dcdcdc", stiplet=False)
        t.tekst(24, y + 6, 300, 26, f"Plan {pl}", 14, fet=True)
        for i, c in enumerate(("Rom", "Temperatur", "Aktiv SP", "Settpunkt", "Varme", "CO2", "Spjeld")):
            t.tekst(24 + i * 150, y + 30, 140, 18, c, 11, c="silver", fet=True)
        for i, r in enumerate(lst):
            t.tekst(24, y + 52 + i * 28, 120, 22, r["nr"], 12, fet=True)
            t.verdi(174, y + 52 + i * 28, 120, 22, r["ord"][len("station:|"):] + "/RT", 12)
        y += 66 + len(lst) * 28
    t.xml = "\n".join([start.rstrip("\n"), "", *mid, slutt.lstrip("\n")]).replace("\r\n", "\n")
    t.ekstra = {f"{INC_MAPPE}/inc_romliste_overskrift_v7.px": hode, f"{INC_MAPPE}/inc_romliste_rad_v7.px": rad}
    return t


_SPJ_KOL = (("Luftmengde", ("FLOW", "LUFT", "MV_FLOW")), ("Posisjon", ("POS", "PV_POS")), ("Settpunkt", ("SP", "SP_POS", "SETP")),
            ("Min m³/h", ("MIN", "FLOWMIN", "FLOW_MIN")), ("Maks m³/h", ("MAX", "FLOWMAX", "FLOW_MAX")), ("Nominell", ("NOM", "NOMINAL", "FLOW_NOM")))


def _spjeld(an: dict) -> list[dict]:
    """Dampers: components SK or SQ with a number, wherever they sit (in the air system or in a room folder)."""
    ut = []
    for s in an["systemer"]:
        for k in s["komp"].values():
            if _pre(k) not in ("SK", "SQ") or not k["tall"]:
                continue
            kol = {}
            for p in k["punkter"]:
                sl = p["orig"].upper()
                for navn, alt in _SPJ_KOL:
                    if sl in alt and navn not in kol:
                        kol[navn] = p
            if not kol:
                continue
            ut.append({"navn": k["navn"], "sys": s["id"], "nr": s["nr"], "kol": kol,
                       "luft": {"4": "Tilluft", "5": "Avtrekk"}.get(k["tall"][0], "Annet"),
                       "type": "Trykkuavhengig (SQ)" if _pre(k) == "SQ" else "Spjeld (SK)"})
    return sorted(ut, key=lambda d: (d["luft"], d["sys"], d["navn"]))


def side_spjeldliste(spec: dict, an: dict) -> Tegning | None:
    """One row per damper with air flow, position, setpoint, minimum, maximum and nominal flow, grouped as supply and extract."""
    sp = _spjeld(an)
    if not sp:
        return None
    grupper: dict[str, list] = {}
    for d in sp:
        grupper.setdefault(d["luft"], []).append(d)
    x0 = (30, 330, 420, 510, 600, 690, 780)
    t = Tegning(900, 120 + sum(60 + len(l) * 24 for l in grupper.values()), "Spjeldliste")
    t.tekst(30, 10, 700, 40, "Spjeldliste", 24, fet=True)
    y = 60
    for g, lst in grupper.items():
        t.boks(30, y, 840, 22, c="#e0e0e0", stiplet=False, fyll="#e0e0e0")
        t.tekst(35, y + 1, 280, 20, {"Tilluft": "Tilluftsspjeld CAV/VAV", "Avtrekk": "Avtrekksspjeld CAV/VAV"}.get(g, "Andre spjeld"), 12)
        for i, (c, _) in enumerate(_SPJ_KOL):
            t.tekst(x0[i + 1], y + 1, 85, 20, c, 12, hal="right")
        for j, d in enumerate(lst):
            yy = y + 28 + j * 24
            t.tekst(35, yy, 290, 20, f"{d['sys']} {d['navn']}", 12, hal="left")
            for i, (c, _) in enumerate(_SPJ_KOL):
                pk = d["kol"].get(c)
                if pk:
                    t.verdi(x0[i + 1], yy, 85, 20, _ord(spec, pk["enhet"], pk["sti"], pk["slot"]), 12, hal="right")
        y += 40 + len(lst) * 24
    return t


# --------------------------------------------------------------------------- floor plans with the rooms placed on them
PLAN_MAPPE = "Planbilder"


def side_planbilde(spec: dict, an: dict, pl: dict, nr: int) -> Tegning | None:
    """A floor plan picture with a small label per placed room: the room number and the measured temperature.
    The user placed the markers (the page suggests, the user moves); here they only become coordinates."""
    import base64
    m = re.match(r"data:image/(png|jpeg|jpg|svg\+xml);base64,(.*)", pl.get("bilde") or "", re.S)
    if not m:
        return None
    try:
        bytes_ = base64.b64decode(m.group(2), validate=False)
    except Exception:
        return None
    if len(bytes_) > 12_000_000:
        return None
    ext = {"png": "png", "jpeg": "jpg", "jpg": "jpg", "svg+xml": "svg"}[m.group(1)]
    rom = {r["nr"]: r for r in _rom_rader(spec, an)}
    w0, h0 = max(float(pl.get("w") or 1000), 1), max(float(pl.get("h") or 700), 1)
    B = 1400.0
    H = B * h0 / w0
    fil = re.sub(r"[^\w\-]", "_", str(pl.get("navn") or f"Plan_{nr}")) or f"Plan_{nr}"
    stasjon = f"images/{_mappe_for(spec).split('/', 1)[1]}/{fil}.{ext}"
    ut = ['<?xml version="1.0" encoding="UTF-8"?>', "<!-- Niagara Presentation XML. Laget av NABU. -->",
          '<px version="1.0" media="hx:HxPxMedia">', "<import>"]
    ut += [f'  <module name="{x}"/>' for x in ("baja", "bajaui", "converters", "gx", "kitPx", "vykonPro")]
    ut += ["</import>", "<content>", f'<CanvasPane viewSize="{_f(B)},{_f(H)}" scale="fitRatio">', "",
           f'  <Picture layout="0.0,0.0,{_f(B)},{_f(H)}" image="file:^{stasjon}" scale="fitRatio"/>', ""]
    t = Tegning(int(B), int(H), f"Planbilde {fil}")
    plassert = 0
    for mk in pl.get("markorer") or []:
        r = rom.get(str(mk.get("rom")))
        if not r:
            continue
        cx, cy = float(mk["x"]) * B, float(mk["y"]) * H
        ordr = r["ord"][len("station:|"):] + "/RT"
        ut += [f'  <Label layout="{_f(cx - 30)},{_f(cy - 18)},60.0,14.0" text={quoteattr(r["nr"])} font="bold 8.0pt Tahoma" foreground="#404040" background="white" halign="center"/>',
               f'  <BoundLabel layout="{_f(cx - 30)},{_f(cy - 4)},60.0,18.0" font="10.0pt Tahoma" foreground="#404040" background="white" halign="center">',
               f'    <BoundLabelBinding ord={quoteattr(ordr)} degradeBehavior="hide" statusEffect="none">',
               '      <ObjectToString name="text" format="%out.value%"/>', "    </BoundLabelBinding>",
               f'    <PopupBinding ord={quoteattr(ordr)}/>', "  </BoundLabel>", ""]
        t.boks(cx - 30, cy - 18, 60, 36, c="#404040", stiplet=False)
        t.tekst(cx - 30, cy - 18, 60, 14, r["nr"], 8, fet=True, hal="center")
        t.verdi(cx - 30, cy - 4, 60, 18, ordr, 10, hal="center")
        plassert += 1
    ut += ["</CanvasPane>", "</content>", "</px>", ""]
    if not plassert:
        return None
    t.xml = "\n".join(ut)
    t.filer = {stasjon: bytes_}
    return t


def med_endringer(spec: dict, bilder: dict, an: dict | None = None, kart=None) -> dict[str, tuple[str, list[str], int]]:
    """{file: (px, keys, changes that took)}: every page with what the user moved, wrote and took away on it."""
    alle = (spec.get("valg") or {}).get("endringer") or {}
    return {n: _med_mine(t, alle.get(n) or [], spec, an, kart) for n, t in bilder.items()}


def _med_mine(t, endringer: list, spec: dict, an: dict | None, kart=None) -> tuple[str, list[str], int]:
    """One page with the user's changes on it. A part they put in or turned round is one of the module's, and is fitted to the names the
    component has here, like the rest of the page was."""
    import nabu_rediger
    px, nokler, n = nabu_rediger.bruk(getattr(t, "xml", None) or tegning_til_px(t), endringer)
    bib, base = (an or {}).get("_bibliotek"), getattr(t, "base", None) or ""
    if n and bib is not None and (base or getattr(t, "absolutt", False)) and any((d.get("a") or {}).get("ord") or "PxInclude" in str(d.get("xml") or "") for d in endringer):
        import nabu_modul
        import nabu_tilpass
        kjente = nabu_modul.kjente_stier(spec, an)
        if kart:                                                  # the page is written with the paths of their station already
            if "_hjemme" not in an:
                an["_hjemme"] = {kart.hjem(o) for o in kjente}
            kjente = an["_hjemme"]
        px = nabu_tilpass.side(px, base, kjente, bib, getattr(t, "ekstra", None))
        t.ekstra = dict(getattr(t, "ekstra", None) or {}) | {f: x for f, x in bib.filer.items() if f in px}
    return px, nokler, n


def bygg_bilder(spec: dict, an: dict | None = None) -> dict:
    """{filnavn: Tegning} for what the user asked for."""
    valg = spec.get("valg") or {}
    inn = valg.get("bilder") or {}
    an = an or analyser(spec)
    ut: dict[str, Tegning] = {}
    import nabu_modul
    steder = {q for e in spec.get("enheter", []) for r_ in e.get("rader", []) if (q := _prefiks_av(_tokens(r_[3] if len(r_) > 3 else ""))) and re.search(r"[+\[]", q)}
    nabu_modul.STED.set(next(iter(steder)) if len({re.sub(r"[\W_]", "", q).upper() for q in steder}) == 1 else "")
    # which systems share a central picture is settled first: the home page links to it
    import nabu_sentral
    nabu_sentral.plan(spec, an)
    spec["_sentral_sys"] = an.get("_sentral_sys") or {}
    import nabu_hjem
    if inn.get("hjem", True):
        ut["Hjemside.px"] = None                       # first in the list, made last: it links to the others
    if inn.get("topologi", True):
        ut["Topologi.px"] = nabu_hjem.topologi(spec, an) or side_topologi(spec, an)
    ut.update(nabu_sentral.bygg(spec, an))
    import nabu_maskin
    import nabu_modul
    import nabu_tabell
    if inn.get("varme", True):
        for s in an["systemer"]:                       # a heat pump or a chiller with its own controls
            if s.get("maskin") and (t_ := nabu_maskin.side(spec, an, s)) is not None:
                ut[n_ := nabu_maskin.sidenavn(s, an)] = t_
                spec["_sentral_sys"][s["id"]] = n_
    for s in an["systemer"]:
        if not _lager_side(spec, s):
            continue
        puls()
        t_ = None
        if s["system"] == "360":
            import nabu_luft
            t_ = nabu_luft.side(spec, an, s)
            if t_ is None and nabu_luft.bare_soner(spec, an, s):
                continue                       # dampers and rooms of a unit another controller runs: they are in the lists
        if t_ is not None:
            pass
        elif valg.get("maler", True) and s["system"] in nabu_modul.MODUL_MALER:
            # a page from the module or the library, fitted to this system, when one fits well
            t_ = nabu_modul.beste(spec, an, s)
        if t_ is not None:
            pass
        elif s["system"] != "360" and nabu_tabell.bare_maalere(spec, an, s):
            continue
        elif (s["system"] != "360" or nabu_kilder.har_modul()) and (t_ := nabu_tabell.systemtabell(spec, an, s)) is not None:
            pass
        elif s["system"] in ("320", "330", "310") and s["kurser"]:
            t_ = side_varme(spec, an, s)
        elif s["system"] == "360" and (valg.get("tegning", "standard") == "standard") and __import__("nabu_std").har_vifte(s):
            import nabu_std
            t_ = nabu_std.side_vent(spec, an, s)
        else:
            t_ = side_vent(spec, an, s)
        t_.base = nabu_modul.system_base(spec, s)
        t_.sys_id = s["id"]
        ut[_sidenavn(s)] = t_
    # a system counted into a central picture that has nothing the picture draws (a dry cooler alone): its signals as a table
    # and a machine with a controller of its own, of which the central picture shows the running signal and no more
    vist_: dict[str, int] = {}
    for t_ in ut.values():
        if getattr(t_, "xml", None) and getattr(t_, "base", None):
            for m_, n_ in nabu_hjem._mapper_vist(t_.xml, t_.base).items():
                vist_[m_] = vist_.get(m_, 0) + n_
            vist_[t_.base] = 10_000
    for s in an["systemer"]:
        if s["id"] in spec["_sentral_sys"] and s["system"][:1] == "3" and sum(len(k["punkter"]) for k in s["komp"].values()) >= 4:
            b_ = nabu_modul.system_base(spec, s)
            if b_ and vist_.get(b_, 0) * 4 < sum(len(k["punkter"]) for k in s["komp"].values()) and not nabu_tabell.bare_maalere(spec, an, s) and not any(r_.mappe.startswith(b_ + "/") for r_ in nabu_tabell.rom(spec, an)):
                t_ = nabu_tabell.systemtabell(spec, an, s)
                if t_ is not None:
                    t_.base, t_.sys_id = b_, s["id"]
                    n_ = _sidenavn(s)
                    ut[n_ if n_ not in ut else n_[:-3] + "_signaler.px"] = t_
    if inn.get("maalere", True):
        import nabu_maaler
        m_ = nabu_maaler.side(spec, an, ut)
        if m_:
            ut.update(m_)
        elif (e_ := nabu_tabell.energimaalere(spec, an)) is not None:
            ut["Energimaalere.px"] = e_
    if inn.get("rom", True):
        r_ = nabu_tabell.romliste(spec, an) or side_romliste(spec, an)
        if r_ is not None:
            ut.update(nabu_tabell.i_sider(r_, f"{ROM_MAPPE}/Romoversikt.px", _mappe_for(spec)))
    if inn.get("spjeld", True):
        sp_ = nabu_tabell.spjeldliste(spec, an) or side_spjeldliste(spec, an)
        if sp_ is not None:
            ut.update(nabu_tabell.i_sider(sp_, f"{nabu_tabell.SPJELD}/Spjeldoversikt.px", _mappe_for(spec)))
    for i_, pl_ in enumerate(valg.get("planer") or [], 1):
        pt = nabu_tabell.planbilde(spec, an, pl_, i_) or side_planbilde(spec, an, pl_, i_)
        if pt is not None:
            ut[f"{PLAN_MAPPE}/{re.sub(r'[^\w\-]', '_', str(pl_.get('navn') or f'Plan_{i_}')) or f'Plan_{i_}'}.px"] = pt
    if nabu_kilder.har_modul():
        # what is left when the units, the central, the rooms and the dampers have their pages: a drinking water plant, a
        # pressurised laboratory, a day tank. The stations give those a page too, and a table shows all they have
        romm_, paa_, rest_ = [r_.mappe for r_ in nabu_tabell.rom(spec, an)], inn.get("resten", True), {}
        for s in an["systemer"]:
            n_ = sum(len(k["punkter"]) for k in s["komp"].values())
            av_ = inn.get("ventilasjon", True) is False if s["system"] == "360" else inn.get("varme", True) is False and s["system"] in ("310", "320", "330", "350", "370")
            if av_ or s["id"] in spec["_sentral_sys"] or _sidenavn(s) in ut or _sidenavn(s) in rest_ or not s["nr"] or not re.fullmatch(r"3[1-9]\d|[4-7]\d\d", s["system"]) or n_ < (3 if s["system"][0] == "3" else 8):
                continue
            b_ = nabu_modul.system_base(spec, s)
            if not b_ or any(m_.startswith(b_ + "/") for m_ in romm_) or s["system"] == "360" and nabu_luft_bare_soner(spec, an, s) or nabu_tabell.bare_maalere(spec, an, s):
                continue
            if (t_ := nabu_tabell.systemtabell(spec, an, s)) is not None:
                t_.base, t_.sys_id = b_, s["id"]
                rest_[_sidenavn(s)] = t_
                if paa_:
                    spec["_sentral_sys"][s["id"]] = _sidenavn(s)
        rest_.update(nabu_tabell.grenspjeld(spec, an))
        an["_rest"] = len(rest_)                                          # what the switch stands for, on or off
        if paa_:
            ut.update(rest_)
    if inn.get("custom", False):
        for n_, (tittel_, rader_) in _gap_sider(spec, an).items():
            ut[n_] = side_gap(spec, tittel_, rader_, "Hjemside.px")
    _tilpass_sider(spec, an, {n: t for n, t in ut.items() if t is not None})
    an["_brukt"] = _brukt_i({n: t for n, t in ut.items() if t is not None and re.match(r"\d{3}/", n)})
    if inn.get("teknisk", False):
        import nabu_teknisk
        tekn_ = nabu_teknisk.side(spec, an, {n: t for n, t in ut.items() if re.match(r"\d{3}/", n)})
        samlet = None if tekn_ else side_teknisk_samlet(spec, an)
        if tekn_:
            ut.update(tekn_)
        elif samlet is not None:
            ut[f"{TEKN_MAPPE}/TekniskeSignaler.px"] = samlet
        else:
            for s in an["systemer"]:
                if s["system"] != "-" and (s["system"] in ("360", "320", "330", "350", "370", "310") or inn.get("annet")):
                    ut[_teknisk_navn(s)] = side_teknisk(spec, an, s)
    if "Hjemside.px" in ut:
        ut["Hjemside.px"] = nabu_hjem.side(spec, an, ut) if nabu_kilder_har() else side_hjem(spec, an)
    nabu_hjem.delte(spec, an, {n: t for n, t in ut.items() if t is not None})
    nabu_hjem.lenker(spec, ut)
    return ut


def nabu_luft_bare_soner(spec: dict, an: dict, s: dict) -> bool:
    import nabu_luft
    return nabu_luft.bare_soner(spec, an, s)


def nabu_kilder_har() -> bool:
    import nabu_kilder
    return nabu_kilder.har_modul()


def _fyll_logg(xml: str, base: str, spec: dict, an: dict) -> str:
    """A page of the user's own can have the frame for the log standing empty. It gets the temperatures of this system, and
    where there are none the heading and the frame go: a heading with nothing under it says that something is missing."""
    if not base or 'text="Logger' not in xml:
        return xml
    xml = re.sub(r'(<String\b[^>]*name="title"[^>]*value=")Beskrivende tittel her!"', r'\1Temperaturer"', xml)              # what the module's template says to whoever draws by hand
    try:
        rot = ET.fromstring(xml.encode("utf-8"))
    except ET.ParseError:
        return xml
    foreldre = {c: p for p in rot.iter() for c in p}
    hode = next((e for e in rot.iter("BoundLabel") if (e.get("text") or "").startswith("Logger")), None)
    while hode is not None and (foreldre.get(hode) is None or foreldre[hode].tag != "FlowPane"):
        hode = foreldre.get(hode)
    if hode is None:
        return xml
    flyt = foreldre[hode]
    l = list(flyt)
    i = l.index(hode)
    neste = l[i + 1] if i + 1 < len(l) else None
    # a chart without a single line in it is as empty as no chart, and one that is tied to the whole system draws every log under it at once:
    # that is the template's own line, which was to be filled in
    hele = lambda e: (e.get("ord") or "").replace("station:|", "")[5:].strip("/.") in ("", base.strip("/"))          # noqa: E731
    graf = next((e for e in neste.iter("WebWidget") if "Chart" in (e.get("js") or "")), None) if neste is not None else None
    if graf is not None and not any(e.tag == "WbViewBinding" and not hele(e) for e in graf.iter()):
        for p in neste.iter():
            if graf in list(p):
                p.remove(graf)
                break
    tom = neste is not None and not any(e.tag not in ("ResponsivePane", "BorderPane", "ScrollPane", "FlowPane", "GridPane") for e in neste.iter())
    if neste is not None and not tom and not any((e.get("text") or "") and "20.0pt" in (e.get("font") or "") for e in neste.iter("BoundLabel")):
        return xml                                             # there is something in it
    temp: dict[str, str] = {}
    vann, sp = set(), ["", ""]                               # what is measured in the water of a coil, and the setpoint of the supply that is in force
    for s in an["systemer"]:
        for k in s["komp"].values():
            for p in k["punkter"]:
                o = _ord(spec, p["enhet"], p["sti"], p["slot"])[5:]
                if p["art"] != "num" or not o.startswith(base + "/"):
                    continue
                n, b = o.rsplit("/", 1)[-1], str(p.get("beskr") or "")
                if not sp[0] and re.fullmatch(r"(?i)AktSpTill?|SpAktTill?|TilluftSPK|SPK_?Tilluft|RT40\d?_(?:SPK|SP_?Akt|WSp)", n):
                    sp[0] = o
                if not sp[1] and re.search(r"(?i)(aktuelt|arbeidende|kalkulert|utregnet|beregnet).{0,12}(settp|sp).{0,14}tilluft", b) and not re.search(r"(?i)min|maks|trykk|mengde", b):
                    sp[1] = o
                if not re.match(r"RT\d", k["navn"] or ""):
                    continue
                if re.match(r"RT[45]5", k["navn"]) or re.search(r"(?i)vann|varmebatteri|kj[øo]lebatteri|\bretur\b", b):
                    vann.add(k["navn"])
                if re.fullmatch(r"RT\d+\w?(?:_(?:MV|PV|TI|M))?|MV|PV|TI|M", n) and not re.search(r"settp|\bsp\b|grense|kalk", b, re.I):
                    temp.setdefault(k["navn"], o)
    if tom:
        flyt.remove(neste)
    if not temp:
        flyt.remove(hode)
    else:
        luft = {k: o for k, o in temp.items() if k not in vann}
        l = [o for _, o in sorted((luft if len(luft) > 1 else temp).items())[:6]] + [o for o in (sp[0] or sp[1],) if o]
        bind = "".join(f"<WbViewBinding ord={quoteattr('slot:' + o[len(base) + 1:])}/>" for o in l)
        flyt.insert(i + 1, ET.fromstring('<ResponsivePane maxWidth="100.0%" minWidth="20.0%"><BorderPane name="content" margin="10.0" padding="0.0" border="1.0 solid null">'
                                         '<WebWidget name="content" js="view:webChart:ChartWidget" preferredSize="300.0,500.0"><Boolean name="enabled" f="3" value="true"/>'
                                         f'<Ord name="defaultOptions" f="3" value="file:^charts/defaultOptions.chart"/><String name="title" f="3" value="Temperaturer"/>{bind}</WebWidget></BorderPane></ResponsivePane>'))
    ut = re.sub(r"^<\?xml[^>]*\?>\s*", "", ET.tostring(rot, encoding="us-ascii").decode("ascii"))
    return '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Niagara Presentation XML -->\n' + ut


def _tilpass_sider(spec: dict, an: dict, ut: dict) -> None:
    """Includes that ask for names the component does not have are swapped for copies that ask for the right ones."""
    import nabu_hjem
    import nabu_modul
    import nabu_tilpass
    import nabu_teknisk
    bib = an["_bibliotek"] = nabu_tilpass.Bibliotek(_mappe_for(spec), nabu_tilpass.autotilstander(
        (_ord(spec, p["enhet"], p["sti"], p["slot"])[5:], nabu_teknisk._tilstander(p)) for s in an["systemer"] for k in s["komp"].values() for p in k["punkter"] if p["art"] in ("enum", "bool")))
    kjente = nabu_modul.kjente_stier(spec, an)
    kilder: dict[str, int] = {}
    for t in ut.values():
        if (k := str(getattr(t, "kilde", "") or "")) and nabu_hjem.samme_nr(k, str(getattr(t, "sys_id", "") or "")):
            kilder[k] = kilder.get(k, 0) + 1
    for t in ut.values():
        puls()
        if getattr(t, "xml", None) and (getattr(t, "base", None) or getattr(t, "absolutt", False)):
            foer = set(bib.filer)
            t.xml = nabu_hjem.hodetekst(spec, an, t, kilder)
            egne = getattr(t, "ekstra", None) or {}
            t.xml = nabu_tilpass.rydd(nabu_tilpass.side(t.xml, getattr(t, "base", None) or "", kjente, bib, egne), getattr(t, "base", None) or "", kjente)
            t.xml = nabu_tilpass.rene_kort(_fyll_logg(t.xml, getattr(t, "base", None) or "", spec, an), getattr(t, "base", None) or "", kjente)
            brukt = {f for f in bib.filer if f.rsplit("/", 1)[-1] in t.xml}
            if brukt | (set(bib.filer) - foer):
                t.ekstra = dict(getattr(t, "ekstra", None) or {}) | {f: bib.filer[f] for f in brukt}


def rader_med_slotnavn(spec: dict, an: dict | None = None) -> list[dict]:
    """The device list with the last tag part swapped for the module slot name, where the user said yes."""
    an = an or analyser(spec)
    nytt = {}
    for s in an["systemer"]:
        for k in s["komp"].values():
            for p in k["punkter"]:
                if p["slot"] != p["orig"]:
                    nytt[p["key"]] = p["slot"]
    ut = []
    for e in spec.get("enheter", []):
        navn = (e.get("navn") or "Enhet").strip() or "Enhet"
        rader = []
        for f in e.get("rader", []):
            f = list(f) + [""] * (34 - len(f))
            sl = nytt.get(f"{navn}|{f[3]}")
            if sl:
                f[3] = bytt_siste(f[3], sl)
            rader.append(f)
        ut.append(dict(e, rader=rader))
    return ut


# --------------------------------------------------------------------------- what to suggest, and the whole build
def _oppsett(an: dict) -> str:
    """Plants that already name their slots after the module (S, A, MAN, KMD ...) get the module's layout; the rest are
    laid out the way the tag says, which is how the stations built from them look."""
    alle = [p for s in an["systemer"] for k in s["komp"].values() for p in k["punkter"]]
    if not alle:
        return "modul"
    modul = sum(1 for p in alle if p["orig"].upper() in MODUL_SLOTS)
    return "modul" if modul / len(alle) >= 0.5 else "stasjon"


def anbefaling(an: dict, spec: dict) -> dict:
    import nabu_tabell
    rom_ = nabu_tabell.rom(spec, an)
    return _anbefaling(an, spec, rom_, nabu_tabell)


def _anbefaling(an: dict, spec: dict, rom_: list, nabu_tabell) -> dict:
    """What the plant looks like, and the choices that fit it. The page starts from this, so most of it is already answered."""
    sys_ = [s for s in an["systemer"] if s["system"] != "-"]
    def navn(sn):
        return [s["id"] for s in sys_ if s["system"] in sn]
    dybde = []
    for e in spec.get("enheter", []):
        for f in e.get("rader", [])[:400]:
            dybde.append(len([d for d in str(f[3] if len(f) > 3 else "").split(".") if d]))
    dybde.sort()
    median = dybde[len(dybde) // 2] if dybde else 1
    kurser = sum(len(s["kurser"]) for s in sys_)
    alarm = sum(1 for s in an["systemer"] for k in s["komp"].values() for p in k["punkter"] if p["alarm"])
    trend = sum(1 for s in an["systemer"] for k in s["komp"].values() for p in k["punkter"] if p["trend"])
    pre = _anleggsprefiks(dict(spec, valg={}))
    uten = sum(1 for e in _vanlige(spec) for f in e.get("rader", []) if (d := _tokens(f[3] if len(f) > 3 else "")) and _hode_lengde(d) and not _prefiks_av(d)) if pre else 0
    return {
        "prefiks": pre, "prefiksUten": uten,
        "vent": navn(("360",)), "varme": navn(("320",)), "kjol": navn(("330", "350", "370")), "tappevann": navn(("310",)),
        "annet": [s["id"] for s in sys_ if s["system"] not in ("360", "320", "330", "350", "370", "310")],
        "antall": {k: len({s["id"].split(" ")[0] for s in sys_ if s["system"] in sn and not s.get("maskin")}) for k, sn in (("vent", ("360",)), ("varme", ("320",)), ("kjol", ("330", "350", "370")))}
                  | {"maskin": sum(1 for s in sys_ if s.get("maskin")), "resten": an.get("_rest", 0)},
        "kurser": kurser, "enheter": len(an["enheter"]),
        "struktur": "ledd" if median >= 3 else ("enkel" if median == 2 else "flat"),
        "punkter": sum(e["punkter"] for e in an["enheter"]),
        "alarm": alarm, "trend": trend,
        "beckhoff": any(re.match(r"^[A-Za-z]{1,4}[._]\d{3}[._]", str(f[3] if len(f) > 3 else "")) for e in spec.get("enheter", []) for f in e.get("rader", [])[:400]),
        "forslag": len(an["forslag"]),
        "oppsett": _oppsett(an),
        # one page for all of it while it can be taken in: past eight main lines each gets its own
        "energi": "samlet" if len({(s["system"], int(s["nr"]) // 10 if s["nr"].isdigit() and int(s["nr"]) >= 10 else -int(s["nr"] or 0) if s["nr"].isdigit() else s["nr"]) for s in sys_ if s["system"] in ("320", "330", "370", "310")}) <= 8 and any(len({s["system"] for s in sys_ if s["system"] in ("320", "330", "370", "310") and s["enheter"] and s["enheter"][0] == e["navn"]}) > 1 for e in an["enheter"]) else "spredt",
        "rom": len(rom_), "spjeld": len({s["id"] + k["navn"] for s in an["systemer"] for k in s["komp"].values() if _pre(k) in ("SK", "SQ")}) or sum(1 for r in rom_ if r.har(*(n for n in nabu_tabell._SIGN if n[0] == "S" and n[1] in "QK"))),
        "romliste": [{"id": f"{r.bygg}|{r.kode}", "nr": r.kode, "plan": r.plan, "hus": r.bygg, "navn": r.navn} for r in rom_],
    }


def _scene(t: Tegning) -> dict:
    return {"w": t.w, "h": t.h, "navn": t.navn, "f": t.f}


def _med_fasit(spec: dict) -> tuple[dict, dict]:
    """With a station export as the answer sheet, the points go where the station has them and the module's own
    renaming is left alone: the plant is the standard here."""
    if (spec.get("valg") or {}).get("fasit") and nf.aktiv():
        enheter, rap = nf.bruk(spec.get("enheter", []))
        return dict(spec, enheter=enheter, _stasjon=rap.pop("tekster", None) or {}, valg=dict(spec.get("valg") or {}, standard=False, slotNavn="original")), rap
    return spec, {"aktiv": False}


def kilde_tekst(t) -> str:
    """Where a page came from, in words for the person choosing."""
    k = getattr(t, "kilde", None)
    if not k:
        return ""
    if k == "modul:statsbygg":
        return "Statsbyggs maler"
    if k == "modul:maskin":
        return "maskin"
    if k.startswith("modul:"):
        navn = {"ventilation/rotary.px": "ventilasjon med roterende gjenvinner", "ventilation/cross.px": "ventilasjon med kryssveksler",
                "ventilation/glycol.px": "ventilasjon med batterigjenvinner", "view_system_360.px": "ventilasjon",
                "view_system_360_cross.px": "ventilasjon med kryssveksler", "view_system_320.px": "varme",
                "thermal/heat_central.px": "varmesentral", "thermal/cool_central.px": "kjølesentral",
                "thermal/sanitary_central.px": "tappevann"}.get(k[6:], k[6:])
        if k.startswith("modul:ventilation/") and (getattr(t, "styring", None) or {}).get("gjenvinner") == "ingen":
            navn = "ventilasjon"                          # made from the page with a wheel, and there is none on this one
        return f"Modulens mal for {navn}"
    if k.startswith("mal:"):
        return f"Din mal for {k[4:]}"
    return "Ditt bilde " + "/".join(k.replace("\\", "/").split("/")[-4:])


_SIST: dict = {}      # the last plant that was read, so one page can be made again without reading it all
_VINDUER: dict[str, dict] = {}                       # the same for the two windows that asked last: each has its own plant and its own choices


def sist(vindu: str = "") -> dict:
    return _VINDUER.get(vindu, {}) if vindu else _SIST


class Utdatert(BaseException):
    """The window has asked anew, and nobody waits for this answer any more."""


_LAAS, _KOLAAS = threading.RLock(), threading.Lock()
_KO: dict[str, list[float]] = {}                     # {window: the numbers of the questions it has under way}
_TRAAD = threading.local()


@contextlib.contextmanager
def alene(vindu: str = "", nr: float = 0.0):
    """The plant is read with memories the modules share, so one is made at a time. A window that asks anew before it has got its answer
    wants the newest only, and the one it no longer waits for is given up at the next page instead of being drawn to the end."""
    with _KOLAAS:
        ko = _KO.setdefault(vindu, [])
        ko.append(nr)
    try:
        with _LAAS:
            _TRAAD.nyere = (lambda: max(ko, default=0) > nr) if nr else None
            try:
                puls()
                yield
            finally:
                _TRAAD.nyere = None
    finally:
        with _KOLAAS:
            ko.remove(nr)
            if not ko:
                _KO.pop(vindu, None)


def puls() -> None:
    """Said between the pages: is there still somebody waiting for this?"""
    if (f := getattr(_TRAAD, "nyere", None)) and f():
        raise Utdatert


def en_side(side: str, endringer: list, vindu: str = "") -> dict | None:
    """One page of the last plant with these changes on it: {px, nokler, endret, filer}, the last being the parts of its own that it shows."""
    m = sist(vindu)
    t = (m.get("tegninger") or {}).get(side)
    if t is None:
        return None
    px, nokler, n = _med_mine(t, nb.rene_tekster(endringer or []), m["spec"], m["an"], m.get("kart"))
    return {"px": px, "nokler": nokler, "endret": n, "filer": {k: v for k, v in (getattr(t, "ekstra", None) or {}).items() if isinstance(v, str) and k in px}}


def _med_anbefalt(spec: dict) -> dict:
    """What the user has not chosen follows what the plant looks like, from the first drawing on."""
    v = spec.get("valg") or {}
    if v.get("oppsettValgt") and v.get("energiValgt"):
        return spec
    an = analyser(spec)
    a = anbefaling(an, spec)
    ny = dict(v)
    if not v.get("oppsettValgt"):
        ny["oppsett"] = a["oppsett"]
    if not v.get("energiValgt"):
        ny["energi"] = a["energi"]
    return dict(spec, valg=ny) if ny != v else spec


def _les_om(spec: dict, fasit: dict, kart=None) -> dict:
    """The tags read before anything is built from them. With an answer sheet the paths are the station's own. Controllers with
    Statsbygg's marks among others have been read already."""
    if fasit.get("aktiv"):
        return spec
    import nabu_tagg
    if kart:
        alle, lest = spec.get("enheter") or [], lambda e: kart.har((e.get("navn") or "Enhet").strip() or "Enhet")
        ny, endret = nabu_tagg.les_om(dict(spec, enheter=[e for e in alle if not lest(e)]))
        resten = iter(ny.get("enheter") or [])
        ny = dict(ny, enheter=[e if lest(e) else next(resten) for e in alle])
    else:
        ny, endret = nabu_tagg.les_om(spec)
    return dict(ny, _lest=endret) if endret else ny


def _flere_visninger(sider: dict) -> dict[str, list]:
    """{station path of a folder: [(view, file)]} besides the Systembilde: Innstillinger on a system, Rombilde on a room."""
    ut: dict[str, list] = {}
    for t in sider.values():
        for v in getattr(t, "visninger", None) or []:
            ut.setdefault("slot:" + t.base, []).append(v)
        for o, fil in (getattr(t, "rom", None) or {}).items():
            ut.setdefault("slot:" + o, []).append(("Rombilde", fil))
    return ut


def _sbbog(sider: dict) -> dict:
    """The folders of a Statsbygg station that hold no points."""
    return next((t.bog for t in sider.values() if getattr(t, "bog", None)), {})


def _med_mapper(plante: dict, bog: dict, kart) -> dict:
    """The plant as the station will have it: with the folders behind the buttons, what they say, and the mark on every point."""
    import nabu_statsbygg
    steder, mapper, vis = plante["steder"], set(plante["mapper"]), plante["visninger"]
    for o, knapper in bog.get("system", {}).items():
        for n, tittel, tips in knapper:
            mapper.add(f"{o}/{n}")
            steder[f"{o}/{n}/tittel"], steder[f"{o}/{n}/tips"] = {"text": tittel}, {"text": tips}
    for o, (tittel, tips, lenke) in bog.get("bygg", {}).items():
        steder |= {f"{o}/tittel": {"text": tittel}, f"{o}/tips": {"text": tips}, f"{o}/lenke": {"text": lenke}}
    for o, t in bog.get("omrade", {}).items():
        steder[f"{o}/BetjeningsOmrade"] = {"out.value": t}
    for sti, tittel, tips, fil in bog.get("eiendom", ()):
        o = "/Drivers/Eiendommer" + ("/" + sti if sti else "")
        mapper.add(o)
        if tittel:
            steder[f"{o}/tittel"], steder[f"{o}/tips"] = {"text": tittel}, {"text": tips}
        if fil:
            vis[o] = [("Systembilde", fil)]
    merke = {}
    for deler, c in kart.plass.values():
        if t := nabu_statsbygg.tfm(".".join(deler), c).get("tfmMerke"):
            merke.setdefault("/".join(nb.slot(x) for x in deler), t)
    return dict(plante, mapper=sorted(mapper), merke=merke)


def _statsbyggs_egne(spec: dict, kart) -> bool:
    """A Statsbygg plant gets Statsbygg's own pages, unless the person wants it drawn as every other plant."""
    import nabu_sbmal
    return bool(kart) and kart.hele and ((spec.get("valg") or {}).get("statsbygg") or {}).get("stil") != "vanlig" and nabu_sbmal.har_maler()


def forhand(spec: dict, vindu: str = "") -> dict:
    import nabu_modul
    nabu_modul.glem_filer()
    spec, fasit = _med_fasit(nb.vask(spec))
    import nabu_statsbygg
    kart = nabu_statsbygg.start(spec)                    # a Statsbygg plant is drawn with the tags the others have, and written back
    spec = kart.spec if kart and kart.hele else _les_om(kart.spec if kart else spec, fasit, kart)
    spec = _med_anbefalt(spec)
    puls()
    an = analyser(spec)
    spec2 = rader_ferdig(spec, an)
    puls()
    an2 = analyser(dict(spec2, valg=dict(spec2.get("valg") or {}, slotNavn="original")))
    puls()
    import nabu_hjem
    import nabu_modul
    import nabu_niagara
    import nabu_sporsmal
    spec2 = nabu_hjem.med_stasjonstekst(spec2, an2)
    egne = _statsbyggs_egne(spec, kart)
    if egne:
        import nabu_sbmal
        kart.knytt(spec2)
    tegninger = nabu_sbmal.lag(spec2, kart, _mappe_for(spec)) if egne else bygg_bilder(spec2, an2)
    import nabu_tabell
    puls()
    bib = an2.get("_bibliotek")
    romvis = nabu_tabell.romvisninger(spec2, an2, bib) if bib and ((spec.get("valg") or {}).get("bilder") or {}).get("rom", True) else {}
    steder = nabu_hjem.stedslotter(spec2, an2, tegninger)
    sporsmal = [] if egne else nabu_sporsmal.finn(spec2, an2, tegninger)
    plante = nabu_niagara.plante(spec2, an2)
    ekte = spec2
    if kart:
        if not egne:
            kart.ferdig(spec2, tegninger, bib)
        romvis, steder, ekte = kart.nokler(romvis), kart.nokler(steder), kart.ekte(spec2)
        plante = {"punkt": kart.nokler(plante["punkt"]), "mapper": sorted({kart.hjem(o) for o in plante["mapper"]} | {o.rsplit("/", i)[0] for o in kart.v2r.values() for i in (1, 2, 3)})}
    import nabu_ur
    if not egne:
        nabu_ur.paa_sidene(spec2, an2, tegninger)
    _SIST.clear()
    _SIST.update(spec=spec2, an=an2, tegninger=tegninger, kart=kart)
    if vindu:
        _VINDUER.pop(vindu, None)
        _VINDUER[vindu] = dict(_SIST)
        while len(_VINDUER) > 2:
            del _VINDUER[next(iter(_VINDUER))]
    ferdige = med_endringer(spec2, tegninger, an2, kart)
    bilder = {n: {"w": t.w, "h": t.h, "navn": t.navn, "px": ferdige[n][0], "nokler": ferdige[n][1], "endret": ferdige[n][2],
                  "base": getattr(t, "base", None) or "", "sted": getattr(t, "sted", None) or (nabu_hjem._bygg_av(t.base) if getattr(t, "base", None) else ""), "styring": getattr(t, "styring", None),
                  "kilde": kilde_tekst(t), "mangler": list(getattr(t, "mangler", []) or [])[:40]}
              for n, t in tegninger.items()}
    # the same number on several controllers, and nothing in the tags to tell them apart: the panel does
    like: dict[tuple, list] = {}
    for n, b_ in bilder.items():
        if b_["base"] and re.match(r"\d{3}/\d{3}", n):
            like.setdefault((re.match(r"\d{3}/(\d{3}(?:_\d+)?)", n).group(1), b_["sted"]), []).append(b_)
    for l_ in like.values():
        if len(l_) > 1:
            for b_ in l_:
                dev_ = nabu_modul._dec(b_["base"].split("/points/")[0].rsplit("/", 1)[-1])
                b_["sted"] = " ".join(x for x in (b_["sted"], nabu_hjem._tavle(dev_) or dev_.replace("_", " ")) if x)
            if len({b_["sted"] for b_ in l_}) < len(l_):                  # one panel with two controllers: the name of the controller then
                for b_ in l_:
                    b_["sted"] = re.sub(r"\b(43\d) (\d{3})\b", r"\1.\2", nabu_modul._dec(b_["base"].split("/points/")[0].rsplit("/", 1)[-1]).replace("_", " "))
    puls()
    mappe_ = _mappe_for(spec)
    sv = nabu_hjem.systemvisninger(tegninger, mappe_)
    import nabu_regler
    sv.update({"slot:" + o: f for o, f in romvis.items()})
    rapport = nb.forhandsvis(dict(ekte, valg=dict(ekte.get("valg") or {}, systemVisninger=sv, _bibliotek=bib, _kart=kart, _flerevis=_flere_visninger(tegninger), _sbbog=_sbbog(tegninger))))
    visninger = {k[5:] if k.startswith("slot:") else k: v for k, v in (rapport.pop("visninger", None) or {}).items()}
    filer = {k: v for t in tegninger.values() for k, v in (getattr(t, "ekstra", None) or {}).items() if isinstance(v, str)} | (bib.filer if bib else {})
    sl = [{k: v for k, v in s.items() if k != "komp" and k[:1] != "_"} | {"komp": [{"navn": k["navn"], "type": k["type"], "n": len(k["punkter"])} for k in s["komp"].values()]} for s in an["systemer"]]
    rapport["ur"] = nabu_ur.rapport(spec2, an2, {} if egne else tegninger)
    plante = dict(plante, visninger=visninger, ur=nabu_ur.plante(spec2, an2), steder={o: q for o, x in steder.items() if (q := {k: t for k, t in x.items() if t})})
    if egne:
        plante = _med_mapper(plante, _sbbog(tegninger), kart)
    return {"rapport": rapport, "sjekk": sjekkliste(spec2, an2, rapport, [], fasit, tegninger, bool(egne)), "systemer": sl, "enheter": an["enheter"], "forslag": an["forslag"],
            "anbefalt": anbefaling(an, spec), "bilder": bilder, "filer": filer, "plante": plante,
            "varianter": {"grupper": nabu_niagara.varianter()}, "palett": nabu_regler.palett(), "symboler": nabu_niagara.symbolbibliotek(), "sporsmal": sporsmal, "statsbygg": {"bygg": sorted({d[0] for d, _ in kart.plass.values() if re.fullmatch(r"\d{6}", d[0])}), "stil": "vanlig" if not egne else "statsbygg"} if kart and kart.hele else None,
            "mappe": _mappe_for(spec), "fasit": fasit, "aggregat": spec.get("_aggregat") or []}


def _logg_steg(n: int) -> tuple:
    return ("Slå på loggene", f"Niagara slår av logger som limes inn. Åpne ProgramService, trykk Find Objects og velg (Custom Type), history, HistoryExt. Merk {'den ene nye' if n == 1 else f'de {n} nye'}, trykk Edit Slot, velg enabled og sett den til true.",
            "Turn the histories on", f"Niagara turns off histories that are pasted. Open the ProgramService, press Find Objects and pick (Custom Type), history, HistoryExt. Mark the {'new one' if n == 1 else f'{n} new ones'}, press Edit Slot, pick enabled and set it to true.")


def _steg(fil: str, tittel: str, tekst: str, tittel_en: str, tekst_en: str) -> dict:
    """One thing to do in the station. "fil" is which of the files it is about, so that nobody is asked to put in one that was not made."""
    return {"niva": "steg", "fil": fil, "tittel": tittel, "tekst": tekst, "tittelEn": tittel_en, "tekstEn": tekst_en}


def stegene(spec: dict, an: dict, rapport: dict, bilder: dict, egne: bool) -> list[dict]:
    """What is left to do by hand in the station, in the order it is done."""
    import nabu_modul
    import nabu_sentral
    import nabu_ur
    v, ut = spec.get("valg") or {}, []

    def steg(*x):
        ut.append(_steg(*x))

    bog, tell = v.get("lagBog", True) and bool(rapport.get("punkter")), lambda n, en, fl: f"{n} {en if n == 1 else fl}"
    nett, sider = "/".join(x for x in (v.get("nettverk") or "BacnetNetwork", (v.get("samlemappe") or "").strip()) if x), len(bilder)
    if bog:
        hvor, hvor_en = (f"Kopier enhetene fra bog-fila inn i {nett}, og mappa Eiendommer inn i Drivers.", f"Copy the devices in the bog file into {nett}, and the folder Eiendommer into Drivers.") if egne else (f"Kopier innholdet i bog-fila inn i {nett}.", f"Copy what is in the bog file into {nett}.")
        steg("bog", "Lim inn punktene", f"{hvor} Slett testpunkter med samme navn først. Enhetene har med seg id-en sin, så stasjonen skal finne adressene selv. Blir en stående nede, kjør Discover og Match på den.",
             "Paste the points", f"{hvor_en} Delete test points with the same name first. The devices bring their id, so the station should find the addresses by itself. If one stays down, run Discover and Match on it.")
    if kl := (rapport.get("alarmklasser") if bog else None):
        liste = ", ".join(f"{nabu_modul._dec(n)} ({c})" for n, c in kl.items())
        if v.get("alarmklasser", True):
            steg("klasser", "Lim inn alarmklassene", f"Fila Alarmklasser hører hjemme i AlarmService. Trekk Alarm på hver klasse til Route Alarm på konsollen, ellers vises ikke alarmene der. Finnes klassene fra før, hopp over dette. {liste}.",
                 "Paste the alarm classes", f"The file Alarmklasser belongs in the AlarmService. Draw Alarm on each class to Route Alarm on the console, or the alarms do not show there. Skip this if the station has the classes already. {liste}.")
        else:
            steg("klasser", "Lag alarmklassene", f"Punktene ber om disse, og de må finnes i AlarmService: {liste}.", "Make the alarm classes", f"The points ask for these, and they must be in the AlarmService: {liste}.")
    if hent := (rapport.get("ur") or {}).get("hent"):
        liste = ", ".join(f"{nabu_ur.visnavn(x[0])} ({x[1]})" for x in hent)
        steg("ur", "Hent tidsprogrammene", f"Åpne Schedules under enheten, kjør Discover og legg dem til med navnet de har. Sidene er alt koblet til navnene. {liste}. De er ikke med i bog-fila, for da ville stasjonen skrevet sin utgave ned i kontrolleren.",
             "Fetch the schedules", f"Open Schedules under the device, run Discover and add them with the names they have. The pages are already tied to those names. {liste}. They are not in the bog file, as the station would then write its own version down into the controller.")
    if bog and (n := int(rapport.get("logger") or 0)):
        steg("bog", *_logg_steg(n))
    if sider:
        mappe, utenfor = _mappe_for(spec).rsplit("/", 1)[-1], any(f.startswith("images/") for t in bilder.values() for f in getattr(t, "filer", None) or {})
        steg("bilder", "Legg inn bildene", f"Pakk ut zip-fila og legg mappa «{mappe}» i px/Bygg. Ligger det en gammel med samme navn der, ta vare på Custom og slett resten. Bildene henter deler fra modulen, så den må ligge i stasjonen." + (" Plantegningene ligger i images/Bygg og kopieres til samme sted." if utenfor else ""),
             "Put in the pages", f"Unzip the file and put the folder “{mappe}” in px/Bygg. If an old one with the same name lies there, keep Custom and delete the rest. The pages bring in parts of the module, so it must be in the station." + (" The floor plans lie in images/Bygg and are copied to the same place." if utenfor else ""))
    if bog and not egne and bilder.get("Hjemside.px"):
        ute = nabu_sentral._utefoler(spec, an, None)
        sti = nabu_modul._dec(ute.split("slot:", 1)[-1]).removeprefix("/Drivers/") if ute else ""
        steg("hjem", "Legg inn mappa under Hjem", "Fila Hjem er mappa bygget har under Hjem, med forsiden, topologien og listene." + (f" Dra {sti} til in16 på Utetemperatur." if ute else "") + " Facility kommer fra paletten, hvis bygget skal ha været.",
             "Put in the folder under Hjem", "The file Hjem is the folder of the building under Hjem, with the front page, the topology and the lists." + (f" Drag {sti} to in16 on Utetemperatur." if ute else "") + " Facility comes from the palette, if the building is to have the weather.")
    if sider:
        steg("bilder", "Se over", "Åpne ett bilde av hver type i Workbench og oppdater det.", "Look it over", "Open one page of each kind in Workbench and refresh it.")
    return ut


def sjekkliste(spec: dict, an: dict, rapport: dict, kontroll: list, fasit: dict, bilder: dict, egne: bool = False) -> list[dict]:
    """What there is to say about this plant before the files are pasted, most important first, and then the steps in the
    station. The page and the report show the same list. Only what is particular to the plant stands here, and every item
    carries its English words too."""
    import nabu_modul
    import nabu_ur
    v = spec.get("valg") or {}
    ut: list[dict] = []

    def add(niva, tittel, tekst, tittel_en, tekst_en, **mer):
        ut.append({"niva": niva, "tittel": tittel, "tekst": tekst, "tittelEn": tittel_en, "tekstEn": tekst_en, **mer})

    def fl(n, en, flere):
        return f"{n} {en if n == 1 else flere}"

    if kontroll:
        liste = "; ".join(str(x) for x in kontroll[:4]) + (f" (+{len(kontroll) - 4})" if len(kontroll) > 4 else "")
        add("maa", "Kontrollen fant feil i bog-fila", liste, "The check found errors in the bog file", liste)
    if l := rapport.get("feil"):
        add("maa", f"{fl(len(l), 'rad', 'rader')} ble ikke med", f"De kan ikke bli punkter: {'; '.join(l[:3])}.", f"{fl(len(l), 'row was', 'rows were')} left out", f"They cannot become points: {'; '.join(l[:3])}.")
    if l := rapport.get("dobbelObjekt"):
        add("maa", f"{fl(len(l), 'punkt deler', 'punkter deler')} objekt med et annet", f"Samme type og instans to ganger på en enhet, så Niagara får to punkter som leser det samme: {', '.join(l[:3])}.",
            f"{fl(len(l), 'point shares', 'points share')} an object with another", f"The same type and instance twice on one device, so Niagara gets two points reading the same thing: {', '.join(l[:3])}.")
    if agg := spec.get("_aggregat"):
        gj, mask = [a for a in agg if a["gjettet"]], [a for a in agg if a.get("maskin")]
        eks, eks_en = (", ".join(f"{a['navn']} {er} {a['system']}" for a in (gj or agg)[:6] if a["system"]) + (f" (+{len(gj or agg) - 6})" if len(gj or agg) > 6 else "") for er in ("er", "is"))
        hva, hva_en = ("Varmepumper og kjølemaskiner", "Heat pumps and chillers") if len(mask) == len(agg) else ("Utstyr med egen automatikk", "Equipment with its own controls") if mask else ("Aggregater med egen automatikk", "Units with their own controls")
        if gj:
            add("maa", "Systemnummeret er gjettet", f"Ingen navn eller tagger sier hvilket system dette er: {eks}. Rett det under Klargjør.", "The system number is a guess", f"No name or tag says which system this is: {eks_en}. Correct it under Prepare.", id="aggregat", knapp=["Rett dem", "Correct them"])
        elif eks:
            add("info", hva, f"Kjent igjen på punktene og satt på plass: {eks}.", hva_en, f"Recognised by their points and put in place: {eks_en}.")
        if ute := [(a["navn"], a["av"] - a["med"]) for a in agg if a["av"] > a["med"]]:
            n, liste = sum(x[1] for x in ute), ", ".join(f"{a} ({c})" for a, c in ute[:6]) + (f" (+{len(ute) - 6})" if len(ute) > 6 else "")
            add("info", f"{n} punkter er holdt utenfor", f"Innstillinger og enkeltfeil som ingen sider bruker: {liste}. Velg Alle på enheten under Klargjør hvis du vil ha dem med.",
                f"{n} points are left out", f"Settings and single faults no page uses: {liste}. Choose All on the device under Prepare if you want them in.", id="aggregat", knapp=["Se dem", "See them"])
    if l := rapport.get("navnekonflikt"):
        add("bor", f"{fl(len(l), 'navn ble likt et annet', 'navn ble like')}", f"To punkter ender på samme navn i samme mappe, og det siste fikk _2: {', '.join(l[:3])}. Rett taggen i NABO.",
            f"{fl(len(l), 'name came out like another', 'names came out alike')}", f"Two points end up with the same name in the same folder, and the later one got _2: {', '.join(l[:3])}. Fix the tag in NABO.")
    if (n := rapport.get("hoppetAlarm")) and v.get("alarmAnalog") != "hopp":
        lav, hoy = (f"{float(v.get(k, d)):g}" for k, d in (("alarmLav", -40), ("alarmHoy", 100)))
        add("bor", f"{fl(n, 'måling', 'målinger')} med alarmklasse varsler ikke", "Undersentralen melder ikke alarm for dem, så stasjonen får aldri vite det. Slå på alarmen i undersentralen, eller la stasjonen varsle utenfor faste grenser.",
            f"{fl(n, 'measurement', 'measurements')} with an alarm class will not warn", "The controller does not report an alarm for them, so the station is never told. Turn the alarm on in the controller, or let the station warn outside fixed limits.",
            id="grenser", knapp=[f"Bruk {lav} og {hoy}", f"Use {lav} and {hoy}"])
    if n := rapport.get("alarmUsikker"):
        add("info", f"{fl(n, 'måling varsler', 'målinger varsler')} når undersentralen melder alarm", "NABE har ikke fått lest om den gjør det på disse punktene. Det leses av seg selv når enhetene er på nettet.",
            f"{fl(n, 'measurement warns', 'measurements warn')} when the controller reports an alarm", "NABE has not been able to read whether it does so for these points. That is read by itself when the devices are on the network.")
    if n := rapport.get("hoppetTrinn"):
        add("bor", f"{fl(n, 'punkt', 'punkter')} med trinn varsler ikke", "De har alarmklasse, men undersentralen melder ikke alarm for dem, og ingen av trinnene heter noe med feil eller alarm.",
            f"{fl(n, 'point', 'points')} with steps will not warn", "They have an alarm class, but the controller does not report an alarm for them, and none of the steps is called a fault or an alarm.")
    if l := spec.get("_snudd"):
        n, hvem = len(l), ", ".join(l[:5]) + (f" (+{len(l) - 5})" if len(l) > 5 else "")
        if v.get("byttOrd") is True:
            add("info", f"Ordene for av og på er byttet på {fl(n, 'punkt', 'punkter')}", f"Undersentralen kaller 0 for på og 1 for av: {hvem}. I stasjonen heter 1 på.",
                f"The words for off and on are swapped for {fl(n, 'point', 'points')}", f"The controller calls 0 on and 1 off: {hvem}. In the station 1 is on.", id="ord", knapp=["Bytt tilbake", "Swap them back"])
        else:
            add("bor", f"{fl(n, 'punkt har', 'punkter har')} av og på omvendt", f"Undersentralen kaller 0 for på og 1 for av: {hvem}. Den som velger på i stasjonen, slår av.",
                f"{fl(n, 'point has', 'points have')} off and on the wrong way round", f"The controller calls 0 on and 1 off: {hvem}. Whoever chooses on in the station switches it off.", id="ord", knapp=["Bytt ordene", "Swap the words"])
    if rapport.get("ukjenteEnheter"):
        par = list(rapport["ukjenteEnheter"].items())
        liste = ", ".join(f"{n} ({c})" for n, c in par[:6]) + (f" (+{len(par) - 6})" if len(par) > 6 else "")
        add("bor", f"{fl(len(par), 'måleenhet er ukjent', 'måleenheter er ukjente')}", f"Punktene får ingen enhet i Niagara: {liste}.", f"{fl(len(par), 'unit is unknown', 'units are unknown')}", f"Those points get no unit in Niagara: {liste}.")
    if gj := (rapport.get("ur") or {}).get("gjett"):
        liste = ", ".join(Path(x).stem.replace("_", ".", 1).replace("_", " ") for x in gj[:6]) + (f" (+{len(gj) - 6})" if len(gj) > 6 else "")
        add("bor", "Tidsstyringen er gjettet", f"NABE har ikke lest tidsprogrammene til {liste}. Der står malens navn med riktig systemnummer. Les enhetene i NABE, så kommer de riktige navnene av seg selv.",
            "The schedules are a guess", f"NABE has not read the schedules of {liste}. The pages have the template's names with the right system number. Read the devices in NABE, and the right names come by themselves.")
    if (na := rapport.get("selvAlarm", 0)) + (nl := rapport.get("selvLogg", 0)):
        hva, hva_en = [f"alarm på {fl(na, 'punkt', 'punkter')}"] * bool(na) + [f"logg på {nl}"] * bool(nl), [f"an alarm to {fl(na, 'point', 'points')}"] * bool(na) + [f"a history to {nl}"] * bool(nl)
        add("info", f"NABU har gitt {' og '.join(hva)}", "Undersentralene sier det ikke selv, for beskrivelsene har ingen SD-kode. Feil, vakter og sikkerhetsbrytere har fått alarm. Det som måles og styres har fått logg. Hvert punkt kan endres i Stasjonen.",
            f"NABU has given {' and '.join(hva_en)}", "The controllers do not say it themselves, as the descriptions have no SD code. Faults, guards and safety switches have an alarm. What is measured and controlled has a history. Each point can be changed in Station.")
    if n := rapport.get("utenTekst"):
        add("bor", f"{fl(n, 'punkt har', 'punkter har')} trinn uten ord", "Enheten har ingen ord for trinnene, og NABU vet ikke hva de betyr. De heter Verdi 1 og Verdi 2.",
            f"{fl(n, 'point has', 'points have')} steps without words", "The device has no words for the steps, and NABU does not know what they mean. They are called Verdi 1 and Verdi 2.")
    if fasit.get("aktiv") and fasit.get("ukjent"):
        n, m = fasit["ukjent"], fasit.get("ekstra", 0)
        add("bor", f"{fl(n, 'punkt fantes', 'punkter fantes')} ikke i eksporten", f"De er plassert etter taggen. {fl(m, 'punkt', 'punkter')} står bare i stasjonen.", f"{fl(n, 'point was', 'points were')} not in the export", f"They are placed by their tag. {fl(m, 'point is', 'points are')} only in the station.")
    if n := sum(len(k["punkter"]) for s_ in an["systemer"] if s_["system"] == "-" for k in s_["komp"].values()):
        add("bor", f"{fl(n, 'punkt', 'punkter')} uten system", "Taggene sier ikke hvilket system de hører til. De er med i bog-fila, og står under Tekniske signaler.",
            f"{fl(n, 'point', 'points')} without a system", "The tags do not say which system they belong to. They are in the bog file, and stand under Technical signals.")
    if n := sum(1 for p in v.get("planer") or [] for m in p.get("markorer") or [] if m.get("gjettet")):
        add("bor", f"{fl(n, 'rom', 'rom')} er plassert på gjetning", "Tegningen har ingen romnumre å lese. Se at hvert merke står på riktig rom under Planbilder.", f"{fl(n, 'room is', 'rooms are')} placed by guessing", "The drawing has no room numbers to read. See that each mark is on the right room under Floor plans.")
    if n := rapport.get("lange"):
        add("info", f"{fl(n, 'langt navn', 'lange navn')}", "Over 60 tegn som Niagara-navn. Det går, men gir trege lister.", f"{fl(n, 'long name', 'long names')}", "Over 60 characters as a Niagara name. It works, but makes slow lists.")
    if spec.get("_lest"):
        import nabu_tagg
        n, eks = nabu_tagg.forklar(spec["_lest"])
        add("info", f"{fl(n, 'tagg er lest', 'tagger er lest')} om", f"De sa ikke rett ut hvor punktet hører til, og er plassert etter beskrivelsen, enhetsnavnet eller resten av anlegget. {eks}. BACnet-objektene er de samme.",
            f"{fl(n, 'tag is', 'tags are')} read anew", f"They did not say straight out where the point belongs, and are placed by the description, the device name or the rest of the plant. {eks.replace(' leses som ', ' is read as ')}. The BACnet objects are the same.")
    if ord_ := rapport.get("ordValgt"):
        n, liste = sum(ord_.values()), ", ".join(f"{k} ({c})" for k, c in sorted(ord_.items(), key=lambda x: -x[1]))
        add("info", f"NABU har satt ord på {fl(n, 'punkt', 'punkter')}", f"Enheten har ingen ord for av og på her. De har fått ordene anleggene pleier å bruke, etter hva punktet er: {liste}.",
            f"NABU has put words on {fl(n, 'point', 'points')}", f"The device has no words for on and off here. They have the ones the plants tend to use, by what the point is: {liste}.")
    if v.get("oppsett", "modul") != "stasjon" and (n := len(an.get("forslag") or [])):
        add("info", f"{fl(n, 'slot har', 'slots har')} fått modulens navn", "Bildene bruker de nye navnene. Fjern haken på dem du vil beholde.", f"{fl(n, 'slot has', 'slots have')} the module's name", "The pages use the new names. Untick the ones you want to keep.")
    if gap := _gap_sider(spec, an) if (v.get("bilder") or {}).get("custom", True) else {}:
        n_ = sum(len(r_) for _, r_ in gap.values())
        add("info", f"{fl(n_, 'punkt', 'punkter')} uten eget bilde", f"De står i {fl(len(gap), 'tabell', 'tabeller')} i Custom/Generert. Kopier dem du vil beholde opp i Custom, for Generert byttes ut neste gang.",
            f"{fl(n_, 'point', 'points')} without a page of their own", f"They stand in {fl(len(gap), 'table', 'tables')} in Custom/Generert. Copy the ones you want to keep up into Custom, as Generert is replaced next time.")
    if mgl := [(n, m) for n, t in bilder.items() for m in getattr(t, "mangler", None) or []]:
        add("info", f"{fl(len(mgl), 'del av malene er', 'deler av malene er')} tatt bort", f"Anlegget har ikke det de viste: {', '.join(f'{m} i {n}' for n, m in mgl[:3])}.",
            f"{fl(len(mgl), 'part of the templates is', 'parts of the templates are')} taken out", f"The plant does not have what they showed: {', '.join(f'{m} in {n}' for n, m in mgl[:3])}.")
    return ut + stegene(spec, an, rapport, bilder, egne)


def rapport_tekst(anlegg: str, punkter: int, liste: list[dict]) -> str:
    navn = {"maa": "MÅ SJEKKES", "bor": "BØR SJEKKES", "steg": "I STASJONEN", "info": "VERDT Å VITE"}
    ut = [f"NABU-rapport for {anlegg or 'anlegget'}", f"{punkter} punkter", ""]
    for niva in ("maa", "bor", "steg", "info"):
        rader = [x for x in liste if x["niva"] == niva]
        if rader:
            ut.append(navn[niva])
            ut += [f"  {f'{i}.' if niva == 'steg' else '-'} {x['tittel']}: {x['tekst']}" for i, x in enumerate(rader, 1)]
            ut.append("")
    return "\r\n".join(ut)


def nav_fil(spec: dict, mappe: str, bilder: dict) -> str:
    """The navigation file the plants have (auto_gen.nav): Hjem with the overview pages, then one node per system,
    pointing at the system folder so it opens on its Systembilde."""
    from xml.sax.saxutils import quoteattr as q
    hjem = f"file:^{mappe}/Hjemside.px" if "Hjemside.px" in bilder else "null"
    ut = ['<?xml version="1.0" encoding="UTF-8" standalone="no"?><nav version="1.0">',
          f'<node icon="module://icons/x16/home.png" name="Hjem" ord={q(hjem)}>']
    for n, navn, ikon in (("Topologi.px", "Topologi", "module://icons/x16/tree.png"),
                          (f"{TEKN_MAPPE}/TekniskeSignaler.px", "Tekniske signaler", "module://icons/x16/list.png"),
                          (f"{ROM_MAPPE}/Romoversikt.px", "Romoversikt", "module://icons/x16/list.png"),
                          ("Spjeldliste/Spjeldoversikt.px", "Spjeldliste", "module://icons/x16/list.png")):
        if n in bilder:
            ut.append(f'<node icon="{ikon}" name={q(navn)} ord={q(f"file:^{mappe}/{n}")}/>')
    sett = set()
    for n, t in sorted(bilder.items(), key=lambda x: x[0]):
        b_ = getattr(t, "base", None)
        if not b_ or b_ in sett:
            continue
        sett.add(b_)
        navn = getattr(t, "sys_id", None) or re.sub(r"_", ".", Path(n).stem, count=1)
        ut.append(f'<node icon="module://icons/x16/folder.png" name={q(navn)} ord={q("station:|slot:" + b_)}/>')
    ut.append("</node></nav>")
    return "".join(ut)


def lag(spec: dict) -> dict:
    import nabu_modul
    nabu_modul.glem_filer()
    spec, fasit = _med_fasit(nb.vask(spec))
    import nabu_statsbygg
    kart = nabu_statsbygg.start(spec)
    spec = kart.spec if kart and kart.hele else _les_om(kart.spec if kart else spec, fasit, kart)
    spec = _med_anbefalt(spec)
    an = analyser(spec)
    spec2 = rader_ferdig(spec, an)
    an2 = analyser(dict(spec2, valg=dict(spec2.get("valg") or {}, slotNavn="original")))
    import nabu_hjem
    spec2 = nabu_hjem.med_stasjonstekst(spec2, an2)
    egne = _statsbyggs_egne(spec, kart)
    if egne:
        import nabu_sbmal
        kart.knytt(spec2)
    bilder = nabu_sbmal.lag(spec2, kart, _mappe_for(spec)) if egne else bygg_bilder(spec2, an2)
    # every system page is the Systembilde of its system folder, the way the plants are set up
    mappe = _mappe_for(spec)
    bib = an2.get("_bibliotek")
    import nabu_tabell
    romvis = nabu_tabell.romvisninger(spec2, an2, bib) if bib and ((spec.get("valg") or {}).get("bilder") or {}).get("rom", True) else {}
    steder, ekte = nabu_hjem.stedslotter(spec2, an2, bilder), spec2
    if kart:
        if not egne:
            kart.ferdig(spec2, bilder, bib)
        romvis, steder, ekte = kart.nokler(romvis), kart.nokler(steder), kart.ekte(spec2)
    import nabu_ur
    if not egne:
        nabu_ur.paa_sidene(spec2, an2, bilder)
    sv = nabu_hjem.systemvisninger(bilder, mappe) | {"slot:" + o: f for o, f in romvis.items()}
    spec3 = dict(ekte, valg=dict(ekte.get("valg") or {}, systemVisninger=sv, _bibliotek=bib, _stedslotter=steder, _kart=kart, _flerevis=_flere_visninger(bilder), _sbbog=_sbbog(bilder)))
    data, rapport = nb.bygg_bog(spec3) if (spec.get("valg") or {}).get("lagBog", True) else (b"", {})
    px, filer = {}, {}
    px[f"{CUSTOM_MAPPE}/LESMEG.txt"] = ("Her legger du egne PX-er.\r\n\r\nCustom/Generert er tegnet av NABU av punktene ingen andre bilder viser (systemer uten bilde, signaler uten komponent). "
                                         "Ta en kopi opp i Custom og tilpass den, for Generert byttes ut ved hver kjøring. NABU skriver aldri andre steder i Custom. "
                                         "Resten av mappa (systembilder, Tekniske_Signaler, Romliste, Planbilder og Include) kan byttes ut med en ny kjøring. Slett den gamle mappa i stasjonen før du limer inn en ny, men ta vare på Custom først.\r\n\r\n"
                                         "Include = byggeklosser andre bilder henter inn (PxInclude). Alt ellers er bilder du åpner (views).\r\n")
    ferdige = med_endringer(spec2, bilder, an2, kart)
    bare = (spec.get("valg") or {}).get("bare") or {}
    if bare.get("sider"):
        return _lag_bare(spec, spec3, an2, bilder, ferdige, bare, mappe)
    for n, t in bilder.items():
        px[n] = ferdige[n][0]
        px.update(getattr(t, "ekstra", {}))
        filer.update(getattr(t, "filer", {}))
    if bib:
        px.update(bib.filer)
    if not egne:                                       # the person's own templates are for the other plants
        px.update(nabu_tabell.vedlegg())
    px["auto_gen.nav"] = nav_fil(spec, mappe, bilder)
    rapport = dict(rapport or {}, fasit=fasit, ur=nabu_ur.rapport(spec2, an2, {} if egne else bilder))
    if spec2.get("_nummerert"):
        rapport["navnekonflikt"] = [*spec2["_nummerert"], *(rapport.get("navnekonflikt") or [])]
    kontroll = nb.valider(data) if data else []
    hjem = nabu_hjem.hjembog(spec2, an2, bilder) if data and not egne else b""
    kontroll += [f"Hjem: {x}" for x in nb.valider(hjem)] if hjem else []
    klasser = nb.alarmklasser(rapport.get("alarmklasser") or {}, nb.slot(mappe.rsplit("/", 1)[-1]) if egne else "") if data and (spec.get("valg") or {}).get("alarmklasser", True) else b""
    kontroll += [f"Alarmklasser: {x}" for x in nb.valider(klasser)] if klasser else []
    sjekk = sjekkliste(spec2, an2, rapport, kontroll, fasit, bilder, bool(egne))
    px[f"{CUSTOM_MAPPE}/Rapport.txt"] = rapport_tekst(spec.get("anlegg") or "", int(rapport.get("punkter") or 0), sjekk)
    return {"bog": data, "hjem": hjem, "klasser": klasser, "rapport": rapport, "px": px, "filer": filer, "kontroll": kontroll, "mappe": _mappe_for(spec), "sjekk": sjekk}


def nb_xml(bog: bytes) -> bytes:
    import io
    import zipfile
    with zipfile.ZipFile(io.BytesIO(bog)) as z:
        return z.read("file.xml")


def _lag_bare(spec: dict, spec3: dict, an: dict, bilder: dict, ferdige: dict, bare: dict, mappe: str) -> dict:
    """Only the pages asked for, with the files they need, and when wanted a bog with only the points they show.
    For the plant that is there already and lacks one page."""
    import posixpath
    import nabu_modul
    sider = [n for n in bare["sider"] if n in bilder]
    sider += [m for n in list(sider) for m in getattr(bilder[n], "sidene", ()) if m in bilder and m not in sider]      # a list in several pages is one list
    px: dict = {}
    filer: dict = {}
    brukt: set[str] = set()
    for n in sider:
        t = bilder[n]
        px[n] = ferdige[n][0]
        for k, x in (getattr(t, "ekstra", None) or {}).items():
            px[k] = x
        filer.update(getattr(t, "filer", None) or {})
        base = getattr(t, "base", None) or ""
        for o in re.findall(r'ord="(?:station:\|)?slot:([^"|]*)', px[n]) + [nabu_modul._dec(re.sub(r"^station\$3a\$7c", "", v))[5:] for v in re.findall(r"=s:((?:station\$3a\$7c)?slot\$3a[^|\"]*)", px[n])]:
            o = re.sub(r"/set$|\|.*$", "", o)
            if o and o != "NA":
                brukt.add(posixpath.normpath(o if o.startswith("/") else base + "/" + o))
    data, rapport = b"", {"punkter": 0, "enheter": [], "logger": 0, "alarmer": 0, "skrivbare": 0, "dobbelObjekt": [], "navnekonflikt": [], "hoppetAlarm": 0, "ukjenteEnheter": {}, "utenTekst": 0, "lange": 0, "feil": [], "alarmklasser": {}}
    if bare.get("bog", True):
        kart = spec3["valg"].get("_kart")
        kjent = (set(kart.mappe.values()) if kart else set()) | (set() if kart and kart.hele else nabu_modul.kjente_stier(spec3, an))
        # a component's include reads what is under it; a whole system or a controller is not a component
        komp = {o for o in brukt if o in kjent and o.count("/") > 5}
        enheter = []
        for e in spec3.get("enheter", []):
            navn = (e.get("navn") or "Enhet").strip() or "Enhet"
            rader = []
            for f in e.get("rader", []):
                o = _ord(spec3, navn, str(f[3]), re.split(r"[._]", str(f[3]))[-1])[5:]
                if o in brukt or kart and any("/".join(o.split("/")[:-i]) in brukt for i in (1, 2, 3)) or not kart and o.rsplit("/", 1)[0] in komp and not re.fullmatch(r"(\$3\d{2,3}|[A-Z]{1,3}|Diverse)", o.rsplit("/", 2)[-2]):
                    rader.append(f)
            if rader:
                enheter.append(dict(e, rader=rader))
        if enheter:
            sv = {k: v for k, v in (spec3["valg"].get("systemVisninger") or {}).items() if any(v.endswith("/" + n) for n in sider)}
            data, rapport = nb.bygg_bog(dict(spec3, enheter=enheter, valg=dict(spec3["valg"], systemVisninger=sv)))
            bib = an.get("_bibliotek")
            if bib:                                       # the views the bog set are asked for by the folders in it
                import io
                import zipfile
                x = zipfile.ZipFile(io.BytesIO(data)).read("file.xml").decode("utf-8")
                px.update({k: v for k, v in bib.filer.items() if f"/{k}\"" in x})
    kontroll = nb.valider(data) if data else []
    sjekk = [{"niva": "info", "tittel": "Bare det du ba om", "tekst": f"{', '.join(n.rsplit('/', 1)[-1] for n in sider)} med filene bildet bruker" + (f" og {rapport['punkter']} punkter." if data else ". Punktene må finnes i stasjonen fra før, på de samme stiene."),
              "tittelEn": "Only what you asked for", "tekstEn": f"{', '.join(n.rsplit('/', 1)[-1] for n in sider)} with the files the page uses" + (f" and {rapport['punkter']} points." if data else ". The points must be in the station already, on the same paths.")}]
    # one page goes into a station that is there already: what comes is put beside what stands there, and nothing is taken away
    if data:
        nett = "/".join(x for x in (spec3["valg"].get("nettverk") or "BacnetNetwork", (spec3["valg"].get("samlemappe") or "").strip()) if x)
        sjekk.append(_steg("bog", "Lim inn punktene", f"Har stasjonen enheten fra før, kopierer du bare de nye mappene fra points i bog-fila inn i points på den. Har den ikke det, kopierer du hele enheten inn i {nett}.",
                           "Paste the points", f"If the station has the device already, copy only the new folders from points in the bog file into points on it. If not, copy the whole device into {nett}."))
        if n := int(rapport.get("logger") or 0):
            sjekk.append(_steg("bog", *_logg_steg(n)))
    mp = mappe.rsplit("/", 1)[-1]
    sjekk.append(_steg("bilder", "Legg inn bildet" if len(sider) == 1 else "Legg inn bildene", f"Pakk ut zip-fila og slå mappa «{mp}» sammen med den i px/Bygg. Det andre i mappa blir stående.",
                       "Put in the page" if len(sider) == 1 else "Put in the pages", f"Unzip the file and merge the folder “{mp}” with the one in px/Bygg. The rest of the folder stays."))
    if not data:
        hvor = nabu_modul._dec(getattr(bilder[sider[0]], "base", None) or "").removeprefix("/Drivers/").strip("/") if sider else ""
        fil = sider[0].rsplit("/", 1)[-1] if sider else ""
        sjekk.append(_steg("bilder", "Fest bildet på mappa", f"Har mappa ikke bildet fra før: høyreklikk {hvor or 'mappa det hører til'}, velg Views og New View, kall det Systembilde og pek på {fil}.",
                           "Put the page on its folder", f"If the folder does not have the page already: right-click {hvor or 'the folder it belongs to'}, choose Views and New View, call it Systembilde and point at {fil}."))
    return {"bog": data, "rapport": rapport, "px": px, "filer": filer, "kontroll": kontroll, "mappe": mappe, "sjekk": sjekk}


# --------------------------------------------------------------------------- the standard Beckhoff profile
ALARM_SLOTS = {"A", "A1", "A2", "A3", "AL", "AL1", "AL2", "KV_AL", "FF", "SERVICE_A"}
LOGG_SLOTS = {"MV", "PV", "C", "S", "D", "SP", "SPK", "MDT", "MV1", "MV2", "MV3", "MV4", "MV5", "MV6"}
# state texts by slot, as the standard has them
TEKST_SLOT = {"A": "Normal|Alarm", "A1": "Normal|Alarm", "A2": "Normal|Alarm", "A3": "Normal|Alarm", "AL": "Normal|Alarm",
              "FF": "Normal|Alarm", "SERVICE_A": "Normal|Service", "KV_AL": "Normal|Alarm", "S": "Av|Start", "D": "Av|Drift",
              "RST": "Normal|Kvitter", "COM": "Feil|OK"}
STD_DELER = ("SB", "JP", "RT", "QT", "XS", "SM")


def standardiser(spec: dict, an: dict) -> list[dict]:
    """The device list in the shape the module expects: system / number / component / slot, loose single signals in
    Diverse, the parts of a coil inside its folder. Text, trend and alarm class are filled in where they are empty."""
    v = spec.get("valg") or {}
    std = v.get("standard", True)
    tellere: dict[tuple, int] = {}
    for s in an["systemer"]:
        for k in s["komp"].values():
            tellere[(s["nummer"], s["nr"], tuple(k["ledd"]), k["navn"])] = len(k["punkter"])
    rom_id = _rom_id(an)
    stasjon = std and v.get("oppsett", "modul") == "stasjon"
    lokasjon, vaner = (_anleggsprefiks(spec), _vaner(spec)) if stasjon else ("", {})
    sider: dict[str, dict] = {}
    for s in an["systemer"]:
        for k in s["komp"].values():
            for p in k["punkter"]:
                sider[p["key"]] = {"s": s, "k": k, "p": p}
    klasse_for = {"FF": 2, "A": 2, "A1": 2, "A2": 3, "A3": 3, "AL": 2, "KV_AL": 3, "SERVICE_A": 3}
    ut = []
    for e in spec.get("enheter", []):
        navn = (e.get("navn") or "Enhet").strip() or "Enhet"
        rader = []
        sb_hode: dict[tuple, str] = {}
        rom_nr: dict[str, set] = {}
        setning_brukt: dict[str, str] = {}
        system_er = lambda h: bool(h) and h[-1].upper() == "SYSTEM"
        felles, kanon = "", {}
        if stasjon:
            felles, kanon = _prefiks_regler([f[3] for f in e.get("rader", []) if len(f) > 3], lokasjon)
            for f in e.get("rader", []):
                d = _tokens(f[3] if len(f) > 3 else "")
                j = _hode_lengde(d)
                if j and j < len(d) and re.fullmatch(r"SB\d+", d[j]):
                    sb_hode.setdefault(tuple(d[j - 2:j]), d[j])
                if j and j == len(d) - 1 and not system_er(d[:j]):
                    rom_nr.setdefault(d[j - 2], {}).setdefault(d[j - 1], 0)
                    rom_nr[d[j - 2]][d[j - 1]] += 1
        for f in e.get("rader", []):
            f = list(f) + [""] * (34 - len(f))
            if len(f) > 35 and f[35] == "sti":                           # put in place by what has been learned: it stands where it stood
                if stasjon and len(f) > 37 and f[37] and re.match(r"3\d\d\.", str(f[3])):
                    f[3] = _med_prefiks(str(f[3]).split("."), felles, kanon)
                rader.append(f)
                continue
            info = sider.get(f"{navn}|{f[3]}")
            if stasjon:
                tag_ = str(f[3]).strip()
                if " " in tag_ and (hel := _setning(tag_)):
                    setning_ = tag_.rsplit(".", 1)[-1]
                    if setning_brukt.setdefault(hel, tag_) != tag_:   # two sentences that come to the same slot: then the words of this one
                        hel = hel.rsplit(".", 1)[0] + "." + re.sub(r"\W+", "_", setning_.partition(" ")[2]).strip("_")
                    f[10] = f[10] or setning_                         # the sentence is the description
                    tag_ = hel
                if vaner.get("foler_mappe"):                                # 350.101.RT401_PV where the others are RT401.PV
                    tag_ = re.sub(r"^((?:.*\.)?(?!56[34])[1-9]\d{2}\.\d{2,3}\.[A-ZÆØÅ]{2}\d{2,3})_(?=\w+$)", r"\1.", tag_)
                d_ = _tokens(tag_)
                if d_ and _hode_lengde(d_):
                    tag_ = _med_prefiks(d_, felles, kanon)
                elif len(d_) > 1 and re.search(r"[+\[]", felles) and not re.search(r"[+\[]", d_[0]):
                    tag_ = f"{felles}.{'.'.join(d_)}"                     # everything on this controller is in that place
                mapper, slot_ = stasjon_deler(tag_, lambda h: sb_hode.get(tuple(h[-2:])), lambda h: len(h) >= 2 and len(rom_nr.get(h[-2], ())) >= 5 and sum(rom_nr[h[-2]].values()) >= 5 * len(rom_nr[h[-2]]))
                f[3] = ".".join([*mapper, slot_])
                info = None
            if info:
                p, k, s = info["p"], info["k"], info["s"]
                if p["slot"] != p["orig"]:
                    f[3] = bytt_siste(f[3], p["slot"])
                sl = p["slot"].upper()
                if std and s["system"] != "-" and s["nr"] and s["id"] not in rom_id:
                    pre = _pre(k)
                    fore = (p["pre"] + ".") if p.get("pre") else ""
                    enkel = tellere.get((s["nummer"], s["nr"], tuple(k["ledd"]), k["navn"]), 0) < 2 and not k["ledd"] and k["navn"] != "SYSTEM"
                    if k["navn"].startswith("("):
                        f[3] = f"{fore}{s['nummer']}.{s['nr']}.Diverse.{p['slot']}"   # a signal with no component of its own
                    elif k["navn"] and enkel and pre not in ("LV", "LX", "VGV"):
                        nm = k["navn"] if sl in ("MV", "S", "A", "C", "PV") else f"{k['navn']}_{p['slot']}"
                        f[3] = f"{fore}{s['nummer']}.{s['nr']}.Diverse.{nm}"
                    elif k["navn"]:
                        ledd = k["ledd"]
                        if not ledd and pre in STD_DELER:
                            over = next((q for q in s["komp"].values() if _pre(q) in ("LV", "LX") and (q["tall"] or "")[-2:] == (k["tall"] or "")[-2:] and not q["ledd"]), None)
                            if over:
                                ledd = [over["navn"]]
                        f[3] = fore + ".".join([s["nummer"], s["nr"], *ledd, k["navn"], p["slot"]])
                if std:
                    if not f[9] and p["art"] in ("bool",) and sl in TEKST_SLOT:
                        a, b = TEKST_SLOT[sl].split("|")
                        f[9] = f"0={a}|1={b}"
                    if not f[11] and sl in LOGG_SLOTS and (v.get("logg", "trend") != "ingen"):
                        f[11] = "Interval|00:05:00"
                    if sl in ALARM_SLOTS and p["art"] == "bool" and not f[12]:
                        f[12] = str(klasse_for.get(sl, 2))
                        f[13] = f[13] or (f[10] or f"{k['navn']} {p['slot']}")
                    if not f[10]:
                        f[10] = f"{k['navn']} {p['slot']}".strip()
                    if not f[8]:
                        f[8] = "1" if re.search(r"celsius|kelvin|degc|°", (f[7] or "").lower()) else ("0" if "percent" in (f[7] or "").lower() else f[8])
            rader.append(f)
        if stasjon and v.get("harmoni", True):
            _engelsk(rader)
            for a_, b_ in harmoniser(rader, vaner):
                spec.setdefault("_harmoni", []).append((navn, a_, b_))
        if stasjon:                                  # two objects with one name: the second is _2 here too, so the pages and the bog agree
            sett_: set[str] = set()
            for f in rader:
                if f[3] in sett_:
                    n_ = 2
                    while f"{f[3]}_{n_}" in sett_:
                        n_ += 1
                    spec.setdefault("_nummerert", []).append(f"{navn}: {f[3]}")
                    f[3] = f"{f[3]}_{n_}"
                sett_.add(f[3])
        ut.append(dict(e, rader=rader))
    return ut


_TIL_DIVERSE = re.compile(r"^(RT|RP|RY|RH|RF|QT|QD|QP|KA|SK)\d+$")
_VENTIL = {"AM": "SB_Auto", "KMD": "SB_Auto", "AO": "SB_AO", "AU": "SB_AU", "MAN": "SB_Manuell", "MANUELL": "SB_Manuell", "BO": "SB_BO"}
_DUO = {"S": "Start", "D": "Drift", "A": "Feil"}


# what the controllers call the signals of a room -> what the module's room pages read
_ROM_NAVN = {"RT": "RT601_PV", "Temperatur": "RT601_PV", "SpTemp": "RT601_SPV_Komf", "SpNatt": "RT601_SPV_Oko", "AktSp": "SPK", "CO2": "RY601_PV", "Co2": "RY601_PV",
             "SP_CO2": "RY601_SP", "RY_SP": "RY601_SP", "Varm": "SB601_C", "Varme": "SB601_C", "VarmeAm": "SB601_KMD", "VarmeMan": "SB601_MAN",
             "Kjol": "LC601_C", "Kjole": "LC601_C", "KjolAm": "LC601_KMD", "KjoleAm": "LC601_KMD", "KjolMan": "LC601_MAN", "KjoleMan": "LC601_MAN"}
# a name written as a sentence (RT401 Temperatur tur varmebatteri): the slot by what the words say
_SETNING = (("SP", r"settpunkt|\bsp\b|setpoint"), ("OpTime", r"driftstid|timeteller"), ("Auto", r"auto\w*av|vender|\bauto\b"), ("A", r"feil|alarm|utl[øo]st|filtervakt|viftevakt|frostvakt"),
            ("C", r"p[åa]drag|utgang|hastighet|turtall"), ("S", r"\bstart\b"), ("D", r"\bdrift\b"), ("PV", r"temperatur|fuktighet|trykk|luftmengde|\bco2\b"))


# a ventilation controller that names its signals in English and in one word (SplyFanVarPos): the component by how the word starts
_ENGELSK = (("JV400", r"(Sply|Supply|Su)Fan|SuCmp"), ("JV500", r"(Exh|Extr?|Ret|Return)Fan"), ("VB", r"(Heating|Htg)(?!Off)"), ("KB", r"(Extra)?(Clg|Cooling)"), ("LX001", r"H(eat)?[Rr]ec|Erc"),
            ("Diverse", r"(Return|Supply|Exh|Extract|Out|Oa|Room)(Air)?(Tmp|Temp|Flow|Prs|Hum)|Damper|Filter|TmpSpvEcSpv"))


def _engelsk(rader: list) -> None:
    """360.001.SplyFanVarPos and its likes, sorted into the folders the plants give them. Only for a unit where the names are many."""
    gr: dict[str, list] = {}
    for f in rader:
        m = re.fullmatch(r"(.*\b36\d\.\d{2,3})\.(?:Diverse\.)?([A-Z][a-z]\w*)", str(f[3]))
        if m:
            gr.setdefault(m.group(1), []).append((f, m.group(2)))
    for fore, l in gr.items():
        if sum(bool(re.match(r"(Sply|Supply|Exh|Heating|Htg|Return)[A-Z]", n)) for _, n in l) < 6:
            continue
        for f, n in l:
            f[3] = f"{fore}.{next((k for k, r in _ENGELSK if re.match(r, n)), 'System')}.{n}"


def _setning(sti: str) -> str | None:
    """MSTP1.360101.JP401 Drift pumpe varmebatteri -> MSTP1.360.101.JP401.D. None when the tag is not of that kind."""
    m = re.fullmatch(r"(.*?)\.?([1-9]\d{2})[._]?(\d{2,3})\.([A-ZÆØÅ]{2}\d{2}[\dx])(?:/([A-ZÆØÅ]{2}\d{3}))?\s+(\D.*)", sti.strip())
    if not m:
        return None
    fore, a, b, k1, k2, tekst = m.groups()
    s = next((x for x, r in _SETNING if re.search(r, tekst, re.I)), None)
    if u := re.search(r"\butekomp\b.*?[_ ]([XY]\d|r(?:Min|Max|Akt))$", tekst, re.I):
        s = f"Utekomp_{u.group(1)}"
    elif u := re.search(r"vender\s+(auto|på|av|man\w*)$", tekst, re.I):
        s = {"auto": "Auto", "på": "Paa", "av": "Av"}.get(u.group(1).lower(), "Man")
    return ".".join(x for x in (fore, a, b, f"{k1}_{k2}" if k2 else k1, s or re.sub(r"\W+", "_", tekst).strip("_")) if x)


def harmoniser(rader: list, vaner: dict | None = None) -> list[tuple[str, str]]:
    """Slot names the module's pictures can read, where the controller has its own: the same few changes the plants make
    by hand after an import. Works on one device's rows (paths with dots) and returns what was changed.

    A valve's AM, MAN and AO become SB_Auto, SB_Manuell and SB_AO, twin pumps get StartA and StartB, a sensor or damper with one signal stands in Diverse, a room sensor goes to
    the room its description names, a room's heating output takes the number of its valve."""
    stier = {str(f[3]) for f in rader}
    under: dict[str, dict[str, list]] = {}
    for f in rader:
        m, _, s = str(f[3]).rpartition(".")
        under.setdefault(m, {})[s] = f
    endret: list[tuple[str, str]] = []

    def til(f: list, ny: str) -> None:
        if ny != f[3] and ny not in stier and not (len(f) > 35 and f[35] == "sti"):
            endret.append((f[3], ny))
            stier.discard(f[3])
            stier.add(ny)
            f[3] = ny
    rom = {m.rsplit(".", 1)[-1]: m for m in under if re.search(r"\.Rom\.[A-ZÆØÅ]?\d{3}\w?$", m)}
    for m, p in under.items():
        ledd = m.split(".")
        komp = ledd[-1]
        for s, f in p.items():                                           # a curve is read as SP_Y1, and the summed alarms of a ready-made controller as AlmA and AlmBC
            if g := re.fullmatch(r"(\w+_SP)_Kurve([XY]\d)", s):
                til(f, f"{m}.{g.group(1)}_{g.group(2)}")
            elif s in ("AlmCl0", "AlmCl1", "AlmCl2") and "AlmCl3" not in p:               # with a class 3 beside them they are four classes, and no sum
                til(f, f"{m}.{ {'AlmCl0': 'AlmSum', 'AlmCl1': 'AlmA', 'AlmCl2': 'AlmBC'}[s]}")
        if len(p) > 2 and komp in ("Diverse", "") or re.fullmatch(r"56[34]", komp):
            for s, f in p.items():                                       # avEnergyHeat01: a heat meter on the bus, its values under one name
                g = re.fullmatch(r"(?:av|ai|ni|nv)?_?(DTemp|Energy|Error|Flow|FTemp|Power|RTemp|Volume)_?(?:Heat|Cool)(\d{1,2})", s, re.I)
                if g:
                    til(f, ".".join((ledd if komp == "Diverse" else ledd + ["Diverse"]) + [f"OE5{int(g.group(2)):02d}", {"dtemp": "DT", "energy": "kWh", "error": "Err", "flow": "m3h", "ftemp": "RT4", "power": "kW", "rtemp": "RT5", "volume": "Volume"}[g.group(1).lower()]]))
        if len(p) > 3 and re.fullmatch(r"[A-ZÆØÅa-zæøå]{5,}", komp) and (g := re.match(r"(Ø?[OØ]ST|VEST|NORD|S[OØ]R|[NSØV])_", next(iter(p)), re.I)) and all(s.startswith(g.group(0)) for s in p):
            for s, f in p.items():                                       # RADKURS.OST.Utekomp.X1: one side only, and the curve page reads Utekomp_X1
                til(f, f"{m}.{s[len(g.group(0)):]}")
        elif re.search(r"utekomp", komp, re.I) and any(re.fullmatch(r"X\d", s) for s in p):
            for s, f in p.items():                                       # a curve in a folder of its own, and the page of it reads Utekomp_X1
                if re.fullmatch(r"[XY]\d|r(Akt|Min|Max)|Off\w+|SPK", s, re.I):
                    til(f, f"{m}.Utekomp_{s}")
        elif re.fullmatch(r"SB\d+", komp):
            if not any(s.lower().startswith("utekomp") for s in p):              # the names of the curve page. The valve page reads the names the controllers have
                continue
            for s, f in p.items():
                if s.upper() in _VENTIL and _VENTIL[s.upper()] not in p:
                    til(f, f"{m}.{_VENTIL[s.upper()]}")
        elif re.fullmatch(r"J[PV]\d+\w*", komp) and "DR" in p and "Drift" not in p and any(s in p for s in ("Start", "Feil", "Auto")):
            til(p["DR"], f"{m}.Drift")                                      # the others are whole words, and so is this
        elif re.fullmatch(r"JP\d+[/_]JP\d+", komp):
            for s, f in p.items():
                g = re.fullmatch(r"([SDA])([12])", s)
                if g:
                    til(f, f"{m}.{_DUO[g.group(1)]}{'AB'[int(g.group(2)) - 1]}")
                elif s == "KMD" and "Auto" not in p:
                    til(f, f"{m}.Auto")
        elif len(p) == 1 and re.fullmatch(r"[A-Z]{2}\d+/[A-Z]{2}\d+", komp) and next(iter(p)) in ("PV", "MV", "A"):
            til(next(iter(p.values())), f"{m}.{komp.split('/')[0]}")          # RT403/GT1 shows itself as RT403
        elif len(p) == 1 and not (vaner or {}).get("foler_mappe") and _TIL_DIVERSE.match(komp) and next(iter(p)) in ("A", "MV", "PV", "DO", "DI", "AI", "Feil") and re.fullmatch(r"\d{2,3}", ledd[-2] if len(ledd) > 1 else ""):
            if not any(q.startswith(m + ".") for q in under):
                til(next(iter(p.values())), ".".join(ledd[:-1] + ["Diverse", komp]))
        elif len(ledd) > 3 and ledd[-2] == "Rom" and re.fullmatch(r"56[34]", ledd[-4]) and re.fullmatch(r"[A-ZÆØÅ]{2,5}\d*", komp):
            if komp[:2] == "SB" and any(re.search(r"kj[øo]lep[åa]drag", str(f[10] or ""), re.I) for f in p.values()):
                komp = "KJOLE"
            for s, f in p.items():                                       # the names the module's room pages read: RT601_PV, SPK, SB601_C, LC601_C
                til(f, ".".join(ledd[:-1] + ["UrGruppe" if s == "KMD" and re.search(r"urgruppe", str(f[10] or ""), re.I) else s if (komp, s) in (("RT601", "SPK"), ("RT601", "KMD")) or komp[:2] == "OU" else f"{ {'VARME': 'SB601', 'KJOLE': (vaner or {}).get('kjol') or 'LC601', 'SPV': 'RT601_SPV', 'SPC': 'RT601_SPC'}.get(komp, komp)}_{s}"]))
        elif komp == "Rom" and len(ledd) > 2 and re.fullmatch(r"56[34]", ledd[-3]) or len(ledd) > 2 and re.fullmatch(r"56[34]", ledd[-3]) and "RT" in p and str(p["RT"][10] or "").startswith("RT601"):
            for s, f in p.items():
                if s == "PV" and re.search(r"temperatur", str(f[10] or ""), re.I):
                    til(f, f"{m}.RT601_PV")
                elif s in _ROM_NAVN and (s in ("Temperatur", "SpTemp", "SpNatt", "AktSp") or "RT_SP" not in p):
                    til(f, f"{m}.{_ROM_NAVN[s].replace('LC601', (vaner or {}).get('kjol') or 'LC601')}")
        elif (vaner or {}).get("rom_mappe") and len(ledd) > 2 and re.fullmatch(r"56[34]", ledd[-3]) and re.fullmatch(r"\d{3,5}\w?", ledd[-2]) and re.fullmatch(r"R[TYHB]\d+|SPV|SPC", komp):
            for s, f in p.items():                                       # the other rooms have a Rom folder: this one gets it too
                til(f, ".".join(ledd[:-1] + ["Rom", f"{'RT601_' if komp[:2] == 'SP' else ''}{komp}_{s}"]))
        elif komp.lower() == "temp":
            for s, f in p.items():
                g = re.fullmatch(r"sv_(RT\d+)", s)
                if g:
                    til(f, ".".join(ledd[:-1] + ["Diverse", g.group(1)]))
        elif komp == "Diverse":
            hode = ".".join(ledd[:-1])
            for s, f in p.items():                                       # the isolator of a fan stands with the fan, and what steers the unit in SYSTEM: there the pages read them
                t_ = str(f[10] or "")
                if (g := re.fullmatch(r"XS(\d+)", s)) and len(k_ := [f"{hode}.{c}{g.group(1)}" for c in ("JV", "JP") if f"{hode}.{c}{g.group(1)}" in under]) == 1 and "XS" not in under[k_[0]] \
                        and not (set(re.findall(r"\b(?:J[VP]|LX|LR|IK|LE)\d{2,3}\b", t_)) - {k_[0].rsplit(".", 1)[-1]}):
                    til(f, f"{k_[0]}.XS")
                elif re.search(r"(^|\.)36\d\.\d+$", hode) and f"{hode}.SYSTEM" in under and re.fullmatch(r"(KaAvtrekk|KaInntak|SysVender|SysTavle)\w*", s) and s not in under[f"{hode}.SYSTEM"]:
                    til(f, f"{hode}.SYSTEM.{s}")
            for s, f in p.items():
                g = re.search(r"\brom\s+([A-ZÆØÅ]?\d{3}\w?)\b", str(f[10] or ""), re.I)
                if g and re.fullmatch(r"R[TYHB]\d+", s) and g.group(1).upper() in rom and rom[g.group(1).upper()].split(".Rom.")[0] == ".".join(ledd[:-1]):
                    til(f, f"{rom[g.group(1).upper()]}.{s}")
        elif re.fullmatch(r"[A-ZÆØÅ]\d{3}\w?(/\d+)?|\d{2,3}\w*", komp):
            sb = sorted({x.split("_")[0] for x in p if re.match(r"SB\d+_", x)})
            if "C" in p and len(sb) == 1:
                til(p["C"], f"{m}.{sb[0]}_C")
            for s, f in p.items():
                g = re.fullmatch(r"(S[KQ][45])0?1_(\w+)", s)             # the first damper of a room: SK4_FLOW, as the lists read it
                if g:
                    til(f, f"{m}.{g.group(1)}_{g.group(2)}")
    return endret


def rader_ferdig(spec: dict, an: dict) -> dict:
    """The spec the bog is built from: slot names, structure and standard texts applied."""
    v = spec.get("valg") or {}
    if v.get("slotNavn", "modul") == "modul" or v.get("standard", True):
        spec2 = dict(spec, enheter=standardiser(spec, an))
        if v.get("standard", True):
            spec2["valg"] = dict(v, struktur="ledd", alarm="merket", logg=v.get("logg", "trend"))
        return spec2
    return spec
