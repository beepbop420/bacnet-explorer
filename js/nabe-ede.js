'use strict';
/* EDE: the export (one device or all), the comparison with an EDE file, and the zip they are packed in.
   Moved out of app.js; loaded right after it, and called by name from there. */

/* --------------------------------------------------------- EDE 2.3 export */
// Numeric BACnet codes required by the EDE format. Names alone are not
// valid EDE, so anything unmapped is left blank rather than guessed.
/* Object type numbers per ASHRAE 135 Table K-1. The table used to cover only
   the nine types that carry a live value, because those were the only ones the
   table ever showed. With "alle objekttyper" on, a schedule or a trend log
   reaches the export too - and an EDE row with a blank object-type is rejected
   by the tools that read it, so the rest of the common types belong here. */
const EDE_OBJ_TYPE = {
  'analog-input': 0, 'analog-output': 1, 'analog-value': 2,
  'binary-input': 3, 'binary-output': 4, 'binary-value': 5,
  'calendar': 6, 'command': 7, 'device': 8, 'event-enrollment': 9,
  'file': 10, 'group': 11, 'loop': 12,
  'multi-state-input': 13, 'multi-state-output': 14, 'notification-class': 15,
  'program': 16, 'schedule': 17, 'averaging': 18, 'multi-state-value': 19,
  'trend-log': 20, 'life-safety-point': 21, 'life-safety-zone': 22,
  'accumulator': 23, 'pulse-converter': 24, 'event-log': 25,
  'trend-log-multiple': 27, 'load-control': 28, 'structured-view': 29,
  'access-door': 30, 'timer': 31, 'global-group': 26, 'network-security': 38,
  'bitstring-value': 39, 'characterstring-value': 40, 'date-pattern-value': 41, 'date-value': 42,
  'datetime-pattern-value': 43, 'datetime-value': 44, 'integer-value': 45, 'large-analog-value': 46,
  'octetstring-value': 47, 'positive-integer-value': 48, 'time-pattern-value': 49, 'time-value': 50,
  'notification-forwarder': 51, 'alert-enrollment': 52, 'channel': 53, 'lighting-output': 54,
  'binary-lighting-output': 55, 'network-port': 56, 'elevator-group': 57, 'escalator': 58, 'lift': 59, 'staging': 60,
};
/* Engineering-unit codes per ASHRAE 135 Table K-2, taken from the same
   lookup table Beckhoff ships with its EDE exports. The short list this
   replaced covered 24 of them, so anything less common - cubic metres, for
   one - exported with an empty unit-code and the reader had to guess. */
