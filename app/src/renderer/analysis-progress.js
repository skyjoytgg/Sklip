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
  const f = a.fraction || 0;
  if (f >= 0.99) return 'presque fini';
  const elapsed = (now - (a.startedAt || now)) / 1000;
  if (f < 0.03 || elapsed < 20) return 'calcul du temps restant…';
  const left = (elapsed * (1 - f)) / f;
  if (left < 60) return "moins d'une minute";
  const min = Math.round(left / 60);
  return min >= 90 ? `environ ${Math.round(min / 60)} h` : `environ ${min} min`;
}

module.exports = { percent, remaining };
