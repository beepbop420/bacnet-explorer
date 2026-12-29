"""Where NABU finds its templates.

Two places, and nothing of either is shipped with the program:

* the Niagara module that holds the standard pictures, read straight from the Niagara installation on this PC
  (C:/Niagara/<version>/modules). Its name and its files are read at run time, never written into the code.
* the user's own templates: the folder nabu_maler next to the program, and nabu_maler in NABE's data folder.
  Tables such as technical signals, the damper list and the room table come from there.

Everything is read once and kept for the session.
"""
from __future__ import annotations

import functools
import glob
import os
import re
import zipfile
from pathlib import Path

HER = Path(__file__).parent
TC2 = "px/beckhoff/TC2"            # where the module keeps its standard pictures and includes


def data_dir() -> Path:
    return Path(os.environ.get("NABE_DATA") or HER)


def mal_mapper() -> list[Path]:
    """The user's template folders that exist, the program's own first."""
    ut: list[Path] = []
    for p in (HER / "nabu_maler", data_dir() / "nabu_maler"):
        try:
            if p.is_dir() and all(p.resolve() != q.resolve() for q in ut):
                ut.append(p)
        except OSError:
            pass
    return ut


def mal(navn: str) -> str | None:
    """A template by file name: straight in a template folder, or in std/ under it."""
    for m in mal_mapper():
        for f in (m / navn, m / "std" / navn):
            if f.is_file():
                try:
                    return f.read_text(encoding="utf-8")
                except (OSError, UnicodeDecodeError):
                    pass
    return None


def _niagara_rotter() -> list[str]:
    rot = [os.environ.get("NABE_NIAGARA") or ""]
    rot += glob.glob("C:/Niagara/*") + glob.glob("C:/Program Files/Niagara*/*") + glob.glob("C:/Program Files/*Niagara*")
    return [r for r in rot if r and os.path.isdir(os.path.join(r, "modules"))]


@functools.lru_cache(maxsize=1)
def _jarer() -> tuple[tuple[str, str], ...]:
    """(path, module name) of the jars holding standard pictures, newest installation first."""
    funn: list[tuple[float, str, str]] = []
    for r in _niagara_rotter():
        for j in glob.glob(os.path.join(r, "modules", "*.jar")):
            b = os.path.basename(j)
            if "files" not in b.lower() or os.path.getsize(j) > 60_000_000:
                continue
            try:
                with zipfile.ZipFile(j) as z:
                    if any(n.startswith(TC2 + "/view/templates/") for n in z.namelist()):
                        funn.append((os.path.getmtime(j), j, b.split("-")[0]))
            except (OSError, zipfile.BadZipFile):
                continue
    funn.sort(reverse=True)
    return tuple((j, n) for _, j, n in funn)


@functools.lru_cache(maxsize=1)
def _importjar() -> str | None:
    """The jar of the import tool, for its alarm folder template."""
    for r in _niagara_rotter():
        for j in sorted(glob.glob(os.path.join(r, "modules", "*-rt.jar")), key=os.path.getmtime, reverse=True):
            try:
                with zipfile.ZipFile(j) as z:
                    if "rc/templates/AlarmFolder.bog" in z.namelist():
                        return j
            except (OSError, zipfile.BadZipFile):
                continue
    return None


def har_modul() -> bool:
    return bool(_jarer())


def modulnavn() -> str:
    """The module's name as stations know it (module://<name>/...). Read from the installation, else from the
    template folder (modulnavn.txt), else a placeholder the report warns about."""
    if _jarer():
        return _jarer()[0][1]
    for m in mal_mapper():
        f = m / "modulnavn.txt"
        if f.is_file():
            n = f.read_text(encoding="utf-8").strip()
            if re.fullmatch(r"[A-Za-z][\w]*", n):
                return n
    return "modul"


@functools.lru_cache(maxsize=256)
def modul_fil(sti: str) -> str | None:
    """A file from the module by its path inside it (px/...), as text."""
    for j, _ in _jarer():
        try:
            with zipfile.ZipFile(j) as z:
                if sti in z.namelist():
                    return z.read(sti).decode("utf-8", "replace")
        except (OSError, zipfile.BadZipFile):
            continue
    return None


