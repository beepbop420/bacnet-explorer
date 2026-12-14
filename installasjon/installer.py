"""
NABE sitt installasjonsprogram.

Kjøres fra den utpakkede installasjonspakken (se lag_installasjon.py):
    python\\pythonw.exe -s installer.py            veiviser i eget vindu
    python\\pythonw.exe -s installer.py --stille   uten vindu, med standardvalg

Installerer for den innloggede brukeren - ingen administratorrettigheter:
programmet i %LOCALAPPDATA%\\Programs\\NABE, snarveier i Start-menyen og på
skrivebordet, og en oppføring i «Apper» slik at det kan avinstalleres som
alt annet. Anleggsminne og notater ligger i %LOCALAPPDATA%\\NABE og
overlever både oppdatering og avinstallering.
"""
import filecmp
import json
import os
import shutil
import subprocess
import sys
import threading
import winreg
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

KILDE = Path(__file__).parent
LOCAL = Path(os.environ.get("LOCALAPPDATA", str(Path.home())))
STANDARD_MAPPE = LOCAL / "Programs" / "NABE"
APP_ID = "Lillebo.NABE"
AVINST_NOKKEL = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\NABE"


def versjon() -> str:
    import re
    m = re.search(r'VERSJON = "([^"]+)"', (KILDE / "server.py").read_text(encoding="utf-8"))
    return m.group(1) if m else "?"


def skallmappe(csidl: int) -> Path:
    """Where Windows says a shell folder is. On a work PC the desktop is
    usually redirected into OneDrive, so the Desktop folder under the
    user profile is the wrong place."""
    import ctypes
    buf = ctypes.create_unicode_buffer(260)
    ctypes.windll.shell32.SHGetFolderPathW(None, csidl, None, 0, buf)
    return Path(buf.value)


def snarvei(lnk: Path, maal: Path, args: str, mappe: Path, ikon: Path, beskrivelse: str):
    """A .lnk through WScript.Shell, which every Windows has."""
    lnk.parent.mkdir(parents=True, exist_ok=True)
    ps = (
        "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:NABE_LNK);"
        "$s.TargetPath=$env:NABE_MAAL;$s.Arguments=$env:NABE_ARGS;"
        "$s.WorkingDirectory=$env:NABE_MAPPE;$s.IconLocation=$env:NABE_IKON;"
        "$s.Description=$env:NABE_BESKR;$s.Save()"
    )
    env = dict(os.environ, NABE_LNK=str(lnk), NABE_MAAL=str(maal), NABE_ARGS=args,
               NABE_MAPPE=str(mappe), NABE_IKON=f"{ikon},0", NABE_BESKR=beskrivelse)
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], env=env, check=True,
                   capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def stopp_nabe_i(mappe: Path) -> None:
    """A NABE that runs from the target folder (an earlier try, or the old version) keeps its files locked:
    close it first. Only processes whose program lies inside the folder."""
    ps = ("Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath -like '"
          + str(mappe).replace("'", "''") + "\\*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }")
    try:
        subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, timeout=30,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except Exception:
        pass
    __import__("time").sleep(0.5)


def kopier_fil(f: Path, til: Path) -> None:
    """Copy one file; a file that is in use is tried again for a few seconds, and one that is already the
    same size is left (the same version, held by a virus scanner or an open NABE)."""
    try:
        # A file that is already exactly this one is left alone: an update copies what changed, not the whole program.
        if til.is_file() and til.stat().st_size == f.stat().st_size and filecmp.cmp(f, til, shallow=False):
            return
    except OSError:
        pass
    for forsok in range(8):
        try:
            shutil.copy2(f, til)
            return
        except OSError as e:
            if getattr(e, "winerror", 0) not in (32, 33, 5) and not isinstance(e, PermissionError):
                raise
            if forsok == 7:
                if til.exists() and til.stat().st_size == f.stat().st_size:
                    logg(f"{til.name} er i bruk og har samme størrelse, beholdt")
                    return
                raise
            __import__("time").sleep(1.0)


