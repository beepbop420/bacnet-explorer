"""What has been done before, done again: products that come with their own controls.

A room controller, a compact air handling unit, a chiller or a valve with BACnet answers with the same object numbers
wherever it stands. When one of them has been put in place in a station, with folders, names and texts, the next one can be
put in place the same way by itself. NABU reads that out of a station export and keeps it on this PC: product, object
number, and where it went. Controllers that are programmed per plant are left out, for there a number means nothing.

Nothing here talks to a plant, and what is learned never leaves the folder NABE keeps its data in."""
from __future__ import annotations

import functools
import io
import json
import re
import threading
import zipfile
from collections import Counter
from pathlib import Path
from xml.parsers import expat

import nabu_fasit as nf

FIL = "nabu_laert.json"
STORST = 260_000_000                                       # a whole network of a hundred and thirty devices is half of this
# made for one plant at a time: the same model answers with other points in the next one
_PROGRAMMERT = re.compile(r"beckhoff|tridium|\bwebs?\b|niagara|distech|eclypse|\bMS-(?:FAC|FEC|FEV|NCE|NAE|VMA)|automated logic|ME-LGR|saia|loytec|sauter|EY-|trend control|desigo|PXC|crestron", re.I)
_laas = threading.Lock()
_TYPE = {v: k for k, v in nf._TYPER.items()}


def _sti() -> Path:
    import nabu_kilder
    return nabu_kilder.data_dir() / FIL


@functools.lru_cache(maxsize=2)
def _last(sti: str, tid: float) -> dict:
    from nabe_modbus import les_hel
    d = les_hel(Path(sti), {})                          # busy is an error and is not kept: the next one to be learned would have been the only one
    return d if isinstance(d.get("produkter"), list) else {"produkter": [], "kilder": []}


def alt() -> dict:
    p = _sti()
    try:
        return _last(str(p), p.stat().st_mtime)
    except FileNotFoundError:
        return {"produkter": [], "kilder": []}


def _skriv(d: dict) -> None:
    p = _sti()
    p.parent.mkdir(parents=True, exist_ok=True)
    ny = p.with_suffix(".ny")
    ny.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    ny.replace(p)


# --------------------------------------------------------------------------- reading a station
def _enheter(data: bytes) -> list[dict]:
    """[{navn, bygg, lev, modell, punkter: {object: {sti, tag, b, f, al, logg}}}], read as it streams by: a whole network is a
    hundred megabytes of XML and more."""
    if data[:2] == b"PK":
        if not zipfile.is_zipfile(io.BytesIO(data)):
            raise ValueError("Zip-fila er ødelagt.")
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            fil = next((n for n in z.namelist() if n == "file.xml"), None) or next((n for n in z.namelist() if n.lower().endswith((".xml", ".bog"))), None)
            if not fil:
                raise ValueError("det ligger ingen file.xml i den")
            data = z.read(fil)
        if data[:2] == b"PK":
            return _enheter(data)
    ut: list[dict] = []
    stabel: list[str] = []
    dev: list = [None, 0]                                    # the device being read, and how deep in the file it began

    def start(_, a):
        n, t, v = a.get("n") or "", a.get("t") or "", a.get("v")
        stabel.append(n)
        if t.endswith("BacnetDevice") and dev[0] is None:
            dev[0], dev[1] = {"navn": nf._dek(n), "bygg": nf._dek(next((s for s in reversed(stabel[:-1]) if s), "")), "lev": "", "modell": "", "p": {}}, len(stabel)
            return
        d = dev[0]
        if d is None:
            return
        her = stabel[dev[1]:]
        if n in ("vendorName", "modelName") and v and len(her) <= 3 and "points" not in her:
            d["lev" if n == "vendorName" else "modell"] = v
        if her[:1] != ["points"]:
            return
        p = tuple(her[1:])
        if n == "proxyExt":
            d["p"].setdefault(p[:-1], {})["er"] = True
        elif n == "objectId" and p[-2:-1] == ("proxyExt",) and v:
            d["p"].setdefault(p[:-2], {})["o"] = v
        elif n in ("btgPath", "description", "facets") and v:
            d["p"].setdefault(p[:-1], {})[n] = v
        elif n == "alarmClass" and v:
            d["p"].setdefault(p[:-2], {})["al"] = v
        elif t.endswith("HistoryExt"):
            d["p"].setdefault(p[:-1], {})["logg"] = True

    def slutt(_):
        if dev[0] is not None and len(stabel) == dev[1]:
            d = dev[0]
            pkt = {}
            for sti, x in d.pop("p").items():
                if x.get("er") and x.get("o") and x["o"] not in pkt and len(sti):
                    pkt[x["o"]] = {"sti": [nf._dek(s) for s in sti], "tag": (x.get("btgPath") or "").strip(), "b": (x.get("description") or "").strip(), "f": x.get("facets") or "", "al": x.get("al") or "", "logg": bool(x.get("logg"))}
            if pkt:
                ut.append(dict(d, punkter=pkt))
            dev[0] = None
        stabel.pop()
    leser = expat.ParserCreate()
    leser.buffer_text = True
    leser.StartElementHandler, leser.EndElementHandler = start, slutt
    try:
        leser.Parse(nf._xml_som_er_lov(data), True)
    except expat.ExpatError as e:
        raise ValueError(f"Dette er ikke en eksport fra Niagara, eller så er den ikke hel ({e}).")
    return ut


