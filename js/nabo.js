/* NABO - Not Another BACnet Object-namer.

   The neighbour of NABE. NABE reads the plant; NABO gives every point the
   name Niagara will know it by, and writes the «Variabel» file Niagara imports -
   the job the old generator does, with the devices read live and EDE files side by side.

   What it takes in: the devices NABE has read, and any number of EDE files
   (with their _StateTexts companion). What it puts out: one Variabel file for
   all of them or one per device, and EDE files for each. the old generator's own settings
   file, the header .ini, is read and written so a site set up in the old generator carries
   straight over, and back.

   The row format is the one the old generator writes, 34 fields - see the the old generator notes in
   nabe-verktoy.js for what each field holds. Two things differ on purpose:
   the device field comes from the controller's name rather than the EDE file
   name, and decimals follow the old generator's per-unit table instead of a fixed rule. */

const NABO = {
  kilder: [],          // {id, type:'anlegg'|'ede', auto, fil, instans, punkter}
  sok: '',
  filter: 'alle',      // alle | adv | alarm | trend
  perEnhet: false,
  visning: 'var',      // var | diff | norm
  fasit: null,         // a Variabel file read back: {fil, rader}
  bekreft: 0,          // when "export anyway" was offered
  valgt: new Set(),    // rows ticked in the table, by key
  sistValgt: null,     // the last row ticked, where Shift-click ranges from
};

/* the old generator's normalisation, as its Normalisering tab ships it: a regex with named
   groups, a template the groups fill, and TC2 function codes mapped to NM. */
const NORM_STD = {
  paa: false,
  regex: '^(?:(?<lokasjon>[A-Za-z][A-Za-z0-9]*)_)?(?<hoved>\\d{1,5})_(?<under>\\d{1,5})(?:_(?<subdir>\\d{2}))?_(?<komponent>[A-Za-z]{1,3}\\d{1,4})_(?<funksjonskode>.+)$',
  mal: '{hoved}.{under}.{komponent}.{funksjonskode}',
  koder: 'C = Pådrag, JV_AU, SB_AO, AO, SB.AO, SB.AU, LX_AO\nS = Start, Starts, JP_DO, JP.DO, LX_DO\nA = Alarm, Feil\nA1 = Alarm1, AlarmA, FeilA\nA2 = Alarm2, AlarmB, FeilB\nKMD = Auto, JP_Auto, SB_Auto, AM',
};

/* the old generator's decimals per kind of unit, as the header .ini calls them. */
const EU_STD = {
  EUDefault: 1, EUTemp: 1, EUTrykk_Pa: 0, EUTrykk_kPa: 0, EUTrykk_bar: 1,
  EUluftmengde: 0, EUliterprsek: 1, EUluftkvalitet: 0, EUprosent: 0, EUVolum: 1,
  EUEl_kWh: 1, EUEl_MWh: 3, EUEl_W: 0, EUEl_kW: 1, EUEl_V: 0, EUEl_A: 1,
};
const EU_NAVN = {
  EUDefault: ['Standard', 'Default'], EUTemp: ['Temperatur', 'Temperature'],
  EUTrykk_Pa: ['Trykk, Pa', 'Pressure, Pa'], EUTrykk_kPa: ['Trykk, kPa', 'Pressure, kPa'],
  EUTrykk_bar: ['Trykk, bar', 'Pressure, bar'], EUluftmengde: ['Luftmengde, m³/h', 'Airflow, m³/h'],
  EUliterprsek: ['Vannmengde, l/s', 'Flow, l/s'], EUluftkvalitet: ['Luftkvalitet, ppm', 'Air quality, ppm'],
  EUprosent: ['Prosent', 'Percent'], EUVolum: ['Volum', 'Volume'],
  EUEl_kWh: ['Energi, kWh', 'Energy, kWh'], EUEl_MWh: ['Energi, MWh', 'Energy, MWh'],
  EUEl_W: ['Effekt, W', 'Power, W'], EUEl_kW: ['Effekt, kW', 'Power, kW'],
  EUEl_V: ['Spenning, V', 'Voltage, V'], EUEl_A: ['Strøm, A', 'Current, A'],
};

function euNokkel(enhet) {
  const u = String(enhet || '').toLowerCase();
  if (/celsius|fahrenheit|kelvin/.test(u)) return 'EUTemp';
  if (/^kilopascals?$/.test(u)) return 'EUTrykk_kPa';
  if (/pascals?$/.test(u)) return 'EUTrykk_Pa';
  if (/^bars?$/.test(u)) return 'EUTrykk_bar';
  if (/cubic (meters|feet) per (hour|second|minute)/.test(u)) return 'EUluftmengde';
  if (/liters per (second|minute|hour)/.test(u)) return 'EUliterprsek';
  if (/parts per million/.test(u)) return 'EUluftkvalitet';
  if (/percent/.test(u)) return 'EUprosent';
  if (/^(cubic meters?|liters?)$/.test(u)) return 'EUVolum';
  if (/^kilowatt hours?$/.test(u)) return 'EUEl_kWh';
  if (/^megawatt hours?$/.test(u)) return 'EUEl_MWh';
  if (/^watts?$/.test(u)) return 'EUEl_W';
  if (/^kilowatts?$/.test(u)) return 'EUEl_kW';
  if (/volts?$/.test(u)) return 'EUEl_V';
  if (/amperes?$/.test(u)) return 'EUEl_A';
  return 'EUDefault';
}

/* Hand edits and device names belong to a site: the same EDE loaded next
   month finds them again. Keyed by the site name, and inside it by device
   instance and object - never by the EDE file name, which changes with the
   date in it. */
function anleggNokkel() {
  const t = tagInnstillinger();
  return String(t.anleggsnavn || t.prefiks || '-').trim().toLowerCase() || '-';
}
function devNokkel(k) {
  return k.instans !== null && k.instans !== undefined && k.instans !== '' ? 'd' + k.instans : k.id;
}
function naboKey(k, p) { return `${devNokkel(k)}|${p.type},${p.instance}`; }
function lagreAnlegg(patch) {
  naboHusk();   // every change to the site's rules and edits can be undone
  const p = loadPrefs().nabo || {};
  const alle = Object.assign({}, p.anlegg || {});
  alle[anleggNokkel()] = Object.assign({}, alle[anleggNokkel()] || {}, patch);
  // The tag rules are also kept as the last ones used: typing a site name
  // makes a new site, and the rules you just chose should come along to it.
  const valg = {};
  for (const k of ['smart', 'haleAuto', 'kuttN', 'pxModul']) if (k in patch) valg[k] = patch[k];
  lagreNabo(Object.keys(valg).length
    ? {anlegg: alle, sistValg: Object.assign({}, p.sistValg || {}, valg)} : {anlegg: alle});
}

/* How the prefix is used. the old generator asks the same in its Format list; here it is
   one choice beside the prefix itself, and blank means no prefix at all. */
const PREF_MOD = ['device', 'tag', 'pre', 'ingen'];

function naboInnst() {
  const p = loadPrefs().nabo || {};
  const her = (p.anlegg || {})[anleggNokkel()] || {};
  return {trend: p.trend || '00:05:00', eu: Object.assign({}, EU_STD, p.eu || {}),
          ini: p.ini || '', navn: her.navn || {}, perEnhet: !!p.perEnhet,
          prefMod: PREF_MOD.includes(p.prefMod) ? p.prefMod : (p.foran === 'prefiks' ? 'tag' : 'device'),
          // The site name is always there for the file; in the tag only if you say so.
          foranAnlegg: !!p.foranAnlegg,
          norm: Object.assign({}, NORM_STD, p.norm || {}),
          // Every separator in a point name starts a new folder in the path:
          // a dot is a folder to Niagara, so dots all the way is the rule.
          // Names that keep an underscore at the end are set per row (hale).
          // A slash is a folder in names copied from Niagara (OS001/FCB/...).
          skille: '_.- /',
          // Hand edits, per device and object: what used to be done in Excel.
          rett: her.rett || {},
          // How many parts to take off the start of every tag, per site: the
          // controller's own path (564.001.OS001/FCB) that a Niagara station
          // already has as its folders.
          kuttN: Number(her.kuttN ?? (p.sistValg || {}).kuttN) || 0,
          // Start every tag at the last system number in the name.
          smart: !!(her.smart ?? (p.sistValg || {}).smart),
          // Short endings the name writes with an underscore stay that way:
          // RT401_K, SB500_Gn, RD001_SP. Per site, since sites differ.
          haleAuto: !!(her.haleAuto ?? (p.sistValg || {}).haleAuto),
          // What an ending is called in the station, per kind of component.
          // Which family of PX templates the site is drawn with.
          // Its word list comes first; your own lines are added after it.
          // Without a choice for this site: what the site itself suggests.
          pxModul: PX_MODULER[her.pxModul] ? her.pxModul : pxForslag(),
          ordlisteEgen: typeof p.ordliste === 'string' && p.ordliste !== ORDLISTE_STD ? p.ordliste : '',
          get ordliste() { return (PX_MODULER[this.pxModul]?.liste || '') + '\n' + this.ordlisteEgen; },
          // Where files go: '' is the browser's Downloads, anything else a
          // folder the server writes into.
          mappe: p.mappe || '', mapper: p.mapper || [],
          // Write the SD code (alarm class, then T for trend or 0) in front
          // of the description, for tools that read it from there.
          sdBeskr: false,
          // Statsbygg: the maker has locked Object Name, so the mark goes in the description.
          sbLaast: !!her.sbLaast};
}
/* A name or a prefix typed in makes the site another site to these settings. What the site is drawn as was
   chosen a moment ago for the same devices, and comes along when the new one has no choice of its own. */
async function naboNyttNavn(patch) {
  const foer = anleggNokkel(), gml = ((loadPrefs().nabo || {}).anlegg || {})[foer] || {};
  await lagreTagging(patch);
  const etter = anleggNokkel(), ny = ((loadPrefs().nabo || {}).anlegg || {})[etter] || {};
  if (etter !== foer && gml.pxModul && !ny.pxModul) lagreAnlegg({pxModul: gml.pxModul, ...(gml.sbLaast ? {sbLaast: true} : {})});
  tegnNabo();
}
function lagreNabo(patch) {
  savePrefs({nabo: Object.assign({}, loadPrefs().nabo || {}, patch)});
}

/* ------------------------------------------------------- normalisation */
let NORM_CACHE = {nokkel: null};
function normOppsett(o) {
  const n = o.norm;
  const nokkel = n.regex + '\u0001' + n.koder;
  if (NORM_CACHE.nokkel !== nokkel) {
    let re = null, feil = '';
    try { re = new RegExp(n.regex); } catch (e) { feil = e.message; }
    const kart = new Map();
    for (const l of String(n.koder || '').split(/\r?\n/)) {
      const m = /^\s*([^=]+?)\s*=\s*(.+)$/.exec(l);
      if (!m) continue;
      for (const fra of m[2].split(',')) { const k = fra.trim().toLowerCase(); if (k) kart.set(k, m[1].trim()); }
    }
    NORM_CACHE = {nokkel, re, feil, kart};
  }
  return NORM_CACHE;
}

let SKILLE_CACHE = {k: null, re: null};
function naboSkilleRe(o) {
  if (SKILLE_CACHE.k !== o.skille) {
    const tegn = [...new Set(o.skille.split(''))].map(c => c === ' ' ? '\\s' : c.replace(/[\]\\^-]/g, '\\$&')).join('');
    SKILLE_CACHE = {k: o.skille, re: tegn ? new RegExp(`[${tegn}]+`, 'g') : null};
  }
  return SKILLE_CACHE.re;
}
/* The point name as a Niagara path: split where you have said it should be,
   joined with dots. A dot left in a name is still a folder to Niagara. */
/* Measured against 7516 points the old generator itself wrote, from the EDE files they came
   from (five real sites):
   - _ always starts a new part.
   - A part with a space in it is text and stays whole, dots and hyphens and
     all: "XS Akk. tank temp." and "Drift fra SD-anlegg" are one part each.
   - A code part (no spaces) splits on . and - as well.
   - A slash is kept: JP41/JP42 means both pumps, not a folder.
   This gives what the old generator gave for 80 % of those points; the rest are SYSTEM
   (deliberately at the top here), names the old generator left with a trailing space,
   and tags someone edited by hand in the old generator. */
function naboSti(navn, cluster, o) {
  const deler = [];
  for (const rå of String(navn || '').trim().split('_')) {
    const d = rå.trim();
    if (!d) continue;
    if (/\s/.test(d)) deler.push(d);
    else deler.push(...d.split(/[.\-]+/).filter(Boolean));
  }
  const biter = romkoder(delSystemnummer(deler));
  return (cluster ? cluster + '.' : '') + biter.join('.');
}

/* Room codes as the old generator writes them: floor, underscore, room in four digits.
   R00_0004 stays together, and R000004 or R99999 becomes R00_0004 or R99_9999. */
function romkoder(biter) {
  const ut = [];
  for (const d of biter) {
    const m = /^R(\d{5,6})$/i.exec(d);
    if (m) ut.push(`${d[0]}${m[1].slice(0, 2)}_${m[1].slice(-4)}`);
    else if (ut.length && /^R\d{2}$/i.test(ut[ut.length - 1]) && /^\d{4}$/.test(d)) ut[ut.length - 1] += '_' + d;
    else ut.push(d);
  }
  return ut;
}

/* A system number written in one piece is split the way the old generator writes it:
   360001 -> 360.001, 3600001 -> 360.0001. Five digits stay, as the old generator leaves
   31002 (a real site). Only the first
   number in the name, and only when the next part is not a number too -
   360_001 is already split, and in 360.360013 the 360 comes first. */
function delSystemnummer(biter) {
  // An s marks the system (s432_001, s36_01, s360001). Whatever stands before it is a
  // program's namespace - Mod_TCP in a Beckhoff - and the old generator leaves it out.
  // S1 is a start signal and no system: CDE_36_01_8BD1_S1_AL is not 1.AL, and
  // 320_010_JP41_S1 is not 1. So it takes three digits, or two and a number after
  // them, and no system number in front.
  const merke = (b, j) => /^(\+[^=]*=)?s\d{3,}$/i.test(b) || (/^(\+[^=]*=)?s\d{2}$/i.test(b) && /^\d+$/.test(biter[j + 1] || ''));
  const s = biter.findIndex(merke);
  if (s > 0 && !biter.slice(0, s).some(b => /^\d{2,}$/.test(b))) biter = biter.slice(s);
  // The first number, counting the old generator's +PRE= in front of it; the s goes.
  const i = biter.findIndex((b, j) => /^(\+[^=]*=)?\d+$/.test(b) || merke(b, j));
  if (i < 0) return biter;
  const m = /^(\+[^=]*=)?s?(\d+)$/i.exec(biter[i]);
  const tall = m[2], foran = m[1] || '';
  if (tall.length < 6 || tall.length > 7 || /^\d+$/.test(biter[i + 1] || ''))
    return [...biter.slice(0, i), foran + tall, ...biter.slice(i + 1)];
  return [...biter.slice(0, i), foran + tall.slice(0, 3), tall.slice(3), ...biter.slice(i + 1)];
}

/* The start of a tag taken off: the first n parts, on every point that has
   more than that. By count and not by text, because the start differs from
   controller to controller - 564.001.OS001 on one, 564.002.OS002 on the next.
   What is left gets its system number tidied: 320002 becomes 320.002, and
   the same system number written two or three times in a row (as in
   320002.320002.320.002) is kept once. */
function kuttStart(sti, n) {
  const biter = String(sti || '').split('.');
  if (!n || biter.length <= n) return sti;
  return ryddSystem(biter.slice(n)).join('.');
}
function ryddSystem(biter) {
  let i = 0;
  const tall = [];
  while (i < biter.length && /^\d+$/.test(biter[i])) {
    const x = biter[i++];
    if (x.length >= 6 && x.length <= 7) tall.push(x.slice(0, 3), x.slice(3));
    else tall.push(x);
  }
  while (tall.length >= 4 && tall[0] === tall[2] && tall[1] === tall[3]) tall.splice(0, 2);
  return [...tall, ...biter.slice(i)];
}

/* Names copied out of a Niagara station are paths:
     564001-OS001/BACnet IP.564001-OU001.Energimålere.320002-OE500.320002-OE500_Energy
   The station and its folders come first, at a depth that differs from
   point to point, and the real tag is at the end, from the last system
   number: 320002-OE500_Energy. So the tag starts there. Measured on 650
   points from one such controller: all 650 found, no two alike.
   Returns the name from that point on with the folders joined by _, ready
   for naboSti, or null when there is no system number to start from. */
function smartNavn(navn) {
  let s = String(navn || '').trim()
    .replace(/(\d{3}) (\d{3,4})(?!\d)/g, '$1_$2');   // 332 001 is 332_001
  const m = /^[^/]*\/[^.]*\.(.*)$/.exec(s);                // station/folder.
  const seg = (m ? m[1] : s).split('.');
  for (let i = seg.length - 1; i >= 0; i--) {
    if (/^(\+[^=]*=)?\d{3}_?\d{3,4}(?!\d)/.test(seg[i]))
      return seg.slice(i).join('_').replace(/(\p{L}) (\d)/gu, '$1$2');   // Plan 1 is Plan1
  }
  return null;
}

/* After the component code - RT601, JP400, SB500, OE500, 1QE01 - the rest
   of the tag is one part with underscores, as TFM writes it:
     RT601.SP.ADJ -> RT601.SP_ADJ    JP400.TW.AUTO -> JP400.TW_AUTO
   Without a component code it falls back to a short ending (_K, _Gn). */
const KOMPONENT = /^\d?\p{L}{1,4}\d{2,4}$/u;
function kompHale(sti, navn) {
  const d = sti.split('.');
  // The last code that is not the controller itself (OU001, OS001); with
  // none, the part right after the controller (RT in OU001.RT.SP.ADJ).
  const styring = x => /^O[US]\d+$/i.test(x);
  let i = d.findLastIndex((x, j) => j > 0 && KOMPONENT.test(x) && !styring(x));
  if (i < 0) { const c = d.findLastIndex(styring); if (c >= 0 && c + 1 < d.length) i = c + 1; }
  if (i >= 0 && d.length - i > 2) return [...d.slice(0, i + 1), d.slice(i + 1).join('_')].join('.');
  if (i >= 0) return sti;
  return haleINavn(navn) ? naboHale(sti) : sti;
}

/* Endings renamed per kind of component, as the station names them. One
   line per kind: the letters of the component code, then from=to pairs.
   The energy meter line is read off 43 Variabel exports: kWh, kW and Err on 76
   meters each, RT4 and RT5 for supply and return, DT for the difference,
   Volume in cubic metres and m3 for the flow in cubic metres per hour. */
const ORDLISTE_STD = 'OE: Energy=kWh, Power=kW, Flow=m3, FT=RT4, RT=RT5, TurTemp=RT4, ReturTemp=RT5, DiffTemp=DT, Volum=Volume, Err=Err';

/* The PX templates bind to fixed signal names, and each family
   has its own. Read off the module's 608 PX files:
   - freeTag: the TFM signal codes - A alarm, C output, D running, S start,
     KMD command, XS switch - and an energy meter linked freely (the station
     here has kWh, kW, m3, Volume, RT4, RT5, DT, Err).
   - statsbygg: the same codes; meters as MV1..MV6.
   - Beckhoff TC2: words - Drift, Feil, Start, Auto, AO; Energy, Power,
     TurTemp, ReturTemp, Flow on a meter.
   A line starting with * applies to every kind of component. */
const PX_MODULER = {
  freeTag: {navn: 'freeTag', liste: ORDLISTE_STD + '\n*: Gn=C, Err=A, Feil=A, Alm=A, Alarm=A, Drift=D, Start=S, Kmd=KMD'},
  statsbygg: {navn: T('Statsbygg (merkemanualen)', 'Statsbygg (their tag manual)'), liste: '*: Gn=C, Err=A, Feil=A, Alm=A, Alarm=A, Drift=D, Start=S, Kmd=KMD', statsbygg: true},
  tc2: {navn: 'Beckhoff TC2', liste: 'OE: kWh=Energy, kW=Power, RT4=TurTemp, RT5=ReturTemp, FT=TurTemp, RT=ReturTemp, DT=DiffTemp, m3=Flow\n*: D=Drift, Err=Feil, A=Feil, S=Start, Gn=AO, C=AO'},
  ingen: {navn: T('ingen', 'none'), liste: ''},
};
let ORD_CACHE = {k: null, kart: null};

const AGGREGAT_FABRIKAT = /swegon|\bgold\b|systemair|flexit|fl[äa]kt|\bciat\b|carrier|daikin|mitsubishi|climaveneta|aermec|trox|vallox|grundfos|wilo|kamstrup|danfoss|belimo/i;

