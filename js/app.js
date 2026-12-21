// Hoopmeter – schermen en bediening.

import * as core from './core.js';
import * as db from './db.js';
import { el, icoon, leesTekst } from './dom.js';
import { maakSchets, maakPictogram } from './schets.js';
import * as rapport from './rapport.js';
import { getalVeld, knop, tekstVeld, veldId } from './velden.js';
import { bouwFotoScherm, fotoVoorRapport } from './foto.js';
import { bouwKantelScherm } from './kantel.js';
import { bouwScanScherm, kaartVoorRapport } from './scan.js';

const APP_VERSIE = '3.1.0';

const $ = (id) => document.getElementById(id);
const inhoud = $('inhoud');

const staat = {
  instellingen: { ...core.STANDAARD_INSTELLINGEN },
  materialen: [],
  opslag: { blijvend: true },
  installPrompt: null,
  route: null,
  vorigeHash: null,
  renderNr: 0,
  opslaan: null, // { store, object, status }
  opslaanTimer: null,
  toastTimer: null,
  updateGevraagd: false,
  persistGevraagd: false,
  opruimen: null, // camera, sensor en dergelijke van het huidige scherm stoppen
};

// ---------------------------------------------------------------------------
// Algemeen
// ---------------------------------------------------------------------------

function nu() {
  return new Date().toISOString();
}

/** Diepe kopie van gewone gegevens (ook in browsers zonder structuredClone). */
function kloon(x) {
  return typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x));
}

function tijd(datum = new Date()) {
  return `${String(datum.getHours()).padStart(2, '0')}:${String(datum.getMinutes()).padStart(2, '0')}`;
}

function vandaag() {
  return core.datumIso(new Date());
}

function grootte(bytes) {
  if (!Number.isFinite(bytes)) return 'onbekend';
  if (bytes < 1024 * 1024) return `${core.formatGetal(bytes / 1024, 0)} kB`;
  return `${core.formatGetal(bytes / (1024 * 1024), 1)} MB`;
}

function isIos() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isGeinstalleerd() {
  return navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
}

async function laadBasis() {
  const [inst, materialen] = await Promise.all([db.instellingen(), db.alle('materialen')]);
  staat.instellingen = inst;
  staat.materialen = materialen.sort((a, b) => (a.volgorde ?? 0) - (b.volgorde ?? 0));
}

async function vraagBlijvendeOpslagEenmaal() {
  if (staat.persistGevraagd) return;
  staat.persistGevraagd = true;
  await db.vraagBlijvendeOpslag();
}

// ---------------------------------------------------------------------------
// Meldingen en dialogen
// ---------------------------------------------------------------------------

function meld(tekst, { actie, bijActie, duur = 3500, blijf = false } = {}) {
  const toast = $('toast');
  clearTimeout(staat.toastTimer);
  toast.replaceChildren(el('span', {}, tekst));
  if (actie) {
    toast.append(el('button', {
      class: 'knop',
      type: 'button',
      onclick: () => {
        toast.hidden = true;
        bijActie?.();
      },
    }, actie));
  }
  toast.hidden = false;
  if (!blijf) staat.toastTimer = setTimeout(() => { toast.hidden = true; }, duur);
}

/**
 * Dialoog voor bevestigen of één tekstveld.
 * Geeft { ok: boolean, waarde: string|null }.
 */
function dialoog({ titel, tekst = '', knop = 'OK', gevaar = false, veld = null }) {
  const dlg = $('dialoog');
  if (!dlg || typeof dlg.showModal !== 'function') {
    if (veld) {
      const w = window.prompt(`${titel}\n${veld.label}`, veld.waarde || '');
      return Promise.resolve({ ok: w !== null && w.trim() !== '', waarde: w === null ? null : w.trim() });
    }
    return Promise.resolve({ ok: window.confirm(`${titel}\n\n${tekst}`), waarde: null });
  }
  if (dlg.open) return Promise.resolve({ ok: false, waarde: null }); // al open (bijv. dubbele tik)
  $('dialoog-titel').textContent = titel;
  $('dialoog-tekst').textContent = tekst;
  const ok = $('dialoog-ok');
  ok.textContent = knop;
  ok.className = gevaar ? 'knop knop-gevaar-vol' : 'knop knop-primair';
  const veldDoos = $('dialoog-veld');
  veldDoos.replaceChildren();
  let invoer = null;
  let fout = null;
  if (veld) {
    invoer = el('input', { type: 'text', id: 'dialoog-invoer', value: veld.waarde || '', autocomplete: 'off', maxlength: '200', enterkeyhint: 'done' });
    fout = el('div', { class: 'veld-fout', hidden: true }, 'Vul een naam in.');
    veldDoos.append(el('label', { class: 'veld', for: 'dialoog-invoer' }, el('span', { class: 'veld-label' }, veld.label), invoer, fout));
  }
  return new Promise((klaar) => {
    const vorm = $('dialoog-vorm');
    const annuleer = $('dialoog-annuleer');
    const opruimen = () => {
      vorm.removeEventListener('submit', bijVerzenden);
      annuleer.removeEventListener('click', bijAnnuleren);
      dlg.removeEventListener('close', bijSluiten);
    };
    const bijVerzenden = (e) => {
      e.preventDefault();
      if (invoer && invoer.value.trim() === '') {
        fout.hidden = false;
        invoer.setAttribute('aria-invalid', 'true');
        invoer.focus();
        return;
      }
      dlg.close('ok');
    };
    const bijAnnuleren = () => dlg.close('annuleer');
    const bijSluiten = () => {
      opruimen();
      klaar({ ok: dlg.returnValue === 'ok', waarde: invoer ? invoer.value.trim() : null });
    };
    vorm.addEventListener('submit', bijVerzenden);
    annuleer.addEventListener('click', bijAnnuleren);
    dlg.addEventListener('close', bijSluiten);
    dlg.returnValue = '';
    dlg.showModal();
    if (invoer) {
      invoer.focus();
      invoer.select();
    } else {
      annuleer.focus();
    }
  });
}

async function bevestig(opties) {
  return (await dialoog(opties)).ok;
}

// ---------------------------------------------------------------------------
// Automatisch opslaan
// ---------------------------------------------------------------------------

function planOpslaan(store, object, status) {
  if (staat.opslaan && staat.opslaan.object !== object) bewaarNu();
  staat.opslaan = { store, object, status };
  clearTimeout(staat.opslaanTimer);
  staat.opslaanTimer = setTimeout(bewaarNu, 450);
  if (status) status.textContent = 'Wijzigingen worden opgeslagen…';
}

async function bewaarNu() {
  clearTimeout(staat.opslaanTimer);
  const taak = staat.opslaan;
  if (!taak) return;
  staat.opslaan = null;
  taak.object.gewijzigd = nu();
  try {
    await db.bewaar(taak.store, taak.object);
    if (taak.status && taak.status.isConnected) taak.status.textContent = `Opgeslagen om ${tijd()}`;
  } catch (e) {
    meld(`Opslaan is mislukt: ${e.message}`, { duur: 8000 });
  }
}

// ---------------------------------------------------------------------------
// Navigatie
// ---------------------------------------------------------------------------

function leesRoute() {
  const delen = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((d) => {
    try {
      return decodeURIComponent(d);
    } catch {
      return '';
    }
  });
  const [soort, a, b] = delen;
  if (soort === 'project' && a) return { scherm: 'project', id: a };
  if (soort === 'hoop' && a && b === 'foto') return { scherm: 'foto', id: a };
  if (soort === 'hoop' && a && b === 'kantel') return { scherm: 'kantel', id: a };
  if (soort === 'hoop' && a && b === 'scan') return { scherm: 'scan', id: a };
  if (soort === 'hoop' && a) return { scherm: 'hoop', id: a };
  if (soort === 'materialen') return { scherm: 'materialen' };
  if (soort === 'meer') return { scherm: 'meer' };
  if (soort === 'rapport' && (a === 'project' || a === 'hoop') && b) return { scherm: 'rapport', soort: a, id: b };
  return { scherm: 'projecten' };
}

const pad = {
  projecten: () => '#/',
  project: (id) => `#/project/${encodeURIComponent(id)}`,
  hoop: (id) => `#/hoop/${encodeURIComponent(id)}`,
  foto: (id) => `#/hoop/${encodeURIComponent(id)}/foto`,
  kantel: (id) => `#/hoop/${encodeURIComponent(id)}/kantel`,
  scan: (id) => `#/hoop/${encodeURIComponent(id)}/scan`,
  rapport: (soort, id) => `#/rapport/${soort}/${encodeURIComponent(id)}`,
};

function ga(hash, { vervang = false } = {}) {
  if (vervang) location.replace(hash);
  else location.hash = hash;
}

