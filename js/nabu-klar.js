/* NABU, the first step: what the pictures need before they are good, on one page and in the order it matters. Each row
   says in words where it stands, and opens in place. What NABU has worked out for itself is only shown, what it is unsure
   of is asked, and what nobody has to touch waits at the bottom. */
'use strict';

const NK = {aapen: null};
const nkTelt = (n, en, fl) => `${n} ${n === 1 ? en : fl}`;
const nkSpm = (stille) => ((BOG.svar && BOG.svar.sporsmal) || []).filter(q => !!q.stille === !!stille);            // the quiet ones have an answer that nearly always is right
const nkUbesvart = () => nkSpm().filter(q => !(BOG.valg.svar || {})[q.id]);

const nkEngelsk = () => (naboInnst().pxModul === 'statsbygg' ? null : tfmForslag(naboResultatVist().rader));
const nkEngelskHtml = () => { const e = nkEngelsk(); if (!e) return ''; const x = e.rader.find((q) => /RT401$/.test(e.blir(q))) || e.rader[0];
  return `<p>${T('NABO vet hva punktene er, og kan gi dem tagger og norske beskrivelser. Systemnummeret er gjettet, og kan endres i NABO etterpå.', 'NABO knows what the points are, and can give them tags and Norwegian descriptions. The system number is a guess, and can be changed in NABO afterwards.')}</p>
    <div class="nr-eks">${nfForskjell(x.navn, e.blir(x))}</div><div class="nk-valgrad"><button type="button" class="btn" data-nktfm="1">${T('Gi dem TFM-tagger', 'Give them TFM tags')}</button></div>`; };

