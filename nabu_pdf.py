"""The words and the lines of a drawing in a PDF, with where they are on the sheet.

Drawings come out of a drawing program as vectors: text as text, pipes as lines. That is all this reads. No pictures and no
forms. A drawing that is locked against changes opens for anybody, and is read when the lock lets the text be taken out. A sheet that is a photograph has neither words nor lines, and the one who asks is told so.

Whoever wants the drawing itself, and not only what it says, sends along something that draws (nabu_plan has one): it is given
every path with its colours, and never the text."""
from __future__ import annotations

import functools
import hashlib
import re
import struct
import zlib

# Nearly all of a drawing is numbers and a letter: 12.5 88 m, 40.25 88 l, S. Those are taken a line at a time, the rest a word at a time.
_RASK = re.compile(rb"\s*((?:[+-]?(?:\d+\.?\d*|\.\d+)\s+)*)(re|cm|[mlcvyhqQwSsFn]|[fBbW]\*?|rg|RG|[gGkK])(?=[\s/\[(<%]|$)")
MAKS = 60_000_000                                                       # a stream that unpacks to more than this is not a drawing
_ORD = re.compile(rb"\s*(?:(<<|>>|\[|\])|/([^\s()<>\[\]{}/%]*)|\(|<([0-9A-Fa-f\s]*)>|([+-]?(?:\d+\.?\d*|\.\d+))|([A-Za-z'\"*][A-Za-z0-9'\"*]*)|%[^\r\n]*|(.))", re.S)


class Navn(str):
    pass


class Op(str):
    pass


class Ref(int):
    pass


def _streng(b: bytes, i: int) -> tuple[bytes, int]:
    """A string in brackets, from just after the first one."""
    ut, dyp = bytearray(), 1
    while i < len(b):
        c = b[i]
        if c == 92 and i + 1 < len(b):
            i += 1
            c = b[i]
            if 48 <= c <= 55:
                m = re.compile(rb"[0-7]{1,3}").match(b, i)
                ut.append(int(m[0], 8) & 255)
                i = m.end()
                continue
            if c not in (10, 13):
                ut.append({110: 10, 114: 13, 116: 9, 98: 8, 102: 12}.get(c, c))
        elif c == 40:
            dyp += 1
            ut.append(c)
        elif c == 41:
            dyp -= 1
            if not dyp:
                return bytes(ut), i + 1
            ut.append(c)
        else:
            ut.append(c)
        i += 1
    return bytes(ut), i


def _les(b: bytes, i: int = 0, slutt: int | None = None, pos: list | None = None):
    """The things in a piece of PDF, one after the other. pos is told where the last one ended."""
    slutt = len(b) if slutt is None else slutt
    while i < slutt:
        m = _ORD.match(b, i, slutt)
        if not m:
            return
        i = m.end()
        if pos is not None:
            pos[0] = i
        if m[1]:
            yield Op(m[1].decode())
        elif m[2] is not None:
            yield Navn(re.sub(rb"#([0-9A-Fa-f]{2})", lambda q: bytes([int(q[1], 16)]), m[2]).decode("latin-1"))
        elif m[3] is not None:
            h = re.sub(rb"\s", b"", m[3])
            yield bytes.fromhex((h + b"0" * (len(h) % 2)).decode())
        elif m[4]:
            yield float(m[4]) if b"." in m[4] else int(m[4])
        elif m[5]:
            yield Op(m[5].decode("latin-1"))
        elif m[0].endswith(b"("):
            s, i = _streng(b, i)
            yield s


def _bygg(biter: list):
    """Dictionaries, lists and references out of a row of tokens."""
    stabel: list[list] = [[]]
    for t in biter:
        if isinstance(t, Op) and t in ("<<", "["):
            stabel.append([])
        elif isinstance(t, Op) and t == ">>" and len(stabel) > 1:
            l = stabel.pop()
            stabel[-1].append({str(k): v for k, v in zip(l[::2], l[1::2]) if isinstance(k, Navn)})
        elif isinstance(t, Op) and t == "]" and len(stabel) > 1:
            l = stabel.pop()
            stabel[-1].append(l)
        elif isinstance(t, Op) and t == "R" and len(stabel[-1]) > 1 and isinstance(stabel[-1][-1], int) and isinstance(stabel[-1][-2], int):
            stabel[-1].pop()
            stabel[-1][-1] = Ref(stabel[-1][-1])
        elif isinstance(t, Op) and t in ("true", "false", "null"):
            stabel[-1].append({"true": True, "false": False}.get(t))
        else:
            stabel[-1].append(t)
    return stabel[0]


