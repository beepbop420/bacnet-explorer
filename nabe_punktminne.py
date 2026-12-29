"""NABE - what a controller has told about its points before.

The names, the descriptions, the units and the texts of the states do not change by themselves. They are most of what is read
when a device is opened, and most of the wait. Here they are kept on this PC, one file for each device, so the next time the
list is on screen at once and only the values have to be fetched.

A device says itself when something about its objects has been changed: the number `database-revision` goes up. That number and
the number of objects are asked for first, every time. When they are the same as last time, what is kept is right. When they are
not, or the device has been given another programme, everything is read again.

Values are never kept. A number that is shown has been read now. The same goes for the few points that write what they are doing into
their own description (`levende`): that they do so is kept, and what they say is asked for together with the values.
"""
from __future__ import annotations

import gzip
import hashlib
import json
import os
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

UTGAVE = 2                      # 2: meters, hours, texts and dates are points too. What 1 kept is half a list, and is read anew
MAKS_FILER = 600
MAKS_ALDER = 120 * 86400        # a device nobody has opened for four months is read from the start
SJEKK_ETTER = 24 * 3600         # older than this the names are read through once more, quietly, after the values are shown


class Punktminne:
    def __init__(self, mappe: Path):
        self.mappe = Path(mappe)

    def _fil(self, adresse: str, instans: Any) -> Path:
        return self.mappe / (hashlib.sha1(f"{adresse}|{instans}".encode("utf-8")).hexdigest()[:24] + ".json.gz")

    def hent(self, adresse: str, instans: Any) -> Optional[Dict[str, Any]]:
        f = self._fil(adresse, instans)
        try:
            if time.time() - f.stat().st_mtime > MAKS_ALDER:
                return None
            d = json.loads(gzip.decompress(f.read_bytes()).decode("utf-8"))
        except (OSError, ValueError, EOFError):
            return None
        if d.get("utgave") != UTGAVE or d.get("adresse") != adresse or d.get("instans") != instans or not d.get("punkter"):
            return None
        return d

    def lagre(self, adresse: str, instans: Any, revisjon: Any, antall: int, typer: Dict[str, int], punkter: List[Dict[str, Any]],
              identitet: Optional[Dict[str, Any]] = None, evner: Optional[Dict[str, Any]] = None) -> bool:
        """Kept only when every point has its name: half a list would be taken for the whole one the next time."""
        if not punkter or any(not p.get("name") for p in punkter):
            return False
        felt = ("objid", "name", "description", "units", "unit_symbol", "state_text", "type", "instance", "writable", "numeric", "skala")
        d = {"utgave": UTGAVE, "adresse": adresse, "instans": instans, "revisjon": revisjon, "antall": antall, "typer": typer, "t": time.time(),
             "identitet": {k: v for k, v in (identitet or {}).items() if k not in ("device-time", "clock-drift")},
             "evner": {k: v for k, v in (evner or {}).items() if v is not None},
             "punkter": [{**{k: p[k] for k in felt if p.get(k) not in (None, "")}, **({"description": p["levende"][0]} if p.get("levende") and p["levende"][0] else {})} for p in punkter]}
        try:
            self.mappe.mkdir(parents=True, exist_ok=True)
            f = self._fil(adresse, instans)
            tmp = f.with_suffix(".tmp")
            tmp.write_bytes(gzip.compress(json.dumps(d, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), 5))
            os.replace(tmp, f)
            self._rydd()
            return True
        except OSError:
            return False

    def glem(self, adresse: str, instans: Any) -> None:
        try:
            self._fil(adresse, instans).unlink()
        except OSError:
            pass

    def _rydd(self) -> None:
        filer = list(self.mappe.glob("*.json.gz"))
        if len(filer) <= MAKS_FILER:
            return
        for f in sorted(filer, key=lambda f: f.stat().st_mtime)[: len(filer) - MAKS_FILER]:
            try:
                f.unlink()
            except OSError:
                pass


def som_punkter(d: Dict[str, Any]) -> List[Dict[str, Any]]:
    """The points as the screen wants them, without a value: that one is on its way."""
    ut = []
    for p in d["punkter"]:
        x = {"name": "", "description": "", "units": None, "unit_symbol": "", "value": None, "status": [], "status_lest": False, "writable": False, "numeric": False, "unread": True, "venter": True}
        x.update(p)
        ut.append(x)
    return ut
