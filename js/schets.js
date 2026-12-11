// Hoopmeter – schetsen van de vormen als SVG, met de ingevulde maten erin.
// Op schaal waar dat kan; heel platte of smalle hopen worden iets aangedikt
// zodat de schets leesbaar blijft. Alles wordt via DOM-methoden opgebouwd.

import { formatInvoer, VORMEN } from './core.js';

const NS = 'http://www.w3.org/2000/svg';

/** Voorbeeldmaten voor de vorm als er nog niets is ingevuld. */
const VOORBEELD = {
  kegel: { d: 10, h: 3 },
  rug: { L: 20, B: 6, H: 2.5 },
  'afgeknotte-kegel': { D: 10, d: 4, h: 3 },
  bunker: { Lo: 10, Bo: 8, Lb: 4, Bb: 2, h: 3 },
};

function svg(tag, attrs = {}, ...kinderen) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const kind of kinderen) el.append(kind);
  return el;
}

const punten = (lijst) => lijst.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

function maatwaarden(vorm, maten) {
  const voorbeeld = VOORBEELD[vorm];
  const m = {};
  for (const key of Object.keys(voorbeeld)) {
    const w = maten ? maten[key] : null;
    m[key] = typeof w === 'number' && Number.isFinite(w) && w >= 0 ? w : voorbeeld[key];
  }
  return m;
}

function label(vorm, key, maten) {
  const def = VORMEN[vorm].maten.find((m) => m.key === key);
  const w = maten ? maten[key] : null;
  const tekst = typeof w === 'number' && Number.isFinite(w) ? `${formatInvoer(w)} m` : '?';
  return `${def.symbool} = ${tekst}`;
}

function pijl(x, y, richting) {
  const g = 6;
  const vormen = {
    links: [[x, y], [x + g, y - g / 2], [x + g, y + g / 2]],
    rechts: [[x, y], [x - g, y - g / 2], [x - g, y + g / 2]],
    op: [[x, y], [x - g / 2, y + g], [x + g / 2, y + g]],
    neer: [[x, y], [x - g / 2, y - g], [x + g / 2, y - g]],
  };
  return svg('polygon', { class: 'maatpijl', points: punten(vormen[richting]) });
}

/** Horizontale maatlijn met tekst erboven of eronder. */
function maatH(x1, x2, y, tekst, tekstOnder = true) {
  return svg(
    'g',
    {},
    svg('line', { class: 'maatlijn', x1, y1: y, x2, y2: y }),
    pijl(x1, y, 'links'),
    pijl(x2, y, 'rechts'),
    svg('text', { class: 'maattekst', x: (x1 + x2) / 2, y: tekstOnder ? y + 18 : y - 7, 'text-anchor': 'middle' }, tekst),
  );
}

/** Verticale maatlijn met tekst ernaast (rechts of links). */
function maatV(x, y1, y2, tekst, tekstRechts = true) {
  return svg(
    'g',
    {},
    svg('line', { class: 'maatlijn', x1: x, y1, x2: x, y2 }),
    pijl(x, y1, 'op'),
    pijl(x, y2, 'neer'),
    svg('text', {
      class: 'maattekst',
      x: tekstRechts ? x + 8 : x - 8,
      y: (y1 + y2) / 2 + 5,
      'text-anchor': tekstRechts ? 'start' : 'end',
    }, tekst),
  );
}

const hulplijn = (x1, y1, x2, y2) => svg('line', { class: 'hulplijn', x1, y1, x2, y2 });
const grond = (x1, x2, y) => svg('line', { class: 'grond', x1, y1: y, x2, y2: y });
const bijschrift = (x, y, tekst, anker = 'middle') => svg('text', { class: 'bijschrift', x, y, 'text-anchor': anker }, tekst);

/** Begrenst de getekende hoogte zodat platte hopen leesbaar blijven. */
const begrens = (w, min, max) => Math.max(min, Math.min(max, w));

