"""NABU: a station export as the answer sheet.

A .bog exported from Niagara says where every BACnet point of a plant really sits (folders and slot name) and which
object it reads. Handed to NABU, the points it reads from the plant are placed exactly there, so the bog and every
picture bind to paths that exist. Points the export does not know keep the tag NABO gave them, and are reported.
Nothing here talks to a plant."""
from __future__ import annotations

import io
import re
import zlib
import xml.etree.ElementTree as ET
import zipfile

FASIT: dict = {"navn": "", "enheter": [], "punkter": 0}


def _dek(n: str) -> str:
    """Niagara escapes in slot names: $20 is a space, $33 a digit that would otherwise start the name."""
    return re.sub(r"\$([0-9a-fA-F]{2})", lambda m: chr(int(m.group(1), 16)), n or "")


def _xml_som_er_lov(x: bytes) -> bytes:
    """Niagara writes the control characters that got into a text as &#x1; and reads them back. XML does not allow them,
    so no reader but its own opens the file."""
    def lov(m: re.Match) -> bytes:
        n = int(m.group(1), 16) if m.group(1) else int(m.group(2))
        return m.group(0) if n in (9, 10, 13) or 32 <= n <= 0xD7FF or 0xE000 <= n <= 0xFFFD or 0x10000 <= n <= 0x10FFFF else b""
    x = re.sub(rb"&#(?:[xX]([0-9a-fA-F]+)|(\d+));", lov, x)
    return x.lstrip(b"\xef\xbb\xbf\x00 \r\n\t")


STEDSORD = ("Betjener", "Plassering", "Tavle", "Kapasitet")


def les(data: bytes, navn: str = "") -> dict:
    """Devices and points of an exported station: {enheter: [{navn, punkter: [{oid, sti, btg}]}]}."""
    try:
        if data[:2] == b"PK":
            z = zipfile.ZipFile(io.BytesIO(data))
            inni = z.namelist()
            fil = "file.xml" if "file.xml" in inni else next((n for n in inni if n.lower().endswith((".xml", ".bog"))), "")
            if not fil:
                raise ValueError("det ligger ingen file.xml i den")
            data = z.read(fil)
            if data[:2] == b"PK":                          # a zip with a bog in it, the way a mail program sends it
                return les(data, navn)
        rot = ET.fromstring(_xml_som_er_lov(data))
    except (zipfile.BadZipFile, zlib.error, RuntimeError, EOFError, OSError):
        raise ValueError("Fila er ikke hel. Eksporter den på nytt.")
    except ET.ParseError as e:
        raise ValueError(f"Dette er ikke en eksport fra Niagara, eller så er den ikke hel ({e}).")
    except UnicodeError:
        raise ValueError("Fila er ikke hel. Eksporter den på nytt.")
    except ValueError as e:
        raise ValueError(f"Ikke en gyldig bog-fil: {e}")
    enheter: list[dict] = []

    def gaa(e, sti, dev):
        for c in e:
            n = c.get("n")
            p = sti + [_dek(n)] if n else sti
            d = dev
            if (c.get("t") or "").endswith("BacnetDevice"):
                d = {"navn": _dek(n), "punkter": [], "tekster": {}}
                enheter.append(d)
                p = []
            if d is not None and n in STEDSORD and (c.get("v") or "").strip():         # what somebody has written on a folder: Klasserom on a room, Hovedkurs on a system
                sted = tuple(sti[1:]) if sti[:1] == ["points"] else ()
                d["tekster"].setdefault(sted, {})[n] = c.get("v").strip()[:120]
            if d is not None and n == "proxyExt" and "points" in p:
                oid = next((q.get("v") for q in c if q.get("n") == "objectId"), None)
                if oid:
                    i = p.index("points")
                    btg = ""
                    # the point carries the tag it was made from: btgPath is a sibling of proxyExt
                    d["punkter"].append({"oid": oid, "sti": p[i + 1:-1], "btg": btg, "_node": None})
            if d is not None and n == "btgPath" and d["punkter"] and "points" in p:
                d["punkter"][-1]["btg"] = c.get("v") or ""
            gaa(c, p, d)

    gaa(rot, [], None)
    for d in enheter:
        for p in d["punkter"]:
            p.pop("_node", None)
    return {"navn": navn, "enheter": [e for e in enheter if e["punkter"]]}