const EDE_UNIT = {
  'square-meters': 0, 'square-feet': 1, 'milliamperes': 2, 'amperes': 3, 'ohms': 4,
  'volts': 5, 'kilovolts': 6, 'megavolts': 7, 'volt-amperes': 8, 'kilovolt-amperes': 9,
  'megavolt-amperes': 10, 'volt-amperes-reactive': 11, 'kilovolt-amperes-reactive': 12,
  'megavolt-amperes-reactive': 13, 'degrees-phase': 14, 'power-factor': 15, 'joules': 16,
  'kilojoules': 17, 'watt-hours': 18, 'kilowatt-hours': 19, 'btus': 20, 'therms': 21,
  'ton-hours': 22, 'joules-per-kilogram-dry-air': 23, 'btus-per-pound-dry-air': 24,
  'cycles-per-hour': 25, 'cycles-per-minute': 26, 'hertz': 27,
  'grams-of-water-per-kilogram-dry-air': 28, 'percent-relative-humidity': 29,
  'millimeters': 30, 'meters': 31, 'inches': 32, 'feet': 33, 'watts-per-square-foot': 34,
  'watts-per-square-meter': 35, 'lumens': 36, 'luxes': 37, 'foot-candles': 38,
  'kilograms': 39, 'pounds-mass': 40, 'tons': 41, 'kilograms-per-second': 42,
  'kilograms-per-minute': 43, 'kilograms-per-hour': 44, 'pounds-mass-per-minute': 45,
  'pounds-mass-per-hour': 46, 'watts': 47, 'kilowatts': 48, 'megawatts': 49,
  'btus-per-hour': 50, 'horsepower': 51, 'tons-refrigeration': 52, 'pascals': 53,
  'kilopascals': 54, 'bars': 55, 'pounds-force-per-square-inch': 56,
  'centimeters-of-water': 57, 'inches-of-water': 58, 'millimeters-of-mercury': 59,
  'centimeters-of-mercury': 60, 'inches-of-mercury': 61, 'degrees-Celsius': 62,
  'degrees-celsius': 62, 'degrees-Kelvin': 63, 'degrees-kelvin': 63,
  'degrees-Fahrenheit': 64, 'degrees-fahrenheit': 64, 'degree-days-Celsius': 65,
  'degree-days-Fahrenheit': 66, 'years': 67, 'months': 68, 'weeks': 69, 'days': 70,
  'hours': 71, 'minutes': 72, 'seconds': 73, 'meters-per-second': 74,
  'kilometers-per-hour': 75, 'feet-per-second': 76, 'feet-per-minute': 77,
  'miles-per-hour': 78, 'cubic-feet': 79, 'cubic-meters': 80, 'imperial-gallons': 81,
  'liters': 82, 'us-gallons': 83, 'cubic-feet-per-minute': 84,
  'cubic-meters-per-second': 85, 'imperial-gallons-per-minute': 86,
  'liters-per-second': 87, 'liters-per-minute': 88, 'us-gallons-per-minute': 89,
  'degrees-angular': 90, 'degrees-Celsius-per-hour': 91, 'degrees-Celsius-per-minute': 92,
  'degrees-Fahrenheit-per-hour': 93, 'degrees-Fahrenheit-per-minute': 94, 'no-units': 95,
  'parts-per-million': 96, 'parts-per-billion': 97, 'percent': 98,
  'percent-per-second': 99, 'per-minute': 100, 'per-second': 101,
  'psi-per-degree-Fahrenheit': 102, 'radians': 103, 'revolutions-per-minute': 104,
  'currency1': 105, 'currency2': 106, 'currency3': 107, 'currency4': 108, 'currency5': 109,
  'currency6': 110, 'currency7': 111, 'currency8': 112, 'currency9': 113,
  'currency10': 114, 'square-inches': 115, 'square-centimeters': 116,
  'btus-per-pound': 117, 'centimeters': 118, 'pounds-mass-per-second': 119,
  'delta-degrees-Fahrenheit': 120, 'delta-degrees-Kelvin': 121, 'kilohms': 122,
  'megohms': 123, 'millivolts': 124, 'kilojoules-per-kilogram': 125, 'megajoules': 126,
  'joules-per-degree-Kelvin': 127, 'joules-per-kilogram-degree-Kelvin': 128,
  'kilohertz': 129, 'megahertz': 130, 'per-hour': 131, 'milliwatts': 132,
  'hectopascals': 133, 'millibars': 134, 'cubic-meters-per-hour': 135,
  'liters-per-hour': 136, 'kilowatt-hours-per-square-meter': 137,
  'kilowatt-hours-per-square-foot': 138, 'megajoules-per-square-meter': 139,
  'megajoules-per-square-foot': 140, 'watts-per-square-meter-degree-kelvin': 141,
  'cubic-feet-per-second': 142, 'percent-obscuration-per-foot': 143,
  'percent-obscuration-per-meter': 144, 'milliohms': 145, 'megawatt-hours': 146,
  'kilo-btus': 147, 'mega-btus': 148, 'kilojoules-per-kilogram-dry-air': 149,
  'megajoules-per-kilogram-dry-air': 150, 'kilojoules-per-degree-Kelvin': 151,
  'megajoules-per-degree-Kelvin': 152, 'newton': 153, 'grams-per-second': 154,
  'grams-per-minute': 155, 'tons-per-hour': 156, 'kilo-btus-per-hour': 157,
  'hundredths-seconds': 158, 'milliseconds': 159, 'newton-meters': 160,
  'millimeters-per-second': 161, 'millimeters-per-minute': 162, 'meters-per-minute': 163,
  'meters-per-hour': 164, 'cubic-meters-per-minute': 165,
  'meters-per-second-per-second': 166, 'amperes-per-meter': 167,
  'amperes-per-square-meter': 168, 'ampere-square-meters': 169, 'farads': 170,
  'henrys': 171, 'ohm-meters': 172, 'siemens': 173, 'siemens-per-meter': 174,
  'teslas': 175, 'volts-per-degree-Kelvin': 176, 'volts-per-meter': 177, 'webers': 178,
  'candelas': 179, 'candelas-per-square-meter': 180, 'degrees-Kelvin-per-hour': 181,
  'degrees-Kelvin-per-minute': 182, 'joule-seconds': 183, 'radians-per-second': 184,
  'square-meters-per-Newton': 185, 'kilograms-per-cubic-meter': 186, 'newton-seconds': 187,
  'newtons-per-meter': 188, 'watts-per-meter-per-degree-Kelvin': 189, 'microsiemens': 190,
  'cubic-feet-per-hour': 191, 'us-gallons-per-hour': 192, 'kilometers': 193,
  'micrometers': 194, 'grams': 195, 'milligrams': 196, 'milliliters': 197,
  'milliliters-per-second': 198, 'decibels': 199, 'decibels-millivolt': 200,
  'decibels-volt': 201, 'millisiemens': 202, 'watt-hours-reactive': 203,
  'kilowatt-hours-reactive': 204, 'megawatt-hours-reactive': 205,
  'millimeters-of-water': 206, 'per-mille': 207, 'grams-per-gram': 208,
  'kilograms-per-kilogram': 209, 'grams-per-kilogram': 210, 'milligrams-per-gram': 211,
  'milligrams-per-kilogram': 212, 'grams-per-milliliter': 213, 'grams-per-liter': 214,
  'milligrams-per-liter': 215, 'micrograms-per-liter': 216, 'grams-per-cubic-meter': 217,
  'milligrams-per-cubic-meter': 218, 'micrograms-per-cubic-meter': 219,
  'nanograms-per-cubic-meter': 220, 'grams-per-cubic-centimeter': 221, 'becquerels': 222,
  'kilobecquerels': 223, 'megabecquerels': 224, 'gray': 225, 'milligray': 226,
  'microgray': 227, 'sieverts': 228, 'millisieverts': 229, 'microsieverts': 230,
  'microsieverts-per-hour': 231, 'decibels-a': 232, 'nephelometric-turbidity-unit': 233,
  'pH': 234, 'grams-per-square-meter': 235, 'minutes-per-degree-kelvin': 236,
};

