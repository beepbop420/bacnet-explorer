/* NABO as a page of its own, and what NABO proposes.

   NABE and NABO are two pages with a tab each, not one window on top of the other. While NABO is up, NABE's
   own keys are not heard. The column on the right goes through the result and says what should be done next,
   with what it will change and one button that does it; every such step can be undone.
   Loaded after nabo.js and nabo-fasit.js and shares their globals. */
'use strict';

const RAAD = {angre: [], skjult: new Set(), for: null, liste: [], kolonner: false, oppe: null};
const naboSideOppe = () => document.body.classList.contains('side-nabo');

/* ------------------------------------------------------------ the two tabs */
(function faner() {
  const ov = $('naboOverlay'), app = document.querySelector('.app'), fot = app?.querySelector(':scope > footer');
  if (!ov || !app) return;
  ov.classList.remove('gs-overlay');
  ov.classList.add('nabo-side');
  ov.removeAttribute('role');
  ov.removeAttribute('aria-modal');
  app.insertBefore(ov, fot || null);
  const nabe = $('brandLink'), nabo = $('naboHus');
  if (nabe) { nabe.classList.add('side-fane'); nabe.addEventListener('click', () => lukkNabo()); }
  if (nabo) nabo.classList.add('side-fane');
  // Picking a point anywhere in NABE (the palette, a search) is a wish to see it.
  if (typeof etter === 'function') etter('selectPoint', () => { if (naboSideOppe()) lukkNabo(); });
})();

function naboTilbake() {
  if (NABO.erstatt) lukkErstatt();
  else if (NABO.valgt.size) { NABO.valgt.clear(); tegnValg(); }
  else if (NABO.bare) { NABO.bare = null; tegnNabo(); }
  else if (NABO.visning !== 'var') { NABO.visning = 'var'; tegnNabo(); }
  else if (NABO.sok) { NABO.sok = ''; $('naboSok').value = ''; tegnNabo(); }
}

/* On the window and first in line, so NABE's one-letter keys never reach a page that is not there. */
window.addEventListener('keydown', (e) => {
  if (!naboSideOppe() || document.querySelector('.gs-overlay:not([hidden]), .dlg-lag, .menu-pop:not([hidden])')) return;
  const felt = e.target.closest?.('input, textarea, select, [contenteditable="true"]');
  const stopp = () => { e.preventDefault(); e.stopPropagation(); };
  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === 'h' && NABO.visning === 'var') { stopp(); aapneErstatt(); }
    else if (k === 'f') { stopp(); $('naboSok')?.focus(); $('naboSok')?.select(); }
    else if (k === 'z' && !felt) { stopp(); naboAngre(); }
    return;
  }
  if (e.key === 'Escape') {
    if (e.target.classList?.contains('nabo-rett-inn')) return;   // the cell cancels itself
    stopp();
    // a ticked box is not a text field: Escape there still steps back
    if (felt && !felt.matches('input[type=checkbox], input[type=radio]')) felt.blur(); else naboTilbake();
    return;
  }
  if (felt) return;
  if (e.key === '/') { stopp(); $('naboSok')?.focus(); return; }
  if (e.key.toLowerCase() === 'n' && !e.altKey) { stopp(); sideBytte(() => lukkNabo()); return; }
  const egen = e.target.closest?.('#naboOverlay button, #naboOverlay label, #naboOverlay summary');
  if (egen && (e.key === ' ' || e.key === 'Enter')) return;
  if (e.key.length === 1 || /^Arrow|^(Home|End)$/.test(e.key)) e.stopPropagation();
}, true);

/* Devices read by NABE while this page is up come along by themselves. */
setInterval(() => {
  if (!naboSideOppe() || document.hidden || document.querySelector('.nabo-rett-inn')) return;
  const naa = naboAnleggKilder().map(k => k.id + ':' + k.punkter.length).join();
  const vist = NABO.kilder.filter(k => k.type !== 'ede').map(k => k.id + ':' + k.punkter.length).join();
  if (naa !== vist) { oppdaterKilder(); tegnNabo(); }
}, 3000);

