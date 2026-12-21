// Hoopmeter – rekenkern.
// Alleen pure functies: geen DOM, geen opslag, geen toeval. Getest in tests.html
// en nagerekend in tools/check_core.py.

/** Indicatieve startwaarden voor de dichtheid (t/m3). */
export const STANDAARD_MATERIALEN = Object.freeze([
  { id: 'zand', naam: 'Zand', dichtheid: 1.6 },
  { id: 'grind', naam: 'Grind', dichtheid: 1.7 },
  { id: 'menggranulaat', naam: 'Menggranulaat', dichtheid: 1.5 },
  { id: 'asfaltgranulaat', naam: 'Asfaltgranulaat', dichtheid: 1.6 },
  { id: 'teelaarde', naam: 'Teelaarde', dichtheid: 1.3 },
  { id: 'klei', naam: 'Klei', dichtheid: 1.7 },
  { id: 'compost', naam: 'Compost', dichtheid: 0.6 },
  { id: 'houtsnippers', naam: 'Houtsnippers', dichtheid: 0.3 },
]);

export const STANDAARD_INSTELLINGEN = Object.freeze({
  meetOnzekerheid: 0.1, // m, per gemeten maat
  vormAfwijking: 0.1, // fractie van het volume
  ooghoogte: 1.5, // m, voor de kantelsensor (methode C)
});

/**
 * De vormen van methode A. `maten` zijn de maten die je op de hoop meet.
 * `boven: true` betekent dat 0 is toegestaan (bijv. een spitse top).
 */
export const VORMEN = Object.freeze({
  kegel: {
    naam: 'Kegel',
    uitleg: 'Ronde hoop met een punt.',
    maten: [
      { key: 'd', label: 'Diameter onder', symbool: 'd' },
      { key: 'h', label: 'Hoogte', symbool: 'h' },
    ],
  },
  rug: {
    naam: 'Rug',
    uitleg: 'Langgerekte hoop met ronde koppen. Lengte inclusief de koppen.',
    maten: [
      { key: 'L', label: 'Lengte (met koppen)', symbool: 'L' },
      { key: 'B', label: 'Breedte onder', symbool: 'B' },
      { key: 'H', label: 'Hoogte', symbool: 'H' },
    ],
  },
  'afgeknotte-kegel': {
    naam: 'Afgeknotte kegel',
    uitleg: 'Ronde hoop met een platte top.',
    maten: [
      { key: 'D', label: 'Diameter onder', symbool: 'D' },
      { key: 'd', label: 'Diameter boven', symbool: 'd', boven: true },
      { key: 'h', label: 'Hoogte', symbool: 'h' },
    ],
  },
  bunker: {
    naam: 'Bunker of afgeknotte rechthoek',
    uitleg: 'Rechthoekige hoop of vak met een platte bovenkant.',
    maten: [
      { key: 'Lo', label: 'Lengte onder', symbool: 'L' },
      { key: 'Bo', label: 'Breedte onder', symbool: 'B' },
      { key: 'Lb', label: 'Lengte boven', symbool: 'l', boven: true },
      { key: 'Bb', label: 'Breedte boven', symbool: 'b', boven: true },
      { key: 'h', label: 'Hoogte', symbool: 'h' },
    ],
  },
});

export const VORM_SLEUTELS = Object.freeze(Object.keys(VORMEN));

// ---------------------------------------------------------------------------
// Volumeformules (alle maten in meters, volume in m3)
// ---------------------------------------------------------------------------

/** Kegel: V = π·d²·h/12 */
export function volumeKegel(d, h) {
  return (Math.PI * d * d * h) / 12;
}

/** Rug met kegelvormige koppen (L inclusief koppen): V = B·H·(L−B)/2 + π·B²·H/12 */
export function volumeRug(L, B, H) {
  return (B * H * (L - B)) / 2 + (Math.PI * B * B * H) / 12;
}

/** Afgeknotte kegel met stralen: V = π·h·(R² + R·r + r²)/3 */
export function volumeAfgeknotteKegel(R, r, h) {
  return (Math.PI * h * (R * R + R * r + r * r)) / 3;
}

/** Prismatoïde: V = h/6·(A_onder + A_boven + 4·A_midden) */
export function volumePrismatoide(aOnder, aBoven, aMidden, h) {
  return (h / 6) * (aOnder + aBoven + 4 * aMidden);
}

/** Afgeknotte rechthoek: doorsnede halverwege = gemiddelde lengte × gemiddelde breedte. */
export function volumeBunker(Lo, Bo, Lb, Bb, h) {
  const aMidden = ((Lo + Lb) / 2) * ((Bo + Bb) / 2);
  return volumePrismatoide(Lo * Bo, Lb * Bb, aMidden, h);
}

/**
 * Volume en partiële afgeleiden naar elke gemeten maat.
 * Geeft { volume, afgeleiden: { key: ∂V/∂key } }.
 */
export function volumeMetAfgeleiden(vorm, m) {
  switch (vorm) {
    case 'kegel': {
      const { d, h } = m;
      return {
        volume: volumeKegel(d, h),
        afgeleiden: { d: (Math.PI * d * h) / 6, h: (Math.PI * d * d) / 12 },
      };
    }
    case 'rug': {
      const { L, B, H } = m;
      return {
        volume: volumeRug(L, B, H),
        afgeleiden: {
          L: (B * H) / 2,
          B: (H * (L - 2 * B)) / 2 + (Math.PI * B * H) / 6,
          H: (B * (L - B)) / 2 + (Math.PI * B * B) / 12,
        },
      };
    }
    case 'afgeknotte-kegel': {
      // Gemeten worden diameters; intern R = D/2 en r = d/2.
      const { D, d, h } = m;
      return {
        volume: volumeAfgeknotteKegel(D / 2, d / 2, h),
        afgeleiden: {
          D: (Math.PI * h * (2 * D + d)) / 12,
          d: (Math.PI * h * (D + 2 * d)) / 12,
          h: (Math.PI * (D * D + D * d + d * d)) / 12,
        },
      };
    }
    case 'bunker': {
      const { Lo, Bo, Lb, Bb, h } = m;
      const som = Lo * Bo + Lb * Bb + (Lo + Lb) * (Bo + Bb);
      return {
        volume: volumeBunker(Lo, Bo, Lb, Bb, h),
        afgeleiden: {
          Lo: (h / 6) * (2 * Bo + Bb),
          Bo: (h / 6) * (2 * Lo + Lb),
          Lb: (h / 6) * (Bo + 2 * Bb),
          Bb: (h / 6) * (Lo + 2 * Lb),
          h: som / 6,
        },
      };
    }
    default:
      throw new Error(`Onbekende vorm: ${vorm}`);
  }
}

// ---------------------------------------------------------------------------
// Controle van de maten
// ---------------------------------------------------------------------------

/**
 * Controleert de maten van een vorm.
 * Geeft { ok, fouten: {key: tekst}, waarschuwingen: [tekst] }.
 * Een ontbrekende maat is geen fout, maar dan is ok = false.
 */
export function controleerMaten(vorm, maten) {
  const def = VORMEN[vorm];
  const fouten = {};
  const waarschuwingen = [];
  if (!def) return { ok: false, compleet: false, fouten: { vorm: 'Kies een vorm.' }, waarschuwingen };
  let compleet = true;
  for (const maat of def.maten) {
    const w = maten ? maten[maat.key] : undefined;
    if (w === null || w === undefined || w === '') {
      compleet = false;
      continue;
    }
    if (typeof w !== 'number' || !Number.isFinite(w)) {
      fouten[maat.key] = 'Vul een getal in, bijvoorbeeld 2,5.';
    } else if (w < 0) {
      fouten[maat.key] = 'Een maat kan niet negatief zijn.';
    } else if (w === 0 && !maat.boven) {
      fouten[maat.key] = 'Deze maat moet groter zijn dan 0.';
    } else if (w > 10000) {
      fouten[maat.key] = 'Deze maat is groter dan 10 km. Klopt de eenheid (meter)?';
    }
  }
  if (compleet && Object.keys(fouten).length === 0) {
    const m = maten;
    if (vorm === 'rug' && m.L < m.B) {
      fouten.L = 'De lengte moet minstens even groot zijn als de breedte, want de koppen tellen mee in de lengte.';
    }
    if (vorm === 'afgeknotte-kegel' && m.d > m.D) {
      waarschuwingen.push('De diameter boven is groter dan onder. Klopt dat?');
    }
    if (vorm === 'bunker' && (m.Lb > m.Lo || m.Bb > m.Bo)) {
      waarschuwingen.push('Een maat boven is groter dan onder. Klopt dat?');
    }
  }
  const geenFouten = Object.keys(fouten).length === 0;
  return { ok: compleet && geenFouten, compleet, fouten, waarschuwingen };
}

// ---------------------------------------------------------------------------
// Volume met marge
// ---------------------------------------------------------------------------

/**
 * Neemt bij een andere vorm de maten over die hetzelfde betekenen.
 * Let op: bij de kegel is d de diameter onder, bij de afgeknotte kegel de diameter boven.
 */
const MAAT_BETEKENIS = {
  kegel: { d: 'breedte-onder', h: 'hoogte' },
  rug: { L: 'lengte-onder', B: 'breedte-onder', H: 'hoogte' },
  'afgeknotte-kegel': { D: 'breedte-onder', d: 'breedte-boven', h: 'hoogte' },
  bunker: { Lo: 'lengte-onder', Bo: 'breedte-onder', Lb: 'lengte-boven', Bb: 'breedte-boven', h: 'hoogte' },
};

export function zetMatenOm(vanVorm, naarVorm, maten, geldig = (w) => typeof w === 'number') {
  const waarden = {};
  for (const [key, betekenis] of Object.entries(MAAT_BETEKENIS[vanVorm] || {})) {
    if (maten && geldig(maten[key])) waarden[betekenis] = maten[key];
  }
  const nieuw = {};
  for (const [key, betekenis] of Object.entries(MAAT_BETEKENIS[naarVorm] || {})) {
    if (betekenis in waarden) nieuw[key] = waarden[betekenis];
  }
  return nieuw;
}

/**
 * Berekent volume en marge voor methode A.
 * sigmaMeet: meetonzekerheid per maat via afgeleiden; sigmaVorm: vormafwijking × V.
 * Beide kwadratisch opgeteld. `maatSigma` geeft per maat een eigen onzekerheid
 * (uit een foto of de kantelsensor); die vervangt dan de gewone meetonzekerheid.
 */
export function berekenVolume(vorm, maten, { meetOnzekerheid, vormAfwijking, maatSigma } = STANDAARD_INSTELLINGEN) {
  const controle = controleerMaten(vorm, maten);
  if (!controle.ok) return { ...controle, volume: null, sigma: null, sigmaMeet: null, sigmaVorm: null };
  const { volume, afgeleiden } = volumeMetAfgeleiden(vorm, maten);
  const s = Number.isFinite(meetOnzekerheid) && meetOnzekerheid >= 0 ? meetOnzekerheid : 0;
  const f = Number.isFinite(vormAfwijking) && vormAfwijking >= 0 ? vormAfwijking : 0;
  let som = 0;
  for (const key of Object.keys(afgeleiden)) {
    const eigen = maatSigma ? maatSigma[key] : undefined;
    const sKey = typeof eigen === 'number' && Number.isFinite(eigen) && eigen >= 0 ? eigen : s;
    som += (afgeleiden[key] * sKey) ** 2;
  }
  const sigmaMeet = Math.sqrt(som);
  const sigmaVorm = f * volume;
  const sigma = Math.sqrt(sigmaMeet ** 2 + sigmaVorm ** 2);
  return { ...controle, volume, sigma, sigmaMeet, sigmaVorm };
}

/**
 * Volledig resultaat van een hoop: volume, marge, gewicht.
 * Een hoop bevat: vorm, maten, dichtheid, meetOnzekerheid, vormAfwijking.
 */