/* -------------------------------------------------------------- EDE compare */
/* Load a delivered EDE file and hold it up against what the controller
   actually reports. This is the documentation check that otherwise happens
   by eye in Excel. */
const EDE_TYPE_NAME = Object.fromEntries(
  Object.entries(EDE_OBJ_TYPE).map(([name, code]) => [String(code), name]));

function splitCsvLine(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ';') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

function parseEDE(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim() !== '');
  // The header is the first line naming the mandatory EDE columns; anything
  // before it is free-form project commentary.
  let hi = lines.findIndex(l => /object-name/i.test(l) && /object-type/i.test(l));
  if (hi < 0) return {error: T('Fant ikke EDE-kolonneoverskriften (object-name / object-type).', 'Could not find the EDE column header (object-name / object-type).')};

  const head = splitCsvLine(lines[hi]).map(h => h.trim().toLowerCase());
  const col = n => head.findIndex(h => h === n || h.startsWith(n));
  const iName = col('object-name');
  const iType = col('object-type');
  const iInst = col('object-instance');
  const iDesc = col('description');
  const iDev  = col('device obj');
  if (iName < 0 || iType < 0 || iInst < 0) {
    return {error: T('EDE-filen mangler object-name, object-type eller object-instance.', 'The EDE file has no object-name, object-type or object-instance.')};
  }

  const rows = [];
  for (const line of lines.slice(hi + 1)) {
    if (line.trim().startsWith('#')) continue;
    const f = splitCsvLine(line);
    const typeRaw = (f[iType] || '').trim();
    const typeName = EDE_TYPE_NAME[typeRaw] || typeRaw.toLowerCase();
    const inst = parseInt((f[iInst] || '').trim(), 10);
    if (!typeName || isNaN(inst)) continue;
    rows.push({
      objid: `${typeName},${inst}`,
      name: (f[iName] || '').trim(),
      description: iDesc >= 0 ? (f[iDesc] || '').trim() : '',
      device: iDev >= 0 ? (f[iDev] || '').trim() : '',
    });
  }
  return {rows};
}