/* --------------------------------------------- a tick is only a tick */
/* The rows themselves are touched, nothing is worked out again and nothing moves. */
function tegnValg() {
  const tab = $('naboTabell');
  const tbody = tab?.querySelector('table.nabo-rettbar tbody');
  if (!tbody) { tegnNabo(); return; }
  [...tbody.children].forEach((tr, i) => {
    const boks = tr.querySelector('.nabo-velg');
    if (!boks) return;
    const valgt = NABO.valgt.has(boks.dataset.k);
    if (boks.checked !== valgt || tr.classList.contains('valgt') !== valgt) {
      boks.checked = valgt;
      tr.classList.toggle('valgt', valgt);
      VIST_HTML[i] = null;       // drawn again the next time the table is
    }
  });
  const n = NABO.valgt.size;
  $('naboMarkert').hidden = NABO.visning !== 'var' || !n;
  $('naboMarkTall').innerHTML = T(`<b>${n}</b> markert`, `<b>${n}</b> ticked`);
  const alle = $('naboVelgAlle');
  if (alle) alle.checked = !!(NABO.vist || []).length && NABO.vist.every(k => NABO.valgt.has(k));
}

/* ----------------------------------------------------- the file made last */
/* NABO keeps what the last Variabel file said, per site, so the next visit can say what has changed
   without anyone finding the file again. Kept apart from the settings: it is large and rarely read. */
const SIST_FELT = [2, 3, 4, 5, 7, 8, 9, 10, 11, 12];
const sistNokkel = () => 'nabe_nabo_sist:' + anleggNokkel();
function naboHuskFil() {
  const rader = naboResultat().rader.filter(x => varIFila(x.type)).map(x => { const f = utLinje(x).split(';'); return SIST_FELT.map(i => f[i] || ''); });
  try { localStorage.setItem(sistNokkel(), JSON.stringify({tid: Date.now(), rader})); }
  catch { toast(T('Fila er laget, men for stor til å huskes til neste gang', 'The file is made, but too large to remember for next time')); }
  RAAD.for = null;
  if (naboSideOppe()) tegnNabo();
}
/* The remembered file, for the devices that are loaded now. A device left out today is not «gone». */
function sisteFil(r) {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(sistNokkel())); } catch {}
  if (!s || !Array.isArray(s.rader)) return null;
  const her = new Set(r.rader.map(x => x.enhetNavn));
  const rader = s.rader.filter(v => her.has(v[0])).map(v => { const f = new Array(34).fill(''); SIST_FELT.forEach((i, j) => { f[i] = v[j]; }); return f; });
  if (!rader.length) return null;
  const d = new Date(s.tid), to = n => String(n).padStart(2, '0');
  const naar = `${to(d.getDate())}.${to(d.getMonth() + 1)} ${T('kl.', 'at')} ${to(d.getHours())}:${to(d.getMinutes())}`;
  return {fil: T(`Forrige fil, ${naar}`, `Last file, ${naar}`), rader, naar};
}
function siden(r) {
  const s = r.rader.length ? sisteFil(r) : null;
  if (!s) return null;
  const forrige = NABO.fasit;
  NABO.fasit = s;
  const d = naboDiff(r);
  NABO.fasit = forrige;
  return {s, nye: d.nye.length, endret: d.endret.length, borte: d.borte.length};
}
function sammenlignForrige() {
  const s = RAAD.siden ? RAAD.siden.s : null;
  if (s) { NABO.fasit = s; NABO.visning = 'diff'; tegnNabo(); }
  else if (NABO.fasit) { NABO.visning = 'diff'; tegnNabo(); }
  else velgFasit();
}

/* ------------------------------------------------------------ what next */
function naboHusk() {
  const naa = JSON.stringify(loadPrefs().nabo || {});
  if (RAAD.angre[RAAD.angre.length - 1] === naa) return;
  RAAD.angre.push(naa);
  if (RAAD.angre.length > 40) RAAD.angre.shift();
}
function naboAngre() {
  if (!RAAD.angre.length) return;
  savePrefs({nabo: JSON.parse(RAAD.angre.pop())});
  naboNaa();
  toast(T('Angret', 'Undone'));
}