/* Which family a site most likely is, when nobody has chosen: Statsbygg
   when the controllers carry a building number (111096_OUA01), Beckhoff's
   TC2 words when most of them are Beckhoff, freeTag otherwise. */
function pxForslag() {
  const enheter = (typeof S !== 'undefined' && S.devices) || [];
  if (typeof sbErAnlegg === 'function' && sbErAnlegg()) return 'statsbygg';
  // a unit that comes with its own controls has names of its own and says nothing about how the plant is named
  const vaare = enheter.filter(d => !AGGREGAT_FABRIKAT.test(`${d.vendor_name || ''} ${d.object_name || ''}`));
  const beck = vaare.filter(d => /beckhoff/i.test(d.vendor_name || '')).length;
  return vaare.length && beck / vaare.length > 0.5 ? 'tc2' : 'freeTag';
}

/* Statsbygg's own marks are made in nabo-statsbygg.js. */
function ordKart(tekst) {
  if (ORD_CACHE.k === tekst) return ORD_CACHE.kart;
  const kart = new Map();
  for (const linje of String(tekst || '').split(/\r?\n/)) {
    const m = /^\s*([\p{L}]+|\*)\s*:(.*)$/u.exec(linje);
    if (!m) continue;
    const par = new Map();
    for (const p of m[2].split(',')) {
      const [fra, til] = p.split('=').map(s => (s || '').trim());
      if (fra && til) par.set(fra.toLowerCase(), til);
    }
    // A later line for the same kind adds to it and wins: your own lines
    // come after the module's.
    if (par.size) kart.set(m[1].toUpperCase(), new Map([...(kart.get(m[1].toUpperCase()) || []), ...par]));
  }
  ORD_CACHE = {k: tekst, kart};
  return kart;
}
function brukOrdliste(sti, o) {
  const kart = ordKart(o.ordliste);
  if (!kart.size) return sti;
  const d = sti.split('.');
  const i = d.findLastIndex((x, j) => j > 0 && KOMPONENT.test(x) && !/^O[US]\d+$/i.test(x));
  if (i < 0 || i === d.length - 1) return sti;
  // The kind's own pairs win over the ones for every kind (*).
  const egen = kart.get(d[i].replace(/\d/g, '').toUpperCase()), alle = kart.get('*');
  const par = egen || alle ? new Map([...(alle || []), ...(egen || [])]) : null;
  if (!par) return sti;
  return [...d.slice(0, i + 1), ...d.slice(i + 1).map(x => par.get(x.toLowerCase()) ?? x)].join('.');
}

/* The name ends in a short code after an underscore: _K, _Gn, _SP, _Err. */
function haleINavn(navn) {
  return /_[\p{L}\d]{1,3}\s*$/u.test(String(navn || ''));
}

/* After the system number, the station's own folders go: the controller
   (OU001, OS001) and the floor (Plan1, Plan 2). A room point is then
   564.001.288.RT601.WSP - system, room, component - as Martin writes it. */
function utenMapper(sti) {
  const d = String(sti).split('.');
  const i = d.findIndex((p, j) => /^(\+[^=]*=)?\d{3}$/.test(p) && /^\d{3,4}$/.test(d[j + 1] || ''));
  if (i < 0) return sti;
  const rest = d.slice(i + 2).filter(p => !/^O[US]\d+$/i.test(p) && !/^Plan\s?\d+$/i.test(p));
  return rest.length ? [...d.slice(0, i + 2), ...rest].join('.') : sti;
}

/* How many leading parts every tag on a device shares with the others on it,
   taking the smallest over the devices: what can be cut everywhere without
   reaching into what makes two points different. */
function felleStart(rader) {
  const perEnhet = new Map();
  for (const x of rader) if (!x.system) {
    const b = x.grunn.split('.');
    const f = perEnhet.get(x.kilde);
    if (!f) { perEnhet.set(x.kilde, b); continue; }
    let i = 0;
    while (i < f.length && i < b.length - 1 && f[i] === b[i]) i++;
    f.length = i;
  }
  if (!perEnhet.size) return 0;
  return Math.min(...[...perEnhet.values()].map(f => f.length));
}

/* What stands in front of the systems in every tag: the prefix as a folder
   if you chose that, and the site name if you want it there. Cluster is not
   here: in the old generator it is the Citect cluster and has never been part of a Niagara
   tag - NABO keeps it only for the header .ini. */
function naboTopp(t, o) {
  const pref = o.prefMod === 'tag' ? t.prefiks : '';
  return [pref, o.foranAnlegg ? t.anleggsnavn : ''].map(x => String(x || '').trim().replace(/[\s.]+/g, '_'))
    .filter(Boolean).join('.');
}

/* A SYSTEM point is common to the whole controller: its name starts with
   SYSTEM. SYSTEM further in, as in 360.013.SYSTEM.Utekomp, belongs to that
   system and stays where it is. */
function erSystemNavn(navn) {
  return /^SYSTEM(?:[_.\-\s]|$)/i.test(String(navn || '').trim());
}

/* The last two folders joined with an underscore, for the points whose name
   ends in something like HB_KV: SYSTEM.OU001.HB.KV becomes SYSTEM.OU001.HB_KV. */
function naboHale(sti) {
  const biter = sti.split('.');
  if (biter.length < 2) return sti;
  return [...biter.slice(0, -2), biter.slice(-2).join('_')].join('.');
}

/* A point name through the regex and the template, or null when it does not
   fit - then the ordinary path is used, and the row says so. */
function normaliser(navn, o) {
  const c = normOppsett(o);
  if (!c.re) return null;
  const m = c.re.exec(String(navn || '').trim());
  if (!m || !m.groups) return null;
  const g = Object.assign({}, m.groups);
  if (g.funksjonskode) {
    const hel = c.kart.get(g.funksjonskode.toLowerCase());
    g.funksjonskode = hel || g.funksjonskode.split(/([_.])/).map(x => c.kart.get(x.toLowerCase()) || x).join('');
  }
  const sti = o.norm.mal.split('.')
    .map(del => del.replace(/\{(\w+)\}/g, (_, k) => g[k] ?? ''))
    .map(x => (naboSkilleRe(o) ? x.replace(naboSkilleRe(o), '.') : x).replace(/^\.+|\.+$/g, ''))
    .filter(Boolean).join('.');
  return sti ? {sti, g} : null;
}

/* ------------------------------------------------------------ one row */
function naboRad(p, t, o, anlegg, enhetNavn, rett, sbInn) {
  const type = VAR_TYPE[p.type];
  if (type === undefined) return null;
  rett = rett || {};
  const analog = type <= 2;
  const system = erSystemNavn(p.name);
  // SYSTEM points are not system-numbered, so the normalisation leaves them be.
  const norm = o.norm.paa && !system ? normaliser(p.name, o) : null;
  const topp = naboTopp(t, o);
  const smart = o.smart && !system && !norm ? smartNavn(p.name) : null;
  let stiRen = norm ? norm.sti : naboSti(smart ?? p.name, '', o);
  const grunn = stiRen;
  if (o.kuttN && !system && !smart) stiRen = kuttStart(stiRen, o.kuttN);
  if (!system && !norm) stiRen = brukOrdliste(stiRen, o);
  // the old generator's +PRE=360.001: the prefix glued to the system number. A SYSTEM
  // point has no system number and sits outside them all, so it goes bare.
  // It goes on the system number - the first part that is a number - so a
  // location in front, as VMS in VMS.639.001, stays in front of it.
  if (o.prefMod === 'pre' && t.prefiks && !system && !/\+[^.]*=/.test(stiRen)) {
    const biter = stiRen.split('.');
    const i = Math.max(0, biter.findIndex(b => /^\d/.test(b)));
    biter[i] = `+${t.prefiks}=${biter[i]}`;
    stiRen = biter.join('.');
  }
  stiRen = (topp ? topp + '.' : '') + stiRen;
  // A row's own choice wins; otherwise the site's rule, from the name.
  // A row's own choice wins; otherwise the site's rule.
  const hale = rett.hale ?? (o.haleAuto && !system);
  const stiHale = rett.hale === true ? naboHale(stiRen) : hale ? kompHale(stiRen, p.name) : stiRen;
  // The controller and floor folders go last, so the underscore rule above
  // could still see OU001 and find RT in OU001.RT.SP.DIFF.NATT.
  const stiNO = smart ? utenMapper(stiHale) : stiHale;
  // A Statsbygg site has its own marks. The tag as it is otherwise is what they are made from.
  const sb = o.pxModul === 'statsbygg' && typeof sbPunkt === 'function'
    ? sbPunkt(p, stiNO.replace(/(^|\.)\+[^.=]*=/, '$1'), (sbInn && sbInn.bygg) || t.prefiks, sbValg(stiNO, sbInn && sbInn.naboer)) : null;
  const stiAuto = sb ? sb.sti : stiNO;
  const sti = rett.sti ?? stiAuto;
  const sd = varSd((sb && sb.a) || p.description || '');
  const beskrAuto = sd.rest || p.name || '';
  const beskr = rett.beskr ?? beskrAuto;
  const enhetAuto = analog ? varEnhet(p.units) : '';
  const enhet = rett.enhet ?? enhetAuto;
  // No unit is a count or a state, never a fraction.
  const desAuto = analog ? (enhetAuto === 'null' ? 0 : (o.eu[euNokkel(enhetAuto)] ?? o.eu.EUDefault)) : 0;
  const des = rett.des ?? desAuto;
  const klasse = rett.klasse ?? sd.klasse;
  let tilstander = '';
  if (Array.isArray(p.state_text) && p.state_text.length) {
    tilstander = (type >= 3 && type <= 5)
      ? `0=${p.state_text[0] || 'Av'}|1=${p.state_text[1] || 'På'}`
      : p.state_text.map((s, i) => `${i + 1}=${s}`).join('|');
  }
  const biter = sti.split('.');
  // The alarm source is system.sub-component, as the old generator writes 310.02-JP40: it
  // starts at the system number (or SYSTEM), past any prefix or location.
  const fra = biter.findIndex(b => /^(\+[^=]*=)?\d/.test(b) || /^SYSTEM$/i.test(b));
  const del = fra >= 0 ? biter.slice(fra) : biter;
  if (del[0]) del[0] = del[0].replace(/^\+[^=]*=/, '');
  const kilde = klasse
    ? [anlegg, del.length >= 3 ? `${del[0]}.${del[1]}-${del[2]}` : sti].filter(Boolean).join(' ') : '';
  const trend = (rett.trend ?? sd.trend) ? `Interval|${o.trend}` : '';
  const sdKode = `SD${klasse || 0}${trend ? 'T' : '0'}`;
  // The code is written once, from Trend and Alarm; any code already in the
  // text, typed by hand or left in the plant, is taken out first.
  const beskrSd = `${sdKode} ${varUtenSd(beskr)}`.trim();
  const f = new Array(34).fill('');
  f[0] = 'BacnetNetwork'; f[1] = anlegg; f[2] = enhetNavn; f[3] = sti;
  f[4] = String(type); f[5] = String(p.instance ?? ''); f[6] = naboVerdi(p.value); f[7] = enhet;
  f[8] = String(des); f[9] = tilstander; f[10] = o.sdBeskr ? beskrSd : beskr; f[11] = trend;
  if (klasse) { f[12] = String(klasse); f[13] = beskr; f[14] = kilde; }
  f[30] = p.name || '';
  if (norm) { f[29] = norm.g.komponent || ''; f[33] = norm.g.funksjonskode || ''; }
  return {
    normert: o.norm.paa && !system ? !!norm : null, system,
    linje: f.map(x => String(x).replace(/[;\r\n]/g, ' ')).join(';'),
    sti, type, typeNavn: shortType(p.type), inst: p.instance, enhet, des,
    trend: !!trend, klasse, beskr, navn: p.name || '', harSd: sd.rest !== (p.description || '').trim(),
    hale: !!hale, stiRen, grunn, smart: !!smart, sdKode, beskrSd,
    ...(sb ? {merke: sti.replace(/\./g, '_'), fysisk: sb.c, merkeLest: sb.lest && sti === stiAuto, stiNO} : null),
    auto: {sti: stiAuto, beskr: beskrAuto, enhet: enhetAuto, des: desAuto, trend: sd.trend, klasse: sd.klasse},
    rett,
  };
}

function naboVerdi(v) {
  if (v === null || v === undefined || typeof v === 'object') return '';
  return typeof v === 'number' ? String(Math.round(v * 1e6) / 1e6) : String(v);
}

function enhetsfelt(kilde, t) {
  const o = naboInnst();
  let navn = String((o.navn[devNokkel(kilde)] ?? kilde.auto) || '').trim();
  const pref = o.prefMod === 'ingen' ? '' : (t.prefiks || '').trim();
  if (pref && navn.toLowerCase().startsWith(pref.toLowerCase()))
    navn = navn.slice(pref.length).replace(/^[._\-\s]+/, '');
  navn = navn.replace(/[\s\-.]+/g, '_');
  // No prefix is a choice, not a mistake: the device is then just its name.
  return pref ? `${pref}.${navn}` : navn;
}

/* Every row of every included device, with what is wrong with it. */
function naboResultat() {
  const t = tagInnstillinger();
  const o = naboInnst();
  const anlegg = (t.anleggsnavn || '').trim();
  const rader = [];
  let hoppet = 0;
  const sbInn = o.pxModul === 'statsbygg' && typeof sbNaboer === 'function'
    ? {bygg: SB_BYGG.test((t.prefiks || '').trim()) ? t.prefiks.trim() : sbByggnummer(NABO.kilder.filter(k => !k.av)), naboer: null} : null;
  // Two devices that end up with the same name would be one device in the import.
  const navnBrukt = new Map();
  for (const k of NABO.kilder) if (!k.av) {
    const e = enhetsfelt(k, t);
    navnBrukt.set(e, (navnBrukt.get(e) || 0) + 1);
  }
  for (const k of NABO.kilder) {
    if (k.av) continue;
    k._dupMerket = false;
    const enhetNavn = enhetsfelt(k, t);
    const sett = new Map();
    const objekter = new Set();
    // Their marks say what the other signals of the same component make of it, so the tags are read once first.
    if (sbInn) sbInn.naboer = sbNaboer(k.punkter.map(p => naboRad(p, t, o, anlegg, enhetNavn, null)?.stiNO || ''));
    for (const p of k.punkter) {
      const key = naboKey(k, p);
      const r = naboRad(p, t, o, anlegg, enhetNavn, o.rett[key], sbInn);
      if (!r) { hoppet++; continue; }
      r.kilde = k; r.enhetNavn = enhetNavn; r.feil = []; r.adv = []; r.key = key;
      if (!r.navn) r.feil.push(T('Mangler objektnavn', 'No object name'));
      if (sett.has(r.sti)) {
        r.feil.push(T('Samme tag finnes alt på denne enheten', 'The same tag already exists on this device'));
        sett.get(r.sti).feil.push(T('Samme tag finnes to ganger', 'The same tag appears twice'));
      } else sett.set(r.sti, r);
      const ob = `${r.type}:${r.inst}`;
      if (objekter.has(ob)) r.feil.push(T('Samme objekt (type og instans) finnes to ganger', 'The same object (type and instance) appears twice'));
      objekter.add(ob);
      // Said once per device, on its first row: on every row it was 1379 red marks for six controllers.
      if (navnBrukt.get(enhetNavn) > 1 && !k._dupMerket) { r.feil.push(T('En annen enhet får samme device-navn', 'Another device gets the same device name')); k._dupMerket = true; }
      // No warning for a short path: a controller's own points (.avDTempHeat01)
      // never follow the plant's naming, and nothing can be done about them here.
      if (r.normert === false) r.adv.push(T('Passer ikke normaliseringen, vanlig sti brukt', 'Does not fit the normalisation, plain path used'));
      // + and = are the old generator's own +01=360.001 format; Niagara escapes them and the import expects it.
      const rare = [...new Set((r.sti.match(/[^A-Za-z0-9_.$+=]/g) || []))];
      if (rare.length) r.adv.push(T(`Niagara må escape ${rare.map(c => c === ' ' ? 'mellomrom' : c).join(' ')}`,
                                    `Niagara has to escape ${rare.map(c => c === ' ' ? 'space' : c).join(' ')}`));
      // A tag suggested from the description (nabo-fasit.js), when there is one.
      r.forslag = typeof naboForslag === 'function' && !r.rett.sti && !r.merke ? naboForslag(r) : null;
      rader.push(r);
    }
  }
  const globalt = [];
  if (t.prefiks && t.prefiks.length > PREFIKS_MAKS)
    globalt.push(T(`Prefikset er over ${PREFIKS_MAKS} tegn`, `The prefix is over ${PREFIKS_MAKS} characters`));
  const usikre = NABO.kilder.filter(k => !k.av && k.usikker && !o.navn[devNokkel(k)]).length;
  if (usikre) globalt.push(T(`${usikre} ${usikre === 1 ? 'enhet har' : 'enheter har'} et device-navn som må sjekkes`,
                             `${usikre} ${usikre === 1 ? 'device has' : 'devices have'} a device name to check`));
  if (sbInn && rader.some(x => /^AAAAAA/.test(x.merke || '')))
    globalt.push(T('Byggnummeret mangler. Det er seks siffer og står først i hvert merke', 'The building number is missing. It is six digits and comes first in every mark'));
  if (o.norm.paa && normOppsett(o).feil) globalt.push(T('Regex-feil i normaliseringen', 'Regex error in the normalisation'));
  return {rader, hoppet, globalt, t, o, anlegg};
}

/* ------------------------------------------------------------ sources */
function naboAnleggKilder() {
  const ut = [];
  for (const d of S.devices) {
    const pts = S.cache[d.address];
    if (!pts || !pts.length) continue;
    if (d.protocol === 'modbus' || d.protocol === 'knx') continue;          // the files are for BACnet: a register or a group address has no object in them
    ut.push({id: 'a:' + d.address + ':' + d.device_instance, type: 'anlegg',
             auto: String(d.object_name || d.device_instance), fil: d.address,
             instans: d.device_instance, punkter: pts});
  }
  return ut;
}

function oppdaterKilder() {
  const ede = NABO.kilder.filter(k => k.type === 'ede');
  const av = new Set(NABO.kilder.filter(k => k.av).map(k => k.id));
  // A device that has not been read again keeps its object: the rows worked out earlier point at it.
  const forrige = new Map(NABO.kilder.map(k => [k.id, k]));
  NABO.kilder = [...naboAnleggKilder().map(k => { const g = forrige.get(k.id); return g && g.punkter === k.punkter && g.auto === k.auto ? g : k; }), ...ede];
  NABO.kilder.forEach(k => { k.av = av.has(k.id); });
}

