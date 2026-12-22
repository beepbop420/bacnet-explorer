"""Tags read the way a person reads them, before anything is built from them.

Controllers are copied, and the copy keeps the number of the first one. Rooms are written by floor, 05.30, with no word
that they are rooms. A gateway puts its bus in front, and a name that has been through a station comes back with $34 for
the digit 4. Each rule here says what it saw, so the check list can tell the user what was read and how."""
from __future__ import annotations

import re
from collections import Counter

SYS = r"(?:3[1-7]\d|56[34])"
_ROMDEL = r"(?:S[QKB]|R[TYHBMP]|LC|OU|JV|KA)\d{1,3}"
# Rom 05-30, Rom 05-44A, Rom U2-08, Rom U1-VS-01, Rom 10-43.1, and what follows: til 45, og 08, midt
_I_TEKST = re.compile(r"\brom\s+(U\d|\d{2})-((?:[A-Z]{2}-)?\d{2}[A-Z]?(?:\.\d)?)(?![\d-])((?:\s+(?:til|og)\s+\d+)|(?:\s+(?:oest|øst|vest|nord|soer|sør|midt|hoeyre|høyre|venstre)\b))?", re.I)
_I_TAGG = re.compile(r"(?:^|\.)(U\d|[012]\d)\.((?:[A-Z]{2}\.)?\d{2}[A-Z]?)((?:[._](?:til|og)[._]\d+)|(?:\.(?:oest|øst|vest|nord|soer|sør|midt|hoeyre|høyre|venstre)))?(?=\.)", re.I)
_BUSS = re.compile(r"^(?:MSTP|MS_?TP|BUS|LON|TRUNK)[ _-]?\d*\.(?=[1-9]\d{2})", re.I)
_SIDE = {"oest": "øst", "soer": "sør", "hoeyre": "høyre"}


def _tag(f: list) -> str:
    return str(f[3] if len(f) > 3 else "").strip()


def _beskr(f: list) -> str:
    return str(f[10] if len(f) > 10 else "")


def _dekod(t: str) -> str:
    """$3434.014.OU001 is 434.014.OU001: a slot name of a station, with its first digit written as a code."""
    return re.sub(r"\$([2-7][0-9a-fA-F])", lambda m: chr(int(m.group(1), 16)), t) if re.search(r"(?:^|\.)\$3\d", t) else t


def _seksifret(t: str) -> str:
    """360101 is 360.101."""
    return re.sub(rf"(^|\.)({SYS})(\d{{3}})(?=\.)", r"\1\2.\3", t, count=1)


def rom_i(t: str, b: str) -> tuple[str, str, str] | None:
    """(floor, room, the rest of the tag) for a signal of a room that is written by floor: 05.30.SQ401.SP with the text
    Rom 05-30. None when the tag has a system in it, or nothing that sits in a room."""
    if re.search(rf"(?:^|\.){SYS}(?:[._]|$)", t):
        return None
    k = re.search(rf"(?:^|\.)({_ROMDEL}\S*)$", t)
    if not k or "." not in k.group(1):
        return None
    m = _I_TEKST.search(b) or _I_TAGG.search(t[: k.start() + 1])
    if not m:
        return None
    plan, nr, mer = m.group(1).upper(), m.group(2).upper().replace(".", "_").replace("-", "_"), (m.group(3) or "").strip(" ._").lower()
    hale = re.sub(r"[\s._]+", "_", _SIDE.get(mer, mer))
    return plan, f"{plan}_{nr}" + (f"_{hale}" if hale else ""), k.group(1)


def _hale(rest: str) -> list[str]:
    """SQ401.Akt.Max -> SQ401, Akt_Max. SQ501.811.814.SP is the dampers 501 for 811 to 814."""
    d = rest.split(".")
    n = 1
    while n < len(d) - 1 and re.fullmatch(r"\d+(?:_\d+)?", d[n]):
        n += 1
    return ["_".join(d[:n]), "_".join(d[n:])]


def _plannavn(p: str) -> str:
    return "Plan_" + (p.lstrip("0") or "0")


def _nr_i_navn(navn: str) -> tuple[str, str] | None:
    m = re.search(r"(?<!\d)(3[1-7]\d)[._ -]?(\d{3})(?!\d)", navn)
    return (m.group(1), m.group(2)) if m else None


