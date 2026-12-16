// Hoopmeter – opslag op het toestel met IndexedDB.
// Werkt IndexedDB niet (bijv. in een privévenster), dan valt de app terug op
// opslag in het geheugen en meldt dat de gegevens niet bewaard blijven.
// Foto's staan in een eigen onderdeel "fotos" als ArrayBuffer (dat werkt ook in
// oudere Safari-versies, waar Blobs in IndexedDB niet altijd goed gingen).

import { STANDAARD_MATERIALEN, STANDAARD_INSTELLINGEN } from './core.js';

const NAAM = 'hoopmeter';
const VERSIE = 2; // 1: fase 1; 2: met foto's
export const STORES = ['projecten', 'hopen', 'materialen', 'instellingen', 'fotos'];
const SLEUTEL_INSTELLINGEN = 'algemeen';

let dbBelofte = null;
let geheugen = null; // terugval zonder IndexedDB

export class OpslagFout extends Error {}

/** Unieke sleutel. */
export function maakId() {
  if (globalThis.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const willekeurig = globalThis.crypto && crypto.getRandomValues
    ? Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16)).join('')
    : `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  return `id-${willekeurig}`;
}

function belofte(verzoek) {
  return new Promise((ok, fout) => {
    verzoek.onsuccess = () => ok(verzoek.result);
    verzoek.onerror = () => fout(verzoek.error);
  });
}

function klaar(transactie) {
  return new Promise((ok, fout) => {
    transactie.oncomplete = () => ok();
    transactie.onerror = () => fout(transactie.error);
    transactie.onabort = () => fout(transactie.error || new OpslagFout('Opslaan is afgebroken.'));
  });
}

function openDb() {
  if (dbBelofte) return dbBelofte;
  dbBelofte = new Promise((ok, fout) => {
    if (!('indexedDB' in globalThis) || !globalThis.indexedDB) {
      fout(new OpslagFout('Deze browser kan geen gegevens bewaren (IndexedDB ontbreekt).'));
      return;
    }
    let verzoek;
    try {
      verzoek = indexedDB.open(NAAM, VERSIE);
    } catch (e) {
      fout(new OpslagFout(`Opslag niet beschikbaar: ${e.message}`));
      return;
    }
    verzoek.onupgradeneeded = () => {
      const db = verzoek.result;
      if (!db.objectStoreNames.contains('projecten')) db.createObjectStore('projecten', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('hopen')) {
        const hopen = db.createObjectStore('hopen', { keyPath: 'id' });
        hopen.createIndex('projectId', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains('materialen')) {
        const mat = db.createObjectStore('materialen', { keyPath: 'id' });
        STANDAARD_MATERIALEN.forEach((m, i) => mat.put({ ...m, volgorde: i }));
      }
      if (!db.objectStoreNames.contains('instellingen')) {
        db.createObjectStore('instellingen', { keyPath: 'sleutel' }).put({
          sleutel: SLEUTEL_INSTELLINGEN,
          ...STANDAARD_INSTELLINGEN,
        });
      }
      if (!db.objectStoreNames.contains('fotos')) db.createObjectStore('fotos', { keyPath: 'id' });
    };
    verzoek.onsuccess = () => {
      const db = verzoek.result;
      db.onversionchange = () => db.close();
      ok(db);
    };
    verzoek.onerror = () => fout(new OpslagFout(`Opslag niet beschikbaar: ${verzoek.error?.message || 'onbekende fout'}`));
    verzoek.onblocked = () => fout(new OpslagFout('De opslag is in gebruik door een ander venster van Hoopmeter. Sluit dat venster en probeer opnieuw.'));
  });
  return dbBelofte;
}

/**
 * Start de opslag. Geeft { blijvend: true } bij IndexedDB, of { blijvend: false, reden }
 * als de app terugvalt op het geheugen.
 */
export async function start() {
  try {
    await openDb();
    return { blijvend: true };
  } catch (e) {
    geheugen = {
      projecten: new Map(),
      hopen: new Map(),
      materialen: new Map(STANDAARD_MATERIALEN.map((m, i) => [m.id, { ...m, volgorde: i }])),
      instellingen: new Map([[SLEUTEL_INSTELLINGEN, { sleutel: SLEUTEL_INSTELLINGEN, ...STANDAARD_INSTELLINGEN }]]),
      fotos: new Map(),
    };
    return { blijvend: false, reden: e.message };
  }
}

const kopie = (x) => (x === undefined ? undefined : structuredCloneVeilig(x));
function structuredCloneVeilig(x) {
  if (typeof structuredClone === 'function') return structuredClone(x);
  // Oudere browsers: via JSON, maar een ArrayBuffer (fotodata) zou dan leeg worden.
  if (x && x.data instanceof ArrayBuffer) return { ...JSON.parse(JSON.stringify({ ...x, data: null })), data: x.data.slice(0) };
  return JSON.parse(JSON.stringify(x));
}

async function lees(store, fn) {
  if (geheugen) return fn(null);
  const db = await openDb();
  const t = db.transaction(store, 'readonly');
  return fn(t.objectStore(store));
}

export async function alle(store) {
  if (geheugen) return [...geheugen[store].values()].map(kopie);
  return lees(store, (s) => belofte(s.getAll()));
}

export async function haal(store, id) {
  if (geheugen) return kopie(geheugen[store].get(id)) ?? null;
  return lees(store, async (s) => (await belofte(s.get(id))) ?? null);
}

export async function bewaar(store, object) {
  if (geheugen) {
    const sleutel = store === 'instellingen' ? object.sleutel : object.id;
    geheugen[store].set(sleutel, kopie(object));
    return object;
  }
  const db = await openDb();
  const t = db.transaction(store, 'readwrite');
  t.objectStore(store).put(object);
  await klaar(t);
  return object;
}

export async function verwijder(store, id) {
  if (geheugen) {
    geheugen[store].delete(id);
    return;
  }
  const db = await openDb();
  const t = db.transaction(store, 'readwrite');
  t.objectStore(store).delete(id);
  await klaar(t);
}

export async function hopenVanProject(projectId) {
  if (geheugen) return [...geheugen.hopen.values()].filter((h) => h.projectId === projectId).map(kopie);
  return lees('hopen', (s) => belofte(s.index('projectId').getAll(projectId)));
}

/** Sleutels van de afbeeldingen bij een hoop: de foto (methode B) en de hoogtekaart van de scan (methode D). */
export function fotoIdsVan(hoop) {
  const ids = [];
  if (hoop && hoop.foto && typeof hoop.foto.fotoId === 'string') ids.push(hoop.foto.fotoId);
  if (hoop && hoop.scan && typeof hoop.scan.kaartId === 'string') ids.push(hoop.scan.kaartId);
  return ids;
}

/** Verwijdert een project met al zijn hopen en hun foto's in één keer. */
export async function verwijderProject(projectId) {
  if (geheugen) {
    geheugen.projecten.delete(projectId);
    for (const [id, h] of geheugen.hopen) {
      if (h.projectId !== projectId) continue;
      for (const f of fotoIdsVan(h)) geheugen.fotos.delete(f);
      geheugen.hopen.delete(id);
    }
    return;
  }
  const db = await openDb();
  const t = db.transaction(['projecten', 'hopen', 'fotos'], 'readwrite');
  t.objectStore('projecten').delete(projectId);
  const hopen = t.objectStore('hopen');
  const fotos = t.objectStore('fotos');
  // Met een callback (niet met await), zodat de transactie zeker actief blijft.
  const verzoek = hopen.index('projectId').getAll(projectId);
  verzoek.onsuccess = () => {
    for (const h of verzoek.result) {
      for (const f of fotoIdsVan(h)) fotos.delete(f);
      hopen.delete(h.id);
    }
  };
  await klaar(t);
}

/** Verwijdert één hoop met zijn foto en hoogtekaart. */
export async function verwijderHoop(hoop) {
  if (geheugen) {
    geheugen.hopen.delete(hoop.id);
    for (const f of fotoIdsVan(hoop)) geheugen.fotos.delete(f);
    return;
  }
  const db = await openDb();
  const t = db.transaction(['hopen', 'fotos'], 'readwrite');
  t.objectStore('hopen').delete(hoop.id);
  for (const f of fotoIdsVan(hoop)) t.objectStore('fotos').delete(f);
  await klaar(t);
}

/** Bewaart een project, zijn hopen en eventuele foto's in één keer (bijv. bij dupliceren). */
export async function bewaarProjectMetHopen(project, hopen, fotos = []) {
  if (geheugen) {
    geheugen.projecten.set(project.id, kopie(project));
    for (const h of hopen) geheugen.hopen.set(h.id, kopie(h));
    for (const f of fotos) geheugen.fotos.set(f.id, kopie(f));
    return;
  }
  const db = await openDb();
  const t = db.transaction(['projecten', 'hopen', 'fotos'], 'readwrite');
  t.objectStore('projecten').put(project);
  for (const h of hopen) t.objectStore('hopen').put(h);
  for (const f of fotos) t.objectStore('fotos').put(f);
  await klaar(t);
}

/**
 * Bewaart een hoop met nieuwe afbeeldingen in één keer en ruimt oude afbeeldingen op.
 * nieuwe: [{ id, type, breedte, hoogte, data: ArrayBuffer }]; weg: sleutels die weg mogen.
 */
export async function bewaarHoopMetFotos(hoop, nieuwe = [], weg = []) {
  const blijft = new Set(nieuwe.map((f) => f.id));
  const verwijder = weg.filter((id) => id && !blijft.has(id));
  if (geheugen) {
    for (const f of nieuwe) geheugen.fotos.set(f.id, kopie(f));
    for (const id of verwijder) geheugen.fotos.delete(id);
    geheugen.hopen.set(hoop.id, kopie(hoop));
    return;
  }
  const db = await openDb();
  const t = db.transaction(['hopen', 'fotos'], 'readwrite');
  for (const f of nieuwe) t.objectStore('fotos').put(f);
  for (const id of verwijder) t.objectStore('fotos').delete(id);
  t.objectStore('hopen').put(hoop);
  await klaar(t);
}

/** Bewaart een hoop met een nieuwe foto in één keer en ruimt de oude foto op. */
export function bewaarHoopMetFoto(hoop, foto, oudeFotoId = null) {
  return bewaarHoopMetFotos(hoop, [foto], oudeFotoId ? [oudeFotoId] : []);
}

/** Kopie van een foto met een nieuwe sleutel (voor dupliceren), of null. */
export async function kopieVanFoto(fotoId) {
  if (!fotoId) return null;
  const f = await haal('fotos', fotoId);
  return f ? { ...f, id: maakId() } : null;
}

export async function instellingen() {
  const i = await haal('instellingen', SLEUTEL_INSTELLINGEN);
  return { ...STANDAARD_INSTELLINGEN, ...(i || {}), sleutel: SLEUTEL_INSTELLINGEN };
}

export async function bewaarInstellingen(wijzigingen) {
  const huidig = await instellingen();
  return bewaar('instellingen', { ...huidig, ...wijzigingen, sleutel: SLEUTEL_INSTELLINGEN });
}

// ---------------------------------------------------------------------------
// Foto's als tekst (base64) voor de back-up
// ---------------------------------------------------------------------------

export function naarBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let tekst = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    tekst += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(tekst);
}

export function uitBase64(tekst) {
  const binair = atob(tekst);
  const bytes = new Uint8Array(binair.length);
  for (let i = 0; i < binair.length; i += 1) bytes[i] = binair.charCodeAt(i);
  return bytes.buffer;
}

/**
 * Alle gegevens voor een back-up. Met metFotos: true gaan de foto's mee die bij
 * een hoop horen, als base64-tekst.
 */
export async function exporteer({ metFotos = false } = {}) {
  const [projecten, hopen, materialen, inst] = await Promise.all([
    alle('projecten'),
    alle('hopen'),
    alle('materialen'),
    instellingen(),
  ]);
  const fotos = [];
  if (metFotos) {
    const nodig = new Set(hopen.flatMap(fotoIdsVan));
    for (const f of await alle('fotos')) {
      if (!nodig.has(f.id)) continue;
      fotos.push({ id: f.id, type: f.type, breedte: f.breedte, hoogte: f.hoogte, data: naarBase64(f.data) });
    }
  } else {
    // Zonder foto's: de verwijzing en de punten gaan niet mee, de maten wel.
    // Van een scan gaan de uitkomst en de omtrek wel mee, de hoogtekaart niet.
    for (const h of hopen) {
      if (h.foto) h.foto = null;
      if (h.scan) h.scan.kaartId = null;
    }
  }
  return { projecten, hopen, materialen, instellingen: inst, fotos };
}

/** Vervangt alle gegevens door een (gecontroleerde) back-up, in één transactie. */
export async function vervangAlles({ projecten, hopen, materialen, instellingen: inst, fotos = [] }) {
  const nieuweInst = { ...STANDAARD_INSTELLINGEN, ...(await instellingen()), ...inst, sleutel: SLEUTEL_INSTELLINGEN };
  // Eerst omzetten (buiten de transactie, die mag niet wachten).
  const fotoRecords = fotos.map((f) => ({ id: f.id, type: f.type, breedte: f.breedte, hoogte: f.hoogte, data: uitBase64(f.data) }));
  if (geheugen) {
    geheugen.projecten = new Map(projecten.map((p) => [p.id, kopie(p)]));
    geheugen.hopen = new Map(hopen.map((h) => [h.id, kopie(h)]));
    geheugen.materialen = new Map(materialen.map((m) => [m.id, kopie(m)]));
    geheugen.instellingen = new Map([[SLEUTEL_INSTELLINGEN, nieuweInst]]);
    geheugen.fotos = new Map(fotoRecords.map((f) => [f.id, f]));
    return;
  }
  const db = await openDb();
  const t = db.transaction(STORES, 'readwrite');
  for (const store of STORES) t.objectStore(store).clear();
  for (const p of projecten) t.objectStore('projecten').put(p);
  for (const h of hopen) t.objectStore('hopen').put(h);
  for (const m of materialen) t.objectStore('materialen').put(m);
  for (const f of fotoRecords) t.objectStore('fotos').put(f);
  t.objectStore('instellingen').put(nieuweInst);
  await klaar(t);
}

/** Zet de dichtheidstabel terug naar de startwaarden. */
export async function herstelMaterialen() {
  const lijst = STANDAARD_MATERIALEN.map((m, i) => ({ ...m, volgorde: i }));
  if (geheugen) {
    geheugen.materialen = new Map(lijst.map((m) => [m.id, m]));
    return;
  }
  const db = await openDb();
  const t = db.transaction('materialen', 'readwrite');
  const s = t.objectStore('materialen');
  s.clear();
  for (const m of lijst) s.put(m);
  await klaar(t);
}

// ---------------------------------------------------------------------------
// Blijvende opslag (StorageManager)
// ---------------------------------------------------------------------------

/** Vraagt de browser de gegevens niet zomaar te wissen. Geeft true/false/null (onbekend). */
export async function vraagBlijvendeOpslag() {
  try {
    if (!navigator.storage || typeof navigator.storage.persist !== 'function') return null;
    if (typeof navigator.storage.persisted === 'function' && (await navigator.storage.persisted())) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

/** Status van de opslag: { beschermd: true/false/null, gebruikt: bytes|null, ruimte: bytes|null }. */
export async function opslagStatus() {
  const status = { beschermd: null, gebruikt: null, ruimte: null, geheugen: Boolean(geheugen) };
  try {
    if (navigator.storage && typeof navigator.storage.persisted === 'function') {
      status.beschermd = await navigator.storage.persisted();
    }
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      const s = await navigator.storage.estimate();
      status.gebruikt = Number.isFinite(s.usage) ? s.usage : null;
      status.ruimte = Number.isFinite(s.quota) ? s.quota : null;
    }
  } catch {
    // geen status beschikbaar; laat null staan
  }
  return status;
}
