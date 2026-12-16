/**
 * Rendu PDF d'un questionnaire reçu, joint à l'email adressé à l'étude.
 *
 * Le PDF est composé à partir du tableau de l'email lui-même : une ligne à
 * une cellule (colspan="2") est un titre, une ligne à deux cellules est un
 * libellé et sa réponse. L'email et le PDF disent donc toujours la même chose,
 * et un questionnaire qui gagne une rubrique la retrouve dans son PDF sans
 * autre réglage.
 */
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rarr: '→', euro: '€', eacute: 'é', egrave: 'è', agrave: 'à', middot: '·', laquo: '«', raquo: '»', hellip: '…', mdash: '—', ndash: '–' };

/** Texte d'une cellule : balises retirées, <br> rendus en sauts de ligne. */
function texteDe(html) {
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (n in ENTITES ? ENTITES[n] : m))
    .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

/** Lignes du tableau de l'email : titres et couples libellé / réponse. */
function lignesDe(html) {
  const lignes = [];
  const reLigne = /<tr\b[^>]*>((?:(?!<tr\b)[\s\S])*?)<\/tr>/gi;
  let m;
  while ((m = reLigne.exec(String(html)))) {
    const cellules = [...m[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)];
    if (cellules.length === 2) {
      const libelle = texteDe(cellules[0][2]), valeur = texteDe(cellules[1][2]);
      if (libelle || valeur) lignes.push({ genre: 'paire', libelle, valeur });
    } else if (cellules.length === 1 && /colspan\s*=\s*["']?2/i.test(cellules[0][1])) {
      const [, attributs, contenu] = cellules[0];
      if (/<hr\b/i.test(contenu)) { lignes.push({ genre: 'filet' }); continue; }
      const texte = texteDe(contenu);
      if (!texte) continue;
      const genre = /text-transform\s*:\s*uppercase/i.test(attributs) ? 'rubrique'
        : /<strong\b/i.test(contenu) ? 'titre'
        : /font-style\s*:\s*italic/i.test(attributs) ? 'note'
        : 'intertitre';
      lignes.push({ genre, texte });
    }
  }
  return lignes;
}

// Les polices standard du PDF n'ont que l'alphabet latin occidental.
const TRANSLIT = { '→': '->', '•': '*', '…': '...', '“': '"', '”': '"', '„': '"', '‘': '’', '‚': ',', '−': '-', '‑': '-', 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ı': 'i' };
function latin(s) {
  return String(s == null ? '' : s).normalize('NFC')
    .replace(/[\t\u00a0\u202f\u2009]+/g, ' ')
    .replace(/[^\x20-\x7e\u00a1-\u00ff—–’Œœ€ŠšŽžŸ\n]/g, (c) => {
      if (c in TRANSLIT) return TRANSLIT[c];
      // « Š » ou « ć » : la lettre sans son signe vaut mieux qu'un point d'interrogation.
      const nu = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return /^[\x20-\x7e]+$/.test(nu) ? nu : '?';
    });
}

/**
 * @param {{titre: string, sousTitre?: string, html: string}} o
 * @returns {Promise<Buffer>}
 */
async function composerPdf({ titre, sousTitre, html }) {
  // Une rubrique sans réponse (« Fiscalité » laissée vide) ne laisse pas de titre orphelin.
  const lignes = lignesDe(html).filter((l, i, t) => l.genre !== 'rubrique' || (t[i + 1] && !['rubrique', 'titre', 'filet'].includes(t[i + 1].genre)));
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  const italique = await doc.embedFont(StandardFonts.HelveticaOblique);
  const L = 595.28, H = 841.89, MG = 50, BAS = 56, LARGE = L - 2 * MG;
  const gris = rgb(0.45, 0.45, 0.45), noir = rgb(0.07, 0.07, 0.07), clair = rgb(0.82, 0.82, 0.82);
  let page, y;
  const nouvellePage = () => { page = doc.addPage([L, H]); y = H - 54; };

  const couper = (texte, police, corps, largeur) => {
    const sorties = [];
    for (const paragraphe of latin(texte).split('\n')) {
      let ligne = '';
      for (let mot of paragraphe.split(' ')) {
        // Un mot plus large que la colonne (adresse web, IBAN) est coupé.
        while (police.widthOfTextAtSize(mot, corps) > largeur) {
          let n = mot.length - 1;
          while (n > 1 && police.widthOfTextAtSize(mot.slice(0, n), corps) > largeur) n--;
          if (ligne) { sorties.push(ligne); ligne = ''; }
          sorties.push(mot.slice(0, n)); mot = mot.slice(n);
        }
        const essai = ligne ? `${ligne} ${mot}` : mot;
        if (!ligne || police.widthOfTextAtSize(essai, corps) <= largeur) ligne = essai;
        else { sorties.push(ligne); ligne = mot; }
      }
      sorties.push(ligne);
    }
    return sorties;
  };
  const ecrire = (texte, { police = normal, corps = 9.5, x = MG, largeur = LARGE, couleur = noir, apres = 4 } = {}) => {
    for (const l of couper(texte, police, corps, largeur)) {
      if (y < BAS + corps) nouvellePage();
      page.drawText(l, { x, y, size: corps, font: police, color: couleur });
      y -= corps * 1.38;
    }
    y -= apres;
  };
  const paire = (libelle, valeur) => {
    const corps = 9.5, pas = corps * 1.38, lg = 180, xd = MG + 192;
    const g = couper(libelle, normal, corps - 0.5, lg), d = couper(valeur, normal, corps, L - MG - xd);
    let i = 0;
    const n = Math.max(g.length, d.length);
    // Une longue réponse se poursuit page suivante plutôt que de laisser un blanc.
    while (i < n) {
      if (y < BAS + pas) nouvellePage();
      if (g[i]) page.drawText(g[i], { x: MG, y, size: corps - 0.5, font: normal, color: gris });
      if (d[i]) page.drawText(d[i], { x: xd, y, size: corps, font: normal, color: noir });
      y -= pas; i++;
    }
    y -= 3;
  };
  const filet = (couleur = clair, epaisseur = 0.5) => {
    page.drawLine({ start: { x: MG, y: y + 8 }, end: { x: L - MG, y: y + 8 }, thickness: epaisseur, color: couleur });
  };

  const recu = new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  nouvellePage();
  ecrire('Grégoire TAGOT  |  notaire — 2 rue Dante, 75005 Paris', { corps: 8.5, couleur: gris, apres: 12 });
  ecrire(titre, { police: gras, corps: 17, apres: 4 });
  ecrire([sousTitre, `reçu le ${recu}`].filter(Boolean).join(' — '), { corps: 10, couleur: gris, apres: 10 });

  for (const l of lignes) {
    if (l.genre === 'paire') { paire(l.libelle, l.valeur); continue; }
    if (l.genre === 'filet') { if (y < BAS + 60) nouvellePage(); else { y -= 10; filet(noir, 1); y -= 6; } continue; }
    // Un titre ne reste jamais seul en bas de page.
    if (y < BAS + 56) nouvellePage();
    if (l.genre === 'rubrique') {
      y -= 12; filet(); y -= 4;
      ecrire(l.texte.toUpperCase(), { police: gras, corps: 8.5, couleur: gris, apres: 5 });
    } else if (l.genre === 'titre') {
      y -= 4;
      ecrire(l.texte, { police: gras, corps: 12.5, apres: 2 });
    } else if (l.genre === 'note') {
      ecrire(l.texte, { police: italique, corps: 9, couleur: gris, apres: 3 });
    } else {
      y -= 3;
      ecrire(l.texte, { police: gras, corps: 9.5, apres: 3 });
    }
  }

  const pages = doc.getPages();
  const pied = latin([titre, sousTitre].filter(Boolean).join(' — '));
  pages.forEach((p, i) => {
    let t = `${pied} — page ${i + 1}/${pages.length}`;
    while (normal.widthOfTextAtSize(t, 7) > LARGE && t.length > 20) t = `${t.slice(0, t.lastIndexOf(' — page') - 2)}… — page ${i + 1}/${pages.length}`;
    p.drawText(t, { x: MG, y: 30, size: 7, font: normal, color: gris });
  });
  doc.setTitle(latin([titre, sousTitre].filter(Boolean).join(' — ')));
  doc.setAuthor('Grégoire TAGOT | notaire');
  doc.setProducer('form.tagot.notaires.fr');
  return Buffer.from(await doc.save());
}

function nomDeFichier(titre, sousTitre) {
  const propre = (s) => latin(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${[propre(titre), propre(sousTitre).slice(0, 60).replace(/-+$/, '')].filter(Boolean).join('_')}.pdf`;
}

/**
 * Pièce jointe pour nodemailer. Un PDF qui ne se compose pas ne doit jamais
 * retenir l'email : le questionnaire part alors sans pièce jointe.
 * @returns {Promise<Array>} tableau `attachments` (vide en cas d'échec)
 */
async function pieceJointe({ titre, sousTitre, html }) {
  try {
    const content = await composerPdf({ titre, sousTitre, html });
    return [{ filename: nomDeFichier(titre, sousTitre), content, contentType: 'application/pdf' }];
  } catch (e) {
    console.error('Erreur PDF questionnaire:', e.message);
    return [];
  }
}

module.exports = { composerPdf, pieceJointe, lignesDe, nomDeFichier };
