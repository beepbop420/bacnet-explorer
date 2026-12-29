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
_SAGT_ROM = re.compile(r"(?:^|[._])[a-z]?Rom[._]?(?:U\d|\d{2})[._](?:[A-Z]{2}[._])?\d{2}[A-Z]?[._]", re.I)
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
    """360101 is 360.101, and so is s360101: a program cannot begin a name with a digit, so it gets a letter in front."""
    if m := re.match(r"[a-z]([1-9]\d{2})(\d{3})(?=\.)", t):
        return f"{m.group(1)}.{m.group(2)}{t[m.end():]}"
    return re.sub(rf"(^|\.)({SYS})(\d{{3}})(?=\.)", r"\1\2.\3", t, count=1)


_FEM = re.compile(r"(\d\d0)(\d{2})\.(?=(SYSTEM|[A-ZÆØÅ]{2,3}(\d)\d{1,2})\b)")


def _femsifret(tagger: list[str]) -> list[str]:
    """36008.JV401 is 360.08: the number of the system in two digits. A room can have five digits too, so the number has to
    have the parts of a system in it, and the sensors of a room (RT601) do not count."""
    har: dict[str, int] = {}
    for t in tagger:
        if (m := _FEM.match(t)) and m[1][0] == "3" and m[4] != "6":
            har[m[1] + m[2]] = har.get(m[1] + m[2], 0) + 1
    if not any(n >= 3 for n in har.values()):
        return tagger
    har = {k for k, n in Counter(t[:5] for t in tagger if re.match(r"3\d0\d{2}\.\D", t)).items() if n >= 3}          # and then its neighbours are written the same way
    return [f"{t[:3]}.{t[3:]}" if t[:5] in har and t[5:6] == "." else t for t in tagger]


def _nummererte(tagger: list[str]) -> None:
    """563.001.Adr.1.Com to Adr.21.Com: twenty-one things of one kind, and each of them is a folder, Adr_1."""
    per: dict[str, dict[str, set]] = {}
    for t in tagger:
        if m := re.match(r"((?:[^.]+\.)?[1-9]\d{2}\.\d{2,3}\.[A-Za-zÆØÅæøå]{2,})\.(\d{1,2})\.(\w.*)", t):
            per.setdefault(m[1], {}).setdefault(m[2], set()).add(m[3])
    like = {k for k, v in per.items() if len(v) >= 3 and len(set.intersection(*v.values())) >= 2}
    for j, t in enumerate(tagger):
        if (m := re.match(r"(.+?)\.(\d{1,2})\.(?=\w)", t)) and m[1] in like:
            tagger[j] = f"{m[1]}_{m[2]}.{t[m.end():]}"


def _romfoler(t: str, b: str) -> str:
    """370.002.RT601.223 with the text Rom 223: the room is the folder, the sensor is in it. r223, for a folder cannot begin with a digit."""
    m = re.fullmatch(r"((?:.*\.)?[1-9]\d{2}\.\d{2,3}\.)(R[TYHB]\d{3})[._](\d{3,4}[A-Za-z]?)((?:\.\w+)?)", t)
    if m and re.search(rf"\brom\s*{re.escape(m.group(3))}\b", b, re.I):
        return f"{m.group(1)}r{m.group(3)}.{m.group(2)}{m.group(4)}"
    return t


# SQ401-02.01 Aktuell maximum: a damper on a bus, where the tag only says which place it has there
_BUSS_ROM = re.compile(r"^(S[QK]\d{3})-(U\d|\d{2})\.(\d{2}[A-Z]?)(?![\d.])", re.I)


def romsystem(spec: dict) -> str:
    """563 or 564, what the rooms are under. The person first, then the tags of the plant. Where nobody has written it, the
    rooms have been put under 564 in every plant so far."""
    v = str((spec.get("valg") or {}).get("romsystem") or "")
    if v:
        return v
    har = Counter(m.group(1) for e in spec.get("enheter", []) for f in e.get("rader", []) if (m := re.search(r"(?:^|\.)(56[34])\.", _tag(f))))
    return har.most_common(1)[0][0] if har else "564"


