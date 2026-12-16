/**
 * Relève les textes français des questionnaires et met à jour les
 * dictionnaires public/i18n/<langue>.json.
 *
 *   node scripts/i18n-extraire.js          ajoute les textes nouveaux (valeur vide = à traduire)
 *   node scripts/i18n-extraire.js --liste  écrit seulement la liste, sans toucher aux dictionnaires
 *
 * Les textes sont découpés par les règles mêmes de public/i18n.js, chargé dans
 * un navigateur (Playwright) : ce qui est relevé ici est ce qui sera cherché
 * à l'affichage. Le code des pages est lu avec acorn : chaque chaîne et chaque
 * gabarit `…${x}…` devient un texte à emplacements {0}, {1}…
 *
 * Outil de poste de développement : Playwright n'est pas une dépendance du site.
 */
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const walk = require('acorn-walk');

const racine = path.join(__dirname, '..');
const PAGES = ['index', 'etat-civil', 'etatcivil', 'acquisition', 'vente-appartement', 'vente-maison', 'divorce', 'succession'];
const SCRIPTS = ['filiation.js', 'adresse-auto.js'];
const LANGUES = ['en', 'es', 'it', 'de'];

/** Chaînes du code : littéraux, gabarits et concaténations, avec leurs emplacements. */
// Tables de noms propres (départements, pays) : des données, pas des textes à traduire.
const TABLES = /^(DEPTS|PAYS_[A-Z]+)$/;

function chainesDe(code, origine, silencieux) {
  let arbre;
  try { arbre = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true }); }
  catch (e) { if (!silencieux) console.error(`Code illisible (${origine}) : ${e.message}`); return []; }
  const sorties = [];
  const pris = new WeakSet();

  // Morceaux d'une expression : du texte (chaîne) ou un emplacement (null).
  function morceaux(n) {
    if (n.type === 'Literal' && typeof n.value === 'string') { pris.add(n); return [n.value]; }
    if (n.type === 'TemplateLiteral') {
      pris.add(n);
      const m = [];
      n.quasis.forEach((q, i) => { m.push(q.value.cooked || ''); if (i < n.expressions.length) m.push(null); });
      return m;
    }
    if (n.type === 'BinaryExpression' && n.operator === '+') {
      const g = morceaux(n.left), d = morceaux(n.right);
      if (g.some(x => x !== null) || d.some(x => x !== null)) { pris.add(n); return [...g, ...d]; }
    }
    return [null];
  }
  function assembler(m) {
    let i = 0, s = '', dernierVide = false;
    for (const x of m) {
      if (x === null) { if (!dernierVide) s += `{${i++}}`; dernierVide = true; }
      else if (x !== '') { s += x; dernierVide = false; }
    }
    return s;
  }
  walk.fullAncestor(arbre, (n, _etat, ancetres) => {
    if (pris.has(n)) return;
    if (ancetres.some(a => a.type === 'VariableDeclarator' && a.id.type === 'Identifier' && TABLES.test(a.id.name))) return;
    const parent = ancetres[ancetres.length - 2];
    if (n.type === 'BinaryExpression' && n.operator === '+') {
      if (parent && parent.type === 'BinaryExpression' && parent.operator === '+') return;
      const m = morceaux(n);
      if (m.some(x => x !== null)) sorties.push(assembler(m));
    } else if (n.type === 'TemplateLiteral' || (n.type === 'Literal' && typeof n.value === 'string')) {
      if (parent && parent.type === 'BinaryExpression' && parent.operator === '+') return;
      if (parent && parent.type === 'Property' && parent.key === n && !parent.computed) return;
      sorties.push(assembler(morceaux(n)));
    }
  });
  return sorties;
}

// Ce qui ne se traduit pas : nom et adresses de l'office, feuilles de style, messages de mise au point.
const ECARTES = /^(Grégoire TAGOT \| notaire|2 rue Dante<br>75005 Paris|[\w.-]+@[\w.-]+|[\w-]+(\.[\w-]+)+( ↗)?|ERREUR show.*|Enter)$|[{;]\s*$|[^\d]\}\s*$|^[^ ]*[a-z-]+:[^ ;]+;/;
// adresse-auto.js : hors de ces libellés, ses chaînes sont des noms de pays et des réglages.
const SEULEMENT = { 'adresse-auto.js': /codes postaux|Ancien État/ };

