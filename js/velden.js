// Hoopmeter – invoervelden en knoppen die op meerdere schermen terugkomen.
// Tekst wordt altijd als tekst ingevoegd (via el), nooit als HTML.

import * as core from './core.js';
import { el, icoon } from './dom.js';

let veldTeller = 0;

/** Unieke id voor een invoerveld en zijn label. */
export function veldId() {
  veldTeller += 1;
  return `veld-${veldTeller}`;
}

export function tekstVeld({ label, waarde = '', bijWijzig, hulp, meerRegels = false, type = 'text', max = 200, autocomplete = 'off' }) {
  const id = `veld-${++veldTeller}`;
  const invoer = meerRegels
    ? el('textarea', { id, maxlength: String(max), rows: '4' })
    : el('input', { id, type, maxlength: String(max), autocomplete });
  invoer.value = waarde ?? '';
  invoer.addEventListener('input', () => bijWijzig(invoer.value));
  return el('label', { class: 'veld', for: id },
    el('span', { class: 'veld-label' }, label),
    invoer,
    hulp ? el('div', { class: 'veld-hulp' }, hulp) : null,
  );
}

/**
 * Getalveld met decimale komma. bijWijzig(getal|null, geldig) wordt bij elke toets aangeroepen.
 * controle(getal) mag een fouttekst teruggeven.
 */
export function getalVeld({ label, symbool, waarde, eenheid, bijWijzig, controle, hulp, dataMaat }) {
  const id = `veld-${++veldTeller}`;
  const foutId = `${id}-fout`;
  const invoer = el('input', {
    id,
    type: 'text',
    inputmode: 'decimal',
    enterkeyhint: 'next',
    autocomplete: 'off',
    spellcheck: 'false',
    class: 'getal-invoer',
    'aria-describedby': foutId,
    dataset: dataMaat ? { maat: dataMaat } : undefined,
  });
  invoer.value = core.formatInvoer(waarde);
  const fout = el('div', { class: 'veld-fout', id: foutId, hidden: true });

  const zetFout = (tekst) => {
    fout.textContent = tekst || '';
    fout.hidden = !tekst;
    if (tekst) invoer.setAttribute('aria-invalid', 'true');
    else invoer.removeAttribute('aria-invalid');
  };

  invoer.addEventListener('input', () => {
    const tekst = invoer.value;
    const getal = core.leesGetal(tekst);
    const leeg = tekst.trim() === '';
    let melding = null;
    if (!leeg && getal === null) melding = 'Vul een getal in, bijvoorbeeld 2,5.';
    else if (getal !== null && controle) melding = controle(getal);
    zetFout(melding);
    bijWijzig(melding ? null : getal, !melding);
  });
  invoer.addEventListener('blur', () => {
    const getal = core.leesGetal(invoer.value);
    if (getal !== null && !invoer.hasAttribute('aria-invalid')) invoer.value = core.formatInvoer(getal);
  });
  invoer.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const velden = [...document.querySelectorAll('.getal-invoer')];
    const volgende = velden[velden.indexOf(invoer) + 1];
    if (volgende && invoer.closest('.maten') && volgende.closest('.maten')) volgende.focus();
    else invoer.blur();
  });

  const veld = el('label', { class: 'veld', for: id },
    el('span', { class: 'veld-label' }, symbool ? el('span', { class: 'symbool' }, symbool) : null, label),
    el('div', { class: 'met-eenheid' }, invoer, el('span', { class: 'eenheid', 'aria-hidden': 'true' }, eenheid)),
    fout,
    hulp ? el('div', { class: 'veld-hulp' }, hulp) : null,
  );
  veld.zetFout = zetFout;
  return veld;
}

export function knop(tekst, { soort = 'secundair', icoonNaam, breed = true, bijKlik, attrs = {} } = {}) {
  return el('button', {
    type: 'button',
    class: `knop knop-${soort}${breed ? ' knop-breed' : ''}`,
    onclick: bijKlik,
    ...attrs,
  }, icoonNaam ? icoon(icoonNaam) : null, tekst);
}
