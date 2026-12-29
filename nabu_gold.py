"""Swegon GOLD: an air handling unit with its own controls, and its own names.

Such a unit answers with close to two thousand objects, all in English, and the same object has the same number on every
unit: supply air temperature is analog input 64, and alarm g:n is binary input 500 + 15 * (g - 1) + n. So the unit can be
known by its numbers even after somebody has given the points other names, and the points that belong on the pages can be
picked and put in their folders without anybody doing it by hand.

The table is one line per point: object ; what the controller calls it ; folder/name ; text. The folders are the ones the
plants use for these units (RT40, LV400, LX40, JV40 ...)."""
from __future__ import annotations

import re
from collections import Counter

TYPE = {"AI": "0", "AO": "1", "AV": "2", "BI": "3", "BO": "4", "BV": "5", "MI": "13", "MO": "14", "MV": "19"}

_TABELL = """
AI14;PTH_SA_FlowPress;Diverse/RF40;Trykk for luftmengde tilluft
AI8;PTH_SA_DuctPress;Diverse/RP40;Kanaltrykk tilluft
AI10;PTH_EA_DuctPress;Diverse/RP50;Kanaltrykk avtrekk
AI15;PTH_EA_FlowPress;Diverse/RF50;Trykk for luftmengde avtrekk
AI64;DS_SA_Temp;Diverse/RT40;Tilluftstemperatur
AI66;DS_EA_Temp;Diverse/RT50;Avtrekkstemperatur
AI73;DS_OA_Internal_Temp;Diverse/RT90;Uteluftstemperatur i inntaket
AV132;TR_SA_Temp_UserSet;Diverse/RT40 SP;Settpunkt tilluftstemperatur
AV135;TR_EA_Temp_UserSet;Diverse/RT50 SP;Settpunkt avtrekkstemperatur
BI645;10:10;Diverse/RT90 Feil;Utetemperaturføler defekt
BI638;10:3;Diverse/RT50 Feil;Avtrekkstemperaturføler defekt
BI636;10:1;Diverse/RT40 Feil;Tilluftstemperaturføler defekt
AI220;IO2_ID9_DS2_HT_PH_Temp;LV400/Preheat_Temp;Temperatur forvarme
AI376;IO2_ID7_AO2_AY_HW_Valve;LV400/SB40;AYC varme, ventilutgang
BI536;3:6;LV400/Valve monitoring trip;Forvarme, ventilovervåking utløst
BI38;DO_HeatRelay;LV400/Start;Ettervarme i drift
AI95;HT_RH_LinearOutputSignal;LV400/Valve output;Pådrag ettervarme
BI534;3:4;LV400/Frost prot temp;Forvarme, føler for frostvern defekt
BI538;3:8;LV400/Trip;Forvarme, alarminngang utløst
BI537;3:7;LV400/Temp Below SP;Forvarme, temperatur under alarmgrense
BI533;3:3;LV400/Frost prot trip;Forvarme, frostvern utløst
BI535;3:5;LV400/Temp sens def;Forvarme, temperaturføler defekt
BI531;3:1;LV400/Com;Forvarme, kommunikasjonsfeil I/O-modul 9
AI153;DS_FP_Temp;LV400/RT55;Returtemperatur varmebatteri
AI389;IO2_ID7_AO1_AY_CW_Valve;LK400/SB40;AYC kjøling, ventilutgang
BI610;8:5;LK400/Valve monitoring trip;Kjøling, ventilovervåking utløst
AI102;CL_RC_LinearOutputSignal;LK400/Valve output;Pådrag kjøling
BI611;8:6;LK400/Trip;Kjøling, alarminngang 1 utløst
AI29;PTH_EA_FiltPress;QD501/QD501;Trykkfall avtrekksfilter
BI898;27:8;QD501/Feil;Avtrekksfilter tett
BI897;27:7;QD501/Com;Avtrekksfilter, kommunikasjonsfeil trykkføler 3/4
AI27;PTH_SA_FiltPress;QD40/QD40;Trykkfall tilluftsfilter
BI892;27:2;QD40/Feil;Tilluftsfilter tett
AI91;HX_HT_PowerRegSet;LX40/LX regulator level;Regulator varmegjenvinner
BI741;17:1;LX40/Com;Varmegjenvinner, kommunikasjonsfeil motorstyring
AI105;RX_PercentOut;LX40/RX PercentOut;Pådrag varmegjenvinner
AI63;PM_SFP;LX40/SFP;SFP
AI106;HX_ETA_UserRead;LX40/RX Efficiency;Virkningsgrad varmegjenvinner
AI39;EC_SA_Master_RPM_Out;JV40/Speed;Turtall tilluftsvifte
AI4;SA_Flow;JV40/SA Flow;Luftmengde tilluft
AI37;EC_SA_Master_PercentOut;JV40/JV AU;Pådrag tilluftsvifte
BI1221;49:1;JV40/Feil;Tilluftsvifte 1A, kommunikasjonsfeil
BI1225;49:5;JV40/TV_Feil2;Tilluftsvifte 1A, overtemperatur i motorstyring
BI1226;49:6;JV40/TV_Feil5;Tilluftsvifte 1A, startfeil
BI1228;49:8;JV40/TV_Feil7;Tilluftsvifte 1A, fasefeil
BI1223;49:3;JV40/TV_Feil8;Tilluftsvifte 1A, underspenning
BI1224;49:4;JV40/TV_Feil3;Tilluftsvifte 1A, overspenning
BI1222;49:2;JV40/TV_Feil4;Tilluftsvifte 1A, overstrøm
BI1227;49:7;JV40/TV_Feil6;Tilluftsvifte 1A, rippelfeil
AI40;EC_EA_Master_RPM_Out;JV50/Speed;Turtall avtrekksvifte
AI6;EA_Flow;JV50/EA Flow;Luftmengde avtrekk
AI38;EC_EA_Master_PercentOut;JV50/JV AU;Pådrag avtrekksvifte
BI1316;55:6;JV50/Feil;Avtrekksvifte 1A, startfeil
BI1318;55:8;JV50/AV_Feil2;Avtrekksvifte 1A, fasefeil
BI1317;55:7;JV50/AV_Feil5;Avtrekksvifte 1A, rippelfeil
BI1315;55:5;JV50/AV_Feil7;Avtrekksvifte 1A, overtemperatur i motorstyring
BI1314;55:4;JV50/AV_Feil8;Avtrekksvifte 1A, overspenning
BI1313;55:3;JV50/AV_Feil3;Avtrekksvifte 1A, underspenning
BI1312;55:2;JV50/AV_Feil4;Avtrekksvifte 1A, overstrøm
BI1311;55:1;JV50/AV_Feil6;Avtrekksvifte 1A, kommunikasjonsfeil
BI501;1:1;RY40/FeilA;Ekstern brannalarm 1 utløst
BI502;1:2;RY40/FeilB;Ekstern brannalarm 2 utløst
BI503;1:3;RY40/FeilIntern;Intern brannalarm utløst
AV136;TR_EA_SA_MinTemp_UserSet;SYSTEM/Utekomp_rMin;Laveste tilluftstemperatur
AV137;TR_EA_SA_MaxTemp_UserSet;SYSTEM/Utekomp_rMax;Høyeste tilluftstemperatur
AV142;TR_ORS_OA_X1_UserSet;SYSTEM/Utekomp_X1;Utekompensering, utetemperatur X1
AV143;TR_ORS_OA_X2_UserSet;SYSTEM/Utekomp_X2;Utekompensering, utetemperatur X2
AV144;TR_ORS_OA_X3_UserSet;SYSTEM/Utekomp_X3;Utekompensering, utetemperatur X3
AV145;TR_ORS_OA_X4_UserSet;SYSTEM/Utekomp_X4;Utekompensering, utetemperatur X4
AV146;TR_ORS_SA_Y1_UserSet;SYSTEM/Utekomp_Y1;Utekompensering, tilluftstemperatur Y1
AV147;TR_ORS_SA_Y2_UserSet;SYSTEM/Utekomp_Y2;Utekompensering, tilluftstemperatur Y2
AV148;TR_ORS_SA_Y3_UserSet;SYSTEM/Utekomp_Y3;Utekompensering, tilluftstemperatur Y3
AV149;TR_ORS_SA_Y4_UserSet;SYSTEM/Utekomp_Y4;Utekompensering, tilluftstemperatur Y4
BV1;AL_CommResetAll;SYSTEM/AL CommResetAll;Tilbakestill alarmer
BI1;DO_OperationRelay;SYSTEM/Drift;Aggregatet er i drift
MV115;TR_RegType_UserSet;SYSTEM/yMod;Reguleringsform temperatur
MV793;OL_CommUserSet;SYSTEM/SysVenderSD;Driftsvender SD
MI592;BMS_AHU_State;SYSTEM/OperationLvl;Driftsnivå
AV103;FM_SF_SA_AlrLimitUserSet;SP/FM SF_SA_AlrLimit;Alarmgrense tilluftsfilter
AV104;FM_SF_EA_AlrLimitUserSet;SP/FM SF_EA_AlrLimit;Alarmgrense avtrekksfilter
AI100;CL_XR_LinearOutputSignal;ALARMS/CL XR_LinearOutputSignal;Ekstra sekvens 1, pådrag kjøling
AI108;RX_DF_StartLimitCalc;ALARMS/RX DF_StartLimitCalc;Roterende gjenvinner, alarmgrense avrimingstrykk
AI119;IO1_ID2_DS2_PX_PS_Temp2;ALARMS/IO1 ID2_DS2_PX_PS_Temp1;Plateveksler, omløpstemperatur 1
AI120;IO1_ID2_DS1_PX_PS_Temp1;ALARMS/IO1 ID2_DS2_PX_PS_Temp2;Plateveksler, omløpstemperatur 2
AI129;IO1_ID1_DS1_CX_RW_Temp;ALARMS/IO1 ID1_DS1_CX_RW_Temp;Batterigjenvinner, returtemperatur
AI136;HM_HX_Humidity;ALARMS/HM HX_Humidity;Gjenvinner, fuktighet
AI141;IO2_IDE_DS1_XR_Temp;ALARMS/IO2 IDE_DS1_XR_Temp;Ekstra sekvens 1, frostvern og overoppheting
AI143;IO2_IDF_DS1_XR2_Temp;ALARMS/IO2 IDF_DS1_XR2_Temp;Ekstra sekvens 2, frostvern og overoppheting
AI164;DS_CW_Temp;LK400/RT45;Vanntemperatur kjølebatteri
AI23;PTH_SA_PreFiltPress;ALARMS/PTH SA_PreFiltPress;Trykkfall forfilter tilluft
AI25;PTH_EA_PreFiltPress;ALARMS/PTH EA_PreFiltPress;Trykkfall forfilter avtrekk
AI234;AI_RecircDamperPos;ALARMS/AI RecircDamperPos;ReCO2, stilling omluftsspjeld
AI236;IO1_ID0_AI1_OA_DamperFB;ALARMS/IO1 ID0_AI1_OA_DamperFB;ReCO2, stilling uteluftsspjeld
AI237;RE_OA_Flow;ALARMS/RE OA_Flow;ReCO2, luftmengde uteluft
AI244;HM_SA_Humidity;ALARMS/HM SA_Humidity;Fuktighet tilluft
AI245;HM_SA_Temp;ALARMS/HM SA_Temp;Temperatur ved fuktføler tilluft
AI247;HM_EA_Humidity;ALARMS/HM EA_Humidity;Fuktighet avtrekk
AI248;HM_EA_Temp;ALARMS/HM EA_Temp;Temperatur ved fuktføler avtrekk
AI271;IO3_ID2_DX_AggType;ALARMS/IO3 ID2_DX_AggType;DX-kjøling, størrelse
AI274;CL_DX_LowPressure_1;ALARMS/CL DX_LowPressure_1;DX-kjøling, lavtrykk kompressor 1
AI275;CL_DX_HighPressure_1;ALARMS/CL DX_HighPressure_1;DX-kjøling, høytrykk kompressor 1
AI276;CL_DX_LowPressure_2;ALARMS/CL DX_LowPressure_2;DX-kjøling, lavtrykk kompressor 2
AI277;CL_DX_HighPressure_2;ALARMS/CL DX_HighPressure_2;DX-kjøling, høytrykk kompressor 2
AI31;PTH_SA_EndFiltPress;ALARMS/PTH SA_EndFiltPress;Trykkfall sluttfilter tilluft
AI65;DS_SA_D_Temp;ALARMS/SA D_Temp;Tilluftstemperatur D
AI67;DS_EA_D_Temp;ALARMS/EA D_Temp;Avtrekkstemperatur D
AI75;XS_OA_MultiSensA_Temp;ALARMS/ExtOA Temp_1;Ekstern utetemperatur 1
AI76;XS_OA_MultiSensB_Temp;ALARMS/ExtOA Temp_2;Ekstern utetemperatur 2
AI77;XS_OA_MultiSensC_Temp;ALARMS/ExtOA Temp_3;Ekstern utetemperatur 3
AI78;XS_OA_MultiSensD_Temp;ALARMS/ExtOA Temp_4;Ekstern utetemperatur 4
AI81;XS_EA_MultiSens1_Temp;ALARMS/Room Temp_1;Romtemperatur 1
AI82;XS_EA_MultiSens2_Temp;ALARMS/Room Temp_2;Romtemperatur 2
AI83;XS_EA_MultiSens3_Temp;ALARMS/Room Temp_3;Romtemperatur 3
AI84;XS_EA_MultiSens4_Temp;ALARMS/Room Temp_4;Romtemperatur 4
AI88;TR_EA_TempRegSet;ALARMS/TR EA_TempRegSet;Regulator avtrekkstemperatur
AI374;IO2_ID7_DS2_AY_HW_Temp;ALARMS/AY HW_Temp;AYC varme, vanntemperatur
AI387;IO2_ID7_DS1_AY_CW_Temp;ALARMS/AY CW_Temp;AYC kjøling, vanntemperatur
BI532;3:2;ALARMS/Pre Heat_Alm_3_2;Forvarme, overopphetingsvern utløst
BI561;5:1;ALARMS/Re Heat_Alm_5_1;Ettervarme, overopphetingsvern utløst
BI562;5:2;ALARMS/Re Heat_Alm_5_2;Ettervarme, frostvern utløst
BI563;5:3;ALARMS/Re Heat_Alm_5_3;Ettervarme, føler for frostvern defekt
BI564;5:4;ALARMS/Re Heat_Alm_5_4;Ettervarme, ventilovervåking utløst
BI640;10:5;ALARMS/Alm 10_5_EA_Temp_For_HX;Avtrekkstemperaturføler for avriming defekt
BI665;11:15;ALARMS/Alm 11_15_OA_Temp;Utetemperatur, kommunikasjonsfeil
BI666;12:1;ALARMS/Alm 12_1_SA_Temp_Alarm_Limit;Tilluftstemperatur under alarmgrense
BI667;12:2;ALARMS/Alm 12_2_SA_Temp_Alarm_Limit;Tilluftstemperatur over alarmgrense
BI671;12:6;ALARMS/Alm 12_6_EA_Temp_Alarm_Limit;Avtrekkstemperatur under alarmgrense
BI676;12:11;ALARMS/Alm 12_11_Temp_Below_Alarm_Limit;Temperaturvakt under alarmgrense
BI711;15:1;ALARMS/HX Alm_15_1;Plateveksler, kommunikasjonsfeil I/O-modul 2
BI712;15:2;ALARMS/HX Alm_15_2;Plateveksler, temperaturføler 1 defekt
BI713;15:3;ALARMS/HX Alm_15_3;Plateveksler, temperaturføler 2 defekt
BI714;15:4;ALARMS/HX Alm_15_4;Plateveksler, spjeldovervåking utløst
BI726;16:1;ALARMS/Coil HX_Alm_16_1;Batterigjenvinner, kommunikasjonsfeil I/O-modul 1
BI727;16:2;ALARMS/Coil HX_Alm_16_2;Batterigjenvinner, temperaturføler defekt
BI728;16:3;ALARMS/Coil HX_Alm_16_3;Batterigjenvinner, ventilovervåking utløst
BI729;16:4;ALARMS/Coil HX_Alm_16_4;Batterigjenvinner, pumpeovervåking utløst
BI742;17:2;ALARMS/Rotary HX_Alm_17_2;Roterende gjenvinner, kommunikasjonsfeil trykkføler 7
BI743;17:3;ALARMS/Rotary HX_Alm_17_3;Roterende gjenvinner, avrimingstrykk over alarmgrense
BI744;17:4;ALARMS/Rotary HX_Alm_17_4;Roterende gjenvinner, rotasjonsvakt utløst
BI745;17:5;ALARMS/Rotary HX_Alm_17_5;Roterende gjenvinner, overstrøm i motorstyring
BI746;17:6;ALARMS/Rotary HX_Alm_17_6;Roterende gjenvinner, underspenning i motorstyring
BI747;17:7;ALARMS/Rotary HX_Alm_17_7;Roterende gjenvinner, overspenning i motorstyring
BI748;17:8;ALARMS/Rotary HX_Alm_17_8;Roterende gjenvinner, overtemperatur i motorstyring
BI749;17:9;ALARMS/Rotary HX_Alm_17_9;Roterende gjenvinner, startfeil i motorstyring
BI756;18:1;ALARMS/AYC Alm_18_1;AYC, kommunikasjonsfeil I/O-modul 7
BI757;18:2;ALARMS/AYC Heat_Alm_18_2;AYC varme, temperaturføler defekt
BI758;18:3;ALARMS/AYC Heat_Alm_18_3;AYC varme, ventilovervåking utløst
BI759;18:4;ALARMS/AYC Heat_Alm_18_4;AYC varme, pumpeovervåking utløst
BI760;18:5;ALARMS/AYC Heat_Alm_18_5;AYC varme, temperatur under alarmgrense
BI761;18:6;ALARMS/AYC Heat_Alm_18_6;AYC varme, temperatur over alarmgrense
BI764;18:9;ALARMS/AYC Cool_Alm_18_9;AYC kjøling, temperaturføler defekt
BI765;18:10;ALARMS/AYC Cool_Alm_18_10;AYC kjøling, ventilovervåking utløst
BI766;18:11;ALARMS/AYC Cool_Alm_18_11;AYC kjøling, pumpeovervåking utløst
BI767;18:12;ALARMS/AYC Cool_Alm_18_12;AYC kjøling, temperatur under alarmgrense
BI768;18:13;ALARMS/AYC Cool_Alm_18_13;AYC kjøling, temperatur over alarmgrense
BI876;26:1;ALARMS/Pre Filter_Alm_26_1_SA_Pressure;Forfilter tilluft, kommunikasjonsfeil trykkføler 8
BI877;26:2;ALARMS/Pre Filter_Alm_26_2_SA_Dirty;Forfilter tilluft tett
BI882;26:7;ALARMS/Pre Filter_Alm_26_7_EA_Pressure;Forfilter avtrekk, kommunikasjonsfeil trykkføler 9
BI883;26:8;ALARMS/Pre Filter_Alm_26_8_EA_Dirty;Forfilter avtrekk tett
BI891;27:1;QD40/Com;Tilluftsfilter, kommunikasjonsfeil trykkføler 3/4
BI906;28:1;ALARMS/End Filter_Alm_28_1_SA_Pressure;Sluttfilter tilluft, kommunikasjonsfeil trykkføler A
BI907;28:2;ALARMS/End Filter_Alm_28_2_SA_Dirty;Sluttfilter tilluft tett
BI981;33:1;ALARMS/Alm 33_1_Service_Period_Above_Alarm_Limit;Tid for service
BI995;33:15;ALARMS/Alm 33_15_Lock_Function_Tripped;Låsefunksjon utløst
BI1229;49:9;ALARMS/Alm 49_9_SA_Internal_Memory;Tilluftsvifte 1A, minnefeil i motorstyring
BI1230;49:10;ALARMS/Alm 49_10_SA_Current_Reduction;Tilluftsvifte 1A, strømreduksjon i motorstyring
BI1320;55:10;ALARMS/Alm 55_10_EA_Current_Reduction;Avtrekksvifte 1A, strømreduksjon i motorstyring
BI1319;55:9;ALARMS/Alm 55_9_EA_Internal_Memory;Avtrekksvifte 1A, minnefeil i motorstyring
AI228;HT_PH_LinearOutputSignal;ALARMS/HT PH_LinearOutputSignal;Pådrag forvarme
BI2;DO_DamperRelay;Damper/Spjeld;Spjeld åpent
BI13;AL_Priority_A_Triggered;Damper/A ALM;A-alarm aktiv
BI14;AL_Priority_B_Triggered;Damper/B ALM;B-alarm aktiv
"""


