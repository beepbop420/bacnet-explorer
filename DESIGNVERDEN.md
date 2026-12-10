# NABE: designverden «Kontrollrommet»

Rolig, tett og presis, som et kontrollrom med lyset dempet. Ett tydelig fokus om gangen.

## Bevegelse
- Alt som kommer, kommer med en fjær (`--vf-inn`, `--vf-ark` for paneler). Alt som går, går synlig og like lenge som det kom (`--vf-ut`, 340 til 460 ms).
- Aldri translateY(20px) og fade som eneste grep. Dialoger vokser ut av sin egen skala, menyer felles opp fra knappen.
- Tall teller seg til ny verdi (520 ms). Tekst som byttes toner over (320 ms). En tynn strøm løper under topplinja når nye verdier kommer inn. Ingen prikker.
- Varigheter: 90, 160, 300, 460 ms (`--vf-t1` til `--vf-t4`). Alt kan slås av under Innstillinger, Bevegelse, og følger «reduser bevegelse» i systemet.

## Form
- Radier 4, 8, 12, 16 px (`--vf-r1` til `--vf-r4`). Indre radius = ytre radius minus avstanden inn.
- Høyder (`--vf-h1` til `--vf-h3`): bare flytende lag får skygge, med flere lag og en tynn kant. Egne verdier for lyst og mørkt tema.

## Identitet
- Logoen med antenne og lysdiode kommer inn med en liten fjær ved oppstart. Humor i replikkene, ikke i fargene.
- Farge betyr bare tilstand. Ingen fargede statusprikker. Kontrasten skal tåle fargeblindhet.

Kilder lest: Zed (50/150/300 ms), Grafana (150/225/195/300 ms, radier 4/6/10), Twenty (radier 2/4/8/16, «lukking speiler åpning»), tldraw, Uptime Kuma, Sonner, Vaul (`cubic-bezier(.32,.72,0,1)`), Radix Themes (skyggelag).
