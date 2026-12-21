// Hoopmeter – rapporten: weergave/print, CSV en een los HTML-bestand, plus delen.

import {
  berekenHoop,
  totaalHopen,
  formatGetal,
  formatInvoer,
  formatDatum,
  matenTekst,
  methodeCode,
  methodeTekst,
  bronTekst,
  maakCsv,
  veiligeBestandsnaam,
  scanDetail,
  scanTekst,
  inhoudTekst,
  OMTREK_BRONNEN,
  ASSEN,
  VORMEN,
} from './core.js';
import { el } from './dom.js';

const SCHATTING =
  'Dit zijn schattingen op basis van een vaste vorm met gemeten maten, of van een scan. De werkelijke hoeveelheid kan afwijken. ' +
  'Controleer het gewicht met een weegbon of bij de leverancier.';

const isScan = (hoop) => methodeCode(hoop) === 'D';
const celTekst = (c) => (Number.isFinite(c) ? `${formatGetal(c, c < 0.01 ? 3 : 2)} m` : '–');

/** Gegevens van de scan voor het rapport (methode D). */
function scanRegels(hoop) {
  const s = hoop.scan || {};
  const u = s.uitkomst || {};
  const regel = (dt, dd) => [el('dt', {}, dt), el('dd', {}, dd)];
  const basis = s.basis && s.basis.soort === 'horizontaal'
    ? `horizontaal op ${formatGetal(s.basis.hoogte, 2)} m`
    : `automatisch langs de omtrek${Number.isFinite(u.helling) ? `, helling ${formatGetal(u.helling, 1)}%` : ''}`;
  return [
    regel('Scanbestand', `${s.bestand || 'scan'}${s.formaat ? ` (${s.formaat})` : ''}`),
    Number.isFinite(s.punten) ? regel('Punten', s.punten.toLocaleString('nl-NL')) : null,
    s.datum ? regel('Scan ingelezen', formatDatum(s.datum)) : null,
    regel('As naar boven', `${ASSEN[s.as] ?? 'Z'}${s.omgekeerd ? ', omgedraaid' : ''}`),
    regel('Schaalfactor', formatInvoer(Number.isFinite(s.schaal) ? s.schaal : 1)),
    regel('Celgrootte', celTekst(s.cel)),
    Object.prototype.hasOwnProperty.call(OMTREK_BRONNEN, s.omtrekBron) ? regel('Omtrek', OMTREK_BRONNEN[s.omtrekBron].replace(/^omtrek /, '')) : null,
    regel('Basisvlak', basis),
    Number.isFinite(u.rms) ? regel('Afwijking van de grond (RMS)', `${formatGetal(u.rms, 3)} m`) : null,
    regel('Drempel', `${formatGetal(Number.isFinite(s.drempel) ? s.drempel : 0.05, 2)} m`),
    Number.isFinite(u.oppervlak) ? regel('Oppervlak van de hoop', `${formatGetal(u.oppervlak, 1)} m²`) : null,
    Number.isFinite(u.aangevuld) ? regel('Aangevulde cellen', `${formatGetal(u.aangevuld * 100, 0)}%`) : null,
    Number.isInteger(u.uitschieters) && u.uitschieters > 0 ? regel('Losse uitschieters genegeerd', `${u.uitschieters} ${u.uitschieters === 1 ? 'cel' : 'cellen'}`) : null,
    Number.isFinite(u.perCm) && u.perCm > 0
      ? regel('Gevoeligheid', `elke centimeter dat de scan de buitenkant te ruim legt, scheelt ongeveer ${u.perCm < 1 ? `${formatGetal(u.perCm * 1000, 0)} liter` : `${formatGetal(u.perCm, 1)} m³`}`)
      : null,
  ];
}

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
 * fotos: { [hoopId]: { src (data-URL), breedte, hoogte } } met de foto en de gezette lijnen.
 * kaarten: { [hoopId]: { src, breedte, hoogte } } met de hoogtekaart van de scan.
 */
