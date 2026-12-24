/* NABE - the dictionaries behind the schematic.

   Only data. The interpreter in nabe-skjema.js reads a point's name and
   description against these lists and fills in what it can from each: a
   component code in the tag (RT40, JV401), a word in the description
   ("tilluft", "supply air"), the tail of the name (_SP, .Feil), and the BACnet
   object type when nothing else says it.

   To teach NABE a new habit of naming, add a line here. Earlier lines win, so
   the narrow word goes above the wide one ("filtervakt" before "trykk").

   Every pattern is tested on text that has been lower-cased and had æøå kept,
   so write them in lower case. */
'use strict';

/* What the older and the newer Corrigo call alike. The newer has AI_, AO_ or DO_ in front of it. */
const REGIN_FORAN = /^(?:Vent(?:Actual|Settings)\.(?:Cor|A|S)_|Cor_)/, REGIN_SUM = [/(^|_)SumAlarm(\(\d\))?$/, /(^|_)SumAlarm[ABC]$/], CORRIGO = [
  [/^OutDoorTemp$/i, {art: 'temp', sted: 'ute', rolle: 'pv'}], [/^IntakeAirTemp$/i, {art: 'temp', sted: 'inntak', rolle: 'pv'}], [/^SupplyAirTemp$/i, {art: 'temp', sted: 'tilluft', rolle: 'pv'}],
  [/^SupplyPID_SetP$/i, {art: 'temp', sted: 'tilluft', rolle: 'sp'}], [/^ExtractAirTemp$/i, {art: 'temp', sted: 'avtrekk', rolle: 'pv'}], [/^ExhaustAirTemp$/i, {art: 'temp', sted: 'avkast', rolle: 'pv'}],
  [/^EfficiencyTemp$/i, {art: 'temp', sted: 'ettergjenvinner', rolle: 'pv'}], [/^RoomTemp$/i, {art: 'temp', sted: 'rom', rolle: 'pv'}], [/^Frostprot(ection)?Temp1?$/i, {art: 'temp', sted: 'batteriretur', hvor: 'varmebatteri', rolle: 'pv'}],
  [/^SAFPressure$/i, {art: 'trykk', sted: 'tilluft', rolle: 'pv'}], [/^EAFPressure$/i, {art: 'trykk', sted: 'avtrekk', rolle: 'pv'}], [/^SAF(Air)?Flow$/i, {art: 'mengde', sted: 'tilluft', rolle: 'pv'}], [/^EAF(Air)?Flow$/i, {art: 'mengde', sted: 'avtrekk', rolle: 'pv'}],
  [/^CO2(Sensor)?$/i, {art: 'co2', sted: 'avtrekk', rolle: 'pv'}], [/^HumidityDuct$/i, {art: 'fukt', sted: 'tilluft', rolle: 'pv'}], [/^HumidityRoom$/i, {art: 'fukt', sted: 'avtrekk', rolle: 'pv'}],
  [/^SAFStart1?$/i, {art: 'vifte', sted: 'tilluft', rolle: 'start'}], [/^EAFStart1?$/i, {art: 'vifte', sted: 'avtrekk', rolle: 'start'}], [/^SAFPID_SetP$/i, {art: 'vifte', sted: 'tilluft', rolle: 'sp'}], [/^EAFPID_SetP$/i, {art: 'vifte', sted: 'avtrekk', rolle: 'sp'}],
  [/^(Malf(unction)?_?SupplyAirFan|Malf_SAF1)$/i, {art: 'vifte', sted: 'tilluft', rolle: 'alarm'}], [/^(Malf(unction)?_?ExtractAirFan|Malf_EAF1)$/i, {art: 'vifte', sted: 'avtrekk', rolle: 'alarm'}], [/^Efficiency$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'virkningsgrad'}],
  [/^(MalfunctionP1Heater|Malf_pumpheater)$/i, {art: 'pumpe', hvor: 'varmebatteri', rolle: 'alarm'}], [/^(MalfunctionP1Cooler|Malf_pumpcooler)$/i, {art: 'pumpe', hvor: 'kjolebatteri', rolle: 'alarm'}], [/^(MalfunctionP1Exchanger|Malf_pumpexchanger|Rotationguardexchanger)$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'alarm'}],
  [/^FilterGuard1?(AI)?$/i, {art: 'filter', sted: 'inntak', rolle: 'alarm'}], [/^FilterGuard2(AI)?$/i, {art: 'filter', sted: 'avtrekk', rolle: 'alarm'}], [/^(ExternalFrostGuard|FrostRisk)$/i, {art: 'frost', hvor: 'varmebatteri', rolle: 'alarm'}],
  // What the drives have in their own registers. The unit says itself when one of them is an alarm, and it is not when it says so of none.
  [/^VVXFault$/i, {rolle: 'annet', si: ['Statuskode fra gjenvinneren', 'Status code of the recovery unit']}], [/^(SAF|EAF)\d*Fault$/i, {rolle: 'annet', si: ['Statuskode fra vifta', 'Status code of the fan']}],
  // Alarms by the list of the maker, with names that say so to nobody else. In such a list a guard that is on has tripped.
  [/^(TimeForService|LowEfficiency|SupplyAir(Max|Min)Limit|(Max|Min)LimitSupplyTemp|ExtraControllercontollError|Deicingpress(ure)?Guard)$/i, {rolle: 'alarm'}],
];

