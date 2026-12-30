"""Checks that need neither a server nor a browser: the history, how names are read, schedules and machine numbers, locked and drawn PDFs,
rooms found on a floor plan, and pictures fitted to the plant. Every name here is made up."""
import hashlib
import json
import os
import re
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

HER = Path(__file__).parent
_PAD = bytes.fromhex("28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A")


def _node(kode: str):
    r = subprocess.run(["node", "-"], input=kode, cwd=HER, capture_output=True, text=True, encoding="utf-8", timeout=60)
    try:
        return json.loads(r.stdout)
    except ValueError:
        return {"feil": (r.stderr or r.stdout)[-300:]}


def _filer(sjekk) -> None:
    """What NABE writes for Excel. A mark like -RT401 is a sum to it, and the name of the point was shown as 0."""
    import ast
    import math as _m
    from typing import Any, List, Tuple
    r = _node(r"""
const s = require('fs').readFileSync('app.js', 'utf8'), a = s.indexOf('const filNavn');
const [f, c] = new Function(s.slice(a, s.indexOf('\nconst tusen', a)) + '; return [filCelle, csvCeller];')();
const N = ['-RT401', '=360.001-RT401', '+RT4;1', '-3,5', '- ikke i bruk "x"', 'vanlig', '-', '5" rør'];
console.log(JSON.stringify({ut: N.slice(0, 4).map(f), like: JSON.stringify(c(N.map(f).join(';'))) === JSON.stringify(N), tab: c('a\t5" rør\t"b;c"', '\t')}));
""")
    sjekk("fil: et merke som begynner med = + eller - står som det er i Excel, og leses likt inn igjen", r.get("ut") == ['"=""-RT401"""', '"=""=360.001-RT401"""', '"=""+RT4;1"""', '"-3,5"'] and r.get("like") is True and r.get("tab") == ["a", '5" rør', "b;c"], str(r))
    ns = {"re": re, "math": _m, "Any": Any, "List": List, "Tuple": Tuple}
    kilde = (HER / "server.py").read_text(encoding="utf-8")
    for n in ast.parse(kilde).body:
        if isinstance(n, ast.FunctionDef) and n.name in ("_opptak_hode", "_opptak_navn", "_opptak_celle"):
            exec(ast.get_source_segment(kilde, n), ns)
    h = ns["_opptak_hode"]([("-RT401", "°C", "a"), ("RT401", "", "a"), ("RT401", "", "b")])
    sjekk("opptak: to punkter med samme navn er to kolonner, også når fila leses igjen", h == ['="-RT401 (°C)"', "RT401 [a]", "RT401 [b]"] and ns["_opptak_navn"]("Tid;" + ";".join(h)) == ["-RT401 (°C)", "RT401 [a]", "RT401 [b]"]
          and ns["_opptak_navn"]("Tid;A;A") == ["A", "A (2)"], str(h))
    c = [ns["_opptak_celle"](v) for v in (21.299999237, .0004, 0.0, float("nan"), None, "active")]
    sjekk("opptak: små tall blir ikke 0, og det som ikke er et tall, står tomt", c == ["21,3", "0,0004", "0", "", "", "active"], str(c))


def _protokoll(sjekk) -> None:
    """What was ticked off belongs to the row and the device it was ticked off for, and the copy can be opened."""
    r = _node(r"""
const lager = {}, vm = require('vm'), ls = {getItem: (k) => (k in lager ? lager[k] : null), setItem: (k, v) => { lager[k] = String(v); }, removeItem: (k) => { delete lager[k]; }};
const c = {window: {}, S: {activeDev: {device_instance: 1, object_name: 'A'}, points: [], devices: []}, SPRAAK: 'no', T: (a) => a, verdiOrd: (p) => String(p.value), flaggene: () => [], localStorage: ls, $: () => null, fetch: async () => ({json: async () => ({status: 'error'})})};
vm.createContext(c); vm.runInContext(require('fs').readFileSync('js/nabe-igang.js', 'utf8'), c); const I = c.window.nabeIgang, ut = {};
const rad = (nr, system) => ({rad: nr, system, komp: 'Temp', plass: '', funk: '', modul: '', kanal: ''}), felt = (f, nr, x) => (f.find((q) => q.rad === nr && q.felt === x) || {}).verdi || '';
const bygg = (rr, s) => I.byggFyll(rr.map((p) => ({prot: p, p: {name: p.system, value: 99, objid: p.system}, art: 'ok'})), {sign: 'MaLi'}, 'X', s), t = 1700000000, sj = {'p|X|6': {s: 'ok', v: '20', t, n: ''}};
let f = bygg([rad(5, 'RT400'), rad(6, 'RT500')], sj); ut.en = [felt(f, 5, 'io'), felt(f, 6, 'io'), felt(f, 6, 'testet')];
f = bygg([rad(5, 'RT400'), rad(6, 'RT401'), rad(7, 'RT500')], sj); ut.to = [felt(f, 5, 'io'), felt(f, 6, 'io'), felt(f, 7, 'io')];
f = bygg([rad(5, 'RT400')], {'p|X|5': {s: 'avvik', v: '12', t, n: 'x'}}); ut.avvik = [felt(f, 5, 'testet'), /: 12 \(RT400\)$/.test(felt(f, 5, 'intern'))];
(async () => { lager['nabe.igang.1'] = JSON.stringify({sjekk: {a: 1}}); await I.hentFram(); ut.arvet = I.tilstand().sjekk; c.S.activeDev = {device_instance: 1, object_name: 'B'}; await I.hentFram(); ut.annet = I.tilstand().sjekk; console.log(JSON.stringify(ut)); })();
""")
    sjekk("igangkjøring: en ny rad i protokollen flytter ikke avkryssingen til naboraden", r.get("en") == ["", "OK", "14.11.2023/MaLi"] and r.get("to") == ["", "", "OK"], str(r))
    sjekk("igangkjøring: datoen og verdien er fra da punktet ble krysset av, også for avvik", r.get("avvik") == ["14.11.2023/MaLi", True], str(r))
    sjekk("igangkjøring: to enheter med samme nummer deler ikke avkryssing, og den gamle følger med", r.get("arvet") == {"a": 1} and r.get("annet") == {}, str(r))
    r = _node(r"""
const s = require('fs').readFileSync('app.js', 'utf8'), a = s.indexOf('async function svarerNaa'); let svar = {}, spurt = [], past = false;
const P = (o, v, t) => ({objid: o, value: v, _t: t}), S = {activeDev: {address: 'a'}, pointIndex: new Map([P('gml', 1, 1), P('ny', 2, Date.now()), P('taus', 3, 1)].map((p) => [p.objid, p]))};
const f = new Function('S', 'api', 'iFortid', 'taGrunn', s.slice(a, s.indexOf('\nasync function refreshMany', a)) + '; return svarerNaa;')(S, async (p, b) => { spurt.push(b.targets.a.join()); if (svar === null) throw new Error(); return {values: {a: svar}}; }, () => past, () => {});
(async () => { svar = {gml: 21, taus: null}; const u = [...await f(['gml', 'ny', 'taus'])].sort().join(), v = S.pointIndex.get('gml').value, sp = spurt.join('/'); S.pointIndex.get('gml')._t = 1; svar = null; const feil = (await f(['gml'])).size; past = true; console.log(JSON.stringify([u, v, sp, feil, (await f(['ny'])).size])); })();
""")
    sjekk("igangkjøring: det som krysses av, er lest nå, og en som ikke svarer, krysses ikke av", r == ["gml,ny", 21, "gml,taus", 0, 0], str(r))
    import ast
    import urllib.parse
    import xml.etree.ElementTree as ET
    import nabe_igang as ni
    t = ni._xml_tekst("RT401" + chr(0) * 3 + chr(27) + " <æ>" + chr(10) + "x")
    sjekk("igangkjøring: usynlige tegn i et navn ødelegger ikke arbeidsboka", ET.fromstring("<a>" + t + "</a>").text == "RT401 <æ>" + chr(10) + "x", repr(t))
    kilde, ns = (HER / "server.py").read_text(encoding="utf-8"), {"urllib": urllib}
    exec(next(ast.get_source_segment(kilde, n) for n in ast.parse(kilde).body if isinstance(n, ast.FunctionDef) and n.name == "_vedlegg"), ns)
    v = ns["_vedlegg"]('Blåbær – "3".xlsx'); v.encode("latin-1")
    r = _node(r"""
const s = require('fs').readFileSync('app.js', 'utf8'), a = s.indexOf('async function lesTekstfil'), les = new Function(s.slice(a, s.indexOf('\nconst filNavn', a)) + '; return lesTekstfil;')();
const f = (b) => ({arrayBuffer: async () => Uint8Array.from(b).buffer}), T = 'Tilluft kjøling 21 °C';
(async () => console.log(JSON.stringify({l: await Promise.all([Buffer.from(T, 'latin1'), Buffer.from('\ufeff' + T, 'utf8'), Buffer.from(T, 'utf8'), Buffer.from('\ufeff' + T, 'utf16le')].map((b) => les(f([...b]))))})))();
""")
    sjekk("fil: æøå kommer riktig inn uansett hvordan Excel har lagret lista", r.get("l") == ["Tilluft kjøling 21 °C"] * 4, str(r))
    import nabe_knx
    import nabe_modbus
    k = "Group name;Address;Datapoint Type\nKjøkken lys på;1/2/3;DPST-1-1\n"
    m = "adresse;funksjon;navn\n10;3;Kjøling på\n"
    ut = [nabe_knx.parse_group_list(k.encode(e), "a.csv")["points"][0]["name"] for e in ("cp1252", "utf-8-sig", "utf-16")] + [nabe_modbus.parse_map_bytes(m.encode(e), "a.csv")["points"][0]["name"] for e in ("cp1252", "utf-8-sig", "utf-16")]
    sjekk("fil: også for grupper og registre", ut == ["Kjøkken lys på"] * 3 + ["Kjøling på"] * 3, str(ut))
    sjekk("fil: et filnavn med tankestrek eller norske bokstaver stopper ikke nedlastingen", "UTF-8''Bl%C3%A5b%C3%A6r%20%E2%80%93" in v and v.count('"') == 2, v)


def _punktkontroll(sjekk) -> None:
    """The point check ends in a signed report: what did not answer now is not approved from an old value."""
    r = _node(r"""
const vm = require('vm'), el = () => new Proxy({}, {get: (o, k) => (k in o ? o[k] : () => el()), set: (o, k, v) => { o[k] = v; return true; }}), hoved = require('fs').readFileSync('app.js', 'utf8'), i = hoved.indexOf('const filNavn');
let svar = {};
const c = {window: {}, console, localStorage: {getItem: () => null, setItem() {}}, clearTimeout() {}, setTimeout: () => 0, document: {createElement: el, addEventListener() {}, body: {append() {}}}, $: () => null, T: (a) => a, SPRAAK: 'no', PRE: {failed: new Set()},
  S: {devices: [{address: 'a', object_name: 'E', device_instance: 1}], cache: {a: [{objid: 'x', name: 'RT401', value: 20}, {objid: 'y', name: 'RT402', value: 20}]}, cacheMeta: {a: {readAt: Date.now()}}}, asNokkel: () => 'k',
  flaggene: () => [], verdiOrd: (p) => String(p.value), navnPaaEnhet: () => 'E', utenPrefiks: (a) => a, api: async () => ({status: 'done', values: svar})};
vm.createContext(c); vm.runInContext(hoved.slice(i, hoved.indexOf('\nconst tusen', i)) + '\n' + require('fs').readFileSync('js/nabe-sat.js', 'utf8'), c);
const N = c.window.nabeSat, ut = {}, st = () => N.liste().rader.map((r) => [r.res.status, r.godkjent === true]);
(async () => {
  N.leggTil([{enhet: '', punkt: 'RT401', lav: 18, hoy: 22, merknad: ''}, {enhet: '', punkt: 'RT402', lav: 18, hoy: 22, merknad: ''}]);
  svar = {a: {x: 21, y: 30}}; await N.kjor(); ut.foerst = st(); N.liste().rader[1].godkjent = true;
  await N.kjor(); ut.samme = st(); svar = {a: {x: 21}}; await N.kjor(); ut.taus = st();
  ut.liste = N.parsPunktliste('enhet;punkt;min;maks\nE;RT1;ca 20;24,5\nE;RT2;;').map((r) => [r.lav, r.hoy, r.merknad]); console.log(JSON.stringify(ut));
})();
""")
    sjekk("punktkontroll: en enhet som ikke svarer nå, godkjennes ikke på en gammel verdi", r.get("foerst") == [["ok", False], ["utenfor", False]] and (r.get("taus") or [0, 0])[1][0] == "ikke", str(r))
    sjekk("punktkontroll: det du godkjente for hånd, gjelder det resultatet og ikke et nytt", r.get("samme") == [["ok", False], ["utenfor", True]] and r.get("taus") == [["ok", False], ["ikke", False]], str(r))
    sjekk("punktkontroll: en grense som ikke er et tall, blir ikke borte", r.get("liste") == [[None, 24.5, "min: ca 20"], [None, None, ""]], str(r.get("liste")))


