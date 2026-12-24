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
  function tolkNavn(navn, beskr) {
    let n = String(navn || '');
    let sys = '', etterSys = 0, m, romNavn = '';
    // A room unit: "OU601.613.-RT601" is room 613 on unit OU601, and "AB12_BOS1.325.-RT600" is room 325.
    // The room number sits between two dots with the code of the part after it.
    // An ETS group name in a common pattern: "563.9-303-RT601 HtrGn SDw" is system 563.9, room 303, part RT601.
    // Two rooms share a name as 303/304, and 99999 means no room.
    const mk = /^(\d{3}\.\d{1,3})-(\d{3}[A-Za-z]?(?:\/\d{3}[A-Za-z]?)*|\d{5})-([A-Z]{2}\d{3})\s*/.exec(n);
    if (mk) {
      return {sys: mk[1], rom: /^\d{5}$/.test(mk[2]) ? '' : mk[2], kode: mk[3], bokstav: mk[3].slice(0, 2), nr: mk[3].slice(2), hale: n.slice(mk[0].length).trim(), under: '', knx: true};
    }
    // The other KNX naming: "01-212 VAV m3/s Tilluft", "04-021 lys bevegelse SD", "07-M08 lys av/på": building, room, then what it is
    const mk2 = /^(\d{2})-(\d{3}[A-Za-z]?|[A-Z]\d{2,3})(?:-\d{1,2})?\s+(.+)$/.exec(n);     // 07-108-1 is the first window of room 108
    if (mk2) return {sys: 'Bygg ' + mk2[1], rom: mk2[2], kode: '', bokstav: '', nr: '', hale: mk2[3].trim(), under: '', knx: true};
    // The many other ways a room is written, with its floor in front or in the description (nabe-rom.js).
    const fri = window.nabeRom ? window.nabeRom.finn(n, beskr) : null;
    if (fri) return fri;
    const mr = /(?:O[US](\d{3})\.)?(?<![0-9])(\d{3})\.-(?=[A-Z]{2}\d{2,4})/.exec(n);
    if (mr) { romNavn = mr[2]; sys = mr[1] || ''; etterSys = mr.index + mr[0].length; }
    // A room module on a bus driver: "Drivers.Modbus_3_1.S563.R_338.points.RT600" is room 338, the part is RT600.
    const mb = !mr && /(?:^|[._])R_(\d{2,4}[A-Za-z]?)\.(?:points\.)?(?=[A-Z]{2}\d{2,4})/.exec(n);
    if (mb) { romNavn = mb[1]; etterSys = mb.index + mb[0].length; }
    const reS = /(?<![0-9A-Za-z])(\d{3})[._](\d{3})(?![0-9])|(?<![0-9A-Za-z])(\d{2})[._](\d{2})(?![0-9])/g;
    // The place in front of the system: +123=360.001-RT401 is written 123.360.001.RT401 in the controller.
    const plass = !mr && !mb && /(?<![0-9A-Za-z])(\d{1,4})[._](3[1-9]\d|4[3-6]\d|56\d|7[34]\d)[._](\d{2,3})(?![0-9])/.exec(n);
    if (plass && (!/^3[1-9]\d$/.test(plass[1]) || /^3/.test(plass[2]))) { sys = plass[2] + '.' + plass[3]; etterSys = plass.index + plass[0].length; }
    else if (!mr && !mb) while ((m = reS.exec(n))) { sys = m[1] ? m[1] + '.' + m[2] : m[3] + '.' + m[4]; etterSys = m.index + m[0].length; }
    // Other ways a system stands in a tag: "+AB12=350 002-RT401" with a space, or "350002-RP401" as one number.
    // A building and unit code in front of the part (564001-OU601) is not a system.
    // A system with a hyphen between the two numbers: "OU01.1OX01 - 320-002-RT401" is system 320.002.
    if (!sys && !mr && (m = /(?<![0-9])(3\d{2}) (\d{3})(?=-[A-Z]{2}\d)/.exec(n) || /(?<![0-9])(3\d{2})(\d{3})(?=-(?!O[US]\d)[A-Z]{2}\d)/.exec(n)
        || /(?<![0-9A-Za-z])(3\d{2})-(\d{3})(?=-[A-Z]{2}\d)/.exec(n))) {
      sys = m[1] + '.' + m[2]; etterSys = m.index + m[0].length;
    }
    // A system written as one number between dots, "BACnet IP.360001.AI-64", or as a unit tag, "V360_04".
    if (!sys && !mr && (m = /(?<=\.)(3\d{2})(\d{3})(?=\.)/.exec(n))) { sys = m[1] + '.' + m[2]; etterSys = m.index + m[0].length; }
    if (!sys && !mr && (m = /(?<![A-Za-z0-9])V(3\d{2})_(\d{2})(?![0-9])/.exec(n))) { sys = m[1] + '.0' + m[2]; etterSys = m.index + m[0].length; }
    // Two figures for the number: 320_01_RT408 is system 320.01.
    if (!sys && !mr && !mb && (m = /(?<![0-9A-Za-z])(3\d{2})[._](\d{2})(?=[._-][A-Z]{2}\d{2,4}(?!\d))/.exec(n))) { sys = m[1] + '.' + m[2]; etterSys = m.index + m[0].length; }
    // The way some Beckhoff projects write the system into a variable: s36001 is 360.01, s433_1001 is 433.1001.
    if (!sys && (m = /(?<![A-Za-z0-9])s(\d{3})_(\d{3,4})(?![0-9])/.exec(n) || /(?<![A-Za-z0-9])s(\d{3})(\d{2})(?![0-9])/.exec(n) || /(?<![A-Za-z0-9])s(3\d)_(\d{2})(?![0-9])/.exec(n))) {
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
    const reK = /(?<![A-Za-z0-9])([A-Z]{2})(\d{2,4})(?![0-9])/g;
    reK.lastIndex = etterSys;
    let valgt = null;
    while ((m = reK.exec(n))) {
      const art = O.KODE[m[1]];
      if (!art) continue;
      if (!valgt || (O.KODE[valgt[1]] === 'system' && art !== 'system')) valgt = m;
      if (art !== 'system') break;
    }
    const mellom = n.slice(etterSys, valgt ? valgt.index : n.length);
    // Room codes as they stand in the tag: B109, B219_A, or two rooms that share a zone (B031/B142).
    const rom = romNavn || (!valgt && window.nabeRom && window.nabeRom.iOrd(navn, beskr)) || [...new Set(mellom.match(/(?<![A-Za-z0-9])[A-Z]\d{3}(?:_[A-Z](?![A-Za-z0-9]))?(?![0-9])/g) || [])].join('/');
    let hale = valgt ? n.slice(valgt.index + valgt[0].length) : (sys ? n.slice(etterSys) : '');
    hale = hale.replace(/^[\s_.\-/]+/, '').trim();
    let under = '';
    const u = /^([A-Z]{2})_(.+)$/.exec(hale);
    if (u && O.KODE[u[1]] && (!valgt || u[1] !== valgt[1])) under = u[1];
    return {sys, rom, kode: valgt ? valgt[1] + valgt[2] : '', bokstav: valgt ? valgt[1] : '', nr: valgt ? valgt[2] : '', hale, under};
  }

  /* ---------------------------------------------------------- one point */
  /* Reading a name against the dictionaries is the dearest thing the front page does, and the answer only changes
     when the name does. Kept per point: the page is drawn again every few seconds with thousands of them. */
  const TOLKET = new WeakMap();
  function tolkPunkt(p) {
    const n = `${p.name}\u0001${p.description}\u0001${p.type}\u0001${p.units || p.unit}\u0001${p._rom || ''}`;
    let h = TOLKET.get(p);
    if (!h || h.n !== n) { h = {n, x: tolkPunktNytt(p)}; TOLKET.set(p, h); }
    return {...h.x};
  }
  function tolkPunktNytt(p) {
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
    if (!rolle && t.kode && haleRen) rolle = 'annet';
    const type = String(p.type || '');

    // What kind of thing: the code, corrected by the words where the code is used for several things.
    let art = t.under ? O.KODE[t.under] : (t.bokstav ? O.KODE[t.bokstav] : null);
    const iOrd = slaa(O.TYPE, ord);
    // LR is a radiator in some plants and the recovery unit in others. Where the description says recovery, it is.
    // So is the damper that leads the air past a plate exchanger: it is what the recovery unit is run by, not a damper in the duct.
    if ((art === 'radiator' || (art === 'spjeld' && t.kode)) && /varmegjenvinn|gjenvinner|heat\s*recovery/.test(b)) art = 'gjenvinner';
    if (art === 'kvalitet') art = iOrd === 'royk' || iOrd === 'co2' ? iOrd : (maalt === 'co2' ? 'co2' : 'royk');
    if ((art === 'trykk' || art === 'difftrykk') && iOrd === 'filter') art = 'filter';
    if ((art === 'trykk' || art === 'difftrykk') && iOrd === 'ekspansjon') art = 'ekspansjon';
    // A yes/no pressure input is a pressure switch: on an air handler the filter guard. A setting for the sensor («auto zero calibration») is not.
    if ((art === 'trykk' || art === 'difftrykk') && type.startsWith('binary')) { if (/calibrat|kalibrer|\bzero\b|nullpunkt/.test(ord)) { art = ''; rolle = 'innstilling'; } else art = iOrd === 'ekspansjon' ? 'ekspansjon' : 'filter'; }
    // In a room: the airflow behind a damper, and the light. A sensor for motion is a yes or a no, whatever its tail is called.
    if (t.rom && /^(m3h|m3_?h|airflow\w*|luftmengde|aktm3h|flow)$/.test(haleRen)) { art = 'mengde'; rolle = 'pv'; }
    if (t.rom && art === 'bevegelse' && (type.startsWith('binary') || type.startsWith('multi')) && !/fors|delay|settp|sp\b/.test(ord)) rolle = 'pv';
    if (art === 'frost') rolle = 'alarm';
    if (art === 'avgasser' && type.startsWith('analog') && /trykk|pressure/.test(b)) rolle = 'pv';           // the pressure it reads is what it is known by
    // RY40_A, QD40_A: A for alarm. Said of the guards, where the contact is all there is. A pump has an _Err beside it that says the same,
    // and one fault is not to be counted as two.
    if (rolle === 'annet' && haleRen === 'a' && /^binary-(input|value)/.test(type) && (art === 'royk' || art === 'filter')) rolle = 'alarm';
    if (!art) art = maalt && (!rolle || rolle === 'pv' || rolle === 'sp' || rolle === 'innstilling') ? maalt : iOrd;
    // A position is a position whatever unit the programmer gave it: "Spjeldposisjon" in degrees is still a damper.
    if (!t.kode && maalt === 'temp' && ['ventil', 'spjeld', 'vifte'].includes(iOrd) && /posisjon|position|åpning|pådrag/.test(ord)) { art = iOrd; rolle = 'paadrag'; }
    // The refrigerant circuit of a heat pump or a DX coil is its own thing, not a reading in the duct.
    // Not the water temperatures of a chiller: those are what the plant is read by.
    if (['temp', 'trykk', 'difftrykk', 'mengde', 'fukt'].includes(art) && !t.kode && !(art === 'temp' && /water\s*temp|vanntemp/.test(ord))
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
    if (rolle === 'pv' && type.startsWith('binary') && !(t.rom && art === 'bevegelse')) rolle = art === 'filter' || art === 'royk' ? 'alarm' : 'drift';
    if (rolle === 'pv' && ['vifte', 'ventil', 'spjeld', 'pumpe', 'gjenvinner'].includes(art) && /percent|%/.test(enhet)) rolle = 'paadrag';
    if (rolle === 'pv' && ['vav', 'spjeld', 'ventil', 'vifte'].includes(art) && /posisjon|position|pådrag/.test(b)) rolle = 'paadrag';
    // A valve or damper that is read in percent with a tail like "_P" is what it is told: its output.
    if (rolle === 'annet' && t.kode && type.startsWith('analog') && ['vav', 'spjeld', 'ventil', 'vifte', 'radiator'].includes(art) && /percent|%/.test(enhet)) rolle = 'paadrag';
    // What is measured is a reading, whatever words the place is called by: «Room temperature open office» is no command to open anything.
    if (type === 'analog-input' && maalt && ['start', 'drift', 'vender'].includes(rolle)) rolle = 'pv';
    // A number cannot be a run state or a switch. Without a code to say otherwise it is a setting.
    if (!t.kode && type.startsWith('analog') && ['start', 'drift', 'vender'].includes(rolle)) rolle = 'annet';

    // Where: the words, then what the number usually means.
    let sted = slaa(O.STED, ord);
    const hvorOrd = (tekst) => slaa(O.HVOR, tekst);
    let hvor = hvorOrd(b) || (t.kode ? null : hvorOrd(ord));
    if (!sted && t.nr) {
      if (art === 'temp' && /^9\d\d?$|^0?01$/.test(t.nr) && !b) sted = 'ute';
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
    return {p, sys: t.sys, rom: t.rom, kode: t.kode, under: t.under, art: art || '', rolle, sted: sted || '', hvor: hvor || '', beskr, maalt: maalt || '', spr, ord, enhet};
  }

  /* Of the points of a room only some may say which room it is. «AB_36_01_7KX3 _D1» is the end switch in B214, and the alarm beside it,
     «AB_36_01_7KX3 _S1_AL», only says that a damper did not get there. What the names of one room have in common and those of no other
     room have, is the block it is made of, and whatever else stands in the block is the room's too. */
  const NABOER = new WeakMap();
  function naboer(l) {
    if (!window.nabeRom || !l) return l;
    const sig = l.reduce((n, p) => n + String(p.name || '').length + String(p.description || '').length * 3, l.length);
    if (NABOER.get(l) === sig) return l;
    NABOER.set(l, sig);
    const biter = (p) => [...new Set(String(p.name || '').split(/[^A-Za-z0-9]+/).filter((b) => b.length > 2 && /\d/.test(b) && /[A-Za-z]/.test(b)))], blokk = new Map(), uten = [];
    for (const p of l) {
      const r = window.nabeRom.iOrd(p.name, p.description); if (!r) { uten.push(p); continue; }
      for (const b of biter(p)) { const h = blokk.get(b); if (!h) blokk.set(b, {rom: r, n: 1}); else if (h.rom !== r) h.rom = ''; else h.n++; }
    }
    for (const p of uten) { const r = blokk.size ? biter(p).map((b) => blokk.get(b)).filter((h) => h && h.rom && h.n > 1).map((h) => h.rom) : []; if (new Set(r).size === 1) p._rom = r[0]; else if (p._rom) delete p._rom; }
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
  function verdi(p) {
    if (!p) return '';
    const v = p.value;
    if (v === 'active' || v === 'inactive') {
      const st = Array.isArray(p.state_text) ? p.state_text[v === 'active' ? 1 : 0] : null;
      // A PLC that never wrote state texts answers TRUE and FALSE: said as on and off like everything else.
      return st && !/^(true|false)$/i.test(st) ? st : (v === 'active' ? T('på', 'on') : T('av', 'off'));
    }
    if (String(p.type).startsWith('multi') && typeof v === 'number') return tilstander(p)[v - 1] || String(v);
    if (v === null || v === undefined) return '–';
    const u = p.unit_symbol || p.unit || '';
    // A temperature has one decimal, always: 21,0 beside 22,5. 462 ppm, 71 Pa and 64 % have none. A small air flow, 0.04 m³/s, would be nought with one.
    const a = Math.abs(v), tall = typeof v === 'number' ? des(/^(°C|K)$/.test(u) ? v.toFixed(1) : a >= 100 || (a >= 10 && /^(%|Pa|ppm|lux)$/.test(u)) ? v.toFixed(0) : a > 0 && a < 1 && u !== '%' ? String(+v.toFixed(2)) : v.toFixed(1).replace(/\.0$/, '')) : String(v);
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
  const OM_ALARM = /\b(resett?|resetting|kvitt\w*|ack|acknowledge\w*|enabled?|disabled?|inhibit\w*|mute\w*|suppress\w*|test|simul\w*|blokker\w*|tillat\w*|calibrat\w*|kalibrer\w*)\b|(alarm|feil|al)[\s_]?(sperr|block)|(sperr\w*|block\w*)\s+(av\s+|of\s+)?alarm/;
  const SIKKERT = /alarm|feil|fail|fault|\berr|\bal\b|utl[øo]st|tripp?e?d?\b|fare\b|brudd|overload|defect|malfunction|\bfrost\b/, SIER_ALARM = /alarm|feil|fail|fault|error|utl[øo]st|tripped|brudd/i;
  // Asked for every point in every list, so the answer is kept with the point, for as long as it is called the same: the words can come after the point.
  const ALARMPUNKT = new WeakMap();
  function alarmslag(p) {
    let h = ALARMPUNKT.get(p);
    if (!h || h.navn !== p.name || h.beskr !== p.description) {
      const x = String(p.type || '').startsWith('binary') ? tolkPunkt(p) : null, ord = x ? `${x.ord} ${kamel(String(p.description || '')).toLowerCase()}` : '', er = !!x && x.rolle === 'alarm' && !OM_ALARM.test(ord);
      ALARMPUNKT.set(p, h = {navn: p.name, beskr: p.description, er, sikkert: er && SIKKERT.test(ord)});
    }
    return h;
  }
  const erAlarmpunkt = (p) => alarmslag(p).er;
  // true and false where it is known, null where only the plant knows which way the contact goes.
  function standVed(p, v) {
    if (!p || (v !== 'active' && v !== 'inactive')) return null;
    const h = alarmslag(p); if (!h.er) return null;
    const t = Array.isArray(p.state_text) && p.state_text.length > 1 ? p.state_text.map(String) : null;
    if (t) {
      const naa = t[v === 'active' ? 1 : 0], ellers = t[v === 'active' ? 0 : 1];
      if (GREIT.test(naa) && !GREIT.test(ellers)) return false;
      if (SIER_ALARM.test(naa) && !GREIT.test(naa)) return true;
      if (GREIT.test(ellers) && !GREIT.test(naa)) return true;
    }
    return h.sikkert ? v === 'active' : null;
  }
  const alarmstand = (p) => standVed(p, p && p.value);
  const staarIAlarm = (p) => alarmstand(p) === true;
  // The value it has when it stands in alarm, for the server, which follows the plant and knows nothing of words. null: nobody can say.
  const alarmVed = (p) => (standVed(p, 'active') === true ? 'active' : standVed(p, 'inactive') === true ? 'inactive' : null);
  /* An alarm is called what the plant says in words. Where there are none, 320_01_JP02_Err is the pump JP02, and the fault in it. The whole
     tag stands in the title, and the system beside it: `hel` is for the places that have no room for that. */
  function alarmNavn(p, hel) {
    const b = String(p.description || '').replace(/^SD[0-9A-Z]{2}\s+/, '').trim(), t = tolkNavn(p.name || '', p.description || ''), rom = t.rom || (!t.kode && p._rom) || '';
    // «Romtemperatur» is said by forty points. Which room it is, is in the tag.
    if (b) return rom && !b.toLowerCase().includes(rom.toLowerCase()) ? `${b}, ${rom}` : b;
    const h = String(t.hale || '').toLowerCase(), slag = /^(feil|err|error|fault)$/.test(h) ? T('feil', 'fault') : /^(al|alarm)$/.test(h) ? 'alarm' : '';
    return t.kode && slag ? `${hel && t.sys ? t.sys + ' ' : ''}${t.kode} ${slag}` : p.name || p.objid;
  }
  /* Does it run? Where the plant sends back that it does, that is the answer. A start command is what it has been asked to do: three pumps
     that stood in fault were told of as «3 of 3 running». What the two states are called has the last word on which way round it goes. */
  const STAAR_ORD = /^(av|off|stopp?(et|ped)?|står|ikke|nei|no|not|inaktiv|inactive|idle|false)\b/i, GAAR_ORD = /^(på|on|i drift|drift|går|run|running|start(et|ed)?|ja|yes|aktiv|active|true)\b/i;
  function meldtDrift(p) {
    if (!p || p.unread || p.value === null || p.value === undefined) return null;
    const t = tilstander(p), i = p.value === 'active' ? 1 : p.value === 'inactive' ? 0 : typeof p.value === 'number' && String(p.type).startsWith('multi') ? p.value - 1 : -1, ord = i >= 0 ? String(t[i] || '').trim() : '';
    return STAAR_ORD.test(ord) ? false : GAAR_ORD.test(ord) ? true : paa(p);
  }

  /* ---------------------------------------------------------- a room
     It is its temperature, its setpoint, what the valve and the damper are told, and its air. Its points are put in one at a time
     (iRommet), and when all of them are there it is settled which of the setpoints that is its own (romFerdig). */
  const nyttRom = (x) => ({rom: x.rom, sys: x.sys, n: 0, alle: []});
  function iRommet(r, p, x) {
    const hale = tolkNavn(p.name).hale.toLowerCase();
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
    else if (x.rolle === 'paadrag' && x.art === 'kjolebatteri') r.kjol = r.kjol || p;
    else if (x.art === 'lys' && ['pv', 'paadrag', 'drift', 'start'].includes(x.rolle)) { r.lys = r.lys || p; (r.lysene = r.lysene || []).push(p); }
    else if (x.art === 'mengde' && x.rolle === 'pv') r.mengde = r.mengde || p;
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

  window.nabeTolk = {slaa, kamel, MAALT, utenNett, tolkNavn, tolkPunkt, TOM_TILSTAND, tilstander, paa, des, verdi, venderSier, haandPunkt, erAlarmpunkt, alarmstand, staarIAlarm, alarmVed, alarmNavn, meldtDrift, nyttRom, iRommet, romFerdig, romTall, romAvvik, romSpjeld, folkVed, romFolk, naboer, klokka, sidenTekst};
})();
// Asked for by name all over the program.
const {tilstander, TOM_TILSTAND} = window.nabeTolk;
