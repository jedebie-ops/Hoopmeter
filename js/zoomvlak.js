// Hoopmeter – zoomvlak: een canvas waarop je met vinger, pen of muis zoomt en schuift,
// en punten zet of versleept, met een vergrootglas tijdens het slepen.
// Gebruikt door het fotoscherm (methode B) en het scanscherm (methode D).
// Bediening met pointer events: tikken zet een punt, een punt slepen verplaatst het,
// slepen op het beeld schuift, twee vingers zoomen en schuiven, het muiswiel zoomt.

import { el } from './dom.js';

const RAAK_VINGER = 28; // zo dichtbij moet je een punt aanraken om het te slepen
const RAAK_MUIS = 14;
const LOEP_STRAAL = 62;
export const KLEUR = Object.freeze({ donker: '#14212B', licht: '#FFFFFF' });

/**
 * Maakt een zoomvlak.
 * opties: {
 *   bron: afbeelding of canvas; breedte, hoogte: maat van de bron in pixels;
 *   maxSchaal: hoogste zoom (schermpixels per bronpixel);
 *   glad(schaal): of de bron vloeiend getekend wordt (standaard bij schaal < 2);
 *   testNaam, ariaLabel, klasse;
 *   punten(): [{ naam, x, y }] – de sleepbare punten in bronpixels;
 *   tekenBovenop(ctx, { naarScherm, actief, schaal }) – lijnen en punten, in schermpixels;
 *   sleepBegin(naam) → momentopname; herstel(momentopname);
 *   sleep(naam, punt, { schaal }) – punt (begrensd tot de bron) tijdens het slepen;
 *   sleepKlaar(naam, momentopname) – slepen afgerond;
 *   tik(punt, { schaal }) – tik op het beeld (ook op een punt zonder te slepen);
 *   naWijziging() – na een afgebroken sleep of het begin van knijpen.
 * }
 * Geeft { venster, canvas, teken, zoom, toon, passend, schaal, opruimen }.
 */
