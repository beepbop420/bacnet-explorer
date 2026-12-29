"""NABU: the rule book. What a component is, from its code and its description, and what it is drawn as.

A plant can have more than the ones NABU was tried on: a snow melting loop with a ground sensor, an electric boiler
beside the district heating, a dry cooler on the roof, an overtime button in the corridor. Each kind stands here once,
with the codes people give it, the words they describe it with, the include that draws it, and where it belongs. The
pictures ask the book instead of knowing the answer themselves, and so does the symbol palette in the editor.

A description says more than a code: SK is a damper in one plant and a heat recovery bypass in the next. So the words are
read first, the code second, and a rule can say what it is not.
"""
from __future__ import annotations

import functools
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass

import nabu_kilder as nk


@dataclass(frozen=True)
class Slag:
    """How a kind of thing is drawn: the include, its size, which signal goes in which variable, and the bare symbol."""
    px: str
    w: float
    h: float
    vars: tuple[tuple[str, str], ...]      # (variable, role)
    tag: str                                # the property that holds the name
    symbol: str                             # the picture used when nothing is connected yet
    sw: float = 40.0
    sh: float = 40.0
    std: tuple[tuple[str, str], ...] = ()   # texts besides the name


_F = "freeTag/include/"
_MAALER = (("OEslotPathEnergy", "ENERGI"), ("OEslotPathPower", "EFFEKT"), ("OEslotPathVolume", "VOLUM"), ("OEslotPathError", "A"),
           ("RT4slotPathPV", "TUR"), ("RT5slotPathPV", "RETUR"), ("slotPathPopup", "*"))
