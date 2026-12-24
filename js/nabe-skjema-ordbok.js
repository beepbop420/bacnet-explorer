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
    [/frostvakt|frost\s*prot|frostfare|frost/, 'frost'],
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
    [/^(sp\w+|.*_sp|.*setpoint.*|.*_hyst|hyst\w*|(ll|hl)_\w+)$/, 'innstilling'],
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
