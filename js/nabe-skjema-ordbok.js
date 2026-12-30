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

/* A chiller or a heat pump, from whichever maker: water on the cold side and on the warm one, the refrigerant circuits between them, and what the
   machine says of itself. `kald` is the evaporator and `varm` the condenser. A circuit has a number, and a compressor the number of its circuit and
   its own. `si` is what the point is called in words, in both languages, for the makers write one name for all the world. */
const {DAIKIN, CARRIER} = (() => {
  const SIDE = {kald: ['fordamper', 'Evaporator'], varm: ['kondensator', 'Condenser']}, stor = (s) => s[0].toUpperCase() + s.slice(1), FIRE = [1, 2, 3, 4];
  const hel = (navn) => new RegExp(`^(${navn})$`), rader = (navn, lag) => Object.entries(navn).map(([r, n]) => [hel(n), lag(r)]);
  const vann = (sted, hvor) => ({art: 'temp', sted, hvor, rolle: 'pv', si: [`Vann ${sted === 'inn' ? 'inn på' : 'ut av'} ${SIDE[hvor][0]}en`, `${SIDE[hvor][1]} water ${sted === 'inn' ? 'in' : 'out'}`]});
  const strom = (hvor) => ({art: 'strom', hvor, rolle: 'drift', si: [`Vannstrøm gjennom ${SIDE[hvor][0]}en`, `Water flow through the ${SIDE[hvor][1].toLowerCase()}`]});
  const PUMPE = {start: ['', ''], timer: ['Driftstimer, ', 'Run hours, '], paadrag: ['Turtall, ', 'Speed, '], alarm: ['Feil på ', 'Fault on ']};
  const pumpe = (hvor, nr, rolle) => { const si = [stor(`${PUMPE[rolle][0]}${SIDE[hvor][0]}pumpe ${nr}`), stor(`${PUMPE[rolle][1]}${SIDE[hvor][1].toLowerCase()} pump ${nr}`)]; return {art: 'pumpe', hvor, nr, rolle, si, ...(rolle === 'alarm' ? {al: si} : {})}; };
  const KRETS = {tilstand: ['', ''], paadrag: ['Kapasitet, ', 'Capacity, '], hTrykk: ['Kondensatortrykk, ', 'Condenser pressure, '], hTemp: ['Kondenseringstemperatur, ', 'Condensing temperature, '], lTrykk: ['Fordampertrykk, ', 'Evaporator pressure, '],
    lTemp: ['Fordampingstemperatur, ', 'Evaporating temperature, '], overhet: ['Overhetning, ', 'Superheat, '], vaeske: ['Kuldemedium etter kondensatoren, ', 'Liquid refrigerant, '], vifter: ['Turtall på viftene, ', 'Fan speed, '], trykkgass: ['Trykkgass, ', 'Discharge gas, '], sugegass: ['Sugegass, ', 'Suction gas, '], stilling: ['Ekspansjonsventil, ', 'Expansion valve, ']};
  const krets = (nr, rolle, navn = nr) => ({art: 'kuldekrets', nr: String(nr), rolle, navn: String(navn), si: [stor(`${KRETS[rolle][0]}krets ${navn}`), stor(`${KRETS[rolle][1]}circuit ${navn}`)]});
  const KOMP = {sier: ['', ''], drift: ['', ''], starter: ['Antall starter, ', 'Starts, '], timer: ['Driftstimer, ', 'Run hours, '], paadrag: ['Last, ', 'Load, '], turtall: ['Turtall, ', 'Speed, '], gass: ['Trykkgass, ', 'Discharge gas, '], suge: ['Sugegass, ', 'Suction gas, '], ampere: ['Strøm, ', 'Current, '], volt: ['Spenning, ', 'Voltage, '], effekt: ['Effekt, ', 'Power, ']};
  const komp = (n, m, rolle, navn) => ({art: 'kompressor', nr: `${n}.${m}`, rolle, ...(navn ? {navn} : {}), si: [stor(`${KOMP[rolle][0]}kompressor ${navn || `${m} i krets ${n}`}`), stor(`${KOMP[rolle][1]}compressor ${navn || `${m} in circuit ${n}`}`)]});
  const maskinen = (rolle, nb, en) => ({art: 'varmepumpe', rolle, si: [nb, en]}), si = (nb, en) => ({rolle: 'innstilling', si: [nb, en]}), feil = (slag, mer, nb, en) => ({rolle: 'alarm', feil: slag, ...mer, si: [nb, en]});

  /* Daikin calls the same object by two sets of names, the older and longer one and the one its European factories use now. The dots and marks in
     them are taken away before they are looked up. */
  const DTRINN = {1: ['av', 'off'], 2: ['starter', 'starting'], 3: ['går', 'running'], 4: ['stopper', 'stopping'], 5: ['i service', 'in service']}, DMODUS = {1: ['is', 'ice'], 2: ['kjøling', 'cooling'], 3: ['varme', 'heating'], 5: ['avriming', 'defrost']}, DKRETS = {1: ['av', 'off'], 2: ['starter', 'starting'], 3: ['går', 'running'], 4: ['pumper ned', 'pumping down']};
  const D = [
    [hel('EntEvapWaterTemp|EvapEntWTemp'), vann('inn', 'kald')], [hel('LvgEvapWaterTempUnit|EvapLvgWTemp'), vann('ut', 'kald')], [hel('EntCondWaterTemp|CondEntWTemp'), vann('inn', 'varm')], [hel('LvgCondWaterTemp|CondLvgWTemp'), vann('ut', 'varm')],
    // On a row of small water-cooled heat pumps the water out of the condenser has the name of the evaporator. The description has it right, and so has the number of the object.
    [hel('LvgEvapWaterTemp'), {...vann('ut', 'varm'), om: /cond/i, objekt: 'analog-input,4', ellers: vann('ut', 'kald')}], [hel('OutdoorAirTemp'), {art: 'temp', sted: 'ute', rolle: 'pv', si: ['Utetemperatur', 'Outdoor temperature']}],
    [hel('EvapFlowStatus|EvapWaterFlowStatus|EvapWFlowState'), strom('kald')], [hel('CondFlowStatus|CondWaterFlowStatus|CondWFlowState'), strom('varm')],
    ...[['Evap', 'kald'], ['Cond', 'varm']].flatMap(([n, hvor]) => [1, 2].flatMap((nr) => rader({start: `${n}Pump${nr}(State|Status)|${n}PumpSta${nr}`, timer: `${n}Pump${nr}(OperHours|RunHours|RunHrs)|${n}PumpRunHrs${nr}`, alarm: `${n}Pump${nr}Fault`}, (r) => pumpe(hvor, nr, r)))),
    [hel('EvapPumpSpeed'), pumpe('kald', 1, 'paadrag')],
    [hel('ChillerCapacity|ActCapacity'), maskinen('paadrag', 'Kapasitet nå', 'Capacity now')], [hel('UnitStatus'), {...maskinen('status', 'Hva maskinen gjør nå', 'What the machine does now'), kode: DTRINN}], [hel('ActiveMode|ActMode'), {...maskinen('modus', 'Varme eller kjøling nå', 'Heating or cooling now'), kode: DMODUS}],
    [hel('ActiveLvgWaterTarget|ActTempStp'), maskinen('maal', 'Settpunkt som gjelder', 'Setpoint in force')], [hel('ActiveCapacityLimit|ActCapacityLim'), maskinen('grense', 'Kapasitetsgrense som gjelder', 'Capacity limit in force')],
    [hel('ChillerEnableOutput|EnableOutput'), maskinen('slattPaa', 'Slått på', 'Switched on')], [hel('RunEnabled'), maskinen('klar', 'Har lov til å gå', 'Allowed to run')], [hel('ChillerLocalRemote|CtrlSource'), maskinen('kilde', 'Styrt lokalt eller fra SD-anlegget', 'Controlled locally or by the BMS')],
    [hel('ChillerLimited|UnitLimited'), maskinen('holdt', 'Kapasiteten holdes igjen', 'Capacity is held back')], [hel('ThermostatStatus|UnitOnOff'), maskinen('behov', 'Termostaten', 'The thermostat')],
    [hel('ThermCapacity'), maskinen('avgitt', 'Avgitt effekt', 'Thermal power')], [hel('ElectPower|ActPower|ChillerKilowatts'), maskinen('tilfort', 'Strømforbruk', 'Power input')], [hel('EER'), maskinen('virkning', 'Effektfaktor nå', 'Efficiency now')],
    [hel('integralEER'), si('Effektfaktor over tid', 'Efficiency over time')], [hel('ThermEnergy'), si('Avgitt energi', 'Thermal energy')], [hel('ElectEnergy|ActEnergy'), si('Energi brukt', 'Energy used')], [hel('AvgCurrent|ChillerCurrent'), si('Strøm, snitt av fasene', 'Current, mean of the phases')], [hel('AvgVoltage'), si('Spenning, snitt av fasene', 'Voltage, mean of the phases')],
    [hel('ChillerEnableStp|UnitEnableStp'), si('Av og på fra SD-anlegget', 'On and off from the BMS')], [hel('ClearAlarms?'), si('Kvitter alarmene', 'Reset the alarms')], [hel('ChillerOperationMode|UnitModeSetpointNetwork'), si('Drift bestilt fra SD-anlegget', 'Mode asked for by the BMS')],
    [hel('NetworkCoolTempSetpoint'), si('Settpunkt kjøling fra SD-anlegget', 'Cooling setpoint from the BMS')], [hel('NetworkHeatTempSetpoint'), si('Settpunkt varme fra SD-anlegget', 'Heating setpoint from the BMS')], [hel('NetworkIceTempSetpoint'), si('Settpunkt is fra SD-anlegget', 'Ice setpoint from the BMS')],
    [hel('NetworkCapacityLimit(Pct|Setpoint)|CapacityLimitSetpt'), si('Kapasitetsgrense fra SD-anlegget', 'Capacity limit from the BMS')], [hel('Units'), si('Måleenheter i maskinens eget display', 'Units on the display of the machine')], [hel('Disconnect'), si('Koblet fra', 'Disconnected')],
    [hel('EvapWaterFlowRate'), si('Vannmengde gjennom fordamperen', 'Water flow rate, evaporator')], [hel('CondWaterFlowRate'), si('Vannmengde gjennom kondensatoren', 'Water flow rate, condenser')], [hel('HeatRecEntW(ater)?Temp'), si('Vann inn på varmegjenvinneren', 'Heat recovery water in')], [hel('HeatRecLvgW(ater)?Temp'), si('Vann ut av varmegjenvinneren', 'Heat recovery water out')],
    [hel('HeatRecState'), si('Varmegjenvinning', 'Heat recovery')], [hel('FreecoolStatus'), si('Frikjøling', 'Free cooling')], [hel('DefrostOpState'), si('Avriming', 'Defrost')], [hel('DHWWaterTemp'), si('Varmt tappevann', 'Domestic hot water')], [hel('DHWTempSp'), si('Settpunkt varmt tappevann', 'Hot water setpoint')],
    [hel('SilentModeSetpt'), si('Stille drift', 'Silent mode')], [hel('CurrentLimitSetpt'), si('Strømgrense', 'Current limit')],
    ...FIRE.flatMap((n) => rader({tilstand: `C${n}State`, hTrykk: `C${n}CondRefPressure|Cond${n}RefPressure`, hTemp: `C${n}CondSatRefTemp|Cond${n}SatRefTemp`, lTrykk: `C${n}EvapRefPressure`, lTemp: `C${n}EvapSatRefTemp`, trykkgass: `C${n}(Comp1)?Disch(arge)?Temp`, sugegass: `C${n}(Comp1)?Suct(ion)?Temp(erature)?`, stilling: `C${n}ExpValvePos`, overhet: `C${n}EvapSuperheat`, vaeske: `C${n}Liq(LineRef|Refr)Temp`, vifter: `C${n}FanSpeed`}, (r) => (r === 'tilstand' ? {...krets(n, r), kode: DKRETS} : krets(n, r)))),
    // The American list has the pressure once more for every limit it is held against, and flags the one that is reached.
    ...FIRE.flatMap((n) => [[hel(`C${n}EvapRefPressure(Unload|StrtFail|InhLoad)`), si(`Fordampertrykk, krets ${n}`, `Evaporator pressure, circuit ${n}`)], [hel(`Cond${n}RefPressure(Unload|InhLoad)`), si(`Kondensatortrykk, krets ${n}`, `Condenser pressure, circuit ${n}`)]]),
    // The status of a compressor is not listened to while its circuit tells how it is: on some of them it says off while the compressor runs.
    ...FIRE.flatMap((n) => FIRE.flatMap((m) => rader({sier: `C${n}(Comp|Co|Cmp)${m}(Status|State)`, starter: `C${n}(Comp|Co|Cmp)${m}Starts`, timer: `C${n}(Comp|Co|Cmp)${m}(Hours|RunHours|RunHrs|OperHours)`, paadrag: `C${n}(Comp|Co|Cmp)${m}(RLAPercent|MotorCurrentPercent|ActCap|ActCapacity)`, turtall: `C${n}(Comp|Co|Cmp)${m}ActSpeed`,
      gass: `C${n}(Comp|Co|Cmp)${m}Disch(arge)?Temp`, suge: `C${n}(Comp|Co|Cmp)${m}Suct(ion)?Temp`, ampere: `C${n}(Comp|Co|Cmp)${m}(Motor)?Current`, volt: `C${n}(Comp|Co|Cmp)${m}Voltage`, effekt: `C${n}(Comp|Co|Cmp)${m}Power`}, (r) => komp(n, m, r)))),
    // What is wrong with it is one number, or a word with a bit for each fault. `feil` says how it is to be read, and `alvor` how much it matters.
    [hel('AlarmDigitalOutput|AlarmOutput'), {rolle: 'alarm', al: ['Alarm på maskinen', 'Alarm on the machine'], si: ['Alarm på maskinen', 'Alarm on the machine']}],
    ...[['Warning', 1, 'Varsel', 'Warning'], ['Problem', 2, 'Problem', 'Problem'], ['Fault', 3, 'Feil', 'Fault']].flatMap(([n, alvor, nb, en]) => [[hel(`AV${n}AlarmCode`), feil('kode', {alvor}, `${nb} fra maskinen`, `${en} from the machine`)], [hel(`AV${n}Alarm`), feil('nummer', {alvor}, `${nb}, nummer`, `${en}, number`)]]),
    ...[1, 2, 3, 4, 5].map((n) => [hel(`UnitAlarmsWord${n}`), feil(`u${n}`, {}, `Alarmer på maskinen, del ${n}`, `Alarms on the machine, part ${n}`)]), ...[1, 2].flatMap((c) => FIRE.map((n) => [hel(`C${c}AlarmWord${n}`), feil(`k${n}`, {krets: c}, `Alarmer på krets ${c}, del ${n}`, `Alarms on circuit ${c}, part ${n}`)]))];

  /* Carrier has letters for its circuits, and a name for everything in them. What it is doing is a number, and `kode` has the words for them.
     The alarms have an object each. In front is what comes between ALM_ and _F, where § is the letter of the circuit. */
  const GJOR = {0: ['av', 'off'], 1: ['går', 'running'], 2: ['stopper', 'stopping'], 3: ['venter', 'waiting'], 4: ['stoppet på feil', 'tripped'], 5: ['klar til start', 'ready to start'], 6: ['går, holdt igjen', 'running, held back'], 7: ['avrimer', 'defrosting'], 8: ['testkjøres', 'test run']};
  const INGEN = {0: ['ingen', 'none']}, VALGT = {0: ['kjøling', 'cooling'], 1: ['varme', 'heating'], 2: ['automatisk', 'automatic']};
  const CARRIER_ALARM = String.raw`
COOL_EWT|Føleren for vann inn er defekt|Entering water sensor faulty
COOL_LWT|Føleren for vann ut er defekt|Leaving water sensor faulty
OAT|Utetemperaturføleren er defekt|Outdoor temperature sensor faulty
CHWSTEMP|Føleren for felles vann er defekt|Common water sensor faulty
DEFROST_T_§|Avrimingsføleren er defekt, krets §|Defrost sensor faulty, circuit §
SUCTION_T_§|Temperaturføleren i sugegassen er defekt, krets §|Suction gas sensor faulty, circuit §
DP_§|Trykkføleren på høytrykksiden er defekt, krets §|Discharge pressure sensor faulty, circuit §
SP_§|Trykkføleren på lavtrykksiden er defekt, krets §|Suction pressure sensor faulty, circuit §
WP_IN|Trykkføleren for vann inn er defekt|Entering water pressure sensor faulty
WP_OUT|Trykkføleren for vann ut er defekt|Leaving water pressure sensor faulty
SENSORS_SWAP|Følerne for vann inn og vann ut er byttet om|Entering and leaving water sensors are swapped
COOLER_FREEZE|Frostsikringen har stoppet maskinen|Freeze protection has stopped the machine
COOLER_LOCK|Forriglingen utenfra er brutt|The interlock from outside is open
LOW_SUCTION_§|For lav fordampingstemperatur, krets §|Low evaporating temperature, circuit §
REPEATED_LO_SST_§|For lav fordampingstemperatur gang på gang, krets §|Repeatedly low evaporating temperature, circuit §
REPEATED_HI_DGT_§|For varm trykkgass gang på gang, krets §|Repeatedly hot discharge gas, circuit §
HIGH_SH_§|For høy overhetning, krets §|High superheat, circuit §
LOW_SH_§|For lav overhetning, krets §|Low superheat, circuit §
HP_SWITCH_§|Høytrykksbryteren har løst ut, krets §|High pressure switch tripped, circuit §
CP§1_REVERSE_ROT|Kompressor §1 går feil vei|Compressor §1 runs backwards
CP§2_REVERSE_ROT|Kompressor §2 går feil vei|Compressor §2 runs backwards
CP§3_REVERSE_ROT|Kompressor §3 går feil vei|Compressor §3 runs backwards
HEAT_LOW_EWT|Vannet inn er for kaldt til å varme|Entering water too cold for heating
COOL_PUMP1|Feil på vannpumpe 1|Fault on water pump 1
COOL_PUMP2|Feil på vannpumpe 2|Fault on water pump 2
DRV_WTR_PUMP|Feil på frekvensomformeren til vannpumpa|Fault on the drive of the water pump
DRV_FAN_§|Feil på frekvensomformeren til viftene, krets §|Fault on the drive of the fans, circuit §
WL_LOW_FLOW|For lite vann gjennom maskinen|Too little water through the machine
WL_PRESS_TOO_LOW|For lavt vanntrykk|Water pressure too low
WL_LOW_PRESS_WARN|Vanntrykket er i ferd med å bli for lavt|Water pressure is getting low
WL_PRESS_CROSS|Trykkfølerne for vann er byttet om|Water pressure sensors are swapped
WL_PUMP_NO_START|Vannpumpa starter ikke|The water pump does not start
WL_PUMP_OVERLOAD|Vannpumpa er overlastet|The water pump is overloaded
SIOB_CIR_§_COM|Mistet kontakten med kortet til krets §|Lost contact with the board of circuit §
SIOB_§_LOW_VOLT|For lav spenning på kortet til krets §|Low voltage on the board of circuit §
AUX1_COM|Mistet kontakten med tilleggskort 1|Lost contact with auxiliary board 1
FC_AUX1_COM|Mistet kontakten med kortet til frikjølingen|Lost contact with the free cooling board
FC_LWT|Føleren for vann ut av frikjølingen er defekt|Free cooling leaving water sensor faulty
FC_OAT|Utetemperaturføleren til frikjølingen er defekt|Free cooling outdoor sensor faulty
FC_WLOOP|Føleren i vannkretsen til frikjølingen er defekt|Free cooling water loop sensor faulty
FC_PROCESS|Frikjølingen virker ikke som den skal|Free cooling does not work as it should
LOSS_COM_SM|Mistet kontakten med styringen over seg|Lost contact with the system manager
LOSS_COM_MS|Mistet kontakten mellom maskinene som går sammen|Lost contact between the machines that run together
M_S_CONFIG|Maskinene som går sammen er satt opp feil|The machines that run together are set up wrong
CCN_EMSTOP|Nødstopp gitt over nettverket|Emergency stop given over the network
INI_FACT_CONF|Oppsettet fra fabrikken mangler|The factory setup is missing
ILL_FACT_CONF|Oppsettet fra fabrikken er ugyldig|The factory setup is not valid
SERVICE_MAINT_ALERT|Klar for service|Due for service
FGAS_NEEDED|Lekkasjekontroll av kuldemediet må gjøres|The refrigerant leak check is due`;
  const alarmene = CARRIER_ALARM.trim().split('\n').flatMap((l) => { const [n, nb, en] = l.split('|'), lag = (b, krets) => { const s = (t) => t.replace(/§/g, b), al = [s(nb), s(en)]; return [hel(`ALM_${s(n)}(_F)?`), {rolle: 'alarm', bryter: true, al, si: al, ...(krets ? {krets} : {})}]; }; return n.includes('§') ? ['A', 'B', 'C'].map((b, i) => lag(b, i + 1)) : [lag('', 0)]; });
  const C = [[hel('INPUTS_FLOW_SW'), {art: 'strom', rolle: 'drift', si: ['Vannstrøm gjennom maskinen', 'Water flow through the machine']}], [hel('GENUNIT_CAP_T'), maskinen('paadrag', 'Kapasitet nå', 'Capacity now')], [hel('GENUNIT_CHIL_S_S'), maskinen('start', 'Slått på fra SD-anlegget', 'Switched on by the BMS')],
    [hel('GENUNIT_STATUS'), {...maskinen('status', 'Hva maskinen gjør nå', 'What the machine does now'), kode: GJOR}], [hel('UNIT_STATUS'), {...si('Hva maskinen gjør nå', 'What the machine does now'), kode: GJOR}], [hel('GENUNIT_HEATCOOL'), {...maskinen('modus', 'Varme eller kjøling nå', 'Heating or cooling now'), kode: {19: VALGT[1], 20: VALGT[0], 21: ['venter', 'standby'], 22: ['varme og kjøling', 'heating and cooling']}}],
    [hel('GENUNIT_CTRL_TYP'), {...maskinen('kilde', 'Styrt lokalt eller fra SD-anlegget', 'Controlled locally or by the BMS'), kode: {0: ['på maskinen', 'at the machine'], 1: ['fra SD-anlegget', 'by the BMS'], 2: ['fra kontakter utenfra', 'by contacts from outside']}}], [hel('PUMPSTAT_CAPPOWER'), maskinen('avgitt', 'Avgitt effekt', 'Thermal power')],
    [hel('GENUNIT_HC_SEL(_rd|_wr)?'), {...si('Varme eller kjøling, valgt', 'Heating or cooling, chosen'), kode: VALGT}], [hel('GENUNIT_SP_SEL(_rd|_wr)?'), {...si('Hvilket settpunkt som brukes', 'Which setpoint is used'), kode: {0: ['automatisk', 'automatic'], 1: ['settpunkt 1', 'setpoint 1'], 2: ['settpunkt 2', 'setpoint 2']}}],
    [hel('GENUNIT_CTRL_WT|LOADFACT_ctrl_avg'), si('Vanntemperaturen det reguleres etter', 'The water temperature it is controlled by')], [hel('LOADFACT_delta_t'), si('Temperaturforskjell, vann', 'Water temperature difference')], [hel('TEMP_CHWSTEMP'), si('Felles vann fra maskinene som går sammen', 'Common water of the machines that run together')],
    ...['c', 'h'].flatMap((b) => [1, 2].map((n) => [hel(`SETPOINT_${b}sp${n}`), si(`Settpunkt ${n}, ${b === 'c' ? 'kjøling' : 'varme'}`, `Setpoint ${n}, ${b === 'c' ? 'cooling' : 'heating'}`)])),
    [hel('PRESSURE_wtr_in|PUMPSTAT_CL_WPIN'), si('Vanntrykk inn', 'Entering water pressure')], [hel('PRESSURE_wtr_out|PUMPSTAT_CL_WPOUT'), si('Vanntrykk ut', 'Leaving water pressure')], [hel('PUMPSTAT_CL_DvPos'), {art: 'pumpe', nr: 1, rolle: 'paadrag', si: ['Turtall på vannpumpa', 'Water pump speed']}],
    [hel('GENUNIT_ALM'), {rolle: 'alarm', kode: {...INGEN, 1: ['går delvis', 'partly running'], 2: ['har stoppet', 'shut down']}, al: ['Alarm på maskinen', 'Alarm on the machine'], si: ['Alarm på maskinen', 'Alarm on the machine']}], [hel('ALARMRST_ALM'), {rolle: 'alarm', kode: INGEN, al: ['Alarm på maskinen', 'Alarm on the machine'], si: ['Alarm på maskinen', 'Alarm on the machine']}],
    ...[1, 2, 3, 4, 5].map((n) => [hel(`ALARMRST_alarm_${n}c`), {rolle: 'alarm', kode: INGEN, nummer: true, al: ['Alarm på maskinen, kode', 'Alarm on the machine, code'], si: [`Alarmkode ${n}`, `Alarm code ${n}`]}]), ...alarmene,
    [hel('GENUNIT_DEM_LIM'), maskinen('grense', 'Kapasitetsgrense som gjelder', 'Capacity limit in force')], [hel('GENUNIT_CTRL_PNT_wr'), si('Settpunkt fra SD-anlegget', 'Setpoint from the BMS')], [hel('GENUNIT_DEM_LIM_wr'), si('Kapasitetsgrense fra SD-anlegget', 'Capacity limit from the BMS')],
    [hel('GENUNIT_CHIL_S_S_wr'), si('Av og på fra SD-anlegget', 'On and off from the BMS')], [hel('RUNTIME_hr_mach'), si('Driftstimer, maskinen', 'Run hours, the machine')], [hel('RUNTIME_st_mach'), si('Antall starter, maskinen', 'Starts, the machine')],
    ...[['A', 1], ['B', 2], ['C', 3]].flatMap(([b, n]) => { const l = b.toLowerCase(); return [
      ...rader({paadrag: `GENUNIT_CAP${b}_T`, hTemp: `TEMP_SCT_${b}`, lTemp: `TEMP_SST_${b}`, hTrykk: `PRESSURE_DP_${b}`, lTrykk: `PRESSURE_SP_${b}`, sugegass: `LOADFACT_SUCT_T_${b}`, overhet: `LOADFACT_SH_${b}`, stilling: `OUTPUTS_EXVPos${b}`}, (r) => krets(n, r, b)),
      ...FIRE.flatMap((m) => rader({drift: `OUTPUTS_CP_${b}${m}`, timer: `RUNTIME_hr_cp_${l}${m}`, starter: `RUNTIME_st_cp_${l}${m}`}, (r) => komp(n, m, r, b + m))), [hel(`RUNTIME_nb_def_${l}`), si(`Antall avriminger, krets ${b}`, `Defrosts, circuit ${b}`)], [hel(`TEMP_DEFRT_${b}`), si(`Avrimingsføler, krets ${b}`, `Defrost sensor, circuit ${b}`)]]; })];
  return {DAIKIN: D, CARRIER: C};
})();

