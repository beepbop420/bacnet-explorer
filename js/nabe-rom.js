/* NABE - rooms: which room a point belongs to, and which floor and wing the room is on.

   No two plants number their rooms alike. 01-14 is floor 1, room 14. A109 is wing A, floor 1. U1-11 lies under the ground, and so
   does 01.05 in a building that calls its floors 10, 20 and 30. One room says nothing about which of these it is; all of them
   together do. So a name is first taken apart as it stands, and the floors are decided when the whole building has been read.

   The code of the part follows TFM, the way Norwegian plants are marked: +where=system-part. In a room that is RT6xx for the
   temperature, RB for a motion sensor, RY and RQ for the air, SQ and SK for the dampers, LR and SB for the heating.

   Pure functions. The interpreter (nabe-skjema.js) asks `finn` for one point, the building (nabe-bygget.js) asks `plasser` for them all. */
'use strict';

(function rom() {
  const DEL = '(?:S[QKVX]|R[TYBQHM]|TR|LR|LS|LX|SB|SC|SA|UR|QH)\\d{3}(?!\\d)';
  // "Rom 01-14", "Korridor C202", "rom 110", "Rom +D132C", "Rom U1-11", "Rom 10-53.1"
  const ORD = /\b(?:rom|romtemp(?:eratur)?\.?|romf[øo]ler|romtermostat|romregulator|room|korridor|kontor|klasserom|m[øo]e?terom|grupperom|undervisningsrom|arbeidsrom|gang|hall|lager|garderobe|toalett|wc|sone|zone|resepsjon|kantine|kj[øo]kken|kj[øo]lerom|teknisk rom)\s+\+?((?:[A-ZÆØÅ]{1,2}[-.]?)?\d{1,4}[A-Z]?(?:[-._]\d{1,4}(?:\.\d{1,2})?[a-z]?)?)(?![\d/])(?:\s*(?:til|og|-|–|&)\s*(\d{1,3}))?(?:\s+(vest|(?:o|ø)e?st|nord|s(?:ø|oe)r|midt|h(?:ø|oe)yre|venstre))?/i;
  const ROMDEL = new RegExp(`(?<![A-Za-z0-9])${DEL}`);
  const FORST = new RegExp(`^(?:s?Rom[._])?([UKPM]?\\d{1,2}[UM]?)[._-](\\d{1,3}(?:\\.\\d(?!\\d))?[a-z]?)(?=[._])(?=.*(?<![A-Za-z0-9])${DEL})`);
  // The same with a block in front of it, and the side of the building or the rest of the zone behind: sRom_201.Rom_02_11_SQ402, Rom_02_31_til_38_SQ501.
  const INNI = /(?:^|[._])s?Rom_([UKPM]?\d{1,2}[UM]?)_(\d{1,3}[a-z]?)(?:_(vest|midt|oest|øst|nord|soer|sør|hoeyre|høyre|venstre))?(?=[._])/;
  /* A PLC with a block for each room, named by the bus line, the address on it and the room: «Sone_2.M2_107_563214.RT_WSP» is room 214.
     563 is the room control in TFM, and M2_107 is only where the unit sits. The dampers of the same room have an address of their own
     and belong with it. A figure is lost now and then, 56311 between 563310 and 563312: the last three are the room all the same. */
  const BLOKK = /(?<![A-Za-z0-9])(?:[A-Z]{1,3}\d{1,2}[_-]\d{1,3}[_-])(56\d)(\d{2,4}|\dXX)\.(?=[A-Za-z])/;
  // A tag has no room for an ø. The room is on the south side all the same.
  const SIDE = {oest: 'øst', ost: 'øst', soer: 'sør', sor: 'sør', hoeyre: 'høyre', hoyre: 'høyre'}, side = (t) => SIDE[String(t).toLowerCase()] || String(t).toLowerCase();
  const pen = (t) => String(t).toUpperCase().replace(/^([^\-._]*)[._]/, '$1-');

  /* {rom, sys, kode, hale} for a point that belongs to a room by one of the ways the older rules do not know. */
  function finn(navn, beskr) {
    const n = String(navn || ''), b = String(beskr || '');
    let rom = '', uten = '', m;
    if ((m = BLOKK.exec(n))) {
      const h = n.slice(m.index + m[0].length), k = /^([A-Z]{2})(\d{0,3}(?:xx)?)(?=_|$)_?(.*)$/.exec(h);
      return {rom: m[2].length > 3 ? m[2] : (m[1] + m[2]).slice(-3), sys: m[1], kode: k ? k[1] + k[2] : '', bokstav: k ? k[1] : '', nr: k ? k[2].replace('xx', '01') : '', hale: k ? k[3] : h, under: ''};
    }
    const del = ROMDEL.exec(n), iOrd = ORD.exec(b);
    // TFM in the description says the system: "+01.14=360.003-SQ402 Rom 01-14 ..."
    const tfm = /\+([^=\s]{1,12})=(\d{3}[.\d]{2,6})-([A-Z]{2}\d{2,4})/.exec(b);
    if ((m = FORST.exec(n))) rom = iOrd && /\d[-._]\d/.test(iOrd[1]) ? iOrd[1] + (iOrd[3] ? ' ' + iOrd[3].toLowerCase() : '') : `${m[1]}-${m[2]}`;
    else if ((m = /(?<![A-Za-z0-9])(S[QKV]\d{3})[._](U?\d{1,2})[_.](\d{2,3}[a-z]?)(?=[._]|$)/.exec(n))) rom = `${m[2]}-${m[3]}`;      // pMpBus.SQ401.01_03.SpjldPos
    else if ((m = /(?<![A-Za-z0-9])(?:gren|r)(\d{2})[._](\d{2,3})(?!\d)/.exec(n))) rom = `${m[1]}-${m[2]}`;                             // pLysStyring.r02.96.Padrag
    else if (iOrd && (del || /^s?Rom[._]/.test(n) || /(^|[._ ])(RT|temp|CO2|PIR|VAV)\b/i.test(n))) rom = iOrd[1] + (iOrd[3] ? ' ' + iOrd[3].toLowerCase() : '');
    else if ((m = /(?:^|[._])R(\d{3}[a-zA-Z]?)[._](RT|SB|SQ|SK|RB|RY|LR|SP|CO2)(?![a-z])/.exec(n))) { rom = m[1]; uten = m[2]; }                  // 320.003.R116.SB.AU
    else if (del && (m = /(?:^|[._])Plan (?:[UK]|U?\d{1,2})\.(\d{2,4}[A-Za-z]?|\dXX)\.(?=-?[A-Z]{2}\d)/.exec(n))) rom = m[1];                              // …OU001.Plan 1.103.RT601: the folders of a station
    else if (del && (m = INNI.exec(n))) rom = `${m[1]}-${m[2]}${m[3] ? ' ' + m[3].toLowerCase() : ''}`;
    if (!rom) return null;
    // SQ401 and SQ401_2 are two dampers in the same room. A room number behind the code is not such a figure: SQ403_10_23.
    const to = del ? /^_\d{1,2}(?=[._](?!\d))/.exec(n.slice(del.index + del[0].length)) : null, kode = del ? del[0] + (to ? to[0] : '') : '';
    let hale = del ? n.slice(del.index + del[0].length) : n.slice(n.lastIndexOf('.') + 1);
    hale = hale.replace(/^[\s_.\-/]*(?:\d{1,3}(?:[_.]\d{1,3})?(?=[._]))?[\s_.\-/]*/, '').trim();
    const sys = tfm ? tfm[2] : (/(?<![0-9])((?:3[1-9]\d|56\d)\.\d{2,3})(?![0-9])/.exec(n) || [])[1] || '';
    return {rom: pen(rom.replace(/^([A-ZÆØÅ]{1,2})[-.](?=\d{3})/i, '$1')).replace(/ (VEST|ØST|OEST|OST|NORD|SØR|SOER|SOR|MIDT|HØYRE|HOEYRE|HOYRE|VENSTRE)$/, (x, s) => ` ${side(s)}`), sys, kode, bokstav: kode.slice(0, 2) || (uten.length === 2 && uten !== 'SP' ? uten : ''), nr: del ? del[0].slice(2) : '', hale, under: ''};
  }

  /* A room by its letters alone. The parts of it have no number either: pRom.B114.RT_SP_AKT, s36042.Kantine.Vav, 412.-Vindu, ROM214.SP.
     It is the tail that gives it away: nothing else in a building has a day setpoint, a radiator valve and a motion sensor under one name.
     What is before the tail is the room, unless it is a part of a plant (VB.SB_AU is a coil and Varmekurs.SB_AU is a circuit). */
  const ROMHALE = /^(rt|ry|rb|co2|lux|varm|kjol|kj[øo]l|vav|vindu|kort|sq_gn|sb_(au|ao|varm|auto|manuell)|ka_vav|lys[._](am|bo)|(rt_)?sp_(dag|natt|kf|sb|na|akt|co2|hyst)|ry_sp|rt_filtrert)$/i;
  const IKKENAVN = /^(system|optimiser\w*|utekomp\w*|\w*(vgv|vb|kb)|hoved\w*|\w*kurs\w*|\w*stokk\w*|rad_\w*|\w*(til|av)luft\w*|avtrekk\w*|inntak\w*|tank\w*|bereder\w*|sch_\w*|g_\w*|sp_\w*|g|ant|vav\d+|[a-z]{2}(\d{2,4}(_\w+)?|x+)|data|points|status)$/i;
  function bokstavrom(n, harSys) {
    let m = /(?:^|[._])ROM[_ ]?(\d{2,4}[A-Za-z]?)[._](.+)$/.exec(n); if (m) return {rom: m[1], hale: m[2]};
    if ((m = /(?:^|[._])(\d{3,4}[A-Za-z]?)\.-([A-Za-zÆØÅæøå][\wÆØÅæøå]*)$/.exec(n))) return {rom: m[1], hale: m[2]};              // 412.-SQ_Gn
    if ((m = /^(\d{3,4})_room_(\w+)$/i.exec(n))) return {rom: m[1], hale: 'room_' + m[2].toLowerCase()};                            // what the booking system says of a hotel room
    if ((m = /(?:^|[._])p?Rom[._]([A-Za-zÆØÅæøå][\wÆØÅæøå]*?)(?:\.ROM)?\.([\wÆØÅæøå.]+)$/.exec(n)) && ROMHALE.test(m[2]) && !IKKENAVN.test(m[1])) return {rom: m[1].replace(/_/g, ' '), hale: m[2]};
    if (harSys && (m = /^[\s._\-]*([A-Za-zÆØÅæøå][\wÆØÅæøå]*)\.([\wÆØÅæøå.]+)$/.exec(harSys)) && ROMHALE.test(m[2]) && !IKKENAVN.test(m[1])) return {rom: m[1].replace(/_/g, ' '), hale: m[2]};
    return null;
  }

  /* Where the tag says nothing the words may: «Bevegelsesensor Rom B214/B215», on a point named AB_36_01_7KX3 _D1. It is taken at its word
     when what it is about is something a room has, and there is no code of a part in the name to go by. The water to a floor and the air to
     a fan are not the room, whatever room they are said to be in. */
  const NR = '(?:[A-ZÆØÅ]{0,2}\\d{3,4}[A-Z]?|[UKPM]?\\d{1,2}[-.]\\d{2,3}[a-z]?)', ROMORD = new RegExp(`\\b(?:rom|room)\\s+\\+?(${NR}(?:\\s?/\\s?${NR})*)(?![\\w/])`, 'i');
  const ROMTING = /bevegelse|tilstede|n[æa]rv[æa]r|motion|presence|occupancy|spjeld|damper|\bvav\b|temp|co2|luftkval|\blys|light|radiator|ventil(?!asjon)|valve|persienne|solskj|blind/i, IKKEROM = /brann|\bfire|r[øo]yk|smoke|\b(re)?tur(temp|vann|\b)|\b(tilluft|avtrekk)s?temp|flow temp|return temp/i, HAR_KODE = /(?<![A-Za-z0-9])[A-Z]{2}\d{2,4}(?![0-9])/;
  /* On KNX, and on many a room controller, the words are the name itself: «Rom 101 Temperatur», «Kontor 214 lys 2», «Room 7 Setpoint». */
  const NAVNORD = new RegExp(`^(?:\\d{1,2}\\.?\\s*(?:etg|etasje|floor|plan)\\w*\\.?\\s+)?(?:[^\\d]{0,30}[\\s,.:/-])?(?:rom|room|kontor|office|klasserom|classroom|m[øo]e?terom|meeting room|grupperom|arbeidsrom|undervisningsrom|korridor|corridor|garderobe|soverom|bedroom|sone|zone)[\\s.]+(?:nr\\.?\\s*)?\\+?(${NR}|\\d{1,2}[a-z]?)(?=[\\s,:_-]+\\D)[\\s,:_-]+(.+)$`, 'i');
  const NAVNTING = /sett?.?punkt|set.?point|[øo]nsket|fukt|humid|modus|\bmode\b|scene|dimm|gardin|vindu|window|\bpir\b|\bsp\b|varme|heat|kj[øo]l|cool/i, IKKENAVNET = /supply|discharge|innbl[åa]s|tilluft|avtrekk|extract|exhaust|vann|water|m[åa]ler|meter|energi|kwh/i;
  function iOrd(navn, beskr) {
    const n = String(navn || ''), b = String(beskr || ''); if (HAR_KODE.test(n)) return '';
    const m = ROMORD.exec(b); if (m && ROMTING.test(b) && !IKKEROM.test(b)) return pen(m[1].replace(/\s/g, ''));
    const v = / /.test(n) && NAVNORD.exec(n); return v && (ROMTING.test(v[2]) || NAVNTING.test(v[2])) && !IKKEROM.test(v[2]) && !IKKENAVNET.test(v[2]) ? pen(v[1]) : '';
  }

  /* One name taken apart, without deciding what it means: {hus, etg: the floor as it is written, nr, sikker}. */
  function del(navn, hus0) {
    const n = String(navn).split('/')[0].trim().toUpperCase().replace(/^ROM\s+/, '');
    let m;
    const ut = (hus, etg, nr, slag) => ({hus: hus0 || hus, etg, nr, slag});
    if ((m = /^([A-TV-ZÆØÅ]?)[-. ]?(\d{0,2})([UKP])[-._ ]?(\d{2,3})/.exec(n)) && (m[2] || m[1] !== '')) return ut(m[1], m[3] + (m[2] || '1'), m[4], 'under');         // 1U-05, AU12
    if ((m = /^([UKP])(\d{1,2})[-._](\d{1,3})/.exec(n))) return ut('', m[1] + +m[2], m[3], 'under');                                                                       // U1-11
    if ((m = /^([UKP])(\d)(\d{2})(?!\d)/.exec(n))) return ut('', m[1] + (+m[2] || 1), m[3], 'under?');                                                                    // U109: U1, or a wing named U
    if ((m = /^([UKP])[-._ ]?(\d{1,2})(?!\d)/.exec(n))) return ut('', m[1] + '1', m[2], 'under?');
    if ((m = /^(?:M(\d)|(\d{1,2})M)[-._]?(\d{2,3})/.exec(n))) return ut('', (m[1] || m[2]) + 'M', m[3], 'mellom');                                                         // 1M-04, a mezzanine
    if ((m = /^[-−](\d{1,2})[-._](\d{1,3})/.exec(n))) return ut('', 'U' + +m[1], m[2], 'under');
    if ((m = /^(\d{1,2})[-._](\d{1,2})(?!\d)/.exec(n))) return ut('', m[1], m[2], 'to');                                                                                 // 01-14
    if ((m = /^(\d{1,2})[-._](\d{3,4})(?!\d)/.exec(n))) return {...ut(m[1], m[2].slice(0, -2), m[2].slice(-2), 'delt'), forst: m[1]};                                       // 2.214: floor 2, or house 2
    if ((m = /^([A-ZÆØÅ]{1,3})[-._ ]?(\d{3})(?!\d)/.exec(n))) return ut(m[1], m[2][0], m[2].slice(1), 'fløy');                                                              // A109
    if ((m = /^([A-ZÆØÅ]{0,3})[-._ ]?(\d{4})(?!\d)/.exec(n))) return {...ut(m[1], m[2][0], m[2].slice(1), 'fire'), to: m[2].slice(0, 2)};                                  // 3017
    if ((m = /^([A-ZÆØÅ]{1,3})[-._ ]?(\d{1,2})[-._](\d{1,3})/.exec(n))) return ut(m[1], m[2], m[3], 'to');                                                               // A.2.014
    if ((m = /^(\d{3})(?!\d)/.exec(n))) return ut('', m[1][0], m[1].slice(1), 'tre');
    if ((m = /^(\d)(\d)(\d{3})(?!\d)/.exec(n))) return ut(m[1], m[2], m[3], 'fem');
    return ut('', '', n, 'navn');
  }

  /* All the rooms of a plant: Map from the key you give to {hus, etg: number for the order, etgNavn: as it is written, nr}.
     Under the ground is below zero. A room with only a name has etg null. */
  function plasser(liste) {
    const d = liste.map((r) => [r.key, del(r.rom, r.hus)]), av = (s) => d.filter(([, x]) => x.slag === s).map(([, x]) => x);
    // 2.214, 2.219, 3.301: the number in front is the floor when the room begins with it too, else it is the house.
    // In a building whose floors are 10, 20 and 30 it is 10.123 and 20.214, with 01.05 under the ground.
    const delt = av('delt'), planT = new Set(delt.map((x) => x.forst)), somTi = [...planT].filter((t) => +t >= 10 && +t % 10 === 0).length >= 2 && [...planT].every((t) => +t < 10 || +t % 10 === 0);
    const somEtg = delt.filter((x) => +x.forst === +x.etg).length >= delt.length * .7;
    // 1012, 2034, 0103: two figures for the floor when they are 10, 20, 30, or when they begin with a nought; else one.
    const fire = av('fire'), to = new Set(fire.map((x) => x.to));
    const tiere = fire.length > 1 && [...to].every((t) => +t < 10 || +t % 10 === 0) && [...to].filter((t) => +t >= 10).length >= 2;
    const nuller = [...to].some((t) => /^0[1-9]$/.test(t)) && [...to].every((t) => +t <= 15);          // 0002 beside 1101 is the ground floor and the first, not 0 and 11
    for (const [, x] of d) {
      if (x.slag === 'delt' && somTi) { x.hus = ''; x.etg = x.forst; } else if (x.slag === 'delt' && somEtg) x.hus = '';
      if (x.slag === 'fire' && (tiere || nuller)) { x.etg = x.to; x.nr = x.nr.slice(1); }
      // U109 beside A109 and B201 is the wing U, not the basement: there is no way to tell but by the company it keeps.
      if (x.slag === 'under?' && av('fløy').length > 3 && !av('under').length && new Set(av('fløy').map((y) => y.hus)).size > 2 && /^U\d/.test(x.etg) && d.some(([, y]) => y.slag === 'fløy' && y.hus > 'S')) { x.hus = x.etg[0]; x.etg = x.etg.slice(1); }
    }
    // Floors called 10, 20, 30 are one, two, three, and then 01 and 02 lie under the ground.
    const tall = [...new Set(d.map(([, x]) => x.etg).filter((e) => /^\d+$/.test(e)).map(Number))];
    const iTiere = tall.length > 1 && tall.every((t) => t < 10 || t % 10 === 0) && tall.filter((t) => t >= 10).length >= 2 && Math.max(...tall) >= 20;
    const ut = new Map();
    for (const [key, x] of d) {
      let etg = null;
      if (/^[UKP]\d+$/.test(x.etg)) etg = -x.etg.slice(1);
      else if (/^\d+M$/.test(x.etg)) etg = parseInt(x.etg, 10) + .5;
      else if (/^\d+$/.test(x.etg)) etg = iTiere ? (+x.etg >= 10 ? +x.etg / 10 : -x.etg) : +x.etg;
      ut.set(key, {hus: x.hus, etg, etgNavn: /^\d+$/.test(x.etg) ? (iTiere ? x.etg.padStart(2, '0') : String(+x.etg)) : x.etg, nr: x.nr});
    }
    return ut;
  }
  window.nabeRom = {finn, iOrd, bokstavrom, del, plasser};
})();