def _python_filer(rot: Path) -> dict:
    """{path: size} for the bundled Python under rot, without what Python writes itself."""
    ut = {}
    for dp, mapper, filer in os.walk(rot / "python"):
        mapper[:] = [m for m in mapper if m != "__pycache__"]
        for f in filer:
            p = Path(dp) / f
            ut[p.relative_to(rot).as_posix()] = p.stat().st_size
    return ut


def samme_python(ny: Path, gammel: Path) -> bool:
    """The Python in the package is the one that is installed: same files and sizes, and the interpreter itself
    byte for byte. Only sizes are asked for the rest: opening two thousand freshly unpacked files takes most of a
    minute while the virus program looks at each."""
    nye = _python_filer(ny)
    if not nye or nye != _python_filer(gammel):
        return False
    nokkel = [k for k in nye if k.lower().endswith((".dll", ".exe", ".zip")) and k.count("/") == 1]
    return bool(nokkel) and all(filecmp.cmp(ny / k, gammel / k, shallow=False) for k in nokkel)


def kopier_alt(kilde: Path, mappe: Path, fremdrift=lambda n, av, tekst: None) -> int:
    """Copy the package into the program folder and say how many files that was. By an update, __pycache__ and an
    unchanged Python stay as they are. Several files at a time: most of the time goes to the virus program
    reading each new file, and it can read more than one at once."""
    oppdatering = (mappe / "python").is_dir()
    hopp_python = oppdatering and samme_python(kilde, mappe)
    filer = []
    for p in kilde.rglob("*"):
        deler = p.relative_to(kilde).parts
        if p.name in ("installer.py", "installer.html") or (oppdatering and "__pycache__" in deler):
            continue
        if not (hopp_python and deler[0] == "python") and p.is_file():
            filer.append(p)
    for d in {(mappe / f.relative_to(kilde)).parent for f in filer}:
        d.mkdir(parents=True, exist_ok=True)

    def en(f):
        kopier_fil(f, mappe / f.relative_to(kilde))
        return f

    with ThreadPoolExecutor(8) as pool:
        for i, f in enumerate(pool.map(en, filer)):
            if i % 40 == 0 or i == len(filer) - 1:
                fremdrift(i + 1, len(filer), str(f.relative_to(kilde)))
    return len(filer)