/* What the numbers of a Daikin MicroTech stand for. In front the number, with how much it matters behind a slash where the same number is two things
   (1 a warning, 2 it is held back, 3 it has stopped), then how the same fault is written when it has an object of its own, then the words.
   Three lists from the maker have been held against each other. The numbers they do not agree on (202, 205, 226, 228, 230, 234 to 236 and 239)
   are left out, and are said as the number they are. */
const DAIKIN_FEIL = String.raw`
1,149|co?ndentwtemp(sen|fail)|Føleren for vann inn på kondensatoren er defekt|Condenser entering water sensor faulty
2,163|eva?pentwtemp(sensor)?(sen|fail)|Føleren for vann inn på fordamperen er defekt|Evaporator entering water sensor faulty
4|co?ndlvgwtemp(sen|fail)|Føleren for vann ut av kondensatoren er defekt|Condenser leaving water sensor faulty
162,164,195,196|eva?p(lvg)?w(ater)?temp(sen|fail)|Føleren for vann ut av fordamperen er defekt|Evaporator leaving water sensor faulty
3,159|liquidtsenf|Temperaturføleren i væskerøret er defekt|Liquid line temperature sensor faulty
158||Trykkføleren i væskerøret er defekt|Liquid line pressure sensor faulty
5||Fordamperpumpa er klar for service|Evaporator pump due for service
6||Kondensatorpumpa er klar for service|Condenser pump due for service
7||Kompressoren er klar for service|Compressor due for service
8|badset\w*|Settpunktsignalet utenfra er utenfor området|External setpoint signal out of range
9|baddemand\w*|Signalet for kapasitetsgrense er utenfor området|Demand limit signal out of range
14|badcurr\w*|Signalet for strømgrense er utenfor området|Current limit signal out of range
10,64|restartdelaypwrlrun|inhibitpwrloss|Strømmen falt ut under drift|Power was lost while running
11|powerrestore|Strømmen er tilbake etter et utfall|Power is back after an outage
12|fail(ed)?pumpdown|Nedpumpingen ble ikke ferdig|Pumpdown did not finish
13|externalevent|Ekstern hendelse|External event
194|externalalarm|Ekstern alarm|External alarm
15|alarmlimitctrlrcommfail|Ingen kontakt med tilleggsmodulen|No contact with the option module
16|refrigcharge|For lite kuldemedium|Refrigerant charge low
17|(master|slave\d)commerr|Ingen kontakt mellom maskinene|No contact between the machines
22||Oljesumpen er for varm|Oil sump too hot
24|econrefpress|Trykkføleren på economiseren er defekt|Economiser pressure sensor faulty
25|econreftemp|Temperaturføleren på economiseren er defekt|Economiser temperature sensor faulty
26||Feil på ekspansjonsventilen til economiseren|Economiser expansion valve fault
28||Ingen kontakt med ventilmodulen til economiseren|No contact with the economiser valve module
27|(dc)?fan(alm|fault)|Feil på viftene|Fan fault
33,227|fancommalm|Ingen kontakt med viftene|No contact with the fans
29/1||Feil på varmgassventilen|Hot gas bypass fault
29/3,30/3,31/3,156|groundfault|mtrearthlkg|Jordfeil|Ground fault
30/1||Ingen kontakt med energimåleren|No contact with the energy meter
32|evapexvcommfail|exvcrtlrcomfail|Ingen kontakt med ekspansjonsventilen|No contact with the expansion valve
34,127|lowpr(diffor\w*)?|(lopress|pres)ratio(low)?|For liten trykkforskjell over kompressoren|Too little pressure difference across the compressor
35,105|multistartfail|didnotstart|Kompressoren starter ikke|The compressor does not start
36|evapexvmtrfault|Feil på ekspansjonsventilen|Expansion valve fault
37,134|highvfdcurrent|Frekvensomformeren trekker for mye strøm|Inverter current too high
38||Føleren for vann inn i varmegjenvinneren er defekt|Heat recovery entering water sensor faulty
39||Føleren for vann ut av varmegjenvinneren er defekt|Heat recovery leaving water sensor faulty
40|switchboxtemphigh|Det er for varmt i el-skapet|The electrical cabinet is too hot
41|switchboxsensfault|Temperaturføleren i el-skapet er defekt|Cabinet temperature sensor faulty
42||Feil på avrimingsventilen|Defrost valve fault
43||Fare for frost i varmegjenvinneren|Heat recovery close to freezing
44||Temperaturene over varmegjenvinneren er byttet om|Heat recovery water temperatures are inverted
45||Føleren for kuldemediet er defekt|Refrigerant sensor faulty
46||Ingen kontakt med Smart Grid|No contact with Smart Grid
47,48||Føleren på glykolkretsen er defekt|Glycol circuit sensor faulty
49||Alarm fra glykolpumpa|Alarm from the glycol pump
50||Ingen kontakt med glykolpumpa|No contact with the glycol pump
51||Alarm på felles turtemperatur|Alarm on the common leaving water temperature
52||Føleren for varmt tappevann er defekt|Hot water sensor faulty
54||Føleren for frikjøling er defekt|Free cooling sensor faulty
65|inhibitoatlow|outdoorairtemplow|For kaldt ute til å starte|Too cold outside to start
66,67|(inhbtload|inhibit)condpress?hi|cond\drefpressureinhload|Kapasiteten holdes igjen av høyt kondensatortrykk|Capacity held back by high condenser pressure
68,69|unloadcondpress?hi|cond\drefpressureunload|Kapasiteten tas ned av høyt kondensatortrykk|Capacity reduced by high condenser pressure
70||Kondensatorpumpa går mot frost|Condenser pump runs against freezing
71||Kondensatorpumpe 1 feilet, den andre er startet|Condenser pump 1 failed, the other was started
72||Kondensatorpumpe 2 feilet, den andre er startet|Condenser pump 2 failed, the other was started
73||Kapasiteten holdes igjen av varm trykkgass|Capacity held back by hot discharge gas
74||Settpunktet forskyves ikke, føleren for vann inn er defekt|No setpoint reset, the entering water sensor is faulty
75,76|(inhbtload|inhibit)evappress?low?|evaprefpressureinhload|Kapasiteten holdes igjen av lavt fordampertrykk|Capacity held back by low evaporator pressure
77,78|unloadevappress?low|evaprefpressureunload|Kapasiteten tas ned av lavt fordampertrykk|Capacity reduced by low evaporator pressure
79|unload(ampshi|currenthi)|currentunl|Kapasiteten tas ned av høy motorstrøm|Capacity reduced by high motor current
80/1||Kapasiteten tas ned av varm trykkgass|Capacity reduced by hot discharge gas
80/2||Fordamperpumpa går mot frost|Evaporator pump runs against freezing
81||Fordamperpumpe 1 feilet, den andre er startet|Evaporator pump 1 failed, the other was started
82||Fordamperpumpe 2 feilet, den andre er startet|Evaporator pump 2 failed, the other was started
83||Maskinen melder et problem, årsaken står i displayet|The machine reports a problem, the cause is on its display
84|holdampshi|currenthold|Kapasiteten holdes igjen av høy motorstrøm|Capacity held back by high motor current
85||Korte spenningsfall|Short voltage dips
86||Frikjølingen holdes igjen, ventilen står feil|Free cooling held back, valve in the wrong position
94,242||For lavt vanntrykk etter pumpa|Water pressure after the pump too low
20,208/1|igvpositionwarn|Ledeskovlene står ikke der de skal|Inlet guide vanes out of position
96,97,98||Føleren i statoren er defekt|Stator temperature sensor faulty
99||Føleren i motorspalten er defekt|Motor gap sensor faulty
100||Føleren i motorhuset er defekt|Motor case sensor faulty
101||Føleren ved rotorpumpa er defekt|Rotor pump sensor faulty
102||Trykkføleren på trykksiden er defekt|Discharge pressure sensor faulty
103|suctpresslow|For lavt sugetrykk|Suction pressure too low
104|dischpresshigh|For høyt trykk etter kompressoren|Discharge pressure too high
106|statortemphigh|Statoren er for varm|Stator too hot
107|mtrgaptemphigh|Motorspalten er for varm|Motor gap too hot
108|rtrpmpshtlow|For lite overhetning ved rotorpumpa|Rotor pump superheat too low
109,219|surgetempalm|Kompressoren pulserer (surge)|Compressor surge
110|motorspeedflt|Feil på turtallet til kompressoren|Compressor speed fault
111|nocompstopalm|Kompressoren stoppet ikke|The compressor did not stop
112|mbcfault|Feil på magnetlagrene|Magnetic bearing fault
113|igvdriverflt|Feil på ledeskovlene|Inlet guide vane fault
114|igvcalibflt|Ledeskovlene lot seg ikke kalibrere|Inlet guide vanes could not be calibrated
115|enrelayoffflt|Startreleet er ute|Enable relay is off
116|mbcmdbscomflt|Ingen kontakt med magnetlagrene|No contact with the magnetic bearings
118|mbcorbiterror|Rotoren vandrer i magnetlagrene|The rotor wanders in its magnetic bearings
119|primarypwrfail|Strømmen til kompressoren er borte|Power to the compressor is gone
121||Trykkføleren på sugesiden er defekt|Suction pressure sensor faulty
128|oatempsenfail|Uteføleren er defekt|Outdoor sensor faulty
129,217|currenthi|For høy motorstrøm|Motor current too high
131,218||For lav motorstrøm|Motor current too low
132,133|(mtr|motor)protect|Motorvernet har løst ut|Motor protector tripped
135|motortemphi|Kompressormotoren er for varm|Compressor motor too hot
136|motort(emp)?(fail|sens)|Føleren i kompressormotoren er defekt|Compressor motor sensor faulty
137|(main|mtr)phaseloss|En fase mangler|A phase is missing
138||Feil fasefølge|Wrong phase sequence
139|overvoltage|For høy spenning|Voltage too high
140|undervoltage|For lav spenning|Voltage too low
141,142|condpress?(fail|sen)|condpsenf|Trykkføleren på kondensatoren er defekt|Condenser pressure sensor faulty
143|condflowloss|Vannstrømmen gjennom kondensatoren falt bort|Condenser water flow lost
144,145|condpress?hi|highpress|For høyt kondensatortrykk|Condenser pressure too high
146||Motoren trekker strøm mens kompressoren er av|Motor current while the compressor is off
147|dischtemp(fail|sen)|Føleren for trykkgass er defekt|Discharge temperature sensor faulty
148|dischtemphi|For varm trykkgass|Discharge gas too hot
150|evap(flowloss|waterflow)|Vannstrømmen gjennom fordamperen falt bort|Evaporator water flow lost
151,197,198|evaplvgwtemplow|evap\dfreezeprotect|Fare for frost i fordamperen|Evaporator close to freezing
233|condlvgwtemplow|Fare for frost i kondensatoren|Condenser close to freezing
152,153|evappress?low|lowevpr|For lavt fordampertrykk|Evaporator pressure too low
154,155|evappress?(fail|sen)|evappsenf|Trykkføleren på fordamperen er defekt|Evaporator pressure sensor faulty
157||For lavt løftetrykk|Lift pressure too low
160,161|nbrrestarts|restartsalm|For mange omstarter, startsperret|Too many restarts, locked out
165,166|mechpress?hi|Høytrykksvakten har løst ut|High pressure switch tripped
186,187|mech(lopress|preslow)|Lavtrykksvakten har løst ut|Low pressure switch tripped
167,179||For lavt oljetrykk|Oil pressure too low
168||Oljen er for varm|Oil too hot
169||Oljen er for kald|Oil too cold
170,175||Temperaturføleren i oljen er defekt|Oil temperature sensor faulty
171|oillevellow|For lavt oljenivå|Oil level too low
172|oilfilterp(res)?hi|For høyt trykkfall over oljefilteret|Oil filter pressure drop too high
173,174|oil(presfail|feedpsen)|Trykkføleren i oljen er defekt|Oil pressure sensor faulty
237/2||Problem med ventilen til economiseren|Economiser valve problem
238/2||Føleren for vann inn på economiseren er defekt|Economiser entering water sensor faulty
238/3||Føleren for sugegass viser feil|Suction temperature sensor reads wrong
240/1|oilfeedloss|Kompressoren får ikke olje|The compressor gets no oil
176|phasevoltage|pvmgfp|Fasevakten har løst ut|Phase monitor tripped
177|starterfault|Feil på motorstarteren|Motor starter fault
178||Starteren gikk ikke over i full drift|The starter did not make its transition
180||For lite underkjøling|Too little subcooling
181,182||For høy overhetning på sugesiden|Suction superheat too high
183|sucttemp(fail|sen)|Føleren for sugegass er defekt|Suction temperature sensor faulty
184||Starten ble avbrutt, ledeskovlene sto feil|Start aborted, guide vanes out of position
185||Feil på kompressoren|Compressor fault
188|\w*boardoffline|cmpctrlrcomfail|Et av styrekortene svarer ikke|One of the controller boards does not answer
189|(comp)?nopress?ch(gat)?start|Trykket endret seg ikke etter start|The pressure did not change after start
190|(comp)?nopressstart|Ikke noe trykk ved start|No pressure at start
191|slidepossenf|Føleren for sleidens stilling er defekt|Slide position sensor faulty
192|emergencystop\w*|Nødstoppen er slått inn|Emergency stop is in
193|evapwtempinverted|Temperaturene over fordamperen er byttet om|Evaporator water temperatures are inverted
199|vfdfault|Feil på frekvensomformeren|Inverter fault
200,209/1,216,232|vfd(temphi|ovrhtwarn|cardtemphi)|ctrlcardtmphi|Frekvensomformeren er for varm|Inverter too hot
201,117|vfd(commfail|mdbscomflt)|Ingen kontakt med frekvensomformeren|No contact with the inverter
206/3|gasleakage|Lekkasje av kuldemedium|Refrigerant leak
212,214||Føleren for differansetrykk er defekt|Differential pressure sensor faulty
213,215||For høyt trykkfall på vannsiden|Water pressure drop too high
220,221||For lavt trykkfall på vannsiden|Water pressure drop too low
222||Maskinen er ikke ferdig satt opp|The machine has not been set up
224,225||Frikjølingsventilene står ikke der de skal|The free cooling valves are not where they should be
231|tankwtsenf|Føleren i tanken er defekt|Tank sensor faulty
240/3|wateroverheatalm|Vannet er for varmt|The water is too hot
241||Alarm på varmt tappevann|Hot water alarm
|dhwantilegalmev|Legionellaprogrammet melder fra|The legionella programme reports
245||Kilden er for kald|The source is too cold
|dischsheatlow|lowdischshalm|For lite overhetning i trykkgassen|Discharge superheat too low
|shutdownalm|Stoppet av en feil|Stopped by a fault
`;
/* The air-cooled heat pumps keep their faults as words with a bit for each. What is the same fault as one above has the number of it. */
const DAIKIN_BIT = {
  u1: {7: 9, 10: 163, 11: 150, 12: 151, 14: 162, 15: ['Fordamperpumpa melder feil', 'Evaporator pump fault']}, u2: {1: 194, 2: 13, 14: 65, 15: 8}, u3: {0: 128, 1: 15, 15: 11},
  u4: {0: ['Ingen kontakt med styringen for varmtvann', 'No contact with the hot water controller'], 1: ['Ingen kontakt med pumpa', 'No contact with the pump'], 2: 241, 3: ['Klokka er ikke stilt', 'The clock has not been set'], 4: ['Ingen kontakt med utedelen', 'No contact with the outdoor unit'],
    5: ['Innedel og utedel hører ikke sammen', 'Indoor and outdoor unit do not match'], 6: ['Programmene i innedel og utedel passer ikke sammen', 'The programs of the indoor and outdoor unit do not match'], 7: 206, 8: ['Gassføleren er defekt', 'Gas sensor faulty'], 9: 231, 10: '240/3', 11: ['Legionellaprogrammet melder fra', 'The legionella programme reports'],
    12: ['Ingen kontakt med ventilstyringen', 'No contact with the valve controller'], 13: ['Feil på avtrekksvifta', 'Extraction fan fault'], 14: 156, 15: 201},
  u5: {0: ['Ingen kontakt med gassføleren i kompressorboksen', 'No contact with the leak detector in the compressor box'], 1: ['Ingen kontakt med gassføleren i hovedskapet', 'No contact with the leak detector in the main panel'], 2: ['Ingen kontakt med gassføleren i slaveskapet', 'No contact with the leak detector in the slave panel'], 3: 15},
  k1: {0: 142, 1: 147, 4: 24, 5: 25, 6: 155, 10: 27, 11: 206, 13: 145, 14: 148}, k2: {0: 135, 2: 134, 6: ['For lite overhetning i trykkgassen', 'Discharge superheat too low'], 7: 153, 8: 127, 10: 166, 11: 190, 12: 189, 15: 12}, k3: {5: 183, 7: 201, 8: 199}, k4: {2: 33, 3: 199},
};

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

