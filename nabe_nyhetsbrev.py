"""
Nyhetsbrev: en e-post for hver stor oppdatering, til de som selv taster inn adressen sin.

Adressen sendes bare når brukeren selv trykker «Meld meg på» etter å ha huket av for samtykke, og bare til
tjenesten som er satt opp (SKJEMA_URL). NABE sender aldri e-post selv og lagrer adressen bare her hos brukeren,
så brukeren kan se hva som er sendt og fjerne den. Selve utsendingen og avmeldingen gjøres av e-posttjenesten
(en gratis tjeneste med åpent påmeldingsskjema), som legger avmelding i hver e-post.

Er ingen tjeneste satt opp, vises ingenting i appen.
"""
import json
import os
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

# Adressen til det åpne påmeldingsskjemaet hos e-posttjenesten (https). Tom: nyhetsbrevet er ikke satt opp.
SKJEMA_URL = "https://buttondown.com/api/emails/embed-subscribe/Bacnnabe"
FIL = "nyhetsbrev.json"
EPOST = re.compile(r"^[^@\s,;<>()\[\]\\\"]{1,64}@[A-Za-z0-9.-]{1,200}\.[A-Za-z]{2,}$")


class Feil(Exception):
    """Something the user should read; nothing was sent."""


def url() -> str:
    return (os.environ.get("NABE_NYHETSBREV_URL") or SKJEMA_URL or "").strip()


def gyldig(epost: str) -> bool:
    return bool(epost) and len(epost) <= 254 and bool(EPOST.match(epost))


def maskert(epost: str) -> str:
    """ma***@gmail.com: enough to recognise it, not enough to read it off a screen."""
    if "@" not in epost:
        return ""
    navn, vert = epost.rsplit("@", 1)
    return navn[:2] + "***@" + vert


def les(mappe: Path) -> dict:
    try:
        d = json.loads((Path(mappe) / FIL).read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def status(mappe: Path) -> dict:
    d = les(mappe)
    return {"oppsatt": url().startswith("https://"), "paameldt": bool(d.get("epost")),
            "epost": maskert(d.get("epost", "")), "dato": d.get("dato", "")}


def _post(adresse: str, epost: str) -> None:
    data = urllib.parse.urlencode({"email": epost, "fields[email]": epost}).encode("utf-8")
    req = urllib.request.Request(adresse, data=data, method="POST",
                                 headers={"User-Agent": "NABE", "Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req, timeout=10) as r:
        if r.status >= 400:
            raise Feil("E-posttjenesten tok ikke imot adressen")


def meld_paa(mappe: Path, epost: str, samtykke: bool, post=_post) -> dict:
    epost = (epost or "").strip()
    if not samtykke:
        raise Feil("Huk av for samtykke først")
    if not gyldig(epost):
        raise Feil("Det ser ikke ut som en e-postadresse")
    adresse = url()
    if not adresse.startswith("https://"):
        raise Feil("Nyhetsbrevet er ikke satt opp ennå")
    try:
        post(adresse, epost)
    except Feil:
        raise
    except Exception as e:
        raise Feil(f"Fikk ikke kontakt med e-posttjenesten: {type(e).__name__}")
    (Path(mappe) / FIL).write_text(json.dumps({"epost": epost, "dato": time.strftime("%Y-%m-%d")}), encoding="utf-8")
    return status(mappe)


def glem(mappe: Path) -> dict:
    """Removes the address kept here. The subscription itself is ended with the link in every e-mail."""
    try:
        (Path(mappe) / FIL).unlink()
    except OSError:
        pass
    return status(mappe)