def les_om(spec: dict) -> tuple[dict, list[tuple[str, str, str, str]]]:
    """The spec with its tags read, and what was changed: (device, before, after, why)."""
    enheter = spec.get("enheter", [])
    v = spec.get("valg") or {}
    if v.get("lesOm") is False:
        return spec, []
    romsys = str(v.get("romsystem") or "563")
    endret: list[tuple[str, str, str, str]] = []
    alle: list[list[str]] = []
    for e in enheter:
        rader = e.get("rader", [])
        tagger = [_dekod(_tag(f)) for f in rader]
        buss = {m.group(0).lower() for t in tagger if (m := _BUSS.match(t))}
        if len(buss) == 1:
            tagger = [_BUSS.sub("", t) for t in tagger]
        # XQ112.EM24.Data.VoltL1.L2: the phase is a part of the name
        alle.append([re.sub(r"(?<=\w)\.(L[1-3]N?)$", r"_\1", _seksifret(t)) for t in tagger])

    # the same system number on several controllers, each with a number of its own in its name: copies of the first one
    par = [Counter(m.groups() for t in l if (m := re.match(r"(?:[^\d.]+\.)?(3[1-7]\d)\.(\d{2,3})\.", t))) for l in alle]
    paa = Counter(k for c in par for k in c)
    for i, e in enumerate(enheter):
        eget = _nr_i_navn(str(e.get("navn") or ""))
        if not eget or not par[i]:
            continue
        kopi = {k for k in par[i] if k != eget and paa[k] >= 3}
        if not kopi or sum(par[i][k] for k in kopi) < 0.8 * sum(par[i].values()) or (eget[0], ) not in {(k[0], ) for k in kopi}:
            continue
        for j, t in enumerate(alle[i]):
            m = re.match(r"((?:[^\d.]+\.)?)(3[1-7]\d)\.(\d{2,3})\.", t)
            if m and m.groups()[1:] in kopi:
                alle[i][j] = f"{m.group(1)}{eget[0]}.{eget[1]}.{t[m.end():]}"

    for i, e in enumerate(enheter):
        rader, tagger = e.get("rader", []), alle[i]
        # rooms by floor, when there are enough of them to be a habit and not a coincidence
        funnet = [rom_i(t, _beskr(f)) for t, f in zip(tagger, rader)]
        if sum(x is not None for x in funnet) >= 20:
            forste: dict[str, set] = {}
            for x in funnet:
                if x:
                    forste.setdefault(x[1], set()).add(".".join(_hale(x[2])))
            for j, x in enumerate(funnet):
                if not x:
                    continue
                plan, rom, rest = x
                enkel = re.sub(r"_(?:til|og)_\d+$", "", rom)
                hale = _hale(rest)
                # a damper for 05-30 to 45 stands in the first of the rooms, unless that room has one of the same name
                if enkel != rom and ".".join(hale) not in forste.get(enkel, ()):
                    rom = enkel
                tagger[j] = ".".join([romsys, _plannavn(plan), rom, *hale])
        _navnloese(rader, tagger)
        _dobbel(rader, tagger)

    ut = []
    for e, l in zip(enheter, alle):
        navn = str(e.get("navn") or "Enhet")
        rader = []
        for f, t in zip(e.get("rader", []), l):
            if t != _tag(f) and t:
                endret.append((navn, _tag(f), t, ""))
                f = list(f)
                f[3] = t
            rader.append(f)
        ut.append(dict(e, rader=rader))
    return (dict(spec, enheter=ut), endret) if endret else (spec, [])


def _navnloese(rader: list, tagger: list[str]) -> None:
    """m132_1 and AI_07 are the numbers a program gave its blocks. When the text begins with a component, that is the name."""
    kand: dict[str, list[tuple[int, str]]] = {}
    for j, t in enumerate(tagger):
        m = re.fullmatch(r"(.*\b[1-9]\d{2}\..+?)\.(?:m\d{2,3}[._]\d+|(?:AI|AO|AV|BI|BO|BV|MSV|NV)[_ -]?\d{2,})", t)
        g = re.match(r"([A-ZÆØÅ]{2}\d{2,3}[a-z]?)(?=\s+[A-ZÆØÅa-zæøå])", _beskr(rader[j]))
        if m and g and not re.fullmatch(r"[A-ZÆØÅ]{2,3}\d{2,4}\w*|Rom", m.group(1).rsplit(".", 1)[-1]):          # MV1 under a component is one of its measurements
            kand.setdefault(f"{m.group(1)}.Diverse.{g.group(1)}", []).append((j, t))
    har = set(tagger)
    for ny, l in kand.items():
        if len(l) == 1 and ny not in har:
            tagger[l[0][0]] = ny


def _dobbel(rader: list, tagger: list[str]) -> None:
    """Two objects with one name. The description often tells them apart: another component, another room. When a whole room
    stands there two or three times, each gets a folder of its own."""
    antall = Counter(tagger)
    for j, t in enumerate(tagger):
        if antall[t] < 2:
            continue
        b = _beskr(rader[j])
        m = re.fullmatch(r"(.*\.)([A-ZÆØÅ]{2}\d{3})(\..+)", t)
        g = re.match(r"([A-ZÆØÅ]{2}\d{3})\b(?!\s*[/_])", b)
        if m and g and g.group(1) != m.group(2) and g.group(1)[:2] == m.group(2)[:2]:
            tagger[j] = f"{m.group(1)}{g.group(1)}{m.group(3)}"
            continue
        m = re.match(r"(.*?\b56[34]\.)(\w+)(\..+)", t)
        g = re.search(r"\brom\s+(\d{3,5})\b", b, re.I)
        if m and g and g.group(1) != m.group(2) and len(g.group(1)) == len(m.group(2)):
            tagger[j] = f"{m.group(1)}{g.group(1)}{m.group(3)}"
    antall = Counter(tagger)
    per: dict[str, dict[str, list[int]]] = {}
    for j, t in enumerate(tagger):
        m = re.match(r"(.*?\b56[34]\.\d{3,5})([._].+)", t)
        if m:
            per.setdefault(m.group(1), {}).setdefault(m.group(2), []).append(j)
    for rom, sl in per.items():
        if sum(len(l) > 1 for l in sl.values()) < 3:
            continue
        for s, l in sl.items():
            for n, j in enumerate(sorted(l, key=lambda j: _inst(rader[j])), 1):
                tagger[j] = f"{rom}_{n}.{s.lstrip('._')}"


def _inst(f: list) -> int:
    return int(f[5]) if len(f) > 5 and str(f[5]).isdigit() else 0


def forklar(endret: list[tuple[str, str, str, str]]) -> tuple[int, str]:
    """How many, and one example a person can check."""
    if not endret:
        return 0, ""
    _, a, b, _ = max(endret, key=lambda x: ("Plan_" in x[2], len(x[2])))
    return len(endret), f"{a} leses som {b}"
