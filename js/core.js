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
  const r = berekenVolume(hoop.vorm, hoop.maten || {}, { ...opties, maatSigma: gemetenSigma(hoop) });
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

/** Welke methoden een hoop gebruikt: 'A', 'A+B', 'A+C' of 'A+B+C'. */
export function methodeCode(hoop) {
  const bron = (hoop && hoop.matenBron) || {};
  const keys = (VORMEN[hoop && hoop.vorm] || { maten: [] }).maten.map((m) => m.key);
  const bronnen = new Set(keys.map((k) => bron[k]));
  return ['A', bronnen.has('foto') ? 'B' : null, bronnen.has('kantel') ? 'C' : null].filter(Boolean).join('+');
}

/** Uitgeschreven methode voor het rapport. */
export function methodeTekst(hoop) {
  const code = methodeCode(hoop);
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

export const BACKUP_FORMAAT = 2;
const MAX = {
  projecten: 2000, hopen: 50000, materialen: 500, naam: 200, tekst: 5000, id: 100,
  fotos: 5000, fotoTekens: 20_000_000, fotoPixels: 8192, hoeken: 50,
};
const FOTO_TYPES = ['image/jpeg', 'image/png'];

/**
 * Controleert een ingelezen back-up en geeft een schone kopie terug met alleen
 * bekende velden. Leest formaat 1 (fase 1) en 2 (met foto's en metingen).
 * Geeft { ok, fouten: [tekst], waarschuwingen: [tekst], data }.
 */
export function controleerBackup(invoer) {
  const fouten = [];
  const waarschuwingen = [];
  const nee = (tekst) => ({ ok: false, fouten: [tekst], waarschuwingen, data: null });
  if (!invoer || typeof invoer !== 'object' || Array.isArray(invoer)) return nee('Dit is geen Hoopmeter-back-up.');
  if (invoer.app !== 'hoopmeter') return nee('Dit is geen Hoopmeter-back-up.');
  if (invoer.formaat !== 1 && invoer.formaat !== 2) {
    return nee(`Deze back-up heeft formaat ${String(invoer.formaat).slice(0, 10)}; deze versie van de app leest formaat 1 en ${BACKUP_FORMAAT}.`);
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

  // Foto's (alleen in formaat 2). Een ongeldige foto wordt overgeslagen.
  const fotos = [];
  const fotoMaten = new Map();
  const fotoLijst = invoer.formaat === 2 && Array.isArray(invoer.fotos) ? invoer.fotos : [];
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