def rom_i(t: str, b: str) -> tuple[str, str, str] | None:
    """(floor, room, the rest of the tag) for a signal of a room that is written by floor: 05.30.SQ401.SP with the text
    Rom 05-30. None when the tag has a system in it, or nothing that sits in a room."""
    if re.search(rf"(?:^|\.){SYS}(?:[._]|$)", t):
        return None
    if (m := _BUSS_ROM.match(b)) and (k := re.fullmatch(r"(?:\d+_)*([A-Za-z]\w*?)(?:_\d+)?", t.rsplit(".", 1)[-1])):
        plan, nr = m.group(2).upper(), m.group(3).upper()
        return plan, f"{plan}_{nr}", f"{m.group(1).upper()}.{k.group(1)}"
    k = re.search(rf"(?:^|\.)({_ROMDEL}\S*)$", t)
    if not k or "." not in k.group(1):
        return None
    m = _I_TEKST.search(b) or _I_TAGG.search(t[: k.start() + 1])
    if not m:
        return None
    plan, nr, mer = m.group(1).upper(), m.group(2).upper().replace(".", "_").replace("-", "_"), (m.group(3) or "").strip(" ._").lower()
    hale = re.sub(r"[\s._]+", "_", _SIDE.get(mer, mer)) or ("Grenspjeld" if re.search(r"\bgrenspjeld\b", b, re.I) else "")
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


_GREN = re.compile(r"(?:^|\.)gren(U\d|\d{2})_(\d{2})[._](S[QK]\d{1,3})[._](\w+)$", re.I)
_GREN2 = re.compile(r"(?:^|\.)(S[QK]\d{2}[\dX])\.(U\d|\d{2})_(\d{2})[._](?:PID[._])?(SP|SpjldPos|DemM3H|M3H|Pos)$", re.I)          # how the regulator is set stays with the program
_ETG = re.compile(r"(?:^|\.)Etg(U?\d{1,2})(Ma(?:ks|x)\w+)$", re.I)


def _grenspjeld(tagger: list[str], romsys: str) -> None:
    """The dampers of a branch serve a whole floor, so they stand together under it and not in a room: gren02_10.SQ401.SpjldPos
    and SQ401.02_10.PID.SP are the same damper. Where the floor has branches in several rooms, the room is in the name."""
    if sum(bool(_GREN.search(t) or _GREN2.search(t)) for t in tagger) < 4:
        return
    funn, steder = {}, {}
    for j, t in enumerate(tagger):
        if m := _GREN.search(t):
            funn[j] = (m[1].upper(), m[2], m[3].upper(), m[4])
        elif m := _GREN2.search(t):
            funn[j] = (m[2].upper(), m[3], m[1].upper(), m[4])
        elif m := _ETG.search(t):
            tagger[j] = f"{romsys}.{_plannavn(m[1].upper())}.Grenspjeld.Optimiser_aggregat.{m[2]}"
    for plan, rom, _, _ in funn.values():
        steder.setdefault(plan, set()).add(rom)
    for j, (plan, rom, sq, slot) in funn.items():
        tagger[j] = f"{romsys}.{_plannavn(plan)}.Grenspjeld.{sq if len(steder[plan]) == 1 else f'{plan}_{rom}_{sq}'}.{slot}"


def _nr_i_navn(navn: str, siffer: int = 3) -> tuple[str, str] | None:
    """The system a controller is named after: 360.002, 360002, and 36002 where the last two digits are the number."""
    m = re.search(r"(?<!\d)(3[1-7]\d)[._ -]?(\d{3})(?!\d)", navn) or re.search(r"(?<!\d)(3[1-7]\d)[._ -]?(\d{2})(?!\d)", navn)
    return (m.group(1), m.group(2).zfill(siffer)) if m else None


