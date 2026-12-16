// Hoopmeter – scanbestanden lezen (fase 3, methode D).
// Geen DOM en geen opslag: draait in de Web Worker (js/import-worker.js) en in tests.html.
// Een bestand wordt in blokken aangeboden (voeg), zodat ook bestanden van honderden MB
// lukken. Bestanden zijn onbetrouwbaar: alles wordt gecontroleerd, en foute invoer geeft
// een LeesFout met een Nederlandse uitleg.

/** Zoveel bytes van het begin van het bestand zijn nodig om het te herkennen. */
export const KOP_BYTES = 65536;
/** Langere tekstregels worden overgeslagen. */
export const MAX_REGEL = 10240;

export const LAZ_TEKST = 'Gecomprimeerde LAS-bestanden (LAZ) worden niet ondersteund. Exporteer de scan als LAS (niet gecomprimeerd), PLY of XYZ.';

export class LeesFout extends Error {
  constructor(tekst) {
    super(tekst);
    this.name = 'LeesFout';
  }
}

function fout(tekst) {
  return new LeesFout(tekst);
}

// Minimale recordlengte per LAS-puntformaat 0 t/m 10.
const LAS_RECORD = [20, 28, 26, 34, 57, 63, 30, 36, 38, 59, 67];

const PLY_TYPES = {
  char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2,
  int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8,
};

function extensie(naam) {
  const m = /\.([a-z0-9]{1,5})$/i.exec(String(naam || ''));
  return m ? m[1].toLowerCase() : '';
}

function begintMet(bytes, tekst) {
  if (bytes.length < tekst.length) return false;
  for (let i = 0; i < tekst.length; i += 1) if (bytes[i] !== tekst.charCodeAt(i)) return false;
  return true;
}

function ascii(bytes) {
  let s = '';
  const stap = 8192;
  for (let i = 0; i < bytes.length; i += stap) s += String.fromCharCode.apply(null, bytes.subarray(i, i + stap));
  return s;
}

/**
 * Herkent een scanbestand aan de naam en de eerste bytes.
 * kop: Uint8Array met het begin van het bestand (tot KOP_BYTES); grootte: bestandsgrootte.
 * Geeft een beschrijving voor maakVerwerker(), met o.a. { soort, formaat, aantal (of null) }.
 */
export function herken(naam, kop, grootte) {
  if (!(kop instanceof Uint8Array) || !Number.isFinite(grootte) || grootte <= 0 || kop.length === 0) {
    throw fout('Het bestand is leeg.');
  }
  const ext = extensie(naam);
  if (ext === 'laz' || ext === 'lazip') throw fout(LAZ_TEKST);
  if (ext === 'e57' || begintMet(kop, 'ASTM-E57')) throw fout('E57-bestanden worden niet ondersteund. Exporteer de scan als LAS, PLY of XYZ.');
  if (begintMet(kop, 'PK\u0003\u0004') || ext === 'zip') throw fout('Dit is een zip-bestand. Pak het eerst uit en kies dan het scanbestand zelf.');
  if (begintMet(kop, 'LASF')) return lasKop(kop, grootte);
  if (begintMet(kop, 'ply\n') || begintMet(kop, 'ply\r')) return plyKop(kop, grootte);
  if (ext === 'las') throw fout('Dit bestand heet .las, maar is geen LAS-bestand.');
  if (ext === 'ply') throw fout('Dit bestand heet .ply, maar is geen PLY-bestand.');
  // Tekst? Binaire bestanden hebben vrijwel altijd nul-bytes in het begin.
  const proef = kop.subarray(0, Math.min(kop.length, 4096));
  if (proef.includes(0)) {
    throw fout('Dit bestandsformaat wordt niet herkend. Gebruik LAS, PLY, XYZ, TXT, CSV, PTS of OBJ.');
  }
  return tekstKop(kop, grootte, ext);
}

// ---------------------------------------------------------------------------
// LAS 1.0 – 1.4, ongecomprimeerd, puntformaat 0 – 10
// ---------------------------------------------------------------------------

