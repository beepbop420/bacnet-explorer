/* NABO on the same desk as NABE and NABU: one row on top with the figure, what you can look at, where the points come from and
   the way on, and under it the same three surfaces as in NABE. The rules for the tags are a page of their own with a row each, and
   what belongs to making the file (EDE files, one per device, the folder) stands behind the arrow of the button that makes it.
   The parts are the ones nabo.js draws and listens to; here they are only put in their places. Last in the file: how the three
   pages take over from one another. */
'use strict';

const NF = {fane: 'tagger'};

function nfBygg() {
  const ov = $('naboOverlay'), modal = ov && ov.querySelector('.nabo-modal');
  if (!modal || modal.querySelector('.nf-topp')) return;
  const topp = document.createElement('header');
  topp.className = 'nf-topp bog-topp';
  topp.innerHTML = `<div class="bog-merke nf-fig"></div><nav class="bog-faner" role="tablist"><div class="bog-fanegr" id="nfFaner"></div></nav><div class="bog-kilde" id="nfKilde"></div>
    <div class="bog-topp-knapper"><span class="bog-lag nf-lag"><button class="btn nf-mer" id="nfMer" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="${T('Hvordan fila lages', 'How the file is made')}"><i class="pil-ned" aria-hidden="true"></i></button></span></div>`;
  modal.prepend(topp);
  topp.querySelector('.nf-fig').append($('naboHusStor')); topp.querySelector('.bog-faner').after($('naboBoble'));
  const lag = topp.querySelector('.nf-lag'); lag.prepend($('naboVar')); $('naboVar').classList.remove('primary');
  const videre = $('naboTilBog'); videre.classList.add('primary', 'nf-videre'); topp.querySelector('.bog-topp-knapper').append(videre);
  videre.addEventListener('click', nfVidere, true);
  // what belongs to making the file
  const m = document.createElement('div');
  m.className = 'bog-lagmeny nf-meny'; m.id = 'nfMeny'; lag.append(m);
  const per = modal.querySelector('.nabo-per'), mappe = modal.querySelector('.nabo-mappe'), vis = $('naboVis');
  m.append(...[per, mappe, vis].filter(Boolean)); m.insertAdjacentHTML('beforeend', '<hr>'); m.append($('naboEde'));
  $('naboEde').className = 'nf-valg'; $('naboEde').innerHTML = `<b>${T('EDE-filer', 'EDE files')}</b><small>${T('én per enhet, i standardformatet', 'one per device, in the standard format')}</small>`;
  $('naboEde').addEventListener('click', () => nfMeny(false));
  const oppe = () => m.classList.contains('oppe');
  $('nfMer').onclick = () => nfMeny(!oppe());
  document.addEventListener('pointerdown', (e) => { if (oppe() && !lag.contains(e.target)) nfMeny(false); }, true);
  topp.addEventListener('keydown', (e) => { if (e.key === 'Escape' && oppe()) { nfMeny(false); $('nfMer').focus(); e.stopPropagation(); } }, true);
  $('nfRegler').addEventListener('click', nfRegelKlikk);
  $('nfFaner').addEventListener('click', (e) => { const k = e.target.closest('[data-nf]'); if (k) nfGaaTil(k.dataset.nf); });
  $('nfKilde').addEventListener('click', (e) => { if (e.target.closest('[data-nffeil]')) sideBytte(() => { NABO.filter = 'adv'; NF.fane = 'tagger'; NABO.visning = 'var'; tegnNabo(); }); });
  modal.classList.add('nf');
}
function nfMeny(aapen) {
  const m = $('nfMeny'); if (!m) return;
  m.classList.toggle('oppe', aapen); $('nfMer').setAttribute('aria-expanded', String(aapen));
}
function nfGaaTil(f) {
  if (NF.fane === f && NABO.visning !== 'norm') return;
  sideBytte(() => {
    NF.fane = f;
    if (f !== 'regler') { NABO.visning = f === 'diff' ? 'diff' : 'var'; tegnNabo(); }
    else { if (NABO.visning !== 'var') { NABO.visning = 'var'; tegnNabo(); NF.fane = 'regler'; } nfTegn(); $('nfRegler').scrollTop = 0; }
    nfByggInn();
  });
}
/* On to NABU: what is tagged travels along the top line, and the page follows. */
function nfVidere(e) {
  if (NF.reiser) return;
  const n = (typeof naboResultatVist === 'function' ? naboResultatVist().rader : []).filter(r => !r.av).length, a = $('naboHus'), b = $('bogHus');
  if (!n || !a || !b || bevegelseAv() || typeof sendOrd !== 'function') return;          // the button's own handler opens the page
  e.preventDefault(); e.stopImmediatePropagation(); NF.reiser = true;
  Promise.race([Promise.resolve(sendOrd(a, b, T(`${n} tagger`, `${n} tags`))), new Promise(r => setTimeout(r, 650))]).catch(() => {}).then(() => { NF.reiser = false; sideBytte(() => aapneBog()); });
}
function nfTegn() {
  const ov = $('naboOverlay'); if (!ov || !ov.querySelector('.nf-topp')) return;
  if (NF.fane !== 'regler') NF.fane = NABO.visning === 'diff' ? 'diff' : NABO.visning === 'norm' ? 'regler' : 'tagger';
  const r = naboResultatVist(), n = r.rader.length, enh = NABO.kilder.filter(k => !k.av).length, feil = r.rader.filter(x => x.feil.length).length;
  const regler = NF.fane === 'regler' && NABO.visning !== 'norm', tom = !!ov.querySelector('.ingen');
  settRolig($('nfFaner'), [['tagger', T('Tagger', 'Tags'), n || ''], ['diff', T('Sammenlign', 'Compare'), ''], ['regler', T('Regler', 'Rules'), '']].map(([k, t, x]) => `<button type="button" role="tab" data-nokkel="${k}" data-nf="${k}" aria-selected="${NF.fane === k}" class="${NF.fane === k ? 'sel' : ''}">${t}${x !== '' ? `<em>${x}</em>` : ''}</button>`).join(''));
  const utelatt = r.hoppet ? ` title="${esc(T(`${r.hoppet} kalendere, ukeplaner og trendlogger er ikke med. De blir ikke variabler.`, `${r.hoppet} calendars, schedules and trend logs are left out. They do not become variables.`))}"` : '';
  settRolig($('nfKilde'), n ? `<span${utelatt}>${T(`${n} punkter på ${enh} ${enh === 1 ? 'enhet' : 'enheter'}`, `${n} points on ${enh} ${enh === 1 ? 'device' : 'devices'}`)}</span>${feil ? `<button type="button" data-nffeil="1">${T(`${feil} må rettes`, `${feil} to fix`)}</button>` : ''}` : '');
  $('nfRegler').hidden = !regler; ov.querySelector('.nabo-kropp').hidden = regler;
  if (regler) nfTegnRegler(r);
  ov.querySelector('.nabo-modal').classList.toggle('nf-tom', tom && !regler);
  $('nfMer').disabled = $('naboVar').disabled; $('naboTilBog').disabled = !n;
  // One way on is the lit one: NABU for those who have the code, the file for everybody else.
  const videre = typeof BOG !== 'undefined' && !!BOG.token; $('naboTilBog').classList.toggle('primary', videre); $('naboVar').classList.toggle('primary', !videre); $('nfMer').classList.toggle('primary', !videre);
  nfStart(ov.querySelector('.nabo-start'));
}
/* Nothing here yet: the devices NABE has found can be read from this page, without going back for them. */
function nfStart(el) {
  if (!el) return;
  let x = el.querySelector('.nf-les'); const u = bogEnhetene().filter(d => !(S.cache[d.address] || []).length).length;
  if (!x) {
    x = document.createElement('div'); x.className = 'nf-les'; el.prepend(x);
    x.addEventListener('click', (e) => {
      const k = e.target.closest('button'); if (!k) return;
      e.stopPropagation(); e.preventDefault();
      if (k.dataset.nfles) { bogLesAlle(); k.disabled = true; k.textContent = T('Leser…', 'Reading…'); } else sideBytte(() => lukkNabo());
    });
  }
  settRolig(x, u ? `<b>${T(`NABE har funnet ${u} ${u === 1 ? 'enhet' : 'enheter'}`, `NABE has found ${u} ${u === 1 ? 'device' : 'devices'}`)}</b><button type="button" class="btn primary" data-nfles="1">${T('Les punktene', 'Read the points')}</button><small>${T('eller', 'or')}</small>`
    : `<b>${T('Finn enhetene i NABE', 'Find the devices in NABE')}</b><button type="button" class="btn primary">${T('Gå til NABE', 'Go to NABE')}</button><small>${T('eller', 'or')}</small>`);
}
/* NABO's page is drawn by tegnNabo; the frame follows every time, and is built again when the page is. */
{
  const _tegn = tegnNabo;
  tegnNabo = function () { const r = _tegn.apply(this, arguments); nfBygg(); nfTegn(); return r; };
}
/* Drawn after a rule or a proposal: the tags that became something else show it in the table. */
function naboNaa() { NABO.lys = true; try { tegnNabo(); } finally { NABO.lys = false; } }

