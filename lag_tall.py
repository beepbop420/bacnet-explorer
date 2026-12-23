"""
Lager tallene i js/nabe-skrift.js på nytt.

Lexend har ikke tall som er like brede. En verdi som går fra 21,1 til 21,4 flyttet derfor alt som sto etter den, og kolonnene
i tabellen sto ikke rett under hverandre. «NABE Tall» er de samme sifrene fra Lexend, hver midtstilt i en like bred rute, i de
fire vektene appen bruker. Alt annet enn 0 til 9 kommer fra Lexend selv.

Bruk (trenger fonttools og brotli, som NABE ellers ikke har bruk for):
    venv/Scripts/python.exe -m pip install fonttools brotli
    venv/Scripts/python.exe lag_tall.py

Lexend er under SIL Open Font License 1.1, og det er tallene også.
"""
import base64
import io
import re
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

FIL = Path(__file__).parent / "js" / "nabe-skrift.js"
SIFRE = "0123456789"


def vekt(raa: bytes, w: int) -> str:
    f = instancer.instantiateVariableFont(TTFont(io.BytesIO(raa)), {"wght": w}, inplace=False)
    navn, bredde, form = f.getBestCmap(), f["hmtx"], f["glyf"]
    alle = sorted(bredde[navn[ord(c)]][0] for c in SIFRE)
    rute = round(alle[-2] * 0.985 / 2) * 2           # litt trangere enn det nest bredeste sifferet, så 1-tallet ikke svever
    for c in SIFRE:
        n = navn[ord(c)]
        form[n].coordinates.translate((round((rute - bredde[n][0]) / 2), 0))
        form[n].recalcBounds(form)
        bredde[n] = (rute, form[n].xMin)
    valg = subset.Options(layout_features=[], name_IDs=[1, 2, 4, 6], hinting=False, notdef_outline=False,
                          drop_tables=["GPOS", "GSUB", "GDEF", "STAT", "DSIG", "prep", "gasp", "fpgm", "cvt "])
    s = subset.Subsetter(valg)
    s.populate(unicodes=[ord(c) for c in SIFRE])
    s.subset(f)
    for x in f["name"].names:
        x.string = {1: "NABE Tall", 2: "Regular", 4: f"NABE Tall {w}", 6: f"NABETall-{w}"}.get(x.nameID, "NABE Tall")
    f.flavor = "woff2"
    ut = io.BytesIO()
    f.save(ut)
    return base64.b64encode(ut.getvalue()).decode()


def main() -> None:
    js = FIL.read_text(encoding="utf-8")
    raa = base64.b64decode(re.search(r"new FontFace\('Lexend', 'url\(data:font/woff2;base64,([A-Za-z0-9+/=]+)\)'", js).group(1))
    for w in (400, 500, 600, 700):
        js, n = re.subn(rf"(\n\s*{w}: ')[A-Za-z0-9+/=]+(')", lambda m, d=vekt(raa, w): m.group(1) + d + m.group(2), js)
        if n != 1:
            raise SystemExit(f"Fant ikke vekt {w} i {FIL.name}")
        print(w, "ok")
    FIL.write_text(js, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
