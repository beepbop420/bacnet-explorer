"""The lock on NABU.

The code itself is in no file. What is kept is a salted hash made to be slow and to need much memory, so a list of
guesses is expensive even for somebody who has the file. Whoever guesses here waits, longer for every miss, and the
count is on the disk: starting the program again does not give new tries. A machine can have a code of its own, and
then the one the program came with opens nothing there.

Run this file to put a new code into the program itself: it asks twice, shows nothing, and writes only the hash."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import sys
import threading
import time
from pathlib import Path

HER = Path(__file__).resolve().parent
VENT = (0, 0, 0, 10, 20, 40, 80, 160, 300, 600, 1200, 1800, 3600)       # seconds to wait after miss number so and so, in a row
MINST = 10                                                              # signs in a code somebody chooses
LEVETID, HVILE = 12 * 3600, 2 * 3600                                    # a key lasts a day's work, and not over a long pause
_LAAS = threading.Lock()
_NOKLER: dict[str, list[float]] = {}                                    # hash of the key -> [made, last used]


def _fil() -> Path:
    return Path(os.environ.get("NABE_DATA") or HER) / "nabu_laas.json"


def _les() -> dict:
    from nabe_modbus import les_hel
    return les_hel(_fil(), {})                          # busy is an error: read as empty, a code of one's own and the wrong tries would be forgotten


def _skriv(d: dict) -> None:
    f = _fil()
    try:
        ny = f.with_suffix(".ny")
        ny.write_text(json.dumps(d), encoding="utf-8")
        os.replace(ny, f)
    except OSError:
        pass                                                            # a disk that cannot be written to does not open the door


def _scrypt(kode: str, salt: str) -> str:
    return hashlib.scrypt(kode.encode("utf-8"), salt=bytes.fromhex(salt), n=2 ** 16, r=8, p=1, maxmem=160 * 1024 * 1024, dklen=32).hex()


def lag_hash(kode: str) -> dict:
    salt = secrets.token_hex(16)
    return {"salt": salt, "hash": _scrypt(kode, salt), "slag": "scrypt"}


def _riktig(kode: str, d: dict) -> bool:
    import nabo_bog
    if d.get("egen"):
        e = d["egen"]
        try:
            return hmac.compare_digest(_scrypt(kode, e["salt"]), e["hash"])
        except (KeyError, ValueError, TypeError):
            return False
    return nabo_bog.stemmer(kode)


def laas_opp(kode: str) -> dict:
    """{token, bom, sist} when it opens. Otherwise {bom, vent}: how many misses in a row, and how long the door stays shut."""
    with _LAAS:
        d, naa = _les(), time.time()
        til = float(d.get("til") or 0)
        if til > naa + VENT[-1]:                                        # the clock has been set back
            til = d["til"] = naa + VENT[-1]
        if til > naa:
            return {"bom": int(d.get("bom") or 0), "vent": int(til - naa) + 1, "stengt": True}
        if kode and len(kode) <= 400 and _riktig(kode, d):
            svar = {"token": _ny_nokkel(), "bom": int(d.get("bom") or 0), "sist": float(d.get("sist") or 0)}
            if d.get("bom"):
                _skriv({k: v for k, v in d.items() if k == "egen"})
            return svar
        bom = int(d.get("bom") or 0) + 1
        vent = VENT[min(bom, len(VENT) - 1)]
        _skriv({**{k: v for k, v in d.items() if k == "egen"}, "bom": bom, "sist": naa, "til": naa + vent})
        return {"bom": bom, "vent": vent}


def _merke(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _ny_nokkel() -> str:
    token, naa = secrets.token_urlsafe(32), time.time()
    _NOKLER[_merke(token)] = [naa, naa]
    return token


def nokkel_ok(token: str | None) -> bool:
    if not token:
        return False
    naa, m = time.time(), _merke(str(token))
    for k in [k for k, (laget, brukt) in _NOKLER.items() if naa - laget > LEVETID or naa - brukt > HVILE]:
        _NOKLER.pop(k, None)
    if m not in _NOKLER:
        return False
    _NOKLER[m][1] = naa
    return True


def laas_igjen(token: str | None) -> None:
    _NOKLER.pop(_merke(str(token or "")), None)


def bytt_kode(token: str, gammel: str, ny: str) -> dict:
    """A code of its own for this machine. The old one is asked for again: an open screen is not a permission."""
    if not nokkel_ok(token):
        return {"feil": "laast"}
    if len(ny or "") < MINST:
        return {"feil": "kort", "minst": MINST}
    if len(set(ny)) < 5:
        return {"feil": "enkel"}
    svar = laas_opp(gammel or "")
    if "token" not in svar:
        return {"feil": "gammel", **svar}
    with _LAAS:
        _skriv({"egen": lag_hash(ny)})
        _NOKLER.clear()                                                 # everybody else is out
        return {"token": _ny_nokkel()}


def har_egen() -> bool:
    return bool(_les().get("egen"))


if __name__ == "__main__":
    import getpass
    a, b = getpass.getpass("Ny kode: "), getpass.getpass("En gang til: ")
    if a != b:
        sys.exit("De to var ikke like. Ingenting er endret.")
    if len(a) < MINST:
        sys.exit(f"Minst {MINST} tegn. Ingenting er endret.")
    h, p = lag_hash(a), HER / "nabo_bog.py"
    s = p.read_text(encoding="utf-8")
    s, n = re.subn(r'_SALT = "[^"]*"\n_HASH = "[^"]*"\n_SLAG = "[^"]*"', f'_SALT = "{h["salt"]}"\n_HASH = "{h["hash"]}"\n_SLAG = "scrypt"', s)
    if n != 1:
        sys.exit("Fant ikke stedet i nabo_bog.py. Ingenting er endret.")
    p.write_text(s, encoding="utf-8", newline="\n")
    print("Byttet. Bare hashen er lagret.")