function zetBalk(titel, terugNaar = null) {
  $('titel').textContent = titel;
  document.title = titel === 'Hoopmeter' ? 'Hoopmeter' : `${titel} – Hoopmeter`;
  const terug = $('terug');
  terug.hidden = !terugNaar;
  terug.dataset.doel = terugNaar || '';
}

function zetTab(scherm) {
  const tab = { materialen: 'materialen', meer: 'meer' }[scherm] || 'projecten';
  for (const a of document.querySelectorAll('.tab')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

const SCHERMEN = {
  projecten: schermProjecten,
  project: schermProject,
  hoop: schermHoop,
  foto: schermFoto,
  kantel: schermKantel,
  scan: schermScan,
  materialen: schermMaterialen,
  meer: schermMeer,
  rapport: schermRapport,
};

async function toon({ zelfdeScherm = false } = {}) {
  if (staat.opruimen) {
    const opruimen = staat.opruimen;
    staat.opruimen = null;
    try {
      opruimen();
    } catch (e) {
      console.warn(e);
    }
  }
  await bewaarNu();
  const route = leesRoute();
  const nr = ++staat.renderNr;
  let deel;
  try {
    deel = await SCHERMEN[route.scherm](route);
  } catch (e) {
    console.error(e);
    deel = el('div', { class: 'vlak' }, el('strong', {}, 'Dit scherm kon niet worden geladen.'), el('p', {}, e.message));
  }
  if (nr !== staat.renderNr) {
    // inmiddels een ander scherm gekozen
    deel?.opruimen?.();
    return;
  }
  if (!deel) return; // scherm heeft zelf doorgestuurd
  staat.opruimen = deel.opruimen || null;
  staat.route = route;
  zetTab(route.scherm);
  inhoud.replaceChildren(deel);
  inhoud.dataset.scherm = route.scherm;
  if (!zelfdeScherm) {
    window.scrollTo(0, 0);
    inhoud.focus({ preventScroll: true });
  }
}

function terugKlik() {
  const doel = $('terug').dataset.doel || pad.projecten();
  if (staat.vorigeHash === doel || (staat.vorigeHash === '#/' && doel === '#/')) history.back();
  else ga(doel);
}

// ---------------------------------------------------------------------------
// Velden
// ---------------------------------------------------------------------------

// (tekstVeld, getalVeld en knop staan in velden.js)

// ---------------------------------------------------------------------------
// Scherm: projecten
// ---------------------------------------------------------------------------

function verzamelPerProject(hopen) {
  const map = new Map();
  for (const h of hopen) {
    if (!map.has(h.projectId)) map.set(h.projectId, []);
    map.get(h.projectId).push(h);
  }
  return map;
}

function volumeWaarde(totaal) {
  if (totaal.geteld === 0) return el('span', { class: 'rij-waarde zacht' }, '–');
  return el('span', { class: 'rij-waarde' },
    `${core.formatGetal(totaal.volume, 1)} m³`,
    totaal.ton > 0 ? el('small', {}, `${core.formatGetal(totaal.ton, 1)} ton`) : null,
  );
}

async function schermProjecten() {
  zetBalk('Hoopmeter');
  const [projecten, hopen] = await Promise.all([db.alle('projecten'), db.alle('hopen')]);
  const perProject = verzamelPerProject(hopen);
  projecten.sort((a, b) => String(b.aangemaakt).localeCompare(String(a.aangemaakt)));

  const nieuw = knop('Nieuw project', { soort: 'primair', icoonNaam: 'plus', bijKlik: nieuwProject, attrs: { 'data-actie': 'nieuw-project' } });

  if (projecten.length === 0) {
    return el('div', {},
      el('h2', { class: 'kop' }, 'Projecten'),
      el('div', { class: 'vlak leeg' },
        el('strong', {}, 'Nog geen projecten'),
        el('p', {}, 'Maak een project aan voor een werk of een depot. Daarin zet je de hopen die je meet.'),
      ),
      nieuw,
    );
  }

  return el('div', {},
    el('h2', { class: 'kop' }, 'Projecten'),
    el('ul', { class: 'lijst' }, projecten.map((p) => {
      const lijst = perProject.get(p.id) || [];
      const totaal = core.totaalHopen(lijst.map((h) => core.berekenHoop(h, staat.instellingen)));
      const sub = [`${lijst.length} ${lijst.length === 1 ? 'hoop' : 'hopen'}`, p.locatie].filter(Boolean).join(', ');
      return el('li', {}, el('a', { class: 'rij', href: pad.project(p.id) },
        el('span', {}, el('span', { class: 'rij-naam' }, p.naam), el('span', { class: 'rij-sub' }, sub)),
        volumeWaarde(totaal),
        icoon('pijl', 'pijl'),
      ));
    })),
    nieuw,
  );
}

async function nieuwProject() {
  const { ok, waarde } = await dialoog({
    titel: 'Nieuw project',
    veld: { label: 'Naam van het project', waarde: '' },
    knop: 'Aanmaken',
  });
  if (!ok) return;
  const project = { id: db.maakId(), naam: waarde.slice(0, 200), locatie: '', notities: '', aangemaakt: nu(), gewijzigd: nu() };
  await db.bewaar('projecten', project);
  vraagBlijvendeOpslagEenmaal();
  ga(pad.project(project.id));
}

// ---------------------------------------------------------------------------
// Scherm: project
// ---------------------------------------------------------------------------

async function schermProject({ id }) {
  const project = await db.haal('projecten', id);
  if (!project) {
    ga(pad.projecten(), { vervang: true });
    return null;
  }
  const hopen = (await db.hopenVanProject(id)).sort((a, b) => (a.volgorde ?? 0) - (b.volgorde ?? 0));
  zetBalk(project.naam, pad.projecten());

  const resultaten = hopen.map((h) => core.berekenHoop(h, staat.instellingen));
  const totaal = core.totaalHopen(resultaten);
  const status = el('p', { class: 'opgeslagen', 'aria-live': 'polite' });

  const totaalBlok = el('div', { class: 'totaal', 'data-test': 'totaal' },
    el('span', { class: 'totaal-label' }, 'Totaal (schatting)'),
    el('span', { class: 'totaal-getal' }, totaal.geteld ? `${core.formatGetal(totaal.volume, 1)} m³` : '–'),
    totaal.geteld
      ? el('span', { class: 'totaal-sub' },
        `${core.formatMarge(totaal.sigma)}. `,
        totaal.ton > 0 ? `Gewicht ${core.formatGetal(totaal.ton, 1)} ton ${core.formatMarge(totaal.sigmaTon, 'ton')}.` : '',
        totaal.zonderTon ? ` ${totaal.zonderTon} ${totaal.zonderTon === 1 ? 'hoop heeft' : 'hopen hebben'} geen dichtheid.` : '',
        totaal.geteld < hopen.length ? ` ${hopen.length - totaal.geteld} met onvolledige maten telt niet mee.` : '')
      : el('span', { class: 'totaal-sub' }, 'Voeg een hoop toe en vul de maten in.'),
  );

  const lijst = hopen.length
    ? el('ul', { class: 'lijst', 'data-test': 'hopen' }, hopen.map((h, i) => {
      const r = resultaten[i];
      const sub = [h.materiaalNaam || 'geen materiaal', core.VORMEN[h.vorm]?.naam.toLowerCase()].filter(Boolean).join(', ');
      return el('li', {}, el('a', { class: 'rij', href: pad.hoop(h.id) },
        el('span', {}, el('span', { class: 'rij-naam' }, h.naam), el('span', { class: 'rij-sub' }, sub)),
        r.volume === null
          ? el('span', { class: 'rij-waarde zacht' }, el('small', {}, 'maten', el('br'), 'onvolledig'))
          : el('span', { class: 'rij-waarde' }, `${core.formatGetal(r.volume, 1)} m³`, r.ton !== null ? el('small', {}, `${core.formatGetal(r.ton, 1)} ton`) : null),
        icoon('pijl', 'pijl'),
      ));
    }))
    : el('div', { class: 'vlak leeg' }, el('strong', {}, 'Nog geen hopen'), el('p', {}, 'Voeg de eerste hoop toe en vul de vorm en maten in.'));

  const gegevens = el('div', { class: 'vlak' },
    tekstVeld({
      label: 'Naam',
      waarde: project.naam,
      bijWijzig: (w) => {
        project.naam = w.trim() || 'Project zonder naam';
        zetBalk(project.naam, pad.projecten());
        planOpslaan('projecten', project, status);
      },
    }),
    tekstVeld({ label: 'Locatie', waarde: project.locatie, bijWijzig: (w) => { project.locatie = w; planOpslaan('projecten', project, status); } }),
    tekstVeld({ label: 'Notities', waarde: project.notities, meerRegels: true, max: 5000, bijWijzig: (w) => { project.notities = w; planOpslaan('projecten', project, status); } }),
  );

  return el('div', {},
    totaalBlok,
    el('h2', { class: 'kop' }, 'Hopen'),
    lijst,
    el('div', { class: 'knoppen' },
      knop('Hoop toevoegen', { soort: 'primair', icoonNaam: 'plus', bijKlik: () => nieuweHoop(project, hopen), attrs: { 'data-actie': 'nieuwe-hoop' } }),
    ),
    el('h2', { class: 'kop' }, 'Rapport'),
    el('div', { class: 'knoppen' },
      el('a', { class: 'knop knop-secundair knop-breed', href: pad.rapport('project', project.id), 'data-actie': 'rapport-project' }, icoon('rapport'), 'Rapport, PDF en CSV'),
    ),
    el('h2', { class: 'kop' }, 'Projectgegevens'),
    gegevens,
    status,
    el('h2', { class: 'kop' }, 'Project beheren'),
    el('div', { class: 'knoppen knoppen-2' },
      knop('Project dupliceren', { icoonNaam: 'kopie', bijKlik: () => dupliceerProject(project, hopen) }),
      knop('Project verwijderen', { soort: 'gevaar', icoonNaam: 'prullenbak', bijKlik: () => verwijderProject(project, hopen.length) }),
    ),
  );
}

async function nieuweHoop(project, hopen) {
  const laatste = [...hopen].sort((a, b) => String(b.gewijzigd).localeCompare(String(a.gewijzigd)))[0];
  const hoop = {
    id: db.maakId(),
    projectId: project.id,
    naam: core.volgendeNaam('Hoop', hopen.map((h) => h.naam)),
    materiaalId: laatste?.materiaalId ?? null,
    materiaalNaam: laatste?.materiaalNaam ?? '',
    dichtheid: laatste?.dichtheid ?? null,
    datum: vandaag(),
    locatie: '',
    gps: null,
    notities: '',
    vorm: laatste?.vorm ?? 'kegel',
    maten: {},
    matenBron: {},
    maatSigma: {},
    foto: null,
    kantel: null,
    meetOnzekerheid: staat.instellingen.meetOnzekerheid,
    vormAfwijking: staat.instellingen.vormAfwijking,
    volgorde: hopen.reduce((m, h) => Math.max(m, h.volgorde ?? 0), 0) + 1,
    aangemaakt: nu(),
    gewijzigd: nu(),
  };
  await db.bewaar('hopen', hoop);
  vraagBlijvendeOpslagEenmaal();
  ga(pad.hoop(hoop.id));
}

async function dupliceerProject(project, hopen) {
  const alle = await db.alle('projecten');
  const kopie = {
    ...project,
    id: db.maakId(),
    naam: core.kopieNaam(project.naam, alle.map((p) => p.naam)),
    aangemaakt: nu(),
    gewijzigd: nu(),
  };
  const kopieHopen = hopen.map((h) => ({
    ...kloon(h),
    id: db.maakId(),
    projectId: kopie.id,
    aangemaakt: nu(),
    gewijzigd: nu(),
  }));
  const fotos = [];
  for (const h of kopieHopen) fotos.push(...(await kopieerAfbeeldingen(h)));
  await db.bewaarProjectMetHopen(kopie, kopieHopen, fotos);
  meld(`Project gedupliceerd als "${kopie.naam}".`);
  ga(pad.project(kopie.id));
}

async function verwijderProject(project, aantal) {
  const ok = await bevestig({
    titel: 'Project verwijderen?',
    tekst: `"${project.naam}" en ${aantal === 1 ? 'de hoop' : `de ${aantal} hopen`} erin worden van dit toestel verwijderd. Dit kun je niet ongedaan maken, behalve met een back-up.`,
    knop: 'Verwijderen',
    gevaar: true,
  });
  if (!ok) return;
  staat.opslaan = null;
  await db.verwijderProject(project.id);
  meld('Project verwijderd.');
  ga(pad.projecten(), { vervang: true });
}

// ---------------------------------------------------------------------------
// Scherm: hoop
// ---------------------------------------------------------------------------

async function schermHoop({ id }) {
  const hoop = await db.haal('hopen', id);
  if (!hoop) {
    ga(pad.projecten(), { vervang: true });
    return null;
  }
  const project = await db.haal('projecten', hoop.projectId);
  hoop.maten = hoop.maten || {};
  hoop.matenBron = hoop.matenBron || {};
  hoop.maatSigma = hoop.maatSigma || {};
  zetBalk(hoop.naam, pad.project(hoop.projectId));

  const status = el('p', { class: 'opgeslagen', 'aria-live': 'polite' });
  const opslaan = () => planOpslaan('hopen', hoop, status);

  // --- schets, resultaat, maten ---
  const schetsDoos = el('div', { class: 'schets-vlak' });
  const resultaatDoos = el('section', { class: 'resultaat', 'aria-live': 'polite', 'aria-label': 'Resultaat', 'data-test': 'resultaat' });
  const matenDoos = el('div', { class: 'maten' });
  const vormUitleg = el('p', { class: 'uitleg' });
  let matenVelden = {};

  const ververs = () => {
    schetsDoos.replaceChildren(maakSchets(hoop.vorm, hoop.maten));
    vulResultaat(resultaatDoos, hoop);
    const controle = core.controleerMaten(hoop.vorm, hoop.maten);
    for (const [key, veld] of Object.entries(matenVelden)) {
      const invoer = veld.querySelector('input');
      const tekst = invoer.value.trim();
      if (tekst !== '' && core.leesGetal(tekst) === null) continue; // eigen melding blijft staan
      veld.zetFout(controle.fouten[key] || null);
    }
  };

  const bouwMaten = () => {
    const def = core.VORMEN[hoop.vorm];
    vormUitleg.textContent = `${def.uitleg} Vul de maten in meters in; een komma of punt mag allebei.`;
    matenVelden = {};
    matenDoos.replaceChildren(...def.maten.map((m) => {
      const bronLabel = el('div', { class: 'veld-bron', 'data-test': `bron-${m.key}` });
      const toonBron = () => {
        const bron = hoop.matenBron[m.key];
        const gemeten = bron === 'foto' || bron === 'kantel';
        bronLabel.hidden = !gemeten;
        bronLabel.dataset.bron = gemeten ? bron : '';
        if (gemeten) {
          const tekst = core.bronTekst(bron, hoop.maatSigma[m.key]);
          bronLabel.textContent = tekst.charAt(0).toUpperCase() + tekst.slice(1);
        }
      };
      const veld = getalVeld({
        label: m.label,
        symbool: m.symbool,
        waarde: hoop.maten[m.key] ?? null,
        eenheid: 'm',
        dataMaat: m.key,
        bijWijzig: (getal) => {
          hoop.maten[m.key] = getal;
          // Zelf aangepast: dan geldt weer de gewone meetonzekerheid.
          if (hoop.matenBron[m.key]) {
            delete hoop.matenBron[m.key];
            delete hoop.maatSigma[m.key];
            toonBron();
          }
          ververs();
          opslaan();
        },
      });
      veld.append(bronLabel);
      toonBron();
      matenVelden[m.key] = veld;
      return veld;
    }));
  };

  // --- vormkeuze ---
  const vormen = el('fieldset', { class: 'vormen' },
    el('legend', { class: 'zacht', hidden: true }, 'Vorm van de hoop'),
    core.VORM_SLEUTELS.map((sleutel) => {
      const radio = el('input', { type: 'radio', name: 'vorm', value: sleutel, checked: hoop.vorm === sleutel });
      const tegel = el('label', { class: `tegel${hoop.vorm === sleutel ? ' gekozen' : ''}`, 'data-vorm': sleutel },
        radio, maakPictogram(sleutel), el('span', {}, core.VORMEN[sleutel].naam));
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        hoop.maten = core.zetMatenOm(hoop.vorm, sleutel, hoop.maten);
        hoop.matenBron = core.zetMatenOm(hoop.vorm, sleutel, hoop.matenBron, (w) => w === 'foto' || w === 'kantel');
        hoop.maatSigma = core.zetMatenOm(hoop.vorm, sleutel, hoop.maatSigma);
        hoop.vorm = sleutel;
        for (const t of vormen.querySelectorAll('.tegel')) t.classList.toggle('gekozen', t.dataset.vorm === sleutel);
        bouwMaten();
        ververs();
        opslaan();
      });
      return tegel;
    }),
  );

  bouwMaten();
  ververs();

  // --- volume uit: vorm en maten, of een scan ---
  const scanDoos = el('div', { class: 'scan-samenvatting', 'data-test': 'scan-samenvatting' });
  const s = hoop.scan;
  if (s && s.uitkomst) {
    const kaart = await kaartVoorRapport({ ...hoop, volumeBron: 'scan' });
    scanDoos.append(
      el('p', { class: 'scan-bestand' }, s.bestand || 'scan'),
      el('dl', { class: 'gegevens' },
        Number.isFinite(s.punten) ? [el('dt', {}, 'Punten'), el('dd', {}, s.punten.toLocaleString('nl-NL'))] : null,
        s.datum ? [el('dt', {}, 'Ingelezen'), el('dd', {}, core.formatDatum(s.datum))] : null,
        Number.isFinite(s.cel) ? [el('dt', {}, 'Celgrootte'), el('dd', {}, `${core.formatGetal(s.cel, s.cel < 0.01 ? 3 : 2)} m`)] : null,
      ),
      kaart ? el('img', { class: 'scan-kaart-klein', src: kaart.src, width: String(kaart.breedte), height: String(kaart.hoogte), alt: 'Hoogtekaart van de scan met de omtrek' }) : null,
      el('a', { class: 'knop knop-secundair knop-breed', href: pad.scan(hoop.id), 'data-actie': 'scan-importeren' }, icoon('upload'), 'Opnieuw importeren'),
    );
  } else {
    scanDoos.append(
      el('p', { class: 'uitleg' }, 'Nog geen scan. Scan de hoop met een LiDAR-scan-app, exporteer als LAS, PLY of XYZ naar Bestanden en importeer het bestand hier.'),
      el('a', { class: 'knop knop-primair knop-breed', href: pad.scan(hoop.id), 'data-actie': 'scan-importeren' }, icoon('upload'), 'Scan importeren'),
    );
  }
  const gebiedVorm = el('div', { class: 'gebied-vorm' }, el('h2', { class: 'kop' }, 'Vorm'), vormen);
  const gebiedSchets = el('div', { class: 'gebied-schets' }, schetsDoos);
  const gebiedMaten = el('div', { class: 'gebied-maten' }, el('h2', { class: 'kop' }, 'Maten'), vormUitleg, matenDoos,
    el('div', { class: 'knoppen knoppen-2 meet-knoppen' },
      el('a', { class: 'knop knop-secundair knop-breed', href: pad.foto(hoop.id), 'data-actie': 'meten-foto' }, icoon('camera'), 'Meten met foto'),
      el('a', { class: 'knop knop-secundair knop-breed', href: pad.kantel(hoop.id), 'data-actie': 'meten-kantel' }, icoon('hoek'), 'Hoogte meten met kantelsensor'),
    ));
  const gebiedScan = el('div', { class: 'gebied-scan' }, el('h2', { class: 'kop' }, 'Scan'), scanDoos);
  const hoopRaster = el('div', { class: 'hoop-raster' },
    gebiedVorm, gebiedSchets, gebiedMaten, gebiedScan,
    el('div', { class: 'gebied-resultaat' }, resultaatDoos, status),
  );
  const bronKnoppen = [['vorm', 'Vorm en maten'], ['scan', 'Scan']].map(([waarde, tekst]) => el('button', {
    type: 'button',
    class: 'segment',
    'data-test': `volume-uit-${waarde}`,
    'aria-pressed': 'false',
    onclick: () => {
      if ((hoop.volumeBron === 'scan' ? 'scan' : 'vorm') === waarde) return;
      hoop.volumeBron = waarde;
      toonBronKeuze();
      ververs();
      opslaan();
    },
  }, tekst));
  const bronKeuze = el('div', { class: 'veld volume-uit' },
    el('span', { class: 'veld-label', id: 'volume-uit-label' }, 'Volume uit'),
    el('div', { class: 'segmenten', role: 'group', 'aria-labelledby': 'volume-uit-label' }, bronKnoppen),
  );
  let marge = null; // marge-instellingen gelden alleen voor vorm en maten
  const toonBronKeuze = () => {
    const scan = hoop.volumeBron === 'scan';
    bronKnoppen.forEach((k, i) => k.setAttribute('aria-pressed', String((i === 1) === scan)));
    gebiedVorm.hidden = scan;
    gebiedSchets.hidden = scan;
    gebiedMaten.hidden = scan;
    gebiedScan.hidden = !scan;
    hoopRaster.classList.toggle('met-scan', scan);
    if (marge) marge.hidden = scan;
  };

  // --- materiaal en dichtheid ---
  const materiaalId = veldId();
  const keuze = el('select', { id: materiaalId, 'data-test': 'materiaal' },
    el('option', { value: '' }, 'Kies een materiaal'),
    staat.materialen.map((m) => el('option', { value: m.id }, `${m.naam} (${core.formatGetal(m.dichtheid, 2)} t/m³)`)),
  );
  if (hoop.materiaalId && !staat.materialen.some((m) => m.id === hoop.materiaalId)) {
    keuze.append(el('option', { value: hoop.materiaalId }, `${hoop.materiaalNaam || 'Onbekend'} (niet meer in de tabel)`));
  }
  keuze.value = hoop.materiaalId || '';
  const dichtheidHulp = el('div', { class: 'veld-hulp' });
  const toonDichtheidHulp = () => {
    const m = staat.materialen.find((x) => x.id === hoop.materiaalId);
    const afwijkend = m && hoop.dichtheid !== null && Math.abs(m.dichtheid - hoop.dichtheid) > 1e-9;
    dichtheidHulp.textContent = afwijkend
      ? `Aangepast voor deze hoop. In de tabel staat ${core.formatGetal(m.dichtheid, 2)} t/m³.`
      : 'Indicatief. Controleer met een weegbon of bij de leverancier.';
  };
  const dichtheidVeld = getalVeld({
    label: 'Dichtheid',
    waarde: hoop.dichtheid,
    eenheid: 't/m³',
    dataMaat: 'dichtheid',
    controle: (w) => (w <= 0 || w > 25 ? 'Vul een dichtheid tussen 0 en 25 t/m³ in.' : null),
    bijWijzig: (getal) => {
      hoop.dichtheid = getal;
      toonDichtheidHulp();
      ververs();
      opslaan();
    },
  });
  dichtheidVeld.querySelector('.veld-hulp')?.remove();
  dichtheidVeld.append(dichtheidHulp);
  toonDichtheidHulp();
  keuze.addEventListener('change', () => {
    const m = staat.materialen.find((x) => x.id === keuze.value);
    hoop.materiaalId = m ? m.id : null;
    hoop.materiaalNaam = m ? m.naam : '';
    if (m) {
      hoop.dichtheid = m.dichtheid;
      const invoer = dichtheidVeld.querySelector('input');
      invoer.value = core.formatInvoer(m.dichtheid);
      dichtheidVeld.zetFout(null);
    }
    toonDichtheidHulp();
    ververs();
    opslaan();
  });

  // --- gegevens ---
  const gpsTekst = el('div', { class: 'veld-hulp', 'data-test': 'gps' });
  const gpsKnop = knop('GPS-positie toevoegen', { icoonNaam: 'gps' });
  const gpsWis = knop('Positie wissen', { soort: 'gevaar' });
  const toonGps = () => {
    if (hoop.gps) {
      const n = (x) => x.toLocaleString('nl-NL', { minimumFractionDigits: 5, maximumFractionDigits: 5 });
      const nauw = Number.isFinite(hoop.gps.nauwkeurigheid) ? `, nauwkeurig tot ongeveer ${Math.round(hoop.gps.nauwkeurigheid)} m` : '';
      gpsTekst.textContent = `Positie: ${n(hoop.gps.lat)}, ${n(hoop.gps.lon)}${nauw}.`;
      gpsKnop.lastChild.textContent = 'Positie opnieuw bepalen';
      gpsWis.hidden = false;
    } else {
      gpsTekst.textContent = 'Nog geen GPS-positie. De positie blijft op dit toestel.';
      gpsKnop.lastChild.textContent = 'GPS-positie toevoegen';
      gpsWis.hidden = true;
    }
  };
  const heeftGps = 'geolocation' in navigator && window.isSecureContext;
  gpsKnop.addEventListener('click', () => {
    gpsKnop.disabled = true;
    gpsTekst.textContent = 'Positie wordt bepaald…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        gpsKnop.disabled = false;
        hoop.gps = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          nauwkeurigheid: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          tijd: nu(),
        };
        toonGps();
        opslaan();
      },
      (fout) => {
        gpsKnop.disabled = false;
        const teksten = {
          1: 'Geen toestemming voor je locatie. Sta locatie toe voor deze app in de instellingen van je toestel of browser.',
          2: 'De positie kon niet worden bepaald. Probeer het buiten nog eens.',
          3: 'Het bepalen van de positie duurde te lang. Probeer het nog eens.',
        };
        gpsTekst.textContent = teksten[fout.code] || 'De positie kon niet worden bepaald.';
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 },
    );
  });
  gpsWis.addEventListener('click', () => {
    hoop.gps = null;
    toonGps();
    opslaan();
  });
  toonGps();

  const datumId = veldId();
  const datum = el('input', { id: datumId, type: 'date', value: hoop.datum || '' });
  datum.addEventListener('change', () => {
    hoop.datum = /^\d{4}-\d{2}-\d{2}$/.test(datum.value) ? datum.value : '';
    opslaan();
  });

  // --- marge-instellingen ---
  marge = el('details', { class: 'uitklap' },
    el('summary', {}, 'Marge-instellingen'),
    el('div', { class: 'uitklap-inhoud' },
      el('p', { class: 'uitleg' }, 'Hoe nauwkeurig heb je gemeten? Dit bepaalt de marge van deze hoop.'),
      getalVeld({
        label: 'Meetonzekerheid per maat',
        waarde: hoop.meetOnzekerheid,
        eenheid: 'm',
        dataMaat: 'meetOnzekerheid',
        hulp: 'Standaard ± 0,10 m.',
        controle: (w) => (w < 0 || w > 10 ? 'Vul een waarde tussen 0 en 10 m in.' : null),
        bijWijzig: (getal) => {
          if (getal === null) return;
          hoop.meetOnzekerheid = getal;
          ververs();
          opslaan();
        },
      }),
      getalVeld({
        label: 'Vormafwijking',
        waarde: Number.isFinite(hoop.vormAfwijking) ? hoop.vormAfwijking * 100 : null,
        eenheid: '%',
        dataMaat: 'vormAfwijking',
        hulp: 'Hoeveel de echte hoop afwijkt van de gekozen vorm. Standaard 10%.',
        controle: (w) => (w < 0 || w > 100 ? 'Vul een percentage tussen 0 en 100 in.' : null),
        bijWijzig: (getal) => {
          if (getal === null) return;
          hoop.vormAfwijking = getal / 100;
          ververs();
          opslaan();
        },
      }),
    ),
  );

  toonBronKeuze();

  return el('div', {},
    bronKeuze,
    hoopRaster,
    el('h2', { class: 'kop' }, 'Materiaal'),
    el('div', { class: 'vlak' },
      el('label', { class: 'veld', for: materiaalId }, el('span', { class: 'veld-label' }, 'Materiaal'), keuze),
      dichtheidVeld,
    ),
    el('h2', { class: 'kop' }, 'Gegevens'),
    el('div', { class: 'vlak' },
      tekstVeld({
        label: 'Naam van de hoop',
        waarde: hoop.naam,
        bijWijzig: (w) => {
          hoop.naam = w.trim() || 'Hoop';
          zetBalk(hoop.naam, pad.project(hoop.projectId));
          opslaan();
        },
      }),
      el('label', { class: 'veld', for: datumId }, el('span', { class: 'veld-label' }, 'Datum van de meting'), datum),
      tekstVeld({ label: 'Locatie', waarde: hoop.locatie, hulp: 'Bijvoorbeeld een vak, depot of adres.', bijWijzig: (w) => { hoop.locatie = w; opslaan(); } }),
      heeftGps
        ? el('div', { class: 'veld' }, el('div', { class: 'knoppen knoppen-2' }, gpsKnop, gpsWis), gpsTekst)
        : el('p', { class: 'veld-hulp' }, 'GPS-positie is hier niet beschikbaar (alleen via een beveiligde verbinding).'),
      tekstVeld({ label: 'Notities', waarde: hoop.notities, meerRegels: true, max: 5000, bijWijzig: (w) => { hoop.notities = w; opslaan(); } }),
    ),
    marge,
    el('h2', { class: 'kop' }, 'Acties'),
    el('div', { class: 'knoppen knoppen-2' },
      el('a', { class: 'knop knop-secundair knop-breed', href: pad.rapport('hoop', hoop.id), 'data-actie': 'rapport-hoop' }, icoon('rapport'), 'Rapport van deze hoop'),
      knop('Hoop dupliceren', { icoonNaam: 'kopie', bijKlik: () => dupliceerHoop(hoop) }),
      knop('Hoop verwijderen', { soort: 'gevaar', icoonNaam: 'prullenbak', bijKlik: () => verwijderHoop(hoop, project) }),
    ),
  );
}

