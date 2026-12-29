/* NABU's own little Niagara: a .px file drawn in the browser by the rules Niagara itself uses in its HTML5 pages.

   The page is not a picture of what NABU meant to draw. The XML that goes into the station is parsed here and laid out
   widget by widget: canvas panes place their children by layout, flow and responsive panes wrap, labels centre and clip,
   pictures scale by their mode, includes are fetched and get their variables, bindings are looked up in the plant.
   A point font is as many pixels as it has points, as Niagara does it, so a text that fits there fits here.

   Values are never invented. A binding shows the value NABE has read from the plant, or a dash. A binding to
   something the plant does not have hides when it says degradeBehavior="hide", as in the station. */
'use strict';

const PX = (() => {
  const SVGNS = 'http://www.w3.org/2000/svg';
  const lager = {xml: new Map(), bilde: new Map(), venter: new Set()};     // what has been fetched, by ord

  /* ------------------------------------------------------------ small readers */
  const dek = (s) => String(s ?? '').replace(/\$u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\$([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const tall = (s) => (String(s ?? '').match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  const kanter = (s, std = [0, 0, 0, 0]) => {
    const n = tall(s);
    if (!n.length) return std;
    return n.length === 1 ? [n[0], n[0], n[0], n[0]] : n.length === 2 ? [n[0], n[1], n[0], n[1]] : n.length === 3 ? [n[0], n[1], n[2], n[1]] : n.slice(0, 4);
  };
  const flex = (a) => ({left: 'flex-start', top: 'flex-start', right: 'flex-end', bottom: 'flex-end', fill: 'stretch'}[a] || 'center');

  /* A brush: a colour name, a hex, or linearGradient( angle(270.0) stop(0% a) stop(100% b) ). */
  /* Niagara writes how see-through a colour is first (#aarrggbb), a page last. */
  const kulor = (s) => String(s || '').trim().replace(/^#([\da-f]{2})([\da-f]{6})$/i, '#$2$1');
  function pensel(s) {
    s = (s || '').trim();
    if (!s || s === 'null') return null;
    if (!/^(linear|radial)Gradient\(/.test(s)) return {css: kulor(s)};
    const v = /angle\((-?[\d.]+)\)/.exec(s);
    const stopp = [...s.matchAll(/stop\(\s*([\d.]+)%\s+([^)]+?)\s*\)/g)].map(m => [Number(m[1]), kulor(m[2])]);
    const vinkel = v ? Number(v[1]) : 0;
    return {vinkel, stopp, css: `linear-gradient(${90 - vinkel}deg, ${stopp.map(([p, c]) => `${c} ${p}%`).join(', ')})`};
  }
  function settSkrift(st, f) {
    f = f || '';
    const m = /([\d.]+)\s*(pt|px)?\s*([A-Za-z][\w \-]*)?$/.exec(f);
    st.fontSize = (m ? Number(m[1]) : 12) + 'px';                        // a point is a pixel in Niagara
    st.fontFamily = `${m && m[3] ? `"${m[3].trim()}", ` : ''}Tahoma, "Segoe UI", sans-serif`;
    st.fontWeight = /\bbold\b/i.test(f) ? '700' : '400';
    if (/\bitalic\b/i.test(f)) st.fontStyle = 'italic';
    if (/\bunderline\b/i.test(f)) st.textDecoration = 'underline';
  }

  /* ------------------------------------------------------------ fetching includes and pictures */
  const nokkel = (o) => { o = String(o || '').trim(); return o.includes('module://') ? 'module://' + o.split('module://').pop() : o; };
  function samleOrd(doc, inn) {
    // every include and picture a page can ask for, also the ones a converter swaps in
    for (const e of doc.getElementsByTagName('*')) {
      if (e.tagName === 'PxInclude') { const o = nokkel(e.getAttribute('ord')); if (o && !o.includes('$(')) inn.add(o); }
      for (const a of ['image', 'normal', 'mouseOver', 'pressed']) {
        const v = nokkel(e.getAttribute(a)); if (/\.(svg|png|gif|jpg)$/i.test(v)) inn.add(v);
      }
      if (e.tagName === 'Image') { const v = nokkel(e.getAttribute('value')); if (/\.(svg|png|gif|jpg)$/i.test(v)) inn.add(v); }
      const kart = e.getAttribute('map');
      if (kart) for (const m of kart.matchAll(/=((?:local:\|)?module:\/\/[^;]+?\.(?:svg|png|gif))/gi)) inn.add(nokkel(m[1]));
    }
  }
  const parse = (x) => { const d = new DOMParser().parseFromString(x, 'text/xml'); return d.querySelector('parsererror') ? null : d; };

  /* Fetches what the document needs, and what that needs in turn. `hent(ords)` answers {ord: {px} | {img, w, h}}. */
  async function forbered(doc, filer, hent) {
    let bolge = new Set(); samleOrd(doc, bolge);
    for (let runde = 0; runde < 6 && bolge.size; runde++) {
      const mangler = [...bolge].filter(o => !lager.xml.has(o) && !lager.bilde.has(o));
      const neste = new Set();
      const ute = [];
      for (const o of mangler) {
        const m = /^file:\^px\/Bygg\/[^/]+\/(.+)$/.exec(dek(o));
        if (m && filer && filer[m[1]] !== undefined) continue;                // goes with the page, looked up at draw time
        ute.push(o);
      }
      if (ute.length) {
        let svar = null; try { svar = await hent(ute); } catch { /* said where the contact is watched */ }
        if (!svar) return;                                                    // nobody answered: that is not the same as a part that does not exist
        for (const o of ute) {
          const s = svar[o];
          if (s && s.px) { const d = parse(s.px); lager.xml.set(o, d); if (d) samleOrd(d, neste); }
          else if (s && s.img) lager.bilde.set(o, s);
          else if (/\.px$/i.test(o)) lager.xml.set(o, null);
          else lager.bilde.set(o, null);
        }
      }
      for (const o of bolge) {
        const d = lager.xml.get(o) || filDok(o, filer);
        if (d) samleOrd(d, neste);
      }
      bolge = new Set([...neste].filter(o => !bolge.has(o)));
    }
  }
  const filLager = new WeakMap();
  function filDok(o, filer) {
    const m = /^file:\^px\/Bygg\/[^/]+\/(.+)$/.exec(dek(o));
    if (!m || !filer || filer[m[1]] === undefined || !/\.px$/i.test(m[1])) return null;
    let c = filLager.get(filer); if (!c) filLager.set(filer, c = new Map());
    if (!c.has(m[1])) c.set(m[1], parse(filer[m[1]]));
    return c.get(m[1]);
  }
  /* A page by its ord, whether it lies in the module or goes with the plant. */
  const dok = (o, filer) => lager.xml.get(o) || filDok(o, filer);
  function bildeFor(o, filer) {
    o = nokkel(o);
    if (!o || o === 'null') return null;
    const m = /^file:\^px\/Bygg\/[^/]+\/(.+\.svg)$/i.exec(dek(o));
    if (m && filer && filer[m[1]] !== undefined) {
      const vb = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(filer[m[1]]), wh = /<svg[^>]*?\bwidth="([\d.]+)[^"]*"[^>]*?\bheight="([\d.]+)/.exec(filer[m[1]]);
      const d = wh || vb || [0, 100, 100];
      return {img: 'data:image/svg+xml;utf8,' + encodeURIComponent(filer[m[1]]), w: Number(d[1]), h: Number(d[2])};
    }
    const g = /^file:\^px\/Bygg\/[^/]+\/(.+\.(?:jpe?g|png))$/i.exec(dek(o));
    if (g && filer && /^data:/.test(filer[g[1]] || '')) { const wh = filer['maal:' + g[1]] || [530, 300]; return {img: filer[g[1]], w: wh[0], h: wh[1]}; }
    return lager.bilde.get(o) || null;
  }

  /* ------------------------------------------------------------ ords and the plant
     plante: {punkt: {abs path: {n: name, b: description, t: art}}, mapper: Set of folders, verdi(abs) -> {tekst, tall, bool, enum} | null} */
  function losOrd(ord, ctx) {
    let o = String(ord || '').trim(), view = '';
    if (!o) return {};
    const v = /\|view:([^|]*)$/.exec(o); if (v) { view = dek(v[1]).replace(/\?.*$/, ''); o = o.slice(0, v.index); }
    if (/^(https?|file|module|neql|bql|local|ip|fox)/.test(o) || /neql:|bql:/.test(o) || /slot:\/Services\//.test(o)) return {ord: o, view, ute: true};
    o = o.replace(/^station:\|/, '');
    if (o.startsWith('/')) return {ord: o, view, finnes: false};      // $(slotJP5)/Drift with nothing in slotJP5: no such thing
    if (!o.startsWith('slot:')) return {ord: o, view, ute: true};
    o = o.slice(5);
    const set = o.endsWith('/set'); if (set) o = o.slice(0, -4);
    const deler = (o.startsWith('/') ? [] : ctx.base.split('/').filter(Boolean));
    for (const d of o.split('/')) { if (!d || d === '.') continue; if (d === '..') deler.pop(); else deler.push(d); }
    const abs = '/' + deler.join('/');
    const p = ctx.plante.punkt[abs];
    return {ord, abs, view, set, punkt: p, finnes: !!p || ctx.plante.mapper.has(abs) || !!(ctx.plante.steder || {})[abs] || !!(ctx.plante.ur && ctx.plante.ur(abs))};
  }
  function bformat(fmt, r, ctx) {
    // the parts of a Niagara format that a picture uses; what only the station knows stays empty
    const sti = (r.abs || '').split('/').filter(Boolean);
    const navnPaa = (opp) => { const s = sti.slice(0, sti.length - opp); if (!s.length) return ''; const p = ctx.plante.punkt['/' + s.join('/')]; return (p && p.n) || dek(s[s.length - 1]); };
    return String(fmt ?? '').replace(/%([^%]*)%/g, (_, k) => {
      if (k === '') return '%';
      const opp = (k.match(/parent\./g) || []).length, rest = k.replace(/(parent\.)+/g, '');
      let m = /^(displayName|name)(?:\.substring\((-?\d+)(?:,\s*(\d+))?\))?$/.exec(rest);
      if (m) {
        const n = navnPaa(opp);
        if (m[2] === undefined) return n;
        const a = Number(m[2]);
        return a < 0 ? n.slice(a) : n.slice(a, m[3] === undefined ? undefined : Number(m[3]));
      }
      if ((m = /^(?:(device)\.)?(Betjener|Plassering|Tavle|Kapasitet)$/.exec(rest))) {
        const s = ctx.plante.steder || {}, o = m[1] ? '/' + sti.join('/').split('/points')[0] : '/' + sti.slice(0, sti.length - opp).join('/');
        return (s[o] && s[o][m[2]]) || '';
      }
      const tb = (ctx.plante.steder || {})[r.abs];
      if (tb && tb[rest] !== undefined) return tb[rest];                    // a text block: the words on a button
      if ((m = /^tfm(Komponent|Merke|Bygg|Hovedsystem|Undersystem)$/.exec(rest))) {
        const t = (ctx.plante.merke || {})[(r.abs || '').split('/points/')[1]] || '', d = /^\+?([^=]*)=([^.-]*)\.?([^-]*)-?(.*)$/.exec(t);
        return !t ? '' : m[1] === 'Merke' ? t : d ? {Bygg: d[1], Hovedsystem: d[2], Undersystem: d[3], Komponent: d[4]}[m[1]] : '';
      }
      if ((m = /^(?:device\.)?config\.deviceObject\.(vendorName|modelName)$/.exec(rest))) return (ctx.plante.laget && ctx.plante.laget('/' + sti.join('/').split('/points')[0])[m[1]]) || '';
      if (rest === 'device.displayName') return dek(sti.join('/').split('/points')[0].split('/').pop() || '');
      if (rest === 'nmDescription') return (r.punkt && (r.punkt.nm || r.punkt.b)) || '';
      if (rest === 'description') return (r.punkt && r.punkt.b) || '';
      if (/^(out(\.value)?|\.)$/.test(rest)) { const v = r.abs ? ctx.plante.verdi(r.abs) : null; ctx.verdiSett = true; if (v) ctx.levende = true; return v ? v.tekst : '–'; }
      if (/^out\.status$/.test(rest)) return '';
      if (/^next(Value|Time)\./.test(rest) && ctx.plante.urOrd) return ctx.plante.urOrd(r.abs, rest) || '–';
      return '';
    }).replace(/\\n/g, '\n').replace(/[ \t]+$/gm, '');
  }

  /* ------------------------------------------------------------ bindings
     What a widget's bindings make of its properties: {vis, text, image, foreground, background, ...} */
  function omregn(k, r, ctx) {
    const v = r.abs ? ctx.plante.verdi(r.abs) : null, navn = k.getAttribute('name');
    const barn = (n) => [...k.children].find(c => c.getAttribute('name') === n)?.getAttribute('value');
    switch (k.tagName) {
      case 'ObjectToString': return bformat(ctx.sub(k.getAttribute('format') ?? '%out%'), r, ctx);           // format="" is a square with no text in it
      case 'IBooleanToSimple': {
        if (!v && navn === 'visible' && /\/hand_/.test(k.parentNode?.parentNode?.getAttribute?.('image') || '')) return 'false';      // not read yet, and nobody knows of a hand
        const paa = v ? !!(v.bool ?? v.tall) : false;
        const t = barn('trueValue'), f = barn('falseValue');
        if (navn === 'visible' && t === undefined && f === undefined) return String(paa);
        return paa ? t : f;
      }
      case 'IStatusToSimple': return barn('ok');
      case 'INumericToSimple': case 'IEnumToSimple': {
        const par = (k.getAttribute('map') || '').replace(/^\S+:\S+\s+/, '').split(';').map(s => s.trim()).filter(Boolean)
          .map(s => { const i = s.indexOf('='); return [s.slice(0, i), s.slice(i + 1)]; });
        const std = par.find(([a]) => a === 'default')?.[1];
        const n = v ? Number(v.enum ?? v.tall ?? (v.bool ? 1 : 0)) : NaN;
        if (isNaN(n)) {
          // not read yet: what only shows out of the ordinary (the hand for manual) is not there when all is well
          if (navn === 'visible') { const f = par.find(([a, b]) => a !== 'default' && b === 'false'); return f ? 'false' : std; }
          if (/\/hand_/.test(std || '')) return '';
          if (navn === 'text') return '–';
          return par[0] && k.tagName === 'INumericToSimple' ? par[0][1] : std;
        }
        for (const [a, b] of par) {
          if (a === 'default') continue;
          const g = a.split(':').map(x => /^[+-]?inf$/i.test(x.trim()) ? (x.trim()[0] === '-' ? -Infinity : Infinity) : Number(x));
          if (g.length === 2 ? n >= g[0] && n < g[1] : n === g[0]) return b;
        }
        return std;
      }
      case 'INumericToNumber': return undefined;
      default: return undefined;
    }
  }
  const tallPaa = (x, ctx) => { const r = losOrd(ctx.sub(x.getAttribute('ord') || ''), ctx), v = r.abs && ctx.plante.verdi(r.abs); return v ? Number(v.tall ?? v.enum) : NaN; };
  /* A brush that follows a number: one colour below the setpoint, another above it. Without a setpoint nobody can say which, and the brush is left alone. */
  function skala(e, sp, ctx) {
    const x = tallPaa(sp, ctx), sett = e.querySelector('SpectrumSetpointBinding'), m = sett ? tallPaa(sett, ctx) : Number(sp.getAttribute('setpoint') ?? NaN), halv = Number(sp.getAttribute('extent') || 100) / 2;
    if (isNaN(x) || isNaN(m)) return undefined;
    const del = Math.max(-1, Math.min(1, (x - m) / (halv || 1)));
    return `color-mix(in srgb, ${kulor(sp.getAttribute(del < 0 ? 'lowColor' : 'highColor'))} ${Math.round(Math.abs(del) * 100)}%, ${kulor(sp.getAttribute('midColor'))})`;
  }
  function bind(e, ctx) {
    const ut = {vis: e.getAttribute('visible') !== 'false', klikk: [], tips: '', ord: ''};
    for (const b of e.children) {
      if (!/Binding$/.test(b.tagName)) continue;
      const raa = ctx.sub(b.getAttribute('ord') || ''), r = losOrd(raa, ctx);
      const borte = !raa || (!r.ute && !r.finnes);
      if (/^Spectrum/.test(b.tagName)) { const f = b.tagName === 'SpectrumBinding' && skala(e, b, ctx), n = b.getAttribute('widgetProperty'); if (f && n) ut[n] = f; if (r.abs && !r.finnes) ut.brutt = r.abs; continue; }          // a colour is not what the part shows
      const skjul = b.getAttribute('degradeBehavior') === 'hide' || (b.tagName === 'EnhancedHyperlinkBinding' && !raa);       // a button that leads nowhere lets the grey one under it be seen
      if (borte && skjul) { ut.gjemt = true; continue; }
      if (skjul && !borte && !/ToolTip|Popup/.test(b.tagName)) ut.vis = true;
      if (b.tagName === 'ToolTipBinding') { if (!ut.tips && !borte) ut.tips = bformat(ctx.sub(b.getAttribute('toolTip') || ''), r, ctx).replace(/%/g, ''); continue; }
      if (/Popup|Hyperlink/.test(b.tagName)) { ut.klikk.push({art: /Popup/.test(b.tagName) ? 'popup' : 'lenke', r, raa}); if (r.abs && !ut.ord) ut.ord = r.abs; continue; }
      if (b.tagName === 'ActionBinding') { ut.klikk.push({art: 'sett', r, raa}); if (r.abs) ut.ord = r.abs; continue; }
      if (r.abs) { ut.ord = r.abs; ut.binder = true; if (!r.finnes) ut.brutt = r.abs; }
      const h = b.getAttribute('hyperlink'); if (h && h !== 'null') ut.klikk.push({art: 'lenke', r: losOrd(ctx.sub(h), ctx), raa: h});
      if (b.tagName === 'EnhancedHyperlinkBinding' && r.finnes) {
        const t = bformat(b.getAttribute('hyperlinkFormat') || '', r, ctx), m = /^(?:station:\|)?slot:/.test(t) ? losOrd(t, ctx) : r;
        if (m.abs) ut.klikk.push({art: 'lenke', r: m, raa: t});
      }
      if (borte) continue;                                       // what does not exist is not turned into a picture or a word: the station leaves the widget as it is
      for (const k of b.children) {
        const navn = k.getAttribute('name'); if (!navn) continue;
        const v = omregn(k, r, ctx);
        if (v === undefined) continue;
        if (navn === 'visible') ut.vis = v !== 'false';
        else ut[navn] = v;
      }
    }
    if (ut.gjemt) ut.vis = false;
    return ut;
  }

  /* ------------------------------------------------------------ widgets */
  function elem(tag, klasse, ctx) { const d = document.createElement(tag); if (klasse) d.className = klasse; return d; }

  function etikett(e, ctx, knapp) {
    const b = bind(e, ctx), d = elem('div', 'nx-lab' + (knapp ? ' nx-knapp' : ''));
    if (!b.vis) { d.style.display = 'none'; return d; }
    const st = d.style, a = (n) => b[n] !== undefined ? b[n] : ctx.sub(e.getAttribute(n));
    st.justifyContent = flex(e.getAttribute('halign') || 'center') === 'stretch' ? 'center' : flex(e.getAttribute('halign') || 'center');
    st.alignItems = flex(e.getAttribute('valign') || 'center') === 'stretch' ? 'center' : flex(e.getAttribute('valign') || 'center');
    const p = kanter(e.getAttribute('padding'));
    if (knapp && e.getAttribute('buttonStyle') === 'toolBar') { p[1] += 8; p[3] += 8; }      // the station's theme keeps 8 on each side of the text in a tool button
    const bg = pensel(a('background')); if (bg) st.background = bg.css;
    const ramme = /^\s*([\d.]+)\s+(\w+)\s+(\S+)/.exec(e.getAttribute('border') || '');
    if (ramme && ramme[2] !== 'none' && ramme[3] !== 'null') st.boxShadow = `inset 0 0 0 ${ramme[1]}px ${kulor(ramme[3])}`;
    const inn = elem('span', 'nx-inn'); inn.style.margin = p.map(x => x + 'px').join(' ');
    const bilde = bildeFor(a('image') || (knapp ? a('normal') : ''), ctx.filer);
    let tekst = a('text') ?? '';
    if (/%[^%\s]+%/.test(tekst)) tekst = bformat(tekst, {}, ctx);
    const mot = e.getAttribute('textToIconAlign') || 'right';
    inn.style.flexDirection = {top: 'column-reverse', left: 'row-reverse', bottom: 'column', right: 'row'}[mot] || 'row';
    if (bilde) {
      const im = elem('img'); im.src = bilde.img; im.alt = ''; im.draggable = false; im.style.width = bilde.w + 'px'; im.style.height = bilde.h + 'px';
      if (tekst && mot === 'center') { inn.style.background = `url("${bilde.img}") center no-repeat`; inn.style.minWidth = bilde.w + 'px'; inn.style.minHeight = bilde.h + 'px'; }
      else inn.appendChild(im);
    }
    if (tekst) {
      const t = elem('span', 'nx-tekst'); settSkrift(t.style, e.getAttribute('font'));
      const f = pensel(a('foreground')); if (f) t.style.color = f.css;
      t.textContent = tekst;
      if (e.getAttribute('wordWrapEnabled') === 'true') t.style.whiteSpace = 'pre-wrap';
      else if (tekst.includes('\n')) t.style.whiteSpace = 'pre';
      t.style.textAlign = {left: 'left', right: 'right'}[e.getAttribute('halign')] || 'center';
      if (b.binder && !ctx.plante.verdi(b.ord) && /–/.test(tekst)) t.classList.add('nx-ukjent');
      inn.appendChild(t);
    }
    d.appendChild(inn);
    ferdig(d, b, e, ctx);
    return d;
  }

  function bilde(e, ctx) {
    const b = bind(e, ctx), d = elem('div', 'nx-bilde');
    if (!b.vis) { d.style.display = 'none'; return d; }
    d.style.alignItems = flex(e.getAttribute('valign') || 'center'); d.style.justifyContent = flex(e.getAttribute('halign') || 'center');
    const i = bildeFor(b.image !== undefined ? b.image : ctx.sub(e.getAttribute('image')), ctx.filer);
    if (i) {
      const im = elem('img'); im.src = i.img; im.alt = ''; im.draggable = false;
      const n = tall(e.getAttribute('layout')), w = n[2] || i.w, h = n[3] || i.h, m = e.getAttribute('scale') || 'none';
      let sx = 1, sy = 1;
      if (m === 'fit') { sx = w / i.w; sy = h / i.h; }
      else if (m === 'fitRatio') sx = sy = Math.min(w / i.w, h / i.h);
      else if (m === 'fitWidth') sx = sy = w / i.w;
      else if (m === 'fitHeight') sx = sy = h / i.h;
      im.style.width = i.w * sx + 'px'; im.style.height = i.h * sy + 'px';
      d.appendChild(im);
    }
    ferdig(d, b, e, ctx);
    return d;
  }

  let gradNr = 0;
  function form(e, ctx) {
    const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('class', 'nx-form');
    const b = bind(e, ctx); if (!b.vis) { s.style.display = 'none'; return s; }
    const n = tall(e.getAttribute('geom')), t = e.tagName;
    let f, boks;
    if (t === 'Line') { f = document.createElementNS(SVGNS, 'line'); ['x1', 'y1', 'x2', 'y2'].forEach((k, i) => f.setAttribute(k, n[i] || 0)); boks = [Math.min(n[0], n[2]), Math.min(n[1], n[3]), Math.abs(n[2] - n[0]), Math.abs(n[3] - n[1])]; }
    else if (t === 'Rect') { f = document.createElementNS(SVGNS, 'rect'); ['x', 'y', 'width', 'height'].forEach((k, i) => f.setAttribute(k, Math.max(0, n[i] || 0))); boks = n; }
    else if (t === 'Ellipse') { f = document.createElementNS(SVGNS, 'ellipse'); f.setAttribute('cx', n[0] + n[2] / 2); f.setAttribute('cy', n[1] + n[3] / 2); f.setAttribute('rx', n[2] / 2); f.setAttribute('ry', n[3] / 2); boks = n; }
    else if (t === 'Polygon') { f = document.createElementNS(SVGNS, 'polygon'); f.setAttribute('points', n.join(' ')); boks = omriss(n); }
    else { f = document.createElementNS(SVGNS, 'path'); f.setAttribute('d', (e.getAttribute('geom') || '').replace(/^path\s*/, '')); boks = omriss(n); }
    const mal = (egen, std) => {
      const p = pensel(b[egen] !== undefined ? b[egen] : ctx.sub(e.getAttribute(egen)));
      if (!p) return std;
      if (!p.stopp) return p.css;
      const id = 'nxg' + (++gradNr), g = document.createElementNS(SVGNS, 'linearGradient'), r = p.vinkel * Math.PI / 180;
      const cx = boks[0] + boks[2] / 2, cy = boks[1] + boks[3] / 2, L = (Math.abs(boks[2] * Math.cos(r)) + Math.abs(boks[3] * Math.sin(r))) / 2 || 1;
      g.id = id; g.setAttribute('gradientUnits', 'userSpaceOnUse');
      g.setAttribute('x1', cx - L * Math.cos(r)); g.setAttribute('y1', cy + L * Math.sin(r)); g.setAttribute('x2', cx + L * Math.cos(r)); g.setAttribute('y2', cy - L * Math.sin(r));
      for (const [o, c] of p.stopp) { const x = document.createElementNS(SVGNS, 'stop'); x.setAttribute('offset', o + '%'); x.setAttribute('stop-color', c); g.appendChild(x); }
      s.appendChild(g); return `url(#${id})`;
    };
    const pen = e.getAttribute('pen') || '1.0';
    f.setAttribute('fill', t === 'Line' ? 'none' : mal('fill', 'none'));
    f.setAttribute('stroke', mal('stroke', t === 'Line' ? 'black' : 'none'));
    f.setAttribute('stroke-width', tall(pen)[0] || 1);
    f.setAttribute('stroke-linecap', /capRound/.test(pen) ? 'round' : /capSquare/.test(pen) ? 'square' : 'butt');
    f.setAttribute('stroke-linejoin', /joinRound/.test(pen) ? 'round' : /joinBevel/.test(pen) ? 'bevel' : 'miter');
    const strek = /dash\(([^)]+)\)/.exec(pen); if (strek) f.setAttribute('stroke-dasharray', tall(strek[1]).join(' '));
    s.appendChild(f);
    if (boks) s.dataset.boks = boks.map(x => Math.round(x * 10) / 10).join(',');
    return s;
  }
  const omriss = (n) => { const x = n.filter((_, i) => i % 2 === 0), y = n.filter((_, i) => i % 2 === 1); return [Math.min(...x), Math.min(...y), Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)]; };

  function lerret(e, ctx, topp) {
    const ytre = elem('div', 'nx-canvas'), inn = elem('div', 'nx-flate');
    const [w, h] = tall(e.getAttribute('viewSize')).length >= 2 ? tall(e.getAttribute('viewSize')) : [100, 100];
    ytre.style.justifyContent = flex(e.getAttribute('halign') || 'center') === 'stretch' ? 'flex-start' : flex(e.getAttribute('halign') || 'center');
    ytre.style.alignItems = flex(e.getAttribute('valign') || 'center') === 'stretch' ? 'flex-start' : flex(e.getAttribute('valign') || 'center');
    const bg = pensel(e.getAttribute('background')); if (bg) ytre.style.background = bg.css;
    inn.style.width = w + 'px'; inn.style.height = h + 'px';
    if (ctx.boks) {                                            // inside an include or a cell with a size of its own
      const [bw, bh] = ctx.boks, m = e.getAttribute('scale') || 'none', mn = Number(e.getAttribute('minScaleFactor') || 0), mx = Number(e.getAttribute('maxScaleFactor') || 0) || Infinity;
      const k = (x) => Math.max(mn, Math.min(x, mx));
      const s = m === 'fitRatio' ? k(Math.min(bw / w, bh / h)) : m === 'fitWidth' ? k(bw / w) : m === 'fitHeight' ? k(bh / h) : 1;
      if (s !== 1) inn.style.transform = `scale(${s})`;
    }
    const under = {...ctx, boks: null};
    let nr = 0;
    for (const c of e.children) {
      if (/^(LayerTag|WsAnnotation)$/.test(c.tagName) || c.tagName === 'layers' || /Binding$/.test(c.tagName)) continue;
      const d = tegn(c, {...under, boks: (n => n.length >= 4 ? [n[2], n[3]] : null)(tall(c.getAttribute('layout')))});
      if (!d) { nr++; continue; }
      if (!c.hasAttribute('layout') && /^(Bound)?Label$|Pane$|^PxInclude$/.test(c.tagName)) {                 // no place given: it fills the canvas
        d.style.position = 'absolute'; d.style.left = d.style.top = '0'; d.style.width = d.style.height = '100%';
      }
      if (c.hasAttribute('layout') && d.tagName !== 'svg') {
        const n = tall(c.getAttribute('layout'));
        Object.assign(d.style, {position: 'absolute', left: n[0] + 'px', top: n[1] + 'px', width: n[2] + 'px', height: n[3] + 'px'});
        d.classList.add('nx-barn');
      }
      if (topp) { d.nxEl = c; d.classList.add('nx-del'); }
      inn.appendChild(d); nr++;
    }
    if (topp) { ytre.nxEl = e; ytre.classList.add('nx-topp'); }
    ytre.appendChild(inn);
    const b = bind(e, ctx); if (!b.vis) ytre.style.display = 'none';
    return ytre;
  }

  function rutenett(e, ctx) {
    const d = elem('div', 'nx-grid'), g = elem('div', 'nx-grid-inn');
    d.style.alignItems = flex(e.getAttribute('valign') || 'center') === 'stretch' ? 'flex-start' : flex(e.getAttribute('valign') || 'center');
    d.style.justifyContent = flex(e.getAttribute('halign') || 'center') === 'stretch' ? 'flex-start' : flex(e.getAttribute('halign') || 'center');
    const barn = [...e.children].filter(c => !/Binding$|^LayerTag$|^WsAnnotation$/.test(c.tagName));
    const ut = barn.map(c => tegn(c, {...ctx, boks: null})).filter(Boolean);
    const synlige = ut.filter(x => x.style.display !== 'none').length;
    const kol = Math.max(1, Math.min(tall(e.getAttribute('columnCount'))[0] || 2, synlige || 1));
    const strekk = Number(e.getAttribute('stretchColumn') ?? -1);
    g.style.gridTemplateColumns = strekk >= 0 && strekk < kol ? [...Array(kol)].map((_, i) => i === strekk ? '1fr' : 'auto').join(' ')
      : `repeat(${kol}, ${e.getAttribute('uniformColumnWidth') === 'true' ? '1fr' : 'auto'})`;
    if (strekk >= 0) g.style.flex = '0 0 100%';
    g.style.columnGap = Math.max(0, Number(e.getAttribute('columnGap') ?? 3)) + 'px';
    const rg = Number(e.getAttribute('rowGap') ?? 3); g.style.rowGap = Math.max(0, rg) + 'px';
    const cg = Number(e.getAttribute('columnGap') ?? 3);
    if (e.getAttribute('uniformRowHeight') === 'true') g.style.gridAutoRows = '1fr';
    const ka = flex(e.getAttribute('columnAlign') || 'left'), ra = flex(e.getAttribute('rowAlign') || 'center');
    ut.forEach((x, i) => {
      const c = elem('div', 'nx-celle'); c.style.justifyContent = ka; c.style.alignItems = ra;
      if (x.style.display === 'none') c.style.display = 'none';
      if (rg < 0 && i >= kol) c.style.marginTop = rg + 'px';
      if (cg < 0 && i % kol) c.style.marginLeft = cg + 'px';
      if (ka === 'stretch') x.style.flex = '1 1 100%';
      c.appendChild(x); g.appendChild(c);
    });
    const bg = pensel(e.getAttribute('background')); if (bg) d.style.background = bg.css;
    d.appendChild(g);
    const b = bind(e, ctx); if (!b.vis) d.style.display = 'none';
    return d;
  }

  const LENGDE = (s, std) => { if (!s) return std; if (s === 'pref') return {e: 'pref'}; const n = tall(s)[0]; return {e: s.includes('%') ? '%' : 'px', v: n}; };
  function flyt(e, ctx) {
    const d = elem('div', 'nx-flyt'), hg = Number(e.getAttribute('hgap') ?? 4), vg = Number(e.getAttribute('vgap') ?? 4);
    const bg = pensel(e.getAttribute('background')); if (bg) d.style.background = bg.css;
    const fyll = e.getAttribute('align') === 'fill';
    const inn = elem('div', 'nx-flyt-inn'); inn.style.margin = `-${vg / 2}px -${hg / 2}px`;
    inn.style.justifyContent = {right: 'flex-end', center: 'center'}[e.getAttribute('align')] || 'flex-start';
    inn.style.alignItems = flex(e.getAttribute('rowAlign') || 'center');
    let i = 0;
    for (const c of e.children) {
      if (/Binding$|^LayerTag$/.test(c.tagName)) continue;
      const x = tegn(c, {...ctx, boks: null}); if (!x) continue;
      if (i++ && c.getAttribute('forceNewRow') === 'true') inn.appendChild(elem('div', 'nx-brudd'));
      const v = elem('div', 'nx-flytbarn'); v.style.padding = `0 ${hg / 2}px`; v.style.margin = `${vg / 2}px 0`;
      if (c.tagName === 'ResponsivePane') {
        const mx = LENGDE(c.getAttribute('maxWidth'), {e: 'pref'}), mn = LENGDE(c.getAttribute('minWidth'), {e: 'px', v: 20});
        v.style.flexBasis = mx.e === 'px' ? mx.v + 'px' : mx.e === '%' ? mx.v + '%' : 'auto';
        if (mx.e === 'px') v.style.maxWidth = mx.v + 'px';
        if (mx.e === '%') v.style.maxWidth = mx.v + '%';
        if (fyll && mx.e === '%') v.style.flexGrow = '1';
        v.style.minWidth = mn.e === 'px' ? mn.v + 'px' : mn.e === '%' ? mn.v + '%' : 'min-content';
        v.nxEl = c; v.classList.add('nx-panel');
      }
      if (x.style.display === 'none') v.style.display = 'none';
      v.appendChild(x); inn.appendChild(v);
    }
    d.appendChild(inn);
    return d;
  }

  function ramme(e, ctx) {
    const d = elem('div', 'nx-ramme'), inn = elem('div', 'nx-ramme-inn');
    inn.style.margin = kanter(e.getAttribute('margin')).map(x => x + 'px').join(' ');
    inn.style.padding = kanter(e.getAttribute('padding'), [10, 10, 10, 10]).map(x => x + 'px').join(' ');
    const b = /^\s*([\d.]+)\s+(\w+)\s+(\S+)/.exec(e.getAttribute('border') || '');
    if (b && b[2] !== 'none' && b[3] !== 'null') inn.style.border = `${b[1]}px ${b[2]} ${b[3]}`;
    const f = pensel(e.getAttribute('fill')); if (f) inn.style.background = f.css;
    const etk = [...e.children].find(c => c.getAttribute('name') === 'label');
    if (etk) { const l = tegn(etk, {...ctx, boks: null}); if (l) { l.classList.add('nx-ramme-etikett'); inn.appendChild(l); } }
    for (const c of e.children) { if (c === etk || /Binding$|^LayerTag$/.test(c.tagName)) continue; const x = tegn(c, {...ctx, boks: null}); if (x) inn.appendChild(x); }
    if (e.querySelector(':scope > CanvasPane > WebWidget[js*="shadowFloatingCard"]')) inn.classList.add('nx-kort');
    d.appendChild(inn);
    const s = bind(e, ctx); if (!s.vis) d.style.display = 'none';
    return d;
  }

  const kommentar = (t) => { const s = elem('span', 'nx-merknad'); s.textContent = t; return s; };
  function graf(e, ctx) {
    // the chart itself is made by the station out of its histories: here its frame, and what it will show
    const d = elem('div', 'nx-graf'), n = tall(e.getAttribute('preferredSize'));
    d.style.height = (n[1] || 300) + 'px';
    const farger = ['#1e90ff', '#ff8c00', '#2e9e4f', '#c0392b', '#8e6bbf', '#7f8c8d', '#e3b341', '#16a3a3'];
    const r_ = [...e.querySelectorAll('WbViewBinding')].map(b => losOrd(ctx.sub(b.getAttribute('ord')), ctx)).filter(r => r.abs && r.finnes);
    const navn = r_.map(r => { const s = r.abs.split('/').filter(Boolean).map(dek); return (r.punkt && r.punkt.b) || s.slice(-2).join(' '); });
    d.nxSer = r_.map((r, i) => ({abs: r.abs, farge: farger[i % farger.length]}));                         // for whoever has seen what they have been
    const t = elem('b'); t.textContent = [...e.children].find(c => c.getAttribute('name') === 'title')?.getAttribute('value') || ''; d.appendChild(t);
    const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('viewBox', '0 0 100 100');
    for (let i = 0; i <= 5; i++) { const l = document.createElementNS(SVGNS, 'line'); l.setAttribute('x1', 0); l.setAttribute('x2', 100); l.setAttribute('y1', i * 20); l.setAttribute('y2', i * 20); s.appendChild(l); }
    const f = elem('div', 'nx-graf-felt'); f.appendChild(s); d.appendChild(f);
    const l = elem('div', 'nx-graf-navn');
    navn.forEach((x, i) => { const r = elem('span'); const m = elem('i'); m.style.background = farger[i % farger.length]; r.append(m, document.createTextNode(x)); l.appendChild(r); });
    d.append(l, kommentar(navn.length ? T('Kurvene tegnes av loggene i stasjonen', 'The curves are drawn from the histories in the station') : T('Ingen logger er koblet til', 'No histories are bound')));
    return d;
  }
  function dagsplan(e, ctx) {
    // Today, from midnight to midnight: the hours it is on in the colour the page gives them, and what it is now over them.
    const d = elem('div', 'nx-dag'), topp = elem('div', 'nx-dag-tid'), r = elem('div', 'nx-dag-timer');
    const b = [...e.children].find(c => c.tagName === 'WbViewBinding'), o = b ? losOrd(ctx.sub(b.getAttribute('ord')), ctx) : {}, u = o.abs && ctx.plante.urDag ? ctx.plante.urDag(o.abs) : null;
    topp.textContent = u ? u.tekst : T('Hentes fra tidsplanen i stasjonen', 'Comes from the schedule in the station');
    const f = pensel(e.getAttribute('foreground')); if (f) { topp.style.background = f.css; d.style.setProperty('--nx-dag', f.css); }
    for (let t = 0; t < 24; t++) { const s = elem('span'); s.textContent = t; r.appendChild(s); }
    for (const x of u ? u.deler : []) { const i = elem('i'); i.style.left = x.fra / 14.4 + '%'; i.style.width = (x.til - x.fra) / 14.4 + '%'; i.style.opacity = x.lys; i.title = x.ord; r.appendChild(i); }
    d.append(topp, r);
    if (o.abs) { d.dataset.ord = o.abs; d.nxKlikk = {art: 'popup', r: o, raa: o.ord}; d.classList.add('nx-klikk'); }
    return d;
  }

  function inkluder(e, ctx) {
    const d = elem('div', 'nx-inc'), o = nokkel(ctx.sub(e.getAttribute('ord')));
    const b = bind(e, ctx);
    if (!o) { d.classList.add('nx-klikkflate'); ferdig(d, b, e, ctx); return d; }
    const dok = filDok(o, ctx.filer) || lager.xml.get(o);
    if (!dok) { d.classList.add('nx-savnet'); d.title = T('Finner ikke ', 'Cannot find ') + o; return d; }
    const vars = {};
    for (const kv of (e.getAttribute('variables') || '').split('|')) {
      const i = kv.indexOf('='); if (i < 0) continue;
      const v = kv.slice(i + 1).replace(/^s:/, '');
      vars[kv.slice(0, i)] = /^\$\(/.test(v) ? ctx.sub(v) : dek(ctx.sub(v));
    }
    // px properties: <String name="LV" value="LV40"/> on the include goes to the targets the file lists
    const maal = new Map();
    for (const c of e.children) {
      if (/Binding$/.test(c.tagName)) continue;
      const p = [...dok.querySelectorAll('properties > property')].find(x => x.getAttribute('name') === c.getAttribute('name'));
      if (p) for (const t of p.querySelectorAll('target')) maal.set(t.getAttribute('ord').replace(/^slot:/, ''), ctx.sub(c.getAttribute('value') || ''));
    }
    const sub = (s) => s == null ? s : String(s).replace(/\$\((\w+)\)/g, (_, k) => vars[k] ?? '');
    const rot = dok.querySelector('content')?.firstElementChild;
    if (!rot) return d;
    const kopi = maal.size ? rot.cloneNode(true) : rot;
    for (const [sti, v] of maal) {
      const deler = sti.split('/'), egen = deler.pop();
      let n = kopi;
      for (const x of deler) n = n && [...n.children].find(c => c.getAttribute('name') === x);
      if (n) n.setAttribute(egen, v);
    }
    const n = tall(e.getAttribute('layout'));
    const under = {...ctx, sub, dybde: ctx.dybde + 1, boks: n.length >= 4 ? [n[2], n[3]] : ctx.boks, inc: o};
    const x = ctx.dybde < 5 ? tegn(kopi, under) : null;
    if (x) { d.appendChild(x); if (n.length < 4 && !ctx.boks) d.classList.add('nx-inc-fri'); }
    if (vars.slotPath) { const r = losOrd(vars.slotPath, ctx); if (r.abs) d.dataset.ord = r.abs; }
    return d;
  }

  function ferdig(d, b, e, ctx) {
    if (b.tips) d.title = b.tips;
    if (b.ord) d.dataset.ord = b.ord;
    if (b.brutt) d.dataset.brutt = b.brutt;
    const k = b.klikk.find(x => x.art === 'lenke') || b.klikk[0];
    const h = e.getAttribute('hyperlink') || e.querySelector(':scope > [hyperlink]')?.getAttribute('hyperlink');
    if (k || (h && h !== 'null')) {
      d.classList.add('nx-kan-klikkes');
      d.nxKlikk = k || {art: 'lenke', r: losOrd(ctx.sub(h), ctx), raa: h};
    }
    const mus = e.getAttribute('mouseOver'); if (mus && mus !== 'none') d.classList.add('nx-mus-' + mus);
  }

  function tegn(e, ctx) {
    switch (e.tagName) {
      case 'CanvasPane': return lerret(e, ctx, ctx.dybde === 0);
      case 'Label': case 'BoundLabel': case 'LocalizableLabel': case 'HyperlinkLabel': return etikett(e, ctx);
      case 'ImageButton': case 'ToggleButton': case 'Button': case 'SaveButton': case 'RefreshButton': case 'BackButton': case 'HyperlinkButton': case 'ActionButton': return etikett(e, ctx, true);
      case 'Picture': return bilde(e, ctx);
      case 'Line': case 'Rect': case 'Polygon': case 'Path': case 'Ellipse': return form(e, ctx);
      case 'PxInclude': return inkluder(e, ctx);
      case 'GridPane': return rutenett(e, ctx);
      case 'FlowPane': return flyt(e, ctx);
      case 'BorderPane': return ramme(e, ctx);
      case 'WebWidget': {
        const js = e.getAttribute('js') || '';
        if (/ChartWidget/i.test(js)) return graf(e, ctx);
        if (/WeatherWidget/i.test(js)) { const d = elem('div', 'nx-vaer'); d.textContent = T('Været vises her i stasjonen.', 'The weather is shown here in the station.'); return d; }
        const d = elem('div', 'nx-usynlig'); return d;
      }
      case 'CurrentDaySummary': return dagsplan(e, ctx);
      case 'GenericFieldEditor': { const d = elem('div', 'nx-lab nx-felt'), b = bind(e, ctx); if (!b.vis) d.style.display = 'none'; const f = e.querySelector('WbFieldEditorBinding'); const r = f ? losOrd(ctx.sub(f.getAttribute('ord')), ctx) : {}; const v = r.abs && ctx.plante.verdi(r.abs); d.textContent = v ? v.tekst : '–'; return d; }
      case 'Bargraph': {
        const b = bind(e, ctx), d = elem('div', 'nx-soyle');
        // the value, the ends of the scale and the colour can each come from a point of its own
        const fra = (navn) => { const x = [...e.querySelectorAll('ValueBinding')].find(q => q.querySelector(`[name="${navn}"]`)); return x ? tallPaa(x, ctx) : NaN; };
        const n = fra('value'), eller = (x, y) => isNaN(x) ? y : x;
        const a = eller(fra('min'), Number(e.getAttribute('min') || 0)), z = eller(fra('max'), Number(e.getAttribute('max') || 100));
        const flate = pensel(e.getAttribute('background')); d.style.background = flate ? flate.css : e.getAttribute('background') === 'null' ? 'transparent' : '#ececec';
        const farge = b.fill || (pensel(e.getAttribute('fill')) || {css: '#404040'}).css, staar = e.getAttribute('orientation') !== 'horizontal';          // a bar stands unless something else is said
        d.classList.toggle('staar', staar);
        if (isNaN(n) && flate) d.style.background = '#ececec';                 // no value yet: an empty bar, not a full one
        if (!isNaN(n)) { const i = elem('i'); i.style.cssText = `${staar ? 'height' : 'width'}:${Math.max(0, Math.min(100, (n - a) / (z - a || 1) * 100))}%;background:${farge}`; d.appendChild(i); }
        if (!b.vis) d.style.display = 'none';
        return ferdig(d, b, e, ctx) || d;
      }
      case 'EdgePane': {
        const d = elem('div', 'nx-kant'), midt = elem('div', 'nx-kant-midt');
        const f = (n) => { const c = [...e.children].find(x => x.getAttribute('name') === n); return c ? tegn(c, {...ctx, boks: null}) : null; };
        const t = f('top'), v = f('left'), m = f('center'), h = f('right'), b = f('bottom');
        if (t) d.appendChild(t); [v, m, h].forEach((x, i) => { if (x) { if (i === 1) x.classList.add('nx-kant-senter'); midt.appendChild(x); } }); d.appendChild(midt); if (b) d.appendChild(b);
        return d;
      }
      case 'ResponsivePane': case 'ScrollPane': case 'ConstrainedPane': case 'TransformPane': case 'LabelPane': case 'TabbedPane': case 'SplitPane': case 'ExpandablePane': {
        const d = elem('div', e.tagName === 'ScrollPane' ? 'nx-rull' : 'nx-pane');
        const bg = pensel(e.getAttribute('viewportBackground')); if (bg) d.style.background = bg.css;
        for (const c of e.children) { if (/Binding$|^LayerTag$/.test(c.tagName)) continue; const x = tegn(c, {...ctx, boks: null}); if (x) d.appendChild(x); }
        const b = bind(e, ctx); if (!b.vis) d.style.display = 'none';
        return d;
      }
      default: {
        if (/Binding$|^(LayerTag|WsAnnotation|layers|Brush|Image|String|Boolean|Double|Integer|Ord|Font)$/.test(e.tagName)) return null;
        if (!e.children.length) return null;
        const d = elem('div', 'nx-pane'); for (const c of e.children) { const x = tegn(c, {...ctx, boks: null}); if (x) d.appendChild(x); } return d;
      }
    }
  }

  /* The page as DOM. side: {doc, base, filer}, plante as above. */
  function vis(side, plante) {
    const rot = side.doc.querySelector('px > content, content')?.firstElementChild;
    const d = elem('div', 'nx-side');
    if (!rot) return d;
    const ctx = {base: side.base || '', filer: side.filer || {}, plante, sub: (s) => s, dybde: 0, boks: null};
    const x = tegn(rot, ctx);
    if (x) d.appendChild(x);
    return d;
  }

  return {vis, forbered, parse, dek, tall, losOrd, bildeFor, dok, lager, pensel};
})();
