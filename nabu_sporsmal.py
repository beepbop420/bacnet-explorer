"""NABU: what the plant itself does not say, asked once.

NABU guesses from names and descriptions, and most plants answer for themselves. Where a guess decides how a picture is
drawn and the words are not clear, the person who knows the plant is asked, one question at a time, with the guess marked.
An answer is a choice like any other: {path in the choices: value}, kept with the rest and changed the same way.
"""
from __future__ import annotations

import re


def _valg(v: str, t: str, en: str, sett: dict) -> dict:
    return {"v": v, "t": t, "en": en, "sett": sett}


def finn(spec: dict, an: dict, tegninger: dict) -> list[dict]:
    ut: list[dict] = []
    valg = spec.get("valg") or {}
    sys_ = valg.get("sys") or {}
    # ---- which building the heat comes into, when several are fed from one
    f = an.get("_forsyning") or {}
    if f.get("bygg") and len(f["bygg"]) > 1:
        rot, fra = f.get("kilde") or "", f.get("fra") or {}
        matet = [b for b in f["bygg"] if fra.get(b) == rot and b != rot]
        ut.append({"id": "varmekilde", "tekst": "Hvor kommer varmen inn på anlegget?", "tekstEn": "Where does the heat come into the plant?",
                   "hjelp": (f"Det ser ut som den kommer inn i bygg {rot} og går videre til {_liste(matet)}." if rot and matet else "Flere bygg har varme, og navnene sier ikke hvem som forsyner hvem."),
                   "hjelpEn": (f"It looks like it comes into building {rot} and goes on to {_liste(matet, True)}." if rot and matet else "Several buildings have heating, and the names do not say who feeds whom."),
                   "forslag": rot, "valg": [_valg(b, f"Bygg {b}", f"Building {b}", {"forsyning|kilde": b}) for b in f["bygg"]]
                   + [_valg("-", "Hvert bygg har sin egen", "Each has its own", {"forsyning|kilde": "-"})]})
    # ---- systems whose part in the heating picture is not clear
    for t in tegninger.values():
        s = getattr(t, "styring", None) or {}
        if s.get("type") == "varme":
            for d in s["deler"]:
                for k in d["systemer"]:
                    if k["rolle"] == "" and not k["navn"] and not sys_.get(k["id"]):
                        ut.append({"id": f"navn:{k['id']}", "tekst": f"Hva heter {k['nr']}?", "tekstEn": f"What is {k['nr']} called?",
                                   "hjelp": "Beskrivelsene sier det ikke. Du kan også skrive navnet i lista under.", "hjelpEn": "The descriptions do not say. You can also type the name in the list below.",
                                   "forslag": "", "valg": [_valg(n, n, n, {f"sys|{k['id']}|navn": n}) for n in ("Radiatorkurs", "Gulvvarmekurs", "Ventilasjonskurs", "Takvarmekurs")]
                                   + [_valg("skjult", "Ikke en kurs", "Not a circuit", {f"sys|{k['id']}|rolle": "skjult"})]})
        elif s.get("type") == "luft":
            if s.get("usikker_gjenvinner"):
                ut.append({"id": f"gjenvinner:{s['id']}", "tekst": f"Hva slags gjenvinner har {s['nr']}?", "tekstEn": f"What kind of heat recovery does {s['nr']} have?",
                           "forslag": s.get("gjenvinner"), "valg": [_valg(v, a, b, {f"sys|{s['id']}|gjenvinner": v}) for v, a, b in
                                                                    (("rotary", "Roterende", "Rotary"), ("cross", "Kryssveksler", "Cross flow"), ("glycol", "Batteri", "Run-around"), ("ingen", "Ingen", "None"))]})
            if s.get("usikker_varme"):
                ut.append({"id": f"varme:{s['id']}", "tekst": f"Er varmebatteriet i {s['nr']} vannbårent eller elektrisk?", "tekstEn": f"Is the heating coil in {s['nr']} water or electric?",
                           "forslag": s.get("varme"), "valg": [_valg(v, a, b, {f"sys|{s['id']}|varme": v}) for v, a, b in
                                                               (("3v", "Vann, 3-veis", "Water, 3-way"), ("2v", "Vann, 2-veis", "Water, 2-way"), ("el", "Elektrisk", "Electric"))]})
    return ut[:40]


def _liste(l: list[str], en: bool = False) -> str:
    og = " and " if en else " og "
    return (", ".join(l[:-1]) + og + l[-1]) if len(l) > 1 else (l[0] if l else "")