function compareEDE(edeRows) {
  const live = new Map(S.points.map(p => [p.objid, p]));
  const ede = new Map(edeRows.map(r => [r.objid, r]));

  const missing = [];   // in the file, not in the controller
  const renamed = [];   // same object, different name
  const extra = [];     // in the controller, not in the file
  let same = 0;
  // Only the points with a value are fetched unless all types are asked for. The device has told how many it has of each kind, so a kind
  // it has and that is not fetched is not missing. The device itself is on the first line of every file, and is no point.
  const typer = (S.cacheMeta[S.activeDev.address] || {}).type_counts || {}, hentet = new Set(S.points.map(p => p.objid.split(',')[0])), ikkeHentet = {};

  for (const [objid, r] of ede) {
    const p = live.get(objid);
    if (!p) {
      const [t, nr] = objid.split(',');
      if (t === 'device' && S.activeDev.device_instance === +nr) same++;
      else if (t !== 'device' && typer[t] > 0 && !hentet.has(t)) ikkeHentet[t] = (ikkeHentet[t] || 0) + 1;
      else missing.push(r);
      continue;
    }
    if ((p.name || '').trim() !== r.name.trim()) renamed.push({objid, ede: r.name, live: p.name || '', beskr: p.description || ''});
    else same++;
  }
  for (const [objid, p] of live) if (!ede.has(objid)) extra.push(p);

  return {missing, renamed, extra, same, ikkeHentet, edeCount: edeRows.length, liveCount: S.points.length};
}

function renderEdeResult(r, filename) {
  const sec = (title, items, render, cls) => items.length
    ? `<div class="ede-sec"><div class="ede-h ${cls}">${title} <span>${items.length}</span></div>
       ${items.slice(0, 150).map(render).join('')}
       ${items.length > 150 ? `<div class="ede-more">${T(`…og ${items.length - 150} til`, `…and ${items.length - 150} more`)}</div>` : ''}</div>`
    : '';

  $('edeMeta').textContent =
    T(`${filename} mot ${navnPaaEnhet(S.activeDev)}. ${r.edeCount} punkter i fila, ${r.liveCount} i enheten, ${r.same} like.`, `${filename} against ${navnPaaEnhet(S.activeDev)}. ${r.edeCount} points in the file, ${r.liveCount} in the device, ${r.same} the same.`);

  $('edeBody').innerHTML =
    (Object.keys(r.ikkeHentet).length ? `<p class="ede-more">${esc(T('Ikke sammenlignet, fordi de ikke er hentet: ', 'Not compared, because they are not fetched: ') + Object.entries(r.ikkeHentet).map(([t, n]) => `${n} ${t}`).join(', ') + T('. Slå på alle objekttyper for å ta dem med.', '. Turn on all object types to include them.'))}</p>` : '')
    + (r.missing.length || r.renamed.length || r.extra.length || Object.keys(r.ikkeHentet).length
      ? ''
      : `<div class="gs-empty">${T('Ingen avvik. Fila stemmer med enheten.', 'No differences. The file matches the device.')}</div>`)
    + sec(T('Mangler i enheten', 'Missing in the device'), r.missing,
        x => `<div class="ede-row"><code>${esc(x.objid)}</code><span>${esc(x.name)}</span>
              <em>${esc(x.description)}</em></div>`, 'bad')
    + sec(T('Ulikt navn', 'Different name'), r.renamed,
        x => `<div class="ede-row"><code>${esc(x.objid)}</code>
              <span><s>${esc(x.ede)}</s> → ${esc(x.live)}</span><em>${esc(x.beskr)}</em></div>`, 'warn')
    + sec(T('Finnes bare i enheten', 'Only in the device'), r.extra,
        x => `<div class="ede-row"><code>${esc(x.objid)}</code><span>${esc(x.name || '')}</span>
              <em>${esc(x.description || '')}</em></div>`, 'info');

  $('edeOverlay').hidden = false;
}
function closeEde() { $('edeOverlay').hidden = true; }

