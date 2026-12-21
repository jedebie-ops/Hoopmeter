// Hoopmeter – kleine hulpfuncties om schermonderdelen te bouwen.
// Tekst wordt altijd als tekst ingevoegd (nooit als HTML), dus ingevoerde of
// ingelezen namen kunnen geen code uitvoeren.

const NS = 'http://www.w3.org/2000/svg';

/**
 * Maakt een element. attrs: gewone attributen, plus `class`, `dataset`,
 * eigenschappen `value`/`checked`/`selected`, en `on...`-functies.
 */
export function el(tag, attrs = {}, ...kinderen) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k === 'value' || k === 'checked' || k === 'selected') e[k] = v;
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, String(v));
  }
  voegToe(e, kinderen);
  return e;
}

function voegToe(ouder, kinderen) {
  for (const kind of kinderen.flat(Infinity)) {
    if (kind === null || kind === undefined || kind === false) continue;
    ouder.append(kind instanceof Node ? kind : String(kind));
  }
}

const PADEN = {
  plus: ['M12 5v14', 'M5 12h14'],
  kopie: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
  prullenbak: ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'],
  delen: ['M12 3v12', 'M7 8l5-5 5 5', 'M5 13v8h14v-8'],
  printer: ['M7 9V3h10v6', 'M7 17H4v-7h16v7h-3', 'M7 14h10v7H7z'],
  download: ['M12 3v12', 'M7 10l5 5 5-5', 'M5 21h14'],
  upload: ['M12 21V9', 'M7 14l5-5 5 5', 'M5 3h14'],
  rapport: ['M7 3h7l4 4v14H6V3z', 'M14 3v4h4', 'M9 12h6', 'M9 16h6'],
  gps: ['M12 2v4', 'M12 18v4', 'M2 12h4', 'M18 12h4', 'M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10z'],
  pijl: ['M9 6l6 6-6 6'],
  installeren: ['M12 3v11', 'M8 10l4 4 4-4', 'M4 17v3h16v-3'],
  schild: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 'M8.5 12l2.5 2.5 4.5-5'],
  camera: ['M4 8h3l2-3h6l2 3h3v11H4z', 'M12 9.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z'],
  foto: ['M4 5h16v14H4z', 'M4 16l5-5 4 4 3-3 4 4', 'M15 7.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3z'],
  hoek: ['M4 20h16', 'M4 20L18 6', 'M11 20a7 7 0 0 0-2.1-5'],
  ongedaan: ['M9 5L4 10l5 5', 'M4 10h10a5 5 0 0 1 0 10h-3'],
  min: ['M5 12h14'],
  passend: ['M4 9V4h5', 'M15 4h5v5', 'M20 15v5h-5', 'M9 20H4v-5'],
  voorstel: ['M5 10l4-6h6l4 6-4 9H9z', 'M12 10.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3z'],
  ander: ['M4 12a8 8 0 0 1 14-5', 'M18 3v4h-4', 'M20 12a8 8 0 0 1-14 5', 'M6 21v-4h4'],
  kruis: ['M6 6l12 12', 'M18 6L6 18'],
  stop: ['M7 7h10v10H7z'],
};

/** Lijnpictogram (24 x 24) dat de tekstkleur volgt. */
export function icoon(naam, klasse = '') {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (klasse) svg.setAttribute('class', klasse);
  for (const d of PADEN[naam] || []) {
    const pad = document.createElementNS(NS, 'path');
    pad.setAttribute('d', d);
    svg.append(pad);
  }
  return svg;
}

/** Leest een bestand als tekst (ook in oudere browsers zonder Blob.text). */
export function leesTekst(bestand) {
  if (typeof bestand.text === 'function') return bestand.text();
  return new Promise((ok, fout) => {
    const lezer = new FileReader();
    lezer.onload = () => ok(String(lezer.result));
    lezer.onerror = () => fout(lezer.error);
    lezer.readAsText(bestand);
  });
}
