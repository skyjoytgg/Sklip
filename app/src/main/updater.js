/**
 * Mises à jour proposées dans Sklip (Sky, 29/11 : « quand une maj est dispo elle soit proposée, ça ne se met pas à
 * jour automatiquement chez mes potes »).
 *
 * Avant : checkForUpdatesAndNotify() une seule fois au lancement, téléchargement silencieux, installation seulement à
 * la fermeture → un pote qui ferme Sklip avant la fin du téléchargement (ou ne le ferme jamais) reste sur l'ancienne
 * version, sans rien voir. Maintenant : recherche au lancement puis toutes les 2 h, avancement du téléchargement
 * affiché, et bandeau « Redémarrer pour mettre à jour » dès que c'est prêt (sinon : installée à la fermeture).
 */
const EVERY_MS = 2 * 60 * 60 * 1000;

function createUpdater({ autoUpdater, log, onChange, every = EVERY_MS, setTimer = setInterval }) {
  let state = { status: 'idle' };          // idle | checking | downloading | ready | error
  const set = (patch) => { state = { ...state, ...patch }; onChange(state); };

  autoUpdater.logger = log;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => { if (state.status !== 'ready') set({ status: 'checking' }); });
  autoUpdater.on('update-available', (info) => set({ status: 'downloading', version: info && info.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => { if (state.status !== 'ready') set({ status: 'idle' }); });
  autoUpdater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round((p && p.percent) || 0) }));
  autoUpdater.on('update-downloaded', (info) => set({ status: 'ready', version: (info && info.version) || state.version }));
  autoUpdater.on('error', (e) => {
    log.warn('Mise à jour :', e && e.message ? e.message : e);
    // Hors ligne, GitHub injoignable… : on réessaiera à la prochaine recherche, sans gêner.
    if (state.status !== 'ready') set({ status: 'idle' });
  });

  const check = () => {
    if (state.status === 'ready' || state.status === 'downloading') return;
    Promise.resolve().then(() => autoUpdater.checkForUpdates()).catch((e) => log.warn('Mise à jour :', e && e.message));
  };

  return {
    start() { check(); setTimer(check, every); },
    check,
    state: () => state,
    /** Redémarre Sklip sur la nouvelle version (installation silencieuse, puis relance). */
    install() {
      if (state.status !== 'ready') return false;
      autoUpdater.quitAndInstall(true, true);
      return true;
    },
  };
}

module.exports = { createUpdater, EVERY_MS };
