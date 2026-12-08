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

const sizeOf = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/**
 * Copies de clips déposés (vidéos de travail, dossiers « Clips déposés ») et place prise (Sky 08/12).
 * `exported` : le montage a déjà été exporté (une vidéo dans <dossier>/montages) ; sans montage qui s'en sert, la
 * copie est « orpheline » (montage annulé, ancienne version d'un montage agrandi…).
 */
function copies(streamsDirs, workDirs) {
  const items = [];
  const used = [];
  for (const dir of streamsDirs) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const n of names) {
      const folder = path.join(dir, n);
      let s;
      try { s = JSON.parse(fs.readFileSync(path.join(folder, 'session.json'), 'utf8')); } catch { continue; }
      if (!s || !s.parts || !s.video) continue;
      used.push(s.video);
      if (!fs.existsSync(s.video)) continue;
      let exported = false;
      try { exported = fs.readdirSync(path.join(folder, 'montages')).some((f) => /\.mp4$/i.test(f)); } catch { /* pas encore exporté */ }
      items.push({ video: s.video, folder, title: s.title, size: sizeOf(s.video), exported });
    }
  }
  for (const dir of workDirs) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const n of names.filter((x) => /\.mp4$/i.test(x))) {
      const f = path.join(dir, n);
      if (!used.some((u) => same(u, f))) items.push({ video: f, folder: null, title: null, size: sizeOf(f), orphan: true });
    }
  }
  return { total: items.reduce((n, c) => n + c.size, 0), items };
}

/** Supprime les copies des montages déjà exportés et les orphelines (jamais `busy` : celle en cours d'analyse). */
function cleanup(list, busy = []) {
  let freed = 0;
  let count = 0;
  for (const c of list.items) {
    if (!(c.exported || c.orphan) || busy.some((b) => b && same(b, c.video))) continue;
    try { fs.rmSync(c.video, { force: true }); freed += c.size; count += 1; } catch { /* occupée : reste */ }
  }
  return { freed, count };
}

module.exports = { VIDEO_EXT, isVideo, inspect, compilTitle, workVideo, copies, cleanup };