const NIAGARA_OK = /[^A-Za-z0-9_.$+=]/g;
function niagaraVennlig(sti) {
  const bytt = {æ: 'ae', ø: 'o', å: 'a', Æ: 'Ae', Ø: 'O', Å: 'A'};
  return String(sti).replace(/[æøåÆØÅ]/g, c => bytt[c]).replace(NIAGARA_OK, '_').replace(/_{2,}/g, '_').replace(/_?\._?/g, '.').replace(/^[_.]+|[_.]+$/g, '');
}

/* An air handler named in English has no codes to draw a system picture from. What each point is has been read from its name, so the code it
   would have had can be written. Only the system number is a guess, and it is taken from the name when there is one in it. */
const TFM_KODE = {'temp:ute': 'RT901', 'temp:tilluft': 'RT401', 'temp:ettergjenvinner': 'RT402', 'temp:avtrekk': 'RT501', 'temp:avkast': 'RT502', 'vifte:tilluft': 'JV401', 'vifte:avtrekk': 'JV501', 'ventil:varmebatteri': 'SB401', 'ventil:kjolebatteri': 'SB402',
  'ventil:ettervarme': 'SB403', 'ventil:forvarme': 'SB404', 'pumpe:varmebatteri': 'JP401', 'pumpe:kjolebatteri': 'JP402', 'pumpe:ettervarme': 'JP403', 'pumpe:forvarme': 'JP404', 'spjeld:inntak': 'KA401', 'spjeld:avkast': 'KA501', 'gjenvinner:gjenvinner': 'LX401',
  'trykk:tilluft': 'RP401', 'trykk:avtrekk': 'RP501', 'mengde:tilluft': 'RF401', 'mengde:avtrekk': 'RF501', 'filter:inntak': 'RD401', 'filter:avtrekk': 'RD501', 'co2:avtrekk': 'RY501', 'fukt:tilluft': 'RH401', 'fukt:avtrekk': 'RH501', 'frost:varmebatteri': 'QT401'};
const TFM_HALE = {pv: '', sp: '_SP', paadrag: '_AO', drift: '_Drift', start: '_Start', alarm: '_Feil'};
function tfmAvEngelsk(p) {
  if (!p || p._fab !== 'engelsk' || !window.nabeTolk) return null;
  const x = p._feng ? window.nabeTolk.tolkPunkt(p).fast : null, kode = x && TFM_KODE[`${x.art}:${x.sted || x.hvor || ''}`], hale = x && TFM_HALE[x.rolle];
  return {agg: p._fsys || '', kode: kode && hale !== undefined && !(x.art === 'frost') ? kode + hale : kode || ''};
}
function tfmForslag(rader) {
  const med = rader.filter((x) => x.tfm && x.rett.sti === undefined && !x.merke); if (!med.length) return null;
  const flereI = new Set(med.filter((x) => x.tfm.agg).map((x) => x.enhetNavn)), brukt = new Set(rader.map((x) => (/(?:^|\D)360\.(\d{3})(?!\d)/.exec(x.sti) || [])[1]).filter(Boolean)), nr = new Map(), ut = new Map(), tatt = new Set(rader.map((x) => `${x.enhetNavn}|${x.sti}`));
  const egne = med.filter((x) => x.tfm.agg || !flereI.has(x.enhetNavn)), nk = (x) => `${x.enhetNavn}|${x.tfm.agg}`, sagt = (x) => { const m = /(?:AHU|RTU|MAU|DOAS|AIRHANDLER|LTA)\D{0,2}(\d{1,3})(?!\d)/i.exec(x.tfm.agg || x.enhetNavn) || /(?:AHU|RTU|MAU|DOAS|LTA)\D{0,2}(\d{1,3})(?!\d)/i.exec(x.navn); return m ? m[1].padStart(3, '0') : ''; };
  const gi = (k, n) => { nr.set(k, n); brukt.add(n); };
  for (const x of egne) { const n = sagt(x); if (!nr.has(nk(x)) && n && n !== '000' && !brukt.has(n)) gi(nk(x), n); }
  for (const x of egne) if (!nr.has(nk(x))) { let n = 1; while (brukt.has(String(n).padStart(3, '0'))) n++; gi(nk(x), String(n).padStart(3, '0')); }
  for (const x of egne) {
    const foran = `360.${nr.get(nk(x))}.`, eget = niagaraVennlig(x.navn).replace(/\./g, '_');
    for (const v of [x.tfm.kode && foran + x.tfm.kode, foran + eget]) if (v && !tatt.has(`${x.enhetNavn}|${v}`)) { tatt.add(`${x.enhetNavn}|${v}`); ut.set(x.key, v); break; }
  }
  return {rader: egne.filter((x) => ut.has(x.key)), blir: (x) => ut.get(x.key) || x.sti, antall: nr.size};
}

