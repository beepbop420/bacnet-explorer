"""NABE - who answers, followed over time.

A scan tells who answered once. What a technician needs to know is who stopped, when, how often, and whether it was the
controller or something in front of it. This keeps that account.

It learns from the traffic there is anyway: every answer and every question that got none is noted (`noter`). Only a device
that has been quiet for a while is asked something small (`forfall` says who is next), so a plant that is being read costs
nothing extra and an idle one costs a question a device every half minute.

A device is one of these:
  ok        it answers
  treg      it answers, and takes far longer than it usually does
  ustabil   it answers, and lets questions fall in between, or has gone and come back more than once in an hour
  borte     the last three questions got no answer
  ukjent    nothing is known yet

The word has a memory. One that is known to miss answers is not gone each time it misses three, it has to be silent for a minute and a half;
and it is steady again when it has answered everything for five. Without that a controller that answers every other question
changed its word two hundred times an hour, and the street it lives in blinked. One that keeps falling out has to answer twice in
a row to be back, and more often the more it falls.

When several go at the same time it is not they who are ill. `samlet` finds what they have in common: the router in front
of them, the plant's line, or the adapter in this PC. That is where to look, and that is what gets the blame: a line that drops
twice does not make twenty-eight controllers unsteady. `ujevne` says the same about a line that is up, and loses answers for many
of those who are on it.

Every minute of the last day is kept as one sign for each device, so the street can be wound back to see how it was.

No network and no clock of its own in here: times come in from outside, so all of it can be tested."""
from __future__ import annotations

import collections
import gzip
import json
import statistics
from array import array
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional, Tuple

DOGN = 1440                       # minutes that are kept
HVILE = 30.0                      # seconds a device may be quiet before it is asked
TETT = 10.0                       # and when it is unsteady: a closer look
TAKT = 3.0                        # questions a second at the most, for all of them together
BORTE_ETTER = 3                   # unanswered in a row
STILLE = 90.0                     # seconds without an answer before one that is unsteady is gone
JEVN = 300.0                      # seconds without a miss before it is steady again, and without an answer when it is the line that loses them
SAMTIDIG = 100.0                  # seconds between the first and the last to go, for it to be one event


class _Enhet:
    __slots__ = ("info", "hendelser", "rekke", "borte_fra", "sist_ok", "sist_hort", "sist_spurt", "proved", "normal", "fall", "tegn", "ms", "minutt", "teller", "maalt", "meldt", "annet", "siden", "felles", "ujevn", "linje", "paa", "rett", "haster")

    def __init__(self) -> None:
        self.info: Dict[str, Any] = {}
        self.hendelser: Deque[Tuple[float, bool, float]] = collections.deque(maxlen=90)
        self.rekke = 0
        self.rett = 0                                        # answers in a row
        self.borte_fra = 0.0
        self.sist_ok = 0.0
        self.sist_hort = 0.0
        self.sist_spurt = 0.0
        self.proved = 0
        self.normal: Optional[float] = None
        self.fall: Deque[float] = collections.deque(maxlen=40)
        self.tegn = array("B", bytes(DOGN))
        self.ms = array("H", bytes(DOGN * 2))
        self.minutt = 0
        self.teller = [0, 0, 0.0]
        self.maalt = 0
        self.meldt = "ukjent"
        self.siden = 0.0
        self.ujevn = 0.0                                     # it is unsteady until then
        self.linje = 0.0                                     # the line it is on is, until then
        self.paa: List[float] = [0.0]                        # when anybody on that line was heard last, shared by them all
        self.haster = False                                  # something has happened on its line: ask it now
        self.felles: Optional[Tuple[str, str]] = None        # what it went down together with
        self.annet: Optional[Dict[str, Any]] = None          # what else the address answers to while this one is gone


