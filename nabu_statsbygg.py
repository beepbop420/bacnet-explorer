"""Statsbygg plants: their tags read, their folders written, everything between drawn by the same engine as any other plant.

Their manual (PA 5601 annex 5) names a point 100501_3200_002_04_RTB02_K_X4: building, system with four digits, number,
sub number, component with three letters, and what it does. Everything that draws here knows the tags the other plants
have, 320.002.RT402.K_X4. So the tags are read into those, the pages are drawn, and every path in them is written back
to where a Statsbygg station has the point: 100501/3200/002/04/RTB02/K_X4. A room comes before its sub number
(5640/001/1001/01/RTC01/PV), a signal without a component goes to Diverse.

No page is made in two ways: what is right for a plant here is right for the others, and the other way round."""
from __future__ import annotations

import html
import posixpath
import re
from collections import Counter

_TAGG = re.compile(r"^(\d{6})[._](\d{4})[._]([0-9U]{3})[._](.+)$")
_OU = re.compile(r"^(\d{6})[._](OU[A-Z]\d{1,4})[._](.+)$")
_ROM = re.compile(r"R[0-9A-ZÆØÅa-zæøå]{2,}")
# their system numbers, as the tags of the other plants have them
_SYS3 = {"3601": "360", "3602": "360", "3103": "310", "3101": "310", "7320": "320", "5640": "564"}
_FAST_NULL = {"RD": "4", "RP": "4", "RT": "9", "QD": "4", "JP": "4", "SB": "4", "RF": "4", "SC": "4"}      # sits on no side: which hundred it gets


def les(tag: str) -> dict | None:
    """The parts of a mark, or None when it is not one. Dots and underscores are the same thing here."""
    t = str(tag or "").strip()
    if m := _OU.match(t):
        return {"bygg": m[1], "ou": m[2], "rest": [x for x in re.split(r"[._]", m[3]) if x], "kode": "", "nr": "", "under": "", "rom": "", "komp": m[2], "funk": ""}
    m = _TAGG.match(t)
    if not m:
        return None
    d = [x for x in re.split(r"[._]", m[4]) if x]
    ut = {"bygg": m[1], "kode": m[2], "nr": m[3], "rom": "", "under": "", "komp": "", "funk": "", "ou": "", "rest": []}
    if m[2].startswith("56") and len(d) > 2 and not re.fullmatch(r"\d\d", d[0]) and (re.fullmatch(r"\d\d", d[1]) or d[1].startswith("OU")) and not re.fullmatch(r"OU[A-Z]\d+", d[0]):
        ut["rom"], d = d[0], d[1:]                                # the path of a station, not a tag: the room stands first
    elif len(d) > 2 and _ROM.fullmatch(d[-1]) and (m[2].startswith("56") or re.fullmatch(r"R\d{3,5}", d[-1])):
        ut["rom"], d = d[-1][1:], d[:-1]
    if d and re.fullmatch(r"\d\d", d[0]) and len(d) > 1:
        ut["under"], d = d[0], d[1:]
    if len(d) > 1:
        ut["komp"], d = d[0], d[1:]
    ut["rest"], ut["funk"] = d, "_".join(d)
    return ut


def sted(m: dict) -> list[str]:
    """Folders and slot, the way their stations are set up."""
    if m["ou"]:
        return [m["bygg"], m["ou"], *m["rest"]]
    ut = [m["bygg"], m["kode"], m["nr"]]
    if m["rom"]:
        ut.append(m["rom"])
    if m["under"]:
        ut.append(m["under"])
    if re.fullmatch(r"OU[A-Z]\d+", m["komp"]):                # the room controller keeps its modes in folders: OUB01/PlantMode/KMD
        return ut + [m["komp"], *m["rest"]]
    return ut + [m["komp"] or "Diverse", m["funk"]]


