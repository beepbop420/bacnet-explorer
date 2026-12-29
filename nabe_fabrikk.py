"""What the makers of air handling units and chillers have published of their Modbus registers, and how to know a unit by them.

A unit with its own controls has the same registers in every building it is delivered to. Modbus has no names, so NABE showed them as
HR0 to HR49 and left the rest to whoever had the list. Here the lists are: the registers a technician asks for, taken from the documents of
the makers, with the names the same controller has on BACnet. That way the drawing, the search and the phone know them as well.

The numbers are the ones in the documents. `base` is 1 where the document counts from one, as most do, and 0 where it counts as the wire
does. Four of the lists have been held against units that also answered on BACnet: GOLD, Corrigo 3, Komfovent C5 and the water to water
heat pumps of Daikin.

Only reads. `kjenn_igjen` asks for a few blocks and is sure or says nothing: a name put on the wrong register is worse than none."""
from __future__ import annotations

import re
import time
from typing import Any, Dict, List, Optional, Tuple

import nabe_modbus as nm

# A line: what kind of register and its number ; scale ; unit ; name ; norsk ; english.
# i is an input register, h a holding register, d a discrete input, c a coil, L two holding registers with the high word first, l with the low word first.
# 0/1 as the unit is a whole register that says yes or no, kode one that says which alarm it is, and +1 a state that is counted from nought here and
# from one on BACnet. Numbers in brackets at the end of the words
# are what the register can say, and are shown as words instead of the number.
_GOLD = """
i1;1;;Component name;Styringens type (25 er IQlogic);Kind of controller (25 is IQlogic)
i2;1;;Application id/AHU Type;Aggregattype (10 RX, 11 PX, 12 CX, 13 SD);Kind of unit (10 RX, 11 PX, 12 CX, 13 SD)
i4;1;l/s;SA Air flow;Luftmengde tilluft;Supply air flow
i5;1;l/s;SA Air flow regulator;Settpunkt luftmengde tilluft;Supply air flow setpoint
i6;1;l/s;EA Air flow;Luftmengde avtrekk;Extract air flow
i7;1;l/s;EA Air flow regulator;Settpunkt luftmengde avtrekk;Extract air flow setpoint
i8;.1;Pa;SA Duct pressure;Kanaltrykk tilluft;Supply duct pressure
i9;.1;Pa;SA Duct pressure regulator;Settpunkt kanaltrykk tilluft;Supply duct pressure setpoint
i10;.1;Pa;EA Duct pressure;Kanaltrykk avtrekk;Extract duct pressure
i11;.1;Pa;EA Duct pressure regulator;Settpunkt kanaltrykk avtrekk;Extract duct pressure setpoint
i12;.01;%;Demand input level;Behovssignal inn;Demand signal in
i13;.01;%;Demand regulator;Settpunkt behovssignal;Demand setpoint
i18;1;ppm;Demand CO2 regulator;Settpunkt CO2;CO2 setpoint
i23;.1;Pa;SA Pre-filter pressure level;Trykkfall forfilter tilluft;Supply pre-filter pressure drop
i25;.1;Pa;EA Pre-filter pressure level;Trykkfall forfilter avtrekk;Extract pre-filter pressure drop
i27;.1;Pa;SA AHU filter pressure level;Trykkfall tilluftsfilter;Supply filter pressure drop
i28;.1;Pa;SA AHU filter pressure alarm limit;Alarmgrense tilluftsfilter;Supply filter alarm limit
i29;.1;Pa;EA AHU filter pressure level;Trykkfall avtrekksfilter;Extract filter pressure drop
i30;.1;Pa;EA AHU filter pressure alarm limit;Alarmgrense avtrekksfilter;Extract filter alarm limit
i31;.1;Pa;SA End-filter pressure level;Trykkfall sluttfilter tilluft;Supply end filter pressure drop
i37;.01;%;SA Fan level;Pådrag tilluftsvifte;Supply fan output
i38;.01;%;EA Fan level;Pådrag avtrekksvifte;Extract fan output
i39;1;rpm;SA Fan speed;Turtall tilluftsvifte;Supply fan speed
i40;1;rpm;EA Fan speed;Turtall avtrekksvifte;Extract fan speed
i43;.01;A;SA Fan current;Strøm tilluftsvifte;Supply fan current
i44;.01;A;EA Fan current;Strøm avtrekksvifte;Extract fan current
i45;.001;kW;SA Fan power;Effekt tilluftsvifte;Supply fan power
i46;.001;kW;EA Fan power;Effekt avtrekksvifte;Extract fan power
i51;1;d;SA Fan operation time;Driftstid tilluftsvifte;Supply fan run time
i52;1;d;EA Fan operation time;Driftstid avtrekksvifte;Extract fan run time
i63;.01;kW/m³/s;SFP;SFP;SFP
i64;.01;°C;SA Temperature;Tilluftstemperatur;Supply air temperature
i66;.01;°C;EA Temperature RX;Avtrekkstemperatur, RX;Extract air temperature, RX
i69;.01;°C;EA Temperature PX/CX;Avtrekkstemperatur, PX og CX;Extract air temperature, PX and CX
i70;.01;°C;EA Temperature SD;Avtrekkstemperatur, SD;Extract air temperature, SD
i68;.01;°C;EA Regulation temperature;Avtrekkstemperatur det reguleres etter;Extract temperature used for control
i73;.01;°C;Outdoor temperature;Utetemperatur;Outdoor temperature
i74;.01;°C;Outdoor regulation temperature;Utetemperatur det reguleres etter;Outdoor temperature used for control
i80;.01;°C;EA duct temperature;Temperatur i avtrekkskanalen;Extract duct temperature
i81;.01;°C;Room temperature 1;Romtemperatur 1;Room temperature 1
i82;.01;°C;Room temperature 2;Romtemperatur 2;Room temperature 2
i87;.01;°C;SA Temp regulator;Settpunkt tilluftstemperatur nå;Supply temperature setpoint now
i88;.01;°C;EA Temp regulator;Settpunkt avtrekkstemperatur nå;Extract temperature setpoint now
i90;.01;%;Cool exchanger regulator level;Kjølegjenvinning;Cold recovery
i91;.01;%;Heat exchanger regulator level;Regulator varmegjenvinner;Heat recovery regulator
i94;.01;%;Reheat regulator level;Regulator ettervarme;Reheat regulator
i95;.01;%;Reheat output level;Pådrag ettervarme;Reheat output
i98;.01;%;Heating boost level;Forsert varme;Heating boost
i101;.01;%;Cool regulator level;Regulator kjøling;Cooling regulator
i102;.01;%;Cool output level;Pådrag kjøling;Cooling output
i105;.01;%;RHX operation level;Pådrag roterende gjenvinner;Rotary recovery output
i106;.01;%;RHX/PHX/CHX efficiency;Virkningsgrad gjenvinner;Recovery efficiency
i107;.1;Pa;RHX defrost pressure level;Trykkfall over rotoren;Pressure drop over the wheel
i111;1;d;RHX operation time;Driftstid rotor;Wheel run time
i117;.01;%;PHX-1 Bypass output;Bypass platevarmeveksler;Plate exchanger bypass
i121;.01;%;PHX-2 Damper 1 output;Spjeld 1 platevarmeveksler;Plate exchanger damper 1
i123;.01;%;PHX-2 Damper 2 output;Spjeld 2 platevarmeveksler;Plate exchanger damper 2
i125;.01;%;PHX-2 Bypass output;Bypass platevarmeveksler 2;Plate exchanger 2 bypass
i127;.01;%;CHX-1 Valve output;Ventil batterigjenvinner;Coil recovery valve
i129;.01;°C;CHX-1 Return water temperature;Vanntemperatur batterigjenvinner;Coil recovery water temperature
i139;.01;%;CHX-2 Pump output;Pumpe batterigjenvinner;Coil recovery pump
i152;1;;Re-heat coil type;Type ettervarme (0 ingen, 9 og 10 vann, ellers el);Kind of reheat (0 none, 9 and 10 water, else electric)
i153;.01;°C;Re-heat anti frost temp/overheat input;Returtemperatur ettervarmebatteri;Reheat coil return temperature
i158;.01;%;Re-heat input level;Tilbakemelding ettervarmeventil;Reheat valve feedback
i159;1;d;Re-heat operation time;Driftstid ettervarme;Reheat run time
i163;1;;Cool coil type;Type kjøling (0 ingen, 9 og 10 vann);Kind of cooling (0 none, 9 and 10 water)
i164;.01;°C;Cool water temperature;Vanntemperatur kjølebatteri;Cooling coil water temperature
i168;.01;%;Cool input level;Tilbakemelding kjøleventil;Cooling valve feedback
i169;1;d;Cool operation time;Driftstid kjøling;Cooling run time
i220;.01;°C;Pre-heat temperature;Temperatur etter forvarme;Temperature after the preheater
i228;.01;%;Pre-heat output level;Pådrag forvarme;Preheat output
i230;1;d;Pre-heat operation time;Driftstid forvarme;Preheat run time
i244;.01;%RH;SA humidity level;Fukt tilluft;Supply humidity
i247;.01;%RH;EA humidity level;Fukt avtrekk;Extract humidity
i261;.01;°C;Exhaust air temperature;Avkasttemperatur;Exhaust air temperature
i267;1;ppm;CO2 level;CO2;CO2
i374;.01;°C;AYC Heat, heated water;AYC turtemperatur varme;AYC heating flow temperature
i375;.01;°C;AYC Heat, heated water set point;AYC settpunkt varme;AYC heating setpoint
i376;.01;%;AYC Heat, valve output;AYC varmeventil;AYC heating valve
i387;.01;°C;AYC Cool, chilled water;AYC turtemperatur kjøling;AYC cooling flow temperature
i388;.01;°C;AYC Cool, chilled water set point;AYC settpunkt kjøling;AYC cooling setpoint
i389;.01;%;AYC Cool, valve output;AYC kjøleventil;AYC cooling valve
i592;1;;Operation level;Driftsnivå;Operation level
i604;1;;Triggered alarm #1;Alarm 1 (gruppe minus 1, ganger 15, pluss nummer);Alarm 1 (group minus 1, times 15, plus number)
i605;1;;Triggered alarm #2;Alarm 2;Alarm 2
i606;1;;Triggered alarm #3;Alarm 3;Alarm 3
d1;1;;Operation active;I drift;Running
d2;1;;Damper operation active;Spjeld åpnes;Damper opens
d3;1;;Low speed operation active;Lav hastighet;Low speed
d4;1;;High speed operation active;Høy hastighet;High speed
d5;1;;Intermittent night heat active;Nattvarme;Night heating
d9;1;;Summer night cool active;Sommernattkjøling;Summer night cooling
d13;1;;A-alarm active;A-alarm;A alarm
d14;1;;B-alarm active;B-alarm;B alarm
d17;1;;HX operation active;Gjenvinner i drift;Recovery running
d19;1;;HX defrost active;Avriming av gjenvinner;Recovery defrosting
d38;1;;Re-heat output;Ettervarme, utgang;Reheat output relay
d43;1;;Cool output 1;Kjøling trinn 1;Cooling step 1
d44;1;;Cool output 2;Kjøling trinn 2;Cooling step 2
h1;1;;SA Fan regulation mode;Regulering tilluftsvifte (0 mengde, 1 trykk, 2 behov, 3 slave);Supply fan control (0 flow, 1 pressure, 2 demand, 3 slave)
h2;1;;EA Fan regulation mode;Regulering avtrekksvifte (0 mengde, 1 trykk, 2 behov, 3 slave);Extract fan control (0 flow, 1 pressure, 2 demand, 3 slave)
h3;1;l/s;SA low speed air flow set point;Luftmengde tilluft, lav hastighet;Supply air flow, low speed
h4;1;l/s;EA low speed air flow set point;Luftmengde avtrekk, lav hastighet;Extract air flow, low speed
h5;1;l/s;SA high speed air flow set point;Luftmengde tilluft, høy hastighet;Supply air flow, high speed
h6;1;l/s;EA high speed air flow set point;Luftmengde avtrekk, høy hastighet;Extract air flow, high speed
h19;.1;Pa;SA low speed pressure set point;Trykk tilluft, lav hastighet;Supply pressure, low speed
h20;.1;Pa;EA low speed pressure set point;Trykk avtrekk, lav hastighet;Extract pressure, low speed
h21;.1;Pa;SA high speed pressure set point;Trykk tilluft, høy hastighet;Supply pressure, high speed
h22;.1;Pa;EA high speed pressure set point;Trykk avtrekk, høy hastighet;Extract pressure, high speed
h115;1;;Temperature regulation mode;Temperaturregulering (1 ERS1, 2 ERS2, 3 tilluft, 4 avtrekk, 5 ORS, 6 ORE);Temperature control (1 ERS1, 2 ERS2, 3 supply, 4 extract, 5 ORS, 6 ORE)
h132;.01;°C;SA temperature set point;Settpunkt tilluft;Supply setpoint
h135;.01;°C;EA/Room temperature set point;Settpunkt avtrekk eller rom;Extract or room setpoint
h136;.01;°C;SA min temp set point;Laveste tilluftstemperatur;Lowest supply temperature
h137;.01;°C;SA max temp set point;Høyeste tilluftstemperatur;Highest supply temperature
"""

_GOLD_CD = """
i1;1;l/s;SA Air flow;Luftmengde tilluft;Supply air flow
i2;1;l/s;SA Air flow regulator;Settpunkt luftmengde tilluft;Supply air flow setpoint
i3;1;l/s;EA Air flow;Luftmengde avtrekk;Extract air flow
i4;1;l/s;EA Air flow regulator;Settpunkt luftmengde avtrekk;Extract air flow setpoint
i5;1;Pa;SA Duct pressure;Kanaltrykk tilluft;Supply duct pressure
i6;1;Pa;SA Duct pressure regulator;Settpunkt kanaltrykk tilluft;Supply duct pressure setpoint
i7;1;Pa;EA Duct pressure;Kanaltrykk avtrekk;Extract duct pressure
i8;1;Pa;EA Duct pressure regulator;Settpunkt kanaltrykk avtrekk;Extract duct pressure setpoint
i9;.01;%;SA VAV demand/boost input;Behovssignal tilluft;Supply demand signal
i10;.01;%;SA VAV demand regulator;Settpunkt behov tilluft;Supply demand setpoint
i11;.01;%;EA VAV demand/boost input;Behovssignal avtrekk;Extract demand signal
i12;.01;%;EA VAV demand regulator;Settpunkt behov avtrekk;Extract demand setpoint
i13;.01;%;SA Fan level;Pådrag tilluftsvifte;Supply fan output
i14;.01;%;EA Fan level;Pådrag avtrekksvifte;Extract fan output
i15;1;W;SA Fan power;Effekt tilluftsvifte;Supply fan power
i16;1;W;EA Fan power;Effekt avtrekksvifte;Extract fan power
i17;.1;kW/m³/s;SFP;SFP;SFP
i18;.01;Hz;SA Frequency;Frekvens tilluftsvifte;Supply fan frequency
i19;.01;Hz;EA Frequency;Frekvens avtrekksvifte;Extract fan frequency
i22;.001;A;SA Fan current;Strøm tilluftsvifte;Supply fan current
i23;.001;A;EA Fan current;Strøm avtrekksvifte;Extract fan current
i26;.01;°C;SA Temp regulator;Settpunkt tilluftstemperatur nå;Supply temperature setpoint now
i27;.01;°C;EA Temp regulator;Settpunkt avtrekkstemperatur nå;Extract temperature setpoint now
i28;.01;°C;SA Temperature;Tilluftstemperatur;Supply air temperature
i29;.01;°C;EA Temperature;Avtrekkstemperatur;Extract air temperature
i30;.01;°C;Outdoor temperature;Utetemperatur;Outdoor temperature
i31;.01;°C;EA/Room temperature (external);Romtemperatur, føler utenfor aggregatet;Room temperature, sensor outside the unit
i32;.01;°C;Outdoor temperature (external);Utetemperatur, føler utenfor aggregatet;Outdoor temperature, sensor outside the unit
i33;.01;°C;Re-heat anti frost temp/overheat input;Returtemperatur ettervarmebatteri;Reheat coil return temperature
i34;.01;°C;Temperature sensor 3;Temperaturføler 3;Temperature sensor 3
i35;.01;°C;Temperature sensor 4;Temperaturføler 4;Temperature sensor 4
i36;.01;%;RHX operation level;Pådrag roterende gjenvinner;Rotary recovery output
i37;.01;%;Reheat output level;Pådrag ettervarme;Reheat output
i38;.01;%;SA Down regulation level;Nedregulering av tilluft;Supply air down regulation
i39;.01;%;Extra regulation sequence level;Ekstra sekvens;Extra sequence
i40;.01;%;Cool output level;Pådrag kjøling;Cooling output
i41;.01;%;Heating boost level;Forsert varme;Heating boost
i42;.01;%;Cooling boost level;Forsert kjøling;Cooling boost
i43;1;Pa;RHX defrost pressure level;Trykkfall over rotoren;Pressure drop over the wheel
i44;1;Pa;HX pressure alarm limit;Alarmgrense trykkfall over rotoren;Wheel pressure drop alarm limit
i47;.01;°C;Anti frost temp setpoint/operation;Settpunkt frostvern i drift;Frost protection setpoint, running
i48;.01;°C;Anti frost temp setpoint/stop;Settpunkt frostvern i stopp;Frost protection setpoint, stopped
i49;.01;°C;Anti frost temp alarm limit;Alarmgrense frostvern;Frost protection alarm limit
i50;1;Pa;SA AHU filter pressure level;Trykkfall tilluftsfilter;Supply filter pressure drop
i51;1;Pa;SA AHU filter pressure alarm limit;Alarmgrense tilluftsfilter;Supply filter alarm limit
i53;1;Pa;EA AHU filter pressure level;Trykkfall avtrekksfilter;Extract filter pressure drop
i54;1;Pa;EA AHU filter pressure alarm limit;Alarmgrense avtrekksfilter;Extract filter alarm limit
i57;1;;Re-heat coil type;Type ettervarmebatteri;Kind of reheat coil
i63;.01;;Program version;Programversjon;Program version
i74;1;d;SA Fan operation time;Driftstid tilluftsvifte;Supply fan run time
i75;1;d;EA Fan operation time;Driftstid avtrekksvifte;Extract fan run time
i76;1;d;Cool operation time;Driftstid kjøling;Cooling run time
i77;1;d;HX operation time;Driftstid gjenvinner;Recovery run time
i78;1;d;Re-heat operation time;Driftstid ettervarme;Reheat run time
i79;1;kode iq;Present tripped alarm;Aktiv alarm;Active alarm
i83;1;;SA Fan size;Størrelse tilluftsvifte;Supply fan size
i84;1;;EA Fan size;Størrelse avtrekksvifte;Extract fan size
i85;1;;Operation mode 1;Driftsmodus (0 stoppet på panelet, 1 stoppet utenfra, 2 stoppet fra SD-anlegget, 3 høy hastighet fra panelet, 4 sommernattkjøling, 5 nattvarme, 6 lav hastighet fra panelet, 7 høy hastighet utenfra, 8 høy hastighet fra SD-anlegget, 9 stoppet av årskanal, 10 høy hastighet av årskanal, 11 lav hastighet av årskanal, 12 høy hastighet av tidskanal, 13 lav hastighet utenfra, 14 lav hastighet fra SD-anlegget, 15 lav hastighet av tidskanal, 16 stoppet av tidskanal, 17 lav hastighet er stopp, 18 stoppet fra SD-anlegget);Run mode (0 stopped on the panel, 1 stopped from outside, 2 stopped by the BMS, 3 high speed from the panel, 4 summer night cooling, 5 night heating, 6 low speed from the panel, 7 high speed from outside, 8 high speed by the BMS, 9 stopped by year channel, 10 high speed by year channel, 11 low speed by year channel, 12 high speed by time channel, 13 low speed from outside, 14 low speed by the BMS, 15 low speed by time channel, 16 stopped by time channel, 17 low speed is stop, 18 stopped by the BMS)
i86;1;;Operation mode 2;Hva aggregatet gjør nå (0 vanlig drift, 1 kjølegjenvinning, 2 forsert kjøling, 3 nedregulering av tilluft, 4 avriming av gjenvinner, 5 frostvern, 6 redusert effekt, 7 starter, 8 nullkalibrering, 9 forlenget lav hastighet, 10 forlenget høy hastighet, 11 innregulering av luft, 12 kjøling av, 13 renblåsing av rotor, 14 forlenget rotordrift, 15 filterkalibrering, 16 rotorkalibrering, 17 morgenforsering, 18 forsert varme, 19 alarm, 20 trykkreduksjon kjøling, 21 starter avtrekksvifta, 22 tar vare på viftevarmen);What the unit does now (0 plain running, 1 cold recovery, 2 cooling boost, 3 supply air down regulation, 4 recovery defrosting, 5 frost protection, 6 reduced output, 7 starting, 8 zero calibration, 9 prolonged low speed, 10 prolonged high speed, 11 air adjustment, 12 cooling off, 13 purging the wheel, 14 prolonged wheel run, 15 filter calibration, 16 wheel calibration, 17 morning boost, 18 heating boost, 19 alarm, 20 cooling pressure reduction, 21 starting the extract fan, 22 keeping the fan heat)
i87;1;;Operation mode, manual;Vender på panelet (0 stopp, 1 auto, 2 lav, 3 høy);Switch on the panel (0 stop, 1 auto, 2 low, 3 high)
i91;.01;%;Heat exchanger regulator level;Regulator varmegjenvinner;Heat recovery regulator
i92;.01;%RH;EA humidity level;Fukt avtrekk;Extract humidity
i95;.01;°C;AYC Cool, chilled water;AYC turtemperatur kjøling;AYC cooling flow temperature
i96;.01;°C;AYC Cool, chilled water set point;AYC settpunkt kjøling;AYC cooling setpoint
i97;.01;%;AYC Cool, valve output;AYC kjøleventil;AYC cooling valve
i99;.01;%RH;SA humidity level;Fukt tilluft;Supply humidity
i102;.01;°C;CHX temperature;Temperatur batterigjenvinner;Coil recovery temperature
i106;.01;%;RHX/PHX/CHX efficiency;Virkningsgrad gjenvinner;Recovery efficiency
i107;.01;%;CHX-1 Valve output;Ventil batterigjenvinner;Coil recovery valve
i108;.01;%;PHX-1 Bypass output;Bypass platevarmeveksler;Plate exchanger bypass
i109;1;Pa;SA Pre-filter pressure level;Trykkfall forfilter tilluft;Supply pre-filter pressure drop
i112;1;Pa;EA Pre-filter pressure level;Trykkfall forfilter avtrekk;Extract pre-filter pressure drop
i125;.01;°C;Pre-heat temperature;Temperatur etter forvarme;Temperature after the preheater
i126;.01;%;Pre-heat output level;Pådrag forvarme;Preheat output
i134;1;d;Pre-heat operation time;Driftstid forvarme;Preheat run time
i139;.01;°C;AYC Heat, heated water;AYC turtemperatur varme;AYC heating flow temperature
i140;.01;°C;AYC Heat, heated water set point;AYC settpunkt varme;AYC heating setpoint
i141;.01;%;AYC Heat, valve output;AYC varmeventil;AYC heating valve
d1;1;;Re-heat output;Ettervarme, utgang;Reheat output relay
d2;1;;Cool output 1;Kjøling trinn 1;Cooling step 1
d3;1;;Cool output 2;Kjøling trinn 2;Cooling step 2
d4;1;;Low speed operation active;Lav hastighet;Low speed
d5;1;;High speed operation active;Høy hastighet;High speed
d6;1;;A-alarm active;A-alarm;A alarm
d7;1;;B-alarm active;B-alarm;B alarm
d8;1;;Operation active;I drift;Running
d9;1;;Damper operation active;Spjeld åpnes;Damper opens
d10;1;;External low speed input;Lav hastighet, inngang utenfra;Low speed, input from outside
d11;1;;External high speed input;Høy hastighet, inngang utenfra;High speed, input from outside
d15;1;;External stop input;Stopp, inngang utenfra;Stop, input from outside
d24;1;;CHX-1 Pump output;Pumpe batterigjenvinner;Coil recovery pump
d29;1;;Pre-heat output;Forvarme, utgang;Preheat output relay
h1;1;l/s;SA low speed air flow set point;Luftmengde tilluft, lav hastighet;Supply air flow, low speed
h2;1;l/s;SA high speed air flow set point;Luftmengde tilluft, høy hastighet;Supply air flow, high speed
h5;1;l/s;EA low speed air flow set point;Luftmengde avtrekk, lav hastighet;Extract air flow, low speed
h6;1;l/s;EA high speed air flow set point;Luftmengde avtrekk, høy hastighet;Extract air flow, high speed
h9;1;Pa;SA low speed pressure set point;Trykk tilluft, lav hastighet;Supply pressure, low speed
h10;1;Pa;SA high speed pressure set point;Trykk tilluft, høy hastighet;Supply pressure, high speed
h13;1;Pa;EA low speed pressure set point;Trykk avtrekk, lav hastighet;Extract pressure, low speed
h14;1;Pa;EA high speed pressure set point;Trykk avtrekk, høy hastighet;Extract pressure, high speed
h41;.01;°C;SA temperature set point;Settpunkt tilluft;Supply setpoint
h42;.01;°C;EA/Room temperature set point;Settpunkt avtrekk eller rom;Extract or room setpoint
h43;.01;°C;SA min temp set point;Laveste tilluftstemperatur;Lowest supply temperature
h44;.01;°C;SA max temp set point;Høyeste tilluftstemperatur;Highest supply temperature
"""

_COMPACT = """
i1;1;l/s;SA Air flow;Luftmengde tilluft;Supply air flow
i2;1;l/s;SA Air flow regulator;Settpunkt luftmengde tilluft;Supply air flow setpoint
i3;1;l/s;EA Air flow;Luftmengde avtrekk;Extract air flow
i4;1;l/s;EA Air flow regulator;Settpunkt luftmengde avtrekk;Extract air flow setpoint
i5;1;Pa;SA Duct pressure;Kanaltrykk tilluft;Supply duct pressure
i6;1;Pa;SA Duct pressure regulator;Settpunkt kanaltrykk tilluft;Supply duct pressure setpoint
i7;1;Pa;EA Duct pressure;Kanaltrykk avtrekk;Extract duct pressure
i8;1;Pa;EA Duct pressure regulator;Settpunkt kanaltrykk avtrekk;Extract duct pressure setpoint
i10;.01;%;SA VAV demand regulator;Settpunkt behov tilluft;Supply demand setpoint
i12;.01;%;EA VAV demand regulator;Settpunkt behov avtrekk;Extract demand setpoint
i13;.01;%;SA Fan level;Pådrag tilluftsvifte;Supply fan output
i14;.01;%;EA Fan level;Pådrag avtrekksvifte;Extract fan output
i15;1;W;SA Fan power;Effekt tilluftsvifte;Supply fan power
i16;1;W;EA Fan power;Effekt avtrekksvifte;Extract fan power
i17;.1;kW/m³/s;SFP;SFP;SFP
i22;.001;A;SA Fan current;Strøm tilluftsvifte;Supply fan current
i23;.001;A;EA Fan current;Strøm avtrekksvifte;Extract fan current
i26;.01;°C;SA Temp regulator;Settpunkt tilluftstemperatur nå;Supply temperature setpoint now
i27;.01;°C;EA Temp regulator;Settpunkt avtrekkstemperatur nå;Extract temperature setpoint now
i28;.01;°C;SA Temperature;Tilluftstemperatur;Supply air temperature
i29;.01;°C;EA Temperature;Avtrekkstemperatur;Extract air temperature
i30;.01;°C;Outdoor temperature;Utetemperatur;Outdoor temperature
i31;.01;°C;EA/Room temperature (external);Romtemperatur, føler utenfor aggregatet;Room temperature, sensor outside the unit
i32;.01;°C;Outdoor temperature (external);Utetemperatur, føler utenfor aggregatet;Outdoor temperature, sensor outside the unit
i33;.01;°C;Re-heat anti frost temp/overheat input;Returtemperatur ettervarmebatteri;Reheat coil return temperature
i36;.01;%;RHX operation level;Pådrag roterende gjenvinner;Rotary recovery output
i37;.01;%;Reheat output level;Pådrag ettervarme;Reheat output
i38;.01;%;SA Down regulation level;Nedregulering av tilluft;Supply air down regulation
i40;.01;%;Cool output level;Pådrag kjøling;Cooling output
i41;.01;%;Heating boost level;Forsert varme;Heating boost
i42;.01;%;Cooling boost level;Forsert kjøling;Cooling boost
i43;1;Pa;RHX defrost pressure level;Trykkfall over rotoren;Pressure drop over the wheel
i44;1;Pa;HX pressure alarm limit;Alarmgrense trykkfall over rotoren;Wheel pressure drop alarm limit
i47;.01;°C;Anti frost temp setpoint/operation;Settpunkt frostvern i drift;Frost protection setpoint, running
i48;.01;°C;Anti frost temp setpoint/stop;Settpunkt frostvern i stopp;Frost protection setpoint, stopped
i49;.01;°C;Anti frost temp alarm limit;Alarmgrense frostvern;Frost protection alarm limit
i50;1;Pa;SA AHU filter pressure level;Trykkfall tilluftsfilter;Supply filter pressure drop
i51;1;Pa;SA AHU filter pressure alarm limit;Alarmgrense tilluftsfilter;Supply filter alarm limit
i53;1;Pa;EA AHU filter pressure level;Trykkfall avtrekksfilter;Extract filter pressure drop
i54;1;Pa;EA AHU filter pressure alarm limit;Alarmgrense avtrekksfilter;Extract filter alarm limit
i57;1;;Re-heat coil type;Type ettervarmebatteri;Kind of reheat coil
i63;.01;;Program version;Programversjon;Program version
i74;1;d;SA Fan operation time;Driftstid tilluftsvifte;Supply fan run time
i75;1;d;EA Fan operation time;Driftstid avtrekksvifte;Extract fan run time
i76;1;d;Cool operation time;Driftstid kjøling;Cooling run time
i77;1;d;HX operation time;Driftstid gjenvinner;Recovery run time
i78;1;d;Re-heat operation time;Driftstid ettervarme;Reheat run time
i79;1;kode iq;Present tripped alarm;Aktiv alarm;Active alarm
i83;1;;SA Fan size;Størrelse tilluftsvifte;Supply fan size
i84;1;;EA Fan size;Størrelse avtrekksvifte;Extract fan size
i85;1;;Operation mode 1;Driftsmodus (0 stoppet på panelet, 1 stoppet utenfra, 2 stoppet fra SD-anlegget, 3 høy hastighet fra panelet, 4 sommernattkjøling, 5 nattvarme, 6 lav hastighet fra panelet, 7 høy hastighet utenfra, 8 høy hastighet fra SD-anlegget, 9 stoppet av årskanal, 10 høy hastighet av årskanal, 11 lav hastighet av årskanal, 12 høy hastighet av tidskanal, 13 lav hastighet utenfra, 14 lav hastighet fra SD-anlegget, 15 lav hastighet av tidskanal, 16 stoppet av tidskanal, 17 lav hastighet er stopp, 18 stoppet fra SD-anlegget);Run mode (0 stopped on the panel, 1 stopped from outside, 2 stopped by the BMS, 3 high speed from the panel, 4 summer night cooling, 5 night heating, 6 low speed from the panel, 7 high speed from outside, 8 high speed by the BMS, 9 stopped by year channel, 10 high speed by year channel, 11 low speed by year channel, 12 high speed by time channel, 13 low speed from outside, 14 low speed by the BMS, 15 low speed by time channel, 16 stopped by time channel, 17 low speed is stop, 18 stopped by the BMS)
i86;1;;Operation mode 2;Hva aggregatet gjør nå (0 vanlig drift, 1 kjølegjenvinning, 2 forsert kjøling, 3 nedregulering av tilluft, 4 avriming av gjenvinner, 5 frostvern, 6 redusert effekt, 7 starter, 8 nullkalibrering, 9 forlenget lav hastighet, 10 forlenget høy hastighet, 11 innregulering av luft, 12 kjøling av, 13 renblåsing av rotor, 14 forlenget rotordrift, 15 filterkalibrering, 16 rotorkalibrering, 17 morgenforsering, 18 forsert varme, 19 alarm, 20 trykkreduksjon kjøling, 21 starter avtrekksvifta, 23 lufting, 24 varme);What the unit does now (0 plain running, 1 cold recovery, 2 cooling boost, 3 supply air down regulation, 4 recovery defrosting, 5 frost protection, 6 reduced output, 7 starting, 8 zero calibration, 9 prolonged low speed, 10 prolonged high speed, 11 air adjustment, 12 cooling off, 13 purging the wheel, 14 prolonged wheel run, 15 filter calibration, 16 wheel calibration, 17 morning boost, 18 heating boost, 19 alarm, 20 cooling pressure reduction, 21 starting the extract fan, 23 airing, 24 heating)
i87;1;;Operation mode, manual;Vender på panelet (0 stopp, 1 auto, 2 lav, 3 høy);Switch on the panel (0 stop, 1 auto, 2 low, 3 high)
i91;.01;%;Heat exchanger regulator level;Regulator varmegjenvinner;Heat recovery regulator
i106;.01;%;RHX/PHX/CHX efficiency;Virkningsgrad gjenvinner;Recovery efficiency
i109;1;Pa;SA Pre-filter pressure level;Trykkfall forfilter tilluft;Supply pre-filter pressure drop
i112;1;Pa;EA Pre-filter pressure level;Trykkfall forfilter avtrekk;Extract pre-filter pressure drop
i125;.01;°C;Pre-heat temperature;Temperatur etter forvarme;Temperature after the preheater
i126;.01;%;Pre-heat output level;Pådrag forvarme;Preheat output
i134;1;d;Pre-heat operation time;Driftstid forvarme;Preheat run time
d1;1;;Re-heat output;Ettervarme, utgang;Reheat output relay
d2;1;;Cool output 1;Kjøling trinn 1;Cooling step 1
d3;1;;Cool output 2;Kjøling trinn 2;Cooling step 2
d4;1;;Low speed operation active;Lav hastighet;Low speed
d5;1;;High speed operation active;Høy hastighet;High speed
d6;1;;A-alarm active;A-alarm;A alarm
d7;1;;B-alarm active;B-alarm;B alarm
d8;1;;Operation active;I drift;Running
d9;1;;Damper operation active;Spjeld åpnes;Damper opens
d10;1;;External low speed input;Lav hastighet, inngang utenfra;Low speed, input from outside
d11;1;;External high speed input;Høy hastighet, inngang utenfra;High speed, input from outside
d15;1;;External stop input;Stopp, inngang utenfra;Stop, input from outside
d29;1;;Pre-heat output;Forvarme, utgang;Preheat output relay
h1;1;l/s;SA low speed air flow set point;Luftmengde tilluft, lav hastighet;Supply air flow, low speed
h2;1;l/s;SA high speed air flow set point;Luftmengde tilluft, høy hastighet;Supply air flow, high speed
h5;1;l/s;EA low speed air flow set point;Luftmengde avtrekk, lav hastighet;Extract air flow, low speed
h6;1;l/s;EA high speed air flow set point;Luftmengde avtrekk, høy hastighet;Extract air flow, high speed
h9;1;Pa;SA low speed pressure set point;Trykk tilluft, lav hastighet;Supply pressure, low speed
h10;1;Pa;SA high speed pressure set point;Trykk tilluft, høy hastighet;Supply pressure, high speed
h13;1;Pa;EA low speed pressure set point;Trykk avtrekk, lav hastighet;Extract pressure, low speed
h14;1;Pa;EA high speed pressure set point;Trykk avtrekk, høy hastighet;Extract pressure, high speed
h41;.01;°C;SA temperature set point;Settpunkt tilluft;Supply setpoint
h42;.01;°C;EA/Room temperature set point;Settpunkt avtrekk eller rom;Extract or room setpoint
h43;.01;°C;SA min temp set point;Laveste tilluftstemperatur;Lowest supply temperature
h44;.01;°C;SA max temp set point;Høyeste tilluftstemperatur;Highest supply temperature
i137;.01;%;Demand VOC level;Behov etter luftkvalitet;Demand by air quality
i138;.01;%;Demand Vin level;Behov fra 0 til 10 V;Demand from 0 to 10 V
i139;.01;%;SA Filter level calculated;Tilluftsfilter, hvor tett det er;Supply filter, how dirty it is
i140;.01;%;EA Filter level calculated;Avtrekksfilter, hvor tett det er;Extract filter, how dirty it is
"""