function lasKop(kop, grootte) {
  if (kop.length < 227) throw fout('Dit LAS-bestand is te kort of beschadigd.');
  const dv = new DataView(kop.buffer, kop.byteOffset, kop.byteLength);
  const major = dv.getUint8(24);
  const minor = dv.getUint8(25);
  if (major !== 1 || minor > 4) throw fout(`LAS-versie ${major}.${minor} wordt niet ondersteund (1.0 tot en met 1.4 wel).`);
  const kopGrootte = dv.getUint16(94, true);
  const start = dv.getUint32(96, true);
  const pfRuw = dv.getUint8(104);
  // Bit 7 (en soms 6) betekent: gecomprimeerd (LAZ).
  if (pfRuw & 0xc0) throw fout(LAZ_TEKST);
  const pf = pfRuw & 0x3f;
  if (pf > 10) throw fout(`LAS-puntformaat ${pf} wordt niet ondersteund (0 tot en met 10 wel).`);
  const recordLengte = dv.getUint16(105, true);
  if (recordLengte < LAS_RECORD[pf]) throw fout('De kop van dit LAS-bestand klopt niet (recordlengte te klein).');
  if (kopGrootte < 227 || start < kopGrootte || start > grootte) throw fout('De kop van dit LAS-bestand is beschadigd.');
  let aantal = dv.getUint32(107, true);
  if (minor >= 4 && kopGrootte >= 375 && kop.length >= 375) {
    const n64 = dv.getUint32(251, true) * 2 ** 32 + dv.getUint32(247, true);
    if (n64 > 0) aantal = n64;
  }
  const schaal = [dv.getFloat64(131, true), dv.getFloat64(139, true), dv.getFloat64(147, true)];
  const offset = [dv.getFloat64(155, true), dv.getFloat64(163, true), dv.getFloat64(171, true)];
  for (const s of schaal) if (!Number.isFinite(s) || s === 0 || Math.abs(s) > 1e6) throw fout('De schaal in de kop van dit LAS-bestand is ongeldig.');
  for (const o of offset) if (!Number.isFinite(o) || Math.abs(o) > 1e12) throw fout('De offset in de kop van dit LAS-bestand is ongeldig.');
  const waarschuwingen = [];
  const ruimte = Math.floor((grootte - start) / recordLengte);
  if (aantal > ruimte) {
    waarschuwingen.push('Het bestand lijkt afgekapt: er staan minder punten in dan de kop belooft.');
    aantal = ruimte;
  }
  if (aantal <= 0) throw fout('Dit LAS-bestand bevat geen punten.');
  const [sx, sy, sz] = schaal;
  const [ox, oy, oz] = offset;
  return {
    soort: 'binair',
    formaat: `LAS ${major}.${minor}`,
    start,
    recordLengte,
    aantal,
    waarschuwingen,
    punt: (d, o, op) => op(d.getInt32(o, true) * sx + ox, d.getInt32(o + 4, true) * sy + oy, d.getInt32(o + 8, true) * sz + oz),
  };
}

// ---------------------------------------------------------------------------
// PLY: ascii en binary_little_endian
// ---------------------------------------------------------------------------