# what the numbers mean. The unit has words of its own for the first two, in English, and none for the third
TILSTAND = {
    ("19", "115"): "Inaktiv|Avtrekksstyrt 1|Avtrekksstyrt 2|Tilluft|Avtrekk|Utekompensert tilluft|Utekompensert avtrekk",
    ("19", "793"): "Auto|Totalstopp|Lav hastighet|Høy hastighet|Normalstopp|Forlenget normalstopp",
    ("13", "592"): "Vifte ikke tilgjengelig|Alarmstopp|Totalstopp fra håndterminal|Totalstopp fra digital inngang|Totalstopp fra SD|Normalstopp fra SD|Forlenget normalstopp fra SD|Totalstopp fra tidsprogram|"
                   "Normalstopp fra tidsprogram|Forlenget normalstopp fra tidsprogram|Lav hastighet er normalstopp|Tilluftsvifte starter|Vifteregulering sperret|ReCO2 full omluft|Morgenoppvarming, stopp|"
                   "Nattvarme, stopp|Etterkjøling av elbatteri|DX-kjøling, forsinket stopp|Spjeld, forsinket stopp|Lav hastighet fra håndterminal|Lav hastighet fra digital inngang|"
                   "Forlenget lav hastighet, ekstern|Lav hastighet fra SD|Lav hastighet fra tidsprogram|Morgenoppvarming, lav hastighet|Nattvarme, lav hastighet|Høy hastighet fra håndterminal|"
                   "Høy hastighet fra digital inngang|Forlenget høy hastighet, ekstern|Høy hastighet fra SD|Høy hastighet fra tidsprogram|Nattkjøling, høy hastighet|Filterkalibrering|"
                   "Kalibrering av avriming|Kalibrering av ReCO2|Aggregatet starter|Ettervarme trappes ned|Gjenvinner trappes ned|Luftjustering|Drift ved brannalarm|Justering av omløpsspjeld",
    ("3", "1"): "0=Stoppet|1=Drift", ("3", "2"): "0=Stengt|1=Åpent", ("3", "38"): "0=Av|1=På", ("5", "1"): "0=Normal|1=Tilbakestill",
}
TILSTAND = {k: v if "=" in v else "|".join(f"{i}={t}" for i, t in enumerate(v.split("|"), 1)) for k, v in TILSTAND.items()}