function kegel(maten) {
  const m = maatwaarden('kegel', maten);
  const s = Math.min(200 / m.d, 96 / m.h);
  const W = begrens(m.d * s, 90, 200);
  const H = begrens(m.h * s, 34, 96);
  const cx = 130;
  const voet = 160;
  return [
    grond(10, 250, voet),
    svg('polygon', { class: 'hoop', points: punten([[cx - W / 2, voet], [cx, voet - H], [cx + W / 2, voet]]) }),
    hulplijn(cx, voet - H, cx + W / 2 + 24, voet - H),
    maatH(cx - W / 2, cx + W / 2, voet + 16, label('kegel', 'd', maten)),
    maatV(cx + W / 2 + 24, voet - H, voet, label('kegel', 'h', maten)),
  ];
}

function rug(maten) {
  const m = maatwaarden('rug', maten);
  const L = Math.max(m.L, m.B);
  const s = Math.min(220 / L, 60 / m.H);
  const W = begrens(L * s, 120, 220);
  const k = Math.min((m.B / L) * W, W / 2) / 2; // halve breedte = lengte van de kop
  const kop = begrens(k, 14, W / 2.2);
  const H = begrens(m.H * s, 28, 60);
  const x0 = 14;
  const voet = 156;
  // zij-aanzicht
  const zij = [
    grond(4, x0 + W + 10, voet),
    svg('polygon', { class: 'hoop', points: punten([[x0, voet], [x0 + kop, voet - H], [x0 + W - kop, voet - H], [x0 + W, voet]]) }),
    maatH(x0, x0 + W, voet + 16, label('rug', 'L', maten)),
    hulplijn(x0 + W - kop, voet - H, x0 + W + 22, voet - H),
    maatV(x0 + W + 22, voet - H, voet, label('rug', 'H', maten)),
    bijschrift(Math.max(x0 + W / 2, 135), voet - H - 10, 'zijaanzicht'), // rechts van de B-maat houden
  ];
  // kopse kant, klein linksboven
  const kb = 64;
  const kh = begrens((m.H / m.B) * kb, 14, 32);
  const kx = 20;
  const ky = 52;
  const kopAanzicht = [
    svg('polygon', { class: 'hoop', points: punten([[kx, ky], [kx + kb / 2, ky - kh], [kx + kb, ky]]) }),
    maatH(kx, kx + kb, ky + 10, label('rug', 'B', maten)),
    bijschrift(kx + kb + 10, ky - 4, 'kopse kant', 'start'),
  ];
  return [...zij, ...kopAanzicht];
}

function afgeknotteKegel(maten) {
  const m = maatwaarden('afgeknotte-kegel', maten);
  const breedste = Math.max(m.D, m.d);
  const s = Math.min(200 / breedste, 90 / m.h);
  const W = begrens(m.D * s, 90, 200);
  const w = begrens(m.d * s, 0, 200);
  const H = begrens(m.h * s, 34, 90);
  const cx = 130;
  const voet = 168;
  const top = voet - H;
  return [
    grond(10, 250, voet),
    svg('polygon', { class: 'hoop', points: punten([[cx - W / 2, voet], [cx - w / 2, top], [cx + w / 2, top], [cx + W / 2, voet]]) }),
    maatH(cx - W / 2, cx + W / 2, voet + 16, label('afgeknotte-kegel', 'D', maten)),
    w > 6
      ? maatH(cx - w / 2, cx + w / 2, top - 10, label('afgeknotte-kegel', 'd', maten), false)
      : svg('text', { class: 'maattekst', x: cx, y: top - 10, 'text-anchor': 'middle' }, label('afgeknotte-kegel', 'd', maten)),
    hulplijn(cx + w / 2, top, Math.max(cx + W / 2, cx + w / 2) + 24, top),
    maatV(Math.max(cx + W / 2, cx + w / 2) + 24, top, voet, label('afgeknotte-kegel', 'h', maten)),
  ];
}

