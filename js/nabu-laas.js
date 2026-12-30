/* The door to NABU, and what he says to those who do not know the code.

   The answers know how many times somebody has missed, and what kind of thing they typed. They never say anything about
   the code itself: not its length, not that a guess was near. What was typed stays in this file's one variable, only so
   he can tell when somebody tries the same thing twice, and it is gone when the door opens.
   Same rules as the other voices: norsk | English, dry, no dashes, no exclamation marks. */
'use strict';

const LAAS_SVAR = [
  [1, ['Nei. | No.', 'Det var ikke den. | That was not it.', 'Det var et ord. Ikke ordet. | It was a word. Not the word.', 'Feil, men pent tastet. | Wrong, but nicely typed.']],
  [2, ['Samme dør, samme svar. | Same door, same answer.', 'Han sjekket en gang til. Fortsatt nei. | He checked once more. Still no.', 'To forsøk. Han har åpnet et regneark. | Two tries. He has opened a spreadsheet.', 'Caps lock? Han spør for en venn. | Caps lock? He is asking for a friend.']],
  [3, ['Tredje gang er visst ikke alltid lykkegangen. | The third time is not always the charm, it seems.', 'Det der er sikkert koden til noe. Bare ikke til dette. | That is surely the code for something. Just not for this.', 'Spør den som ga deg tilgang. Ga noen deg tilgang? | Ask whoever gave you access. Did somebody give you access?', 'Han har lagt hodet på skakke. Det betyr nei. | He has tilted his head. It means no.']],
  [5, ['Du pendler nå. Øk dødbåndet. | You are hunting now. Widen the deadband.', 'Settpunkt: riktig kode. Målt verdi: ikke det. | Setpoint: the right code. Measured value: not that.', 'Du mangler I-ledd. Feilen blir stående. | You have no integral term. The error stays.', 'Han har logget deg som ustabil giver. | He has logged you as an unstable sensor.', 'Alarmklasse: sosial. Prioritet: lav. | Alarm class: social. Priority: low.']],
  [8, ['Nå gjetter du. Det gjør VAV-spjeldet også, men det har en unnskyldning. | You are guessing now. So does the VAV damper, but it has an excuse.', 'Han ringte brukerstøtten. Det var han selv som tok den. | He called support. He picked up himself.', 'Døra er ikke treg. Den er bare enig med seg selv. | The door is not slow. It just agrees with itself.', 'Varmepumpa hadde færre starter i natt. | The heat pump had fewer starts last night.', 'Han har satt på kaffe. Én kopp. | He has put the coffee on. One cup.']],
  [12, ['Imponerende utholdenhet. Feil egenskap. | Impressive stamina. Wrong quality.', 'Han har snudd seg mot veggen. | He has turned to face the wall.', 'Du står i manifestet nå. Under svinn. | You are in the manifest now. Under losses.', 'Det finnes flere koder enn det finnes kvelder. | There are more codes than there are evenings.', 'Filteret ditt er tett. Bytt det og prøv i morgen. | Your filter is clogged. Change it and try tomorrow.']],
];
const LAAS_KJENT = [
  [/^\s+$/, ['Mellomrom. Dristig. | Spaces. Bold.']],
  [/^(passord|password)\d*$/i, ['En klassiker. Nei. | A classic. No.', 'Ordet er riktig stavet. Det er alt. | It is spelled correctly. That is all.']],
  [/^(\d)\1+$/, ['Samme tall hele veien. Han setter pris på stabile signaler. Nei. | The same digit all the way. He likes a steady signal. No.']],
  [/^(1234|4321|0123)\d*$/, ['Det er koden til kofferten hans. Ikke til dette. | That is the code for his suitcase. Not for this.']],
  [/^(admin|administrator|root|service|bruker|user)\d*$/i, ['Dette er ikke en ruter. | This is not a router.']],
  [/^(niagara|tridium|workbench|station|bacnet|modbus|knx)\d*$/i, ['Fagkunnskap er bra. Det er ikke det samme som tilgang. | Knowing the trade is good. It is not the same as access.']],
  [/^(nabu|nabo|nabe)\d*$/i, ['Han setter pris på at du sa navnet hans. Nei. | He appreciates that you said his name. No.']],
  [/^(qwerty|asdf|zxcv)/i, ['Du tørket støv av tastaturet. | You dusted the keyboard.']],
  [/^(hei|hallo|hello|please|vennligst|sesam|sesame|slipp meg inn)/i, ['Høflig. Fortsatt nei. | Polite. Still no.']],
  [/(faen|helvete|fuck|shit|dritt|satan|jævl)/i, ['Han forstår deg. Han åpner ikke. | He understands. He does not open.']],
  [/^(test|asd|aaa|abc)\w{0,3}$/i, ['Testen er fullført. Resultat: nei. | The test is complete. Result: no.']],
  [/^.{40,}$/, ['Det var et avsnitt. Han leste hele. Nei. | That was a paragraph. He read all of it. No.']],
];
const LAAS_SAMME = ['Den prøvde du nettopp. Den har ikke blitt riktigere. | You just tried that one. It has not become more right.', 'Samme kode, samme kode. | Same code, same code.', 'Han husker den fra i sted. | He remembers it from a moment ago.'];
const LAAS_STENGT = ['Etterløpstid {t}. | Run-on time {t}.', 'Pause i {t}. Sjekk et filter så lenge. | A break for {t}. Check a filter meanwhile.', 'Stengt i {t}. Han teller selv. | Shut for {t}. He does the counting himself.', '{t} igjen. Han har god tid. | {t} left. He has plenty of time.'];
const LAAS_INNE = ['Der ja. {n} forsøk. Han sier ikke noe om det. | There it is. {n} tries. He will not mention it.', 'Det var den. Han visste det hele tiden. | That was the one. He knew all along.', 'Inne etter {n} bom. Loggen er slettet. Nesten. | In after {n} misses. The log is deleted. Almost.'];