function vulResultaat(doos, hoop) {
  const r = core.berekenHoop(hoop, staat.instellingen);
  doos.classList.toggle('wacht', r.volume === null);
  const delen = [el('div', { class: 'resultaat-label' }, 'Volume (schatting)')];
  if (r.volume === null) {
    const heeftFouten = Object.keys(r.fouten || {}).length > 0;
    const tekst = hoop.volumeBron === 'scan'
      ? 'Importeer een scan om het volume te zien.'
      : heeftFouten ? 'Controleer de maten met een rode melding.' : 'Vul alle maten in om het volume te zien.';
    delen.push(
      el('div', { class: 'resultaat-getal', 'data-test': 'volume' }, '–', el('span', { class: 'eenh' }, ' m³')),
      el('p', { class: 'resultaat-noot' }, tekst),
    );
    doos.replaceChildren(...delen);
    return;
  }
  delen.push(
    el('div', { class: 'resultaat-getal', 'data-test': 'volume' }, core.formatGetal(r.volume, 1), el('span', { class: 'eenh' }, ' m³')),
    core.literTekst(r.volume) ? el('div', { class: 'resultaat-liter', 'data-test': 'liter' }, core.literTekst(r.volume)) : null,
    el('div', { class: 'resultaat-marge', 'data-test': 'marge' }, core.margeTekst(r.volume, r.sigma)),
  );
  if (r.ton !== null) {
    delen.push(el('div', { class: 'resultaat-ton' },
      el('span', { class: 'groot', 'data-test': 'ton' }, `${core.formatGetal(r.ton, 1)} ton`),
      el('span', { class: 'resultaat-marge' }, core.formatMarge(r.sigmaTon, 'ton')),
    ));
  } else {
    delen.push(el('p', { class: 'resultaat-noot' }, 'Kies een materiaal of vul een dichtheid in om het gewicht te zien.'));
  }
  for (const w of r.waarschuwingen || []) delen.push(el('p', { class: 'waarschuwing' }, w));
  const code = core.methodeCode(hoop);
  delen.push(el('p', { class: 'resultaat-noot' },
    code === 'D'
      ? `Schatting uit de scan (${core.scanDetail(hoop.scan)}). Marge uit de afwijking van de grond ten opzichte van het basisvlak en de invloed van de celgrootte.${hoop.scan && hoop.scan.uitkomst && core.perCmTekst(hoop.scan.uitkomst.perCm) ? ` ${core.perCmTekst(hoop.scan.uitkomst.perCm)}` : ''}`
      : code === 'A'
      ? `Schatting op basis van de gekozen vorm. Marge met ± ${core.formatInvoer(r.meetOnzekerheid)} m per maat en ${core.formatInvoer(r.vormAfwijking * 100)}% vormafwijking.`
      : `Schatting op basis van de gekozen vorm. Marge met de eigen marge van gemeten maten (foto of kantelsensor), ± ${core.formatInvoer(r.meetOnzekerheid)} m per zelf ingevulde maat en ${core.formatInvoer(r.vormAfwijking * 100)}% vormafwijking.`));
  doos.replaceChildren(...delen);
}

