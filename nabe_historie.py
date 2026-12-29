"""NABE - what the plant was, for as long as the program has been open.

The numbers on the screen are always read now. This keeps what they were, so that the plant can be turned back to the moment
something happened, and so that a point has a curve before anybody thought of asking for one. It is kept in memory, for a day at
the most, and is gone when the program is closed: values are never put on the disk.

Kept is when a value became another one, not every reading, and a number only when it has moved so far that it would have been seen.
What nobody has read is not known: a point that was not looked at for a while is unknown from the last time it was, and what it said
before is never carried over the hole. The older half grows coarser when there is no more room, and on and off are never thinned out.

It is told of what others have read, and asks nothing itself. No network and no clock in here: times come in from outside."""
from __future__ import annotations

import json
import math
from array import array
from bisect import bisect_right
from typing import Any, Dict, Iterable, List, Optional, Tuple

ALDER = 24 * 3600.0               # nothing older than this is kept
MAKS = 900                        # changes of one point
MAKS_SERIER = 60000               # points
MAKS_PROVER = 2_000_000           # changes, all of them together
HULL = 120.0                      # seconds without a reading before it is no longer known what the value was
MAKS_ORD = 60                     # different texts one point can have said
FLAGG = {"in-alarm": 1, "fault": 2, "overridden": 4, "out-of-service": 8}
UKJENT = float("nan")


def steg(v: float) -> float:
    """How far a number has to move to be another one: two in a thousand, and never more than one whole, for a meter is read to the last."""
    return min(1.0, max(0.01, abs(v) * 0.002))


def maske(flagg: Iterable[str]) -> int:
    n = 0
    for f in flagg:
        n |= FLAGG.get(f, 0)
    return n


