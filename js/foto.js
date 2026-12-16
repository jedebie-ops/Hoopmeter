// Hoopmeter – methode B: maten uit een foto met een referentie van bekende lengte.
// Het zoomen, schuiven en slepen zit in zoomvlak.js: tikken zet het volgende punt,
// een punt slepen verplaatst het, twee vingers zoomen en schuiven.
// Alle punten staan in fotopixels, met per punt de klikonzekerheid s.

import * as core from './core.js';
import * as db from './db.js';
import { el, icoon } from './dom.js';
import { getalVeld, knop, veldId } from './velden.js';
import { maakZoomvlak } from './zoomvlak.js';

const MAX_ZIJDE = 2048; // langste zijde van de bewaarde foto
const MAX_SCHAAL = 8; // schermpixels per fotopixel
const KLEUR = { ref: '#F2B705', basis: '#2EC4F1', top: '#FF5C7A', boven: '#4BD68A', donker: '#14212B', licht: '#FFFFFF' };

const STAPPEN = [
  { naam: 'refA', groep: 'ref', label: 'R', tekst: 'Tik op het ene uiteinde van de referentie.' },
  { naam: 'refB', groep: 'ref', label: 'R', tekst: 'Tik op het andere uiteinde van de referentie.' },
  { naam: 'basisA', groep: 'basis', label: 'V', tekst: 'Tik op de voet van de hoop, aan de ene kant.' },
  { naam: 'basisB', groep: 'basis', label: 'V', tekst: 'Tik op de voet van de hoop, aan de andere kant.' },
  { naam: 'top', groep: 'top', label: 'T', tekst: 'Tik op de top van de hoop. Bij een vlakke top: op de bovenrand.' },
  { naam: 'bovenA', groep: 'boven', label: 'B', tekst: 'Niet verplicht: tik op het ene uiteinde van de bovenkant.' },
  { naam: 'bovenB', groep: 'boven', label: 'B', tekst: 'Tik op het andere uiteinde van de bovenkant.' },
];

function laadAfbeelding(url) {
  return new Promise((ok, fout) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fout(new Error('Deze foto kan niet worden gelezen. Kies een foto in JPEG- of PNG-formaat.'));
    img.src = url;
  });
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
 * Leest een gekozen foto, verkleint hem tot hooguit 2048 pixels en maakt er een
 * JPEG van. Daarbij vallen verborgen gegevens (zoals de GPS-plek) weg.
 * Geeft { type, breedte, hoogte, data: ArrayBuffer }.
 */
