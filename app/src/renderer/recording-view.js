// Accueil → « Enregistrement » : est-ce que ça enregistre bien ? (Sky, 29/11)
// Transforme l'état envoyé par l'appli (OBS + status.json de la capture des pistes) en lignes simples à lire.

const TRACKS = [
  ['game', 'Jeu', 'Valorant pas encore ouvert : capté dès que tu le lances'],
  ['mic', 'Micro', 'micro introuvable : vérifie le micro par défaut de Windows'],
  ['discord', 'Discord', 'Discord pas ouvert'],
  ['music', 'Musique', "Spotify pas ouvert (normal si tu n'écoutes rien)"],
];
const QUIET = { game: 120, mic: 60, discord: 600, music: 600 };   // silence normal (menus, pote qui se tait…)
const STALE_MS = 10000;                                          // plus d'état depuis 10 s : la capture ne répond plus

const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h} h ${pad(m)}` : `${m} min ${pad(s % 60)}`;
};

const ago = (s) => (s < 60 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);

/** Une ligne par piste : { id, label, level: ok | info | warn | bad, text, meter (0 à 1) }. */
function trackRows(capture) {
  const tracks = (capture && capture.tracks) || {};
  return TRACKS.map(([id, label, missing]) => {
    const t = tracks[id];
    if (!t) return { id, label, level: 'info', text: 'démarrage…', meter: 0 };
    if (t.error && !t.source) return { id, label, level: 'bad', text: `erreur : ${t.error}`, meter: 0 };
    if (!t.source) return { id, label, level: id === 'mic' ? 'bad' : 'info', text: missing, meter: 0 };
    const meter = Math.min(1, Math.sqrt(t.level || 0) * 1.4);     // échelle douce : une voix normale remplit ~ la moitié
    if (t.heard_ago == null) {
      return { id, label, level: id === 'mic' && t.seconds > QUIET.mic ? 'warn' : 'info',
        text: id === 'mic' && t.seconds > QUIET.mic ? 'branché, mais rien entendu : ton micro est-il coupé ?' : 'branché, pas encore de son', meter };
    }
    if (t.heard_ago > QUIET[id]) {
      return { id, label, level: id === 'mic' ? 'warn' : 'info', text: `branché, silencieux depuis ${ago(t.heard_ago)}`, meter };
    }
    return { id, label, level: 'ok', text: 'son reçu', meter };
  });
}

/** Résumé en haut de la carte : { level, title, detail }. */
function verdict(st, now = Date.now()) {
  if (!st) return { level: 'info', title: '…', detail: '' };
  if (!st.obsConnected) return { level: 'warn', title: 'OBS pas connecté', detail: 'Ouvre OBS : Sklip se connecte tout seul.' };
  if (!st.recording) {
    return { level: 'info', title: "Pas d'enregistrement en cours",
      detail: 'Lance l’enregistrement dans OBS (ou ton live) : Sklip capte tes pistes et le montre ici.' };
  }
  const time = `depuis ${clock(now - st.since)}`;
  if (!st.captureEnabled) {
    return { level: 'warn', title: `OBS enregistre ${time}`, detail: 'Pistes séparées désactivées (Réglages) : seul le son de la vidéo OBS servira.' };
  }
  if (!st.capturing) return { level: 'bad', title: `OBS enregistre ${time}`, detail: "La capture des pistes n'a pas démarré : regarde le journal du live plus bas." };
  if (st.captureAge != null && st.captureAge > STALE_MS) {
    return { level: 'bad', title: `OBS enregistre ${time}`, detail: 'La capture des pistes ne répond plus : redémarre Sklip après le live.' };
  }
  const rows = trackRows(st.capture);
  if (rows.some((r) => r.level === 'bad')) return { level: 'bad', title: `Ça enregistre ${time}`, detail: 'Mais une piste a un problème (en rouge).' };
  if (rows.some((r) => r.level === 'warn')) return { level: 'warn', title: `Ça enregistre ${time}`, detail: 'Une piste est à vérifier (en orange).' };
  return { level: 'ok', title: `Ça enregistre bien ${time}`, detail: '' };
}

module.exports = { trackRows, verdict, clock };