/* EDE files arrive as Windows-1252 from older tools and UTF-8 from newer. */
async function lesTekst(fil) {
  const buf = await fil.arrayBuffer();
  try { return new TextDecoder('utf-8', {fatal: true}).decode(buf).replace(/^\uFEFF/, ''); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
}

const EDE_ENHET_NAVN = (() => {
  const m = {};
  for (const [navn, kode] of Object.entries(EDE_UNIT))
    if (m[kode] === undefined || (m[kode] !== m[kode].toLowerCase() && navn === navn.toLowerCase())) m[kode] = navn;
  return m;
})();

function lesStateTexts(tekst) {
  const m = new Map();
  for (const l of tekst.split(/\r?\n/)) {
    if (!l.trim() || l.trim().startsWith('#')) continue;
    const f = splitCsvLine(l);
    const n = parseInt(f[0], 10);
    if (!isNaN(n)) m.set(n, f.slice(1).map(x => x.trim()).filter((x, i, a) => x || a.slice(i).some(Boolean)));
  }
  return m;
}

/* An EDE file as NABO needs it: every column it carries, grouped per device
   (one file can hold several), with the project name as the device's name. */
function lesEdeFil(tekst, filnavn, tilstander) {
  const linjer = tekst.split(/\r?\n/).filter(l => l.trim() !== '');
  const hi = linjer.findIndex(l => /object-name/i.test(l) && /object-type/i.test(l));
  if (hi < 0) return {error: T(`${filnavn}: fant ikke EDE-overskriften`, `${filnavn}: no EDE header found`)};
  const prosjekt = (linjer.slice(0, hi).map(splitCsvLine).find(f => /^PROJECT_NAME$/i.test((f[0] || '').trim())) || [])[1] || '';
  const head = splitCsvLine(linjer[hi]).map(h => h.replace(/^#\s*/, '').trim().toLowerCase());
  const kol = n => head.findIndex(h => h === n || h.startsWith(n));
  const i = {navn: kol('object-name'), type: kol('object-type'), inst: kol('object-instance'),
             beskr: kol('description'), dev: kol('device-object-instance'), verdi: kol('present-value-default'),
             st: kol('state-text-reference'), enhet: kol('unit-code')};
  const enheter = new Map();
  for (const l of linjer.slice(hi + 1)) {
    if (l.trim().startsWith('#')) continue;
    const f = splitCsvLine(l);
    const typeNavn = EDE_TYPE_NAME[(f[i.type] || '').trim()] || (f[i.type] || '').trim().toLowerCase();
    const inst = parseInt((f[i.inst] || '').trim(), 10);
    if (!typeNavn || isNaN(inst)) continue;
    const dev = i.dev >= 0 ? (f[i.dev] || '').trim() : '';
    const ref = i.st >= 0 ? parseInt(f[i.st], 10) : NaN;
    const kode = i.enhet >= 0 ? parseInt(f[i.enhet], 10) : NaN;
    if (!enheter.has(dev)) enheter.set(dev, []);
    enheter.get(dev).push({
      type: typeNavn, instance: inst, objid: `${typeNavn},${inst}`,
      name: (f[i.navn] || '').trim(),
      description: i.beskr >= 0 ? (f[i.beskr] || '').trim() : '',
      units: isNaN(kode) ? null : (EDE_ENHET_NAVN[kode] || null),
      value: i.verdi >= 0 ? (f[i.verdi] || '').trim() : '',
      state_text: !isNaN(ref) && tilstander && tilstander.get(ref) ? tilstander.get(ref) : null,
    });
  }
  const flere = enheter.size > 1;
  return {kilder: [...enheter].map(([dev, punkter]) => {
    const n = devicenavnFor(dev, !flere && prosjekt.trim());
    return {id: `e:${filnavn}:${dev}`, type: 'ede', fil: filnavn, instans: dev || null, punkter,
            auto: n.navn || navnFraFil(filnavn) || (dev ? `Device${dev}` : filnavn.replace(/\.csv$/i, '').replace(/[_ ]EDE$/i, '')),
            usikker: !n.navn, hvor: n.hvor || (navnFraFil(filnavn) ? T('fra filnavnet', 'from the file name') : '')};
  })};
}

/* The device field is where the old generator goes wrong, so this is careful about it. An
   instance NABE has seen on a plant gives the controller's own name. A project
   name that is one word is the device name in NABE's and Beckhoff's exports;
   one with spaces is a project title. Otherwise it is left for you to fill in
   - flagged, rather than guessed from the file name as the old generator does. */
function devicenavnFor(inst, prosjekt) {
  if (inst) {
    const d = S.devices.find(x => String(x.device_instance) === String(inst) && x.object_name);
    if (d) return {navn: d.object_name, hvor: T('fra anlegget', 'from the plant')};
    for (const s of Object.values(MINNE || {})) {
      const e = (s.enheter || []).find(x => String(x.device_instance) === String(inst) && x.object_name);
      if (e) return {navn: e.object_name, hvor: T('fra anleggsminnet', 'from the site memory')};
    }
  }
  if (prosjekt && !/\s/.test(prosjekt)) return {navn: prosjekt, hvor: 'PROJECT_NAME'};
  return {navn: '', hvor: ''};
}

/* A Variabel file read back - what Niagara got last time. the old generator writes it with
   no quoting, so a plain split is the honest parser. */
function lesVariabel(tekst, fil) {
  const rader = tekst.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.startsWith('BacnetNetwork;')).map(l => l.split(';'));
  return rader.length ? {fil, rader} : null;
}

/* What a file name says about the device once the EDE and the dates are
   gone: GR.1A.04_EDE -> GR.1A.04, ABC1_434001OU001_EDE -> ABC1_434001OU001.
   Device1234_2026-10-23_EDE says nothing, and the old generator's ABC.2026_10_23 shows why
   that must not become the name. */
function navnFraFil(filnavn) {
  // Whole parts only: EDE, dates, versions and copies go; what is left is the name.
  const bort = /^(EDE|v\d+|\(\d+\)|utdatert|fixed|ny|gammel|kopi|Device\d*|\d{4}-?\d{2}-?\d{2}|\d{8})$/i;
  const deler = String(filnavn || '').replace(/\.(csv|txt)$/i, '').split(/[_\s,;]+/).filter(d => d && !bort.test(d) && !/^(filer?|eksport|export)$/i.test(d));
  // Nothing but numbers left is an instance or a system, not a device name.
  return deler.length && !deler.every(d => /^[\d.]+$/.test(d)) ? deler.join('_') : '';
}

async function leggTilFiler(filer) {
  const liste = [...filer];
  const basis = n => n.replace(/_(EDE|StateTexts|ObjTypes|Units|TagSettings)\.csv$/i, '').toLowerCase();
  const tilst = new Map();
  for (const f of liste.filter(f => /_StateTexts\.csv$/i.test(f.name)))
    tilst.set(basis(f.name), lesStateTexts(await lesTekst(f)));
  let n = 0, pkt = 0;
  for (const f of liste) {
    if (/\.ini$/i.test(f.name)) { await lesIniFil(f); continue; }
    if (/_(StateTexts|ObjTypes|Units|TagSettings)\.csv$/i.test(f.name)) continue;
    if (!/\.(csv|txt)$/i.test(f.name)) continue;
    const tekst = await lesTekst(f);
    if (/^\uFEFF?BacnetNetwork;/.test(tekst)) {
      NABO.fasit = lesVariabel(tekst, f.name);
      NABO.visning = 'diff';
      toast(T(`${f.name} lest inn til sammenligning`, `${f.name} read in for comparison`));
      continue;
    }
    const r = lesEdeFil(tekst, f.name, tilst.get(basis(f.name)));
    if (r.error) { toast(r.error, true); continue; }
    for (const k of r.kilder) {
      NABO.kilder = NABO.kilder.filter(x => x.id !== k.id);
      NABO.kilder.push(k); n++; pkt += k.punkter.length;
    }
  }
  if (n) toast(T(`${n} ${n === 1 ? 'enhet' : 'enheter'} lagt til fra EDE · ${pkt} punkter`,
                 `${n} ${n === 1 ? 'device' : 'devices'} added from EDE · ${pkt} points`));
  tegnNabo();
}

/* ------------------------------------------------------ the header .ini */
function lesIni(tekst) {
  const seksjoner = [];
  let cur = null;
  for (const l of tekst.split(/\r?\n/)) {
    const s = /^\s*\[(.+)\]\s*$/.exec(l);
    if (s) { cur = {navn: s[1], par: []}; seksjoner.push(cur); continue; }
    const kv = /^([^=;#]+)=(.*)$/.exec(l);
    if (kv && cur) cur.par.push([kv[1].trim(), kv[2]]);
  }
  return seksjoner;
}
function iniVerdi(sek, s, k) {
  const x = sek.find(a => a.navn.toLowerCase() === s.toLowerCase());
  const p = x && x.par.find(([kk]) => kk.toLowerCase() === k.toLowerCase());
  return p ? p[1] : undefined;
}

async function lesIniFil(fil) {
  const tekst = await lesTekst(fil);
  const sek = lesIni(tekst);
  if (!sek.length) { toast(T('Fant ingen innstillinger i fila', 'No settings found in the file'), true); return; }
  const patch = {};
  // Cluster is the old generator's Citect cluster. It is kept for the round trip and does
  // not touch the Niagara tags.
  const a = iniVerdi(sek, 'Generator', 'Anleggsnavn'), p = iniVerdi(sek, 'Generator', 'Prefix'),
        c = iniVerdi(sek, 'Generator', 'Cluster');
  if (a !== undefined) patch.anleggsnavn = a.trim();
  if (p !== undefined) patch.prefiks = p.trim();
  if (c !== undefined) patch.cluster = c.trim();
  const eu = {};
  for (const k of Object.keys(EU_STD)) {
    const v = iniVerdi(sek, 'EngineeringUnits', k);
    if (v !== undefined && !isNaN(parseInt(v, 10))) eu[k] = parseInt(v, 10);
  }
  const trend = iniVerdi(sek, 'Trend', 'SamplerPeriode');
  lagreNabo({eu: Object.assign({}, EU_STD, eu), ini: tekst,
             ...(trend && /^\d\d:\d\d:\d\d$/.test(trend.trim()) ? {trend: trend.trim()} : {})});
  if (Object.keys(patch).length) await lagreTagging(patch);
  toast(T(`Innstillinger hentet fra ${fil.name}`, `Settings taken from ${fil.name}`));
  tegnNabo();
}

/* Written back in the old generator's own layout and encoding, with every section NABO does
   not know left exactly as it was - KNX, Mapper and the rest stay the old generator's. */
function lagIni() {
  const t = tagInnstillinger();
  const o = naboInnst();
  const sek = lesIni(o.ini || '[Generator]\n[Innstillinger]\n[Trend]\n[EngineeringUnits]\n');
  const sett = (s, k, v) => {
    let x = sek.find(a => a.navn.toLowerCase() === s.toLowerCase());
    if (!x) { x = {navn: s, par: []}; sek.push(x); }
    const p = x.par.find(([kk]) => kk.toLowerCase() === k.toLowerCase());
    if (p) p[1] = String(v); else x.par.push([k, String(v)]);
  };
  sett('Generator', 'Anleggsnavn', t.anleggsnavn || '');
  sett('Generator', 'Prefix', t.prefiks || '');
  sett('Generator', 'Cluster', t.cluster || '');
  sett('Trend', 'SamplerPeriode', o.trend);
  for (const [k, v] of Object.entries(o.eu)) sett('EngineeringUnits', k, v);
  const tekst = sek.map(s => `[${s.navn}]\r\n` + s.par.map(([k, v]) => `${k}=${v}`).join('\r\n')).join('\r\n') + '\r\n';
  // the old generator reads the file as Windows-1252; æøå and ° are single bytes there.
  const bytes = new Uint8Array(tekst.length);
  for (let i = 0; i < tekst.length; i++) {
    const c = tekst.charCodeAt(i);
    bytes[i] = c < 256 ? c : 63;
  }
  naboLagre('NABO-oppsett.ini', bytes, 'text/plain');
  toast(T(`NABO-oppsett.ini lagret i ${mappeNavn()}`, `NABO-oppsett.ini saved in ${mappeNavn()}`));
}

/* -------------------------------------------------------- where files go
   One queue for every file NABO writes, so several files land in order and
   a download never overtakes a save. */
let LAGRE_KO = Promise.resolve();
function naboLagre(navn, data, type) {
  LAGRE_KO = LAGRE_KO.then(() => lagreEn(navn, data, type)).catch(() => {});
  return LAGRE_KO;
}
async function lagreEn(navn, data, type) {
  /* Downloads too is written by the server, into the real Downloads folder.
     A download from the page is only the fallback: NABE's own window lets
     none through unless told to, and then the file just never appears. */
  if (!NABO.mapperInfo) await hentMapper();
  const mappe = naboInnst().mappe || (NABO.mapperInfo && NABO.mapperInfo.nedlastinger) || '';
  if (!mappe) {
    lastNedBytes(data, navn, type);
    await new Promise(r => setTimeout(r, 350));   // the browser drops downloads fired together
    return;
  }
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  try {
    const d = await api('/api/lagre', {mappe, navn, data: btoa(bin)});
    if (d.status !== 'done') throw new Error(d.error || '?');
    NABO.sistLagret = d.sti;
    visLagret();
  } catch (e) {
    toast(T(`Fikk ikke lagret i mappa (${e.message}). Lastet ned i stedet.`,
            `Could not save in the folder (${e.message}). Downloaded instead.`), true);
    lastNedBytes(data, navn, type);
  }
}
function mappeNavn() {
  const m = naboInnst().mappe;
  if (!m) return T('Nedlastinger', 'Downloads');
  if (NABO.mapperInfo && m === NABO.mapperInfo.eksport) return T('Eksportmappa', 'Export folder');
  return m.split(/[\\/]/).filter(Boolean).pop() || m;
}
function visLagret() {
  const b = $('naboVis');
  if (!b || !NABO.sistLagret) return;
  b.hidden = false;
  b.title = NABO.sistLagret;
}
async function hentMapper() {
  try { NABO.mapperInfo = await (await fetch('/api/mapper')).json(); } catch { NABO.mapperInfo = null; }
  fyllMapper();
}
function fyllMapper() {
  const s = $('naboMappe');
  if (!s) return;
  const o = naboInnst();
  const info = NABO.mapperInfo || {};
  const valg = [['', T('Nedlastinger', 'Downloads'), info.nedlastinger || '']];
  if (info.eksport) valg.push([info.eksport, T('Eksportmappa', 'Export folder'), info.eksport]);
  for (const m of o.mapper) if (m && !valg.some(v => v[0] === m)) valg.push([m, m.split(/[\\/]/).filter(Boolean).pop() || m, m]);
  if (o.mappe && !valg.some(v => v[0] === o.mappe)) valg.push([o.mappe, o.mappe.split(/[\\/]/).pop(), o.mappe]);
  s.innerHTML = valg.map(([v, l, t]) => `<option value="${esc(v)}" title="${esc(t)}">${esc(l)}</option>`).join('')
    + `<option value="__velg">${T('Velg mappe…', 'Choose folder…')}</option>`;
  s.value = o.mappe;
  s.title = o.mappe || info.nedlastinger || '';
}
async function velgMappe() {
  const o = naboInnst();
  const start = o.mappe || (NABO.mapperInfo && NABO.mapperInfo.eksport) || '';
  let valgt = null;
  try {
    if (window.pywebview && window.pywebview.api && window.pywebview.api.velg_mappe) {
      valgt = await window.pywebview.api.velg_mappe(start);
    } else {
      toast(T('Velg mappa i dialogen som åpnes', 'Choose the folder in the dialog that opens'));
      const d = await api('/api/velg-mappe', {sti: start});
      valgt = d.mappe;
    }
  } catch { /* closed or not available */ }
  if (valgt) lagreNabo({mappe: valgt, mapper: [valgt, ...o.mapper.filter(m => m !== valgt)].slice(0, 4)});
  fyllMapper();
}

function lastNedBytes(data, navn, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], {type}));
  a.download = navn;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* What changed between the file Niagara got and what NABO would write now.
   Devices are paired by the objects they share, not by name: a device that
   was named after the EDE file last time is still the same controller. */
const DIFF_FELT = [[3, ['Tag', 'Tag']], [7, ['Måleenhet', 'Unit']], [8, ['Desimaler', 'Decimals']],
  [9, ['Tilstander', 'States']], [10, ['Beskrivelse', 'Description']], [11, ['Trend', 'Trend']],
  [12, ['Alarmklasse', 'Alarm class']]];

function naboDiff(r) {
  const fasit = NABO.fasit;
  if (!fasit) return null;
  const nokkel = f => `${f[4]}:${f[5]}`;
  const naa = r.rader.map(x => ({x, f: x.linje.split(';')}));
  const gruppe = (liste, dev) => {
    const m = new Map();
    for (const e of liste) { const d = dev(e); if (!m.has(d)) m.set(d, new Map()); m.get(d).set(nokkel(e.f || e), e); }
    return m;
  };
  const filDev = gruppe(fasit.rader, f => f[2]);
  const naaDev = gruppe(naa, e => e.x.enhetNavn);
  const par = new Map();   // NABO device -> file device
  // Twin air handlers have the very same object numbers, so the name decides first, then equal tags,
  // and only then how many objects the two have in common. Each device in the file is used once.
  const mulig = [];
  for (const [fd, fm] of filDev) for (const [nd, nm] of naaDev) {
    let felles = 0, tagger = 0;
    let tekster = 0;
    for (const [key, f] of fm) { const e = nm.get(key); if (e) { felles++; if (e.f[3] === f[3]) tagger++; if (f[10] && e.f[10] === f[10]) tekster++; } }
    // Object numbers start at zero everywhere, so they alone do not make two devices the same one.
    if (felles && (fd === nd || tagger || tekster >= felles * 0.3)) mulig.push([fd === nd ? 1 : 0, tagger, felles, fd, nd]);
  }
  mulig.sort((x, y) => y[0] - x[0] || y[1] - x[1] || y[2] - x[2]);
  const brukt = new Set();
  for (const [, , , fd, nd] of mulig) if (!par.has(nd) && !brukt.has(fd)) { par.set(nd, fd); brukt.add(fd); }
  const ut = {nye: [], endret: [], borte: [], like: 0, omdopt: []};
  const sett = new Set();
  for (const [nd, nm] of naaDev) {
    const fd = par.get(nd);
    if (fd && fd !== nd) ut.omdopt.push([fd, nd]);
    const fm = fd ? filDev.get(fd) : null;
    for (const [key, e] of nm) {
      const gml = fm && fm.get(key);
      if (!gml) { ut.nye.push(e.x); continue; }
      sett.add(fd + '|' + key);
      const diff = DIFF_FELT.filter(([i]) => (gml[i] || '') !== (e.f[i] || ''))
        .map(([i, navn]) => ({navn: T(...navn), fra: gml[i] || '', til: e.f[i] || ''}));
      if (diff.length) ut.endret.push({x: e.x, diff}); else ut.like++;
    }
  }
  for (const [fd, fm] of filDev) for (const [key, f] of fm) if (!sett.has(fd + '|' + key)) ut.borte.push(f);
  return ut;
}

/* ------------------------------------------------------------ export */
function stempel() {
  const n = new Date(), to = x => String(x).padStart(2, '0');
  return `${n.getFullYear()}-${to(n.getMonth() + 1)}-${to(n.getDate())} ${to(n.getHours())}${to(n.getMinutes())}${to(n.getSeconds())}`;
}

function eksporterVariabel(bare) {
  const r = naboResultat();
  if (bare) r.rader = bare;
  const feil = r.rader.filter(x => x.feil.length).length;
  if (!r.rader.length) { toast(T('Ingen punkter å eksportere', 'No points to export'), true); return; }
  /* A file with errors in it is the import's problem an hour later on site. The
     first click shows what is wrong; a second within a few seconds means
     you have looked and want it anyway. */
  if (feil && !(NABO.bekreft && Date.now() - NABO.bekreft < 6000)) {
    NABO.bekreft = Date.now();
    if (!bare) { NABO.visning = 'var'; NABO.filter = 'adv'; tegnNabo(); }
    const b = $('naboVar');
    if (b && !bare) {
      b.classList.add('fare');
      b.textContent = T(`Eksporter likevel (${feil} med feil)`, `Export anyway (${feil} with errors)`);
      setTimeout(() => {
        const k = $('naboVar');
        if (k) { k.classList.remove('fare'); k.textContent = T('Lag Variabel-fil', 'Make Variabel file'); }
      }, 6000);
    }
    toast(T(`${feil} rader har feil. Se gjennom, eller klikk igjen for å eksportere likevel.`,
            `${feil} rows have errors. Look them over, or click again to export anyway.`), true);
    return;
  }
  NABO.bekreft = 0;
  const b0 = $('naboVar');
  if (b0) { b0.classList.remove('fare'); b0.textContent = T('Lag Variabel-fil', 'Make Variabel file'); }
  const tid = stempel();
  const ren = s => s.replace(/[\\/:*?"<>|]/g, '_');
  const grupper = NABO.perEnhet
    ? [...new Set(r.rader.map(x => x.enhetNavn))].map(e => [e, r.rader.filter(x => x.enhetNavn === e)])
    : [['', r.rader]];
  grupper.forEach(([e, rader]) => {
    const dev = e ? (e.includes('.') ? e.split('.').slice(1).join('.') : e) : '';
    const navn = ren([r.t.prefiks, 'Variabel', r.anlegg, tid, dev, bare ? 'endringer' : ''].filter(Boolean).join(' ') + '.csv');
    naboLagre(navn, '\uFEFF' + rader.map(x => x.linje.replace(/[\t\v\f]+/g, ' ').replace(/ {2,}(?=\||;|$)/g, ' ')).join('\r\n') + '\r\n', 'text/csv;charset=utf-8');
  });
  if (typeof naboHuskFil === 'function') naboHuskFil();
  toast(T(`Variabel-fil laget: ${r.rader.length} punkter fra ${new Set(r.rader.map(x => x.kilde)).size} enheter`
          + (feil ? ` · ${feil} med feil` : '') + ` → ${mappeNavn()}`,
          `Variabel file made: ${r.rader.length} points from ${new Set(r.rader.map(x => x.kilde)).size} devices`
          + (feil ? ` · ${feil} with errors` : '') + ` → ${mappeNavn()}`), !!feil);
  naboFigur('vink');
  const hus = $('naboHus');
  if (hus) { hus.classList.add('puff'); setTimeout(() => hus.classList.remove('puff'), 1600); }
  const t = new Date().getHours();
  if (t >= 22 || t < 5) {
    // Working late: the lights are on next door.
    [hus, $('naboHusStor')].forEach(x => { if (x) { x.classList.add('lys'); setTimeout(() => x.classList.remove('lys'), 6000); } });
    naboSier(T('Lys i vinduet hos naboen. Legg deg snart.', 'Lights on next door. Go to bed soon.'));
  }
  if (!feil && !loadPrefs().nabo?.forsteFil) { lagreNabo({forsteFil: Date.now()}); naboKonfetti(); }
  if (typeof blikk === 'function') blikk(2.4, 0, 1200);
  if (typeof tell === 'function') { tell('nabo'); tell('varfil'); }
  if (typeof nabeSier === 'function' && !feil) setTimeout(() => nabeSier(
    T('Naboen har levert. Pent arbeid, egentlig.', 'The neighbour delivered. Decent work, actually.'), 'fornoyd', 'nabo-levert'), 900);
}

/* EDE out for each included device, in the layout NABE's own export uses. */
function eksporterEde() {
  const kilder = NABO.kilder.filter(k => !k.av);
  if (!kilder.length) { toast(T('Ingen enheter valgt', 'No devices selected'), true); return; }
  const f = v => String(v ?? '').replace(/[;\r\n]+/g, ' ').trim();
  const KOL = 16;
  const pad = (felt) => { const u = felt.slice(); while (u.length < KOL) u.push(''); return u.join(';'); };
  const n = new Date(), to = x => String(x).padStart(2, '0');
  const tid = `${to(n.getDate())}.${to(n.getMonth() + 1)}.${n.getFullYear()} ${to(n.getHours())}:${to(n.getMinutes())}`;
  const dato = n.toISOString().slice(0, 10);
  const t = tagInnstillinger();
  const o = naboInnst();
  // With SD codes on, the description is the one in the table, code in front.
  const sb = o.pxModul === 'statsbygg' && typeof sbBeskrivelse === 'function';
  const rader = o.sdBeskr || sb ? new Map(naboResultat().rader.map(x => [x.key, x])) : null;
  const beskrivelse = (k, p) => {
    const x = rader && rader.get(naboKey(k, p));
    if (x && sb) return sbBeskrivelse({a: x.beskr, b: x.merke, c: x.fysisk}, o.sbLaast);
    return x ? x.beskrSd : p.description;
  };
  // Statsbygg: the file says what the controller should say, mark in Object Name.
  const navnet = (k, p) => { const x = sb && !o.sbLaast && rader.get(naboKey(k, p)); return x && x.merke ? x.merke : p.name; };
  let i = 0;
  for (const k of kilder) {
    const st = buildStateTexts(k.punkter);
    const navn = enhetsfelt(k, t).split('.').slice(1).join('.');
    const linjer = [
      pad(['#Engineering-Data-Exchange']), pad(['PROJECT_NAME', f(navn)]),
      pad(['TIMESTAMP_OF_LAST_CHANGE', tid]), pad(['AUTHOR_OF_LAST_CHANGE', 'NABO']),
      pad(['VERSION_OF_LAYOUT', '2.2']),
      ['#mandatory', 'mandatory', 'mandatory', 'mandatory', 'mandatory',
       ...Array.from({length: KOL - 5}, () => 'optional')].join(';'),
      ['# keyname', 'device-object-instance', 'object-name', 'object-type', 'object-instance',
       'description', 'present-value-default', 'min-present-value', 'max-present-value', 'settable',
       'supports COV', 'hi-limit', 'low-limit', 'state-text-reference', 'unit-code',
       'vendor-specific-address'].join(';'),
    ];
    for (const p of k.punkter) {
      linjer.push(pad([`OBJECT_${String(p.type).toUpperCase().replace(/-/g, '_')}:${p.instance}`,
        k.instans ?? '', f(navnet(k, p)), EDE_OBJ_TYPE[p.type] ?? '', p.instance ?? '', f(beskrivelse(k, p)),
        '', '', '', p.writable ? 'Y' : 'N', '', '', '', st.ref.get(p.objid) ?? '', EDE_UNIT[p.units] ?? '']));
    }
    // Without an instance the device's name stands in, so two such devices never share a file name.
    const basis = k.instans ? `Device${k.instans}_${dato}` : `${(navn || 'Device').replace(/[\\/:*?"<>|\s]/g, '_')}_${dato}`;
    const filer = [[linjer.join('\r\n') + '\r\n', `${basis}_EDE.csv`]];
    if (st.tabell.length) {
      const sl = ['#State Text Reference', '#Reference Number;Text 1 or Inactive-Text;Text 2 or Active-Text'];
      st.tabell.forEach((x, j) => sl.push([j + 1, ...x.map(f)].join(';')));
      filer.push([sl.join('\r\n') + '\r\n', `${basis}_StateTexts.csv`]);
    }
    for (const [tekst, fn] of filer) { naboLagre(fn, tekst, 'text/csv;charset=utf-8'); i++; }
  }
  toast(T(`EDE for ${kilder.length} ${kilder.length === 1 ? 'enhet' : 'enheter'} → ${mappeNavn()}`,
          `EDE for ${kilder.length} ${kilder.length === 1 ? 'device' : 'devices'} → ${mappeNavn()}`));
}

/* ------------------------------------------------------------ the view */
/* NABO is NABE's little brother: same factory, rounder model, a visor
   instead of two eyes, and always at his keyboard. The class names are
   the ones the house had, so sleeping, waking, knocking and the seasons
   carry over: nabo-hus is the head, nabo-tak the antenna, nabo-roeyk the
   sparks off it. */
const NABO_SVG = `<svg class="nabo-fig" viewBox="0 0 32 32" aria-hidden="true">
  <g class="nabo-hode">
    <path class="nabo-tak" d="M18.6 7.6q1.2-3.4 4.4-4"/>
    <circle class="nabo-pipe" cx="23.4" cy="3.5" r="1.3"/>
    <g class="nabo-flagg"><path d="M23.4 3.5V-1.6"/><rect x="23.4" y="-1.6" width="4.4" height="3"/><path class="kryss" d="M23.4 -.1h4.4M24.9-1.6v3"/></g>
    <path class="nabo-hus" d="M7.6 15.4a8.4 8.4 0 0 1 16.8 0v4.4a3.4 3.4 0 0 1-3.4 3.4H11a3.4 3.4 0 0 1-3.4-3.4z"/>
    <path class="nabo-sno" d="M8.4 12.6a8.4 8.4 0 0 1 15.2 0"/>
    <rect class="nabo-visir" x="10" y="12.4" width="12" height="5.2" rx="2.6"/>
    <g class="nabo-oyne"><rect x="11.8" y="13.8" width="2.6" height="2" rx=".9"/><rect x="17.6" y="13.8" width="2.6" height="2" rx=".9"/></g>
    <path class="nabo-munn" d="M14.7 20.2h2.6"/>
  </g>
  <path class="nabo-tast" d="M3.6 24.6h24.8l1.8 4.6H1.8z"/>
  <path class="nabo-taster" d="M5.6 26.9h2M9.6 26.9h2M13.6 26.9h4.8M20.4 26.9h2M24.4 26.9h2"/>
  <rect class="nabo-hv" x="8.6" y="22.4" width="4.2" height="2.8" rx="1.4"/>
  <rect class="nabo-hh" x="19.2" y="22.4" width="4.2" height="2.8" rx="1.4"/>
  <g class="nabo-roeyk"><circle cx="25.6" cy="2.4" r=".8"/><circle cx="26.9" cy="1" r=".6"/><circle cx="28.1" cy="-.2" r=".45"/></g>
  <text class="nabo-z" x="25" y="10">z</text>
</svg>`;

function naboFigur(k) {
  const f = document.querySelector('#naboOverlay .nabo-fig');
  if (!f) return;
  f.classList.remove(k); void f.getBoundingClientRect(); f.classList.add(k);
  setTimeout(() => f.classList.remove(k), 1400);
}

function aapneNabo() {
  if (typeof closeMenus === 'function') closeMenus();
  // From the Tagging tab in Settings: one dialog at a time.
  if ($('temaOverlay') && !$('temaOverlay').hidden && typeof closeTema === 'function') closeTema();
  NABO.perEnhet = naboInnst().perEnhet;
  oppdaterKilder();
  const ov = $('naboOverlay');
  const vaar = ov.hidden;
  ov.hidden = false;
  if (typeof lukkBog === 'function') lukkBog(true);   // never two pages at once
  document.body.classList.add('side-nabo');
  $('naboHus')?.setAttribute('aria-current', 'page');
  // Drawn when something changed since last time; otherwise the page is as it was left.
  if (vaar) {
    const sig = naboSideSig();
    if (!NABO.tegnetSig || NABO.tegnetSig !== sig) { tegnNabo(); NABO.tegnetSig = sig; }
  }
  // The entrance plays once, when the page opens. Redraws afterwards stay perfectly still.
  if (vaar) sideInn(ov);
  // NABE looks over at the neighbour's when you go next door.
  if (typeof blikk === 'function') blikk(2.2, -0.4, 1600);
  if (typeof figur === 'function') figur('hopp', 550);
  if (typeof nabeSier === 'function' && Math.random() < 0.35)
    nabeSier(T('Hils på naboen. Han tagger alt.', 'Say hi to the neighbour. He tags everything.'), 'fornoyd', 'nabo-hei');
}
/* A page comes in with a short fade and a small rise. Nothing is worked out in the meantime. */
function sideInn(el) {
  if (!el) return;
  el.classList.remove('side-inn');
  void el.offsetWidth;
  el.classList.add('side-inn');
  clearTimeout(el._sideTid);
  el._sideTid = setTimeout(() => el.classList.remove('side-inn'), 320);
}
/* What NABO's page is made of: the devices and points it holds, and the settings it reads. */
function naboSideSig() {
  try { return naboAnleggKilder().map(k => k.id + ':' + k.punkter.length).join() + '|' + JSON.stringify(naboInnst()); } catch { return ''; }
}
function lukkNabo() {
  const ov = $('naboOverlay');
  if (!ov || ov.hidden) return;
  ov.hidden = true;
  document.body.classList.remove('side-nabo');
  $('naboHus')?.removeAttribute('aria-current');
  if (!document.body.classList.contains('side-bog')) sideInn(document.querySelector('.workspace'));
  // And waves when you come back.
  if (typeof nabeKlasse === 'function') setTimeout(() => nabeKlasse('vink', 1100), 180);
}

/* The start of the tags as parts you click: everything up to and including
   the part you click is taken off every tag. NABO marks the parts all tags
   share, and suggests them, but you decide. Saved per site. */
function tegnKutt(r, o) {
  const el = $('naboKutt');
  if (!el) return;
  const vanlige = r.rader.filter(x => !x.system);
  if (!vanlige.length) { el.hidden = true; return; }
  const kanSmart = vanlige.filter(x => smartNavn(x.navn)).length;
  const haandTag = vanlige.filter(x => x.rett.sti !== undefined || x.rett.hale).length;
  const haandLenke = haandTag
    ? ` <button type="button" class="kutt-lenke" data-nullstill="1" title="${esc(T('Tar bort håndrettinger av taggen, så regelen virker. Beskrivelse, enhet, trend og alarm beholdes.', 'Takes off hand edits of the tag, so the rule applies. Description, unit, trend and alarm stay.'))}">${T(`Nullstill ${haandTag} håndrettede tagger`, `Reset ${haandTag} hand-edited tags`)}</button>` : '';
  const kanHale = vanlige.filter(x => kompHale(x.stiRen, x.navn) !== x.stiRen).length;
  const ordAnt = ordKart(o.ordliste).size;
  // The PX family the site is drawn with decides the signal names.
  const pxValg = `<label class="kutt-valg" title="${esc(T('PX-malene binder mot faste signalnavn, og hver familie har sine. Taggene følger familien du velger.', 'The PX templates bind to fixed signal names, and each family has its own. The tags follow the family you pick.'))}">PX
      <select data-px class="kutt-px">${Object.entries(PX_MODULER).map(([k, m]) => `<option value="${k}"${k === o.pxModul ? ' selected' : ''}>${esc(m.navn)}</option>`).join('')}</select></label>`;
  const ordLenke = `${pxValg} <button type="button" class="kutt-lenke" data-ordliste title="${esc(T('Hva endelsene heter i stasjonen, per komponenttype.', 'What the endings are called in the station, per kind of component.'))}">${T(`Ordliste (${ordAnt})`, `Word list (${ordAnt})`)}</button>`;
  const ordPanel = NABO.ordApen ? `<div class="kutt-ord">
      <span class="lite">${T(`Fra PX-familien ${esc(PX_MODULER[o.pxModul]?.navn || '')}:`, `From the PX family ${esc(PX_MODULER[o.pxModul]?.navn || '')}:`)}</span>
      <pre class="kutt-modul">${esc(PX_MODULER[o.pxModul]?.liste || T('(ingenting)', '(nothing)'))}</pre>
      <span class="lite">${T('Dine egne linjer, som kommer i tillegg og vinner:', 'Your own lines, added after and winning:')}</span>
      <textarea id="naboOrd" spellcheck="false" rows="2" placeholder="JV: Feil=A, Drift=D">${esc(o.ordlisteEgen)}</textarea>
      <span class="lite">${T('Én linje per komponenttype: bokstavene i koden (eller * for alle), kolon, og fra=til.', 'One line per kind of component: the letters of the code (or * for all), a colon, and from=to.')}
        <button type="button" class="kutt-lenke" data-ordstd>${T('Tøm mine linjer', 'Clear my lines')}</button></span></div>` : '';
  const haleValg = kanHale
    ? `<label class="kutt-valg" title="${esc(T('Etter komponentkoden (RT601, JP400, OE500) står resten med understrek: RT601.SP_ADJ, JP400.TW_AUTO, SB500.I_tid.', 'After the component code (RT601, JP400, OE500) the rest goes with underscores: RT601.SP_ADJ, JP400.TW_AUTO, SB500.I_tid.'))}"><input type="checkbox" data-hale ${o.haleAuto ? 'checked' : ''}> ${T(`_ etter komponentkoden, som RT601.SP_ADJ (${kanHale})`, `_ after the component code, as in RT601.SP_ADJ (${kanHale})`)}</label>` : '';
  const sbDel = typeof sbPanel === 'function' ? sbPanel(r, o, r.t) : '';
  if (o.smart) {
    const treff = vanlige.filter(x => x.smart).length;
    el.hidden = false;
    el.innerHTML = `<span class="kutt-tittel">${T('Taggen starter ved systemnummeret', 'Tags start at the system number')}</span>
      <span class="kutt-info" style="margin-left:0">${T(`${treff} av ${vanlige.length} tagger`, `${treff} of ${vanlige.length} tags`)}${
        treff < vanlige.length ? T(` · resten som før`, ` · the rest as before`) : ''}</span>
      <span class="kutt-info">${haleValg}${ordLenke}<button type="button" class="kutt-lenke" data-smart="0">${T('Slå av', 'Turn off')}</button>${haandLenke}</span>${ordPanel}${sbDel}`;
    return;
  }
  const eks = vanlige[0];
  const deler = eks.grunn.split('.');
  // What all tags share, but the suggestion stops after the controller's own
  // path (the part with a slash, OS001/FCB) - the system number after it is
  // the same on every point of a controller too, and must stay.
  const felles = felleStart(vanlige);
  const skr = deler.slice(0, felles).map(d => d.includes('/')).lastIndexOf(true);
  const forslag = skr >= 0 ? skr + 1 : 0;
  const n = Math.min(o.kuttN, deler.length - 1);
  const berort = n ? vanlige.filter(x => x.grunn.split('.').length > n).length : 0;
  el.hidden = false;
  const vis = deler.slice(0, Math.min(deler.length - 1, Math.max(felles + 2, n + 2, 4)));
  el.innerHTML = `<span class="kutt-tittel">${T('Fjern fra starten', 'Remove from the start')}</span>
    <span class="kutt-deler" title="${esc(T('Klikk der du vil kutte. Alt til og med det leddet tas bort fra hver tagg.', 'Click where to cut. Everything up to and including that part is taken off every tag.'))}">${
      vis.map((d, i) => `<button type="button" class="kutt-del${i < n ? ' bort' : ''}${i < forslag ? ' felles' : ''}" data-kutt="${i + 1}">${esc(d)}</button>`).join('<i>.</i>')
    }<i>.</i><span class="kutt-rest">${esc(deler.slice(vis.length).join('.'))}</span></span>
    <span class="kutt-info">${kanSmart >= vanlige.length * 0.5
      ? `<button type="button" class="btn kutt-smart" data-smart="1" title="${esc(T('Finner det siste systemnummeret i hvert navn og starter taggen der, uansett hvor lang stien foran er.', 'Finds the last system number in each name and starts the tag there, however long the path in front is.'))}">${T(`Start ved systemnummeret (${kanSmart} av ${vanlige.length})`, `Start at the system number (${kanSmart} of ${vanlige.length})`)}</button>` : ''}${n
      ? `${T(`${n} ledd tas bort fra ${berort} tagger`, `${n} parts taken off ${berort} tags`)} <button type="button" class="kutt-lenke" data-kutt="0">${T('Ikke fjern noe', 'Remove nothing')}</button>`
      : forslag
        ? `<button type="button" class="kutt-lenke" data-kutt="${forslag}">${T(`Fjern ${deler.slice(0, forslag).join('.')}.`, `Remove ${deler.slice(0, forslag).join('.')}.`)}</button>`
        : T('Klikk et ledd for å kutte der', 'Click a part to cut there')}${haleValg}${ordLenke}${haandLenke}</span>${ordPanel}${sbDel}`;
}

/* Working out 7500 rows takes a tenth of a second or more, and most redraws (a tick, a filter, a search)
   change none of them. What is drawn therefore reuses the result until something that shapes it changes. */
let RES = {nokkel: null, r: null};
const punktId = new WeakMap();
let punktNr = 0;
function naboResultatVist() {
  const nr = (a) => { if (!punktId.has(a)) punktId.set(a, ++punktNr); return punktId.get(a); };
  const nokkel = JSON.stringify([loadPrefs().nabo || {}, tagInnstillinger(), T('nb', 'en'), pxForslag(),
    typeof FASIT !== 'undefined' ? [!!FASIT.klar, FASIT.liste.length] : 0,
    NABO.kilder.map(k => [nr(k), k.id, !!k.av, k.auto, k.usikker ? 1 : 0, nr(k.punkter), k.punkter.length])]);
  if (RES.nokkel !== nokkel) RES = {nokkel, r: naboResultat()};
  return RES.r;
}

/* Only the rows that changed are replaced in the table. The first screenfuls are drawn, the rest as you scroll. */
const SIDE = 150;
let VIST_HTML = [], grense = SIDE, grenseNokkel = '';
function settRader(tbody, rader) {
  const barn = tbody.children;
  const mal = document.createElement('template');
  for (let i = 0; i < rader.length; i++) {
    // A cell left open for editing is put back even when its value did not change.
    if (barn[i] && VIST_HTML[i] === rader[i] && !barn[i].querySelector('.nabo-rett-inn')) continue;
    mal.innerHTML = rader[i];
    if (barn[i]) barn[i].replaceWith(mal.content.firstElementChild);
    else tbody.append(mal.content.firstElementChild);
  }
  while (barn.length > rader.length) tbody.lastElementChild.remove();
  VIST_HTML = rader;
}

function tegnNabo(helt) {
  const ov = $('naboOverlay');
  if (!ov || ov.hidden) return;
  const r = naboResultatVist();
  const {t, o} = r;
  if (helt || !ov.querySelector('.nabo-modal')) {
    ov.innerHTML = `<div class="nabo-modal">
      <div class="nabo-hode">
      <header class="nabo-topp">
        <div class="nabo-merke"><span id="naboHusStor" title="NABO">${NABO_SVG}</span><span class="nabo-boble" id="naboBoble"></span><div><div class="nabo-ord">NABO</div>
          <div class="nabo-under">${T('Tagger til Niagara', 'Tags for Niagara')}</div></div></div>
        <div class="nabo-eks"><span>${T('Slik blir det', 'What it becomes')}</span><code id="naboEks"></code></div>
        <div class="nabo-topp-knapper">
          <button class="btn" id="naboEde">${T('Lagre EDE-filer', 'Save EDE files')}</button>
          <button class="btn" id="naboTilBog" title="${T('Send det du har tagget videre til NABU, som lager bog-fil og bilder', 'Send what you have tagged on to NABU, which makes the bog file and pictures')}">${T('Videre til NABU', 'On to NABU')}</button>
          <button class="btn primary" id="naboVar">${T('Lag Variabel-fil', 'Make Variabel file')}</button>
        </div>
      </header>
      <section class="nabo-oppsett">
        <div class="nabo-pref" title="${T('Står i Variabel-fila og filnavnet, og holder rettingene dine samlet per anlegg', 'Goes in the Variabel file and its name, and keeps your edits together per site')}">
          <span>${T('Anlegg', 'Site')} <i>${T('valgfritt', 'optional')}</i></span>
          <div class="nabo-pref-felt bred">
            <input class="field" id="naboAnlegg" autocomplete="off" placeholder="${T('Navn på anlegget', 'Name of the site')}">
            <select class="field" id="naboAnleggMod" title="${T('Om anleggsnavnet skal stå først i taggen', 'Whether the site name goes first in the tag')}">
              <option value="">${T('ikke i taggen', 'not in the tag')}</option>
              <option value="tag">${T('først i taggen', 'first in the tag')}</option>
            </select></div></div>
        <div class="nabo-pref"><span>${T('Prefiks', 'Prefix')} <i>${T('valgfritt', 'optional')}</i></span>
          <div class="nabo-pref-felt">
            <input class="field" id="naboPrefiks" autocomplete="off" spellcheck="false" placeholder="${T('f.eks. 01', 'e.g. 01')}">
            <select class="field" id="naboPrefMod" title="${T('Hvor prefikset brukes', 'Where the prefix is used')}">
              <option value="device">${T('foran enhetsnavnet', 'before the device')}</option>
              <option value="tag">${T('foran enhetsnavn og tag', 'before device and tag')}</option>
              <option value="pre">${T('Prefiks-format +PRE=360.001', 'Prefix format +PRE=360.001')}</option>
              <option value="ingen">${T('ikke i bruk', 'not used')}</option>
            </select></div></div>
        <details class="nabo-des"><summary>${T('Regler for taggene', 'Rules for the tags')}</summary>
          <div class="nabo-regel-h">${T('Taggen', 'The tag')}</div>
          <div class="nabo-kutt" id="naboKutt" hidden></div>
          <div class="nabo-regel-h">${T('Fil og oppsett', 'File and setup')}</div>
          <div class="nabo-regler">
        <label class="kort"><span>${T('Trend hvert', 'Trend every')}</span><input class="field" id="naboTrend" autocomplete="off" spellcheck="false" placeholder="tt:mm:ss"></label>
          <div class="nabo-avansert">
            <label class="kort" title="${T('Citect-cluster. Brukes ikke i Niagara-taggene, bare lagret i oppsettfila.', 'Citect cluster. Not used in the Niagara tags, only kept in the settings file.')}"><span>Cluster <i>(Citect)</i></span><input class="field" id="naboCluster" autocomplete="off" spellcheck="false"></label>
            <label class="nabo-sd-valg"><span>${T('Oppsettfil (.ini)', 'Settings file (.ini)')}</span><span class="nabo-ini">
              <button type="button" class="btn" id="naboIniInn" title="${T('Hent prefiks, anlegg, trend og desimaler fra en Header-ini', 'Take prefix, site, trend and decimals from a header .ini')}">${T('Hent…', 'Load…')}</button>
              <button type="button" class="btn" id="naboIniUt" title="${T('Lagre innstillingene som ini-fil, til en annen PC eller et annet prosjekt', 'Save the settings as an .ini file, for another PC or project')}">${T('Lagre', 'Save')}</button></span></label>
            <label class="nabo-sd-valg"><span>${T('Normalisering', 'Normalisation')}</span>
              <button type="button" class="btn" id="naboNormKnapp" title="${T('Regex, mal og TC2-koder. Trengs sjelden: punktum hele veien og unntakene dekker det meste.', 'Regex, template and TC2 codes. Rarely needed: dots all the way and the exceptions cover most.')}">${T('Åpne normalisering…', 'Open normalisation…')}</button></label>
          </div>
          <details class="nabo-des-mer"><summary>${T('Desimaler', 'Decimals')}</summary>
          <div class="nabo-des-grid"></div></details></div>
        </details>
      </section>
      </div>
      <div class="nabo-kropp">
        <aside class="nabo-kilder">
          <div class="nabo-h">${T('Enheter', 'Devices')} <span id="naboAntK"></span></div>
          <div class="nabo-kliste" id="naboKliste"></div>
          <label class="nabo-slipp" id="naboSlipp" tabindex="0">
            <input type="file" id="naboFil" accept=".csv,.txt,.ini" multiple hidden>
            <b>${T('Legg til EDE-filer', 'Add EDE files')}</b>
            <span>${T('eller slipp dem her, gjerne med _StateTexts og en Header-ini', 'or drop them here, with _StateTexts and a header .ini if you have them')}</span>
          </label>
        </aside>
        <main class="nabo-forh">
          <div class="nabo-verktoy">
            <div class="nabo-visning" role="tablist">
              ${[['var', T('Variabler', 'Variables')], ['diff', T('Sammenlign', 'Compare')]]
                .map(([k, l]) => `<button data-v="${k}" role="tab">${l}</button>`).join('')}
            </div>
            <input class="field" id="naboSok" type="search" placeholder="${T('Søk i radene', 'Search the rows')}" autocomplete="off" spellcheck="false">
            <div class="nabo-filter" role="tablist">
              ${[['alle', T('Alle', 'All')], ['adv', T('Feil og advarsler', 'Problems')], ['rettet', T('Rettet', 'Edited')], ['forslag', T('Forslag', 'Suggestions')], ['alarm', 'Alarm'], ['trend', 'Trend']]
                .map(([k, l]) => `<button data-f="${k}" role="tab">${l}<em></em></button>`).join('')}
            </div>
            <button class="btn" id="naboKolonner" type="button" aria-pressed="${RAAD.kolonner}" title="${T('Vis også navnet i anlegget, instans og desimaler', 'Also show the name in the plant, instance and decimals')}">${T('Alle kolonner', 'All columns')}</button>
            <button class="btn" id="naboErstattKnapp" title="${T('Søk og erstatt i tagger eller beskrivelser (Ctrl+H)', 'Find and replace in tags or descriptions (Ctrl+H)')}">${T('Erstatt…', 'Replace…')}</button>
          </div>
          <div class="nabo-like" id="naboLike" hidden></div>
          <div class="nabo-erstatt" id="naboErstatt" hidden>
            <select class="field" id="naboErFelt"><option value="sti">Tag</option><option value="beskr">${T('Beskrivelse', 'Description')}</option></select>
            <input class="field" id="naboErFinn" placeholder="${T('Finn', 'Find')}" spellcheck="false" autocomplete="off">
            <span class="nabo-pil">→</span>
            <input class="field" id="naboErMed" placeholder="${T('Erstatt med', 'Replace with')}" spellcheck="false" autocomplete="off">
            <div class="nabo-er-raske">
              <button type="button" data-fra="_" data-til=".">_ → .</button>
              <button type="button" data-fra="." data-til="_">. → _</button>
            </div>
            <label><input type="checkbox" id="naboErRe"> Regex</label>
            <label><input type="checkbox" id="naboErViste" checked> ${T('Bare viste rader', 'Only rows shown')}</label>
            <span class="nabo-er-tall" id="naboErTall"></span>
            <button class="btn primary" id="naboErBruk">${T('Bruk', 'Apply')}</button>
            <button class="btn" id="naboErAngre" hidden>${T('Angre', 'Undo')}</button>
            <button class="nabo-x" id="naboErLukk" title="${T('Lukk', 'Close')}" aria-label="${T('Lukk', 'Close')}">✕</button>
          </div>
          <div class="nabo-globalt" id="naboGlobalt"></div>
          <div class="nabo-markert" id="naboMarkert" hidden>
            <span class="nabo-mark-tall" id="naboMarkTall"></span>
            <button class="btn" id="naboHale" title="${T('Slå sammen de to siste leddene med understrek, f.eks. SYSTEM.OU001.HB_KV', 'Join the last two parts with an underscore, e.g. SYSTEM.OU001.HB_KV')}">${T('Siste med understrek', 'Last with underscore')}</button>
            <button class="btn" id="naboPunktum" title="${T('Tilbake til standard: punktum mellom alle leddene', 'Back to the standard: dots between all parts')}">${T('Punktum hele veien', 'Dots all the way')}</button>
            <span class="nabo-mark-skille">${T('marker også', 'also select')}</span>
            <button class="btn" id="naboMonster" title="${T('Alle punkter med samme navnemønster, f.eks. alle *_HB_KV', 'Every point with the same name pattern, e.g. every *_HB_KV')}">${T('samme navnemønster', 'same name pattern')}</button>
            <button class="btn" id="naboType" title="${T('Alle punkter av samme punkttype', 'Every point of the same point type')}">${T('samme type', 'same type')}</button>
            <button class="nabo-x" id="naboMarkLukk" title="${T('Fjern markeringen', 'Clear the selection')}" aria-label="${T('Fjern markeringen', 'Clear the selection')}">✕</button>
          </div>
          <div class="nabo-tabell${RAAD.kolonner ? ' alle-kolonner' : ''}" id="naboTabell"></div>
        </main>
        <aside class="nabo-raad" id="naboRaad" aria-live="polite"></aside>
      </div>
      <footer class="nabo-fot">
        <div class="nabo-sum" id="naboSum"></div>
        <span class="nabo-tips">${T('Klikk i en celle for å rette · Tab går nedover · Ctrl+Z angrer', 'Click a cell to edit · Tab moves down · Ctrl+Z undoes')}</span>
        <label class="nabo-mappe"><span>${T('Lagre i', 'Save in')}</span><select class="field" id="naboMappe"></select></label>
        <button class="nabo-vis" id="naboVis" hidden>${T('Åpne mappa', 'Open folder')}</button>
        <label class="nabo-per" title="${T('Gjelder Variabel-fila. EDE lagres alltid én per enhet.', 'Applies to the Variabel file. EDE is always one per device.')}"><input type="checkbox" id="naboPer"> ${T('Én fil per enhet', 'One file per device')}</label>
      </footer>
    </div>`;
    koblNabo(ov);
  }
  const sett = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = v; };
  sett('naboAnlegg', t.anleggsnavn || ''); sett('naboPrefiks', t.prefiks || '');
  sett('naboCluster', t.cluster || ''); sett('naboTrend', o.trend); sett('naboPrefMod', o.prefMod);
  // The how-to-use choice only once there is something to use: a greyed-out
  // list beside an empty field read as something you had to fill in.
  $('naboPrefMod').disabled = !t.prefiks;
  $('naboPrefMod').hidden = !t.prefiks;
  sett('naboAnleggMod', o.foranAnlegg ? 'tag' : '');
  $('naboAnleggMod').disabled = !(t.anleggsnavn || '').trim();
  $('naboAnleggMod').hidden = !(t.anleggsnavn || '').trim();
  $('naboPer').checked = NABO.perEnhet;

  const grid = ov.querySelector('.nabo-des-grid');
  if (grid && !grid.childElementCount) {
    grid.innerHTML = Object.keys(EU_STD).map(k => `<label><span>${esc(T(...EU_NAVN[k]))}</span>
      <input class="field" type="number" min="0" max="6" data-eu="${k}"></label>`).join('');
  }
  grid?.querySelectorAll('[data-eu]').forEach(i => { if (document.activeElement !== i) i.value = o.eu[i.dataset.eu]; });

  tegnKutt(r, o);

  // One ordinary point and one SYSTEM point, so both halves of the tree show.
  const topp = naboTopp(t, o);
  const vanlig = r.rader.find(x => !x.system);
  const system = r.rader.find(x => x.system);
  const pre = o.prefMod === 'pre' && t.prefiks ? `+${t.prefiks}=` : '';
  const dev = (vanlig || system || {}).enhetNavn || ((o.prefMod !== 'ingen' && t.prefiks ? t.prefiks + '.' : '') + 'OU001');
  const tt = x => (topp ? topp + '.' : '') + x;
  settRolig($('naboEks'), `<b>${esc(dev)}</b><span>${esc(vanlig ? vanlig.sti : tt(pre + 'VMS.639.001.RR001'))}</span>`
    + `<span>${esc(system ? system.sti : tt('SYSTEM.OU001.HB.KV'))}</span>`);
  $('naboEks').title = T('Device · et vanlig punkt · et SYSTEM-punkt', 'Device · an ordinary point · a SYSTEM point');

  // Devices
  const perKilde = new Map();
  for (const x of r.rader) {
    const a = perKilde.get(x.kilde) || {n: 0, feil: 0, adv: 0};
    a.n++; if (x.feil.length) a.feil++; else if (x.adv.length) a.adv++;
    perKilde.set(x.kilde, a);
  }
  $('naboAntK').textContent = NABO.kilder.length;
  const klisteHtml = NABO.kilder.length ? NABO.kilder.map(k => {
    const a = perKilde.get(k) || {n: 0, feil: 0, adv: 0};
    const navn = naboInnst().navn[devNokkel(k)] ?? k.auto;
    return `<div class="nabo-k${k.av ? ' av' : ''}" data-id="${esc(k.id)}">
      <input type="checkbox" class="nabo-k-med" ${k.av ? '' : 'checked'} title="${T('Ta med', 'Include')}">
      <div class="nabo-k-tekst">
        <input class="nabo-k-navn" value="${esc(navn)}" spellcheck="false" title="${esc(navn)} · ${T('Navnet enheten har i Niagara. Prefikset settes foran.', 'The device\u2019s name in Niagara. The prefix goes in front.')}">
        <div class="nabo-k-meta"><span class="nabo-kilde-${k.type}">${k.type === 'ede' ? 'EDE' : T('Anlegg', 'Live')}</span>${
          k.usikker && !(naboInnst().navn[devNokkel(k)]) ? `<span class="nabo-sjekk">${T('sjekk navnet', 'check the name')}</span>` : ''}
          ${esc(k.type === 'ede' ? k.fil : k.fil)}${k.instans != null && k.instans !== '' ? ` · #${esc(k.instans)}` : ''}</div>
      </div>
      <div class="nabo-k-tall"><b>${k.av ? k.punkter.length : a.n}</b>${a.feil ? `<i class="f" title="${T('Feil', 'Errors')}">▲ ${a.feil}</i>` : a.adv ? `<i class="a" title="${T('Advarsler', 'Warnings')}">◆ ${a.adv}</i>` : ''}</div>
      ${k.type === 'ede' ? `<button class="nabo-k-fjern" title="${T('Fjern', 'Remove')}">✕</button>` : ''}
    </div>`;
  }).join('') : `<div class="nabo-tom">${T('Ingen enheter ennå.', 'No devices yet.')}</div>`;
  // Modbus and KNX have no place in these files: said once, so nobody looks for them
  const ute = (S.devices || []).filter(d => (d.protocol === 'modbus' || d.protocol === 'knx') && (S.cache[d.address] || []).length).length;
  const uteHtml = ute ? `<p class="nabo-k-ute">${T(`${ute} ${ute === 1 ? 'enhet' : 'enheter'} på Modbus eller KNX er ikke med. Filene gjelder BACnet.`, `${ute} ${ute === 1 ? 'device' : 'devices'} on Modbus or KNX left out. The files are for BACnet.`)}</p>` : '';
  if (!$('naboKliste').contains(document.activeElement)) settRolig($('naboKliste'), klisteHtml + uteHtml);

  // Rows
  const q = NABO.sok.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const passer = x => (NABO.filter === 'alle' || (NABO.filter === 'adv' && (x.feil.length || x.adv.length))
    || (NABO.filter === 'rettet' && Object.keys(x.rett).length)
    || (NABO.filter === 'forslag' && x.forslag)
    || (NABO.filter === 'alarm' && x.klasse) || (NABO.filter === 'trend' && x.trend))
    && (!NABO.bare || NABO.bare.has(x.key))
    && q.every(w => (x.sti + ' ' + x.navn + ' ' + x.beskr + ' ' + x.enhetNavn).toLowerCase().includes(w));
  const vis = r.rader.filter(passer);
  const tall = {alle: r.rader.length, adv: r.rader.filter(x => x.feil.length || x.adv.length).length,
                rettet: r.rader.filter(x => Object.keys(x.rett).length).length,
                forslag: r.rader.filter(x => x.forslag).length,
                alarm: r.rader.filter(x => x.klasse).length, trend: r.rader.filter(x => x.trend).length};
  ov.querySelectorAll('.nabo-visning button').forEach(b => b.classList.toggle('sel', b.dataset.v === NABO.visning));
  ov.querySelector('.nabo-verktoy').hidden = !NABO.kilder.length;
  ov.querySelector('.nabo-kropp').classList.toggle('tom', !NABO.kilder.length);
  ov.querySelector('.nabo-slipp').hidden = !NABO.kilder.length;
  ov.querySelector('.nabo-filter').hidden = NABO.visning !== 'var';
  $('naboErstattKnapp').hidden = NABO.visning !== 'var';
  $('naboErstatt').hidden = NABO.visning !== 'var' || !NABO.erstatt;
  $('naboSok').hidden = NABO.visning === 'norm';
  $('naboKolonner').hidden = NABO.visning !== 'var';
  ov.querySelector('.nabo-modal').classList.toggle('ingen', !NABO.kilder.length);
  ov.querySelector('.nabo-modal').classList.toggle('normvis', NABO.visning === 'norm');
  ov.querySelectorAll('.nabo-filter button').forEach(b => {
    b.classList.toggle('sel', b.dataset.f === NABO.filter);
    b.querySelector('em').textContent = tall[b.dataset.f];
    b.hidden = b.dataset.f !== 'alle' && b.dataset.f !== NABO.filter && !tall[b.dataset.f];
  });
  for (const k of [...NABO.valgt]) if (!r.rader.some(x => x.key === k)) NABO.valgt.delete(k);
  if (typeof tegnForslagBar === 'function') tegnForslagBar(r);
  const nValgt = NABO.valgt.size;
  $('naboMarkert').hidden = NABO.visning !== 'var' || !nValgt;
  $('naboMarkTall').innerHTML = T(`<b>${nValgt}</b> markert`, `<b>${nValgt}</b> ticked`);
  const andre = r.globalt.filter(g => !/device-navn|device name/.test(g));
  settRolig($('naboGlobalt'), andre.map(g => `<span>${esc(g)}</span>`).join(''));
  $('naboGlobalt').hidden = !andre.length;
  // A new search or filter starts at the top again; a tick or an edit keeps the place.
  const sok = JSON.stringify([NABO.visning, NABO.filter, q]);
  if (sok !== grenseNokkel) { grenseNokkel = sok; grense = SIDE; const tb = $('naboTabell'); if (tb) tb.scrollTop = 0; }
  const MAKS = grense;
  if (NABO.visning === 'diff') tegnDiff(r, q);
  else if (NABO.visning === 'norm') tegnNorm(r);
  else {
    NABO.vist = vis.map(x => x.key);
    const er = NABO.erstatt;
    let forslag = 0;
    const celle = (x, felt, cls, tekst, foran = '') => {
      const egen = x.rett[felt] !== undefined || (felt === 'sti' && x.hale);
      // Find-and-replace and a proposal being looked at both show the new value beside the old one.
      let ny = er && er.felt === felt ? erstattVerdi(x[felt], er) : null;
      if (ny === null && felt === 'sti' && NABO.bare && NABO.nyTag && NABO.nyTag(x) !== x.sti) ny = NABO.nyTag(x);
      if (ny !== null) forslag++;
      const somTag = v => felt === 'sti' ? esc(v).replace(/\./g, '.<wbr>') : esc(v);
      // In the Suggestions view the suggested tag stands under the tag, to click.
      const fs = felt === 'sti' && NABO.filter === 'forslag' && x.forslag
        ? `<div class="nabo-fs ${x.forslag.sikker ? 'sikker' : 'mulig'}"><button type="button" data-bruk="${esc(x.key)}"
            title="${esc(T('Klikk for å bruke', 'Click to use'))}">→ ${somTag(x.forslag.tag)}</button>
            <span>${x.forslag.sikker ? T('sikkert', 'certain') : T('mulig', 'possible')} · ${Math.round(x.forslag.s * 100)} % · «${esc(x.forslag.b)}»</span></div>` : '';
      const innhold = foran + (ny !== null ? `<span class="gml">${somTag(tekst)}</span><span class="ny">${somTag(ny)}</span>` : somTag(tekst)) + fs;
      return `<td class="${cls}${egen ? ' egen' : ''}" data-felt="${felt}" data-k="${esc(x.key)}"
        title="${egen ? esc(T('Rettet for hånd. Automatisk: ', 'Edited by hand. Automatic: ') + (felt === 'sti' ? x.stiRen : x.auto[felt])) : T('Klikk for å rette', 'Click to edit')}">${innhold}</td>`;
    };
    const perEnhet = new Map();
    for (const y of vis) perEnhet.set(y.enhetNavn, (perEnhet.get(y.enhetNavn) || 0) + 1);
    const hodeHtml = r.rader.length ? `<tr><th class="velg"><input type="checkbox" id="naboVelgAlle" title="${T('Marker alle viste rader (Shift-klikk en rad markerer alt mellom)', 'Select every row shown (Shift-click a row selects everything between)')}"></th><th>Tag</th><th>${T('Navn i anlegget', 'Name in the plant')}</th><th>${T('Type', 'Type')}</th><th class="h">Inst</th><th>${T('Måleenhet', 'Unit')}</th>
      <th class="h" title="${T('Desimaler', 'Decimals')}">Des</th><th>Trend</th><th>Alarm</th><th>${T('Beskrivelse', 'Description')}</th><th></th></tr>` : '';
    const rader = vis.slice(0, MAKS).flatMap((x, i, a) => {
      // A heading where the device changes: the device field is said once,
      // not on every row, and clicking it ticks the whole device.
      const hode = i === 0 || a[i - 1].enhetNavn !== x.enhetNavn
        ? `<tr class="nabo-gruppe"><td colspan="12"><button class="nabo-gruppe-knapp" data-dev="${esc(x.enhetNavn)}"
            title="${T('Marker alle punktene på denne enheten', 'Tick every point on this device')}"><b>${esc(x.enhetNavn)}</b>
            <span>${perEnhet.get(x.enhetNavn)} ${T('variabler', 'variables')}</span></button></td></tr>` : '';
      const merk = x.feil.length ? 'feil' : x.adv.length ? 'adv' : '';
      const hvorfor = [...x.feil, ...x.adv].join(' · ');
      const rettet = Object.keys(x.rett).length;
      const valgt = NABO.valgt.has(x.key);
      const rad = `<tr class="${merk}${rettet ? ' rettet' : ''}${valgt ? ' valgt' : ''}">
        <td class="velg"><input type="checkbox" class="nabo-velg" data-k="${esc(x.key)}"${valgt ? ' checked' : ''}></td>
        ${celle(x, 'sti', 't', x.sti, x.system ? '<span class="nabo-sys">SYSTEM</span>' : '')}
        <td class="n sel-c" data-k="${esc(x.key)}" title="${esc(x.navn)}">${esc(x.navn)}</td>
        <td class="sel-c" data-k="${esc(x.key)}"><span class="type-tag">${esc(x.typeNavn)}</span></td><td class="h sel-c" data-k="${esc(x.key)}">${esc(x.inst)}</td>
        ${x.type <= 2 ? celle(x, 'enhet', 'u', x.enhet === 'null' ? '' : x.enhet) : '<td></td>'}
        ${x.type <= 2 ? celle(x, 'des', 'h', String(x.des)) : '<td></td>'}
        <td class="bryter${x.rett.trend !== undefined ? ' egen' : ''}" data-bryter="trend" data-k="${esc(x.key)}" title="${T('Klikk for å slå trend av eller på', 'Click to switch trend on or off')}">${x.trend ? `<span class="nabo-pa">${T('på', 'on')}</span>` : '<span class="nabo-av">–</span>'}</td>
        <td class="bryter${x.rett.klasse !== undefined ? ' egen' : ''}" data-bryter="klasse" data-k="${esc(x.key)}" title="${T('Klikk for å bytte alarmklasse: ingen, 1, 2, 3', 'Click to change the alarm class: none, 1, 2, 3')}">${x.klasse ? `<span class="nabo-kl">${x.klasse}</span>` : '<span class="nabo-av">–</span>'}</td>
        ${celle(x, 'beskr', 'b', x.beskr, o.sdBeskr ? `<span class="nabo-sd">${x.sdKode}</span>` : '').replace('</td>', `${hvorfor ? `<span class="nabo-hvorfor">${x.feil.length ? '▲' : '◆'} ${esc(hvorfor)}</span>` : ''}</td>`)}
        <td class="nabo-angre-c">${rettet ? `<button class="nabo-angre" data-k="${esc(x.key)}" title="${T('Tilbake til det automatiske', 'Back to the automatic value')}">↺</button>` : ''}</td></tr>`;
      return hode ? [hode, rad] : [rad];
    });
    const fot = (vis.length > MAKS ? `<div class="nabo-mer">${T(`Viser ${MAKS} av ${vis.length}. Rull ned for flere.`, `Showing ${MAKS} of ${vis.length}. Scroll down for more.`)}</div>` : '')
      + (!vis.length ? `<div class="nabo-tom">${T('Ingen rader passer.', 'No rows match.')}</div>` : '');
    const tab = $('naboTabell');
    tab.dataset.flere = vis.length > MAKS ? '1' : '';
    if (r.rader.length) {
      // The table itself stays, so a redraw neither jumps nor flashes.
      if (!tab.querySelector(':scope > table.nabo-rettbar')) {
        tab.innerHTML = '<table class="nabo-rettbar"><thead></thead><tbody></tbody></table><div class="nabo-etter"></div>';
        VIST_HTML = [];
      }
      const thead = tab.querySelector('thead');
      if (thead.dataset.h !== hodeHtml) { thead.innerHTML = hodeHtml; thead.dataset.h = hodeHtml; }
      $('naboVelgAlle').checked = !!vis.length && vis.every(x => NABO.valgt.has(x.key));
      settRader(tab.querySelector('tbody'), rader);
      tab.querySelector('.nabo-etter').innerHTML = fot;
    } else tab.innerHTML = `<label class="nabo-start" tabindex="0">${NABO_SVG}
        <b>${T('Slipp EDE-filene her', 'Drop the EDE files here')}</b>
        <span>${T('eller', 'or')} <u>${T('velg filer', 'choose files')}</u> · ${T('_StateTexts og en Header-ini kan være med', '_StateTexts and a header .ini may come along')}</span>
        <small>${T('Enheter du har åpnet i NABE kommer med av seg selv.', 'Devices you have opened in NABE come along by themselves.')}</small>
        ${NABO.fasit ? `<small class="nabo-fasit-merk">${esc(T(`${NABO.fasit.fil} er lest inn som fasit (${NABO.fasit.rader.length} rader). Den sammenlignes med taggene når enhetene er her.`, `${NABO.fasit.fil} is read in as the answer sheet (${NABO.fasit.rader.length} rows). It is compared with the tags once the devices are here.`))}</small>` : ''}
        <input type="file" class="nabo-start-fil" accept=".csv,.txt,.ini" multiple hidden></label>`;
    if (er) {
      const alle = er.bareViste ? vis : r.rader;
      const n = alle.filter(x => erstattVerdi(x[er.felt], er) !== null).length;
      $('naboErTall').textContent = er.feil ? T('Ugyldig regex: ', 'Invalid regex: ') + er.feil.replace(/^Invalid regular expression: /, '') : T(`${n} ${n === 1 ? 'endres' : 'endres'}`, `${n} will change`);
      $('naboErBruk').disabled = !n;
    }
  }

  const feil = r.rader.filter(x => x.feil.length).length;
  // Counted by device, not by device name: three controllers that share a name are
  // still three, and the list on the left says so too.
  const enh = new Set(r.rader.map(x => x.kilde)).size;
  const avAlle = enh < NABO.kilder.length ? ` ${T('av', 'of')} ${NABO.kilder.length}` : '';
  settRolig($('naboSum'), `<b>${r.rader.length}</b> ${T('variabler', 'variables')} · <b>${enh}</b>${avAlle} ${T(enh === 1 && !avAlle ? 'enhet' : 'enheter', enh === 1 && !avAlle ? 'device' : 'devices')}`
    + (feil ? ` · <span class="f">${feil} ${T('med feil', 'with errors')}</span>` : '')
    + (r.hoppet ? ` · <span title="${T('Kalendere, ukeplaner, trendlogger og andre typer blir ikke variabler', 'Calendars, schedules, trend logs and other types do not become variables')}">${r.hoppet} ${T('hoppet over', 'skipped')}</span>` : ''));
  tegnRaad(r);
  $('naboVar').disabled = !r.rader.length;
  $('naboEde').disabled = !NABO.kilder.some(k => !k.av);
}

/* Devices that end up under the same name in the file. */
function naboDupEnheter() {
  const t = tagInnstillinger();
  const telling = new Map();
  for (const k of NABO.kilder) if (!k.av) { const e = enhetsfelt(k, t); telling.set(e, (telling.get(e) || 0) + 1); }
  return NABO.kilder.filter(k => !k.av && telling.get(enhetsfelt(k, t)) > 1);
}
function naboUnikeNavn() {
  const o = naboInnst();
  const navn = Object.assign({}, o.navn);
  let n = 0;
  for (const k of naboDupEnheter()) {
    if (k.instans === null || k.instans === undefined || k.instans === '') continue;
    // «Beckhoff_0» ends in a default index: it goes, the instance takes its place.
    const base = String((o.navn[devNokkel(k)] ?? k.auto) || '').trim().replace(/[\s\-.]+/g, '_').replace(/_0$/, '');
    navn[devNokkel(k)] = `${base}_${k.instans}`;
    n++;
  }
  if (n) { lagreAnlegg({navn}); tegnNabo(); }
  return n;
}

function tegnDiff(r, q) {
  const el = $('naboTabell');
  if (!NABO.fasit) {
    el.innerHTML = `<div class="nabo-tom stor">${NABO_SVG}<div>${T(
      'Les inn Variabel-fila Niagara fikk sist, så viser NABO hva som er nytt, endret og borte siden da.',
      'Read in the Variabel file Niagara got last time, and NABO shows what is new, changed and gone since.')}</div>
      <button class="btn" id="naboFasitVelg">${T('Velg Variabel-fil', 'Choose Variabel file')}</button></div>`;
    $('naboFasitVelg').onclick = velgFasit;
    return;
  }
  const d = naboDiff(r);
  const fremmed = !d.like && !d.endret.length && d.borte.length > 0;
  const treff = s => !q.length || q.every(w => s.toLowerCase().includes(w));
  const endret = d.endret.filter(e => treff(e.x.sti + ' ' + e.x.beskr + ' ' + e.x.enhetNavn));
  const nye = d.nye.filter(x => treff(x.sti + ' ' + x.beskr + ' ' + x.enhetNavn));
  const borte = d.borte.filter(f => treff(f[3] + ' ' + f[10] + ' ' + f[2]));
  const vis = (s, n) => s.length > n ? s.slice(0, n) : s;
  el.innerHTML = `<div class="nabo-diff">
    <div class="nabo-diff-hode">
      <div><span class="nabo-diff-fil">${esc(NABO.fasit.fil)}</span>
        <span class="nabo-diff-tall"><b class="ny">${d.nye.length}</b> ${T('nye', 'new')}
          · <b class="endr">${d.endret.length}</b> ${T('endret', 'changed')}
          · <b class="borte">${d.borte.length}</b> ${T('borte', 'gone')}
          · <b>${d.like}</b> ${T('like', 'unchanged')}</span></div>
      <button class="btn" id="naboFasitVelg">${T('Annen fil', 'Another file')}</button>
      <button class="btn" id="naboBareEndr" ${d.nye.length + d.endret.length ? '' : 'disabled'}
        title="${T('Bare radene som må importeres på nytt', 'Only the rows that need importing again')}">${T('Fil med bare nye og endrede', 'File with only new and changed')}</button>
    </div>
    ${fremmed ? `<div class="nabo-diff-fremmed"><i aria-hidden="true">▲</i> ${T('Ingen punkter i fila kjennes igjen. Den hører trolig til et annet anlegg.', 'No point in the file is recognised. It most likely belongs to another site.')}</div>` : ''}
    ${d.omdopt.length ? `<div class="nabo-diff-omdopt">${d.omdopt.map(([a, b]) =>
      `<span>${T('Enhetsnavn', 'Device name')} <s>${esc(a)}</s> → <b>${esc(b)}</b></span>`).join('')}</div>` : ''}
    ${endret.length ? `<div class="nabo-diff-sek"><div class="nabo-diff-h endr">${T('Endret', 'Changed')} <em>${endret.length}</em></div>
      ${vis(endret, 400).map(e => `<div class="nabo-diff-rad"><code>${esc(e.x.sti)}</code><span class="d">${esc(e.x.enhetNavn)}</span>
        <div class="nabo-diff-felt">${e.diff.map(x => `<span><i>${esc(x.navn)}</i> <s>${esc(x.fra) || '–'}</s> → <b>${esc(x.til) || '–'}</b></span>`).join('')}</div></div>`).join('')}</div>` : ''}
    ${nye.length ? `<div class="nabo-diff-sek"><div class="nabo-diff-h ny">${T('Nye', 'New')} <em>${nye.length}</em></div>
      ${vis(nye, 400).map(x => `<div class="nabo-diff-rad"><code>${esc(x.sti)}</code><span class="d">${esc(x.enhetNavn)}</span><span class="b">${esc(x.beskr)}</span></div>`).join('')}</div>` : ''}
    ${borte.length ? `<div class="nabo-diff-sek"><div class="nabo-diff-h borte">${T('Borte', 'Gone')} <em>${borte.length}</em></div>
      ${vis(borte, 400).map(f => `<div class="nabo-diff-rad"><code>${esc(f[3])}</code><span class="d">${esc(f[2])}</span><span class="b">${esc(f[10])}</span></div>`).join('')}</div>` : ''}
    ${!d.nye.length && !d.endret.length && !d.borte.length ? `<div class="nabo-tom">${T('Ingen forskjeller. Niagara har det samme som NABO ville skrevet.', 'No differences. Niagara has what NABO would write.')}</div>` : ''}
  </div>`;
  $('naboFasitVelg').onclick = velgFasit;
  $('naboBareEndr').onclick = () => eksporterVariabel([...d.nye, ...d.endret.map(e => e.x)]);
}

function velgFasit() {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = '.csv';
  i.onchange = async () => {
    const f = i.files[0]; if (!f) return;
    const v = lesVariabel(await lesTekst(f), f.name);
    if (!v) { toast(T('Fant ingen Variabel-rader i fila', 'No Variabel rows found in the file'), true); return; }
    NABO.fasit = v; NABO.visning = 'diff'; tegnNabo();
  };
  i.click();
}

function tegnNorm(r) {
  const el = $('naboTabell');
  const o = r.o;
  if (!el.querySelector('.nabo-norm')) {
    el.innerHTML = `<div class="nabo-norm">
      <div class="nabo-norm-oppsett">
        <button type="button" class="btn nabo-tilbake" id="naboNormTilbake">← ${T('Variabler', 'Variables')}</button>
        <label class="nabo-bryter"><input type="checkbox" id="naboNormPaa"> <b>${T('Bruk normalisering', 'Use normalisation')}</b>
          <span>${T('Stien bygges fra regex-gruppene i stedet for å deles på _ og .', 'The path is built from the regex groups instead of splitting on _ and .')}</span></label>
        <label><span>Regex</span><textarea class="field" id="naboNormRe" rows="3" spellcheck="false"></textarea>
          <small id="naboNormFeil"></small></label>
        <label><span>${T('Mal for stien', 'Path template')}</span><input class="field" id="naboNormMal" spellcheck="false">
          <small>{lokasjon} {hoved} {under} {subdir} {komponent} {funksjonskode}</small></label>
        <label><span>${T('Funksjonskoder, NM = TC2, TC2 …', 'Function codes, NM = TC2, TC2 …')}</span>
          <textarea class="field" id="naboNormKoder" rows="7" spellcheck="false"></textarea></label>
        <button class="btn" id="naboNormStd">${T('Tilbake til standard', 'Back to the default')}</button>
      </div>
      <div class="nabo-norm-test" id="naboNormTest"></div>
    </div>`;
    const lagre = () => {
      lagreNabo({norm: {paa: $('naboNormPaa').checked, regex: $('naboNormRe').value,
                        mal: $('naboNormMal').value, koder: $('naboNormKoder').value}});
      tegnNabo();
    };
    let tid;
    const senere = () => { clearTimeout(tid); tid = setTimeout(lagre, 250); };
    $('naboNormPaa').onchange = lagre;
    $('naboNormTilbake').onclick = () => { NABO.visning = 'var'; tegnNabo(); };
    ['naboNormRe', 'naboNormMal', 'naboNormKoder'].forEach(id => $(id).addEventListener('input', senere));
    $('naboNormStd').onclick = () => { lagreNabo({norm: Object.assign({}, NORM_STD, {paa: naboInnst().norm.paa})}); el.innerHTML = ''; tegnNabo(); };
    $('naboNormPaa').checked = o.norm.paa;
    $('naboNormRe').value = o.norm.regex;
    $('naboNormMal').value = o.norm.mal;
    $('naboNormKoder').value = o.norm.koder;
  }
  const c = normOppsett(o);
  $('naboNormFeil').textContent = c.feil ? T('Feil: ', 'Error: ') + c.feil : '';
  const navn = [...new Set(NABO.kilder.filter(k => !k.av).flatMap(k => k.punkter.map(p => p.name).filter(Boolean)))];
  const prov = navn.map(n => ({n, r: normaliser(n, o)}));
  const ok = prov.filter(x => x.r), ikke = prov.filter(x => !x.r);
  const GR = ['lokasjon', 'hoved', 'under', 'subdir', 'komponent', 'funksjonskode'];
  const hjelp = navn.length && !ok.length ? `<div class="nabo-norm-hjelp"><b>${T('Ingen av navnene passer', 'None of the names fit')}</b>
    <p>${T('Standardregexen venter navn som', 'The default regex expects names like')} <code>320_001_RT401_C</code>. ${T('Dine ser slik ut:', 'Yours look like this:')} ${navn.slice(0, 3).map(n => `<code>${esc(n)}</code>`).join(' ')}</p>
    <p>${T('Trenger du ikke dette, la det stå av. NABO deler navnet på _ og . av seg selv.', 'If you do not need this, leave it off. NABO splits the name on _ and . by itself.')}</p></div>` : '';
  $('naboNormTest').innerHTML = !navn.length
    ? `<div class="nabo-tom">${T('Legg til enheter for å prøve regexen på ekte navn.', 'Add devices to try the regex on real names.')}</div>`
    : `${hjelp}<div class="nabo-norm-sum"><b>${ok.length}</b> ${T('av', 'of')} ${navn.length} ${T('navn passer', 'names fit')}${
        o.norm.paa ? '' : ` · <span>${T('ikke i bruk ennå', 'not in use yet')}</span>`}</div>
      ${ok.length ? '' : '<i class="tom-norm" hidden></i>'}<table><thead><tr><th>${T('Navn', 'Name')}</th>${GR.map(g => `<th>${g}</th>`).join('')}<th>${T('Blir', 'Becomes')}</th></tr></thead>
      <tbody>${ok.slice(0, 200).map(x => `<tr><td class="t">${esc(x.n)}</td>${GR.map(g => `<td>${esc(x.r.g[g] ?? '')}</td>`).join('')}<td class="t blir">${esc(x.r.sti)}</td></tr>`).join('')}</tbody></table>
      ${ikke.length ? `<div class="nabo-diff-h borte">${T('Passer ikke', 'Does not fit')} <em>${ikke.length}</em></div>
        <div class="nabo-norm-ikke">${ikke.slice(0, 120).map(x => `<code>${esc(x.n)}</code>`).join('')}</div>` : ''}`;
}

/* ------------------------------------------------------- hand edits
   What used to be a round trip through Excel: click a tag, a description, a
   unit or the decimals and type; click trend or alarm to switch it. Tab moves
   down the column, as in a spreadsheet. An edit back to the automatic value
   removes itself, so "edited" always means different. */
function settRett(endringer) {
  const alle = Object.assign({}, naboInnst().rett);
  for (const [key, felt, verdi] of endringer) {
    const x = Object.assign({}, alle[key] || {});
    if (verdi === undefined) delete x[felt]; else x[felt] = verdi;
    if (Object.keys(x).length) alle[key] = x; else delete alle[key];
  }
  lagreAnlegg({rett: alle});
}

function radFor(key) { return naboResultat().rader.find(x => x.key === key); }

/* One tag edited by hand, read as a rule for the rest. The old and the new
   tag are compared part by part: what stands the same at the start and at
   the end is kept, and what changed in between is the edit.
     564.001.OU001.Plan1.100.RT601 -> Plan1.100.RT601   takes 564.001.OU001 off
   Tags that start the same way get the same change. When nothing else starts
   that way, the changed parts are looked for anywhere in a tag instead:
     ...SB500.I.tid -> ...SB500.Itid   swaps I.tid for Itid where it occurs. */
function stiEndring(fra, til) {
  const a = String(fra).split('.'), b = String(til).split('.');
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const xo = a.slice(p, a.length - s), xn = b.slice(p, b.length - s);
  return {foran: a.slice(0, p), xo, xn};
}
function brukEndring(e, sti, modus) {
  const d = sti.split('.');
  if (modus === 'start') {
    const m = [...e.foran, ...e.xo];
    if (!m.length || d.length <= m.length || m.some((x, i) => d[i] !== x)) return null;
    return [...e.foran, ...e.xn, ...d.slice(m.length)].join('.');
  }
  if (!e.xo.length) return null;
  if (modus === 'liknende') {
    const mal = e.xo.map(x => new RegExp('^' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\d+/g, '\\d+') + '$'));
    for (let s = 0; s + mal.length <= d.length; s++) {
      if (!mal.every((r, j) => r.test(d[s + j]))) continue;
      const ny = [...d.slice(0, s), ...e.xn, ...d.slice(s + mal.length)];
      return ny.length ? ny.join('.') : null;
    }
    return null;
  }
  if (modus === 'form' || modus === 'form2') {
    // Only dots moved (AV.40128 -> AV40128): the same joining wherever parts
    // have that shape, any number standing for any number.
    // Wider (form2): in a component code the letters may differ too, so SB500
    // stands for JP400 as well; a part without a number stays as written.
    const bred = modus === 'form2';
    const mal = e.xo.map(x => new RegExp('^' + x.split(/(\p{L}+|\d+)/u).map(t =>
      /^\d+$/.test(t) ? '\\d+'
      : bred && /\d/.test(x) && /^\p{L}+$/u.test(t) ? '\\p{L}+'
      : t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('') + '$', 'u'));
    const grupper = [];
    let i = 0;
    for (const n of e.xn) {
      let funnet = null;
      for (let k = 1; i + k <= e.xo.length && !funnet; k++) {
        const del = e.xo.slice(i, i + k);
        if (del.join('') === n) funnet = [k, ''];
        else if (del.join('_') === n) funnet = [k, '_'];
      }
      if (!funnet) return null;
      grupper.push(funnet); i += funnet[0];
    }
    if (i !== e.xo.length) return null;
    for (let s = 0; s + mal.length <= d.length; s++) {
      if (!mal.every((r, j) => r.test(d[s + j]))) continue;
      const biter = d.slice(s, s + mal.length), ny = [];
      let j = 0;
      for (const [k, skille] of grupper) { ny.push(biter.slice(j, j + k).join(skille)); j += k; }
      return [...d.slice(0, s), ...ny, ...d.slice(s + mal.length)].join('.');
    }
    return null;
  }
  for (let i = 0; i + e.xo.length <= d.length; i++) {
    if (e.xo.every((x, j) => d[i + j] === x)) {
      const ny = [...d.slice(0, i), ...e.xn, ...d.slice(i + e.xo.length)];
      return ny.length ? ny.join('.') : null;
    }
  }
  return null;
}
function foreslaLike(key, fra, til) {
  const bar = $('naboLike');
  if (!bar || fra === til) return;
  const e = stiEndring(fra, til);
  const andre = naboResultat().rader.filter(x => x.key !== key && !x.system);
  let modus = 'start';
  let treff = andre.map(x => [x, brukEndring(e, x.sti, 'start')]).filter(([, ny]) => ny && ny !== '');
  if (!treff.length) { modus = 'inni'; treff = andre.map(x => [x, brukEndring(e, x.sti, 'inni')]).filter(([, ny]) => ny); }
  treff = treff.filter(([x, ny]) => ny !== x.sti);
  // Taking a part out: parts of the same shape go too, if there are more of
  // them (Plan1 out, and Plan2 and Plan3 with it).
  if (!e.xn.length && /\d/.test(e.xo.join(''))) {
    const lik = andre.map(x => [x, brukEndring(e, x.sti, 'liknende')]).filter(([x, ny]) => ny && ny !== x.sti);
    if (lik.length > treff.length) { modus = 'liknende'; treff = lik; }
  }
  if (!treff.length && e.xo.join('').replace(/_/g, '') === e.xn.join('').replace(/_/g, '')) {
    modus = 'form';
    treff = andre.map(x => [x, brukEndring(e, x.sti, 'form')]).filter(([x, ny]) => ny && ny !== x.sti);
    // Hardly anything of the very same shape: try any component code.
    const bredt = andre.map(x => [x, brukEndring(e, x.sti, 'form2')]).filter(([x, ny]) => ny && ny !== x.sti);
    if (bredt.length > treff.length * 2) treff = bredt;
  }
  // The last part renamed right after a component code is worth remembering
  // for that kind of component (OE: FT=RT4), even with no other tag to change.
  const sist = e.foran[e.foran.length - 1] || '';
  const laer = e.xo.length === 1 && e.xn.length === 1 && KOMPONENT.test(sist) && !/^O[US]\d+$/i.test(sist)
    && String(fra).split('.').length === e.foran.length + 1 ? sist.replace(/\d/g, '').toUpperCase() : '';
  if (!treff.length && !laer) { bar.hidden = true; return; }
  if (!treff.length) {
    bar.innerHTML = `<span class="like-tekst">${esc(T(`Husk ${e.xo[0]} = ${e.xn[0]} for alle ${laer}?`, `Remember ${e.xo[0]} = ${e.xn[0]} for every ${laer}?`))}</span>
      <span class="like-eks">${esc(fra)} <i>→</i> ${esc(til)}</span>
      <button type="button" class="btn primary" id="naboLikeHusk">${T(`Husk for alle ${laer}`, `Remember for every ${laer}`)}</button>
      <button type="button" class="btn" id="naboLikeNei">${T('Nei', 'No')}</button>`;
    bar.hidden = false;
    koblHusk(bar, key, e, laer);
    $('naboLikeNei').onclick = () => { bar.hidden = true; };
    return;
  }
  const vis = (deler) => deler.join('.') || T('ingenting', 'nothing');
  const tekst = modus === 'start'
    ? (e.xn.length
        ? T(`Samme endring på ${treff.length === 1 ? '1 annen tagg' : treff.length + ' andre tagger'} som starter med «${vis([...e.foran, ...e.xo])}»?`,
            `The same change on ${treff.length === 1 ? '1 other tag' : treff.length + ' other tags'} starting with “${vis([...e.foran, ...e.xo])}”?`)
        : T(`Ta bort «${vis(e.xo)}» fra ${treff.length === 1 ? '1 annen tagg' : treff.length + ' andre tagger'} som starter slik?`,
            `Take “${vis(e.xo)}” off ${treff.length} other tags that start that way?`))
    : modus === 'form'
      ? T(`Samme sammenslåing (${vis(e.xo)} → ${vis(e.xn)}) i ${treff.length} andre tagger med samme form?`,
          `The same joining (${vis(e.xo)} → ${vis(e.xn)}) in ${treff.length} other tags of the same shape?`)
      : modus === 'liknende'
        ? T(`Ta bort «${vis(e.xo)}» og ledd av samme form (som ${vis(e.xo).replace(/\d+/g, 'N')}) fra ${treff.length} andre tagger?`,
            `Take \u201c${vis(e.xo)}\u201d and parts of the same shape (like ${vis(e.xo).replace(/\d+/g, 'N')}) off ${treff.length} other tags?`)
      : !e.xn.length
        ? T(`Ta bort «${vis(e.xo)}» fra ${treff.length} andre tagger?`, `Take \u201c${vis(e.xo)}\u201d off ${treff.length} other tags?`)
      : T(`Bytt «${vis(e.xo)}» med «${vis(e.xn)}» i ${treff.length} andre tagger?`,
          `Swap “${vis(e.xo)}” for “${vis(e.xn)}” in ${treff.length} other tags?`);
  const eks = treff.slice(0, 3).map(([x, ny]) => `${x.sti}  →  ${ny}`).join('\n');
  bar.innerHTML = `<span class="like-tekst" title="${esc(eks)}">${esc(tekst)}</span>
    <span class="like-eks">${esc(treff[0][0].sti)} <i>→</i> ${esc(treff[0][1])}</span>
    <button type="button" class="btn primary" id="naboLikeJa">${T(`Endre ${treff.length}`, `Change ${treff.length}`)}</button>
    ${laer ? `<button type="button" class="btn" id="naboLikeHusk">${T(`Husk for alle ${laer}`, `Remember for every ${laer}`)}</button>` : ''}
    <button type="button" class="btn" id="naboLikeNei">${T('Nei', 'No')}</button>`;
  bar.hidden = false;
  if (laer) koblHusk(bar, key, e, laer);
  $('naboLikeJa').onclick = () => {
    NABO.angre = naboInnst().rett;
    settRett(treff.map(([x, ny]) => [x.key, 'sti', ny === x.auto.sti ? undefined : ny]));
    bar.hidden = true;
    tegnNabo();
    toast(T(`${treff.length} tagger endret. Ctrl+Z angrer.`, `${treff.length} tags changed. Ctrl+Z undoes it.`));
    if (typeof brorKlasse === 'function') { brorKlasse('taster', 900); brorKlasse('fort', 900); }
  };
  $('naboLikeNei').onclick = () => { bar.hidden = true; };
}

/* "Remember for every OE": the renamed ending goes into the word list, so it
   happens by itself on every site from now on, and the hand edit that taught
   it is no longer needed. */
function koblHusk(bar, key, e, laer) {
  $('naboLikeHusk').onclick = () => {
    const fra = e.xo[0], til = e.xn[0];
    const linjer = String(naboInnst().ordlisteEgen || '').split(/\r?\n/).filter(l => l.trim());
    const i = linjer.findIndex(l => l.trim().toUpperCase().startsWith(laer + ':'));
    if (i >= 0) {
      const [hode, ...rest] = linjer[i].split(':');
      const par = rest.join(':').split(',').map(s => s.trim()).filter(s => s && s.split('=')[0].trim().toLowerCase() !== fra.toLowerCase());
      linjer[i] = `${hode.trim()}: ${[...par, `${fra}=${til}`].join(', ')}`;
    } else linjer.push(`${laer}: ${fra}=${til}`);
    lagreNabo({ordliste: linjer.join('\n')});
    settRett([[key, 'sti', undefined]]);
    bar.hidden = true;
    tegnNabo();
    toast(T(`${fra}=${til} gjelder nå for alle ${laer}`, `${fra}=${til} now applies to every ${laer}`));
  };
}

function rettCelle(td) {
  const key = td.dataset.k, felt = td.dataset.felt;
  const x = radFor(key);
  if (!x) return;
  const gammel = felt === 'enhet' && x.enhet === 'null' ? '' : String(x[felt] ?? '');
  const inn = document.createElement('input');
  inn.className = 'nabo-rett-inn';
  inn.value = gammel;
  inn.spellcheck = false;
  if (felt === 'des') { inn.type = 'number'; inn.min = 0; inn.max = 6; }
  td.textContent = '';
  td.appendChild(inn);
  inn.focus(); inn.select();
  let ferdig = false;
  const lagre = (flytt) => {
    if (ferdig) return; ferdig = true;
    let v = inn.value.trim();
    if (felt === 'des') v = Math.max(0, Math.min(6, parseInt(v, 10) || 0));
    if (felt === 'enhet' && v === '') v = 'null';
    const auto = x.auto[felt];
    const sd = felt === 'beskr' ? varSd(v) : null;
    if (sd && sd.rest !== v) {
      // A code typed into the description is an order for Alarm and Trend,
      // and the text keeps only the words - so it is never written twice.
      v = sd.rest;
      settRett([[key, 'beskr', v === String(auto) ? undefined : v],
                [key, 'klasse', sd.klasse === (x.auto.klasse || 0) ? undefined : sd.klasse],
                [key, 'trend', sd.trend === !!x.auto.trend ? undefined : sd.trend]]);
    } else settRett([[key, felt, String(v) === String(auto) ? undefined : v]]);
    tegnNabo();
    if (felt === 'sti' && v && String(v) !== gammel) foreslaLike(key, gammel, String(v));
    if (flytt) {
      const i = NABO.vist.indexOf(key) + flytt;
      const neste = NABO.vist[i];
      const c = neste && document.querySelector(`#naboTabell td[data-felt="${felt}"][data-k="${CSS.escape(neste)}"]`);
      if (c) { c.scrollIntoView({block: 'nearest'}); rettCelle(c); }
    }
  };
  inn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); lagre(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Tab') { e.preventDefault(); lagre(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ferdig = true; tegnNabo(); }
  });
  inn.addEventListener('blur', () => lagre(0));
}

function byttBryter(td) {
  const key = td.dataset.k, hva = td.dataset.bryter;
  const x = radFor(key);
  if (!x) return;
  if (hva === 'trend') {
    const ny = !x.trend;
    settRett([[key, 'trend', ny === !!x.auto.trend ? undefined : ny]]);
  } else {
    const ny = ((x.klasse || 0) + 1) % 4;
    settRett([[key, 'klasse', ny === (x.auto.klasse || 0) ? undefined : ny]]);
  }
  tegnNabo();
}

/* ------------------------------------------------------- ticked rows
   Dots all the way is the rule; the points that need an underscore at the
   end are ticked - one by one, Shift for a range, or every point that ends
   the same way - and set in one go. */
function velgRad(key, paa, omraade) {
  const vist = NABO.vist || [];
  const keys = omraade && NABO.sistValgt && vist.includes(NABO.sistValgt)
    ? (() => { const a = vist.indexOf(NABO.sistValgt), b = vist.indexOf(key);
               return vist.slice(Math.min(a, b), Math.max(a, b) + 1); })()
    : [key];
  keys.forEach(k => paa ? NABO.valgt.add(k) : NABO.valgt.delete(k));
  NABO.sistValgt = key;
  tegnValg();
}

/* Click a row as in Explorer: a click picks that one, Ctrl adds or removes,
   Shift takes everything from the last one. */
function klikkRad(key, e) {
  if (e.shiftKey) { velgRad(key, true, true); return; }
  if (e.ctrlKey || e.metaKey) { velgRad(key, !NABO.valgt.has(key), false); return; }
  const bare = NABO.valgt.size === 1 && NABO.valgt.has(key);
  NABO.valgt.clear();
  if (!bare) NABO.valgt.add(key);
  NABO.sistValgt = key;
  tegnValg();
}

/* The name pattern of a point: its last two parts, as *_HB_KV. Points that
   share it are the ones that want the same treatment. */
function navnMonster(x) {
  const biter = String(x.navn || '').split(/[_.\-\s]+/).filter(Boolean);
  return biter.length >= 3 ? biter.slice(-2).join('_').toLowerCase() : null;
}
function velgLike() {
  const rader = naboResultat().rader;
  const monstre = new Set(rader.filter(x => NABO.valgt.has(x.key)).map(navnMonster).filter(Boolean));
  const for_ = NABO.valgt.size;
  rader.forEach(x => { if (monstre.has(navnMonster(x))) NABO.valgt.add(x.key); });
  const ny = NABO.valgt.size - for_;
  const vis = [...monstre].slice(0, 3).map(m => '*_' + m.toUpperCase()).join(', ');
  toast(ny ? T(`${ny} til markert (${vis})`, `${ny} more ticked (${vis})`) : T('Ingen andre har samme navnemønster', 'No others share the name pattern'));
  tegnNabo();
}
function velgSammeType() {
  const rader = naboResultat().rader;
  const typer = new Set(rader.filter(x => NABO.valgt.has(x.key)).map(x => x.type));
  const for_ = NABO.valgt.size;
  rader.forEach(x => { if (typer.has(x.type)) NABO.valgt.add(x.key); });
  const ny = NABO.valgt.size - for_;
  toast(ny ? T(`${ny} til markert`, `${ny} more ticked`) : T('Ingen andre av samme type', 'No others of the same type'));
  tegnNabo();
}

function settHale(paa) {
  const keys = [...NABO.valgt];
  if (!keys.length) return;
  // A hand-written tag would hide the change, so it goes back to automatic.
  const auto = naboInnst().haleAuto;
  settRett(keys.flatMap(k => [[k, 'hale', paa ? true : (auto ? false : undefined)], [k, 'sti', undefined]]));
  toast(paa ? T(`${keys.length} med understrek i siste ledd`, `${keys.length} with an underscore in the last part`)
            : T(`${keys.length} tilbake til punktum hele veien`, `${keys.length} back to dots all the way`));
  tegnNabo();
}

/* ------------------------------------------------------- find and replace */
function erstattVerdi(verdi, er) {
  if (!er || !er.finn) return null;
  const v = String(verdi ?? '');
  let ny;
  if (er.regex) {
    try { ny = v.replace(new RegExp(er.finn, 'g'), er.med); er.feil = ''; }
    catch (e) { er.feil = e.message; return null; }
  } else ny = v.split(er.finn).join(er.med);
  return ny !== v ? ny : null;
}
function aapneErstatt() {
  if (!NABO.erstatt) NABO.erstatt = {felt: 'sti', finn: '', med: '', regex: false, bareViste: true};
  tegnNabo();
  setTimeout(() => $('naboErFinn')?.focus(), 30);
}
function lukkErstatt() { NABO.erstatt = null; tegnNabo(); }
function brukErstatt() {
  const er = NABO.erstatt;
  if (!er) return;
  const r = naboResultat();
  const vist = new Set(NABO.vist || []);
  const rader = r.rader.filter(x => !er.bareViste || vist.has(x.key));
  const endr = [];
  for (const x of rader) {
    const ny = erstattVerdi(x[er.felt], er);
    if (ny !== null) endr.push([x.key, er.felt, ny === String(x.auto[er.felt]) ? undefined : ny]);
  }
  if (!endr.length) return;
  NABO.angre = naboInnst().rett;
  settRett(endr);
  er.finn = ''; $('naboErFinn').value = '';
  $('naboErAngre').hidden = false;
  toast(T(`${endr.length} ${er.felt === 'sti' ? 'tagger' : 'beskrivelser'} endret`, `${endr.length} ${er.felt === 'sti' ? 'tags' : 'descriptions'} changed`));
  tegnNabo();
}

function koblNabo(ov) {
  // One timer per field: typing in the next field must not cancel this one.
  const tider = {};
  const senere = (fn, k = '') => { clearTimeout(tider[k]); tider[k] = setTimeout(fn, 160); };
  $('naboIniInn').onclick = () => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = '.ini';
    i.onchange = () => i.files[0] && lesIniFil(i.files[0]);
    i.click();
  };
  $('naboIniUt').onclick = lagIni;
  $('naboVar').onclick = () => eksporterVariabel();
  $('naboEde').onclick = eksporterEde;
  $('naboTilBog').onclick = () => { if (typeof aapneBog === 'function') aapneBog(); };
  $('naboTilBog').disabled = !NABO.kilder.some(k => !k.av);
  $('naboPer').onchange = (e) => { NABO.perEnhet = e.target.checked; lagreNabo({perEnhet: NABO.perEnhet}); };
  $('naboMappe').onchange = (e) => {
    if (e.target.value === '__velg') { velgMappe(); return; }
    lagreNabo({mappe: e.target.value}); fyllMapper();
  };
  $('naboVis').onclick = () => NABO.sistLagret && api('/api/vis-fil', {sti: NABO.sistLagret});
  hentMapper();
  const felt = {naboAnlegg: 'anleggsnavn', naboPrefiks: 'prefiks', naboCluster: 'cluster'};
  for (const [id, nokkel] of Object.entries(felt)) {
    $(id).addEventListener('input', (e) => senere(() => naboNyttNavn({[nokkel]: e.target.value.trim()}), id));
  }
  $('naboNormKnapp').onclick = () => { NABO.visning = 'norm'; ov.querySelector('.nabo-des').open = false; tegnNabo(); };
  $('naboPrefMod').onchange = (e) => { lagreNabo({prefMod: e.target.value}); tegnNabo(); };
  $('naboAnleggMod').onchange = (e) => { lagreNabo({foranAnlegg: e.target.value === 'tag'}); tegnNabo(); };
  const kutt = $('naboKutt');
  kutt.addEventListener('click', (e) => {
    if (e.target.closest('[data-ordliste]')) { NABO.ordApen = !NABO.ordApen; tegnNabo(); if (NABO.ordApen) $('naboOrd')?.focus(); return; }
    if (e.target.closest('[data-sbliste]')) { sbLagreListe(); return; }
    if (e.target.closest('[data-ordstd]')) { lagreNabo({ordliste: ''}); tegnNabo(); return; }
    const ha = e.target.closest('[data-hale]');
    if (ha) { lagreAnlegg({haleAuto: ha.checked}); tegnNabo(); return; }
    const sm = e.target.closest('[data-smart]');
    if (sm) { lagreAnlegg({smart: sm.dataset.smart === '1'}); tegnNabo(); return; }
    if (e.target.closest('[data-nullstill]')) {
      const r = naboResultat();
      const ender = r.rader.filter(x => x.rett.sti !== undefined || x.rett.hale)
        .flatMap(x => [[x.key, 'sti', undefined], [x.key, 'hale', undefined]]);
      NABO.angre = naboInnst().rett;
      settRett(ender);
      toast(T(`${ender.length / 2} tagger følger regelen igjen`, `${ender.length / 2} tags follow the rule again`));
      tegnNabo();
      return;
    }
    const b = e.target.closest('[data-kutt]');
    if (!b) return;
    const n = Number(b.dataset.kutt);
    // Clicking the last part already cut steps back one.
    lagreAnlegg({kuttN: n === naboInnst().kuttN ? n - 1 : n});
    tegnNabo();
  });
  kutt.addEventListener('change', (e) => {
    if (e.target.id === 'naboOrd') { lagreNabo({ordliste: e.target.value}); tegnNabo(); }
    if (e.target.matches('[data-px]')) { lagreAnlegg({pxModul: e.target.value}); tegnNabo(); }
    if (e.target.id === 'sbBygg') naboNyttNavn({prefiks: e.target.value.trim()});
    if (e.target.matches('[data-sblaast]')) { lagreAnlegg({sbLaast: e.target.checked}); tegnNabo(); }
  });
  kutt.addEventListener('mouseover', (e) => {
    const b = e.target.closest('.kutt-del');
    kutt.querySelectorAll('.kutt-del').forEach(x => x.classList.toggle('til', !!b && Number(x.dataset.kutt) <= Number(b.dataset.kutt)));
  });
  kutt.addEventListener('mouseleave', () => kutt.querySelectorAll('.kutt-del').forEach(x => x.classList.remove('til')));
  $('naboTrend').addEventListener('change', (e) => {
    const v = e.target.value.trim();
    if (!/^\d\d:\d\d:\d\d$/.test(v)) { toast(T('Skriv tiden som tt:mm:ss', 'Write the time as hh:mm:ss'), true); e.target.value = naboInnst().trend; return; }
    lagreNabo({trend: v}); tegnNabo();
  });
  ov.querySelector('.nabo-des-grid')?.addEventListener('change', (e) => {
    const k = e.target.dataset.eu; if (!k) return;
    const v = Math.max(0, Math.min(6, parseInt(e.target.value, 10) || 0));
    lagreNabo({eu: Object.assign({}, naboInnst().eu, {[k]: v})}); tegnNabo();
  });
  $('naboSok').addEventListener('input', (e) => { NABO.sok = e.target.value; senere(() => tegnNabo()); });
  $('naboTabell').addEventListener('click', (e) => {
    if (NABO.visning !== 'var') return;
    if (e.target.id === 'naboVelgAlle') {
      const vist = NABO.vist || [];
      if (e.target.checked) vist.forEach(k => NABO.valgt.add(k)); else vist.forEach(k => NABO.valgt.delete(k));
      tegnValg(); return;
    }
    const v = e.target.closest('.nabo-velg');
    if (v) { velgRad(v.dataset.k, v.checked, e.shiftKey); return; }
    const s = e.target.closest('td.sel-c');
    if (s) { klikkRad(s.dataset.k, e); return; }
    const g = e.target.closest('.nabo-gruppe-knapp');
    if (g) {
      const keys = naboResultat().rader.filter(x => x.enhetNavn === g.dataset.dev).map(x => x.key);
      const alle = keys.every(k => NABO.valgt.has(k));
      if (!(e.ctrlKey || e.metaKey || e.shiftKey)) NABO.valgt.clear();
      keys.forEach(k => alle ? NABO.valgt.delete(k) : NABO.valgt.add(k));
      tegnValg(); return;
    }
    const angre = e.target.closest('.nabo-angre');
    if (angre) {
      const key = angre.dataset.k;
      settRett(Object.keys(naboInnst().rett[key] || {}).map(f => [key, f, undefined]));
      tegnNabo(); return;
    }
    const b = e.target.closest('td[data-bryter]');
    if (b) { byttBryter(b); return; }
    const td = e.target.closest('td[data-felt]');
    if (td && !td.querySelector('input')) rettCelle(td);
  });
  $('naboHale').onclick = () => settHale(true);
  $('naboPunktum').onclick = () => settHale(false);
  $('naboMonster').onclick = velgLike;
  $('naboType').onclick = velgSammeType;
  $('naboMarkLukk').onclick = () => { NABO.valgt.clear(); tegnValg(); };
  $('naboErstattKnapp').onclick = () => (NABO.erstatt ? lukkErstatt() : aapneErstatt());
  $('naboErLukk').onclick = lukkErstatt;
  $('naboErBruk').onclick = brukErstatt;
  $('naboErAngre').onclick = () => {
    if (NABO.angre) { lagreAnlegg({rett: NABO.angre}); NABO.angre = null; }
    $('naboErAngre').hidden = true; tegnNabo();
  };
  const erOppdater = () => {
    const er = NABO.erstatt; if (!er) return;
    er.felt = $('naboErFelt').value; er.finn = $('naboErFinn').value; er.med = $('naboErMed').value;
    er.regex = $('naboErRe').checked; er.bareViste = $('naboErViste').checked;
    tegnNabo();
  };
  ['naboErFinn', 'naboErMed'].forEach(id => $(id).addEventListener('input', erOppdater));
  ['naboErFelt', 'naboErRe', 'naboErViste'].forEach(id => $(id).addEventListener('change', erOppdater));
  $('naboErFinn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); brukErstatt(); } });
  $('naboErMed').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); brukErstatt(); } });
  ov.querySelector('.nabo-er-raske').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $('naboErFinn').value = b.dataset.fra; $('naboErMed').value = b.dataset.til; erOppdater();
  });
  ov.querySelector('.nabo-visning').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    NABO.visning = b.dataset.v; tegnNabo();
  });
  ov.querySelector('.nabo-filter').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    NABO.filter = b.dataset.f; tegnNabo();
  });
  $('naboKliste').addEventListener('change', (e) => {
    const rad = e.target.closest('.nabo-k'); if (!rad) return;
    const k = NABO.kilder.find(x => x.id === rad.dataset.id); if (!k) return;
    if (e.target.classList.contains('nabo-k-med')) { k.av = !e.target.checked; tegnNabo(); }
  });
  $('naboKliste').addEventListener('input', (e) => {
    if (!e.target.classList.contains('nabo-k-navn')) return;
    const k = NABO.kilder.find(x => x.id === e.target.closest('.nabo-k').dataset.id);
    if (!k) return;
    senere(() => { lagreAnlegg({navn: Object.assign({}, naboInnst().navn, {[devNokkel(k)]: e.target.value.trim()})}); tegnNabo(); }, 'navn');
  });
  $('naboKliste').addEventListener('click', (e) => {
    if (!e.target.closest('.nabo-k-fjern')) return;
    const id = e.target.closest('.nabo-k').dataset.id;
    NABO.kilder = NABO.kilder.filter(x => x.id !== id); tegnNabo();
  });
  $('naboFil').addEventListener('change', (e) => { leggTilFiler(e.target.files); e.target.value = ''; });
  ov.addEventListener('keydown', (e) => {
    const z = e.target.closest && e.target.closest('.nabo-slipp, .nabo-start');
    if (z && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); z.querySelector('input[type=file]')?.click(); }
  });
  $('naboTabell').addEventListener('change', (e) => {
    if (!e.target.classList.contains('nabo-start-fil')) return;
    leggTilFiler(e.target.files); e.target.value = '';
  });
  const modal = ov.querySelector('.nabo-modal');
  modal.addEventListener('dragover', (e) => { e.preventDefault(); modal.classList.add('slipper'); });
  modal.addEventListener('dragleave', (e) => { if (!modal.contains(e.relatedTarget)) modal.classList.remove('slipper'); });
  modal.addEventListener('drop', (e) => {
    e.preventDefault(); modal.classList.remove('slipper');
    if (e.dataTransfer?.files?.length) leggTilFiler(e.dataTransfer.files);
  });
}

