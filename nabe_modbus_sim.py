"""
A Modbus TCP server for testing NABE without a plant: units with registers, bits, identification and the quirks
of real gateways (a unit with nothing behind it, a unit that never answers). It answers reads only, and records
every write function it is sent, so a test can check that NABE never sent one.

    python nabe_modbus_sim.py [port]          # default 1502, for trying NABE by hand
"""
from __future__ import annotations

import asyncio
import math
import struct
import sys
import time
from typing import Callable, Dict, List, Optional, Union

from nabe_modbus import crc16

Value = Union[int, Callable[[], int]]


class SimUnit:
    def __init__(self, vendor: str = "NABE Sim", product: str = "Room controller", revision: str = "1.0",
                 holding: Optional[Dict[int, Value]] = None, input_: Optional[Dict[int, Value]] = None,
                 coils: Optional[Dict[int, bool]] = None, discrete: Optional[Dict[int, bool]] = None,
                 identification: bool = True, server_id: bool = True):
        self.vendor, self.product, self.revision = vendor, product, revision
        self.holding, self.input = holding or {}, input_ or {}
        self.coils, self.discrete = coils or {}, discrete or {}
        self.identification, self.server_id = identification, server_id

    @staticmethod
    def _v(v: Value) -> int:
        return int(v() if callable(v) else v) & 0xFFFF


