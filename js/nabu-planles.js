/* NABU: which of the words on a drawing are the rooms of this plant. Words with their places go in, and where each room is comes
   out. The plant writes 04_12_til_13, A214A or SB0318, and the architect 04.12, A-214 or 318, so the two are compared the way one
   reads them: as they stand, then without the noughts, then without the letter one of them left out. A number that is an area, a
   scale or a door is not a room, and is told from one by standing in another size of letters than the rooms do. */
'use strict';

const planNorm = (s) => String(s).toUpperCase().replace(/[^A-Z0-9ÆØÅ]/g, '');
const planUten0 = (s) => s.replace(/(^|[^0-9])0+(?=\d)/g, '$1');
const planUtenBok = (s) => s.replace(/^[A-ZÆØÅ]+/, '');

/* The number in a room's name, and what the rest of it says: the second of two, on the right, up to 13. */
function planKode(kode) {
  const d = String(kode).split(/[_ ]+/); let i = 0;
  while (i < d.length && /\d/.test(d[i]) && !/x{2}/i.test(d[i])) i++;
  const n = d.slice(0, i), ut = {e: '', til: '', nr: 0, side: ''}; let rest = d.slice(i);
  if (!n.length) return ut;
  if (n.length > 1 && /^\d$/.test(n[n.length - 1]) && n[0].replace(/\D/g, '').length >= 3) ut.nr = Number(n.pop());
  if (/^(til|og|-)$/i.test(rest[0] || '') && /\d/.test(rest[1] || '')) { ut.til = planNorm([...n.slice(0, -1), rest[1]].join('')); rest = rest.slice(2); }
  const s = rest.map(x => x.toLowerCase()).find(x => /^(høyre|venstre|midt|nord|sør|øst|vest|right|left|middle)$/.test(x));
  ut.side = {høyre: 'h', right: 'h', øst: 'h', venstre: 'v', left: 'v', vest: 'v', nord: 'o', sør: 'u', midt: 'm', middle: 'm'}[s] || '';
  ut.e = planNorm(n.join('')); return ut;
}
/* The words of one text that can be a number: «204 KONTOR 12,3 m²» has one. */
function planTall(s, bilde) {
  const l = s.replace(/\d+(?:[.,]\d+)?\s*(?:m[²2³3]|kvm|mm|cm|l\/s|°C|kW|W|stk)(?![a-zæøå0-9])/gi, ' ').replace(/\d+\s*:\s*\d+/g, ' ').split(/[\s()[\]]+/).filter(Boolean), ut = [];
  // in a picture one number can come in two pieces, and with a stroke of the wall behind it: «1 F8-06», «5D7-23s»
  const hel = bilde && l.length > 1 && l.length < 4 && planNorm(s).length < 9 && l.every(t => (/\d/.test(t) || t.length < 3) && !/^\d+[.,]\d$/.test(t)) ? planNorm(s) : ''; if (/\d\d/.test(hel)) ut.push({e: hel, rest: ''});
  l.forEach((t, i) => {
    if (!(/\d/.test(t) || (bilde && /^[A-ZÆØÅ]{0,2}[OIlQDSBZG]{2,5}$/.test(t))) || /,/.test(t) || /^\d+\.\d$/.test(t) || planNorm(t).length > 12) return;
    const foran = i && /^[A-ZÆØÅ]{1,3}$/.test(l[i - 1]) && /^\d/.test(t) ? l[i - 1] : '', rest = l.filter((x, j) => j !== i && !/\d/.test(x) && !(foran && j === i - 1)).join(' ');
    ut.push({e: planNorm(t), rest}); if (bilde && /\d[a-z]$/.test(t)) ut.push({e: planNorm(t.slice(0, -1)), rest}); if (foran) ut.push({e: planNorm(foran + t), rest});
  });
  return ut.filter((x, i) => ut.findIndex(o => o.e === x.e) === i);
}
const PLAN_STORE = /^(WC|HC|HCWC|HWC|BK|VVS|EL|IKT|KJ|TV|AV|U|K|SD|IT|UPS|NØD|VF|DU|BØ)$/;
function planNavnOrd(s) {
  const t = String(s).replace(/[-–\s.,/]+$/, '').trim(); if (t.replace(/[^A-Za-zÆØÅæøå]/g, '').length < 2) return '';
  const l = t === t.toUpperCase() ? t.split(' ').map(x => PLAN_STORE.test(x.replace(/[^A-ZÆØÅ]/g, '')) ? x : x.toLowerCase()).join(' ') : t;
  return l[0].toUpperCase() + l.slice(1);
}

/* What a sign on a drawing is taken for when a picture of it is read: 5G7-14 comes out as 507-14, 1F8-02 as IF8CQ. An I for a 1 loses nothing, but a
   letter that became a number does: 507 can be both 5D7 and 5G7. [signs read as another, letters lost that way], or null where it can not be. */
