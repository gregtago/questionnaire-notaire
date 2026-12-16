/**
 * Langues des questionnaires : dictionnaires complets, et emails au client
 * traduits sans que rien ne change pour un client français.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { defauts, LANGUES } = require('../scripts/i18n-verifier');
const { traduire, traduireHtml, langueDe } = require('../api/_langues');

for (const l of LANGUES) {
  test(`dictionnaire ${l} : tout est traduit, emplacements et balises conservés`, () => {
    assert.deepEqual(defauts(l), []);
  });
}

test('les quatre dictionnaires portent les mêmes textes', () => {
  const cles = (l) => Object.keys(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'i18n', `${l}.json`), 'utf8'))).sort();
  for (const l of LANGUES.slice(1)) assert.deepEqual(cles(l), cles(LANGUES[0]));
});

test('langue inconnue ou absente : le français, inchangé', () => {
  assert.equal(langueDe(undefined), 'fr');
  assert.equal(langueDe('zz'), 'fr');
  assert.equal(langueDe('EN-gb'), 'en');
  assert.equal(traduire('Oui', undefined), 'Oui');
  const html = '<p>Bonjour,<br>Envoi par email</p>';
  assert.equal(traduireHtml(html, 'fr'), html);
  assert.equal(traduireHtml(html, 'zz'), html);
});

test('email au client : textes traduits, noms propres et balises intacts', () => {
  for (const l of LANGUES) {
    assert.notEqual(traduire('Oui', l), 'Oui');
    // Un emplacement garde ce qu'il contient ; un texte inconnu reste tel quel.
    assert.match(traduire('Bonjour Élise DUPONT,', l), /Élise DUPONT/);
    assert.doesNotMatch(traduire('Bonjour Élise DUPONT,', l), /^Bonjour/);
    assert.equal(traduire('Élise DUPONT', l), 'Élise DUPONT');
    const html = traduireHtml('<html><p style="x">Bonjour,<br><br>Envoi par email</p><td>&rarr; Livret de famille</td><a href="mailto:office@tagot.notaires.fr">office@tagot.notaires.fr</a></html>', l);
    assert.match(html, new RegExp(`^<html lang="${l}"><p style="x">`));
    assert.doesNotMatch(html, /Bonjour|Envoi par email/);
    assert.match(html, /<td>→ (?!Livret de famille<)[^<]+<\/td>/);
    assert.match(html, /<a href="mailto:office@tagot\.notaires\.fr">office@tagot\.notaires\.fr<\/a>/);
  }
});

test('sujet de l’email de pièces : le nom du défunt est conservé', () => {
  const s = traduire('Succession Marie DURAND — pièces à fournir', 'en');
  assert.match(s, /Marie DURAND/);
  assert.doesNotMatch(s, /pièces à fournir/);
});
