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
        || /(?<![0-9A-Za-z])(3\d{2})-(\d{3})(?=-[A-Z]{2}\d)/.exec(n))) {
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
    if (!rolle && t.kode && haleRen) rolle = 'annet';
    const type = String(p.type || '');

    // What kind of thing: the code, corrected by the words where the code is used for several things.
    let art = t.under ? O.KODE[t.under] : (t.bokstav ? O.KODE[t.bokstav] : null);
    const iOrd = slaa(O.TYPE, ord);
    // LR is a radiator in some plants and the recovery unit in others. Where the description says recovery, it is.
    // So is the damper that leads the air past a plate exchanger: it is what the recovery unit is run by, not a damper in the duct.
    if ((art === 'radiator' || (art === 'spjeld' && t.kode)) && /varmegjenvinn|gjenvinner|heat\s*recovery/.test(b)) art = 'gjenvinner';
    if (art === 'kvalitet') art = iOrd === 'royk' || iOrd === 'co2' ? iOrd : (maalt === 'co2' || (t.under && /^J[VP]$/.test(t.bokstav)) ? 'co2' : 'royk');
    if ((art === 'trykk' || art === 'difftrykk') && iOrd === 'filter') art = 'filter';
    if ((art === 'trykk' || art === 'difftrykk') && iOrd === 'ekspansjon') art = 'ekspansjon';
    // A yes/no pressure input is a pressure switch: on an air handler the filter guard. A setting for the sensor («auto zero calibration») is not.
    if ((art === 'trykk' || art === 'difftrykk') && type.startsWith('binary')) { if (/calibrat|kalibrer|\bzero\b|nullpunkt/.test(ord)) { art = ''; rolle = 'innstilling'; } else art = iOrd === 'ekspansjon' ? 'ekspansjon' : 'filter'; }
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
    // What stands under a coil, or is one: KB.SB_AU is the valve of the cooling coil, and EtterVB the coil after the first.
    if (!hvor && /^L[VK]$/.test(t.bokstav)) hvor = /^(etter|post)/i.test(t.kode) ? 'ettervarme' : /^(for|pre)/i.test(t.kode) ? 'forvarme' : t.under || !/\d/.test(t.kode) ? O.KODE[t.bokstav] : null;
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
    // A meter counts for a room, or for a floor. It is not what the room is known by.
    return {p, sys: t.sys, rom: art === 'energimaaler' ? '' : t.rom, kode: t.kode, under: t.under, art: art || '', rolle, sted: sted || '', hvor: hvor || '', beskr, maalt: maalt || '', spr, ord, enhet};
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
  const SIKKERT = /alarm|feil|fail|fault|(?<![a-z])err|over\s?heat|overopphet|\blekk|\bleak|\bal\b|utl[øo]st|tripp?e?d?\b|fare\b|brudd|overload|overbelast|kortslut|frakoblet|defect|malfunction|\bfrost\b/, NOKKEL = /(?<!\d)([01])\s*=\s*(?:feil|fault|alarm|error|utl[øo]st|brudd)/i, SIER_ALARM = /alarm|feil|fail|fault|error|utl[øo]st|tripped|brudd/i;
  /* Some keep the fault as a number: nought when all is well, and else which fault it is. SQ402.Err, Err[3] on a bus of dampers, AlarmKode in a
     pump. A number that counts faults, or says how long one is to last, is another matter, and so is one with a unit to it. */
  const TALLALARM = /(?<![a-z])(err|error|feil|fault|alarm|(feil|alarm|fault|error) ?(kode|code)|(feil|fault|alarm) ?word\d*)( sd\w?)?$/, IKKE_TALLALARM = /antall|\bant\b|count|sum\b|\brst|reset|delay|\btid|time|limit|grense|diff|\bsp|setp|max|min|level|speed|hastighet|kvitt|ack/;
  // A factory-made unit has an input for every sensor that can be bought with it, and calls it a fault that the ones nobody bought are not there.
  const TILVALG = /\b(room|hw ?2|add on|ph|cw|exh?aust|ex out)\b.* sens ?err/;
  // Asked for every point in every list, so the answer is kept with the point, for as long as it is called the same: the words can come after the point.
  const ALARMPUNKT = new WeakMap();
  function alarmslag(p) {
    let h = ALARMPUNKT.get(p);
    if (!h || h.navn !== p.name || h.beskr !== p.description) {
      if (/^(analog|integer|positive|large)/.test(p.type || '')) {
        const n = String(p.name || ''), siste = /err|feil|fault|alarm/i.test(n) && /^(|no-units)$/i.test(p.unit_symbol || p.units || p.unit || '') ? kamel(n.split(/[.\/]/).pop().replace(/\[\d+\]$/, '')).trim().toLowerCase() : '', er = !!siste && TALLALARM.test(siste) && !IKKE_TALLALARM.test(siste);
        ALARMPUNKT.set(p, h = {navn: p.name, beskr: p.description, er, tall: er, sikkert: er}); return h;
      }
      const x = String(p.type || '').startsWith('binary') ? tolkPunkt(p) : null, ord = x ? `${x.ord} ${kamel(String(p.description || '')).toLowerCase()}` : '', er = !!x && x.rolle === 'alarm' && (/\balarm \d{1,3}:\d{1,3}\b/.test(ord) || !OM_ALARM.test(ord));
      ALARMPUNKT.set(p, h = {navn: p.name, beskr: p.description, er, tall: false, sikkert: er && SIKKERT.test(ord) && !TILVALG.test(ord)});
    }
    return h;
  }
  const erAlarmpunkt = (p) => alarmslag(p).er;
  // true and false where it is known, null where only the plant knows which way the contact goes.
  function standVed(p, v) {
    if (!p || (typeof v !== 'number' && v !== 'active' && v !== 'inactive')) return null;
    const h = alarmslag(p); if (!h.er) return null;
    if (h.tall) return typeof v === 'number' ? v > 0 : null;
    if (typeof v === 'number') return null;
    // «0=feil 1=ok»: the key stands in the name, and it can go either way.
    const nk = NOKKEL.exec(`${p.name} ${p.description || ''}`); if (nk) return (v === 'active') === (nk[1] === '1');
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
  const alarmVed = (p) => (alarmslag(p).tall ? '>0' : standVed(p, 'active') === true ? 'active' : standVed(p, 'inactive') === true ? 'inactive' : null);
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
    if (!h || h.navn !== p.name || h.beskr !== p.description) {
      let s = 0; const type = String(p.type || '');
      if (/^(binary|multi)/.test(type) && !p.mbus && !erAlarmpunkt(p)) {
        const x = tolkPunkt(p), ord = ` ${x.ord} ${kamel(String(p.name || ''))} ${kamel(String(p.description || ''))} `.toLowerCase();
        const siste = kamel(String(p.name || '').split(/[.\/]/).pop()).trim().toLowerCase();
        if (ALLTID.test(siste) || NAAR_PAA.test(siste)) s = ALLTID.test(siste) ? 1 : 4;
        else if (!FARE.test(ord) && !['filter', 'royk', 'frost', 'stengeventil', 'ekspansjon'].includes(x.art) && !SIKKERT.test(ord)) s = DAGLIG.test(ord) || ['lys', 'bevegelse', 'persienne'].includes(x.art) ? 1 : SOM_GAAR.test(ord) ? 3 : 2;
      }
      VANLIG.set(p, h = {navn: p.name, beskr: p.description, s});
    }
    return h.s;
  }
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
    const b = String(p.description || '').replace(/^SD[0-9A-Z]{2}\s+/, '').trim(), t = tolkNavn(p.name || '', p.description || ''), rom = t.rom || (!t.kode && p._rom) || '', par = PAR.get(p);
    // A start command, or a run signal, that is in alarm because the two do not agree: said as what it is.
    if (par && t.kode && parStaar(par)) return `${hel && t.sys ? t.sys + ' ' : ''}${t.kode} ${T('skal gå, og står', 'told to run, and stands')}`;
    // «Romtemperatur» is said by forty points. Which room it is, is in the tag.
    if (b) return rom && !b.toLowerCase().includes(rom.toLowerCase()) ? `${b}, ${rom}` : b;
    const h = String(t.hale || '').toLowerCase(), slag = /^((com)?feil|err|error|fault|(feil|alarm|fault|error)_?(kode|code))$/.test(h) ? T('feil', 'fault') : /^(al|alarm)$/.test(h) ? 'alarm' : '';
    return t.kode && slag ? `${hel && t.sys ? t.sys + ' ' : ''}${t.kode} ${slag}${rom ? ', ' + rom : ''}` : p.name || p.objid;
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

  window.nabeTolk = {slaa, kamel, MAALT, utenNett, tolkNavn, tolkPunkt, TOM_TILSTAND, tilstander, paa, des, verdi, venderSier, haandPunkt, erAlarmpunkt, alarmstand, staarIAlarm, alarmVed, dagligSlag, settPar, vanligFlagg, stilleRegel, flaggBok, alarmNavn, meldtDrift, nyttRom, iRommet, romFerdig, romTall, romAvvik, romSpjeld, romMengde, romVindu, folkVed, romFolk, naboer, klokka, sidenTekst};
})();
// Asked for by name all over the program.
const {tilstander, TOM_TILSTAND} = window.nabeTolk;