_FOLER = (("slotPathPV", "PV"), ("slotPathSPK", "SPK"), ("slotPathSP", "SP"), ("slotPathA", "A"), ("slotPathUteKomp", ""))
_MOTOR = (("slotPathS", "S"), ("slotPathD", "D"), ("slotPathA", "A"), ("slotPathC", "C"), ("slotPathKMD", "KMD"), ("slotPathXS", "XS"), ("slotPathPopup", "*"))
_DP = (("slotPathMV", "PV"), ("slotPathKV", ""), ("slotPathSP", "SP"), ("slotPathSPK", "SPK"), ("slotPathPopup", "*"))
SLAG: dict[str, Slag] = {
    "foler": Slag(_F + "sensor/up.px", 60, 90, _FOLER, "Tag", "sensors/up.svg", 20, 30),
    "foler_ned": Slag(_F + "sensor/down.px", 60, 90, _FOLER, "Tag", "sensors/down.svg", 20, 30),
    "foler_h": Slag(_F + "sensor/right.px", 90, 40, _FOLER, "Tag", "sensors/right.svg", 30, 20),
    "foler_v": Slag(_F + "sensor/left.px", 90, 40, _FOLER, "Tag", "sensors/left.svg", 30, 20),
    "foler_rom": Slag(_F + "sensor/right_wall_inside.px", 100, 60, _FOLER, "Tag", "sensors/wall_right.svg"),
    "foler_ute": Slag(_F + "sensor/right_wall_outside.px", 100, 60, _FOLER, "Tag", "sensors/outside_right.svg"),
    "foler_fri": Slag(_F + "sensor/free_right.px", 80, 60, _FOLER, "Tag", "sensors/simple_right.svg", 20, 20),
    "digital": Slag(_F + "sensor/up_digital.px", 60, 50, (("slotPathA", "A|S|D|PV"), ("slotPathService", "SERVICE")), "Tag", "digital/up_white.svg", 20, 30),
    "dp_filter": Slag(_F + "sensor/delta/hori_filter_up.px", 100, 120, _DP, "Tag", "filter/air_horizontal.svg", 50, 80),
    "dp_vifte": Slag(_F + "sensor/delta/hori_fan_up.px", 120, 130, _DP, "Tag", "sensors/simple_up.svg", 20, 20),
    "dp_ror": Slag(_F + "sensor/delta/delta_pipe_hori_right.px", 80, 70, (("slotPathMV", "PV"), ("slotPathSP", "SP"), ("slotPathSPK", "SPK"), ("slotPathA", "A"), ("slotPathPopup", "*")),
                   "Tag", "sensors/simple_right.svg", 20, 30),
    "pumpe": Slag(_F + "pump/right_up.px", 80, 90, _MOTOR, "Tag", "pump/right_off.svg", 30, 30),
    "pumpe_opp": Slag(_F + "pump/up_left.px", 100, 40, _MOTOR, "Tag", "pump/up_off.svg", 30, 30),
    "vifte": Slag(_F + "fan/right.px", 80, 100, _MOTOR, "Tag", "fan/right_black.svg", 60, 60),
    "vifte_v": Slag(_F + "fan/left.px", 80, 100, _MOTOR, "Tag", "fan/left_black.svg", 60, 60),
    "ventil3": Slag(_F + "valve/analog/3_up_right.px", 100, 60, (("slotPathC", "C"), ("slotPathUteKompSPK", "SPK")), "Tag", "valve/three_way_up_right.svg"),
    "ventil2": Slag(_F + "valve/analog/2_vert_right.px", 90, 60, (("slotPathC", "C"), ("slotPathUteKompSPK", "SPK")), "Tag", "valve/two_way_vertical_right.svg", 30, 30),
    "ventil_dig": Slag(_F + "valve/digital/2_vert_right.px", 90, 60, (("slotPathS", "S|D|PV"), ("slotPathUteKompSPK", "")), "Tag", "valve/two_way_vertical_right.svg", 30, 30),
    "spjeld": Slag(_F + "damper/hori_up.px", 60, 150, (("slotPathC", "C"), ("slotPathS", "S|D")), "Tag", "damper/horizontal_45.svg", 50, 80),
    "kompressor": Slag(_F + "compressor/vp_kjol.px", 70, 100, (("slotPathS", "S|D"), ("slotPathA", "A"), ("slotPathKMD", "KMD"), ("slotPathPopup", "*")), "Tag", "compressor/right_white.svg"),
    "torrkjoler": Slag(_F + "coil/dry_cooler.px", 90, 110, (("slotPathS", "S"), ("slotPathD", "D"), ("slotPathA", "A"), ("slotPathKMD", "KMD"), ("slotPathPopup", "*")), "", "fan/down_white.svg", 60, 60),
    "elkjel": Slag(_F + "coil/el_boiler.px", 70, 150, (("slotPathC", "C"), ("slotPathS", "S|D"), ("slotPathA", "A"), ("slotPathKMD", "KMD")), "KompNavn", "heat/electric_boiler_off.svg", 60, 80),
    "energimaler": Slag(_F + "energymeter/hori_up.px", 140, 170, _MAALER, "Tag", "sensors/simple_up.svg", 20, 20),
    "energimaler_r": Slag(_F + "energymeter/hori_down.px", 140, 170, _MAALER, "Tag", "sensors/simple_down.svg", 20, 20),
    "energimaler_v": Slag(_F + "energymeter/vert_right.px", 290, 70, _MAALER, "Tag", "sensors/simple_right.svg", 20, 20),
    "vannmaler": Slag(_F + "watermeter/hori_up.px", 80, 90, (("slotPathFlow", "FLOW"), ("slotPathVolume", "VOLUM|PV"), ("slotPathA", "A"), ("slotPathPopup", "*")), "Tag", "sensors/simple_up.svg", 20, 20),
    "vannmaler_ned": Slag(_F + "watermeter/hori_down.px", 80, 90, (("slotPathFlow", "FLOW"), ("slotPathVolume", "VOLUM|PV"), ("slotPathA", "A"), ("slotPathPopup", "*")), "Tag", "sensors/simple_down.svg", 20, 20),
    "snosmelt": Slag(_F + "coil/snowmelt.px", 100, 120, (("slotPath", "*"), ("slotPathMoisture", "FUKT"), ("slotPathSnow", "SNO"), ("slotPathSnowMelt", "S|D"), ("slotPathTempGround", "BAKKE"),
                                                        ("slotPathTempSurface", "FLATE|PV")), "Tag", "coil/ground_grosch.svg", 60, 30, (("Snow", "Snø"), ("Moisture", "Fukt"))),
    "bakkefoler": Slag("", 60, 70, (("slotPath", "PV"),), "", "sensors/ground_up.svg", 30, 40),
    "ekspansjon": Slag("", 60, 60, (), "", "tank/expansion.svg"),
    "tank": Slag("", 60, 110, (), "", "tank/horizontal_rounded.svg", 60, 110),
    "bereder": Slag("", 60, 110, (), "", "tank/horizontal_rounded_el_outlets.svg", 60, 110),
    "radiator": Slag("", 60, 60, (), "", "heat/radiator_50.svg"),
    "gulvvarme": Slag("", 60, 60, (), "", "heat/floor_on.svg"),
    "takvarme": Slag("", 60, 60, (), "", "heat/roof_on.svg"),
    "veksler": Slag("", 40, 96, (), "", "heat/exchanger_horizontal.svg", 40, 96),
    "varmebatteri": Slag("", 50, 80, (), "", "coil/heat.svg", 50, 80),
    "elbatteri": Slag(_F + "coil/el_boiler.px", 70, 150, (("slotPathC", "C"), ("slotPathS", "S|D"), ("slotPathA", "A"), ("slotPathKMD", "KMD")), "KompNavn", "coil/heat_electric.svg", 50, 80),
    "kjolebatteri": Slag("", 50, 80, (), "", "coil/cool.svg", 50, 80),
    "gjenvinner_rot": Slag("", 50, 330, (), "", "heat_recovery/rotary.svg", 50, 330),
    "gjenvinner_kryss": Slag("", 90, 330, (), "", "heat_recovery/cross.svg", 90, 330),
    "lys": Slag("", 40, 40, (), "", "icon/bulb_white.svg", 24, 24),
    "el": Slag("", 40, 40, (), "", "icon/lightning_yellow.svg", 24, 24),
}


