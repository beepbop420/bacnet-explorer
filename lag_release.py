"""
A release on GitHub in one go: builds the installer zip and publishes it as
v<version>, so the README's «Download» link gives the newest one.

    venv\\Scripts\\python.exe lag_release.py

Needs the GitHub CLI signed in once (gh auth login). The notes are the
«New in» lines of this version, in English. A release that already exists
gets its zip replaced instead.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import lag_installasjon
import nabe_signatur

HER = Path(__file__).parent


def _par(src: str, versjon: str):
    """The «New in» lines of a version, as (Norwegian, English)."""
    m = re.search(r"'" + re.escape(versjon) + r"': \[(.*?)\n  \],", src, re.S)
    # The lines are JavaScript strings: an escaped quote is a quote in the notes, not a backslash and a quote.
    return [tuple(x.replace("\\'", "'") for x in p) for p in re.findall(r"\['((?:[^'\\]|\\.)*)', '((?:[^'\\]|\\.)*)'\]", m.group(1))] if m else []


def _linjer(src: str, versjon: str):
    return [en for _nb, en in _par(src, versjon)]


# How much the update window of the versions people already have can show. In them it does not roll: with thirteen long lines the button
# lay below the edge in every size of window, and nobody could update. A window 600 high has room for eight rows of 56 letters.
RADBREDDE, MAKS_RADER, MAKS_KORTE = 56, 8, 6


def kort(l: str) -> str:
    """The first thought of a line, whole: up to where the sentence ends or what follows only explains it. Never at a comma, that left
    half a sentence standing."""
    m = re.match(r"(Fixed|Rettet): ", l)
    hode, rest = (m.group(0), l[m.end():]) if m else ("", l)
    kutt = [i for i in (rest.find(". "), rest.find(": ")) if i >= 10]
    return (hode + (rest[:min(kutt)] if kutt else rest)).rstrip(".")


def korte(par):
    """The lines the update window shows, as many as there is room for in the versions people have."""
    ut, rader = [], 0
    for nb, en in par:
        k = (kort(nb), kort(en))
        r = max(-(-len(x) // RADBREDDE) for x in k)
        if r > 2 or rader + r > MAKS_RADER or len(ut) == MAKS_KORTE:
            continue                                 # it stands in full further down on the page
        ut.append(k)
        rader += r
    return ut


def _tall(v: str):
    return tuple(int(x) for x in re.findall(r"\d+", v))


def notater(versjon: str, forrige: str = "") -> str:
    """This version's «New in» lines, and those of every version since the
    last release, so nothing that was never published goes unmentioned."""
    src = (HER / "js" / "nabe-start.js").read_text(encoding="utf-8")
    # The app shows the lines that begin with «- », and those only. The full text has another mark, which looks the same on the page.
    par = _par(src, versjon)
    k = korte(par)
    deler = ["\n".join(f"- {en}" for _nb, en in k) or "- Improvements and fixes"]
    if k:
        deler.append("<!-- nb\n" + "\n".join(f"~ {nb}" for nb, _en in k) + "\n-->")
        deler.append("**In full**\n\n" + "\n".join(f"+ {en}" for _nb, en in par))
    if forrige:
        imellom = sorted({v for v in re.findall(r"^  '(\d+(?:\.\d+)+)': \[", src, re.M)
                          if _tall(forrige) < _tall(v) < _tall(versjon)}, key=_tall, reverse=True)
        for v in imellom:
            deler.append(f"Also in {v}:\n\n" + "\n".join(f"+ {l}" for l in _linjer(src, v)))
    return ("\n\n".join(deler) + "\n\n**Install:** download `NABE-Installasjon.zip`, right-click it and choose "
            "*Extract All*, then double-click **Installer NABE**. No administrator rights needed.\n\n"
            "**Remote desktop:** download `NABE-Mini.zip`, extract it anywhere and double-click **NABE.bat**. "
            "No installation, no local AI, no self-update and no internet. It runs in Edge or Chrome.")


def forrige_release() -> str:
    r = subprocess.run(["gh", "release", "list", "--limit", "1", "--json", "tagName"],
                       cwd=HER, capture_output=True, text=True, encoding="utf-8")
    try:
        return json.loads(r.stdout)[0]["tagName"].lstrip("v")
    except Exception:
        return ""


def nyhetsbrev(versjon: str, send: bool = True):
    """Lager nyhetsbrevet for utgivelsen i Buttondown og sender det til abonnentene (--bare-utkast: bare utkast,
    --ingen-nyhetsbrev: ingenting). En feil her stopper ikke utgivelsen: den er allerede ute."""
    try:
        import lag_nyhetsbrev
        import nabe_nyhetsbrev_send
        punkter = lag_nyhetsbrev.les_nytt()[versjon]
        stor = nabe_nyhetsbrev_send.er_stor(punkter)
        r = nabe_nyhetsbrev_send.lag_utkast(versjon, punkter, send=send and stor)
        print(("Nyhetsbrev: lagd" if r["ny"] else "Nyhetsbrev: fantes fra før")
              + (" og sendt til abonnentene." if r["sendt"] else
                 (f", ikke sendt: bare {len(punkter)} punkter, grensen er {nabe_nyhetsbrev_send.STOR_GRENSE}. "
                  if send and not stor else f", ikke sendt (status: {r['status']}). ")
                 + "Utkastet ligger på https://buttondown.com/emails"))
    except Exception as e:
        print(f"ADVARSEL: nyhetsbrevet ble ikke sendt ({e}). Kjør nabe_nyhetsbrev_send.py {versjon} når det er rettet.")


def main():
    versjon = re.search(r'VERSJON = "([^"]+)"', (HER / "server.py").read_text(encoding="utf-8")).group(1)
    tag = f"v{versjon}"
    # GitHub puts the tag on what it has. 2.79 was tagged on the code of 2.78, because it was released before it was pushed.
    git = lambda *a: subprocess.run(["git", *a], cwd=HER, capture_output=True, text=True).stdout.split()
    her, der = git("rev-parse", "HEAD"), git("ls-remote", "origin", "refs/heads/main")
    if not her or her[:1] != der[:1]:
        sys.exit("Koden er ikke pushet. Kjør «git push origin main» først, ellers peker utgivelsen på forrige versjon.")
    lag_installasjon.main()
    zipfil = HER / "dist" / "NABE-Installasjon.zip"
    # Signed with the maintainer's key, so an installed NABE can update itself and
    # know the file is the one that was released. Without the key the release is
    # still made, but apps will not install it on their own.
    sigfil = zipfil.with_name(zipfil.name + ".sig")
    try:
        sigfil.write_text(json.dumps(nabe_signatur.lag_signatur(zipfil, versjon, nabe_signatur.les_hemmelig())),
                          encoding="utf-8")
        filer = [str(zipfil), str(sigfil)]
    except (OSError, ValueError) as e:
        print(f"ADVARSEL: ingen signatur ({e}). Appen oppdaterer seg ikke selv fra denne utgivelsen.")
        filer = [str(zipfil)]
    # The edition for a remote desktop, under a name that stays the same between releases.
    import shutil
    import lag_mini
    lag_mini.main()
    mini = HER / "dist" / "NABE-Mini.zip"
    shutil.copy2(HER / "dist" / f"NABE-mini-{versjon}.zip", mini)
    filer.append(str(mini))
    finnes = subprocess.run(["gh", "release", "view", tag], cwd=HER, capture_output=True).returncode == 0
    if finnes:
        cmd = ["gh", "release", "upload", tag, *filer, "--clobber"]
    else:
        cmd = ["gh", "release", "create", tag, *filer, "--title", f"NABE {versjon}",
               "--notes", notater(versjon, forrige_release()), "--latest"]
    r = subprocess.run(cmd, cwd=HER, capture_output=True, text=True, encoding="utf-8")
    print(r.stdout.strip() or r.stderr.strip())
    if r.returncode == 0 and "--ingen-nyhetsbrev" not in sys.argv:
        nyhetsbrev(versjon, send="--bare-utkast" not in sys.argv)
    sys.exit(r.returncode)


if __name__ == "__main__":
    main()