def _alarmveier(sjekk) -> None:
    """«Ok» is only said when every alarm was read and has somebody to go to."""
    r = _node(r"""
const vm = require('vm'), el = () => new Proxy({}, {get: (o, k) => (k in o ? o[k] : () => el()), set: (o, k, v) => { o[k] = v; return true; }});
const c = {window: {}, T: (a) => a, S: {devices: []}, perAdr: (m) => m, setInterval() {}, setTimeout() {}, etter() {}, asNokkel: () => 'k', document: {createElement: el, getElementById: () => null}};
vm.createContext(c); vm.runInContext(require('fs').readFileSync('js/nabe-alarmvei.js', 'utf8'), c); const D = (...l) => c.window.nabeAlarmvei.dom(l).slag;
const M = [{enhet: 'device,1', overganger: ['to-offnormal']}], e = (nr, mott, paa, x = {}) => ({status: 'done', punkter_lest: true, antall_objekter: 30, klasser: [{objid: 'notification-class,5', nummer: 5, mottakere: mott}], innmeldinger: [], kilder: {'analog-input,1': {navn: 'A', nummer: nr, paa}}, ...x}), P = ['to-offnormal'];
const tom = {status: 'done', punkter_lest: true, antall_objekter: 30, klasser: [], innmeldinger: [], kilder: {}};
console.log(JSON.stringify([D(e(5, M, P)), D(e(5, [], P)), D(e(9, M, P)), D(e(5, null, P)), D(e(5, M, P, {uleste: 3})), D(tom), D(tom, e(5, M, P)), D(e(5, M, [])), c.window.nabeAlarmvei.analyserEnhet({...tom, uleste: 4}, null).ingen]));
""")
    sjekk("alarmveier: ok sies bare når alle alarmer er lest og har en mottaker", r == ["ok", "dod", "dod", "ulest", "ulest", "uten", "ingen", "av", False], str(r))


def _ede(sjekk) -> None:
    """A kind of object that is not fetched is not missing in the device, and the device itself is no missing point."""
    r = _node(r"""
const src = require('fs').readFileSync('js/nabe-ede.js', 'utf8'), i = src.indexOf('function compareEDE'), kode = src.slice(i, src.indexOf('\nfunction renderEdeResult', i));
const S = {activeDev: {address: 'a', device_instance: 7}, cacheMeta: {a: {type_counts: {'analog-input': 1, schedule: 2, device: 1}}}, points: [{objid: 'analog-input,1', name: 'A'}]};
const f = new Function('S', kode + '; return compareEDE;')(S), rad = (objid, name) => ({objid, name, description: ''});
const r = f([rad('device,7', 'E'), rad('analog-input,1', 'A'), rad('analog-input,9', 'B'), rad('schedule,1', 'Ur'), rad('schedule,2', 'Ur2'), rad('loop,1', 'L')]);
console.log(JSON.stringify([r.missing.map((x) => x.objid), r.same, r.ikkeHentet, f([rad('device,8', 'E')]).missing.length]));
""")
    sjekk("ede: det som ikke er hentet, sies ikke å mangle i enheten", r == [["analog-input,9", "loop,1"], 2, {"schedule": 2}, 1], str(r))


def _vakta(sjekk) -> None:
    """What the watch over the pinned points says after a restart, and what counts as seen today."""
    r = _node(r"""
const src = require('fs').readFileSync('js/nabe-punktlogg.js', 'utf8'), a = src.indexOf('  const MIN_DAGER'), b = src.indexOf('  /* A zero is a true');
const {registrer, ny} = new Function(src.slice(a, b) + '; return {registrer, ny};')();
const D = ny('k'), dag = 864e5, t0 = Date.UTC(2026, 5, 1, 10), p = (n) => ({type: 'analog-input', objid: 'ai,' + n, name: 'P' + n, value: 21});
for (const k of [0, 1, 2]) registrer(D, {address: 'a'}, [p(1), p(2)], t0 + k * dag, (q) => (q.objid === 'ai,1' ? t0 + k * dag : t0));
console.log(JSON.stringify([D.pkt['a|ai,1'][1], D.pkt['a|ai,2'][1]]));
""")
    h = _node(r"""
const src = require('fs').readFileSync('js/nabe-forslag.js', 'utf8'), a = src.indexOf('  function tomtHus'), b = src.indexOf('  /* data: {devices, cache');
const pts = [1, 2, 3, 4].map((n) => ({objid: 'bi,' + n, value: 'active'}));
const window = {nabeSkjema: {systemeneI: () => [{romData: new Map([['1', {beveg: pts}]])}]}, nabeTolk: {folkVed: (p) => p.value === 'active'}};
const f = new Function('window', src.slice(a, b) + '; return alleHjemme;')(window), natt = new Date(2026, 5, 3, 22, 30), d = [{address: 'a'}];
console.log(JSON.stringify([f(d, {a: pts}, natt).length, f(d, {a: pts}, natt, () => +natt - 60000).length, f(d, {a: pts}, natt, () => +natt - 8 * 3600e3).length]));
""")
    g = _node(r"""
const src = require('fs').readFileSync('js/nabe-forslag.js', 'utf8'), a = src.indexOf('  function grunnlagOrd'), b = src.indexOf('  const grunnlagNaa');
const f = new Function('T', src.slice(a, b) + '; return grunnlagOrd;')((no) => no), nu = 1e12, d = [{address: 'a'}, {address: 'b'}, {address: 'c'}], r = {lest: 2, totalt: 3}, kl = (t) => 'kl' + (nu - t) / 60000;
console.log(JSON.stringify([f(r, d, {a: {readAt: nu}, b: {readAt: nu - 60000}}, () => false, nu, kl), f(r, d, {a: {readAt: nu, heleAt: nu - 3600000}, b: {readAt: nu}}, (ip) => ip !== 'a', nu, kl), f({lest: 0, totalt: 3}, d, {}, () => true, nu, kl)]));
""")
    sjekk("forslag: grunnlaget sier hvor gamle verdiene er, og hvem som har sluttet å svare", g == ["Bygger på 2 av 3 enheter som er lest.", "Bygger på 2 av 3 enheter som er lest. De eldste verdiene er fra kl60. 1 av dem svarer ikke nå.", "Bygger på 0 av 3 enheter som er lest."], str(g))
    k = _node(r"""
const src = require('fs').readFileSync('nabe_mobil.html', 'utf8'), a = src.indexOf('const ferskt = '), b = src.indexOf('\nconst tausOrd'), c = src.indexOf("let spor = {nokkel"), d = src.indexOf('/* 21,5 og 21.5');
let nu = 1e6; const el = {innerHTML: ''}, S = {taus: {}, annen: {}, friskt: {a: {o: 20}}, tid: nu, apent: {address: 'a', objid: 'o'}}, TK = {tolkPunkt: () => ({})}, Date = {now: () => nu};
const f = new Function('S', '$', 'pinNokkel', 'T', 'fmt', 'esc', 'TK', 'Date', src.slice(a, b) + src.slice(c, d) + '; return {ferskt, tegSpor, antall: () => spor.punkter.length};')(S, () => el, () => 'k', (n) => n, String, String, TK, Date);
const ut = [], runde = (n) => { for (let i = 0; i < n; i++) { nu += 2000; S.tid = nu; f.tegSpor(f.ferskt(S.apent)); } ut.push(f.antall()); };
runde(4); S.friskt = {}; runde(4); S.friskt = {a: {o: 20}}; S.taus = {a: 1}; runde(4); S.taus = {}; S.annen = {a: true}; runde(8); S.annen = {}; runde(2); console.log(JSON.stringify(ut));
""")
    sjekk("telefonen: kurven får bare verdier som er lest, og begynner på nytt etter et hull", k == [4, 4, 4, 4, 2], str(k))
    sjekk("alle hjemme om natta: sies ikke av det som ble lest om dagen", h == [1, 1, 0], str(h))
    sjekk("punktlogg: et punkt som ikke er lest på nytt, telles ikke som et besøk til", r == [3, 1], str(r))
    ut = subprocess.run([sys.executable, "-c", """
import json, os, sys, tempfile, time
os.environ['NABE_DATA'] = tempfile.mkdtemp()
import server as s
n = time.time(); q = lambda o, v, t: {'address': 'a', 'objid': o, 'paa_siden': n - 5000, 't': [t], 'v': [v]}
s.VAKT_FIL.parent.mkdir(parents=True, exist_ok=True)
s.VAKT_FIL.write_text(json.dumps({'t': n, 'punkter': [q('1', 'active', n - 60), q('2', 'inactive', n - 60), q('3', 'active', n - 3000)]}))
s.VAKT['punkter'] = {}; s._vakt_last()
print(json.dumps([[bool(p['paa_siden']) for p in s.VAKT['punkter'].values()], s.VAKT['hendelse_nr'] > 1.7e9]))
"""], capture_output=True, text=True, encoding="utf-8", timeout=60, env={**os.environ, "PYTHONUTF8": "1"})
    ut2 = subprocess.run([sys.executable, "-c", """
import json, os, tempfile, time
os.environ['NABE_DATA'] = tempfile.mkdtemp()
import server as s
def kjor(slutt):
    n = time.time() - slutt; s.VAKT['punkter'] = {}
    for navn, v in (('360.001-RT401', 17.0), ('360.001-SB401', 100.0)):
        p = s._vakt_ny('a', navn, navn, '%' if 'SB' in navn else '°C')
        for i in range(300):
            p['t'].append(n - (299 - i) * 10); p['v'].append(v)
        s.VAKT['punkter'][navn] = p
    return len(s._vakt_virkning())
print(json.dumps([kjor(0), kjor(1200)]))
s.VAKT['punkter'] = {}
"""], capture_output=True, text=True, encoding="utf-8", timeout=60, env={**os.environ, "PYTHONUTF8": "1"})
    l2 = (ut2.stdout.strip().splitlines() or [""])[-1]
    sjekk("pådrag uten effekt: sies ikke om en enhet som har sluttet å svare", l2 == "[1, 0]", l2 + ut2.stderr[-300:])
    linje = (ut.stdout.strip().splitlines() or [""])[-1]
    sjekk("grenser: «på for lenge» telles videre over en kort omstart, og varslene får nye numre", linje == "[[true, false, false], true]", (linje + ut.stderr[-300:]))


def _trendlogg(sjekk) -> None:
    """A log that did not answer is not an empty log, and one that stopped half way is not the whole of it."""
    import asyncio
    import bacnet_core as bc

    class App:
        def __init__(self, antall, slutt=0):
            self.antall, self.slutt = antall, slutt

        async def read_property(self, addr, objid, prop):
            if prop == "record-count" and self.antall is not None:
                return self.antall
            raise asyncio.TimeoutError()

        async def read_range(self, addr, objid, prop, range_params):
            if range_params[1] > self.slutt:
                raise asyncio.TimeoutError()
            return [type("R", (), {"timestamp": "2026-01-01 thu 00:00:00.00", "logDatum": None})() for _ in range(range_params[4])]

    def les(*a):
        r = asyncio.run(bc.read_trend_log(App(*a), None, "trend-log,1", limit=100))
        return r.get("error"), r.get("delvis"), len(r["records"])
    ut = [les(None), les(0), les(100, 50), les(100, 100)]
    sjekk("trendlogg: ikke svart er ikke tom, og en halv logg sier fra", ut == [("Loggen svarte ikke", None, 0), ("Loggen er tom", None, 0), (None, True, 50), (None, None, 100)], str(ut))


def _alarmhistorie(sjekk) -> None:
    """«In alarm now» is said of what is read now, and a new device on an old address starts with a history of its own."""
    r = _node(r"""
const vm = require('vm'), el = () => new Proxy({}, {get: (o, k) => (k in o ? o[k] : () => el()), set: (o, k, v) => { o[k] = v; return true; }}), borte = new Set();
const pk = (n, f) => ({objid: 'ai,' + n, name: 'P' + n, status: f}), E = (i) => ({address: 'a', device_instance: i, object_name: 'E' + i});
const lager = {v: 1, anlegg: {k: {enh: {a: {id: 1, navn: 'E1', dager: ['2026-01-01']}}, sist: 1, pkt: {'a|ai,1': {navn: 'P1', enhet: 'E1', ip: 'a', objid: 'ai,1', n: 3, dager: ['2026-01-01'], forste: 1, sist: 1, naa: true, type: 'alarm', kjent: true}}}}};
const c = {window: {}, localStorage: {getItem: () => JSON.stringify(lager), setItem() {}}, clearTimeout() {}, setTimeout() {}, setInterval() {}, document: {createElement: el, addEventListener() {}, body: {append() {}}}, $: () => null, T: (a) => a, SPRAAK: 'no',
  S: {devices: [E(1)], cache: {}, cacheMeta: {}}, BORTE_NAA: borte, asNokkel: () => 'k', iFortid: () => false, erTvilling: () => false, navnPaaEnhet: (d) => d.object_name || d, flaggene: (p) => p.status};
vm.createContext(c); vm.runInContext(require('fs').readFileSync('js/nabe-alarmhist.js', 'utf8'), c); const H = c.window.nabeAlarmhist, L = () => H.liste().map((p) => [p.enhet, p.naa, p.kjent]), ut = [L()];
c.S.cache.a = [pk(1, ['in-alarm'])]; ut.push(L()); borte.add('a'); ut.push(L()); borte.clear(); c.S.cache.a = [pk(1, [])]; ut.push(L());
c.S.devices = [E(2)]; ut.push(L()); H.registrerEnhet(H.eksport(), E(2), [pk(1, ['in-alarm'])], 5e9); c.S.cache.a = [pk(1, ['in-alarm'])]; ut.push(L()); c.S.devices = [E(1)]; ut.push(L().length); console.log(JSON.stringify(ut));
""")
    sjekk("alarmhistorie: «nå» gjelder bare det som er lest nå, og «kjent» følger enheten og ikke adressen",
          r == [[["E1", False, True]], [["E1", True, True]], [["E1", False, True]], [["E1", False, True]], [], [["E2", True, False]], 1], str(r))


