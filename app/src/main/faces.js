// Mes têtes (Sky 28/11) : des photos du streamer (détourées par le moteur, cutout.py), une par expression, pour les miniatures YouTube
// (Documents/Sklip/Têtes). Le moteur choisit celle qui va avec le meilleur moment (youtube.pick_face).
const fs = require('node:fs');
const path = require('node:path');

const IMAGE = /\.(png|webp|jpe?g)$/i;
const dir = (root) => path.join(root, 'Têtes');

const README = [
  'Mes têtes pour les miniatures YouTube de Sklip',
  '',
  'Mets ici des photos de ta tête, une par expression. Sklip en choisit une qui va avec le meilleur moment',
  'de la vidéo ; le bouton « Autre tête » de l\'onglet Clips passe à la suivante.',
  '',
  '1. Fais une photo ou une capture de ta webcam avec une grosse expression (bouche ouverte, sourcils levés…),',
  '   bien éclairé, la tête et les épaules en entier.',
  '2. Mets le fichier ici (JPG ou PNG), avec l\'expression dans son nom :',
  '   rire.jpg, choc.jpg, content.jpg, rage.jpg (ou choc-2.png, rire-bouche-ouverte.jpg…).',
  '',
  '   rire     → fous rires, morts drôles',
  '   choc     → ace, clutch, gros multi-kill',
  '   content  → victoire, RR gagnés',
  '   rage     → défaite, RR perdus',
  '',
  'Pas besoin d\'enlever le fond : Sklip le fait tout seul (une copie va dans « Détourées auto », ta photo',
  'n\'est pas touchée). Une photo déjà détourée (PNG transparent) est gardée telle quelle.',
  '',
  'Sans photo ici, Sklip détoure ta webcam au meilleur moment de la vidéo.',
  '',
].join('\r\n');

/** Crée « Têtes » avec la note ; renvoie le dossier. La note est celle de Sklip : remise à jour avec l'appli. */
function ensureDir(root) {
  const d = dir(root);
  fs.mkdirSync(d, { recursive: true });
  const note = path.join(d, 'LISEZ-MOI.txt');
  let old = null;
  try { old = fs.readFileSync(note, 'utf8'); } catch { /* pas encore de note */ }
  if (old !== README) fs.writeFileSync(note, README);
  return d;
}

/** Photos du dossier (noms seuls), triées. */
function list(root) {
  try { return fs.readdirSync(dir(root)).filter((n) => IMAGE.test(n)).sort(); } catch { return []; }
}

module.exports = { dir, ensureDir, list, README };
