/**
 * Traduction des questionnaires — anglais, espagnol, italien, allemand.
 *
 * Les pages restent écrites en français, sans clés de traduction. Ce script
 * remplace à l'affichage chaque texte français par sa traduction, prise dans
 * /i18n/<langue>.json (clé : le texte français, valeur : la traduction), et
 * surveille la page pour traduire ce que le questionnaire affiche ensuite.
 *
 * Ce qui part à l'étude ne change pas : les réponses sont des codes ou la
 * saisie du client, jamais un libellé traduit.
 *
 *   ?lang=en   ouvre la page en anglais (fr, en, es, it, de) ;
 *   le choix est retenu sur l'appareil pour les autres questionnaires.
 *
 * Un texte nouveau dans une page : `node scripts/i18n-extraire.js` l'ajoute
 * aux dictionnaires, où il reste à traduire.
 */
(function () {
  'use strict';

  var LANGUES = { fr: 'Français', en: 'English', es: 'Español', it: 'Italiano', de: 'Deutsch' };
  var SIMPLES = { STRONG: 1, EM: 1, B: 1, I: 1, U: 1, BR: 1, SUP: 1, SUB: 1 };
  var EXCLUS = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, SVG: 1, svg: 1, NOSCRIPT: 1, TEMPLATE: 1, CODE: 1 };
  var ATTRIBUTS = ['placeholder', 'title', 'aria-label', 'alt'];
  var LETTRES = /[A-Za-zÀ-ÖØ-öø-ÿŒœ]{2,}/;

  function serrer(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  /** Un texte est à traduire s'il porte des lettres hors de ses emplacements {0}, {1}… */
  function parlant(s) { return LETTRES.test(String(s).replace(/\{\d+\}/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;/g, ' ')); }

  function exclu(el) {
    return EXCLUS[el.tagName] || el.namespaceURI === 'http://www.w3.org/2000/svg' ||
      (el.hasAttribute && (el.hasAttribute('data-i18n-non') || el.isContentEditable));
  }

  /**
   * Un « bloc simple » est un élément dont le texte n'est entrecoupé que de
   * mises en forme (gras, italique, retour à la ligne) : il se traduit d'un
   * seul tenant, pour que la phrase garde son ordre dans chaque langue.
   */
  function blocSimple(el) {
    if (!el.children.length) return false;
    var tous = el.getElementsByTagName('*');
    for (var i = 0; i < tous.length; i++) {
      if (!SIMPLES[tous[i].tagName] || tous[i].attributes.length) return false;
    }
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 && LETTRES.test(n.nodeValue)) return true;
    }
    return false;
  }

  /**
   * Parcourt `racine` et appelle `voir` pour chaque unité de traduction :
   *   { genre: 'bloc', el }  { genre: 'texte', noeud }  { genre: 'attribut', el, nom }
   */
  function unites(racine, voir) {
    (function descendre(n) {
      if (n.nodeType === 3) { if (LETTRES.test(n.nodeValue)) voir({ genre: 'texte', noeud: n }); return; }
      if (n.nodeType !== 1 && n.nodeType !== 11 && n.nodeType !== 9) return;
      if (n.nodeType === 1) {
        if (exclu(n)) return;
        for (var a = 0; a < ATTRIBUTS.length; a++) {
          if (n.hasAttribute(ATTRIBUTS[a]) && LETTRES.test(n.getAttribute(ATTRIBUTS[a]))) voir({ genre: 'attribut', el: n, nom: ATTRIBUTS[a] });
        }
        if (n.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(n.type) && LETTRES.test(n.value)) voir({ genre: 'attribut', el: n, nom: 'value' });
        if (blocSimple(n)) { voir({ genre: 'bloc', el: n }); return; }
      }
      for (var c = n.firstChild; c; c = c.nextSibling) descendre(c);
    })(racine);
  }

  // ── Dictionnaire ────────────────────────────────────────────────────────

  var langue = 'fr';
  var exacts = {};      // texte français → traduction
  var motifs = [];      // textes à emplacements : { re, vers }
  var memoire = {};

  function charger(dico) {
    exacts = {}; motifs = []; memoire = {};
    Object.keys(dico).forEach(function (fr) {
      var vers = dico[fr];
      if (!vers || vers === fr) return;
      if (/\{\d+\}/.test(fr)) {
        var ordre = [];
        var source = fr.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\d+)\}/g, function (_, i) { ordre.push(+i); return '([\\s\\S]*?)'; });
        motifs.push({ re: new RegExp('^' + source + '$'), vers: vers, ordre: ordre, poids: fr.replace(/\{\d+\}/g, '').length });
      } else exacts[fr] = vers;
    });
    // Le motif le plus précis d'abord.
    motifs.sort(function (a, b) { return b.poids - a.poids; });
  }

  /** Traduction d'un texte déjà resserré ; `null` s'il n'est pas au dictionnaire. */
  function chercher(fr) {
    if (Object.prototype.hasOwnProperty.call(exacts, fr)) return exacts[fr];
    if (Object.prototype.hasOwnProperty.call(memoire, fr)) return memoire[fr];
    var trouve = null;
    for (var i = 0; i < motifs.length && trouve === null; i++) {
      var m = motifs[i].re.exec(fr);
      if (!m) continue;
      var valeurs = {};
      for (var k = 0; k < motifs[i].ordre.length; k++) {
        // Ce qui remplit un emplacement peut lui-même être un libellé (« Marié(e) »).
        var brut = m[k + 1], interieur = serrer(brut);
        var t = interieur && parlant(interieur) ? chercher(interieur) : null;
        valeurs[motifs[i].ordre[k]] = t === null ? brut : brut.replace(interieur, function () { return t; });
      }
      trouve = motifs[i].vers.replace(/\{(\d+)\}/g, function (tout, n) { return n in valeurs ? valeurs[n] : tout; });
    }
    if (fr.length < 400) memoire[fr] = trouve;
    return trouve;
  }

  /** Pour les textes composés par le code (alertes, listes de pièces). */
  function t(texte) {
    if (langue === 'fr' || texte == null) return texte;
    var s = String(texte), fr = serrer(s);
    if (!fr) return texte;
    var vers = chercher(fr);
    if (vers !== null) return s.replace(/^(\s*)[\s\S]*?(\s*)$/, function (_, a, b) { return a + vers + b; });
    // Un message sur plusieurs lignes se traduit ligne à ligne.
    if (/\n/.test(s)) return s.split('\n').map(function (l) { return t(l); }).join('\n');
    return texte;
  }

  // ── Application à la page ───────────────────────────────────────────────

  // Pour chaque unité traduite : le français d'origine et ce qui a été affiché.
  var origines = new WeakMap();   // nœud texte ou élément bloc → { fr, rendu }
  var attributs = new WeakMap();  // élément → { nom: { fr, rendu } }

  function rendre(fr, garde) {
    if (langue === 'fr') return garde;
    var vers = chercher(serrer(fr));
    if (vers === null) return garde;
    var m = /^(\s*)[\s\S]*?(\s*)$/.exec(garde);
    return m[1] + vers + m[2];
  }

  function appliquer(u) {
    var o, actuel, vers;
    if (u.genre === 'texte') {
      actuel = u.noeud.nodeValue; o = origines.get(u.noeud);
      if (!o || o.rendu !== actuel) o = { fr: actuel, rendu: actuel };
      var parent = u.noeud.parentNode;
      // Une <option> sans attribut value vaut son texte : la valeur reste française.
      if (parent && parent.tagName === 'OPTION' && !parent.hasAttribute('value')) parent.setAttribute('value', serrer(o.fr));
      vers = rendre(o.fr, o.fr);
      if (vers !== actuel) u.noeud.nodeValue = vers;
      o.rendu = vers; origines.set(u.noeud, o);
    } else if (u.genre === 'bloc') {
      actuel = u.el.innerHTML; o = origines.get(u.el);
      if (!o || o.rendu !== actuel) o = { fr: actuel, rendu: actuel };
      vers = rendre(o.fr, o.fr);
      if (vers !== actuel) { u.el.innerHTML = vers; vers = u.el.innerHTML; }
      o.rendu = vers; origines.set(u.el, o);
    } else {
      var lu = u.nom === 'value' ? u.el.value : u.el.getAttribute(u.nom);
      var table = attributs.get(u.el) || {};
      o = table[u.nom];
      if (!o || o.rendu !== lu) o = { fr: lu, rendu: lu };
      vers = rendre(o.fr, o.fr);
      if (vers !== lu) { if (u.nom === 'value') u.el.value = vers; else u.el.setAttribute(u.nom, vers); }
      o.rendu = vers; table[u.nom] = o; attributs.set(u.el, table);
    }
  }

  var guetteur = null, titreFr = null, titreRendu = null;

  function sansGuetter(faire) {
    if (guetteur) guetteur.disconnect();
    try { faire(); } finally {
      if (guetteur && document.documentElement) {
        guetteur.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTS });
      }
    }
  }

  function traduire(racine) {
    sansGuetter(function () {
      unites(racine || document.documentElement, appliquer);
      if (!racine) {
        if (titreFr === null || document.title !== titreRendu) titreFr = document.title;
        titreRendu = langue === 'fr' ? titreFr : (chercher(serrer(titreFr)) || titreFr);
        if (document.title !== titreRendu) document.title = titreRendu;
      }
    });
  }

  /** Élément à reprendre quand un texte change : le bloc simple qui le contient, s'il y en a un. */
  function porteur(n) {
    var el = n.nodeType === 1 ? n : n.parentNode;
    while (el && el.nodeType === 1 && SIMPLES[el.tagName] && el.parentNode) el = el.parentNode;
    return el && el.nodeType === 1 ? el : null;
  }

  function guetter() {
    if (guetteur || !window.MutationObserver) return;
    guetteur = new MutationObserver(function (lot) {
      if (langue === 'fr') return;
      var vus = [];
      lot.forEach(function (m) {
        if (m.type === 'childList') {
          for (var i = 0; i < m.addedNodes.length; i++) {
            var n = m.addedNodes[i];
            var el = n.nodeType === 3 ? porteur(n) : n.nodeType === 1 ? (SIMPLES[n.tagName] ? porteur(n) : n) : null;
            if (el && vus.indexOf(el) < 0) vus.push(el);
          }
        } else {
          var p = porteur(m.target);
          if (p && vus.indexOf(p) < 0) vus.push(p);
        }
      });
      vus.forEach(function (el) { if (el.isConnected) traduire(el); });
    });
    guetteur.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTS });
  }

  /** Texte français d'origine d'un élément, même traduit à l'écran. */
  function texteFr(el) {
    if (!el) return '';
    var s = '';
    (function lire(n) {
      if (n.nodeType === 3) { var o = origines.get(n); s += o && o.rendu === n.nodeValue ? o.fr : n.nodeValue; return; }
      if (n.nodeType !== 1) return;
      var b = origines.get(n);
      if (b && b.rendu === n.innerHTML) { var d = document.createElement('div'); d.innerHTML = b.fr; s += d.textContent; return; }
      for (var c = n.firstChild; c; c = c.nextSibling) lire(c);
    })(el);
    return s;
  }

  // ── Choix de la langue ──────────────────────────────────────────────────

  var ecouteurs = [];
  var CLE = 'langue';

  function retenue() {
    var voulue = null;
    try {
      var p = new URLSearchParams(location.search);
      voulue = (p.get('lang') || p.get('langue') || '').toLowerCase().slice(0, 2);
      if (!LANGUES[voulue]) voulue = localStorage.getItem(CLE);
      else localStorage.setItem(CLE, voulue);
    } catch (e) { /* navigation privée : la langue ne sera pas retenue */ }
    return LANGUES[voulue] ? voulue : 'fr';
  }

  function attendre(oui) {
    if (document.documentElement) document.documentElement.classList.toggle('i18n-attente', oui);
  }

  function choisir(code, fait) {
    if (!LANGUES[code]) code = 'fr';
    try { localStorage.setItem(CLE, code); } catch (e) { /* voir plus haut */ }
    var finir = function (dico) {
      langue = code;
      charger(dico || {});
      document.documentElement.lang = code;
      if (!propre()) traduire();
      marquer();
      attendre(false);
      ecouteurs.forEach(function (f) { try { f(code); } catch (e) { console.error(e); } });
      if (fait) fait();
    };
    if (code === 'fr' || propre()) { finir({}); return; }
    fetch('/i18n/' + code + '.json').then(function (r) {
      if (!r.ok) throw new Error('dictionnaire ' + code + ' : ' + r.status);
      return r.json();
    }).then(finir).catch(function (e) {
      // Sans dictionnaire, la page reste en français plutôt que de rester blanche.
      console.error(e); code = 'fr'; finir({});
    });
  }

  /** Une page qui tient son propre dictionnaire (LCB-FT) ne reçoit que le sélecteur. */
  function propre() { return document.documentElement.hasAttribute('data-i18n-propre'); }

  function marquer() {
    var boutons = document.querySelectorAll('.i18n-langues button');
    for (var i = 0; i < boutons.length; i++) {
      var actif = boutons[i].getAttribute('data-langue') === langue;
      boutons[i].classList.toggle('actif', actif);
      boutons[i].setAttribute('aria-pressed', actif ? 'true' : 'false');
    }
  }

  function selecteur() {
    if (document.querySelector('.i18n-langues')) return;
    var style = document.createElement('style');
    style.textContent =
      '.i18n-langues{display:flex;gap:4px;align-items:center;margin-left:auto}' +
      // Dans le bandeau : le lien du site reste à droite, les langues à sa suite ; sur un écran étroit, elles passent à la ligne.
      '.top-bar{flex-wrap:wrap;gap:8px 16px}.top-bar>.cabinet{white-space:nowrap}' +
      '.top-bar>.site-link{margin-left:auto}.top-bar>.site-link~.i18n-langues{margin-left:0}' +
      '.i18n-langues button{font:inherit;font-size:11px;letter-spacing:.06em;line-height:1;padding:5px 7px;border-radius:3px;cursor:pointer;' +
      'background:none;color:rgba(255,255,255,.6);border:1px solid rgba(255,255,255,.2)}' +
      '.i18n-langues button:hover{color:#fff;border-color:rgba(255,255,255,.45)}' +
      '.i18n-langues button.actif{color:#111;background:#fff;border-color:#fff}' +
      '.i18n-langues.i18n-clair button{color:#666;border-color:#ccc}' +
      '.i18n-langues.i18n-clair button:hover{color:#111;border-color:#888}' +
      '.i18n-langues.i18n-clair button.actif{color:#fff;background:#111;border-color:#111}' +
      '.i18n-langues.i18n-flottant{position:fixed;top:10px;right:12px;z-index:1000}' +
      '@media(max-width:520px){.i18n-langues button{padding:5px 5px;font-size:10px}}';
    document.head.appendChild(style);

    var nav = document.createElement('div');
    nav.className = 'i18n-langues';
    nav.setAttribute('data-i18n-non', '');
    nav.setAttribute('role', 'group');
    nav.setAttribute('aria-label', 'Langue / Language');
    Object.keys(LANGUES).forEach(function (code) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = code.toUpperCase();
      b.title = LANGUES[code];
      b.lang = code;
      b.setAttribute('data-langue', code);
      b.addEventListener('click', function () { choisir(code); });
      nav.appendChild(b);
    });
    var barre = document.querySelector('.header .top-bar, .top-bar');
    if (barre) barre.appendChild(nav);
    else { nav.className += ' i18n-flottant i18n-clair'; document.body.appendChild(nav); }
    marquer();
  }

  // ── Mise en route ───────────────────────────────────────────────────────

  var depart = retenue();
  if (depart !== 'fr') {
    // La page ne s'affiche qu'une fois traduite ; au pire, elle paraît en français.
    var voile = document.createElement('style');
    voile.textContent = 'html.i18n-attente body{visibility:hidden}';
    (document.head || document.documentElement).appendChild(voile);
    attendre(true);
    setTimeout(function () { attendre(false); }, 2500);
  }

  // Les messages d'alerte du questionnaire sont écrits en français dans le code.
  ['alert', 'confirm'].forEach(function (nom) {
    var natif = window[nom];
    if (typeof natif !== 'function') return;
    window[nom] = function (message) { return natif.call(window, t(message)); };
  });

  function demarrer() {
    selecteur();
    guetter();
    if (depart !== 'fr') choisir(depart); else marquer();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer);
  else demarrer();

  window.I18N = {
    langues: LANGUES,
    get langue() { return langue; },
    choisir: choisir,
    t: t,
    texteFr: texteFr,
    /** Liste de pièces [{ section, pieces: [] }] dans la langue du client, pour l'email qui lui est adressé. */
    pieces: function (liste) {
      if (langue === 'fr' || !Array.isArray(liste)) return liste;
      return liste.map(function (s) {
        return Object.assign({}, s, { section: t(s.section), pieces: (s.pieces || []).map(function (p) { return t(p); }) });
      });
    },
    surChangement: function (f) { ecouteurs.push(f); },
    // Pour scripts/i18n-extraire.js : les mêmes règles de découpe qu'à l'affichage.
    _unites: unites, _serrer: serrer, _parlant: parlant
  };
})();
