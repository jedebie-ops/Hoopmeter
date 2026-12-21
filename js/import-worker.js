// Hoopmeter – Web Worker voor de scan-import (fase 3, methode D).
// Leest het scanbestand in blokken van 4 MB, zodat ook bestanden met miljoenen
// punten lukken zonder dat het scherm vastloopt. Het bestand wordt nooit in zijn
// geheel in het geheugen gezet en nergens heen gestuurd.
//
// Berichten van het scherm (op volgorde verwerkt):
//   { soort: 'open', bestand, naam }                   → 'overzicht'
//   { soort: 'raster', nr, as, omgekeerd, schaal, cel } → 'raster'  (cel null = automatisch)
//   { soort: 'bereken', id, omtrek, basis, drempel }   → 'uitkomst'
//   { soort: 'voorstel', nr }                          → 'voorstel' (omtrek voorstellen voor raster nr)
// Tussendoor: { soort: 'voortgang', fase, fractie, punten }. Bij een fout: { soort: 'fout', tekst }.
// Annuleren: het scherm stopt de worker (terminate).

import * as core from './core.js';
import * as pw from './puntenwolk.js';

const BLOK = 4 * 1024 * 1024;
const STEEKPROEF = 50000;

let bestand = null;
let info = null;
let overzicht = null;
let raster = null;
let rij = Promise.resolve();

self.onmessage = (e) => {
  const bericht = e.data || {};
  rij = rij.then(() => verwerk(bericht)).catch(() => {});
};

async function verwerk(b) {
  try {
    if (b.soort === 'open') await open(b.bestand, b.naam);
    else if (b.soort === 'raster') await maakRaster(b);
    else if (b.soort === 'bereken') bereken(b);
    else if (b.soort === 'voorstel') stelVoor(b);
  } catch (fout) {
    const tekst = fout instanceof pw.LeesFout
      ? fout.message
      : fout && fout.name === 'NotReadableError'
        ? 'Het bestand kon niet worden gelezen. Kies het opnieuw.'
        : `Het bestand kon niet worden verwerkt (${String((fout && fout.message) || fout).slice(0, 200)}).`;
    self.postMessage({ soort: 'fout', taak: b.soort, id: b.id ?? null, nr: b.nr ?? null, tekst });
  }
}

function leesStuk(blob) {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  // Oudere browsers: synchroon lezen mag in een worker.
  return Promise.resolve(new FileReaderSync().readAsArrayBuffer(blob));
}

/** Leest het hele bestand in blokken door de verwerker. */
async function leesBlokken(verwerker, fase, teller) {
  const grootte = bestand.size;
  let pos = 0;
  let laatst = 0;
  while (pos < grootte && !verwerker.vol()) {
    const blok = new Uint8Array(await leesStuk(bestand.slice(pos, Math.min(grootte, pos + BLOK))));
    if (blok.length === 0) break;
    verwerker.voeg(blok);
    pos += blok.length;
    const nu = Date.now();
    if (nu - laatst > 120) {
      laatst = nu;
      self.postMessage({ soort: 'voortgang', fase, fractie: pos / grootte, punten: teller() });
    }
  }
  return verwerker.klaar();
}

async function open(nieuw, naam) {
  if (!nieuw || typeof nieuw.size !== 'number') throw new pw.LeesFout('Er is geen bestand gekozen.');
  bestand = nieuw;
  raster = null;
  overzicht = null;
  const kop = new Uint8Array(await leesStuk(bestand.slice(0, pw.KOP_BYTES)));
  info = pw.herken(String(naam || bestand.name || ''), kop, bestand.size);

  // Ronde 1: aantal, omhullende doos en een steekproef (reservoir, vast zaad).
  let n = 0;
  let x0 = Infinity; let y0 = Infinity; let z0 = Infinity;
  let x1 = -Infinity; let y1 = -Infinity; let z1 = -Infinity;
  const steek = new Float64Array(STEEKPROEF * 3);
  const rnd = pw.toeval(20261215);
  const verwerker = pw.maakVerwerker(info, (x, y, z) => {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
    let plek = n;
    n += 1;
    if (plek >= STEEKPROEF) {
      plek = Math.floor(rnd() * n);
      if (plek >= STEEKPROEF) return;
    }
    steek[plek * 3] = x;
    steek[plek * 3 + 1] = y;
    steek[plek * 3 + 2] = z;
  });
  const uit = await leesBlokken(verwerker, 'lezen', () => n);
  if (n === 0) throw new pw.LeesFout('In dit bestand zijn geen punten gevonden.');
  const steekproef = steek.slice(0, Math.min(n, STEEKPROEF) * 3);
  const keuze = core.kiesAsOmhoog(steekproef);
  overzicht = { formaat: info.formaat, punten: n, min: [x0, y0, z0], max: [x1, y1, z1] };
  self.postMessage({
    soort: 'overzicht',
    ...overzicht,
    keuze,
    ongeldig: uit.ongeldig,
    waarschuwingen: uit.waarschuwingen,
    steekproef,
  }, [steekproef.buffer]);
}