def _tilstander(f: str) -> str:
    """0=Av|1=På of trueText and falseText, 1=Auto|2=Stopp of a range."""
    if m := re.search(r"range=E:\{([^}]*)\}", f):
        par = [q.rpartition("=") for q in m.group(1).split(",")]
        return "|".join(f"{n.strip()}={nf._dek(t.strip())}" for t, _, n in par if n.strip().isdigit())
    ja, nei = re.search(r"trueText=s:([^|]*)", f), re.search(r"falseText=s:([^|]*)", f)
    return f"0={nf._dek(nei.group(1))}|1={nf._dek(ja.group(1))}" if ja and nei else ""


def produktnavn(lev: str, modell: str) -> str:
    """Regin ZU-C003, Swegon GOLD: the maker by its first word and the model without its version."""
    l = re.sub(r"\b(AB|A/?S|AG|Inc|GmbH|Ltd|Corporation|Automation|Electronics|Technologies|Building)\b\.?|&.*$", "", str(lev or "")).split()
    m = re.sub(r"\s*\bver\b.*$|[-_ ]?v?\d+(?:[-._]\d+){2,}.*$", "", str(modell or "").strip()).strip()
    return re.sub(r"\s+", " ", f"{l[0].capitalize() if l and l[0].isupper() and len(l[0]) > 3 else l[0] if l else ''} {m}").strip()


def _hode(sti: list[str]) -> int:
    return 2 if len(sti) > 2 and re.fullmatch(r"\d{3}", sti[0]) and re.fullmatch(r"\d{2,4}(\.\d+)?", sti[1]) else 0


def _merket(tagger: list[str]) -> bool:
    return sum(bool(re.search(r"(?:^|\.)[a-z]?3[1-7]\d\.?\d{2,3}\.", str(t))) for t in tagger) > 0.4 * max(1, sum(bool(t) for t in tagger))


def _samme(pl: list[dict]) -> bool:
    """Whether these points are one and the same: by text, or by a name where the text was translated on one of them."""
    ord_ = [{_nok(p["b"]), _nok(p["tag"].rsplit(".", 1)[-1]), _nok(p["sti"][-1])} - {""} for p in pl]
    return all(o & ord_[0] for o in ord_[1:])


def produkter(enheter: list[dict], navn: str) -> list[dict]:
    """The products among these devices, one for each building they stand in, placed the way most of them are."""
    enh = [e for e in enheter if not _PROGRAMMERT.search(e["lev"] + " " + e["modell"]) and (e["lev"] or e["modell"]) and len(e["punkter"]) >= 6]
    grupper: dict[tuple[str, str, bool], list[dict]] = {}
    for e in enh:                                           # a unit that was given tags of its own, and one that kept the names it was made with, are two ways of doing it
        grupper.setdefault((produktnavn(e["lev"], e["modell"]), e["bygg"], _merket([p["tag"] for p in e["punkter"].values()])), []).append(e)
    nye = []
    for (prod, bygg, merket), l in grupper.items():
        per: dict[str, list[dict]] = {}
        for e in l:
            for o, p in e["punkter"].items():
                per.setdefault(o, []).append(p)
        flere = [pl for pl in per.values() if len(pl) > 1]
        if flere and sum(_samme(pl) for pl in flere) < 0.7 * len(flere):
            continue                                        # the same numbers mean different things: these are programmed too
        punkter, tatt = {}, set()
        stier = {o: Counter((bool(_hode(p["sti"])), *p["sti"][_hode(p["sti"]):]) for p in pl).most_common() for o, pl in per.items()}
        for o, pl in sorted(per.items(), key=lambda x: -stier[x[0]][0][1]):          # the ones most of them agree on choose first
            sti = next((q for q, _ in stier[o] if q not in tatt), stier[o][0][0])
            tatt.add(sti)
            p = next(q for q in pl if (bool(_hode(q["sti"])), *q["sti"][_hode(q["sti"]):]) == sti)
            kl = re.search(r"(\d)\D*$", p["al"])
            punkter[o] = [int(sti[0]), list(sti[1:]), p["tag"], p["b"], _tilstander(p["f"]), kl.group(1) if kl else "2" if p["al"] else "", int(p["logg"])]
        nye.append({"produkt": prod, "bygg": bygg, "kilde": navn, "enheter": [e["navn"] for e in l], "merket": merket, "punkter": punkter})
    return nye