class Kontakt:
    def __init__(self, mappe: Optional[Path] = None) -> None:
        self.fil = Path(mappe) / "kontakt.json.gz" if mappe else None
        self.enheter: Dict[str, _Enhet] = {}
        self.fulgt: Dict[str, Dict[str, Any]] = {}
        self.logg: Deque[Dict[str, Any]] = collections.deque(maxlen=2000)
        self._nr = 0
        self._neste = 0.0
        self.aktive: Dict[Tuple[str, str], Dict[str, Any]] = {}
        self.fellesfall: Dict[Tuple[str, str], Deque[float]] = {}
        self.ujevnt: set = set()
        self.linjer: Dict[Tuple[str, str], List[float]] = {}
        self.loest: Dict[Tuple[str, str], float] = {}        # when what they had in common was over
        if self.fil:
            self._les()

    # ------------------------------------------------------------ who is followed
    def folg(self, enheter: List[Dict[str, Any]], naa: float) -> None:
        """The devices that are open now. `gruppe` is the plant, `nett` the network behind a router, `kort` the adapter."""
        self.fulgt = {str(e["adr"]): e for e in enheter if e.get("adr")}
        for adr, info in self.fulgt.items():
            e = self.enheter.setdefault(adr, _Enhet())
            e.info = info
            e.paa = self.linjer.setdefault((str(info.get("gruppe") or ""), str(info.get("nett") or "")), e.paa)
            if not e.sist_spurt:
                e.sist_spurt = naa - HVILE + 2         # a new one is not asked the moment it turns up: it has just answered a scan

    # ------------------------------------------------------------ what happened
    def noter(self, adr: str, ok: bool, ms: float = 0.0, naa: float = 0.0, sendt: Optional[float] = None) -> None:
        """An answer, or a question that got none. `sendt` is when it was asked: one that has answered something since has missed a
        question, and is not on its way out. `ms` is how long a small question took. 0 for a large one, which says that the
        device is there and nothing about how quick it is."""
        e = self.enheter.get(adr)
        if e is None or adr not in self.fulgt:
            return
        self._til_minutt(e, naa)
        e.sist_hort = naa
        e.hendelser.append((naa, ok, ms))
        if ok:
            if e.felles or e.meldt == "borte":
                # What it missed while it was gone is one fall and not twenty answers missing. When it was the line, it is not even that.
                while len(e.hendelser) > 1 and not e.hendelser[-2][1]:
                    del e.hendelser[-2]
            nylig = [h for h in e.hendelser if naa - h[0] <= 600]
            tap = sum(1 for h in nylig if not h[1])
            if tap >= 2 and tap / len(nylig) >= .06 and naa - max(h[0] for h in nylig if not h[1]) < JEVN:
                e.ujevn = max(e.ujevn, max(h[0] for h in nylig if not h[1]) + JEVN)
            e.rekke, e.proved, e.sist_ok, e.paa[0] = 0, 0, naa, naa
            e.rett += 1
            if ms > 0:
                e.normal = ms if e.normal is None else (.97 * e.normal + .03 * ms if ms < 6 * e.normal + 200 else e.normal)
                e.teller[2] += ms
                e.maalt += 1
            e.teller[0] += 1
        else:
            if sendt is None or sendt >= e.sist_ok:
                if not e.rekke and e.meldt != "borte":
                    e.borte_fra = naa
                e.rekke += 1
                e.rett = 0
            e.teller[1] += 1
            if naa < e.ujevn:
                e.ujevn = naa + JEVN
        i = e.minutt % DOGN
        o, t, s = e.teller
        e.tegn[i] = 1 if o and not t else 2 if o else 3
        e.ms[i] = min(65535, int(s / e.maalt)) if e.maalt else 0
        self._meld(adr, e, naa)

    def glem_tap(self, adr: str, naa: float) -> None:
        """What it missed the last minutes was because it was asked for too much at once. That is not a bad line."""
        e = self.enheter.get(adr)
        if e is None or e.meldt == "borte":
            return
        e.hendelser = collections.deque((h for h in e.hendelser if h[1] or naa - h[0] > 300), maxlen=90)
        e.ujevn, e.rekke, e.teller[1] = 0.0, 0, 0
        self._meld(adr, e, naa)

    def _til_minutt(self, e: _Enhet, naa: float) -> None:
        m = int(naa // 60)
        if m == e.minutt:
            return
        # What was skipped is not known, and is to be empty and not what stood there a day ago.
        for x in range(max(e.minutt + 1, m - DOGN + 1), m + 1):
            e.tegn[x % DOGN] = 0
            e.ms[x % DOGN] = 0
        e.minutt, e.teller, e.maalt = m, [0, 0, 0.0], 0

    def _meld(self, adr: str, e: _Enhet, naa: float) -> None:
        foer, s, felles = e.meldt, self.stand(e, naa), bool(e.felles)
        if foer == "borte" and s != "borte":
            e.annet, e.meldt = None, ""
            if felles:                                 # the line is up again: ask the others now, and not when their turn comes
                for x in self.fulgt:
                    if self.enheter[x].felles == e.felles and self.enheter[x] is not e:
                        self.enheter[x].haster = True
            else:
                e.fall.append(naa)
            s = self.stand(e, naa)                     # with this fall counted
        if s != "borte":
            e.felles = None
            if not e.rekke:
                e.borte_fra = 0.0
        e.meldt = s
        if s == foer:
            return
        fra = e.siden
        e.siden = e.borte_fra if s == "borte" else naa
        if s == "borte" and not e.felles:              # is it alone about it? The others on the line that have not been heard since are asked
            for x in self._naboer(adr):
                if self.enheter[x].sist_ok <= e.borte_fra and not self.enheter[x].rekke:
                    self.enheter[x].haster = True
        if s == "borte" or foer == "borte" or s in ("ustabil", "treg"):
            self._nr += 1
            self.logg.append({"nr": self._nr, "t": round(e.siden, 1), "adr": adr, "navn": str(e.info.get("navn") or adr), "gruppe": str(e.info.get("gruppe") or ""), "nett": str(e.info.get("nett") or ""), "kort": str(e.info.get("kort") or ""),
                              "hva": s if s in ("borte", "ustabil", "treg") else "tilbake", **({"varte": round(naa - fra, 1)} if foer == "borte" else {}), **({"felles": True} if foer == "borte" and (felles or self.aktive) else {})})

    # ------------------------------------------------------------ how it is
    @staticmethod
    def stand(e: _Enhet, naa: float) -> str:
        if not e.hendelser:
            return "ukjent"
        # Those it is missing right now may be the start of being gone. Unsteady is to miss some and answer after.
        fall = sum(1 for f in e.fall if naa - f <= 3600)
        ujevn = naa < e.ujevn or fall >= 2
        # On a line that loses answers for everybody, one of them has to be silent for longer before that says something about it. When
        # nobody on it is heard, it is the line that is cut, and that is told as soon as anywhere else.
        if e.rekke >= BORTE_ETTER and (e.felles or e.meldt == "borte" or not (ujevn or naa < e.linje) or naa - e.sist_ok >= (JEVN if naa < e.linje and naa - e.paa[0] < STILLE else STILLE)):
            return "borte"
        if ujevn:
            return "borte" if e.meldt == "borte" and naa >= e.linje and e.rett < max(2, min(4, fall)) and not e.felles else "ustabil"
        svar = [h[2] for h in e.hendelser if h[1] and h[2] > 0][-9:]
        if len(svar) >= 5 and e.normal is not None and statistics.median(svar) > (.6 if e.meldt == "treg" else 1.0) * max(500.0, 5 * e.normal):
            return "treg"
        return "ok" if e.sist_ok else "ukjent"

    def status(self, naa: float) -> Dict[str, Dict[str, Any]]:
        ut = {}
        for adr in self.fulgt:
            e = self.enheter[adr]
            self._meld(adr, e, naa)
            nylig = [h for h in e.hendelser if naa - h[0] <= 600]
            svar = [h[2] for h in nylig if h[1] and h[2] > 0]
            ut[adr] = {"s": self.stand(e, naa), "siden": round(e.siden, 1) if e.siden else None, "ms": round(statistics.median(svar), 1) if svar else None,
                       "normal": round(e.normal, 1) if e.normal is not None else None, "spurt": len(nylig), "tap": sum(1 for h in nylig if not h[1]),
                       "fall": sum(1 for f in e.fall if naa - f <= 86400), "sist": round(e.sist_ok, 1) if e.sist_ok else None}
            if naa < e.ujevn:                              # it is called unsteady for a while after the last miss, and by then the queue can be past it
                ut[adr]["mist"] = round(e.ujevn - JEVN, 1)
            if e.annet and e.annet["svar"]:
                ut[adr]["annet"] = e.annet["svar"]
        return ut

    def samlet(self, naa: float) -> List[Dict[str, Any]]:
        """What those that are gone have in common, the largest first: adapter, plant, network behind a router. One alone is one alone."""
        borte = {a: self.enheter[a] for a in self.fulgt if self.stand(self.enheter[a], naa) == "borte"}
        ut: List[Dict[str, Any]] = []
        tatt: set = set()

        def proev(hva: str, nokkel, del_=None) -> None:
            grupper: Dict[Any, List[str]] = {}
            for a, i in self.fulgt.items():
                k = nokkel(i)
                if k and a not in tatt:
                    grupper.setdefault(k, []).append(a)
            for k, alle in grupper.items():
                ned = [a for a in alle if a in borte]
                if len(ned) < 2 or len(ned) < .8 * len(alle):
                    continue
                # One plant that still answers clears the adapter, and one trunk that still answers clears the plant's line.
                if del_:
                    deler: Dict[Any, List[bool]] = {}
                    for a in alle:
                        deler.setdefault(del_(self.fulgt[a]), []).append(a in borte)
                    if any(sum(x) < .8 * len(x) for x in deler.values()):
                        continue
                tider = sorted(borte[a].borte_fra for a in ned)
                # Nearly all of them inside a minute and a half: those that were gone before do not count against it.
                midt = tider[len(tider) // 2]
                if sum(1 for x in tider if abs(x - midt) <= SAMTIDIG) < .7 * len(tider):
                    continue
                tatt.update(ned)
                i = self.fulgt[ned[0]]
                ut.append({"hva": hva, "id": k if isinstance(k, str) else k[-1], "gruppe": str(i.get("gruppe") or ""), "antall": len(ned), "av": len(alle), "siden": round(midt, 1), "enheter": ned})

        anlegg = {str(i.get("gruppe") or "") for i in self.fulgt.values()}
        if len(anlegg) > 1:
            proev("kort", lambda i: i.get("kort") if len({str(x.get("gruppe")) for x in self.fulgt.values() if x.get("kort") == i.get("kort")}) > 1 else None, lambda i: str(i.get("gruppe")))
        proev("anlegg", lambda i: i.get("gruppe"), lambda i: str(i.get("nett") or ""))
        proev("nett", lambda i: (i.get("gruppe"), str(i["nett"])) if i.get("nett") else None)
        for a, e in borte.items():
            if a in tatt:
                continue
            # It went with the others, and they are on their way back. Its turn to answer has not come yet.
            if e.felles and (e.felles in self.aktive or naa - self.loest.get(e.felles, -1e9) < SAMTIDIG):
                continue
            # Nobody on the same line has been heard since it went: this may be the first of them all, and it is said when that is known.
            # On a line that is known to lose answers it is the line that is spoken of, until one has been gone for a good while.
            g = self._naboer(a)
            if len(g) > 1 and naa - e.borte_fra < (JEVN if naa < e.linje else SAMTIDIG if not any(self.enheter[x].sist_ok > e.borte_fra for x in g) else 0):
                continue
            ut.append({"hva": "enhet", "id": a, "gruppe": str(e.info.get("gruppe") or ""), "antall": 1, "av": 1, "siden": round(e.borte_fra, 1), "enheter": [a]})
        for x in ut:
            f = next((self.enheter[a].annet for a in x["enheter"] if self.enheter[a].annet and self.enheter[a].annet["svar"]), None)
            if f:
                x["annet"], x["annet_hos"] = f["svar"], f["adr"]
        self._felles(ut, naa)
        return sorted(ut, key=lambda x: -x["antall"])

    def sjekk(self, naa: float) -> Optional[str]:
        """The one to look closer at now: is it the controller that is dead, or only what it says? One of those that went together is
        enough, a few seconds after they went, and again every other minute as long as they are gone."""
        for x in self.samlet(naa):
            if x["hva"] not in ("enhet", "anlegg", "kort") or naa - x["siden"] < 4:
                continue
            valgt = next((a for a in x["enheter"] if self.enheter[a].annet), None) or next((a for a in x["enheter"] if not self.fulgt[a].get("nett")), None)
            if valgt is None:
                continue
            e = self.enheter[valgt]
            if e.annet is None or naa - e.annet["t"] > 120:
                e.annet = {"svar": (e.annet or {}).get("svar", ""), "t": naa, "adr": valgt}
                return valgt
        return None

    def funn(self, adr: str, svar: str, naa: float) -> None:
        """What the look gave: ads, fox, opcua, ping, or ingen when nothing at all answers there."""
        e = self.enheter.get(adr)
        if e is not None and e.rekke >= BORTE_ETTER:
            e.annet = {"svar": svar, "t": naa, "adr": adr}

    def _felles(self, ut: List[Dict[str, Any]], naa: float) -> None:
        naa_ = {(x["hva"], x["gruppe"] + "/" + x["id"] if x["hva"] == "nett" else x["id"]): x for x in ut if x["hva"] != "enhet"}
        for k, x in naa_.items():
            for a in x["enheter"]:
                self.enheter[a].felles = k
            if k not in self.aktive:
                self.aktive[k] = {"siden": x["siden"], "antall": x["antall"], "gruppe": x["gruppe"], "id": x["id"]}
                self.fellesfall.setdefault(k, collections.deque(maxlen=40)).append(x["siden"])
                if sum(1 for f in self.fellesfall[k] if naa - f <= 3600) >= 2:
                    for a in self._paa(k):             # the line comes and goes: the next short break puts no lights out
                        self.enheter[a].linje = naa + 3600
                med = set(x["enheter"])
                for r in self.logg:                       # one event in the account, not one for each of them
                    if r["adr"] in med and r["hva"] == "borte" and abs(r["t"] - x["siden"]) <= 2 * SAMTIDIG:
                        r["felles"] = True
                self._nr += 1
                self.logg.append({"nr": self._nr, "t": x["siden"], "adr": "", "navn": x["id"], "gruppe": x["gruppe"], "nett": x["id"] if x["hva"] == "nett" else "", "kort": x["id"] if x["hva"] == "kort" else "", "hva": "borte", "slag": x["hva"], "antall": x["antall"]})
            x["fall"] = sum(1 for f in self.fellesfall[k] if naa - f <= 86400)
        for k in [k for k in self.aktive if k not in naa_]:
            a = self.aktive.pop(k)
            self.loest[k] = naa
            self._nr += 1
            self.logg.append({"nr": self._nr, "t": round(naa, 1), "adr": "", "navn": a["id"], "gruppe": a["gruppe"], "nett": a["id"] if k[0] == "nett" else "", "kort": a["id"] if k[0] == "kort" else "", "hva": "tilbake", "slag": k[0], "antall": a["antall"], "varte": round(naa - a["siden"], 1)})

    def _naboer(self, adr: str) -> List[str]:
        """The others on the same line."""
        g = [(i.get("gruppe"), i.get("nett")) for i in (self.fulgt.get(adr) or {},)][0]
        return [x for x, i in self.fulgt.items() if x != adr and (i.get("gruppe"), i.get("nett")) == g]

    def _paa(self, k: Tuple[str, str]) -> List[str]:
        felt = {"kort": lambda i: i.get("kort"), "anlegg": lambda i: i.get("gruppe"), "nett": lambda i: f"{i.get('gruppe')}/{i['nett']}" if i.get("nett") else None}[k[0]]
        return [a for a, i in self.fulgt.items() if str(felt(i) or "") == k[1]]

    def ujevne(self, naa: float) -> List[Dict[str, Any]]:
        """The lines that are up and still lose answers: a plant, or a network behind a router, where many of the devices are unsteady,
        or that has gone and come back more than once in an hour. It is said once, about the line, and not once for each of them."""
        ut: List[Dict[str, Any]] = []
        tatt: set = set()
        for hva, felt in (("anlegg", lambda i: str(i.get("gruppe") or "")), ("nett", lambda i: f"{i.get('gruppe')}/{i['nett']}" if i.get("nett") else "")):
            for id_ in sorted({felt(i) for i in self.fulgt.values()} - {""}):
                k, alle = (hva, id_), [a for a, i in self.fulgt.items() if felt(i) == id_]
                if len(alle) < 3 or k in self.aktive or tatt.issuperset(alle):
                    self.ujevnt.discard(k)
                    continue
                u = [a for a in alle if naa < self.enheter[a].ujevn or sum(1 for x in self.enheter[a].fall if naa - x <= 3600) >= 2]
                f = sum(1 for t in self.fellesfall.get(k, ()) if naa - t <= 3600)
                if f < 2 and (len(u) < 3 or len(u) < (.25 if k in self.ujevnt else .4) * len(alle)):
                    self.ujevnt.discard(k)
                    continue
                self.ujevnt.add(k)
                tatt.update(alle)
                for a in alle:
                    self.enheter[a].linje = max(self.enheter[a].linje, naa + JEVN)
                ut.append({"hva": hva, "id": id_.split("/")[-1] if hva == "nett" else id_, "gruppe": str(self.fulgt[alle[0]].get("gruppe") or ""), "antall": len(u), "av": len(alle), "fall": f, "enheter": alle})
        return ut

    # ------------------------------------------------------------ who to ask
    def forfall(self, naa: float) -> List[str]:
        """The ones to ask now. One that is gone is tried again after ten seconds, then twenty, up to a minute between."""
        if naa < self._neste:
            return []
        vanlig = max(HVILE, len(self.fulgt) / TAKT)
        beste, best = None, 0.0
        for adr in self.fulgt:
            e = self.enheter[adr]
            s = e.meldt
            hvile = max(vanlig, float(e.info.get("hvile") or 0))
            vent = 0.0 if e.haster else min(60.0, 10.0 * 2 ** max(0, e.proved - 1)) if s == "borte" else max(TETT, len(self.fulgt) / TAKT) if s in ("ustabil", "treg") or e.rekke else hvile
            over = naa - max(e.sist_hort, e.sist_spurt) - vent
            if over >= 0 and (beste is None or over > best):
                beste, best = adr, over
        if beste is None:
            return []
        e = self.enheter[beste]
        e.sist_spurt = naa
        e.haster = False
        if e.meldt == "borte":
            e.proved += 1
        self._neste = naa + 1 / TAKT
        return [beste]

    # ------------------------------------------------------------ how it was
    def historie(self, naa: float, minutter: int = 60) -> Dict[str, Any]:
        """One sign a minute for each device, oldest first: 0 not known, 1 answered, 2 some fell, 3 none answered."""
        n = max(1, min(DOGN, minutter))
        m1 = int(naa // 60)
        ut = {}
        for adr in self.fulgt:
            e = self.enheter[adr]
            self._til_minutt(e, naa)
            ut[adr] = "".join(str(e.tegn[x % DOGN]) for x in range(m1 - n + 1, m1 + 1))
        return {"slutt": m1 * 60, "n": n, "enheter": ut}

    def tider(self, adr: str, naa: float, minutter: int = 60) -> List[int]:
        e = self.enheter.get(adr)
        if not e:
            return []
        self._til_minutt(e, naa)
        m1 = int(naa // 60)
        return [e.ms[x % DOGN] for x in range(m1 - max(1, min(DOGN, minutter)) + 1, m1 + 1)]

    # ------------------------------------------------------------ kept
    def lagre(self, naa: float) -> None:
        if not self.fil:
            return
        d = {"v": 1, "t": naa, "nr": self._nr, "logg": [x for x in self.logg if naa - x["t"] < 14 * 86400],
             "enheter": {a: {"m": e.minutt, "tegn": bytes(e.tegn).hex(), "normal": e.normal, "fall": list(e.fall), "ok": e.sist_ok} for a, e in self.enheter.items() if e.sist_hort and naa - e.sist_hort < 86400}}
        self.fil.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.fil.with_suffix(".ny")
        tmp.write_bytes(gzip.compress(json.dumps(d, ensure_ascii=False).encode("utf-8"), 5))
        tmp.replace(self.fil)

    def _les(self) -> None:
        try:
            d = json.loads(gzip.decompress(self.fil.read_bytes()).decode("utf-8"))
            self._nr = int(d.get("nr") or 0)
            self.logg.extend(d.get("logg") or [])
            for a, x in (d.get("enheter") or {}).items():
                e = self.enheter[a] = _Enhet()
                tegn = bytes.fromhex(x["tegn"])
                if len(tegn) == DOGN:
                    e.tegn = array("B", tegn)
                    e.minutt = int(x["m"])
                e.normal = x.get("normal")
                e.fall.extend(x.get("fall") or [])
        except (OSError, ValueError, KeyError, TypeError):
            pass                                       # no account from before: it starts now