@dataclass(frozen=True)
class Regel:
    id: str
    navn: str
    en: str
    kode: str          # the letters in front of the number, as a regex for the whole code prefix
    ord: str           # words in the description
    slag: str
    sted: str = ""     # where it belongs: ute, inntak, kurs, hoved, topp, kort (a row on the card), rom, eget (its own band)
    ikke: str = ""     # words that say it is something else


# The order matters: the first rule whose words fit wins, then the first whose code fits.
REGLER: tuple[Regel, ...] = (
    # ---- outdoors
    Regel("snosmelt", "Snøsmelt", "Snow melting", r"", r"sn[øo]\s?-?smelt|gatevarme|bakkevarme|isfri|snow ?melt|sn[øo]anlegg|utvendig varme", "snosmelt", "topp", r"kurs|pumpe|ventil|\b(tur|retur)|temp"),
    Regel("bakkefoler", "Bakkeføler", "Ground sensor", r"MG|RTG|BT", r"bakkef[øo]ler|bakketemp|markf[øo]ler|f[øo]ler i (bakke|mark|grunn|asfalt)|overflatetemp|is-?f[øo]ler|sn[øo]-?f[øo]ler|sn[øo]sensor|snowsensor|ground (sensor|temp)", "bakkefoler", "topp"),
    Regel("fuktfoler_ute", "Fuktføler snøsmelt", "Snow and moisture sensor", r"", r"fukt.{0,14}(bakke|mark|sn[øo])|(bakke|mark|sn[øo]).{0,14}fukt|nedb[øo]rs?f[øo]ler|regnf[øo]ler", "bakkefoler", "topp"),
    Regel("utefoler", "Uteføler", "Outdoor sensor", r"RT9|TU|UT", r"utetemp|utef[øo]ler|temperaturf[øo]ler ute|ute ?temperatur|outdoor temp|outside temp|\bute\b", "foler_ute", "ute", r"uteluft|start|stopp|hyst|sp\b|settp|kurve|komp"),
    Regel("vaer", "Værstasjon", "Weather station", r"RV|RL9|WS", r"v[æa]rstasjon|vindhast|vindretn|vindf[øo]ler|solinnstr|lux ute|lysniv[åa] ute|weather", "foler_ute", "ute"),
    Regel("takrenne", "Varmekabel", "Heating cable", r"", r"varmekab|takrenne|nedl[øo]p|taksluk|heating cable|frostsikr", "el", "eget"),
    # ---- heat and cold sources
    Regel("elkjel", "Elkjel", "Electric boiler", r"IE|EK|EL", r"el(ektro)?-?\s?(kjel|kolbe|kassett|patron)|electric boiler|el[. ]?kjele", "elkjel", "hoved"),
    Regel("varmepumpe", "Varmepumpe", "Heat pump", r"IK|VP|IV", r"varmepumpe|heat ?pump|\bvp\s?\d", "kompressor", "hoved", r"str[øo]msforsyning"),
    Regel("kjolemaskin", "Kjølemaskin", "Chiller", r"IK|KM|IS", r"kj[øo]lemaskin|isvannsmaskin|iskj[øo]l|chiller|kuldemaskin|kj[øo]leaggregat", "kompressor", "hoved"),
    Regel("kompressor", "Kompressor", "Compressor", r"JK|KP", r"kompressor|compressor", "kompressor", "hoved"),
    Regel("torrkjoler", "Tørrkjøler", "Dry cooler", r"JT|TK|LC", r"t[øo]rrkj[øo]ler|dry ?cooler|kondensatorvifte|kj[øo]let[åa]rn|glykolkj[øo]ler", "torrkjoler", "hoved"),
    Regel("kjel", "Kjel", "Boiler", r"IB|IG|IO", r"\b(gass|olje|bio|pellets|flis|fyr)\w*\s?(kjel|kjele|brenner)|boiler|brenner", "elkjel", "hoved"),
    Regel("solfanger", "Solfanger", "Solar collector", r"", r"solfang|solvarme|solar (coll|heat)", "foler", "hoved"),
    Regel("brønn", "Energibrønn", "Energy well", r"", r"energibr[øo]nn|br[øo]nnpark|bergvarme|kollektor|brine", "foler", "hoved"),
    # ---- metering: before the sensors, since a meter holds temperatures too
    Regel("energimaler", "Energimåler", "Energy meter", r"OE|EM|QM", r"energim[åa]ler|varmem[åa]ler|kj[øo]lem[åa]ler|\bmwh\b|energy meter|termisk m[åa]ler", "energimaler", "hoved", r"el-?m[åa]ler|str[øo]mm[åa]ler|kwh el"),
    Regel("elmaler", "Elmåler", "Power meter", r"OE|EL", r"el-?m[åa]ler|str[øo]mm[åa]ler|kwh|effekt(m[åa]ler)?\b.*el|power meter|nettanalys", "el", "eget"),
    Regel("vannmaler", "Vannmåler", "Water meter", r"OF|RF|VM", r"vannm[åa]ler|vannmengdem[åa]ler|water ?meter|spedevann|p[åa]fyllingsm[åa]ler", "vannmaler", "hoved"),
    Regel("mengde_vann", "Vannmengde", "Water flow", r"RF", r"(vann|glykol)mengde|flow ?(meter|m[åa]ler)|str[øo]mningsm[åa]l", "vannmaler", "hoved", r"luft"),
    # ---- tanks and safety
    Regel("ekspansjon", "Ekspansjonskar", "Expansion vessel", r"NE|EX", r"ekspansjon|expansion|trykkholding", "ekspansjon", "hoved"),
    Regel("bereder", "Varmtvannsbereder", "Water heater", r"NW|VVB", r"bereder|varmtvannstank|water heater|vvb", "bereder", "hoved", r"kurs|pumpe|ventil|f[øo]ler"),
    Regel("tank", "Akkumulatortank", "Storage tank", r"NT|AT|ACC", r"akkumul|buffertank|akk\.?\s?tank|lagertank|storage tank", "tank", "hoved", r"f[øo]ler|temp"),
    Regel("lekkasje", "Lekkasjevakt", "Leak detector", r"RN|QL|LV9", r"lekkasje|vannvakt|leak|vann p[åa] gulv", "digital", "eget"),
    Regel("pumpekum", "Pumpekum", "Sump pump", r"", r"pumpekum|kloakk|spillvann|drenspumpe|overvann|septik|fettutskil|oljeutskil|grunnvann", "digital", "eget"),
    Regel("niva", "Nivå", "Level", r"RN|QN|LT", r"niv[åa](f[øo]ler|vakt|m[åa]ling)?|tank ?level|vannstand", "foler", "eget"),
    # ---- ventilation
    Regel("filter", "Filter", "Filter", r"QD|MF|FI", r"filter", "dp_filter", "kanal"),
    Regel("frostvakt", "Frostvakt", "Frost guard", r"QT|FR", r"frost(vakt|alarm|term)", "digital", "batteri"),
    Regel("roykdetektor", "Røykdetektor", "Smoke detector", r"RY|BR", r"r[øo]yk|smoke", "digital", "kanal", r"spjeld"),
    Regel("brannspjeld", "Brannspjeld", "Fire damper", r"SB9|KB|BSP|BS", r"brann-?spjeld|r[øo]ykspjeld|fire damper|branngass", "spjeld", "eget"),
    Regel("brannsentral", "Brannalarm", "Fire alarm", r"OS|BA", r"brann(alarm|sentral|sentreal|signal|vender)|fire alarm", "digital", "kort"),
    Regel("avtrekksskap", "Avtrekksskap", "Fume hood", r"", r"avtrekksskap|punktavsug|fume ?hood|kj[øo]kkenhette|kj[øo]kkenavtrekk|komfyravtrekk", "digital", "eget"),
    Regel("fukter", "Fukter", "Humidifier", r"LF|IF", r"(luft)?fukter|befukt|dampfukt|humidifier", "foler", "kanal"),
    Regel("fukt", "Fuktføler", "Humidity sensor", r"RH|MH", r"fuktf[øo]ler|luftfukt|relativ fukt|\brh\b|hygro|humidity", "foler", "kanal"),
    Regel("co2", "CO₂-føler", "CO₂ sensor", r"RY|RC|QC", r"co2|co₂|luftkvalitet|voc\b|air quality", "foler", "rom"),
    Regel("elbatteri", "Elektrisk varmebatteri", "Electric heating coil", r"LE|EB", r"el[-_ .]?(varme)?batteri|elektrisk (varme|batteri)|el-?vb|varmebatteri el", "elbatteri", "kanal"),
    Regel("dx", "DX-kjøling", "DX cooling", r"", r"\bdx\b|direkte ekspansjon|direct expansion", "kjolebatteri", "kanal"),
    Regel("gjenvinner", "Varmegjenvinner", "Heat recovery", r"LX|LR|VGV|VX", r"gjenvinner|heat recovery|rotor|kryssveksler|virkningsgrad|exchanger|efficiency", "gjenvinner_rot", "kanal"),
    Regel("viftevakt", "Viftevakt", "Fan guard", r"QP|QF", r"viftevakt|reimvakt|belt guard", "digital", "kanal"),
    Regel("luftmengde", "Luftmengde", "Air flow", r"RF|RD|QF", r"luftmengde|m3/?h luft|air ?flow|fan flow|exchanger flow", "dp_vifte", "kanal"),
    Regel("luftport", "Luftport", "Air curtain", r"JL|LP", r"luftport|portvifte|air curtain", "vifte", "eget"),
    Regel("aerotemper", "Aerotemper", "Unit heater", r"LA|AT", r"aerotemper|varmevifte|unit heater", "vifte", "eget"),
    Regel("fancoil", "Fancoil", "Fan coil", r"FC|JF", r"fan ?coil|viftekonvektor", "vifte", "rom"),
    # ---- people and rooms
    Regel("overtid", "Overtidsbryter", "Overtime button", r"XS|TM|HS|DI8|OT|OB", r"overtid|forlenget drift|timerbryter|tidsbryter|tilstedev[æa]relsesknapp|overtime|extended", "digital", "kort"),
    Regel("bevegelse", "Bevegelsesføler", "Motion sensor", r"RB|PIR|QB", r"bevegelse|tilstedev[æa]r|presence|occupancy|\bpir\b", "digital", "rom"),
    Regel("dor", "Dør- eller vinduskontakt", "Door or window contact", r"QW|KD|MK", r"vindu(skontakt)?|d[øo]rkontakt|magnetkontakt|port(kontakt| [åa]pen)|window contact|door", "digital", "rom", r"luftport"),
    Regel("sikkerhetsbryter", "Sikkerhetsbryter", "Isolator switch", r"XS|SB_XS|QS", r"sikkerhetsbryter|servicebryter|arbeidsbryter|isolator|safety switch", "digital", "kort"),
    Regel("nodstopp", "Nødstopp", "Emergency stop", r"XN|NS", r"n[øo]dstopp|emergency", "digital", "kort"),
    Regel("persienne", "Solavskjerming", "Sun shading", r"SP|SA|PE", r"persienn|solavskjerm|screens?\b|markise|blind", "digital", "eget"),
    Regel("lys", "Lys", "Lighting", r"EL|UL|KL|LS", r"\blys\b|utelys|belysning|n[øo]dlys|light", "lys", "eget", r"lysniv"),
    Regel("romfoler", "Romføler", "Room sensor", r"RT6|RT7", r"romtemp|romf[øo]ler|room temp|temperatur i rom", "foler_rom", "rom"),
    # ---- the common ones, by code
    Regel("dp", "Differansetrykk", "Differential pressure", r"RP|QD|DP|GP|PDT", r"differansetrykk|diff\.?\s?trykk|\bdp\b|trykkdiff|differential pressure", "dp_ror", "hoved", r"filter|kanal|luft"),
    Regel("trykk", "Trykkføler", "Pressure sensor", r"RP|GP|PT", r"trykk(giver|f[øo]ler|transm)?|pressure", "foler", "hoved"),
    Regel("temperatur", "Temperaturføler", "Temperature sensor", r"RT|GT|TT|TE|BT", r"temperatur|\btemp\b", "foler", "kurs"),
    Regel("pumpe", "Pumpe", "Pump", r"JP|P|CP|PU", r"pumpe|\bpump\b", "pumpe", "kurs"),
    Regel("vifte", "Vifte", "Fan", r"JV|JW|LF|FF|TF|AF|VI", r"vifte|\bfan\b", "vifte", "kanal"),
    Regel("magnetventil", "Magnetventil", "Solenoid valve", r"SE|MV|SM", r"magnetventil|stengeventil|avstengning|solenoid|on.?off.?ventil", "ventil_dig", "kurs"),
    Regel("ventil", "Reguleringsventil", "Control valve", r"SB|SV|SA|RV|VB", r"ventil|valve|shunt", "ventil3", "kurs", r"ventilasjon|ventilat"),
    Regel("spjeld", "Spjeld", "Damper", r"SK|KA|SQ|ST|SP|SM", r"spjeld|damper|\bvav\b|\bcav\b", "spjeld", "kanal"),
    Regel("frekvens", "Frekvensomformer", "Frequency converter", r"FO|TU|FU", r"frekvensomf|omformer|\bvfd\b|frequency", "el", "kort"),
)
_KODE = re.compile(r"^([A-Za-zÆØÅæøå]{1,4})(\d*)")
_VANLIGE = {"dp", "trykk", "temperatur", "pumpe", "vifte", "magnetventil", "ventil", "spjeld", "frekvens"}
_VED_ID = {r.id: r for r in REGLER}
# RT402 «temperatur etter gjenvinner» is a sensor, whatever it stands beside: letters that measure are never the machine
_MAALER = re.compile(r"R[TPFHBDN]|Q[DTPFLN]|G[TP]|T[ET]|PDT|PT")
_MASKINER = {"varmepumpe", "kjolemaskin", "kompressor", "torrkjoler", "kjel", "elkjel", "gjenvinner", "elbatteri", "dx", "bereder", "tank", "vifte", "pumpe", "ventil", "magnetventil", "spjeld", "luftport", "aerotemper",
             "fancoil", "fukter", "frekvens"}


