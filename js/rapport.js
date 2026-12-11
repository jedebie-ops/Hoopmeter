// Hoopmeter – rapporten: weergave/print, CSV en een los HTML-bestand, plus delen.

import {
  berekenHoop,
  totaalHopen,
  formatGetal,
  formatInvoer,
  formatDatum,
  matenTekst,
  maakCsv,
  veiligeBestandsnaam,
  VORMEN,
} from './core.js';
import { el } from './dom.js';

const SCHATTING =
  'Dit zijn schattingen op basis van een vaste vorm en gemeten maten. De werkelijke hoeveelheid kan afwijken. ' +
  'Controleer het gewicht met een weegbon of bij de leverancier.';

function tijdTekst(datum) {
  const d = `${String(datum.getDate()).padStart(2, '0')}-${String(datum.getMonth() + 1).padStart(2, '0')}-${datum.getFullYear()}`;
  const t = `${String(datum.getHours()).padStart(2, '0')}:${String(datum.getMinutes()).padStart(2, '0')}`;
  return `${d} om ${t}`;
}

function gpsTekst(gps) {
  if (!gps) return '';
  const n = (x) => x.toLocaleString('nl-NL', { minimumFractionDigits: 5, maximumFractionDigits: 5 });
  const nauw = Number.isFinite(gps.nauwkeurigheid) ? ` (± ${Math.round(gps.nauwkeurigheid)} m)` : '';
  return `${n(gps.lat)}, ${n(gps.lon)}${nauw}`;
}

const pct = (f) => `${formatInvoer(f * 100)}%`;

/**
 * Bouwt het rapport als element. `hopen` is één hoop (rapport per hoop) of alle hopen van het project.
 */
