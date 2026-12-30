/* NABE - what a point is, read from what it is called.

   A name, a description and an object type go in. Which system, which part, which room, and what the point is to that part, come
   out. What follows from that and from the value is answered here as well: does it stand in alarm, has somebody taken over by hand,
   does the pump say that it runs, and what the alarm is called in words.

   Nothing here draws anything or knows about a page, for there are two that ask: the program on the PC and the page on the phone.
   A pump that is in alarm on the one is in alarm on the other. The words are in nabe-skjema-ordbok.js and the rooms in nabe-rom.js. */
'use strict';

(function tolk() {
  const O = SKJEMA_ORDBOK;
  const slaa = (liste, tekst) => { for (const [re, v] of liste) if (re.test(tekst)) return v; return null; };
  const kamel = (s) => String(s || '').replace(/([a-zæøå])([A-ZÆØÅ])/g, '$1 $2').replace(/([A-Z]{2,})([A-Z][a-z])/g, '$1 $2').replace(/[_.\-/]+/g, ' ');
  const MAALT = [[/celsius|kelvin|fahrenheit|°c/, 'temp'], [/pascal|\bbar\b|\bpa\b|kpa/, 'trykk'],
                 [/cubic|liters?-per|m³\/h|l\/s/, 'mengde'], [/parts-per-million|ppm/, 'co2'], [/relative-humidity|%rh/, 'fukt']];

  // "…/BACnet IP.360001.AI-64": the folder a point was brought in through is not what the point is. Left in, the
  // word "bacnet" made every reading under it a setting.
  const utenNett = (navn) => String(navn || '').replace(/(^|[\/.])(?:bacnet|modbus)[^.\/]*(?=\.)/gi, '$1');

  /* ----------------------------------------------------------- one name */
  /* The buildings of the state are tagged by a manual of their own (PA 5601): 100501_3601_001_04_RTA04_PV is building, system with four figures,
     number, side, part with a letter for its kind, and what it says. The label on the sensor itself says =360.001-RT404, so that is what it
     is called here too, and what follows is as for any other plant. 01 is the intake and 02 the exhaust, 04 and 05 the supply and the extract,
     or the flow and the return of water. A room stands at the end: 100501_5640_001_01_RTC01_PV_R1108. */
  const PA5601 = /(?:^|[\s.\/])(\d{6})[._](\d{4})[._]([0-9U]{3})[._](.+)$/, DELEN = /^([A-ZÆØÅ]{2})([A-ZÆØÅ])?(\d{2,4})$/;
  const SPOLE = {1: 'varmebatteri', 2: 'kjolebatteri', 4: 'ettervarme'};
  // The system alone, for those who ask of a name only that. 3601 is 360, as it says on the unit, and 3103 is itself.
  const statens = (navn) => { const m = PA5601.exec(String(navn || '')); return m ? `${/[01]$/.test(m[2]) ? m[2].slice(0, 3) : m[2]}.${m[3]}` : ''; };
  function pa5601(navn, beskr) {
    const m = PA5601.exec(navn); if (!m) return null;
    const [, bygg, k4, nr] = m, romstyring = k4.startsWith('56'), luft = k4.startsWith('36'), d = m[4].split(/[._]/).filter(Boolean); let rom = '', u = '';
    if (d.length > 1 && (romstyring ? /^R(\d{2,5}[A-Za-z]?|[A-ZÆØÅ][a-zæøå]+)$/ : /^R\d{3,5}[A-Za-z]?$/).test(d[d.length - 1])) rom = d.pop().slice(1);
    if (d.length > 1 && /^\d\d$/.test(d[0])) u = d.shift();
    const vaer = /^RM/.test(d[0] || '') && DELEN.test(d[1] || '');           // a weather station: what stands on it is read out of doors
    while (DELEN.test(d[0] || '') && DELEN.test(d[1] || '')) d.shift();
    const ut = {sys: rom && romstyring ? `Bygg ${bygg}` : statens(navn), rom, kode: '', bokstav: '', nr: '', hale: d.join('_'), under: '', bygg};
    const k = DELEN.exec(d[0] || ''); if (!k) return ut;
    const [, a, slag, tall] = k, nn = tall.length === 4 ? tall.slice(0, 2) : tall.slice(-2), t = String(beskr || '').toLowerCase();
    let hale = d.slice(1).join('_'), art = '', hvor = '', sted = '';
    // LR is what turns a motor. On 05-LRA04 it is the wheel of the recovery unit, else the fan.
    if (a === 'LR' && luft) art = /roter|gjenvinn|varmegj|rotor|recovery|wheel/.test(t) || (u === '05' && nn === '04' && !/vifte|\bfan/.test(t)) ? 'gjenvinner' : 'vifte';
    else if (a === 'RY' && slag === 'A') art = 'co2'; else if ((a === 'RY' && slag === 'E') || a === 'QH') art = 'royk';
    if ((!art && !O.KODE[a]) || (a === 'LR' && luft && u === '00')) return ut;          // 00-LRA01 is what both fans have in common
    if (luft && (slag === 'B' || a === 'JP' || a === 'LV' || a === 'LK') && SPOLE[nn[0]]) { hvor = SPOLE[nn[0]]; if (a === 'RT') sted = u === '05' ? 'batteriretur' : 'tur'; }
    else if (luft && u === '00' && /^[QR]D$/.test(a) && !/filter/.test(t)) hvor = 'gjenvinner';       // a pressure on neither side is the one across the recovery unit
    else if (luft) sted = u === '01' ? 'inntak' : u === '02' ? 'avkast' : a === 'RT' && u === '04' && nn === '04' ? 'tilluft' : '';
    const forst = rom && romstyring ? (/^S[QK]$/.test(a) && /^0[45]$/.test(u) ? u[1] : '6') : vaer || (a === 'RT' && slag === 'D') ? '9' : a === 'RT' && slag === 'C' ? '6' : u.slice(-1) || '0';
    // Their letters for what a point says, where the same letter means something else, or nothing, to everybody else.
    if (/^A\d?$/.test(hale) && a !== 'OE') hale = 'Alarm'; else if (/^FF(?=_|$)/.test(hale)) hale = 'Frostfare' + hale.slice(2);
    else if (/^KV(?=_|$)/.test(hale)) hale = (art === 'gjenvinner' || a === 'LX' ? 'Virkningsgrad' : 'K_faktor') + hale.slice(2);
    else if (hale === 'SPA' && !romstyring) hale = 'SP_Akt'; else if (hale === 'MV' && /^(KA|S[BCKQ])$/.test(a)) hale = 'Pos';
    return Object.assign(ut, {kode: a + forst + nn, bokstav: a, nr: forst + nn, hale, art, hvor, sted});
  }
  function tolkNavn(navn, beskr) {
    let n = String(navn || '');
    const pa = pa5601(n, beskr); if (pa) return pa;
    let sys = '', etterSys = 0, m, romNavn = '';
    // A room unit: "OU601.613.-RT601" is room 613 on unit OU601, and "AB12_BOS1.325.-RT600" is room 325.
    // The room number sits between two dots with the code of the part after it.
    // An ETS group name in a common pattern: "563.9-303-RT601 HtrGn SDw" is system 563.9, room 303, part RT601.
    // Two rooms share a name as 303/304, and 99999 means no room.
    const mk = /^(\d{3}\.\d{1,3})-(\d{3}[A-Za-z]?(?:\/\d{3}[A-Za-z]?)*|\d{5})-([A-Z]{2}\d{2}[\dxX])\s*/.exec(n);
    if (mk) {
      return {sys: mk[1], rom: /^\d{5}$/.test(mk[2]) ? '' : mk[2], kode: mk[3], bokstav: mk[3].slice(0, 2), nr: mk[3].slice(2), hale: n.slice(mk[0].length).trim(), under: '', knx: true};
    }
    // The other KNX naming: "01-212 VAV m3/s Tilluft", "04-021 lys bevegelse SD", "07-M08 lys av/på": building, room, then what it is
    const mk2 = /^(\d{2})-(\d{3}[A-Za-z]?|[A-Z]\d{2,3}[A-Za-z]?)(?:-\d{1,2})?\s+(.+)$/.exec(n);     // 07-108-1 is the first window of room 108
    if (mk2) return {sys: 'Bygg ' + mk2[1], rom: mk2[2], kode: '', bokstav: '', nr: '', hale: mk2[3].trim(), under: '', knx: true};
    // The many other ways a room is written, with its floor in front or in the description (nabe-rom.js).
    const fri = window.nabeRom ? window.nabeRom.finn(n, beskr) : null;
    if (fri) return fri;
    const mr = /(?:O[US](\d{3})\.)?(?<![0-9])(\d{3})\.-(?=[A-Z]{2}\d{2,4})/.exec(n);
    if (mr) { romNavn = mr[2]; sys = mr[1] || ''; etterSys = mr.index + mr[0].length; }
    // A room module on a bus driver: "Drivers.Modbus_3_1.S563.R_338.points.RT600" is room 338, the part is RT600.
    const mb = !mr && /(?:^|[._])R_(\d{2,4}[A-Za-z]?)\.(?:points\.)?(?=[A-Z]{2}\d{2,4})/.exec(n);
    if (mb) { romNavn = mb[1]; etterSys = mb.index + mb[0].length; }
    const reS = /(?<![0-9A-Za-z])[Ss]?(\d{3})[._](\d{3})(?![0-9])|(?<![0-9A-Za-z])(\d{2})[._](\d{2})(?![0-9])/g;
    // The place in front of the system: +123=360.001-RT401 is written 123.360.001.RT401 in the controller.
    const plass = !mr && !mb && /(?<![0-9A-Za-z])(\d{1,4})[._](3[1-9]\d|4[3-6]\d|56\d|7[34]\d)[._](\d{2,3})(?![0-9])/.exec(n);
    if (plass && (!/^3[1-9]\d$/.test(plass[1]) || /^3/.test(plass[2]))) { sys = plass[2] + '.' + plass[3]; etterSys = plass.index + plass[0].length; }
    // Two figures and two behind a system of three and three are a number on a part, SM401_02_00, unless they are of the kind systems have: 36.01.
    else if (!mr && !mb) while ((m = reS.exec(n))) { if (!m[1] && sys && !/^(3[1-7]|4[3-6]|5[6-7])$/.test(m[3])) continue; sys = m[1] ? m[1] + '.' + m[2] : m[3] + '.' + m[4]; etterSys = m.index + m[0].length; }
    // Other ways a system stands in a tag: "+AB12=350 002-RT401" with a space, or "350002-RP401" as one number.
    // A building and unit code in front of the part (564001-OU601) is not a system.
    // A system with a hyphen between the two numbers: "OU01.1OX01 - 320-002-RT401" is system 320.002.
    if (!sys && !mr && (m = /(?<![0-9])(3\d{2}) (\d{3})(?=-[A-Z]{2}\d)/.exec(n) || /(?<![0-9])(3\d{2})(\d{3})(?=-(?!O[US]\d)[A-Z]{2}\d)/.exec(n)
        || /(?<![0-9A-Za-z])(3\d{2})-(\d{3})(?=-(?:[A-Z]{2}_)?[A-Z]{2}\d)/.exec(n))) {
      sys = m[1] + '.' + m[2]; etterSys = m.index + m[0].length;
    }
    // A system written as one number between dots, "BACnet IP.360001.AI-64", or as a unit tag, "V360_04".
    if (!sys && !mr && (m = /(?<=\.)(3\d{2})(\d{3})(?=\.)/.exec(n))) { sys = m[1] + '.' + m[2]; etterSys = m.index + m[0].length; }
    if (!sys && !mr && (m = /(?<![A-Za-z0-9])V(3\d{2})_(\d{2})(?![0-9])/.exec(n))) { sys = m[1] + '.0' + m[2]; etterSys = m.index + m[0].length; }
    // Two figures for the number: 320_01_RT408 is system 320.01.
    if (!sys && !mr && !mb && (m = /(?<![0-9A-Za-z])(3\d{2})[._](\d{2})(?=[._-][A-Z]{2}\d{2,4}(?!\d))/.exec(n))) { sys = m[1] + '.' + m[2]; etterSys = m.index + m[0].length; }
    // The way some Beckhoff projects write the system into a variable: s36001 is 360.01, s360042 is 360.042, s433_1001 is 433.1001 and s3242 is 32.42.
    if (!sys && (m = /(?<![A-Za-z0-9])s(\d{3})_(\d{3,4})(?![0-9])/.exec(n) || /(?<![A-Za-z0-9])s(\d{3})(\d{2,3})(?![0-9])/.exec(n) || /(?<![A-Za-z0-9])s(3[1-7])_?(\d{2})(?![0-9])/.exec(n))) {
      sys = m[1] + '.' + m[2]; etterSys = m.index + m[0].length;
    }
    // Where the name carries no system, the description often does: "SD2T 433.1001-QE001 ...", "+10-00=332.001-SM401 ...".
    if (!sys && beskr && (m = /(?<![0-9])(\d{3})\.(\d{3,4}|00X)\b[^A-Za-z0-9]{0,2}([A-Z]{2}\d{2,4})\b/.exec(String(beskr)))) {
      sys = m[1] + '.' + m[2]; n = n + ' ' + m[3];
    }
    // A room controller named by its bus position, with the room in the description: "SQ401-02.85 Spjeldposisjon".
    if (!sys && !romNavn && beskr && (m = /(?<![A-Za-z0-9])([A-Z]{2}\d{3})-(\d{2}\.\d{1,3}[a-z]?)(?![0-9])/.exec(String(beskr)))) {
      romNavn = m[2]; n = n + ' ' + m[1];
    }
    const reK = /(?<![A-Za-z0-9])(?:FB)?([A-Z]{2})(\d{2,4})(?![0-9])/g;          // FBOE01 is what the program calls the block of OE01
    reK.lastIndex = etterSys;
    let valgt = null;
    while ((m = reK.exec(n))) {
      const art = O.KODE[m[1]];
      if (!art) continue;
      if (!valgt || (O.KODE[valgt[1]] === 'system' && art !== 'system')) valgt = m;
      if (art !== 'system') break;
    }
    const mellom = n.slice(etterSys, valgt ? valgt.index : n.length);
    if (!valgt && !romNavn) {
      const br = window.nabeRom && window.nabeRom.bokstavrom(n, sys ? mellom : ''); if (br) return {sys, rom: br.rom, kode: '', bokstav: '', nr: '', hale: br.hale, under: ''};
      /* A part that is called by its letters and nothing more. s36041.KB.SB_AU is the valve of the cooling coil, VGV.LX_AO what the recovery
         unit is told to do, and Varmekurs.JP_DO the pump of the circuit. What stands before the last point is what owns it. */
      const d = sys && /(?:^|[._\s])([A-Za-zÆØÅæøå][\wÆØÅæøå]*)\.([A-Za-z]\w*)$/.exec(mellom);
      if (d) {
        const fam = {VGV: 'LX', KB: 'LK', VB: 'LV'}[(/(VGV|KB|VB)$/.exec(d[1]) || [])[1]] || '', u = /^(SB|JP|JV|LX|LR|QT|KA|SK|SC|RT)_(.+)$/.exec(d[2]);
        if (fam) { const samme = u && O.KODE[u[1]] === O.KODE[fam]; return {sys, rom: '', kode: d[1], bokstav: fam, nr: '', hale: samme ? u[2] : d[2], under: u && !samme ? u[1] : ''}; }
        if (u && /kurs|stokk|^rad_|^gulv|radiator|bereder/i.test(d[1])) return {sys, rom: '', kode: d[1].replace(/_/g, ' '), bokstav: '', nr: '', hale: d[2], under: u[1]};
      }
    }
    // Room codes as they stand in the tag: B109, B219_A, or two rooms that share a zone (B031/B142).
    const rom = romNavn || (!valgt && window.nabeRom && window.nabeRom.iOrd(navn, beskr)) || [...new Set(mellom.match(/(?<![A-Za-z0-9])[A-Z]\d{3}(?:_[A-Z](?![A-Za-z0-9]))?(?![0-9])/g) || [])].filter((r) => !/^S(3[1-7]|4[3-6]|56)\d$/.test(r)).join('/');          // S563 is a system with an S in front
    let hale = valgt ? n.slice(valgt.index + valgt[0].length) : (sys ? n.slice(etterSys) : ''), kode = valgt ? valgt[1] + valgt[2] : '', nr = valgt ? valgt[2] : '';
    /* One name for two parts. JV400_500 is the supply fan and the extract fan in one block, and JP400_401 a pump with two heads, of which
       one runs at a time: taken as one it was said to stand still when the other ran. What is behind says which of them it is about, and
       where it does not (SK402_502_C, one signal to both dampers) it is told of the first. JV400_1 and JV400_2 are two fans, OE101_1 and
       OE101_2 two meters, and the number stays with the name. */
    const to = valgt && valgt[2].length === 3 && (/^_(\d{3})(?=[._])/.exec(hale) || /^_(\d{1,2})(?=[._](?!\d))/.exec(hale));
    if (to) {
      hale = hale.slice(to[0].length);
      if (to[1].length < 3) kode += to[0];
      else {
        const s = /^[._]*(?:data\.)?(?:(SP)_|[A-Z]{2}_)?(Tv|Av)_?(?=[A-ZÆØÅ])/.exec(hale) || /^[._]*()Agg([AB])_/.exec(hale) || /^[._]*(?:data\.)?()(?=(?:[A-ZÆØÅ][a-zæøå]+|XS)([AB])$)/i.exec(hale);
        if (s) { hale = (s[1] ? s[1] + '_' : '') + hale.slice(s[0].length).replace(/^((?:[A-ZÆØÅ][a-zæøå]+|XS))[AB]$/, '$1'); if (/^(Av|B)$/.test(s[2])) { nr = to[1]; kode = valgt[1] + nr; } }
      }
    // A letter behind the number of a machine is one of two: JP401A and JP401B.
    } else if (valgt && /^[AB](?=[._\-\s]|$)/.test(hale) && /^(JP|JV|JK|IK|IU)$/.test(valgt[1])) { kode += hale[0]; hale = hale.slice(1); }
    if (valgt) hale = hale.replace(/^[\s_.\-/]*data\.(?=\w)/i, '');
    // Behind a room is what the point is in it: s35041.G012.SP.
    if (!valgt && rom && !romNavn) { const i = mellom.lastIndexOf(rom.split('/').pop()); if (i >= 0) hale = mellom.slice(i + rom.split('/').pop().length); }
    hale = hale.replace(/^[\s_.\-/]+/, '').trim();
    let under = '';
    const u = /^([A-Z]{2})_(.+)$/.exec(hale);
    if (u && O.KODE[u[1]] && (!valgt || u[1] !== valgt[1])) under = u[1];
    // The CO2 the fans are run by, read under the name of the fans.
    const co = valgt && /^J[VP]$/.test(valgt[1]) && /^(SP_?)?CO2$/i.exec(hale);
    if (co) { under = 'RY'; hale = co[1] ? 'RY_SP' : 'RY_PV'; }
    return {sys, rom, kode, bokstav: valgt ? valgt[1] : '', nr, hale, under};
  }

  /* Who made the controller, and what a point of it is called. Only a name that no other maker uses tells who it is, and a point is marked with
     it: `CO2` is the sensor in the extract of a Corrigo, and in another controller it can be any room. */
  const SUM_AV = new WeakMap();                    // a common alarm of a factory-made unit, and the points it is the sum of
  const fnavn = (p) => p.fnavn || p.name || '';      // the maker of the unit can have given a point a name of his own, and the program in it still calls it by the old one
  const FABRIKKER = Object.entries(O.FABRIKK), FABRIKK_AV = new WeakMap(), ET_MERKE = new RegExp(FABRIKKER.map(([, f]) => f.merke.source).join('|'), 'i');
  /* The unit with English letters. A room unit has a supply temperature and a fan as well, and so do the settings of anything, so there has to be an air
     handler in it: the supply air, a fan that is said to be the one or the other, and one part more. A controller with two of them has the name of each in front. */
  const ENG = new Map(), DELER = /[\s._\-:'\/\\]+/, ANELSE = /(^|[^A-Za-z])((SA|DA|SUP|SUPPLY|SPLY|DISCH)[\s_.-]*(AIR)?[\s_.-]*T|T_?Su\b|Fan'?Su|S_?A?F[\s_.-]*[A-Z])/i;
  function engelsk(navn) {
    let h = ENG.get(navn); if (h !== undefined) return h; h = null; const d = navn.split(DELER).filter(Boolean);
    if (navn.length < 90) for (let i = 0; i < d.length && !h; i++) { const x = slaa(O.ENGELSK, d.slice(i).join('')); if (x) h = {x, foran: d.slice(0, i).join(' ')}; }
    if (ENG.size > 20000) ENG.clear(); ENG.set(navn, h); return h;
  }
  function engelskAv(punkter) {
    if (punkter.length < 4 || !punkter.some((p) => p && ANELSE.test(fnavn(p)))) return false;
    let kodet = 0; const gr = new Map();
    for (const p of punkter) {
      if (!p || p.knx) continue; if (/(?<![A-Za-z0-9])(RT|RP|JV|SB|JP|LX|KA|QD|RY|SQ)[4-9]\d{1,2}(?!\d)/.test(fnavn(p)) && ++kodet > 3) return false;
      const h = engelsk(String(fnavn(p)).trim()); if (!h || !/^(analog|binary|multi|integer|positive|large)/.test(String(p.type))) continue;
      let g = gr.get(h.foran); if (!g) gr.set(h.foran, g = new Set()); g.add(`${h.x.art}:${h.x.sted || h.x.hvor || ''}${h.x.rolle === 'sp' ? ':sp' : ''}`);
    }
    const er = [...gr].filter(([, g]) => g.has('temp:tilluft') && (g.has('vifte:tilluft') || g.has('vifte:avtrekk')) && [...g].filter((k) => !k.endsWith(':sp')).length >= 4).map(([f]) => f);
    if (!er.length) return false;
    // Siemens puts the parts under the unit: Ahu01'FanSu'Spd and Ahu01'TSu have the same in front.
    for (const p of punkter) if (p) { const h = engelsk(String(fnavn(p)).trim()), eier = er.length > 1 ? er.find((f) => f && String(fnavn(p)).trim().split(DELER).filter(Boolean).join(' ').startsWith(f + ' ')) || '' : ''; p._fsys = eier; p._feng = !!h && (er.length === 1 ? er.includes(h.foran) : !!eier); }
    return true;
  }
  function fabrikkAv(punkter) {
    if (!punkter) return ''; const h = FABRIKK_AV.get(punkter); if (h && h[0] === punkter.length && !h[2]) return h[1];
    const n = {}; let hvem = ''; ut: for (const p of punkter) if (p && ET_MERKE.test(fnavn(p))) for (const [k, f] of FABRIKKER) if (f.merke.test(fnavn(p)) && (n[k] = (n[k] || 0) + 1) >= 3) { hvem = k; break ut; }
    if (!hvem && engelskAv(punkter)) hvem = 'engelsk';
    for (const p of punkter) if (p && (p._fab || '') !== hvem) { if (hvem) p._fab = hvem; else delete p._fab; }
    if (hvem === 'engelsk') { FABRIKK_AV.set(punkter, [punkter.length, hvem, punkter.some((p) => p && p.unread)]); return hvem; }
    const sum = hvem && O.FABRIKK[hvem].sum; if (sum) for (const p of punkter) { const i = p ? sum.findIndex((r) => r.test(fnavn(p))) : -1; if (i >= 0) SUM_AV.set(p, {l: punkter, i}); }
    // An output of 0 to 10 V that says nothing of what it is counted in: 2.9 was taken for three per cent
    if (hvem && O.FABRIKK[hvem].liste.some(([, x]) => x.volt)) for (const p of punkter) if (p && !p.unit_symbol && !p.modbus && String(p.type).startsWith('analog') && (fabrikknavn(p) || {}).volt) { p.unit_symbol = 'V'; p.units = 'volts'; }
    if (hvem === 'belimo') valgtEnhet(punkter); else if (hvem === 'daikin') { rettTekster(punkter); medEnhet(punkter, O.FABRIKK.daikin, punkter.some((p) => p && p.unit_symbol === '°C')); } else if (hvem === 'carrier') telles(punkter);
    // The names are up before the values, from the last visit, and what is settled by a value is settled again when they have come.
    FABRIKK_AV.set(punkter, [punkter.length, hvem, punkter.some((p) => p && p.unread)]); return hvem;
  }
  /* What a Carrier counts in. It gives bare numbers, its manual has the units, and it can be set to American ones. That it is not set so is seen on
     a sensor that is not there, which reads 0 °F, and on the refrigerant: only in kPa is the pressure so many times the temperature. */
  const naer = (a, b) => typeof a === 'number' && Math.abs(a - b) < .01;
  function telles(punkter) {
    const F = O.FABRIKK.carrier, v = (n) => { const p = punkter.find((q) => q && fnavn(q) === n); return p && typeof p.value === 'number' ? p.value : null; };
    const metrisk = punkter.some((p) => p && /^TEMP_/.test(fnavn(p)) && naer(p.value, F.tom)) || ['A', 'B', 'C'].some((b) => { const t = v(`TEMP_SCT_${b}`), q = v(`PRESSURE_DP_${b}`); return t !== null && q !== null && q - 100 > 12 * Math.abs(t); });
    medEnhet(punkter, F, metrisk);
  }
  // A number without a unit gets the one it is counted in. Hours and per cent are the same everywhere, the rest only when the machine is known to be metric.
  function medEnhet(punkter, F, metrisk) {
    for (const p of punkter) if (p && !p.unit_symbol && String(p.type).startsWith('analog')) { const n = F.uten ? fnavn(p).replace(F.uten, '') : fnavn(p), [, u] = F.enheter.find(([r]) => r.test(n)) || []; if (u && (metrisk || u === '%' || u === 'h')) { p.unit_symbol = u; if (u === '°C') p.units = 'degrees-celsius'; } }
  }
  // A sensor that is not there.
  const tomt = (p) => { const F = p && p._fab ? O.FABRIKK[p._fab] : null; return !!F && F.tom !== undefined && p.unit_symbol === '°C' && naer(p.value, F.tom); };
  /* What a Belimo counts in is chosen when it is put in, and stands in points of its own, as a number from a list: UnitSelFlow 5 is litres an hour. */
  const VALGT_ENHET = [[/^(Sp)?AbsFlow(DeltaT)?_|^V(min|max|nom)_/, 'Flow', ['m³/s', 'm³/h', 'l/s', 'l/min', 'l/h', 'gpm', 'cfm']], [/Power_|^P(max|nom)_/, 'Power', ['W', 'kW', 'MW', 'BTU/h', 'kBTU/h', 'ton']], [/Energy_/, 'Energy', ['J', 'kJ', 'MJ', 'GJ', 'Wh', 'kWh', 'MWh', 'BTU', 'kBTU', 'ton h']],
    [/^Volume_/, 'Volume', ['m³', 'l', 'gal', 'ft³']], [/^(T\d|Sens1Temp)_/, 'Temperature', ['°C', 'K', '°F']]], I_PROSENT = /^(Rel(Pos|Flow|Power|DiffPressure)|SpRel|SpAnalog|V(min|max)|Pmax|GlycolConcentration)$/;
  function valgtEnhet(punkter) {
    const valg = {}; for (const p of punkter) { const m = /^UnitSel([A-Z]\w+)$/.exec((p && p.name) || ''); if (m && typeof p.value === 'number') valg[m[1]] = p.value; }
    for (const p of punkter) {
      if (!p || !String(p.type).startsWith('analog') || (p.unit_symbol && p.unit_symbol !== '-')) continue; const n = p.name || '', x = /_UnitSel$/.test(n) ? VALGT_ENHET.find(([r]) => r.test(n)) : null;
      const u = x ? x[2][(valg[x[1]] || 0) - 1] : I_PROSENT.test(n) ? '%' : /DeltaT_UnitSel$/.test(n) && valg.DeltaT === 1 ? 'K' : ''; if (!u) continue; p.unit_symbol = u; if (u === '°C') p.units = 'degrees-celsius';
    }
  }
  const fabrikk = (p) => (O.FABRIKK[p && p._fab] || {}).navn || '';
  const fabrikkSlag = (p) => { const f = O.FABRIKK[p && p._fab]; return p && p._fab === 'engelsk' ? 'aggregat' : !f ? '' : f.maskin ? 'maskin' : p._fab === 'belimo' ? 'energi' : 'aggregat'; };
  const FNAVN = new Map();                         // the lists are long, and the same few hundred names are asked for again and again
  function fabrikknavn(p) {
    if (p._fab === 'engelsk') return p._feng ? (engelsk(String(fnavn(p)).trim()) || {}).x || null : null;
    const f = O.FABRIKK[p._fab]; if (!f) return null;
    const r = String(fnavn(p)).trim(), nk = `${p._fab}|${r}`; let h = FNAVN.get(nk);
    if (h === undefined) { const n0 = f.foran ? r.replace(f.foran, '') : r, n = f.uten ? n0.replace(f.uten, '') : n0; if (FNAVN.size > 20000) FNAVN.clear(); FNAVN.set(nk, h = n0.length < 72 ? slaa(f.liste, n) || (f.feilnavn ? feilnavn(n) : null) : null); }
    return !h ? null : h.om && !h.om.test(p.description || '') && !(h.objekt && p.objid === h.objekt) ? h.ellers || null : h.bryter && !String(p.type || '').startsWith('binary') ? null : h;
  }
  /* ---- the fault a machine tells of as a number
     A Daikin packs four things into one: which fault it is, in which circuit, in which compressor, and whether it is a warning, holds the machine
     back or has stopped it. The air-cooled ones have words with a bit for each fault instead, and some have an object for each. It is called the
     same in all three: C1.Comp2.OFFMotorTempHi is the motor of compressor 2 in circuit 1. */
  const FEILNR = new Map(), FEILNAVN = [];
  for (const l of O.DAIKIN_FEIL.trim().split('\n')) { const d = l.split('|'), en = d.pop(), nb = d.pop(), nr = d.shift(), re = d.join('|'); for (const n of nr.split(',')) if (n) FEILNR.set(n, [nb, en]); if (re) FEILNAVN.push([new RegExp(`^(${re})$`), [nb, en]]); }
  const feilNr = (n, alvor) => FEILNR.get(`${n}/${alvor}`) || FEILNR.get(String(n)) || (alvor ? null : FEILNR.get(`${n}/3`) || FEILNR.get(`${n}/1`) || null);
  const iKrets = ([nb, en], krets, komp) => Object.assign([`${nb}${krets ? `, krets ${krets}` : ''}${komp ? `, kompressor ${komp}` : ''}`, `${en}${krets ? `, circuit ${krets}` : ''}${komp ? `, compressor ${komp}` : ''}`], {krets: +krets || 0});
  function feilnavn(n) {
    const m = /^(?:unit|c(\d)(?:(?:comp|cmp|co)(\d))?)?(?:off)?(.+)$/.exec(n.toLowerCase()), ord = m && slaa(FEILNAVN, m[3]); if (!ord) return null;
    const al = iKrets(ord, m[1], m[2]); return {rolle: 'alarm', al, si: al, bryter: true, ...(m[1] ? {krets: +m[1]} : {})};
  }
  /* What stands in such a number now, each fault with its words. What the lists of the maker do not agree on is said as the number it is. */
  function maskinfeil(p) {
    const f = p && p._fab && fabrikknavn(p), v = p && p.value; if (!f || !f.feil || typeof v !== 'number' || !(v >= 1)) return [];
    const en = (nr, alvor, krets, komp) => { const ord = feilNr(nr, alvor), kort = nr === 188; return ord ? iKrets(ord, kort ? 0 : krets, kort ? 0 : komp) : Object.assign(iKrets([`Feil ${nr}`, `Fault ${nr}`], krets, komp).map((s, i) => s + [', se displayet på maskinen', ', see the display of the machine'][i]), {krets}); };
    if (f.feil === 'kode') return [en(v >> 8, v & 3 || f.alvor, v >> 5 & 7, v >> 2 & 7)];
    if (f.feil === 'nummer') return [en(v, f.alvor, 0, 0)];
    const bit = O.DAIKIN_BIT[f.feil] || {}; return Array.from({length: 16}, (_, i) => i).filter((i) => v >> i & 1).map((i) => { const h = bit[i], ord = Array.isArray(h) ? h : h ? FEILNR.get(String(h)) || feilNr(h, 0) : null; return ord ? iKrets(ord, f.krets || 0, 0) : iKrets([`Ukjent feil, bit ${i}`, `Unknown fault, bit ${i}`], f.krets || 0, 0); });
  }
  /* The same for whoever has to look the number up without us, a page in a station: every fault such a point can tell of. A packed number is `kode`,
     where the fault stands from the eighth bit and up and the circuit from the fifth. `bit` has one bit for each. */
  function feilliste(p) {
    const f = p && p._fab && fabrikknavn(p); if (!f || !f.feil) return null; const k = T(0, 1);
    if (f.feil === 'kode' || f.feil === 'nummer') return {slag: f.feil, navn: `${p._fab}${f.alvor || 0}`, liste: [...new Set([...FEILNR.keys()].map((n) => parseInt(n, 10)))].sort((a, b) => a - b).map((n) => [n, (feilNr(n, f.alvor) || feilNr(n, 0) || [])[k]]).filter(([, t]) => t)};
    return {slag: 'bit', navn: `${p._fab}-${f.feil}`, liste: Object.entries(O.DAIKIN_BIT[f.feil] || {}).map(([i, h]) => [+i, ((Array.isArray(h) ? h : FEILNR.get(String(h)) || feilNr(h, 0)) || [])[k]]).filter(([, t]) => t)};
  }
  /* Two lists in a Daikin that are not what they say. A circuit has four states, and one row of machines has a «Start» put in between them, so that
     a circuit that had run for hours said Start. And the units of the display are turned round. The lists of the maker have it right, and what
     the machine wrote itself is kept, to be told of. */
  function rettTekster(punkter) {
    const sett = (p, ny) => { p.tekst_selv = p.state_text; p.state_text = ny; };
    for (const p of punkter) {
      const st = p && Array.isArray(p.state_text) ? p.state_text.map((s) => String(s ?? '').trim().toLowerCase()) : null; if (!st || !String(p.type).startsWith('multi')) continue;
      if (/^C\d['._]?State$/.test(fnavn(p)) && st.slice(0, 5).join() === 'off,preopen,start,run,pumpdown') sett(p, ['Off', 'Preopen', 'Run', 'Pumpdown']);
      else if (fnavn(p) === 'Units' && st.join() === 'english,metric' && p.value === 1 && punkter.some((q) => q && q.unit_symbol === '°C')) sett(p, ['Metric', 'English']);
    }
  }
  /* Where a point of a factory-made unit stands when they are all to be read down: the parts from the intake and in, then what is set, and last the
     alarms that are off, which on a GOLD are five hundred and eighty-five. null for all other units. */
  function plassIListe(p) {
    const f = p._fab === 'engelsk' ? {liste: O.ENGELSK} : O.FABRIKK[p._fab]; if (!f) return null; const x = fabrikknavn(p);
    return x && x.art && x.rolle !== 'alarm' ? [1, f.liste.findIndex(([, y]) => y === x)] : erAlarmpunkt(p) || SUM_AV.has(p) ? [3, 0] : [2, 0];
  }
  /* How much of a hundred an output is. */
  const andel = (p) => (!p || typeof p.value !== 'number' || !Number.isFinite(p.value) ? null : p.unit_symbol === 'V' ? Math.min(100, p.value * 10) : p.value);

  /* ---------------------------------------------------------- one point */
  /* Reading a name against the dictionaries is the dearest thing the front page does, and the answer only changes
     when the name does. Kept per point: the page is drawn again every few seconds with thousands of them. */
  const TOLKET = new WeakMap();
  function tolkPunkt(p) {
    const n = `${p.name}\u0001${p.description}\u0001${p.type}\u0001${p.units || p.unit}\u0001${p._rom || ''}\u0001${p._fab || ''}${p._feng ? '+' : ''}${p._reng ? '#' : ''}${p._fsys || ''}\u0001${p.fnavn || ''}\u0001${p.levende ? 1 : ''}`;
    let h = TOLKET.get(p);
    if (!h || h.n !== n) { h = {n, x: tolkPunktNytt(p)}; if (!h.x.fast && !p.til) haleord(p, h.x); if (statuspunkt(p)) Object.assign(h.x, {art: 'system', rolle: 'drift', rom: '', si: ['Driftsstatus', 'Running status']}); TOLKET.set(p, h); }
    return {...h.x};
  }
  const siste = (n) => kamel(String(n || '').trim().split(/[.\/]/).pop()).trim().toLowerCase();
  const FEILHALE = /(^|[\s_])(alarm|larm|alm|al|feil|fault|error|utl(ø|oe|o)st)$/, FEILTEKST = /\b(over|under|avvik fra)\b.*\balarmgrense|brann(termostat|sentral|signal|varsl)|r[øo]yk brann|brann r[øo]yk|motortermostat|termokontakt|\bfire (alarm|alm)\b|n[øo]dstopp|emergency stop|\bdefekt\b|\b(er|is) (tapt|lost)\b|\bsnubl|frostalarm|frost ?fare|batteridrift|on battery|\b(h[øo]yt?|lavt?|kritisk|high|low) (niv[åa]|trykk|level|pressure)(?![a-zæøå])/;
  /* «s36041.SYSTEM.SpUteLav» has no part and no code, and is called the same in every building this controller comes to. Found by the end of the
     name, first as it stands and then with # for its numbers; the end is all of the last piece, or what is left of it after a «_». */
  function haleord(p, x) {
    const n = String(p.name || '').trim(), i0 = Math.max(n.lastIndexOf('.'), n.lastIndexOf('/')) + 1;
    for (let i = i0; i < n.length;) {
      const hale = n.slice(i).toLowerCase(), l = O.HALEORD.get(hale) || O.HALEORD.get(hale.replace(/(?<!m)\d+/g, '#')), ukjent = !x.kode && !x.art && !x.rom, t = l && l.find((q) => (!q.under || q.under.test(n.slice(0, i).toLowerCase())) && (!q.ukjent || ukjent) && (!q.type || String(p.type).startsWith(q.type)));
      if (t) {
        const nr = hale.match(/(?<!m)\d+/g) || [];
        if (t.si) x.si = t.si.map((s) => { let k = 0; return s.replace(/#/g, () => nr[k++] ?? ''); });
        if (!x.rom) Object.assign(x, t.nye);
        return;
      }
      const j = n.indexOf('_', i); if (j < 0) return; i = j + 1;
    }
  }
  function tolkPunktNytt(p) {
    // A name the factory has given says all there is to say. A guard that is read as a number is the pressure over the filter.
    const f = p._fab && fabrikknavn(p);
    if (f) return {p, sys: p._fsys || '', bygg: '', rom: '', kode: '', under: '', art: f.art || '', rolle: f.art === 'filter' && String(p.type).startsWith('analog') ? 'pv' : f.rolle || 'annet', sted: f.sted || '', hvor: f.hvor || '', beskr: String(p.description || ''), maalt: '', spr: false, ord: kamel(p.name || '').toLowerCase(), enhet: String(p.units || p.unit || '').toLowerCase(), fast: f};
    const re = p._reng && (romord(String(p.name || '').trim()) || {}).x;
    if (re) return {p, sys: '', bygg: '', rom: p._rom, kode: '', under: '', art: re.art, rolle: re.rolle, sted: 'rom', hvor: '', beskr: String(p.description || ''), maalt: '', spr: false, ord: kamel(p.name || '').toLowerCase(), enhet: String(p.units || p.unit || '').toLowerCase(), ...(re.si ? {si: re.si} : {})};
    if (p.til) p = {...p, description: ''};          // a channel of a coupler that has been told which sensor it is: the drawing belongs to the controller
    const t = tolkNavn(p.name, p.description);
    if (!t.rom && !t.kode && p._rom) t.rom = p._rom;
    if (t.knx) {
      // The tail of a KNX name says what the point is; the code in front only says which kind of device it sits on.
      const k = t.rom ? (slaa(O.KNXHALE, t.hale.toLowerCase()) || {art: 'rompunkt', rolle: 'annet'}) : {art: '', rolle: 'annet'};
      // A KNX point that is not a part of a room is not a part of anything here: an air handler is never made of group addresses
      return {p, sys: t.sys, rom: t.rom, kode: t.kode, under: '', art: k.art, rolle: k.rolle, sted: 'rom', hvor: '', beskr: String(p.description || ''), maalt: '', spr: false, ord: t.hale.toLowerCase(), enhet: String(p.units || p.unit || '').toLowerCase()};
    }
    if (t.rom && t.bokstav === 'SX') {
      const hale = t.hale.toLowerCase().replace(/^nr[._]/, ''), k = slaa(O.ROMKONTROLL, hale) || {art: 'rompunkt', rolle: 'annet'};
      return {p, sys: t.sys, rom: t.rom, kode: t.kode, under: '', art: k.art, rolle: k.rolle, sted: 'rom', hvor: '', beskr: String(p.description || ''), maalt: '', spr: false, ord: hale, enhet: String(p.units || p.unit || '').toLowerCase()};
    }
    // A room that has its parts by letters: the tail says what it is, as it does for a room unit. Words in the description go on from there.
    if (t.rom && !t.kode && t.hale) {
      // AO is what the room is given: heat, cold or air, as the system it hangs on is one or the other.
      const hale = t.hale.toLowerCase(), type = String(p.type || ''), k = hale === 'ao' && /^3[2567]/.test(t.sys) ? {art: /^32/.test(t.sys) ? 'radiator' : /^36/.test(t.sys) ? 'vav' : 'kjolebatteri', rolle: 'paadrag', slag: 'tall'} : slaa(O.ROMHALER, hale);
      if (k && (k.slag === undefined || (k.slag === 'tall') === type.startsWith('analog'))) return {p, sys: t.sys, rom: t.rom, kode: '', under: '', art: k.art, rolle: k.rolle, sted: 'rom', hvor: '', beskr: String(p.description || '').replace(/^SD\w{2}\s+/, ''), maalt: '', spr: false, ord: hale, enhet: String(p.units || p.unit || '').toLowerCase()};
    }
    // «0=Utekomp. 1=Avtrekk 2=Fast tilluftstemp.» is the key to a mode, and what it reads is a number in that key. Taken for a
    // temperature in the extract it was drawn as one, at one degree.
    if (!t.kode && (String(p.description || '').match(/(^|[\s,;(])\d{1,2}\s*=\s*[A-Za-zÆØÅæøå]/g) || []).length > 1) return {p, sys: t.sys, rom: t.rom, kode: '', under: '', art: '', rolle: t.rom && String(p.type).startsWith('multi') && tilstander(p).some((s) => O.AUTO.test(String(s).toLowerCase().trim())) ? 'vender' : 'annet', sted: '', hvor: '', beskr: String(p.description || ''), maalt: '', spr: false, ord: '', enhet: ''};
    // "min:-50.0, max:+120.0, error: -32768" is the range of the point, not what it is
    const beskr = String(p.description || '').replace(/\bmin:\s*[-+]?[\d.]+,?\s*max:\s*[-+]?[\d.]+(,?\s*error:\s*[-+]?[\d.]+)?/gi, '').trim().replace(/^SD\w{2}\s+/, '').replace(/^[+=A-Za-z0-9\/.\-]*?\d{3}\.\d{2,4}[\s-]*[A-Z]{2}\d{2,4}\s*/, '');
    const b = beskr.toLowerCase();
    const ord = (kamel(t.kode ? t.hale : utenNett(p.name)) + ' ' + beskr).toLowerCase();
    const enhet = String(p.units || p.unit || '').toLowerCase();
    const maalt = slaa(MAALT, enhet);

    // What it is to its component: the tail of the name, then the description, then the object type.
    // «RT403/GT1_PV»: GT1 is what the sensor was called before the plant was tagged anew, and says nothing about what the point is.
    const haleRen = (t.under ? t.hale.slice(3) : t.hale).toLowerCase().replace(/^g[a-z]\d{1,2}[\s_.\-]+(?=\S)/, '');
    let rolle = haleRen ? slaa(O.HALE, haleRen) : null;
    if (!rolle) rolle = slaa(O.ROLLE, ord);
    // «ClgSp», «ZNT-SP», «SpH»: a setpoint by the last piece of the name, where nothing in front says which part it is of.
    if (!rolle && !t.kode && /^(analog|large|integer|positive)/.test(String(p.type)) && /(^|\s)(sp|stpt|setpt|setp)$|\ssp ?(h|c|htg|clg|heat|cool|r|t\w{0,3})$/.test(' ' + kamel(String(p.name || '').replace(/'/g, ' ')).toLowerCase())) rolle = 'innstilling';
    if (!rolle && t.kode && haleRen) rolle = 'annet';
    const type = grunntype(p.type);

    // What kind of thing: the code, corrected by the words where the code is used for several things.
    let art = t.under ? O.KODE[t.under] : (t.bokstav ? O.KODE[t.bokstav] : null);
    const iOrd = slaa(O.TYPE, ord);
    // LR is a radiator in some plants and the recovery unit in others. Where the description says recovery, it is.
    // So is the damper that leads the air past a plate exchanger: it is what the recovery unit is run by, not a damper in the duct.
    if ((art === 'radiator' || (art === 'spjeld' && t.kode)) && /varmegjenvinn|gjenvinner|heat\s*recovery/.test(b)) art = 'gjenvinner';
    if (art === 'radiator' && /^36/.test(t.sys) && !t.rom) art = 'gjenvinner';            // no radiator hangs in an air handler
    if (art === 'kvalitet') art = iOrd === 'royk' || iOrd === 'co2' ? iOrd : (maalt === 'co2' || (t.under && /^J[VP]$/.test(t.bokstav)) || (type.startsWith('analog') && !/percent|%/.test(enhet)) || /^6\d/.test(t.nr) ? 'co2' : 'royk');           // a smoke detector is a contact, and 464 without a unit is what the air is like
    if ((art === 'trykk' || art === 'difftrykk') && iOrd === 'filter') art = 'filter';
    if ((art === 'trykk' || art === 'difftrykk') && iOrd === 'ekspansjon') art = 'ekspansjon';
    // A yes/no pressure input is a pressure switch: on an air handler the filter guard. A setting for the sensor («auto zero calibration») is not.
    if ((art === 'trykk' || art === 'difftrykk') && type.startsWith('binary')) { if (/calibrat|kalibrer|\bzero\b|nullpunkt/.test(ord)) { art = ''; rolle = 'innstilling'; } else if (iOrd === 'ekspansjon') art = 'ekspansjon'; else if (!/^3[1257]/.test(t.sys)) art = 'filter'; }
    if (t.art) art = t.art;
    // In a room: the airflow behind a damper, and the light. A sensor for motion is a yes or a no, whatever its tail is called.
    if (t.rom && /^(m3h|m3_?h|airflow\w*|luftmengde|aktm3h|flow)$/.test(haleRen)) { art = 'mengde'; rolle = 'pv'; }
    if (t.rom && art === 'bevegelse' && (type.startsWith('binary') || type.startsWith('multi')) && !/fors|delay|settp|sp\b/.test(ord)) rolle = 'pv';
    if (art === 'frost') rolle = 'alarm';
    // A flow is what the meter reads. On a pump or a damper it is what it is told, as it is what it gives.
    if (rolle === 'paadrag' && haleRen === 'flow' && ['mengde', 'energimaaler'].includes(art)) rolle = 'pv';
    if (rolle === 'paadrag' && haleRen === 'flow' && art === 'pumpe') rolle = 'annet';
    // AV is the value a thing has, and St on a number is where it stands: of a sensor what it reads, of a valve how far it is open.
    if (t.kode && type.startsWith('analog') && (haleRen === 'av' || (haleRen === 'st' && ['ventil', 'spjeld', 'vav'].includes(art)))) rolle = ['temp', 'trykk', 'difftrykk', 'mengde', 'fukt', 'co2', 'lux', 'energimaaler'].includes(art) ? 'pv' : 'paadrag';
    if (rolle === 'annet' && art === 'co2' && /^(co2|ppm)$/.test(haleRen) && type.startsWith('analog')) rolle = 'pv';
    // How many times it has started, and how long until it does, is not whether it is to run.
    if (rolle === 'start' && type.startsWith('analog') && /starts\b|^time|_?tid\b|teller|count/.test(haleRen)) rolle = 'annet';
    if (art === 'avgasser' && type.startsWith('analog') && /trykk|pressure/.test(b)) rolle = 'pv';           // the pressure it reads is what it is known by
    // RY40_A, QD40_A: A for alarm. Said of the guards, where the contact is all there is. A pump has an _Err beside it that says the same,
    // and one fault is not to be counted as two.
    if (rolle === 'annet' && haleRen === 'a' && /^binary-(input|value)/.test(type) && (art === 'royk' || art === 'filter')) rolle = 'alarm';
    if (!art) art = maalt && (!rolle || rolle === 'pv' || rolle === 'sp' || rolle === 'innstilling') ? maalt : iOrd;
    // A position is a position whatever unit the programmer gave it: "Spjeldposisjon" in degrees is still a damper.
    if (!t.kode && maalt === 'temp' && ['ventil', 'spjeld', 'vifte'].includes(iOrd) && /posisjon|position|åpning|pådrag/.test(ord)) { art = iOrd; rolle = 'paadrag'; }
    // The refrigerant circuit of a heat pump or a DX coil is its own thing, not a reading in the duct.
    // Not the water temperatures of a chiller: those are what the plant is read by.
    if (['temp', 'trykk', 'difftrykk', 'mengde', 'fukt', 'spjeld'].includes(art) && !t.kode && !(art === 'temp' && /water\s*temp|vanntemp/.test(ord))
        && /heat\s*pump|heatpump|compressor|\bevap|\bcond\b|condens|suction|discharge|superheat|\bh\/c\b|\bhc\s+in\b|defrost|\bdx\b|outdoor\s*coil|outd\s*coil/.test(ord)) art = 'varmepumpe';
    // A pressure that says "filter" is the pressure drop across a filter.
    if ((art === 'trykk' || art === 'difftrykk') && iOrd === 'filter') art = 'filter';
    // A reading of a part of a coil or a recovery unit that is not itself a coil: keep it a reading.

    if (!rolle) {
      rolle = type === 'analog-input' ? 'pv' : type === 'analog-output' ? 'paadrag'
        : type === 'binary-output' ? 'start'
        : type.startsWith('multi-state') ? 'vender'
        : type.startsWith('binary') ? (art === 'filter' || art === 'royk' || art === 'frost' ? 'alarm' : 'drift')
        : type === 'analog-value' ? 'pv' : 'annet';
    }
    /* A yes or a no that names a fault is an alarm, whatever else the words are about: «Virkningsgrad.Alarm» is no efficiency, «temperatur under settpunkt
       alarmgrense» no limit to be set, and a fire thermostat runs nothing. An output is left out: that one tells somebody else. */
    if (/^binary-(input|value)/.test(type) && rolle !== 'alarm' && !OM_ALARM.test(ord) && (FEILHALE.test(siste(p.name)) || (FEILTEKST.test(ord) && (rolle !== 'manuell' || /frost/.test(ord))))) rolle = 'alarm';
    // What comes in is where something stands, and never a command to it.
    if (type === 'binary-input' && rolle === 'start' && !slaa(O.HALE, haleRen)) rolle = 'drift';
    if (/^(loop|characterstring|date|time|bitstring|octetstring|life-safety|access-door|load-control|channel|staging|command)/.test(type)) rolle = 'annet';
    if (rolle === 'pv' && type.startsWith('binary') && !(t.rom && art === 'bevegelse')) rolle = art === 'filter' || art === 'royk' ? 'alarm' : 'drift';
    if (rolle === 'pv' && ['vifte', 'ventil', 'spjeld', 'pumpe', 'gjenvinner'].includes(art) && /percent|%/.test(enhet)) rolle = 'paadrag';
    if (rolle === 'pv' && ['vav', 'spjeld', 'ventil', 'vifte'].includes(art) && /posisjon|position|pådrag/.test(b)) rolle = 'paadrag';
    // A valve or damper that is read in percent with a tail like "_P" is what it is told: its output.
    if (rolle === 'annet' && t.kode && type.startsWith('analog') && ['vav', 'spjeld', 'ventil', 'vifte', 'radiator'].includes(art) && /percent|%/.test(enhet)) rolle = 'paadrag';
    // What is measured is a reading, whatever words the place is called by: «Room temperature open office» is no command to open anything.
    if (type === 'analog-input' && maalt && ['start', 'drift', 'vender'].includes(rolle)) rolle = 'pv';
    // A number cannot be a run state or a switch. Without a code to say otherwise it is a setting.
    if (!t.kode && type.startsWith('analog') && ['start', 'drift', 'vender'].includes(rolle)) rolle = 'annet';

    // Of the settings of a room the one that says «settpunkt» and nothing more is what the room is to hold.
    if (t.rom && !t.kode && rolle === 'innstilling' && ['temp', 'co2', 'lux'].includes(art) && /sett?.?punkt|set.?point|[øo]nsket|b[øo]rverdi/.test(ord) && !/hyst|grense|limit|\bmin|\bma[xk]|offset|forskyv|juster|adjust|d[øo]db|dead|natt|night|ferie|holiday|borte|unocc|\beco|spare|standby|frost/.test(ord)) rolle = 'sp';

    // Where: the words, then what the number usually means.
    let sted = slaa(O.STED, ord) || t.sted;
    // Siemens calls the temperature of a room RTemp. Nothing returns from a room.
    if (sted === 'retur' && t.rom && !t.kode && /(^|[^a-z])r_?temp$/i.test(String(p.name || ''))) sted = 'rom';
    const hvorOrd = (tekst) => slaa(O.HVOR, tekst);
    let hvor = hvorOrd(b) || (t.kode ? null : hvorOrd(ord)) || t.hvor || null;
    // What stands under a coil, or is one: KB.SB_AU is the valve of the cooling coil, and EtterVB the coil after the first.
    if (!hvor && /^L[VK]$/.test(t.bokstav)) hvor = /^(etter|post)/i.test(t.kode) ? 'ettervarme' : /^(for|pre)/i.test(t.kode) ? 'forvarme' : t.under || !/\d/.test(t.kode) ? O.KODE[t.bokstav] : null;
    if (!sted && t.nr) {
      if (art === 'temp' && /^9\d\d?$|^0?01$/.test(t.nr) && !b && !t.rom) sted = 'ute';
      else if (art === 'temp' && /^6\d\d?$/.test(t.nr)) sted = 'rom';
      else if (/^4/.test(t.nr)) sted = '4';
      else if (/^5/.test(t.nr)) sted = '5';
    }
    // Air quality in an air handler is measured in the extract air, the room air coming back.
    if (!sted && art === 'co2' && !t.rom && rolle === 'pv') sted = 'avtrekk';
    // Names a vendor builds from a prefix (BDInletRelPos, BVHeat1SetPrc) are read from the dictionary.
    const nv = slaa(O.NAVN, String(p.name || ''));
    if (nv) {
      art = nv.art;
      if (nv.sted) sted = nv.sted;
      if (nv.hvor) hvor = nv.hvor;
      rolle = slaa(O.NAVNROLLE, String(p.name || '')) || rolle;
    }
    const spr = /sprink|brannslukk|slokke|slukk|brannvann|fire\s*(suppress|sprink)/.test(ord + ' ' + String(p.name || '').toLowerCase());
    // A meter counts for a room, or for a floor. It is not what the room is known by.
    return {p, sys: t.sys, bygg: t.bygg || '', rom: art === 'energimaaler' ? '' : t.rom, kode: t.kode, under: t.under, art: art || '', rolle, sted: sted || '', hvor: hvor || '', beskr, maalt: maalt || '', spr, ord, enhet};
  }

  /* Of the points of a room only some may say which room it is. «AB_36_01_7KX3 _D1» is the end switch in B214, and the alarm beside it,
     «AB_36_01_7KX3 _S1_AL», only says that a damper did not get there. What the names of one room have in common and those of no other
     room have, is the block it is made of, and whatever else stands in the block is the room's too. */
  const NABOER = new WeakMap(), HETER = new WeakMap();
  /* The controller of a room with English letters. Where the names have nothing in front, the room is what the device is called: «FCU_102».
     It has to read the room and either have a setpoint for it or something to set it right with, and no point there can be marked the way TFM does it. */
  const RENG = new Map(), ROMPUNKTET = /((ZN|ZONE|RM|ROOM|SPACE|SPC|RA)[\s_.'-]*T(e?mp(erature)?)?|(^|[^A-Za-z])R_?Te?mp)$/i;
  function romord(navn) {
    let h = RENG.get(navn); if (h !== undefined) return h; h = null; const d = navn.split(DELER).filter(Boolean);
    if (navn.length < 90) for (let i = 0; i < d.length && !h; i++) { const x = slaa(O.ENGELSKROM, d.slice(i).join('')); if (x) h = {x, foran: d.slice(0, i).join(' ')}; }
    if (RENG.size > 20000) RENG.clear(); RENG.set(navn, h); return h;
  }
  const romnummer = (s) => { const m = /(?:^|[^A-Za-z0-9])([A-Z]{0,2}\d{2,4}[A-Za-z]?)$/.exec(s) || /(\d{2,4}[A-Za-z]?)$/.exec(s); return m ? m[1].replace(/^H(?=\d)/, '') : ''; };
  function engelskRom(l) {
    const gr = new Map(), heter = HETER.get(l) || ''; let ja = !l.some((p) => p && p._fab) && l.some((p) => p && ROMPUNKTET.test(String(p.name || '').trim()));
    if (ja) for (const p of l) {
      if (!p || p.knx || p.til) continue; const n = String(p.name || '').trim(); if (/(?<![A-Za-z0-9])[A-ZÆØÅ]{2}[4-9]\d{2}(?!\d)/.test(n) || p._rom) { ja = false; break; }
      const h = romord(n); if (!h || !/^(analog|binary|multi|integer|positive|large)/.test(String(p.type))) continue;
      const g = gr.get(h.foran) || gr.set(h.foran, []).get(h.foran); g.push([p, h.x]);
    }
    const rom = new Map();
    if (ja) for (const [f, g] of gr) { const har = (a, r) => g.some(([, x]) => x.art === a && (!r || x.rolle === r)); if (har('temp', 'pv') && (har('temp', 'sp') || har('radiator') || har('kjolebatteri') || har('vav'))) { const r = romnummer(f) || (gr.size === 1 && (romnummer(heter) || (!f && heter))); if (r) for (const [p] of g) rom.set(p, r); } }
    for (const p of l) if (p) { const r = rom.get(p); if (r) { p._reng = true; p._rom = r; } else if (p._reng) { delete p._reng; delete p._rom; } }
  }
  function naboer(l, heter = '') {
    if (!l) return l; fabrikkAv(l); if (!window.nabeRom) return l;
    if (heter) HETER.set(l, heter);
    const sig = (HETER.get(l) || '') + l.reduce((n, p) => n + String(p.name || '').length + String(p.description || '').length * 3, l.length);
    if (NABOER.get(l) === sig) return l;
    NABOER.set(l, sig);
    const biter = (p) => [...new Set(String(p.name || '').split(/[^A-Za-z0-9]+/).filter((b) => b.length > 2 && /\d/.test(b) && /[A-Za-z]/.test(b)))], blokk = new Map(), uten = [];
    for (const p of l) {
      const r = window.nabeRom.iOrd(p.name, p.description); if (!r) { uten.push(p); continue; }
      for (const b of biter(p)) { const h = blokk.get(b); if (!h) blokk.set(b, {rom: r, n: 1}); else if (h.rom !== r) h.rom = ''; else h.n++; }
    }
    for (const p of uten) { const r = blokk.size ? biter(p).map((b) => blokk.get(b)).filter((h) => h && h.rom && h.n > 1).map((h) => h.rom) : []; if (new Set(r).size === 1) p._rom = r[0]; else if (p._rom && !p._reng) delete p._rom; }
    for (const p of l) if (p && p._reng) { delete p._reng; delete p._rom; }
    engelskRom(l);
    return l;
  }

  /* What the states of a multi-state point are called. Where nobody wrote them the controller answers State_1, State_2, and as a rule the key
     stands in the description instead: «1=Av 2=Manuell 3=Auto 4=Høy». Taken at its word a fan in «State_3» was said to be run by hand. */
  const TOM_TILSTAND = /^((state|value|text|status|tilstand)?[\s_-]*\d+)?$/i, TILSTANDER = new WeakMap();
  function tilstander(p) {
    const st = Array.isArray(p.state_text) ? p.state_text : [];
    if (!String(p.type).startsWith('multi') || !st.every(x => TOM_TILSTAND.test(String(x ?? '').trim()))) return st;
    let h = TILSTANDER.get(p);
    if (!h || h.st !== p.state_text || h.b !== p.description) {
      const ut = [];
      for (const [, n, ord] of String(p.description || '').matchAll(/(?<![\d.,])(\d{1,2})\s*=\s*([A-Za-zÆØÅæøå].*?)(?=[\s.,;|/]*(?<![\d.,])\d{1,2}\s*=|\s*$)/g)) ut[n - 1] = ord.replace(/[\s.,;|/]+$/, '');
      TILSTANDER.set(p, h = {st: p.state_text, b: p.description, ut: Object.keys(ut).length > 1 && !('-1' in ut) ? Array.from(ut, (x, i) => x || st[i] || '') : st});
    }
    return h.ut;
  }

  /* --- reading a component's state from its points --- */
  const paa = (p) => !!p && (p.value === 'active' || p.value === true || p.value === 1 || (typeof p.value === 'number' && p.value > 0.5 && !String(p.type).startsWith('multi')));
  // Samme desimaltegn som på kortene: komma på norsk, punktum på engelsk.
  const des = (s) => T(String(s).replace('.', ','), String(s)).replace(/^-(?=0([.,]0*)?$)/, '').replace(/^-/, '\u2212');
  /* A channel on a bus coupler with no number to give, and what the terminal says about it. One that had a sensor on it, and has it no longer,
     says what it read the last time. */
  const KANAL = {'no-sensor': ['ingen føler', 'no sensor'], 'shorted-loop': ['kortsluttet', 'short circuit'], 'open-loop': ['åpen krets', 'open loop'], 'register-access': ['registermodus', 'register mode'], 'unreliable-other': ['melder feil', 'reports a fault']};
  const kanalOrd = (p) => (tomt(p) ? T('ikke i bruk', 'not in use') : p && p.klemme && (p.value === null || p.value === undefined) && !p.unread && KANAL[p.reliability] ? KANAL[p.reliability][T(0, 1)] : '');
  const varSist = (p) => (p && Array.isArray(p.mistet) && typeof p.mistet[0] === 'number' ? T(`sist ${des(p.mistet[0].toFixed(1))} ${p.unit_symbol || ''} ${klokka(p.mistet[1] * 1000)}`, `last ${des(p.mistet[0].toFixed(1))} ${p.unit_symbol || ''} at ${klokka(p.mistet[1] * 1000)}`) : '');
  // What a device says is wrong with a point, in the words BACnet has for it.
  const FEILORD = {
    'no-sensor': ['ingen føler', 'no sensor'], 'over-range': ['over området', 'over range'],
    'under-range': ['under området', 'under range'], 'open-loop': ['åpen sløyfe', 'open loop'],
    'shorted-loop': ['kortsluttet', 'shorted loop'], 'no-output': ['ingen utgang', 'no output'],
    'unreliable-other': ['upålitelig', 'unreliable'], 'process-error': ['prosessfeil', 'process error'],
    'multi-state-fault': ['tilstandsfeil', 'multi-state fault'], 'configuration-error': ['konfigurasjonsfeil', 'configuration error'],
    'communication-failure': ['kommunikasjonsfeil', 'communication failure'], 'member-fault': ['feil på medlem', 'member fault'],
    'monitored-object-fault': ['feil på overvåket objekt', 'monitored object fault'], 'tripped': ['utløst', 'tripped'],
    'lamp-failure': ['lampefeil', 'lamp failure'], 'activation-failure': ['aktiveringsfeil', 'activation failure'],
  };
  /* Why a point is flagged as faulty, where the device has said it. On a channel that stands in the place of the value, and here is what it was. */
  function feilOrd(p) {
    const r = p && p.reliability; if (!r || r === 'no-fault-detected' || !(p.status || []).includes('fault')) return '';
    return p.klemme ? varSist(p) : FEILORD[r] ? T(...FEILORD[r]) : String(r).replace(/-/g, ' ');
  }
  /* A fault kept as a number, in words: «ingen» at nought, and else what it is. Nothing for every other point. */
  const feiltall = (p) => { const f = p && p._fab ? fabrikknavn(p) : null; return f && f.feil && typeof p.value === 'number' ? maskinfeil(p).map((o) => o[T(0, 1)]).join('; ') || T('ingen', 'none') : ''; };
  /* The same for a state that is only a number: a Carrier says 7 when it defrosts. Both, or whichever of them it is, for the tables and the drawings. */
  const kodeOrd = (p) => { const f = p && p._fab && typeof p.value === 'number' ? fabrikknavn(p) : null; return (f && f.kode && !tilstander(p).length && f.kode[p.value]) || null; };
  const tallOrd = (p) => { if (!p) return ''; if (!p._fab) { const s = driftsstatus(p); return s ? s.ord : ''; } const k = kodeOrd(p); return k ? k[T(0, 1)] : feiltall(p); };
  /* The status of a ventilation unit, the way the start block of a much used Beckhoff library gives it: one number with who is in charge in the lowest bits
     and what was chosen in bits 8 to 11. It is sent as a REAL, and a big number has lost its lowest bits there. Held against 172 readings from real plants it
     agrees with the start command in every one. Nought says nothing: half of the units that answered so were running. The block also writes what it is doing
     into its own description, which the server hands over as `levende`: the text, when it was read, and the number it was read together with. */
  const STATUSNAVN = /(^|[._ ])(system|iv\d{1,3})[._]status([._]kv)?$/i;
  const statuspunkt = (p) => !!p && p.type === 'analog-value' && !p.unit_symbol && (STATUSNAVN.test(p.name || '') || (!!p.levende && /status/i.test(p.name || '')));
  const MODUS = {0: ['Av', 'Off'], 1: ['På', 'On'], 2: ['Auto', 'Auto'], 5: ['Høy', 'High']};
  const HVEM = [[['tavlevender', 'panel switch'], ['Tavlevenderen bestemmer', 'The switch on the panel decides']], [['systemfeil', 'system fault'], ['Stoppet på flekken av en systemfeil', 'Stopped at once by a system fault']],
    [['systemvender', 'system switch'], ['Systemvenderen bestemmer', 'The system switch decides']], [['stoppsignal', 'stop signal'], ['Stoppet av et stoppsignal', 'Stopped by a stop signal']],
    [['ekstern start', 'external start'], ['Startet av et signal utenfra', 'Started by a signal from outside']], [['SD-ur', 'BMS schedule'], ['Følger uret i SD-anlegget', 'Follows the schedule of the BMS']],
    [['eget ur', 'own schedule'], ['Følger uret i undersentralen', 'Follows the schedule in the controller']], [['nattkjøling', 'night cooling'], ['Nattkjølingen styrer', 'Night cooling is in charge']]];
  const HOLDER_PAA = [[/^normal drift/i, true, ['Normal drift', 'Normal operation']], [/^venter p/i, false, ['Klar, venter på start', 'Ready, waiting to start']], [/^kritisk stopp/i, false, ['Kritisk stopp', 'Critical stop']], [/^stoppet pga/i, false, ['Stoppet av systemfeil', 'Stopped by a system fault']],
    [/^start.*avtrekks?.?spjeld/i, true, ['Starter, åpner avtrekksspjeldet', 'Starting, opens the extract damper']], [/^start.*(inntak|tilluft)s?.?spjeld/i, true, ['Starter, åpner inntaksspjeldet', 'Starting, opens the intake damper']], [/^start.*spjeld/i, true, ['Starter, åpner spjeldene', 'Starting, opens the dampers']],
    [/^start.*(vgv|forvarm)/i, true, ['Starter, varmer opp gjenvinneren', 'Starting, warms up the recovery']], [/^start.*vifte/i, true, ['Starter tilluftsviften', 'Starts the supply fan']], [/^startsekvens/i, true, ['Starter', 'Starting']],
    [/^stopp.*nedkj/i, false, ['Stopper, kjøler ned batteriet', 'Stopping, cools down the coil']], [/^stopp.*vift/i, false, ['Stopper viftene', 'Stops the fans']], [/^stoppsekvens/i, false, ['Stopper', 'Stopping']]];
  function driftsstatus(p) {
    const v = p && p.value; if (typeof v !== 'number' || !statuspunkt(p)) return null;
    const i = T(0, 1), nr = Number.isInteger(v) && v > 0 && v < 4294967296 && Math.floor(v / 8192) % 2 === 0 ? Math.floor(v / 256) % 16 : -1, m = MODUS[nr], hvem = m && v < 16777216 ? HVEM[v % 8] : null, stans = !!hvem && v % 8 === 1;
    const s = {ord: !m ? '' : stans ? T('Stoppet av systemfeil', 'Stopped by a system fault') : m[i] + (hvem ? `, ${hvem[0][i]}` : ''), hvem: hvem && !stans ? hvem[1][i] : '', gaar: m ? nr > 0 && !stans : null, nivaa: !m ? null : !nr || stans ? 0 : nr === 5 ? 2 : 1, stans, sier: ''};
    const [tekst, naar, ved] = p.levende || []; if (!tekst || (typeof ved === 'number' && ved !== v)) return s;
    // How far the start has come is not told by the number, so that is true for a moment only.
    const r = tekst.replace(/^\s*\d\s+/, ''), h = HOLDER_PAA.find(([re]) => re.test(r)), fersk = Date.now() / 1000 - naar < 20; if (!h || (m && !fersk && /sekvens/i.test(r))) return s;
    const f = (/<\s*([^>]*)>/.exec(r) || [])[1] || '', sek = fersk && /:\s*(\d+)\s*sek/i.exec(r);
    const fart = /nattkj/i.test(f) ? T('nattkjøling', 'night cooling') : /lav begr/i.test(f) ? T('lav, for kaldt ute til høy', 'low, too cold outside for high') : /lav/i.test(f) ? T('lav', 'low') : /h\S{0,2}\s?y/i.test(f) ? T('høy', 'high') : '';
    s.ord = h[2][i] + (fart ? `, ${fart}` : '') + (sek && +sek[1] ? `, ${+sek[1]} s` : ''); s.gaar = h[1]; s.stans = /^(kritisk|stoppet)/i.test(r); s.sier = r;
    // «Critical stop» says that it has stopped, and not why. The other one says both.
    s.hvem = /^kritisk/i.test(r) ? HVEM[1][1][i] : s.stans ? '' : s.hvem;
    return s;
  }
  /* What a whole system says of itself in one point: the status of a start block, or the run mode of a unit that came with its controls. Null when it has
     none, or says nothing. */
  const EGENMODUS = /^(driftsmodus|driftsstatus|driftstilstand|run mode|run state)$/i;
  function systemstatus(l) {
    const lest = (p) => !p.unread && p.value !== null && p.value !== undefined;
    for (const p of l) if (statuspunkt(p) && lest(p)) { const s = driftsstatus(p); if (s && s.ord) return {p, ...s}; }
    for (const p of l) if (p._fab && lest(p) && [p.description, ...(p.sagt || [])].some((t) => EGENMODUS.test(String(t || '').trim()))) {
      const ord = verdi(p); if (/^\p{L}/u.test(ord)) return {p, ord: ord.charAt(0).toUpperCase() + ord.slice(1), hvem: '', gaar: null, stans: /alarm|feil|fault|brann|\bfire\b|røyk|smoke/i.test(ord), sier: ''};
    }
    return null;
  }
  /* What a terminal on a bus coupler is called: what is printed on it, or how many channels it has each way where that is all there is to know. */
  function klemmeNavn(kan) {
    if (kan[0] && kan[0].klemme[2]) return kan[0].klemme[2];
    const n = (t) => kan.filter((p) => p.type === t).length;
    return [[n('binary-input'), T('inn', 'in')], [n('binary-output'), T('ut', 'out')]].filter(([a]) => a).map(([a, o]) => `${a} ${o}`).join(', ');
  }
  /* What kind of value the rarer objects hold, said with one of the nine common types: a meter is read, a counter and a big number are values, light is
     run. A loop and a text are neither, and are never taken for the part they are named after. */
  const GRUNN = {'accumulator': 'analog-input', 'pulse-converter': 'analog-input', 'large-analog-value': 'analog-value', 'integer-value': 'analog-value', 'positive-integer-value': 'analog-value',
    'lighting-output': 'analog-output', 'binary-lighting-output': 'binary-output'};
  const grunntype = (t) => GRUNN[t] || String(t || '');
  /* The states the standard has words of its own for: light, doors, fire detectors. */
  const ORDVERDI = {
    'binary-lighting-output': {off: ['av', 'off'], on: ['på', 'on'], warn: ['varsler', 'warning'], 'warn-off': ['varsler, så av', 'warning, then off'], 'warn-relinquish': ['varsler, så frigitt', 'warning, then released'], stop: ['stoppet', 'stopped']},
    'access-door': {lock: ['låst', 'locked'], unlock: ['ulåst', 'unlocked'], 'pulse-unlock': ['ulåst et øyeblikk', 'unlocked for a moment'], 'extended-pulse-unlock': ['ulåst en stund', 'unlocked for a while']},
    'load-control': {'shed-inactive': ['ingen utkobling', 'no shedding'], 'shed-request-pending': ['utkobling bestilt', 'shedding requested'], 'shed-compliant': ['koblet ut som bedt om', 'shedding as asked'], 'shed-non-compliant': ['klarer ikke utkoblingen', 'can not shed as asked']},
    'life-safety': {quiet: ['normal', 'normal'], 'pre-alarm': ['forvarsel', 'pre-alarm'], alarm: ['alarm', 'alarm'], fault: ['feil', 'fault'], 'fault-pre-alarm': ['feil og forvarsel', 'fault and pre-alarm'], 'fault-alarm': ['feil og alarm', 'fault and alarm'],
      'not-ready': ['ikke klar', 'not ready'], active: ['aktiv', 'active'], tamper: ['sabotasje', 'tamper'], 'test-alarm': ['prøvealarm', 'test alarm'], 'test-active': ['prøves', 'under test'], 'test-fault': ['prøvefeil', 'test fault'], 'test-fault-alarm': ['prøvefeil og alarm', 'test fault and alarm'],
      holdup: ['overfall', 'hold-up'], duress: ['tvang', 'duress'], 'tamper-alarm': ['sabotasjealarm', 'tamper alarm'], abnormal: ['unormal', 'abnormal'], 'emergency-power': ['nødstrøm', 'emergency power'], delayed: ['forsinket', 'delayed'], blocked: ['sperret', 'blocked'],
      'local-alarm': ['lokal alarm', 'local alarm'], 'general-alarm': ['stor alarm', 'general alarm'], supervisory: ['tilsyn', 'supervisory'], 'test-supervisory': ['prøver tilsyn', 'testing supervisory']},
  };
  /* A damper with a signal of its own is open or closed, and that is what the plants themselves write on it. «På» does not say which. */
  function spjeldOrd(p) {
    if (!/^binary-(output|value)$/.test(p.type || '') || (Array.isArray(p.state_text) && p.state_text.some((t) => t && !/^(true|false)$/i.test(t)))) return '';
    const x = tolkPunkt(p); return x.art === 'spjeld' && x.rolle === 'start' && !x.rom ? (p.value === 'active' ? T('åpent', 'open') : T('stengt', 'closed')) : '';
  }
  function ordVerdi(p) {
    const v = p && p.value; if (typeof v !== 'string') return '';
    const t = String(p.type || ''), o = (ORDVERDI[t] || (t.startsWith('life-safety') ? ORDVERDI['life-safety'] : {}))[v]; if (o) return T(...o); if (v === 'active' || v === 'inactive') return spjeldOrd(p);
    if (/^(date|time)/.test(t)) { if (/^[*:\- ]+$/.test(v)) return T('ikke satt', 'not set'); return datoOrd(v) || v; }
    return t === 'characterstring-value' && !v.trim() ? T('tom', 'empty') : '';
  }
  /* A date the way a machine writes it, 2026-12-28 21:40, the way people write it. */
  function datoOrd(v) {
    const m = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d:\d\d(?::\d\d)?))?$/.exec(v); if (!m || +m[2] < 1 || +m[2] > 12) return '';
    return T(`${+m[3]}.${+m[2]}.${m[1]}`, `${+m[3]} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m[2] - 1]} ${m[1]}`) + (m[4] ? T(' kl. ', ' ') + m[4] : '');
  }
  function verdi(p) {
    if (!p) return '';
    const v = p.value; if ((v === null && p.klemme) || tomt(p)) return kanalOrd(p) || '–'; const mf = tallOrd(p) || ordVerdi(p); if (mf) return mf;
    if (v === 'active' || v === 'inactive') {
      const st = Array.isArray(p.state_text) ? p.state_text[v === 'active' ? 1 : 0] : null;
      // A PLC that never wrote state texts answers TRUE and FALSE: said as on and off like everything else.
      return st && !/^(true|false)$/i.test(st) ? st : (v === 'active' ? T('på', 'on') : T('av', 'off'));
    }
    if (String(p.type).startsWith('multi') && typeof v === 'number') return (v ? tilstander(p)[v - 1] : p.tekst0) || (p.alarmkode && !v ? T('ingen', 'none') : String(v));
    if (v === null || v === undefined) return '–';
    if (v === true || v === false) return v ? T('på', 'on') : T('av', 'off');          // a schedule that switches something
    const u = p.unit_symbol || p.unit || '';
    // A temperature has one decimal, always: 21,0 beside 22,5. 462 ppm, 71 Pa and 64 % have none. A small air flow, 0.04 m³/s, would be nought with one.
    const a = Math.abs(v), tall = typeof v === 'number' ? des(/^(°C|K)$/.test(u) ? v.toFixed(1) : a >= 100 || (a >= 10 && /^(%|Pa|ppm|lux)$/.test(u)) ? v.toFixed(0) : a >= 1e-5 && a < .005 && /m³|m3|l\/|bar|W/.test(u) ? v.toFixed(Math.ceil(-Math.log10(a)) + 1).replace(/0$/, '') : a > 0 && a < 1 && u !== '%' ? String(+v.toFixed(2)) : v.toFixed(1).replace(/\.0$/, '')) : datoOrd(String(v)) || String(v);
    // 185 047 kWh: from ten thousand and up it is read in threes.
    return (typeof v === 'number' && a >= 10000 ? tall.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f') : tall) + (u ? ' ' + u : '');
  }
  // What a switch says: true when somebody has taken over, false when it is in automatic, and null when «State_3» says nothing about who is in charge.
  function venderSier(v) {
    const navn = v && typeof v.value === 'number' ? String(tilstander(v)[v.value - 1] || '').toLowerCase().trim() : '';
    return navn && !TOM_TILSTAND.test(navn) ? !O.AUTO.test(navn) : null;
  }
  // The same about one point, for the search: the switch itself, on a part of the plant, or something the controller says is overridden.
  function haandPunkt(p) {
    if ((p.status || []).includes('overridden')) return true;
    if (!String(p.type).startsWith('multi')) return false;
    const x = tolkPunkt(p); return x.rolle === 'vender' && !!x.kode && !['system', ''].includes(x.art) && venderSier(p) === true;
  }
  /* What stands in alarm. Most PLCs never set the BACnet alarm flag: there an alarm is a point of its own, told by its tag (JP403_Err,
     «Feilsignal», «Utløst»), and it stands when it reads active. Its own state texts have the last word: where «active» is written
     «Normal», it is the other way round. A point that acknowledges, blocks or resets an alarm is no alarm.
     A guard is another matter. A frost thermostat, a filter guard and a flow switch are contacts, and half of them are closed when all is
     well: 6 of 6 frost guards at one plant read active in the middle of the day. Where neither the words nor the state texts say which way
     it goes, nothing is claimed, and what is shown is what it reads.
     The whole program asks here, by way of hasFlag: the table, the device list, the home, the drawings and the side panel mean the same points. */
  const GREIT = /^\s*(ok\b|okay|normal|ingen|ikke|klar|i orden|healthy|good|no\b|not\b|nei\b|uten)/i;
  const OM_ALARM = /\b(resett?|resetting|rst|kvitt\w*|ack|acknowledge\w*|enabled?|disabled?|inhibit\w*|mute\w*|suppress\w*|test|simul\w*|blokker\w*|tillat\w*|calibrat\w*|kalibrer\w*)\b|(alarm|feil|al)[\s_]?(sperr|block)|(sperr\w*|block\w*)\s+(av\s+|of\s+)?alarm/;
  const SIKKERT = /alarm|feil|fail|fault|(?<![a-z])err|over\s?heat|overopphet|\blekk|\bleak|\bal\b|utl[øo]st|tripp?e?d?\b|fare\b|brudd|overload|overbelast|kortslut|frakoblet|defe[ck]t|\balm\b|malfunction|\bfrost\b/, NOKKEL = /(?<!\d)([01])\s*=\s*(?:feil|fault|alarm|error|utl[øo]st|brudd)/i, SIER_ALARM = /alarm|\blarm|feil|\bfel\b|fail|fault|error|utl[øo]st|tripped|brudd|st[öo]rung/i;
  // «NoAlarm», «No_Fault», «Alarm off» and «Ej utløst» have the word in them, and say that it is not so.
  const IKKE_ALARM = /^\s*(no|not|non|ingen|inget|inga|ikke|ej|uten|utan|keine?)(\b|\s*(in\s*)?(alarm|larm|feil|fel|fail|fault|err|trip|utl))|\b(off|av|inactive|inaktiv|normal|ok|okay|no|nei|nej|false|cleared|0)\s*$/i;
  const sierAlarm = (t) => SIER_ALARM.test(t) && !IKKE_ALARM.test(t);
  /* Some keep the fault as a number: nought when all is well, and else which fault it is. SQ402.Err, Err[3] on a bus of dampers, AlarmKode in a
     pump. A number that counts faults, or says how long one is to last, is another matter, and so is one with a unit to it. */
  const TALLALARM = /(?<![a-z])(err|error|feil|fault|alarm|(feil|alarm|fault|error) ?(kode|code)|(feil|fault|alarm) ?word\d*)( sd\w?)?$/, IKKE_TALLALARM = /antall|\bant\b|count|sum\b|\brst|reset|delay|\btid|time|limit|grense|diff|\bsp|setp|max|min|level|speed|hastighet|kvitt|ack/;
  // A factory-made unit has an input for every sensor that can be bought with it, and calls it a fault that the ones nobody bought are not there.
  const TILVALG = /\b(room|hw ?2|add on|ph|cw|exh?aust|ex out)\b.* sens ?err/;
  // Asked for every point in every list, so the answer is kept with the point, for as long as it is called the same: the words can come after the point.
  // The guard over a filter and the smoke detector are off when all is well: so it was for every one of 254 on thirteen plants. A frost guard is as
  // often on, and there nobody can say.
  const VET_VEIEN = /^(QD|RY)\d/;
  const ALARMPUNKT = new WeakMap();
  function alarmslag(p) {
    let h = ALARMPUNKT.get(p);
    if (!h || h.navn !== p.name || h.beskr !== p.description || h.fab !== p._fab) {
      // A coupler knows which way round its own state goes, and says it. Nothing else on it is an alarm: what is wired to it, it does not know.
      if (p.varsel || p.klemme) { ALARMPUNKT.set(p, h = {navn: p.name, beskr: p.description, fab: p._fab, er: !!p.varsel, tall: false, sikkert: !!p.varsel, varsel: p.varsel}); return h; }
      const kf = p._fab && fabrikknavn(p); if (kf && kf.rolle === 'alarm' && (kf.feil || kf.kode || kf.bryter)) { ALARMPUNKT.set(p, h = {navn: p.name, beskr: p.description, fab: p._fab, er: true, tall: !!(kf.feil || kf.kode), sikkert: true}); return h; }
      const fra = p._fab && String(p.type || '').startsWith('multi') ? (fabrikknavn(p) || {}).over : 0; if (fra) { ALARMPUNKT.set(p, h = {navn: p.name, beskr: p.description, fab: p._fab, er: true, tall: true, fra, sikkert: true}); return h; }
      if (p.alarmkode) { ALARMPUNKT.set(p, h = {navn: p.name, beskr: p.description, fab: p._fab, er: true, tall: true, sikkert: true}); return h; }
      if (/^(analog|integer|positive|large)/.test(p.type || '')) {
        const n = String(p.name || ''), siste = /err|feil|fault|alarm/i.test(n) && /^(|no-units)$/i.test(p.unit_symbol || p.units || p.unit || '') ? kamel(n.split(/[.\/]/).pop().replace(/\[\d+\]$/, '')).trim().toLowerCase() : '', kjent = p._fab && fabrikknavn(p), er = !!siste && TALLALARM.test(siste) && !IKKE_TALLALARM.test(siste) && !(kjent && kjent.rolle !== 'alarm');
        ALARMPUNKT.set(p, h = {navn: p.name, beskr: p.description, fab: p._fab, er, tall: er, sikkert: er}); return h;
      }
      const x = String(p.type || '').startsWith('binary') ? tolkPunkt(p) : null, ord = x ? `${x.ord} ${kamel(String(p.description || '')).toLowerCase()}${x.si ? ' ' + x.si[0].toLowerCase() : ''}` : '', er = !!x && x.rolle === 'alarm' && (/\balarm \d{1,3}:\d{1,3}\b/.test(ord) || !OM_ALARM.test(ord));
      ALARMPUNKT.set(p, h = {navn: p.name, beskr: p.description, fab: p._fab, er, tall: false, sikkert: er && (SIKKERT.test(ord) || !!x.fast || VET_VEIEN.test(x.kode || '')) && !TILVALG.test(ord)});
    }
    return h;
  }
  const erAlarmpunkt = (p) => alarmslag(p).er;
  // true and false where it is known, null where only the plant knows which way the contact goes.
  function standVed(p, v) {
    if (!p || (typeof v !== 'number' && v !== 'active' && v !== 'inactive')) return null;
    const h = alarmslag(p); if (!h.er) return null; if (h.varsel) return v === h.varsel;
    if (h.tall) return typeof v === 'number' ? v > (h.fra || 0) : null;
    if (typeof v === 'number') return null;
    // «0=feil 1=ok»: the key stands in the name, and it can go either way.
    const nk = NOKKEL.exec(`${p.name} ${p.description || ''}`); if (nk) return (v === 'active') === (nk[1] === '1');
    const t = Array.isArray(p.state_text) && p.state_text.length > 1 ? p.state_text.map((x) => kamel(x ?? '')) : null;
    if (t) {
      const naa = t[v === 'active' ? 1 : 0], ellers = t[v === 'active' ? 0 : 1], sier = sierAlarm(naa);
      if (sier !== sierAlarm(ellers)) return sier;          // one of the two says alarm, and that is the one, whichever way round the contact goes
      if (GREIT.test(naa) !== GREIT.test(ellers)) return GREIT.test(ellers);
    }
    return h.sikkert ? v === 'active' : null;
  }
  const alarmstand = (p) => standVed(p, p && p.value);
  // The common alarm stands whenever one of the others does, and then it says nothing more than that one: a dirty filter is one alarm, and not three.
  // The B alarm of a Corrigo steps back for the filter, and the common alarm for the B alarm. Where nothing else stands it is all there is to know.
  const sumTrinn = (p) => (SUM_AV.get(p) || {i: -1}).i;
  const bareSum = (p) => { const h = SUM_AV.get(p); return !!h && h.l.some((q) => { const n = q && SUM_AV.get(q); return !!q && (n ? n.i > h.i && alarmstand(q) === true : alarmstand(q) === true || (q.status || []).includes('in-alarm')); }); };
  const staarIAlarm = (p) => alarmstand(p) === true && !bareSum(p);
  // The value it has when it stands in alarm, for the server, which follows the plant and knows nothing of words. null: nobody can say.
  const alarmVed = (p) => (alarmslag(p).tall ? '>' + (alarmslag(p).fra || 0) : standVed(p, 'active') === true ? 'active' : standVed(p, 'inactive') === true ? 'inactive' : null);
  /* ---- flagged, and nothing is wrong
     The flag of a controller is as good as the one who set it up. At one plant every pump that was told to run stood in alarm because it was
     told to, hundreds of points of them, and the two fans that had really failed were somewhere in between. Where a plant flags its commands for
     being on, its flags say nothing about anything else either, unless the words do. In other plants only what cannot be an alarm is let go:
     a light, a motion sensor, a time program, a heartbeat, and a part that is flagged for running.
     Nobody is told less for it. These are counted by themselves and shown by themselves. And a run signal that is gone while the start command
     stands is an alarm, whoever flags it. */
  const FARE = /brann|\bfire|r[øo]yk|smoke|n[øo]d(?!vend)|emerg|evaku|sprink|gass(?!kjel)|\bgas\b|lekk|leak|\bfrost|innbrudd|\bheis|reserve|standby|lense|\bsump|overfyl|t[øo]rrk(j[øo]r|ok)|vakt\b|guard|safety|jordfeil|nettfeil|str[øo]mbrudd|sikring|vern\b|sikkerhet|h[øo]y\s?trykk|lavt?\s?trykk|high press|low press|niv[åa]|level|overvann|overflow|manuell drift|bypass/;
  const DAGLIG = /\bhb\b|heart\s?beat|reboot|restart|\breset|\brem\b|tids?pro?g|time\s?(prog|sched|sw)|schedule|kalender|calendar|lokalt ur|_ur\b|\bur\b|\blys|utelys|dagslys|skumring|sol(f[øo]ler|sensor|m[åa]ler)|light(?!ning)|bevegelse|tilstede|motion|presence|occup|\bpir\b|forlenget|nattkj|nattsenk|night|frikj|free\s?cool|\bshed|sommer|vinter|summer|winter|helg|ferie|solskj|persienne|\bblind/;
  // The last word of the name, where that is all it is: «Sentral.Reset» in a fire panel is a reset, and no fire. Open and Running are as they are to be when they are on.
  const ALLTID = /^(reset|test|hb|reboot|rem|am|auto)$/, NAAR_PAA = /^((damper ?)?open|running)$/;
  const SOM_GAAR = /\b(operation|output|running|run|drift|enabled|i bruk|in use)\b/;
  const VANLIG = new WeakMap(), PAR = new WeakMap();
  // 0: it can be an alarm. 1: it cannot. 2: it cannot where the plant flags its commands. 3: it says that something runs. 4: both of the last two.
  function dagligSlag(p) {
    let h = VANLIG.get(p);
    if (!h || h.navn !== p.name || h.beskr !== p.description || h.fab !== p._fab) {
      let s = 0; const type = String(p.type || '');
      if (/^(binary|multi)/.test(type) && !p.mbus && !erAlarmpunkt(p)) {
        const x = tolkPunkt(p), ord = ` ${x.ord} ${kamel(String(p.name || ''))} ${kamel(String(p.description || ''))} `.toLowerCase();
        // The list of a chiller says which of its points are alarms. That a compressor runs is none, whatever it is flagged with.
        if (x.fast && (O.FABRIKK[p._fab] || {}).maskin) { VANLIG.set(p, h = {navn: p.name, beskr: p.description, fab: p._fab, s: 1}); return 1; }
        const siste = kamel(String(p.name || '').split(/[.\/]/).pop()).trim().toLowerCase();
        if (ALLTID.test(siste) || NAAR_PAA.test(siste)) s = ALLTID.test(siste) ? 1 : 4;
        else if (!FARE.test(ord) && !['filter', 'royk', 'frost', 'stengeventil', 'ekspansjon'].includes(x.art) && !SIKKERT.test(ord)) s = DAGLIG.test(ord) || ['lys', 'bevegelse', 'persienne'].includes(x.art) ? 1 : SOM_GAAR.test(ord) ? 3 : 2;
      }
      VANLIG.set(p, h = {navn: p.name, beskr: p.description, fab: p._fab, s});
    }
    return h.s;
  }
  /* Out of service, and nobody has taken it out. A Daikin has that flag on its own run hours, its starts and its settings from the day it is started,
     on every machine alike, and it stood as eight points to go and look at. On what it measures and does the flag is as serious as anywhere. */
  const uteFraFabrikk = (p) => { const F = p && p._fab && O.FABRIKK[p._fab]; if (!F || !F.maskin || !(p.status || []).includes('out-of-service')) return false; const f = fabrikknavn(p); return !!f && (['timer', 'starter', 'innstilling'].includes(f.rolle)); };
  // The start command and the run signal of one part, told of each other by whoever has put the part together.
  // `bevis` answers whether something else about the part shows that it runs all the same.
  const settPar = (start, drift, bevis) => { if (start && drift) { const h = {start, drift, bevis: bevis || (() => false)}; PAR.set(start, h); PAR.set(drift, h); } };
  const parStaar = (h) => paa(h.start) && meldtDrift(h.drift) === false && !h.bevis();
  // `sagt`: its own list of events says it is in alarm, whatever the flag says.
  function vanligFlagg(p, mistro, sagt) {
    if (!p || !(sagt || (p.status || []).includes('in-alarm'))) return false;
    const s = dagligSlag(p); if (!s) return false;
    const par = PAR.get(p); if (par && parStaar(par)) return false;
    return s === 1 || (s === 3 && paa(p)) || (s === 4 ? !!mistro && paa(p) : !!mistro);
  }
  /* The same for the server, which has the values and no words: null where a flag is an alarm, else [when, start, run signal, what that reads
     when it stands]. `when` 1 is always, 2 only while it reads active. */
  function stilleRegel(p, mistro) {
    const s = String(p.type || '').startsWith('binary') || String(p.type || '').startsWith('multi') ? dagligSlag(p) : 0, par = PAR.get(p);
    const naar = s === 1 || (mistro && (s === 2 || s === 3)) ? 1 : s === 3 || (mistro && s === 4) ? 2 : 0; if (!naar) return null;
    return par && !par.bevis() ? [naar, par.start.objid, par.drift.objid, meldtDrift({...par.drift, value: 'active'}) === false ? 'active' : 'inactive'] : [naar];
  }
  /* The plants that flag what is on. `enheter` is {ip, gruppe, pkt}, and the group is one builder's work: the same make on the same net. Three
     commands and at least half of those that are on: one pump of twenty that is flagged has been told to run and does not. */
  function flaggBok(enheter) {
    const bok = new Map(), leg = (k, paa1, flagg1) => { const h = bok.get(k) || {paa: 0, flagg: 0}; h.paa += paa1; h.flagg += flagg1; bok.set(k, h); };
    for (const e of enheter) {
      let n = 0, f = 0;
      for (const p of e.pkt) if (p.value === 'active' && (p.type === 'binary-output' || (p.type === 'binary-value' && tolkPunkt(p).rolle === 'start')) && !erAlarmpunkt(p)) { n++; if ((p.status || []).includes('in-alarm')) f++; }
      leg(`e|${e.ip}`, n, f); leg(`g|${e.gruppe}`, n, f);
    }
    const nok = (h) => !!h && h.flagg >= 3 && h.flagg / h.paa >= .5;
    return new Set(enheter.filter((e) => nok(bok.get(`e|${e.ip}`)) || nok(bok.get(`g|${e.gruppe}`))).map((e) => e.ip));
  }
  /* An alarm is called what the plant says in words. Where there are none, 320_01_JP02_Err is the pump JP02, and the fault in it. The whole
     tag stands in the title, and the system beside it: `hel` is for the places that have no room for that. */
  function alarmNavn(p, hel) {
    // The unit says which alarm it is by a number, and the number has words: they are the alarm.
    if (p.alarmkode && p.value > 0) return tilstander(p)[p.value - 1] || `Alarm ${p.value}`;
    const mf = p._fab ? maskinfeil(p) : []; if (mf.length) return mf.map((o) => o[T(0, 1)]).join('; ');
    const ff = p._fab ? fabrikknavn(p) : null; if (ff && ff.al) return ff.al[T(0, 1)] + (ff.nummer && p.value > 0 ? ` ${p.value}` : '');
    // A pressure that has reached one of its limits: the object is named after the limit, and the flag is on that one.
    const paGrensa = p._fab && (O.FABRIKK[p._fab] || {}).feilnavn && String(p.type).startsWith('analog') ? feilnavn(String(fnavn(p)).replace(O.FABRIKK[p._fab].uten, '')) : null; if (paGrensa) return paGrensa.al[T(0, 1)];
    const n = alarmordene(p, hel); return alarmslag(p).tall && p.value > 0 && /(nummer|number|kode|code|nr\.?)$/i.test(n) ? `${n} ${verdi(p)}` : n;
  }
  function alarmordene(p, hel) {
    const b = String(p.description || '').replace(/^SD[0-9A-Z]{2}\s+/, '').trim(), t = tolkNavn(p.name || '', p.description || ''), rom = t.rom || (!t.kode && p._rom) || '', par = PAR.get(p);
    // A start command, or a run signal, that is in alarm because the two do not agree: said as what it is.
    if (par && t.kode && parStaar(par)) return `${hel && t.sys ? t.sys + ' ' : ''}${t.kode} ${T('skal gå, og står', 'told to run, and stands')}`;
    // A factory-made unit says «Time For Service» in every country. NABE has its list of alarms, in the language of whoever reads it. That it is an alarm needs no saying here.
    if (p._fab && (p.sagt || p.modbus)) { const o = p.sagt ? p.sagt[T(0, 1)] : b; if (o) return o.replace(/, alarm$/i, ''); }
    // «Romtemperatur» is said by forty points. Which room it is, is in the tag.
    if (b) return rom && !b.toLowerCase().includes(rom.toLowerCase()) ? `${b}, ${rom}` : b;
    const h = String(t.hale || '').toLowerCase(), slag = /^((com)?feil|err|error|fault|(feil|alarm|fault|error)_?(kode|code))$/.test(h) ? T('feil', 'fault') : /^(al|alarm)$/.test(h) ? 'alarm' : '';
    if (t.kode && slag) return `${hel && t.sys ? t.sys + ' ' : ''}${t.kode} ${slag}${rom ? ', ' + rom : ''}`;
    // Said in words where the tag can be: «Temperatur rom B114», and not A_360_001_B114_RT07_PV. The tag stands beside it.
    const ord = typeof sagtOm === 'function' ? sagtOm(p) : sagt(tolkPunkt(p));
    return ord ? `${ord}${t.kode && !rom ? ', ' + t.kode : ''}` : p.name || p.objid;
  }
  /* ---- the point in words
     A_360_001_RT50 is the extract temperature, and half of the plants do not say so anywhere: the description is empty. What is read out of the
     name is enough to draw the plant by, so it is enough to say what the point is, and to find it by what it is called. `plass` is where the
     drawing has put the part. Without it the number says which side it is on, and no more than that is said. `sys` is the system of the
     device, for a tag that has none of its own. */
  const LUFT = ['vifte', 'gjenvinner', 'filter', 'spjeld', 'vav', 'royk', 'co2', 'fukt'], HAR_STED = ['temp', 'trykk', 'difftrykk', 'mengde', 'fukt', 'co2', 'vifte', 'spjeld', 'vav', 'filter', 'royk'];
  const SIDE = {luft: {4: 'tilluft', 5: 'avtrekk'}, vann: {4: 'tur', 5: 'retur'}};
  const medium = (x, sys) => { const s = String(x.sys || sys || ''); return /^36/.test(s) ? 'luft' : /^3[1257]/.test(s) ? 'vann' : LUFT.includes(x.art) ? 'luft' : ''; };
  const MAALERDEL = [[/^mv ?1\b|energ|kwh|mwh/, ['energi', 'energy']], [/^mv ?2\b|effekt|power|watt|^k?w\b/, ['effekt', 'power']], [/^mv ?3\b|volum/, ['volum', 'volume']], [/^mv ?4\b|flow|mengde/, ['vannmengde', 'flow']],
    [/^mv ?6\b|retur|return|temp ?r/, ['returtemperatur', 'return temperature']], [/^mv ?5\b|\btur|flow temp|temp ?f/, ['turtemperatur', 'flow temperature']], [/^mv ?7\b|diff|\bdt\b/, ['temperaturforskjell', 'temperature difference']], [/volt|spenning|^l ?\d ?[ln]/, ['spenning', 'voltage']], [/amp|str[oø]m|^a ?\d\b/, ['strøm', 'current']]];
  // Which of them it is, is told by what it is counted in. The word «energimåler» is in all of their names, and says nothing about it.
  const MAALERENHET = [[/^([kmg]?wh|gj|mj|kcal)$/, ['energi', 'energy']], [/^[km]?w$/, ['effekt', 'power']], [/^(m[³3]|l|dm[³3])\/(h|s|min|t)$/, ['vannmengde', 'flow']], [/^(m[³3]|l)$/, ['volum', 'volume']], [/^k?v$/, ['spenning', 'voltage']], [/^k?a$/, ['strøm', 'current']]];
  const maalerDel = (x) => slaa(MAALERENHET, String((x.p && x.p.unit_symbol) || x.enhet || '').toLowerCase().trim()) || slaa(MAALERDEL, x.ord.replace(/(energi|varme|kjøle|strøm|vann|el)?-?m[åa]a?ler|(energy|heat|power|electricity|water)? ?meter/g, ' ').trim());
  const VAKTER = ['lys', 'bevegelse', 'vindu', 'persienne', 'frost', 'royk'], MAALES = ['temp', 'trykk', 'difftrykk', 'mengde', 'fukt', 'co2', 'lux'];
  function sagt(x, plass = '', sys = '') {
    const K = O.KALT, i = T(0, 1); let art = x.art, rolle = x.rolle; if (x.p && x.p.sagt) return x.p.sagt[i]; if (x.fast && x.fast.si) return x.fast.si[i]; if (x.si) { const r = x.rom && !x.kode && x.si[0] !== 'Driftsstatus' ? (/\d/.test(x.rom) ? T('rom ', 'room ') + x.rom : x.rom.replace(/_/g, ' ')) : ''; return r ? `${x.si[i]}, ${r}` : x.si[i]; } if (!K[art] || !(x.kode || x.under || x.rom || x.fast)) return '';
    // «01-212 varme pådrag» is said in words already.
    if (!x.kode && !x.fast && x.p && (x.p.knx || /\s[a-zæøå]{4,}/i.test(x.p.name || ''))) return '';
    const maales = MAALES.includes(art);
    if (maales && ['annet', 'drift', 'start', 'vender', 'paadrag', 'manuell'].includes(rolle)) return '';
    // The water in and out of what heats a room is not what the room is like.
    if (x.rom && art === 'temp' && /^[A-Z]{2}[45]\d/.test(x.kode)) return '';
    const luft = medium(x, sys), nr = /^[45]$/.test(x.sted), st = maales && !x.rom && /^[A-Z]{2}6\d/.test(x.kode) ? 'rom' : x.sted === 'ute' ? 'ute' : plass || (nr ? (luft && HAR_STED.includes(art) ? SIDE[luft][x.sted] : '') : x.sted);
    let hvor = x.hvor && K[x.hvor] && x.hvor !== art ? x.hvor : '';
    if (art === 'varmebatteri' && /^(etter|for)varme$/.test(hvor)) { art = hvor; hvor = ''; }
    let n = K[art][i];
    if (art === 'mengde' && (x.rom || luft === 'luft' || x.fast)) n = T('luftmengde', 'air flow'); else if (art === 'mengde' && luft) n = T('vannmengde', 'water flow');
    if (art === 'filter' && hvor === 'gjenvinner') { n = rolle === 'pv' ? T('trykkfall', 'pressure drop') : T('trykkvakt', 'pressure guard'); if (rolle === 'alarm') rolle = 'pv'; }
    else if (art === 'filter') { if (rolle === 'pv') n = T('trykkfall filter', 'filter pressure drop'); else if (rolle === 'alarm') { n = T('filtervakt', 'filter guard'); rolle = 'pv'; } }
    // What is said about the part by the tail, where that is more than «feil».
    if (rolle === 'virkningsgrad') { art = 'gjenvinner'; n = K[art][i]; hvor = ''; } else if (rolle === 'alarm' && art !== 'frost' && /^frost/.test(x.ord)) { art = 'frost'; n = T('frostfare', 'frost warning'); }
    // A meter counts one thing and reads four: which of them it is.
    if (art === 'energimaaler' && ['pv', 'annet'].includes(rolle)) { const m = maalerDel(x); if (m) n = `${n}, ${m[i]}`; rolle = 'pv'; }
    if (VAKTER.includes(art) && ['pv', 'alarm', 'drift', 'start'].includes(rolle)) rolle = 'pv';
    if (['ventil', 'spjeld', 'vav', 'radiator', 'varmebatteri', 'kjolebatteri'].includes(art) && rolle === 'drift') rolle = 'pv';
    // The number alone does not tell the intake from the supply: it is on that side, and that is all. Far too hot for air, it is not even that.
    const vann = !plass && nr && luft === 'luft' && art === 'temp' && x.p && x.p.value > 35, bareSide = !plass && nr && luft === 'luft' && ['temp', 'spjeld', 'filter', 'difftrykk'].includes(art), S = vann ? null : O.KALT_STED[st];
    if (st === 'ettergjenvinner' || st === 'etter') n = T(`${n} etter gjenvinner`, `${n} after recovery`);
    else if (st === 'batteriretur' || (st === 'tur' && maales && hvor)) {
      // Where it is the reading that told it is the water, it is not known which of the two pipes it is on.
      const b = K[hvor || 'varmebatteri'], h = st === 'tur' ? T('tur', 'flow') : x.sted === 'batteriretur' ? T('retur', 'return') : T('vann', 'water'); n = i ? `${b[1]} ${h} ${n}` : `${h}${n} ${b[0]}`;
    }
    else if (S && !(st === 'rom' && x.rom) && HAR_STED.includes(art)) n = bareSide ? T(`${n} ${S[1]}sside`, `${S[2]} side ${n}`) : i ? `${S[2]} ${n}` : ['temp', 'trykk', 'vifte', 'spjeld'].includes(art) ? S[0] + n : `${n} ${S[1]}`;
    else if (hvor && !x.rom) n = i ? `${K[hvor][1]} ${n}` : `${n} ${K[hvor][0]}`;
    const rom = x.rom ? (/\d/.test(x.rom) ? T('rom ', 'room ') + x.rom : x.rom.replace(/_/g, ' ')) : '';
    const r = rolle === 'alarm' && maales ? 'alarm' : rolle === 'start' && ['spjeld', 'vav', 'ventil', 'stengeventil'].includes(art) ? T('styring', 'command') : (O.KALT_ROLLE[rolle] || [])[i] || '';
    const t = (i ? [rom, n, r] : [r, n, rom]).filter(Boolean).join(' ');
    return t[0].toUpperCase() + t.slice(1);
  }
  /* Every word it is found by, both languages, with the compound words Norwegian makes: extract and temperature are «avtrekkstemperatur». The same
     few hundred strings serve all the points of a plant. A word is looked for from its beginning: «tur» is the flow, and not the end of «temperatur». */
  const ORDMINNE = new Map(), KAN_SETTES = {temp: ['temperatur', 'føler', 'giver'], trykk: ['trykk'], difftrykk: ['trykk'], mengde: ['mengde'], vifte: ['vifte'], spjeld: ['spjeld'], vav: ['spjeld'], filter: ['filter'], fukt: ['fukt']};
  // The words the lists of the makers have for a point are searched in as well, in both languages.
  function sokeord(x, plass = '', sys = '') { const o = sokeordene(x, plass, sys), e = x.p && x.p.sagt; return e ? `${o || ' '}${e.join(' ').toLowerCase().replace(/[,.()]/g, '')} ` : o; }
  function sokeordene(x, plass = '', sys = '') {
    if (x.fast && x.fast.si) return ` ${x.fast.si.join(' ').toLowerCase().replace(/,/g, '')} `;
    if (x.si) return `${ordene(x, plass, sys) || ' '}${x.si.join(' ').toLowerCase().replace(/,/g, '')} `;
    return ordene(x, plass, sys);
  }
  function ordene(x, plass, sys) {
    const med = medium(x, sys), nr = /^[45]$/.test(x.sted);
    const steder = plass ? [plass] : nr ? (!HAR_STED.includes(x.art) ? [] : med ? [SIDE[med][x.sted]] : [SIDE.luft[x.sted], SIDE.vann[x.sted]]) : x.sted ? [x.sted] : [];
    if (x.rom && !steder.includes('rom')) steder.push('rom');
    const nk = [x.art, steder, x.rolle, x.hvor, x.spr ? 1 : '', med].join('|'); let o = ORDMINNE.get(nk); if (o) return o;
    const ut = new Set(), inn = (s) => String(s || '').toLowerCase().split(/\s+/).forEach((w) => w && ut.add(w));
    (O.KALT[x.art] || []).forEach(inn); (O.KALT[x.hvor] || []).forEach(inn); (O.KALT_ROLLE[x.rolle] || []).forEach(inn);
    if (x.art === 'mengde') inn(med === 'vann' ? 'vannmengde' : med ? 'luftmengde' : 'luftmengde vannmengde');
    if (x.art === 'ventil') inn(/varme/.test(x.hvor) ? 'varmeventil' : x.hvor === 'kjolebatteri' ? 'kjøleventil' : '');
    if (x.spr) inn('sprinkler brann fire');
    for (const st of steder) {
      if (st === 'ettergjenvinner' || st === 'etter') { inn('etter gjenvinner after recovery'); continue; }
      if (st === 'batteriretur') { inn('vann vanntemperatur retur water return'); continue; }
      const S = O.KALT_STED[st]; if (!S) continue;
      S.slice(1).forEach(inn); if (st === 'inntak' && x.art === 'temp') inn('utetemperatur');
      for (const w of `${S[1]} ${S[3]}`.split(' ').filter(Boolean)) for (const s of KAN_SETTES[x.art] || []) { inn(w + s); if (/(luft|trekk|kast|tak)$/.test(w)) inn(w + 's' + s); }
    }
    ORDMINNE.set(nk, o = ut.size ? ` ${[...ut].join(' ')} ` : ''); return o;
  }

  /* Does it run? Where the plant sends back that it does, that is the answer. A start command is what it has been asked to do: three pumps
     that stood in fault were told of as «3 of 3 running». What the two states are called has the last word on which way round it goes. */
  // «PumpOffRequest», «Vifte går», «NotRunning» and «Från»: the word can have what it is about in front of it. \b knows nothing of æ, ø and å, so the end is looked for by itself.
  const STAAR_ORD = /^(\S+ )?(av|off|från|avslått|stopp?(et|ped)?|stannat|står|ikke|ej|ingen|nei|nej|no|not|inaktiv|inactive|idle|false|disabled?)(?![\wæøå])/i;
  const GAAR_ORD = /^((\S+ )?(på|on|till|påslått|drift|går|run|running|start(et|ed)?|ja|yes|aktiv|active|true|enabled?)|flow|strømning)(?![\wæøå])/i;
  /* The words for on and off stand the wrong way round: inactive is called «På». A contact that is measured can be closed while nothing is
     wrong, and is called so on purpose. On what the controller itself switches it is a slip, and there the signal is what counts. Except
     where the point is there to stop something: a fire stop that is active is «Stopp», and says so. */
  const ORD_PAA = /^(p[åa]|on|start(et|ed)?|drift|går|run(ning)?|aktiv|active|ja|yes|1|true)$/i, ORD_AV = /^(av|off|stopp?(et|ped)?|står|inaktiv|inactive|nei|no|0|false)$/i;
  const STOPPER = /stopp|stop|sperr|blokker|forrigl|inhib|disab|n[øo]d|emerg|brann|fire|utkobl|frakobl|interlock/i;
  const snudd = (p) => !!p && /^binary-(output|value)$/.test(p.type || '') && !STOPPER.test(`${p.name || ''} ${p.description || ''}`) && Array.isArray(p.state_text) && p.state_text.length === 2 && ORD_PAA.test(String(p.state_text[0] ?? '').trim()) && ORD_AV.test(String(p.state_text[1] ?? '').trim());
  function meldtDrift(p) {
    if (!p || p.unread || p.value === null || p.value === undefined) return null; if (statuspunkt(p)) return (driftsstatus(p) || {gaar: null}).gaar; if (snudd(p)) return paa(p);
    const t = tilstander(p), i = p.value === 'active' ? 1 : p.value === 'inactive' ? 0 : typeof p.value === 'number' && String(p.type).startsWith('multi') ? p.value - 1 : -1, ord = i >= 0 ? kamel(t[i] || '').trim() : '';
    return STAAR_ORD.test(ord) ? false : GAAR_ORD.test(ord) ? true : paa(p);
  }

  /* ---------------------------------------------------------- a room
     It is its temperature, its setpoint, what the valve and the damper are told, and its air. Its points are put in one at a time
     (iRommet), and when all of them are there it is settled which of the setpoints that is its own (romFerdig). */
  const nyttRom = (x) => ({rom: x.rom, sys: x.sys, n: 0, alle: []});
  function iRommet(r, p, x) {
    const hale = (x.kode ? tolkNavn(p.name).hale : x.ord || '').toLowerCase();
    r.n++;
    if (/avvik|diff|deviation/i.test(p.name)) return;             // a calculated difference, not a reading
    r.alle.push(p);
    // RT401 and RT501 are the water in and out of what cools or heats the room. The room itself is RT6xx.
    if (x.art === 'temp' && x.rolle === 'pv') { if (!/^[A-Z]{2}[459]\d/.test(x.kode)) r.temp = r.temp || p; }
    // The one that is used now goes before the one it is worked out from, and what the occupant has turned it by is no setpoint.
    else if (x.art === 'temp' && x.rolle === 'sp') {
      // Nor is what the air or the water that goes to the room is to have: «Aktuelt settpunkt tur», 14 degrees, made a room of 21 the hottest in the building.
      if (/adj|offset|forskyv|juster/.test(hale) || /\b(tur|retur|tilluft\w*|innblås\w*|supply|flow)\b/i.test(x.beskr)) return;
      (r.spAlle = r.spAlle || []).push({p, kode: x.kode, arb: /spk|akt|arb|wsp/.test(hale)});
    }
    else if (x.rolle === 'vender' && ['', 'ventil', 'radiator', 'spjeld', 'vav', 'varmebatteri', 'kjolebatteri', 'varmekabel'].includes(x.art)) (r.vendere = r.vendere || []).push(p);
    // A damper with nothing but its end switches: it is open or shut, and nobody knows how far.
    else if (x.rolle === 'drift' && (x.art === 'spjeld' || x.art === 'vav') && spjeldStaar(p) !== null) (r.spjeld = r.spjeld || []).push(p);
    else if (x.art === 'co2' && x.rolle === 'pv') r.co2 = r.co2 || p;
    else if (x.art === 'co2' && x.rolle === 'sp') r.co2Sp = r.co2Sp || p;
    else if (x.rolle === 'paadrag' && (x.art === 'ventil' || x.art === 'radiator')) r.varme = r.varme || p;
    else if (x.rolle === 'paadrag' && (x.art === 'spjeld' || x.art === 'vav')) r.luft = r.luft || p;
    else if (x.art === 'bevegelse' && x.rolle !== 'innstilling' && x.rolle !== 'alarm') { r.bevegelse = r.bevegelse || p; (r.beveg = r.beveg || []).push(p); }
    else if (x.art === 'persienne') r.persienne = r.persienne || p;
    else if (x.art === 'vindu' && !['innstilling', 'alarm', 'annet'].includes(x.rolle)) (r.vindu = r.vindu || []).push(p);
    else if (x.rolle === 'paadrag' && x.art === 'kjolebatteri') r.kjol = r.kjol || p;
    else if (x.art === 'lys' && ['pv', 'paadrag', 'drift', 'start'].includes(x.rolle)) { r.lys = r.lys || p; (r.lysene = r.lysene || []).push(p); }
    else if (x.art === 'mengde' && x.rolle === 'pv') { r.mengde = r.mengde || p; (r.mengder = r.mengder || []).push(p); }
    else if (x.art === 'lux' && x.rolle === 'pv') r.lux = r.lux || p;
    else if (x.art === 'lux' && x.rolle === 'sp') r.luxSp = r.luxSp || p;
  }
  const spjeldStaar = (p) => { const o = verdi(p).trim(); return /^([åa]pe?n|[åa]pnet|open)/i.test(o) ? true : /^(stengt|lukket|closed|shut)/i.test(o) ? false : null; };
  /* Where the dampers of a room stand, in a word when they agree, and side by side when they do not: the supply open and the extract shut
     is what somebody has to look at. */
  function romSpjeld(r) {
    if (!r.spjeld) return null;
    const ord = (a) => (a ? T('åpent', 'open') : T('stengt', 'shut')), side = {tilluft: T('tilluft', 'supply'), avtrekk: T('avtrekk', 'extract')}, l = r.spjeld.map((p) => [tolkPunkt(p).sted, spjeldStaar(p)]).filter(([, a]) => a !== null);
    if (!l.length) return null;
    const like = l.every(([, a]) => a === l[0][1]);
    return {apent: like ? l[0][1] : null, deler: like ? [] : [...new Set(l.map(([s, a]) => `${side[s] || T('spjeld', 'damper')} ${ord(a)}`))], tekst: like ? ord(l[0][1]) : [...new Set(l.map(([s, a]) => `${side[s] || T('spjeld', 'damper')} ${ord(a)}`))].join(', ')};
  }
  /* The air to a room, in cubic metres an hour whatever the controller counts in. Three dampers that let air into one room give it what the
     three let in together, and the extract is only spoken of where nobody measures the supply. A KNX group has no unit of its own: it stands in
     the name, «VAV målt luftmengde m3/s Tilluft», and 0.045 of those are 162 in an hour, not nought. */
  const FRA_ROMMET = /fraluft|avtrekk|avkast|extract|exhaust/i;
  function romMengde(r) {
    const til = new Map(), fra = new Map();
    for (const p of r.mengder || []) {
      if (typeof p.value !== 'number') continue;
      const x = tolkPunkt(p), u = String(p.units || p.unit || p.unit_symbol || p.name || '').toLowerCase(), v = /meters?-per-second|m[3³]\/s/.test(u) ? p.value * 3600 : /liters?-per-second|\bl\/s/.test(u) ? p.value * 3.6 : p.value;
      const side = FRA_ROMMET.test(`${p.name} ${p.description || ''}`) || /^(S[QKV]|R[FQ])5/.test(x.kode) ? fra : til, n = x.kode || p.name; if (!side.has(n)) side.set(n, v);
    }
    const l = [...(til.size ? til : fra).values()];
    return l.length ? l.reduce((a, b) => a + b, 0) : null;
  }
  // Whether a window stands open. Only the words can tell: half of the contacts are closed when the window is.
  const APENT = /^([åa]pe?n|[åa]pnet|open)/i, IGJEN = /^(lukket|stengt|igjen|closed|shut)/i;
  const romVindu = (r) => { const l = (r.vindu || []).map((p) => { const o = verdi(p).trim(); return APENT.test(o) ? true : IGJEN.test(o) ? false : null; }); return l.includes(true) ? true : l.length && !l.includes(null) ? false : null; };
  /* Whether anybody is there, and null where it cannot be told. Half of the motion sensors are contacts that are closed while nothing
     moves, so it is said only where the two states are called something that settles it, or are called nothing. In a building with
     nobody in it eight sensors of nine stood at «Puls», all day. */
  const INGEN = /^(av|off|nei|no|false|0|normal|idle|clear|tomt?|ledig|vacant|absent)\b|^(inaktiv|inactive|deaktiv|frav|unocc|passiv)|\b(ikke|ingen|not)\b/i;
  const NOEN = /^(p[åa]|on|ja|yes|true|1)$|^(aktiv|activ|bevegelse|motion|tilst|n[æa]rv|noen|person|occup|i bruk|in use|opptatt|detekt|detect|present|presence|registrert)/i;
  const ordet = (t) => (INGEN.test(t) ? false : NOEN.test(t) ? true : null);
  function folkVed(p) {
    if (typeof p.value !== 'string' || !Array.isArray(p.state_text) || p.state_text.length < 2 || String(p.type).startsWith('multi')) return paa(p);
    const [av, i] = p.state_text.map((t) => String(t ?? '').trim());
    if (!av && !i) return paa(p);
    const a = ordet(av), b = ordet(i);
    return a === null || b === null || a === b ? null : (p.value === 'active') === b;
  }
  const romFolk = (r) => { const l = (r.beveg || []).map(folkVed); return l.includes(true) ? true : l.length && !l.includes(null) ? false : null; };

  // The setpoint of the sensor itself before that of another, and the one that is used now before the one that is set. Exactly nothing is not in use.
  function romFerdig(r) {
    if (!r.spAlle) return r;
    const kode = r.temp ? tolkNavn(r.temp.name).kode : '', rang = (q) => (q.kode && q.kode === kode ? 4 : 0) + (q.arb ? 2 : 1) - (q.p.value === 0 ? 8 : 0);
    r.tempSp = r.spAlle.sort((a, b) => rang(b) - rang(a))[0].p; delete r.spAlle;
    return r;
  }

  /* What the room is called, where there is more to it than its number. «Romtemperatur resepsjon» says it in so many words. The light in 01-105
     is called «Kantine», and the temperature beside it says only 01-105: what one of them is called they all are. A word is taken for a name
     when it is what rooms are called. */
  const ROMSLAG = /^(kantine|korridor|gang|garderobe|garasje|dusj|toaletter?|h?wc|hcwc|bad|lager|lageret|bibliotek|auditorium|aula|resepsjon|vestibyle|foaj[eé]|atrium|trapp|vindfang|sluse|kjøkken|verksted|laboratorium|undervisning|arkiv|kopi|print|renhold|bøttekott|kino|butikk|kiosk|kaf[eé]|kaffebar|restaurant|bar|lounge|kapell|terrasse|loft|kjeller|scene|studio|resepsjonen|administrasjon|rektor|inspektør|vaktmester|rådgiver|helse|helsesykepleier|barnehage|skolestue|stue|soverom|entr[eé]|hybel|suite|møte|spisesal|[a-zæøå]{2,}(rom|rommet|sal|salen|hall|hallen|areal|stue|bod|kontor|lab|verksted|kjøkken|lager|gang|landskap)|canteen|corridor|lobby|reception|kitchen|office|library|storage|classroom|bathroom|toilet|stairs|staircase|workshop|laborator(y|ies)|meeting)$/i;
  const EI_ROMNAVN = /^(romtemp\w*|rom|signal\w*|universal|global|total\w*|internal|external|normal)$/i;
  const KALTNAVN = new WeakMap();                 // the points of a room do not change, and all of them are read to find its name
  function romKalt(r) {
    if (!r.alle) return romKaltNytt(r);
    const h = KALTNAVN.get(r.alle); if (h && h[0] === r.alle.length) return h[1];
    const navn = romKaltNytt(r); KALTNAVN.set(r.alle, [r.alle.length, navn]); return navn;
  }
  function romKaltNytt(r) {
    const b = String((r.temp || {}).description || '').replace(/^SD\w{2}\s+/, '').replace(/^(rom)?temp(eratur)?(føler)?\.?\s*|^room\s+temperature\s*/i, '').replace(new RegExp(`^(i |rom |room )*${String(r.rom).replace(/[^A-Za-z0-9]/g, '\\$&')}\\b[\\s,.-]*`, 'i'), '').trim();
    if (b && b.length < 40 && !/^(rom|room)?\s*$/i.test(b)) return b;
    const m = new Map(); for (const p of r.alle || []) for (const w of new Set(`${p.name || ''} ${p.description || ''}`.match(/(?<=^|[\s,/])[A-Za-zÆØÅæøåÉé]{2,}(?=$|[\s,/])/g) || [])) if (ROMSLAG.test(w) && !EI_ROMNAVN.test(w)) { const k = w.toLowerCase(), h = m.get(k) || [w, 0]; h[1]++; m.set(k, h); }
    if (!m.size) return '';
    const l = [...m.values()], maks = Math.max(...l.map((x) => x[1])), t = l.filter((x) => x[1] >= maks * .6).slice(0, 2).map((x) => x[0]).filter((w) => w.toLowerCase() !== String(r.rom).toLowerCase()).join(' ');
    return t && t[0].toUpperCase() + t.slice(1);
  }

  // The house a room is in. 01-212 is house 1, and so is 563.1-212, the other way of writing the same. 07-212 is another room, in house 7.
  const husAv = (sys) => (/^Bygg 0*(\w+)$/.exec(sys || '') || /^56\d\.0?([1-9]\d?)$/.exec(sys || '') || ['', ''])[1];

  /* What it reads in degrees and what it is to have, and whether that is too much (1) or too little (-1). A «temperature» outside what a
     room can have is another point that has got the number of the room, and exactly 0.0 is a sensor that is not connected. */
  function romTall(r) {
    const tall = (p) => (p && typeof p.value === 'number' ? p.value : null), t0 = tall(r.temp), s0 = tall(r.tempSp);
    const t = t0 === null || t0 === 0 || t0 < -10 || t0 > 60 ? null : t0, sp = s0 !== null && s0 > 5 && s0 < 40 ? s0 : null;
    return {t, sp, avvik: romAvvik(t, sp)};
  }
  const romAvvik = (t, sp) => (t === null ? 0 : sp !== null ? (t - sp >= 1.5 ? 1 : sp - t >= 1.5 ? -1 : 0) : t > 25 ? 1 : t < 19 ? -1 : 0);

  /* Since when, with no more said than what is known. `etter` is the last look at which it was not so: with a long gap between the two
     it came some time after that, and nobody knows when. */
  function klokka(ms) {
    const s = T('nb-NO', 'en-GB'), d = new Date(ms), n = new Date(), kl = d.toLocaleTimeString(s, {hour: '2-digit', minute: '2-digit'});
    return d.toDateString() === n.toDateString() ? kl : `${d.toLocaleDateString(s, {day: 'numeric', month: 'short', ...(n - d > 300 * 864e5 ? {year: 'numeric'} : {})})} ${kl}`;
  }
  const sidenTekst = (siden, etter) => (!siden ? '' : etter && siden - etter > 150000 ? `${T('etter', 'after')} ${klokka(etter)}` : `${T('siden', 'since')} ${klokka(siden)}`);

  window.nabeTolk = {snudd, driftsstatus, statuspunkt, systemstatus, andel, plassIListe, sumTrinn, bareSum, slaa, kamel, statens, MAALT, utenNett, maskinfeil, feilliste, feiltall, kodeOrd, tallOrd, fabrikk, fabrikkSlag, fabrikknavn, tolkNavn, tolkPunkt, TOM_TILSTAND, tilstander, paa, des, datoOrd, ordVerdi, grunntype, verdi, kanalOrd, varSist, feilOrd, klemmeNavn, venderSier, haandPunkt, erAlarmpunkt, alarmstand, staarIAlarm, alarmVed, dagligSlag, settPar, vanligFlagg, uteFraFabrikk, stilleRegel, flaggBok, alarmNavn, fabrikkAv, sagt, sokeord, meldtDrift, nyttRom, iRommet, romFerdig, romKalt, husAv, romTall, romAvvik, romSpjeld, romMengde, romVindu, folkVed, romFolk, naboer, klokka, sidenTekst};
})();
// Asked for by name all over the program.
const {tilstander, TOM_TILSTAND} = window.nabeTolk;