def fysisk(m: dict) -> dict:
    """The mark on the thing, taken apart: what their includes show as %tfmKomponent% and %tfmMerke%."""
    if m["ou"]:
        nr = int(re.sub(r"\D", "", m["ou"]) or 1)
        return {"tfmMerke": f"+{m['bygg']}=434.{nr:03d}-OU001", "tfmBygg": m["bygg"], "tfmHovedsystem": "434", "tfmUndersystem": f"{nr:03d}", "tfmKomponent": "OU001"}
    s = m["kode"][:3]
    ut = {"tfmMerke": f"+{m['bygg']}={s}.{m['nr']}", "tfmBygg": m["bygg"], "tfmHovedsystem": s, "tfmUndersystem": m["nr"]}
    if k := _fysisk_komp(m):
        ut["tfmMerke"] += f"-{k}"
        ut["tfmKomponent"] = k
    if m["rom"]:
        ut["tfmRom"] = m["rom"]
    if m["under"]:
        ut["tfmUndernummer"] = m["under"]
    if m["funk"]:
        ut["tfmFunksjonskode"] = m["funk"]
    return ut


def _fysisk_komp(m: dict) -> str:
    k = re.fullmatch(r"([A-ZÆØÅ]{2})[A-ZÆØÅ](\d{2,4})", m["komp"])
    if not k:
        return m["komp"] if re.fullmatch(r"[A-ZÆØÅ]{2}\d{2,3}", m["komp"]) else ""
    forst = "6" if m["kode"].startswith("56") else "9" if m["komp"].startswith("RTD") else str(int(m["under"] or 0))
    return f"{k[1]}{forst}{k[2][-2:]}"


def merke_deler(c: str) -> dict:
    """|C| as somebody wrote it: +100501=320.002-RT402 or =320.002-RT402."""
    m = re.search(r"(?:\+([\w.]+))?=(\d{3})\.(\w{2,4})(?:-([A-ZÆØÅ]{2}\d{2,4}\w?))?", str(c or ""))
    if not m:
        return {}
    ut = {"tfmHovedsystem": m[2], "tfmUndersystem": m[3]}
    if m[1]:
        ut["tfmBygg"] = m[1]
    if m[4]:
        ut["tfmKomponent"] = m[4]
    return ut


def andel(spec: dict) -> float:
    """How much of the list is written their way."""
    alle = med = 0
    for e in spec.get("enheter") or []:
        for f in (e.get("rader") or []) if isinstance(e, dict) else []:
            alle += 1
            med += bool(isinstance(f, (list, tuple)) and len(f) > 3 and les(f[3]))
    return med / alle if alle else 0.0


def gjelder(spec: dict) -> bool:
    return andel(spec) >= 0.4


def _enhetsnavn(e: dict) -> str:
    return (e.get("navn") or "Enhet").strip() or "Enhet"


def merkede(spec: dict) -> set[str]:
    """In a plant where the others are named another way: the controllers that carry the marks."""
    return {_enhetsnavn(e) for e in spec.get("enheter") or [] if isinstance(e, dict) and andel({"enheter": [e]}) >= 0.4}


# --------------------------------------------------------------------------- the tags the engine knows
class _Koder:
    """One classic code per component of a system, and never the same for two."""

    def __init__(self):
        self.av: dict[tuple, str] = {}
        self.brukt: set[tuple] = set()

    def finn(self, sted_: tuple, m: dict, tekst: str) -> str:
        n = (*sted_, m["under"], m["komp"])
        if n in self.av:
            return self.av[n]
        kode = self._lag(m, tekst)
        k = re.fullmatch(r"([A-ZÆØÅ]{2})(\d)(\d\d)", kode)
        i = 0
        while (*sted_, kode) in self.brukt and k and i < 90:
            i += 1
            kode = f"{k[1]}{k[2]}{(int(k[3]) + i) % 100:02d}"
        while (*sted_, kode) in self.brukt:
            kode += "x"
        self.brukt.add((*sted_, kode))
        self.av[n] = kode
        return kode

    @staticmethod
    def _lag(m: dict, tekst: str) -> str:
        k = re.fullmatch(r"([A-ZÆØÅ]{2})[A-ZÆØÅ]?(\d{2,4})", m["komp"])
        if not k:
            return re.sub(r"[^\w]", "_", m["komp"])
        a, nn, u = k[1], k[2][-2:], m["under"]
        if m["kode"].startswith("56"):
            return f"{a}{u[-1] if a in ('SQ', 'SK') and u in ('04', '05') else '6'}{nn}"
        if a == "LR" and m["kode"].startswith("36") and u in ("03", "04", "05"):
            # the converter of a fan is where the fan's signals are, and the fan is what the picture draws
            a = "LR" if re.search(r"roter|gjenvinner|varmegjv|rotor", tekst, re.I) else "JV"
        if u in ("04", "05"):
            forst = u[-1]
        elif u in ("01", "02"):                                   # intake and exhaust, on the supply and the extract side
            forst = "4" if u == "01" else "5"
            if a in ("RT", "RP", "RH", "RF") and int(nn) < 6:
                nn = f"{int(nn) + 5:02d}"                         # never the first of its side: that one is the regulated one
        elif u == "03":
            forst = "3"
        else:
            forst = "9" if m["komp"].startswith("RTD") else _FAST_NULL.get(a, "0") if a != "RT" else "6"
        return f"{a}{forst}{nn}"