export function berekenHoop(hoop, standaard = STANDAARD_INSTELLINGEN) {
  const opties = {
    meetOnzekerheid: getalOf(hoop.meetOnzekerheid, standaard.meetOnzekerheid),
    vormAfwijking: getalOf(hoop.vormAfwijking, standaard.vormAfwijking),
  };
  const r = hoop.volumeBron === 'scan'
    ? scanResultaat(hoop)
    : berekenVolume(hoop.vorm, hoop.maten || {}, { ...opties, maatSigma: gemetenSigma(hoop) });
  const rho = Number.isFinite(hoop.dichtheid) && hoop.dichtheid > 0 ? hoop.dichtheid : null;
  const ton = r.volume !== null && rho !== null ? r.volume * rho : null;
  const sigmaTon = r.sigma !== null && rho !== null ? r.sigma * rho : null;
  return { ...r, ...opties, dichtheid: rho, ton, sigmaTon };
}

/**
 * Totaal van meerdere hopen. Marges worden als onafhankelijk opgeteld
 * (wortel uit de som van de kwadraten). Hopen zonder geldig resultaat tellen niet mee.
 */
export function totaalHopen(resultaten) {
  let volume = 0;
  let varV = 0;
  let ton = 0;
  let varT = 0;
  let geteld = 0;
  let zonderTon = 0;
  for (const r of resultaten) {
    if (!r || r.volume === null) continue;
    geteld += 1;
    volume += r.volume;
    varV += (r.sigma || 0) ** 2;
    if (r.ton !== null) {
      ton += r.ton;
      varT += (r.sigmaTon || 0) ** 2;
    } else {
      zonderTon += 1;
    }
  }
  return { geteld, volume, sigma: Math.sqrt(varV), ton, sigmaTon: Math.sqrt(varT), zonderTon };
}

/** Volume uit de bewaarde uitkomst van de scan (methode D). */
function scanResultaat(hoop) {
  const u = hoop.scan && hoop.scan.uitkomst;
  const geldig = u && Number.isFinite(u.volume) && u.volume >= 0 && Number.isFinite(u.sigma) && u.sigma >= 0;
  return {
    ok: Boolean(geldig),
    compleet: Boolean(geldig),
    fouten: {},
    waarschuwingen: [],
    volume: geldig ? u.volume : null,
    sigma: geldig ? u.sigma : null,
    sigmaMeet: null,
    sigmaVorm: null,
  };
}

/** Eigen onzekerheid alleen voor maten die echt uit een foto of de kantelsensor komen. */
function gemetenSigma(hoop) {
  const uit = {};
  const bron = hoop.matenBron || {};
  const sigma = hoop.maatSigma || {};
  for (const key of Object.keys(bron)) {
    if ((bron[key] === 'foto' || bron[key] === 'kantel') && typeof sigma[key] === 'number') uit[key] = sigma[key];
  }
  return uit;
}

function getalOf(waarde, standaard) {
  return typeof waarde === 'number' && Number.isFinite(waarde) && waarde >= 0 ? waarde : standaard;
}

// ---------------------------------------------------------------------------
// Fase 2: meten met de telefoon (methode B: foto, methode C: kantelsensor)
// ---------------------------------------------------------------------------

/** Waar een maat vandaan komt. */
export const BRONNEN = Object.freeze(['hand', 'foto', 'kantel']);

/** Vaste onzekerheid per fotomaat (perspectief, lensvervorming): 3%. */
export const FOTO_FOUT = 0.03;
/** Onzekerheid van de kantelsensor in graden. */
export const HOEK_ONZEKERHEID = 1;
/** Zo precies zet een vinger een punt, in schermpixels. */
export const KLIK_SCHERMPIXELS = 3;
/** Namen van de punten op een foto. */
export const FOTO_PUNTEN = Object.freeze(['refA', 'refB', 'basisA', 'basisB', 'top', 'bovenA', 'bovenB']);

const RAD = Math.PI / 180;

/** De maat van een vorm met een bepaalde betekenis, bijv. de hoogte: 'h' of 'H'. */
export function sleutelVoor(vorm, betekenis) {
  for (const [key, b] of Object.entries(MAAT_BETEKENIS[vorm] || {})) if (b === betekenis) return key;
  return null;
}

export function hoogteSleutel(vorm) {
  return sleutelVoor(vorm, 'hoogte');
}

/** Welke maat de voetlijn op de foto kan zijn: breedte en/of lengte onder. */
export function fotoBasisKeuzes(vorm) {
  const def = VORMEN[vorm];
  if (!def) return [];
  return def.maten
    .filter((m) => ['breedte-onder', 'lengte-onder'].includes(MAAT_BETEKENIS[vorm][m.key]))
    .map((m) => ({ key: m.key, label: m.label }));
}

/** De bijbehorende maat boven (alleen bij een vlakke top), of null. */
export function fotoBovenSleutel(vorm, basisKey) {
  const b = (MAAT_BETEKENIS[vorm] || {})[basisKey];
  if (b === 'breedte-onder') return sleutelVoor(vorm, 'breedte-boven');
  if (b === 'lengte-onder') return sleutelVoor(vorm, 'lengte-boven');
  return null;
}

