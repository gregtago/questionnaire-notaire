/**
 * Langue du client : anglais, espagnol, italien, allemand.
 *
 * Les questionnaires sont traduits à l'affichage par public/i18n.js, à partir
 * des dictionnaires public/i18n/<langue>.json (texte français → traduction).
 * Ce module applique les mêmes dictionnaires aux emails adressés au client :
 * la liste des pièces à fournir, et l'invitation envoyée depuis le portail.
 *
 * Ce que l'étude reçoit reste en français.
 */
const DICOS = {
  en: require('../public/i18n/en.json'),
  es: require('../public/i18n/es.json'),
  it: require('../public/i18n/it.json'),
  de: require('../public/i18n/de.json')
};
const NOMS = { fr: 'Français', en: 'English', es: 'Español', it: 'Italiano', de: 'Deutsch' };

const serrer = (s) => String(s).replace(/\s+/g, ' ').trim();
const langueDe = (code) => { const l = String(code || '').toLowerCase().slice(0, 2); return DICOS[l] ? l : 'fr'; };

const prets = {};
function motifsDe(langue) {
  if (prets[langue]) return prets[langue];
  const motifs = [];
  for (const [fr, vers] of Object.entries(DICOS[langue])) {
    if (!vers || !/\{\d+\}/.test(fr)) continue;
    const ordre = [];
    const source = fr.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\d+)\}/g, (_, i) => { ordre.push(+i); return '([\\s\\S]*?)'; });
    motifs.push({ re: new RegExp(`^${source}$`), vers, ordre, poids: fr.replace(/\{\d+\}/g, '').length });
  }
  return (prets[langue] = motifs.sort((a, b) => b.poids - a.poids));
}

/** Traduction d'un texte français resserré ; `null` s'il n'est pas au dictionnaire. */
function chercher(fr, langue) {
  const dico = DICOS[langue];
  if (Object.prototype.hasOwnProperty.call(dico, fr) && dico[fr]) return dico[fr];
  for (const m of motifsDe(langue)) {
    const r = m.re.exec(fr);
    if (!r) continue;
    const valeurs = {};
    // Ce qui remplit un emplacement peut lui-même être un libellé du dictionnaire.
    m.ordre.forEach((n, k) => { const dedans = serrer(r[k + 1]); valeurs[n] = (dedans && chercher(dedans, langue)) || r[k + 1]; });
    return m.vers.replace(/\{(\d+)\}/g, (tout, n) => (n in valeurs ? valeurs[n] : tout));
  }
  return null;
}

/** Traduction d'un texte français ; le texte lui-même s'il n'est pas au dictionnaire. */
function traduire(texte, code) {
  const langue = langueDe(code);
  if (langue === 'fr' || texte == null) return texte;
  const [, debut, milieu, fin] = /^(\s*)([\s\S]*?)(\s*)$/.exec(String(texte));
  if (!milieu) return texte;
  let vers = chercher(serrer(milieu), langue);
  if (vers) return debut + vers + fin;
  // Une puce ou un pictogramme en tête (« → », « 📎 ») ne fait pas partie du texte.
  const puce = /^([→📎✓•–—-]\s*)([\s\S]+)$/u.exec(milieu);
  if (puce && (vers = chercher(serrer(puce[2]), langue))) return debut + puce[1] + vers + fin;
  return texte;
}

const ENTITES = { nbsp: '\u00a0', amp: '&', rarr: '→', lt: '<', gt: '>', quot: '"' };
const decoder = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&([a-z]+);/g, (m, n) => (n in ENTITES ? ENTITES[n] : m));
const coder = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Traduit, dans un email composé en français, chaque texte placé entre deux balises. */
function traduireHtml(html, code) {
  const langue = langueDe(code);
  if (langue === 'fr') return html;
  return String(html)
    .replace(/<html>/i, `<html lang="${langue}">`)
    .replace(/>([^<>]+)</g, (tout, texte) => {
      if (!/[A-Za-zÀ-ÿ]{2,}/.test(texte)) return tout;
      const clair = decoder(texte), vers = traduire(clair, langue);
      return vers === clair ? tout : `>${coder(vers)}<`;
    });
}

module.exports = { traduire, traduireHtml, langueDe, NOMS, LANGUES: Object.keys(NOMS) };
