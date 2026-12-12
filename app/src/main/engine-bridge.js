// Pont entre l'appli et le moteur Python (sklip_engine).
// En dev : `python -m sklip_engine`. Une fois installé : l'exécutable PyInstaller dans resources/engine.

const { spawn } = require('node:child_process');
const path = require('node:path');

/**
 * Lit la sortie du moteur en UTF-8 sans casser les lettres accentuées (Sky 30/11 : « des losanges sur certains
 * sous-titres »). Les longues réponses (sous-titres) arrivent en plusieurs morceaux : un « é » coupé entre deux
 * morceaux devenait « �� ». Le décodeur garde la moitié de lettre en attendant la suite.
 */
function utf8Reader() {
  const dec = new (require('node:string_decoder').StringDecoder)('utf8');
  return (chunk) => (typeof chunk === 'string' ? chunk : dec.write(chunk));
}

/**
 * Demande envoyée au moteur, sans moitié d'emoji : un message du chat coupé au milieu d'un emoji (« \udc8f » tout
 * seul) faisait échouer l'analyse (« surrogates not allowed », chez une pote de Sky le 30/11).
 */
const LONE_SURROGATE = /\p{Cs}/gu;
const toEngine = (value) => JSON.stringify(value, (_k, v) => (typeof v === 'string' ? v.replace(LONE_SURROGATE, '') : v));

function engineCommand({ packaged, resourcesPath, devEngineDir }) {
  if (packaged) {
    return { cmd: path.join(resourcesPath, 'engine', 'sklip-engine.exe'), args: [], cwd: undefined };
  }
  // Python 3.13 de l'environnement préparé par engine/setup-dev.bat, sinon le Python du système.
  const venv = process.platform === 'win32'
    ? path.join(devEngineDir, '.venv', 'Scripts', 'python.exe')
    : path.join(devEngineDir, '.venv', 'bin', 'python');
  const python = require('node:fs').existsSync(venv) ? venv : (process.platform === 'win32' ? 'python' : 'python3');
  return { cmd: python, args: ['-m', 'sklip_engine'], cwd: devEngineDir };
}

/**
 * Lance une commande du moteur. `onProgress({fraction, message})` reçoit l'avancement.
 * Le moteur tourne en priorité basse pour ne pas faire baisser les FPS pendant le stream.
 */
function runEngine(location, command, params = {}, onProgress, onSpawn) {
  const { cmd, args, cwd } = engineCommand(location);
  return new Promise((resolve, reject) => {
    const env = { ...process.env, PYTHONIOENCODING: 'utf-8' };
    if (location.packaged) {
      // FFmpeg est livré avec l'installeur : on le met en tête du PATH du moteur.
      env.PATH = `${path.join(location.resourcesPath, 'ffmpeg')}${path.delimiter}${env.PATH || ''}`;
    }
    const child = spawn(cmd, [...args, command], { cwd, env, windowsHide: true });
    try { require('node:os').setPriority(child.pid, 10); } catch { /* pas bloquant */ }
    if (onSpawn && child.pid) onSpawn(child.pid);   // analyse : pour la mettre en pause pendant un enregistrement
    let buffer = '';
    let result = null;
    let error = null;
    const out = utf8Reader();
    const errText = utf8Reader();
    child.stdout.on('data', (chunk) => {
      buffer += out(chunk);
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, i).trim();
        buffer = buffer.slice(i + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if ((msg.type === 'progress' || msg.type === 'folder') && onProgress) onProgress(msg);   // folder : dossier du live choisi
        else if (msg.type === 'result') result = msg.data;
        else if (msg.type === 'error') error = new Error(msg.message);
      }
    });
    let stderr = '';
    // Seulement la fin (le message d'erreur) : un moteur bavard ne remplit plus la mémoire de Sklip.
    child.stderr.on('data', (c) => { stderr = (stderr + errText(c)).slice(-20000); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (error) reject(error);
      else if (code !== 0 || result === null) reject(new Error(`Moteur Sklip : échec (${code}) ${stderr.slice(-500)}`));
      else resolve(result);
    });
    child.stdin.end(toEngine(params));
  });
}

/**
 * Moteur qui reste ouvert pour les petites commandes (miniatures, cadrage, sous-titres…) : plus de ~1 s de
 * démarrage à chaque fois, et Whisper reste chargé (optimisation du 29/11). Les grosses tâches (analyse, export,
 * capture) gardent leur propre processus (pause, priorité). S'il plante, il est relancé à la demande suivante.
 * `spawnFn` : pour les tests.
 */