def _aggregater(spec: dict, enheter: list[dict]) -> tuple[list[dict], list[dict]]:
    """Units with their own controls (nabu_gold) get their points picked and put in place. The system number is the one the
    user gave, else the one in the name of the controller, else what the tags say, else the next free one, and then it is
    said to be a guess."""
    import nabu_gold
    import nabu_laert
    import nabu_maskin
    v = {k: x for k, x in ((spec.get("valg") or {}).get("aggregat") or {}).items() if isinstance(x, dict)}
    slag = [nabu_gold.kjenn(e.get("rader", [])) for e in enheter]
    laert = {i: q for i, e in enumerate(enheter) if not slag[i] and (q := nabu_laert.finn(e))}
    # a heat pump or a chiller goes where one was put before, when that was in a system. Else NABE knows it by the maker's names
    mask = {i: m for i, e in enumerate(enheter) if not slag[i] and (m := nabu_maskin.kjenn(e))}
    for i in list(laert):
        if (v.get(str(enheter[i].get("navn") or "")) or {}).get("laert") is not False and (i not in mask or nabu_laert.under_system(laert[i])):
            slag[i] = "laert"
    for i in mask:
        if not slag[i]:
            slag[i] = "maskin"
            laert.pop(i, None)
    enheter = [e if slag[i] or i in laert else nabu_laert.rett(e) for i, e in enumerate(enheter)]
    if not any(slag) and not laert:
        return enheter, []
    ut, info, tatt = list(enheter), [], set()
    nr: dict[int, tuple[str, str, bool]] = {}
    stedet = nabu_maskin.nummerer(enheter, mask, v)
    for i, e in enumerate(enheter):
        if not slag[i] or i in mask or i in laert and not nabu_laert.under_system(laert[i]):
            continue
        eget = v.get(str(e.get("navn") or "")) or {}
        m = re.fullmatch(r"\s*(3[1-7]\d)\D?(\d{2,3})\s*", str(eget.get("system") or ""))
        funnet = m.groups() if m else _nr_i_navn(str(e.get("navn") or ""))
        if not funnet and slag[i] != "raa":
            c = Counter(k.groups() for f in e.get("rader", []) if (k := re.match(r"(36\d)\.(\d{2,3})\.", _tag(f))))
            funnet = c.most_common(1)[0][0] if c and c.most_common(1)[0][0] not in tatt else None
        if funnet:
            tatt.add(funnet)
            nr[i] = (*funnet, False)
    n = 1
    for i in range(len(enheter)):
        if slag[i] and i not in nr and i not in mask and not (i in laert and not nabu_laert.under_system(laert[i])):
            while ("360", f"{n:03d}") in tatt:
                n += 1
            tatt.add(("360", f"{n:03d}"))
            nr[i] = ("360", f"{n:03d}", True)
    for i in (i for i in range(len(enheter)) if slag[i] or i in laert):
        sy, nummer, gjettet = nr.get(i, ("", "", False))
        e = enheter[i]
        if i in mask:
            sy, nummer, kode, gjettet = stedet[i]
            alle = (v.get(str(e.get("navn") or "")) or {}).get("alle") is True
            if i in laert:
                rader, uten = nabu_laert.plasser(e.get("rader", []), laert[i], sy, nummer, alle)
                for f in rader:
                    f.extend([""] * (39 - len(f)))
                    f[37] = kode
            else:
                rader, uten = nabu_maskin.plasser(e.get("rader", []), mask[i], sy, nummer, kode, alle)
            ut[i] = dict(e, rader=rader, maskin=mask[i])
            info.append({"navn": str(e.get("navn") or "Enhet"), "slag": f"{mask[i]['lev']} {nabu_maskin.navn(mask[i]).lower()}".strip(), "fra": laert[i]["bygg"].replace("_", " ") if i in laert else "", "system": f"{sy}.{nummer}.{kode}", "gjettet": gjettet,
                         "med": len(rader), "av": len(rader) + uten, "alle": alle, "raa": True, "maskin": True} | ({"laert": True} if i in laert else {}))
            continue
        if not slag[i]:                                    # the user wants this one the way its tags say
            info.append({"navn": str(e.get("navn") or "Enhet"), "slag": laert[i]["produkt"], "fra": laert[i]["bygg"].replace("_", " "), "system": "", "gjettet": False, "med": len(e.get("rader", [])), "av": len(e.get("rader", [])), "alle": True, "raa": False, "laert": False})
            continue
        alle = (v.get(str(e.get("navn") or "")) or {}).get("alle") is True
        rader, uten = nabu_laert.plasser(e.get("rader", []), laert[i], sy, nummer, alle) if i in laert else nabu_gold.plasser(e.get("rader", []), sy, nummer, alle)
        ut[i] = dict(e, rader=rader)
        info.append({"navn": str(e.get("navn") or "Enhet"), "slag": laert[i]["produkt"] if i in laert else "Swegon GOLD", "fra": laert[i]["bygg"].replace("_", " ") if i in laert else "", "system": f"{sy}.{nummer}" if sy else "", "gjettet": gjettet, "med": len(rader), "av": len(rader) + uten, "alle": alle, "raa": slag[i] == "raa" or i in laert and bool(uten or alle), **({"laert": True} if i in laert else {})})
    return ut, info