function isPunt(p) {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

/** Afstand tussen twee punten {x, y}. */
export function afstand(p, q) {
  return Math.hypot(q.x - p.x, q.y - p.y);
}

/** Loodrechte afstand van punt p tot de lijn door a en b. */
export function afstandTotLijn(p, a, b) {
  const l = afstand(a, b);
  if (l === 0) return afstand(p, a);
  return Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / l;
}

function klik(p) {
  return Number.isFinite(p.s) && p.s >= 0 ? p.s : 0;
}

/**
 * Methode B: maten uit een foto met een referentie van bekende lengte.
 * punten: { refA, refB, basisA, basisB, top, bovenA, bovenB }, elk { x, y, s }
 * in fotopixels; s = onzekerheid van de klikpositie (fotopixels).
 * Geeft { schaal (m per pixel), basis, hoogte, boven, fouten }, waarbij elke
 * maat { waarde, sigma } is of null. Marge per maat: 3% plus de klikonzekerheid
 * van de maat zelf en van de referentie, kwadratisch opgeteld.
 */
export function fotoMeting({ punten = {}, refLengte } = {}) {
  const fouten = [];
  const p = punten || {};
  const uit = { schaal: null, basis: null, hoogte: null, boven: null, fouten };
  if (!isPunt(p.refA) || !isPunt(p.refB)) return uit;
  if (!(typeof refLengte === 'number' && Number.isFinite(refLengte) && refLengte > 0)) {
    fouten.push('Vul de lengte van de referentie in.');
    return uit;
  }
  const pRef = afstand(p.refA, p.refB);
  if (pRef < 10) {
    fouten.push('De referentie is te kort op de foto. Zet de punten verder uit elkaar of zoom in.');
    return uit;
  }
  const schaal = refLengte / pRef;
  const relRef = Math.hypot(klik(p.refA), klik(p.refB)) / pRef;
  const maat = (pixels, sigmaPixels) => {
    if (!(pixels > 0)) return null;
    const waarde = pixels * schaal;
    const rel = Math.sqrt(FOTO_FOUT ** 2 + (sigmaPixels / pixels) ** 2 + relRef ** 2);
    return { waarde, sigma: waarde * rel, pixels };
  };
  uit.schaal = schaal;
  if (isPunt(p.basisA) && isPunt(p.basisB)) {
    uit.basis = maat(afstand(p.basisA, p.basisB), Math.hypot(klik(p.basisA), klik(p.basisB)));
    if (isPunt(p.top)) {
      const h = afstandTotLijn(p.top, p.basisA, p.basisB);
      uit.hoogte = maat(h, Math.hypot(klik(p.top), Math.max(klik(p.basisA), klik(p.basisB))));
    }
  }
  if (isPunt(p.bovenA) && isPunt(p.bovenB)) {
    uit.boven = maat(afstand(p.bovenA, p.bovenB), Math.hypot(klik(p.bovenA), klik(p.bovenB)));
  }
  return uit;
}

/**
 * Hoek van een kijkrichting met het horizontale vlak (graden, omhoog positief),
 * uit de oriëntatie van het toestel (beta en gamma in graden).
 * De draaiingen volgen de norm: Z-X'-Y''. De hoogtecomponent van een richting
 * (x, y, z) op het toestel is dan −cos β·sin γ·x + sin β·y + cos β·cos γ·z.
 * richting 'camera': camera achterop, kijkt van het scherm af (0, 0, −1).
 * richting 'rand': langs de bovenrand van het scherm zoals de gebruiker het ziet.
 * Die hangt af van de schermstand (schermHoek in graden, tegen de klok in, zoals
 * screen.orientation.angle): 0 → (0, 1, 0), 90 → (1, 0, 0), 180 → (0, −1, 0),
 * 270 (of −90) → (−1, 0, 0).
 */
export function hoekKijkrichting(beta, gamma, richting = 'camera', schermHoek = 0) {
  if (!Number.isFinite(beta)) return null;
  const b = beta * RAD;
  let z;
  if (richting === 'rand') {
    const stand = ((Math.round((Number.isFinite(schermHoek) ? schermHoek : 0) / 90) * 90) % 360 + 360) % 360;
    if (stand === 0) z = Math.sin(b);
    else if (stand === 180) z = -Math.sin(b);
    else {
      if (!Number.isFinite(gamma)) return null;
      const x = -Math.cos(b) * Math.sin(gamma * RAD); // hoogtecomponent van (1, 0, 0)
      z = stand === 90 ? x : -x;
    }
  } else {
    if (!Number.isFinite(gamma)) return null;
    z = -Math.cos(b) * Math.cos(gamma * RAD);
  }
  return Math.asin(Math.max(-1, Math.min(1, z))) / RAD;
}

/** Gemiddelde, spreiding (standaardafwijking) en standaardfout van een reeks hoeken. */
export function statistiek(waarden) {
  const lijst = (waarden || []).filter((w) => Number.isFinite(w));
  const n = lijst.length;
  if (n === 0) return { aantal: 0, gemiddeld: null, spreiding: null, standaardfout: null };
  const gemiddeld = lijst.reduce((a, b) => a + b, 0) / n;
  if (n === 1) return { aantal: 1, gemiddeld, spreiding: 0, standaardfout: null };
  const spreiding = Math.sqrt(lijst.reduce((a, w) => a + (w - gemiddeld) ** 2, 0) / (n - 1));
  return { aantal: n, gemiddeld, spreiding, standaardfout: spreiding / Math.sqrt(n) };
}

/** H = ooghoogte + D · tan(θ). */
export function hoogteUitHoek(hoek, afstandHorizontaal, ooghoogte) {
  return ooghoogte + afstandHorizontaal * Math.tan(hoek * RAD);
}

/**
 * Extra horizontale afstand van de voet van de hoop tot het punt recht onder
 * de top (of de rand van een vlakke top), uit de maten die al bekend zijn.
 * Geeft { waarde, uitleg } of null.
 */
export function extraAfstandSuggestie(vorm, maten) {
  const m = maten || {};
  const getal = (w) => typeof w === 'number' && Number.isFinite(w) && w > 0;
  if (vorm === 'kegel' && getal(m.d)) return { waarde: m.d / 2, uitleg: 'halve diameter onder' };
  if (vorm === 'rug' && getal(m.B)) return { waarde: m.B / 2, uitleg: 'halve breedte onder' };
  if (vorm === 'afgeknotte-kegel' && getal(m.D)) {
    const boven = typeof m.d === 'number' && m.d >= 0 && m.d < m.D ? m.d : 0;
    return { waarde: (m.D - boven) / 2, uitleg: boven > 0 ? '(diameter onder − diameter boven) / 2' : 'halve diameter onder' };
  }
  if (vorm === 'bunker' && getal(m.Bo)) {
    const boven = typeof m.Bb === 'number' && m.Bb >= 0 && m.Bb < m.Bo ? m.Bb : 0;
    return { waarde: (m.Bo - boven) / 2, uitleg: '(breedte onder − breedte boven) / 2, als je bij de lange zijde staat' };
  }
  return null;
}

/**
 * Methode C: hoogte uit meerdere hoekmetingen.
 * invoer: { hoeken: [graden], afstand (tot de voet), extra (voet → onder de top),
 *           sigmaAfstand, ooghoogte }
 * Marge: σH² = (D/cos²θ · σθ)² + (tan θ · σD)², met σθ = max(1°, standaardfout).
 */
export function kantelHoogte({ hoeken, afstand: d, extra = 0, sigmaAfstand = 0, ooghoogte } = {}) {
  const fouten = [];
  const waarschuwingen = [];
  const st = statistiek(hoeken);
  const getal = (w) => typeof w === 'number' && Number.isFinite(w);
  if (!getal(d) || d <= 0) fouten.push('Vul de afstand tot de voet van de hoop in.');
  if (!getal(extra) || extra < 0) fouten.push('De extra afstand kan niet negatief zijn.');
  if (!getal(ooghoogte) || ooghoogte < 0 || ooghoogte > 3) fouten.push('Vul een ooghoogte tussen 0 en 3 m in.');
  if (st.aantal === 0) fouten.push('Doe minstens één meting.');
  const uit = { ...st, D: null, hoogte: null, sigma: null, sigmaHoek: null, fouten, waarschuwingen };
  if (fouten.length > 0) return uit;
  const D = d + extra;
  const theta = st.gemiddeld;
  if (theta >= 80) {
    fouten.push('De hoek is te steil. Ga verder van de hoop af staan.');
    return uit;
  }
  const hoogte = hoogteUitHoek(theta, D, ooghoogte);
  if (!(hoogte > 0)) {
    fouten.push('De berekende hoogte is 0 of minder. Richt je op de top?');
    return uit;
  }
  const sigmaHoek = Math.max(HOEK_ONZEKERHEID, st.standaardfout ?? 0);
  const cos = Math.cos(theta * RAD);
  const sD = getal(sigmaAfstand) && sigmaAfstand >= 0 ? sigmaAfstand : 0;
  const sigma = Math.hypot((D / (cos * cos)) * sigmaHoek * RAD, Math.tan(theta * RAD) * sD);
  if (st.aantal >= 2 && st.spreiding > 2) waarschuwingen.push('De metingen lopen ver uiteen. Meet nog eens en houd de telefoon stil.');
  if (theta > 60) waarschuwingen.push('De hoek is steil. Ga verder weg staan voor een betrouwbaarder uitkomst.');
  return { ...uit, D, hoogte, sigma, sigmaHoek };
}

/** Welke methoden een hoop gebruikt: 'A', 'A+B', 'A+C', 'A+B+C', of 'D' (scan). */
export function methodeCode(hoop) {
  if (hoop && hoop.volumeBron === 'scan') return 'D';
  const bron = (hoop && hoop.matenBron) || {};
  const keys = (VORMEN[hoop && hoop.vorm] || { maten: [] }).maten.map((m) => m.key);
  const bronnen = new Set(keys.map((k) => bron[k]));
  return ['A', bronnen.has('foto') ? 'B' : null, bronnen.has('kantel') ? 'C' : null].filter(Boolean).join('+');
}

/** Uitgeschreven methode voor het rapport. */
export function methodeTekst(hoop) {
  const code = methodeCode(hoop);
  if (code === 'D') return 'D: volume uit een scan (puntenwolk)';
  const delen = ['A: vorm en maten'];
  if (code.includes('B')) delen.push('B: maten uit een foto met referentie');
  if (code.includes('C')) delen.push('C: hoogte met de kantelsensor');
  return delen.join('; ');
}

/** "uit foto, ± 0,33 m" */
export function bronTekst(bron, sigma) {
  const naam = bron === 'foto' ? 'uit foto' : bron === 'kantel' ? 'uit kantelsensor' : 'zelf ingevuld';
  return Number.isFinite(sigma) && bron !== 'hand' ? `${naam}, ± ${formatGetal(sigma, 2)} m` : naam;
}

// ---------------------------------------------------------------------------
// Fase 3: volume uit een scan (methode D)
// Assen: u en v liggen horizontaal, w wijst omhoog (rechtshandig). Het raster
// telt per cel het aantal punten en de som en kwadratensom van de hoogte.
// ---------------------------------------------------------------------------

export const ASSEN = Object.freeze(['X', 'Y', 'Z']);
/** Cellen die minder dan dit boven het basisvlak liggen, tellen niet mee (m). */
export const SCAN_DREMPEL = 0.05;
/** Meer cellen past niet goed in het geheugen van een telefoon. */
export const MAX_CELLEN = 1_000_000;
/** Gemiddeld zoveel punten per cel bij de automatische celgrootte. */
export const PUNTEN_PER_CEL = 8;
/** Grens voor de waarschuwing over aangevulde cellen. */
export const MAX_AANGEVULD = 0.2;

/**
 * Welke as omhoog wijst: de as met de kleinste spreiding. De richting volgt uit
 * de scheefheid: een hoop steekt boven de grond uit, dus de meeste punten liggen laag.
 * steekproef: [x0, y0, z0, x1, ...]. Geeft { as: 0|1|2, omgekeerd, spreiding: [sx, sy, sz] }.
 */
export function kiesAsOmhoog(steekproef) {
  const n = Math.floor((steekproef ? steekproef.length : 0) / 3);
  if (n < 3) return { as: 2, omgekeerd: false, spreiding: [0, 0, 0] };
  const gem = [0, 0, 0];
  for (let i = 0; i < n; i += 1) for (let k = 0; k < 3; k += 1) gem[k] += steekproef[i * 3 + k];
  for (let k = 0; k < 3; k += 1) gem[k] /= n;
  const m2 = [0, 0, 0];
  const m3 = [0, 0, 0];
  for (let i = 0; i < n; i += 1) {
    for (let k = 0; k < 3; k += 1) {
      const d = steekproef[i * 3 + k] - gem[k];
      m2[k] += d * d;
      m3[k] += d * d * d;
    }
  }
  const spreiding = m2.map((m) => Math.sqrt(m / n));
  let as = 2;
  for (const k of [1, 0]) if (spreiding[k] < spreiding[as]) as = k;
  return { as, omgekeerd: m3[as] < 0, spreiding };
}

/**
 * Van bestandsassen naar (u, v, w). Geeft indexen en tekens: u = su · p[iu], enz.
 * Rechtshandig, zodat het bovenaanzicht niet gespiegeld is.
 */
export function assen(as, omgekeerd = false) {
  const f = omgekeerd ? -1 : 1;
  if (as === 0) return { iu: 1, iv: 2, iw: 0, su: f, sv: 1, sw: f };
  if (as === 1) return { iu: 0, iv: 2, iw: 1, su: f, sv: -1, sw: f };
  return { iu: 0, iv: 1, iw: 2, su: f, sv: 1, sw: f };
}

/** Omhullende doos na het kiezen van de as en de schaal: { u: [min, max], v: [...], w: [...] }. */
export function doosNa(min, max, as, omgekeerd, schaal = 1) {
  const t = assen(as, omgekeerd);
  const bereik = (i, s) => {
    const a = min[i] * s * schaal;
    const b = max[i] * s * schaal;
    return [Math.min(a, b), Math.max(a, b)];
  };
  return { u: bereik(t.iu, t.su), v: bereik(t.iv, t.sv), w: bereik(t.iw, t.sw) };
}

const MOOI = [1, 2, 2.5, 5, 10];

/** Rondt een celgrootte af op 1, 2, 2,5 of 5 × 10ⁿ. */
export function mooieCel(c) {
  if (!(c > 0) || !Number.isFinite(c)) return 0.1;
  const basis = 10 ** Math.floor(Math.log10(c));
  let beste = 1;
  let verschil = Infinity;
  for (const m of MOOI) {
    const d = Math.abs(Math.log(c / (m * basis)));
    if (d < verschil) {
      verschil = d;
      beste = m;
    }
  }
  return Number((beste * basis).toPrecision(6));
}

function grotereCel(c) {
  const basis = 10 ** Math.floor(Math.log10(c) + 1e-9);
  const m = c / basis;
  const volgende = MOOI.find((r) => r > m * (1 + 1e-9)) || 10;
  return Number((volgende * basis).toPrecision(6));
}

/** Aantal cellen in een gebied van breedte × diepte. */
export function rasterAfmeting(breedte, diepte, cel) {
  const nx = Math.floor(Math.max(0, breedte) / cel) + 1;
  const ny = Math.floor(Math.max(0, diepte) / cel) + 1;
  return { nx, ny, cellen: nx * ny };
}

/** Maakt de cel groter tot het raster binnen MAX_CELLEN past; minstens 1 mm. */
export function begrensCel(cel, breedte, diepte) {
  let c = Number.isFinite(cel) && cel > 0 ? Math.max(cel, 0.001) : 0.1;
  for (let i = 0; i < 200 && rasterAfmeting(breedte, diepte, c).cellen > MAX_CELLEN; i += 1) c = grotereCel(c);
  return c;
}

/** Automatische celgrootte: gemiddeld PUNTEN_PER_CEL punten per cel, mooi afgerond. */
export function autoCelgrootte(aantal, breedte, diepte) {
  const opp = Math.max(breedte * diepte, 1e-6);
  return begrensCel(mooieCel(Math.sqrt((PUNTEN_PER_CEL * opp) / Math.max(1, aantal))), breedte, diepte);
}

/** Leeg raster. Hoogtes worden opgeslagen ten opzichte van w0. */
export function maakRaster({ u0, v0, w0 = 0, cel, nx, ny }) {
  const n = nx * ny;
  return { u0, v0, w0, cel, nx, ny, aantal: new Uint32Array(n), som: new Float64Array(n), som2: new Float64Array(n), punten: 0 };
}

/** Zet één punt in het raster. Geeft false als het buiten het raster valt. */
export function rasterVoegToe(r, u, v, w) {
  const i = Math.floor((u - r.u0) / r.cel);
  const j = Math.floor((v - r.v0) / r.cel);
  const z = w - r.w0;
  // !(i >= 0) vangt ook NaN af; een ongeldige hoogte zou de hele cel bederven.
  if (!(i >= 0 && j >= 0 && i < r.nx && j < r.ny) || !Number.isFinite(z)) return false;
  const k = j * r.nx + i;
  r.aantal[k] += 1;
  r.som[k] += z;
  r.som2[k] += z * z;
  r.punten += 1;
  return true;
}

/** Gemiddelde hoogte per cel (ten opzichte van w0); NaN voor lege cellen. */
export function celHoogtes(r) {
  const z = new Float64Array(r.nx * r.ny);
  for (let k = 0; k < z.length; k += 1) z[k] = r.aantal[k] > 0 ? r.som[k] / r.aantal[k] : NaN;
  return z;
}

/** Raster met cellen van dubbele grootte (2 × 2 samengevoegd), zelfde oorsprong. */
export function verdubbelCel(r) {
  const nx = Math.ceil(r.nx / 2);
  const ny = Math.ceil(r.ny / 2);
  const g = maakRaster({ u0: r.u0, v0: r.v0, w0: r.w0, cel: r.cel * 2, nx, ny });
  for (let j = 0; j < r.ny; j += 1) {
    for (let i = 0; i < r.nx; i += 1) {
      const k = j * r.nx + i;
      if (r.aantal[k] === 0) continue;
      const q = (j >> 1) * nx + (i >> 1);
      g.aantal[q] += r.aantal[k];
      g.som[q] += r.som[k];
      g.som2[q] += r.som2[k];
    }
  }
  g.punten = r.punten;
  return g;
}

/** Oppervlak van een omtrek [[u, v], ...] (m2), ook bij een holle vorm. */
export function omtrekOppervlak(p) {
  if (!Array.isArray(p) || p.length < 3) return 0;
  let s = 0;
  for (let i = 0; i < p.length; i += 1) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

/** Ligt (u, v) binnen de omtrek? (straalmethode) */
export function puntInOmtrek(u, v, p) {
  let binnen = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i, i += 1) {
    const a = p[i];
    const b = p[j];
    if ((a[1] > v) !== (b[1] > v) && u < ((b[0] - a[0]) * (v - a[1])) / (b[1] - a[1]) + a[0]) binnen = !binnen;
  }
  return binnen;
}

/** Kortste afstand van (u, v) tot de rand van de omtrek. */
export function afstandTotRand(u, v, p) {
  let beste = Infinity;
  for (let i = 0; i < p.length; i += 1) {
    beste = Math.min(beste, afstandTotLijnstuk(u, v, p[i], p[(i + 1) % p.length]));
  }
  return beste;
}

function afstandTotLijnstuk(u, v, a, b) {
  const du = b[0] - a[0];
  const dv = b[1] - a[1];
  const l2 = du * du + dv * dv;
  let t = l2 > 0 ? ((u - a[0]) * du + (v - a[1]) * dv) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(u - (a[0] + t * du), v - (a[1] + t * dv));
}

/** Cellen waarvan het middelpunt binnen de omtrek ligt (1 = binnen). */
export function binnenMasker(r, p) {
  const { nx, ny, cel, u0, v0 } = r;
  const masker = new Uint8Array(nx * ny);
  const snijpunten = [];
  for (let j = 0; j < ny; j += 1) {
    const v = v0 + (j + 0.5) * cel;
    snijpunten.length = 0;
    for (let a = 0, b = p.length - 1; a < p.length; b = a, a += 1) {
      const pa = p[a];
      const pb = p[b];
      if ((pa[1] > v) !== (pb[1] > v)) snijpunten.push(((pb[0] - pa[0]) * (v - pa[1])) / (pb[1] - pa[1]) + pa[0]);
    }
    snijpunten.sort((x, y) => x - y);
    for (let s = 0; s + 1 < snijpunten.length; s += 2) {
      // Middelpunt binnen: links ≤ u < rechts, gelijk aan puntInOmtrek.
      const van = Math.max(0, Math.ceil((snijpunten[s] - u0) / cel - 0.5));
      const tot = Math.min(nx - 1, Math.ceil((snijpunten[s + 1] - u0) / cel - 0.5) - 1);
      for (let i = van; i <= tot; i += 1) masker[j * nx + i] = 1;
    }
  }
  return masker;
}

/**
 * Vult lege cellen binnen de omtrek, golf voor golf, met het gemiddelde van de
 * gevulde buurcellen (8 buren). Ook cellen buiten de omtrek tellen als buur.
 * Wijzigt z. Geeft { aangevuld, leegOver }.
 */
export function vulLeeg(z, masker, nx, ny) {
  const nieuw = new Uint8Array(z.length); // 1 = staat al in de golf
  let golf = [];
  const buren = (k, fn) => {
    const i = k % nx;
    const j = (k - i) / nx;
    for (let dj = -1; dj <= 1; dj += 1) {
      const jj = j + dj;
      if (jj < 0 || jj >= ny) continue;
      for (let di = -1; di <= 1; di += 1) {
        const ii = i + di;
        if ((di === 0 && dj === 0) || ii < 0 || ii >= nx) continue;
        fn(jj * nx + ii);
      }
    }
  };
  for (let k = 0; k < z.length; k += 1) {
    if (masker[k] !== 1 || !Number.isNaN(z[k])) continue;
    let heeftBuur = false;
    buren(k, (q) => {
      if (!Number.isNaN(z[q])) heeftBuur = true;
    });
    if (heeftBuur) {
      golf.push(k);
      nieuw[k] = 1;
    }
  }
  let aangevuld = 0;
  while (golf.length > 0) {
    const waarden = golf.map((k) => {
      let s = 0;
      let n = 0;
      buren(k, (q) => {
        if (!Number.isNaN(z[q])) {
          s += z[q];
          n += 1;
        }
      });
      return n > 0 ? s / n : NaN;
    });
    golf.forEach((k, i) => {
      z[k] = waarden[i];
    });
    aangevuld += golf.length;
    const volgende = [];
    for (const k of golf) {
      buren(k, (q) => {
        if (masker[q] === 1 && nieuw[q] === 0 && Number.isNaN(z[q])) {
          nieuw[q] = 1;
          volgende.push(q);
        }
      });
    }
    golf = volgende;
  }
  let leegOver = 0;
  for (let k = 0; k < z.length; k += 1) if (masker[k] === 1 && Number.isNaN(z[k])) leegOver += 1;
  return { aangevuld, leegOver };
}

/**
 * Vlak z = a·u + b·v + c door de cellen (u, v ten opzichte van de rasteroorsprong),
 * gewogen met het aantal punten per cel (kleinste kwadraten). Geeft null als de
 * cellen op één lijn liggen.
 */
function fitVlakCellen(r, z, cellen) {
  let sw = 0;
  let su = 0;
  let sv = 0;
  let sz = 0;
  for (const k of cellen) {
    const n = r.aantal[k];
    const i = k % r.nx;
    const j = (k - i) / r.nx;
    sw += n;
    su += n * (i + 0.5) * r.cel;
    sv += n * (j + 0.5) * r.cel;
    sz += n * z[k];
  }
  if (sw === 0) return null;
  const mu = su / sw;
  const mv = sv / sw;
  const mz = sz / sw;
  let suu = 0;
  let suv = 0;
  let svv = 0;
  let suz = 0;
  let svz = 0;
  for (const k of cellen) {
    const n = r.aantal[k];
    const i = k % r.nx;
    const j = (k - i) / r.nx;
    const du = (i + 0.5) * r.cel - mu;
    const dv = (j + 0.5) * r.cel - mv;
    const dz = z[k] - mz;
    suu += n * du * du;
    suv += n * du * dv;
    svv += n * dv * dv;
    suz += n * du * dz;
    svz += n * dv * dz;
  }
  const det = suu * svv - suv * suv;
  if (!(det > 1e-12 * Math.max(suu * svv, 1e-30))) return null;
  const a = (suz * svv - svz * suv) / det;
  const b = (svz * suu - suz * suv) / det;
  return { a, b, c: mz - a * mu - b * mv };
}

function vlakHoogte(vlak, r, k) {
  const i = k % r.nx;
  const j = (k - i) / r.nx;
  return vlak.a * (i + 0.5) * r.cel + vlak.b * (j + 0.5) * r.cel + vlak.c;
}

/** RMS-afwijking van de punten in de cellen ten opzichte van het vlak (puntniveau). */
function rmsCellen(r, z, cellen, vlak) {
  let s = 0;
  let n = 0;
  for (const k of cellen) {
    const m = r.aantal[k];
    if (m === 0) continue;
    const binnenCel = Math.max(0, r.som2[k] - (r.som[k] * r.som[k]) / m);
    const d = z[k] - vlakHoogte(vlak, r, k);
    s += binnenCel + m * d * d;
    n += m;
  }
  return n > 0 ? Math.sqrt(s / n) : 0;
}

/** Som van (z − vlak) × celoppervlak over de cellen binnen de omtrek boven de drempel. */
function somVolume(r, z, masker, vlak, drempel) {
  const opp = r.cel * r.cel;
  let volume = 0;
  let tel = 0;
  let hoogste = 0;
  for (let k = 0; k < z.length; k += 1) {
    if (masker[k] !== 1 || Number.isNaN(z[k])) continue;
    const d = z[k] - vlakHoogte(vlak, r, k);
    if (d > drempel) {
      volume += d * opp;
      tel += 1;
      if (d > hoogste) hoogste = d;
    }
  }
  return { volume, oppervlak: tel * opp, hoogste };
}

/** Bovengrens van de band langs de binnenkant van de omtrek (m). */
export const BAND_MAX = 0.5;
/** Deel van de breedte van de omtrek (√oppervlak) dat de band hooguit beslaat. */
export const BAND_DEEL = 0.15;
/** Boven deze helling (%) waarschuwt de app dat het basisvlak erg schuin loopt. */
export const MAX_HELLING = 15;
/** Een cel met hooguit zoveel punten kan een losse uitschieter zijn. */
export const UITSCHIETER_PUNTEN = 2;
/** Zoveel moet een losse uitschieter minstens boven al zijn buren zweven (m); ook minstens 5 cellen. */
export const UITSCHIETER_HOOGTE = 0.1;

/**
 * Breedte van de band langs de binnenkant van de omtrek waarop het basisvlak wordt gefit:
 * 15% van de breedte van de omtrek (√oppervlak), hooguit 0,5 m en minstens 3 cellen.
 * Zonder oppervlak: 0,5 m (of 3 cellen). Bij een omtrek vanaf ongeveer 3,3 m breed is dat altijd 0,5 m.
 */
export function bandBreedte(cel, oppervlak) {
  const deel = Number.isFinite(oppervlak) && oppervlak > 0 ? BAND_DEEL * Math.sqrt(oppervlak) : BAND_MAX;
  return Math.max(3 * cel, Math.min(BAND_MAX, deel));
}

/**
 * Losse uitschieters: cellen met hooguit 2 punten die meer dan max(0,10 m; 5 cellen) boven
 * al hun gevulde buren zweven (minstens 3 buren). Ze worden leeg gemaakt (NaN in z), zodat ze
 * daarna net als lege cellen worden aangevuld. Geeft een masker (1 = uitschieter).
 */
export function wisUitschieters(r, z) {
  const { nx, ny } = r;
  const grens = Math.max(UITSCHIETER_HOOGTE, 5 * r.cel);
  const los = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const k = j * nx + i;
      const n = r.aantal[k];
      if (n === 0 || n > UITSCHIETER_PUNTEN) continue;
      let buren = 0;
      let hoogsteBuur = -Infinity;
      for (let dj = -1; dj <= 1; dj += 1) {
        const jj = j + dj;
        if (jj < 0 || jj >= ny) continue;
        for (let di = -1; di <= 1; di += 1) {
          const ii = i + di;
          if ((di === 0 && dj === 0) || ii < 0 || ii >= nx) continue;
          const q = jj * nx + ii;
          if (r.aantal[q] === 0) continue;
          buren += 1;
          if (z[q] > hoogsteBuur) hoogsteBuur = z[q];
        }
      }
      if (buren >= 3 && z[k] - hoogsteBuur > grens) los[k] = 1;
    }
  }
  for (let k = 0; k < los.length; k += 1) if (los[k] === 1) z[k] = NaN;
  return los;
}