def laer(data: bytes, navn: str) -> dict:
    """Takes up the products of a station. The same station again replaces what it said last time."""
    nye = produkter(_enheter(data), navn)
    with _laas:
        d = alt()
        bort = {(q["produkt"], q["bygg"]) for q in nye}
        d = {"produkter": [q for q in d["produkter"] if (q["produkt"], q["bygg"]) not in bort] + nye, "kilder": sorted({*d.get("kilder", []), navn})}
        _skriv(d)
    return status() | {"nye": len(nye)}


def filer() -> list[Path]:
    """The station exports in the folders NABU takes templates from, each once."""
    import nabu_kilder
    ut: dict[tuple[str, int], Path] = {}
    for m in nabu_kilder.bibliotek():
        for f in m.rglob("*.bog"):
            try:
                n = f.stat().st_size
            except OSError:
                continue
            if 2000 < n < STORST:
                ut.setdefault((f.name.lower(), n), f)
    return sorted(ut.values(), key=lambda f: f.stat().st_mtime)          # the newest last: it has the last word


def laer_mappene() -> dict:
    """All of the station exports in the user's own folders. A file that cannot be read is passed over, and counted."""
    n = feil = 0
    for f in filer():
        try:
            laer(f.read_bytes(), f.stem)
            n += 1
        except (OSError, ValueError, zipfile.BadZipFile):
            feil += 1
    return status() | {"lest": n, "feil": feil}


_FORRIGE: dict = {}                                                      # as it was before the last thing was forgotten


def glem(produkt: str = "") -> dict:
    """Forgets one product, or all of them. The last time can be taken back."""
    with _laas:
        d = alt()
        _FORRIGE.clear()
        _FORRIGE.update(d)
        l = [q for q in d["produkter"] if produkt and q["produkt"] != produkt]
        _skriv({"produkter": l, "kilder": d.get("kilder", []) if l else []})
    return status()


def angre() -> dict:
    with _laas:
        if _FORRIGE:
            _skriv(dict(_FORRIGE))
            _FORRIGE.clear()
    return status()


def status() -> dict:
    d, per = alt(), {}
    for q in d["produkter"]:
        x = per.setdefault(q["produkt"], {"navn": q["produkt"], "enheter": 0, "fra": []})
        x["enheter"] += len(q["enheter"])
        if (b := q["bygg"].replace("_", " ")) not in x["fra"]:
            x["fra"].append(b)
    return {"produkter": sorted(per.values(), key=lambda x: x["navn"].lower()), "kilder": d.get("kilder", [])}


# --------------------------------------------------------------------------- using it
_nok = lambda t: re.sub(r"[\W_]+", "", str(t or "")).lower()


def _oid(f: list) -> str:
    return nf._oid(f)


