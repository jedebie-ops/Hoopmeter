// Hoopmeter – methode D: volume uit een scan (puntenwolk).
// Het bestand wordt in een Web Worker gelezen (import-worker.js), in blokken, en
// blijft op het toestel. Bewaard worden alleen de uitkomst, de instellingen, de
// omtrek en een afbeelding van de hoogtekaart.
// Alle tekst uit het bestand (zoals de naam) gaat als tekst het scherm in, nooit als HTML.

import * as core from './core.js';
import * as db from './db.js';
import * as pw from './puntenwolk.js';
import { el, icoon } from './dom.js';
import { download } from './rapport.js';
import { getalVeld, knop } from './velden.js';
import { maakZoomvlak, KLEUR } from './zoomvlak.js';

// Sequentiële kleurschaal voor de hoogte: één tint (blauw), van licht naar donker.
// In het donkere thema loopt hij andersom, zodat lage delen wegvallen tegen de achtergrond.
const BLAUW = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'];
const OMTREK_KLEUR = '#F2B705';
const BUITEN = 'rgba(11, 16, 19, 0.55)';
const KAART_BREEDTE = 720;
const MAX_GESCHIEDENIS = 100;

const isDonker = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

function rgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

/** Kleurtabel met 256 stappen: [r, g, b, r, g, b, ...]. */
function kleurTabel(donker) {
  const stappen = (donker ? [...BLAUW].reverse() : BLAUW).map(rgb);
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i += 1) {
    const t = (i / 255) * (stappen.length - 1);
    const a = Math.floor(t);
    const b = Math.min(stappen.length - 1, a + 1);
    const f = t - a;
    for (let c = 0; c < 3; c += 1) lut[i * 3 + c] = Math.round(stappen[a][c] + (stappen[b][c] - stappen[a][c]) * f);
  }
  return lut;
}

/** Bereik van de kleurschaal: 1% tot 99% van de hoogtes, zodat losse uitschieters niet alles bepalen. */
function hoogteBereik(hoogte) {
  const stap = Math.max(1, Math.floor(hoogte.length / 200000));
  const w = [];
  for (let k = 0; k < hoogte.length; k += stap) if (!Number.isNaN(hoogte[k])) w.push(hoogte[k]);
  if (w.length === 0) return { laag: 0, hoog: 1 };
  w.sort((a, b) => a - b);
  const laag = w[Math.floor(0.01 * (w.length - 1))];
  const hoog = w[Math.ceil(0.99 * (w.length - 1))];
  return hoog - laag > 1e-6 ? { laag, hoog } : { laag: laag - 0.5, hoog: laag + 0.5 };
}

/** Hoogtekaart als canvas met één pixel per cel (noorden = +v boven). Lege cellen zijn doorzichtig. */
function tekenRaster(R, bereik, lut) {
  const c = document.createElement('canvas');
  c.width = R.nx;
  c.height = R.ny;
  const ctx = c.getContext('2d');
  const beeld = ctx.createImageData(R.nx, R.ny);
  const d = beeld.data;
  const f = 255 / (bereik.hoog - bereik.laag);
  for (let j = 0; j < R.ny; j += 1) {
    const rij = R.ny - 1 - j;
    for (let i = 0; i < R.nx; i += 1) {
      const w = R.hoogte[j * R.nx + i];
      if (Number.isNaN(w)) continue;
      let t = Math.round((w - bereik.laag) * f);
      t = t < 0 ? 0 : t > 255 ? 255 : t;
      const p = (rij * R.nx + i) * 4;
      d[p] = lut[t * 3];
      d[p + 1] = lut[t * 3 + 1];
      d[p + 2] = lut[t * 3 + 2];
      d[p + 3] = 255;
    }
  }
  ctx.putImageData(beeld, 0, 0);
  return c;
}

function tekenLegenda(ctx, x, y, breedte, hoogte, lut) {
  for (let i = 0; i < breedte; i += 1) {
    const t = Math.round((i / Math.max(1, breedte - 1)) * 255);
    ctx.fillStyle = `rgb(${lut[t * 3]}, ${lut[t * 3 + 1]}, ${lut[t * 3 + 2]})`;
    ctx.fillRect(x + i, y, 1, hoogte);
  }
}

function omtrekPad(ctx, pts, sluit) {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  if (sluit) ctx.closePath();
}

/** Tekent de omtrek (en het gebied erbuiten donkerder) in schermcoördinaten. */
function tekenOmtrek(ctx, pts, { actief = -1, punten = true, dikte = 1, buiten = BUITEN } = {}) {
  if (pts.length >= 3) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-1e5, -1e5, 2e5, 2e5);
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = buiten;
    ctx.fill('evenodd');
    ctx.restore();
  }
  if (pts.length >= 2) {
    ctx.save();
    ctx.lineJoin = 'round';
    omtrekPad(ctx, pts, pts.length >= 3);
    ctx.strokeStyle = KLEUR.donker;
    ctx.lineWidth = 6 * dikte;
    ctx.stroke();
    ctx.strokeStyle = OMTREK_KLEUR;
    ctx.lineWidth = 3 * dikte;
    ctx.stroke();
    ctx.restore();
  }
  if (!punten) return;
  pts.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, i === actief ? 11 : 8, 0, 2 * Math.PI);
    ctx.fillStyle = OMTREK_KLEUR;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = KLEUR.donker;
    ctx.stroke();
  });
}

const rond3 = (x) => Math.round(x * 1000) / 1000;

function aantalTekst(n) {
  if (!Number.isFinite(n)) return '–';
  if (n >= 1e6) return `${core.formatGetal(n / 1e6, 1)} miljoen`;
  return Math.round(n).toLocaleString('nl-NL');
}

function bytesTekst(b) {
  if (!Number.isFinite(b)) return '';
  if (b >= 1024 * 1024) return `${core.formatGetal(b / (1024 * 1024), 1)} MB`;
  return `${core.formatGetal(Math.max(1, b / 1024), 0)} kB`;
}

/** Een File maken als dat kan; oudere browsers krijgen een Blob (de naam gaat apart mee). */
function maakBestand(bytes, naam) {
  try {
    return new File([bytes], naam, { type: 'application/octet-stream' });
  } catch {
    return new Blob([bytes], { type: 'application/octet-stream' });
  }
}

function leesBuffer(blob) {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((ok, fout) => {
    const lezer = new FileReader();
    lezer.onload = () => ok(lezer.result);
    lezer.onerror = () => fout(lezer.error);
    lezer.readAsArrayBuffer(blob);
  });
}

/**
 * Maakt de afbeelding van de hoogtekaart voor rapport en back-up: lichte kleurschaal,
 * witte achtergrond, de omtrek en een legenda. Geeft een fotorecord of null.
 */