/**
 * Oppervlak van de buitenkant van de hoop (m²), schuine en steile kanten meegeteld: de hoogtes
 * boven het basisvlak (0 als ze niet boven de drempel liggen of buiten de omtrek vallen) als twee
 * driehoeken per vierkant van 2 × 2 celmiddens. Alleen vierkanten met een cel boven de drempel tellen.
 */
function buitenOppervlak(r, z, masker, vlak, drempel) {
  const { nx, ny, cel } = r;
  const h = new Float64Array(nx * ny);
  for (let k = 0; k < h.length; k += 1) {
    if (masker[k] !== 1 || Number.isNaN(z[k])) continue;
    const d = z[k] - vlakHoogte(vlak, r, k);
    if (d > drempel) h[k] = d;
  }
  const c2 = cel * cel;
  let opp = 0;
  for (let j = 0; j + 1 < ny; j += 1) {
    for (let i = 0; i + 1 < nx; i += 1) {
      const k = j * nx + i;
      const a = h[k];
      const b = h[k + 1];
      const e = h[k + nx];
      const f = h[k + nx + 1];
      if (a === 0 && b === 0 && e === 0 && f === 0) continue;
      // Driehoeken (0,0)-(1,0)-(1,1) en (0,0)-(1,1)-(0,1).
      opp += 0.5 * cel * (Math.sqrt((b - a) ** 2 + (b - f) ** 2 + c2) + Math.sqrt((e - f) ** 2 + (e - a) ** 2 + c2));
    }
  }
  return opp;
}

/**
 * Volume uit een raster binnen een omtrek.
 * opties: { omtrek: [[u, v], ...] (wereldcoördinaten), basis: { soort: 'vlak' | 'horizontaal', hoogte },
 *           drempel }
 * Geeft { ok, fouten, waarschuwingen, volume, sigma, oppervlak, rms, helling (%), vlak: { a, b, c }
 * (c als absolute hoogte bij de rasteroorsprong), aangevuld (fractie), cellenBinnen, randCellen,
 * verworpen, dVcel, sigmaRms, hoogste, uitschieters (aantal cellen), buitenOppervlak (m²),
 * perCm (m³ die 1 cm verschuiving van de buitenkant scheelt) }.
 */