/* ------------------------------------------------------------ the rows */
function nkRader() {
  const d = BOG.svar, v = BOG.valg, a = d && d.anbefalt, ut = [];
  const dev = bogEnhetene(), ulest = dev.filter(x => !(S.cache[x.address] || []).length).length, ant = bogAntallRader();
  ut.push({id: 'punkter', tittel: T('Punktene', 'The points'), tekst: T('Det bildene og bog-fila lages av.', 'What the pages and the bog file are made from.'),
    status: ulest ? T(`${ulest} enheter ikke lest`, `${ulest} devices not read`) : T(`${ant} lest`, `${ant} read`), ma: !!ulest, inn: () => `<div class="bog-kilde-vrap">${bogKildeHtml()}</div>`});
  // Without codes there is no page for the unit, and nothing said so: the plant just came out with fewer units than it has.
  const eng = nkEngelsk();
  if (eng) ut.push({id: 'engelsk', tittel: T('Engelske navn', 'English names'), tekst: T('Bildene lages av TFM-tagger, og disse aggregatene har ingen.', 'The pages are made from TFM tags, and these units have none.'), status: T(`${eng.antall} uten bilde`, `${eng.antall} without a page`), ma: true, inn: nkEngelskHtml});
  const spm = nkUbesvart(), alle = nkSpm();
  if (alle.length) ut.push({id: 'spm', tittel: T('NABU lurer på', 'NABU wonders'), tekst: spm.length ? T('Det navnene i anlegget ikke sier. Forslaget er markert.', 'What the names in the plant do not say. The suggestion is marked.') : T('Du kan ombestemme deg her.', 'You can change your mind here.'),
    status: spm.length ? nkTelt(spm.length, T('spørsmål', 'question'), T('spørsmål', 'questions')) : T('Besvart', 'Answered'), ma: spm.length > 0, inn: nkSpmHtml});
  const kou = koUsikre().length;
  if (koListe().length || koMer().length) ut.push({id: 'kobling', tittel: T('Slik er det koblet', 'How it is piped'), tekst: kou ? T('Ventiler, bløder, pumper, tank og tappevann. Punktene sier det ikke.', 'Valves, bleeds, pumps, tank and tap water. The points do not say.') : T('Ventiler, pumper, tank og tappevann.', 'Valves, pumps, tank and tap water.'),
    status: kou ? T(`${kou} gjettet`, `${kou} guessed`) : T('Avklart', 'Settled'), ma: kou > 0, inn: koHtml});
  const agg = (d && d.aggregat) || [], agu = agg.filter(x => x.gjettet).length, mask = agg.filter(x => x.maskin).length;
  if (agg.length) ut.push({id: 'aggregat', tittel: mask === agg.length ? T('Varmepumper og kjølemaskiner', 'Heat pumps and chillers') : mask ? T('Utstyr med egen automatikk', 'Equipment with its own controls') : T('Aggregater med egen automatikk', 'Units with their own controls'), tekst: agu ? T('Navnet på enheten sier ikke hvilket system det er. Skriv nummeret.', 'The name of the device does not say which system it is. Write the number.')
    : mask === agg.length ? T('Kjent igjen på punktene. Hver av dem har fått norske tekster, alarm og sin egen side.', 'Known by their points. Each of them has its texts, an alarm and a page of its own.') : agg.some(x => x.laert !== undefined) ? T('Kjent igjen på objektnumrene, og plassert der dere har lagt slike før.', 'Known by their object numbers, and placed where you have put such units before.') : T('Kjent igjen på objektnumrene. Punktene er plassert og har fått norske tekster.', 'Known by their object numbers. The points are placed and have their texts.'),
    status: agu ? T(`${agu} gjettet`, `${agu} guessed`) : mask === agg.length ? nkTelt(agg.length, T('maskin', 'machine'), T('maskiner', 'machines')) : mask ? nkTelt(agg.length, T('enhet', 'device'), T('enheter', 'devices')) : nkTelt(agg.length, T('aggregat', 'unit'), T('aggregater', 'units')), ma: agu > 0, inn: nkAggHtml});
  const navnlos = !(v.bygg || BOG.anleggVist);
  ut.push({id: 'bygget', tittel: T('Bygget', 'The building'), tekst: navnlos ? T('Navnet brukes i stiene til bildene, i alarmklassene og øverst på hjemsiden.', 'The name is used in the paths of the pages, the alarm classes and at the top of the home page.') : T('Bildet, navnet og adressen øverst på hjemsiden.', 'The picture, name and address at the top of the home page.'),
    status: navnlos ? T('Mangler navn', 'Needs a name') : v.byggbilde ? T('Bilde lagt inn', 'Picture added') : T('Uten bilde', 'No picture'), ma: navnlos, inn: nkByggHtml});
  if (d && d.statsbygg) ut.push({id: 'statsbygg', tittel: 'Statsbygg', tekst: d.statsbygg.stil === 'vanlig' ? T('Taggene er Statsbyggs, bildene er som på andre anlegg.', 'The tags are Statsbygg\'s, the pages are as on other plants.') : T('Bildene er laget etter et levert Statsbygg-anlegg og PA 5602.', 'The pages are made after a delivered Statsbygg plant and PA 5602.'),
    status: nkTelt(d.statsbygg.bygg.length, T('bygg', 'building'), T('bygg', 'buildings')), inn: nkStatsbyggHtml});
  ut.push({id: 'innhold', tittel: T('Dette lages', 'What is made'), tekst: T('Slå av det du ikke trenger.', 'Turn off what you do not need.'), status: nkInnholdTekst(a), inn: () => nkInnholdHtml(BOG.svar && BOG.svar.anbefalt)});
  if (a && a.rom) ut.push({id: 'plan', tittel: T('Planbilder', 'Floor plans'), tekst: T('Slipp tegningene fra arkitekten. NABU leser romnumrene og setter rommene der de står.', 'Drop the drawings from the architect. NABU reads the room numbers and puts the rooms where they stand.'),
    status: typeof PLAN !== 'undefined' && PLAN.planer.length ? nkTelt(PLAN.planer.length, T('plan', 'plan'), T('planer', 'plans')) : T('Valgfritt', 'Optional'), gaa: 'plan'});
  ut.push({id: 'stasjon', tittel: T('Stasjonen', 'The station'), tekst: T('Nettverket og mappene filene skal passe inn i.', 'The network and folders the files must fit into.'),
    status: `${v.nettverk || 'BacnetNetwork'}${v.samlemappe ? ' / ' + v.samlemappe : ''}`, inn: nkStasjonHtml});
  const lae = NK.laert;
  ut.push({id: 'laert', tittel: T('Lært av stasjoner', 'Learned from stations'), tekst: T('Aggregater og regulatorer dere har lagt på plass før, legges likt neste gang.', 'Units and controllers you have put in place before, are placed the same way next time.'),
    status: !lae ? '' : lae.produkter.length ? nkTelt(lae.produkter.length, T('produkt', 'product'), T('produkter', 'products')) : T('Ingenting ennå', 'Nothing yet'), inn: nkLaertHtml});
  ut.push({id: 'mer', tittel: T('Flere innstillinger', 'More settings'), tekst: T('Slotnavn, logger, alarmer og hva som kan skrives.', 'Slot names, histories, alarms and what can be written.'), status: T('Standard', 'Standard'), inn: () => '<div class="nabo-bog-valg" id="bogValg"></div>'});
  ut.push({id: 'kode', tittel: T('Koden', 'The code'), tekst: T('Bytt til en egen på denne maskinen. Den gamle slutter å virke her.', 'Change to one of its own on this machine. The old one stops working here.'), status: BOG.egenKode ? T('Egen kode', 'Its own code') : T('Koden den kom med', 'The code it came with'), inn: laasByttHtml});
  return ut;
}
function nkSpmHtml() {
  const l = nkSpm(), sv = BOG.valg.svar || {};
  return `<div class="nk-spm">${l.map(q => `<fieldset><legend>${esc(T(q.tekst, q.tekstEn || q.tekst))}</legend>${q.hjelp ? `<p>${esc(T(q.hjelp, q.hjelpEn || q.hjelp))}</p>` : ''}
    <div class="nk-svar">${q.valg.map(v => { const paa = (sv[q.id] || '') === (v.v || '-'); return `<button type="button" data-sp="${esc(q.id)}" data-svar="${esc(v.v)}" aria-pressed="${paa}"${!sv[q.id] && v.v === q.forslag ? ' class="forslag"' : ''}>${esc(T(v.t, v.en || v.t))}</button>`; }).join('')}</div></fieldset>`).join('')}</div>`;
}
function nkByggHtml() {
  const v = BOG.valg;
  return `<div class="nk-bygg"><label class="nk-bilde${v.byggbilde ? ' har' : ''}" tabindex="0" role="button">${v.byggbilde ? `<img src="${v.byggbilde}" alt="${T('Bilde av bygget', 'Picture of the building')}">` : `<span><b>${T('Dra inn et bilde av bygget', 'Drop a picture of the building')}</b><small>${T('eller klikk for å velge', 'or click to choose')}</small></span>`}
      <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-nkbilde="1"></label>
    <div class="nk-felt"><label><span>${T('Navn', 'Name')}</span><input class="field" data-nkbog="bygg" value="${esc(v.bygg || '')}" placeholder="${esc(BOG.anleggVist || '')}" spellcheck="false"></label>
      <label><span>${T('Adresse', 'Address')}</span><input class="field" data-nkbog="adresse" value="${esc(v.adresse || '')}" placeholder="${T('Gateveien 1, 0001 Byen', '1 Street, Town')}" spellcheck="false"></label>
      ${v.byggbilde ? `<button type="button" class="btn" data-nkbildebort="1">${T('Fjern bildet', 'Remove the picture')}</button>` : ''}</div></div>`;
}
/* What comes with its own controls and up to two thousand objects: which system each one is, and whether the points the pages
   use are enough or every one of them is wanted. A heat pump has its own name too, 320.001.IK001. */
