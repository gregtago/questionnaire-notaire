/**
 * _filigrane.js — Marque le RIB de l'étude au moment où il est remis à un client
 *
 * Le RIB déposé par le notaire reste intact dans le coffre. Chaque exemplaire
 * remis par l'espace client est une copie PDF qui porte :
 *   - un filigrane en travers de chaque page : office, référence de la
 *     demande, nom et adresse email du client, date et heure, référence de
 *     l'exemplaire. Pas de bandeau : il masquait le bas du RIB ;
 *   - le cachet de l'office, s'il a été déposé au portail, en bas à droite de
 *     chaque page. Jamais la signature du notaire.
 *
 * Aucun QR code n'est ajouté : celui de l'office figure déjà sur le RIB déposé.
 *
 * La référence est consignée au journal du portail : un contrôleur qui tient
 * un exemplaire peut faire retrouver par l'office la ligne correspondante
 * (date, client, RIB remis). Un filigrane s'imite ; une référence absente du
 * journal, non.
 *
 * Les pièces déposées par les clients reçoivent, elles aussi, un filigrane
 * quand l'office les consulte (filigranerPiece).
 *
 * RIB_QR_URL : adresse de la page de vérification citée dans les propriétés
 *              (défaut https://www.tagot.notaires.fr/rib).
 */

const crypto = require('crypto');
const { PDFDocument, StandardFonts, BlendMode, rgb, degrees } = require('pdf-lib');

const URL_VERIFICATION = () => process.env.RIB_QR_URL || 'https://www.tagot.notaires.fr/rib';

/**
 * Référence lisible à voix haute : pas de 0/O ni de 1/I.
 * « RIB-… » pour un exemplaire remis, « DEM-… » pour une demande du notaire.
 */
function nouvelleReference(prefixe = 'RIB') {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let r = '';
  for (const o of crypto.randomBytes(8)) r += alphabet[o % alphabet.length];
  return `${prefixe}-${r.slice(0, 4)}-${r.slice(4)}`;
}

function dateParis(d) {
  return d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    .replace(' ', ' à ').replace(':', ' h ');
}

/** Les polices standard d'un PDF ne connaissent que le Latin-1 étendu. */
function latin(s) {
  return String(s).normalize('NFC').replace(/[^\x20-\x7e -ÿ—’Œœ]/g, '?');
}

async function ouvrir({ buf, type }) {
  if (type === 'application/pdf') return PDFDocument.load(buf);
  // Un RIB déposé en image est posé sur une page A4.
  const doc = await PDFDocument.create();
  const image = type === 'image/png' ? await doc.embedPng(buf) : await doc.embedJpg(buf);
  const page = doc.addPage([595.28, 841.89]);
  const echelle = Math.min((page.getWidth() - 60) / image.width, (page.getHeight() - 160) / image.height, 1);
  page.drawImage(image, {
    x: (page.getWidth() - image.width * echelle) / 2, y: page.getHeight() - 40 - image.height * echelle,
    width: image.width * echelle, height: image.height * echelle
  });
  return doc;
}

/**
 * Filigrane en travers de chaque page : un bloc de lignes, répété sur toute
 * la hauteur. Semi-transparent, il recouvre le document sans masquer
 * aucune information ; aucun bandeau n'est posé.
 *
 * Le cachet de l'office ({buf,type}, PNG ou JPEG) est apposé en bas à droite
 * de chaque page, en mode « produit » : le blanc de l'image ne couvre rien.
 */