(function koblNaboInn() {
  const ov = $('naboOverlay');
  if (!ov) return;
  ov.addEventListener('scroll', (e) => {
    const tab = e.target;
    if (tab.id !== 'naboTabell' || !tab.dataset.flere || tab.scrollTop + tab.clientHeight < tab.scrollHeight - 600) return;
    grense += SIDE; tegnNabo();
  }, true);
  const b = $('varBtn');
  if (b) b.onclick = () => aapneNabo();
  const _sprak = settSprak;
  settSprak = function () {
    const r = _sprak.apply(this, arguments);
    if (!ov.hidden) tegnNabo(true);
    naboHusTittel();
    return r;
  };
})();

/* ---------------------------------------------------------- the family
   NABE and NABO live next door to each other. The house sits beside NABE's
   name in the top bar, behind a hairline fence; NABE glances at it when you
   point there, it stands beside him on the start screen, and N goes next
   door from anywhere. */
/* NABO talks from beside his house in the header, briefly. */
function naboSier(tekst) {
  const b = $('naboBoble');
  if (!b || $('naboOverlay').hidden) return;
  b.textContent = tekst;
  b.classList.add('inne');
  clearTimeout(naboSier.t);
  naboSier.t = setTimeout(() => b.classList.remove('inne'), 3200);
}