/* ------------------------------------------------------------ what a change does
   Two tags beside each other: what they share is left alone, what goes out folds away, and what comes in is lit. */
function nfDiff(a, b) {
  a = String(a); b = String(b);
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0; while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return {foer: b.slice(0, p), ut: a.slice(p, a.length - s), inn: b.slice(p, b.length - s), etter: s ? b.slice(b.length - s) : ''};
}
const nfBrekk = (v) => esc(v).replace(/([._])/g, '$1<wbr>');
function nfForskjell(a, b) {
  const d = nfDiff(a, b), br = nfBrekk;
  return `<span class="nf-fra">${br(d.foer)}${d.ut ? `<s>${br(d.ut)}</s>` : ''}${br(d.etter)}</span><span class="nf-til">${br(d.foer)}${d.inn ? `<mark>${br(d.inn)}</mark>` : ''}${br(d.etter)}</span>`;
}
/* The same, once, in something that already stands on the page. */
function nfMorf(el, a, b, vent = 0) {
  if (!el || a === b || bevegelseAv()) return;
  const d = nfDiff(a, b), br = (v) => esc(v).replace(/\./g, '.<wbr>');
  el.innerHTML = `${br(d.foer)}${d.ut ? `<del class="nf-bort" style="--n:${d.ut.length}ch;animation-delay:${vent}ms">${esc(d.ut)}</del>` : ''}${d.inn ? `<mark class="nf-kom" style="animation-delay:${vent}ms">${br(d.inn)}</mark>` : ''}${br(d.etter)}`;
}

