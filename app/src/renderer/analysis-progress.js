// Avancement de l'analyse affiché à l'accueil et dans la colonne de gauche : pourcentage + temps restant estimé.

/** « 42 % » */
function percent(a) {
  return `${Math.max(0, Math.min(100, Math.round((a && a.fraction ? a.fraction : 0) * 100)))} %`;
}

/**
 * Temps restant estimé d'après le temps déjà passé : depuis le 29/11 la barre avance au rythme du temps réel
 * (chaque étape a la part de la barre qu'elle prend en temps), donc l'estimation tient jusqu'au bout.
 */
function remaining(a, now = Date.now()) {
  if (!a || !a.running) return '';
  if (a.paused) return 'en pause';
  if (a.stalled) return '⚠️ bloquée ?';   // plus d'avancement depuis 20 min (stall-watch.js)
  if ((a.fraction || 0) >= 0.99) return 'presque fini';
  // Montage avec des clips déposés (Sky 09/12, « environ 44 h » chez un pote) : la barre a deux étapes
  // (assemblage 0–10 %, analyse 10–100 %) qui ne durent pas en proportion → chaque étape est estimée à part.
  const span = Array.isArray(a.span) && a.span[1] > a.span[0] ? a.span : null;
  const f = span ? Math.max(0, Math.min(1, ((a.fraction || 0) - span[0]) / (span[1] - span[0]))) : (a.fraction || 0);
  const assembling = span && span[1] < 1;
  const start = (span && a.phaseStartedAt) || a.startedAt || now;
  const elapsed = (now - start) / 1000;
  if (f < 0.03 || elapsed < 20) return assembling ? 'assemblage des clips…' : 'calcul du temps restant…';
  const left = (elapsed * (1 - f)) / f;
  const min = Math.round(left / 60);
  const txt = left < 60 ? "moins d'une minute" : min >= 90 ? `environ ${Math.round(min / 60)} h` : `environ ${min} min`;
  return assembling ? `assemblage des clips : ${txt}` : txt;
}

module.exports = { percent, remaining };