const tfmGi = (eng) => settRett(eng.rader.flatMap((x) => [[x.key, 'sti', eng.blir(x)], ...(x.sagtNb && x.rett.beskr === undefined && x.beskr === x.navn ? [[x.key, 'beskr', x.sagtNb]] : [])]));

const flere = (n, en, mange) => `${n} ${n === 1 ? en : mange}`;
// The example shown is one with a component code, where the rule is easy to recognise.
function eksHale(kan) {
  const x = kan.find(y => y.stiRen.split('.').some(d => /^[A-Z]{2}\d{3}$/.test(d))) || kan[0];
  return [x.stiRen, kompHale(x.stiRen, x.navn)];
}

/* One hand edit per row, leaving out any that would give two points the same tag. */
function retteMange(rader, felt, verdiFor, rader_alle) {
  const opptatt = new Set(rader_alle.map(x => `${x.enhetNavn}|${x.sti}`));
  const endre = [];
  for (const x of rader) {
    const v = verdiFor(x);
    if (felt === 'sti') {
      const k = `${x.enhetNavn}|${v}`;
      if (!v || opptatt.has(k)) continue;
      opptatt.add(k);
    }
    endre.push([x.key, felt, v]);
  }
  if (!endre.length) { toast(T('Ingen kunne endres uten å gi to like tagger', 'None could be changed without giving two equal tags'), true); return; }
  settRett(endre);
}

