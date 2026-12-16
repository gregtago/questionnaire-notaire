/**
 * Chaque questionnaire reçu part à l'étude avec son rendu PDF en pièce jointe,
 * et plus aucun fichier XML. L'envoi d'email est simulé : aucun appel réseau.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

Object.assign(process.env, { SMTP_USER: 'office@example.org', SMTP_PASS: 'x', NOTAIRE_EMAIL: 'notaire@example.org' });

const envois = [];
require.cache[require.resolve('nodemailer')] = {
  id: 'nodemailer', loaded: true,
  exports: { createTransport: () => ({ sendMail: async (m) => { envois.push(m); return {}; } }) }
};
// Les fiches Outlook ne sont pas l'objet de ces tests.
require.cache[require.resolve('../api/_contacts')] = { id: 'contacts', loaded: true, exports: { upsertContactSafe: async () => ({}) } };

const { lignesDe, composerPdf, nomDeFichier } = require('../api/_pdf');

async function soumettre(route, body) {
  envois.length = 0;
  let code = 200, reponse;
  const res = { status(c) { code = c; return res; }, json(o) { reponse = o; return res; }, end() { return res; } };
  await require(`../api/${route}`)({ method: 'POST', body, headers: {} }, res);
  return { code, reponse, etude: envois.find(m => m.to === 'notaire@example.org') };
}

function estUnPdf(m) {
  assert.ok(m, "l'email à l'étude est parti");
  assert.equal(m.attachments.length, 1);
  const [pj] = m.attachments;
  assert.equal(pj.contentType, 'application/pdf');
  assert.match(pj.filename, /^[A-Za-z0-9_-]+\.pdf$/);
  assert.equal(pj.content.subarray(0, 5).toString(), '%PDF-');
  return pj;
}

test('lecture du tableau : rubriques, titres et réponses', () => {
  const l = lignesDe(`<table><tr><td style="background:#111">En-tête ignoré</td></tr><tr><td><table>
    <tr><td colspan="2"><strong>M. DUPONT Jean</strong></td></tr>
    <tr><td colspan="2" style="text-transform:uppercase;">Identité</td></tr>
    <tr><td>Nom</td><td>D&#39;ARC &amp; Fils<br>suite</td></tr>
    <tr><td colspan="2"><hr/></td></tr>
  </table></td></tr></table>`);
  assert.deepEqual(l, [
    { genre: 'titre', texte: 'M. DUPONT Jean' },
    { genre: 'rubrique', texte: 'Identité' },
    { genre: 'paire', libelle: 'Nom', valeur: "D'ARC & Fils\nsuite" },
    { genre: 'filet' }
  ]);
});

test('une réponse hors alphabet latin ou très longue ne fait pas échouer le PDF', async () => {
  const long = 'mot '.repeat(3000) + 'x'.repeat(400);
  const pdf = await composerPdf({ titre: 'Essai', sousTitre: 'Świątek 王 → Ελλάδα', html: `<table><tr><td>Nom</td><td>Łukasz Čapek 王小明 😀</td></tr><tr><td>Observations</td><td>${long}</td></tr></table>` });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal(nomDeFichier('Questionnaire État civil', 'DUPONT Jean, DUPONT Élise'), 'Questionnaire-Etat-civil_DUPONT-Jean-DUPONT-Elise.pdf');
});

test('état civil : un PDF, pas de XML', async () => {
  const r = await soumettre('soumettre', {
    type: 'etatcivil',
    personnes: [
      { TITRE: 'M.', NOM: 'DUPONT', NOMU: 'DUPONT', PRENOM: 'Jean Pierre', PRENOMU: 'Jean', DATNA: '19700102', LVNARU: 'PARIS', CODERU: '75005', NATION: 'Française', PROF: 'Ingénieur', ADR1: '2 rue Dante', ADR3: '75005', ADR4: 'PARIS', TEL: '0612345678', EMAIL: 'jean@example.org', ETAT: 'M', DATMA: '20000601', CPVILMA: 'LYON', REGIME: '33', LNCOMA: 'MARTIN', LPCOMA: 'Élise' },
      { _role: 'conjoint', TITRE: 'Mme', NOM: 'MARTIN', NOMU: 'DUPONT', PRENOM: 'Élise', PRENOMU: 'Élise', DATNA: '19720304' }
    ]
  });
  assert.deepEqual(r.reponse, { ok: true });
  const pj = estUnPdf(r.etude);
  assert.equal(pj.filename, 'Questionnaire-Etat-civil_DUPONT-Jean-MARTIN-Elise.pdf');
  assert.doesNotMatch(r.etude.html, /XML/i);
  const l = lignesDe(r.etude.html);
  assert.ok(l.some(x => x.genre === 'paire' && x.libelle === 'Régime' && x.valeur === 'Séparation de biens'));
  assert.equal(l.filter(x => x.genre === 'titre').length, 2);
});

test('succession : un PDF, pas de XML', async () => {
  const r = await soumettre('soumettre-succession', { data: {
    declarant: { nom: 'DURAND', prenom: 'Paul' },
    defunt: { nom: 'DURAND', prenoms: 'Marie', dateNaissance: '1930-05-01', dateDeces: '2026-11-02', lieuDeces: 'Paris' },
    situation: { etat: 'V' }, conjoint: {}, heritiers: [{ nom: 'DURAND', prenom: 'Paul', lien: 'enfant' }],
    dispositions: { testament: 'non' }, banques: [], immobilier: {}, autresActifs: {}, dettes: {}, fiscalite: {}
  } });
  const pj = estUnPdf(r.etude);
  assert.equal(pj.filename, 'Questionnaire-Succession_Marie-DURAND.pdf');
});

test('acquisition, ventes, divorce, LCB-FT : un PDF chacun', async () => {
  estUnPdf((await soumettre('soumettre-acquisition', { data: { mode: 'seul', acquereur: { nom: 'DUPONT', prenoms: 'Jean' }, bien: { adresse: '1 rue X', cp: '75005', ville: 'Paris' }, financement: { prixBien: '500000' } } })).etude);
  for (const route of ['soumettre-vente-appartement', 'soumettre-vente-maison']) {
    const rubriques = Object.fromEntries(['copro', 'travaux', 'contrats', 'terrain', 'assainissement', 'construction', 'equipements', 'prets', 'plusvalue', 'fiscalite', 'motivation'].map(k => [k, {}]));
    estUnPdf((await soumettre(route, { data: { ...rubriques, nbVendeurs: 1, vendeur1: { nom: 'DUPONT', prenoms: 'Jean' }, vendeur2: {}, bien: { adresse: '1 rue X', cp: '75005', ville: 'Paris' } } })).etude);
  }
  estUnPdf((await soumettre('soumettre-divorce', { data: { ...Object.fromEntries(['declarant', 'mariage', 'procedure', 'propresE1', 'propresE2', 'recusE1', 'recusE2', 'communaute', 'passif', 'creances', 'attribution'].map(k => [k, {}])), epoux1: { nom: 'DUPONT' }, epoux2: { nom: 'MARTIN' } } })).etude);
  estUnPdf((await soumettre('soumettre-lcbft', {
    identite: { nom: 'DUPONT', prenoms: 'Jean', civilite: 'M.' }, ppe: { self: 'N', famille: 'N', collaborateur: 'N' },
    operation: {}, personneMorale: {}, origineFonds: {}, contexte: {}
  })).etude);
});
