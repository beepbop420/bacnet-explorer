"""A pipe drawing read for what it says about the plant: which circuits there are, what they are called, in what order
they stand, what hangs on what, and which components are on the drawing and not in the list, or the other way round.

It reads words and where they stand. It does not follow the pipes. A system hangs on another when the drawing says so in
words: its parts stand on the sheet of the other, or its own sheet sends the reader there. Everything it finds comes back
as a suggestion with the reason, and the person decides."""
from __future__ import annotations

import re
from collections import Counter

import nabu_pdf

_SYS = re.compile(r"(?<!\d)(3[1-7]\d|36\d|383|56[0-9])[.\s](\d{3,5})(?!\d)")
_TAGG = re.compile(r"^[=+]?(?:([\w.]*?(\d{3})[.](\d{2,5}))\s*[-.]\s*)?([A-ZÆØÅ]{2})\s?(\d{1,4})([a-zA-Z]?)$")
# what a designer writes on a pipe drawing that is a component, and not a pipe size or a radiator type
KODER = {"RT", "RP", "RD", "RF", "RY", "RH", "SB", "SC", "SM", "SV", "JP", "JV", "OE", "OR", "LV", "LB", "LK", "LX", "IK", "IE", "IP", "IB", "IO", "NT", "NW", "NU", "GP", "GE", "GK", "QD", "XK", "FA"}
MAALBAR = {"RT", "RP", "RD", "RF", "SB", "SC", "JP", "OE", "IK", "IE", "IP", "IB", "LB"}                              # these somebody can see on a screen
_KURS = re.compile(r"radiator|gulvvarme|ventilasjon|varmebatteri|kjølebatteri|aerotemper|snøsmelt|gatevarme|tappevann|varmtvann|basseng|fancoil|kjølebaffel|strålepanel|varmluft|konvektor|takvarme|datarom|frikjøling|tørrkjøler|barnehage|skole|hall|kurs\b|varme\b", re.I)
_STOY = re.compile(r"^(DN|MM|Ø|STAD|TA|Se skjema|Bl[øo]der|Normal|Brann|Maks|[\d.,]+\s*(kW|L/s|l/s|°C|m|mm|kPa|bar|m2|m³|stk))|°C|l/s|kW\b", re.I)


