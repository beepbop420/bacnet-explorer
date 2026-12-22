/* NABU: floor plans. You drop in a picture of a plan, NABU suggests where each room goes, you move what is wrong.
   The suggestion is honest: it finds the rooms in the picture (light areas inside walls) and takes them in reading order
   against the room numbers. It does not read the numbers on the drawing, so expect to move some of them.
   The editor is one node that lives outside the redraws of the right panel, so a drag never makes anything flicker. */
'use strict';

const PLAN = {planer: [], aktiv: 0, rot: null, rom: []};

function planRom() {
  const a = BOG.svar && BOG.svar.anbefalt;
  PLAN.rom = (a && a.romliste) || [];
  return PLAN.rom;
}

/* ------------------------------------------------------------ reading a picture */
function planLesFil(fil) {
  return new Promise((ok, feil) => {
    const fr = new FileReader();
    fr.onerror = () => feil(new Error('les'));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => feil(new Error('bilde'));
      img.onload = () => ok({bilde: fr.result, w: img.naturalWidth, h: img.naturalHeight, img});
      img.src = fr.result;
    };
    fr.readAsDataURL(fil);
  });
}

/* Light areas enclosed by walls, found on a small copy of the picture. Returns {x, y} in 0..1, in reading order. */
function planFinnRom(img) {
  const B = 280, s = Math.min(1, B / img.naturalWidth);
  const w = Math.max(20, Math.round(img.naturalWidth * s)), h = Math.max(20, Math.round(img.naturalHeight * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', {willReadFrequently: true});
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const lys = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) lys[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) > 175 ? 1 : 0;
  const merk = new Int32Array(w * h).fill(-1);
  const biter = [];
  for (let start = 0; start < w * h; start++) {
    if (!lys[start] || merk[start] >= 0) continue;
    const id = biter.length, ko = [start]; merk[start] = id;
    let n = 0, sx = 0, sy = 0, kant = false;
    const piksler = [];
    while (ko.length) {
      const p = ko.pop(), x = p % w, y = (p / w) | 0;
      n++; sx += x; sy += y; piksler.push(p);
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) kant = true;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && lys[q] && merk[q] < 0) { merk[q] = id; ko.push(q); }
      }
    }
    biter.push({n, cx: sx / n, cy: sy / n, kant, piksler});
  }
  const tot = w * h;
  const rom = biter.filter(b => b.n > tot * 0.0015 && b.n < tot * 0.25 && !(b.kant && b.n > tot * 0.04));
  // the point inside the room nearest its centre (an L-shaped room has its centre in the wall)
  const pkt = rom.map(b => {
    let best = b.piksler[0], bd = 1e12;
    for (let i = 0; i < b.piksler.length; i += Math.max(1, (b.piksler.length / 400) | 0)) {
      const p = b.piksler[i], dx = (p % w) - b.cx, dy = ((p / w) | 0) - b.cy, dd = dx * dx + dy * dy;
      if (dd < bd) { bd = dd; best = p; }
    }
    return {x: ((best % w) + 0.5) / w, y: (((best / w) | 0) + 0.5) / h};
  });
  const bånd = 0.07;
  pkt.sort((a, b) => Math.abs(a.y - b.y) < bånd ? a.x - b.x : a.y - b.y);
  // bands: a row of rooms is taken left to right even when the centres differ a little in height
  const ut = []; let rad = [];
  for (const p of pkt) {
    if (rad.length && Math.abs(p.y - rad[0].y) > bånd) { ut.push(...rad.sort((a, b) => a.x - b.x)); rad = []; }
    rad.push(p);
  }
  ut.push(...rad.sort((a, b) => a.x - b.x));
  return ut;
}

function planForeslaa(p) {
  const rom = planRom().filter(r => r.plan === p.plan);
  const pkt = planFinnRom(p.img);
  p.mark = rom.map((r, i) => i < pkt.length ? {rom: r.nr, x: pkt[i].x, y: pkt[i].y, sikker: false, plassert: true}
                                            : {rom: r.nr, x: 0.5, y: 0.5, sikker: false, plassert: false});
  p.funnet = pkt.length;
}

