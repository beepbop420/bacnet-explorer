"""
Modbus TCP for NABE, read only.

This module has no function code that writes: not 5, 6, 15 or 16. It cannot change anything in a plant, by
construction, and the tests check that. What it does: finds Modbus servers (an asyncio connect sweep of port
502), finds the units behind them, asks them who they are (function 43/14, then 17, then a one-register read),
and reads registers and bits in blocks. A register map (a JSON file, or a CSV the technician already has) gives
the registers names, types, scale and units, and then every register reads as a point in the same shape as a
BACnet point, so the table, the watch list, recording, export and the schematic work without knowing the
difference.

The way around the Modbus gateways' quirks is the same one the field has settled on: a gateway answers
exception 0x0A or 0x0B for a unit with nothing behind it, which means "no device here", not "a device".
The protocol is public (the Modbus Application Protocol and the Modbus TCP implementation guide); the structure
of the scan was informed by the MIT-licensed HVAC-Network-Scanner by James Cupps.
"""
from __future__ import annotations

import asyncio
import csv
import functools
import io
import json
import math
import os
import re
import struct
import threading
import time
import zipfile
from pathlib import Path
from typing import Union, Any, Callable, Dict, Iterable, List, Optional, Sequence, Tuple
from xml.etree import ElementTree as ET

MODBUS_PORT = 502
# Units to try on a host. 0 is the broadcast address and is never used. 255 is what TCP-only gateways answer to.
COMMON_UNITS = [1, 2, 3, 4, 5, 10, 100, 247, 255]
# What a read may ask for. Nothing in this table writes.
READ_FUNCTIONS = {"coil": 1, "discrete": 2, "holding": 3, "input": 4}
FORBIDDEN_FUNCTIONS = (5, 6, 15, 16, 22, 23)
GATEWAY_NO_DEVICE = {0x0A, 0x0B}          # "path unavailable", "target failed to respond"
MAX_REGISTERS = 120                       # the standard allows 125 per read
MAX_BITS = 1900                           # the standard allows 2000 per read

# The BACnet name for each type of point, so the rest of NABE reads a Modbus point like any other.
OBJ_TYPE = {"input": "analog-input", "holding": "analog-value", "coil": "binary-value", "discrete": "binary-input"}
# Units the way a register map writes them, in the names NABE's tolkning and symbols know.
UNIT_NAMES = {
    "°c": "degrees-celsius", "c": "degrees-celsius", "degc": "degrees-celsius", "celsius": "degrees-celsius",
    "k": "kelvin", "%": "percent", "pct": "percent", "%rh": "percent-relative-humidity", "rh": "percent-relative-humidity",
    "pa": "pascals", "kpa": "kilopascals", "bar": "bars", "mbar": "millibars", "psi": "pounds-force-per-square-inch",
    "m3/h": "cubic-meters-per-hour", "m³/h": "cubic-meters-per-hour", "l/s": "liters-per-second", "l/min": "liters-per-minute",
    "ppm": "parts-per-million", "v": "volts", "a": "amperes", "w": "watts", "kw": "kilowatts", "mw": "megawatts", "kwh": "kilowatt-hours", "mwh": "megawatt-hours",
    "hz": "hertz", "rpm": "revolutions-per-minute", "s": "seconds", "min": "minutes", "h": "hours", "d": "days",
}


class ModbusError(Exception):
    """The connection or the answer was not usable."""


class ModbusIngen(ModbusError):
    """There was nobody to connect to."""


class ModbusException(ModbusError):
    """The server answered with an exception response (the function code with the high bit set)."""
    def __init__(self, function: int, code: int):
        super().__init__(f"Modbus exception {code:#04x} for function {function}")
        self.function, self.code = function, code


