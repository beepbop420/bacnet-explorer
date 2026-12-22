/* NABO in the same frame as NABU: one line on top with the figure, what you can look at, where the points come from, and
   the way on. The rules for the tags are a page of their own instead of a panel over the table, and what belongs to
   making the file (EDE files, one per device, the folder) stands behind the arrow of the button that makes it.
   The parts are the ones nabo.js draws and listens to; here they are only put in their new places. */
'use strict';

const NF = {fane: 'tagger'};

function nfBygg() {
  const ov = $('naboOverlay'), modal = ov && ov.querySelector('.nabo-modal');
  if (!modal || modal.querySelector('.nf-topp')) return;
  const topp = document.createElement('header');
  topp.className = 'nf-topp bog-topp';
  topp.innerHTML = `<div class="bog-merke nf-fig"></div><nav class="bog-faner" role="tablist"><div class="bog-fanegr" id="nfFaner"></div></nav><div class="bog-kilde" id="nfKilde"></div>
    <div class="bog-topp-knapper"><span class="bog-lag nf-lag"><button class="btn nf-mer" id="nfMer" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="${T('Hvordan fila lages', 'How the file is made')}"><svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.500 4.500 6 8l3.500-3.500"/></svg></button></span></div>`;
  modal.prepend(topp);
  topp.querySelector('.nf-fig').append(...[$('naboHusStor'), $('naboBoble')].filter(Boolean));
  const lag = topp.querySelector('.nf-lag'); lag.prepend($('naboVar')); $('naboVar').classList.remove('primary');
  const videre = $('naboTilBog'); videre.classList.add('primary', 'nf-videre'); topp.querySelector('.bog-topp-knapper').append(videre);
  videre.addEventListener('click', nfVidere, true);
  // what belongs to making the file
  const m = document.createElement('div');
  m.className = 'bog-lagmeny nf-meny'; m.id = 'nfMeny'; lag.append(m);
  const per = modal.querySelector('.nabo-per'), mappe = modal.querySelector('.nabo-mappe'), vis = $('naboVis');
  m.append(...[per, mappe, vis].filter(Boolean)); m.insertAdjacentHTML('beforeend', '<hr>'); m.append($('naboEde'));
  $('naboEde').className = 'nf-valg'; $('naboEde').innerHTML = `<b>${T('EDE-filer', 'EDE files')}</b><small>${T('én per enhet, i standardformatet', 'one per device, in the standard format')}</small>`;
  const oppe = () => m.classList.contains('oppe');
  $('nfMer').onclick = () => nfMeny(!oppe());
  document.addEventListener('pointerdown', (e) => { if (oppe() && !lag.contains(e.target)) nfMeny(false); }, true);
  topp.addEventListener('keydown', (e) => { if (e.key === 'Escape' && oppe()) { nfMeny(false); $('nfMer').focus(); e.stopPropagation(); } }, true);
  // the rules, as a page
  const side = document.createElement('section');
  side.className = 'nf-regler'; side.id = 'nfRegler'; side.hidden = true;
  side.innerHTML = `<div class="nk"><header class="nk-topp"><h1>${T('Regler for taggene', 'Rules for the tags')}</h1><p>${T('Gjelder alle punktene i anlegget. Det du retter for hånd i tabellen, vinner alltid.', 'For every point of the plant. What you edit by hand in the table always wins.')}</p></header><div class="nf-eks"></div><div class="nf-regelinn"></div></div>`;
  const eks = modal.querySelector('.nabo-eks'), opps = modal.querySelector('.nabo-oppsett');
  if (eks) side.querySelector('.nf-eks').append(eks);
  if (opps) { side.querySelector('.nf-regelinn').append(opps); const d = opps.querySelector('details.nabo-des'); if (d) { d.open = true; d.addEventListener('toggle', () => { if (!d.open) d.open = true; }); } }
  const kropp = modal.querySelector('.nabo-kropp'); kropp.before(side);
  $('nfFaner').addEventListener('click', (e) => { const k = e.target.closest('[data-nf]'); if (k) nfGaaTil(k.dataset.nf); });
  $('nfKilde').addEventListener('click', (e) => { if (e.target.closest('[data-nffeil]')) { NABO.filter = 'adv'; NF.fane = 'tagger'; NABO.visning = 'var'; tegnNabo(); } });
  modal.classList.add('nf');
}
function nfMeny(aapen) {
  const m = $('nfMeny'); if (!m) return;
  m.classList.toggle('oppe', aapen); $('nfMer').setAttribute('aria-expanded', String(aapen));
}
function nfGaaTil(f) {
  if (NF.fane === f) return;
  NF.fane = f;
  if (f !== 'regler') { NABO.visning = f === 'diff' ? 'diff' : 'var'; tegnNabo(); } else nfTegn();
  const el = f === 'regler' ? $('nfRegler') : $('naboOverlay').querySelector('.nabo-kropp');
  if (el && !bevegelseAv()) el.animate([{opacity: 0, transform: 'translateY(10px)'}, {opacity: 1, transform: 'none'}], {duration: 260, easing: 'cubic-bezier(.2,.7,.2,1)'});
}
/* On to NABU: what is tagged travels along the top line, and the page follows. */
function nfVidere(e) {
  if (NF.reiser) return;
  const n = (typeof naboResultatVist === 'function' ? naboResultatVist().rader : []).filter(r => !r.av).length, a = $('naboHus'), b = $('bogHus');
  if (!n || !a || !b || bevegelseAv() || typeof sendOrd !== 'function') return;          // the button's own handler opens the page
  e.preventDefault(); e.stopImmediatePropagation(); NF.reiser = true;
  Promise.race([Promise.resolve(sendOrd(a, b, T(`${n} tagger`, `${n} tags`))), new Promise(r => setTimeout(r, 650))]).catch(() => {}).then(() => { NF.reiser = false; aapneBog(); });
}
function nfTegn() {
  const ov = $('naboOverlay'); if (!ov || !ov.querySelector('.nf-topp')) return;
  if (NF.fane !== 'regler') NF.fane = NABO.visning === 'diff' ? 'diff' : NABO.visning === 'norm' ? 'regler' : 'tagger';
  const r = naboResultatVist(), n = r.rader.length, enh = NABO.kilder.filter(k => !k.av).length, feil = r.rader.filter(x => x.feil.length).length;
  const regler = NF.fane === 'regler' && NABO.visning !== 'norm', tom = !!ov.querySelector('.ingen');
  settRolig($('nfFaner'), [['tagger', T('Tagger', 'Tags'), n || ''], ['diff', T('Sammenlign', 'Compare'), ''], ['regler', T('Regler', 'Rules'), '']].map(([k, t, x]) => `<button type="button" role="tab" data-nf="${k}" aria-selected="${NF.fane === k}" class="${NF.fane === k ? 'sel' : ''}">${t}${x !== '' ? `<em>${x}</em>` : ''}</button>`).join(''));
  settRolig($('nfKilde'), n ? `${T(`${n} punkter på ${enh} ${enh === 1 ? 'enhet' : 'enheter'}`, `${n} points on ${enh} ${enh === 1 ? 'device' : 'devices'}`)}${feil ? `<button type="button" data-nffeil="1">${T(`${feil} må rettes`, `${feil} to fix`)}</button>` : ''}` : '');
  $('nfRegler').hidden = !regler; ov.querySelector('.nabo-kropp').hidden = regler;
  ov.querySelector('.nabo-modal').classList.toggle('nf-tom', tom && !regler);
  $('nfMer').disabled = $('naboVar').disabled; $('naboTilBog').disabled = !n;
  nfStart(ov.querySelector('.nabo-start'));
}
/* Nothing here yet: the devices NABE has found can be read from this page, without going back for them. */
function nfStart(el) {
  if (!el) return;
  let x = el.querySelector('.nf-les'); const u = (S.devices || []).filter(d => !(S.cache[d.address] || []).length).length;
  if (!x) { x = document.createElement('div'); x.className = 'nf-les'; el.prepend(x); x.addEventListener('click', (e) => { const k = e.target.closest('button'); if (!k) return; e.stopPropagation(); e.preventDefault(); if (k.dataset.nfles) { bogLesAlle(); k.disabled = true; k.textContent = T('Leser…', 'Reading…'); } else lukkNabo(); }); }
  settRolig(x, u ? `<b>${T(`NABE har funnet ${u} ${u === 1 ? 'enhet' : 'enheter'}`, `NABE has found ${u} ${u === 1 ? 'device' : 'devices'}`)}</b><button type="button" class="btn primary" data-nfles="1">${T('Les punktene', 'Read the points')}</button><small>${T('eller', 'or')}</small>`
    : `<b>${T('Finn enhetene i NABE', 'Find the devices in NABE')}</b><button type="button" class="btn primary">${T('Gå til NABE', 'Go to NABE')}</button><small>${T('eller', 'or')}</small>`);
}
/* NABO's page is drawn by tegnNabo; the frame follows every time, and is built again when the page is. */
{
  const _tegn = tegnNabo;
  tegnNabo = function () { const r = _tegn.apply(this, arguments); nfBygg(); nfTegn(); return r; };
}

/* ------------------------------------------------------------ the three pages as neighbours
   NABE, NABO and NABU stand beside each other on the top line. The mark under the one you are at glides to the next,
   and the page comes in from the side it lies on. */
const NFS = {sist: 0};
const nfHvor = () => document.body.classList.contains('side-bog') ? 2 : document.body.classList.contains('side-nabo') ? 1 : 0;
{
  sideInn = function (el) {
    if (!el) return;
    const naa = nfHvor(), retn = Math.sign(naa - NFS.sist) || 1; NFS.sist = naa; nfStrek();
    if (bevegelseAv() || document.hidden) return;
    el.getAnimations().forEach(a => { if (a.id === 'nf-side') a.cancel(); });
    const a = el.animate([{opacity: 0, transform: `translateX(${retn * 26}px)`}, {opacity: 1, transform: 'none'}], {duration: 300, easing: 'cubic-bezier(.2,.75,.2,1)'});
    a.id = 'nf-side';
  };
}
function nfStrek() {
  const bar = document.querySelector('.topbar'), f = [$('brandLink'), $('naboHus'), $('bogHus')][nfHvor()];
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
