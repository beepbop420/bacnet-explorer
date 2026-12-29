/* NABE - finding a plant, whatever you remember of it.

   One field takes all of it: the name of the building, a part of it, or a name with one letter wrong. An address, or the
   start of one, and the plant it belongs to. The name of a controller, its maker, its instance number. A range that has not
   been scanned before. The best answer comes first, and each says why it is there.

   Pure functions over what NABE remembers of the plants. Used by the first page and by the field in the device list. */
'use strict';

(function stedsok() {
  const tall = (a) => a.split('.').reduce((s, x) => s * 256 + (+x), 0);
  const rens = (s) => String(s || '').toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'ae').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const IP = /^\d{1,3}(\.\d{1,3}){3}$/, erIp = (a) => IP.test(a) && a.split('.').every((x) => +x < 256);

  /* [first address, how many] of "10.0.0.0/24", "10.0.0.4", "10.0.0.10-40", "10.0.0.10-10.0.1.5". null when it is not one. */
  function omraade(t) {
    // A mask, a broadcast and an address of nothing are no place to look: nobody lives below 1 or over 223.
    const forst = parseInt(t, 10); if (forst === 0 || forst > 223) return null;
    let m = /^([\d.]+)\/(\d{1,2})$/.exec(t);
    if (m && erIp(m[1]) && +m[2] >= 8 && +m[2] <= 32) { const n = 2 ** (32 - +m[2]); return [Math.floor(tall(m[1]) / n) * n, n]; }
    m = /^((?:\d{1,3}\.){3})(\d{1,3})-(\d{1,3})$/.exec(t);
    if (m && erIp(m[1] + m[2]) && +m[3] < 256 && +m[3] >= +m[2]) return [tall(m[1] + m[2]), +m[3] - +m[2] + 1];
    m = /^([\d.]+)-([\d.]+)$/.exec(t);
    if (m && erIp(m[1]) && erIp(m[2]) && tall(m[2]) >= tall(m[1])) return [tall(m[1]), tall(m[2]) - tall(m[1]) + 1];
    m = /^([\d.]+)(:\d+)?$/.exec(t);
    return m && erIp(m[1]) ? [tall(m[1]), 1] : null;
  }
  const deler = (q) => medPunktum(q).split(/[\s,;]+/).filter(Boolean);
  // A number alone is an instance, not an address.
  const erAdresse = (q) => /^[\d.\/\-:\s,;*xX]+$/.test(q) && /\d\./.test(q);
  const dekker = (sted, fra, n) => sted.key.split(' ').some((r) => { const o = omraade(r); return o && fra < o[0] + o[1] && fra + n > o[0]; });

  // One letter too many, too few, wrong, or two that changed places.
  function nesten(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
    let x = a.length, y = b.length; while (x > i && y > i && a[x - 1] === b[y - 1]) { x--; y--; }
    return (x - i <= 1 && y - i <= 1) || (x - i === 2 && y - i === 2 && a[i] === b[i + 1] && a[i + 1] === b[i]);
  }
  function poeng(tekst, ord) {
    const t = rens(tekst), i = t.indexOf(ord);
    if (i === 0) return 9;
    if (i > 0) return /[\s\-_.,(]/.test(t[i - 1]) ? 7 : 4;
    return ord.length >= 5 && t.split(/[\s\-_.,()]+/).some((o) => nesten(o.slice(0, ord.length), ord) || nesten(o, ord)) ? 2 : 0;
  }

  /* steder: [{key, navn, enheter: [{address, object_name, vendor, device_instance}], sist, svarer}]
     Gives [{type: 'skann', omr, n} | {type: 'sted', sted, hvorfor} | {type: 'enhet', sted, enhet} | {type: 'ingen'}]. */
  function finn(q, steder) {
    q = medPunktum(q).trim();
    const rang = (s) => (s.svarer ? 1e12 : 0) + (s.sist || 0);
    if (!q) return [...steder].sort((a, b) => rang(b) - rang(a)).map((sted) => ({type: 'sted', sted, hvorfor: ''}));
    const ut = [];
    if (erAdresse(q)) {
      const o = deler(q).map(omraade), hele = o.length && o.every(Boolean), enhet = [], sted = [];
      for (const s of steder) {
        const treff = hele ? o.some(([f, n]) => dekker(s, f, n)) : s.key.includes(q);
        const d = (s.enheter || []).filter((e) => (hele ? o.some(([f, n]) => n === 1 && tall(String(e.address).split(':')[0]) === f) : String(e.address).startsWith(q)));
        if (treff || d.length) sted.push({type: 'sted', sted: s, hvorfor: hele && o.every(([, n]) => n === 1) ? T('adressen hører til her', 'the address belongs here') : ''});
        for (const e of d.slice(0, 4)) enhet.push({type: 'enhet', sted: s, enhet: e});
      }
      // The same range as a plant that is known is that plant, not a new one.
      const samme = hele && steder.some((s) => s.key === deler(q).sort().join(' '));
      if (hele && !samme) ut.push({type: 'skann', omr: deler(q).join(', '), n: o.reduce((a, [, n]) => a + n, 0)});
      sted.sort((a, b) => rang(b.sted) - rang(a.sted));
      return enhet.length && hele ? [...enhet.slice(0, 4), ...ut, ...sted] : [...ut, ...sted, ...enhet.slice(0, 5)];
    }
    const ord = rens(q).split(/\s+/).filter(Boolean), alle = [], enheter = [];
    for (const s of steder) {
      let sum = 0, hvorfor = '';
      const lev = [...new Set((s.enheter || []).map((e) => e.vendor).filter(Boolean))];
      const ok = ord.every((o) => {
        const n = poeng(s.navn || '', o), k = s.key.includes(o) ? 5 : 0;
        if (n || k) { sum += Math.max(n * 3, k); return true; }
        const l = lev.find((v) => poeng(v, o) >= 4);
        if (l) { sum += 3; hvorfor = (typeof vendorOf === 'function' ? vendorOf(l).label : l); return true; }
        const e = (s.enheter || []).find((x) => poeng(x.object_name || '', o) >= 4 || String(x.device_instance) === o);
        if (e) { sum += 2; hvorfor = hvorfor || e.object_name; return true; }
        return false;
      });
      if (ok) alle.push({type: 'sted', sted: s, hvorfor, sum});
      if (q.length >= 3) for (const e of s.enheter || []) if (ord.every((o) => poeng(e.object_name || '', o) >= 4 || String(e.device_instance) === o)) enheter.push({type: 'enhet', sted: s, enhet: e});
    }
    alle.sort((a, b) => b.sum - a.sum || rang(b.sted) - rang(a.sted));
    ut.push(...alle, ...enheter.slice(0, 5));
    return ut.length ? ut : [{type: 'ingen', q}];
  }

  /* The part of a text that was asked for, marked. */
  function merk(tekst, q) {
    const t = String(tekst || ''), o = rens(q).split(/\s+/).filter((x) => x.length > 1), r = rens(t);
    if (!o.length || r.length !== t.length) return esc(t);
    let best = null; for (const x of o) { const i = r.indexOf(x); if (i >= 0 && (!best || i < best[0])) best = [i, x.length]; }
    return best ? `${esc(t.slice(0, best[0]))}<mark>${esc(t.slice(best[0], best[0] + best[1]))}</mark>${esc(t.slice(best[0] + best[1]))}` : esc(t);
  }
  window.nabeStedsok = {finn, omraade, erAdresse, merk, rens};
})();