def les_om(spec: dict) -> tuple[dict, list[tuple[str, str, str, str]]]:
    """The spec with its tags read, and what was changed: (device, before, after, why)."""
    enheter = spec.get("enheter", [])
    v = spec.get("valg") or {}
    if v.get("lesOm") is False:
        return spec, []
    romsys = romsystem(spec)
    enheter, aggregat = _aggregater(spec, enheter)
    ren = [_sdkoder(e.get("rader", [])) for e in enheter]
    if aggregat or any(a is not b for a, b in zip(enheter, spec.get("enheter", []))) or any(r is not e.get("rader", []) and r != e.get("rader") for r, e in zip(ren, enheter)):
        enheter = [dict(e, rader=r) for r, e in zip(ren, enheter)]
        spec = dict(spec, enheter=enheter, **({"_aggregat": aggregat} if aggregat else {}))
    endret: list[tuple[str, str, str, str]] = []
    alle: list[list[str]] = []
    for e in enheter:
        rader = e.get("rader", [])
        tagger = [_dekod(_tag(f)) for f in rader]
        buss = {m.group(0).lower() for t in tagger if (m := _BUSS.match(t))}
        if len(buss) == 1:
            tagger = [_BUSS.sub("", t) for t in tagger]
        tagger = _femsifret([re.sub(r"^[a-z](?=3\d0\d{2}\.)", "", t) for t in tagger])
        # XQ112.EM24.Data.VoltL1.L2: the phase is a part of the name
        alle.append([_romfoler(re.sub(r"(?<=L[1-3])\.(L[1-3]N?|N)$|(?<=\.VA)\.(L[1-3])$|(?<=\.Var)\.(L[1-3])$", lambda m: "_" + next(g for g in m.groups() if g), _seksifret(t)), _beskr(f)) for t, f in zip(tagger, rader)])

    # the same system number on several controllers, each with a number of its own in its name: copies of the first one
    par = [Counter(m.groups() for t in l if (m := re.match(r"(?:[^\d.]+\.)?(3[1-7]\d)\.(\d{2,3})\.", t))) for l in alle]
    paa = Counter(k for c in par for k in c)
    for i, e in enumerate(enheter):
        eget = _nr_i_navn(str(e.get("navn") or ""))
        alle[i] = _bygg_mangler(_nr_mangler(alle[i], str(e.get("navn") or "")), str(e.get("navn") or ""))
        if eget and not par[i]:
            alle[i] = _under_systemet(alle[i], eget, str(e.get("navn") or ""))
            continue
        if not eget or not par[i]:
            continue
        kopi = {k for k in par[i] if k != eget and paa[k] >= 3}
        if not kopi and len(par[i]) == 1 and re.search(r"(?<!\d)3[1-7]\d[._ -]?\d{3}(?!\d)", str(e.get("navn") or "")):
            kopi = {k for k in par[i] if int(k[1]) != int(eget[1]) and sum(par[i].values()) >= 0.5 * len(alle[i])}        # one unit, called 360.002, with 360.003 in every tag
        if not kopi or sum(par[i][k] for k in kopi) < 0.8 * sum(par[i].values()) or (eget[0], ) not in {(k[0], ) for k in kopi}:
            continue
        for j, t in enumerate(alle[i]):
            m = re.match(r"((?:[^\d.]+\.)?)(3[1-7]\d)\.(\d{2,3})\.", t)
            if m and m.groups()[1:] in kopi:
                alle[i][j] = f"{m.group(1)}{eget[0]}.{eget[1]}.{t[m.end():]}"

    for i, e in enumerate(enheter):
        rader, tagger = e.get("rader", []), alle[i]
        for j, t in enumerate(tagger):                                       # Utekomp.DiffTrykkSP.X1 is the curve of one thing: a folder for it
            if m := re.fullmatch(r"(.*\b3[1-7]\d\.\d{2,3}\.Utekomp\.\w+)\.([XY]\d|r(?:Min|Max|Akt))", t, re.I):
                tagger[j] = f"{m.group(1)}.Utekomp_{m.group(2)}"
        # rooms by floor, when there are enough of them to be a habit and not a coincidence
        funnet = [rom_i(t, _beskr(f)) for t, f in zip(tagger, rader)]
        # Rom.02.11.SQ401 says the word itself, and then three signals are as good as twenty
        if sum(x is not None for x in funnet) >= 20 or sum(x is not None and bool(_SAGT_ROM.search(t)) for x, t in zip(funnet, tagger)) >= 3:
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
        _grenspjeld(tagger, romsys)
        _nummererte(tagger)
        _i_egen_mappe(tagger, sum(bool(re.match(r"[a-z][1-9]\d{5}\.", _tag(f))) for f in rader) >= 5)
        _rom_i_system(tagger)
        _rom_i_tekst(rader, tagger)
        _navnloese(rader, tagger)
        _dobbel(rader, tagger)

    for e, l in zip(enheter, alle):
        _delte_vifter(e.get("rader", []), l)
    for l in alle:                                                          # 360.010.Avtrekk.JV501.Start: the fan says itself which side it is on
        har = set(l)
        for j, t in enumerate(l):
            if (m := re.match(r"((?:.*\.)?36\d\.\d{2,3})\.(?:Avtrekk|Tilluft)\.(?=(J[VP]\d{2,3})[._]\w)", t)) and (ny := f"{m[1]}.{t[m.end():].replace(m[2] + '_', m[2] + '.', 1)}") not in har:
                l[j] = ny
    ut = []
    for e, l in zip(enheter, alle):
        navn = str(e.get("navn") or "Enhet")
        rader = []
        for f, t in zip(e.get("rader", []), l):
            if t != _tag(f) and t and not (len(f) > 35 and f[35] == "sti"):
                endret.append((navn, _tag(f), t, ""))
                f = list(f)
                f[3] = t
            rader.append(f)
        ut.append(dict(e, rader=rader))
    return (dict(spec, enheter=ut), endret) if endret else (spec, [])