function plyKop(kop, grootte) {
  const tekst = ascii(kop);
  // end_header als eigen regel; de gegevens beginnen direct na het regeleinde (\r\n, \n of \r).
  const m = /(?:^|[\r\n])end_header[ \t]*(\r\n|\n|\r)/.exec(tekst);
  if (!m) {
    throw fout(kop.length >= KOP_BYTES ? 'De kop van dit PLY-bestand is te groot.' : 'Dit PLY-bestand is onvolledig (geen end_header).');
  }
  const eind = m.index;
  const dataStart = m.index + m[0].length;
  const regels = tekst.slice(0, eind).split(/\r\n|\r|\n/).map((r) => r.trim()).filter((r) => r !== '');
  let opmaak = null;
  const elementen = [];
  for (const r of regels.slice(1)) {
    const d = r.split(/\s+/);
    if (d[0] === 'format') {
      opmaak = d[1];
    } else if (d[0] === 'element') {
      const aantal = Number(d[2]);
      if (!d[1] || !Number.isInteger(aantal) || aantal < 0) throw fout('De kop van dit PLY-bestand is beschadigd.');
      elementen.push({ naam: d[1], aantal, props: [] });
    } else if (d[0] === 'property') {
      const el = elementen[elementen.length - 1];
      if (!el) throw fout('De kop van dit PLY-bestand is beschadigd.');
      if (d[1] === 'list') el.props.push({ naam: d[4], lijst: true });
      else if (PLY_TYPES[d[1]]) el.props.push({ naam: d[2], type: d[1], grootte: PLY_TYPES[d[1]] });
      else throw fout(`Onbekend type "${String(d[1]).slice(0, 20)}" in de kop van dit PLY-bestand.`);
    }
  }
  if (opmaak === 'binary_big_endian') throw fout('Dit PLY-bestand is binair big-endian; dat wordt niet ondersteund. Exporteer als binary little-endian of ascii.');
  if (opmaak !== 'ascii' && opmaak !== 'binary_little_endian') throw fout('Onbekend PLY-formaat in de kop.');
  const vi = elementen.findIndex((e) => e.naam === 'vertex');
  if (vi < 0) throw fout('Dit PLY-bestand bevat geen punten (vertex).');
  const vertex = elementen[vi];
  if (vertex.props.some((p) => p.lijst)) throw fout('Dit PLY-bestand heeft een lijst in de punten; dat wordt niet ondersteund.');
  const index = (naam) => vertex.props.findIndex((p) => p.naam === naam);
  const kol = ['x', 'y', 'z'].map(index);
  if (kol.some((k) => k < 0)) throw fout('Dit PLY-bestand heeft geen x, y en z bij de punten.');
  if (vertex.aantal === 0) throw fout('Dit PLY-bestand bevat geen punten.');
  const ervoor = elementen.slice(0, vi);
  const waarschuwingen = [];

  if (opmaak === 'ascii') {
    // In ascii is elk element één regel, dus elementen vóór de punten kunnen we overslaan.
    return {
      soort: 'tekst',
      formaat: 'PLY (tekst)',
      start: dataStart,
      overslaan: ervoor.reduce((s, e) => s + e.aantal, 0),
      maxRegels: vertex.aantal,
      scheiding: 'spatie',
      komma: false,
      kolommen: kol,
      obj: false,
      aantal: vertex.aantal,
      waarschuwingen,
    };
  }

  // Binair: elementen vóór vertex moeten een vaste grootte hebben.
  let overslaanBytes = 0;
  for (const e of ervoor) {
    if (e.props.some((p) => p.lijst)) throw fout('Dit PLY-bestand heeft vóór de punten een element met een lijst; dat wordt niet ondersteund.');
    overslaanBytes += e.aantal * e.props.reduce((s, p) => s + p.grootte, 0);
  }
  const recordLengte = vertex.props.reduce((s, p) => s + p.grootte, 0);
  const plek = (i) => vertex.props.slice(0, i).reduce((s, p) => s + p.grootte, 0);
  const start = dataStart + overslaanBytes;
  let aantal = vertex.aantal;
  const ruimte = Math.floor(Math.max(0, grootte - start) / recordLengte);
  if (aantal > ruimte) {
    waarschuwingen.push('Het bestand lijkt afgekapt: er staan minder punten in dan de kop belooft.');
    aantal = ruimte;
  }
  if (aantal <= 0) throw fout('Dit PLY-bestand bevat geen punten.');
  const [lx, ly, lz] = kol.map((k) => lezer(vertex.props[k].type));
  const [px, py, pz] = kol.map(plek);
  return {
    soort: 'binair',
    formaat: 'PLY (binair)',
    start,
    recordLengte,
    aantal,
    waarschuwingen,
    punt: (d, o, op) => op(lx(d, o + px), ly(d, o + py), lz(d, o + pz)),
  };
}

function lezer(type) {
  switch (type) {
    case 'char': case 'int8': return (d, o) => d.getInt8(o);
    case 'uchar': case 'uint8': return (d, o) => d.getUint8(o);
    case 'short': case 'int16': return (d, o) => d.getInt16(o, true);
    case 'ushort': case 'uint16': return (d, o) => d.getUint16(o, true);
    case 'int': case 'int32': return (d, o) => d.getInt32(o, true);
    case 'uint': case 'uint32': return (d, o) => d.getUint32(o, true);
    case 'double': case 'float64': return (d, o) => d.getFloat64(o, true);
    default: return (d, o) => d.getFloat32(o, true);
  }
}

// ---------------------------------------------------------------------------
// Tekst: XYZ, TXT, CSV, PTS en OBJ
// ---------------------------------------------------------------------------

const SCHEIDINGEN = [';', '\t', ',', 'spatie'];
const SCHEIDING_NAAM = { ';': 'puntkomma', '\t': 'tab', ',': 'komma', spatie: 'spatie' };

function splits(regel, scheiding) {
  return scheiding === 'spatie' ? regel.trim().split(/\s+/) : regel.split(scheiding);
}

function isGetal(veld, komma) {
  const t = veld.trim();
  if (t === '') return false;
  return Number.isFinite(Number(komma ? t.replace(',', '.') : t));
}

function isCommentaar(r) {
  return r.startsWith('#') || r.startsWith('//') || r.startsWith('%');
}