function startEdeCompare() {
  if (!S.activeDev || !S.points.length) { toast(T('Åpne en enhet først', 'Open a device first'), true); return; }
  $('edeFile').value = '';
  $('edeFile').click();
}

async function onEdeFile(ev) {
  const f = ev.target.files && ev.target.files[0];
  if (!f) return;
  const text = await lesTekstfil(f);
  const parsed = parseEDE(text);
  if (parsed.error) { toast(parsed.error, true); return; }
  if (!parsed.rows.length) { toast(T('Fant ingen punkter i fila', 'Found no points in the file'), true); return; }
  renderEdeResult(compareEDE(parsed.rows), f.name);
}

/* EDE keeps state texts out of the main sheet: that sheet carries a reference
   number and the labels live in a companion "<navn>_StateTexts.csv", one list
   per row. Both YABE and Beckhoff write exactly that pair, and their files are
   what this follows - down to the header wording, since that is what the tools
   reading these files expect to find.

   A binary point counts here too. Its labels arrive as inactive-text and
   active-text rather than a state-text array, but they are state texts all the
   same: in a YABE export from one of these sites, 2004 of 2031 references are
   binary. Identical lists share a row, so a controller with hundreds of alarm
   points still needs only a handful. */
function buildStateTexts(rows) {
  const tabell = [];
  const sett = new Map();
  const ref = new Map();
  rows.forEach(p => {
    const st = p.state_text;
    if (!Array.isArray(st) || !st.length) return;
    if (!st.some(x => String(x ?? '').trim() !== '')) return;
    const k = st.join('\u0001');
    if (!sett.has(k)) { tabell.push(st); sett.set(k, tabell.length); }
    ref.set(p.objid, sett.get(k));
  });
  return {tabell, ref};
}

/* Filene for én enhet: EDE, tilstandstekster og de to oppslagstabellene. Punktene får enhetens egen instans og sine egne
   objektnummer, så en fil er alltid riktig for akkurat den enheten, uansett hvor punktene ble funnet. */
