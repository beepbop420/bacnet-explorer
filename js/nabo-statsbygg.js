'use strict';
/* NABO for Statsbygg sites, and only for them: the three marks their manual
   asks for on every BACnet point.

   |A| the text a person reads        |A| Tilluftstemperatur
   |B| the BACnet mark                111069_3601_001_04_RTA01_PV
   |C| the mark on the thing itself   =360.001-RT401

   The rules are read off PA 5601 annex 5, BACnet Merkemanual, rev. 4 (07.2025):
     <building>_<system 4>_<number 3>_<sub 2>_<component 3 + number 2>_<function>
   - system: NS 3451 with one digit more. 360 is 3601, 310 is 3103 for tap
     water and 3101 for drains, all cooling is 3500, rooms are 5640.
   - sub number: supply 04, return 05, intake 01, exhaust 02, bypass 03, else
     00. In rooms it says what the thing is instead: 01 sensor, 02 actuator.
   - component: the third letter says where it sits. RTA in a duct, RTB in
     water, RTC in a room, RTD outside.
   - number: 1x is the heating coil, 2x the cooling coil, 3x the glycol
     recovery, 4x the combined coil, as the TFM numbers RT411, SB421 have it.
   - rooms end in the room: _R1001.
   In the controller the marks are split by _. In Niagara each mark but the
   last is a folder, so the variable file writes the same tag with dots.

   When the controller already has the marks (in Object Name or as |B| in the
   description) they are read, not made up again. */

const SB_BYGG = /^\d{6}$/;
const SB_MERKE = /^(\d{6})[._](\d{4})[._]([0-9U]{3})[._].+|^(\d{6})[._]OU[A-Z]\d+/;
const SB_SYSTEMKODE = {360: '3601', 310: '3103', 311: '3101', 330: '3500', 370: '3500', 563: '5640', 361: '3601', 362: '3602', 365: '3602'};
const SB_UTEN_FYSISK = 'Softwarepunkt. Fysisk merke eksisterer ikke';

/* The third letter, where one component code only comes in one kind. */
const SB_FAST = {DL: 'A', DP: 'Z', GL: 'Z', IC: 'A', IE: 'Z', IF: 'Z', IG: 'A', IK: 'Z', JK: 'Z', JP: 'A', JQ: 'A', JV: 'Z', JW: 'X', KA: 'A', LC: 'Z', LH: 'A',
  LI: 'B', LK: 'A', LQ: 'Z', LR: 'A', LU: 'Z', LV: 'A', LX: 'Z', LZ: 'B', ML: 'B', MT: 'Z', MW: 'B', NB: 'A', NT: 'A', NW: 'Z', QA: 'Z', QD: 'A', QE: 'B', QF: 'Z', QH: 'Z', QN: 'Z',
  QS: 'Z', RG: 'Z', RJ: 'Z', RM: 'B', RU: 'Z', SB: 'B', SC: 'Z', SI: 'Z', SK: 'Z', SM: 'B', SQ: 'Z', UM: 'Z', XF: 'Z', XG: 'Z', XH: 'Z', XM: 'Z', XO: 'Z', XQ: 'Z', XX: 'Z', XZ: 'A'};

/* What an ending is called. The energy meters have numbers instead of names. */
const SB_ENDELSE = {gn: 'C', c: 'C', au: 'C', ao: 'C', padrag: 'C', 'pådrag': 'C', utg: 'C', d: 'D', drift: 'D', s: 'S', start: 'S', a: 'A', err: 'A', feil: 'A', alm: 'A', alarm: 'A', f: 'A',
  kmd: 'KMD', vender: 'KMD', auto: 'KMD', sp: 'SP', spk: 'SPK', spakt: 'SPK', pv: 'PV', mv: 'MV', kv: 'KV', k: 'K', man: 'MAN', mdt: 'MDT', driftstid: 'MDT', timer: 'MDT',
  min: 'MIN', max: 'MAX', maks: 'MAX', com: 'COM', fb: 'FB', pos: 'FB', vol: 'Vol', flow: 'Vol', rst: 'RST', reset: 'RST', hyst: 'HYS', hys: 'HYS', komf: 'Komf', stdb: 'Stdb', natt: 'Natt', fros: 'Fros'};