_GOLD_B = """
i1;1;;Operation mode;Driftsmodus (0 stoppet av alarm, 1 stoppet på panelet, 2 stoppet utenfra, 3 stoppet over RS232, 4 stoppet av ur, 10 lav hastighet fra panelet, 11 lav hastighet av ur, 12 lav hastighet utenfra, 13 lav hastighet over RS232, 14 forlenget lav hastighet, 20 høy hastighet fra panelet, 21 høy hastighet utenfra, 22 høy hastighet over RS232, 23 høy hastighet av ur, 24 forlenget høy hastighet, 30 sommernattkjøling, 31 kjølegjenvinning, 40 prøvekjøring, 41 innregulering av luft, 42 filterkalibrering);Run mode (0 stopped by alarm, 1 stopped on the panel, 2 stopped from outside, 3 stopped over RS232, 4 stopped by the clock, 10 low speed from the panel, 11 low speed by the clock, 12 low speed from outside, 13 low speed over RS232, 14 prolonged low speed, 20 high speed from the panel, 21 high speed from outside, 22 high speed over RS232, 23 high speed by the clock, 24 prolonged high speed, 30 summer night cooling, 31 cold recovery, 40 test run, 41 air adjustment, 42 filter calibration)
i6;1;l/s;SA Air flow;Luftmengde tilluft;Supply air flow
i7;1;l/s;EA Air flow;Luftmengde avtrekk;Extract air flow
i8;.1;%;SA VAV level;Behovssignal tilluft;Supply demand signal
i9;.1;%;EA VAV level;Behovssignal avtrekk;Extract demand signal
i10;.1;%;SA Fan level;Pådrag tilluftsvifte;Supply fan output
i11;.1;%;EA Fan level;Pådrag avtrekksvifte;Extract fan output
i12;.1;%;Heat exch. level;Pådrag gjenvinner;Recovery output
i13;.01;°C;SA Temperature;Tilluftstemperatur;Supply air temperature
i14;.01;°C;Outdoor temperature;Utetemperatur;Outdoor temperature
i15;.01;°C;EA Temperature;Avtrekkstemperatur;Extract air temperature
i16;.01;°C;SA Temp regulator;Settpunkt tilluftstemperatur nå;Supply temperature setpoint now
i17;.01;°C;Re-heat anti frost temp/overheat input;Returtemperatur ettervarmebatteri;Reheat coil return temperature
i18;.1;%;Reheat output level;Pådrag ettervarme;Reheat output
i19;.1;%;Cool output level;Pådrag kjøling;Cooling output
i20;1;Pa;SA AHU filter pressure level;Trykkfall tilluftsfilter;Supply filter pressure drop
i21;1;Pa;EA AHU filter pressure level;Trykkfall avtrekksfilter;Extract filter pressure drop
i22;1;Pa;SA AHU filter pressure alarm limit;Alarmgrense tilluftsfilter;Supply filter alarm limit
i23;1;Pa;EA AHU filter pressure alarm limit;Alarmgrense avtrekksfilter;Extract filter alarm limit
i24;1;;Present tripped alarm;Aktiv alarm, nummer;Active alarm, number
i31;1;l/s;SA Air flow regulator;Settpunkt luftmengde tilluft;Supply air flow setpoint
i32;1;l/s;EA Air flow regulator;Settpunkt luftmengde avtrekk;Extract air flow setpoint
i33;.01;°C;EA Temp regulator;Settpunkt avtrekkstemperatur nå;Extract temperature setpoint now
i36;1;d;Operating time;Driftstid;Run time
d1;1;;Cool energy recovery;Kjølegjenvinning;Cold recovery
d2;1;;Summer night cool active;Sommernattkjøling;Summer night cooling
d3;1;;A-alarm active;A-alarm;A alarm
d4;1;;B-alarm active;B-alarm;B alarm
d5;1;;High speed operation active;Høy hastighet;High speed
d6;1;;Low speed operation active;Lav hastighet;Low speed
d7;1;;Stop;Stoppet;Stopped
d8;1;;Re-heat output;Ettervarme, utgang;Reheat output relay
d9;1;;Cool output 1;Kjøling trinn 1;Cooling step 1
d10;1;;Cool output 2;Kjøling trinn 2;Cooling step 2
h52;1;l/s;SA low speed air flow set point;Luftmengde tilluft, lav hastighet;Supply air flow, low speed
h53;1;l/s;EA low speed air flow set point;Luftmengde avtrekk, lav hastighet;Extract air flow, low speed
h54;1;l/s;SA high speed air flow set point;Luftmengde tilluft, høy hastighet;Supply air flow, high speed
h55;1;l/s;EA high speed air flow set point;Luftmengde avtrekk, høy hastighet;Extract air flow, high speed
h62;1;;Flow regulation;Regulering vifter (0 mengde, 1 trykk, 2 behov, 3 forsering);Fan control (0 flow, 1 pressure, 2 demand, 3 boost)
h66;1;;Temperature regulation mode;Temperaturregulering (1 ERS, 2 tilluft, 3 avtrekk);Temperature control (1 ERS, 2 supply, 3 extract)
h67;.01;°C;SA temperature set point;Settpunkt tilluft;Supply setpoint
h68;.01;°C;EA/Room temperature set point;Settpunkt avtrekk eller rom;Extract or room setpoint
h69;.01;°C;SA min temp set point;Laveste tilluftstemperatur;Lowest supply temperature
h70;.01;°C;SA max temp set point;Høyeste tilluftstemperatur;Highest supply temperature
"""

_GOLD_A = """
i6;1;l/s;SA Air flow;Luftmengde tilluft;Supply air flow
i7;1;l/s;EA Air flow;Luftmengde avtrekk;Extract air flow
i8;.1;%;SA VAV level;Behovssignal tilluft;Supply demand signal
i9;.1;%;EA VAV level;Behovssignal avtrekk;Extract demand signal
i10;.1;%;SA Fan level;Pådrag tilluftsvifte;Supply fan output
i11;.1;%;EA Fan level;Pådrag avtrekksvifte;Extract fan output
i12;.1;%;Heat exch. level;Pådrag gjenvinner;Recovery output
i13;.01;°C;SA Temperature;Tilluftstemperatur;Supply air temperature
i14;.01;°C;Outdoor temperature;Utetemperatur;Outdoor temperature
i15;.01;°C;EA Temperature;Avtrekkstemperatur;Extract air temperature
i16;.01;°C;SA Temp regulator;Settpunkt tilluftstemperatur nå;Supply temperature setpoint now
i17;.01;°C;Re-heat anti frost temp/overheat input;Returtemperatur ettervarmebatteri;Reheat coil return temperature
i18;.1;%;Reheat output level;Pådrag ettervarme;Reheat output
i19;.1;%;Cool output level;Pådrag kjøling;Cooling output
i20;.1;%;SA AHU filter pressure level;Tilluftsfilter, hvor tett det er;Supply filter, how dirty it is
i21;.1;%;EA AHU filter pressure level;Avtrekksfilter, hvor tett det er;Extract filter, how dirty it is
i24;1;;Present tripped alarm;Aktiv alarm, nummer;Active alarm, number
i31;1;l/s;SA Air flow regulator;Settpunkt luftmengde tilluft;Supply air flow setpoint
i32;1;l/s;EA Air flow regulator;Settpunkt luftmengde avtrekk;Extract air flow setpoint
i33;.01;°C;EA Temp regulator;Settpunkt avtrekkstemperatur nå;Extract temperature setpoint now
i36;1;d;Operating time;Driftstid;Run time
d1;1;;Cool energy recovery;Kjølegjenvinning;Cold recovery
d2;1;;Summer night cool active;Sommernattkjøling;Summer night cooling
d3;1;;A-alarm active;A-alarm;A alarm
d4;1;;B-alarm active;B-alarm;B alarm
d5;1;;High speed operation active;Høy hastighet;High speed
d6;1;;Low speed operation active;Lav hastighet;Low speed
d7;1;;Stop;Stoppet;Stopped
d8;1;;Re-heat output;Ettervarme, utgang;Reheat output relay
d9;1;;Cool output 1;Kjøling trinn 1;Cooling step 1
d10;1;;Cool output 2;Kjøling trinn 2;Cooling step 2
h52;1;l/s;SA low speed air flow set point;Luftmengde tilluft, lav hastighet;Supply air flow, low speed
h53;1;l/s;EA low speed air flow set point;Luftmengde avtrekk, lav hastighet;Extract air flow, low speed
h54;1;l/s;SA high speed air flow set point;Luftmengde tilluft, høy hastighet;Supply air flow, high speed
h55;1;l/s;EA high speed air flow set point;Luftmengde avtrekk, høy hastighet;Extract air flow, high speed
h66;1;;Temperature regulation mode;Temperaturregulering (1 ERS, 2 tilluft, 3 avtrekk);Temperature control (1 ERS, 2 supply, 3 extract)
h67;.01;°C;SA temperature set point;Settpunkt tilluft;Supply setpoint
h68;.01;°C;EA/Room temperature set point;Settpunkt avtrekk eller rom;Extract or room setpoint
h69;.01;°C;SA min temp set point;Laveste tilluftstemperatur;Lowest supply temperature
h70;.01;°C;SA max temp set point;Høyeste tilluftstemperatur;Highest supply temperature
"""

_CLIMATIX = """
i17;1;;ActOpMode;Driftsmodus (0 av, 1 på, 2 av, 3 komfort, 4 økonomi, 5 etterløp, 6 starter);Run mode (0 off, 1 on, 2 off, 3 comfort, 4 economy, 5 overrun, 6 starting)
i71;1;;ActOpSta;Hva som styrer nå (0 ikke i bruk, 1 konfigureres, 2 brann, 3 farlig alarm, 4 nødstopp, 5 alarm, 6 prøving av brannspjeld, 7 håndkjøring, 8 styrt utenfra, 9 romenhet, 10 optimal start og stopp, 11 varme eller kjøling utenfor brukstid, 12 frikjøling, 13 SD-anlegget, 14 tidsprogram, 15 temperaturprøve, 16 kalender);What is in control now (0 not used, 1 being configured, 2 fire, 3 danger alarm, 4 emergency stop, 5 alarm, 6 fire damper test, 7 manual control, 8 controlled from outside, 9 room unit, 10 optimal start and stop, 11 heating or cooling when unoccupied, 12 free cooling, 13 the BMS, 14 time program, 15 temperature test, 16 calendar)
i18;1;;ActFanStep;Viftetrinn nå (0 av, 1 trinn 1, 2 trinn 2, 3 trinn 3);Fan step now (0 off, 1 step 1, 2 step 2, 3 step 3)
i19;1;;Manual operation (steps);Vender aggregat, trinn (0 auto, 1 av, 2 trinn 1, 3 trinn 2, 4 trinn 3);Unit switch, steps (0 auto, 1 off, 2 step 1, 3 step 2, 4 step 3)
i20;1;;Manual operation (steps/temperature);Vender aggregat, trinn og temperatur (0 auto, 1 av, 2 økonomi trinn 1, 3 komfort trinn 1, 4 økonomi trinn 2, 5 komfort trinn 2, 6 økonomi trinn 3, 7 komfort trinn 3);Unit switch, steps and temperature (0 auto, 1 off, 2 economy step 1, 3 comfort step 1, 4 economy step 2, 5 comfort step 2, 6 economy step 3, 7 comfort step 3)
i21;1;;Actual time switch program (steps);Tidsprogrammet nå, trinn (0 av, 1 trinn 1, 2 trinn 2, 3 trinn 3);Time program now, steps (0 off, 1 step 1, 2 step 2, 3 step 3)
i22;1;;Actual time switch program (steps/temperature);Tidsprogrammet nå, trinn og temperatur (0 av, 1 økonomi trinn 1, 2 komfort trinn 1, 3 økonomi trinn 2, 4 komfort trinn 2, 5 økonomi trinn 3, 6 komfort trinn 3);Time program now, steps and temperature (0 off, 1 economy step 1, 2 comfort step 1, 3 economy step 2, 4 comfort step 2, 5 economy step 3, 6 comfort step 3)
i23;1;;Actual Opmode ext ctrl;Styring utenfra nå (0 auto, 1 av, 2 trinn 1, 3 trinn 2, 4 trinn 3);Control from outside now (0 auto, 1 off, 2 step 1, 3 step 2, 4 step 3)
i24;1;;Fire damper state;Brannspjeld (0 finnes ikke, 1 stengt, 2 i bevegelse, 3 åpent);Fire damper (0 not there, 1 closed, 2 moving, 3 open)
i25;1;0/1;DamperOutOnOff;Uteluftsspjeld åpnes;Outdoor air damper opens
i26;1;0/1;DamperExhOnOff;Avkastspjeld åpnes;Exhaust air damper opens
i27;1;0/1;Fire damper command;Brannspjeld åpnes;Fire damper opens
i28;1;;SplyFanCmdSt;Tilluftsvifte, trinn (0 av, 1 trinn 1, 2 trinn 2, 3 trinn 3);Supply fan, step (0 off, 1 step 1, 2 step 2, 3 step 3)
i29;1;%;SplyFanVarPos;Pådrag tilluftsvifte;Supply fan output
i30;1;;ExhFanCmdSt;Avtrekksvifte, trinn (0 av, 1 trinn 1, 2 trinn 2, 3 trinn 3);Extract fan, step (0 off, 1 step 1, 2 step 2, 3 step 3)
i31;1;%;ExhFanVarPos;Pådrag avtrekksvifte;Extract fan output
i33;1;%;CoolingPos;Pådrag kjøling;Cooling output
i34;1;0/1;CoolingPmpCmdOnOff;Pumpe kjøling, start;Cooling pump start
i35;1;;CoolingCmdDxSt;Kompressorkjøling, trinn (0 av, 1 trinn 1, 2 trinn 2, 3 trinn 3);DX cooling, step (0 off, 1 step 1, 2 step 2, 3 step 3)
i36;1;%;HrecPos;Pådrag gjenvinner;Recovery output
i37;1;0/1;Heat recovery (pump) command;Gjenvinner eller pumpa i den, start;Recovery or its pump, start
i38;1;%;HrecDampPos;Spjeld gjenvinner;Recovery damper
i40;1;%;HeatingPos;Pådrag varme;Heating output
i41;1;0/1;HeatingPmpCmdOnOff;Pumpe varme, start;Heating pump start
i42;1;%;ElectricalHtgPos;Pådrag elbatteri;Electric heating output
i43;1;;ElectricalHtgCmdStSt;Elbatteri, trinn (0 av, 1 trinn 1, 2 trinn 2, 3 trinn 3);Electric heating, step (0 off, 1 step 1, 2 step 2, 3 step 3)
i44;1;%;Cooling 2 output signal;Pådrag kjøling 2;Cooling 2 output
i45;1;0/1;Cooling 2 pump command;Pumpe kjøling 2, start;Cooling 2 pump start
i47;1;%;Heating 2 output signal;Pådrag varme 2;Heating 2 output
i48;1;0/1;Heating 2 pump command;Pumpe varme 2, start;Heating 2 pump start
i49;1;%;Electrical heating 2 output signal;Pådrag elbatteri 2;Electric heating 2 output
i52;1;%;HumidityCtrlPos;Pådrag befukter;Humidifier output
i60;1;0/1;AlmOutHigh;Samlealarm, høy;Common alarm, high
i61;1;0/1;AlmOutLow;Samlealarm, lav;Common alarm, low
i62;1;Pa;Supply filter pressure;Trykkfall tilluftsfilter;Supply filter pressure drop
i63;1;Pa;Exhaust filter pressure;Trykkfall avtrekksfilter;Extract filter pressure drop
i72;.1;°C;OutTmp;Utetemperatur;Outdoor temperature
i73;.1;°C;SupplyTmp;Tilluftstemperatur;Supply air temperature
i74;.1;°C;Heating frost temperature;Returtemperatur varmebatteri;Heating coil return temperature
i75;.1;°C;RoomTmp;Romtemperatur;Room temperature
i76;.1;°C;ExhaustTmp;Avkasttemperatur;Exhaust air temperature
i77;.1;°C;ExtractTmp;Avtrekkstemperatur;Extract air temperature
i78;.1;°C;HrecSupplyTmp;Temperatur etter gjenvinner;Temperature after recovery
i79;.1;°C;Heat recovery water temperature;Vanntemperatur gjenvinner;Recovery water temperature
i80;.1;°C;Supply air temperature 2;Tilluftstemperatur 2;Supply air temperature 2
i81;.1;°C;Heating 2 frost temperature;Returtemperatur varmebatteri 2;Heating coil 2 return temperature
i82;.1;°C;Auxiliary temperature;Ekstra temperaturføler;Extra temperature sensor
i84;1;%RH;Outside air hum relative;Fukt uteluft;Outdoor humidity
i87;1;%RH;Supply air hum relative;Fukt tilluft;Supply humidity
i90;1;%RH;Room humidity relative;Fukt rom eller avtrekk;Room or extract humidity
i95;1;l/s;SupplyFlow;Luftmengde tilluft;Supply air flow
i96;1;l/s;ExhaustFlow;Luftmengde avtrekk;Extract air flow
i97;1;Pa;SupplyPrs;Kanaltrykk tilluft;Supply duct pressure
i98;1;Pa;ExtractPrs;Kanaltrykk avtrekk;Extract duct pressure
i99;1;Pa;Heat recovery frost pressure;Trykkfall over gjenvinner;Pressure drop over the recovery unit
i101;1;ppm;AirQlty;CO2;CO2
i102;.1;°C;External setpoint;Settpunkt utenfra;Setpoint from outside
i104;.1;°C;ActMainSpvHtg;Settpunkt nå, varme;Setpoint now, heating
i105;.1;°C;ActMainSpvClg;Settpunkt nå, kjøling;Setpoint now, cooling
i106;.1;°C;ActCascSpvHtg;Settpunkt tilluft nå, varme;Supply setpoint now, heating
i107;.1;°C;ActCascSpvClg;Settpunkt tilluft nå, kjøling;Supply setpoint now, cooling
i112;1;;SplyFanActSpv;Settpunkt tilluftsvifte nå;Supply fan setpoint now
i113;1;;ExhFanActSpv;Settpunkt avtrekksvifte nå;Extract fan setpoint now
i115;.1;°C;SuCmpTmpPrVal;Sommerkompensering nå;Summer compensation now
i116;.1;°C;WiCmpTmpPrVal;Vinterkompensering nå;Winter compensation now
i117;1;%;HrecEff;Virkningsgrad gjenvinner;Recovery efficiency
i118;1;0/1;Cooling recovery (MECH) active;Kjølegjenvinning;Cold recovery
i211;.1;°C;Room unit temperature;Temperatur på romenheten;Temperature at the room unit
i222;1;;Fan control mode;Regulering vifter (0 direkte, 1 direkte og variabelt, 2 fast turtall, 3 trykk, 4 mengde, 5 tilluft følger avtrekk, 6 avtrekk følger tilluft);Fan control (0 direct, 1 direct and variable, 2 fixed speed, 3 pressure, 4 flow, 5 supply follows extract, 6 extract follows supply)
i225;1;;Temp control mode;Temperaturregulering (0 tilluft, 1 rom i kaskade, 2 avtrekk i kaskade, 3 rom eller tilluft etter årstid, 4 avtrekk eller tilluft etter årstid, 5 rom, 6 avtrekk);Temperature control (0 supply, 1 room in cascade, 2 extract in cascade, 3 room or supply by season, 4 extract or supply by season, 5 room, 6 extract)
i251;.1;rpm;SplyFan1_Speed;Turtall tilluftsvifte;Supply fan speed
i253;.1;kW;SplyFan1_Power;Effekt tilluftsvifte;Supply fan power
i257;.01;A;SplyFan1_Current;Strøm tilluftsvifte;Supply fan current
i271;.1;rpm;ExhFan1_Speed;Turtall avtrekksvifte;Extract fan speed
i273;.1;kW;ExhFan1_Power;Effekt avtrekksvifte;Extract fan power
i277;.01;A;ExhFan1_Current;Strøm avtrekksvifte;Extract fan current
d1;1;;AlmCl0;Alarmklasse fare (A);Alarm class danger (A)
d2;1;;AlmCl1;Alarmklasse kritisk (A);Alarm class critical (A)
d3;1;;AlmCl2;Alarmklasse lav (B);Alarm class low (B)
d4;1;;AlmCl3;Alarmklasse varsel (C);Alarm class warning (C)
d5;1;;ManualMode;Håndkjøring;Manual mode
d11;1;;EmergencyStop;Nødstopp;Emergency stop
d12;1;;ExtCtrl1;Styring utenfra 1;Control from outside 1
d13;1;;ExtCtrl2;Styring utenfra 2;Control from outside 2
d14;1;;Summer/Winter changeover input;Sommer, inngang;Summer, input
d16;1;;Smoke alarm;Røykalarm;Smoke alarm
d17;1;;Smoke detector dirty alarm;Røykdetektoren er skitten;The smoke detector is dirty
d18;1;;Heatpump alarm;Varmepumpe, alarm;Heat pump, alarm
d19;1;;Heatpump defrost alarm;Varmepumpe, alarm for avriming;Heat pump, defrost alarm
d20;1;;Outside air damper feedback alarm;Uteluftsspjeldet er ikke der det skal være;The outdoor air damper is not where it should be
d21;1;;Extract air damper feedback alarm;Avtrekksspjeldet er ikke der det skal være;The extract air damper is not where it should be
d22;1;;Fire damper closed alarm;Brannspjeld, alarm stengt;Fire damper, alarm closed
d23;1;;Fire damper opened alarm;Brannspjeld, alarm åpent;Fire damper, alarm open
d24;1;;Fire damper no move alarm;Brannspjeldet beveger seg ikke;The fire damper does not move
d26;1;;Fan alarm;Vifter, felles alarm;Fans, common alarm
d27;1;;SplyFanAlm;Tilluftsvifte, alarm;Supply fan, alarm
d28;1;;Supply fan feedback alarm;Tilluftsvifta melder ikke drift;The supply fan does not report running
d29;1;;SplyFanDevAlmAlm;Tilluftsvifta når ikke settpunktet;The supply fan does not reach its setpoint
d30;1;;ExhFanAlm;Avtrekksvifte, alarm;Extract fan, alarm
d31;1;;Exhaust fan feedback alarm;Avtrekksvifta melder ikke drift;The extract fan does not report running
d32;1;;ExhFanDevAlmAlm;Avtrekksvifta når ikke settpunktet;The extract fan does not reach its setpoint
d33;1;;FanOpHrsAlm;Vifter, tid for service;Fans, time for service
d36;1;;Cooling DX alarm;Kompressorkjøling, alarm;DX cooling, alarm
d37;1;;Cooling DX feedback alarm;Kompressorkjølingen melder ikke drift;The DX cooling does not report running
d38;1;;Cooling pump alarm;Pumpe kjøling, alarm;Cooling pump, alarm
d39;1;;Cooling pump feedback alarm;Pumpa for kjøling melder ikke drift;The cooling pump does not report running
d40;1;;Heat recovery alarm;Gjenvinner, alarm;Recovery, alarm
d41;1;;Heat recovery pump alarm;Pumpe gjenvinner, alarm;Recovery pump, alarm
d42;1;;Heat recovery pump feedback alarm;Pumpa i gjenvinneren melder ikke drift;The recovery pump does not report running
d43;1;;Heat recovery frost alarm;Gjenvinner, frostfare;Recovery, risk of frost
d44;1;;Heat recovery efficiency alarm;Lav virkningsgrad i gjenvinneren;Low recovery efficiency
d45;1;;HtgPmpAlm;Pumpe varme, alarm;Heating pump, alarm
d46;1;;Heating pump feedback alarm;Pumpa for varme melder ikke drift;The heating pump does not report running
d47;1;;HtgFrstDtctr;Varmebatteri, frostfare;Heating coil, risk of frost
d48;1;;ElHtgAlm;Elbatteri, alarm;Electric heater, alarm
d49;1;;Cooling 2 DX alarm;Kompressorkjøling 2, alarm;DX cooling 2, alarm
d50;1;;Cooling 2 DX feedback alarm;Kompressorkjøling 2 melder ikke drift;DX cooling 2 does not report running
d51;1;;Cooling 2 pump alarm;Pumpe kjøling 2, alarm;Cooling 2 pump, alarm
d52;1;;Cooling 2 pump feedback alarm;Pumpa for kjøling 2 melder ikke drift;The cooling 2 pump does not report running
d53;1;;Heating 2 pump alarm;Pumpe varme 2, alarm;Heating 2 pump, alarm
d54;1;;Heating 2 pump feedback alarm;Pumpa for varme 2 melder ikke drift;The heating 2 pump does not report running
d55;1;;Heating 2 frost alarm;Varmebatteri 2, frostfare;Heating coil 2, risk of frost
d56;1;;Electrical heating 2 alarm;Elbatteri 2, alarm;Electric heater 2, alarm
d57;1;;SplyTmpDevAlmAlm;Tilluften når ikke settpunktet;The supply air does not reach its setpoint
d58;1;;Room temperature deviation alarm;Rommet når ikke settpunktet;The room does not reach its setpoint
d62;1;;Humidifier feedback alarm;Befukteren melder ikke drift;The humidifier does not report running
d63;1;;Humidity pump alarm;Pumpe befukter, alarm;Humidifier pump, alarm
d65;1;;Supply hum deviation alarm;Fukten i tilluften når ikke settpunktet;The supply humidity does not reach its setpoint
d66;1;;Room hum deviation alarm;Fukten i rommet når ikke settpunktet;The room humidity does not reach its setpoint
d67;1;;Dew point alarm;Fare for kondens;Risk of condensation
d70;1;;FilterAlm;Filter, alarm;Filter, alarm
d71;1;;Supply filter alarm (detector);Tilluftsfilter, filtervakt;Supply filter, guard
d72;1;;Exhaust filter alarm (detector);Avtrekksfilter, filtervakt;Extract filter, guard
d73;1;;FireAlm;Brannalarm;Fire alarm
d74;1;;Supply temperature fire alarm;Brannalarm, tilluften er for varm;Fire alarm, the supply air is too hot
d75;1;;Exhaust temperature fire alarm;Brannalarm, avtrekket er for varmt;Fire alarm, the extract air is too hot
d76;1;;Auxiliary alarm;Ekstra alarm;Extra alarm
d78;1;;Modbus comm alarm;Ingen kontakt over Modbus;No contact over Modbus
d79;1;;Processbus comm alarm;Ingen kontakt over prosessbussen;No contact over the process bus
d80;1;;Outside air temperature alarm;Uteføler defekt;Outdoor sensor faulty
d81;1;;Supply air temperature alarm;Tilluftsføler defekt;Supply air sensor faulty
d82;1;;Heating frost temperature alarm;Føler for frostvern defekt;Frost protection sensor faulty
d83;1;;Room temperature alarm;Romføler defekt;Room sensor faulty
d84;1;;Room temperature 2 alarm;Romføler 2 defekt;Room sensor 2 faulty
d85;1;;Exhaust air temperature alarm;Avkastføler defekt;Exhaust air sensor faulty
d86;1;;Extract air temperature alarm;Avtrekksføler defekt;Extract air sensor faulty
d87;1;;Heat recovery supply air temperature alarm;Føler etter gjenvinner defekt;Sensor after recovery faulty
d88;1;;Heat recovery water temperature alarm;Vannføler i gjenvinneren defekt;Recovery water sensor faulty
d89;1;;Supply air temperature 2 alarm;Tilluftsføler 2 defekt;Supply air sensor 2 faulty
d90;1;;Heating 2 frost temperature alarm;Føler for frostvern 2 defekt;Frost protection sensor 2 faulty
d91;1;;Auxiliary temperature alarm;Ekstra temperaturføler defekt;Extra temperature sensor faulty
d92;1;;Outside air humidity alarm;Fuktføler ute defekt;Outdoor humidity sensor faulty
d93;1;;Supply air humidity alarm;Fuktføler i tilluften defekt;Supply humidity sensor faulty
d94;1;;Room humidity alarm;Fuktføler i rom eller avtrekk defekt;Room or extract humidity sensor faulty
d95;1;;Supply air flow alarm;Måler for luftmengde i tilluften defekt;Supply air flow sensor faulty
d96;1;;Exhaust air flow alarm;Måler for luftmengde i avtrekket defekt;Extract air flow sensor faulty
d97;1;;Supply air pressure alarm;Trykkføler i tilluften defekt;Supply pressure sensor faulty
d98;1;;Exhaust air pressure alarm;Trykkføler i avtrekket defekt;Extract pressure sensor faulty
d99;1;;Heat recovery frost pressure alarm;Trykkføler over gjenvinneren defekt;Recovery pressure sensor faulty
d100;1;;Air quality alarm;Føler for luftkvalitet defekt;Air quality sensor faulty
d101;1;;External setpoint alarm;Settpunkt utenfra kommer ikke;The setpoint from outside does not come
d102;1;;Roomunit 1 alarm;Romenhet 1, ingen kontakt;Room unit 1, no contact
d103;1;;Roomunit 2 alarm;Romenhet 2, ingen kontakt;Room unit 2, no contact
d104;1;;Supply filter alarm (sensor);Tilluftsfilteret er tett;The supply filter is dirty
d105;1;;Exhaust filter alarm (sensor);Avtrekksfilteret er tett;The extract filter is dirty
d106;1;;Fan manual mode alarm;En vifte står i hånd;A fan is in manual
d107;1;;Supply fan warning alarm;Tilluftsvifte, varsel fra motorstyringen;Supply fan, warning from the motor controller
d108;1;;Exhaust fan warning alarm;Avtrekksvifte, varsel fra motorstyringen;Extract fan, warning from the motor controller
d109;1;;MB_SplyFanAlm;Tilluftsvifte, alarm fra motorstyringen;Supply fan, alarm from the motor controller
d110;1;;MB_ExhFanAlm;Avtrekksvifte, alarm fra motorstyringen;Extract fan, alarm from the motor controller
d111;1;;Heat recovery feedback alarm;Gjenvinneren melder ikke drift;The recovery unit does not report running
h5;1;;BMS control (steps);Styring fra SD-anlegget, trinn (0 auto, 1 av, 2 trinn 1, 3 trinn 2, 4 trinn 3);Control by the BMS, steps (0 auto, 1 off, 2 step 1, 3 step 2, 4 step 3)
h6;1;;BMS control (steps/temperature);Styring fra SD-anlegget, trinn og temperatur (0 auto, 1 av, 2 økonomi trinn 1, 3 komfort trinn 1, 4 økonomi trinn 2, 5 komfort trinn 2, 6 økonomi trinn 3, 7 komfort trinn 3);Control by the BMS, steps and temperature (0 auto, 1 off, 2 economy step 1, 3 comfort step 1, 4 economy step 2, 5 comfort step 2, 6 economy step 3, 7 comfort step 3)
h11;1;h;ExtControlDlyOfTm;Styring utenfra, etterløp;Control from outside, overrun
h20;.1;°C;Comfort temperature setpoint;Settpunkt komfort;Comfort setpoint
h21;.1;°C;TmpSpvCoDz;Dødsone komfort;Comfort dead zone
h22;.1;°C;TmpSpvCoSpvHtg;Settpunkt varme, komfort;Heating setpoint, comfort
h23;.1;°C;TmpSpvCoSpvClg;Settpunkt kjøling, komfort;Cooling setpoint, comfort
h24;.1;°C;Economy temperature setpoint;Settpunkt økonomi;Economy setpoint
h26;.1;°C;TmpSpvEcSpvHtg;Settpunkt varme, økonomi;Heating setpoint, economy
h27;.1;°C;TmpSpvEcSpvClg;Settpunkt kjøling, økonomi;Cooling setpoint, economy
h36;.1;°C;TmpCascLowLmt;Laveste tilluftstemperatur;Lowest supply temperature
h37;.1;°C;TmpCascHighLmt;Høyeste tilluftstemperatur;Highest supply temperature
h50;1;;SplyFanSpvSt1Spv;Settpunkt tilluftsvifte, trinn 1;Supply fan setpoint, step 1
h51;1;;SplyFanSpvSt2Spv;Settpunkt tilluftsvifte, trinn 2;Supply fan setpoint, step 2
h52;1;;SplyFanSpvSt3Spv;Settpunkt tilluftsvifte, trinn 3;Supply fan setpoint, step 3
h53;1;;SplyFanSpvMaxForce;Settpunkt tilluftsvifte, forsert;Supply fan setpoint, boosted
h54;1;;ExhFanSpvSt1Spv;Settpunkt avtrekksvifte, trinn 1;Extract fan setpoint, step 1
h55;1;;ExhFanSpvSt2Spv;Settpunkt avtrekksvifte, trinn 2;Extract fan setpoint, step 2
h56;1;;ExhFanSpvSt3Spv;Settpunkt avtrekksvifte, trinn 3;Extract fan setpoint, step 3
h57;1;;ExhFanSpvMaxForce;Settpunkt avtrekksvifte, forsert;Extract fan setpoint, boosted
h59;1;ppm;AirQSpv;Settpunkt CO2;CO2 setpoint
h84;.1;°C;SuCmpTmpDta;Sommerkompensering, endring;Summer compensation, change
h85;.1;°C;WiCmpTmpDta;Vinterkompensering, endring;Winter compensation, change
h86;.1;°C;CoolingOffTmp;Kjøling sperret under utetemperatur;Cooling off below outdoor temperature
h87;.1;°C;Heat recovery frost setpoint;Settpunkt frostvern gjenvinner;Recovery frost protection setpoint
h91;1;%;Min fresh air;Minste andel uteluft;Smallest share of outdoor air
h92;.1;°C;Heating frost setpoint;Settpunkt frostvern;Frost protection setpoint
h93;.1;°C;Heating standby setpoint;Settpunkt varmebatteri i stopp;Heating coil setpoint, stopped
h120;.1;°C;SuCmpTmpStart;Sommerkompensering, starter ute ved;Summer compensation, starts at outdoor
h121;.1;°C;SuCmpTmpEnd;Sommerkompensering, full ute ved;Summer compensation, full at outdoor
h122;.1;°C;WiCmpTmpStart;Vinterkompensering, starter ute ved;Winter compensation, starts at outdoor
h123;.1;°C;WiCmpTmpEnd;Vinterkompensering, full ute ved;Winter compensation, full at outdoor
"""