/* ------------------------------------------------------------ the rules
   One row each: what it decides, where it stands now, and the choice itself when it is opened. On top, three points from the plant
   as they are called there and as they come out, so a choice is seen before anything is made of it. */
const NFR = {oppe: 'start', eks: [], sist: new Map()};
const NF_TALL = {EUDefault: [21.4567, ''], EUTemp: [21.4567, '°C'], EUTrykk_Pa: [148.326, 'Pa'], EUTrykk_kPa: [101.325, 'kPa'], EUTrykk_bar: [1.5342, 'bar'], EUluftmengde: [5412.68, 'm³/h'], EUliterprsek: [1.2537, 'l/s'],
  EUluftkvalitet: [612.4, 'ppm'], EUprosent: [41.6382, '%'], EUVolum: [39.4493, 'm³'], EUEl_kWh: [284.5312, 'kWh'], EUEl_MWh: [28.45312, 'MWh'], EUEl_W: [760.42, 'W'], EUEl_kW: [118.8264, 'kW'], EUEl_V: [231.27, 'V'], EUEl_A: [4.8713, 'A']};
function nfReglerHtml() {
  const rad = (id, tittel, tekst, inn, gaa) => `<section class="nk-rad" data-nfr="${id}"><button type="button" class="nk-hode" ${gaa ? `data-nfgaa="${gaa}"` : 'aria-expanded="false"'}><span><b>${tittel}</b><small>${tekst}</small></span><em></em><i aria-hidden="true"></i></button>${gaa ? '' : `<div class="nk-inn"><div>${inn}</div></div>`}</section>`;
  const dyn = (id) => `<div class="nf-dyn" data-nfd="${id}"></div>`;
  return `<div class="nk"><header class="nk-topp"><h1>${T('Regler for taggene', 'Rules for the tags')}</h1><p>${T('Gjelder alle punktene i anlegget. Det du retter for hånd i tabellen, vinner alltid.', 'For every point of the plant. What you edit by hand in the table always wins.')}</p></header>
    <div class="nf-eks" id="nfEks"></div>
    <div class="nk-rader">${
    rad('start', T('Starten', 'The start'), T('Hvor i navnet taggen begynner. Kontrollerens egen sti trengs sjelden.', 'Where in the name the tag begins. The controller\'s own path is seldom needed.'), dyn('start'))}${
    rad('ende', T('Endelsene', 'The endings'), T('Det som står etter komponentkoden: egne mapper, eller ett ledd.', 'What stands after the component code: folders of their own, or one part.'), dyn('ende'))}${
    rad('navn', T('Signalnavnene', 'The signal names'), T('Bildene binder mot faste navn, og hver bildefamilie har sine.', 'The pages bind to fixed names, and each family of pages has its own.'), dyn('navn'))}${
    rad('merke', T('Merking', 'Marking'), T('Byggnummeret og de tre merkene hvert punkt skal ha.', 'The building number and the three marks every point must have.'), dyn('merke'))}${
    rad('anlegg', T('Anlegg og prefiks', 'Site and prefix'), T('Står i filnavnet, og i taggen om du vil. Rettingene dine huskes per anlegg.', 'Stands in the file name, and in the tag if you want. Your edits are remembered per site.'), `<div class="nk-felt nk-felt2">
      <div class="nf-felt"><label><span>${T('Anlegg', 'Site')}</span><input class="field" id="naboAnlegg" autocomplete="off" placeholder="${T('valgfritt', 'optional')}"></label>
        <select class="field" id="naboAnleggMod" aria-label="${T('Om anleggsnavnet skal stå i taggen', 'Whether the site name goes in the tag')}"><option value="">${T('ikke i taggen', 'not in the tag')}</option><option value="tag">${T('først i taggen', 'first in the tag')}</option></select></div>
      <div class="nf-felt"><label><span>${T('Prefiks', 'Prefix')}</span><input class="field" id="naboPrefiks" autocomplete="off" spellcheck="false" placeholder="${T('valgfritt, f.eks. 01', 'optional, e.g. 01')}"></label>
        <select class="field" id="naboPrefMod" aria-label="${T('Hvor prefikset brukes', 'Where the prefix is used')}"><option value="device">${T('foran enhetsnavnet', 'before the device')}</option><option value="tag">${T('foran enhetsnavn og tag', 'before device and tag')}</option><option value="pre">${T('som +PRE=360.001', 'as +PRE=360.001')}</option><option value="ingen">${T('ikke i bruk', 'not used')}</option></select></div></div>`)}${
    rad('tall', T('Trend og desimaler', 'Trends and decimals'), T('Hvor ofte det logges, og hvor nøyaktig hver enhet vises.', 'How often it is logged, and how precisely each unit is shown.'), `<div class="nk-felt nk-felt2"><label><span>${T('Logg hvert', 'Log every')}</span><input class="field" id="naboTrend" autocomplete="off" spellcheck="false" placeholder="${T('tt:mm:ss', 'hh:mm:ss')}"></label></div><div class="nabo-des-grid nf-des"></div>`)}${
    rad('norm', T('Normalisering', 'Normalisation'), T('For navn som må tolkes med regex. Trengs sjelden.', 'For names that must be read with a regex. Seldom needed.'), '', 'norm')}${
    rad('ini', T('Oppsettfil', 'Settings file'), T('Header-ini til og fra en annen PC, eller et annet prosjekt.', 'Header .ini to and from another PC, or another project.'), `<div class="nk-valgrad"><span>${T('Prefiks, anlegg, trend og desimaler følger med.', 'Prefix, site, trend and decimals come along.')}</span><div class="nk-svar"><button type="button" id="naboIniInn">${T('Hent…', 'Load…')}</button><button type="button" id="naboIniUt">${T('Lagre', 'Save')}</button></div></div>
      <div class="nk-felt nk-felt2"><label><span>${T('Cluster i Citect. Brukes ikke i Niagara, bare lagret i fila.', 'Cluster in Citect. Not used in Niagara, only kept in the file.')}</span><input class="field" id="naboCluster" autocomplete="off" spellcheck="false"></label></div>`)}</div></div>`;
}
/* Three points that show what the rules do: one with an ending after the component, one of another kind, and one of the controller's own. */
function nfEksempler(r) {
  const paa = new Map(r.rader.map(x => [x.key, x]));
  if (!NFR.eks.length || !NFR.eks.every(k => paa.has(k))) {
    const v = r.rader.filter(x => !x.system), ut = [], legg = (x) => { if (x && !ut.includes(x)) ut.push(x); }, komp = (x) => /(^|[._])[A-Z]{2}\d{3}/.test(x.navn);
    legg(v.find(x => komp(x) && kompHale(x.grunn, x.navn) !== x.grunn) || v.find(komp) || v[0]);
    legg(v.find(x => x !== ut[0] && komp(x) && brukOrdliste(x.grunn, r.o) !== x.grunn) || v.find(x => komp(x) && x.kilde !== (ut[0] || {}).kilde) || v[1]);
    legg(r.rader.find(x => x.system));
    NFR.eks = ut.map(x => x.key); NFR.sist.clear();
  }
  return NFR.eks.map(k => paa.get(k));
}
function nfTegnRegler(r) {
  const el = $('nfRegler'), o = r.o, t = r.t, v = r.rader.filter(x => !x.system), eks = nfEksempler(r);
  settRolig($('nfEks'), eks.length ? `<div class="nf-ek nf-ekh"><span>${T('I anlegget', 'In the plant')}</span><span>${T('I fila', 'In the file')}</span></div>${eks.map(x => `<div class="nf-ek" data-nokkel="${esc(x.key)}"><span>${esc(x.navn)}</span><b data-ekt="${esc(x.key)}">${esc(x.sti)}</b><small>${esc(x.enhetNavn)}</small></div>`).join('')}`
    : `<p class="nf-ekt">${T('Her står tre punkter fra anlegget når det er lest, slik de heter der og slik de blir.', 'Three points of the plant stand here when it is read, as they are called there and as they come out.')}</p>`);
  for (const x of eks) {
    const f = NFR.sist.get(x.key), her = el.querySelector(`[data-ekt="${CSS.escape(x.key)}"]`);
    if (f !== undefined && f !== x.sti) nfMorf(her, f, x.sti);
    NFR.sist.set(x.key, x.sti);
  }
  const status = (id, s) => { const e = el.querySelector(`[data-nfr="${id}"]>.nk-hode em`); if (e && e.textContent !== s) e.textContent = s; };
  status('start', o.smart ? T('Ved systemnummeret', 'At the system number') : o.kuttN ? T(`${o.kuttN} ledd tatt bort`, `${o.kuttN} ${o.kuttN === 1 ? 'part' : 'parts'} taken off`) : T('Som i anlegget', 'As in the plant'));
  status('ende', o.haleAuto ? T('Understrek', 'Underscore') : T('Punktum', 'Dots'));
  status('navn', PX_MODULER[o.pxModul] ? PX_MODULER[o.pxModul].navn : '');
  status('merke', r.rader.some(x => /^AAAAAA/.test(x.merke || '')) ? T('Mangler byggnummer', 'Needs a building number') : T('På plass', 'In place'));
  el.querySelector('[data-nfr="merke"]').hidden = o.pxModul !== 'statsbygg';
  status('anlegg', [t.anleggsnavn, t.prefiks].filter(Boolean).join(', ') || T('Ingen', 'None'));
  const [tt, mm, ss] = o.trend.split(':').map(Number);
  status('tall', tt && !mm && !ss ? (tt === 1 ? T('Hver time', 'Every hour') : T(`Hver ${tt}. time`, `Every ${tt} hours`))
    : !tt && mm && !ss ? (mm === 1 ? T('Hvert minutt', 'Every minute') : T(`Hvert ${mm}. minutt`, `Every ${mm} minutes`)) : o.trend);
  status('norm', o.norm.paa ? T('På', 'On') : T('Av', 'Off'));
  el.querySelectorAll('.nabo-des-grid [data-eu]').forEach(i => {
    const e = i.closest('label').querySelector('small'), [tall, enh] = NF_TALL[i.dataset.eu] || [21.4567, ''];
    if (e) e.textContent = `${visTall(tall, o.eu[i.dataset.eu])} ${enh}`.trim();
  });
  for (const rad of el.querySelectorAll('.nk-rad')) {
    const oppe = rad.dataset.nfr === NFR.oppe && !rad.hidden, h = rad.querySelector('.nk-hode');
    rad.classList.toggle('oppe', oppe);
    if (h.hasAttribute('aria-expanded')) h.setAttribute('aria-expanded', String(oppe));
    const d = rad.querySelector('[data-nfd]'); if (d && (oppe || !d._html)) settRolig(d, NF_INN[d.dataset.nfd](r, o, v));
  }
}
const NF_INN = {
  start(r, o, v) {
    if (!v.length) return `<p class="nk-tekst">${T('Les enhetene i NABE først, eller legg til EDE-filer.', 'Read the devices in NABE first, or add EDE files.')}</p>`;
    const x = r.rader.find(y => y.key === NFR.eks[0] && !y.system) || v[0], deler = x.grunn.split('.'), smart = smartNavn(x.navn), kan = v.filter(y => smartNavn(y.navn)).length;
    // What all tags share, but the suggestion stops after the controller's own path (the part with a slash, OS001/FCB): the
    // system number after it is the same on every point of a controller too, and must stay.
    const skr = deler.slice(0, felleStart(v)).map(d => d.includes('/')).lastIndexOf(true), sti = skr >= 0 ? skr + 1 : 0;
    let fra = o.kuttN;
    if (o.smart && smart) fra = Math.max(0, deler.lastIndexOf(smart.split(/[_.]/)[0]));
    fra = Math.min(fra, deler.length - 1);
    const valg = [['data-kutt="0"', T('Som i anlegget', 'As in the plant'), !o.smart && !o.kuttN], kan && ['data-smart="1"', T('Ved systemnummeret', 'At the system number'), o.smart],
      sti && [`data-kutt="${sti}"`, T('Uten kontrollerens sti', 'Without the controller\'s path'), !o.smart && o.kuttN === sti]].filter(Boolean);
    const haand = v.filter(y => y.rett.sti !== undefined || y.rett.hale).length;
    return `<div class="nk-svar">${valg.map(([d, s, paa]) => `<button type="button" ${d} aria-pressed="${paa}">${s}</button>`).join('')}</div>
      <div class="nf-ledd-rad"><span class="nf-ledd-boks">${deler.map((d, i) => `<button type="button" class="nf-ledd${i < fra ? ' bort' : ''}${i === fra ? ' her' : ''}" data-kutt="${i}" aria-pressed="${i === fra}">${esc(d)}</button>`).join('<i aria-hidden="true">.</i>')}</span>
        <small>${o.smart ? T(`${kan} av ${v.length} tagger har et systemnummer å starte ved, resten står som før.`, `${kan} of ${v.length} tags have a system number to start at, the rest stay as they were.`) : T('Klikk leddet taggen skal begynne på.', 'Click the part the tag should begin with.')}</small></div>
      ${haand ? `<div class="nk-valgrad"><span>${T(`${haand} ${haand === 1 ? 'tagg er rettet' : 'tagger er rettet'} for hånd og følger ikke reglene.`, `${haand} ${haand === 1 ? 'tag is' : 'tags are'} edited by hand and do not follow the rules.`)}</span><div class="nk-svar"><button type="button" data-nullstill="1">${T('La dem følge reglene', 'Let them follow the rules')}</button></div></div>` : ''}`;
  },
  ende(r, o, v) {
    const kan = v.filter(x => kompHale(x.grunn, x.navn) !== x.grunn), x = kan.find(y => /(^|\.)[A-Z]{2}\d{3}\./.test(y.grunn)) || kan[0];
    const vis = (s) => { const d = s.split('.'), i = d.findLastIndex(k => KOMPONENT.test(k)); return i > 0 ? d.slice(i).join('.') : s; };
    const a = x ? vis(x.grunn) : 'RT601.SP.ADJ', b = x ? vis(kompHale(x.grunn, x.navn)) : 'RT601.SP_ADJ';
    return `<div class="nk-svar nf-store">${[['0', T('Punktum', 'Dots'), a, !o.haleAuto], ['1', T('Understrek, slik TFM skriver det', 'Underscore, as TFM writes it'), b, o.haleAuto]].map(([h, s, e, paa]) => `<button type="button" data-halevalg="${h}" aria-pressed="${paa}"><b>${esc(e)}</b><small>${s}</small></button>`).join('')}</div>
      <p class="nk-tekst">${kan.length ? T(`${kan.length} tagger har mer enn ett ledd etter komponentkoden.`, `${kan.length} tags have more than one part after the component code.`) : T('Ingen tagger her har mer enn ett ledd etter komponentkoden.', 'No tag here has more than one part after the component code.')}</p>`;
  },
  navn(r, o) {
    // Read as it is written, not as it is matched: the letters stand as in the list.
    const liste = String((PX_MODULER[o.pxModul] || {}).liste || '').split('\n').map(l => l.split(':')).filter(l => l[1]).map(([k, par]) => [k.trim(), par.split(',').map(x => x.split('=').map(y => y.trim()))]);
    const hvem = (k) => k === '*' ? T('Alle komponenter', 'Every component') : k === 'OE' ? T('Energimålere (OE)', 'Energy meters (OE)') : esc(k);
    return `<div class="nk-svar">${Object.entries(PX_MODULER).map(([k, m]) => `<button type="button" data-px="${k}" aria-pressed="${k === o.pxModul}">${esc(m.navn)}</button>`).join('')}</div>
      ${liste.length ? `<div class="nf-ord">${liste.map(([k, par]) => `<div><small>${hvem(k)}</small><span>${par.map(([a, b]) => `<span><s>${esc(a)}</s>${esc(b)}</span>`).join('')}</span></div>`).join('')}</div>` : `<p class="nk-tekst">${T('Ingenting byttes. Endelsene står som i anlegget.', 'Nothing is changed. The endings stand as in the plant.')}</p>`}
      <label class="nf-egne"><span>${T('Dine egne, som vinner over familiens', 'Your own, which win over the family\'s')}</span><textarea class="field" id="naboOrd" spellcheck="false" rows="2" placeholder="JV: Feil=A, Drift=D">${esc(o.ordlisteEgen)}</textarea>
        <small>${T('Én linje per komponenttype: bokstavene i koden, eller * for alle, så kolon og fra=til.', 'One line per kind of component: the letters of the code, or * for all, then a colon and from=to.')}${o.ordlisteEgen.trim() ? ` <button type="button" class="nr-lenke" data-ordstd>${T('Tøm', 'Clear')}</button>` : ''}</small></label>`;
  },
  merke(r, o) { return typeof sbPanel === 'function' ? sbPanel(r, o, r.t) : ''; },
};
function nfRegelKlikk(e) {
  const k = e.target.closest('.nk-hode'); if (!k) return;
  if (k.dataset.nfgaa) { sideBytte(() => { NABO.visning = k.dataset.nfgaa; tegnNabo(); nfByggInn(); }); return; }
  const id = k.closest('.nk-rad').dataset.nfr;
  NFR.oppe = NFR.oppe === id ? '' : id;
  nfTegnRegler(naboResultatVist());
}