// Sigles affichés seuls, et messages d'erreur renvoyés par le serveur puis affichés par les pages.
const SUPPLEMENTS = ['RIB', 'Succession {0}', 'Code expiré', 'Code incorrect', 'Email incorrect', 'Email invalide', 'Erreur envoi email',
  "Erreur lors de l'envoi", 'Données manquantes', 'Données incomplètes', 'Configuration incomplète', 'Token invalide', 'Token manquant',
  // Emails adressés au client (api/_langues.js) : code de vérification, pièces à fournir, invitation du portail.
  'Votre code de vérification — Grégoire TAGOT | notaire', 'Pour accéder au questionnaire, saisissez le code ci-dessous :', 'Ce code est valable 10 minutes.',
  'Bonjour,', 'Bonjour {0},', 'Déposer mes pièces', 'questionnaire état civil',
  'Suite à votre questionnaire, voici la liste des pièces à nous faire parvenir.',
  'Suite à votre questionnaire, voici la liste des pièces à nous faire parvenir pour le dossier de succession de',
  'État civil — pièces à fournir', 'État civil — pièces à fournir — {0}', 'Acquisition — pièces à fournir', 'Vente appartement — pièces à fournir',
  'Vente maison — pièces à fournir', 'Divorce — pièces à fournir', 'Succession — pièces à fournir', 'Succession {0} — pièces à fournir',
  '{0} — Questionnaire à compléter', 'Questionnaire en ligne', 'Accéder au questionnaire',
  'Afin de préparer votre dossier dans les meilleures conditions, je vous invite à compléter {0}.',
  'un questionnaire d’état civil', 'un questionnaire relatif à votre projet d’acquisition immobilière',
  'un questionnaire relatif à la vente de votre maison', 'un questionnaire relatif à la vente de votre appartement',
  'un questionnaire relatif à votre dossier de divorce', 'un questionnaire relatif à votre dossier de succession',
  'un questionnaire relatif à mes obligations de vigilance (lutte contre le blanchiment de capitaux et le financement du terrorisme)',
  "Le questionnaire est accessible en ligne, il vous suffit de cliquer sur le bouton ci-dessous. Une vérification par code envoyé sur cette adresse email vous sera demandée avant d'accéder au formulaire.",
  'Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :', 'Je reste à votre disposition pour toute question.', 'Bien cordialement,'];