export function maakZoomvlak(opties) {
  const { bron, breedte: W, hoogte: H } = opties;
  const maxSchaal = opties.maxSchaal || 8;
  const glad = opties.glad || ((s) => s < 2);
  const venster = el('div', { class: opties.klasse || 'foto-venster' });
  const canvas = el('canvas', { class: 'foto-canvas', 'data-test': opties.testNaam, role: 'img', 'aria-label': opties.ariaLabel });
  venster.append(canvas);
  const ctx = canvas.getContext('2d');
  const view = { schaal: 1, x: 0, y: 0 };
  let cssB = 0;
  let cssH = 0;
  let dpr = 1;
  let passendSchaal = 1;
  let passendStand = true;
  let loep = null;
  let gebaar = null;
  const wijzers = new Map();

  const naarBron = (p) => ({ x: (p.x - view.x) / view.schaal, y: (p.y - view.y) / view.schaal });
  const naarScherm = (p) => ({ x: view.x + p.x * view.schaal, y: view.y + p.y * view.schaal });
  // Een klein beeld (bijv. een grof raster) mag altijd tot 4× passend worden vergroot.
  const begrensSchaal = (s) => Math.min(Math.max(maxSchaal, passendSchaal * 4), Math.max(passendSchaal * 0.5, s));

  const begrens = () => {
    const marge = 48;
    const b = W * view.schaal;
    const h = H * view.schaal;
    view.x = Math.min(cssB - marge, Math.max(marge - b, view.x));
    view.y = Math.min(cssH - marge, Math.max(marge - h, view.y));
  };

  const zetPassend = () => {
    passendSchaal = Math.min(cssB / W, cssH / H);
    view.schaal = passendSchaal;
    view.x = (cssB - W * view.schaal) / 2;
    view.y = (cssH - H * view.schaal) / 2;
    passendStand = true;
  };

  /** Toont het deel (x0, y0)–(x1, y1) van de bron (bronpixels) met ruimte eromheen; nooit kleiner dan passend. */
  function toon(x0, y0, x1, y1) {
    if (!(cssB > 0 && cssH > 0) || ![x0, y0, x1, y1].every(Number.isFinite)) return;
    const s = begrensSchaal(Math.min(cssB / (Math.max(1, x1 - x0) * 1.6), cssH / (Math.max(1, y1 - y0) * 1.6)));
    if (s <= passendSchaal) {
      zetPassend();
    } else {
      view.schaal = s;
      view.x = cssB / 2 - ((x0 + x1) / 2) * s;
      view.y = cssH / 2 - ((y0 + y1) / 2) * s;
      passendStand = false;
      begrens();
    }
    teken();
  }

  function zoom(factor, cx = cssB / 2, cy = cssH / 2) {
    const nieuw = begrensSchaal(view.schaal * factor);
    const f = nieuw / view.schaal;
    view.x = cx - (cx - view.x) * f;
    view.y = cy - (cy - view.y) * f;
    view.schaal = nieuw;
    passendStand = false;
    begrens();
    teken();
  }

  function tekenLoep() {
    const R = LOEP_STRAAL;
    let cx = 12 + R;
    const cy = 12 + R;
    if (loep.scherm.x < 2 * R + 48 && loep.scherm.y < 2 * R + 48) cx = cssB - 12 - R;
    const L = Math.max(view.schaal * 3, 1.5);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, 2 * Math.PI);
    ctx.clip();
    ctx.fillStyle = '#000';
    ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    ctx.setTransform(dpr * L, 0, 0, dpr * L, dpr * (cx - loep.punt.x * L), dpr * (cy - loep.punt.y * L));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bron, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const [kleur, dikte] of [[KLEUR.donker, 3], [KLEUR.licht, 1.5]]) {
      ctx.strokeStyle = kleur;
      ctx.lineWidth = dikte;
      ctx.beginPath();
      ctx.moveTo(cx - R, cy); ctx.lineTo(cx - 6, cy);
      ctx.moveTo(cx + 6, cy); ctx.lineTo(cx + R, cy);
      ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy - 6);
      ctx.moveTo(cx, cy + 6); ctx.lineTo(cx, cy + R);
      ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, 2 * Math.PI);
    ctx.lineWidth = 4;
    ctx.strokeStyle = KLEUR.licht;
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = KLEUR.donker;
    ctx.stroke();
  }

  function teken() {
    if (!cssB || !cssH) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr * view.schaal, 0, 0, dpr * view.schaal, dpr * view.x, dpr * view.y);
    ctx.imageSmoothingEnabled = glad(view.schaal);
    ctx.drawImage(bron, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const actief = gebaar && gebaar.soort === 'punt' ? gebaar.naam : null;
    opties.tekenBovenop(ctx, { naarScherm, actief, schaal: view.schaal });
    if (loep) tekenLoep();
    canvas.dataset.schaal = String(view.schaal);
    canvas.dataset.x = String(view.x);
    canvas.dataset.y = String(view.y);
  }

  function pasGrootteAan() {
    const r = venster.getBoundingClientRect();
    const b = Math.round(r.width);
    const h = Math.round(r.height);
    if (b < 2 || h < 2) return;
    const midden = cssB ? naarBron({ x: cssB / 2, y: cssH / 2 }) : null;
    cssB = b;
    cssH = h;
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(b * dpr);
    canvas.height = Math.round(h * dpr);
    passendSchaal = Math.min(cssB / W, cssH / H);
    if (passendStand || !midden) {
      zetPassend();
    } else {
      view.x = cssB / 2 - midden.x * view.schaal;
      view.y = cssH / 2 - midden.y * view.schaal;
      begrens();
    }
    teken();
  }

  let waarnemer = null;
  if (typeof ResizeObserver === 'function') {
    waarnemer = new ResizeObserver(() => pasGrootteAan());
    waarnemer.observe(venster);
  }
  window.addEventListener('resize', pasGrootteAan);
  requestAnimationFrame(pasGrootteAan);

  // --- bediening met vinger, pen of muis ---
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function puntBij(p, soort) {
    let beste = null;
    let afst = soort === 'mouse' ? RAAK_MUIS : RAAK_VINGER;
    for (const pt of opties.punten()) {
      const q = naarScherm(pt);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= afst) {
        afst = d;
        beste = pt.naam;
      }
    }
    return beste;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // nagebootste of al losgelaten pointer: niet erg
    }
    const p = pos(e);
    wijzers.set(e.pointerId, p);
    if (wijzers.size === 2) {
      if (gebaar && gebaar.soort === 'punt' && gebaar.bewogen) opties.herstel(gebaar.voor);
      const [a, b] = [...wijzers.values()];
      gebaar = {
        soort: 'knijp',
        afstand: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
        midden: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        view: { ...view },
      };
      loep = null;
      opties.naWijziging?.();
      teken();
      return;
    }
    if (wijzers.size > 2) return;
    const naam = puntBij(p, e.pointerType);
    gebaar = naam
      ? { soort: 'punt', naam, bewogen: false, voor: opties.sleepBegin(naam), start: p, id: e.pointerId }
      : { soort: 'tik', start: p, view: { ...view }, id: e.pointerId };
    if (naam) teken();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!wijzers.has(e.pointerId)) return;
    const p = pos(e);
    wijzers.set(e.pointerId, p);
    if (!gebaar) return;
    if (gebaar.soort === 'knijp') {
      if (wijzers.size < 2) return;
      const [a, b] = [...wijzers.values()];
      const afst = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const midden = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const v0 = gebaar.view;
      const fx = (gebaar.midden.x - v0.x) / v0.schaal;
      const fy = (gebaar.midden.y - v0.y) / v0.schaal;
      view.schaal = begrensSchaal((v0.schaal * afst) / gebaar.afstand);
      view.x = midden.x - fx * view.schaal;
      view.y = midden.y - fy * view.schaal;
      passendStand = false;
      begrens();
      teken();
    } else if (gebaar.soort === 'punt' && e.pointerId === gebaar.id) {
      if (!gebaar.bewogen && Math.hypot(p.x - gebaar.start.x, p.y - gebaar.start.y) < 3) return;
      gebaar.bewogen = true;
      const fp = naarBron(p);
      const punt = { x: Math.min(W, Math.max(0, fp.x)), y: Math.min(H, Math.max(0, fp.y)) };
      opties.sleep(gebaar.naam, punt, { schaal: view.schaal });
      loep = { punt, scherm: p };
      teken();
    } else if ((gebaar.soort === 'tik' || gebaar.soort === 'schuif') && e.pointerId === gebaar.id) {
      const dx = p.x - gebaar.start.x;
      const dy = p.y - gebaar.start.y;
      if (gebaar.soort === 'tik' && Math.hypot(dx, dy) < 8) return;
      gebaar.soort = 'schuif';
      view.x = gebaar.view.x + dx;
      view.y = gebaar.view.y + dy;
      passendStand = false;
      begrens();
      teken();
    }
  });

  const einde = (e, afgebroken) => {
    if (!wijzers.has(e.pointerId)) return;
    const p = pos(e);
    wijzers.delete(e.pointerId);
    const g = gebaar;
    if (!g) return;
    if (g.soort === 'knijp' || g.soort === 'klaar') {
      gebaar = wijzers.size === 0 ? null : { soort: 'klaar' };
      return;
    }
    gebaar = null;
    loep = null;
    if (g.soort === 'punt') {
      if (g.bewogen && !afgebroken) {
        opties.sleepKlaar(g.naam, g.voor);
      } else {
        if (g.bewogen) opties.herstel(g.voor);
        opties.naWijziging?.();
        teken();
        // Alleen getikt (niet gesleept) vlak bij een bestaand punt: dan telt het als tik.
        if (!g.bewogen && !afgebroken) tik(p);
      }
    } else if (g.soort === 'tik' && !afgebroken) {
      tik(p);
    }
  };
  const tik = (p) => opties.tik(naarBron(p), { schaal: view.schaal });
  const losgelaten = (e) => einde(e, false);
  const afgebroken = (e) => einde(e, true);
  window.addEventListener('pointerup', losgelaten);
  window.addEventListener('pointercancel', afgebroken);
  canvas.addEventListener('lostpointercapture', afgebroken); // na pointerup al opgeruimd, dan doet dit niets
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = pos(e);
    zoom(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
  }, { passive: false });

  return {
    venster,
    canvas,
    teken,
    zoom,
    toon,
    passend: () => {
      zetPassend();
      teken();
    },
    schaal: () => view.schaal,
    opruimen: () => {
      if (waarnemer) waarnemer.disconnect();
      window.removeEventListener('resize', pasGrootteAan);
      window.removeEventListener('pointerup', losgelaten);
      window.removeEventListener('pointercancel', afgebroken);
    },
  };
}