def _ellers(tag: str) -> list[str]:
    """A tag in a Statsbygg plant that is not one of their marks stays where it would be in any other."""
    import nabu_px as nx
    mapper, slot = nx.stasjon_deler(tag)
    return [*mapper, slot]


class Kart:
    """The plant with the tags the engine knows, and the way back. With `bare` only those controllers carry the marks, and
    the rest of the plant is left as it is."""

    def __init__(self, spec: dict, bare: set[str] | None = None):
        self.bare = bare
        self.koder = _Koder()
        self.plass: dict[str, tuple[list[str], str]] = {}        # row key -> (folders and slot, the mark on the thing)
        self.v2r: dict[str, str] = {}
        self.mappe: dict[str, str] = {}
        self.under: dict[str, str] = {}                           # RT601_PV -> $301/RTC01/PV, for the includes that look inside a room
        self.tatt: dict[str, str] = {}
        enheter = []
        syst = self._systemer(dict(spec, enheter=[e for e in spec.get("enheter") or [] if self.har(_enhetsnavn(e))]))
        for e in spec.get("enheter") or []:
            navn, rader = _enhetsnavn(e), []
            if not self.har(navn):
                enheter.append(e)
                continue
            tekster: dict[tuple, str] = {}
            for f in e.get("rader") or []:
                if (m := les(f[3])) and m["komp"]:
                    k = (m["kode"], m["nr"], m["rom"], m["under"], m["komp"])
                    tekster[k] = (tekster.get(k, "") + " " + str(f[10]))[:600]
            for i, f in enumerate(e.get("rader") or []):
                f = list(f) + [""] * (36 - len(f))
                m = les(f[3])
                nokkel = f"{navn}#{i}"
                self.plass[nokkel] = (sted(m) if m else _ellers(f[3]), str(f[34] or ""))
                if m:
                    f[3] = self._klassisk(m, navn, tekster.get((m["kode"], m["nr"], m["rom"], m["under"], m["komp"]), ""), syst)
                f[35] = nokkel
                rader.append(f)
            enheter.append(dict(e, rader=rader))
        v = dict(spec.get("valg") or {}, **({"oppsett": "stasjon", "oppsettValgt": True} if self.hele else {}))
        self.spec = dict(spec, enheter=enheter, valg=v, _kart=self)

    @property
    def hele(self) -> bool:
        """The whole plant is theirs, and not just one of its controllers."""
        return self.bare is None

    def har(self, enhet: str) -> bool:
        return self.bare is None or enhet in self.bare

    @staticmethod
    def _systemer(spec: dict) -> dict[tuple, str]:
        """What each system is called here. An extract fan of its own (3602.001) beside a unit with the same number
        (3601.001) must not end up as one system."""
        sett = {(m["bygg"], m["kode"], m["nr"]) for e in spec.get("enheter") or [] for f in e.get("rader") or [] if (m := les(f[3])) and not m["ou"]}
        ut: dict[tuple, str] = {}
        brukt: set[tuple] = set()
        for b, k, n in sorted(sett):
            s = _SYS3.get(k, k[:3])
            nr = n
            if (b, s, nr) in brukt:
                nr = next((f"{i:03d}" for i in range(900, 1000) if (b, s, f"{i:03d}") not in brukt), n)
            brukt.add((b, s, nr))
            ut[(b, k, n)] = f"{s}.{nr}"
        return ut

    def _klassisk(self, m: dict, enhet: str, tekst: str, syst: dict) -> str:
        hode = f"+{m['bygg']}"
        if m["ou"]:
            return ".".join([hode, "SYSTEM", re.sub(r"^OU[A-Z]0*(\d+)$", lambda x: f"OU{int(x[1]):03d}", m["ou"]), "_".join(m["rest"])])
        s = syst[(m["bygg"], m["kode"], m["nr"])]
        rom = [m["rom"]] if m["rom"] else []
        if not m["komp"]:
            return ".".join([hode, s, *rom, m["funk"]])
        kode = self.koder.finn((enhet, m["bygg"], s, m["rom"]) if not m["kode"].startswith("56") else (m["bygg"], s), m, tekst)
        return ".".join([hode, s, *rom, kode, m["funk"]])

    # ----------------------------------------------------------------- the way back
    def knytt(self, spec2: dict) -> None:
        """Where each point is with the engine's tags, and where a Statsbygg station has it."""
        import nabo_bog as nb
        import nabu_px as nx
        hale: dict[str, Counter] = {}
        for e in spec2.get("enheter") or []:
            navn = (e.get("navn") or "Enhet").strip() or "Enhet"
            rot = nx._enhet_ord(spec2, navn)[5:]
            self.mappe.setdefault(rot, rot)
            self.mappe.setdefault(rot + "/points", rot + "/points")
            for f in e.get("rader") or []:
                if len(f) < 36 or f[35] not in self.plass:
                    continue
                deler, _ = self.plass[f[35]]
                v = nx._ord(spec2, navn, str(f[3]), re.split(r"[._]", str(f[3]))[-1])[5:]
                r = rot + "/points/" + "/".join(nb.slot(x) for x in deler)
                self.v2r[v] = r
                vd, rd = v.split("/"), r.split("/")
                n0 = rot.count("/") + 2                         # the first folder under points
                ou = len(deler) > 1 and deler[1].startswith("OU")
                for i in range(1, 3 if ou else 4):
                    if n0 + i < len(vd) and n0 + i < len(rd):
                        self.mappe.setdefault("/".join(vd[:n0 + i]), "/".join(rd[:n0 + (min(i, 1) if ou else i)]))
                if len(deler) > 5 and deler[1].startswith("56"):            # the folder of the room
                    self.mappe.setdefault("/".join(vd[:n0 + 4]), "/".join(rd[:n0 + 4]))
                    hale.setdefault("/".join(vd[n0 + 4:]), Counter())["/".join(rd[n0 + 4:])] += 1
                    if len(vd) - n0 > 5:
                        hale.setdefault("/".join(vd[n0 + 4:-1]), Counter())["/".join(rd[n0 + 4:-1])] += 1
                self.mappe.setdefault("/".join(vd[:-1]), "/".join(rd[:-1]))
        self.under = {k: c.most_common(1)[0][0] for k, c in hale.items()}

    def hjem(self, o: str) -> str:
        """The path in their station for a path the engine wrote."""
        if o in self.v2r:
            return self.v2r[o]
        foran, bak = o, []
        while foran and foran not in self.mappe:
            foran, _, d = foran.rpartition("/")
            bak.insert(0, d)
        return "/".join([self.mappe[foran], *bak]) if foran else o

    def _ord(self, raa: str, vbase: str, rbase: str) -> str:
        """One ord, relative ones kept relative."""
        m = re.match(r"^(station:\|)?slot:(.*?)((?:/set)?(?:\|.*)?)$", raa, re.S)
        if not m or m[2].startswith("NA") and len(m[2]) == 2 or m[2] == "" and not m[1]:
            return raa
        inn = m[2]
        if inn.startswith("/"):
            if not inn.startswith("/Drivers/"):
                return raa
            return f"{m[1] or ''}slot:{self.hjem(inn)}{m[3]}"
        if not vbase:
            return raa
        o = posixpath.normpath(vbase + "/" + inn)
        ny = self.hjem(o)
        if ny == rbase:
            return f"{m[1] or ''}slot:{m[3]}"
        return f"{m[1] or ''}slot:{posixpath.relpath(ny, rbase)}{m[3]}"

    def px(self, xml: str, vbase: str = "") -> str:
        """A page with every path in it written for their station."""
        import nabu_modul as nm
        rbase = self.hjem(vbase) if vbase else ""

        def attr(m: re.Match) -> str:
            v = html.unescape(m[2])
            if "slot:" not in v or "$(" in v:
                return m[0]
            deler = [self._ord(x, vbase, rbase) for x in v.split("\n")]
            return f'{m[1]}="{html.escape(chr(10).join(deler), quote=True).replace(chr(10), "&#xa;")}"'

        def vari(m: re.Match) -> str:
            return "=s:" + nm._esc_var(self._ord(nm._dec(m[1]), vbase, rbase))
        x = re.sub(r"\b(ord|hyperlink|value)=\"([^\"]*)\"", attr, xml)
        x = re.sub(r"=s:((?:station\$3a\$7c)?slot\$3a[^|\"]*)", vari, x)
        return self.inni(self.merket(x))

    @staticmethod
    def merket(xml: str) -> str:
        """A sensor of theirs is a folder with MV in it, and an include that shows the name of the point would call every one of
        them MV. The free includes take the name as a text: the mark on the thing."""
        import nabu_inc
        import nabu_modul as nm

        def en(m: re.Match) -> str:
            kort, v = m["fil"], dict(q.partition("=")[::2] for q in html.unescape(m["vars"]).split("|"))
            o = nm._dec(v.get("slotPath", "")[2:])
            d = o.rstrip("/").split("/")
            if len(d) < 3 or not re.fullmatch(r"[A-ZÆØÅ]{1,4}\d?", nm._dec(d[-1])) or not re.fullmatch(r"[A-ZÆØÅ]{2,4}\d{1,3}", nm._dec(d[-2])):
                return m[0]
            merke, na, sp = nm._dec(d[-2]), "s:" + nm._esc_var("slot:NA"), v.get("slotPathSp") or ""
            if kort in ("sensor/inc_O", "sensor/inc_N", "sensor/inc_V", "sensor/inc_H", "sensor/inc_vegg_H"):
                til = "freeTag/include/sensor/" + {"O": "up", "N": "down", "V": "left", "H": "right", "vegg_H": "right_wall_outside"}[kort[11:]] + ".px"
                ny = {"slotPathPV": v["slotPath"], "slotPathSPK": sp if len(sp) > 2 else na, "slotPathSP": na, "slotPathA": na, "slotPathUteKomp": na}
                flytt = nabu_inc._flytt(f"beckhoff/TC2/include/{kort}.px", til)
            elif kort == "digital/inc_O":
                til, ny = "freeTag/include/sensor/up_digital.px", {"slotPathA": v["slotPath"], "slotPathService": na}
                flytt = (60.0, 50.0, 0.0, 40.0)
            elif kort == "sensor/inc_delta_hori_airfilter_up":
                til = "freeTag/include/sensor/delta/hori_filter_up.px"
                ny = {"slotPathMV": v["slotPath"], "slotPathKV": na, "slotPathSP": na, "slotPathSPK": sp if len(sp) > 2 else na, "slotPathPopup": v["slotPath"]}
                flytt = (100.0, 100.0, -5.0, -10.0)
            else:
                return m[0]
            if not nabu_inc.nk.modul_fil("px/" + til):
                return m[0]
            plass = m["plass"]
            if flytt and plass:
                x, y, *_ = (float(q) for q in plass.split(","))
                plass = f"{x + flytt[2]:.1f},{y + flytt[3]:.1f},{flytt[0]:.1f},{flytt[1]:.1f}"
            return f'<PxInclude layout="{plass}" ord="module://{m["modul"]}/px/{til}" variables="{html.escape("|".join(f"{k}={q}" for k, q in ny.items()), quote=True)}"><String name="Tag" value="{html.escape(merke, quote=True)}"/></PxInclude>'
        return re.sub(r'<PxInclude\b(?=[^>]*\blayout="(?P<plass>[^"]*)")(?=[^>]*\bord="module://(?P<modul>\w+)/px/beckhoff/TC2/include/(?P<fil>[\w/]+)\.px")(?=[^>]*\bvariables="(?P<vars>[^"]*)")[^>]*/>', en, xml)

    def inni(self, xml: str) -> str:
        """An include that looks inside a room for RT601_PV finds it under 01 as RTC01/PV."""
        if not self.under:
            return xml
        x = re.sub(r"(\$\((?:Rommappe|rommappe|slotPathRom|rom)\)/)([\w$]+(?:/[\w$]+)?)(?=[\"|<])", lambda m: m[1] + self.under.get(m[2], m[2]), xml)
        return re.sub(r'(ord="slot:)([A-ZÆØÅ]{2}\d{3}[\w$]*(?:/[\w$]+)?)(?=["|]|/set)', lambda m: m[1] + self.under.get(m[2], m[2]), x) if "Rom" in x[:4000] and "$(" not in x[:200] else x

    def ferdig(self, spec2: dict, sider: dict, bib=None) -> None:
        """Every page of the plant, written back. The pages keep their names: 320/320_002.px is what a person looks for."""
        import nabu_px as nx
        self.knytt(spec2)
        for t in sider.values():
            if t is None:
                continue
            vb = getattr(t, "base", None) or ""
            t.xml = self.px(getattr(t, "xml", None) or nx.tegning_til_px(t), vb)
            if vb:
                t.base = self.hjem(vb)
            if getattr(t, "delt", None):
                t.delt = type(t.delt)(self.hjem(o) for o in t.delt)
            if getattr(t, "ekstra", None):
                t.ekstra = {k: self.inni(v) if isinstance(v, str) else v for k, v in t.ekstra.items()}
        if bib is not None:
            for k in list(bib.filer):
                bib.filer[k] = self.inni(bib.filer[k])

    def ekte(self, spec2: dict) -> dict:
        """The list the bog is built from, with the folders their stations have."""
        enheter = []
        for e in spec2.get("enheter") or []:
            rader = []
            for f in e.get("rader") or []:
                f = list(f)
                if len(f) > 35 and f[35] in self.plass:
                    deler, c = self.plass[f[35]]
                    f[3], f[34] = ".".join(deler), c
                rader.append(f)
            enheter.append(dict(e, rader=rader))
        return dict(spec2, enheter=enheter)

    def nokler(self, d: dict) -> dict:
        """A dictionary of station paths, with their paths."""
        return type(d)({("slot:" + self.hjem(k[5:]) if k.startswith("slot:") else self.hjem(k)): v for k, v in d.items()})


