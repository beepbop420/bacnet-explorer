"""
Lager NABE-portabel-<versjon>.zip: NABE med sin egen Python, klar til å
pakkes ut og kjøres på en maskin uten Python og uten administratorrettigheter -
typisk fjernskrivebordsmaskinen som er den eneste som når anlegget.

    venv\\Scripts\\python.exe lag_portabel.py

Python hentes fra installasjonen denne kjører på, så ingenting lastes ned.
Pakkene kommer fra mappa «pakker», med de versjonene NABE er testet med.
"""
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

HER = Path(__file__).parent
DIST = HER / "dist"
MAPPE = DIST / "NABE"
PY_KILDE = Path(getattr(sys, "_base_executable", sys.executable)).parent

APPFILER = ["server.py", "bacnet_core.py", "app.js", "index.html", "nabe.css", "requirements.txt",
            "requirements-app.txt", "nabe_app.py", "nabe_ki_arbeider.py", "nabe_sim.py", "nabe_modbus.py", "nabe_fabrikk.py", "nabe_kobler.py", "nabe_mbus.py", "nabe_annet.py", "nabe_sok.py", "nabe_punktminne.py", "nabe_kontakt.py", "nabe_folg.py", "nabe_historie.py", "nabe_engelsk.py", "nabe_knx.py", "lokalnett.py", "nabe_mobil.py", "nabe_mobil.html", "nabe_del.html", "nabe_svar.py", "nabe_signatur.py", "nabe_oppdater.py", "nabe_xlsx.py", "nabe_igang.py", "nabe_ur.py", "nabe_nyhetsbrev.py", "nabo_bog.py", "nabu_px.py", "nabu_fasit.py", "nabu_kilder.py", "nabu_modul.py", "nabu_std.py", "nabu_mal.py", "nabu_energi.py", "nabu_hjem.py", "nabu_inc.py", "nabu_luft.py", "nabu_maaler.py", "nabu_maskin.py", "nabu_ur.py", "nabu_niagara.py", "nabu_rediger.py", "nabu_regler.py", "nabu_samlesys.py", "nabu_sentral.py", "nabu_sporsmal.py", "nabu_stamme.py", "nabu_statsbygg.py", "nabu_sbanlegg.py", "nabu_sbmal.py", "nabu_laas.py", "nabu_gold.py", "nabu_laert.py", "nabu_pdf.py", "nabu_plan.py", "nabu_rortegning.py", "nabu_sbvann.py", "nabu_sboversikt.py", "nabu_tabell.py", "nabu_tagg.py", "nabu_teknisk.py", "nabu_tilpass.py"]
# Det en kjørende NABE aldri bruker. Uten dette er Python fire ganger så stor.
HOPP_OVER = {"test", "tests", "idlelib", "tkinter", "turtledemo", "ensurepip", "lib2to3",
             "__pycache__", "site-packages", "venv", "pydoc_data"}

START = r"""@echo off
setlocal
cd /d "%~dp0"
title NABE
set PYTHONPATH=
set PYTHONHOME=
if not exist "python\python.exe" (
  echo.
  echo   Fant ikke python-mappa ved siden av denne fila.
  echo   Pakk ut hele zip-fila foerst: hoeyreklikk den og velg Pakk ut alle,
  echo   og dobbeltklikk NABE.bat i mappa som kommer fram.
  echo.
  echo   Could not find the python folder next to this file.
  echo   Unzip everything first: right-click the zip and choose Extract All.
  echo.
  pause
  exit /b 1
)
echo.
echo   NABE kjoerer paa http://127.0.0.1:8092
echo   Lukk dette vinduet for aa stoppe.
echo.
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i = 0; $i -lt 100; $i++) { try { Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:8092/api/status' -TimeoutSec 1 | Out-Null; Start-Process 'http://127.0.0.1:8092'; break } catch { Start-Sleep -Milliseconds 300 } }"
"python\python.exe" -s -m uvicorn server:app --host 127.0.0.1 --port 8092
echo.
echo   NABE stoppet. Meldingen over sier hvorfor.
echo   Vanlige aarsaker: et annet NABE-vindu bruker allerede porten 8092 (lukk det),
echo   eller sikkerhetsprogramvaren stoppet python.exe i denne mappa.
echo   NABE stopped. The message above says why. Usual causes: another NABE window
echo   already uses port 8092, or security software blocked python.exe in this folder.
echo.
pause
"""