export function maakRapport({ project, hopen, instellingen, gemaakt = new Date(), perHoop = false }) {
  const rijen = hopen.map((h) => ({ hoop: h, r: berekenHoop(h, instellingen) }));
  const totaal = totaalHopen(rijen.map((x) => x.r));
  const titel = perHoop ? `Rapport ${hopen[0]?.naam ?? ''}` : `Rapport ${project.naam}`;

  const kop = el('header', {},
    el('h2', {}, titel),
    el('p', { class: 'rapport-sub' },
      perHoop ? `Project ${project.naam}. ` : '',
      `Gemaakt op ${tijdTekst(gemaakt)} met Hoopmeter.`),
  );

  const projectGegevens = el('dl', { class: 'gegevens' },
    el('dt', {}, 'Project'), el('dd', {}, project.naam),
    project.locatie ? [el('dt', {}, 'Locatie'), el('dd', {}, project.locatie)] : null,
    el('dt', {}, 'Aantal hopen'), el('dd', {}, String(hopen.length)),
  );

  const tabel = el('table', {},
    el('thead', {}, el('tr', {},
      el('th', {}, 'Hoop'),
      el('th', {}, 'Materiaal'),
      el('th', {}, 'Vorm en maten'),
      el('th', { class: 'getal' }, 'Volume (m³)'),
      el('th', { class: 'getal' }, 'Marge (m³)'),
      el('th', { class: 'getal' }, 'Dichtheid (t/m³)'),
      el('th', { class: 'getal' }, 'Gewicht (t)'),
      el('th', { class: 'getal' }, 'Marge (t)'),
    )),
    el('tbody', {}, rijen.map(({ hoop, r }) => el('tr', {},
      el('td', {}, hoop.naam, hoop.datum ? el('span', { class: 'klein' }, formatDatum(hoop.datum)) : null),
      el('td', {}, hoop.materiaalNaam || '–'),
      el('td', {}, VORMEN[hoop.vorm]?.naam ?? '', el('br'), matenTekst(hoop.vorm, hoop.maten)),
      el('td', { class: 'getal' }, r.volume === null ? 'maten onvolledig' : formatGetal(r.volume, 1)),
      el('td', { class: 'getal' }, r.sigma === null ? '' : `± ${formatGetal(r.sigma, 1)}`),
      el('td', { class: 'getal' }, r.dichtheid === null ? '–' : formatGetal(r.dichtheid, 2)),
      el('td', { class: 'getal' }, r.ton === null ? '–' : formatGetal(r.ton, 1)),
      el('td', { class: 'getal' }, r.sigmaTon === null ? '' : `± ${formatGetal(r.sigmaTon, 1)}`),
    ))),
    hopen.length > 1
      ? el('tfoot', {}, el('tr', {},
        el('td', { colspan: '3' }, `Totaal (${totaal.geteld} ${totaal.geteld === 1 ? 'hoop' : 'hopen'})`),
        el('td', { class: 'getal' }, formatGetal(totaal.volume, 1)),
        el('td', { class: 'getal' }, `± ${formatGetal(totaal.sigma, 1)}`),
        el('td', {}, ''),
        el('td', { class: 'getal' }, formatGetal(totaal.ton, 1)),
        el('td', { class: 'getal' }, `± ${formatGetal(totaal.sigmaTon, 1)}`),
      ))
      : null,
  );

  const details = rijen.map(({ hoop, r }) => el('section', { class: 'rapport-hoop' },
    el('h3', {}, hoop.naam),
    el('dl', { class: 'gegevens' },
      el('dt', {}, 'Methode'), el('dd', {}, 'A: vorm en maten'),
      el('dt', {}, 'Vorm'), el('dd', {}, VORMEN[hoop.vorm]?.naam ?? ''),
      ...(VORMEN[hoop.vorm]?.maten ?? []).map((m) => [
        el('dt', {}, `${m.label} (${m.symbool})`),
        el('dd', {}, typeof hoop.maten?.[m.key] === 'number' ? `${formatGetal(hoop.maten[m.key], 2)} m` : 'niet ingevuld'),
      ]),
      el('dt', {}, 'Meetonzekerheid per maat'), el('dd', {}, `± ${formatGetal(r.meetOnzekerheid, 2)} m`),
      el('dt', {}, 'Vormafwijking'), el('dd', {}, pct(r.vormAfwijking)),
      el('dt', {}, 'Materiaal'), el('dd', {}, hoop.materiaalNaam || '–'),
      el('dt', {}, 'Dichtheid (indicatief)'), el('dd', {}, r.dichtheid === null ? '–' : `${formatGetal(r.dichtheid, 2)} t/m³`),
      hoop.datum ? [el('dt', {}, 'Datum meting'), el('dd', {}, formatDatum(hoop.datum))] : null,
      hoop.locatie ? [el('dt', {}, 'Locatie'), el('dd', {}, hoop.locatie)] : null,
      hoop.gps ? [el('dt', {}, 'GPS-positie'), el('dd', {}, gpsTekst(hoop.gps))] : null,
      el('dt', {}, 'Volume'), el('dd', {}, r.volume === null ? 'maten onvolledig' : [el('span', { class: 'heel' }, `${formatGetal(r.volume, 1)} m³`), ' ', el('span', { class: 'heel' }, `± ${formatGetal(r.sigma, 1)} m³`)]),
      el('dt', {}, 'Gewicht'), el('dd', {}, r.ton === null ? '–' : [el('span', { class: 'heel' }, `${formatGetal(r.ton, 1)} ton`), ' ', el('span', { class: 'heel' }, `± ${formatGetal(r.sigmaTon, 1)} ton`)]),
    ),
    hoop.notities ? el('p', {}, el('strong', {}, 'Notities: '), hoop.notities) : null,
  ));

  const aannames = el('ul', {},
    el('li', {}, 'Methode A: het volume is berekend met een vaste vorm. Een echte hoop wijkt daar altijd wat van af.'),
    el('li', {}, 'De marge combineert de meetonzekerheid van elke maat (doorgerekend via de formule) en de vormafwijking, kwadratisch opgeteld. De marge is indicatief en geen garantie.'),
    hopen.length > 1 ? el('li', {}, 'Bij het totaal zijn de marges van de hopen als onafhankelijk opgeteld.') : null,
    el('li', {}, 'De dichtheid is een indicatieve waarde. De onzekerheid in de dichtheid zit niet in de marge.'),
    el('li', {}, 'Aangenomen is dat de hoop op een vlakke ondergrond ligt.'),
  );

  return el('article', { class: 'rapport', 'data-rapport': '' },
    kop,
    el('p', { class: 'schatting' }, SCHATTING),
    projectGegevens,
    el('h3', {}, 'Overzicht'),
    el('div', { class: 'tabel-scroll' }, tabel),
    perHoop ? null : el('h3', {}, 'Per hoop'),
    details,
    el('h3', {}, 'Aannames'),
    aannames,
    el('p', { class: 'rapport-sub' }, 'Berekend op het toestel met Hoopmeter. Er zijn geen gegevens naar een server gestuurd.'),
  );
}