_TIL = re.compile(r"(?:^|[._])(?:TV|Tv|TILL?|Till?|Tilluft|SF|SA|Supply)(?=[A-ZÆØÅ._]|$)[._]?")
_FRA = re.compile(r"(?:^|[._])(?:AV|Av|AVTR?|Avtr?|Avtrekk|EF|EA|Extract|Exhaust)(?=[A-ZÆØÅ._]|$)[._]?")


def _delte_vifter(rader: list, tagger: list[str]) -> None:
    """360.041.JV400_500.JV_TvStart and .JV_AvStart: one folder for the two fans of a unit. Each gets a folder of its own, the
    way every other plant has it, and so its own place in the picture. What belongs to neither, the CO2 in the extract air and
    its setpoint, is put beside them."""
    mapper: dict[str, list[tuple[int, str, str, str]]] = {}
    for j, t in enumerate(tagger):
        if m := re.match(r"((?:.*\.)?36\d\.\d{2,3})\.(JV|JW|LF)(4\d{0,2})[._/-](?:JV|JW|LF)?(5\d{0,2})[._](?=\D)(.+)", t):
            if m[3][1:] == m[4][1:]:
                mapper.setdefault(f"{m[1]}.{m[2]}{m[3]}|{m[1]}.{m[2]}{m[4]}", []).append((j, m[5], m[1], m[2]))
    har = set(tagger)
    for navn, l in mapper.items():
        sider = {}
        for j, hale, hode, pre in l:
            ord_ = _beskr(rader[j])
            til, fra = _TIL.search(hale), _FRA.search(hale)
            if not til and not fra:
                til, fra = re.search(r"tilluft|supply", ord_, re.I), re.search(r"avtrekk|fraluft|extract|exhaust", ord_, re.I)
                vifte = re.search(r"vifte|\bfan\b", ord_, re.I)
                sider[j] = (0 if til and not fra else 1 if fra and not til else None, None if vifte else "-", hale)
            else:
                m = til or fra
                rest = re.sub(rf"^{pre}[._]?|[._]$", "", (hale[:m.start()] + "." + hale[m.end():]).strip("._")).strip("._")
                sider[j] = (0 if til else 1, None, rest or hale)
        if {s for s, felles, _ in sider.values() if not felles} != {0, 1}:           # it takes one of each to say that they are two
            continue
        for j, hale, hode, pre in l:
            side, felles, rest = sider[j]
            if side is not None and not felles:
                ny = f"{navn.split('|')[side]}.{rest}"
            elif g := re.fullmatch(r"(?:(SP|Sp)[._])?(CO2|Co2|co2)(?:[._](SP|Sp))?", hale):
                ny = f"{hode}.CO2" + ("_SP" if g[1] or g[3] else "")
            else:
                continue
            if ny not in har:
                har.add(ny)
                tagger[j] = ny


