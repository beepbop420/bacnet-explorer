/* Nyhetsbrev: en rad nederst i Oppsett der du selv kan taste inn e-postadressen din, for én e-post per stor oppdatering.
   Vises bare når en e-posttjeneste er satt opp (nabe_nyhetsbrev.py). Adressen sendes først når du trykker «Meld meg på»
   med samtykket avhuket, og NABE sender aldri e-post selv. */
(function nyhetsbrev() {
  const boks = document.getElementById('settOppsett');
  if (!boks) return;
  let gruppe = null;

  async function hent() {
    try { return await (await fetch('/api/nyhetsbrev', {cache: 'no-store'})).json(); } catch { return null; }
  }
  async function send(sti, kropp) {
    try {
      const r = await fetch(sti, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(kropp || {})});
      return await r.json();
    } catch { return {status: 'error', error: T('Fikk ikke kontakt med NABE', 'Could not reach NABE')}; }
  }

  function tegn(s) {
    if (!s || !s.oppsatt) { if (gruppe) { gruppe.remove(); gruppe = null; } return; }
    if (!gruppe) {
      gruppe = document.createElement('div');
      gruppe.className = 'sett-gruppe';
      gruppe.id = 'nyhetsbrevGruppe';
      boks.append(gruppe);
    }
    const tittel = `<div class="tema-tittel">${T('Nyhetsbrev', 'Newsletter')}</div>`;
    const ingress = `<div class="nb-ingress">${T('Én e-post for hver stor oppdatering, med det nye på vanlig norsk. Ingenting annet sendes. Du melder deg av med lenken i hver e-post.',
      'One e-mail for each big update, with what is new in plain words. Nothing else is sent. You unsubscribe with the link in every e-mail.')}</div>`;
    if (s.paameldt) {
      gruppe.innerHTML = `${tittel}${ingress}<div class="nb-rad"><span class="nb-adresse">${esc(T('Påmeldt: ', 'Subscribed: ') + s.epost)}</span>
        <button type="button" class="btn" data-nb="glem">${T('Fjern adressen her', 'Forget the address here')}</button></div>
        <div class="nb-liten">${T('Dette fjerner bare adressen fra NABE. Selve påmeldingen avsluttes med lenken i e-posten.', 'This only removes the address from NABE. The subscription itself is ended with the link in the e-mail.')}</div>`;
    } else {
      gruppe.innerHTML = `${tittel}${ingress}
        <div class="nb-rad"><input id="nbEpost" class="field" type="email" autocomplete="email" spellcheck="false" placeholder="${esc(T('din@epost.no', 'you@example.com'))}">
          <button type="button" class="btn primary" data-nb="meld" disabled>${T('Meld meg på', 'Subscribe')}</button></div>
        <label class="nb-samtykke"><input type="checkbox" id="nbSamtykke"> <span>${T('Jeg godtar at adressen min sendes til e-posttjenesten som sender nyhetsbrevet, og brukes bare til det.', 'I agree that my address is sent to the e-mail service that sends the newsletter, and used only for that.')}</span></label>
        <div class="nb-liten" id="nbMelding" aria-live="polite"></div>`;
      const ep = gruppe.querySelector('#nbEpost'), sam = gruppe.querySelector('#nbSamtykke'), kn = gruppe.querySelector('[data-nb=meld]');
      const synk = () => { kn.disabled = !(sam.checked && /.+@.+\..+/.test(ep.value.trim())); };
      ep.addEventListener('input', synk); sam.addEventListener('change', synk);
    }
  }

  boks.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-nb]');
    if (!b || !gruppe || !gruppe.contains(b)) return;
    if (b.dataset.nb === 'glem') { tegn(await send('/api/nyhetsbrev/glem')); toast(T('Adressen er fjernet fra NABE', 'The address is removed from NABE')); return; }
    const ep = gruppe.querySelector('#nbEpost'), sam = gruppe.querySelector('#nbSamtykke');
    b.disabled = true;
    const r = await send('/api/nyhetsbrev/meld', {epost: ep.value.trim(), samtykke: sam.checked});
    if (r.status === 'done') { tegn(r); toast(T('Påmeldt. Sjekk e-posten din om tjenesten ber om å bekrefte.', 'Subscribed. Check your e-mail if the service asks you to confirm.')); }
    else { const m = gruppe.querySelector('#nbMelding'); if (m) m.textContent = r.error || T('Fikk ikke meldt deg på. Er PC-en på nett?', 'Could not sign you up. Is the PC online?'); b.disabled = false; }
  });

  hent().then(tegn);
})();
