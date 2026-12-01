// Retrouver ce qui venait du live pour un enregistrement OBS analysé « à la main » (Sky 30/11 : « si ma pote fait la
// maj et réanalyse, elle aura quand même tous les moments, y compris l'interaction avec le chat Twitch ? »).
// Quand l'analyse de fin de live a échoué, il ne reste que la vidéo : « Analyser une vidéo » repartait sans le chat,
// les raids, les marqueurs F9 ni les pistes audio séparées. Tout ça est pourtant encore sur le PC :
// - recordings.json : début / fin de chaque enregistrement OBS (heure du PC) ;
// - pending/twitch-*.json : chat, raids, viewers, clips (choisis ensuite d'après ces heures) ;
// - journal/live-*.json : les marqueurs F9 / Stream Deck ;
// - captures/<heure du début>/capture.json : les pistes audio (jeu, micro, Discord, musique), 7 jours.
const fs = require('node:fs');
const path = require('node:path');

const readJson = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; } };
const same = (a, b) => path.resolve(String(a)).toLowerCase() === path.resolve(String(b)).toLowerCase();

/** `rec` comme à la fin d'un live ({ start, stop, markers, capture }), ou null si Sklip n'a pas enregistré cette vidéo. */
function recoverRec(video, { dataDir, captureDirs }) {
  const r = readJson(path.join(dataDir, 'recordings.json'), []).find((x) => x && x.video && same(x.video, video));
  if (!r || !r.start) return null;
  const rec = { start: r.start, stop: r.stop || undefined, markers: [] };
  // Marqueurs : dans le journal de ce live (commencé à l'heure de l'enregistrement, à 2 min près).
  const jdir = path.join(dataDir, 'journal');
  let files = [];
  try { files = fs.readdirSync(jdir).filter((f) => /^live-\d+\.json$/.test(f)); } catch { /* pas de journal */ }
  for (const f of files) {
    const j = readJson(path.join(jdir, f), null);
    if (!j || Math.abs(Number(j.start) - r.start) > 120e3) continue;
    rec.markers = (j.events || []).filter((e) => e.kind === 'marker' && e.at).map((e) => ({ at: e.at, source: 'journal' }));
    break;
  }
  // Pistes audio de Sklip : la capture qui a démarré avec l'enregistrement (son dossier porte l'heure du début, à
  // quelques millisecondes près, d'où la recherche de la plus proche plutôt que du nom exact).
  let best = null;
  for (const dir of [path.join(dataDir, 'captures'), ...(captureDirs || [])]) {
    let subs = [];
    try { subs = fs.readdirSync(dir); } catch { continue; }
    for (const s of subs) {
      const info = readJson(path.join(dir, s, 'capture.json'), null);
      if (!info || !info.tracks || !info.started_at) continue;
      const gap = Math.abs(info.started_at * 1000 - r.start);
      if (gap <= 120e3 && (!best || gap < best.gap)) best = { gap, info };
    }
  }
  if (best) rec.capture = { info: best.info, record_started_at: r.start / 1000 };
  return rec;
}

module.exports = { recoverRec };