class ModbusSim:
    def __init__(self, units: Dict[int, SimUnit], empty: Optional[List[int]] = None, silent: Optional[List[int]] = None,
                 answer_any_unit: bool = False, rtu: bool = False, room: int = 0):
        self.units = units
        self.room = room                       # how many it serves at a time, where 0 is all of them: the rest get in, and no answer until somebody leaves
        self.rtu = rtu                         # RTU frames (unit, PDU, CRC) in the TCP stream: a serial gateway that passes bytes through
        self.empty = set(empty or [])          # a gateway's "no device at this unit": exception 0x0B
        self.silent = set(silent or [])        # never answers
        self.answer_any_unit = answer_any_unit
        self.writes_received: List[int] = []   # function codes of any write that arrived
        self.requests = 0
        self.connections = 0                   # clients connected now
        self._server: Optional[asyncio.AbstractServer] = None
        self.port = 0

    async def start(self, host: str = "127.0.0.1", port: int = 0) -> int:
        self._server = await asyncio.start_server(self._client_rtu if self.rtu else self._client, host, port)
        self.port = self._server.sockets[0].getsockname()[1]
        return self.port

    async def stop(self) -> None:
        if self._server:
            self._server.close()
            await self._server.wait_closed()

    async def _client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        while self.room and self.connections >= self.room:
            await asyncio.sleep(0.02)
        self.connections += 1
        try:
            while True:
                head = await reader.readexactly(7)
                txn, _proto, length, unit = struct.unpack("!HHHB", head)
                pdu = await reader.readexactly(length - 1)
                self.requests += 1
                if unit in self.silent:
                    continue
                out = self._answer(unit, pdu)
                if out is not None:
                    writer.write(struct.pack("!HHHB", txn, 0, len(out) + 1, unit) + out)
                    await writer.drain()
        except (asyncio.IncompleteReadError, ConnectionError, OSError):
            pass
        finally:
            self.connections -= 1
            writer.close()

    async def _client_rtu(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            while True:
                head = await reader.readexactly(2)                  # unit, function
                unit, fn = head
                rest = await reader.readexactly({0x11: 2, 0x2B: 5}.get(fn, 6))
                frame = head + rest
                if crc16(frame[:-2]) != int.from_bytes(frame[-2:], "little"):
                    continue                                        # a device stays silent on a bad frame
                self.requests += 1
                if unit in self.silent:
                    continue
                out = self._answer(unit, frame[1:-2])
                if out is None:
                    continue
                resp = bytes([unit]) + out
                writer.write(resp + crc16(resp).to_bytes(2, "little"))
                await writer.drain()
        except (asyncio.IncompleteReadError, ConnectionError, OSError):
            pass
        finally:
            writer.close()

    @staticmethod
    def _exc(fn: int, code: int) -> bytes:
        return bytes([fn | 0x80, code])

    def _answer(self, unit: int, pdu: bytes) -> Optional[bytes]:
        fn = pdu[0]
        if fn in (5, 6, 15, 16, 22, 23):
            self.writes_received.append(fn)
            return self._exc(fn, 0x01)
        if unit in self.empty:
            return self._exc(fn, 0x0B)
        u = self.units.get(unit) or (next(iter(self.units.values())) if self.answer_any_unit and self.units else None)
        if u is None:
            return self._exc(fn, 0x0B) if self.empty else None
        if fn in (3, 4):
            start, count = struct.unpack("!HH", pdu[1:5])
            table = u.holding if fn == 3 else u.input
            if not 1 <= count <= 125:
                return self._exc(fn, 0x03)
            vals = []
            for a in range(start, start + count):
                if a not in table:
                    return self._exc(fn, 0x02)
                vals.append(SimUnit._v(table[a]))
            return bytes([fn, count * 2]) + struct.pack(f"!{count}H", *vals)
        if fn in (1, 2):
            start, count = struct.unpack("!HH", pdu[1:5])
            table = u.coils if fn == 1 else u.discrete
            if not 1 <= count <= 2000:
                return self._exc(fn, 0x03)
            bits = []
            for a in range(start, start + count):
                if a not in table:
                    return self._exc(fn, 0x02)
                bits.append(table[a])
            data = bytearray((count + 7) // 8)
            for i, b in enumerate(bits):
                if b:
                    data[i // 8] |= 1 << (i % 8)
            return bytes([fn, len(data)]) + bytes(data)
        if fn == 0x11 and u.server_id:
            text = f"{u.vendor} {u.product}".encode()
            return bytes([0x11, len(text) + 1]) + text + b"\xff"
        if fn == 0x2B and len(pdu) >= 4 and pdu[1] == 0x0E and u.identification:
            objs = [(0, u.vendor), (1, "SIM-1"), (2, u.revision), (4, u.product)]
            body = b"".join(bytes([i, len(v)]) + v.encode() for i, v in objs)
            return bytes([0x2B, 0x0E, 0x01, 0x01, 0x00, 0x00, len(objs)]) + body
        return self._exc(fn, 0x01)


# ------------------------------------------------------------------ bus couplers
def busskobler(navn: str, lengder: List[int], ai: List[Value], ao: Optional[List[Value]] = None, di: str = "", do: str = "", fw: str = "B3.00",
               status: Value = 0, mer: Optional[Dict[int, Value]] = None) -> SimUnit:
    """A Beckhoff BK or EK on Modbus: the image of what stands on its rail, and what it says of itself. `lengder` is bits of analog out, analog in,
    digital out and digital in, and the bits are given as text, channel by channel."""
    t = f"{navn} {fw}".ljust(14, "\0").encode()
    d_i, d_o = [c == "1" for c in di], [c == "1" for c in do]
    hr: Dict[int, Value] = {a: 0 for a in [*range(0x100), *range(0x800, 0x900)]}
    hr.update({i: v for i, v in enumerate(ai)})
    hr.update({0x800 + i: v for i, v in enumerate(ao or [])})
    hr.update({0x1000 + i: t[2 * i] | t[2 * i + 1] << 8 for i in range(7)})
    hr.update({0x1010 + i: v for i, v in enumerate(lengder)})
    hr.update({0x100C: status, 0x1020: 1000, 0x1120: 1000, 0x1122: 1, 0x1123: 0, **(mer or {})})
    return SimUnit(vendor="", product="", holding=hr, input_={a: hr[a] for a in range(0x100)}, coils={i: v for i, v in enumerate(d_o)} | {i: False for i in range(len(d_o), 256)},
                   discrete={i: v for i, v in enumerate(d_i)} | {i: False for i in range(len(d_i), 256)}, identification=False, server_id=False)


class AdsSim:
    """What a Beckhoff coupler answers over ADS when it is asked for a table of its own: table 9 is the terminals on its rail. Anything else than
    reading, and anywhere else than in the coupler itself, is written down and turned away."""

    def __init__(self, tabell: List[int]):
        self.tabell, self.forbudt, self.lesinger = tabell, [], 0
        self._server: Optional[asyncio.AbstractServer] = None

    async def start(self, host: str, port: int) -> int:
        self._server = await asyncio.start_server(self._client, host, port)
        return self._server.sockets[0].getsockname()[1]

    async def stop(self) -> None:
        if self._server:
            self._server.close()
            await self._server.wait_closed()

    async def _client(self, r: asyncio.StreamReader, w: asyncio.StreamWriter) -> None:
        try:
            while True:
                n = struct.unpack("<HI", await r.readexactly(6))[1]
                b = await r.readexactly(n)
                port, (cmd, _flagg, _len, _feil, nr) = struct.unpack("<H", b[6:8])[0], struct.unpack("<HHIII", b[16:32])
                gruppe, sted, antall = struct.unpack("<III", b[32:44]) if len(b) >= 44 else (0, 0, 0)
                if cmd != 2 or port != 100 or gruppe or sted >> 16 != 9:
                    self.forbudt.append((cmd, port, gruppe, sted))
                    svar = struct.pack("<II", 0x702, 0)
                else:
                    self.lesinger += 1
                    ord_ = (self.tabell + [0] * 256)[sted & 0xFFFF:][:antall // 2]
                    svar = struct.pack("<II", 0, antall) + struct.pack(f"<{len(ord_)}H", *ord_)
                hode = b[8:16] + b[0:8] + struct.pack("<HHIII", cmd, 5, len(svar), 0, nr)
                w.write(struct.pack("<HI", 0, len(hode) + len(svar)) + hode + svar)
                await w.drain()
        except (asyncio.IncompleteReadError, ConnectionError, OSError):
            pass
        finally:
            w.close()


# Two rails as they stand in a building: one under a ventilation unit, and one in a cabinet with everything on it. 0x8402 is four outputs,
# 0x8801 eight inputs, and a terminal with eight analog channels is in the list twice.
SKINNE_A = [9000, 0x8402, 3208, 3208]
SKINNE_B = [9000, 0x8402, 0x8402, 0x8801, 0x8401, 4408, 4408, 3464, 3208, 3208, 0x8202]


def skinne_a(kanal: Optional[Callable[[], List[int]]] = None) -> SimUnit:
    """Four outputs, and eight inputs for temperature with three sensors on them. The fourth channel shows its own number: somebody has asked it for
    a setting, and not let go."""
    ai = [0, 905, 0, 989, 0, 981, 0x88, 3208, 0, 1996, 0x42, 15000, 0x42, 15000, 0x42, 15000]
    return busskobler("BK9050", [256, 256, 4, 0], [(lambda i=i: kanal()[i]) for i in range(16)] if kanal else ai, ao=[0, 0, 0, 0, 0, 0, 0x88, 0], do="1000")


def skinne_b() -> SimUnit:
    """Digital out, digital in, eight outputs of 0 to 10 V, four inputs of 0 to 10 V and eight temperatures."""
    ut = [0, 32767, 0, 16383, 0, 0, 0, 9830, 0, 0, 0, 0, 0, 0, 0, 0]
    return busskobler("BK9050", [640, 640, 10, 12], [0] * 16 + [0, 16383, 0, 6553, 0, 0, 0, 16] + [0, 1870, 0, 2321, 0, 2151] + [0x42, 15000] * 5, ao=ut + [0] * 24, di="000000001000", do="1010000011")


def skinne_ek() -> SimUnit:
    """The same idea on EtherCAT terminals, where the coupler gives the list over Modbus: eight in, eight out, four of 0 to 10 V in, two out, four temperatures."""
    typer = [9000, 1008, 2008, 3064, 4002, 3204]
    return busskobler("EK9000", [32, 256, 8, 8], [0, 16383, 0, 32767, 1, 0, 0, 3276, 0, 214, 0, 198, 0x42, 8500, 0x41, 0x8001], ao=[16383, 3276], di="10010000", do="01000000", fw="V2.4",
                      mer={0x100C: 0, 0x1040: 1, **{0x6000 + i: (typer + [0] * 80)[i] for i in range(65)}})


def demo_units() -> Dict[int, SimUnit]:
    """Two units: a room controller with a temperature that drifts, and a meter with a float in swapped words."""
    t0 = time.time()
    def temp() -> int:                     # 21.0 degrees with a slow swing, in tenths
        return int(round((21.0 + 0.8 * math.sin((time.time() - t0) / 20.0)) * 10)) & 0xFFFF
    power = struct.unpack("!2H", struct.pack("!f", 12.5))      # 12.5 kW as ABCD words
    return {
        1: SimUnit(vendor="NABE Sim", product="Room controller", revision="1.2",
                   holding={0: temp, 1: 210, 2: 55, 3: 0b0000000000000101},
                   input_={0: 3, 1: 440}, coils={0: True, 1: False, 2: True}, discrete={0: False, 1: True}),
        2: SimUnit(vendor="NABE Sim", product="Energy meter", revision="3.0",
                   holding={0: power[1], 1: power[0], 2: 0xFFFF}, input_={0: 1234}),
    }


async def _main(port: int) -> None:
    sim = ModbusSim(demo_units(), empty=[9])
    await sim.start("0.0.0.0", port)
    print(f"Modbus simulator on port {sim.port}: unit 1 (room controller), unit 2 (meter), unit 9 empty", flush=True)
    await asyncio.Event().wait()


if __name__ == "__main__":
    try:
        asyncio.run(_main(int(sys.argv[1]) if len(sys.argv) > 1 else 1502))
    except KeyboardInterrupt:
        pass