def _les() -> dict[tuple[str, str], tuple[str, str, str]]:
    ut = {}
    for l in _TABELL.strip().splitlines():
        o, kode, sti, tekst = l.split(";")
        ut[(TYPE[o[:2]], o[2:])] = (kode, sti, tekst)
    return ut


TABELL = _les()
_ALARM = re.compile(r"Alarm (\d{1,2}):(\d{1,2})\b")
_RAA = re.compile(r"^(AL_\w+|[A-Z]{2,4}\d?_\w+)?$|snubl|\bkul\b|line[æa]rtutgang", re.I)     # no text, the controller's code, or a word for word translation


def _nok(f: list) -> tuple[str, str]:
    return str(f[4] if len(f) > 4 else "").strip(), str(f[5] if len(f) > 5 else "").strip()


def _celler(f: list) -> tuple[str, ...]:
    return tuple(str(f[i]).strip() for i in (3, 10, 30) if len(f) > i)


def _alarm(f: list) -> tuple[int, int] | None:
    """(group, number) when the row is one of the unit's alarms, by its own name for it and the object number that goes with it."""
    t, n = _nok(f)
    m = next((m for c in _celler(f) if (m := _ALARM.match(c))), None)
    if t == "3" and m and n.isdigit() and int(n) == 500 + 15 * (int(m[1]) - 1) + int(m[2]):
        return int(m[1]), int(m[2])
    return None