def _historie(sjekk) -> None:
    import nabe_historie as nh
    h, t0 = nh.Historie(), 1_800_000_000.0
    for i in range(100):
        h.noter("a", {"analog-input,1": 20 + i * .1, "binary-value,1": "active" if 40 <= i < 60 else "inactive"}, {"binary-value,1": ["in-alarm"] if 50 <= i < 55 else []}, t0 + 15 * i, 90)
    s = h.enheter["a"].serier
    sjekk("historie: verdien ved et tidspunkt, og ingenting før den første", abs(s["analog-input,1"].ved(t0 + 750) - 25) < .06 and s["binary-value,1"].ved(t0 + 675) == "active"
          and s["binary-value,1"].ved(t0 + 975) == "inactive" and s["analog-input,1"].ved(t0 - 1) is None)
    h.noter("a", {"analog-input,1": 40.0}, {}, t0 + 5000, 90)
    sjekk("historie: et hull er et hull, ikke en strek", s["analog-input,1"].ved(t0 + 3000) is None and h.serie("a", "analog-input,1", t0, t0 + 6000)["v"].count(None) == 1)
    h.kjenn("a", 7, {f"o{i}": f"n{i}" for i in range(5)})
    h.kjenn("a", None, {f"o{i}": f"annet{i}" for i in range(5)})
    sjekk("historie: en annen enhet på samme adresse begynner på nytt", not h.enheter["a"].serier)
    for i in range(20000):
        h.noter("b", {"analog-input,1": 20 + i * 7 % 13 / 9}, {}, t0 + 4 * i, 60)
    b = h.enheter["b"].serier["analog-input,1"]
    sjekk("historie: et punkt vokser ikke uten ende", len(b.t) <= nh.MAKS and all(p <= q for p, q in zip(b.t, b.t[1:])))


_TOLK = r"""
const fs = require('fs'), vm = require('vm'), w = {}, c = vm.createContext({window: w, console, T: (a) => a, SPRAAK: 'nb', navigator: {}, setTimeout, performance, document: {documentElement: {}, addEventListener() {}}});
for (const f of ['nabe-skjema-ordbok', 'nabe-rom', 'nabe-tolk']) vm.runInContext(fs.readFileSync('js/' + f + '.js', 'utf8'), c);
const t = w.nabeTolk, p = (name, type, value, mer) => ({name, type, value, objid: type + ',1', description: '', units: '', flags: [], ...mer});
const x = (n, ty, v, m) => { const q = p(n, ty, v, m), r = t.tolkPunkt(q); return [r.rolle, r.art, r.si && r.si[0], r.si && r.si[1], t.erAlarmpunkt(q), t.alarmstand(q)]; };
const d = (v) => { const q = p('s36041.SYSTEM.Status', 'analog-value', v), r = t.driftsstatus(q); return [r.ord, r.gaar, r.stans]; };
console.log(JSON.stringify({x1: x('s36041.SYSTEM.Utekomp.X1', 'analog-value', -20), min: x('s36041.SYSTEM.SpMin', 'analog-value', 15), qd: x('s36041.QD401', 'binary-input', 'inactive'), qt: x('s36041.QT401', 'binary-input', 'active'),
  ry: x('s36041.RY401', 'binary-input', 'active'), com: x('SYSTEM.XZ001_COM', 'binary-value', 'inactive'), oe: x('FBOE01.Energy', 'analog-value', 4), ka: x('s36041.SYSTEM.KaInntak', 'binary-output', 'active'), reset: x('s36041.SYSTEM.Reset', 'binary-value', 'active'),
  smaa: [[.003, 'm³/s'], [.00012, 'l/s'], [.04, 'm³/s'], [0, 'l/s'], [21, '°C'], [.004, '%']].map(([v, u]) => t.verdi(p('X', 'analog-input', v, {unit_symbol: u}))),
  ur: d(16646), hand: d(65794), feil: d(65537), tom: d(0),
  snudd: [['s36041.DI8091.Drift', 'binary-output', ['På', 'Av']], ['s36041.Brannstopp', 'binary-output', ['Drift', 'Stopp']], ['s36041.X', 'binary-input', ['På', 'Av']], ['s36041.DI8091.Drift', 'binary-output', ['Av', 'På']]].map(([n, ty, st]) => !!t.snudd(p(n, ty, 'active', {state_text: st})))}));
"""


def _tolk(sjekk) -> None:
    r = _node(_TOLK)
    if "feil" in r and isinstance(r["feil"], str):
        sjekk("tolk: navnetolken går uten nettleser", False, r["feil"])
        return
    sjekk("tolk: kurvepunkter og grenser er innstillinger, og sies med ord på begge språk", r["x1"][:2] == ["innstilling", ""] and "utetemperatur" in (r["x1"][2] or "") and r["x1"][3] != r["x1"][2] and r["min"][0] == "innstilling", str((r["x1"], r["min"])))
    sjekk("tolk: filtervakt og røykdetektor i ro er i orden, frostvakt påstås det ikke noe om", r["qd"][4:] == [True, False] and r["ry"][4:] == [True, True] and r["qt"][4:] == [True, None], str((r["qd"], r["ry"], r["qt"])))
    sjekk("tolk: kommunikasjonsfeil er alarm, kvittering er det ikke", r["com"][4] is True and r["reset"][4] is False, str((r["com"], r["reset"])))
    sjekk("tolk: en liten mengde vises med tallet sitt, og bare null er 0", r["smaa"] == ["0,003 m³/s", "0,00012 l/s", "0,04 m³/s", "0 l/s", "21,0 °C", "0 %"], str(r["smaa"]))
    sjekk("tolk: FBOE01 er en energimåler, og KaInntak er et spjeld", r["oe"][1] == "energimaaler" and r["ka"][1] == "spjeld", str((r["oe"], r["ka"])))
    sjekk("tolk: driftsstatus sier hvem som bestemmer, og null sier ingenting", r["ur"][:2] == ["På, eget ur", True] and r["hand"][:2] == ["På, systemvender", True] and r["feil"] == ["Stoppet av systemfeil", False, True] and r["tom"][0] == "", str([r[k] for k in ("ur", "hand", "feil", "tom")]))
    sjekk("tolk: ord som står feil vei, sees på utganger og aldri på innganger eller stoppsignaler", r["snudd"] == [True, False, False, False], str(r["snudd"]))


_ORD = r"""
const fs = require('fs'), vm = require('vm'), w = {}, el = () => ({style: {}, classList: {add() {}, remove() {}, toggle() {}}, setAttribute() {}, append() {}, appendChild() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => []});
const c = vm.createContext({window: w, console, T: (a) => a, SPRAAK: 'nb', S: {devices: []}, $: () => null, loadPrefs: () => ({}), etter() {}, selectPoint() {}, navigator: {}, setTimeout, performance, document: {documentElement: {}, body: el(), addEventListener() {}, createElement: el, querySelector: () => null, getElementById: () => null}});
for (const f of ['nabe-skjema-ordbok', 'nabe-rom', 'nabe-tolk', 'nabe-kurve']) vm.runInContext(fs.readFileSync('js/' + f + '.js', 'utf8'), c);
const p = (name, type, value, i) => ({name, type, value, objid: type + ',' + (i || 1), description: '', units: '', status: []}), t = w.nabeTolk;
const x = (n, ty, v) => { const q = p(n, ty, v), r = t.tolkPunkt(q); return [r.rolle, r.si && r.si[0], r.si && r.si[1], t.erAlarmpunkt(q)]; };
const k = (st) => { let i = 1; const l = []; for (const [a, b] of [[-15, 32], [-10, 30], [2, 26], [22, 20]]) l.push(p(st + 'X' + Math.ceil(i / 2), 'analog-value', a, i++), p(st + 'Y' + Math.ceil(i / 2), 'analog-value', b, i++)); const r = w.nabeKurve.les(l, '10.1.2.3'); return [r.length, r[0] && r[0].punkter.length]; };
console.log(JSON.stringify({am: x('AM', 'multi-state-value', 3), amTall: x('AM', 'analog-value', 3), rtMan: x('s36041.RT401.Man', 'analog-value', 20), disk: x('DiskUsed', 'analog-value', 41), malf: x('Malf_SAF1', 'binary-value', 'inactive'),
  k1: x('s36041.SYSTEM.K_X1', 'analog-value', -15), k2: x('s36099.RT502_U.Y2', 'analog-value', 30), kurver: [k('s36099.RT502_U.'), k('s36041.SYSTEM.K_')]}));
"""


def _ord(sjekk) -> None:
    r = _node(_ORD)
    if isinstance(r.get("feil"), str):
        sjekk("ord: tolken og kurvene går uten nettleser", False, r["feil"])
        return
    sjekk("ord: et ord for ukjente punkter gjelder bare punkttypen sin, og går aldri foran koden", r["am"][0] == "vender" and r["am"][1] != r["am"][2] and r["amTall"][0] != "vender" and r["rtMan"][1] != "Manuell verdi", str((r["am"], r["amTall"], r["rtMan"])))
    sjekk("ord: diskbruk har ord, og driftsfeil på en vifte er alarm", r["disk"][1:3] == ["Diskbruk", "Disk use"] and r["malf"][0] == "alarm" and r["malf"][3] is True, str((r["disk"], r["malf"])))
    sjekk("kurve: _U.X1 og K_X1 blir hver sin kurve, med ord på knekkpunktene", r["kurver"] == [[1, 4], [1, 4]] and r["k1"][1] == "Knekkpunkt 1, utetemperatur" and r["k2"][1] == "Knekkpunkt 2, settpunkt", str((r["kurver"], r["k1"], r["k2"])))


def _ur(sjekk) -> None:
    import nabu_ur as nu
    feil = [t for t, v in (("s36041.SYSTEM.ShedOnOff.UR", [("360", 41)]), ("Drifts UR | 360.041", [("360", 41)]), ("434.001-UR01", []), ("Schedule 12", []), ("434.001 320.002-UR001", [("320", 2)])) if nu.numre(t) != v]
    feil += [str(t) for t, v in ((("s.SYSTEM.ShedOnOff.UR",), "drift"), (("s.SYSTEM.ShedLavHoy.UR",), "hastighet"), (("Schedule", "Nattsenking radiatorkurs"), "natt"), (("Schedule", ""), "")) if nu.hva(*t) != v]
    feil += [s for s, nr, v in (("../../../schedules/s36099$2eSYSTEM$2eShedOnOff$2eUR", "360.41", "../../../schedules/s36041$2eSYSTEM$2eShedOnOff$2eUR"), ("../../../schedules/Schedule", "360.41", "../../../schedules/Schedule")) if nu.med_nr(s, nr) != v]
    sjekk("nabu: et tidsprogram hører til systemet navnet sier", not feil, str(feil))


def _maskinnr(sjekk) -> None:
    import nabu_maskin as m
    rad = lambda tag, b="": ["", "", "", tag, "0", "1", "", "", "", "", b] + [""] * 28
    a, v = ["VP A", "VP B", "Kjøl", "VP C"], [1, 1, 0, 1]
    e = [{"navn": x, "rader": []} for x in a] + [{"navn": "US1", "rader": [rad("320.001.RT401.MV", "Hovedkurs tur"), rad("320.002.RT401.MV", "Kurs"), rad("370.001.RT401.MV", "Kjøling")]}]
    nr = lambda valg: [".".join(m.nummerer(e, {i: {"varmer": q} for i, q in enumerate(v)}, valg)[i][:3]) for i in range(4)]
    sjekk("nabu: maskinene får hvert sitt nummer, og den ene flytter ikke de andre", nr({}) == ["320.001.IK001", "320.001.IK002", "370.001.IK001", "320.001.IK003"]
          and nr({"VP B": {"system": "350.002.IK007"}}) == ["320.001.IK001", "350.002.IK007", "370.001.IK001", "320.001.IK003"], str(nr({})))