def sett(data: bytes, navn: str) -> dict:
    f = les(data, navn)
    if not f["enheter"]:
        raise ValueError("Fant ingen BACnet-enheter med punkter i fila. Eksporter mappa som har enhetene i seg, som BacnetNetwork.")
    FASIT.update(navn=navn, enheter=f["enheter"], punkter=sum(len(e["punkter"]) for e in f["enheter"]))
    return status()


def tom() -> None:
    FASIT.update(navn="", enheter=[], punkter=0)


def status() -> dict:
    return {"navn": FASIT["navn"], "punkter": FASIT["punkter"], "enheter": [e["navn"] for e in FASIT["enheter"]]}


def aktiv() -> bool:
    return bool(FASIT["enheter"])


def bruk(enheter: list[dict]) -> tuple[list[dict], dict]:
    """The device list with every point the export knows moved to where the station has it.
    Each device of the plant is paired with the exported device it shares most tags with (then most object ids)."""
    if not aktiv():
        return enheter, {"aktiv": False}
    brukt: set[int] = set()
    ut, rap = [], {"aktiv": True, "navn": FASIT["navn"], "enheter": [], "funnet": 0, "ukjent": 0, "ekstra": 0, "tekster": {}}
    kandidater = []
    for k, e in enumerate(enheter):
        tagger = {str(r[3]) for r in e.get("rader", []) if len(r) > 3}
        oider = {_oid(r) for r in e.get("rader", [])}
        for j, f in enumerate(FASIT["enheter"]):
            t = sum(1 for p in f["punkter"] if p["btg"] and p["btg"] in tagger)
            o = sum(1 for p in f["punkter"] if p["oid"] in oider)
            kandidater.append((t, o, k, j))
    par: dict[int, int] = {}
    for t, o, k, j in sorted(kandidater, reverse=True):
        if k in par or j in brukt or (t == 0 and o == 0):
            continue
        par[k] = j
        brukt.add(j)
    for k, e in enumerate(enheter):
        j = par.get(k)
        if j is None:
            ut.append(e)
            rap["enheter"].append({"navn": e.get("navn"), "fasit": None, "funnet": 0, "ukjent": len(e.get("rader", []))})
            rap["ukjent"] += len(e.get("rader", []))
            continue
        f = FASIT["enheter"][j]
        if f.get("tekster"):
            rap["tekster"][e.get("navn")] = f["tekster"]
        etter_tag = {p["btg"]: p for p in f["punkter"] if p["btg"]}
        etter_oid = {p["oid"]: p for p in f["punkter"]}
        sett_ = set()
        nye, funnet, ukjent = [], 0, 0
        for r in e.get("rader", []):
            r = list(r) + [""] * (34 - len(r))
            p = etter_tag.get(str(r[3])) or etter_oid.get(_oid(r))
            if p is not None and id(p) not in sett_:
                sett_.add(id(p))
                r[3] = ".".join(p["sti"])
                funnet += 1
            else:
                ukjent += 1
            nye.append(r)
        ut.append(dict(e, rader=nye))
        ekstra = len(f["punkter"]) - len(sett_)
        rap["enheter"].append({"navn": e.get("navn"), "fasit": f["navn"], "funnet": funnet, "ukjent": ukjent, "ekstra": ekstra})
        rap["funnet"] += funnet
        rap["ukjent"] += ukjent
        rap["ekstra"] += ekstra
    return ut, rap


def tekst(spec: dict, sti: str) -> dict[str, str]:
    """What the station has written on this folder or controller, by its path in the station NABU makes."""
    import nabu_px as nx
    for navn, t in (spec.get("_stasjon") or {}).items():
        e = nx._enhet_ord(spec, navn)[5:]
        if sti == e:
            return t.get((), {})
        if sti.startswith(e + "/points/"):
            return t.get(tuple(_dek(x) for x in sti[len(e) + 8:].split("/")), {})
    return {}


_TYPER = {"0": "analogInput", "1": "analogOutput", "2": "analogValue", "3": "binaryInput", "4": "binaryOutput", "5": "binaryValue",
          "13": "multiStateInput", "14": "multiStateOutput", "19": "multiStateValue", "12": "loop", "23": "accumulator", "24": "pulseConverter",
          "45": "integerValue", "46": "largeAnalogValue", "48": "positiveIntegerValue", "54": "lightingOutput"}


def _oid(r) -> str:
    """The object id of a Variabel row in the form the export writes it: analogInput:10000."""
    try:
        return f"{_TYPER.get(str(r[4]).strip(), str(r[4]).strip())}:{str(r[5]).strip()}"
    except IndexError:
        return ""
