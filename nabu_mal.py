"""NABU: pictures made by editing the templates in nabu_maler/std (your own pages), not by drawing new ones.

The template keeps its layout, includes and texts. Only the station paths are swapped for the ones of this plant, the
title and the schedule names are changed, and what the plant does not have is reported."""
from __future__ import annotations

import os
import posixpath
import re

import nabu_px as nx

MAPPE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "nabu_maler", "std")


def les(navn: str) -> str | None:
    p = os.path.join(MAPPE, navn)
    return open(p, encoding="utf-8").read() if os.path.exists(p) else None


def _dec(s: str) -> str:
    return re.sub(r"\$([0-9a-fA-F]{2})", lambda m: chr(int(m.group(1), 16)), s)


def _rel(base: str, rel: str) -> str:
    """A relative station path ('IV001/x', '../../../..') on top of the folder of the system."""
    p = posixpath.normpath(base + "/" + rel) if rel else base
    return p


def kjente(spec: dict, an: dict) -> set[str]:
    """Every folder and point that exists in the plant, with all the folders above them."""
    ut: set[str] = set()
    for s in an["systemer"]:
        for k in s["komp"].values():
            f = nx._komp_ord(spec, k)
            for p in k["punkter"]:
                o = nx._ord(spec, p["enhet"], p["sti"], p["slot"])
                while o and o not in ut and "/" in o:
                    ut.add(o)
                    o = o.rsplit("/", 1)[0]
    return ut


def system_mappe(spec: dict, s: dict) -> str | None:
    for k in s["komp"].values():
        if not k["ledd"] and k["punkter"]:
            f = nx._komp_ord(spec, k)
            if f:
                return f.rsplit("/", 1)[0]
    return None


def tilpass(xml: str, base: str, kjent: set[str], bytt: dict[str, str]) -> tuple[str, list[str]]:
    """Swaps the station paths of a template for this plant's, and says which ones the plant has no match for."""
    mangler: list[str] = []

    def ok(o: str) -> bool:
        o = re.sub(r"\|view:.*$", "", o)
        o = re.sub(r"/set$", "", o)
        if "/schedules/" in o or o.count("/") < 4:
            return True
        if o not in kjent:
            mangler.append(o.rsplit("/points/", 1)[-1])
            return False
        return True

    def abs_ord(rel: str) -> str:
        return "slot:" + _rel(base[len("slot:"):], rel)

    def bind(m):
        v = m.group(2)
        if v.startswith("slot:") and not v.startswith("slot:/"):
            o = abs_ord(v[5:])
            ok(o)
            return f'{m.group(1)}"{o}"'
        return m.group(0)
    xml = re.sub(r'(\bord=)"([^"]*)"', bind, xml)

    def var(m):
        navn, v = m.group(1), _dec(m.group(2))
        if v.startswith("slot:") and not v.startswith("slot:/"):
            o = abs_ord(v[5:])
            if not ok(o):
                o = nx._ingen(base)
            return f"{navn}=s:{nx._esc_var(o)}"
        if v.startswith("station:|slot:/Drivers"):
            # an absolute path to the template plant: keep what comes after the system folder
            etter = re.sub(r"^.*?/points/[^/]+/\$3\d{3}/\$3\d{3}", "", v)
            return f"{navn}=s:{nx._esc_var(base + etter)}"
        return m.group(0)
    xml = re.sub(r'(\bslot\w*|\b[A-Za-z]\w*)=s:([^|"]*)', var, xml)
    for a, b in bytt.items():
        xml = xml.replace(a, b)
    return xml, sorted(set(mangler))