# --------------------------------------------------------------------------- PDF
def _pdf(tekster: list[tuple], laas: str | None = None, ta_ut: bool = True) -> bytes:
    """A small drawing. `laas` closes it: "" against changes only, a word so that it can not be opened without. `ta_ut` is what the
    lock says about taking the text out."""
    strom = zlib.compress((" ".join(f"{x} 100 m {x} 500 l S" for x in range(40, 700, 40)) + " " + " ".join(f"BT /F1 9 Tf 1 0 0 1 {x} {y} Tm ({t}) Tj ET" for x, y, t in tekster)).encode("cp1252"))
    obj = {1: b"<</Type/Catalog/Pages 2 0 R>>", 2: b"<</Type/Pages/Kids[3 0 R]/Count 1/MediaBox[0 0 800 600]>>", 3: b"<</Type/Page/Parent 2 0 R/Contents 5 0 R/Resources<</Font<</F1 4 0 R>>>>>>",
           4: b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica/FirstChar 32/Widths[" + b"500 " * 224 + b"]>>"}
    mer = b""
    if laas is not None:
        def rc4(k, d):
            s, j, ut = list(range(256)), 0, bytearray()
            for i in range(256):
                j = (j + s[i] + k[i % len(k)]) % 256
                s[i], s[j] = s[j], s[i]
            i = j = 0
            for q in d:
                i = (i + 1) % 256
                j = (j + s[i]) % 256
                s[i], s[j] = s[j], s[i]
                ut.append(q ^ s[(s[i] + s[j]) % 256])
            return bytes(ut)
        md5 = lambda x: hashlib.md5(x).digest()
        gang = lambda k, d: [d := rc4(bytes(q ^ i for q in k), d) for i in range(20)][-1]
        bruker, ident, p = laas.encode(), b"0123456789abcdef", -3888 if ta_ut else -3904
        k = md5((b"eier" + _PAD)[:32])
        for _ in range(50):
            k = md5(k)
        o = gang(k, (bruker + _PAD)[:32])
        key = md5((bruker + _PAD)[:32] + o + struct.pack("<i", p) + ident)
        for _ in range(50):
            key = md5(key)
        u = gang(key, md5(_PAD + ident)) + b"\0" * 16
        strom = rc4(md5(key + struct.pack("<I", 5)[:3] + b"\0\0"), strom)
        obj[6] = b"<</Filter/Standard/V 2/R 3/Length 128/P %d/O<%s>/U<%s>>>" % (p, o.hex().encode(), u.hex().encode())
        mer = b"/Encrypt 6 0 R/ID[<%s><%s>]" % (ident.hex().encode(), ident.hex().encode())
    return (b"%PDF-1.5\n5 0 obj\n<</Filter/FlateDecode/Length " + str(len(strom)).encode() + b">>\nstream\n" + strom + b"\nendstream\nendobj\n"
            + b"".join(b"%d 0 obj\n%s\nendobj\n" % q for q in obj.items()) + b"trailer\n<</Root 1 0 R" + mer + b">>\n%%EOF")


def _tegning(sjekk) -> None:
    import nabu_plan
    rom = [(100, 400, "A101"), (300, 400, "A102"), (500, 400, "A103")]
    aapen, laast = nabu_plan.pdf(_pdf(rom), 1), None
    ord_ = lambda d: sorted(w for o in d["ord"] for w in ([o[5]] if isinstance(o[5], str) else o[5]))
    sjekk("nabu: en plantegning blir strek uten romnumrene, og numrene følger med for seg", aapen["lest"] == "tekst" and ord_(aapen) == ["A101", "A102", "A103"] and "A101" not in (aapen.get("svg") or "A101"), str(aapen)[:300])
    try:
        laast = nabu_plan.pdf(_pdf(rom, ""), 1)
    except ValueError as e:
        laast = {"ord": [], "lest": str(e)}
    sjekk("nabu: en PDF som bare er låst mot endring, leses", laast["lest"] == "tekst" and ord_(laast) == ["A101", "A102", "A103"], str(laast)[:200])
    import nabu_pdf
    def svar(*a):
        try:
            nabu_pdf.side(_pdf(rom, *a), 1)
            return "åpnet"
        except ValueError as e:
            return str(e)
    sjekk("nabu: en PDF med passord åpnes ikke, og en som sier nei til at teksten tas ut, blir hørt", [svar("hemmelig"), svar("", False)] == ["kryptert", "laast"], str([svar("hemmelig"), svar("", False)]))


def _planrom(sjekk) -> None:
    r = _node("""const m = require('./js/nabu-planles.js'), o = (t, x, y) => [x, y, 30, 10, 0, t], k = (id, plan) => ({id, nr: id.split('|')[1], plan});
const f = (ord, rom, mer) => { const s = m.planFinn(ord, rom, {w: 1000, h: 700, fil: '', ...mer}); return s && {plan: s.plan, sted: [...s.sted.keys()].sort(), tvil: [...s.tvil]}; };
const rom = ['A101', 'A102', 'A103', 'A104'].map((n) => k('b|' + n, '1')).concat(['A201', 'A202'].map((n) => k('b|' + n, '2')));
console.log(JSON.stringify({rett: f([o('A101', 100, 100), o('A102', 300, 100), o('A.103', 500, 100), o('A-104', 700, 100)], rom), likt: m.planLesesSom('3G7', '367'), ulikt: m.planLesesSom('3G7', '3H7'), areal: m.planTall('13.3', true)}));""")
    sjekk("nabu: rommene finnes på tegningen også når arkitekten skriver nummeret på sin måte", (r.get("rett") or {}).get("sted") == [f"b|A10{i}" for i in range(1, 5)] and r["rett"]["plan"] == "1" and not r["rett"]["tvil"], str(r)[:300])
    sjekk("nabu: et tegn som er lest feil, kan bare være et det ligner på", bool(r.get("likt")) and r.get("ulikt") is None, str(r)[:200])


def _tilpass(sjekk) -> None:
    import nabu_tilpass as nt
    hand = ('<Picture image="x/symbols/icon/hand_yellow.svg"><ValueBinding ord="$(slotPath)/Auto" popupEnabled="false"><IEnumToSimple name="visible" map="baja:Boolean 3=false;default=true;"/></ValueBinding></Picture>')
    lampe = '<Picture image="x/symbols/box/box_10x10_white.svg"><ValueBinding ord="$(slotPath)/Start" popupEnabled="false"><IBooleanToSimple name="image"/></ValueBinding></Picture>'
    ventil = '<Picture image="x/symbols/valve/up.svg"><ValueBinding ord="$(slotPath)/S" popupEnabled="false"><IBooleanToSimple name="image"/></ValueBinding></Picture>'
    sjekk("nabu: hånd og lampe er usanne uten signal, symbolet av ventilen er det ikke", nt._uten(hand + lampe + ventil) == {("slotPath", "Auto"), ("slotPath", "Start")}, str(nt._uten(hand + lampe + ventil)))
    sjekk("nabu: den gule hånda følger tilstanden som betyr auto på venderen", 'map="baja:Boolean 1=false;default=true;"' in nt._med_auto(hand, {("slotPath", "Auto"): "1"}) and "default=false" in nt._med_auto(hand, {("slotPath", "Auto"): ""})
          and nt._med_auto(hand, {}) == hand)
    sjekk("nabu: bare vendere med auto et annet sted enn på 3 tilpasses", nt.autotilstander([("/a", [(1, "Auto"), (2, "Av")]), ("/b", [(1, "Av"), (2, "På"), (3, "Auto")]), ("/c", [(1, "Av"), (2, "På")]), ("/d", [])]) == {"/a": "1", "/c": ""})
    x = '<px><content><CanvasPane><PxInclude layout="0,0,9,9" ord="file:^px/Bygg/B/Include/320/v.px" variables="slotPath=s:slot$3aSB41"/></CanvasPane></content></px>'
    base = "/Drivers/N/E/points/320"
    bib = nt.Bibliotek("px/Bygg/B")
    ut = nt.side(x, base, {base, base + "/SB41", base + "/SB41/BO"}, bib, {"Include/320/v.px": "<px><Picture><ValueBinding ord=\"$(slotPath)/SB_BO\"/></Picture></px>"})
    sjekk("nabu: malens egne symboler spør også etter navnene anlegget har", "Include/v.px" in ut and any("$(slotPath)/BO" in q for q in bib.filer.values()), ut + str(bib.filer))


def _adresse(sjekk) -> None:
    """What is pasted into the scan field, tidied when it can only mean one thing. The mask used to be scanned as a place of its own."""
    src = (HER / "app.js").read_text(encoding="utf-8")
    kode = "".join(re.search(r"^function %s\(.*?^}\n" % n, src, re.M | re.S).group(0) for n in ("parseRanges", "medPunktum", "ryddAdresse"))
    fasit = {"10.1.2.0 255.255.255.0": ["10.1.2.0/24"], "IP-adresse: 10.1.2.10 Nettmaske: 255.255.255.0": ["10.1.2.10/24"], "10.1.2.5 255.0.255.0": ["10.1.2.5", "255.0.255.0"],
             "10.1.2.10 - 26": ["10.1.2.10-26"], "10.1.2.10 til 10.1.2.26": ["10.1.2.10-10.1.2.26"], "10.1.2.10\u201326": ["10.1.2.10-26"], "10,1,2,10": ["10.1.2.10"],
             "https://10.1.2.10:8443/login": ["10.1.2.10"], "10.1.2.10:47808": ["10.1.2.10"], "10.1.2.10:47809": ["10.1.2.10:47809"], "010.001.002.010": ["10.1.2.10"],
             "10.1.2.10 og 10.1.2.11": ["10.1.2.10", "10.1.2.11"], "10.1.2.10-26, 10.1.3.4": ["10.1.2.10-26", "10.1.3.4"], "Skole og hall": ["Skole", "og", "hall"], "10.1.2": ["10.1.2"]}
    r = _node(kode + "console.log(JSON.stringify(Object.fromEntries(%s.map((t) => [t, parseRanges(t)]))))" % json.dumps(list(fasit)))
    sjekk("felt: det som limes inn blir det området det er ment som, og et navn får stå", r == fasit, str({k: r.get(k) for k in fasit if r.get(k) != fasit[k]} or r)[:300])


def _vei(sjekk) -> None:
    """Windows names a way to every address there is. Only some of them are a way to a plant."""
    import ast
    tre = ast.parse((HER / "server.py").read_text(encoding="utf-8"))
    kode = next(n for n in tre.body if isinstance(n, ast.FunctionDef) and n.name == "veislag")
    from typing import Any, Dict, List
    rom = {"Any": Any, "Dict": Dict, "List": List, "naabar": lambda m, k: {"ip": "x"} if m.startswith("10.1.2.") else None}
    exec(compile(ast.Module([kode], []), "veislag", "exec"), rom)
    kort = [{"ip": "192.168.0.5", "prefix": 24}, {"ip": "10.9.0.2", "prefix": 32}]
    svar = [rom["veislag"](*a) for a in (("10.1.2.5", kort, "192.168.0.5"), ("10.7.7.7", kort, "192.168.0.5"), ("10.7.7.7", kort, "10.9.0.2"))]
    sjekk("vei: den vanlige veien ut på nettet regnes ikke som en vei til anlegget", svar == ["egen", "vanlig", "tunnel"], str(svar))


def _spraaktraad(sjekk) -> None:
    """Work that is handed to a thread answers in the language of the one who asked."""
    import ast
    import asyncio
    import concurrent.futures
    import contextvars
    tre = ast.parse((HER / "server.py").read_text(encoding="utf-8"))
    rom = {"concurrent": concurrent, "contextvars": contextvars, "SPRAAK_VAR": contextvars.ContextVar("sprak", default="nb")}
    exec(compile(ast.Module([n for n in tre.body if getattr(n, "name", "") in ("t", "SpraakTraader")], []), "spraak", "exec"), rom)

    async def spor():
        asyncio.get_running_loop().set_default_executor(rom["SpraakTraader"]())
        ut = []
        for sp in ("en", "nb"):
            rom["SPRAAK_VAR"].set(sp)
            ut.append(await asyncio.get_running_loop().run_in_executor(None, lambda: rom["t"]("søker", "searching")))
        return ut
    svar = asyncio.run(spor())
    sjekk("språk: arbeid i en egen tråd svarer på språket til den som spurte", svar == ["searching", "søker"], str(svar))


def _ledning(sjekk) -> None:
    """Find the wire: the channel somebody has a hand on, and nobody when nobody has."""
    src = (HER / "js" / "nabe-klemmer.js").read_text(encoding="utf-8")
    regel = re.search(r"^  function se\(.*?^  }\n", src, re.M | re.S).group(0) + re.search(r"^  const beste = .*?;$", src, re.M).group(0)
    r = _node("const terskel = () => .4;\n" + regel + """
const P = ['a', 'b', 'd'].map((objid) => ({objid})), kjor = (f) => { const J = {for: new Map(), stoy: new Map(), treff: new Map(), n: 0}; for (let i = 0; i < 40; i++) { const v = {a: 21 + (i % 2) * .03, b: 21 - (i % 3) * .02, d: 'inactive'}, g = {}; f(v, i, g); se(J, P, v, g); } return (beste(J)[0] || {o: ''}).o; };
console.log(JSON.stringify([kjor(() => {}), kjor((v, i) => { if (i > 5) v.b += Math.min(6, (i - 5) * .3); }), kjor((v, i) => { if (i === 9) v.d = 'active'; }), kjor((v, i, g) => { if (i > 9) { v.a = null; g.a = 'no-sensor'; } }), kjor((v, i) => { if (i > 9) v.a = null; })]))""")
    sjekk("klemmer: «Finn ledningen» peker på den som rører seg, og tier om støy og en som ikke svarte", r == ["", "b", "d", "a", ""], str(r))


def _koblet(sjekk) -> None:
    """What is on a terminal is found by what moves together, and nothing is said of what could be chance."""
    src = (HER / "js" / "nabe-klemmer.js").read_text(encoding="utf-8")
    regel = re.search(r"^  const PENE = .*?^  function avgjorFolge\(.*?^  }\n", src, re.M | re.S).group(0)
    r = _node("const erTall = (v) => typeof v === 'number' && Number.isFinite(v);\n" + regel + """
const A = (b) => (b ? 'active' : 'inactive'), D = (o, slag) => ({o, slag, ende: 10}), C = (o, tagg, slag) => ({a: 'a', o, tagg, slag, rang: 0}), gaar = (i) => i > 5 && i < 14, sig = (i) => 2 + 5 * Math.sin(i / 2) ** 2;
const prov = (kan, ut, f) => avgjorFolge(Array.from({length: 30}, (_, i) => { const [k, c] = f(i); return {k, c: {a: c}}; }), kan, ut).map((t) => `${t.k.o}=${t.c.o}`).sort().join(' ');
console.log(JSON.stringify([
  prov([D('ut', 'do'), D('inn', 'di')], [C('start', 'JV40', ['do']), C('drift', 'JV40', ['di'])], (i) => [{ut: A(gaar(i)), inn: A(gaar(i - 1))}, {start: A(gaar(i)), drift: A(gaar(i - 1))}]),
  prov([D('inn', 'di')], [C('frost', 'QT40', ['di'])], (i) => [{inn: A(!gaar(i))}, {frost: A(gaar(i))}]),
  prov([D('v', 'ai'), D('u', 'ao')], [C('pa', 'RP40', ['ai']), C('sb', 'SB40', ['ao'])], (i) => [{v: sig(i), u: sig(i + 2)}, {pa: sig(i) * 50, sb: 100 - sig(i + 2) * 10}]),
  prov([D('a', 'do'), D('b', 'do')], [C('s1', 'JV40', ['do']), C('s2', 'JV50', ['do'])], (i) => [{a: A(gaar(i)), b: A(gaar(i))}, {s1: A(gaar(i)), s2: A(gaar(i))}]),
  prov([D('a', 'do')], [C('s1', 'JV40', ['do'])], (i) => [{a: A(i > 9)}, {s1: A(i > 9)}]),
  prov([D('v', 'ai')], [C('x', 'X', ['ai'])], (i) => [{v: sig(i)}, {x: sig(i) * 13.7}])]))""")
    sjekk("klemmer: det som rører seg sammen hører sammen, og to som gjør det samme får ikke navn", r == ["inn=drift ut=start", "inn=frost", "u=sb v=pa", "", "", ""], str(r))
    r = _node("const erTall = (v) => typeof v === 'number' && Number.isFinite(v);\n" + regel + """
const A = (b) => (b ? 'active' : 'inactive'), K = ['q1', 'q2'].map((o) => ({o, slag: 'do', ende: 10})), U = [['s1', 'JV40'], ['s2', 'JV50']].map(([o, tagg]) => ({a: 'a', o, tagg, slag: ['do'], rang: 0}));
const kjor = (n, f, nei) => { const l = avgjorFolge(Array.from({length: n}, (_, i) => { const [x, y, gang] = f(i); return {k: {q1: A(x), q2: A(y)}, c: {a: {s1: A(x), s2: A(y)}}, gang}; }), K, U, nei); return [l.map((t) => `${t.k.o}=${t.c.o}`).sort().join(' '), [...l.delt].map(([o, c]) => o + ':' + c.map((q) => q.o).join('/')).sort().join(' ')]; };
const besok = (i) => { const g = Math.floor(i / 10), snu = g % 2 === 0; return [(i % 10 >= 5) === snu, i % 10 >= 7, g]; }, likt = (i) => [i > 5 && i < 14, i > 5 && i < 14, 0];
console.log(JSON.stringify([kjor(10, besok), kjor(30, besok), kjor(40, (i) => [Math.floor(i / 8) % 2 === 1, false, Math.floor(i / 8)]), kjor(30, likt), kjor(30, likt, (k, c) => k.o === 'q1' && c.o === 's2')]))""")
    sjekk("klemmer: ett skifte per besøk blir sikkert etter hvert, og det som skifter mellom besøk teller ikke", r[0] == ["", ""] and r[1] == ["q1=s1 q2=s2", ""] and r[2] == ["", ""], str(r))
    sjekk("klemmer: to som følges ad sies som en av to, og er den ene avvist, er ikke den andre bevist", r[3] == ["", "q1:s1/s2 q2:s1/s2"] and r[4] == ["", "q2:s1/s2"], str(r))
    kort = re.search(r"^  function kortSpor\(.*?^  }\n", src, re.M | re.S).group(0)
    r = _node("const bit = (v) => (v === 'active' ? true : v === 'inactive' ? false : null);\n" + kort + """
const A = (b) => (b ? 'active' : 'inactive'), l = kortSpor(Array.from({length: 190}, (_, i) => ({k: {q1: A(i > 20 && i < 25), q2: A(0)}, c: {a: {s1: A(i > 20 && i < 25), puls: A(i % 2)}}, gang: 0})));
console.log(JSON.stringify([l.length, l.map((r) => r.k.q1).filter((v, i, a) => i && v !== a[i - 1]).join(), 'q2' in l[0].k]))""")
    sjekk("klemmer: en puls i regulatoren skyver ikke ut den ene gangen vifta gikk", r[0] <= 120 and r[1] == "active,inactive" and r[2] is False, str(r))
    glem = re.search(r"^  function glemKanal\(.*?^  }\n", src, re.M | re.S).group(0)
    kontroll = re.search(r"^  function folgeKontroll\(.*?^  }\n", src, re.M | re.S).group(0)
    r = _node("const bit = (v) => (v === 'active' ? true : v === 'inactive' ? false : null), retning = () => 'do', plass = (p) => p.objid;\n" + glem + kontroll + """
const A = (b) => (b ? 'active' : 'inactive'), L = {folge: Array.from({length: 24}, (_, i) => { const k = {q1: A(i % 2), q2: A(i > 9)}; return {k, c: {kobler: k, a: {s1: A(i > 11), s2: A(i > 9)}}, gang: 0}; })};
const ta = folgeKontroll(L, [{objid: 'q1', til: {a: 'a', o: 's1'}}, {objid: 'q2', til: {a: 'a', o: 's2'}}], 'kobler');
console.log(JSON.stringify([ta, L.folge.length, L.folge.some((r) => 'q1' in r.k || 'q1' in r.c.kobler), L.folge.every((r) => 'q2' in r.k && 'q2' in r.c.kobler && 's1' in r.c.a)]))""")
    sjekk("klemmer: et navn som viste seg galt, tar ikke med seg det de andre klemmene har lært", r == [{"q1": None}, 24, False, True], str(r))
    import nabe_kobler as nk
    sjekk("klemmer: en inngang og en utgang med samme nummer holdes fra hverandre", 'r"\\d{1,3}\\.\\d{1,2}[io]?"' in Path(nk.__file__).read_text(encoding="utf-8"))


def _avriming(sjekk) -> None:
    """A heat pump that takes the ice off itself says so in its mode while the status goes on saying that it runs."""
    src = (HER / "js" / "nabe-maskin.js").read_text(encoding="utf-8")
    biter = [re.search(m, src, re.M).group(0) for m in (r"^  const MASKINTRINN = .*$", r"^    const rimer = .*$", r"^    M\.trinn = .*$", r"^    const trinnet = .*$")]
    varmer = re.search(r"const varmer = (/.*?/)\.test\(ord\) \? true", src).group(1)
    r = _node("""const tk = () => ({slaa: (l, t) => (l.find(([re]) => re.test(t)) || [])[1]}), sier = (p) => (p ? p.t : ''), tall = () => null, kretser = [], M = {}; let hode;
""" + "\n".join(biter) + """
const pr = (status, modus) => { hode = {pkt: {status: {t: status}, modus: modus === null ? undefined : {t: modus}}}; return M.trinn(); };
console.log(JSON.stringify([pr('running', 'heat'), pr('running', 'defrost'), pr('running', 'avriming'), pr('off', 'defrost'), pr('running', null), """ + varmer + """.test('defrost')]))""")
    sjekk("maskin: avriming i modusen vinner over «går» i statusen, og bare da", r == ["gaar", "rimer", "rimer", "av", "gaar", True], str(r))


def _skrevet(sjekk) -> None:
    """What was written is told in the point's own words everywhere, and numbers follow the language."""
    app = (HER / "app.js").read_text(encoding="utf-8")
    biter = [re.search(m, app, re.M).group(0) for m in (r"^const skrevetOrd = .*$", r"^const medKomma = .*$")]
    r = _node("""let SPRAAK = 'nb'; const S = {cache: {a: [{objid: 'binary-value,1', type: 'binary-value'}, {objid: 'analog-value,1', type: 'analog-value'}]}};
const lesTall = (v) => parseFloat(String(v).replace(',', '.')), verdiOrd = (p) => p.type + ':' + p.value;
""" + "\n".join(biter) + """
const o = (objid, v) => skrevetOrd({address: 'a', objid}, v), ut = [o('binary-value,1', '1'), o('binary-value,1', 'inactive'), o('analog-value,1', '21.5'), o('analog-value,1', null), medKomma(21.5)];
SPRAAK = 'en'; ut.push(medKomma(21.5)); console.log(JSON.stringify(ut))""")
    sjekk("skrevet: loggen, rapporten og spørrefeltet sier verdien med punktets egne ord", r == ["binary-value:active", "binary-value:inactive", "analog-value:21.5", "\u2013", "21,5", "21.5"], str(r))
    raa = [f for f in ("nabe-besok.js", "nabe-spor.js") if re.search(r"String\(e\.value\)|\$\{e\.value\}", (HER / "js" / f).read_text(encoding="utf-8"))]
    vakt = (HER / "js" / "nabe-felt.js").read_text(encoding="utf-8")
    app_ = (HER / "app.js").read_text(encoding="utf-8")
    los = re.search(r"^async function releaseSelected\(.*?^}$", app_, re.M | re.S).group(0)
    r = _node("""const T = (n) => n, $ = () => ({value: '8', disabled: false}), nabeBekreft = async () => true, status = () => {}, toast = () => {}, bevegelseAv = () => true, frisk = [], refreshMany = async (o) => frisk.push(o);
const S = {activeDev: {address: 'A'}, readOnly: false}, sendt = [], instansFor = (a) => (a === 'A' ? 11 : 22), rader = [1, 2, 3].map((n) => ({objid: 'analog-value,' + n, writable: true})), selectedVisible = () => rader;
const api = async (sti, b) => { sendt.push(b.address + b.instans); S.activeDev = {address: 'B'}; return {status: 'done'}; };
""" + los + """
releaseSelected().then(() => console.log(JSON.stringify([sendt, frisk.length])))""")
    sjekk("frigi: bytter du enhet mens det frigis, går resten fortsatt til den du valgte dem på", r == [["A11", "A11", "A11"], 0], str(r))
    tlf = (HER / "nabe_mobil.html").read_text(encoding="utf-8")
    biter = [re.search(m, tlf, re.M | re.S).group(0) for m in (r"^const IKKE_SLUPPET = [^\n]*$", r"^async function slipp\(.*?^}$")]
    r = _node("""const T = (n) => n, sagt = [], toast = (t) => sagt.push(t); let svar; const api = async () => { if (!svar) throw new Error('401'); return svar; };
""" + "\n".join(biter) + """
(async () => { const ut = []; for (svar of [{status: 'error', error: 'nei'}, null, {status: 'usikkert', error: 'kanskje'}, {status: 'done'}]) ut.push([await slipp('a', 'o', 8, true), IKKE_SLUPPET.get('a|o|8|') || '']); console.log(JSON.stringify([ut, sagt.length])); })()""")
    sjekk("telefon: et punkt som ikke slapp, regnes ikke som sluppet, og grunnen blir stående til det slipper",
          r == [[[False, "nei"], [False, "Telefonen må logge inn på nytt."], [False, "kanskje"], [True, ""]], 0] and "if (!await slipp(" in tlf, str(r))
    sjekk("skrevet: ingen av dem viser den rå verdien, heller ikke vinduet når du går", not raa and "String(o.value)" not in vakt and "feilet.set(nokkel(o)" in vakt, str(raa))


def _vinduer(sjekk) -> None:
    """Two windows with a plant each: neither makes the other one's forgotten, and a closed one is let go of."""
    import nabe_folg
    v = nabe_folg.Vinduer()
    v.hort("a", 0.0), v.sett("folg", "a", ["127.0.1.1", "127.0.1.2"])
    v.hort("b", 5.0), v.sett("folg", "b", ["127.0.1.2", "127.0.1.3"])
    begge, mitt = v.alle("folg"), v.mitt("folg", "a")
    stille = v.hort("b", 100.0)
    v.sett("folg", "a", ["127.0.1.9"])
    ny = v.alle("folg")
    borte = v.hort("b", 200.0)
    alene = v.hort("", 900.0)
    sjekk("vinduer: to vinduer med hvert sitt anlegg følges begge, og et som er lukket slippes",
          begge == ["127.0.1.1", "127.0.1.2", "127.0.1.2", "127.0.1.3"] and mitt == ["127.0.1.1", "127.0.1.2"] and not stille and ny[-1] == "127.0.1.9" and "127.0.1.1" not in ny
          and borte and v.alle("folg") == ["127.0.1.2", "127.0.1.3"] and v.mitt("folg", "a") is None, str((begge, ny, borte)))
    sjekk("vinduer: det siste vinduet slippes ikke, for telefonen kan se på alarmene uten det", not alene and v.alle("folg") == ["127.0.1.2", "127.0.1.3"], str(v.alle("folg")))


_LAAST = r"""
import ctypes, json, os, sys, time
from pathlib import Path
sys.path.insert(0, sys.argv[1]); os.chdir(sys.argv[1])
import server as s, nabe_modbus as nm, lokalnett as ln, nabe_mobil as mob
D, ut = Path(os.environ["NABE_DATA"]), {}
k = ctypes.windll.kernel32; k.CreateFileW.restype = ctypes.c_void_p; k.CloseHandle.argtypes = [ctypes.c_void_p]
sov, time.sleep = time.sleep, lambda t: sov(min(t, .01))
def laast(fil, f):
    h = k.CreateFileW(str(fil), 0x80000000, 0, None, 3, 0, None)          # nobody else may open it
    try: return f()
    except OSError as e: return type(e).__name__
    finally: k.CloseHandle(h)
def fil(navn, d):
    p = Path(navn); p.parent.mkdir(parents=True, exist_ok=True); p.write_text(json.dumps(d), encoding="utf-8"); return p
les = lambda p: json.loads(Path(p).read_text(encoding="utf-8"))
p = fil(s.RELEASE_FILE, {"a": {"due_ts": 1}}); s._load_pending()
laast(p, lambda: s._pending_add("b", {"due_ts": 2})); s._pending_add("c", {"due_ts": 3}); ut["slippes"] = sorted(les(p))
p = fil(s.SITES_FILE, {"10.1.2.0/24": {"navn": "Gammelt", "ranges": ["10.1.2.0/24"]}}); s.SITES.clear(); laast(p, s._load_sites)
s.SITES["10.1.3.0/24"] = {"navn": "Nytt", "ranges": ["10.1.3.0/24"]}; ut["laast"] = laast(p, s._save_sites); ut["lagret"] = s._save_sites(); ut["anlegg"] = sorted(les(p))
p = fil(s.NOTES_FILE, {"x": {"text": "gammel"}}); s.NOTES.clear(); laast(p, s._load_notes); s.NOTES["y"] = {"text": "ny"}; s._save_notes(); ut["notater"] = sorted(les(p))
kart = nm.MapStore(D / "m"); p = fil(kart.assign_file, {"mb:1": "a"}); ut["kart"] = laast(p, lambda: kart.assign("mb:2", "b")); kart.assign("mb:3", "c"); ut["tilordnet"] = sorted(les(p))
p = fil(s._besok_fil("k"), [{"t": 1}, {"t": 2}]); ut["besok"] = laast(p, lambda: s.lagre_besok(s.BesokBody(key="k", data={"enheter": {}}))); ut["besokene"] = len(les(p))
p = fil(D / "lokal.json", {"satt": {"Ethernet": {"ip": "10.1.2.9"}}}); ut["kort"] = laast(p, lambda: ln.les(p)); ut["satt"] = list(ln.les(p)["satt"])
mob.PAR_FIL = fil(D / "par.json", {"enheter": [{"navn": "T"}]}); ut["par"] = laast(mob.PAR_FIL, mob.par_les)
p = D / "skadet.json"; p.write_text("{halv", encoding="utf-8"); ut["skadet"] = [nm.les_hel(p, {}), p.exists(), (D / "skadet.json.skadet").exists()]
print("SVAR" + json.dumps(ut)); sys.stdout.flush(); os._exit(0)
"""


def _brannmur(sjekk) -> None:
    """A rule that blocks wins over one that allows, and is made by one wrong press. Only what is let in on this network is let in."""
    import nabe_mobil as nm
    src = (HER / "server.py").read_text(encoding="utf-8")
    a, b = src.index("def _brannmur_slipper"), src.index("def _brannmur_sjekk")
    rom: dict = {}
    exec("from typing import *\n" + src[a:b], rom)
    f, r = rom["_brannmur_slipper"], lambda h, p="Any", pr="UDP": {"handling": h, "profil": p, "protokoll": pr}
    svar = [f("Public", []), f("Public", [r("Allow", "Private")]), f("Public", [r("Allow", "Private, Public")]), f("Public", [r("Allow"), r("Block", "Public")]), f("Private", [r("Allow"), r("Block", "Public")]),
            f("DomainAuthenticated", [r("Allow", "Domain")]), f("Public", [r("Allow", "Any", "TCP")]), f("", [r("Allow", "Public")])]
    sjekk("brannmur: en regel som stopper går foran, TCP er ikke UDP, og domenenett er Domain", svar == ["nei", "nei", "ja", "stoppet", "ja", "ja", "nei", "nei"], str(svar))
    d = lambda **x: nm.brannmur_dom({"lest": True, "porter": [], "stopp": [], "nett": ["Public"], **x}, 8093)
    svar = [d(porter=["8093"]), d(porter="8093"), d(porter=["8094"]), d(), d(porter=["8093"], stopp={"profil": "Public", "protokoll": "TCP"}), d(porter=["8093"], stopp=[{"profil": "Private", "protokoll": "TCP"}]), d(lest=False), nm.brannmur_dom({}, 8093)]
    sjekk("brannmur: telefonen slipper inn bare på porten den bruker, og ulest er ikke åpent", svar == [True, True, False, False, "stoppet", True, None, None], str(svar))


def _objektliste(sjekk) -> None:
    """The list of what a device has, read from the kind that keeps silent, says no, loses lines or is switched off half way."""
    import asyncio
    import time
    import bacnet_core as bc

    def les(hva, n=100):
        spurt = {"mange": 0, "en": 0}

        class App:
            async def read_property_multiple(self, addr, params):
                spurt["mange"] += 1
                if hva == "taus":
                    raise asyncio.TimeoutError()
                if hva == "nei":
                    raise RuntimeError("reject: unrecognized-service")
                i = [int(p[12:-1]) for p in params[1]]
                if hva == "dor" and i[0] > 40 or hva == "hull" and 7 in i:
                    raise asyncio.TimeoutError()
                return [(params[0], "object-list", k, ("analog-input", k)) for k in i]

            async def read_property(self, addr, o, p, array_index=None):
                spurt["en"] += 1
                if p == "object-list" and array_index == 0:
                    return n
                if hva == "dor" and array_index != 0 or hva == "hull" and array_index == 7:
                    raise asyncio.TimeoutError()
                return ("analog-input", array_index)
        adr = f"liste-{hva}"
        bc.forget_caps(adr)
        t = time.monotonic()
        l = asyncio.run(bc.read_object_list(App(), adr, "device,1", batch=40))
        return len(l), l.hull, bc.caps_for(adr).get("rpm"), time.monotonic() - t < 6, spurt["mange"]
    svar = {h: les(h) for h in ("ok", "taus", "nei", "dor", "hull")}
    sjekk("objektliste: en enhet som tier om mange spørsmål på en gang leses ett for ett, og linjer som ikke kom blir sagt",
          svar["ok"][:4] == (100, 0, None, True) and svar["taus"][:4] == (100, 0, False, True) and svar["nei"][:4] == (100, 0, False, True)
          and svar["dor"][1] == 60 and svar["dor"][3] and svar["hull"][:3] == (99, 1, None), str(svar))


def _uten_navn(sjekk) -> None:
    """Names of nothing but spaces, and a device without the big question asked by those who only know that one."""
    import asyncio
    import bacnet_core as bc
    p = bc.shape_point("analog-input,2", {"object-name": "   ", "present-value": 2.0})
    sjekk("navn: bare mellomrom er ikke et navn, verken på et punkt eller en enhet",
          p["name"] == "" and bc.shape_point("analog-input,2", {"object-name": "RT1 "})["name"] == "RT1 " and bc.enhetsnavn(" ", 7) == "#7" and bc.enhetsnavn("Tavle", 7) == "Tavle")

    class App:
        mange = 0

        async def read_property_multiple(self, *_a):
            self.mange += 1
            raise asyncio.TimeoutError()

        async def read_property(self, addr, o, prop, array_index=None):
            if prop == "units":
                raise RuntimeError("property: unknown-property")
            return prop
    a = App()
    bc.forget_caps("uten-rpm")
    bc.caps_for("uten-rpm")["rpm"] = False
    d = asyncio.run(bc._rpm_chunk(a, "uten-rpm", ["device,1"], ["model-name", "units"], 3.0))
    sjekk("uten RPM: den som bare kan det store spørsmålet får svar likevel, og enheten blir ikke spurt om det den tier om",
          a.mange == 0 and d["device,1"]["model-name"] == "model-name" and bc.is_error(d["device,1"]["units"]), str(d))


def _bak_ruter(sjekk) -> None:
    """What stands behind a router is fetched through it, and a device that says nothing does not hold the others back."""
    ut = subprocess.run([sys.executable, "-c", """
import asyncio, json, os, tempfile, time
os.environ['NABE_DATA'] = tempfile.mkdtemp()
import server as s
class Nse:
    async def who_is_router_to_network(self, **k): spurt.append(k.get('network')); return []
class App:
    nse = Nse()
    async def read_property(self, addr, o, p, array_index=None):
        if str(addr) == '7:2': stille.append(p); await asyncio.sleep(60)
        return 'ROM ' + str(addr) if p == 'object-name' else 'Vrang'
app, spurt, stille, proevd = App(), [], [], []
async def who(a, dest, tid):
    return [{'address': x, 'device_instance': 100 + i, 'object_name': None, 'vendor_id': 5} for i, x in enumerate(['7:1', '7:2', '10.1.2.3', '8:1'])]
async def probe(a, adr, tid, sem, pacer=None):
    proevd.append(adr); return {'address': adr, 'device_instance': 900, 'object_name': 'NY', 'vendor_id': 5} if adr == '7:40' else None
async def forapp(*a, **k): return app
s.state['app'] = app; s._app_for, s._who_is, s.probe_host_unicast = forapp, who, probe
async def kjor(buss):
    r = await s.router_enheter(s.BakRuterBody(ruter='10.1.2.3', nett=7, buss=buss)); j = s.JOBS[r['job_id']]
    await asyncio.sleep(.1); tidlig = len(j.get('devices') or [])
    await j['task']; return tidlig, [[d['address'], d['object_name']] for d in j['result']['devices']]
async def alt():
    s.bc.TAALMOD = .01
    s_navn = s.berik_navn
    async def navn(a, d): await s_navn(a, d, timeout=.05)
    s.berik_navn = navn
    a = await kjor(False); b = await kjor(True); feil = await s.router_enheter(s.BakRuterBody(ruter='10.1.2.3', nett=0))
    return [a, b, [len(proevd), '7:1' in proevd], spurt, sorted(set(stille)), feil['status']]
print(json.dumps(asyncio.run(alt())))
"""], capture_output=True, text=True, encoding="utf-8", timeout=60, env={**os.environ, "PYTHONUTF8": "1"})
    linje = (ut.stdout.strip().splitlines() or [""])[-1]
    try:
        a, b, spurt, nett, stille, feil = json.loads(linje)
    except ValueError:
        a = b = spurt = nett = stille = feil = None
    sjekk("ruter: de som står bak hentes gjennom den, vises med en gang, og bare de på det nettet", a == [2, [["7:1", "ROM 7:1"], ["7:2", None]]] and nett == [7, 7] and feil == "error", linje + ut.stderr[-300:])
    sjekk("ruter: adresse for adresse finner den som ikke svarer på rop, uten å spørre de som er funnet", bool(b) and b[1] == [["7:1", "ROM 7:1"], ["7:2", None], ["7:40", "NY"]] and spurt == [126, False], linje)
    sjekk("ruter: en som er taus, blir ikke spurt om mer enn navnet", stille == ["object-name"], str(stille))


def _kontakt_samtidig(sjekk) -> None:
    """Six asked at once and one answered: five that are missing do not make a device gone. Five after one another do."""
    import nabe_kontakt
    def proev(samtidig):
        k = nabe_kontakt.Kontakt()
        k.folg([{"adr": "10.1.2.3", "navn": "A"}], 1000.0)
        k.noter("10.1.2.3", True, 20, 1001.0, 1000.9)
        for i in range(5):
            k.noter("10.1.2.3", False, 0, 1010.0 + i, 1000.9 if samtidig else 1005.0 + i)
        return k.status(1016.0)["10.1.2.3"]["s"]
    sjekk("kontakt: spørsmål som gikk tapt mens enheten svarte på et annet, er ikke en enhet som er borte", (proev(True) != "borte", proev(False)) == (True, "borte"), str((proev(True), proev(False))))


def _en_om_gangen(sjekk) -> None:
    """A controller that throws away what comes while it thinks is asked one thing at a time. A bad line is not."""
    import asyncio
    import random
    import time
    import bacnet_core as bc

    def les(hva):
        class App:
            travel, r = False, random.Random(3)

            async def read_property(self, addr, o, p, array_index=None):
                if hva == "en" and self.travel or hva == "linje" and self.r.random() < .45:
                    await asyncio.sleep(30)
                self.travel = True
                try:
                    await asyncio.sleep(.01)
                finally:
                    self.travel = False
                return p
        adr = f"bane-{hva}"
        bc.forget_caps(adr)
        bc.caps_for(adr)["rpm"] = False
        t = time.monotonic()
        d = asyncio.run(bc.read_objects_bulk(App(), adr, [f"analog-input,{i}" for i in range(40)], timeout=6))
        b = bc.BANER[adr]
        return sum(1 for v in d.values() if v.get("object-name")), b.en, b.ute, hva == "linje" or time.monotonic() - t < 9
    svar = {h: les(h) for h in ("vanlig", "en", "linje")}
    sjekk("kø: en regulator som bare tar ett spørsmål om gangen får ett om gangen, og da kommer alt",
          svar["vanlig"] == (40, False, 0, True) and svar["en"] == (40, True, 0, True) and svar["linje"][0] >= 30 and svar["linje"][1:3] == (False, 0), str(svar))


def _ur_ulest(sjekk) -> None:
    """What a schedule did not answer about is told, and no coming days are made up of it."""
    import asyncio
    import datetime
    import nabe_ur as nur
    from types import SimpleNamespace as N
    uke = [{"day": str(i), "entries": [{"time": "07:00", "value": 1}]} for i in range(7)]

    def les(taus=(), mangler=(), uka=uke):
        class App:
            async def read_property(self, addr, o, p):
                if p in taus:
                    raise asyncio.TimeoutError()
                if p in mangler:
                    raise RuntimeError("property: unknown-property")
                return {"weekly-schedule": [N(daySchedule=[]) for _ in range(7)], "exception-schedule": [], "schedule-default": 0}[p]
        return asyncio.run(nur.les_detalj(App(), "x", "schedule,1", [], uka, lambda v: v, Exception, datetime.date(2026, 1, 5)))
    p = ("effective-period",)
    svar = [(d["ulest"], len(d["forlop"])) for d in (les((), p), les(("exception-schedule",), p), les(p), les((), (*p, "exception-schedule")), les((), p, []), les(("weekly-schedule",), p, []))]
    sjekk("ur: det enheten ikke svarte på blir sagt, og dagene framover regnes ikke ut av det",
          svar == [([], 14), (["unntak"], 0), (["periode"], 0), ([], 14), ([], 14), (["uke"], 0)], str(svar))


def _hendelser(sjekk) -> None:
    """The device's alarm list, page by page: all of it, and nothing twice."""
    import asyncio
    from types import SimpleNamespace as N
    src = (HER / "server.py").read_text(encoding="utf-8")
    a = src.index("class _Hendelser(list)"); b = src.index("@app.post", a)
    rom: dict = {"asyncio": asyncio, "bc": N(objid_str=str), "_hendelse_kom": lambda e: None, "GetEventInformationRequest": lambda destination: N(lastReceivedObjectIdentifier=None)}
    exec("from typing import *\n" + src[a:b], rom)

    def app(antall, side, dum):
        alle, spurt = [f"av,{i}" for i in range(antall)], []

        async def request(req):
            i = 0 if dum or req.lastReceivedObjectIdentifier is None else alle.index(req.lastReceivedObjectIdentifier) + 1
            spurt.append(i)
            return N(moreEvents=i + side < antall, listOfEventSummaries=[N(objectIdentifier=o, acknowledgedTransitions=None, eventState="offnormal", notifyType="alarm") for o in alle[i:i + side]])
        return N(request=request), spurt
    ut = []
    for antall, side, dum in ((300, 10, False), (30, 10, True), (0, 10, False)):
        ap, spurt = app(antall, side, dum)
        l = asyncio.run(rom["_hendelsesliste"](ap, "x"))
        ut.append([len(l), len({x["objid"] for x in l}), len(spurt), l.hel])
    sjekk("alarmlista: alle sidene kommer med, og en enhet som gir samme side om igjen telles én gang", ut == [[300, 300, 30, True], [10, 10, 2, False], [0, 0, 1, True]], str(ut))
    import nabe_folg as nf
    F = nf.Folg()
    F.sett([{"adr": "A", "punkter": ["a,1", "a,2"], "verdi": {"a,1": 1, "a,2": 1}, "flagg": {"a,1": [], "a,2": []}}], ["A"], 1000.0)
    A, en, to, r = F.enheter["A"], {"objid": "a,1", "tilstand": "offnormal"}, {"objid": "a,2", "tilstand": "offnormal"}, []
    for t, h, hel in ((1020.0, [en, to], True), (1040.0, None, True), (1060.0, [en], False), (1080.0, [en], True), (1100.0, [], True)):
        F.ta_imot("A", {"a,1": 1, "a,2": 1}, {"a,1": [], "a,2": []}, t, hendelser=h, hel=hel)
        r.append((sorted(A.inne), dict(A.ganger)))
    sjekk("alarmlista: en alarm er ikke over fordi enheten ikke svarte på lista, eller ga bare deler av den",
          [x[0] for x in r] == [["a,1", "a,2"]] * 3 + [["a,1"], []] and r[-1][1] == {"a,1": 1, "a,2": 1}, str(r))


def _laast(sjekk) -> None:
    """A file somebody else holds for a moment is not an empty file. Taken for one, what was in it is gone at the next save."""
    if os.name != "nt":
        return
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as mappe:
        f = Path(mappe) / "laast.py"
        f.write_text(_LAAST, encoding="utf-8")
        r = subprocess.run([sys.executable, str(f), str(HER)], capture_output=True, text=True, encoding="utf-8", timeout=90,
                           env={**os.environ, "NABE_DATA": mappe, "PYTHONUTF8": "1"})
    m = re.search(r"^SVAR(.*)$", r.stdout, re.M)
    u = json.loads(m.group(1)) if m else {}
    sjekk("låst fil: punktene som skal slippes glemmes ikke om fila er opptatt når et nytt kommer til", u.get("slippes") == ["a", "b", "c"], str(u or r.stderr[-400:]))
    sjekk("låst fil: anleggsminnet og notatene som ikke lot seg lese ved start, skrives ikke over",
          u.get("laast") is False and u.get("lagret") is True and u.get("anlegg") == ["10.1.2.0/24", "10.1.3.0/24"] and u.get("notater") == ["x", "y"], str(u))
    sjekk("låst fil: registerkart, besøk, nettkort og telefoner sier fra i stedet for å tro at det er tomt",
          u.get("kart") == u.get("besok") == u.get("kort") == u.get("par") == "FilOpptatt" and u.get("tilordnet") == ["mb:1", "mb:3"] and u.get("besokene") == 2 and u.get("satt") == ["Ethernet"], str(u))
    sjekk("låst fil: en ødelagt fil legges til side og slettes ikke", u.get("skadet") == [{}, False, True], str(u.get("skadet")))


# Looked at one by one: the answer belongs to the whole window, or the window it is put into is thrown away when something else is opened.
_SETT = {"app.js $('roBtn').onclick", "app.js ?", "app.js lagreAnleggsnavn", "app.js lagreTagging", "app.js sp.onclick", "js/nabe-arbeidsliste.js ?", "js/nabe-bakover.js send",
         "js/nabe-besok.js window.aapneRapport", "js/nabe-covinc.js skriv", "js/nabe-del.js ?", "js/nabe-igang.js aapne", "js/nabe-kontakt.js folg",
         "js/nabe-kopier.js kjor", "js/nabe-mobil.js endre", "js/nabe-mobil.js klikk", "js/nabe-moderne.js ?", "js/nabe-moderne.js hentBakgrunn",
         "js/nabe-moderne.js takt", "js/nabe-punktlogg.js lagre", "js/nabe-start.js velg", "js/nabu-laas.js bogLaasOpp", "js/nabu-laas.js laasBytt",
         "nabe_del.html hent", "nabe_mobil.html gaa", "nabe_mobil.html pollEn"}
_USETT = {"app.js connectTo", "app.js selectDevice", "js/nabe-bakover.js window.aapneBakover", "js/nabe-modbus.js avbrytUtforsk",
         "js/nabe-modbus.js stoppSkann"}
# What they wait for never throws: it answers with an error instead, and the button is let go of then.
_KNAPP = {"app.js runScan", "js/nabe-felt.js lag.querySelector('#lvFrigi').onclick", "js/nabe-lokal.js lokalSett", "js/nabe-nyhetsbrev.js ?", "js/nabe-register.js ?",
          "js/nabe-ukeprogram.js lagreUke", "js/nabu-laas.js bogLaasOpp", "nabe_mobil.html m.onclick"}
# Files that are only read, or that are nobody's work: the shape of the window, the port, what is in a package, a simulator, a visit being looked at.
_RETT_LESING = {"nabe_app.py geo_fil", "nabe_knx.py f", "nabe_modbus.py f", "nabe_modbus.py fil", "nabe_nyhetsbrev.py Path(mappe) / FIL",
         "nabe_oppdater.py sigfil", "nabe_sim.py fil", "nabe_sim.py styrfil", "nabo_bog.py f", "server.py KI_VALG", "server.py PORT_FIL",
         "server.py f", "server.py fil", "server.py klar", "server.py meta"}


# Kept by address, and looked at: tied to what was read (S.cache), or only for the moment
_ADR = {"app.js ANNEN", "app.js BORTE_NAA", "app.js HVEM_VAR", "app.js ROMNAVN", "app.js per", "js/nabe-alarmhist.js SETT", "js/nabe-anlegg.js perEnhet",
        "js/nabe-felt.js feilet", "js/nabe-folg.js lestAv", "js/nabe-folg.js mis", "js/nabe-folg.js nyeSett", "js/nabe-folg.js sendt",
        "js/nabe-kontakt.js sagtOm", "js/nabe-lesing.js PST", "js/nabe-lesing.js START", "js/nabe-lesing.js TID", "js/nabe-start.js LEST_TELT"}


def _bevegelse(sjekk) -> None:
    """An entrance that holds its last picture («both») when that picture is the plain state holds nothing, but it wins over every
    later fade: the page it belongs to is then cut away and not let go. Eight pages and cards went out that way."""
    css = (HER / "nabe.css").read_text(encoding="utf-8")
    slutt: dict[str, str] = {}
    for m in re.finditer(r"@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}", css):
        slutt[m[1]] = ";".join(p for s, p in re.findall(r"([^{}]+)\{([^{}]*)\}", m[2]) if re.search(r"(^|,)\s*(to|100%)\s*(,|$)", s.strip()))
    rolig = {n for n, s in slutt.items() if all(re.fullmatch(r"\s*(opacity:\s*1|(transform|filter):\s*none|scale:\s*1|translate:\s*0|)\s*", x) for x in s.split(";"))}
    holder = []
    for sel, kropp in re.findall(r"([^{}]*)\{([^{}]*animation:[^{}]*)\}", css):
        if re.search(r"(^|;)\s*(opacity:\s*0|transform:|scale:|translate:)", kropp):
            continue
        for d in re.split(r",(?![^(]*\))", re.search(r"animation:([^;}]*)", kropp)[1]):
            if re.search(r"\bboth\b", d) and not re.search(r"\b(reverse|alternate|infinite)\b", d) and set(re.findall(r"[\w-]+", d)) & rolig:
                holder.append(sel.strip()[-60:])
    sjekk("bevegelse: ingen inngang sperrer for at det samme siden kan tone ut", len(rolig) > 20 and not holder, str(holder[:6]))
    sk, fl = ((HER / "js" / f).read_text(encoding="utf-8") for f in ("nabe-skjema.js", "nabo-flate.js"))
    sjekk("bevegelse: skjemaet tegnes den veien vannet og luften går, og kortet som forsvinner tar bakgrunnen med seg",
          "vannTegnes(l) || luftTegnes(l)" in sk and "'--tl'" in sk and "sb-h-ut" in fl and "sb-h-ut" in css)


_ENGELSK = r"""
const fs = require('fs'), vm = require('vm'), w = {}, c = vm.createContext({window: w, console, document: {documentElement: {lang: 'nb'}, addEventListener() {}}, T: (a) => a, SPRAAK: 'nb', navigator: {}, setTimeout, performance});
for (const f of ['nabe-skjema-ordbok', 'nabe-rom', 'nabe-tolk']) vm.runInContext(fs.readFileSync('js/' + f + '.js', 'utf8'), c); const t = w.nabeTolk;
const l = (s) => s.split('|').map((n, i) => ({name: n, type: /STS|ALM|Cmd|Status/.test(n) ? 'binary-input' : 'analog-value', value: 1, objid: 'x,' + i, description: '', status: []}));
const les = (s, heter) => { const q = l(s); t.naboer(q, heter); return [t.fabrikkAv(q), ...q.map((p) => { const x = t.tolkPunkt(p); return [x.sys, x.rom, x.art, x.sted || x.hvor, x.rolle].join('/'); })]; };
const a = 'SAT|RAT|SAT_SP|SF_SPD|RF_STS|HTG_VLV|FLT_ALM', to = [1, 2].map((n) => a.split('|').map((x) => `AHU-${n}.${x.replace(/_/g, '-')}`).join('|')).join('|');
console.log(JSON.stringify({kort: les(a), to: les(to), sie: les("B01'Ahu01'TSu|B01'Ahu01'TEx|B01'Ahu01'FanSu'Spd|B01'Ahu01'Hcl'Vlv'Pos|B01'Ahu01'Hcl'Pu'Cmd|B01'Ahu01'RotHExg'Spd"), ord: les('Supply Air Temp|Return Air Temp|Supply Fan Speed|Heating Valve'),
  norsk: les('360.001-RT401_MV|360.001-RT501_MV|360.001-JV401_AU|360.001-SB401_AU|SAT|RAT|SF_STS|HTG_VLV'), fcu: les('RaTemp|SaTemp|ClgSp|HtgSp|ChwVlvPos', 'FCU_102'), sone: les("B01'H103'RTemp|B01'H103'SpH|B01'H103'VlvPos|B01'H104'RTemp|B01'H104'SpH", 'AS1'), rt: les('A.RT|A.RT_SP|B.RT|B.RT_SP', 'Enhet 77')}));
"""


def _engelsk(sjekk) -> None:
    """Names NABE has not been taught plant by plant: American letters, Siemens' own way, and the controller of a room."""
    r = _node(_ENGELSK)
    if isinstance(r.get("feil"), str):
        sjekk("navn: engelske navn leses uten nettleser", False, r["feil"])
        return
    sjekk("navn: et aggregat med amerikanske forkortelser er et aggregat", r["kort"] == ["engelsk", "//temp/tilluft/pv", "//temp/avtrekk/pv", "//temp/tilluft/sp", "//vifte/tilluft/paadrag", "//vifte/avtrekk/drift", "//ventil/varmebatteri/paadrag", "//filter/inntak/alarm"], str(r["kort"]))
    sjekk("navn: to aggregater på én regulator holdes fra hverandre", r["to"][1] == "AHU 1//temp/tilluft/pv" and r["to"][8] == "AHU 2//temp/tilluft/pv", str(r["to"]))
    sjekk("navn: Siemens sine navn og hele engelske ord leses likt", r["sie"][1:] == ["//temp/tilluft/pv", "//temp/avtrekk/pv", "//vifte/tilluft/paadrag", "//ventil/varmebatteri/paadrag", "//pumpe/varmebatteri/start", "//gjenvinner/gjenvinner/paadrag"] and r["ord"][3] == "//vifte/tilluft/paadrag", str((r["sie"], r["ord"])))
    sjekk("navn: et anlegg med norske merker røres ikke, og RT alene lager ikke rom", r["norsk"][0] == "" and r["norsk"][1] == "360.001//temp/4/pv" and not any(x.split("/")[1] == "77" for x in r["rt"][1:]), str((r["norsk"], r["rt"])))
    e = _node(_ENGELSK.rsplit("console.log", 1)[0] + r"""
const s = fs.readFileSync('js/nabo-side.js', 'utf8'), a1 = s.indexOf('const NIAGARA_OK'), a2 = s.indexOf('const tfmGi');
const f = new Function('window', s.slice(a1, a2) + ';return {tfmAvEngelsk, tfmForslag};')(w);
const rad = (enh, navn) => { const q = l(navn); t.naboer(q, enh); return q.map((p) => ({key: enh + p.name, navn: p.name, enhetNavn: enh, sti: p.name, rett: {}, tfm: f.tfmAvEngelsk(p)})); };
const r = [...rad('AHU104', a), ...rad('RTU 4', a), ...rad('Norsk', '360.001-RT401_MV|360.001-RT501_MV|360.001-JV401_AU|360.001-SB401_AU')], g = f.tfmForslag(r);
console.log(JSON.stringify({antall: g.antall, blir: g.rader.map((x) => g.blir(x)), uten: f.tfmForslag(r.slice(-4))}));
""")
    sjekk("nabo: engelske aggregater får TFM-tagger med nummeret fra navnet, og norske røres ikke", e.get("antall") == 2 and e.get("uten") is None and e["blir"][:7] == ["360.104.RT401", "360.104.RT501", "360.104.RT401_SP", "360.104.JV401_AO", "360.104.JV501_Drift", "360.104.SB401_AO", "360.104.RD401_Feil"]
          and e["blir"][7] == "360.004.RT401" and len(set(e["blir"])) == 14, str(e)[:500])
    import nabu_inc
    from types import SimpleNamespace as _N
    o = "/x/points/360/004/Diverse/JV401"
    p = _N(kjent={o + "_AO"}, under={o + "_AO"}, art={o + "_AO": "num"})
    v = nabu_inc.velg("fan/inc_H.px", p, o, lambda q: "slot:" + q)[1]
    sjekk("nabu: en vifte som bare har pådrag, har noe å åpne, ellers skjules hele symbolet", "slotPathPopup" not in v or v["slotPathPopup"] == v["slotPathC"] != "slot:NA", str(v))
    sjekk("navn: romkontrolleren er rommet den heter, og ikke et aggregat", r["fcu"][:2] == ["", "/102/temp/rom/pv"] and r["fcu"][4] == "/102/temp/rom/sp" and r["sone"][1] == "/103/temp/rom/pv" and r["sone"][4] == "/104/temp/rom/pv", str((r["fcu"], r["sone"])))


def _halvlest(sjekk) -> None:
    """A device that was only read in part must not pass for a whole one, neither in a file nor on the front page. And who is asked about
    routers when the broadcast has been heard: those it cannot have reached."""
    app, ede, nabo, bog, hjem = ((HER / f).read_text(encoding="utf-8") for f in ("app.js", "js/nabe-eksport.js", "js/nabo.js", "js/nabo-bog.js", "js/nabe-hjem.js"))
    sjekk("lest: en halvlest enhet sies det fra om i fil, i NABO og på forsiden", "function ikkeFerdigLest" in app or "const ikkeFerdigLest" in app, "")
    sjekk("lest: hullene følger med til alle som lager fil", all(re.search(r"ikkeFerdigLest|halve|halvtOrd", s) for s in (ede, nabo, bog, hjem)), "")
    sjekk("lest: et punkt uten svar blir ikke en tom tagg i NABO eller en linje i EDE", "uleste++; continue;" in nabo and "p.unread && !String(p.name" in ede, "")
    import server as sv
    gml = (dict(sv.POOL), dict(sv.DEVICE_KORT), sv.SISTE_ENHETER)
    try:
        sv.POOL.clear()
        sv.POOL["k"] = {"local": "10.1.2.3/24", "app": None}
        sv.DEVICE_KORT.clear()
        sv.SISTE_ENHETER = type(gml[2])(["10.1.2.9", "10.1.3.9"]) if not isinstance(gml[2], dict) else {"10.1.2.9": {}, "10.1.3.9": {}}
        sv.DEVICE_KORT.update({"10.1.2.9": "k", "10.1.3.9": "k"})
        hoert, stille = sv._rutersporsmaal(True), sv._rutersporsmaal(False)
    finally:
        sv.POOL.clear()
        sv.POOL.update(gml[0])
        sv.DEVICE_KORT.clear()
        sv.DEVICE_KORT.update(gml[1])
        sv.SISTE_ENHETER = gml[2]
    sjekk("rutere: de kringkastingen ikke når, spørres én for én, og alle når ingen svarte", hoert == [("k", "10.1.3.9")] and len(stille) == 2, str((hoert, stille)))


def _kode(sjekk) -> None:
    r = subprocess.run(["node", "--expose-internals", "kodesjekk.js"], cwd=HER, capture_output=True, text=True, encoding="utf-8", timeout=60)
    try:
        u = json.loads(r.stdout)
    except ValueError:
        sjekk("kode: sidene lar seg lese som struktur", False, (r.stderr or r.stdout)[-400:])
        return
    sjekk("kode: hvert kall fra sidene finnes på serveren, med samme metode", u["kall"] > 250 and not u["ruter"], str(u["ruter"]))
    sjekk("kode: ingen knapp blir stående død når kallet feiler", u["funksjoner"] > 300 and not set(u["knapp"]) - _KNAPP, str(sorted(set(u["knapp"]) - _KNAPP)))
    ny = sorted(set(u["usett"]) - _USETT)
    sjekk("kode: ingen lagring uten at svaret blir sett på", not ny, f"se på dem, og bruk apiOk: {ny}")
    sjekk("kode: det NABU lager, havner på siden og anlegget det ble laget for", not u["side"], str(u["side"]))
    ny = sorted(set(u["adr"]) - _ADR)
    sjekk("kode: det som huskes per adresse, glemmes når en annen enhet har adressen", not ny, f"bruk perAdr(new Map()): {ny}")
    kilde = (HER / "server.py").read_text(encoding="utf-8")
    uten = [m.group(1) for m in re.finditer(r'@app\.post\("(/api/(?:[^"]*/)?(?:write|clock|test/svar))"\)\n(.*?)(?=\n@app\.|\nclass )', kilde, re.S)
            if not re.search(r"body\.instans", m.group(2)) and not (m.group(1) == "/api/test/svar" and kilde.count("instans=b.instans") == 2)]
    sjekk("kode: alt som endrer noe i anlegget, spør først hvilken enhet som svarer", not uten and kilde.count("await _feil_enhet(") >= 4, str(uten))
    ny = sorted(set(u["sent"]) - _SETT)
    sjekk("kode: et sent svar legges ikke inn i noe annet enn det som ble spurt om", not ny, f"spør med staarPaa eller lignende etter svaret: {ny}")
    rett = sorted({f"{f.name} {m.group(1)}" for f in HER.glob("*.py") if not f.name.startswith("selvtest")
                   for m in re.finditer(r"json\.loads\(\(?([\w.() /]+?)\)?\.read_text", f.read_text(encoding="utf-8"))} - _RETT_LESING)
    sjekk("kode: egne filer leses med les_hel, så en opptatt fil ikke blir en tom", not rett, str(rett))
    app_, tlf, vindu = ((HER / f).read_text(encoding="utf-8") for f in ("app.js", "nabe_mobil.html", "nabe_app.py"))
    skriv = re.search(r"^async function skrivPunkt\(.*?^}$", app_, re.M | re.S).group(0)
    svar = _node("""const T = (n) => n, sagt = [], toast = (x) => sagt.push(x), instansFor = () => 1, sendt = [], api = async (s, b) => { sendt.push(b); return {status: 'done'}; };
const S = {activeDev: {address: 'B'}, readOnly: false, pointIndex: new Map()};
""" + skriv + """
skrivPunkt({objid: 'analog-value,1', type: 'analog-value', name: 'x'}, {raa: '21', pri: 8, paa: 'A'}).then(() => console.log(JSON.stringify([sendt.length, sagt.length])))""")
    sjekk("skriv: skjemaet for et punkt på én enhet skriver aldri til en annen som er åpnet i mellomtiden", svar == [0, 1] and app_.count("paa: adr") >= 2, str(svar))
    sjekk("overstyrt: ingen får høre at alt er sluppet når spørsmålet ikke fikk svar",
          "if (!Array.isArray(r.overstyrt)) return;" in tlf and "S.mineLest" in tlf and "S.mine[+" not in tlf and 'mine = [{"naabar": True}]' in vindu)


def _traader(sjekk) -> None:
    """A plain def endpoint and everything given to a thread runs beside the event loop. Calling something off from there, in the moment
    Windows reported on the same connection, ended the loop: NABE stood on the screen and answered nothing. So none of them may touch it."""
    import ast
    tre = ast.parse((HER / "server.py").read_text(encoding="utf-8"))
    alle = {n.name: n for n in ast.walk(tre) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))}
    start = {n.name for n in tre.body if isinstance(n, ast.FunctionDef) and any(
        isinstance(d, ast.Call) and isinstance(d.func, ast.Attribute) and getattr(d.func.value, "id", "") == "app" for d in n.decorator_list)}
    ruter = len(start)
    for k in (c for c in ast.walk(tre) if isinstance(c, ast.Call)):
        navn = getattr(k.func, "attr", "")
        i_traad = {"to_thread": k.args[:1], "run_in_executor": k.args[1:2], "Thread": [x.value for x in k.keywords if x.arg == "target"]}.get(navn, [])
        start |= {a.id for a in i_traad if isinstance(a, ast.Name)}
    funn, sett = [], set()
    while start:
        f = start.pop()
        if f in sett or not isinstance(alle.get(f), ast.FunctionDef):
            continue
        sett.add(f)
        for c in ast.walk(alle[f]):
            if isinstance(c, ast.Call) and isinstance(c.func, ast.Attribute) and c.func.attr in (
                    "cancel", "create_task", "ensure_future", "put_nowait", "call_soon", "call_later", "set_result") and getattr(c.func.value, "id", "") != "vakt":
                funn.append(f"{f} linje {c.lineno}: .{c.func.attr}()")
            elif isinstance(c, ast.Name):
                start.add(c.id)
    sjekk("tråder: ingen annen tråd avlyser noe på løkka, og stopp midt i et skann tar ikke med seg NABE",
          ruter > 80 and not funn and isinstance(alle["job_cancel"], ast.AsyncFunctionDef), f"{ruter} ruter, {sorted(set(funn))}")


def kjor(sjekk) -> None:
    for f in (_traader, _brannmur, _hendelser, _ur_ulest, _objektliste, _en_om_gangen, _uten_navn, _bak_ruter, _kontakt_samtidig, _filer, _protokoll, _punktkontroll, _alarmveier, _alarmhistorie, _trendlogg, _ede, _vakta, _historie, _tolk, _ord, _ur, _maskinnr, _tegning, _planrom, _tilpass, _adresse, _vei, _spraaktraad, _ledning, _koblet, _avriming, _skrevet, _vinduer, _laast, _bevegelse, _engelsk, _halvlest, _kode):
        try:
            f(sjekk)
        except Exception as e:                                               # one part that fails must not hide the others
            sjekk(f"runde: {f.__name__.strip('_')} går uten feil", False, f"{type(e).__name__}: {e}"[:300])