_CORRIGO3 = """
i1;.1;°C;OutDoorTemp;Utetemperatur;Outdoor temperature
i2;.1;%;Efficiency;Virkningsgrad gjenvinner;Recovery efficiency
i3;1;;RunMode;Driftsmodus (0 stoppet, 1 starter, 2 starter redusert, 3 starter for fullt, 4 starter normal drift, 5 normal drift, 6 støttevarme, 7 støttekjøling, 8 CO2-drift, 9 nattkjøling, 10 stopper fra full fart, 11 stopper viftene);Run mode (0 stopped, 1 starting, 2 starting reduced, 3 starting full, 4 starting normal run, 5 normal run, 6 support heating, 7 support cooling, 8 CO2 run, 9 night cooling, 10 stopping from full speed, 11 stopping the fans)
i7;.1;°C;SupplyAirTemp;Tilluftstemperatur;Supply air temperature
i8;.1;°C;SupplyPID_SetP;Settpunkt tilluftstemperatur nå;Supply temperature setpoint now
i9;.1;°C;ExtractAirTemp;Avtrekkstemperatur;Extract air temperature
i10;.1;°C;RoomTemp1;Romtemperatur 1;Room temperature 1
i11;.1;°C;RoomTemp2;Romtemperatur 2;Room temperature 2
i13;.1;Pa;SAFPressure;Kanaltrykk tilluft;Supply duct pressure
i14;.1;Pa;EAFPressure;Kanaltrykk avtrekk;Extract duct pressure
i15;1;m³/h;SAFAirFlow;Luftmengde tilluft;Supply air flow
i16;1;m³/h;EAFAirFlow;Luftmengde avtrekk;Extract air flow
i17;.1;ppm;CO2Sensor;CO2;CO2
i19;.1;°C;FrostprotectionTemp;Returtemperatur varmebatteri;Heating coil return temperature
i20;.1;°C;ExhaustAirTemp;Avkasttemperatur;Exhaust air temperature
i21;.1;°C;DeIcingTemp;Temperatur for avriming;Defrost temperature
i23;.1;%RH;HumidityRoom;Fukt avtrekk;Extract humidity
i24;.1;%RH;HumidityDuct;Fukt tilluft;Supply humidity
i25;.1;;ExtraSensor;Ekstra føler;Extra sensor
i34;1;;Ai1;Koblet til AI1;Connected to AI1
i35;1;;Ai2;Koblet til AI2;Connected to AI2
i36;1;;Ai3;Koblet til AI3;Connected to AI3
i37;1;;Ai4;Koblet til AI4;Connected to AI4
i38;1;;UAi1;Koblet til UAI1;Connected to UAI1
i39;1;;UAi2;Koblet til UAI2;Connected to UAI2
i40;1;;UAi3;Koblet til UAI3;Connected to UAI3
i41;1;;UAi4;Koblet til UAI4;Connected to UAI4
i59;1;;Ao1;Koblet til AO1;Connected to AO1
i60;1;;Ao2;Koblet til AO2;Connected to AO2
i61;1;;Ao3;Koblet til AO3;Connected to AO3
i62;1;;Ao4;Koblet til AO4;Connected to AO4
i63;1;;Ao5;Koblet til AO5;Connected to AO5
i64;1;;Do1;Koblet til DO1;Connected to DO1
i65;1;;Do2;Koblet til DO2;Connected to DO2
i66;1;;Do3;Koblet til DO3;Connected to DO3
i67;1;;Do4;Koblet til DO4;Connected to DO4
i68;1;;Do5;Koblet til DO5;Connected to DO5
i69;1;;Do6;Koblet til DO6;Connected to DO6
i70;1;;Do7;Koblet til DO7;Connected to DO7
i119;1;%;HeatCV1;Pådrag varme, Y1;Heating output, Y1
i120;1;%;ExchCV1;Pådrag gjenvinner, Y2;Recovery output, Y2
i121;1;%;CoolCV1;Pådrag kjøling, Y3;Cooling output, Y3
i124;1;%;Humidity;Pådrag fukt, Y6;Humidity output, Y6
i128;.1;%;SAFPID_Output;Pådrag tilluftsvifte;Supply fan output
i129;.1;%;EAFPID_Output;Pådrag avtrekksvifte;Extract fan output
i135;.1;°C;RoomTemp;Romtemperatur, snitt;Room temperature, average
i272;.1;Hz;SAFMotorSpeedHz;Frekvens tilluftsvifte;Supply fan frequency
i273;.1;A;SAFMotorCurrent;Strøm tilluftsvifte;Supply fan current
i276;.1;Hz;EAFMotorSpeedHz;Frekvens avtrekksvifte;Extract fan frequency
i277;.1;A;EAFMotorCurrent;Strøm avtrekksvifte;Extract fan current
i284;1;;UnitRunMode;Driftsstatus (0 av, 1 redusert, 2 normal, 3 stoppet av alarm);Run state (0 off, 1 reduced, 2 normal, 3 stopped by alarm)
i286;.1;°C;IntakeAirTemp;Inntakstemperatur;Intake air temperature
i298;.1;kW/m³/s;SFP;SFP;SFP
i301;.1;Pa;FilterGuard1AI;Trykkfall tilluftsfilter;Supply filter pressure drop
i302;.1;Pa;FilterGuard2AI;Trykkfall avtrekksfilter;Extract filter pressure drop
i329;.1;°C;EfficiencyTemp;Temperatur etter gjenvinner;Temperature after recovery
d1;1;;TimeGroupFanFullSpeed;Tidskanal normal hastighet;Time channel normal speed
d2;1;;TimeGroupFanHalfSpeed;Tidskanal redusert hastighet;Time channel reduced speed
d33;1;;MalfunctionSupplyAirFan;Feil på tilluftsvifte;Supply fan fault
d34;1;;MalfunctionExtractAirFan;Feil på avtrekksvifte;Extract fan fault
d35;1;;MalfunctionP1Heater;Feil på pumpe varme;Heating pump fault
d36;1;;MalfunctionP1Cooler;Feil på kjøling;Cooling fault
d37;1;;MalfunctionP1Exchanger;Feil på gjenvinner;Recovery fault
d38;1;;FilterGuard;Filtervakt tilluft;Supply filter guard
d39;1;;FlowGuard;Feil på luftstrømvakt;Air flow guard fault
d40;1;;ExternalFrostGuard;Frostvakt;Frost guard
d41;1;;DeicingPressureGuard;Trykkvakt avriming;Defrost pressure guard
d42;1;;FireAlarm;Brannalarm;Fire alarm
d43;1;;ExternalSwitch;Stoppet med ekstern bryter;Stopped by an external switch
d44;1;;ExternalAlarm;Alarm utenfra;External alarm
d45;1;;SupplyAirControlError;Avvik tilluftstemperatur, alarm;Supply temperature deviation, alarm
d46;1;;HumidityControlError;Avvik fukt, alarm;Humidity deviation, alarm
d47;1;;HighSupplyAirTemp;Høy tilluftstemperatur, alarm;High supply temperature, alarm
d48;1;;LowSupplyAirTemp;Lav tilluftstemperatur, alarm;Low supply temperature, alarm
d49;1;;SupplyAirMaxLimit;Tilluften er på øvre grense, alarm;Supply air at its upper limit, alarm
d50;1;;SupplyAirMinLimit;Tilluften er på nedre grense, alarm;Supply air at its lower limit, alarm
d51;1;;HighRoomTemp;Høy romtemperatur, alarm;High room temperature, alarm
d52;1;;LowRoomTemp;Lav romtemperatur, alarm;Low room temperature, alarm
d53;1;;HighExtractAirTemp;Høy avtrekkstemperatur, alarm;High extract temperature, alarm
d54;1;;LowExtractAirTemp;Lav avtrekkstemperatur, alarm;Low extract temperature, alarm
d55;1;;ElectricHeatingIsOverheated;Elbatteri overopphetet, alarm;Electric coil overheated, alarm
d56;1;;FrostRisk;Frostfare;Risk of frost
d57;1;;LowFrostGuardTemp;Lav temperatur i varmebatteriet, alarm;Low heating coil temperature, alarm
d58;1;;LowEfficiency;Lav virkningsgrad, alarm;Low efficiency, alarm
d59;1;;SensorErrorOutdoorTemp;Feil på uteføler;Outdoor sensor fault
d60;1;;AnalogueDeicing;Avriming meldt av føleren;Defrost told by the sensor
d61;1;;RotationGuardExchanger;Feil på rotasjonsvakt gjenvinner;Recovery rotation guard fault
d62;1;;MalfunctionFireDamper;Feil på brannspjeld;Fire damper fault
d63;1;;SupplyAirFanControlError;Avvik tilluftsvifte, alarm;Supply fan deviation, alarm
d64;1;;ExtractAirFfanControlError;Avvik avtrekksvifte, alarm;Extract fan deviation, alarm
d65;1;;SupplyAirFanExternalOperation;Tilluftsvifta styres utenfra;Supply fan run from outside
d66;1;;ExtractAirFanExternalOperation;Avtrekksvifta styres utenfra;Extract fan run from outside
d67;1;;VentilationManualMode;Aggregatet i manuell;Unit in manual
d68;1;;ManualSupplyAirControl;Tilluftsregulering i manuell;Supply air control in manual
d69;1;;ManualSupplyAirFfanMode;Tilluftsvifta i manuell;Supply fan in manual
d70;1;;ManualSupplyAirFanFreqControl;Turtall tilluftsvifte i manuell;Supply fan speed in manual
d71;1;;ManualExtractAirFanMode;Avtrekksvifta i manuell;Extract fan in manual
d72;1;;ManualExtractAirFanFreqControl;Turtall avtrekksvifte i manuell;Extract fan speed in manual
d73;1;;ManualHeaterControl;Varme i manuell;Heating in manual
d74;1;;ManualExchangerControl;Gjenvinner i manuell;Recovery in manual
d75;1;;ManualCoolerControl;Kjøling i manuell;Cooling in manual
d76;1;;ManualP1Heater;Pumpe varme i manuell;Heating pump in manual
d77;1;;ManualP1Exchanger;Pumpe gjenvinner i manuell;Recovery pump in manual
d78;1;;ManualP1Cooler;Pumpe kjøling i manuell;Cooling pump in manual
d79;1;;ManualFireDamper;Brannspjeld i manuell;Fire damper in manual
d80;1;;InternalBatteryError;Batteriet i styringen er dårlig, alarm;The battery of the controller is low, alarm
d90;1;;SensorErrorSupplyTemp;Feil på tilluftsføler;Supply sensor fault
d91;1;;SensorErrorExtractTemp;Feil på avtrekksføler;Extract sensor fault
d92;1;;SensorErrorRoomTemp1;Feil på romføler 1;Room sensor 1 fault
d93;1;;SensorErrorRoomTemp2;Feil på romføler 2;Room sensor 2 fault
d94;1;;SensorErrorExhaustTemp;Feil på avkastføler;Exhaust sensor fault
d95;1;;SensorErrorExtraSensor;Feil på ekstra føler;Extra sensor fault
d96;1;;SensorErrorSAFPressure;Feil på trykkføler tilluft;Supply pressure sensor fault
d97;1;;SensorErrorEAFPressure;Feil på trykkføler avtrekk;Extract pressure sensor fault
d98;1;;SensorErrorDeicingTemp;Feil på føler for avriming;Defrost sensor fault
d99;1;;SensorErrorFrostProtTemp;Feil på føler i varmebatteri;Heating coil sensor fault
d100;1;;SensorErrorCO2;Feil på CO2-føler;CO2 sensor fault
d101;1;;SensorErrorHumidityRoom;Feil på fuktføler avtrekk;Extract humidity sensor fault
d102;1;;SensorErrorHumidityDuct;Feil på fuktføler tilluft;Supply humidity sensor fault
d103;1;;SensorErrorExtraUnitTemp;Feil på føler ekstra regulator;Extra controller sensor fault
d104;1;;SensorErrorExtSAFControl;Feil på eksternt signal tilluftsvifte;External supply fan signal fault
d105;1;;SensorErrorExtEAFControl;Feil på eksternt signal avtrekksvifte;External extract fan signal fault
d106;1;;SensorErrorSAFPressure2;Feil på trykkføler 2 tilluft;Supply pressure sensor 2 fault
d107;1;;SensorErrorHumidityOutdoor;Feil på fuktføler ute;Outdoor humidity sensor fault
d108;1;;SensorErrorIntakeTemp;Feil på inntaksføler;Intake sensor fault
d115;1;;SensorErrorFilterGuard1;Feil på trykkføler tilluftsfilter;Supply filter sensor fault
d116;1;;SensorErrorFilterGuard2;Feil på trykkføler avtrekksfilter;Extract filter sensor fault
d117;1;;SensorErrorExchPressure;Feil på trykkføler gjenvinner;Recovery pressure sensor fault
d118;1;;AlarmFrequencyConverterSAF;Alarm frekvensomformer tilluft;Supply drive alarm
d119;1;;AlarmFrequencyConverterEAF;Alarm frekvensomformer avtrekk;Extract drive alarm
d120;1;;CommunicationErrorFrequencySAF;Feil, ingen kontakt med frekvensomformer tilluft;Fault, no contact with the supply drive
d121;1;;CommunicationErrorFrequencyEAF;Feil, ingen kontakt med frekvensomformer avtrekk;Fault, no contact with the extract drive
d122;1;;CommunicationErrorExpansionUnit1;Feil, ingen kontakt med utvidelse 1;Fault, no contact with expansion unit 1
d123;1;;CommunicationErrorExpansionUnit2;Feil, ingen kontakt med utvidelse 2;Fault, no contact with expansion unit 2
d124;1;;WarningFrequencyConverterSAF;Varsel fra frekvensomformer tilluft, alarm;Supply drive warning, alarm
d125;1;;WarningFrequencyConverterEAF;Varsel fra frekvensomformer avtrekk, alarm;Extract drive warning, alarm
d126;1;;OutputInManualMode;Utgang i manuell;Output in manual
d127;1;;TimeForService;Tid for service, alarm;Time for service, alarm
d128;1;;Y4ExtraSequenceControlManual;Ekstra sekvens Y4 i manuell;Extra sequence Y4 in manual
d129;1;;RestartBlockedAfterPowerOn;Start holdt igjen etter strømbrudd;Restart held back after a power cut
d130;1;;Y5ExtraSequenceControlManual;Ekstra sekvens Y5 i manuell;Extra sequence Y5 in manual
d131;1;;FilterGuard2;Filtervakt avtrekk;Extract filter guard
d132;1;;HighTempExtraSensor1;Høy temperatur ekstra føler 1, alarm;High temperature extra sensor 1, alarm
d133;1;;LowTempExtraSensor1;Lav temperatur ekstra føler 1, alarm;Low temperature extra sensor 1, alarm
d134;1;;HighTempExtraSensor2;Høy temperatur ekstra føler 2, alarm;High temperature extra sensor 2, alarm
d135;1;;LowTempExtraSensor2;Lav temperatur ekstra føler 2, alarm;Low temperature extra sensor 2, alarm
d136;1;;HighTempExtraSensor3;Høy temperatur ekstra føler 3, alarm;High temperature extra sensor 3, alarm
d137;1;;LowTempExtraSensor3;Lav temperatur ekstra føler 3, alarm;Low temperature extra sensor 3, alarm
d138;1;;HighTempExtraSensor4;Høy temperatur ekstra føler 4, alarm;High temperature extra sensor 4, alarm
d139;1;;LowTempExtraSensor4;Lav temperatur ekstra føler 4, alarm;Low temperature extra sensor 4, alarm
d140;1;;HighTempExtraSensor5;Høy temperatur ekstra føler 5, alarm;High temperature extra sensor 5, alarm
d141;1;;LowTempExtraSensor5;Lav temperatur ekstra føler 5, alarm;Low temperature extra sensor 5, alarm
d187;1;;ExtraAlarm1;Ekstra alarm 1;Extra alarm 1
d188;1;;ExtraAlarm2;Ekstra alarm 2;Extra alarm 2
d189;1;;ExtraAlarm3;Ekstra alarm 3;Extra alarm 3
d190;1;;ExtraAlarm4;Ekstra alarm 4;Extra alarm 4
d191;1;;ExtraAlarm5;Ekstra alarm 5;Extra alarm 5
d192;1;;ExtraAlarm6;Ekstra alarm 6;Extra alarm 6
d193;1;;ExtraAlarm7;Ekstra alarm 7;Extra alarm 7
d194;1;;ExtraAlarm8;Ekstra alarm 8;Extra alarm 8
d195;1;;ExtraAlarm9;Ekstra alarm 9;Extra alarm 9
d196;1;;ExtraAlarm10;Ekstra alarm 10;Extra alarm 10
d197;1;;ExtraUnitInManualMode;Ekstra enhet i manuell;Extra unit in manual
d198;1;;MalfunctionMotorControl1;Feil på motorstyring 1;Motor control 1 fault
d199;1;;MalfunctionMotorControl2;Feil på motorstyring 2;Motor control 2 fault
d200;1;;MotorControl1ExternalOperation;Motorstyring 1 styres utenfra;Motor control 1 run from outside
d201;1;;MotorControl2ExternalOperation;Motorstyring 2 styres utenfra;Motor control 2 run from outside
d202;1;;FrostProtectionRotatingExchanger;Frostvern rotor, alarm;Wheel frost protection, alarm
d203;1;;MotorControl1InManualMode;Motorstyring 1 i manuell;Motor control 1 in manual
d204;1;;MotorControl2InManualMode;Motorstyring 2 i manuell;Motor control 2 in manual
d205;1;;CommunicationErrorExpansionUnit3;Feil, ingen kontakt med utvidelse 3;Fault, no contact with expansion unit 3
d206;1;;CommunicationErrorExpansionUnit4;Feil, ingen kontakt med utvidelse 4;Fault, no contact with expansion unit 4
d207;1;;LowOutdoorAirTemp;Lav utetemperatur, alarm;Low outdoor temperature, alarm
d208;1;;HighOutdoorAirTemp;Høy utetemperatur, alarm;High outdoor temperature, alarm
d209;1;;MalfunctionAdiabaticCooling;Feil på adiabatisk kjøling;Adiabatic cooling fault
d210;1;;CommunicationErrorExpansionUnit5;Feil, ingen kontakt med utvidelse 5;Fault, no contact with expansion unit 5
d211;1;;CommunicationErrorExpansionUnit6;Feil, ingen kontakt med utvidelse 6;Fault, no contact with expansion unit 6
d81;1;;SAFStart1;Start tilluftsvifte;Supply fan start
d82;1;;EAFStart1;Start avtrekksvifte;Extract fan start
d85;1;;HeatPumpStart;Start pumpe varme;Heating pump start
d86;1;;ExchPumpStart;Start gjenvinner;Recovery start
d87;1;;CoolPumpStart;Start pumpe kjøling;Cooling pump start
d184;1;;SumAlarm;Samlealarm;Common alarm
d185;1;;SumAlarmA;A-alarm;A alarm
d186;1;;SumAlarmB;B- eller C-alarm;B or C alarm
h1;.1;°C;SupplySetpoint;Settpunkt tilluft;Supply setpoint
h10;.1;°C;Curve1_Y1;Kurve, settpunkt punkt 1;Curve, setpoint point 1
h11;.1;°C;Curve1_Y2;Kurve, settpunkt punkt 2;Curve, setpoint point 2
h12;.1;°C;Curve1_Y3;Kurve, settpunkt punkt 3;Curve, setpoint point 3
h13;.1;°C;Curve1_Y4;Kurve, settpunkt punkt 4;Curve, setpoint point 4
h14;.1;°C;Curve1_Y5;Kurve, settpunkt punkt 5;Curve, setpoint point 5
h15;.1;°C;Curve1_Y6;Kurve, settpunkt punkt 6;Curve, setpoint point 6
h16;.1;°C;Curve1_Y7;Kurve, settpunkt punkt 7;Curve, setpoint point 7
h17;.1;°C;Curve1_Y8;Kurve, settpunkt punkt 8;Curve, setpoint point 8
h2;.1;°C;Curve1_X1;Kurve, utetemperatur punkt 1;Curve, outdoor temperature point 1
h3;.1;°C;Curve1_X2;Kurve, utetemperatur punkt 2;Curve, outdoor temperature point 2
h4;.1;°C;Curve1_X3;Kurve, utetemperatur punkt 3;Curve, outdoor temperature point 3
h5;.1;°C;Curve1_X4;Kurve, utetemperatur punkt 4;Curve, outdoor temperature point 4
h6;.1;°C;Curve1_X5;Kurve, utetemperatur punkt 5;Curve, outdoor temperature point 5
h7;.1;°C;Curve1_X6;Kurve, utetemperatur punkt 6;Curve, outdoor temperature point 6
h8;.1;°C;Curve1_X7;Kurve, utetemperatur punkt 7;Curve, outdoor temperature point 7
h9;.1;°C;Curve1_X8;Kurve, utetemperatur punkt 8;Curve, outdoor temperature point 8
h18;.1;°C;ExtractSetpoint;Settpunkt avtrekk;Extract setpoint
h19;.1;°C;RoomSetP;Settpunkt rom;Room setpoint
h24;.1;Pa;SAFFullspeedPressure;Trykk tilluft, normal hastighet;Supply pressure, normal speed
h25;.1;Pa;SAFHalfspeedPressure;Trykk tilluft, redusert hastighet;Supply pressure, reduced speed
h26;.1;Pa;EAFFullspeedPressure;Trykk avtrekk, normal hastighet;Extract pressure, normal speed
h27;.1;Pa;EAFHalfspeedPressure;Trykk avtrekk, redusert hastighet;Extract pressure, reduced speed
h28;1;m³/h;SAFFullspeedAirFlow;Luftmengde tilluft, normal hastighet;Supply air flow, normal speed
h29;1;m³/h;SAFHalfspeedAirFlow;Luftmengde tilluft, redusert hastighet;Supply air flow, reduced speed
h30;1;m³/h;EAFFullspeedAirFlow;Luftmengde avtrekk, normal hastighet;Extract air flow, normal speed
h31;1;m³/h;EAFHalfspeedAirFlow;Luftmengde avtrekk, redusert hastighet;Extract air flow, reduced speed
h32;.1;ppm;CO2Setpoint;Settpunkt CO2;CO2 setpoint
h368;1;;AirUnitAutoMode;Vender aggregat (0 av, 1 redusert, 2 normal, 3 auto);Unit switch (0 off, 1 reduced, 2 normal, 3 auto)
h371;1;;SAFAutoMode;Vender tilluftsvifte (0 av, 1 halv fart, 2 full fart, 3 auto);Supply fan switch (0 off, 1 half speed, 2 full speed, 3 auto)
h372;1;;EAFAutoMode;Vender avtrekksvifte (0 av, 1 halv fart, 2 full fart, 3 auto);Extract fan switch (0 off, 1 half speed, 2 full speed, 3 auto)
h377;1;;HeatCoilAutoMode;Vender varme (0 av, 1 manuell, 2 auto);Heating switch (0 off, 1 manual, 2 auto)
h379;1;;ExchCoilAutoMode;Vender gjenvinner (0 av, 1 manuell, 2 auto);Recovery switch (0 off, 1 manual, 2 auto)
h381;1;;CoolCoilAutoMode;Vender kjøling (0 av, 1 manuell, 2 auto);Cooling switch (0 off, 1 manual, 2 auto)
h385;1;;HeatPumpAutoMode;Vender pumpe varme (0 av, 1 på, 2 auto);Heating pump switch (0 off, 1 on, 2 auto)
h404;.1;°C;SupplySetpointMax;Høyeste tilluftstemperatur;Highest supply temperature
h405;.1;°C;SupplySetpointMin;Laveste tilluftstemperatur;Lowest supply temperature
"""