def installer(mappe: Path, valg: dict, fremdrift=lambda n, av, tekst: None):
    mappe = Path(mappe)
    # NABE has already closed when it started this update itself (it waited for the process): no need to look for
    # and stop programs in the folder, which takes a second or more.
    if mappe.exists() and not valg.get("ventet"):
        stopp_nabe_i(mappe)
    mappe.mkdir(parents=True, exist_ok=True)
    kopier_alt(KILDE, mappe, fremdrift)
    shutil.copy2(KILDE / "avinstaller.py", mappe / "avinstaller.py")

    pyw = mappe / "python" / "pythonw.exe"
    ikon = mappe / "nabe.ico"
    meny = skallmappe(0x02)          # Start-menyens Programmer
    skrivebord = skallmappe(0x10)    # the real desktop - often inside OneDrive
    laget = []
    nye_snarveier = 0
    def lag_snarvei(lnk, maal, args, beskrivelse):
        # By an update the shortcuts that are there stay as they are (they point at the same files).
        nonlocal nye_snarveier
        laget.append(lnk)
        if valg.get("ventet") and lnk.exists():
            return
        snarvei(lnk, maal, args, mappe, ikon, beskrivelse)
        nye_snarveier += 1
    if valg.get("meny", True):
        lag_snarvei(meny / "NABE.lnk", pyw, "-s nabe_app.py", "Not Another BACnet Explorer")
    if valg.get("skrivebord", True):
        lag_snarvei(skrivebord / "NABE.lnk", pyw, "-s nabe_app.py", "Not Another BACnet Explorer")
    if valg.get("nettleser", False):
        lag_snarvei(meny / "NABE i nettleser.lnk", mappe / "NABE i nettleser.bat", "",
                    "NABE i nettleseren din i stedet for eget vindu")

    # Tell Explorer the shortcuts are new, or the desktop and Start menu show a blank icon until the icon cache
    # is rebuilt (SHCNE_ASSOCCHANGED).
    try:
        import ctypes
        if nye_snarveier:
            ctypes.windll.shell32.SHChangeNotify(0x08000000, 0, None, None)
    except Exception:
        pass
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, AVINST_NOKKEL) as k:
        for navn, verdi in {
            "DisplayName": "NABE – Not Another BACnet Explorer",
            "DisplayVersion": versjon(),
            "Publisher": "Martin Lillebø",
            "DisplayIcon": str(ikon),
            "InstallLocation": str(mappe),
            "UninstallString": f'"{pyw}" -s "{mappe / "avinstaller.py"}"',
            "QuietUninstallString": f'"{pyw}" -s "{mappe / "avinstaller.py"}" --stille',
        }.items():
            winreg.SetValueEx(k, navn, 0, winreg.REG_SZ, verdi)
        winreg.SetValueEx(k, "NoModify", 0, winreg.REG_DWORD, 1)
        winreg.SetValueEx(k, "NoRepair", 0, winreg.REG_DWORD, 1)
        if not valg.get("ventet"):      # an update copies only what changed; the size from the install stands
            storrelse = sum(f.stat().st_size for f in mappe.rglob("*") if f.is_file()) // 1024
            winreg.SetValueEx(k, "EstimatedSize", 0, winreg.REG_DWORD, storrelse)
    # The local AI is fetched by NABE on its first start, with progress in Settings.
    if valg.get("ki"):
        data = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "NABE"
        data.mkdir(parents=True, exist_ok=True)
        (data / "ki.json").write_text(json.dumps({"valgt": True}), encoding="utf-8")
    (mappe / "snarveier.json").write_text(json.dumps([str(p) for p in laget]), encoding="utf-8")
    return mappe


class Api:
    def __init__(self):
        self.vindu = None

    def info(self):
        return {"versjon": versjon(), "mappe": str(STANDARD_MAPPE),
                "vilkar": (KILDE / "vilkar.txt").read_text(encoding="utf-8"),
                "finnes": (STANDARD_MAPPE / "server.py").exists()}

    def installer(self, mappe, valg):
        def fremdrift(n, av, tekst):
            self.vindu.evaluate_js(f"fremdrift({n}, {av}, {json.dumps(tekst)})")

        def jobb():
            try:
                installer(Path(mappe), valg, fremdrift)
                self.vindu.evaluate_js("ferdig()")
            except Exception as e:
                self.vindu.evaluate_js(f"feilet({json.dumps(str(e))})")
        threading.Thread(target=jobb, daemon=True).start()

    def start_nabe(self, mappe):
        m = Path(mappe)
        subprocess.Popen([str(m / "python" / "pythonw.exe"), "-s", "nabe_app.py"], cwd=m)

    def lukk(self):
        self.vindu.destroy()


def logg(tekst: str) -> None:
    """A line in %LOCALAPPDATA%\\NABE\\oppdatering.log, for the day an update goes wrong."""
    try:
        mappe = LOCAL / "NABE"
        mappe.mkdir(parents=True, exist_ok=True)
        with open(mappe / "oppdatering.log", "a", encoding="utf-8") as f:
            f.write(f"{__import__('time').strftime('%Y-%m-%d %H:%M:%S')}  {tekst}\n")
    except OSError:
        pass


def vent_paa_prosess(pid: int, maks_sek: int = 300) -> bool:
    """Wait until NABE has closed: no file of the old version is in use after that.
    True when it has closed (or was never running), False when it is still open."""
    import ctypes
    k = ctypes.windll.kernel32
    h = k.OpenProcess(0x00100000, False, int(pid))      # SYNCHRONIZE
    if not h:
        return True
    try:
        return k.WaitForSingleObject(h, int(maks_sek * 1000)) == 0     # WAIT_OBJECT_0
    finally:
        k.CloseHandle(h)