export function scanVolume(r, { omtrek, basis = { soort: 'vlak' }, drempel = SCAN_DREMPEL } = {}) {
  const nee = (tekst) => ({ ok: false, fouten: [tekst], waarschuwingen: [], volume: null, sigma: null });
  if (!r || !(r.cel > 0) || !(r.nx > 0) || !(r.ny > 0)) return nee('Er is nog geen scan ingelezen.');
  if (!Array.isArray(omtrek) || omtrek.length < 3) return nee('Zet ten minste drie punten rond de hoop.');
  if (!(omtrekOppervlak(omtrek) > 0)) return nee('De omtrek heeft geen oppervlak. Zet de punten rond de hoop.');
  const d = Number.isFinite(drempel) && drempel >= 0 ? drempel : SCAN_DREMPEL;
  const masker = binnenMasker(r, omtrek);
  let cellenBinnen = 0;
  let gemetenBinnen = 0;
  for (let k = 0; k < masker.length; k += 1) {
    if (masker[k] !== 1) continue;
    cellenBinnen += 1;
    if (r.aantal[k] > 0) gemetenBinnen += 1;
  }
  if (cellenBinnen === 0) return nee('De omtrek is kleiner dan één cel. Zet de punten verder uit elkaar of kies een kleinere cel.');
  if (gemetenBinnen === 0) return nee('Binnen de omtrek liggen geen punten van de scan.');
  const z = celHoogtes(r);
  const los = wisUitschieters(r, z);
  let uitschieters = 0;
  for (let k = 0; k < los.length; k += 1) if (los[k] === 1 && masker[k] === 1) uitschieters += 1;

  // Basisvlak uit de band langs de rand (alleen gemeten cellen, niet aangevulde of uitschieters).
  const band = bandBreedte(r.cel, omtrekOppervlak(omtrek));
  const randCellen = [];
  for (let k = 0; k < masker.length; k += 1) {
    if (masker[k] !== 1 || Number.isNaN(z[k])) continue;
    const i = k % r.nx;
    const j = (k - i) / r.nx;
    const u = r.u0 + (i + 0.5) * r.cel;
    const v = r.v0 + (j + 0.5) * r.cel;
    for (let s = 0; s < omtrek.length; s += 1) {
      if (afstandTotLijnstuk(u, v, omtrek[s], omtrek[(s + 1) % omtrek.length]) <= band) {
        randCellen.push(k);
        break;
      }
    }
  }
  if (randCellen.length < 3) return nee('Te weinig punten langs de rand van de omtrek. Zet de omtrek iets ruimer, op de grond rond de hoop.');

  let vlak;
  let actief = randCellen;
  if (basis && basis.soort === 'horizontaal') {
    if (!Number.isFinite(basis.hoogte)) return nee('Vul de hoogte van het horizontale vlak in.');
    vlak = { a: 0, b: 0, c: basis.hoogte - r.w0 };
  } else {
    vlak = fitVlakCellen(r, z, actief);
    if (!vlak) return nee('De punten langs de rand liggen op één lijn; zo is geen basisvlak te bepalen. Maak de omtrek ruimer.');
    for (let ronde = 0; ronde < 10; ronde += 1) {
      let s = 0;
      let n = 0;
      for (const k of actief) {
        const res = z[k] - vlakHoogte(vlak, r, k);
        s += r.aantal[k] * res * res;
        n += r.aantal[k];
      }
      const grens = Math.max(2 * Math.sqrt(s / n), 0.001);
      const over = actief.filter((k) => Math.abs(z[k] - vlakHoogte(vlak, r, k)) <= grens);
      if (over.length === actief.length || over.length < 3) break;
      const nieuw = fitVlakCellen(r, z, over);
      if (!nieuw) break;
      actief = over;
      vlak = nieuw;
    }
  }
  const rms = rmsCellen(r, z, actief, vlak);

  const { aangevuld, leegOver } = vulLeeg(z, masker, r.nx, r.ny);
  const fijn = somVolume(r, z, masker, vlak, d);
  const buiten = buitenOppervlak(r, z, masker, vlak, d);

  // Invloed van de celgrootte: hetzelfde met cellen van dubbele grootte.
  const grof = verdubbelCel(r);
  const maskerGrof = binnenMasker(grof, omtrek);
  const zGrof = celHoogtes(grof);
  wisUitschieters(grof, zGrof);
  vulLeeg(zGrof, maskerGrof, grof.nx, grof.ny);
  const vlakGrof = { a: vlak.a, b: vlak.b, c: vlak.c };
  const grofVolume = somVolume(grof, zGrof, maskerGrof, vlakGrof, d).volume;
  const dVcel = Math.abs(fijn.volume - grofVolume);

  const sigmaRms = fijn.oppervlak * rms;
  const sigma = Math.sqrt(sigmaRms ** 2 + dVcel ** 2);
  const waarschuwingen = [];
  const fractie = aangevuld / cellenBinnen;
  if (fractie > MAX_AANGEVULD) {
    waarschuwingen.push(`${formatGetal(fractie * 100, 0)}% van de cellen binnen de omtrek had geen punten en is aangevuld. Kies een grotere cel of controleer de scan.`);
  }
  if (leegOver > 0) waarschuwingen.push(`${leegOver} cel(len) binnen de omtrek konden niet worden aangevuld en tellen niet mee.`);
  if (fijn.volume === 0) waarschuwingen.push('Binnen de omtrek ligt niets boven het basisvlak. Staat de juiste as omhoog?');
  const helling = Math.hypot(vlak.a, vlak.b) * 100;
  if (!(basis && basis.soort === 'horizontaal') && helling > MAX_HELLING) {
    waarschuwingen.push(`Het basisvlak loopt erg schuin (${formatGetal(helling, 0)}%). Ligt de rand van de omtrek op de grond? Zet de omtrek iets ruimer.`);
  }
  return {
    ok: true,
    fouten: [],
    waarschuwingen,
    volume: fijn.volume,
    sigma,
    oppervlak: fijn.oppervlak,
    omtrekOppervlak: omtrekOppervlak(omtrek),
    hoogste: fijn.hoogste,
    rms,
    helling,
    uitschieters,
    buitenOppervlak: buiten,
    perCm: buiten * 0.01,
    vlak: { a: vlak.a, b: vlak.b, c: vlak.c + r.w0 },
    aangevuld: fractie,
    cellenBinnen,
    randCellen: randCellen.length,
    verworpen: randCellen.length - actief.length,
    dVcel,
    sigmaRms,
  };
}

/** Rechthoek om het hele raster, als omtrek "rondom alles". */
export function omtrekRondom(r) {
  const u1 = r.u0 + r.nx * r.cel;
  const v1 = r.v0 + r.ny * r.cel;
  return [[r.u0, r.v0], [u1, r.v0], [u1, v1], [r.u0, v1]];
}

// ---------------------------------------------------------------------------
// Omtrek voorstellen (fase 5): grond zoeken, stukken boven de grond, buitenlijn
// ---------------------------------------------------------------------------

/** Een cel hoort bij een voorwerp of hoop vanaf deze hoogte boven de grond (m), of 3 × de ruis van de grond. */
export const VOORSTEL_HOOGTE = 0.1;
/** Zoveel kandidaten geeft het voorstel hooguit. */
export const VOORSTEL_MAX = 5;
/** Een omtrek uit het voorstel heeft hooguit zoveel punten. */
export const VOORSTEL_PUNTEN = 20;
/** Kleinere stukken (in cellen) tellen niet als voorwerp. */
const VOORSTEL_MIN_CELLEN = 9;
/** Voor het grondvlak hooguit zoveel cellen, gelijkmatig gekozen. */
const GROND_CELLEN = 100000;

/**
 * Grondvlak over de hele scan, ook als er een hoop, muren of meubels in staan. Eerst zes keer
 * een vlak door het laagste deel (30%) van de cellen, daarna tot tien keer door de cellen die
 * dicht bij het vlak liggen (eerst binnen 0,10 m, daarna binnen 3σ en minstens 3 cm).
 * Gewogen met het aantal punten per cel. z: celhoogtes (NaN = leeg).
 * Geeft { vlak: { a, b, c } (zoals fitVlakCellen), rms (m, per cel) } of null.
 */
export function zoekGrond(r, z) {
  const alle = [];
  for (let k = 0; k < z.length; k += 1) if (!Number.isNaN(z[k])) alle.push(k);
  if (alle.length < 3) return null;
  const stap = Math.max(1, Math.ceil(alle.length / GROND_CELLEN));
  const cellen = stap === 1 ? alle : alle.filter((_, i) => i % stap === 0);
  let vlak = fitVlakCellen(r, z, cellen);
  if (!vlak) return null;
  const res = new Float64Array(cellen.length);
  const rest = () => {
    for (let i = 0; i < cellen.length; i += 1) res[i] = z[cellen[i]] - vlakHoogte(vlak, r, cellen[i]);
  };
  for (let ronde = 0; ronde < 6; ronde += 1) {
    rest();
    const gesorteerd = Float64Array.from(res).sort();
    const grens = gesorteerd[Math.floor(0.3 * (gesorteerd.length - 1))];
    const laag = cellen.filter((_, i) => res[i] <= grens);
    const nieuw = laag.length >= 3 ? fitVlakCellen(r, z, laag) : null;
    if (!nieuw) break;
    vlak = nieuw;
  }
  let grens = VOORSTEL_HOOGTE;
  let rms = 0;
  let vorige = -1;
  for (let ronde = 0; ronde < 10; ronde += 1) {
    rest();
    const dicht = cellen.filter((_, i) => Math.abs(res[i]) <= grens);
    if (dicht.length < 3) break;
    const nieuw = fitVlakCellen(r, z, dicht);
    if (!nieuw) break;
    vlak = nieuw;
    let s = 0;
    for (const k of dicht) s += (z[k] - vlakHoogte(vlak, r, k)) ** 2;
    rms = Math.sqrt(s / dicht.length);
    grens = Math.min(VOORSTEL_HOOGTE, Math.max(3 * rms, 0.03));
    if (dicht.length === vorige) break;
    vorige = dicht.length;
  }
  return { vlak, rms };
}

/** Convex omhulsel (tegen de klok in) van punten [[u, v], ...]. */
function omhulsel(punten) {
  const p = punten.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const kruis = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const onder = [];
  for (const q of p) {
    while (onder.length >= 2 && kruis(onder[onder.length - 2], onder[onder.length - 1], q) <= 0) onder.pop();
    onder.push(q);
  }
  const boven = [];
  for (let i = p.length - 1; i >= 0; i -= 1) {
    const q = p[i];
    while (boven.length >= 2 && kruis(boven[boven.length - 2], boven[boven.length - 1], q) <= 0) boven.pop();
    boven.push(q);
  }
  onder.pop();
  boven.pop();
  return onder.concat(boven);
}

/** Laat telkens het punt weg met de kleinste driehoek met zijn buren, tot er hooguit max punten over zijn. */
function vereenvoudig(p, max) {
  const q = p.slice();
  const opp = (a, b, c) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
  while (q.length > max) {
    let beste = 0;
    let kleinste = Infinity;
    for (let i = 0; i < q.length; i += 1) {
      const a = opp(q[(i - 1 + q.length) % q.length], q[i], q[(i + 1) % q.length]);
      if (a < kleinste) {
        kleinste = a;
        beste = i;
      }
    }
    q.splice(beste, 1);
  }
  return q;
}