# ------------------------------------------------------------ the lock on a drawing
_FYLL = bytes.fromhex("28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A")


def _cng(alg: str, nokkel: bytes, data: bytes, iv: bytes = b"", laas: bool = False) -> bytes:
    """RC4, and AES in a chain without padding, by Windows itself."""
    import ctypes
    if not data:
        return b""
    b = ctypes.WinDLL("bcrypt")
    h, k, n, ut = ctypes.c_void_p(), ctypes.c_void_p(), ctypes.c_ulong(), ctypes.create_string_buffer(len(data))
    if b.BCryptOpenAlgorithmProvider(ctypes.byref(h), ctypes.c_wchar_p(alg), None, 0):
        raise ValueError("kryptert")
    try:
        m, v = ctypes.create_unicode_buffer("ChainingModeCBC"), ctypes.create_string_buffer(iv, 16) if iv else None
        if iv and b.BCryptSetProperty(h, ctypes.c_wchar_p("ChainingMode"), m, ctypes.sizeof(m), 0) or b.BCryptGenerateSymmetricKey(h, ctypes.byref(k), None, 0, nokkel, len(nokkel), 0) \
                or (b.BCryptEncrypt if laas else b.BCryptDecrypt)(k, data, len(data), None, v, 16 if iv else 0, ut, len(data), ctypes.byref(n), 0):
            raise ValueError("kryptert")
        return ut.raw[:n.value]
    finally:
        if k:
            b.BCryptDestroyKey(k)
        b.BCryptCloseAlgorithmProvider(h, 0)