function finnRaad(r) {
  const {rader, o} = r;
  const ut = [];
  const legg = (id, art, tittel, tekst, knapp, gjor, eks, treff, blir) => ut.push({id, art, tittel, tekst, knapp, gjor, eks, treff, blir});

  const dupper = naboDupEnheter();
  if (dupper.length) legg('enhetsnavn', 'ma', T(`${dupper.length} enheter har samme navn`, `${dupper.length} devices share a name`),
    T('De ville blitt til én enhet i importen. Instansnummeret legges bak navnet, bare i fila.', 'They would become one device in the import. The instance number goes behind the name, in the file only.'),
    T('Gi unike navn', 'Make names unique'), () => naboUnikeNavn());

  const usikre = NABO.kilder.filter(k => !k.av && k.usikker && !o.navn[devNokkel(k)]);
  if (usikre.length) legg('usikre', 'bor', T(`${usikre.length} enhetsnavn bør sjekkes`, `${usikre.length} device names to check`),
    T('Navnet er gjettet ut fra filnavnet.', 'The name was guessed from the file name.'), T('Vis', 'Show'),
    () => document.querySelector(`.nabo-k[data-id="${CSS.escape(usikre[0].id)}"] .nabo-k-navn`)?.focus());

  const sett = new Set(), like = [];
  for (const x of rader) { const k = `${x.enhetNavn}|${x.sti}`; if (sett.has(k)) like.push(x); else sett.add(k); }
  if (like.length) legg('like', 'ma', T(`${flere(like.length, 'tagg', 'tagger')} finnes to ganger`, like.length === 1 ? '1 tag appears twice' : `${like.length} tags appear twice`),
    T('Instansnummeret settes bak den andre.', 'The instance number goes behind the second one.'), T('Skill dem', 'Tell them apart'),
    () => retteMange(like, 'sti', x => `${x.sti}_${x.inst}`, rader), [like[0].sti, `${like[0].sti}_${like[0].inst}`], like, x => `${x.sti}_${x.inst}`);

  const eng = o.pxModul === 'statsbygg' ? null : tfmForslag(rader), med = eng && (eng.rader.find((x) => /RT401$/.test(eng.blir(x))) || eng.rader[0]);
  if (med) legg('engelsk', 'bor', T(`${flere(eng.antall, 'aggregat', 'aggregater')} har engelske navn`, eng.antall === 1 ? '1 air handler has English names' : `${eng.antall} air handlers have English names`),
    T('NABO vet hva punktene er, og kan gi dem tagger etter TFM. Systemnummeret er gjettet, så se på det.', 'NABO knows what the points are, and can tag them the TFM way. The system number is a guess, so look at it.'), T('Gi dem TFM-tagger', 'Give them TFM tags'),
    () => tfmGi(eng), [med.sti, eng.blir(med)], eng.rader, eng.blir);

  const rare = rader.filter(x => x.sti.search(NIAGARA_OK) >= 0 && !(eng && x.tfm));
  if (rare.length) legg('tegn', 'bor', T(`${flere(rare.length, 'tagg', 'tagger')} har mellomrom eller spesialtegn`, rare.length === 1 ? '1 tag has spaces or special characters' : `${rare.length} tags have spaces or special characters`),
    T('Niagara skriver dem om med koder. Er tegnene meningen, la dem stå.', 'Niagara writes them as codes. If the characters are intended, leave them.'), T('Gjør dem rene', 'Clean them'),
    () => retteMange(rare, 'sti', x => niagaraVennlig(x.sti), rader), [rare[0].sti, niagaraVennlig(rare[0].sti)], rare, x => niagaraVennlig(x.sti));

  const vanlige = rader.filter(x => !x.system);
  if (!o.smart && !o.kuttN && vanlige.length) {
    const deler = vanlige[0].grunn.split('.');
    const skr = deler.slice(0, felleStart(vanlige)).map(d => d.includes('/')).lastIndexOf(true);
    if (skr >= 0) legg('kutt', 'bor', T('Kontrollerens sti står foran hver tagg', 'The controller path leads every tag'),
      T('Niagara har den allerede som mapper.', 'Niagara already has it as folders.'), T(`Fjern ${deler.slice(0, skr + 1).join('.')}`, `Remove ${deler.slice(0, skr + 1).join('.')}`),
      () => lagreAnlegg({kuttN: skr + 1}), [vanlige[0].sti, deler.slice(skr + 1).join('.')]);
    else {
      const lange = vanlige.filter(x => { const s = smartNavn(x.navn); return s && x.sti.indexOf(s.slice(0, 3)) > 0; });
      if (lange.length > vanlige.length / 2) legg('smart', 'bor', T('Det står noe foran systemnummeret', 'Something stands before the system number'),
        T('Start hver tagg ved det siste systemnummeret i navnet.', 'Start each tag at the last system number in the name.'), T('Start der', 'Start there'),
        () => lagreAnlegg({smart: true}), [lange[0].sti, smartNavn(lange[0].navn)]);
    }
  }
  if (!o.haleAuto) {
    const kan = vanlige.filter(x => kompHale(x.stiRen, x.navn) !== x.stiRen);
    if (kan.length) legg('hale', 'bor', T(`${flere(kan.length, 'endelse', 'endelser')} kan få understrek`, kan.length === 1 ? '1 ending can take an underscore' : `${kan.length} endings can take an underscore`),
      T('Slik TFM skriver det etter komponentkoden.', 'The way TFM writes it after the component code.'), T('Bruk understrek', 'Use underscores'),
      () => lagreAnlegg({haleAuto: true}), eksHale(kan), kan, x => kompHale(x.stiRen, x.navn));
  }

  const sikre = rader.filter(x => x.forslag && x.forslag.sikker), mulige = rader.filter(x => x.forslag && !x.forslag.sikker);
  if (sikre.length) legg('forslag', 'bor', T(`${sikre.length} punkter kan få tagg fra beskrivelsen`, `${sikre.length} points can be tagged from their description`),
    T('Lært av Variabel-filene dine.', 'Learnt from your Variabel files.'), T('Bruk de sikre', 'Use the certain ones'),
    () => brukForslag(sikre), [sikre[0].sti, sikre[0].forslag.tag], sikre, x => x.forslag ? x.forslag.tag : x.sti);
  if (mulige.length) legg('mulige', 'bor', T(mulige.length === 1 ? '1 tagg NABO er usikker på' : `${mulige.length} tagger NABO er usikker på`, mulige.length === 1 ? '1 tag NABO is not sure about' : `${mulige.length} tags NABO is not sure about`),
    T('Se over dem ett for ett.', 'Look through them one by one.'), T('Vis dem', 'Show them'), () => { NABO.filter = 'forslag'; NABO.visning = 'var'; });

  // Where the plant gives no description the tag stands there as well, and in the operator's picture it says «s36041.RT501». What the tag means is known.
  const uten = rader.filter(x => x.sagt && x.rett.beskr === undefined && x.beskr === x.navn);
  if (uten.length) legg('beskr', 'bor', T(`${flere(uten.length, 'punkt', 'punkter')} mangler beskrivelse`, uten.length === 1 ? '1 point has no description' : `${uten.length} points have no description`),
    T('Taggen sier hva de er, så NABO kan skrive det.', 'The tag says what they are, so NABO can write it.'), T('Skriv beskrivelser', 'Write descriptions'),
    () => retteMange(uten, 'beskr', x => x.sagt, rader), [uten[0].navn, uten[0].sagt], uten);

  const alarm = rader.filter(x => x.type >= 3 && x.type <= 5 && !x.klasse && x.rett.klasse === undefined && /\b(feil|alarm|fault)|(feil|alarm)\b/i.test(`${x.beskr} ${x.navn}`));
  if (alarm.length) legg('alarm', 'bor', T(`${alarm.length} feil- og alarmpunkter uten alarm`, `${alarm.length} fault and alarm points without an alarm`),
    alarm[0].beskr || alarm[0].navn, T('Sett alarmklasse 2', 'Set alarm class 2'), () => retteMange(alarm, 'klasse', () => 2, rader), null, alarm);

  const ai = rader.filter(x => x.type === 0);
  if (ai.length && !rader.some(x => x.trend)) legg('trend', 'bor', T('Ingen punkter har trend', 'No point has a trend'),
    T(`${ai.length} analoge innganger kan logges hvert ${o.trend}.`, `${ai.length} analogue inputs can be logged every ${o.trend}.`), T('Slå på trend', 'Turn trends on'),
    () => retteMange(ai, 'trend', () => true, rader), null, ai);
  return ut;
}