/** Hoe ver punten hooguit buiten een convexe veelhoek (tegen de klok in) liggen, gemeten haaks op de zijden (m). */
function verstBuiten(punten, veelhoek) {
  let verst = 0;
  for (let i = 0; i < veelhoek.length; i += 1) {
    const a = veelhoek[i];
    const b = veelhoek[(i + 1) % veelhoek.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(l > 0)) continue;
    for (const q of punten) {
      const d = -((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / l;
      if (d > verst) verst = d;
    }
  }
  return verst;
}

/**
 * Omtrek m ruimer dan het omhulsel romp (16 punten rond elke hoek), met hooguit VOORSTEL_PUNTEN
 * punten. Vereenvoudigen snijdt de bochten af (bij een grote ronde hoop tientallen centimeters);
 * daarom komt de marge er zover bij als dat afsnijden reikt (tot vier keer), zodat de strook voor
 * het basisvlak op de grond blijft.
 */
function ruimeOmtrek(romp, m) {
  const rond = (marge) => {
    const ruim = [];
    for (const q of romp) {
      for (let s = 0; s < 16; s += 1) {
        const hoek = (s * Math.PI) / 8;
        ruim.push([q[0] + marge * Math.cos(hoek), q[1] + marge * Math.sin(hoek)]);
      }
    }
    return omhulsel(ruim);
  };
  const vol = rond(m);
  let omtrek = vereenvoudig(vol, VOORSTEL_PUNTEN);
  let extra = 0;
  for (let i = 0; i < 4; i += 1) {
    const af = verstBuiten(vol, omtrek);
    if (!(af > 0.001)) break;
    extra += af;
    omtrek = vereenvoudig(rond(m + extra), VOORSTEL_PUNTEN);
  }
  return omtrek;
}

/** Kleinste rechthoek om een convexe veelhoek (draaiend langs de zijden): { lang, kort }. */
function kleinsteRechthoek(h) {
  if (h.length < 3) return { lang: 0, kort: 0 };
  let beste = null;
  for (let i = 0; i < h.length; i += 1) {
    const a = h[i];
    const b = h[(i + 1) % h.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(l > 0)) continue;
    const cx = (b[0] - a[0]) / l;
    const cy = (b[1] - a[1]) / l;
    let s0 = Infinity;
    let s1 = -Infinity;
    let t0 = Infinity;
    let t1 = -Infinity;
    for (const q of h) {
      const s = q[0] * cx + q[1] * cy;
      const t = -q[0] * cy + q[1] * cx;
      s0 = Math.min(s0, s);
      s1 = Math.max(s1, s);
      t0 = Math.min(t0, t);
      t1 = Math.max(t1, t);
    }
    const opp = (s1 - s0) * (t1 - t0);
    if (!beste || opp < beste.opp) beste = { opp, x: s1 - s0, y: t1 - t0 };
  }
  return beste ? { lang: Math.max(beste.x, beste.y), kort: Math.min(beste.x, beste.y) } : { lang: 0, kort: 0 };
}

/**
 * Marge tussen een stuk en de voorgestelde omtrek (m): de band voor het basisvlak (die zelf
 * meeschaalt met de omtrek) plus ruimte voor uitgesmeerde randen (minstens 2 cellen of 0,10 m).
 * breedte: √oppervlak van het omhulsel van het stuk.
 */
export function voorstelMarge(cel, breedte) {
  const extra = Math.max(2 * cel, 0.1);
  let m = 0.3;
  for (let i = 0; i < 20; i += 1) m = bandBreedte(cel, (breedte + 2 * m) ** 2) + extra;
  return m;
}

/**
 * Middelpunt van de scan: de mediaan (per richting) van de grondcellen, gewogen met het aantal
 * punten (hooguit 100.000 gevulde cellen, gelijkmatig gekozen). Wie rondom een hoop loopt, scant
 * de grond rondom het dichtst. straal: de gewogen
 * mediaan van de afstand van de grondpunten tot dat middelpunt (minstens 2 cellen).
 */
function scanMidden(r, z, vlak, t) {
  let gevuld = 0;
  for (let k = 0; k < z.length; k += 1) if (!Number.isNaN(z[k])) gevuld += 1;
  const stap = Math.max(1, Math.ceil(gevuld / GROND_CELLEN));
  const u = [];
  const v = [];
  const w = [];
  let teller = 0;
  for (let k = 0; k < z.length; k += 1) {
    if (Number.isNaN(z[k])) continue;
    teller += 1;
    if (teller % stap !== 0 || Math.abs(z[k] - vlakHoogte(vlak, r, k)) > t) continue;
    const i = k % r.nx;
    const j = (k - i) / r.nx;
    u.push(r.u0 + (i + 0.5) * r.cel);
    v.push(r.v0 + (j + 0.5) * r.cel);
    w.push(r.aantal[k]);
  }
  const gewogenMediaan = (x) => {
    const volgorde = x.map((_, i) => i).sort((a, b) => x[a] - x[b]);
    let totaal = 0;
    for (const g of w) totaal += g;
    let som = 0;
    for (const i of volgorde) {
      som += w[i];
      if (som >= totaal / 2) return x[i];
    }
    return x.length ? x[volgorde[volgorde.length - 1]] : 0;
  };
  if (u.length === 0) return { u: r.u0 + (r.nx * r.cel) / 2, v: r.v0 + (r.ny * r.cel) / 2, straal: Math.max(r.nx, r.ny) * r.cel };
  const mu = gewogenMediaan(u);
  const mv = gewogenMediaan(v);
  const afstand = u.map((x, i) => Math.hypot(x - mu, v[i] - mv));
  return { u: mu, v: mv, straal: Math.max(2 * r.cel, gewogenMediaan(afstand)) };
}

/**
 * Stelt een omtrek voor: zoekt de grond, de stukken die minstens VOORSTEL_HOOGTE (of 3 × de ruis
 * van de grond) boven de grond uitsteken en aan elkaar grenzen (8 buren; kleine gaten tellen mee),
 * en kiest de stukken met de hoogste score: volume × compactheid (4π·oppervlak/omtrek², een muur
 * scoort laag) × (1 − 0,75 × het deel van de rand dat aan leegte of de rand van de scan grenst)
 * × centraal², met centraal = 1 / (1 + (afstand tot het middelpunt van de scan / straal)²).
 * Per kandidaat een omtrek: het convexe omhulsel van het stuk, ruimer gemaakt met voorstelMarge,
 * met hooguit VOORSTEL_PUNTEN punten (ruimeOmtrek).
 * Geeft { ok, fouten, kandidaten: [{ omtrek, midden: [u, v], lang, kort, hoogte, oppervlak, volume, score }],
 * grond: { helling (%), rms } }.
 */
export function stelOmtrekVoor(r) {
  const nee = (tekst) => ({ ok: false, fouten: [tekst], kandidaten: [], grond: null });
  if (!r || !(r.cel > 0) || !(r.nx > 0) || !(r.ny > 0)) return nee('Er is nog geen scan ingelezen.');
  const { nx, ny, cel } = r;
  const z = celHoogtes(r);
  wisUitschieters(r, z);
  const grond = zoekGrond(r, z);
  if (!grond) return nee('In deze scan is geen grond te vinden. Zet de omtrek zelf.');
  const t = Math.max(VOORSTEL_HOOGTE, 3 * grond.rms);
  const n = nx * ny;
  const midden = scanMidden(r, z, grond.vlak, t);
  const h = new Float64Array(n);
  const boven = new Uint8Array(n);
  for (let k = 0; k < n; k += 1) {
    if (Number.isNaN(z[k])) continue;
    h[k] = z[k] - vlakHoogte(grond.vlak, r, k);
    if (h[k] > t) boven[k] = 1;
  }
  // Kleine gaten in een voorwerp overbruggen: een lege cel met minstens 4 buren boven de grond telt mee.
  const gaten = [];
  for (let j = 0; j < ny; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const k = j * nx + i;
      if (!Number.isNaN(z[k])) continue;
      let tel = 0;
      for (let dj = -1; dj <= 1; dj += 1) {
        for (let di = -1; di <= 1; di += 1) {
          const ii = i + di;
          const jj = j + dj;
          if ((di || dj) && ii >= 0 && jj >= 0 && ii < nx && jj < ny && boven[jj * nx + ii] === 1) tel += 1;
        }
      }
      if (tel >= 4) gaten.push(k);
    }
  }
  for (const k of gaten) boven[k] = 1;

  // Stukken die aan elkaar grenzen (8 buren).
  const stuk = new Int32Array(n).fill(-1);
  const rij = new Int32Array(n);
  const kandidaten = [];
  let aantalStukken = 0;
  for (let s = 0; s < n; s += 1) {
    if (boven[s] !== 1 || stuk[s] >= 0) continue;
    const id = aantalStukken;
    aantalStukken += 1;
    let kop = 0;
    let staart = 0;
    rij[staart] = s;
    staart += 1;
    stuk[s] = id;
    while (kop < staart) {
      const k = rij[kop];
      kop += 1;
      const i = k % nx;
      const j = (k - i) / nx;
      for (let dj = -1; dj <= 1; dj += 1) {
        for (let di = -1; di <= 1; di += 1) {
          const ii = i + di;
          const jj = j + dj;
          if ((di || dj) && ii >= 0 && jj >= 0 && ii < nx && jj < ny) {
            const q = jj * nx + ii;
            if (boven[q] === 1 && stuk[q] < 0) {
              stuk[q] = id;
              rij[staart] = q;
              staart += 1;
            }
          }
        }
      }
    }
    if (staart < VOORSTEL_MIN_CELLEN) continue;
    // Maten, volume en rand van dit stuk.
    let volume = 0;
    let hoogte = 0;
    let su = 0;
    let sv = 0;
    let randen = 0;
    let leegRanden = 0;
    const hoeken = [];
    for (let x = 0; x < staart; x += 1) {
      const k = rij[x];
      const i = k % nx;
      const j = (k - i) / nx;
      su += r.u0 + (i + 0.5) * cel;
      sv += r.v0 + (j + 0.5) * cel;
      if (!Number.isNaN(z[k])) {
        volume += h[k] * cel * cel;
        if (h[k] > hoogte) hoogte = h[k];
      }
      let rand = false;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + di;
        const jj = j + dj;
        const binnen = ii >= 0 && jj >= 0 && ii < nx && jj < ny;
        if (binnen && stuk[jj * nx + ii] === id) continue;
        randen += 1;
        rand = true;
        if (!binnen || Number.isNaN(z[jj * nx + ii])) leegRanden += 1;
      }
      if (rand) {
        const u = r.u0 + i * cel;
        const v = r.v0 + j * cel;
        hoeken.push([u, v], [u + cel, v], [u + cel, v + cel], [u, v + cel]);
      }
    }
    if (!(volume > 0)) continue;
    const oppervlak = staart * cel * cel;
    const omtrekLengte = randen * cel;
    const compact = Math.min(1, (4 * Math.PI * oppervlak) / (omtrekLengte * omtrekLengte));
    const rand = leegRanden / randen;
    const afstand = Math.hypot(su / staart - midden.u, sv / staart - midden.v);
    const centraal = 1 / (1 + (afstand / midden.straal) ** 2);
    const score = volume * compact * (1 - 0.75 * rand) * centraal * centraal;
    kandidaten.push({ id, oppervlak, volume, hoogte, score, hoeken });
  }
  if (kandidaten.length === 0) {
    return { ok: false, fouten: ['Er steekt niets duidelijk boven de grond uit. Zet de omtrek zelf.'], kandidaten: [], grond: { helling: Math.hypot(grond.vlak.a, grond.vlak.b) * 100, rms: grond.rms } };
  }
  kandidaten.sort((a, b) => b.score - a.score || a.id - b.id);
  const uit = kandidaten.slice(0, VOORSTEL_MAX).map((k) => {
    const romp = omhulsel(k.hoeken);
    const maat = kleinsteRechthoek(romp);
    const omtrek = ruimeOmtrek(romp, voorstelMarge(cel, Math.sqrt(omtrekOppervlak(romp))));
    let su = 0;
    let sv = 0;
    for (const q of romp) {
      su += q[0];
      sv += q[1];
    }
    return {
      omtrek,
      midden: [su / romp.length, sv / romp.length],
      lang: maat.lang,
      kort: maat.kort,
      hoogte: k.hoogte,
      oppervlak: k.oppervlak,
      volume: k.volume,
      score: k.score,
    };
  });
  return { ok: true, fouten: [], kandidaten: uit, grond: { helling: Math.hypot(grond.vlak.a, grond.vlak.b) * 100, rms: grond.rms } };
}

/** Korte beschrijving voor CSV en rapport: "scan: hoop.las, cel 0,10 m". */
export function scanTekst(scan) {
  return `scan: ${scanDetail(scan)}`;
}

/** Waar de omtrek van een scan vandaan komt. */
export const OMTREK_BRONNEN = Object.freeze({
  voorstel: 'omtrek voorgesteld door de app',
  aangepast: 'omtrek voorgesteld en aangepast',
  zelf: 'omtrek zelf gezet',
  rondom: 'omtrek rondom alles',
});