const SB_MAALER = {kwh: 'MV1', energy: 'MV1', energi: 'MV1', kw: 'MV2', w: 'MV2', power: 'MV2', effekt: 'MV2', volume: 'MV3', volum: 'MV3', m3: 'MV4', flow: 'MV4', mengde: 'MV4',
  rt4: 'MV5', ft: 'MV5', turtemp: 'MV5', rt5: 'MV6', rt: 'MV6', returtemp: 'MV6', dt: 'MV7', difftemp: 'MV7', err: 'COM', com: 'COM'};

/* |A|, |B| and |C| out of a description, or null when it has none of them. */
function sbLes(tekst) {
  const t = String(tekst || '');
  if (!/\|\s*[ABC]\s*\|/.test(t)) return null;
  const ut = {a: '', b: '', c: ''};
  const deler = t.split(/\|\s*([ABC])\s*\|/);
  for (let i = 1; i < deler.length; i += 2) ut[deler[i].toLowerCase()] = deler[i + 1].trim();
  if (!ut.a) ut.a = deler[0].trim();
  return ut;
}

/* The description as the manual writes it. The mark goes in there only when
   the maker of the controller has locked Object Name. */
function sbBeskrivelse(m, laast) {
  const rent = v => String(v || '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim();
  return `|A| ${rent(m.a)}${laast ? ` |B| ${m.b}` : ''} |C| ${rent(m.c) || SB_UTEN_FYSISK}`;
}

/* 100501.3601.001.04.RTA01.PV, as folders, or '' when it is not such a mark.
   What the point does is one name however many words it has (K_X4, SP_Komf),
   and the room stays last, the way the import tool wants it. */
function sbTilSti(merke) {
  const t = String(merke || '').trim();
  if (!SB_MERKE.test(t)) return '';
  const d = t.split(/[._]/).filter(Boolean);
  if (/^OU[A-Z]\d/i.test(d[1])) return d.join('.');
  const rom = d[1].startsWith('56') && d.length > 5 && /^R[\wÆØÅæøå]+$/.test(d[d.length - 1]) ? [d.pop()] : [];
  const hode = d.slice(0, 3), rest = d.slice(3);
  if (/^\d{2}$/.test(rest[0] || '')) hode.push(rest.shift());
  if (rest.length > 1) hode.push(rest.shift());
  return [...hode, rest.join('_'), ...rom].filter(Boolean).join('.');
}

function sbSystem(kode, tekst) {
  if (kode === '310' && /spillvann|avl(ø|oe|o)p|pumpekum|fettutskill|oljeutskill|sluk/i.test(tekst)) return '3101';
  if (kode === '320' && /sn(ø|oe|o)smelt|gatevarme/i.test(tekst)) return '7320';
  return SB_SYSTEMKODE[kode] || kode + '0';
}

/* RT401 in 3601 -> RTA01, RT411 in the same unit -> RTB11 (the water side). */
function sbBokstav(kode, nr, sys, tekst, digital) {
  const luft = sys.startsWith('36'), rom = sys.startsWith('56'), n = Number(nr.slice(-2)) || 0;
  const vann = luft && n >= 10 && n < 50;
  // The outdoor sensor by its number, or by its text when the number says nothing: a knee of a curve is
  // called utetemperatur too, and sits on the supply sensor.
  const ute = nr[0] === '9' || (/^[06]/.test(nr) && /\bute(temp|f(ø|oe)ler|luftstemp|klima)|utend(ø|oe)rs/i.test(tekst));
  if (kode === 'RT') return ute ? 'D' : rom || (luft && nr[0] === '6') ? 'C' : luft && !vann ? 'A' : 'B';
  if (kode === 'RP' || kode === 'RD' || kode === 'RF') return luft && !vann ? 'A' : 'B';
  if (kode === 'RH') return ute ? 'C' : rom || nr[0] === '6' ? 'B' : luft ? 'A' : 'C';
  if (kode === 'RY') return !rom && (digital || /r(ø|oe)yk|brann/i.test(tekst)) ? 'E' : 'A';
  if (kode === 'QT') return luft && !/brann|overopph|motor/i.test(tekst) ? 'A' : 'B';
  if (kode === 'XS') return /service|sikkerhetsbryter/i.test(tekst) ? 'D' : /test/i.test(tekst) ? 'E' : 'A';
  if (kode === 'OE') return /^(43|44|46|47)/.test(sys) ? (/nettanalys/i.test(tekst) ? 'C' : 'B') : 'A';
  if (kode === 'OU') return rom ? 'B' : /brann/i.test(tekst) ? 'E' : /n(ø|oe)dlys/i.test(tekst) ? 'F' : 'A';
  if (kode === 'LB') return rom ? 'B' : 'A';
  if (kode === 'RB') return /lux|lys(m(å|aa)ler|niv)/i.test(tekst) && !/bevegelse/i.test(tekst) ? 'B' : 'A';
  if (kode === 'MO') return /olje/i.test(tekst) ? 'B' : 'A';
  return SB_FAST[kode] || 'Z';
}

function sbUnder(kode, nr, sys) {
  if (sys.startsWith('56')) {
    if (/^(RT|RY|RH|RB|RG|RJ|RU|GL|XS)$/.test(kode)) return '01';
    if (/^(SB|SC|SM|LC|LH|LZ|LB)$/.test(kode)) return '02';
    if (/^(SQ|SK)$/.test(kode)) return {4: '04', 5: '05'}[nr[0]] || '00';
    return /^U/.test(kode) ? '03' : '00';
  }
  if (sys.startsWith('4')) return '00';
  return {1: '01', 2: '02', 3: '03', 4: '04', 5: '05'}[nr[0]] || '00';
}

/* What the point does. The ending says it; without one the kind of object does. */
function sbFunksjon(hale, kode, p, regulert) {
  const t = String((p && p.type) || '');
  const d = String(hale || '').split(/[._]/).filter(Boolean);
  if (kode === 'OE' && d.length === 1 && SB_MAALER[d[0].toLowerCase()]) return SB_MAALER[d[0].toLowerCase()];
  const ut = d.map(x => SB_ENDELSE[x.toLowerCase()] || (/^[XY]\d$/i.test(x) ? x.toUpperCase() : x));
  if (!ut.length) {
    if (/^(QD|QT|QF|QH|QN|QS|QE|XF|RY)$/.test(kode) && t.startsWith('binary')) return 'A';
    return t === 'analog-input' ? 'MV' : t === 'analog-output' ? 'C' : t === 'binary-input' ? 'D' : t === 'binary-output' ? 'S'
      : t.startsWith('multi') ? 'KMD' : t === 'binary-value' ? 'BV' : /^R/.test(kode) ? 'MV' : 'KV';
  }
  // A measured value that something is regulated by is the process value.
  if (ut.length === 1 && ut[0] === 'MV' && regulert) ut[0] = 'PV';
  return ut.join('_');
}

const SB_KOMP = /^([A-ZÆØÅ]{2})(\d{2,4})$/i;

/* A tag as NABO writes it otherwise (360.001.RT401.SP) as their mark and the
   mark on the thing: {b, c, deler}. */
function sbFraTag(sti, bygg, p, valg = {}) {
  const by = SB_BYGG.test(String(bygg || '').trim()) ? String(bygg).trim() : 'AAAAAA';
  const tekst = `${(p && p.description) || ''} ${(p && p.name) || ''}`;
  const d = String(sti || '').split('.').filter(Boolean);
  if (/^SYSTEM$/i.test(d[0] || '')) {
    const ou = d.find(x => /^O[US]\d+$/i.test(x)), rest = d.slice(1).filter(x => x !== ou);
    const nr = (ou || '1').replace(/\D/g, '').padStart(4, '0');
    const inn = rest.map(x => { const m = /^XZ(\d+)$/i.exec(x); return m ? 'XZA' + m[1].slice(-2).padStart(2, '0') : x; });
    return {b: [by, 'OUA' + nr, ...inn].join('_'), c: ou ? `+${by}=434.001-${ou}` : ''};
  }
  const si = d.findIndex((x, i) => /^\d{3}$/.test(x) && /^\d{2,4}$/.test(d[i + 1] || ''));
  if (si < 0) return {b: [by, ...d].join('_'), c: ''};
  const sys = sbSystem(d[si], tekst), lop = d[si + 1].padStart(3, '0').slice(-3);
  const ki = d.findIndex((x, i) => i > si + 1 && SB_KOMP.test(x) && !/^O[US]\d/i.test(x) && !(sys.startsWith('56') && /^[A-Z]{1,2}\d{3,4}$/.test(x) && i === si + 2 && SB_KOMP.test(d[i + 1] || '')));
  // What stands between the system and the component is the room, or a part.
  const mellom = d.slice(si + 2, ki < 0 ? d.length - 1 : ki).filter(x => !/^(O[US]\d+|Plan[ _]?\w+|Rom|Diverse)$/i.test(x));
  const rom = sys.startsWith('56') && !mellom.length && /^\d{4}$/.test(d[si + 1]) ? d[si + 1] : mellom.map(x => x.replace(/^rom[_ ]?/i, '')).join('').replace(/[^\wÆØÅæøå]/g, '');
  const romHale = rom ? ['R' + rom] : [];
  const nr = sys.startsWith('56') && d[si + 1].length === 4 ? '001' : lop;
  if (ki < 0) {
    const siste = d.slice(si + 2 + mellom.length).filter(x => !/^Diverse$/i.test(x));
    return {b: [by, sys, nr, '00', sbFunksjon(siste.join('_') || 'KV', '', p, false), ...romHale].join('_'), c: ''};
  }
  const [, kodeRaa, tall] = SB_KOMP.exec(d[ki]);
  // A fan that is told how fast to run is run by its frequency converter, and that is where the signals are.
  const kode = kodeRaa.toUpperCase() === 'JV' && sys.startsWith('36') && valg.omformer ? 'LR' : kodeRaa.toUpperCase();
  const komp = kode + sbBokstav(kode, tall, sys, tekst, String((p && p.type) || '').startsWith('binary')) + tall.slice(-2).padStart(2, '0');
  const hale = d.slice(ki + 1).join('_');
  const funk = sbFunksjon(hale, kode, p, !!valg.regulert);
  return {b: [by, sys, nr, sbUnder(kode, tall, sys), komp, funk, ...romHale].join('_'), c: `=${d[si]}.${d[si + 1]}-${kodeRaa.toUpperCase()}${tall}`};
}

/* Everything about one point: the marks it has, and the ones it should have. */
function sbPunkt(p, sti, bygg, valg = {}) {
  const har = sbLes(p.description) || {a: '', b: '', c: ''};
  const navnet = SB_MERKE.test(String(p.name || '').trim()) ? String(p.name).trim() : '';
  const lest = SB_MERKE.test(har.b) ? har.b : navnet;
  const laget = lest ? null : sbFraTag(sti, bygg, p, valg);
  const b = (lest || laget.b).replace(/\./g, '_');
  return {b, c: har.c || (laget ? laget.c : sbFysisk(b)), a: har.a, lest: !!lest, sti: sbTilSti(b) || b.replace(/_/g, '.')};
}

/* The mark on the thing, worked out from the BACnet mark: 04 and RTA01 is RT401. */
function sbFysisk(b) {
  const m = /^\d{6}_(\d{3})(\d)_(\w{3})_(\d{2})_([A-ZÆØÅ]{2})[A-ZÆØÅ](\d{2,4})_/.exec(b);
  if (!m) return '';
  const rom = m[1] === '564';
  const forst = rom ? '6' : m[4] === '00' ? '0' : String(Number(m[4]));
  return `=${m[1]}.${m[3]}-${m[5]}${forst}${m[6].slice(-2)}`;
}

/* What the other signals of a component say about it. A setpoint or a curve
   beside the measurement: something is regulated by it, and it is _PV. A fan
   with a speed: a frequency converter runs it. */
function sbNaboer(stier) {
  const regulert = new Set(), omformer = new Set();
  for (const s of stier) {
    const m = /^(.*\.([A-ZÆØÅ]{2})\d{2,4})\.(.+)$/i.exec(s);
    if (!m) continue;
    if (/^(SP\w*|SPK|K(?:[._].*)?)$/i.test(m[3])) regulert.add(m[1]);
    if (m[2].toUpperCase() === 'JV' && /^(C|AO|Gn|Pådrag)$/i.test(m[3])) omformer.add(m[1]);
  }
  return {regulert, omformer};
}
function sbValg(sti, naboer) {
  const k = String(sti).split('.').slice(0, -1).join('.');
  return naboer ? {regulert: naboer.regulert.has(k), omformer: naboer.omformer.has(k)} : {};
}

/* The site is one of theirs when half of the controllers or a good share of the points carry the marks already. A unit that comes with
   its own controls has a name of its own and has no say. One marked controller among seventeen others does not make it a Statsbygg
   site: its points are read by their marks all the same, and the rest of the plant keeps its tags. */
function sbErAnlegg() {
  const enheter = ((typeof S !== 'undefined' && S.devices) || []).filter(d => (typeof erBacnet !== 'function' || erBacnet(d)) && !AGGREGAT_FABRIKAT.test(`${d.vendor_name || ''} ${d.object_name || ''}`));
  const merket = enheter.filter(d => /^\d{6}_OU[A-Z]\d+/i.test(d.object_name || '')).length;
  if (merket && merket * 2 >= enheter.length) return true;
  const kilder = (typeof NABO !== 'undefined' && NABO.kilder) || [];
  let alle = 0, med = 0;
  for (const k of kilder) for (const p of (k.punkter || []).slice(0, 400)) {
    alle++;
    if (SB_MERKE.test(String(p.name || '')) || /\|\s*[BC]\s*\|/.test(String(p.description || ''))) med++;
  }
  return alle > 20 && med / alle >= 0.4;
}
/* The point says its own mark, in its name or in its text. */
const sbHarMerke = (p) => SB_MERKE.test(String(p.name || '').trim()) || /\|\s*B\s*\|/.test(p.description || '') && SB_MERKE.test(sbLes(p.description).b);

/* The building number, when the plant says it itself. */
function sbByggnummer(kilder) {
  const n = new Map();
  const ta = v => { const m = /^(\d{6})[._](?:\d{4}|OU[A-Z])/.exec(String(v || '').trim()); if (m) n.set(m[1], (n.get(m[1]) || 0) + 1); };
  for (const k of kilder || []) for (const p of (k.punkter || []).slice(0, 400)) { ta(p.name); const l = sbLes(p.description); if (l) ta(l.b); }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

/* ---------------------------------------------------------- the panel */
function sbPanel(r, o, t) {
  if (o.pxModul !== 'statsbygg' || !r.rader.length) return '';
  const uten = r.rader.filter(x => /^AAAAAA/.test(x.merke || '')).length;
  const har = r.rader.filter(x => x.merkeLest).length;
  const eks = r.rader.find(x => x.fysisk && /PV|MV/.test(x.sti)) || r.rader.find(x => x.fysisk) || r.rader[0];
  const linje = (b, tekst) => `<span class="sb-abc"><i>|${b}|</i><code>${esc(tekst || '')}</code></span>`;
  return `<div class="sb-panel">
    <span class="kutt-tittel">${T('Merking etter Statsbyggs merkemanual', 'Marks after Statsbygg\'s tag manual')}</span>
    <label class="sb-bygg">${T('Byggnummer', 'Building number')}
      <input type="text" id="sbBygg" inputmode="numeric" maxlength="6" placeholder="100501" value="${esc(SB_BYGG.test((t.prefiks || '').trim()) ? t.prefiks.trim() : '')}" aria-invalid="${uten ? 'true' : 'false'}"></label>
    <label class="kutt-valg" title="${esc(T('Noen produsenter låser Object Name. Da skal merket stå som |B| i beskrivelsen.', 'Some makers lock Object Name. The mark then goes in the description as |B|.'))}"><input type="checkbox" data-sblaast ${o.sbLaast ? 'checked' : ''}> ${T('Object Name er låst i undersentralen', 'Object Name is locked in the controller')}</label>
    <button type="button" class="sb-lagre" data-sbliste>${T('Lagre merkeliste', 'Save the mark list')}</button>
    <div class="sb-eks">${linje('A', eks.beskr)}${linje('B', eks.merke)}${linje('C', eks.fysisk || SB_UTEN_FYSISK)}</div>
    <span class="lite">${uten ? T('Skriv byggnummeret, seks siffer. Det er byggets nummer, ikke eiendommens.', 'Write the building number, six digits. The building\'s, not the property\'s.')
      : har ? T(`${har} av ${r.rader.length} punkter har merket fra før, og det er brukt som det står.`, `${har} of ${r.rader.length} points have the mark already, and it is used as it stands.`)
        : T('I undersentralen står merket med understrek. I fila til Niagara står det med punktum, for hvert ledd er en mappe.', 'In the controller the mark is written with underscores. In the file for Niagara it has dots, since each part is a folder.')}</span></div>`;
}

/* One line per point for the person who programs the controller: what the
   point is called now, and what the three marks should be. */
function sbListe(r, laast) {
  const f = v => { const s = String(v ?? '').replace(/[\r\n]+/g, ' ').trim(); return /[;"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const hode = ['Undersentral', 'Objekttype', 'Instans', 'Object Name nå', 'Object Name', 'Description', 'A Beskrivende tekst', 'B BACnet-merke', 'C Fysisk merke', 'Endres'];
  const rader = r.rader.map(x => {
    const m = {a: x.beskr, b: x.merke, c: x.fysisk};
    const navn = laast ? x.navn : x.merke;
    return [x.enhetNavn, x.typeNavn, x.inst, x.navn, navn, sbBeskrivelse(m, laast), x.beskr, x.merke, x.fysisk || SB_UTEN_FYSISK, x.merkeLest ? 'nei' : 'ja'].map(f).join(';');
  });
  return [hode.join(';'), ...rader].join('\r\n') + '\r\n';
}
function sbLagreListe() {
  const r = naboResultat(), o = naboInnst(), t = tagInnstillinger();
  if (!r.rader.length) return;
  const navn = `${(t.anleggsnavn || t.prefiks || 'Anlegg').trim().replace(/[\\/:*?"<>|\s]+/g, '_')}_merkeliste.csv`;
  naboLagre(navn, '﻿' + sbListe(r, o.sbLaast), 'text/csv;charset=utf-8').then((ok) => ok && toast(T(`${navn} lagret i ${mappeNavn()}`, `${navn} saved in ${mappeNavn()}`)));
}

if (typeof module !== 'undefined') module.exports = {sbLes, sbBeskrivelse, sbFraTag, sbPunkt, sbFysisk, sbTilSti, sbNaboer, sbValg, sbListe, SB_MERKE};