/* ------------------------------------------------------------ the three pages as neighbours
   NABE, NABO and NABU stand beside each other on the top line, and on the same desk: a surface to the left with the devices, one in
   the middle and one to the right. Going from one to the next, the surfaces stay and are given something else to hold. The devices
   are the same ones, so their names glide to where they stand on the next page, and what is new there is built up in the order it
   is read. The mark under the page you are at glides along. */
const NFS = {bytter: false};
const nfHvor = () => document.body.classList.contains('side-bog') ? 2 : document.body.classList.contains('side-nabo') ? 1 : 0;
function nfArk() {
  const s = (v) => { const e = document.querySelector(v); return e && e.getClientRects().length ? e : null; }, h = nfHvor();
  if (h === 0) return {v: s('.pane-devices'), m: s('.pane-main'), h: s('.pane-side')};
  if (h === 1) return $('nfRegler') && !$('nfRegler').hidden ? {m: s('#nfRegler')} : {v: s('.nabo-kilder'), m: s('.nabo-forh'), h: s('.nabo-raad')};
  return {v: s('.bog-side .nn-nav'), m: s('.bog-side .nn-midt') || s('.bog-side .bog-flate.vis') || s('#bogInn'), h: s('.bog-side .nn-insp')};
}
/* The names of the devices as they stand on the page now, by address, only those that can be seen. */
function nfNavnene() {
  const ut = new Map(), h = nfHvor(), ark = nfArk().v; if (!ark || h > 1) return ut;
  const ramme = ark.getBoundingClientRect(), inne = (e) => { const r = e.getBoundingClientRect(); return r.width && r.top > ramme.top + 30 && r.bottom < ramme.bottom - 4; };
  if (h === 0) document.querySelectorAll('#devList .dev[data-ip] .dev-name').forEach(e => { if (inne(e)) ut.set(e.closest('.dev').dataset.ip, e); });
  else for (const e of document.querySelectorAll('#naboKliste .nabo-k')) {
    const k = NABO.kilder.find(x => x.id === e.dataset.id), n = e.querySelector('.nabo-k-l1');
    if (k && k.type === 'anlegg' && n && inne(n)) ut.set(k.fil, n);
  }
  return ut;
}
/* What the next page needs is worked out when the hand is on its way to the name, so it is there at the click. */
document.addEventListener('pointerenter', (e) => {
  const k = e.target.closest && e.target.nodeType === 1 && e.target.closest('#naboHus,#bogHus');
  if (!k || nfHvor()) return;
  (window.requestIdleCallback || setTimeout)(() => { if (nfHvor()) return; oppdaterKilder(); naboResultatVist(); }, {timeout: 60});
}, true);
/* Everything that changes the page goes through here. What is asked for is done at once when nothing may move. */
function sideBytte(gjor) {
  if (NFS.bytter || !document.startViewTransition || bevegelseAv() || document.hidden) return gjor();
  const rot = document.documentElement, satt = [], navn = (e, n) => { if (e) { e.style.viewTransitionName = n; satt.push(e); } }, tom = () => { satt.splice(0).forEach(e => { e.style.viewTransitionName = ''; }); };
  const merk = () => { const a = nfArk(); navn(a.v, 'ark-v'); navn(a.m, 'ark-m'); navn(a.h, 'ark-h'); navn(document.querySelector('.topbar'), 'ark-topp'); navn(document.querySelector('.app>footer'), 'ark-bunn'); };
  const foer = nfHvor(), gml = nfNavnene(), adr = [...gml.keys()].slice(0, 26);
  NFS.bytter = true; rot.classList.add('sidebytte');
  let ferdig = false; const slutt = () => { if (ferdig) return; ferdig = true; tom(); NFS.bytter = false; rot.classList.remove('sidebytte', 'sb-h-ut', 'sb-h-inn'); };
  merk(); adr.forEach((a, i) => navn(gml.get(a), 'enhet-' + i));
  let vt;
  try {
    vt = document.startViewTransition(() => {
      const haddeH = !!nfArk().h; tom(); gjor();
      // A card that is only on one of the two pages: its ground goes with it. Left standing it covered what had come under it to the very end.
      const harH = !!nfArk().h; rot.classList.toggle('sb-h-ut', haddeH && !harH); rot.classList.toggle('sb-h-inn', harH && !haddeH);
      merk(); if (foer !== nfHvor()) { const ny = nfNavnene(); adr.forEach((a, i) => navn(ny.get(a), 'enhet-' + i)); }
      nfStrek();
    });
  } catch { slutt(); return gjor(); }
  vt.ready.catch(() => {}); vt.finished.then(slutt, slutt); setTimeout(slutt, 1500);
}
/* What is new on the page comes in the order it is read: the row on top, the list, the table and what is said about it. */
function nfByggInn() {
  if (bevegelseAv() || document.hidden || !window.nabeGlatt) return;
  const syn = (v, n) => [...document.querySelectorAll(v)].slice(0, n).filter(e => e.getClientRects().length), b = window.nabeGlatt.bygg, h = nfHvor();
  if (h === 1) {
    if (!$('nfRegler').hidden) { b(syn('#nfRegler .nk-topp>*,#nfEks>*', 8), 40, 30); b(syn('#nfRegler .nk-rad', 10), 160, 34); return; }
    b(syn('.nabo-tabell tbody tr,.nabo-diff>*,.nabo-start>*,.nabo-norm label', 34), 60, 11);
    b(syn('#naboRaad .nr-hode>*,#naboRaad .nr-gr,#naboRaad .nr-p', 14), 130, 32);
  } else if (h === 2) b(syn('.bog-side .bog-flate.vis .nk-topp>*,.bog-side .bog-flate.vis .nk-rad,.bog-side .laas>*,.bog-side .bog-flate.vis .bk-gr', 16), 60, 30);
}
sideInn = function () { nfStrek(); nfByggInn(); };
/* The three names on the top line lead to the next page through the same door. */
document.addEventListener('click', (e) => {
  const k = e.target.closest && e.target.closest('#naboHus,#bogHus,#brandLink');
  if (!k || NFS.bytter || e.ctrlKey || e.metaKey || e.button) return;
  if ({brandLink: 0, naboHus: 1, bogHus: 2}[k.id] === nfHvor() || !document.startViewTransition || bevegelseAv()) return;
  e.preventDefault(); e.stopPropagation();
  sideBytte(() => k.click());
}, true);
/* The hand has decided when it goes down: the mark is on its way before the page has been made ready, and whoever is called looks up. */
document.addEventListener('pointerdown', (e) => {
  const k = !e.button && e.target.closest && e.target.closest('#naboHus,#bogHus,#brandLink');
  if (!k || bevegelseAv() || {brandLink: 0, naboHus: 1, bogHus: 2}[k.id] === nfHvor()) return;
  nfStrek(k); setTimeout(() => { if (!NFS.bytter) nfStrek(); }, 600);
  const f = k.querySelector('svg'); if (f) f.animate([{transform: 'none'}, {transform: 'translateY(-3px) rotate(-5deg)', offset: .35}, {transform: 'translateY(0) rotate(2deg)', offset: .7}, {transform: 'none'}], {duration: 460, easing: 'cubic-bezier(.3,.7,.3,1)'});
}, true);
function nfStrek(til) {
  const bar = document.querySelector('.topbar'), f = til && til.nodeType ? til : [$('brandLink'), $('naboHus'), $('bogHus')][nfHvor()];
  if (!bar || !f) return;
  let s = $('nfStrek');
  if (!s) { s = document.createElement('i'); s.id = 'nfStrek'; s.setAttribute('aria-hidden', 'true'); bar.append(s); document.body.classList.add('nf-strek'); }
  const b = bar.getBoundingClientRect(), r = f.getBoundingClientRect(); if (!r.width) return;
  s.style.transform = `translateX(${Math.round(r.left - b.left + 10)}px)`; s.style.width = Math.max(0, Math.round(r.width - 20)) + 'px';
}
(function strek() {
  const foerst = () => { nfStrek(); const s = $('nfStrek'); if (s) requestAnimationFrame(() => s.classList.add('klar')); };
  setTimeout(foerst, 60); setTimeout(nfStrek, 900);
  window.addEventListener('resize', nfStrek);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(nfStrek);
  new MutationObserver(nfStrek).observe(document.body, {attributes: true, attributeFilter: ['class']});
})();
