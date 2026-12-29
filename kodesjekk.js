// Reads all of the pages' JavaScript as structure and looks for four mistakes that are not seen until something goes wrong at the wrong moment.
//   node --expose-internals kodesjekk.js      prints JSON, used by selvtest_runde.py, which holds the list of places that have been looked at
// ruter  a call to an address the server does not have, or with another method than it has
// knapp  a button that stays dead when the call after it throws
// usett  a call that changes something, whose answer is not looked at
// side   an answer to bogSpor put on the page or the plant that is open now, without asking whether it is still the one it was made for
// adr    something a module keeps by address for as long as the page is open, and that glemAdresse in app.js does not know of
// sent   a late answer that is put into the page without asking whether what it was asked for is still the one that is open
'use strict';
const acorn = require('internal/deps/acorn/acorn/dist/acorn'), fs = require('fs'), path = require('path'), R = __dirname;
const les = (f) => fs.readFileSync(path.join(R, f), 'utf8').replace(/\r\n/g, '\n');
const filer = ['app.js', ...fs.readdirSync(path.join(R, 'js')).filter((f) => /\.js$/.test(f)).map((f) => 'js/' + f), 'nabe_mobil.html', 'nabe_del.html', 'index.html'];
const barn = (n) => { const u = []; for (const k in n) { const v = n[k]; if (Array.isArray(v)) u.push(...v.filter((x) => x && x.type)); else if (v && v.type) u.push(v); } return u; };
const erF = (n) => /Function/.test(n.type);
const ut = {ruter: [], knapp: [], usett: [], sent: [], side: [], adr: [], funksjoner: 0, kall: 0};

const ruter = [];
for (const f of fs.readdirSync(R).filter((x) => /\.py$/.test(x) && !/^selvtest/.test(x)))
  for (const m of les(f).matchAll(/@\w+\.(get|post|put|delete|websocket)\(\s*["']([^"']+)["']/g))
    ruter.push([m[1].toUpperCase(), new RegExp('^' + m[2].replace(/\{[^}]*:path\}/g, '.+').replace(/\{[^}]+\}/g, '[^/]+') + '$')]);

// The address of a call, with X1 where something is put in
function str(n) {
  if (!n) return null;
  if (n.type === 'Literal') return typeof n.value === 'string' ? n.value : null;
  if (n.type === 'TemplateLiteral') return n.quasis.map((q) => q.value.cooked).join('X1');
  if (n.type !== 'BinaryExpression' || n.operator !== '+') return null;
  const a = str(n.left), b = str(n.right);
  return a === null && b === null ? null : (a ?? 'X1') + (b ?? 'X1');
}
const stier = (n) => (n && n.type === 'ConditionalExpression' ? [...stier(n.consequent), ...stier(n.alternate)] : [str(n)].filter((x) => x && /^\/api\b/.test(x)));