/* «keys|what stands in front|norsk|english|role,art=,sted=» to a list per key. SYS is the folder the unit's own settings lie in. «ukjent» is a word
   for a point nothing else is known about, never instead of what its code says, and «type=» is the kind of point it holds for. */
function lesHaler(t) {
  const ut = new Map();
  for (const l of t.trim().split('\n')) {
    const [nk, foer, nb, en, mer] = l.split('|'), nye = {}, bare = {};
    for (const m of (mer || '').split(',').filter(Boolean)) { const [k, v] = m.split('='); if (k === 'ukjent' || k === 'type') bare[k] = v || true; else if (v === undefined) nye.rolle = k; else nye[k] = v; }
    const under = foer ? new RegExp(foer.split(',').filter(Boolean).map((f) => (f === 'SYS' ? '(^|[._/])(system|iv\\d*)[._]$' : f)).join('|')) : null, naken = !!foer && foer.endsWith(',');
    for (const k of nk.split(',')) { if (!ut.has(k)) ut.set(k, []); ut.get(k).push({under: naken && k !== 'ur' ? null : under, si: nb ? [nb, en] : null, nye, ...bare}); }
  }
  return ut;
}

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
    FO: 'omformer', UP: 'system', LZ: 'varmekabel', NT: 'tank', LI: 'varmekabel', ML: 'avgasser',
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

  DAIKIN_FEIL, DAIKIN_BIT,

  /* A controller from a factory calls its points the same in every plant it is sent to, and among two thousand of them the twenty that are the
     plant are these. `merke` is what no other maker writes: three of them, and it is known who made it. Only then is the list looked in, and what
     is not in it is a setting, a limit or something worked out, and no part of the plant. A Corrigo stood with SAFLowSpeedPressure as what the
     fan gave and the two CO2 limits as sensors in the extract, a GOLD with the four points of a curve as four temperatures in the intake, and
     a chiller as an air handler.
     The name is there whether the part was bought or not. `valgfri` is drawn when it does something, or has done: `timer` is how long it has
     run, or whatever else tells that it is there. `over0` counts only when it reads more than nothing. `null0`: a 0 is an input with nothing on it.
     `type` is the kind of recovery it tells of, and `si` what it is when that is no part of a drawing. `volt`: the output is 0 to 10 V where the
     unit gives none, and `mb` that over Modbus the register is there whether the part is or not. `nest` is the next best: it counts where the
     first one reads nothing, and `over` a state that is an alarm when it is above that number, which `al` is what to call. `feil` is a number that
     says which fault it is, `om` what the description has to say for the name to mean this, and `ellers` what it means when it does not. `maskin` is
     a chiller or a heat pump, which has a drawing of its own. `kode` has the words for a state that is only a number, `enheter` what a bare number is counted in, and
     `tom` is what a sensor that is not there reads. `foran` is what a list from the maker has in front of the name, `ogsaa` a second part the same point speaks for, and `sum` the alarms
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
      [/^DriftMode$/, {rolle: 'vender', si: ['Driftsmodus', 'Run mode'], kode: {100: ['lav hastighet', 'low speed'], 200: ['høy hastighet', 'high speed']}}],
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
    carrier: {navn: 'Carrier', maskin: true, tom: -17.778, merke: /^(GENUNIT_|PUMPSTAT_|LOADFACT_|ALARMRST_|MSTSLAVE_|GENCONF_)/, sum: [/^GENUNIT_ALM$/, /^ALARMRST_ALM$/, /^ALARMRST_alarm_\dc$/],
      enheter: [[/^LOADFACT_(delta_t|SH_[A-C])$/, 'K'], [/^(TEMP_\w+|GENUNIT_CTRL_(PNT|WT)(_rd|_wr)?|SETPOINT_[ch]sp\d|LOADFACT_(ctrl_avg|SUCT_T_[A-C])|DRV_CTRL_sct_sp_[a-c])$/, '°C'], [/^(PRESSURE_\w+|PUMPSTAT_CL_(WPIN|WPOUT|FILTR|WPMIN))$/, 'kPa'], [/^PUMPSTAT_CL_WFLOW$/, 'l/s'], [/^PUMPSTAT_CAPPOWER$/, 'kW'],
        [/^(GENUNIT_(CAP[A-C]?_T|DEM_LIM(_rd|_wr)?)|OUTPUTS_EXVPos[A-C]|PUMPSTAT_CL_DvPos)$/, '%'], [/^RUNTIME_hr_/, 'h']], liste: [
      [/^TEMP_LWT$/, {art: 'temp', sted: 'tur', rolle: 'pv'}], [/^GENUNIT_CTRL_PNT$/, {art: 'temp', sted: 'tur', rolle: 'sp'}], [/^TEMP_EWT$/, {art: 'temp', sted: 'retur', rolle: 'pv'}], [/^TEMP_OAT$/, {art: 'temp', sted: 'ute', rolle: 'pv'}], [/^PUMPSTAT_CL_WFLOW$/, {art: 'mengde', sted: 'tur', rolle: 'pv', si: ['Vannmengde gjennom maskinen', 'Water flow through the machine']}],
      [/^PUMPSTAT_CL_PUMP_1$/, {art: 'pumpe', nr: 1, rolle: 'drift', si: ['Pumpe 1', 'Pump 1']}], [/^PUMPSTAT_CL_PUMP_2$/, {art: 'pumpe', nr: 2, rolle: 'drift', valgfri: true, si: ['Pumpe 2', 'Pump 2']}], ...CARRIER]},
    // The MicroTech controller of a Daikin, water-cooled or air-cooled, by the longer names and by the newer ones.
    daikin: {navn: 'Daikin', maskin: true, feilnavn: true, uten: /['._]/g, merke: /^(ActiveLvgWaterTarget|ActTempStp|ChillerCapacity|ActCapacity|ActiveCapacityLimit|ActCapacityLim|LvgEvapWaterTempUnit|EvapLvgWTemp|AVFaultAlarmCode|AVProblemAlarmCode|AVWarningAlarmCode)$/,
      sum: [/^(AlarmDigitalOutput|AlarmOutput)$/, /^(Unit|C\d)[.']?ShutdownAlm$/, /^AV(Fault|Problem|Warning)Alarm$/],
      enheter: [[/^(ChillerCapacity|ActCapacity|Act(ive)?CapacityLim(it)?|(Network)?CapacityLimit(Pct|Setpoint|Setpt)|C\dComp\d(RLA(Percent)?|ActCap(acity)?))$/, '%'], [/(OperHours|RunHours|RunHrs\d?|Comp\dHours)$/, 'h'], [/(WaterTarget|TempStp|TempSetpoint|WTemp|WaterTemp(Unit)?|SatRefTemp|SuctTemp|DischTemp|OutdoorAirTemp)$/, '°C']], liste: DAIKIN},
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

  /* An air handler with English letters for its parts, as much of the world has them: SAT, RF_SPD, AHU-1.CHW-VLV, and Siemens' own way of it,
     Ahu01'FanSu'Spd. No maker is known by it, so the names alone do not say that it is one: see `engelskAv` in nabe-tolk.js. The name is tried
     from its first piece and in, with nothing between the pieces. */
  ENGELSK: (() => {
    const o = (s) => new RegExp(`^(?:${s})$`, 'i'), T = 'T(?:e?mp(?:erature)?)?', SP = '(?:SP|STPT|SETPT|SETP|SETPOINT|SPT)', UT = '(?:SPD|SPEED|VFD|VSD|O|OUT|OUTPUT|SIG|SIGNAL|MOD|PCT|HZ|CTL|CTRL|POS|POSITION|CMDPCT|DEM|DEMAND)', GAA = '(?:STS?|STAT|STATUS|S|RUN|RUNNING|PRF|PROOF|FB|FBK|ON)', SKAL = '(?:C|CMD|COMMAND|SS|STARTSTOP|ENA?|ENABLE|START)', GALT = '(?:ALM|ALARM|FLT|FAULT|TRIP|FAIL)';
    const TIL = '(?:SA|DA|LA|SUP|SU|SPLY|SUPPLY|SUPPLYAIR|DISCHARGEAIR|DISCH|DISCHAIR|SPLYAIR|SUPAIR)', AV = '(?:RA|ETA|EX|EXT|RET|RETURN|RETURNAIR|EXTRACT|EXTRACTAIR|RETAIR)', KAST = '(?:EA|EHA|EH|EXH|EXHAUST|EXHAUSTAIR|EXHAIR)', INN = '(?:OA|OSA|ODA|OUTSIDEAIR|OUTDOORAIR|OUTAIR|OSAIR|FRESHAIR)';
    const VT = '(?:SF|SAF|SUPFAN|SUPPLYFAN|SPLYFAN|FANSU|FANSUP|SUFAN|SUPPLYAIRFAN)\\d?', VA = '(?:RF|RAF|EF|EAF|RETFAN|RETURNFAN|EXHFAN|EXHAUSTFAN|EXTRACTFAN|EXTFAN|FANEX|FANEH|FANEXT|EXFAN|RETURNAIRFAN|EXHAUSTAIRFAN)\\d?';
    const VENT = '(?:VLV|VALVE|V|CV|COILVLV|COILVALVE|VLVPOS|VALVEPOS)', VARM = '(?:HTG|HEATING|HEAT|HTNG|HW|HHW|HC|HCL|HTGCOIL|HEATINGCOIL|HOTWATER)', KALD = '(?:CLG|COOLING|COOL|CHW|CHWC|CW|CC|CCL|CLGCOIL|COOLINGCOIL|CHILLEDWATER)', ETTER = '(?:RH|RHT|REHEAT|RHC|REHEATCOIL)', FOR = '(?:PH|PHT|PREHEAT|PHC|PREHEATCOIL)', ROT = '(?:HRW|ERW|HRU|HRV|ERV|ERU|HWL|WHEEL|HEATWHEEL|ENTHWHEEL|ENERGYWHEEL|ROTOR|ROTHEXG|HEXG|HREC|ERC|ERCHREC|HEATRECOVERY|HEATREC|HEATRECOVERYWHEEL|ENERGYRECOVERYWHEEL|HEATRECWHEEL)';
    const temp = (hvor, sted) => [[o(`${hvor}${T}|T${hvor}`), {art: 'temp', sted, rolle: 'pv'}], [o(`${hvor}${T}${SP}|T${hvor}${SP}|SP?T${hvor}|SP${hvor}${T}|${SP}${hvor}${T}`), {art: 'temp', sted, rolle: 'sp'}]];
    const vifte = (hva, sted) => [[o(`${hva}${UT}`), {art: 'vifte', sted, rolle: 'paadrag'}], [o(`${hva}${GAA}`), {art: 'vifte', sted, rolle: 'drift'}], [o(`${hva}${SKAL}`), {art: 'vifte', sted, rolle: 'start'}], [o(`${hva}${GALT}`), {art: 'vifte', sted, rolle: 'alarm'}]];
    const batteri = (hva, hvor) => [[o(`${hva}${VENT}(?:${UT}|${SKAL})?`), {art: 'ventil', hvor, rolle: 'paadrag'}], [o(`${hva}(?:PUMP|PU|PMP|P)${GAA}`), {art: 'pumpe', hvor, rolle: 'drift'}], [o(`${hva}(?:PUMP|PU|PMP|P)${SKAL}?`), {art: 'pumpe', hvor, rolle: 'start'}], [o(`${hva}(?:PUMP|PU|PMP|P)${GALT}`), {art: 'pumpe', hvor, rolle: 'alarm'}]];
    const spjeld = (hva, sted) => [[o(`${hva}(?:DMPR?|DAMPER|DPR)(?:${UT}|${SKAL})?|DMP${hva}(?:${UT}|${SKAL})?`), {art: 'spjeld', sted, rolle: 'paadrag'}], [o(`${hva}(?:DMPR?|DAMPER|DPR)${GAA}|DMP${hva}${GAA}`), {art: 'spjeld', sted, rolle: 'drift'}]];
    return [...temp(INN, 'ute'), ...temp(TIL, 'tilluft'), ...temp(AV, 'avtrekk'), ...temp(KAST, 'avkast'), [o(`(?:MA|MX|MIXEDAIR|MIXAIR)${T}|TMX`), {art: 'temp', sted: 'ettergjenvinner', rolle: 'pv', si: ['Temperatur blandet luft', 'Mixed air temperature'], kalt: ['Blandet', 'Mixed']}],
      ...vifte(VT, 'tilluft'), ...vifte(VA, 'avtrekk'), ...batteri(VARM, 'varmebatteri'), ...batteri(KALD, 'kjolebatteri'), ...batteri(ETTER, 'ettervarme'), ...batteri(FOR, 'forvarme'), ...spjeld(INN, 'inntak'), ...spjeld(KAST, 'avkast'),
      [o(`${ROT}${UT}|${ROT}VLV(?:${UT})?`), {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'paadrag'}], [o(`${ROT}${GAA}`), {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'drift'}], [o(`${ROT}${SKAL}`), {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'start'}], [o(`${ROT}${GALT}`), {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'alarm'}], [o(`${ROT}(?:EFF|EFCY|EFFICIENCY)`), {art: 'gjenvinner', hvor: 'gjenvinner', rolle: 'virkningsgrad'}],
      [o(`DSP|DUCTSTATIC(?:PRESS(?:URE)?)?|DUCTPRESS(?:URE)?|STATICPRESS(?:URE)?|${TIL}(?:SP|P|PR|PRS|PRESS|PRESSURE|STATIC|STATICPRESS(?:URE)?)|PSU`), {art: 'trykk', sted: 'tilluft', rolle: 'pv'}], [o(`DSP${SP}|DUCTSTATIC(?:PRESS(?:URE)?)?${SP}|STATICPRESS(?:URE)?${SP}|${TIL}(?:P|PR|PRESS|PRESSURE|STATIC)${SP}|SPPSU`), {art: 'trykk', sted: 'tilluft', rolle: 'sp'}],
      [o(`${AV}(?:P|PR|PRS|PRESS|PRESSURE|STATIC)|PEX`), {art: 'trykk', sted: 'avtrekk', rolle: 'pv'}], [o(`${TIL}(?:FLOW|CFM|VOL|AIRFLOW|FLW)`), {art: 'mengde', sted: 'tilluft', rolle: 'pv'}], [o(`${TIL}(?:FLOW|CFM|VOL|AIRFLOW|FLW)${SP}`), {art: 'mengde', sted: 'tilluft', rolle: 'sp'}], [o(`(?:${AV}|${KAST})(?:FLOW|CFM|VOL|AIRFLOW|FLW)`), {art: 'mengde', sted: 'avtrekk', rolle: 'pv'}],
      [o(`(?:${AV}|${KAST})(?:FLTR|FILT|FILTER|FIL)(?:DP|PD|STS|STAT|STATUS|DIFF|DIFFPRESS)?|FILEX(?:DP|PD)?`), {art: 'filter', sted: 'avtrekk', rolle: 'pv'}], [o(`(?:${TIL}|${INN}|PRE|PRI|MA)?(?:FLTR|FILT|FILTER|FIL)(?:DP|PD|STS|STAT|STATUS|DIFF|DIFFPRESS)?|FLTDP|FILSU(?:DP|PD)?`), {art: 'filter', sted: 'inntak', rolle: 'pv'}], [o(`(?:${TIL}|${INN}|PRE|PRI|MA)?(?:FLTR|FILT|FILTER|FLT|FIL)(?:${GALT}|DIRTY)|DIRTYFILTER`), {art: 'filter', sted: 'inntak', rolle: 'alarm'}],
      [o(`(?:${AV}|RETAIR)?CO2(?:PPM)?`), {art: 'co2', sted: 'avtrekk', rolle: 'pv'}], [o(`${TIL}(?:H|RH|HUM|HUMIDITY)`), {art: 'fukt', sted: 'tilluft', rolle: 'pv'}], [o(`${AV}(?:H|RH|HUM|HUMIDITY)`), {art: 'fukt', sted: 'avtrekk', rolle: 'pv'}], [o('FRZ(?:STAT|ALM|S)?|FZ(?:STAT|S)?|FREEZE(?:STAT|ALARM|ALM)?|LLT(?:ALM)?|LOWLIMIT(?:STAT|ALARM)?|FROST(?:ALM|ALARM|STAT)?'), {art: 'frost', hvor: 'varmebatteri', rolle: 'alarm'}]];
  })(),

  /* The same for the controller of a room: ZNT, ClgSp, HW-VLV, B01'H103'RTemp. See `engelskRom` in nabe-tolk.js. */
  ENGELSKROM: (() => {
    const o = (s) => new RegExp(`^(?:${s})$`, 'i'), SP = '(?:SP|STPT|SETPT|SETP|SETPOINT|SPT)', UT = '(?:O|OUT|OUTPUT|SIG|SIGNAL|POS|POSITION|PCT|CMD|CTL|MOD|DEM|DEMAND)?', ROM = '(?:ZN|ZONE|RM|ROOM|SPACE|SPC|RA)', T = 'T(?:e?mp(?:erature)?)?', VENT = '(?:VLV|VALVE|V)';
    return [[o(`${ROM}${T}|RTE?MP`), {art: 'temp', rolle: 'pv'}], [o(`${ROM}${T}(?:ACT|EFF)?${SP}|${ROM}${SP}|(?:ACT|EFF|CTL|OCC)${SP}|SP(?:R|RM|ROOM|RTEMP|T?R)|SPACT|RTE?MP${SP}`), {art: 'temp', rolle: 'sp'}],
      [o(`(?:OCC)?(?:HTG|HEATING|HEAT|HT|H)(?:OCC)?${SP}|SP(?:H|HTG)(?:CMF|COMF|OCC)?`), {art: 'temp', rolle: 'sp', si: ['Settpunkt varme', 'Heating setpoint']}], [o(`(?:OCC)?(?:CLG|COOLING|COOL|CL|C)(?:OCC)?${SP}|SP(?:C|CLG)(?:CMF|COMF|OCC)?`), {art: 'rompunkt', rolle: 'annet', si: ['Settpunkt kjøling', 'Cooling setpoint']}],
      [o(`(?:HW|HHW|HTG|HEATING|HEAT|RHT|RH|REHEAT|RAD|RADIATOR)${VENT}${UT}|H(?:EA)?TG?OUT(?:PUT)?|${VENT}(?:POS|POSITION|OUT|CMD)|RADVLV${UT}`), {art: 'radiator', rolle: 'paadrag'}], [o(`(?:CHW|CW|CLG|COOLING|COOL)${VENT}${UT}|CLGOUT(?:PUT)?`), {art: 'kjolebatteri', rolle: 'paadrag'}],
      [o(`(?:VAV)?(?:DMPR?|DAMPER|DPR)${UT}`), {art: 'vav', rolle: 'paadrag'}], [o(`(?:SA|DA|SUP|SUPPLY|SUPPLYAIR|ACT|VAV)?(?:FLOW|AIRFLOW|CFM|FLW)`), {art: 'mengde', rolle: 'pv'}], [o(`${ROM}?CO2(?:PPM)?`), {art: 'co2', rolle: 'pv'}], [o(`${ROM}(?:H|RH|HUM|HUMIDITY)`), {art: 'fukt', rolle: 'pv'}],
      [o('OCC(?:SENSOR|SENS|DET|STS?|STATUS)?|OCCUPANCY(?:SENSOR|STATUS)?|MOTION|PIR|PRESDET|PRESENCE'), {art: 'bevegelse', rolle: 'pv'}], [o('(?:SA|DA|SUP|SUPPLYAIR|DISCH)' + T), {art: 'rompunkt', rolle: 'annet', si: ['Temperatur tilluft', 'Supply air temperature']}], [o('(?:SF|FAN)(?:STS?|STATUS|S|RUN)'), {art: 'rompunkt', rolle: 'annet', si: ['Vifte i drift', 'Fan running']}], [o('(?:SF|FAN)(?:SPD|SPEED|OUT)'), {art: 'rompunkt', rolle: 'annet', si: ['Viftehastighet', 'Fan speed']}]];
  })(),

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

  /* The signals a controller has under the same name in every building, said with words. Looked up by the end of the name; # is a number, and is put
     back where the words have one. The second column is what has to stand in front: SpMin is the lowest supply temperature under the system, and the
     lowest output under a fan. The last column is for what the name alone was read wrongly as. */
  HALEORD: lesHaler(String.raw`
x#|utek,kurve,rt\d{3}_u[._]$,[._]k[._]$|Knekkpunkt #, utetemperatur|Breakpoint #, outdoor temperature|innstilling
y#|utek,kurve,rt\d{3}_u[._]$,[._]k[._]$|Knekkpunkt #, settpunkt|Breakpoint #, setpoint|innstilling
rmin|utek,kurve|Laveste settpunkt fra kurven|Lowest setpoint from the curve|innstilling
rmax|utek,kurve|Høyeste settpunkt fra kurven|Highest setpoint from the curve|innstilling
rakt|utek,kurve,rt\d{3}_u[._]$|Utregnet settpunkt|Calculated setpoint|
r_x_akt|utek,kurve|Utetemperaturen kurven bruker|Outdoor temperature the curve uses|
offnatt|utek,kurve,kjolesp|Forskyvning om natta|Offset at night|innstilling
offsett,offset|utek,kurve,kjolesp|Forskyvning av kurven|Offset of the curve|innstilling
kainntak|SYS|||start,art=spjeld,sted=inntak,kode=KaInntak
kaavtrekk|SYS|||start,art=spjeld,sted=avtrekk,kode=KaAvtrekk
s|[._/]kainntak[._/]$|||start,art=spjeld,sted=inntak,kode=KaInntak
s|[._/]kaavtrekk[._/]$|||start,art=spjeld,sted=avtrekk,kode=KaAvtrekk
co2_sp|jv\d+[a-z]?[._/]$|Settpunkt CO2|CO2 setpoint|innstilling
co2_sp||Settpunkt CO2|CO2 setpoint|
nattkjol|SYS|Nattkjøling tillatt|Night cooling allowed|innstilling,hvor=
kjolgjen|SYS|Kjølegjenvinning tillatt|Cooling recovery allowed|innstilling,hvor=
sp_nk1|SYS|Nattkjøling, minste forskjell inne og ute|Night cooling, least difference indoors to outdoors|innstilling
sp_nk2|SYS|Nattkjøling, hysterese|Night cooling, hysteresis|innstilling
sp_nk_start|SYS|Nattkjøling, settpunkt rom|Night cooling, room setpoint|innstilling
spmin|SYS|Laveste tilluftstemperatur|Lowest supply temperature|innstilling
spmax|SYS|Høyeste tilluftstemperatur|Highest supply temperature|innstilling
spmin|jv\d+|Laveste pådrag vifte|Lowest fan output|innstilling
spmax|jv\d+|Høyeste pådrag vifte|Highest fan output|innstilling
spfast|SYS|Fast tilluftstemperatur|Fixed supply temperature|innstilling
spavtrekk|SYS|Ønsket avtrekkstemperatur|Wanted extract temperature|
aktsptill,spakttill|SYS|Gjeldende settpunkt tilluft|Supply setpoint in force|sp
sysvendersd|SYS|Systemvender SD|System switch, BMS|vender
systavle|SYS|Systemvender i tavla|System switch on the panel|vender
systemfeil||Systemfeil|System fault|alarm
modus,ymod|SYS|Valgt regulering|Chosen control|vender
aktmodus,yaktmod|SYS|Regulering nå|Control now|annet
sputeveksel|SYS|Utegrense for utekompensering|Outdoor limit for weather compensation|innstilling
sputelav|SYS|Utegrense for lav hastighet|Outdoor limit for low speed|innstilling
maks_vinkel|SYS|Største spjeldåpning|Largest damper opening|
akt_optimizer|SYS|Optimizer, signal nå|Optimizer, signal now|
sfp||SFP-faktor|Specific fan power|
ur,schedonoff,shedonoff|onoff,|Tidsprogram, drift|Schedule, running|annet
ur,schedlavhoy,shedlavhoy|lavhoy,|Tidsprogram, høy hastighet|Schedule, high speed|annet
ur,schedns,shedns|sc?hedns,|Tidsprogram, nattsenking|Schedule, night setback|annet
ur|lokalt|Lokalt ur i bruk|Local schedule in use|annet
ur||Tidsprogram|Schedule|annet
rem|onoff|Ur fra SD, drift|BMS schedule, running|annet
rem|lavhoy|Ur fra SD, høy hastighet|BMS schedule, high speed|annet
rem|sc?hedns|Ur fra SD, nattsenking|BMS schedule, night setback|annet
rem|sc?hed,[._]ur(_\w+)?[._]$|Ur fra SD|BMS schedule|annet
hb,heartbeat||Livstegn fra SD for urstyring|Heartbeat from the BMS for its schedules|annet
reboot||Start undersentralen på nytt|Restart the controller|annet
bk#_com||Kommunikasjonsfeil, busskobler #|Communication fault, coupler #|alarm
comfault||Kommunikasjonsfeil|Communication fault|alarm
com|xz\d+[._]$|Kommunikasjonsfeil|Communication fault|alarm
qe#||Elektrisk vern|Electrical protection|alarm
qh#,qh#_#||Lekkasjevakt|Leak guard|alarm
xs#||Bryter|Switch|
modul_#_error||Feil på modul #|Fault on module #|alarm
rp|rd\d+[._]$|||pv
sp_natt,sp_na,b_natt||Settpunkt natt|Night setpoint|innstilling
b_spar,sp_spar||Settpunkt sparing|Economy setpoint|innstilling
dz_dag||Dødsone dag|Dead zone by day|innstilling
dz_natt||Dødsone natt|Dead zone at night|innstilling
dz_spar||Dødsone sparing|Dead zone, economy|innstilling
splav||Settpunkt lav|Low setpoint|innstilling
sphoy||Settpunkt høy|High setpoint|innstilling
lys_afors||Lys, forsinkelse av|Light, delay off|innstilling
sp_sb||Settpunkt standby|Standby setpoint|innstilling
rb_fors||Bevegelse, forsinkelse|Motion, delay|innstilling
sputestart,sp_utetemp||Utetemperatur for start|Outdoor temperature for start|innstilling
sputehyst||Utetemperatur, hysterese for stopp|Outdoor temperature, hysteresis for stop|innstilling
sputelimit1||Utetemperatur for 50 %|Outdoor temperature for 50 %|innstilling
sputelimit2||Utetemperatur for 100 %|Outdoor temperature for 100 %|innstilling
rt_uteblokk||Kjøling sperret under utetemperatur|Cooling blocked below outdoor temperature|innstilling
ll_virkningsgrad||Grense for lav virkningsgrad|Limit for low efficiency|innstilling
frikj_akt,frikj_aktiv||Frikjøling aktiv|Free cooling active|
sp_tid|xs6\d\d|Overtid, varighet|Overtime, duration|innstilling
start|xs6\d\d|Overtid, start|Overtime, start|
aktdag||Forbruk i dag|Use today|annet
fordag||Forbruk i går|Use yesterday|annet
aktuke||Forbruk denne uka|Use this week|annet
foruke||Forbruk forrige uke|Use last week|annet
aktmnd||Forbruk denne måneden|Use this month|annet
formnd||Forbruk forrige måned|Use last month|annet
aktaar,aktår||Forbruk i år|Use this year|annet
foraar,forår||Forbruk i fjor|Use last year|annet
total|forbruk,m[aå]ler,r?fb?\d,[oe][em]\d|Forbruk totalt|Total use|
preset|forbruk,m[aå]ler,r?fb?\d,oe\d|Startverdi for telleren|Start value of the counter|innstilling
reset|forbruk,m[aå]ler,r?fb?\d,oe\d|Nullstill telleren|Reset the counter|innstilling
sumwatt,watttot||Effekt|Power|
wattl#||Effekt L#|Power L#|
sumvar,vartot||Reaktiv effekt|Reactive power|
var_l#,varl#||Reaktiv effekt L#|Reactive power L#|
sumva,vatot||Tilsynelatende effekt|Apparent power|
va_l#||Tilsynelatende effekt L#|Apparent power L#|
voltl#_n||Spenning L# til N|Voltage L# to N|
voltl#_l#||Spenning L# til L#|Voltage L# to L#|
ampl#||Strøm L#|Current L#|
kwhl#||Energi L#|Energy L#|
kwhtot||Energi totalt|Total energy|
kvarhtot||Reaktiv energi totalt|Total reactive energy|
cosphil#||Effektfaktor L#|Power factor L#|
cosphisum||Effektfaktor|Power factor|
hz||Frekvens|Frequency|
rmin|reg,pid,optimi|Regulator, laveste pådrag|Controller, lowest output|innstilling
rmax|reg,pid,optimi|Regulator, høyeste pådrag|Controller, highest output|innstilling
rp|reg,pid,optimi|Regulator, forsterkning|Controller, gain|innstilling
ri|reg,pid,optimi|Regulator, integrasjonstid|Controller, integral time|innstilling
rd|reg,pid,optimi|Regulator, derivasjonstid|Controller, derivative time|innstilling
invers|reg,pid,optimi|Regulator, snudd virkning|Controller, reversed action|innstilling
sp[#]|mp_?bus|Spjeld #, settpunkt|Damper #, setpoint|
pos[#]|mp_?bus|Spjeld #, stilling|Damper #, position|
m3h[#]|mp_?bus|Spjeld #, luftmengde|Damper #, air flow|
err[#]|mp_?bus|Spjeld #, feil|Damper #, fault|
nom[#]|mp_?bus|Spjeld #, nominell luftmengde|Damper #, nominal air flow|innstilling
akt_min[#]|mp_?bus|Spjeld #, minste luftmengde|Damper #, lowest air flow|innstilling
akt_max[#]|mp_?bus|Spjeld #, største luftmengde|Damper #, highest air flow|innstilling
cpu||CPU-bruk|CPU use|annet
disk||Diskbruk|Disk use|annet
memtot||Minnebruk|Memory use|annet
memprog||Minnebruk, programmet|Memory use, the program|annet
menstorused||Lagringsminne brukt|Storage memory used|annet
menprogused||Programminne brukt|Program memory used|annet
diskused||Diskbruk|Disk use|annet
hb_kv||Livstegn fra SD, utregnet|Heartbeat from the BMS, calculated|annet
kmd_akt|SYS|Regulering nå|Control now|annet
sp|[._]reg[._]$|Regulator, settpunkt|Controller, setpoint|sp,ukjent
man|[._]reg[._]$|Regulator, manuell verdi|Controller, manual value|manuell,ukjent
ao|[._]reg[._]$|Regulator, pådrag|Controller, output|paadrag,ukjent
am||Vender av, manuell, auto|Switch off, manual, auto|vender,ukjent,type=multi
auto||Vender auto og manuell|Switch auto and manual|vender,ukjent,type=multi
kmd||Vender|Switch|vender,ukjent,type=multi
man,manuell||Manuell verdi|Manual value|manuell,ukjent,type=analog
bo||Startsignal|Start signal|start,ukjent,type=binary-output
ao||Pådrag|Output|paadrag,ukjent,type=analog
rem||Bryter for ur fra SD|Switch for the BMS schedule|annet,ukjent,type=binary
avvik||Avvik fra settpunkt|Deviation from setpoint|annet,ukjent,type=analog
sp_min||Laveste settpunkt|Lowest setpoint|innstilling,ukjent
sp_max||Høyeste settpunkt|Highest setpoint|innstilling,ukjent
sp_tid||Innstilt tid|Set time|innstilling,ukjent
v_l#|[eo]m\d+[._]$,m[aå]ler|Spenning L#|Voltage L#|
v_l#_l#|[eo]m\d+[._]$,m[aå]ler|Spenning L# til L#|Voltage L# to L#|
a_l#|[eo]m\d+[._]$,m[aå]ler|Strøm L#|Current L#|
energy_#|m-?bus|Energi, verdi #|Energy, value #|
volume_#|m-?bus|Volum, verdi #|Volume, value #|
power_#|m-?bus|Effekt, verdi #|Power, value #|
ei|lc\d+[._]$|Varmer eller kjøler|Heating or cooling|vender
prg|lc\d+[._]$|Program: auto, min, natt eller maks|Program: auto, min, night or max|vender
stby|lc\d+[._]$|Standby|Standby|annet
curve#_x#||Kurve #, knekkpunkt #, inn|Curve #, breakpoint #, in|innstilling
curve#_y#||Kurve #, knekkpunkt #, ut|Curve #, breakpoint #, out|innstilling
seqy#pid_pband||Sekvens Y#, proporsjonalbånd|Sequence Y#, proportional band|innstilling
seqy#pid_itime||Sekvens Y#, integrasjonstid|Sequence Y#, integral time|innstilling
ao_seqy#||Sekvens Y#, pådrag|Sequence Y#, output|annet
aoselect_sequencey#||Sekvens Y#, vender|Sequence Y#, switch|vender
aomanual_sequencey#||Sekvens Y#, manuelt pådrag|Sequence Y#, manual output|manuell
ai_extrasensor#||Ekstra føler #|Extra sensor #|
extrasensor#highlimit||Ekstra føler #, øvre grense|Extra sensor #, high limit|innstilling
extrasensor#lowlimit||Ekstra føler #, nedre grense|Extra sensor #, low limit|innstilling
ai_roomtemp#||Romtemperatur #|Room temperature #|
malf_saf#||Driftsfeil tilluftsvifte #|Supply fan # malfunction|alarm
malf_eaf#||Driftsfeil avtrekksvifte #|Extract fan # malfunction|alarm
ala_freq_conv_saf#||Alarm fra omformeren, tilluftsvifte #|Alarm from the converter, supply fan #|alarm
ala_freq_conv_eaf#||Alarm fra omformeren, avtrekksvifte #|Alarm from the converter, extract fan #|alarm
warn_freq_conv_saf#||Varsel fra omformeren, tilluftsvifte #|Warning from the converter, supply fan #|annet
warn_freq_conv_eaf#||Varsel fra omformeren, avtrekksvifte #|Warning from the converter, extract fan #|annet
`),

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
