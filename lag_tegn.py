"""
Lager tegnene i js/nabe-skrift.js på nytt: kryss, hake, piler, stifta og resten av det en skrift ellers låner av Windows.

Lexend har bokstaver og tall, men ikke disse. De kom fra Segoe UI Symbol, Segoe UI Emoji eller hva PC-en nå hadde, i hver sin
tykkelse og på hver sin høyde. Her er de tegnet i samme rute (24 x 24) og med samme strek og runde ender som ikonene i appen,
så et tegn i en setning og et ikon på en knapp er fra samme hånd. De ligger i skrifta «NABE Tall», sammen med sifrene.

«Fest» er en stift: den ligger skrått til du trykker, og står rett ned når den sitter. Tegnet er det samme som før (U+2606 og
U+2605), så teksten rundt trenger ikke endres.

Bruk (trenger fonttools og brotli, som NABE ellers ikke har bruk for):
    venv/Scripts/python.exe -m pip install fonttools brotli
    venv/Scripts/python.exe lag_tegn.py
"""
import base64
import io
import math
import re
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import flagOverlapSimple
from fontTools.varLib import instancer

FIL = Path(__file__).parent / "js" / "nabe-skrift.js"
RUTE = 54            # enheter i skrifta for hvert trinn i ruta på 24: et kryss blir så stort som en liten bokstav
MIDT = 356           # høyden midt i ruta ligger på, midt mellom små og store bokstaver
STREK = 1.75
LUFT = 1.5           # på hver side

# d = strek (samme skrivemåte som i et ikon), f = fylt flate med runde hjørner, p = runde prikker (x, y, radius)
TEGN = {
    "\u2715": {"d": "M6.8 6.8l10.4 10.4M17.2 6.8L6.8 17.2"},
    "\u2713": {"d": "M5.4 12.8l4.4 4.2 8.8-9.8"},
    "\u2192": {"d": "M4.5 12h15M13.6 6.1l5.9 5.9-5.9 5.9"},
    "\u2190": {"d": "M19.5 12h-15M10.4 6.1L4.5 12l5.9 5.9"},
    "\u2191": {"d": "M12 19.5v-15M6.1 10.4L12 4.5l5.9 5.9"},
    "\u2193": {"d": "M12 4.5v15M6.1 13.6l5.9 5.9 5.9-5.9"},
    "\u21b5": {"d": "M18.5 6v7H5.5M10 8.500L5.500 13l4.500 4.500"},
    "\u2303": {"d": "M6.800 14.500l5.200-5 5.200 5"},
    "\u2304": {"d": "M6.800 9.500l5.200 5 5.200-5"},
    "\u27f3": {"d": "M19.500 12a7.500 7.500 0 1 1-2.300-5.400M17.500 3v4h-4"},
    "\u27f2": {"d": "M4.500 12a7.500 7.500 0 1 0 2.300-5.400M6.500 3v4h4"},
    "\u21ba": {"d": "M4.500 12a7.500 7.500 0 1 0 2.300-5.400M6.500 3v4h4"},
    "\u22ef": {"p": [(5.5, 12, 1.35), (12, 12, 1.35), (18.5, 12, 1.35)]},
    "\u283f": {"p": [(x, y, 1.3) for x in (9, 15) for y in (6, 12, 18)]},
    "\u25b2": {"f": "M12 7.200L17.600 16.600H6.400z"},
    "\u25bc": {"f": "M12 16.800L6.400 7.400H17.600z"},
    "\u25c6": {"f": "M12 6.200L17.800 12 12 17.800 6.200 12z"},
    "\u25a0": {"f": "M7.500 7.500H16.500V16.500H7.500z"},
    "\u25cf": {"p": [(12, 12, 5.6)]},
    "\u2248": {"d": "M5.500 9.900c1.700-2.200 3.900-2.200 6.500-.6s4.800 1.600 6.500-.6M5.500 15.500c1.700-2.200 3.900-2.200 6.500-.6s4.800 1.600 6.500-.6"},
    "\u2265": {"d": "M6.500 5.500l11 4.700-11 4.700M6.500 19h11"},
    "\u270e": {"d": "M5 19l1.100-4.300L15.900 4.900a1.900 1.900 0 0 1 2.700 0l.5.5a1.900 1.900 0 0 1 0 2.700L9.300 17.900 5 19"},
    "\u266a": {"p": [(9.2, 17.4, 2.7)], "d": "M11.100 17V5.500c.8 3 5.200 3 4.800 6.800"},
    # stifta: ligger skrått når ingenting er festet, og er trykt rett ned når det er det
    "\u2606": {"d": "M9.600 4.600h4.800M10.400 4.600l-.5 5.600-2.600 3.200h9.400l-2.600-3.200-.5-5.600M12 13.400v6.200", "vri": 40},
    "\u2605": {"d": "M9.600 4.600h4.800M10.400 4.600l-.5 5.600-2.600 3.200h9.400l-2.600-3.200-.5-5.600M12 13.400v6.200", "f": "M10.400 4.600h3.200l.5 5.600 2.600 3.200H7.300l2.600-3.200z"},
}