class _Laas:
    """A drawing that is locked against changes has no password for looking at it, and the key follows from the lock, as in every program that
    shows it. One that asks for a password stays shut. What the lock says about taking the text out is followed."""

    def __init__(self, f: "Fil", e: dict, b: bytes):
        e = {k: f.hent(x) for k, x in e.items()}
        v, r, o, u, p = int(e.get("V") or 0), int(e.get("R") or 0), e.get("O"), e.get("U"), int(e.get("P") or 0) & 0xFFFFFFFF
        if e.get("Filter") != "Standard" or v not in (1, 2, 4, 5) or not isinstance(o, bytes) or not isinstance(u, bytes):
            raise ValueError("kryptert")
        cf = e.get("CF") if isinstance(e.get("CF"), dict) else {}
        slag = lambda n: {"V2": "RC4", "AESV2": "AES", "AESV3": "AES"}.get(str(f.hent((f.hent(cf.get(e.get(n))) or {}).get("CFM")))) if v > 3 else "RC4"
        self.strom, self.tekst, self.ny = slag("StmF"), slag("StrF"), v == 5
        self.nokkel = self._ny(r, u, e.get("UE")) if v == 5 else self._gammel(b, v, r, o, u, p, int(e.get("Length") or 40) // 8, e.get("EncryptMetadata") is False)
        if not self.nokkel:
            raise ValueError("kryptert")
        if not p & 16:
            raise ValueError("laast")

    @staticmethod
    def _gammel(b: bytes, v: int, r: int, o: bytes, u: bytes, p: int, n: int, uten_meta: bool) -> bytes:
        n = 5 if v == 1 else 16 if v == 4 else min(16, max(5, n))
        for m in re.finditer(rb"/ID\s*\[", b):
            id_ = next(iter(_les(b, m.end(), m.end() + 400)), None)
            if not isinstance(id_, bytes):
                continue
            k = hashlib.md5(_FYLL + o[:32] + struct.pack("<I", p) + id_ + (b"\xff" * 4 if r > 3 and uten_meta else b"")).digest()
            for _ in range(50 if r > 2 else 0):
                k = hashlib.md5(k[:n]).digest()
            k, x = k[:n], _FYLL if r < 3 else hashlib.md5(_FYLL + id_).digest()
            for i in range(20 if r > 2 else 1):
                x = _cng("RC4", bytes(q ^ i for q in k), x)
            if x[:16] == u[:16]:
                return k
        return b""

    @staticmethod
    def _ny(r: int, u: bytes, ue) -> bytes:
        def tall(salt: bytes) -> bytes:
            k = hashlib.sha256(salt).digest()
            i = 0
            while r > 5:
                e = _cng("AES", k[:16], k * 64, k[16:32], True)
                k = (hashlib.sha256, hashlib.sha384, hashlib.sha512)[sum(e[:16]) % 3](e).digest()
                i += 1
                if i > 63 and e[-1] <= i - 32:
                    break
            return k[:32]
        return _cng("AES", tall(u[40:48]), ue[:32], bytes(16)) if isinstance(ue, bytes) and tall(u[32:40]) == u[:32] else b""

    def apne(self, n: int, g: int, d: bytes, slag: str | None) -> bytes:
        if not slag or not d:
            return d
        k = self.nokkel if self.ny else hashlib.md5(self.nokkel + struct.pack("<I", n)[:3] + struct.pack("<I", g)[:2] + (b"sAlT" if slag == "AES" else b"")).digest()[:min(16, len(self.nokkel) + 5)]
        if slag == "RC4":
            return _cng("RC4", k, d)
        ut = _cng("AES", k, d[16:len(d) // 16 * 16], d[:16])
        return ut[:-ut[-1]] if ut and 0 < ut[-1] < 17 else ut

    def tekster(self, n: int, g: int, o):
        if isinstance(o, bytes):
            return self.apne(n, g, o, self.tekst)
        return {k: self.tekster(n, g, x) for k, x in o.items()} if isinstance(o, dict) else [self.tekster(n, g, x) for x in o] if isinstance(o, list) else o


class Fil:
    def __init__(self, b: bytes):
        if not b.lstrip()[:5] == b"%PDF-":
            raise ValueError("pdf")
        self.b, self.obj, self.gen, self.cache, self.laas = b, {}, {}, {}, None
        for m in re.finditer(rb"(?<!\d)(\d+)\s+(\d+)\s+obj\b", b):       # the last one with a number is the one that counts
            self.obj[int(m[1])], self.gen[int(m[1])] = m.end(), int(m[2])
        if m := re.search(rb"/Encrypt\s*(?:(\d+)\s+\d+\s+R|(?=<<))", b):
            e = self.hent(Ref(int(m[1]))) if m[1] else next(iter(_bygg(self._en(b[m.end():m.end() + 4000]))), None)
            self.laas = _Laas(self, e if isinstance(e, dict) else {}, b)
            self.cache.clear()
        self.pakket: dict[int, bytes] = {}
        for n in list(self.obj):
            o = self.hent(Ref(n))
            if isinstance(o, dict) and o.get("Type") == "ObjStm":
                d = self.strom(n)
                antall, forst = int(self.hent(o.get("N")) or 0), int(self.hent(o.get("First")) or 0)
                hode = [int(x) for x in d[:forst].split()[:2 * antall]]
                for k, p in zip(hode[::2], hode[1::2]):
                    if k not in self.obj:
                        self.pakket[k] = d[forst + p:]

    def hent(self, x):
        """What a reference points at. Anything else is itself."""
        if not isinstance(x, Ref):
            return x
        n = int(x)
        if n not in self.cache:
            self.cache[n] = None
            if n in self.obj:
                i = self.obj[n]
                j = self.b.find(b"endobj", i)
                k = self.b.find(b"stream", i, j if j > 0 else None)
                l = _bygg(list(_les(self.b, i, k if k > 0 else j if j > 0 else None)))
                self.cache[n] = (self.laas.tekster(n, self.gen[n], l[0]) if self.laas else l[0]) if l else None
            elif n in self.pakket:
                l = _bygg(self._en(self.pakket[n]))
                self.cache[n] = l[0] if l else None
        return self.cache[n]

    @staticmethod
    def _en(b: bytes) -> list:
        """One object at the start of a piece."""
        ut, dyp = [], 0
        for t in _les(b):
            ut.append(t)
            dyp += (t in ("<<", "[")) - (t in (">>", "]")) if isinstance(t, Op) else 0
            if dyp <= 0:
                break
        return ut

    def strom(self, n: int) -> bytes:
        i = self.b.find(b"stream", self.obj.get(n, len(self.b)))
        o = self.hent(Ref(n))
        if i < 0 or not isinstance(o, dict):
            return b""
        i += 6
        i += 2 if self.b[i:i + 2] == b"\r\n" else 1
        lengde = self.hent(o.get("Length"))
        j = i + lengde if isinstance(lengde, int) and self.b[i + lengde:i + lengde + 20].lstrip().startswith(b"endstream") else self.b.find(b"endstream", i)
        d = self.b[i:j]
        q = self.hent(o.get("Filter"))
        f = [self.hent(x) for x in (q if isinstance(q, list) else [q] if q else [])]
        if self.laas and o.get("Type") != "XRef" and "Crypt" not in f:
            d = self.laas.apne(n, self.gen.get(n, 0), d, self.laas.strom)
        for navn in f:
            if navn != "FlateDecode":
                return b""
            z = zlib.decompressobj()
            try:
                d = z.decompress(d, MAKS)
            except zlib.error:
                return b""
        return d

    def sider(self) -> list[dict]:
        ut = []

        def gaa(o, arv, dyp=0):
            o = self.hent(o)
            if not isinstance(o, dict) or dyp > 40:
                return
            arv = {**arv, **{k: o[k] for k in ("Resources", "MediaBox", "Rotate") if k in o}}
            if "Kids" in o:
                for k in self.hent(o["Kids"]) or []:
                    gaa(k, arv, dyp + 1)
            elif o.get("Type") == "Page" or "Contents" in o:
                ut.append({**arv, **o})
        rot = next((o for n in [*self.obj, *self.pakket] if isinstance(o := self.hent(Ref(n)), dict) and o.get("Type") == "Catalog"), None)
        gaa(rot.get("Pages") if rot else None, {})
        return ut


def _tegnkart(f: Fil, o: dict) -> tuple[dict[int, str], int, dict[int, float], float]:
    """(code -> letters, bytes per code, code -> width, width of the rest) of a font."""
    kart: dict[int, str] = {}
    to = 2 if o.get("Subtype") == "Type0" else 1
    if isinstance(o.get("ToUnicode"), Ref):
        d = f.strom(int(o["ToUnicode"]))
        u = lambda h: bytes.fromhex(h.decode()).decode("utf-16-be", "replace")
        for blokk in re.findall(rb"beginbfchar(.*?)endbfchar", d, re.S):
            for a, b in re.findall(rb"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", blokk):
                kart[int(a, 16)] = u(b)
        for blokk in re.findall(rb"beginbfrange(.*?)endbfrange", d, re.S):
            for a, b, c, l in re.findall(rb"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[(.*?)\])", blokk, re.S):
                a_, b_ = int(a, 16), int(b, 16)
                if l:
                    for i, h in enumerate(re.findall(rb"<([0-9A-Fa-f]+)>", l)):
                        kart[a_ + i] = u(h)
                elif b_ - a_ < 70000:
                    s = u(c)
                    for i in range(b_ - a_ + 1):
                        kart[a_ + i] = s[:-1] + chr(ord(s[-1]) + i) if s else ""
    bredde: dict[int, float] = {}
    resten = 600.0
    if to == 2:
        e = f.hent((f.hent(o.get("DescendantFonts")) or [None])[0]) or {}
        resten = float(f.hent(e.get("DW")) or 1000)
        w = f.hent(e.get("W")) or []
        i = 0
        while i + 1 < len(w):
            a, b = f.hent(w[i]), f.hent(w[i + 1])
            if isinstance(b, list):
                bredde.update({a + j: float(f.hent(x) or 0) for j, x in enumerate(b)})
                i += 2
            else:
                for c in range(a, min(b, a + 70000) + 1):
                    bredde[c] = float(f.hent(w[i + 2]) or 0) if i + 2 < len(w) else resten
                i += 3
    else:
        forst = f.hent(o.get("FirstChar")) or 0
        bredde = {forst + i: float(f.hent(x) or 0) for i, x in enumerate(f.hent(o.get("Widths")) or [])}
    return kart, to, bredde, resten


_OPNAVN = {o.encode(): Op(o) for o in ("re cm m l c v y h q Q w S s F n f f* B B* b b* W W* rg RG g G k K").split()}
_MALER = {"S", "s", "B", "B*", "b", "b*", "f", "F", "f*", "n"}


def _gang(a, b):
    return (a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5])


@functools.lru_cache(maxsize=4096)
def _farge(v: tuple, navn: str) -> str:
    v = [float(x) for x in v]
    if len(v) == 1 or navn in ("g", "G"):
        v = [v[0]] * 3 if v else [0, 0, 0]
    elif len(v) == 4:
        c, m, y, k = v
        v = [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]
    return "#" + "".join(f"{max(0, min(255, round(x * 255))):02x}" for x in (v + [0, 0, 0])[:3])


def _skjulte(f: Fil) -> set[int]:
    """The layers the one who made the drawing has turned off."""
    rot = next((o for n in [*f.obj, *f.pakket] if isinstance(o := f.hent(Ref(n)), dict) and o.get("Type") == "Catalog"), None) or {}
    oc = f.hent(rot.get("OCProperties")) or {}
    d = f.hent(oc.get("D")) or {}
    l = lambda x: {int(r) for r in f.hent(x) or [] if isinstance(r, Ref)}
    return (l(oc.get("OCGs")) - l(d.get("ON")) if f.hent(d.get("BaseState")) == "OFF" else set()) | l(d.get("OFF"))


def _merknader(f: Fil, s: dict, grunn: tuple) -> list[list]:
    """The words AutoCAD draws as lines. It leaves each of them as a note as well, with its place, for the ones who search."""
    ren = lambda b: (b.decode("utf-16-be", "replace")[1:] if b[:2] == b"\xfe\xff" else b.decode("latin-1")) if isinstance(b, bytes) else ""
    ut = []
    for r in f.hent(s.get("Annots")) or []:
        q = f.hent(r)
        if not isinstance(q, dict) or ren(f.hent(q.get("T"))) != "AutoCAD SHX Text":
            continue
        o, b = " ".join(ren(f.hent(q.get("Contents"))).split()), [float(f.hent(v)) for v in f.hent(q.get("Rect")) or []]
        if o and len(b) == 4:
            p = [(x * grunn[0] + y * grunn[2] + grunn[4], x * grunn[1] + y * grunn[3] + grunn[5]) for x, y in ((b[0], b[1]), (b[2], b[3]))]
            (x0, x1), (y0, y1) = sorted(q[0] for q in p), sorted(q[1] for q in p)
            ut.append([x1, y1, x1 - x0, 90, y1 - y0, o] if len(o) > 1 and y1 - y0 > 1.3 * (x1 - x0) else [x0, y1, y1 - y0, 0, x1 - x0, o])
    return ut


def side(data: bytes, nr: int = 0, tegner=None) -> dict:
    """{w, h, sider, tekst: [x, y, height, turned, width, words], strek: [x1, y1, x2, y2, colour, width, dashed]}, from the top left corner."""
    f = data if isinstance(data, Fil) else Fil(data)
    sider = f.sider()
    if not sider:
        raise ValueError("lest")
    s = sider[min(nr, len(sider) - 1)]
    x0, y0, x1, y1 = [float(f.hent(v)) for v in f.hent(s["MediaBox"])]
    rot = int(f.hent(s.get("Rotate")) or 0) % 360
    grunn = {0: (1, 0, 0, -1, -x0, y1), 90: (0, 1, 1, 0, -y0, -x0), 180: (-1, 0, 0, 1, x1, -y0), 270: (0, -1, -1, 0, y1, x1)}[rot]
    w, h = (x1 - x0, y1 - y0) if rot in (0, 180) else (y1 - y0, x1 - x0)
    skrevet = _merknader(f, s, grunn)
    tekst: list[list] = []
    strek: list[list] = []
    fonter: dict[int, tuple] = {}
    av = _skjulte(f)
    if tegner is not None:
        tegner.ark(w, h, skrevet)

    def kjor(d: bytes, res: dict, m0, dyp: int, k0: int = 0) -> None:
        res = f.hent(res) or {}
        font_ = f.hent(res.get("Font")) or {}
        xobj = f.hent(res.get("XObject")) or {}
        lagene = f.hent(res.get("Properties")) or {}
        tilst = f.hent(res.get("ExtGState")) or {}
        g = {"m": m0, "s": "#000000", "w": 1.0, "d": False, "f": "#000000", "da": "", "k": k0, "sa": 1.0, "fa": 1.0}
        merket: list[bool] = []                                          # inside a layer that is turned off
        sti: list[tuple] = []
        klipp = ""
        lager, st = [], []
        vei: list[tuple] = []
        na = start = (0.0, 0.0)
        tm = tl = (1, 0, 0, 1, 0, 0)
        fnt, str_, led, tc, tw, tz, tr, ts = None, 1.0, 0.0, 0.0, 0.0, 1.0, 0, 0.0

        def pkt(p, m):
            return p[0] * m[0] + p[1] * m[2] + m[4], p[0] * m[1] + p[1] * m[3] + m[5]

        def vis(b_: bytes) -> None:
            nonlocal tm
            if fnt is None:
                return
            kart, to, bredde, resten = fnt
            ut, lengde = [], 0.0
            for i in range(0, len(b_) - to + 1, to):
                c = int.from_bytes(b_[i:i + to], "big")
                ut.append(kart.get(c) or (bytes([c]).decode("cp1252", "replace") if to == 1 else ""))
                lengde += (bredde.get(c, resten) / 1000 * str_ + tc + (tw if c == 32 and to == 1 else 0)) * tz
            m = _gang(tm, g["m"])
            hoyde = (m[2] ** 2 + m[3] ** 2) ** 0.5 * str_
            skala = (m[0] ** 2 + m[1] ** 2) ** 0.5
            t = "".join(ut)
            if t.strip() and tr != 3 and hoyde > 0 and True not in merket:
                tekst.append([round(m[4], 1), round(m[5], 1), round(hoyde, 2), 0 if abs(m[0]) >= abs(m[1]) else 90 if m[1] < 0 else 270, round(lengde * skala, 1), t])
            tm = _gang((1, 0, 0, 1, lengde, 0), tm)

        def til(k: str, *p) -> None:
            if tegner is not None:
                m = g["m"]
                sti.append((k, *[c for x, y in p for c in (x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5])]))

        def streker() -> None:
            if tegner is not None or True in merket:                      # the one who draws has them already
                return
            sk = (abs(g["m"][0] * g["m"][3] - g["m"][1] * g["m"][2])) ** 0.5
            for a, b_ in vei:
                p, q = pkt(a, g["m"]), pkt(b_, g["m"])
                if abs(p[0] - q[0]) + abs(p[1] - q[1]) > 0.2:
                    strek.append([round(p[0], 1), round(p[1], 1), round(q[0], 1), round(q[1], 1), g["s"], round(g["w"] * sk, 2), g["d"]])
        her = 0
        while True:
            if r := _RASK.match(d, her):
                her, t = r.end(), _OPNAVN[r[2]]
                a = tall = [float(x) for x in r[1].split()]
            else:
                st, pos = [], [her]
                for t in _les(d, her, None, pos):
                    if isinstance(t, Op) and t not in ("<<", ">>", "[", "]"):
                        break
                    st.append(t)
                else:
                    break
                her, a = pos[0], _bygg(st)
                tall = [x for x in a if isinstance(x, (int, float)) and not isinstance(x, bool)]
            if t == "q":
                lager.append((dict(g), fnt, str_, led, tc, tw, tz, tr))
            elif t == "Q" and lager:
                g, fnt, str_, led, tc, tw, tz, tr = lager.pop()
            elif t == "cm" and len(tall) == 6:
                g["m"] = _gang(tall, g["m"])
            elif t == "w" and tall:
                g["w"] = tall[0]
            elif t == "d":
                g["d"] = bool(a and isinstance(a[0], list) and a[0])
                g["da"] = " ".join(f"{float(x):g}" for x in a[0] if isinstance(x, (int, float))) if g["d"] else ""
            elif t in ("RG", "G", "K", "SC", "SCN"):
                g["s"] = _farge(tuple(tall), t)
            elif t in ("rg", "g", "k", "sc", "scn"):
                g["f"] = "" if a and isinstance(a[-1], Navn) else _farge(tuple(tall), t)          # a pattern has no colour of its own
            elif t == "gs" and tegner is not None and a and isinstance(e := f.hent(tilst.get(a[0])), dict):
                for n_, k_ in (("CA", "sa"), ("ca", "fa")):
                    if isinstance(v_ := f.hent(e.get(n_)), (int, float)):
                        g[k_] = float(v_)
            elif t in ("BDC", "BMC"):
                r = lagene.get(a[1]) if t == "BDC" and len(a) > 1 and a[0] == "OC" and isinstance(a[1], Navn) else None
                o = f.hent(r)
                l_ = [r] if isinstance(o, dict) and o.get("Type") != "OCMD" else (lambda q: q if isinstance(q, list) else [q])(o.get("OCGs") if isinstance(o, dict) and isinstance(o.get("OCGs"), Ref) and not isinstance(f.hent(o.get("OCGs")), list) else f.hent(o.get("OCGs")) if isinstance(o, dict) else None)
                l_ = [int(q) for q in l_ if isinstance(q, Ref)]
                merket.append(bool(l_) and all(q in av for q in l_))
            elif t == "EMC" and merket:
                merket.pop()
            elif t in ("W", "W*"):
                klipp = t
            elif t == "m" and len(tall) >= 2:
                na = start = (tall[0], tall[1])
                til("M", na)
            elif t == "l" and len(tall) >= 2:
                vei.append((na, (tall[0], tall[1])))
                na = (tall[0], tall[1])
                til("L", na)
            elif t in ("c", "v", "y") and len(tall) >= 4:
                if tegner is not None:
                    q = [(tall[i], tall[i + 1]) for i in range(0, len(tall) - 1, 2)]
                    til("C", *(q if t == "c" and len(q) == 3 else (na, *q[:2]) if t == "v" else (q[0], q[-1], q[-1])))
                na = (tall[-2], tall[-1])                               # a bend is a symbol, not a pipe
            elif t == "h":
                vei.append((na, start))
                na = start
                til("Z")
            elif t == "re" and len(tall) == 4:
                x, y, b_, h_ = tall
                vei += [((x, y), (x + b_, y)), ((x + b_, y), (x + b_, y + h_)), ((x + b_, y + h_), (x, y + h_)), ((x, y + h_), (x, y))]
                na = start = (x, y)
                til("M", (x, y))
                til("L", (x + b_, y))
                til("L", (x + b_, y + h_))
                til("L", (x, y + h_))
                til("Z")
            elif t in _MALER:
                if t in ("s", "b", "b*"):
                    if na != start:
                        vei.append((na, start))
                    til("Z")
                if t not in ("f", "F", "f*", "n"):
                    streker()
                vei = []
                if tegner is not None:
                    if sti and t != "n" and True not in merket:
                        tegner.mal(sti, g["f"] if t not in ("S", "s") else "", g["s"] if t not in ("f", "F", "f*") else "", t.endswith("*"), g)
                    if klipp:
                        g["k"] = tegner.klipp(g["k"], sti, klipp == "W*")
                    sti, klipp = [], ""
            elif t == "BT":
                tm = tl = (1, 0, 0, 1, 0, 0)
            elif t == "Tf" and len(a) >= 2 and isinstance(a[0], Navn):
                r = font_.get(a[0])
                n = int(r) if isinstance(r, Ref) else id(r)
                if n not in fonter:
                    fo = f.hent(r)
                    fonter[n] = _tegnkart(f, fo) if isinstance(fo, dict) else None
                fnt, str_ = fonter[n], float(tall[-1]) if tall else 1.0
            elif t in ("Td", "TD") and len(tall) == 2:
                led = -tall[1] if t == "TD" else led
                tm = tl = _gang((1, 0, 0, 1, *tall), tl)
            elif t == "Tm" and len(tall) == 6:
                tm = tl = tuple(tall)
            elif t == "T*":
                tm = tl = _gang((1, 0, 0, 1, 0, -led), tl)
            elif t == "TL" and tall:
                led = tall[0]
            elif t == "Tc" and tall:
                tc = tall[0]
            elif t == "Tw" and tall:
                tw = tall[0]
            elif t == "Tz" and tall:
                tz = tall[0] / 100
            elif t == "Tr" and tall:
                tr = tall[0]
            elif t in ("Tj", "'", '"'):
                if t != "Tj":
                    tm = tl = _gang((1, 0, 0, 1, 0, -led), tl)
                for x in a:
                    if isinstance(x, bytes):
                        vis(x)
            elif t == "TJ" and a and isinstance(a[0], list):
                for x in a[0]:
                    if isinstance(x, bytes):
                        vis(x)
                    elif isinstance(x, (int, float)):
                        tm = _gang((1, 0, 0, 1, -x / 1000 * str_ * tz, 0), tm)
            elif t == "Do" and a and dyp < 8:
                r = xobj.get(a[0])
                o = f.hent(r)
                if isinstance(o, dict) and o.get("Subtype") == "Form" and isinstance(r, Ref):
                    m = _gang([float(f.hent(v)) for v in f.hent(o.get("Matrix")) or (1, 0, 0, 1, 0, 0)], g["m"])
                    k_ = g["k"]
                    if isinstance(o.get("OC"), Ref) and int(o["OC"]) in av or True in merket:
                        continue
                    if tegner is not None and isinstance(bb := f.hent(o.get("BBox")), list) and len(bb) == 4:
                        q = [float(f.hent(v)) for v in bb]
                        k_ = tegner.klipp(k_, [(k, *pkt(p, m)) for k, p in zip("MLLL", ((q[0], q[1]), (q[2], q[1]), (q[2], q[3]), (q[0], q[3])))] + [("Z",)], False)
                    kjor(f.strom(int(r)), o.get("Resources") or res, m, dyp + 1, k_)
                elif tegner is not None and isinstance(o, dict) and o.get("Subtype") == "Image" and isinstance(r, Ref) and True not in merket:
                    tegner.bilde(f, r, o, g)
            elif t == "BI":
                pass
    c = f.hent(s.get("Contents"))
    kilder = c if isinstance(c, list) else [s.get("Contents")]
    kjor(b"\n".join(f.strom(int(r)) for r in kilder if isinstance(r, Ref)), s.get("Resources") or {}, grunn, 0)
    return {"w": w, "h": h, "sider": len(sider), "tekst": _ord(tekst + skrevet), "strek": strek}


def _ord(l: list[list]) -> list[list]:
    """Pieces of a word put together again: a drawing program writes it a letter or two at a time."""
    ut: list[list] = []
    for t in l:
        if ut and ut[-1][3] == t[3] and abs(ut[-1][2] - t[2]) < 0.3:
            s = ut[-1]
            if t[3] == 0:
                gap, skjev = t[0] - (s[0] + s[4]), abs(t[1] - s[1])
            elif t[3] == 90:
                gap, skjev = (s[1] - s[4]) - t[1], abs(t[0] - s[0])
            else:
                gap, skjev = t[1] - (s[1] + s[4]), abs(t[0] - s[0])
            if skjev < 0.2 * t[2] and -0.35 * t[2] < gap < 0.9 * t[2]:
                luft = " " if gap > 0.18 * t[2] and not s[5].endswith(" ") and not t[5].startswith(" ") else ""
                s[5] += luft + t[5]
                s[4] = round(s[4] + gap + t[4], 1)
                continue
        ut.append(list(t))
    for t in ut:
        t[5] = re.sub(r"\s+", " ", t[5]).strip()
    return [t for t in ut if t[5]]