_SDKODE = re.compile(r"^SD(\d)([0T])\s+(?=\S)")


def _sdkoder(rader: list) -> list:
    """SD2T Turtemperatur: the program's own word for how the station shall treat the point. The digit is the priority of its
    alarm, none for 0, and T says it is logged. The code is put to use and taken out of the text."""
    if sum(bool(_SDKODE.match(_beskr(f))) for f in rader) < 3:
        return rader
    ut = []
    for f in rader:
        if m := _SDKODE.match(_beskr(f)):
            f = list(f) + [""] * (34 - len(f))
            f[10] = f[10][m.end():]
            if m.group(1) != "0" and not str(f[12]).strip():
                f[12], f[13] = m.group(1), f[13] or f[10]
            if m.group(2) == "T" and not str(f[11]).strip():
                f[11] = "Interval|00:05:00"
        ut.append(f)
    return ut


def _under_systemet(tagger: list[str], eget: tuple[str, str], navn: str) -> list[str]:
    """A controller that is one unit and says so in its name, X_360_009: its tags start with the component. I.RT401 is an
    input and O.KA401 an output, which nobody needs to see. A controller named after one valve is not a unit."""
    if re.search(r"\b(?:SB|SA|JP|OE)\d{2,3}\b", navn) or not tagger:
        return tagger
    komp = sum(bool(re.match(r"(?:[IO]\.)?[A-ZÆØÅ]{2}\d{2,3}\b", t)) for t in tagger)
    if komp < 0.3 * len(tagger) or any(re.match(r"[^.]*\b[1-9]\d{2}\.", t) for t in tagger):
        return tagger
    har, ut = set(tagger), []
    for t in tagger:
        kort = re.sub(r"^[IO]\.(?=[A-ZÆØÅ]{2}\d)", "", t)
        ut.append(".".join([*eget, kort if kort == t or kort not in har else t]))
    return ut


def _nr_mangler(tagger: list[str], navn: str) -> list[str]:
    """bK10.361.RT401 has a system and no number. One such system on a controller that ends in 006 is number 006."""
    uten = [re.match(r"((?:[^\d.][^.]*\.)?3[1-7]\d)\.(?=[A-ZÆØÅ][\w ]*(?:\.|$))", t) for t in tagger]
    n, m = Counter(x.group(1) for x in uten if x), re.search(r"(?<!\d)43[2-6]0(\d{2})$|(?<!\d)43[2-6]\.(\d{3})$", navn)
    if not m or len(n) != 1 or sum(n.values()) < max(6, 0.5 * len(tagger)):
        return tagger
    nr = m.group(2) or "0" + m.group(1)
    return [f"{x.group(1)}.{nr}.{t[x.end():]}" if x else t for x, t in zip(uten, tagger)]