def les(d: str) -> list:
    """Stien som linjer av punkter. Buer og kurver deles opp, og hver linje vet om den er lukket."""
    ut, naa, t = [], None, re.findall(r"[MmLlHhVvAaCcSsZz]|-?(?:\d+\.\d*|\.\d+|\d+)", d)
    i, x, y, k, sist = 0, 0.0, 0.0, "", None
    def tall(n):
        nonlocal i
        r = [float(v) for v in t[i:i + n]]
        i += n
        return r
    while i < len(t):
        if t[i].isalpha():
            k = t[i]
            i += 1
        rel = k.islower()
        K = k.upper()
        if K == "M":
            a, b = tall(2)
            x, y = (x + a, y + b) if rel else (a, b)
            naa = [(x, y)]
            ut.append([naa, False])
            k = "l" if rel else "L"
        elif K == "Z":
            ut[-1][1] = True
            x, y = naa[0]
        elif K in "LHV":
            if K == "L":
                a, b = tall(2)
                x, y = (x + a, y + b) if rel else (a, b)
            elif K == "H":
                a, = tall(1)
                x = x + a if rel else a
            else:
                a, = tall(1)
                y = y + a if rel else a
            naa.append((x, y))
        elif K in "CS":
            v = tall(6 if K == "C" else 4)
            p = [(x + a, y + b) if rel else (a, b) for a, b in zip(v[::2], v[1::2])]
            if K == "S":
                p.insert(0, (2 * x - sist[0], 2 * y - sist[1]) if sist else (x, y))
            for j in range(1, 13):
                s = j / 12
                naa.append(tuple((1 - s) ** 3 * q0 + 3 * (1 - s) ** 2 * s * q1 + 3 * (1 - s) * s * s * q2 + s ** 3 * q3 for q0, q1, q2, q3 in zip((x, y), *p)))
            sist, (x, y) = p[1], p[2]
            continue
        elif K == "A":
            r, _, _, stor, vei, a, b = tall(7)
            x2, y2 = (x + a, y + b) if rel else (a, b)
            dx, dy = x2 - x, y2 - y
            q = math.hypot(dx, dy)
            r = max(r, q / 2)
            h = math.sqrt(max(0, r * r - q * q / 4)) * (1 if stor == vei else -1)
            cx, cy = (x + x2) / 2 + h * dy / q, (y + y2) / 2 - h * dx / q
            v1, v2 = math.atan2(y - cy, x - cx), math.atan2(y2 - cy, x2 - cx)
            if vei and v2 < v1:
                v2 += 2 * math.pi
            if not vei and v2 > v1:
                v2 -= 2 * math.pi
            n = max(2, round(abs(v2 - v1) / math.radians(9)))
            naa += [(cx + r * math.cos(v1 + (v2 - v1) * j / n), cy + r * math.sin(v1 + (v2 - v1) * j / n)) for j in range(1, n + 1)]
            x, y = x2, y2
        sist = None
    return ut


