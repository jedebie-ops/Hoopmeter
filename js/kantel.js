// Hoopmeter – methode C: hoogte meten met de kantelsensor.
// De gebruiker staat op een gemeten afstand van de hoop en richt op de top,
// met de camera (dradenkruis) of langs de bovenrand van de telefoon.
// De hoek komt uit beta én gamma (zie core.hoekKijkrichting).

import * as core from './core.js';
import { el, icoon } from './dom.js';
import { getalVeld, knop } from './velden.js';

const MEETVENSTER = 600; // ms vóór het indrukken van "Meet"
const MAX_SPREIDING = 1.5; // graden binnen het meetvenster
const STABIEL = 0.5; // graden: "Stabiel"

/**
 * Bouwt het kantelscherm van een hoop.
 * hulp: { bewaar(), terug(tekst), meld(tekst), standaard: { meetOnzekerheid, ooghoogte }, onthoudOoghoogte(getal) }
 * Geeft { element, opruimen }.
 */
export function bouwKantelScherm(hoop, hulp) {
  hoop.maten = hoop.maten || {};
  const suggestie = core.extraAfstandSuggestie(hoop.vorm, hoop.maten);
  const k = hoop.kantel || {};
  hoop.kantel = {
    afstand: k.afstand ?? null,
    extra: k.extra ?? (suggestie ? Math.round(suggestie.waarde * 100) / 100 : null),
    sigmaAfstand: k.sigmaAfstand ?? hulp.standaard.meetOnzekerheid,
    ooghoogte: k.ooghoogte ?? hulp.standaard.ooghoogte,
    richting: k.richting === 'rand' ? 'rand' : 'camera',
    hoeken: Array.isArray(k.hoeken) ? k.hoeken.slice() : [],
  };
  const kantel = hoop.kantel;
  const hoogteKey = core.hoogteSleutel(hoop.vorm);
  const ongeldig = new Set(); // velden met een foutmelding
  const markeer = (naam, geldig) => {
    if (geldig) ongeldig.delete(naam);
    else ongeldig.add(naam);
  };

  // --- invoer ---
  const extraHulp = el('div', { class: 'veld-hulp' });
  const extraVeld = getalVeld({
    label: 'Extra afstand van de voet tot onder de top',
    waarde: kantel.extra,
    eenheid: 'm',
    dataMaat: 'kantel-extra',
    controle: (w) => (w < 0 || w > 1000 ? 'Vul een afstand tussen 0 en 1000 m in.' : null),
    bijWijzig: (g, geldig) => {
      markeer('extra', geldig);
      kantel.extra = g;
      toonExtraHulp();
      wijzig();
    },
  });
  extraVeld.append(extraHulp);
  const voorstelKnop = knop('Voorstel gebruiken', { breed: false, attrs: { 'data-test': 'kantel-voorstel' } });
  voorstelKnop.addEventListener('click', () => {
    if (!suggestie) return;
    kantel.extra = Math.round(suggestie.waarde * 100) / 100;
    extraVeld.querySelector('input').value = core.formatInvoer(kantel.extra);
    extraVeld.zetFout(null);
    markeer('extra', true);
    toonExtraHulp();
    wijzig();
  });
  function toonExtraHulp() {
    if (suggestie) {
      extraHulp.textContent = `De top ligt verder weg dan de voet. Voorstel uit de maten: ${core.formatGetal(suggestie.waarde, 2)} m (${suggestie.uitleg}).`;
      voorstelKnop.hidden = kantel.extra !== null && Math.abs(kantel.extra - suggestie.waarde) < 0.005;
    } else {
      extraHulp.textContent = 'De top ligt verder weg dan de voet. Vul de afstand van de voet tot recht onder de top in, of vul eerst de breedte van de hoop in.';
      voorstelKnop.hidden = true;
    }
  }

  const velden = el('div', { class: 'vlak' },
    getalVeld({
      label: 'Afstand tot de voet van de hoop',
      waarde: kantel.afstand,
      eenheid: 'm',
      dataMaat: 'kantel-afstand',
      hulp: 'Horizontaal gemeten, van waar je staat tot de voet van de hoop.',
      controle: (w) => (w <= 0 || w > 1000 ? 'Vul een afstand tussen 0 en 1000 m in.' : null),
      bijWijzig: (g, geldig) => {
        markeer('afstand', geldig);
        kantel.afstand = g;
        wijzig();
      },
    }),
    getalVeld({
      label: 'Meetfout van die afstand',
      waarde: kantel.sigmaAfstand,
      eenheid: 'm',
      dataMaat: 'kantel-sigma',
      hulp: 'Met een meetlint ± 0,10 m; met stappen eerder ± 0,5 m.',
      controle: (w) => (w < 0 || w > 100 ? 'Vul een waarde tussen 0 en 100 m in.' : null),
      bijWijzig: (g, geldig) => {
        markeer('sigma', geldig);
        if (g !== null) kantel.sigmaAfstand = g;
        wijzig();
      },
    }),
    extraVeld,
    el('div', { class: 'veld' }, voorstelKnop),
    getalVeld({
      label: 'Ooghoogte',
      waarde: kantel.ooghoogte,
      eenheid: 'm',
      dataMaat: 'kantel-oog',
      hulp: 'Hoogte van de telefoon boven de grond bij het richten. De app onthoudt je laatste waarde.',
      controle: (w) => (w < 0 || w > 3 ? 'Vul een hoogte tussen 0 en 3 m in.' : null),
      bijWijzig: (g, geldig) => {
        markeer('oog', geldig);
        if (g !== null) {
          kantel.ooghoogte = g;
          hulp.onthoudOoghoogte(g);
        }
        wijzig();
      },
    }),
  );
  toonExtraHulp();

  // --- live meting ---
  let sensorAan = false;
  let ontvangen = false;
  let stroom = null;
  let geenSensorTimer = null;
  let rafNr = 0;
  let drukTijd = null;
  let lezingen = []; // { t, hoek }

  const video = el('video', { class: 'vizier-video', playsinline: true, muted: true, autoplay: true, 'aria-hidden': 'true' });
  video.muted = true;
  const vizier = el('div', { class: 'vizier', 'data-test': 'kantel-vizier' },
    video,
    el('div', { class: 'vizier-kruis', 'aria-hidden': 'true' }),
    el('p', { class: 'vizier-rand-uitleg' }, 'Houd de telefoon met de bovenrand van het scherm naar de hoop en kijk langs die rand naar de top.'),
  );
  const hoekGetal = el('div', { class: 'hoek-getal cijfers', 'data-test': 'kantel-hoek', 'aria-live': 'off' }, '–');
  const rust = el('div', { class: 'hoek-rust', 'aria-live': 'polite' }, '');
  const meldingen = el('p', { class: 'waarschuwing', role: 'alert', hidden: true, 'data-test': 'kantel-melding' });

  const toonMelding = (tekst) => {
    meldingen.textContent = tekst || '';
    meldingen.hidden = !tekst;
  };

  const richtingKnop = (tekst, waarde) => el('button', {
    type: 'button', class: 'segment', 'data-richting': waarde, 'aria-pressed': String(kantel.richting === waarde),
    onclick: () => zetRichting(waarde),
  }, tekst);
  const richtingen = el('div', { class: 'segmenten', role: 'group', 'aria-label': 'Hoe richt je?' },
    richtingKnop('Met de camera', 'camera'),
    richtingKnop('Langs de rand', 'rand'),
  );

  const startKnop = knop('Start meten', { soort: 'primair', icoonNaam: 'hoek', attrs: { 'data-test': 'kantel-start' } });
  const meetKnop = knop('Meet', { soort: 'primair', icoonNaam: 'hoek', attrs: { 'data-test': 'kantel-meet', hidden: true } });
  const stopKnop = knop('Stoppen', { icoonNaam: 'stop', attrs: { 'data-test': 'kantel-stop', hidden: true } });
  vizier.hidden = true;
  const hoekDoos = el('div', { class: 'hoek-doos', hidden: true }, hoekGetal, rust);
  const zetLive = (aan) => {
    vizier.hidden = !aan;
    hoekDoos.hidden = !aan;
    if (aan) meetBlok.dataset.actief = '';
    else delete meetBlok.dataset.actief;
  };

  function toonRichting() {
    vizier.dataset.richting = kantel.richting;
    for (const b of richtingen.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.richting === kantel.richting));
  }

  let cameraBezig = false;
  async function startCamera() {
    if (kantel.richting !== 'camera' || stroom || cameraBezig) return;
    const kan = window.isSecureContext && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
    if (!kan) {
      kantel.richting = 'rand';
      toonRichting();
      toonMelding('De camera is hier niet beschikbaar. Richt langs de bovenrand van de telefoon.');
      return;
    }
    cameraBezig = true;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (!sensorAan || kantel.richting !== 'camera' || stroom) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stroom = s;
      video.srcObject = s;
      await video.play().catch(() => {});
    } catch {
      if (sensorAan) {
        kantel.richting = 'rand';
        toonRichting();
        toonMelding('Geen toegang tot de camera. Je kunt richten langs de bovenrand van de telefoon.');
      }
    } finally {
      cameraBezig = false;
    }
  }

  function stopCamera() {
    if (stroom) stroom.getTracks().forEach((t) => t.stop());
    stroom = null;
    video.srcObject = null;
  }

  function zetRichting(waarde) {
    if (kantel.richting === waarde) return;
    kantel.richting = waarde;
    lezingen = [];
    toonMelding('');
    toonRichting();
    wijzig();
    if (waarde === 'camera' && sensorAan) startCamera();
    else stopCamera();
  }

  // Schermstand in graden (tegen de klok in), voor richten langs de bovenrand van het scherm.
  // Eerst window.orientation: die hoort op iPhone en Android bij dezelfde assen als de
  // kantelsensor. screen.orientation.angle is niet overal gelijk gedefinieerd.
  function schermHoek() {
    if (typeof window.orientation === 'number') return window.orientation;
    const so = window.screen && window.screen.orientation;
    if (so && Number.isFinite(so.angle)) return so.angle;
    return 0;
  }
  const standGewijzigd = () => {
    lezingen = []; // een andere bovenrand: oude lezingen tellen niet meer mee
  };

  function bijOrientatie(e) {
    const h = core.hoekKijkrichting(e.beta, e.gamma, kantel.richting, schermHoek());
    if (h === null) return;
    ontvangen = true;
    const t = performance.now();
    lezingen.push({ t, hoek: h });
    while (lezingen.length > 0 && t - lezingen[0].t > 3000) lezingen.shift();
    if (!rafNr) rafNr = requestAnimationFrame(toonLive);
  }

  function toonLive() {
    rafNr = 0;
    const laatste = lezingen[lezingen.length - 1];
    if (!laatste) return;
    hoekGetal.textContent = `${core.formatGetal(laatste.hoek, 1)}°`;
    const recent = lezingen.filter((m) => laatste.t - m.t <= MEETVENSTER).map((m) => m.hoek);
    const stabiel = recent.length >= 3 && Math.max(...recent) - Math.min(...recent) <= STABIEL;
    const tekst = stabiel ? 'Stabiel' : 'Stil houden…';
    if (rust.textContent !== tekst) rust.textContent = tekst;
    rust.classList.toggle('stabiel', stabiel);
  }

  let startBezig = false;
  async function start() {
    if (sensorAan || startBezig) return;
    toonMelding('');
    const DOE = window.DeviceOrientationEvent;
    if (!DOE) {
      toonMelding('Dit toestel of deze browser geeft geen kantelsensor door. Meet de hoogte op een andere manier.');
      return;
    }
    // iPhone: toestemming vragen moet direct vanuit de knopdruk.
    if (typeof DOE.requestPermission === 'function') {
      let antwoord = 'denied';
      startBezig = true;
      try {
        antwoord = await DOE.requestPermission();
      } catch {
        antwoord = 'denied';
      } finally {
        startBezig = false;
      }
      if (antwoord !== 'granted') {
        toonMelding('Geen toestemming voor de bewegingssensor. Op de iPhone: sluit de app helemaal af, open hem opnieuw en kies "Sta toe" als de vraag komt. Op Android: geef de browser toestemming voor bewegingssensoren in de site-instellingen.');
        return;
      }
    }
    sensorAan = true;
    ontvangen = false;
    lezingen = [];
    window.addEventListener('deviceorientation', bijOrientatie);
    window.addEventListener('orientationchange', standGewijzigd);
    if (window.screen && window.screen.orientation && window.screen.orientation.addEventListener) {
      window.screen.orientation.addEventListener('change', standGewijzigd);
    }
    startKnop.hidden = true;
    meetKnop.hidden = false;
    stopKnop.hidden = false;
    zetLive(true);
    // Vizier, hoek en de knop Meet samen in beeld.
    meetBlok.scrollIntoView({ block: 'start', behavior: 'smooth' });
    clearTimeout(geenSensorTimer);
    geenSensorTimer = setTimeout(() => {
      if (sensorAan && !ontvangen) {
        toonMelding(window.isSecureContext
          ? 'Er komen geen gegevens van de kantelsensor. Heeft dit toestel er een, en heeft de browser toestemming?'
          : 'De kantelsensor werkt alleen via een beveiligde verbinding (https).');
      }
    }, 2500);
    await startCamera();
  }

  function stop() {
    sensorAan = false;
    window.removeEventListener('deviceorientation', bijOrientatie);
    window.removeEventListener('orientationchange', standGewijzigd);
    if (window.screen && window.screen.orientation && window.screen.orientation.removeEventListener) {
      window.screen.orientation.removeEventListener('change', standGewijzigd);
    }
    clearTimeout(geenSensorTimer);
    if (rafNr) cancelAnimationFrame(rafNr);
    rafNr = 0;
    stopCamera();
    startKnop.hidden = false;
    meetKnop.hidden = true;
    stopKnop.hidden = true;
    zetLive(false);
    hoekGetal.textContent = '–';
    rust.textContent = '';
  }

  const meetBlok = el('div', { class: 'vlak kantel-meten' },
    richtingen,
    vizier,
    hoekDoos,
    meldingen,
    el('div', { class: 'knoppen kantel-knoppen' }, startKnop, meetKnop, stopKnop),
  );

  startKnop.addEventListener('click', start);
  stopKnop.addEventListener('click', stop);
  // Het schokje van het indrukken telt niet mee: we nemen de hoeken van vóór de druk.
  meetKnop.addEventListener('pointerdown', () => {
    drukTijd = performance.now();
  });
  meetKnop.addEventListener('click', () => {
    const nu = performance.now();
    // Een druk zonder klik (vinger van de knop geschoven) mag later niet meetellen.
    const t = drukTijd !== null && nu - drukTijd < 1000 ? drukTijd : nu;
    drukTijd = null;
    const venster = lezingen.filter((m) => m.t <= t - 30 && m.t >= t - MEETVENSTER - 30).map((m) => m.hoek);
    if (venster.length < 3) {
      toonMelding('Nog te weinig gegevens van de sensor. Houd de telefoon even stil en probeer opnieuw.');
      return;
    }
    if (Math.max(...venster) - Math.min(...venster) > MAX_SPREIDING) {
      toonMelding('Je hield de telefoon niet stil genoeg. Probeer het opnieuw.');
      return;
    }
    toonMelding('');
    const st = core.statistiek(venster);
    if (kantel.hoeken.length >= 50) kantel.hoeken.shift();
    kantel.hoeken.push(Math.round(st.gemiddeld * 100) / 100);
    wijzig();
  });

  const zichtbaarheid = () => {
    if (document.hidden && sensorAan) stop();
  };
  document.addEventListener('visibilitychange', zichtbaarheid);

  // --- metingen en uitkomst ---
  const lijst = el('ol', { class: 'metingen', 'data-test': 'kantel-metingen' });
  const uitkomst = el('div', { class: 'kantel-uitkomst', 'aria-live': 'polite', 'data-test': 'kantel-uitkomst' });
  const gebruikKnop = knop('Gebruik als hoogte', { soort: 'primair', attrs: { 'data-test': 'kantel-gebruik' } });

  function bereken() {
    const r = core.kantelHoogte({
      hoeken: kantel.hoeken,
      afstand: kantel.afstand,
      extra: kantel.extra ?? 0,
      sigmaAfstand: kantel.sigmaAfstand,
      ooghoogte: kantel.ooghoogte,
    });
    if (ongeldig.size === 0) return r;
    // Een veld met een foutmelding: geen uitkomst, anders zou een oude of lege waarde stil meetellen.
    return { ...r, hoogte: null, sigma: null, fouten: ['Verbeter eerst de velden met een foutmelding hierboven.', ...r.fouten] };
  }

  function toonUitkomst() {
    const D = Number.isFinite(kantel.afstand) ? kantel.afstand + (kantel.extra ?? 0) : null;
    lijst.replaceChildren(...kantel.hoeken.map((h, i) => {
      const hoogte = D !== null && Number.isFinite(kantel.ooghoogte) ? core.hoogteUitHoek(h, D, kantel.ooghoogte) : null;
      return el('li', {},
        el('span', { class: 'cijfers' }, `${core.formatGetal(h, 1)}°`),
        el('span', { class: 'zacht' }, hoogte !== null ? `→ ${core.formatGetal(hoogte, 2)} m` : ''),
        el('button', {
          type: 'button', class: 'knop knop-gevaar wis-knop', 'aria-label': `Meting ${i + 1} wissen`, 'data-test': 'kantel-wis',
          onclick: () => {
            kantel.hoeken.splice(i, 1);
            wijzig();
          },
        }, icoon('kruis')),
      );
    }));
    const r = bereken();
    const delen = [];
    if (kantel.hoeken.length === 0) {
      delen.push(el('p', { class: 'zacht' }, 'Nog geen metingen. Richt op de top en tik op "Meet". Doe bij voorkeur drie metingen.'));
    } else if (r.hoogte !== null) {
      delen.push(el('dl', { class: 'gegevens' },
        el('dt', {}, 'Gemiddelde hoek'), el('dd', {}, `${core.formatGetal(r.gemiddeld, 1)}° (${r.aantal} ${r.aantal === 1 ? 'meting' : 'metingen'})`),
        el('dt', {}, 'Horizontale afstand'), el('dd', {}, `${core.formatGetal(r.D, 2)} m`),
        el('dt', {}, 'Hoogte'), el('dd', { class: 'groot', 'data-test': 'kantel-hoogte' }, `${core.formatGetal(r.hoogte, 2)} m`),
        el('dt', {}, 'Marge'), el('dd', {}, core.formatMarge(r.sigma, 'm', 2)),
      ));
      delen.push(el('p', { class: 'resultaat-noot' }, `Schatting met ± ${core.formatGetal(r.sigmaHoek, 1)}° voor de hoek en ± ${core.formatGetal(kantel.sigmaAfstand, 2)} m voor de afstand.`));
    }
    for (const f of r.fouten) if (kantel.hoeken.length > 0) delen.push(el('p', { class: 'waarschuwing' }, f));
    for (const w of r.waarschuwingen) delen.push(el('p', { class: 'waarschuwing' }, w));
    uitkomst.replaceChildren(...delen);
    gebruikKnop.disabled = r.hoogte === null;
  }

  function wijzig() {
    toonUitkomst();
    hulp.bewaar();
  }

  gebruikKnop.addEventListener('click', () => {
    const r = bereken();
    if (r.hoogte === null || !hoogteKey) return;
    hoop.matenBron = hoop.matenBron || {};
    hoop.maatSigma = hoop.maatSigma || {};
    hoop.maten[hoogteKey] = Math.round(r.hoogte * 100) / 100;
    hoop.matenBron[hoogteKey] = 'kantel';
    hoop.maatSigma[hoogteKey] = Math.round(r.sigma * 1000) / 1000;
    stop();
    hulp.bewaar();
    hulp.terug('Hoogte uit de kantelsensor overgenomen.');
  });

  toonRichting();
  toonUitkomst();

  const element = el('div', { class: 'kantel-scherm' },
    el('details', { class: 'uitklap' },
      el('summary', {}, 'Zo meet je de hoogte'),
      el('div', { class: 'uitklap-inhoud' },
        el('ul', { class: 'opsomming' },
          el('li', {}, 'Ga op vlak terrein staan, op een afstand van ongeveer één tot twee keer de hoogte van de hoop.'),
          el('li', {}, 'Meet de horizontale afstand tot de voet van de hoop en vul die hieronder in.'),
          el('li', {}, 'Houd de telefoon op ooghoogte, richt het dradenkruis op de top en houd hem stil. Tik dan op "Meet".'),
          el('li', {}, 'Doe een paar metingen. De app neemt het gemiddelde en rekent met een marge van minstens 1° voor de hoek.'),
        ),
      ),
    ),
    velden,
    meetBlok,
    el('h2', { class: 'kop' }, 'Metingen'),
    el('div', { class: 'vlak' }, lijst, uitkomst, gebruikKnop),
  );

  return {
    element,
    opruimen: () => {
      stop();
      document.removeEventListener('visibilitychange', zichtbaarheid);
    },
  };
}