/** CSV voor Excel: puntkomma's, decimale komma, UTF-8 met BOM. */
export function maakCsvTekst({ project, hopen, instellingen }) {
  const kop = [
    'Project', 'Hoop', 'Materiaal', 'Datum', 'Locatie', 'Breedtegraad', 'Lengtegraad',
    'Methode', 'Vorm', 'Maten', 'Volume (m3)', 'Marge (m3)', 'Dichtheid (t/m3)', 'Gewicht (ton)',
    'Marge (ton)', 'Meetonzekerheid (m)', 'Vormafwijking (%)', 'Notities',
  ];
  const resultaten = [];
  const rijen = hopen.map((h) => {
    const r = berekenHoop(h, instellingen);
    resultaten.push(r);
    return [
      project.naam, h.naam, h.materiaalNaam || '', formatDatum(h.datum), h.locatie || '',
      h.gps ? { getal: h.gps.lat, decimalen: 6 } : '', h.gps ? { getal: h.gps.lon, decimalen: 6 } : '',
      'A: vorm en maten', VORMEN[h.vorm]?.naam ?? '', matenTekst(h.vorm, h.maten),
      r.volume, r.sigma, r.dichtheid === null ? null : { getal: r.dichtheid, decimalen: 3 }, r.ton, r.sigmaTon,
      { getal: r.meetOnzekerheid, decimalen: 3 }, { getal: r.vormAfwijking * 100, decimalen: 1 }, h.notities || '',
    ];
  });
  const t = totaalHopen(resultaten);
  return maakCsv([
    kop,
    ...rijen,
    [],
    ['Totaal', `${t.geteld} hopen`, '', '', '', '', '', '', '', '', t.volume, t.sigma, '', t.ton, t.sigmaTon],
    [],
    [`Schatting: ${SCHATTING}`],
  ]);
}

const LOS_CSS = `
body{font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#14212B;margin:24px;max-width:60rem}
h2{font-size:1.5rem;margin:0 0 .25rem}h3{font-size:1.1rem;margin:1.5rem 0 .5rem}
.rapport-sub{color:#46545E}
.schatting{margin:1rem 0;padding:.7rem .9rem;border-left:6px solid #F2B705;background:#FFF3C7;font-weight:600}
table{width:100%;border-collapse:collapse;font-size:.95rem}
th,td{padding:.45rem .5rem;border-bottom:1px solid #CDD5D8;text-align:left;vertical-align:top}
th{font-size:.85rem;color:#46545E}.getal{text-align:right;white-space:nowrap}.heel{white-space:nowrap}td .klein{display:block;white-space:nowrap;color:#46545E;font-size:.85rem}.rapport-hoop dl{max-width:36rem}@media print{.rapport-hoop,tr{break-inside:avoid}}
tfoot td{font-weight:700;border-top:2px solid #14212B;border-bottom:0}
.gegevens{display:grid;grid-template-columns:auto 1fr;gap:.25rem 1rem;margin:0}
.gegevens dt{color:#46545E}.gegevens dd{margin:0;font-weight:600}
.tabel-scroll{overflow-x:auto}
@media print{body{margin:0;font-size:10.5pt}@page{size:A4;margin:14mm}}
`;

function htmlEscape(t) {
  return String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Los HTML-bestand van het rapport, te openen in elke browser. */
export function maakHtmlTekst(rapportEl, titel) {
  return `<!doctype html>
<html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${htmlEscape(titel)}</title><style>${LOS_CSS}</style></head>
<body>${rapportEl.outerHTML}</body></html>
`;
}

export function bestandsnaam(basis, extensie) {
  return `${veiligeBestandsnaam(basis)}.${extensie}`;
}

export function maakBestand(tekst, naam, type) {
  return new File([tekst], naam, { type, lastModified: Date.now() });
}

/** Kan dit toestel deze bestanden delen via het deelmenu? */
export function kanDelen(bestanden) {
  try {
    return Boolean(navigator.share && navigator.canShare && navigator.canShare({ files: bestanden }));
  } catch {
    return false;
  }
}

/** Downloadt een bestand via een tijdelijke link. */
export function download(bestand) {
  const url = URL.createObjectURL(bestand);
  const a = el('a', { href: url, download: bestand.name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/**
 * Deelt bestanden via het deelmenu; lukt dat niet, dan downloaden.
 * Roep dit direct vanuit een tik aan (de bestanden moeten al klaar zijn),
 * anders weigert Safari het delen.
 * Geeft 'gedeeld', 'geannuleerd' of 'gedownload'.
 */
export async function deel(bestanden, { titel, tekst }) {
  if (kanDelen(bestanden)) {
    try {
      await navigator.share({ files: bestanden, title: titel, text: tekst });
      return 'gedeeld';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'geannuleerd';
    }
  }
  bestanden.forEach(download);
  return 'gedownload';
}
