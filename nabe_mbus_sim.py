"""
A string of M-Bus meters behind a level converter, for testing NABE without a building: heat, cooling, water and
electricity, two meters that share an address, and two that have none and are only found by their serial numbers.
It counts every frame it is sent by kind, so a test can check that NABE only ever asks.

    python nabe_mbus_sim.py [port]          # default 11001, for trying NABE by hand
"""
from __future__ import annotations

import asyncio
import math
import sys
import time
from typing import Any, Callable, Dict, List, Optional, Tuple


def bcd(v: int, n: int) -> bytes:
    s = str(abs(int(v))).rjust(n * 2, "0")[-n * 2:]
    return bytes(int(s[i:i + 2], 16) for i in range(n * 2 - 2, -1, -2))


def heltall(v: float, n: int) -> bytes:
    return int(round(v)).to_bytes(n, "little", signed=True)


def dato(t: float) -> bytes:
    x = time.localtime(t)
    a = x.tm_year - 2000
    return bytes([x.tm_min, x.tm_hour, x.tm_mday | (a & 7) << 5, x.tm_mon | (a & 0x78) << 1])


def kode(tre: str) -> int:
    return (ord(tre[0]) - 64) << 10 | (ord(tre[1]) - 64) << 5 | ord(tre[2]) - 64


class Maaler:
    def __init__(self, adr: int, nummer: str, man: str, medium: int, poster: Callable[[float], List[Tuple[bytes, bytes]]], versjon: int = 11, status: int = 0, flere: Optional[Callable[[float], List[Tuple[bytes, bytes]]]] = None):
        self.adr, self.nummer, self.man, self.medium, self.poster, self.versjon, self.status, self.flere = adr, nummer, man, medium, poster, versjon, status, flere
        self.tidel, self.valgt, self.les = 0, False, 0

    def telegram(self, fcb: bool) -> bytes:
        self.les += 1
        t = time.time()
        neste = bool(self.flere) and not fcb
        inn = bytes([0x08, self.adr, 0x72]) + bcd(int(self.nummer), 4) + kode(self.man).to_bytes(2, "little") + bytes([self.versjon, self.medium, self.les & 0xFF, self.status, 0, 0])
        for dv, data in (self.flere if neste else self.poster)(t):
            inn += dv + data
        if self.flere and not neste:
            inn += b"\x1F"
        return bytes([0x68, len(inn), len(inn), 0x68]) + inn + bytes([sum(inn) & 0xFF, 0x16])

    def passer(self, felt: bytes) -> bool:
        vil = "".join(f"{x:02X}" for x in reversed(felt[:4]))
        return all(a in ("F", b) for a, b in zip(vil, self.nummer.rjust(8, "0")))


def anlegg() -> List[Maaler]:
    """What hangs on the wires. The numbers move the way a building does: more heat when it is cold outside."""
    t0 = time.time()

    def last(t: float, topp: float, per: float) -> float:
        return topp * (.55 + .35 * math.sin(t / per) + .1 * math.sin(t / (per * .23)))

    def varme(topp: float, mwh: float, tur: float, retur: float):
        def poster(t: float):
            kw = last(t, topp, 900)
            tu, re = tur + 1.5 * math.sin(t / 600), retur + 1.2 * math.sin(t / 480)
            m3h = kw * .86 / max(1.0, tu - re)
            return [(b"\x04\x06", heltall(mwh * 1000 + (t - t0) / 3600 * topp * .55, 4)), (b"\x04\x14", heltall(mwh * 1000 * .86 / (tur - retur) * 100, 4)), (b"\x04\x2D", heltall(kw * 10, 4)), (b"\x04\x3B", heltall(m3h * 1000, 4)),
                    (b"\x02\x59", heltall(tu * 100, 2)), (b"\x02\x5D", heltall(re * 100, 2)), (b"\x02\x61", heltall((tu - re) * 100, 2)), (b"\x04\x6D", dato(t)), (b"\x44\x06", heltall(mwh * 1000 * .93, 4)), (b"\x42\x6C", dato(t - 20 * 86400)[2:])]
        return poster

    def vann(m3: float):
        return lambda t: [(b"\x0C\x13", bcd(int((m3 + (t - t0) / 3600 * .4) * 1000), 4)), (b"\x0B\x3B", bcd(int(last(t, .8, 300) * 1000), 3)), (b"\x02\x5B", heltall(8 + 2 * math.sin(t / 700), 2)), (b"\x4C\x13", bcd(int(m3 * 970), 4))]

    def el(mwh: float):
        def poster(t: float):
            kw = last(t, 62, 1200)
            return [(b"\x04\x04", heltall((mwh * 1000 + (t - t0) / 3600 * 34) * 100, 4)), (b"\x04\x2B", heltall(kw * 1000, 4)), (b"\x02\xFD\x48", heltall(2316 + 18 * math.sin(t / 90), 2)), (b"\x02\xFD\x5B", heltall(kw * 1000 / 398, 2))]
        return poster

    def el2(t: float):
        kw = last(t, 62, 1200) / 3
        return [(b"\x84\x40\x2B", heltall(kw * 1010, 4)), (b"\x84\x80\x40\x2B", heltall(kw * 1040, 4)), (b"\x02\xFB\x2D", heltall(5002, 2))]
    return [Maaler(1, "68412207", "KAM", 0x0C, varme(148, 1284.4, 71, 43), 35), Maaler(2, "68412210", "KAM", 0x04, varme(64, 402.9, 62, 34), 35), Maaler(3, "50118834", "KAM", 0x0A, varme(38, 96.2, 13, 7.5), 35, status=0x04),
            Maaler(5, "10044871", "SEN", 0x16, vann(8841.2), 8), Maaler(6, "10044905", "SEN", 0x06, vann(2114.6), 8), Maaler(10, "23117604", "ABB", 0x02, el(4418.7), 32, flere=el2),
            Maaler(7, "11223344", "SON", 0x07, vann(118.1), 14), Maaler(7, "11229001", "SON", 0x07, vann(96.4), 14), Maaler(0, "71400093", "ITW", 0x04, varme(12, 31.7, 55, 38), 12)]