function tegnRaad(r) {
  const el = $('naboRaad');
  if (!el) return;
  if (RAAD.for !== r) { RAAD.for = r; RAAD.liste = r.rader.length ? finnRaad(r) : []; RAAD.siden = siden(r); }
  tegnBare();
  const liste = RAAD.liste.filter(x => !RAAD.skjult.has(x.id));
  const ma = liste.filter(x => x.art === 'ma'), bor = liste.filter(x => x.art === 'bor'), s = RAAD.siden, antall = s ? s.nye + s.endret + s.borte : 0;
  // One is open at a time, and the first that waits opens by itself: done with one, the next is there.
  if (RAAD.oppe !== '' && !liste.some(x => x.id === RAAD.oppe)) RAAD.oppe = (ma[0] || bor[0] || {}).id;
  const punkt = (x) => { const oppe = x.id === RAAD.oppe, ser = NABO.bareId === x.id && !!NABO.bare; return `<section class="nr-p${oppe ? ' oppe' : ''}" data-nokkel="${x.id}">
    <button type="button" class="nr-h" data-nrh="${x.id}" aria-expanded="${oppe}"><span>${esc(x.tittel)}</span><i aria-hidden="true"></i></button>
    <div class="nr-inn"><div><p>${esc(x.tekst)}</p>${x.eks ? `<div class="nr-eks">${nfForskjell(x.eks[0], x.eks[1])}</div>` : ''}
      <div class="nr-valg"><button type="button" class="btn${x.art === 'ma' ? ' primary' : ''}" data-gjor="${x.id}">${esc(x.knapp)}</button>${x.treff ? `<button type="button" class="nr-lenke" data-vis="${x.id}" aria-pressed="${ser}">${ser ? T('Vis alle igjen', 'Show all again') : T('Vis radene', 'Show the rows')}</button>` : ''}
        <button type="button" class="nr-lenke nr-nei" data-nei="${x.id}">${T('Ikke nå', 'Not now')}</button></div></div></div></section>`; };
  const gruppe = (navn, l) => l.length ? `<h4 class="nr-gr">${navn}</h4>${l.map(punkt).join('')}` : '';
  const hode = !r.rader.length
    ? `<div class="nr-hode"><h3>${T('Kom i gang', 'Get started')}</h3><p>${T('Åpne en enhet under NABE, eller slipp EDE-filer her. Så går NABO gjennom navnene og foreslår hva som bør gjøres.', 'Open a device under NABE, or drop EDE files here. NABO then goes through the names and proposes what to do.')}</p></div>`
    : `<div class="nr-hode"><h3>${ma.length ? T(`${ma.length} ting må rettes`, ma.length === 1 ? '1 thing to fix' : `${ma.length} things to fix`) : r.halve ? T('Ikke lest ferdig', 'Not read to the end') : T('Klar til fil', 'Ready for the file')}</h3><p>${
      ma.length ? T('Rett det før du lager fila. NABO gjør jobben når du sier ja.', 'Fix it before you make the file. NABO does the work when you say yes.')
        : r.halve ? T('Noen punkter mangler ennå. Les enheten på nytt i NABE først.', 'Some points are still missing. Read the device again in NABE first.')
        : bor.length ? T('Ingenting stopper deg. Under står det som kan bli bedre.', 'Nothing stops you. Below is what could be better.')
          : T('Ingenting mer å foreslå.', 'Nothing more to propose.')}</p></div>`;          // the file is made with the button right above, at the top of the page
  const siste = !s ? '' : `<div class="nr-siden"><p>${antall ? T(`Siden fila ${s.s.naar}: ${s.nye} nye, ${s.endret} endret, ${s.borte} borte.`, `Since the file ${s.s.naar}: ${s.nye} new, ${s.endret} changed, ${s.borte} gone.`)
      : T(`Ingenting er endret siden fila ${s.s.naar}.`, `Nothing has changed since the file ${s.s.naar}.`)}</p>${antall ? `<button type="button" class="nr-lenke" data-fasit>${T('Se endringene', 'See the changes')}</button>` : ''}</div>`;
  settRolig(el, hode + gruppe(T('Må rettes', 'Must be fixed'), ma) + gruppe(ma.length ? T('Kan bli bedre', 'Could be better') : T('Forslag', 'Proposals'), bor) + siste
    + (r.rader.length && (RAAD.angre.length || RAAD.skjult.size) ? `<div class="nr-bunn">${
      RAAD.angre.length ? `<button type="button" class="nr-lenke" data-angre>${T('Angre siste', 'Undo last')} <kbd>Ctrl+Z</kbd></button>` : ''}${
      RAAD.skjult.size ? `<button type="button" class="nr-lenke" data-igjen>${T('Vis skjulte forslag', 'Show hidden proposals')}</button>` : ''}</div>` : ''));
}
/* What was agreed to is ticked off and folds away before the next one opens. */
function raadGjort(id) {
  const p = $('naboRaad') && $('naboRaad').querySelector(`.nr-p[data-nokkel="${CSS.escape(id)}"]`);
  if (!p || bevegelseAv()) return null;
  const r = p.getBoundingClientRect(), hele = $('naboRaad').getBoundingClientRect();
  const s = document.createElement('div'); s.className = 'nr-ferdig'; s.setAttribute('aria-hidden', 'true');
  s.style.top = `${r.top - hele.top + $('naboRaad').scrollTop}px`;
  s.innerHTML = `<svg viewBox="0 0 24 24"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg><span>${esc(p.querySelector('.nr-h span').textContent)}</span>`;
  return () => { $('naboRaad').append(s); setTimeout(() => s.remove(), 900); };
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('#naboRaad, #naboKolonner');
  if (!el) return;
  if (el.id === 'naboKolonner') {
    RAAD.kolonner = !RAAD.kolonner;
    savePrefs({naboKolonner: RAAD.kolonner});
    $('naboTabell').classList.toggle('alle-kolonner', RAAD.kolonner);
    e.target.closest('button').setAttribute('aria-pressed', RAAD.kolonner);
    return;
  }
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.nrh) { RAAD.oppe = RAAD.oppe === b.dataset.nrh ? '' : b.dataset.nrh; tegnRaad(naboResultatVist()); return; }
  if (b.dataset.gjor) {
    const x = RAAD.liste.find(y => y.id === b.dataset.gjor);
    if (!x) return;
    const gjoer = !['usikre', 'mulige'].includes(x.id);
    const ferdig = gjoer && raadGjort(x.id);
    if (gjoer) naboHusk();
    // What was shown as a proposal is now how it is: the rows stay, with their new tags.
    if (gjoer && NABO.bareId === x.id) NABO.nyTag = null;
    NABO.lys = true;
    try { x.gjor(); if (x.id !== 'usikre') tegnNabo(); } finally { NABO.lys = false; }
    if (ferdig) ferdig();
  } else if (b.dataset.nei) { RAAD.skjult.add(b.dataset.nei); tegnNabo(); }
  else if (b.hasAttribute('data-igjen')) { RAAD.skjult.clear(); tegnNabo(); }
  else if (b.hasAttribute('data-angre')) naboAngre();
  else if (b.hasAttribute('data-fasit')) sideBytte(() => { sammenlignForrige(); nfByggInn(); });
  else if (b.dataset.vis) {
    const x = RAAD.liste.find(y => y.id === b.dataset.vis);
    if (!x) return;
    if (NABO.bare && NABO.bareId === x.id) NABO.bare = null;
    else { NABO.bare = new Set(x.treff.map(y => y.key)); NABO.bareId = x.id; NABO.nyTag = x.blir || null; NABO.visning = 'var'; NABO.filter = 'alle'; NABO.sok = ''; $('naboSok').value = ''; }
    RAAD.for = null;
    tegnNabo();
    $('naboTabell').scrollTop = 0;
  }
});
/* The line over the table while it shows only the rows of one proposal. */
function tegnBare() {
  let el = $('naboBare');
  const tab = $('naboTabell');
  if (!el && tab) {
    el = document.createElement('div'); el.id = 'naboBare'; el.className = 'nabo-bare'; el.hidden = true; tab.before(el);
    el.onclick = (e) => { if (e.target.closest('button')) { NABO.bare = null; RAAD.for = null; tegnNabo(); } };
  }
  if (!el) return;
  el.hidden = !NABO.bare || NABO.visning !== 'var';
  const n = NABO.bare ? NABO.bare.size : 0;
  if (n) settRolig(el, `<span>${RAAD.liste.some(x => x.id === NABO.bareId) ? T(`Viser bare ${n === 1 ? 'raden' : `de ${n} radene`} forslaget gjelder`, n === 1 ? 'Showing only the row the proposal is about' : `Showing only the ${n} rows the proposal is about`)
    : T(`Viser bare ${n === 1 ? 'raden' : `de ${n} radene`} som ble endret`, n === 1 ? 'Showing only the row that was changed' : `Showing only the ${n} rows that were changed`)}</span><button type="button" class="btn">${T('Vis alle', 'Show all')}</button>`);
}

RAAD.kolonner = !!loadPrefs().naboKolonner;