_CORRIGO4 = """
i290;.1;°C;AI_OutDoorTemp;Utetemperatur;Outdoor temperature
i291;.1;°C;AI_IntakeAirTemp;Inntakstemperatur;Intake air temperature
i292;.1;°C;AI_SupplyAirTemp;Tilluftstemperatur;Supply air temperature
i293;.1;°C;AI_ExhaustAirTemp;Avkasttemperatur;Exhaust air temperature
i294;.1;°C;AI_ExtractAirTemp;Avtrekkstemperatur;Extract air temperature
i295;.1;°C;AI_RoomTemp1;Romtemperatur 1;Room temperature 1
i296;.1;°C;AI_RoomTemp2;Romtemperatur 2;Room temperature 2
i299;.1;Pa;AI_SAFPressure;Kanaltrykk tilluft;Supply duct pressure
i300;.1;Pa;AI_EAFPressure;Kanaltrykk avtrekk;Extract duct pressure
i301;1;;AI_SAFFlow;Luftmengde tilluft;Supply air flow
i302;1;;AI_EAFFlow;Luftmengde avtrekk;Extract air flow
i305;.1;°C;AI_DeIcingTemp;Temperatur for avriming;Defrost temperature
i306;.1;°C;AI_FrostprotTemp1;Returtemperatur varmebatteri;Heating coil return temperature
i309;.1;ppm;AI_CO2;CO2;CO2
i310;.1;%RH;AI_HumidityRoom;Fukt avtrekk;Extract humidity
i311;.1;%RH;AI_HumidityDuct;Fukt tilluft;Supply humidity
i323;.1;Pa;AI_FilterGuard1;Trykkfall tilluftsfilter;Supply filter pressure drop
i324;.1;Pa;AI_FilterGuard2;Trykkfall avtrekksfilter;Extract filter pressure drop
i325;.1;°C;AI_EfficiencyTemp;Temperatur etter gjenvinner;Temperature after recovery
i326;.1;°C;AI_PreHeatTemp;Temperatur etter forvarme;Temperature after the preheater
i341;.1;%;AO_SeqY1;Pådrag varme, sekvens A;Heating output, sequence A
i342;.1;%;AO_SeqY2;Pådrag gjenvinner, sekvens B;Recovery output, sequence B
i343;.1;%;AO_SeqY3;Pådrag kjøling, sekvens C;Cooling output, sequence C
i344;.1;%;AO_SeqY4;Pådrag sekvens D;Output sequence D
i345;.1;%;AO_SeqY5;Pådrag sekvens E;Output sequence E
i353;.1;%;AO_SAF;Pådrag tilluftsvifte;Supply fan output
i354;.1;%;AO_EAF;Pådrag avtrekksvifte;Extract fan output
i355;.1;%;AO_Humidity;Pådrag fukt;Humidity output
i360;.1;%;AO_PreHeat;Pådrag forvarme;Preheat output
i395;.1;%;Efficiency;Virkningsgrad gjenvinner;Recovery efficiency
i396;1;;UnitMode;Driftsmodus (0 stoppet, 1 starter, 2 lav, 3 normal, 4 høy, 5 støttevarme, 6 støttekjøling, 7 CO2-drift, 8 frikjøling, 9 kjøler ned, 10 brann, 11 røyk, 12 omluft, 13 avriming);Run mode (0 stopped, 1 starting, 2 low, 3 normal, 4 high, 5 support heating, 6 support cooling, 7 CO2 run, 8 free cooling, 9 cooling down, 10 fire, 11 smoke, 12 recirculation, 13 defrosting)
i397;1;;UnitModeControl;Hva som styrer nå (1 tidsprogram, 2 håndkjøring, 3 digital inngang, 4 alarm, 5 styrt utenfra, 6 servicestopp);What is in control now (1 time program, 2 manual run, 3 digital input, 4 alarm, 5 controlled from outside, 6 service stop)
i398;1;;ActiveSeqType;Sekvens i arbeid;Sequence at work
i420;1;;SAFSpeed;Trinn tilluftsvifte;Supply fan step
i421;1;;EAFSpeed;Trinn avtrekksvifte;Extract fan step
i428;1;;AlarmACount;Antall A-alarmer;Number of A alarms
i429;1;;AlarmBCount;Antall B-alarmer;Number of B alarms
i430;1;;AlarmCCount;Antall C-alarmer;Number of C alarms
i433;.1;°C;SupplyPID_SetP;Settpunkt tilluftstemperatur nå;Supply temperature setpoint now
i434;.1;;SAFPID_SetP;Settpunkt tilluftsvifte nå;Supply fan setpoint now
i435;.1;;EAFPID_SetP;Settpunkt avtrekksvifte nå;Extract fan setpoint now
i443;.1;kW/m³/s;SFP;SFP;SFP
d7;1;;SumAlarm;Samlealarm;Common alarm
d8;1;;SumAlarmA;A-alarm;A alarm
d9;1;;SumAlarmB;B-alarm;B alarm
d10;1;;SumAlarmC;C-alarm;C alarm
d11;1;;Malf_SAF1;Feil på tilluftsvifte;Supply fan fault
d12;1;;Malf_SAF2;Feil på tilluftsvifte 2;Supply fan fault 2
d13;1;;Malf_SAF3;Feil på tilluftsvifte 3;Supply fan fault 3
d14;1;;Malf_SAF4;Feil på tilluftsvifte 4;Supply fan fault 4
d15;1;;Malf_SAF5;Feil på tilluftsvifte 5;Supply fan fault 5
d16;1;;Malf_EAF1;Feil på avtrekksvifte;Extract fan fault
d17;1;;Malf_EAF2;Feil på avtrekksvifte 2;Extract fan fault 2
d18;1;;Malf_EAF3;Feil på avtrekksvifte 3;Extract fan fault 3
d19;1;;Malf_EAF4;Feil på avtrekksvifte 4;Extract fan fault 4
d20;1;;Malf_EAF5;Feil på avtrekksvifte 5;Extract fan fault 5
d21;1;;Ala_freq_conv_SAF1;Alarm frekvensomformer tilluft;Supply drive alarm
d22;1;;Ala_freq_conv_SAF2;Alarm frekvensomformer tilluft 2;Supply drive alarm 2
d23;1;;Ala_freq_conv_SAF3;Alarm frekvensomformer tilluft 3;Supply drive alarm 3
d24;1;;Ala_freq_conv_SAF4;Alarm frekvensomformer tilluft 4;Supply drive alarm 4
d25;1;;Ala_freq_conv_SAF5;Alarm frekvensomformer tilluft 5;Supply drive alarm 5
d26;1;;Ala_freq_conv_EAF1;Alarm frekvensomformer avtrekk;Extract drive alarm
d27;1;;Ala_freq_conv_EAF2;Alarm frekvensomformer avtrekk 2;Extract drive alarm 2
d28;1;;Ala_freq_conv_EAF3;Alarm frekvensomformer avtrekk 3;Extract drive alarm 3
d29;1;;Ala_freq_conv_EAF4;Alarm frekvensomformer avtrekk 4;Extract drive alarm 4
d30;1;;Ala_freq_conv_EAF5;Alarm frekvensomformer avtrekk 5;Extract drive alarm 5
d31;1;;Warn_freq_conv_SAF1;Varsel fra frekvensomformer tilluft, alarm;Supply drive warning, alarm
d32;1;;Warn_freq_conv_SAF2;Varsel fra frekvensomformer tilluft, alarm 2;Supply drive warning, alarm 2
d33;1;;Warn_freq_conv_SAF3;Varsel fra frekvensomformer tilluft, alarm 3;Supply drive warning, alarm 3
d34;1;;Warn_freq_conv_SAF4;Varsel fra frekvensomformer tilluft, alarm 4;Supply drive warning, alarm 4
d35;1;;Warn_freq_conv_SAF5;Varsel fra frekvensomformer tilluft, alarm 5;Supply drive warning, alarm 5
d36;1;;Warn_freq_conv_EAF1;Varsel fra frekvensomformer avtrekk, alarm;Extract drive warning, alarm
d37;1;;Warn_freq_conv_EAF2;Varsel fra frekvensomformer avtrekk, alarm 2;Extract drive warning, alarm 2
d38;1;;Warn_freq_conv_EAF3;Varsel fra frekvensomformer avtrekk, alarm 3;Extract drive warning, alarm 3
d39;1;;Warn_freq_conv_EAF4;Varsel fra frekvensomformer avtrekk, alarm 4;Extract drive warning, alarm 4
d40;1;;Warn_freq_conv_EAF5;Varsel fra frekvensomformer avtrekk, alarm 5;Extract drive warning, alarm 5
d41;1;;ExternaloperationSAF;Tilluftsvifta styres utenfra;Supply fan run from outside
d42;1;;ExternaloperationEAF;Avtrekksvifta styres utenfra;Extract fan run from outside
d43;1;;MotorCont1extOperation;Ekstra viftemotor 1 går;Extra fan motor 1 running
d44;1;;MotorCont2extOperation;Ekstra viftemotor 2 går;Extra fan motor 2 running
d45;1;;Malf_pumpheater;Feil på pumpe varme;Heating pump fault
d46;1;;Malf_pumpcooler;Feil på pumpe kjøling;Cooling pump fault
d47;1;;Malf_pumpexchanger;Feil på gjenvinner;Recovery fault
d48;1;;Malf_firedamper;Feil på brannspjeld;Fire damper fault
d49;1;;Malf_damper;Feil på spjeld;Damper fault
d50;1;;Malf_motorcont_1;Feil på ekstra viftemotor 1;Extra fan motor 1 fault
d51;1;;Malf_motorcont_2;Feil på ekstra viftemotor 2;Extra fan motor 2 fault
d52;1;;FireDamperExStop;Prøving av brannspjeld stoppet (i nyere program: feil på adiabatisk kjøling);Fire damper test stopped (in newer programs: adiabatic cooling fault)
d53;1;;Malf_pumpseq_1;Feil på pumpe sekvens A;Pump fault, sequence A
d54;1;;Malf_pumpseq_2;Feil på pumpe sekvens B;Pump fault, sequence B
d55;1;;Malf_pumpseq_3;Feil på pumpe sekvens C;Pump fault, sequence C
d56;1;;Malf_pumpseq_4;Feil på pumpe sekvens D;Pump fault, sequence D
d57;1;;Malf_pumpseq_5;Feil på pumpe sekvens E;Pump fault, sequence E
d58;1;;Malf_pumpseq_6;Feil på pumpe sekvens F;Pump fault, sequence F
d59;1;;Malf_pumpseq_7;Feil på pumpe sekvens G;Pump fault, sequence G
d60;1;;Malf_pumpseq_8;Feil på pumpe sekvens H;Pump fault, sequence H
d61;1;;Malf_pumpseq_9;Feil på pumpe sekvens I;Pump fault, sequence I
d62;1;;Malf_pumpseq_10;Feil på pumpe sekvens J;Pump fault, sequence J
d63;1;;Filterguard1;Filtervakt tilluft;Supply filter guard
d64;1;;Filterguard2;Filtervakt avtrekk;Extract filter guard
d65;1;;Flowguard;Lav luftmengde, alarm;Low air flow, alarm
d66;1;;Externalfrostguard;Frostvakt;Frost guard
d67;1;;DeicingpressGuard;Trykkvakt avriming;Defrost pressure guard
d68;1;;Firealarm;Brannalarm;Fire alarm
d69;1;;Smokedetectoralarm;Røykalarm;Smoke alarm
d70;1;;Ext_switch;Stoppet utenfra;Stopped from outside
d71;1;;Ext_alarm;Alarm utenfra;External alarm
d72;1;;Servicestop;Servicestopp;Service stop
d73;1;;Elec_heatingisoverheated;Elbatteri overopphetet, alarm;Electric coil overheated, alarm
d74;1;;Frostrisk;Frostfare;Risk of frost
d75;1;;Lowefficiency;Lav virkningsgrad, alarm;Low efficiency, alarm
d76;1;;Analoguedeicing;Avriming meldt av føleren;Defrost told by the sensor
d77;1;;Rotationguardexchanger;Feil på rotasjonsvakt gjenvinner;Recovery rotation guard fault
d78;1;;Ex_alarm1;Ekstra alarm 1;Extra alarm 1
d79;1;;Ex_alarm2;Ekstra alarm 2;Extra alarm 2
d80;1;;Ex_alarm3;Ekstra alarm 3;Extra alarm 3
d81;1;;Ex_alarm4;Ekstra alarm 4;Extra alarm 4
d82;1;;Ex_alarm5;Ekstra alarm 5;Extra alarm 5
d83;1;;Ex_alarm6;Ekstra alarm 6;Extra alarm 6
d84;1;;Ex_alarm7;Ekstra alarm 7;Extra alarm 7
d85;1;;Ex_alarm8;Ekstra alarm 8;Extra alarm 8
d86;1;;Ex_alarm9;Ekstra alarm 9;Extra alarm 9
d87;1;;Ex_alarm10;Ekstra alarm 10;Extra alarm 10
d88;1;;Internalbatteryerror;Batteriet i styringen er dårlig, alarm;The battery of the controller is low, alarm
d89;1;;Timeforservice;Tid for service, alarm;Time for service, alarm
d90;1;;Restartblockedafterpoweron;Start holdt igjen etter strømbrudd;Restart held back after a power cut
d91;1;;SupplyairtempcontError;Avvik tilluftstemperatur, alarm;Supply temperature deviation, alarm
d92;1;;SAFcontError;Avvik tilluftsvifte, alarm;Supply fan deviation, alarm
d93;1;;EAFcontError;Avvik avtrekksvifte, alarm;Extract fan deviation, alarm
d94;1;;HumiditycontError;Avvik fukt, alarm;Humidity deviation, alarm
d95;1;;ExtraControllercontollError;Avvik ekstra regulator, alarm;Extra controller deviation, alarm
d96;1;;Highsupplyairtemp;Høy tilluftstemperatur, alarm;High supply temperature, alarm
d97;1;;Lowsupplyairtemp;Lav tilluftstemperatur, alarm;Low supply temperature, alarm
d98;1;;MaxLimitSupplyTemp;Tilluften er på øvre grense, alarm;Supply air at its upper limit, alarm
d99;1;;MinLimitSupplyTemp;Tilluften er på nedre grense, alarm;Supply air at its lower limit, alarm
d100;1;;Highroomtemp;Høy romtemperatur, alarm;High room temperature, alarm
d101;1;;Lowroomtemp;Lav romtemperatur, alarm;Low room temperature, alarm
d102;1;;Highextractairtemp;Høy avtrekkstemperatur, alarm;High extract temperature, alarm
d103;1;;Lowextractairtemp;Lav avtrekkstemperatur, alarm;Low extract temperature, alarm
d104;1;;Highoutdoorairtemp;Høy utetemperatur, alarm;High outdoor temperature, alarm
d105;1;;Lowoutdoorairtemp;Lav utetemperatur, alarm;Low outdoor temperature, alarm
d106;1;;Frostprotection1;Frostbeskyttelse utløst, alarm;Frost protection tripped, alarm
d107;1;;Frostprotection2;Frostbeskyttelse 2 utløst, alarm;Frost protection 2 tripped, alarm
d108;1;;Frostprotection3;Frostbeskyttelse 3 utløst, alarm;Frost protection 3 tripped, alarm
d109;1;;HighExtraSensor1;Høy verdi ekstra føler 1, alarm;High reading of extra sensor 1, alarm
d110;1;;LowExtraSensor1;Lav verdi ekstra føler 1, alarm;Low reading of extra sensor 1, alarm
d111;1;;HighExtraSensor2;Høy verdi ekstra føler 2, alarm;High reading of extra sensor 2, alarm
d112;1;;LowExtraSensor2;Lav verdi ekstra føler 2, alarm;Low reading of extra sensor 2, alarm
d113;1;;HighExtraSensor3;Høy verdi ekstra føler 3, alarm;High reading of extra sensor 3, alarm
d114;1;;LowExtraSensor3;Lav verdi ekstra føler 3, alarm;Low reading of extra sensor 3, alarm
d115;1;;HighExtraSensor4;Høy verdi ekstra føler 4, alarm;High reading of extra sensor 4, alarm
d116;1;;LowExtraSensor4;Lav verdi ekstra føler 4, alarm;Low reading of extra sensor 4, alarm
d117;1;;HighExtraSensor5;Høy verdi ekstra føler 5, alarm;High reading of extra sensor 5, alarm
d118;1;;LowExtraSensor5;Lav verdi ekstra føler 5, alarm;Low reading of extra sensor 5, alarm
d119;1;;Hightempsel_sensor1;Høy verdi valgt føler 1, alarm;High reading of chosen sensor 1, alarm
d120;1;;Lowtempsel_sensor1;Lav verdi valgt føler 1, alarm;Low reading of chosen sensor 1, alarm
d121;1;;Hightempsel_sensor2;Høy verdi valgt føler 2, alarm;High reading of chosen sensor 2, alarm
d122;1;;Lowtempsel_sensor2;Lav verdi valgt føler 2, alarm;Low reading of chosen sensor 2, alarm
d123;1;;ManCont_airunit;Aggregatet i manuell;Unit in manual
d124;1;;ManCont_supplyair;Tilluftsregulering i manuell;Supply air control in manual
d125;1;;ManCont_SAF;Tilluftsvifta i manuell;Supply fan in manual
d126;1;;ManCont_EAF;Avtrekksvifta i manuell;Extract fan in manual
d127;1;;ManCont_heater;Varme i manuell;Heating in manual
d128;1;;ManCont_exchanger;Gjenvinner i manuell;Recovery in manual
d129;1;;ManCont_cooler;Kjøling i manuell;Cooling in manual
d130;1;;ManCont_damper;Spjeld i manuell;Damper in manual
d131;1;;ManCont_heaterpump;Pumpe varme i manuell;Heating pump in manual
d132;1;;ManCont_exchangerpump;Pumpe gjenvinner i manuell;Recovery pump in manual
d133;1;;ManCont_coolerpump;Pumpe kjøling i manuell;Cooling pump in manual
d134;1;;ManCont_recirculationairdamper;Omluftsspjeld i manuell;Recirculation damper in manual
d135;1;;ManCont_freshairdamper;Uteluftsspjeld i manuell;Outdoor damper in manual
d136;1;;ManCont_exhaustairdamper;Avkastspjeld i manuell;Exhaust damper in manual
d137;1;;ManCont_firedamper;Brannspjeld i manuell;Fire damper in manual
d138;1;;ManCont_seq_1;Sekvens A i manuell;Sequence A in manual
d139;1;;ManCont_seq_2;Sekvens B i manuell;Sequence B in manual
d140;1;;ManCont_seq_3;Sekvens C i manuell;Sequence C in manual
d141;1;;ManCont_seq_4;Sekvens D i manuell;Sequence D in manual
d142;1;;ManCont_seq_5;Sekvens E i manuell;Sequence E in manual
d143;1;;ManCont_seq_6;Sekvens F i manuell;Sequence F in manual
d144;1;;ManCont_seq_7;Sekvens G i manuell;Sequence G in manual
d145;1;;ManCont_seq_8;Sekvens H i manuell;Sequence H in manual
d146;1;;ManCont_seq_9;Sekvens I i manuell;Sequence I in manual
d147;1;;ManCont_seq_10;Sekvens J i manuell;Sequence J in manual
d148;1;;OutputinManCont_;Utgang i manuell;Output in manual
d149;1;;InputinManCont_;Inngang i manuell;Input in manual
d150;1;;ManCont_extracont_ler;Ekstra regulator i manuell;Extra controller in manual
d151;1;;ManCont_motorcont_1;Ekstra viftemotor 1 i manuell;Extra fan motor 1 in manual
d152;1;;ManCont_motorcont_2;Ekstra viftemotor 2 i manuell;Extra fan motor 2 in manual
d153;1;;ManCont_pretreatment;Forbehandling i manuell;Pretreatment in manual
d154;1;;SensErr_OutdoorTemp;Feil på uteføler;Outdoor sensor fault
d155;1;;SensErr_IntakeTemp;Feil på inntaksføler;Intake sensor fault
d156;1;;SensErr_SupplyTemp;Feil på tilluftsføler;Supply sensor fault
d157;1;;SensErr_ExhaustTemp;Feil på avkastføler;Exhaust sensor fault
d158;1;;SensErr_ExtractTemp;Feil på avtrekksføler;Extract sensor fault
d159;1;;SensErr_RoomTemp1;Feil på romføler 1;Room sensor 1 fault
d160;1;;SensErr_RoomTemp2;Feil på romføler 2;Room sensor 2 fault
d161;1;;SensErr_RoomTemp3;Feil på romføler 3;Room sensor 3 fault
d162;1;;SensErr_RoomTemp4;Feil på romføler 4;Room sensor 4 fault
d163;1;;SensErr_SAFPressure;Feil på trykkføler tilluft;Supply pressure sensor fault
d164;1;;SensErr_EAFPressure;Feil på trykkføler avtrekk;Extract pressure sensor fault
d165;1;;SensErr_SAFFlow;Feil på mengdemåler tilluft;Supply flow sensor fault
d166;1;;SensErr_EAFFlow;Feil på mengdemåler avtrekk;Extract flow sensor fault
d167;1;;SensErr_ExchFlow;Feil på mengdemåler gjenvinner;Recovery flow sensor fault
d168;1;;SensErr_ExchPressure;Feil på trykkføler gjenvinner;Recovery pressure sensor fault
d169;1;;SensErr_DeIcingTemp;Feil på føler for avriming;Defrost sensor fault
d170;1;;SensErr_FrostprotTemp1;Feil på føler i varmebatteri;Heating coil sensor fault
d171;1;;SensErr_FrostprotTemp2;Feil på føler i varmebatteri 2;Heating coil sensor 2 fault
d172;1;;SensErr_FrostprotTemp3;Feil på føler i varmebatteri 3;Heating coil sensor 3 fault
d173;1;;SensErr_CO2;Feil på CO2-føler;CO2 sensor fault
d174;1;;SensErr_HumidityRoom;Feil på fuktføler avtrekk;Extract humidity sensor fault
d175;1;;SensErr_HumidityDuct;Feil på fuktføler tilluft;Supply humidity sensor fault
d176;1;;SensErr_ExtraController;Feil på føler ekstra regulator;Extra controller sensor fault
d177;1;;SensErr_ExtSAF;Feil på eksternt signal tilluftsvifte;External supply fan signal fault
d178;1;;SensErr_ExtEAF;Feil på eksternt signal avtrekksvifte;External extract fan signal fault
d179;1;;SensErr_HumidityOutdoor;Feil på fuktføler ute;Outdoor humidity sensor fault
d180;1;;SensErr_ExtraSensor1;Feil på ekstra føler 1;Extra sensor 1 fault
d181;1;;SensErr_ExtraSensor2;Feil på ekstra føler 2;Extra sensor 2 fault
d182;1;;SensErr_ExtraSensor3;Feil på ekstra føler 3;Extra sensor 3 fault
d183;1;;SensErr_ExtraSensor4;Feil på ekstra føler 4;Extra sensor 4 fault
d184;1;;SensErr_ExtraSensor5;Feil på ekstra føler 5;Extra sensor 5 fault
d185;1;;SensErr_ExtSupplySetP;Feil på eksternt settpunkt temperatur;External temperature setpoint fault
d186;1;;SensErr_ExtFlowSetP;Feil på eksternt settpunkt luftmengde;External flow setpoint fault
d187;1;;SensErr_FilterGuard1;Feil på trykkføler tilluftsfilter;Supply filter sensor fault
d188;1;;SensErr_FilterGuard2;Feil på trykkføler avtrekksfilter;Extract filter sensor fault
d189;1;;SensErr_EfficiencyTemp;Feil på føler etter gjenvinner;After-recovery sensor fault
d190;1;;CommErrorDevice;Feil, ingen kontakt med tilkoblet utstyr;Fault, no contact with a connected device
d191;1;;MalfunctionExtraController;Feil på ekstra regulator;Extra controller fault
d192;1;;InternalError;Intern feil i styringen;Internal controller fault
d193;1;;SmokeDetectorService;Røykdetektoren trenger service, alarm;The smoke detector needs service, alarm
d194;1;;SmokeDetectorError;Feil på røykdetektor;Smoke detector fault
d195;1;;MalfunctionPreheater;Feil på forvarme;Preheater fault
d197;1;;LeakageHeaterValve;Varmeventilen lekker, alarm;The heating valve leaks, alarm
d198;1;;SensErr_PreHeatTemp;Feil på føler etter forvarme;After-preheat sensor fault
d321;1;;DO_SeqPumpY1;Start pumpe varme;Heating pump start
d322;1;;DO_SeqPumpY2;Start pumpe gjenvinner;Recovery pump start
d323;1;;DO_SeqPumpY3;Start pumpe kjøling;Cooling pump start
d331;1;;DO_SAFStart;Start tilluftsvifte;Supply fan start
d332;1;;DO_EAFStart;Start avtrekksvifte;Extract fan start
d372;1;;DeIcingActive;Avriming pågår;Defrosting
h565;1;;AirUnitAutoMode;Vender aggregat (2 er auto);Unit switch (2 is auto)
h585;1;;VentControl;Temperaturregulering;Temperature control
h588;.1;°C;SupplySetpoint;Settpunkt tilluft;Supply setpoint
h590;.1;°C;SupplySetpointMax;Høyeste tilluftstemperatur;Highest supply temperature
h591;.1;°C;SupplySetpointMin;Laveste tilluftstemperatur;Lowest supply temperature
h602;.1;°C;Curve1_Y1;Kurve, settpunkt punkt 1;Curve, setpoint point 1
h603;.1;°C;Curve1_Y2;Kurve, settpunkt punkt 2;Curve, setpoint point 2
h604;.1;°C;Curve1_Y3;Kurve, settpunkt punkt 3;Curve, setpoint point 3
h605;.1;°C;Curve1_Y4;Kurve, settpunkt punkt 4;Curve, setpoint point 4
h606;.1;°C;Curve1_Y5;Kurve, settpunkt punkt 5;Curve, setpoint point 5
h607;.1;°C;Curve1_Y6;Kurve, settpunkt punkt 6;Curve, setpoint point 6
h608;.1;°C;Curve1_Y7;Kurve, settpunkt punkt 7;Curve, setpoint point 7
h609;.1;°C;Curve1_Y8;Kurve, settpunkt punkt 8;Curve, setpoint point 8
h612;.1;Pa;SAFLowSpeedPressure;Trykk tilluft, lav hastighet;Supply pressure, low speed
h613;.1;Pa;SAFNormalSpeedPressure;Trykk tilluft, normal hastighet;Supply pressure, normal speed
h614;.1;Pa;SAFHighSpeedPressure;Trykk tilluft, høy hastighet;Supply pressure, high speed
h615;.1;Pa;EAFLowSpeedPressure;Trykk avtrekk, lav hastighet;Extract pressure, low speed
h616;.1;Pa;EAFNormalSpeedPressure;Trykk avtrekk, normal hastighet;Extract pressure, normal speed
h617;.1;Pa;EAFHighSpeedPressure;Trykk avtrekk, høy hastighet;Extract pressure, high speed
h618;1;;SAFLowspeedAirFlow;Luftmengde tilluft, lav hastighet;Supply air flow, low speed
h619;1;;SAFNormalspeedAirFlow;Luftmengde tilluft, normal hastighet;Supply air flow, normal speed
h620;1;;SAFHighspeedAirFlow;Luftmengde tilluft, høy hastighet;Supply air flow, high speed
h621;1;;EAFLowspeedAirFlow;Luftmengde avtrekk, lav hastighet;Extract air flow, low speed
h622;1;;EAFNormalspeedAirFlow;Luftmengde avtrekk, normal hastighet;Extract air flow, normal speed
h623;1;;EAFHighspeedAirFlow;Luftmengde avtrekk, høy hastighet;Extract air flow, high speed
h746;.1;ppm;CO2Setpoint;Settpunkt CO2;CO2 setpoint
h765;.1;°C;RoomSetP;Settpunkt rom;Room setpoint
"""

_CORRIGO5 = """
i292;.1;°C;AI_IntakeAirTemp;Inntakstemperatur;Intake air temperature
i293;.1;°C;AI_SupplyAirTemp;Tilluftstemperatur;Supply air temperature
i294;.1;°C;AI_ExhaustAirTemp;Avkasttemperatur;Exhaust air temperature
i295;.1;°C;AI_ExtractAirTemp;Avtrekkstemperatur;Extract air temperature
i312;.1;Pa;AI_SAFPressure;Kanaltrykk tilluft;Supply duct pressure
i313;.1;Pa;AI_EAFPressure;Kanaltrykk avtrekk;Extract duct pressure
i314;1;;AI_SAFFlow;Luftmengde tilluft;Supply air flow
i315;1;;AI_EAFFlow;Luftmengde avtrekk;Extract air flow
i319;.1;°C;AI_FrostprotTemp1;Returtemperatur varmebatteri;Heating coil return temperature
i322;1;ppm;AI_CO2;CO2;CO2
i323;.1;%RH;AI_HumidityRoom;Fukt avtrekk;Extract humidity
i324;.1;%RH;AI_HumidityDuct;Fukt tilluft;Supply humidity
i364;.1;%;AO_SeqY1;Pådrag varme, sekvens A;Heating output, sequence A
i365;.1;%;AO_SeqY2;Pådrag gjenvinner, sekvens B;Recovery output, sequence B
i366;.1;%;AO_SeqY3;Pådrag kjøling, sekvens C;Cooling output, sequence C
i376;.1;%;AO_SAF;Pådrag tilluftsvifte;Supply fan output
i377;.1;%;AO_EAF;Pådrag avtrekksvifte;Extract fan output
i378;.1;%;AO_Humidity;Pådrag fukt;Humidity output
i429;1;;UnitMode;Driftsmodus (0 stopp, 3 normal, 8 frikjøling, 10 brann, 13 avriming);Run mode (0 stop, 3 normal, 8 free cooling, 10 fire, 13 defrost)
i430;1;;UnitModeControl;Hva som styrer driften nå;What is controlling it now
i431;1;;ActiveSeqType;Regulerer nå (0 varme, 1 kjøling);Controls now (0 heating, 1 cooling)
i461;1;;AlarmACount;Antall A-alarmer;Number of A alarms
i461;1;0/1;SumAlarmA;A-alarm;A alarm
i462;1;;AlarmBCount;Antall B-alarmer;Number of B alarms
i462;1;0/1;SumAlarmB;B-alarm;B alarm
i463;1;;AlarmCCount;Antall C-alarmer;Number of C alarms
i463;1;0/1;SumAlarmC;C-alarm;C alarm
i466;.1;°C;SupplyPID_SetP;Settpunkt tilluftstemperatur nå;Supply temperature setpoint now
h812;.1;°C;SupplySetpoint;Settpunkt tilluft;Supply setpoint
h813;.1;°C;ExtractSetpoint;Settpunkt avtrekk;Extract setpoint
h837;1;Pa;SAFNormalSpeedPressure;Trykk tilluft;Supply pressure
h840;1;Pa;EAFNormalSpeedPressure;Trykk avtrekk;Extract pressure
h843;1;;SAFNormalspeedAirFlow;Luftmengde tilluft;Supply air flow setting
h846;1;;EAFNormalspeedAirFlow;Luftmengde avtrekk;Extract air flow setting
h849;.1;%;SAFNormalspeedOutput;Hastighet tilluftsvifte;Supply fan speed
h852;.1;%;EAFNormalspeedOutput;Hastighet avtrekksvifte;Extract fan speed
"""

