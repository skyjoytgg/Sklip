// Analyse qui n'avance plus (Sky 09/12 : un pote resté 2 h à 5 %, « environ 44 h », sans que rien ne le dise).
// Le moteur envoie un avancement au moins toutes les quelques secondes ; plus rien pendant STALL_MS (20 min) → l'accueil
// prévient « L'analyse semble bloquée » avec Arrêter et relancer / Annuler. Une pause (enregistrement OBS) ne compte pas.

// 20 min : une vraie analyse du live du 06/12 (2 h 20) reste au plus 51 s sans avancement sur le PC de Sky ;
// marge pour un PC 10 fois plus lent ou occupé par un jeu.
const STALL_MS = 20 * 60 * 1000;

/**
 * Met à jour `run.stalled` (analysisRunning) et renvoie true seulement au moment où elle vient de se bloquer
 * (pour ne l'écrire qu'une fois dans le journal). `run.lastProgressAt` : dernier avancement reçu.
 */
function checkStall(run, now = Date.now(), paused = false, limit = STALL_MS) {
  if (!run) return false;
  if (paused || !run.lastProgressAt) {          // en pause : le compteur repart à la reprise
    run.lastProgressAt = now;
    run.stalled = false;
    return false;
  }
  const stalled = now - run.lastProgressAt > limit;
  const fresh = stalled && !run.stalled;
  run.stalled = stalled;
  return fresh;
}

/** Un avancement vient d'arriver : l'analyse n'est plus bloquée. */
function progressed(run, now = Date.now()) {
  if (!run) return;
  run.lastProgressAt = now;
  run.stalled = false;
}

module.exports = { STALL_MS, checkStall, progressed };
