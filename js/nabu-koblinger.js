/* NABU: how the water is piped where the points cannot say it. A valve is a number and an output. Whether it has two ways or
   three, whether there is a bleed, and which pipe it and the pump stand on, is known by whoever has been in the plant room.
   Everything of that kind is gathered in one list, with a small drawing of each circuit as it will come out, so what is
   chosen is seen at once. What NABU has guessed says so until somebody has looked at it. */
'use strict';

const KO_VENTIL = [['3', () => T('3-veis', '3-way')], ['2', () => T('2-veis', '2-way')], ['2b', () => T('2-veis med bløder', '2-way with bleed')]];
const koKode = (slag, v) => slag === 'kurs' ? v : v === '3' ? '3v' : v === '2' ? '2v' : v;                 // a coil calls them 3v and 2v
const koLes = (v) => v === '3v' ? '3' : v === '2v' ? '2' : v;

/* ------------------------------------------------------------ the drawing: two pipes up from the main lines, and what is on them */
function koTegn({ventil, side, pumpe, kald}, tittel) {
  const T_ = 18, R = 42, x = (s) => s === 'retur' ? R : T_, andre = (s) => s === 'retur' ? T_ : R;
  const sluse = (cx, cy) => `<path class="ko-sym" d="M${cx - 5} ${cy - 6}h10l-10 12h10z"/>`;
  const vy = ventil === '3' ? 50 : pumpe ? 52 : 40, by = pumpe ? 38 : 56;
  let u = `<path class="ko-tur" d="M4 68H56M${T_} 68V6"/><path class="ko-ret" d="M4 79H56M${R} 79V72M${R} 64V6"/>`;
  if (ventil === '3') { const a = x(side), b = andre(side), d = b > a ? 1 : -1; u += `<path class="ko-ret" d="M${a} ${vy}H${b}"/>${sluse(a, vy)}<path class="ko-fylt" d="M${a} ${vy}l${7 * d} -5v10z"/>`; }
  if (ventil === '2b') u += `<path class="ko-ret" d="M${T_} ${by}H${R}"/><path class="ko-sym" d="M25 ${by - 3.500}v7l10 -7v7z"/><path class="ko-strek" d="M30 ${by}v-5M27 ${by - 5}h6"/>`;
  if (ventil === '2b' || ventil === '2') u += sluse(x(side), vy);
  if (ventil) { const a = x(side), d = side === 'retur' ? 1 : -1; u += `<path class="ko-strek" d="M${a} ${vy}h${7 * d}"/><circle class="ko-sym" cx="${a + 10 * d}" cy="${vy}" r="3.200"/>`; }
  if (pumpe) { const a = x(pumpe), ned = pumpe === 'retur' ? 1 : -1; u += `<circle class="ko-sym" cx="${a}" cy="24" r="7"/><path class="ko-fylt" d="M${a - 6} ${24}h12l-6 ${7 * ned}z"/>`; }
  return `<svg class="ko-tegn" data-kald="${kald ? 1 : ''}" viewBox="0 0 60 84" ${tittel ? `role="img" aria-label="${esc(tittel)}"` : 'aria-hidden="true"'}>${u}</svg>`;
}
const koTekst = (o) => [(KO_VENTIL.find(v => v[0] === o.ventil) || ['', () => ''])[1](), o.ventil && (o.side === 'retur' ? T('på retur', 'on return') : T('på tur', 'on supply')), o.pumpe && (o.pumpe === 'retur' ? T('pumpe på retur', 'pump on return') : T('pumpe på tur', 'pump on supply'))].filter(Boolean).join(', ');

/* ------------------------------------------------------------ what there is to answer for
   Every circuit and every coil once, however many pages it stands on. */