def bue(cx, cy, r, v1, v2):
    """En rund bue som kvadratiske kurver: (kontroll, ende) for hver åttedel."""
    n = max(1, math.ceil(abs(v2 - v1) / (math.pi / 4) - 1e-9))
    s = (v2 - v1) / n
    return [((cx + r / math.cos(s / 2) * math.cos(v1 + s * (j + .5)), cy + r / math.cos(s / 2) * math.sin(v1 + s * (j + .5))),
             (cx + r * math.cos(v1 + s * (j + 1)), cy + r * math.sin(v1 + s * (j + 1)))) for j in range(n)]


def strek(linje, r):
    """Omrisset av en myk strek med runde ender, som én form."""
    v = [math.atan2(b[1] - a[1], b[0] - a[0]) for a, b in zip(linje, linje[1:])]
    def side(pkt, vink, sg):
        l = [(pkt[0][0] + r * math.cos(vink[0] + sg), pkt[0][1] + r * math.sin(vink[0] + sg))]
        for j in range(1, len(pkt) - 1):
            m = (vink[j - 1] + vink[j]) / 2 if abs(vink[j] - vink[j - 1]) < math.pi else (vink[j - 1] + vink[j]) / 2 + math.pi
            l.append((pkt[j][0] + r * math.cos(m + sg), pkt[j][1] + r * math.sin(m + sg)))
        l.append((pkt[-1][0] + r * math.cos(vink[-1] + sg), pkt[-1][1] + r * math.sin(vink[-1] + sg)))
        return l
    h = math.pi / 2
    a, b = side(linje, v, -h), side(linje, v, h)
    return a, bue(*linje[-1], r, v[-1] - h, v[-1] + h), b[::-1], bue(*linje[0], r, v[0] + h, v[0] + 3 * h)


def form(t: dict):
    """Alle formene i et tegn, i ruta på 24 med y nedover. Hver er ('sti', start, [(None | kontroll, ende)])."""
    vri = math.radians(t.get("vri", 0))
    def snu(p):
        x, y = p[0] - 12, p[1] - 12
        return 12 + x * math.cos(vri) - y * math.sin(vri), 12 + x * math.sin(vri) + y * math.cos(vri)
    r, ut = STREK / 2, []
    for linje, lukket in les(t.get("d", "")):
        linje = [snu(p) for p in linje]
        if lukket:
            linje.append(linje[0])
        # en skarp knekk deler streken i to, med en rund ende i hver: da blir hjørnet rundt
        del_ = [linje[0]]
        for j in range(1, len(linje)):
            del_.append(linje[j])
            if j + 1 < len(linje):
                a1 = math.atan2(linje[j][1] - linje[j - 1][1], linje[j][0] - linje[j - 1][0])
                a2 = math.atan2(linje[j + 1][1] - linje[j][1], linje[j + 1][0] - linje[j][0])
                if abs((a2 - a1 + math.pi) % (2 * math.pi) - math.pi) > math.radians(24):
                    ut.append(strek(del_, r))
                    del_ = [linje[j]]
        ut.append(strek(del_, r))
    former = [(a[0], [(None, p) for p in a[1:]] + e1 + [(None, p) for p in b] + e2) for a, e1, b, e2 in ut]
    for flate, _ in les(t.get("f", "")):
        flate = [snu(p) for p in flate]
        former.append((flate[0], [(None, p) for p in flate[1:]]))
        if "d" not in t:                                # runde hjørner rundt en flate som står alene
            for a, b in zip(flate, flate[1:] + flate[:1]):
                k1, e1, k2, e2 = strek([a, b], 1.15)
                former.append((k1[0], [(None, p) for p in k1[1:]] + e1 + [(None, p) for p in k2] + e2))
    for x, y, rr in t.get("p", []):
        former.append(((x + rr, y), bue(x, y, rr, 0, 2 * math.pi)))
    return former


def snudd(start, resten):
    """Den samme formen den andre veien rundt."""
    p = [start] + [e for _, e in resten]
    return p[-1], [(resten[j][0], p[j]) for j in range(len(resten) - 1, -1, -1)]


def areal(start, resten):
    p = [start] + [e for _, e in resten]
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1]))