/** Kopieert de foto en de hoogtekaart van een (gekopieerde) hoop en zet de nieuwe sleutels erin. */
async function kopieerAfbeeldingen(h) {
  const nieuwe = [];
  if (h.foto) {
    const f = h.foto.fotoId ? await db.kopieVanFoto(h.foto.fotoId) : null;
    if (f) nieuwe.push(f);
    h.foto = f ? { ...h.foto, fotoId: f.id } : null;
  }
  if (h.scan) {
    const k = h.scan.kaartId ? await db.kopieVanFoto(h.scan.kaartId) : null;
    if (k) nieuwe.push(k);
    h.scan = { ...h.scan, kaartId: k ? k.id : null };
  }
  return nieuwe;
}

async function dupliceerHoop(hoop) {
  await bewaarNu();
  const hopen = await db.hopenVanProject(hoop.projectId);
  const kopie = {
    ...kloon(hoop),
    id: db.maakId(),
    naam: core.kopieNaam(hoop.naam, hopen.map((h) => h.naam)),
    volgorde: hopen.reduce((m, h) => Math.max(m, h.volgorde ?? 0), 0) + 1,
    aangemaakt: nu(),
    gewijzigd: nu(),
  };
  await db.bewaarHoopMetFotos(kopie, await kopieerAfbeeldingen(kopie));
  meld(`Hoop gedupliceerd als "${kopie.naam}".`);
  ga(pad.hoop(kopie.id));
}