function bunker(maten) {
  const m = maatwaarden('bunker', maten);
  const s = Math.min(120 / Math.max(m.Lo, m.Lb), 76 / Math.max(m.Bo, m.Bb), 76 / m.h);
  const L = begrens(m.Lo * s, 60, 120);
  const l = begrens(m.Lb * s, 0, 120);
  const B = begrens(m.Bo * s, 36, 76);
  const b = begrens(m.Bb * s, 0, 76);
  const H = begrens(m.h * s, 30, 76);
  const voet = 168;
  const top = voet - H;
  // vooraanzicht; links ruimte voor de hoogtemaat
  const vx = 100 + Math.max(L, l) / 2;
  const voor = [
    svg('polygon', { class: 'hoop', points: punten([[vx - L / 2, voet], [vx - l / 2, top], [vx + l / 2, top], [vx + L / 2, voet]]) }),
    maatH(vx - L / 2, vx + L / 2, voet + 16, label('bunker', 'Lo', maten)),
    l > 6
      ? maatH(vx - l / 2, vx + l / 2, top - 10, label('bunker', 'Lb', maten), false)
      : svg('text', { class: 'maattekst', x: vx, y: top - 10, 'text-anchor': 'middle' }, label('bunker', 'Lb', maten)),
    hulplijn(88, top, vx - l / 2, top),
    maatV(88, top, voet, label('bunker', 'h', maten), false),
    bijschrift(vx, top - 36, 'vooraanzicht'),
  ];
  // zijaanzicht
  const zx = 288;
  const zij = [
    svg('polygon', { class: 'hoop', points: punten([[zx - B / 2, voet], [zx - b / 2, top], [zx + b / 2, top], [zx + B / 2, voet]]) }),
    maatH(zx - B / 2, zx + B / 2, voet + 16, label('bunker', 'Bo', maten)),
    b > 6
      ? maatH(zx - b / 2, zx + b / 2, top - 10, label('bunker', 'Bb', maten), false)
      : svg('text', { class: 'maattekst', x: zx, y: top - 10, 'text-anchor': 'middle' }, label('bunker', 'Bb', maten)),
    bijschrift(zx, top - 36, 'zijaanzicht'),
  ];
  return [grond(80, 336, voet), ...voor, ...zij];
}

const TEKENAARS = { kegel, rug, 'afgeknotte-kegel': afgeknotteKegel, bunker };

/**
 * Kader per vorm: [boven, onder] in tekeneenheden. Vast per vorm, zodat de schets
 * niet van hoogte verandert tijdens het typen (anders verspringen de invoervelden).
 */
const KADER = { kegel: [52, 200], rug: [12, 196], 'afgeknotte-kegel': [56, 208], bunker: [42, 208] };

/** Grote schets met maten. */
export function maakSchets(vorm, maten) {
  const teken = TEKENAARS[vorm];
  const def = VORMEN[vorm];
  const el = svg('svg', {
    class: 'schets',
    viewBox: `0 ${(KADER[vorm] || [0, 210])[0]} 340 ${(KADER[vorm] || [0, 210])[1] - (KADER[vorm] || [0, 210])[0]}`,
    role: 'img',
    'aria-label': def ? `Schets van een ${def.naam.toLowerCase()} met de ingevulde maten` : 'Schets',
  });
  if (teken) for (const deel of teken(maten)) el.append(deel);
  return el;
}

/** Klein pictogram voor de vormkeuze, zonder maten. */
export function maakPictogram(vorm) {
  const el = svg('svg', { class: 'schets', viewBox: '0 0 84 48', 'aria-hidden': 'true', focusable: 'false' });
  const voet = 42;
  const vormen = {
    kegel: [[14, voet], [42, 8], [70, voet]],
    rug: [[4, voet], [20, 14], [64, 14], [80, voet]],
    'afgeknotte-kegel': [[12, voet], [30, 12], [54, 12], [72, voet]],
    bunker: [[8, voet], [16, 16], [64, 16], [76, voet]],
  };
  el.append(svg('line', { class: 'grond', x1: 2, y1: voet, x2: 82, y2: voet }));
  el.append(svg('polygon', { class: 'hoop', points: punten(vormen[vorm] || vormen.kegel) }));
  if (vorm === 'bunker') {
    // bovenvlak schuin, zodat het als rechthoek leest
    el.append(svg('polygon', { class: 'hoop', points: punten([[16, 16], [26, 7], [72, 7], [64, 16]]) }));
    el.append(svg('line', { class: 'hoop-lijn', x1: 64, y1: 16, x2: 72, y2: 7 }));
  }
  if (vorm === 'rug') {
    el.append(svg('line', { class: 'hoop-lijn', x1: 20, y1: 14, x2: 20, y2: voet }));
    el.append(svg('line', { class: 'hoop-lijn', x1: 64, y1: 14, x2: 64, y2: voet }));
  }
  return el;
}