@functools.lru_cache(maxsize=8192)
def kjenn(kode: str, tekst: str = "") -> Regel | None:
    """What a component is. The words decide; the code only when the words say nothing, or to break a tie."""
    t = (tekst or "").lower()
    m = _KODE.match(kode or "")
    pre, nr = (m.group(1).upper(), m.group(2)) if m else ("", "")

    def kodefit(r: Regel) -> bool:
        return bool(r.kode) and bool(re.fullmatch(rf"(?:{r.kode})\d*", pre + nr) if re.search(r"\d", r.kode) and re.fullmatch(rf"(?:{r.kode})\d*", pre + nr)
                                     else any(re.fullmatch(k, pre) for k in r.kode.split("|") if not re.search(r"\d", k)))
    treff = [r for r in REGLER if t and re.search(r.ord, t) and not (r.ikke and re.search(r.ikke, t))]
    if nr and _MAALER.fullmatch(pre) and any(r.id in _MASKINER for r in treff):
        treff = [r for r in treff if r.id not in _MASKINER or kodefit(r)] or [r for r in REGLER if r.id in ("dp", "trykk", "temperatur") and kodefit(r)][:1]
    egne = [r for r in treff if r.id not in _VANLIGE] or treff       # a room sensor before a sensor
    if egne:
        return next((r for r in egne if kodefit(r)), egne[0])
    return next((r for r in REGLER if kodefit(r)), None)