const PLAN_LIK = {0: 'OQDCU', 1: 'IL', 2: 'ZQ', 5: 'S', 6: 'GB', 8: 'B', A: '4', B: '8', D: '0OQ', G: '60O', I: '1L', L: '1I', O: '0QDC', Q: '0O', S: '5', Z: '2'};
function planLesesSom(kode, lest) {
  if (kode.length !== lest.length || kode.length < 2) return null;
  let n = 0, tapt = 0;
  for (let i = 0; i < kode.length; i++) if (kode[i] !== lest[i]) { if (!(PLAN_LIK[kode[i]] || '').includes(lest[i])) return null; n++; if (/[ABDGOQSZ]/.test(kode[i])) tapt++; }
  return [n, tapt];
}
/* The numbers that were not read as they stand. Where a letter is lost the rooms round it say which it is: 507-14 stands among 5G7-12 and 5G7-13. It
   is also sure when the other one it could be is found elsewhere. What nobody near says anything about is a guess, and what they speak against is not said. */
function planLigner(mine, funnet, tall, naert) {
  const opptatt = new Set([...funnet.values()].flatMap(q => q.l)), koder = new Map(), kan = new Map(), fast = [], del = (e) => e.slice(0, -2), nr = (e) => Number(e.slice(-2)) || 0;
  for (const q of mine) { const x = funnet.get(q.r.id); if (x) { if (x.l.length === 1) fast.push([x.l[0], q.k.e]); } else koder.set(q.k.e, [...(koder.get(q.k.e) || []), q.r.id]); }
  const satt = new Set(mine.map(q => q.k.e).filter(e => !koder.has(e)));
  for (const t of tall) if (!opptatt.has(t)) for (const e of new Set(mine.map(q => q.k.e))) { const n = planLesesSom(e, t.e) || planLesesSom(planUten0(e), t.e); if (n) kan.set(t, [...(kan.get(t) || []), [e, ...n]]); }
  // how much the six nearest speak for a room: the same part of the house counts, and the next number counts once more
  const stotte = (t, e) => { const n = fast.filter(([o]) => o !== t).map(([o, f]) => [Math.hypot(o.x - t.x, o.y - t.y), f]).filter(([a]) => a < naert).sort((a, b) => a[0] - b[0]).slice(0, 6); return [n.reduce((s, [, f]) => s + (del(f) === del(e) ? (Math.abs(nr(f) - nr(e)) < 3 ? 2 : 1) : 0), 0), n.length]; };
  const ta = (t, e, tvil) => { for (const id of koder.get(e)) funnet.set(id, {l: [t], halv: 0, svak: true, tvil}); koder.delete(e); satt.add(e); kan.delete(t); if (!tvil) fast.push([t, e]); };
  const igjen = () => [...kan].map(([t, l]) => [t, l.filter(([e]) => koder.has(e)), l.length]).filter(([, l]) => l.length);
  const alene = (l) => { const en = l.filter(([, k]) => k.length === 1); return en.filter(([, [k]]) => l.filter(([, x]) => x.some(([e]) => e === k[0])).length === 1); };
  for (const [t, [k]] of alene(igjen())) if (!k[2]) ta(t, k[0], false);
  for (let gang = 0, mer = true; mer && gang < 8; gang++) {
    const valg = new Map(); mer = false;
    for (const [t, l] of igjen()) {
      const s = l.map(([e, n]) => [stotte(t, e)[0], -n, e]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
      if (s[0][0] >= 2 && (s.length < 2 || s[0][0] > 2 * s[1][0])) valg.set(s[0][2], [...(valg.get(s[0][2]) || []), [s[0][0], s[0][1], t]]);
    }
    for (const [e, l] of valg) { l.sort((a, b) => b[0] - a[0] || b[1] - a[1]); if (l.length < 2 || l[0][0] > l[1][0] || l[0][1] > l[1][1]) { ta(l[0][2], e, false); mer = true; } }
    if (!mer) for (const [t, [k], n] of alene(igjen())) if (n > 1) { ta(t, k[0], false); mer = true; }
  }
  const sist = alene(igjen()).filter(([t, [k]]) => { const [s, n] = stotte(t, k[0]); return s || n < 3; });
  if (sist.length >= 3 || sist.length * 2 >= mine.length || funnet.size > 1) for (const [t, [k]] of sist) ta(t, k[0], true);
}

/* ord: [middle x, middle y, length, height, turned, text] on a sheet of w × h. rom: [{id, nr, plan, hus}].
   {plan, sted: Map(id → [x, y] as parts of the sheet), tvil: Set(id) that only look like it, andre: the same for rooms of other floors that stand here, felles: Map(id → [dx, dy]),
    navn: Map(id → what the room is), boks, vei, antall} or null. */
function planFinn(ord, rom, {w, h, fil = '', bilde = false} = {}) {
  const tall = [], faar = {};
  ord.forEach(([x, y, l, hh, v, s], i) => { for (const t of planTall(s, bilde)) if (t.e.length >= 3 || /^\d\d$/.test(t.e)) tall.push({e: t.e, z: planUten0(t.e), b: planUten0(planUtenBok(t.e)), rest: t.rest, x, y, len: l, h: hh, v, i}); });
  // A list of the rooms beside the drawing has every number once more, line under line. No house has its rooms that close.
  const rad = (t, o) => o !== t && o.v === t.v && (t.v === 90 || t.v === 270 ? Math.abs(o.y - t.y) < t.h && Math.abs(o.x - t.x) < 3.2 * t.h && Math.abs(o.x - t.x) > .8 * t.h : Math.abs(o.x - t.x) < t.h && Math.abs(o.y - t.y) < 3.2 * t.h && Math.abs(o.y - t.y) > .8 * t.h);
  for (const t of tall) t.naboer = tall.filter(o => rad(t, o)).length;
  for (const t of tall) t.liste = t.naboer > 1 || (t.naboer === 1 && tall.some(o => rad(t, o) && o.naboer > 1));          // the first and the last have one, beside somebody with two
  for (let i = tall.length - 1; i >= 0; i--) if (tall[i].liste) tall.splice(i, 1);
  for (const f of 'ezb') { faar[f] = new Map(); for (const t of tall) { if (!faar[f].has(t[f])) faar[f].set(t[f], []); faar[f].get(t[f]).push(t); } }
  // how the plant writes it -> how the drawing does, the surest first
  const regler = [['e', (k) => k], ['z', (k) => planUten0(k)], ['z', (k) => /^[A-ZÆØÅ]/.test(k) ? planUten0(planUtenBok(k)) : '', 1], ['b', (k) => /^\d/.test(k) ? planUten0(k) : '', 1]];
  let best = null;
  for (const plan of [...new Set(rom.map(r => r.plan))]) {
    const mine = rom.filter(r => r.plan === plan).map(r => ({r, k: planKode(r.nr)})).filter(q => q.k.e), funnet = new Map();
    const finn = (kode, felt, form) => { const f = form(kode); return f && f.length >= 2 ? faar[felt].get(f) : null; };
    for (const [felt, form, svak] of regler) {
      const ny = new Map();
      for (const {r, k} of mine) if (!funnet.has(r.id)) {
        const hel = finn(k.e, felt, form), halv = !hel && /\d[A-ZÆØÅ]$/.test(k.e) ? finn(k.e.slice(0, -1), felt, form) : null, l = hel || halv;
        if (l) ny.set(r.id, {l, halv: halv ? k.e.charCodeAt(k.e.length - 1) - 64 : 0, svak: !!svak});
      }
      if (!svak || ny.size >= 3 || ny.size * 2 >= mine.length) for (const [id, q] of ny) funnet.set(id, q);
    }
    if (bilde) planLigner(mine, funnet, tall, Math.hypot(w, h) * .09);
    const n = [...funnet.values()].reduce((s, q) => s + (q.svak ? .7 : 1), 0), sier = new RegExp(`(plan|etasje|etg|floor|level)[ ._-]*0*${String(plan).replace(/^0+(?=.)/, '')}(?!\\d)|(?<!\\d)0*${String(plan).replace(/^0+(?=.)/, '')}[. _-]*(etg|etasje)`, 'i').test(fil) ? .5 : 0;
    if (funnet.size && (!best || n + sier > best.n)) best = {n: n + sier, plan, mine, funnet};
  }
  if (!best || (best.funnet.size < 2 && best.mine.length > 4)) return null;
  // the size of letters the rooms are written in: what most of them agree on
  const alle = [...best.funnet.values()].flatMap(q => q.l), slakk = bilde ? .3 : .13, stotte = (t) => alle.filter(o => Math.abs(o.h - t.h) < slakk * t.h).length, H = alle.reduce((a, b) => (stotte(b) > stotte(a) ? b : a)).h, rett = (t) => Math.abs(t.h - H) < slakk * H;
  const form = (t) => t.e.replace(/\d/g, '9').replace(/[A-ZÆØÅ]/g, 'A'), former = new Set(alle.filter(rett).map(form)), likeSom = tall.filter(t => rett(t) && former.has(form(t)));
  // two controllers with a room 101 each: the one that has most of its rooms here comes first, and the other gets a place of its own only where the drawing has one
  const hus = new Map(); for (const {r} of best.mine) if (best.funnet.has(r.id)) hus.set(r.hus || '', (hus.get(r.hus || '') || 0) + 1);
  for (const x of hus.keys()) if (x.length > 1 && (fil.includes(x) || ord.some(o => o[5].includes(x)))) hus.set(x, hus.get(x) + 1e4);          // the sheet says which building it is
  const sted = new Map(), felles = new Map(), tatt = new Map(), navn = new Map(), hvem = new Map(), tvil = new Set();
  for (const {r, k} of [...best.mine].sort((a, b) => (hus.get(b.r.hus || '') || 0) - (hus.get(a.r.hus || '') || 0))) {
    const q = best.funnet.get(r.id); if (!q) continue;
    const l = [...q.l].sort((a, b) => rett(b) - rett(a) || !!b.rest - !!a.rest || a.i - b.i), alene = (t) => (tatt.get(t) || []).every(o => o.nr !== r.nr), t = l.find(alene); if (!t || ((q.svak || bilde) && !rett(t))) continue;
    if (!tatt.has(t)) tatt.set(t, []); tatt.get(t).push(r); hvem.set(r.id, {t, k, halv: q.halv}); let [x, y] = [t.x, t.y];
    if (k.til) { const o = regler.slice(0, 2).map(([f, g]) => finnEn(f, g(k.til))).find(Boolean); if (o) { x = (x + o.x) / 2; y = (y + o.y) / 2; } }
    sted.set(r.id, [x / w, y / h]); if (q.tvil) { tvil.add(r.id); continue; } const nv = romnavnet(t); if (nv) navn.set(r.id, nv);
  }
  function finnEn(f, k) { return (faar[f].get(k) || []).filter(rett)[0]; }
  // several of the plant's rooms in one on the drawing: beside each other, on the side the name says
  for (const l of tatt.values()) if (l.length > 1) l.forEach((r, i) => {
    const s = hvem.get(r.id).k.side, i0 = i - (l.length - 1) / 2;
    felles.set(r.id, s === 'h' ? [1, 0] : s === 'v' ? [-1, 0] : s === 'o' ? [0, -1] : s === 'u' ? [0, 1] : s === 'm' ? [0, 0] : [i0, l.some(q => hvem.get(q.id).k.side) ? 1 : 0]);
  });
  function romnavnet(t) {
    if (planNavnOrd(t.rest)) return planNavnOrd(t.rest);
    let b = null;                                                                  // the line under the number, or the one over it
    ord.forEach(([x, y, l, hh, v, s], i) => {
      if (i === t.i || v !== t.v || /\d/.test(s) || !planNavnOrd(s) || Math.abs(hh - t.h) > .35 * t.h) return;
      const [langs, ned] = v === 90 ? [t.y - y, x - t.x] : v === 270 ? [y - t.y, t.x - x] : [x - t.x, y - t.y];
      if (Math.abs(langs) > Math.max(l, t.len) * .62 + t.h || Math.abs(ned) > 2.4 * t.h || Math.abs(ned) < .5 * t.h) return;
      const a = Math.abs(ned) + (ned < 0 ? t.h * 2 : 0); if (!b || a < b.a) b = {a, s};
    });
    return b ? planNavnOrd(b.s) : '';
  }
  // a room that is numbered as another floor and still stands here, written like the rest: a gallery, a stair, a half floor
  const andre = new Map();
  if (best.plan !== undefined) for (const r of rom) if (r.plan !== best.plan) {
    const k = planKode(r.nr).e, t = k && (faar.e.get(k) || faar.z.get(planUten0(k)) || []).find(o => rett(o) && !tatt.has(o) && k.length > 2 && former.has(form(o))); if (!t) continue;
    andre.set(r.id, [t.x / w, t.y / h]); tatt.set(t, [r]); const nv = romnavnet(t); if (nv) navn.set(r.id, nv);
  }
  const luft = likeSom.map(t => Math.min(...likeSom.filter(o => o !== t && o.e !== t.e).map(o => Math.max(Math.abs(o.x - t.x), Math.abs(o.y - t.y))))).filter(Number.isFinite).sort((a, b) => a - b);
  const X = likeSom.map(t => t.x), Y = likeSom.map(t => t.y), v90 = likeSom.filter(t => t.v === 90).length, v270 = likeSom.filter(t => t.v === 270).length;
  return {plan: best.plan, sted, andre, felles, navn, tvil, antall: sted.size, av: rom.filter(r => r.plan === best.plan).length, bokstav: H,
    boks: [Math.min(...X) / w, Math.min(...Y) / h, Math.max(...X) / w, Math.max(...Y) / h], vei: v90 > likeSom.length * .6 ? 90 : v270 > likeSom.length * .6 ? 270 : 0, likt: likeSom.length, nabo: luft.length ? luft[luft.length >> 1] : 0};
}

if (typeof module !== 'undefined') module.exports = {planNorm, planKode, planTall, planFinn, planNavnOrd, planUten0, planLesesSom};