class ModbusClient:
    """One TCP connection to one Modbus server, used for every unit behind it, one request at a time."""

    def __init__(self, host: str, port: int = MODBUS_PORT, timeout: float = 2.0):
        self.host, self.port, self.timeout = host, int(port), float(timeout)
        self._reader: Optional[asyncio.StreamReader] = None
        self._writer: Optional[asyncio.StreamWriter] = None
        self._txn = 0
        self._lock = asyncio.Lock()
        self.count = 0                         # requests sent, for a budget
        self.pust, self._sist = 0.0, 0.0       # seconds to wait after an answer before the next question, for one that wants it so
        self.svarte: Dict[int, float] = {}     # when each unit was heard from last
        self.sagt: Dict[int, Tuple[str, int]] = {}              # something it has given an answer for: what it is asked when it goes silent
        self.hvil: Dict[int, Tuple[float, float, float]] = {}   # silent: when it is asked again, how long it rested, since when. -1 is the gateway itself
        self.nede = -1.0                       # when there was nobody to connect to

    # --- one that has stopped answering -------------------------------------
    def hviler(self, unit: int) -> bool:
        """It said nothing a moment ago, and is left alone for as long as this. The others on the line are not to wait for it."""
        naa = time.monotonic()
        return any(naa < self.hvil.get(u, (0.0, 0.0, 0.0))[0] for u in (unit, -1))

    def taus_siden(self, unit: int) -> Optional[float]:
        return next((self.hvil[u][2] for u in (unit, -1) if u in self.hvil), None)

    def la_hvile(self, unit: int, gateway: bool = False) -> None:
        u = -1 if gateway else unit
        _neste, lengde, siden = self.hvil.get(u, (0.0, 0.5, time.time()))
        lengde = min(16.0, 2 * lengde)
        self.hvil[u] = (time.monotonic() + lengde, lengde, siden)

    def _hort(self, unit: int, body: bytes) -> None:
        """It has said something, if it is only no. When the gateway says that it can not reach the unit, the unit has said nothing."""
        self.hvil.pop(-1, None)
        if not (body[0] & 0x80 and len(body) > 1 and body[1] in (0x0A, 0x0B)):
            self.svarte[unit] = time.monotonic()
            self.hvil.pop(unit, None)

    async def connect(self) -> None:
        await self.close()
        try:
            self._reader, self._writer = await asyncio.wait_for(
                asyncio.open_connection(self.host, self.port), self.timeout)
        except (OSError, asyncio.TimeoutError) as e:
            self.nede = time.monotonic()
            raise ModbusIngen(f"connect {self.host}:{self.port}: {e}") from e

    async def close(self) -> None:
        w, self._writer, self._reader = self._writer, None, None
        if w is not None:
            try:
                w.close()
                await asyncio.wait_for(w.wait_closed(), 1.0)
            except Exception:
                pass

    async def request(self, unit: int, pdu: bytes) -> bytes:
        """Send one PDU, return the PDU of the answer. Reconnects once when the server dropped the connection."""
        if not pdu or pdu[0] in FORBIDDEN_FUNCTIONS:
            raise ModbusError("this client does not write")
        self.count += 1
        async with self._lock:
            if self.pust and self._sist + self.pust > time.monotonic():
                await asyncio.sleep(self._sist + self.pust - time.monotonic())
            last: Optional[Exception] = None
            for attempt in (0, 1):
                try:
                    if self._writer is None:
                        await self.connect()
                    self._txn = (self._txn + 1) & 0xFFFF
                    txn = self._txn
                    self._writer.write(struct.pack("!HHHB", txn, 0, len(pdu) + 1, unit) + pdu)
                    await asyncio.wait_for(self._writer.drain(), self.timeout)
                    deadline = time.monotonic() + self.timeout
                    while True:
                        head = await self._read_exact(7, deadline)
                        got, proto, length, _unit = struct.unpack("!HHHB", head)
                        if length < 2 or length > 260:
                            raise ModbusError("bad frame length")
                        body = await self._read_exact(length - 1, deadline)
                        if proto == 0 and got == txn:
                            break           # an answer to something else (a late one) is skipped
                    break
                except asyncio.TimeoutError as e:
                    # The server is up but silent for this unit: asking again only waits out the same time.
                    await self.close()
                    raise ModbusError("timeout") from e
                except ModbusIngen:
                    raise                   # and so does connecting again to one that is not there
                except (OSError, ConnectionError, ModbusError) as e:
                    last = e
                    await self.close()
                    if attempt:
                        raise ModbusError(str(e)) from e
                finally:
                    self._sist = time.monotonic()
            else:
                raise ModbusError(str(last))
        self._hort(unit, body)
        if body[0] & 0x80:
            raise ModbusException(body[0] & 0x7F, body[1] if len(body) > 1 else 0)
        return body

    async def _read_exact(self, n: int, deadline: float) -> bytes:
        left = deadline - time.monotonic()
        if left <= 0:
            raise asyncio.TimeoutError()
        try:
            return await asyncio.wait_for(self._reader.readexactly(n), left)
        except asyncio.IncompleteReadError as e:
            raise ModbusError("connection closed") from e

    # --- reads -------------------------------------------------------------
    async def read_registers(self, unit: int, kind: str, start: int, count: int) -> List[int]:
        fn = READ_FUNCTIONS[kind]
        if fn not in (3, 4) or not 1 <= count <= 125:
            raise ModbusError("bad register read")
        body = await self.request(unit, struct.pack("!BHH", fn, start, count))
        if len(body) < 2 or body[1] != count * 2 or len(body) < 2 + count * 2:
            raise ModbusError("short register answer")
        self.sagt[unit] = (kind, start)
        return list(struct.unpack(f"!{count}H", body[2:2 + count * 2]))

    async def read_bits(self, unit: int, kind: str, start: int, count: int) -> List[bool]:
        fn = READ_FUNCTIONS[kind]
        if fn not in (1, 2) or not 1 <= count <= 2000:
            raise ModbusError("bad bit read")
        body = await self.request(unit, struct.pack("!BHH", fn, start, count))
        n = (count + 7) // 8
        if len(body) < 2 + n:
            raise ModbusError("short bit answer")
        self.sagt[unit] = (kind, start)
        return [bool(body[2 + i // 8] >> (i % 8) & 1) for i in range(count)]

    async def device_identification(self, unit: int) -> Dict[str, str]:
        """Function 43, MEI type 14: vendor, product code and revision, where the device keeps them."""
        body = await self.request(unit, bytes([0x2B, 0x0E, 0x01, 0x00]))
        return parse_device_identification(body)

    async def server_id(self, unit: int) -> Dict[str, Any]:
        """Function 17, report server ID, which older devices answer in place of function 43."""
        body = await self.request(unit, bytes([0x11]))
        n = body[1] if len(body) > 1 else 0
        data = body[2:2 + n]
        text = re.sub(r"[^\x20-\x7e]+", " ", data.decode("latin-1")).strip()
        return {"server_id": data.hex(), "text": text}


def crc16(data: bytes) -> int:
    """The Modbus CRC-16 (polynomial 0xA001), sent low byte first."""
    crc = 0xFFFF
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if crc & 1 else crc >> 1
    return crc


class RtuClient(ModbusClient):
    """Modbus RTU: the unit, the PDU and a CRC, with no header. Over a TCP socket to a serial gateway that passes
    the bytes through, or on a serial port (RS-485 on the bus, USB adapter on the PC). One master, one request at a
    time. Serial needs pyserial, which is loaded when a port is opened and not before."""

    def __init__(self, host: str = "", port: int = MODBUS_PORT, timeout: float = 2.0, serial_port: Optional[str] = None,
                 baud: int = 19200, parity: str = "N", stopbits: int = 1, bytesize: int = 8):
        super().__init__(host, port, timeout)
        self.serial_port, self.baud, self.parity, self.stopbits, self.bytesize = serial_port, int(baud), parity, int(stopbits), int(bytesize)
        self._ser: Any = None

    async def connect(self) -> None:
        await self.close()
        if not self.serial_port:
            await super().connect()
            return
        try:
            import serial
        except ImportError as e:
            self.nede = time.monotonic()
            raise ModbusIngen("pyserial is not installed, so NABE cannot open a serial port") from e
        try:
            self._ser = await asyncio.to_thread(
                lambda: serial.serial_for_url(self.serial_port, baudrate=self.baud, bytesize=self.bytesize, parity=self.parity,
                                              stopbits=self.stopbits, timeout=0.05, write_timeout=1.0))
        except Exception as e:
            self.nede = time.monotonic()
            raise ModbusIngen(f"serial port {self.serial_port}: {e}") from e

    async def close(self) -> None:
        ser, self._ser = self._ser, None
        if ser is not None:
            try:
                await asyncio.to_thread(ser.close)
            except Exception:
                pass
        await super().close()

    @property
    def _open(self) -> bool:
        return self._ser is not None if self.serial_port else self._writer is not None

    async def _write(self, frame: bytes) -> None:
        if self.serial_port:
            await asyncio.sleep(max(0.004, 40.0 / self.baud))          # the silent interval of 3.5 characters between frames
            await asyncio.to_thread(self._ser.reset_input_buffer)
            await asyncio.to_thread(self._ser.write, frame)
        else:
            self._writer.write(frame)
            await asyncio.wait_for(self._writer.drain(), self.timeout)

    async def _take(self, n: int, deadline: float) -> bytes:
        if not self.serial_port:
            return await self._read_exact(n, deadline)
        buf = b""
        while len(buf) < n:
            if time.monotonic() >= deadline:
                raise asyncio.TimeoutError()
            buf += await asyncio.to_thread(self._ser.read, n - len(buf))
        return buf

    async def _take_idle(self, deadline: float) -> bytes:
        """What else arrives until the line has been quiet for a moment: an answer whose length cannot be known beforehand."""
        out = b""
        gap = 0.06 if self.serial_port else 0.15
        while len(out) < 250:
            try:
                if self.serial_port:
                    more = await asyncio.to_thread(self._ser.read, 64)
                    if not more:
                        break
                    out += more
                else:
                    out += await asyncio.wait_for(self._reader.read(64), gap)
            except asyncio.TimeoutError:
                break
            if time.monotonic() >= deadline:
                break
        return out

    async def request(self, unit: int, pdu: bytes) -> bytes:
        if not pdu or pdu[0] in FORBIDDEN_FUNCTIONS:
            raise ModbusError("this client does not write")
        frame = bytes([unit]) + pdu
        frame += struct.pack("<H", crc16(frame))
        self.count += 1
        async with self._lock:
            for attempt in (0, 1):
                try:
                    if not self._open:
                        await self.connect()
                    await self._write(frame)
                    deadline = time.monotonic() + self.timeout
                    head = await self._take(3, deadline)
                    fn = head[1]
                    if fn & 0x80:
                        rest = await self._take(2, deadline)
                    elif fn in (1, 2, 3, 4, 0x11):
                        rest = await self._take(head[2] + 2, deadline)
                    else:
                        rest = await self._take_idle(deadline)
                    full = head + rest
                    if len(full) < 5 or crc16(full[:-2]) != struct.unpack("<H", full[-2:])[0]:
                        raise ModbusError("bad CRC in the answer")
                    if full[0] != unit:
                        raise ModbusError(f"the answer is from unit {full[0]}, not {unit}")
                    body = full[1:-2]
                    break
                except asyncio.TimeoutError as e:
                    if not self.serial_port:
                        await self.close()
                    raise ModbusError("timeout") from e
                except ModbusIngen:
                    raise
                except (OSError, ConnectionError, ModbusError) as e:
                    if not self.serial_port:
                        await self.close()
                    if attempt or "CRC" in str(e):
                        raise ModbusError(str(e)) from e
            else:
                raise ModbusError("no answer")
        self._hort(unit, body)
        if body[0] & 0x80:
            raise ModbusException(body[0] & 0x7F, body[1] if len(body) > 1 else 0)
        return body


def parse_device_identification(body: bytes) -> Dict[str, str]:
    """The objects of a function 43/14 answer, by their standard names."""
    names = {0: "vendor", 1: "product_code", 2: "revision", 3: "vendor_url", 4: "product_name", 5: "model_name", 6: "application"}
    out: Dict[str, str] = {}
    if len(body) < 7 or body[0] != 0x2B or body[1] != 0x0E:
        return out
    n_objects, pos = body[6], 7
    for _ in range(n_objects):
        if pos + 2 > len(body):
            break
        oid, ln = body[pos], body[pos + 1]
        value = body[pos + 2:pos + 2 + ln].decode("latin-1", "replace")
        out[names.get(oid, f"object_{oid}")] = re.sub(r"[^\x20-\x7e]+", " ", value).strip()
        pos += 2 + ln
    return out


# ----------------------------------------------------------------- scanning
async def tcp_sweep(hosts: Sequence[str], port: int = MODBUS_PORT, timeout: float = 0.8, concurrency: int = 256) -> List[str]:
    """The hosts with something listening on the port."""
    sem = asyncio.Semaphore(concurrency)
    open_: List[str] = []

    async def one(h: str):
        async with sem:
            try:
                _r, w = await asyncio.wait_for(asyncio.open_connection(h, port), timeout)
            except (OSError, asyncio.TimeoutError):
                return
            open_.append(h)
            w.close()
    await asyncio.gather(*[one(h) for h in hosts])
    return sorted(open_, key=lambda x: tuple(int(p) for p in x.split(".")) if re.fullmatch(r"[\d.]+", x) else (0,))


async def probe_unit(client: ModbusClient, unit: int) -> Optional[Dict[str, Any]]:
    """Is there a device at this unit, and who is it? Each step happens only if the unit is there: behind a
    gateway every request to an empty unit is a timeout on the serial bus."""
    return (await probe_unit2(client, unit))[0]


async def probe_unit2(client: ModbusClient, unit: int, quick: bool = False):
    """(what answered or None, whether it was silence).

    One register is asked for first: a unit that is there gives it, or says that it has no such register. Who it is, is asked only of
    those that are there. It used to be the other way round. A unit that does not know function 43 says nothing to it, a gateway spends
    a second of its serial bus on that nothing, and the answer to the plain question came after the scan had stopped listening: unit 2
    behind a gateway without a unit 1 was never found. `quick` is for the units after the first, which are not asked by function 17."""
    via = ""
    # Behind a busy serial gateway a unit that is there answers 0x0B now and then, so that answer is asked twice.
    for forsok in range(2):
        try:
            await client.read_registers(unit, "holding", 0, 1)
            via = "holding_read"
            break
        except ModbusException as e:
            if e.code == 0x0B:
                client.bak_gateway = True       # only a gateway says that
                if not forsok:
                    continue
            if e.code in GATEWAY_NO_DEVICE:
                return None, False
            via = "exception_response"          # a device that says "no such register" is alive
            break
        except ModbusError:
            return None, True
    try:
        ident = await client.device_identification(unit)
        return {"via": "device_identification", **(ident or {})}, False
    except ModbusException:
        pass                                    # function 43 is optional; one that refuses it is a device all the same
    except ModbusError:
        return {"via": via}, False              # and one that is silent to it is not asked another question it may not know
    if not quick:
        try:
            sid = await client.server_id(unit)
            return {"via": "report_server_id", "product_name": sid.get("text") or ""}, False
        except ModbusError:
            pass
    return {"via": via}, False


async def scan_host(host: str, port: int = MODBUS_PORT, units: Optional[Iterable[int]] = None, timeout: float = 1.0,
                    framing: str = "tcp", progress=None, on_found=None, first: Optional[Iterable[int]] = None, patient: bool = True, after=None,
                    client: Optional[ModbusClient] = None) -> List[Dict[str, Any]]:
    """The units that answer on one host. A device that ignores the unit and answers the same for all of them
    is reported once, not nine times. `framing` is "tcp" (Modbus TCP) or "rtu" (RTU bytes in a TCP socket).
    Without `units` a few common ids are asked first, and behind a gateway then every id 1-247.
    `progress(unit, round, found)` is told what is being asked, and `on_found(device)` gets each unit as soon as it
    answers, since the whole range takes minutes. `first` are the units that answered here before: they are asked
    before anything else. A host that is silent for the common ids is asked further when `patient`: not where a firewall answers for
    a whole range that the port is open. `after(client, devices)` gets to ask its own questions on the same connection before it is closed:
    there are units with room for one at a time, which let nobody in for a second after the last one has left (Komfovent C5). `client` is
    a connection somebody has to the host already, which is used and left as it was: to such a unit there is no other way in."""
    theirs, client = client, client or (ModbusClient(host, port, timeout) if framing != "rtu" else RtuClient(host, port, timeout))
    before = client.timeout
    try:
        found = await _scan_units(client, units, timeout, lambda f: device_record(host, port, f, "mr" if framing == "rtu" else "mb"), progress, on_found, first, patient, close=after is None and not theirs)
        if after and found:
            try:
                await after(client, found)
            except ModbusError:
                pass
        return found
    finally:
        client.timeout = before
        if not theirs:
            await client.close()


async def scan_serial(port: str, baud: int = 19200, parity: str = "N", stopbits: int = 1, units: Optional[Iterable[int]] = None,
                      timeout: float = 0.6, progress=None, on_found=None) -> List[Dict[str, Any]]:
    """The units that answer on a serial bus, one question at a time: a serial bus has one master and a slow line."""
    client = RtuClient("", 0, timeout, serial_port=port, baud=baud, parity=parity, stopbits=stopbits)
    await client.connect()                 # a port that cannot be opened is said, not taken for an empty bus
    await client.close()
    # On the bus itself nobody stands between, so a silence is an answer and is not asked again
    return await _scan_units(client, units or range(1, 33), timeout, lambda f: serial_record(port, baud, parity, stopbits, f), progress, on_found, patient=False)


async def _answers(client: ModbusClient, unit: int, kind: str) -> Optional[str]:
    """One plain read of register 0: anything but silence and the gateway saying there is nobody means a unit is there."""
    try:
        await client.read_registers(unit, kind, 0, 1)
        return f"{kind}_read"
    except ModbusException as e:
        return None if e.code in GATEWAY_NO_DEVICE else "exception_response"
    except ModbusError:
        return None


# Unit ids nobody sets on a real device. Behind a gateway they answer "nobody there".
ODD_UNITS = (173, 211, 149, 239)


async def _block(client: ModbusClient, unit: int) -> Optional[Tuple[int, ...]]:
    """The first holding registers: settings, which stand still between two reads."""
    for count in (20, 1):
        try:
            return tuple(await client.read_registers(unit, "holding", 0, count))
        except ModbusException as e:
            if e.code in GATEWAY_NO_DEVICE:
                return None
        except ModbusError:
            return None
    return None


async def _is_coupler(client: ModbusClient, unit: int) -> bool:
    """A bus coupler says itself what it is, and there is nobody behind it. A lost answer is not a no: it may be busy being read by NABE at the
    same time, so it is asked again after a moment."""
    from nabe_kobler import hvem
    for n in range(3):
        if n:
            await asyncio.sleep(0.4)
        try:
            return bool(await hvem(client, unit))
        except ModbusError:
            continue
    return False


class _Alene(Exception):
    """All the units found so far were the same device."""


async def _ignores_unit(client: ModbusClient, unit: int) -> bool:
    """A device on its own TCP address that answers whatever unit it is asked for (Swegon GOLD among them) would
    otherwise be listed 247 times. Two odd ids that both answer with the same settings as a found one give it away.

    The first registers of a controller or a bus coupler are its sensors, and they do not stand still: a WAGO 750-831 was one device in one
    scan and 165 in the next, by what its inputs did in between. So where the numbers differ it is not the numbers that decide, but who
    answers: four odd ids that all have something to say, where nobody has said there is a gateway, or a coupler that says itself what it is.

    The answer decides whether the list gets one line or two hundred, so it is not hurried: a coupler on the far side of a VPN lost one
    question of the ones asked with half a second to answer, and was several devices from then on."""
    tid = client.timeout
    client.timeout = max(tid, 1.5)
    try:
        return await _is_coupler(client, unit) or await _same_for_all(client, unit)
    finally:
        client.timeout = tid


async def _same_for_all(client: ModbusClient, unit: int) -> bool:
    ours = await _block(client, unit)
    if ours is None:
        return False
    andre = []
    for u in ODD_UNITS[:2]:
        andre.append(await _block(client, u))
        if andre[-1] is None:
            break
    if all(b == ours for b in andre):
        return True
    if getattr(client, "bak_gateway", False):
        return False
    return None not in andre and None not in [await _block(client, u) for u in ODD_UNITS[2:]]


async def _scan_units(client: ModbusClient, units: Optional[Iterable[int]], timeout: float, make, progress=None,
                      on_found=None, first: Optional[Iterable[int]] = None, patient: bool = True, close: bool = True) -> List[Dict[str, Any]]:
    """Which units answer behind one connection. Without `units` the common ids are asked first. When there turns out to
    be more than one unit, or a gateway, the whole range 1-247 is asked: a plant puts its units on whatever ids it likes.
    A list given by the caller is asked in full.

    A serial bus behind a gateway loses questions: units that are there answer "nobody" one time in four to ten, whatever
    the pace. So there the silent ids are asked again, with holding and input registers in turn: four times in all for
    ids up to 64 (where units nearly always are, and for a list the caller gave), twice for the rest."""
    auto = units is None
    units = [u for u in (units or COMMON_UNITS) if 1 <= int(u) <= 255]
    found: List[Dict[str, Any]] = []
    stille = 0
    taus_foerst = False
    voksent_tid = client.timeout

    def alike() -> bool:
        return len({(f.get("vendor"), f.get("product_code"), f.get("product_name"), f.get("via")) for f in found}) == 1

    meldt: set = set()
    tvilt = 4

    def meld() -> None:
        for f in found:
            # 255 beside other units is often the gateway itself, or one of them asked by another number:
            # it is not told of before the check at the end has had its say
            if f["unit"] == 255 and (getattr(client, "bak_gateway", False) or len(found) > 1):
                continue
            if on_found and f["unit"] not in meldt:
                meldt.add(f["unit"])
                on_found(make(f))

    async def add(u: int, kind: str) -> None:
        t0 = time.monotonic()
        via = await _answers(client, u, kind)
        if via:
            ident: Dict[str, Any] = {}
            try:
                ident = await client.device_identification(u) or {}
            except ModbusError:
                pass
            found.append({"unit": u, "rtt_ms": round((time.monotonic() - t0) * 1000), **ident,
                          "via": "device_identification" if ident else via})
            # The check further down is made once, and a line that is down for that second gives a wrong answer. So a list that grows is doubted
            # again, at 4, 8, 16 and so on: two hundred units that are one device were the price of one lost answer.
            nonlocal tvilt
            if auto and len(found) >= tvilt:
                tvilt = 2 * len(found)
                if await _ignores_unit(client, found[0]["unit"]):
                    raise _Alene
            meld()

    try:
        # A gateway often has room for one or two at a time, and somebody has just been in to see whether the door was open.
        for forsok in range(3):
            if client._writer is not None:
                break                           # somebody was in already
            try:
                await client.connect()
                break
            except (ModbusError, OSError, asyncio.TimeoutError):
                if forsok == 2:
                    raise ModbusError("no connection")
                await asyncio.sleep(0.6 * (forsok + 1))
        # The units that answered here last time, before anything else: they are in the list within seconds. Only where
        # there were several, so a plain device that answers every id is still seen for what it is.
        known = [u for u in dict.fromkeys(first or []) if 1 <= int(u) <= 247]
        if auto and len(known) >= 2 and await (_ignores_unit if len(known) >= 6 else _is_coupler)(client, known[0]):
            known = []                          # they were one device all the time, written down by an earlier scan that did not see it
        if auto and len(known) >= 2:
            client.timeout = max(voksent_tid, 1.5)
            for runde, kind in enumerate(("holding", "input", "holding", "input"), 1):
                har = {f["unit"] for f in found}
                for u in known:
                    if u not in har:
                        if progress:
                            progress(u, runde, len(found))
                        await add(u, kind)
            client.timeout = voksent_tid
        for i, u in enumerate(units):
            if any(f["unit"] == u for f in found):
                continue
            t0 = time.monotonic()
            if i:
                # The first unit gets the full wait, and so do the next ones until somebody has answered: what is silent may be a gateway
                # that is still waiting for the one before. After that a short one, longer behind a gateway with a serial bus.
                client.timeout = min(voksent_tid, 1.0 if getattr(client, "bak_gateway", False) or not found or taus_foerst else 0.5)
            if progress:
                progress(u, 1, len(found))
            info, var_stille = await probe_unit2(client, u, quick=bool(i))
            if info is not None:
                # Somebody was silent before it, so the unit id means something here: this is a bus with several places on it
                taus_foerst = taus_foerst or stille > 0
                found.append({"unit": u, "rtt_ms": round((time.monotonic() - t0) * 1000), **info})
                stille = 0
            elif var_stille:
                stille += 1
            else:
                stille = 0
            if getattr(client, "bak_gateway", False):
                meld()          # behind a gateway each unit is its own device and can be told of at once
            # The common ids only: two silences in a row after something answered, and the rest of them would only be more
            # waiting. A list asked for is asked in full, and so is a gateway.
            # Where the port is open and nobody has answered yet, all the common ids are asked: unit 5 can be the only one.
            if auto and not getattr(client, "bak_gateway", False) and ((found and not taus_foerst and stille >= 2) or (not patient and not found and stille >= 3)):
                break
        gateway = getattr(client, "bak_gateway", False)
        if found and len(units) >= 3 and await _ignores_unit(client, found[0]["unit"]):
            one = {**found[0], "answers_any_unit": True}
            if on_found:
                on_found(make(one))             # said again when it is known from before: this time it says that it is alone
            return [make(one)]
        # A plain device that ignores the unit id answers everything alike: there is nothing more to look for
        svarer_alt = not gateway and len(units) >= 3 and len(found) == len(units) and alike()
        if not svarer_alt:
            meld()
        mistet = len(found)
        if not gateway and (taus_foerst or not found) and patient:
            # A gateway that says nothing about the units it does not have, and is busy with that nothing for a while. The question after
            # it is answered late then, or lost, so those that were silent are asked again: with a longer wait and twice when they are
            # few, and once when somebody has asked for a whole range.
            faa = len(units) <= 12
            client.timeout = voksent_tid * (1.5 if faa else 1)
            for kind in ("input", "holding") if faa and not auto else ("input",):
                for u in units:
                    if not any(f["unit"] == u for f in found):
                        if progress:
                            progress(u, 2, len(found))
                        await add(u, kind)
        if auto and patient and not gateway and (taus_foerst or not found):
            # Every silence costs a second, so only the low ids are asked, where units are set: half a minute. A gateway that has just been
            # seen to lose a question is asked again. Higher ids are for whoever knows them.
            client.timeout = min(voksent_tid, 1.0)
            mistet = len(found) > mistet
            for runde, kind in ((2, "holding"), (3, "input")):
                if runde == 3 and not mistet:
                    break
                for u in range(1, 33):
                    if u in units or any(f["unit"] == u for f in found):
                        continue
                    if progress:
                        progress(u, runde, len(found))
                    await add(u, kind)
        elif not svarer_alt and (gateway or (auto and len(found) >= 2)):
            # A gateway says "nobody there" within a second; waiting longer keeps a slow unit from being taken for none
            client.timeout = max(voksent_tid, 1.5) if gateway else min(voksent_tid, 0.5)
            slag = ("holding", "input", "holding", "input") if gateway else ("holding",)
            # The low ids first, with all their rounds: that is where units are, so they are in the list within the first
            # minute. The rest of the range after, with two rounds.
            if not auto:
                plan = [(units, slag)]
            elif gateway:
                plan = [(range(1, 65), slag), (range(65, 248), slag[:2])]
            else:
                plan = [(range(1, 248), slag)]
            for ider, runde, kind in [(ider, r, k) for ider, ks in plan for r, k in enumerate(ks, 1)]:
                har = {f["unit"] for f in found}
                for u in ider:
                    if u in har or (runde == 1 and u in units):
                        continue
                    if progress:
                        progress(u, runde + 1, len(found))
                    await add(u, kind)
    except _Alene:
        one = {**found[0], "answers_any_unit": True}
        if on_found:
            on_found(make(one))
        return [make(one)]
    except ModbusError:
        pass
    finally:
        client.timeout = voksent_tid
        if close:
            await client.close()
    if not getattr(client, "bak_gateway", False) and len(units) >= 3 and len(found) == len(units) and alike():
        found = [{**found[0], "answers_any_unit": True}]
    if len(found) > 1 and any(f["unit"] == 255 for f in found):
        # 255 that shows the same settings as another unit is that unit asked by another number
        if client._writer is None:
            await client.connect()
        try:
            last = await _block(client, 255)
            if last is not None and any([await _block(client, f["unit"]) == last for f in found if f["unit"] != 255][:1]):
                found = [f for f in found if f["unit"] != 255]
        finally:
            if close:
                await client.close()
    if getattr(client, "bak_gateway", False) and len(found) > 1:
        found = [f for f in found if f["unit"] != 255]
    return [make(f) for f in sorted(found, key=lambda f: f["unit"])]


def device_address(host: str, port: int, unit: int, scheme: str = "mb") -> str:
    return f"{scheme}:{host}:{port}/{unit}"


def serial_address(port: str, baud: int, parity: str, stopbits: int, unit: int) -> str:
    return f"ms:{port}@{baud}-8{parity}{stopbits}/{unit}"


def parse_address(address: str) -> Optional[Tuple[str, int, int]]:
    """mb:192.168.1.5:502/3 -> ("192.168.1.5", 502, 3), and None for anything else (also for RTU and serial)."""
    m = re.fullmatch(r"mb:([^:/]+):(\d+)/(\d+)", str(address))
    return (m.group(1), int(m.group(2)), int(m.group(3))) if m else None


def parse_any(address: str) -> Optional[Dict[str, Any]]:
    """Any Modbus address: mb:host:port/unit (TCP), mr:host:port/unit (RTU over TCP), ms:COM3@19200-8N1/unit (serial)."""
    a = str(address)
    m = re.fullmatch(r"m([br]):([^:/]+):(\d+)/(\d+)", a)
    if m:
        scheme = "m" + m.group(1)
        return {"scheme": scheme, "framing": "tcp" if scheme == "mb" else "rtu", "host": m.group(2), "port": int(m.group(3)),
                "unit": int(m.group(4)), "key": f"{scheme}:{m.group(2)}:{m.group(3)}"}
    m = re.fullmatch(r"ms:([A-Za-z0-9_./:\\-]+)@(\d+)-(\d)([NEO])(\d)/(\d+)", a)
    if m:
        return {"scheme": "ms", "framing": "rtu", "serial": m.group(1), "baud": int(m.group(2)), "parity": m.group(4),
                "stopbits": int(m.group(5)), "unit": int(m.group(6)), "key": f"ms:{m.group(1)}@{m.group(2)}-{m.group(3)}{m.group(4)}{m.group(5)}"}
    return None


def make_client(p: Dict[str, Any], timeout: float = 2.5) -> ModbusClient:
    if p["scheme"] == "mb":
        return ModbusClient(p["host"], p["port"], timeout)
    if p["scheme"] == "mr":
        return RtuClient(p["host"], p["port"], timeout)
    return RtuClient("", 0, max(timeout, 1.0), serial_port=p["serial"], baud=p["baud"], parity=p["parity"], stopbits=p["stopbits"])


def serial_record(port: str, baud: int, parity: str, stopbits: int, found: Dict[str, Any]) -> Dict[str, Any]:
    unit = int(found["unit"])
    name = " ".join(x for x in (found.get("vendor"), found.get("product_name") or found.get("model_name") or found.get("product_code")) if x)
    return {
        "address": serial_address(port, baud, parity, stopbits, unit), "ip": port, "port": baud, "unit": unit,
        "device_instance": unit, "protocol": "modbus", "object_name": name or f"Modbus {port} #{unit}",
        "vendor_name": found.get("vendor") or "", "model_name": found.get("product_name") or found.get("model_name") or found.get("product_code") or "",
        "firmware": found.get("revision") or "", "detected_via": found.get("via"), "answers_any_unit": bool(found.get("answers_any_unit")),
        "serial": True,
    }


def serial_ports() -> List[Dict[str, str]]:
    """The serial ports of this PC, or [] when pyserial is not there or no port is."""
    try:
        from serial.tools import list_ports
    except ImportError:
        return []
    return [{"port": p.device, "name": p.description or p.device} for p in list_ports.comports()]


def device_record(host: str, port: int, found: Dict[str, Any], scheme: str = "mb") -> Dict[str, Any]:
    unit = int(found["unit"])
    name = " ".join(x for x in (found.get("vendor"), found.get("product_name") or found.get("model_name") or found.get("product_code")) if x)
    return {
        "address": device_address(host, port, unit, scheme), "ip": host, "port": port, "unit": unit,
        "device_instance": unit, "protocol": "modbus", "object_name": name or (host if unit == 1 else f"{host} #{unit}"),
        "rtt_ms": found.get("rtt_ms"), "vendor_url": found.get("vendor_url") or "",
        "vendor_name": found.get("vendor") or "", "model_name": found.get("product_name") or found.get("model_name") or found.get("product_code") or "",
        "firmware": found.get("revision") or "", "detected_via": found.get("via"), "answers_any_unit": bool(found.get("answers_any_unit")),
    }


# -------------------------------------------------------------- register maps
class MapError(ValueError):
    pass


TYPES = {"u16": 1, "s16": 1, "u32": 2, "s32": 2, "f32": 2, "u64": 4, "bool": 1, "kl16": 2}       # kl16: a channel of a terminal on a bus coupler, its status and then its number
ORDERS = ("ABCD", "CDAB", "BADC", "DCBA")       # word and byte order of a value in more than one register


KORT_NAVN = {"holding": "HR", "input": "IR", "coil": "CO", "discrete": "DI"}


def normalise_point(p: Dict[str, Any]) -> Dict[str, Any]:
    """One row of a register map, checked and with defaults filled in."""
    kind = str(p.get("function") or p.get("fn") or "holding").strip().lower()
    kind = {"hr": "holding", "holding register": "holding", "ir": "input", "input register": "input",
            "co": "coil", "di": "discrete", "discrete input": "discrete", "3": "holding", "4": "input", "1": "coil", "2": "discrete"}.get(kind, kind)
    if kind not in READ_FUNCTIONS:
        raise MapError(f"unknown function {p.get('function')!r}")
    try:
        address = int(str(p.get("address")).strip(), 0)
    except (TypeError, ValueError):
        raise MapError(f"bad address {p.get('address')!r}")
    if not 0 <= address <= 0xFFFF:
        raise MapError(f"address out of range: {address}")
    typ = str(p.get("type") or ("bool" if kind in ("coil", "discrete") else "u16")).strip().lower()
    if typ not in TYPES:
        raise MapError(f"unknown type {p.get('type')!r}")
    order = str(p.get("order") or "ABCD").strip().upper()
    if order not in ORDERS:
        raise MapError(f"unknown word order {order!r}")
    try:
        scale = float(str(p.get("scale") if p.get("scale") not in (None, "") else 1).replace(",", "."))
        offset = float(str(p.get("offset") if p.get("offset") not in (None, "") else 0).replace(",", "."))
    except ValueError:
        raise MapError("scale and offset must be numbers")
    bit = p.get("bit")
    bit = None if bit in (None, "") else int(bit)
    if bit is not None and not 0 <= bit <= 15:
        raise MapError("bit must be 0 to 15")
    unit = str(p.get("unit") or "").strip()
    klemme = {k: p[k] for k in ("klemme", "ut", "kl", "el", "varsel", "tomt", "til") if p.get(k)}       # what nabe_kobler knows of a channel: where it stands, which way it goes, and how it says that nothing is on it
    return {"function": kind, "address": address, "type": typ, "order": order, "scale": scale, "offset": offset, "bit": bit, **({"tom": True} if p.get("tom") else {}), **({"koder": p["koder"]} if p.get("koder") else {}), **({"valg": p["valg"]} if p.get("valg") is not None else {}), **({"hel": True} if p.get("hel") else {}), **klemme,
            "name": str(p.get("name") or "").strip() or f"{KORT_NAVN[kind]}{address}",      # a register without a name is called by its number
            "description": str(p.get("description") or "").strip(), "unit": unit,
            "units": UNIT_NAMES.get(unit.lower(), unit if unit else "no-units")}


# Regin's EXOL lists (Corrigo, EXO): Modbus Type; Signal Name; EXOL Type; Modbus Address; Default Value; Function; Description.
_EXOL_FN = {"coil": "coil", "coils": "coil", "holding register": "holding", "holding registers": "holding",
            "input register": "input", "input registers": "input", "input status register": "discrete",
            "input status registers": "discrete", "input status": "discrete", "discrete input": "discrete", "discrete inputs": "discrete"}


def unit_from_text(name: str, description: str, scaled: bool) -> str:
    """A list with no unit column still says it in the words: "(Pa)", "m3/h", "Sequence A output (%)", "Supply air temperature".
    Only what the words say; a number with nothing said about it has no unit."""
    d = f"{description} {name}"
    m = re.search(r"\((%|Pa|kPa|bar|m3/h|m³/h|l/s|°C|s|min|h|rpm|kW|kWh|A|V|Hz|ppm)\)", d)
    if m:
        return m.group(1)
    if re.search(r"m3/h|m³/h", d):
        return "m3/h"
    if re.search(r"(?i)time|delay|period|hysteresis|status|alarm|mode|select|[kx]-constant|offset.*\b(pa|m3)", d):
        return ""
    if scaled and re.search(r"(?i)temperature|\btemp\b|frost.*temp", d):
        return "°C"
    if re.search(r"(?i)\b(output|speed|control|signal)\b.*\b(fan|saf|eaf|damper|valve|pump|sequence)\b|\b(fan|saf|eaf|damper|valve|pump|sequence)\b.*\b(output|speed|control|signal)\b", d) and scaled:
        return "%"
    if scaled and re.search(r"(?i)pressure", d):
        return "Pa"
    return ""


def _exol_rows(reader_rows: List[Dict[str, Any]], real_scale: float) -> List[Dict[str, Any]]:
    """EXOL type L is a bit, I an integer, R a real (a whole number in the register, scaled), X an index or state."""
    out = []
    for r in reader_rows:
        fn = _EXOL_FN.get(str(r.get("modbus type", "")).strip().lower())
        if fn is None:
            continue
        et = str(r.get("exol type", "")).strip().upper()
        if fn in ("coil", "discrete") or et == "L":
            typ, scale = "bool", 1
        elif et == "R":
            typ, scale = "s16", real_scale
        elif et == "X":
            typ, scale = "u16", 1
        else:
            typ, scale = "s16", 1
        desc = r.get("description") or r.get("function") or ""
        out.append({"function": fn, "address": r.get("modbus address"), "type": typ, "scale": scale,
                    "name": r.get("signal name"), "description": desc,
                    "unit": "" if typ == "bool" else unit_from_text(str(r.get("signal name") or ""), desc, et == "R")})
    return out


_ALIAS = {
    "address": ("address", "adresse", "register", "reg", "regno", "regnr", "registeradresse", "modbusadresse", "modbusaddress", "dataaddress",
                "adr", "regadr", "regadresse", "startadresse", "newaddress", "nyadresse"),
    "function": ("function", "funksjon", "fn", "fc", "functioncode", "funksjonskode", "regtype", "registertype", "registrertype"),
    "type": ("type", "datatype", "dataformat", "format", "datatyp"),
    "name": ("name", "navn", "signal", "signalname", "signalnavn", "tag", "tagname", "punkt", "punktnavn", "variabel", "variable", "newname", "nyttnavn"),
    "description": ("description", "beskrivelse", "kommentar", "comment", "desc", "tekst", "text"),
    "unit": ("unit", "units", "enhet"),
    "scale": ("scale", "skala", "faktor", "multiplier", "gain", "factor"),
    "offset": ("offset",), "order": ("order", "wordorder", "byteorder"), "bit": ("bit", "bitnr", "bitnumber"),
}
_ALIAS_REV = {a: k for k, names in _ALIAS.items() for a in names}


def _alias_row(r: Dict[str, Any]) -> Dict[str, Any]:
    """The columns of a list under their own names, by the many names a technician gives them."""
    out: Dict[str, Any] = {}
    for k, v in r.items():
        key = _ALIAS_REV.get(re.sub(r"[\s_.\-]", "", str(k).lower()))
        if key and key not in out:
            out[key] = v
    return out


_MODICON = re.compile(r"^(?:([0134])x(\d{4,5})|([0134])(\d{4,5}))$")


def _modicon(a: Any) -> Optional[Tuple[str, int]]:
    """40012, 30066, 300066 or 3x0661: the leading digit says what it is (0 coil, 1 discrete input, 3 input register, 4 holding
    register) and the rest is the address, counted from 1. Returns (function, address as written)."""
    m = _MODICON.match(str(a).strip().lower())
    if not m:
        return None
    d, n = (m.group(1), m.group(2)) if m.group(1) else (m.group(3), m.group(4))
    return {"0": "coil", "1": "discrete", "3": "input", "4": "holding"}[d], int(n)


_NIAGARA_TYPES = {"signed integer": "s16", "integer type": "u16", "unsigned integer": "u16", "float": "f32", "boolean": "bool"}


def _niagara_rows(raw_rows: List[Dict[str, Any]], notes: List[str]) -> List[Dict[str, Any]]:
    """A Niagara export of the points of a Modbus TCP network: Path, Name, Type, Absolute Address (Modbus:30066), Data Type,
    Conversion and Facets. The folders above a point carry the system and the component, so the name is built from them."""
    folders = {str(r.get("path", "")): str(r.get("name", "")) for r in raw_rows if "folder" in str(r.get("type", "")).lower()}
    out, uten_omregning = [], 0
    for r in raw_rows:
        typ = str(r.get("type", "")).lower()
        if "folder" in typ or not ("point" in typ or "writable" in typ):
            continue
        mod = _modicon(re.sub(r"(?i)^modbus:", "", str(r.get("absolute address") or r.get("data address") or "")))
        if not mod:
            continue
        path = str(r.get("path", ""))
        ancestors, cur = [], ""
        if "/points/" in path:
            for seg in path.split("/points/", 1)[1].split("/")[:-1]:
                cur = f"{cur}/{seg}"
                ancestors.append(folders.get(path.split("/points/", 1)[0] + "/points" + cur) or seg)
        navn = str(r.get("name", ""))
        deler = [x for x in ancestors[1:] if x] + [navn]
        sys_ = ancestors[0] if ancestors and re.fullmatch(r"\d{3}\.\d{2,3}", ancestors[0]) else ""
        full = (f"{sys_}-" if sys_ else "") + "_".join(deler)
        fac = str(r.get("facets", ""))
        um = re.search(r"units=u:\w+;([^;|]*)", fac)
        conv = str(r.get("conversion", ""))
        sm = re.search(r"\*\s*([0-9]*\.?[0-9]+)", conv)
        if conv.startswith("Linear|"):
            uten_omregning += 1
        dt = _NIAGARA_TYPES.get(str(r.get("data type", "")).strip().lower(), "bool" if "boolean" in typ else "u16")
        out.append({"address": re.sub(r"(?i)^modbus:", "", str(r.get("absolute address") or r.get("data address"))).strip(), "type": dt, "name": full,
                    "description": "/".join(deler),
                    "unit": (um.group(1) if um else "").replace("\ufffd", "°"), "scale": float(sm.group(1)) if sm else 1})
    if uten_omregning:
        notes.append(f"{uten_omregning} punkter har en lineær omregning NABE ikke kan tolke fra eksporten. De står med skala 1")
    return out


def read_xlsx(data: bytes) -> List[List[str]]:
    """The rows of the sheet that looks like a register list (else the first one), as text. Only the standard library."""
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as e:
        raise MapError("not a valid Excel file") from e
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    ss: List[str] = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).iter(ns + "si"):
            ss.append("".join(t.text or "" for t in si.iter(ns + "t")))
    sheets = []
    for n in sorted((x for x in z.namelist() if re.fullmatch(r"xl/worksheets/sheet\d+\.xml", x)), key=lambda x: int(re.findall(r"\d+", x)[0])):
        if z.getinfo(n).file_size > 60_000_000:
            raise MapError("the Excel sheet is too large")
        rows: List[List[str]] = []
        for row in ET.fromstring(z.read(n)).iter(ns + "row"):
            cells: Dict[int, str] = {}
            for c in row:
                col = 0
                for ch in re.match(r"[A-Z]+", c.get("r") or "A").group(0):
                    col = col * 26 + ord(ch) - 64
                v = c.find(ns + "v")
                if c.get("t") == "s" and v is not None:
                    val = ss[int(v.text)] if int(v.text) < len(ss) else ""
                elif c.get("t") == "inlineStr":
                    val = "".join(t.text or "" for t in c.iter(ns + "t"))
                else:
                    val = "" if v is None or v.text is None else v.text
                    if re.fullmatch(r"-?\d+\.0", val):
                        val = val[:-2]
                cells[col - 1] = val
            if cells:
                rows.append([cells.get(i, "") for i in range(max(cells) + 1)])
        sheets.append(rows)
    if not sheets:
        raise MapError("the Excel file has no sheets")
    for rows in sheets:
        for r in rows[:10]:
            if any(_ALIAS_REV.get(re.sub(r"[\s_.\-]", "", c.lower())) == "address" for c in r):
                return rows
    return max(sheets, key=len)


def _xlsx_dicts(rows: List[List[str]]) -> List[Dict[str, Any]]:
    head_i = next((i for i, r in enumerate(rows[:10]) if any(_ALIAS_REV.get(re.sub(r"[\s_.\-]", "", c.lower())) == "address" for c in r)), 0)
    head = [c.strip().lower() for c in rows[head_i]]
    return [{h: (r[i] if i < len(r) else "") for i, h in enumerate(head) if h} for r in rows[head_i + 1:]]


def _blokk_rows(rows: List[List[str]]) -> List[Dict[str, Any]]:
    """A list copied from a unit's own display pages: one block downwards for each point, not one row.

        Display Point 8
         Point Name              CAP_T       Pådrag 50/100%
         Point Value             50
         BACnet Obj/Modbus Reg   0x4007 W

    A block without a name or a register is an empty slot and is left out. W marks a point the unit lets others write;
    NABE only reads. The values are whole signed numbers."""
    ut: List[Dict[str, Any]] = []
    punkt: Dict[str, str] = {}
    for r in rows:
        etikett = re.sub(r"\s+", " ", (r[0] if r else "").strip().lower())
        verdi = r[1].strip() if len(r) > 1 else ""
        if etikett.startswith("display point"):
            punkt = {}
        elif etikett == "point name":
            besk = r[2].strip() if len(r) > 2 else ""
            punkt = {"name": verdi, "description": "" if besk.strip("- ") == "" else besk}
        elif etikett.endswith("modbus reg"):
            m = re.match(r"(?i)^(0x[0-9a-f]+|\d+)\s*(w)?$", verdi)
            if m and punkt.get("name"):
                tekst = f"{punkt['name']} {punkt['description']}"
                enhet = ("°C" if re.search(r"(?i)temp|_[el]wt\b|ctrl_wt|ctrl_pnt|settpunkt|\bsp\b", tekst)
                         else "%" if re.search(r"(?i)\bcap_|_lim\b|pådrag", tekst) else "")
                ut.append({"function": "holding", "address": m.group(1), "type": "s16", "name": punkt["name"],
                           "description": punkt["description"], "unit": enhet})
            punkt = {}
    return ut


def parse_map_bytes(data: bytes, filename: str = "", base: Optional[int] = None, real_scale: float = 0.1) -> Dict[str, Any]:
    """A register map from the bytes of a file: Excel (.xlsx), or text (CSV, JSON, Regin EXOL, Niagara export)."""
    if data[:2] == b"PK":
        ark = read_xlsx(data)
        blokker = _blokk_rows(ark)
        if blokker:
            fra = 1 if base is None else base
            notes = ["Excel-fil lest: en blokk per punkt (Display Point, Point Name, BACnet Obj/Modbus Reg), lest som holdingregistre, heltall med fortegn"]
            if fra:
                notes.append("Adressene i denne typen liste teller fra 1: 1 er trukket fra, så 0x4000 leses som 0x3FFF på ledningen. Sjekk mot et punkt du kjenner")
            return _build_map(blokker, "", False, notes, fra, real_scale, "xlsx")
        tabell = _xlsx_dicts(ark)
        rows = [_alias_row(r) for r in tabell]
        rows = [r for r in rows if any(str(v).strip() for v in r.values())]
        if tabell and not rows:
            cols = ", ".join(sorted({k for r in tabell for k in r})[:12])
            raise MapError(f"no address column found (the columns are: {cols}). NABE reads CSV, Excel or JSON with address, function, type, name, "
                           "scale, unit, description, Regin EXOL lists and Niagara exports of Modbus points")
        return _build_map(rows, "", False, ["Excel-fil lest"], base, real_scale, "xlsx")
    try:
        text = data.decode("utf-16" if data[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252", "replace")
    return parse_map(text, base, real_scale)


def _build_map(rows: List[Dict[str, Any]], name: str, exol: bool, notes: List[str], base: Optional[int], real_scale: float, fmt: str) -> Dict[str, Any]:
    rows = [r for r in rows if any(str(v).strip() for v in r.values() if v is not None)]
    if rows and not any("address" in r for r in rows):
        cols = ", ".join(sorted({k for r in rows for k in r})[:12])
        raise MapError(f"no address column found (the columns are: {cols}). NABE reads CSV, Excel or JSON with address, function, type, name, "
                       "scale, unit, description, Regin EXOL lists and Niagara exports of Modbus points")
    # 40012 / 3x0661: the address says what it is, and counts from 1
    modicon = False
    if not any(r.get("function") for r in rows):
        mods = [_modicon(r.get("address")) for r in rows]
        if rows and sum(1 for m in mods if m) >= 0.8 * len(rows):
            for r, m in zip(rows, mods):
                if m:
                    r["function"], r["address"] = m[0], m[1]
            modicon = True
            notes.append("Adressene er skrevet som 40012 eller 3x0661: første siffer sier hva det er (1 diskret inngang, 3 inngangsregister, 4 holdingregister), og de teller fra 1")
    addrs = []
    for r in rows:
        try:
            addrs.append(int(str(r.get("address")).strip(), 0))
        except (TypeError, ValueError):
            pass
    if base is None:
        base = 1 if (exol or modicon) and addrs and min(addrs) >= 1 else 0
        if base and not modicon:
            notes.append("Adressene teller fra 1 (listen har ingen adresse 0): 1 er trukket fra, så register 1 leses som 0 på ledningen")
    if exol and any(r["type"] == "s16" and r["scale"] != 1 for r in rows):
        notes.append(f"Reelle verdier (R) er antatt skalert med {real_scale}. Sjekk mot et punkt du kjenner")
    points, seen, dubletter = [], set(), 0
    for i, r in enumerate(rows, 1):
        r = dict(r)
        if base:
            try:
                r["address"] = int(str(r.get("address")).strip(), 0) - base
            except (TypeError, ValueError):
                pass
        try:
            p = normalise_point(r)
        except MapError as e:
            raise MapError(f"row {i}: {e}")
        key = (p["function"], p["address"], p["bit"])
        if key in seen:
            # An export from another system often has several points on one register, and a list of address changes maps
            # several old addresses to one new. The first one stays; the others are said to be left out.
            if fmt in ("niagara", "xlsx"):
                dubletter += 1
                continue
            raise MapError(f"row {i}: {p['function']} {p['address']} is in the map twice")
        seen.add(key)
        points.append(p)
    if dubletter:
        notes.append(f"{dubletter} punkter bruker et register som et tidligere punkt allerede bruker. De er hoppet over, det første beholdt")
    if not points:
        raise MapError("the map has no points")
    return {"name": name, "points": points, "base": base, "notes": notes, "format": fmt}


def parse_map(text: str, base: Optional[int] = None, real_scale: float = 0.1) -> Dict[str, Any]:
    """A register map from JSON ({"name": ..., "points": [...]}) or from CSV with a header row:
    address,function,type,name,scale,unit,description (extra columns: order, offset, bit), or a Regin EXOL list.

    `base` says whether the addresses in the file count from 0 or from 1 (a list that is documentation usually counts
    from 1: the wire address is then one less). Left out, an EXOL list that starts at 1 is taken as counting from 1,
    and every other file as counting from 0. The result says which it used, and what it assumed on the way."""
    text = text.lstrip("\ufeff")
    notes: List[str] = []
    exol = False
    if text.lstrip().startswith("{") or text.lstrip().startswith("["):
        data = json.loads(text)
        rows = data if isinstance(data, list) else data.get("points", [])
        name = "" if isinstance(data, list) else str(data.get("name") or "")
    else:
        sample = text[:2000]
        delim = max(",;\t", key=sample.count)
        reader = csv.DictReader(io.StringIO(text), delimiter=delim)
        reader.fieldnames = [str(h).strip().lower() for h in (reader.fieldnames or [])]
        raw_rows = [{k: v for k, v in r.items() if k} for r in reader]
        name = ""
        fmt = "generic"
        if {"modbus type", "signal name", "modbus address"} <= set(reader.fieldnames):
            exol, fmt = True, "exol"
            rows = _exol_rows(raw_rows, real_scale)
            notes.append("Regin EXOL-format gjenkjent")
        elif {"path", "name", "type", "absolute address"} <= set(reader.fieldnames):
            fmt = "niagara"
            rows = _niagara_rows(raw_rows, notes)
            notes.insert(0, "Niagara-eksport av Modbus-punkter gjenkjent")
        else:
            rows = [_alias_row(r) for r in raw_rows]
        return _build_map(rows, name, exol, notes, base, real_scale, fmt)
    return _build_map(rows, name, exol, notes, base, real_scale, "generic")


def rund(v: float) -> float:
    """Four decimals, and for what is less than one, as many as it takes: a trickle of 0.00003 m³/s is not nothing."""
    return round(v, 4) if abs(v) >= 1 else float(f"{v:.6g}")


def decode_value(point: Dict[str, Any], words: List[int]) -> Any:
    """The value of one map point from the registers it occupies."""
    typ = point["type"]
    if typ == "bool":
        return bool(words[0] >> point["bit"] & 1) if point.get("bit") is not None and point["function"] in ("holding", "input") else bool(words[0])
    n = TYPES[typ]
    if typ == "kl16":
        if kanal_grunn(point, words[0]):
            return None
        words, n, typ = words[1:2], 1, "s16"
    elif words[0] in point.get("tomt", ()):
        return None
    raw = struct.pack(f"!{n}H", *words[:n])
    if n >= 2:
        raw = _reorder(raw, point.get("order", "ABCD"), n)
    value: float
    if typ == "u16":
        value = struct.unpack("!H", raw)[0]
    elif typ == "s16":
        value = struct.unpack("!h", raw)[0]
    elif typ == "u32":
        value = struct.unpack("!I", raw)[0]
    elif typ == "s32":
        value = struct.unpack("!i", raw)[0]
    elif typ == "u64":
        value = struct.unpack("!Q", raw)[0]
    else:
        value = struct.unpack("!f", raw)[0]
    if point.get("bit") is not None:
        return bool(int(value) >> point["bit"] & 1)
    if n == 1 and point.get("tom") and words[0] in (0x7FFF, 0x8000):
        return None                               # the ends of the scale: nothing is connected, or the counter is full
    if point.get("scale", 1.0) == 1.0 and point.get("offset", 0.0) == 0.0 and typ != "f32":
        return int(value)
    value = value * point.get("scale", 1.0) + point.get("offset", 0.0)
    # Energy meters answer "not a number" in the registers they have no use for. It is no value, and it is not JSON either: one such
    # register used to take the reading of the whole device with it.
    return rund(value) if math.isfinite(value) else None


def kanal_grunn(point: Dict[str, Any], status: int) -> str:
    """Why a channel of a terminal has no number, by the status that stands beside it. The words are those BACnet has for the same."""
    if status & 0x80 and not point.get("el"):
        return "register-access"                  # somebody has asked the terminal for one of its settings and not let go: what it shows is that setting
    if point.get("kl") == "temp" and status & 0x43:
        return "no-sensor" if status & 2 else "shorted-loop" if status & 1 else "unreliable-other"
    return "open-loop" if point.get("kl") == "ma4" and status & 1 else ""


def _reorder(raw: bytes, order: str, n: int) -> bytes:
    """Bring the bytes of a multi-register value into big-endian order. ABCD is the standard order; CDAB has the
    words swapped, BADC the bytes in each word, DCBA both."""
    words = [raw[i:i + 2] for i in range(0, len(raw), 2)]
    if order in ("BADC", "DCBA"):
        words = [w[::-1] for w in words]
    if order in ("CDAB", "DCBA"):
        words = words[::-1]
    return b"".join(words)


def point_record(point: Dict[str, Any], value: Any = None) -> Dict[str, Any]:
    """A map point as the flat record the UI consumes, in the shape of a BACnet point."""
    kind = point["function"]
    # `hel`: a whole register that says yes or no, in a list that has discrete inputs by the same numbers
    instance = 1_000_000 + point["address"] * 16 + point["bit"] if point["bit"] is not None else (2_000_000 if point.get("hel") else 0) + point["address"]
    otype = OBJ_TYPE[kind]
    if point["type"] == "bool" or point["bit"] is not None:
        otype = {"input": "binary-input", "holding": "binary-value", "coil": "binary-value", "discrete": "binary-input"}[kind]
    if point.get("ut"):                            # it goes out of a terminal, and is no value somebody has thought up
        otype = "binary-output" if otype.startswith("binary") else "analog-output"
    if point.get("koder"):                         # a number that says which alarm it is, or which mode: the texts go with it, as they do for a state on BACnet
        otype = "multi-state-value" if kind == "holding" and "valg" in point else "multi-state-input"
    is_bool = otype.startswith("binary")
    shown = ("active" if value else "inactive") if is_bool and value is not None else value
    return {
        "objid": f"{otype},{instance}", "type": otype, "instance": instance,
        "name": point["name"], "value": shown, "description": point["description"],
        "units": point["units"] if not is_bool else None, "unit_symbol": point["unit"] if not is_bool else "",
        "status": [], "status_lest": False, "writable": False, "numeric": not is_bool and isinstance(value, (int, float)),
        "modbus": {"function": kind, "address": point["address"]},
        **{k: point[k] for k in ("klemme", "varsel", "til") if point.get(k)},
        # A state on BACnet counts from one. A register counts from nought, and what nought is called goes beside the list.
        **({"state_text": point["koder"], **({"tekst0": point["valg"]} if "valg" in point else {"alarmkode": True})} if point.get("koder") else {}),
    }


def blocks(points: Sequence[Dict[str, Any]], gap: int = 4, maks: int = 0, gap_bit: int = 0) -> List[Tuple[str, int, int, List[Dict[str, Any]]]]:
    """The reads needed for these points: contiguous blocks per function, with small gaps read through. `maks` is what the device gives in
    one answer where its maker says less than the protocol does, and `gap_bit` the gap for bits, which cost next to nothing to read through."""
    by_kind: Dict[str, List[Dict[str, Any]]] = {}
    for p in points:
        by_kind.setdefault(p["function"], []).append(p)
    out = []
    for kind, plist in by_kind.items():
        bits = kind in ("coil", "discrete")
        limit, rom = (MAX_BITS, gap_bit or gap) if bits else (min(maks or MAX_REGISTERS, MAX_REGISTERS), gap)
        plist = sorted(plist, key=lambda p: p["address"])
        cur: List[Dict[str, Any]] = []
        start = end = 0
        for p in plist:
            width = 1 if bits else TYPES[p["type"]]
            if cur and (p["address"] - end > rom or p["address"] + width - start > limit):
                out.append((kind, start, end - start, cur))
                cur = []
            if not cur:
                start = p["address"]
                end = start
            cur.append(p)
            end = max(end, p["address"] + width)
        if cur:
            out.append((kind, start, end - start, cur))
    return out


async def read_points(client: ModbusClient, unit: int, points: Sequence[Dict[str, Any]], maks: int = 0, gap_bit: int = 0,
                      nektet: Optional[set] = None, grunn: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    """Read map points. Returns {objid: value} for what could be read; a block that fails is left out, so an
    unread point is never shown as a value. `nektet` is given the points the device said it does not have: that is
    another thing than one it did not answer for. `grunn` is told why a channel that was read has no value.
    One that has gone away is not asked for the rest: a machine with seventy blocks held everybody else up for three minutes."""
    out: Dict[str, Any] = {}
    stille = 0
    tett = client.__dict__.setdefault("tett", set())          # units that have said no to being asked for what lies between the points
    arbeid = blocks(points, maks=maks, **({"gap": 0} if unit in tett else {"gap_bit": gap_bit}))
    while arbeid and not client.hviler(unit):
        kind, start, count, plist = arbeid.pop(0)
        nei: set = set()
        t0 = time.monotonic()
        try:
            cells = await _read_range(client, unit, kind, start, count, nei, hull=unit not in tett and _har_hull(kind, count, plist))
        except _Hull:
            # Halving its way to the holes took a device with holes everywhere two thousand questions. Without them it takes a hundred.
            tett.add(unit)
            arbeid = blocks(plist + [p for b in arbeid for p in b[3]], gap=0, maks=maks)
            continue
        stille = 0 if cells or client.svarte.get(unit, -1.0) >= t0 else stille + 1
        if stille and not await _er_der(client, unit, stille, t0):
            break
        for p in plist:
            width = 1 if kind in ("coil", "discrete") else TYPES[p["type"]]
            addrs = range(p["address"], p["address"] + width)
            if not all(a in cells for a in addrs):
                if nektet is not None and any(a in nei for a in addrs):
                    nektet.add(point_record(p)["objid"])
                continue                      # not read: left out, never shown as a value
            if grunn is not None and p["type"] == "kl16" and kanal_grunn(p, cells[p["address"]]):
                grunn[point_record(p)["objid"]] = kanal_grunn(p, cells[p["address"]])
            out[point_record(p)["objid"]] = (cells[p["address"]] if width == 1 and kind in ("coil", "discrete")
                                             else decode_value(p, [cells[a] for a in addrs]))
    return {k: ("active" if v is True else "inactive" if v is False else v) for k, v in out.items()}


async def _er_der(client: ModbusClient, unit: int, stille: int, fra: float) -> bool:
    """A question got no answer. Is anybody there? There are devices that are silent to what they do not have, so it is asked for something it
    has given an answer for before, and a no is an answer too. One that has never said anything is given three questions first."""
    if client.nede < fra:
        if unit not in client.sagt and stille < 3:
            return True
        kind, a = client.sagt.get(unit, ("holding", 0))
        # There are gateways that lose a question now and then: one that spoke a moment ago gets two chances
        for _ in range(2 if fra - client.svarte.get(unit, -99.0) < 20 else 1):
            t0 = time.monotonic()
            try:
                await (client.read_bits if kind in ("coil", "discrete") else client.read_registers)(unit, kind, a, 1)
            except ModbusError:
                pass
            if client.svarte.get(unit, -1.0) >= t0:
                return True
    client.la_hvile(unit, gateway=client.nede >= fra)
    return False


class _Hull(Exception):
    """A block with holes in it was refused as a whole."""


def _har_hull(kind: str, count: int, plist: Sequence[Dict[str, Any]]) -> bool:
    return len({p["address"] + i for p in plist for i in range(1 if kind in ("coil", "discrete") else TYPES[p["type"]])}) < count


async def _read_range(client: ModbusClient, unit: int, kind: str, start: int, count: int, nei: Optional[set] = None, hull: bool = False) -> Dict[int, Any]:
    """address -> register word or bit for what could be read. A range with an address the device does not have
    answers "illegal data address" for all of it, so it is split until the readable part is found. What it does not
    have is put in `nei`."""
    for forsok in range(3):
        try:
            if kind in ("coil", "discrete"):
                data: List[Any] = await client.read_bits(unit, kind, start, count)
            else:
                data = await client.read_registers(unit, kind, start, count)
            return {start + i: v for i, v in enumerate(data)}
        except ModbusException as e:
            if e.code == 0x0B and forsok < 2:       # a busy serial gateway: the same question again usually gets an answer
                await asyncio.sleep(0.2)
                continue
            if e.code in (0x02, 0x03) and hull:
                raise _Hull()
            if e.code in (0x02, 0x03) and count > 1:
                half = count // 2
                a = await _read_range(client, unit, kind, start, half, nei)
                b = await _read_range(client, unit, kind, start + half, count - half, nei)
                return {**a, **b}
            if nei is not None and e.code in (0x01, 0x02, 0x03):
                nei.update(range(start, start + count))
            return {}
        except ModbusError:
            return {}
    return {}


async def _discover_range(client: ModbusClient, unit: int, kind: str, start: int, count: int) -> Dict[int, Any]:
    """Like _read_range, but a block that fails is not split all the way down when it is empty: a handful of addresses
    spread over it are tried, and if none answers the block is taken as empty. An address on its own in an empty area can
    be missed that way; a map imported from the manufacturer's list is the complete answer."""
    try:
        if kind in ("coil", "discrete"):
            data: List[Any] = await client.read_bits(unit, kind, start, count)
        else:
            data = await client.read_registers(unit, kind, start, count)
        return {start + i: v for i, v in enumerate(data)}
    except ModbusException as e:
        if e.code not in (0x02, 0x03):
            return {}
    except ModbusError:
        return {}
    if count <= 8:
        return await _read_range(client, unit, kind, start, count)
    probes = max(4, count // 8)
    hits: Dict[int, Any] = {}
    for i in range(probes):
        a = start + (count - 1) * i // (probes - 1)
        hits.update(await _read_range(client, unit, kind, a, 1))
    if not hits:
        return {}
    half = count // 2
    left = await _discover_range(client, unit, kind, start, half)
    right = await _discover_range(client, unit, kind, start + half, count - half)
    return {**hits, **left, **right}


async def discover(client: ModbusClient, unit: int, upto: int = 1200, kinds: Sequence[str] = ("coil", "discrete", "holding", "input"),
                   budget: int = 4000, progress: Optional[Callable[[int, int], None]] = None) -> List[Dict[str, Any]]:
    """Which addresses of a device answer. Modbus has no list of what a device holds and no names: the only thing to find
    out is which registers can be read, and what they contain. Each kind is read in blocks, and a block with an address the
    device does not have is split until the readable part is found. Reads only, with a ceiling on how many requests it sends."""
    start_count, stille = client.count, 0
    out: List[Dict[str, Any]] = []
    steps = [(k, a) for k in kinds for a in range(0, upto, 100 if k in ("holding", "input") else 500)]
    for i, (kind, a) in enumerate(steps):
        if client.count - start_count > budget:
            break
        width, t0 = 100 if kind in ("holding", "input") else 500, time.monotonic()
        cells = await _discover_range(client, unit, kind, a, min(width, upto - a))
        stille = 0 if cells or client.svarte.get(unit, -1.0) >= t0 else stille + 1
        if stille and not await _er_der(client, unit, stille, t0):
            raise ModbusError("timeout")                       # half a list is not what the device has
        tag = {"holding": "HR", "input": "IR", "coil": "CO", "discrete": "DI"}[kind]
        for addr in sorted(cells):
            out.append(normalise_point({"function": kind, "address": addr, "name": f"{tag}{addr}"}))
        if progress:
            progress(i + 1, len(steps))
    return out


def uten_navn(p: Dict[str, Any]) -> bool:
    """A register nobody has given a name: it is called by its number."""
    return p["name"] == f"{KORT_NAVN[p['function']]}{p['address']}"


def raw_points(count: int = 50) -> List[Dict[str, Any]]:
    """What to read from a device with no map: the first holding and input registers, unnamed, so there is
    something to see and to name."""
    return [normalise_point({"function": kind, "address": a})
            for kind in ("holding", "input") for a in range(count)]


# ------------------------------------------------------------- map storage
_SKRIVELAAS: Dict[str, Any] = {}


def skriv_hel(fil: Path, tekst: Union[str, bytes]) -> None:
    """Written beside the file and then moved into its place. A file that was cut short when the PC was switched off read as
    empty the next time, and the first change after that wrote it without all the names given by hand before."""
    ny = fil.with_name(f"{fil.name}.{os.getpid()}-{threading.get_ident()}.ny")
    with _SKRIVELAAS.setdefault(str(fil), threading.RLock()):          # one at a time per file: Windows says no to the second of two
        try:
            with open(ny, "wb") as f:
                f.write(tekst if isinstance(tekst, bytes) else tekst.encode("utf-8"))
                f.flush()
                os.fsync(f.fileno())               # on the disk before it takes the place: a power cut left the right name on a file of noughts
            for forsok in range(6):
                try:
                    os.replace(ny, fil)
                    return
                except PermissionError:             # a virus scanner has it open for a moment
                    if forsok == 5:
                        raise
                    time.sleep(.05 * (forsok + 1))
        except OSError:                            # the disk is full, or the file never came free: what was there still is, and nothing is left lying
            try:
                ny.unlink(missing_ok=True)
            except OSError:
                pass
            raise


class FilOpptatt(OSError):
    """The file is there and cannot be read now. Not the same as empty."""


def les_hel(fil: Path, tomt: Any) -> Any:
    """What a file of NABE's own holds. Not there: `tomt`. Held by somebody else, also after a second of asking: FilOpptatt, for what is taken
    for empty is saved over a moment later. Damaged: put aside beside itself, so what can be saved out of it still exists."""
    fil = Path(fil)
    for forsok in range(6):
        try:
            d = json.loads(fil.read_text(encoding="utf-8"))
            return d if isinstance(d, type(tomt)) else tomt
        except FileNotFoundError:
            return tomt
        except ValueError:
            try:
                os.replace(fil, fil.with_name(fil.name + ".skadet"))
            except OSError as e:
                raise FilOpptatt(str(e)) from e
            return tomt
        except OSError as e:
            if forsok == 5:
                raise FilOpptatt(f"{fil.name}: {e}") from e
            time.sleep(.05 * (forsok + 1))
    return tomt


def en_om_gangen(f):
    """Read, changed and written by one at a time: two devices given a map at once left only the last of them."""
    @functools.wraps(f)
    def inni(self, *a, **k):
        with self.laas:
            return f(self, *a, **k)
    return inni


class MapStore:
    """Register maps and which device uses which, as plain JSON files under the NABE data folder. `innebygd` is where the lists of the
    makers come from (nabe_fabrikk): they have no file, and what somebody changes in one of them is kept beside it. `engelsk` says which
    language their descriptions are wanted in."""

    def __init__(self, folder: Path, innebygd: Any = None, engelsk: Optional[Callable[[], bool]] = None):
        self.laas = threading.RLock()
        self.innebygd, self.engelsk = innebygd, engelsk or (lambda: False)
        self.folder = Path(folder) / "modbus"
        self.maps = self.folder / "kart"
        self.assign_file = self.folder / "tilordning.json"
        self.profil_fil = self.folder / "profiler.json"

    def _ensure(self) -> None:
        self.maps.mkdir(parents=True, exist_ok=True)

    def fabrikk(self, map_id: Optional[str]) -> Optional[Dict[str, Any]]:
        """The product behind a map that came with NABE, or nothing for one that is a file."""
        return self.innebygd.produkt(map_id) if self.innebygd and map_id and not (self.maps / f"{map_id}.json").exists() else None

    def lesing(self, address: str) -> Dict[str, int]:
        """How the device wants to be read, when its maker has said so."""
        p = self.fabrikk(self.assignments().get(address))
        return {"maks": p.get("maks", 0), "gap_bit": 16} if p else {}

    def save_map(self, name: str, parsed: Dict[str, Any]) -> str:
        self._ensure()
        slug = re.sub(r"[^A-Za-z0-9_.-]+", "_", name.strip() or parsed.get("name") or "kart").strip("_") or "kart"
        skriv_hel(self.maps / f"{slug}.json", json.dumps({"name": name or slug, "points": parsed["points"],
                                                            **({"meta": parsed["meta"]} if parsed.get("meta") else {})}, ensure_ascii=False, indent=1))
        return slug

    # --- what the technician changed by hand, kept apart from the map so a new export does not wipe it
    def _egne(self) -> Dict[str, Dict[str, Dict[str, Any]]]:
        return les_hel(self.maps.parent / "egne.json", {})

    @en_om_gangen
    def _noter_egen(self, mid: str, objid: str, changes: Dict[str, Any]) -> None:
        e = self._egne()
        e.setdefault(mid, {}).setdefault(objid, {}).update(changes)
        self._ensure()
        skriv_hel(self.maps.parent / "egne.json", json.dumps(e, ensure_ascii=False))

    @en_om_gangen
    def flytt_egne(self, mid: str, til: Dict[str, Optional[str]]) -> None:
        """What was changed by hand follows its point to a new place: the terminals on a bus coupler have been moved. `til` says where each of
        them went, and None that it is gone."""
        e = self._egne()
        if e.get(mid):
            e[mid] = {ny: ch for objid, ch in e[mid].items() for ny in (til.get(objid),) if ny}
            skriv_hel(self.maps.parent / "egne.json", json.dumps(e, ensure_ascii=False))

    @en_om_gangen
    def save_merge(self, name: str, parsed: Dict[str, Any]) -> Tuple[str, Optional[Dict[str, Any]]]:
        """Save a map. When a map of that name exists the new one replaces it, the changes made by hand in the app are laid over it
        again, and what differs is returned: new registers, ones that are gone, ones that were renamed, and how many own changes were kept."""
        slug = re.sub(r"[^A-Za-z0-9_.-]+", "_", name.strip() or parsed.get("name") or "kart").strip("_") or "kart"
        gammel = self.load_map(slug)
        egne = self._egne().get(slug, {})
        pts = [dict(p) for p in parsed["points"]]
        diff = None
        key = lambda p: point_record(p)["objid"]
        if gammel is not None:
            old = {key(p): p for p in gammel["points"]}
            new = {key(p): p for p in pts}
            diff = {"nye": [f"{new[k]['address']} {new[k]['name']}" for k in new if k not in old],
                    "borte": [f"{old[k]['address']} {old[k]['name']}" for k in old if k not in new and k not in egne],
                    "omdopt": [f"{old[k]['address']} {old[k]['name']} → {new[k]['name']}" for k in new if k in old and k not in egne and old[k]["name"] != new[k]["name"]],
                    "beholdt": 0}
        for i, p in enumerate(pts):
            ch = egne.get(key(p))
            if ch:
                pts[i] = normalise_point({**p, **ch})
                if diff is not None:
                    diff["beholdt"] += 1
        self.save_map(name, {**parsed, "points": pts})
        return slug, diff

    def info(self, map_id: str) -> Optional[Dict[str, Any]]:
        """What there is to say about a stored register map: where it is, what it came from, what is in it and who uses it."""
        slug = re.sub(r"[^A-Za-z0-9_.-]+", "_", map_id)
        f = self.maps / f"{slug}.json"
        fra = self.fabrikk(map_id)
        try:
            d = self.load_map(map_id) if fra else json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        pts = d.get("points", [])
        a = self.assignments()
        return {"id": map_id, "navn": d.get("name") or map_id, "punkter": len(pts), "meta": d.get("meta") or {},
                **({"fabrikk": True, "kilde": fra["kilde"], "egne": len(self._egne().get(slug, {}))} if fra else {"sti": str(f), "stoerrelse": f.stat().st_size}),
                "per_funksjon": {k: sum(1 for p in pts if p.get("function") == k) for k in ("holding", "input", "coil", "discrete")},
                "brukes_av": [k for k, v in a.items() if v == map_id]}

    def list_maps(self) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        for f in sorted(self.maps.glob("*.json")) if self.maps.exists() else []:
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
                out.append({"id": f.stem, "name": d.get("name") or f.stem, "points": len(d.get("points", []))})
            except (OSError, ValueError):
                continue
        return out + ([x for x in self.innebygd.liste(self.engelsk()) if not any(o["id"] == x["id"] for o in out)] if self.innebygd else [])

    def load_map(self, map_id: str) -> Optional[Dict[str, Any]]:
        fra = self.fabrikk(map_id)
        if fra:
            en, egne = self.engelsk(), self._egne().get(map_id, {})
            pts = self.innebygd.punkter(map_id, en) or []
            for i, p in enumerate(pts if egne else ()):
                ch = egne.get(point_record(p)["objid"])
                if ch:
                    pts[i] = normalise_point({**p, **ch})
            return {"name": self.innebygd.navn(map_id, en), "points": pts, "meta": {}}
        f = self.maps / f"{re.sub(r'[^A-Za-z0-9_.-]+', '_', map_id)}.json"
        try:
            d = les_hel(f, {})
            if not d:
                return None
            return {"name": d.get("name") or map_id, "points": [normalise_point(p) for p in d.get("points", [])], "meta": d.get("meta") or {}}
        except (ValueError, MapError):
            return None

    # --- known device types: which map was used for a vendor and model, so the next one of that kind gets it
    @staticmethod
    def _profilnokkel(vendor: str, model: str) -> str:
        return f"{str(vendor or '').strip().lower()}|{str(model or '').strip().lower()}"

    def _profiler(self) -> Dict[str, str]:
        return les_hel(self.profil_fil, {})

    @en_om_gangen
    def learn(self, vendor: str, model: str, map_id: Optional[str]) -> None:
        if not (vendor or model) or not map_id:
            return
        self._ensure()
        p = self._profiler()
        p[self._profilnokkel(vendor, model)] = map_id
        skriv_hel(self.profil_fil, json.dumps(p, ensure_ascii=False, indent=1))

    def profile_for(self, vendor: str, model: str) -> Optional[str]:
        """The map used before for exactly this vendor and model, and only if it still exists. A device of another model of the same
        make is not given it: two models of one maker rarely share a register map."""
        mid = self._profiler().get(self._profilnokkel(vendor, model))
        return mid if mid and self.load_map(mid) else None

    @en_om_gangen
    def edit_point(self, address: str, objid: str, changes: Dict[str, Any]) -> Tuple[str, int]:
        """Change the name, description, unit, scale, type, offset or word order of one point in the map a device uses. A device with
        no map gets one of its own, made from the registers shown, and keeps it. Returns the map and how many devices use it."""
        allowed = {k: v for k, v in changes.items() if k in ("name", "description", "unit", "scale", "offset", "type", "order")}
        mid = self.assignments().get(address)
        m = self.load_map(mid) if mid else None
        if m is None:
            m = {"name": f"Egen {address}", "points": raw_points()}
            mid = re.sub(r"[^A-Za-z0-9_.-]+", "_", f"Egen {address}").strip("_")
        for i, p in enumerate(m["points"]):
            if point_record(p)["objid"] == objid:
                m["points"][i] = normalise_point({**p, **allowed})
                break
        else:
            raise MapError("the point is not in the register map")
        self._noter_egen(re.sub(r"[^A-Za-z0-9_.-]+", "_", mid), objid, allowed)
        self._ensure()
        if not self.fabrikk(mid):               # the list of a maker is left as it is, with the change laid over it
            skriv_hel(self.maps / f"{re.sub(r'[^A-Za-z0-9_.-]+', '_', mid)}.json",
                      json.dumps({"name": m["name"], "points": m["points"], **({"meta": m["meta"]} if m.get("meta") else {})}, ensure_ascii=False, indent=1))
        self.assign(address, mid)
        return mid, sum(1 for v in self.assignments().values() if v == mid)

    def assignments(self) -> Dict[str, str]:
        return les_hel(self.assign_file, {})

    @en_om_gangen
    def assign(self, address: str, map_id: Optional[str]) -> None:
        self._ensure()
        a = self.assignments()
        if map_id:
            a[address] = map_id
        else:
            a.pop(address, None)
        skriv_hel(self.assign_file, json.dumps(a, ensure_ascii=False, indent=1))

    def avvist(self, address: str) -> bool:
        """Has somebody said that this device is to show its raw registers? Then it is not recognised as anything the next time either."""
        return address in les_hel(self.folder / "uten_kart.json", [])

    @en_om_gangen
    def avvis(self, address: str, ja: bool) -> None:
        if ja == self.avvist(address):
            return
        self._ensure()
        l = les_hel(self.folder / "uten_kart.json", [])
        skriv_hel(self.folder / "uten_kart.json", json.dumps(sorted((set(l) | {address}) if ja else (set(l) - {address}))))

    def points_for(self, address: str) -> Tuple[List[Dict[str, Any]], bool]:
        """The points to read for a device, and whether they come from a map (False: the unnamed first registers).
        Polling asks every few seconds, so the parsed points are kept until a file changes."""
        mid = self.assignments().get(address)
        key = None
        if mid:
            f = self.maps / f"{re.sub(r'[^A-Za-z0-9_.-]+', '_', mid)}.json"
            try:
                key = (mid, f.stat().st_mtime_ns)
            except OSError:
                key = None
                if self.fabrikk(mid):
                    try:
                        key = (mid, self.engelsk(), (self.maps.parent / "egne.json").stat().st_mtime_ns)
                    except OSError:
                        key = (mid, self.engelsk(), 0)
                    key += (getattr(self.innebygd, "utgave", lambda _m: 0)(mid),)
        cache = self.__dict__.setdefault("_cache", {})
        hit = cache.get(address)
        if hit and hit[0] == key:
            return hit[1], hit[2]
        m = self.load_map(mid) if mid else None
        out = (m["points"], True) if m and m["points"] else (raw_points(), False)
        cache[address] = (key, out[0], out[1])
        return out


# ---------------------------------------------------------------- who is it
_OUI = {"00:01:05": "Beckhoff", "00:30:DE": "WAGO", "00:90:E8": "Moxa", "00:A0:45": "Phoenix Contact", "00:0E:8C": "Siemens",
        "00:1B:1B": "Siemens", "00:80:F4": "Schneider Electric", "00:0C:C6": "Ka-Ro", "00:50:C2": "IEEE registered", "00:1D:9C": "Rockwell"}


def mac_for(host: str) -> Dict[str, str]:
    """The MAC address of a host the PC has talked to on its own network, read from the neighbour table. A host behind a
    router (over a VPN, say) has none: the router answers for it. Returns {} then."""
    import subprocess
    try:
        if os.name == "nt":
            ut = subprocess.run(["arp", "-a", host], capture_output=True, text=True, timeout=3, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout
        else:
            ut = subprocess.run(["ip", "neigh", "show", host], capture_output=True, text=True, timeout=3).stdout
    except (OSError, subprocess.SubprocessError):
        return {}
    m = re.search(r"\b((?:[0-9a-fA-F]{2}[-:]){5}[0-9a-fA-F]{2})\b", ut)
    if not m:
        return {}
    mac = m.group(1).replace("-", ":").upper()
    if mac in ("FF:FF:FF:FF:FF:FF", "00:00:00:00:00:00"):
        return {}
    return {"mac": mac, "mac_vendor": _OUI.get(mac[:8], "")}