// Une chaîne de code sans balise n'est retenue que si elle a l'air d'un texte affiché.
function ressembleAUnTexte(s) {
  if (!/[A-Za-zÀ-ÿ]{2,}/.test(s.replace(/\{\d+\}/g, ''))) return false;
  if (/^[\w.#\-\[\]="':>~+*, ()]+$/.test(s) && /^[.#\[]|[=>\]]/.test(s)) return false;       // sélecteur CSS
  if (/^(https?:|mailto:|\/|[a-z]+\/[a-z+.-]+$)/i.test(s)) return false;                       // adresse, type MIME
  if (/^[a-z][A-Za-z0-9_$.-]*$/.test(s)) return false;                                         // identifiant
  if (/^[A-Z0-9_]+$/.test(s) && s.length < 8 && !/^(OUI|NON|ET|OU)$/.test(s)) return false;     // code
  if (/^[a-z0-9_-]+( [a-z0-9_-]+)*$/.test(s) && !/[àâçéèêëîïôùûü]/.test(s) && s.split(' ').length < 4) return false; // classes CSS
  if (/^[\w-]+\s*:\s*[^;]+;?(\s*[\w-]+\s*:\s*[^;]+;?)*$/.test(s) && /:/.test(s) && !/ : /.test(s)) return false; // style CSS
  return /\s/.test(s) || /[àâçéèêëîïôùûüÀÉÈ’']/.test(s) || /^[A-ZÉÀ][a-zà-ÿ]{2,}/.test(s) || /^[A-ZÉÈÀ ]{3,}( →| ↗)?$/.test(s);
}

(async () => {
  const { chromium } = require('playwright');
  const navigateur = await chromium.launch();
  const page = await navigateur.newPage();
  await page.setContent('<!DOCTYPE html><html><head></head><body></body></html>');
  await page.addScriptTag({ path: path.join(racine, 'public', 'i18n.js') });

  // Dans le navigateur : unités d'un document ou d'un fragment HTML.
  const relever = (html, entier) => page.evaluate(([html, entier]) => {
    const { _unites, _serrer, _parlant } = window.I18N;
    let racineDom;
    if (entier) racineDom = new DOMParser().parseFromString(html, 'text/html');
    else { const g = document.createElement('template'); g.innerHTML = html; racineDom = g.content; }
    const cles = [];
    const garder = (s) => {
      // Les emplacements sont renumérotés dans l'ordre où ils paraissent : {0}, {1}…
      const rangs = {};
      s = _serrer(s).replace(/\{(\d+)\}/g, (_, n) => `{${n in rangs ? rangs[n] : (rangs[n] = Object.keys(rangs).length)}}`);
      if (s && _parlant(s)) cles.push(s);
    };
    _unites(entier ? racineDom.documentElement : racineDom, (u) => {
      if (u.genre === 'texte') garder(u.noeud.nodeValue);
      else if (u.genre === 'attribut') garder(u.nom === 'value' ? u.el.value : u.el.getAttribute(u.nom));
      else {
        garder(u.el.innerHTML);
        // Si un emplacement amène des balises, le bloc ne sera plus « simple » à l'affichage :
        // ses morceaux de texte sont relevés aussi.
        if (/\{\d+\}/.test(u.el.innerHTML)) {
          const w = document.createTreeWalker(u.el, NodeFilter.SHOW_TEXT);
          for (let n = w.nextNode(); n; n = w.nextNode()) garder(n.nodeValue);
        }
      }
    });
    if (entier && racineDom.title) garder(racineDom.title);
    return cles;
  }, [html, entier]);

  const textes = new Map();   // texte → pages où il figure
  const noter = (cles, ou) => cles.forEach(c => {
    if (ECARTES.test(c) || (SEULEMENT[ou] && !SEULEMENT[ou].test(c))) return;
    if (!textes.has(c)) textes.set(c, new Set());
    textes.get(c).add(ou);
  });

  async function code(source, ou, silencieux) {
    for (const s of chainesDe(source, ou, silencieux)) {
      if (/<[a-zA-Z/!]/.test(s)) noter(await relever(s, false), ou);
      else { const c = s.replace(/\s+/g, ' ').trim(); if (ressembleAUnTexte(c)) noter([c], ou); }
    }
  }
  for (const nom of PAGES) {
    const html = fs.readFileSync(path.join(racine, 'public', `${nom}.html`), 'utf8');
    noter(await relever(html, true), nom);
    for (const m of html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) await code(m[1], nom);
    // Gestionnaires en ligne : onclick="alert('…')".
    for (const m of html.matchAll(/\son[a-z]+="([^"]*)"/gi)) await code(m[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), nom, true);
  }
  for (const nom of SCRIPTS) await code(fs.readFileSync(path.join(racine, 'public', nom), 'utf8'), nom);
  await navigateur.close();
  noter(SUPPLEMENTS, 'serveur');

  const cles = [...textes.keys()].sort((a, b) => a.localeCompare(b, 'fr'));
  if (process.argv.includes('--liste')) {
    const sortie = process.argv[process.argv.indexOf('--liste') + 1] || path.join(racine, 'i18n-textes.json');
    fs.writeFileSync(sortie, JSON.stringify(cles.map(c => ({ fr: c, pages: [...textes.get(c)] })), null, 1));
    console.log(`${cles.length} textes → ${sortie}`);
    return;
  }
  for (const l of LANGUES) {
    const fichier = path.join(racine, 'public', 'i18n', `${l}.json`);
    const ancien = fs.existsSync(fichier) ? JSON.parse(fs.readFileSync(fichier, 'utf8')) : {};
    const neuf = {};
    for (const c of cles) neuf[c] = ancien[c] || '';
    // Rien n'est retiré : un texte qui n'est plus relevé garde sa traduction, à la suite.
    for (const c of Object.keys(ancien)) if (!(c in neuf)) neuf[c] = ancien[c];
    fs.writeFileSync(fichier, JSON.stringify(neuf, null, 1) + '\n');
    console.log(`${l} : ${cles.length} textes, ${Object.values(neuf).filter(v => !v).length} à traduire`);
  }
})();