_OJ = """
i1;1;;DriftMode;Driftsmodus;Run mode
i3;1;Pa;SupDuctPa;Kanaltrykk tilluft;Supply duct pressure
i4;1;Pa;SupDuctPaRgSet;Settpunkt kanaltrykk tilluft;Supply duct pressure setpoint
i5;1;Pa;ExtDuctPa;Kanaltrykk avtrekk;Extract duct pressure
i6;1;Pa;ExtDuctPaRgSet;Settpunkt kanaltrykk avtrekk;Extract duct pressure setpoint
i7;1;;SupFlow;Luftmengde tilluft;Supply air flow
i8;1;;SupFlowRegSet;Settpunkt luftmengde tilluft;Supply air flow setpoint
i9;1;;ExtFlow;Luftmengde avtrekk;Extract air flow
i10;1;;ExtFlowRegSet;Settpunkt luftmengde avtrekk;Extract air flow setpoint
i11;1;ppm;CO2_ppmMeas;CO2;CO2
i20;.01;°C;SupTemp;Tilluftstemperatur;Supply air temperature
i21;.01;°C;SupTempRegSet;Settpunkt tilluftstemperatur nå;Supply temperature setpoint now
i22;.01;°C;ExtTemp;Avtrekkstemperatur;Extract air temperature
i23;.01;°C;ExtTempRegSet;Settpunkt avtrekkstemperatur nå;Extract temperature setpoint now
i24;.01;°C;OutDoorTemp;Utetemperatur;Outdoor temperature
i25;.01;°C;RoomTemp;Romtemperatur;Room temperature
i26;.01;°C;ExhaustTemp;Avkasttemperatur;Exhaust air temperature
i29;.01;°C;BattEXC_Temp;Vanntemperatur batterigjenvinner;Coil recovery water temperature
i30;.01;°C;HW1BattTemp;Returtemperatur varmebatteri;Heating coil return temperature
i31;1;Pa;SupFiltPaAvr;Trykkfall tilluftsfilter;Supply filter pressure drop
i32;1;Pa;ExtFiltPaAvr;Trykkfall avtrekksfilter;Extract filter pressure drop
i34;.01;%;SupMotorSet;Pådrag tilluftsvifte;Supply fan output
i36;.01;%;ExtMotorSet;Pådrag avtrekksvifte;Extract fan output
i40;.01;°C;EfficiencyTemp;Temperatur etter gjenvinner;Temperature after recovery
i42;.01;%;EXCActualEff;Virkningsgrad gjenvinner;Recovery efficiency
i47;1;Pa;ExtFilt2PaAvr;Trykkfall avtrekksfilter 2;Extract filter 2 pressure drop
i49;1;Pa;SupFilt2PaAvr;Trykkfall tilluftsfilter 2;Supply filter 2 pressure drop
i51;.01;°C;SWTC_ActSetOfs;Utekompensering nå;Outdoor compensation now
i53;.01;%;HeatEXCPower;Pådrag gjenvinner;Recovery output
i54;.01;%;HeatPower;Pådrag varme;Heating output
i55;.01;%;CoolPower;Pådrag kjøling;Cooling output
i56;.01;%;CoolActPower;Kjøling nå;Cooling now
i66;.01;%;Heat2Power;Pådrag ettervarme;Reheat output
i78;1;J/m³;SupSFP;SFP tilluft;Supply SFP
i88;1;J/m³;ExtSFP;SFP avtrekk;Extract SFP
i90;1;;EXC_Type;Motor på roterende gjenvinner (0 ingen);Motor of the rotary recovery (0 none)
i102;.01;°C;PHWMTemp;Vanntemperatur forvarme;Preheat water temperature
i103;.01;%;PH_HeatPower;Pådrag forvarme;Preheat output
i120;1;;Alr_Released00;Alarm 1;Alarm 1
i121;1;;Alr_Released01;Alarm 2;Alarm 2
i122;1;;Alr_Released02;Alarm 3;Alarm 3
i140;.01;;MasterSW_Ver;Programversjon;Program version
i150;.01;°C;HW2BattTemp;Returtemperatur ettervarmebatteri;Reheat coil return temperature
i170;.01;%RH;Humid_ActRHSup;Fukt tilluft;Supply humidity
i171;.01;%RH;Humid_ActRHExt;Fukt avtrekk;Extract humidity
d1;1;;Operation;I drift;Running
d13;1;;SWTC_WintComp;Vinterkompensering;Winter compensation
d14;1;;SWTC_SumComp;Sommerkompensering;Summer compensation
d31;1;;Heat_RE1;Varmerelé 1;Heating relay 1
d32;1;;Cool_RE1;Kjølerelé 1;Cooling relay 1
d33;1;;BattEXC_PumpRE;Pumpe batterigjenvinner;Coil recovery pump
d34;1;;AlrActive;Samlealarm;Common alarm
d37;1;;Alr_FireSignal;Brannalarm;Fire alarm
d38;1;;Alr_SmokeSig;Røykalarm;Smoke alarm
d41;1;;FiltSupAlarm;Filtervakt tilluft;Supply filter guard
d42;1;;FiltExtAlarm;Filtervakt avtrekk;Extract filter guard
d48;1;;FiltSup2Alarm;Filtervakt tilluft 2;Supply filter 2 guard
d49;1;;FiltExt2Alarm;Filtervakt avtrekk 2;Extract filter 2 guard
d50;1;;SupTempSensErr;Feil på tilluftsføler;Supply sensor fault
d51;1;;ExtTempSensErr;Feil på avtrekksføler;Extract sensor fault
d52;1;;OutDoorSensErr;Feil på uteføler;Outdoor sensor fault
d55;1;;HW1SensErr;Feil på føler i varmebatteri;Heating coil sensor fault
d57;1;;HW1FrostAlr;Frostalarm varmebatteri;Heating coil frost alarm
d60;1;;Cool_SumAlarm;Samlealarm kjøling;Cooling common alarm
d70;1;;SupMotorON;Tilluftsvifte går;Supply fan runs
d71;1;;SupMotorAlarm;Alarm tilluftsvifte;Supply fan alarm
d80;1;;ExtMotorON;Avtrekksvifte går;Extract fan runs
d302;1;;ExtMotorAlarm;Alarm avtrekksvifte;Extract fan alarm
d90;1;;EXC_ON;Rotor går;Wheel turns
d93;1;;EXC_RotAlarm;Alarm rotasjonsvakt rotor;Wheel rotation alarm
d118;1;;AlrEXCEffToLow;Lav virkningsgrad, alarm;Low efficiency, alarm
d240;1;;StatInleRel;Uteluftsspjeld åpnes;Outdoor damper opens
h1;1;;ManDriftMode;Vender (0 auto, 1 stopp, 2 lav, 3 høy, 6 middels);Switch (0 auto, 1 stop, 2 low, 3 high, 6 medium)
h2;1;;MtrRegMode;Regulering vifter (0 trykk, 1 mengde);Fan control (0 pressure, 1 flow)
h3;1;Pa;SupDuctPaLoSet;Trykk tilluft, lav hastighet;Supply pressure, low speed
h4;1;Pa;SupDuctPaHiSet;Trykk tilluft, høy hastighet;Supply pressure, high speed
h7;1;Pa;ExtDuctPaLoSet;Trykk avtrekk, lav hastighet;Extract pressure, low speed
h8;1;Pa;ExtDuctPaHiSet;Trykk avtrekk, høy hastighet;Extract pressure, high speed
h11;1;;SupLoSpeedSet;Luftmengde tilluft, lav hastighet;Supply air flow, low speed
h12;1;;SupHiSpeedSet;Luftmengde tilluft, høy hastighet;Supply air flow, high speed
h14;1;;ExtLoSpeedSet;Luftmengde avtrekk, lav hastighet;Extract air flow, low speed
h15;1;;ExtHiSpeedSet;Luftmengde avtrekk, høy hastighet;Extract air flow, high speed
h148;1;;TempRegMode;Temperaturregulering (0 tilluft, 1 avtrekk, 2 rom, 3 differanse);Temperature control (0 supply, 1 extract, 2 room, 3 difference)
h149;.01;°C;TempRegSet;Settpunkt temperatur;Temperature setpoint
h150;.01;°C;SupTempMinSet;Laveste tilluftstemperatur;Lowest supply temperature
h151;.01;°C;SupTempMaxSet;Høyeste tilluftstemperatur;Highest supply temperature
h175;.01;°C;SWTC_WintX1;Vinterkompensering, laveste utetemperatur;Winter compensation, lowest outdoor temperature
h176;.01;°C;SWTC_WintX2;Vinterkompensering, høyeste utetemperatur;Winter compensation, highest outdoor temperature
h177;.01;°C;SWTC_SumX1;Sommerkompensering, laveste utetemperatur;Summer compensation, lowest outdoor temperature
h178;.01;°C;SWTC_SumX2;Sommerkompensering, høyeste utetemperatur;Summer compensation, highest outdoor temperature
"""

_KOMF5 = """
h1;1;0/1;Unit On/Off;På eller av;On or off
h100;1;;Mode selection;Valgt modus (1 og 2 komfort, 3 og 4 økonomi, 5 spesial, 6 program);Chosen mode (1 and 2 comfort, 3 and 4 economy, 5 special, 6 program)
L101;1;;Comfort1 Supply Flow;Komfort 1, luftmengde tilluft;Comfort 1, supply air flow
L103;1;;Comfort1 Extract Flow;Komfort 1, luftmengde avtrekk;Comfort 1, extract air flow
h105;.1;°C;Comfort1 Setpoint;Komfort 1, temperatur;Comfort 1, temperature
L106;1;;Comfort2 Supply Flow;Komfort 2, luftmengde tilluft;Comfort 2, supply air flow
L108;1;;Comfort2 Extract Flow;Komfort 2, luftmengde avtrekk;Comfort 2, extract air flow
h110;.1;°C;Comfort2 Setpoint;Komfort 2, temperatur;Comfort 2, temperature
L111;1;;Economy1 Supply Flow;Økonomi 1, luftmengde tilluft;Economy 1, supply air flow
L113;1;;Economy1 Extract Flow;Økonomi 1, luftmengde avtrekk;Economy 1, extract air flow
h115;.1;°C;Economy1 Setpoint;Økonomi 1, temperatur;Economy 1, temperature
L116;1;;Economy2 Supply Flow;Økonomi 2, luftmengde tilluft;Economy 2, supply air flow
L118;1;;Economy2 Extract Flow;Økonomi 2, luftmengde avtrekk;Economy 2, extract air flow
h120;.1;°C;Economy2 Setpoint;Økonomi 2, temperatur;Economy 2, temperature
h127;1;;Flow Control Mode;Regulering vifter (0 mengde, 1 trykk, 2 behov);Fan control (0 flow, 1 pressure, 2 demand)
h128;1;;Temp Control Mode;Temperaturregulering (0 tilluft, 1 avtrekk, 2 rom);Temperature control (0 supply, 1 extract, 2 room)
h501;1;;AQC Setpoint 1;Luftkvalitet, settpunkt 1;Air quality, setpoint 1
h502;1;;AQC Mode 1;Luftkvalitet, modus 1;Air quality, mode 1
h503;1;;AQC Setpoint 2;Luftkvalitet, settpunkt 2;Air quality, setpoint 2
h504;1;;AQC Mode 2;Luftkvalitet, modus 2;Air quality, mode 2
h1000;1;;Active alarms;Antall aktive alarmer;Number of active alarms
h1001;1;kode c5;Active alarm 1;Alarm 1;Alarm 1
h1002;1;kode c5;Active alarm 2;Alarm 2;Alarm 2
h1003;1;kode c5;Active alarm 3;Alarm 3;Alarm 3
h2000;1;;Status;Tilstand (0 stoppet, 1 klar, 2 i drift);State (0 stopped, 1 enabled, 2 running)
h2001;1;;Current mode;Driftsmodus (0 hvile, 1 komfort 1, 2 komfort 2, 3 økonomi 1, 4 økonomi 2, 5 spesial);Run mode (0 standby, 1 comfort 1, 2 comfort 2, 3 economy 1, 4 economy 2, 5 special)
L2002;1;;Supply air flow;Luftmengde tilluft;Supply air flow
L2004;1;;Extract air flow;Luftmengde avtrekk;Extract air flow
h2006;.1;°C;Supply air temperature;Tilluftstemperatur;Supply air temperature
h2007;.1;°C;Extract air temperature;Avtrekkstemperatur;Extract air temperature
h2008;.1;°C;Outdoor air temperature;Utetemperatur;Outdoor temperature
h2009;.1;°C;Exhaust air temperature;Avkasttemperatur;Exhaust air temperature
h2010;.1;°C;Water temperature;Returtemperatur varmebatteri;Heating coil return temperature
h2011;1;Pa;Supply air pressure;Kanaltrykk tilluft;Supply duct pressure
h2012;1;Pa;Extract air pressure;Kanaltrykk avtrekk;Extract duct pressure
h2014;1;;Air quality;Luftkvalitet;Air quality
h2015;.1;%RH;Supply air humidity;Fukt tilluft;Supply humidity
h2016;.1;%;Water heater level;Pådrag varmeventil;Heating valve output
h2017;.1;%;Water cooler level;Pådrag kjøleventil;Cooling valve output
h2018;.1;%;Humidifier level;Pådrag befukter;Humidifier output
h2019;.1;%;Heat exchanger level;Pådrag gjenvinner;Recovery output
h2020;.1;%;Recirculation level;Omluft;Recirculation
h2021;.1;%;Supply fan level;Pådrag tilluftsvifte;Supply fan output
h2022;.1;%;Exhaust fan level;Pådrag avtrekksvifte;Extract fan output
h2023;.1;%;Outdoor air damper level;Uteluftsspjeld;Outdoor damper
h2024;.1;%;Exhaust air damper level;Avkastspjeld;Exhaust damper
h2025;.1;%;El. Heater level;Pådrag elbatteri;Electric coil output
h2026;.1;%;Heat pump level;Varmepumpe;Heat pump
h2027;.1;%;DX level;DX-kjøling;DX cooling
h2032;.1;°C;Extract temperature setpoint;Settpunkt avtrekkstemperatur nå;Extract temperature setpoint now
h2033;.1;°C;Supply temperature setpoint;Settpunkt tilluftstemperatur nå;Supply temperature setpoint now
L2036;1;;Supply air flow setpoint;Settpunkt luftmengde tilluft nå;Supply air flow setpoint now
L2038;1;;Extract air flow setpoint;Settpunkt luftmengde avtrekk nå;Extract air flow setpoint now
h2201;1;%;Heat Exchanger Thermal Efficiency;Virkningsgrad gjenvinner;Recovery efficiency
h2205;.01;kW/m³/s;Supply SFP;SFP tilluft;Supply SFP
h2206;.01;kW/m³/s;Exhaust SFP;SFP avtrekk;Extract SFP
h2207;1;%;Outdoor air filter impurity;Tilluftsfilter, hvor skittent;Supply filter, how dirty
h2208;1;%;Extract air filter impurity;Avtrekksfilter, hvor skittent;Extract filter, how dirty
"""

_KOMF6 = """
h1;1;0/1;Unit On/Off;På eller av;On or off
h5;1;;Current mode;Driftsmodus (0 hvile, 1 borte, 2 normal, 3 intensiv, 4 boost, 5 kjøkken, 6 peis, 7 overstyrt, 8 ferie, 9 luftkvalitet, 10 av);Run mode (0 standby, 1 away, 2 normal, 3 intensive, 4 boost, 5 kitchen, 6 fireplace, 7 override, 8 holiday, 9 air quality, 10 off)
h11;1;;Temp Control Mode;Temperaturregulering (0 tilluft, 1 avtrekk, 2 rom, 3 balanse);Temperature control (0 supply, 1 extract, 2 room, 3 balance)
h12;1;;Flow Control Mode;Regulering vifter (0 mengde, 1 trykk, 2 direkte);Fan control (0 flow, 1 pressure, 2 direct)
h110;.1;°C;Normal Setpoint;Normal, temperatur;Normal, temperature
h600;1;;Active alarms;Antall aktive alarmer;Number of active alarms
h601;1;kode c6;Active alarm 1;Alarm 1;Alarm 1
h602;1;kode c6;Active alarm 2;Alarm 2;Alarm 2
h902;.1;°C;Supply air temperature;Tilluftstemperatur;Supply air temperature
h903;.1;°C;Extract air temperature;Avtrekkstemperatur;Extract air temperature
h904;.1;°C;Outdoor air temperature;Utetemperatur;Outdoor temperature
h905;.1;°C;Water temperature;Returtemperatur varmebatteri;Heating coil return temperature
L906;1;;Supply air flow;Luftmengde tilluft;Supply air flow
L908;1;;Extract air flow;Luftmengde avtrekk;Extract air flow
h910;.1;%;Supply fan level;Pådrag tilluftsvifte;Supply fan output
h911;.1;%;Exhaust fan level;Pådrag avtrekksvifte;Extract fan output
h912;.1;%;Heat exchanger level;Pådrag gjenvinner;Recovery output
h913;.1;%;El. Heater level;Pådrag elbatteri;Electric coil output
h914;.1;%;Water heater level;Pådrag varmeventil;Heating valve output
h915;.1;%;Water cooler level;Pådrag kjøleventil;Cooling valve output
h916;.1;%;DX level;DX-kjøling;DX cooling
h917;1;%;Filter impurity;Filter, hvor skittent;Filter, how dirty
h918;1;%;Outdoor air damper level;Spjeld;Dampers
h919;1;Pa;Supply air pressure;Kanaltrykk tilluft;Supply duct pressure
h920;1;Pa;Extract air pressure;Kanaltrykk avtrekk;Extract duct pressure
h921;1;W;Power consumption;Strømforbruk;Power use
h924;1;%;Heat Exchanger Thermal Efficiency;Virkningsgrad gjenvinner;Recovery efficiency
h952;1;;Air quality;Luftkvalitet;Air quality
h946;.1;°C;Panel temperature;Temperatur i betjeningspanelet;Temperature in the panel
"""

_FLEXIT = """
i9;1;h;FilterTimer;Driftstid filter;Filter run time
i10;.1;°C;SupplyAirTemp;Tilluftstemperatur;Supply air temperature
i11;.1;°C;ExtractAirTemp;Avtrekkstemperatur;Extract air temperature
i12;.1;°C;OutdoorAirTemp;Utetemperatur;Outdoor temperature
i13;.1;°C;ReturnWaterTemp;Returtemperatur varmebatteri;Heating coil return temperature
i14;1;%;Cooling;Pådrag kjøling;Cooling output
i15;1;%;HeatExchanger;Pådrag gjenvinner;Recovery output
i16;1;%;Heating;Pådrag varme;Heating output
i17;1;;RegulationFanSpeed;Viftetrinn nå;Fan step now
i18;1;h;OperTime;Driftstid;Run time
i20;1;0/1;SupplyAirAlarm;Feil på tilluftsføler;Supply sensor fault
i21;1;0/1;ExtractAirAlarm;Feil på avtrekksføler;Extract sensor fault
i22;1;0/1;OutsideAirAlarm;Feil på uteføler;Outdoor sensor fault
i23;1;0/1;ReturnWaterAlarm;Feil på føler i varmebatteri;Heating coil sensor fault
i24;1;0/1;FireThermostatAlarm;Branntermostat utløst, alarm;Fire thermostat tripped, alarm
i25;1;0/1;FireSmokeAlarm;Brann- eller røykalarm;Fire or smoke alarm
i26;1;0/1;FreezeProtectionAlarm;Frostalarm varmebatteri;Heating coil frost alarm
i27;1;0/1;RotorAlarm;Alarm rotor;Wheel alarm
i28;1;0/1;ReplaceFilterAlarm;Filtervakt, bytt filter;Filter guard, change filter
i29;1;0/1;HeatingBatteryActive;Varmebatteri i bruk;Heating coil in use
i48;.1;°C;ActualSetAirTemperature;Settpunkt temperatur nå;Temperature setpoint now
i49;1;;ActualSetAirSpeed;Valgt viftetrinn;Chosen fan step
h1;1;%;SupplyAirSpeed1;Tilluft trinn 1;Supply step 1
h2;1;%;SupplyAirSpeed2;Tilluft trinn 2;Supply step 2
h3;1;%;SupplyAirSpeed3;Tilluft trinn 3;Supply step 3
h5;1;%;ExtractAirSpeed1;Avtrekk trinn 1;Extract step 1
h6;1;%;ExtractAirSpeed2;Avtrekk trinn 2;Extract step 2
h7;1;%;ExtractAirSpeed3;Avtrekk trinn 3;Extract step 3
h9;.1;°C;SetAirTemperature;Settpunkt temperatur;Temperature setpoint
h10;.1;°C;SupplyAirMinTemp;Laveste tilluftstemperatur;Lowest supply temperature
h11;.1;°C;SupplyAirMaxTemp;Høyeste tilluftstemperatur;Highest supply temperature
h15;1;;AirRegulationType;Regulering (0 tilluft, 1 avtrekk);Control (0 supply, 1 extract)
h17;1;0/1;ForcedVentilation;Forsert ventilasjon;Forced ventilation
h18;1;;SetAirSpeed;Settpunkt viftetrinn;Fan step setting
"""

_SAVE = """
i1161;1;;REG_USERMODE_MODE;Modus nå (0 auto, 1 manuell, 2 fullt hus, 3 forsert, 5 borte, 6 ferie);Mode now (0 auto, 1 manual, 2 crowded, 3 refresh, 5 away, 6 holiday)
h2001;.1;°C;REG_TC_SP;Settpunkt temperatur;Temperature setpoint
i2054;.1;°C;REG_TC_SP_SATC;Settpunkt tilluftstemperatur nå;Supply temperature setpoint now
i2055;1;%;REG_SATC_HEAT_DEMAND;Varmebehov;Heat demand
h12101;.1;°C;REG_SENSOR_FPT;Returtemperatur varmebatteri;Heating coil return temperature
h12102;.1;°C;REG_SENSOR_OAT;Utetemperatur;Outdoor temperature
h12103;.1;°C;REG_SENSOR_SAT;Tilluftstemperatur;Supply air temperature
h12107;.1;°C;REG_SENSOR_EFT;Temperatur etter gjenvinner;Temperature after recovery
h12108;.1;°C;REG_SENSOR_OHT;Temperatur overopphetingsvakt;Overheating guard temperature
h12544;.1;°C;REG_SENSOR_PDM_EAT_VALUE;Avtrekkstemperatur;Extract air temperature
h12136;1;%RH;REG_SENSOR_RHS_PDM;Fukt avtrekk;Extract humidity
h12115;1;ppm;REG_SENSOR_CO2S;CO2;CO2
i12401;1;rpm;REG_SENSOR_RPM_SAF;Turtall tilluftsvifte;Supply fan speed
i12402;1;rpm;REG_SENSOR_RPM_EAF;Turtall avtrekksvifte;Extract fan speed
i14001;1;%;REG_OUTPUT_SAF;Pådrag tilluftsvifte;Supply fan output
i14002;1;%;REG_OUTPUT_EAF;Pådrag avtrekksvifte;Extract fan output
i14003;1;0/1;REG_OUTPUT_ALARM;Samlealarm;Common alarm
i14101;1;%;REG_OUTPUT_Y1_ANALOG;Pådrag varme;Heating output
i14103;1;%;REG_OUTPUT_Y2_ANALOG;Pådrag gjenvinner;Recovery output
i14201;1;%;REG_OUTPUT_Y3_ANALOG;Pådrag kjøling;Cooling output
i12311;1;0/1;REG_SENSOR_DI_FIRE_ALARM;Brannalarm inn;Fire alarm in
"""

_DAIKIN = """
h1;1;;CtrlSource;Styrt lokalt eller fra SD-anlegget (0 fra SD-anlegget, 1 på maskinen);Controlled locally or by the BMS (0 by the BMS, 1 at the machine)
h2;1;0/1;EnableOutput;Slått på;Switched on
h3;1;0/1;RunEnabled;Har lov til å gå;Allowed to run
h4;1;0/1;UnitLimited;Kapasiteten holdes igjen;Capacity is held back
h6;1;0/1;EvapWFlowState;Vannstrøm gjennom fordamperen;Water flow through the evaporator
h7;1;0/1;CondWFlowState;Vannstrøm gjennom kondensatoren;Water flow through the condenser
h8;1;0/1;UnitOnOff;Termostaten;The thermostat
h9;1;;UnitEnableStp;Av og på fra SD-anlegget (0 av, 1 på, 2 ikke bestemt);On and off from the BMS (0 off, 1 on, 2 not set)
h11;1;;ActMode;Varme eller kjøling nå;Heating or cooling now
h12;.1;°C;ActTempStp;Settpunkt som gjelder;Setpoint in force
h13;.1;%;ActCapacity;Kapasitet nå;Capacity now
h14;.1;%;ActCapacityLim;Kapasitetsgrense som gjelder;Capacity limit in force
h15;1;;UnitStatus;Hva maskinen gjør nå;What the machine does now
h16;.1;°C;EvapEntWTemp;Vann inn på fordamperen;Evaporator water in
h17;.1;°C;EvapLvgWTemp;Vann ut av fordamperen;Evaporator water out
h19;.1;°C;CondEntWTemp;Vann inn på kondensatoren;Condenser water in
h20;.1;°C;CondLvgWTemp;Vann ut av kondensatoren;Condenser water out
h25;1;A;AvgCurrent;Strøm, snitt av fasene;Current, mean of the phases
h26;.1;V;AvgVoltage;Spenning, snitt av fasene;Voltage, mean of the phases
h27;.1;kW;ActPower;Strømforbruk;Power input
h31;1;;AVWarningAlarmCode;Varsel fra maskinen;Warning from the machine
h32;1;;AVProblemAlarmCode;Problem fra maskinen;Problem from the machine
h33;1;;AVFaultAlarmCode;Feil fra maskinen;Fault from the machine
h34;1;;UnitModeSetpointNetwork;Drift bestilt fra SD-anlegget (0 ikke bestemt, 1 is, 2 kjøling, 3 varme);Mode asked for by the BMS (0 not set, 1 ice, 2 cooling, 3 heating)
h35;.1;°C;NetworkCoolTempSetpoint;Settpunkt kjøling fra SD-anlegget;Cooling setpoint from the BMS
h36;.1;°C;NetworkIceTempSetpoint;Settpunkt is fra SD-anlegget;Ice setpoint from the BMS
h37;.1;°C;NetworkHeatTempSetpoint;Settpunkt varme fra SD-anlegget;Heating setpoint from the BMS
h38;.1;%;NetworkCapacityLimitSetpoint;Kapasitetsgrense fra SD-anlegget;Capacity limit from the BMS
h39;.1;kPa;C1CondRefPressure;Kondensatortrykk, krets 1;Condenser pressure, circuit 1
h40;.1;°C;C1CondSatRefTemp;Kondenseringstemperatur, krets 1;Condensing temperature, circuit 1
h41;.1;kPa;C1EvapRefPressure;Fordampertrykk, krets 1;Evaporator pressure, circuit 1
h42;.1;°C;C1EvapSatRefTemp;Fordampingstemperatur, krets 1;Evaporating temperature, circuit 1
h43;.1;kPa;C2CondRefPressure;Kondensatortrykk, krets 2;Condenser pressure, circuit 2
h44;.1;°C;C2CondSatRefTemp;Kondenseringstemperatur, krets 2;Condensing temperature, circuit 2
h45;.1;kPa;C2EvapRefPressure;Fordampertrykk, krets 2;Evaporator pressure, circuit 2
h46;.1;°C;C2EvapSatRefTemp;Fordampingstemperatur, krets 2;Evaporating temperature, circuit 2
h51;1;0/1;C1ShutdownAlm;Krets 1 har stoppet på feil;Circuit 1 has stopped on a fault
h52;1;0/1;C2ShutdownAlm;Krets 2 har stoppet på feil;Circuit 2 has stopped on a fault
h65;.1;°C;C1Comp1SuctTemp;Sugegass, krets 1;Suction gas, circuit 1
h68;.1;°C;C1Comp1DischTemp;Trykkgass, krets 1;Discharge gas, circuit 1
h69;1;%;C1Comp1RLAPercent;Last, kompressor 1 i krets 1;Load, compressor 1 in circuit 1
h70;1;A;C1Comp1Current;Strøm, kompressor 1 i krets 1;Current, compressor 1 in circuit 1
h71;1;V;C1Comp1Voltage;Spenning, kompressor 1 i krets 1;Voltage, compressor 1 in circuit 1
h72;1;kW;C1Comp1Power;Effekt, kompressor 1 i krets 1;Power, compressor 1 in circuit 1
h73;1;;C1Comp1Starts;Antall starter, kompressor 1 i krets 1;Starts, compressor 1 in circuit 1
l74;1;h;C1Comp1Hours;Driftstimer, kompressor 1 i krets 1;Run hours, compressor 1 in circuit 1
h104;.1;°C;C2Comp1SuctTemp;Sugegass, krets 2;Suction gas, circuit 2
h107;.1;°C;C2Comp1DischTemp;Trykkgass, krets 2;Discharge gas, circuit 2
h108;1;%;C2Comp1RLAPercent;Last, kompressor 1 i krets 2;Load, compressor 1 in circuit 2
h109;1;A;C2Comp1Current;Strøm, kompressor 1 i krets 2;Current, compressor 1 in circuit 2
h110;1;V;C2Comp1Voltage;Spenning, kompressor 1 i krets 2;Voltage, compressor 1 in circuit 2
h111;1;kW;C2Comp1Power;Effekt, kompressor 1 i krets 2;Power, compressor 1 in circuit 2
h112;1;;C2Comp1Starts;Antall starter, kompressor 1 i krets 2;Starts, compressor 1 in circuit 2
l113;1;h;C2Comp1Hours;Driftstimer, kompressor 1 i krets 2;Run hours, compressor 1 in circuit 2
l260;.1;kW;ThermCapacity;Avgitt effekt;Thermal power
h264;.01;;EER;Effektfaktor nå;Efficiency now
h265;.01;;integralEER;Effektfaktor over tid;Efficiency over time
l266;.1;MWh;ThermEnergy;Avgitt energi;Thermal energy
l268;.1;MWh;ElectEnergy;Energi brukt;Energy used
l297;1;h;CondPumpRunHrs1;Driftstimer, kondensatorpumpe 1;Run hours, condenser pump 1
h299;1;0/1;CondPumpSta1;Kondensatorpumpe 1;Condenser pump 1
l303;1;h;EvapPumpRunHrs1;Driftstimer, fordamperpumpe 1;Run hours, evaporator pump 1
h305;1;0/1;EvapPumpSta1;Fordamperpumpe 1;Evaporator pump 1
"""