function killTreeOf(c) {
  try {
    if (process.platform === 'win32' && c.pid) require('node:child_process').spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 });
    else c.kill();
  } catch { /* déjà arrêté */ }
}

/**
 * `stuckMs` (Sky 09/12) : le moteur léger traite les demandes l'une après l'autre ; s'il ne répond plus du tout
 * pendant ce temps (miniature d'un clip abîmé ou pas encore téléchargé…), il est arrêté avec son FFmpeg, ses
 * demandes échouent et le suivant repart à neuf — avant, toutes les miniatures / cadrages / sous-titres attendaient
 * jusqu'au redémarrage de Sklip.
 */
function createWorker(location, { spawnFn = spawn, log = () => {}, idleMs = 5 * 60 * 1000, stuckMs = 10 * 60 * 1000,
  killFn = killTreeOf } = {}) {
  let child = null;
  let idle = null;   // fermé après 5 min sans demande : Whisper ne garde pas ~0,5 Go de mémoire pendant le jeu
  const rest = () => {
    clearTimeout(idle);
    if (!pending.size && child && idleMs) { idle = setTimeout(() => { if (!pending.size) api.close(); }, idleMs); if (idle.unref) idle.unref(); }
  };
  let nextId = 1;
  const pending = new Map();
  function start() {
    const { cmd, args, cwd } = engineCommand(location);
    const env = { ...process.env, PYTHONIOENCODING: 'utf-8' };
    if (location.packaged) env.PATH = `${path.join(location.resourcesPath, 'ffmpeg')}${path.delimiter}${env.PATH || ''}`;
    const c = spawnFn(cmd, [...args, 'serve'], { cwd, env, windowsHide: true });
    try { require('node:os').setPriority(c.pid, 10); } catch { /* pas bloquant */ }
    let buffer = '';
    const out = utf8Reader();
    const errText = utf8Reader();
    c.lastActivity = Date.now();
    const watch = stuckMs ? setInterval(() => {
      const busy = [...pending.values()].some((j) => j.child === c);
      if (!busy) { c.lastActivity = Date.now(); return; }
      if (Date.now() - c.lastActivity > stuckMs) {
        log(`moteur léger bloqué depuis ${Math.round(stuckMs / 60000)} min : relancé`);
        clearInterval(watch);
        killFn(c);
        fail(`ne répondait plus depuis ${Math.round(stuckMs / 60000)} min (relancé)`);
      }
    }, Math.min(15000, Math.max(50, stuckMs / 4))) : null;
    if (watch && watch.unref) watch.unref();
    c.stdout.on('data', (chunk) => {
      c.lastActivity = Date.now();
      buffer += out(chunk);
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, i).trim();
        buffer = buffer.slice(i + 1);
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        const job = pending.get(msg.id);
        if (!job) continue;
        if (msg.type === 'progress') { if (job.onProgress) job.onProgress(msg); }
        else if (msg.type === 'result') { pending.delete(msg.id); job.resolve(msg.data); rest(); }
        else if (msg.type === 'error') { pending.delete(msg.id); job.reject(new Error(msg.message)); rest(); }
      }
    });
    let stderr = '';
    c.stderr.on('data', (d) => { stderr = (stderr + errText(d)).slice(-2000); });
    const fail = (why) => {
      if (child === c) child = null;
      for (const [id, job] of pending) { if (job.child !== c) continue; pending.delete(id); job.reject(new Error(`Moteur Sklip : ${why} ${stderr.slice(-300)}`)); }
    };
    c.on('error', (e) => { log(`moteur léger : ${e.message}`); fail(e.message); });
    c.on('close', (code) => { if (watch) clearInterval(watch); fail(`arrêté (${code})`); });
    child = c;
  }
  const api = {
    run(command, params = {}, onProgress) {
      clearTimeout(idle);
      if (!child) start();
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject, onProgress, child });
        try { child.stdin.write(toEngine({ id, command, params }) + '\n'); } catch (e) { pending.delete(id); reject(e); }
      });
    },
    close() { clearTimeout(idle); if (child) { try { child.stdin.end(); } catch { /* déjà fermé */ } child = null; } },
    get running() { return !!child; },
  };
  return api;
}

module.exports = {
  utf8Reader, toEngine, runEngine, engineCommand, createWorker };