def main() -> None:
    js = FIL.read_text(encoding="utf-8")
    lex = instancer.instantiateVariableFont(TTFont(io.BytesIO(base64.b64decode(re.search(r"new FontFace\('Lexend', 'url\(data:font/woff2;base64,([A-Za-z0-9+/=]+)\)'", js).group(1)))), {"wght": 480}, inplace=False)
    glyfer, bredder, kart = {".notdef": TTGlyphPen(None).glyph()}, {".notdef": (500, 0)}, {}
    for tegn, t in TEGN.items():
        former, navn = form(t), f"u{ord(tegn):04X}"
        # Alle formene samme vei rundt, så det som ligger oppå hverandre blir én flate
        former = [(s, r) if areal(s, r) > 0 else snudd(s, r) for s, r in former]
        xs = [p[0] for s, r in former for p in [s] + [e for _, e in r]]
        dx = LUFT - min(xs)
        pen = TTGlyphPen(None)
        om = lambda p: (round((p[0] + dx) * RUTE), round(MIDT + (12 - p[1]) * RUTE))
        for s, r in former:
            pen.moveTo(om(s))
            for k, e in r:
                pen.lineTo(om(e)) if k is None else pen.qCurveTo(om(k), om(e))
            pen.closePath()
        g = pen.glyph()
        g.flags[0] |= flagOverlapSimple
        glyfer[navn], kart[ord(tegn)] = g, navn
        bredder[navn] = (round((max(xs) - min(xs) + 2 * LUFT) * RUTE), 0)
    # det lille totallet i CO₂ er Lexends eget, mindre og lenger ned
    to = lex.getBestCmap()[ord("2")]
    pen, g2 = TTGlyphPen(None), lex.getGlyphSet()[to]
    from fontTools.pens.transformPen import TransformPen
    g2.draw(TransformPen(pen, (.6, 0, 0, .6, 0, -130)))
    glyfer["u2082"], kart[0x2082], bredder["u2082"] = pen.glyph(), "u2082", (round(lex["hmtx"][to][0] * .6) + 10, 0)

    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(list(glyfer))
    fb.setupCharacterMap(kart)
    fb.setupGlyf(glyfer)
    fb.setupHorizontalMetrics({n: (bredder[n][0], glyfer[n].xMin if hasattr(glyfer[n], "xMin") else 0) for n in glyfer})
    fb.setupHorizontalHeader(ascent=1000, descent=-250)
    fb.setupNameTable({"familyName": "NABE Tall", "styleName": "Tegn"})
    fb.setupOS2(sTypoAscender=1000, sTypoDescender=-250, usWinAscent=1000, usWinDescent=250)
    fb.setupPost(keepGlyphNames=False)
    fb.font.flavor = "woff2"
    ut = io.BytesIO()
    fb.save(ut)
    b64 = base64.b64encode(ut.getvalue()).decode()
    omr = ", ".join(f"U+{c:X}" for c in sorted(kart))
    linje = f"  const tegn = {{fil: '{b64}', hvilke: '{omr}'}};\n"
    if "  const tegn = {fil: " in js:
        js = re.sub(r"  const tegn = \{fil: .*\n", lambda m: linje, js)
    else:
        # Nettleseren velger ett snitt per vekt. Tegnene må derfor stå i de samme fire vektene som sifrene, ellers blir de aldri spurt.
        js = js.replace("  const alle = [f, ", "  /* Kryss, hake, piler, stift og de andre tegnene Lexend ikke har, i samme strek som ikonene (lag_tegn.py). In every weight\n     the figures come in: the browser picks one cut per weight, and would never ask a cut for all of them. */\n" + linje
                        + "  const alle = [f, ...Object.keys(tall).map((v) => new FontFace('NABE Tall', `url(data:font/woff2;base64,${tegn.fil})`, {weight: v, unicodeRange: tegn.hvilke, display: 'swap'})), ", 1)
    FIL.write_text(js, encoding="utf-8", newline="\n")
    print(len(kart), "tegn,", len(ut.getvalue()), "byte")


if __name__ == "__main__":
    main()