def finn(e: dict, merket: bool = False) -> dict | None:
    """The product a device is, or None. The object numbers have to fit, and besides them the names or the model: a number
    alone says little."""
    rader = e.get("rader", [])
    if len(rader) < 6 or _PROGRAMMERT.search(str(e.get("modell") or "")):
        return None
    if _merket([f[3] for f in rader]) != merket:
        return None                                         # the tags say where the points belong
    har = {_oid(f): f for f in rader}
    modell = str(e.get("modell") or "")
    best, best_p = None, 0.0
    for q in alt()["produkter"]:
        felles = [o for o in q["punkter"] if o in har]
        if len(felles) < 6 or len(felles) < 0.5 * min(len(q["punkter"]), len(har)):
            continue
        ja = nei = 0
        for o in felles:
            f, p = har[o], q["punkter"][o]
            mine, dens = {_nok(f[i]) for i in (3, 10, 30) if len(f) > i} - {""}, {_nok(p[2]), _nok(p[3]), _nok(p[1][-1])} - {""}
            if mine and dens:
                ja, nei = ja + bool(mine & dens), nei + (not mine & dens)
        samme = bool(modell) and _nok(modell).endswith(_nok(q["produkt"].split(" ", 1)[-1])) or bool(modell) and _nok(q["produkt"]) in _nok(modell)
        if not samme and (ja < 6 or ja < 2 * nei):
            continue
        poeng = len(felles) / max(1, len(har)) + 0.5 * ja / max(1, ja + nei) + 0.01 * len(q["enheter"])
        poeng += 0.4 * (bool(q.get("merket")) == merket)
        if poeng > best_p:
            best, best_p = q, poeng
    return best


_LOST = ("Diverse", "Others", "Other", "SYSTEM")


def rett(e: dict) -> dict:
    """365.001.Curve1.X1 on a unit known from before: the system is right, and the component is the one it had then. What went
    among the loose signals then is left as it is."""
    rader = e.get("rader", [])
    q = finn(e, merket=True)
    if not q or not q.get("merket") and len(q["enheter"]) < 2:         # one unit done another way is no habit
        return e
    ut, har = [], {str(f[3]) for f in rader}
    for f in rader:
        p = q["punkter"].get(_oid(f))
        m = re.fullmatch(r"((?:[^.]+\.)?3[1-7]\d\.\d{2,3})\.(?![A-ZÆØÅ]{2,3}\d|SYSTEM\b)([\w ]+(?:\.[XY]\d)?)", str(f[3]))
        if p and m and p[0] and re.fullmatch(r"[A-ZÆØÅ]{2,3}\d{2,4}\w*|SYSTEM", p[1][0]) and (ny := ".".join([m.group(1), *(s.replace(".", "_") for s in p[1])])) not in har:
            f = list(f) + [""] * (36 - len(f))
            har.add(ny)
            f[3], f[35] = ny, "sti"
        ut.append(f)
    return dict(e, rader=ut)


def plasser(rader: list, q: dict, system: str, nr: str, alle: bool = False) -> tuple[list, int]:
    """The rows where the product had them last time, and how many were left out: what was not taken into the station then."""
    ut, utelatt = [], 0
    hele = under_system(q)
    # where the loose signals of this product went: Diverse, Others or SYSTEM
    rest = Counter(p[1][0] for p in q["punkter"].values() if len(p[1]) == 2 and p[1][0] in _LOST).most_common(1)
    rest = rest[0][0] if rest else "Diverse"
    kjent = sum(_oid(f) in q["punkter"] for f in rader)
    for f in rader:
        f = list(f) + [""] * (36 - len(f))
        p = q["punkter"].get(_oid(f))
        if p is None:
            if kjent < 0.6 * len(rader) and not alle:
                utelatt += 1
                continue
            navn = re.sub(r"\s*[./]\s*", "_", str(f[3]))
            if system:
                f[3] = f"{system}.{nr}.{rest}.{navn}"
            elif not hele and rest != "Diverse":
                f[3], f[35] = f"{rest}.{navn}", "sti"
            ut.append(f)
            continue
        under, sti, tag, tekst, tilst, al, logg = p
        f[3] = ".".join(([system, nr] if under and system else []) + [str(s).replace(".", "_") for s in sti])
        f[35] = "sti"                                      # exactly here: nothing after this moves it
        if tekst and (len(f) > 36 and f[36] or not str(f[10]).strip() or _nok(f[10]) == _nok(tag) or re.fullmatch(r"[A-Z][A-Za-z0-9]*(_[A-Za-z0-9]+)+", str(f[10]).strip())):
            f[10] = tekst
        if tilst and not str(f[9]).strip():
            f[9] = tilst
        if al and not str(f[12]).strip():
            f[12], f[13] = al, f[13] or f[10]
        if logg and not str(f[11]).strip():
            f[11] = "Interval|00:05:00"
        ut.append(f)
    return ut, utelatt


def under_system(q: dict) -> bool:
    return sum(p[0] for p in q["punkter"].values()) > 0.03 * len(q["punkter"])