export async function verwerkFoto(bestand) {
  const url = URL.createObjectURL(bestand);
  try {
    const img = await laadAfbeelding(url);
    const nb = img.naturalWidth;
    const nh = img.naturalHeight;
    if (!nb || !nh) throw new Error('Deze foto is leeg of kan niet worden gelezen.');
    const factor = Math.min(1, MAX_ZIJDE / Math.max(nb, nh));
    const breedte = Math.max(1, Math.round(nb * factor));
    const hoogte = Math.max(1, Math.round(nh * factor));
    const canvas = document.createElement('canvas');
    canvas.width = breedte;
    canvas.height = hoogte;
    canvas.getContext('2d').drawImage(img, 0, 0, breedte, hoogte);
    const blob = await new Promise((ok, fout) => {
      canvas.toBlob((b) => (b ? ok(b) : fout(new Error('De foto kon niet worden omgezet.'))), 'image/jpeg', 0.85);
    });
    return { type: 'image/jpeg', breedte, hoogte, data: await leesBuffer(blob) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function bestandKnop(tekst, icoonNaam, { camera, soort, testNaam, bijKies }) {
  // Zelfde aanpak als "Back-up terugzetten": het onzichtbare bestandsveld ligt over de knop.
  const invoer = el('input', { type: 'file', accept: 'image/*', 'aria-label': tekst, 'data-test': testNaam });
  if (camera) invoer.setAttribute('capture', 'environment');
  invoer.addEventListener('change', () => {
    const bestand = invoer.files && invoer.files[0];
    invoer.value = '';
    if (bestand) bijKies(bestand);
  });
  return el('label', { class: `knop knop-${soort} knop-breed bestand-kiezen` }, icoon(icoonNaam), tekst, invoer);
}

function uitlegFoto(open) {
  return el('details', { class: 'uitklap', open },
    el('summary', {}, 'Zo maak je een goede foto'),
    el('div', { class: 'uitklap-inhoud' },
      el('ul', { class: 'opsomming' },
        el('li', {}, 'Sta recht voor de hoop en houd de telefoon rechtop, haaks op de hoop, ongeveer op halve hoogte van de hoop.'),
        el('li', {}, 'Zet een referentie van bekende lengte naast de hoop, even ver van je af als het midden van de hoop. Bijvoorbeeld een meetlat, baak of piketpaal.'),
        el('li', {}, 'Zorg dat de hele hoop en de referentie op de foto staan. Hoe groter de hoop op de foto, hoe nauwkeuriger.'),
        el('li', {}, 'Elke maat uit een foto krijgt 3% marge, plus de onzekerheid van waar je de punten zet. Inzoomen maakt die tweede kleiner.'),
      ),
    ),
  );
}

/**
 * Bouwt het fotoscherm van een hoop.
 * hulp: { bewaar(), bewaarMetFoto(record, oudeFotoId), bevestig(opties), meld(tekst), herlaad(), terug(tekst) }
 * Geeft { element, opruimen }.
 */
export async function bouwFotoScherm(hoop, hulp) {
  const def = core.VORMEN[hoop.vorm];
  const keuzes = core.fotoBasisKeuzes(hoop.vorm);
  hoop.maten = hoop.maten || {};
  const record = hoop.foto && hoop.foto.fotoId ? await db.haal('fotos', hoop.foto.fotoId) : null;
  const status = el('p', { class: 'veld-hulp', 'aria-live': 'polite', 'data-test': 'foto-status' });

  const kiesBestand = async (bestand) => {
    const heeftPunten = hoop.foto && Object.keys(hoop.foto.punten || {}).length > 0;
    if (record && heeftPunten) {
      const ok = await hulp.bevestig({
        titel: 'Andere foto gebruiken?',
        tekst: 'De punten op de huidige foto worden gewist. De maten bij de hoop blijven staan.',
        knop: 'Andere foto',
      });
      if (!ok) return;
    }
    status.textContent = 'Foto wordt verwerkt…';
    try {
      const nieuw = await verwerkFoto(bestand);
      const rec = { id: db.maakId(), ...nieuw, gemaakt: new Date().toISOString() };
      const vorige = hoop.foto;
      const oud = vorige ? vorige.fotoId : null;
      hoop.foto = {
        fotoId: rec.id,
        basisMaat: vorige && keuzes.some((k) => k.key === vorige.basisMaat) ? vorige.basisMaat : (keuzes[0] ? keuzes[0].key : null),
        refLengte: vorige ? vorige.refLengte ?? null : null,
        punten: {},
      };
      try {
        await hulp.bewaarMetFoto(rec, oud);
      } catch (e) {
        // Niet opgeslagen: de hoop blijft bij de oude foto en zijn punten.
        hoop.foto = vorige;
        throw e;
      }
      hulp.herlaad();
    } catch (e) {
      status.textContent = e && e.name === 'QuotaExceededError'
        ? 'Er is niet genoeg opslagruimte op dit toestel voor deze foto.'
        : (e && e.message) || 'De foto kon niet worden verwerkt.';
    }
  };

  const bestandKnoppen = (opnieuw) => el('div', { class: 'knoppen knoppen-2' },
    bestandKnop(opnieuw ? 'Nieuwe foto maken' : 'Foto maken', 'camera', { camera: true, soort: opnieuw ? 'secundair' : 'primair', testNaam: 'foto-maken', bijKies: kiesBestand }),
    bestandKnop(opnieuw ? 'Andere foto kiezen' : 'Kies uit galerij', 'foto', { camera: false, soort: 'secundair', testNaam: 'foto-kiezen', bijKies: kiesBestand }),
  );

  if (!record) {
    if (hoop.foto && hoop.foto.fotoId) {
      status.textContent = "De foto van deze hoop staat niet meer op dit toestel (bijvoorbeeld na een back-up zonder foto's). Maak of kies een nieuwe foto.";
    }
    return {
      element: el('div', { class: 'foto-scherm foto-start' },
        el('p', {}, 'Maak een foto van de hoop met iets van bekende lengte ernaast. Daarna zet je met je vinger punten op de foto, en rekent de app de breedte en de hoogte uit.'),
        bestandKnoppen(false),
        status,
        uitlegFoto(true),
      ),
      opruimen: () => {},
    };
  }

  // --- foto laden ---
  const url = URL.createObjectURL(new Blob([record.data], { type: record.type }));
  let img;
  try {
    img = await laadAfbeelding(url);
  } catch (e) {
    URL.revokeObjectURL(url);
    status.textContent = e.message;
    return { element: el('div', { class: 'foto-scherm foto-start' }, status, bestandKnoppen(false)), opruimen: () => {} };
  }
  const W = img.naturalWidth;
  const H = img.naturalHeight;

  const foto = hoop.foto;
  foto.punten = foto.punten || {};
  if (!keuzes.some((k) => k.key === foto.basisMaat)) foto.basisMaat = keuzes[0] ? keuzes[0].key : null;
  const geschiedenis = [];

  const stappen = () => STAPPEN.filter((s) => s.groep !== 'boven' || core.fotoBovenSleutel(hoop.vorm, foto.basisMaat));
  const volgende = () => stappen().find((s) => !foto.punten[s.naam]) || null;

  // --- zoomvlak met de foto ---
  const klikS = (schaal) => Math.round(Math.max(0.5, core.KLIK_SCHERMPIXELS / schaal) * 100) / 100;
  const herstel = (snapshot) => {
    foto.punten = JSON.parse(snapshot);
  };

  function lijn(ctx, naarScherm, a, b, kleur, gestreept = false) {
    const p = naarScherm(a);
    const q = naarScherm(b);
    ctx.save();
    ctx.lineCap = 'round';
    if (gestreept) ctx.setLineDash([9, 7]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.strokeStyle = KLEUR.donker;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = kleur;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  function stip(ctx, naarScherm, pt, kleur, label, actief, links = false) {
    const p = naarScherm(pt);
    const r = actief ? 11 : 8;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
    ctx.fillStyle = kleur;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = KLEUR.donker;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.8, 0, 2 * Math.PI);
    ctx.fillStyle = KLEUR.donker;
    ctx.fill();
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = KLEUR.donker;
    ctx.fillStyle = KLEUR.licht;
    // Voetpunten krijgen hun letter links, zodat die niet botst met de referentie ernaast.
    const lx = links ? p.x - r - 3 - ctx.measureText(label).width : p.x + r + 3;
    ctx.strokeText(label, lx, p.y - r);
    ctx.fillText(label, lx, p.y - r);
  }

  const vlak = maakZoomvlak({
    bron: img,
    breedte: W,
    hoogte: H,
    maxSchaal: MAX_SCHAAL,
    testNaam: 'foto-canvas',
    ariaLabel: 'Foto van de hoop. Tik om punten te zetten, sleep om ze te verplaatsen.',
    punten: () => stappen().filter((s) => foto.punten[s.naam]).map((s) => ({ naam: s.naam, ...foto.punten[s.naam] })),
    tekenBovenop: (ctx, { naarScherm, actief }) => {
      const P = foto.punten;
      if (P.refA && P.refB) lijn(ctx, naarScherm, P.refA, P.refB, KLEUR.ref);
      if (P.basisA && P.basisB) lijn(ctx, naarScherm, P.basisA, P.basisB, KLEUR.basis);
      if (P.bovenA && P.bovenB && core.fotoBovenSleutel(hoop.vorm, foto.basisMaat)) lijn(ctx, naarScherm, P.bovenA, P.bovenB, KLEUR.boven);
      if (P.top && P.basisA && P.basisB) {
        const a = P.basisA;
        const dx = P.basisB.x - a.x;
        const dy = P.basisB.y - a.y;
        const l2 = dx * dx + dy * dy;
        const u = l2 ? ((P.top.x - a.x) * dx + (P.top.y - a.y) * dy) / l2 : 0;
        lijn(ctx, naarScherm, P.top, { x: a.x + u * dx, y: a.y + u * dy }, KLEUR.top, true);
      }
      for (const s of stappen()) {
        if (P[s.naam]) stip(ctx, naarScherm, P[s.naam], KLEUR[s.groep], s.label, s.naam === actief, s.groep === 'basis');
      }
    },
    sleepBegin: () => JSON.stringify(foto.punten),
    herstel,
    sleep: (naam, punt, { schaal }) => {
      foto.punten[naam] = { x: rond(punt.x), y: rond(punt.y), s: klikS(schaal) };
      toonUitkomst();
    },
    sleepKlaar: (naam, voor) => {
      geschiedenis.push(voor);
      vastleggen();
    },
    tik: (punt, { schaal }) => plaats(punt, schaal),
    naWijziging: () => toonUitkomst(),
  });
  const { venster } = vlak;
  const teken = vlak.teken;
  const zoom = (f) => vlak.zoom(f);

  function plaats(fp, schaal) {
    const v = volgende();
    if (!v) return;
    if (fp.x < 0 || fp.y < 0 || fp.x > W || fp.y > H) return;
    geschiedenis.push(JSON.stringify(foto.punten));
    foto.punten[v.naam] = { x: rond(fp.x), y: rond(fp.y), s: klikS(schaal) };
    vastleggen();
  }

  function vastleggen() {
    if (geschiedenis.length > 100) geschiedenis.shift();
    toonInstructie();
    toonUitkomst();
    teken();
    hulp.bewaar();
  }

  // --- werkbalk ---
  const werkknop = (tekst, icoonNaam, test, bijKlik) => el('button', {
    type: 'button', class: 'knop knop-secundair werkknop', 'data-test': test, onclick: bijKlik,
  }, icoon(icoonNaam), el('span', {}, tekst));
  const ongedaanKnop = werkknop('Ongedaan', 'ongedaan', 'foto-ongedaan', () => {
    if (geschiedenis.length === 0) return;
    herstel(geschiedenis.pop());
    toonInstructie();
    toonUitkomst();
    teken();
    hulp.bewaar();
  });
  const werkbalk = el('div', { class: 'werkbalk', role: 'toolbar', 'aria-label': 'Foto bewerken' },
    ongedaanKnop,
    werkknop('Uitzoomen', 'min', 'foto-uitzoomen', () => zoom(1 / 1.6)),
    werkknop('Inzoomen', 'plus', 'foto-inzoomen', () => zoom(1.6)),
    werkknop('Passend', 'passend', 'foto-passend', () => vlak.passend()),
    werkknop('Wissen', 'prullenbak', 'foto-wissen', async () => {
      if (Object.keys(foto.punten).length === 0) return;
      const ok = await hulp.bevestig({ titel: 'Alle punten wissen?', tekst: 'Je kunt dit daarna nog ongedaan maken.', knop: 'Wissen', gevaar: true });
      if (!ok) return;
      geschiedenis.push(JSON.stringify(foto.punten));
      foto.punten = {};
      vastleggen();
    }),
  );

  // --- instructie en uitkomst ---
  const instructie = el('p', { class: 'foto-instructie', 'aria-live': 'polite', 'data-test': 'foto-instructie' });
  function toonInstructie() {
    const lijst = stappen();
    const v = volgende();
    const nodig = lijst.filter((s) => s.groep !== 'boven');
    const nodigKlaar = nodig.every((s) => foto.punten[s.naam]);
    if (!v) instructie.textContent = 'Alle punten staan. Sleep een punt om het te verbeteren.';
    else if (nodigKlaar) instructie.textContent = `Alle nodige punten staan. ${v.tekst}`;
    else instructie.textContent = `${lijst.indexOf(v) + 1}. ${v.tekst}`;
    instructie.dataset.stap = v ? v.naam : 'klaar';
    ongedaanKnop.disabled = geschiedenis.length === 0;
  }

  const hoogteKey = core.hoogteSleutel(hoop.vorm);
  const maatNaam = (key) => {
    const m = def.maten.find((x) => x.key === key);
    return m ? `${m.label} (${m.symbool})` : key;
  };
  const fmt = (x) => core.formatGetal(x, 2);
  const uitkomst = el('div', { class: 'foto-uitkomst', 'aria-live': 'polite', 'data-test': 'foto-uitkomst' });
  const gebruikKnop = knop('Gebruik deze maten', { soort: 'primair', attrs: { 'data-test': 'foto-gebruik' } });

  function toonUitkomst() {
    const r = core.fotoMeting({ punten: foto.punten, refLengte: foto.refLengte });
    const bovenKey = core.fotoBovenSleutel(hoop.vorm, foto.basisMaat);
    const rijen = [];
    const rij = (naam, waarde, test) => rijen.push(el('dt', {}, naam), el('dd', { 'data-test': test }, waarde));
    const metMarge = (m) => [el('span', { class: 'heel' }, `${fmt(m.waarde)} m`), ' ', el('span', { class: 'heel' }, `± ${fmt(m.sigma)} m`)];
    if (r.basis && foto.basisMaat) rij(maatNaam(foto.basisMaat), metMarge(r.basis), 'foto-basis-waarde');
    if (r.hoogte && hoogteKey) rij(maatNaam(hoogteKey), metMarge(r.hoogte), 'foto-hoogte-waarde');
    if (r.boven && bovenKey) rij(maatNaam(bovenKey), metMarge(r.boven), 'foto-boven-waarde');
    if (r.schaal) rij('Schaal', `1 m = ${core.formatGetal(1 / r.schaal, 0)} pixels`, 'foto-schaal');
    const delen = [];
    if (rijen.length > 0) delen.push(el('dl', { class: 'gegevens' }, rijen));
    else if (r.fouten.length === 0) delen.push(el('p', { class: 'zacht' }, 'Zet de punten op de foto om de maten te zien.'));
    for (const f of r.fouten) delen.push(el('p', { class: 'waarschuwing' }, f));
    if (rijen.length > 0) delen.push(el('p', { class: 'resultaat-noot' }, 'Schatting. Zoom in om punten preciezer te zetten; dat maakt de marge kleiner.'));
    uitkomst.replaceChildren(...delen);
    gebruikKnop.disabled = !(r.basis || r.hoogte);
    return r;
  }

  gebruikKnop.addEventListener('click', () => {
    const r = core.fotoMeting({ punten: foto.punten, refLengte: foto.refLengte });
    hoop.matenBron = hoop.matenBron || {};
    hoop.maatSigma = hoop.maatSigma || {};
    const zet = (key, m) => {
      if (!key || !m) return;
      hoop.maten[key] = Math.round(m.waarde * 100) / 100;
      hoop.matenBron[key] = 'foto';
      hoop.maatSigma[key] = Math.round(m.sigma * 1000) / 1000;
    };
    zet(foto.basisMaat, r.basis);
    zet(hoogteKey, r.hoogte);
    zet(core.fotoBovenSleutel(hoop.vorm, foto.basisMaat), r.boven);
    hulp.bewaar();
    hulp.terug('Maten uit de foto overgenomen. Controleer ze bij de hoop.');
  });

  // --- invoer ---
  const refVeld = getalVeld({
    label: 'Lengte van de referentie',
    waarde: foto.refLengte,
    eenheid: 'm',
    dataMaat: 'refLengte',
    hulp: 'Bijvoorbeeld 2 voor een baak van 2 meter.',
    controle: (w) => (w <= 0 || w > 1000 ? 'Vul een lengte tussen 0 en 1000 m in.' : null),
    bijWijzig: (getal) => {
      foto.refLengte = getal;
      toonUitkomst();
      hulp.bewaar();
    },
  });
  let basisKeuze = null;
  if (keuzes.length > 1) {
    const id = veldId();
    const sel = el('select', { id, 'data-test': 'foto-basis' }, keuzes.map((k) => el('option', { value: k.key }, k.label)));
    sel.value = foto.basisMaat;
    sel.addEventListener('change', () => {
      foto.basisMaat = sel.value;
      toonInstructie();
      toonUitkomst();
      teken();
      hulp.bewaar();
    });
    basisKeuze = el('label', { class: 'veld', for: id }, el('span', { class: 'veld-label' }, 'De voetlijn op de foto is de'), sel);
  }

  toonInstructie();
  toonUitkomst();

  const element = el('div', { class: 'foto-scherm' },
    instructie,
    venster,
    werkbalk,
    el('div', { class: 'foto-paneel' },
      el('div', { class: 'vlak' }, refVeld, basisKeuze),
      el('div', { class: 'vlak' }, uitkomst, gebruikKnop),
      uitlegFoto(false),
      bestandKnoppen(true),
      status,
    ),
  );

  return {
    element,
    opruimen: () => {
      vlak.opruimen();
      URL.revokeObjectURL(url);
    },
  };
}

/**
 * Kleine versie van de foto met de gezette lijnen, voor het rapport.
 * Geeft { src (data-URL, JPEG), breedte, hoogte } of null.
 */
export async function fotoVoorRapport(hoop, maxBreedte = 720) {
  if (!hoop || !hoop.foto || !hoop.foto.fotoId) return null;
  const record = await db.haal('fotos', hoop.foto.fotoId);
  if (!record) return null;
  const url = URL.createObjectURL(new Blob([record.data], { type: record.type }));
  try {
    const img = await laadAfbeelding(url);
    const f = Math.min(1, maxBreedte / img.naturalWidth);
    const breedte = Math.max(1, Math.round(img.naturalWidth * f));
    const hoogte = Math.max(1, Math.round(img.naturalHeight * f));
    const canvas = document.createElement('canvas');
    canvas.width = breedte;
    canvas.height = hoogte;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, breedte, hoogte);
    const P = hoop.foto.punten || {};
    const lijn = (a, b, kleur, gestreept = false) => {
      if (!a || !b) return;
      ctx.save();
      ctx.lineCap = 'round';
      if (gestreept) ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(a.x * f, a.y * f);
      ctx.lineTo(b.x * f, b.y * f);
      ctx.strokeStyle = KLEUR.donker;
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = kleur;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    };
    lijn(P.refA, P.refB, KLEUR.ref);
    lijn(P.basisA, P.basisB, KLEUR.basis);
    if (core.fotoBovenSleutel(hoop.vorm, hoop.foto.basisMaat)) lijn(P.bovenA, P.bovenB, KLEUR.boven);
    if (P.top && P.basisA && P.basisB) {
      const a = P.basisA;
      const dx = P.basisB.x - a.x;
      const dy = P.basisB.y - a.y;
      const l2 = dx * dx + dy * dy;
      const u = l2 ? ((P.top.x - a.x) * dx + (P.top.y - a.y) * dy) / l2 : 0;
      lijn(P.top, { x: a.x + u * dx, y: a.y + u * dy }, KLEUR.top, true);
    }
    return { src: canvas.toDataURL('image/jpeg', 0.8), breedte, hoogte };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function rond(x) {
  return Math.round(x * 10) / 10;
}