def start(spec: dict) -> Kart | None:
    """The plant read, when it is one of theirs, or when some of its controllers are."""
    if gjelder(spec):
        return Kart(spec)
    bare = merkede(spec)
    return Kart(spec, bare) if bare else None


# --------------------------------------------------------------------------- what the bog needs besides
def tfm(sti: str, c: str = "") -> dict[str, str]:
    """The slots their includes read on a point, from its place and from the mark somebody wrote on the thing."""
    m = les(sti)
    if not m:
        return {}
    ut = fysisk(m)
    fra = merke_deler(c)
    if fra:
        ut.update(fra)
        ut["tfmMerke"] = str(c).strip() if str(c).strip().startswith("+") else f"+{m['bygg']}{str(c).strip()}"
    return ut


def visninger(navn: str, beskr: str, i_vent: bool) -> list[tuple[str, str]]:
    """The views of a component folder, from the module's own family for Statsbygg."""
    n = navn.upper()
    if n.startswith("JP"):
        return [("Komponentbilde", "equipment/pump/pump_single.px")]
    if n.startswith(("JV", "JW")) or n.startswith("LR") and i_vent and not re.search(r"roter|gjenvinner|varmegjv", beskr or "", re.I):
        return [("Komponentbilde", "equipment/fan/fan_single.px")]
    if n.startswith("SQ"):
        return [("Komponentbilde", "damper/knxio/vav.px")]
    if n.startswith("OE"):
        return [("Komponentbilde", "meters/view_thermal_mv1_til_mv6.px")]
    if n.startswith(("SB", "SC")):
        return [("Komponentbilde", "equipment/valve/valve.px")]
    if n.startswith(("RT", "RP", "RD", "RF", "RH", "RY")):
        return [("Komponentbilde", "equipment/sensor/Komponentbilde.px"), ("Kompensering", "equipment/sensor/Kompensering.px"), ("KomponentbildeSettings", "equipment/sensor/KomponentbildeSettings.px")]
    if n.startswith("IK"):
        return [("Komponentbilde", "equipment/compressor/comp_double.px")]
    return []


PUNKT = {"Punktbilde": "point/Punktbilde.px", "PunktbildeAlarm": "point/PunktbildeAlarm.px", "PunktbildeTrendTabell": "point/PunktbildeTrendTable.px", "PunktbildeSettings": "point/PunktbildeSettings.px"}