/* A little confetti from the chimney, once: the first Variabel file. In the
   theme's own colours, and not at all with motion off. */
function naboKonfetti() {
  const kilde = $('naboHusStor');
  if (!kilde || bevegelseAv()) return;
  const r = kilde.getBoundingClientRect();
  const farger = ['var(--accent)', 'var(--ok)', 'var(--warn)', 'var(--live)', 'var(--fg-2)'];
  for (let i = 0; i < 18; i++) {
    const p = document.createElement('span');
    p.className = 'nabo-konfetti';
    p.style.background = farger[i % farger.length];
    p.style.left = (r.left + r.width * .72) + 'px';
    p.style.top = (r.top + 4) + 'px';
    document.body.appendChild(p);
    const dx = (Math.random() - .3) * 120, dy = -40 - Math.random() * 50, rot = (Math.random() - .5) * 540;
    p.animate([{transform: 'translate(0,0) rotate(0)', opacity: 1},
               {transform: `translate(${dx * .6}px,${dy}px) rotate(${rot / 2}deg)`, opacity: 1, offset: .45},
               {transform: `translate(${dx}px,${dy + 110}px) rotate(${rot}deg)`, opacity: 0}],
              {duration: 1400 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.4,1)'}).finished
      .then(() => p.remove(), () => p.remove());
  }
  naboSier(T('Første fil fra naboen. Den henger vi opp.', 'The first file from next door. That one goes on the wall.'));
}

function naboHusTittel() {
  const b = $('naboHus');
  if (b) b.title = T('NABO, naboen: tagger og Variabel-fil (N)', 'NABO, the neighbour: tags and the Variabel file (N)');
}

(function familien() {
  const merke = document.querySelector('.topbar .brand-text');
  if (merke && !$('naboHus')) {
    const b = document.createElement('button');
    b.id = 'naboHus';
    b.className = 'nabo-hus-knapp';
    b.type = 'button';
    b.innerHTML = `${NABO_SVG}<span>NABO</span>`;
    // Beside the brand link, not in it: a button inside a link would navigate.
    (merke.closest('a') || merke).insertAdjacentElement('afterend', b);
    b.onclick = () => aapneNabo();   // looked up when clicked: NABU wraps it, and the wrap must run
    b.addEventListener('mouseenter', () => { if (typeof blikk === 'function') blikk(2.4, 0, 1200); });
    naboHusTittel();
  }

  document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return;
    const el = document.activeElement;
    if (el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) return;
    if (document.querySelector('.gs-overlay:not([hidden])') || $('startskjerm')) return;
    e.preventDefault();
    aapneNabo();
  });

  /* An EDE dropped anywhere on NABE goes next door: NABO opens with it. Only
     files NABO reads, and only when nothing else on the page took the drop. */
  const naboFil = (e) => [...(e.dataTransfer?.items || [])].some(i => i.kind === 'file')
    && $('naboOverlay').hidden && !document.querySelector('.gs-overlay:not([hidden])');
  window.addEventListener('dragover', (e) => { if (!e.defaultPrevented && naboFil(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (e.defaultPrevented || !naboFil(e)) return;
    const filer = [...e.dataTransfer.files].filter(f => /\.(csv|txt|ini)$/i.test(f.name));
    if (!filer.length) return;
    e.preventDefault();
    $('startskjerm')?.querySelector('.ss-videre')?.click();
    aapneNabo();
    leggTilFiler(filer);
  });

  /* ------------------------------------------------- the neighbours at rest
     When you have been away a while NABE dozes off, and soon after so does
     the house next door. Some minutes into the nap one of them wakes the
     other to play: the house tosses a ball over the fence, or NABE knocks on
     its wall. A few throws, then they are both tired again. Once per nap,
     and your mouse ends it. With motion off they only sleep. */
  const LEK = {leker: false, lekt: false, naar: 0, baller: []};
  const nyNaar = () => { LEK.naar = 120000 + 90000 + Math.random() * 150000; };
  nyNaar();
  const vent = (ms) => new Promise(r => setTimeout(r, ms));
  const midt = (el) => { const r = el.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; };

  async function kast(fra, til) {
    if (!LEK.leker) return;
    const a = midt(fra), b = midt(til);
    const ball = document.createElement('span');
    ball.className = 'nabo-ball';
    ball.title = T('Ta den.', 'Catch it.');
    ball.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      LEK.leker = false;
      LEK.baller.forEach(b => b.remove()); LEK.baller = [];
      const n = (loadPrefs().nabo?.fanget || 0) + 1;
      lagreNabo({fanget: n});
      if (typeof nabeSier === 'function') nabeSier(n === 1
        ? T('Du tok ballen. Det har ingen gjort før.', 'You caught the ball. Nobody has done that before.')
        : T(`Tatt igjen. ${n} baller nå. Vi teller.`, `Caught again. ${n} balls now. We are counting.`), 'fornoyd');
    });
    document.body.appendChild(ball);
    LEK.baller.push(ball);
    const hoyde = 26 + Math.random() * 10;
    const steg = Array.from({length: 13}, (_, i) => {
      const t = i / 12;
      return {transform: `translate(${a.x + (b.x - a.x) * t - 3}px, ${a.y - 6 + (b.y - a.y) * t - 4 * hoyde * t * (1 - t)}px)`};
    });
    if (typeof blikk === 'function') blikk(Math.sign(b.x - a.x) * 2.4, -1, 900);
    try { await ball.animate(steg, {duration: 820, easing: 'linear'}).finished; } catch {}
    ball.remove();
    LEK.baller = LEK.baller.filter(x => x !== ball);
    if (!LEK.leker) return;
    // The catch.
    if (til.id === 'naboHus') { til.classList.add('fange'); setTimeout(() => til.classList.remove('fange'), 380); }
    else if (typeof figur === 'function') figur('hopp', 550);
    await vent(260);
  }

  async function lek() {
    const m = nabeMerke(), h = $('naboHus');
    if (!m || !h || LEK.leker || bevegelseAv() || document.hidden
        || document.querySelector('.gs-overlay:not([hidden])') || $('startskjerm')) return;
    LEK.leker = true; LEK.lekt = true; LEK.avbrutt = false;
    // NABE's own clock would put him straight back to sleep; tell it he just moved.
    NABE.sist = Date.now() - 60000;
    const huset = Math.random() < 0.5;
    if (huset) {
      h.classList.remove('sover'); h.classList.add('vekk');
      await vent(700); h.classList.remove('vekk');
      await kast(h, m);
      m.classList.remove('sover'); nabeOppdater();
    } else {
      m.classList.remove('sover'); nabeOppdater();
      if (typeof blikk === 'function') blikk(2.4, 0, 2500);
      if (typeof figur === 'function') figur('hopp', 550);
      await vent(650); if (!LEK.leker) return;
      h.classList.add('banke'); await vent(700);
      h.classList.remove('banke', 'sover'); h.classList.add('vekk');
      await vent(650); h.classList.remove('vekk');
    }
    let fra = huset ? m : h, til = huset ? h : m;
    const runder = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < runder && LEK.leker && !LEK.avbrutt; i++) { await kast(fra, til); [fra, til] = [til, fra]; }
    if (!LEK.leker) return;
    if (LEK.avbrutt) { LEK.leker = false; LEK.avbrutt = false; h.classList.remove('sover'); return; }
    await vent(900);
    if (LEK.avbrutt) { LEK.leker = false; LEK.avbrutt = false; return; }
    m.classList.add('sover'); nabeOppdater();
    await vent(1400);
    if (LEK.avbrutt) { LEK.leker = false; LEK.avbrutt = false; m.classList.remove('sover'); nabeOppdater(); return; }
    if (LEK.leker) h.classList.add('sover');
    LEK.leker = false;
  }
  window.naboLek = lek;   // to try it without waiting

  setInterval(() => {
    const m = nabeMerke(), h = $('naboHus');
    if (!m || !h || LEK.leker || document.hidden) return;
    const stille = Date.now() - NABE.sist;
    const nabeSover = m.classList.contains('sover');
    if (nabeSover && stille > 140000) h.classList.add('sover');
    if (!nabeSover) h.classList.remove('sover');
    if (nabeSover && h.classList.contains('sover') && !LEK.lekt && stille > LEK.naar) lek();
  }, 1000);

  document.addEventListener('pointermove', () => {
    // You are back: they finish this throw and stay awake, and the ball in
    // the air is yours to catch.
    if (LEK.leker) LEK.avbrutt = true;
    const h = $('naboHus');
    if (h && h.classList.contains('sover')) {
      h.classList.remove('sover'); h.classList.add('vekk');
      setTimeout(() => h.classList.remove('vekk'), 600);
    }
    if (LEK.lekt) { LEK.lekt = false; nyNaar(); }
  }, {passive: true});

  // A scan that found something: a puff from next door. A file made: NABE
  // glances at the house.
  if (typeof nabeEtterSkann === 'function') {
    const _skann = nabeEtterSkann;
    nabeEtterSkann = function (n) {
      const r = _skann.apply(this, arguments);
      const h = $('naboHus');
      if (n > 0 && h && !bevegelseAv()) { h.classList.add('puff'); setTimeout(() => h.classList.remove('puff'), 1600); }
      return r;
    };
  }

  // Now and then, while awake, a little puff from the chimney.
  (function pust() {
    setTimeout(() => {
      const h = $('naboHus');
      if (h && !bevegelseAv() && !h.classList.contains('sover') && !LEK.leker && !document.hidden) {
        h.classList.add('puff'); setTimeout(() => h.classList.remove('puff'), 1600);
      }
      pust();
    }, 40000 + Math.random() * 50000);
  })();

  /* ----------------------------------------------------- small surprises
     The house dresses for the season; a few words typed in NABO's search get
     an answer; five knocks on the house in NABO and NABE asks who it is. */
  const d = new Date(), md = (d.getMonth() + 1) * 100 + d.getDate();
  const sesong = d.getMonth() === 11 && d.getDate() <= 26 ? 'jul' : md === 517 ? 'mai17' : md === 1031 ? 'halloween' : '';
  if (sesong) document.documentElement.classList.add('nabo-' + sesong);

  const SOK_SVAR = {
    yabe: ['Feil nabolag.', 'Wrong neighbourhood.'],
    excel: ['Ikke her. Aldri mer.', 'Not here. Never again.'],
    nabe: ['Han bor ved siden av. Han kjeder seg.', 'He lives next door. He is bored.'],
    nabo: ['Det er meg.', 'That is me.'],
    nti: ['Den får fila når du er klar.', 'It gets the file when you are ready.'],
  };
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'naboSok') return;
    const s = SOK_SVAR[e.target.value.trim().toLowerCase()];
    if (s) naboSier(T(...s));
  });

  let bank = [];
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#naboHusStor')) return;
    const naa = Date.now();
    bank = bank.filter(t => naa - t < 2000); bank.push(naa);
    const h = $('naboHusStor');
    h.classList.remove('banke'); void h.offsetWidth; h.classList.add('banke');
    clearTimeout(h._bank); h._bank = setTimeout(() => h.classList.remove('banke'), 380);
    if (bank.length >= 5) {
      bank = [];
      const titt = $('naboTitt');
      if (titt) { titt.classList.add('opp'); setTimeout(() => titt.classList.remove('opp'), 2600); }
      if (typeof nabeSier === 'function') nabeSier('Hvem banker?', 'skvatt');
      setTimeout(() => naboSier(T('Naboen.', 'The neighbour.')), 900);
    }
  });

  // On the start screen the neighbour stands beside NABE, and is a way in.
  const paaStart = () => {
    const l = $('startskjerm');
    const logo = l && l.querySelector('.ss-logo');
    if (!logo || logo.querySelector('.ss-nabo')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ss-nabo';
    b.title = T('NABO, naboen: tagger og Variabel-fil', 'NABO, the neighbour: tags and the Variabel file');
    b.innerHTML = NABO_SVG;
    b.onclick = () => { l.querySelector('.ss-videre')?.click(); setTimeout(aapneNabo, 280); };
    logo.appendChild(b);
  };
  const _start = visStartskjerm;
  visStartskjerm = function () {
    const r = _start.apply(this, arguments);
    paaStart();
    return r;
  };
  paaStart();
  setTimeout(paaStart, 300);
})();
