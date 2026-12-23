/* NABE - the practice plant.

   Somebody who opens NABE for the first time has nothing to look at before there is a plant within reach, and nobody wants to press
   their way through a new tool on a plant in operation. So there is one to practise on: a small office building that does not exist,
   run by the simulator on this PC. It has what a building has. Rooms on three floors, two air handling units, a heating plant with its
   circuits, cooling, a sprinkler valve, meters, a week in the schedule, two days in the trend logs, and a few things that are wrong,
   because a plant where all is well teaches nobody anything.

   Every name and every number here is made up. Nothing is taken from a plant. */
'use strict';

(function oving() {
  // The name in the language of the moment first. The other one is what it may have been called the last time.
  const NAVN = () => (SPRAAK === 'en' ? ['The practice building', 'Øvingsbygget'] : ['Øvingsbygget', 'The practice building']);
  const C = 'degrees-celsius', PST = 'percent', PA = 'pascals';
  // Outdoors as it is likely to be this month: with frost there is snow on the roof.
  const ute = () => [-5, -4, 0, 5, 11, 16, 18, 17, 12, 7, 2, -3][new Date().getMonth()];

  /* The points of one controller, numbered as they come. */
  function samling() {
    const l = [], nr = {}, legg = (type, name, description, value, mer) => { const instance = (nr[type] = (nr[type] || 0) + 1); l.push({objid: `${type},${instance}`, type, instance, name, description, value, ...mer}); return `${type},${instance}`; };
    const jaNei = {drift: () => [T('Stopp', 'Stopped'), T('Drift', 'Running')], feil: () => ['Normal', 'Alarm'], folk: () => [T('Ledig', 'Vacant'), T('Opptatt', 'Occupied')], lys: () => [T('Av', 'Off'), T('På', 'On')]};
    return {l,
      ai: (n, b, v, u) => legg('analog-input', n, b, v, {units: u}), ao: (n, b, v, u = PST) => legg('analog-output', n, b, v, {units: u}), av: (n, b, v, u) => legg('analog-value', n, b, v, {units: u}),
      bi: (n, b, paa, slag) => legg('binary-input', n, b, paa ? 'active' : 'inactive', {state_text: jaNei[slag]()}), bv: (n, b, paa, slag) => legg('binary-value', n, b, paa ? 'active' : 'inactive', {state_text: jaNei[slag]()}),
      msv: (n, b, v) => legg('multi-state-value', n, b, v, {state_text: ['Auto', T('Av', 'Off'), T('På', 'On')]}),
      ur: (n, b, fra, til) => legg('schedule', n, b, null, {uke: [0, 1, 2, 3, 4, 5, 6].map((d) => (d < 5 ? [[fra, 1], [til, 0]] : []))}),
      logg: (n, av, f) => legg('trend-log', n, '', null, {logg: {av, intervall: 900, verdier: Array.from({length: 192}, (_, i) => Math.round(f(i / 4) * 100) / 100)}})};
  }

  /* An air handling unit with recovery, heating coil and pressure control. `o` says how it is today. */
  function aggregat(s, nr, o) {
    const gaar = !o.feil, t = (k) => `${nr}-${k}`;
    s.ai(t('RT901'), T('Utetemperatur', 'Outdoor temperature'), ute(), C);
    s.ai(t('RT402'), T('Temperatur etter gjenvinner', 'Temperature after recovery'), 16.8, C);
    const til = s.ai(t('RT401'), T('Temperatur tilluft', 'Supply air temperature'), o.til, C);
    s.av(t('RT401_SP'), T('Settpunkt tilluft', 'Supply air setpoint'), 19, C);
    s.ai(t('RT501'), T('Temperatur avtrekk', 'Extract air temperature'), 21.8, C);
    s.ai(t('RT502'), T('Temperatur avkast', 'Exhaust air temperature'), 5.2, C);
    s.ai(t('RP401'), T('Trykk tilluft', 'Supply air pressure'), gaar ? 148 : 4, PA); s.av(t('RP401_SP'), T('Settpunkt trykk tilluft', 'Supply pressure setpoint'), 150, PA);
    s.ai(t('RP501'), T('Trykk avtrekk', 'Extract air pressure'), gaar ? 121 : 2, PA); s.av(t('RP501_SP'), T('Settpunkt trykk avtrekk', 'Extract pressure setpoint'), 120, PA);
    s.ai(t('RD401'), T('Trykkfall filter tilluft', 'Pressure drop supply filter'), gaar ? o.filter || 84 : 1.4, PA); s.ai(t('RD501'), T('Trykkfall filter avtrekk', 'Pressure drop extract filter'), gaar ? 71 : 1.1, PA);
    s.ao(t('JV401_AO'), T('Pådrag tilluftsvifte', 'Supply fan speed'), gaar ? 62 : 0); s.ao(t('JV501_AO'), T('Pådrag avtrekksvifte', 'Extract fan speed'), gaar ? 58 : 0);
    s.ao(t('LX401_AO'), T('Pådrag roterende gjenvinner', 'Rotary recovery speed'), gaar ? 100 : 0); s.ao(t('SB401_AO'), T('Pådrag ventil varmebatteri', 'Heating coil valve'), gaar ? 23 : 0);
    s.bi(t('JV401_D'), T('Drift tilluftsvifte', 'Supply fan running'), gaar, 'drift'); s.bi(t('JV501_D'), T('Drift avtrekksvifte', 'Extract fan running'), gaar, 'drift'); s.bi(t('JP401_D'), T('Drift pumpe varmebatteri', 'Heating coil pump running'), gaar, 'drift');
    s.bi(t('JV401_Err'), T('Feil tilluftsvifte', 'Supply fan fault'), false, 'feil'); s.bi(t('JV501_Err'), T('Feil avtrekksvifte', 'Extract fan fault'), !!o.feil, 'feil');
    s.bi(t('RY401_A'), T('Røykdetektor tilluft', 'Smoke detector supply air'), false, 'feil'); s.bi(t('QT401_A'), T('Frostvakt varmebatteri', 'Frost guard heating coil'), false, 'feil');
    s.msv(t('IV001_AM'), T('Vender aggregat', 'Unit switch'), 1);
    s.ur(t('UR001'), T('Driftstid aggregat', 'Operating hours of the unit'), '06:00', '17:30');
    s.logg(t('RT401_LOG'), til, (h) => 19 + (((h % 24) > 6 && (h % 24) < 17.5) ? .4 * Math.sin(h * 2.1) : -2.4 + .2 * Math.sin(h)));
  }

  /* One heating or cooling circuit: flow, return, pump and valve. */
  function kurs(s, nr, hva, tur, ret, ventil, o = {}) {
    const t = (k) => `${nr}-${k}`, id = s.ai(t('RT401'), T(`Temperatur tur ${hva[0]}`, `Flow temperature ${hva[1]}`), tur, C);
    s.ai(t('RT501'), T(`Temperatur retur ${hva[0]}`, `Return temperature ${hva[1]}`), ret, C);
    if (o.sp !== undefined) s.av(t('RT401_SP'), T(`Settpunkt tur ${hva[0]}`, `Flow setpoint ${hva[1]}`), o.sp, C);
    if (ventil !== null) s.ao(t('SB401_AO'), T(`Pådrag ventil ${hva[0]}`, `Valve ${hva[1]}`), ventil);
    s.bi(t('JP401_D'), T(`Drift pumpe ${hva[0]}`, `Pump running ${hva[1]}`), true, 'drift'); s.bi(t('JP401_Err'), T(`Feil pumpe ${hva[0]}`, `Pump fault ${hva[1]}`), false, 'feil');
    s.msv(t('JP401_AM'), T(`Vender pumpe ${hva[0]}`, `Pump switch ${hva[1]}`), o.haand ? 3 : 1);
    if (o.logg) s.logg(t('RT401_LOG'), id, (h) => tur + 3 * Math.sin((h + 3) * Math.PI / 12) + .5 * Math.sin(h * 3));
  }

  /* The rooms of one floor: temperature and setpoint, air quality, somebody in or not, the light, the damper and the radiator. */
  function etasje(s, nr, rom) {
    for (const [r, navn, temp, co2, folk] of rom) {
      const t = (k) => `${nr}-${r}-${k}`, d = temp - 21;
      s.ai(t('RT601'), `${T('Romtemperatur', 'Room temperature')} ${navn}`, temp, C); s.av(t('RT601_SP'), `${T('Settpunkt', 'Setpoint')} ${navn}`, 21, C);
      s.ai(t('RY601'), `CO2 ${navn}`, co2, 'parts-per-million'); s.bi(t('RB601'), `${T('Bevegelse', 'Motion')} ${navn}`, folk, 'folk');
      s.ao(t('SQ401_AO'), `${T('Pådrag spjeld tilluft', 'Supply damper')} ${navn}`, folk ? Math.min(100, Math.round((co2 - 400) / 6)) : 20);
      s.ao(t('LR601_AO'), `${T('Pådrag radiator', 'Radiator')} ${navn}`, Math.max(0, Math.min(100, Math.round(-d * 45 + 12))));
    }
  }

  function bygg() {
    const M = (nb, en) => T(nb, en), ut = [], enhet = (navn, lev, id, fyll) => { const s = samling(); fyll(s); ut.push({address: `ov-${ut.length}`, device_instance: 4100 + ut.length * 10, object_name: navn, vendor_name: lev, vendor_id: id, punkter: s.l}); };
    enhet(M('434.001 Varmesentral', '434.001 Heating plant'), 'Beckhoff Automation GmbH', 120, (s) => {
      s.ai('320.001-RT901', M('Utetemperatur', 'Outdoor temperature'), ute(), C);
      kurs(s, '320.001', ['hovedstokk', 'main header'], 58.4, 41.2, 47, {logg: true});
      s.ai('320.001-RP401', M('Trykk hovedstokk', 'Pressure main header'), 1.8, 'bars'); s.ai('320.001-OE001', M('Energimåler fjernvarme', 'Energy meter district heating'), 184350, 'kilowatt-hours');
      kurs(s, '320.002', ['radiatorkurs', 'radiator circuit'], 51.7, 38.9, 64, {sp: 52});
      kurs(s, '320.003', ['gulvvarmekurs', 'floor heating circuit'], 33.6, 28.8, 38, {sp: 34, haand: true});
      kurs(s, '320.004', ['ventilasjonskurs', 'ventilation circuit'], 54.9, 36.5, null);
      s.ur('320.002-UR001', M('Nattsenking radiatorkurs', 'Night setback radiator circuit'), '05:00', '18:00');
      s.bi('331.001-RP001_A', M('Lavt trykk sprinkler', 'Low pressure sprinkler'), false, 'feil'); s.bi('331.001-SM001_A', M('Stengeventil sprinkler ikke helt åpen', 'Sprinkler shut-off valve not fully open'), false, 'feil');
    });
    enhet(M('434.002 Ventilasjon', '434.002 Ventilation'), 'Regin', 420, (s) => aggregat(s, '360.001', {til: 19.1, filter: 212}));
    enhet(M('434.003 Møtesenter', '434.003 Conference centre'), 'Siemens Building Technologies', 7, (s) => aggregat(s, '360.002', {til: 14.6, feil: true}));
    enhet(M('434.004 Kjøling', '434.004 Cooling'), 'Distech Controls Inc.', 364, (s) => kurs(s, '370.001', ['kjølekurs', 'cooling circuit'], 7.4, 12.6, 31, {sp: 7}));
    const R = (nr, nb, en, t, c, f) => [nr, M(nb, en), t, c, f];
    enhet(M('Romkontroll 1. etasje', 'Room control 1st floor'), 'Beckhoff Automation GmbH', 120, (s) => etasje(s, '360.001', [R('A101', 'resepsjon', 'reception', 21.3, 610, true), R('A102', 'verksted', 'workshop', 17.8, 450, false), R('A103', 'kontor', 'office', 21.1, 720, true), R('A104', 'kontor', 'office', 20.8, 480, false), R('A105', 'arkiv', 'archive', 19.9, 430, false), R('A106', 'kantine', 'canteen', 22.1, 890, true)]));
    enhet(M('Romkontroll 2. etasje', 'Room control 2nd floor'), 'Beckhoff Automation GmbH', 120, (s) => etasje(s, '360.001', [R('A201', 'kontor', 'office', 21.6, 760, true), R('A202', 'kontor', 'office', 21.0, 510, false), R('A203', 'landskap', 'open office', 22.3, 840, true), R('A204', 'landskap', 'open office', 22.0, 810, true), R('A205', 'stillerom', 'quiet room', 20.7, 440, false), R('A206', 'kontor', 'office', 21.2, 690, true)]));
    enhet(M('Romkontroll 3. etasje', 'Room control 3rd floor'), 'Beckhoff Automation GmbH', 120, (s) => etasje(s, '360.002', [R('A301', 'møterom', 'meeting room', 25.7, 1420, true), R('A302', 'møterom', 'meeting room', 24.2, 1130, true), R('A303', 'grupperom', 'group room', 22.4, 640, false), R('A304', 'teknisk rom', 'plant room', 23.9, 460, false)]));
    return ut;
  }

  /* Started, found and read. Every time from the beginning, so that whatever was turned the last time is put back. */
  let gaar = false;
  async function start() {
    if (gaar) return;
    gaar = true;
    try { await window.nabeSimulator.startOving(NAVN(), bygg()); } finally { gaar = false; }
  }
  window.nabeOving = {bygg, start, navn: NAVN, om: () => T('Et lite kontorbygg som bare finnes på denne PC-en. Her går ingenting galt når du trykker.', 'A small office building that exists on this PC only. Nothing goes wrong here when you press things.')};
})();