function byggEde(dev, rows, navnDel, valg = {}) {
  const st = buildStateTexts(rows);

  /* EDE is a semicolon file with no quoting at all - the delimiter is simply
     not allowed inside a field. Quoting every field, which is what a normal
     CSV wants, is what made our files unreadable to the tools that consume
     EDE. Strip separators and line breaks instead. */
  const f = v => String(v ?? '').replace(/[;\r\n]+/g, ' ').trim();

  // present-value-default is numeric in EDE; a binary point's "active" has to
  // go in as the state number the controller actually holds.
  const pv = p => {
    const v = p.value;
    if (v === null || v === undefined || v === '') return '';
    if (v === 'active') return 1;
    if (v === 'inactive') return 0;
    return typeof v === 'number' ? v : f(v);
  };

  // OBJECT_ANALOG_VALUE:3002175 - the type name in EDE's own spelling.
  const keyname = p => (window.nabeEksport ? window.nabeEksport.nokkel(valg.mal, dev, p)
    : `OBJECT_${String(p.type || '').toUpperCase().replace(/-/g, '_')}:${p.instance}`);
  // Egenskapene som må spørres om: uten dem står kolonnene tomme, de gjettes aldri
  const ekstra = (valg.ekstra && valg.ekstra.punkter) || {};
  const covEnhet = valg.ekstra ? valg.ekstra.cov : null;
  const KAN_COV = /^(analog|binary|multi-state)-(input|output|value)$/;
  const abc = !!valg.abc && !!window.nabeEksport;

  const KOL = abc ? 21 : 18;
  const pad = (felt, bredde = KOL) => {
    const ut = felt.slice();
    while (ut.length < bredde) ut.push('');
    return ut.join(';');
  };

  const n = new Date();
  const to = x => String(x).padStart(2, '0');
  // dd.MM.yyyy HH:mm, as the format sheet has it - not ISO.
  const stempel = `${to(n.getDate())}.${to(n.getMonth() + 1)}.${n.getFullYear()} `
                + `${to(n.getHours())}:${to(n.getMinutes())}`;

  const lines = [
    pad(['#Engineering-Data-Exchange']),
    pad(['PROJECT_NAME', f(tagInnstillinger().prosjekt
        || dev.object_name || `Enhet ${dev.device_instance}`)]),
    pad(['TIMESTAMP_OF_LAST_CHANGE', stempel]),
    pad(['AUTHOR_OF_LAST_CHANGE', 'NABE']),
    pad(['VERSION_OF_LAYOUT', '2.2']),
    ['#mandatory', 'mandatory', 'mandatory', 'mandatory', 'mandatory',
     ...Array.from({length: KOL - 5}, () => 'optional')].join(';'),
    [
      '# keyname', 'device-object-instance', 'object-name', 'object-type',
      'object-instance', 'description', 'present-value-default',
      'min-present-value', 'max-present-value', 'settable', 'supports COV',
      'hi-limit', 'low-limit', 'state-text-reference', 'unit-code',
      'vendor-specific-address', 'notification-class', 'cov-increment',
      ...(abc ? ['description-a', 'description-b', 'description-c'] : []),
    ].join(';'),
  ];

  rows.forEach(p => {
    const x = ekstra[p.objid] || {};
    const tall = v => (v === null || v === undefined ? '' : f(v));
    lines.push(pad([
      keyname(p),
      dev.device_instance,
      f(p.name),
      EDE_OBJ_TYPE[p.type] ?? '',
      p.instance ?? '',
      f(p.description),
      pv(p),
      tall(x.min), tall(x.max),
      p.writable ? 'Y' : 'N',
      covEnhet === null || covEnhet === undefined ? '' : covEnhet && KAN_COV.test(p.type) ? 'Y' : 'N',
      tall(x.hi), tall(x.lo),
      st.ref.get(p.objid) ?? '',
      EDE_UNIT[p.units] ?? '',
      '',
      tall(x.nc), tall(x.covinc),
      ...(abc ? window.nabeEksport.delAbc(p.description).map(f) : []),
    ]));
  });

  // The companion files are found by base name, so the four have to agree on
  // it: "<basis>_EDE.csv" alongside "<basis>_StateTexts.csv" is how YABE and
  // Beckhoff name them, and it is how a reader pairs them up.
  const dato = dagNaa();
  const basis = `Device${dev.device_instance}${navnDel ? '_' + navnDel : ''}_${dato}`;
  // No BOM: the reference files have none, and a BOM ahead of
  // "#Engineering-Data-Exchange" turns the format marker into an unknown line.
  const filer = [[lines.join('\r\n') + '\r\n', `${basis}_EDE.csv`]];

  if (st.tabell.length) {
    const bredde = Math.max(...st.tabell.map(t => t.length));
    // Header wording copied from the files YABE and Beckhoff produce - the
    // first two texts are named for the binary case they usually describe.
    const stLinjer = [
      '#State Text Reference',
      ['#Reference Number', 'Text 1 or Inactive-Text', 'Text 2 or Active-Text',
       ...Array.from({length: Math.max(0, bredde - 2)}, (_, i) => `Text ${i + 3}`)].join(';'),
    ];
    // Rows are not padded out to the header width; YABE writes each list at
    // its own length and readers cope with that.
    st.tabell.forEach((t, i) => stLinjer.push([i + 1, ...t.map(x => f(x))].join(';')));
    filer.push([stLinjer.join('\r\n') + '\r\n', `${basis}_StateTexts.csv`]);
  }


  // Static lookup tables. They carry no site data, but Beckhoff ships them
  // with every export and a reader that expects the set should find it. The
  // spelling is theirs, not ours: object types in CamelCase, units with
  // underscores, because that is what these files contain everywhere else.
  const objT = ['#Encoding of BACnet Object Types', '#Code, Object Type'];
  Object.entries(EDE_OBJ_TYPE).sort((a, b) => a[1] - b[1])
    .forEach(([navn, kode]) => objT.push(
      `${kode};${navn.split('-').map(x => x[0].toUpperCase() + x.slice(1)).join('')}`));
  filer.push([objT.join('\r\n') + '\r\n', `${basis}_ObjTypes.csv`]);

  const enh = ['#Encoding of BACnet Engineering Units', '#Code; UnitText'];
  Object.entries(EDE_UNIT).sort((a, b) => a[1] - b[1])
    .forEach(([navn, kode]) => enh.push(`${kode};${navn.replace(/-/g, '_')}`));
  filer.push([enh.join('\r\n') + '\r\n', `${basis}_Units.csv`]);
  return {filer, st};
}