def kjenn(rader: list) -> str:
    """"raa" for a unit with its own names, "merket" for one whose points have been given tags that no longer tell them
    apart, "" for anything else."""
    egne = kjente = alarmer = 0
    for f in rader:
        treff = TABELL.get(_nok(f))
        if _alarm(f) or treff and treff[0] in _celler(f):
            egne += 1
        if treff:
            kjente += 1
            alarmer += _nok(f)[0] == "3" and int(_nok(f)[1]) > 500
    if egne >= 15:
        return "raa"
    navn = [_celler(f)[0] for f in rader if _celler(f)]
    if alarmer >= 30 and kjente >= 0.6 * len(rader) and len(set(navn)) < 0.7 * len(navn):
        return "merket"
    return ""


def _tall(x) -> float:
    m = re.match(r"\s*(-?\d+(?:[.,]\d+)?)", str(x or ""))
    return float(m.group(1).replace(",", ".")) if m else 0.0


def _kode(f: list) -> str:
    """What the controller calls a point: the code when it has given one, else its name."""
    c = _celler(f)
    return next((x for x in c if re.fullmatch(r"[A-Z][A-Za-z0-9]*(_[A-Za-z0-9]+)+", x) and not x.startswith("AL_Triggered")), c[0] if c else "")


def plasser(rader: list, system: str, nr: str, alle: bool = False) -> tuple[list, int]:
    """The rows with a tag and a text each, and how many were left out. The points on the pages come first; the rest only
    when the user wants all of them, the alarms by their number and the others under what the controller calls them."""
    ut, utelatt, sett = [], 0, set()
    raa = kjenn(rader) == "raa"
    # the fans are JV40 and JV50, or JV401 and JV501 where the plant writes three digits
    vifte = {} if raa else {v: c.most_common(1)[0][0] for v in ("JV40", "JV50") if (c := Counter(m.group(1) for f in rader if (m := re.search(rf"\.({v}\d?)(?=\.|$)", str(f[3])))))}
    for f in rader:
        f = list(f) + [""] * (34 - len(f))
        k = _nok(f)
        if k in sett:
            continue
        treff = TABELL.get(k)
        if treff:
            _, sti, tekst = treff
            if raa or len(f) > 36 and f[36] or _RAA.search(str(f[10]).strip()):
                f[10] = tekst
                if k == ("0", "105") and _tall(f[6]) > 0:                 # only a wheel turns, and this one does
                    f[10] = "Pådrag roterende varmegjenvinner"
            if k in TILSTAND and (raa or not str(f[9]).strip()):
                f[9] = TILSTAND[k]
        elif not raa:                                          # somebody has put it there: only the number of the unit is set right
            f[3] = re.sub(r"^3[1-7]\d\.\d{2,3}(?=\.)", f"{system}.{nr}", str(f[3]))
            ut.append(f)
            continue
        elif alle:
            a = _alarm(f)
            engelsk = re.sub(r"^Alarm \d+:\d+ ", "", str(f[3]).strip())
            sti = f"ALARMS/Alm {a[0]}_{a[1]}" if a else "Alle/" + re.sub(r"[^\w ]+", "_", _kode(f)).strip("_ ")
            f[10] = engelsk
        else:
            utelatt += 1
            continue
        sett.add(k)
        mappe, _, navn = sti.partition("/")
        f[3] = f"{system}.{nr}.{vifte.get(mappe, mappe)}.{navn}"
        if treff and k[0] == "3" and not f[12] and sti not in ("LV400/Start", "Damper/Spjeld", "SYSTEM/Drift"):
            f[12] = "2"
            f[13] = f[13] or f[10]
        ut.append(f)
    return ut, utelatt


