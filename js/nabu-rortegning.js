/* NABU: the pipe drawing as an answer to who hangs on whom. The person gives the PDF the designer drew, and NABU reads the
   words and the numbers on it. What it finds is laid beside what NABU worked out from the points, one line each with the
   reason, and nothing is moved before the person says so. All of it can be undone in one go. */
'use strict';

const RT = {svar: null, laster: false, feil: '', av: new Set()};

const rtSystem = (nr) => { const l = (byStyring().koblinger || []).filter(k => k.nr === nr && !k.tapp); return l.length === 1 ? l[0] : null; };      // a number that stands twice says nothing certain
/* A circuit that is drawn inside another system, with the system and where in the row it stands. */
const rtKurs = (nr) => { const s = byStyring().koblinger || [], l = s.flatMap(n => n.kurser.map((q, i) => [n, q, i])).filter(([, q]) => q.nr === nr); return l.length === 1 && !s.some(n => n.nr === nr) ? l[0] : null; };
const rtSett = (id, x) => { BOG.valg.sys = Object.assign({}, BOG.valg.sys, {[id]: Object.assign({}, (BOG.valg.sys || {})[id], x)}); };

/* [{id, hva, naa, hvorfor, gjor, av}] of what the drawing says differently from the page as it is. */
function rtForslag() {
  const ut = [], s = RT.svar; if (!s) return ut;
  const inni = new Map();
  for (const k of s.kurser) {
    const n = rtSystem(k.sys), i = !n && rtKurs(k.sys);
    if (i) {
      const [eier, q, plass] = i, navn = nnSys(q.id).navn || q.navn; if (k.rekke) inni.set(eier, [...(inni.get(eier) || []), [k.rekke, plass, q]]);
      if (k.navn && k.navn.toLowerCase() !== String(navn || '').toLowerCase()) ut.push({id: `navn:${k.sys}`, hva: T(`${k.sys} heter ${k.navn}`, `${k.sys} is called ${k.navn}`), hvorfor: navn && navn !== k.sys ? T(`Nå: ${navn}`, `Now: ${navn}`) : T('Har ikke navn nå', 'Has no name now'), gjor: () => rtSett(q.id, {navn: k.navn})});
    }
    if (!n) continue;
    const navn = n.kurser.length && byEn(n) ? (nnSys(n.kurser[0].id).navn || n.navn) : n.navn;
    if (k.navn && k.navn.toLowerCase() !== String(navn || '').toLowerCase()) ut.push({
      id: `navn:${k.sys}`, hva: T(`${k.sys} heter ${k.navn}`, `${k.sys} is called ${k.navn}`), hvorfor: navn && navn !== k.sys ? T(`Nå: ${navn}`, `Now: ${navn}`) : T('Har ikke navn nå', 'Has no name now'),
      gjor: () => { if (byEn(n)) BOG.valg.sys = Object.assign({}, BOG.valg.sys, {[n.kurser[0].id]: Object.assign({}, (BOG.valg.sys || {})[n.kurser[0].id], {navn: k.navn})}); else bySett(n.id, {navn: k.navn}, false); }});
    const mor = k.mor && rtSystem(k.mor);
    if (mor && n.mor !== mor.id && n.kan.includes(mor.id)) ut.push({
      id: `mor:${k.sys}`, hva: T(`${k.sys} henger på ${k.mor}`, `${k.sys} hangs on ${k.mor}`), hvorfor: `${k.hvorfor}. ${T(`Nå: ${n.mor ? byNavn(n.mor) : 'egen krets'}`, `Now: ${n.mor ? byNavn(n.mor) : 'a circuit of its own'}`)}`, gjor: () => byHeng(n.id, mor.id)});
  }
  // the circuits inside a system change places among themselves, and the others stay where they are
  for (const [eier, l] of inni) {
    const plasser = l.map(x => x[1]).sort((a, b) => a - b), ny = [...l].sort((a, b) => a[0] - b[0]); if (l.length < 2 || ny.every((x, i) => x[1] === plasser[i])) continue;
    const hele = [...eier.kurser]; plasser.forEach((p, i) => { hele[p] = ny[i][2]; });
    ut.push({id: `rekke:${eier.id}/`, hva: T(`Rekkefølge: ${ny.map(x => x[2].nr).join(', ')}`, `Order: ${ny.map(x => x[2].nr).join(', ')}`), hvorfor: T(`Nå: ${plasser.map(p => eier.kurser[p].nr).join(', ')}`, `Now: ${plasser.map(p => eier.kurser[p].nr).join(', ')}`), gjor: () => hele.forEach((q, i) => rtSett(q.id, {rekke: i + 1}))});
  }
  // the order counts among those that hang on the same line
  const barn = {}; for (const k of s.kurser) { const n = k.rekke && rtSystem(k.sys); if (n && n.mor) (barn[n.mor] = barn[n.mor] || []).push([k.rekke, n]); }
  for (const [mor, l] of Object.entries(barn)) {
    if (l.length < 2) continue;
    const ny = l.sort((a, b) => a[0] - b[0]).map(x => x[1]), naa = [...ny].sort((a, b) => a.plass - b.plass);
    if (ny.every((n, i) => n === naa[i])) continue;
    ut.push({id: `rekke:${mor}`, hva: T(`Rekkefølge: ${ny.map(n => n.nr).join(', ')}`, `Order: ${ny.map(n => n.nr).join(', ')}`), hvorfor: T(`Nå: ${naa.map(n => n.nr).join(', ')}`, `Now: ${naa.map(n => n.nr).join(', ')}`), gjor: () => ny.forEach((n, i) => bySett(n.id, {rekke: i + 1}, false))});
  }
  const tatt = new Set((BOG.valg.egne || []).map(e => e.nr));
  for (const k of s.bare || []) if (!tatt.has(k.sys) && (k.navn || k.mor)) ut.push({
    id: `ny:${k.sys}`, av: true, hva: T(`Ta med ${k.sys}${k.navn ? ' ' + k.navn : ''}`, `Take in ${k.sys}${k.navn ? ' ' + k.navn : ''}`), hvorfor: T('Står på tegningen, men har ingen signaler', 'Stands on the drawing, but has no signals'),
    gjor: () => { const id = 'egen:' + nnNyId(), mor = k.mor && rtSystem(k.mor); BOG.valg.egne = [...(BOG.valg.egne || []), {id, slag: 'system', node: '', nr: k.sys, navn: k.navn || '', typ: k.sys.slice(0, 3), deler: {}}]; if (mor) byHeng(id, mor.id); bySett(id, {rekke: 900}, false); }});
  return ut;
}
const rtPaa = (f) => f.av ? RT.av.has(f.id) : !RT.av.has(f.id);           // the set holds what is turned the other way from how it starts