function nkAggHtml() {
  const l = (BOG.svar && BOG.svar.aggregat) || [], n = l.filter(a => a.gjettet).length;
  return `<ul class="nk-agg">${l.map(a => `<li><span><b>${esc(a.navn)}</b><small>${esc(a.slag)}${a.fra ? T(', som i ', ', as in ') + esc(a.fra) : ''}</small></span>
    ${!a.system ? '<span></span>' : `<label><span>${T('System', 'System')}</span><input class="field" data-nkagg="${esc(a.navn)}" value="${esc(a.system)}" inputmode="decimal" spellcheck="false" aria-label="${T('Systemnummer for', 'System number of')} ${esc(a.navn)}"><small class="nk-form">${a.maskin ? T('Skriv det som 320.001.IK002', 'Write it like 320.001.IK002') : T('Skriv det som 360.001', 'Write it like 360.001')}</small>${a.gjettet ? `<em>${T('gjettet', 'a guess')}</em>` : ''}</label>`}
    ${a.laert !== undefined ? `<span class="ko-seg" role="radiogroup" aria-label="${T('Plassering av', 'Placement of')} ${esc(a.navn)}">${[[1, T('Som før', 'As before')], [0, T('Etter taggene', 'By the tags')]].map(([v, t]) => `<button type="button" role="radio" data-nkagglaert="${esc(a.navn)}" data-v="${v}" aria-checked="${!!v === a.laert}">${t}</button>`).join('')}</span>` : a.raa ? `<span class="ko-seg" role="radiogroup" aria-label="${T('Punkter fra', 'Points from')} ${esc(a.navn)}">${[[0, T('De vanlige', 'The usual')], [1, T(`Alle ${a.av}`, `All ${a.av}`)]].map(([v, t]) => `<button type="button" role="radio" data-nkaggalle="${esc(a.navn)}" data-v="${v}" aria-checked="${!!v === a.alle}">${t}</button>`).join('')}</span>` : ''}</li>`).join('')}</ul>
    ${l.some(a => a.maskin && a.laert === undefined) ? `<p>${T('De vanlige på en varmepumpe eller en kjølemaskin er temperaturer, trykk, kapasitet, settpunkter, driftstimer og alarmen. Resten er innstillinger og feilene én for én.', 'The usual ones on a heat pump or a chiller are temperatures, pressures, capacity, setpoints, run hours and the alarm. The rest are settings and the faults one by one.')}</p>` : ''}${l.some(a => a.raa && !a.maskin && a.laert === undefined) ? `<p>${T('De vanlige er temperaturer, trykk, luftmengder, pådrag, settpunkter og alarmene for det et aggregat kan ha. Resten er innstillinger man sjelden ser på fra SD-anlegget.', 'The usual ones are temperatures, pressures, air flows, outputs, setpoints and the alarms for what a unit can have. The rest are settings that are seldom looked at from the station.')}</p>` : ''}${n ? `<div class="nk-aggfot"><button type="button" class="btn" data-nkaggok="1">${n === 1 ? T('Nummeret stemmer', 'The number is right') : T('Numrene stemmer', 'The numbers are right')}</button></div>` : ''}`;
}
function nkAggSett(navn, x) { BOG.valg.aggregat = Object.assign({}, BOG.valg.aggregat, {[navn]: Object.assign({}, (BOG.valg.aggregat || {})[navn], x)}); bogLagreValg(); }
/* What NABU has seen in stations before: which products, how many of each, and where. A station is dropped here, or the exports
   that already lie in the user's own folders are read in one go. */
