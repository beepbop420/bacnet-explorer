"""
Lager nyhetsbrevet for en versjon som UTKAST i Buttondown, fylt ut fra «Nytt i denne versjonen» i js/nabe-start.js.

    venv\\Scripts\\python.exe nabe_nyhetsbrev_send.py            siste versjon
    venv\\Scripts\\python.exe nabe_nyhetsbrev_send.py 2.48       en bestemt versjon

Kalles også av lag_release.py etter en utgivelse. Utkastet sendes aldri herfra: nøkkelen har bare lov til å lese og
skrive brev, ikke til å sende (Sending er slått av på nøkkelen). Du åpner utkastet i Buttondown, ser over og trykker
Send. Finnes det et brev med samme emne fra før, lages det ikke et nytt.

Nøkkelen står i miljøvariabelen NABE_BUTTONDOWN_NOKKEL, eller i filen ~/.nabe/buttondown.nokkel (utenfor repoet).
"""
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

import lag_nyhetsbrev as ln

API = "https://api.buttondown.com/v1/emails"
NOKKELFIL = Path.home() / ".nabe" / "buttondown.nokkel"


class Feil(Exception):
    pass


def les_nokkel() -> str:
    nokkel = (os.environ.get("NABE_BUTTONDOWN_NOKKEL") or "").strip()
    if not nokkel and NOKKELFIL.is_file():
        nokkel = NOKKELFIL.read_text(encoding="utf-8").strip()
    if not nokkel:
        raise Feil("Ingen Buttondown-nøkkel (NABE_BUTTONDOWN_NOKKEL eller ~/.nabe/buttondown.nokkel)")
    return nokkel


def emne(versjon: str) -> str:
    return f"NABE {versjon} er ute"


def markdown(versjon: str, punkter: list) -> str:
    """Brevet som Markdown. Buttondown legger på logo, farger, bunntekst og avmelding fra sin egen mal."""
    deler = []
    for lang, i in (("no", 0), ("en", 1)):
        t = ln.TEKST[lang]
        liste = "\n".join(f"{n}. {p[i]}" for n, p in enumerate(punkter, 1))
        deler.append(f"## {t['hode']}\n\n{t['hils']}\n\n{liste}\n\n"
                     f"[{t['knapp']}]({ln.RELEASE_URL.format(v=versjon)})\n\n{t['under']}")
    return "\n\n* * *\n\n".join(deler) + f"\n\n* * *\n\n{ln.TEKST['no']['kontakt']} {ln.KONTAKT}\n"


def _kall(metode: str, url: str, nokkel: str, data: dict = None) -> dict:
    kropp = json.dumps(data).encode("utf-8") if data is not None else None
    req = urllib.request.Request(url, data=kropp, method=metode, headers={
        "Authorization": f"Token {nokkel}", "Content-Type": "application/json", "User-Agent": "NABE"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        raise Feil(f"Buttondown svarte {e.code}: {e.read().decode('utf-8', 'replace')[:300]}")
    except OSError as e:
        raise Feil(f"Fikk ikke kontakt med Buttondown: {e}")


def finnes(emnet: str, nokkel: str) -> dict:
    """Det første brevet med dette emnet, om det finnes."""
    url = API
    for _ in range(10):
        svar = _kall("GET", url, nokkel)
        for e in svar.get("results", []):
            if e.get("subject") == emnet:
                return e
        url = svar.get("next")
        if not url:
            break
    return {}


def lag_utkast(versjon: str, punkter: list, nokkel: str = "") -> dict:
    """Lager utkastet, eller returnerer det som finnes. {'ny': bool, 'id': ..., 'url': ...}"""
    nokkel = nokkel or les_nokkel()
    gammel = finnes(emne(versjon), nokkel)
    if gammel:
        return {"ny": False, "id": gammel.get("id", ""), "status": gammel.get("status", "")}
    ny = _kall("POST", API, nokkel, {"subject": emne(versjon), "body": markdown(versjon, punkter), "status": "draft"})
    return {"ny": True, "id": ny.get("id", ""), "status": ny.get("status", "")}


def main():
    nytt = ln.les_nytt()
    v = sys.argv[1] if len(sys.argv) > 1 else max(nytt, key=ln.tall)
    if v not in nytt:
        sys.exit(f"Ingen notater for {v}")
    try:
        r = lag_utkast(v, nytt[v])
    except Feil as e:
        sys.exit(str(e))
    print(("Utkast lagd" if r["ny"] else "Fantes fra før") + f" i Buttondown: {emne(v)} ({r['status']}). "
          "Åpne https://buttondown.com/emails, se over og trykk Send.")


if __name__ == "__main__":
    main()