const LAAS = {sist: '', brukt: new Set(), vent: 0, ur: null, linje: '', bom: 0};
const laasEn = (l) => { const ledig = l.filter(x => !LAAS.brukt.has(x)), v = (ledig.length ? ledig : l)[Math.floor(Math.random() * (ledig.length || l.length))]; LAAS.brukt.add(v); const [no, en] = v.split(' | '); return T(no, en); };
const laasTid = (s) => s < 60 ? T(`${s} ${s === 1 ? 'sekund' : 'sekunder'}`, `${s} ${s === 1 ? 'second' : 'seconds'}`) : s < 3600 ? T(`${Math.ceil(s / 60)} ${s <= 60 ? 'minutt' : 'minutter'}`, `${Math.ceil(s / 60)} ${s <= 60 ? 'minute' : 'minutes'}`) : T('en time', 'an hour');

/* What he says to miss number n. The second time in a row with the same thing is a joke of its own. */
function laasSvar(kode, n, forrige) {
  if (forrige && kode === forrige) return laasEn(LAAS_SAMME);
  const k = LAAS_KJENT.find(([m]) => m.test(kode));
  if (k && n < 12) return laasEn(k[1]);
  return laasEn([...LAAS_SVAR].reverse().find(([fra]) => n >= fra)[1]);
}

/* How he takes it: he shakes his head, then he looks away, then he turns his back. */
const laasMine = (n) => n >= 12 ? 'rygg' : n >= 5 ? 'lei' : n >= 1 ? 'nei' : '';