def fjern_blokkering(rot: Path) -> None:
    """Remove the Zone.Identifier mark from the program files under rot. Quiet when there is none."""
    for dp, _, filer in os.walk(rot):
        for f in filer:
            if f.lower().endswith((".dll", ".exe", ".pyd", ".py")):
                try:
                    os.remove(os.path.join(dp, f) + ":Zone.Identifier")
                except OSError:
                    pass


def start_nabe(mappe: Path) -> None:
    flagg = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
    subprocess.Popen([str(mappe / "python" / "pythonw.exe"), "-s", "nabe_app.py"], cwd=str(mappe),
                     creationflags=flagg, close_fds=True,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main():
    if "--stille" in sys.argv:
        mappe = STANDARD_MAPPE
        pid = None
        for a in sys.argv:
            if a.startswith("--mappe="):
                mappe = Path(a.split("=", 1)[1])
            elif a.startswith("--vent-pid="):
                pid = int(a.split("=", 1)[1])
        # Started by NABE's own update: wait for it to close first.
        if pid:
            logg(f"venter på at NABE (pid {pid}) lukkes")
            if not vent_paa_prosess(pid, 900):
                # Copying over a program that is still running would break it.
                logg("NABE ble ikke lukket innen 15 minutter. Oppdateringen er avbrutt og ingenting er endret.")
                return
            __import__("time").sleep(0.3)
        try:
            installer(mappe, {"ventet": bool(pid), "meny": True, "skrivebord": "--uten-skrivebord" not in sys.argv,
                              "nettleser": "--nettleser" in sys.argv})
            logg(f"installert {versjon()} i {mappe}")
        except Exception as e:
            logg(f"installasjonen feilet: {type(e).__name__}: {e}")
        if "--start" in sys.argv:
            start_nabe(mappe)
        return
    try:
        # Files taken out of a downloaded zip carry Windows' "from the internet" mark, and .NET then refuses to
        # load WebView2's DLL ("an attempt was made to load an assembly from a network location"). Take it off first.
        fjern_blokkering(KILDE)
        import webview
        api = Api()
        api.vindu = webview.create_window(
            "Installer NABE", html=(KILDE / "installer.html").read_text(encoding="utf-8"),
            js_api=api, width=640, height=600, resizable=False, background_color="#111113")
        def ikon():
            sys.path.insert(0, str(KILDE))
            from nabe_app import sett_ikon
            sett_ikon("Installer NABE", KILDE / "nabe.ico")
        api.vindu.events.shown += ikon
        webview.start(gui="edgechromium", private_mode=True)
    except Exception as e:
        # No window means no way to say what went wrong: pythonw has no console. Log it, say it in a
        # box that needs nothing from the machine, and offer the default install instead of nothing.
        logg(f"installasjonsvinduet kunne ikke åpnes: {type(e).__name__}: {e}")
        import ctypes
        svar = ctypes.windll.user32.MessageBoxW(
            0, "Installasjonsvinduet kunne ikke åpnes på denne maskinen (mangler Edge WebView2?).\n\n"
               f"Installer med standardvalg i {STANDARD_MAPPE}, med snarvei i startmenyen og på skrivebordet?\n"
               "Vilkårene ligger i filen vilkar.txt ved siden av.\n\n"
               "The installer window could not open on this machine (is Edge WebView2 missing?).\n"
               "Install with the default choices instead? Terms are in vilkar.txt next to this file.\n\n"
               f"({type(e).__name__}: {e})", "NABE", 0x24)        # Yes/No + question mark
        if svar == 6:
            try:
                installer(STANDARD_MAPPE, {"meny": True, "skrivebord": True, "nettleser": False})
                logg(f"installert {versjon()} i {STANDARD_MAPPE} (uten vindu)")
                start_nabe(STANDARD_MAPPE)
            except Exception as e2:
                logg(f"installasjonen feilet: {type(e2).__name__}: {e2}")
                ctypes.windll.user32.MessageBoxW(0, f"Installasjonen feilet: {e2}\n\nLogg: %LOCALAPPDATA%\\NABE\\oppdatering.log", "NABE", 0x10)


if __name__ == "__main__":
    main()