/** Bestandsnaam en celgrootte van een scan, bijvoorbeeld "hoop.las, cel 0,10 m, omtrek zelf gezet". */
export function scanDetail(scan) {
  const naam = scan && typeof scan.bestand === 'string' && scan.bestand ? scan.bestand : 'scanbestand';
  const delen = [naam];
  if (scan && Number.isFinite(scan.cel)) delen.push(`cel ${formatGetal(scan.cel, scan.cel < 0.01 ? 3 : 2)} m`);
  if (scan && Object.prototype.hasOwnProperty.call(OMTREK_BRONNEN, scan.omtrekBron)) delen.push(OMTREK_BRONNEN[scan.omtrekBron]);
  return delen.join(', ');
}

/** Klein volume ook in liters: "= 72 liter" onder 1 m³, anders een lege tekst. */
export function literTekst(volume) {
  if (!Number.isFinite(volume) || volume <= 0 || volume >= 1) return '';
  return `= ${formatGetal(volume * 1000, 0)} liter`;
}

/** Een hoeveelheid bij een volume: onder 1 m³ in hele liters, anders in m³ met 1 decimaal. */
export function inhoudTekst(waarde, volume) {
  if (!Number.isFinite(waarde)) return '';
  return Number.isFinite(volume) && volume > 0 && volume < 1 ? `${formatGetal(waarde * 1000, 0)} liter` : `${formatGetal(waarde, 1)} m³`;
}

/** Marge bij een volume: onder 1 m³ in liters ("± 3 liter (indicatief)"), anders in m³. */
export function margeTekst(volume, sigma) {
  if (Number.isFinite(volume) && volume > 0 && volume < 1 && Number.isFinite(sigma)) return formatMarge(sigma * 1000, 'liter', 0);
  return formatMarge(sigma);
}

/** Gevoeligheid van een scanvolume: "Elke centimeter scheelt bij deze hoop ongeveer 0,34 m³." */
export function perCmTekst(perCm) {
  if (!Number.isFinite(perCm) || perCm <= 0) return '';
  const waarde = perCm < 1 ? `${formatGetal(perCm * 1000, 0)} liter` : `${formatGetal(perCm, 1)} m³`;
  return `Een telefoonscan kan de buitenkant een paar centimeter te ruim leggen. Elke centimeter scheelt bij deze hoop ongeveer ${waarde}.`;
}

// ---------------------------------------------------------------------------
// Getallen lezen en schrijven (nl-NL)
// ---------------------------------------------------------------------------

/**
 * Leest een getal zoals mensen het typen: "2,5", "2.5", "1.234,5", " 10 ".
 * Geeft null bij lege of ongeldige invoer.
 */
export function leesGetal(tekst) {
  if (typeof tekst === 'number') return Number.isFinite(tekst) ? tekst : null;
  if (typeof tekst !== 'string') return null;
  let t = tekst.replace(/[\s  ]/g, '').replace(/−/g, '-');
  if (t === '') return null;
  const heeftKomma = t.includes(',');
  const heeftPunt = t.includes('.');
  if (heeftKomma && heeftPunt) {
    // "1.234,5": punt = duizendtal, komma = decimaal
    if (t.lastIndexOf(',') < t.lastIndexOf('.')) return null;
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (heeftKomma) {
    if ((t.match(/,/g) || []).length > 1) return null;
    t = t.replace(',', '.');
  } else if (heeftPunt && (t.match(/\./g) || []).length > 1) {
    return null;
  }
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const formatters = new Map();
function formatter(min, max, groeperen) {
  const sleutel = `${min}-${max}-${groeperen}`;
  if (!formatters.has(sleutel)) {
    formatters.set(
      sleutel,
      new Intl.NumberFormat('nl-NL', {
        minimumFractionDigits: min,
        maximumFractionDigits: max,
        useGrouping: groeperen,
      }),
    );
  }
  return formatters.get(sleutel);
}

/** Getal in nl-NL notatie met vaste decimalen: 1234.5 → "1.234,5". */
export function formatGetal(x, decimalen = 1) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '–';
  return formatter(decimalen, decimalen, true).format(zonderMinNul(x, decimalen));
}

/** Voorkomt "-0,0" bij kleine negatieve getallen. */
function zonderMinNul(x, decimalen) {
  return Math.abs(x) < 0.5 * 10 ** -decimalen ? 0 : x;
}

/** Getal voor in een invoerveld: zonder duizendtallen, hooguit 3 decimalen, "2,5". */
export function formatInvoer(x) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '';
  return formatter(0, 3, false).format(x);
}

/** Getal voor CSV: geen duizendtallen, vaste decimalen, decimale komma. */
export function formatCsvGetal(x, decimalen = 2) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '';
  return zonderMinNul(x, decimalen).toFixed(decimalen).replace('.', ',');
}

/** "± 8,4 m³ (indicatief)" */
export function formatMarge(sigma, eenheid = 'm³', decimalen = 1) {
  if (sigma === null || !Number.isFinite(sigma)) return '';
  return `± ${formatGetal(sigma, decimalen)} ${eenheid} (indicatief)`;
}

// ---------------------------------------------------------------------------
// Datums
// ---------------------------------------------------------------------------

/** Datum als "JJJJ-MM-DD" in lokale tijd. */
export function datumIso(datum) {
  const j = datum.getFullYear();
  const m = String(datum.getMonth() + 1).padStart(2, '0');
  const d = String(datum.getDate()).padStart(2, '0');
  return `${j}-${m}-${d}`;
}

