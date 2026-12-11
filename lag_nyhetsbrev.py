"""
Lager nyhetsbrevet for en versjon, fra «Nytt i denne versjonen» i js/nabe-start.js.

    venv\\Scripts\\python.exe lag_nyhetsbrev.py            siste versjon
    venv\\Scripts\\python.exe lag_nyhetsbrev.py 2.48       en bestemt versjon
    venv\\Scripts\\python.exe lag_nyhetsbrev.py --test     med testmerking, og logoen som vedlegg (cid:att1)
    venv\\Scripts\\python.exe lag_nyhetsbrev.py --avmeld "{$unsubscribe}"   tjenestens avmeldingsfelt

Skriver dist/nyhetsbrev-<versjon>.html (ferdig brev), .txt (ren tekst) og .md (utkast). Ingenting sendes:
HTML-en limes inn i e-posttjenesten, som sender og legger på avmeldingslenken.

Utseendet følger appen: mørk topp med maskoten, blå aksent som i temaet, ingen fargede statusprikker, god
kontrast (også for fargeblinde), norsk først og engelsk under.
"""
import html
import json
import re
import subprocess
import sys
from pathlib import Path

HER = Path(__file__).parent

LOGO_URL = "https://raw.githubusercontent.com/beepbop420/bacnet-explorer/main/bilder/nabe-logo-nyhetsbrev.png"
RELEASE_URL = "https://github.com/beepbop420/bacnet-explorer/releases/tag/v{v}"
NEDLASTING = "https://github.com/beepbop420/bacnet-explorer/releases/latest"
KONTAKT = "bacnnabe@proton.me"   # offisiell NABE-adresse: svar og spørsmål

# Fargene er appens egne: mørk flate #111113, lys tekst #ececee, aksent #6aa7ff (mørkt) og #0b5cad (lyst).
MORK, LYS, AKSENT, AKSENT_MORK, LED = "#111113", "#ececee", "#0b5cad", "#6aa7ff", "#ffc900"
SANS = "'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
MONO = "Consolas,'SFMono-Regular',Menlo,monospace"

TEKST = {
    "no": dict(
        lang="no", hode="Nytt i denne versjonen", knapp="Oppdater NABE", under="Oppdater fra versjonsknappen nederst i NABE,"
        " eller last ned fra knappen over.", hils="NABO har fått en ny versjon. Slik ser den ut.",
        avmeld="Du får dette fordi du meldte deg på nyhetsbrevet i NABE.", avmeld_lenke="Meld meg av", kontakt="Spørsmål eller svar:",
        test="Dette er en testutsendelse. Avmeldingslenken legges inn av e-posttjenesten ved ekte utsendelse.",
        emne="NABE {v} er ute"),
    "en": dict(
        lang="en", hode="What is new", knapp="Update NABE", under="Update from the version button at the bottom of NABE,"
        " or download from the button above.", hils="NABO has a new version. Here is what it looks like.",
        avmeld="You get this because you subscribed to the newsletter in NABE.", avmeld_lenke="Unsubscribe", kontakt="Questions or replies:",
        test="This is a test send. The unsubscribe link is added by the email service in a real send.",
        emne="NABE {v} is out"),
}


