"""
NABE selvtest - kjør før du tar i bruk en endring.

    venv\\Scripts\\python.exe selvtest.py

Starter tre simulerte BACnet-enheter på 127.0.0.2-4 og en NABE på port 8099
bundet til 127.0.0.1, og kjører det en tekniker gjør: koble til, skanne,
lese punkter, skrive, frigi, live-lese, alarmer og rutere. Alt skjer på
PC-en; ingenting går ut på nettet. Avsluttes med 0 når alt er grønt.
"""
import asyncio
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path

import bacnet_core  # noqa: F401  (the simulated devices here need it too: a socket on Windows goes deaf after one "port unreachable")
from bacpypes3.ipv4.app import NormalApplication
from bacpypes3.local.analog import AnalogValueObjectCmd, AnalogInputObject
from bacpypes3.local.binary import BinaryInputObject, BinaryValueObject
from bacpypes3.local.device import DeviceObject
from bacpypes3.primitivedata import Date, Time
from bacpypes3.pdu import IPv4Address

HER = Path(__file__).parent
try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass
PORT = 8099
BASE = f"http://127.0.0.1:{PORT}"
ENHETER = [(2, 9001, "SIM-AHU01"), (3, 9002, "SIM-RT401"), (4, 9003, "SIM-VP01")]


class SkjevKlokkeDevice(DeviceObject):
    """A controller whose clock stands exactly one hour ahead: the wrong side of
    the summer/winter switch."""
    @property
    def localDate(self):
        return Date.now(time.time() + 3600)

    @localDate.setter
    def localDate(self, value):
        pass

    @property
    def localTime(self):
        return Time.now(time.time() + 3600)

    @localTime.setter
    def localTime(self, value):
        pass


def lag_alarmenhet(siste_oktett: int, instans: int, navn: str):
    """A device with alarms set up in four ways: a class with nobody in it, one with a supervisor (device 1234), a point that
    names a class that does not exist, and a point with no alarm at all. Kept apart from the other simulators: a point
    with intrinsic reporting runs the device's event machinery, and the timing tests should not share it."""
    from bacpypes3.basetypes import Destination, Recipient, EventTransitionBits, DaysOfWeek
    from bacpypes3.object import NotificationClassObject
    from bacpypes3.primitivedata import ObjectIdentifier
    dev = DeviceObject(objectIdentifier=("device", instans), objectName=navn, vendorIdentifier=999, maxApduLengthAccepted=1476,
                       segmentationSupported="noSegmentation", vendorName="NABE Simulator")
    app = NormalApplication(dev, IPv4Address(f"127.0.0.{siste_oktett}/8"))
    app.add_object(NotificationClassObject(objectIdentifier=("notification-class", 5), objectName=f"{navn}_KLASSE_TOM",
                                           notificationClass=5, priority=[1, 2, 3], ackRequired=EventTransitionBits([0, 0, 0]), recipientList=[]))
    app.add_object(NotificationClassObject(objectIdentifier=("notification-class", 6), objectName=f"{navn}_KLASSE_OVERVAKING",
                                           notificationClass=6, priority=[1, 2, 3], ackRequired=EventTransitionBits([0, 0, 0]),
                                           recipientList=[Destination(validDays=DaysOfWeek([1] * 7), fromTime=Time("00:00:00.00"), toTime=Time("23:59:59.99"),
                                                                      recipient=Recipient(device=ObjectIdentifier("device,1234")), processIdentifier=1,
                                                                      issueConfirmedNotifications=False, transitions=EventTransitionBits([1, 1, 1]))]))
    for nr, (klasse, ekte) in enumerate(((5, True), (6, True), (9, False), (None, True)), start=1):
        o = AnalogInputObject(objectIdentifier=("analog-input", nr), objectName=f"{navn}_P{nr}", presentValue=20.0, units="degreesCelsius", statusFlags=[0, 0, 0, 0])
        app.add_object(o)
        if klasse is not None:
            o.notificationClass = klasse
            o.eventEnable = EventTransitionBits([1, 1, 1])
    return app


def lag_enhet(siste_oktett: int, instans: int, navn: str, skjev_klokke: bool = False):
    dev = (SkjevKlokkeDevice if skjev_klokke else DeviceObject)(objectIdentifier=("device", instans), objectName=navn,
                       vendorIdentifier=999, maxApduLengthAccepted=1476,
                       segmentationSupported="noSegmentation", vendorName="NABE Simulator")
    app = NormalApplication(dev, IPv4Address(f"127.0.0.{siste_oktett}/8"))
    app.add_object(AnalogInputObject(objectIdentifier=("analog-input", 1), objectName=f"{navn}_RT401",
                                     presentValue=21.5, units="degreesCelsius", covIncrement=0.5,
                                     description="Romtemperatur", statusFlags=[0, 0, 0, 0]))
    app.add_object(AnalogValueObjectCmd(objectIdentifier=("analog-value", 1), objectName=f"{navn}_SP",
                                        presentValue=21.0, relinquishDefault=21.0,
                                        units="degreesCelsius", description="Settpunkt",
                                        statusFlags=[0, 0, 0, 0]))
    app.add_object(BinaryValueObject(objectIdentifier=("binary-value", 1), objectName=f"{navn}_DRIFT",
                                     presentValue="active", description="Drift",
                                     statusFlags=[0, 0, 0, 0]))
    if skjev_klokke:
        # A loop that hunts on purpose: room temperature and valve swing with
        # a period of five seconds, the valve a quarter turn ahead.
        app.add_object(AnalogInputObject(objectIdentifier=("analog-input", 2), objectName=f"{navn}_RT402",
                                         presentValue=21.0, units="degreesCelsius", covIncrement=0.5,
                                         description="Pendler", statusFlags=[0, 0, 0, 0]))
        app.add_object(AnalogInputObject(objectIdentifier=("analog-input", 3), objectName=f"{navn}_SB402",
                                         presentValue=50.0, units="percent", covIncrement=1.0,
                                         description="Pendler pådrag", statusFlags=[0, 0, 0, 0]))
    if skjev_klokke:
        # A sensor that is not connected (a fault, with its reason) and a binary
        # point the device calls an alarm while it is on.
        app.add_object(AnalogInputObject(objectIdentifier=("analog-input", 4), objectName=f"{navn}_FEIL",
                                         presentValue=0.0, units="degreesCelsius", description="Ubrukt",
                                         statusFlags=[0, 1, 0, 0], reliability="noSensor"))
        app.add_object(BinaryInputObject(objectIdentifier=("binary-input", 5), objectName=f"{navn}_ALARM",
                                         presentValue="active", polarity="normal", description="Alarm ved på",
                                         statusFlags=[1, 0, 0, 0], eventState="offnormal", alarmValue="active"))
        # A room at 18 degrees with its valve at 100 % and the setpoint at 21: the loop does all it can and nothing happens
        app.add_object(AnalogInputObject(objectIdentifier=("analog-input", 7), objectName=f"{navn}_RT403",
                                         presentValue=18.0, units="degreesCelsius", covIncrement=0.5,
                                         description="Rom uten effekt", statusFlags=[0, 0, 0, 0]))
        app.add_object(AnalogInputObject(objectIdentifier=("analog-input", 8), objectName=f"{navn}_SB403",
                                         presentValue=100.0, units="percent", covIncrement=1.0,
                                         description="Ventil full", statusFlags=[0, 0, 0, 0]))
        app.add_object(AnalogValueObjectCmd(objectIdentifier=("analog-value", 7), objectName=f"{navn}_RT403_SP",
                                            presentValue=21.0, relinquishDefault=21.0, units="degreesCelsius",
                                            description="Settpunkt", statusFlags=[0, 0, 0, 0]))
        # A pump that starts every six seconds, for the count of starts an hour
        app.add_object(BinaryInputObject(objectIdentifier=("binary-input", 6), objectName=f"{navn}_PUMPE",
                                         presentValue="inactive", polarity="normal", description="Sirkulasjonspumpe",
                                         statusFlags=[0, 0, 0, 0]))
    # Lets a test make the device go quiet: it keeps the subscription but
    # stops pushing, which is what a restarted controller looks like.
    app.stum = False
    orig = app.cov_notification
    def _cn(cov, apdu):
        return None if app.stum else orig(cov, apdu)
    app.cov_notification = _cn
    return app


LOOP = None
APPS = {}
MBSIM = None
KXSIM = None
MBRTU = None
KXSEC = None


def i_loop(fn):
    """Change a simulated device from the test thread, on the loop it lives in."""
    ferdig = __import__("threading").Event()

    def kjor():
        try:
            fn()
        finally:
            ferdig.set()
    LOOP.call_soon_threadsafe(kjor)
    ferdig.wait(5)


def kall(sti, data=None, timeout=30):
    req = urllib.request.Request(BASE + sti, method="POST" if data is not None else "GET",
                                 data=json.dumps(data).encode() if data is not None else None,
                                 headers={"Content-Type": "application/json", "Origin": BASE})
    # A virus scanner on a busy PC can cut a local connection (WinError 10053). A read is safe to ask again.
    for forsok in range(3):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read())
        except (ConnectionAbortedError, urllib.error.URLError) as e:
            grunn = getattr(e, "reason", e)
            if data is not None or forsok == 2 or not isinstance(grunn, ConnectionAbortedError):
                raise
            time.sleep(0.5)


def vent_jobb(jid, maks=60):
    slutt = time.time() + maks
    while time.time() < slutt:
        j = kall(f"/api/job/{jid}")
        if j.get("status") != "running":
            return j
        time.sleep(0.3)
    raise TimeoutError(f"jobb {jid} ble ikke ferdig")


RESULTAT = []


def sjekk(navn, ok, detalj=""):
    RESULTAT.append(bool(ok))
    print(f"  {'OK ' if ok else 'FEIL'}  {navn}{'  - ' + detalj if detalj else ''}", flush=True)


NYE_RYKTEST = r'''tallord: (() => { const nb = SPRAAK !== 'en';
    return visTall(21.54, 1) === (nb ? '21,5' : '21.5') && visTall(-2, 0) === '\u22122' && lesTall('21,5') === 21.5 && lesTall('\u221221.5') === -21.5 && lesTall('1 250,5') === 1250.5 && Number.isNaN(lesTall('21,5 C')) && Number.isNaN(lesTall(''))
      && verdiOrd({value: 'active'}) === T('på', 'on') && verdiOrd({value: 21.5, unit_symbol: '°C'}) === visTall(21.5) + ' °C' && verdiOrd({unread: true}) === '?'; })(),
  settpunktpar: (() => { const c = (v, u) => ({value: v, units: u || 'degrees-celsius'});
    return kanVaereSettpunkt(c(21), c(20)) === true && kanVaereSettpunkt(c(21), c(500)) === false && kanVaereSettpunkt(c(21), c(20, 'percent')) === false && kanVaereSettpunkt(c(0), c(20)) === false; })(),
  romnavn: (() => { const f = (n, b) => { const r = nabeRom.finn(n, b); return r ? [r.rom, r.sys].join('/') : null; }, e = (l) => { const m = nabeRom.plasser(l.map((r) => ({key: r, rom: r}))); return l.map((r) => m.get(r).etg).join(); };
    return f('pMpBus.SQ402.01_14.SpjldPos', '+01.14=360.003-SQ402 Rom 01-14 Spjeld') === '01-14/360.003' && f('360.001-RT401', 'Tilluft') === null && e(['01-14', '02-03', 'U1-11']) === '1,2,-1' && e(['A109', 'B201']) === '1,2' && e(['10.123', '20.214', '30.301', '01.05']) === '1,2,3,-1'; })(),
  stedsok: (() => { const s = [{key: '10.1.0.2-40', navn: 'Vestli skole', sist: 5, enheter: [{address: '10.1.0.7', object_name: 'DK_14', vendor: 'Beckhoff', device_instance: 1210}]}, {key: '10.2.0.0/24', navn: 'Svømmehallen', sist: 9, enheter: []}], q = (t) => nabeStedsok.finn(t, s);
    return q('')[0].sted === s[1] && q('vesti')[0].sted === s[0] && q('svomme')[0].sted === s[1] && q('1210')[0].sted === s[0] && q('10.1.0.7')[0].type === 'enhet' && q('10.9.0.0/24')[0].type === 'skann' && q('10.9.0.0/24')[0].n === 256
      && q('10.1.0.2-40')[0].type !== 'skann' && q('finnesikke')[0].type === 'ingen' && /<mark>Vest<\/mark>/.test(nabeStedsok.merk('Vestli', 'vest')); })(),
  bygget: (() => { const rom = Array.from({length: 24}, (_, i) => ({rom: `${1 + (i >> 3)}0${i % 8 + 1}`, hus: '', t: 21, sp: 21, avvik: 0, lys: i === 0, folk: null, luft: 40, co2: null, mengde: null, varme: null, kjol: null, persienne: null, ip: 'x', syser: []}));
    const sy = [{key: 'a', ip: 'x', type: 'ventilasjon', id: '360.001', nr: '360.001', navn: '', gaar: 1, fart: .8, deler: {til: .8, fra: .6, gjv: 'roterende', varme: 20, kjol: null, filter: true}, hoved: {v: 19}}, {key: 'k', ip: 'x', type: 'varme', id: '320.001', nr: '320.001', navn: 'Radiatorer', gaar: 1, fart: .7, deler: {pumpe: .7, ventil: 40, ventilLest: true, tur: 55, retur: 40}, hoved: {v: 55}}];
    const m = nabeBygget.modell({navn: 'x', rom, sy, ute: 3}, 1200), v = m.hus.flatMap((h) => h.vindu), inni = v.every((w) => w.x >= 0 && w.x + w.w <= 1200 && w.w > 0), c = document.createElement('canvas').getContext('2d'), p = {blekk: '#000', svak: '#888', tekst: '#555'};
    if (m.hus.length !== 1 || v.filter((w) => w.rom).length !== 24 || new Set(v.map((w) => w.y)).size < 3 || !inni || m.agg.length !== 1 || m.kurser.length !== 1) return false;
    for (const e of [...m.agg, ...m.kurser]) { e.fart = e.k.fart; } m.agg[0].vifter = {til: {x: 1, y: 1, r: 5}}; m.kurser[0].ror = {s: 12, y0: 0, yb: 80, x: 40}; m.kurser[0].hull = [];
    const d = nabeBygget.livData(m, p), taus = (m.agg[0].k.stille = m.kurser[0].k.stille = true, nabeBygget.livData(m, p));
    return !!c && (d.stille || (d.vifter[0].fart > 0 && d.vann[0].fart > 0)) && taus.vifter[0].fart === 0 && taus.vann.length === 0 && nabeBygget.farge(6) !== nabeBygget.farge(60) && typeof nabeLiv.koble === 'function'; })(),
  register: (() => { const p = (v, o) => ({objid: 'analog-value,1', type: 'analog-value', name: 'HR40001', value: v, modbus: {function: 'holding', address: 1}, ...o}), t = (v) => nabeRegister.tolk(p(v))[0];
    return t(217).felter.scale === .1 && t(65535).felter === null && nabeRegister.raa(p(1)) && !nabeRegister.raa(p(1, {name: 'Tilluft'})) && nabeRegister.tolk({knx: {ga: '1/1/1', lengde: 2}, name: '', value: 21.5})[0].felter.dpt === '9.001'; })(),
  maaler: (() => { const P = (n, v, u) => ({objid: n, name: n, description: '', type: 'analog-input', value: v, unit_symbol: u}), a = '9.9.9.7'; S.cache[a] = [P('320.001.OE501.Effekt', 42, 'kW'), P('320.001.OE501.Energi', 1284.4, 'MWh'), P('320.001.OE501.Tur', 71, '°C'), P('320.001-RT401', 55, '°C')];
    const l = nabeMaaler.avEnhet({address: a}), o = l.length === 1 && nabeMaaler.lesAv(l[0]); delete S.cache[a]; return !!o && l[0].slag === 'varme' && o.effekt === 42 && o.energi === 1284400; })(),
  urlys: (() => { const e = (time, value) => ({time, value}), s = {weekly: [{day: 'monday', entries: [e('06:00', 1), e('16:00', 0)]}], value: 0}, l = urSkala(s);
    return l(1) === 1 && l(0) === 0 && l(null) === null && urOrd(s, null) === T('Slipper', 'Releases') && urOrd(s, 'active') === T('På', 'On') && /6:00.*16:00/.test(urDagTekst(s, s.weekly[0].entries)); })(),
  taggdiff: (() => { const d = nfDiff('360.001.RT401 Feil', '360.001.RT401_Feil'), m = nfForskjell('A.1', 'A.2'); return d.foer === '360.001.RT401' && d.ut === ' ' && d.inn === '_' && d.etter === 'Feil' && /<s>1<\/s>/.test(m) && /<mark>2<\/mark>/.test(m)
      && utLinje({linje: 'a;b  ;c\td|x'}) === 'a;b;c d|x'.replace('b;', 'b ;') || utLinje({linje: 'a  |b'}) === 'a|b'; })(),
  bussknapper: (() => { const b = document.querySelector('#protValg [data-prot="mbus"]'), f = (e) => e.getAttribute('aria-checked'); if (!b) return false; const foer = f(b); b.click(); const etter_ = f(document.querySelector('#protValg [data-prot="mbus"]')); document.querySelector('#protValg [data-prot="mbus"]').click();
    return foer !== etter_ && f(document.querySelector('#protValg [data-prot="mbus"]')) === foer; })(),
  papir: (() => { const ekte = window.print, rot = document.documentElement, foer = rot.dataset.theme; let sett = ''; rot.dataset.theme = 'dark'; window.print = () => { sett = `${rot.dataset.theme}|${document.body.classList.contains('skriver-ark')}|${document.getElementById('arkUt').textContent}`; };
    skrivPapir('<h1>ark</h1>'); const under = rot.dataset.theme; window.dispatchEvent(new Event('afterprint')); window.print = ekte; const etter_ = rot.dataset.theme; if (foer === undefined) delete rot.dataset.theme; else rot.dataset.theme = foer;
    return sett === 'light|true|ark' && under === 'light' && etter_ === 'dark' && !document.body.classList.contains('skriver-ark') && !document.getElementById('arkUt').innerHTML; })(),
  navnsprak: (() => { const paa = SPRAAK === 'en', r = document.createElement('div'); T('Skrive til disse ur?', 'Write to these schedules?');
    r.innerHTML = '<div class="dlg-tekst">Tak, Ikke lest: Helligdager kunne ikke leses</div><button class="sch-tab" title="Drift lest, schedule,1"><span class="st-navn">Drift</span></button><div class="dlg-tittel">Skrive til disse ur?</div>';
    const foer = r.textContent; sveipSprak(r, true); const t = r.querySelector('.dlg-tittel').textContent, b = r.querySelector('.sch-tab');
    return SPRAAK === 'en' === paa && r.querySelector('.dlg-tekst').textContent === 'Tak, Ikke lest: Helligdager kunne ikke leses' && b.title === 'Drift lest, schedule,1' && b.textContent === 'Drift' && t === 'Write to these schedules?' && foer !== r.textContent; })(),
  kopihull: (() => { const k = {objid: 'calendar,1', navn: 'H', datoer: null}, m = {unntak: [], kalendere: [{objid: 'calendar,1', datoer: [{type: 'dato', dato: '2026-12-24'}]}]}, v = {unntak: true, kalendere: true};
    const a = nabeKopier.klargjor({unntak: null, ulest: ['unntak', 'calendar,1'], kalendere: [k]}, m, v), b = nabeKopier.klargjor({unntak: [], ulest: [], kalendere: [{...k, datoer: []}]}, m, v);
    return !a.unntak && !a.kalendere.length && a.ulest.length === 2 && b.unntak.length === 0 && b.kalendere.length === 1 && !b.ulest.length; })(),
  ikkesett: (() => { const c = S.cache, d = S.devices, p = (i, x) => ({objid: `analog-input,${i}`, type: 'analog-input', name: 'A_360_001_RT40' + i, value: 20, status: [], status_lest: true, ...x});
    const regel = !ikkeSett(p(1), '10.1.2.3') && ikkeSett(p(1, {unread: true}), '10.1.2.3') && ikkeSett(p(1, {status_lest: false}), '10.1.2.3') && !ikkeSett(p(1, {status_lest: false}), 'mb:10.1.2.3:502:1') && !ikkeSett(p(1, {type: 'file', status_lest: false}), '10.1.2.3');
    S.devices = [{address: 't-a', device_instance: 1}, {address: 't-b', device_instance: 2}]; S.cache = {'t-a': [p(1), p(2, {unread: true, value: null}), p(3, {value: 5})], 't-b': [p(1), p(2, {unread: true, value: null}), p(3, {value: 7})]};
    try { const r = nabeSammenlign.data('t-a', 't-b'); S.cache = {'t-a': S.cache['t-a']}; window.aapneAvvik(); const t = document.getElementById('spDekning').textContent; document.getElementById('avvikOverlay').hidden = true;
      return regel && r.like.length === 1 && r.ulest.length === 1 && r.maal.length === 1 && / 1 (of|av) 2 /.test(t); } finally { S.cache = c; S.devices = d; } })(),
  sammenlign: (() => { const p = (i, name, value, type = 'analog-value') => ({objid: `${type},${i}`, type, instance: i, name, value, description: ''}), c = S.cache;
    S.cache = {...c, 't-a': [p(1, 'A_360_001_RT401', 21, 'analog-input'), p(2, 'A_360_001_RT401_SP', 20), p(3, 'A_360_001_JV401_MAN', 0), p(4, 'A_563_101_RT601_SP', 21), p(5, 'A_360_001_SB401_C', 5)], 't-b': [p(1, 'B_360_002_RT401', 19, 'analog-input'), p(2, 'B_360_002_RT401_SP', 22), p(3, 'B_360_002_JV401_MAN', 0), p(4, 'B_563_102_RT601_SP', 21)],
      't-c': [p(1, 'Noe helt annet', 1), p(2, 'Og enda noe', 2)]};
    try { const d = nabeSammenlign.data('t-a', 't-b'), sp = d.innst[0]; return d.innst.length === 1 && sp.sys.startsWith('360.001 ') && sp.hale === 'RT401_SP' && sp.b.value === 22 && d.maal.length === 1 && d.like.length === 1
      && d.bareA.map((r) => r.sys).sort().join() === '360.001,563.101' && d.bareB.length === 1 && d.bareB[0].n === 1 && nabeSammenlign.likest('t-a', [{address: 't-a'}, {address: 't-c'}, {address: 't-b'}]) === 't-b'; } finally { S.cache = c; } })(),
  romuten: (() => { const h = gsAnleggHtml({anlegg: [], rom: [{ip: 't', rom: '101', enhet: 'E', t: null, co2: 612}, {ip: 't', rom: '102', enhet: 'E', t: 21.46, co2: null}, {ip: 't', rom: '103', enhet: 'E', t: null, co2: null}]}); return h.includes('612 ppm') && /21[.,]5 °C/.test(h) && h.includes('103'); })(),
  egetnavn: (() => { const d = S.devices, n = S.notes, a = {address: 't-1', device_instance: 1, object_name: 'Beckhoff_0'}, b = {address: 't-2', device_instance: 2, object_name: 'Beckhoff_0'}; S.devices = [a, b]; S.notes = {};
    try { const foer = navnPaaEnhet(a); S.notes = {'navn|t-1|1': {text: 'Kjeller nord', updated: 1}}; return foer !== 'Beckhoff_0' && foer.startsWith('Beckhoff_0 ') && navnPaaEnhet(a) === 'Kjeller nord' && navnPaaEnhet(b) === 'Beckhoff_0' && enhNavn(a) === 'Kjeller nord' && !noteFor(a); } finally { S.devices = d; S.notes = n; } })(),
  ugyldigomraade: (() => { const f = document.getElementById('rangeInput'), v = f.value, d = S.devices, w = window.fetch, l = document.getElementById('rutevakt'); let kall = 0; window.fetch = (...a) => { kall++; return w(...a); };
    S.devices = [{address: '9.9.9.1', object_name: 'x', _range: '9.9.9.0/24'}];
    try { f.value = '10.1.2'; runScan(); const a = f.value === '10.1.2.0/24' && !l.hidden && l.textContent.includes('10.1.2.0/24'); f.value = '10.1.2.300'; runScan(); return a && f.value === '10.1.2.300' && /300/.test(l.textContent) && kall === 0 && S.devices.length === 1; }
    finally { window.fetch = w; S.devices = d; f.value = v; l.hidden = true; f.blur(); } })(),
  roligigjen: (() => { const e = document.createElement('div'); settRolig(e, '<p class="a">1</p>'); e.innerHTML = '<table></table>'; settRolig(e, '<p class="a">1</p>'); const f = e.firstChild; settRolig(e, '<p class="a">1</p>'); return !!e.querySelector('.a') && !e.querySelector('table') && e.firstChild === f; })(),
  slippenhet: (() => { const kl = document.body.className, d = S.devices, a = S.activeDev, p = S.points, x = S.pointIndex, c = S.cache; S.devices = [{address: 't-s', object_name: 'S'}]; S.activeDev = S.devices[0]; S.points = [{objid: 'analog-value,1', type: 'analog-value', instance: 1, name: 'x', value: 1}]; S.cache = {'t-s': S.points};
    try { slippEnheten(); renderPoints(); return S.activeDev === null && !S.points.length && document.getElementById('sbPts').textContent === '1'; } finally { S.devices = d; S.activeDev = a; S.points = p; S.pointIndex = x; S.cache = c; visAntall(); document.body.className = kl; } })(),
  doren: (() => { const r = nabeVei.rekt({x: -20, y: 10, w: 60, h: 40}); return r.x === 0 && r.w === 40 && r.h === 40 && nabeVei.rekt({x: 0, y: innerHeight + 5, w: 50, h: 50}) === null && nabeVei.rekt(null) === null && ['inn', 'ut', 'omstokk', 'enhet', 'tilbake'].every((k) => typeof nabeVei[k] === 'function'); })(),
  kuldegrader: nabeLiv.kaldt(-2) && !nabeLiv.kaldt(3) && !nabeLiv.kaldt(NaN) && !nabeLiv.kaldt(-80) && typeof nabeLiv.sno === 'function' && typeof nabeLiv.kappe === 'function',
  enogsamme: (() => { const e = document.createElement('span'), m = nabeMerke(); document.body.append(e); nabeSpeil(e); m.classList.add('kos'); speilNaa(); const med = e.classList.contains('kos') && !e.classList.contains('brand-mark'); m.classList.remove('kos'); speilNaa(); const uten = !e.classList.contains('kos'); e.remove(); speilNaa(); return med && uten && !SPEIL.has(e) && nabeMerke() === m; })(),
  hopper: (() => { const e = document.getElementById('brandMark'), a = nabeVei.nabe(e); return !!a && a.w > 6 && a.s.classList.contains('nabe') && nabeVei.nabe(null) === null && (nabeVei.hopp(null, e), a.s.style.opacity === ''); })(),
  smalogutentag: (() => { const w = document.getElementById('pointsWrap'), foer = [S.activeDev, S.points, S.pointIndex, w.innerHTML, w.style.width, localStorage.getItem('nm-bacnet-prefs')], d = {address: '10.0.0.9', object_name: 'Smal', vendor_name: ''}; try { S.activeDev = d; S.points = [{objid: 'analog-input,1', type: 'analog-input', instance: 1, name: 'RT40', description: 'Tilluft', value: 20, unit_symbol: '', status: []}]; S.pointIndex = new Map(S.points.map((p) => [p.objid, p])); w.style.width = '460px'; savePrefs({colHidden: ['name']}); renderPoints.naa = true; renderPoints(); const uten = !!w.querySelector('td.c-desc') && !w.querySelector('td.c-name'); savePrefs({colHidden: []}); renderPoints(); return (uten && !!w.querySelector('td.c-name')) || `${uten} ${w.clientWidth} ${w.innerHTML.slice(0, 240)}`; } finally { renderPoints.naa = false; S.activeDev = foer[0]; S.points = foer[1]; S.pointIndex = foer[2]; w.innerHTML = foer[3]; w.style.width = foer[4]; if (foer[5] === null) localStorage.removeItem('nm-bacnet-prefs'); else localStorage.setItem('nm-bacnet-prefs', foer[5]); } })(),
  tabellbareen: (() => { const w = document.getElementById('pointsWrap'), foer = [S.activeDev, S.points, w.innerHTML, w._bredde, w._tilTopps, renderPoints]; let n = 0; try { renderPoints = () => { n++; tabellPasser(); }; S.activeDev = null; S.points = []; w.innerHTML = '<div><table><tbody><tr><td>x</td></tr></tbody></table></div>'; w._bredde = 1; tabellPasser(); const hjem = n; S.activeDev = {address: '10.0.0.11'}; S.points = [{}]; w.innerHTML = '<table><tbody><tr><td>x</td></tr></tbody></table>'; tabellPasser(); return (hjem === 0 && n === (w.clientWidth ? 1 : 0)) || `${hjem} ${n} ${w.clientWidth}`; } finally { renderPoints = foer[5]; S.activeDev = foer[0]; S.points = foer[1]; w.innerHTML = foer[2]; w._bredde = foer[3]; w._tilTopps = foer[4]; } })(),
  synligefolger: (() => { const f = [S.points, S.filters], p = (n) => ({objid: `analog-input,${n}`, type: 'analog-input', instance: n, name: `RT${n}`, value: n, status: []}); try { S.points = [p(1)]; const en = visiblePoints().length; S.points = [p(1), p(2), p(3)]; const tre = visiblePoints().length; S.filters = {...S.filters, q: 'RT2'}; return (en === 1 && tre === 3 && visiblePoints().length === 1) || `${en} ${tre} ${visiblePoints().length}`; } finally { [S.points, S.filters] = f; } })(),
  tabellpasser: (() => { const w = document.getElementById('pointsWrap'), foer = [S.activeDev, S.points, S.pointIndex, w.innerHTML, w.hidden, S.selected]; try { S.activeDev = {address: '10.0.0.10', object_name: 'Under', vendor_name: ''}; S.selected = null; S.points = Array.from({length: 40}, (_, i) => ({objid: `analog-input,${i}`, type: 'analog-input', instance: i, name: `RT${i}`, description: `Tilluft ${i}`, value: i, unit_symbol: '', status: []})); S.pointIndex = new Map(S.points.map((p) => [p.objid, p])); renderPoints.naa = true; renderPoints(); w.hidden = false; w._bredde = 0; w._tilTopps = true; w.scrollTop = 200; tabellPasser(); return (w._bredde === w.clientWidth && w._tilTopps === false && w.scrollTop === 0 && !!w.querySelector('tbody tr')) || `${w._bredde} ${w.clientWidth} ${w._tilTopps} ${w.scrollTop}`; } finally { renderPoints.naa = false; S.activeDev = foer[0]; S.points = foer[1]; S.pointIndex = foer[2]; w.innerHTML = foer[3]; w.hidden = foer[4]; S.selected = foer[5]; } })(),
  sidenstaar: (() => { const w = document.createElement('div'); w.innerHTML = '<div class="tom-hjem"><i>1</i></div>'; const n = w.firstChild, a = S.activeDev; nabeHjem.gjem(w); const borte = !w.firstChild; S.activeDev = null; const fram = nabeHjem.fram(w), samme = w.firstChild === n, igjen = nabeHjem.fram(w); S.activeDev = a; return borte && fram && samme && igjen === false; })(),
  kommapunktum: medPunktum('10,4,12,0/24') === '10.4.12.0/24' && medPunktum('10.1.2.1,10.1.2.5') === '10.1.2.1,10.1.2.5' && parseRanges('10,4,12,1; 10,4,12,9').join() === '10.4.12.1,10.4.12.9',
  bbmdtilbud: (() => { const d = S.devices, r = S.scanRanges, b = S.bbmder, c = S.cache, kl = document.body.className;
    S.devices = [{address: '10.99.1.5', ip: '10.99.1.5', device_instance: 5, object_name: 'Hoved', vendor_name: 'x', _range: '10.99.1.0/24', _seen: []}]; S.scanRanges = ['10.99.1.0/24']; S.cache = {}; S.bbmder = new Map([['10.99.1.5', ['10.99.1.5:47808', '10.99.2.5:47808', '10.99.3.5:47808']]]);
    try { renderDevices(); const k = document.querySelector('#devList .nett-til'); return !!k && k.dataset.ip === '10.99.1.5' && /2/.test(k.textContent); } finally { S.devices = d; S.scanRanges = r; S.bbmder = b; S.cache = c; renderDevices(); document.body.className = kl; } })(),
  edeskille: (() => { const d = S.devices, c = S.cache, a = S.activeDev; S.devices = [{address: 't-e', device_instance: 1, object_name: 'E'}]; S.cache = {'t-e': [{objid: 'analog-value,1', type: 'analog-value', instance: 1, name: 'x', value: 1}]}; S.activeDev = null;
    try { exportEDE(); const l = document.getElementById('edeUtOverlay'), ok = !!l && !l.hidden && !!document.getElementById('edeBody') && !!document.getElementById('edeMeta'); if (l) l.hidden = true; return ok; } finally { S.devices = d; S.cache = c; S.activeDev = a; } })(),
  engang: (() => { let n = 0; const f = enGang(() => ++n); return f() === 1 && f() === 1 && n === 1; })(),
  systemerspares: (() => { const l = [{objid: 'analog-input,1', type: 'analog-input', instance: 1, name: '360.007-RT401', description: 'Tilluft', value: 19, units: 'degrees-celsius'}, {objid: 'binary-input,1', type: 'binary-input', instance: 1, name: '360.007-JV401', value: 'active'}];
    const a = nabeSkjema.systemeneI(l, 'x'), b = nabeSkjema.systemeneI(l, 'x'); l[0].value = 20; const k = b[0] && b[0].komp.find((q) => q.kode === 'RT401'); return a === b && !!k && k.pkt.pv.value === 20; })(),
  sidebytte: typeof sideBytte === 'function' && typeof visMeny === 'function' && (() => { let trykt = 0; visMeny('Prøve', [{t: 'Ett', k: () => { trykt++; }}, {t: 'To', av: true, k: () => { trykt += 10; }}], 20, 20); const m = document.getElementById('radmeny'), b = m && m.querySelector('button'); if (b) b.click(); lukkRadmeny(); return !!m && trykt === 1 && !document.getElementById('radmeny'); })(),
  kontaktside: !!window.nabeKontakt && window.nabeKontakt.stand('9.9.9.1') === 'ukjent' && window.nabeKontakt.borte('9.9.9.1') === false,
  temarolig: (() => { const e = document.documentElement, f = e.dataset.theme; e.dataset.theme = f === 'light' ? 'dark' : 'light'; void document.body.offsetHeight; const n = document.getAnimations().length; if (f) e.dataset.theme = f; else delete e.dataset.theme; void document.body.offsetHeight; return n < 400; })(),
  alarmsignal: (() => { const p = (objid, type, name, value, status) => ({objid, type, instance: +objid.split(',')[1], name, value, status, description: ''});
    const pk = (st) => [p('binary-input,1', 'binary-input', '360.009-JV401', 'active'), p('binary-input,2', 'binary-input', '360.009-QD401_AL', 'active', st), p('analog-input,1', 'analog-input', '360.009-RT401', 18)];
    return window.nabeSkjema.alarmSignaler(pk([])) === 1 && window.nabeSkjema.alarmSignaler(pk(['in-alarm'])) === 0; })(),
  alarmlikt: (() => { const p = (name, value, mer) => ({objid: 'binary-input,1', type: 'binary-input', instance: 1, name, value, status: [], description: '', ...mer}), i = (q) => hasFlag(q, 'in-alarm');
    const feil = p('370.001-JP403_Err', 'active'), stille = p('370.001-JP403_Err', 'inactive'), snudd = p('360.001-JV401_Err', 'inactive', {state_text: ['Alarm', 'Normal']}), kv = p('BV1', 'active', {description: 'Kvitter alarmer'});
    const vakt = p('360.001-QT401', 'active'), vist = window.nabeSkjema.alarmstand; if (i(vakt) || vist(vakt) !== null || !i({...vakt, state_text: ['Normal', 'Frostfare']}) || vist({...vakt, state_text: ['Utl\u00f8st', 'OK']}) !== false || i(p('Supply air pressure sensor auto zero calibration', 'active'))) return false;
    const sen = {...p('BV7', 'active'), description: ''}, foer = i(sen); sen.description = 'Feil avtrekksvifte'; if (foer || !i(sen)) return false;
    return i(feil) && !i(stille) && i(snudd) && !i({...snudd, value: 'active'}) && !i(kv) && !i(p('Alarm_Reset', 'active')) && !i(p('Alarm enable', 'active')) && i(p('A1', 'active', {description: 'SD1T Blokk A - systemfeil'}))
      && flagCounts([feil, stille, snudd, kv])['in-alarm'] === 2 && flaggKlasse(feil) === 'alarm' && !flaggene(stille).length && window.nabeSkjema.alarmNavn({name: 'x', description: 'SD2T Fellesfeil'}) === 'Fellesfeil'; })(),
  klonetavvik: (() => { const l = (v) => [{objid: 'analog-input,1', type: 'analog-input', name: 'RT601', value: v, units: 'degrees-celsius'}, {objid: 'analog-value,1', type: 'analog-value', name: 'RT601_SP', value: 21, units: 'degrees-celsius'}];
    const c = {'9.9.9.1': l(25), '9.9.9.2': l(17), '9.9.9.3': l(21)}, a = settpunktAvvik(c); return a.length === 3 && a.every((x) => c[x.ip].includes(x.p) && c[x.ip].includes(x.sp)) && a.find((x) => x.ip === '9.9.9.2').avvik === -4; })(),
  romblokk: (() => { const P = (n, d, v, u, t) => ({objid: n, name: n, description: d, type: t || 'analog-value', value: v, units: u || '', unit_symbol: u === 'percent' ? '%' : ''}), F = 'Sone_2.M2_107_563214.';
    const l = [P(F + 'RT', 'Romtemperatur', 22.9, 'degrees-celsius'), P(F + 'RT_SP', 'Basis settpunkt', 21, 'degrees-celsius'), P(F + 'RT_SP_ADJ', 'Lokalt settpunkt', 2.5, 'degrees-celsius'), P(F + 'RT_WSP', 'Arbeidende settpunkt', 23.5, 'degrees-celsius'), P(F + 'SB_Gn', 'P\u00e5drag gulvvarme', 40, 'percent'),
      P('Sone_3.M3_115_563214.SK5xx_POS', 'Aktuell spjeldposisjon', 100, 'percent'), P('Sone_4.M4_117_56311.SK4xx_FLOW', 'Aktuell luftmengde', 12, 'cubic-meters-per-hour'), P('Sone_1.M1_110_5631XX.RT', 'Romtemperatur', 21, 'degrees-celsius')];
    const r = nabeSkjema.byggSystemer(l, '').flatMap((s) => [...s.romData.values()]), a = r.find((x) => x.rom === '214'); return r.map((x) => x.rom).sort().join() === '1XX,214,311' && !!a && a.temp.value === 22.9 && a.tempSp.value === 23.5 && a.varme.value === 40 && a.luft.value === 100
      && tabellGruppe(l[0]).t === (SPRAAK === 'en' ? 'Room 214' : 'Rom 214') && tabellGruppe(P('360.001-RT401', '', 1)).t === '360.001'; })(),
  maalerbak: (() => { const c = S.cache, d = S.devices, P = (i, n, b, v, u) => ({objid: 'analog-value,' + i, type: 'analog-value', name: n, description: b, value: v, unit_symbol: u}); S.devices = [{address: 't-m', object_name: 'M'}];
    S.cache = {'t-m': [P(1, '.avEnergyHeat01', 'M\u00e5lerstand m\u00e5ler 1', 36401, 'kWh'), P(2, '.avPowerHeat01', 'Aktuell effekt m\u00e5ler 1', 9.6, 'kW'), P(3, '.avFTempHeat01', 'Flowtemp m\u00e5ler 1', 37.4, '\u00b0C'), P(4, '.avRTempHeat01', 'Returtemp m\u00e5ler 1', 28.1, '\u00b0C'), P(5, '.avFlowHeat01', 'Flow m\u00e5ler 1', 0.9, 'm\u00b3/h'), P(6, 'SF_Power2', '', 1, 'kW'), P(7, 'SF_Flow2', '', 2, 'm\u00b3/h')]};
    try { const l = nabeMaaler.maalere(new Set(['t-m'])); return l.length === 1 && l[0].slag === 'varme' && l[0].r.energi.value === 36401 && l[0].r.effekt.value === 9.6 && l[0].r.tur.value === 37.4 && l[0].r.retur.value === 28.1 && l[0].r.flow.value === 0.9; } finally { S.cache = c; S.devices = d; } })(),
  hovedstokk: (() => { const T1 = (k, d, v) => ({objid: k, name: '320.' + k, description: d, type: 'analog-input', value: v, units: 'degrees-celsius'}), J = (k, d) => ({objid: k, name: '320.' + k, description: d, type: 'binary-input', value: 'active', units: ''});
    const s = nabeSkjema.byggSystemer([T1('030-RT401', 'Tur hovedstokk', 65), T1('030-RT501', 'Retur hovedstokk', 40), J('030-JP401', 'Pumpe hovedstokk'), T1('031-RT401', 'Tur radiatorkurs', 60), T1('031-RT501', 'Retur radiatorkurs', 44), J('031-JP401', 'Pumpe radiatorkurs'), T1('012-RT401', 'Tur hovedstokk', 66), T1('012-RT501', 'Retur hovedstokk', 61)]);
    const r = nabeSkjema.tegnKurser(s.filter((x) => x.type === 'varme'), 'varme'), e = document.createElement('div'); e.innerHTML = `<svg>${r.svg}</svg>`; const h = [...e.querySelectorAll('.tg-hodedeler')], k = [...e.querySelectorAll('.tg-krets')], hor = [...e.querySelectorAll('.tg-ror.hoved')].map((x) => +/^M\S+ (\S+)H/.exec(x.getAttribute('d'))[1]);
    return h.map((x) => x.dataset.sys).join() === '320.012,320.030' && k.length === 1 && k[0].dataset.sys === '320.031' && !!h[1].querySelector('[data-o="030-JP401"]') && !k[0].querySelector('[data-o="030-JP401"]') && Math.max(...hor) > r.hoyde - 120; })(),
  varmepumper: (() => { const T1 = (k, d, v) => ({objid: k, name: '370_001_' + k, description: d, type: 'analog-input', value: v, units: 'degrees-celsius'}), J = (k, d, t) => ({objid: k, name: '370_001_' + k, description: d, type: t || 'binary-output', value: 'active', units: ''});
    const s = nabeSkjema.byggSystemer([T1('RT401', 'Tur VP1 IK001', -1.6), T1('RT402', 'Tur VP2 IK002', -.3), T1('RT403', 'Tur VP3 IK003', -.3), J('JP501_D', 'Tur VP1 IK001', 'binary-input'), J('JP501_S', 'Pumpe VP1 IK001'), J('JP502_S', 'Pumpe VP2 IK002'), J('JP503_S', 'Pumpe VP3 IK003'), T1('RT404', 'Temperatur tur VP mot akku.tank', -.6), T1('RT502', 'Temperatur retur VP fra akku.tank', 1.2),
      T1('RT001', 'Temperatur akku.tank niv\u00e5 1, bunn', -.7), T1('RT002', 'Temperatur akku.tank niv\u00e5 2', -.8), T1('RT406', 'Tur Ventilasjon', -.5), T1('RT503', 'Retur ventilasjonskurs', 2.2), J('JP403_S', 'Pumpe ventilasjon'), J('JP404_S', 'Pumpe ventilasjon')]);
    const r = nabeSkjema.tegnKurser(s, 'kjoling'), e = document.createElement('div'); e.innerHTML = `<svg>${r.svg}</svg>`; const u = [...e.querySelectorAll('.tg-kildeenhet')], snudd = (o) => { const x = e.querySelector(`[data-o="${o}"]`); return !!x && /rotate\(-90/.test(x.innerHTML); };
    return u.length === 3 && ['JP501_S', 'JP502_S', 'JP503_S'].every((o, i) => !!u[i].querySelector(`[data-o="${o}"], [data-o="${o.replace('_S', '_D')}"]`)) && (snudd('JP501_S') || snudd('JP501_D')) && snudd('JP502_S') && snudd('JP503_S') && e.querySelectorAll('.tg-krets').length === 1 && !!e.querySelector('.tg-tank') && r.brukt.some((x) => x.k.kode === 'JP404'); })(),
  vifteutenord: (() => { const P = (k, d, v, u, t) => ({objid: k, name: 'A_360_003_' + k, description: d, type: t || 'analog-input', value: v, units: u || ''}), C = 'degrees-celsius';
    const s = nabeSkjema.byggSystemer([P('RT401', 'Temperatur uteluft', 4, C), P('RT402', 'Temperatur etter gjenvinner', 15, C), P('RT403', 'Temperatur tilluft', 20, C), P('RT501', 'Temperatur avkast', 8, C), P('RT502', 'Temperatur avtrekk', 21, C), P('LX401_C', 'P\u00e5drag gjenvinner', 70, 'percent', 'analog-output'), P('QD401_A', 'Filtervakt', 'inactive', '', 'binary-input'), P('JV401_S', 'Vifte Start', 'active', '', 'binary-output'), P('SK401_S', 'Spjeld', 'active', '', 'binary-output'), P('RY401_A', 'R\u00f8ykdetektor', 'inactive', '', 'binary-input'), P('JV501_S', 'Vifte Start', 'active', '', 'binary-output')]).find((x) => x.id === '360.003');
    const svg = s ? nabeSkjema.tegnAggregat(s).svg : ''; return /JV401/.test(svg) && /JV501/.test(svg); })(),
  tilstandsord: (() => { const p = (b, st, v) => ({objid: 'multi-state-value,1', type: 'multi-state-value', name: 'x', description: b, value: v, state_text: st}); return stateTextFor(p('1=Av 2=Manuell 3=Auto', ['State_1', 'State_2', 'State_3'], 3)) === 'Auto' && stateTextFor(p('', ['Av', 'P\u00e5'], 2)) === 'P\u00e5'; })(),
  forlatt: (() => { const a = api, d = S.devices, x = S.activeDev, kall = []; api = async (u) => { kall.push(u); return {status: 'done'}; }; S.devices = [{address: 't-f', object_name: 'F'}]; S.activeDev = S.devices[0]; S.job = 'j1'; S.jobIp = 't-f'; const g = VALG_GEN;
    try { slippEnheten(); return S.job === null && PRE.jobs.get('t-f') === 'j1' && VALG_GEN > g && kall.some((u) => u === '/api/job/j1/demote'); } finally { api = a; PRE.jobs.delete('t-f'); PRE.fra.delete('t-f'); S.devices = d; S.activeDev = x; S.job = null; } })(),
  sidenlever: (() => { const w = document.getElementById('pointsWrap'), foer = w.innerHTML, a = S.activeDev; try { S.activeDev = {address: '10.0.0.77'}; loadingView('10.0.0.77', 0, 0, ''); venterPaa(); const dempet = w.classList.contains('venter'); loadingView('10.0.0.78', 0, 0, ''); return dempet && !w.classList.contains('venter') && document.getElementById('loadbox').dataset.ip === '10.0.0.78'; } finally { S.activeDev = a; w.innerHTML = foer; venterAv(); } })(),
  hjuletersidens: (() => { const G = nabeGata.tilstand, foer = {...G}, e = document.createElement('div'); e.className = 'al-gate'; e.style.cssText = 'position:fixed;width:300px;height:200px'; document.body.append(e); try { nabeGata.koble(e, {}); const h = (ctrlKey) => { const x = new WheelEvent('wheel', {deltaY: 100, ctrlKey, bubbles: true, cancelable: true}); e.dispatchEvent(x); return x.defaultPrevented; }; return h(false) === false && h(true) === true; } finally { e.remove(); Object.assign(G, foer); } })(),
  vinduerruller: (() => { const ute = []; for (const x of ['op-modal op-kropp', 'op-modal op-kropp op-bred', 'dl-modal dl-kropp', 'ig-modal ig-kropp', 'li-modal ek-innhold', 'ur-modal ur-innhold', 'rm-modal rm-kropp', 'sv-modal sv-kropp']) { const [m, k, e = ''] = x.split(' '), l = document.createElement('div'); l.className = 'gs-overlay';
      l.innerHTML = `<div class="gs-modal ${m} ${e}"><div class="gs-head"><span class="gd-tittel">x</span></div><div class="${k}"><div style="height:2500px;flex:0 0 auto">x</div><button type="button" class="btn">x</button></div></div>`; document.body.append(l); const b = l.querySelector('button'); b.scrollIntoView({block: 'end'});
      const r = b.getBoundingClientRect(); let ok = r.top >= 0 && r.bottom <= innerHeight + 1; for (let p = b.parentElement; p && p !== document.body; p = p.parentElement) if (p.scrollTop > 0 && !/auto|scroll/.test(getComputedStyle(p).overflowY)) ok = false; l.remove(); if (!ok) ute.push(x); } window.__ute = ute; return ute.length === 0; })(),
  utenbacnet: (() => { const p = window.nabeProtPaa, l = window.nabeLete && window.nabeLete.plassTom, s = S.tomtSkann, d = S.devices, e = document.getElementById('devList'), foer = e.innerHTML, f = window.fetch; const e2 = document.createElement('div'); document.body.append(e2); window.fetch = () => new Promise(() => {}); S.devices = []; S.tomtSkann = {mode: 'who-is', omraader: ['10.1.1.0/24']};
    try { if (window.nabeLete) window.nabeLete.plassTom = () => e2; window.nabeProtPaa = () => false; tomtSkannResultat('who-is', ['10.1.1.0/24']); const av = !!e2.querySelector('#tomtBacnet') && !e2.querySelector('#tomtGrundig') && /BACnet/.test(e.textContent); e2.innerHTML = ''; e2._tomt = null; window.nabeProtPaa = () => true; tomtSkannResultat('who-is', ['10.1.1.0/24']); return av && !e2.querySelector('#tomtBacnet') && !!e2.querySelector('#tomtGrundig'); }
    finally { TOMT_GEN++; window.fetch = f; window.nabeProtPaa = p; if (window.nabeLete) window.nabeLete.plassTom = l; S.tomtSkann = s; S.devices = d; e.innerHTML = foer; e2.remove(); } })(),
  pumpenavn: (() => { const P = (n, d, v, t, u) => ({objid: n, name: 'A_360_003_' + n, description: d, type: t || 'binary-output', value: v, units: u || ''}), C = 'degrees-celsius';
    const s = nabeSkjema.byggSystemer([P('RT401', 'Temperatur uteluft', 4, 'analog-input', C), P('RT403', 'Temperatur tilluft', 20, 'analog-input', C), P('RT502', 'Temperatur avtrekk', 21, 'analog-input', C), P('JV401_S', 'Vifte Start', 'active'), P('SB401.SB_AU', 'Ventilmotor Varmebatteri', 40, 'analog-output', 'percent'), P('SB401.JP_DO', 'Varmebatteri, JP401 Pumpestart', 'active'), P('JP401_Reset', 'Reset av motorstarter', 'inactive'), P('RY40_A', 'R\u00f8ykf\u00f8ler Tilluft', 'inactive', 'binary-input'), P('JV401_A', '', 'inactive', 'binary-input')]).find((x) => x.id === '360.003');
    const jp = s.komp.filter((k) => k.art === 'pumpe'), ry = s.komp.find((k) => k.art === 'royk'), jv = s.komp.find((k) => k.kode === 'JV401'), svg = nabeSkjema.tegnAggregat(s).svg; return jp.length === 1 && jp[0].kode === 'JP401' && jp[0].pkt.start.name.endsWith('JP_DO') && !!ry && ry.pkt.alarm.length === 1 && jv.pkt.alarm.length === 0 && /JP401/.test(svg) && /RY40/.test(svg); })(),
  driftsignal: (() => { const T1 = (k, d, v) => ({objid: k, name: '320_01_' + k, description: d, type: 'analog-input', value: v, units: 'degrees-celsius'}), B = (k, d, v, t, st) => ({objid: k, name: '320_01_' + k, description: d, type: t || 'binary-input', value: v, units: '', state_text: st || ['FALSE', 'TRUE']});
    const p = [T1('RT401', 'Tur gulvvarme', 38), T1('RT501', 'Retur gulvvarme', 34), B('JP401_S', 'Pumpe gulvvarme', 'active', 'binary-output'), B('JP401_D', '', 'inactive'), T1('RT402', 'Tur ventilasjon', 38), T1('RT502', 'Retur ventilasjon', 34), B('JP402_S', 'Pumpe ventilasjon', 'active', 'binary-output'), B('JP402_D', '', 'inactive', '', ['I drift', 'Stoppet']), T1('RT408', 'Tur gasskjel', 38), T1('RT508', 'Retur gasskjel', 34), B('IP01_A', 'Gasskjele alarm', 'active'), T1('RT410', 'Tur hovedvarmekurs', 38), T1('RT510', 'Retur hovedvarmekurs', 34), B('JP410_Err', '', 'active')];
    const s = nabeSkjema.byggSystemer(p, ''), r = nabeSkjema.tegnKurser(s, 'varme'), e = document.createElement('div'); e.innerHTML = `<svg>${r.svg}</svg>`; const el = (o) => e.querySelector(`.sk-k[data-o="${o}"]`), a = el('JP401_D'), b = el('JP402_D'), k = el('IP01_A'), en = SPRAAK === 'en';
    return !!a && !a.classList.contains('drift') && (en ? /told to run/ : /skal g\u00e5/).test(a.textContent) && !!b && b.classList.contains('drift') && !!k && k.classList.contains('alarm') && k.classList.contains('kilde') && r.antall === 2 && nabeSkjema.alarmNavn(p.at(-1)) === (en ? 'JP410 fault' : 'JP410 feil') && nabeSkjema.alarmNavn(p.at(-1), true).startsWith('320.01 JP410') && nabeSkjema.alarmNavn(p[10]) === 'Gasskjele alarm'; })(),
  staarstille: (() => { const c = S.cache, d = S.devices, B = (k, v, t) => ({objid: k, name: '320.031-' + k, description: '', type: t, value: v, units: '', state_text: ['FALSE', 'TRUE']}), T1 = (k, v) => ({objid: k, name: '320.031-' + k, description: k[2] === '4' ? 'Tur radiatorkurs' : 'Retur radiatorkurs', type: 'analog-input', value: v, units: 'degrees-celsius'}); S.devices = [{address: 't-g', object_name: 'G'}];
    try { S.cache = {'t-g': [T1('RT401', 40), T1('RT501', 30), B('JP401_S', 'active', 'binary-output'), B('JP401_D', 'inactive', 'binary-input')]}; const a = nabeSkjema.oversiktKort()[0]; S.cache = {'t-g': [T1('RT401', 40), T1('RT501', 30), B('JP401_S', 'active', 'binary-output'), B('JP401_D', 'active', 'binary-input')]}; const b = nabeSkjema.oversiktKort()[0]; return a.gaar === 0 && a.staar.length === 1 && a.staar[0].navn === 'JP401' && b.gaar === 1 && b.staar.length === 0; } finally { S.cache = c; S.devices = d; } })(),
  utenpunkter: (() => { const f = [S.activeDev, S.points, S.cache, S.cacheMeta, S.devices, S.typeCounts], w = document.getElementById('pointsWrap'), foer = w.innerHTML, d = {address: 't-u', object_name: 'Skjerm'}; S.devices = [d]; S.activeDev = d; S.points = []; S.cache = {'t-u': []}; S.typeCounts = {};
    try { S.cacheMeta = {'t-u': {total_objects: 1}}; renderPoints(); const a = w.textContent, b = !!w.querySelector('[data-uten]'); S.cacheMeta = {'t-u': {total_objects: 40}}; renderPoints(); return /Skjerm/.test(a) && !/Velg en enhet|Select a device/.test(a) && !b && /40/.test(w.textContent) && !!w.querySelector('[data-uten="typer"]') && !/Punktene|The points/.test(renderDeviceSummary()); } finally { [S.activeDev, S.points, S.cache, S.cacheMeta, S.devices, S.typeCounts] = f; w.innerHTML = foer; } })(),
  sokforstaar: (() => { const P = (name, description, value, u, type, x) => ({objid: name, name, description, value, unit_symbol: u || '', type: type || 'analog-input', ...x}), c = S.cache, d = S.devices, q = (t) => globalMatches(t).map((h) => h.p.name).sort().join(); S.devices = [{address: 't-q', object_name: 'Q', device_instance: 7}];
    S.cache = {'t-q': [P('A_360_002_RT43', 'Temperaturf\u00f8ler Tilluft', 24, '\u00b0C'), P('A_360_002_RT43_SP', 'Settpunkt', 25, '\u00b0C', 'analog-value'), P('A_320_010_RT01', 'Temperaturf\u00f8ler Ute', -3, '\u00b0C'), P('320_01_JP02_Err', '', 'active', '', 'binary-input'), P('320_01_JP03_Err', '', 'inactive', '', 'binary-input'), P('A_360_001_A101_RY01_PV', 'Luftkvalitet', 812, 'ppm'), P('A_360_001_A102_RY02_PV', 'Luftkvalitet', 430, 'ppm'), P('A_360_003_JV501_Auto', '1=Av 2=Manuell 3=Auto', 2, '', 'multi-state-value', {state_text: ['State_1', 'State_2', 'State_3']}), P('A_360_003_JV401_Auto', '1=Av 2=Manuell 3=Auto', 3, '', 'multi-state-value', {state_text: ['State_1', 'State_2', 'State_3']})]};
    try { const f = globalMatches('360.002 rt43').map((h) => h.p.name); return f.join() === 'A_360_002_RT43,A_360_002_RT43_SP' && q('360-002 rt43') === 'A_360_002_RT43,A_360_002_RT43_SP' && q('pumpe') === '320_01_JP02_Err,320_01_JP03_Err' && q('pumpe i alarm') === '320_01_JP02_Err' && q('co2 over 700') === 'A_360_001_A101_RY01_PV' && q('utetemperatur') === 'A_320_010_RT01' && q('temperatur mellom 23 og 24,5') === 'A_360_002_RT43' && q('vifte i h\u00e5nd') === 'A_360_003_JV501_Auto' && q('"i alarm"') === '' && q('360.003 -jv401') === 'A_360_003_JV501_Auto'; } finally { S.cache = c; S.devices = d; } })(),
  romsettpunkt: (() => { const C = {units: 'degrees-celsius', unit_symbol: '\u00b0C', type: 'analog-value'}, P = (name, description, value, type) => ({...C, objid: name, name, description, value, type: type || C.type});
    const l = [P('s360_001.A031.RT601_SPK', 'Aktuelt setpunkt tur', 14.2), P('A_360_001_A031_RT03_PV', 'Romtemperatur', 20.9, 'analog-input'), P('A_360_001_A031_RT03_SP', 'Settpunkt dag', 21), P('A_360_001_A032_RT04_PV', 'Romtemperatur', 22, 'analog-input'), P('A_360_001_A032_RT04_SP', 'Settpunkt dag', 21), P('A_360_001_A032_RT04_SPK', 'Arbeidende settpunkt', 19), P('A_360_001_A032_RT04_SPN', 'Settpunkt offset natt', -2), P('Sone_2.M2_107_563214.RT', 'Romtemperatur', 23, 'analog-input'), P('Sone_2.M2_107_563214.RT_SP', 'Basis settpunkt', 21), P('Sone_2.M2_107_563214.RT_WSP', 'Arbeidende settpunkt', 0)];
    const rom = new Map(nabeSkjema.byggSystemer(l, '').flatMap((s) => [...s.romData.values()]).map((r) => [r.rom, r.tempSp && r.tempSp.value])), av = new Map(settpunktAvvik({'t-s': l}).map((x) => [x.p.name, x.sp.value])); return rom.get('A031') === 21 && rom.get('A032') === 19 && rom.get('214') === 21 && av.get('A_360_001_A031_RT03_PV') === 21 && av.get('A_360_001_A032_RT04_PV') === 19 && av.get('Sone_2.M2_107_563214.RT') === 21 && av.size === 3; })(),
  hovedplass: (() => { const T1 = (k, d, v) => ({objid: k, name: '320.001-' + k, description: d, type: 'analog-input', value: v, units: 'degrees-celsius', unit_symbol: '\u00b0C'}); const p = [T1('RT401', 'Tur hovedstokk', 58), {objid: 'JP401', name: '320.001-JP401', description: 'Pumpe hovedstokk', type: 'binary-input', value: 'active', units: ''}, {objid: 'OE001', name: '320.001-OE001', description: 'Energim\u00e5ler hovedstokk', type: 'analog-input', value: 1843508, units: 'kilowatt-hours', unit_symbol: 'kWh'}, T1('RT501', 'Retur hovedstokk', 41), T1('RT502', 'Retur hovedstokk etter veksler', 40)];
    p.push(...['RT401', 'RT501'].map((k, i) => ({...T1(k, (i ? 'Retur' : 'Tur') + ' radiatorkurs', 50 - i), objid: 'r' + k, name: '320.002-' + k}))); const e = document.createElement('div'); e.style.cssText = 'position:fixed;left:0;top:0;width:1200px;visibility:hidden'; e.innerHTML = `<svg width="1200" height="700">${nabeSkjema.tegnKurser(nabeSkjema.byggSystemer(p, ''), 'varme').svg}</svg>`; document.body.append(e);
    const t = [...e.querySelectorAll('.tg-hodedeler text')].map((x) => x.getBoundingClientRect()).filter((r) => r.width); e.remove(); let n = 0; for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) if (Math.min(t[i].right, t[j].right) - Math.max(t[i].left, t[j].left) > 1 && Math.min(t[i].bottom, t[j].bottom) - Math.max(t[i].top, t[j].top) > 5) n++; return t.length > 6 && n === 0; })(),
  romtegn: (() => { const P = (n, description, value, type, x) => ({objid: n, name: 'B_360_001_B131_' + n, description, value, type: type || 'analog-value', units: '', unit_symbol: '', ...x}), C = {units: 'degrees-celsius', unit_symbol: '\u00b0C'}, V = {state_text: ['Av', 'Manuell', 'Auto']};
    const l = (vender, status) => [P('RT01_PV', 'Romtemperatur', 18.9, 'analog-input', {...C, status, event_state: 'low-limit'}), P('RT01_SPK', 'Arbeidende settpunkt', 22, '', C), P('SB07_AM', 'Bryter 1=Av 2=Manuell 3=Auto', vender, 'multi-state-value', V), P('SB07_C', 'P\u00e5drag radiator', 0, 'analog-output', {units: 'percent', unit_symbol: '%'})], rom = (v, s) => nabeSkjema.byggSystemer(l(v, s), '').flatMap((x) => [...x.romData.values()])[0];
    const a = rom(1, ['in-alarm']), b = rom(3, []), kort = document.createElement('div'); kort.innerHTML = nabeSkjema.romHtml([a]); return nabeSkjema.romHaand(a).length === 1 && nabeSkjema.romHaand(b).length === 0 && nabeSkjema.romHaand(rom(2, [])).length === 1 && nabeSkjema.romAlarm(a).length === 1 && nabeSkjema.romAlarm(b).length === 0 && !!kort.querySelector('.hj-haand') && !!kort.querySelector('.bjelle') && /SB07/.test(kort.querySelector('.hj-haand').parentElement.title); })(),
  rekkefolge: (() => { const d = S.devices, r = S.scanRanges; S.scanRanges = ['10.2.0.0/24', '10.1.0.0/24']; S.devices = ['10.1.0.10', '10.2.0.30', '10.1.0.9', '10.2.0.4', 'mb:10.2.0.4:502/10', 'mb:10.2.0.4:502/2'].map((address) => ({address, protocol: address.startsWith('mb') ? 'modbus' : undefined, unit: +(address.split('/')[1] || 0), _range: address.includes('10.2.') ? '10.2.0.0/24' : '10.1.0.0/24'}));
    try { ordneEnheter(); return S.devices.map((x) => x.address).join() === '10.2.0.4,10.2.0.30,mb:10.2.0.4:502/2,mb:10.2.0.4:502/10,10.1.0.9,10.1.0.10'; } finally { S.devices = d; S.scanRanges = r; } })(),
  romdor: (() => { const P = (n, d, v, u, t) => ({objid: n, name: n, description: d, type: t || 'analog-input', value: v, units: u || ''}), C = 'degrees-celsius'; const l = [P('A_360_001_RT401', 'Inntak', 4, C), P('A_360_001_RT403', 'Tilluft', 20, C), P('A_360_001_RT502', 'Avtrekk', 21, C), P('A_360_001_JV401', 'Tilluftsvifte', 60, 'percent', 'analog-output'), P('A_360_001_A109_RT601', 'Romtemperatur', 22, C), P('A_360_001_A110_RT601', 'Romtemperatur', 21, C)];
    const s = nabeSkjema.byggSystemer(l, '').find((x) => x.type === 'ventilasjon'), e = document.createElement('div'); e.innerHTML = `<svg>${nabeSkjema.tegnAggregat(s).svg}</svg>`; const d = e.querySelector('.sk-dor'); return s.rom.size === 2 && !!d && d.dataset.dor === 'rom' && d.getAttribute('tabindex') === '0' && /2/.test(d.textContent) && typeof nabeSkjema.finnPunkt === 'function'; })(),
  kurssammen: (() => { const T1 = (o, k, d, v) => ({objid: o, name: '370.001-' + k, description: d, type: 'analog-input', value: v, units: 'degrees-celsius'});
    const s = nabeSkjema.byggSystemer([T1('a', 'RT404', 'Temperatur tur VP mot akku.tank', 6), T1('b', 'RT502', 'Temperatur retur VP fra akku.tank', 9), T1('c', 'RT406', 'Tur Ventilasjon', 7), T1('d', 'RT503', 'Temperatur retur ventilasjonskurs', 12), T1('e', 'RT407', 'Temperatur tur energibr\u00f8nner', 4), T1('f', 'RT501', 'Temperatur retur energibr\u00f8nn', 5)]);
    const d = nabeSkjema.tegnKurser([s.find((x) => x.id === '370.001')], 'kjoling'), hvor = new Set((d.brukt || []).map((x) => x.hvor)); return hvor.size === 3 && ![...hvor].some((h) => / (mot|fra|til)\b/.test(h)); })(),
  // A room controller with no tags to go by: some of the points say the room in words, and the rest of its block belong with them.
  romiord: (() => { let i = 0; const P = (n, d, t, v, st) => ({objid: 'x,' + i++, name: n, description: d, type: t, value: v, ...(st ? {state_text: st} : {})}), S1 = ['Stengt', '\u00c5pen'], M = ['Inaktiv', 'Puls'];
    const l = [P('AB_36_01_7KX3 _D1', 'SD0T Endebryter tilluftspjeld Rom B214/B215', 'binary-input', 'active', S1), P('AB_36_01_7KX3 _D2', 'SD0T Endebryter avtrekkspjeld Rom B214/B215', 'binary-input', 'active', S1), P('AB_36_01_7KX3 _D3', 'SD0T Bevegelsesensor Rom B214/B215', 'binary-input', 'active', M),
      P('AB_36_01_7KX3 _S1_AL', 'SD1T Spjeldposisjon ikke oppn\u00e5dd innen tidsgrense', 'binary-value', 'inactive', ['Normal', 'Feil']), P('AB_36_01_7KX3 _Tvang', '1=Av 2=P\u00e5 3=Auto', 'multi-state-value', 2),
      P('AB_36_01_7KX4 _D1', 'SD0T Bevegelsesensor Rom B216', 'binary-input', 'inactive', ['Ingen bevegelse', 'Bevegelse']), P('AB_36_01_7KX4 _D2', 'SD0T Endebryter tilluftspjeld Rom B216', 'binary-input', 'active', S1), P('s36_01._7KX4.D4', 'SD0T Endebryter avtrekkspjeld Rom B216', 'binary-input', 'inactive', S1),
      P('AB_36_01_7KX4 _S1_AL', 'SD1T Spjeldposisjon ikke oppn\u00e5dd innen tidsgrense', 'binary-value', 'active', ['Normal', 'Feil']), P('AB_36_01_7KX4 _Tvang', '1=Av 2=P\u00e5 3=Auto', 'multi-state-value', 3),
      P('AB_36_01_Felles', 'Settpunkt ettergangstid', 'analog-value', 15), P('AI_7', 'Turtemp gulvvarme rom 110', 'analog-input', 35), P('BI_8', 'Brannspjeld rom 111', 'binary-input', 'active')];
    const r = nabeSkjema.byggSystemer(l, '').flatMap((s) => [...s.romData.values()]), a = r.find((x) => x.rom === 'B214/B215'), b = r.find((x) => x.rom === 'B216'), T0 = nabeTolk;
    return r.length === 2 && !!a && !!b && a.sys === '36.01' && a.alle.length === 5 && b.alle.length === 5 && T0.romFolk(a) === null && T0.romFolk(b) === false && T0.romSpjeld(a).apent === true && T0.romSpjeld(b).apent === null && T0.romSpjeld(b).deler.length === 2
      && nabeSkjema.romHaand(a).length === 1 && nabeSkjema.romHaand(b).length === 0 && T0.alarmNavn(l[8]).endsWith(', B216') && T0.staarIAlarm(l[8]) && !T0.staarIAlarm(l[3]) && !l[10]._rom && nabeSkjema.romHtml(r).includes('B214/B215'); })(),
  // What takes the air out of the water is no circuit. It hangs on the return of the main, and what the meters count stands with the meters.
  avgasser: (() => { const P = (n, d, v, u, t) => ({objid: n, name: n, description: d, type: t || 'analog-input', value: v, unit_symbol: u || ''}), L = (sys) => [P(sys + '-OE001_MV1', 'Energim\u00e5ler - Total energiforbruk', 412300, 'kWh'), P(sys + '-OE001_MV2', 'Energim\u00e5ler - Aktiv effekt', 96, 'kW'), P(sys + '-OE001_MV5', 'Energim\u00e5ler - Turtemperatur', 39, '\u00b0C'), P(sys + '-OE001_MV6', 'Energim\u00e5ler - Returtemperatur', 35, '\u00b0C'),
      P(sys + '-ML001_RP', 'Avlest trykk', 1.5, 'bar'), P(sys + '-ML001_Err', 'Fellesfeil', 'active', '', 'binary-input')], tegn = (l) => { const s = nabeSkjema.byggSystemer(l, '').filter((x) => x.type === 'varme'), k = nabeSkjema.tegnKurser(s, 'varme'), e = document.createElement('div'); e.innerHTML = '<svg>' + k.svg + '</svg>'; return [k.antall, e.querySelectorAll('.tg-krets').length, !!e.querySelector('.tg-hodedeler [data-o="320.001-ML001_RP"]')].join(); };
    const c = S.cache, d = S.devices; S.devices = [{address: 't-a', object_name: 'M'}]; S.cache = {'t-a': L('320.001')};
    try { const m = nabeMaaler.maalere(new Set(['t-a'])), r = m[0] && m[0].r; return m.length === 1 && m[0].slag === 'varme' && r.energi.value === 412300 && r.effekt.value === 96 && r.tur.value === 39 && r.retur.value === 35 && tegn(L('320.001')) === '0,0,true'
      && tegn([...L('320.001'), P('320.001-RT401', 'Tur radiatorkurs', 60, '\u00b0C'), P('320.001-RT501', 'Retur radiatorkurs', 40, '\u00b0C')]) === '1,1,true'; } finally { S.cache = c; S.devices = d; } })(),
  // Two findings that only show when points are held up against each other: a sensor in % with a target in Pa, and motion everywhere in an empty building.
  forslagnye: (() => { const R = window.nabeForslagsregler, d = [{address: 't-f', object_name: 'F'}], P = (n, b, v, u, t, st) => ({objid: n, name: n, description: b, type: t || 'analog-input', value: v, unit_symbol: u || '', ...(st ? {state_text: st} : {})});
    const l = [P('360.001-RP501_PV', 'Trykk avtrekk', 152, '%'), P('360.001-RP501_SP', 'Settpunkt trykk', 150, 'Pa', 'analog-value'), P('360.001-RP401_PV', 'Trykk tilluft', .15, 'kPa'), P('360.001-RP401_SP', 'Settpunkt trykk', 150, 'Pa', 'analog-value'), P('360.001-JV401_C', 'Tilluftsvifte', 60, '%')];
    const b = (v, ord) => [101, 102, 103, 104].map((r, i) => P('360.001.A' + r + '.RB601', 'Bevegelse', i === 3 ? v : 'active', '', 'binary-input', ord)), n = (x, t) => R.alleHjemme(d, {'t-f': x}, t).length, natt = new Date(2026, 9, 14, 23, 0), dag = new Date(2026, 9, 14, 11, 0);
    const u = R.ulikEnhet(d, {'t-f': l}), f = bygForslag({devices: d, cache: {'t-f': l}, failed: new Set(), varsler: [], avvik: [], ulikEnhet: u, alleHjemme: R.alleHjemme(d, {'t-f': b('active')}, natt)}).liste;
    return u.length === 1 && u[0].p.name === '360.001-RP501_PV' && n(b('active'), natt) === 1 && n(b('active'), dag) === 0 && n(b('inactive'), natt) === 0 && n(b('active', ['Inaktiv', 'Puls']), natt) === 0 && n(b('active', ['Ingen', 'Bevegelse']), natt) === 1
      && R.tomtHus(new Date(2026, 3, 3, 11)) && R.tomtHus(new Date(2026, 4, 14, 11)) && R.tomtHus(new Date(2026, 11, 24, 11)) && !R.tomtHus(new Date(2026, 3, 8, 11)) && f.some((x) => x.id === 'maalenhet' && x.rader[0].tekst.includes('150 Pa')) && f.some((x) => x.id === 'beveg'); })(),
  // A picture that keeps itself up to date is left alone, and when it is gone from the page it leaves nothing behind: its height stood there as a hole.
  morflevende: (() => { const e = document.createElement('div'); e.innerHTML = '<div class="by-rot" data-levende="bygget" style="height:300px"><canvas></canvas></div>'; const a = e.firstChild; morfInn(e, '<div class="by-rot" data-levende="bygget"></div>'); const samme = e.firstChild === a && a.style.height === '300px' && !!a.firstChild;
    morfInn(e, '<div class="by-tom"></div>'); return samme && e.innerHTML === '<div class="by-tom"></div>'; })(),
  // The technician's own name for a device goes before the one it has in itself, on the card and in the alarm history as well.
  egetnavnkort: (() => { const g = [S.devices, S.cache, S.notes], d = {address: '9.8.7.1', device_instance: 71, object_name: 'DEV71'}; S.devices = [d]; S.cache = {'9.8.7.1': [{objid: 'analog-input,1', type: 'analog-input', name: 'X1', description: 'Noe', value: 4.2, unit_symbol: 'V'}]}; S.notes = {['navn|' + noteKey(d)]: {text: 'Tavle i kjeller'}};
    try { const h = nabeMaaler.andre(null, new Set(), false); return h.includes('Tavle i kjeller') && !h.includes('<b>DEV71</b>') && nabeSkjema.byggSystemer && navnPaaEnhet('9.8.7.1') === 'Tavle i kjeller'; } finally { [S.devices, S.cache, S.notes] = g; } })(),
  morfklasse: (() => { const e = document.createElement('div'); e.innerHTML = '<span class="gammel gl-inn" title="x">a</span><i class="k">b</i>'; morfInn(e, '<span>c</span><i class="n">b</i>'); return e.children[0].getAttribute('class') === 'gl-inn' && !e.children[0].title && e.children[0].textContent === 'c' && e.children[1].className === 'n'; })(),
  tolkdelt: (() => { const T0 = nabeTolk, p = (n, v, m) => ({objid: 'binary-input,1', type: 'binary-input', name: n, description: '', value: v, ...m});
    return nabeSkjema.tolkPunkt === T0.tolkPunkt && nabeSkjema.staarIAlarm === T0.staarIAlarm && T0.alarmVed(p('320.001-JP401_Err', 'inactive')) === 'active' && T0.alarmVed(p('320.001-JP401_Err', 'active', {state_text: ['Feil', 'Normal']})) === 'inactive' && T0.alarmVed(p('320.001-JP401_D', 'active')) === null
      && /09:14/.test(T0.sidenTekst(new Date(2026, 0, 2, 9, 14).getTime(), new Date(2026, 0, 2, 9, 13).getTime())) && new RegExp(T('etter', 'after')).test(T0.sidenTekst(9e6, 1e6)) && T0.sidenTekst(null) === '' && T0.verdi({type: 'analog-input', value: 185047, unit_symbol: 'kWh'}) === '185\u202f047 kWh' && T0.romTall({temp: {value: 0}, tempSp: {value: 21}}).t === null && T0.romAvvik(23, 21) === 1; })(),
  folger: (() => { const F = nabeFolg.tilstand, g = [S.devices, S.cache, F.alarm, F.lest, F.nr, F.runde, F.hendelser], ip = '9.8.7.6', mk = (o, n, v, t = 'binary-input') => ({objid: o, type: t, name: n, description: '', value: v, status: []}), P = [mk('binary-input,1', '320.001-JP401_Err', 'inactive'), mk('binary-input,2', '320.001-JP401_D', 'active'), mk('analog-input,1', '320.001-RT401', 50, 'analog-input'), mk('analog-value,9', 'Innstilling 4', 3, 'analog-value')];
    try { S.devices = [{address: ip, object_name: 'P', device_instance: 1}]; S.cache = {[ip]: P}; F.alarm = {}; F.lest = {}; F.hendelser = {}; const med = nabeFolg.punktene(S.devices[0], P).map((p) => p.objid), t = Date.now() / 1000, svar = (v, alarm, h = []) => ({t, nr: 5, runde: 15, enheter: {[ip]: {lest: t, bom: 0, hendelser: h, alarm}}, verdier: {[ip]: v}});
      nabeFolg.ta(svar({}, {})); P[2]._t = Date.now() + 9e5; nabeFolg.ta(svar({'binary-input,1': ['active', []], 'analog-input,1': [60, []]}, {'binary-input,1': [t, t - 15, 1]}));
      const inn = P[0].value === 'active' && hasFlag(P[0], 'in-alarm') && P[2].value === 50 && nabeFolg.siden(ip, 'binary-input,1').ganger === 1 && nabeFolg.fersk(new Set([ip])); nabeFolg.ta(svar({}, {'binary-input,1': [t, t - 15, 1], 'analog-input,1': [t, t - 15, 1]}, ['analog-input,1'])); const liste = hasFlag(P[2], 'in-alarm'); nabeFolg.ta(svar({'binary-input,1': ['inactive', []]}, {})); 
      return med.includes('binary-input,1') && med.includes('binary-input,2') && med.includes('analog-input,1') && inn && liste && !hasFlag(P[2], 'in-alarm') && !hasFlag(P[0], 'in-alarm') && !nabeFolg.siden(ip, 'binary-input,1'); } finally { [S.devices, S.cache, F.alarm, F.lest, F.nr, F.runde, F.hendelser] = g; renderDevices(); } })(),
  tallsagt: visTall(3.4e38) === (SPRAAK === 'en' ? '3.4·10³⁸' : '3,4·10³⁸') && visTall(4000000000) === '4000000000' && visTall(-0.04, 1) === (SPRAAK === 'en' ? '0.0' : '0,0') && visTall(-1.26, 1) === (SPRAAK === 'en' ? '\u22121.3' : '\u22121,3') && tallMed(21, '\u00b0C') === (SPRAAK === 'en' ? '21.0' : '21,0') && tallMed(21, '%') === '21',
  nabohaand: (() => { const p = {objid: 'analog-value,1', name: '360.001-RT401-SP', type: 'analog-value', instance: 1, description: 'Settpunkt'}, g = naboInnst().haleAuto;
    const rad = (rett) => naboRad(p, {prefiks: ''}, {...naboInnst(), haleAuto: true}, 'A', 'E', rett), a = rad(), b = rad({hale: true}), c = rad({sti: '360.001.RT499'}), d = rad({des: 3});
    return a.hale === true && !naboForHaand(a, 'sti') && naboForHaand(b, 'sti') && naboForHaand(c, 'sti') && naboUtenHaand(c, 'sti') === a.sti && !naboForHaand(d, 'sti') && naboForHaand(d, 'des') && naboInnst().haleAuto === g; })(),
  nabocelle: (() => { const t = document.createElement('tbody'), rad = (k, v) => `<tr><td data-felt="sti" data-k="${k}">${v}</td></tr>`, gml = VIST_HTML; let tatt = 0; try { VIST_HTML = [rad('a', 1), rad('b', 2), rad('c', 3)]; t.innerHTML = VIST_HTML.join('');
    const aapne = () => { const td = t.children[1].firstElementChild; td.innerHTML = '<input class="nabo-rett-inn">'; Object.assign(td.firstElementChild, {_ferdig: () => false, _taImot: () => { tatt++; }}); };
    aapne(); settRader(t, [rad('a', 9), rad('b', 9), rad('c', 9)]); const blir = !!t.children[1].querySelector('input') && t.textContent === '99' && !tatt; settRader(t, [rad('a', 9), rad('d', 7)]); return blir && tatt === 1 && t.children.length === 2 && t.textContent === '97'; } finally { VIST_HTML = gml; } })(),
  busspunkt: (() => { const mb = (a, n, m = {}) => ({objid: `analog-value,${a}`, type: 'analog-value', instance: a, name: n, description: '', value: 217, status: [], unit_symbol: '', modbus: {function: 'holding', address: a}, ...m});
    const p = mb(0, 'HR0'), q = mb(11, 'RT401', {unit_symbol: '\u00b0C'}), gml = [S.activeDev, S.selected, S.pointIndex, S.points, S.detail, S.readOnly], rot = $('inspector'), gmlH = rot.innerHTML;
    try { S.activeDev = {address: 'mb:9.9.9.9:502/3', protocol: 'modbus', ip: '9.9.9.9', port: 502, unit: 3}; S.points = [p, q]; S.pointIndex = new Map(S.points.map((x) => [x.objid, x])); S.readOnly = false; S.detail = {'object-name': 'HR0', units: 'no-units', 'modbus-function': 'holding', 'modbus-address': 0, 'word-order': 'ABCD'};
      const vis = (x) => { S.selected = x.objid; rot._innKey = ''; renderInspector(); return rot.textContent.replace(/\s+/g, ' '); }, a = vis(p), b = vis(q);
      return punktMerke(p) === 'HR 40001' && punktMerke(q) === 'HR 40012' && a.includes('HR 40001') && !/HR0|no-units|object-name|modbus-|mb:/.test(a) && a.includes(T('9.9.9.9:502, enhet 3', '9.9.9.9:502, unit 3')) && b.includes('RT401') && b.includes('HR 40012') && !rot.querySelector('dd.red'); }
    finally { [S.activeDev, S.selected, S.pointIndex, S.points, S.detail, S.readOnly] = gml; rot._innKey = ''; rot.innerHTML = gmlH; } })(),
  tilbakevei: (() => { const gml = [S.devices, S.activeDev], d = (a) => ({address: a, device_instance: 1, object_name: a, vendor_name: 'x'}); try { S.activeDev = null; S.devices = [d('9.9.9.1'), d('9.9.9.2')]; let n = 0; fjernEnheter([S.devices[0]], 'x', () => n++);
    const t = document.querySelector('.toast'), borte = S.devices.length === 1 && +getComputedStyle(t).zIndex > 9990 && !!t.querySelector('.toast-vei'), tok = tilbakeVei(); return borte && tok && S.devices.length === 2 && n === 2 && !tilbakeVei(); } finally { [S.devices, S.activeDev] = gml; renderDevices(); document.querySelector('.toast')?.remove(); } })(),
  gruppeord: (() => { const f = (s) => ({objid: 'a,1', type: 'analog-input', name: 'x', value: 1, status: s}), gml = S.cache; try { S.cache = {a: [f(['fault']), f(['in-alarm'])], b: [f(['in-alarm'])]}; const t = gruppeStatus([{address: 'a'}, {address: 'b'}, {address: 'c'}]).replace(/<[^>]*>/g, '');
    return t === T('2 alarm, 1 feil', '2 alarm, 1 faulty') && gruppeStatus([{address: 'c'}]) === '' && stripeNavn('Johnson C.') === 'JCI' && stripeNavn('Regin') === 'REGIN' && stripeNavn('Beckhoff') === 'BECK'; } finally { S.cache = gml; } })(),
  systemprefiks: commonNamePrefix([{name: '360.002-RT401'}, {name: '360.002-RT501'}]) === '' && commonNamePrefix([{name: 'OS001/360.002-RT401'}, {name: 'OS001/360.002-RT501'}]) === 'OS001/' && commonNamePrefix([{name: 'Bygg.RT401'}, {name: 'Bygg.RT501'}]) === 'Bygg.',
  oving: !!window.nabeOving && (() => { const e = window.nabeOving.bygg(), alle = e.flatMap((d) => d.punkter), k = new Set(e.map((d) => d.device_instance)); const s = e.flatMap((d) => nabeSkjema.byggSystemer(d.punkter, d.object_name));
    return e.length === 7 && k.size === 7 && e.every((d) => new Set(d.punkter.map((p) => p.objid)).size === d.punkter.length) && s.filter((x) => x.type === 'ventilasjon').length >= 2 && s.filter((x) => x.type === 'varme').length === 4 && s.reduce((n, x) => n + x.romData.size, 0) === 16
      && alle.filter((p) => hasFlag(p, 'in-alarm')).length === 1 && alle.some((p) => p.uke) && alle.some((p) => p.logg); })(),
  ede: typeof byggEde === 'function' && typeof startEdeCompare === 'function',
  eske: typeof window.nabeGlatt.eske === 'function',
  glattkurve: (() => { const y = kurvePunkter([[0, 0], [10, 10], [20, 10], [30, 0]]).split(' ').map((s) => +s.split(',')[1]); return y.length > 20 && Math.max(...y) <= 10 && Math.min(...y) >= 0; })(),
  kurversammen: typeof window.nabeKurver.aapne === 'function',
  inspektorplass: (() => { const gml = [S.activeDev, S.watch, document.body.className], b = document.body.classList; try { S.watch = []; S.activeDev = null; nabeOrientering.inspektorPlass(); const uten = b.contains('uten-inspektor');
    b.remove('viser-skjema'); S.activeDev = {address: '9.9.9.9'}; nabeOrientering.inspektorPlass(); return uten && !b.contains('uten-inspektor'); } finally { [S.activeDev, S.watch] = gml; document.body.className = gml[2]; } })(),
  entall: T('SB1 verdier', 'SB1 values') === (SPRAAK === 'en' ? 'SB1 values' : 'SB1 verdier') && T('1 linjer', '1 lines') === (SPRAAK === 'en' ? '1 line' : '1 linje') && T('1 måleenheter er ukjente', '1 units are unknown') === (SPRAAK === 'en' ? '1 unit is unknown' : '1 måleenhet er ukjent')
    && T('21 nye punkter', '21 new points') === (SPRAAK === 'en' ? '21 new points' : '21 nye punkter') && T('1 nye punkter', '1 new points') === (SPRAAK === 'en' ? '1 new point' : '1 nytt punkt') && T('1 enheter', '1 devices') === (SPRAAK === 'en' ? '1 device' : '1 enhet') && T('11 enheter', '11 devices') === (SPRAAK === 'en' ? '11 devices' : '11 enheter'),
  nettmappe: (() => { const sk = window.nabeSkjema; const P = (n, d, v, i) => ({objid: 'analog-input,' + i, type: 'analog-input', instance: i, name: n, description: d, value: v, units: 'degrees-celsius'});
    const a = sk.byggSystemer([P('OS1/BACnet IP.360001.AI-64', 'Tilluftstemperatur', 18.4, 1), P('OS1/BACnet IP.360001.AI-66', 'Avtrekkstemperatur', 19.1, 2)]).find((x) => x.id === '360.001');
    const b = sk.tolkNavn('NIE/BACnet IP1.V360_04.AI-0').sys === '360.004';
    const c = sk.byggSystemer([P('LvgEvapWaterTemp', 'Condenser leaving water temperature', 38.6, 3)]).some((x) => x.komp.some((k) => k.art === 'temp'));
    return !!a && a.komp.filter((k) => k.art === 'temp' && k.pkt.pv).length === 2 && b && c; })(),
  stdtagg: (() => { const sk = window.nabeSkjema; if (!sk) return false; const mk = (n, v, i, t) => ({objid: (t || 'analog-input') + ',' + i, type: t || 'analog-input', instance: i, name: n, value: v, units: 'degrees-celsius', description: ''});
    const s = sk.byggSystemer([mk('360.101-RT401', 19.4, 1), mk('360.101-RT501', 22.1, 2), mk('360.101-RT901', 3.2, 3), mk('360.101-JV401', 1, 4, 'binary-input'), mk('360.101-JV501', 1, 5, 'binary-input')]).find((x) => x.id === '360.101');
    if (!s) return false; const k = [...s.komp.values()]; const st = sk.stasjoner(k); const t401 = k.find((x) => x.kode === 'RT401');
    return s.type === 'ventilasjon' && !!t401 && t401.sted === '4' && st.get(t401) !== 'batteriretur' && !!k.find((x) => x.kode === 'RT501' && x.sted === '5'); })(),  orient: (() => { const O = window.nabeOrientering; return typeof window.T === 'function' && !!O && /30 s/.test(O.aldersord(30000)) && /2 min/.test(O.aldersord(120000)) && O.forrige('x', 'y') === null && !!document.getElementById('toolsPop'); })(),  hjem: (() => { const H = window.nabeHjem; if (!H || typeof nabeHjemSide !== 'function') return false; const a = H.alderTekst; const h = H.side().html; return a(null) === '' && /nå|now/.test(a(3)) && /2 min/.test(a(120)) && /[0-9] s/.test(a(40)) && /[0-9] (t|h)/.test(a(7300)) && typeof h === 'string' && h.indexOf('●') < 0; })(),  glatt: (() => { const G = window.nabeGlatt; if (!G) return false; const pa = G.paa(); const pr = JSON.parse(localStorage.getItem('nm-bacnet-prefs') || '{}'); return pa === (pr.glatt !== false) && document.body.classList.contains('glatt') === pa; })(),  nytt247: (() => {    const U = window.nabeUnntak, K = window.nabeKopier, C = window.nabeCovinc;    const kilde = {unntak: [{type: 'dato', dato: '2020-01-01', prioritet: 5, tider: [], _apen: true}, {type: 'kalender', kalender: 'calendar,9', prioritet: 8, tider: []}, {type: 'kalender', kalender: 'calendar,1', prioritet: 8, tider: []}], kalendere: [{objid: 'calendar,1', navn: 'A', datoer: []}, {objid: 'calendar,2', navn: 'B', datoer: []}], periode: {fra: '*-*-*', til: '*-*-*'}};    const p = K.klargjor(kilde, {unntak: [], kalendere: [{objid: 'calendar,1'}], periode: {}}, {unntak: true, kalendere: true, periode: true});    const jevn = Array.from({length: 30}, (_, i) => 20 + (i % 2 ? 0.2 : 0)), stille = Array(30).fill(5);    return U.utloept({type: 'dato', dato: '2020-05-17'}, '2026-01-01') && !U.utloept({type: 'dato', dato: '*-05-17'}, '2026-01-01') && !U.utloept({type: 'dato', dato: '2030-05-17'}, '2026-01-01')      && U.utloept({type: 'periode', fra: '2020-01-01', til: '2020-02-01'}, '2026-01-01') && !U.utloept({type: 'kalender', kalender: 'x'}, '2026-01-01')      && p.unntak.length === 2 && p.hoppet === 1 && !('_apen' in p.unntak[0]) && p.kalendere.length === 1 && p.mangler[0] === 'B' && !!p.periode      && C.foreslaaInkrement(jevn) === 0.5 && C.foreslaaInkrement(stille) === null && C.foreslaaInkrement([1, 2]) === null; })(),  nytt246: (() => {    const L = window.nabeLeggInn, N = L.tolkNiagara('folder;name;address;id\nBygg A;AS1;192.168.1.5:47808;device:101\nBygg B,AS2,c0 a8 01 06 ba c0,102\nX;Y;5:12;7\ntull');    return N.enheter.map(e => e.address + '/' + e.device_instance).join() === '192.168.1.5/101,192.168.1.6/102,5:12/7' && N.uforstatt.length === 1      && L.tolkAdresse('10.0.0.5:47809') === '10.0.0.5:47809' && L.tolkAdresse('300.0.0.1') === null && window.nabeCovinc.forslag('°C') === 0.2 && window.nabeCovinc.forslag('xyz') === null      && window.nabeSimulator.tolkKurve('-20:60; 0:42,5').length === 2 && window.nabeAnleggsfil.byggTre({a: {barn: [{objid: 'b'}]}, b: {barn: [{objid: 'a'}]}}).length === 1      && window.nabeEksport && window.nabeUnntak !== undefined; })(),  urimelig: (() => {    const ai = (v, u, n) => ({type: 'analog-input', value: v, units: u, name: n || 'X'});    return !!rarGrunn(ai(-50, 'degrees-celsius')) && !!rarGrunn(ai(32767, 'degrees-celsius')) && !rarGrunn(ai(21.5, 'degrees-celsius'))      && !!rarGrunn(ai(0, 'parts-per-million', 'CO2_PV')) && !rarGrunn(ai(0, 'parts-per-million', 'CO_PV')) && !rarGrunn(ai(650, 'parts-per-million', 'CO2_PV'))      && !!rarGrunn(ai(120, 'percent-relative-humidity')) && !!rarGrunn(ai(0, 'percent-relative-humidity')) && !rarGrunn(ai(45, 'percent-relative-humidity'))      && !rarGrunn({...ai(-50, 'degrees-celsius'), type: 'analog-output'}) && !rarGrunn({...ai(-50, 'degrees-celsius'), unread: true})      && !!rarGrunn(ai(-60, 'degrees-celsius')) && rarVerdi(ai(-50, 'degrees-celsius')) === true && rarGrunn({type: 'analog-input', value: 5, units: 'degrees-celsius'}) === ''; })(),  nett: !!window.nabeNett && (() => {    const N = window.nabeNett, mk = (net, n) => Array.from({length: n}, (_, i) => ({address: net + ':' + i, device_instance: net * 100 + i, protocol: 'bacnet'}));    const r = N.ruterBelastning([{ruter: '10.0.0.1', nett: [5, 6]}, {ruter: '10.0.0.2', nett: [7]}], [...mk(5, 33), ...mk(6, 5), ...mk(7, 25), ...mk(9, 4), {address: '10.0.0.9', device_instance: 1}]);    const a = r.rutere.find(x => x.ruter === '10.0.0.1'), b = r.rutere.find(x => x.ruter === '10.0.0.2');    const m = N.sammeMac([{address: '10.0.0.1', mac: 'AA:BB:CC:00:00:01'}, {address: '10.0.0.2', mac: 'aa-bb-cc-00-00-01'}, {address: '10.0.0.3:47809', mac: '11:22:33:44:55:66'}, {address: '10.0.0.3', mac: '11:22:33:44:55:66'}]);    S._sammeAdr = {};    const it = N.ny();    N.noterAdresse(null, {address: '10.1.1.1', device_instance: 1}, it); N.noterAdresse(null, {address: '10.1.1.1', device_instance: 2}, it); N.noterAdresse(null, {address: '10.1.1.2', device_instance: 3}, it);    N.ferdigMed(it);    const konf = N.sammeAdresse([{address: '10.1.1.1'}, {address: '10.1.1.2'}]);    const it2 = N.ny(); N.noterAdresse({device_instance: 1}, {address: '10.1.1.1', device_instance: 1}, it2); N.ferdigMed(it2);    const etter = N.sammeAdresse([{address: '10.1.1.1'}]);    S._sammeAdr = {};    return a.niva === 'over' && a.nett[0].antall === 33 && a.nett[0].mstp === 33 && a.total === 38 && b.niva === 'naer' && r.utenRuter.length === 1 && r.utenRuter[0].nett === 9      && m.length === 1 && m[0].enheter.length === 2 && konf.length === 1 && konf[0].ider.join() === '1,2' && etter.length === 0 && N.nettAv('10.0.0.1:47808') === null && N.nettAv('50:2').nett === 50      && typeof window.nabeKart.ruterData === 'function'; })(),  alarmhist: !!window.nabeAlarmhist && typeof aapneAlarmhist === 'function' && !!document.getElementById('alarmhistBtn') && (() => {    const A = window.nabeAlarmhist, lager = {anlegg: {}}, a = A.anlegg(lager, 'k'), dag = 864e5, t0 = Date.UTC(2026, 5, 1, 10);    const d = {address: '10.0.0.1', object_name: 'RTU'}, p = (n, f) => ({objid: 'ai,' + n, name: 'P' + n, status: f});    const n1 = A.registrerEnhet(a, d, [p(1, ['in-alarm']), p(2, [])], t0);    const n2 = A.registrerEnhet(a, d, [p(1, ['in-alarm']), p(2, ['in-alarm']), p(3, ['fault'])], t0 + dag);    A.registrerEnhet(a, d, [p(1, ['in-alarm']), p(2, [])], t0 + 2 * dag);    A.registrerEnhet(a, d, [p(1, ['in-alarm']), p(2, ['in-alarm'])], t0 + 3 * dag);    const dd = a.enh['10.0.0.1'].dager, nu = t0 + 3 * dag + 1000, x = (n) => a.pkt['10.0.0.1|ai,' + n];    return n1 === 0 && n2 === 2 && x(1).grunnlag === true && A.klassifiser(x(1), dd, nu).kronisk && !A.klassifiser(x(1), dd, nu).ny      && !A.klassifiser(x(2), dd, nu).kronisk && A.klassifiser(x(2), dd, nu).sjelden && x(2).n === 2      && A.klassifiser(x(3), dd, t0 + dag + 1000).ny && !A.klassifiser(x(3), dd, nu).ny; })(),  idriftsettelse: !!window.nabeSat && typeof aapneSat === 'function' && !!document.getElementById('satBtn') && (() => {    const Z = window.nabeSat;    const r = Z.parsPunktliste('Enhet;Punkt;Min;Maks;Merknad\nRTU-1;RT401;19,5;23;Rom\nRTU-1;FS401\n# kommentar\n;P9;;5');    const r2 = Z.parsPunktliste('RT401\nRT402'), r3 = Z.parsPunktliste('A,B,1,2');    const devs = [{address: '10.0.0.1', device_instance: 11, object_name: 'RTU-1'}, {address: '10.0.0.2', device_instance: 12, object_name: 'RTU-2'}, {address: '10.0.0.3', device_instance: 13, object_name: 'RTU-2'}];    const cache = {'10.0.0.1': [{objid: 'ai,1', name: 'RT401', value: 21, status: []}, {objid: 'ai,2', name: 'Fs 401', value: 5, status: ['overridden']}], '10.0.0.2': [{objid: 'ai,1', name: 'RT401', value: 21}]};    const f = (e, p) => Z.finnPunkt({enhet: e, punkt: p}, devs, cache);    const v = (rad, p, val) => Z.vurder(rad, p, val);    const ok = {objid: 'ai,1', name: 'T', value: 21, status: []};    const o = Z.oppsummer([{res: {status: 'ok'}}, {res: {status: 'utenfor'}}, {res: {status: 'over'}, godkjent: true}, {res: {status: 'over'}}, {}]);    return r.length === 3 && r[0].lav === 19.5 && r[0].hoy === 23 && r[0].merknad === 'Rom' && r[1].lav === null && r[2].enhet === '' && r[2].hoy === 5      && r2.length === 2 && r2[0].punkt === 'RT401' && r3.length === 1 && r3[0].lav === 1      && f('RTU-1', 'RT401').status === 'funnet' && f('11', 'RT401').p.objid === 'ai,1' && f('10.0.0.1', 'fs401').status === 'funnet' && f('RTU-1', 'FS-401').p.objid === 'ai,2'      && f('RTU-2', 'RT401').status === 'flere-enheter' && f('Finnes ikke', 'X').status === 'ingen-enhet' && f('RTU-1', 'X').status === 'ingen-punkt' && f('', 'RT401').status === 'flere-punkter'      && f('RTU-3', 'RT401').status === 'ingen-enhet'      && Z.objidFraKortform('AI 10000') === 'analog-input,10000' && Z.objidFraKortform('bv1') === 'binary-value,1' && Z.objidFraKortform('RT401') === '' && Z.objidFraKortform('msv-3') === 'multi-state-value,3'      && v({lav: 19, hoy: 23}, ok).status === 'ok' && v({lav: 22, hoy: null}, ok).status === 'utenfor' && v({lav: null, hoy: 20}, ok).status === 'utenfor'      && v({}, {...ok, status: ['fault']}).status === 'feil' && v({}, {...ok, status: ['overridden']}).status === 'over' && v({}, {...ok, status: ['out-of-service']}).status === 'ute' && v({}, {...ok, value: null}).status === 'ikke'      && v({}, {...ok, status: ['in-alarm']}).status === 'alarm' && o.ok === 1 && o.godkjent === 1 && o.avvik === 1 && o.varsel === 1 && o.ikkeKjort === 1 && o.ferdige === 2; })(),  forslag2: (() => {    const dev = (a, n) => ({address: a, object_name: n, device_instance: 1});    const r = bygForslag({devices: [dev('10.0.0.1', 'A')], cache: {'10.0.0.1': [{objid: 'ai,1', name: 'P', status: []}]}, failed: new Set(), varsler: [], avvik: [],      urimelig: [{ip: '10.0.0.1', objid: 'ai,1', navn: 'T1', verdi: '-50 C'}], flate: [{ip: '10.0.0.1', objid: 'ai,1', navn: 'T2', minutter: 40}],      sykluser: [{address: '10.0.0.1', objid: 'bi,1', navn: 'Pumpe (x)', per_time: 9.5, dom: 'mange'}], tips: [{ip: '10.0.0.1', objid: 'bo,1', navn: 'Pumpe 2'}],      alarmhist: [{ip: '10.0.0.1', objid: 'ai,3', navn: 'N', ny: true, kjent: false, dager: ['d'], kronisk: false}, {ip: '10.0.0.1', objid: 'ai,4', navn: 'K', kronisk: true, kjent: false, dager: ['a', 'b', 'c']}, {ip: '10.0.0.1', objid: 'ai,5', navn: 'Kj', kronisk: true, kjent: true, dager: ['a']}],      ruter: {rutere: [{ruter: '10.0.0.9', total: 40, niva: 'over', nett: [{nett: 5, antall: 40, mstp: 40, niva: 'over', forste: '5:1'}]}], utenRuter: []},      sammeMac: [{mac: 'aa:bb', enheter: [{address: '10.0.0.1'}, {address: '10.0.0.2'}]}], endretId: [{ip: '10.0.0.1', fra: 1, til: 2}]});    const id = r.liste.map(p => p.id), get = (x) => r.liste.find(p => p.id === x);    return ['urimelig', 'flat', 'sykluser', 'syk-tips', 'alarm-nye', 'alarm-ofte', 'ruter', 'mac', 'endret-id'].every(x => id.includes(x))      && get('sykluser').prio === 2 && get('ruter').prio === 2 && get('alarm-ofte').rader.length === 1 && get('alarm-nye').rader.length === 1 && id.indexOf('urimelig') < id.indexOf('flat')      && get('sykluser').rader[0].navn !== undefined && get('sykluser').rader[0].tekst.includes(T('9,5', '9.5')) && /kan ikke stemme|cannot be right/.test(get('urimelig').tittel); })(),  grenser: !!window.nabeGrenser && (() => {    const G = window.nabeGrenser;    const ev = [{id: 1, address: 'a', objid: 'o', type: 'over'}, {id: 2, address: 'a', objid: 'o', type: 'tilbake'}, {id: 3, address: 'b', objid: 'o', type: 'under'}, {id: 4, address: 'b', objid: 'o', type: 'fortsatt'}];    const ak = G.aktive(ev), t = G.tekst({type: 'over', verdi: 33.2, grense: 30, enhet: 'C'});    return ak.length === 1 && ak[0].address === 'b' && /30/.test(t) && /33/.test(t) && /Fortsatt under|Still below/.test(G.tekst({type: 'fortsatt', verdi: 5, grense: 10, enhet: 'C'}))      && /Tilbake|Back/.test(G.tekst({type: 'tilbake', verdi: 20, grense: null, enhet: 'C'})) && typeof aapneGrenser === 'function'; })(),  stotte: typeof aapneStotte === 'function' && !!document.getElementById('stotteBtn') && typeof window.nabeStotte.enhetsCsv() === 'string' && window.nabeStotte.enhetsCsv().startsWith('adresse;instans'),  eksport: !!window.nabeKartEksport && (() => {    const foer = S.devices;    S.devices = [{address: '10.0.0.1', device_instance: 1, object_name: 'A <&> "B"', _range: '10.0.0.0/24'}, {address: 'mb:10.0.0.2', protocol: 'modbus', object_name: 'M', _range: '10.0.0.0/24'}];    let ok = false;    try {      const r = window.nabeKartEksport.bygSvg(), x = new DOMParser().parseFromString(r.svg, 'image/svg+xml');      ok = !x.querySelector('parsererror') && x.documentElement.nodeName === 'svg' && r.W > 500 && r.H > 200 && !r.svg.includes('A <&>');    } finally { S.devices = foer; }    return ok && window.nabeKartEksport.bygSvg() === null; })(),  regler: !!window.nabeRegler && (() => {    const Rg = window.nabeRegler;    const ok = Rg.valider(JSON.stringify({regler: [      {id: 'a', tittel: 'Kaldt {n}', hvorfor: 'x', sjekk: ['y'], prio: 1, naar: {navn: 'RT\\d+', type: ['analog-input'], enhet: 'degrees-celsius', verdi: {'<': 19}}},      {id: 'b', aktiv: false, tittel: 'av', naar: {navn: 'x'}},      {id: 'c', tittel: {no: 'Norsk {enheter}', en: 'English {enheter}'}, naar: {status: ['in-alarm']}, per_enhet: {minst: 2}}]}));    const dev = (a, n) => ({address: a, object_name: n, device_instance: 1});    const cache = {'10.0.0.1': [{type: 'analog-input', name: '360.001-RT401', units: 'degrees-celsius', value: 17.5, status: []}, {type: 'analog-input', name: '360.001-RT402', units: 'degrees-celsius', value: 21, status: []},      {type: 'analog-input', name: 'X1', units: 'degrees-celsius', value: 10, status: ['in-alarm']}, {type: 'binary-output', name: 'P1', value: 'active', status: ['in-alarm']}],      '10.0.0.2': [{type: 'analog-input', name: 'RT500', units: 'degrees-celsius', value: 15, status: ['in-alarm']}]};    const ut = Rg.evaluer(ok.regler, [dev('10.0.0.1', 'A'), dev('10.0.0.2', 'B')], cache, () => 'Beckhoff');    const slett = Rg.valider('{"regler": [');    const feil = Rg.valider(JSON.stringify({regler: [{id: 'x', tittl: 'a', naar: {navnn: 'x', verdi: {'<<': 1, mellom: [5, 1]}, status: ['faul']}}, {tittel: 'u', naar: {navn: '['}}, 5, {tittel: 't', naar: {}}]}));    const t = Rg.valider(JSON.stringify([{tittel: 't', naar: {tilstand: 'active', protokoll: ['bacnet']}, minst: 0}]));    const tx = Rg.evaluer(Rg.valider(JSON.stringify({regler: [{tittel: 'P', naar: {tilstand: 'active', type: ['binary-output']}}, {tittel: 'M', minst: 3, naar: {type: ['analog-input']}}, {tittel: 'L', naar: {leverandor: 'regin'}}]})).regler, [dev('10.0.0.1', 'A')], cache, () => 'Beckhoff');    return ok.feil.length === 0 && ok.regler.length === 2 && ok.antall === 3 && ut.length === 2 && ut[0].id === 'egen:a' && /Kaldt 2/.test(ut[0].tittel) && ut[0].rader.length === 2 && ut[0].prio === 1      && /(Norsk|English) 1/.test(ut[1].tittel) && ut[1].rader[0].ip === '10.0.0.1'      && slett.feil.length === 1 && /JSON/.test(slett.feil[0]) && feil.regler.length === 0      && feil.feil.some(f => /tittl/.test(f) && /tittel/.test(f)) && feil.feil.some(f => /navnn/.test(f) && /navn/.test(f)) && feil.feil.some(f => /faul/.test(f)) && feil.feil.some(f => /<</.test(f))      && feil.feil.some(f => /(Regel|Rule) 2/.test(f) && /regul|regular/.test(f)) && feil.feil.some(f => /(Regel|Rule) 3/.test(f)) && feil.feil.some(f => /(Regel|Rule) 4/.test(f))      && t.feil.length === 1 && tx.length === 2 && tx.map(x => x.tittel).join() === 'P,M'; })(),  forslag3: (() => {    const r = bygForslag({devices: [{address: '10.0.0.1', object_name: 'A', device_instance: 1}], cache: {'10.0.0.1': [{objid: 'ai,1', name: 'P', status: []}]}, failed: new Set(), varsler: [], avvik: [],      virkning: [{maling: 'RT401 (C)', padrag: 'SB401 (%)', address: '10.0.0.1', objid: 'ai,1', siden_s: 1800, verdi: 18, settpunkt: 21, avvik: 3, dom: 'ingen'}],      virkningTips: [{ip: '10.0.0.1', objid: 'ai,2', navn: 'RT402'}],      storm: {aktiv: [{id: 1, type: 'whois', rate: 33.3, terskel: 10, topp: [['10.1.1.7', 20]]}], ferdige: []},      egne: [{id: 'egen:a', prio: 2, tittel: 'Kaldt 2', hvorfor: 'x', sjekk: [], rader: [{ip: '10.0.0.1', navn: 'A', tekst: 't', objid: ''}]}],      regelfeil: ['Regel 1: ukjent felt']});    const id = r.liste.map(p => p.id), get = (x) => r.liste.find(p => p.id === x);    return ['virkning', 'virkning-tips', 'storm', 'egen:a', 'regelfeil'].every(x => id.includes(x)) && get('storm').prio === 1 && get('virkning').prio === 2      && /30 min/.test(get('virkning').rader[0].tekst) && /18/.test(get('virkning').rader[0].tekst) && get('regelfeil').rader[0].lang === true && id.indexOf('storm') < id.indexOf('virkning')      && /10\.1\.1\.7/.test(get('storm').rader[0].tekst); })(),  grenser2: !!window.nabeGrenser && !!window.nabeStorm && (() => {    const G = window.nabeGrenser, ev = [{address: 'a', objid: 'o', regel: 'grense', type: 'over'}, {address: 'a', objid: 'o', regel: 'paa', type: 'paa_lenge'}, {address: 'a', objid: 'o', regel: 'grense', type: 'tilbake'}];    const ak = G.aktive(ev);    return ak.length === 1 && ak[0].regel === 'paa' && /95/.test(G.tekst({regel: 'paa', type: 'paa_lenge', verdi: 95, grense: 60})) && /Ikke lest|Not read/.test(G.tekst({regel: 'stille', type: 'stille', verdi: 12.5, grense: 10}))      && /ned|down/.test(G.tekst({regel: 'fart', type: 'fort', verdi: -3.2, grense: 2, enhet: 'C'})) && /Av igjen|Off again/.test(G.tekst({regel: 'paa', type: 'tilbake'}))      && /30/.test(G.oppsummering({lav: 1, hoy: 2, paa: 30, stille: null, fart: 5})) && /10\.2\.2\.2/.test(window.nabeStorm.tekst({type: 'cov-kilde', rate: 25, terskel: 20, topp: [['10.2.2.2', 25]]}))      && typeof window.nabeStorm.banner() === 'string'; })(),  drift: !!window.nabeDrift && (() => {    const D = window.nabeDrift;    const dag = (...e) => ({entries: e.map(([time, value]) => ({time, value}))});    const uke = [1, 2, 3, 4, 5].map(() => dag(['07:00', 'active'], ['17:00', 'inactive'])).concat([dag(['00:00', 'inactive']), dag(['00:00', 'inactive'])]);    const at = (y, m, d, h, mi) => new Date(y, m - 1, d, h, mi);    const dev = {address: '10.0.0.1', object_name: 'AHU1'};    const mk = (p, i) => ({objid: p.objid || 'bi,' + i, ...p});    const pts = [{type: 'binary-input', name: '360.001-SF_Drift', value: 'active', status: []}, {type: 'binary-input', name: '360.002-SF_Drift', value: 'active', status: []},      {type: 'binary-input', name: '360.001-Alarm_Drift', value: 'active', status: []}, {type: 'binary-output', name: '360.001-Vifte', value: 'inactive', status: []},      {type: 'binary-input', name: '360.001-Pumpe', value: 'active', status: ['overridden'], objid: 'bi,9'}, {type: 'analog-input', name: '360.001-Drift', value: 1, status: []}].map(mk);    const ur = {'10.0.0.1': {klar: true, schedules: [{objid: 'schedule,1', name: '360.001-Ukeprogram', value: 'inactive', weekly: uke}, {objid: 'schedule,2', name: '360.002-Ukeprogram', value: 'active', weekly: uke}]}};    const natt = at(2026, 11, 17, 3, 0).getTime();    const k1 = D.kandidater([dev], {'10.0.0.1': pts}, ur, natt);    const ur1 = {'10.0.0.1': {klar: true, schedules: [{objid: 's', name: 'Ukeprogram', value: 'inactive', weekly: uke}]}};    const ur2 = {'10.0.0.1': {klar: true, schedules: [{objid: 's', name: 'Ukeprogram', value: 'inactive', weekly: uke}, {objid: 't', name: 'Annet', value: 'inactive', weekly: uke}]}};    const enkel = [{objid: 'bi,1', type: 'binary-input', name: 'Vifte drift', value: 'active', status: []}];    return D.minSidenAv(uke, at(2026, 11, 17, 3, 0)) === 600 && D.minSidenAv(uke, at(2026, 11, 16, 17, 5)) === 5 && D.minSidenAv(uke, at(2026, 11, 16, 10, 0)) === null      && D.minSidenAv(uke, at(2026, 11, 21, 12, 0)) === 1140 && D.minSidenAv([], new Date()) === null      && k1.length === 2 && k1[0].siden === 600 && k1.some(x => x.punkt === '360.001-SF_Drift' && !x.overstyrt) && k1.some(x => x.punkt === '360.001-Pumpe' && x.overstyrt) && k1[0].program === '360.001-Ukeprogram'      && D.kandidater([dev], {'10.0.0.1': pts}, ur, at(2026, 11, 16, 17, 5).getTime()).length === 0      && D.kandidater([dev], {'10.0.0.1': pts}, ur, at(2026, 11, 16, 16, 30).getTime(), () => 3600).length === 2      && D.kandidater([dev], {'10.0.0.1': enkel}, ur1, natt).length === 1 && D.kandidater([dev], {'10.0.0.1': enkel}, ur2, natt).length === 0      && D.kandidater([dev], {'10.0.0.1': enkel}, {'10.0.0.1': {klar: false, schedules: []}}, natt).length === 0      && D.klass('På') === 'paa' && D.klass('Av') === 'av' && D.klass('Auto') === null && D.sysAv('A_360_001_x') === '360.001'; })(),  punktlogg: !!window.nabePunktlogg && (() => {    const P = window.nabePunktlogg, Dd = P.ny('k'), dev = {address: '10.0.0.1', object_name: 'A'};    const dag = 864e5, t0 = Date.UTC(2026, 5, 1, 10);    const pt = (n, v, o = {}) => ({type: 'analog-input', objid: 'ai,' + n, name: 'P' + n, value: v, units: 'degrees-celsius', unit_symbol: 'C', status: [], ...o});    const les = (k) => P.registrer(Dd, dev, [pt(1, 21.5), pt(2, 19 + k * 0.1), pt(3, 0, {units: 'percent'}), pt(4, 5, {name: 'T_SP'}), pt(5, 7, {status: ['out-of-service']}), pt(6, 3.3),      {type: 'analog-value', objid: 'av,1', name: 'V', value: 1}, pt(7, null)], t0 + k * dag);    les(0); les(1);    const tidlig = P.finnDode(Dd).punkter.length;    les(2); les(2);    const r = P.finnDode(JSON.parse(JSON.stringify(Dd)));    P.registrer(Dd, dev, [pt(1, 21.7)], t0 + 3 * dag);    const etter = P.finnDode(Dd).punkter.map(x => x.navn).join();    const D2 = P.ny('k2');    for (let k = 0; k < 3; k++) P.registrer(D2, dev, [1, 2, 3, 4, 5, 6].map(n => pt(n, 10 + n)), t0 + k * dag);    const e = P.finnDode(D2);    return tidlig === 0 && r.punkter.map(x => x.navn).sort().join() === 'P1,P6' && r.punkter[0].dager === 3 && r.besok === 3 && r.analoge === 3 && r.punkter[0].symbol === 'C'      && etter === 'P6' && e.punkter.length === 0 && e.enheter.length === 1 && e.enheter[0].antall === 6 && e.enheter[0].av === 6; })(),  arbeid: !!window.nabeArbeid && typeof window.rapportHtml === 'function' && typeof window.forslagNaa === 'function' && !!document.getElementById('apiBtn') && (() => { const A = window.nabeArbeid; A.tilbakestill(); const lop = (id, tittel, rader) => ({id, tittel, hvorfor: 'x', sjekk: [], prio: 2, rader}); const rad = (ip, n) => ({ip, objid: 'o' + n, navn: 'N' + n}); const p1 = lop('a', '2 faulty points', [rad('1', 1), rad('1', 2)]); const p2 = lop('b', '1 in alarm', [rad('1', 3)]); const tom = A.del([p1, p2]); A.marker(p1, 'utfort'); A.marker(p2, 'utsatt', 7); const skjult = A.del([p1, p2]); const nytt = A.del([lop('a', '3 faulty points', [rad('1', 1), rad('1', 2), rad('1', 9)]), p2]); const tall = A.del([lop('a', '3 faulty points', [rad('1', 1), rad('1', 2)]), p2]); A.siste().poster.b.til = Date.now() - 1000; const utlopt = A.del([p1, p2]); A.vis('a'); const vist = A.del([p1]); const m = A.melding(p1, 'Anlegg'); A.tilbakestill(); return tom.synlige.length === 2 && tom.skjulte.length === 0 && skjult.synlige.length === 0 && skjult.skjulte.length === 2 && nytt.synlige.length === 1 && nytt.synlige[0].kom === 'nye' && nytt.synlige[0].nyeAntall === 1 && tall.synlige.length === 1 && tall.synlige[0].nyeAntall === 1 && utlopt.synlige.length === 1 && utlopt.synlige[0].kom === 'tilbake' && utlopt.synlige[0].id === 'b' && vist.synlige.length === 1 && /2 faulty points/.test(m) && /N1/.test(m) && m.startsWith('Anlegg'); })(), laer: !!window.nabeLaer && !!window.nabeStatus && (() => { const L = window.nabeLaer, Z = window.nabeStatus, foerR = S.scanRanges, foerD = S.devices; S.scanRanges = ['selftest-laer']; S.devices = [{address: '10.0.0.1', device_instance: 7, object_name: 'A'}]; L.tilbakestill(); const pts = [{o: 'ai,1', n: 'Reserve_T1'}, {o: 'ai,2', n: 'Reserve_T2'}, {o: 'ai,3', n: 'ReserveT3'}]; L.laer('dode', [{ip: '10.0.0.1', objid: 'ai,1', pts}], 'vilje'); L.laer('dup', [{ip: '10.0.0.1', objid: 'ai,1', pts}], 'vilje'); const a = L.skjult('dode', '10.0.0.1', 'ai,2', 'x'), b = L.skjult('dode', '10.0.0.1', 'ai,9', 'x'), c = L.skjult('flat', '10.0.0.1', 'ai,1', 'x'), nekt = L.skjult('dup', '10.0.0.1', 'ai,1', 'x'); S.devices = [{address: '10.0.0.55', device_instance: 7, object_name: 'A'}]; const flyttet = L.skjult('dode', '10.0.0.55', 'ai,3', 'x'); const rader = [{pts: [{o: 'ai,7', n: 'Reserve_T7'}, {o: 'ai,8', n: 'Annet'}]}]; const m = L.monsterFor('dode', rader); const tom = L.monsterFor('flat', rader); L.taMonster('dode', 'reserve', 'vilje'); const mn = L.skjult('dode', '10.0.0.55', 'ai,7', 'Reserve_T7') && !L.skjult('dode', '10.0.0.55', 'ai,8', 'Annet') && !L.skjult('flat', '10.0.0.55', 'ai,7', 'Reserve_T7'); const ingenMer = L.monsterFor('dode', rader) === null; L.avslaMonster('dode', 'xyz'); const antallFoer = L.antall(); const liste = L.liste(); L.angre('dode|#7|ai,1'); L.angreMonster('dode', 'reserve'); const etterAngre = !L.skjult('dode', '10.0.0.55', 'ai,1', 'x') && !L.skjult('dode', '10.0.0.55', 'ai,7', 'Reserve_T7') && L.antall() === antallFoer - 2; L.siste().poster['dode|#7|ai,2'].til = Date.now() - 1; const utlopt = !L.skjult('dode', '10.0.0.55', 'ai,2', 'x') && L.liste().some(x => x.utlopt); S.devices = [{address: '10.0.0.1', device_instance: 7, object_name: 'A'}]; L.laer('urimelig', [{ip: '10.0.0.1', objid: 'ai,1', pts: [{o: 'ai,1', n: 'T1'}]}], 'kjent'); const r = bygForslag({devices: S.devices, cache: {'10.0.0.1': [{objid: 'ai,1', name: 'T1', status: []}]}, failed: new Set(), varsler: [], avvik: [], urimelig: [{ip: '10.0.0.1', objid: 'ai,1', navn: 'T1', verdi: '-50 C'}, {ip: '10.0.0.1', objid: 'ai,2', navn: 'T2', verdi: '-50 C'}]}); const ur = r.liste.find(p => p.id === 'urimelig'); const f = bygForslag({devices: S.devices, cache: {'10.0.0.1': [{objid: 'ai,1', name: 'T1', status: ['fault']}, {objid: 'ai,2', name: 'T2', status: ['fault']}]}, failed: new Set(), varsler: [], avvik: []}); L.laer('feil-punkt', [{ip: '10.0.0.1', objid: 'ai,1', pts: [{o: 'ai,1', n: 'T1'}]}], 'vilje'); const f2 = bygForslag({devices: S.devices, cache: {'10.0.0.1': [{objid: 'ai,1', name: 'T1', status: ['fault']}, {objid: 'ai,2', name: 'T2', status: ['fault']}]}, failed: new Set(), varsler: [], avvik: []}); const fp = f2.liste.find(p => p.id === 'feil-punkt'); const s1 = Z.linje({status: {p1: 2, p2: 1, p3: 0, nye: 1, utfort: 0, topp: []}}), s2 = Z.linje({status: {p1: 0, p2: 0, p3: 0, utfort: 2}}), s3 = Z.linje({}); const o = Z.oppsummer([['a', {status: {p1: 1, p2: 0, p3: 0}}], ['b', {status: {p1: 0, p2: 2, p3: 0}}], ['c', {}]]); L.tilbakestill(); S.scanRanges = foerR; S.devices = foerD; return a && !b && !c && !nekt && flyttet && m && m.ord === 'reserve' && m.laert === 3 && m.flere === 1 && !tom && mn && ingenMer && liste.length === 4 && etterAngre && utlopt && ur && ur.rader[0].pts.length === 1 && /1 /.test(ur.tittel) && r.laert === 1 && f.liste.find(p => p.id === 'feil-punkt').rader[0].pts.length === 2 && fp.rader[0].pts.length === 1 && f2.laert === 1 && /3 (færre|fewer)/.test(Z.trend({status: {t: 1000000, p1: 0, p2: 1, p3: 0}, hist: [{t: 1000000 - 172800, a: 4}, {t: 1000000, a: 1}]})) && Z.trend({status: {t: 1000000, p1: 0, p2: 1, p3: 0}, hist: [{t: 1000000, a: 1}]}) === '' && /2 (flere|more)/.test(Z.trend({status: {t: 1000000, p1: 1, p2: 1, p3: 0}, hist: [{t: 1, a: 0}]})) && (() => { const ov = (al) => bygForslag({devices: [{address: '10.0.0.1', object_name: 'A', device_instance: 7}], cache: {'10.0.0.1': [{objid: 'ao,1', name: 'P', status: ['overridden']}]}, failed: new Set(), varsler: [], avvik: [], overAlder: al}).liste.find(p => p.id === 'overstyrt'); const gammel = ov({'10.0.0.1|ao,1': {siden: Date.now() / 1000 - 20 * 86400, besok: 3}}), ny = ov({}); return gammel.prio === 2 && /20 d/.test(gammel.rader[0].tekst) && /(i over to uker|for over two weeks)/.test(gammel.tittel) && ny.prio === 3 && !/ d$/.test(ny.rader[0].tekst) && !/(to uker|two weeks)/.test(ny.tittel); })() && s1.klasse === 'p1' && /3/.test(s1.html) && s2.klasse === 'ro' && s3 === null && /1/.test(o); })(), alarmvei: !!window.nabeAlarmvei && !!document.getElementById('sbAlarm') && (() => { const A = window.nabeAlarmvei; const m = (inst, tr) => ({enhet: 'device,' + inst, adresse: null, overganger: tr, bekreftet: false}); const r = {status: 'done', punkter_lest: true, antall_objekter: 30, klasser: [{objid: 'notification-class,5', nummer: 5, mottakere: []}, {objid: 'notification-class,6', nummer: 6, mottakere: [m(1234, ['to-offnormal'])]}, {objid: 'notification-class,7', nummer: 7, mottakere: [m(77, [])]}, {objid: 'notification-class,8', nummer: 8, mottakere: null}], kilder: {'analog-input,1': {navn: 'A1', nummer: 5, paa: ['to-offnormal']}, 'analog-input,2': {navn: 'A2', nummer: 6, paa: ['to-offnormal']}, 'analog-input,3': {navn: 'A3', nummer: 9, paa: ['to-offnormal']}, 'analog-input,7': {navn: 'A7', nummer: 5, paa: []}, 'analog-input,4': {navn: 'A4', nummer: 6, paa: []}, 'analog-input,5': {navn: 'A5', nummer: 7, paa: ['to-fault']}, 'analog-input,6': {navn: 'A6', nummer: 8, paa: ['to-fault']}}, innmeldinger: [{objid: 'event-enrollment,1', navn: 'E1', nummer: 5}]}; const a = A.analyserEnhet(r, new Set([1])); const t5 = a.tom.get(5), t7 = a.tom.get(7); const ingen1 = A.analyserEnhet({klasser: [], kilder: {}, innmeldinger: [], antall_objekter: 30, punkter_lest: true}, new Set()).ingen, ingen2 = A.analyserEnhet({klasser: [], kilder: {}, innmeldinger: [], antall_objekter: 5, punkter_lest: true}, new Set()).ingen; A.tilbakestill(); A.settInn('10.0.0.1', r); A.settInn('10.0.0.2', {feil: true}); const dev = [{address: '10.0.0.1', device_instance: 1, object_name: 'X'}, {address: '10.0.0.2', device_instance: 2, object_name: 'Y'}]; const ps = A.poster(dev, null), get = (id) => ps.find(p => p.id === id), uten = A.poster(dev, (id) => id === 'alarmvei-tom'); A.tilbakestill(); return a.tom.size === 2 && t5.kilder.length === 2 && t5.arsak === 'tom' && t7.arsak === 'overganger' && !a.tom.has(8) && a.mangler.size === 1 && a.mangler.get(9)[0].navn === 'A3' && a.av.length === 2 && a.av.some(x => x.navn === 'A4') && a.av.some(x => x.navn === 'A7') && t5.kilder.length === 2 && a.ukjent.length === 2 && a.ukjent.some(u => u.enhet === 1234) && !a.ingen && ingen1 === true && ingen2 === false && get('alarmvei-tom').prio === 1 && /^3 /.test(get('alarmvei-tom').tittel) && /^1 /.test(get('alarmvei-mangler').tittel) && get('alarmvei-av').prio === 3 && /^2 /.test(get('alarmvei-av').tittel) && get('alarmvei-tom').rader[0].navn === 'X' && ps.every(p => p.rader.every(x => x.ip === '10.0.0.1')) && !uten.some(p => p.id === 'alarmvei-tom') && uten.some(p => p.id === 'alarmvei-mangler'); })(),
  igang: !!window.nabeIgang && (() => {
    const I = window.nabeIgang;
    const io = I.les('Navn;Beskrivelse;Enhet;Type\nRT401;Rom;degC;AI\nSV401;Ventil;%;AO\nFINNES_IKKE;X;;\nTF201;Tilluft;%;AI\n');
    const pts = [{name: '360.001_RT401', type: 'analog-input', unit_symbol: 'C', units: 'degrees-celsius'}, {name: 'SV401', type: 'analog-output', unit_symbol: 'C', units: 'degrees-celsius'}, {name: 'EKSTRA1', type: 'binary-value'}, {name: 'TF201', type: 'analog-input', unit_symbol: 'C', units: 'degrees-celsius'}];
    const r = I.sammenlign(io, pts);
    const art = (n) => r.find(x => (x.io && x.io.navn === n) || (x.p && x.p.name === n)).art;
    const uten = I.les('RT401\nSV401');
    return io.length === 4 && art('RT401') === 'ok' && r.find(x => x.io && x.io.navn === 'RT401').omtrent === true && art('SV401') === 'avvik'
      && art('FINNES_IKKE') === 'mangler' && art('EKSTRA1') === 'ekstra' && art('TF201') === 'avvik' && uten.length === 2 && uten[0].navn === 'RT401'
      && typeof skrivHint === 'function' && /no priorities/.test(skrivHint({_uten: ['priority-array']}, null)) && /priorit\w+ 16/.test(skrivHint({'priority-array': [null, null, null, null, null, null, null, 2, null, null, null, null, null, null, null, 1]}, 8)); })(),
  igangprot: !!window.nabeIgang && (() => {
    const I = window.nabeIgang, t = I.tagFra('+F=360.01-RT400');
    const rad = (system, komp, funk) => ({system, komp, plass: '', funk: funk || '', rad: 1, ledig: false});
    const pts = [{name: '360.001_RT400', description: ''}, {name: '360.002_RT400', description: ''}, {name: '320.006_JP01_PaAv', description: ''}, {name: '320.006_JP01_Alarm', description: ''}, {name: 'RT4001', description: ''}];
    const k = I.kobl([rad('+F=360.01-RT400', 'Temp'), rad('+F=360.02-RT400', 'Temp'), rad('+F=320.06-JP01', 'Sirkp.', 'Pa/Av'), rad('+F=320.06-JP01', 'Sirkp.', 'Alarm'), rad('+F=360.03-RT400', 'Temp'), rad('+F=999.01-ZZ1', 'X')], pts);
    const f = I.byggFyll([{prot: {rad: 5, komp: 'Temp', funk: '', system: '+F=360.01-RT400'}, p: {name: '360.001_RT400', value: 21.5, objid: 'x', unit_symbol: '', status: []}, art: 'ok'},
                          {prot: {rad: 6, komp: 'Pumpe', funk: 'Alarm', system: '+F=360.01-JP01'}, p: null, art: 'mangler'}],
                         {sign: 'MaLi', merkMangler: true, merkFlagg: true, autoProg: false, ansvarlig: 'Ola'}, 'Aut X', {'p|Aut X|5': {s: 'ok', v: '21.5', t: 1700000000, n: ''}});
    const felt = (rad, fe) => (f.find(x => x.rad === rad && x.felt === fe) || {}).verdi;
    return t.sys === '360' && t.nr === 1 && t.bokst === 'RT' && t.tall === 400 && k[0].p.name === '360.001_RT400' && k[1].p.name === '360.002_RT400'
      && k[2].p.name === '320.006_JP01_PaAv' && k[3].p.name === '320.006_JP01_Alarm' && k[4].art === 'mangler' && k[5].art === 'mangler'
      && felt(5, 'io') === 'OK' && felt(5, 'prog') === 'OK' && /\/MaLi$/.test(felt(5, 'testet')) && /Fant ikke punkt for Pumpe Alarm/.test(felt(6, 'merk'))
      && felt(6, 'io') === undefined && f.some(x => x.topp === 'ansvarlig' && x.verdi === 'Ola') && !f.some(x => x.topp === 'ferdig'); })(),
  skannvalg: !!document.getElementById('skannValg') && document.getElementById('skannValg').hidden && typeof window.nabeProtKjorer === 'function'
    && !window.nabeProtKjorer() && typeof skalForhaandsleses === 'function' && (() => { S._kunProt = 'knx'; const r = window.nabeProtPaa('knx') && !window.nabeProtPaa('bacnet') && !window.nabeProtPaa('modbus'); S._kunProt = ''; return r; })(),
  sammebygg: typeof samleBygg === 'function' && (() => {
    const foer = S.devices, foerR = S.scanRanges;
    try {
      const d = (address, protocol, ip, _range) => ({address, protocol, ip, _range});
      S.scanRanges = ['10.1.0.0/24'];
      S.devices = [d('10.1.0.5', undefined, undefined, '10.1.0.0/24'), d('mb:10.1.0.106:502/16', 'modbus', '10.1.0.106', '10.1.0.106'),
                   d('kx:10.1.0.9:3671', 'knx', '10.1.0.9', '10.1.0.9'), d('mb:10.9.9.9:502/1', 'modbus', '10.9.9.9', '10.9.9.9'),
                   d('10.2.0.7:47808', 'bacnet', undefined, '10.2.0.1-40'), d('mb:10.2.0.7:502/1', 'modbus', '10.2.0.7', '10.2.0.7'),
                   d('2001:5', 'bacnet', undefined, '10.3.0.1-40'), d('mb:10.3.0.12:502/3', 'modbus', '10.3.0.12', '10.3.0.12')];
      samleBygg();
      const r = S.devices.map(x => x._range);
      return r[1] === '10.1.0.0/24' && r[2] === '10.1.0.0/24' && r[3] === '10.9.9.9' && r[5] === '10.2.0.1-40' && r[7] === '10.3.0.1-40'
        && ipIOmraade('10.0.0.15', '10.0.0.10-40') && !ipIOmraade('10.0.0.41', '10.0.0.10-40') && ipIOmraade('10.0.1.2', '10.0.0.200-10.0.1.5');
    } finally { S.devices = foer; S.scanRanges = foerR; }
  })(),
  sprakbytte: typeof parTekst === 'function' && typeof tegnPaaNytt === 'function' && (() => {
    const foer = SPRAAK;
    try {
      settSprak('nb', false);
      const el = document.createElement('div'); el.id = 'sprProve'; document.body.append(el);
      el.innerHTML = '<i title="' + T('Søk bare etter KNX i prøven', 'Look only for KNX in the test') + '">' + T('Prøveteksten her', 'The test text here') + '</i>' + systemTagger(['360']);
      settSprak('en', false);
      const en = el.textContent.includes('The test text here') && el.querySelector('i').title === 'Look only for KNX in the test';
      el.insertAdjacentHTML('beforeend', '<u>Prøveteksten her</u>');
      settSprak('nb', false);
      const nb = el.textContent.includes('Prøveteksten her') && !el.textContent.includes('The test text') && el.querySelector('i').title === 'Søk bare etter KNX i prøven';
      el.remove();
      return en && nb && parTekst('  The test text here ', false) === '  Prøveteksten her ';
    } finally { settSprak(foer, false); const e = document.getElementById('sprProve'); if (e) e.remove(); }
  })(),
  // A plant that calls its parts by their letters: the coil, the recovery unit, two fans in one block, a pump with two heads.
  bokstavdeler: (() => {
    const x = (name, type = 'analog-value') => { const p = {name, type, description: '', value: 1}, t = nabeTolk.tolkNavn(name, ''), q = nabeTolk.tolkPunkt(p); return [t.sys, t.kode, q.art, q.rolle, q.hvor].join(' ').trim(); };
    const naa = {lx: x('s36041.VGV.LX_AO', 'analog-output'), kb: x('s36041.KB.SB_AU', 'analog-output'), vb: x('s36041.VB.JP_DO', 'binary-output'), etter: x('s36041.EtterVB.AO', 'analog-output'),
      av: x('s36041.JV400_500.JV_AvStart', 'binary-output'), tv: x('s36041.JV400_500.Tv_Ao', 'analog-output'), sett: x('s36041.JV400_500.SP_AvMax'), co2: x('s36041.JV400_500.CO2', 'analog-input'),
      b: x('s32041.JP400_401.Data.DriftB', 'binary-input'), a: x('s32041.JP400_401.Data.DriftA', 'binary-input'), starter: x('s32041.JP400_401.AggB_Starts'), en: x('s36041.JV400_1.Start', 'binary-output'),
      maaler: x('s432_004_OE101_2.KWhTot').split(' ').slice(0, 2).join(' '), tre: x('s360042.RT401', 'analog-input').slice(0, 13), kort: x('s3242.RT40', 'analog-input').slice(0, 10), stor: x('S320_043_SB401_St'), pos: x('360.001.SQ401_SpjldPos')};
    const skal = {lx: '360.41 VGV gjenvinner paadrag', kb: '360.41 KB ventil paadrag kjolebatteri', vb: '360.41 VB pumpe start varmebatteri', etter: '360.41 EtterVB varmebatteri paadrag ettervarme',
      av: '360.41 JV500 vifte start', tv: '360.41 JV400 vifte paadrag', sett: '360.41 JV500 vifte innstilling', co2: '360.41 JV400 co2 pv',
      b: '320.41 JP401 pumpe drift', a: '320.41 JP400 pumpe drift', starter: '320.41 JP401 pumpe annet', en: '360.41 JV400_1 vifte start',
      maaler: '432.004 OE101_2', tre: '360.042 RT401', kort: '32.42 RT40', stor: '320.043 SB401 ventil paadrag', pos: '360.001 SQ401 vav paadrag'};
    const galt = Object.keys(skal).filter((k) => naa[k] !== skal[k]); return !galt.length || galt.map((k) => `${k}: ${naa[k]}`).join('; ');
  })(),
  // Rooms with a name, or with a number and nothing on the parts. And what looks like a room and is a coil or a circuit.
  bokstavrom: (() => {
    const x = (name, type = 'analog-value') => { const q = nabeTolk.tolkPunkt({name, type, description: '', value: 1}); return [q.rom, q.art, q.rolle].join('|'); };
    const naa = [x('s36042.Kantine.RT', 'analog-input'), x('s36042.Kantine.SP_Dag'), x('s36042.Kantine.SP_Natt'), x('s36042.Kantine.Vav', 'analog-output'), x('pRom.B114.RB', 'binary-input'), x('pRom.B114.SB_VARM', 'analog-output'),
      x('Sone.412.-SQ_Gn'), x('ROM214.SP'), x('sRom_201.Rom_02_14_soer_SQ401_2.POS'), x('04-B12A temp erverdi', 'analog-input'), x('s36041.VB.SB_AU', 'analog-output'), x('s32041.Varmekurs.SB_AU', 'analog-output')];
    const skal = ['Kantine|temp|pv', 'Kantine|temp|sp', 'Kantine|rompunkt|annet', 'Kantine|vav|paadrag', 'B114|bevegelse|pv', 'B114|radiator|paadrag', '412|vav|paadrag', '214|temp|sp', '02-14 s\u00f8r|vav|paadrag', 'B12A|temp|pv', '|ventil|paadrag', '|ventil|paadrag'];
    const galt = skal.map((s, i) => (s === naa[i] ? '' : `${s} ble ${naa[i]}`)).filter(Boolean); return !galt.length || galt.join('; ');
  })(),
  // Two supply dampers give the room what they give together, and a KNX name has the unit in it.
  romluft: (() => {
    const rom = (l) => { const r = nabeTolk.nyttRom({rom: 'x', sys: ''}); for (const [name, value, units] of l) { const p = {name, type: 'analog-value', description: '', value, units}; nabeTolk.iRommet(r, p, nabeTolk.tolkPunkt(p)); } return nabeTolk.romMengde(r); };
    const m = 'cubic-meters-per-hour';
    return rom([['sRom_201.Rom_02_11_SQ401.M3H', 180, m], ['sRom_201.Rom_02_11_SQ401_2.M3H', 120, m], ['sRom_201.Rom_02_11_SQ501.M3H', 290, m]]) === 300 && rom([['sRom_201.Rom_02_11_SQ501.M3H', 290, m]]) === 290
      && Math.round(rom([['01-212 VAV m\u00e5lt luftmengde m3/s Tilluft', .045], ['01-212 VAV m\u00e5lt luftmengde m3/s Fraluft', .04]])) === 162 && rom([]) === null;
  })(),
  // A fault that is kept as a number: nought is well, and a number that counts, or has a unit, is no fault.
  tallalarm: (() => {
    const p = (name, value, unit_symbol = '') => ({name, value, unit_symbol, type: 'analog-value', description: ''}), s = (...a) => nabeTolk.staarIAlarm(p(...a));
    return s('sRom_201.Rom_02_12_SQ401.Err', 5) && !s('sRom_201.Rom_02_12_SQ401.Err', 0) && s('pBuss.LINJE_2.Err[3]', 1) && s('s32041.JP401.AlarmKode', 72) && !s('s32041.JP401.AlarmKode', -1) && !s('s32041.JP401.AntFeil', 4)
      && !s('s32041.RT401.FeilGrense', 4, '\u00b0C') && !s('ALARMRST_sone_1', 1) && nabeTolk.alarmVed(p('s32041.JP401.AlarmKode', 0)) === '>0' && nabeTolk.alarmNavn(p('sRom_201.Rom_02_12_SQ401.Err', 5)) === 'SQ401 fault, 02-12'
      && nabeTolk.staarIAlarm({name: '01-212 VAV Fraluft 1=feil / 0=ok', type: 'binary-value', description: '', value: 'active'}) && !nabeTolk.staarIAlarm({name: '01-212 VAV Fraluft 1=ok / 0=feil', type: 'binary-value', description: '', value: 'active'})
      && nabeTolk.staarIAlarm({name: 'Alarm 40:11 pressure above set point alarm limit', type: 'binary-value', description: '', value: 'active'});
  })(),
  // Some controllers flag whatever is switched on. The real alarms are to be left when those are taken away, and nothing else.
  vanligflagg: (() => {
    const F = ['in-alarm'], p = (name, value, type = 'binary-output', status = F) => ({name, value, type, status, description: '', objid: `${type},${name}`}), N = nabeTolk;
    const paa = [1, 2, 3, 4].map((i) => p(`s3604${i}.VB.JP_DO`, 'active')), en = [p('s36041.VB.JP_DO', 'active'), ...[2, 3, 4, 5].map((i) => p(`s3604${i}.VB.JP_DO`, 'active', 'binary-output', []))];
    const bok = N.flaggBok([{ip: 'a', gruppe: 'x', pkt: paa}, {ip: 'b', gruppe: 'x', pkt: []}, {ip: 'c', gruppe: 'y', pkt: en}]);
    const start = p('s36046.JV400_500.JV_TvStart', 'active'), drift = p('s36046.JV400_500.JV_TvDrift', 'inactive', 'binary-input', []); let bevis = false; N.settPar(start, drift, () => bevis);
    const staar = !N.vanligFlagg(start, true) && N.alarmNavn(start) === 'JV400 told to run, and stands' && N.stilleRegel(start, true).length === 4; bevis = true; const gaar = N.vanligFlagg(start, true) && N.stilleRegel(start, true).length === 1;
    return bok.has('a') && bok.has('b') && !bok.has('c') && N.vanligFlagg(paa[0], true) && !N.vanligFlagg(paa[0], false) && staar && gaar
      && N.vanligFlagg(p('pLys.r02_11.LysAktiv', 'active', 'binary-value'), false) && N.vanligFlagg(p('s36041.SYSTEM.Nattkjol', 'inactive', 'binary-value'), false)
      && !N.vanligFlagg(p('s36041.RY400', 'active', 'binary-input'), true) && !N.vanligFlagg(p('s36041.JV400_500.JV_AvFeil', 'active', 'binary-input'), true) && !N.vanligFlagg(p('s31041.Lensepumpe.Start', 'active'), true)
      && N.vanligFlagg(p('sBrann.Sentral.Reset', 'inactive', 'binary-value'), true) && !N.vanligFlagg(p('sBrann.Sentral.DamperOpen', 'inactive', 'binary-value'), true) && !N.vanligFlagg({name: 's36041.RT400', value: 60, type: 'analog-input', status: F, description: ''}, true)
      && N.stilleRegel(p('s36041.RY400', 'active', 'binary-input'), true) === null;
  })(),
  flaggtelling: (() => {
    const foer = [S.devices, S.cache], F = ['in-alarm'], l = [1, 2, 3].map((i) => ({name: `s3604${i}.VB.JP_DO`, value: 'active', type: 'binary-output', status: F, description: '', objid: `binary-output,${i}`}));
    l.push({name: 's36041.JV400_500.JV_AvFeil', value: 'active', type: 'binary-input', status: F, description: '', objid: 'binary-input,1'});
    try { S.devices = [{address: '10.0.9.1', object_name: 'US41', vendor_name: 'X', device_instance: 1, protocol: 'bacnet'}]; S.cache = {}; cachePoints('10.0.9.1', l);
      const r = bygForslag({devices: S.devices, cache: S.cache, flagget: nabeFlagg.vanlige()}).liste, f = r.find((q) => q.id === 'flagget'), al = r.find((q) => q.id === 'alarm');
      return flagCounts(l)['in-alarm'] === 1 && l.filter((p) => hasFlag(p, 'in-alarm')).length === 1 && nabeFlagg.vanlige()[0].l.length === 3 && JSON.stringify(l[0]).indexOf('10.0.9.1') < 0 && !!f && f.tittel.startsWith('3 ordinary') && !!al && al.tittel.startsWith('1 point');
    } finally { [S.devices, S.cache] = foer; }
  })(),
  // What a number means, by what the sensors with that number read all over the plant on a cold day.
  numrene: (() => {
    const e = (t, i, g, a, k, v) => ({l: [['400', t], ['401', i], ['402', g], ['500', a], ['501', k], ['505', v]], ord: [], ute: null}), N = nabeSkjema.numreneAv;
    const m = N([e(20.4, -3.2, 9.1, 21.2, 5.1, 24), e(19.8, -4, 11.3, 20.7, 4.2, 38.2), e(21.2, -2.9, 12.8, 21.9, 6.3, 45)]), s = (n) => (m.get(n) || [])[0];
    const varm = N([e(18, 21, 20.5, 22, 21.4, 22.5)]), stille = N([{l: [['501', 7.7], ['502', 20.6], ['511', 24.8]], ord: [], ute: 1}]);
    return s('400') === 'tilluft' && s('401') === 'inntak' && s('402') === 'etter' && s('500') === 'avtrekk' && s('501') === 'avkast' && s('505') === 'vann' && !varm.size && !stille.has('511') && stille.get('501')[0] === 'avkast'
      && N([{l: [['40', 19]], ord: [['40', 'inntak']], ute: null}]).get('40')[0] === 'inntak';
  })(),
  // A main and a circuit that are called by name, and a pump that says itself that it runs while the contact says it does not.
  kursmednavn: (() => {
    const p = (name, value, type = 'analog-input', units = 'degrees-celsius') => ({name, value, type, units, description: '', objid: `${type},${name}`, status: []});
    const s = nabeSkjema.byggSystemer([p('s32041.RT400', 58), p('s32041.RT500', 41), p('s32041.Hovedstokk.SB_AO', 61, 'analog-output', 'percent'), p('s32041.JP401.Data.Start', 'active', 'binary-output'), p('s32041.JP401.Data.Drift', 'inactive', 'binary-input'), p('s32041.JP401.HZ', 48, 'analog-value', ''),
      p('s32042.RT401', 47), p('s32042.RT501', 36), p('s32042.RAD_SYD.SB_AO', 74, 'analog-output', 'percent'), p('s32042.JP401.Data.Start', 'active', 'binary-output'), p('s32042.JP401.Data.Drift', 'inactive', 'binary-input'), p('s32043.LB101.Auto', 3, 'multi-state-value', ''), p('s32043.LB102.Auto', 3, 'multi-state-value', '')], 'x').filter((q) => q.type === 'varme');
    const r = nabeSkjema.tegnKurser(s, 'varme'), t = JSON.stringify(r), d = document.createElement('div'); d.innerHTML = r.svg || r.html || ''; const tekst = d.textContent || t;
    return r.antall === 1 && /Hovedstokk/.test(tekst) && /Rad syd/.test(tekst) && (tekst.match(/told to run/g) || []).length === 1 && !/320\.43/.test(tekst) || `${r.antall} ${tekst.slice(0, 300)}`;
  })(),
  // A folder can be called JV400, and it is no fan.
  mapper: nabeSkjema.byggSystemer(['JV400', 'JV500', 'JP400'].map((name, i) => ({name, type: 'structured-view', objid: `structured-view,${i}`, description: '', value: null, status: []})), 'x').every((s) => !s.komp.length),
  // A window contact is only believed where its two states are called something, and the heat under an open window is told of.
  vinduet: (() => {
    const p = (name, value, st) => ({name, value, type: 'binary-input', description: '', objid: `binary-input,${name}`, status: [], ...(st ? {state_text: st} : {})}), LA = ['Closed', 'Open'], v = (q) => ({name: 's36042.Kantine.Varm', value: 60, type: 'analog-output', description: '', objid: `analog-output,${q}`, status: []});
    const rom = (l) => { const s = nabeSkjema.byggSystemer(l, 'x').find((q) => q.romData.size); return [...s.romData.values()][0]; };
    const V = nabeTolk.romVindu, D = [{address: '10.0.9.2', object_name: 'US42'}], F = nabeForslagsregler.vinduVarme, apen = [p('s36042.Kantine.Vindu', 'active', LA), v(1)];
    return V(rom(apen)) === true && V(rom([p('s36042.Kantine.Vindu', 'inactive', LA)])) === false && V(rom([p('s36042.Kantine.Vindu', 'active')])) === null && V(rom([v(2)])) === null
      && F(D, {'10.0.9.2': apen})[0].l[0].rom === 'Kantine' && !F(D, {'10.0.9.2': [p('s36042.Kantine.Vindu', 'inactive', LA), v(3)]}).length && nabeTolk.tolkPunkt({name: 'x', type: 'binary-value', description: 'Tidsvindu start', value: 'active'}).art !== 'vindu';
  })(),
  /* The same controller is sent to a thousand buildings with the same names. One of each kind, by the names its maker has written, with a setting or
     two beside them that look like a part of the plant and are none. */
  fabrikkliste: (() => {
    const p = ([name, value, unit_symbol = '', type = 'analog-input'], i) => ({name, value, unit_symbol, units: '', type, description: '', objid: `${type},${i}`, status: []}), D = 'binary-input', C = '°C';
    const deler = (l) => { const s = nabeSkjema.byggSystemer(l.map(p), 'x'); return s.filter((q) => q.komp.length).map((q) => `${q.type} ${q.komp.map((k) => [k.art, k.sted || k.hvor].join(':')).sort().join(' ')}`).join(' | '); };
    const VENT = 'temp:avtrekk temp:tilluft temp:ute vifte:avtrekk vifte:tilluft', T3 = (a, b, c) => [[a, -4.2, C], [b, 19.4, C], [c, 21.8, C]];
    const L = {
      corrigo3: [[...T3('OutDoorTemp(0)', 'SupplyAirTemp', 'ExtractAirTemp'), ['SAF', 6.2], ['EAF', 5.8], ['SAFPID_Output', 62, '%'], ['EAFPID_Output', 58, '%'], ['ExchCV1', 10], ['HeatCV1(0)', 2.9], ['SAFFullspeedPressure', 200, 'Pa'], ['EAFHalfspeedPressure', 100, 'Pa'], ['HeatCoilAutoMode', 3]], `gjenvinner:gjenvinner ${VENT} ventil:varmebatteri`],
      corrigo: [[...T3('AI_OutDoorTemp', 'AI_SupplyAirTemp', 'AI_ExtractAirTemp'), ['AO_SAF', 62, '%'], ['AO_EAF', 58, '%'], ['AO_SeqY1', 22, '%'], ['AO_SeqY2', 100, '%'], ['AO_SeqY3', 0, '%'], ['SAFLowSpeedPressure', 100, 'Pa']], `gjenvinner:gjenvinner ${VENT} varmebatteri:varmebatteri`],
      gold: [[...T3('Outdoor temperature', 'SA temperature', 'EA temperature RX'), ['SA fan level', 62, '%'], ['EA fan level', 58, '%'], ['RHX operation level', 80, '%'], ['Reheat output level', 12, '%'], ['Cool output level', 0, '%'], ['Room temperature 1', 0, C], ['SA AHU filter pressure level', 74, 'Pa'], ['EA AHU filter pressure level', 61, 'Pa'], ['SA AHU filter pressure alarm limit', 150, 'Pa']],
        `filter:avtrekk filter:inntak gjenvinner:gjenvinner ${VENT} varmebatteri:varmebatteri`],
      komfovent: [[...T3('Outdoor air temperature', 'Supply air temperature', 'Extract air temperature'), ['Supply fan level', 62, '%'], ['Exhaust fan level', 58, '%'], ['Heat exchanger level', 100, '%'], ['DX level', 0, '%'], ['AQC setpoint 1', 800], ['OVR mode', 0], ['SNC start', 0]], `gjenvinner:gjenvinner ${VENT}`],
      oj: [[...T3('OutDoorTemp', 'SupTemp', 'ExtTemp'), ['SupMotorSet', 62, '%'], ['ExtMotorSet', 58, '%'], ['HeatEXCPower', 100, '%'], ['CoolPower', 0, '%'], ['SWTC_WintX1', -15, C], ['SWTC_WintX2', 0, C], ['BattEXC_Temp', 0, C], ['Alr_Released00', 0]], `gjenvinner:gjenvinner ${VENT}`],
      climatix: [[...T3('OutTmp', 'SupplyTmp', 'ExtractTmp'), ['SplyFanVarPos', 62, '%'], ['ExhFanVarPos', 58, '%'], ['HrecPos', 100, '%'], ['CoolingPos', 0, '%'], ['SplyFanSpvHigh', 80], ['ExhFanSpvHigh', 80], ['SuCmpTmpMax', 3, C]], `gjenvinner:gjenvinner ${VENT}`],
      flexit: [[...T3('OutdoorAirTemp', 'SupplyAirTemp', 'ExtractAirTemp'), ['RegulationFanSpeed', 2], ['SupplyAirSpeed2', 55, '%'], ['ExtractAirSpeed2', 55, '%'], ['HeatExchanger', 100, '%'], ['Cooling', 0, '%'], ['ReplaceFilterAlarm', 'inactive', '', D]], `filter:inntak gjenvinner:gjenvinner ${VENT}`],
      nordic: [[...T3("R(1)'TOa", "R(1)'TSu", "R(1)'TEx"), ["R(1)'FanSuSpd", 62, '%'], ["R(1)'FanEhSpd", 58, '%'], ["R(1)'RotHExgSpd", 100, '%'], ["R(1)'HVAC'Hcl'HclElPwr", 0, 'kW']], `gjenvinner:gjenvinner ${VENT}`],
      save: [[...T3('REG_SENSOR_OAT', 'REG_SENSOR_SAT', 'REG_SENSOR_PDM_EAT_VALUE'), ['REG_OUTPUT_SAF', 62, '%'], ['REG_OUTPUT_EAF', 58, '%'], ['REG_OUTPUT_Y2_ANALOG', 100, '%'], ['REG_OUTPUT_Y3_ANALOG', 0, '%'], ['REG_TC_SP', 20, C]], `gjenvinner:gjenvinner ${VENT}`],
      global: [[...T3('T° out', 'T° supply', 'T° extract/room'), ['T° antifrost external hydraulic postcooler', 999, C], ['Actual Supply Flow', 420, 'l/s'], ['Actual Exhaust Flow', 405, 'l/s'], ['Bypass Status', 0], ['OUT EXT HYDRAULIC POSTHEAT', 0]], `gjenvinner:gjenvinner mengde:avtrekk mengde:tilluft ${VENT}`],
    };
    const feil = Object.entries(L).map(([k, [l, vent]]) => [k, deler(l), `ventilasjon ${vent.split(' ').sort().join(' ')}`]).filter(([, a, b]) => a !== b);
    // The heat pump is the machine it is, and what makes no air is not an air handler with nothing in it.
    const vp = nabeSkjema.byggSystemer([['GENUNIT_CTRL_PNT', 42, C], ['TEMP_LWT', 42.1, C], ['TEMP_EWT', 37.4, C], ['PUMPSTAT_CL_PUMP_1', 'active', '', D], ['GENUNIT_CAP_T', 40, '%'], ['LOADFACT_x', 1], ['PUMPSTAT_y', 1]].map(p), 'x').filter((s) => s.komp.length);
    const kurs = nabeSkjema.tegnKurser(vp, 'varme'), tekst = kurs.svg || kurs.html || '';
    return !feil.length && vp.length === 1 && vp[0].type === 'varme' && vp[0].maskin === true && /Heat pump/.test(tekst) && !deler([['SplyTmpAlarm limit', 3], ['Air pressure setpoint', 20], ['CO2 limit', 800]]).includes('vifte') || JSON.stringify([feil, vp.map((s) => s.type), tekst.length]).slice(0, 900);
  })(),
  // 0 to 10 V where the unit says nothing of what it counts in, 0 degrees on a cold day and 0 from an input with nothing on it, and a valve that is wired though it rests.
  fabrikktall: (() => {
    const p = ([name, value, unit_symbol = '', type = 'analog-value', mer], i) => ({name, value, unit_symbol, units: '', type, description: '', objid: `${type},${i}`, status: [], ...mer}), C = '°C', komp = (l) => nabeSkjema.byggSystemer(l, 'x')[0].komp;
    const gen = [['SupplyAirTemp', 19.4, C], ['ExtractAirTemp', 21.8, C], ['SAFPID_Output', 62, '%'], ['EAFPID_Output', 58, '%'], ['ExchCV1', 10], ['HeatCV1(0)', 2.9], ['CoolCV1', 0], ['SAFFullspeedPressure', 200, 'Pa'], ['EAFFullspeedPressure', 200, 'Pa']];
    const a = [...gen, ['OutDoorTemp(0)', 0, C], ['ExhaustAirTemp', 0, C], ['EfficiencyTemp', 0, C], ['RoomTemp', 0, C]].map(p), ka = komp(a), h = a.find((q) => q.name === 'HeatCV1(0)');
    const b = [...gen, ['OutDoorTemp(0)', 15, C], ['ExhaustAirTemp', 0, C], ['Ao1', 1], ['Ao2', 2], ['Do3', 5]].map((q, i) => p([q[0], q[1], q[2] || '%', 'analog-input', {modbus: {function: 'input', address: i}}], i)), kb = komp(b);
    const sted = (l) => l.filter((k) => k.art === 'temp').map((k) => k.sted).sort().join(), har = (l, art, hvor) => l.some((k) => k.art === art && k.hvor === hvor);
    return h.unit_symbol === 'V' && nabeTolk.andel(h) === 29 && nabeTolk.andel({value: 62, unit_symbol: '%'}) === 62 && sted(ka) === 'avkast,avtrekk,ettergjenvinner,tilluft,ute' && sted(kb) === 'avtrekk,tilluft,ute'
      && har(ka, 'ventil', 'kjolebatteri') && !har(kb, 'ventil', 'kjolebatteri') && har(kb, 'ventil', 'varmebatteri') || JSON.stringify([h.unit_symbol, nabeTolk.andel(h), sted(ka), sted(kb), ka.map((k) => k.art + ':' + k.hvor), kb.map((k) => k.art + ':' + k.hvor)]);
  })(),
  // One dirty filter on a Corrigo sets its own alarm, the B alarm and the common alarm. It is one alarm, and it is called what it is.
  fabrikkalarm: (() => {
    const b = (l) => { const u = [['SAFFullspeedPressure', 200], ['EAFFullspeedPressure', 200], ['HeatCoilAutoMode', 3], ...l].map(([name, value, mer], i) => ({name, value, type: typeof value === 'number' ? 'analog-value' : 'binary-value', description: '', units: '', unit_symbol: '', objid: `x,${i}`, status: [], ...mer})); nabeTolk.fabrikkAv(u); return u.filter((p) => hasFlag(p, 'in-alarm')).map((p) => nabeTolk.alarmNavn(p)).join('|'); };
    const S = [['SumAlarm', 'active'], ['SumAlarmA', 'inactive'], ['SumAlarmB', 'active']], sagt = {sagt: ['Filtervakt tilluft', 'Supply filter guard']};
    const kode = {type: 'multi-state-input', alarmkode: true, state_text: ['1B', 'Too little extract air (2B)'], name: 'Active alarm 1', objid: 'y,1', status: []}, tall = {type: 'analog-input', name: 'Present tripped alarm', description: 'Active alarm, number', value: 398, units: 'no-units', objid: 'y,2', status: []};
    return b([['TimeForService', 'active', {description: 'Time For Service, extra', sagt: ['Tid for service, alarm', 'Time for service, alarm']}]]) === 'Time for service' && b([...S, ['FilterGuard', 'active', sagt]]) === 'Supply filter guard' && b([...S, ['TimeForService', 'active', {status: ['in-alarm'], sagt: ['Tid for service', 'Time for service']}]]) === 'Time for service' && /^SumAlarmB$|B alarm/.test(b(S)) && b([...S.slice(0, 2), ['VVXFault', 1024]]) === 'SumAlarm'
      && nabeTolk.staarIAlarm({...kode, value: 2}) && !nabeTolk.staarIAlarm({...kode, value: 0}) && nabeTolk.alarmNavn({...kode, value: 2}) === 'Too little extract air (2B)' && verdiOrd({...kode, value: 0}) !== '' && nabeTolk.alarmNavn(tall) === 'Active alarm, number 398' || JSON.stringify([b([...S, ['FilterGuard', 'active', sagt]]), b(S), b([...S.slice(0, 2), ['VVXFault', 1024]]), nabeTolk.alarmNavn(tall)]);
  })(),
  // A Climatix whose maker has given the points names of his own is drawn by what the program calls them. Its alarm classes are 1 when all is well and
  // 2 in alarm, and step back for the alarm that says what it is.
  fabrikknavn: (() => {
    const p = ([name, fnavn, value, type = 'analog-input', unit_symbol = ''], i) => ({name, ...(fnavn ? {fnavn} : {}), value, unit_symbol, units: '', type, description: '', objid: `${type},${i}`, status: []}), C = '°C';
    const grunn = [['T1', 'OutTmp', -4, , C], ['T2', 'SupplyTmp', 19.4, , C], ['Tur avtrekk', 'ExtractTmp', 21.8, , C], ['Vifte inn', 'SplyFanVarPos', 62, 'analog-output', '%'], ['Vifte ut', 'ExhFanVarPos', 58, 'analog-output', '%'], ['Trykk F1', 'SplyFilAlm', 74, , 'Pa'],
      ['Rotor', 'HrecPos', 100, 'analog-output', '%'], ['K1', 'ActCascSpvHtg', 19.5, 'analog-value', C], ['K2', 'SplyFanSpvSt1Spv', 40, 'analog-value'], ['K3', 'ExhFanSpvSt1Spv', 40, 'analog-value'], ['Klasse B', 'AlmCl2', 2, 'multi-state-value'], ['Klasse A', 'AlmCl1', 1, 'multi-state-value']];
    const a = grunn.map(p), k = nabeSkjema.byggSystemer(a, 'x')[0].komp, har = (art, sted, r) => k.some((x) => x.art === art && x.sted === sted && x.pkt[r]);
    const b = [...grunn, ['Filter 1', 'SplyFilterAlm', 'active', 'binary-input']].map(p); nabeTolk.fabrikkAv(b); const al = (l) => l.filter((q) => hasFlag(q, 'in-alarm')).map((q) => q.name).join('|');
    return har('temp', 'ute', 'pv') && har('temp', 'tilluft', 'sp') && har('vifte', 'tilluft', 'paadrag') && har('filter', 'inntak', 'pv') && k.some((x) => x.art === 'gjenvinner') && al(a) === 'Klasse B' && al(b) === 'Filter 1' && nabeTolk.alarmVed(a.find((q) => q.name === 'Klasse B')) === '>1'
      || JSON.stringify([al(a), al(b), k.map((x) => x.art + ':' + x.sted + ':' + Object.keys(x.pkt).join('+'))]);
  })(),
  // A register counts its states from nought, and nought has a name as well. A unit without a wheel shows its regulator, and one with a wheel the wheel.
  fabrikkmodus: (() => {
    const m = {type: 'multi-state-input', name: 'Operation mode 1', objid: 'm,1', status: [], tekst0: 'stopped on the panel', state_text: ['stopped from outside', '', 'high speed']}, v = (value) => nabeTolk.verdi({...m, value});
    const p = ([name, value, unit_symbol = '%'], i) => ({name, value, unit_symbol, units: '', type: 'analog-input', description: '', objid: `analog-input,${i}`, status: [], modbus: {function: 'input', address: i}}), felles = [['SA AHU filter pressure level', 74, 'Pa'], ['EA AHU filter pressure level', 61, 'Pa'], ['SA AHU filter pressure alarm limit', 200, 'Pa'], ['SA Fan level', 62], ['EA Fan level', 58], ['SA temperature', 19, '°C'], ['EA temperature', 22, '°C'], ['Outdoor temperature', -4, '°C']];
    const g = (l) => { const k = nabeSkjema.byggSystemer([...felles, ...l].map(p), 'x')[0].komp.find((x) => x.art === 'gjenvinner'); return k && k.pkt.paadrag ? k.pkt.paadrag.value : null; }, R = (x) => ['RHX operation level', x], N = (x) => ['Heat exchanger regulator level', x];
    const al = ['Alarm 41', 'Alarm 27:8', 'LowEfficiency'].map((name, i) => ({name, _fab: i < 2 ? 'gold' : 'corrigo3', description: 'The supply air is below its setpoint', type: 'binary-input', value: 'active', objid: 'a,' + i, status: []}));
    return v(0) === 'stopped on the panel' && v(1) === 'stopped from outside' && v(2) === '2' && v(3) === 'high speed' && v(9) === '9' && !nabeTolk.erAlarmpunkt({...m, value: 3})
      && g([R(0), N(64)]) === 64 && g([N(64), R(0)]) === 64 && g([R(80), N(64)]) === 80 && g([N(64), R(80)]) === 80 && g([N(0), R(0)]) === 0 && al.every((q) => nabeTolk.alarmstand(q) === true) || JSON.stringify([[0, 1, 2, 3, 9].map(v), g([R(0), N(64)]), g([N(64), R(0)]), g([R(80), N(64)]), g([N(64), R(80)]), g([N(0), R(0)]), al.map((q) => nabeTolk.alarmstand(q))]);
  })(),
  // An energy valve is a valve and a meter in one. What it counts in is a number from a list, which side is warm is told by the heat, and one that has
  // counted both ways has two counters.
  energiventil: (() => {
    const lag = (o) => Object.entries({UnitSelFlow: 5, UnitSelPower: 2, UnitSelEnergy: 6, UnitSelVolume: 1, UnitSelTemperature: 1, SummaryStatus: 1, RelPos: 100, SpAbsFlow_UnitSel: 1500, AbsFlow_UnitSel: 45, T1_UnitSel: 53, T2_UnitSel: 14, HeatingPower_UnitSel: 2.1, CoolingPower_UnitSel: 0, HeatingEnergy_UnitSel: 5000, CoolingEnergy_UnitSel: 12, Volume_UnitSel: 900, ...o})
      .map(([name, value], i) => ({name, value, type: /^UnitSel|Status/.test(name) ? 'multi-state-value' : 'analog-value', description: '', units: '', unit_symbol: '', objid: `x,${i}`, status: []}));
    const d = {address: 'ev', object_name: 'EV', protocol: 'bacnet'}, for_ = S.cache.ev, les = (o) => { S.cache.ev = lag(o); const l = nabeMaaler.avEnhet(d); return [l, l.map((m) => nabeMaaler.lesAv(m))]; };
    const [a, oa] = les({}), [b, ob] = les({UnitSelFlow: 3, AbsFlow_UnitSel: .5, CoolingPower_UnitSel: 9, HeatingPower_UnitSel: 0, CoolingEnergy_UnitSel: 4000, T1_UnitSel: 14, T2_UnitSel: 9, RelPos: 40}), [c] = les({SummaryStatus: 3}), q = S.cache.ev.find((p) => p.name === 'SummaryStatus');
    const st = [nabeTolk.alarmstand(q), nabeTolk.alarmstand({...q, value: 2}), nabeTolk.alarmVed(q)].join(); if (for_) S.cache.ev = for_; else delete S.cache.ev;
    return a.length === 1 && a[0].slag === 'varme' && Math.abs(oa[0].flow - .045) < 1e-9 && oa[0].tur === 53 && oa[0].retur === 14 && oa[0].energi === 5000 && /3 %/.test(a[0].merknad) && b.map((m) => m.slag).join() === 'kjol,varme' && Math.abs(ob[0].flow - 1.8) < 1e-9 && ob[0].tur === 9 && ob[1].energi === 5000 && !b[0].merknad
      && /fault/.test(c[0].merknad) && st === 'true,false,>2' || JSON.stringify([a.map((m) => [m.slag, m.merknad]), oa, b.map((m) => [m.slag, m.merknad]), ob, st]);
  })(),
  // A unit that answers on both BACnet and Modbus is one unit. The maker has to fit: a PLC on the same address is something else.
  tvilling: (() => {
    const M = nabeMbHjelp, a = 'mb:10.0.9.9:502/1', d = {address: a, protocol: 'modbus', ip: '10.0.9.9', unit: 1, object_name: '10.0.9.9', vendor_name: '', model_name: ''}, b = {address: '10.0.9.9', vendor_name: 'AB Regin', object_name: 'x'}, foer = S.devices;
    try { S.devices = [d]; M.lest(a, {map: 'fabrikk_corrigo3', lev: 'Regin', modell: 'Corrigo E'}); const alene = erTvilling(d); S.devices = [d, b]; const to = erTvilling(d), les = skalForhaandsleses(d); b.vendor_name = 'Beckhoff Automation';
      return !alene && to && !les && !erTvilling(d) && !erTvilling(b) && d.object_name === 'Regin Corrigo E' || JSON.stringify([alene, to, les, d]); } finally { S.devices = foer; }
  })(),
  /* The buildings of the state are tagged by a manual of their own: building, system with four figures, number, side, part. It is the same plant, and
     is read and drawn as the same. */
  statensmerking: (() => {
    const t = (n, b) => { const x = nabeTolk.tolkNavn(n, b); return [x.sys, x.kode, x.rom].join('/'); }, p = (name, value, unit_symbol = '', type = 'analog-input', description = '') => ({name, value, unit_symbol, units: '', type, description, objid: `${type},${name}`, status: []});
    const F = '100501_3601_004_', s = nabeSkjema.byggSystemer([p(F + '04_RTA04_AV', 19.4, '°C'), p(F + '05_RTA05_AV', 21.8, '°C'), p(F + '04_LRA04_AO', 62, '%', 'analog-output'), p(F + '05_LRA05_AO', 58, '%', 'analog-output'), p(F + '05_LRA04_AO', 100, '%', 'analog-output'), p(F + '01_KAA01_DO', 'active', '', 'binary-output')], 'x').find((q) => q.type === 'ventilasjon');
    const arter = s ? s.komp.map((k) => k.art).sort().join() : '';
    return t('100501_3601_004_04_RTA04_AV') === '360.004/RT404/' && t('100501_5640_001_01_RTC01_PV_R1108').endsWith('/1108') && nabeTolk.statens('100501_3103_005_04_RTA01_PV') === '3103.005' && nabeTolk.statens('360.001-RT401') === ''
      && !!s && s.id.startsWith('360.004') && (arter.match(/vifte/g) || []).length === 2 && /gjenvinner/.test(arter) || JSON.stringify([t('100501_3601_004_04_RTA04_AV'), t('100501_5640_001_01_RTC01_PV_R1108'), arter]);
  })(),
  // Two houses on one controller can each have a room 201 and a system 001. They are not the same one.
  tohus: (() => {
    const p = (name, value, unit_symbol = '°C') => ({name, value, unit_symbol, units: unit_symbol === '°C' ? 'degrees-celsius' : '', type: 'analog-input', description: '', objid: `analog-input,${name}`, status: []});
    const s = nabeSkjema.byggSystemer(['100501', '100502'].flatMap((b, i) => [p(`${b}_3601_001_04_RTA04_AV`, 19 + i), p(`${b}_3601_001_05_RTA05_AV`, 21 + i), p(`${b}_3601_001_04_LRA04_AO`, 60 + i, '%')]), 'x').filter((q) => q.id.startsWith('360.001'));
    return s.length === 2 && s[0].hus !== s[1].hus && s.every((q) => q.komp.length === 3) || JSON.stringify(s.map((q) => [q.id, q.hus, q.komp.length]));
  })(),
  // A point the plant has not described is told of by its tag, and is found by those words. What the plant has written itself is never talked over.
  sagtavtaggen: (() => {
    const p = (name, value, unit_symbol, type = 'analog-input', description = '') => ({name, value, unit_symbol, units: unit_symbol === '°C' ? 'degrees-celsius' : '', type, description, objid: `${type},${name}`, status: []});
    const t = p('360.004-RT501_PV', 21, '°C'), v = p('360.004-JV401_D', 'active', '', 'binary-input'), e = p('360.004-RT501_PV', 21, '°C', 'analog-input', 'My own words'), o = p('Verdi 17', 3, '');
    return /extract/i.test(sagtOm(t)) && /temperature/i.test(sagtOm(t)) && /fan/i.test(sagtOm(v)) && sagtOm(e) === '' && sagtOm(o) === '' && punktHar('avtrekkstemperatur', t) && punktHar('temperature', t) && punktHar('vifter', v) && !punktHar('pumpe', v) || JSON.stringify([sagtOm(t), sagtOm(v), sagtOm(e), sagtOm(o)]);
  })(),
  // LR400 beside JV400 is the drive of that fan. The wheel is the one with an output.
  omformerenshjem: (() => {
    const p = (name, value, unit_symbol = '', type = 'analog-output') => ({name, value, unit_symbol, units: '', type, description: '', objid: `${type},${name}`, status: []}), I = 'binary-input';
    const s = nabeSkjema.byggSystemer([p('s36041.JV400.JV_AU', 80, '%'), p('s36041.JV500.JV_AU', 78, '%'), p('s36041.LR400_D', 'inactive', '', I), p('s36041.LR500_D', 'active', '', I), p('s36041.VGV.LX_AO', 100, '%'), p('s36041.RT400', 20, '°C', 'analog-input'), p('s36042.JV401.JV_AU', 60, '%'), p('s36042.LR412.LX_AO', 40, '%')], 'x');
    const a = s.find((q) => q.id.includes('360.41') || q.id.includes('360.041')), b = s.find((q) => q !== a);
    return !!a && !!b && a.komp.filter((k) => k.art === 'gjenvinner').length === 1 && !a.komp.some((k) => /^LR/.test(k.kode)) && a.komp.find((k) => k.kode === 'JV400').pkt.annet.some((q) => q.name.includes('LR400')) && b.komp.filter((k) => k.art === 'gjenvinner').length === 1 && b.komp.length === 2 || JSON.stringify(s.map((q) => [q.id, q.komp.map((k) => k.kode + ':' + k.art)]));
  })(),
  // The help comes up with the keyboard in it, and lets go of it again.
  hjelpfokus: (() => { const h = $('helpPop'), var_ = h.hidden; $('helpBtn').click(); const inne = h.contains(document.activeElement); h.hidden = true; if (!var_) h.hidden = false; $('helpBtn').blur(); return inne; })(),
'''


class Nettleser:
    """A headless Chrome or Edge, told what to do through its own debugging port. FileNotFoundError when neither is installed."""

    def __init__(self, port: int):
        import base64
        import shutil
        import socket
        import tempfile
        exe = next((k for k in (shutil.which("chrome"), shutil.which("msedge"), r"C:\Program Files\Google\Chrome\Application\chrome.exe",
                                r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe") if k and Path(k).is_file()), None)
        if not exe:
            raise FileNotFoundError("Chrome/Edge")
        self.p = subprocess.Popen([exe, "--headless=new", f"--remote-debugging-port={port}", f"--user-data-dir={tempfile.mkdtemp(prefix='nabe-royk-')}",
                                   "--no-first-run", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.rest, self.nr = b"", 1000
        try:
            ws = None
            for _ in range(60):
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{port}/json", timeout=1) as r:
                        ws = next(t for t in json.load(r) if t["type"] == "page")["webSocketDebuggerUrl"]
                    break
                except Exception:
                    time.sleep(0.25)
            self.s = socket.create_connection(("127.0.0.1", port), timeout=10)
            nokkel = base64.b64encode(os.urandom(16)).decode()
            self.s.send((f"GET {ws.split(str(port), 1)[1]} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\n"
                         f"Connection: Upgrade\r\nSec-WebSocket-Key: {nokkel}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
            buf = b""
            while b"\r\n\r\n" not in buf:
                buf += self.s.recv(4096)
            self.rest = buf.split(b"\r\n\r\n", 1)[1]
            self.send({"id": 1, "method": "Runtime.enable"})
        except Exception:
            self.p.kill()
            raise

    def _les(self, n):
        while len(self.rest) < n:
            self.rest += self.s.recv(1 << 20)
        d, self.rest = self.rest[:n], self.rest[n:]
        return d

    def send(self, obj):
        import struct
        data = json.dumps(obj).encode()
        n = len(data)
        hode = bytes([0x81]) + (bytes([0x80 | n]) if n < 126 else bytes([0x80 | 126]) + struct.pack(">H", n) if n < 65536 else bytes([0x80 | 127]) + struct.pack(">Q", n))
        maske = os.urandom(4)
        self.s.send(hode + maske + bytes(b ^ maske[i % 4] for i, b in enumerate(data)))

    def motta(self):
        import struct
        _, b2 = self._les(2)
        n = b2 & 0x7f
        if n == 126:
            n = struct.unpack(">H", self._les(2))[0]
        elif n == 127:
            n = struct.unpack(">Q", self._les(8))[0]
        return json.loads(self._les(n))

    def gaa(self, url, sek):
        """Opens a page and listens for `sek` seconds. Returns the errors its scripts threw meanwhile."""
        import socket
        feil = []
        self.send({"id": 2, "method": "Page.navigate", "params": {"url": url}})
        slutt = time.time() + sek
        self.s.settimeout(0.5)
        while time.time() < slutt:
            try:
                m = self.motta()
            except socket.timeout:
                continue
            if m.get("method") == "Runtime.exceptionThrown":
                d = m["params"]["exceptionDetails"]
                feil.append((d.get("exception") or {}).get("description", d.get("text", "?")).splitlines()[0][:160])
        self.s.settimeout(30)
        return feil

    def regn(self, uttrykk):
        """What an expression comes to, waited for when it is a promise. (value, what it threw)"""
        self.nr += 1
        self.send({"id": self.nr, "method": "Runtime.evaluate", "params": {"returnByValue": True, "awaitPromise": True, "expression": uttrykk}})
        while True:
            m = self.motta()
            if m.get("id") == self.nr:
                d = m.get("result", {}).get("exceptionDetails")
                return m.get("result", {}).get("result", {}).get("value"), str((d.get("exception") or {}).get("description") or d.get("text"))[:900] if d else ""

    def lukk(self):
        self.p.kill()


def royktest():
    """
    Opens NABE in a headless Chrome or Edge and listens for JavaScript errors
    while it starts. A file that parses can still stop at start-up - a value
    used a line too early takes every script after it down - and only a real
    browser shows that. Skipped when neither browser is installed.
    """
    try:
        n = Nettleser(9339)
    except FileNotFoundError:
        print("  --   ingen Chrome/Edge, røyktesten hoppes over", flush=True)
        return
    feil, sjekker, kastet = [], {}, ""
    try:
        feil += n.gaa(BASE + "/", 6)
        send, motta = n.send, n.motta
        uttrykk = lambda i: ({"id": i, "method": "Runtime.evaluate", "params": {"returnByValue": True, "expression":
              "({skann: typeof runScan === 'function' && !!document.querySelector('.skann-ny'),"
              " nabo: !!document.getElementById('naboHus'), meny: typeof closeMenus === 'function',"
              " flat: typeof flatVerdi === 'function' && !!document.getElementById('flatBtn') && (() => {"
              "  const a = {type:'analog-input', value:21, units:'degrees-celsius', _flatSett:1, _flatEndret:1, _flatSist:36e5-1000};"
              "  return flatVerdi(a, 36e5, 18e5) && !flatVerdi({...a, _flatEndret:3e6}, 36e5, 18e5)"
              "    && !flatVerdi({...a, value:0, units:'pascals'}, 36e5, 18e5) && !flatVerdi({...a, _flatCov:true}, 36e5, 18e5)"
              "    && !flatVerdi({...a, type:'analog-value'}, 36e5, 18e5); })(),"
              " sommer: typeof sommertidAvvik === 'function' && sommertidAvvik(3600) === 1 && sommertidAvvik(-3590) === -1"
              "   && sommertidAvvik(3000) === 0 && sommertidAvvik(7200) === 0 && sommertidAvvik(0) === 0"
              "   && /sommertid|summer/.test(klokkeTekst(3600)) && !/sommertid|summer/.test(klokkeTekst(1800)),"
              " utc: typeof utcAvvik === 'function' && (() => { const o = new Date().getTimezoneOffset() * 60;"
              "  return o === 0 ? !utcAvvik(0) : (utcAvvik(o) && /UTC/.test(klokkeTekst(o)) && !utcAvvik(-o) && !/UTC/.test(klokkeTekst(1800))); })(),"
              " pendling: !!window.nabePendling && (() => {"
              "  S.cache['9.9.9.9'] = [{objid:'analog-input,1', name:'360.003-RT401', unit_symbol:'C', value:21},"
              "    {objid:'analog-output,1', name:'360.003-SB401'}, {objid:'analog-value,1', name:'360.003-RT401-SP', value:21},"
              "    {objid:'analog-output,2', name:'360.004-SB401'}];"
              "  const p = nabePendling.partnere([{address:'9.9.9.9', objid:'analog-input,1'}]).map(x => x.objid).join();"
              "  const h = nabePendling.pendlingHtml({serier:[{navn:'360.003-RT401 (C)', enhet:'C', score:90, periode_s:300, amplitude:1.2, sykluser:5, dom:'pendler'}],"
              "    par:[{maling:'360.003-RT401 (C)', padrag:'360.003-SB401 (%)', dom:'sloyfe', forsinkelse_s:12}]});"
              "  return p === 'analog-output,1,analog-value,1' && !/undefined|NaN/.test(h) && /360.003-RT401/.test(h) && (SPRAAK === 'en' ? /5[.]0 min/ : /5,0 min/).test(h); })(),"
              " kortlas: typeof kortLaast === 'function' && !!document.getElementById('kortAutoBtn') && (() => {"
              "  const sel = document.getElementById('localAddr'), alt = sel.innerHTML;"
              "  const o = document.createElement('option'); o.value = '1.2.3.4/32'; sel.append(o);"
              "  savePrefs({kortLast: ''}); const fri = kortLaast() === false;"
              "  savePrefs({kortLast: '1.2.3.4/32'}); const laast = kortLaast() === true;"
              "  savePrefs({kortLast: '9.9.9.9/32'}); const borte = kortLaast() === false;"
              "  savePrefs({kortLast: ''}); sel.innerHTML = alt;"
              "  return fri && laast && borte; })(),"
              " naboro: typeof naboResultatVist === 'function' && naboResultatVist() === naboResultatVist(),"
              " nabobog: (() => { aapneBog(); const r = !!document.querySelector('#bogInn .nabo-bog-laas, #bogInn .nabo-bog') && document.body.classList.contains('side-bog') && !!$('bogHus'); lukkBog(true); return r && !document.body.classList.contains('side-bog'); })(),"
              " naboside: !$('naboOverlay').classList.contains('gs-overlay') && typeof naboTilbake === 'function'"
              "   && typeof niagaraVennlig === 'function' && niagaraVennlig(' 320 A.RT401.Ør temp ') === '320_A.RT401.Or_temp',"
              # the choices of one plant stay with that plant, and are there again when it is read the next time
              " nabuanlegg: (() => { const v = JSON.stringify(BOG.valg), a = JSON.stringify([ANL.aktiv, ANL.lager]);"
              "   ANL.aktiv = []; ANL.lager = []; bogSkiftAnlegg(['A1', 'A2']); BOG.valg.adresse = 'Gata 1'; BOG.valg.bilder.ventilasjon = false;"
              "   const ett = bogSkiftAnlegg(['A2', 'A3']) === false && BOG.valg.adresse === 'Gata 1' && ANL.aktiv.length === 3;"
              "   const to = bogSkiftAnlegg(['B1']) === true && !BOG.valg.adresse && BOG.valg.bilder.ventilasjon === true;"
              "   const tre = bogSkiftAnlegg(['A3']) === true && BOG.valg.adresse === 'Gata 1' && BOG.valg.bilder.ventilasjon === false;"
              "   BOG.valg = JSON.parse(v); [ANL.aktiv, ANL.lager] = JSON.parse(a); bogLagreValg(); bogLagreAnlegg(); return ett && to && tre; })(),"
              # S1 is a start signal and no system number, wherever in the name it stands
              " nabostart: ['CDE_36_01_7KX1 _S1_AL', 'B_320_010_JP41_S1', 'JP401_S1', 'Mod_TCP.s432_001.QE01', 's360001_RT401', 's36_01.7KX1.SP'].map(n => naboSti(n, '', {})).join('|')"
              "   === 'CDE.36.01.7KX1.S1.AL|B.320.010.JP41.S1|JP401.S1|432.001.QE01|360.001.RT401|36.01.7KX1.SP',"
              " naboid: (() => { aapneNabo(); const id = [...document.querySelectorAll('[id]')].map(e => e.id); lukkNabo();"
              "   return new Set(id).size === id.length; })(),"
              # units with controls of their own do not decide what the plant calls its signals
              " naboaggregat: (() => { const g = S.devices; S.devices = [{vendor_name: 'Beckhoff Automation'}, ...Array(4).fill({vendor_name: 'Swegon', object_name: 'GOLD'})]; const a = pxForslag();"
              "   S.devices = [{vendor_name: 'Distech'}, {vendor_name: 'Beckhoff'}]; const b = pxForslag(); S.devices = g; return a === 'tc2' && b === 'freeTag'; })(),"
              " nabotvilling: (() => { const rad = (d) => ({enhetNavn: d, key: d, type: 0, sti: 'RT401', linje: ['BacnetNetwork','',d,d + '.RT401','0','1'].join(';')});"
              "   const r = {rader: [rad('A'), rad('B')]}, gml = NABO.fasit;"
              "   NABO.fasit = {fil: 't', rader: r.rader.map(x => x.linje.split(';'))};"
              "   const d = naboDiff(r); NABO.fasit = gml; return d.like === 2 && !d.nye.length && !d.borte.length; })(),"
              " runde275: (() => { const pa = Array(16).fill(null), k = document.createElement('label'), f = document.createElement('input'); let n = 0; f.type = 'file'; f.hidden = true; f.click = () => n++; k.tabIndex = 0; k.setAttribute('role', 'button'); k.append(f); document.body.append(k);"
              "   k.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})); k.remove();"
              "   return n === 1 && /nothing to release/.test(skrivHint({'priority-array': pa}, 8, null, true)) && filTall(1234.5) === '1234.5' && /^\\d{4}-\\d\\d-\\d\\d$/.test(dagNaa(new Date(2026, 0, 2)))"
              "     && ['aapne', 'lukk', 'serie'].every((x) => typeof nabeTid[x] === 'function') && typeof nabeTing.modell === 'function'"
              "; })(),"
              " sistnaabar: typeof sistNaabar === 'function' && (() => {"
              "  const sel = document.getElementById('localAddr'), alt = sel.innerHTML, gammel = SK.anlegg, p = loadPrefs().iface;"
              "  const o = document.createElement('option'); o.value = '172.25.4.153/32'; sel.append(o);"
              "  SK.anlegg = [{key:'a', enheter:1, sist:Date.now()/1000, naabar:{ip:'10.252.254.107'}}];"
              "  savePrefs({iface: ''}); const fri = !!sistNaabar();"
              "  savePrefs({iface: '172.25.4.153/32'}); const blir = sistNaabar() === null;"
              "  savePrefs({iface: '10.252.254.107/32'}); sel.append(Object.assign(document.createElement('option'), {value: '10.252.254.107/32'}));"
              "  const samme = !!sistNaabar();"
              "  savePrefs({iface: p || ''}); sel.innerHTML = alt; SK.anlegg = gammel;"
              "  return fri && blir && samme; })(),"
              " flagg: (() => {"
              "  const f = {status:['fault'], reliability:'no-output'}, a = {status:['in-alarm','fault'], event_state:'offnormal', alarm_value:'active'};"
              "  return flaggKlasse(f) === 'fault' && flaggKlasse(a) === 'alarm' && flaggKlasse({status:[]}) === ''"
              "    && flaggArsak(f).length > 0 && !flaggArsak(f).includes('-') && flaggArsak(a).includes(', ') && !flaggArsak(a).includes('·')"
              "    && flaggArsak({status:['fault'], reliability:'no-fault-detected'}) === '' && flaggArsak({status:['fault']}) === ''"
              "    && flaggTag({status:[]}) === ''; })(),"
              " bakover: typeof aapneBakover === 'function' && !!document.getElementById('watchBakover') && (() => {"
              "  const d = nabeVakt.bane([0, 10, 20, 100, 110], [1, 2, 3, 2, 1], 0, 110, 100, 10, 1, 3);"
              "  return /^M/.test(d) && (d.match(/M/g) || []).length === 2 && /L/.test(d) && nabeVakt.bane([], [], 0, 10, 100, 10, 0, 1) === ''; })(),"
              " kart: typeof nabeKartSprak === 'function' && typeof aapneKart === 'function' && !!document.getElementById('kartBtn') && typeof nabeKart.steder === 'function',"
              " klassifisering: (() => { S.identity['9.9.9.8'] = {'model-name': 'BACnet/IP for TwinCAT'}; const a = gruppeFor({address: '9.9.9.8', protocol: 'bacnet'}).label; delete S.identity['9.9.9.8'];"
              "  const b = gruppeFor({address: '9.9.9.7', protocol: 'bacnet', vendor_name: null, object_name: 'Beckhoff_0'}).label; const c = gruppeFor({address: '9.9.9.6', protocol: 'bacnet', vendor_id: 415}).label;"
              "  return a === 'Beckhoff' && b === 'Beckhoff' && c === 'Beckhoff' && !!nabeNavnTilOmraade('10.0.0.1/24') && nabeNavnTilOmraade('10.0.0.1/24').tekst === '10.0.0.1/24'; })(),"
              " oppdatering: typeof aapneOppdatering === 'function' && typeof sjekkOppdatering === 'function',"
              " simulator: !!window.nabeSimulator && !!document.getElementById('simBtn') && (() => {"
              "  S.devices.push({address:'9.9.9.9', device_instance: 5, object_name:'X', vendor_name:'V'});"
              "  S.cache['9.9.9.9'] = [{objid:'analog-input,1', type:'analog-input', instance:1, name:'N', description:'D', units:'percent', value:3, state_text:null, _hay:'bad'}];"
              "  const e = nabeSimulator.bygg(['9.9.9.9', '8.8.8.8']); S.devices.pop(); delete S.cache['9.9.9.9'];"
              "  return e.length === 1 && e[0].device_instance === 5 && e[0].punkter[0].units === 'percent' && !('_hay' in e[0].punkter[0]); })(),"
              " fortsett: !!window.nabeFortsett && (() => {"
              "  const gammel = S.watch, gS = S.scanRanges, nokkel = 'nabe_watch_v1', lagret = localStorage.getItem(nokkel);"
              "  S.scanRanges = ['9.9.9.0/24']; S.cache['9.9.9.9'] = [{objid:'analog-input,1', name:'Nytt navn', unit_symbol:'C', value:7}];"
              "  S.watch = [{ip:'9.9.9.9', objid:'analog-input,1', name:'X', unit:'C', hist:[1,2], value:1}]; nabeFortsett.lagre();"
              "  const lagretLagt = nabeFortsett.lagret().length === 1 && !JSON.stringify(nabeFortsett.lagret()).includes('hist');"
              "  S.watch = []; const n = nabeFortsett.gjenopprett(undefined, {stille: true});"
              "  const hentet = n === 1 && S.watch[0].name === 'Nytt navn' && S.watch[0].value === 7 && S.watch[0].hist.length === 0;"
              "  S.scanRanges = ['8.8.8.0/24']; const annet = nabeFortsett.gjenopprett(undefined, {stille: true}) === 0;"
              "  S.scanRanges = ['9.9.9.0/24']; S.watch = []; nabeFortsett.lagre(); const borte = nabeFortsett.lagret().length === 0;"
              "  S.watch = gammel; S.scanRanges = gS; delete S.cache['9.9.9.9'];"
              "  if (lagret === null) localStorage.removeItem(nokkel); else localStorage.setItem(nokkel, lagret);"
              "  return lagretLagt && hentet && annet && borte; })(),"
              " trafikk: typeof aapneTrafikk === 'function' && !!document.getElementById('trafikkBtn'),"
              " verdisok: typeof sokeOrd === 'function' && (() => {"
              "  const p = (v) => ({value: v}), t = (q, v) => sokTreff('x', sokeOrd(q), p(v));"
              "  return t('>20', 21) && !t('>20', 20) && t('>=20', 20) && t('<5', 4.5) && t('=0', 0) && !t('=0', 'active')"
              "    && t('20..22', 21) && t('22..20', 21) && !t('20..22', 23) && t('verdi>=20,5', 20.5) && t('x >20', 21)"
              "    && !t('x >20', 'inactive') && sokTreff('rt401', sokeOrd('rt401'), {}) && sokeOrd('-5') && sokeOrd('-5').nei[0] === '5'"
              "    && sokeOrd('>20').ja.length === 0; })(),"
              " excel: typeof exportXlsx === 'function' && !!document.getElementById('xlsxBtn'),"
              " levlogo: typeof levLogo === 'function' && /lev-i-beckhoff/.test(levLogo('Beckhoff')) && /aria-label=.Beckhoff./.test(levLogo('Beckhoff')) && levLogo('Ukjent <x>') === 'Ukjent &lt;x&gt;' && /JCI/.test(levLogo('Johnson C.')),"
              " bjelle: /svg/.test(getComputedStyle(document.documentElement).getPropertyValue('--bjelle')) && (() => { const e = document.createElement('i'); e.className = 'bjelle'; document.body.appendChild(e);"
              "    const ok = parseFloat(getComputedStyle(e).width) > 4; e.remove(); return ok; })() && typeof levLogoCss === 'function',"
              " systemer: typeof systemerAv === 'function' && systemerAv([{name: '360.001-RT401'}, {name: 'A_320_002_X'}, {name: '563.100-A'}, {name: 'Spjeld'}, {name: 'S37010'}, {name: 'RT36012'}]).join() === '320,360,370'"
              "    && /360/.test(systemTagger(['360'])) && systemTagger([]) === '' && systemerAv([]).length === 0,"
              " treffflate: ['ctx-sys-k', 'ctx-sti-a', 'ctx-stat', 'sb-vers', 'gr-bjelle', 'vei-endre'].every(c => { const e = document.createElement('button'); e.className = c; document.body.append(e); const p = getComputedStyle(e).position; e.remove(); return p !== 'static'; }),"
              " kurve: (() => { const P = (n, v) => ({objid: n, name: n, value: v, type: 'analog-value'}); const l = [P('A_320.001_Utekomp_X1', -20), P('A_320.001_Utekomp_Y1', 50), P('A_320.001_Utekomp_X2', 10), P('A_320.001_Utekomp_Y2', 30), P('A_320.001_Utekomp_rAkt', 37), P('A_320.001_Utekomp_r_X_Akt', 0)]; const k = window.nabeKurve.les(l, '0')[0];"
              "    const h = window.nabeKurve.tegn(k, '0', null); return k.punkter.length === 2 && k.akt.value === 37 && k.ute.value === 0 && /ku-na/.test(h) && /ku-linje/.test(h) && typeof window.nabeKurve.merke === 'function'; })(),"
              " logoer: typeof LEV_LOGO === 'object' && Object.keys(LEV_LOGO).length >= 10 && Object.values(LEV_LOGO).every(v => /^<svg[^>]*viewBox=/.test(v) && !/<(script|image|text)/i.test(v)),"
              " globalede: typeof exportGlobalEde === 'function' && crc32(new TextEncoder().encode('123456789')) === 0xCBF43926 && lagZip([['a/b.txt', 'hei']]).size === 115,"
              " popupro: typeof updateValueCells === 'function' && (() => { document.body.classList.add('har-popup'); window.__verdiStale = false; updateValueCells(['x']);"
              "    const ok = window.__verdiStale === true; document.body.classList.remove('har-popup'); window.__verdiStale = false; return ok; })(),"
              " skannbygg: typeof skannBygg === 'function' && typeof window.skannBygg === 'function',"
              " mobilikon: !!document.getElementById('mobilTopBtn') && !!document.getElementById('mobilTopBtn').title && typeof aapneMobil === 'function',"
              " akkordeon: typeof brukSettAkkordeon === 'function' && (() => { brukSettAkkordeon('oppsett');"
              "    const g = [...document.getElementById('settOppsett').children].filter(x => x.classList.contains('sett-gruppe'));"
              "    return g.length > 3 && !g[0].classList.contains('lukket') && g.slice(1).every(x => x.classList.contains('lukket')); })(),"
              " solbriller: typeof arbeidsklaer === 'function' && (() => { const rot = document.documentElement, t0 = rot.getAttribute('data-theme');"
              "    if ([...document.querySelectorAll('.gs-overlay')].some(o => !o.hidden && o.offsetParent !== null)) return true;"
              "    rot.setAttribute('data-theme', 'light'); const l = arbeidsklaer().nabe.ansikt;"
              "    rot.setAttribute('data-theme', 'dark'); const d = arbeidsklaer().nabe.ansikt;"
              "    if (t0) rot.setAttribute('data-theme', t0); else rot.removeAttribute('data-theme');"
              "    return l === 'solbriller' && d !== 'solbriller'; })(),"
              " helhet: !!window.nabeSyn && !!window.nabeRaad && typeof kobleTilPaaNytt === 'function' && typeof navngiNett === 'function'"
              "  && !!document.getElementById('devRescan') && !!document.getElementById('fargesynBtn') && !!document.getElementById('humorBtn')"
              "  && !!document.getElementById('bakoverBtn') && !document.getElementById('expPop').contains(document.getElementById('schBtn')),"
              " besok: typeof aapneBesok === 'function' && typeof aapneRapport === 'function' && !!document.getElementById('besokBtn')"
              "  && (() => { const a = {t: 1, enheter: {x: {n: 'A', p: {o1: ['RT-SP', 21, '', ''], o2: ['RT', 20, '', '']}}, y: {n: 'B', p: {}}}};"
              "    const b = {t: 2, enheter: {x: {n: 'A', p: {o1: ['RT-SP', 23, '', ''], o2: ['RT', 20.2, 'in-alarm', '']}}}};"
              "    const d = besokDiff(a, b, false); return d.verdi.length === 1 && d.alarmNy.length === 1 && d.borte.length === 1 && d.nye.length === 0; })()"
              "  && (() => { const e = besokDiff({t: 1, enheter: {x: {n: 'A', i: 1, p: {o: ['RT-SP', 21, '', '']}}}}, {t: 2, enheter: {x: {n: 'C', i: 2, p: {o: ['RT-SP', 30, '', '']}}}}, false);"
              "    return !e.verdi.length && e.borte.length === 1 && e.nye.length === 1; })()"
              "  && (() => { const a = {t: 1, ulest: ['z'], enheter: {x: {n: 'A', p: {o1: ['RT-SP', 21, '', ''], o2: ['K1', 1, 'overridden,in-alarm', ''], o3: ['K2', 0, '', '', 's']}}, y: {n: 'B', p: {}}}};"
              "    const b = {t: 2, ulest: ['y'], enheter: {x: {n: 'A', p: {o1: ['RT-SP', null, '', '', 'vs'], o2: ['K1', 1, '', '', 's'], o3: ['K2', 0, 'overridden', '']}}, z: {n: 'C', p: {}}}};"
              "    const d = besokDiff(a, b, true), h = besokHull(a, b); return Object.values(d).every((l) => !l.length) && h.enheter === 2 && h.punkter === 3; })(),"
              " runde: typeof rundeLagret === 'function' && typeof nabeRaad.funn === 'function' && typeof nabeRaad.tregLenke === 'function',"
              " dialog: typeof nabeBekreft === 'function' && (() => { nabeBekreft('x');"
              "    const ok = !!document.querySelector('.dlg-lag [data-d=ja]'); document.querySelector('.dlg-lag [data-d=nei]').click();"
              "    return ok && !document.querySelector('.dlg-lag'); })(),"
              " port: typeof byttPort === 'function',"
              " smart: (() => {"
              "  const T1 = (o, n, d, v) => ({objid: o, name: n, description: d, type: 'analog-input', value: v, units: 'degrees-celsius'});"
              "  const P = (o, n, d, v) => ({objid: o, name: n, description: d, type: 'analog-input', value: v, units: 'bar'});"
              "  const s = nabeSkjema.byggSystemer([T1('a', 's32001.RT402', 'SD2T 320.001-RT402 Tur fra fjernvarme', 60), T1('b', 's32001.RT502', 'SD2T 320.001-RT502 Retur fra fjernvarme', 40),"
              "    T1('c', 's32001.RT404', 'SD2T 320.001-RT404 Tur fra VP veksler', 40), T1('d', 's32001.RT504', 'SD2T 320.001-RT504 Retur til VP veksler', 33),"
              "    P('e', 's32001.RP401', 'SD2T 320.001-RP401 Trykkgiver ekspansjonskar', 6)]);"
              "  const kurs = s.find(x => x.id === '320.01'), d = kurs ? nabeSkjema.tegnKurser([kurs], 'varme') : null;"
              "  const L = (n, v, b) => T1(n, 'A_360_001_' + n, b, v);"
              "  const u = nabeSkjema.byggSystemer([L('RT40', 3.7, 'Temperaturføler Inntak'), L('RT43', 20.4, 'Temperaturføler Tilluft'), L('RT52', 21, 'Temperaturføler Avtrekk'),"
              "    L('RT50', 13.6, ''), L('RT41', 3.9, ''), L('RT42', 11, ''),"
              "    L('RT601', 22, '')]).find(x => x.id === '360.001');"
              "  const st = u && nabeSkjema.stasjoner(u.komp), av = (kd) => st.get(u.komp.find(k => k.kode === kd));"
              "  return !!kurs && !!d && d.svg.includes('RT402') && d.svg.includes('RP401') && /Fjernvarme/.test(d.svg) && /VP veksler/.test(d.svg)"
              "    && !!u && av('RT50') === 'avkast' && av('RT41') === 'inntak' && !av('RT601') && u.komp.find(k => k.kode === 'RT601').sted === 'rom'; })(),"
              " dmg10: (() => { const a = nabeSkjema.tolkNavn('s36001.RT401'), b = nabeSkjema.tolkNavn('s10_00332_001_SM401', 'SD2T +10-00=332.001-SM401 Sprinklerventil stengt'),"
              "    c = nabeSkjema.tolkPunkt({objid: 'x', name: 'SupDuctPa', description: '', type: 'analog-input', value: 292, units: 'pascals'}),"
              "    d = nabeSkjema.tolkPunkt({objid: 'y', name: 'ExhaustTemp', description: '', type: 'analog-input', value: 5, units: 'degrees-celsius'});"
              "  return a.sys === '360.01' && a.kode === 'RT401' && b.sys === '332.001' && b.kode === 'SM401' && c.sted === 'tilluft' && c.art === 'trykk' && d.sted === 'avkast'; })(),"
              " skjema2: (() => {"
              "  const P = (o, n, d, t, v, u) => ({objid: o, name: n, description: d, type: t, value: v, units: u || ''});"
              "  const T1 = (o, n, d, v) => P(o, n, d, 'analog-input', v, 'degrees-celsius');"
              "  const s = nabeSkjema.byggSystemer([T1('a', 'A_360_001_RT40', 'Temperaturføler Inntak', 3.7), T1('b', 'A_360_001_RT41', 'Temperaturføler Etter varmegjv.', 17.7),"
              "    T1('c', 'A_360_001_RT43', 'Temperaturføler Tilluft', 20.4), T1('d', 'A_360_001_RT50', 'Temperaturføler Avkast', 13.6), T1('e', 'A_360_001_RT52', 'Temperaturføler Avtrekk', 17.7),"
              "    T1('f', 'A_360_001_RT901', 'Temperaturføler Uteluft', 3.5), P('g', 'A_360_001_JV40 _JV_AU', 'Frekvensomformer Tilluftsvifte - viftepådrag', 'analog-output', 55, 'percent'),"
              "    P('h', 'A_360_001_JV50 _JV_AU', 'Frekvensomformer Avtrekksvifte - viftepådrag', 'analog-output', 40, 'percent'),"
              "    P('i', 'A_310_001_SM001_Err', 'Serviceventil stengt sprinkler', 'binary-input', 'active'),"
              "    T1('j', 'A_320_012_RT41', 'Temperaturføler Tur hovedstokk', 75)]);"
              "  const v = s.find(x => x.type === 'ventilasjon'), spr = s.find(x => x.type === 'sprinkler');"
              "  const st = nabeSkjema.stasjoner(v.komp), av = (kd) => st.get(v.komp.find(k => k.kode === kd));"
              "  const svg = nabeSkjema.tegnAggregat(v).svg;"
              "  return av('RT40') === 'inntak' && av('RT41') === 'etter' && av('RT43') === 'tilluft' && av('RT50') === 'avkast' && av('RT52') === 'avtrekk'"
              "    && !!spr && spr.komp.every(k => k.art === 'stengeventil') && !s.some(x => x.type === 'varme' && x.komp.some(k => k.art === 'stengeventil')) && svg.includes('RT901') && svg.includes('JV50'); })(),"
              " skjema3: (() => { const a = nabeSkjema.tolkNavn('+AB12=350 002-RT401_Sp'), b = nabeSkjema.tolkNavn('OU601.613.-RT601'), c = nabeSkjema.tolkNavn('350002-RP401_Err'),"
              "    d = nabeSkjema.tolkPunkt({objid: 'x', name: 'BDInlet', description: 'Outdoor damper', type: 'analog-output', value: 10, units: 'percent'}),"
              "    e = nabeSkjema.tolkPunkt({objid: 'y', name: 'SupTemp', description: '', type: 'analog-input', value: 19, units: 'degrees-celsius'});"
              "  return a.sys === '350.002' && a.kode === 'RT401' && b.sys === '601' && b.rom === '613' && c.sys === '350.002' && c.kode === 'RP401' && e.sted === 'tilluft' && e.art === 'temp' && !!d"
              "    && nabeSkjema.tolkPunkt({objid: 'z', name: 'Supply air temperature', description: 'min:-50.0, max:+120.0, error: -32768', type: 'analog-input', value: 16.6, units: 'degrees-celsius'}).rolle === 'pv'"
              "    && nabeSkjema.tolkPunkt({objid: 'w', name: 'Water temperature', description: 'min:-50.0, max:+120.0, error: -32768', type: 'analog-input', value: 13, units: 'degrees-celsius'}).sted === 'batteriretur'"
              "    && (q => q.rom === '338' && q.kode === 'RT600')(nabeSkjema.tolkNavn('Drivers.Modbus_3_1.S563.R_338.points.RT600'))"
              "    && nabeSkjema.tolkPunkt({objid: 'r', name: 'Drivers.Modbus_3_1.S563.R_338.points.SB400_P', description: '', type: 'analog-input', value: 40, units: 'percent'}).rolle === 'paadrag'"
              "    && nabeSkjema.tolkPunkt({objid: 'h', name: 'El. Heater level', description: 'El. Heater level', type: 'analog-output', value: 0, units: 'percent'}).hvor === 'ettervarme'"
              "    && nabeSkjema.byggSystemer([{objid: 'o', name: 'OWA_DV_MC2_Percent_Set', description: 'External override activate, Miru 3 fan level', type: 'binary-value', value: 'inactive'}]).every(s => !s.komp.size)"
              "    && (q => q.rom === '02.85' && q.rolle === 'paadrag' && q.art === 'vav')(nabeSkjema.tolkPunkt({objid: 'v', name: 'pMpBus.MP_BUS_1.POS[1]', description: 'SD0T SQ401-02.85 Spjeldposisjon', type: 'analog-value', value: 90, units: 'degrees-celsius'}))"
              "    && nabeSkjema.byggSystemer([{objid: 'u', name: 'A_320_012_Utekomp_Y1', description: 'Y1', type: 'analog-value', value: 80, units: 'degrees-celsius'}]).every(s => !s.komp.size)"
              "    && nabeSkjema.byggSystemer([{objid: 'm', name: 'Supply air mode', description: '0-m3/h, 1-l/s, 3-Pa', type: 'analog-value', value: 3, units: 'pascals'}]).every(s => !s.komp.size); })(),"
              " knxrom: (() => { const P = (n, v, u, t) => ({objid: n, name: n, description: '', type: t || 'analog-value', value: v, units: u || ''});"
              "  const sys = nabeSkjema.byggSystemer([P('563.9-303-RT601 Er-temperatur SDw', 21.5, 'degrees-celsius'), P('563.9-303-RT601 AKT SP temperatur SDw', 21, 'degrees-celsius'),"
              "    P('563.9-303-RT601 HtrGn SDw', 40, 'percent'), P('563.9-303-RB601 Er-lux ML', 300, 'lux'), P('563.9-303/304-RT601 Er-temperatur SDw', 20, 'degrees-celsius'),"
              "    P('563.9-99999-RT601 Er-temperatur SDw', 19, 'degrees-celsius')]);"
              "  const rom = sys.flatMap(s => [...s.romData.values()]), r = rom.find(x => x.rom === '303');"
              "  return !!r && r.sys === '563.9' && r.temp.value === 21.5 && r.tempSp.value === 21 && r.varme.value === 40 && r.lux.value === 300 && rom.some(x => x.rom === '303/304') && rom.length === 2; })(),"
              " kurs: (() => { const P = (n, d, v, u, t) => ({objid: n, name: n, description: d, type: t || 'analog-input', value: v, units: u || ''});"
              "  const sys = nabeSkjema.byggSystemer([P('320.001-RT401', 'Temperaturføler Tur hovedstokk', 70, 'degrees-celsius'), P('320.001-RT501', 'Temperaturføler Retur hovedstokk', 50, 'degrees-celsius'),"
              "    P('320.001-RT405', 'Hysterese start el.kjele vinter', 5, 'degrees-celsius'), P('320.001-JP401', 'Sirkulasjonspumpe hovedstokk', 1, '', 'binary-input'),"
              "    P('320.001-JP402', 'Settpunkt varmepumpe', 1, '', 'binary-input'), P('320.001-SB501', '1=Av 2=Manuell 3=Auto', 3, '', 'analog-value'), P('320.001-SB502', 'Ventilmotor hovedstokk', 40, 'percent', 'analog-output')]);"
              "  const svg = nabeSkjema.tegnKurser(sys.filter(x => x.type === 'varme'), 'varme').svg;"
              "  return /RT401/.test(svg) && !/RT405/.test(svg) && !/SB501/.test(svg) && /SB502/.test(svg) && !/JP402/.test(svg); })(),"
              " ventilnavn: (() => { const P = (o, n, d, v, u) => ({objid: o, name: n, description: d, type: 'analog-value', value: v, units: u || ''});"
              "  const sys = nabeSkjema.byggSystemer([P('r', '320.001-RT401', 'Temperaturføler Tur hovedstokk', 70, 'degrees-celsius'), P('a', '320.001.SB501.Utekomp.rAkt', 'Utregnet settpunkt', 68, 'degrees-celsius'),"
              "    P('x', '320.001.SB501.Utekomp.X1', 'Kurvepunkt ute', -20, 'degrees-celsius'), P('v', '320.001-SB501', 'Reguleringsventil hovedstokk', 41, 'percent')]);"
              "  return /SB501/.test(nabeSkjema.tegnKurser(sys.filter(x => x.type === 'varme'), 'varme').svg); })(),"
              " veksler: (() => { const a = nabeSkjema.tegnAggregat; return typeof a === 'function'; })(),"
              " protokoller: typeof skannProtokoller === 'function' && !!document.getElementById('scanMeny'),"
              " klassifisering: (() => { const a = gruppeFor({address: '1.1.1.1', object_name: 'ECY-S1000', vendor_name: '', vendor_id: 0}).label,"
              "   b = gruppeFor({address: '1.1.1.2', object_name: '564001-OU001', vendor_name: 'Tridium', vendor_id: 36, web_vendor: 'WAGO'}).label,"
              "   c = gruppeFor({address: '1.1.1.3', object_name: 'Beckhoff_0', vendor_name: 'Beckhoff Automation', vendor_id: 15}).label;"
              "  return a === 'Distech' && b === 'WAGO' && c === 'Beckhoff'; })(),"
              " knxrom2: (() => { const P = (n, v, t) => ({objid: n, name: n, description: '', type: t || 'analog-value', value: v, units: '', knx: {ga: 'x'}});"
              "  const s = nabeSkjema.byggSystemer([P('01-212 VAV status % Tilluft', 40), P('01-212 lys bevegelse SD', 'active', 'binary-value'), P('Ukjent navn uten rom', 1), P('Vifte 1 status', 1)]);"
              "  const r = s.flatMap(x => [...x.romData.values()]).find(x => x.rom === '212');"
              "  return !!r && !!r.luft && !!r.bevegelse && s.every(x => x.komp.length === 0 && x.type !== 'ventilasjon'); })(),"
              " modbus: typeof aapneModbus === 'function' && !!document.getElementById('modbusBtn'),"
              " bussfilter: typeof alderTekst === 'function' && S.filters.medVerdi === false && !!document.getElementById('fMedVerdi') && /min/.test(alderTekst(Date.now() / 1000 - 300)),"
              " knx: typeof aapneKnx === 'function' && !!document.getElementById('knxBtn'),"
              " flater: typeof aapneOversikt === 'function' &&!!document.getElementById('listeSmalBtn') && !!document.getElementById('oversiktBtn') && (() => {"
              "  const P = (o, n, d, t, v, u) => ({objid: o, name: n, description: d, type: t, value: v, units: u || ''});"
              "  const s = nabeSkjema.byggSystemer([P('ai,1', 'A_320_031_A109_RT603_PV', 'SD2T Romtemperatur', 'analog-input', 21.7, 'degrees-celsius'),"
              "    P('av,1', 'A_320_031_A109_RT603_SP', 'SD0T Settpunkt dag', 'analog-value', 21, 'degrees-celsius'),"
              "    P('av,2', 'A_320_031_A109_RT603_SPK', 'SD0T Arbeidende settpunkt', 'analog-value', 20, 'degrees-celsius'),"
              "    P('ao,1', 'A_320_031_A109_SB15 _C', 'SD0T Varmepådrag', 'analog-output', 80, 'percent'),"
              "    P('av,3', 'A_320_031_A109_Avvik', 'Avvik', 'analog-value', 0.7, 'degrees-celsius')]);"
              "  const r = s[0] && s[0].romData.get('A109');"
              "  return !!r && r.temp.value === 21.7 && r.tempSp.value === 20 && r.varme.value === 80 && nabeSkjema.romHtml([r]).includes('A109'); })(),"
              " skjema: typeof aapneSkjema === 'function' && typeof aapneValg === 'function' && (() => {"
              "  const P = (o, n, d, t, v, u) => ({objid: o, name: n, description: d, type: t, value: v, units: u || ''});"
              "  const s = nabeSkjema.byggSystemer([P('ai,1', 'A_360_001_RT43', 'SD2T Temperaturføler Tilluft', 'analog-input', 20.4, 'degrees-celsius'),"
              "    P('ai,2', 'A_360_001_RT40', 'SD2T Temperaturføler Inntak', 'analog-input', 3.7, 'degrees-celsius'),"
              "    P('ao,1', 'A_360_001_JV40 _JV_AU', 'SD0T Frekvensomformer Tilluftsvifte - viftepådrag', 'analog-output', 55, 'percent'),"
              "    P('bo,1', 'A_360_001_JV40 _Start', 'SD0T Frekvensomformer Tilluftsvifte - Start', 'binary-output', 'active'),"
              "    P('av,1', 'A_360_001_IV001_AktSpTill', 'SD0T Blokk A - tilluftstemperatur', 'analog-value', 19, 'degrees-celsius'),"
              "    P('ai,3', 'A_320_012_RT41', 'SD2T Temperaturføler Tur hovedstokk', 'analog-input', 75, 'degrees-celsius'),"
              "    P('bo,2', 'A_320_012_JP40 _Start', 'SD0T Sirkulasjonspumpe - Start', 'binary-output', 'active')]);"
              "  const v = s.find(x => x.id === '360.001'), h = s.find(x => x.id === '320.012');"
              "  const rt = v && v.komp.find(k => k.kode === 'RT43'), jv = v && v.komp.find(k => k.kode === 'JV40');"
              "  const n = nabeSkjema.tolkNavn('564001-OS001/FCB.320002.320002.320_002-RT400_SP');"
              "  const c = nabeSkjema.tolkPunkt(P('av,9', 'SupplyAirTemp', 'Supply air temperature', 'analog-value', 19.8, 'degrees-celsius'));"
              "  return !!v && v.type === 'ventilasjon' && !!h && h.type === 'varme' && rt.sted === 'tilluft' && rt.pkt.sp.value === 19"
              "    && jv.art === 'vifte' && jv.pkt.paadrag.value === 55 && n.sys === '320.002' && n.kode === 'RT400' && n.hale === 'SP'"
              "    && c.art === 'temp' && c.sted === 'tilluft' && c.rolle === 'pv' && nabeSkjema.tegnAggregat(v).svg.includes('RT43'); })(),"
              " anleggsrad: typeof bareDetteAnlegget === 'function',"
              " kort: typeof flereKortIBruk === 'function' && typeof anKompakt === 'function',"
              " ukeprogram: typeof urEnheter === 'function' && typeof urLesAlle === 'function' && !!document.getElementById('anStatusBtn')"
              "  && cmpAdr('10.0.0.9', '10.0.0.10') < 0 && cmpAdr('10.0.1.1', '10.0.0.200') > 0,"
              " dialoger: !!window.nabeDialoger && nabeDialoger.antall() > 600 && PLAGG.length >= 55 && !!PLAGG_REPLIKK.sydvest"
              "  && Object.values(DIA_INNHOLD).every(d => d.l.every(x => String(JSON.stringify(x)).includes(' | '))),"
              " co2grense: (() => { const mk = (v, i) => ({a: [{objid: 'ai,' + i, name: 'CO2_PV', units: 'parts-per-million', value: v}, {objid: 'av,' + i, name: 'CO2_SP', units: 'parts-per-million', value: 700}]});"
              "  return settpunktAvvik(mk(420, 91)).length === 0 && settpunktAvvik(mk(800, 92)).length === 1 && schedDag(0) === T('man', 'Mon'); })(),"
              " settpunkt: typeof aapneAvvik === 'function' && !!document.getElementById('avvikBtn') && (() => {"
              "  const n = ['X-SP','X_SP','X.sp','XSp','RT401SP','Akt_Sp','AktSP'].map(erSettpunktNavn);"
              "  const ikke = ['Spenning','Spjeld','Display','X','Sp'].every(x => erSettpunktNavn(x) === null);"
              "  const c = u => ({objid:u, name:u, value:1, units:'degrees-celsius'});"
              "  const a = [{name:'X',value:24,units:'degrees-celsius',objid:'1'},{name:'X-SP',value:21,units:'degrees-celsius',objid:'2'},"
              "             {name:'Y',value:20,units:'percent',objid:'3'},{name:'y_sp',value:20.5,units:'percent',objid:'4'},"
              "             {name:'AktTemp',value:5,units:'pascals',objid:'5'},{name:'AktSp',value:4,units:'pascals',objid:'6'},"
              "             {name:'Dup1',value:1,objid:'7'},{name:'Dup2',value:1,objid:'8'},{name:'Dup_SP',value:2,objid:'9'}];"
              "  const r = settpunktAvvik({a, b: [{name:'Z',value:1,objid:'1'},{name:'Z.SP',value:1,objid:'2'}]});"
              "  return n.join() === 'X,X,X,X,RT401,Akt,Akt' && ikke && r.length === 4 && r[0].p.name === 'AktTemp' && r[1].p.name === 'X' && r[1].avvik === 3"
              "    && !r.some(x => x.p.name.startsWith('Dup')); })(),"
              " service: typeof aapneForslag === 'function' && !!document.getElementById('forslagBtn') && (() => {"
              "  const d = (a, n) => ({address: a, object_name: n, device_instance: 1});"
              "  const pt = (n, s) => ({objid: 'ai,' + n, name: 'P' + n, status: s});"
              "  const devs = [d('10.0.0.1', 'A'), d('10.0.0.2', 'B'), d('10.0.0.3', 'X'), d('10.0.0.4', 'X'), d('10.0.0.5', 'X')];"
              "  const cache = {'10.0.0.1': [1, 2, 3, 4, 5].map(i => pt(i, ['fault'])), '10.0.0.2': [pt(1, ['fault']), pt(2, []), pt(3, ['overridden']), pt(4, [])]};"
              "  const r = bygForslag({devices: devs, cache, failed: new Set(['10.0.0.5']), varsler: [], avvik: []});"
              "  const ids = r.liste.map(p => p.id).join();"
              "  const tom = bygForslag({devices: [], cache: {}, failed: new Set(), varsler: [], avvik: []});"
              "  return ids === 'feil-enhet,feil-punkt,lesefeil,overstyrt,navn' && r.lest === 2 && r.totalt === 5 && tom.liste.length === 0"
              "    && r.liste[0].rader[0].ip === '10.0.0.1'; })()," + NYE_RYKTEST + "})"}})
        # A slow page (the machine busy with something else) gets a few more tries
        # before it counts as broken: the late scripts may simply not have run yet.
        for forsok in range(8):
            send(uttrykk(3 + forsok))
            while True:
                m = motta()
                if m.get("id") == 3 + forsok:
                    sjekker = m.get("result", {}).get("result", {}).get("value") or {}
                    # One check that throws takes all the others with it, and an empty answer says nothing about which
                    d = m.get("result", {}).get("exceptionDetails")
                    kastet = str((d.get("exception") or {}).get("description") or d.get("text"))[:900] if d else ""
                    break
            if sjekker and all(sjekker.values()):
                break
            time.sleep(1.5)
    except Exception as e:
        feil.append(f"røyktesten selv: {e}")
    finally:
        n.lukk()
    sjekk("appen starter i nettleseren uten JavaScript-feil", not feil, "; ".join(feil[:3]))
    sjekk("scan-feltet, NABO og menyene er på plass etter oppstart",
          bool(sjekker) and all(sjekker.values()), json.dumps(sjekker) if sjekker else kastet)


def cov_vakt():
    """COV guard: a point that stops pushing is marked, read instead, and
    subscribed again. A quiet point that still pushes when asked is not."""
    ip, ai, bv = "127.0.0.6", "analog-input,1", "binary-value,1"
    mal = {ip: [ai, bv]}

    def poll():
        return kall("/api/poll", {"targets": mal})

    def kald():
        d = poll()
        return d, set(d.get("cov_ok", {}).get(ip, []))

    slutt = time.time() + 20
    d, ok = kald()
    while time.time() < slutt and len(ok) < 2:
        time.sleep(0.5)
        d, ok = kald()
    sjekk("COV: begge punktene abonnert", len(ok) == 2, f"{sorted(ok)}")

    def sett(v):
        i_loop(lambda: setattr(APPS[ip].get_object_name("SIM-AVVIK_RT401"), "presentValue", v))

    # While the device pushes, a change reaches the page by itself.
    sett(25.0)
    slutt, v = time.time() + 6, None
    while time.time() < slutt and v != 25.0:
        time.sleep(0.4)
        d = poll()
        v = d["values"][ip].get(ai)
    sjekk("COV: endring kommer som varsel", v == 25.0 and ai in d.get("cov_ok", {}).get(ip, []), f"verdi={v}")

    APPS[ip].stum = True
    sett(30.0)
    slutt, falsk, verdi = time.time() + 30, False, None
    while time.time() < slutt:
        d = poll()
        st = d.get("cov_stille", {}).get(ip, [])
        falsk = falsk or bv in st
        if ai in st:
            verdi = d["values"][ip].get(ai)
            break
        time.sleep(0.5)
    sjekk("COV stille: oppdages, og polling tar over", verdi == 30.0, f"verdi={verdi}")
    time.sleep(7)
    d = poll()
    falsk = falsk or bv in d.get("cov_stille", {}).get(ip, [])
    sjekk("COV: konstant punkt som ikke melder er ikke stille", not falsk)

    APPS[ip].stum = False
    slutt, tilbake = time.time() + 25, False
    while time.time() < slutt:
        d = poll()
        if ai not in d.get("cov_stille", {}).get(ip, []) and d.get("cov", 0) >= 1:
            tilbake = True
            break
        time.sleep(0.5)
    sjekk("COV: abonnerer på nytt og varslene kommer igjen", tilbake)


def sommertid():
    """A clock that is exactly an hour off is the summer/winter switch."""
    j = vent_jobb(kall("/api/device/points", {"address": "127.0.0.6", "device_instance": 9004})["job_id"])
    ident = (j.get("result") or {}).get("identity") or j.get("identity") or {}
    drift = ident.get("clock-drift")
    sjekk("enhet med klokka en time frem gir klokkeavvik på 3600 s",
          isinstance(drift, int) and abs(drift - 3600) <= 60, f"drift={drift}")


def systemer_husket():
    """The systems a device has points in are remembered, so the phone can show them without reading the points itself."""
    kall("/api/sites", {"ranges": ["10.250.0.0/24"], "name": "selvtest-systemer",
                        "devices": [{"address": "127.0.0.6", "device_instance": 9004, "object_name": "SIM-AVVIK", "vendor": "x"}]})
    sites = kall("/api/sites").get("sites", {})
    enh = (sites.get("10.250.0.0/24") or {}).get("enheter") or [{}]
    sjekk("anleggsminnet gir hver enhet en liste med systemer", isinstance(enh[0].get("systemer"), list), str(enh[0]))
    kall("/api/sites/delete", {"key": "10.250.0.0/24"})


def trafikklogg():
    """Every request NABE sends is logged, with an answer, a time and a code."""
    t = kall("/api/trafikk")
    rader = t.get("rader", [])
    rpm = [r for r in rader if r["tjeneste"] == "ReadPropertyMultiple" and r["til"].startswith("127.0.0.3") and r["svar"] == "ok"]
    sjekk("trafikklogg: forespørsel mot 127.0.0.3 er logget med svar og tid", bool(rpm) and rpm[0]["ms"] >= 0,
          f"{len(rader)} rader, tjenester {sorted({r['tjeneste'] for r in rader})}")
    kall("/api/object/detail", {"address": "127.0.0.3", "objid": "analog-input,99"})
    feil = [r for r in kall("/api/trafikk")["rader"] if r["svar"] != "ok" and r["til"].startswith("127.0.0.3")]
    sjekk("trafikklogg: avvist forespørsel får feilkode", any("unknown-object" in r["kode"] or "unknownObject" in r["kode"] for r in feil),
          str([(r["svar"], r["kode"]) for r in feil[:3]]))
    sist = t.get("seq", 0)
    ny = kall(f"/api/trafikk?etter={sist}")
    sjekk("trafikklogg: etter-filter gir bare nye rader", all(r["n"] > sist for r in ny["rader"]) and ny["seq"] >= sist)
    sjekk("trafikklogg: oppsummering per enhet", "127.0.0.3" in {k.split(":")[0] for k in ny["oppsummering"]},
          str(list(ny["oppsummering"])[:4]))


def _hvorfor_stille(ip: str) -> str:
    """What there is to say about a simulated device that did not answer: the recording, the adapters, one more try, and the last it was asked."""
    st, op = kall("/api/status"), kall("/api/opptak")
    p = kall("/api/poll", {"targets": {ip: ["analog-input,2"]}})
    sist = [(r["kort"], r["svar"], r["kode"]) for r in kall("/api/trafikk")["rader"] if r["til"].startswith(ip)][-3:]
    return f" opptak={ {k: op.get(k) for k in ('rader', 'bom')} } kort={[k['ip'] for k in st.get('kort', [])]} nytt forsøk={str(p.get('values') or p)[:160]} sist={sist}"


def pendling():
    """Hunting is found on a recording, with its amplitude and period, and the
    loop is named when the sensor (RT) and the valve (SB) swing together."""
    import math, random
    rng = random.Random(1)
    n = 90
    ren = {"360.003-RT401 (°C)": [21 + math.sin(2 * math.pi * i / 6) + rng.uniform(-.05, .05) for i in range(n)],
           "360.003-SB401 (%)": [50 + 20 * math.sin(2 * math.pi * i / 6 + 1.5) + rng.uniform(-.5, .5) for i in range(n)],
           "Rolig (°C)": [21 + rng.uniform(-.05, .05) for _ in range(n)],
           "Rampe (°C)": [15 + .05 * i + rng.uniform(-.05, .05) for i in range(n)],
           "Bare støy (°C)": [21 + rng.uniform(-1, 1) for _ in range(n)]}
    r = kall("/api/pendling", {"serier": ren, "intervall": 1})
    s = {x["navn"]: x for x in r.get("serier", [])}
    rt = s.get("360.003-RT401 (°C)", {})
    sjekk("pendling: svingende RT gir høy poeng, riktig periode og amplitude",
          rt.get("score", 0) >= 60 and abs((rt.get("periode_s") or 0) - 6) <= 1 and abs(rt.get("amplitude", 0) - 1) < .2, str(rt))
    sjekk("pendling: rolig, rampe og støy gir lav poeng",
          all(s.get(k, {}).get("score", 100) < 35 for k in ("Rolig (°C)", "Rampe (°C)", "Bare støy (°C)")),
          str({k: s.get(k, {}).get("score") for k in ("Rolig (°C)", "Rampe (°C)", "Bare støy (°C)")}))
    sjekk("pendling: RT og SB som svinger sammen blir en sløyfe som pendler",
          [p["dom"] for p in r.get("par", [])] == ["sloyfe"], str(r.get("par")))
    k = kall("/api/pendling", {"serier": {**ren, "Kort (°C)": [21.0] * 8}, "intervall": 2})
    sjekk("pendling: svaret sier hvor lenge det ble målt, og hvilke punkter som hadde for få målinger",
          k.get("varighet_s") == 180 and k.get("for_faa") == ["Kort (°C)"], str({x: k.get(x) for x in ("varighet_s", "for_faa")}))
    sjekk("pendling: stien til opptak kan ikke peke utenfor mappa",
          kall("/api/pendling", {"fil": str(HER / "server.py")}).get("status") == "error")

    # Recorded for real from the simulated loop that hunts on purpose.
    punkter = [{"address": "127.0.0.6", "objid": "analog-input,2", "navn": "360.003-RT402", "enhet": "°C"},
               {"address": "127.0.0.6", "objid": "analog-input,3", "navn": "360.003-SB402", "enhet": "%"}]
    st = kall("/api/opptak/start", {"punkter": punkter, "intervall": 1})
    time.sleep(28)
    kall("/api/opptak/stopp", {})
    e = kall("/api/pendling", {})
    s = {x["navn"].split(" (")[0]: x for x in e.get("serier", [])}
    rt = s.get("360.003-RT402", {})
    sjekk("pendling: opptak av simulert enhet som svinger, periode 5 s",
          st.get("status") == "done" and rt.get("score", 0) >= 40 and abs((rt.get("periode_s") or 0) - 5) <= 1.5, f"{rt} start={st.get('status')} serier={list(s)}{_hvorfor_stille('127.0.0.6') if not rt else ''}")   # 60 when the machine is quiet, lower with timing jitter
    # Under last kan pådraget havne under terskelen, og da heter dommen «forstyrrelse». Selve klassifiseringen er testet med regnede serier over.
    sjekk("pendling: opptaket gir et par som pendler", [p["dom"] for p in e.get("par", [])] in (["sloyfe"], ["forstyrrelse"]), str(e.get("par")))


def tilkobling():
    """Reconnecting binds every adapter in use again, as it was, and the known devices
    can be asked directly whether they answer."""
    for_ = kall("/api/status")
    # A page that points its own domain name at 127.0.0.1 is stopped on the Host header.
    def med_vert(vert):
        req = urllib.request.Request(BASE + "/api/status", headers={"Host": vert})
        try:
            with urllib.request.urlopen(req, timeout=5) as rr:
                return rr.status
        except urllib.error.HTTPError as e:
            return e.code
    sjekk("fremmed vertsnavn avvises, adresse og localhost slipper inn",
          med_vert(f"ond.example:{PORT}") == 403 and med_vert(f"localhost:{PORT}") == 200
          and med_vert(f"127.0.0.1:{PORT}") == 200)
    # A visit is kept, and a second one within the hour replaces it rather than becoming "last time".
    sjekk("vanlig utgave er ikke Mini, og KI-status sier det samme",
          kall("/api/status").get("mini") is False and kall("/api/ki").get("mini") is False)
    pp = kall("/api/port", {"port": 80})
    sjekk("portbytte avviser en umulig port, og status sier hvilken port som brukes",
          pp.get("status") == "error" and isinstance(kall("/api/status").get("bacnet_port"), int))
    b1 = kall("/api/besok", {"key": "selvtest 127.0.0.0/8", "data": {"enheter": {"127.0.0.2": {"n": "X", "p": {}}}}})
    b2 = kall("/api/besok", {"key": "selvtest 127.0.0.0/8", "data": {"enheter": {}}})
    b3 = kall("/api/besok", {"key": "", "data": {"enheter": {}}})
    sjekk("besøk lagres, samme time er samme besøk, tom nøkkel avvises",
          b1.get("status") == "done" and b1.get("forrige") is None and b2.get("antall") == 1
          and b2.get("forrige") is None and b3.get("status") == "error", f"{b1.get('status')} {b2.get('antall')} {b3.get('status')}")
    # Merker: navngitte øyeblikksbilder som blir stående til de slettes.
    mk = "selvtest merker 127.0.0.0/8"
    kall("/api/merke/slett", {"key": mk, "id": "finnes-ikke"})
    data = {"t": 1.0, "enheter": {"127.0.0.2": {"n": "X", "i": 1, "p": {"analog-input,1": ["RT401", 21.5, "", "°C"]}}}}
    m1 = kall("/api/merke", {"key": mk, "navn": "  Før   jobben  ", "data": data})
    m2 = kall("/api/merke", {"key": mk, "navn": "", "data": data})
    liste = kall("/api/merke?key=" + urllib.parse.quote(mk))
    sjekk("merker: lagres, navnet ryddes, tomt navn får klokkeslett, nyeste står først",
          m1.get("status") == "done" and m2.get("status") == "done" and [m["navn"] for m in liste["merker"]][1] == "Før jobben"
          and liste["merker"][0]["navn"] and liste["merker"][0]["punkter"] == 1, str(liste)[:260])
    h = kall("/api/merke/hent?key=" + urllib.parse.quote(mk) + "&id=" + m1["id"])
    sjekk("merker: det som ble lagret kommer tilbake uendret, med tidspunkt",
          h.get("status") == "done" and h["data"]["enheter"] == data["enheter"] and h["data"].get("t"), str(h)[:200])
    sjekk("merker: tom nøkkel og tomme enheter avvises",
          kall("/api/merke", {"key": "", "navn": "x", "data": data}).get("status") == "error"
          and kall("/api/merke", {"key": mk, "navn": "x", "data": {"enheter": {}}}).get("status") == "error")
    for _ in range(14):
        kall("/api/merke", {"key": mk, "navn": "fyll", "data": data})
    sjekk("merker: bare de siste tolv beholdes", len(kall("/api/merke?key=" + urllib.parse.quote(mk))["merker"]) == 12)
    forste = kall("/api/merke?key=" + urllib.parse.quote(mk))["merker"][0]["id"]
    sl = kall("/api/merke/slett", {"key": mk, "id": forste})
    sjekk("merker: slett fjerner ett merke, et ukjent merke gir feil",
          sl.get("status") == "done" and sl.get("antall") == 11 and kall("/api/merke/slett", {"key": mk, "id": forste}).get("status") == "error")
    for m in kall("/api/merke?key=" + urllib.parse.quote(mk))["merker"]:
        kall("/api/merke/slett", {"key": mk, "id": m["id"]})
    sjekk("merker: ryddet etter testen", kall("/api/merke?key=" + urllib.parse.quote(mk))["merker"] == [])
    r = kall("/api/reconnect", {})
    sjekk("koble til på nytt: hvert kort i bruk bindes på nytt", r.get("status") == "done" and bool(r.get("kort"))
          and all(k.get("ok") for k in r["kort"]), str(r))
    etter_ = kall("/api/status")
    sjekk("koble til på nytt: samme kort er oppe og hovedkortet er det samme",
          sorted(k["ip"] for k in etter_.get("kort", [])) == sorted(k["ip"] for k in for_.get("kort", []))
          and etter_.get("local_address") == for_.get("local_address"), str(etter_.get("kort")))
    sv = kall("/api/svar", {"adresser": ["127.0.0.2", "127.0.0.3"]})
    sjekk("svarer nå: kjente enheter som svarer blir funnet", sv.get("svar") == {"127.0.0.2": True, "127.0.0.3": True}, str(sv))
    ib = kall("/api/identitet-batch", {"enheter": [{"address": "127.0.0.20", "device_instance": 7001}, {"address": "127.0.0.99", "device_instance": 1}]})
    sjekk("identitet for ukjente enheter: svarer, og en enhet som ikke svarer gir ikke feil",
          ib.get("status") == "done" and isinstance(ib.get("identitet"), dict) and "127.0.0.99" not in ib["identitet"], str(ib))


def flere_kort():
    """Two adapters at once: each address is sent from its own, scans on
    different adapters run side by side, and changing the main adapter leaves
    the others (and the devices read through them) alone. The second adapter is
    127.0.0.7, which the test server is allowed to bind."""
    forst = kall("/api/status")
    sjekk("flere kort: starter med ett kort", len(forst.get("kort", [])) == 1, str(forst.get("kort")))

    def skann(omr, via):
        return kall("/api/scan", {"subnet": omr, "mode": "unicast_sweep", "thorough": False,
                                  "per_host_timeout": 1.0, "concurrency": 8, "via": via})["job_id"]

    # Two scans started together, each out of its own adapter.
    t0 = time.time()
    a, b = skann("127.0.0.2-4", "127.0.0.1"), skann("127.0.0.6", "127.0.0.7")
    ja, jb = vent_jobb(a), vent_jobb(b)
    ra, rb = ja.get("result") or {}, jb.get("result") or {}
    sjekk("flere kort: to skann samtidig, hver ut av sitt kort",
          ra.get("count") == 3 and rb.get("count") == 1
          and (ra.get("via") or {}).get("ip") == "127.0.0.1" and (rb.get("via") or {}).get("ip") == "127.0.0.7",
          f"{ra.get('count')}+{rb.get('count')} via {(ra.get('via') or {}).get('ip')}/{(rb.get('via') or {}).get('ip')}")

    st = kall("/api/status")
    ips = {k["ip"] for k in st.get("kort", [])}
    sjekk("flere kort: status lister begge kortene og hvilket som leser hvilken enhet",
          ips == {"127.0.0.1", "127.0.0.7"} and st["via"].get("127.0.0.6") == "127.0.0.7"
          and st["via"].get("127.0.0.3") == "127.0.0.1", f"{sorted(ips)} {st.get('via')}")

    # One poll, two devices, two adapters.
    p = kall("/api/poll", {"targets": {"127.0.0.6": ["analog-input,1"], "127.0.0.3": ["analog-input,1"]}})
    v = p.get("values") or {}
    sjekk("flere kort: ett poll leser begge enhetene hver via sitt kort",
          "analog-input,1" in v.get("127.0.0.6", {}) and "analog-input,1" in v.get("127.0.0.3", {}), str(v))
    rader = kall("/api/trafikk")["rader"]
    k6 = {r["kort"] for r in rader if r["til"].startswith("127.0.0.6") and r["n"] > 0 and r["svar"] != "sendt"}
    k3 = {r["kort"] for r in rader if r["til"].startswith("127.0.0.3") and r["svar"] != "sendt"}
    sjekk("flere kort: trafikkloggen viser kortet per forespørsel",
          "127.0.0.7" in k6 and "127.0.0.1" in k3 and "127.0.0.7" not in k3, f"{k6} / {k3}")

    # The main adapter changes; nothing else does.
    r1 = kall("/api/start", {"local_address": "127.0.0.7/8"})
    st = kall("/api/status")
    p = kall("/api/poll", {"targets": {"127.0.0.3": ["analog-input,1"]}})
    sjekk("flere kort: nytt hovedkort slipper de andre og enhetene beholder sitt kort",
          r1.get("status") == "done" and st["local_address"].startswith("127.0.0.7")
          and len(st["kort"]) == 2 and "analog-input,1" in (p.get("values") or {}).get("127.0.0.3", {}),
          f"{r1.get('status')} {st.get('local_address')} {len(st.get('kort', []))}")
    kall("/api/start", {"local_address": "127.0.0.1/8"})
    st = kall("/api/status")
    sjekk("flere kort: tilbake til første kort", st["local_address"].startswith("127.0.0.1")
          and any(k["primary"] and k["ip"] == "127.0.0.1" for k in st["kort"]))


def simulator():
    """A site run as devices on this PC: started from a snapshot, scanned and
    read like the real thing, written and released, never remembered as a site,
    and gone when stopped."""
    def punkt(nr, typ, navn, v, enhet=None, tekst=None, besk=""):
        d = {"objid": f"{typ},{nr}", "type": typ, "instance": nr, "name": navn, "description": besk, "value": v}
        if enhet:
            d["units"] = enhet
        if tekst:
            d["state_text"] = tekst
        return d

    a = {"address": "10.0.0.1", "device_instance": 7001, "object_name": "SIM-A", "vendor_name": "Beckhoff",
         "vendor_id": 15, "punkter": [
             punkt(0, "analog-input", "DE.320.043.RT401", 21.5, "degrees-celsius", besk="Romtemp"),
             punkt(1, "analog-value", "DE.320.043.RT401-SP", 21.0, "degrees-celsius", besk="Settpunkt"),
             punkt(2, "analog-output", "DE.320.043.SB401", 40.0, "percent", besk="Ventil"),
             punkt(3, "binary-value", "SYSTEM.OU001_HB", "active", tekst=["Av", "På"]),
             punkt(4, "multi-state-value", "DE.MODE", 2, tekst=["Av", "Auto", "Hand"], besk="Drift"),
             punkt(0, "schedule", "Ukeprogram", None)]}
    b = {"address": "10.0.0.2", "device_instance": 7002, "object_name": "SIM-B",
         "punkter": [punkt(0, "analog-input", "B_T1", 5.0, "degrees-celsius")]}
    r = kall("/api/sim/start", {"navn": "Test", "enheter": [a, b], "pendling": True, "periode": 6, "fra": 20})
    sjekk("simulator: starter fra et øyeblikksbilde og gir området å skanne",
          r.get("status") == "done" and r.get("omrade") == "127.0.0.20-21" and len(r.get("enheter", [])) == 2, str(r)[:200])
    ifs = [i["interface"] for i in kall("/api/interfaces").get("interfaces", [])]
    sjekk("simulator: loopback er et kort mens den går", "Simulator" in ifs, str(ifs))

    j = vent_jobb(kall("/api/scan", {"subnet": "127.0.0.20-21", "mode": "unicast_sweep", "thorough": False,
                                      "per_host_timeout": 1.0, "concurrency": 4, "via": "127.0.0.1"})["job_id"])
    funnet = sorted(d["device_instance"] for d in (j.get("result") or {}).get("devices", []))
    sjekk("simulator: skann finner enhetene med riktig instans", funnet == [7001, 7002], str(funnet))

    j = vent_jobb(kall("/api/device/points", {"address": "127.0.0.20", "device_instance": 7001})["job_id"])
    pts = {p["name"]: p for p in (j.get("result") or {}).get("points", [])}
    sjekk("simulator: punktene har navn, beskrivelse og enhet fra bildet",
          pts.get("DE.320.043.RT401", {}).get("description") == "Romtemp"
          and pts.get("DE.320.043.RT401", {}).get("units") == "degrees-celsius"
          and "DE.MODE" in pts and "Ukeprogram" not in pts, str(sorted(pts))[:200])

    # The loop swings on purpose: the room sensor moves.
    vals = []
    for _ in range(14):
        p = kall("/api/poll", {"targets": {"127.0.0.20": ["analog-input,0"]}})
        v = ((p.get("values") or {}).get("127.0.0.20") or {}).get("analog-input,0")
        if isinstance(v, (int, float)):
            vals.append(v)
        time.sleep(0.7)
    sjekk("simulator: sløyfa pendler, måleverdien beveger seg", len(vals) > 8 and max(vals) - min(vals) > 0.5,
          f"{len(vals)} verdier, spenn {round(max(vals) - min(vals), 2) if vals else '-'}")

    w = kall("/api/write", {"address": "127.0.0.20", "objid": "analog-value,1", "value": 23.5, "priority": 8})
    p = kall("/api/poll", {"targets": {"127.0.0.20": ["analog-value,1"]}})
    skrevet = ((p.get("values") or {}).get("127.0.0.20") or {}).get("analog-value,1")
    kall("/api/write", {"address": "127.0.0.20", "objid": "analog-value,1", "priority": 8, "release": True})
    time.sleep(0.6)
    p = kall("/api/poll", {"targets": {"127.0.0.20": ["analog-value,1"]}})
    tilbake = ((p.get("values") or {}).get("127.0.0.20") or {}).get("analog-value,1")
    sjekk("simulator: skriving og frigjøring virker som mot et anlegg",
          w.get("status") == "done" and skrevet == 23.5 and tilbake == 21.0, f"{skrevet} -> {tilbake}")

    kall("/api/write", {"address": "127.0.0.20", "objid": "analog-value,1", "value": 22.0, "priority": 8})
    mine = [o for o in kall("/api/mine").get("overstyrt", []) if str(o.get("address")).startswith("127.0.0.2")]
    sjekk("simulator: det som skrives dit står ikke igjen som overstyrt anlegg", not mine, str(mine))
    sk = kall("/api/sites", {"ranges": ["127.0.0.20-21"], "devices": [{"address": "127.0.0.20", "device_instance": 7001, "object_name": "SIM-A"}]})
    sjekk("simulator: huskes ikke som et anlegg", sk.get("status") == "skip", str(sk))

    lagret = kall("/api/sim").get("filer", [])
    kall("/api/sim/stopp", {})
    st = kall("/api/sim")
    ifs = [i["interface"] for i in kall("/api/interfaces").get("interfaces", [])]
    sjekk("simulator: stopper, og loopback er ikke lenger et kort", not st.get("kjorer") and "Simulator" not in ifs, f"{st.get('kjorer')} {ifs}")

    # A saved simulation starts again without the plant.
    r2 = kall("/api/sim/start", {"fil": lagret[0]["fil"], "fra": 30}) if lagret else {}
    j = {}
    for _forsok in range(6 if r2.get("status") == "done" else 0):   # en simulering som nettopp er startet kan bruke et øyeblikk før den svarer
        j = vent_jobb(kall("/api/scan", {"subnet": "127.0.0.30-31", "mode": "unicast_sweep", "thorough": False,
                                         "per_host_timeout": 1.0, "concurrency": 4, "via": "127.0.0.1"})["job_id"])
        if (j.get("result") or {}).get("count") == 2:
            break
        time.sleep(2.5)
    sjekk("simulator: en lagret simulering starter igjen uten anlegget",
          r2.get("status") == "done" and (j.get("result") or {}).get("count") == 2, str(r2)[:150])
    kall("/api/sim/stopp", {})
    if lagret:
        kall("/api/sim/slett", {"fil": lagret[0]["fil"]})


def lagring_samtidig():
    """What NABE keeps on the PC: saved from two places at once, and found damaged after a power cut."""
    from concurrent.futures import ThreadPoolExecutor
    for sti in ("/api/arbeidsliste", "/api/laering", "/api/punktlogg"):
        nokkel = "selvtest samtidig"
        with ThreadPoolExecutor(8) as ex:
            svar = list(ex.map(lambda i: kall(sti, {"nokkel": nokkel, "data": {"i": i, "x": "a" * (i % 5 * 9000)}}), range(60)))
        lest = kall(sti + "?nokkel=" + urllib.parse.quote(nokkel)).get("data") or {}
        nei = [x for x in svar if x.get("status") != "done"]
        sjekk(f"lagring: {sti.rsplit('/', 1)[1]} lagret mange ganger samtidig går bra hver gang, og fila er hel", not nei and lest.get("i") in range(60), str(nei[:2]) + str(lest)[:60])
    import nabe_modbus as nmb
    with tempfile.TemporaryDirectory() as d:
        fil = Path(d) / "a.json"
        nmb.skriv_hel(fil, '{"a": 1}')
        ekte = os.replace
        try:
            os.replace = lambda *a: (_ for _ in ()).throw(OSError(28, "No space left on device"))
            try:
                nmb.skriv_hel(fil, '{"a": 2}')
                sa = ""
            except OSError as e:
                sa = str(e)
        finally:
            os.replace = ekte
        sjekk("lagring: er disken full, sies det, det gamle står, og ingen halve filer blir liggende", "space" in sa and fil.read_text() == '{"a": 1}' and len(os.listdir(d)) == 1, f"{sa} {os.listdir(d)}")


def ur_urort():
    """A list is written whole. What was not touched is sent back as the very bytes that stood there, also what NABE has no words for, and
    nothing is written when what stands there cannot be read."""
    from bacpypes3.object import ScheduleObject, CalendarObject
    from bacpypes3.basetypes import (CalendarEntry, DailySchedule, DateRange, SpecialEvent, SpecialEventPeriod, TimeValue, WeekNDay)
    from bacpypes3.primitivedata import Null, Real, Unsigned
    from bacpypes3.basetypes import PriorityValue
    import bacnet_core as bc
    alt = Date((255, 255, 255, 255))
    tv = lambda t, v: TimeValue(time=Time(t), value=Null(()) if v is None else Real(v))
    dato = lambda *d: CalendarEntry(date=Date(d))
    poster = [dato(255, 255, 255, 1), dato(255, 5, 17, 3), dato(126, 5, 17, 255), CalendarEntry(dateRange=DateRange(startDate=Date((126, 1, 1, 4)), endDate=Date((126, 1, 9, 255)))),
              CalendarEntry(weekNDay=WeekNDay(bytes([255, 9, 255]))), dato(130, 12, 24, 2)]
    unntak = lambda: [SpecialEvent(period=SpecialEventPeriod(calendarEntry=p), listOfTimeValues=[tv((0, 0, 0, 0), 1.0), tv((23, 59, 59, 99), None)], eventPriority=5 + i) for i, p in enumerate(poster)]
    uke = lambda: [DailySchedule(daySchedule=[tv((6, 0, 30, 0), 21.5), tv((23, 59, 59, 99), 1.0)]) for _ in range(7)]
    her = {}

    def bygg():
        app = her["app"] = NormalApplication(DeviceObject(objectIdentifier=("device", 9121), objectName="SIM-URORT", vendorIdentifier=999, maxApduLengthAccepted=1476,
                                                          segmentationSupported="noSegmentation", vendorName="NABE Simulator"), IPv4Address("127.0.0.99/8"))
        her["kal"] = CalendarObject(objectIdentifier=("calendar", 1), objectName="FERIE", presentValue=False, dateList=list(poster))
        her["ur"] = ScheduleObject(objectIdentifier=("schedule", 1), objectName="UR", presentValue=Real(1.0), weeklySchedule=uke(), exceptionSchedule=unntak(),
                                   effectivePeriod=DateRange(startDate=alt, endDate=alt), scheduleDefault=Real(1.0), priorityForWriting=10)
        app.add_object(her["kal"]); app.add_object(her["ur"])
        les0 = app.do_ReadPropertyRequest

        async def les_(apdu):
            if not her.get("stum"):
                await les0(apdu)
        app.do_ReadPropertyRequest = les_
    i_loop(bygg)
    A, B = {"address": "127.0.0.99", "objid": "schedule,1", "instans": 9121}, {"address": "127.0.0.99", "objid": "calendar,1", "instans": 9121}
    raa = lambda l: [[(int(t.tag_class), int(t.tag_number), bytes(t.tag_data or b"")) for t in x.encode()] for x in l]
    som_siden = lambda x: json.loads(json.dumps(x).replace("1.0", "1"))          # JavaScript has one kind of number
    try:
        ur, kal, u0, w0, k0 = her["ur"], her["kal"], raa(unntak()), raa(uke()), raa(poster)
        d = som_siden(kall("/api/schedule/detail", {**A, "kalendere": ["calendar,1"]}))
        u = d["unntak"]
        sjekk("ur: «hver mandag» leses som hver mandag, ikke som alle dager", u[0].get("type") == "monster" and u[0].get("ukedag") == 1 and u[1].get("ukedag") == 3, str(u[:2]))
        u[5]["prioritet"] = 16
        r = kall("/api/schedule/exceptions/write", {**A, "unntak": u})
        n = raa(ur.exceptionSchedule)
        sjekk("ur: endres ett unntak, sendes de andre tilbake akkurat som de sto", r.get("status") == "done" and n[:5] == u0[:5] and n[5] != u0[5], f"{r} {[a == b for a, b in zip(n, u0)]}")
        k = d["kalendere"][0]["datoer"]
        del k[5]
        r = kall("/api/calendar/write", {**B, "datoer": k})
        sjekk("ur: tas én dato ut av kalenderen, står resten som før", r.get("status") == "done" and raa(kal.dateList) == k0[:5], f"{r} {k}")
        dager = [[{"time": "06:00:30", "value": "21.5"}, {"time": "23:59:59", "value": "1"}] for _ in range(7)]
        dager[2] = [{"time": "10:00", "value": "20"}, {"time": "7:00", "value": "21.5"}, {"time": "23:59:59", "value": None}]
        r = kall("/api/schedule/write", {**A, "dager": dager})
        n = raa(ur.weeklySchedule)
        t = [tuple(x.time) for x in ur.weeklySchedule[2].daySchedule]
        sjekk("ur: endres én ukedag, sendes de seks andre tilbake akkurat som de sto", r.get("status") == "done" and [a == b for a, b in zip(n, w0)] == [True, True, False, True, True, True, True]
              and t == [(7, 0, 0, 0), (10, 0, 0, 0), (23, 59, 59, 0)], f"{r} {[a == b for a, b in zip(n, w0)]} {t}")
        # Two people with the same schedule open: the last one to save is told, and nothing of the first one's is lost
        d2 = som_siden(kall("/api/schedule/detail", {**A, "kalendere": ["calendar,1"]}))
        lest_uke = [[dict(e) for e in x] for x in dager]
        lest_uke[2] = [{"time": "07:00", "value": 21.5}, {"time": "10:00", "value": 20}, {"time": "23:59:59", "value": None}]
        ur.exceptionSchedule, kal.dateList = list(ur.exceptionSchedule)[:-1], list(kal.dateList)[:-1]
        ur.weeklySchedule = list(ur.weeklySchedule)[:6] + [DailySchedule(daySchedule=[])]
        staar = raa(ur.exceptionSchedule), raa(kal.dateList), raa(ur.weeklySchedule)
        svar = [kall("/api/schedule/period/write", {**A, "fra": "2026-01-01", "til": "2026-12-31", "lest": {"fra": "2025-01-01", "til": "2025-12-31"}}),
                kall("/api/schedule/exceptions/write", {**A, "unntak": [], "lest": d2["unntak"]}), kall("/api/calendar/write", {**B, "datoer": [], "lest": d2["kalendere"][0]["datoer"]}),
                kall("/api/schedule/write", {**A, "dager": [[] for _ in range(7)], "lest": lest_uke})]
        sjekk("ur: har noen andre lagret siden det ble lest, sies det, og ingenting skrives", all(x.get("endret") and x.get("error") for x in svar)
              and staar == (raa(ur.exceptionSchedule), raa(kal.dateList), raa(ur.weeklySchedule)), str(svar))
        lest_uke[6] = []
        r = kall("/api/schedule/write", {**A, "dager": lest_uke[:5] + [[], []], "lest": lest_uke})
        sjekk("ur: og er det som det ble lest, går lagringen som før", r.get("status") == "done" and not ur.weeklySchedule[5].daySchedule, str(r))
        her["stum"] = True
        foer = raa(ur.weeklySchedule)
        dager[0] = []
        r = kall("/api/schedule/write", {"address": A["address"], "objid": "schedule,1", "dager": dager}, timeout=60)
        sjekk("ur: når det som står der ikke lar seg lese, skrives ingenting", r.get("status") == "error" and r.get("error") and raa(ur.weeklySchedule) == foer, str(r))
        # What kind of value a schedule holds is read from the entries that hold one. "Let go" holds none.
        her["stum"] = False
        skriv = lambda v: kall("/api/schedule/write", {**A, "dager": [[{"time": "05:00", "value": v}]] + [[] for _ in range(6)]})
        slag = lambda: type(ur.weeklySchedule[0].daySchedule[0].value.get_value()).__name__
        ur.weeklySchedule = [DailySchedule(daySchedule=[tv((5, 0, 0, 0), None), tv((6, 0, 0, 0), 20.0)]) for _ in range(7)]
        r = skriv("21,5")
        sjekk("ur: begynner uka med «slipp», skrives verdien likevel som den typen uret har, og komma er et desimaltegn",
              r.get("status") == "done" and slag() == "Real" and float(ur.weeklySchedule[0].daySchedule[0].value.get_value()) == 21.5, f"{r} {slag()}")
        ur.weeklySchedule, ur.exceptionSchedule = [DailySchedule(daySchedule=[]) for _ in range(7)], []
        ur.scheduleDefault = Unsigned(1)
        r1, r2 = skriv("21.5"), skriv("nan")
        tomt = all(not d.daySchedule for d in ur.weeklySchedule)
        sjekk("ur: en verdi som ikke passer, blir ikke rundet av og skrevet", tomt and all(x.get("status") == "error" and "passer ikke" in x["error"] for x in (r1, r2)), f"{r1} {r2}")
        plasser = bc.serialize_priority_array([PriorityValue(null=()), PriorityValue(real=Real(float("nan"))), PriorityValue(time=Time((7, 0, 0, 0))), PriorityValue(real=Real(2.0))])
        sjekk("prioriteter: en plass som holdes av noe som ikke er et tall, er ikke ledig", plasser == [None, "NaN", "07:00", 2.0], str(plasser))
    finally:
        i_loop(lambda: her["app"].close())


def ur_og_inn():
    """Exceptions, calendars and the effective period; the extra EDE properties; devices typed in by hand; COV increment;
    Structured View; the shareable site file; the simulator's profiles, alarms and network mode."""
    from bacpypes3.object import ScheduleObject, CalendarObject, StructuredViewObject
    from bacpypes3.basetypes import DailySchedule, TimeValue, DateRange, DeviceObjectReference
    from bacpypes3.primitivedata import Unsigned
    holder = {}

    def bygg():
        dev = DeviceObject(objectIdentifier=("device", 9109), objectName="SIM-UR", vendorIdentifier=999, maxApduLengthAccepted=1476,
                           segmentationSupported="noSegmentation", vendorName="NABE Simulator")
        a = NormalApplication(dev, IPv4Address("127.0.0.9/8"))
        uke = [DailySchedule(daySchedule=[TimeValue(time=Time((7, 0, 0, 0)), value=Unsigned(2))]) for _ in range(7)]
        a.add_object(CalendarObject(objectIdentifier=("calendar", 1), objectName="FERIE", presentValue=False, dateList=[]))
        a.add_object(ScheduleObject(objectIdentifier=("schedule", 1), objectName="UR1", presentValue=Unsigned(1), weeklySchedule=uke,
                                    exceptionSchedule=[], effectivePeriod=DateRange(startDate=Date((255, 255, 255, 255)), endDate=Date((255, 255, 255, 255))),
                                    scheduleDefault=Unsigned(1), priorityForWriting=10))
        a.add_object(StructuredViewObject(objectIdentifier=("structured-view", 1), objectName="ANLEGG",
                                          subordinateList=[DeviceObjectReference(objectIdentifier=("schedule", 1))],
                                          subordinateAnnotations=["Ur for aggregatet"]))
        holder["app"] = a
    i_loop(bygg)
    time.sleep(0.5)
    A = "127.0.0.9"
    try:
        r = kall("/api/schedule/exceptions/write", {"address": A, "objid": "schedule,1", "unntak": [
            {"type": "dato", "dato": "2030-12-24", "prioritet": 5, "tider": [{"time": "00:00", "value": 1}]},
            {"type": "kalender", "kalender": "calendar,1", "prioritet": 8, "tider": [{"time": "10:00", "value": 3}]}]})
        k = kall("/api/calendar/write", {"address": A, "objid": "calendar,1", "datoer": [{"type": "dato", "dato": "*-05-17"}]})
        d = kall("/api/schedule/detail", {"address": A, "objid": "schedule,1", "kalendere": ["calendar,1"]})
        sjekk("ur: unntak og kalender skrives og leses tilbake",
              r.get("status") == "done" and k.get("status") == "done" and [u.get("type") for u in d.get("unntak", [])] == ["dato", "kalender"]
              and (d.get("kalendere") or [{}])[0].get("datoer", [{}])[0].get("dato") == "*-05-17", f"{r} {k} {str(d)[:200]}")
        h = kall("/api/schedule/helligdager?aar=2027")
        sjekk("ur: norske helligdager, første påskedag 2027 er 28. mars", "2027-03-28" in json.dumps(h), str(h)[:150])

        v = kall("/api/device/views", {"address": A, "device_instance": 9109})
        barn = ((v.get("visninger") or {}).get("structured-view,1") or {}).get("barn") or [{}]
        sjekk("struktur: Structured View gir mapper med innhold", barn[0].get("objid") == "schedule,1" and barn[0].get("notat") == "Ur for aggregatet", str(v)[:200])

        c = kall("/api/device/check", {"enheter": [{"address": A, "device_instance": 9109}, {"address": "127.0.0.2"},
                                                   {"address": "127.0.0.99", "device_instance": 5}]})
        e = c.get("enheter") or [{}, {}, {}]
        sjekk("legg inn: den som svarer får navn, den stille merkes",
              e[0].get("svarer") and e[0].get("object_name") == "SIM-UR" and e[1].get("device_instance") == 9001 and not e[2].get("svarer"), str(c)[:250])

        key = kall("/api/sites", {"ranges": ["10.99.0.0/24"], "devices": [{"address": "10.99.0.5", "device_instance": 11, "object_name": "AS01"}], "name": "Prøvebygget"}).get("key")
        fil = kall("/api/anlegg/fil?key=10.99.0.0/24")
        data = fil.get("data") or {}
        data.get("site", {}).get("enheter", []).append({"address": "10.99.0.6", "device_instance": 12, "object_name": "AS02"})
        data.get("site", {})["navn"] = "Kollegaens navn"
        inn = kall("/api/anlegg/fil", {"data": data})
        stygg = kall("/api/anlegg/fil", {"data": {"hei": 1}})
        sjekk("anleggsfil: legger til uten å skrive over eget navn",
              key and inn.get("nye_enheter") == 1 and inn.get("navn") == "Prøvebygget" and stygg.get("status") == "error"
              and "lokal" not in data.get("site", {}), f"{inn} {stygg}")
    finally:
        i_loop(holder["app"].close)

    snap = {"address": "10.0.0.7", "device_instance": 7100, "object_name": "AGG", "punkter": [
        {"objid": "analog-input,1", "type": "analog-input", "instance": 1, "name": "RT900", "value": 4.0, "units": "degrees-celsius"},
        {"objid": "analog-input,2", "type": "analog-input", "instance": 2, "name": "RT401", "value": 20.0, "units": "degrees-celsius"},
        {"objid": "analog-value,3", "type": "analog-value", "instance": 3, "name": "SP", "value": 21.0, "units": "degrees-celsius"}]}
    kall("/api/start", {"local_address": "127.0.0.1/8"})   # a fresh socket, as after the tests above
    r = kall("/api/sim/start", {"navn": "Styr", "enheter": [snap], "fra": 40})
    try:
        S_ = "127.0.0.40"
        for forsok in range(8):   # a simulator that has just started takes a moment to answer
            j = vent_jobb(kall("/api/scan", {"subnet": S_, "mode": "unicast_sweep", "thorough": False, "per_host_timeout": 1.5,
                                             "concurrency": 2, "via": "127.0.0.1"})["job_id"])
            if (j.get("result") or {}).get("count"):
                break
            time.sleep(2.5)
        print(f"        (simulatoren svarte på forsøk {forsok + 1})", flush=True)
        kall("/api/sim/styr", {"fart": 20, "ute": -10})
        kall("/api/sim/styr", {"address": S_, "objid": "analog-input,1", "punkt": {"profil": "utekomp", "kurve": [[-20, 60], [0, 40]]}})
        s = kall("/api/sim/styr", {"address": S_, "objid": "analog-input,2", "punkt": {"profil": "fast", "verdi": 33, "tilstand": "alarm"}})
        feil = kall("/api/sim/styr", {"address": "10.1.1.1", "objid": "analog-input,1", "punkt": {"tilstand": "feil"}})
        time.sleep(3)
        v = (kall("/api/poll", {"targets": {S_: ["analog-input,1", "analog-input,2"]}}).get("values") or {}).get(S_) or {}
        sjekk("simulator: utekompensert kurve og fast verdi slår inn",
              r.get("status") == "done" and s.get("status") == "done" and v.get("analog-input,1") == 50 and v.get("analog-input,2") == 33, f"{r.get('status')} {v}")
        sjekk("simulator: bare simulerte enheter kan styres", feil.get("status") == "error", str(feil))
        o = kall("/api/device/ede", {"address": S_, "device_instance": 7100, "objids": ["analog-value,3"]})
        foer = ((o.get("punkter") or {}).get("analog-value,3") or {}).get("covinc")
        w = kall("/api/write", {"address": S_, "objid": "analog-value,3", "prop": "cov-increment", "value": 0.7})
        o = kall("/api/device/ede", {"address": S_, "device_instance": 7100, "objids": ["analog-value,3"]})
        etterpaa = ((o.get("punkter") or {}).get("analog-value,3") or {}).get("covinc")
        sjekk("COV-inkrement: leses, skrives og leses tilbake", foer is not None and w.get("status") == "done" and abs((etterpaa or 0) - 0.7) < 0.001,
              f"{foer} -> {etterpaa} {w}")
    finally:
        kall("/api/sim/stopp", {})

    kort = [k["ip"] for k in kall("/api/interfaces").get("interfaces", []) if not k["ip"].startswith("127.")]
    daarlig = kall("/api/sim/start", {"enheter": [snap], "nett": "203.0.113.9"})
    sjekk("simulator: ukjent nettverkskort avvises", daarlig.get("status") == "error", str(daarlig)[:150])
    if kort:
        daarlig = kall("/api/sim/start", {"enheter": [snap], "nett": kort[0], "port": 47808})
        sjekk("simulator: kan ikke ta porten NABE bruker", daarlig.get("status") == "error", str(daarlig)[:150])


def udp_holdes_i_gang():
    """Windows ends the UDP read after one failed re-arming (a queued port-unreachable). With the fix in bacnet_core the next
    datagram still arrives; without it NABE would be deaf to every device until it connected again."""
    if sys.platform != "win32":
        return
    p = subprocess.run([sys.executable, "-I", "-c", 'import asyncio, sys\nsys.path.insert(0, %r)\nimport bacnet_core\nclass P(asyncio.DatagramProtocol):\n    def __init__(self): self.fikk = []\n    def datagram_received(self, d, a): self.fikk.append(d)\nasync def main():\n    loop = asyncio.get_running_loop()\n    t, p = await loop.create_datagram_endpoint(P, local_addr=("127.0.0.70", 47999))\n    t2, _ = await loop.create_datagram_endpoint(P, local_addr=("127.0.0.71", 47999))\n    orig, n = loop._proactor.recvfrom, [0]\n    def recvfrom(sock, nbytes, flags=0):\n        if n[0] == 0 and sock is t._sock:\n            n[0] = 1\n            raise ConnectionResetError(10054, "reset")\n        return orig(sock, nbytes, flags)\n    loop._proactor.recvfrom = recvfrom\n    for ord_ in (b"en", b"to"):\n        t2.sendto(ord_, ("127.0.0.70", 47999))\n        await asyncio.sleep(0.4)\n    print(p.fikk)\nasyncio.run(main())\n' % str(HER)], capture_output=True, text=True, timeout=30)
    sjekk("UDP: socketen lytter videre etter en feilet lesing", "[b'en', b'to']" in p.stdout, (p.stdout + p.stderr).strip()[-200:])
    # And with real ones: four thousand answers while sixteen thousand are sent to an address nobody listens on, as after a wide scan
    p = subprocess.run([sys.executable, "-I", "-c", """import asyncio, sys
sys.path.insert(0, %r)
import bacnet_core
class P(asyncio.DatagramProtocol):
    def __init__(self): self.fikk = 0
    def datagram_received(self, d, a): self.fikk += 1
async def main():
    loop = asyncio.get_running_loop()
    t, p = await loop.create_datagram_endpoint(P, local_addr=("127.0.0.76", 47999))
    t2, _ = await loop.create_datagram_endpoint(P, local_addr=("127.0.0.77", 47999))
    for _ in range(4000):
        for _ in range(4):
            t.sendto(b"x", ("127.0.0.78", 47999))
        t2.sendto(b"svar", ("127.0.0.76", 47999))
        await asyncio.sleep(0)
    await asyncio.sleep(0.5)
    print(p.fikk)
asyncio.run(main())
""" % str(HER)], capture_output=True, text=True, timeout=60)
    sjekk("UDP: svarene kommer fram selv om det sendes til adresser der ingen er", (p.stdout.strip() or "0").isdigit() and int(p.stdout.strip() or 0) >= 3900, (p.stdout + p.stderr).strip()[-200:])


def nyhetsbrev():
    import shutil
    import tempfile
    import nabe_nyhetsbrev as nb
    tmp = Path(tempfile.mkdtemp(prefix="nabe-nb-"))
    gammel = os.environ.get("NABE_NYHETSBREV_URL")
    skjema_gammel = nb.SKJEMA_URL
    sendt = []
    try:
        os.environ.pop("NABE_NYHETSBREV_URL", None)
        sjekk("nyhetsbrev: skjemaadressen som følger med er tjenestens, på https",
              skjema_gammel.startswith("https://buttondown.com/api/emails/embed-subscribe/"))
        nb.SKJEMA_URL = ""   # resten av testene gjelder en app uten oppsatt tjeneste
        sjekk("nyhetsbrev: uten oppsett vises ingenting", nb.status(tmp)["oppsatt"] is False)
        sjekk("nyhetsbrev: adresser kontrolleres",
              nb.gyldig("ola.nordmann@firma.no") and not any(nb.gyldig(x) for x in ("", "ola", "ola@", "ola@firma", "a b@c.no", "a@b.c", "<x>@y.no")))
        os.environ["NABE_NYHETSBREV_URL"] = "https://eksempel.test/skjema"
        sjekk("nyhetsbrev: med oppsett vises raden", nb.status(tmp)["oppsatt"] is True)

        def prov(epost, samtykke):
            try:
                nb.meld_paa(tmp, epost, samtykke, post=lambda url, e: sendt.append((url, e)))
                return ""
            except nb.Feil as e:
                return str(e)
        sjekk("nyhetsbrev: uten samtykke sendes ingenting", "samtykke" in prov("ola@firma.no", False) and not sendt)
        sjekk("nyhetsbrev: ugyldig adresse sendes ikke", prov("ola", True) != "" and not sendt)
        os.environ.pop("NABE_NYHETSBREV_URL")
        sjekk("nyhetsbrev: uten oppsatt tjeneste sendes ingenting", "ikke satt opp" in prov("ola@firma.no", True) and not sendt)
        os.environ["NABE_NYHETSBREV_URL"] = "http://usikker.test/skjema"
        sjekk("nyhetsbrev: bare https godtas", "ikke satt opp" in prov("ola@firma.no", True) and not sendt)
        os.environ["NABE_NYHETSBREV_URL"] = "https://eksempel.test/skjema"
        sjekk("nyhetsbrev: med samtykke sendes adressen til tjenesten, og bare dit",
              prov("  ola@firma.no ", True) == "" and sendt == [("https://eksempel.test/skjema", "ola@firma.no")], str(sendt))
        s = nb.status(tmp)
        sjekk("nyhetsbrev: adressen vises maskert og huskes", s["paameldt"] and s["epost"] == "ol***@firma.no", str(s))
        sjekk("nyhetsbrev: adressen kan fjernes her", nb.glem(tmp)["paameldt"] is False)

        def feiler(url, e):
            raise OSError("nede")
        try:
            nb.meld_paa(tmp, "ola@firma.no", True, post=feiler)
            ok = False
        except nb.Feil:
            ok = True
        sjekk("nyhetsbrev: feiler tjenesten, lagres ingenting", ok and not nb.status(tmp)["paameldt"])
    finally:
        nb.SKJEMA_URL = skjema_gammel
        if gammel is None:
            os.environ.pop("NABE_NYHETSBREV_URL", None)
        else:
            os.environ["NABE_NYHETSBREV_URL"] = gammel
        shutil.rmtree(tmp, ignore_errors=True)
    # Selve brevet: punktene kommer med, tegn som ødelegger HTML slippes ikke gjennom, testmerking og logo-vedlegg
    # følger testflagget, og et ekte brev har avmeldingslenken fra tjenesten.
    import lag_nyhetsbrev as ln
    punkter = [["Første <b>punkt</b> & mer", "First <b>point</b>"], ["Andre", "Second"]]
    ekte = ln.brev("9.9", punkter, ln.LOGO_URL, False, "{{ unsubscribe_url }}")
    prove = ln.brev("9.9", punkter, "cid:att0", True)
    sjekk("nyhetsbrev: brevet har begge språk og alle punkter",
          all(x in ekte for x in ("Første", "Andre", "First", "Second", "Nytt i denne versjonen", "What is new")))
    sjekk("nyhetsbrev: HTML i punktene vises som tekst", "<b>punkt</b>" not in ekte and "&lt;b&gt;punkt&lt;/b&gt;" in ekte)
    sjekk("nyhetsbrev: ekte brev har logo fra nett og avmeldingslenke, uten testmerking",
          ln.LOGO_URL in ekte and "{{ unsubscribe_url }}" in ekte and "testutsendelse" not in ekte)
    sjekk("nyhetsbrev: testbrev har testmerking og logo som vedlegg", "testutsendelse" in prove and "cid:att0" in prove)
    sjekk("nyhetsbrev: ren tekst har punktene og knappen", all(x in ln.tekstbrev("9.9", punkter, "x", False) for x in ("01  Første", "02  Andre", "v9.9")))
    sjekk("nyhetsbrev: den offisielle adressen står i bunnteksten", ln.KONTAKT in ekte and f"mailto:{ln.KONTAKT}" in ekte),
    # Utkastet i Buttondown: lages én gang, aldri to med samme emne, og uten nøkkel skjer ingenting.
    import nabe_nyhetsbrev_send as ns
    kall = []
    lager = []

    def falsk(metode, url, nokkel, data=None):
        kall.append((metode, url, data))
        if metode == "GET":
            return {"results": list(lager), "next": None}
        if metode == "PATCH":
            for e in lager:
                if url.endswith("/" + e["id"]):
                    e["status"] = data["status"]
                    return dict(e)
            return {}
        lager.append({"id": "em_" + str(len(lager) + 1), "subject": data["subject"], "status": data["status"]})
        return dict(lager[-1])
    ekte_kall = ns._kall
    ns._kall = falsk
    try:
        a = ns.lag_utkast("9.9", punkter, "nokkel")
        b = ns.lag_utkast("9.9", punkter, "nokkel")
        sjekk("nyhetsbrev: utkastet lages som utkast, ikke som utsendelse",
              a["ny"] and [k[2]["status"] for k in kall if k[0] == "POST"] == ["draft"])
        sjekk("nyhetsbrev: finnes det fra før, lages det ikke et nytt", b["ny"] is False and len([k for k in kall if k[0] == "POST"]) == 1)
        sjekk("nyhetsbrev: uten send-flagget sendes ingenting", not [k for k in kall if k[0] == "PATCH"] and not a["sendt"])
        c = ns.lag_utkast("9.8", punkter, "nokkel", send=True)
        d = ns.lag_utkast("9.8", punkter, "nokkel", send=True)
        patcher = [k for k in kall if k[0] == "PATCH"]
        sjekk("nyhetsbrev: med send-flagget settes brevet til utsendelse", c["sendt"] and len(patcher) == 1
              and patcher[0][2] == {"status": "about_to_send"})
        sjekk("nyhetsbrev: et brev som allerede er sendt sendes ikke igjen", d["sendt"] is False and len([k for k in kall if k[0] == "PATCH"]) == 1)
        e = ns.lag_utkast("9.9", punkter, "nokkel", send=True)   # utkastet fra før sendes når det ber om det
        sjekk("nyhetsbrev: et utkast som fantes fra før kan sendes etterpå", e["ny"] is False and e["sendt"] is True)
    finally:
        ns._kall = ekte_kall
    sjekk("nyhetsbrev: tre punkter er en liten utgivelse, fire er en stor",
          ns.er_stor([["a", "a"]] * 3) is False and ns.er_stor([["a", "a"]] * 4) is True and ns.STOR_GRENSE == 4)
    md = ns.markdown("9.9", punkter)
    sjekk("nyhetsbrev: Markdown-brevet har begge språk, nummerert liste og lenke til utgivelsen",
          "1. Første" in md and "1. First" in md and "releases/tag/v9.9" in md and not md.startswith("---"))
    gammel_nokkel = os.environ.pop("NABE_BUTTONDOWN_NOKKEL", None)
    gammel_fil = ns.NOKKELFIL
    ns.NOKKELFIL = Path(tempfile.gettempdir()) / "finnes-ikke-nabe.nokkel"
    try:
        try:
            ns.les_nokkel()
            ingen = False
        except ns.Feil:
            ingen = True
    finally:
        ns.NOKKELFIL = gammel_fil
        if gammel_nokkel is not None:
            os.environ["NABE_BUTTONDOWN_NOKKEL"] = gammel_nokkel
    sjekk("nyhetsbrev: uten nøkkel lages ingenting", ingen)
    sjekk("nyhetsbrev: logoen finnes i repoet", (ln.HER / "bilder" / "nabe-logo-nyhetsbrev.png").is_file())


def oppdatering():
    """Updating from inside the app: the signature decides. A file that does not
    verify, an old version, a path out of the folder, an app that is not the
    installed one: each stops with nothing changed."""
    import shutil, tempfile, zipfile
    sys.path.insert(0, str(HER))
    import nabe_oppdater as no
    import nabe_signatur as ns
    sjekk("oppdatering: Ed25519 stemmer med RFC 8032-testvektoren", ns._sjekk_rfc())
    sjekk("oppdatering: appen har en offentlig nøkkel å sjekke mot",
          len(ns.PUBLIKK_NOKKEL) == 64 and bytes.fromhex(ns.PUBLIKK_NOKKEL) != b"")

    h = os.urandom(32)
    off = ns.offentlig_fra(h).hex()
    tmp = Path(tempfile.mkdtemp(prefix="nabe-oppd-"))
    gammel_lokal = os.environ.get("LOCALAPPDATA")
    os.environ["LOCALAPPDATA"] = str(tmp / "lok")
    her = tmp / "lok" / "Programs" / "NABE"
    her.mkdir(parents=True)

    def lag_zip(navn, ekstra=None):
        z = tmp / navn
        with zipfile.ZipFile(z, "w") as f:
            f.writestr("Installer NABE.cmd", "@echo off")
            f.writestr(".nabe/installer.py", "print('x')")
            f.writestr(".nabe/python/pythonw.exe", "")
            if ekstra:
                f.writestr(ekstra, "ond")
        return z

    def kilde(z, sigdata, tag="v9.9", med_sig=True):
        (tmp / "sig.json").write_text(json.dumps(sigdata), encoding="utf-8")
        filer = {"zip": z, "sig": tmp / "sig.json"}
        assets = [{"name": no.ZIPNAVN, "browser_download_url": "zip"}]
        if med_sig:
            assets.append({"name": no.SIGNAVN, "browser_download_url": "sig"})
        hent = lambda url, timeout=10: {"tag_name": tag, "body": "- noe nytt", "assets": assets}

        def last(url, mal, **k):
            shutil.copy(filer[url], mal)
            return ns.sha256_fil(mal)
        return hent, last

    def kjor(z, sigdata, her_versjon="1.0", mappe=None, **kw):
        hent, last = kilde(z, sigdata, **kw)
        try:
            return no.oppdater(her_versjon, mappe or her, tmp / "arbeid", 1, hent_json=hent, last=last,
                               offentlig_hex=off, start=False), ""
        except no.Feil as e:
            return None, str(e)

    z1 = lag_zip("a.zip")
    sig1 = ns.lag_signatur(z1, "9.9", h)
    sha1 = ns.sha256_fil(z1)
    sjekk("oppdatering: riktig fil, versjon og nøkkel godkjennes", ns.sjekk_signatur(sig1, sha1, "9.9", off))
    sjekk("oppdatering: endret fil, annen versjon eller annen nøkkel avvises",
          not ns.sjekk_signatur(sig1, "0" * 64, "9.9", off) and not ns.sjekk_signatur(sig1, sha1, "9.8", off)
          and not ns.sjekk_signatur(sig1, sha1, "9.9", ns.offentlig_fra(os.urandom(32)).hex()))

    r, feil = kjor(z1, sig1)
    sjekk("oppdatering: en signert utgivelse lastes, sjekkes og pakkes ut",
          r is not None and (Path(r["mappe"]) / ".nabe" / "installer.py").is_file(), feil or str(r))
    # Uendret Python pakkes ikke ut på nytt (det er det meste av pakka), endret Python pakkes ut som før
    (her / "python").mkdir(exist_ok=True)
    (her / "python" / "pythonw.exe").write_bytes(b"")
    r, feil = kjor(z1, sig1)
    sjekk("oppdatering: uendret Python hoppes over, resten pakkes ut",
          r is not None and (Path(r["mappe"]) / ".nabe" / "installer.py").is_file() and not (Path(r["mappe"]) / ".nabe" / "python").exists(), feil or str(r))
    # Python skriver __pycache__ mens NABE kjører. Det gjør den ikke til en annen Python.
    (her / "python" / "__pycache__").mkdir()
    (her / "python" / "__pycache__" / "os.cpython-314.pyc").write_bytes(b"skrevet av Python")
    r, feil = kjor(z1, sig1)
    sjekk("oppdatering: __pycache__ gjør ikke Python til endret",
          r is not None and not (Path(r["mappe"]) / ".nabe" / "python").exists(), feil or str(r))
    shutil.rmtree(her / "python" / "__pycache__")
    (her / "python" / "pythonw.exe").write_bytes(b"annen")
    r, feil = kjor(z1, sig1)
    sjekk("oppdatering: endret Python pakkes ut hele",
          r is not None and (Path(r["mappe"]) / ".nabe" / "python" / "pythonw.exe").is_file(), feil or str(r))
    (her / "python" / "pythonw.exe").unlink()
    (her / "python").rmdir()
    z2 = lag_zip("b.zip", ekstra="ekstra.txt")
    r, feil = kjor(z2, sig1)
    sjekk("oppdatering: en fil som ikke er den signerte stoppes, og filen slettes",
          r is None and "ignatur" in feil and not (tmp / "arbeid" / "NABE-Installasjon-9.9.zip").exists(), feil)
    z3 = lag_zip("c.zip", ekstra="../ond.txt")
    r, feil = kjor(z3, ns.lag_signatur(z3, "9.9", h))
    sjekk("oppdatering: en filsti ut av mappa avvises selv med riktig signatur",
          r is None and "utenfor" in feil and not (tmp / "arbeid" / "ond.txt").exists() and not (tmp / "ond.txt").exists(), feil)
    r, feil = kjor(z1, sig1, her_versjon="9.9")
    sjekk("oppdatering: samme eller nyere versjon installeres ikke igjen", r is None and "nyeste" in feil, feil)
    r, feil = kjor(z1, sig1, mappe=tmp / "kilde")
    sjekk("oppdatering: en kopi som ikke er den installerte overskrives aldri", r is None and "installert" in feil, feil)
    r, feil = kjor(z1, sig1, med_sig=False)
    sjekk("oppdatering: en utgivelse uten signatur installeres ikke av appen", r is None and "signatur" in feil, feil)

    # Gamle pakker ryddes bort. Det ferske blir liggende (installasjonen kan kjøre derfra), og ukjente filer røres ikke.
    ry = tmp / "rydd"
    gamle = [ry / "NABE-Installasjon-1.0.zip", ry / "NABE-Installasjon.zip.sig", ry / "ut-1.0" / ".nabe" / "installer.py"]
    ferske = [ry / "NABE-Installasjon-2.0.zip", ry / "ut-2.0" / "installer.py", ry / "notat.txt"]
    for f in gamle + ferske:
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b"x" * 10)
    da = time.time() - 7200
    for f in gamle + [ry / "ut-1.0", ry / "notat.txt"]:
        os.utime(f, (da, da))
    antall = no.rydd(ry)
    sjekk("oppdatering: gamle pakker ryddes bort, ferske og ukjente filer blir liggende",
          antall == 3 and not any(f.exists() for f in gamle) and all(f.exists() for f in ferske), f"{antall}")
    sjekk("oppdatering: rydding uten mappe gjør ingenting", no.rydd(tmp / "finnes-ikke") == 0)

    if gammel_lokal is None:
        os.environ.pop("LOCALAPPDATA", None)
    else:
        os.environ["LOCALAPPDATA"] = gammel_lokal
    shutil.rmtree(tmp, ignore_errors=True)

    s = kall("/api/oppdatering")
    sjekk("oppdatering: serveren svarer, og en kopi fra kildemappa kan ikke oppdatere seg",
          s.get("status") == "done" and s.get("kanOppdatere") is False and bool(s.get("her")), str(s)[:150])
    sjekk("oppdatering: jobben melder hvor langt nedlastingen har kommet", "gjort" in s.get("jobb", {}) and "total" in s.get("jobb", {}), str(s.get("jobb")))
    sjekk("oppdatering: å starte i en kopi som ikke er installert gir en forklaring", kall("/api/oppdater", {}).get("status") == "error")

    # The installer waits for NABE to close, and does not install over one that is still open.
    if os.name == "nt":
        sys.path.insert(0, str(HER / "installasjon"))
        import installer as inst
        p = subprocess.Popen(["ping", "-n", "4", "127.0.0.1"], stdout=subprocess.DEVNULL)
        apen = inst.vent_paa_prosess(p.pid, 1)
        lukket = inst.vent_paa_prosess(p.pid, 20)
        sjekk("oppdatering: installasjonen venter på at NABE lukkes, og sier fra når den fortsatt er åpen",
              apen is False and lukket is True and inst.vent_paa_prosess(p.pid, 1) is True, f"{apen} {lukket}")
        # Kopieringen: uendret Python og __pycache__ røres ikke, det nye kommer på plass.
        rot = Path(tempfile.mkdtemp(prefix="nabe-kopi-"))
        def skriv(f, tekst):
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(tekst, encoding="utf-8")
        for base in (rot / "ny", rot / "inst"):
            skriv(base / "python" / "python314.dll", "dll")
            skriv(base / "python" / "Lib" / "os.py", "abc" if base.name == "ny" else "xyz")
        skriv(rot / "ny" / "app.js", "nytt")
        skriv(rot / "ny" / "js" / "a.js", "a")
        skriv(rot / "ny" / "__pycache__" / "server.cpython-314.pyc", "pyc")
        skriv(rot / "inst" / "app.js", "gammelt")
        n = inst.kopier_alt(rot / "ny", rot / "inst")
        sjekk("oppdatering: det nye kopieres, uendret Python og __pycache__ hoppes over",
              (rot / "inst" / "app.js").read_text() == "nytt" and (rot / "inst" / "js" / "a.js").is_file()
              and (rot / "inst" / "python" / "Lib" / "os.py").read_text() == "xyz"
              and not (rot / "inst" / "__pycache__").exists() and n == 2, f"{n} filer")
        skriv(rot / "ny" / "python" / "python314.dll", "ny dll")
        inst.kopier_alt(rot / "ny", rot / "inst")
        sjekk("oppdatering: endret Python kopieres",
              (rot / "inst" / "python" / "python314.dll").read_text() == "ny dll"
              and (rot / "inst" / "python" / "Lib" / "os.py").read_text() == "abc")
        shutil.rmtree(rot, ignore_errors=True)


def flagg():
    """A fault says why (the reliability behind it), an alarm says which state and
    value, and flags read again follow what the device says now, never taking a
    flag that could not be read for one that cleared."""
    j = vent_jobb(kall("/api/device/points", {"address": "127.0.0.6", "device_instance": 9004})["job_id"])
    pts = {p["objid"]: p for p in (j.get("result") or {}).get("points", [])}
    f, a = pts.get("analog-input,4", {}), pts.get("binary-input,5", {})
    sjekk("flagg: en fault får årsaken fra enhetens reliability",
          f.get("status") == ["fault"] and f.get("reliability") == "no-sensor", str(f)[:160])
    sjekk("flagg: en alarm får tilstand og alarmverdi fra enheten",
          a.get("status") == ["in-alarm"] and a.get("event_state") == "offnormal" and a.get("alarm_value") == "active", str(a)[:160])
    ok = pts.get("analog-input,1", {})
    sjekk("flagg: et punkt uten flagg får ingen årsak", ok.get("status") == [] and "reliability" not in ok, str(ok)[:120])

    ider = ["analog-input,4", "binary-input,5", "analog-input,1"]
    r = kall("/api/device/flagg", {"address": "127.0.0.6", "objids": ider}).get("flagg", {})
    sjekk("flagg: lest på nytt gir flagg og årsak",
          r.get("analog-input,4", {}).get("status") == ["fault"] and r["analog-input,4"].get("reliability") == "no-sensor"
          and r.get("binary-input,5", {}).get("status") == ["in-alarm"] and r.get("analog-input,1", {}).get("status") == []
          and all(x.get("lest") for x in r.values()), str(r)[:200])

    obj = APPS["127.0.0.6"].get_object_name("SIM-AVVIK_FEIL")
    i_loop(lambda: (setattr(obj, "statusFlags", [0, 0, 0, 0]), setattr(obj, "reliability", "noFaultDetected")))
    r = kall("/api/device/flagg", {"address": "127.0.0.6", "objids": ["analog-input,4"]}).get("flagg", {})
    sjekk("flagg: når enheten fjerner feilen, forsvinner den ved neste lesing",
          r.get("analog-input,4", {}).get("status") == [] and r["analog-input,4"].get("lest") is True, str(r))
    i_loop(lambda: (setattr(obj, "statusFlags", [0, 1, 0, 0]), setattr(obj, "reliability", "noSensor")))


def mine_uten_kontakt():
    """An override on a device that does not answer is not something to be stopped
    at the door for: it waits for the next visit. One that answers still is."""
    for adr in ("127.0.0.4", "127.0.0.6"):
        kall("/api/write", {"address": adr, "objid": "analog-value,1", "value": 22.0, "priority": 7})

    def liste():
        return {o["address"]: o["naabar"] for o in kall("/api/mine?fersk=1").get("overstyrt", [])
                if o["address"] in ("127.0.0.4", "127.0.0.6") and o["priority"] == 7}

    for _ in range(3):
        for adr in ("127.0.0.4", "127.0.0.6"):
            kall("/api/write", {"address": adr, "objid": "analog-value,1", "value": 22.0, "priority": 7})
    for_ = liste()
    sjekk("overstyring: enheter som svarer regnes som innen rekkevidde",
          for_ == {"127.0.0.4": True, "127.0.0.6": True}, str(for_))
    # What is set for good is the plant's from then on: in the log, and never among what waits to be released.
    fast_ = kall("/api/write", {"address": "127.0.0.4", "objid": "analog-value,1", "value": 21.5, "priority": 8, "varig": True})
    mine_ = [o for o in kall("/api/mine?fersk=1").get("overstyrt", []) if o["address"] == "127.0.0.4" and o["priority"] == 8]
    logg_ = kall("/api/historie/skrevet?min=5&adr=127.0.0.4")
    sjekk("fast: et punkt som er satt for godt, står ikke som noe som må frigis", fast_.get("status") == "done" and not mine_ and any(x.get("varig") and x.get("v") == 21.5 for x in logg_.get("skrevet", [])), str((fast_, mine_, logg_))[:300])
    sjekk("fast: din egen overstyring på samme punkt slippes samtidig, så den ikke skjuler det du satte", fast_.get("slapp") == [7], str(fast_))
    kall("/api/write", {"address": "127.0.0.4", "objid": "analog-value,1", "priority": 8, "release": True})
    kall("/api/write", {"address": "127.0.0.4", "objid": "analog-value,1", "value": 22.0, "priority": 7})
    # Where an alarm would go: read from the notification classes and from what reports through them
    alarmsim = []
    i_loop(lambda: alarmsim.append(lag_alarmenhet(9, 9009, "SIM-ALARM")))
    av = kall("/api/device/alarmvei", {"address": "127.0.0.9", "device_instance": 9009})
    kl = {k.get("nummer"): k for k in av.get("klasser", [])}
    ki = {o: v.get("nummer") for o, v in av.get("kilder", {}).items()}
    sjekk("alarmvei: klassen uten mottakere leses som tom, ikke som ukjent", av.get("status") == "done" and kl.get(5, {}).get("mottakere") == [], str(av)[:300])
    sjekk("alarmvei: klassen med en mottaker sier hvem den er og hvilke overganger", len(kl.get(6, {}).get("mottakere") or []) == 1
          and kl[6]["mottakere"][0].get("enhet") == "device,1234" and len(kl[6]["mottakere"][0].get("overganger", [])) == 3, str(kl.get(6))[:300])
    sjekk("alarmvei: punktene sier hvilken klasse de melder gjennom, også en som ikke finnes",
          ki.get("analog-input,1") == 5 and ki.get("analog-input,2") == 6 and ki.get("analog-input,3") == 9 and "analog-input,4" not in ki, str(ki))
    sjekk("alarmvei: uten punktlesing kommer bare klassene", kall("/api/device/alarmvei", {"address": "127.0.0.9", "device_instance": 9009, "punkter": False}).get("kilder") == {})
    i_loop(lambda: alarmsim[0].close())
    # The device on .6 goes quiet, as a rig that is switched off does.
    i_loop(lambda: APPS["127.0.0.6"].close())
    etter_ = liste()
    sjekk("overstyring: en enhet som ikke svarer er utenfor rekkevidde, de andre er det ikke",
          etter_ == {"127.0.0.4": True, "127.0.0.6": False}, str(etter_))
    for adr in ("127.0.0.4",):
        kall("/api/write", {"address": adr, "objid": "analog-value,1", "priority": 7, "release": True})


def to_anlegg_samme_adresse():
    """Two plants with the same private addresses, and the VPN changed from one to the other: nothing meant for a device in the first is
    written to the one that has its address in the second, and its values are not taken for the first one's."""
    adr, sp, her = "127.0.0.99", "analog-value,1", {}
    bytt = lambda nr: i_loop(lambda: (her["app"].close() if her.get("app") else None, her.update(app=lag_enhet(99, nr, f"SIM-{nr}"))))
    verdi = lambda: float(next(x for x in her["app"].objectIdentifier.values() if str(x.objectIdentifier) == sp).presentValue)
    skriv = lambda nr, v, **mer: kall("/api/write", {"address": adr, "objid": sp, "value": v, "priority": 8, "instans": nr, **mer})
    mine = lambda: {o["instans"]: o for o in kall("/api/mine?fersk=1").get("overstyrt", []) if o["address"] == adr}
    les = lambda nr: kall("/api/poll", {"targets": {adr: [sp]}, "instans": {adr: nr}})
    bytt(9101)
    a = skriv(9101, 25.0, auto_release_min=0.08)
    les(9101); time.sleep(1.2)
    sjekk("samme adresse: riktig enhet kan skrives til", a.get("status") == "done" and verdi() == 25.0, str(a))
    bytt(9102)
    time.sleep(0.2)
    b = skriv(9102, 23.0)
    feil = skriv(9101, 30.0)
    sjekk("samme adresse: det som er ment for enheten i det andre anlegget, skrives ikke", b.get("status") == "done" and feil.get("status") == "error"
          and verdi() == 23.0, f"{b} {feil} {verdi()}")
    time.sleep(6.5)
    sjekk("samme adresse: en tidsstyrt frigivelse venter på sin egen enhet", verdi() == 23.0, str(verdi()))
    m = mine()
    sjekk("samme adresse: lista skiller de to, og bare den som svarer kan slippes nå", set(m) == {9101, 9102} and m[9102]["naabar"] and not m[9101]["naabar"]
          and m[9101].get("slippes") and not m[9102].get("slippes"), str(m))
    p = les(9102)
    sjekk("samme adresse: verdien er den nye enhetens egen, også når den gamle meldte fra selv", (p.get("values", {}).get(adr) or {}).get(sp) == 23.0, str(p)[:300])
    _t = kall("/api/device/clock", {"address": adr, "instans": 9101})
    sjekk("samme adresse: klokka stilles heller ikke på feil enhet", _t.get("status") == "error" and adr in str(_t.get("error")), str(_t))
    bytt(9101)
    for _ in range(30):
        time.sleep(0.5)
        if 9101 not in mine():
            break
    m = mine()
    sjekk("samme adresse: tilbake på riktig anlegg slippes den av seg selv, og den andre står igjen", set(m) == {9102}, str(m))
    kall("/api/mine/glem", {"address": adr, "objid": sp, "priority": 8, "instans": 9102})
    i_loop(lambda: her["app"].close())
    sjekk("samme adresse: lista er tom til slutt", not mine(), str(mine()))


def skriving_uten_svar():
    """A write is not a yes or a no when the answer is lost. What was owed before it is still owed, what landed has its release, and the list
    of what is forced has it. Every way a write can end, against every thing NABE keeps about the slot."""
    adr, sp, nr = "127.0.0.99", "analog-value,1", 9111
    her = {"skriv": "vanlig", "les": True}

    def opp():
        app = her["app"] = lag_enhet(99, nr, "SIM-TAP")
        app.do_SubscribeCOVRequest = abonnert
        skriv0, les0 = app.do_WritePropertyRequest, app.do_ReadPropertyRequest

        async def skriv_(apdu):
            if her["skriv"] == "tapt":                    # it never arrives
                return
            if her["skriv"] == "nekter":
                raise ExecutionError(errorClass="property", errorCode="writeAccessDenied")
            if her["skriv"] == "taust":                   # done, and the answer is lost
                svar, app.response = app.response, (lambda *_a, **_k: asyncio.sleep(0))
                try:
                    await skriv0(apdu)
                finally:
                    del app.response
                if her.get("doer"):
                    her["les"] = False
                return
            await skriv0(apdu)

        async def les_(apdu):
            if her["les"]:
                await les0(apdu)
        app.do_WritePropertyRequest, app.do_ReadPropertyRequest = skriv_, les_
    from bacpypes3.errors import ExecutionError
    spurt = []

    async def abonnert(apdu):
        spurt.append(str(apdu.monitoredObjectIdentifier))
        raise ExecutionError(errorClass="services", errorCode="serviceRequestDenied")
    i_loop(opp)
    verdi = lambda: float(next(x for x in her["app"].objectIdentifier.values() if str(x.objectIdentifier) == sp).presentValue)
    skriv = lambda v=None, **mer: kall("/api/write", {"address": adr, "objid": sp, "value": v, "priority": 8, "instans": nr, **mer}, timeout=60)
    mine = lambda: [o for o in kall("/api/mine").get("overstyrt", []) if o["address"] == adr]

    def vent_paa(v, s=12):
        for _ in range(int(s * 5)):
            if verdi() == v:
                return True
            time.sleep(0.2)
        return False
    # Two and two at the same time would be two writes to one slot, so they go one after the other
    skriv(25.0, auto_release_min=0.2)
    her["skriv"] = "nekter"
    r = skriv(release=True)
    m = mine()
    sjekk("tapt svar: en frigivelse som blir nektet, sletter ikke fristen", r.get("status") == "error" and m and m[0].get("slippes"), f"{r} {m}")
    her["skriv"] = "vanlig"
    sjekk("tapt svar: og punktet slippes når tiden er ute", vent_paa(21.0, 20) and not mine(), f"{verdi()} {mine()}")
    her["skriv"] = "taust"
    r = skriv(26.0, auto_release_min=0.05)
    sjekk("tapt svar: verdien som landet uten kvittering, blir lest og regnes som skrevet", verdi() == 26.0 and r.get("status") == "done" and mine(), f"{r} {mine()}")
    her["skriv"] = "vanlig"
    sjekk("tapt svar: og fristen gjelder den også", vent_paa(21.0), str(verdi()))
    her.update(skriv="taust", doer=True)
    r = skriv(27.0, auto_release_min=0.05)
    m = mine()
    sjekk("tapt svar: når ingen vet om den landet, sies det, og punktet står på lista", r.get("status") == "error" and r.get("uvisst") and m and m[0].get("slippes"), f"{r} {m}")
    her.update(skriv="vanlig", les=True, doer=False)
    sjekk("tapt svar: den slippes når enheten svarer igjen", vent_paa(21.0) and not mine(), f"{verdi()} {mine()}")
    her["skriv"] = "tapt"
    r = skriv(28.0, auto_release_min=0.05)
    sjekk("tapt svar: en skriving som aldri kom fram, står ikke som overstyrt", r.get("status") == "error" and not r.get("uvisst") and not mine(), f"{r} {mine()}")
    her["skriv"] = "vanlig"
    time.sleep(7)                                         # longer than it takes the library to ask once more
    sjekk("tapt svar: og den kommer ikke fram senere, etter at det er sagt at punktet står som før", verdi() == 21.0, str(verdi()))
    from bacpypes3.basetypes import PriorityValue
    from bacpypes3.primitivedata import Real
    plass = lambda v: next(x for x in her["app"].objectIdentifier.values() if str(x.objectIdentifier) == sp).priorityArray.__setitem__(7, PriorityValue(null=()) if v is None else PriorityValue(real=Real(v)))
    skriv(25.0, auto_release_min=0.05)
    i_loop(lambda: plass(23.0))
    time.sleep(6)
    sjekk("frigivelse: har noen andre overstyrt punktet i mellomtiden, røres ikke det", verdi() == 23.0 and not mine(), f"{verdi()} {mine()}")
    i_loop(lambda: plass(None))
    galt = [skriv(1.0, priority=p).get("status") for p in (0, 17)] + [skriv(v).get("status") for v in ("nan", "inf")]
    sjekk("skriving: prioritet utenfor 1 til 16 og verdier som ikke er tall, stoppes før de sendes", galt == ["error"] * 4 and verdi() == 21.0, f"{galt} {verdi()}")
    sjekk("tapt svar: det den forrige enheten på adressen skulle melde fra om, spørres ikke den nye om", not spurt, str(spurt))
    i_loop(lambda: her["app"].close())
    # The log is cut, and the file is changed for a new one: what is forced is on the list all the same, also after a new start
    kode = """
import json, os, sys, tempfile
os.environ["NABE_DATA"] = tempfile.mkdtemp(); sys.path.insert(0, os.getcwd())
import server as s
s.MAX_WRITE_LOG_FILE = 700
w = lambda n, a, **m: s.log_write({"address": "a", "objid": f"analog-value,{n}", "prop": "present-value", "priority": 8, "action": a, "value": 1, "status": "done", **m})
w(1, "write"); w(2, "write"); w(3, "write", status="error", uvisst=True); w(4, "write", status="error")
for i in range(760):
    w(9, "write" if i % 2 else "release")
w(2, "release"); w(9, "release")
ut = [sorted(o["objid"] for o in s.mine_overstyringer())]
s.WRITE_LOG.clear(); s._load_write_log()
ut += [sorted(o["objid"] for o in s.mine_overstyringer()), len(s.WRITE_LOG) <= 510]
import bacnet_core as b
ut.append([b.klokkeslett("7:00") < b.klokkeslett("10:00"), b.klokkeslett("07:00:30")])
for x in ("7", "25:00", "", None, "12:61"):
    try:
        b.klokkeslett(x); ut.append("godtok " + str(x))
    except ValueError:
        pass
print(json.dumps(ut))
"""
    r = subprocess.run([sys.executable, "-c", kode], capture_output=True, text=True, timeout=60, cwd=str(HER), env={**os.environ, "PYTHONUTF8": "1"})
    ut = (r.stdout.strip().splitlines() or [r.stderr[-300:]])[-1]
    sjekk("skriveloggen: det som står tvunget, blir stående på lista når loggen kortes og etter omstart",
          ut.startswith('[["analog-value,1", "analog-value,3"], ["analog-value,1", "analog-value,3"], true'), ut)
    sjekk("ukeprogram: 7:00 kommer før 10:00, sekundene er med, og et klokkeslett som ikke lar seg lese stopper lagringen", ut.endswith("[true, [7, 0, 30]]]"), ut)


def vakt():
    """The pinned points are recorded in the background, and what was recorded can
    be looked at: the numbers, a file, and the hunting detector, which also says
    when the swing began."""
    punkter = [{"address": "127.0.0.6", "objid": "analog-input,2", "navn": "360.003-RT402", "enhet": "°C"},
               {"address": "127.0.0.6", "objid": "analog-input,3", "navn": "360.003-SB402", "enhet": "%"},
               {"address": "127.0.0.6", "objid": "analog-input,1", "navn": "VAKT-FLAT", "enhet": "°C"},
               {"address": "127.0.0.6", "objid": "binary-input,6", "navn": "SIM-PUMPE", "enhet": ""},
               # the loop that does nothing, the switch that stays on, a point nobody answers for, and one that changes too fast
               {"address": "127.0.0.6", "objid": "analog-input,7", "navn": "SIM-RT403", "enhet": "°C"},
               {"address": "127.0.0.6", "objid": "analog-input,8", "navn": "SIM-SB403", "enhet": "%"},
               {"address": "127.0.0.6", "objid": "analog-value,7", "navn": "SIM-RT403-SP", "enhet": "°C"},
               {"address": "127.0.0.6", "objid": "binary-value,1", "navn": "SIM-DRIFT", "enhet": "", "paa": 0.2},
               {"address": "127.0.0.6", "objid": "analog-input,99", "navn": "SIM-FINNES-IKKE", "enhet": "", "stille": 0.2}]
    # A limit on the swinging point: it is above 21.0 for two and a half seconds in every five
    punkter[0]["hoy"] = 21.0
    punkter[1]["fart"] = 100.0           # the valve swings thirty points either way in five seconds
    r = kall("/api/vakt/sett", {"punkter": punkter})
    sjekk("opptak bakover: festede punkter følges", r.get("punkter") == 9, str(r))
    # The same pump recorded to a file, for the count of starts from a recording
    opp = kall("/api/opptak/start", {"punkter": [{"address": "127.0.0.6", "objid": "binary-input,6", "navn": "SIM-PUMPE"}], "intervall": 1})
    time.sleep(40)
    kall("/api/opptak/stopp", {})
    st = kall("/api/vakt")
    sjekk("opptak bakover: punktene leses i bakgrunnen uten at noe annet pågår",
          st.get("aktiv") and st.get("punkter") == 9 and st.get("eldste") is not None, str(st))
    se = kall("/api/vakt/serier", {"minutter": 5})
    n = {s["navn"]: len(s["t"]) for s in se.get("serier", [])}
    sjekk("opptak bakover: det er målinger å se tilbake på",
          len(n) == 9 and n.get("SIM-FINNES-IKKE") == 0 and all(v >= 15 for k, v in n.items() if k != "SIM-FINNES-IKKE"), str(n))
    syk = kall("/api/vakt/sykluser", {}).get("sykluser", [])
    pumpe = next((x for x in syk if x["objid"] == "binary-input,6"), {})
    sjekk("starter per time: en pumpe som starter hvert sjette sekund er funnet, med tall",
          pumpe.get("dom") == "mange" and pumpe.get("per_time", 0) > 300 and 2 <= (pumpe.get("snitt_pa_s") or 0) <= 4 and pumpe.get("starter", 0) >= 3, str(pumpe))
    sjekk("starter per time: et punkt som ikke er av og på er ikke med", all(x["objid"] == "binary-input,6" for x in syk), str(syk))
    sjekk("starter per time: kommer også i statuslista", any(x["objid"] == "binary-input,6" for x in kall("/api/vakt").get("sykluser", [])))
    st2 = kall("/api/vakt")
    ev = [e for e in st2.get("hendelser", []) if e["address"] == "127.0.0.6"]          # the account also holds what came from the buses
    typer = [e["type"] for e in ev if e["objid"] == "analog-input,2"]
    sjekk("grenser: et punkt som går over grensen gir en hendelse med verdi og grense", "over" in typer and st2.get("grenser") == 4
          and all(e["grense"] == 21.0 and e["verdi"] > 21.0 for e in ev if e["type"] == "over"), str(ev[:3]))
    sjekk("grenser: og når det kommer tilbake sies det", "tilbake" in typer, str(typer))
    sjekk("grenser: bare punktet med nedre eller øvre grense gir grensehendelser", {e["objid"] for e in ev if e["regel"] == "grense"} == {"analog-input,2"},
          str({e["objid"] for e in ev if e["regel"] == "grense"}))
    regler = {(e["objid"], e["regel"], e["type"]) for e in ev}
    paae = next((e for e in ev if e["regel"] == "paa" and e["type"] == "paa_lenge"), {})
    sjekk("flere grenser: en bryter som står på lenger enn tillatt gir hendelse, med minutter og grense",
          ("binary-value,1", "paa", "paa_lenge") in regler and paae.get("grense") == 0.2 and paae.get("verdi", 0) >= 0.2, str(paae))
    sjekk("flere grenser: et punkt som ikke leses på for lenge gir hendelse", ("analog-input,99", "stille", "stille") in regler, str(sorted(regler)))
    fort = next((e for e in ev if e["regel"] == "fart" and e["type"] == "fort"), {})
    sjekk("flere grenser: et punkt som endrer seg for fort gir hendelse, med fart og grense",
          ("analog-input,3", "fart", "fort") in regler and abs(fort.get("verdi", 0)) >= 100 and fort.get("grense") == 100.0, str(fort))
    vk = kall("/api/vakt/virkning", {}).get("virkning", [])
    v403 = next((x for x in vk if "RT403" in x["maling"] and "SP" not in x["maling"]), {})
    sjekk("pådrag uten effekt: en ventil på 100 % og et rom som står under settpunktet er funnet, med tall og kilde",
          v403.get("dom") == "ingen" and v403.get("settpunkt") == 21.0 and v403.get("avvik") == 3.0 and "SB403" in v403.get("padrag", "")
          and v403.get("address") == "127.0.0.6" and v403.get("objid") == "analog-input,7" and v403.get("siden_s", 0) >= 18, str(vk))
    sjekk("pådrag uten effekt: sløyfa som svinger og ventilen som ikke står fullt er ikke med", all("RT402" not in x["maling"] for x in vk) and len(vk) == 1, str(vk))
    sjekk("pådrag uten effekt: kommer også i statuslista", len(kall("/api/vakt").get("virkning", [])) >= 1)
    pe2 = kall("/api/pendling", {"paa_av": {"P": {"t": [i * 10.0 for i in range(180)], "v": [1.0 if (i * 10) % 300 < 120 else 0.0 for i in range(180)]},
                                              "R": {"t": [i * 10.0 for i in range(180)], "v": [1.0 if i > 90 else 0.0 for i in range(180)]}}})
    sjekk("starter per time: pendling-kallet teller også på/av-serier uten fil",
          [x["navn"] for x in pe2.get("sykluser", [])] == ["P"] and pe2["sykluser"][0]["dom"] == "mange", str(pe2.get("sykluser")))
    logg = {"L": {"t": [0, 10, 20, 30, 40, 50, 9000, 9010, 18000], "v": [1, 1, 1, 1, 1, 0, 1, 1, 0]}}
    lt = kall("/api/pendling", {"paa_av": logg, "trinn": True, "alle": True}).get("sykluser", [{}])[0]
    ln = kall("/api/pendling", {"paa_av": logg, "alle": True}).get("sykluser", [{}])[0]
    sjekk("starter per time: en trendlogg som bare skriver ved endring telles som trinn, ikke som hull",
          lt.get("starter") == 1 and lt.get("dom") == "ok" and 0.15 <= (lt.get("per_time") or 0) <= 0.25 and ln.get("starter") == 0, f"{lt} / {ln}")
    pf = kall("/api/pendling", {})
    sjekk("starter per time: fra et opptak med på/av-kolonne", any("PUMPE" in x["navn"] and x["dom"] == "mange" for x in pf.get("sykluser", [])), str(pf)[:300])
    stp = kall("/api/stotte", {"med": ["enheter", "forslag", "trafikk", "rutere", "innstillinger"], "enheter": "adresse;navn\\r\\n10.0.0.1;A", "forslag": "x",
                               "rutere": [], "klient": {"spraak": "nb", "x": {"a": 1}}, "merknad": "Pumpa går hele tiden"})
    import zipfile as _zf
    navn_zip = _zf.ZipFile(stp["fil"]).namelist() if stp.get("status") == "done" and Path(stp["fil"]).is_file() else []
    sjekk("støttepakke: lages som én fil med det som er valgt, og ikke mer",
          sorted(navn_zip) == sorted(["LESMEG.txt", "info.json", "merknad.txt", "enheter.csv", "forslag.txt", "trafikk.csv", "rutere.json", "innstillinger.json"]), str(navn_zip))
    sjekk("støttepakke: trafikkloggen fra denne økta er med", len(_zf.ZipFile(stp["fil"]).read("trafikk.csv").decode("utf-8").splitlines()) > 5 if navn_zip else False)
    sjekk("støttepakke: innstillinger har bare enkle verdier", json.loads(_zf.ZipFile(stp["fil"]).read("innstillinger.json")) == {"spraak": "nb"} if navn_zip else False)
    pe = kall("/api/vakt/pendling", {"minutter": 5})
    ser = {x["navn"]: x for x in pe.get("serier", [])}
    rt, flat = ser.get("360.003-RT402 (°C)", {}), ser.get("VAKT-FLAT (°C)", {})
    sjekk("opptak bakover: pendlingen finnes i ettertid, med periode og når den begynte",
          rt.get("dom") in ("pendler", "mulig") and abs((rt.get("periode_s") or 0) - 5) <= 1.5
          and 0 < (rt.get("siden_s") or 0) <= 70 and bool(rt.get("siden_t")), str(rt))   # opptaket er et par minutter gammelt, så starten kan ligge over 40 s tilbake
    sjekk("opptak bakover: RT og SB blir et par som pendler", [p["dom"] for p in pe.get("par", []) if p["dom"] != "rolig"] in (["sloyfe"], ["forstyrrelse"]), str(pe.get("par")))   # se over: «forstyrrelse» når pådraget er under terskelen
    sjekk("opptak bakover: et punkt som ikke beveger seg pendler ikke", flat.get("dom") == "nei", str(flat))
    ek = kall("/api/vakt/eksport", {"minutter": 5})
    linjer = Path(ek.get("fil", "x")).read_text(encoding="utf-8-sig").splitlines() if ek.get("status") == "done" else []
    sjekk("opptak bakover: kan åpnes som CSV, i samme format som et opptak",
          len(linjer) >= 20 and linjer[0].startswith("Time;") or (len(linjer) >= 20 and linjer[0].startswith("Tid;")), str(linjer[:2]))
    lagret = kall("/api/vakt/lagre", {}).get("lagret")
    sjekk("opptak bakover: lagres, så en omstart ikke tømmer det", bool(lagret) and kall("/api/vakt").get("lagret"), str(lagret))
    kall("/api/vakt/sett", {"punkter": []})
    sjekk("opptak bakover: tas et punkt av lista, slutter det", kall("/api/vakt").get("punkter") == 0)


def storm():
    """What comes in is counted, and a rate over the limit is a storm: who sends most, and when it is over."""
    import asyncio as _a
    from bacpypes3.apdu import WhoIsRequest
    from bacpypes3.pdu import Address as _Adr
    kall("/api/start", {"local_address": "127.0.0.1/8"})
    for_ = kall("/api/storm")
    sjekk("storm: roen før noe skjer", for_.get("status") == "done" and not for_.get("aktiv") and for_["terskler"]["whois"] == 5.0, str(for_))

    sendt = []
    # To every adapter NABE has open: some other stack on the loopback (the simulator) may hold the first address too
    mal = [k["ip"] for k in kall("/api/status").get("kort", []) if k.get("ip", "").startswith("127.")] or ["127.0.0.1"]

    async def flod():
        app = APPS["127.0.0.6"]
        for i in range(240):
            f = app.request(WhoIsRequest(destination=_Adr(mal[i % len(mal)])))
            if len(sendt) < 3:
                sendt.append(f)
            await _a.sleep(0.025)
    fut = _a.run_coroutine_threadsafe(flod(), LOOP)
    time.sleep(6)
    d = kall("/api/storm")
    akt = {e["type"]: e for e in d.get("aktiv", [])}
    sjekk("storm: Who-Is i hundrevis gir storm, med hastighet og hvem som sender mest",
          "whois" in akt and akt["whois"]["rate"] >= 5 and akt["whois"]["topp"] and akt["whois"]["topp"][0][0].startswith("127.0.0.6"),
          f"{d.get('rater')} mottatt {d.get('mottatt')} kort {[k['ip'] for k in kall('/api/status').get('kort', [])]} sendt {[(f.done(), repr(f.exception()) if f.done() and not f.cancelled() else '') for f in sendt]} app {APPS['127.0.0.6']._nabe_x if hasattr(APPS['127.0.0.6'], '_nabe_x') else type(APPS['127.0.0.6']).__name__}")
    fut.result(timeout=10)
    for _ in range(40):
        time.sleep(1)
        d = kall("/api/storm")
        if not d.get("aktiv"):
            break
    sjekk("storm: er flommen over, er stormen over, og den står i historikken med slutt",
          not d.get("aktiv") and any(e["type"] == "whois" and e["slutt"] for e in d.get("hist", [])), str(d)[:400])


def regler_fil():
    """The rules file: a template when there is none, and never written over."""
    for_ = kall("/api/regler")
    sjekk("egne regler: ingen fil før den er bedt om", for_.get("status") == "done" and for_.get("finnes") is False and for_.get("fil", "").endswith("regler.json"), str(for_))
    m = kall("/api/regler/mal", {})
    ny = kall("/api/regler")
    mal = json.loads(ny.get("tekst") or "{}")
    sjekk("egne regler: malen lages med eksempler som alle er avslått", m.get("laget") is True and ny.get("finnes") and len(mal.get("regler", [])) == 4
          and all(r["aktiv"] is False for r in mal["regler"]) and "felt" in mal, str(m))
    Path(m["fil"]).write_text('{"versjon": 1, "regler": []}', encoding="utf-8")
    m2 = kall("/api/regler/mal", {})
    sjekk("egne regler: en fil som finnes skrives aldri over", m2.get("laget") is False and kall("/api/regler")["tekst"].startswith('{"versjon"'), str(m2))


def punktlogg_fil():
    """What each point showed on each visit is kept in a file per plant, and the page can get it back."""
    d = {"v": 1, "nokkel": "10.9.9.0/24", "enh": {"10.9.9.1": {"n": "A", "dager": ["2026-06-01"]}}, "pkt": {"10.9.9.1|ai,1": [21.5, 1, "2026-06-01", "2026-06-01", "T", "degrees-celsius", "C"]}}
    ingen = kall("/api/punktlogg?nokkel=" + urllib.parse.quote("10.9.9.0/24"))
    sjekk("punktlogg: ingenting før noe er lagret", ingen.get("status") == "done" and ingen.get("data") is None, str(ingen))
    r = kall("/api/punktlogg", {"nokkel": "10.9.9.0/24", "data": d})
    tilbake = kall("/api/punktlogg?nokkel=" + urllib.parse.quote("10.9.9.0/24"))
    sjekk("punktlogg: det som lagres kommer tilbake likt", r.get("status") == "done" and tilbake.get("data") == d, str(tilbake)[:200])
    annet = kall("/api/punktlogg?nokkel=" + urllib.parse.quote("10.8.8.0/24"))
    sjekk("punktlogg: hvert anlegg har sin egen fil", annet.get("data") is None)
    stor = kall("/api/punktlogg", {"nokkel": "10.9.9.0/24", "data": {"pkt": {"x": ["y" * 1000] * 5000}}})
    sjekk("punktlogg: en for stor fil avvises, og den som finnes røres ikke", stor.get("status") == "error"
          and kall("/api/punktlogg?nokkel=" + urllib.parse.quote("10.9.9.0/24")).get("data") == d, str(stor)[:120])
    ugyldig = kall("/api/punktlogg", {"nokkel": "", "data": {}})
    sjekk("punktlogg: uten anlegg lagres ingenting", ugyldig.get("status") == "error", str(ugyldig))


def arbeidsliste_fil():
    """Which suggestions are done or put aside is kept per plant in a file, and the API has its documentation."""
    d = {"v": 1, "nokkel": "10.9.9.0/24", "poster": {"feil-punkt": {"s": "utfort", "til": 0, "k": ["10.9.9.1|ai,1|A"], "n": 1, "c": 1, "t": 1}}}
    ingen = kall("/api/arbeidsliste?nokkel=" + urllib.parse.quote("10.9.9.0/24"))
    sjekk("arbeidsliste: ingenting før noe er lagret", ingen.get("status") == "done" and ingen.get("data") is None, str(ingen))
    r = kall("/api/arbeidsliste", {"nokkel": "10.9.9.0/24", "data": d})
    tilbake = kall("/api/arbeidsliste?nokkel=" + urllib.parse.quote("10.9.9.0/24"))
    sjekk("arbeidsliste: det som lagres kommer tilbake likt", r.get("status") == "done" and tilbake.get("data") == d, str(tilbake)[:200])
    annet = kall("/api/arbeidsliste?nokkel=" + urllib.parse.quote("10.8.8.0/24"))
    sjekk("arbeidsliste: hvert anlegg har sin egen liste", annet.get("data") is None)
    stor = kall("/api/arbeidsliste", {"nokkel": "10.9.9.0/24", "data": {"x": "y" * 500_000}})
    sjekk("arbeidsliste: for stor fil avvises, den som finnes røres ikke", stor.get("status") == "error"
          and kall("/api/arbeidsliste?nokkel=" + urllib.parse.quote("10.9.9.0/24")).get("data") == d, str(stor)[:120])
    sjekk("arbeidsliste: uten anlegg lagres ingenting", kall("/api/arbeidsliste", {"nokkel": "", "data": {}}).get("status") == "error")
    api = kall("/openapi.json")
    sjekk("API: beskrivelsen finnes med versjon og de viktigste stiene", api.get("info", {}).get("version") == kall("/api/status").get("versjon")
          and "/api/status" in api.get("paths", {}) and "/api/arbeidsliste" in api.get("paths", {}) and bool(api.get("info", {}).get("description")), str(api.get("info"))[:160])
    with urllib.request.urlopen(BASE + "/docs", timeout=10) as dr:
        sjekk("API: dokumentasjonssiden svarer", dr.status == 200 and b"swagger" in dr.read().lower())


def lokal_fil():
    """Koble direkte: ledig adresse, validering, skript og de tre rutene. Selftesten endrer aldri kortet."""
    sys.path.insert(0, str(HER))
    import lokalnett as ln
    n = ln.nett_for("10.20.30.1", 24)
    sjekk("lokal: foreslår .200 i enhetens nett", ln.foreslaa_ip(n, ["10.20.30.1"]) == "10.20.30.200")
    sjekk("lokal: hopper over adresser som er tatt", ln.foreslaa_ip(n, ["10.20.30.200"]) == "10.20.30.201")
    sjekk("lokal: adressen du brukte sist vinner, men bare i riktig nett", ln.foreslaa_ip(n, [], "10.20.30.77") == "10.20.30.77"
          and ln.foreslaa_ip(n, [], "10.9.9.77") == "10.20.30.200")
    sjekk("lokal: et lite nett gir en adresse som ikke er enheten selv", ln.foreslaa_ip(ln.nett_for("192.168.1.10", 30), ["192.168.1.10"]) == "192.168.1.9")
    sjekk("lokal: validering stopper link-lokal, feil maske og navn som ikke finnes",
          ln.valider("Ethernet", "169.254.1.1", 24, ["Ethernet"]) is not None
          and ln.valider("Ethernet", "10.1.1.200", 40, ["Ethernet"]) is not None
          and ln.valider("Ethernet; calc", "10.1.1.200", 24, ["Ethernet"]) is not None
          and ln.valider("Ethernet", "10.1.1.255", 24, ["Ethernet"]) is not None
          and ln.valider("Ethernet", "10.1.1.200", 24, ["Ethernet"]) is None)
    sk = ln.bygg_skript("static", "Ethernet 3", "10.20.30.200", 24)
    sjekk("lokal: skriptet slår av DHCP, setter adressen og siterer navnet",
          "-Dhcp Disabled" in sk and "'10.20.30.200'" in sk and "-PrefixLength 24" in sk and "$n = 'Ethernet 3'" in sk, sk[:200])
    sjekk("lokal: tilbake gir DHCP igjen og fjerner adressen",
          "-Dhcp Enabled" in ln.bygg_skript("tilbake", "Ethernet", "10.20.30.200", 24, True)
          and "-Dhcp Enabled" not in ln.bygg_skript("tilbake", "Ethernet", "10.20.30.200", 24, False))
    sjekk("lokal: I-Am gir enhetsinstansen", ln.les_i_am(bytes.fromhex("810b001401" + "20ffff00ff" + "1000c402000064")) == 100
          and ln.les_i_am(b"hei") is None)
    kort = [{"navn": "Ethernet", "opp": True, "adresser": [{"ip": "169.254.7.3", "prefix": 16}], "linklokal": True, "virtuell": False, "kabel": True},
            {"navn": "Wi-Fi", "opp": True, "adresser": [{"ip": "192.168.50.95", "prefix": 24}], "linklokal": False, "virtuell": False, "kabel": True}]
    hort = [{"ip": "10.20.30.1", "instans": 100, "via": None}, {"ip": "192.168.50.7", "instans": 5, "via": None}]
    f = ln.lag_forslag(hort, kort, {}, None, [])
    sjekk("lokal: bare enheter utenfor PC-ens nett gir forslag, og kortet uten adresse velges",
          len(f) == 1 and f[0]["nett"] == "10.20.30.0/24" and f[0]["ip"] == "10.20.30.200" and f[0]["kort"] == "Ethernet", str(f))
    st = kall("/api/lokal")
    sjekk("lokal: status gir kort, huskede nett og det NABE har satt", st.get("status") == "done" and isinstance(st.get("kort"), list)
          and isinstance(st.get("husket"), list) and isinstance(st.get("satt"), list), str(st)[:200])
    fi = kall("/api/lokal/finn", {"ip": "10.77.5.1"})
    sjekk("lokal: en IP du skriver gir forslag i samme nett", fi.get("status") == "done" and fi["forslag"]
          and fi["forslag"][0]["nett"] == "10.77.5.0/24" and fi["forslag"][0]["ip"] == "10.77.5.200", str(fi)[:300])
    sjekk("lokal: ugyldig IP avvises", kall("/api/lokal/finn", {"ip": "10.77.5"}).get("status") == "error")
    navn = next((k["navn"] for k in st["kort"]), None)
    if navn:
        t = kall("/api/lokal/sett", {"kort": navn, "ip": "10.77.5.200", "prefix": 24, "torr": True})
        sjekk("lokal: tørrkjøring gir kommando uten å endre noe", t.get("status") == "done" and t.get("torr") and "10.77.5.200" in t.get("kommando", "")
              and kall("/api/lokal")["satt"] == [], str(t)[:300])
    sjekk("lokal: ukjent kort avvises før noe sendes til Windows", kall("/api/lokal/sett", {"kort": "Finnes ikke", "ip": "10.77.5.200", "prefix": 24}).get("status") == "error")
    sjekk("lokal: tilbake uten at NABE har satt noe er ufarlig", kall("/api/lokal/tilbake", {"kort": "Finnes ikke"}).get("ingenting") is True)
    if sys.platform.startswith("win"):
        # Skriptet kjøres med liksom-kommandoer foran de ekte: ingenting på PC-en røres.
        falske = ("function Set-NetIPInterface { param($InterfaceAlias, $AddressFamily, $Dhcp) \"dhcp=$Dhcp\" | Write-Host }\n"
                  "function Remove-NetIPAddress { param($InterfaceAlias, $IPAddress, [switch]$Confirm) \"vekk=$IPAddress\" | Write-Host }\n"
                  "function New-NetIPAddress { param($InterfaceAlias, $AddressFamily, $IPAddress, $PrefixLength) \"ny=$IPAddress\" | Write-Host }\n"
                  "function Get-NetIPAddress { param($InterfaceAlias, $AddressFamily, $IPAddress) if ($IPAddress) "
                  "{ [pscustomobject]@{AddressState = $(if ($opptatte -contains $IPAddress) { 'Duplicate' } else { 'Preferred' })} } }\n")
        skr = ln.bygg_skript("static", "Finnes ikke", "10.77.5.200", 24, True, "", ["10.77.5.201", "10.77.5.202"])
        def prov(opptatte: str):
            fil = Path(tempfile.gettempdir()) / "nabe-selvtest-ip.ps1"
            fil.write_text(f"$opptatte = @({opptatte})\n" + falske + skr, encoding="utf-8-sig")
            try:
                p = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(fil)], capture_output=True, text=True, timeout=60)
                return p.returncode, p.stdout.split()
            finally:
                fil.unlink()
        kode, ut = prov("'10.77.5.200'")
        sjekk("lokal: opptatt adresse fjernes og neste settes i samme omgang",
              kode == 0 and [x for x in ut if x.startswith("ny=")] == ["ny=10.77.5.200", "ny=10.77.5.201"] and "vekk=10.77.5.200" in ut, f"{kode} {ut}")
        kode, ut = prov("'10.77.5.200','10.77.5.201','10.77.5.202'")
        sjekk("lokal: alle opptatt gir kode 3 og automatisk adresse tilbake", kode == 3 and ut[-1] == "dhcp=Enabled", f"{kode} {ut}")
    brukt = ln.kjente_enheter({"a": {"sist": 1, "navn": "Gammel", "enheter": [{"address": "10.77.5.200", "object_name": "PLS-gammel"}]},
                               "b": {"sist": 2, "navn": "Ny", "enheter": [{"address": "10.77.5.200", "object_name": "PLS"}, {"address": "mb:10.77.5.9:502/1"},
                                                                          {"address": "2001:12"}, {"address": "127.0.0.2"}]}})
    sjekk("lokal: brukte enheter har IP, nyeste anlegg vinner, uten MS/TP og loopback",
          [(e["ip"], e["anlegg"]) for e in brukt] == [("10.77.5.200", "Ny"), ("10.77.5.9", "Ny")] and brukt[0]["navn"] == "PLS", str(brukt))


def mobil_fil():
    """Mobiltilgang: smal port inn, kode, begrenset skriving med automatisk slipp, og Prøv og se svar med tall."""
    import http.cookiejar
    sys.path.insert(0, str(HER))
    import nabe_mobil as nm
    import nabe_svar as nsv
    r = nm.regler("POST", "/api/write", {"address": "a", "objid": "analog-output,1", "value": 1, "priority": 1, "auto_release_min": 99}, True, 10)
    sjekk("mobil: nødprioritet løftes til 8 og slippetiden kuttes", r["ok"] and r["body"]["priority"] == 8 and r["body"]["auto_release_min"] == 10, str(r))
    sjekk("mobil: skriving er blokkert når den er av, men å slippe går", not nm.regler("POST", "/api/write", {"value": 1}, False, 10)["ok"]
          and nm.regler("POST", "/api/write", {"release": True}, False, 10)["ok"])
    sjekk("mobil: bare present-value kan settes", not nm.regler("POST", "/api/write", {"prop": "priority-array", "value": 1}, True, 10)["ok"])
    sjekk("mobil: styringen av porten og alt annet er stengt", all(not nm.regler("POST", s, {}, True, 10)["ok"] for s in ("/api/mobil/skriv", "/api/lokal/sett", "/api/start", "/api/sim/stopp", "/api/readonly"))
          and not nm.regler("GET", "/api/mobil", None, True, 10)["ok"])
    sjekk("mobil: en test som tar lengre enn slippetiden avvises", not nm.regler("POST", "/api/test/svar", {"trinn": [0, 50, 100], "pause_s": 120}, True, 5)["ok"]
          and nm.regler("POST", "/api/test/svar", {"trinn": [0, 50, 100], "pause_s": 30, "prioritet": 2}, True, 10)["body"]["prioritet"] == 8)

    # Delt visning: tilskueren leser bare et øyeblikksbilde, og kommer aldri videre til NABE
    sjekk("delt visning: styringen av delingen er ikke på hvitelista, hverken for lesing eller skriving",
          all(not nm.regler("POST", s, {}, True, 10)["ok"] for s in ("/api/del/start", "/api/del/stopp", "/api/del/push"))
          and not nm.regler("GET", "/api/del", None, True, 10)["ok"] and not nm.regler("GET", "/api/del/side", None, True, 10)["ok"])
    _dside = (HER / "nabe_del.html").read_text(encoding="utf-8")
    sjekk("delt visning som fil: siden har plass til bildet, leser det uten nett og henter ingenting da",
          _dside.count("<script>") == 1 and "window.__SNAP__" in _dside and "if (window.__SNAP__)" in _dside
          and _dside.index("if (window.__SNAP__)") < _dside.index("setInterval(hent"))
    import asyncio as _aio
    _gml = nm.M["server"]
    try:
        nm.D.update({"token": None, "til": 0.0, "snap": None, "sist": 0.0, "ser": {}, "feil": {}})
        nm.M["server"] = None
        sjekk("delt visning: kan ikke slås på uten mobiltilgang", nm.del_start("x")["status"] == "error" and not nm.del_status()["paa"])
        nm.M["server"] = object()
        nm.M["start"] = time.time()
        st = nm.del_start("Testanlegg")
        tok = st["token"]
        sjekk("delt visning: på med lang tilfeldig nøkkel og fire timer", st["paa"] and len(tok) >= 20 and 3 * 3600 < st["rest_s"] <= 4 * 3600, str(st)[:200])
        sjekk("delt visning: to starter gir ikke ny nøkkel", nm.del_start("x")["token"] == tok)
        sjekk("delt visning: bildet tas imot, men ikke rot og ikke noe for stort",
              nm.del_push({"kort": [1]})["status"] == "done" and nm.del_push([1])["status"] == "error"
              and nm.del_push({"x": "a" * 400_000})["status"] == "error")
        les = nm.del_les(tok, "10.0.0.5")
        sjekk("delt visning: riktig nøkkel gir bildet og teller tilskueren", bool(les) and les["snap"] == {"kort": [1]} and nm.del_status()["ser"] == 1)
        sjekk("delt visning: feil nøkkel gir ingenting", nm.del_les(tok[:-1] + ("a" if tok[-1] != "a" else "b"), "10.0.0.6") is None and nm.del_les("", "10.0.0.6") is None)
        for _ in range(14):
            nm.del_les("feil", "10.0.0.9")
        sjekk("delt visning: mange feil sperrer adressen, også for riktig nøkkel", nm.del_les(tok, "10.0.0.9") is None and nm.del_les(tok, "10.0.0.5") is not None)

        async def _asgi(app, sti, ip="10.0.0.5"):
            ut = {"status": None, "body": b"", "headers": {}}
            sendt = {"gjort": False}

            async def motta():
                if sendt["gjort"]:
                    await _aio.sleep(3600)
                sendt["gjort"] = True
                return {"type": "http.request", "body": b"", "more_body": False}

            async def send(m):
                if m["type"] == "http.response.start":
                    ut["status"] = m["status"]
                    ut["headers"] = {k.decode().lower(): v.decode() for k, v in m["headers"]}
                elif m["type"] == "http.response.body":
                    ut["body"] += m.get("body", b"")
            await app({"type": "http", "method": "GET", "path": sti, "raw_path": sti.encode(), "query_string": b"", "headers": [],
                       "client": (ip, 5000), "server": ("x", 80), "scheme": "http", "http_version": "1.1", "root_path": ""}, motta, send)
            return ut
        app = nm.lag_app()
        side = _aio.run(_asgi(app, f"/d/{tok}"))
        sjekk("delt visning: siden åpnes med nøkkelen, stengt for omverdenen",
              side["status"] == 200 and b"bare lesing" in side["body"] and side["headers"].get("x-frame-options") == "DENY"
              and "no-store" in side["headers"].get("cache-control", ""), str(side["status"]))
        til = _aio.run(_asgi(app, f"/d/{tok}/state"))
        sjekk("delt visning: tilstanden er bildet og ingenting annet", til["status"] == 200 and json.loads(til["body"])["snap"] == {"kort": [1]}
              and set(json.loads(til["body"])) == {"ok", "snap", "alder_s", "navn", "rest_s"}, str(til["body"])[:200])
        feil = _aio.run(_asgi(app, "/d/ikke-riktig/state", "10.0.0.7"))
        sjekk("delt visning: feil nøkkel gir 404, uten forklaring", feil["status"] == 404 and b"snap" not in feil["body"])
        proxy = _aio.run(_asgi(app, "/api/status", "10.0.0.5"))
        sjekk("delt visning: nøkkelen åpner ikke API-et", proxy["status"] == 401)
        nm.del_stopp()
        borte = _aio.run(_asgi(app, f"/d/{tok}/state", "10.0.0.5"))
        sjekk("delt visning: etter stopp er lenken død", borte["status"] == 404 and not nm.del_status()["paa"])
        nm.del_start("y")
        nm.M["til"] = 0
        nm.del_stopp()
        sjekk("delt visning: ny deling får ny nøkkel", nm.del_start("z")["token"] != tok)
    finally:
        nm.del_stopp()
        nm.M["server"] = _gml

    # Sperre mot gjetting: fem feil fra én adresse sperrer den, femten feil fra mange gjør koden ugyldig
    nm.M["kode"], nm.M["kode_til"] = "123456", time.time() + 600
    nm.M["feil_ip"], nm.M["feil_alle"] = {}, []
    ledd = [nm.logg_inn("000000", "10.1.1.9")["ok"] for _ in range(5)]
    sperret = nm.logg_inn("123456", "10.1.1.9")
    annen = nm.logg_inn("123456", "10.1.1.10")
    sjekk("mobil: fem feil sperrer adressen, også for riktig kode, men ikke en annen adresse",
          ledd == [False] * 5 and sperret["ok"] is False and "mange" in sperret["feil"] and annen["ok"] is True, str((sperret, annen)))
    nm.M["kode"], nm.M["kode_til"] = "123456", time.time() + 600
    nm.M["feil_ip"], nm.M["feil_alle"], nm.M["okter"] = {}, [], {}
    for i in range(15):
        nm.logg_inn("999999", f"10.2.0.{i}")
    sjekk("mobil: femten feil fra mange adresser gjør koden ugyldig", nm.M["kode"] is None and nm.logg_inn("123456", "10.3.0.1")["ok"] is False)
    nm.M["kode"], nm.M["kode_til"] = "123456", time.time() - 1
    sjekk("mobil: utløpt kode avvises", nm.logg_inn("123456", "10.4.0.1")["ok"] is False)
    nm.M["kode"], nm.M["kode_til"], nm.M["okter"] = None, 0.0, {}
    nm.M["server"] = object()
    nm.M["kode"], nm.M["kode_til"] = "654321", time.time() + 600
    tok = nm.logg_inn("654321", "10.5.0.1")["token"]
    sjekk("mobil: økt gjelder så lenge porten er på", nm.okt_for(tok) is not None and nm.okt_for("feil") is None and nm.okt_for(None) is None)
    nm.M["okter"][tok]["til"] = time.time() - 1
    sjekk("mobil: utløpt økt avvises", nm.okt_for(tok) is None)
    nm.M["server"] = None
    sjekk("mobil: uten port er alle økter døde", nm.okt_for(tok) is None)
    nm.M["okter"] = {}
    sjekk("mobil: hotspot-status gir et svar uten å endre noe", set(nm.hotspot_status()) == {"paa", "ssid", "passord", "kan", "klienter"})

    # QR-koden: tegnet av nabe-qr.js, kontrollert mot segno og OpenCV da den ble laget. Her vakt mot at noe endrer den.
    node = subprocess.run(["node", "-e", "const q=require('./js/nabe-qr.js');const m=q.make('http://192.168.137.1:8093/m?k=123456');"
                           "const h=require('crypto').createHash('sha1').update(m.modules.map(r=>r.map(b=>b?1:0).join('')).join('')).digest('hex');"
                           "console.log(JSON.stringify({v:m.version,n:m.size,h:h,w:q.wifi('Mitt \"nett\"; 2','p;q'),s:q.svg('A').slice(0,4),"
                           "feil:(()=>{try{q.make('x'.repeat(300));return null}catch(e){return e.message}})()}))"],
                          cwd=str(HER), capture_output=True, text=True, timeout=20)
    try:
        qd = json.loads(node.stdout.strip().splitlines()[-1])
    except Exception:
        qd = {}
    sjekk("qr: adressen med koden gir samme kode som da den ble kontrollert", qd.get("v") == 3 and qd.get("n") == 29
          and qd.get("h") == "0ead653403441de8033db544f99cd782a03070f7", str(qd) + node.stderr[:100])
    sjekk("qr: Wi-Fi-kode skjermer spesialtegn, SVG tegnes, og for lang tekst gir feil",
          qd.get("w") == 'WIFI:T:WPA;S:Mitt \\"nett\\"\\; 2;P:p\\;q;;' and qd.get("s") == "<svg" and "lang" in str(qd.get("feil")), str(qd))
    # ---- ute i felt: Tailscale, telefonens delte nett, våken PC, auto-av og brannmur
    kort = [{"navn": "Wi-Fi", "opp": True, "virtuell": False, "adresser": [{"ip": "192.168.1.95", "prefix": 24}]},
            {"navn": "Tailscale", "opp": True, "virtuell": True, "adresser": [{"ip": "100.64.0.5", "prefix": 32}]},
            {"navn": "Cellular", "opp": True, "virtuell": True, "adresser": [{"ip": "10.11.219.255", "prefix": 21}]},
            {"navn": "wg-123", "opp": True, "virtuell": True, "adresser": [{"ip": "10.252.254.214", "prefix": 32}]}]
    a = nm.adresser(8093, kort)
    sjekk("mobil: Tailscale tilbys sist som reserve, PC-ens mobilkort og VPN-tunneler tilbys ikke", [(x["type"], x["ip"]) for x in a] == [("lan", "192.168.1.95"), ("tailscale", "100.64.0.5")], str(a))
    bt = nm.adresser(8093, [{"navn": "Bluetooth Network Connection", "opp": True, "virtuell": True, "adresser": [{"ip": "172.20.10.4", "prefix": 28}]},
                            {"navn": "Wi-Fi", "opp": True, "virtuell": False, "adresser": [{"ip": "192.168.1.9", "prefix": 24}]}])
    sjekk("mobil: telefonens nett over Bluetooth tas med selv om kortet ellers er virtuelt, og står først", [(x["type"], x.get("vei")) for x in bt] == [("delt", "bluetooth"), ("lan", None)], str(bt))
    sjekk("mobil: VPN som tar trafikken til telefonen oppdages", nm.rute_utenom(bt, lambda ip: "10.9.9.9") == "10.9.9.9" and nm.rute_utenom(bt, lambda ip: "172.20.10.4") is None)
    sjekk("mobil: veien en forespørsel kom inn kjennes igjen", nm.vei_inn("172.20.10.1", bt) == "delt" and nm.vei_inn("192.168.1.20", bt) == "lan" and nm.vei_inn("127.0.0.1", bt) is None
          and nm.vei_inn("100.90.1.2", a) == "tailscale" and nm.fast_adresse(8093).endswith(".local:8093"))
    delt = nm.adresser(8093, [{"navn": "Wi-Fi", "opp": True, "virtuell": False, "adresser": [{"ip": "172.20.10.3", "prefix": 28}]},
                              {"navn": "Ethernet 4", "opp": True, "virtuell": False, "adresser": [{"ip": "192.168.42.17", "prefix": 24}]}, kort[1]])
    sjekk("mobil: telefonens delte nett (iPhone og Android) kjennes igjen og står først", [x["type"] for x in delt] == ["delt", "delt", "tailscale"] and {x["vei"] for x in delt[:2]} == {"usb", "wifi"}, str(delt))
    ts = nm.tolk_tailscale(json.dumps({"BackendState": "Running", "Self": {"TailscaleIPs": ["100.64.0.5", "fd7a::1"], "DNSName": "pc.tail1.ts.net."},
        "Peer": {"a": {"HostName": "localhost", "DNSName": "iphone-test.tail1.ts.net.", "OS": "iOS", "Online": False, "LastSeen": "2026-10-03T23:20:29Z"},
                 "b": {"HostName": "server", "OS": "linux", "Online": True}, "c": {"HostName": "Pixel", "OS": "android", "Online": True, "CurAddr": "1.2.3.4:5"}}}))
    sjekk("tailscale: bare telefoner tas med, den som er på først, og localhost får DNS-navnet",
          [(t["navn"], t["paa"], t["direkte"]) for t in ts["telefoner"]] == [("Pixel", True, True), ("iphone-test", False, False)] and ts["ip"] == "100.64.0.5" and ts["navn"] == "pc.tail1.ts.net", str(ts))
    fakta = {"kort": [], "mobil_paa": True, "port": 8093, "nar": {"100.64.0.5": True}, "skriv": False, "brannmur": True, "hotspot": {}, "arp": 1, "wifi": None,
             "adr_typer": ["tailscale"], "mobilkort": True, "lokk": {"strom": 0, "batteri": 1}, "tailscale": dict(ts, telefoner=[ts["telefoner"][1]])}
    r_ = {x["id"]: x for x in nm.sjekkliste(fakta)}
    sjekk("oppsett: telefonen av i Tailscale, mobilkortet og lokket forklares med hva du gjør",
          r_["tailscale"]["status"] == "ok" and r_["telefon"]["status"] == "merk" and "iphone-test" in r_["telefon"]["detalj"][0] and "2026-10-03" in r_["telefon"]["detalj"][0]
          and r_["mobilkort"]["status"] == "merk" and "tvillingsim" in r_["mobilkort"]["detalj"][0] and r_["lokk"]["fiks"] == "lokk" and "batteri" in r_["lokk"]["detalj"][0], json.dumps(r_, ensure_ascii=False)[:400])
    r2 = {x["id"]: x for x in nm.sjekkliste(dict(fakta, adr_typer=["delt"], tailscale={"installert": True, "paa": False, "telefoner": [], "helse": []}))}
    sjekk("oppsett: på telefonens delte nett er Tailscale av og mobilkortet ikke noe å bry seg om", r2["delt"]["status"] == "ok" and r2["tailscale"]["status"] == "ok" and "mobilkort" not in r2, str(list(r2)))
    r3 = {x["id"]: x for x in nm.sjekkliste(dict(fakta, tailscale={"installert": True, "paa": False, "telefoner": [], "helse": []}))}
    sjekk("oppsett: reserven av er et merke, ikke en feil", r3["tailscale"]["status"] == "merk")
    r4 = {x["id"]: x for x in nm.sjekkliste(dict(fakta, adr_typer=["lan"], utenom="10.9.9.9"))}
    sjekk("oppsett: uten telefonens nett vises hovedveien, og et VPN i veien er en feil", r4["delt"]["status"] == "merk" and r4["utenom"]["status"] == "feil" and "10.9.9.9" in r4["utenom"]["detalj"][0])
    sjekk("mobil: brannmurregelen dekker lokalt nett og Tailscale", "-RemoteAddress LocalSubnet,100.64.0.0/10" in nm.brannmur_skript(8093))
    # auto-av forlenges mens en telefon er i bruk, men har et tak
    gml = {k: nm.M.get(k) for k in ("server", "til", "start", "okter")}
    try:
        naa = time.time()
        nm.M.update(server=object(), start=naa - 4 * 3600, til=naa + 60, okter={})
        tok_ = nm._ny_okt("10.1.1.1", "iPhone")
        nm.okt_for(tok_)
        forlenget = nm.M["til"] - naa
        nm.M.update(start=naa - nm.MAKS_PAA + 120, til=naa + 60)
        nm.okt_for(tok_)
        tak = nm.M["til"] - naa
        sjekk("mobil: porten holdes oppe mens telefonen brukes, men ikke lenger enn taket", forlenget >= nm.FORLENG - 2 and tak <= 122, f"{forlenget:.0f} {tak:.0f}")
    finally:
        nm.M.update({k: v for k, v in gml.items() if v is not None})
        if gml.get("start") is None:
            nm.M.pop("start", None)
    # huskning på Tailscale-identitet
    import tempfile as _tf2
    gml_par, gml_srv = nm.PAR_FIL, nm.M["server"]
    with _tf2.TemporaryDirectory() as d_:
        try:
            nm.PAR_FIL, nm.M["server"], nm.M["okter"] = Path(d_) / "par.json", object(), {}
            os.environ["NABE_MOBIL_TS_TEST"] = "100.101.102.103=nTESTNODE:iPhone,100.101.102.104=nANNEN:iPhone"
            t_ = nm._ny_okt("100.101.102.103", "iPhone")
            r_p = nm.par_ny(nm.okt_id(t_))
            hemmelig = nm.M["okter"][t_].get("gi_enhet") or ""
            nm.M["okter"] = {}
            sjekk("par: telefonens egen nøkkel slipper den inn fra et nytt delt nett, uten Tailscale og MAC", len(hemmelig) > 30 and nm.auto_logg_inn("172.20.10.1", "", hemmelig) is not None
                  and nm.auto_logg_inn("172.20.10.1", "", hemmelig + "x") is None and hemmelig not in nm.PAR_FIL.read_text(encoding="utf-8"))
            sjekk("par: på vanlig nett godtas nøkkelen bare når PC-eieren har tillatt det", nm.auto_logg_inn("192.168.1.50", "", hemmelig) is None)
            nm.M["okter"] = {}
            sjekk("par: en telefon over Tailscale huskes på identiteten og slipper inn uten kode, også etter at porten har vært av",
                  r_p["ok"] and r_p["enhet"]["ts"] == "nTESTNODE" and "mac" not in r_p["enhet"] and nm.auto_logg_inn("100.101.102.103") is not None, str(r_p))
            sjekk("par: en annen enhet i Tailscale eller en vanlig adresse slipper ikke inn", nm.auto_logg_inn("100.101.102.104") is None and nm.auto_logg_inn("10.0.0.9") is None
                  and nm.par_status()["liste"][0]["mac"] == "Tailscale")
        finally:
            os.environ.pop("NABE_MOBIL_TS_TEST", None)
            nm.PAR_FIL, nm.M["server"], nm.M["okter"] = gml_par, gml_srv, {}
    html = (HER / "nabe_mobil.html").read_text(encoding="utf-8")
    sjekk("mobil: telefonsiden har frist på forespørsler, ber ikke to ganger samtidig og sier fra ved usikker skriving",
          all(x in html for x in ("hentMedFrist", "pollGaar", "Usikkert om det kom fram", "kontaktTips", "pollNeste")) and "setInterval(() => { pollVerdier" not in html)
    sjekk("mobil: telefonsiden har snarveier, trend på åpent punkt og steg for settpunkt",
          all(x in html for x in ("Åpent på PC-en", "Sist brukt", "function tegSpor", 'id="arkSpor"', "data-steg", "function finnEnhet")))
    pc = (HER / "js" / "nabe-mobil.js").read_text(encoding="utf-8")
    ki = pc[pc.index("function kiTekst"):pc.index("const nb = (par)")]
    sjekk("mobil: veiviseren har telefonens nett først og Tailscale som reserve",
          all(x in pc for x in ("function telefonVei", "function tailscaleVei", "function annenVei", "meldAktiv")) and 0 <= pc.find("['telefon', ") < pc.find("['tailscale', "))
    sjekk("mobil: hjelpeteksten til KI inneholder verken konto, adresser eller navn", not any(x in ki for x in (".konto", ".ip}", ".navn", "d.fast", "adresser")), ki[:200])

    # Replikkene for igangkjøring følger husreglene: begge språk, ingen tankestrek, ingen utrop
    tekst = (HER / "js" / "nabe-dialoger-igang.js").read_text(encoding="utf-8")
    hend = re.findall(r"^  (\w+): \{pause:", tekst, re.M)
    linjer_ = [l for l in re.findall(r"'((?:[NO]: )?[^']+ \| [^']+)'", tekst)]
    sjekk("replikker: igangkjøringen har hendelser og linjer, alle på to språk", len(hend) >= 10 and len(linjer_) >= 40, f"{len(hend)} hendelser, {len(linjer_)} linjer")
    sjekk("replikker: ingen tankestrek og ingen utrop", "—" not in tekst and "–" not in tekst and "!" not in tekst.replace("!==", "").replace("!=", ""), "")
    sjekk("replikker: NABO skriver med små bokstaver", all(not re.match(r"O: [A-ZÆØÅ]", l) for l in linjer_), str([l for l in linjer_ if re.match(r"O: [A-ZÆØÅ]", l)][:2]))
    # Hotspot: skriptet kan bare slå på noe etter at tørrkjøringen er sjekket, svar tolkes strengt, og feil får en lesbar tekst
    ps = nm.HOTSPOT_SETT_PS
    sjekk("hotspot: tørrkjøring avslutter skriptet før noe slås på", "$Torr" in ps and ps.index("if ($Torr) { Ut @{ok = $true; torr = $true; paa = $false") < ps.index("StartTetheringAsync")
          and ps.count("StartTetheringAsync") == 1 and ps.count("StopTetheringAsync") == 1)
    sjekk("hotspot: tunneler og VPN-kort velges sist som kilde", "fortinet" in ps and "wireguard" in ps and "$skal -= 30" in ps)
    sjekk("hotspot: svaret fra Windows tolkes strengt", nm.tolk_hotspot('{"ok":true,"paa":true,"ssid":"A","passord":"b"}')["ssid"] == "A"
          and nm.tolk_hotspot("rot")["ok"] is False and nm.tolk_hotspot("")["ok"] is False and nm.tolk_hotspot("[1,2]")["ok"] is False)
    sjekk("hotspot: kjente feil får en lesbar tekst, ukjente viser koden", "Wi-Fi" in nm.hotspot_feiltekst({"status": "WiFiDeviceOff"})[0]
          and "Rart" in nm.hotspot_feiltekst({"status": "Rart", "melding": "x"})[0] and nm.hotspot_feiltekst({"status": "IngenKilde"})[1].startswith("Windows has no"))
    th = kall("/api/mobil/hotspot/paa", {"torr": True})
    sjekk("hotspot: tørrkjøring over API-et endrer ingenting", th.get("status") in ("done", "error") and th.get("paa") is not True
          and (th.get("status") == "error" or (th.get("torr") is True and th.get("kilde"))), str(th)[:250])
    ta = kall("/api/mobil/hotspot/av", {"torr": True})
    sjekk("hotspot: avslåing i tørrkjøring endrer ingenting", ta.get("status") in ("done", "error") and ta.get("paa") is not True, str(ta)[:200])

    # Popups med omtanke: hvert overlegg som har en oppføring finnes, og kommentarene under bekreftelsene finnes
    pop = (HER / "js" / "nabe-popup.js").read_text(encoding="utf-8")
    ider = re.findall(r"^    (\w+Overlay): \(\) =>", pop, re.M)
    korpus = (HER / "index.html").read_text(encoding="utf-8") + "".join(f.read_text(encoding="utf-8") for f in (HER / "js").glob("*.js")) + (HER / "app.js").read_text(encoding="utf-8")
    savner = [i for i in ider if i not in korpus.replace("js/nabe-popup.js", "")]
    sjekk("popup: hvert overlegg med identitet finnes i appen", len(ider) >= 20 and not [i for i in ider if korpus.count(i) < 2], f"{len(ider)} oppføringer, mangler: {[i for i in ider if korpus.count(i) < 2]}")
    igang = (HER / "js" / "nabe-dialoger-igang.js").read_text(encoding="utf-8")
    sjekk("popup: bekreftelsene har kommentarer å velge mellom", all(f"popup{n}:" in igang for n in ("Skriv", "Frigi", "Slett")))
    appjs = (HER / "app.js").read_text(encoding="utf-8")
    sjekk("popup: skriv og frigi bruker kortet med før og etter", "nabeBekreft(msg, {kort, tittel" in appjs and "dlgKortHtml" in appjs and "Skriver til anlegget" in appjs)
    # Appen på hjemskjermen: ikonet er en gyldig PNG i riktig størrelse, og manifestet peker på det
    import struct as _st
    import zlib as _zl
    ik = nm.ikon_png(180)
    w_, h_ = _st.unpack(">II", ik[16:24])
    idat, i_ = b"", 8
    while i_ < len(ik):
        n_ = _st.unpack(">I", ik[i_:i_ + 4])[0]
        if ik[i_ + 4:i_ + 8] == b"IDAT":
            idat += ik[i_ + 8:i_ + 8 + n_]
        i_ += 12 + n_
    sjekk("app: ikonet er en gyldig PNG i riktig størrelse", ik[:8] == b"\x89PNG\r\n\x1a\n" and (w_, h_) == (180, 180) and len(_zl.decompress(idat)) == 180 * (180 * 3 + 1), f"{w_}x{h_}")
    sjekk("app: manifestet vil ha en app uten nettleserramme med ikon", nm.MANIFEST["display"] == "standalone" and nm.MANIFEST["start_url"] == "/m"
          and all(i["src"].startswith("/m/ikon/") for i in nm.MANIFEST["icons"]))
    side = (HER / "nabe_mobil.html").read_text(encoding="utf-8")
    sjekk("app: siden har hjemskjerm-merkene og trygge områder", all(x in side for x in ("apple-mobile-web-app-capable", "apple-touch-icon", "viewport-fit=cover", "env(safe-area-inset-bottom)", "manifest.webmanifest")))
    # Husket telefon: kjennes igjen på MAC-adressen, bare der den skal stoles på
    import tempfile as _tf
    gammel_par, gammel_mac, gammel_server = nm.PAR_FIL, nm.mac_for, nm.M["server"]
    nm.PAR_FIL = Path(_tf.mkdtemp(prefix="nabe-par-")) / "par.json"
    nm.M["server"] = object()
    nm.M["okter"] = {}
    kjente = {"192.168.137.5": "02:11:22:33:44:55", "10.0.0.5": "02:11:22:33:44:55", "192.168.137.6": "02:99:99:99:99:99"}
    nm.mac_for = lambda ip: kjente.get(ip, "")
    try:
        tok0 = nm._ny_okt("192.168.137.5", "iPhone", "Mozilla/5.0 (iPhone)")
        sjekk("par: en telefon uten at den er husket logges ikke inn av seg selv", nm.auto_logg_inn("192.168.137.5") is None)
        r_ = nm.par_ny(nm.okt_id(tok0))
        sjekk("par: å huske en telefon lagrer MAC-adressen og navnet", r_["ok"] and r_["enhet"]["mac"] == "02:11:22:33:44:55" and r_["enhet"]["navn"] == "iPhone", str(r_))
        sjekk("par: en husket telefon på hotspotet får en økt uten kode", nm.okt_for(nm.auto_logg_inn("192.168.137.5", "UA")) is not None)
        sjekk("par: en annen telefon på hotspotet slipper ikke inn", nm.auto_logg_inn("192.168.137.6") is None and nm.auto_logg_inn("192.168.137.77") is None)
        sjekk("par: samme MAC på vanlig nett slipper ikke inn før det er slått på", nm.auto_logg_inn("10.0.0.5") is None)
        nm.par_lan(True)
        sjekk("par: på vanlig nett slipper den inn når PC-eieren har slått det på", nm.okt_for(nm.auto_logg_inn("10.0.0.5")) is not None)
        nm.par_lan(False)
        st_ = nm.par_status()
        sjekk("par: listen viser telefonen med maskert MAC", len(st_["liste"]) == 1 and "••" in st_["liste"][0]["mac"] and "02:11:22:33:44:55" not in str(st_), str(st_))
        nm.par_glem(r_["enhet"]["id"])
        sjekk("par: etter at den er glemt kjennes den ikke igjen", nm.auto_logg_inn("192.168.137.5") is None and nm.par_status()["liste"] == [])
        nm.M["server"] = None
        nm.par_ny("finnes-ikke")
        sjekk("par: uten mobiltilgang på logges ingen inn", nm.auto_logg_inn("192.168.137.5") is None)
        nm.mac_for = lambda ip: ""
        nm.M["server"] = object()
        tok1 = nm._ny_okt("192.168.137.9", "Mobil")
        r_u = nm.par_ny(nm.okt_id(tok1))
        sjekk("par: finner NABE ikke MAC-adressen, huskes telefonen på sin egen nøkkel", r_u["ok"] and "mac" not in r_u["enhet"] and r_u["enhet"]["nokkel"], str(r_u))
        sjekk("par: navn fra nettleseren", nm.navn_fra_ua("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)") == "iPhone"
              and nm.navn_fra_ua("Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) Chrome/120") == "Pixel 8 Pro" and nm.navn_fra_ua("") == "Mobil")
        sjekk("par: MAC-adresser normaliseres, og skrot avvises", nm.mac_normaliser("AA-BB-CC-DD-EE-FF") == "aa:bb:cc:dd:ee:ff" and nm.mac_normaliser("xyz") == "")
    finally:
        nm.PAR_FIL, nm.mac_for, nm.M["server"] = gammel_par, gammel_mac, gammel_server
        nm.M["okter"] = {}

    # En telefon er én rad, uansett hvor mange ganger den har logget inn
    nm.M["okter"] = {}
    t1 = nm._ny_okt("10.1.1.1", "iPhone")
    t2 = nm._ny_okt("10.1.1.1", "iPhone")
    t3 = nm._ny_okt("10.1.1.2", "Pixel")
    nm.M["okter"][t1]["sist"] -= 50
    kopi_ = [(nm.okt_id(t), dict(o)) for t, o in nm.M["okter"].items()]
    g_ = nm.gruppe_okter(kopi_)
    sjekk("par: samme telefon vises som én rad, med den nyeste økten", len(g_) == 2 and {o["ip"] for _, o in g_} == {"10.1.1.1", "10.1.1.2"}
          and [oid for oid, o in g_ if o["ip"] == "10.1.1.1"] == [nm.okt_id(t2)], str(g_)[:200])
    sjekk("par: å kaste ut en telefon fjerner alle øktene dens og bare dem", nm.kast_telefon(nm.okt_id(t2)) == 2 and list(nm.M["okter"]) == [t3] and nm.kast_telefon("finnes-ikke") == 0)
    nm.M["okter"] = {}

    # Test oppsettet: ren funksjon fra fakta til en liste, hver linje med status og hva du kan gjøre.
    kabel_ok = {"navn": "Ethernet", "kabel": True, "opp": True, "adresser": [{"ip": "10.20.30.50", "prefix": 24}]}
    bra = nm.sjekkliste({"kort": [kabel_ok], "mobil_paa": True, "port": 8093, "nar": {"10.20.30.50": True}, "skriv": False, "brannmur": True,
                         "hotspot": {"paa": True, "ssid": "NABE", "klienter": 1}, "arp": 3, "wifi": None})
    sjekk("oppsett: alt i orden gir bare ok, og skriving av er ok", all(r["status"] == "ok" for r in bra) and {r["id"] for r in bra} >= {"kabel", "mobil", "nar", "brannmur", "hotspot", "arp", "skriv"}, str([(r["id"], r["status"]) for r in bra]))
    darlig = {r["id"]: r for r in nm.sjekkliste({"kort": [dict(kabel_ok, adresser=[{"ip": "169.254.3.4", "prefix": 16}])], "mobil_paa": True, "port": 8093,
                                                  "nar": {"10.0.0.5": False}, "skriv": True, "brannmur": False, "hotspot": {"paa": False, "kan": True}, "arp": 0, "wifi": "WLAN"})}
    sjekk("oppsett: selvtildelt adresse gir tilbud om Koble direkte", darlig["kabel"]["status"] == "merk" and darlig["kabel"]["fiks"] == "lokal", str(darlig["kabel"]))
    sjekk("oppsett: en port som ikke svarer er en feil, med brannmuren som tiltak", darlig["nar"]["status"] == "feil" and darlig["nar"]["fiks"] == "brannmur", str(darlig["nar"]))
    sjekk("oppsett: manglende brannmurregel og hotspot av har hvert sitt tiltak", darlig["brannmur"]["fiks"] == "brannmur" and darlig["hotspot"]["fiks"] == "hotspot", str((darlig["brannmur"], darlig["hotspot"])))
    sjekk("oppsett: skriving på er et merke, og et ukjent oppslag sier at det er ukjent", darlig["skriv"]["status"] == "merk" and darlig["arp"]["status"] == "ukjent")
    av = {r["id"]: r for r in nm.sjekkliste({"kort": [], "mobil_paa": False, "port": 8093, "nar": {}, "skriv": False, "brannmur": None, "hotspot": {}, "arp": 1, "wifi": None})}
    sjekk("oppsett: mobiltilgang av gir tiltaket Slå på, og ingen porttest", av["mobil"]["fiks"] == "start" and "nar" not in av and av["brannmur"]["status"] == "ukjent", str(list(av)))
    sjekk("oppsett: sammendraget teller", nm.sjekk_sammendrag(bra)["ok"] == len(bra) and nm.sjekk_sammendrag(list(darlig.values()))["feil"] == 1)
    sjekk("oppsett: titler og detaljer finnes på begge språk", all(len(r["tittel"]) == 2 and all(r["tittel"]) for r in list(darlig.values()) + bra))
    # Offentlig nett uten regel er en feil, ikke et råd. Et gjestenett får en egen advarsel. Sperret hotspot sier hvorfor.
    off = {r["id"]: r for r in nm.sjekkliste({"kort": [], "mobil_paa": True, "port": 8093, "nar": {"192.168.2.5": True}, "skriv": False, "brannmur": False,
                                               "hotspot": {"paa": False, "kan": True}, "arp": 0, "wifi": "Wi-Fi", "hotspot_sperret": True,
                                               "wifi_profil": {"navn": "Firma Gjest", "kat": "Public"}})}
    sjekk("oppsett: offentlig nett uten brannmurregel er en feil med tiltaket Åpne", off["brannmur"]["status"] == "feil" and off["brannmur"]["fiks"] == "brannmur" and "Firma Gjest" in off["brannmur"]["tittel"][0] + off["brannmur"]["detalj"][0], str(off["brannmur"]))
    sjekk("oppsett: gjestenett får egen advarsel, og sperret hotspot har ikke tiltaket Slå på", off["wifi_iso"]["status"] == "merk" and off["hotspot"]["fiks"] == "" and "sperret" in off["hotspot"]["tittel"][0], str((off.get("wifi_iso"), off["hotspot"])))
    privat = {r["id"]: r for r in nm.sjekkliste({"kort": [], "mobil_paa": True, "port": 8093, "nar": {}, "skriv": False, "brannmur": False, "hotspot": {}, "arp": 0, "wifi": "Wi-Fi",
                                                  "wifi_profil": {"navn": "Kontor", "kat": "Private"}})}
    sjekk("oppsett: privat nett uten regel er bare et merke, og vanlig navn gir ingen gjestevarsel", privat["brannmur"]["status"] == "merk" and "wifi_iso" not in privat)

    # Loggen over hva telefonen gjorde: strukturert, i en fil, nyeste først, og den holder seg liten.
    import tempfile as _tf
    _gammel = nm.LOGG_FIL
    with _tf.TemporaryDirectory() as _d:
        nm.LOGG_FIL = Path(_d) / "logg.jsonl"
        try:
            nm.M["logg"].clear()
            nm.logg("a1", "Satte 50 på analog-value,1 @ 10.0.0.5", type="skriv", navn="iPhone", ip="10.0.0.9", enhet="10.0.0.5", punkt="analog-value,1", verdi=50, ok=True)
            nm.logg("a1", "Slapp analog-value,1 @ 10.0.0.5", type="slipp", navn="iPhone", ok=True)
            h = nm.logg_historikk()
            sjekk("mobillogg: nyeste først, med navn, enhet, punkt og verdi", [x["type"] for x in h] == ["slipp", "skriv"] and h[1]["navn"] == "iPhone" and h[1]["verdi"] == 50 and h[1]["enhet"] == "10.0.0.5", str(h))
            nm.M["logg"].clear()
            sjekk("mobillogg: ligger i filen, så den overlever at porten slås av", len(nm.logg_historikk()) == 2)
            for i in range(nm.LOGG_MAKS + 300):
                nm.logg("a1", "x" * 800 + str(i))
            sjekk("mobillogg: filen holder seg liten og beholder de nyeste", nm.LOGG_FIL.stat().st_size < 500_000 and nm.logg_historikk(5)[0]["tekst"].endswith(str(nm.LOGG_MAKS + 299)), str(nm.LOGG_FIL.stat().st_size))
        finally:
            nm.LOGG_FIL = _gammel
            nm.M["logg"].clear()
    sjekk("mobillogg: telefonen når ikke sjekk, logg eller tømming, men kan lese testhistorikken",
          not nm.regler("POST", "/api/mobil/sjekk", {}, True, 10)["ok"] and not nm.regler("GET", "/api/mobil/logg", None, True, 10)["ok"]
          and not nm.regler("POST", "/api/mobil/logg/tom", {}, True, 10)["ok"] and nm.regler("GET", "/api/test/svar-historikk", None, False, 10)["ok"])

    # Telefonsiden og PC-dialogen har det de skal ha for å tåle tapt kontakt, holde skjermen våken og vise før og etter.
    _html = (HER / "nabe_mobil.html").read_text(encoding="utf-8")
    sjekk("mobilside: tapt kontakt, våken skjerm, vibrasjon og før og etter finnes",
          all(x in _html for x in ("function kobling(", "navigator.wakeLock.request", "const hapt =", "function forEtter(", "svar-historikk", "Mistet kontakten med PC-en")))
    _js = (HER / "js" / "nabe-mobil.js").read_text(encoding="utf-8") + (HER / "js" / "nabe-besok.js").read_text(encoding="utf-8")
    sjekk("mobildialog: test oppsettet, logg som kan kopieres og lastes ned, og testene i rapporten", all(x in _js for x in ("sjekkHtml", "logg-csv", "/api/mobil/sjekk", "svarRader", "telefonRader")))

    # Brukeren vil ikke ha statusprikker (farget ●-prikk som sier at noe er på, av eller tilkoblet). Aldri, i noe UI.
    kilder = "".join((HER / f).read_text(encoding="utf-8") for f in ("nabe.css", "nabe_mobil.html", "app.js", "index.html")) \
        + "".join(f.read_text(encoding="utf-8") for f in (HER / "js").glob("*.js"))
    forbudt = ("prot-prikk", "tp-prikk", "fo-prikk", "ss-prikk", "lk-puls", "ss-funn i{", "nabo-prikk", "kort-brikke i{", ".an-rad .prikk", "pille::before",
               "lokal-rad.aktiv::before", "delvis::after", ".mb-ok i{", "sk-prikk", "content:'● '",
               "dev-ip::before", ".vsub-prikk{width", ".prot-skille i{width", "prot-filter button i{width")
    funnet = [x for x in forbudt if x in kilder]
    sjekk("ingen statusprikker: de er fjernet og kommer ikke tilbake", not funnet, str(funnet))
    sjekk("ingen statusprikker: tilstand står med ord eller symbol", "fo-prio" in kilder and "ss-ny" in kilder and "nabo-pa" in kilder and "lk-stolpe" in kilder)
    # «I orden» i topologien er en hake, ikke en fylt sirkel, i både kartet og eksporten
    _kart = (HER / "js" / "nabe-kart.js").read_text(encoding="utf-8")
    _keks = (HER / "js" / "nabe-kart-eksport.js").read_text(encoding="utf-8")
    sjekk("topologi: i orden er en hake, ikke en prikk", 'ok: \'<path d="M2.4 6.4' in _kart and "ok: (f) => `<path d=\"M2.4 6.4" in _keks and 'r="3.6"' not in _kart + _keks)
    # Esc lukker øverste overlegg også når filen som bygde det ikke selv lytter etter Esc
    _pop = (HER / "js" / "nabe-popup.js").read_text(encoding="utf-8")
    sjekk("popup: Esc lukker øverste overlegg som ingen andre tok seg av", "e.key !== 'Escape'" in _pop and ".gs-close" in _pop and "setTimeout" in _pop)
    # En regnet respons: første ordens, dødtid 3 s, tidskonstant 8 s, 0,25 grader per prosent
    def serie(fra, til, v0, n=30):
        ut = []
        for t in range(n):
            v = v0 if t < 3 else v0 + (til - fra) * 0.25 * (1 - 2.718281828 ** (-(t - 3) / 8.0))
            ut.append((float(t), round(v, 3)))
        return ut
    s1 = nsv.analyser_steg(20.0, serie(0, 50, 20.0), 0, 50, 0.01)
    sjekk("svar: dødtid og 63 % regnes ut fra serien", s1["reagerte"] and 3 <= s1["dode_s"] <= 5 and 10 <= s1["t63_s"] <= 14, str(s1))
    s2 = nsv.analyser_steg(s1["slutt"], serie(50, 100, s1["slutt"]), 50, 100, 0.01)
    r2 = nsv.oppsummer([s1, s2], 30)
    sjekk("svar: forsterkning per 10 % og jevnt svar", abs(r2["per_10"] - 2.5 * 0.9) < 0.6 and r2["lineaer"] is True and r2["retning"] == "opp", str(r2))
    flat = nsv.analyser_steg(20.0, [(float(t), 20.0 + (0.004 if t % 2 else -0.004)) for t in range(30)], 0, 100, 0.005)
    sjekk("svar: støy er ikke respons", not flat["reagerte"] and nsv.oppsummer([flat], 30)["dom"] == "ingen", str(flat))
    stum = nsv.analyser_steg(20.0, [(float(t), None) for t in range(30)], 0, 100, 0.005)
    rs, rb = nsv.oppsummer([stum], 30), nsv.oppsummer([s1, stum], 30)
    sjekk("svar: en måling som ikke svarte, er ikke utstyr uten respons", rs["dom"] == "ulest" and rs["uten_svar"] == [] and rb["ulest"] == [1] and rb["uten_svar"] == [] and rb["dom"] in ("ok", "treg"), f"{rs} {rb}")

    # Bruker enhet 127.0.0.3 som resten av testen allerede har skrevet til. Kjøres sist, så den ikke forstyrrer andre.
    addr = "127.0.0.3"
    PAD = "analog-value,1"
    G = "http://127.0.0.1:18093"
    jar = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)).open

    def g(sti, data=None, hdr=None):
        h = {"Content-Type": "application/json"}
        h.update(hdr if hdr is not None else {"X-Nabe": "1"})
        req = urllib.request.Request(G + sti, data=None if data is None else json.dumps(data).encode(), headers=h)
        try:
            with op(req, timeout=60) as rr:
                return rr.status, json.loads(rr.read() or b"{}")
        except urllib.error.HTTPError as e:
            try:
                return e.code, json.loads(e.read() or b"{}")
            except Exception:
                return e.code, {}
    try:
        st = kall("/api/mobil/start", {})
        sjekk("mobil: porten slås på med kode", st.get("paa") and len(st.get("kode") or "") == 6, str(st)[:200])
        kode = st["kode"]
        sjekk("mobil: uten innlogging kommer ingenting gjennom", g("/api/poll", {"targets": {}})[0] == 401)
        sjekk("mobil: feil kode avvises", g("/m/logginn", {"kode": "x" + kode})[0] == 403)
        sjekk("mobil: innlogging uten X-Nabe-header avvises", g("/m/logginn", {"kode": kode}, {})[0] == 403)
        sjekk("mobil: riktig kode gir økt", g("/m/logginn", {"kode": kode})[1].get("ok") is True)
        sjekk("mobil: styringen av porten er stengt for telefonen", all(g(s, {} if s not in ("/api/mobil", "/api/lokal") else None)[0] == 403 for s in ("/api/mobil", "/api/lokal", "/api/lokal/sett", "/api/mobil/skriv", "/api/start")))
        sjekk("mobil: skriving er av som standard, slipp virker", g("/api/write", {"address": addr, "objid": PAD, "value": 50, "priority": 8})[0] == 403
              and g("/api/write", {"address": addr, "objid": PAD, "release": True, "priority": 8})[0] == 200)
        kall("/api/mobil/skriv", {"tillat": True})
        kall("/api/mobil/maks", {"min": 5})
        c, w = g("/api/write", {"address": addr, "objid": PAD, "value": 55, "priority": 1, "auto_release_min": 999})
        sjekk("mobil: skriving virker når den er på, med kuttet slippetid", c == 200 and w.get("status") == "done" and w.get("auto_release_min") == 5, str(w))
        sjekk("mobil: nødprioritet ble 8 i skrivelogg", kall("/api/writelog")["entries"][0].get("priority") == 8)
        c, t = g("/api/test/svar", {"address": addr, "padrag": PAD, "maaling": PAD, "trinn": [0, 100], "pause_s": 6, "prioritet": 2})
        sjekk("svar: et settpunkt i grader settes aldri til 0 og 100 for å se hva som skjer", t.get("status") == "error" and "prosent" in t.get("error", ""), str(t))
        i_loop(lambda: APPS[addr].add_object(AnalogValueObjectCmd(objectIdentifier=("analog-value", 2), objectName="SIM_SB401", presentValue=20.0, relinquishDefault=20.0,
                                                                  units="percent", description="Ventil", statusFlags=[0, 0, 0, 0])))
        PAD = "analog-value,2"
        # What somebody has forced is not to be let go of by a test, steps are per cent, and two presses at once are one test
        svar_kropp = {"address": addr, "padrag": PAD, "maaling": PAD, "trinn": [0], "pause_s": 5, "baseline_s": 0}
        kall("/api/write", {"address": addr, "objid": PAD, "value": 33, "priority": 8})
        nei = kall("/api/test/svar", svar_kropp)
        sjekk("svar: er pådraget tvunget fra før, startes ingen test, og det står som det sto", nei.get("status") == "error" and "33" in nei.get("error", "")
              and next(o for o in APPS[addr].iter_objects() if o.objectName == "SIM_SB401").presentValue == 33, str(nei))
        kall("/api/write", {"address": addr, "objid": PAD, "release": True, "priority": 8})
        sjekk("svar: et trinn utenfor 0 til 100 prosent avvises", kall("/api/test/svar", {**svar_kropp, "trinn": [0, 150]}).get("status") == "error")
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(4) as ex:
            to = list(ex.map(lambda _: kall("/api/test/svar", svar_kropp), range(4)))
        sjekk("svar: flere trykk på en gang blir én test", sum(x.get("status") == "started" for x in to) == 1, str(to))
        for x in to:
            if x.get("id"):
                for _ in range(40):
                    if kall("/api/test/svar/" + x["id"]).get("test", {}).get("fase") == "ferdig":
                        break
                    time.sleep(.5)
        c, t = g("/api/test/svar", {"address": addr, "padrag": PAD, "maaling": PAD, "trinn": [0, 100], "pause_s": 6, "prioritet": 2})
        sjekk("svar: starter fra mobil", c == 200 and t.get("status") == "started", str(t))
        sjekk("svar: en test til samtidig avvises", g("/api/test/svar", {"address": addr, "padrag": PAD, "maaling": PAD, "trinn": [0], "pause_s": 5})[1].get("status") == "error")
        d = {}
        for _ in range(60):
            d = g("/api/test/svar/" + t["id"])[1].get("test", {})
            if d.get("fase") == "ferdig":
                break
            time.sleep(1)
        sjekk("svar: testen går til ende med to trinn, dom og måleserie", d.get("status") == "ferdig" and len(d.get("steg", [])) == 2 and len(d.get("serie", [])) >= 10 and d["resultat"]["dom"] in ("ingen", "ok", "treg"), str(d)[:300])
        sjekk("svar: pådraget slippes til slutt", d.get("sluppet") is True and kall("/api/writelog")["entries"][0].get("action") == "release", str(d.get("feil")))
        foer_ = len(kall("/api/writelog")["entries"])
        c, u = g("/api/test/svar", {"address": addr, "padrag": PAD, "maaling": "analog-input,987654", "trinn": [0, 100], "pause_s": 5, "prioritet": 2})
        for _ in range(60):
            if not u.get("id"):
                break
            d = g("/api/test/svar/" + u["id"])[1].get("test", {})
            if d.get("fase") == "ferdig":
                break
            time.sleep(.5)
        sjekk("svar: svarer ikke målingen, skrives ingenting", u.get("status") == "started" and d.get("status") == "feil" and d.get("skrevet") is False and len(kall("/api/writelog")["entries"]) == foer_, f"{u} {str(d)[:200]}")
        c, a = g("/api/test/svar", {"address": addr, "padrag": "binary-value,1", "maaling": "analog-input,0"})
        sjekk("svar: bare analoge pådrag", a.get("status") == "error")
        with urllib.request.urlopen(urllib.request.Request(G + "/m/lev-logo.js", headers={"Accept-Encoding": "gzip"}), timeout=30) as rr:
            pakket, rå = rr.headers.get("content-encoding"), rr.read()
        sjekk("mobil: store svar komprimeres, så de går fort over mobilnettet", pakket == "gzip" and len(rå) < 0.6 * (HER / "js" / "nabe-lev-logo.js").stat().st_size, f"{pakket} {len(rå)}")
        # The phone has no internet at the plant: the typeface comes from this PC, in the page itself, and nothing is fetched from anywhere else.
        with urllib.request.urlopen(urllib.request.Request(G + "/m/skrift.js"), timeout=30) as rr:
            skr = rr.read()
        delt = {}
        for navn_ in ("ordbok", "rom", "tolk", "app"):
            try:
                with urllib.request.urlopen(G + f"/m/{navn_}.js", timeout=30) as rr:
                    delt[navn_] = rr.read().decode("utf-8")
            except urllib.error.HTTPError as e_:
                delt[navn_] = e_.code
        sjekk("mobil: telefonen får fila som leser punktnavn og alarmer fra appen, og ingen andre skript", delt["tolk"] == (HER / "js" / "nabe-tolk.js").read_text(encoding="utf-8") and "SKJEMA_ORDBOK" in str(delt["ordbok"]) and "nabeRom" in str(delt["rom"]) and delt["app"] == 404)
        sjekk("mobil: alarmene og punktsøket er åpne for telefonen, og det som bestemmer hva som følges er det ikke", g("/api/alarmer")[0] == 200 and g("/api/punktsok?q=rt")[0] == 200 and g("/api/folg/sett", {"alle": []})[0] == 403 and g("/api/folg")[0] == 403)
        mside = (HER / "nabe_mobil.html").read_text(encoding="utf-8")
        sjekk("mobil: skrifta kommer fra PC-en, og siden henter ingenting utenfra", b"data:font/woff2;base64" in skr and len(skr) < 90000 and "/m/skrift.js" in mside
              and not re.search(r'(?:src|href)="https?:|@import|url\(["\']?https?:', mside), f"{len(skr)} byte")
        for sti, typ in (("/m/manifest.webmanifest", "manifest"), ("/m/ikon/180.png", "image/png"), ("/m/ikon/512.png", "image/png")):
            try:
                with urllib.request.urlopen(G + sti, timeout=30) as rr:
                    ok_ = rr.status == 200 and typ in rr.headers.get("content-type", "") and (sti.endswith(".png") is False or rr.read(8) == b"\x89PNG\r\n\x1a\n")
            except Exception as e_:
                ok_ = False
            sjekk(f"app: {sti} serveres uten innlogging", ok_)
        try:
            urllib.request.urlopen(G + "/m/ikon/999.png", timeout=10)
            sjekk("app: ukjent ikonstørrelse gir 404", False)
        except urllib.error.HTTPError as e_:
            sjekk("app: ukjent ikonstørrelse gir 404", e_.code == 404)
        # Husk telefonen og se at den kjennes igjen av en ny nettleser uten kode
        def ny_leser(sti):
            op_ = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())).open
            try:
                with op_(urllib.request.Request(G + sti), timeout=30) as rr:
                    return rr.status, json.loads(rr.read() or b"{}") if sti == "/m/me" else {}
            except urllib.error.HTTPError as e_:
                return e_.code, {}
        kall("/api/mobil/par/lan", {"tillat": False})
        okt_ = kall("/api/mobil")["okter"][0]
        sjekk("par: en innlogget telefon kan huskes", okt_["kan_pare"] is True and okt_["par"] is False, str(okt_))
        pst = kall("/api/mobil/par", {"id": okt_["id"]})
        sjekk("par: å huske den gir en oppføring og merker økten", len(pst["par"]["liste"]) == 1 and pst["okter"][0]["par"] is True, str(pst.get("par"))[:200])
        sjekk("par: en ny nettleser slipper ikke inn utenfor hotspotet", ny_leser("/m/me")[0] == 401)
        kall("/api/mobil/par/lan", {"tillat": True})
        kall("/api/mobil/aktiv", {"address": "10.9.9.9", "device_instance": 7, "navn": "US1"})
        c_, d_ = ny_leser("/m/me")
        sjekk("mobil: telefonen får vite hvilken enhet som er åpen på PC-en", (d_.get("aktiv") or {}).get("address") == "10.9.9.9" and d_["aktiv"].get("instans") == 7, str(d_.get("aktiv")))
        kall("/api/mobil/aktiv", {"address": ""})
        sjekk("mobil: ingen åpen enhet gir ingen snarvei, og ukjent Windows-side åpnes ikke",
              ny_leser("/m/me")[1].get("aktiv") is None and kall("/api/mobil/apne", {"hva": "cmd.exe"}).get("status") == "error")
        sjekk("par: med «vanlig Wi-Fi» på slipper den husket telefonen inn uten kode", c_ == 200 and d_.get("kjent") is True, f"{c_} {d_}")
        kall("/api/mobil/par/glem", {"id": pst["par"]["liste"][0]["id"]})
        sjekk("par: etter at den er glemt er den ute igjen", ny_leser("/m/me")[0] == 401 and kall("/api/mobil")["par"]["liste"] == [])
        kall("/api/mobil/par/lan", {"tillat": False})
        sjekk("mobil: logg viser hva telefonen gjorde", any("Satte 55" in l["tekst"] for l in kall("/api/mobil")["logg"]))
        sk = next((l for l in kall("/api/mobil/logg").get("logg", []) if l.get("type") == "skriv"), {})
        sjekk("mobillogg: skrivingen står med telefon, enhet, punkt, verdi og at den gikk gjennom",
              sk.get("enhet") == addr and sk.get("punkt") == "analog-value,1" and sk.get("verdi") == 55 and sk.get("ok") is True and bool(sk.get("navn")) and bool(sk.get("ip")), str(sk))
        sjekk("mobillogg: også testen og slippet står i loggen", {"test", "slipp"} <= {l.get("type") for l in kall("/api/mobil/logg").get("logg", [])})
        sjekk("mobillogg: styringen er stengt for telefonen", g("/api/mobil/sjekk", {})[0] == 403 and g("/api/mobil/logg")[0] == 403 and g("/api/mobil/logg/tom", {})[0] == 403)
        hi = g("/api/test/svar-historikk?padrag=" + urllib.parse.quote(PAD) + "&address=" + addr)[1].get("tester", [])
        sjekk("svar: den ferdige testen er husket med tall, og kan hentes fra telefonen",
              any(x["id"] == t["id"] and len(x["steg"]) == 2 and x["resultat"] and x["address"] == addr for x in hi), str(hi)[:300])
        sjekk("svar: historikken kan filtreres bort", not kall("/api/test/svar-historikk?padrag=analog-output,99").get("tester"))
        sj = kall("/api/mobil/sjekk", {})
        sjekk("oppsett: sjekken svarer fra serveren med liste og sammendrag", sj.get("status") == "done" and {"kabel", "mobil", "hotspot"} <= {r["id"] for r in sj.get("sjekk", [])}
              and sum(sj["sammendrag"].values()) == len(sj["sjekk"]), str(sj)[:300])
        sjekk("oppsett: mobiltilgang som er på står som ok", next((r["status"] for r in sj["sjekk"] if r["id"] == "mobil"), "") == "ok")
    finally:
        kall("/api/mobil/stopp", {})
    try:
        g("/m/me")
        sjekk("mobil: porten er lukket etter stopp", False)
    except Exception:
        sjekk("mobil: porten er lukket etter stopp", True)


def laering_fil():
    """What the technician has taught NABE is kept per plant, with the last version beside it, and the start page keeps a count per plant."""
    k = "10.9.8.0/24"
    ingen = kall("/api/laering?nokkel=" + urllib.parse.quote(k))
    sjekk("laering: ingenting før noe er lagret", ingen.get("status") == "done" and ingen.get("data") is None, str(ingen))
    d1 = {"v": 1, "nokkel": k, "poster": {"dode|#7|ai,1": {"id": "dode", "til": 9999999999999}}, "monster": [], "avslatt": []}
    d2 = {"v": 1, "nokkel": k, "poster": {}, "monster": [{"id": "dode", "ord": "reserve", "til": 9999999999999}], "avslatt": []}
    kall("/api/laering", {"nokkel": k, "data": d1})
    kall("/api/laering", {"nokkel": k, "data": d2})
    tilbake = kall("/api/laering?nokkel=" + urllib.parse.quote(k))
    sjekk("laering: det som lagres kommer tilbake likt", tilbake.get("data") == d2, str(tilbake)[:200])
    import hashlib
    bak = Path(DATAMAPPE) / "laering" / (hashlib.sha1(k.encode("utf-8")).hexdigest()[:20] + ".bak")
    sjekk("laering: forrige versjon ligger ved siden av", bak.exists() and json.loads(bak.read_text(encoding="utf-8")) == d1, str(bak))
    sjekk("laering: uten anlegg lagres ingenting", kall("/api/laering", {"nokkel": "", "data": {}}).get("status") == "error")
    kall("/api/sites", {"ranges": [k], "devices": [{"address": "10.9.8.1", "device_instance": 1, "object_name": "A"}]})
    st = {"p1": 2, "p2": 1, "p3": 4, "nye": 1, "utfort": 3, "laert": 5, "lest": 1, "totalt": 1,
          "topp": [{"id": "feil-punkt", "tittel": "2 punkter med feil", "prio": 1}, {"id": "x", "tittel": "y", "prio": 3}, {"id": "z", "tittel": "w", "prio": 3}, {"id": "q", "tittel": "r", "prio": 3}]}
    r = kall("/api/sites/status", {"key": k, "status": st})
    site = kall("/api/sites").get("sites", {}).get(k, {})
    s = site.get("status", {})
    sjekk("anlegg: tallene for startsiden lagres med anlegget", r.get("status") == "done" and s.get("p1") == 2 and s.get("p3") == 4 and s.get("nye") == 1
          and len(s.get("topp", [])) == 3 and s.get("t", 0) > 0, str(s)[:200])
    sjekk("anlegg: et anlegg NABE ikke kjenner får ingen tall", kall("/api/sites/status", {"key": "10.9.7.0/24", "status": st}).get("status") == "skip")
    kall("/api/sites/status", {"key": k, "status": dict(st, p1=0, siden={"n": 3, "verst": 1})})
    s2 = kall("/api/sites").get("sites", {}).get(k, {})
    sjekk("anlegg: tellinger samme dag overskriver hverandre, og «siden sist» følger med", len(s2.get("hist", [])) == 1 and s2["hist"][0]["a"] == 5
          and s2.get("status", {}).get("siden") == {"n": 3, "verst": 1}, str(s2.get("hist"))[:160])
    kall("/api/sites/delete", {"key": k})
    import hashlib as _h
    ko = "10.9.6.0/24"
    naa = time.time()
    vis = lambda t, a, b2: {"t": t, "key": ko, "enheter": {"10.9.6.1": {"n": "X", "p": {"ao,1": ["P1", 1, a, ""], "ao,2": ["P2", 1, b2, ""]}}}}
    (Path(DATAMAPPE) / "besok").mkdir(exist_ok=True)
    (Path(DATAMAPPE) / "besok" / (_h.sha256(ko.encode("utf-8")).hexdigest()[:24] + ".json")).write_text(
        json.dumps([vis(naa - 20 * 86400, "overridden", ""), vis(naa - 10 * 86400, "overridden", ""), vis(naa - 1 * 86400, "overridden", "overridden")]), encoding="utf-8")
    ov = kall("/api/besok/overstyrt?key=" + urllib.parse.quote(ko))
    p1, p2 = ov.get("punkter", {}).get("10.9.6.1|ao,1", {}), ov.get("punkter", {}).get("10.9.6.1|ao,2", {})
    sjekk("overstyrt: alderen telles tilbake gjennom besøkene som så det, og et punkt som ikke var det før er nytt",
          ov.get("besok") == 3 and p1.get("besok") == 3 and abs(p1.get("siden", 0) - (naa - 20 * 86400)) < 5 and p2.get("besok") == 1, str(ov)[:200])
    sjekk("overstyrt: ukjent anlegg gir tomt svar", kall("/api/besok/overstyrt?key=ingen").get("punkter") == {})
    b = kall("/api/bevis")
    sjekk("bevis: antall lesinger, skriv og enheter telles fra trafikkloggen", b.get("status") == "done" and b.get("lesinger", 0) > 0 and b.get("skriv", 0) >= 1
          and b.get("enheter", 0) >= 2 and b.get("fra") and b["til"] >= b["fra"] and b["antall"] >= b["lesinger"] + b["skriv"], str(b)[:260])


def modbus():
    """Modbus TCP, read only: found, named by a register map, polled, and never written to."""
    import nabe_modbus as nm
    port = MBSIM.port
    j = vent_jobb(kall("/api/modbus/scan", {"subnet": "127.0.0.1", "port": port, "units": [1, 2, 9]})["job_id"])
    devs = (j.get("result") or {}).get("devices", [])
    adr = {d["unit"]: d["address"] for d in devs}
    sjekk("modbus: skann finner to enheter og tar ikke gatewayens «ingen enhet» for en enhet",
          sorted(adr) == [1, 2] and all(a.startswith("mb:127.0.0.1:") for a in adr.values()), str(sorted(adr)))
    sjekk("modbus: enheten får navn fra identifikasjonen", any("Room controller" in d["object_name"] for d in devs),
          str([d["object_name"] for d in devs]))

    p = vent_jobb(kall("/api/device/points", {"address": adr[1], "device_instance": 1})["job_id"])
    r = p.get("result") or {}
    sjekk("modbus: uten registerkart vises registrene som de er", r.get("modbus", {}).get("raw") is True and r.get("count") == 6,
          f"{r.get('count')} punkter")

    stum = vent_jobb(kall("/api/device/points", {"address": f"mb:127.0.0.1:{port}/9", "device_instance": 9})["job_id"])
    sjekk("modbus: en enhet som ikke svarer er en feil med ord, ikke en enhet uten punkter", stum.get("status") == "error" and "Gatewayen" in str(stum.get("error")), str(stum.get("error")))

    # one register gets a name: the device has as many registers as before, and is not asked for the ones it does not have
    e = kall("/api/modbus/punkt", {"address": adr[1], "objid": "analog-value,0", "felter": {"name": "Tur", "scale": 0.1, "unit": "°C"}})
    r = (vent_jobb(kall("/api/device/points", {"address": adr[1], "device_instance": 1})["job_id"]).get("result") or {})
    navn = {x["objid"]: x["name"] for x in r.get("points", [])}
    kall("/api/modbus/punkt", {"address": adr[1], "objid": "analog-value,0", "felter": {"name": "", "scale": 1, "unit": ""}})
    r2 = (vent_jobb(kall("/api/device/points", {"address": adr[1], "device_instance": 1})["job_id"]).get("result") or {})
    kall("/api/modbus/slett", {"kart": e.get("kart", "")})
    sjekk("modbus: et navn på ett register gjør ikke resten til hundre uleste, og kan tas bort igjen", r.get("count") == 6 == r.get("total_objects") and r.get("unread") == 0
          and navn.get("analog-value,0") == "Tur" and navn.get("analog-value,1") == "HR1" and [x["name"] for x in r2.get("points", [])].count("HR0") == 1, str((r.get("count"), r.get("unread"), navn)))

    feil = kall("/api/modbus/kart", {"navn": "feil", "tekst": "address,function\nabc,holding\n"})
    sjekk("modbus: et ødelagt registerkart sier hvilken rad som er feil", feil.get("status") == "error" and "rad 1" in feil.get("error", "").lower(), str(feil))
    csv = ("address;function;type;name;scale;unit;description;bit\n0;holding;s16;Temperatur;0,1;°C;Romtemperatur;\n"
           "1;holding;s16;Settpunkt;0,1;°C;Settpunkt rom;\n3;holding;u16;Drift;;;Drift;0\n0;coil;bool;Rele1;;;Relé 1;\n")
    k = kall("/api/modbus/kart", {"navn": "Romregulator", "tekst": csv})
    sjekk("modbus: registerkart importeres", k.get("status") == "done" and k.get("punkter") == 4, str(k))
    kall("/api/modbus/tilordne", {"address": adr[1], "kart": k["id"]})
    p = vent_jobb(kall("/api/device/points", {"address": adr[1], "device_instance": 1})["job_id"])
    pts = {x["name"]: x for x in (p.get("result") or {}).get("points", [])}
    sjekk("modbus: registerkartet gir navn, skalering og enhet", abs((pts.get("Temperatur") or {}).get("value", 0) - 21.0) < 1.2
          and pts["Temperatur"]["units"] == "degrees-celsius" and pts["Drift"]["value"] == "active" and pts["Rele1"]["value"] == "active",
          str({n: x["value"] for n, x in pts.items()}))
    sjekk("modbus: punktene har BACnet-form, så tabellen kan vise dem", pts["Temperatur"]["objid"].startswith("analog-value,")
          and pts["Temperatur"]["writable"] is False and "modbus" in pts["Temperatur"])

    obj = [x["objid"] for x in pts.values()]
    po = kall("/api/poll", {"targets": {adr[1]: obj}})
    sjekk("modbus: live-lesing gir verdier for punktene", set(po["values"].get(adr[1], {})) == set(obj), str(po["values"].get(adr[1])))
    d = kall("/api/object/detail", {"address": adr[1], "objid": pts["Temperatur"]["objid"]})
    sjekk("modbus: detaljer sier funksjon og skalering", d.get("properties", {}).get("modbus-function") == "holding"
          and d["properties"].get("scale") == 0.1, str(d.get("properties")))

    s = kall("/api/device/schedules", {"address": adr[1], "device_instance": 1})
    w = kall("/api/write", {"address": adr[1], "objid": pts["Temperatur"]["objid"], "value": 5})
    sjekk("modbus: BACnet-funksjoner svarer tydelig, og ingenting skrives", s.get("status") == "error" and w.get("status") == "error"
          and "BACnet" in w.get("error", "") and MBSIM.writes_received == [], str(MBSIM.writes_received))

    # the pieces, with no server
    def punkt(**kv):
        return nm.normalise_point(dict({"function": "holding", "address": 0, "type": "u16"}, **kv))
    fl = __import__("struct").unpack("!2H", __import__("struct").pack("!f", 12.5))
    sjekk("modbus: flyttall leses i alle fire ordrekkefølger",
          nm.decode_value(punkt(type="f32", order="ABCD"), [fl[0], fl[1]]) == 12.5
          and nm.decode_value(punkt(type="f32", order="CDAB"), [fl[1], fl[0]]) == 12.5
          and nm.decode_value(punkt(type="f32", order="BADC"), [int.from_bytes(fl[0].to_bytes(2, "big")[::-1], "big"), int.from_bytes(fl[1].to_bytes(2, "big")[::-1], "big")]) == 12.5
          and nm.decode_value(punkt(type="f32", order="DCBA"), [int.from_bytes(fl[1].to_bytes(2, "big")[::-1], "big"), int.from_bytes(fl[0].to_bytes(2, "big")[::-1], "big")]) == 12.5)
    sjekk("modbus: fortegn, 32 bit og skalering",
          nm.decode_value(punkt(type="s16"), [0xFFFF]) == -1 and nm.decode_value(punkt(type="u32"), [1, 0]) == 65536
          and nm.decode_value(punkt(type="s16", scale=0.1), [215]) == 21.5)
    bl = nm.blocks([punkt(address=a) for a in (0, 2, 40)])
    sjekk("modbus: små hull leses gjennom, store gir ny forespørsel", [(b[1], b[2]) for b in bl] == [(0, 3), (40, 1)], str([(b[1], b[2]) for b in bl]))
    try:
        nm.parse_map("address,function,type,name\n0,holding,u16,A\n0,holding,u16,B\n")
        dobbel = False
    except nm.MapError:
        dobbel = True
    sjekk("modbus: samme register to ganger i kartet avvises", dobbel)

    async def skriv():
        c = nm.ModbusClient("127.0.0.1", port, 1.0)
        try:
            for fn in (5, 6, 15, 16):
                try:
                    await c.request(1, bytes([fn, 0, 0, 0, 1]))
                    return False
                except nm.ModbusError:
                    pass
            return True
        finally:
            await c.close()
    sjekk("modbus: klienten kan ikke sende en skrivefunksjon", asyncio.run(skriv()) and MBSIM.writes_received == [])

    # Some servers answer every unit id alike, others answer 255 as a copy of unit 1. Neither is one more device.
    class Lik(nm.ModbusClient):
        def __init__(self, svarer):
            super().__init__("127.0.0.1", 502, 0.3)
            self.svarer = svarer

        async def connect(self):
            pass

        async def request(self, unit, pdu):
            if pdu[0] not in (3, 4):
                raise nm.ModbusException(pdu[0], 1)
            if not self.svarer(unit):
                raise nm.ModbusException(pdu[0], 10)
            n = int.from_bytes(pdu[3:5], "big")
            return bytes([pdu[0], n * 2]) + bytes([0, 7]) * n

    def skann(svarer):
        meldt = []
        r = asyncio.run(nm._scan_units(Lik(svarer), None, 0.3, lambda f: f["unit"], on_found=meldt.append))
        return r, meldt
    r, meldt = skann(lambda u: True)
    sjekk("modbus: en tjener som svarer på alle enhetsnumre, er én enhet", len(r) == 1 and len(meldt) == 1, f"{r[:5]} {meldt[:5]}")
    class Levende(Lik):
        """A controller whose first registers are its sensors: never the same twice."""
        t = 0

        async def request(self, unit, pdu):
            svar = bytearray(await super().request(unit, pdu))
            Levende.t += 1
            svar[3] = Levende.t % 251
            return bytes(svar)
    for husket in (None, list(range(1, 60))):
        meldt = []
        r = asyncio.run(nm._scan_units(Levende(lambda u: True), None, 0.3, lambda f: f["unit"], on_found=meldt.append, first=husket))
        sjekk("modbus: en styring med levende tall som svarer på alle numre, er også én" + (", og de den ble husket som, blir borte" if husket else ""), len(r) == 1 and len(meldt) == 1, f"{len(r)} {meldt[:5]}")
    class Kobler(Levende):
        """A bus coupler on the far side of a slow line, being read by somebody else as well: one question in four is lost."""
        n = 0

        async def request(self, unit, pdu):
            Kobler.n += 1
            if Kobler.n % 4 == 0:
                raise nm.ModbusError("timeout")
            svar = await super().request(unit, pdu)
            if int.from_bytes(pdu[1:3], "big") == 0x1000:
                return bytes([pdu[0], 14]) + "".join(a + b for a, b in ("BK", "90", "50", "B0", ".3", "00", "  ")).encode()
            return svar
    alle = [len(asyncio.run(nm._scan_units(Kobler(lambda u: True), None, 0.3, lambda f: f["unit"], first=husket))) for husket in (None, [1, 2, 4], [1, 2, 3, 8, 12]) for _ in range(4)]
    sjekk("modbus: en busskobler som mister hvert fjerde spørsmål, er fortsatt én enhet", alle == [1] * 12, str(alle))
    class Blunk(Levende):
        """The line is down just when it is asked who it is, and back a moment after."""
        borte = 0

        async def request(self, unit, pdu):
            if int.from_bytes(pdu[1:3], "big") in (0x1000, 0x2002) or unit in nm.ODD_UNITS:
                Blunk.borte += 1
                if Blunk.borte <= 9:
                    raise nm.ModbusError("timeout")
            return await super().request(unit, pdu)
    meldt = []
    r = asyncio.run(nm._scan_units(Blunk(lambda u: u != 3), None, 0.3, lambda f: (f["unit"], f.get("answers_any_unit")), on_found=meldt.append))
    sjekk("modbus: er linja borte i det øyeblikket det spørres hvem den er, spørres det igjen når lista vokser", len(r) == 1 and r[0][1] is True and len(meldt) < 25, f"{len(r)} {len(meldt)}")
    r, meldt = skann(lambda u: u in (1, 255))
    sjekk("modbus: 255 som speiler enhet 1, meldes ikke som en egen", r == [1] and meldt == [1], f"{r} {meldt}")

    def test(**k):
        return kall("/api/modbus/test", {"host": "127.0.0.1", "port": port, "unit": 1, **k})
    a = test(funksjon=3, start=0, antall=4)
    sjekk("modbus-testeren: leser registre og sier hvor lang tid det tok", a.get("status") == "done" and len(a["verdier"]) == 4 and "ms" in a, str(a))
    a = test(funksjon=1, start=0, antall=3)
    sjekk("modbus-testeren: leser coils som 0 og 1", a.get("status") == "done" and set(a["verdier"]) <= {0, 1}, str(a))
    a, b = test(funksjon=3, start=0, antall=4, unit=9), test(funksjon=16)
    sjekk("modbus-testeren: sier hva som er galt, og har ingen skrivefunksjon", a.get("status") == "error" and b.get("status") == "error" and MBSIM.writes_received == [], f"{a} {b}")
    sjekk("modbus-testeren: gir forbindelsen tilbake", kall("/api/modbus/test/slipp", {"host": "127.0.0.1", "port": port}).get("status") == "done")


def knx():
    """KNX, read only: found, named by an ETS list, heard on the bus, asked once, and never written to."""
    import base64
    import io
    import struct
    import zipfile
    import nabe_knx as nk
    import nabe_knx_sim as ks
    j = vent_jobb(kall("/api/knx/scan", {"subnet": "127.0.0.1", "port": KXSIM.port, "timeout": 1.5})["job_id"])
    devs = (j.get("result") or {}).get("devices", [])
    sjekk("knx: skann finner gatewayen med navn og tunnel", len(devs) == 1 and devs[0]["address"].startswith("kx:127.0.0.1:")
          and devs[0]["tunnelling"] and not devs[0]["secure"], str([(d["object_name"], d["tunnelling"]) for d in devs]))
    adr = devs[0]["address"]
    k = kall("/api/knx/lister", {"navn": "Rom 101", "innhold": base64.b64encode(ks.DEMO_CSV.encode()).decode(), "filnavn": "ets.csv"})
    sjekk("knx: ETS-liste importeres", k.get("status") == "done" and k.get("punkter") == 5, str(k))
    feil = kall("/api/knx/lister", {"navn": "x", "innhold": base64.b64encode(b"foo;bar\n1;2\n").decode()})
    sjekk("knx: en fil uten adressekolonne avvises med forklaring", feil.get("status") == "error" and "adressekolonne" in feil.get("error", ""), str(feil))
    # An address the PC does not have must not look like a connection: nothing would ever answer on it
    feil = kall("/api/start", {"local_address": "10.255.254.1/24"})
    sjekk("kobling: en adresse PC-en ikke har gir feil i klartekst", feil.get("status") == "error" and "10.255.254.1" in feil.get("error", ""), str(feil)[:160])
    kall("/api/knx/tilordne", {"address": adr, "liste": k["id"]})
    p = vent_jobb(kall("/api/device/points", {"address": adr, "device_instance": 1})["job_id"], 90)
    pts = {x["name"]: x for x in (p.get("result") or {}).get("points", [])}
    sjekk("knx: gruppeadressene får navn, verdi og enhet fra ETS-lista og bussen",
          abs((pts.get("Rom 101 Temperatur") or {}).get("value", 0) - 21.0) < 1.2 and pts["Rom 101 Temperatur"]["units"] == "degrees-celsius"
          and pts["Rom 101 Lys"]["value"] == "active" and pts["Rom 101 Ventil"]["value"] == 40.0 and pts["Effekt"]["value"] == 1250.5,
          str({n: x["value"] for n, x in pts.items()}))
    sjekk("knx: det som høres på bussen uten å stå i lista vises også", "5/5/5" in pts)
    sjekk("knx: punktene har BACnet-form og er ikke skrivbare", pts["Rom 101 Temperatur"]["writable"] is False
          and pts["Rom 101 Temperatur"]["objid"].startswith("analog-value,") and pts["Rom 101 Lys"]["objid"].startswith("binary-value,"))
    obj = [x["objid"] for x in pts.values()]
    po = kall("/api/poll", {"targets": {adr: obj}})
    sjekk("knx: live-lesing gir de siste verdiene", len(po["values"].get(adr, {})) == len(obj), str(po["values"].get(adr)))
    d = kall("/api/object/detail", {"address": adr, "objid": pts["Rom 101 Temperatur"]["objid"]})
    sjekk("knx: detaljer sier gruppeadresse og datapunkttype", d.get("properties", {}).get("group-address") == "1/1/1"
          and d["properties"].get("datapoint-type") == "9.001", str(d.get("properties")))
    w = kall("/api/write", {"address": adr, "objid": pts["Rom 101 Lys"]["objid"], "value": 0})
    sjekk("knx: BACnet-funksjoner svarer tydelig, og ingenting skrives til bussen", w.get("status") == "error" and "KNX" in w.get("error", "")
          and KXSIM.writes_received == [] and len(KXSIM.reads_received) >= 0, str(KXSIM.writes_received))

    # the pieces, with no server
    sjekk("knx: gruppeadresser leses i tre og to nivåer", nk.parse_ga("1/2/3") == 0x0A03 and nk.ga_text(0x0A03) == "1/2/3"
          and nk.parse_ga("1/515") == (1 << 11 | 515))
    sjekk("knx: temperatur (9.001), prosent (5.001), flyttall (14) og av/på (1) leses",
          nk.decode((9, 1), ks.enc9(21.5), False) == 21.5 and nk.decode((9, 1), ks.enc9(-5.0), False) == -5.0
          and nk.decode((5, 1), bytes([255]), False) == 100.0 and nk.decode((14, 56), struct.pack("!f", 12.5), False) == 12.5
          and nk.decode((8, 10), struct.pack("!h", 5000), False) == 50.0 and nk.decode((13, 2), struct.pack("!i", 12345), False) == 1.2345
          and nk.decode((8, 1), struct.pack("!h", 5000), False) == 5000 and nk.decode((14, 77), struct.pack("!f", 0.00003), False) == 0.00003
          and nk.decode((1, 1), bytes([1]), True) == "active" and nk.decode((1, 1), bytes([0]), True) == "inactive")
    frame = nk.ldata_read(nk.parse_ga("1/1/1"))
    sjekk("knx: det eneste NABE kan sende er en lesing (APCI 0), og modulen har ingen skrivefunksjon",
          frame[9] == 0x00 and frame[10] == 0x00 and not any(n for n in dir(nk) if "write" in n.lower() and callable(getattr(nk, n))),
          frame.hex())
    xml = ('<KNX xmlns="http://knx.org/xml/project/20"><Project><GroupAddress Id="x" Address="2305" Name="Temp" DatapointType="DPST-9-1"/>'
           '<GroupAddress Id="y" Address="2307" Name="Lys" DatapointType="DPST-1-1"/></Project></KNX>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("P-0001/0.xml", xml)
    prosjekt = nk.parse_group_list(buf.getvalue(), "hus.knxproj")
    sjekk("knx: ETS-prosjektfilen (.knxproj) gir gruppeadresser med navn og type", [(nk.ga_text(p["ga"]), p["name"], p["dpt"]) for p in prosjekt["points"]]
          == [("1/1/1", "Temp", "9.001"), ("1/1/3", "Lys", "1.001")], str(prosjekt["points"]))

    async def tunnel():
        egen = ks.KnxSim(ks.demo_groups())             # NABE's own tunnel to KXSIM is the one it has: this one is ours
        port = await egen.start("127.0.0.1", 0)
        t1 = nk.KnxTunnel("127.0.0.1", port, 1.0)
        await t1.connect()
        t2 = nk.KnxTunnel("127.0.0.1", port, 1.0)
        try:
            await t2.connect()
            full = ""
        except nk.KnxError as e:
            full = str(e)
        await t1.close()
        await egen.stop()
        t3 = nk.KnxTunnel("127.0.0.1", KXSEC.port, 1.0)
        try:
            await t3.connect()
            sikker = ""
        except nk.KnxError as e:
            sikker = str(e)
        return full, sikker
    full, sikker = asyncio.run(tunnel())
    sjekk("knx: en gateway uten ledig tunnel og en som krever KNX Secure sier det i klartekst",
          "no free tunnel" in full and "tunnel of this kind" in sikker, f"{full} / {sikker}")
    sjekk("knx: ingen skriving nådde gatewayen", KXSIM.writes_received == [] and KXSEC.writes_received == [])


def modbus_exol():
    """A Regin EXOL list (what a technician is handed): its own column names, addresses that count from 1, reals that are scaled."""
    import nabe_modbus as nm
    liste = ("Modbus Type;Signal Name;EXOL Type;Modbus Address;Default Value;Function;Description\r\n"
             "Coil;VentSettings.S_Reset;L;1;0;Config;Reset alarms\r\n"
             "Input Registers;VentActual.A_SupplyTemp;R;5;;Ventilation;Supply air temperature\r\n"
             "Input Registers;VentActual.A_UnitMode;X;6;;Ventilation;Unit mode\r\n"
             "Holding Register;VentSettings.S_Setpoint;R;65;21;Ventilation;Supply air setpoint\r\n"
             "Holding Register;VentSettings.S_Delay;I;66;5;Config;Alarm delay\r\n"
             "Input Status Registers;AlaData.Ala_Fire_Status;L;2;;Alarms;Fire alarm\r\n")
    m = nm.parse_map(liste)
    p = {x["name"]: x for x in m["points"]}
    sjekk("modbus: Regin EXOL-liste gjenkjennes, og adresser som teller fra 1 trekkes fra 1",
          m["format"] == "exol" and m["base"] == 1 and p["VentActual.A_SupplyTemp"]["address"] == 4 and p["VentSettings.S_Reset"]["address"] == 0
          and p["AlaData.Ala_Fire_Status"]["function"] == "discrete" and p["AlaData.Ala_Fire_Status"]["address"] == 1, str(m["notes"]))
    sjekk("modbus: EXOL-typene gir bit, heltall, indeks og skalert reelt tall",
          p["VentSettings.S_Reset"]["type"] == "bool" and p["VentSettings.S_Delay"]["scale"] == 1 and p["VentActual.A_UnitMode"]["type"] == "u16"
          and p["VentActual.A_SupplyTemp"]["scale"] == 0.1 and any("antatt" in n for n in m["notes"]))
    m0 = nm.parse_map(liste, base=0, real_scale=1)
    p0 = {x["name"]: x for x in m0["points"]}
    sjekk("modbus: adressebase og skala kan velges", m0["base"] == 0 and p0["VentActual.A_SupplyTemp"]["address"] == 5
          and p0["VentActual.A_SupplyTemp"]["scale"] == 1)
    k = kall("/api/modbus/kart", {"navn": "EXOL", "tekst": liste})
    sjekk("modbus: importen gjennom API-et sier hvilken base den brukte", k.get("status") == "done" and k.get("base") == 1 and k.get("format") == "exol"
          and bool(k.get("merknader")), str(k))


def knx_gjetting():
    """A project with no datapoint types: the type is worked out from the name and the size of the telegram, and said to be a guess."""
    import base64
    import nabe_knx as nk
    sjekk("knx: type gjettes ut fra navn og telegramlengde",
          nk.guess_dpt("Rom 1 Er-temperatur", 2, False) == (9, 1) and nk.guess_dpt("Varmepådrag", 1, False) == (5, 1)
          and nk.guess_dpt("Lys", 1, True) == (1, 1) and nk.guess_dpt("noe uten navn", 2, False) == (0, 0) and nk.guess_dpt("CO2", 2, False) == (9, 8))
    sjekk("knx: klokkeslett og dato leses", nk.decode((10, 1), bytes([0x2C, 30, 15]), False) == "12:30:15"
          and nk.decode((11, 1), bytes([17, 11, 26]), False) == "2026-11-17")
    j = vent_jobb(kall("/api/knx/scan", {"subnet": "127.0.0.1", "port": KXSIM.port, "timeout": 1.5})["job_id"])
    adr = j["result"]["devices"][0]["address"]
    csv = "Group name;Address\r\nRom 101 Temperatur;1/1/1\r\nRom 101 Ventil;2/1/1\r\n"
    k = kall("/api/knx/lister", {"navn": "Uten type", "innhold": base64.b64encode(csv.encode()).decode(), "filnavn": "u.csv"})
    kall("/api/knx/tilordne", {"address": adr, "liste": k["id"]})
    p = vent_jobb(kall("/api/device/points", {"address": adr, "device_instance": 1})["job_id"], 90)
    pts = {x["name"]: x for x in (p.get("result") or {}).get("points", [])}
    sjekk("knx: uten datapunkttype i ETS får punktene verdi og enhet, og beskrivelsen sier at typen er antatt",
          abs((pts.get("Rom 101 Temperatur") or {}).get("value", 0) - 21.0) < 1.2 and pts["Rom 101 Temperatur"]["units"] == "degrees-celsius"
          and pts["Rom 101 Ventil"]["value"] == 40.0 and "antatt" in pts["Rom 101 Temperatur"]["description"] + pts["Rom 101 Ventil"]["description"]
          or "guessed" in pts["Rom 101 Temperatur"]["description"], str({n: (x["value"], x["description"]) for n, x in pts.items() if n.startswith("Rom")}))
    sjekk("knx: ingenting skrevet til bussen", KXSIM.writes_received == [])


def modbus_rtu():
    """Modbus RTU: the bytes of a serial line in a TCP socket (a serial gateway), and the serial port itself, both read only."""
    import nabe_modbus as nm
    sjekk("modbus RTU: CRC-en stemmer med lærebokverdien", nm.crc16(bytes([0x01, 0x03, 0x00, 0x00, 0x00, 0x0A])) == 0xCDC5)
    j = vent_jobb(kall("/api/modbus/scan", {"subnet": "127.0.0.1", "port": MBRTU.port, "units": [1, 2, 9], "framing": "rtu", "timeout": 1.0})["job_id"])
    devs = (j.get("result") or {}).get("devices", [])
    adr = {d["unit"]: d["address"] for d in devs}
    sjekk("modbus RTU: skann over RTU i TCP finner enhetene, og gatewayens «ingen enhet» er ingen enhet",
          sorted(adr) == [1, 2] and all(a.startswith("mr:127.0.0.1:") for a in adr.values()), str(adr))
    sjekk("modbus RTU: enheten identifiserer seg over RTU", any("Room controller" in d["object_name"] and d["detected_via"] == "device_identification" for d in devs),
          str([(d["object_name"], d["detected_via"]) for d in devs]))
    csv = "address;function;type;name;scale\n0;holding;s16;Temperatur;0,1\n1;holding;s16;Settpunkt;0,1\n0;coil;bool;Rele1\n"
    k = kall("/api/modbus/kart", {"navn": "RTU-kart", "tekst": csv})
    kall("/api/modbus/tilordne", {"address": adr[1], "kart": k["id"]})
    p = vent_jobb(kall("/api/device/points", {"address": adr[1], "device_instance": 1})["job_id"])
    pts = {x["name"]: x for x in (p.get("result") or {}).get("points", [])}
    sjekk("modbus RTU: punktene leses med navn og skalering", abs((pts.get("Temperatur") or {}).get("value", 0) - 21.0) < 1.2 and pts["Rele1"]["value"] == "active",
          str({n: x["value"] for n, x in pts.items()}))
    po = kall("/api/poll", {"targets": {adr[1]: [x["objid"] for x in pts.values()]}})
    sjekk("modbus RTU: live-lesing gir verdier", len(po["values"].get(adr[1], {})) == len(pts), str(po["values"].get(adr[1])))

    async def seriell():
        url = f"socket://127.0.0.1:{MBRTU.port}"
        funnet = await nm.scan_serial(url, 19200, "N", 1, [1, 2, 9], 0.8)
        p = nm.parse_any(funnet[0]["address"]) if funnet else None
        c = nm.RtuClient("", 0, 2.0, serial_port=url, baud=19200)
        try:
            m = nm.parse_map("address;function;type;name;scale\n0;holding;s16;T;0,1\n")
            v1 = await nm.read_points(c, 1, m["points"])
            try:
                await c.read_registers(9, "holding", 0, 1)
                unntak = None
            except nm.ModbusException as e:
                unntak = e.code
            v2 = await nm.read_points(c, 1, m["points"])
            try:
                await c.request(1, bytes([6, 0, 0, 0, 1]))
                skrev = True
            except nm.ModbusError:
                skrev = False
        finally:
            await c.close()
        try:
            await nm.scan_serial("COM99", 19200, "N", 1, [1], 0.3)
            ingen = ""
        except nm.ModbusError as e:
            ingen = str(e)
        return funnet, p, v1, v2, unntak, skrev, ingen
    funnet, p, v1, v2, unntak, skrev, ingen = asyncio.run(seriell())
    sjekk("modbus RTU: seriell port (her via en socket-URL) finner enhetene og gir adresse ms:", len(funnet) == 2 and p and p["scheme"] == "ms" and p["unit"] == 1,
          str([d["address"] for d in funnet]))
    sjekk("modbus RTU: seriell lesing overlever en enhet uten svar", len(v1) == 1 and len(v2) == 1 and unntak == 11, f"{v1} {v2} {unntak}")
    sjekk("modbus RTU: en port som ikke finnes sies i klartekst, og ingen skriving sendes", "COM99" in ingen and skrev is False and MBRTU.writes_received == [], ingen[:70])
    sjekk("modbus RTU: serielle adresser kan skilles fra TCP-adresser", [nm.parse_any(a) is not None for a in ("mb:1.2.3.4:502/1", "mr:1.2.3.4:4001/3", "ms:COM3@19200-8N1/5", "xx:1")]
          == [True, True, True, False])
    async def utforsk():
        c = nm.ModbusClient("127.0.0.1", MBSIM.port, 1.0)
        try:
            return await nm.discover(c, 1, 300, budget=400)
        finally:
            await c.close()
    funnet2 = asyncio.run(utforsk())
    per = {}
    for x in funnet2:
        per.setdefault(x["function"], set()).add(x["address"])
    sjekk("modbus: utforsking finner hvilke registre og biter som svarer, og ingenting annet",
          per == {"holding": {0, 1, 2, 3}, "input": {0, 1}, "coil": {0, 1, 2}, "discrete": {0, 1}} and MBSIM.writes_received == [], str({k: sorted(v) for k, v in per.items()}))
    # units from the words of an EXOL list
    liste = ("Modbus Type;Signal Name;EXOL Type;Modbus Address;Default Value;Function;Description\r\n"
             "Input Registers;VentActual.A_AI_SupplyAirTemp;R;293;;Ventilation;Supply air temperature\r\n"
             "Input Registers;VentActual.A_SAFAirFlow;R;360;;Ventilation;Counted air flow m3/h supply air\r\n"
             "Input Registers;VentActual.A_AO_SAF;R;376;;Ventilation;Supply air fan control\r\n"
             "Input Registers;VentActual.A_AI_SAFPressure;R;312;;Ventilation;Supply air fan pressure\r\n"
             "Input Registers;VentActual.A_UnitMode;X;429;;Ventilation;0=Stop, 1=Starting up\r\n")
    pp = {x["name"]: x for x in nm.parse_map(liste)["points"]}
    sjekk("modbus: enheter leses fra beskrivelsene i en liste uten enhetskolonne",
          pp["VentActual.A_AI_SupplyAirTemp"]["unit"] == "°C" and pp["VentActual.A_SAFAirFlow"]["unit"] == "m3/h"
          and pp["VentActual.A_AO_SAF"]["unit"] == "%" and pp["VentActual.A_AI_SAFPressure"]["unit"] == "Pa" and pp["VentActual.A_UnitMode"]["unit"] == "",
          str({n: x["unit"] for n, x in pp.items()}))


def knx_lesefane():
    """The read flag of an ETS project decides which addresses NABE asks: those with it on, never those with it off."""
    import base64
    import io
    import zipfile
    import nabe_knx as nk
    xml = ('<KNX xmlns="http://knx.org/xml/project/20"><Project><Installations>'
           '<GroupAddress Id="P-1-0_GA-1" Address="%d" Name="Av"/><GroupAddress Id="P-1-0_GA-2" Address="%d" Name="Pa"/>'
           '<GroupAddress Id="P-1-0_GA-3" Address="%d" Name="Ukjent"/>'
           '<ComObjectInstanceRef RefId="O-1" ReadFlag="Disabled" Links="GA-1"/><ComObjectInstanceRef RefId="O-2" ReadFlag="Enabled" DatapointType="DPST-9-1" Links="GA-2"/>'
           '<ComObjectInstanceRef RefId="O-3" Links="GA-3"/></Installations></Project></KNX>') % (nk.parse_ga("6/6/6"), nk.parse_ga("6/6/7"), nk.parse_ga("6/6/8"))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("P-0001/0.xml", xml)
    pts = {p["name"]: p for p in nk.parse_group_list(buf.getvalue(), "x.knxproj")["points"]}
    sjekk("knx: lesefanen og datapunkttypen leses fra kommunikasjonsobjektene i ETS-prosjektet",
          pts["Av"].get("leser") is False and pts["Pa"].get("leser") is True and "leser" not in pts["Ukjent"] and pts["Pa"]["dpt"] == "9.001", str(pts))
    j = vent_jobb(kall("/api/knx/scan", {"subnet": "127.0.0.1", "port": KXSIM.port, "timeout": 1.5})["job_id"])
    adr = j["result"]["devices"][0]["address"]
    k = kall("/api/knx/lister", {"navn": "Lesefane", "innhold": base64.b64encode(buf.getvalue()).decode(), "filnavn": "l.knxproj"})
    kall("/api/knx/tilordne", {"address": adr, "liste": k["id"]})
    la = vent_jobb(kall("/api/knx/les-alle", {"address": adr})["job_id"], 60)
    spurt = set(KXSIM.reads_received)
    sjekk("knx: «les alle lesbare» spør de med lesefanen på og hopper over de med den av",
          la.get("status") == "done" and nk.parse_ga("6/6/7") in spurt and nk.parse_ga("6/6/6") not in spurt and la["result"]["lesbare"] == 1, str(la.get("result")))
    p = vent_jobb(kall("/api/device/points", {"address": adr, "device_instance": 1})["job_id"], 90)
    sjekk("knx: lastingen spør heller ikke de med lesefanen av, og ingenting skrives", nk.parse_ga("6/6/6") not in set(KXSIM.reads_received) and KXSIM.writes_received == [])
    sjekk("knx: volumstrøm (14.077) får enhet", nk.point_for(1, "q", (14, 77), value=1.0)["units"] == "cubic-meters-per-second")


def modbus_ledig():
    """A Modbus connection that nobody uses is closed (a gateway has few to give), and opened again when it is needed."""
    j = vent_jobb(kall("/api/modbus/scan", {"subnet": "127.0.0.1", "port": MBSIM.port, "units": [1], "timeout": 1.0})["job_id"])
    adr = j["result"]["devices"][0]["address"]
    kall("/api/modbus/tilordne", {"address": adr, "kart": "Romregulator"})
    obj = ["analog-value,0"]
    kall("/api/poll", {"targets": {adr: obj}})
    aapen1 = MBSIM.connections
    tid = time.time()
    while MBSIM.connections and time.time() - tid < 20:
        time.sleep(0.5)
    sjekk("modbus: en ledig forbindelse lukkes etter en stund", aapen1 >= 1 and MBSIM.connections == 0, f"åpen {aapen1}, lukket etter {time.time() - tid:.1f} s")
    po = kall("/api/poll", {"targets": {adr: obj}})
    sjekk("modbus: forbindelsen åpnes igjen når den trengs", bool(po["values"].get(adr)) and MBSIM.connections >= 1, str(po["values"].get(adr)))
    kall("/api/modbus/koble-fra", {})
    time.sleep(0.5)
    sjekk("modbus: «koble fra» lukker alt", MBSIM.connections == 0)


def knx_monitor():
    """The group monitor, the times of the values and everything the bus has said in a poll."""
    import nabe_knx as nk
    j = vent_jobb(kall("/api/knx/scan", {"subnet": "127.0.0.1", "port": KXSIM.port, "timeout": 1.5})["job_id"])
    adr = j["result"]["devices"][0]["address"]
    kall("/api/knx/tilordne", {"address": adr, "liste": "Rom_101"})
    kall("/api/poll", {"targets": {adr: ["analog-value,%d" % nk.parse_ga("1/1/1")]}})
    time.sleep(2.0)
    m1 = kall("/api/knx/monitor?address=" + adr)
    rader = m1.get("rader", [])
    sjekk("knx: monitoren viser telegrammene med kilde, adresse, ETS-navn og verdi",
          m1.get("status") == "done" and any(r["ga"] == "1/1/1" and r["navn"] == "Rom 101 Temperatur" and r["kilde"] == "1.1.1" and isinstance(r["verdi"], float) for r in rader), str(rader[:2]))
    m2 = kall(f"/api/knx/monitor?address={adr}&etter={m1['seq']}")
    sjekk("knx: monitoren gir bare det som er nytt siden sist", all(r["n"] > m1["seq"] for r in m2.get("rader", [])) and m2["seq"] >= m1["seq"])
    po = kall("/api/poll", {"targets": {adr: ["analog-value,%d" % nk.parse_ga("1/1/1")]}})
    tider = po.get("tider", {}).get(adr, {})
    sjekk("knx: live-lesing sier når hver verdi ble hørt, og gir alt bussen har sagt, ikke bare det som vises",
          len(po["values"].get(adr, {})) >= 3 and "analog-value,%d" % nk.parse_ga("1/1/1") in tider and time.time() - tider["analog-value,%d" % nk.parse_ga("1/1/1")] < 5,
          f"{len(po['values'].get(adr, {}))} verdier, {len(tider)} tider")


def ny_liste():
    """A list imported again under the same name: what differs is said, and the names made by hand stay."""
    import base64
    import nabe_knx as nk
    csv1 = b"Group name;Address\r\nTemp;7/1/1\r\nLys;7/1/2\r\nGammel;7/1/3\r\n"
    csv2 = b"Group name;Address\r\nTemp ny;7/1/1\r\nLys;7/1/2\r\nNy;7/1/4\r\n"
    k1 = kall("/api/knx/lister", {"navn": "Ny liste test", "innhold": base64.b64encode(csv1).decode(), "filnavn": "a.csv"})
    inf = kall("/api/knx/lister/info?id=" + k1["id"])
    sjekk("liste: detaljene sier hvilken fil lista kom fra, hvor den ligger og hvem som bruker den",
          inf.get("status") == "done" and inf["meta"].get("filnavn") == "a.csv" and inf["punkter"] == 3 and inf["sti"].endswith(".json") and "*" in kall("/api/knx/lister")["tilordning"], str(inf)[:200])
    sjekk("liste: første import har ingen sammenligning", k1.get("status") == "done" and k1.get("endringer") is None, str(k1))
    jk = vent_jobb(kall("/api/knx/scan", {"subnet": "127.0.0.1", "port": KXSIM.port, "timeout": 1.5})["job_id"])
    adr = jk["result"]["devices"][0]["address"]
    kall("/api/knx/tilordne", {"address": adr, "liste": k1["id"]})
    kall("/api/knx/punkt", {"address": adr, "objid": "analog-value,%d" % nk.parse_ga("7/1/2"), "felter": {"name": "Min lampe"}})
    k2 = kall("/api/knx/lister", {"navn": "Ny liste test", "innhold": base64.b64encode(csv2).decode(), "filnavn": "b.csv"})
    e = k2.get("endringer") or {}
    sjekk("liste: ny import sier hva som er nytt, omdøpt og borte, og beholder navn gjort for hånd",
          e.get("nye", {}).get("antall") == 1 and e.get("borte", {}).get("antall") == 1 and e.get("omdopt", {}).get("antall") == 1 and e.get("beholdt") == 1, str(k2))
    inn = kall("/api/knx/lister/innhold?id=" + k2["id"])
    sjekk("liste: lista kan hentes ut igjen med endringene", inn.get("status") == "done" and any(p["name"] == "Min lampe" for p in inn.get("punkter", [])), str(inn)[:160])
    mk = kall("/api/modbus/kart", {"navn": "Eksport", "tekst": "address;function;type;name;scale\n0;holding;s16;Temperatur;0,1\n"})
    mi = kall("/api/modbus/kart/innhold?id=" + mk["id"])
    sjekk("liste: registerkartet kan hentes ut igjen", mi.get("status") == "done" and mi["punkter"][0]["name"] == "Temperatur" and abs(mi["punkter"][0]["scale"] - 0.1) < 1e-9, str(mi)[:160])
    pp = vent_jobb(kall("/api/device/points", {"address": adr, "device_instance": 1})["job_id"], 90)
    navn = {x["objid"]: x["name"] for x in pp["result"]["points"]}
    sjekk("liste: det egne navnet ligger i den nye lista", navn.get("analog-value,%d" % nk.parse_ga("7/1/2")) == "Min lampe" and navn.get("analog-value,%d" % nk.parse_ga("7/1/1")) == "Temp ny", str(navn)[:200])


def knx_linjer():
    """The ETS project says which line each group address lives on, so a gateway asks its own line first."""
    import io
    import zipfile
    import nabe_knx as nk
    xml = ('<KNX><Project><Installations><Installation><GroupAddresses><GroupRanges><GroupRange>'
           '<GroupAddress Id="P-1_GA-1" Address="2305" Name="Temp"/><GroupAddress Id="P-1_GA-2" Address="2306" Name="Lys"/>'
           '</GroupRange></GroupRanges></GroupAddresses><Topology><Area Address="1"><Line Address="2"><DeviceInstance Address="5"><ComObjectInstanceRefs>'
           '<ComObjectInstanceRef RefId="a" Links="GA-1" ReadFlag="Enabled"/></ComObjectInstanceRefs></DeviceInstance></Line>'
           '<Line Address="3"><DeviceInstance Address="6"><ComObjectInstanceRefs><ComObjectInstanceRef RefId="b" Links="GA-2" ReadFlag="Enabled"/>'
           '</ComObjectInstanceRefs></DeviceInstance></Line></Area></Topology></Installation></Installations></Project></KNX>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("P-0001/0.xml", xml)
    pts = {p["ga"]: p for p in nk.parse_group_list(buf.getvalue(), "t.knxproj")["points"]}
    sjekk("knx: prosjektet sier hvilken linje hver gruppeadresse hører til", pts[2305].get("linjer") == ["1.2"] and pts[2306].get("linjer") == ["1.3"], str(pts))
    t = kall("/api/knx/tempo", {"address": "kx:127.0.0.1:9", "per_sekund": 99})
    sjekk("knx: lesetempoet kan velges og holdes innenfor det bussen tåler", t.get("status") == "done" and t.get("tempo") == 16.0, str(t))


def protokoll_info():
    """A Modbus device with no name from the device is named by its IP, and the background reading of KNX reports its progress."""
    import nabe_modbus as nm
    d = nm.device_record("10.0.0.5", 502, {"unit": 1})
    d2 = nm.device_record("10.0.0.5", 502, {"unit": 3})
    sjekk("modbus: en enhet uten navn fra enheten heter bare IP-en, og enhets-ID står for seg",
          d["object_name"] == "10.0.0.5" and d["unit"] == 1 and d2["object_name"] == "10.0.0.5 #3", d["object_name"])
    sjekk("modbus: MAC-adressen hentes bare for maskiner på eget nett, ellers er svaret tomt", nm.mac_for("127.0.0.1") == {} and isinstance(nm.mac_for("192.0.2.1"), dict))
    r = kall("/api/knx/lesestatus?address=kx:127.0.0.1:9")
    sjekk("knx: lesingen i bakgrunnen melder fra om hvor langt den har kommet", r.get("status") == "done" and r.get("kjorer") is False and "spurt" in r, str(r))


def knx_routing():
    """Routing: listening to the multicast group, with no tunnel taken and nothing sent."""
    import socket
    import nabe_knx as nk
    r = nk.KnxRouting()
    cemi = bytes([0x29, 0x00, 0xBC, 0xE0, 0x11, 0x05, 0x01, 0x02, 0x03, 0x00, 0x80, 0x0C, 0x1A])
    r.datagram_received(nk.header(nk.ROUTING_IND, cemi), ("127.0.0.1", 3671))
    r.datagram_received(nk.header(0x0420, cemi), ("127.0.0.1", 3671))
    sjekk("knx: routing tar imot en gruppetelegram og leser kilde, adresse og verdi, og ignorerer annen trafikk",
          r.telegrams == 1 and r.values[258]["raw"] == bytes([0x0C, 0x1A]) and r.values[258]["src"] == 0x1105 and r.seq == 1, str(r.values))
    sjekk("knx: multikastadresser kjennes igjen", nk.is_multicast("224.0.23.12") and not nk.is_multicast("10.0.0.1"))
    k = kall("/api/knx/routing", {})
    if k.get("status") != "done":
        print("   (hopper over multikast: " + str(k.get("error"))[:90] + ")")
        return
    adr = k["device"]["address"]
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_LOOP, 1)
    s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 1)
    s.sendto(nk.header(nk.ROUTING_IND, cemi), (nk.ROUTING_GROUP, 3671))
    s.close()
    time.sleep(0.8)
    m = kall("/api/knx/monitor?address=" + adr)
    sjekk("knx: lytter på routing-gruppen og viser telegrammet i monitoren, uten å ta en tunnel",
          m.get("status") == "done" and any(x["ga"] == "0/1/2" and x["kilde"] == "1.1.5" for x in m.get("rader", [])), str(m)[:200])
    les = kall("/api/knx/les-alle", {"address": adr})
    sjekk("knx: routing sier fra at den bare lytter når man ber den lese alle", les.get("status") == "error", str(les))
    kall("/api/knx/koble-fra", {})


def modbus_import():
    """Lists in the shapes a technician has them: a Niagara export, Excel, and addresses written as 40012."""
    import base64
    import io
    import zipfile
    import nabe_modbus as nm
    kol = "Path,Name,Type,Out,Enabled,Tuning Policy Name,Absolute Address,Fault Cause,Poll Frequency,Data Address,Reg Type,Data Type,Status Type,Bit Number,Beginning Bit,Number of Bits,Data Source,Number Registers,Device Facets,Facets,Conversion"
    def rad(path, navn, typ, adr="", dt="", fac="", conv="Default"):
        f = [path, navn, typ, "", "true", "defaultPolicy", adr, "", "Normal", adr, "Input" if adr.startswith("Modbus:3") else "", dt, "", "", "", "", "Point Poll", "", "", fac, conv]
        return ",".join(f)
    p0 = "/Drivers/ModbusTcpNetwork/Site/Dev/points"
    niagara = "\r\n".join([kol,
        rad(p0 + "/system", "360.017", "Modbus Client Point Folder"), rad(p0 + "/system/Varmebatteri", "LV401", "Modbus Client Point Folder"),
        rad(p0 + "/system/Varmebatteri/SB_C", "SB_C", "Numeric Point", "Modbus:30054", "Signed Integer", "units=u:percentNM;%;;;|precision=i:1", "Linear *0.1"),
        rad(p0 + "/system/Varmebatteri/RT_P", "RT_P", "Numeric Point", "Modbus:30055", "Signed Integer", "units=u:celsius;\xb0C;(K);+273.15;|precision=i:1", "Linear *0.01"),
        rad(p0 + "/system/Varmebatteri/SB_D", "SB_D", "Numeric Point", "Modbus:30054", "Signed Integer"),
        rad(p0 + "/system/Varmebatteri/JP_S", "JP_S", "Boolean Point", "Modbus:10031")]).encode("cp1252")
    m = nm.parse_map_bytes(niagara, "n.csv")
    p = {x["name"]: x for x in m["points"]}
    sjekk("modbus: Niagara-eksport av Modbus-punkter gir navn fra mappene, adresse fra 30054 og skala fra omregningen",
          m["format"] == "niagara" and "360.017-LV401_SB_C" in p and p["360.017-LV401_SB_C"]["function"] == "input" and p["360.017-LV401_SB_C"]["address"] == 53
          and p["360.017-LV401_SB_C"]["scale"] == 0.1 and p["360.017-LV401_RT_P"]["scale"] == 0.01 and p["360.017-LV401_SB_C"]["unit"] == "%"
          and p["360.017-LV401_RT_P"]["unit"] == "°C" and p["360.017-LV401_JP_S"]["function"] == "discrete", str(m["notes"]))
    sjekk("modbus: to punkter på samme register gir ett, og importen sier at det andre er hoppet over", len(m["points"]) == 3 and any("hoppet over" in n for n in m["notes"]), str(m["notes"]))

    def xlsx(rader):
        celler = lambda r, i: "".join(f'<c r="{chr(65 + j)}{i}" t="inlineStr"><is><t>{v}</t></is></c>' for j, v in enumerate(r))
        xml = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + "".join(f'<row r="{i}">{celler(r, i)}</row>' for i, r in enumerate(rader, 1)) + "</sheetData></worksheet>"
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("xl/worksheets/sheet1.xml", xml)
        return buf.getvalue()
    arket = xlsx([["Prosjekt Y", "", ""], ["Adresse", "Navn", "Enhet", "Beskrivelse"], ["40012", "Settpunkt tilluft", "°C", "Settpunkt"], ["30001", "Tilluftstemperatur", "°C", "Måling"], ["10005", "Brannalarm", "", "Alarm"]])
    mx = nm.parse_map_bytes(arket, "liste.xlsx")
    px = {x["name"]: x for x in mx["points"]}
    sjekk("modbus: Excel (.xlsx) leses, med overskriftsraden funnet og adresser som 40012 forstått",
          mx["format"] == "xlsx" and px["Settpunkt tilluft"]["function"] == "holding" and px["Settpunkt tilluft"]["address"] == 11 and px["Tilluftstemperatur"]["function"] == "input"
          and px["Tilluftstemperatur"]["address"] == 0 and px["Brannalarm"]["function"] == "discrete" and px["Tilluftstemperatur"]["unit"] == "°C", str(mx["notes"]))
    k = kall("/api/modbus/kart", {"navn": "Fra Excel", "innhold": base64.b64encode(arket).decode(), "filnavn": "liste.xlsx"})
    sjekk("modbus: Excel kan lastes opp gjennom API-et", k.get("status") == "done" and k.get("punkter") == 3 and k.get("format") == "xlsx", str(k))
    blokker = xlsx([["Display Point 1"], [" Point Name", "CHIL_S_S", "start/stopp. 1=Start"], [" Point Value", "0"], [" BACnet Obj/Modbus Reg", "0x4000 W"],
                    ["Display Point 2"], [" Point Name"], [" Point Value", "0"], [" BACnet Obj/Modbus Reg"],
                    ["Display Point 3"], [" Point Name", "COOL_LWT", "temp isvann ut"], [" Point Value", "4.18"], [" BACnet Obj/Modbus Reg", "0x4016"],
                    ["Display Point 4"], [" Point Name", "CAP_T", "--"], [" Point Value", "50"], [" BACnet Obj/Modbus Reg", "0x4007"]])
    mb_ = nm.parse_map_bytes(blokker, "vp.xlsx")
    pb = {x["name"]: x for x in mb_["points"]}
    sjekk("modbus: en liste med en blokk per punkt (Display Point) leses, tomme plasser hoppes over, og adressene teller fra 1",
          sorted(pb) == ["CAP_T", "CHIL_S_S", "COOL_LWT"] and mb_["base"] == 1 and pb["CHIL_S_S"]["address"] == 0x3FFF and pb["COOL_LWT"]["address"] == 0x4015
          and pb["COOL_LWT"]["type"] == "s16" and pb["COOL_LWT"]["unit"] == "°C" and pb["CAP_T"]["unit"] == "%" and pb["CAP_T"]["description"] == "", str(mb_["points"])[:200])
    sjekk("modbus: basen kan velges til 0 også for den", nm.parse_map_bytes(blokker, "vp.xlsx", base=0)["points"][0]["address"] == 0x4000)

    # En seriell gateway slik den oppfører seg i et ekte anlegg: svarer 0x0B på identifikasjon, enhetene står spredt,
    # og en enhet som finnes sier «ingen der» noen ganger før den svarer
    import concurrent.futures, struct
    async def gateway_skann(enheter, units=None, first=None, meldt=None):
        mister = {u: n for u, n in enheter.items()}
        async def klient(les, skriv):
            try:
                while True:
                    hode = await les.readexactly(7)
                    tx, _, lengde, u = struct.unpack("!HHHB", hode)
                    pdu = await les.readexactly(lengde - 1)
                    if pdu[0] in (3, 4) and u in mister and mister[u] <= 0:
                        svar = bytes([pdu[0], 2, 0, 7])
                    else:
                        if pdu[0] in (3, 4) and u in mister:
                            mister[u] -= 1
                        svar = bytes([pdu[0] | 0x80, 0x0B])
                    skriv.write(struct.pack("!HHHB", tx, 0, len(svar) + 1, u) + svar)
                    await skriv.drain()
            except (asyncio.IncompleteReadError, ConnectionError):
                pass
            finally:
                skriv.close()
        server = await asyncio.start_server(klient, "127.0.0.1", 0)
        try:
            return [d["unit"] for d in await nm.scan_host("127.0.0.1", server.sockets[0].getsockname()[1], units, 1.0, first=first,
                                                          on_found=None if meldt is None else lambda d: meldt.append(d["unit"]))]
        finally:
            server.close()
    def i_traad(coro):
        with concurrent.futures.ThreadPoolExecutor() as ex:
            return ex.submit(asyncio.run, coro).result(timeout=90)
    # The other kind says nothing at all about a unit it does not have, takes one question at a time, and is busy with that nothing for a
    # while. A unit behind it that does not know function 43 used never to be found when there was no unit 1.
    async def taus_gateway(finnes, units=None, mister=0, serie=False):
        laas, talt = asyncio.Lock(), {}
        async def klient(les, skriv):
            try:
                while True:
                    tx, _, lengde, u = struct.unpack("!HHHB", await les.readexactly(7))
                    pdu = await les.readexactly(lengde - 1)
                    async with laas:
                        talt[u] = talt.get(u, 0) + 1
                        svar = bytes([pdu[0], 2, 0, 7]) if u in finnes and pdu[0] in (3, 4) and talt[u] > mister else None
                        await asyncio.sleep(.005 if svar else .2)
                    if svar:
                        skriv.write(struct.pack("!HHHB", tx, 0, len(svar) + 1, u) + svar)
                        await skriv.drain()
            except (asyncio.IncompleteReadError, ConnectionError, OSError):
                pass
            finally:
                skriv.close()
        server = await asyncio.start_server(klient, "127.0.0.1", 0)
        try:
            d = await nm.scan_host("127.0.0.1", server.sockets[0].getsockname()[1], units, 0.2, patient=not serie)
            return [x["unit"] for x in d], sum(talt.values())
        finally:
            server.close()
    svar = [i_traad(taus_gateway(*a)) for a in (({5},), ({2, 12},), ({2}, [1, 2, 5]), ({2}, [1, 2, 5], 1), (set(),))]
    sjekk("modbus: bak en gateway som tier om dem den ikke har, finnes enhetene også når enhet 1 mangler og et spørsmål går tapt",
          [s[0] for s in svar] == [[5], [2, 12], [2], [2], []], str(svar))
    kort = i_traad(taus_gateway(set(), None, 0, True))
    sjekk("modbus: der brannmuren sier at porten er åpen overalt, spørres tre enheter og ikke førti", kort[0] == [] and kort[1] == 3, str(kort))
    funn = i_traad(gateway_skann({2: 0, 16: 0, 18: 3, 40: 2, 200: 1}))
    sjekk("modbus: bak en gateway finnes alle enhetene 1-247, også de som ikke svarer på identifikasjon og mister spørsmål", funn == [2, 16, 18, 40, 200], str(funn))
    funn = i_traad(gateway_skann({2: 0, 16: 3, 200: 0}, [16, 17]))
    sjekk("modbus: oppgitte enhets-ID-er spørres flere ganger bak gateway, og bare dem", funn == [16], str(funn))
    meldt = []
    funn = i_traad(gateway_skann({2: 0, 16: 0, 200: 0, 255: 0}, first=[200, 16], meldt=meldt))
    sjekk("modbus: enheter som svarte sist meldes først, og 255 vises ikke som egen enhet bak en gateway", meldt[:2] == [200, 16] and funn == [2, 16, 200] and 255 not in meldt, f"{meldt} {funn}")
    feil = kall("/api/modbus/kart", {"navn": "x", "innhold": base64.b64encode(xlsx([["A", "B"], ["1", "2"]])).decode(), "filnavn": "x.xlsx"})
    sjekk("modbus: en Excel-fil uten adressekolonne sier hvilke kolonner den har", feil.get("status") == "error" and "adressekolonne" in feil.get("error", ""), str(feil)[:120])


def redigering():
    """Renaming and rescaling a point in the list a device uses, and a device type that gets its map back."""
    import base64
    import nabe_knx as nk
    import nabe_knx_sim as ks
    j = vent_jobb(kall("/api/modbus/scan", {"subnet": "127.0.0.1", "port": MBSIM.port, "units": [1], "timeout": 1.0})["job_id"])
    d = j["result"]["devices"][0]
    adr = d["address"]
    k = kall("/api/modbus/kart", {"navn": "Til redigering", "tekst": "address;function;type;name;scale\n0;holding;s16;Temperatur;1\n"})
    kall("/api/modbus/tilordne", {"address": adr, "kart": k["id"], "vendor": d["vendor_name"], "model": d["model_name"]})
    r = kall("/api/modbus/punkt", {"address": adr, "objid": "analog-value,0", "felter": {"name": "Romtemperatur", "scale": "0,1", "unit": "°C", "description": "Rommet"}})
    p = vent_jobb(kall("/api/device/points", {"address": adr, "device_instance": 1})["job_id"])
    pt = {x["name"]: x for x in p["result"]["points"]}
    sjekk("modbus: et punkt kan få nytt navn, skala og enhet i listen enheten bruker",
          r.get("status") == "done" and "Romtemperatur" in pt and abs(pt["Romtemperatur"]["value"] - 21.0) < 1.2 and pt["Romtemperatur"]["units"] == "degrees-celsius"
          and pt["Romtemperatur"]["description"] == "Rommet", str(r) + str({n: x["value"] for n, x in pt.items()}))
    feil = kall("/api/modbus/punkt", {"address": adr, "objid": "analog-value,0", "felter": {"scale": "ti"}})
    sjekk("modbus: en skala som ikke er et tall avvises", feil.get("status") == "error", str(feil))
    kall("/api/modbus/tilordne", {"address": adr, "kart": None})
    j2 = vent_jobb(kall("/api/modbus/scan", {"subnet": "127.0.0.1", "port": MBSIM.port, "units": [1], "timeout": 1.0})["job_id"])
    husket = json.loads((Path(DATAMAPPE) / "modbus_enheter.json").read_text(encoding="utf-8"))
    sjekk("modbus: serveren husker hvilke enheter som svarte på hver maskin", 1 in husket.get(f"127.0.0.1:{MBSIM.port}", []), str(husket))
    d2 = j2["result"]["devices"][0]
    sjekk("modbus: en enhet av en kjent type får kartet sitt igjen ved neste skann, og sier det", d2.get("forslag", {}).get("brukt") is True
          and d2["forslag"]["kart"] == k["id"], str(d2.get("forslag")))
    # a KNX point renamed and given a type
    jk = vent_jobb(kall("/api/knx/scan", {"subnet": "127.0.0.1", "port": KXSIM.port, "timeout": 1.5})["job_id"])
    kadr = jk["result"]["devices"][0]["address"]
    kl = kall("/api/knx/lister", {"navn": "Redigering", "innhold": base64.b64encode(b"Group name;Address\r\nTemp;1/1/1\r\n").decode(), "filnavn": "r.csv"})
    kall("/api/knx/tilordne", {"address": kadr, "liste": kl["id"]})
    r2 = kall("/api/knx/punkt", {"address": kadr, "objid": "analog-value,%d" % nk.parse_ga("1/1/1"), "felter": {"name": "Romtemp 101", "dpt": "9.001", "description": "Rom 101"}})
    r3 = kall("/api/knx/punkt", {"address": kadr, "objid": "analog-value,%d" % nk.parse_ga("9/1/9"), "felter": {"name": "Ny adresse"}})
    p2 = vent_jobb(kall("/api/device/points", {"address": kadr, "device_instance": 1})["job_id"], 90)
    pk = {x["name"]: x for x in p2["result"]["points"]}
    sjekk("knx: en gruppeadresse kan få nytt navn og datapunkttype, og en adresse som ikke står i lista kan legges til",
          r2.get("status") == "done" and "Romtemp 101" in pk and pk["Romtemp 101"]["units"] == "degrees-celsius" and "Ny adresse" in pk and r3.get("status") == "done",
          str(r2) + str(sorted(pk)[:6]))
    sjekk("knx: redigeringen skrev ingenting til bussen", KXSIM.writes_received == [])

def fabrikk_enhet(k, streng=False, **mer):
    """An air handling unit of a kind NABE has the register list of, as it stands on a day in January. `streng` says no to an address that is not
    in the list, as some of them do. `mer` is what else its registers are to read, "i85" as in the document."""
    import nabe_fabrikk as nf
    import nabe_modbus_sim as ms
    naa = time.localtime()
    leser = {"Utetemperatur": -4.2, "Tilluftstemperatur": 19.4, "Avtrekkstemperatur": 21.8, "Avtrekkstemperatur, RX": 21.8, "Avkasttemperatur": 3.6, "Returtemperatur varmebatteri": 31.5, "Settpunkt tilluftstemperatur nå": 19.5,
             "Luftmengde tilluft": 42000, "Luftmengde avtrekk": 40500, "Pådrag tilluftsvifte": 62, "Pådrag avtrekksvifte": 58, "Pådrag gjenvinner": 100, "CO2": 540}
    # What each is known by, beside its temperatures
    iq = {**{f"h{i + 1}": v for i, v in enumerate([2000, 4000, 7200, 0, 2000, 4000, 7200, 0, 150, 250, 0, 0, 150, 250, 0, 0])}, "h41": 1800, "h42": 2100, "h43": 1600, "h44": 2800}
    ur = {"h1": naa.tm_sec % 60, "h2": naa.tm_min, "h3": naa.tm_hour, "h4": naa.tm_mday, "h5": naa.tm_wday + 1, "h6": naa.tm_mon, "h7": naa.tm_year}
    kjennes = {
        "compact": {**{f"i{i}": 0 for i in (9, 11, 18, 19, 20, 21, 24)}, **iq, "i83": 3, "i84": 3}, "gold_b": {**ur, "i25": 2}, "gold_a": {**ur, "i22": 0, "i23": 0, "i25": 1}, "climatix": {"i17": 3, "i71": 14, "h22": 210, "h23": 240},
        "gold": {"i1": 25, "i2": 10, "i3": 1, "i12": 0, "i13": 0, "i14": 0, "i15": 0, "i65": 0, "i67": 0},
        "gold_cd": {**{f"i{i}": 0 for i in (20, 21, 24)}, **iq, "i83": 12, "i84": 12},
        "corrigo3": {**{f"h{i + 2}": -200 + 50 * i for i in range(8)}, **{f"h{i + 10}": 230 - 10 * i for i in range(8)}, "i3": 5, "i34": 2, "i35": 3, "i36": 1, "i38": 8},
        "corrigo4": {**{f"i{i}": 1 for i in range(61)}, "i396": 5, "i433": 195}, "corrigo5": {**{f"i{i + 1}": 1 for i in range(61)}, "i429": 3, "i466": 195},
        "oj": {"h50": naa.tm_year, "h51": naa.tm_mon, "h52": naa.tm_mday, "h53": naa.tm_hour, "h54": naa.tm_min}, "komfovent5": {**{f"h{i}": 0 for i in (121, 122, 123, 124, 126, 129, 131)}, "h100": 1, **{f"h{i}": 200 for i in (105, 110, 115, 120, 125)}, "h128": 1, "h130": 1800, "h2000": 2},
        "komfovent6": {"h29": naa.tm_hour * 256 + naa.tm_min, "h30": naa.tm_year, "h31": naa.tm_mon * 256 + naa.tm_mday},
        "flexit66": {"h1": 30, "h2": 55, "h3": 90, "h4": 3, "h5": 30, "h6": 55, "h7": 90, "h8": 3, "h9": 200, "h10": 150, "h11": 280, "h12": 100}, "save": {"h2001": 200, "h12104": 0, "h12105": 0, "h12106": 0},
        # The chillers and heat pumps: one with screw compressors, one with air on its other side, and the small one with two circuits.
        "daikin": {"h2": 1, "h3": 1, "h8": 1, "h9": 1, "h11": 2, "h12": 70, "h13": 640, "h14": 1000, "h15": 3, "h16": 124, "h17": 71, "h19": 296, "h20": 344, "h34": 2, "h39": 7700, "h40": 351, "h41": 2650, "h42": 42, "h74": 34364, "h75": 1, "h316": 1, "h317": 1},
        "daikin_cz": {"h1": 1, "h2": 1, "h8": 1, "h11": 3, "h12": 450, "h13": 720, "h14": 1000, "h15": 3, "h16": 402, "h17": 451, "h201": 5, "h300": 2, "h400": 0},
        "daikin_mcq": {"h2": 1, "h3": 1, "h8": 1, "h9": 2, "h10": 2, "h11": 3, "h12": 380, "h13": 500, "h14": 1000, "h15": 3, "h17": 6, "h19": 379, "h35": 70, "h37": 450, "h300": 1, "h400": 3}}
    reg = {"input": {}, "holding": {}, "discrete": {}, "coil": {}}
    for p in nf.punkter(nf.FORSTE + k):
        raa = round(leser.get(p["description"], 0) / p["scale"] / (10 if p["unit"] == "l/s" else 1))
        if p["type"] == "u32":
            hoy = p.get("order") == "CDAB"                # which of the two registers has the high word
            reg[p["function"]].update({p["address"] + hoy: raa >> 16, p["address"] + 1 - hoy: raa & 0xFFFF})
        else:
            reg[p["function"]][p["address"]] = bool(raa) if p["function"] in ("discrete", "coil") else raa & 0xFFFF
    for nr, v in {**kjennes[k], **mer}.items():
        f = {"i": "input", "h": "holding", "d": "discrete"}[nr[0]]
        reg[f][int(nr[1:]) - nf.PRODUKTER[k]["base"]] = bool(v) if f == "discrete" else v & 0xFFFF
    if not streng:                                  # a unit that answers for all it is asked for, and 0 for what is not in use
        for f, til in (("input", 700), ("holding", 2100), ("discrete", 1900)):
            for a in range(til):
                reg[f].setdefault(a, 0)
    return ms.SimUnit(vendor="", product="", holding=reg["holding"], input_=reg["input"], discrete=reg["discrete"], coils=reg["coil"], identification=False, server_id=False)


def fabrikk():
    """The units that come with their controls have the same registers in every building. NABE has the lists, knows each unit by what it reads, and
    says nothing of one it is not sure of."""
    import concurrent.futures
    import random
    import nabe_fabrikk as nf
    import nabe_modbus as nm
    import nabe_modbus_sim as ms

    def kjor(coro):
        with concurrent.futures.ThreadPoolExecutor() as ex:
            return ex.submit(asyncio.run, coro).result(timeout=90)
    kinds = [k for k, p in nf.PRODUKTER.items() if not p.get("skjult")]
    rart = []
    for k in kinds:
        nb, en = nf.punkter(nf.FORSTE + k), nf.punkter(nf.FORSTE + k, True)
        ider = [nm.point_record(p)["objid"] for p in nb]
        if len(set(ider)) != len(ider) or len({p["name"] for p in nb}) != len(nb):
            rart.append(f"{k}: det samme to ganger")
        rart += [f"{k}: {p['name']}" for p, q in zip(nb, en) if not p["description"] or not q["description"] or p["scale"] <= 0 or "\u2014" in p["description"] + q["description"]
                 or (p["unit"] and p["units"] == p["unit"] and p["unit"] not in ("kW/m³/s", "J/m³"))]
    al = nf.gold_alarmer()
    sjekk("fabrikk: registerlistene som følger med er hele, med norsk og engelsk på hvert register", len(kinds) == 17 and not rart, str(rart)[:300])
    sjekk("fabrikk: hver alarm på en GOLD har navn på begge språk, og nummeret gir registeret", len(al) == 585 and al[(27, 8)] == ("Avtrekksfilteret er tett", "The extract filter is dirty") and al[(55, 1)][0] == "Avtrekksvifte 1A, ingen kontakt"
          and next(p["address"] for p in nf.punkter("fabrikk_gold") if p["name"] == "Alarm 27:8") == 897, str(len(al)))

    async def hvem(enhet, lev="", les=None):
        s = ms.ModbusSim({1: enhet}, answer_any_unit=True)
        c = nm.ModbusClient("127.0.0.1", await s.start(), 1.0)
        try:
            await c.connect()
            r, n = await nf.kjenn_igjen(c, 1, lev), s.requests
            if not les:
                return (r or {}).get("kart"), n
            pts, nei = nf.punkter(les), set()
            v = await nm.read_points(c, 1, pts, maks=nf.produkt(les).get("maks", 0), gap_bit=16, nektet=nei)
            forst = s.requests - n
            await nm.read_points(c, 1, pts, maks=nf.produkt(les).get("maks", 0), gap_bit=16)
            return v, nei, forst, s.requests - n - forst, len(pts)
        finally:
            await c.close()
            await s.stop()
    feil = {}
    for k in kinds:
        for streng in (False, True):
            r = kjor(hvem(fabrikk_enhet(k, streng and k not in ("corrigo3", "corrigo4", "corrigo5", "climatix", "daikin", "daikin_cz", "daikin_mcq"))))      # these answer for all addresses, by their own documents
            if r[0] != nf.FORSTE + k or r[1] > 20:
                feil[(k, streng)] = r
    sjekk("fabrikk: hvert aggregat kjennes igjen på registrene sine, også når det sier nei til adresser som ikke finnes", not feil, str(feil))
    tall = random.Random(7)
    andre = [ms.SimUnit(holding={a: f(a) for a in range(2100)}, input_={a: f(a + 5000) for a in range(700)}, identification=False, server_id=False)
             for f in (lambda a: 0, lambda a: 1, lambda a: 200, lambda a: a, lambda a: 65535)]
    for hoyest in (3, 60, 400, 3000, 65535):
        r = [tall.randint(0, hoyest) for _ in range(9000)]
        andre += [ms.SimUnit(holding={a: r[(a * 7 + n) % 9000] for a in range(2100)}, input_={a: r[(a * 11 + 3 * n) % 9000] for a in range(700)}, identification=False, server_id=False) for n in range(6)]
    svar = [kjor(hvem(e))[0] for e in andre] + [kjor(hvem(fabrikk_enhet("gold"), "Beckhoff"))[0], kjor(hvem(fabrikk_enhet("corrigo3"), "AB Regin"))[0]]
    sjekk("fabrikk: det som ikke er et av dem blir ikke tatt for det, og en leverandør som sier hvem den er blir trodd", svar == [None] * (len(andre) + 1) + ["fabrikk_corrigo3"], str([s for s in svar if s]))
    v, nei, forst, siden, n = kjor(hvem(fabrikk_enhet("gold", True), les="fabrikk_gold"))
    sjekk("fabrikk: en enhet som nekter hull i spørsmålet får hvert stykke for seg, og blir ikke spurt to tusen ganger", len(v) == n and not nei and forst < 260 and siden < 200, f"{len(v)} av {n}, {forst} og {siden} spørsmål")
    navn = {p["name"]: nm.point_record(p)["objid"] for p in nf.punkter("fabrikk_corrigo3")}
    v = kjor(hvem(fabrikk_enhet("corrigo3", i7=194), les="fabrikk_corrigo3"))[0]
    nf.rett("x", "fabrikk_corrigo3", nf.punkter("fabrikk_corrigo3"), v)
    kaldt = kjor(hvem(fabrikk_enhet("corrigo3", i1=0, i7=194, i11=32767), les="fabrikk_corrigo3"))[0]
    nf.rett("y", "fabrikk_corrigo3", nf.punkter("fabrikk_corrigo3"), kaldt)
    bare = {navn["OutDoorTemp"]: 0.0, navn["RoomTemp1"]: 0.0}
    nf.rett("y", "fabrikk_corrigo3", nf.punkter("fabrikk_corrigo3"), bare)
    sjekk("fabrikk: 0 fra en inngang uten føler er ingen verdi, men 0 grader ute er 0 grader", v[navn["RoomTemp1"]] is None and v[navn["SupplyAirTemp"]] == 19.4 and kaldt[navn["OutDoorTemp"]] == 0 and kaldt[navn["RoomTemp2"]] is None
          and bare == {navn["OutDoorTemp"]: 0.0, navn["RoomTemp1"]: None}, str({k: v.get(o) for k, o in navn.items() if "Temp" in k}))
    dk = {k: ({p["name"]: nm.point_record(p)["objid"] for p in nf.punkter("fabrikk_" + k)}, kjor(hvem(fabrikk_enhet(k), les="fabrikk_" + k))[0]) for k in ("daikin", "daikin_cz")}
    les_ = lambda k, n: dk[k][1].get(dk[k][0][n])
    sjekk("fabrikk: timene på en Daikin har det lave ordet først, som i eksempelet i dokumentet, og en krets som teller fra null sies som de andre", (les_("daikin", "C1Comp1Hours"), les_("daikin", "EvapLvgWTemp"), les_("daikin_cz", "C1State"), les_("daikin_cz", "C2State"))
          == (99900, 7.1, 3, 1), str([les_("daikin", "C1Comp1Hours"), les_("daikin_cz", "C1State")]))
    sjekk("fabrikk: regulatoren i en varmepumpe fra Daikin sier den er fra Siemens, og blir ikke tatt for et ventilasjonsaggregat", kjor(hvem(fabrikk_enhet("daikin_mcq"), "Siemens Building Technologies"))[0] == "fabrikk_daikin_mcq"
          and kjor(hvem(fabrikk_enhet("climatix"), "Siemens Building Technologies"))[0] == "fabrikk_climatix" and kjor(hvem(fabrikk_enhet("daikin_mcq", h11=0)))[0] is None and kjor(hvem(fabrikk_enhet("daikin_mcq", h300=0)))[0] is None)
    pk = [{"name": f"Alarm {g}:{n_} cut to fit", "type": "binary-input"} for g, n_ in list(al)[:120]] + [{"name": "SA temperature", "type": "analog-input"}]
    sjekk("fabrikk: alarmene til en GOLD på BACnet får de samme ordene, og et par punkter som heter likt hos andre får ingen", nf.merk(pk) == 120 and pk[0]["sagt"] == list(al[list(al)[0]]) and "sagt" not in pk[-1] and nf.merk(pk[:3]) == 0)

    # Siemens' application for air handlers: the number of the object says what it is, whatever the maker has called it
    pk = [{"objid": nf._TYPE[o[:2]] + o[2:], "name": "Tur avtrekk" if n_ == "ExtractTmp" else n_} for o, n_, _nb, _en in (x.split(";") for x in nf._CLIMATIX_BAC.strip().splitlines())]
    fremmed = [{"objid": f"analog-value,{i}", "name": f"P{i}"} for i in range(20000)]
    faa, n_, f_ = nf.merk([dict(p) for p in pk[:14]]), nf.merk(pk), nf.merk(fremmed)
    tur = next(p for p in pk if p["name"] == "Tur avtrekk")
    sjekk("fabrikk: en Climatix kjennes på nummeret til objektene, også når fabrikken har døpt dem om", (faa, n_, f_) == (0, len(pk), 0) and tur["sagt"] == ["Avtrekkstemperatur", "Extract air temperature"] and tur["fnavn"] == "ExtractTmp"
          and all(p["sagt"][0] and p["sagt"][1] for p in pk), str((faa, n_, f_, tur)))
    kart = {en: {p["name"]: nm.point_record(p) for p in nf.punkter("fabrikk_gold_cd", en)} for en in (False, True)}
    m, a_ = kart[False]["Operation mode 1"], kart[False]["Present tripped alarm"]
    sjekk("fabrikk: driftsmodus sies med ord, også når den er 0, og er ingen alarm", (m["description"], m["tekst0"], m["state_text"][11], kart[True]["Operation mode 1"]["state_text"][11]) == ("Driftsmodus", "stoppet på panelet", "høy hastighet av tidskanal", "high speed by time channel")
          and "alarmkode" not in m and a_["alarmkode"] is True and a_["state_text"][51] == kart[False]["Alarm 52"]["description"] == "Tilluftsfilteret er tett", str(m)[:300])

    # The whole way, through the server: found, named, said no to, given back, and with a name of one's own
    # and the first of them has room for one connection at a time, as it has in the field
    enheter = {k: ms.ModbusSim({1: fabrikk_enhet(k, k == "komfovent5", **m)}, answer_any_unit=True, room=int(k == "komfovent5")) for k, m in (("komfovent5", {"h1000": 1, "h1001": 5}), ("corrigo3", {"d38": 1, "d184": 1}))}
    porter = {}
    for k, s in enheter.items():
        i_loop(lambda s=s, k=k: porter.setdefault(k, asyncio.ensure_future(s.start())))
    for _ in range(100):
        if len(porter) == 2 and all(f.done() for f in porter.values()):
            break
        time.sleep(0.05)
    skann = lambda k: vent_jobb(kall("/api/modbus/scan", {"subnet": "127.0.0.1", "port": porter[k].result(), "timeout": 1.0})["job_id"])["result"]["devices"][0]
    les = lambda adr: vent_jobb(kall("/api/device/points", {"address": adr, "device_instance": 1})["job_id"])["result"]
    d = skann("komfovent5")
    r = les(d["address"])
    p = {x["name"]: x for x in r["points"]}
    sjekk("fabrikk: skannet sier hva enheten er, og registrene har navn uten at noen har importert noe", (d["object_name"], d["vendor_name"], (d.get("forslag") or {}).get("fabrikk")) == ("Komfovent C5", "Komfovent", True)
          and r["modbus"]["raw"] is False and r["unread"] == 0 and p["Supply air temperature"]["value"] == 19.4 and p["Supply air temperature"]["description"] == "Tilluftstemperatur" and p["Supply air flow"]["value"] == 42000, str(d)[:300])
    om = skann("komfovent5")
    sjekk("fabrikk: en enhet med plass til én er der også når NABE er den som er inne", om["address"] == d["address"] and om["object_name"] == "Komfovent C5" and enheter["komfovent5"].connections == 1, str(om)[:200])
    a = p["Active alarm 1"]
    sjekk("fabrikk: en alarmkode har ordene sine med seg", a["type"].startswith("multi") and a["value"] == 5 and a["state_text"][4] == "Bytt avtrekksfilteret (5B)" and a.get("alarmkode") is True, str(a)[:200])
    d = skann("corrigo3")
    adr = d["address"]
    kall("/api/modbus/tilordne", {"address": adr, "kart": None})
    raa = les(adr)["modbus"]["raw"]
    igjen = skann("corrigo3")
    kall("/api/modbus/tilordne", {"address": adr, "kart": "fabrikk_corrigo3"})
    e = kall("/api/modbus/punkt", {"address": adr, "objid": navn["SupplyAirTemp"], "felter": {"name": "Tilluft kantine"}})
    p = {x["objid"]: x["name"] for x in les(adr)["points"]}
    liste = kall("/api/modbus/kart")["kart"]
    sjekk("fabrikk: en gjenkjenning noen har sagt nei til kommer ikke tilbake av seg selv", raa is True and not igjen.get("forslag") and igjen["model_name"] == "", str(igjen)[:200])
    sjekk("fabrikk: et eget navn legges over lista, som blir stående som den er", e.get("status") == "done" and p[navn["SupplyAirTemp"]] == "Tilluft kantine" and p[navn["ExtractAirTemp"]] == "ExtractAirTemp"
          and not (Path(DATAMAPPE) / "modbus" / "kart" / "fabrikk_corrigo3.json").exists() and sum(1 for x in liste if x.get("fabrikk")) == 17, str(e))
    u = vent_jobb(kall("/api/modbus/utforsk", {"address": adr, "til": 700})["job_id"])["result"]
    p = {x["objid"]: x["name"] for x in les(adr)["points"]}
    sjekk("fabrikk: «Finn registre» beholder navnene på dem som er kjent, og viser resten ved siden av", u["count"] > 1500 and p[navn["SupplyAirTemp"]] == "Tilluft kantine" and p[navn["ExtractAirTemp"]] == "ExtractAirTemp" and "HR600" in p.values(), str(u)[:200])
    kall("/api/modbus/slett", {"kart": u["kart"]})
    kall("/api/modbus/tilordne", {"address": adr, "kart": None})
    sjekk("fabrikk: ingenting ble skrevet til dem", not any(s.writes_received for s in enheter.values()))
    for s in enheter.values():
        i_loop(lambda s=s: asyncio.ensure_future(s.stop()))


def standardregler():
    """Reglene som følger med for varme, kjøling og ventilasjon: gyldige, på norsk og engelsk, med egne id-er."""
    d = kall("/api/regler")
    std = json.loads(d.get("standard") or "{}")
    r = std.get("regler") or []
    ider = [x.get("id") for x in r]
    felt = {"id", "aktiv", "tittel", "hvorfor", "sjekk", "prio", "minst", "per_enhet", "naar"}
    naar = {"navn", "beskrivelse", "type", "enhet", "verdi", "tilstand", "status", "ikke_status", "enhetsnavn", "leverandor", "protokoll"}
    sjekk("standardregler: minst åtte, hver med egen id som starter med std-", len(r) >= 8 and len(set(ider)) == len(ider) and all(str(i).startswith("std-") for i in ider), str(ider))
    sjekk("standardregler: bare kjente felt og krav", all(set(x) <= felt and set(x.get("naar", {})) <= naar for x in r), str([x["id"] for x in r if not set(x) <= felt or not set(x.get("naar", {})) <= naar]))
    sjekk("standardregler: tekstene finnes på norsk og engelsk", all(isinstance(x.get("tittel"), dict) and x["tittel"].get("no") and x["tittel"].get("en") for x in r))
    mal = []
    for x in r:
        for k in ("navn", "beskrivelse", "enhetsnavn", "leverandor"):
            if k in x["naar"]:
                try:
                    re.compile(x["naar"][k], re.I)
                except re.error as e:
                    mal.append(f"{x['id']}.{k}: {e}")
    sjekk("standardregler: alle regulære uttrykk lar seg tolke", not mal, "; ".join(mal))
    sys320 = next((x for x in r if x["id"] == "std-overstyrt-varme"), None)
    sjekk("standardregler: systemnummeret treffer 320.012 og G_320_014_RT41, men ikke 3200 eller 1320",
          bool(sys320) and all(bool(re.search(sys320["naar"]["navn"], n)) == ok for n, ok in [("320.012-RT", True), ("G_320_014_RT41", True), ("A-3200-1", False), ("X1320_1", False)]))


def excel():
    """The point list as a real Excel file: read back, the numbers are still numbers and the odd characters survive."""
    import io, zipfile
    import nabe_modbus as nmb
    import nabe_xlsx
    ark = [{"navn": "Punkter", "rader": [["Navn", "Verdi", "Beskrivelse"], ["RT401", 21.5, "Rom <nord> & \"sør\""], ["SB401", 100, "Pådrag æøå"],
                                          ["X", None, "linje\x07"]]},
           {"navn": "Punkter", "rader": [["a"], [True]]}, {"navn": "Bad/name:*?[]" + "x" * 40, "rader": [[]]}]
    data = nabe_xlsx.skriv_xlsx(ark)
    z = zipfile.ZipFile(io.BytesIO(data))
    navn = re.findall(r'name="([^"]+)"', z.read("xl/workbook.xml").decode())
    sjekk("excel: arkene får gyldige og ulike navn", len(set(n.lower() for n in navn)) == 3 and all(len(n) <= 31 and not re.search(r"[\[\]*?/\\:]", n) for n in navn), str(navn))
    rader = nmb.read_xlsx(data)
    sjekk("excel: lest tilbake er teksten uendret (æøå, <, &, anførselstegn)", rader[1][2] == 'Rom <nord> & "sør"' and rader[2][2] == "Pådrag æøå", str(rader[:3]))
    sjekk("excel: tall er tall, ikke tekst", b'<c r="B2"><v>21.5</v></c>' in z.read("xl/worksheets/sheet1.xml") and b'<c r="B3"><v>100</v></c>' in z.read("xl/worksheets/sheet1.xml"))
    sjekk("excel: kontrolltegn fjernes og tomme celler hoppes over", "\x07" not in z.read("xl/worksheets/sheet1.xml").decode() and b'r="B4"' not in z.read("xl/worksheets/sheet1.xml"))
    sjekk("excel: overskriften står fast og har filter", b'state="frozen"' in z.read("xl/worksheets/sheet1.xml") and b"<autoFilter" in z.read("xl/worksheets/sheet1.xml"))
    req = urllib.request.Request(BASE + "/api/xlsx", data=json.dumps({"filnavn": "bacnet 9001/æ", "ark": ark[:1]}).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "Origin": BASE})
    with urllib.request.urlopen(req, timeout=20) as r:
        hode, kropp = r.headers, r.read()
    sjekk("excel: serveren gir en .xlsx-fil som kan lagres", kropp[:2] == b"PK" and "spreadsheetml" in hode.get("Content-Type", "")
          and ".xlsx" in hode.get("Content-Disposition", "") and "/" not in hode.get("Content-Disposition", "").split("filename=")[1], hode.get("Content-Disposition", ""))
    sjekk("excel: serveren leser den tilbake", nmb.read_xlsx(kropp)[1][0] == "RT401")


def igang_protokoll():
    """Protokollen fra FastEL: leses uten openpyxl, fylles uten å røre det som står der, og makroer og formler følger med."""
    import io, zipfile, urllib.parse, urllib.error
    import nabe_igang as ni
    def c(ref, tekst=None, s=1):
        return f'<c r="{ref}" s="{s}" t="inlineStr"><is><t>{tekst}</t></is></c>' if tekst is not None else f'<c r="{ref}" s="{s}"/>'
    rader = [
        (5, [c("B5", "Anlegg"), c("C5", "Testanlegg")]),
        (6, [c("B6", "Tavle"), c("C6", "360.001")]),
        (8, [c("B8", "FERDIG IGANGKJØRT: "), c("E8")]),
        (9, [c("B9", "ANSVARLIG FOR IGANGKJØRING:"), c("E9")]),
        (26, [c(k + "26", t) for k, t in zip("BCDEFGHIJLMN", ["Modul", "Kanalnr.", "Systemnr.", "Komponent", "Plassering", "Funksjon", "I/O", "Prog.-funksjon", "Bilde\n(CP)", "Merknader", "Testet Dato / Sign.", "Merknad for interntbruk"])]),
        (27, [c("B27", "Modul 2"), c("C27", "Ch 1"), c("D27", "+F=360.01-JP04"), c("E27", "Sirkp."), c("F27", "Varmebatteri"), c("G27", "På/Av"), c("H27"), c("I27"), c("J27"), c("L27"), c("M27"), c("N27")]),
        (28, [c("B28", "Modul 3"), c("C28", "Ch 3"), c("D28", "+F=360.01-QD502"), c("E28", "Trykkvakt"), c("H28", "ok"), c("I28"), c("L28"), c("M28")]),
        (29, [c("B29", "Modul 3"), c("C29", "Ch 4"), c("D29", "+F=360.01-RT400"), c("E29", "Føler"), c("H29"), '<c r="I29" s="1"><f>1+1</f><v>2</v></c>', c("L29")]),
        (30, [c("B30", "Modul 3"), c("C30", "Ch 8")]),
    ]
    ark1 = '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + "".join(f'<row r="{n}">{"".join(cs)}</row>' for n, cs in rader) + '</sheetData></worksheet>'
    kontroll = '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="31">' + "".join(c(k + "31", t) for k, t in zip("BFGHIM", ["Tavlenr.", "Modul", "Kanalnr.", "Systemnr.", "Komponent", "Prog.-funksjon"])) + '</row></sheetData></worksheet>'
    bok = ('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
           '<sheets><sheet name="Aut 360.001" sheetId="1" r:id="rId1"/><sheet name="Aut MAL" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Kontrollpanel" sheetId="3" r:id="rId3"/></sheets><calcPr calcId="1"/></workbook>')
    rel = ('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
           + "".join(f'<Relationship Id="rId{i}" Type="x" Target="worksheets/sheet{i}.xml"/>' for i in (1, 2, 3)) + '</Relationships>')
    ut = io.BytesIO()
    with zipfile.ZipFile(ut, "w", zipfile.ZIP_DEFLATED) as w:
        w.writestr("xl/workbook.xml", bok); w.writestr("xl/_rels/workbook.xml.rels", rel)
        w.writestr("xl/worksheets/sheet1.xml", ark1); w.writestr("xl/worksheets/sheet2.xml", ark1); w.writestr("xl/worksheets/sheet3.xml", kontroll)
        w.writestr("xl/vbaProject.bin", b"\x00VBA\x01makro")
    data = ut.getvalue()
    r = ni.les(data)
    a = r["ark"][0] if len(r["ark"]) == 1 else {}
    sjekk("igangkjøring: bare det synlige protokollarket leses, ikke malen eller oversiktstabellen", [x["navn"] for x in r["ark"]] == ["Aut 360.001"], str([x["navn"] for x in r["ark"]]))
    rr = {x["rad"]: x for x in a.get("rader", [])}
    sjekk("igangkjøring: kolonner, anlegg, tavle og toppfelt finnes ut fra overskriftene", a.get("kolonner", {}).get("prog") == "I" and a["info"]["anlegg"] == "Testanlegg" and a["info"]["tavle"] == "360.001"
          and a["topp"]["ferdig"]["ref"] == "E8" and a["topp"]["ansvarlig"]["ref"] == "E9", json.dumps(a.get("topp"), ensure_ascii=False))
    sjekk("igangkjøring: ledige kanaler merkes, og felt med innhold eller formel er ikke frie", rr[30]["ledig"] and not rr[27]["ledig"] and "io" not in rr[28]["fri"] and "prog" not in rr[29]["fri"] and "io" in rr[29]["fri"], str({k: v["fri"] for k, v in rr.items()}))
    f = [{"ark": "Aut 360.001", "rad": 27, "felt": "io", "verdi": "OK"}, {"ark": "Aut 360.001", "rad": 27, "felt": "io", "verdi": "DOBBEL"},
         {"ark": "Aut 360.001", "rad": 27, "felt": "merk", "verdi": 'a < b & "c" æøå'}, {"ark": "Aut 360.001", "rad": 27, "felt": "bilde", "verdi": "OK"},
         {"ark": "Aut 360.001", "rad": 28, "felt": "io", "verdi": "SKAL IKKE"}, {"ark": "Aut 360.001", "rad": 29, "felt": "prog", "verdi": "SKAL IKKE"},
         {"ark": "Aut 360.001", "rad": 29, "felt": "io", "verdi": "OK"}, {"ark": "Aut 360.001", "topp": "ferdig", "verdi": "24.11.2026"}, {"ark": "Finnes ikke", "rad": 27, "felt": "io", "verdi": "OK"}]
    ny, tall = ni.fyll(data, f)
    z0, z1 = zipfile.ZipFile(io.BytesIO(data)), zipfile.ZipFile(io.BytesIO(ny))
    r2 = {x["rad"]: x for x in ni.les(ny)["ark"][0]["rader"]}
    sjekk("igangkjøring: utfylling skriver i tomme felt, også med tegn som må unnslippes", r2[27]["io"] == "OK" and r2[27]["merk"] == 'a < b & "c" æøå' and r2[29]["io"] == "OK" and tall["fylt"] == 4, json.dumps(tall))
    sjekk("igangkjøring: det som står der, formler, ikke-skrivbare felt og ukjente ark røres ikke", r2[28]["io"] == "ok" and r2[29]["prog"] == "2" and r2[27]["bilde"] == "" and r2[27]["io"] != "DOBBEL" and tall["hoppet"] == 5, json.dumps(tall))
    sjekk("igangkjøring: makroer og andre deler av boka er byte for byte uendret, og boka regnes ut på nytt ved åpning",
          z0.read("xl/vbaProject.bin") == z1.read("xl/vbaProject.bin") and z0.read("xl/worksheets/sheet3.xml") == z1.read("xl/worksheets/sheet3.xml") and b'fullCalcOnLoad="1"' in z1.read("xl/workbook.xml"))
    ny2, tall2 = ni.fyll(ny, f)
    sjekk("igangkjøring: en ny kjøring på kopien endrer ingenting", tall2["fylt"] == 0 and z1.read("xl/worksheets/sheet1.xml") == zipfile.ZipFile(io.BytesIO(ny2)).read("xl/worksheets/sheet1.xml"))
    def post(sti, kropp, hodet="application/octet-stream"):
        req = urllib.request.Request(BASE + sti, data=kropp, method="POST", headers={"Content-Type": hodet, "Origin": BASE})
        try:
            with urllib.request.urlopen(req, timeout=20) as r_:
                return r_.status, r_.headers, r_.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers, e.read()
    st, _, kr = post("/api/igang/les?navn=" + urllib.parse.quote("Test æ.xlsm"), data)
    svar = json.loads(kr)
    sjekk("igangkjøring: serveren leser protokollen og gir den en id", st == 200 and svar.get("status") == "done" and len(svar.get("id", "")) == 12 and svar["ark"][0]["navn"] == "Aut 360.001" and "sti" not in svar["ark"][0], str(svar)[:200])
    ikke = json.loads(post("/api/igang/les?navn=x.txt", b"Hei")[2])
    sjekk("igangkjøring: noe som ikke er en Excel-fil avvises", ikke.get("status") == "error")
    igjen = kall("/api/igang/hent?id=" + svar["id"])
    sjekk("igangkjøring: protokollen finnes igjen med id-en", igjen.get("status") == "done" and igjen["navn"] == "Test æ.xlsm" and kall("/api/igang/hent?id=ikkeekte").get("status") == "error", str(igjen)[:120])
    st, hode, kr = post("/api/igang/fyll", json.dumps({"id": svar["id"], "fyllinger": f}).encode(), "application/json")
    sjekk("igangkjøring: serveren gir en kopi med nytt navn, og originalen på disk er uendret",
          st == 200 and hode.get("X-Nabe-Fylt") == "4" and "_NABE_" in hode.get("Content-Disposition", "") and ".xlsm" in hode.get("Content-Disposition", "")
          and ni.les(kr)["ark"][0]["rader"][0]["io"] == "OK" and ni.les((Path(DATAMAPPE) / "igang" / (svar["id"] + ".bin")).read_bytes())["ark"][0]["rader"][0]["io"] == "", hode.get("Content-Disposition", ""))
    sjekk("igangkjøring: en ukjent id gir feil, ikke krasj", post("/api/igang/fyll", json.dumps({"id": "000000000000", "fyllinger": []}).encode(), "application/json")[0] == 400)


def statiske_filer():
    """Siden sjekkes ved hver lasting, men filene den peker på hentes bare én gang per versjon: adressene bærer versjonen."""
    import gzip
    def hent(sti, hodet=None):
        req = urllib.request.Request(BASE + sti, headers=dict({"Accept-Encoding": "gzip"}, **(hodet or {})))
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                raa = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    raa = gzip.decompress(raa)
                return r.status, {k.title(): v for k, v in r.headers.items()}, raa
        except urllib.error.HTTPError as e:
            return e.code, {k.title(): v for k, v in e.headers.items()}, b""
    c, h, raa = hent("/")
    tekst = raa.decode("utf-8")
    scripts = re.findall(r'src="(/(?:app\.js|js/[a-z0-9-]+\.js)\?v=[0-9a-f]{10})"', tekst)
    n_lokale = len(re.findall(r'src="/(?:app\.js|js/[a-z0-9-]+\.js)', tekst))
    sjekk("statiske filer: hvert skript og stilark får versjon i adressen", c == 200 and len(scripts) == n_lokale > 40 and re.search(r'href="/nabe\.css\?v=[0-9a-f]{10}"', tekst) is not None, f"{len(scripts)} av {n_lokale}")
    sjekk("statiske filer: siden selv sjekkes hver gang, med ETag", h.get("Cache-Control") == "no-cache" and bool(h.get("Etag")), str(h.get("Cache-Control")))
    c304, _, _ = hent("/", {"If-None-Match": h.get("Etag", "")})
    sjekk("statiske filer: uendret side gir 304", c304 == 304)
    c2, h2, b2 = hent(scripts[0])
    sjekk("statiske filer: riktig versjon kan beholdes for alltid", c2 == 200 and "immutable" in h2.get("Cache-Control", "") and len(b2) > 100, str(h2.get("Cache-Control")))
    c3, h3, _ = hent(scripts[0].split("?")[0] + "?v=0000000000")
    sjekk("statiske filer: gammel versjon beholdes ikke", c3 == 200 and h3.get("Cache-Control") == "no-cache", str(h3.get("Cache-Control")))
    c4, h4, _ = hent("/js/finnes-ikke.js?v=abc")
    sjekk("statiske filer: ukjent skript gir 404", c4 == 404)


def navnekollisjoner(node):
    """The scripts share one global scope. A name declared twice stops the second file, or silently replaces a
    function, and checking each file on its own sees neither."""
    import collections
    filer = [HER / s for s in re.findall(r'<script[^>]*src="/([^"?]+)', (HER / "index.html").read_text(encoding="utf-8"))]
    with tempfile.TemporaryDirectory() as d:
        alt = Path(d) / "alt.js"
        alt.write_text("\n;\n".join(f.read_text(encoding="utf-8") for f in filer), encoding="utf-8")
        p = subprocess.run([node, "--check", str(alt)], capture_output=True, text=True)
    feil = [x for x in p.stderr.splitlines() if "Error" in x][:2]
    sjekk("skriptene deler ett navnerom uten kollisjon", p.returncode == 0, "; ".join(feil))
    navn = collections.defaultdict(list)
    for f in filer:
        for m in re.finditer(r"^(?:async\s+)?function\s+([\w$]+)", f.read_text(encoding="utf-8"), re.M):
            navn[m[1]].append(f.name)
    to = {k: v for k, v in navn.items() if len(v) > 1}
    sjekk("ingen funksjon overskriver en annen med samme navn", not to, str(to)[:300])


def bacnet_feilfangst():
    """bacpypes3 raises Error, Reject and Abort as BaseException, so «except Exception» around a BACnet call
    lets them through. Every such block has to catch COMM_ERRORS."""
    import ast
    kall_navn = {"read_property", "write_property", "read_property_multiple", "request", "who_is", "read_retry",
                 "refresh_subscription", "change_of_value", "who_is_router_to_network", "who_has", "read_range",
                 "time_synchronization", "get_value"}
    traer = {f: ast.parse((HER / f).read_text(encoding="utf-8")) for f in ("server.py", "bacnet_core.py", "nabe_ur.py", "nabe_mobil.py", "nabe_igang.py")}
    funksjoner = [n for t in traer.values() for n in ast.walk(t) if isinstance(n, ast.AsyncFunctionDef)]

    def bred(h):
        s = ast.unparse(h.type) if h.type else "BARE"
        return any(k in s for k in ("COMM_ERRORS", "ErrorRejectAbortNack", "BaseException", "BARE"))

    def aapne(kropp, navn):
        """Calls in these statements that no inner block catches BACnet errors from."""
        ut = []

        def gaa(x, vernet):
            if isinstance(x, ast.Try):
                v = vernet or any(bred(h) for h in x.handlers)
                for y in x.body:
                    gaa(y, v)
                for y in [*x.handlers, *x.orelse, *x.finalbody]:
                    gaa(y, vernet)
                return
            if isinstance(x, ast.Call) and not vernet:
                nm = x.func.attr if isinstance(x.func, ast.Attribute) else getattr(x.func, "id", "")
                if nm in navn:
                    ut.append(nm)
            for y in ast.iter_child_nodes(x):
                gaa(y, vernet)
        for s in kropp:
            gaa(s, False)
        return ut

    farlig = set(kall_navn)
    for _ in range(6):
        farlig |= {n.name for n in funksjoner if aapne(n.body, farlig)}
    funn = []
    for f, t in traer.items():
        for n in ast.walk(t):
            if (isinstance(n, ast.Try) and not any(bred(h) for h in n.handlers)
                    and any("Exception" in ast.unparse(h.type) for h in n.handlers if h.type) and aapne(n.body, farlig)):
                funn.append(f"{f}:{n.lineno}")
    sjekk("BACnet-kall fanges med COMM_ERRORS, ikke bare Exception", not funn, ", ".join(funn))


def cov_feil():
    """Avslag og tidsavbrudd fra BACnet er BaseException. Lytteren bak Live skal tåle dem."""
    kode = r'''
import asyncio, sys
sys.path.insert(0, sys.argv[1])
import server as s
from bacpypes3.apdu import AbortPDU

class Scm:
    """Abonnementet lykkes, leverer en verdi, og fornyelsen blir avbrutt."""
    refresh_subscription_handle = None
    def __init__(self, ved_start): self.ved_start, self.n = ved_start, 0
    async def __aenter__(self):
        if self.ved_start: raise AbortPDU(reason=4)
        return self
    async def __aexit__(self, *e): return False
    async def get_value(self):
        self.n += 1
        if self.n == 1: return "present-value", 21.5
        await asyncio.sleep(3600)
    async def refresh_subscription(self): raise AbortPDU(reason=4)

class App:
    def __init__(self, ved_start): self.ved_start, self.forsok = ved_start, 0
    def change_of_value(self, *a, **k):
        self.forsok += 1
        return Scm(self.ved_start)

async def main():
    s.COV_LEVETID, s.COV_FORSTE = 1.0, 0.5
    app = App(True)
    for _ in range(5):
        s._cov_del(app, "10.0.0.1", ["analog-input,1"]); await asyncio.sleep(0.1)
    print("FORSOK", app.forsok)
    app = App(False); s.COV.clear()
    for _ in range(30):
        fra, les = s._cov_del(app, "10.0.0.2", ["analog-input,1"]); await asyncio.sleep(0.1)
    print("ETTER", len(fra), len(les), bool(s.COV[("10.0.0.2", "analog-input,1")].get("task")))
    s._cov_stopp_alle()
asyncio.run(main())
'''
    with tempfile.TemporaryDirectory() as d:
        p = subprocess.run([sys.executable, "-c", kode, str(HER)], capture_output=True, text=True, timeout=90,
                           env=dict(os.environ, NABE_DATA=d, PYTHONUTF8="1"))
    sjekk("COV: et avslått abonnement prøves ikke på nytt for hver spørring", "FORSOK 1" in p.stdout, p.stdout + p.stderr[-300:])
    sjekk("COV: avbrutt fornyelse gir lesing, ikke en gammel verdi", "ETTER 0 1 True" in p.stdout, p.stdout + p.stderr[-300:])


def pakkene_har_alt():
    """Every module of our own that the server imports is in the packages. One left out starts in the folder you
    build from and fails on every other machine: the installed NABE and Mini do not start at all."""
    import ast

    def lokale(start, bare_topp):
        sett, ko = set(), [start]
        while ko:
            f = ko.pop()
            if f in sett or not (HER / f).is_file():
                continue
            sett.add(f)
            tre = ast.parse((HER / f).read_text(encoding="utf-8"))
            for n in (tre.body if bare_topp else ast.walk(tre)):
                navn = ([a.name for a in n.names] if isinstance(n, ast.Import)
                        else [n.module] if isinstance(n, ast.ImportFrom) and n.module and not n.level else [])
                ko += [m.split(".")[0] + ".py" for m in navn if (HER / (m.split(".")[0] + ".py")).is_file()]
        return sett

    def liste(fil):
        return set(ast.literal_eval(re.search(r"^APPFILER = (\[.*?\])", (HER / fil).read_text(encoding="utf-8"), re.S | re.M).group(1)))

    mangler = sorted((lokale("server.py", False) | lokale("nabe_app.py", False)) - liste("lag_portabel.py"))
    sjekk("pakken: installasjonen har med hver modul serveren og vinduet importerer", not mangler, str(mangler))
    # Mini leaves out what only self-update uses, but what the server imports at the top it needs to start at all.
    mangler = sorted(lokale("server.py", True) - liste("lag_mini.py"))
    sjekk("pakken: Mini har med hver modul serveren importerer ved start", not mangler, str(mangler))
    # The pages that are read from disk are not imported by anyone, so nothing else says that one was left out: the share page was
    # missing in every package, and the one it was shared with saw «nabe_del.html mangler».
    sider = {m for f in ("server.py", "nabe_mobil.py", "nabo_bog.py") for m in re.findall(r'(?:HER|parent) / "([\w.-]+\.(?:html|css|js))"', (HER / f).read_text(encoding="utf-8"))}
    for pakke in ("lag_portabel.py", "lag_mini.py"):
        mangler = sorted(sider - liste(pakke))
        sjekk(f"pakken: {pakke} har med hver side som leses fra disk", len(sider) >= 5 and not mangler, str(mangler))


def ikke_et_tall():
    """En måler svarer «ikke et tall» i registre den ikke bruker, og KNX har sitt eget tegn for ingen verdi. Begge er ingen verdi, og resten av
    enheten skal komme fram uansett: et slikt tall er ikke lovlig JSON, og tok før hele svaret med seg."""
    import struct
    import nabe_knx as nk
    import nabe_modbus as nmb
    ord2 = lambda f: list(struct.unpack("!2H", struct.pack("!f", f)))
    P = {"type": "f32", "function": "holding", "address": 0, "bit": None}
    sjekk("modbus: «ikke et tall» og uendelig er ingen verdi, og et vanlig tall er som før",
          nmb.decode_value(P, ord2(float("nan"))) is None and nmb.decode_value(P, ord2(float("inf"))) is None and nmb.decode_value(P, ord2(21.5)) == 21.5)
    sjekk("knx: 7FFF og «ikke et tall» er ingen verdi", nk.decode((9, 1), b"\x7f\xff", False) is None and nk.decode((14, 0), struct.pack("!f", float("nan")), False) is None
          and nk.decode((9, 1), b"\x0c\x1a", False) == 21.0)
    kode = "import sys; sys.path.insert(0, sys.argv[1]); import server as s; print(s.TryggJSON({'a': [1.5, float('nan')], 'b': {'c': float('inf')}}).body.decode())"
    with tempfile.TemporaryDirectory() as d:
        r = subprocess.run([sys.executable, "-c", kode, str(HER)], capture_output=True, text=True, encoding="utf-8", timeout=90, env={**os.environ, "NABE_DATA": d, "PYTHONUTF8": "1"})
    sjekk("serveren: et tall som ikke er et tall stopper ikke resten av svaret", r.stdout.strip() == '{"a":[1.5,null],"b":{"c":null}}', (r.stdout + r.stderr)[-200:])


def velgere_finnes():
    """En klasse koden leter etter, men som ingen har laget, gir null, og det krasjer først når noen trykker der. Å gå inn i en enhet fra
    topologien gjorde ingenting av den grunn: den lette etter en flate som het noe annet."""
    js = {f.name: f.read_text(encoding="utf-8") for f in [HER / "app.js", *sorted((HER / "js").glob("*.js"))]}
    leter = re.compile(r"""(?:querySelector(?:All)?|closest|matches)\(\s*(['"`])((?:(?!\1).)*)\1""")
    laget, brukt = set(), {}
    for t_ in [*js.values(), (HER / "index.html").read_text(encoding="utf-8")]:
        laget |= set(re.findall(r"(?<![.\w-])([a-zA-Z][\w-]+)", leter.sub("", t_)))
    for navn, t_ in js.items():
        for m in leter.finditer(t_):
            for k in re.findall(r"\.([a-zA-Z][\w-]+)", re.sub(r"\$\{[^}]*\}|\[[^\]]*\]", "", m[2])):
                brukt.setdefault(k, f"{navn}:{t_.count(chr(10), 0, m.start()) + 1}")
    borte = [f"{k} ({v})" for k, v in sorted(brukt.items()) if k not in laget]
    sjekk("hver klasse koden leter etter finnes et sted", len(brukt) > 200 and not borte, ", ".join(borte)[:300] or f"{len(brukt)} klasser")


def vakt_buss():
    """Vakta over festede punkter og opptaket leste bare BACnet: et varsel på en måler ble satt, det ble sagt at NABE følger den, og det kom
    aldri. Og opptaket tålte ikke at noen så på fila: Excel slipper ingen andre til, og opptaket stoppet uten et ord."""
    import ctypes
    pkt = {}
    for a in (f"mb:127.0.0.1:{MBSIM.port}/1", f"kx:127.0.0.1:{KXSIM.port}"):
        p = vent_jobb(kall("/api/device/points", {"address": a, "device_instance": 1})["job_id"], 90)
        pkt[a] = next((x for x in (p.get("result") or {}).get("points", []) if isinstance(x.get("value"), (int, float)) and x["value"] > 1), None)
    sjekk("vakt på buss: punkter å følge på både Modbus og KNX", all(pkt.values()), str(pkt)[:200])
    if not all(pkt.values()):
        return
    kall("/api/vakt/sett", {"punkter": [{"address": a, "objid": p["objid"], "navn": p["name"], "enhet": "", "hoy": p["value"] / 4, "stille": 0.1} for a, p in pkt.items()]})
    r = kall("/api/opptak/start", {"punkter": [{"address": a, "objid": p["objid"], "navn": p["name"]} for a, p in pkt.items()], "intervall": 1})
    time.sleep(4)
    venter = 1
    if os.name == "nt":
        k = ctypes.windll.kernel32
        k.CreateFileW.restype = ctypes.c_void_p
        laas = k.CreateFileW(r["fil"], 0x80000000, 1, None, 3, 0, None)            # as Excel does: others may read, nobody may write
        time.sleep(3)
        venter = kall("/api/opptak").get("venter")
        k.CloseHandle(ctypes.c_void_p(laas))
    time.sleep(3)
    s = kall("/api/opptak/stopp", {})
    time.sleep(.3)
    rader = [x.split(";") for x in Path(r["fil"]).read_text(encoding="utf-8-sig").splitlines()[1:]]
    sjekk("opptak på buss: verdier fra Modbus og KNX i hver rad", len(rader) >= 7 and all(len(x) == 3 and x[1] and x[2] for x in rader), str(rader[:3]))
    sjekk("opptak: åpnes fila i Excel venter radene, og ingen går tapt", bool(venter) and len(rader) in (s.get("rader"), (s.get("rader") or 0) + 1), f"{venter} ventet, {len(rader)} av {s.get('rader')}")
    ev = kall("/api/vakt").get("hendelser", [])
    sjekk("vakt på buss: en grense på Modbus og KNX gir varsel, og de regnes ikke som stille", {e["address"] for e in ev if e["regel"] == "grense" and e["type"] == "over"} >= set(pkt)
          and not any(e["regel"] == "stille" and e["address"] in pkt for e in ev), str([(e["address"], e["regel"], e["type"]) for e in ev])[:300])
    kall("/api/vakt/sett", {"punkter": []})
    sjekk("vakt på buss: ingenting er skrevet", MBSIM.writes_received == [] and KXSIM.writes_received == [])


def feil_med_ord():
    """En enhet som ikke svarer er ikke en enhet uten noe, og det som er galt skal sies med ord, på språket siden er på. Ugyldige kall
    er prøvd mot hele tjeneren, og dette er det som ga «Internal Server Error», tom melding eller et svar som ikke var sant."""
    import ast
    import bacnet_core as bc
    import nabe_engelsk
    import nabe_modbus as nmb
    import nabe_knx as nk

    class Stum:
        async def read_property(self, *_a, **_k):
            raise asyncio.TimeoutError()

    async def liste(krev):
        try:
            return await bc.read_object_list(Stum(), "x", "device,1", krev_svar=krev)
        except bc.COMM_ERRORS as e:
            return type(e).__name__
    sjekk("en enhet som ikke svarer blir ikke til en enhet uten objekter for den som spør hva den har",
          [asyncio.run(liste(False)), asyncio.run(liste(True))] == [[], "TimeoutError"])
    a = kall("/api/job/finnes-ikke/cancel", {})
    b = kall("/api/object/detail", {"address": "null", "objid": "analog-input,1"})
    c = kall("/api/device/schedules", {"address": "", "device_instance": 1})
    sjekk("ukjent jobb og noe som ikke er en adresse gir en setning tilbake", all(x.get("status") == "error" and len(x.get("error") or "") > 8 for x in (a, b, c)), str([a, b, c])[:200])
    # områder som ikke er områder, eller er for store til å spørres én og én
    svar = [kall("/api/scan", {"subnet": "10.1.2", "mode": "unicast_sweep"}), kall("/api/modbus/scan", {"subnet": "10.0.0.0/8"}), kall("/api/knx/scan", {"subnet": "99999999"}),
            kall("/api/mbus/scan", {"subnet": "10.0.0.0/8"}), kall("/api/annet/scan", {"subnet": "10.1.2.40-10"}), kall("/api/ping", {"subnet": "x"})]
    sjekk("et område som er skrevet feil eller er for stort sies med ord, og skanner ingenting", all(x.get("status") == "error" and "10." in (x.get("error") or "") for x in svar), str(svar)[:300])
    foer = len(kall("/api/sites")["sites"])
    kall("/api/sites", {"ranges": ["99999999"], "devices": [], "mode": "unicast_sweep"})
    sjekk("en skrivefeil i skannefeltet huskes ikke som et anlegg", len(kall("/api/sites")["sites"]) == foer)
    # på engelsk: alt modulene sier, som ikke går gjennom t()
    def tekst(n):
        if isinstance(n, ast.Constant) and isinstance(n.value, str):
            return n.value
        if isinstance(n, ast.JoinedStr):
            return "".join(x.value if isinstance(x, ast.Constant) else "x1" for x in n.values)
        return None
    mangler = []
    for f in ("nabe_mobil", "nabe_ur", "nabe_oppdater", "nabe_nyhetsbrev", "lokalnett", "bacnet_core", "nabu_fasit", "nabu_laert"):
        for n in ast.walk(ast.parse((HER / f"{f}.py").read_text(encoding="utf-8"))):
            k = [v for a_, v in zip(n.keys, n.values) if isinstance(a_, ast.Constant) and a_.value in nabe_engelsk.FELT] if isinstance(n, ast.Dict) else \
                [n.exc.args[0]] if isinstance(n, ast.Raise) and isinstance(n.exc, ast.Call) and n.exc.args else []
            for v in k:
                s = tekst(v)
                if s and len(s) > 3 and re.search(r"[a-zæøå]{3}", s) and s != "x1: x1" and nabe_engelsk.engelsk(s) == s:
                    mangler.append(f"{f}: {s[:60]}")
    sjekk("det modulene sier er galt finnes på engelsk", not mangler and nabe_engelsk.svar({"error": "Porten 8093 er opptatt eller kunne ikke åpnes.", "n": 1}) == {"error": "Port 8093 is taken or could not be opened.", "n": 1}, str(mangler)[:300])
    # navn gitt for hånd: mange på en gang, og en fil som aldri er halv
    with tempfile.TemporaryDirectory() as d:
        k, g = nmb.MapStore(d), nk.GroupStore(d)
        ids = [nmb.point_record(p)["objid"] for p in nmb.raw_points()[:20]]

        def en(i):
            k.edit_point("mb:9.9.9.9:502/1", ids[i], {"name": f"navn{i}"})
            g.edit_point("kx:9.9.9.9:3671", 1000 + i, {"name": f"navn{i}"})
            k.assign(f"mb:9.9.8.{i}:502/1", "x")
        traader = [threading.Thread(target=en, args=(i,)) for i in range(20)]
        for x in traader:
            x.start()
        for x in traader:
            x.join()
        egne = [len(next(iter(x._egne().values()))) for x in (k, g)]
        sjekk("navn og kart gitt til mange på en gang blir stående alle sammen", egne == [20, 20] and len(k.assignments()) == 21 and not list(Path(d).rglob("*.ny")), str(egne))


def ukjente_navn():
    """Et navn som ikke finnes, krasjer først den dagen linja kjøres. En glemt import i kortene til NABU lå slik til en kurs hadde
    fast settpunkt. Her slås hvert navn i hver fil opp mot det fila har."""
    import ast
    import builtins
    import symtable
    kjent, feil = set(dir(builtins)) | {"__file__", "__name__", "__doc__", "__conditional_annotations__", "__annotations__"}, []
    for f in sorted(HER.glob("*.py")):
        kode = f.read_text(encoding="utf-8")
        tab, tre = symtable.symtable(kode, f.name, "exec"), ast.parse(kode)
        har = {x.get_name() for x in tab.get_symbols() if x.is_assigned() or x.is_imported() or x.is_namespace()}
        har |= {n for x in ast.walk(tre) if isinstance(x, ast.Global) for n in x.names}
        if any(isinstance(x, ast.ImportFrom) and any(a.name == "*" for a in x.names) for x in ast.walk(tre)):
            continue
        ko = [tab]
        while ko:
            t = ko.pop()
            ko += t.get_children()
            feil += [f"{f.name}: {x.get_name()} i {t.get_name()}, linje {t.get_lineno()}" for x in t.get_symbols()
                     if x.is_referenced() and x.get_name() not in har | kjent and (x.is_global() if t is not tab else not x.is_assigned())]
    sjekk("koden: hvert navn som brukes, finnes", not feil, "; ".join(feil[:5]))


def forkjoersrett():
    """Den du venter på leses først, men bare på sitt eget kort og bare en stund. Går du fra den, står den ikke lenger foran noen."""
    kode = r'''
import asyncio, sys, time
sys.path.insert(0, sys.argv[1])
import server as s
A, B, bak = object(), object(), {"background": True}
async def slipper(kort, maks=.6):
    try: await asyncio.wait_for(s._gate_for(bak, kort)(), maks)
    except asyncio.TimeoutError: return False
    return True
async def main():
    foran = lambda: s._FORAN.__setitem__("j", (id(A), time.monotonic()))
    s.JOBS["j"] = {"status": "running", "background": False, "app": id(A)}
    foran(); samme, annet = await slipper(A), await slipper(B)
    s.FORRANG = .3; treg = await slipper(A, 2); s.FORRANG = 12.0
    foran(); r = s.job_demote("j"); forlatt = await slipper(A)
    p = s.job_promote("j"); igjen = await slipper(A)
    print("KO", samme, annet, treg, r["status"], forlatt, p["status"], igjen, s.job_demote("finnes-ikke")["status"])
asyncio.run(main())
'''
    with tempfile.TemporaryDirectory() as d:
        r = subprocess.run([sys.executable, "-c", kode, str(HER)], capture_output=True, text=True, encoding="utf-8", timeout=90, env={**os.environ, "NABE_DATA": d, "PYTHONUTF8": "1"})
    sjekk("lesing: en treg enhet du har åpnet holder bare igjen de andre på samme kort, bare en stund, og ikke når du har gått fra den",
          "KO False True True done True done False error" in r.stdout, (r.stdout + r.stderr)[-300:])


def utgivelsen():
    """Teksten på utgivelsen vises i oppdateringsvinduet i versjonene folk har. Der kunne vinduet ikke rulles, og knappen lå under kanten."""
    import lag_release as lr
    src = (HER / "js" / "nabe-start.js").read_text(encoding="utf-8")
    versjon = re.search(r'VERSJON = "([^"]+)"', (HER / "server.py").read_text(encoding="utf-8")).group(1)
    lang = [(f"Rettet: del {i} av noe gjorde feil når to ting skjedde samtidig. Så kommer det mer om hvorfor", f"Fixed: part {i} of something went wrong when two things happened at once. And then more about why") for i in range(14)]
    k = lr.korte(lang)
    sjekk("utgivelse: fjorten lange linjer blir til de få det er plass til, hele og uten forklaringen", 1 <= len(k) <= lr.MAKS_KORTE and all(nb.startswith("Rettet: del") and nb.endswith("samtidig") and en.endswith("at once") for nb, en in k), str(k)[:200])
    tekst = lr.notater(versjon, "2.0")
    synlig = [l[2:] for l in tekst.splitlines() if re.match(r"\s*[-*] ", l)]
    sjekk("utgivelse: det gamle oppdateringsvinduet får plass til teksten for denne versjonen", 1 <= len(synlig) <= lr.MAKS_KORTE and sum(-(-len(l) // lr.RADBREDDE) for l in synlig) <= lr.MAKS_RADER, f"{len(synlig)} linjer: {synlig[:3]}"[:200])
    sjekk("utgivelse: hele teksten står lenger nede på siden, og de korte linjene finnes på norsk også", tekst.count("\n+ ") >= len(lr._linjer(src, versjon)) and len(re.findall(r"(?m)^~ ", tekst)) == len(synlig), tekst[:200])


def start_samtidig():
    """To vinduer som åpnes samtidig ber begge om BACnet. Den andre skal finne den i gang, ikke få høre at et annet program har porten."""
    kode = r'''
import asyncio, sys
sys.path.insert(0, sys.argv[1])
import server as s
aapnet = []
async def falsk(local, *a, **k):
    if aapnet: raise OSError(10048, "opptatt")
    aapnet.append(local)
    await asyncio.sleep(0.05)
    s.state["app"], s.state["local_address"], s.state["primary"] = object(), local, "127.0.0.1"
    return s.state["app"], 0
s._open_app, s.port_naboer = falsk, lambda: []
async def main():
    b = s.StartBody(local_address="127.0.0.1/8:47899")
    svar = await asyncio.gather(*[s.start_proxy(b) for _ in range(3)])
    print("SVAR", sorted(x["status"] for x in svar), len(aapnet))
asyncio.run(main())
'''
    with tempfile.TemporaryDirectory() as d:
        env = {**os.environ, "NABE_DATA": d, "PYTHONUTF8": "1"}
        r = subprocess.run([sys.executable, "-c", kode, str(HER)], capture_output=True, text=True, encoding="utf-8", timeout=90, env=env)
    sjekk("oppstart: to som ber om BACnet samtidig får én tilkobling og ingen feil", "SVAR ['already-running', 'already-running', 'done'] 1" in r.stdout, (r.stdout + r.stderr)[-300:])


def anlegg_svarte():
    """Bak en VPN med full tunnel finnes ingen egen rute. Et anlegg som svarte på skannet for litt siden er likevel nåbart."""
    kode = r'''
import sys, time
sys.path.insert(0, sys.argv[1])
import server as s
s.list_interfaces = lambda: [{"interface": "VPN 1", "ip": "172.16.9.9", "prefix": 32, "cidr": "172.16.9.9/32"}]
s.rutetabell = lambda: []
s.SITES.clear()
s.SITES["10.20.30.1/24"] = {"ranges": ["10.20.30.1/24"], "sist": time.time() - 5, "enheter": [{"address": "10.20.30.10", "device_instance": 1210}]}
s.SITES["10.43.0.1/24"] = {"ranges": ["10.43.0.1/24"], "sist": time.time() - 9, "enheter": [{"address": "10.43.0.10", "device_instance": 1}]}
s._noter_enheter([{"address": "10.20.30.10"}], "172.16.9.9")
a = {x["key"]: x for x in s.anlegg_liste()["anlegg"]}
f, g = a["10.20.30.1/24"], a["10.43.0.1/24"]
print("NAABAR", bool(f["naabar"]), f["svarer"], (f["naabar"] or {}).get("interface"), "ANNET", bool(g["naabar"]))
s.HORT["10.20.30.10"] = time.time() - 900
f = {x["key"]: x for x in s.anlegg_liste()["anlegg"]}["10.20.30.1/24"]
print("GAMMELT", bool(f["naabar"]))
'''
    with tempfile.TemporaryDirectory() as d:
        p = subprocess.run([sys.executable, "-c", kode, str(HER)], capture_output=True, text=True, timeout=90,
                           env=dict(os.environ, NABE_DATA=d, PYTHONUTF8="1"))
    sjekk("anlegg: svarte nettopp bak full tunnel gir nåbar via kortet, ikke «ingen rute»",
          "NAABAR True True VPN 1 ANNET False" in p.stdout and "GAMMELT False" in p.stdout, p.stdout + p.stderr[-300:])
    js = (HER / "js" / "nabe-skann.js").read_text(encoding="utf-8")
    sjekk("anlegg: et anlegg med enhetene på skjermen vises aldri som grått i lista",
          "function anleggErApent" in js and "a.naabar || (her ?" in js)


def sok_motor():
    """The search itself: devices that lose every other question are found all the same, nobody else is asked, and an empty range is
    given up quickly. The devices here are a few lines of our own, on 127.0.1.x, so nothing on the real network is touched."""
    import heapq, random, select, socket, struct, threading
    import nabe_sok as sm
    rnd = random.Random(11)
    adr, slutt, spurt = [3, 4, 9, 17, 33, 61, 90, 120], threading.Event(), set()
    sok_ = {}
    for n in adr:
        s = sm._sokkel(f"127.0.1.{n}")
        s.close()
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.bind((f"127.0.1.{n}", 47808))
        s.setblocking(False)
        sok_[s] = n
    annen = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)          # one that is there, on the port next to the usual one
    annen.bind(("127.0.1.200", 47811))
    annen.setblocking(False)
    sok_[annen] = 200

    def tekst(t):
        b = b"\x00" + t.encode()
        return (bytes([0x75, len(b)]) if len(b) > 4 else bytes([0x70 | len(b)])) + b

    def enheter():
        ute, opp, dov = [], {n: (rnd.random() < .5, 0.0) for n in adr}, dict.fromkeys(adr, 0)
        opp[200] = (True, 1e12)
        while not slutt.is_set():
            for s in select.select(list(sok_), [], [], .01)[0]:
                n, naa = sok_[s], time.time()
                for _ in range(20):
                    try:
                        d, fra = s.recvfrom(1500)
                    except OSError:
                        break
                    ok, til = opp[n]
                    if naa > til:
                        opp[n] = (rnd.random() < .5, naa + rnd.uniform(.15, .6))
                        ok = opp[n][0]
                    if n in dov:                     # chance must not decide the test: nobody is deaf to more than nine in a row
                        dov[n] = 0 if ok else dov[n] + 1
                        ok = ok or dov[n] > 9
                    spurt.add("les liste" if d[:2] == b"\x81\x02" else (d[6], d[9] if d[6] == 0 else d[7]) if len(d) > 9 or (len(d) > 7 and d[6]) else d.hex())
                    if not ok or len(d) < 17 or d[6] != 0x00:
                        continue
                    inst = 5000 + n
                    v = {75: b"\xc4" + struct.pack(">I", (8 << 22) | inst), 77: tekst(f"OS{n:03d}"), 121: tekst("Beckhoff Automation GmbH"), 120: b"\x21\x0f"}.get(d[16])
                    if v:
                        heapq.heappush(ute, (naa + .05, len(ute) + naa, s, sm.ramme(b"\x01\x00\x30" + bytes([d[8], 0x0c, 0x0c]) + struct.pack(">I", (8 << 22) | inst) + bytes([0x19, d[16], 0x3e]) + v + b"\x3f"), fra))
            while ute and ute[0][0] <= time.time():
                _, _, s, b, fra = heapq.heappop(ute)
                try:
                    s.sendto(b, fra)
                except OSError:
                    pass
    traad = threading.Thread(target=enheter, daemon=True)
    traad.start()
    try:
        meldt = []
        t = time.time()
        r = sm.sok("127.0.0.1", [f"127.0.1.{n}" for n in range(1, 151)], meld=lambda x: meldt.append(len(x["funnet"])))
        f = r["funnet"]
        sjekk("søket: åtte enheter som taper annethvert spørsmål blir funnet, med navn og leverandør",
              sorted(int(a.rsplit(".", 1)[1]) for a in f) == adr and all(d.get("object_name") == f"OS{int(a.rsplit('.', 1)[1]):03d}" and d.get("device_instance") == 5000 + int(a.rsplit(".", 1)[1]) for a, d in f.items()),
              f"{len(f)} av 8 på {time.time() - t:.1f} s, {sorted(f)[:3]}")
        sjekk("søket: det sier fra underveis, ikke først når det er ferdig", any(0 < m < 8 for m in meldt) and meldt[-1] == 8, str(sorted(set(meldt))))
        # A confirmed request with service 12 is ReadProperty, an unconfirmed one with service 8 is Who-Is, and a BBMD is asked to read
        # its table. Nothing that writes, and nothing that asks for something to be done.
        sjekk("søket: bare spørsmål går ut (ReadProperty, Who-Is og les BBMD-tabell)", spurt <= {(0, 12), (0x10, 8), "les liste"} and (0, 12) in spurt, str(spurt))
        t = time.time()
        tom = sm.sok("127.0.0.1", [f"127.0.2.{n}" for n in range(1, 21)])
        sjekk("søket: et tomt område gis opp på noen sekunder", not tom["funnet"] and time.time() - t < 9, f"{time.time() - t:.1f} s")
        ap = sm.andre_porter("127.0.0.1", "127.0.1.200")
        sjekk("søket: en enhet på naboporten (47811) blir funnet", ap == {47811: 5200}, str(ap))
        rk = sm.rekkefolge([f"10.1.{a}.{b}" for a in range(8) for b in range(1, 255)], ["10.1.7.254"])
        sjekk("søket: kjente adresser først, så de adressene regulatorer pleier å ha i hvert nett", rk[0] == "10.1.7.254" and all(int(a.rsplit(".", 1)[1]) <= 60 for a in rk[1:400]) and len(rk) == 8 * 254, str(rk[:4]))
    finally:
        slutt.set()
        traad.join(2)
        for s in sok_:
            s.close()


def punktminne():
    """What a device has is remembered between visits, but only when it is known in full."""
    from nabe_punktminne import Punktminne, som_punkter
    with tempfile.TemporaryDirectory() as d:
        m = Punktminne(Path(d) / "p")
        p = [{"objid": "analog-input,1", "name": "360.001-RT401", "description": "Tilluft", "units": "degrees-celsius", "unit_symbol": "°C", "type": "analog-input", "instance": 1, "numeric": True, "value": 21.4, "status": ["fault"]},
             {"objid": "binary-value,2", "name": "360.001-JV401", "type": "binary-value", "instance": 2, "writable": True, "value": "active"}]
        ok = m.lagre("10.0.0.5", 1210, 7, 2, {"analog-input": 1, "binary-value": 1}, p, {"model-name": "CX", "device-time": "12:00"}, {"rpm": True, "x": None})
        h = m.hent("10.0.0.5", 1210)
        sjekk("punktminne: en enhet huskes med navn og enheter, uten verdier og uten klokke", ok and h["revisjon"] == 7 and [x["name"] for x in h["punkter"]] == ["360.001-RT401", "360.001-JV401"]
              and not any("value" in x or "status" in x for x in h["punkter"]) and "device-time" not in h["identitet"] and h["evner"] == {"rpm": True}, str(h)[:200])
        s = som_punkter(h)
        sjekk("punktminne: til skjermen sier punktene at verdien er på vei", all(x["value"] is None and x["unread"] and x["venter"] for x in s) and s[1]["writable"] is True, str(s[0]))
        sjekk("punktminne: en halv liste lagres ikke", not m.lagre("10.0.0.6", 1, 1, 2, {}, [p[0], {"objid": "analog-input,9"}]) and m.hent("10.0.0.6", 1) is None)
        sjekk("punktminne: samme adresse med en annen enhet på er en annen enhet", m.hent("10.0.0.5", 1211) is None)
        m.glem("10.0.0.5", 1210)
        sjekk("punktminne: glemmes når den blir bedt om det", m.hent("10.0.0.5", 1210) is None)


def kontakt_konto():
    """Who answers and who does not, over time: a lost packet is not a lost device, and one cable is one event, not thirteen."""
    from nabe_kontakt import Kontakt
    t0 = 1_800_000_000.0
    E = ([{"adr": f"10.0.0.{i}", "navn": f"434.{i:03d}", "gruppe": "A", "kort": "k1"} for i in range(1, 6)] + [{"adr": f"5:{i}", "navn": f"RC{i}", "gruppe": "A", "nett": "5", "kort": "k1"} for i in range(1, 9)]
         + [{"adr": f"10.9.0.{i}", "navn": f"B{i}", "gruppe": "B", "kort": "k1"} for i in range(1, 4)])
    K = Kontakt(None)
    K.folg(E, t0)
    klokke = [t0]

    def runde(borte=(), tap=(), treg=(), n=1):
        for _ in range(n):
            klokke[0] += 30
            K.samlet(klokke[0])
            for e in E:
                a = e["adr"]
                K.noter(a, a not in borte and a not in tap, 1800 if a in treg else 50, klokke[0])
        return K.status(klokke[0])
    s = runde(n=12)
    sjekk("kontakt: alle svarer, og ingenting blir sagt", all(x["s"] == "ok" for x in s.values()) and K.samlet(klokke[0]) == [])
    s = runde(tap=("10.0.0.2",))
    sjekk("kontakt: ett tapt spørsmål er ikke en tapt enhet", s["10.0.0.2"]["s"] != "borte", s["10.0.0.2"]["s"])
    runde(n=20)
    s = runde(borte=("10.0.0.2",), n=3)
    m = K.samlet(klokke[0])
    sjekk("kontakt: tre på rad er borte, og det er én hendelse", s["10.0.0.2"]["s"] == "borte" and [(x["hva"], x["id"]) for x in m] == [("enhet", "10.0.0.2")], str(m)[:200])
    hos = K.sjekk(klokke[0] + 5)
    K.funn(hos or "", "ping", klokke[0] + 6)
    m = K.samlet(klokke[0] + 6)
    sjekk("kontakt: en som er borte blir sett nærmere på én gang, og det den fortsatt svarer på står der",
          hos == "10.0.0.2" and K.sjekk(klokke[0] + 7) is None and m[0].get("annet") == "ping" and K.status(klokke[0] + 6)["10.0.0.2"].get("annet") == "ping", f"{hos} {m}"[:200])
    runde(n=30)
    runde(borte=tuple(f"5:{i}" for i in range(1, 9)), n=3)
    m = K.samlet(klokke[0])
    sjekk("kontakt: de bak en ruter har ingen egen adresse å spørre, og det som ble funnet er borte når enheten svarer igjen", K.sjekk(klokke[0] + 5) is None and K.enheter["10.0.0.2"].annet is None)
    sjekk("kontakt: åtte enheter bak samme ruter er ett nett som er borte", [(x["hva"], x["id"], x["antall"]) for x in m] == [("nett", "5", 8)], str(m)[:200])
    runde(n=30)
    runde(borte=tuple(e["adr"] for e in E), n=3)
    m = K.samlet(klokke[0])
    sjekk("kontakt: svarer ingen, er det kortet i PC-en det sies noe om", [(x["hva"], x["id"], x["antall"]) for x in m] == [("kort", "k1", 16)], str(m)[:200])
    s = runde(n=6)
    sjekk("kontakt: de er tilbake av seg selv", all(x["s"] == "ok" for x in s.values()) and K.samlet(klokke[0]) == [])
    for i in range(24):
        s = runde(tap=("10.0.0.4",) if i % 4 == 0 else ())
    sjekk("kontakt: en som faller ut hvert fjerde spørsmål er ustabil, ikke borte", s["10.0.0.4"]["s"] == "ustabil", s["10.0.0.4"]["s"])
    # The word has a memory. Without it a controller that loses every other answer changed its word two hundred times an hour, and the
    # window it lives behind blinked with it. A line that loses answers is one thing to say, and a line that is cut is another.
    def forloep(antall, tapt, sek, kutt=(0, 0), hvert=0):
        import random
        R, K, foer, skift, sagt = random.Random(7), Kontakt(None), {}, 0, []
        enh = [{"adr": f"10.1.0.{i}", "navn": f"E{i}", "gruppe": "A", "kort": "k1"} for i in range(antall)]
        K.folg(enh, t0)
        for s in range(sek):
            t = t0 + s
            for a in ([enh[0]["adr"]] if hvert and s % hvert == 0 else [] if hvert else K.forfall(t)):
                K.noter(a, not kutt[0] <= s < kutt[1] and R.random() >= tapt, 50, t)
            if s % 5:
                continue
            naa = {a: x["s"] for a, x in K.status(t).items()}
            skift += sum(1 for a in naa if s > 900 and foer.get(a) != naa[a])
            foer = naa
            sagt.append((s, [x["hva"] for x in K.samlet(t)], [x["hva"] for x in K.ujevne(t)]))
        return skift, sagt, foer
    en = [forloep(1, x, 4500, hvert=3)[0] for x in (.3, .5, .7)]
    sjekk("kontakt: en regulator som mister annethvert svar skifter ord noen få ganger i timen, ikke to hundre", max(en) <= 10, str(en))
    skift, sagt, _ = forloep(20, .6, 4500)
    sent = [x for x in sagt if x[0] > 1800]
    sjekk("kontakt: mister hele linja svar, er det linja som blir nevnt og ikke tjue enheter", skift <= 12 and all(x[2] == ["anlegg"] for x in sent) and sum(len(x[1]) for x in sent) <= .1 * len(sent), f"{skift} skift, {sum(len(x[1]) for x in sent)} av {len(sent)}, {sent[-1]}")
    _, sagt, slutt = forloep(12, .5, 3000, kutt=(2000, 2400))
    foerst = next((x[0] for x in sagt if x[0] > 2000 and x[1] == ["anlegg"]), 9999)
    sjekk("kontakt: blir ei slik linje brutt, sies det like fort som ellers", foerst <= 2150 and all(x[1] == ["anlegg"] for x in sagt if foerst <= x[0] < 2400) and "borte" not in slutt.values(), f"{foerst - 2000} s {slutt}"[:200])
    _, sagt, slutt = forloep(12, 0, 2400, kutt=(1200, 1800))
    i_kutt, etterpaa = [x[1] for x in sagt if 1330 < x[0] < 1800], [x[1] for x in sagt if x[0] > 1830]
    sjekk("kontakt: et brudd på linja er én beskjed så lenge det varer, og borte et halvt minutt etterpå", all(x == ["anlegg"] for x in i_kutt) and not any(etterpaa) and set(slutt.values()) == {"ok"}
          and max(len(x[1]) for x in sagt) == 1, f"{[x for x in i_kutt if x != ['anlegg']][:3]} {[x for x in etterpaa if x][:3]} {slutt}"[:300])
    # How much it asks: 400 devices, never more than three questions a second for all of them together
    stor = [{"adr": f"10.{i // 250}.0.{i % 250}", "gruppe": "S"} for i in range(400)]
    K = Kontakt(None)
    K.folg(stor, t0)
    t, n = t0, 0
    while t < t0 + 200:
        t += .1
        for a in K.forfall(t):
            n += 1
            K.noter(a, True, 40, t)
    sjekk("kontakt: 400 enheter gir aldri mer enn tre spørsmål i sekundet", 200 < n <= 610, f"{n} på 200 s")
    with tempfile.TemporaryDirectory() as d:
        K = Kontakt(d)
        K.folg(E, t0)
        t = t0
        for _ in range(5):
            t += 60
            for e in E:
                K.noter(e["adr"], e["adr"] != "5:1", 50, t)
        K.lagre(t)
        L = Kontakt(d)
        L.folg(E, t + 30)
        sjekk("kontakt: historien er der også etter en omstart", L.historie(t, 5) == K.historie(t, 5) and len(L.logg) == len(K.logg) == 1, str(list(L.logg))[:120])


def udp_ko():
    """One datagram that cannot be sent must not hold back those behind it, and a socket that is closed with something on its way out must let
    go of its port. Both on this PC only: from the loopback adapter there is no way to 192.0.2.1, so nothing leaves."""
    import socket
    import bacnet_core                                       # noqa: F401  (it is what puts asyncio right)

    class Mottar(asyncio.DatagramProtocol):
        def __init__(self):
            self.kom, self.feil = [], 0

        def datagram_received(self, data, _fra):
            self.kom.append(data)

        def error_received(self, _exc):
            self.feil += 1

    async def prov():
        loop = asyncio.get_running_loop()
        a, pa = await loop.create_datagram_endpoint(Mottar, local_addr=("127.0.0.1", 0))
        b, pb = await loop.create_datagram_endpoint(Mottar, local_addr=("127.0.0.1", 0))
        hit = b.get_extra_info("sockname")
        for i in range(4):
            a.sendto(b"x", ("192.0.2.1", 47808))
            a.sendto(b"%d" % i, hit)
        await asyncio.sleep(0.5)
        port = a.get_extra_info("sockname")[1]
        for _ in range(60):
            a.sendto(b"y" * 300, hit)
        a.close()
        await asyncio.sleep(0.5)
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.bind(("127.0.0.1", port))
            ledig = True
        except OSError:
            ledig = False
        finally:
            s.close()
            b.close()
        return [d for d in pb.kom if d[:1] != b"y"], pa.feil, ledig
    kom, feil, ledig = asyncio.run(prov())
    sjekk("nett: et anlegg det ikke finnes vei til, holder ikke igjen spørsmålene til det ved siden av", kom == [b"0", b"1", b"2", b"3"] and (feil == 4 or sys.platform != "win32"), f"{kom} {feil} feil")
    sjekk("nett: porten slippes når kortet lukkes midt i en lesing", ledig)


def folg_konto():
    """What the front page stands on is read round and round. The account of it, with times made up here: whose turn it is, which alarms
    stand and since when, and how much it asks for."""
    import nabe_folg as nf

    def dev(a, punkter=("b,1", "b,2", "a,1"), verdi=None, **mer):
        return {"adr": a, "navn": a, "gruppe": "G", "instans": 1, "punkter": list(punkter), "alarm": {"b,1": "active", "b,2": "inactive"},
                "ord": {"b,1": {"name": "JP401_Err"}}, "verdi": verdi or {"b,1": "inactive", "b,2": "active", "a,1": 20.0}, **mer}
    F = nf.Folg()
    F.sett([dev("A"), dev("B", verdi={"b,1": "active", "b,2": "active", "a,1": 1})], ["A", "B"], 1000.0)
    A = F.enheter["A"]
    sjekk("følger: en alarm som sto der da anlegget ble åpnet, får ikke noe klokkeslett", F.enheter["B"].inne["b,1"]["siden"] is None and not A.inne)
    stille = F.trengs(1000.0)
    F.endret(0, 1001.0)
    sjekk("følger: ingenting leses før noen spør, og ikke lenge etter at de har sluttet", not stille and F.trengs(1002.0) and not F.trengs(1001.0 + nf.BEHOV + 1))
    n0 = F.nr
    n = F.ta_imot("A", {"b,1": "active", "b,2": "active", "a,1": 20.0}, {"a,1": []}, 1020.0, 0.1, 2)
    r = F.endret(n0, 1021.0)
    sjekk("følger: en ny alarm vet når den ble sett og når den sist ikke var der, og bare det som er endret fortelles",
          n == 1 and A.inne["b,1"]["siden"] == 1020.0 and A.inne["b,1"]["etter"] == 1000.0 and list(r["verdier"]) == ["A"] and list(r["verdier"]["A"]) == ["b,1"], str(r)[:300])
    ikke_lest = F.ta_imot("A", {"a,1": 21}, {}, 1040.0) == 0 and "b,1" in A.inne
    F.ta_imot("A", {"b,1": "inactive"}, {}, 1060.0)
    a = F.alarmer(1061.0)
    sjekk("følger: det som ikke ble lest er ikke gått over, og det som er det står igjen med navn og tider",
          ikke_lest and [(b["objid"], b["siden"], b["til"], b["name"]) for b in a["borte"]] == [("b,1", 1020.0, 1060.0, "JP401_Err")] and [x["address"] for x in a["alarmer"]] == ["B"], str(a["borte"]))
    F.ta_imot("A", {"b,1": "active"}, {}, 1080.0)
    a = F.alarmer(1081.0)
    sjekk("følger: kommer den igjen, telles den", not a["borte"] and [x["ganger"] for x in a["alarmer"] if x["address"] == "A"] == [2])
    F.ta_imot("A", {"b,1": "inactive", "a,1": 3}, {"a,1": ["in-alarm"]}, 1100.0)
    flagg = list(A.inne) == ["a,1"]
    F.ta_imot("A", {"a,1": 3}, {"a,1": []}, 1120.0, hendelser=[{"objid": "z,9", "tilstand": "high-limit", "ukvittert": ["til unormal"], "kom": 900.0}, {"objid": "z,8", "tilstand": "normal"}])
    liste = list(A.inne) == ["z,9"] and A.inne["z,9"]["kom"] == 900.0
    F.ta_imot("A", {"a,1": 3}, {"a,1": []}, 1140.0, hendelser=None)
    staar = list(A.inne) == ["z,9"]
    F.ta_imot("A", {"a,1": 3}, {"a,1": []}, 1160.0, hendelser=[])
    sjekk("følger: alarmflagget og enhetens egen hendelsesliste teller, og en liste som ikke kom sletter ingenting", flagg and liste and staar and not A.inne, f"{flagg} {liste} {staar} {A.inne}")
    F.ta_imot("A", {}, {}, 1180.0)
    sjekk("følger: uten svar står tida, og det går lenger til neste gang", A.lest == 1160.0 and A.bom == 1 and F.mellom(A, 15) == 30)
    F.sett([dev("A", verdi={"b,1": "active"}, t=1150.0)], ["A"], 1200.0)
    sjekk("følger: det siden leste før runden, overstyrer den ikke, og det som lukkes slippes", not A.inne and list(F.enheter) == ["A"])
    # Some flag whatever is switched on. A start command is in alarm only when the run signal beside it says that nothing happens.
    K, alle = nf.Folg(), ["st,1", "st,2", "dr,2", "lys,1", "err,1", "ry,1"]
    gikk = {"st,1": "active", "st,2": "active", "dr,2": "active", "lys,1": "active", "err,1": 0, "ry,1": "inactive"}
    pk = {"adr": "K", "punkter": alle, "alarm": {"err,1": ">0"}, "verdi": dict(gikk), "flagg": {o: ["in-alarm"] for o in ("st,1", "st,2", "lys,1", "ry,1")}}
    K.sett([pk], ["K"], 1000.0)
    foer = sorted(K.enheter["K"].inne)
    K.sett([{**pk, "stille": {"st,1": [1], "st,2": [1, "st,2", "dr,2", "inactive"], "lys,1": [2]}, "mistro": True}], ["K"], 1001.0)
    e = K.enheter["K"]
    etter = sorted(e.inne)
    sjekk("følger: det som er flagget for å være slått på, er ingen alarm når siden har sagt det, og det fortelles ikke som gått over",
          foer == ["lys,1", "ry,1", "st,1", "st,2"] and etter == ["ry,1"] and not K.borte and K.alarmer(1002.0)["enheter"][0]["mistro"] is True, f"{foer} {etter}")
    K.ta_imot("K", {**gikk, "dr,2": "inactive", "err,1": 5}, {}, 1020.0)
    stopp = sorted(e.inne)
    K.ta_imot("K", {**gikk, "lys,1": "inactive"}, {}, 1040.0)
    sjekk("følger: startsignalet er i alarm når driftssignalet er borte, og en feil som er et tall teller når den ikke er null", stopp == ["err,1", "ry,1", "st,2"] and sorted(e.inne) == ["lys,1", "ry,1"], f"{stopp} {sorted(e.inne)}")
    # The common alarms of a unit stand with every one of its own: they step back while one of those is told of, and have not cleared for that.
    S_, alle = nf.Folg(), ["filter", "sum", "sumb"]
    pk = {"adr": "S", "punkter": alle, "alarm": {o: "active" for o in alle}, "summer": {"sum": 0, "sumb": 1}, "verdi": {o: "inactive" for o in alle}}
    S_.sett([pk], ["S"], 1000.0)
    S_.ta_imot("S", {"filter": "active", "sum": "active", "sumb": "active"}, {}, 1020.0)
    en, e = sorted(S_.enheter["S"].inne), S_.enheter["S"]
    S_.ta_imot("S", {"filter": "inactive", "sum": "active", "sumb": "active"}, {}, 1040.0)
    bare = sorted(e.inne)
    S_.ta_imot("S", {"filter": "active", "sum": "active", "sumb": "active"}, {}, 1060.0)
    sjekk("følger: ett tett filter er én alarm, og ikke tre", en == ["filter"] and bare == ["sumb"] and sorted(e.inne) == ["filter"] and [b["objid"] for b in S_.borte] == [], f"{en} {bare} {sorted(e.inne)} {list(S_.borte)}")
    # Thirty devices with three questions each: they are asked evenly, all as often, and no more in a second than is allowed.
    H, naa, tider = nf.Folg(), 0.0, []
    H.sett([dev(f"E{i}", punkter=[f"p,{j}" for j in range(70)]) for i in range(30)], [f"E{i}" for i in range(30)], 0.0)

    def gaa(til):
        nonlocal naa
        while naa < til:
            naa += 0.5
            x = H.neste(naa)
            if x:
                H.startet(x, naa)
                H.ta_imot(x, {"p,1": 1}, {}, naa, 0.1, 3)
                tider.append((naa, x))
    gaa(3 * H.runde())
    per = [sum(1 for t, _ in tider if k * 10 <= t < k * 10 + 10) for k in range(3, 9)]
    sjekk("følger: trafikken er jevn og holder seg under taket, og alle får like mye", max(per) <= 11 and min(per) >= 9 and {sum(1 for _, x in tider if x == f"E{i}") for i in range(30)} <= {2, 3, 4}, str(per))
    naa += 600
    t0 = naa
    gaa(t0 + H.runde() / 2 + 1)
    sjekk("følger: den som kommer tilbake etter en stund får alt lest fort", len({x for t, x in tider if t > t0}) == 30, str(len({x for t, x in tider if t > t0})))
    # The search in names, for the phone
    E = [("10.0.0.1", "434.001 Varmesentral", {"bi,1": {"name": "320.001-JP401_Err", "description": "Feil pumpe hovedstokk"}, "ai,1": {"name": "320.001-RT401", "description": "Temperatur tur"}}),
         ("10.0.0.2", "Romkontroll", {"ai,2": {"name": "360.001-A101-RT601", "description": "Temperatur resepsjon"}})]
    E.append(("10.0.0.3", "Kantine", {"ai,3": {"name": "360.004-RT501_PV"}, "bv,4": {"name": "360.004-JV401_D"}, "ai,5": {"name": "100501_3601_004_05_RTA05_AV"}, "av,6": {"name": "360.004-RT401_SP"}}))
    q = lambda s: [t_["objid"] for t_ in nf.finn(E, s)[0]]
    # Asked for by what it is, where nobody has written what it is: the tag says it
    sagt = (sorted(q("avtrekkstemperatur")), q("tilluftsvifte drift"), q("settpunkt tilluftstemperatur"), "bi,1" in q("pumpe feil"))
    sjekk("punktsøk: vanlige ord finner punkter som bare har en tagg, også med statens merking", sagt == (["ai,3", "ai,5"], ["bv,4"], ["av,6"], True), str(sagt))
    sjekk("punktsøk: tagg, ord, rom og enhet, med og uten skilletegn", q("jp401") == ["bi,1"] and q("320001 jp401") == ["bi,1"] and q("rom a101") == ["ai,2"] and q("varmesentral temperatur") == ["ai,1"] and q("finnes ikke") == [] and nf.finn(E, " ")[1] == 0,
          str([q("jp401"), q("320001 jp401"), q("rom a101"), q("varmesentral temperatur")]))


def folg_anlegg():
    """The same against a device that answers: a pump that fails and gets well again is told of as it does, without anybody reading the device
    once more, and nothing is followed that is not open."""
    ip, app = "127.0.0.8", []                    # not .7: NABE has had an adapter there since flere_kort()
    i_loop(lambda: app.append(lag_enhet(8, 9008, "SIM-FOLGES")))
    i_loop(lambda: app[0].add_object(BinaryInputObject(objectIdentifier=("binary-input", 6), objectName="320.001-JP401_Err", presentValue="inactive", polarity="normal",
                                                       description="Feil pumpe", statusFlags=[0, 0, 0, 0])))
    feil = app[0].get_object_name("320.001-JP401_Err")

    def til(hva, sek=20):
        slutt, d = time.time() + sek, {}
        while time.time() < slutt:
            d = kall("/api/alarmer")
            if hva(d):
                return d
            time.sleep(0.4)
        return d
    try:
        r = kall("/api/folg/sett", {"alle": [ip], "enheter": [{"adr": ip, "navn": "Prøveenhet", "gruppe": "Prøveanlegg", "instans": 9008, "punkter": ["binary-input,6", "analog-input,1"],
                                                                  "alarm": {"binary-input,6": "active"}, "ord": {"binary-input,6": {"name": "320.001-JP401_Err", "description": "Feil pumpe", "type": "binary-input"}},
                                                                  "verdi": {"binary-input,6": "inactive", "analog-input,1": 21.5}, "flagg": {}}]})
        sjekk("følger: siden forteller hva som er åpent", r.get("status") == "done" and r.get("fulgt") == 1 and r.get("punkter") == 2, str(r))
        nr = kall("/api/folg").get("nr")
        ro = til(lambda d: d["enheter"][0]["lest"] and not d["alarmer"], 3)
        t0 = time.time()
        i_loop(lambda: setattr(feil, "presentValue", "active"))
        inn = til(lambda d: d["alarmer"])
        endret = kall(f"/api/folg?etter={nr}").get("verdier", {}).get(ip, {})
        i_loop(lambda: setattr(feil, "presentValue", "inactive"))
        ut = til(lambda d: d["borte"])
        a = (inn.get("alarmer") or [{}])[0]
        sjekk("følger: en pumpe som feiler etter at anlegget ble åpnet, kommer fram av seg selv, med når", not ro["alarmer"] and a.get("name") == "320.001-JP401_Err" and t0 - 1 <= (a.get("siden") or 0) <= time.time()
              and (a.get("etter") or 0) <= t0 + 1 and list(endret) == ["binary-input,6"] and endret["binary-input,6"][0] == "active", f"{str(a)[:300]} {endret}")
        b = (ut.get("borte") or [{}])[0]
        sjekk("alarmer: når den går over, står den igjen med navn og hvor lenge den varte", not ut.get("alarmer") and b.get("name") == "320.001-JP401_Err" and b.get("til", 0) > b.get("siden", 9e12)
              and ut["enheter"][0]["navn"] == "Prøveenhet" and ut["enheter"][0]["gruppe"] == "Prøveanlegg", str(ut)[:400])
        s = kall("/api/punktsok?q=" + urllib.parse.quote("jp401 feil"))
        sjekk("punktsøk: finner i det som er åpent, og ingenting i en enhet NABE ikke kjenner", s.get("antall") == 1 and s["treff"][0]["address"] == ip and s["treff"][0]["enhet"] == "Prøveenhet"
              and kall("/api/punktsok?q=rt401&adr=127.0.0.99").get("treff") == [], str(s)[:300])
        kall("/api/folg/sett", {"alle": [], "enheter": []})
        sjekk("følger: når anlegget lukkes, følges ingenting", kall("/api/folg").get("enheter") == {} and kall("/api/alarmer").get("alarmer") == [])
    finally:
        i_loop(lambda: app[0].close())


def telefonside():
    """The phone page in a browser: signed in with the code, the alarm of the plant that is open, the sheet with the rest of the part, and the search."""
    ip = "127.0.0.6"
    navn = {"binary-input,5": ["320.001-JP401_Err", "Feil pumpe hovedstokk", "binary-input", "active"], "binary-input,6": ["320.001-JP401_D", "Drift pumpe hovedstokk", "binary-input", "inactive"],
            "analog-input,1": ["360.001-A101-RT601", "Romtemperatur resepsjon", "analog-input", 21.5]}
    kall("/api/punktsok?q=jp401&adr=" + ip)                    # asked for before it was read: what was known then is not to stand in the way of what is known now
    kall("/api/folg/sett", {"alle": [ip], "enheter": [{"adr": ip, "navn": "434.001 Varmesentral", "gruppe": "Prøveanlegg", "instans": 1, "punkter": list(navn), "alarm": {"binary-input,5": "active"},
                                                          "ord": {o: {"name": n[0], "description": n[1], "type": n[2], "unit_symbol": "°C" if n[2] == "analog-input" else ""} for o, n in navn.items()}, "verdi": {o: n[3] for o, n in navn.items()}, "flagg": {}}]})
    kode = kall("/api/mobil/start", {}).get("kode")
    try:
        n = Nettleser(9340)
    except FileNotFoundError:
        print("  --   ingen Chrome/Edge, telefonsiden prøves ikke i nettleser", flush=True)
        kall("/api/mobil/stopp", {})
        return
    try:
        feil = n.gaa(f"http://127.0.0.1:18093/m?k={kode}", 4)
        svar, kastet = n.regn("""(async () => { const vent = (f, ms = 9000) => new Promise((r) => { const t0 = Date.now(), t = setInterval(() => { let v; try { v = f(); } catch { v = null; } if (v || Date.now() - t0 > ms) { clearInterval(t); r(v || null); } }, 80); });
          const $$ = (q) => [...document.querySelectorAll(q)], ut = {};
          ut.faner = $$('#nav button').map((b) => b.dataset.t).join() === 'alarmer,verdier,enheter,mine' && S.tab === 'alarmer';
          const rad = await vent(() => document.querySelector('button.celle[data-al]')); ut.alarm = !!rad && /Feil pumpe hovedstokk/.test(rad.textContent) && /JP401/.test(rad.textContent) && document.getElementById('antAl').textContent === '1' && !document.getElementById('antAl').hidden;
          ut.folger = /Pr\u00f8veanlegg/.test(document.getElementById('alUnder').textContent); if (rad) rad.click();
          const s = await vent(() => document.querySelector('[data-sm]')); ut.ark = !document.getElementById('ark').hidden && !document.getElementById('arkAlarm').hidden && !!s && /JP401_D/.test(s.textContent); if (s) s.click();
          ut.sosken = !!(await vent(() => document.getElementById('arkTilbake'))) && S.apent.objid === 'binary-input,6'; document.getElementById('arkTilbake').click(); ut.tilbake = S.apent.objid === 'binary-input,5'; lukkArk();
          bytteTab('enheter'); await vent(() => document.getElementById('sok')); const f = document.getElementById('sok'); f.value = 'rom a101'; f.dispatchEvent(new Event('input')); const t = await vent(() => document.querySelector('button.celle[data-o]')); ut.sok = !!t && /A101-RT601/.test(t.textContent);
          f.value = ''; f.dispatchEvent(new Event('input')); ut.apent = !!(await vent(() => $$('[data-snar]').find((x) => /434.001/.test(x.textContent) && x.querySelector('.bj'))));
          ut.regel = erIAlarm({type: 'binary-input', name: '320.001-JP401_Err', value: 'active'}) && !erIAlarm({type: 'binary-input', name: '320.001-JP401_Err', value: 'inactive'}) && fmt(185047.2, {type: 'analog-input', sym: 'kWh'}).replace(/\\D/g, '') === '185047' && fmt('active', {type: 'binary-input', tilstander: ['Normal', 'Alarm']}) === 'Alarm';
          return ut; })()""")
        sjekk("telefonsiden starter i nettleseren uten JavaScript-feil", not feil and not kastet, "; ".join(feil[:3]) or kastet)
        sjekk("telefonsiden: alarmen, resten av delen, veien tilbake og søket virker", bool(svar) and all(svar.values()), json.dumps(svar))
    finally:
        n.lukk()
        kall("/api/mobil/stopp", {})
        kall("/api/folg/sett", {"alle": [], "enheter": []})


def mbus():
    """M-Bus: two telegrams from the standard's own examples, and a bus with nine meters, two of them on the same address and one on none."""
    import asyncio
    import nabe_mbus as mb
    from nabe_mbus_sim import Buss
    t = mb.les_telegram(bytes.fromhex("681F1F680802727856341224400107550000000313153100DA023B13018B60043718021816"))
    p = t["poster"]
    sjekk("mbus: eksempelet i standarden leses riktig (12,565 m³, 0,113 m³/h, 218,37 kWh)", t["nummer"] == "12345678" and t["medium"] == 7 and abs(p[0]["verdi"] - 12.565) < 1e-9 and p[0]["enhet"] == "m³"
          and p[1]["art"] == "maks" and abs(p[1]["verdi"] - .113) < 1e-9 and p[2]["enhet"] == "kWh" and abs(p[2]["verdi"] - 218.37) < 1e-9 and p[2]["tariff"] == 2, str(p)[:200])
    try:
        mb.les_telegram(bytes.fromhex("681F1F680802727856341224400107550000000313153100DA023B13018B60043718021916"))
        feil = False
    except mb.MBusFeil:
        feil = True
    sjekk("mbus: et telegram med feil kontrollsum blir ikke til tall", feil)

    async def kjor():
        b = Buss()
        port = await b.start()
        k = mb.MBusKlient("127.0.0.1", port)
        await k.koble()
        sett = []
        try:
            alle = await k.skann(range(1, 13), funnet=lambda m: sett.append(m["nummer"]))
            en = await k.les("1")
        finally:
            await k.lukk()
        # The converter is there, the wires are dead
        b.dod = True
        k2 = mb.MBusKlient("127.0.0.1", port)
        await k2.koble()
        try:
            noen = await k2.noen()
        finally:
            await k2.lukk()
            await b.stopp()
        return alle, en, sett, dict(b.sett), noen
    alle, en, meldt, spurt, noen = asyncio.run(kjor())
    nr = {m["nummer"] for m in alle}
    sjekk("mbus: alle ni målere blir funnet, også to på samme adresse og en uten", nr == {"68412207", "68412210", "50118834", "10044871", "10044905", "23117604", "11223344", "11229001", "71400093"} and len(meldt) == 9, str(sorted(nr)))
    P = {q["name"]: q for q in mb.punkter(en)}
    sjekk("mbus: en varmemåler gir energi, effekt, mengde og tur og retur med enheter BACnet kjenner", {q["units"] for q in P.values()} >= {"kilowatt-hours", "kilowatts", "cubic-meters", "degrees-celsius"}, str(sorted(P))[:200])
    sjekk("mbus: bare de tre rammene som spør går ut på bussen (er du der, velg, les)", set(spurt) <= {"nke", "velg", "ud2"}, str(spurt))
    sjekk("mbus: en død buss bak en levende omformer sies som det den er", noen is False)


def annet_utstyr():
    """Equipment that does not speak BACnet is told apart by one question each, in the maker's own language, and never more than that."""
    import asyncio, struct
    import nabe_annet as na
    gml = na.ADS_PORT, na.FOX_PORT, na.FOXS_PORT, na.UA_PORT
    na.ADS_PORT, na.FOX_PORT, na.FOXS_PORT, na.UA_PORT = 48797, 19010, 49010, 48300
    ads_spurt, fox_spurt = [], []

    class FalskAds(asyncio.DatagramProtocol):
        def connection_made(self, tr):
            self.tr = tr

        def datagram_received(self, d, fra):
            ads_spurt.append(struct.unpack_from("<I", d, 8)[0])
            merker = [(5, b"CX-4A2B10\0"), (4, struct.pack("<IIIII", 276, 7, 0, 0, 3) + bytes(256)), (3, bytes([2, 11]) + struct.pack("<H", 2301))]
            ut = b"\x03\x66\x14\x71" + bytes(4) + struct.pack("<I", 0x80000001) + bytes([5, 74, 43, 16, 1, 1]) + struct.pack("<H", 10000) + struct.pack("<I", len(merker))
            for m, v in merker:
                ut += struct.pack("<HH", m, len(v)) + v
            self.tr.sendto(ut, fra)

    async def falsk_fox(r, w):
        fox_spurt.append(await r.readuntil(b"};;"))
        w.write(b"fox a 0 -1 fox hello\n{\nfox.version=s:1.0.1\nid=i:1\nhostName=s:jace-tak\napp.name=s:Station\napp.version=s:4.13.2.18\nstation.name=s:Skolen_Nord\nbrandId=s:vykon\n};;\n")
        await w.drain()
        w.close()

    async def falsk_ua(r, w):
        h = await r.readexactly(8)
        await r.readexactly(struct.unpack("<I", h[4:])[0] - 8)
        w.write(b"ACKF" + struct.pack("<IIIIII", 28, 0, 65536, 65536, 0, 0))
        await w.drain()
        w.close()

    async def kjor():
        tr, _ = await asyncio.get_running_loop().create_datagram_endpoint(FalskAds, local_addr=("127.0.5.11", na.ADS_PORT))
        a, b = await asyncio.start_server(falsk_fox, "127.0.5.12", na.FOX_PORT), await asyncio.start_server(falsk_ua, "127.0.5.13", na.UA_PORT)
        try:
            return await na.hvem([f"127.0.5.{i}" for i in range(10, 24)], "127.0.0.1")
        finally:
            tr.close(); a.close(); b.close()
    try:
        u = asyncio.run(kjor())
    finally:
        na.ADS_PORT, na.FOX_PORT, na.FOXS_PORT, na.UA_PORT = gml
    ads, fox = (u.get("127.0.5.11") or [{}])[0], (u.get("127.0.5.12") or [{}])[0]
    sjekk("annet utstyr: en Beckhoff som ikke svarer på BACnet gir navn, NetId og versjon", ads.get("navn") == "CX-4A2B10" and ads.get("netid") == "5.74.43.16.1.1" and ads.get("versjon") == "2.11.2301", str(ads))
    sjekk("annet utstyr: en Niagara-stasjon gir navnet sitt og versjonen", fox.get("navn") == "Skolen_Nord" and fox.get("versjon") == "4.13.2.18", str(fox))
    sjekk("annet utstyr: OPC UA sies bare å være der, og resten er tomt", (u.get("127.0.5.13") or [{}])[0].get("slag") == "opcua" and len(u) == 3, str(sorted(u)))
    # Service 1 is identify. 3 reads, 4 writes, 5 is state: none of them can be made by this module.
    sjekk("annet utstyr: ADS blir bare spurt hvem den er, og Fox får bare hilsenen", set(ads_spurt) == {1} and all(x.startswith(b"fox a 1 -1 fox hello") and b"username" not in x for x in fox_spurt), f"{set(ads_spurt)} {len(fox_spurt)}")


def kjor_tester():
    s = kall("/api/start", {"local_address": "127.0.0.1/8"})
    sjekk("kobler til", s.get("status") == "done", s.get("local_address", s.get("error", "")))

    j = vent_jobb(kall("/api/scan", {"subnet": "127.0.0.2-4", "mode": "unicast_sweep",
                                      "thorough": False, "per_host_timeout": 1.0,
                                      "concurrency": 8})["job_id"])
    funnet = sorted(d["device_instance"] for d in (j.get("result") or {}).get("devices", []))
    sjekk("skann finner tre enheter", funnet == [9001, 9002, 9003], str(funnet))

    j = vent_jobb(kall("/api/device/points", {"address": "127.0.0.3", "device_instance": 9002})["job_id"])
    pts = (j.get("result") or {}).get("points", [])
    sjekk("leser punkter", len(pts) >= 3, f"{len(pts)} punkter")

    w = kall("/api/write", {"address": "127.0.0.3", "objid": "analog-value,1", "value": 23.5, "priority": 8})
    sjekk("skriver på prioritet 8", w.get("status") == "done", w.get("error", ""))

    mine = kall("/api/mine").get("overstyrt", [])
    sjekk("husker hva du har overstyrt", any(o["objid"] == "analog-value,1" and o["priority"] == 8 for o in mine),
          f"{len(mine)} i lista")

    p = kall("/api/poll", {"targets": {"127.0.0.3": ["analog-value,1", "analog-input,1"]}})
    verdi = (p.get("values") or {}).get("127.0.0.3", {}).get("analog-value,1")
    sjekk("live leser skrevet verdi", verdi == 23.5, str(verdi))

    # The bacpypes3 simulator answers a Null write with an error even though
    # it does release the slot, so the value is what decides.
    kall("/api/write", {"address": "127.0.0.3", "objid": "analog-value,1", "priority": 8, "release": True})
    time.sleep(0.5)
    p = kall("/api/poll", {"targets": {"127.0.0.3": ["analog-value,1"]}})
    verdi = (p.get("values") or {}).get("127.0.0.3", {}).get("analog-value,1")
    sjekk("frigir prioritet 8, tilbake på relinquish default", verdi == 21.0, str(verdi))

    a = kall("/api/device/alarms", {"address": "127.0.0.3"})
    sjekk("alarmspørring svarer", a.get("status") in ("done", "unsupported"), a.get("status", ""))

    ru = kall("/api/routers")
    sjekk("ruterspørring svarer", ru.get("status") == "done")

    d = kall("/api/diagnose", {"address": "127.0.0.2", "step": "bacnet"})
    sjekk("diagnose finner enheten", d.get("status") == "ok", d.get("detalj", ""))

    p = kall("/api/poll", {"targets": {"127.0.0.2": ["analog-input,1"]}})
    sjekk("live svarer med COV-telling", isinstance(p.get("cov"), int), f"cov={p.get('cov')}")
    cov_vakt()
    sommertid()
    systemer_husket()
    igang_protokoll()
    trafikklogg()
    modbus()
    knx()
    vakt_buss()
    modbus_exol()
    knx_gjetting()
    modbus_rtu()
    knx_lesefane()
    modbus_ledig()
    knx_monitor()
    knx_routing()
    protokoll_info()
    knx_linjer()
    ny_liste()
    modbus_import()
    redigering()
    fabrikk()
    flere_kort()
    simulator()
    ur_og_inn()
    udp_holdes_i_gang()
    oppdatering()
    nyhetsbrev()
    flagg()
    vakt()
    storm()
    regler_fil()
    punktlogg_fil()
    arbeidsliste_fil()
    laering_fil()
    lokal_fil()
    tilkobling()

    j = vent_jobb(kall("/api/scan", {"subnet": "127.0.0.5:47820", "mode": "bbmd", "timeout": 4})["job_id"])
    r = j.get("result") or {}
    sjekk("BBMD-modus registrerer og finner", r.get("bbmd_status") == 0 and r.get("count", 0) >= 1,
          f"status {r.get('bbmd_status')}, {r.get('count')} enheter, tabell {r.get('bdt')}")
    uten = [d.get("address") for d in r.get("devices") or [] if not d.get("object_name")]
    sjekk("Who-Is-funn får navn", bool(r.get("devices")) and not uten, f"uten navn: {uten}")

    # The search on start scans on its own; with the tunnel down it hears
    # nothing, and that must not wipe what the site is known to have.
    en = {"address": "10.9.9.9", "device_instance": 1, "object_name": "X"}
    kall("/api/sites", {"ranges": ["10.9.9.0/24"], "devices": [en]})
    tom = kall("/api/sites", {"ranges": ["10.9.9.0/24"], "devices": []})
    sjekk("et tomt skann sletter ikke enhetene anlegget husker",
          len((tom.get("site") or {}).get("enheter") or []) == 1, str((tom.get("site") or {}).get("enheter")))

    # English edition: no static text in index.html may stay Norwegian.
    import subprocess as _sp
    v = _sp.run(["node", str(Path(__file__).parent / "sprakvakt.js"), str(Path(__file__).parent)],
                capture_output=True, text=True, encoding="utf-8")
    sjekk("engelsk: all fast tekst i index.html er oversatt", v.returncode == 0, (v.stdout or "").strip()[:300])

    import base64, tempfile
    tmp = tempfile.mkdtemp(prefix="nabo-")
    r1 = kall("/api/lagre", {"mappe": tmp, "navn": "nabo.csv", "data": base64.b64encode(b"x").decode()})
    r2 = kall("/api/lagre", {"mappe": tmp, "navn": "../ut.csv", "data": "eA=="})
    sjekk("NABO lagrer i valgt mappe, aldri utenfor", r1.get("status") == "done"
          and Path(r1.get("sti", "")).is_file() and r2.get("status") == "error", f"{r1} / {r2}")

    # The bog module: locked until the code is given, then builds a file that passes its own checks.
    import io as _io, zipfile as _zf
    import nabo_bog as _nb
    rader = [[("BacnetNetwork;Anl;Dev.1;360.001.JV401.Start;4;5;0;;0;0=Stopp|1=Start;Vifte start;Interval|00:05:00;;;;;;;;;;;;;;;;;;;;;;;;;;;;").split(";")[i] if i < 30 else "" for i in range(34)],
             ("BacnetNetwork;Anl;Dev.1;360.001.RT401.MV;0;1;21.5;celsius;1;;Temperatur;;;;;;;;;;;;;;;;;;;;;;;;;;;;").split(";")[:34],
             ("BacnetNetwork;Anl;Dev.1;360.001.JV401.Feil;3;2;;;0;0=Normal|1=Alarm;Feil;;1;Feil vifte;Anl 360.001-JV401;;;;;;;;;;;;;;;;;;;;;;;;;").split(";")[:34]]
    rader = [(x + [""] * 34)[:34] for x in rader]
    bs = {"enheter": [{"navn": "Dev.1", "instans": 1, "rader": rader}], "valg": {"profil": False}, "anlegg": "Anl"}
    b1 = kall("/api/nabo/bog/lag", dict(bs, token=""))
    b2 = kall("/api/nabo/bog/laas", {"kode": "feil"})
    b3 = kall("/api/nabo/bog/laas", {"kode": "selvtest-kode"})
    tok = b3.get("token", "")
    b4 = kall("/api/nabo/bog/lag", dict(bs, token=tok))
    sjekk("bog: låst uten kode, feil kode avvises, riktig kode åpner",
          b1.get("error") == "laast" and b2.get("status") == "error" and b3.get("status") == "done" and len(tok) > 20, f"{b1} {b2}")
    xml_ = b""
    if b4.get("status") == "done":
        xml_ = _zf.ZipFile(_io.BytesIO(base64.b64decode(b4["data"]))).read("file.xml")
    sjekk("bog: fila er en zip med file.xml som består egen kontroll",
          b4.get("status") == "done" and b4.get("kontroll") == [] and b"BacnetPointDeviceExt" in xml_, str(b4.get("kontroll")) + str(b4.get("error")))
    sjekk("bog: ingen fallback, logg er på, skrivbare punkter er Writable",
          b"fallback" not in xml_ and b'n="enabled" v="true"' in xml_ and b"c:BooleanWritable" in xml_ and b"c:NumericPoint" in xml_, "")
    sjekk("bog: alarmklasse og logg for merkede punkter", b4.get("rapport", {}).get("logger", 0) >= 1 and b4.get("rapport", {}).get("alarmer") == 1, str(b4.get("rapport")))
    sjekk("bog: slot-navn escapes som i Niagara", _nb.slot("360.001") == "$3360$2e001" and _nb.slot("Åpen") == "$c5pen" and _nb.slot("A B") == "A$20B", "")
    kilde_ = "".join((Path(__file__).parent / f).read_text(encoding="utf-8") for f in ("nabo_bog.py", "js/nabo-bog.js"))
    sjekk("bog: koden står ikke i klartekst, bare som saltet hash", len(_nb._HASH) == 64 and len(_nb._SALT) == 32 and _nb._SLAG in ("pbkdf2", "scrypt") and not re.search(r"(kode|passord|password|code)\s*=\s*[\"'][^\"']+[\"']", kilde_, re.I), "")
    import nabu_px as _nx
    _sb = lambda h: "SB501" if tuple(h[-2:]) == ("320", "012") else None
    sjekk("nabu: stasjonsoppsett, komponent som mappe og resten som slot, enkeltsignal i Diverse, prefikset beholdes",
          _nx.stasjon_deler("A.320.031.A109.RT603.SP") == (["A", "320", "031", "A109"], "RT603_SP")
          and _nx.stasjon_deler("360.001.JV40.Start") == (["360", "001", "JV40"], "Start")
          and _nx.stasjon_deler("A.320.010.RT01") == (["A", "320", "010", "Diverse"], "RT01")
          and _nx.stasjon_deler("B.320.012.Utekomp.X1", _sb) == (["B", "320", "012", "SB501"], "Utekomp_X1")
          and _nx.stasjon_deler("A.360.001.SK402.502.KMD") == (["A", "360", "001", "SK402_502"], "KMD")
          and _nx.stasjon_deler("A.SYSTEM.Reboot") == (["A", "SYSTEM"], "Reboot")
          and _nx.stasjon_deler("Hallo.Verden") == (["Hallo"], "Verden"), "")
    # Views by the import tool's rules: by the letters, and by the words in the description where letters are not enough.
    _kv = lambda n, b_="", i3=False: [f.rsplit("/", 1)[-1] for _, f in _nb.komponent_visninger(n, b_, i3)]
    sjekk("nabu: komponentbilder etter navn og beskrivelse",
          _kv("JP401") == ["pump_single.px"] and _kv("JP401_JP") == ["pump_double.px"] and _kv("JV401") == ["fan_single.px"]
          and _kv("SB401", "varmebatteri", True) == ["coil_heating_water.px"] and _kv("SB401", "kjølebatteri", True) == ["coil_cool_water.px"]
          and _kv("LX401", "roterende varmegjenvinner", True) == ["heatexchanger.px"]
          and _kv("SB501", "radiatorkurs") == ["valve_radiator.px", "valve_radiator_utek.px", "valve_radiator_settings.px", "valve_radiator_schedule.px"]
          and _kv("SYSTEM", "", True) == ["view_360_settings.px", "view_360_settings_utek.px"] and _kv("XS401") == [], str(_kv("SB501", "radiatorkurs")))
    import nabu_kilder as _nk
    _gml = _nk.modul_filer
    try:
        _nk.modul_filer = lambda: {"px/beckhoff/TC2/view/system/ventilation/view_360_settings_settings.px",
                                    "px/beckhoff/TC2/view/system/ventilation/view_360_settings_utek.px", "px/beckhoff/TC2/view/equipment/valve.px"}
        _mv = [_nb.modul_vis_fil(f) for f in ("system/ventilation/view_360_settings.px", "equipment/valve.px", "equipment/finnes_ikke.px")]
        _nk.modul_filer = lambda: set()
        _mv.append(_nb.modul_vis_fil("equipment/finnes_ikke.px"))
    finally:
        _nk.modul_filer = _gml
    sjekk("nabu: visning modulen ikke har byttes med nærmeste navn eller droppes", _mv == [
        "system/ventilation/view_360_settings_settings.px", "equipment/valve.px", None, "equipment/finnes_ikke.px"], str(_mv))
    import nabu_modul as _nm
    _b = "slot:/Drivers/N/D/points/$3360/$3001"
    _pl = _nm._Plant(_b, {_b, _b + "/Diverse", _b + "/Diverse/RT41", _b + "/JV41", _b + "/SYSTEM", _b + "/SYSTEM/yAktMod"}, "slot:/Drivers/N/D")
    _mal = {"navn": "t", "fil": None, "xml": '<px version="1.0" media="hx:HxPxMedia"><content><CanvasPane viewSize="400,200">'
            '<BoundLabel layout="0,0,200,20" text="360.009 | Ventilasjonsaggregat Bygg Q"/>'
            '<PxInclude layout="10,10,60,90" ord="module://m/px/a/inc_O.px" variables="slotPath=s:slot$3aDiverse$2fRT401"/>'
            '<PxInclude layout="80,10,60,90" ord="module://m/px/a/inc_V.px" variables="slotPath=s:slot$3aJV401"/>'
            '<PxInclude layout="150,10,60,90" ord="module://m/px/a/inc_O.px" variables="slotPath=s:slot$3aDiverse$2fRT999"/>'
            '<BoundLabel layout="0,100,90,20"><BoundLabelBinding ord="slot:SYSTEM/yAktMod"/></BoundLabel>'
            '<BoundLabel layout="0,130,90,20"><BoundLabelBinding ord="slot:SYSTEM/Borte"/></BoundLabel>'
            '</CanvasPane></content></px>'}
    _t = _nm.tilpass(_mal, _pl, "360.001", "px/Bygg/X") or {}
    _x = _t.get("xml", "")
    sjekk("nabu: malen kobles om med relative stier, RT401 finner RT41, det anlegget mangler tas bort",
          _t.get("funnet") == 3 and "RT999" not in _x and "slot$3aDiverse$2fRT41" in _x and "slot$3aJV41" in _x
          and 'ord="slot:SYSTEM/yAktMod"' in _x and ("SYSTEM/Borte" not in _x or 'visible="false"' in _x)
          and 'text="360.001 | Ventilasjonsaggregat"' in _x, _x[-700:])
    # the rule book, the names in the picture, the lists: what does not need the module on the machine
    import nabu_regler as _nr
    _k = lambda k_, t_="": (_nr.kjenn(k_, t_) or _nr.regel("frekvens")).id
    sjekk("nabu: regelboka kjenner utstyret på ordene først og koden etterpå",
          [_k("RT501", "Bakketemperatur snøsmelt"), _k("DI8001", "Overtidsur Forlenget drift"), _k("RY401", "Røykføler tilluft"), _k("RY601", "Luftkvalitet CO2"), _k("IE001"), _k("FO41", "Kalkulert gjenvinningsgrad varmegjenvinner"),
           _k("RT05", "Romtemperatur"), _k("JP401", "Sirkulasjonspumpe"), _k("LB001", "Pådrag tørrkjøler"), _k("OE001", "Energimåler MWh"), _k("RN001", "Lekkasje teknisk rom")]
          == ["bakkefoler", "overtid", "roykdetektor", "co2", "elkjel", "gjenvinner", "romfoler", "pumpe", "torrkjoler", "energimaler", "lekkasje"], "")
    import nabu_tilpass as _nt
    sjekk("nabu: et bilde som spør om et navn komponenten ikke har, får det som betyr det samme",
          [_nt.finn("SB_AU", {"SB_AO", "SB_Auto"}, "SB"), _nt.finn("Feil", {"JP_Feil", "SB_AU"}, "JP"), _nt.finn("FrostFare", {"Frostfare"}), _nt.finn("TurTemp", {"RT4", "RT5"}), _nt.finn("Feil", {"JP_Feil"}, "SB"), _nt.finn("SpHoy", {"SP1", "SP2"})]
          == ["SB_AO", "JP_Feil", "Frostfare", "RT4", None, "SP2"], "")
    _hr = [[""] * 34 for _ in range(7)]
    for _r, (_s, _d) in zip(_hr, (("320.012.SB501.AM", ""), ("320.012.SB501.MAN", ""), ("320.012.SB501.Utekomp_X1", ""), ("320.010.JP41/JP42.S2", ""), ("360.001.RY40.A", "Røykføler"), ("563.101.SK401_POS", ""), ("360.001.A139.C", "Varmepådrag"))):
        _r[3], _r[10] = _s, _d
    _nx.harmoniser(_hr)
    sjekk("nabu: slotnavn rettes slik modulens bilder leser dem", [_r[3] for _r in _hr] == ["320.012.SB501.SB_Auto", "320.012.SB501.SB_Manuell", "320.012.SB501.Utekomp_X1", "320.010.JP41/JP42.StartB", "360.001.Diverse.RY40", "563.101.SK4_POS", "360.001.A139.C"], str([_r[3] for _r in _hr]))
    # one plant writes its location in three ways, and leaves it out on some controllers: it is still one folder
    _rad = lambda s_, d_="", t_="3": ["N", "Bygg", "OU1", s_, t_, "1", "", "", "", "", d_] + [""] * 23
    _sp = {"enheter": [{"navn": "OU1", "rader": [_rad("+_21_AB.320.001.JP401.C", t_="0") for _ in range(12)] + [_rad("+[21]AB.320.001.JP401.S") for _ in range(12)]},
                       {"navn": "OU2", "rader": [_rad("360.003_SK403.VOL", t_="0"), _rad("360.003.SYSTEM.KMD.HB"), _rad("563.10110.Rom.RT601.PV", "Romtemperatur", "0"), _rad("563.10110.Rom.VARME.C", t_="0"), _rad("563.10110.Rom.RT601.SPK", t_="0")]}],
           "anlegg": "Bygg", "valg": {"oppsett": "stasjon", "standard": True}}
    _st = [[r_[3] for r_ in e_["rader"]] for e_ in _nx.standardiser(_sp, _nx.analyser(_sp))]
    sjekk("nabu: stedskoden blir én mappe, også der den er skrevet annerledes eller mangler", {re.sub(r"_\d+$", "", x_) for x_ in _st[0]} == {"+[21]AB.320.001.JP401.C", "+[21]AB.320.001.JP401.S"} and len(set(_st[0])) == 24 and _st[1][0] == "+[21]AB.360.003.SK403.VOL" and _st[1][1].startswith("+[21]AB.360.003.SYSTEM."), str(_st[1]))
    sjekk("nabu: et rom får navnene modulens rombilder leser", _st[1][2:] == ["+[21]AB.563.10110.Rom.RT601_PV", "+[21]AB.563.10110.Rom.SB601_C", "+[21]AB.563.10110.Rom.SPK"], str(_st[1][2:]))
    _sp["valg"]["prefiks"] = ""
    sjekk("nabu: stedskoden settes ikke på når brukeren sier nei", _nx.standardiser(_sp, _nx.analyser(_sp))[1]["rader"][0][3] == "360.003.SK403.VOL", "")
    sjekk("nabu: et navn skrevet som en setning blir komponent og signal", [_nx._setning(x_) for x_ in ("BUS1.360101.JP401 Drift pumpe varmebatteri", "360.101.RT401 Temperatur tilluft", "360.101.JP401.Drift")] == ["BUS1.360.101.JP401.D", "360.101.RT401.PV", None], str(_nx._setning("BUS1.360101.JP401 Drift pumpe varmebatteri")))
    sjekk("nabu: et punkt uten tilstandstekst får den anleggene bruker", [_nb.vanlig_tekst(*x_) for x_ in (("Boolean", "JP_Feil", "Sirkulasjonspumpe pumpefeil", False), ("Boolean", "S", "Start gjenvinner", False), ("Boolean", "QT", "Frostvakt", True), ("Enum", "AM", "auto-/manuell vender", False), ("Enum", "X", "", False))]
          == [[(0, "Normal"), (1, "Feil")], [(0, "Av"), (1, "På")], [(0, "Normal"), (1, "Alarm")], [(1, "Av"), (2, "Manuell"), (3, "Auto")], []], "")
    _b0, _kj = "/Drivers/Net/OU1/points/$3360/$3001", set()
    for _o in ("JV40/C", "SYSTEM/Vender", "IK001_S"):
        _p = _b0 + "/" + _o
        while _p.count("/") > 3 and _p not in _kj:
            _kj.add(_p); _p = _p.rsplit("/", 1)[0]
    _ry = _nt.rydd('<px version="1.0"><content><CanvasPane><BoundLabel layout="0,0,1,1"><BoundLabelBinding ord="slot:JV40/C"/></BoundLabel><BoundLabel layout="1,0,1,1"><BoundLabelBinding ord="slot:SYSTEM/Borte"/></BoundLabel>'
                   '<ImageButton><ActionBinding ord="slot:SYSTEM/Vender/Set"/></ImageButton><Label text="a"><PopupBinding ord="slot:device"/></Label><PxInclude variables="slotPathA=s:slot$3aJV40$2fFeil|slotPathPopup=s:slot$3aIK001"/></CanvasPane></content></px>', _b0, _kj)
    sjekk("nabu: et bilde spør aldri etter noe som ikke finnes", "Borte" not in _ry and "JV40/C" in _ry and "Vender/set" in _ry and "slotPathA=s:slot$3aNA" in _ry and "slotPathPopup=s:slot$3aIK001_S" in _ry and 'ord="slot:../../.."' in _ry, _ry[-600:])
    import nabu_hjem as _nh
    _vm = _nh._via_mor('<a ord="slot:JP401"/><b ord="slot:../$3031/RT401"/><c variables="p=s:slot$3aRT401$2fPV|q=s:slot$3aNA"/><d ord="slot:"/>', "$3030")
    sjekk("nabu: et bilde for flere kurser leser likt fra hver av mappene", _vm == '<a ord="slot:../$3030/JP401"/><b ord="slot:../$3031/RT401"/><c variables="p=s:slot$3a$2e$2e$2f$243030$2fRT401$2fPV|q=s:slot$3aNA"/><d ord="slot:../$3030"/>', _vm)
    _dl = _nh._mapper_vist('<c variables="p=s:slot$3a$2e$2e$2f$243030$2fRT401$2fPV"/>', "/Drivers/Net/OU1/points/$3320/$3031")
    sjekk("nabu: bildet vet hvilke mapper det viser", "/Drivers/Net/OU1/points/$3320/$3030" in _dl, str(_dl))
    import nabu_tabell as _nl
    sjekk("nabu: romsignaler havner i riktig kolonne", [_nl._rolle(*x_) for x_ in (("RT04_PV", "Romtemperatur", "num"), ("RT04_SPK", "Arbeidende settpunkt", "num"), ("RT04_SP", "Settpunkt dag", "num"), ("SB12_AO", "Varmepådrag", "num"), ("RY06_PV", "Luftkvalitet", "num"), ("SQ401_POS", "", "num"), ("KMD", "Vender", "enum"))]
          == ["RT", "RT_WSP", "RT_SP", "SB_Gn", "RY", "SQ4_POS", None], "")
    _tt = _nx.tolk_tag("V320_001.IK001_Al")
    sjekk("nabu: V320_001 er system 320.001 i én mappe", (_tt["system"], _tt["nr"], _tt["komp"], _tt["slot"]) == ("320", "001", "IK001", "Al"), str(_tt))
    import nabu_samlesys as _ns
    sjekk("nabu: kursen heter det beskrivelsen sier", [_ns._navn("Alarmsignal pumpe gulvvarme sekundær"), _ns._navn("Driftsignal pumpe ventilasjon")] == ["Gulvvarme sekundær", "Ventilasjonskurs"], str(_ns._navn("Driftsignal pumpe ventilasjon")))
    # the folder of the building under Hjem, a bog of its own
    _hs = {"enheter": [{"navn": "OU1", "rader": [_rad("320.001.RT901.PV", "Utetemperatur", "0")]}], "valg": {}, "anlegg": "Bygg 1"}
    _hb = _nh.hjembog(_hs, _nx.analyser(_hs), {n_: 1 for n_ in ("Hjemside.px", "Topologi.px", "Tekniske_Signaler/Innstillinger_Utelys.px", "Tekniske_Signaler/TekniskeSignaler.px", "Tekniske_Signaler/TekniskeSignaler_2.px", "Planbilder/Plan_2.px", "Planbilder/plan_rom.px", "360/360_001.px")})
    _hx = _nx.nb_xml(_hb).decode("utf-8")
    sjekk("nabu: bygget får mappa si under Hjem, med tekniske signaler foran innstillingene", not _nb.valider(_hb) and re.findall(r'pxFile" t="b:Ord" v="file:\^px/Bygg/Bygg 1/([^"]+)', _hx)[:3] == ["Hjemside.px", "Topologi.px", "Tekniske_Signaler/TekniskeSignaler.px"]
          and 'n="Plan$202"' not in _hx and "Romregulering" in _hx and "Utetemperatur" in _hx and "360_001" not in _hx and "plan_rom" not in _hx and _nh.hjembog(_hs, _nx.analyser(_hs), {}) == b"", _hx[-1500:])
    import nabu_rediger as _ne
    _px = '<?xml version="1.0"?><px version="1.0"><content><CanvasPane viewSize="800,600"><Label layout="10,10,60,20" text="JP401"/></CanvasPane></content></px>'
    _nk0 = next(k_ for k_ in _ne.bruk(_px, [])[1] if "JP401" in k_)
    _e1 = _ne.bruk(_px, [{"k": _nk0, "a": {"layout": "50.0,60.0,60.0,20.0", "onclick": "alert(1)"}}])
    sjekk("nabu: det som flyttes i bildet, flyttes i fila, og bare kjente felt slipper inn", 'layout="50.0,60.0,60.0,20.0"' in _e1[0] and "onclick" not in _e1[0] and _e1[2] == 1, _e1[0][-300:])
    # tags that do not say straight out where the point belongs
    import nabu_tagg as _ng
    __import__("nabu_laert")._sti = lambda: Path(__file__).parent / "finnes-ikke" / "laert.json"      # what this machine has learned is no part of the test
    def _rd(s_, d_="", i_=1, t_="0"):
        r_ = _rad(s_, d_, t_); r_[5] = str(i_); return r_
    _plan = [_rd(f"05.{n_:02d}.SQ401.Akt.Max", f"+05.{n_:02d}=360.001-SQ401 Rom 05-{n_:02d} VAV-spjeld tilluft", n_) for n_ in range(10, 32)] + [
        _rd("sRom.34.SQ401.SP", "Rom 10-34 VAV-spjeld tilluft", 90), _rd("05.40_til.45.SQ501.SP", "Rom 05-40 til 45 Grenspjeld avtrekk", 91),
        _rd("05.10_til.12.SQ401.Akt.Max", "Rom 05-10 til 12 Grenspjeld tilluft", 92), _rd("SYSTEM.OU001.AL", "Fellesfeil", 93)]
    _lo, _en = _ng.les_om({"enheter": [{"navn": "OU1", "rader": _plan}]})
    _lt = [r_[3] for r_ in _lo["enheter"][0]["rader"]]
    sjekk("nabu: rom skrevet som plan og nummer får sin mappe per plan", _lt[0] == "564.Plan_5.05_10.SQ401.Akt_Max" and _lt[-4:] == ["564.Plan_10.10_34.SQ401.SP", "564.Plan_5.05_40.SQ501.SP", "564.Plan_5.05_10_til_12.SQ401.Akt_Max", "SYSTEM.OU001.AL"]
          and _nx.stasjon_deler(_lt[0]) == (["564", "Plan_5", "05_10", "SQ401"], "Akt_Max") and len(_en) == 25, str(_lt[-4:]))
    _lo, _ = _ng.les_om({"enheter": [{"navn": f"Agg_36000{n_}", "rader": [_rd("360.001.JV401.S"), _rd("360.001.RT401.PV")]} for n_ in (1, 2, 3, 4)]})
    sjekk("nabu: et kopiert aggregat får nummeret enheten heter", [e_["rader"][0][3] for e_ in _lo["enheter"]] == [f"360.00{n_}.JV401.S" for n_ in (1, 2, 3, 4)], str([e_["rader"][0][3] for e_ in _lo["enheter"]]))
    _lo, _ = _ng.les_om({"enheter": [{"navn": "OU1", "rader": [_rd("BUS1.360101.JP401 Drift pumpe"), _rd("$3434.014.OU001.HB"), _rd("310.001.RT401.PV", "RT502 Temperaturføler Målt verdi", 1), _rd("310.001.RT401.PV", "RT401 Temperaturføler", 2)]
                                      + [_rd(f"563.20002.Rom.{s_}", "", 10 * n_ + i_) for n_ in (1, 2) for i_, s_ in enumerate(("RT601.PV", "RT601.SP", "VARME.C"))]}]})
    _lt = [r_[3] for r_ in _lo["enheter"][0]["rader"]]
    sjekk("nabu: bussen foran, $34 for sifferet 4 og like tagger leses ut av resten", _lt[:4] == ["360.101.JP401 Drift pumpe", "434.014.OU001.HB", "310.001.RT502.PV", "310.001.RT401.PV"]
          and _lt[4:] == [f"563.20002_{n_}.Rom.{s_}" for n_ in (1, 2) for s_ in ("RT601.PV", "RT601.SP", "VARME.C")], str(_lt))
    # a program that puts a letter in front of the number, keeps the meter's alarm beside the meter, and says with SD2T how a point is to be treated
    _lo, _ = _ng.les_om({"enheter": [{"navn": "OU1", "rader": [_rd("s310001.RF401.Total", "SD0T Total", 1), _rd("s310001.RF401.AktDag", "SD0T Forbruk", 2), _rd("s310001.RF401_VannforbrukAlarm", "SD20 Lekkasje", 3, "3"), _rd("s310001.RF401Forbruk.L_T", "Snitt", 4),
                                      _rd("s320001.JP401_402.StartA", "SD00 Start", 5, "4"), _rd("s370002.RT601_223", "SD3T RT601 Temperatur Rom 223", 6), _rd("s370002.RT401", "RT401 Turtemperatur", 7)]}]})
    _lr = _lo["enheter"][0]["rader"]
    sjekk("nabu: s310001 er 310.001, og det som hører til en måler ligger hos måleren", [r_[3] for r_ in _lr] == ["310.001.RF401.Total", "310.001.RF401.AktDag", "310.001.RF401.VannforbrukAlarm", "310.001.RF401.Forbruk_L_T", "320.001.JP401_402.StartA", "370.002.r223.RT601", "370.002.RT401"], str([r_[3] for r_ in _lr]))
    sjekk("nabu: SD-koden setter alarmprioritet og logg, og blir borte fra teksten", [(r_[10], r_[12], bool(r_[11])) for r_ in _lr[:6]] == [("Total", "", True), ("Forbruk", "", True), ("Lekkasje", "2", False), ("Snitt", "", False), ("Start", "", False), ("RT601 Temperatur Rom 223", "3", True)], str([(r_[10], r_[12], r_[11]) for r_ in _lr]))
    _hr = [_rd("320.002.SB401.AM", "", 1, "19"), _rd("320.002.SB401.BO", "", 2, "4"), _rd("320.002.SB501.AM", "", 3, "19"), _rd("320.002.SB501.AO", "", 4, "1"), _rd("310.001.JP501.DR", "", 5, "3"), _rd("310.001.JP501.Start", "", 6, "4"),
           _rd("320.003.SB401.AM", "", 7, "19"), _rd("320.003.SB401.Utekomp_X1", "", 8), _rd("360.001.JV401.Start", "", 9, "4"), _rd("360.001.Diverse.XS401", "Sikkerhetsbryter", 10, "3")]
    _nx.harmoniser(_hr)
    sjekk("nabu: en ventil beholder navnene sine til den har en kurve, og bryteren til en vifte står hos vifta", [r_[3].split(".", 2)[-1] for r_ in _hr] == ["SB401.AM", "SB401.BO", "SB501.AM", "SB501.AO", "JP501.Drift", "JP501.Start", "SB401.SB_Auto", "SB401.Utekomp_X1", "JV401.Start", "JV401.XS"], str([r_[3] for r_ in _hr]))
    # what the tags of eighteen buildings taught: numbers in five digits, dampers of a branch, blocks without a name, a building part that is left out
    def _lt_av(l_, navn_="OU1", **v_):
        return [r_[3] for r_ in _ng.les_om({"enheter": [{"navn": navn_, "rader": [_rd(t_, b_, i_, "0") for i_, (t_, b_) in enumerate(l_, 1)]}], "valg": v_})[0]["enheter"][0]["rader"]]
    _l5 = _lt_av([("36008.SYSTEM.SysVender", ""), ("36008.JV401.Start", ""), ("36008.JV401.Feil", ""), ("36008.RT400", ""), ("32002.RADKURS.SP", ""), ("32002.RT400", ""), ("32002.RADKURS.Man", "")])
    _l6 = _lt_av([("32001.RT601", "Rom 32001"), ("32001.RY601", ""), ("32001.SB601", "")])
    sjekk("nabu: 36008 er 360.08, og et rom med fem siffer er fortsatt et rom", _l5 == ["360.08.SYSTEM.SysVender", "360.08.JV401.Start", "360.08.JV401.Feil", "360.08.RT400", "320.02.RADKURS.SP", "320.02.RT400", "320.02.RADKURS.Man"] and _l6[0] == "32001.RT601", str(_l5 + _l6))
    _l5 = _lt_av([(f"gren02_10.SQ40{n_}.SpjldPos", "") for n_ in (1, 2, 3)] + [("SQ401.02_10.PID.SP", "Settpunkt"), ("SQ401.02_10.PID.rI", "Integrasjonstid"), ("Etg2MaxTilPosi", ""), ("SQ401.03_10.PID.SP", ""), ("SQ401.03_22.PID.SP", "")])
    sjekk("nabu: grenspjeldene står samlet under planet, og rommet er med der planet har flere", _l5 == [f"564.Plan_2.Grenspjeld.SQ40{n_}.SpjldPos" for n_ in (1, 2, 3)] + ["564.Plan_2.Grenspjeld.SQ401.SP", "SQ401.02_10.PID.rI", "564.Plan_2.Grenspjeld.Optimiser_aggregat.MaxTilPosi", "564.Plan_3.Grenspjeld.03_10_SQ401.SP", "564.Plan_3.Grenspjeld.03_22_SQ401.SP"], str(_l5))
    _l5 = _lt_av([("310.01.JP401.BI_10170", "JP401 Auto T"), ("310.01.SYSTEM.AV_11104", "X1"), ("OU1.MV_11826", "310.001 RT901 Følerfeil"), ("XQ112.EM24.Data.VA.L1", ""), ("563.201.A201.RT601_PV", ""), ("563.201.RB601", "Bevegelsesensor Rom A201"), *((f"563.001.Adr.{n_}.{s_}", "") for n_ in (1, 2, 3) for s_ in ("Com", "Freeze"))])
    sjekk("nabu: et punkt uten navn får det teksten sier, og 21 like ting får hver sin mappe", _l5[:6] == ["310.01.JP401.Auto T", "310.01.SYSTEM.Utekomp_X1", "310.01.Diverse.RT901 Følerfeil", "XQ112.EM24.Data.VA_L1", "563.201.A201.RT601_PV", "563.201.A201.RB601_D"] and _l5[6] == "563.001.Adr_1.Com" and _l5[-1] == "563.001.Adr_3.Freeze", str(_l5))
    _l5 = [r_[3] for r_ in _ng.les_om({"enheter": [{"navn": "OU1", "rader": [_rd("360.01.SYSTEM.KaInntak", "Spjeld inntak", 1, "4"), _rd("360.01.SYSTEM.KaInntak", "Spjeld inntak", 0, "4"), _rd("360.02.SYSTEM.KaInntak", "Spjeld inntak", 5, "4")]}]})[0]["enheter"][0]["rader"]]
    sjekk("nabu: to inntaksspjeld på samme aggregat er ett på inntaket og ett på avkastet", _l5 == ["360.01.SYSTEM.KaAvtrekk", "360.01.SYSTEM.KaInntak", "360.02.SYSTEM.KaInntak"], str(_l5))
    _l5 = _lt_av([("B210.312.202.RH001", ""), ("B210.312.203.RH001", ""), ("B210.312.204.RH001", ""), ("360.005.RT401", "")], "X_B210_434001"), _lt_av([(f"bF2.361.RT40{n_}", "") for n_ in range(1, 8)], "X_F2_434006")
    sjekk("nabu: bygningsdelen og nummeret som mangler i taggen, hentes fra navnet på enheten", _l5[0][-1] == "B210.360.005.RT401" and _l5[1][0] == "bF2.361.006.RT401", str(_l5))
    _l5 = _nx.analyser({"enheter": [{"navn": "OU1", "rader": [_rd("365.201.JV401.Start"), _rd("365.201.LV401.C"), _rd("322.001.JP401.Start"), _rd("361.002.RT401.PV"), _rd("332.001.XX001.Al")]}]})["systemer"]
    sjekk("nabu: 365 med vifte er ventilasjon og 322 er varme, og nummeret står som det er", {(x_["id"], x_["system"], x_["nummer"]) for x_ in _l5} == {("365.201", "360", "365"), ("322.001", "320", "322"), ("361.002", "361", "361"), ("332.001", "332", "332")}, str([(x_["id"], x_["system"]) for x_ in _l5]))
    # what has been put in place once is put in place the same way again: a product with fixed controls, learned from a station
    import nabu_laert as _nle
    import tempfile as _tfl
    with _tfl.TemporaryDirectory() as _ld:
        _gsti, _nle._sti = _nle._sti, lambda: Path(_ld) / "laert.json"
        try:
            _pk = [("VB", "SetPHeat", "1"), ("VB", "ValveHeat", "2"), ("SYSTEM", "Mode", "3"), ("JV401", "Speed", "4"), ("Diverse", "RT401", "5"), ("Diverse", "RT501", "6"), ("Diverse", "ExtraA", "7")]
            _xe = lambda n_, lev_, mod_, sys_: (f'<p n="{n_}" h="1" t="bac:BacnetDevice"><p n="config"><p n="vendorName" v="{lev_}"/><p n="modelName" v="{mod_}"/></p><p n="points" h="2"><p n="$3365" h="3"><p n="$3{sys_}" h="4">'
                                                + "".join(f'<p n="{m_}" h="5"><p n="{s_}" h="6" t="c:NumericPoint"><p n="proxyExt" h="7"><p n="objectId" v="analogValue:{i_}"/></p><p n="btgPath" v="{s_}"/><p n="description" v="Tekst {s_}"/></p></p>' for m_, s_, i_ in _pk) + "</p></p></p></p>")
            _xb = ('<bajaObjectGraph><p m="b=baja" t="b:UnrestrictedFolder"><p n="BacnetNetwork" h="1" m="bac=bacnet" t="bac:BacnetNetwork"><p n="Bygg_A" h="1" t="b:Folder">'
                   + _xe("A1", "Fabrikk AB", "XK-12 ver 4.1.2", 201) + _xe("A2", "Fabrikk AB", "XK-12 ver 4.1.2", 202) + _xe("P1", "Beckhoff Automation GmbH", "TwinCAT", 203) + "</p></p></p></bajaObjectGraph>").encode()
            _ls = _nle.laer(_xb, "stasjon")
            sjekk("nabu: en stasjon lærer bort produktene som har fast automatikk, ikke undersentralene", [(x_["navn"], x_["enheter"], x_["fra"]) for x_ in _ls["produkter"]] == [("Fabrikk XK-12", 2, ["Bygg A"])], str(_ls))
            _rr = [_rd(s_, "", int(i_), "2") for _, s_, i_ in _pk] + [_rd("Ukjent", "", 99, "2")]
            _en = {"navn": "Agg_365203", "modell": "Fabrikk AB XK-12", "rader": _rr}
            _lo, _ = _ng.les_om({"enheter": [_en]})
            _sti = ["/".join([*_nx.stasjon_deler(r_[3])[0], _nx.stasjon_deler(r_[3])[1]]) for r_ in _lo["enheter"][0]["rader"]]
            sjekk("nabu: neste enhet av samme slag legges likt, med nummeret fra navnet og teksten med", _sti[:4] == ["365/203/VB/SetPHeat", "365/203/VB/ValveHeat", "365/203/SYSTEM/Mode", "365/203/JV401/Speed"] and _sti[-1] == "365/203/Diverse/Ukjent" and _lo["enheter"][0]["rader"][0][10] == "Tekst SetPHeat"
                  and _lo["_aggregat"][0]["laert"] is True and _lo["_aggregat"][0]["system"] == "365.203", str(_sti))
            _lo, _ = _ng.les_om({"enheter": [_en], "valg": {"aggregat": {"Agg_365203": {"laert": False}}}})
            sjekk("nabu: brukeren kan si at en enhet skal følge taggene likevel", _lo["enheter"][0]["rader"][0][3] == "SetPHeat" and _lo["_aggregat"][0]["laert"] is False, str(_lo["_aggregat"]))
            sjekk("nabu: samme objektnumre på et annet fabrikat er ikke det samme", _nle.finn({"navn": "X", "modell": "Annen maskin", "rader": [_rd(f"Noe{i_}", "Helt annet", i_, "2") for i_ in range(1, 8)]}) is None and _nle.finn(dict(_en, modell="Beckhoff TwinCAT")) is None)
            sjekk("nabu: det som er lært kan glemmes", not _nle.glem("Fabrikk XK-12")["produkter"] and not _ng.les_om({"enheter": [_en]})[0].get("_aggregat"))
            _fe = ""
            try:
                _nle.laer(b"PK\x03\x04 tull", "x")
            except ValueError as e_:
                _fe = str(e_)
            sjekk("nabu: en ødelagt eksport sies fra om, uten å stoppe noe", bool(_fe), _fe)
        finally:
            _nle._sti = _gsti
    # units with controls of their own: two thousand objects in English, known by their numbers
    import nabu_gold as _go
    _ty = {v_: k_ for k_, v_ in _go.TYPE.items()}
    _nrf = [(n_, k_) for (t_, n_), (k_, _, _) in _go.TABELL.items() if (m_ := re.fullmatch(r"(\d+):(\d+)", k_)) and (t_ != "3" or int(n_) != 500 + 15 * (int(m_[1]) - 1) + int(m_[2]))]
    sjekk("nabu: alarm g:n på et GOLD-aggregat er alltid objekt 500 + 15(g-1) + n, og ingen to punkter har samme plass", not _nrf and len({x_[1] for x_ in _go.TABELL.values()}) == len(_go.TABELL) > 160, str(_nrf[:5]))
    def _goldraa(mer_=()):
        return [_rd(f"Alarm {k_} something" if ":" in k_ else f"Point {n_}", "AL_Triggered02" if ":" in k_ else k_, n_, t_) for (t_, n_), (k_, _, _) in _go.TABELL.items()] + [_rd(x_, "", n_, "2") for n_, x_ in mer_]
    for _r in (_gr := _goldraa([(4001, "Season heat start value"), (4002, "ReCO2 set point")])):
        if (_r[4], _r[5]) == ("0", "105"): _r[6] = "99.9"
    _gs = {"enheter": [{"navn": "XX_36003", "rader": [list(r_) for r_ in _gr]}, {"navn": "GOLD", "rader": [list(r_) for r_ in _gr]}]}
    _lo, _ = _ng.les_om(_gs)
    _g1, _g2 = ({(r_[4], r_[5]): r_ for r_ in e_["rader"]} for e_ in _lo["enheter"])
    sjekk("nabu: et GOLD-aggregat kjennes igjen, nummeret kommer fra navnet på enheten, og ellers sies det at det er gjettet", [(a_["system"], a_["gjettet"], a_["med"], a_["av"]) for a_ in _lo["_aggregat"]] == [("360.003", False, len(_go.TABELL), len(_go.TABELL) + 2), ("360.001", True, len(_go.TABELL), len(_go.TABELL) + 2)], str(_lo.get("_aggregat")))
    sjekk("nabu: punktene på aggregatet får mappe, norsk tekst, tilstander og alarm", _g1[("0", "64")][3] == "360.003.Diverse.RT40" and _g1[("0", "64")][10] == "Tilluftstemperatur" and _g1[("3", "536")][3] == "360.003.LV400.Valve monitoring trip" and _g1[("3", "536")][12] == "2"
          and _g1[("19", "793")][9].startswith("1=Auto|2=Totalstopp") and "roterende" in _g1[("0", "105")][10] and _g1[("3", "38")][12] == "", str(_g1[("0", "64")][:12]))
    _lo, _ = _ng.les_om(dict(_gs, valg={"aggregat": {"GOLD": {"system": "360.012", "alle": True}, "tull": 3}}))
    sjekk("nabu: brukeren bestemmer nummeret, og kan ta med alt aggregatet har", (_a2 := _lo["_aggregat"][1])["system"] == "360.012" and _a2["med"] == len(_go.TABELL) + 2 and not _a2["gjettet"] and any(r_[3].startswith("360.012.Alle.") for r_ in _lo["enheter"][1]["rader"]), str(_a2))
    sjekk("nabu: en vanlig undersentral er ikke et GOLD-aggregat", _go.kjenn([_rd(f"360.001.RT4{n_:02d}.PV", "Temperatur", n_) for n_ in range(300)]) == "" and _go.kjenn([]) == "")
    # what a hand-made list can hold, and what Niagara refuses a whole file for
    _va = _nb.vask({"enheter": [{"navn": None, "instans": "abc", "rader": [["N", "", "", "360.001.JV401.S\x01", 3.0, " 7 "], [], None, [None] * 34, ["", "", "", "..", "0", "1"], ["", "", "", "a.b", "0", "99999999"]]}, "tull"], "valg": {"bilder": [], "sys": {"x": 1}}})
    sjekk("nabu: en liste med hull og rare tegn vaskes, og det som ikke blir med blir sagt", _va["enheter"][0]["navn"] == "Enhet" and _va["enheter"][0]["instans"] is None and [r_[3:6] for r_ in _va["enheter"][0]["rader"]] == [["360.001.JV401.S", "3", "7"]]
          and len(_va["_vasket"]) == 2 and _va["valg"] == {"sys": {}}, str(_va)[:500])
    sjekk("nabu: navn begynner på en bokstav, og visningsnavn skrives slik Niagara leser dem", [_nb.slot(x_) for x_ in ("_a", "a_b", "3a", "", "æ")] == ["$5fa", "a_b", "$33a", "$5f", "$e6"]
          and _nb.namemap_v("a=b;c\\d{100%}$") == "a\\=b\\;c\\\\d\\{100%%\\}$" and "&#x1f" not in _nb.xml("a\U0001f600b"), _nb.namemap_v("a=b;c\\d{100%}$"))
    import io as _io, zipfile as _zf
    def _bogzip(x_):
        b_ = _io.BytesIO()
        with _zf.ZipFile(b_, "w") as z_:
            z_.writestr("file.xml", x_)
        return b_.getvalue()
    _bx = ('<bajaObjectGraph><p m="b=baja" t="b:UnrestrictedFolder"><p n="_feil" h="1" t="b:Folder"/><p n="D" h="2" m="bac=bacnet" t="bac:BacnetDevice"><p n="points" h="3"><p n="P" h="4"><p n="proxyExt" h="5"><p n="objectId" v="analogInput:1"/></p><p n="description" v="a&#x1;b"/></p></p></p></p></bajaObjectGraph>')
    import nabu_fasit as _nfa
    try:
        _nfa.les(b"PK tull"); _nfe = ""
    except ValueError as _e:
        _nfe = str(_e)
    sjekk("nabu: et navn Niagara ikke godtar stoppes, og en eksport med styretegn i leses likevel", _nb.valider(_bogzip(_bx.replace("&#x1;", ""))) == ["Ugyldig navn: _feil"] and _nfa.les(_bogzip(_bx))["enheter"][0]["punkter"][0]["sti"] == ["P"] and "ikke hel" in _nfe, _nfe)
    sjekk("nabu: ingen strek er skrevet på en måte Niagara ikke leser", not re.search(r'pen=\\?"[\d.]+ *\[', "".join(p_.read_text(encoding="utf-8") for p_ in Path(__file__).parent.glob("nabu_*.py"))), "")
    sjekk("nabu: et bilde ber ikke om filer fra anlegget malen kom fra", _nt._HEL_INC.sub(_nt._uten_alt, '<a/><PxInclude ord="file:^px/Felles/x.px" variables="a=b"/><PxInclude ord="file:^px/Bygg/T/y.px"/>') == '<a/><PxInclude ord="file:^px/Bygg/T/y.px"/>', "")
    sjekk("nabu: tekst måles og kortes til det den har plass til", 60 < _nm.tekst_px("Settpunkt") < 72 or 40 < _nm.tekst_px("Settpunkt") < 72 and _nm.tekst_px(_nm.kort_tekst("En lang beskrivelse av et punkt", 90)) <= 92 and _nm.kort_tekst("Kort", 90) == "Kort", str(_nm.tekst_px("Settpunkt")))
    _ts = _nx.Tegning(760, 900, "Liste")
    _nl._med_seksjoner(_ts, "<px>", [(f"Plan {n_}", 150, f"<s{n_}/>") for n_ in range(1, 5)], "</px>")
    _si = _nl.i_sider(_ts, "Liste/Liste.px", "px/Bygg/T")
    sjekk("nabu: en lang liste blir flere sider med lenker mellom seg", list(_si) == ["Liste/Liste.px", "Liste/Liste_2.px", "Liste/Liste_3.px", "Liste/Liste_4.px"] and "<s2/>" in _si["Liste/Liste_2.px"].xml and "<s1/>" not in _si["Liste/Liste_2.px"].xml
          and _si["Liste/Liste_2.px"].xml.count("hyperlink=") == 3, str(list(_si)))
    import nabu_teknisk as _nq
    _tm = [(_nq.tema(*x_) or _nq.Tema("-", "-")).navn for x_ in (("320", "RT601", "Bakkeføler nord"), ("360", "LI900", "Startsignal VK inntaksrist vent."), ("-", "KL001", "Utelys fasade vender"), ("542", "OS001", "Brannsentral feil"),
                                                               ("432", "XX001", "Isolasjonsovervåkning alarm"), ("320", "OE001", "Energimåler feil"), ("360", "JV401", "Tilluftsvifte feil"), ("360", "RY401", "Røykdetektor tilluft"), ("310", "QH601", "Lekkasje teknisk rom"))]
    sjekk("nabu: det ingen bilder tegner havner i sin seksjon i tekniske signaler", _tm == ["Snøsmelt", "Varmekabler", "Utelys", "Brannsentral", "Isolasjonsovervåkning", "Feil på målere og vakuumutskillere", "-", "-", "Lekkasje"], str(_tm))
    # rooms: a damper that is open or shut and somebody being there stand by the room, and the page has no column nobody fills
    sjekk("nabu: en tekst sier hvilke rom den gjelder, og hva signalet er", _nl.rom_i_tekst("Endebryter tilluftspjeld Rom C123/C124") == ["C123", "C124"] and _nl.rom_i_tekst("VAV-enhet Rom A159/026") == ["A159", "A026"] and not _nl.rom_i_tekst("Romtemperatur")
          and [_nl._digital(x_) for x_ in ("Endebryter tilluftspjeld Rom C1", "Endebryter avtrekkspjeld Rom C1", "Bevegelsesensor Rom C1", "Brannspjeld endebryter", "Åpne spjeld Rom C1")] == ["DT", "DA", "PIR", None, None], "")
    _kx = '<px><content><CanvasPane viewSize="300.0,20.0">\n  <Label layout="0.0,0.0,300.0,9.0" text="Gruppe"/>\n  <!-- b -->\n  <BoundLabel layout="100.0,0.0,100.0,20.0" text="B"><BoundLabelBinding ord="$(b)"/></BoundLabel>\n  <!-- c -->\n  <Label layout="200.0,0.0,100.0,20.0" text="C"/>\n  <Line geom="0.0,19.0 300.0,19.0"/>\n</CanvasPane></content></px>'
    _ky = _nl._uten_kolonner(_kx, [(100.0, 200.0)])
    sjekk("nabu: en kolonne ingen fyller tas ut, og resten rykker sammen", 'viewSize="200.0,' in _ky and "$(b)" not in _ky and "<!-- b -->" not in _ky and "<!-- c -->" in _ky and 'layout="100.0,0.0,100.0,20.0" text="C"' in _ky and 'geom="0.0,19.0 200.0,19.0"' in _ky and 'layout="0.0,0.0,200.0,9.0"' in _ky, _ky)
    _rr = lambda sti_, b_="", t_="3", kl_="": ["N", "T", "OU1", sti_, t_, str(next(_tell)), "", "", "", "", b_, "", kl_] + [""] * 21
    _tell = iter(range(1, 9999))
    _rs = {"enheter": [{"navn": "OU1", "rader": [q_ for n_ in (123, 124, 125) for q_ in (_rr(f"C.563.C{n_}.RT601.MV", "Romtemperatur", "0"), _rr(f"C.563.C{n_}.RT601.SP", "Settpunkt romtemperatur", "2"), _rr(f"C.563.C{n_}.SB601.C", "Pådrag varme", "1"))]
                        + [_rr("CDE.36.01.7KX1.D1", "Bevegelsesensor Rom C123/C124"), _rr("CDE.36.01.7KX1.D2", "Endebryter tilluftspjeld Rom C123/C124"), _rr("CDE.36.01.7KX1.D3", "Endebryter avtrekkspjeld Rom C123/C124"), _rr("CDE.36.01.7KX1.Tvangsstyring", "1=Av 2=På 3=Auto", "19"),
                           _rr("CDE.36.01.7KX1.S1", "Åpne spjeld Rom C123/C124", "4"), _rr("CDE.36.01.7KX1.S1_AL", "Spjeldposisjon ikke oppnådd innen tidsgrense", "5", "1"), _rr("DE.744.001.UP901.AM", "Utelys 1=Av 2=Man 3=Auto", "19"), _rr("DE.744.001.UP901.BO", "Utelys", "4"),
                           _rr("DE.744.001.UP901.LysAvKl", "Utelys av kl tt.mm med offset", "2"), _rr("DE.744.001.UP901.LysPaaKl", "Utelys paa kl tt.mm med offset", "2"), _rr("DE.744.001.UP901.OffsetOpp", "Utelys av offset fra soloppgang", "2"), _rr("A.744.001.K36.BO", "Utelys Blokk A", "4", "3"),
                           *(_rr(f"C.320.001.OE501.{s_}", f"Energimåler. Gulvvarme nord - {b_}", t_) for s_, b_, t_ in (("Energy", "Total energi", "2"), ("Power", "Effekt", "2"), ("TurTemp", "Turtemperatur", "2"), ("ReturTemp", "Returtemperatur", "2"), ("Err", "Feil", "3")))]}],
           "anlegg": "T", "valg": {"bilder": {"teknisk": True}, "romnavn": {"C|C123": "Klasserom"}}}
    _rf = _nx.forhand(_rs)
    _ra, _rp = _nx._SIST["an"], _nx._SIST["spec"]
    _st = _nl.spjeldstyringer(_rp, _ra)
    sjekk("nabu: spjeldstyringen leses med rom, vender og alarm hver vei", len(_st) == 1 and _st[0]["rom"] == ["C123", "C124"] and _st[0]["DT"].endswith("/D2") and _st[0]["DA"].endswith("/D3") and _st[0]["V"].endswith("/Tvangsstyring") and _st[0].get("OA", "").endswith("AL"), str(_st)[:300])
    _as = _nq.astrour(_rp, _ra)
    sjekk("nabu: utelys etter sola kjennes igjen på tidspunktene", len(_as) == 1 and {"AM", "BO", "LysAvKl", "LysPaaKl", "OffsetOpp"} <= set(_as[0]["sign"]) and _as[0]["auto"] == 3, str(_as)[:300])
    import nabu_maaler as _nqm
    _ml = _nqm.finn(_rp, _ra)
    sjekk("nabu: en måler får navn av det tekstene har felles, og kolonner etter signalene", len(_ml) == 1 and _ml[0]["tekst"] == "Gulvvarme nord" and set(_ml[0]["sign"]) == {"kWh", "kW", "RT4", "RT5", "Err"} and _nqm._tekst(["Differansetemperatur", "Effekt"], "OE1") == "", str([(q_["tekst"], sorted(q_["sign"])) for q_ in _ml]))
    _rb = _nb.bygg_bog(_rs)[0]
    _rx = __import__("zipfile").ZipFile(__import__("io").BytesIO(_rb)).read("file.xml").decode("utf-8")
    _rx = _rx[_rx.index('n="LysAvKl"'):]
    sjekk("nabu: et klokkeslett skrevet som tall får to desimaler og ingen enhet", "precision=i:2" in _rx[: _rx.index("</p>") + 400], _rx[:300])
    if __import__("nabu_kilder").mal("inc_romliste_rad_v7.px") and __import__("nabu_kilder").mal("tekniskSignalRad.px"):
        _rom = _rf["bilder"]["Romliste/Romoversikt.px"]["px"]
        _rad7, _hode7 = (_rf["filer"][f"Romliste/inc_romliste_{q_}_v7.px"] for q_ in ("rad", "overskrift"))
        _tek = "".join(b_["px"] for n_, b_ in _rf["bilder"].items() if "TekniskeSignaler" in n_)
        sjekk("nabu: romlista har spjeld og bevegelse hver for seg, og ingen tomme kolonner", "$(DT)" in _rad7 and "$(PIR)" in _rad7 and 'text="Tilstedeværelse"' in _hode7 and 'text="Spjeldstilling"' in _hode7 and 'text="CO2"' not in _hode7 and 'text="Justering"' not in _hode7 and 'text="Beskrivelse"' in _hode7
              and "Spjeldstyring" in _rom and "7KX1" not in _tek and 'text="VAV"' not in _rom, _hode7[-600:])
        if __import__("nabu_kilder").mal("inc_astrour_kort.px"):
            sjekk("nabu: utelys er ett kort for hele anlegget, med døgnbaren ved siden av", 'text="Felles – Utelys"' in _tek and _tek.count("inc_astrour_kort.px") == 1 and "LysAvKl" not in _tek.replace("inc_astrour_kort", "").split("Astrour")[0], _tek[:200])
        if __import__("nabu_kilder").mal("maaler_rad.px"):
            _mh = _rf["filer"]["Maalere/maaler_hode.px"]
            sjekk("nabu: målersiden er brukerens, med de kolonnene målerne har", "Varmeanlegg" in _rf["bilder"]["Energimaalere.px"]["px"] and 'text="Effekt"' in _mh and "Totalt volum" not in _mh and "Vannmengde" not in _mh, _mh[-500:])
    _nsx = __import__("nabu_sentral")
    # the energy centre has everything but ventilation, on one line where it hangs together: the heat pumps between the cooling and
    # the heating, a system whose parts are on two controllers, a dry cooler that is no source, a pump on the water by itself
    def _er(s_, d_=""):
        return _rad(s_, d_, "0" if re.search(r"RT|C$", s_) else "3")
    _es = {"enheter": [{"navn": "OU1", "rader": [_er(*r_) for r_ in (
        ("320.001.IK001.S", "Varmepumpe 1 drift"), ("320.001.IK002.S", "Varmepumpe 2 drift"), ("320.001.JP401.S", "Pumpe hovedkurs varme"), ("320.001.JP403.S", "Pumpe ventilasjon"), ("320.001.JP404.S", "Pumpe radiatorkurs"),
        ("320.002.JP401.S", "Sirkulasjonspumpe gulvvarme"), ("320.002.RT401.PV", "Turtemperatur gulvvarme"), ("320.002.RT501.PV", "Returtemperatur gulvvarme"),
        ("320.004.LB001.S", "Tørrkjøler drift"), ("320.004.JP401.S", "Pumpe tørrkjøler"), ("310.001.JP401.S", "Pumpe trykkøkning"),
        ("370.001.JP501.S", "Pumpe VP1 IK001"), ("370.001.JP502.S", "Pumpe VP2 IK002"), ("370.001.JP403.S", "Pumpe ventilasjon"), ("350.002.OE501.PV", "Energimåler"))]},
                       {"navn": "OU2", "rader": [_er(*r_) for r_ in (("350.002.RT401.PV", "Tur kjøling rom 20101"), ("350.002.RT501.PV", "Retur kjøling rom 20101"), ("320.002.SB401.C", "Ventil gulvvarme"))]}],
           "anlegg": "Bygg", "valg": {"energi": "samlet", "energiValgt": True}}
    _ek = _nx.anbefaling(_nx.analyser(_es), _es)
    sjekk("nabu: kjøling er 330, 350 og 370", len(_ek["kjol"]) >= 2 and all(x_[:3] in ("330", "350", "370") for x_ in _ek["kjol"]), str(_ek["kjol"]))
    __import__("selvtest_statsbygg").kjor(sjekk)
    __import__("selvtest_runde").kjor(sjekk)
    if __import__("nabu_kilder").har_modul():
        # the pages of such a unit, and a central with a valve that only opens, a circuit that divides, a mixing valve and water meters
        _gf = _nx.forhand({"enheter": [{"navn": "XX_36003", "rader": [list(r_) for r_ in _gr]}], "anlegg": "T", "valg": {}})
        _gx = next(b_ for n_, b_ in _gf["bilder"].items() if n_.startswith("360/"))
        _gp = _gx["px"]
        sjekk("nabu: siden for et GOLD-aggregat har rotor, spjeld, filtertrykk, returføler, SFP og sine egne kort", _gx["styring"]["gjenvinner"] == "rotary" and "vgv_rot" in _gp and _gp.count("Damper$2fSpjeld") == 2 and "QD40$2fQD40" in _gp and "LV400$2fRT55" in _gp and "slot:LX40/SFP" in _gp
              and all(f'text="{t_}"' in _gp for t_ in ("Drift", "Temperatur", "Vifter", "Filtervakter", "A-alarm")) and re.search(r"LV400\$2fValve\$\w*20output", _gp),
              str([_gx["styring"]["gjenvinner"], *(t_ in _gp for t_ in ("vgv_rot", "Damper$2fSpjeld", "QD40$2fQD40", "LV400$2fRT55", "slot:LX40/SFP", 'text="Drift"', 'text="A-alarm"'))]) + " ".join(re.findall(r"slotPathMV=s:[^|\"]*", _gp)))
        _vr = lambda s_, d_, t_="0": _rd(s_, d_, next(_vt), t_)
        _vt = iter(range(1, 999))
        _vs = [_vr("320.001.RT401", "Turtemperatur hovedstokk"), _vr("320.001.RT501", "Returtemperatur hovedstokk"), _vr("320.001.JP401.Start", "Hovedpumpe", "4"), _vr("320.001.JP401.Feil", "Hovedpumpe feil", "3"),
               _vr("320.002.RT401", "RT401 Turtemperatur radiatorkurs"), _vr("320.002.RT402", "RT402 Turtemperatur luftgardin"), _vr("320.002.RT501", "Returtemperatur radiatorkurs"), *(_vr(f"320.002.SB40{n_}.{s_}", d_, t_) for n_ in (1, 2) for s_, d_, t_ in (("AM", "1=Av 2=Manuell 3=Auto", "19"), ("BO", "Digital utgang", "4"))),
               _vr("310.001.RT400", "RT400 Turtemperatur etter veksler"), _vr("310.001.RT402", "RT402 Turtemperatur etter blanding"), _vr("310.001.RT500", "RT500 Returtemperatur etter veksler"), _vr("310.001.JP501.Start", "Pumpe forbruksvann", "4"), _vr("310.001.JP501.Feil", "Pumpe feil", "3"),
               _vr("310.001.SA401.AO", "Analog utgang", "1"), _vr("310.001.SA401.SP", "Settpunkt", "2"), *(_vr(f"310.001.RF40{n_}.{s_}", d_, "2") for n_ in (1, 2) for s_, d_ in (("Total", "Vannforbruk totalt"), ("AktDag", "Forbruk aktuell dag")))]
        _vf = _nx.forhand({"enheter": [{"navn": "OU1", "rader": _vs}], "anlegg": "T", "valg": {"energi": "samlet", "energiValgt": True}})["bilder"]["320/Energisentral.px"]
        _vp = _vf["px"]
        _plass = lambda kode_: next((float(m_.group(1)) for m_ in re.finditer(r'<PxInclude layout="([\d.]+),[^>]*?>', _vp) if re.search(r"\$243310\$2f[^|\"]*" + kode_ + r"\b", m_.group(0))), -1.0)
        sjekk("nabu: en ventil som bare åpner og stenger har to veier, og en kurs som deler seg får en grein hver", _vp.count("digital/2_vert_right.px") == 2 and "Luftgardin" in _vp and "SB402$2fBO" in _vp, str(re.findall(r"valve/[\w/]+\.px", _vp)))
        sjekk("nabu: blandeventilen på tappevannet står mellom føleren før og føleren etter, og vannmålerne er med", 0 < _plass("RT400") < _plass("SA401") < _plass("RT402") and "RF401$2fTotal" in _vp and "RF402$2fTotal" in _vp, str([_plass(k_) for k_ in ("RT400", "SA401", "RT402")]))
        import nabu_luft as _nlu, xml.etree.ElementTree as _ET
        _tr = _ET.fromstring('<px><content><ScrollPane><CanvasPane viewSize="1300,80"><BoundLabel layout="0,0,900,50" font="bold 30.0pt Tahoma" text="Storgata 1 | 360.004 | Ventilasjon"/></CanvasPane><W><String name="title" value="360.004 | Ventilasjon 3. etg"/></W></ScrollPane></content></px>')
        _ta = type("A", (), {"nr": "360.001", "x": type("X", (), {"v": {}, "base": "/Drivers/B/U/points/$3360/$3001"})()})()
        _nlu._tittel(_tr, _ta, {})
        sjekk("nabu: en side lånt fra et annet bygg bærer ikke med seg navnet på det", "Storgata" not in _ET.tostring(_tr, encoding="unicode") and "3. etg" not in _ET.tostring(_tr, encoding="unicode"), _ET.tostring(_tr, encoding="unicode")[:300])
        sjekk("nabu: ingen mal som følger med peker inn i et bestemt anlegg", not [n_ for n_, x_ in _nl.vedlegg().items() if re.search(r'"station:\|slot:/\w', x_)])
        _e1 = _nx.forhand(_es)["bilder"]["320/Energisentral.px"]
        sjekk("nabu: pumpa på en tavle og ventilen på en annen er én kurs", _e1["px"].split('text="Logger')[0].count('text="320.002"') == 1 and "OU2$2fpoints$2f$243320$2f$243002" in _e1["px"], str(_e1["px"].count('text="320.002"')))
        _mor = {k_["nr"]: k_["mor"] for k_ in _e1["styring"]["koblinger"]}
        sjekk("nabu: NABU finner ut hva som henger på hva", _mor == {"320.001": "", "320.002": "320.001", "320.004": "320.001", "310.001": "", "370.001": "", "350.002": "370.001"}
              and "Kald side av varmepumpene" in next(k_["hvorfor"] for k_ in _e1["styring"]["koblinger"] if k_["nr"] == "370.001"), str(_mor))
        _tur = lambda px_, f_: [tuple(float(v_) for v_ in re.split(r"[ ,]", g_)) for g_ in re.findall(rf'<Line stroke="{f_}"[^>]*geom="([^"]+)"', px_)]
        _lang = [max((l_ for l_ in _tur(_e1["px"], f_) if l_[1] == l_[3]), key=lambda l_: abs(l_[2] - l_[0])) for f_ in ("orangeRed", "salmon", "dodgerBlue", "lightSkyBlue")]
        _bein = [l_ for l_ in _tur(_e1["px"], "dodgerBlue") if l_[0] == l_[2] and l_[3] == _lang[2][1] and l_[1] < _lang[2][1] - 100]
        sjekk("nabu: energisentralen er én linje for varmen og én for kulden, med varmepumpene i begge", "310/320/350/370 - Energisentral" in _e1["px"] and min(abs(l_[2] - l_[0]) for l_ in _lang) > 700
              and _lang[0][1] + 70 == _lang[1][1] and _lang[2][1] + 70 == _lang[3][1] and len(_bein) >= 2 and _e1["px"].count("small_red_right") >= 1 and "OU2$2fpoints$2f$243350$2f$243002" in _e1["px"] and "Egen krets" in _e1["px"], f"{_lang} {_bein}")
        _es["valg"]["henger"] = {"320.002": "-", "350.002": "320.001"}
        _e2 = _nx.forhand(_es)["bilder"]["320/Energisentral.px"]
        _mor = {k_["nr"]: (k_["mor"], k_["valgt"]) for k_ in _e2["styring"]["koblinger"]}
        sjekk("nabu: brukeren bestemmer hva som henger på hva, og en egen krets tegnes for seg", _mor["320.002"] == ("", True) and _mor["350.002"][0] == "370.001" and _mor["320.004"] == ("320.001", False) and _e2["px"].count("simple_right_black") > _e1["px"].count("simple_right_black"), str(_mor))
        # what the person does on the board: a branch, an exchanger, a name, an order, a circuit to another system, and what is left out
        _e0 = _nx.forhand(dict(_es, valg={"energi": "samlet", "energiValgt": True}))["bilder"]["320/Energisentral.px"]
        _kurs = {c_["navn"]: c_["id"] for k_ in _e0["styring"]["koblinger"] if k_["nr"] == "320.001" for c_ in k_["kurser"]}
        _es["valg"] = {"energi": "samlet", "energiValgt": True, "linje": {"320.002": {"gren": "gren", "veksler": True, "navn": "Gulvvarme bad"}, "320.004": {"skjult": True}}, "sys": {_kurs["Radiatorkurs"]: {"til": "320.002"}, _kurs["Ventilasjonskurs"]: {"rolle": "skjult"}}}
        _e3 = _nx.forhand(_es)["bilder"]["320/Energisentral.px"]
        _k3 = {k_["nr"]: k_ for k_ in _e3["styring"]["koblinger"]}
        sjekk("nabu: gren, veksler, navn og kurser fra byggetavla kommer i bildet", _k3["320.002"]["tegnet"] == "gren" and _k3["320.002"]["veksler"] and len(_k3["320.002"]["kurser"]) == 2 and not _k3["320.001"]["kurser"] and "320.002 - Gulvvarme bad" in _e3["px"]
              and _e3["px"].count("exchanger_horizontal") == _e0["px"].count("exchanger_horizontal") + 1 and "small_red_down" in _e3["px"], str({n_: (k_["tegnet"], k_["veksler"], len(k_["kurser"])) for n_, k_ in _k3.items()}))
        sjekk("nabu: det som er tatt ut av energisentralen kan tas inn igjen", "320.004" not in _k3 and {u_["nr"] for u_ in _e3["styring"]["tattut"]} == {"320.004", "320.001"} and "LB001" not in _e3["px"].split('text="Logger')[0], str(_e3["styring"]["tattut"]))
        # a circuit without a single signal is written in, and drawn with what the person says it has
        _es["valg"] = {"energi": "samlet", "energiValgt": True, "egne": [{"id": "egen:a", "slag": "kurs", "node": "320.001", "nr": "320.008", "navn": "Varme ny skole", "typ": "320", "deler": {}},
                                                                           {"id": "egen:b", "slag": "system", "nr": "320.009", "navn": "Hall <2>", "typ": "320", "deler": {"pumpe": "JP9", "ventil3": "SB9"}}, {"id": "feil"}, "tull"], "henger": {"egen:b": "320.001"}}
        _e4 = _nx.forhand(_nb.vask(_es))["bilder"]["320/Energisentral.px"]
        _k4 = {k_["id"]: k_ for k_ in _e4["styring"]["koblinger"]}
        sjekk("nabu: en kurs uten signaler skrives inn med nummer, navn og deler", [c_["nr"] for c_ in _k4["320.001"]["kurser"]][-1] == "320.008" and _k4["egen:b"]["mor"] == "320.001" and 'text="Varme ny skole"' in _e4["px"] and 'text="Hall &lt;2&gt;"' in _e4["px"]
              and _e4["px"].count("pump/up_off.svg") == 1 and _e4["px"].count("valve/three_way_up_left.svg") == 1 and 'text="JP9"' in _e4["px"], str(list(_k4)))
        # two buildings with a boiler each are two plants, and each keeps what is on its own controller
        _to = {"enheter": [{"navn": f"OU{i_}", "rader": [_er(*r_) for r_ in ((f"320.{i_}01.IE401.S", "Elkjel drift"), (f"320.{i_}01.JP401.S", "Pumpe hovedkurs"), (f"320.{i_}01.JP402.S", "Pumpe ventilasjon"), (f"320.{i_}02.JP401.S", "Pumpe radiatorkurs"), (f"320.{i_}02.RT401.PV", "Tur radiatorkurs"))]} for i_ in (1, 2)],
               "anlegg": "Bygg", "valg": {"energi": "samlet", "energiValgt": True}}
        _mor = {k_["nr"]: k_["mor"] for k_ in _nx.forhand(_to)["bilder"]["320/Energisentral.px"]["styring"]["koblinger"]}
        sjekk("nabu: to bygg med hver sin kjel blir to anlegg", _mor == {"320.101": "", "320.102": "320.101", "320.201": "", "320.202": "320.201"}, str(_mor))
    sjekk("nabu: like rader på et kort får komponenten foran, og slotnavn blir ord", [x_[1] for x_ in _nsx._radnavn([("sp", "KMD", "/D/points/$3360/$3001/JP401/KMD", ""), ("sp", "KMD", "/D/points/$3360/$3001/JP402/KMD", ""), ("sp", "SP_MAX", "/D/points/$3360/$3001/JV401/SP_MAX", "")])]
          == ["JP401 vender", "JP402 vender", "Høyeste settpunkt"], "")
    _kilde = "".join((Path(__file__).parent / f).read_text(encoding="utf-8").lower() for f in
                     ["nabo_bog.py", "js/nabo-bog.js", "js/nabo-flate.js", *(p.name for p in Path(__file__).parent.glob("nabu_*.py")), *("js/" + p.name for p in (Path(__file__).parent / "js").glob("nabu-*.js"))]
                     if (Path(__file__).parent / f).is_file())
    # The names themselves are not written here either, only a hash of each: every run of letters is tried from
    # every position at the lengths the names have.
    import hashlib as _hl
    _forbudt = {"2091b95d657a880f", "29cf4cb520d844de", "f0c3aa4dcfbf6077", "b7f05c3473ce8f77", "fb9d5f566d33de98", "9f1c03d36d86264d"}
    _treff = sorted({o[i:i + n] for o in re.findall(r"[a-z]+", _kilde) for n in (4, 6, 7, 8, 10, 11) for i in range(0, max(0, len(o) - n) + 1)
                     if _hl.sha256(o[i:i + n].encode()).hexdigest()[:16] in _forbudt})
    sjekk("nabu: ingen firma-, modul- eller anleggsnavn i koden, de leses fra maskinen", not _treff, f"{len(_treff)} treff")
    b5 = [kall("/api/nabo/bog/laas", {"kode": "x" + str(i)}) for i in range(4)]
    b6 = kall("/api/nabo/bog/laas", {"kode": "selvtest-kode"})
    sjekk("bog: mange feil på rad stenger døra en stund, også for riktig kode", b5[2]["laas"].get("vent") == 10 and b5[3]["laas"].get("stengt") and b6.get("status") == "error" and b6["laas"].get("stengt"), str(b5[-1]) + str(b6))
    sjekk("bog: svaret på feil kode sier aldri noe om koden", all(set(x) == {"status", "error", "laas"} and set(x["laas"]) <= {"bom", "vent", "stengt"} for x in [*b5, b6]))
    import nabu_laas as _nl
    with tempfile.TemporaryDirectory() as _ld:
        _gml = {k: os.environ.get(k) for k in ("NABE_DATA", "NABE_BOG_SALT", "NABE_BOG_HASH", "NABE_BOG_ITER")}
        os.environ.update(NABE_DATA=_ld, NABE_BOG_SALT="00" * 16, NABE_BOG_HASH=_nb._hash_av("gammel-kode-1", "00" * 16, 1000), NABE_BOG_ITER="1000")
        try:
            _a = _nl.laas_opp("gammel-kode-1")
            _kort, _enkel, _feil = _nl.bytt_kode(_a["token"], "gammel-kode-1", "kort"), _nl.bytt_kode(_a["token"], "gammel-kode-1", "aaaaaaaaaaaa"), _nl.bytt_kode(_a["token"], "feil", "en-helt-ny-kode")
            _ny = _nl.bytt_kode(_a["token"], "gammel-kode-1", "en-helt-ny-kode")
            _fil = (Path(_ld) / "nabu_laas.json").read_text(encoding="utf-8")
            _etter = _nl.laas_opp("gammel-kode-1"), _nl.laas_opp("en-helt-ny-kode")
            for _i in range(3):
                _nl.laas_opp("bom")
            _om = json.loads((Path(_ld) / "nabu_laas.json").read_text(encoding="utf-8"))
        finally:
            for k, v in _gml.items():
                os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)
    sjekk("bog: maskinen kan få sin egen kode, og da åpner ikke den gamle", [x.get("feil") for x in (_kort, _enkel, _feil)] == ["kort", "enkel", "gammel"] and _ny.get("token") and not _nl.nokkel_ok(_a["token"])
          and "token" not in _etter[0] and _etter[1].get("token") and "en-helt-ny-kode" not in _fil, str((_kort, _enkel, _feil, _etter)))
    sjekk("bog: forsøkene telles på disken, så omstart hjelper ikke", _om.get("bom") == 3 and _om.get("til", 0) > time.time() and "egen" in _om, str({k: v for k, v in _om.items() if k != "egen"}))
    _lj = subprocess.run(["node", "-e", "global.document={addEventListener(){}};const m=require('./js/nabu-laas.js');const l=[...m.LAAS_SVAR,...m.LAAS_KJENT].flatMap(x=>x[1]).concat(m.LAAS_SAMME,m.LAAS_STENGT,m.LAAS_INNE);global.T=(a)=>a;"
                          "const s=[1,2,3,5,8,12,40].map(n=>m.laasSvar('zz'+n+'q',n,''));console.log(JSON.stringify({l,s,p:m.laasSvar('passord1',1,''),q:m.laasSvar('x','2','x')}))"], cwd=HER, capture_output=True, text=True, encoding="utf-8")
    _ld2 = json.loads(_lj.stdout or '{"l": [], "s": []}')
    sjekk("bog: svarene på feil kode finnes på begge språk, og er tørre", len(_ld2["l"]) >= 45 and all(x.count(" | ") == 1 and not re.search(r"[!—–]", x) for x in _ld2["l"]) and all(_ld2["s"]), str([x for x in _ld2["l"] if x.count(" | ") != 1 or re.search(r"[!—–]", x)][:3] or _lj.stderr[-300:]))

    # The designer's drawings. The two here are made for the test, one with its objects packed and one plain.
    import zlib as _zl

    def _pdf(tekster, pakket):
        inn = "0.5 w 10 100 m 500 100 l S 10 90 m 500 90 l S " + " ".join(f"BT /F1 {h} Tf 1 0 0 1 {x} {y} Tm ({t}) Tj ET" for x, y, h, t in tekster)
        strom = _zl.compress(inn.encode("cp1252"))
        obj = {1: "<</Type/Catalog/Pages 2 0 R>>", 2: "<</Type/Pages/Kids[3 0 R]/Count 1/MediaBox[0 0 800 600]>>", 3: "<</Type/Page/Parent 2 0 R/Contents 5 0 R/Resources<</Font<</F1 4 0 R>>>>>>",
               4: "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/FirstChar 32/Widths[" + "500 " * 224 + "]>>"}
        ut = b"%%PDF-1.6\n5 0 obj<</Filter/FlateDecode/Length %d>>stream\n" % len(strom) + strom + b"\nendstream endobj\n"
        if pakket:
            hode, kropp = "", ""
            for n, o in obj.items():
                hode += f"{n} {len(kropp)} "
                kropp += o + " "
            d = _zl.compress((hode + kropp).encode())
            return ut + b"6 0 obj<</Type/ObjStm/N %d/First %d/Filter/FlateDecode/Length %d>>stream\n" % (len(obj), len(hode), len(d)) + d + b"\nendstream endobj\n%%EOF"
        return ut + b"".join(b"%d 0 obj%s endobj\n" % (n, o.encode()) for n, o in obj.items()) + b"trailer<</Root 1 0 R>>\n%%EOF"
    _t1 = _pdf([(620, 60, 14, "Systemskjema"), (620, 40, 14, "320.001 Varmesentral"), (300, 300, 6, "=320.002-SB401"), (300, 290, 6, "Radiatorer nord"), (120, 300, 6, "=320.003-SB401"), (120, 290, 6, "Gulvvarme"),
                (60, 200, 6, "JP401"), (80, 200, 6, "RT401"), (100, 200, 6, "RT777"), (40, 320, 6, "=320.009-LV001"), (40, 310, 6, "Varmekurs verksted")], True)
    _t2 = _pdf([(620, 40, 14, "320.002 Radiatorkurs"), (60, 200, 6, "Varmesentral, se skjema 320.001"), (60, 180, 6, "SB401"), (60, 160, 6, "RT401"), (60, 140, 6, "RT501")], False)
    _rr = [[""] * 34 for _ in range(6)]
    for _r, _n in zip(_rr, ("320.001.JP401.S", "320.001.RT401.PV", "320.002.SB401.C", "320.002.RT401.PV", "320.003.SB401.C", "320.002.JP401.S")):
        _r[3] = _n
    _fl = [{"navn": n, "data": base64.b64encode(d).decode()} for n, d in (("skjema a.pdf", _t1), ("skjema b.pdf", _t2), ("ikke.pdf", b"hei"))]
    b7 = kall("/api/nabo/bog/rortegning", {"token": "", "enheter": [], "filer": _fl})
    import nabu_rortegning as _nr
    _d = _nr.tolk([(f["navn"], base64.b64decode(f["data"])) for f in _fl], {"enheter": [{"navn": "A", "rader": _rr}]})
    _k = {x["sys"]: x for x in _d["kurser"]}
    sjekk("rørtegning: låst uten kode", b7.get("error") == "laast", str(b7))
    sjekk("rørtegning: leser navn, rekkefølge og hva som henger på hva, også av en pakket PDF", [_k[s]["navn"] for s in ("320.001", "320.002", "320.003")] == ["Varmesentral", "Radiatorkurs", "Gulvvarme"]
          and [_k["320.003"]["rekke"], _k["320.002"]["rekke"]] == [1, 2] and _k["320.002"]["mor"] == _k["320.003"]["mor"] == "320.001" and not _k["320.001"]["mor"], str(_d["kurser"]))
    sjekk("rørtegning: sier hva som mangler på den ene eller den andre, og hva den ikke klarte å lese", {(x["sys"], x["komp"]) for x in _d["mangler"]} == {("320.001", "RT777"), ("320.002", "RT501")}
          and {(x["sys"], x["komp"]) for x in _d["ekstra"]} == {("320.002", "JP401")} and [x["sys"] for x in _d["bare"]] == ["320.009"] and _d["feil"] == [{"fil": "ikke.pdf", "hvorfor": "pdf"}], str({k: _d[k] for k in ("mangler", "ekstra", "bare", "feil")}))

    # The local AI: never asked without a source, and off until chosen.
    r5 = kall("/api/ki/svar", {"sporsmal": "x", "kilder": []})
    sjekk("KI svarer aldri uten kilde", r5.get("status") == "error", str(r5))

    # A recording reads on its own and writes rows as it goes.
    r3 = kall("/api/opptak/start", {"punkter": [{"address": "127.0.0.2", "objid": "analog-input,1", "navn": "T"}], "intervall": 1})
    time.sleep(2.3)
    r4 = kall("/api/opptak/stopp", {})
    linjer = Path(r3.get("fil", "x")).read_text(encoding="utf-8-sig").splitlines() if r3.get("status") == "done" else []
    sjekk("opptak skriver rader med verdi", len(linjer) >= 3 and r4.get("rader", 0) >= 2 and linjer[1].split(";")[1] != "", str(linjer[:3]))

    pendling()
    # Last: it silences the simulated device on 127.0.0.6.
    mine_uten_kontakt()
    to_anlegg_samme_adresse()
    skriving_uten_svar()
    lagring_samtidig()
    ur_urort()

    import xml.etree.ElementTree as ET
    tekst = (HER / "js" / "nabe-lev-logo.js").read_text(encoding="utf-8")
    ugyldige = []
    for navn, svg in json.loads(tekst[tekst.index("{"):tekst.rindex(";")]).items():
        try:
            ET.fromstring(svg)
        except ET.ParseError:
            ugyldige.append(navn)
    sjekk("logoene er gyldig XML (Edge forkaster dem ellers)", not ugyldige, str(ugyldige))

    # Every script the page asks for is there, and every script that is there is asked for: one that nobody loads is only in the way.
    ber_om = set(re.findall(r'src="/js/([\w-]+)\.js"', (HER / "index.html").read_text(encoding="utf-8")))
    ligger = {f.stem for f in (HER / "js").glob("*.js")}
    borte = []
    for fil in sorted(ber_om):
        try:
            with urllib.request.urlopen(f"{BASE}/js/{fil}.js", timeout=5) as rr:
                if rr.status != 200:
                    borte.append(fil)
        except Exception:
            borte.append(fil)
    sjekk("skriptene: siden får hvert skript den ber om, og ingen ligger ubrukt", len(ber_om) > 100 and not borte and ligger == ber_om, f"borte {borte}, ulikt {sorted(ligger ^ ber_om)}")
    # A file the browser cannot parse takes everything after it down with it,
    # and nothing above would notice. Node checks the syntax where it is installed.
    import shutil
    node = shutil.which("node")
    if node:
        feil = []
        for js in [HER / "app.js", *sorted((HER / "js").glob("*.js"))]:
            p = subprocess.run([node, "--check", str(js)], capture_output=True, text=True)
            if p.returncode:
                feil.append(f"{js.name}: {(p.stderr.strip().splitlines() or ['?'])[-1]}")
        sjekk("all JavaScript lar seg tolke", not feil, "; ".join(feil))
        navnekollisjoner(node)
    bacnet_feilfangst()
    royktest()
    v = kall("/api/ny-versjon")
    sjekk("versjonssjekk svarer (med eller uten nett)", v.get("status") == "done", f"her {v.get('her')}, github {v.get('github')}")
    statiske_filer()
    excel()
    standardregler()
    cov_feil()
    anlegg_svarte()
    pakkene_har_alt()
    sok_motor()
    punktminne()
    kontakt_konto()
    udp_ko()
    folg_konto()
    folg_anlegg()
    telefonside()
    mbus()
    annet_utstyr()
    start_samtidig()
    forkjoersrett()
    utgivelsen()
    ukjente_navn()
    ikke_et_tall()
    feil_med_ord()
    velgere_finnes()
    mobil_fil()


async def main():
    # Windows reports a closed pipe as an error when the test server stops.
    # It is not one, and it made the output look like a failure.
    loop = asyncio.get_event_loop()
    loop.set_exception_handler(lambda l, c: None if isinstance(c.get("exception"), ConnectionResetError)
                               else l.default_exception_handler(c))
    global LOOP
    LOOP = loop
    apps = [lag_enhet(*e) for e in ENHETER]
    APPS.update({f"127.0.0.{e[0]}": a for e, a in zip(ENHETER, apps)})
    # Outside the scanned range 127.0.0.2-4, so the scan tests do not see it.
    APPS["127.0.0.6"] = lag_enhet(6, 9004, "SIM-AVVIK", skjev_klokke=True)
    apps.append(APPS["127.0.0.6"])

    import nabe_modbus_sim as mbsim
    global MBSIM
    MBSIM = mbsim.ModbusSim(mbsim.demo_units(), empty=[9])
    await MBSIM.start('127.0.0.1', 0)
    import nabe_knx_sim as kxsim
    global KXSIM, KXSEC, MBRTU
    MBRTU = mbsim.ModbusSim(mbsim.demo_units(), empty=[9], rtu=True)
    await MBRTU.start('127.0.0.1', 0)
    KXSIM = kxsim.KnxSim(kxsim.demo_groups())
    await KXSIM.start('127.0.0.1', 0)
    KXSEC = kxsim.KnxSim(kxsim.demo_groups(), secure=True)
    await KXSEC.start('127.0.0.1', 0)

    async def sving():
        import math
        rt = APPS["127.0.0.6"].get_object_name("SIM-AVVIK_RT402")
        sb = APPS["127.0.0.6"].get_object_name("SIM-AVVIK_SB402")
        pu = APPS["127.0.0.6"].get_object_name("SIM-AVVIK_PUMPE")
        while True:
            t = time.time()
            pu.presentValue = "active" if int(t) % 6 < 3 else "inactive"
            rt.presentValue = 21.0 + 1.0 * math.sin(2 * math.pi * t / 5)
            sb.presentValue = 50.0 + 30.0 * math.sin(2 * math.pi * t / 5 + math.pi / 2)
            await asyncio.sleep(0.2)
    svinger = asyncio.create_task(sving())
    # A BBMD with one peer - itself. More peers that do not exist make the
    # bacpypes3 BBMD stop answering, which is the simulator, not NABE.
    from bacpypes3.ipv4.app import BBMDApplication
    bdev = DeviceObject(objectIdentifier=("device", 9100), objectName="SIM-BBMD", vendorIdentifier=999,
                        maxApduLengthAccepted=1476, segmentationSupported="noSegmentation")
    bbmd = BBMDApplication(bdev, IPv4Address("127.0.0.5/8:47820"))
    bbmd.bbmd.add_peer(IPv4Address("127.0.0.5/8:47820"))
    apps.append(bbmd)
    await asyncio.sleep(0.5)
    import tempfile
    data = tempfile.mkdtemp(prefix="nabe-selvtest-")
    global DATAMAPPE
    DATAMAPPE = data
    import nabo_bog as _nb
    _bsalt = os.urandom(16).hex()
    env = dict(os.environ, NABE_ALLOWED_ORIGINS=BASE, NABE_DATA=data,
               NABE_BOG_SALT=_bsalt, NABE_BOG_HASH=_nb._hash_av("selvtest-kode", _bsalt, 1000), NABE_BOG_ITER="1000",
               NABE_MB_LEDIG="4", NABE_FOLG_BASE="1", NABE_COV_LIFETIME="6", NABE_COV_PAA_NYTT="3", NABE_TILLAT_LOOPBACK="1", NABE_FRIGI_HVERT="2", NABE_VAKT_SEK="1", NABE_SYK_MIN_S="20",
               NABE_VIRKNING_MIN="0.3", NABE_FART_S="8", NABE_STORM_WHOIS="5", NABE_STORM_VINDU="4", NABE_MOBIL_PORT="18093", NABE_MOBIL_MAC_TEST="127.0.0.1=02:00:00:aa:bb:cc")
    server = subprocess.Popen([sys.executable, "-m", "uvicorn", "server:app", "--host", "127.0.0.1",
                               "--port", str(PORT), "--log-level", "warning"], cwd=HER, env=env)
    try:
        for _ in range(60):
            try:
                kall("/api/status", timeout=2)
                break
            except Exception:
                await asyncio.sleep(0.3)
        print("NABE selvtest", flush=True)
        await asyncio.get_event_loop().run_in_executor(None, kjor_tester)
    finally:
        server.terminate()
        await MBSIM.stop()
        await MBRTU.stop()
        await KXSIM.stop()
        await KXSEC.stop()
        for a in apps:
            a.close()
    ok = all(RESULTAT)
    print(f"\n{sum(RESULTAT)} av {len(RESULTAT)} grønne." + ("" if ok else "  Noe er galt."))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