@functools.lru_cache(maxsize=512)
def modul_bytes(sti: str) -> bytes | None:
    """A file from the module by its path inside it, as bytes (pictures)."""
    for j, _ in _jarer():
        try:
            with zipfile.ZipFile(j) as z:
                if sti in z.namelist():
                    return z.read(sti)
        except (OSError, zipfile.BadZipFile):
            continue
    return None


@functools.lru_cache(maxsize=1)
def modul_filer() -> tuple[str, ...]:
    ut: set[str] = set()
    for j, _ in _jarer():
        try:
            with zipfile.ZipFile(j) as z:
                ut.update(n for n in z.namelist() if not n.endswith("/"))
        except (OSError, zipfile.BadZipFile):
            continue
    return tuple(sorted(ut))


@functools.lru_cache(maxsize=1)
def px_prefiks() -> str:
    """The module's own folder of older includes (px/<prefix>/include/coil/...), found in the module, else the
    template folder's modul_prefiks.txt."""
    i_modul = [m.group(1) for n in modul_filer() if (m := re.match(r"px/([^/]+)/include/coil/water_heat_3v\.px$", n))]
    for m in mal_mapper():
        f = m / "modul_prefiks.txt"
        if f.is_file():
            valgt = f.read_text(encoding="utf-8").strip()
            if valgt and (not i_modul or valgt in i_modul):
                return valgt
    return i_modul[0] if i_modul else "modul"


def importmal(navn: str) -> bytes | None:
    """A template from the import tool (rc/templates/<name>), as bytes."""
    j = _importjar()
    if not j:
        return None
    try:
        with zipfile.ZipFile(j) as z:
            return z.read("rc/templates/" + navn)
    except (OSError, KeyError, zipfile.BadZipFile):
        return None


def bibliotek() -> list[Path]:
    """Every folder NABU may take pages from: the template folders, and the folders they list in kilder.txt (one
    path per line), such as a folder of earlier plants."""
    ut = list(mal_mapper())
    for m in mal_mapper():
        f = m / "kilder.txt"
        if not f.is_file():
            continue
        for linje in f.read_text(encoding="utf-8").splitlines():
            linje = linje.strip().strip('"')
            if linje and not linje.startswith("#"):
                p = Path(os.path.expandvars(os.path.expanduser(linje)))
                if p.is_dir() and all(p.resolve() != q.resolve() for q in ut):
                    ut.append(p)
    return ut


_SIDE = re.compile(r"(^|[/_ ])(3[1-7]\d)[_.]\d{2,3}[^/]*\.px$|ventilasjon[^/]*\.px$|energisentral[^/]*\.px$|^std/vent\.px$", re.I)
_BORT = re.compile(r"(^|/)(old|backup|include|includes|inc|bak)(/|$)|_kopi|_old|\.bak", re.I)


@functools.lru_cache(maxsize=4)
def _sider(nokkel: tuple) -> tuple[tuple[str, str], ...]:
    ut: list[tuple[str, str]] = []
    sett: set[tuple[int, str]] = set()
    for m in map(Path, nokkel):
        for f in m.rglob("*.px"):
            rel = f.relative_to(m).as_posix()
            if not _SIDE.search(rel) or _BORT.search(rel):
                continue
            try:
                st = f.stat()
            except OSError:
                continue
            if st.st_size < 3000 or st.st_size > 400_000:
                continue
            k = (st.st_size, f.name.lower())
            if k in sett:            # the same page kept in two places
                continue
            sett.add(k)
            ut.append((rel, str(f)))
    return tuple(ut)


def egne_sider() -> list[tuple[str, str]]:
    """(name, path) of the system pages in the library: files named after a system (360_001.px, 320.010.px) or a
    kind of page (Ventilasjon..., Energisentral...). Old copies and includes are left out."""
    return list(_sider(tuple(str(p) for p in bibliotek())))
