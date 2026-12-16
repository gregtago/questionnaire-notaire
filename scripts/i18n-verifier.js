/**
 * Contrôle des dictionnaires public/i18n/<langue>.json :
 * mêmes textes dans chaque langue, aucune traduction vide, emplacements {0}
 * et balises conservés.
 *
 *   node scripts/i18n-verifier.js [langue…]
 */
const fs = require('fs');
const path = require('path');

const dossier = path.join(__dirname, '..', 'public', 'i18n');
const LANGUES = ['en', 'es', 'it', 'de'];

const compte = (s, re) => (s.match(re) || []).map(x => x.toLowerCase()).sort().join(' ');

function defauts(langue) {
  const d = JSON.parse(fs.readFileSync(path.join(dossier, `${langue}.json`), 'utf8'));
  const reference = JSON.parse(fs.readFileSync(path.join(dossier, `${LANGUES[0]}.json`), 'utf8'));
  const liste = [];
  for (const fr of Object.keys(reference)) if (!(fr in d)) liste.push(`texte absent : ${fr}`);
  for (const [fr, vers] of Object.entries(d)) {
    if (typeof vers !== 'string' || !vers.trim()) { liste.push(`à traduire : ${fr}`); continue; }
    if (compte(fr, /\{\d+\}/g) !== compte(vers, /\{\d+\}/g)) liste.push(`emplacements différents : ${fr} → ${vers}`);
    if (compte(fr, /<\/?[a-z]+[^>]*>/gi) !== compte(vers, /<\/?[a-z]+[^>]*>/gi)) liste.push(`balises différentes : ${fr} → ${vers}`);
  }
  return liste;
}

module.exports = { defauts, LANGUES };

if (require.main === module) {
  let total = 0;
  for (const l of (process.argv.slice(2).length ? process.argv.slice(2) : LANGUES)) {
    const liste = defauts(l);
    total += liste.length;
    console.log(`${l} : ${liste.length ? liste.length + ' défaut(s)' : 'complet'}`);
    liste.slice(0, 40).forEach(x => console.log('  ' + x));
  }
  process.exit(total ? 1 : 0);
}