function koListe() {
  const ut = new Map();
  for (const b of Object.values((BOG.svar && BOG.svar.bilder) || {})) {
    const s = b.styring; if (!s) continue;
    if (s.type === 'varme') {
      for (const k of (s.koblinger || []).flatMap(n => n.kurser.map(c => Object.assign({kald: n.kald}, c))).concat((s.koblinger ? [] : s.deler || []).flatMap(d => d.systemer)))
        if (k.ventil && !k.rolle && !ut.has(k.id)) ut.set(k.id, {id: k.id, slag: 'kurs', nr: k.nr, navn: k.navn, ventil: k.ventil, side: k.side, pumpe: k.pumpested, sikker: k.ventilSikker, sted: b.sted || '', kald: k.kald === undefined ? /^3[357]/.test(k.nr) : k.kald});
    } else if (s.type === 'sb') {
      for (const k of s.kurser) if (k.ventil && !ut.has(k.id)) ut.set(k.id, {id: k.id, slag: 'kurs', nr: k.nr, navn: k.navn, ventil: k.ventil, side: k.side, pumpe: k.pumpested, sikker: k.ventilSikker, sted: b.sted || '', kald: /^3[357]/.test(k.nr)});
    } else if (s.type === 'luft') {
      for (const [slag, navn] of [['varme', T('Varmebatteri', 'Heating coil')], ['kjol', T('Kjølebatteri', 'Cooling coil')]]) {
        const v = koLes(s[slag]); if (!['3', '2b', '2'].includes(v) || ut.has(`${s.id}|${slag}`)) continue;
        ut.set(`${s.id}|${slag}`, {id: s.id, slag, nr: s.nr, navn, ventil: v, side: (s.ventilside || {})[slag] || 'tur', pumpe: (s.pumper || {})[slag] || '', sikker: !s.ventilSikker || s.ventilSikker[slag], sted: b.sted || '', kald: slag === 'kjol'});
      }
    }
  }
  const l = [...ut.values()].sort((a, b) => a.nr.localeCompare(b.nr, 'nb', {numeric: true})), antall = new Map();
  for (const o of l) antall.set(o.nr + o.navn, (antall.get(o.nr + o.navn) || 0) + 1);
  for (const o of l) if (antall.get(o.nr + o.navn) < 2) o.sted = '';                                          // the building is only said where the number stands in several
  return l;
}
const koUsikre = () => koListe().filter(o => !o.sikker);

/* {ventil, side, pumpe} on one of them. */
function koSett(o, a) {
  const x = {};
  if ('ventil' in a) x[o.slag === 'kurs' ? 'ventil' : o.slag] = koKode(o.slag, a.ventil);
  if ('side' in a) x[o.slag === 'kurs' ? 'ventilside' : `${o.slag}side`] = a.side;
  if ('pumpe' in a) x[o.slag === 'kurs' ? 'pumpeside' : `${o.slag}pumpeside`] = a.pumpe;
  BOG.valg.sys = Object.assign({}, BOG.valg.sys, {[o.id]: Object.assign({}, (BOG.valg.sys || {})[o.id], x)});
}
function koLagre() { bogLagreValg(); bogForhand(naboResultatVist(), true); }

/* ------------------------------------------------------------ one of them, with its choices. The same piece stands in the list
   in Klargjør and in the panel beside the picture. */
const koSeg = (o, felt, l, navn) => `<span class="ko-seg" role="radiogroup" aria-label="${navn}">${l.map(([v, t]) => `<button type="button" role="radio" data-ko="${esc(`${o.slag}|${o.id}`)}" data-felt="${felt}" data-v="${v}" aria-checked="${v === o[felt]}">${t}</button>`).join('')}</span>`;
function koSider(o) {
  const l = [['tur', T('Tur', 'Supply')], ['retur', T('Retur', 'Return')]], par = (felt, navn) => `<span class="ko-par"><i>${navn}</i>${koSeg(o, felt, l, navn)}</span>`;
  return par('side', T('Ventil på', 'Valve on')) + (o.pumpe ? par('pumpe', T('Pumpe på', 'Pump on')) : '');
}
const koValg = (o) => koSeg(o, 'ventil', KO_VENTIL.map(([v, t]) => [v, t()]), T('Ventil', 'Valve')) + koSider(o);
const koRad = (o) => `<li class="ko-rad">${koTegn(o, koTekst(o))}<div><b>${esc(o.nr)}<span>${esc([o.navn, o.sted].filter(Boolean).join(', '))}</span>${o.sikker ? '' : `<em>${T('gjettet', 'a guess')}</em>`}</b><div class="ko-valg">${koValg(o)}</div></div></li>`;