async function maakKaartRecord(R, omtrek) {
  try {
    const lut = kleurTabel(false);
    const bereik = hoogteBereik(R.hoogte);
    const bron = tekenRaster(R, bereik, lut);
    const f = Math.min(KAART_BREEDTE / R.nx, KAART_BREEDTE / R.ny);
    const kb = Math.max(1, Math.round(R.nx * f));
    const kh = Math.max(1, Math.round(R.ny * f));
    const breedte = Math.max(kb, 320);
    // Legenda meeschalen met de breedte, zodat hij in het rapport leesbaar blijft.
    const letter = Math.max(14, Math.round(breedte / 26));
    const balkH = Math.round(letter * 0.6);
    const legendaH = 12 + balkH + 8 + letter + 12;
    const hoogte = kh + legendaH;
    const c = document.createElement('canvas');
    c.width = breedte;
    c.height = hoogte;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, breedte, hoogte);
    const x0 = Math.round((breedte - kb) / 2);
    ctx.imageSmoothingEnabled = f < 1;
    ctx.drawImage(bron, x0, 0, kb, kh);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, kb, kh);
    ctx.clip();
    const pts = omtrek.map(([u, v]) => ({ x: x0 + ((u - R.u0) / R.cel) * f, y: (R.ny - (v - R.v0) / R.cel) * f }));
    tekenOmtrek(ctx, pts, { punten: false, dikte: 0.8, buiten: 'rgba(255, 255, 255, 0.65)' });
    ctx.restore();
    const rand = Math.round(letter * 0.6);
    tekenLegenda(ctx, rand, kh + 12, breedte - 2 * rand, balkH, lut);
    const tekstY = kh + 12 + balkH + 8;
    ctx.fillStyle = '#14212B';
    ctx.font = `${letter}px system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(`${core.formatGetal(bereik.laag, 2)} m`, rand, tekstY);
    ctx.textAlign = 'right';
    ctx.fillText(`${core.formatGetal(bereik.hoog, 2)} m`, breedte - rand, tekstY);
    ctx.textAlign = 'center';
    ctx.fillText('Hoogte (lichter = lager)', breedte / 2, tekstY);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    if (!blob) return null;
    return { id: db.maakId(), type: 'image/png', breedte, hoogte, data: await leesBuffer(blob) };
  } catch (e) {
    console.warn(e);
    return null;
  }
}

/** De bewaarde hoogtekaart van een hoop, voor het rapport en het hoopscherm. */
export async function kaartVoorRapport(hoop) {
  if (!hoop || hoop.volumeBron !== 'scan' || !hoop.scan || !hoop.scan.kaartId) return null;
  const record = await db.haal('fotos', hoop.scan.kaartId);
  if (!record || !FOTO_TYPE.test(record.type)) return null;
  return { src: `data:${record.type};base64,${db.naarBase64(record.data)}`, breedte: record.breedte, hoogte: record.hoogte };
}
const FOTO_TYPE = /^image\/(png|jpeg)$/;

function bestandKnop(tekst, { soort, testNaam, bijKies }) {
  // Geen accept-filter: scanbestanden (.las, .ply, .xyz) zijn voor de bestandskiezer vaak onbekend.
  const invoer = el('input', { type: 'file', 'aria-label': tekst, 'data-test': testNaam });
  invoer.addEventListener('change', () => {
    const bestand = invoer.files && invoer.files[0];
    invoer.value = '';
    if (bestand) bijKies(bestand);
  });
  return el('label', { class: `knop knop-${soort} knop-breed bestand-kiezen` }, icoon('upload'), tekst, invoer);
}

function segmenten(label, keuzes, bijKies) {
  const knoppen = keuzes.map((k) => el('button', {
    type: 'button', class: 'segment', 'data-test': k.test, 'aria-pressed': 'false', onclick: () => bijKies(k.waarde),
  }, k.tekst));
  const groep = el('div', { class: `segmenten segmenten-${keuzes.length}`, role: 'group', 'aria-label': label }, knoppen);
  groep.zet = (waarde) => keuzes.forEach((k, i) => knoppen[i].setAttribute('aria-pressed', String(k.waarde === waarde)));
  groep.knoppen = knoppen;
  return groep;
}

/**
 * Bouwt het scanscherm van een hoop.
 * hulp: { bevestig(opties), meld(tekst), terug(tekst), bewaarMetKaart(record|null, oudeKaartId) }
 * Geeft { element, opruimen }.
 */
export function bouwScanScherm(hoop, hulp) {
  const kanWorker = typeof Worker === 'function';
  let worker = null;
  let bestand = null; // { naam, grootte }
  let overzicht = null;
  let R = null; // raster uit de worker
  let bereik = null;
  let uitkomst = null;
  let vlak = null;
  let rasterNr = 0;
  let rekenNr = 0;
  let geschiedenis = [];
  let voorstel = null; // { nr, kandidaten, keuze } van het laatste omtrekvoorstel
  let wilVoorstel = false; // na het eerste raster van een nieuw bestand zelf een omtrek voorstellen
  let voorstelWacht = null; // { nr, auto }: het voorstel waar de worker nu aan rekent
  let uitVoorstel = null; // { nr, keuze }: uit welk voorstel de omtrek komt (gaat mee in ongedaan maken)
  const timers = {};
  const wachtend = new Set(); // vertraagde wijzigingen die nog niet zijn doorgerekend
  const instel = {
    as: 2, omgekeerd: false, schaal: 1, cel: null, omtrek: [], omtrekBron: null, basis: { soort: 'vlak', hoogte: null }, drempel: core.SCAN_DREMPEL,
  };

  const later = (naam, ms, fn) => {
    clearTimeout(timers[naam]);
    wachtend.add(naam);
    gebruikKnop.disabled = true;
    timers[naam] = setTimeout(() => {
      wachtend.delete(naam);
      fn();
      toonGebruikKnop();
    }, ms);
  };

  // ------------------------------------------------------------------ stap 1
  const stap1Fout = el('p', { class: 'waarschuwing', hidden: true, role: 'alert', 'data-test': 'scan-fout' });
  const voortgangTekst = el('p', { class: 'voortgang-tekst', 'aria-live': 'polite' });
  const voortgangBalk = el('progress', { max: '100', value: '0' });
  const voortgang = el('div', { class: 'scan-voortgang', hidden: true, 'data-test': 'scan-voortgang' },
    voortgangTekst, voortgangBalk,
    knop('Annuleren', { icoonNaam: 'stop', attrs: { 'data-test': 'scan-annuleren' }, bijKlik: () => annuleer() }),
  );
  const bestandInfo = el('p', { class: 'uitleg', hidden: true, 'data-test': 'scan-bestandsnaam' });

  const eerder = hoop.scan && hoop.scan.uitkomst
    ? el('p', { class: 'uitleg scan-eerder' },
      `Eerder ingelezen: ${hoop.scan.bestand || 'scan'}${Number.isFinite(hoop.scan.punten) ? ` (${aantalTekst(hoop.scan.punten)} punten)` : ''}`,
      hoop.scan.datum ? ` op ${core.formatDatum(hoop.scan.datum)}` : '',
      `, volume ${core.formatGetal(hoop.scan.uitkomst.volume, 1)} m³. Kies hetzelfde bestand opnieuw om de omtrek of instellingen aan te passen.`)
    : null;

  const stap1 = el('section', { class: 'vlak scan-stap', 'data-test': 'scan-stap-1' },
    el('h2', { class: 'kop' }, '1. Bestand'),
    el('p', {}, 'Scan de hoop met een LiDAR-scan-app en exporteer als LAS, PLY of XYZ naar Bestanden.'),
    eerder,
    kanWorker
      ? el('div', { class: 'knoppen knoppen-2' },
        bestandKnop('Kies scanbestand', { soort: 'primair', testNaam: 'scan-bestand', bijKies: (b) => start(b, b.name) }),
        knop('Oefenbestand gebruiken', { icoonNaam: 'plus', attrs: { 'data-test': 'scan-oefen' }, bijKlik: () => gebruikOefenbestand() }),
      )
      : el('p', { class: 'waarschuwing' }, 'Deze browser kan geen scans inlezen. Werk de browser bij of gebruik een andere browser.'),
    bestandInfo,
    stap1Fout,
    voortgang,
    el('details', { class: 'uitklap' },
      el('summary', {}, 'Tips voor een goede scan'),
      el('div', { class: 'uitklap-inhoud' },
        el('ul', { class: 'opsomming' },
          el('li', {}, 'Loop rustig rondom de hoop en scan ook een strook grond van minstens een meter rondom. Die grond bepaalt het basisvlak.'),
          el('li', {}, 'Na het inlezen stelt de app zelf een omtrek voor rond wat midden in je scan boven de grond uitsteekt. Controleer die altijd op de kaart.'),
          el('li', {}, 'Exporteer de puntenwolk als LAS (niet gecomprimeerd, dus geen LAZ), PLY, XYZ, CSV, PTS of OBJ.'),
          el('li', {}, 'Het bestand blijft op je toestel. Hoopmeter bewaart alleen de uitkomst, de omtrek en een afbeelding van de hoogtekaart.'),
          el('li', {}, 'Wil je eerst oefenen? "Oefenbestand gebruiken" maakt een kegel van 12 m doorsnede en 4 m hoog op een schuine ondergrond (echt volume 150,80 m³).'),
        ),
        knop('Oefenbestand opslaan in Bestanden', {
          icoonNaam: 'download',
          attrs: { 'data-test': 'scan-oefen-opslaan' },
          bijKlik: () => download(maakBestand(pw.maakOefenPly(), 'oefenhoop.ply')),
        }),
      ),
    ),
  );

  // ------------------------------------------------------------------ stap 2
  const formaatTekst = el('dd', { 'data-test': 'scan-formaat' });
  const puntenTekst = el('dd', { 'data-test': 'scan-punten' });
  const doosTekst = el('dd', { 'data-test': 'scan-doos' });
  const leesWaarschuwing = el('div', {});
  const doosWaarschuwing = el('p', { class: 'waarschuwing', hidden: true, 'data-test': 'scan-doos-waarschuwing' });
  const asUitleg = el('p', { class: 'veld-hulp', 'data-test': 'scan-as-uitleg' });
  const asKeuze = segmenten('As naar boven', core.ASSEN.map((naam, k) => ({ waarde: k, tekst: naam, test: `scan-as-${naam.toLowerCase()}` })), (k) => kiesAs(k));
  const omdraaiKnop = el('button', {
    type: 'button', class: 'knop knop-secundair knop-breed', 'aria-pressed': 'false', 'data-test': 'scan-omdraaien', onclick: () => draaiOm(),
  }, icoon('ongedaan'), 'Omdraaien (ondersteboven)');
  const zijCanvas = el('canvas', { class: 'scan-zij', role: 'img', 'aria-label': 'Zijaanzicht van een steekproef van de punten', 'data-test': 'scan-zij' });
  const schaalVeld = getalVeld({
    label: 'Schaalfactor',
    waarde: 1,
    eenheid: '',
    dataMaat: 'scanSchaal',
    hulp: 'Laat op 1 als de scan in meters is. Vul 0,001 in als de scan in millimeters is, 0,01 bij centimeters.',
    controle: (w) => (w <= 0 || w > 1e6 ? 'Vul een schaalfactor groter dan 0 in.' : null),
    bijWijzig: (g) => {
      if (g === null || g <= 0) return;
      later('schaal', 600, () => zetSchaal(g));
    },
  });

  const stap2 = el('section', { class: 'vlak scan-stap', hidden: true, 'data-test': 'scan-stap-2' },
    el('h2', { class: 'kop' }, '2. Controleren'),
    el('dl', { class: 'gegevens' },
      el('dt', {}, 'Formaat'), formaatTekst,
      el('dt', {}, 'Punten'), puntenTekst,
      el('dt', {}, 'Afmetingen'), doosTekst,
    ),
    leesWaarschuwing,
    doosWaarschuwing,
    el('div', { class: 'veld' }, el('span', { class: 'veld-label' }, 'As naar boven'), asKeuze, asUitleg),
    omdraaiKnop,
    el('figure', { class: 'scan-zij-figuur' },
      zijCanvas,
      el('figcaption', { class: 'veld-hulp' }, 'Zijaanzicht van een steekproef van de punten, op ware schaal. De hoop moet rechtop staan, met de top naar boven.'),
    ),
    schaalVeld,
  );

  // ------------------------------------------------------------------ stap 3
  const instructie = el('p', { class: 'foto-instructie', 'aria-live': 'polite', 'data-test': 'scan-instructie' });
  const kaartPlek = el('div', { class: 'scan-kaart-plek' });
  const legendaCanvas = el('canvas', { class: 'scan-legenda-balk', 'aria-hidden': 'true' });
  const legendaLaag = el('span', { 'data-test': 'scan-legenda-laag' });
  const legendaHoog = el('span', { 'data-test': 'scan-legenda-hoog' });
  const legenda = el('div', { class: 'scan-legenda' },
    legendaCanvas,
    el('div', { class: 'scan-legenda-tekst' }, legendaLaag, el('span', {}, 'Hoogte'), legendaHoog),
  );
  const werkknop = (tekst, icoonNaam, test, bijKlik) => el('button', {
    type: 'button', class: 'knop knop-secundair werkknop', 'data-test': test, onclick: bijKlik,
  }, icoon(icoonNaam), el('span', {}, tekst));
  const werkbalk = el('div', { class: 'werkbalk', role: 'toolbar', 'aria-label': 'Omtrek bewerken' },
    werkknop('Ongedaan', 'ongedaan', 'scan-ongedaan', () => {
      if (geschiedenis.length === 0) return;
      zetStap(geschiedenis.pop());
      naOmtrek();
    }),
    werkknop('Uitzoomen', 'min', 'scan-uitzoomen', () => vlak && vlak.zoom(1 / 1.6)),
    werkknop('Inzoomen', 'plus', 'scan-inzoomen', () => vlak && vlak.zoom(1.6)),
    werkknop('Passend', 'passend', 'scan-passend', () => vlak && vlak.passend()),
    werkknop('Wissen', 'prullenbak', 'scan-wissen', async () => {
      if (instel.omtrek.length === 0) return;
      const ok = await hulp.bevestig({ titel: 'Omtrek wissen?', tekst: 'Je kunt dit daarna nog ongedaan maken.', knop: 'Wissen', gevaar: true });
      if (!ok) return;
      bewaarStap();
      instel.omtrek = [];
      instel.omtrekBron = null;
      naOmtrek();
    }),
  );
  const rondomKnop = knop('Rondom alles', {
    icoonNaam: 'passend',
    attrs: { 'data-test': 'scan-rondom' },
    bijKlik: () => {
      if (!R) return;
      bewaarStap();
      instel.omtrek = core.omtrekRondom(R).map(([u, v]) => [rond3(u), rond3(v)]);
      instel.omtrekBron = 'rondom';
      naOmtrek();
    },
  });
  const voorstelKnop = knop('Omtrek voorstellen', {
    soort: 'primair',
    icoonNaam: 'voorstel',
    attrs: { 'data-test': 'scan-voorstel' },
    bijKlik: () => {
      if (!R) return;
      if (voorstel && voorstel.nr === R.nr && voorstel.kandidaten.length > 0) kiesKandidaat(0);
      else vraagVoorstel();
    },
  });
  const anderKnop = knop('Ander voorwerp', {
    icoonNaam: 'ander',
    attrs: { 'data-test': 'scan-ander', hidden: true },
    bijKlik: () => {
      if (!voorstel || voorstel.kandidaten.length < 2) return;
      kiesKandidaat((voorstel.keuze + 1) % voorstel.kandidaten.length);
    },
  });

  const voorstelRij = el('div', { class: 'knoppen' }, voorstelKnop, anderKnop);
  /** "Ander voorwerp" alleen bij meer kandidaten; dan staan de twee knoppen naast elkaar. */
  const toonAnder = (zichtbaar) => {
    anderKnop.hidden = !zichtbaar;
    voorstelRij.classList.toggle('knoppen-2', zichtbaar);
  };

  const stap3 = el('section', { class: 'scan-stap scan-stap-kaart', hidden: true, 'data-test': 'scan-stap-3' },
    el('h2', { class: 'kop' }, '3. Hoop uitknippen'),
    instructie,
    kaartPlek,
    werkbalk,
    legenda,
    voorstelRij,
    el('div', { class: 'knoppen' }, rondomKnop),
  );

  // ------------------------------------------------------------------ stap 4
  const basisKeuze = segmenten('Basisvlak', [
    { waarde: 'vlak', tekst: 'Automatisch vlak', test: 'scan-basis-vlak' },
    { waarde: 'horizontaal', tekst: 'Horizontaal vlak', test: 'scan-basis-horizontaal' },
  ], (w) => kiesBasis(w));
  const basisUitleg = el('p', { class: 'veld-hulp' });
  const hoogteVeld = getalVeld({
    label: 'Hoogte van het horizontale vlak',
    waarde: null,
    eenheid: 'm',
    dataMaat: 'scanBasisHoogte',
    controle: (w) => (Math.abs(w) >= 1e9 ? 'Deze hoogte is te groot.' : null),
    bijWijzig: (g) => {
      instel.basis.hoogte = g;
      later('bereken', 350, bereken);
    },
  });
  const hoogteHulp = el('div', { class: 'veld-hulp' });
  hoogteVeld.append(hoogteHulp);
  const drempelVeld = getalVeld({
    label: 'Drempel',
    waarde: instel.drempel,
    eenheid: 'm',
    dataMaat: 'scanDrempel',
    hulp: 'Cellen die minder hoog boven het basisvlak liggen, tellen niet mee. Standaard 0,05 m.',
    controle: (w) => (w < 0 || w > 10 ? 'Vul een drempel tussen 0 en 10 m in.' : null),
    bijWijzig: (g) => {
      if (g === null) return;
      instel.drempel = g;
      later('bereken', 350, bereken);
    },
  });
  const celHulp = el('div', { class: 'veld-hulp', 'data-test': 'scan-cel-hulp' });
  const celVeld = getalVeld({
    label: 'Celgrootte',
    waarde: null,
    eenheid: 'm',
    dataMaat: 'scanCel',
    controle: (w) => (w < 0.001 || w > 1000 ? 'Vul een celgrootte tussen 0,001 en 1000 m in.' : null),
    bijWijzig: (g) => {
      if (g === null) return;
      later('cel', 700, () => {
        if (R && Math.abs(g - R.cel) < 1e-9) return; // later() geeft de knop daarna weer vrij
        instel.cel = g;
        vraagRaster();
      });
    },
  });
  celVeld.querySelector('.veld-hulp')?.remove();
  const celAutoKnop = knop('Celgrootte automatisch', {
    attrs: { 'data-test': 'scan-cel-auto' },
    bijKlik: () => {
      if (instel.cel === null) return;
      instel.cel = null;
      vraagRaster();
    },
  });
  celVeld.append(celHulp);
  const uitkomstDoos = el('section', { class: 'resultaat wacht', 'aria-live': 'polite', 'aria-label': 'Uitkomst van de scan', 'data-test': 'scan-uitkomst' });
  const gebruikKnop = knop('Gebruik dit volume', {
    soort: 'primair',
    icoonNaam: 'pijl',
    attrs: { 'data-test': 'scan-gebruik', disabled: true },
    bijKlik: () => gebruik(),
  });

  const stap4 = el('section', { class: 'vlak scan-stap', hidden: true, 'data-test': 'scan-stap-4' },
    el('h2', { class: 'kop' }, '4. Basis en volume'),
    el('div', { class: 'veld' }, el('span', { class: 'veld-label' }, 'Basisvlak'), basisKeuze, basisUitleg),
    hoogteVeld,
    drempelVeld,
    celVeld,
    el('div', { class: 'knoppen' }, celAutoKnop),
    uitkomstDoos,
    gebruikKnop,
  );

  const element = el('div', { class: 'scan-scherm', 'data-fase': 'start' }, stap1, stap2, stap3, stap4);
  const zetFase = (f) => {
    element.dataset.fase = f;
  };

  // ------------------------------------------------------------------ worker
  function stopWorker() {
    if (worker) worker.terminate();
    worker = null;
  }

  function toonFout(tekst) {
    stap1Fout.textContent = tekst;
    stap1Fout.hidden = !tekst;
  }

  function toonVoortgang(tekst, fractie) {
    // Zonder kaart staat de voortgang bij stap 1, daarna boven de kaart.
    const plek = R ? stap3 : stap1;
    if (voortgang.parentNode !== plek) {
      if (plek === stap3) instructie.before(voortgang);
      else stap1Fout.after(voortgang);
    }
    voortgang.hidden = false;
    voortgangTekst.textContent = tekst;
    voortgangBalk.value = Math.round(Math.max(0, Math.min(1, fractie)) * 100);
  }

  function verbergVoortgang() {
    voortgang.hidden = true;
  }

  function maakWorker() {
    const w = new Worker(new URL('./import-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => verwerkBericht(e.data || {});
    w.onerror = (e) => {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      mislukt('De scan kon in deze browser niet worden ingelezen. Werk de browser bij of probeer een andere browser.');
    };
    return w;
  }

  function mislukt(tekst) {
    stopWorker();
    verbergVoortgang();
    overzicht = null;
    R = null;
    uitkomst = null;
    stap2.hidden = true;
    stap3.hidden = true;
    stap4.hidden = true;
    gebruikKnop.disabled = true;
    zetFase('start');
    toonFout(tekst);
  }

  function annuleer() {
    stopWorker();
    verbergVoortgang();
    overzicht = null;
    R = null;
    uitkomst = null;
    if (vlak) {
      vlak.opruimen();
      vlak = null;
    }
    kaartPlek.replaceChildren();
    stap2.hidden = true;
    stap3.hidden = true;
    stap4.hidden = true;
    gebruikKnop.disabled = true;
    bestandInfo.hidden = true;
    zetFase('start');
    toonFout('');
    hulp.meld('Inlezen gestopt. Kies het bestand opnieuw als je verder wilt.');
  }

  function start(gekozen, naam) {
    toonFout('');
    stopWorker();
    overzicht = null;
    R = null;
    uitkomst = null;
    if (vlak) {
      vlak.opruimen();
      vlak = null;
    }
    kaartPlek.replaceChildren();
    stap2.hidden = true;
    stap3.hidden = true;
    stap4.hidden = true;
    gebruikKnop.disabled = true;
    bestand = { naam: String(naam || 'scan').slice(0, 200), grootte: gekozen.size };
    bestandInfo.textContent = `${bestand.naam} (${bytesTekst(bestand.grootte)})`;
    bestandInfo.hidden = false;
    try {
      worker = maakWorker();
    } catch {
      mislukt('De scan kon in deze browser niet worden ingelezen. Werk de browser bij of probeer een andere browser.');
      return;
    }
    zetFase('lezen');
    toonVoortgang('Bestand lezen…', 0);
    worker.postMessage({ soort: 'open', bestand: gekozen, naam: bestand.naam });
  }

  function gebruikOefenbestand() {
    start(maakBestand(pw.maakOefenPly(), 'oefenhoop.ply'), 'oefenhoop.ply');
  }

  /** auto: na het inlezen van een nieuw bestand (niet na een tik op "Omtrek voorstellen"). */
  function vraagVoorstel(auto = false) {
    if (!worker || !R) return;
    voorstel = null;
    toonAnder(false);
    voorstelKnop.disabled = true;
    voorstelWacht = { nr: R.nr, auto };
    if (instel.omtrek.length < 3) instructie.textContent = 'De app zoekt wat boven de grond uitsteekt…';
    worker.postMessage({ soort: 'voorstel', nr: R.nr });
  }

  function naVoorstel(b) {
    const auto = voorstelWacht ? voorstelWacht.auto : false;
    voorstelWacht = null;
    voorstelKnop.disabled = false;
    element.dataset.voorstelKlaar = String(b.nr); // voor de tests
    voorstel = { nr: b.nr, kandidaten: b.ok && Array.isArray(b.kandidaten) ? b.kandidaten : [], keuze: 0 };
    // Heb je intussen zelf een omtrek gezet (of "Rondom alles" gekozen), dan blijft die staan.
    const eigen = auto && instel.omtrek.length > 0;
    if (voorstel.kandidaten.length === 0 || eigen) {
      toonAnder(false);
      toonInstructie();
      if (!eigen) hulp.meld((b.fouten && b.fouten[0]) || 'De app vond geen hoop. Zet de omtrek zelf.');
      return;
    }
    kiesKandidaat(0);
  }

  function kiesKandidaat(i) {
    if (!voorstel || !voorstel.kandidaten[i]) return;
    bewaarStap();
    voorstel.keuze = i;
    uitVoorstel = { nr: voorstel.nr, keuze: i };
    instel.omtrek = voorstel.kandidaten[i].omtrek.map(([u, v]) => [rond3(u), rond3(v)]);
    instel.omtrekBron = 'voorstel';
    toonAnder(voorstel.kandidaten.length > 1);
    element.dataset.voorstel = `${i + 1}/${voorstel.kandidaten.length}`; // voor de tests
    naOmtrek();
    // Inzoomen op het voorstel, zodat je het kunt controleren en de punten kunt pakken.
    if (vlak) {
      const px = instel.omtrek.map(naarPx);
      vlak.toon(Math.min(...px.map((p) => p.x)), Math.min(...px.map((p) => p.y)), Math.max(...px.map((p) => p.x)), Math.max(...px.map((p) => p.y)));
    }
  }

  function vraagRaster() {
    if (!worker || !overzicht) return;
    rasterNr += 1;
    element.dataset.raster = String(rasterNr); // voor de tests: welk raster is gevraagd
    // Een voorstel hoort bij één raster: na omdraaien, een andere as of schaal klopt het niet meer.
    voorstel = null;
    toonAnder(false);
    voorstelKnop.disabled = true;
    gebruikKnop.disabled = true;
    zetFase('raster');
    toonVoortgang('Hoogtekaart maken…', 0);
    worker.postMessage({ soort: 'raster', nr: rasterNr, as: instel.as, omgekeerd: instel.omgekeerd, schaal: instel.schaal, cel: instel.cel });
  }

  /** Alleen opslaan als de getoonde uitkomst bij de huidige instellingen en het huidige raster hoort. */
  function uitkomstIsBij() {
    return Boolean(uitkomst && uitkomst.ok && R && uitkomst.id === rekenNr && R.nr === rasterNr
      && element.dataset.fase === 'klaar' && wachtend.size === 0);
  }

  function toonGebruikKnop() {
    gebruikKnop.disabled = !uitkomstIsBij();
  }

  function bereken() {
    clearTimeout(timers.bereken);
    wachtend.delete('bereken');
    if (!worker || !R) return;
    rekenNr += 1;
    element.dataset.reken = String(rekenNr);
    gebruikKnop.disabled = true;
    if (instel.omtrek.length < 3) {
      uitkomst = null;
      toonUitkomst();
      return;
    }
    worker.postMessage({
      soort: 'bereken',
      id: rekenNr,
      omtrek: instel.omtrek,
      basis: { soort: instel.basis.soort, hoogte: instel.basis.hoogte },
      drempel: instel.drempel,
    });
  }

  function verwerkBericht(b) {
    if (b.soort === 'voortgang') {
      const pct = `${Math.round(b.fractie * 100)}%`;
      toonVoortgang(b.fase === 'lezen'
        ? `Bestand lezen: ${aantalTekst(b.punten)} punten, ${pct}`
        : `Hoogtekaart maken: ${aantalTekst(b.punten)} punten, ${pct}`, b.fractie);
    } else if (b.soort === 'overzicht') {
      naOverzicht(b);
    } else if (b.soort === 'raster') {
      if (b.nr !== rasterNr) return; // er komt nog een nieuwer raster
      naRaster(b);
    } else if (b.soort === 'voorstel') {
      // Hoort bij een ouder raster of bij een verzoek dat al is vervangen.
      if (!R || b.nr !== R.nr || b.nr !== rasterNr || !voorstelWacht || voorstelWacht.nr !== b.nr) return;
      naVoorstel(b);
    } else if (b.soort === 'uitkomst') {
      if (b.id !== rekenNr) return;
      uitkomst = b;
      toonUitkomst();
    } else if (b.soort === 'fout') {
      if (b.taak === 'bereken') {
        if (b.id !== rekenNr) return;
        uitkomst = { ok: false, fouten: [b.tekst], waarschuwingen: [] };
        toonUitkomst();
      } else if (b.taak === 'raster' && b.nr !== rasterNr) {
        // verouderd verzoek
      } else if (b.taak === 'voorstel') {
        if (voorstelWacht && voorstelWacht.nr === b.nr) {
          voorstelWacht = null;
          voorstelKnop.disabled = false;
          toonInstructie();
          hulp.meld(b.tekst);
        }
      } else {
        mislukt(b.tekst);
      }
    }
  }

  // ------------------------------------------------------------------ na het lezen
  function naOverzicht(b) {
    overzicht = b;
    const zelfde = hoop.scan && hoop.scan.bestand === bestand.naam && hoop.scan.grootte === bestand.grootte;
    if (zelfde) {
      const s = hoop.scan;
      instel.as = [0, 1, 2].includes(s.as) ? s.as : b.keuze.as;
      instel.omgekeerd = s.omgekeerd === true;
      instel.schaal = Number.isFinite(s.schaal) && s.schaal > 0 ? s.schaal : 1;
      instel.cel = s.celAuto !== true && Number.isFinite(s.cel) && s.cel > 0 ? s.cel : null;
      instel.omtrek = Array.isArray(s.omtrek) ? s.omtrek.map((p) => [p[0], p[1]]) : [];
      instel.omtrekBron = Object.prototype.hasOwnProperty.call(core.OMTREK_BRONNEN, s.omtrekBron) ? s.omtrekBron : null;
      instel.basis = { soort: s.basis && s.basis.soort === 'horizontaal' ? 'horizontaal' : 'vlak', hoogte: s.basis && Number.isFinite(s.basis.hoogte) ? s.basis.hoogte : null };
      instel.drempel = Number.isFinite(s.drempel) ? s.drempel : core.SCAN_DREMPEL;
      hulp.meld('De instellingen en de omtrek van de vorige keer zijn teruggezet.');
    } else {
      instel.as = b.keuze.as;
      instel.omgekeerd = b.keuze.omgekeerd;
      instel.schaal = 1;
      instel.cel = null;
      instel.omtrek = [];
      instel.omtrekBron = null;
      instel.basis = { soort: 'vlak', hoogte: null };
      instel.drempel = core.SCAN_DREMPEL;
    }
    voorstel = null;
    uitVoorstel = null;
    toonAnder(false);
    wilVoorstel = instel.omtrek.length < 3;
    geschiedenis = [];
    formaatTekst.textContent = b.formaat;
    puntenTekst.textContent = aantalTekst(b.punten);
    // De lezer meldt zelf hoeveel regels of punten zijn overgeslagen.
    leesWaarschuwing.replaceChildren(...(b.waarschuwingen || []).map((t) => el('p', { class: 'waarschuwing' }, t)));
    zetInvoer(schaalVeld, instel.schaal);
    zetInvoer(drempelVeld, instel.drempel);
    zetInvoer(hoogteVeld, instel.basis.hoogte);
    stap2.hidden = false;
    toonAs();
    vraagRaster();
  }

  function zetInvoer(veld, waarde) {
    const invoer = veld.querySelector('input');
    if (document.activeElement === invoer) return;
    invoer.value = core.formatInvoer(waarde);
    veld.zetFout(null);
  }

  function toonAs() {
    asKeuze.zet(instel.as);
    asKeuze.knoppen.forEach((k, i) => {
      k.replaceChildren(core.ASSEN[i], i === overzicht.keuze.as ? el('span', { class: 'segment-sub' }, 'automatisch') : '');
    });
    omdraaiKnop.setAttribute('aria-pressed', String(instel.omgekeerd));
    const s = overzicht.keuze.spreiding || [];
    asUitleg.textContent = `De app kiest de as met de kleinste spreiding (${core.ASSEN[overzicht.keuze.as]}). Scan-apps op de iPhone slaan de hoogte vaak op als Y.`
      + (s.length === 3 ? ` Spreiding: X ${core.formatGetal(s[0] * instel.schaal, 2)} m, Y ${core.formatGetal(s[1] * instel.schaal, 2)} m, Z ${core.formatGetal(s[2] * instel.schaal, 2)} m.` : '');
    const d = core.doosNa(overzicht.min, overzicht.max, instel.as, instel.omgekeerd, instel.schaal);
    const maten = [d.u[1] - d.u[0], d.v[1] - d.v[0], d.w[1] - d.w[0]];
    const dec = (x) => (x < 10 ? 2 : 1);
    doosTekst.textContent = `${core.formatGetal(maten[0], dec(maten[0]))} × ${core.formatGetal(maten[1], dec(maten[1]))} m, ${core.formatGetal(maten[2], dec(maten[2]))} m hoog`;
    const grootste = Math.max(...maten);
    let waarschuwing = '';
    if (grootste > 2000) waarschuwing = 'De scan is meer dan 2 km groot. Is hij in millimeters of centimeters opgeslagen? Vul dan een schaalfactor in (0,001 voor mm, 0,01 voor cm).';
    else if (grootste < 0.2) waarschuwing = 'De scan is kleiner dan 20 cm. Klopt de schaal? Vul anders een schaalfactor in.';
    doosWaarschuwing.textContent = waarschuwing;
    doosWaarschuwing.hidden = !waarschuwing;
    tekenZijaanzicht();
  }

  function tekenZijaanzicht() {
    if (!overzicht || stap2.hidden) return;
    const breedte = Math.round(zijCanvas.clientWidth);
    const hoogte = Math.round(zijCanvas.clientHeight);
    if (breedte < 2 || hoogte < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    zijCanvas.width = Math.round(breedte * dpr);
    zijCanvas.height = Math.round(hoogte * dpr);
    const ctx = zijCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, breedte, hoogte);
    const t = core.assen(instel.as, instel.omgekeerd);
    const p = overzicht.steekproef;
    const n = Math.floor(p.length / 3);
    if (n === 0) return;
    let u0 = Infinity; let u1 = -Infinity; let w0 = Infinity; let w1 = -Infinity;
    for (let i = 0; i < n; i += 1) {
      const u = t.su * p[i * 3 + t.iu];
      const w = t.sw * p[i * 3 + t.iw];
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (w < w0) w0 = w;
      if (w > w1) w1 = w;
    }
    const marge = 8;
    const f = Math.min((breedte - 2 * marge) / Math.max(u1 - u0, 1e-9), (hoogte - 2 * marge) / Math.max(w1 - w0, 1e-9));
    const ox = (breedte - (u1 - u0) * f) / 2;
    const oy = hoogte - marge;
    const stijl = getComputedStyle(element);
    ctx.fillStyle = stijl.getPropertyValue('--inkt-zacht').trim() || '#46545E';
    ctx.globalAlpha = 0.45;
    for (let i = 0; i < n; i += 1) {
      const x = ox + (t.su * p[i * 3 + t.iu] - u0) * f;
      const y = oy - (t.sw * p[i * 3 + t.iw] - w0) * f;
      ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = stijl.getPropertyValue('--lijn-sterk').trim() || '#8FA3B0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(marge, oy + 0.5);
    ctx.lineTo(breedte - marge, oy + 0.5);
    ctx.stroke();
  }

  function kiesAs(k) {
    if (!overzicht || k === instel.as) return;
    instel.as = k;
    instel.omgekeerd = k === overzicht.keuze.as ? overzicht.keuze.omgekeerd : false;
    // Andere as: de omtrek past niet meer op de kaart. Op het nieuwe raster stelt de app er opnieuw een voor.
    instel.omtrek = [];
    instel.omtrekBron = null;
    wilVoorstel = true;
    instel.basis.hoogte = null;
    zetInvoer(hoogteVeld, null);
    geschiedenis = [];
    toonAs();
    vraagRaster();
  }

  function draaiOm() {
    if (!overzicht) return;
    instel.omgekeerd = !instel.omgekeerd;
    // Omdraaien spiegelt u en w: de omtrek en de hoogte van het vlak draaien mee.
    instel.omtrek = instel.omtrek.map(([u, v]) => [-u, v]);
    geschiedenis = geschiedenis.map((t) => herschrijfStap(t, ([u, v]) => [-u, v]));
    wilVoorstel = instel.omtrek.length < 3;
    if (Number.isFinite(instel.basis.hoogte)) {
      instel.basis.hoogte = -instel.basis.hoogte;
      zetInvoer(hoogteVeld, instel.basis.hoogte);
    }
    toonAs();
    vraagRaster();
  }

  function zetSchaal(g) {
    if (!overzicht || !(g > 0) || g === instel.schaal) return;
    const f = g / instel.schaal;
    instel.schaal = g;
    instel.omtrek = instel.omtrek.map(([u, v]) => [rond3(u * f), rond3(v * f)]);
    geschiedenis = geschiedenis.map((t) => herschrijfStap(t, ([u, v]) => [rond3(u * f), rond3(v * f)]));
    if (Number.isFinite(instel.basis.hoogte)) {
      instel.basis.hoogte = rond3(instel.basis.hoogte * f);
      zetInvoer(hoogteVeld, instel.basis.hoogte);
    }
    instel.cel = null; // na een andere schaal opnieuw automatisch kiezen
    wilVoorstel = instel.omtrek.length < 3;
    toonAs();
    vraagRaster();
  }

  // ------------------------------------------------------------------ kaart en omtrek
  function naRaster(b) {
    R = b;
    element.dataset.rasterKlaar = String(b.nr);
    bereik = hoogteBereik(R.hoogte);
    verbergVoortgang();
    zetFase('klaar');
    stap3.hidden = false;
    stap4.hidden = false;
    // Omtrek die (deels) buiten de nieuwe kaart valt, blijft staan; tellen doen alleen cellen erbinnen.
    bouwKaart();
    tekenLegendaBalk();
    zetInvoer(celVeld, R.cel);
    celHulp.textContent = R.automatisch
      ? `Automatisch gekozen: ${core.formatGetal(R.cel, R.cel < 0.01 ? 3 : 2)} m, ongeveer ${core.PUNTEN_PER_CEL} punten per cel. Kleiner geeft meer detail, maar ook meer lege cellen.`
      : `Zelf gekozen.${R.vergroot ? ` De cel is vergroot tot ${core.formatGetal(R.cel, 3)} m, zodat het raster in het geheugen van de telefoon past.` : ''}`;
    celAutoKnop.hidden = R.automatisch;
    hoogteHulp.textContent = `Hoogtes in deze scan: van ${core.formatGetal(bereik.laag, 2)} tot ${core.formatGetal(bereik.hoog, 2)} m.`;
    if (instel.basis.soort === 'horizontaal' && !Number.isFinite(instel.basis.hoogte)) {
      instel.basis.hoogte = Math.round(bereik.laag * 100) / 100;
      zetInvoer(hoogteVeld, instel.basis.hoogte);
    }
    toonBasis();
    toonInstructie();
    bereken();
    tekenZijaanzicht();
    if (voorstel && voorstel.nr !== R.nr) {
      voorstel = null;
      toonAnder(false);
    }
    // Een voorstel voor een vorig raster komt niet meer: de knop werkt weer.
    if (voorstelWacht && voorstelWacht.nr !== R.nr) voorstelWacht = null;
    voorstelKnop.disabled = Boolean(voorstelWacht);
    if (wilVoorstel && instel.omtrek.length === 0) vraagVoorstel(true);
    wilVoorstel = false;
  }

  const naarPx = ([u, v]) => ({ x: (u - R.u0) / R.cel, y: R.ny - (v - R.v0) / R.cel });
  const naarUv = (p) => [rond3(R.u0 + p.x * R.cel), rond3(R.v0 + (R.ny - p.y) * R.cel)];

  function bouwKaart() {
    if (vlak) vlak.opruimen();
    const bron = tekenRaster(R, bereik, kleurTabel(isDonker()));
    vlak = maakZoomvlak({
      bron,
      breedte: R.nx,
      hoogte: R.ny,
      maxSchaal: 40,
      klasse: 'foto-venster scan-venster',
      testNaam: 'scan-canvas',
      ariaLabel: 'Hoogtekaart van de scan in bovenaanzicht. Tik rondom de hoop om de omtrek te zetten, sleep een punt om het te verplaatsen.',
      punten: () => instel.omtrek.map((p, i) => ({ naam: String(i), ...naarPx(p) })),
      tekenBovenop: (ctx, { naarScherm, actief }) => {
        tekenOmtrek(ctx, instel.omtrek.map((p) => naarScherm(naarPx(p))), { actief: actief === null ? -1 : Number(actief) });
      },
      sleepBegin: () => stap(),
      herstel: (snap) => zetStap(snap),
      sleep: (naam, punt) => {
        instel.omtrek[Number(naam)] = naarUv(punt);
      },
      sleepKlaar: (naam, voor) => {
        geschiedenis.push(voor);
        if (geschiedenis.length > MAX_GESCHIEDENIS) geschiedenis.shift();
        markeerZelf();
        naOmtrek();
      },
      tik: (punt, { schaal }) => voegPuntToe(punt, schaal),
    });
    kaartPlek.replaceChildren(vlak.venster);
  }

  function tekenLegendaBalk() {
    const breedte = Math.max(2, Math.round(legendaCanvas.clientWidth || 300));
    legendaCanvas.width = breedte;
    legendaCanvas.height = 1;
    tekenLegenda(legendaCanvas.getContext('2d'), 0, 0, breedte, 1, kleurTabel(isDonker()));
    legendaLaag.textContent = `${core.formatGetal(bereik.laag, 2)} m`;
    legendaHoog.textContent = `${core.formatGetal(bereik.hoog, 2)} m`;
  }

  /** Omtrek en herkomst als tekst, voor ongedaan maken. */
  function stap() {
    return JSON.stringify({ omtrek: instel.omtrek, bron: instel.omtrekBron, uit: uitVoorstel });
  }

  /** Een bewaarde stap met omgerekende punten (na omdraaien of een andere schaal). */
  function herschrijfStap(tekst, fn) {
    const s = JSON.parse(tekst);
    return JSON.stringify({ omtrek: s.omtrek.map(fn), bron: s.bron, uit: s.uit || null });
  }

  function zetStap(tekst) {
    const s = JSON.parse(tekst);
    instel.omtrek = s.omtrek;
    instel.omtrekBron = s.bron;
    uitVoorstel = s.uit || null;
    // Terug naar een eerder voorstel: "Ander voorwerp" gaat vanaf die kandidaat verder.
    if (voorstel && uitVoorstel && uitVoorstel.nr === voorstel.nr && voorstel.kandidaten[uitVoorstel.keuze]) {
      voorstel.keuze = uitVoorstel.keuze;
      element.dataset.voorstel = `${voorstel.keuze + 1}/${voorstel.kandidaten.length}`; // voor de tests
    }
  }

  function bewaarStap() {
    geschiedenis.push(stap());
    if (geschiedenis.length > MAX_GESCHIEDENIS) geschiedenis.shift();
  }

  /** Na tikken of slepen: een voorgestelde omtrek is nu aangepast, anders zelf gezet. */
  function markeerZelf() {
    instel.omtrekBron = instel.omtrekBron === 'voorstel' || instel.omtrekBron === 'aangepast' ? 'aangepast' : 'zelf';
  }

  function voegPuntToe(punt, schaal) {
    if (!R) return;
    if (punt.x < 0 || punt.y < 0 || punt.x > R.nx || punt.y > R.ny) return;
    const px = instel.omtrek.map(naarPx);
    // Tik vlak bij een bestaand punt: geen dubbel punt.
    if (px.some((q) => Math.hypot(q.x - punt.x, q.y - punt.y) * schaal < 14)) return;
    if (instel.omtrek.length >= 500) {
      hulp.meld('De omtrek heeft al 500 punten; meer kan niet.');
      return;
    }
    bewaarStap();
    const nieuw = naarUv(punt);
    if (px.length < 3) {
      instel.omtrek.push(nieuw);
    } else {
      // Invoegen in de zijde waar de omtrek het minst langer van wordt.
      let beste = px.length - 1;
      let kosten = Infinity;
      for (let i = 0; i < px.length; i += 1) {
        const a = px[i];
        const b = px[(i + 1) % px.length];
        const k = Math.hypot(a.x - punt.x, a.y - punt.y) + Math.hypot(b.x - punt.x, b.y - punt.y) - Math.hypot(a.x - b.x, a.y - b.y);
        if (k < kosten) {
          kosten = k;
          beste = i;
        }
      }
      instel.omtrek.splice(beste + 1, 0, nieuw);
    }
    markeerZelf();
    naOmtrek();
  }

  function naOmtrek() {
    toonInstructie();
    if (vlak) vlak.teken();
    bereken();
  }

  function toonInstructie() {
    const n = instel.omtrek.length;
    if (n === 0) instructie.textContent = 'Tik op de grond rondom de hoop, net buiten de voet. Zet minstens 3 punten, of kies "Omtrek voorstellen".';
    else if (n < 3) instructie.textContent = `Nog ${3 - n} ${3 - n === 1 ? 'punt' : 'punten'} nodig. Tik verder rondom de hoop.`;
    else if (instel.omtrekBron === 'voorstel' && voorstel && uitVoorstel && uitVoorstel.nr === voorstel.nr && voorstel.kandidaten[uitVoorstel.keuze]) {
      const k = voorstel.kandidaten[uitVoorstel.keuze];
      const welk = voorstel.kandidaten.length > 1 ? ` (${uitVoorstel.keuze + 1} van ${voorstel.kandidaten.length})` : '';
      instructie.textContent = `De app heeft een omtrek voorgesteld${welk}: ongeveer ${core.formatGetal(k.lang, k.lang < 10 ? 1 : 0)} × ${core.formatGetal(k.kort, k.kort < 10 ? 1 : 0)} m, ${core.formatGetal(k.hoogte, 1)} m hoog. Controleer of de hele hoop binnen de gele lijn ligt, met een strook grond eromheen. Sleep een punt om het aan te passen.`;
    } else instructie.textContent = `Omtrek met ${n} punten. Tik om een punt toe te voegen, sleep om een punt te verplaatsen.`;
  }

  // ------------------------------------------------------------------ basis en uitkomst
  function kiesBasis(soort) {
    if (instel.basis.soort === soort) return;
    instel.basis.soort = soort;
    if (soort === 'horizontaal' && !Number.isFinite(instel.basis.hoogte) && bereik) {
      instel.basis.hoogte = Math.round(bereik.laag * 100) / 100;
      zetInvoer(hoogteVeld, instel.basis.hoogte);
    }
    toonBasis();
    bereken();
  }

  function toonBasis() {
    basisKeuze.zet(instel.basis.soort);
    const horizontaal = instel.basis.soort === 'horizontaal';
    hoogteVeld.hidden = !horizontaal;
    basisUitleg.textContent = horizontaal
      ? 'Een vlak op een hoogte die je zelf invult, bijvoorbeeld de vloer van een bunker.'
      : 'Een vlak door de grond langs de omtrek. Het mag scheef lopen. Afwijkende punten (meer dan 2σ) vallen af.';
  }

  function regel(dt, dd, test) {
    return [el('dt', {}, dt), el('dd', test ? { 'data-test': test } : {}, dd)];
  }

  function toonUitkomst() {
    const delen = [el('div', { class: 'resultaat-label' }, 'Volume uit de scan (schatting)')];
    const u = uitkomst;
    uitkomstDoos.dataset.nr = String(rekenNr);
    uitkomstDoos.classList.toggle('wacht', !(u && u.ok));
    toonGebruikKnop();
    if (!u || !u.ok) {
      delen.push(el('div', { class: 'resultaat-getal', 'data-test': 'scan-volume' }, '–', el('span', { class: 'eenh' }, ' m³')));
      const tekst = u && u.fouten && u.fouten.length
        ? u.fouten.join(' ')
        : 'Zet eerst de omtrek in stap 3, of tik op "Omtrek voorstellen".';
      delen.push(el('p', { class: 'resultaat-noot', 'data-test': 'scan-melding' }, tekst));
      uitkomstDoos.replaceChildren(...delen);
      return;
    }
    const basisTekst = instel.basis.soort === 'horizontaal'
      ? `horizontaal op ${core.formatGetal(instel.basis.hoogte, 2)} m`
      : `automatisch, helling ${core.formatGetal(u.helling, 1)}%`;
    delen.push(
      el('div', { class: 'resultaat-getal', 'data-test': 'scan-volume', 'data-waarde': String(u.volume) }, core.formatGetal(u.volume, 1), el('span', { class: 'eenh' }, ' m³')),
      core.literTekst(u.volume) ? el('div', { class: 'resultaat-liter', 'data-test': 'scan-liter' }, core.literTekst(u.volume)) : null,
      el('div', { class: 'resultaat-marge', 'data-test': 'scan-marge', 'data-waarde': String(u.sigma) }, core.margeTekst(u.volume, u.sigma)),
      el('dl', { class: 'gegevens scan-gegevens' },
        regel('Oppervlak van de hoop', `${core.formatGetal(u.oppervlak, 1)} m²`, 'scan-oppervlak'),
        Number.isFinite(u.hoogste) ? regel('Hoogste punt boven de basis', `${core.formatGetal(u.hoogste, 2)} m`) : null,
        regel('Basisvlak', basisTekst, 'scan-basis'),
        regel('Afwijking van de grond (RMS)', `${core.formatGetal(u.rms, 3)} m`, 'scan-rms'),
        regel('Aangevulde cellen', `${core.formatGetal(u.aangevuld * 100, 0)}%`, 'scan-aangevuld'),
        u.uitschieters > 0 ? regel('Losse uitschieters genegeerd', `${u.uitschieters} ${u.uitschieters === 1 ? 'cel' : 'cellen'}`, 'scan-uitschieters') : null,
        regel('Celgrootte', `${core.formatGetal(R.cel, R.cel < 0.01 ? 3 : 2)} m`),
      ),
      el('p', { class: 'resultaat-noot' },
        `Marge: ± ${core.inhoudTekst(u.sigmaRms, u.volume)} uit de afwijking van de grond (oppervlak × RMS) en ± ${core.inhoudTekst(u.dVcel, u.volume)} uit de celgrootte, kwadratisch opgeteld. Schatting; de marge is indicatief.`),
      core.perCmTekst(u.perCm) ? el('p', { class: 'resultaat-noot', 'data-test': 'scan-percm', 'data-waarde': String(u.perCm) }, core.perCmTekst(u.perCm)) : null,
    );
    for (const w of u.waarschuwingen || []) delen.push(el('p', { class: 'waarschuwing' }, w));
    uitkomstDoos.replaceChildren(...delen);
  }

  async function gebruik() {
    if (!bestand || !uitkomstIsBij()) {
      hulp.meld('Even geduld: de uitkomst wordt nog bijgewerkt.');
      return;
    }
    gebruikKnop.disabled = true;
    const vorigeScan = hoop.scan;
    const vorigeBron = hoop.volumeBron;
    try {
      const kaart = await maakKaartRecord(R, instel.omtrek);
      const oudeKaart = vorigeScan && vorigeScan.kaartId ? vorigeScan.kaartId : null;
      const u = uitkomst;
      hoop.scan = {
        bestand: bestand.naam,
        grootte: bestand.grootte,
        formaat: overzicht.formaat,
        punten: overzicht.punten,
        datum: new Date().toISOString(),
        as: instel.as,
        omgekeerd: instel.omgekeerd,
        schaal: instel.schaal,
        cel: R.cel,
        celAuto: R.automatisch === true,
        omtrek: instel.omtrek.map((p) => [p[0], p[1]]),
        omtrekBron: instel.omtrekBron,
        basis: { soort: instel.basis.soort, hoogte: Number.isFinite(instel.basis.hoogte) ? instel.basis.hoogte : null },
        drempel: instel.drempel,
        uitkomst: {
          volume: u.volume,
          sigma: u.sigma,
          oppervlak: u.oppervlak,
          rms: u.rms,
          helling: u.helling,
          aangevuld: u.aangevuld,
          cellenBinnen: u.cellenBinnen,
          dVcel: u.dVcel,
          sigmaRms: u.sigmaRms,
          vlak: u.vlak,
          perCm: Number.isFinite(u.perCm) ? u.perCm : null,
          uitschieters: Number.isInteger(u.uitschieters) ? u.uitschieters : null,
        },
        kaartId: kaart ? kaart.id : null,
      };
      hoop.volumeBron = 'scan';
      try {
        await hulp.bewaarMetKaart(kaart, oudeKaart);
      } catch (e) {
        // Niet opgeslagen: de hoop blijft bij de vorige scan.
        hoop.scan = vorigeScan;
        hoop.volumeBron = vorigeBron;
        throw e;
      }
      stopWorker();
      hulp.terug('Volume uit de scan overgenomen.');
    } catch (e) {
      toonGebruikKnop();
      hulp.meld(e && e.name === 'QuotaExceededError'
        ? 'Opslaan is mislukt: er is niet genoeg opslagruimte op dit toestel.'
        : `Opslaan is mislukt: ${(e && e.message) || 'onbekende fout'}`);
    }
  }

  const bijResize = () => {
    tekenZijaanzicht();
    if (R) tekenLegendaBalk();
  };
  window.addEventListener('resize', bijResize);

  return {
    element,
    opruimen: () => {
      stopWorker();
      for (const t of Object.values(timers)) clearTimeout(t);
      window.removeEventListener('resize', bijResize);
      if (vlak) vlak.opruimen();
    },
  };
}