def regel(id_: str) -> Regel | None:
    return _VED_ID.get(id_)


# ---- signals: more roles than a motor or a valve has
_MER = {
    "ENERGI": r"energi|energy|mwh|kwh|kj[øo]rt energi", "EFFEKT": r"effekt|power|\bkw\b", "VOLUM": r"volum|volume|\bm3\b|m³|mengde akk",
    "FLOW": r"flow|gjennomstr|mengde|m3/h|l/h", "TUR": r"\btur|supply|fram|forward", "RETUR": r"retur|return",
    "FUKT": r"fukt|moist|\brh\b", "SNO": r"sn[øo]|snow|nedb[øo]r|\bis\b", "BAKKE": r"bakke|mark|grunn|ground", "FLATE": r"overflate|surface",
    "DP": r"^dp\b|differansetrykk", "KV": r"^kv\b",
    "XS": r"sikkerhetsbryter|servicebryter|\bxs\b", "SERVICE": r"service",
}


def roller_mer(plant, o: str, tekst: dict[str, str]) -> dict[str, str]:
    """The roles of nabu_inc, and those of meters and ground sensors, by name and description."""
    import nabu_inc
    ut = dict(nabu_inc.roller(plant, o, tekst))
    pkt = nabu_inc._under(plant, o) or {o.rsplit("/", 1)[-1]: o}
    for rolle, m in _MER.items():
        for n, p in pkt.items():
            if re.search(m, (n + " " + tekst.get(p, "")).lower()):
                ut.setdefault(rolle, p)
                break
    return ut


