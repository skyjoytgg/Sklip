// Fin du live → analyse → éditeur. Fonctions pures (testées dans test/pipeline.test.js) :
// on rassemble les moments venus d'ailleurs que l'image (Twitch, marqueurs) dans le temps de la vidéo.

const fs = require('node:fs');
const path = require('node:path');
const tm = require('./twitch-moments');

/** Marqueurs (raccourci clavier, Stream Deck) : instants en ms → moments dans le temps de l'enregistrement. */
function markerMoments(markers, recordStartMs) {
  if (!recordStartMs) return [];
  return markers
    .map((m) => ({ type: 'marker', t: Math.round((m.at - recordStartMs) / 10) / 100, meta: { source: m.source || 'raccourci' } }))
    .filter((m) => m.t >= 0);
}

/** Lit les fichiers Twitch « en attente » (un par live terminé). */
function readPendingTwitch(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /^twitch-.*\.json$/.test(f)).map((f) => {
    try { return { file: path.join(dir, f), ...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }; } catch { return null; }
  }).filter(Boolean);
}

/** Le live Twitch qui chevauche l'enregistrement (ou null). */
function pickTwitchData(pending, recordStartMs, recordStopMs) {
  const overlap = (d) => Math.min(d.endedAt, recordStopMs) - Math.max(d.startedAt, recordStartMs);
  const ok = pending.filter((d) => d.startedAt && d.endedAt && overlap(d) > 0);
  return ok.sort((a, b) => overlap(b) - overlap(a))[0] || null;
}

/** Moments Twitch dans le temps de l'enregistrement + stats (raids, peak). */
function twitchExtras(data, recordStartMs) {
  if (!data) return { moments: [], stats: {}, chat: [] };
  let moments = data.moments || [];
  // Si l'enregistrement n'était pas connu à la fin du live, on recale maintenant.
  if (!data.recordStartedAt && recordStartMs) moments = tm.streamToRecordingTime(moments, data.startedAt, recordStartMs);
  const viewers = (data.viewers || []).map((v) => v.viewers);
  return {
    moments,
    stats: {
      raids: (data.raids || []).map((r) => ({ channel: r.channel, viewers: r.viewers })),
      peak_viewers: viewers.length ? Math.max(...viewers) : null,
    },
    title: data.title || null,
    chat: tm.chatInRecordingTime(data.chat, data.recordStartedAt || recordStartMs || data.startedAt),
  };
}

/** Titre du dossier : titre du live Twitch, sinon « Stream du 25/11 ». */
function streamTitle(twitchTitle, date = new Date()) {
  if (twitchTitle && twitchTitle.trim()) return twitchTitle.trim();
  return `Stream du ${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** Session du moteur → données de l'éditeur pour un thème. */
/** Webcam à utiliser : celle trouvée dans ce stream (auto), sinon le réglage manuel, sinon aucune. */
function pickCam(cam, detected) {
  const rect = (c) => ({ x: c.x, y: c.y, w: c.w, h: c.h });
  if (!cam || cam.enabled === false) return { cam: null, source: 'none' };
  if (cam.auto !== false && detected) return { cam: rect(detected), source: 'auto' };
  return { cam: rect(cam), source: cam.auto !== false ? 'auto_failed' : 'manual' };
}

// Règles des rires / cris du moteur (engine/sklip_engine/analyze.py, VOICE_VERSION) : 3 = 07/12, moins de faux.
const VOICE_V = 3;
/** Ancien live à mettre à jour en arrière-plan (rires / cris refaits, piste Discord écoutée) ? */
const needsVoiceRefresh = (s) => !!s && !!s.video && ((s.voice_v || 0) < VOICE_V || !('discord_speech' in s));

function editorSession(session, theme, { cam, tracks } = {}) {
  const th = session.clips[theme] ? theme : session.themes[0];
  // Clips déposés (Medal…) : pas la webcam des réglages (elle est placée pour l'image du live), seulement celle
  // trouvée dans les clips.
  const picked = session.parts && !session.cam_detected ? { cam: null, source: 'none' } : pickCam(cam, session.cam_detected);
  return {
    stream: { title: session.title, duration: session.duration, video: session.video, folder: session.folder },
    parts: session.parts || null,
    overlaps: session.compil_overlaps || null,   // passages en double retirés à l'assemblage (clips qui se chevauchent)          // clips déposés : où chaque clip se trouve dans la vidéo de travail
    theme: th, themes: session.themes, target: (session.targets || {})[th] || session.target,
    moments: session.moments, clips: session.clips[th] || [],
    deaths: session.deaths || [],          // morts du streamer : pas de zoom quand il se fait tuer (Sky 13/12)
    cam: picked.cam, camSource: picked.source, camDetected: session.cam_detected || null,
    tracks: tracks || session.tracks || null,
    speech: (session.speech || []).slice().sort((a, b) => a[0] - b[0]),   // triées : recherche rapide (zoom rythmé)
    discordSpeech: (session.discord_speech || []).slice().sort((a, b) => a[0] - b[0]),   // les potes (rythme rapide)
    gameChat: session.game_chat || null,   // chat écrit du jeu déjà lu pendant l'analyse
    chat: session.chat || [],         // messages du chat (temps de la vidéo) : à afficher quand le streamer les lit     // quand le streamer parle : aimant et « Ajuster aux phrases » dans l'éditeur
  };
}

module.exports = { pickCam, markerMoments, readPendingTwitch, pickTwitchData, twitchExtras, streamTitle, editorSession,
  needsVoiceRefresh, VOICE_V };