async function planLeggTil(filer) {
  for (const f of filer) {
    if (!/^image\//.test(f.type)) { toast(T(`${f.name} er ikke et bilde`, `${f.name} is not a picture`), true); continue; }
    if (f.size > 12e6) { toast(T(`${f.name} er over 12 MB`, `${f.name} is over 12 MB`), true); continue; }
    try {
      const l = await planLesFil(f);
      const planer = [...new Set(planRom().map(r => r.plan))];
      const brukt = new Set(PLAN.planer.map(q => q.plan));
      const plan = planer.find(x => !brukt.has(x)) || planer[0] || '1';
      const p = {id: Date.now() + Math.random(), plan, navn: 'Plan_' + plan, bilde: l.bilde, w: l.w, h: l.h, img: l.img, mark: [], funnet: 0};
      planForeslaa(p);
      PLAN.planer.push(p);
      PLAN.aktiv = PLAN.planer.length - 1;
    } catch { toast(T(`Fikk ikke åpnet ${f.name}`, `Could not open ${f.name}`), true); }
  }
  planTegn(true); bogTegnHoyre();
}

/* ------------------------------------------------------------ the editor */
function planHtml() {
  const rom = planRom();
  if (!rom.length) {
    return `<div class="nabo-bog-tom"><b>${T('Ingen rom funnet', 'No rooms found')}</b>
      <p>${T('Planbildene plasserer rommene fra romlista. NABU fant ingen rom i punktene, så her er det ingenting å plassere ennå.', 'Floor plans place the rooms from the room list. NABU found no rooms among the points, so there is nothing to place yet.')}</p></div>`;
  }
  const p = PLAN.planer[PLAN.aktiv];
  const planer = [...new Set(rom.map(r => r.plan))];
  const faner = PLAN.planer.map((q, i) => `<button type="button" role="tab" class="${i === PLAN.aktiv ? 'sel' : ''}" data-planfane="${i}">${esc(T('Plan ', 'Floor ') + q.plan)}</button>`).join('');
  const topp = `<div class="bog-sider" role="tablist">${faner}<label class="btn plan-ny">${T('Legg til planbilde', 'Add a plan picture')}<input type="file" accept="image/*" multiple hidden data-planfil="1"></label></div>`;
  if (!p) {
    return `${topp}<div class="plan-tom"><b>${T('Slipp et planbilde her', 'Drop a plan picture here')}</b>
      <p>${T(`NABU foreslår hvor de ${rom.length} rommene skal stå. Du flytter det som ikke stemmer.`, `NABU suggests where the ${rom.length} rooms go. You move what is wrong.`)}</p></div>`;
  }
  const mine = rom.filter(r => r.plan === p.plan);
  const uplassert = p.mark.filter(m => !m.plassert);
  const rader = `<div class="plan-rad">
      <label>${T('Hvilken etasje', 'Which floor')}
        <select data-planetasje="1">${planer.map(x => `<option value="${esc(x)}"${x === p.plan ? ' selected' : ''}>${esc(T('Plan ', 'Floor ') + x)} · ${rom.filter(r => r.plan === x).length}</option>`).join('')}</select></label>
      <button type="button" class="btn" data-planforeslaa="1">${T('Foreslå på nytt', 'Suggest again')}</button>
      <button type="button" class="btn" data-planfjern="1">${T('Fjern', 'Remove')}</button></div>
    <p class="bog-merk">${p.funnet === mine.length
      ? T(`NABU fant ${p.funnet} rom i bildet, like mange som i romlista. Rekkefølgen er gjettet, så sjekk at numrene står riktig.`, `NABU found ${p.funnet} rooms in the picture, as many as in the room list. The order is a guess, so check the numbers.`)
      : T(`NABU fant ${p.funnet} rom i bildet, romlista har ${mine.length}. Rommene tas i leserekkefølge, så flytt det som står feil.`, `NABU found ${p.funnet} rooms in the picture, the room list has ${mine.length}. Rooms are taken in reading order, so move what is wrong.`)}</p>`;
  return `${topp}${rader}<div class="plan-scene" data-planscene="1"></div>
    <div class="plan-uplassert">${uplassert.length ? `<b>${T('Ikke plassert', 'Not placed')}</b>${uplassert.map(m => `<button type="button" class="btn" data-planplasser="${esc(m.rom)}">${esc(m.rom)}</button>`).join('')}` : ''}</div>`;
}

function planScene(el) {
  const p = PLAN.planer[PLAN.aktiv];
  if (!p || !el) return;
  el.innerHTML = '';
  const bilde = document.createElement('img');
  bilde.src = p.bilde; bilde.alt = T('Planbilde', 'Floor plan'); bilde.draggable = false;
  el.appendChild(bilde);
  for (const m of p.mark) {
    if (!m.plassert) continue;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'plan-mark' + (m.sikker ? ' sikker' : '');
    b.dataset.rom = m.rom; b.textContent = m.rom;
    b.title = m.sikker ? T('Flyttet av deg', 'Moved by you') : T('Foreslått plassering. Dra for å flytte.', 'Suggested place. Drag to move.');
    b.style.left = (m.x * 100) + '%'; b.style.top = (m.y * 100) + '%';
    b.setAttribute('aria-label', T(`Rom ${m.rom}, ${m.sikker ? 'flyttet' : 'foreslått'}`, `Room ${m.rom}, ${m.sikker ? 'moved' : 'suggested'}`));
    el.appendChild(b);
  }
}

function planTegn(helt) {
  if (!PLAN.rot) {
    PLAN.rot = document.createElement('div');
    PLAN.rot.className = 'plan-rot';
    PLAN.rot.addEventListener('click', planKlikk);
    PLAN.rot.addEventListener('change', planEndre);
    PLAN.rot.addEventListener('pointerdown', planDra);
    PLAN.rot.addEventListener('keydown', planTast);
    PLAN.rot.addEventListener('dragover', (e) => { e.preventDefault(); PLAN.rot.classList.add('over'); });
    PLAN.rot.addEventListener('dragleave', () => PLAN.rot.classList.remove('over'));
    PLAN.rot.addEventListener('drop', (e) => { e.preventDefault(); PLAN.rot.classList.remove('over'); planLeggTil([...e.dataTransfer.files]); });
  }
  const html = planHtml();
  if (helt || PLAN.rot._html !== html) {
    PLAN.rot._html = html;
    PLAN.rot.innerHTML = html;
    planScene(PLAN.rot.querySelector('[data-planscene]'));
  }
  return PLAN.rot;
}

function planBilder(filer) {
  const l = planTilFil(); PLAN.vist = planMerke();
  for (const p of l) { const t = /^data:image\/(\w+)/.exec(p.bilde), n = `Planbilder/${p.navn.replace(/[^\wæøåÆØÅ-]/g, '_')}.${{jpeg: 'jpg', svg: 'svg'}[t && t[1]] || (t && t[1]) || 'png'}`; filer[n] = p.bilde; filer['maal:' + n] = [p.w, p.h]; }
}
/* What the pages were last made from: a plan that was moved or added since is a reason to make them again. */
const planMerke = () => JSON.stringify(PLAN.planer.map(p => [p.id, p.plan, p.mark.filter(m => m.plassert).map(m => [m.rom, m.x, m.y])]));
const planEndret = () => (PLAN.vist || '[]') !== planMerke();
function planKlikk(e) {
  const f = e.target.closest('[data-planfane]');
  if (f) { PLAN.aktiv = +f.dataset.planfane; planTegn(true); return; }
  if (e.target.closest('[data-planforeslaa]')) { planForeslaa(PLAN.planer[PLAN.aktiv]); planTegn(true); return; }
  if (e.target.closest('[data-planfjern]')) { PLAN.planer.splice(PLAN.aktiv, 1); PLAN.aktiv = Math.max(0, PLAN.aktiv - 1); planTegn(true); bogTegnHoyre(); return; }
  const pl = e.target.closest('[data-planplasser]');
  if (pl) {
    const m = PLAN.planer[PLAN.aktiv].mark.find(x => x.rom === pl.dataset.planplasser);
    if (m) { m.plassert = true; m.x = 0.5; m.y = 0.5; planTegn(true); }
  }
}
function planEndre(e) {
  if (e.target.dataset.planfil) { planLeggTil([...e.target.files]); e.target.value = ''; return; }
  if (e.target.dataset.planetasje) {
    const p = PLAN.planer[PLAN.aktiv]; p.plan = e.target.value; p.navn = 'Plan_' + p.plan;
    planForeslaa(p); planTegn(true);
  }
}

/* A marker follows the pointer by changing its own position only. Nothing else is drawn again until it is let go. */
function planDra(e) {
  const mk = e.target.closest('.plan-mark');
  if (!mk) return;
  const scene = mk.parentElement, p = PLAN.planer[PLAN.aktiv], m = p.mark.find(x => x.rom === mk.dataset.rom);
  if (!m) return;
  e.preventDefault();
  mk.setPointerCapture(e.pointerId);
  mk.classList.add('dras');
  const flytt = (ev) => {
    const r = scene.getBoundingClientRect();
    m.x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
    m.y = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
    mk.style.left = (m.x * 100) + '%'; mk.style.top = (m.y * 100) + '%';
  };
  const slipp = () => {
    mk.removeEventListener('pointermove', flytt); mk.removeEventListener('pointerup', slipp); mk.removeEventListener('pointercancel', slipp);
    mk.classList.remove('dras');
    if (!m.sikker) { m.sikker = true; mk.classList.add('sikker'); mk.title = T('Flyttet av deg', 'Moved by you'); }
  };
  mk.addEventListener('pointermove', flytt); mk.addEventListener('pointerup', slipp); mk.addEventListener('pointercancel', slipp);
}
function planTast(e) {
  const mk = e.target.closest('.plan-mark');
  if (!mk || !/^Arrow/.test(e.key)) return;
  e.preventDefault();
  const m = PLAN.planer[PLAN.aktiv].mark.find(x => x.rom === mk.dataset.rom); if (!m) return;
  const t = e.shiftKey ? 0.02 : 0.005;
  if (e.key === 'ArrowLeft') m.x = Math.max(0, m.x - t); else if (e.key === 'ArrowRight') m.x = Math.min(1, m.x + t);
  else if (e.key === 'ArrowUp') m.y = Math.max(0, m.y - t); else m.y = Math.min(1, m.y + t);
  m.sikker = true; mk.classList.add('sikker');
  mk.style.left = (m.x * 100) + '%'; mk.style.top = (m.y * 100) + '%';
}

/* What goes to the file maker: only the plans that have something placed. */
function planTilFil(lett) {
  const brukt = {};                                        // two buildings with a first floor: Plan_1 and Plan_1_2
  const navn = (p) => { brukt[p.navn] = (brukt[p.navn] || 0) + 1; return brukt[p.navn] > 1 ? `${p.navn}_${brukt[p.navn]}` : p.navn; };
  // For the preview the picture stays here: only its kind goes along, and the page gets the picture back from planBilder.
  return PLAN.planer.map(p => ({plan: p.plan, navn: navn(p), w: p.w, h: p.h, bilde: lett ? p.bilde.slice(0, p.bilde.indexOf(',') + 1) + 'AAAA' : p.bilde,
    markorer: p.mark.filter(m => m.plassert).map(m => ({rom: m.rom, x: m.x, y: m.y}))})).filter(p => p.markorer.length);
}