def lag_del(slag: str, navn: str, x: float, y: float, roller: dict[str, str] | None = None, o: str = "", ord_=None, lerret: bool = True) -> list[ET.Element]:
    """The elements that draw one thing at x, y: the include when there are signals for it, else its symbol and its name."""
    import nabu_modul as nm
    s = SLAG[slag]
    modul = nk.modulnavn()
    r = roller or {}
    if s.px and r and ord_ and nk.modul_fil("px/" + s.px):
        import nabu_inc
        a = nabu_inc._anker("px/" + s.px)
        w, h = (a[0], a[1]) if a and a[0] > 0 else (s.w, s.h)
        v = {}
        for var, rolle in s.vars:
            p = o if rolle == "*" else next((r[k] for k in rolle.split("|") if k in r), "")
            v[var] = ord_(p) if p else "slot:NA"
        e = ET.Element("PxInclude", {"layout": f"{x:.1f},{y:.1f},{w:.1f},{h:.1f}", "ord": f"module://{modul}/px/{s.px}",
                                     "variables": "|".join(f"{k}=s:{nm._esc_var(q)}" for k, q in v.items())})
        for k, q in (((s.tag, navn),) if s.tag else ()) + s.std:
            ET.SubElement(e, "String", {"name": k, "value": q})
        ut = [e]
        if not s.tag:
            ut.append(_navn(x, y, s.w, navn))
        return ut
    ut = [_navn(x, y, max(s.w, 60.0), navn)]
    b = ET.Element("Picture", {"layout": f"{x + (max(s.w, 60.0) - s.sw) / 2:.1f},{y + 22:.1f},{s.sw:.1f},{s.sh:.1f}", "image": f"module://{modul}/symbols/{s.symbol}", "scale": "fitRatio"})
    ut.append(b)
    p = next((r[k] for k in ("PV", "C", "S", "D", "A") if k in r), None)
    if p and ord_:
        for e in (ut[0], b):
            ET.SubElement(e, "PopupBinding", {"ord": ord_(p)})
        v = ET.Element("BoundLabel", {"layout": f"{x:.1f},{y + 24 + s.sh:.1f},{max(s.w, 60.0):.1f},20.0", "font": "12.0pt Tahoma", "foreground": "#404040", "mouseOver": "highlight"})
        bl = ET.SubElement(v, "BoundLabelBinding", {"ord": ord_(p), "degradeBehavior": "hide", "popupEnabled": "false", "statusEffect": "none"})
        ET.SubElement(bl, "ObjectToString", {"name": "text", "format": "%out.value%"})
        ET.SubElement(v, "PopupBinding", {"ord": ord_(p)})
        ut.append(v)
    return ut