def _bygg_mangler(tagger: list[str], navn: str) -> list[str]:
    """X_B210_434001 has B210.312.202 on some of its tags and 360.005 on the others. The controller is named after the
    building part, so all of it is in there."""
    foran = Counter(m.group(1) for t in tagger if (m := re.match(r"([A-Z]{1,2}\d{2,3}[A-Z]?)\.[1-9]\d{2}\.\d", t)))
    for p, n in foran.items():
        if n >= 3 and p in re.split(r"[^A-Za-z0-9]+", navn):
            return [f"{p}.{t}" if re.match(r"[1-9]\d{2}\.\d{2,3}\.", t) else t for t in tagger]
    return tagger


def _rom_i_tekst(rader: list, tagger: list[str]) -> None:
    """563.201.RB601 Bevegelsesensor Rom A201, where 563.201.A201 is a room with signals already: it belongs in there."""
    rom = {m.group(1) for t in tagger if (m := re.match(r"((?:.*\.)?56[34]\.\w+\.[A-ZÆØÅ]?\d{2,4}[A-Z]?)\.", t))}
    if not rom:
        return
    har = set(tagger)
    for j, t in enumerate(tagger):
        m = re.fullmatch(r"((?:.*\.)?56[34]\.\w+)\.([A-ZÆØÅ]{2}\d{3})", t)
        g = re.search(r"\brom\s+([A-ZÆØÅ]?\d{2,4}[A-Z]?)\b", _beskr(rader[j]), re.I)
        if m and g and f"{m[1]}.{g[1]}" in rom and (ny := f"{m[1]}.{g[1]}.{m[2]}_{'D' if m[2][:2] in ('RB', 'XS') else 'PV'}") not in har:
            tagger[j] = ny


def _i_egen_mappe(tagger: list[str], understrek: bool = True) -> None:
    """310.001.RF401_Alarm beside 310.001.RF401.Volum: the meter has a folder, and this is one of its signals. So is
    RF401Forbruk.Uke. Without a folder of its own only the alarm of a switch gets one, RD401L_AL."""
    mapper = {m.group(1) for t in tagger if (m := re.match(r"((?:.*\.)?[1-9]\d{2}\.\d{2,3}\.[A-ZÆØÅ]{2}\d{3})\.\w", t))}
    har = set(tagger)
    for j, t in enumerate(tagger):
        m = re.fullmatch(r"((?:.*\.)?[1-9]\d{2}\.\d{2,3}\.[A-ZÆØÅ]{2}\d{3}[HL]?)(?:_(\w+)|([A-Z][a-zæøå]\w*)\.([\w.]+))", t)
        if not m or m.group(1) not in mapper and m.group(2) != "AL" or m.group(2) and not understrek:
            continue
        if m.group(3) and not re.search(r"\.(?:RF|OE|OF|QM|EM)\d+$", m.group(1)):       # RF401Forbruk belongs to the meter, JP401Utehyst is a thing of its own
            continue
        ny = f"{m.group(1)}.{m.group(2) or m.group(3) + '_' + m.group(4).replace('.', '_')}"
        if ny not in har and not re.fullmatch(r"\d+\w?", m.group(2) or ""):          # JP401_402 is a pair, not a signal
            har.add(ny)
            tagger[j] = ny


def _rom_i_system(tagger: list[str]) -> None:
    """320.003.R116.SB.AU is room 116: r116, the way rooms are written when they stand in a system. And the floor heating of
    three rooms, GULV.R116.117.118, is one thing."""
    per: dict[str, set] = {}
    for t in tagger:
        if m := re.match(r"((?:.*\.)?3[1-7]\d\.\d{2,3}\.)R(\d{3}[A-Z]?(?:_\d)?)\.(\w+)", t):
            per.setdefault(m.group(1) + "R" + m.group(2), set()).add(m.group(3))
    rom = {k for k, v in per.items() if v & {"RT", "RT601", "SP", "MODUS"}}
    for j, t in enumerate(tagger):
        if (m := re.match(r"((?:.*\.)?3[1-7]\d\.\d{2,3}\.)R(\d{3}[A-Z]?(?:_\d)?)\.", t)) and m.group(1) + "R" + m.group(2) in rom:
            tagger[j] = f"{m.group(1)}r{m.group(2)}.{t[m.end():]}"
        elif m := re.match(r"((?:.*\.)?3[1-7]\d\.\d{2,3}\.)([A-ZÆØÅ]{3,})\.(R\d{3}(?:\.\d{3})*)\.(?=\w)", t):
            tagger[j] = f"{m.group(1)}{m.group(2)}_{m.group(3).replace('.', '_')}.{t[m.end():]}"