class Buss:
    def __init__(self, maalere: Optional[List[Maaler]] = None, treg: float = 0.02):
        self.maalere, self.treg = maalere if maalere is not None else anlegg(), treg
        self.sett: Dict[str, int] = {}
        self.server: Optional[asyncio.AbstractServer] = None
        self.tilkoblet = 0
        self.dod = False                      # the bus has lost its power: the converter is there, the meters are not

    async def start(self, port: int = 0, vert: str = "127.0.0.1") -> int:
        self.server = await asyncio.start_server(self._en, vert, port)
        return self.server.sockets[0].getsockname()[1]

    async def stopp(self) -> None:
        if self.server:
            self.server.close()

    def _svar(self, r: bytes) -> List[bytes]:
        if self.dod:
            return []
        if len(r) == 5:
            c, a = r[1], r[2]
            slag = "nke" if c == 0x40 else "ud2" if c in (0x5B, 0x7B) else f"annet {c:02X}"
            self.sett[slag] = self.sett.get(slag, 0) + 1
            if slag == "nke":
                if a == 253:
                    for m in self.maalere:
                        m.valgt = False
                    return []
                return [b"\xE5" for m in self.maalere if m.adr == a or a == 254]
            if slag == "ud2":
                hvem = [m for m in self.maalere if (m.valgt if a == 253 else m.adr == a or a == 254)]
                return [m.telegram(c == 0x7B) for m in hvem]
            return []
        ci = r[6]
        slag = "velg" if ci == 0x52 else f"annet {ci:02X}"
        self.sett[slag] = self.sett.get(slag, 0) + 1
        if slag != "velg":
            return []
        for m in self.maalere:
            m.valgt = m.passer(r[7:15])
        return [b"\xE5" for m in self.maalere if m.valgt]

    async def _en(self, r: asyncio.StreamReader, w: asyncio.StreamWriter) -> None:
        self.tilkoblet += 1
        try:
            while True:
                b = await r.readexactly(1)
                if b == b"\x10":
                    ramme = b + await r.readexactly(4)
                elif b == b"\x68":
                    h = await r.readexactly(3)
                    ramme = b + h + await r.readexactly(h[0] + 2)
                else:
                    continue
                svar = self._svar(ramme)
                if not svar:
                    continue
                await asyncio.sleep(self.treg)
                if len(svar) == 1:
                    w.write(svar[0])
                else:                                   # two at once: what comes through is neither of them
                    n = max(len(x) for x in svar)
                    w.write(bytes(x & y for x, y in zip(svar[0].ljust(n, b"\xFF"), svar[1].ljust(n, b"\xFF"))) if n > 1 else b"\xE5\xE5")
                await w.drain()
        except (asyncio.IncompleteReadError, OSError):
            pass
        finally:
            w.close()


async def main(port: int) -> None:
    b = Buss()
    print("M-Bus simulator on 127.0.0.1:%d" % await b.start(port), flush=True)
    await asyncio.Event().wait()


if __name__ == "__main__":
    asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 11001))