_DAIKIN_CZ = """
h1;1;;CtrlSource;Styrt lokalt eller fra SD-anlegget (0 på maskinen, 1 fra SD-anlegget);Controlled locally or by the BMS (0 at the machine, 1 by the BMS)
h2;1;0/1;EnableOutput;Slått på;Switched on
h4;1;0/1;UnitLimited;Kapasiteten holdes igjen;Capacity is held back
h5;1;0/1;AlarmOutput;Alarm på maskinen;Alarm on the machine
h8;1;0/1;UnitOnOff;Termostaten;The thermostat
h9;1;;UnitEnableStp;Av og på fra SD-anlegget (0 av, 1 på, 2 ikke bestemt);On and off from the BMS (0 off, 1 on, 2 not set)
h11;1;;ActMode;Varme eller kjøling nå;Heating or cooling now
h12;.1;°C;ActTempStp;Settpunkt som gjelder;Setpoint in force
h13;.1;%;ActCapacity;Kapasitet nå;Capacity now
h14;.1;%;ActCapacityLim;Kapasitetsgrense som gjelder;Capacity limit in force
h15;1;;UnitStatus;Hva maskinen gjør nå;What the machine does now
h16;.1;°C;EvapEntWTemp;Vann inn på fordamperen;Evaporator water in
h17;.1;°C;EvapLvgWTemp;Vann ut av fordamperen;Evaporator water out
h21;.1;°C;MSLvgWTemp;Felles vann ut av maskinene som går sammen;Common water out of the machines that run together
h24;.1;°C;OutdoorAirTemp;Utetemperatur;Outdoor temperature
h34;1;;UnitModeSetpointNetwork;Drift bestilt fra SD-anlegget (0 ikke bestemt, 1 is, 2 kjøling, 3 varme);Mode asked for by the BMS (0 not set, 1 ice, 2 cooling, 3 heating)
h35;.1;°C;NetworkCoolTempSetpoint;Settpunkt kjøling fra SD-anlegget;Cooling setpoint from the BMS
h37;.1;°C;NetworkHeatTempSetpoint;Settpunkt varme fra SD-anlegget;Heating setpoint from the BMS
h38;.1;%;NetworkCapacityLimitSetpoint;Kapasitetsgrense fra SD-anlegget;Capacity limit from the BMS
h39;.1;A;CurrentLimitSetpt;Strømgrense;Current limit
h48;1;0/1;SilentModeSetpt;Stille drift;Silent mode
h62;1;0/1;DefrostOpState;Avriming;Defrost
h91;.1;°C;DHWTempSp;Settpunkt varmt tappevann;Hot water setpoint
h92;.1;°C;DHWWaterTemp;Varmt tappevann;Domestic hot water
h101;1;0/1;EvapPumpSta1;Fordamperpumpe 1;Evaporator pump 1
l102;1;h;EvapPumpRunHrs1;Driftstimer, fordamperpumpe 1;Run hours, evaporator pump 1
h153;1;%;EvapPumpSpeed;Turtall, fordamperpumpe 1;Speed, evaporator pump 1
h288;1;0/1;ExternalAlarm;Alarm utenfra;Alarm from outside
h300;1;+1;C1State;Krets 1;Circuit 1
h321;1;0/1;C1Comp1Status;Kompressor 1 i krets 1;Compressor 1 in circuit 1
h322;1;;C1Comp1Starts;Antall starter, kompressor 1 i krets 1;Starts, compressor 1 in circuit 1
l323;1;h;C1Comp1Hours;Driftstimer, kompressor 1 i krets 1;Run hours, compressor 1 in circuit 1
h325;.1;%;C1Comp1ActCap;Last, kompressor 1 i krets 1;Load, compressor 1 in circuit 1
h400;1;+1;C2State;Krets 2;Circuit 2
h421;1;0/1;C2Comp1Status;Kompressor 1 i krets 2;Compressor 1 in circuit 2
h422;1;;C2Comp1Starts;Antall starter, kompressor 1 i krets 2;Starts, compressor 1 in circuit 2
l423;1;h;C2Comp1Hours;Driftstimer, kompressor 1 i krets 2;Run hours, compressor 1 in circuit 2
h425;.1;%;C2Comp1ActCap;Last, kompressor 1 i krets 2;Load, compressor 1 in circuit 2
"""

_DAIKIN_MCQ = """
h1;1;;CtrlSource;Styrt lokalt eller fra SD-anlegget (0 fra SD-anlegget, 1 på maskinen);Controlled locally or by the BMS (0 by the BMS, 1 at the machine)
h2;1;0/1;EnableOutput;Slått på;Switched on
h3;1;0/1;RunEnabled;Har lov til å gå;Allowed to run
h4;1;0/1;UnitLimited;Kapasiteten holdes igjen;Capacity is held back
h5;1;0/1;AlarmOutput;Alarm på maskinen;Alarm on the machine
h8;1;0/1;UnitOnOff;Termostaten;The thermostat
h9;1;;UnitEnableStp;Av og på fra SD-anlegget (0 av, 1 på, 2 ikke bestemt);On and off from the BMS (0 off, 1 on, 2 not set)
h11;1;;ActMode;Varme eller kjøling nå;Heating or cooling now
h12;.1;°C;ActTempStp;Settpunkt som gjelder;Setpoint in force
h13;.1;%;ActCapacity;Kapasitet nå;Capacity now
h14;.1;%;ActCapacityLim;Kapasitetsgrense som gjelder;Capacity limit in force
h15;1;;UnitStatus;Hva maskinen gjør nå;What the machine does now
h17;.1;°C;EvapLvgWTemp;Vann ut av fordamperen;Evaporator water out
h19;.1;°C;CondLvgWTemp;Vann ut av kondensatoren;Condenser water out
h34;1;;UnitModeSetpointNetwork;Drift bestilt fra SD-anlegget (0 ikke bestemt, 1 is, 2 kjøling, 3 varme);Mode asked for by the BMS (0 not set, 1 ice, 2 cooling, 3 heating)
h35;.1;°C;NetworkCoolTempSetpoint;Settpunkt kjøling fra SD-anlegget;Cooling setpoint from the BMS
h37;.1;°C;NetworkHeatTempSetpoint;Settpunkt varme fra SD-anlegget;Heating setpoint from the BMS
h101;1;0/1;EvapPumpSta1;Fordamperpumpe 1;Evaporator pump 1
l102;1;h;EvapPumpRunHrs1;Driftstimer, fordamperpumpe 1;Run hours, evaporator pump 1
h121;1;0/1;CondPumpSta1;Kondensatorpumpe 1;Condenser pump 1
l122;1;h;CondPumpRunHrs1;Driftstimer, kondensatorpumpe 1;Run hours, condenser pump 1
h300;1;;C1State;Krets 1;Circuit 1
h321;1;0/1;C1Comp1Status;Kompressor 1 i krets 1;Compressor 1 in circuit 1
h322;1;;C1Comp1Starts;Antall starter, kompressor 1 i krets 1;Starts, compressor 1 in circuit 1
l323;1;h;C1Comp1Hours;Driftstimer, kompressor 1 i krets 1;Run hours, compressor 1 in circuit 1
h400;1;;C2State;Krets 2;Circuit 2
h421;1;0/1;C2Comp1Status;Kompressor 1 i krets 2;Compressor 1 in circuit 2
h422;1;;C2Comp1Starts;Antall starter, kompressor 1 i krets 2;Starts, compressor 1 in circuit 2
l423;1;h;C2Comp1Hours;Driftstimer, kompressor 1 i krets 2;Run hours, compressor 1 in circuit 2
"""