for (const fil of filer) {
  let src = les(fil);
  if (/html$/.test(fil)) src = src.replace(/^[\s\S]*?<script[^>]*>|<\/script>[\s\S]*?(<script[^>]*>|$)/g, (m) => m.replace(/[^\n]/g, ' '));
  const tre = acorn.parse(src, {ecmaVersion: 'latest', allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true});
  const linje = (p) => src.slice(0, p).split('\n').length, tekst = (n) => src.slice(n.start, n.end);

  const rute = (n) => {
    const c = n.callee, navn = c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' ? c.property.name : '', b = n.arguments[1], bt = b ? tekst(b) : '';
    for (const s of stier(n.arguments[0])) {
      ut.kall++;
      let met = null;
      if (/^(fetch|hentMedFrist)$/.test(navn)) met = /method:\s*['"](\w+)/.exec(bt)?.[1] || (/method:/.test(bt) || (b && b.type === 'Identifier') ? null : 'GET');
      else if (/^(api|apiOk)$/.test(navn) && fil !== 'nabe_mobil.html') met = 'POST';
      else if (/^(api|api2|apiSvar)$/.test(navn)) met = !b || bt === 'undefined' ? 'GET' : b.type === 'ConditionalExpression' ? null : 'POST';
      const treff = ruter.filter((r) => r[1].test(s.split(/[?#]/)[0]));
      if (!treff.length && /X1$|^\/api\/$/.test(s) && ruter.some((r) => r[1].source.replace(/\\/g, '').startsWith('^' + s.replace(/X1$/, '')))) continue;      // the end of it is put together
      if (!treff.length) ut.ruter.push(`${fil}:${linje(n.start)} ${s} finnes ikke`);
      else if (met && !treff.some((r) => r[0] === met)) ut.ruter.push(`${fil}:${linje(n.start)} ${met} ${s}, serveren har ${treff.map((r) => r[0])}`);
    }
  };

  const funksjon = (f, navn) => {
    if (!f.async) return;
    ut.funksjoner++;
    const lok = new Set(), kall = [], venter = [], sett = [], hvem = `${fil} ${navn}`;
    const gaa = (n, tru, over) => {
      if (n !== f && erF(n) && n.async) return;
      if (n.type === 'VariableDeclarator') (tekst(n.id).match(/[A-Za-z_$][\w$]*/g) || []).forEach((x) => lok.add(x));
      if (n.type === 'AwaitExpression') {
        const t = tekst(n);
        if (!tru && !/\.catch\(|^await (nabeBekreft|nabeSpor|nabeDialog|new Promise|vent|sov)\b/.test(t)) venter.push(n.start);
        if (/\b(api|api2|apiOk|apiSvar|fetch|post|hentMedFrist|spor)\(/.test(t)) kall.push({s: n.start, e: n.end, t, tru: tru || /\.catch\(/.test(t)});
        if (over && over.type === 'ExpressionStatement' && /^await api2?\(|^await apiSvar\([^)]*,/.test(t)) ut.usett.push(hvem);
      }
      if (n.type === 'AssignmentExpression') { const v = tekst(n.left); sett.push({p: n.start, e: n.end, v, rot: v.match(/^[\w$]+/)?.[0]}); }
      if (n.type === 'TryStatement') { gaa(n.block, true, n); if (n.handler) gaa(n.handler, tru, n); if (n.finalizer) gaa(n.finalizer, tru, n); return; }
      barn(n).forEach((b) => gaa(b, tru, n));
    };
    gaa(f.body, false, f);
    const kropp = tekst(f);
    if (!/finally/.test(kropp)) for (const m of kropp.matchAll(/\.disabled = true/g))
      if (venter.some((p) => p > f.start + m.index)) { ut.knapp.push(hvem); break; }
    const spurt = kropp.search(/await bogSpor\(/), etter = spurt < 0 ? '' : kropp.slice(spurt).replace(/^[^\n]*/, '');
    if (/\bNN\.side\b|\bBOG\.(svar|fasit) = |\bRT\.svar = |\bnnLeggTil\(|assign\(BOG\.svar/.test(etter) && !/nnBladd\(|BOG\.skift [!=]== skift|bilder !== bilder|mitt !== /.test(etter)) ut.side.push(hvem);
    for (const k of kall) {
      const arg = k.t.replace(/'[^']*'/g, "''"), av = (arg.match(/\{[\s\S]*|encodeURIComponent\([^)]*\)|\$\{[^}]*\}/) || [''])[0].replace(/[A-Za-z_]\w*\s*:/g, '');
      const hengerPaa = (av.match(/[A-Za-z_$][\w$.]*/g) || []).filter((x) => !/^(method|headers|body|JSON|cache|Content|encodeURIComponent|application|json|true|false|null|await|r|const|catch|return|stringify|POST|Type)/.test(x));
      if (!hengerPaa.length) continue;
      const her = sett.filter((s) => (s.p >= k.e || (s.p <= k.s && s.e >= k.e)) && !lok.has(s.rot) && s.rot !== 'this'
        && (/innerHTML|textContent/.test(s.v) || !/\./.test(s.v) || /^(S|BOG|nabo|K|F|L|KT|MB)\./.test(s.v)));
      if (her.length && !/if \([^)]*(!==|staarPaa|gjelder|videre|her\(|staar\(|gammel\(|=== nr)/.test(src.slice(k.e, f.end).slice(0, 900))) { ut.sent.push(hvem); break; }
    }
  };
  if (/^(app|js\/nabe-).*\.js$/.test(fil)) for (const m of src.matchAll(/^(?:  )?(?:const|let) .*$/gm)) for (const d of m[0].matchAll(/([A-Za-z_$][\w$]*) = (perAdr\()?new (?:Map|Set)\(\)/g))
    if (!d[2] && new RegExp('(^|[^\\w$.])' + d[1].replace(/\$/g, '\\$') + '\\.(set|add)\\((`\\$\\{(ip|adr|a|d\\.address|p\\.address|w\\.ip)\\}|ip\\b|adr\\b|d\\.address|w\\.ip|nk\\(|nokkel\\(|nokkelFor\\()').test(src)) ut.adr.push(`${fil} ${d[1]}`);
  const alt = (n, o) => {
    if (n.type === 'CallExpression') rute(n);
    if (erF(n)) funksjon(n, (n.id && n.id.name) || (o && o.type === 'VariableDeclarator' && o.id.name) || (o && o.type === 'Property' && (o.key.name || o.key.value)) || (o && o.type === 'AssignmentExpression' && tekst(o.left).slice(0, 40)) || '?');
    barn(n).forEach((b) => alt(b, n));
  };
  alt(tre, null);
}
for (const k of ['ruter', 'knapp', 'usett', 'sent', 'side', 'adr']) ut[k] = [...new Set(ut[k])].sort();
console.log(JSON.stringify(ut));
