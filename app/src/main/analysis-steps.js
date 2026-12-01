// Où une analyse s'est arrêtée (Sky 30/11 : « qu'elle sache où ça s'est arrêté à cause d'un bug »). Le moteur note
// l'étape en cours et ses essais dans <dossier du live>\.sklip\etapes.json (engine/sklip_engine/checkpoint.py).
const fs = require('node:fs');
const path = require('node:path');

const MAX_TRIES = 2;                     // comme checkpoint.MAX_TRIES
// Étapes indispensables : jamais sautées (sans elles, pas de clips).
const CORE = new Set(['image', 'hud', 'kills']);
const LABELS = {
  image: "Analyse de l'image", hud: 'Lecture du score et des joueurs en vie', kills: 'Recherche des kills',
  cam: 'Recherche de la webcam', voice: 'Écoute de ta voix, des rires et des cris', endgame: 'Victoires, défaites et RR',
  ceremony: 'Bannières de fin de round', roster: 'Qui joue quel agent', gamechat: 'Lecture du chat du jeu',
  chatread: 'Messages du chat lus à voix haute', vocal: 'Vocal du jeu : qui parle',
  discord: 'Discord : ce que disent tes potes', focus: 'Cadrage des clips webcam',
};

/** { step, label, tries, willSkip } : l'étape où l'analyse d'avant s'est arrêtée, ou null. */
function stoppedAt(folder) {
  if (!folder) return null;
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(folder, '.sklip', 'etapes.json'), 'utf8')); } catch { return null; }
  const step = d && d.current;
  if (!step) return null;
  const tries = Number((d.attempts || {})[step]) || 1;
  return { step, label: LABELS[step] || step, tries, willSkip: !CORE.has(step) && tries >= MAX_TRIES };
}

/** Texte du journal pour les étapes sautées par le filet de sécurité. */
function skippedText(skipped) {
  return (skipped || []).map((s) => `${s.label || LABELS[s.step] || s.step} (${s.reason})`).join(' · ');
}

module.exports = { stoppedAt, skippedText, LABELS, MAX_TRIES };