function nkLaertHtml() {
  const l = NK.laert;
  if (!l) return `<p class="nk-tekst">${T('Henter det som er lært…', 'Fetching what has been learned…')}</p>`;
  const n = NK.laertFiler || 0;
  return `<div class="nk-laert"><label class="nk-bilde nk-slipp${NK.laerer ? ' jobber' : ''}" tabindex="0" role="button"><span><b>${NK.laerer ? esc(NK.laerer) : T('Slipp en .bog fra en stasjon', 'Drop a .bog from a station')}</b>
      <small>${NK.laerer ? T('en stor stasjon tar noen sekunder', 'a large station takes a few seconds') : T('hele BacnetNetwork, eller mappa for ett bygg', 'the whole BacnetNetwork, or the folder of one building')}</small></span><input type="file" accept=".bog" multiple hidden data-nklaerfil="1"></label>
    ${n && !NK.laerer ? `<div class="nk-valgrad"><span>${nkTelt(n, T('eksport ligger', 'export lies'), T('eksporter ligger', 'exports lie'))} ${T('i mappene dine fra før.', 'in your folders already.')}</span><button type="button" class="btn" data-nklaert="mappene">${T('Les dem', 'Read them')}</button></div>` : ''}
    ${l.produkter.length ? `<ul>${l.produkter.map(p => `<li><span><b>${esc(p.navn)}</b><small>${nkTelt(p.enheter, T('enhet', 'unit'), T('enheter', 'units'))}, ${esc(p.fra.slice(0, 3).join(', '))}${p.fra.length > 3 ? T(` og ${p.fra.length - 3} til`, ` and ${p.fra.length - 3} more`) : ''}</small></span>
      <button type="button" class="nk-glem" data-nklaert="glem" data-produkt="${esc(p.navn)}" aria-label="${T('Glem', 'Forget')} ${esc(p.navn)}">${T('Glem', 'Forget')}</button></li>`).join('')}</ul>${l.produkter.length > 2 ? `<button type="button" class="nk-glem nk-glemalt" data-nklaert="glem" data-produkt="">${T('Glem alt', 'Forget everything')}</button>` : ''}` : ''}
    <p class="nk-tekst">${T('Gjelder utstyr med fast automatikk, der objektnumrene er like hver gang. Undersentraler som programmeres per anlegg, er holdt utenfor. Alt blir liggende på denne maskinen.', 'For equipment with fixed controls, where the object numbers are the same every time. Controllers that are programmed per plant are left out. All of it stays on this machine.')}</p></div>`;
}
function nkLaertVis() {
  const w = document.querySelector('#bogInn [data-nk="laert"]'); if (!w) return;
  nkStatus(document.querySelector('#bogInn .bog-flate-klar'));
  if (NK.aapen === 'laert') settRolig(w.querySelector('.nk-inn > div'), nkLaertHtml());
}
async function nkLaertHent() {
  if (NK.laert || NK.laertHenter) return;
  NK.laertHenter = true;
  try { const d = await bogSpor('laert'); if (d.status === 'done') { NK.laert = d.laert; NK.laertFiler = d.filer; nkLaertVis(); } } finally { NK.laertHenter = false; }
}
async function nkLaertGjor(gjor, produkt) {
  if (NK.laerer) return;
  if (gjor === 'mappene') { NK.laerer = T('Leser stasjonene…', 'Reading the stations…'); nkLaertVis(); }
  if (gjor === 'glem' && NK.laert) { NK.laert = Object.assign({}, NK.laert, {produkter: NK.laert.produkter.filter(p => produkt && p.navn !== produkt)}); nkLaertVis(); }
  try {
    const d = await bogSpor('laert', {gjor, produkt});
    if (d.status !== 'done') { if (d.error !== 'laast') toast(d.error || '?', true); return; }
    NK.laert = d.laert;
    if (gjor === 'glem') toast(produkt ? T(`${produkt} er glemt`, `${produkt} is forgotten`) : T('Alt som var lært er glemt', 'Everything learned is forgotten'), false, {gjor: () => nkLaertGjor('angre')});
    if (d.laert.feil) toast(nkTelt(d.laert.feil, T('fil lot seg ikke lese', 'file could not be read'), T('filer lot seg ikke lese', 'files could not be read')));
  } finally { NK.laerer = ''; nkLaertVis(); }
  bogForhand(naboResultatVist(), true);
}
async function nkLaerFiler(filer) {
  if (NK.laerer) return;
  try {
    for (const f of filer.filter(f => /\.bog$/i.test(f.name))) {
      NK.laerer = T(`Leser ${f.name}…`, `Reading ${f.name}…`); nkLaertVis();
      const r = await fetch('/api/nabo/bog/laer', {method: 'POST', body: f, headers: {'Content-Type': 'application/octet-stream', 'X-Nabu': BOG.token || '', 'X-Navn': encodeURIComponent(f.name), 'X-Sprak': T('nb', 'en')}});
      const d = await r.json();
      if (d.error === 'laast') { bogStengSeg(); return; }
      if (d.status !== 'done') { toast(`${f.name}: ${d.error || '?'}`, true); continue; }
      NK.laert = d.laert;
      if (!d.laert.nye) toast(T(`Fant ikke noe å lære av i ${f.name}. Den har ikke utstyr med fast automatikk.`, `Found nothing to learn from in ${f.name}. It has no equipment with fixed controls.`));
    }
  } catch { toast(T('Fikk ikke lest fila.', 'Could not read the file.'), true); } finally { NK.laerer = ''; nkLaertVis(); }
  bogForhand(naboResultatVist(), true);
}
/* A Statsbygg plant: whose templates, the number of the property, and what the buildings are called. */
function nkStatsbyggHtml() {
  const v = BOG.valg.statsbygg || {}, l = (BOG.svar && BOG.svar.statsbygg && BOG.svar.statsbygg.bygg) || [], van = v.stil === 'vanlig';
  return `<div class="nk-valgrad"><span>${T('Bildene tegnes etter', 'The pages are drawn after')}</span><div class="nk-svar">
      <button type="button" data-nksb="" aria-pressed="${!van}">${T('Statsbyggs maler', 'Statsbygg\'s templates')}</button><button type="button" data-nksb="vanlig" aria-pressed="${van}">${T('De vanlige malene', 'The usual templates')}</button></div></div>
    ${van ? '' : `<div class="nk-felt nk-felt2"><label><span>${T('Eiendomsnummer', 'Property number')}</span><input class="field" data-nksbfelt="eiendomsnr" inputmode="numeric" value="${esc(v.eiendomsnr || '')}" spellcheck="false"></label></div>
    <div class="nk-felt nk-felt2">${l.map(b => `<label><span>${T('Bygg', 'Building')} ${esc(b)}</span><input class="field" data-nksbbygg="${esc(b)}" value="${esc((v.bygg || {})[b] || '')}" placeholder="${T('Navn på bygget', 'Name of the building')}" spellcheck="false"></label>`).join('')}</div>`}`;
}
function nkSbSett(k, v, bygg) {
  const s = Object.assign({}, BOG.valg.statsbygg);
  if (bygg) { s.bygg = Object.assign({}, s.bygg); if (v) s.bygg[bygg] = v; else delete s.bygg[bygg]; } else if (v) s[k] = v; else delete s[k];
  BOG.valg.statsbygg = s; bogLagreValg();
}
/* What one can see in the building: a unit is one with a page, for the rooms and the meters under its number are not units. */
const nkAntall = (a) => Object.assign({}, a && a.antall, {vent: Object.keys((BOG.svar && BOG.svar.bilder) || {}).filter(x => /^36\d\//.test(x)).length || (a && a.antall && a.antall.vent) || 0});
const nkTing = (a) => {
  const b = BOG.valg.bilder, n = nkAntall(a);
  return [['lagBog', T('Bog-fil', 'Bog file'), T('punktene i stasjonen', 'the points in the station'), BOG.valg.lagBog],
    BOG.svar && Object.keys((BOG.svar.rapport || {}).alarmklasser || {}).length && ['alarmklasser', T('Alarmklasser', 'Alarm classes'), Object.keys(BOG.svar.rapport.alarmklasser).map(PX.dek).join(', '), BOG.valg.alarmklasser !== false], ['bilder.hjem', T('Hjemside', 'Home page'), T('bygget og alle systemene', 'the building and all systems'), b.hjem],
    a && a.vent.length && ['bilder.ventilasjon', T('Ventilasjon', 'Ventilation'), nkTelt(n.vent, T('aggregat', 'unit'), T('aggregater', 'units')), b.ventilasjon],
    a && (a.varme.length || a.kjol.length || a.tappevann.length) && ['bilder.varme', T('Varme og kjøling', 'Heating and cooling'), nkTelt(n.varme + n.kjol + n.maskin + a.tappevann.length, T('system', 'system'), T('systemer', 'systems')), b.varme],
    a && a.rom && ['bilder.rom', T('Romtabell', 'Room table'), nkTelt(a.rom, T('rom', 'room'), T('rom', 'rooms')), b.rom], a && a.spjeld && ['bilder.spjeld', T('Spjeldliste', 'Damper list'), nkTelt(a.spjeld, T('spjeld', 'damper'), T('spjeld', 'dampers')), b.spjeld],
    a && n.resten && ['bilder.resten', T('Andre systemer', 'Other systems'), nkTelt(n.resten, T('tabell', 'table'), T('tabeller', 'tables')), b.resten],
    ['bilder.teknisk', T('Tekniske signaler', 'Technical signals'), T('det ingen bilder viser', 'what no page shows'), b.teknisk], ['bilder.topologi', T('Topologi', 'Topology'), nkTelt(a ? a.enheter : 0, T('enhet', 'device'), T('enheter', 'devices')), b.topologi]].filter(Boolean);
};
const nkInnholdTekst = (a) => { const l = nkTing(a), n = l.filter(x => x[3]).length; return n === l.length ? T('Alt', 'Everything') : T(`${n} av ${l.length}`, `${n} of ${l.length}`); };
function nkInnholdHtml(a) {
  const v = BOG.valg;
  return `<div class="nk-ting">${nkTing(a).map(([k, t, u, paa]) => `<label><input type="checkbox" class="bog-bryter" data-nkbog="${k}"${paa ? ' checked' : ''}><span><b>${t}</b><small>${u}</small></span></label>`).join('')}</div>
    ${a && a.varme.length && !(BOG.svar.statsbygg && BOG.svar.statsbygg.stil !== 'vanlig') ? `<div class="nk-valgrad"><span>${T('Varme, kjøling og tappevann', 'Heating, cooling and tap water')}</span><div class="nk-svar">
      <button type="button" data-nkenergi="spredt" aria-pressed="${v.energi !== 'samlet'}">${T('Ett bilde hver', 'A page each')}</button><button type="button" data-nkenergi="samlet" aria-pressed="${v.energi === 'samlet'}">${T('Én energisentral', 'One energy centre')}</button></div></div>` : ''}`;
}
function nkStasjonHtml() {
  const v = BOG.valg, f = BOG.fasit, a = BOG.svar && BOG.svar.anbefalt;
  const valg = (k, tekst, svar) => `<div class="nk-valgrad"><span>${tekst}</span><div class="nk-svar">${svar.map(([id, t]) => `<button type="button" data-nkvalg="${k}" data-verdi="${id}" aria-pressed="${(v[k] ?? svar[0][0]) === id}">${t}</button>`).join('')}</div></div>`;
  return `<div class="nk-felt nk-felt2"><label><span>${T('Nettverk', 'Network')}</span><input class="field" data-nkbog="nettverk" value="${esc(v.nettverk || '')}" spellcheck="false"></label>
    <label><span>${T('Mappe rundt enhetene', 'Folder around the devices')}</span><input class="field" data-nkbog="samlemappe" value="${esc(v.samlemappe || '')}" placeholder="${T('ingen', 'none')}" spellcheck="false"></label></div>
    ${a && a.prefiks && a.prefiksUten ? valg('prefiks', T(`${a.prefiksUten} tagger mangler stedskoden ${esc(a.prefiks)} foran.`, `${a.prefiksUten} tags lack the location ${esc(a.prefiks)} in front.`), [['auto', T('Sett den på', 'Add it')], ['', T('La dem stå', 'Leave them')]]) : ''}
    ${nkSpm(true).map(q => { const naa = (BOG.valg.svar || {})[q.id] || q.forslag; return `<div class="nk-valgrad"><span>${esc(T(q.tekst, q.tekstEn || q.tekst))} ${esc(T(q.hjelp || '', q.hjelpEn || q.hjelp || ''))}</span><div class="nk-svar">${q.valg.map(v => `<button type="button" data-sp="${esc(q.id)}" data-svar="${esc(v.v)}" aria-pressed="${v.v === naa}">${esc(T(v.t, v.en || v.t))}</button>`).join('')}</div></div>`; }).join('')}
    ${valg('punktvisninger', T('Bilder på hvert punkt: alarm og trend der punktet har det, eller alle fire på alle.', 'Pages on each point: alarm and trend where the point has them, or all four on every point.'), [['behov', T('Etter behov', 'Where needed')], ['alle', T('Alle fire', 'All four')]])}
    <div class="nk-valgrad"><span>${f ? fasitTekst() : T('Finnes anlegget i en stasjon fra før? Med en .bog derfra legges alt nøyaktig der stasjonen har det.', 'Is the plant in a station already? With a .bog from it everything goes exactly where the station has it.')}</span>
      ${f ? `<button class="btn" type="button" data-bogfasittom="1">${T('Fjern', 'Remove')}</button>` : `<label class="btn" tabindex="0" role="button">${T('Velg .bog', 'Choose .bog')}<input type="file" accept=".bog" hidden data-bogfasit="1"></label>`}</div>`;
}

/* ------------------------------------------------------------ drawing it */
/* Rows come and go as NABU learns more of the plant. What was there glides to its new place, and what is new comes up after it. */
const nkSteder = (el) => { const m = new Map(); if (!bevegelseAv() && el.checkVisibility()) for (const r of el.querySelectorAll('.nk-rad,.nk-fot')) m.set(r.dataset.nk || 'fot', r.getBoundingClientRect().top); return m; };
function nkFlytt(el, foer) {
  if (!foer.size) return;
  const naa = [...el.querySelectorAll('.nk-rad,.nk-fot')].map((r) => [r, foer.get(r.dataset.nk || 'fot'), r.getBoundingClientRect().top]);          // all of it is measured before any of it moves
  for (const [r, a, b] of naa) {
    if (a === undefined) r.animate([{opacity: 0, transform: 'translateY(-8px)'}, {opacity: 1, transform: 'none'}], {duration: 260, delay: 160, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards'});
    else if (Math.abs(a - b) > 1) r.animate([{transform: `translateY(${a - b}px)`}, {transform: 'none'}], {duration: 340, easing: 'cubic-bezier(.22,1,.36,1)'});
  }
}
function nkTegn(uansett) {
  const el = document.querySelector('#bogInn .bog-flate-klar'); if (!el) return;
  const fokus = document.activeElement;
  if (!uansett && fokus && el.contains(fokus) && fokus.tagName === 'INPUT' && fokus.type === 'text') { nkStatus(el); return; }      // never redraw under a hand that types
  const d = BOG.svar, a = d && d.anbefalt, rader = nkRader(), ma = rader.filter(r => r.ma);
  if (NK.aapen === null && d) NK.aapen = ma.length ? ma[0].id : '';
  const n = nkAntall(a), deler = a ? [n.vent && nkTelt(n.vent, T('ventilasjonsaggregat', 'ventilation unit'), T('ventilasjonsaggregater', 'ventilation units')), n.varme && nkTelt(n.varme, T('varmesystem', 'heating system'), T('varmesystemer', 'heating systems')),
    n.kjol && nkTelt(n.kjol, T('kjølesystem', 'cooling system'), T('kjølesystemer', 'cooling systems')), n.maskin && nkTelt(n.maskin, T('varmepumpe eller kjølemaskin', 'heat pump or chiller'), T('varmepumper og kjølemaskiner', 'heat pumps and chillers')), a.rom && nkTelt(a.rom, T('rom', 'room'), T('rom', 'rooms'))].filter(Boolean) : [];
  const html = `<div class="nk"><header class="nk-topp"><h1>${esc(BOG.valg.bygg || BOG.anleggVist || T('Anlegget', 'The plant'))}</h1>
      <p>${d ? esc(deler.length > 1 ? deler.slice(0, -1).join(', ') + T(' og ', ' and ') + deler[deler.length - 1] : deler[0] || '') : T('Leser anlegget og legger opp bildene…', 'Reading the plant and laying out the pages…')}</p></header>
    <div class="nk-rader">${rader.map(r => `<section class="nk-rad${NK.aapen === r.id && r.inn ? ' oppe' : ''}${r.ma ? ' ma' : ''}" data-nk="${r.id}" data-nokkel="nk-${r.id}"><button type="button" class="nk-hode" ${r.gaa ? `data-nkgaa="${r.gaa}"` : `aria-expanded="${NK.aapen === r.id}"`}>
      <span><b>${r.tittel}</b><small>${r.tekst}</small></span><em>${esc(r.status)}</em><i aria-hidden="true"></i></button>
      ${r.inn ? `<div class="nk-inn"><div>${NK.aapen === r.id ? r.inn() : ''}</div></div>` : ''}</section>`).join('')}</div>
    <footer class="nk-fot"><p>${!d ? '' : ma.length ? T('Bildene er laget med forslagene. Svar på det som mangler, så blir de riktige.', 'The pages are made with the suggestions. Answer what is missing, and they come out right.') : T('Alt er på plass.', 'Everything is in place.')}</p>
      <button type="button" class="btn primary" data-nkgaa="bilder"${d ? '' : ' disabled'}>${T('Se bildene', 'See the pages')}</button></footer></div>`;
  const foer = nkSteder(el); settRolig(el, html); nkStatus(el); nkFlytt(el, foer);
  if (NK.aapen === 'mer' && $('bogValg')) { bogKoblSkjema($('bogValg')); bogTegnValg(); }
  nkLaertHent();
}
function nkStatus(el) {
  for (const r of nkRader()) { const s = el.querySelector(`[data-nk="${r.id}"] > .nk-hode em`); if (s && s.textContent !== r.status) s.textContent = r.status; }
  for (const x of el.querySelectorAll('input[data-nkagg]')) { const a = x !== document.activeElement && (BOG.svar && BOG.svar.aggregat || []).find(q => q.navn === x.dataset.nkagg); if (a && x.value !== a.system) x.value = a.system; }
}
function nkAapne(id) {
  const el = document.querySelector('#bogInn .bog-flate-klar'); if (!el) return;
  const forr = NK.aapen; NK.aapen = NK.aapen === id ? '' : id;
  const r = nkRader().find(x => x.id === NK.aapen), ny = el.querySelector(`[data-nk="${id}"]`), gml = forr && forr !== id && el.querySelector(`[data-nk="${forr}"]`);
  if (NK.aapen && r && ny) {
    ny.querySelector('.nk-inn > div').innerHTML = r.inn();
    if (id === 'mer') { bogKoblSkjema($('bogValg')); bogTegnValg(); }
    void ny.offsetHeight; ny.classList.add('oppe');
    // What opens below the edge is brought up, and a row taller than the page is shown from its top.
    setTimeout(() => { if (NK.aapen !== id || !ny.isConnected) return; const rull = ny.closest('.bog-flate-klar'), a = ny.getBoundingClientRect(), b = rull && rull.getBoundingClientRect(); if (b && (a.bottom > b.bottom || a.top < b.top)) ny.scrollIntoView({block: a.height > b.height ? 'start' : 'nearest', behavior: bevegelseAv() ? 'auto' : 'smooth'}); }, bevegelseAv() ? 0 : 330);
  } else if (ny) ny.classList.remove('oppe');
  if (gml) {
    gml.classList.remove('oppe'); gml.querySelector('.nk-hode').setAttribute('aria-expanded', 'false');
    setTimeout(() => { if (!gml.classList.contains('oppe')) gml.querySelector('.nk-inn > div').innerHTML = ''; }, bevegelseAv() ? 0 : 320);
  }
  if (ny) ny.querySelector('.nk-hode').setAttribute('aria-expanded', String(!!NK.aapen));
}
function bogGaaTil(fane) {
  if (BOG.fane === fane) return;
  if (BOG.fane === 'plan' && typeof planEndret === 'function' && planEndret()) bogForhand(naboResultatVist(), true);
  BOG.fane = fane; bogTegnHoyre();
  const fl = document.querySelector('#bogInn .bog-flate.vis');
  if (fl && !bevegelseAv()) fl.animate([{opacity: 0, transform: 'translateY(10px)'}, {opacity: 1, transform: 'none'}], {duration: 260, easing: 'cubic-bezier(.2,.7,.2,1)'});
}

/* The picture of the building, no larger than the page shows it, so it can be kept with the other choices. */
async function nkBilde(fil) {
  if (!fil || !/^image\//.test(fil.type)) { toast(T('Velg et bilde (PNG eller JPG).', 'Choose a picture (PNG or JPG).'), true); return; }
  try {
    const b = await createImageBitmap(fil), s = Math.min(1, 1060 / b.width, 600 / b.height), c = document.createElement('canvas');
    c.width = Math.round(b.width * s); c.height = Math.round(b.height * s); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
    BOG.valg.byggbilde = c.toDataURL('image/jpeg', .86); BOG.valg.byggmaal = [c.width, c.height];
    bogLagreValg(); nkTegn(true); bogForhand(naboResultatVist(), true);
  } catch { toast(T('Fikk ikke lest bildet.', 'Could not read the picture.'), true); }
}
function nkKobl(el) {
  el.addEventListener('click', (e) => {
    const k = e.target.closest('button'); if (!k) return;
    if (k.dataset.nkgaa) { bogGaaTil(k.dataset.nkgaa); return; }
    if (koKlikk(k)) return;
    if (k.dataset.laasbytt !== undefined) { laasBytt(k.closest('.nk-inn')); return; }
    if (k.classList.contains('nk-hode')) { nkAapne(k.closest('.nk-rad').dataset.nk); return; }
    if (k.dataset.svar !== undefined) { k.parentNode.querySelectorAll('button').forEach(x => { x.setAttribute('aria-pressed', String(x === k)); x.classList.remove('forslag'); }); nnSvar(k.dataset.sp, k.dataset.svar); return; }
    if (k.dataset.nkenergi) { k.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === k))); bogSett('energi', k.dataset.nkenergi); bogForhand(naboResultatVist(), true); return; }
    if (k.dataset.nkaggok) { for (const a of BOG.svar.aggregat) if (a.gjettet) nkAggSett(a.navn, {system: a.system}); bogForhand(naboResultatVist(), true); return; }
    if (k.dataset.nkagglaert !== undefined) { nkAggSett(k.dataset.nkagglaert, {laert: k.dataset.v === '1'}); k.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', String(x === k))); bogForhand(naboResultatVist(), true); return; }
    if (k.dataset.nktfm) { const e2 = nkEngelsk(); if (e2) { tfmGi(e2); bogForhand(naboResultatVist(), true); setTimeout(() => nkTegn(true), 0); } return; }
    if (k.dataset.nklaert) { nkLaertGjor(k.dataset.nklaert, k.dataset.produkt || ''); return; }
    if (k.dataset.nkaggalle !== undefined) { nkAggSett(k.dataset.nkaggalle, {alle: k.dataset.v === '1'}); k.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', String(x === k))); bogForhand(naboResultatVist(), true); return; }
    if (k.dataset.nksb !== undefined) { nkSbSett('stil', k.dataset.nksb); k.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === k))); bogForhand(naboResultatVist(), true); return; }
    if (k.dataset.nkvalg) { k.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === k))); bogSett(k.dataset.nkvalg, k.dataset.verdi); bogForhand(naboResultatVist(), true); return; }
    if (k.dataset.nkbildebort) { delete BOG.valg.byggbilde; delete BOG.valg.byggmaal; bogLagreValg(); nkTegn(); bogForhand(naboResultatVist(), true); }
  });
  el.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.nklaerfil) { nkLaerFiler([...t.files]); t.value = ''; return; }
    if (t.dataset.nkbilde) { nkBilde(t.files[0]); t.value = ''; return; }
    if (t.dataset.nkagg) {                       // left empty: NABU's own number again. What is no number goes back to what stands
      const a = (BOG.svar && BOG.svar.aggregat || []).find(x => x.navn === t.dataset.nkagg);
      if (!t.value.trim()) { nkAggSett(t.dataset.nkagg, {system: ''}); bogForhand(naboResultatVist(), true); } else if (t.hasAttribute('aria-invalid') && a) t.value = a.system;
      t.removeAttribute('aria-invalid'); setTimeout(nkTegn, 0); return;
    }
    if (t.dataset.nkbog && t.type === 'checkbox') { bogSett(t.dataset.nkbog, t.checked); bogForhand(naboResultatVist(), true); nkStatus(el); }
  });
  el.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.nkagg) {
      const m = t.value.trim().match(/^(3[1-7]\d)\D?(\d{2,3})(?:\W+([A-ZÆØÅ]{2}\d{2,4}))?$/i); t.toggleAttribute('aria-invalid', !m && !!t.value.trim());
      if (m) { nkAggSett(t.dataset.nkagg, {system: [m[1], m[2], m[3] && m[3].toUpperCase()].filter(Boolean).join('.')}); bogForhand(naboResultatVist()); }
      return;
    }
    if (t.dataset.nksbfelt || t.dataset.nksbbygg) { nkSbSett(t.dataset.nksbfelt, t.value.trim(), t.dataset.nksbbygg); bogForhand(naboResultatVist()); return; }
    if (!t.dataset.nkbog || t.type === 'checkbox') return;
    bogSett(t.dataset.nkbog, t.value); bogForhand(naboResultatVist());
    if (t.dataset.nkbog === 'bygg') el.querySelector('.nk-topp h1').textContent = t.value || BOG.anleggVist || '';
  });
  for (const n of ['dragover', 'dragleave', 'drop']) el.addEventListener(n, (e) => {
    const m = e.target.closest?.('.nk-bilde'); if (!m) return;
    e.preventDefault(); m.classList.toggle('over', n === 'dragover');
    if (n === 'drop') { if (m.classList.contains('nk-slipp')) nkLaerFiler([...e.dataTransfer.files]); else nkBilde(e.dataTransfer.files[0]); }
  });
}