export function maakRapport({ project, hopen, instellingen, gemaakt = new Date(), perHoop = false, fotos = {}, kaarten = {} }) {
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
      isScan(hoop)
        ? el('td', {}, 'Scan', el('br'), scanDetail(hoop.scan))
        : el('td', {}, VORMEN[hoop.vorm]?.naam ?? '', el('br'), matenTekst(hoop.vorm, hoop.maten, hoop.matenBron)),
      el('td', { class: 'getal' }, r.volume === null ? (isScan(hoop) ? 'geen scan' : 'maten onvolledig') : formatGetal(r.volume, 1)),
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

  const maatTekst = (hoop, key) => {
    const w = hoop.maten?.[key];
    if (typeof w !== 'number') return 'niet ingevuld';
    const bron = hoop.matenBron?.[key];
    const gemeten = bron === 'foto' || bron === 'kantel';
    return gemeten ? `${formatGetal(w, 2)} m (${bronTekst(bron, hoop.maatSigma?.[key])})` : `${formatGetal(w, 2)} m`;
  };
  const details = rijen.map(({ hoop, r }) => el('section', { class: 'rapport-hoop' },
    el('h3', {}, hoop.naam),
    el('dl', { class: 'gegevens' },
      el('dt', {}, 'Methode'), el('dd', {}, methodeTekst(hoop)),
      isScan(hoop) ? scanRegels(hoop) : [
        el('dt', {}, 'Vorm'), el('dd', {}, VORMEN[hoop.vorm]?.naam ?? ''),
        ...(VORMEN[hoop.vorm]?.maten ?? []).map((m) => [
          el('dt', {}, `${m.label} (${m.symbool})`),
          el('dd', {}, maatTekst(hoop, m.key)),
        ]),
        el('dt', {}, methodeCode(hoop) === 'A' ? 'Meetonzekerheid per maat' : 'Meetonzekerheid per zelf ingevulde maat'),
        el('dd', {}, `± ${formatGetal(r.meetOnzekerheid, 2)} m`),
        el('dt', {}, 'Vormafwijking'), el('dd', {}, pct(r.vormAfwijking)),
      ],
      el('dt', {}, 'Materiaal'), el('dd', {}, hoop.materiaalNaam || '–'),
      el('dt', {}, 'Dichtheid (indicatief)'), el('dd', {}, r.dichtheid === null ? '–' : `${formatGetal(r.dichtheid, 2)} t/m³`),
      hoop.datum ? [el('dt', {}, 'Datum meting'), el('dd', {}, formatDatum(hoop.datum))] : null,
      hoop.locatie ? [el('dt', {}, 'Locatie'), el('dd', {}, hoop.locatie)] : null,
      hoop.gps ? [el('dt', {}, 'GPS-positie'), el('dd', {}, gpsTekst(hoop.gps))] : null,
      el('dt', {}, 'Volume'), el('dd', {}, r.volume === null ? (isScan(hoop) ? 'geen scan' : 'maten onvolledig') : [
        el('span', { class: 'heel' }, `${formatGetal(r.volume, 1)} m³`), ' ', el('span', { class: 'heel' }, `± ${formatGetal(r.sigma, 1)} m³`),
        r.volume > 0 && r.volume < 1 ? [' ', el('span', { class: 'heel' }, `(= ${inhoudTekst(r.volume, r.volume)} ± ${inhoudTekst(r.sigma, r.volume)})`)] : null,
      ]),
      el('dt', {}, 'Gewicht'), el('dd', {}, r.ton === null ? '–' : [el('span', { class: 'heel' }, `${formatGetal(r.ton, 1)} ton`), ' ', el('span', { class: 'heel' }, `± ${formatGetal(r.sigmaTon, 1)} ton`)]),
    ),
    hoop.notities ? el('p', {}, el('strong', {}, 'Notities: '), hoop.notities) : null,
    fotos[hoop.id]
      ? el('figure', { class: 'rapport-foto' },
        el('img', { src: fotos[hoop.id].src, width: String(fotos[hoop.id].breedte), height: String(fotos[hoop.id].hoogte), alt: `Foto van ${hoop.naam} met de gezette meetlijnen` }),
        el('figcaption', {}, 'Foto met referentie (geel), voetlijn (blauw), hoogte (rood) en bovenkant (groen).'))
      : null,
    kaarten[hoop.id]
      ? el('figure', { class: 'rapport-foto' },
        el('img', { src: kaarten[hoop.id].src, width: String(kaarten[hoop.id].breedte), height: String(kaarten[hoop.id].hoogte), alt: `Hoogtekaart van ${hoop.naam} met de omtrek` }),
        el('figcaption', {}, 'Hoogtekaart in bovenaanzicht met de omtrek (geel). Lichter is lager; buiten de omtrek telt niet mee.'))
      : null,
  ));
  const metB = hopen.some((h) => methodeCode(h).includes('B'));
  const metC = hopen.some((h) => methodeCode(h).includes('C'));
  const metD = hopen.some(isScan);
  const metVorm = hopen.some((h) => !isScan(h));

  const aannames = el('ul', {},
    metVorm ? el('li', {}, 'Methode A: het volume is berekend met een vaste vorm. Een echte hoop wijkt daar altijd wat van af.') : null,
    metVorm ? el('li', {}, 'De marge combineert de meetonzekerheid van elke maat (doorgerekend via de formule) en de vormafwijking, kwadratisch opgeteld. De marge is indicatief en geen garantie.') : null,
    metB ? el('li', {}, 'Methode B: maten uit een foto, geschaald met een referentie van bekende lengte. Aangenomen is dat de camera haaks op de hoop stond en de referentie even ver weg stond als de hoop. Per fotomaat is 3% marge gerekend, plus de onzekerheid van de gezette punten.') : null,
    metC ? el('li', {}, 'Methode C: hoogte = ooghoogte + horizontale afstand × tan(hoek), met de afstand tot recht onder de top. Gerekend is met ± 1° voor de hoek (meer als de metingen meer spreiden) en de opgegeven meetfout van de afstand. Aangenomen is vlak terrein tussen meter en hoop.') : null,
    metB || metC ? el('li', {}, 'Bij een gemeten maat vervangt de marge van de foto of de kantelsensor de vaste meetonzekerheid per maat.') : null,
    metD ? el('li', {}, 'Methode D: volume uit een scan (puntenwolk). De punten zijn per cel van een raster gemiddeld; lege cellen binnen de omtrek zijn aangevuld uit de buurcellen. Cellen met één of twee losse punten die duidelijk boven al hun buren zweven, tellen als leeg. Het basisvlak is met de kleinste kwadraten gefit op de grond in een strook langs de binnenkant van de omtrek (hooguit 0,5 m breed, smaller bij een kleine omtrek), waarbij afwijkende punten (meer dan 2σ) afvallen, of ligt horizontaal op een opgegeven hoogte. Alleen cellen die meer dan de drempel boven het basisvlak liggen, tellen mee.') : null,
    metD ? el('li', {}, 'Bij een scan combineert de marge de afwijking van de grond ten opzichte van het basisvlak (oppervlak × RMS) en het verschil met een twee keer zo grove cel, kwadratisch opgeteld. De schaal en de volledigheid van de scan zelf zitten niet in de marge. De marge is indicatief en geen garantie.') : null,
    hopen.length > 1 ? el('li', {}, 'Bij het totaal zijn de marges van de hopen als onafhankelijk opgeteld.') : null,
    el('li', {}, 'De dichtheid is een indicatieve waarde. De onzekerheid in de dichtheid zit niet in de marge.'),
    metVorm ? el('li', {}, 'Bij vorm en maten is aangenomen dat de hoop op een vlakke ondergrond ligt.') : null,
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
      methodeCode(h),
      isScan(h) ? 'Scan' : VORMEN[h.vorm]?.naam ?? '',
      isScan(h) ? scanTekst(h.scan) : matenTekst(h.vorm, h.maten, h.matenBron),
      r.volume, r.sigma, r.dichtheid === null ? null : { getal: r.dichtheid, decimalen: 3 }, r.ton, r.sigmaTon,
      isScan(h) ? '' : { getal: r.meetOnzekerheid, decimalen: 3 },
      isScan(h) ? '' : { getal: r.vormAfwijking * 100, decimalen: 1 },
      h.notities || '',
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
th{font-size:.85rem;color:#46545E}.rapport-foto{margin:.75rem 0 0}.rapport-foto img{display:block;max-width:100%;height:auto;border:1px solid #CDD5D8}.rapport-foto figcaption{color:#46545E;font-size:.85rem;margin-top:.25rem}.getal{text-align:right;white-space:nowrap}.heel{white-space:nowrap}td .klein{display:block;white-space:nowrap;color:#46545E;font-size:.85rem}.rapport-hoop dl{max-width:36rem;grid-template-columns:minmax(7.5rem,38%) 1fr}@media print{.rapport-hoop,tr{break-inside:avoid}}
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
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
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