function bogLaasHtml() {
  return `<div class="nabo-bog-laas"><div class="nabo-bog-laas-kort laas" data-mine="${laasMine(LAAS.bom)}">
    <div class="laas-fig">${NABU_SVG}</div>
    <b>${T('NABU er låst', 'NABU is locked')}</b>
    <p class="laas-linje" id="naboBogMelding" role="alert">${esc(LAAS.linje || BOG.melding || T('Skriv inn koden, så pakker han.', 'Enter the code and he will pack.'))}</p>
    <form id="naboBogSkjema" autocomplete="off">
      <input class="field" id="naboBogKode" type="password" autocomplete="off" spellcheck="false" maxlength="400" aria-label="${T('Kode', 'Code')}" placeholder="${T('Kode', 'Code')}">
      <button class="btn primary" id="naboBogLaasKnapp" type="submit">${T('Åpne', 'Open')}</button>
    </form>
    <small class="laas-caps" id="laasCaps" hidden>${T('Caps lock er på.', 'Caps lock is on.')}</small>
  </div></div>`;
}

function laasVis(linje, mine) {
  const m = $('naboBogMelding'), kort = m && m.closest('.laas');
  if (!m) return;
  m.textContent = linje;
  kort.dataset.mine = mine;
  kort.classList.remove('rister'); void kort.offsetWidth;                  // the same shake again for the next one
  if (mine === 'nei' || mine === 'lei') kort.classList.add('rister');
}

/* The door stays shut for a while. The button says for how long, and the field waits with it. */
function laasVent(s) {
  clearInterval(LAAS.ur);
  const til = Date.now() + s * 1000;
  const slag = () => {
    const k = $('naboBogLaasKnapp'), f = $('naboBogKode'), igjen = Math.ceil((til - Date.now()) / 1000);
    if (!k || igjen <= 0) {
      clearInterval(LAAS.ur); LAAS.ur = null;
      if (k) { k.disabled = false; k.textContent = T('Åpne', 'Open'); f.disabled = false; if (document.activeElement === document.body) f.focus(); }
      return;
    }
    k.disabled = f.disabled = true;
    k.textContent = igjen < 60 ? `${igjen} s` : `${Math.floor(igjen / 60)}:${String(igjen % 60).padStart(2, '0')}`;
  };
  slag(); LAAS.ur = setInterval(slag, 500);
}

async function bogLaasOpp() {
  const felt = $('naboBogKode'), kode = felt ? felt.value : '';
  if (!kode || LAAS.ur) return;
  $('naboBogLaasKnapp').disabled = true;
  let d = null;
  try { d = await api('/api/nabo/bog/laas', {kode}); } catch { /* */ }
  const knapp = $('naboBogLaasKnapp'); if (knapp) knapp.disabled = false;
  if (!d || d.laas === undefined) { laasVis(T('Fikk ikke kontakt med NABE.', 'Could not reach NABE.'), ''); return; }
  if (d.status === 'done') {
    BOG.token = d.token; BOG.melding = '';
    try { sessionStorage.setItem('nabo_bog_token', d.token); } catch { /* private window */ }
    const egne = LAAS.bom, bom = d.laas.bom;
    Object.assign(LAAS, {sist: '', linje: '', bom: 0});
    const st = await bogStatus(); BOG.profil = !!st.profil; BOG.egenKode = !!st.egen;
    // He nods and steps aside, and what he looked after is laid out in the order it is read.
    const kort = $('naboBogSkjema')?.closest('.laas'), rolig = bevegelseAv();
    if (kort && !rolig) {
      kort.dataset.mine = ''; kort.querySelector('.laas-fig').animate([{transform: 'none'}, {transform: 'translateY(4px) scale(1.04,.94)', offset: .35}, {transform: 'translateY(-10px)'}], {duration: 240, easing: 'ease-out', fill: 'forwards'});
      await kort.animate([{opacity: 1}, {opacity: 1, offset: .45}, {opacity: 0}], {duration: 240, easing: 'ease-in', fill: 'forwards'}).finished.catch(() => {});
    }
    tegnBogSide();
    if (kort && !rolig && window.nabeGlatt) window.nabeGlatt.bygg([...document.querySelectorAll('#bogInn .nk-topp, #bogInn .nk-rad, #bogInn .nk-fot')], 0, 28);
    // somebody else has been at the door: that is not a joke
    if (bom > egne && bom >= 3) toast(T(`${bom} feil koder siden sist, den siste ${laasNaar(d.laas.sist)}.`, `${bom} wrong codes since last time, the latest ${laasNaar(d.laas.sist)}.`));
    else if (egne >= 3) toast(laasEn(LAAS_INNE).replace('{n}', egne));
    return;
  }
  const {bom, vent, stengt} = d.laas;
  LAAS.linje = stengt ? laasEn(LAAS_STENGT).replace('{t}', laasTid(vent)) : laasSvar(kode, bom, LAAS.sist);
  LAAS.sist = kode; LAAS.bom = bom;
  laasVis(LAAS.linje, laasMine(bom));
  if (felt) { felt.value = ''; felt.focus(); }
  if (vent) laasVent(vent);
  if (bom === 5) setTimeout(() => buSier('bogFeilKode'), 900);
}
const laasNaar = (s) => new Date(s * 1000).toLocaleString(T('nb-NO', 'en-GB'), {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});