# What the alarms of a GOLD mean, group and number. What there is several of, with the same faults on each, is put together below.
_GOLD_ALARM = """
1:1;Ekstern brannalarm 1;External fire alarm 1
1:2;Ekstern brannalarm 2;External fire alarm 2
1:3;Intern brannalarm;Internal fire alarm
2:1;Ekstern alarm 1;External alarm 1
2:2;Ekstern alarm 2;External alarm 2
3:1;Forvarme, ingen kontakt med I/O-modul 9;Preheat, no contact with I/O module 9
3:2;Forvarme, overopphetingsvern utløst;Preheat, overheating protection tripped
3:3;Forvarme, frostvern utløst;Preheat, frost protection tripped
3:4;Forvarme, føler for frostvern defekt;Preheat, frost protection sensor faulty
3:5;Forvarme, temperaturføler defekt;Preheat, temperature sensor faulty
3:6;Forvarme, ventilovervåking utløst;Preheat, valve monitoring tripped
3:7;Forvarme, temperaturen er for lav;Preheat, the temperature is too low
3:8;Forvarme, alarminngang utløst;Preheat, alarm input tripped
4:1;Ekstra sekvens 1, ingen kontakt med I/O-modul E;Extra sequence 1, no contact with I/O module E
4:2;Ekstra sekvens 1, overopphetingsvern utløst;Extra sequence 1, overheating protection tripped
4:3;Ekstra sekvens 1, frostvern utløst;Extra sequence 1, frost protection tripped
4:4;Ekstra sekvens 1, føler for frostvern defekt;Extra sequence 1, frost protection sensor faulty
4:5;Ekstra sekvens 1, ventilovervåking utløst;Extra sequence 1, valve monitoring tripped
4:6;Ekstra sekvens 1, alarminngang utløst;Extra sequence 1, alarm input tripped
4:7;Ekstra sekvens 1, vakttemperaturen over kommunikasjon kommer ikke;Extra sequence 1, the protection temperature over communication does not come
4:8;Ekstra sekvens 1, føler i kombibatteriet defekt;Extra sequence 1, combi coil sensor faulty
4:9;Ekstra sekvens 2, ingen kontakt med I/O-modul F;Extra sequence 2, no contact with I/O module F
4:10;Ekstra sekvens 2, overopphetingsvern utløst;Extra sequence 2, overheating protection tripped
4:11;Ekstra sekvens 2, frostvern utløst;Extra sequence 2, frost protection tripped
4:12;Ekstra sekvens 2, føler for frostvern defekt;Extra sequence 2, frost protection sensor faulty
4:13;Ekstra sekvens 2, ventilovervåking utløst;Extra sequence 2, valve monitoring tripped
4:14;Ekstra sekvens 2, alarminngang utløst;Extra sequence 2, alarm input tripped
4:15;Ekstra sekvens 2, føler i kombibatteriet defekt;Extra sequence 2, combi coil sensor faulty
5:1;Ettervarme, overopphetingsvern utløst;Reheat, overheating protection tripped
5:2;Ettervarme, frostvern utløst;Reheat, frost protection tripped
5:3;Ettervarme, føler for frostvern defekt;Reheat, frost protection sensor faulty
5:4;Ettervarme, ventilovervåking utløst;Reheat, valve monitoring tripped
5:5;Ettervarme, alarminngang utløst;Reheat, alarm input tripped
6:1;Ekstra sone, ingen kontakt med I/O-modul A;Extra zone, no contact with I/O module A
6:2;Ekstra sone, overopphetingsvern utløst;Extra zone, overheating protection tripped
6:3;Ekstra sone, frostvern utløst;Extra zone, frost protection tripped
6:4;Ekstra sone, føler for frostvern defekt;Extra zone, frost protection sensor faulty
6:5;Ekstra sone, tilluftsføler defekt;Extra zone, supply air sensor faulty
6:6;Ekstra sone, overvåking av varmeventilen utløst;Extra zone, heating valve monitoring tripped
6:7;Ekstra sone, tilluften er for kald;Extra zone, the supply air is too cold
6:8;Ekstra sone, tilluften er for varm;Extra zone, the supply air is too warm
6:9;Ekstra sone, alarminngang for varme utløst;Extra zone, heating alarm input tripped
6:10;Ekstra sone, føler i kombibatteri A defekt;Extra zone, combi coil A sensor faulty
6:11;Ekstra sone, vakttemperatur, ingen kontakt med I/O-modul 9;Extra zone, protection temperature, no contact with I/O module 9
7:1;Ekstra sone, ingen kontakt med I/O-modul B;Extra zone, no contact with I/O module B
7:2;Ekstra sone, avtrekksføler defekt;Extra zone, extract air sensor faulty
7:3;Ekstra sone, overvåking av kjøleventilen utløst;Extra zone, cooling valve monitoring tripped
7:4;Ekstra sone, avtrekksluften er for kald;Extra zone, the extract air is too cold
7:5;Ekstra sone, alarminngang 1 for kjøling utløst;Extra zone, cooling alarm input 1 tripped
7:6;Ekstra sone, alarminngang 2 for kjøling utløst;Extra zone, cooling alarm input 2 tripped
7:7;Ekstra sone, føler i kombibatteri B defekt;Extra zone, combi coil B sensor faulty
8:5;Kjøling, ventilovervåking utløst;Cooling, valve monitoring tripped
8:6;Kjøling, alarminngang 1 utløst;Cooling, alarm input 1 tripped
8:7;Kjøling, alarminngang 2 utløst;Cooling, alarm input 2 tripped
9:1;Varme i avkastet, ingen kontakt med I/O-modul 4;Exhaust heat, no contact with I/O module 4
9:2;Varme i avkastet, overopphetingsvern utløst;Exhaust heat, overheating protection tripped
9:3;Varme i avkastet, frostvern utløst;Exhaust heat, frost protection tripped
9:4;Varme i avkastet, føler for frostvern defekt;Exhaust heat, frost protection sensor faulty
9:5;Varme i avkastet, temperaturføler defekt;Exhaust heat, temperature sensor faulty
9:6;Varme i avkastet, ventilovervåking utløst;Exhaust heat, valve monitoring tripped
9:7;Varme i avkastet, temperaturen er for lav;Exhaust heat, the temperature is too low
9:8;Varme i avkastet, alarminngang utløst;Exhaust heat, alarm input tripped
10:1;Tilluftsføler defekt;Supply air sensor faulty
10:2;Tilluftsføler for tetthet defekt;Supply air sensor for density faulty
10:3;Avtrekksføler defekt;Extract air sensor faulty
10:4;Avtrekksføler for tetthet defekt;Extract air sensor for density faulty
10:5;Avtrekksføler for avriming defekt;Extract air sensor for defrosting faulty
10:6;Avtrekksføler for tetthet i tilluftsdelen defekt;Extract air sensor for density in the supply section faulty
10:7;Føler i avtrekkskanalen defekt;Extract duct sensor faulty
10:10;Uteføler defekt;Outdoor sensor faulty
11:1;Romføler 1 defekt;Room sensor 1 faulty
11:2;Romføler 2 defekt;Room sensor 2 faulty
11:3;Romføler 3 defekt;Room sensor 3 faulty
11:4;Romføler 4 defekt;Room sensor 4 faulty
11:5;Ekstra sone, romføler 5 defekt;Extra zone, room sensor 5 faulty
11:6;Ekstra sone, romføler 6 defekt;Extra zone, room sensor 6 faulty
11:7;Ekstra sone, romføler 7 defekt;Extra zone, room sensor 7 faulty
11:8;Ekstra sone, romføler 8 defekt;Extra zone, room sensor 8 faulty
11:9;Uteføler A defekt;Outdoor sensor A faulty
11:10;Uteføler B defekt;Outdoor sensor B faulty
11:11;Uteføler C defekt;Outdoor sensor C faulty
11:12;Uteføler D defekt;Outdoor sensor D faulty
11:13;Romtemperatur fra SD-anlegget kommer ikke;Room temperature from the BMS does not come
11:14;Ekstra sone, romtemperatur fra SD-anlegget kommer ikke;Extra zone, room temperature from the BMS does not come
11:15;Utetemperatur fra SD-anlegget kommer ikke;Outdoor temperature from the BMS does not come
12:1;Tilluften er for kald;The supply air is too cold
12:2;Tilluften er for varm;The supply air is too warm
12:6;Avtrekksluften er for kald;The extract air is too cold
12:11;Temperaturvakten er under grensen;The temperature guard is below its limit
12:13;Lav virkningsgrad i gjenvinneren;Low recovery efficiency
13:1;Befukting, ingen kontakt med I/O-modul 4;Humidification, no contact with I/O module 4
13:2;Fuktføler i tilluften defekt;Supply humidity sensor faulty
13:3;Fuktføler i avtrekket defekt;Extract humidity sensor faulty
13:4;Fuktføler i avkastet defekt;Exhaust humidity sensor faulty
13:5;Fuktføler ute defekt;Outdoor humidity sensor faulty
13:6;Fuktføler i rommet defekt;Room humidity sensor faulty
13:9;Alarm fra befukteren;Alarm from the humidifier
13:11;VOC-føler, ingen kontakt;VOC sensor, no contact
13:12;VOC-føler, intern kommunikasjonsfeil;VOC sensor, internal communication error
13:13;VOC-føler, intern feil;VOC sensor, internal error
13:14;VOC-nivået er utenfor grensene;The VOC level is outside its limits
13:15;CO2-nivå fra SD-anlegget kommer ikke;CO2 level from the BMS does not come
14:1;Vannmengde ettervarme, ingen kontakt med I/O-modul 6;Reheat water flow, no contact with I/O module 6
14:2;Vannmengde ettervarme, temperaturføler 1 defekt;Reheat water flow, temperature sensor 1 faulty
14:3;Vannmengde ettervarme, temperaturføler 2 defekt;Reheat water flow, temperature sensor 2 faulty
14:4;Ettervarme, ventilen lekker;Reheat, the valve leaks
14:5;Vannmengde ettervarme, mengdemåler defekt;Reheat water flow, flow sensor faulty
14:8;Vannmengde kjøling, ingen kontakt med I/O-modul 7;Cooling water flow, no contact with I/O module 7
14:9;Vannmengde kjøling, temperaturføler 1 defekt;Cooling water flow, temperature sensor 1 faulty
14:10;Vannmengde kjøling, temperaturføler 2 defekt;Cooling water flow, temperature sensor 2 faulty
14:11;Kjøling, ventilen lekker;Cooling, the valve leaks
14:12;Vannmengde kjøling, mengdemåler defekt;Cooling water flow, flow sensor faulty
15:1;Platevarmeveksler, ingen kontakt med I/O-modul 2;Plate exchanger, no contact with I/O module 2
15:2;Platevarmeveksler, temperaturføler 1 defekt;Plate exchanger, temperature sensor 1 faulty
15:3;Platevarmeveksler, temperaturføler 2 defekt;Plate exchanger, temperature sensor 2 faulty
15:4;Platevarmeveksler, spjeldovervåking utløst;Plate exchanger, damper monitoring tripped
15:6;Platevarmeveksler, overvåking av bypasspjeld 4A utløst;Plate exchanger, bypass damper 4A monitoring tripped
15:7;Platevarmeveksler, ingen kontakt med I/O-modul 3;Plate exchanger, no contact with I/O module 3
15:8;Platevarmeveksler, overvåking av bypass utløst;Plate exchanger, bypass monitoring tripped
15:9;Platevarmeveksler, overvåking av spjeld 1 utløst;Plate exchanger, damper 1 monitoring tripped
15:10;Platevarmeveksler, overvåking av spjeld 2 utløst;Plate exchanger, damper 2 monitoring tripped
15:11;Platevarmeveksler, ingen kontakt med I/O-modul 3;Plate exchanger, no contact with I/O module 3
15:12;Platevarmeveksler, overvåking av bypasspjeldet utløst;Plate exchanger, bypass damper monitoring tripped
15:13;Platevarmeveksler, for høyt trykkfall;Plate exchanger, pressure drop too high
15:14;Platevarmeveksler, ingen kontakt med trykkføler C for avriming;Plate exchanger, no contact with defrost pressure sensor C
15:15;Platevarmeveksler, for høyt trykkfall;Plate exchanger, pressure drop too high
16:1;Batterigjenvinner, ingen kontakt med I/O-modul 1;Coil recovery, no contact with I/O module 1
16:2;Batterigjenvinner, temperaturføler defekt;Coil recovery, temperature sensor faulty
16:3;Batterigjenvinner, ventilovervåking utløst;Coil recovery, valve monitoring tripped
16:4;Batterigjenvinner, pumpeovervåking utløst;Coil recovery, pump monitoring tripped
16:5;Batterigjenvinner, ingen kontakt med I/O-modul C;Coil recovery, no contact with I/O module C
16:6;Batterigjenvinner, trykkføler defekt;Coil recovery, pressure sensor faulty
16:7;Batterigjenvinner, lavt trykk i glykolkretsen;Coil recovery, low pressure in the brine circuit
16:8;Batterigjenvinner, for lavt trykk;Coil recovery, pressure too low
17:1;Rotor, ingen kontakt med motorstyringen;Wheel, no contact with the motor controller
17:2;Rotor, ingen kontakt med trykkføler 7 for avriming;Wheel, no contact with defrost pressure sensor 7
17:3;Rotor, for høyt trykkfall;Wheel, pressure drop too high
17:4;Rotor, rotasjonsvakt utløst;Wheel, rotation guard tripped
17:5;Rotor, overstrøm i motorstyringen;Wheel, overcurrent in the motor controller
17:6;Rotor, underspenning i motorstyringen;Wheel, undervoltage in the motor controller
17:7;Rotor, overspenning i motorstyringen;Wheel, overvoltage in the motor controller
17:8;Rotor, motorstyringen er for varm;Wheel, motor controller too hot
17:9;Rotor, startfeil;Wheel, start error
17:10;Rotor, intern feil i motorstyringen;Wheel, internal error in the motor controller
17:11;Rotor, fasefeil;Wheel, phase error
17:12;Rotor, minnefeil i motorstyringen;Wheel, memory error in the motor controller
17:13;Rotor, strømbegrensning;Wheel, current limiting
17:14;Rotor, intern kommunikasjonsfeil i motorstyringen;Wheel, internal communication error in the motor controller
17:15;Rotor, ingen kontakt med I/O-modulen;Wheel, no contact with the I/O module
18:1;AYC, ingen kontakt med I/O-modul 7;AYC, no contact with I/O module 7
18:2;AYC varme, temperaturføler defekt;AYC heating, temperature sensor faulty
18:3;AYC varme, ventilovervåking utløst;AYC heating, valve monitoring tripped
18:4;AYC varme, pumpeovervåking utløst;AYC heating, pump monitoring tripped
18:5;AYC varme, for lav temperatur;AYC heating, temperature too low
18:6;AYC varme, for høy temperatur;AYC heating, temperature too high
18:9;AYC kjøling, temperaturføler defekt;AYC cooling, temperature sensor faulty
18:10;AYC kjøling, ventilovervåking utløst;AYC cooling, valve monitoring tripped
18:11;AYC kjøling, pumpeovervåking utløst;AYC cooling, pump monitoring tripped
18:12;AYC kjøling, for lav temperatur;AYC cooling, temperature too low
18:13;AYC kjøling, for høy temperatur;AYC cooling, temperature too high
19:1;Rotor, AQC, ingen kontakt med trykkføler E;Wheel, AQC, no contact with pressure sensor E
19:2;Rotor, AQC, trykket er for lavt;Wheel, AQC, the pressure is too low
19:3;Rotor, AQC, spjeldovervåking utløst;Wheel, AQC, damper monitoring tripped
21:1;DX-kjøling, ingen kontakt med I/O-modul 2;DX cooling, no contact with I/O module 2
21:2;DX-kjøling, kompressor 1, føler for lavtrykk defekt;DX cooling, compressor 1, low pressure sensor faulty
21:3;DX-kjøling, kompressor 1 har for lavt trykk;DX cooling, compressor 1 pressure too low
21:4;DX-kjøling, kompressor 1, føler for høytrykk defekt;DX cooling, compressor 1, high pressure sensor faulty
21:5;DX-kjøling, kompressor 1 har for høyt trykk;DX cooling, compressor 1 pressure too high
21:6;DX-kjøling, kompressor 1 utløst;DX cooling, compressor 1 tripped
21:7;DX-kjøling, kompressor 1 startet ikke på nytt;DX cooling, compressor 1 did not restart
21:8;DX-kjøling, kompressor 2, føler for lavtrykk defekt;DX cooling, compressor 2, low pressure sensor faulty
21:9;DX-kjøling, kompressor 2 har for lavt trykk;DX cooling, compressor 2 pressure too low
21:10;DX-kjøling, kompressor 2, føler for høytrykk defekt;DX cooling, compressor 2, high pressure sensor faulty
21:11;DX-kjøling, kompressor 2 har for høyt trykk;DX cooling, compressor 2 pressure too high
21:12;DX-kjøling, kompressor 2 utløst;DX cooling, compressor 2 tripped
21:13;DX-kjøling, kompressor 2 startet ikke på nytt;DX cooling, compressor 2 did not restart
21:14;DX-kjøling, uteføler defekt;DX cooling, outdoor sensor faulty
21:15;DX-kjøling, feil fasefølge eller spenning mangler;DX cooling, wrong phase sequence or no supply voltage
22:1;Ekstra sone, vannmengde varme, ingen kontakt med I/O-modul D;Extra zone, heating water flow, no contact with I/O module D
22:2;Ekstra sone, vannmengde varme, temperaturføler 1 defekt;Extra zone, heating water flow, temperature sensor 1 faulty
22:3;Ekstra sone, vannmengde varme, temperaturføler 2 defekt;Extra zone, heating water flow, temperature sensor 2 faulty
22:4;Ekstra sone, varmeventilen lekker;Extra zone, the heating valve leaks
22:5;Ekstra sone, vannmengde varme, mengdemåler defekt;Extra zone, heating water flow, flow sensor faulty
22:8;Ekstra sone, vannmengde kjøling, ingen kontakt med I/O-modul E;Extra zone, cooling water flow, no contact with I/O module E
22:9;Ekstra sone, vannmengde kjøling, temperaturføler 1 defekt;Extra zone, cooling water flow, temperature sensor 1 faulty
22:10;Ekstra sone, vannmengde kjøling, temperaturføler 2 defekt;Extra zone, cooling water flow, temperature sensor 2 faulty
22:11;Ekstra sone, kjøleventilen lekker;Extra zone, the cooling valve leaks
22:12;Ekstra sone, vannmengde kjøling, mengdemåler defekt;Extra zone, cooling water flow, flow sensor faulty
23:1;SMART Link, ingen kontakt;SMART Link, no contact
23:2;SMART Link, alarm nivå 1;SMART Link, alarm level 1
23:3;SMART Link, alarm nivå 2;SMART Link, alarm level 2
23:4;SMART Link, alarm nivå 3;SMART Link, alarm level 3
23:10;AQUA Link, ingen kontakt med I/O-modul 5;AQUA Link, no contact with I/O module 5
23:11;AQUA Link, pumpeovervåking utløst;AQUA Link, pump monitoring tripped
24:1;SMART Link 1, ingen kontakt;SMART Link 1, no contact
24:2;SMART Link 1, alarm;SMART Link 1, alarm
24:4;SMART Link 2, ingen kontakt;SMART Link 2, no contact
24:5;SMART Link 2, alarm;SMART Link 2, alarm
24:7;SMART Link 3, ingen kontakt;SMART Link 3, no contact
24:8;SMART Link 3, alarm;SMART Link 3, alarm
24:10;SMART Link 4, ingen kontakt;SMART Link 4, no contact
24:11;SMART Link 4, alarm;SMART Link 4, alarm
24:13;SMART Link, for lite tilluft;SMART Link, too little supply air
25:1;SMART Link+, ingen kontakt med kjølekrets A;SMART Link+, no contact with cooling circuit A
25:2;SMART Link+, ingen kontakt med kjølekrets B;SMART Link+, no contact with cooling circuit B
25:3;SMART Link+, ingen kontakt med varmekrets A;SMART Link+, no contact with heating circuit A
25:4;SMART Link+, ingen kontakt med varmekrets B;SMART Link+, no contact with heating circuit B
26:1;Forfilter tilluft, ingen kontakt med trykkføler 8;Supply pre-filter, no contact with pressure sensor 8
26:2;Forfilter i tilluften er tett;Supply pre-filter is dirty
26:7;Forfilter avtrekk, ingen kontakt med trykkføler 9;Extract pre-filter, no contact with pressure sensor 9
26:8;Forfilter i avtrekket er tett;Extract pre-filter is dirty
27:1;Tilluftsfilter, ingen kontakt med trykkføleren;Supply filter, no contact with the pressure sensor
27:2;Tilluftsfilteret er tett;The supply filter is dirty
27:7;Avtrekksfilter, ingen kontakt med trykkføleren;Extract filter, no contact with the pressure sensor
27:8;Avtrekksfilteret er tett;The extract filter is dirty
28:1;Sluttfilter, ingen kontakt med trykkføler A;End filter, no contact with pressure sensor A
28:2;Sluttfilteret er tett;The end filter is dirty
29:1;Energimåling, ingen kontakt med pulstelleren;Energy metering, no contact with the pulse counter
30:1;Luftmengde tilluft, ingen kontakt med trykkføleren;Supply air flow, no contact with the pressure sensor
30:2;For lite tilluft;Too little supply air
30:3;For mye tilluft;Too much supply air
30:6;Luftmengde avtrekk, ingen kontakt med trykkføleren;Extract air flow, no contact with the pressure sensor
30:7;For lite avtrekk;Too little extract air
30:8;For mye avtrekk;Too much extract air
30:11;Overføring i rotoren, ingen kontakt med trykkføler B;Carry over control, no contact with pressure sensor B
31:1;Kanaltrykk tilluft, ingen kontakt med trykkføleren;Supply pressure, no contact with the sensor
31:2;Kanaltrykket i tilluften er for lavt;The supply pressure is too low
31:3;Kanaltrykket i tilluften er for høyt;The supply pressure is too high
31:6;Kanaltrykk avtrekk, ingen kontakt med trykkføleren;Extract pressure, no contact with the sensor
31:7;Kanaltrykket i avtrekket er for lavt;The extract pressure is too low
31:8;Kanaltrykket i avtrekket er for høyt;The extract pressure is too high
32:1;ReCO2, ingen kontakt med I/O-modul 0;ReCO2, no contact with I/O module 0
32:2;ReCO2, ingen kontakt med trykkføler 0;ReCO2, no contact with pressure sensor 0
32:3;ReCO2, overvåking av omluftsspjeldet utløst;ReCO2, recirculation damper monitoring tripped
32:4;ReCO2, overvåking av uteluftsspjeldet utløst;ReCO2, outdoor damper monitoring tripped
33:1;Tid for service;Time for service
33:15;Låsefunksjonen er utløst;The lock function has tripped
34:1;Ekstern styring, ingen kontakt med I/O-modul 3;External control, no contact with I/O module 3
34:2;Ekstern styring, ingen kontakt med I/O-modul 6;External control, no contact with I/O module 6
35:1;Boosterdyser, ingen kontakt med I/O-modul 8;Booster diffusers, no contact with I/O module 8
36:1;Ekstern styring, ingen kontakt med I/O-modul A;External control, no contact with I/O module A
36:2;Ekstern styring, temperaturføler 1 på I/O-modul A defekt;External control, temperature sensor 1 on I/O module A faulty
36:3;Ekstern styring, temperaturføler 2 på I/O-modul A defekt;External control, temperature sensor 2 on I/O module A faulty
36:6;Ekstern styring, ingen kontakt med I/O-modul B;External control, no contact with I/O module B
36:7;Ekstern styring, temperaturføler 1 på I/O-modul B defekt;External control, temperature sensor 1 on I/O module B faulty
36:8;Ekstern styring, temperaturføler 2 på I/O-modul B defekt;External control, temperature sensor 2 on I/O module B faulty
36:11;Ekstern styring, ingen kontakt med I/O-modul C;External control, no contact with I/O module C
36:12;Ekstern styring, temperaturføler 1 på I/O-modul C defekt;External control, temperature sensor 1 on I/O module C faulty
36:13;Ekstern styring, temperaturføler 2 på I/O-modul C defekt;External control, temperature sensor 2 on I/O module C faulty
37:1;Multilogic, ingen kontakt;Multilogic, no contact
70:1;Varmepumpe, ingen kontakt med styringen;Heat pump, no contact with the controller
70:2;Varmepumpe, minnefeil i styringen;Heat pump, memory error in the controller
70:3;Varmepumpe, klokka i styringen er defekt;Heat pump, the clock in the controller is faulty
70:5;Varmepumpe, avriming, ingen kontakt med trykkføler D;Heat pump, defrost, no contact with pressure sensor D
70:6;Varmepumpe, avriming, ingen kontakt med I/O-modul 5;Heat pump, defrost, no contact with I/O module 5
70:7;Varmepumpe, avriming, overvåking av omluftsspjeldet utløst;Heat pump, defrost, recirculation damper monitoring tripped
70:8;Varmepumpe, avriming, overopphetingsvern utløst;Heat pump, defrost, overheating protection tripped
70:9;Varmepumpe, avrimingen tar for lang tid;Heat pump, the defrost takes too long
70:11;Varmepumpe, tiden mellom avrimingene er over grensen;Heat pump, the time between defrosts is above its limit
70:12;Varmepumpe, feil fasefølge;Heat pump, wrong phase sequence
71:1;Varmepumpe, ingen kontakt med motorstyringen til kompressoren;Heat pump, no contact with the compressor motor controller
71:2;Varmepumpe, startfeil i motorstyringen til kompressoren;Heat pump, start error in the compressor motor controller
71:3;Varmepumpe, for høy eller lav spenning i motorstyringen til kompressoren;Heat pump, over or undervoltage in the compressor motor controller
71:4;Varmepumpe, kompressoren er utenfor arbeidsområdet;Heat pump, the compressor is outside its operating range
71:9;Varmepumpe, ingen kontakt med styringen av ekspansjonsventilen;Heat pump, no contact with the expansion valve controller
72:1;Varmepumpe, høytrykksvakt utløst;Heat pump, high pressure switch tripped
72:2;Varmepumpe, for høyt trykk;Heat pump, pressure too high
72:3;Varmepumpe, termokontakten på kompressor 1 er utløst;Heat pump, thermal switch on compressor 1 tripped
72:4;Varmepumpe, trykkgassen er for varm;Heat pump, discharge gas too hot
72:5;Varmepumpe, føler for trykkgass defekt;Heat pump, discharge temperature sensor faulty
72:6;Varmepumpe, føler for høytrykk defekt;Heat pump, high pressure sensor faulty
72:7;Varmepumpe, føler for lavtrykk defekt;Heat pump, low pressure sensor faulty
72:8;Varmepumpe, føler for sugegass defekt;Heat pump, suction temperature sensor faulty
72:9;Varmepumpe, for liten trykkforskjell;Heat pump, pressure difference too small
72:10;Varmepumpe, vedlikehold av kompressoren;Heat pump, compressor maintenance
72:11;Varmepumpe, for lav overheting;Heat pump, superheat too low
72:12;Varmepumpe, avlastning ved lavt trykk;Heat pump, unloading at low pressure
72:13;Varmepumpe, avlastning ved høyt trykk;Heat pump, unloading at high pressure
72:14;Varmepumpe, for lavt trykk;Heat pump, pressure too low
72:15;Varmepumpe, termokontakten på kompressor 2 er utløst;Heat pump, thermal switch on compressor 2 tripped
"""
# The alarm codes of a Komfovent C5. On the panel 1 to 127 are called 1B, 2B and on, and those from 128 are 1A, 2A.
_KOMF5_KODER = """
1;Lite tilluft;Low supply air flow
2;Lite avtrekk;Low extract air flow
3;Kalibreringen av luftmengden gikk ikke;The air flow calibration failed
4;Bytt filteret for uteluft;Change the outdoor air filter
5;Bytt avtrekksfilteret;Change the extract air filter
8;Elbatteriet er slått av;The electric heater is off
12,21,115;For høyt trykk på kompressoren;High pressure on the compressor
13,22,116;For lavt trykk på kompressoren;Low pressure on the compressor
14;Tid for service;Time for service
15;Is på fordamperen;Ice on the evaporator
17,24,35,51,68,80,89,105,119;Feil på varmepumpa;Heat pump fault
19;Kompressoren er av;The compressor is off
44,59,83;Feil på varmepumpa, eller ingen kontakt;Heat pump fault, or no contact
95;Lav virkningsgrad i gjenvinneren;Low recovery efficiency
97,99,213,246;Kommunikasjonsfeil;Communication error
112,172;Feil på pumpe eller vannbatteri;Pump or water coil fault
113,114,173;Gjenvinneren er ikke kalibrert;The recovery unit is not calibrated
126;Ukjent alarm;Unknown alarm
127,217;Servicemodus;Service mode
128,159,168;Tilluftsføler defekt;Supply air sensor faulty
130;Avtrekksføler defekt;Extract air sensor faulty
132;Uteføler defekt;Outdoor sensor faulty
134;Avkastføler defekt;Exhaust air sensor faulty
136,163;Vannføler defekt;Water sensor faulty
138,166;Returvannet er for kaldt;The return water is too cold
139;Intern brannalarm;Internal fire alarm
140;Ekstern brannalarm;External fire alarm
141,170;Stoppet utenfra;Stopped from outside
142;Feil på gjenvinneren;Recovery fault
143;Is på gjenvinneren;Ice on the recovery unit
144;Tilluften er for kald;The supply air is too cold
145;Tilluften er for varm;The supply air is too warm
146;For lite tilluft;Too little supply air
147;For lite avtrekk;Too little extract air
149;Elbatteriet er overopphetet;The electric heater is overheated
151;Luftføler ved fordamperen defekt;Evaporator air sensor faulty
153;Føler på fordamperen defekt;Evaporator coil sensor faulty
156;Feil på kompressoren;Compressor fault
210,221,253;Feil i styringen;Controller fault
226;Feil i styringen av tilluftsvifta;Supply fan drive fault
227;Styringen av tilluftsvifta er overbelastet;Supply fan drive overloaded
228;Feil på motoren til tilluftsvifta;Supply fan motor fault
229;Motoren til tilluftsvifta er overbelastet;Supply fan motor overloaded
231;Feil i styringen av avtrekksvifta;Extract fan drive fault
232;Styringen av avtrekksvifta er overbelastet;Extract fan drive overloaded
233;Feil på motoren til avtrekksvifta;Extract fan motor fault
234;Motoren til avtrekksvifta er overbelastet;Extract fan motor overloaded
236;Feil i styringen av rotoren;Wheel drive fault
237;Styringen av rotoren er overbelastet;Wheel drive overloaded
238;Feil på motoren til rotoren;Wheel motor fault
239;Motoren til rotoren er overbelastet;Wheel motor overloaded
"""
# The same for the older GOLD, generation C and D, and for COMPACT Air: one row of numbers for all of them.
_IQ_ALARM = """
1;Ekstern brannalarm;External fire alarm
2;Intern brannalarm;Internal fire alarm
3;Frostvern, temperaturen er for lav;Frost protection, the temperature is too low
4;Rotor, rotasjonsvakt utløst;Wheel, rotation guard tripped
5;Føler for frostvern defekt;Frost protection sensor faulty
6;Tilluftsføler defekt;Supply air sensor faulty
7;Avtrekksføler defekt;Extract air sensor faulty
8;Uteføler defekt;Outdoor sensor faulty
9;Rotor, ingen kontakt med motorstyringen;Wheel, no contact with the motor controller
10;Tilluftsvifte, ingen kontakt med omformeren;Supply fan, no contact with the drive
11;Avtrekksvifte, ingen kontakt med omformeren;Extract fan, no contact with the drive
12;Tilluftsvifte, overstrøm i omformeren;Supply fan, overcurrent in the drive
13;Avtrekksvifte, overstrøm i omformeren;Extract fan, overcurrent in the drive
14;Tilluftsvifte, underspenning i omformeren;Supply fan, undervoltage in the drive
15;Avtrekksvifte, underspenning i omformeren;Extract fan, undervoltage in the drive
16;Tilluftsvifte, overspenning i omformeren;Supply fan, overvoltage in the drive
17;Avtrekksvifte, overspenning i omformeren;Extract fan, overvoltage in the drive
18;Tilluftsvifte, omformeren er for varm;Supply fan, the drive is too hot
19;Avtrekksvifte, omformeren er for varm;Extract fan, the drive is too hot
20;Tilluftsvifte 2, ingen kontakt med omformeren;Supply fan 2, no contact with the drive
21;Avtrekksvifte 2, ingen kontakt med omformeren;Extract fan 2, no contact with the drive
22;Tilluftsvifte 2, overstrøm i omformeren;Supply fan 2, overcurrent in the drive
23;Avtrekksvifte 2, overstrøm i omformeren;Extract fan 2, overcurrent in the drive
24;Tilluftsvifte 2, underspenning i omformeren;Supply fan 2, undervoltage in the drive
25;Avtrekksvifte 2, underspenning i omformeren;Extract fan 2, undervoltage in the drive
26;Tilluftsvifte 2, overspenning i omformeren;Supply fan 2, overvoltage in the drive
27;Avtrekksvifte 2, overspenning i omformeren;Extract fan 2, overvoltage in the drive
28;Tilluftsvifte 2, omformeren er for varm;Supply fan 2, the drive is too hot
29;Avtrekksvifte 2, omformeren er for varm;Extract fan 2, the drive is too hot
30;Føler for rom eller avtrekk utenfor aggregatet er defekt;Room or extract sensor outside the unit is faulty
31;Uteføler utenfor aggregatet er defekt;Outdoor sensor outside the unit is faulty
32;Platevarmeveksler, føler defekt;Plate exchanger, sensor faulty
33;Batterigjenvinner, føler defekt;Coil recovery, sensor faulty
34;Rotor, overstrøm i motorstyringen;Wheel, overcurrent in the motor controller
35;Rotor, underspenning i motorstyringen;Wheel, undervoltage in the motor controller
36;Rotor, overspenning i motorstyringen;Wheel, overvoltage in the motor controller
37;Rotor, motorstyringen er for varm;Wheel, motor controller too hot
38;Rotor, for høyt trykkfall;Wheel, pressure drop too high
39;Elbatteri, overopphetingsvern utløst;Electric heater, overheating protection tripped
40;Avtrekksluften er for kald;The extract air is too cold
41;Tilluften er kaldere enn settpunktet;The supply air is below its setpoint
42;Ekstern alarm 1;External alarm 1
43;Ekstern alarm 2;External alarm 2
44;Kanaltrykket i tilluften er for lavt;The supply pressure is too low
45;Kanaltrykket i avtrekket er for lavt;The extract pressure is too low
46;Kanaltrykket i tilluften er for høyt;The supply pressure is too high
47;Kanaltrykket i avtrekket er for høyt;The extract pressure is too high
48;For lite tilluft;Too little supply air
49;For lite avtrekk;Too little extract air
50;For mye tilluft;Too much supply air
51;For mye avtrekk;Too much extract air
52;Tilluftsfilteret er tett;The supply filter is dirty
53;Avtrekksfilteret er tett;The extract filter is dirty
54;Tid for service;Time for service
55;Luftmengde tilluft, ingen kontakt med trykkføleren;Supply air flow, no contact with the pressure sensor
56;Luftmengde avtrekk, ingen kontakt med trykkføleren;Extract air flow, no contact with the pressure sensor
57;Tilluftsfilter, ingen kontakt med trykkføleren;Supply filter, no contact with the pressure sensor
58;Avtrekksfilter, ingen kontakt med trykkføleren;Extract filter, no contact with the pressure sensor
59;Kanaltrykk tilluft, ingen kontakt med trykkføleren;Supply pressure, no contact with the sensor
60;Kanaltrykk avtrekk, ingen kontakt med trykkføleren;Extract pressure, no contact with the sensor
61;Rotor, ingen kontakt med trykkføleren;Wheel, no contact with the pressure sensor
62,63,64,65,66,67,68,69,70,71;Ingen kontakt med en I/O-modul;No contact with an I/O module
72;Intern feil i styringen;Internal fault in the controller
73;Platevarmeveksler, spjeldmotor defekt;Plate exchanger, damper motor faulty
74;Batterigjenvinner, pumpa er utløst;Coil recovery, the pump has tripped
75;Fuktføler i tilluften defekt;Supply humidity sensor faulty
76;Fuktføler i avtrekket defekt;Extract humidity sensor faulty
77;Kjølevann, føler på turledningen defekt;Chilled water, flow sensor faulty
78;Fuktføler ved gjenvinneren defekt;Humidity sensor at the recovery unit faulty
79;Batterigjenvinner, ventilen er defekt;Coil recovery, the valve is faulty
80;Temperaturvakt, temperaturen er for lav;Temperature monitor, the temperature is too low
81;Tilluftsføler for tetthet defekt;Supply air sensor for density faulty
82;Avtrekksføler for tetthet defekt;Extract air sensor for density faulty
83;Forfilter i tilluften er tett;Supply pre-filter is dirty
84;Forfilter i avtrekket er tett;Extract pre-filter is dirty
85;DX-kjøling, kompressor 1 utløst;DX cooling, compressor 1 tripped
86;DX-kjøling, kompressor 2 utløst;DX cooling, compressor 2 tripped
87;DX-kjøling, kompressor 1 starter for ofte;DX cooling, compressor 1 restarts too often
88;DX-kjøling, kompressor 2 starter for ofte;DX cooling, compressor 2 restarts too often
89;Forfilter i tilluften, ingen kontakt med trykkføleren;Supply pre-filter, no contact with the pressure sensor
90;Forfilter i avtrekket, ingen kontakt med trykkføleren;Extract pre-filter, no contact with the pressure sensor
91;Forvarme, frostvern utløst;Preheat, frost protection tripped
92;Forvarme, føler for frostvern defekt;Preheat, frost protection sensor faulty
93;Forvarme, temperaturføler defekt;Preheat, temperature sensor faulty
94;Forvarme, overopphetingsvern utløst;Preheat, overheating protection tripped
95;Forvarme, temperaturen er for lav;Preheat, the temperature is too low
97;ReCO2, ingen kontakt med trykkføleren;ReCO2, no contact with the pressure sensor
98;ReCO2, spjeldmotor defekt;ReCO2, damper motor faulty
99;Tidslåsen er utløst;The time lock has tripped
102;Kjøleventilen på I/O-modul 7 er defekt;The cooling valve on I/O module 7 is faulty
103;Varmeventilen på I/O-modul 7 er defekt;The heating valve on I/O module 7 is faulty
104;Pumpa i kjølekretsen er utløst;The pump in the cooling circuit has tripped
105;Pumpa i varmekretsen er utløst;The pump in the heating circuit has tripped
106;Kjølevannet er kaldere enn settpunktet;The cooling water is below its setpoint
107;Varmevannet er kaldere enn settpunktet;The heating water is below its setpoint
108;Kjølevannet er varmere enn settpunktet;The cooling water is above its setpoint
109;Varmevannet er varmere enn settpunktet;The heating water is above its setpoint
110;Føler i kjølevannet defekt;Cooling water sensor faulty
111;Føler i varmevannet defekt;Heating water sensor faulty
143;Ingen kontakt med CONTROL Optimize;No contact with CONTROL Optimize
144,145,146,147,148,149;Ingen kontakt med en I/O-modul, A til F;No contact with an I/O module, A to F
150;Ekstra sone, frostvern utløst;Extra zone, frost protection tripped
151;Ekstra sone, føler for frostvern defekt;Extra zone, frost protection sensor faulty
152;Ekstra sone, tilluftsføler defekt;Extra zone, supply air sensor faulty
153;Ekstra sone, avtrekksføler defekt;Extra zone, extract air sensor faulty
154;Ekstra sone, overopphetingsvern utløst;Extra zone, overheating protection tripped
155;Ekstra sone, avtrekksluften er for kald;Extra zone, the extract air is too cold
156;Ekstra sone, tilluften er for kald;Extra zone, the supply air is too cold
"""
# The objects of a Climatix on BACnet: number ; name in the program ; norsk ; english. Those without words have them in the list for Modbus.
_CLIMATIX_BAC = """
ai,53218;OutTmp;;
ai,45150;SupplyTmp;;
ai,28256;ExtractTmp;;
ai,40895;ExhaustTmp;;
ai,44798;HrecSupplyTmp;;
ai,33923;RmUTmp1;Temperatur på romenheten;Temperature at the room unit
ai,29568;PreHeatTemp;Temperatur etter forvarme;Temperature after the preheater
ai,20400;SupplyPrs;;
ai,39576;ExtractPrs;;
ai,9497;SupplyFlow;;
ai,38593;ExhaustFlow;;
ai,46127;SupplyFlow_m3/h;Luftmengde tilluft;Supply air flow
ai,22787;ExhaustFlow_m3/h;Luftmengde avtrekk;Extract air flow
ai,6005;SupplyFlow_m3/s;Luftmengde tilluft;Supply air flow
ai,64089;ExhaustFlow_m3/s;Luftmengde avtrekk;Extract air flow
ai,40720;SplyFilAlm;Trykkfall tilluftsfilter;Supply filter pressure drop
ai,13692;ExtrFilAlm;Trykkfall avtrekksfilter;Extract filter pressure drop
ai,37799;RoomHum;Fukt rom;Room humidity
ai,5238;HumOutside;Fukt uteluft;Outdoor humidity
ai,52165;SplyHumidity;Fukt tilluft;Supply humidity
ai,3737;AirQlty;;
ao,59037;SplyFanVarPos;;
ao,40119;ExhFanVarPos;;
ao,26209;HeatingPos;;
ao,30925;CoolingPos;;
ao,37442;ElectricalHtgPos;;
ao,5922;HrecPos;;
ao,24312;HrecPos;;
ao,42156;HrecDampPos;;
ao,39618;HumidityCtrlPos;;
ao,62468;PreHtgPos;Pådrag forvarme;Preheat output
ao,62755;FanTempCompPos;Viftekompensering etter temperatur;Fan compensation by temperature
av,17247;HrecEff;;
av,12177;SFP;SFP;SFP
av,4018;ActMainSpvHtg;;
av,30105;ActMainSpvClg;;
av,28804;ActCascSpvHtg;;
av,2735;ActCascSpvClg;;
av,52988;ActCtrlVal;Temperaturen det reguleres etter;The temperature used for control
av,56276;ActTempSetpt;Settpunkt nå;Setpoint now
av,46589;SplyFanActSpv;;
av,33255;ExhFanActSpv;;
av,56628;SplyFanActVal;Tilluftsvifte, målt mot settpunktet;Supply fan, measured against the setpoint
av,59694;ExhFanActVal;Avtrekksvifte, målt mot settpunktet;Extract fan, measured against the setpoint
av,52572;SplyFanSpvSt1Spv;;
av,22144;SplyFanSpvSt2Spv;;
av,8244;SplyFanSpvSt3Spv;;
av,25092;SplyFanSpvMaxForce;;
av,57915;SplyFanSpvEcSpv;Settpunkt tilluftsvifte, økonomi;Supply fan setpoint, economy
av,45030;ExhFanSpvSt1Spv;;
av,13370;ExhFanSpvSt2Spv;;
av,17038;ExhFanSpvSt3Spv;;
av,2525;ExhFanSpvMaxForce;;
av,6118;ExhFanSpvEcSpv;Settpunkt avtrekksvifte, økonomi;Extract fan setpoint, economy
av,22817;TmpSpvCoSpvHtg;;
av,8970;TmpSpvCoSpvClg;;
av,35713;TmpSpvEcSpvHtg;;
av,61866;TmpSpvEcSpvClg;;
av,65251;TmpSpvCoDz;;
av,59590;TmpCascLowLmt;;
av,14826;TmpCascHighLmt;;
av,22649;AirQSpv;;
av,34417;SuCmpTmpDta;;
av,11601;WiCmpTmpDta;;
av,41719;SuCmpTmpStart;;
av,3420;SuCmpTmpEnd;;
av,34422;WiCmpTmpStart;;
av,42620;WiCmpTmpEnd;;
av,41033;SuCmpTmpPrVal;;
av,17839;WiCmpTmpPrVal;;
av,16471;CoolingOffTmp;;
av,24338;SuWiSwtchCheckOutTmpDampd;Utetemperatur, dempet;Outdoor temperature, damped
av,50102;SuTmp;Sommer over utetemperatur;Summer above outdoor temperature
av,7717;WiTmp;Vinter under utetemperatur;Winter below outdoor temperature
av,1881;OutTmpCOM;Utetemperatur fra SD-anlegget;Outdoor temperature from the BMS
av,4853;ExtControlDlyOfTm;;
av,57203;SplyFanDevAlmMaxDev;Tilluftsvifte, største avvik før alarm;Supply fan, largest deviation before alarm
av,56254;ExhFanDevAlmMaxDev;Avtrekksvifte, største avvik før alarm;Extract fan, largest deviation before alarm
av,9756;SplyTmpDevAlmMaxDev;Tilluftstemperatur, største avvik før alarm;Supply temperature, largest deviation before alarm
av,53229;SplyFilCorrAlmLmt;Alarmgrense tilluftsfilter;Supply filter alarm limit
av,37361;ExtrFilCorrAlmLmt;Alarmgrense avtrekksfilter;Extract filter alarm limit
av,63519;SplyFilCalcInit_dP;Trykkfall tilluftsfilter som nytt;Supply filter pressure drop when new
av,13107;ExtrFilCalcInit_dP;Trykkfall avtrekksfilter som nytt;Extract filter pressure drop when new
av,30570;OutDmp1ActPos;Uteluftsspjeld, stilling;Outdoor air damper, position
av,64444;ExhDmp1ActPos;Avkastspjeld, stilling;Exhaust air damper, position
av,47919;SplyFan1_Speed;;
av,50496;SplyFan1_Power;;
av,27394;SplyFan1_Current;;
av,54445;SplyFan1_MotorVolt;Spenning tilluftsvifte;Supply fan voltage
av,35351;SplyFan1_DCLink;Mellomkrets tilluftsvifte;Supply fan DC link
av,11521;SplyFan1_HeatSinkTmp;Tilluftsvifte, temperatur i motorstyringen;Supply fan, motor controller temperature
av,55288;ExhFan1_Speed;;
av,43415;ExhFan1_Power;;
av,40671;ExhFan1_Current;;
av,8777;ExhFan1_MotorVolt;Spenning avtrekksvifte;Extract fan voltage
av,61501;ExhFan1_DCLink;Mellomkrets avtrekksvifte;Extract fan DC link
av,10700;ExhFan1_HeatSinkTmp;Avtrekksvifte, temperatur i motorstyringen;Extract fan, motor controller temperature
av,47818;SupplyFanRunHours;Driftstid tilluftsvifte;Supply fan run time
av,52983;ReturnFanRunHours;Driftstid avtrekksvifte;Extract fan run time
av,38497;MB_HRecRotorSpeed;Rotor, turtall;Wheel, speed
av,21574;MB_HRecMotorSpeed;Rotor, turtall motor;Wheel, motor speed
av,36076;MB_HRecPower;Rotor, effekt;Wheel, power
av,15575;MB_HRecTorque;Rotor, moment;Wheel, torque
av,33211;MB_HRecMotorVolt;Rotor, spenning motor;Wheel, motor voltage
av,59945;MB_HRecInternTemp;Rotor, temperatur i motorstyringen;Wheel, motor controller temperature
av,64475;MB_HRecOpDays;Rotor, driftsdøgn;Wheel, days of running
av,18050;PwrHtg;Varmepumpe, varmeeffekt;Heat pump, heat output
av,15529;PwrClg;Varmepumpe, kuldeeffekt;Heat pump, cooling output
av,38611;PwrComp;Varmepumpe, effekt til kompressor;Heat pump, compressor power
av,6698;CarelInverterOutP;Varmepumpe, pådrag kompressor;Heat pump, compressor output
av,32303;CarelEvap_Temp_C1;Varmepumpe, fordampningstemperatur;Heat pump, evaporation temperature
av,29868;CarelEvap_Press_C1;Varmepumpe, fordampningstrykk;Heat pump, evaporation pressure
av,30946;CarelC1_Condensing_Temp;Varmepumpe, kondenseringstemperatur;Heat pump, condensing temperature
av,1908;CarelSuction_Temp_C1;Varmepumpe, sugegasstemperatur;Heat pump, suction gas temperature
av,33386;CarelSuperheat_C1;Varmepumpe, overheting;Heat pump, superheat
av,18709;CarelCircut1EEVOpening;Varmepumpe, ekspansjonsventil;Heat pump, expansion valve
av,46177;DischTemp;Varmepumpe, trykkgasstemperatur;Heat pump, discharge gas temperature
av,22226;LiqTemp;Varmepumpe, væsketemperatur;Heat pump, liquid temperature
av,57493;SubClgTemp;Varmepumpe, underkjøling;Heat pump, subcooling
av,49812;EnergyFans;Effekt vifter nå;Fan power now
av,11618;EnergyFansDay;Energi vifter, i dag;Fan energy, today
av,16232;EnergyFansMonth;Energi vifter, denne måneden;Fan energy, this month
av,36569;EnergyFansLMonth;Energi vifter, forrige måned;Fan energy, last month
av,49115;EnergyFansYear;Energi vifter, i år;Fan energy, this year
av,13057;EnergyFansLYear;Energi vifter, i fjor;Fan energy, last year
av,36417;EnergyFansTrip;Energi vifter, siden nullstilling;Fan energy, since reset
av,39394;EnergyHrec;Gjenvunnet effekt nå;Recovered power now
av,35832;EnergyHrecDay;Gjenvunnet energi, i dag;Recovered energy, today
av,43587;EnergyHrecMonth;Gjenvunnet energi, denne måneden;Recovered energy, this month
av,64718;EnergyHrecLMonth;Gjenvunnet energi, forrige måned;Recovered energy, last month
av,10992;EnergyHrecYear;Gjenvunnet energi, i år;Recovered energy, this year
av,51997;EnergyHrecLYear;Gjenvunnet energi, i fjor;Recovered energy, last year
av,7018;EnergyHrecTrip;Gjenvunnet energi, siden nullstilling;Recovered energy, since reset
av,46842;EnergyHadd;Tilført varmeeffekt nå;Added heat power now
av,43989;EnergyHaddDay;Tilført varme, i dag;Added heat, today
av,22890;EnergyHaddMonth;Tilført varme, denne måneden;Added heat, this month
av,3863;EnergyHaddLMonth;Tilført varme, forrige måned;Added heat, last month
av,55769;EnergyHaddYear;Tilført varme, i år;Added heat, this year
av,15713;EnergyHaddLYear;Tilført varme, i fjor;Added heat, last year
av,59459;EnergyHaddTrip;Tilført varme, siden nullstilling;Added heat, since reset
av,38111;EnergyClg;Kjøleeffekt nå;Cooling power now
av,47712;EnergyClgDay;Kjøling, i dag;Cooling, today
av,40534;EnergyClgMonth;Kjøling, denne måneden;Cooling, this month
av,30475;EnergyClgLMonth;Kjøling, forrige måned;Cooling, last month
av,7909;EnergyClgYear;Kjøling, i år;Cooling, this year
av,43210;EnergyClgLYear;Kjøling, i fjor;Cooling, last year
av,12159;EnergyClgTrip;Kjøling, siden nullstilling;Cooling, since reset
bi,28757;SplyFanAlm;;
bi,55865;ExhFanAlm;;
bi,28514;FireAlm;;
bi,59736;FireAlm2;Brannalarm 2;Fire alarm 2
bi,13699;FilterAlm;;
bi,49203;SplyFilterAlm;Tilluftsfilter, alarm;Supply filter, alarm
bi,45320;ExhFilterAlm;Avtrekksfilter, alarm;Extract filter, alarm
bi,4964;ElHtgAlm;;
bi,21294;HtgFrstDtctr;;
bi,47847;HtgPmpAlm;;
bi,40242;ClgPmpAlm;Pumpe kjøling, alarm;Cooling pump, alarm
bi,62931;HRecAlm;Gjenvinner, alarm;Recovery, alarm
bi,11643;ExtCtrl1;;
bi,9864;EmergencyStop;;
bo,6170;DamperOutOnOff;;
bo,43251;DamperExhOnOff;;
bo,10276;CoolingPmpCmdOnOff;;
bo,10264;HeatingPmpCmdOnOff;;
bo,5714;AlmOutHigh;;
bo,5163;AuxOpModeInd;Driftsmelding, utgang;Run indication, output
bv,6486;SplyFanDevAlmAlm;;
bv,31724;ExhFanDevAlmAlm;;
bv,24475;SplyFanDevAlmAlm;;
bv,58195;ExhFanDevAlmAlm;;
bv,38175;SplyTmpDevAlmAlm;;
bv,65517;SplyTmpDevAlmAlm;;
bv,36120;FanOpHrsAlm;;
bv,24032;ManualMode;;
bv,45899;MB_SplyFanAlm;;
bv,2305;MB_ExhFanAlm;;
bv,11442;MB_HRecAlm;Rotor, alarm fra motorstyringen;Wheel, alarm from the motor controller
bv,143;CarelGeneralAlm;Varmepumpe, samlealarm;Heat pump, common alarm
bv,14988;RefDetrLeakSply;Kuldemedium lekker, tilluft;Refrigerant leak, supply air
bv,38050;RefDetrLeakExtr;Kuldemedium lekker, avtrekk;Refrigerant leak, extract air
bv,43661;DanfossInvAlm;Omformer, alarm;Drive, alarm
bv,60189;Compr1OutP;Kompressor 1 går;Compressor 1 runs
bv,1900;FireAlmCOM;Brannalarm fra SD-anlegget;Fire alarm from the BMS
bv,1901;FireAlm2COM;Brannalarm 2 fra SD-anlegget;Fire alarm 2 from the BMS
bv,1897;EmergencyStopCOM;Nødstopp fra SD-anlegget;Emergency stop from the BMS
bv,1895;ExtCtrl1COM;Styring utenfra 1, fra SD-anlegget;Control from outside 1, from the BMS
bv,60516;CommTest;Prøving av forbindelsen;Connection test
mo,21928;SplyFanCmdSt;;
mo,14719;ExhFanCmdSt;;
mo,30094;CoolingCmdDxSt;;
mo,11590;ElectricalHtgCmdStSt;;
mv,6080;ActOpMode;;
mv,32321;ActOpSta;;
mv,28279;ActFanStep;;
mv,28561;ActCtrlMode;Reguleres etter;Controlled by
mv,24616;SuWiSwtchCheckState;Sommer eller vinter;Summer or winter
mv,12316;TimeSchedSt;Tidsprogrammet nå;Time program now
mv,12705;OpModeAutoManStManSwtch;Vender aggregat;Unit switch
mv,31604;OpModeAutoManStSwtch;Vender aggregat, trinn;Unit switch, step
mv,8442;OpModeBmsTimeStSwtch;Styring fra SD-anlegget;Control by the BMS
mv,28852;ExtControlStep;Styring utenfra, trinn;Control from outside, step
mv,30799;ExtControlActMode;Styring utenfra nå;Control from outside now
mv,46769;AlmCl0;;
mv,42640;AlmCl1;;
mv,38643;AlmCl2;;
mv,34514;AlmCl3;;
mv,39130;AckAlmPls;Kvitter alarmer;Acknowledge alarms
mv,20464;CarelUnitStatus;Varmepumpe, tilstand;Heat pump, state
mv,59712;FireDamperCmd;Brannspjeld, kommando;Fire damper, command
"""

_FAN = ("ingen kontakt|no contact", "overstrøm i motorstyringen|overcurrent in the motor controller", "underspenning i motorstyringen|undervoltage in the motor controller",
        "overspenning i motorstyringen|overvoltage in the motor controller", "motorstyringen er for varm|motor controller too hot", "startfeil|start error", "rippelfeil|ripple error", "fasefeil|phase error",
        "minnefeil i motorstyringen|memory error in the motor controller", "strømbegrensning|current limiting", "intern kommunikasjonsfeil|internal communication error")


_MIRU = ("ingen kontakt|no contact", "alarm fra motorstyringen|alarm from the motor controller", "ingen kontakt med motorstyringen|no contact with the motor controller",
         "luftmengde, ingen kontakt med trykkføler 0|air flow, no contact with pressure sensor 0", "trykkregulering, ingen kontakt med trykkføler 1|pressure control, no contact with pressure sensor 1",
         "temperaturføler defekt|temperature sensor faulty", "luftmengde eller trykk avviker fra settpunktet|air flow or pressure is off its setpoint", "for liten luftmengde|too little air",
         "for stor luftmengde|too much air", "trykket er for lavt|the pressure is too low", "trykket er for høyt|the pressure is too high")
_SMART = ("for lite tilluft til avriming|too little supply air for defrosting", "høytrykksvakt utløst|high pressure switch tripped", "for høyt trykk|pressure too high", "for lavt trykk|pressure too low",
          "for lav fordampningstemperatur|evaporation temperature too low", "alarm fra omformeren (Power+)|alarm from the inverter (Power+)", "utenfor arbeidsområdet|outside the operating range",
          "kompressoren starter ikke|the compressor does not start", "trykkgassen er for varm|discharge gas too hot", "for liten trykkforskjell|pressure difference too small")