/* A coil in the panel: what kind it is stands among the pictures already, so here is only which pipe. */
function koBatteri(s, slag) {
  const o = koListe().find(x => x.id === s.id && x.slag === slag);
  return o ? `<section class="ko-ipanel">${koTegn(o, koTekst(o))}<div class="ko-valg">${koSider(o)}</div></section>` : '';
}

/* What the panel has for a page made from Statsbygg's templates: the circuits or the coils that stand on it. */
function koPanel(s) {
  const l = koListe().filter(o => s.sb ? o.id === s.id : (s.kurser || []).some(k => k.id === o.id));
  return l.map(o => `<section class="ko-ipanel">${koTegn(o, koTekst(o))}<div><b>${esc(o.nr)} ${esc(o.navn)}</b><div class="ko-valg">${koValg(o)}</div></div></section>`).join('');
}

function koHtml() {
  const l = koListe(), usikre = l.filter(o => !o.sikker), grupper = [['kurs', T('Alle kursene', 'All the circuits')], ['batteri', T('Alle batteriene', 'All the coils')]];
  const gruppe = ([g, navn]) => {
    const her = l.filter(o => (o.slag === 'kurs') === (g === 'kurs')); if (her.length < 2) return '';
    return `<div class="ko-alle"><h4>${navn}</h4><div>${KO_VENTIL.map(([v, t]) => `<button type="button" data-koalle="${g}" data-v="${v}" aria-pressed="${her.every(o => o.ventil === v)}">${koTegn({ventil: v, side: v === '3' ? 'tur' : 'retur', pumpe: g === 'kurs' ? 'tur' : '', kald: her.every(o => o.kald)})}<span>${t()}</span></button>`).join('')}</div></div>`;
  };
  return `<div class="ko"><p>${T('Nummeret på en ventil sier hvilket rør den står på. Om den har to eller tre veier, og om det er bløder, ser man bare i teknisk rom. Sett det som er vanligst først, og rett kursene som skiller seg ut.', 'The number of a valve says which pipe it is on. Whether it has two ways or three, and a bleed or not, is only seen in the plant room. Set the most common first, and correct the circuits that differ.')}</p>
    ${grupper.map(gruppe).join('')}
    <ul class="ko-liste">${l.map(koRad).join('')}</ul>
    ${usikre.length ? `<button type="button" class="btn" data-kostemmer="1">${usikre.length === 1 ? T('Det gjettede stemmer', 'The guess is right') : T(`De ${usikre.length} gjettede stemmer`, `The ${usikre.length} guesses are right`)}</button>` : ''}</div>`;
}

/* ------------------------------------------------------------ what the person does */
function koKlikk(k) {
  if (k.dataset.ko) {
    const o = koListe().find(x => `${x.slag}|${x.id}` === k.dataset.ko); if (!o) return true;
    const a = {[k.dataset.felt]: k.dataset.v}; if (k.dataset.felt !== 'ventil') a.ventil = o.ventil;            // to touch one is to have looked at it
    if (typeof byHusk === 'function') byHusk();
    k.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', String(x === k)));
    koSett(o, a); koLagre(); return true;
  }
  if (k.dataset.koalle) {
    const kurs = k.dataset.koalle === 'kurs', v = k.dataset.v, s = Object.assign({}, BOG.valg.sys);
    for (const o of koListe()) if ((o.slag === 'kurs') === kurs && s[o.id]) { const x = Object.assign({}, s[o.id]); delete x[o.slag === 'kurs' ? 'ventil' : o.slag]; s[o.id] = x; }        // one answer for them all takes the place of those given one by one
    BOG.valg.sys = s; BOG.valg[kurs ? 'ventiler' : 'batterier'] = koKode(kurs ? 'kurs' : 'varme', v); koLagre(); return true;
  }
  if (k.dataset.kostemmer) { for (const o of koUsikre()) koSett(o, {ventil: o.ventil}); koLagre(); return true; }
  return false;
}

if (typeof module !== 'undefined') module.exports = {koTegn, koListe, koKode, koLes, KO_VENTIL};