document.addEventListener('keyup', (e) => {
  const c = $('laasCaps');
  if (c && e.target.id === 'naboBogKode' && e.getModifierState) c.hidden = !e.getModifierState('CapsLock');
});

/* A code of its own for this machine. Asked for twice, and the old one once more. */
function laasByttHtml() {
  return `<div class="nk-felt nk-felt2">
      <label><span>${T('Koden nå', 'The code now')}</span><input class="field" type="password" data-laas="gammel" autocomplete="off"></label>
      <label><span>${T('Ny kode, minst 10 tegn', 'New code, at least 10 signs')}</span><input class="field" type="password" data-laas="ny" autocomplete="new-password"></label>
      <label><span>${T('Ny kode en gang til', 'New code once more')}</span><input class="field" type="password" data-laas="igjen" autocomplete="new-password"></label></div>
    <div class="laas-bytt"><button type="button" class="btn" data-laasbytt>${T('Bytt kode', 'Change the code')}</button><span role="status" data-laassvar></span></div>`;
}
async function laasBytt(el) {
  const v = (n) => el.querySelector(`[data-laas="${n}"]`).value, si = (t) => { el.querySelector('[data-laassvar]').textContent = t; };
  if (v('ny') !== v('igjen')) { si(T('De to nye er ikke like.', 'The two new ones are not the same.')); return; }
  let d = null;
  try { d = await api('/api/nabo/bog/kode', {token: BOG.token, gammel: v('gammel'), ny: v('ny')}); } catch { /* */ }
  if (d && d.status === 'done') {
    BOG.token = d.token; BOG.egenKode = true;
    try { sessionStorage.setItem('nabo_bog_token', d.token); } catch { /* */ }
    for (const i of el.querySelectorAll('[data-laas]')) i.value = '';
    si(T('Byttet. Den gamle åpner ikke lenger noe på denne maskinen.', 'Changed. The old one opens nothing on this machine any more.'));
    const klar = document.querySelector('#bogInn .bog-flate-klar'); if (klar) nkStatus(klar);
    return;
  }
  const f = d && d.feil;
  si(f === 'kort' ? T('For kort. Minst 10 tegn.', 'Too short. At least 10 signs.') : f === 'enkel' ? T('For enkel. Bruk flere ulike tegn.', 'Too simple. Use more different signs.')
    : f === 'gammel' ? (d.vent ? T(`Den gamle koden er feil. Vent ${laasTid(d.vent)}.`, `The old code is wrong. Wait ${laasTid(d.vent)}.`) : T('Den gamle koden er feil.', 'The old code is wrong.'))
    : f === 'laast' ? T('NABU er låst. Åpne på nytt først.', 'NABU is locked. Open it again first.') : T('Fikk ikke kontakt med NABE.', 'Could not reach NABE.'));
}

if (typeof module !== 'undefined') module.exports = {LAAS_SVAR, LAAS_KJENT, LAAS_SAMME, LAAS_STENGT, LAAS_INNE, laasSvar, laasTid};