/* ------------------------------------------------------------ the piece of the panel */
function rtHtml() {
  const velg = (t) => `<label class="rt-velg">${t}<input type="file" accept="application/pdf,.pdf" multiple data-rtfil="1"></label>`;
  if (RT.laster) return `<section class="rt"><h4>${T('Rørtegning', 'Pipe drawing')}</h4><p class="nn-tips" role="status">${T('Leser tegningen', 'Reading the drawing')}</p></section>`;
  if (!RT.svar) return `<section class="rt"><h4>${T('Rørtegning', 'Pipe drawing')}</h4><p class="nn-tips">${T('Har du flytskjemaet som PDF, leser NABU navn, rekkefølge og hva som henger på hva. Du får se forslagene først.', 'If you have the flow diagram as a PDF, NABU reads names, order and what hangs on what. You see the suggestions first.')}</p>${RT.feil ? `<p class="rt-feil" role="alert">${esc(RT.feil)}</p>` : ''}${velg(T('Velg PDF', 'Choose a PDF'))}</section>`;
  const f = rtForslag(), s = RT.svar, n = f.filter(rtPaa).length;
  const liste = (l, t) => l.length ? `<details><summary>${t} <span>${l.length}</span></summary><ul>${l.slice(0, 200).map(x => `<li><b>${esc(x.sys.includes('/') ? x.komp : `${x.sys}-${x.komp}`)}</b>${x.navn ? ` ${esc(x.navn)}` : ''}</li>`).join('')}</ul></details>` : '';
  return `<section class="rt"><h4>${T('Fra tegningen', 'From the drawing')}</h4><p class="nn-tips">${esc(s.tegninger.map(t => t.fil).filter((x, i, a) => a.indexOf(x) === i).join(', '))}</p>
    ${s.feil.map(x => `<p class="rt-feil">${esc(x.fil)}: ${esc(rtFeil(x.hvorfor))}</p>`).join('')}
    ${f.length ? `<ul class="rt-liste">${f.map(x => `<li><label><input type="checkbox" data-rtvalg="${esc(x.id)}"${rtPaa(x) ? ' checked' : ''}><span><b>${esc(x.hva)}</b><small>${esc(x.hvorfor)}</small></span></label></li>`).join('')}</ul>
      <div class="nn-knapper"><button type="button" class="rt-bruk" data-rtbruk="1"${n ? '' : ' disabled'}>${n === 1 ? T('Bruk forslaget', 'Use the suggestion') : T(`Bruk ${n} forslag`, `Use ${n} suggestions`)}</button><button type="button" data-rtlukk="1">${T('Lukk', 'Close')}</button></div>`
    : `<p>${s.kurser.length ? T('Tegningen og bildet sier det samme.', 'The drawing and the page say the same.') : T('Fant ingen av systemene i lista på tegningen.', 'Found none of the systems in the list on the drawing.')}</p><div class="nn-knapper"><button type="button" data-rtlukk="1">${T('Lukk', 'Close')}</button></div>`}
    ${liste(s.mangler, T('På tegningen, uten signal i lista', 'On the drawing, with no signal in the list'))}${liste(s.ekstra, T('I lista, ikke på tegningen', 'In the list, not on the drawing'))}</section>`;
}
const rtFeil = (h) => h === 'bilde' ? T('Tegningen er et bilde uten lesbar tekst. Be om den rett fra tegneprogrammet.', 'The drawing is a picture with no text to read. Ask for one straight from the drawing program.')
  : h === 'kryptert' ? T('PDF-en er låst med passord.', 'The PDF is locked with a password.') : h === 'laast' ? T('PDF-en er låst mot at teksten tas ut.', 'The PDF is locked against taking the text out.') : h === 'pdf' ? T('Det er ikke en PDF.', 'That is not a PDF.') : T('Kunne ikke leses.', 'Could not be read.');