function tekstKop(kop, grootte, ext) {
  let tekst = new TextDecoder('utf-8').decode(kop);
  if (tekst.charCodeAt(0) === 0xfeff) tekst = tekst.slice(1);
  const ruw = tekst.split('\n');
  if (kop.length < grootte) ruw.pop(); // laatste regel kan half zijn
  const regels = [];
  for (const r0 of ruw) {
    const r = r0.trim();
    if (r === '' || r.length > MAX_REGEL) continue;
    regels.push(r);
    if (regels.length >= 60) break;
  }
  if (regels.length === 0) throw fout('Het bestand is leeg of bevat geen leesbare regels.');

  // OBJ: alleen de v-regels.
  const objRegel = (r) => /^(v|vn|vt|f|o|g|s|mtllib|usemtl)\s/.test(r);
  const zonderCommentaar = regels.filter((r) => !isCommentaar(r));
  if (ext === 'obj' || (zonderCommentaar.length > 0 && zonderCommentaar.slice(0, 20).every(objRegel))) {
    return {
      soort: 'tekst', formaat: 'OBJ', start: 0, overslaan: 0, maxRegels: Infinity,
      scheiding: 'spatie', komma: false, kolommen: [0, 1, 2], obj: true, aantal: null, waarschuwingen: [],
    };
  }

  const data = zonderCommentaar;
  if (data.length === 0) throw fout('In dit bestand zijn geen regels met drie getallen (x, y, z) gevonden.');
  // PTS en sommige XYZ-bestanden beginnen met het aantal punten.
  let begin = 0;
  if (/^\d+$/.test(data[0]) && data.length > 1) begin = 1;

  let beste = null;
  for (const scheiding of SCHEIDINGEN) {
    const kommaMag = scheiding !== ',';
    const komma = kommaMag && data.slice(begin).some((r) => splits(r, scheiding).some((v) => /^\s*-?\d+,\d+\s*$/.test(v)));
    // Tellen vanaf de tweede regel: de eerste kan een kopregel zijn.
    const proef = data.slice(begin + 1).length > 0 ? data.slice(begin + 1) : data.slice(begin);
    const tellingen = new Map();
    for (const r of proef) {
      const n = splits(r, scheiding).length;
      tellingen.set(n, (tellingen.get(n) || 0) + 1);
    }
    let modus = 0;
    let meest = 0;
    for (const [n, c] of tellingen) if (c > meest) { meest = c; modus = n; }
    if (modus < 3) continue;
    let score = 0;
    for (const r of proef) {
      const v = splits(r, scheiding);
      if (v.length === modus && v.filter((x) => isGetal(x, komma)).length >= 3) score += 1;
    }
    if (score > 0 && (!beste || score > beste.score)) beste = { scheiding, komma, score, modus };
  }
  if (!beste) throw fout('In dit bestand zijn geen regels met drie getallen (x, y, z) gevonden.');

  const { scheiding, komma } = beste;
  let kolommen = [0, 1, 2];
  let kopregel = false;
  const eerste = splits(data[begin], scheiding);
  const getallenEerste = eerste.filter((v) => isGetal(v, komma)).length;
  if (getallenEerste < 3 || [0, 1, 2].some((i) => !isGetal(eerste[i] ?? '', komma))) {
    // Kopregel: zoek kolommen met de naam x, y en z.
    const namen = eerste.map((v) => v.trim().slice(0, 40).replace(/^["'/\s]+|["'\s]+$/g, '').toLowerCase());
    const zoek = (letter) => namen.findIndex((n) => new RegExp(`^${letter}(?![a-z0-9])`).test(n));
    const gevonden = ['x', 'y', 'z'].map(zoek);
    if (gevonden.every((i) => i >= 0)) kolommen = gevonden;
    if (getallenEerste < 3 || gevonden.every((i) => i >= 0)) {
      kopregel = true;
      begin += 1;
    } else {
      // Geen kopregel, maar de eerste kolom is bijv. een naam: neem de eerste drie getallen.
      kolommen = eerste.map((v, i) => (isGetal(v, komma) ? i : -1)).filter((i) => i >= 0).slice(0, 3);
    }
  }
  const naam = `Tekst (${SCHEIDING_NAAM[scheiding]}, decimale ${komma ? 'komma' : 'punt'}${kopregel ? ', met kopregel' : ''})`;
  return {
    soort: 'tekst', formaat: naam, start: 0, overslaan: begin, maxRegels: Infinity,
    scheiding, komma, kolommen, obj: false, aantal: null, waarschuwingen: [],
  };
}

// ---------------------------------------------------------------------------
// Verwerken in blokken
// ---------------------------------------------------------------------------

/**
 * Maakt een verwerker die het bestand blok voor blok leest en voor elk punt
 * opPunt(x, y, z) aanroept. Blokken moeten op volgorde en vanaf byte 0 komen.
 * Geeft { voeg(Uint8Array), klaar() → { punten, ongeldig, waarschuwingen }, vol: () => bool }.
 */
export function maakVerwerker(info, opPunt) {
  return info.soort === 'binair' ? binaireVerwerker(info, opPunt) : tekstVerwerker(info, opPunt);
}

function binaireVerwerker(info, opPunt) {
  const R = info.recordLengte;
  let pos = 0; // bestandspositie van het volgende blok
  let gelezen = 0;
  let ongeldig = 0;
  // Scan-apps schrijven soms NaN of oneindig voor ontbrekende punten: overslaan en tellen.
  const op = (x, y, z) => {
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) opPunt(x, y, z);
    else ongeldig += 1;
  };
  const rest = new Uint8Array(R);
  let restLengte = 0;
  const restDv = new DataView(rest.buffer);
  return {
    vol: () => gelezen >= info.aantal,
    voeg(blok) {
      const blokStart = pos;
      pos += blok.length;
      if (gelezen >= info.aantal || pos <= info.start) return;
      let data = blokStart < info.start ? blok.subarray(info.start - blokStart) : blok;
      if (restLengte > 0) {
        const nodig = R - restLengte;
        if (data.length < nodig) {
          rest.set(data, restLengte);
          restLengte += data.length;
          return;
        }
        rest.set(data.subarray(0, nodig), restLengte);
        info.punt(restDv, 0, op);
        gelezen += 1;
        restLengte = 0;
        data = data.subarray(nodig);
        if (gelezen >= info.aantal) return;
      }
      const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const n = Math.min(Math.floor(data.length / R), info.aantal - gelezen);
      for (let i = 0, o = 0; i < n; i += 1, o += R) info.punt(dv, o, op);
      gelezen += n;
      if (gelezen < info.aantal) {
        const over = data.length - n * R;
        if (over > 0) {
          rest.set(data.subarray(n * R), 0);
          restLengte = over;
        }
      }
    },
    klaar() {
      const waarschuwingen = [...(info.waarschuwingen || [])];
      if (gelezen < info.aantal) waarschuwingen.push('Het bestand lijkt afgekapt: niet alle punten konden worden gelezen.');
      if (ongeldig > 0) waarschuwingen.push(`${ongeldig.toLocaleString('nl-NL')} punt(en) zonder geldige x, y en z zijn overgeslagen.`);
      return { punten: gelezen - ongeldig, ongeldig, waarschuwingen };
    },
  };
}

function tekstVerwerker(info, opPunt) {
  const decoder = new TextDecoder('utf-8');
  const [ix, iy, iz] = info.kolommen;
  const nodig = Math.max(ix, iy, iz);
  const komma = info.komma;
  const scheiding = info.scheiding;
  const lees = komma
    ? (s) => (s === undefined ? NaN : Number(s.trim() === '' ? NaN : s.replace(',', '.')))
    : (s) => (s === undefined || s.trim() === '' ? NaN : Number(s));
  let pos = 0;
  let rest = '';
  let teOverslaan = info.overslaan || 0;
  let regels = 0; // gelezen dataregels (ook ongeldige), voor PLY-ascii
  let punten = 0;
  let ongeldig = 0;
  let klaar = false;
  let restIsTeLang = false;

  function regel(r) {
    if (r.length > MAX_REGEL) {
      ongeldig += 1;
      return;
    }
    let t = r.trim();
    if (t === '') return;
    if (info.obj) {
      if (t.charCodeAt(0) !== 118 /* v */ || (t[1] !== ' ' && t[1] !== '\t')) return;
      t = t.slice(2);
    } else if (isCommentaar(t)) {
      return;
    }
    if (teOverslaan > 0) {
      teOverslaan -= 1;
      return;
    }
    regels += 1;
    const v = info.obj || scheiding === 'spatie' ? t.trim().split(/\s+/) : t.split(scheiding);
    if (v.length <= nodig) {
      ongeldig += 1;
    } else {
      const x = lees(v[ix]);
      const y = lees(v[iy]);
      const z = lees(v[iz]);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        opPunt(x, y, z);
        punten += 1;
      } else {
        ongeldig += 1;
      }
    }
    if (regels >= info.maxRegels) klaar = true;
  }

  function verwerk(s, laatste) {
    let begin = 0;
    for (;;) {
      const nl = s.indexOf('\n', begin);
      if (nl < 0) break;
      if (restIsTeLang) {
        restIsTeLang = false; // dit is het staartje van een te lange regel
      } else {
        regel(s.slice(begin, nl));
      }
      begin = nl + 1;
      if (klaar) return '';
    }
    let over = s.slice(begin);
    if (laatste) {
      if (over !== '' && !restIsTeLang) regel(over);
      return '';
    }
    if (over.length > MAX_REGEL) {
      if (!restIsTeLang) ongeldig += 1;
      over = '';
      restIsTeLang = true;
    }
    return over;
  }

  return {
    vol: () => klaar,
    voeg(blok) {
      const blokStart = pos;
      pos += blok.length;
      if (klaar || pos <= info.start) return;
      const data = blokStart < info.start ? blok.subarray(info.start - blokStart) : blok;
      rest = verwerk(rest + decoder.decode(data, { stream: true }), false);
    },
    klaar() {
      if (!klaar) verwerk(rest + decoder.decode(), true);
      rest = '';
      const waarschuwingen = [...(info.waarschuwingen || [])];
      if (ongeldig > 0) waarschuwingen.push(`${ongeldig.toLocaleString('nl-NL')} regel(s) zonder geldige x, y en z zijn overgeslagen.`);
      if (Number.isFinite(info.maxRegels) && regels < info.maxRegels) waarschuwingen.push('Het bestand lijkt afgekapt: er staan minder punten in dan de kop belooft.');
      return { punten, ongeldig, waarschuwingen };
    },
  };
}

// ---------------------------------------------------------------------------
// Oefenbestand
// ---------------------------------------------------------------------------

/** Vast pseudo-toeval (mulberry32), zodat het oefenbestand altijd hetzelfde is. */
export function toeval(zaad) {
  let a = zaad >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Het echte volume van de oefenhoop: kegel van 12 m doorsnede en 4 m hoog. */
export const OEFEN = Object.freeze({ straal: 6, hoogte: 4, gebied: 20, helling: [0.02, 0.01], ruis: 0.01, volume: (Math.PI * 36 * 4) / 3 });

/**
 * Punten van de oefenhoop met z omhoog: x en y tussen 0 en 20 m, een kegel in het
 * midden op een scheve ondergrond, met ruis. Geeft Float64Array [x0, y0, z0, x1, ...].
 */
export function oefenPunten(aantal = 250000, zaad = 7) {
  const rnd = toeval(zaad);
  const uit = new Float64Array(aantal * 3);
  const { straal, hoogte, gebied, helling, ruis } = OEFEN;
  for (let i = 0; i < aantal; i += 1) {
    const x = rnd() * gebied;
    const y = rnd() * gebied;
    const r = Math.hypot(x - gebied / 2, y - gebied / 2);
    // Box-Muller voor de ruis.
    const g = Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
    uit[i * 3] = x;
    uit[i * 3 + 1] = y;
    uit[i * 3 + 2] = 1 + helling[0] * x + helling[1] * y + Math.max(0, hoogte * (1 - r / straal)) + g * ruis;
  }
  return uit;
}

/**
 * Het oefenbestand: binaire PLY met Y omhoog, zoals veel scan-apps exporteren.
 * Geeft Uint8Array.
 */
export function maakOefenPly(aantal = 250000, zaad = 7) {
  const p = oefenPunten(aantal, zaad);
  const kop = new TextEncoder().encode(
    'ply\nformat binary_little_endian 1.0\ncomment Hoopmeter oefenbestand: kegel van 12 m doorsnede en 4 m hoog, Y omhoog\n'
    + `element vertex ${aantal}\nproperty float x\nproperty float y\nproperty float z\nend_header\n`,
  );
  const uit = new Uint8Array(kop.length + aantal * 12);
  uit.set(kop, 0);
  const dv = new DataView(uit.buffer, kop.length);
  for (let i = 0; i < aantal; i += 1) {
    const x = p[i * 3] - 10;
    const y = p[i * 3 + 1] - 10;
    const z = p[i * 3 + 2];
    dv.setFloat32(i * 12, x, true);
    dv.setFloat32(i * 12 + 4, z, true);
    dv.setFloat32(i * 12 + 8, -y, true);
  }
  return uit;
}