async function maakRaster({ nr, as, omgekeerd, schaal, cel }) {
  if (!overzicht) throw new pw.LeesFout('Kies eerst een scanbestand.');
  const s = Number.isFinite(schaal) && schaal > 0 ? schaal : 1;
  const t = core.assen(as, omgekeerd);
  const d = core.doosNa(overzicht.min, overzicht.max, as, omgekeerd, s);
  const breedte = d.u[1] - d.u[0];
  const diepte = d.v[1] - d.v[0];
  const gevraagd = Number.isFinite(cel) && cel > 0 ? cel : core.autoCelgrootte(overzicht.punten, breedte, diepte);
  const gebruikt = core.begrensCel(gevraagd, breedte, diepte);
  const afm = core.rasterAfmeting(breedte, diepte, gebruikt);
  if (!(afm.cellen <= core.MAX_CELLEN)) {
    throw new pw.LeesFout('De scan is te groot om in te lezen. Klopt de schaal? Controleer de afmetingen in stap 2 of vul een schaalfactor in.');
  }
  raster = null;
  const r = core.maakRaster({ u0: d.u[0], v0: d.v[0], w0: d.w[0], cel: gebruikt, nx: afm.nx, ny: afm.ny });
  const p = [0, 0, 0];
  const { iu, iv, iw } = t;
  const fu = t.su * s;
  const fv = t.sv * s;
  const fw = t.sw * s;
  const verwerker = pw.maakVerwerker(info, (x, y, z) => {
    p[0] = x;
    p[1] = y;
    p[2] = z;
    core.rasterVoegToe(r, fu * p[iu], fv * p[iv], fw * p[iw]);
  });
  await leesBlokken(verwerker, 'raster', () => r.punten);
  raster = r;
  const hoogte = new Float32Array(r.nx * r.ny);
  let wmin = Infinity;
  let wmax = -Infinity;
  let gevuld = 0;
  for (let k = 0; k < hoogte.length; k += 1) {
    if (r.aantal[k] === 0) {
      hoogte[k] = NaN;
      continue;
    }
    const w = r.som[k] / r.aantal[k] + r.w0;
    hoogte[k] = w;
    gevuld += 1;
    if (w < wmin) wmin = w;
    if (w > wmax) wmax = w;
  }
  self.postMessage({
    soort: 'raster',
    nr,
    u0: r.u0, v0: r.v0, w0: r.w0, cel: r.cel, nx: r.nx, ny: r.ny,
    punten: r.punten, gevuld, wmin, wmax,
    automatisch: !(Number.isFinite(cel) && cel > 0),
    vergroot: gebruikt !== gevraagd,
    hoogte,
  }, [hoogte.buffer]);
}

function stelVoor({ nr }) {
  if (!raster) throw new pw.LeesFout('Het raster is nog niet klaar.');
  const uit = core.stelOmtrekVoor(raster);
  self.postMessage({ soort: 'voorstel', nr, ok: uit.ok, fouten: uit.fouten, kandidaten: uit.kandidaten, grond: uit.grond });
}

function bereken({ id, omtrek, basis, drempel }) {
  if (!raster) throw new pw.LeesFout('Het raster is nog niet klaar.');
  const uit = core.scanVolume(raster, { omtrek, basis, drempel });
  self.postMessage({ soort: 'uitkomst', id, ...uit });
}