async function poserFiligrane(doc, police, lignes, cachet) {
  const angle = 28;
  const tampon = cachet && cachet.buf
    ? await (cachet.type === 'image/png' ? doc.embedPng(cachet.buf) : doc.embedJpg(cachet.buf)).catch(() => null)
    : null;
  for (const page of doc.getPages()) {
    const { width: l, height: h } = page.getSize();
    // Corps choisi pour que la plus longue ligne tienne sur la diagonale.
    const rad = angle * Math.PI / 180;
    const utile = (l * 0.92) / Math.cos(rad);
    const large = Math.max(...lignes.map(t => police.widthOfTextAtSize(t, 1)));
    const corps = Math.max(8, Math.min(16, utile / large));
    // Les lignes forment un bloc, lu de haut en bas, répété sur la hauteur.
    const interligne = corps * 1.7;
    const pas = Math.max(interligne * (lignes.length + 2.5), h / 3.2);
    for (let y = -h * 0.2; y < h * 1.05; y += pas) {
      lignes.forEach((texte, n) => {
        page.drawText(texte, {
          x: l * 0.04 + Math.sin(rad) * interligne * n, y: y - Math.cos(rad) * interligne * n,
          size: corps, font: police, color: rgb(0.45, 0.45, 0.45), opacity: 0.22, rotate: degrees(angle)
        });
      });
    }
    if (tampon) {
      const cote = Math.min(110, l * 0.2);
      const hauteur = cote * tampon.height / tampon.width;
      page.drawImage(tampon, { x: l - cote - l * 0.06, y: h * 0.05, width: cote, height: hauteur, opacity: 0.8, blendMode: BlendMode.Multiply });
    }
  }
}

/**
 * RIB de l'étude remis à un client.
 * @param {{buf:Buffer,type:string}} rib      le RIB tel que déposé
 * @param {{beneficiaire:string,email?:string,reference:string,demande?:string,quand?:Date,cachet?:{buf:Buffer,type:string}}} remise
 *        demande : référence de la demande du notaire à laquelle répond la remise
 *        cachet  : le cachet de l'office, tel que déposé au portail
 * @returns {Promise<Buffer>} un PDF marqué
 */
async function filigraner(rib, { beneficiaire, email, reference, demande, quand = new Date(), cachet }) {
  const doc = await ouvrir(rib);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  const qui = `${beneficiaire}${email ? ` — ${email}` : ''}`;
  await poserFiligrane(doc, gras, [
    latin(`Grégoire TAGOT  |  notaire — RIB authentique${demande ? ` — demande ${demande}` : ''}`),
    latin(`Remis à ${qui}`),
    latin(`le ${dateParis(quand)} — exemplaire ${reference}`)
  ], cachet);
  doc.setTitle(latin(`RIB de l'office — ${reference}`));
  doc.setSubject(latin(`Remis à ${qui} le ${dateParis(quand)}${demande ? ` — demande ${demande}` : ''} — vérification : ${URL_VERIFICATION().replace(/^https?:\/\//, '')}`));
  doc.setProducer('form.tagot.notaires.fr');
  return Buffer.from(await doc.save());
}

/**
 * Pièce déposée par un client (son RIB, ses justificatifs), au moment où
 * l'office la consulte : la copie porte l'origine et l'usage de la pièce.
 * L'original reste intact dans le coffre.
 * @param {{buf:Buffer,type:string}} piece
 * @param {{client:string,email?:string,recuLe:string|Date,demande?:string,cachet?:{buf:Buffer,type:string}}} origine
 */
async function filigranerPiece(piece, { client, email, recuLe, demande, cachet }) {
  const doc = await ouvrir(piece);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  const quand = dateParis(new Date(recuLe));
  const qui = `${client}${email ? ` — ${email}` : ''}`;
  await poserFiligrane(doc, gras, [
    latin(`Reçu par l'office Grégoire TAGOT  |  notaire — usage exclusif du dossier`),
    latin(`Déposé par ${qui}`),
    latin(`le ${quand} — ${demande ? `demande ${demande}` : 'espace client'}`)
  ], cachet);
  doc.setSubject(latin(`Pièce déposée par ${qui} le ${quand}${demande ? ` — demande ${demande}` : ''}`));
  doc.setProducer('form.tagot.notaires.fr');
  return Buffer.from(await doc.save());
}

module.exports = { filigraner, filigranerPiece, nouvelleReference };
