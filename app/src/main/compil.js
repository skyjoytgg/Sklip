// Montage à partir de clips déposés (Medal, ShadowPlay, OBS… — Sky 07/12) : ce qui ne dépend pas d'Electron.
// Les clips sont mis bout à bout par le moteur (engine/sklip_engine/compil.py), puis analysés comme un live.
// Les fichiers d'origine ne sont jamais déplacés ni modifiés.
const path = require('node:path');
const fs = require('node:fs');

const VIDEO_EXT = ['mp4', 'mkv', 'mov', 'webm', 'avi', 'flv', 'm4v', 'wmv'];
const isVideo = (f) => typeof f === 'string' && VIDEO_EXT.includes(path.extname(f).slice(1).toLowerCase());

/** Infos des fichiers déposés : seulement les vidéos qui existent, sans doublon. [{ path, name, size, mtime }]. */
function inspect(files) {
  const seen = new Set();
  const out = [];
  for (const f of files || []) {
    if (!isVideo(f)) continue;
    const key = path.resolve(f).toLowerCase();
    if (seen.has(key)) continue;
    let st;
    try { st = fs.statSync(f); } catch { continue; }
    if (!st.isFile() || st.size === 0) continue;
    seen.add(key);
    out.push({ path: f, name: path.parse(f).name, size: st.size, mtime: st.mtimeMs });
  }
  return out;
}

const pad = (n) => String(n).padStart(2, '0');
/** « Mes clips du 07/12 ». */
const compilTitle = (d = new Date()) => `Mes clips du ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
/** Vidéo de travail (les clips bout à bout) : dans la bibliothèque Sklip, jamais à côté des clips d'origine. */
const workVideo = (root, d = new Date()) => path.join(root, 'Clips déposés',
  `clips-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}.mp4`);

module.exports = { VIDEO_EXT, isVideo, inspect, compilTitle, workVideo };
