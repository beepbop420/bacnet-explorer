"""NABU: what the plant itself does not say, asked once.

NABU guesses from names and descriptions, and most plants answer for themselves. Where a guess decides how a picture is
drawn and the words are not clear, the person who knows the plant is asked, one question at a time, with the guess marked.
An answer is a choice like any other: {path in the choices: value}, kept with the rest and changed the same way.
A question NABU knows the usual answer to is quiet: it stands among the settings of the station and waits for nobody.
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
    if f.get("bygg") and len(f["bygg"]) > 1 and f.get("inntak", 2) > 1:
        rot, fra = f.get("kilde") or "", f.get("fra") or {}
        bygg = lambda b, w="bygg": f"{w} {b}" if re.fullmatch(r"[A-ZÆØÅa-zæøå/]{1,4}\d{0,2}", b) else str(b).replace("_", " ")          # a building has a letter or two, the rest are controllers
        stor = lambda t: t[:1].upper() + t[1:]
        matet = [b for b in f["bygg"] if fra.get(b) == rot and b != rot]
        ut.append({"id": "varmekilde", "tekst": "Hvor kommer varmen inn på anlegget?", "tekstEn": "Where does the heat come into the plant?",
                   "hjelp": (f"Det ser ut som den kommer inn i {bygg(rot)} og går videre til {_liste([bygg(b) for b in matet])}." if rot and matet else "Flere bygg har varme, og navnene sier ikke hvem som forsyner hvem."),
                   "hjelpEn": (f"It looks like it comes into {bygg(rot, 'building')} and goes on to {_liste([bygg(b, 'building') for b in matet], True)}." if rot and matet else "Several buildings have heating, and the names do not say who feeds whom."),
                   "forslag": rot, "valg": [_valg(b, stor(bygg(b)), stor(bygg(b, "building")), {"forsyning|kilde": b}) for b in f["bygg"]]
                   + [_valg("-", "Hvert bygg har sin egen", "Each has its own", {"forsyning|kilde": "-"})]})
    # ---- rooms written by floor (05.30), with no word about the system they belong to
    if any(".Plan_" in x[2] for x in spec.get("_lest") or ()):
        import nabu_tagg
        nr = nabu_tagg.romsystem(spec)
        ut.append({"id": "romsystem", "stille": True, "tekst": "Hvilket system ligger rommene under?", "tekstEn": "Which system are the rooms under?",
                   "hjelp": "Taggene har bare plan og rom, som 05.30. Rommene får sin egen mappe per plan under systemet du velger.", "hjelpEn": "The tags only have floor and room, like 05.30. The rooms get a folder per floor under the system you choose.",
                   "forslag": nr, "valg": [_valg(n, n, n, {"romsystem": n}) for n in ("563", "564")]})
    # ---- systems whose part in the heating picture is not clear
    for t in tegninger.values():
        s = getattr(t, "styring", None) or {}
        if s.get("type") == "varme":
            for k in s.get("koblinger") or ():
                if not k["sikker"] and not k["valgt"] and k["typ"] != "350" and k["kan"]:
                    hva, en = ("kulden", "cold") if k["kald"] else ("varmen", "heat")
                    navn = f"{k['nr']} {k['navn']}".strip()
                    ut.append({"id": f"henger:{k['id']}", "tekst": f"Hvor får {navn} {hva} fra?", "tekstEn": f"Where does {navn} get its {en} from?",
                               "hjelp": f"{k['hvorfor']}. Det som henger sammen, tegnes på én linje. Resten står for seg.", "hjelpEn": f"{k['hvorforEn']}. What hangs together is drawn on one line. The rest stands by itself.",
                               "forslag": k["mor"] or "-", "valg": [_valg(m, m, m, {f"henger|{k['id']}": m}) for m in k["kan"][:5]] + [_valg("-", "Egen krets", "A circuit of its own", {f"henger|{k['id']}": "-"})]})
            for d in s["deler"]:
                for k in d["systemer"]:
                    if k["rolle"] == "" and not k["navn"] and not sys_.get(k["id"]) and not (s.get("koblinger") and (k["nr"][:3] == "310" or any(n["nr"] == k["nr"] and n["navn"] for n in s["koblinger"]))):
                        ut.append({"id": f"navn:{k['id']}", "tekst": f"Hva heter {k['nr']}?", "tekstEn": f"What is {k['nr']} called?",
                                   "hjelp": "Beskrivelsene sier det ikke. Du kan også skrive navnet i lista under.", "hjelpEn": "The descriptions do not say. You can also type the name in the list below.",
                                   "forslag": "", "valg": [_valg(n, n, e, {f"sys|{k['id']}|navn": n}) for n, e in
                                                                ((("Isvannskurs", "Chilled water"), ("Kjølebatterikurs", "Cooling coils"), ("Fancoilkurs", "Fan coils"), ("Datakjøling", "Server cooling")) if k["nr"][:2] in ("33", "35", "37")
                                                                 else (("Radiatorkurs", "Radiators"), ("Gulvvarmekurs", "Floor heating"), ("Ventilasjonskurs", "Ventilation"), ("Takvarmekurs", "Ceiling heating")))]
                                   + [_valg("skjult", "Ikke en kurs", "Not a circuit", {f"sys|{k['id']}|rolle": "skjult"})]})
        elif s.get("type") == "luft":
            if s.get("usikker_gjenvinner"):
                ut.append({"id": f"gjenvinner:{s['id']}", "tekst": f"Hva slags gjenvinner har {s['nr']}?", "tekstEn": f"What kind of heat recovery does {s['nr']} have?",
                           "forslag": s.get("gjenvinner"), "valg": [_valg(v, a, b, {f"sys|{s['id']}|gjenvinner": v}) for v, a, b in
                                                                    (("rotary", "Roterende", "Rotary"), ("cross", "Kryssveksler", "Cross flow"), ("glycol", "Batteri", "Run-around"), ("ingen", "Ingen", "None"))]})
            if s.get("usikker_varme"):
                ut.append({"id": f"varme:{s['id']}", "tekst": f"Er varmebatteriet i {s['nr']} vannbårent eller elektrisk?", "tekstEn": f"Is the heating coil in {s['nr']} water or electric?",
                           "forslag": s.get("varme"), "valg": [_valg(v, a, b, {f"sys|{s['id']}|varme": v}) for v, a, b in
                                                               (("3v", "Vann, 3-veis", "Water, 3-way"), ("2v", "Vann, 2-veis", "Water, 2-way"), ("2b", "Vann, 2-veis med bløder", "Water, 2-way with bleed"), ("el", "Elektrisk", "Electric"))]})
    return ut[:40]


def _liste(l: list[str], en: bool = False) -> str:
    og = " and " if en else " og "
    return (", ".join(l[:-1]) + og + l[-1]) if len(l) > 1 else (l[0] if l else "")