/* ------------------------------------------------------------ what the person does */
async function rtLes(filer) {
  const l = [...filer].filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf').slice(0, 20); if (!l.length) { RT.feil = rtFeil('pdf'); nnInsp(); return; }
  if (l.reduce((s, f) => s + f.size, 0) > 60e6) { RT.feil = T('For mye på en gang. Ta tegningene for varme og kjøling først.', 'Too much at once. Take the drawings for heating and cooling first.'); nnInsp(); return; }
  RT.laster = true; RT.feil = ''; RT.svar = null; RT.av.clear(); nnInsp();
  try {
    const ut = [];
    for (const f of l) { const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); ut.push({navn: f.name, data: btoa(s)}); }
    const skift = BOG.skift, d = await bogSpor('rortegning', Object.assign(bogSpec(naboResultatVist()), {filer: ut}));
    if (d.error === 'laast') { RT.laster = false; return; }
    if (BOG.skift !== skift) { RT.laster = false; toast(T('Et annet anlegg ble åpnet imens. Velg tegningen på nytt.', 'Another plant was opened meanwhile. Choose the drawing again.'), true); nnInsp(); return; }
    if (d.status !== 'done') RT.feil = rtFeil('');
    else if (!d.tegninger.length) RT.feil = d.feil.length ? rtFeil(d.feil[0].hvorfor) : rtFeil('');
    else RT.svar = d;
  } catch (e) { RT.feil = rtFeil(''); }
  RT.laster = false; nnInsp();
}
function rtKlikk(k) {
  if (k.dataset.rtbruk) {
    const f = rtForslag().filter(rtPaa); if (!f.length) return true;
    byHusk(); f.forEach(x => x.gjor()); RT.av.clear(); byLagre(); nnInsp(); return true;
  }
  if (k.dataset.rtlukk) { RT.svar = null; RT.feil = ''; RT.av.clear(); nnInsp(); return true; }
  return false;
}
function rtEndre(t) {
  if (t.dataset.rtfil) { const f = [...t.files]; t.value = ''; if (f.length) rtLes(f); return true; }
  if (t.dataset.rtvalg) { const id = t.dataset.rtvalg; if (RT.av.has(id)) RT.av.delete(id); else RT.av.add(id); t.blur(); nnInsp(); const i = NN.el.querySelector(`.nn-insp [data-rtvalg="${CSS.escape(id)}"]`); if (i) i.focus(); return true; }
  return false;
}
