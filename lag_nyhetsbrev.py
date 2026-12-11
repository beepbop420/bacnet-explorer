"""
Lager et utkast til nyhetsbrevet for en versjon, fra «Nytt i denne versjonen» i js/nabe-start.js.

    venv\\Scripts\\python.exe lag_nyhetsbrev.py            siste versjon
    venv\\Scripts\\python.exe lag_nyhetsbrev.py 2.46       en bestemt versjon

Skriver dist/nyhetsbrev-<versjon>.md, norsk og engelsk. Ingenting sendes: utkastet limes inn i e-posttjenesten,
som sender og legger på avmelding.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

HER = Path(__file__).parent


def les_nytt() -> dict:
    kilde = (HER / "js" / "nabe-start.js").read_text(encoding="utf-8")
    a = kilde.index("const NYTT = {")
    b = kilde.index("\n};", a) + 3
    js = kilde[a:b].replace("const NYTT =", "const NYTT =", 1) + "\nprocess.stdout.write(JSON.stringify(NYTT));"
    ut = subprocess.run(["node", "-"], input=js, capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(ut)


def tall(v: str) -> tuple:
    return tuple(int(x) for x in re.findall(r"\d+", v))


def utkast(versjon: str, punkter: list) -> str:
    no = "\n".join(f"- {p[0]}" for p in punkter)
    en = "\n".join(f"- {p[1]}" for p in punkter)
    return (f"# NABE {versjon}\n\n## Nytt i denne versjonen\n\n{no}\n\n"
            f"Oppdater fra versjonsknappen nederst i NABE.\n\n---\n\n"
            f"## What is new\n\n{en}\n\nUpdate from the version button at the bottom of NABE.\n")


def main():
    nytt = les_nytt()
    v = sys.argv[1] if len(sys.argv) > 1 else max(nytt, key=tall)
    if v not in nytt:
        sys.exit(f"Ingen notater for {v}")
    ut = HER / "dist" / f"nyhetsbrev-{v}.md"
    ut.parent.mkdir(exist_ok=True)
    ut.write_text(utkast(v, nytt[v]), encoding="utf-8")
    print(f"Utkast: {ut}")


if __name__ == "__main__":
    main()