def _navn(x: float, y: float, w: float, navn: str) -> ET.Element:
    return ET.Element("BoundLabel", {"layout": f"{x:.1f},{y:.1f},{w:.1f},20.0", "text": navn, "font": "bold 12.0pt Tahoma", "foreground": "#404040"})


# ---- the palette in the editor
PALETT: tuple[tuple[str, str, tuple[tuple[str, str, str], ...]], ...] = (
    ("Rør og varme", "Pipes and heating", (("pumpe", "Pumpe", "Pump"), ("pumpe_opp", "Pumpe, stående", "Pump, upright"), ("ventil3", "3-veis ventil", "3-way valve"), ("ventil2", "2-veis ventil", "2-way valve"),
                                          ("ventil_dig", "Magnetventil", "Solenoid valve"), ("veksler", "Veksler", "Exchanger"), ("elkjel", "Elkjel", "Electric boiler"), ("tank", "Akkumulatortank", "Storage tank"),
                                          ("bereder", "Bereder", "Water heater"), ("ekspansjon", "Ekspansjonskar", "Expansion vessel"), ("snosmelt", "Snøsmelt", "Snow melting"),
                                          ("radiator", "Radiator", "Radiator"), ("gulvvarme", "Gulvvarme", "Floor heating"), ("takvarme", "Takvarme", "Ceiling heating"))),
    ("Kjøling", "Cooling", (("kompressor", "Varmepumpe eller kompressor", "Heat pump or compressor"), ("torrkjoler", "Tørrkjøler", "Dry cooler"))),
    ("Luft", "Air", (("vifte", "Vifte, høyre", "Fan, right"), ("vifte_v", "Vifte, venstre", "Fan, left"), ("spjeld", "Spjeld", "Damper"), ("dp_filter", "Filter", "Filter"), ("varmebatteri", "Varmebatteri", "Heating coil"),
                     ("elbatteri", "Elektrisk batteri", "Electric coil"), ("kjolebatteri", "Kjølebatteri", "Cooling coil"), ("gjenvinner_rot", "Roterende gjenvinner", "Rotary recovery"),
                     ("gjenvinner_kryss", "Kryssveksler", "Cross flow recovery"))),
    ("Følere og målere", "Sensors and meters", (("foler", "Føler, over", "Sensor, above"), ("foler_ned", "Føler, under", "Sensor, below"), ("foler_h", "Føler, høyre", "Sensor, right"), ("foler_v", "Føler, venstre", "Sensor, left"),
                                               ("foler_ute", "Uteføler", "Outdoor sensor"), ("foler_rom", "Romføler", "Room sensor"), ("bakkefoler", "Bakkeføler", "Ground sensor"), ("digital", "Vakt eller bryter", "Guard or switch"),
                                               ("dp_ror", "Differansetrykk", "Differential pressure"), ("energimaler", "Energimåler", "Energy meter"), ("vannmaler", "Vannmåler", "Water meter"))),
    ("Annet", "Other", (("lys", "Lys", "Light"), ("el", "Elektrisk", "Electric"))),
)


def palett() -> list[dict]:
    """The palette with the picture each thing is shown by, only what this module has."""
    modul = nk.modulnavn()
    har = set(nk.modul_filer())
    ut = []
    for navn, en, ting in PALETT:
        d = [{"id": i, "navn": n, "en": e, "bilde": f"module://{modul}/symbols/{SLAG[i].symbol}"} for i, n, e in ting if "symbols/" + SLAG[i].symbol in har]
        if d:
            ut.append({"navn": navn, "en": en, "ting": d})
    return ut