def _navnloese(rader: list, tagger: list[str]) -> None:
    """m132_1 and AI_07 are the numbers a program gave its blocks. When the text begins with a component, that is the name.
    In the folder of a component it is the rest of the text: JP401.BI_10170 with JP401 Auto T is JP401/Auto T."""
    kand: dict[str, list[tuple[int, str]]] = {}
    systemer = {(m.group(2), int(m.group(3))): m.group(1) for t in tagger if (m := re.match(r"((?:[^\d.][^.]*\.)?([1-9]\d{2})\.(\d{2,3}))\.", t))}
    for j, t in enumerate(tagger):
        if re.fullmatch(r"\w+\.(?:AI|AO|AV|BI|BO|BV|MSV|MV|NV)[_ -]?\d{2,}", t) and (g := re.match(r"([1-9]\d{2})[. _](\d{2,3})[ .-]+([A-ZÆØÅ]{2}\d{3})\s+([\wÆØÅæøå][\wÆØÅæøå ]{0,24})$", _beskr(rader[j]))) \
                and (hode := systemer.get((g.group(1), int(g.group(2))))):
            kand.setdefault(f"{hode}.Diverse.{g.group(3)} {g.group(4).strip()}", []).append((j, t))       # 320.001 RT901 Følerfeil
            continue
        m = re.fullmatch(r"(.*\b[1-9]\d{2}\..+?)\.(?:m\d{2,3}[._]\d+|(?:AI|AO|AV|BI|BO|BV|MSV|MV|NV)[_ -]?\d{2,})", t)
        if m and (k := m.group(1).rsplit(".", 1)[-1]):
            b = _beskr(rader[j])
            if k == "SYSTEM" and re.fullmatch(r"[XY]\d", b):
                kand.setdefault(f"{m.group(1)}.Utekomp_{b}", []).append((j, t))
                continue
            if re.fullmatch(r"[A-ZÆØÅ]{2,3}\d{2,4}", k) and (g := re.fullmatch(re.escape(k) + r"\s+([\wÆØÅæøå][\wÆØÅæøå ]{0,24})", b)):
                kand.setdefault(f"{m.group(1)}.{g.group(1).strip()}", []).append((j, t))
                continue
        g = re.match(r"([A-ZÆØÅ]{2}\d{2,3}[a-z]?)(?=\s+[A-ZÆØÅa-zæøå]|\s*$)", _beskr(rader[j]))
        if m and g and not re.fullmatch(r"[A-ZÆØÅ]{2,3}\d{2,4}\w*|Rom", m.group(1).rsplit(".", 1)[-1]):          # MV1 under a component is one of its measurements
            kand.setdefault(f"{m.group(1)}.Diverse.{g.group(1)}", []).append((j, t))
    har = set(tagger)
    for ny, l in kand.items():
        if len(l) == 1 and ny not in har:
            tagger[l[0][0]] = ny


def _dobbel(rader: list, tagger: list[str]) -> None:
    """Two objects with one name. The description often tells them apart: another component, another room. When a whole room
    stands there two or three times, each gets a folder of its own."""
    # two intake dampers on one unit: the second output is the one on the exhaust, copied without its name and text being changed
    ka: dict[str, list[int]] = {}
    for j, t in enumerate(tagger):
        if t.endswith(".KaInntak") and str(rader[j][4]) == "4":
            ka.setdefault(t, []).append(j)
    for t, l in ka.items():
        if len(l) == 2 and (ny := t[:-6] + "Avtrekk") not in tagger and _inst(rader[l[0]]) != _inst(rader[l[1]]):
            tagger[max(l, key=lambda j: _inst(rader[j]))] = ny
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