/* ZIP uten komprimering: nok til å samle filer i én nedlasting uten et bibliotek. */
const CRC_TABELL = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_TABELL[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function lagZip(poster) {
  const enc = new TextEncoder(), deler = [], sentral = [];
  let pos = 0;
  for (const [navn, tekst] of poster) {
    const n = enc.encode(navn), d = enc.encode(tekst), crc = crc32(d);
    const lh = new Uint8Array(30 + n.length), v = new DataView(lh.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, 0, true);
    v.setUint16(10, 0, true); v.setUint16(12, 0x21, true); v.setUint32(14, crc, true); v.setUint32(18, d.length, true);
    v.setUint32(22, d.length, true); v.setUint16(26, n.length, true); v.setUint16(28, 0, true); lh.set(n, 30);
    const ch = new Uint8Array(46 + n.length), c = new DataView(ch.buffer);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true);
    c.setUint16(28, n.length, true); c.setUint32(42, pos, true); ch.set(n, 46);
    deler.push(lh, d); sentral.push(ch);
    pos += lh.length + d.length;
  }
  const sLen = sentral.reduce((a, x) => a + x.length, 0), slutt = new Uint8Array(22), e = new DataView(slutt.buffer);
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, poster.length, true); e.setUint16(10, poster.length, true); e.setUint32(12, sLen, true); e.setUint32(16, pos, true);
  return new Blob([...deler, ...sentral, slutt], {type: 'application/zip'});
}

/* Søket i anlegget kan eksporteres: hver enhet med treff får sine egne EDE-filer med bare de punktene, i en mappe per enhet i én zip. */
function exportGlobalEde() {
  const hits = globalMatches($('gsInput').value, Infinity);
  if (!hits.length) return;
  const per = new Map();
  for (const h of hits) { if (!h.dev) continue; if (!per.has(h.ip)) per.set(h.ip, {dev: h.dev, rows: []}); per.get(h.ip).rows.push(h.p); }
  const trygt = (t) => String(t || '').replace(/[^A-Za-z0-9ÆØÅæøå_.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  const poster = [];
  let antall = 0;
  for (const {dev, rows} of per.values()) {
    const mappe = `${trygt(dev.object_name) || 'Device'}_${dev.device_instance}`;
    const del = trygt(dev.object_name);
    // Samme rekkefølge som i enheten: etter objekttype og instans
    rows.sort((a, b) => String(a.type).localeCompare(String(b.type)) || (a.instance ?? 0) - (b.instance ?? 0));
    const {filer} = byggEde(dev, rows, del);
    for (const [tekst, navn] of filer) poster.push([`${mappe}/${navn}`, tekst]);
    antall += rows.length;
  }
  const blob = lagZip(poster), a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `NABE_sok_EDE_${dagNaa()}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(T(`${antall} punkter fra ${per.size} enheter eksportert som EDE, en mappe per enhet`, `${antall} points from ${per.size} devices exported as EDE, one folder per device`));
}

function downloadText(text, filename, bom = true) {
  // BOM keeps æøå intact when the file is opened in Excel - but EDE files are
  // read by machines that expect the first byte to be '#', so those pass false.
  const blob = new Blob([(bom ? '﻿' : '') + text], {type: 'text/csv;charset=utf-8'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