async function verwijderHoop(hoop, project) {
  const ok = await bevestig({
    titel: 'Hoop verwijderen?',
    tekst: `"${hoop.naam}" wordt van dit toestel verwijderd. Dit kun je niet ongedaan maken, behalve met een back-up.`,
    knop: 'Verwijderen',
    gevaar: true,
  });
  if (!ok) return;
  staat.opslaan = null;
  clearTimeout(staat.opslaanTimer);
  await db.verwijderHoop(hoop);
  meld('Hoop verwijderd.');
  ga(project ? pad.project(project.id) : pad.projecten(), { vervang: true });
}

// ---------------------------------------------------------------------------
// Schermen: meten met een foto (methode B) en met de kantelsensor (methode C)
// ---------------------------------------------------------------------------

async function laadHoopVoorMeting(id) {
  const hoop = await db.haal('hopen', id);
  if (!hoop) {
    ga(pad.projecten(), { vervang: true });
    return null;
  }
  hoop.maten = hoop.maten || {};
  hoop.matenBron = hoop.matenBron || {};
  hoop.maatSigma = hoop.maatSigma || {};
  return hoop;
}

function meetHulp(hoop, status) {
  return {
    bewaar: () => planOpslaan('hopen', hoop, status),
    bevestig,
    meld,
    herlaad: () => toon({ zelfdeScherm: true }),
    terug: (tekst) => {
      if (tekst) meld(tekst);
      const doel = pad.hoop(hoop.id);
      if (staat.vorigeHash === doel) history.back();
      else ga(doel, { vervang: true });
    },
  };
}

