// Où Sklip range ses fichiers : pistes audio capturées pendant le live, lives analysés, montages exportés.
// Le streamer choisit le disque (Sky 29/11 : « l'option de choisir le disque d'enregistrement »).
// L'enregistrement OBS, lui, reste là où OBS le met : Sklip ne touche jamais aux réglages d'OBS.

const fs = require('node:fs');
const path = require('node:path');

/** Disques du PC avec leur place libre : [{ letter: 'D', root: 'D:\\', free, total }] (octets). */
function listDrives({ statfs = fs.statfsSync, exists = fs.existsSync } = {}) {
  const out = [];
  for (let c = 67; c <= 90; c++) {              // C: à Z: (A: et B: : anciens lecteurs de disquettes)
    const letter = String.fromCharCode(c);
    const root = `${letter}:\\`;
    try {
      if (!exists(root)) continue;
      const s = statfs(root);
      const total = Number(s.blocks) * Number(s.bsize);
      if (!total) continue;                      // lecteur vide (DVD sans disque, carte absente)
      out.push({ letter, root, free: Number(s.bavail) * Number(s.bsize), total });
    } catch { /* lecteur réseau débranché, sans droits… */ }
  }
  return out;
}

/** Dossier de Sklip pour un disque ou un dossier choisi : « D:\ » → « D:\Sklip », un dossier reste tel quel. */
function rootFor(choice) {
  const raw = String(choice || '').trim();
  // « d: » seul = « dossier courant sur D: » pour Windows (CI v0.1.16) : c'est bien le disque qu'on veut.
  const p = /^[A-Za-z]:[\\/]?$/.test(raw) ? raw.slice(0, 2) + '\\' : path.win32.resolve(raw);
  return /^[A-Za-z]:\\?$/.test(p) ? path.win32.join(p.slice(0, 2) + '\\', 'Sklip') : p;
}

/** Tous les dossiers de Sklip : l'actuel d'abord, puis les anciens (les lives d'avant le changement restent visibles). */
function allRoots(current, old = []) {
  const seen = new Set();
  const out = [];
  for (const r of [current, ...(old || [])]) {
    if (!r) continue;
    const k = path.resolve(r).toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push(r); }
  }
  return out;
}

/** `folder` est-il DANS un des dossiers donnés ? */
function inside(folder, dirs) {
  if (typeof folder !== 'string' || !folder) return false;
  const f = path.resolve(folder).toLowerCase();
  return dirs.some((d) => f.startsWith(path.resolve(d).toLowerCase() + path.sep));
}

/** Le dossier peut-il recevoir les fichiers de Sklip ? (créé au besoin, essai d'écriture) */
function checkWritable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.sklip-test-${process.pid}`);
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

/** Nouveau dossier choisi : l'ancien est gardé dans la liste des anciens (ses lives restent dans Sklip). */
function switchRoot(settings, newRoot, currentRoot) {
  const old = allRoots(currentRoot, settings.oldLibraryRoots || [])
    .filter((r) => path.resolve(r).toLowerCase() !== path.resolve(newRoot).toLowerCase());
  return { libraryRoot: newRoot, oldLibraryRoots: old.slice(0, 10) };
}

/** Copie les petits dossiers personnels (« Mes musiques », « Mes têtes ») vers le nouveau dossier, sans rien écraser
 * ni effacer l'ancien. `dirs` : fonctions root → dossier (music.userDir, faces.dir). */
function carryPersonal(fromRoot, toRoot, dirs) {
  let n = 0;
  for (const dirOf of dirs) {
    const src = dirOf(fromRoot);
    const dst = dirOf(toRoot);
    if (!fs.existsSync(src) || path.resolve(src).toLowerCase() === path.resolve(dst).toLowerCase()) continue;
    fs.cpSync(src, dst, { recursive: true, force: false, errorOnExist: false });
    n++;
  }
  return n;
}

module.exports = { listDrives, rootFor, allRoots, inside, checkWritable, switchRoot, carryPersonal };