const SKJEMA_ORDBOK = {

  /* Two-letter component codes (TFM and what Norwegian plants use around it). */
  KODE: {
    RT: 'temp', RP: 'trykk', RD: 'difftrykk', RF: 'mengde', RH: 'fukt', RM: 'fukt',
    RY: 'kvalitet', RQ: 'kvalitet', RB: 'bevegelse', RE: 'effekt', RN: 'nivaa',
    JV: 'vifte', JP: 'pumpe', JK: 'kompressor',
    SB: 'ventil', SC: 'ventil', SA: 'ventil', SM: 'stengeventil',
    SK: 'spjeld', KA: 'spjeld', SQ: 'vav', SV: 'vav',
    LX: 'gjenvinner', LV: 'varmebatteri', LK: 'kjolebatteri', LR: 'radiator', LB: 'varmebatteri',
    QD: 'filter', QT: 'frost', QF: 'filter',
    IK: 'varmepumpe', IE: 'elkjel', IV: 'system', IB: 'kjel', IF: 'fjernvarme',
    OE: 'energimaaler', OF: 'energimaaler', OM: 'energimaaler',
    XZ: 'system', OU: 'system', OS: 'system', XS: 'system', XO: 'system', DI: 'system',
    FO: 'omformer', UP: 'system', LZ: 'system', NT: 'tank', LI: 'varmekabel', ML: 'avgasser',
    // TF is a sensor in the way of writing before TFM. SI has an overheat thermostat and a fire thermostat, as an electric heater in a duct has.
    TF: 'temp', SI: 'varmebatteri',
  },

  /* What a component is, said in words. Used when there is no code, and to
     correct a code that is used for several things (RY is both smoke and CO2). */
  TYPE: [
    // A dew point and the temperature a humidity sensor reports are about moisture, not the air temperature of the duct.
    [/dew\s*point|duggpunkt|humidity\s*temp/, 'fukt'],
    [/filtervakt|filter\s*guard|filter alarm|filter/, 'filter'],
    [/røyk|royk|smoke|brannspjeld/, 'royk'],
    [/co2|luftkvalitet|air quality|voc/, 'co2'],
    // A heat pump that takes the ice off itself defrosts, and guards nothing.
    [/frostvakt|frost\s*prot|frostfare|(?<!de[\s-]?)frost/, 'frost'],
    [/virkningsgrad|efficiency/, 'gjenvinner'],
    [/varmegjenvinn|gjenvinner|varmegj|heat\s*recovery|exchanger|\bexch|rotor|rotary|roterende|veksler luft|\brhx\b|\bphx\b|\bchx\b|\bhx\b|plate\s*exch/, 'gjenvinner'],
    [/varmebatteri|ettervarme|\bvb\b|el\s*[-_]?\s*batteri|heating\s*coil|heat\s*coil|\bheater\b|\bheatcv|heating y\d|re\s*-?\s*heat|pre\s*-?\s*heat|preheater|\bheat\s*(valve|input|output)\b|\bheat\s*water/, 'varmebatteri'],
    [/kjølebatteri|kjolebatteri|cooling\s*coil|cool\s*coil|\bcooler\b|\bcoolcv|cool\s*(input|output|valve|level)|\bcooling\b|\bchilled\b|\bcw\b|cool\w*\s*water/, 'kjolebatteri'],
    [/tilluftsvifte|avtrekksvifte|vifte|\bsaf\b|\beaf\b|\bfan\b|ventilator|\bmtr\s*fan|\bblower\b|\bmotor\b|\bmtr\b/, 'vifte'],
    [/sirkulasjonspumpe|sirk\.?\s*pumpe|(?<!varme)pumpe|\bpump(?!\s*varme)/, 'pumpe'],
    [/ekspansjon|expansion/, 'ekspansjon'],
    // What takes the air out of the water. «Avgass» alone is the flue gas of a boiler.
    [/avgassing|avgasser|degass|luftutskill/, 'avgasser'],
    [/stengeventil|serviceventil|sperreventil|avstengningsventil|shut-?off|isolation valve|isolasjonsventil/, 'stengeventil'],
    [/ventilmotor|reguleringsventil|varmeventil|ventil(?!asjon)|\bvalve/, 'ventil'],
    [/spjeldmotor|spjeld|\bdamper|\bdamp\b|\bbd\b|\bflap\b/, 'spjeld'],
    [/varmepumpe|\bvp\d|heat\s*pump/, 'varmepumpe'],
    [/el\.?\s*kjele?|elkjel|electric\s*boiler/, 'elkjel'],
    [/(gass|olje|bio|flis|pellets?)[\s-]*kjele?\b|\bkjele?\b|\b(gas|oil)?[\s-]*boiler\b/, 'kjel'],
    [/akkutank|akkumulator|buffer\s*tank|tank/, 'tank'],
    [/varmeveksler|veksler|heat\s*exchanger/, 'veksler'],
    [/energimåler|energimaler|energy\s*meter|måler\b/, 'energimaaler'],
    [/difftrykk|diff\.?\s*trykk|differential\s*pressure|\bdp\b|duct\s*pa\b/, 'difftrykk'],
    [/trykkgiver|trykk|pressure|\bpa\b/, 'trykk'],
    [/luftmengde|mengde|gjennomstrømning|air\s*flow|airflow|\bflow\b/, 'mengde'],
    [/fukt|humidity/, 'fukt'],
    [/temperaturføler|tempgiver|temperatur|temp\b|temp\.|temperature/, 'temp'],
    [/bevegelse|tilstedeværelse|tilstede|motion|presence|occupancy|\bpir\b/, 'bevegelse'],
    [/\blys\b|lysstyring|belysning|dimming|\blight/, 'lys'],
    [/(?<!tids)vindu(?!svifte)|(?<!time )\bwindow/, 'vindu'],
  ],

  /* Which coil or exchanger a point is about. Recovery first: "heat exchanger" is not a heating coil. */
  HVOR: [
    [/gjenvinn|recovery|exchanger|\bexch|rotor|rotary|\brhx\b|\bphx\b|\bchx\b|\bhx\b|veksler|\bexc\b/, 'gjenvinner'],
    [/pre\s*-?\s*heat|forvarme|prheat|\bphw|\bph\s+(fp|pmp|heat)/, 'forvarme'],
    [/re\s*-?\s*heat|ettervarme|\bht\s+rh\b|\brhw|\bel\.?\s*heater|electric\s*heater|elbatteri|el-?batteri/, 'ettervarme'],
    [/varmebatteri|heating\s*coil|heat\s*coil|\bheater\b|\bheatcv|heating y\d|\bheat\w*|varme|\bhw\b|\bht\b|combi/, 'varmebatteri'],
    [/kjølebatteri|kjolebatteri|cooling\s*coil|cool\s*coil|\bcooler\b|\bcoolcv|\bcool\w*|chill|\bcw\b|kj[øo]l|\bcl\b/, 'kjolebatteri'],
  ],

  /* Names a vendor builds from a prefix, with nothing to split on: BDInletRelPos, BVHeat1SetPrc.
     Tested on the name alone. `rolle` comes from the end of the name. */
  NAVN: [
    [/^BD(Inlet|Inl)/i, {art: 'spjeld', sted: 'inntak'}],
    [/^BDSupBak/i, {art: 'spjeld', sted: 'tilluft'}],
    [/^BDSup/i, {art: 'spjeld', sted: 'tilluft'}],
    [/^BDExhBak/i, {art: 'spjeld', sted: 'avkast'}],
    [/^BDExh/i, {art: 'spjeld', sted: 'avkast'}],
    [/^BDExt/i, {art: 'spjeld', sted: 'avtrekk'}],
    [/^BDRec/i, {art: 'spjeld', hvor: 'gjenvinner'}],
    [/^BD(Smoke|SMBP)/i, {art: 'spjeld', hvor: 'gjenvinner'}],
    [/^BD(ByPas|Dryin)/i, {art: 'spjeld', hvor: 'gjenvinner'}],
    [/^BVPrHeat/i, {art: 'ventil', hvor: 'forvarme'}],
    [/^BVHeat2/i, {art: 'ventil', hvor: 'ettervarme'}],
    [/^BVHeat1/i, {art: 'ventil', hvor: 'varmebatteri'}],
    [/^BV(Comb|Opt)/i, {art: 'ventil', hvor: 'varmebatteri'}],
    [/^BVCool/i, {art: 'ventil', hvor: 'kjolebatteri'}],
    [/^BVFlExc/i, {art: 'ventil', hvor: 'gjenvinner'}],
  ],
  /* The tail of an ETS group name in the pattern "563.9-303-RT601 HtrGn SDw" (the part after the code). */
  // The points of a room controller (SX601.Nr.Temperatur): one unit that carries the whole room, so the tail says what it is.
  ROMKONTROLL: [
    [/man$|_?am$|auto|feil|gruppe|alarm|natt|lav$|h[øo]y$|min$|max$|maks$/, {art: 'rompunkt', rolle: 'annet'}],
    [/^akt_?sp|^sp_?akt|^spk/, {art: 'temp', rolle: 'sp'}],
    [/^sp_?co2/, {art: 'co2', rolle: 'sp'}],
    [/^sp/, {art: 'rompunkt', rolle: 'annet'}],
    [/^temp|^rt\b|^romtemp/, {art: 'temp', rolle: 'pv'}],
    [/^varme|^heat/, {art: 'radiator', rolle: 'paadrag'}],
    [/^kj[øo]l|^cool/, {art: 'kjolebatteri', rolle: 'paadrag'}],
    [/^vav|^spj/, {art: 'vav', rolle: 'paadrag'}],
    [/^co2|^luftkval/, {art: 'co2', rolle: 'pv'}],
    [/^pir|^beveg|^tilst|^rb\b/, {art: 'bevegelse', rolle: 'pv'}],
    [/^lys|^light/, {art: 'lys', rolle: 'pv'}],
    [/^pers|^solskj|^blind/, {art: 'persienne', rolle: 'pv'}],
  ],
  /* The tail of a point in a room where nothing has a number: pRom.B114.RT_SP_AKT, 412.-SQ_Gn, s36042.Kantine.Vav. `slag` is what kind of
     point it has to be, for a letter or two is not much to go by. */
  ROMHALER: [
    [/^rt_?filtrert|_?(hyst|fors|afors)$|^(rt_?)?(sp|b)_?(natt|na|sb|spar|min|maks?|max|dz)|_dz_/, {art: 'rompunkt', rolle: 'annet'}],
    [/^(rt_?)?sp_?(akt|arb)$|^(akt|arb)_?sp$|^spk$|^(rt_?)?wsp$/, {art: 'temp', rolle: 'sp', slag: 'tall'}],
    [/^(rt_?)?sp(_?(kf|dag|komf\w*))?$|^(rt_?)?b_?dag$/, {art: 'temp', rolle: 'sp', slag: 'tall'}],
    [/^(rt|romtemp\w*)(_?(pv|mv\d?))?$/, {art: 'temp', rolle: 'pv', slag: 'tall'}],
    [/^(ry|co2)_?sp$|^sp_?co2$/, {art: 'co2', rolle: 'sp', slag: 'tall'}],
    [/^(ry|co2)(_?(pv|mv\d?))?$/, {art: 'co2', rolle: 'pv', slag: 'tall'}],
    [/^varm$|^sb_?(varm|au|ao|gn|c|pos)$/, {art: 'radiator', rolle: 'paadrag', slag: 'tall'}],
    [/^kj[øo]l$/, {art: 'kjolebatteri', rolle: 'paadrag', slag: 'tall'}],
    [/^(ka_?)?vav$|^sq_?(gn|pos|au|ao|c)$/, {art: 'vav', rolle: 'paadrag', slag: 'tall'}],
    [/^sq_?(flow|m3h)$/, {art: 'mengde', rolle: 'pv', slag: 'tall'}],
    [/^sq_?sp$/, {art: 'rompunkt', rolle: 'annet'}],
    [/^(sb|sq|vav)_?(auto|am)$|^auto$/, {art: 'ventil', rolle: 'vender', slag: 'annet'}],
    [/^(sb|sq|vav)_?man\w*$|^man(uell)?$/, {art: 'ventil', rolle: 'manuell'}],
    [/^(rb|pir)(_?(d|di|pv))?$|^room_guests$/, {art: 'bevegelse', rolle: 'pv'}],
    // The card in the holder by the door of a hotel room.
    [/^kort$/, {art: 'bevegelse', rolle: 'pv', slag: 'annet'}],
    [/^vindu\w*$/, {art: 'vindu', rolle: 'pv', slag: 'annet'}],
    [/^lux$/, {art: 'lux', rolle: 'pv', slag: 'tall'}],
    [/^lys[_.]?(bo|do|status|d|drift)$/, {art: 'lys', rolle: 'pv'}],
    [/^lys[_.]?(am|auto)$/, {art: 'lys', rolle: 'vender'}],
  ],
  KNXHALE: [
    // Faults and settings of the room first, so that they are not taken for the reading they are about. «VAV Fraluft 1=feil / 0=ok» is a fault
    // with its key in the name, and a motor that has let go of its damper is one too: the room gets what air it gets.
    [/[01]\s*=\s*feil|overbelastning|kortslutning|motor\s+frakoblet|^feil\b|\bfeil$|\balarm$/, {art: 'rompunkt', rolle: 'alarm'}],
    [/nattsenk|^natt\b|nytt\s+setpunkt|min\s+spjeld|maks\s+spjeld|serviceinfo|frakoblet|opp\s*ned|^step\b|master|^scene/, {art: 'rompunkt', rolle: 'annet'}],
    [/^er-temperatur|^temp\w*\s+er-?verdi|^romtemp|^temperatur$/, {art: 'temp', rolle: 'pv'}],
    [/^(akt\w*\s+)?sp\s+temperatur|^varme\s+aktuelt\s+setpunkt|^aktuelt\s+set?tpunkt/, {art: 'temp', rolle: 'sp'}],
    // What the actuator on the radiator is told, or where it stands.
    [/^(htrgn|htr\s*gn)\b|^varme\s+(ventilposisjon|p[åa]drag)/, {art: 'radiator', rolle: 'paadrag'}],
    [/^kj[øo]ling\s+p[åa]drag|^clgn\b|^cool\w*gn\b/, {art: 'kjolebatteri', rolle: 'paadrag'}],
    [/solavskjerming (opp|stepp)|aktiver a?u?tomatikk/, {art: 'rompunkt', rolle: 'annet'}],
    [/persienne|sola?v?skjerm|jalousi|rullegardin|blind|sunblind/, {art: 'persienne', rolle: 'pv'}],
    [/^vavgn\b|^vav\s+p[åa]drag|vav.*luftmengde\s*%|vav\s+status\s*%/, {art: 'vav', rolle: 'paadrag'}],
    [/vav.*luftmengde.*m3\/[sh]/, {art: 'mengde', rolle: 'pv'}],
    [/^er-verdi\s*co|^co2\s+er-?verdi/, {art: 'co2', rolle: 'pv'}],
    [/^co2\s+set?tpunkt|^sp\s+co/, {art: 'co2', rolle: 'sp'}],
    [/^co2\s+p[åa]drag/, {art: 'vav', rolle: 'paadrag'}],
    [/^er-lux/, {art: 'lux', rolle: 'pv'}],
    [/^sp\s+lux/, {art: 'lux', rolle: 'sp'}],
    // building-room-what: "lys bevegelse SD" is the sensor, "lys status sone 1 SD" and "lys sone 1 SW status SD" is the light itself
    [/bevegelse(?!.*(lavt|høyt))|^gn\s+tilstd|tilstede/, {art: 'bevegelse', rolle: 'pv'}],
    [/^lys.*(status|dim)/, {art: 'lys', rolle: 'pv'}],
    [/^vindu/, {art: 'vindu', rolle: 'pv'}],
  ],
  NAVNROLLE: [[/RelPos$/i, 'paadrag'], [/(SetPrc|SetPos)$/i, 'manuell']],

  /* A controller from a factory calls its points the same in every plant it is sent to, and among two thousand of them the twenty that are the
     plant are these. `merke` is what no other maker writes: three of them, and it is known who made it. Only then is the list looked in, and what
     is not in it is a setting, a limit or something worked out, and no part of the plant. A Corrigo stood with SAFLowSpeedPressure as what the
     fan gave and the two CO2 limits as sensors in the extract, a GOLD with the four points of a curve as four temperatures in the intake, and
     a chiller as an air handler.
     The name is there whether the part was bought or not. `valgfri` is drawn when it does something, or has done: `timer` is how long it has
     run, or whatever else tells that it is there. `over0` counts only when it reads more than nothing. `null0`: a 0 is an input with nothing on it.
     `type` is the kind of recovery it tells of, and `si` what it is when that is no part of a drawing. `volt`: the output is 0 to 10 V where the
     unit gives none, and `mb` that over Modbus the register is there whether the part is or not. `nest` is the next best: it counts where the
     first one reads nothing, and `over` a state that is an alarm when it is above that number, which `al` is what to call. `foran` is what a list from the maker has in front of the name, `ogsaa` a second part the same point speaks for, and `sum` the alarms
     that stand whenever one of the others does, the widest first. */
  FABRIKK: {
    // Regin Corrigo with the older names, 2.x and 3.x. What it gives its valves and fans is volts on BACnet and per cent on Modbus, so the fans are read
    // by what their regulators give, in per cent on both.
    corrigo3: {navn: 'Regin Corrigo', null0: true, sum: REGIN_SUM, foran: REGIN_FORAN, merke: /^(Cor_|VentActual\.Cor_|VentSettings\.Cor_|(SAF|EAF)(Full|Half)speed(Pressure|AirFlow)|(Heat|Cool|Exch)Coil(AutoMode|Manual)|(Heat|Cool|Exch)CV1(\(\d\))?$|(SAF|EAF)FrequenceAutoMode)/, uten: /\(\d\)$/, liste: [...CORRIGO,
      [/^SAFPID_Output$/i, {art: 'vifte', sted: 'tilluft', rolle: 'paadrag'}], [/^EAFPID_Output$/i, {art: 'vifte', sted: 'avtrekk', rolle: 'paadrag'}], [/^SAF$/, {art: 'vifte', sted: 'tilluft', rolle: 'annet', volt: true}], [/^EAF$/, {art: 'vifte', sted: 'avtrekk', rolle: 'annet', volt: true}],
      [/^HeatCV1$/i, {art: 'ventil', hvor: 'varmebatteri', rolle: 'paadrag', volt: true}], [/^CoolCV1$/i, {art: 'ventil', hvor: 'kjolebatteri', rolle: 'paadrag', volt: true}], [/^ExchCV1$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'paadrag', volt: true}],
      [/^HeatPumpStart$/i, {art: 'pumpe', hvor: 'varmebatteri', rolle: 'start'}], [/^CoolPumpStart$/i, {art: 'pumpe', hvor: 'kjolebatteri', rolle: 'start'}], [/^ExchPumpStart$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'start'}]]},
    // The newer one, 4 and 5, which Systemair sells as Access. Its outputs are steps in a sequence, and as delivered the first is heat, the second recovery and the third cooling.
    corrigo: {navn: 'Regin Corrigo', null0: true, sum: REGIN_SUM, foran: REGIN_FORAN, merke: /^(VentActual\.A_|VentSettings\.S_|(AI|AO)_(OutDoorTemp|SupplyAirTemp|ExtractAirTemp|ExhaustAirTemp|SAF|EAF|SAFFlow|EAFFlow|SAFPressure|EAFPressure|SeqY\d+|SequenceY\d+)(\(\d\))?$|DO_(SeqPump|SAFStart|EAFStart)|(SAF|EAF)(Low|Normal|High)speed)/i, uten: /^(?:AI|AO|DO)_|\(\d\)$/g, liste: [...CORRIGO,
      [/^SAF$/, {art: 'vifte', sted: 'tilluft', rolle: 'paadrag'}], [/^EAF$/, {art: 'vifte', sted: 'avtrekk', rolle: 'paadrag'}],
      [/^Seq(uence)?Y1$/i, {art: 'varmebatteri', hvor: 'varmebatteri', rolle: 'paadrag', valgfri: true}], [/^Seq(uence)?Y2$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'paadrag'}], [/^Seq(uence)?Y3$/i, {art: 'kjolebatteri', hvor: 'kjolebatteri', rolle: 'paadrag', valgfri: true}],
      [/^SeqPumpY1$/i, {art: 'pumpe', hvor: 'varmebatteri', rolle: 'start', valgfri: true}], [/^SeqPumpY3$/i, {art: 'pumpe', hvor: 'kjolebatteri', rolle: 'start', valgfri: true}], [/^PreHeat$/i, {art: 'varmebatteri', hvor: 'forvarme', rolle: 'paadrag', valgfri: true}]]},
    // Swegon GOLD, by the names it shows and by those it has inside.
    gold: {navn: 'Swegon GOLD', null0: true, sum: [/^[AB]-alarm active$/i, /^Active alarm group \d+$/i, /^Present tripped alarm$/i], merke: /^(Heat exch\. level$|[SE]A VAV |RHX|PHX|MIRU|SMART Link|SA AHU filter|EA AHU filter|Xzone|PTH_[SE]A_|EC_[SE]A_Master|TR_[A-Z]+_|HX_)/, liste: [
      [/^(Outdoor temperature|DS_OA_Internal_Temp)$/i, {art: 'temp', sted: 'ute', rolle: 'pv'}], [/^(SA temperature|DS_SA_Temp)$/i, {art: 'temp', sted: 'tilluft', rolle: 'pv'}], [/^SA temp regulator$/i, {art: 'temp', sted: 'tilluft', rolle: 'sp'}],
      [/^(EA temperature( RX| PX\/CX| SD)?|DS_EA_Temp)$/i, {art: 'temp', sted: 'avtrekk', rolle: 'pv'}], [/^EA temp regulator$/i, {art: 'temp', sted: 'avtrekk', rolle: 'sp'}], [/^Exhaust air temperature$/i, {art: 'temp', sted: 'avkast', rolle: 'pv'}],
      [/^(SA duct pressure|PTH_SA_DuctPress)$/i, {art: 'trykk', sted: 'tilluft', rolle: 'pv'}], [/^SA duct pressure regulator$/i, {art: 'trykk', sted: 'tilluft', rolle: 'sp'}], [/^(EA duct pressure|PTH_EA_DuctPress)$/i, {art: 'trykk', sted: 'avtrekk', rolle: 'pv'}], [/^EA duct pressure regulator$/i, {art: 'trykk', sted: 'avtrekk', rolle: 'sp'}],
      [/^(SA air flow|SA_Flow)$/i, {art: 'mengde', sted: 'tilluft', rolle: 'pv'}], [/^SA air flow regulator$/i, {art: 'mengde', sted: 'tilluft', rolle: 'sp'}], [/^(EA air flow|EA_Flow)$/i, {art: 'mengde', sted: 'avtrekk', rolle: 'pv'}], [/^EA air flow regulator$/i, {art: 'mengde', sted: 'avtrekk', rolle: 'sp'}],
      [/^(SA fan level|EC_SA_Master_PercentOut)$/i, {art: 'vifte', sted: 'tilluft', rolle: 'paadrag'}], [/^(EA fan level|EC_EA_Master_PercentOut)$/i, {art: 'vifte', sted: 'avtrekk', rolle: 'paadrag'}],
      [/^(SA AHU filter pressure level|PTH_SA_FiltPress)$/i, {art: 'filter', sted: 'inntak', rolle: 'pv'}], [/^(EA AHU filter pressure level|PTH_EA_FiltPress)$/i, {art: 'filter', sted: 'avtrekk', rolle: 'pv'}],
      [/^SA pre-?filter pressure level$/i, {art: 'filter', sted: 'inntak', nr: 2, rolle: 'pv', over0: true}], [/^EA pre-?filter pressure level$/i, {art: 'filter', sted: 'avtrekk', nr: 2, rolle: 'pv', over0: true}], [/^SA end-?filter pressure level$/i, {art: 'filter', sted: 'tilluft', rolle: 'pv', over0: true}],
      [/^(RHX operation level|RX_PercentOut)$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'paadrag', type: 'rotor'}], [/^Heat exch\. level$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'paadrag'}], [/^Heat exchanger regulator level$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'paadrag', nest: true}], [/^(RHX\/PHX\/CHX efficiency|HX_ETA_UserRead)$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'virkningsgrad'}],
      [/^(PX exchanger damper \d output|PHX-\d (damper \d|bypass) output)$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'timer', type: 'kryss'}], [/^CHX-\d (pump|valve) output$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'timer', type: 'vaeske'}],
      [/^(Re-?heat output level|HT_RH_LinearOutputSignal)$/i, {art: 'varmebatteri', hvor: 'varmebatteri', rolle: 'paadrag', valgfri: true}], [/^Re-?heat (operation time|coil type)$/i, {art: 'varmebatteri', hvor: 'varmebatteri', rolle: 'timer', valgfri: true}], [/^(Re-?heat anti frost temp\/overheat input|DS_FP_Temp)$/i, {art: 'temp', sted: 'batteriretur', hvor: 'varmebatteri', rolle: 'pv'}],
      [/^(Cool output level|CL_RC_LinearOutputSignal)$/i, {art: 'kjolebatteri', hvor: 'kjolebatteri', rolle: 'paadrag', valgfri: true}], [/^Cool (operation time|coil type)$/i, {art: 'kjolebatteri', hvor: 'kjolebatteri', rolle: 'timer', valgfri: true}], [/^Cool water temperature$/i, {art: 'temp', sted: 'batteriretur', hvor: 'kjolebatteri', rolle: 'pv'}],
      [/^Pre-?heat output level$/i, {art: 'varmebatteri', hvor: 'forvarme', rolle: 'paadrag', valgfri: true}], [/^Pre-?heat operation time$/i, {art: 'varmebatteri', hvor: 'forvarme', rolle: 'timer', valgfri: true}],
      [/^Damper operation active$/i, {art: 'spjeld', sted: 'inntak', rolle: 'drift'}], [/^CO2 level$/i, {art: 'co2', sted: 'avtrekk', rolle: 'pv'}], [/^EA humidity level$/i, {art: 'fukt', sted: 'avtrekk', rolle: 'pv'}], [/^SA humidity level$/i, {art: 'fukt', sted: 'tilluft', rolle: 'pv'}], [/^Alarm \d+(:\d+)?\b/i, {rolle: 'alarm'}]]},
    komfovent: {navn: 'Komfovent', null0: true, merke: /^((AQC|OCV|MTC|OVR|SNC|OOD|REC) [A-Z]|(Water (heater|cooler)|El\. heater|Heat exchanger|Exhaust fan|DX|Outdoor air damper) level$)/i, liste: [
      [/^Outdoor air temperature$/i, {art: 'temp', sted: 'ute', rolle: 'pv'}], [/^Supply air temperature$/i, {art: 'temp', sted: 'tilluft', rolle: 'pv'}], [/^Extract air temperature$/i, {art: 'temp', sted: 'avtrekk', rolle: 'pv'}], [/^Exhaust air temperature$/i, {art: 'temp', sted: 'avkast', rolle: 'pv'}],
      [/^Water temperature$/i, {art: 'temp', sted: 'batteriretur', hvor: 'varmebatteri', rolle: 'pv'}], [/^Supply air flow$/i, {art: 'mengde', sted: 'tilluft', rolle: 'pv'}], [/^Extract air flow$/i, {art: 'mengde', sted: 'avtrekk', rolle: 'pv'}],
      [/^Outdoor air filter pressure$/i, {art: 'filter', sted: 'inntak', rolle: 'pv'}], [/^Extract air filter pressure$/i, {art: 'filter', sted: 'avtrekk', rolle: 'pv'}], [/^Supply fan level$/i, {art: 'vifte', sted: 'tilluft', rolle: 'paadrag'}], [/^Exhaust fan level$/i, {art: 'vifte', sted: 'avtrekk', rolle: 'paadrag'}],
      [/^Heat exchanger level$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'paadrag'}], [/^Heat exchanger thermal efficiency$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'virkningsgrad'}], [/^Outdoor air damper level$/i, {art: 'spjeld', sted: 'inntak', rolle: 'paadrag'}], [/^Exhaust air damper level$/i, {art: 'spjeld', sted: 'avkast', rolle: 'paadrag'}],
      [/^Water heater level$/i, {art: 'ventil', hvor: 'varmebatteri', rolle: 'paadrag'}], [/^Water heating pump$/i, {art: 'pumpe', hvor: 'varmebatteri', rolle: 'start'}], [/^Water cooler level$/i, {art: 'ventil', hvor: 'kjolebatteri', rolle: 'paadrag', valgfri: true}], [/^Water cooling pump$/i, {art: 'pumpe', hvor: 'kjolebatteri', rolle: 'start', valgfri: true}],
      [/^El\. heater level$/i, {art: 'varmebatteri', hvor: 'ettervarme', rolle: 'paadrag', valgfri: true}], [/^DX level$/i, {art: 'kjolebatteri', hvor: 'kjolebatteri', rolle: 'paadrag', valgfri: true}], [/^Air quality$/i, {art: 'co2', sted: 'avtrekk', rolle: 'pv'}], [/^Supply air humidity$/i, {art: 'fukt', sted: 'tilluft', rolle: 'pv'}],
      [/^Supply air pressure$/i, {art: 'trykk', sted: 'tilluft', rolle: 'pv'}], [/^Extract air pressure$/i, {art: 'trykk', sted: 'avtrekk', rolle: 'pv'}], [/^Supply temperature setpoint$/i, {art: 'temp', sted: 'tilluft', rolle: 'sp'}], [/^Extract temperature setpoint$/i, {art: 'temp', sted: 'avtrekk', rolle: 'sp'}],
      [/^Supply air flow setpoint$/i, {art: 'mengde', sted: 'tilluft', rolle: 'sp'}], [/^Extract air flow setpoint$/i, {art: 'mengde', sted: 'avtrekk', rolle: 'sp'}], [/^(Outdoor air )?filter impurity$/i, {art: 'filter', sted: 'inntak', rolle: 'pv'}], [/^Extract air filter impurity$/i, {art: 'filter', sted: 'avtrekk', rolle: 'pv'}]]},
    // OJ Air2, the controller many build into their units. Exhausto sells it as EXcon. The names are from what OJ has written of it.
    oj: {navn: 'OJ Air2', null0: true, sum: [/^AlrActive$/], merke: /^(SWTC_|SW_(Out|Month)|HW2?_Frz|FCsupMtr|FCextMtr|ECsupMtr|BattEXC|Alr_Released|Ht2|FlwTmpCmp)/, liste: [
      [/^OutDoorTemp$/, {art: 'temp', sted: 'ute', rolle: 'pv'}], [/^SupTemp$/, {art: 'temp', sted: 'tilluft', rolle: 'pv'}], [/^SupTempRegSet$/, {art: 'temp', sted: 'tilluft', rolle: 'sp'}], [/^ExtTemp$/, {art: 'temp', sted: 'avtrekk', rolle: 'pv'}], [/^ExtTempRegSet$/, {art: 'temp', sted: 'avtrekk', rolle: 'sp'}],
      [/^ExhaustTemp$/, {art: 'temp', sted: 'avkast', rolle: 'pv'}], [/^EfficiencyTemp$/, {art: 'temp', sted: 'ettergjenvinner', rolle: 'pv'}], [/^RoomTemp$/, {art: 'temp', sted: 'rom', rolle: 'pv'}],
      [/^HW1?_?BattTemp$/, {art: 'temp', sted: 'batteriretur', hvor: 'varmebatteri', rolle: 'pv'}], [/^HW2_?BattTemp$/, {art: 'temp', sted: 'batteriretur', hvor: 'ettervarme', rolle: 'pv'}],
      [/^SupDuctPa$/, {art: 'trykk', sted: 'tilluft', rolle: 'pv'}], [/^SupDuctPaRgSet$/, {art: 'trykk', sted: 'tilluft', rolle: 'sp'}], [/^ExtDuctPa$/, {art: 'trykk', sted: 'avtrekk', rolle: 'pv'}], [/^ExtDuctPaRgSet$/, {art: 'trykk', sted: 'avtrekk', rolle: 'sp'}],
      [/^SupFlow$/, {art: 'mengde', sted: 'tilluft', rolle: 'pv'}], [/^SupFlowRegSet$/, {art: 'mengde', sted: 'tilluft', rolle: 'sp'}], [/^ExtFlow$/, {art: 'mengde', sted: 'avtrekk', rolle: 'pv'}], [/^ExtFlowRegSet$/, {art: 'mengde', sted: 'avtrekk', rolle: 'sp'}],
      [/^SupMotorSet$/, {art: 'vifte', sted: 'tilluft', rolle: 'paadrag'}], [/^SupMotorON$/, {art: 'vifte', sted: 'tilluft', rolle: 'drift'}], [/^SupMotorAlarm$/, {art: 'vifte', sted: 'tilluft', rolle: 'alarm'}],
      [/^ExtMotorSet$/, {art: 'vifte', sted: 'avtrekk', rolle: 'paadrag'}], [/^ExtMotorON$/, {art: 'vifte', sted: 'avtrekk', rolle: 'drift'}], [/^ExtMotorAlarm$/, {art: 'vifte', sted: 'avtrekk', rolle: 'alarm'}],
      [/^SupFiltPaAvr$/, {art: 'filter', sted: 'inntak', rolle: 'pv'}], [/^FiltSupAlarm$/, {art: 'filter', sted: 'inntak', rolle: 'alarm'}], [/^ExtFiltPaAvr$/, {art: 'filter', sted: 'avtrekk', rolle: 'pv'}], [/^FiltExtAlarm$/, {art: 'filter', sted: 'avtrekk', rolle: 'alarm'}],
      [/^SupFilt2PaAvr$/, {art: 'filter', sted: 'tilluft', rolle: 'pv', over0: true}], [/^FiltSup2Alarm$/, {art: 'filter', sted: 'tilluft', rolle: 'alarm'}], [/^ExtFilt2PaAvr$/, {art: 'filter', sted: 'avtrekk', nr: 2, rolle: 'pv', over0: true}], [/^FiltExt2Alarm$/, {art: 'filter', sted: 'avtrekk', nr: 2, rolle: 'alarm'}],
      [/^HeatEXCPower$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'paadrag'}], [/^EXCActualEff$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'virkningsgrad'}], [/^(EXC_RotAlarm|AlrEXCEffToLow)$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'alarm'}],
      [/^EXC_Type$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'timer', type: 'rotor'}], [/^BattEXC_(PumpRE|Temp)$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'timer', type: 'vaeske'}],
      [/^HeatPower$/, {art: 'varmebatteri', hvor: 'varmebatteri', rolle: 'paadrag', valgfri: true}], [/^EXC_ON$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'drift'}], [/^HW1?_?FrostAlr$/, {art: 'frost', hvor: 'varmebatteri', rolle: 'alarm'}], [/^Heat2Power$/, {art: 'varmebatteri', hvor: 'ettervarme', rolle: 'paadrag', valgfri: true}],
      [/^(PHeatPower|PH_HeatPower)$/, {art: 'varmebatteri', hvor: 'forvarme', rolle: 'paadrag', valgfri: true}], [/^(PHeatTempAir|PHWMTemp)$/, {art: 'varmebatteri', hvor: 'forvarme', rolle: 'timer', valgfri: true}],
      [/^CoolPower$/, {art: 'kjolebatteri', hvor: 'kjolebatteri', rolle: 'paadrag', valgfri: true}], [/^Cool_RE1$/, {art: 'kjolebatteri', hvor: 'kjolebatteri', rolle: 'timer', valgfri: true}], [/^Cool_SumAlarm$/, {art: 'kjolebatteri', hvor: 'kjolebatteri', rolle: 'alarm'}],
      [/^BVHeat1RelPos$/, {art: 'ventil', hvor: 'varmebatteri', rolle: 'paadrag', over0: true}], [/^BVCoolRelPos$/, {art: 'ventil', hvor: 'kjolebatteri', rolle: 'paadrag', over0: true}], [/^BVHeat2RelPos$/, {art: 'ventil', hvor: 'ettervarme', rolle: 'paadrag', over0: true}], [/^BVPrHeatRelPos$/, {art: 'ventil', hvor: 'forvarme', rolle: 'paadrag', over0: true}],
      [/^StatInleRel$/, {art: 'spjeld', sted: 'inntak', rolle: 'drift'}], [/^BDInletRelPos$/, {art: 'spjeld', sted: 'inntak', rolle: 'paadrag', over0: true}], [/^ExhDamperSig$/, {art: 'spjeld', sted: 'avkast', rolle: 'drift'}], [/^BDExhauRelPos$/, {art: 'spjeld', sted: 'avkast', rolle: 'paadrag', over0: true}],
      [/^CO2_ppmMeas$/, {art: 'co2', sted: 'avtrekk', rolle: 'pv'}], [/^Humid_ActRHSup$/, {art: 'fukt', sted: 'tilluft', rolle: 'pv'}], [/^Humid_ActRHExt$/, {art: 'fukt', sted: 'avtrekk', rolle: 'pv'}]]},
    // The air handler application Siemens has made for Climatix, which several makers of units go out from.
    climatix: {navn: 'Siemens Climatix', null0: true, sum: [/^AlmOut(High|Low)$/, /^AlmCl[0-3]$/, /^(Fan alarm|FilterAlm)$/], merke: /^(SplyFan(CtrLoop|Spv|DevAlm|ActSpv)|ExhFan(CtrLoop|Spv|DevAlm|ActSpv)|HrecAdj|SuCmpTmp|WiCmpTmp|TmpCasc|ActCascSpv|ActMainSpv|OpModeBms|OpModeAutoMan)/, liste: [
      [/^OutTmp$/, {art: 'temp', sted: 'ute', rolle: 'pv'}], [/^SupplyTmp$/, {art: 'temp', sted: 'tilluft', rolle: 'pv'}], [/^ActCascSpvHtg$/, {art: 'temp', sted: 'tilluft', rolle: 'sp'}], [/^(ExtractTmp|ReturnAirTmp)$/, {art: 'temp', sted: 'avtrekk', rolle: 'pv'}], [/^ExhaustTmp$/, {art: 'temp', sted: 'avkast', rolle: 'pv'}], [/^HrecSupplyTmp$/, {art: 'temp', sted: 'ettergjenvinner', rolle: 'pv'}], [/^RoomTmp$/, {art: 'temp', sted: 'rom', rolle: 'pv'}],
      [/^(Heating frost temperature)$/, {art: 'temp', sted: 'batteriretur', hvor: 'varmebatteri', rolle: 'pv'}], [/^Heating 2 frost temperature$/, {art: 'temp', sted: 'batteriretur', hvor: 'ettervarme', rolle: 'pv'}],
      [/^SupplyPrs$/, {art: 'trykk', sted: 'tilluft', rolle: 'pv'}], [/^(ExtractPrs|ReturnPrs)$/, {art: 'trykk', sted: 'avtrekk', rolle: 'pv'}], [/^SupplyFlow$/, {art: 'mengde', sted: 'tilluft', rolle: 'pv'}], [/^(ExhaustFlow|ExtractFlow|ReturnFlow)$/, {art: 'mengde', sted: 'avtrekk', rolle: 'pv'}],
      [/^SplyFanVarPos$/, {art: 'vifte', sted: 'tilluft', rolle: 'paadrag'}], [/^SplyFanActSpv$/, {art: 'vifte', sted: 'tilluft', rolle: 'sp'}], [/^(SplyFanAlm|MB_SplyFanAlm|SplyFanDevAlmAlm)$/, {art: 'vifte', sted: 'tilluft', rolle: 'alarm'}],
      [/^ExhFanVarPos$/, {art: 'vifte', sted: 'avtrekk', rolle: 'paadrag'}], [/^ExhFanActSpv$/, {art: 'vifte', sted: 'avtrekk', rolle: 'sp'}], [/^(ExhFanAlm|MB_ExhFanAlm|ExhFanDevAlmAlm)$/, {art: 'vifte', sted: 'avtrekk', rolle: 'alarm'}],
      [/^(SplyFil(ter)?Alm|Supply filter (pressure|alarm.*))$/, {art: 'filter', sted: 'inntak', rolle: 'alarm'}], [/^((Extr|Exh)Fil(ter)?Alm|Exhaust filter (pressure|alarm.*))$/, {art: 'filter', sted: 'avtrekk', rolle: 'alarm'}], [/^(DamperOutOnOff|DamperSplyOnOff)$/, {art: 'spjeld', sted: 'inntak', rolle: 'start'}], [/^DamperExhOnOff$/, {art: 'spjeld', sted: 'avkast', rolle: 'start'}],
      [/^HrecPos$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'paadrag', mb: true}], [/^HrecEff$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'virkningsgrad'}], [/^(MB_HRecAlm|HRecAlm|Heat recovery (feedback )?alarm)$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'alarm'}],
      [/^HrecDampPos$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'timer', type: 'kryss'}], [/^Heat recovery water temperature$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'timer', type: 'vaeske'}], [/^MB_HRecRotorSpeed$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'timer', type: 'rotor'}],
      [/^HeatingPos$/, {art: 'varmebatteri', hvor: 'varmebatteri', rolle: 'paadrag', mb: true}], [/^HeatingPmpCmdOnOff$/, {art: 'pumpe', hvor: 'varmebatteri', rolle: 'start', mb: true}], [/^HtgPmpAlm$/, {art: 'pumpe', hvor: 'varmebatteri', rolle: 'alarm'}], [/^(HtgFrstDtctr|HtgFrstAlm)$/, {art: 'frost', hvor: 'varmebatteri', rolle: 'alarm'}],
      [/^ElectricalHtgPos$/, {art: 'varmebatteri', hvor: 'ettervarme', rolle: 'paadrag', valgfri: true}], [/^Heating 2 output signal$/, {art: 'varmebatteri', hvor: 'ettervarme', rolle: 'paadrag', valgfri: true}], [/^PreHtgPos$/, {art: 'varmebatteri', hvor: 'forvarme', rolle: 'paadrag', valgfri: true}],
      [/^CoolingPos$/, {art: 'kjolebatteri', hvor: 'kjolebatteri', rolle: 'paadrag', valgfri: true}], [/^CoolingPmpCmdOnOff$/, {art: 'pumpe', hvor: 'kjolebatteri', rolle: 'start', valgfri: true}], [/^EnergyClgYear$/, {art: 'kjolebatteri', hvor: 'kjolebatteri', rolle: 'timer', valgfri: true}],
      [/^AirQ(lty|uality)$/, {art: 'co2', sted: 'avtrekk', rolle: 'pv'}], [/^(Supply air hum relative|SplyHumidity)$/, {art: 'fukt', sted: 'tilluft', rolle: 'pv'}], [/^(Room humidity relative|RoomHum)$/, {art: 'fukt', sted: 'avtrekk', rolle: 'pv'}],
      [/^AlmCl[0-3]$/, {rolle: 'alarm', over: 1}], [/^(AlmOut(High|Low)|RefDetrLeak(Sply|Extr))$|Alm\d?$|\balarm$/, {rolle: 'alarm'}]]},
    // Flexit, by the names in the list for its Modbus adapter. Both fans run at the same step, and that is all it says of them.
    flexit: {navn: 'Flexit', null0: true, merke: /^((Supply|Extract)AirSpeed\d|RegulationFanSpeed|ActualSetAir(Temperature|Speed)|ReplaceFilterAlarm|FireThermostatAlarm)$/, liste: [
      [/^OutdoorAirTemp$/, {art: 'temp', sted: 'ute', rolle: 'pv'}], [/^SupplyAirTemp$/, {art: 'temp', sted: 'tilluft', rolle: 'pv'}], [/^ActualSetAirTemperature$/, {art: 'temp', sted: 'tilluft', rolle: 'sp'}], [/^ExtractAirTemp$/, {art: 'temp', sted: 'avtrekk', rolle: 'pv'}],
      [/^ReturnWaterTemp$/, {art: 'temp', sted: 'batteriretur', hvor: 'varmebatteri', rolle: 'pv'}], [/^RegulationFanSpeed$/, {art: 'vifte', sted: 'tilluft', rolle: 'drift', ogsaa: {art: 'vifte', sted: 'avtrekk', rolle: 'drift'}}],
      [/^HeatExchanger$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'paadrag', type: 'rotor'}], [/^RotorAlarm$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'alarm'}], [/^Heating$/, {art: 'varmebatteri', hvor: 'varmebatteri', rolle: 'paadrag'}],
      [/^FreezeProtectionAlarm$/, {art: 'frost', hvor: 'varmebatteri', rolle: 'alarm'}], [/^Cooling$/, {art: 'kjolebatteri', hvor: 'kjolebatteri', rolle: 'paadrag', valgfri: true}], [/^ReplaceFilterAlarm$/, {art: 'filter', sted: 'inntak', rolle: 'alarm'}]]},
    // The newer Flexit, Nordic, which is a Climatix of its own kind.
    nordic: {navn: 'Flexit Nordic', null0: true, merke: /^R\(1\)'(TOa|TSu|TEh|TEx|Fan(Su|Eh)Spd|RotHExgSpd|HVAC')/, liste: [
      [/^R\(1\)'TOa$/, {art: 'temp', sted: 'ute', rolle: 'pv'}], [/^R\(1\)'TSu$/, {art: 'temp', sted: 'tilluft', rolle: 'pv'}], [/^R\(1\)'TEx$/, {art: 'temp', sted: 'avtrekk', rolle: 'pv'}], [/^R\(1\)'TEh$/, {art: 'temp', sted: 'avkast', rolle: 'pv'}],
      [/^R\(1\)'FanSuSpd$/, {art: 'vifte', sted: 'tilluft', rolle: 'paadrag'}], [/^R\(1\)'FanEhSpd$/, {art: 'vifte', sted: 'avtrekk', rolle: 'paadrag'}], [/^R\(1\)'RotHExgSpd$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'paadrag', type: 'rotor'}],
      [/^R\(1\)'HVAC'Erc'PrHExgEfcy$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'virkningsgrad'}], [/^R\(1\)'HVAC'Hcl'HclElPwr$/, {art: 'varmebatteri', hvor: 'varmebatteri', rolle: 'paadrag', valgfri: true}]]},
    // Systemair SAVE, by the names in its register list.
    save: {navn: 'Systemair SAVE', null0: true, merke: /^REG_(SENSOR|OUTPUT|USERMODE|TC_SP|SATC)_?/, liste: [
      [/^REG_SENSOR_OAT$/, {art: 'temp', sted: 'ute', rolle: 'pv'}], [/^REG_SENSOR_SAT$/, {art: 'temp', sted: 'tilluft', rolle: 'pv'}], [/^REG_TC_SP_SATC$/, {art: 'temp', sted: 'tilluft', rolle: 'sp'}], [/^REG_SENSOR_(PDM_EAT_VALUE|EAT)$/, {art: 'temp', sted: 'avtrekk', rolle: 'pv'}],
      [/^REG_SENSOR_EFT$/, {art: 'temp', sted: 'ettergjenvinner', rolle: 'pv'}], [/^REG_SENSOR_FPT$/, {art: 'temp', sted: 'batteriretur', hvor: 'varmebatteri', rolle: 'pv'}], [/^REG_OUTPUT_SAF$/, {art: 'vifte', sted: 'tilluft', rolle: 'paadrag'}], [/^REG_OUTPUT_EAF$/, {art: 'vifte', sted: 'avtrekk', rolle: 'paadrag'}],
      [/^REG_OUTPUT_Y1_ANALOG$/, {art: 'varmebatteri', hvor: 'varmebatteri', rolle: 'paadrag', valgfri: true}], [/^REG_OUTPUT_Y2_ANALOG$/, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'paadrag'}], [/^REG_OUTPUT_Y3_ANALOG$/, {art: 'kjolebatteri', hvor: 'kjolebatteri', rolle: 'paadrag', valgfri: true}],
      [/^REG_SENSOR_CO2S$/, {art: 'co2', sted: 'avtrekk', rolle: 'pv'}], [/^REG_SENSOR_RHS_PDM$/, {art: 'fukt', sted: 'avtrekk', rolle: 'pv'}]]},
    // Swegon GLOBAL and ESENSA through their gateway. The fans are known by the air they give.
    global: {navn: 'Swegon GLOBAL', null0: true, merke: /^(T° (out|extract|exhaust|supply|antifrost)|CP SENSOR MODBUS|OUT (INT|EXT) |Actual (Supply|Exhaust) Flow|Setpoint [-–] (Supply|Exhaust) Flow|CPs [-–] )/i, liste: [
      [/^T° out$/i, {art: 'temp', sted: 'ute', rolle: 'pv'}], [/^T° supply$/i, {art: 'temp', sted: 'tilluft', rolle: 'pv'}], [/^T° extract/i, {art: 'temp', sted: 'avtrekk', rolle: 'pv'}], [/^T° exhaust$/i, {art: 'temp', sted: 'avkast', rolle: 'pv'}],
      [/^T° antifrost internal hydraulic postheater/i, {art: 'temp', sted: 'batteriretur', hvor: 'varmebatteri', rolle: 'pv'}], [/^T° antifrost (internal .*)?external hydraulic postheater/i, {art: 'temp', sted: 'batteriretur', hvor: 'ettervarme', rolle: 'pv'}], [/^T° antifrost external hydraulic postcooler/i, {art: 'temp', sted: 'batteriretur', hvor: 'kjolebatteri', rolle: 'pv'}],
      [/^Actual Supply Flow/i, {art: 'mengde', sted: 'tilluft', rolle: 'pv', ogsaa: {art: 'vifte', sted: 'tilluft', rolle: 'drift'}}], [/^Actual Exhaust Flow/i, {art: 'mengde', sted: 'avtrekk', rolle: 'pv', ogsaa: {art: 'vifte', sted: 'avtrekk', rolle: 'drift'}}],
      [/^Setpoint [-–] Supply Flow/i, {art: 'mengde', sted: 'tilluft', rolle: 'sp'}], [/^Setpoint [-–] Exhaust Flow/i, {art: 'mengde', sted: 'avtrekk', rolle: 'sp'}], [/^CP SENSOR MODBUS SUPPLY$/i, {art: 'trykk', sted: 'tilluft', rolle: 'pv'}], [/^CP SENSOR MODBUS EXHAUST$/i, {art: 'trykk', sted: 'avtrekk', rolle: 'pv'}],
      [/^Bypass Status$/i, {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'timer', type: 'kryss'}], [/^OUT INT ELECT PREHEAT$/i, {art: 'varmebatteri', hvor: 'forvarme', rolle: 'paadrag', valgfri: true}],
      [/^OUT INT HYDRAULIC POSTHEAT$/i, {art: 'ventil', hvor: 'varmebatteri', rolle: 'paadrag', volt: true, over0: true}], [/^OUT INT ELECT POSTHEAT$/i, {art: 'varmebatteri', hvor: 'varmebatteri', rolle: 'paadrag', valgfri: true}],
      [/^OUT EXT HYDRAULIC POSTHEAT$/i, {art: 'ventil', hvor: 'ettervarme', rolle: 'paadrag', volt: true, over0: true}], [/^OUT EXT ELECT POSTHEAT$/i, {art: 'varmebatteri', hvor: 'ettervarme', rolle: 'paadrag', valgfri: true}], [/^OUT EXT HYDRAULIC POSTCOOL/i, {art: 'ventil', hvor: 'kjolebatteri', rolle: 'paadrag', volt: true, over0: true}]]},
    // A chiller or heat pump from Carrier, or from Ciat. What is made is water, warm or cold, and it is drawn as the machine it is.
    carrier: {navn: 'Carrier', maskin: true, merke: /^(GENUNIT_|PUMPSTAT_|LOADFACT_|ALARMRST_|MSTSLAVE_|GENCONF_)/, liste: [
      [/^TEMP_LWT$/, {art: 'temp', sted: 'tur', rolle: 'pv'}], [/^GENUNIT_CTRL_PNT$/, {art: 'temp', sted: 'tur', rolle: 'sp'}], [/^TEMP_EWT$/, {art: 'temp', sted: 'retur', rolle: 'pv'}], [/^TEMP_OAT$/, {art: 'temp', sted: 'ute', rolle: 'pv'}], [/^PUMPSTAT_CL_WFLOW$/, {art: 'mengde', sted: 'tur', rolle: 'pv'}],
      [/^PUMPSTAT_CL_PUMP_1$/, {art: 'pumpe', nr: 1, rolle: 'drift'}], [/^PUMPSTAT_CL_PUMP_2$/, {art: 'pumpe', nr: 2, rolle: 'drift', valgfri: true}], [/^GENUNIT_CAP_T$/, {art: 'varmepumpe', rolle: 'paadrag'}], [/^GENUNIT_CHIL_S_S$/, {art: 'varmepumpe', rolle: 'start'}]]},
    // The energy valve and the energy meter of Belimo. No part of a drawing on its own, but a meter, and it says nowhere in words what it reads.
    belimo: {navn: 'Belimo', merke: /^\w+_UnitSel$/, liste: [
      [/^RelPos$/, {si: ['Stilling ventil', 'Valve position']}], [/^SpRel$/, {si: ['Settpunkt ventil', 'Valve setpoint']}], [/^AbsFlow_UnitSel$/, {si: ['Vannmengde', 'Water flow']}], [/^RelFlow$/, {si: ['Vannmengde i prosent', 'Water flow in per cent']}], [/^SpAbsFlow_UnitSel$/, {si: ['Settpunkt vannmengde', 'Water flow setpoint']}],
      [/^T1_UnitSel$/, {si: ['Temperatur T1, løs føler', 'Temperature T1, remote sensor']}], [/^T2_UnitSel$/, {si: ['Temperatur T2, i ventilhuset', 'Temperature T2, in the flow body']}], [/^DeltaT_UnitSel$/, {si: ['Temperaturforskjell', 'Temperature difference']}],
      [/^HeatingPower_UnitSel$/, {si: ['Varmeeffekt', 'Heat output']}], [/^CoolingPower_UnitSel$/, {si: ['Kjøleeffekt', 'Cooling output']}], [/^HeatingEnergy_UnitSel$/, {si: ['Varmeenergi', 'Heat energy']}], [/^CoolingEnergy_UnitSel$/, {si: ['Kjøleenergi', 'Cooling energy']}],
      [/^Volume_UnitSel$/, {si: ['Volum', 'Volume']}], [/^GlycolConcentration$/, {si: ['Glykol', 'Glycol']}], [/^Vnom_UnitSel$/, {si: ['Nominell vannmengde', 'Nominal water flow']}], [/^Vmax_UnitSel$/, {si: ['Største vannmengde', 'Largest water flow']}], [/^SummaryStatus$/, {si: ['Samlet tilstand', 'Summary status'], rolle: 'alarm', over: 2, al: ['Ventilen eller måleren melder feil', 'The valve or meter reports a fault']}],
      [/^SpAnalog$/, {si: ['Analogt settpunkt inn', 'Analogue setpoint in']}], [/^AbsPos$/, {si: ['Stilling ventil i grader', 'Valve position in degrees']}], [/^RelPower$/, {si: ['Effekt i prosent', 'Output in per cent']}], [/^SpDeltaT_UnitSel$/, {si: ['Settpunkt temperaturforskjell', 'Temperature difference setpoint']}],
      [/^Pnom_UnitSel$/, {si: ['Nominell effekt', 'Nominal output']}], [/^Pmax_UnitSel$/, {si: ['Største effekt', 'Largest output']}], [/^Vmin_UnitSel$/, {si: ['Minste vannmengde', 'Smallest water flow']}], [/^ControlMode$/, {si: ['Reguleringsmåte', 'Control mode']}], [/^Override$/, {si: ['Overstyring', 'Override']}],
      [/^ErrorState$/, {si: ['Feilkode', 'Fault code']}], [/^DeltaT_Limitation$/, {si: ['Begrensning av temperaturforskjell', 'Temperature difference limitation']}]]},
  },

  /* What an output on an older Corrigo is set to be, by the number it gives over Modbus: the coil is there though it rests. */
  CORRIGO_UT: {A: {1: ['varmebatteri'], 3: ['kjolebatteri']}, D: {5: ['varmebatteri', 'pumpe:varmebatteri'], 7: ['kjolebatteri', 'pumpe:kjolebatteri'], 14: ['varmebatteri'], 16: ['kjolebatteri'], 20: ['varmebatteri'], 21: ['varmebatteri'], 24: ['kjolebatteri'], 25: ['kjolebatteri'],
    26: ['varmebatteri', 'el'], 27: ['varmebatteri', 'el'], 28: ['varmebatteri', 'el'], 29: ['varmebatteri', 'el'], 30: ['kjolebatteri', 'dx'], 31: ['kjolebatteri', 'dx'], 32: ['kjolebatteri', 'dx']}},

  /* What a part is called by those who talk about it. The first two are written where the plant itself gives no description, and all of them
     find it in a search. */
  KALT: {
    temp: ['temperatur', 'temperature', 'føler giver sensor'], trykk: ['trykk', 'pressure', 'trykkgiver'], difftrykk: ['differansetrykk', 'differential pressure', 'difftrykk trykk trykkfall'],
    mengde: ['mengde', 'flow', ''], fukt: ['fukt', 'humidity', 'fuktighet'], co2: ['CO2', 'CO2', 'luftkvalitet'], lux: ['lysnivå', 'light level', 'lux lys'],
    vifte: ['vifte', 'fan', 'ventilator'], pumpe: ['pumpe', 'pump', 'sirkulasjonspumpe'], ventil: ['ventil', 'valve', 'reguleringsventil'], stengeventil: ['stengeventil', 'shut-off valve', 'ventil'],
    spjeld: ['spjeld', 'damper', ''], vav: ['VAV', 'VAV', 'spjeld damper'], filter: ['filter', 'filter', 'filtervakt'], gjenvinner: ['gjenvinner', 'heat recovery', 'varmegjenvinner rotor veksler'],
    varmebatteri: ['varmebatteri', 'heating coil', 'batteri varme'], kjolebatteri: ['kjølebatteri', 'cooling coil', 'batteri kjøling'], ettervarme: ['ettervarme', 'reheater', 'varmebatteri varme heating'], forvarme: ['forvarme', 'preheater', 'varmebatteri varme heating'],
    radiator: ['radiator', 'radiator', 'varme heating ventil'], frost: ['frostvakt', 'frost guard', ''], royk: ['røykdetektor', 'smoke detector', 'brann fire'],
    varmepumpe: ['varmepumpe', 'heat pump', ''], elkjel: ['elkjel', 'electric boiler', 'kjel'], kjel: ['kjel', 'boiler', ''], veksler: ['varmeveksler', 'heat exchanger', 'veksler'], fjernvarme: ['fjernvarme', 'district heating', ''],
    tank: ['tank', 'tank', 'akkumulatortank'], energimaaler: ['energimåler', 'energy meter', 'måler energi'], bevegelse: ['bevegelse', 'motion', 'tilstedeværelse nærvær presence pir'], lys: ['lys', 'light', 'belysning'],
    vindu: ['vindu', 'window', 'vinduskontakt'], persienne: ['persienne', 'blinds', 'solskjerming'], omformer: ['frekvensomformer', 'drive', 'omformer'], kompressor: ['kompressor', 'compressor', ''],
    ekspansjon: ['ekspansjonskar', 'expansion vessel', 'ekspansjon trykk pressure'], avgasser: ['avgasser', 'degasser', ''], varmekabel: ['varmekabel', 'heating cable', ''],
  },
  /* Where it is: in front of another word, by itself, in English, and what else it is called. */
  KALT_STED: {
    tilluft: ['tillufts', 'tilluft', 'supply', 'innblåsing'], avtrekk: ['avtrekks', 'avtrekk', 'extract', 'fraluft'], avkast: ['avkast', 'avkast', 'exhaust', 'kastluft'], inntak: ['inntaks', 'inntak', 'intake', 'uteluft friskluft'],
    ute: ['ute', 'ute', 'outdoor', ''], tur: ['tur', 'tur', 'flow', ''], retur: ['retur', 'retur', 'return', ''], rom: ['rom', 'rom', 'room', ''],
  },
  // What the point is to the part: in front in Norwegian, behind in English, and the other words for it.
  KALT_ROLLE: {
    pv: ['', '', ''], sp: ['settpunkt', 'setpoint', 'børverdi'], paadrag: ['pådrag', 'output', 'utgang'], drift: ['drift', 'running', ''], start: ['start', 'start', 'kommando command'], alarm: ['feil på', 'fault', 'feil alarm'],
    vender: ['vender', 'switch', 'auto manuell mode'], manuell: ['manuelt pådrag', 'manual output', 'hånd'], virkningsgrad: ['virkningsgrad', 'efficiency', ''], innstilling: ['innstilling', 'setting', ''],
  },

  /* Where in the plant it sits. Air first, then water. */
  STED: [
    // After the recovery unit on the extract side is the exhaust: both words in one text say so.
    [/(etter|efter|after)[^|]{0,22}(gjenvinn|gjv|vgv|vvx|veksler|rotor|recovery|exchanger|\bhru\b|wheel)[^|]{0,30}(avtrekk|extract|avkast|exhaust|fortluft)|(avtrekk|extract)[^|]{0,30}(etter|efter|after)[^|]{0,22}(gjenvinn|gjv|vgv|vvx|recovery|exchanger)/, 'avkast'],
    [/(etter|efter|after)\s*(varme)?\s*(gjenvinn|gjv|vgv|vvx|veksler|rotor|recovery|exchanger|\bhru\b|wheel)|etter\s*gj\w*v|ettergjenvinn/, 'ettergjenvinner'],
    [/(after|etter)\s*(the\s*)?(pre\s*-?\s*heat|forvarme)/, 'inntak'],
    [/retur\s*(varme|kjøle|kjole)?batteri|batteri\s*retur|vannretur|return\s*(water|heating|coil)|frostprotectiontemp|frost\s*protection\s*temp|(heat|hot|cool|chilled)\w*\s*water\s*(batt|temp|coil)|\bwater\s*batt|batt\w*\s*temp|\bcw\s*(inlet|temp|batt)|\bhw\s*(batt|temp)|combi\s*batt|water\s*coil|^water\s*temp/, 'batteriretur'],
    [/avkast|fortluft|utkast|avblås|avblas|exhaust|\bexh\b|\bexhst\b/, 'avkast'],
    [/avtrekk|extract|\beaf\b|\bext\b|\bea\b|return\s*air|retur\s*luft|returluft|romluft|room\s*air\s*(return|extract)|\bra\b/, 'avtrekk'],
    [/inntak|uteluft|ute\s*luft|friskluft|frisk\s*luft|fresh\s*air|outdoor\s*air|outside\s*air|intake|\boat\b|\boa\b|\bfresh\b|\boutdoor\b|out\s*door|\bout\s*temp/, 'inntak'],
    // "Returtemperatur" has "turtemp" in it, and is not the flow.
    [/\btur\b|(?<!re)tur(temp|trykk|vann|ledning)|flow\s*temp|supply\s*water|\bftemp/, 'tur'],
    [/tilluft|innblåsing|innblasing|supply\s*air|supply\s*(temp|setp|pid|controller|fan|pressure|flow)|\bsat\b|\bsaf\b|\bsupply|\bsup\b|\bsupp\b|\bsa\b/, 'tilluft'],
    [/utetemp|ute\b|utendørs|outdoor|outside/, 'ute'],
    [/romtemp|\brom\b|room|sone|zone/, 'rom'],
    [/\bretur\b|retur(temp|trykk|vann|ledning)|return|\brtemp/, 'retur'],
  ],

  /* What the point is to its component, read from the tail of the name.
     The tail is what is left after the component code: "_SP", ".Feil", "_JV_AU". */
  HALE: [
    [/^(virkningsgrad|efficiency|eta)$/, 'virkningsgrad'],
    [/^(pv|mv\d?|verdi|value|ai|kv|tmp|temp)$/, 'pv'],
    [/^(sp|spk|spakt|aktsp\w*|wsp\d?|sp_?akt|setp|setpoint|sp_?arb|b_dag)$/, 'sp'],
    // SpjldPos and Speed begin with the same two letters as a setpoint, and are none.
    [/^(spje?ldpos\w*|speed|spd)$/, 'paadrag'],
    [/^(sp[\w.]+|.*_sp|.*setpoint.*|.*_hyst|hyst\w*|(ll|hl)_\w+)$/, 'innstilling'],
    [/^(ao|au|aur|c|gn|y\d?|out|output|relperf|turtall|hastighet|paadrag|padrag|p[åa]drag|spjldpos|spjeldpos|dmppos|\w{2}_a[ou]|cv\d?|pos|position|flow)$/, 'paadrag'],
    [/^(man|manuell|manual|\w{2}_manuell|\w+manual)$/, 'manuell'],
    [/^(am|auto|kmd|sw|vender|\w{2}_auto|tw|mode|modus)$/, 'vender'],
    [/^(drift|d|run|running|status|ds|kv_drift|\w{2}_drift)$/, 'drift'],
    [/^(start|st|do|bo|s\d?|\w{2}_do|cmd|on)$/, 'start'],
    [/^(feil|al|alarm|err|error|fault|\w{2}_feil|\w+_al|\w+alarm|viftevakt|trykkvakt|frost\w*|qt_di|overopph\w*|branntermostat|overtemp\w*|overheat\w*|lekk\w*|leak\w*)$/, 'alarm'],
  ],

  /* The same, from the description, for names with no tail to read. */
  ROLLE: [
    // The alarm tables of a controller (Regin: AlaData.Ala_SensorErrorOutdoorTemp_Status) are states, not readings.
    [/\bala\s*data\b|\bala\s+\w+\s+status\b|sensor\s*error|\bmalfunction\b|\bwarning\s+(freq|saf|eaf|fan)|\balarm\s+(freq|saf|eaf|fan)/, 'alarm'],
    // The alarm list of an air handler has a point for each line in it, and half of the lines are about a limit: «Alarm 40:11 pressure above
    // set point alarm limit» is not a limit to be set, and neither is «set point deviation from alarm limit».
    [/\balarm \d{1,3}:\d{1,3}\b|\b(above|below|deviation from)\b.*\balarm limit/, 'alarm'],
    // «Spjeldposisjon ikke oppnådd innen tidsgrense» is no limit to be set.
    [/ikke oppn[åa]dd|\bnot reached|failed to (open|close|reach)/, 'alarm'],
    [/arbeidende settpunkt|aktuelt? \w*settpunkt|kalkulert settpunkt|calculated setpoint|working setpoint/, 'sp'],
    [/(pressure|humidity|filter|co2|voc|temperature)\s+level|level\b.*(pa|ppm)\b/, 'pv'],
    [/\blevel\b|operation level|output level|input level|regulator level/, 'paadrag'],
    [/settpunkt|setpoint|ønsket|børverdi|knekkpunkt|hysterese|grense|limit|minimum|maksimum|maks\b|min\b|max\b|deviation|gain|forsinkelse|delay|ettertid|scale factor/, 'innstilling'],
    [/reg\s*set|regset|regulator\s+\w+[- ]?set\b|\bregulator\b/, 'sp'],
    [/efficiency|virkningsgrad|\beta\b/, 'virkningsgrad'],
    [/manuell|manuelt|manual|if manual mode/, 'manuell'],
    [/vender|auto-?\/?manu|auto\/man|\bmodus\b|\bmode\b/, 'vender'],
    [/feil|alarm|fault|error|(?<![a-z])err\b|failure|overload|over\s?heat|overopphet|\bleak|\blekk|defect|vakt\b|trip|utløst/, 'alarm'],
    [/driftstid|gangtid|running time|run\s*time|timeteller/, 'annet'],
    [/controller output|regulator utgang|pid/, 'annet'],
    [/pådrag|paadrag|control signal|output signal|styresignal|utgang|output set|actual position|\bposition\b/, 'paadrag'],
    [/driftsignal|drift\b|i drift|running|run\s*indication/, 'drift'],
    [/start|stopp|åpne|steng|open|close/, 'start'],
  ],


  /* What kind of plant a system number belongs to (first two digits, NS 3451). */
  SYSTEM: [
    [/^310|^33/, 'sprinkler'], [/^31/, 'sanitaer'], [/^32/, 'varme'], [/^35/, 'kjoling'],
    [/^36/, 'ventilasjon'], [/^37/, 'kjoling'], [/^43|^44/, 'el'], [/^56/, 'sd'],
  ],

  /* The component kinds each view is built from. */
  VENT: ['vifte', 'gjenvinner', 'varmebatteri', 'kjolebatteri', 'filter', 'spjeld'],
  VARME: ['pumpe', 'ventil', 'varmepumpe', 'elkjel', 'kjel', 'veksler', 'tank', 'fjernvarme'],

  /* A device that names its points in words (no component codes) has hundreds of settings for every
     reading. These words say a point is a setting or a calculation, never a part of the plant. */
  INNSTILLING_ORD: /\b(summer|winter)\b|external\s*override|ctr\s*loop\s*(td|ti|kp)\b|utekomp.{0,8}\b[xy]\d\b|kompkurve|user\s*set|userset|setpoint|set\s*point|\bset\b|regset|\bsp\b|limit|hyst|gain|calib|\bmode\b|\bfunc|\btype|\bsel\b|curve|\bmin\b|\bmax\b|enable|param|config|reset|offset|\bstep|delay|\btime\b|\bdays?\b|inverse|invers|interval|zero|period|schedule|\bstop\b|stage|triggered|i\/o-?\s*module|external\s*operation|\bio\d?_|_io\d|bacnet|modbus|\bblock|extern\w*\s*signal|\bpb\b|\balr\b|\balarm\b|\bit\b|\bx\d|offs|freeze|frz|\bfire|bypass|bypas|\bwint|\bsum\b|\bcomp\b|standby|\bdis\b|\bcalc|\bavr\b|supervis/i,

  /* For analog inputs, which are read-only: a regulator's own setpoint ("RegSet") is a reading, the
     user's setting is not, and neither are limits, versions, motor telemetry or energy counters. */
  INNSTILLING_AI: /external\s*override|ctr\s*loop\s*(td|ti|kp)\b|utekomp.{0,8}\b[xy]\d\b|kompkurve|user\s*set|userset|limit|hyst|calib|\bmode\b|\bfunc|\btype|\bsel\b|curve|\bmin\b|\bmax\b|maxflow|minflow|enable|param|config|reset|offset|\bstep|delay|\btime\b|\bdays?\b|inverse|invers|interval|zero|period|schedule|\bstop\b|stage|triggered|i\/o-?\s*module|external\s*operation|\bio\d?_|_io\d|bacnet|modbus|\bpb\b|\balr|\balarm\b|\bit\b|\bx\d|freeze|frz|\bfire|bypass|bypas|\bwint|\bsum\b|\bcomp\b|standby|\bdis\b|supervis|version|\bver\b|boot|restime|rest\s*day|\bnew\b|energy|\bsfp\b|miru|extern\w*\s*signal|component|flow[\s-]*press|flowpress|\bnom\b|\bblock|greenzone/i,

  /* Words that mean a mode switch stands in automatic. Anything else is "in hand". */
  AUTO: /^(auto|automatisk|automatic|reg|normal|fjern|remote|sd)$/,
};