APP_START = r"""@echo off
cd /d "%~dp0"
start "" "python\pythonw.exe" -s nabe_app.py
"""

LES_MEG = """NABE - Not Another BACnet Explorer, portabel utgave
====================================================

Pakk ut hele zip-fila (ikke åpne den inne i zip-fila) og dobbeltklikk NABE.bat for eget vindu,
eller «NABE i nettleser.bat» hvis du heller vil ha den i nettleseren.
Ingen installasjon, ingen administratorrettigheter, ingen nett.

Laget for maskinen som faktisk når anlegget - for eksempel en
fjernskrivebordsmaskin bak FortiClient. Kopier zip-fila over
fjernskrivebordet, pakk ut og start.

Anleggsminne, notater og skrivelogg lagres i mappa, ved siden av
server.py. Ta med mappa tilbake hvis du vil beholde dem.
"""


def kopier_python(til: Path):
    til.mkdir(parents=True)
    for f in PY_KILDE.iterdir():
        if f.is_file() and (f.suffix.lower() in (".exe", ".dll") or f.name.endswith("._pth")):
            shutil.copy2(f, til / f.name)
    shutil.copytree(PY_KILDE / "DLLs", til / "DLLs",
                    ignore=shutil.ignore_patterns("*_test*", "_tkinter*", "tcl*", "tk*"))
    shutil.copytree(PY_KILDE / "Lib", til / "Lib",
                    ignore=lambda d, navn: [n for n in navn if n in HOPP_OVER])
    (til / "Lib" / "site-packages").mkdir()


def main():
    versjon = re.search(r'VERSJON = "([^"]+)"', (HER / "server.py").read_text(encoding="utf-8")).group(1)
    if MAPPE.exists():
        shutil.rmtree(MAPPE)
    print(f"Python fra {PY_KILDE}")
    kopier_python(MAPPE / "python")
    print("Pakker fra «pakker»")
    subprocess.run([str(MAPPE / "python" / "python.exe"), "-s", "-m", "pip", "--version"],
                   capture_output=True)
    subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--no-index",
                    "--find-links", str(HER / "pakker"), "-r", str(HER / "requirements-app.txt"),
                    "--target", str(MAPPE / "python" / "Lib" / "site-packages")], check=True)
    for f in APPFILER:
        shutil.copy2(HER / f, MAPPE / f)
    shutil.copytree(HER / "js", MAPPE / "js")
    (MAPPE / "NABE i nettleser.bat").write_text(START.replace("\n", "\r\n"), encoding="ascii")
    (MAPPE / "NABE.bat").write_text(APP_START.replace("\n", "\r\n"), encoding="ascii")
    shutil.copy2(HER / "installasjon" / "nabe.ico", MAPPE / "nabe.ico")
    (MAPPE / "LES MEG.txt").write_text(LES_MEG.replace("\n", "\r\n"), encoding="utf-8")

    zipnavn = DIST / f"NABE-portabel-{versjon}.zip"
    if zipnavn.exists():
        zipnavn.unlink()
    with zipfile.ZipFile(zipnavn, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for rot, _, filer in os.walk(MAPPE):
            for f in filer:
                full = Path(rot) / f
                z.write(full, Path("NABE") / full.relative_to(MAPPE))
    mb = zipnavn.stat().st_size / 1e6
    print(f"Ferdig: {zipnavn.name} ({mb:.0f} MB)")


if __name__ == "__main__":
    main()
