"""
Lager nyhetsbrevet for en versjon i Buttondown, fylt ut fra «Nytt i denne versjonen» i js/nabe-start.js, og
sender det til abonnentene.

    venv\\Scripts\\python.exe nabe_nyhetsbrev_send.py            siste versjon, lages og sendes
    venv\\Scripts\\python.exe nabe_nyhetsbrev_send.py 2.48       en bestemt versjon
    venv\\Scripts\\python.exe nabe_nyhetsbrev_send.py --utkast   lages bare som utkast, sendes ikke

Kalles også av lag_release.py etter en utgivelse. Hver versjon sendes én gang: finnes det et brev med samme emne
fra før, lages det ikke et nytt, og et brev som allerede er sendt sendes ikke igjen. Nøkkelen trenger «Emails: Read &
write» og «Sending: Enabled» i Buttondown.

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
# En utgivelse sendes automatisk når «Nytt i denne versjonen» har minst så mange punkter. Mindre utgivelser lages som
# utkast i Buttondown, så ingenting går tapt og du kan sende dem selv med ett trykk.
STOR_GRENSE = 4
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


def er_stor(punkter: list) -> bool:
    return len(punkter) >= STOR_GRENSE


def emne(versjon: str) -> str:
    return f"NABE {versjon} er ute"


def markdown(versjon: str, punkter: list) -> str:
    """Brevet som Markdown. Buttondown legger på logo, farger, bunntekst og avmelding fra sin egen mal."""
    def punkt(tekst: str) -> str:
        # The first sentence in bold, so the list can be skimmed; a short point stays as it is.
        for skille, maks in ((": ", 60), (". ", 110)):
            a, sep, b = tekst.partition(skille)
            if sep and 8 <= len(a) <= maks and b:
                return f"**{a}{skille.strip()}** {b}"
        return tekst

    deler = []
    for lang, i in (("no", 0), ("en", 1)):
        t = ln.TEKST[lang]
        liste = "\n\n".join(f"{n}. {punkt(p[i])}" for n, p in enumerate(punkter, 1))
        lenke = f"**[{t['knapp']} \u2192]({ln.RELEASE_URL.format(v=versjon)})**"
        deler.append(f"## {t['hode']}\n\n{t['hils']}\n\n{lenke}\n\n{liste}\n\n{t['under']}")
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


def lag_utkast(versjon: str, punkter: list, nokkel: str = "", send: bool = False) -> dict:
    """Lager brevet som utkast, eller finner det som finnes. Med send=True sendes et utkast til abonnentene.
    {'ny': bool, 'id': ..., 'status': ..., 'sendt': bool}"""
    nokkel = nokkel or les_nokkel()
    gammel = finnes(emne(versjon), nokkel)
    if gammel:
        brev, ny = gammel, False
    else:
        brev = _kall("POST", API, nokkel, {"subject": emne(versjon), "body": markdown(versjon, punkter), "status": "draft"})
        ny = True
    sendt = False
    if send and brev.get("status") == "draft" and brev.get("id"):
        # Bare et utkast sendes. Et brev som alt er sendt, planlagt eller på vei røres ikke.
        brev = _kall("PATCH", f"{API}/{brev['id']}", nokkel, {"status": "about_to_send"})
        sendt = True
    return {"ny": ny, "id": brev.get("id", ""), "status": brev.get("status", ""), "sendt": sendt}


def main():
    nytt = ln.les_nytt()
    v = sys.argv[1] if len(sys.argv) > 1 else max(nytt, key=ln.tall)
    if v not in nytt:
        sys.exit(f"Ingen notater for {v}")
    try:
        r = lag_utkast(v, nytt[v], send="--utkast" not in sys.argv)
    except Feil as e:
        sys.exit(str(e))
    print(("Brevet er lagd" if r["ny"] else "Brevet fantes fra før") + f" i Buttondown: {emne(v)}. "
          + ("Sendes til abonnentene nå." if r["sendt"] else f"Ikke sendt (status: {r['status']})."))


if __name__ == "__main__":
    main()
