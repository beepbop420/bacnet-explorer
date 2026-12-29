"""
Lager NABE-mini-<versjon>.zip: NABE for fjernskrivebordet.

Samme BACnet-verktøy, uten det en fjernskrivebordsmaskin ikke trenger eller
ikke får lov til: ingen lokal KI, ingen selvoppdatering, ingen kall ut på
internett og ikke eget vindu (det krever WebView2 og .NET). Den kjører i
nettleseren som alt står på maskinen. Pakk ut, dobbeltklikk NABE.bat. Ingen
installasjon og ingen administratorrettigheter.

    venv\\Scripts\\python.exe lag_mini.py

Python og pakkene hentes som i lag_portabel.py, så ingenting lastes ned.
"""
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import lag_portabel as lp

HER = Path(__file__).parent
MAPPE = lp.DIST / "NABE-mini"
APPFILER = ["server.py", "bacnet_core.py", "app.js", "index.html", "nabe.css", "nabe_sim.py", "nabe_modbus.py", "nabe_fabrikk.py", "nabe_kobler.py", "nabe_mbus.py", "nabe_annet.py", "nabe_sok.py", "nabe_punktminne.py", "nabe_kontakt.py", "nabe_folg.py", "nabe_historie.py", "nabe_engelsk.py", "nabe_knx.py", "lokalnett.py", "nabe_mobil.py", "nabe_mobil.html", "nabe_del.html", "nabe_svar.py", "nabe_xlsx.py", "nabe_igang.py", "nabe_ur.py", "nabe_nyhetsbrev.py", "nabo_bog.py", "nabu_px.py", "nabu_fasit.py", "nabu_kilder.py", "nabu_modul.py", "nabu_std.py", "nabu_mal.py", "nabu_energi.py", "nabu_hjem.py", "nabu_inc.py", "nabu_luft.py", "nabu_maaler.py", "nabu_maskin.py", "nabu_ur.py", "nabu_niagara.py", "nabu_rediger.py", "nabu_regler.py", "nabu_samlesys.py", "nabu_sentral.py", "nabu_sporsmal.py", "nabu_stamme.py", "nabu_statsbygg.py", "nabu_sbanlegg.py", "nabu_sbmal.py", "nabu_laas.py", "nabu_gold.py", "nabu_laert.py", "nabu_pdf.py", "nabu_plan.py", "nabu_rortegning.py", "nabu_sbvann.py", "nabu_sboversikt.py", "nabu_tabell.py", "nabu_tagg.py", "nabu_teknisk.py", "nabu_tilpass.py"]

LES_MEG = """NABE Mini - Not Another BACnet Explorer for fjernskrivebordet
=============================================================

Pakk ut hele zip-fila (høyreklikk, «Pakk ut alle») og dobbeltklikk NABE.bat i
mappa som kommer fram. Ikke åpne den inne i zip-fila. NABE åpner seg i
nettleseren på http://127.0.0.1:8092. Lukk det svarte vinduet for å stoppe.
Hvis vinduet viser en feil, blir det stående så du kan lese den.

Ingen installasjon, ingen administratorrettigheter, ingen internett.
Maskinen trenger Edge eller Chrome.

Mini er hele BACnet-verktøyet, uten lokal KI og uten selvoppdatering.
Ny versjon får du ved å kopiere over en ny zip.

Anleggsminne, notater, besøk og skrivelogg lagres i denne mappa. Ta med
mappa tilbake hvis du vil beholde dem.
"""


def main():
    versjon = re.search(r'VERSJON = "([^"]+)"', (HER / "server.py").read_text(encoding="utf-8")).group(1)
    if MAPPE.exists():
        shutil.rmtree(MAPPE)
    print(f"Python fra {lp.PY_KILDE}")
    lp.kopier_python(MAPPE / "python")
    print("Pakker fra «pakker» (uten eget vindu)")
    subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--no-index",
                    "--find-links", str(HER / "pakker"), "-r", str(HER / "requirements.txt"),
                    "--target", str(MAPPE / "python" / "Lib" / "site-packages")], check=True)
    for f in APPFILER:
        shutil.copy2(HER / f, MAPPE / f)
    shutil.copytree(HER / "js", MAPPE / "js")
    # The file that makes it Mini: server.py looks for it.
    (MAPPE / "MINI").write_text("NABE Mini\r\n", encoding="ascii")
    (MAPPE / "NABE.bat").write_text(lp.START.replace("\n", "\r\n"), encoding="ascii")
    shutil.copy2(HER / "installasjon" / "nabe.ico", MAPPE / "nabe.ico")
    (MAPPE / "LES MEG.txt").write_text(LES_MEG.replace("\n", "\r\n"), encoding="utf-8")

    zipnavn = lp.DIST / f"NABE-mini-{versjon}.zip"
    if zipnavn.exists():
        zipnavn.unlink()
    with zipfile.ZipFile(zipnavn, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for rot, _, filer in os.walk(MAPPE):
            for f in filer:
                full = Path(rot) / f
                z.write(full, Path("NABE-mini") / full.relative_to(MAPPE))
    mb = zipnavn.stat().st_size / 1e6
    print(f"Ferdig: {zipnavn.name} ({mb:.0f} MB)")


if __name__ == "__main__":
    main()
