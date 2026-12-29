/* NABE - fresh flags.

   The status flags of a point are read once, when the device is opened. A fault
   that came up while a controller was starting stayed on screen after it had
   cleared, and an alarm that came later was not there at all. While Live runs,
   the flagged points and the ones on screen are read again every twenty seconds,
   with the reason for each flag: the reliability behind a fault, the event state
   behind an alarm. The table changes only when something did. */
'use strict';

(function flagg() {
  let sist = 0, opptatt = false;

  /* Which devices flag what is only switched on (nabeTolk.flaggBok). The same make on the same net is one builder's work, and is judged
     as one. Counted anew when a device has been read, and now and then. */
  let bok = null, til = 0;
  const gruppe = (d) => `${String(d.address).split(':')[0].split('.').slice(0, 3).join('.')}|${d.vendor_name || d.vendor_id || ''}`;
  function mistro(ip) {
    if (!ip) return false;
    if (!bok || performance.now() > til) {
      til = performance.now() + 5000;
      bok = window.nabeTolk.flaggBok(S.devices.filter((d) => S.cache[d.address] && erBacnet(d)).map((d) => ({ip: d.address, gruppe: gruppe(d), pkt: S.cache[d.address]})));
    }
    return bok.has(ip);
  }
  // The parts are put together as soon as a device is read, for a start command is judged by the run signal beside it. The front page asks for the same, and it is kept.
  etter('cachePoints', (_r, ip, punkter) => { til = 0; const d = S.devices.find((x) => x.address === ip); if (d && window.nabeSkjema && punkter && punkter.length) window.nabeSkjema.systemeneI(punkter, d.object_name); });
  // The ordinary signals that are flagged, for those who are to be told of it: [{ip, l}].
  const vanlige = (ips) => S.devices.filter((d) => S.cache[d.address] && !erTvilling(d) && (!ips || ips.has(d.address))).map((d) => ({ip: d.address, l: S.cache[d.address].filter((p) => (p.status || []).includes('in-alarm') && !hasFlag(p, 'in-alarm'))})).filter((x) => x.l.length);
  window.nabeFlagg = {mistro, vanlige};

  async function oppdater() {
    const ip = S.activeDev.address, pts = S.points;
    if (!pts.length) return;
    const flagget = pts.filter(p => hasFlag(p, 'fault') || hasFlag(p, 'in-alarm')).map(p => p.objid).slice(0, 100);
    const synlige = visiblePoints().slice(0, 150).map(p => p.objid);
    const ider = [...new Set([...flagget, ...synlige])].slice(0, 250);
    if (!ider.length) return;
    const d = await api('/api/device/flagg', {address: ip, objids: ider});
    if (!d || d.status !== 'done' || !S.activeDev || S.activeDev.address !== ip || iFortid()) return;
    let endret = 0;
    for (const [objid, f] of Object.entries(d.flagg || {})) {
      const p = S.pointIndex.get(objid);
      // A flag that could not be read says nothing: it is never taken as "cleared".
      if (!p || !f.lest) continue;
      p.status_lest = true;
      const grunn = (x) => [x.reliability, x.event_state, x.alarm_value].join('|');
      const nytt = f.status.join(','), gammelt = (p.status || []).join(',');
      if (nytt !== gammelt || (f.status.length && grunn(f) !== grunn(p))) {
        p.status = f.status;
        p.reliability = f.reliability;
        p.event_state = f.event_state;
        p.alarm_value = f.alarm_value;
        endret++;
      }
    }
    if (endret) {
      renderPoints();
      renderDevices();
      if (typeof renderCtx === 'function') renderCtx();
      if (typeof tegnAnlegg === 'function') tegnAnlegg();
      if (S.selected && typeof renderInspector === 'function') renderInspector();
    }
  }

  etter('pollTick', async () => {
    if (!S.live || !S.activeDev || !erBacnet(S.activeDev) || opptatt || iFortid() || Date.now() - sist < 20000) return;      // flags are a BACnet thing
    opptatt = true;
    sist = Date.now();
    try { await oppdater(); } catch { /* the next round tries again */ } finally { opptatt = false; }
  });
})();