function meetKop(hoop) {
  return el('p', { class: 'uitleg meet-kop' }, `${hoop.naam} · ${core.VORMEN[hoop.vorm]?.naam ?? ''}`);
}

async function schermFoto({ id }) {
  const hoop = await laadHoopVoorMeting(id);
  if (!hoop) return null;
  zetBalk('Meten met foto', pad.hoop(hoop.id));
  const status = el('p', { class: 'opgeslagen', 'aria-live': 'polite' });
  const hulp = {
    ...meetHulp(hoop, status),
    bewaarMetFoto: async (record, oudeFotoId) => {
      if (staat.opslaan?.object === hoop) {
        staat.opslaan = null;
        clearTimeout(staat.opslaanTimer);
      }
      hoop.gewijzigd = nu();
      await db.bewaarHoopMetFoto(hoop, record, oudeFotoId);
      vraagBlijvendeOpslagEenmaal();
    },
  };
  const { element, opruimen } = await bouwFotoScherm(hoop, hulp);
  const deel = el('div', {}, meetKop(hoop), element, status);
  deel.opruimen = opruimen;
  return deel;
}

async function schermKantel({ id }) {
  const hoop = await laadHoopVoorMeting(id);
  if (!hoop) return null;
  zetBalk('Hoogte meten', pad.hoop(hoop.id));
  const status = el('p', { class: 'opgeslagen', 'aria-live': 'polite' });
  const hulp = {
    ...meetHulp(hoop, status),
    standaard: {
      meetOnzekerheid: Number.isFinite(hoop.meetOnzekerheid) ? hoop.meetOnzekerheid : staat.instellingen.meetOnzekerheid,
      ooghoogte: Number.isFinite(staat.instellingen.ooghoogte) ? staat.instellingen.ooghoogte : core.STANDAARD_INSTELLINGEN.ooghoogte,
    },
    onthoudOoghoogte: (g) => {
      staat.instellingen.ooghoogte = g;
      db.bewaarInstellingen({ ooghoogte: g }).catch(() => {});
    },
  };
  const { element, opruimen } = bouwKantelScherm(hoop, hulp);
  const deel = el('div', {}, meetKop(hoop), element, status);
  deel.opruimen = opruimen;
  return deel;
}

async function schermScan({ id }) {
  const hoop = await laadHoopVoorMeting(id);
  if (!hoop) return null;
  zetBalk('Scan importeren', pad.hoop(hoop.id));
  const status = el('p', { class: 'opgeslagen', 'aria-live': 'polite' });
  const hulp = {
    ...meetHulp(hoop, status),
    bewaarMetKaart: async (record, oudeKaartId) => {
      if (staat.opslaan?.object === hoop) {
        staat.opslaan = null;
        clearTimeout(staat.opslaanTimer);
      }
      hoop.gewijzigd = nu();
      await db.bewaarHoopMetFotos(hoop, record ? [record] : [], oudeKaartId ? [oudeKaartId] : []);
      vraagBlijvendeOpslagEenmaal();
    },
  };
  const { element, opruimen } = bouwScanScherm(hoop, hulp);
  const deel = el('div', {}, el('p', { class: 'uitleg meet-kop' }, hoop.naam), element, status);
  deel.opruimen = opruimen;
  return deel;
}

// ---------------------------------------------------------------------------
// Scherm: materialen
// ---------------------------------------------------------------------------