# --------------------------------------------------------------------------- the page
def er_gold(plant_beskr: dict, base: str) -> bool:
    """The folders of the unit as this module lays them out: the regulator of the recovery and the state of the unit are there."""
    import nabu_modul as nm
    har = {nm._dec(o[len(base) + 1:]) for o in plant_beskr if o.startswith(base + "/")}
    return {"LX40/LX regulator level", "SYSTEM/yMod"} <= har


KORT = (
    ("Drift", (("sp", "SD-vender", "SYSTEM/SysVenderSD"), ("spk", "Driftsnivå", "SYSTEM/OperationLvl"), ("spk", "Aggregat", "SYSTEM/Drift"), ("sp", "Tilbakestill alarmer", "SYSTEM/AL CommResetAll"))),
    ("Temperatur", (("sp", "Reguleringsform", "SYSTEM/yMod"), ("sp", "Settpunkt tilluft", "Diverse/RT40 SP"), ("sp", "Settpunkt avtrekk", "Diverse/RT50 SP"),
                    ("sp", "Laveste tilluft", "SYSTEM/Utekomp_rMin"), ("sp", "Høyeste tilluft", "SYSTEM/Utekomp_rMax"))),
    ("Utekompensert tilluft", tuple(x for i in range(1, 5) for x in (("sp", f"Utetemperatur X{i}", f"SYSTEM/Utekomp_X{i}"), ("sp", f"Tilluft Y{i}", f"SYSTEM/Utekomp_Y{i}")))),
    ("Vifter", (("spk", "Turtall tilluft", "JV40/Speed"), ("spk", "Luftmengde tilluft", "JV40/SA Flow"), ("spk", "Turtall avtrekk", "JV50/Speed"), ("spk", "Luftmengde avtrekk", "JV50/EA Flow"), ("spk", "SFP", "LX40/SFP"))),
    ("Filtervakter", (("sp", "Alarmgrense tilluft", "SP/FM SF_SA_AlrLimit"), ("sp", "Alarmgrense avtrekk", "SP/FM SF_EA_AlrLimit"))),
)
IKON = {"Drift": "icons/24/hvac/mode_off_on.svg", "Temperatur": "icons/24/ui/thermostat.svg", "Utekompensert tilluft": "icons/24/ui/thermostat.svg", "Vifter": "icons/24/hvac/airwave.svg", "Filtervakter": "icons/24/hvac/airwave.svg"}
SUMALARM = (("Damper/A ALM", "A-alarm"), ("Damper/B ALM", "B-alarm"))