class _Serie:
    """The changes of one point: when, and to what. Words are numbers in a list of their own. NaN is that nobody knows."""
    __slots__ = ("t", "v", "ord", "sist", "hull")

    def __init__(self, ord_: bool = False) -> None:
        self.t, self.v = array("d"), array("d")
        self.ord: Optional[List[Any]] = [] if ord_ else None
        self.sist = 0.0                                  # when it was last read,
        self.hull = HULL                                 # and how long that holds

    def _tall(self, v: Any) -> Optional[float]:
        """What `v` is in the list, or None when it cannot be kept."""
        if self.ord is None:
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                return float(v) if math.isfinite(v) else None
            if len(self.t):                              # it was a number until now: a new kind of answer begins anew
                self.t, self.v = array("d"), array("d")
            self.ord = []
        if v in self.ord:
            return float(self.ord.index(v))
        if len(self.ord) >= MAKS_ORD:
            return None
        self.ord.append(v)
        return float(len(self.ord) - 1)

    def noter(self, v: Any, t: float, hull: float) -> int:
        """One reading. Returns how many more there are in the list."""
        n = self._tall(v)
        if n is None:
            return 0
        foer = len(self.t)
        t = max(t, self.sist)                            # the clock of the PC can be set back, and time does not go that way
        if foer and t - self.sist > self.hull:
            if not math.isnan(self.v[-1]):
                self.t.append(self.sist + 1.0)
                self.v.append(UKJENT)
        self.sist, self.hull = t, hull
        siste = self.v[-1] if self.t else UKJENT
        if math.isnan(siste) or (n != siste if self.ord is not None else abs(n - siste) >= steg(siste)):
            self.t.append(t)
            self.v.append(n)
            if len(self.t) > MAKS:
                self.tynn(t)
        return len(self.t) - foer

    def tynn(self, t: float) -> None:
        """Room is made: first what is too old, then every step that is small in the older half. A change between two words is never taken away."""
        i = bisect_right(self.t, t - ALDER) - 1
        if i > 0:
            del self.t[:i], self.v[:i]
        if len(self.t) <= MAKS * 3 // 4:
            return
        if self.ord is not None:
            i = len(self.t) - MAKS * 3 // 4              # the oldest are let go: what is left is true
            del self.t[:i], self.v[:i]
            return
        halv, grov = len(self.t) // 2, 2.0
        while True:
            nt, nv = array("d", self.t[:1]), array("d", self.v[:1])
            for a, b in zip(self.t[1:halv], self.v[1:halv]):
                if math.isnan(b) or math.isnan(nv[-1]) or abs(b - nv[-1]) >= steg(nv[-1]) * grov:
                    nt.append(a)
                    nv.append(b)
            if len(nt) <= halv // 2 or grov > 4000:
                break
            grov *= 2
        if len(nt) > halv // 2:                          # one that jumps between far apart: the oldest are let go
            nt, nv = nt[-(halv // 2):], nv[-(halv // 2):]
        self.t, self.v = nt + self.t[halv:], nv + self.v[halv:]

    def ved(self, t: float) -> Any:
        """What it was at `t`. None: nobody knows."""
        i = bisect_right(self.t, t) - 1
        if i < 0 or t > self.sist + self.hull or math.isnan(self.v[i]):
            return None
        return self.v[i] if self.ord is None else self.ord[int(self.v[i])]


class _Enhet:
    __slots__ = ("serier", "flagg", "sist", "instans", "navn")

    def __init__(self) -> None:
        self.serier: Dict[str, _Serie] = {}
        self.flagg: Dict[str, _Serie] = {}               # only those that have been flagged
        self.sist = 0.0
        self.instans: Optional[int] = None
        self.navn: Dict[str, str] = {}                   # what some of its points are called, to know it again by


class Historie:
    def __init__(self) -> None:
        self.enheter: Dict[str, _Enhet] = {}
        self.fra = 0.0                                   # when the first of it was read
        self.antall = 0                                  # changes
        self.serier = 0

    def noter(self, adr: str, verdi: Dict[str, Any], flagg: Dict[str, List[str]], t: float, hull: float = HULL) -> None:
        """What one device said at `t`. `flagg` has those that were asked for their flags. `hull` is how long this holds, when it is not read again."""
        e = self.enheter.get(adr)
        if e is None:
            e = self.enheter[adr] = _Enhet()
        if t < e.sist - 2.0:
            return                                       # somebody comes with an older reading than the one that stands
        e.sist = max(e.sist, t)
        self.fra = self.fra or t
        for o, v in verdi.items():
            if v is None or isinstance(v, (list, dict)):
                continue
            s = e.serier.get(o)
            if s is None:
                if self.serier >= MAKS_SERIER:
                    continue
                s = e.serier[o] = _Serie(o.startswith(("binary", "multi-state")))
                self.serier += 1
            self.antall += s.noter(v, t, hull)
        for o, f in flagg.items():
            if f is None:
                continue
            m, s = maske(f), e.flagg.get(o)
            if s is None:
                if not m:
                    continue
                s = e.flagg[o] = _Serie()
                # It has been read for a while and was never flagged: that it was not, is known too.
                k = e.serier.get(o)
                if k is not None and len(k.t) and k.t[0] < t and k.sist >= t - hull:
                    self.antall += s.noter(0, k.t[0], ALDER)
            self.antall += s.noter(m, t, hull)
        if self.antall > MAKS_PROVER:
            self._slank(t)

    def _slank(self, t: float) -> None:
        for e in self.enheter.values():
            for s in list(e.serier.values()) + list(e.flagg.values()):
                if len(s.t) > 64:
                    del s.t[:len(s.t) // 3], s.v[:len(s.v) // 3]
        self.antall = sum(len(s.t) for e in self.enheter.values() for s in list(e.serier.values()) + list(e.flagg.values()))

    def kjenn(self, adr: str, instans: Optional[int], navn: Dict[str, str]) -> None:
        """Who answers at `adr` now. The same address in another plant is another device, and is not to have the past of the first one."""
        e = self.enheter.get(adr)
        if e is not None:
            felles = [o for o in e.navn if o in navn]
            annen = instans is not None and e.instans is not None and instans != e.instans
            if annen or (len(felles) >= 3 and sum(e.navn[o] != navn[o] for o in felles) > len(felles) // 2):
                self.glem([adr])
                e = None
        if e is None:
            e = self.enheter[adr] = _Enhet()
        e.instans = instans if instans is not None else e.instans
        e.navn = dict(list(navn.items())[:40]) or e.navn

    def glem(self, hvem: Iterable[str]) -> None:
        for a in hvem:
            e = self.enheter.pop(a, None)
            if e is not None:
                self.serier -= len(e.serier)
                self.antall -= sum(len(s.t) for s in list(e.serier.values()) + list(e.flagg.values()))
        if not self.enheter:
            self.fra = 0.0

    def rydd(self, aapne: Iterable[str], naa: float) -> None:
        """A device that is not open any more keeps its past until it is a day old, for a plant is often searched for once more. When there is
        little room it goes at once."""
        har, trangt = set(aapne), self.serier > MAKS_SERIER // 2
        self.glem([a for a, e in self.enheter.items() if a not in har and (trangt or naa - e.sist > ALDER)])

    # ------------------------------------------------------------ what is told
    def serie(self, adr: str, o: str, fra: float, til: float) -> Optional[Dict[str, Any]]:
        """The changes of one point from `fra` to `til`, with the one that held when it began. A hole is a null."""
        s = (self.enheter.get(adr) or _Enhet()).serier.get(o)
        if s is None or not len(s.t):
            return None
        i, j = max(0, bisect_right(s.t, fra) - 1), bisect_right(s.t, til)
        v = [None if math.isnan(x) else x if s.ord is None else s.ord[int(x)] for x in s.v[i:j]]
        return {"t": [round(max(x, fra), 1) for x in s.t[i:j]], "v": v, "sist": round(min(til, s.sist), 1), "gjelder": round(min(til, s.sist + s.hull), 1)}

    def endringer(self, adr: str, fra: float, til: float) -> Dict[str, List[Any]]:
        """The points of a device that were not at `til` what they were at `fra`: from, to, when the last of it happened and how many times it changed."""
        ut: Dict[str, List[Any]] = {}
        for o, s in (self.enheter.get(adr) or _Enhet()).serier.items():
            i, j = bisect_right(s.t, fra), bisect_right(s.t, til)
            if j <= i:
                continue
            a, b = s.ved(fra), s.ved(til)
            if a is None or b is None or (a == b and s.ord is None):
                continue
            ut[o] = [a, b, round(s.t[j - 1], 1), j - i]
        return ut

    def pakk(self, fra: float, til: float, aapne: Optional[Iterable[str]] = None) -> bytes:
        """All of it, for the page to turn the plant back with: a length, a head in JSON, and then the times and the values of every point after one
        another, 64 bits each. The page finds what stood at any moment without asking again. Only whole pieces are copied in here, so that a large
        plant is packed in a few milliseconds and holds nobody up."""
        tider, verdier, enheter = array("d"), array("d"), {}
        har = None if aapne is None else set(aapne)
        for adr, e in list(self.enheter.items()):
            if har is not None and adr not in har:
                continue
            deler = []
            for kilde in (e.serier, e.flagg):
                l = []
                for o, s in list(kilde.items()):
                    i, j = max(0, bisect_right(s.t, fra) - 1), bisect_right(s.t, til)
                    if j <= i:
                        continue
                    tider.extend(s.t[i:j])
                    verdier.extend(s.v[i:j])
                    l.append([o, j - i, round(s.sist + s.hull, 1), s.ord if s.ord is not None else 0])
                deler.append(l)
            if deler[0]:
                enheter[adr] = {"p": deler[0], "f": deler[1]}
        hode = json.dumps({"fra": fra, "til": til, "enheter": enheter}, separators=(",", ":"), ensure_ascii=False, default=str).encode()
        hode += b" " * (-(len(hode) + 4) % 8)
        return len(hode).to_bytes(4, "little") + hode + tider.tobytes() + verdier.tobytes()
