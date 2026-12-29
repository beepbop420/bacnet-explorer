"""NABU: the drawing of a floor, read by itself.

The architect has written the number of every room in the room. That is all it takes to put the rooms where they are, so the
drawing is read instead of placed by hand. Out of a PDF come the words with their places, and the drawing anew without them:
the marks on the page say the numbers, and nobody has to clean the drawing first. A photograph or a scan has no words in it.
Those are read by what Windows itself has for it (Windows.Media.Ocr), on this PC. Nothing is sent anywhere and nothing is kept."""
from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

import nabu_pdf

MAKS_SIDER = 24
_TALL = re.compile(r"\d")


SKALA = 20                                                              # the numbers in the SVG are whole ones, twenty to a point


def _t(x: float) -> str:
    return str(int(x * SKALA + .5))


class _Svg:
    """What a PDF paints, as an SVG. No words: they are given apart."""

    def __init__(self) -> None:
        self.w = self.h = 0.0
        self.klippene: list[tuple] = [(0, "", False, (0.0, 0.0, 0.0, 0.0), True)]          # (the one outside it, path, even-odd, box, a plain rectangle)
        self.deler: list[list] = []                                                          # [key, [paths]]
        self.brukt: set[int] = set()
        self.antall = 0
        self.skannet = 0.0                                                                   # how much of the sheet is a picture
        self.skrevet: dict[tuple[int, int], list[tuple]] = {}                                # where there are words drawn as lines

    def ark(self, w: float, h: float, skrevet: list[list] = ()) -> None:
        self.w, self.h = w, h
        for x, y, hh, v, b, _ in skrevet:
            r = (x - hh, y - b, x, y) if v == 90 else (x, y - hh, x + b, y)
            r = (r[0] - .25 * hh, r[1] - .25 * hh, r[2] + .25 * hh, r[3] + .25 * hh)
            for i in range(int(r[0] // 40), int(r[2] // 40) + 1):
                for j in range(int(r[1] // 40), int(r[3] // 40) + 1):
                    self.skrevet.setdefault((i, j), []).append(r)
        self.klippene[0] = (0, "", False, (0.0, 0.0, w, h), True)

    @staticmethod
    def _boks(sti: list[tuple]) -> tuple[float, float, float, float]:
        x = [c for p in sti for c in p[1::2]]
        y = [c for p in sti for c in p[2::2]]
        return (min(x), min(y), max(x), max(y)) if x else (0.0, 0.0, 0.0, 0.0)

    @staticmethod
    def _d(sti: list[tuple]) -> str:
        return "".join([f"{p[0]}{int(p[1] * SKALA + .5)} {int(p[2] * SKALA + .5)}" if len(p) == 3 else p[0] + " ".join([str(int(c * SKALA + .5)) for c in p[1:]]) for p in sti])

    def klipp(self, mor: int, sti: list[tuple], partall: bool) -> int:
        if not sti:
            return mor
        b, m = self._boks(sti), self.klippene[mor][3]
        p = [q[1:] for q in sti if q[0] in "ML"]
        rekt = all(q[0] in "MLZ" for q in sti) and 4 <= len(p) <= 5 and all(abs(a[0] - c[0]) < .05 or abs(a[1] - c[1]) < .05 for a, c in zip(p, [*p[1:], p[0]]))
        if rekt and b[0] <= m[0] + .5 and b[1] <= m[1] + .5 and b[2] >= m[2] - .5 and b[3] >= m[3] - .5:
            return mor                                                                       # takes nothing away
        self.klippene.append((mor, self._d(sti), partall, (max(b[0], m[0]), max(b[1], m[1]), min(b[2], m[2]), min(b[3], m[3])), rekt and self.klippene[mor][4]))
        return len(self.klippene) - 1

    def _plass(self, b: tuple, k: int) -> int | None:
        """The clip a path needs: none when it is inside, and nothing to paint when it is outside."""
        c = self.klippene[k][3]
        if b[2] < c[0] - .5 or b[0] > c[2] + .5 or b[3] < c[1] - .5 or b[1] > c[3] + .5 or c[2] <= c[0] or c[3] <= c[1]:
            return None
        if self.klippene[k][4] and b[0] >= c[0] - .5 and b[1] >= c[1] - .5 and b[2] <= c[2] + .5 and b[3] <= c[3] + .5:
            return 0
        self.brukt.add(k)
        return k

    def mal(self, sti: list[tuple], fyll: str, strek: str, partall: bool, g: dict) -> None:
        if not fyll and not strek:
            return
        if self.skrevet:
            biter, naa = [], []
            for p in [*sti, ("M",)]:
                if p[0] == "M" and naa:
                    b = self._boks(naa)
                    if not any(b[0] >= r[0] and b[1] >= r[1] and b[2] <= r[2] and b[3] <= r[3] for r in self.skrevet.get((int(b[0] // 40), int(b[1] // 40)), ())):
                        biter += naa
                    naa = []
                naa.append(p)
            sti = biter
            if not sti:
                return
        k = self._plass(self._boks(sti), g["k"])
        if k is None:
            return
        m = g["m"]
        sk = abs(m[0] * m[3] - m[1] * m[2]) ** 0.5
        nokkel = (k, fyll, strek, max(1, int(g["w"] * sk * SKALA + .5)) if strek else 0, " ".join(_t(float(x) * sk) for x in g["da"].split()) if strek else "", partall, round(g["fa"], 2) if fyll else 1, round(g["sa"], 2) if strek else 1)
        self.antall += 1
        # What is see-through is laid on piece by piece, or two that cross would melt into one.
        if self.deler and self.deler[-1][0] == nokkel and nokkel[6] == nokkel[7] == 1 and not (fyll and partall):
            self.deler[-1][1].append(self._d(sti))
        else:
            self.deler.append([nokkel, [self._d(sti)]])

    def bilde(self, f: nabu_pdf.Fil, r, o: dict, g: dict) -> None:
        m = g["m"]
        b = self._boks([("M", *(c for x, y in ((0, 0), (1, 0), (1, 1), (0, 1)) for c in (x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5])))])
        c = self.klippene[g["k"]][3]
        areal = max(0.0, min(b[2], c[2]) - max(b[0], c[0])) * max(0.0, min(b[3], c[3]) - max(b[1], c[1]))
        self.skannet = max(self.skannet, areal / max(self.w * self.h, 1))

    def tekst(self) -> str:
        ut = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {_t(self.w)} {_t(self.h)}" width="{self.w:g}" height="{self.h:g}" fill="none" stroke-linecap="round" stroke-linejoin="round">']
        trengs, ko = set(), list(self.brukt)
        while ko:
            k = ko.pop()
            if k and k not in trengs:
                trengs.add(k)
                ko.append(self.klippene[k][0])
        if trengs:
            ut.append("<defs>" + "".join(f'<clipPath id="k{k}"{f""" clip-path="url(#k{mor})\"""" if mor else ""}><path d="{d}"{" clip-rule=\"evenodd\"" if p else ""}/></clipPath>'
                                         for k in sorted(trengs) for mor, d, p, _, _ in [self.klippene[k]]) + "</defs>")
        naa = 0
        for (k, fyll, strek, bredde, stipl, partall, fa, sa), d in self.deler:
            if k != naa:
                ut.append(("</g>" if naa else "") + (f'<g clip-path="url(#k{k})">' if k else ""))
                naa = k
            a = (f' fill="{fyll}"' + (' fill-rule="evenodd"' if partall else "") + (f' fill-opacity="{fa}"' if fa != 1 else "") if fyll else "") + \
                (f' stroke="{strek}" stroke-width="{bredde}"' + (f' stroke-dasharray="{stipl}"' if stipl else "") + (f' stroke-opacity="{sa}"' if sa != 1 else "") if strek else "")
            ut.append(f'<path{a} d="{"".join(d)}"/>')
        ut.append(("</g>" if naa else "") + "</svg>")
        return "".join(ut)


def ordene(tekst: list[list]) -> list[list]:
    """[middle x, middle y, length, height, turned, words]. A number written in two pieces, 3K2 and -14, is one word again."""
    l = sorted((t for t in tekst if t[5].strip()), key=lambda t: (t[3], round((t[1] if t[3] in (0, 180) else t[0]) / max(t[2] * .4, .1)), t[0] if t[3] in (0, 180) else -t[1] if t[3] == 90 else t[1]))
    ut: list[list] = []
    for t in l:
        t = list(t)
        if ut and ut[-1][3] == t[3] and abs(ut[-1][2] - t[2]) < .12 * t[2]:
            s = ut[-1]
            gap, skjev = (t[0] - s[0] - s[4], abs(t[1] - s[1])) if t[3] in (0, 180) else (s[1] - s[4] - t[1], abs(t[0] - s[0])) if t[3] == 90 else (t[1] - s[1] - s[4], abs(t[0] - s[0]))
            if skjev < .25 * t[2] and -.3 * t[2] < gap < .55 * t[2]:
                s[5] += ("" if gap < .22 * t[2] or t[5][:1] in "-._/" or s[5][-1:] in "-._/" else " ") + t[5]
                s[4] += gap + t[4]
                continue
        ut.append(t)
    r = lambda *x: [round(float(q), 2) for q in x]
    return [[*(r(x + b / 2, y - .36 * h, b, h) if v in (0, 180) else r(x - .36 * h, y - b / 2, b, h) if v == 90 else r(x + .36 * h, y + b / 2, b, h)), v, re.sub(r"\s+", " ", s).strip()[:80]] for x, y, h, v, b, s in ut]


# --------------------------------------------------------------------------- the PDF
_SIST: dict = {}


def pdf(data: bytes, nr: int = 0) -> dict:
    """One sheet: {sider, nr, w, h, ord, svg} or, where the sheet is a photograph, {…, bilde: PNG as base64, ord}."""
    if len(data) > 80_000_000:
        raise ValueError("stor")
    n = hashlib.sha1(data).hexdigest()
    s, d = _Svg(), None
    try:
        if _SIST.get("n") != n:
            _SIST.clear()
            _SIST.update(n=n, f=nabu_pdf.Fil(data))
        d = nabu_pdf.side(_SIST["f"], nr, s)
    except ValueError as e:
        if str(e) not in ("kryptert", "laast"):                   # open to look at, but not to take the text out of: Windows shows it, and it is read as a picture
            raise
    ut = {"sider": min(d["sider"], MAKS_SIDER) if d else 1, "nr": nr, "w": d["w"] if d else 0, "h": d["h"] if d else 0, "ord": ordene(d["tekst"]) if d else []}
    if s.antall < 12 or (s.skannet > .4 and s.antall < 4000):                      # a photograph, or something this reader does not see
        r = windows([(".pdf", data)], nr)
        if r and r[0].get("bilde"):
            return dict(ut, bilde=r[0]["bilde"], lest="tekst" if any(_TALL.search(o[5]) for o in ut["ord"]) else "")          # w and h stay the sheet's, and so do the places
        if s.antall < 12:
            raise ValueError("kryptert" if not d else "tom")
    return dict(ut, svg=s.tekst(), lest="tekst" if any(_TALL.search(o[5]) for o in ut["ord"]) else "")


def ruter(data: bytes) -> dict:
    """{ord, kan}: what stands in a picture. The page has cut it into squares, turned so that the words in each stand upright, and says
    where each comes from: four bytes with the length of the list, the list [{n: bytes, v: turned, x, y, s: scale, w, h: the whole sheet}], the squares."""
    n = int.from_bytes(data[:4], "big")
    liste = json.loads(data[4:4 + n])
    if not isinstance(liste, list) or not 0 < len(liste) <= 90:
        raise ValueError("bilde")
    i, filer = 4 + n, []
    for r in liste:
        filer.append((".png" if data[i:i + 4] == b"\x89PNG" else ".jpg", data[i:i + int(r["n"])]))
        i += int(r["n"])
    svar = windows(filer)
    alle: list[list] = []
    for nr, (r, l) in enumerate(zip(liste, svar)):
        k, v = float(r["s"]), int(r["v"])
        for x, y, b, h, linje, o in l["ord"]:
            mx, my = x + float(r["x"]), y + float(r["y"])
            sx, sy = (mx, my) if v == 0 else (my, float(r["h"]) * k - mx) if v == 90 else (float(r["w"]) * k - my, mx)
            alle.append([sx / k, sy / k, b / k, h / k, v, (nr, linje), o])
    return {"ord": _en_gang(_linjene(alle)), "kan": bool(svar)}


# --------------------------------------------------------------------------- what Windows has
_PS = r"""$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
[void][Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$alle = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$medSvar = ($alle | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
$utenSvar = ($alle | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
function Oppgave($o, $slag) { $medSvar.MakeGenericMethod($slag).Invoke($null, @($o)) }
function Vent($o, $slag) { $t = Oppgave $o $slag; [void]$t.Wait(-1); $t.Result }
$utf = New-Object Text.UTF8Encoding $false; $inv = [Globalization.CultureInfo]::InvariantCulture
$filer = @(Get-ChildItem -LiteralPath $Mappe -File | Sort-Object Name)
foreach ($fil in $filer | Where-Object { $_.Extension -eq '.pdf' }) {
  $dok = Vent ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync((Vent ([Windows.Storage.StorageFile]::GetFileFromPathAsync($fil.FullName)) ([Windows.Storage.StorageFile])))) ([Windows.Data.Pdf.PdfDocument])
  $ark = $dok.GetPage($Side); $s = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream; $valg = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  if ($ark.Size.Width -ge $ark.Size.Height) { $valg.DestinationWidth = 6000 } else { $valg.DestinationHeight = 6000 }
  $t = $utenSvar.Invoke($null, @($ark.RenderToStreamAsync($s, $valg))); [void]$t.Wait(-1); $s.Seek(0)
  $n = [IO.File]::Create("$($fil.FullName).png"); [IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($s).CopyTo($n); $n.Close()
}
$bilder = @($filer | Where-Object { $_.Extension -in '.png', '.jpg' }); if (-not $bilder.Count) { exit 0 }
$sprak = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | Select-Object -First 1; if (-not $sprak) { exit 0 }
$lesere = @(1..([Math]::Min(8, $bilder.Count)) | ForEach-Object { $l = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages(); if (-not $l) { $l = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($sprak) }; $l })
for ($i = 0; $i -lt $bilder.Count; $i += 8) {                       # a reader takes one picture at a time, so there are eight of them
  $hvem = 0
  $gang = foreach ($fil in $bilder[$i..([Math]::Min($i + 7, $bilder.Count - 1))]) {
    $s = Vent ((Vent ([Windows.Storage.StorageFile]::GetFileFromPathAsync($fil.FullName)) ([Windows.Storage.StorageFile])).OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $b = Vent ((Vent ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])).GetSoftwareBitmapAsync('Bgra8', 'Premultiplied')) ([Windows.Graphics.Imaging.SoftwareBitmap])
    [pscustomobject]@{ fil = $fil.FullName; b = $b; t = (Oppgave ($lesere[$hvem++].RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult])) }
  }
  foreach ($g in $gang) {
    [void]$g.t.Wait(-1); $linjer = New-Object System.Collections.Generic.List[string]; $nr = 0
    # The boxes are where the words stand once Windows has straightened the picture. They are turned back round the middle of it.
    $v = [double]$g.t.Result.TextAngle * [Math]::PI / 180; $co = [Math]::Cos($v); $si = [Math]::Sin($v); $mx = $g.b.PixelWidth / 2; $my = $g.b.PixelHeight / 2
    foreach ($l in $g.t.Result.Lines) { $nr++; foreach ($o in $l.Words) { $q = $o.BoundingRect; $x = $q.X + $q.Width / 2 - $mx; $y = $q.Y + $q.Height / 2 - $my
      $linjer.Add([string]::Format($inv, '{0:0.0};{1:0.0};{2:0.0};{3:0.0};{4};{5}', $mx + $x * $co - $y * $si, $my + $x * $si + $y * $co, $q.Width, $q.Height, $nr, $o.Text)) } }
    [IO.File]::WriteAllLines("$($g.fil).ord", $linjer, $utf); $g.b.Dispose()
  }
}
"""


def windows(filer: list[tuple[str, bytes]], side: int = 0) -> list[dict]:
    """[{bilde}] of a PDF drawn, [{ord: [middle x, middle y, length, height, line, word]}] of each picture read. An empty list where Windows can not."""
    if os.name != "nt":
        return []
    with tempfile.TemporaryDirectory(prefix="nabu_plan_") as m:
        sti = [Path(m) / f"{i:03d}{Path('x' + navn).suffix.lower()}" for i, (navn, _) in enumerate(filer)]
        for p, (_, data) in zip(sti, filer):
            p.write_bytes(data)
        # As a command and not as a file: where the company has turned script files off, this still runs.
        kode = base64.b64encode(("$Mappe = '" + m.replace("'", "''") + f"'; $Side = {int(side)}\n" + _PS).encode("utf-16-le")).decode()
        try:
            subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-EncodedCommand", kode],
                           capture_output=True, timeout=90, stdin=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except (OSError, subprocess.SubprocessError):
            return []
        ut = []
        for p in sti:
            o, b = Path(str(p) + ".ord"), Path(str(p) + ".png")
            if b.is_file():
                ut.append({"bilde": base64.b64encode(b.read_bytes()).decode()})
            elif o.is_file():
                ut.append({"ord": [[*(float(x) for x in q[:4]), int(q[4]), q[5]] for r in o.read_text("utf-8").splitlines() if len(q := r.split(";", 5)) == 6]})
            else:
                return []
        return ut


def _linjene(l: list[list]) -> list[list]:
    """Word by word, with the number of the line -> what stands together said together: 204 KONTOR. A wide gap is another room."""
    ut: list[list] = []
    linje = None
    for x, y, b, h, v, nr, o in l:
        langs, tvers = (x, y) if v == 0 else (-y, x) if v == 90 else (y, -x)
        s = ut[-1] if ut and linje == nr else None
        if s and -.4 * h < (langs - b / 2) - s[6] < .9 * max(h, s[3]) and abs(tvers - s[7]) < .4 * max(h, s[3]):
            fra = s[8]
            s[6], s[3], s[5] = langs + b / 2, max(s[3], h), s[5] + " " + o
            s[2] = s[6] - fra
            midt = (fra + s[6]) / 2
            s[0], s[1] = (midt, s[1]) if v == 0 else (s[0], -midt) if v == 90 else (s[0], midt)
        else:
            ut.append([x, y, b, h, v, o, langs + b / 2, tvers, langs - b / 2])
        linje = nr
    return [[round(q, 1) for q in s[:4]] + s[4:6] for s in ut]


def _en_gang(l: list[list]) -> list[list]:
    """The tiles overlap, and every sheet is read three ways: the same place is only said once, by the reading that makes sense.
    Text read upside down comes out as letters and digits mixed, q4hs17 and R2ENok5, and so does text read lying down."""
    def verdt(s: str) -> float:
        return sum(len(d) if re.fullmatch(r"\d+|[A-ZÆØÅ]+|[A-ZÆØÅ]?[a-zæøå]+|[A-ZÆØÅ]{0,2}\d{2,5}[A-Z]?|\d[A-ZÆØÅ]\d", d) else -.5 * len(d) for d in re.split(r"[^\wÆØÅæøå]+", s) if d)

    vei: dict[int, float] = {}
    for o in l:
        vei[o[4]] = vei.get(o[4], 0.0) + verdt(o[5])
    ut: list[list] = []
    for o in sorted(l, key=lambda o: (-verdt(o[5]), -vei[o[4]])):
        lx, ly = (o[2], o[3]) if not o[4] else (o[3], o[2])
        if not any(abs(o[0] - q[0]) < (lx + (q[2] if not q[4] else q[3])) * .42 and abs(o[1] - q[1]) < (ly + (q[3] if not q[4] else q[2])) * .42 for q in ut):
            ut.append(o)
    return ut


if __name__ == "__main__":                                                  # python nabu_plan.py file.pdf [sheet] : what is read
    import sys
    r = pdf(Path(sys.argv[1]).read_bytes(), int(sys.argv[2]) if len(sys.argv) > 2 else 0)
    print(json.dumps({**{k: v for k, v in r.items() if k not in ("svg", "bilde", "ord")}, "svg": len(r.get("svg", "")), "ord": len(r["ord"])}))