/** "2026-12-10" → "10-12-2026". Ongeldige invoer blijft leeg. */
export function formatDatum(iso) {
  if (typeof iso !== 'string') return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/**
 * Eén CSV-veld. Getallen krijgen een decimale komma; tekst wordt zo nodig
 * tussen aanhalingstekens gezet. Tekst die met = + - @ begint krijgt een
 * apostrof ervoor, zodat Excel er geen formule van maakt.
 * Een getal met eigen decimalen: { getal: 1.5, decimalen: 3 }.
 */
export function csvVeld(waarde) {
  if (waarde === null || waarde === undefined) return '';
  if (typeof waarde === 'number') return formatCsvGetal(waarde, 2);
  if (typeof waarde === 'object' && 'getal' in waarde) return formatCsvGetal(waarde.getal, waarde.decimalen ?? 2);
  let t = String(waarde);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  if (/[;"\r\n]/.test(t)) t = `"${t.replace(/"/g, '""')}"`;
  return t;
}

/** Complete CSV-tekst met BOM, puntkomma's en Windows-regeleinden. */
export function maakCsv(rijen) {
  return '﻿' + rijen.map((rij) => rij.map(csvVeld).join(';')).join('\r\n') + '\r\n';
}

/** Tekst die veilig als bestandsnaam kan dienen. */
export function veiligeBestandsnaam(naam, standaard = 'hoopmeter') {
  const t = String(naam ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._ -]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/^[.-]+/, '')
    .slice(0, 60);
  return t || standaard;
}

/** Korte beschrijving van de maten: "d 10,00 m, h 3,00 m (foto)". */
export function matenTekst(vorm, maten, bronnen = null) {
  const def = VORMEN[vorm];
  if (!def) return '';
  return def.maten
    .map((m) => {
      const w = maten ? maten[m.key] : null;
      const bron = bronnen ? bronnen[m.key] : null;
      const extra = bron === 'foto' ? ' (foto)' : bron === 'kantel' ? ' (kantelsensor)' : '';
      return `${m.symbool} ${typeof w === 'number' ? formatGetal(w, 2) : '?'} m${extra}`;
    })
    .join(', ');
}

// ---------------------------------------------------------------------------
// Back-up controleren
// ---------------------------------------------------------------------------

export const BACKUP_FORMAAT = 3;
const MAX = {
  projecten: 2000, hopen: 50000, materialen: 500, naam: 200, tekst: 5000, id: 100,
  fotos: 5000, fotoTekens: 20_000_000, fotoPixels: 8192, hoeken: 50, omtrek: 500, coord: 1e9,
};
const FOTO_TYPES = ['image/jpeg', 'image/png'];

/**
 * Controleert een ingelezen back-up en geeft een schone kopie terug met alleen
 * bekende velden. Leest formaat 1 (fase 1), 2 (met foto's en metingen) en 3 (met scans).
 * Geeft { ok, fouten: [tekst], waarschuwingen: [tekst], data }.
 */
export function controleerBackup(invoer) {
  const fouten = [];
  const waarschuwingen = [];
  const nee = (tekst) => ({ ok: false, fouten: [tekst], waarschuwingen, data: null });
  if (!invoer || typeof invoer !== 'object' || Array.isArray(invoer)) return nee('Dit is geen Hoopmeter-back-up.');
  if (invoer.app !== 'hoopmeter') return nee('Dit is geen Hoopmeter-back-up.');
  if (![1, 2, 3].includes(invoer.formaat)) {
    return nee(`Deze back-up heeft formaat ${String(invoer.formaat).slice(0, 10)}; deze versie van de app leest formaat 1 tot en met ${BACKUP_FORMAAT}.`);
  }
  for (const lijst of ['projecten', 'hopen', 'materialen']) {
    if (!Array.isArray(invoer[lijst])) return nee(`Het onderdeel "${lijst}" ontbreekt of is ongeldig.`);
    if (invoer[lijst].length > MAX[lijst]) return nee(`Te veel ${lijst} in de back-up.`);
  }

  const tekst = (w, max) => (typeof w === 'string' ? w.slice(0, max) : '');
  const id = (w) => (typeof w === 'string' && w.length > 0 && w.length <= MAX.id ? w : null);
  const getal = (w) => (typeof w === 'number' && Number.isFinite(w) ? w : null);
  const datum = (w) => (typeof w === 'string' && /^\d{4}-\d{2}-\d{2}/.test(w) ? w.slice(0, 30) : '');
  const obj = (w) => (w && typeof w === 'object' && !Array.isArray(w) ? w : null);

  // Foto's en hoogtekaarten (vanaf formaat 2). Een ongeldige foto wordt overgeslagen.
  const fotos = [];
  const fotoMaten = new Map();
  const fotoLijst = invoer.formaat >= 2 && Array.isArray(invoer.fotos) ? invoer.fotos : [];
  if (fotoLijst.length > MAX.fotos) return nee("Te veel foto's in de back-up.");
  let fotosOvergeslagen = 0;
  for (const f of fotoLijst) {
    const fid = id(f && f.id);
    const breedte = getal(f && f.breedte);
    const hoogte = getal(f && f.hoogte);
    const data = f && f.data;
    const geldig = fid && !fotoMaten.has(fid) && FOTO_TYPES.includes(f.type)
      && Number.isInteger(breedte) && breedte > 0 && breedte <= MAX.fotoPixels
      && Number.isInteger(hoogte) && hoogte > 0 && hoogte <= MAX.fotoPixels
      && typeof data === 'string' && data.length > 0 && data.length <= MAX.fotoTekens && data.length % 4 === 0
      && /^[A-Za-z0-9+/]+={0,2}$/.test(data);
    if (!geldig) {
      fotosOvergeslagen += 1;
      continue;
    }
    fotoMaten.set(fid, { breedte, hoogte });
    fotos.push({ id: fid, type: f.type, breedte, hoogte, data });
  }
  if (fotosOvergeslagen > 0) waarschuwingen.push(`${fotosOvergeslagen} foto('s) waren ongeldig en zijn overgeslagen.`);
  const gebruikteFotos = new Set();

  const projecten = [];
  const projectIds = new Set();
  invoer.projecten.forEach((p, i) => {
    const pid = id(p && p.id);
    if (!pid || projectIds.has(pid)) {
      fouten.push(`Project ${i + 1} heeft geen geldige of unieke sleutel.`);
      return;
    }
    projectIds.add(pid);
    projecten.push({
      id: pid,
      naam: tekst(p.naam, MAX.naam) || 'Project zonder naam',
      locatie: tekst(p.locatie, MAX.naam),
      notities: tekst(p.notities, MAX.tekst),
      aangemaakt: datum(p.aangemaakt),
      gewijzigd: datum(p.gewijzigd),
    });
  });

  const hopen = [];
  const hoopIds = new Set();
  invoer.hopen.forEach((h, i) => {
    const hid = id(h && h.id);
    if (!hid || hoopIds.has(hid)) {
      fouten.push(`Hoop ${i + 1} heeft geen geldige of unieke sleutel.`);
      return;
    }
    if (!projectIds.has(h.projectId)) {
      fouten.push(`Hoop ${i + 1} hoort bij een project dat niet in de back-up staat.`);
      return;
    }
    hoopIds.add(hid);
    const vorm = VORMEN[h.vorm] ? h.vorm : 'kegel';
    const maten = {};
    for (const m of VORMEN[vorm].maten) {
      maten[m.key] = h.maten && typeof h.maten === 'object' ? getal(h.maten[m.key]) : null;
    }
    const keys = VORMEN[vorm].maten.map((m) => m.key);
    const matenBron = {};
    const maatSigma = {};
    const bronIn = obj(h.matenBron) || {};
    const sigmaIn = obj(h.maatSigma) || {};
    for (const key of keys) {
      if (BRONNEN.includes(bronIn[key]) && bronIn[key] !== 'hand') {
        const sg = binnen(nietNegatief(getal(sigmaIn[key])), 1000);
        if (sg !== null) {
          matenBron[key] = bronIn[key];
          maatSigma[key] = sg;
        }
      }
    }
    let foto = null;
    const fIn = obj(h.foto);
    if (fIn && fotoMaten.has(fIn.fotoId) && !gebruikteFotos.has(fIn.fotoId)) {
      const afm = fotoMaten.get(fIn.fotoId);
      const punten = {};
      const pIn = obj(fIn.punten) || {};
      for (const naam of FOTO_PUNTEN) {
        const pt = obj(pIn[naam]);
        if (!pt) continue;
        const x = getal(pt.x);
        const y = getal(pt.y);
        const ps = binnen(nietNegatief(getal(pt.s)), 1000);
        if (x !== null && y !== null && x >= 0 && y >= 0 && x <= afm.breedte && y <= afm.hoogte) punten[naam] = { x, y, s: ps ?? 0 };
      }
      const keuzes = fotoBasisKeuzes(vorm).map((k) => k.key);
      gebruikteFotos.add(fIn.fotoId);
      foto = {
        fotoId: fIn.fotoId,
        basisMaat: keuzes.includes(fIn.basisMaat) ? fIn.basisMaat : (keuzes[0] || null),
        refLengte: binnen(positief(getal(fIn.refLengte)), 1000),
        punten,
      };
    } else if (fIn && fIn.fotoId !== undefined && fIn.fotoId !== null) {
      waarschuwingen.push(`Bij hoop ${i + 1} ontbrak de foto; de gezette punten zijn weggelaten.`);
    }
    let kantel = null;
    const kIn = obj(h.kantel);
    if (kIn) {
      const hoeken = (Array.isArray(kIn.hoeken) ? kIn.hoeken : [])
        .slice(0, MAX.hoeken).map(getal).filter((w) => w !== null && Math.abs(w) < 90);
      kantel = {
        afstand: binnen(positief(getal(kIn.afstand)), 1000),
        extra: binnen(nietNegatief(getal(kIn.extra)), 1000),
        sigmaAfstand: binnen(nietNegatief(getal(kIn.sigmaAfstand)), 100),
        ooghoogte: binnen(nietNegatief(getal(kIn.ooghoogte)), 3),
        richting: kIn.richting === 'rand' ? 'rand' : 'camera',
        hoeken,
      };
    }
    const scan = scanUitBackup(obj(h.scan), { tekst, getal, datum, obj, fotoMaten, gebruikteFotos });
    let gps = null;
    if (h.gps && typeof h.gps === 'object') {
      const lat = getal(h.gps.lat);
      const lon = getal(h.gps.lon);
      if (lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        gps = { lat, lon, nauwkeurigheid: getal(h.gps.nauwkeurigheid), tijd: datum(h.gps.tijd) };
      }
    }
    hopen.push({
      id: hid,
      projectId: h.projectId,
      naam: tekst(h.naam, MAX.naam) || 'Hoop',
      materiaalId: id(h.materiaalId),
      materiaalNaam: tekst(h.materiaalNaam, MAX.naam),
      dichtheid: binnen(positief(getal(h.dichtheid)), 25),
      datum: datum(h.datum),
      locatie: tekst(h.locatie, MAX.naam),
      gps,
      notities: tekst(h.notities, MAX.tekst),
      vorm,
      maten,
      matenBron,
      maatSigma,
      foto,
      kantel,
      scan,
      volumeBron: h.volumeBron === 'scan' && scan && scan.uitkomst ? 'scan' : 'vorm',
      meetOnzekerheid: binnen(nietNegatief(getal(h.meetOnzekerheid)), 10),
      vormAfwijking: binnen(nietNegatief(getal(h.vormAfwijking)), 1),
      volgorde: getal(h.volgorde) ?? i,
      aangemaakt: datum(h.aangemaakt),
      gewijzigd: datum(h.gewijzigd),
    });
  });

  const materialen = [];
  const materiaalIds = new Set();
  invoer.materialen.forEach((m, i) => {
    const mid = id(m && m.id);
    const rho = binnen(positief(getal(m && m.dichtheid)), 25);
    if (!mid || materiaalIds.has(mid) || rho === null) {
      fouten.push(`Materiaal ${i + 1} is ongeldig.`);
      return;
    }
    materiaalIds.add(mid);
    materialen.push({ id: mid, naam: tekst(m.naam, MAX.naam) || 'Materiaal', dichtheid: rho, volgorde: getal(m.volgorde) ?? i });
  });

  const inst = invoer.instellingen && typeof invoer.instellingen === 'object' ? invoer.instellingen : {};
  const instellingen = {
    meetOnzekerheid: binnen(nietNegatief(getal(inst.meetOnzekerheid)), 10) ?? STANDAARD_INSTELLINGEN.meetOnzekerheid,
    vormAfwijking: binnen(nietNegatief(getal(inst.vormAfwijking)), 1) ?? STANDAARD_INSTELLINGEN.vormAfwijking,
    ooghoogte: binnen(nietNegatief(getal(inst.ooghoogte)), 3) ?? STANDAARD_INSTELLINGEN.ooghoogte,
  };

  if (fouten.length > 0) return { ok: false, fouten: fouten.slice(0, 10), waarschuwingen, data: null };
  // Alleen foto's bewaren die bij een hoop horen.
  const nodig = fotos.filter((f) => gebruikteFotos.has(f.id));
  return { ok: true, fouten: [], waarschuwingen, data: { projecten, hopen, materialen, instellingen, fotos: nodig } };
}

/** Scangegevens uit een back-up: alleen bekende velden met redelijke waarden. */
function scanUitBackup(sIn, { tekst, getal, datum, obj, fotoMaten, gebruikteFotos }) {
  if (!sIn) return null;
  const coord = (w) => (w !== null && Math.abs(w) < MAX.coord ? w : null);
  const omtrek = (Array.isArray(sIn.omtrek) ? sIn.omtrek : [])
    .slice(0, MAX.omtrek)
    .map((pt) => (Array.isArray(pt) && pt.length === 2 ? [coord(getal(pt[0])), coord(getal(pt[1]))] : null))
    .filter((pt) => pt && pt[0] !== null && pt[1] !== null);
  const bIn = obj(sIn.basis) || {};
  const uIn = obj(sIn.uitkomst);
  let uitkomst = null;
  if (uIn) {
    const volume = binnen(nietNegatief(getal(uIn.volume)), MAX.coord);
    const sigma = binnen(nietNegatief(getal(uIn.sigma)), MAX.coord);
    if (volume !== null && sigma !== null) {
      const vIn = obj(uIn.vlak) || {};
      uitkomst = {
        volume,
        sigma,
        oppervlak: binnen(nietNegatief(getal(uIn.oppervlak)), MAX.coord),
        rms: binnen(nietNegatief(getal(uIn.rms)), 1000),
        helling: binnen(nietNegatief(getal(uIn.helling)), 1e6),
        aangevuld: binnen(nietNegatief(getal(uIn.aangevuld)), 1),
        cellenBinnen: Number.isInteger(uIn.cellenBinnen) && uIn.cellenBinnen >= 0 ? uIn.cellenBinnen : null,
        dVcel: binnen(nietNegatief(getal(uIn.dVcel)), MAX.coord),
        sigmaRms: binnen(nietNegatief(getal(uIn.sigmaRms)), MAX.coord),
        vlak: { a: coord(getal(vIn.a)), b: coord(getal(vIn.b)), c: coord(getal(vIn.c)) },
        perCm: binnen(nietNegatief(getal(uIn.perCm)), MAX.coord),
        uitschieters: Number.isInteger(uIn.uitschieters) && uIn.uitschieters >= 0 && uIn.uitschieters <= 1e9 ? uIn.uitschieters : null,
      };
    }
  }
  let kaartId = null;
  if (fotoMaten.has(sIn.kaartId) && !gebruikteFotos.has(sIn.kaartId)) {
    kaartId = sIn.kaartId;
    gebruikteFotos.add(kaartId);
  }
  const punten = getal(sIn.punten);
  const grootte = getal(sIn.grootte);
  return {
    bestand: tekst(sIn.bestand, MAX.naam),
    grootte: grootte !== null && Number.isInteger(grootte) && grootte >= 0 ? grootte : null,
    formaat: tekst(sIn.formaat, MAX.naam),
    punten: punten !== null && Number.isInteger(punten) && punten >= 0 ? punten : null,
    datum: datum(sIn.datum),
    as: [0, 1, 2].includes(sIn.as) ? sIn.as : 2,
    omgekeerd: sIn.omgekeerd === true,
    schaal: binnen(positief(getal(sIn.schaal)), 1e6) ?? 1,
    cel: binnen(positief(getal(sIn.cel)), 1000),
    celAuto: sIn.celAuto === true,
    omtrek: omtrek.length >= 3 ? omtrek : [],
    omtrekBron: Object.prototype.hasOwnProperty.call(OMTREK_BRONNEN, sIn.omtrekBron) ? sIn.omtrekBron : null,
    basis: { soort: bIn.soort === 'horizontaal' ? 'horizontaal' : 'vlak', hoogte: coord(getal(bIn.hoogte)) },
    drempel: binnen(nietNegatief(getal(sIn.drempel)), 10) ?? SCAN_DREMPEL,
    uitkomst,
    kaartId,
  };
}

function positief(w) {
  return w !== null && w > 0 ? w : null;
}
function nietNegatief(w) {
  return w !== null && w >= 0 ? w : null;
}
/** Zelfde grenzen als in de invoervelden van de app; daarbuiten telt de waarde niet. */
function binnen(w, max) {
  return w !== null && w <= max ? w : null;
}

/**
 * Maakt het back-upbestand (object) van alle gegevens.
 * fotos: [{ id, type, breedte, hoogte, data (base64) }]; leeg als de foto's niet meegaan.
 */
export function maakBackup({ projecten, hopen, materialen, instellingen, fotos = [] }, gemaakt) {
  return {
    app: 'hoopmeter',
    formaat: BACKUP_FORMAAT,
    gemaakt,
    projecten,
    hopen,
    materialen,
    instellingen: {
      meetOnzekerheid: instellingen.meetOnzekerheid,
      vormAfwijking: instellingen.vormAfwijking,
      ooghoogte: instellingen.ooghoogte ?? STANDAARD_INSTELLINGEN.ooghoogte,
    },
    fotos,
  };
}

/** Volgende vrije naam: "Hoop 3" als "Hoop 1" en "Hoop 2" al bestaan. */
export function volgendeNaam(basis, bestaande) {
  const namen = new Set(bestaande);
  for (let i = 1; i < 10000; i += 1) {
    const naam = `${basis} ${i}`;
    if (!namen.has(naam)) return naam;
  }
  return basis;
}

/** Naam voor een kopie: "Hoop 1 (kopie)", "Hoop 1 (kopie 2)". */
export function kopieNaam(naam, bestaande) {
  const namen = new Set(bestaande);
  const basis = `${naam} (kopie)`;
  if (!namen.has(basis)) return basis;
  for (let i = 2; i < 10000; i += 1) {
    const n = `${naam} (kopie ${i})`;
    if (!namen.has(n)) return n;
  }
  return basis;
}