async function schermMaterialen() {
  zetBalk('Materialen');
  await laadBasis();
  const status = el('p', { class: 'opgeslagen', 'aria-live': 'polite' });

  const rijen = staat.materialen.map((m) => {
    const naam = tekstVeld({
      label: 'Materiaal',
      waarde: m.naam,
      bijWijzig: (w) => {
        m.naam = w.trim() || 'Materiaal';
        weg.setAttribute('aria-label', `${m.naam} verwijderen`);
        dichtheid.querySelector('.veld-label').textContent = `Dichtheid van ${m.naam} in t/m³`;
        planOpslaan('materialen', m, status);
      },
    });
    const dichtheid = getalVeld({
      label: `Dichtheid van ${m.naam} in t/m³`,
      waarde: m.dichtheid,
      eenheid: '',
      dataMaat: `dichtheid-${m.id}`,
      controle: (w) => (w <= 0 || w > 25 ? 'Tussen 0 en 25.' : null),
      bijWijzig: (getal) => {
        if (getal === null) return;
        m.dichtheid = getal;
        planOpslaan('materialen', m, status);
      },
    });
    const weg = el('button', {
      type: 'button',
      class: 'icoonknop',
      'aria-label': `${m.naam} verwijderen`,
      onclick: async () => {
        const ok = await bevestig({
          titel: 'Materiaal verwijderen?',
          tekst: `"${m.naam}" verdwijnt uit de tabel. Hopen met dit materiaal houden hun naam en dichtheid.`,
          knop: 'Verwijderen',
          gevaar: true,
        });
        if (!ok) return;
        if (staat.opslaan?.object === m) staat.opslaan = null;
        else await bewaarNu();
        await db.verwijder('materialen', m.id);
        await toon({ zelfdeScherm: true });
      },
    }, icoon('prullenbak'));
    return el('li', { class: 'materiaal-rij' }, naam, dichtheid, weg);
  });

  return el('div', {},
    el('h2', { class: 'kop' }, 'Dichtheid per materiaal ', el('span', { class: 'label-indicatief' }, 'indicatief')),
    el('p', { class: 'uitleg' }, 'Gemiddelde waarden in ton per m³. Controleer met een weegbon of bij de leverancier. Een hoop neemt de dichtheid over op het moment dat je het materiaal kiest; bestaande hopen veranderen niet mee.'),
    staat.materialen.length
      ? [el('div', { class: 'materiaal-kop', 'aria-hidden': 'true' }, el('span', {}, 'Materiaal'), el('span', {}, 'Dichtheid (t/m³)')),
        el('ul', { class: 'lijst', 'data-test': 'materialen' }, rijen)]
      : el('div', { class: 'vlak leeg' }, el('strong', {}, 'Geen materialen'), el('p', {}, 'Voeg een materiaal toe of zet de standaardwaarden terug.')),
    status,
    el('div', { class: 'knoppen knoppen-2' },
      knop('Materiaal toevoegen', {
        icoonNaam: 'plus',
        bijKlik: async () => {
          await bewaarNu();
          const volgorde = staat.materialen.reduce((max, m) => Math.max(max, m.volgorde ?? 0), 0) + 1;
          const nieuw = { id: db.maakId(), naam: core.volgendeNaam('Materiaal', staat.materialen.map((m) => m.naam)), dichtheid: 1.5, volgorde };
          await db.bewaar('materialen', nieuw);
          await toon({ zelfdeScherm: true });
          const velden = inhoud.querySelectorAll('.materiaal-rij input[type=text]:not(.getal-invoer)');
          velden[velden.length - 1]?.focus();
        },
      }),
      knop('Standaardwaarden terugzetten', {
        bijKlik: async () => {
          const ok = await bevestig({
            titel: 'Standaardwaarden terugzetten?',
            tekst: 'De tabel krijgt weer de acht startwaarden. Eigen materialen en wijzigingen in de tabel verdwijnen. Bestaande hopen veranderen niet.',
            knop: 'Terugzetten',
            gevaar: true,
          });
          if (!ok) return;
          staat.opslaan = null;
          await db.herstelMaterialen();
          await toon({ zelfdeScherm: true });
          meld('Standaardwaarden teruggezet.');
        },
      }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Scherm: meer
// ---------------------------------------------------------------------------

async function schermMeer() {
  zetBalk('Meer');
  await laadBasis();
  const status = el('p', { class: 'opgeslagen', 'aria-live': 'polite' });
  const inst = staat.instellingen;

  // Back-up alvast klaarzetten, zodat delen direct vanuit de tik kan (Safari eist dat).
  let backupBestand = null;
  let backupNr = 0; // alleen de laatst gestarte voorbereiding telt
  let backupTimer = null;
  const fotosMee = el('input', { type: 'checkbox', id: veldId(), checked: true, 'data-test': 'backup-fotos' });
  const maakBackupKlaar = async () => {
    const nr = ++backupNr;
    const metFotos = fotosMee.checked;
    backupBestand = null; // niet per ongeluk een oude versie delen
    backupInfo.textContent = 'Back-up wordt klaargemaakt…';
    const data = await db.exporteer({ metFotos });
    // Instellingen uit het geheugen: die kunnen nog niet opgeslagen zijn.
    data.instellingen = { ...data.instellingen, ...staat.instellingen };
    const backup = core.maakBackup(data, nu());
    const tekst = JSON.stringify(backup, null, metFotos && data.fotos.length > 0 ? 0 : 2);
    if (nr !== backupNr) return; // inmiddels opnieuw gestart (bijv. vinkje omgezet)
    backupBestand = rapport.maakBestand(tekst, `hoopmeter-backup-${vandaag()}.json`, 'application/json');
    const aantal = `${data.projecten.length} ${data.projecten.length === 1 ? 'project' : 'projecten'}, ${data.hopen.length} ${data.hopen.length === 1 ? 'hoop' : 'hopen'} en ${data.fotos.length} ${data.fotos.length === 1 ? 'foto' : "foto's"}`;
    backupInfo.textContent = `De back-up bevat ${aantal} (${grootte(backupBestand.size)}).`;
  };
  const backupNietKlaar = () => meld('De back-up wordt nog klaargemaakt. Probeer het zo opnieuw.');
  fotosMee.addEventListener('change', () => {
    maakBackupKlaar().catch(() => {});
  });
  const backupInfo = el('p', { class: 'veld-hulp' });
  const backupFout = el('p', { class: 'veld-fout', role: 'alert', hidden: true });

  const instelling = (sleutel, waarde) => {
    staat.instellingen[sleutel] = waarde;
    planOpslaan('instellingen', staat.instellingen, status);
    // Niet bij elke toets alle foto's opnieuw omzetten.
    clearTimeout(backupTimer);
    backupBestand = null;
    backupTimer = setTimeout(() => maakBackupKlaar().catch(() => {}), 400);
  };

  const opslag = await db.opslagStatus();
  const persistKan = Boolean(navigator.storage && navigator.storage.persist);

  const importeer = el('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Back-up terugzetten', 'data-test': 'backup-kiezen' });
  importeer.addEventListener('change', async () => {
    const bestand = importeer.files && importeer.files[0];
    importeer.value = '';
    backupFout.hidden = true;
    if (!bestand) return;
    const toonFout = (t) => {
      backupFout.textContent = t;
      backupFout.hidden = false;
    };
    if (bestand.size > 300 * 1024 * 1024) {
      toonFout("Dit bestand is te groot voor een Hoopmeter-back-up. Maak eventueel een back-up zonder foto's.");
      return;
    }
    if (bestand.size > 50 * 1024 * 1024) {
      const verder = await bevestig({
        titel: 'Groot bestand',
        tekst: `Deze back-up is ${grootte(bestand.size)}. Op een telefoon kan het inlezen lang duren of mislukken. Op de pc gaat het meestal wel. Doorgaan?`,
        knop: 'Doorgaan',
      });
      if (!verder) return;
    }
    let json;
    try {
      json = JSON.parse(await leesTekst(bestand));
    } catch {
      toonFout('Dit bestand kon niet worden gelezen. Kies een back-up die met Hoopmeter is gemaakt (.json).');
      return;
    }
    const controle = core.controleerBackup(json);
    if (!controle.ok) {
      toonFout(`Deze back-up kan niet worden teruggezet. ${controle.fouten.join(' ')}`);
      return;
    }
    const { projecten, hopen, fotos } = controle.data;
    const ok = await bevestig({
      titel: 'Back-up terugzetten?',
      tekst: `De back-up bevat ${projecten.length} ${projecten.length === 1 ? 'project' : 'projecten'}, ${hopen.length} ${hopen.length === 1 ? 'hoop' : 'hopen'} en ${fotos.length} ${fotos.length === 1 ? 'foto' : "foto's"}. Alles wat nu op dit toestel staat, wordt vervangen. Dit kun je niet ongedaan maken.${controle.waarschuwingen.length ? ` Let op: ${controle.waarschuwingen.join(' ')}` : ''}`,
      knop: 'Vervangen',
      gevaar: true,
    });
    if (!ok) return;
    staat.opslaan = null;
    try {
      await db.vervangAlles(controle.data);
    } catch (e) {
      toonFout(e && e.name === 'QuotaExceededError'
        ? 'Er is niet genoeg opslagruimte op dit toestel voor deze back-up. Er is niets gewijzigd.'
        : `Terugzetten is mislukt; er is niets gewijzigd. ${e && e.message ? e.message : ''}`);
      return;
    }
    await laadBasis();
    meld('Back-up teruggezet.');
    await toon({ zelfdeScherm: true });
  });

  const installeren = [];
  if (isGeinstalleerd()) {
    installeren.push(el('p', {}, 'Hoopmeter is geïnstalleerd op dit toestel.'));
  } else {
    if (staat.installPrompt) {
      installeren.push(knop('Hoopmeter installeren', {
        soort: 'primair',
        icoonNaam: 'installeren',
        bijKlik: async () => {
          const prompt = staat.installPrompt;
          staat.installPrompt = null;
          prompt.prompt();
          await prompt.userChoice.catch(() => null);
          await toon({ zelfdeScherm: true });
        },
      }));
    }
    installeren.push(
      el('p', {}, el('strong', {}, 'iPhone: '), 'open Hoopmeter in Safari, tik op Deel (het vierkantje met de pijl omhoog) en kies "Zet op beginscherm".'),
      el('p', {}, el('strong', {}, 'Android: '), 'tik in Chrome op het menu (drie puntjes) en kies "App installeren" of "Toevoegen aan startscherm".'),
      el('p', { class: 'zacht' }, 'Geïnstalleerd werkt Hoopmeter ook zonder netwerk, en wist de browser je gegevens niet zomaar.'),
    );
  }

  const deelBackup = knop('Back-up delen', {
    icoonNaam: 'delen',
    bijKlik: async () => {
      if (!backupBestand) {
        backupNietKlaar();
        return;
      }
      const uitkomst = await rapport.deel([backupBestand], { titel: 'Hoopmeter-back-up', tekst: 'Back-up van Hoopmeter' });
      if (uitkomst === 'gedownload') meld('Back-up gedownload.');
    },
  });

  const blok = el('div', {},
    el('h2', { class: 'kop' }, 'Marge voor nieuwe hopen'),
    el('div', { class: 'vlak' },
      getalVeld({
        label: 'Meetonzekerheid per maat',
        waarde: inst.meetOnzekerheid,
        eenheid: 'm',
        dataMaat: 'standaard-meetonzekerheid',
        controle: (w) => (w < 0 || w > 10 ? 'Vul een waarde tussen 0 en 10 m in.' : null),
        bijWijzig: (g) => { if (g !== null) instelling('meetOnzekerheid', g); },
      }),
      getalVeld({
        label: 'Vormafwijking',
        waarde: inst.vormAfwijking * 100,
        eenheid: '%',
        dataMaat: 'standaard-vormafwijking',
        hulp: 'Geldt voor nieuwe hopen. Per hoop pas je dit aan onder Marge-instellingen.',
        controle: (w) => (w < 0 || w > 100 ? 'Vul een percentage tussen 0 en 100 in.' : null),
        bijWijzig: (g) => { if (g !== null) instelling('vormAfwijking', g / 100); },
      }),
    ),
    status,

    el('h2', { class: 'kop' }, 'Back-up'),
    el('p', { class: 'uitleg' }, 'Je gegevens staan alleen op dit toestel. Maak regelmatig een back-up en bewaar die op een veilige plek, bijvoorbeeld in Bestanden of op je pc.'),
    el('label', { class: 'vinkje', for: fotosMee.id }, fotosMee, el('span', {}, "Foto's meenemen (het bestand wordt dan groter)")),
    el('div', { class: 'knoppen' },
      knop('Back-up downloaden', {
        soort: 'primair',
        icoonNaam: 'download',
        attrs: { 'data-actie': 'backup-downloaden' },
        bijKlik: () => {
          if (!backupBestand) {
            backupNietKlaar();
            return;
          }
          rapport.download(backupBestand);
          meld('Back-up gedownload.');
        },
      }),
      rapport.kanDelen([new File(['{}'], 'test.json', { type: 'application/json' })]) ? deelBackup : null,
      el('label', { class: 'knop knop-secundair knop-breed bestand-kiezen' }, icoon('upload'), 'Back-up terugzetten', importeer),
    ),
    backupInfo,
    backupFout,

    el('h2', { class: 'kop' }, 'Opslag'),
    el('div', { class: 'vlak' },
      el('dl', { class: 'gegevens' },
        el('dt', {}, 'Beschermd tegen wissen'),
        el('dd', { 'data-test': 'beschermd' }, opslag.beschermd === true ? 'Ja' : opslag.beschermd === false ? 'Nee' : 'Onbekend'),
        el('dt', {}, 'In gebruik'),
        el('dd', {}, grootte(opslag.gebruikt)),
      ),
      opslag.geheugen ? el('p', { class: 'waarschuwing' }, 'Deze browser bewaart niets. Je gegevens verdwijnen als je de app sluit.') : null,
      persistKan && opslag.beschermd !== true
        ? el('div', { class: 'knoppen' },
          knop('Opslag beschermen', {
            icoonNaam: 'schild',
            bijKlik: async () => {
              const r = await db.vraagBlijvendeOpslag();
              meld(r ? 'De opslag is beschermd.' : 'De browser staat dit nu niet toe. Installeer de app op je beginscherm en probeer opnieuw.', { duur: 6000 });
              await toon({ zelfdeScherm: true });
            },
          }))
        : null,
    ),

    el('h2', { class: 'kop' }, 'Installeren'),
    el('div', { class: 'vlak' }, installeren),

    el('h2', { class: 'kop' }, 'Over Hoopmeter'),
    el('div', { class: 'vlak' },
      el('p', {}, 'Hoopmeter schat het volume en gewicht van voorraadhopen. Alle uitkomsten zijn schattingen; de werkelijke hoeveelheid kan afwijken.'),
      el('p', {}, 'Je gegevens blijven op dit toestel. Er is geen account, geen server en er wordt niets gevolgd.'),
      el('p', { class: 'zacht' }, `Versie ${APP_VERSIE}`),
    ),
  );
  await maakBackupKlaar();
  return blok;
}

// ---------------------------------------------------------------------------
// Scherm: rapport
// ---------------------------------------------------------------------------

async function schermRapport({ soort, id }) {
  let project;
  let hopen;
  let terug;
  if (soort === 'hoop') {
    const hoop = await db.haal('hopen', id);
    if (!hoop) {
      ga(pad.projecten(), { vervang: true });
      return null;
    }
    project = await db.haal('projecten', hoop.projectId);
    hopen = [hoop];
    terug = pad.hoop(hoop.id);
  } else {
    project = await db.haal('projecten', id);
    if (!project) {
      ga(pad.projecten(), { vervang: true });
      return null;
    }
    hopen = (await db.hopenVanProject(id)).sort((a, b) => (a.volgorde ?? 0) - (b.volgorde ?? 0));
    terug = pad.project(id);
  }
  project = project || { naam: 'Onbekend project', locatie: '' };
  zetBalk('Rapport', terug);

  const gemaakt = new Date();
  const perHoop = soort === 'hoop';
  const fotos = {};
  const kaarten = {};
  for (const h of hopen) {
    if (core.methodeCode(h) === 'D') {
      const k = await kaartVoorRapport(h);
      if (k) kaarten[h.id] = k;
    } else {
      const f = await fotoVoorRapport(h);
      if (f) fotos[h.id] = f;
    }
  }
  const artikel = rapport.maakRapport({ project, hopen, instellingen: staat.instellingen, gemaakt, perHoop, fotos, kaarten });
  const basisnaam = perHoop ? `${project.naam} ${hopen[0].naam}` : project.naam;
  const titel = perHoop ? `Rapport ${hopen[0].naam}` : `Rapport ${project.naam}`;
  const csv = rapport.maakBestand(
    rapport.maakCsvTekst({ project, hopen, instellingen: staat.instellingen }),
    rapport.bestandsnaam(`hoopmeter ${basisnaam} ${vandaag()}`, 'csv'),
    'text/csv',
  );
  const html = rapport.maakBestand(
    rapport.maakHtmlTekst(artikel, titel),
    rapport.bestandsnaam(`hoopmeter ${basisnaam} ${vandaag()}`, 'html'),
    'text/html',
  );
  const kanPrinten = typeof window.print === 'function';
  const kanDelen = rapport.kanDelen([csv, html]);

  return el('div', {},
    el('div', { class: 'knoppen niet-printen' },
      kanPrinten
        ? knop('Opslaan als PDF', { soort: 'primair', icoonNaam: 'printer', attrs: { 'data-actie': 'pdf' }, bijKlik: () => window.print() })
        : null,
      kanDelen
        ? knop('Delen', {
          icoonNaam: 'delen',
          attrs: { 'data-actie': 'delen' },
          bijKlik: async () => {
            const uitkomst = await rapport.deel([csv, html], { titel, tekst: `${titel} (schatting)` });
            if (uitkomst === 'gedownload') meld('Bestanden gedownload.');
          },
        })
        : null,
      knop('CSV downloaden', {
        icoonNaam: 'download',
        attrs: { 'data-actie': 'csv' },
        bijKlik: () => {
          rapport.download(csv);
          meld('CSV gedownload.');
        },
      }),
    ),
    el('p', { class: 'uitleg niet-printen' },
      kanPrinten ? 'Kies in het printvenster "Opslaan als PDF". Op de iPhone tik je in het printvenster op Deel. ' : '',
      'De CSV opent goed in Excel.'),
    artikel,
  );
}

// ---------------------------------------------------------------------------
// Installeren, updates en opstarten
// ---------------------------------------------------------------------------

function toonInstallTip() {
  const tip = $('tip-installeren');
  if (!isIos() || isGeinstalleerd() || staat.instellingen.installTipVerborgen) {
    tip.hidden = true;
    return;
  }
  tip.replaceChildren(
    el('div', {},
      el('strong', {}, 'Zet Hoopmeter op je beginscherm'),
      el('p', {}, 'Tik in Safari op Deel en kies "Zet op beginscherm". Dan werkt de app ook zonder netwerk, en wist Safari je gegevens niet na een tijd.'),
    ),
    el('button', {
      class: 'tip-sluit',
      type: 'button',
      'aria-label': 'Tip sluiten',
      onclick: async () => {
        tip.hidden = true;
        staat.instellingen = await db.bewaarInstellingen({ installTipVerborgen: true });
      },
    }, '×'),
  );
  tip.hidden = false;
}

function registreerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  let herladen = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (staat.updateGevraagd && !herladen) {
      herladen = true;
      location.reload();
    }
  });
  navigator.serviceWorker
    .register('./sw.js')
    .then((reg) => {
      const bijWachten = (worker) => {
        if (!worker || !navigator.serviceWorker.controller) return;
        meld('Er is een nieuwe versie van Hoopmeter.', {
          actie: 'Vernieuwen',
          blijf: true,
          bijActie: async () => {
            await bewaarNu();
            staat.updateGevraagd = true;
            worker.postMessage({ type: 'NU_ACTIVEREN' });
          },
        });
      };
      if (reg.waiting) bijWachten(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const nieuw = reg.installing;
        nieuw?.addEventListener('statechange', () => {
          if (nieuw.state === 'installed') bijWachten(nieuw);
        });
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    })
    .catch(() => {
      // Zonder service worker werkt de app gewoon, alleen niet offline.
    });
}

async function start() {
  staat.opslag = await db.start();
  if (!staat.opslag.blijvend) {
    const m = $('melding-opslag');
    m.textContent = `Let op: je gegevens worden niet bewaard op dit toestel (${staat.opslag.reden}). Maak een back-up voordat je de app sluit.`;
    m.hidden = false;
  }
  await laadBasis();

  window.addEventListener('hashchange', () => {
    toon();
  });
  let laatsteHash = location.hash || '#/';
  window.addEventListener('hashchange', () => {
    staat.vorigeHash = laatsteHash;
    laatsteHash = location.hash || '#/';
  });
  $('terug').addEventListener('click', terugKlik);
  window.addEventListener('pagehide', () => { bewaarNu(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') bewaarNu();
  });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    staat.installPrompt = e;
    if (staat.route?.scherm === 'meer') toon({ zelfdeScherm: true });
  });
  window.addEventListener('appinstalled', () => {
    staat.installPrompt = null;
    meld('Hoopmeter is geïnstalleerd.');
  });

  toonInstallTip();
  registreerServiceWorker();
  await toon();
  document.documentElement.dataset.klaar = '1';
}

start().catch((fout) => {
  inhoud.replaceChildren(el('div', { class: 'vlak' },
    el('strong', {}, 'Hoopmeter kon niet starten.'),
    el('p', {}, fout && fout.message ? fout.message : String(fout)),
  ));
  console.error(fout);
});