/* ------------------------------------------------------------ making all of it, or one page */
function bogLagMeny() {
  const gml = document.getElementById('bogLagmeny'); if (gml) { gml.remove(); return; }
  const side = BOG.fane === 'bilder' && typeof NN !== 'undefined' && NN.side && BOG.svar && BOG.svar.bilder[NN.side] ? NN.side : '';
  const n = side ? nnSideNavn(side) : null, m = document.createElement('div');
  m.id = 'bogLagmeny'; m.className = 'bog-lagmeny'; m.setAttribute('role', 'menu');           // NABO has a menu of the same kind on its own page
  const rad = (k, t, u) => `<button type="button" role="menuitem" data-lag="${k}"><b>${t}</b><small>${u}</small></button>`;
  m.innerHTML = rad('alt', T('Alt', 'Everything'), T('bog-fila og alle bildene', 'the bog file and all pages'))
    + (side ? rad('side', T(`Bare «${esc(n[0])}»`, `Only “${esc(n[0])}”`), T('bildet, filene det bruker og punktene det viser', 'the page, the files it uses and the points it shows'))
      + rad('sidepx', T(`Bare «${esc(n[0])}», uten punkter`, `Only “${esc(n[0])}”, no points`), T('når punktene er i stasjonen fra før', 'when the points are in the station already')) : '')
    + rad('bilder', T('Bare bildene', 'Only the pages'), T('ingen bog-fil', 'no bog file')) + rad('bog', T('Bare bog-fila', 'Only the bog file'), T('ingen bilder', 'no pages'));
  $('naboBogLag').parentNode.appendChild(m);
  const bort = (e) => { if (!m.contains(e.target) && !e.target.closest?.('#bogLagMer')) { m.remove(); document.removeEventListener('pointerdown', bort, true); } };
  document.addEventListener('pointerdown', bort, true);
  m.addEventListener('keydown', (e) => {
    const l = [...m.children], i = l.indexOf(document.activeElement);
    if (e.key === 'Escape') { m.remove(); $('bogLagMer')?.focus(); e.stopPropagation(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); l[(i + 1) % l.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); l[(i + l.length - 1) % l.length].focus(); }
  });
  m.addEventListener('click', (e) => {
    const k = e.target.closest('[data-lag]'); if (!k) return; m.remove();
    bogLag({side: {bare: {sider: [side], bog: true}}, sidepx: {bare: {sider: [side], bog: false}}, bilder: {lagBog: false}, bog: {bareBog: true}}[k.dataset.lag] || {});
  });
  m.querySelector('button').focus();
}