def les_nytt() -> dict:
    kilde = (HER / "js" / "nabe-start.js").read_text(encoding="utf-8")
    a = kilde.index("const NYTT = {")
    b = kilde.index("\n};", a) + 3
    js = kilde[a:b] + "\nprocess.stdout.write(JSON.stringify(NYTT));"
    ut = subprocess.run(["node", "-"], input=js, capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(ut)


def tall(v: str) -> tuple:
    return tuple(int(x) for x in re.findall(r"\d+", v))


def _punkter_html(punkter: list, i: int) -> str:
    rader = []
    for n, p in enumerate(punkter, 1):
        rader.append(
            f'<tr><td width="40" valign="top" style="padding:14px 0 14px 0;border-top:1px solid #e3e7ec;'
            f'font:600 12px {MONO};color:{AKSENT};letter-spacing:.06em">{n:02d}</td>'
            f'<td valign="top" style="padding:14px 0 14px 0;border-top:1px solid #e3e7ec;font:15px/1.55 {SANS};'
            f'color:#1b1d21">{html.escape(p[i])}</td></tr>')
    return "".join(rader)


def _del(lang: str, versjon: str, punkter: list, i: int, logo: str, test: bool, avmeld: str, forste: bool) -> str:
    t = TEKST[lang]
    toppen = ""
    if forste:
        toppen = f"""
<tr><td style="background:{MORK};padding:26px 32px 22px 32px" bgcolor="{MORK}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td width="64" valign="middle"><img src="{logo}" width="52" height="52" alt="NABE" style="display:block;border:0"></td>
    <td valign="middle" style="font:600 22px {SANS};color:{LYS};letter-spacing:.02em">NABE
      <div style="font:12px {SANS};color:#a9a9b0;letter-spacing:.04em;margin-top:2px">Not Another BACnet Explorer</div></td>
    <td align="right" valign="middle" style="font:600 13px {MONO};color:{AKSENT_MORK};letter-spacing:.06em">{html.escape(versjon)}</td>
  </tr></table>
</td></tr>
<tr><td style="background:{LED};height:3px;line-height:3px;font-size:0" bgcolor="{LED}">&nbsp;</td></tr>"""
    avslutt = ""
    if not forste:
        avslutt = ""
    banner = ""
    if forste and test:
        banner = (f'<tr><td style="background:#fff6d6;padding:10px 32px;font:13px {SANS};color:#5c4500;'
                  f'border-bottom:1px solid #f0dc99">{html.escape(TEKST["no"]["test"])}<br>{html.escape(TEKST["en"]["test"])}</td></tr>')
    return f"""{toppen}{banner}
<tr><td style="padding:{'28px' if forste else '8px'} 32px 4px 32px">
  <div style="font:600 11px {SANS};letter-spacing:.14em;text-transform:uppercase;color:#5d6570">{html.escape(t['hode'])}</div>
  <h1 style="margin:8px 0 6px 0;font:600 26px/1.25 {SANS};color:#111113">NABE {html.escape(versjon)}</h1>
  <p style="margin:0 0 18px 0;font:15px/1.55 {SANS};color:#4a5058">{html.escape(t['hils'])}</p>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">{_punkter_html(punkter, 0 if lang == 'no' else 1)}</table>
</td></tr>
<tr><td style="padding:22px 32px 8px 32px">
  <table role="presentation" cellpadding="0" cellspacing="0"><tr>
    <td style="background:{AKSENT};border-radius:6px" bgcolor="{AKSENT}"><a href="{RELEASE_URL.format(v=versjon)}"
      style="display:inline-block;padding:12px 22px;font:600 15px {SANS};color:#ffffff;text-decoration:none">{html.escape(t['knapp'])}</a></td>
  </tr></table>
  <p style="margin:12px 0 0 0;font:13px/1.5 {SANS};color:#5d6570">{html.escape(t['under'])}</p>
</td></tr>"""


def brev(versjon: str, punkter: list, logo: str = LOGO_URL, test: bool = False, avmeld: str = "{{ unsubscribe_url }}") -> str:
    no = _del("no", versjon, punkter, 0, logo, test, avmeld, True)
    en = _del("en", versjon, punkter, 1, logo, test, avmeld, False)
    t = TEKST["no"]
    bunn_avmeld = (f'<a href="{html.escape(avmeld)}" style="color:#5d6570">{html.escape(t["avmeld_lenke"])}</a>'
                   if not test else html.escape(TEKST["no"]["avmeld_lenke"]))
    return f"""<!DOCTYPE html>
<html lang="no"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>NABE {html.escape(versjon)}</title></head>
<body style="margin:0;padding:0;background:#eef1f4" bgcolor="#eef1f4">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{html.escape(punkter[0][0])}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#eef1f4" style="background:#eef1f4"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:10px;overflow:hidden" bgcolor="#ffffff">
{no}
<tr><td style="padding:18px 32px 0 32px"><div style="border-top:1px solid #e3e7ec"></div></td></tr>
{en}
<tr><td style="padding:22px 32px 30px 32px;font:12px/1.6 {SANS};color:#5d6570">
  <div style="border-top:1px solid #e3e7ec;padding-top:16px">{html.escape(t['avmeld'])}
  / {html.escape(TEKST['en']['avmeld'])}<br>{html.escape(TEKST['no']['kontakt'])} <a href="mailto:{KONTAKT}" style="color:#0b5cad">{KONTAKT}</a><br>{bunn_avmeld}</div>
</td></tr>
</table></td></tr></table></body></html>"""


def tekstbrev(versjon: str, punkter: list, avmeld: str, test: bool) -> str:
    deler = []
    if test:
        deler += [TEKST["no"]["test"], TEKST["en"]["test"], ""]
    for lang, i in (("no", 0), ("en", 1)):
        t = TEKST[lang]
        deler += [f"NABE {versjon}: {t['hode']}", "", t["hils"], ""]
        deler += [f"{n:02d}  {p[i]}" for n, p in enumerate(punkter, 1)]
        deler += ["", f"{t['knapp']}: {RELEASE_URL.format(v=versjon)}", t["under"], "", "-----", ""]
    deler += [TEKST["no"]["avmeld"], TEKST["en"]["avmeld"], f"{TEKST['no']['kontakt']} {KONTAKT}"]
    if not test:
        deler.append(avmeld)
    return "\n".join(deler) + "\n"


def utkast(versjon: str, punkter: list) -> str:
    no = "\n".join(f"- {p[0]}" for p in punkter)
    en = "\n".join(f"- {p[1]}" for p in punkter)
    return (f"# NABE {versjon}\n\n## Nytt i denne versjonen\n\n{no}\n\n"
            f"Oppdater fra versjonsknappen nederst i NABE.\n\n---\n\n"
            f"## What is new\n\n{en}\n\nUpdate from the version button at the bottom of NABE.\n")


def emne(versjon: str, punkter: list) -> str:
    return TEKST["no"]["emne"].format(v=versjon)


def main():
    args = sys.argv[1:]
    test = "--test" in args
    avmeld = "{{ unsubscribe_url }}"
    if "--avmeld" in args:
        avmeld = args[args.index("--avmeld") + 1]
    rest = [a for i, a in enumerate(args) if not a.startswith("--") and (i == 0 or args[i - 1] != "--avmeld")]
    nytt = les_nytt()
    v = rest[0] if rest else max(nytt, key=tall)
    if v not in nytt:
        sys.exit(f"Ingen notater for {v}")
    mappe = HER / "dist"
    mappe.mkdir(exist_ok=True)
    logo = "cid:att0" if test else LOGO_URL
    (mappe / f"nyhetsbrev-{v}.html").write_text(brev(v, nytt[v], logo, test, avmeld), encoding="utf-8")
    (mappe / f"nyhetsbrev-{v}.txt").write_text(tekstbrev(v, nytt[v], avmeld, test), encoding="utf-8")
    (mappe / f"nyhetsbrev-{v}.md").write_text(utkast(v, nytt[v]), encoding="utf-8")
    print(f"Emne: {emne(v, nytt[v])}")
    print(f"Skrev dist/nyhetsbrev-{v}.html, .txt og .md")


if __name__ == "__main__":
    main()