_ALARMER: Dict[Tuple[int, int], Tuple[str, str]] = {}


def gold_alarmer() -> Dict[Tuple[int, int], Tuple[str, str]]:
    """What alarm g:n of a GOLD is, in both languages: the same number means the same on every one of them."""
    if not _ALARMER:
        def legg(g: int, n: int, hvem: str, tekster) -> None:
            for i, x in enumerate(tekster):
                _ALARMER[(g, n + i)] = tuple(f"{h}, {y}" for h, y in zip(hvem.split("|"), x.split("|")))      # type: ignore[assignment]
        for linje in _GOLD_ALARM.strip().splitlines():
            nr, nb, en = linje.split(";")
            _ALARMER[tuple(int(x) for x in nr.split(":"))] = (nb, en)                                        # type: ignore[index]
        for g in range(12):
            hvem = "Tilluftsvifte {0}|Supply fan {0}" if g < 6 else "Avtrekksvifte {0}|Extract fan {0}"
            legg(49 + g, 1, hvem.format(("1A", "2A", "3A", "1B", "2B", "3B")[g % 6]), _FAN[:11 if g % 6 < 3 else 10])
        for i in range(3):
            for g, hvem in ((0, "Tilluftsvifte|Supply fan"), (1, "Avtrekksvifte|Extract fan")):
                vifte = "|".join(f"{h} {i + 1}A" for h in hvem.split("|"))
                legg(61 + g, 5 * i + 1, vifte, ("ingen kontakt med I/O-modulen|no contact with the I/O module",))
                for n, x in ((1, "A-alarm|A alarm"), (3, "B-alarm|B alarm"), (5, "varsel|warning")):
                    legg(64 + g, 5 * i + n, vifte, (x,))
            legg(63, 5 * i + 1, f"MIRU {i + 1}|MIRU {i + 1}", ("ingen kontakt med I/O-modulen|no contact with the I/O module",))
            legg(77 + i, 2, f"MIRU {i + 1}|MIRU {i + 1}", _FAN[1:])
        for i in range(10):
            legg(38 + i, 1, f"MIRU {i + 1}|MIRU {i + 1}", _MIRU[:11 if i < 3 else 7])
        for i in range(4):
            legg(81 + i, 2, f"SMART Link {i + 1}|SMART Link {i + 1}", _SMART)
    return _ALARMER


_BAC_ALARM = re.compile(r"Alarm (\d+):(\d+)\b")
_ORD: Dict[str, List[Tuple[str, Tuple[str, str]]]] = {}
_NAVN = lambda n: re.sub(r"\(\d\)$", "", str(n or "")).strip().lower()


def merk(punkter: List[Dict[str, Any]]) -> int:
    """The same controllers have the same names on BACnet, and hardly any of them says there what a point is. Each point that stands in one of the
    lists gets what it is in both languages, beside what the unit said and not in place of it. Fifteen names have to fit the same list:
    a couple of points called Efficiency and FireAlarm are somebody else's. Returns how many got it."""
    if not _ORD:
        for k in PRODUKTER:
            for p, q in zip(punkter_i(k), punkter_i(k, True)):
                if not re.match(r"Alarm \d", p["name"]):
                    _ORD.setdefault(_NAVN(p["name"]), []).append((k, (p["description"], q["description"])))
    n_av: Dict[str, int] = {}
    for p in punkter:
        for k, _x in _ORD.get(_NAVN(p.get("name")), ()):
            n_av[k] = n_av.get(k, 0) + 1
    hvem = max(n_av, key=lambda k: n_av[k]) if n_av else ""
    n = _merk_gold(punkter) or _merk_climatix(punkter)
    if n_av.get(hvem, 0) >= 15:
        for p in punkter:
            x = next((x for k, x in _ORD.get(_NAVN(p.get("name")), ()) if k == hvem), None)
            if x and "sagt" not in p:
                p["sagt"] = list(x)
                n += 1
    return n


def _merk_gold(punkter: List[Dict[str, Any]]) -> int:
    """The alarms of a GOLD carry their number on BACnet, and an English text cut to fit. Only where the numbers say it is a GOLD: a couple of
    points called Alarm 1:1 are somebody else's."""
    treff = [(p, m) for p in punkter for m in (_BAC_ALARM.match(str(p.get("name") or "")),) if m and str(p.get("type") or "").startswith("binary")]
    if len(treff) < 100:
        return 0
    alle, n = gold_alarmer(), 0
    for p, m in treff:
        x = alle.get((int(m[1]), int(m[2])))
        if x:
            p["sagt"] = list(x)
            n += 1
    return n


_TYPE = {"ai": "analog-input", "ao": "analog-output", "av": "analog-value", "bi": "binary-input", "bo": "binary-output", "bv": "binary-value", "mo": "multi-state-output", "mv": "multi-state-value"}
_CLIMATIX_OBJ: Dict[str, Tuple[str, Tuple[str, str]]] = {}
_CLIMATIX_NAVN = (                                       # what there is many of, each name put together of parts that are the same in all of them
    (re.compile(r"(SplyFan|ExhFan|Cooling|ElHeating|Heating|HRec)CtrLoop(Kp|TI|TD)$"), "{0}, {1}",
     {"SplyFan": "Regulator tilluftsvifte|Supply fan controller", "ExhFan": "Regulator avtrekksvifte|Extract fan controller", "Cooling": "Regulator kjøling|Cooling controller", "ElHeating": "Regulator elbatteri|Electric heating controller",
      "Heating": "Regulator varme|Heating controller", "HRec": "Regulator gjenvinner|Recovery controller", "Kp": "forsterkning|gain", "TI": "I-tid|integral time", "TD": "D-tid|derivative time"}),
    (re.compile(r"AvValues(Av|Max|Min)(SplyFl|RtFl|ExhFl|Sfp)(Day|Mth|LMth|Year|LYear|Trip)$"), "{1}, {0} {2}",
     {"SplyFl": "Luftmengde tilluft|Supply air flow", "RtFl": "Luftmengde avtrekk|Extract air flow", "ExhFl": "Luftmengde avtrekk|Extract air flow", "Sfp": "SFP|SFP", "Av": "snitt|average", "Max": "størst|largest", "Min": "minst|smallest",
      "Day": "i dag|today", "Mth": "denne måneden|this month", "LMth": "forrige måned|last month", "Year": "i år|this year", "LYear": "i fjor|last year", "Trip": "siden nullstilling|since reset"}),
)


def _merk_climatix(punkter: List[Dict[str, Any]]) -> int:
    """Siemens has made an application for air handlers that several makers build on. The number of an object comes from its place in the
    program, so analog-input 53218 is the outdoor temperature in all of them, also where the maker has given it a name of his own: IV Produkt
    has ExtractTmp where Daikin has ReturnAirTmp. `fnavn` is the name in the program, for the drawing. The numbers are spread over all of
    them up to 65535, and a controller that has fifteen in the right place is a Climatix."""
    if not _CLIMATIX_OBJ:
        egne = {p["name"]: (p["description"], q["description"]) for p, q in zip(punkter_i("climatix"), punkter_i("climatix", True))}
        for linje in _CLIMATIX_BAC.strip().splitlines():
            obj, navnet, nb, en = linje.split(";")
            _CLIMATIX_OBJ[_TYPE[obj[:2]] + obj[2:]] = (navnet, (nb, en) if nb else egne[navnet])
    treff = [(p, _CLIMATIX_OBJ[o]) for p in punkter for o in (str(p.get("objid") or ""),) if o in _CLIMATIX_OBJ]
    if len(treff) < 15 or sum(1 for p, _x in treff if int(str(p["objid"]).split(",")[1]) > 30000) < 8:
        return 0
    for p, (navnet, ord_) in treff:
        p["sagt"] = list(ord_)
        if p.get("name") != navnet:
            p["fnavn"] = navnet
    n = len(treff)
    for p in punkter:
        for r, form, deler in _CLIMATIX_NAVN if "sagt" not in p else ():
            m = r.match(str(p.get("name") or ""))
            if m:
                p["sagt"] = [form.format(*(deler[d].split("|")[i] for d in m.groups())) for i in (0, 1)]
                n += 1
    return n


# id: maker, product, what the document is called, where it counts from, how many registers it gives at a time, the table, what T stands for in it
PRODUKTER: Dict[str, Dict[str, Any]] = {
    "gold": {"lev": "Swegon", "navn": "GOLD", "vis": "Swegon GOLD E, F og G|Swegon GOLD E, F and G", "kilde": "GOLD E/F/G Modbus, 261117", "base": 1, "tabell": _GOLD},
    "gold_cd": {"lev": "Swegon", "navn": "GOLD C/D", "vis": "Swegon GOLD C og D|Swegon GOLD C and D", "kilde": "GB.ModBus480.120417", "base": 1, "tabell": _GOLD_CD, "iq": True},
    "gold_b": {"lev": "Swegon", "navn": "GOLD B", "vis": "Swegon GOLD B|Swegon GOLD B", "kilde": "GB.Modbus.050101", "base": 1, "tabell": _GOLD_B},
    "gold_a": {"lev": "Swegon", "navn": "GOLD A", "vis": "Swegon GOLD 4 og A|Swegon GOLD 4 and A", "kilde": "GB.Modbus.050101", "base": 1, "tabell": _GOLD_A},
    "compact": {"lev": "Swegon", "navn": "COMPACT Air", "vis": "Swegon COMPACT Air|Swegon COMPACT Air", "kilde": "GB.ModbusCOMP.071201", "base": 1, "tabell": _COMPACT, "iq": True},
    "climatix": {"lev": "Siemens", "navn": "Climatix", "vis": "Siemens Climatix, IV Produkt|Siemens Climatix, IV Produkt", "kilde": "Climatix AHU, CB1Y3961en", "base": 1, "tabell": _CLIMATIX},
    "corrigo3": {"lev": "Regin", "navn": "Corrigo E", "vis": "Regin Corrigo E|Regin Corrigo E", "kilde": "Corrigo ventilation variables, 3.6", "base": 1, "maks": 47, "tabell": _CORRIGO3},
    "corrigo4": {"lev": "Regin", "navn": "Corrigo 4 / Access", "vis": "Regin Corrigo 4, Systemair Access|Regin Corrigo 4, Systemair Access", "kilde": "Access communication manual 153831, 4.7", "base": 0, "maks": 47, "tabell": _CORRIGO4},
    "corrigo5": {"lev": "Regin", "navn": "Corrigo 5", "vis": "Regin Corrigo 5|Regin Corrigo 5", "kilde": "Corrigo 5.0 Modbus and BACnet, 2.1", "base": 1, "maks": 47, "tabell": _CORRIGO5},
    "oj": {"lev": "OJ Electronics", "navn": "Air2", "vis": "OJ Air2 og Exhausto EXcon|OJ Air2 and Exhausto EXcon", "kilde": "OJ Air2 Master 0661151_R03", "base": 1, "tabell": _OJ},
    "komfovent5": {"lev": "Komfovent", "navn": "C5", "vis": "Komfovent C5|Komfovent C5", "kilde": "Modbus connection C5, 26-03", "base": 1, "tabell": _KOMF5},
    "komfovent6": {"lev": "Komfovent", "navn": "C6", "vis": "Komfovent C6 og C8|Komfovent C6 and C8", "kilde": "Modbus connection C6 and C8", "base": 1, "tabell": _KOMF6},
    "flexit66": {"lev": "Flexit", "navn": "CI66", "vis": "Flexit med CI66|Flexit with CI66", "kilde": "111824-06", "base": 1, "tabell": _FLEXIT},
    "daikin": {"lev": "Daikin", "navn": "MicroTech", "vis": "Daikin MicroTech, skruekompressor|Daikin MicroTech, screw compressor", "kilde": "D-EIGOC00201-22_03EN og ED 15121-13", "base": 1, "tabell": _DAIKIN},
    "daikin_cz": {"lev": "Daikin", "navn": "MicroTech CZ", "vis": "Daikin MicroTech, EWAK og EWYK CZ|Daikin MicroTech, EWAK and EWYK CZ", "kilde": "D-EIGOC00204-26_00EN", "base": 1, "tabell": _DAIKIN_CZ},
    "daikin_mcq": {"lev": "Daikin", "navn": "MicroTech", "vis": "Daikin MicroTech, varmepumpe vann til vann|Daikin MicroTech, water to water heat pump", "kilde": "målt mot BACnet på tre maskiner", "base": 1, "tabell": _DAIKIN_MCQ},
    "save": {"lev": "Systemair", "navn": "SAVE", "vis": "Systemair SAVE|Systemair SAVE", "kilde": "SAVE Modbus variable list, rev. 36", "base": 1, "tabell": _SAVE},
}
FORSTE = "fabrikk_"


def _koder(slag: str, en: bool) -> List[str]:
    """What each number of an alarm code stands for, from 1 and up, with what it is called on the panel of the unit in front."""
    if slag == "iq":
        nr = {int(n): (nb, engelsk) for linje in _IQ_ALARM.strip().splitlines() for numre, nb, engelsk in (linje.split(";"),) for n in numre.split(",")}
        return [nr.get(n, (f"Alarm {n}",) * 2)[1 if en else 0] for n in range(1, 201)]
    if slag == "c6":                                      # the document for C6 and C8 has no words for them: 1F to 127F, and from 129 1W and on
        return [f"{n}F" if n < 128 else f"{n - 128}W" for n in range(1, 256)]
    ut = [f"{n}B" if n < 128 else f"{n - 127}A" for n in range(1, 256)]
    for linje in _KOMF5_KODER.strip().splitlines():
        numre, nb, engelsk = linje.split(";")
        for n in numre.split(","):
            ut[int(n) - 1] = f"{engelsk if en else nb} ({ut[int(n) - 1]})"
    return ut


_VALG = re.compile(r"^(.*?) \((\d+ [^()]+)\)$")


def _valg(tekst: str) -> Tuple[str, Dict[int, str]]:
    """«Driftsmodus (0 stoppet, 5 normal drift)»: what it is, and what each number means. Numbers nobody has explained are shown as they are."""
    m, ut, ellers = _VALG.match(tekst), {}, ""
    for bit in m[2].split(", ") if m else ():
        x = re.match(r"(\d+)(?: (?:og|and) (\d+))? (?:er |is )?(.+)$", bit)
        if x:
            ut.update({int(n): x[3] for n in (x[1], x[2]) if n})
        elif re.match(r"(ellers|else) ", bit):
            ellers = bit.split(" ", 1)[1]
        else:
            return tekst, {}
    if not m or max(ut) > 60:
        return tekst, {}
    return m[1], {**({n: ellers for n in range(21)} if ellers else {}), **ut}


_PLUSS = ("l/s", "m³/h", "kW", "W", "rpm", "d", "h", "ppm", "J/m³")
_FN = {"i": "input", "h": "holding", "L": "holding", "l": "holding", "d": "discrete", "c": "coil"}
_LAGET: Dict[Tuple[str, int], List[Dict[str, Any]]] = {}


def produkt(kart_id: Optional[str]) -> Optional[Dict[str, Any]]:
    """The product a map id stands for: "fabrikk_gold", or nothing when the map is one somebody has made."""
    return PRODUKTER.get(kart_id[len(FORSTE):]) if kart_id and str(kart_id).startswith(FORSTE) else None


def navn(kart_id: str, en: bool = False) -> str:
    p = produkt(kart_id)
    return p["vis"].split("|")[1 if en else 0] if p else kart_id


def punkter(kart_id: str, en: bool = False) -> Optional[List[Dict[str, Any]]]:
    p, nk = produkt(kart_id), (kart_id, 1 if en else 0)
    if not p:
        return None
    if nk not in _LAGET:
        rader = []
        for linje in p["tabell"].strip().splitlines():
            nr, skala, enhet, navnet, nb, engelsk = linje.split(";")
            kode, ord_ = _koder(enhet[5:], en) if enhet.startswith("kode ") else None, engelsk if en else nb
            valg: Dict[int, str] = {}
            if not enhet:
                ord_, valg = _valg(ord_)
            pluss = enhet in _PLUSS or ("flow" in navnet.lower() and not enhet)      # air and power are never less than nothing, and go past what a signed register holds
            rader.append({"function": _FN[nr[0]], "address": int(nr[1:]) - p["base"], "type": "bool" if nr[0] in "dc" or enhet == "0/1" else "u32" if nr[0] in "Ll" else "u16" if pluss or kode or valg else "s16", "tom": nr[0] in "ih" and not pluss and not kode and enhet != "0/1",
                          "hel": enhet == "0/1", "scale": float(skala), "unit": "" if enhet in ("0/1", "+1") or kode else enhet, **({"order": "CDAB"} if nr[0] == "l" else {}), **({"offset": 1.0} if enhet == "+1" else {}), "koder": kode or [valg.get(n, "") for n in range(1, max(valg) + 1)] if kode or valg else None, "valg": valg.get(0, "") if valg else None, "name": navnet, "description": ord_})
        if kart_id == FORSTE + "gold":
            rader += [{"function": "discrete", "address": 499 + 15 * (g - 1) + n, "type": "bool", "name": f"Alarm {g}:{n}", "description": x[1 if en else 0]} for (g, n), x in sorted(gold_alarmer().items())]
        if p.get("iq"):                                   # each alarm of the IQnomic controls has a bit of its own, by its number
            rader += [{"function": "discrete", "address": 47 + n, "type": "bool", "name": f"Alarm {n}", "description": x} for n, x in enumerate(_koder("iq", en), 1) if x != f"Alarm {n}"]
        _LAGET[nk] = [nm.normalise_point(r) for r in rader]
    return [dict(r) for r in _LAGET[nk]]


def punkter_i(k: str, en: bool = False) -> List[Dict[str, Any]]:
    return punkter(FORSTE + k, en) or []


def liste(en: bool = False) -> List[Dict[str, Any]]:
    return [{"id": FORSTE + k, "name": navn(FORSTE + k, en), "points": len(punkter(FORSTE + k) or []), "fabrikk": True, "lev": p["lev"]} for k, p in PRODUKTER.items() if not p.get("skjult")]


# A Corrigo E says of each input which sensor it is set to be (input registers 34 to 41). Of a sensor that is on none of them it still gives a
# number over Modbus, and that number is 0. On BACnet the same unit says that there is no value. The sensors by their code, and their register:
_AI = {1: 1, 2: 7, 3: 9, 4: 10, 5: 11, 6: 20, 7: 25, 8: 13, 9: 14, 10: 21, 11: 19, 12: 17, 13: 23, 14: 24}
_AI_NYE = (286, 329, 301, 302)                       # these have codes above 19, in the programs that have them
_TOMME: Dict[str, set] = {}


def rett(adresse: str, kart_id: str, lest: List[Dict[str, Any]], verdier: Dict[str, Any]) -> None:
    """What only the list as a whole can tell of a single register: a 0 from an input with nothing on it is no value. What was found the last
    time all of it was read counts for the readings after it, which are of a few points each."""
    if kart_id != FORSTE + "corrigo3":
        return
    sted = {p["address"] + 1: nm.point_record(p)["objid"] for p in lest if p["function"] == "input"}
    satt = [verdier.get(sted.get(nr, "")) for nr in range(34, 42)]
    if None not in satt and any(satt):
        koder = {int(v) for v in satt}
        uten = [nr for kode, nr in _AI.items() if kode not in koder] + ([135] if not koder & {4, 5} else []) + (list(_AI_NYE) if max(koder) < 20 else [])
        _TOMME[adresse] = {sted[nr] for nr in uten if nr in sted}
    for o in _TOMME.get(adresse, ()):
        if verdier.get(o) == 0:
            verdier[o] = None


# ------------------------------------------------------------------- who is it
class _Leser:
    """Blocks of registers, each asked for once. A block that is refused is empty: the device is not the one that has it. No block goes over
    an address the documents do not have, for there are units that refuse all of it then (Komfovent does)."""

    def __init__(self, client: "nm.ModbusClient", unit: int):
        self.client, self.unit, self.har, self.stille, self.feil = client, unit, {}, 0, ""

    async def blokk(self, kind: str, start: int, antall: int) -> List[int]:
        nk = (kind, start, antall)
        if nk not in self.har:
            self.har[nk] = []
            if self.stille < 2:                          # one that has stopped answering is not asked more
                try:
                    self.har[nk] = [v - 65536 if v > 32767 else v for v in await self.client.read_registers(self.unit, kind, start, antall)]
                except nm.ModbusException:
                    pass
                except nm.ModbusError as e:
                    self.stille, self.feil = self.stille + 1, str(e)
        return self.har[nk]


def _i(l: List[int], fra: int, til: int) -> bool:
    return bool(l) and all(fra <= v <= til for v in l)


def _luft(l: List[int], skala: int) -> bool:
    """Temperatures of an air handling unit: all within what a sensor gives, and two of them what air is."""
    return _i(l, -50 * skala, 130 * skala) and sum(1 for v in l if v and -45 * skala <= v <= 60 * skala) >= 2


def _dato(aar: int, maaned: int, dag: int) -> bool:
    return 2000 <= aar <= time.localtime().tm_year + 1 and 1 <= maaned <= 12 and 1 <= dag <= 31           # one that lost its clock is in 2000 again


async def _gold(l: _Leser) -> Optional[str]:
    hode = await l.blokk("input", 0, 15)
    if len(hode) == 15 and hode[0] == 25 and 10 <= hode[1] <= 19 and hode[2] in (0, 1):      # 25 is the controller, and 10 to 13 the kind of unit
        return "gold" if _luft(await l.blokk("input", 63, 7), 100) else None
    return None


async def _gold_cd(l: _Leser) -> Optional[str]:
    h, i = await l.blokk("holding", 0, 16), await l.blokk("input", 0, 24)
    s, t, st = await l.blokk("holding", 40, 4), await l.blokk("input", 27, 3), await l.blokk("input", 82, 2)
    if len(h) < 16 or len(i) < 24 or len(s) < 4 or len(t) < 3 or len(st) < 2 or not (0 < h[0] <= h[1] <= h[2] <= 20000 and 0 < h[4] <= h[5] <= h[6] <= 20000):
        return None
    if not (0 <= h[8] <= h[9] <= 750 and 0 <= h[12] <= h[13] <= 750 and s[2] < s[3] and _i(i[12:14], 0, 10000) and _i([i[0], i[2]], 0, 20000) and _luft(t, 100) and _i(s, 500, 6000)):
        return None
    return "compact" if _i(st, 2, 3) else "gold_cd" if min(st) >= 0 and 4 <= max(st) <= 120 else None     # the sizes of the fans: 02 and 03 are COMPACT, 04 to 120 are GOLD


async def _gold_ab(l: _Leser) -> Optional[str]:
    ur = await l.blokk("holding", 0, 7)                  # second, minute, hour, date, weekday, month and year, in that order
    if len(ur) < 7 or not (_i(ur[:2], 0, 59) and 0 <= ur[2] <= 23 and 1 <= ur[4] <= 7 and _dato(ur[6], ur[5], ur[3])):
        return None
    i = await l.blokk("input", 5, 20)                    # the last of them says which of the two is at the other end
    return {1: "gold_a", 2: "gold_b"}.get(i[19]) if len(i) == 20 and _i(i[2:7], 0, 1000) and _luft(i[7:12], 100) else None


# What the registers 17 to 61 of a Climatix can hold at the most. None of them is ever less than nothing.
_CLIMATIX_MEST = {17: 6, 18: 3, 19: 4, 20: 7, 21: 3, 22: 7, 23: 4, 24: 3, 25: 1, 26: 1, 27: 1, 28: 3, 29: 100, 30: 4, 31: 100, 33: 100, 34: 1, 35: 3, 36: 100, 37: 1, 38: 100, 39: 100, 40: 100, 41: 1, 42: 100, 43: 3,
                  44: 100, 45: 1, 46: 3, 47: 100, 48: 1, 49: 100, 50: 3, 52: 100, 53: 1, 54: 1, 55: 100, 57: 1, 58: 1, 59: 100, 60: 1, 61: 1}


async def _climatix(l: _Leser) -> Optional[str]:
    i = await l.blokk("input", 16, 45)
    if len(i) < 45 or not any(i) or any(not 0 <= i[nr - 17] <= mest for nr, mest in _CLIMATIX_MEST.items()):
        return None
    t = await l.blokk("input", 70, 12)                   # what is in control, and then eleven temperatures
    if len(t) < 12 or not 0 <= t[0] <= 16 or not _luft(t[1:], 10) or not (t[1] or t[2]):
        return None
    s = await l.blokk("holding", 19, 8)                  # the setpoints for comfort and economy, of which a unit has some and not all
    return "climatix" if len(s) == 8 and _i(s, 0, 500) and any(100 <= v <= 400 for v in s) else None


async def _corrigo3(l: _Leser) -> Optional[str]:
    h, i = await l.blokk("holding", 0, 19), await l.blokk("input", 0, 20)
    if len(h) < 19 or len(i) < 20:
        return None
    x, y = h[1:9], h[9:17]                               # the curve for outdoor compensation: eight outdoor temperatures that go up, and a setpoint for air to each
    return "corrigo3" if all(a < b for a, b in zip(x, x[1:])) and _i(x, -600, 500) and _i(y, 50, 400) and 0 <= i[2] <= 12 and _luft([i[0], i[6], i[8]], 10) else None


async def _corrigo45(l: _Leser) -> Optional[str]:
    alarm = await l.blokk("input", 0, 40)
    if len(alarm) < 40 or any(v not in (0, 1, 2, 3, 5, 7) for v in alarm) or alarm.count(1) < 20:         # the first registers are the alarms, one each, and 1 is no alarm
        return None
    if not _luft([v for v in await l.blokk("input", 290, 5) if v != 0], 10):
        return None
    # The two have their efficiency, their mode, their count of alarms and their setpoint in different places
    a, b, c, d, e = [await l.blokk("input", fra, n) for fra, n in ((395, 2), (428, 3), (433, 1), (460, 3), (465, 1))]
    er4 = len(a) == 2 and 0 <= a[0] <= 1200 and 0 <= a[1] <= 14 and _i(b, 0, 60) and _i(c, 50, 600)
    er5 = len(b) == 3 and 0 <= b[0] <= 13 and 0 <= b[1] <= 6 and b[2] in (0, 1) and _i(d, 0, 60) and _i(e, 50, 600)
    return "corrigo4" if er4 and not er5 else "corrigo5" if er5 and not er4 else None


async def _oj(l: _Leser) -> Optional[str]:
    ur = await l.blokk("holding", 49, 5)
    return "oj" if len(ur) == 5 and _dato(ur[0], ur[1], ur[2]) and _i(ur[3:4], 0, 23) and _i(ur[4:5], 0, 59) and _luft(await l.blokk("input", 19, 7), 100) else None


async def _komf5(l: _Leser) -> Optional[str]:
    h = await l.blokk("holding", 99, 32)
    if len(h) < 32 or not (1 <= h[0] <= 6 and _i([h[5], h[10], h[15], h[20], h[25]], 50, 400) and _i([h[27], h[28]], 0, 2) and 100 <= h[30] <= 5000):
        return None
    naa = await l.blokk("holding", 1999, 10)
    return "komfovent5" if len(naa) == 10 and naa[0] in (0, 1, 2) and _luft(naa[6:10], 10) else None


async def _komf6(l: _Leser) -> Optional[str]:
    h = await l.blokk("holding", 28, 3)
    return "komfovent6" if len(h) == 3 and _dato(h[1], h[2] >> 8, h[2] & 255) and h[0] >> 8 < 24 and h[0] & 255 < 60 and _luft(await l.blokk("holding", 901, 3), 10) else None


async def _flexit(l: _Leser) -> Optional[str]:
    h = await l.blokk("holding", 0, 12)
    return "flexit66" if len(h) == 12 and 15 <= h[0] <= h[1] <= h[2] <= 100 and 15 <= h[4] <= h[5] <= h[6] <= 100 and _i([h[3], h[7]], 1, 3) and 100 <= h[8] <= 300 and 50 <= h[9] <= 250 and 150 <= h[10] <= 450 \
        and _luft((await l.blokk("input", 9, 8))[:3], 10) else None


async def _save(l: _Leser) -> Optional[str]:
    h = await l.blokk("holding", 12101, 7)
    return "save" if len(h) == 7 and _luft([h[0], h[1], h[6]], 10) and _i(await l.blokk("holding", 2000, 1), 120, 300) and _i(await l.blokk("input", 1160, 1), 0, 12) else None


async def _daikin(l: _Leser) -> Optional[str]:
    """The first 38 registers mean the same on every MicroTech, whatever the machine: eight that say yes or no, what it is asked for, what it does. The
    numbers of the modes and of the status count from one, so nothing that answers 0 to all of it comes through. What is further out tells which of
    three rows it is."""
    h = await l.blokk("holding", 0, 38)
    if len(h) < 38 or not _i(h[:8], 0, 1) or not _i(h[8:10], 0, 2) or not (1 <= h[10] <= 5 and 1 <= h[14] <= 5 and 0 <= h[12] <= 1100 and 1 <= h[13] <= 1000 and h[11] and -300 <= h[11] <= 900 and 0 <= h[33] <= 4):
        return None
    vann = [h[15], h[16], h[18], h[19]]
    if not _i([v for v in vann if v != -32768], -500, 1300) or not any(10 <= v <= 900 for v in vann):
        return None
    k = await l.blokk("holding", 38, 4)                  # pressure and temperature of circuit 1, on those with a screw compressor
    if len(k) == 4 and min(k[0] & 65535, k[2] & 65535) >= 500 and _i([k[1], k[3]], -600, 1200):
        m = await l.blokk("holding", 315, 2)             # its units, and what kind of machine it is
        return "daikin" if len(m) == 2 and m[0] in (0, 1) and 0 <= m[1] <= 5 else None
    t, a, b = [await l.blokk("holding", nr, 1) for nr in (200, 299, 399)]     # which controller, and what each of the two circuits is doing
    if t and 1 <= t[0] <= 7:
        return "daikin_cz" if _i(a, 0, 3) else None
    return "daikin_mcq" if _i(t, 0, 0) and _i(a, 1, 4) and _i(b, 1, 4) and h[15] == 0 and h[19] == 0 else None


_PROVER = {"swegon": (_gold, _gold_cd, _gold_ab), "siemens": (_climatix, _daikin), "daikin": (_daikin, _climatix), "mcquay": (_daikin,), "climatix": (_climatix, _daikin), "iv produkt": (_climatix,), "regin": (_corrigo3, _corrigo45), "systemair": (_corrigo45, _corrigo3, _save), "exhausto": (_oj,), "oj": (_oj,), "komfovent": (_komf5, _komf6), "flexit": (_flexit,)}
_ALLE = (_gold, _corrigo3, _corrigo45, _climatix, _daikin, _flexit, _oj, _gold_ab, _komf6, _komf5, _save, _gold_cd)


async def kjenn_igjen(client: "nm.ModbusClient", unit: int, vendor: str = "") -> Optional[Dict[str, Any]]:
    """Which of the products this is, or nothing. A device that has said who made it is only held against what that maker makes, and one from a
    maker that is not in the list is left alone. At most twenty small questions, and only reads. ModbusError when it stops answering on the way: then nobody knows."""
    v, l = str(vendor or "").lower(), _Leser(client, unit)
    prover = next((p for k, p in _PROVER.items() if k in v), None) if v else _ALLE
    for prove in prover or ():
        hvem = await prove(l)
        if hvem:
            p = PRODUKTER[hvem]
            return {"kart": FORSTE + hvem, "leverandor": p["lev"], "produkt": p["navn"]}
        if l.stille >= 2:
            raise nm.ModbusError(l.feil)                 # it has stopped answering, and that is no no
    return None