class Tegning:
    def __init__(self, data: bytes, navn: str = "", side: int = 0):
        d = nabu_pdf.side(data, side)
        self.navn, self.w, self.h, self.sider = navn, d["w"], d["h"], d["sider"]
        self.tekst = [{"x": t[0], "y": t[1], "h": t[2], "r": t[3], "b": t[4], "t": t[5]} for t in d["tekst"]]
        self.strek = d["strek"]
        for t in self.tekst:                                            # the middle of the words, whichever way they are turned
            t["mx"], t["my"] = (t["x"] + t["b"] / 2, t["y"] - t["h"] / 3) if t["r"] == 0 else (t["x"] - t["h"] / 3, t["y"] + (-t["b"] / 2 if t["r"] == 90 else t["b"] / 2))
        hoyder = sorted(t["h"] for t in self.tekst)
        self.em = hoyder[len(hoyder) // 2] if hoyder else 5.0           # the size most of it is written in
        self.eget = self._eget()

    def _eget(self) -> str:
        """The system the sheet is about: from its number in the corner, else the one it speaks of most."""
        hjorne = [(f"{m[1]}.{m[2]}", t) for t in self.tekst if t["mx"] > 0.72 * self.w and t["my"] > 0.5 * self.h and (m := _SYS.search(t["t"])) and m[1] not in ("360", "383") and not re.search(r"se skjema", t["t"], re.I)]
        if m := re.search(r"(?<!\d)(3[1-7]\d)[ ._-]?(\d{3})(?!\d)", self.navn):          # the number of the drawing is in the name of the file
            if not hjorne or any(n == f"{m[1]}.{m[2]}" for n, _ in hjorne):
                return f"{m[1]}.{m[2]}"
        if hjorne:
            return max(hjorne, key=lambda q: (bool(re.search(r"krets|kurs|system|kjøl|varme|sanit", q[1]["t"], re.I)), q[1]["h"]))[0]
        alle = Counter(f"{m[1]}.{m[2]}" for t in self.tekst for m in _SYS.finditer(t["t"]) if m[1][0] == "3" and m[1] not in ("360", "383"))
        return alle.most_common(1)[0][0] if alle else ""

    def merker(self) -> list[dict]:
        """The components with their system. One without a number belongs to the sheet, or to the frame it stands in."""
        ut = []
        for t in self.tekst:
            for ord_ in ([t["t"]] if _TAGG.match(t["t"]) else re.split(r"[\s/,]+", t["t"])):
                m = _TAGG.match(ord_)
                if m and m[4] in KODER:
                    ut.append({"sys": f"{m[2]}.{m[3]}" if m[2] else "", "kode": m[4], "nr": m[5], "komp": m[4] + m[5], "x": t["mx"], "y": t["my"]})
        # one name written twice on the same spot is one thing
        sett, rene = set(), []
        for m in ut:
            n = (m["sys"], m["komp"], round(m["x"] / self.em), round(m["y"] / self.em))
            if n not in sett:
                sett.add(n)
                rene.append(m)
        return rene

    def overskrifter(self) -> list[dict]:
        """Numbers of systems that stand for themselves, larger than the rest or alone on their line."""
        ut = []
        for t in self.tekst:
            m = _SYS.search(t["t"])
            if m and not _TAGG.match(t["t"]) and not re.search(r"se skjema|se tegning", t["t"], re.I):
                navn = self._rent(t["t"].replace(m[0], " "), t)
                ut.append({"sys": f"{m[1]}.{m[2]}", "navn": navn, "x": t["mx"], "y": t["my"], "h": t["h"]})
        return ut

    def _rent(self, navn: str, t: dict) -> str:
        """The name of a system out of the words it stands among, with the next line when it stops in the middle."""
        navn = re.sub(r"\s+", " ", navn).strip(" .:=+|").lstrip("-")
        if re.search(r"(\b(og|and)|[,/]|\w-)$", navn, re.I):
            under = [q for q in self.tekst if q is not t and q["r"] == t["r"] == 0 and abs(q["h"] - t["h"]) < 0.2 * t["h"] and abs(q["x"] - t["x"]) < 2 * t["h"] and 0 < q["y"] - t["y"] < 2.2 * t["h"]]
            if under:
                navn = navn.removesuffix("-") + (" " if not navn.endswith("-") else "") + min(under, key=lambda q: q["y"])["t"]
        navn = navn.rstrip(" -,/")
        navn = re.sub(r"^(system|kurs)\b[\s.:-]*", "", navn, flags=re.I).strip()
        if len(navn) < 4 or _STOY.search(navn) or re.search(r"[A-ZÆØÅ]{2}\d{3}", navn) or not re.search(r"[A-Za-zæøåÆØÅ]{3}", navn):
            return ""
        return navn.capitalize() if navn.isupper() and len(navn) > 4 else navn[0].upper() + navn[1:]

    def viser_til(self) -> list[tuple[str, str]]:
        """(system, the words) this sheet sends the reader on to."""
        return [(f"{m[1]}.{m[2]}", t["t"]) for t in self.tekst if re.search(r"skjema|tegning", t["t"], re.I) and t["mx"] < 0.86 * self.w for m in _SYS.finditer(t["t"])]

    def navn_ved(self, x: float, y: float, naer: float = 6.0) -> str:
        """The words nearest to a mark that say what it is: under it first, then beside it."""
        best = None
        for t in self.tekst:
            if _TAGG.match(t["t"]) or _STOY.search(t["t"]) or _SYS.search(t["t"]) or len(t["t"]) < 5 or not re.search(r"[A-Za-zæøåÆØÅ]{4}", t["t"]) or re.search(r"[A-ZÆØÅ]{2}\d{3}|\d{4,}|leverand|styre|signal|se ", t["t"]):
                continue
            dx, dy = abs(t["mx"] - x), t["my"] - y
            if dx < 1.5 * naer * self.em and -0.7 * naer * self.em < dy < naer * self.em:
                if not _KURS.search(t["t"]):                            # words that merely stand near are not a name
                    continue
                vekt = dx + abs(dy) * 1.6 + (2 * self.em if dy < 0 else 0)
                if best is None or vekt < best[0]:
                    best = (vekt, t["t"])
        return best[1] if best and best[0] < 16 * self.em else ""


def _i_lista(spec: dict) -> dict[str, dict[str, str]]:
    """{system: {component: what the list calls it}} of the plant."""
    ut: dict[str, dict[str, str]] = {}
    for e in spec.get("enheter") or []:
        for f in e.get("rader") or []:
            if len(f) < 11:
                continue
            t = str(f[3] or "")
            m = re.search(r"(?<!\d)(3[1-7]\d|56\d)[._](\d{2,3})(?!\d)", t)
            k = re.search(r"(?<![A-ZÆØÅ])([A-ZÆØÅ]{2})_?(\d{2,4})(?!\d)", t)
            if m and k:
                ut.setdefault(f"{m[1]}.{int(m[2]):03d}", {}).setdefault(k[1] + k[2], str(f[10] or ""))
    return ut


def _lik(a: str, b: str) -> bool:
    """RT401 on the drawing and RT41 in the list are the same thing, and so are JP2 and JP02."""
    if a == b:
        return True
    ka, na, kb, nb = a[:2], a[2:], b[:2], b[2:]
    kort = lambda n: n[0] + n[-1] if len(n) == 3 and n[1] == "0" and n[0] != "0" else n.lstrip("0") if len(n) < 3 else n
    return ka == kb and kort(na) == kort(nb)


def tolk(filer: list[tuple[str, bytes]], spec: dict) -> dict:
    """What the drawings say about this plant.

    kurser:  [{sys, navn, rekke, mor, hvorfor}]   the systems in the list that stand on a drawing
    bare:    [{sys, navn, mor}]                   systems on a drawing with nothing in the list
    mangler: [{sys, komp, navn}]                  on the drawing, with nothing in the list
    ekstra:  [{sys, komp, navn}]                  in the list, and not on the drawing of its system"""
    liste = _i_lista(spec)
    tegninger, feil = [], []
    for navn, data in filer:
        try:
            n = nabu_pdf.side(data)["sider"]
            t_ = [Tegning(data, navn, i) for i in range(min(n, 12))]
        except (ValueError, KeyError, IndexError, TypeError, RecursionError) as e:
            feil.append({"fil": navn, "hvorfor": str(e) if str(e) in ("pdf", "kryptert", "laast") else "lest"})
            continue
        if sum(len(t.tekst) for t in t_) < 5:
            feil.append({"fil": navn, "hvorfor": "bilde"})
            continue
        tegninger += t_
    funn: dict[str, dict] = {}
    sett: dict[str, set] = {}
    egne: set[str] = set()
    plass: list[dict[str, float]] = []                                  # one per sheet: where along it each system stands
    ark: list[tuple[set, set]] = []                                     # a sheet with several systems is held against all of them at once

    def ny(s: str) -> dict:
        return funn.setdefault(s, {"sys": s, "navn": "", "mor": "", "hvorfor": "", "vekt": 0.0})
    for t in tegninger:
        merker, over = t.merker(), t.overskrifter()
        flere = len({o["sys"] for o in over} & set(liste)) > 1
        if not flere:
            egne.add(t.eget)
        steder: dict[str, list] = {}
        for q in [*over, *(m for m in merker if m["sys"])]:
            if q["sys"] != t.eget and q["x"] < 0.86 * t.w:
                steder.setdefault(q["sys"], []).append(q["x"] / t.w)
        plass.append({k: sorted(v)[len(v) // 2] for k, v in steder.items()})
        for o in over:
            f = ny(o["sys"])
            navn = o["navn"] or t.navn_ved(o["x"], o["y"], 3.5 * max(1.0, o["h"] / t.em))
            if navn and (o["h"] > f["vekt"] or not f["navn"]):
                f["navn"], f["vekt"] = navn, o["h"]
        if flere:
            ark.append(({o["sys"] for o in over} & set(liste), {m["komp"] for m in merker if not m["sys"]}))
        for m in merker:
            s = m["sys"]
            if not s:
                if flere:
                    continue
                s = t.eget
            if not s:
                continue
            sett.setdefault(s, set()).add(m["komp"])
            if m["sys"]:
                f = ny(s)
                if not f["navn"] and m["kode"] in ("LV", "LB", "LX", "SB"):
                    f["navn"] = t.navn_ved(m["x"], m["y"])
                if t.eget and s != t.eget and not f["mor"] and s[:3] == t.eget[:3]:
                    f["mor"], f["hvorfor"] = t.eget, f"{s}-{m['komp']} står på tegningen av {t.eget}"
        for s, ordene in t.viser_til():
            if t.eget and s != t.eget and s[:3] == t.eget[:3] and re.search(r"energisentral|varmepumpekrets|kjølesentral|varmesentral|hovedkrets|forsyn", " ".join([ordene, t.navn_ved(*next(((q["mx"], q["my"]) for q in t.tekst if q["t"] == ordene), (0, 0)))]), re.I):
                f = ny(t.eget)
                if not f["mor"]:
                    f["mor"], f["hvorfor"] = s, f"tegningen av {t.eget} viser til {s}"
    kurser = []
    for gruppe in sorted({s[:3] for s in funn if s in liste} - {"360", "383"}):
        if gruppe[:2] == "56":
            continue
        her = sorted(s for s in funn if s in liste and s[:3] == gruppe)
        # the order is read off the one sheet that shows the most of them side by side. One alone says nothing
        ark_ = max(({k: v for k, v in p.items() if k in her} for p in plass), key=len, default={})
        rekke = {k: i + 1 for i, k in enumerate(sorted(ark_, key=ark_.get))} if len(ark_) > 1 else {}
        for s in sorted(her, key=lambda s: (rekke.get(s, 99), s)):
            f = funn[s]
            kurser.append({"sys": s, "navn": f["navn"][:60], "rekke": rekke.get(s), "mor": f["mor"] if f["mor"] in liste and f["mor"] != s else "", "hvorfor": f["hvorfor"] if f["mor"] in liste else ""})
    mangler, ekstra = [], []
    delt = {s for syst, _ in ark for s in syst} - egne
    for s in sorted((set(liste) & set(sett)) - delt):
        if s[:3] == "360" or s[:2] == "56":
            continue
        for k in sorted(sett[s]):
            if k[:2] in MAALBAR and not any(_lik(k, q) for q in liste[s]):
                mangler.append({"sys": s, "komp": k, "navn": ""})
        if s in egne or len(sett[s]) > 4:                               # only where the sheet is really about it
            for k, b in sorted(liste[s].items()):
                if k[:2] in MAALBAR and not any(_lik(k, q) for q in sett[s]):
                    ekstra.append({"sys": s, "komp": k, "navn": b[:70]})
    for syst, komp in ark:
        syst = {s for s in syst if s[:2] in ("31", "32", "33", "35", "37")}
        alle = {k: s for s in sorted(syst) for k in liste[s]}
        mangler += [{"sys": "/".join(sorted(syst)), "komp": k, "navn": ""} for k in sorted(komp) if k[:2] in MAALBAR and not any(_lik(k, q) for q in alle)]
        ekstra += [{"sys": s, "komp": k, "navn": liste[s][k][:70]} for s in sorted(syst) if s not in egne or len(syst) > 1 for k in sorted(liste[s]) if k[:2] in MAALBAR and not any(_lik(k, q) for q in komp | sett.get(s, set()))]
    return {"kurser": kurser, "mangler": mangler, "ekstra": ekstra, "feil": feil, "tegninger": [{"fil": t.navn, "sys": t.eget, "ord": len(t.tekst), "strek": len(t.strek)} for t in tegninger],
            "bare": [{"sys": s, "navn": funn[s]["navn"][:60], "mor": funn[s]["mor"] if funn[s]["mor"] in liste else ""} for s in sorted(funn) if s not in liste and s[:2] in ("31", "32", "33", "35", "37")]}
