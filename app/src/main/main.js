// Processus principal d'Electron : fenêtre, OBS (lecture seule), moteur, réglages.

const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, Notification, globalShortcut, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { ObsWatcher } = require('./obs-watcher');
const { runEngine, createWorker } = require('./engine-bridge');
const { Settings, themeTargets } = require('./settings');
const { TwitchAuth, TwitchLive } = require('./twitch');
const tm = require('./twitch-moments');
const perf = require('./perf');
const { Logger } = require('./logger');
const pipeline = require('./pipeline');
const clipsLib = require('./clips');
const studioApps = require('./studio-apps');
const musicLib = require('./music');
const facesLib = require('./faces');
const { autoExport } = require('./auto-export');
const style = require('../renderer/style-model');
const { StyleStore } = require('./style-store');
let styleStoreInst = null;
const styleStore = () => (styleStoreInst = styleStoreInst || new StyleStore(path.join(app.getPath('userData'), 'style.json')));
const { Agents, cropTransparent } = require('./agents');
let agents = null;   // images des agents Valorant (vocal du jeu → agent en grand sur la vidéo)
const agentsService = () => (agents = agents || new Agents(path.join(app.getPath('userData'), 'agents'),
  { crop: (buf) => cropTransparent(nativeImage, buf) }));
const { Markers } = require('./markers');
const { LiveAnalyzer } = require('./live-analysis');
const { FriendService, PRESENCE_EVERY } = require('./friends');
const { RelayBox } = require('./relay');
const steps = require('./analysis-steps');
const { recoverRec } = require('./recover-live');
const { LiveJournal, captureEvent } = require('./live-journal');
const lives = require('./lives');
const { readCam, readScenes, READ_ZONES } = require('./obs-scenes');
const { buildSegments, sameCam } = require('./segments');
const precheck = require('./precheck');
const storage = require('./storage');
const { createQueue, createPauser } = require('./analysis-control');
const discordBotLib = require('./discord-bot');
const compilLib = require('./compil');

let win = null;
let obs = null;
let settings = null;
let twitch = null;
let twitchLive = null;
let obsTimes = { recordStartedAt: null, recordStoppedAt: null };
let markers = [];          // appuis sur le raccourci marqueur pendant l'enregistrement : [{ at, source }]
let analysisRunning = null;
const stallWatch = require('./stall-watch');
let restartWanted = false;     // « Arrêter et relancer » une analyse bloquée
// Une analyse à la fois (les autres attendent) ; gelée pendant un enregistrement OBS (analysis-control.js).
const analysisQueue = createQueue({ onChange: () => pushAnalysisState() });
const analysisPause = createPauser({
  setPaused: (pid, paused) => runEngine(engineLocation(), 'pause', { pid, paused }),
  onChange: (st) => {
    if (analysisRunning) {
      log.info(st.paused ? 'Analyse en pause (enregistrement en cours)' : 'Analyse reprise');
      jadd('analysis', st.paused ? 'Analyse précédente en pause pendant l’enregistrement' : 'Analyse précédente reprise', {});
    }
    pushAnalysisState();
  },
});
function setAnalysisPaused(paused) {
  if (!!analysisPause.wanted !== !!paused) log.info(paused ? 'Analyse : en pause (enregistrement OBS en cours)' : 'Analyse : reprise');
  analysisPause.want(paused);
  pushAnalysisState();
}
let markerService = null;
let audioCapture = null;
let liveAnalyzer = null;   // mode « pendant le stream »   // { folder, done: Promise<info> } pendant un enregistrement OBS
let friendService = null; // amis de confiance (réactions sur aces / clutchs)
let discordBot = null;     // bot Discord du streamer : qui parle quand pendant l'enregistrement
let sharedChatTimer = null; // pendant l'enregistrement : relevé du chat partagé Twitch toutes les minutes
let log = { info() {}, warn() {}, error() {} };   // remplacé par le vrai journal au démarrage
let journal = null;        // journal du live (frise de l'accueil)
let overlayWarned = new Set(); // overlays gênants déjà signalés dans le journal de ce live
let sceneLog = [];         // pendant l'enregistrement : scène OBS + webcam [{ at, scene, cam, full }]
let gameLog = [];          // pendant l'enregistrement : catégorie Twitch [{ at, game }]
const jadd = (...a) => journal && journal.add(...a);

// Jetons Twitch chiffrés avec le coffre de Windows (safeStorage / DPAPI).
function tokenStore() {
  const file = path.join(app.getPath('userData'), 'twitch.bin');
  return {
    load() {
      try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(file))); } catch { return null; }
    },
    save(tokens) {
      if (!tokens) { fs.rmSync(file, { force: true }); return; }
      fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(tokens)));
    },
  };
}

// Clé du bot Discord : chiffrée comme les jetons Twitch, jamais écrite dans le journal.
function botKeyStore() {
  const file = path.join(app.getPath('userData'), 'discord-bot.bin');
  return {
    load() {
      try { return safeStorage.decryptString(fs.readFileSync(file)); } catch { /* pas encore de clé */ }
      // Version de développement : la clé de Sky rangée dans .secrets (jamais dans git) est reprise une fois.
      if (!app.isPackaged) {
        try {
          const k = fs.readFileSync(path.join(__dirname, '..', '..', '..', '.secrets', 'discord-bot.txt'), 'utf8').trim();
          if (discordBotLib.validKey(k)) { this.save(k); return k; }
        } catch { /* pas de fichier */ }
      }
      return null;
    },
    save(key) {
      if (!key) { fs.rmSync(file, { force: true }); return; }
      fs.writeFileSync(file, safeStorage.encryptString(key));
    },
  };
}

function botStatus() {
  const key = botKeyStore().load();
  const appId = key ? discordBotLib.appIdFromKey(key) : null;
  const guilds = discordBot ? discordBot.guilds().map((g) => ({ ...g, invite: discordBotLib.inviteUrl(appId, g.id) })) : [];
  return { hasKey: !!key, invite: discordBotLib.inviteUrl(appId), ...(discordBot ? discordBot.status : { state: 'off' }), guilds };
}

async function startDiscordBot() {
  if (discordBot) { await discordBot.stop(); discordBot = null; }
  const key = botKeyStore().load();
  if (!key) { send('discord:state', botStatus()); return; }
  // Vocal partagé avec les autres streamers Sklip : par le serveur Sklip, avec la connexion Twitch.
  const getRelay = () => (relayUrl() && myLogin()
    ? new RelayBox({ url: relayUrl(), getToken: () => (devLogin() ? `dev:${devLogin()}` : twitch.accessToken()) }) : null);
  discordBot = new discordBotLib.DiscordBot({ key, log, getRelay });
  discordBot.on('state', () => send('discord:state', botStatus()));
  discordBot.on('event', (label, level) => jadd('audio', label, { level: level === 'warn' ? 'warn' : 'ok' }));
  await discordBot.start();
  if (audioCapture && obsTimes.recordStartedAt && !obsTimes.recordStoppedAt) discordBot.setRecording(audioCapture.folder);
}

function startTwitchLive() {
  if (twitchLive) twitchLive.stop();
  if (!twitch.isConnected()) return;
  twitchLive = new TwitchLive(twitch);
  twitchLive.on('streamOnline', (d) => { jadd('twitch', 'Live Twitch détecté'); send('twitch:event', { type: 'online', ...d }); });
  twitchLive.on('raid', (r) => {
    jadd('twitch', `Raid de ${r.channel || '?'}`, { detail: r.viewers ? `${r.viewers} viewers` : '' });
    send('twitch:event', { type: 'raid', ...r });
  });
  twitchLive.on('marker', (m) => send('twitch:event', { type: 'marker', ...m }));
  twitchLive.on('error', (e) => { log.warn('Twitch :', e); send('twitch:error', { message: String(e && e.message || e) }); });
  twitchLive.on('streamOffline', (data) => {
    jadd('twitch', 'Fin du live Twitch');
    onTwitchStreamEnded(data).catch((e) => send('twitch:error', { message: e.message }));
  });
  twitchLive.start();
}

/** Fin du live : clips des viewers + conversion de tout en moments, sauvegardés pour l'analyse. */
async function onTwitchStreamEnded(data) {
  const s = settings.get();
  const clips = await twitch.getClips(twitch.tokens.user.id, new Date(data.startedAt).toISOString(),
    new Date(data.endedAt).toISOString()).catch(() => []);
  let moments = [
    ...tm.raidMoments(data.raids, data.startedAt),
    ...tm.viewerPeakMoments(data.viewers, data.startedAt, s.viewerPeak),
    ...tm.chatSpikeMoments(data.chat, data.startedAt, { keywords: s.chatKeywords }),
    ...tm.chatMarkerMoments(data.chat, data.startedAt),
    ...tm.viewerClipMoments(clips, data.startedAt),
  ];
  if (obsTimes.recordStartedAt) moments = tm.streamToRecordingTime(moments, data.startedAt, obsTimes.recordStartedAt);
  const dir = path.join(app.getPath('userData'), 'pending');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `twitch-${data.startedAt}.json`);
  fs.writeFileSync(file, JSON.stringify({ ...data, clips, moments, recordStartedAt: obsTimes.recordStartedAt }, null, 2));
  send('twitch:event', { type: 'offline', file, moments: moments.length });
}

const engineLocation = () => ({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  devEngineDir: path.join(__dirname, '..', '..', '..', 'engine'),
});

/** Arrête un processus et tout ce qu'il a lancé (moteur + FFmpeg). Gelé (pause) ou non, ça marche. */
function killTree(pid) {
  try {
    require('node:child_process').spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 10000 });
  } catch (e) { log.warn('Arrêt du moteur :', e); }
}

const libraryRoot = () => settings.get().libraryRoot || path.join(app.getPath('documents'), 'Sklip');
const defaultRoot = () => path.join(app.getPath('documents'), 'Sklip');
/** Dossier actuel de Sklip puis les anciens (avant un changement de disque) : leurs lives restent visibles. */
const libraryRoots = () => storage.allRoots(libraryRoot(), [...(settings.get().oldLibraryRoots || []), defaultRoot()]);
const streamsDirs = () => libraryRoots().map((r) => path.join(r, 'Streams'));

/** Musiques libres de droits : le pack de Sklip + « Mes musiques » (durée lue par le moteur, gardée en cache). */
async function listMusic() {
  const pack = musicLib.packDir({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appDir: path.join(__dirname, '..', '..') });
  const files = [...musicLib.audioFiles(pack), ...musicLib.audioFiles(musicLib.userDir(libraryRoot()))];
  if (!files.length) return [];
  const r = await lightEngine().run('music-scan', { files, cache: path.join(app.getPath('userData'), 'musiques.json') });
  return r.tracks.map((t) => ({ ...t, mine: !path.resolve(t.file).toLowerCase().startsWith(path.resolve(pack).toLowerCase() + path.sep) }));
}

// Petites commandes (éditeur, miniatures…) : moteur qui reste ouvert, réponse sans ~1 s de démarrage (29/11).
// Les grosses (analyse, export, capture…) gardent leur propre processus : pause, priorité basse, journal.
const LIGHT_COMMANDS = new Set(['thumb', 'thumbnail', 'focus', 'find-cam', 'transcribe', 'game-chat', 'music-scan', 'select',
  'themes', 'version', 'encoder', 'bpm', 'sfx', 'clip-info']);
let engineWorker = null;
const lightEngine = () => engineWorker || (engineWorker = createWorker(engineLocation(), { log: (m) => log.warn(m) }));

/** Lance une commande du moteur (avec avancement envoyé à l'interface) et note les erreurs dans le journal. */
async function engine(command, params = {}) {
  log.info(`Moteur : ${command}`);
  const t0 = Date.now();
  let lastStage = '';
  try {
    if (LIGHT_COMMANDS.has(command)) {
      const r = await lightEngine().run(command, params, (p) => send('engine:progress', { command, ...p }));
      log.info(`Moteur : ${command} terminé en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      return r;
    }
    const r = await runEngine(engineLocation(), command, params, (p) => {
      if (p.type === 'folder') {               // dossier du live choisi : noté pour reprendre après une interruption
        if (command === 'analyze' && analysisRunning) { analysisRunning.folder = p.path; pending.update({ folder: p.path }); }
        return;
      }
      if ((command === 'analyze' || command === 'assemble') && analysisRunning) {
        // Clips déposés : assemblage puis analyse sur UNE barre (assemblage 0-10 %, analyse 10-100 %, Sky 08/12).
        const [lo, hi] = analysisRunning.span || [0, 1];
        p = { ...p, fraction: lo + (Number(p.fraction) || 0) * (hi - lo) };
        Object.assign(analysisRunning, { fraction: p.fraction, message: p.message });
        if (analysisRunning.stalled) { analysisRunning.stalled = false; pushAnalysisState(); }
        stallWatch.progressed(analysisRunning);
      }
      // Chaque nouvelle étape de l'analyse dans le journal (rapport du 30/11 : une analyse jamais finie chez un pote,
      // sans savoir à quelle étape elle bloquait).
      const stage = String(p.message || '').replace(/\s*[\d.,]+\s*%.*$/, '').replace(/\s*\(.*\)$/, '').slice(0, 80);
      if (command === 'analyze' && stage && stage !== lastStage) {
        lastStage = stage;
        log.info(`Analyse : ${stage} (${Math.round((p.fraction || 0) * 100)} %, ${Math.round((Date.now() - t0) / 1000)} s)`);
      }
      send('engine:progress', { command, ...p });
    }, command === 'analyze' || command === 'assemble' ? (pid) => analysisPause.attach(pid) : undefined);
    if (command === 'analyze' || command === 'assemble') analysisPause.detach();
    log.info(`Moteur : ${command} terminé en ${Math.round((Date.now() - t0) / 1000)} s`);
    return r;
  } catch (e) {
    if (command === 'analyze' || command === 'assemble') analysisPause.detach();
    log.error(`Moteur : ${command} a échoué :`, e);
    throw e;
  }
}

/** Reprend l'analyse interrompue (Sklip fermé, planté, échouée ou bloquée) là où elle en était. */
function resumeInterrupted() {
  const p = interrupted;
  interrupted = null;
  pushAnalysisState();
  if (!p) return Promise.resolve(null);
  if (p.kind === 'again' && p.folder) return reanalyze(p.folder);
  if (p.video && fs.existsSync(p.video)) return runAnalysis(p.video, { ...(p.rec || {}), folder: p.folder || undefined, startedAt: undefined, span: undefined });
  return Promise.reject(new Error('La vidéo de cette analyse est introuvable (déplacée ou supprimée ?).'));
}

const pendingDir = () => path.join(app.getPath('userData'), 'pending');

/**
 * Analyse en cours notée sur le disque (Sky, 29/11 : « ajoute une reprise d'analyse ») : si Sklip est fermé ou
 * plante pendant une analyse, l'accueil propose de la reprendre — le moteur repart de ce qui est déjà fait
 * (morceaux de l'image, score, voix… gardés dans le dossier du live).
 */
const pending = {
  file: () => path.join(app.getPath('userData'), 'analyse-en-cours.json'),
  read() { try { return JSON.parse(fs.readFileSync(this.file(), 'utf8')); } catch { return null; } },
  write(o) { try { fs.writeFileSync(this.file(), JSON.stringify(o)); } catch (e) { log.warn('Analyse en cours :', e); } },
  update(o) { const cur = this.read(); if (cur) this.write({ ...cur, ...o }); },
  clear() { try { fs.rmSync(this.file(), { force: true }); } catch { /* déjà parti */ } },
};
let updater = null;            // mises à jour (updater.js), seulement dans l'appli installée
let interrupted = null;        // analyse interrompue trouvée au lancement (Accueil : Reprendre / Abandonner)
let quitting = false;          // Sklip se ferme : l'analyse coupée reste notée pour être reprise
let cancelling = false;        // bouton « Annuler »

/**
 * Analyse complète d'une vidéo → dossier du stream (session.json) → l'éditeur peut l'ouvrir.
 * `rec` : instants de début/fin de l'enregistrement OBS (pour caler Twitch et les marqueurs), absent pour une vidéo choisie à la main.
 */
function runAnalysis(video, rec = {}) {
  return analysisQueue.add(rec.title || path.parse(video).name, () => runAnalysisNow(video, rec));
}

async function runAnalysisNow(video, rec = {}) {
  if (quitting) throw new Error('Sklip se ferme');
  let keepPending = false;
  const s = settings.get();
  const tw = rec.start ? pipeline.pickTwitchData(pipeline.readPendingTwitch(pendingDir()), rec.start, rec.stop || Date.now()) : null;
  const extras = pipeline.twitchExtras(tw, rec.start);
  const extraMoments = [...extras.moments, ...pipeline.markerMoments(rec.markers || [], rec.start)];
  const title = rec.title || pipeline.streamTitle(extras.title, rec.start ? new Date(rec.start) : new Date());
  analysisRunning = { video, title, startedAt: rec.startedAt || Date.now(), fraction: rec.span ? rec.span[0] : 0,
    span: rec.span || null, phaseStartedAt: Date.now(), folder: rec.folder || null };
  pending.write({ kind: 'video', video, rec, title, folder: rec.folder || null, at: Date.now() });
  pushAnalysisState();
  const t0 = Date.now();
  if (rec.start) {
    const n = rec.partialScans ? rec.partialScans.length : 0;
    jadd('analysis', 'Analyse lancée', { detail: n ? `${n} morceau(x) déjà analysé(s) pendant le live` : '' });
  }
  // Icônes des agents (pour savoir qui parle dans le vocal du jeu) : sans connexion, l'analyse se fait sans.
  const agentsDir = await agentsService().ensureIcons().catch(() => null);
  try {
    const session = await engine('analyze', {
      video, root: libraryRoot(), title: rec.title === undefined && !rec.start ? path.parse(video).name : title,
      themes: s.themes, target: themeTargets(s), extra_moments: extraMoments, extra_stats: extras.stats,
      day: new Date(rec.start || Date.now()).toISOString().slice(0, 10), capture: rec.capture || undefined,
      record_started_at: rec.start ? rec.start / 1000 : undefined,
      partial_scans: rec.partialScans && rec.partialScans.length ? rec.partialScans : undefined,
      segments: rec.segments || undefined,
      chat: extras.chat && extras.chat.length ? extras.chat : undefined,
      agents_dir: agentsDir || undefined,
      folder: rec.folder || undefined,               // reprise : même dossier, ce qui est fait n'est pas refait
      compil: rec.compil || undefined,               // clips déposés : un morceau par clip (thème « Mes clips »)
    });
    settings.update({ lastSessionFolder: session.folder });
    if (friendService && rec.start) friendService.requestForSession(session).catch((e) => log.warn('Amis :', e));
    log.info(`Analyse terminée : ${session.moments.length} moments → ${session.folder}`);
    if (session.skipped_steps && session.skipped_steps.length) {
      // Filet de sécurité : des étapes facultatives plantaient, l'analyse a fini sans elles.
      const txt = steps.skippedText(session.skipped_steps);
      log.warn(`Analyse : étapes sautées : ${txt}`);
      jadd('analysis', 'Analyse finie sans certaines étapes', { detail: `${txt}. Envoie le rapport à Sky pour qu'il corrige.`, level: 'error' });
    }
    if (rec.start) {
      const nClips = Object.values(session.clips || {}).reduce((n, c) => n + c.length, 0);
      jadd('analysis', `Analyse terminée : ${session.moments.length} moments, ${nClips} clips`,
        { detail: `en ${Math.max(1, Math.round((Date.now() - t0) / 60000))} min · ${session.title}` });
    }
    send('analysis:done', { folder: session.folder, title: session.title, stats: session.stats });
    // Option « exporter tout seul à la fin du live » : les montages sont prêts à poster (retouchables ensuite).
    const exporting = rec.start && s.autoExport ? runAutoExport(session) : null;
    if (!exporting && Notification.isSupported() && (!win || !win.isFocused())) {
      new Notification({ title: 'Sklip : tes montages sont prêts', body: `${session.title} — ${session.stats.kills} kills, ${session.stats.multikills} multi-kills` }).show();
    }
    return { folder: session.folder };
  } catch (e) {
    if (cancelling) {
      // Annulée : le dossier commencé par cette analyse (sans session.json) est retiré. L'enregistrement OBS ne bouge pas.
      const f = analysisRunning && analysisRunning.folder;
      if (f && !rec.folder && inLibrary(f) && !fs.existsSync(path.join(f, 'session.json'))) {
        try { fs.rmSync(f, { recursive: true, force: true }); } catch (err) { log.warn('Dossier de l’analyse annulée :', err); }
      }
      if (rec.start) jadd('analysis', 'Analyse annulée', {});
      throw new Error('Analyse annulée');
    }
    const restart = restartWanted;
    restartWanted = false;
    if (rec.start && !quitting && !restart) jadd('analysis', "L'analyse a échoué", { detail: String((e && e.message) || e), level: 'error' });
    // Échec : l'analyse reste proposée (« Relancer »), avec tout ce qui venait du live (chat Twitch, marqueurs,
    // pistes audio) — avant, ces infos étaient oubliées et une nouvelle analyse repartait de la vidéo seule.
    if (!quitting) {
      keepPending = true;
      const p = pending.read();
      if (p) interrupted = { ...p, failed: String((e && e.message) || e).slice(0, 300), stoppedAt: steps.stoppedAt(p.folder) };
      // Analyse bloquée arrêtée par « Arrêter et relancer » : elle repart toute seule de ce qui était déjà fait.
      if (restart && p) {
        log.warn('Analyse bloquée : relancée');
        setTimeout(() => { resumeInterrupted().catch((err) => log.warn('Relance de l’analyse :', err)); }, 500);
        throw new Error('Analyse relancée');
      }
    }
    throw e;
  } finally {
    if (!quitting && !keepPending) pending.clear();
    cancelling = false;
    analysisRunning = null;
    pushAnalysisState();
  }
}

/**
 * Clips déposés (Medal, ShadowPlay, OBS… — Sky 07/12) : mis bout à bout dans une vidéo de travail (bibliothèque
 * Sklip, dossier « Clips déposés »), puis analysés comme un live → thème « Mes clips », un morceau par clip.
 * `best` : garder seulement le meilleur passage de chaque clip (sinon les clips entiers). Les originaux ne bougent pas.
 */
function runCompil(files, best = true) {
  const list = compilLib.inspect(files).map((c) => c.path);
  if (!list.length) throw new Error('Aucune vidéo parmi les fichiers choisis.');
  const title = compilLib.compilTitle();
  return analysisQueue.add(title, async () => {
    if (quitting) throw new Error('Sklip se ferme');
    const startedAt = Date.now();
    analysisRunning = { video: list[0], title, startedAt, phaseStartedAt: startedAt, fraction: 0, folder: null, message: `Assemblage de ${list.length} clip(s)`, span: [0, 0.1] };
    pushAnalysisState();
    let a;
    const out = compilLib.workVideo(libraryRoot());
    try {
      a = await engine('assemble', { files: list, out });
    } catch (e) {
      const stopped = cancelling;
      cancelling = false;
      analysisRunning = null;
      pushAnalysisState();
      try { fs.rmSync(`${out}.part.mp4`, { force: true }); } catch { /* occupé */ }   // assemblage commencé
      throw stopped ? new Error('Analyse annulée') : e;
    }
    if (a.skipped && a.skipped.length) log.warn(`Clips illisibles laissés de côté : ${a.skipped.map((f) => path.basename(f)).join(', ')}`);
    log.info(`Clips déposés : ${a.parts.length} assemblé(s) → ${a.video}`);
    try {
      return await runAnalysisNow(a.video, { title, startedAt, span: [0.1, 1], compil: { parts: a.parts, best: best !== false, overlaps: a.overlaps || [] } });
    } catch (e) {
      // Annulée : la vidéo de travail ne sert plus (échec : gardée, « Relancer l'analyse » en a besoin).
      if (/annulée/.test(String(e && e.message))) { try { fs.rmSync(a.video, { force: true }); } catch { /* occupé */ } }
      throw e;
    }
  });
}

/**
 * Ajouter des clips à un montage « Mes clips » déjà fait (Sky 08/12) : nouvelle vidéo de travail = l'ancienne + les
 * nouveaux clips (les anciens morceaux gardent leurs temps), analyse refaite dans le même dossier, et l'éditeur
 * ajoute les nouveaux morceaux à la fin du montage retouché (editor-model.appendParts).
 */
function runCompilAppend(folder, files, best = true) {
  if (!inLibrary(folder)) throw new Error('Dossier hors de la bibliothèque Sklip');
  const old = loadSession(folder);
  if (!old || !old.parts) throw new Error("Ce montage n'est pas fait avec des clips déposés.");
  if (!old.video || !fs.existsSync(old.video)) throw new Error('La vidéo de travail de ce montage est introuvable : fais un nouveau montage.');
  const have = new Set(old.parts.map((p) => path.resolve(p.file || '').toLowerCase()));
  const list = compilLib.inspect(files).map((c) => c.path).filter((f) => !have.has(path.resolve(f).toLowerCase()));
  if (!list.length) throw new Error('Ces clips sont déjà dans le montage.');
  return analysisQueue.add(old.title, async () => {
    if (quitting) throw new Error('Sklip se ferme');
    const startedAt = Date.now();
    analysisRunning = { video: list[0], title: old.title, startedAt, phaseStartedAt: startedAt, fraction: 0, folder, message: `Ajout de ${list.length} clip(s)`, span: [0, 0.1] };
    pushAnalysisState();
    const out = compilLib.workVideo(libraryRoot());
    let a;
    try {
      a = await engine('assemble', { files: [old.video, ...list], out, keep_first: true });
    } catch (e) {
      const stopped = cancelling;
      cancelling = false;
      analysisRunning = null;
      pushAnalysisState();
      try { fs.rmSync(`${out}.part.mp4`, { force: true }); } catch { /* occupé */ }
      throw stopped ? new Error('Analyse annulée') : e;
    }
    // 1er morceau = l'ancienne vidéo (ses clips gardent leurs noms et leurs temps), puis les nouveaux clips.
    const parts = [...old.parts, ...a.parts.slice(1)];
    try { fs.rmSync(path.join(folder, '.sklip'), { recursive: true, force: true }); } catch (e) { log.warn('Cache du montage :', e); }
    try {
      const r = await runAnalysisNow(a.video, { title: old.title, folder, startedAt, span: [0.1, 1],
        compil: { parts, best: old.compil_best !== undefined ? old.compil_best : best !== false,
          overlaps: [...(old.compil_overlaps || []), ...(a.overlaps || [])] } });
      // L'ancienne vidéo de travail ne sert plus (seulement si c'est bien une copie de Sklip).
      if (path.dirname(path.resolve(old.video)).toLowerCase() === path.dirname(path.resolve(out)).toLowerCase()) {
        try { fs.rmSync(old.video, { force: true }); } catch { /* occupée : reste */ }
      }
      return r;
    } catch (e) {
      if (/annulée/.test(String(e && e.message))) { try { fs.rmSync(a.video, { force: true }); } catch { /* occupé */ } }
      throw e;
    }
  });
}

/** Export automatique après l'analyse d'un live (en arrière-plan, ne bloque pas la fin de l'analyse). */
function runAutoExport(session) {
  const s = settings.get();
  jadd('analysis', 'Export automatique des montages', { detail: `${(s.formats || []).join(' · ')}` });
  return autoExport(session, {
    engine, formats: s.formats, bgm: s.music, musicTracks: () => listMusic().catch(() => []), cam: s.cam, teaser: s.teaser !== false, log,
    style: s.learnStyle !== false ? style.profile(styleStore().all()) : null,
    channel: twitch && twitch.isConnected() ? twitch.tokens.user.login : '',
    faces: facesLib.dir(libraryRoot()),
    onStep: (i, n, j) => send('analysis:state', { running: true, video: session.video, title: `Export ${i + 1}/${n} : ${j.theme} ${j.fmt.replace('x', ':')}`, startedAt: Date.now(), fraction: i / n }),
  }).then((done) => {
    send('analysis:state', { running: false });
    jadd('analysis', `${done.length} montage(s) exporté(s)`, { detail: session.title });
    send('analysis:done', { folder: session.folder, title: session.title, stats: session.stats });
    if (Notification.isSupported()) {
      new Notification({ title: 'Sklip : tes montages sont exportés', body: `${done.length} vidéo(s) prête(s) à poster — ${session.title}` }).show();
    }
    return done;
  }).catch((e) => { send('analysis:state', { running: false }); log.error('Export automatique :', e); });
}

/**
 * Réanalyse un live déjà analysé (nouvelle version de la détection, marges des clips…) dans le même dossier.
 * Reprend ce qui venait du live et ne peut plus être relu : Twitch (raids, chat, clips viewers), marqueurs,
 * pistes audio calées, passages OBS. L'image (le plus long) est en cache : quelques minutes au lieu d'une heure.
 * Les montages déjà retouchés sont mis de côté (.sklip/avant-reanalyse), jamais supprimés.
 */
function reanalyze(folder) {
  const old = loadSession(folder);
  return analysisQueue.add((old && old.title) || path.basename(folder), () => reanalyzeNow(folder));
}

async function reanalyzeNow(folder) {
  if (quitting) throw new Error('Sklip se ferme');
  const old = loadSession(folder);
  if (!old || !old.video || !fs.existsSync(old.video)) throw new Error("La vidéo de ce live est introuvable (déplacée ou supprimée ?).");
  const s = settings.get();
  const LIVE_TYPES = ['raid', 'chat_spike', 'viewer_clip', 'viewer_peak', 'marker'];
  const extraMoments = (old.moments || []).filter((m) => LIVE_TYPES.includes(m.type))
    .map((m) => { const { boost, ...meta } = m.meta || {}; return { type: m.type, t: m.t, meta }; });
  analysisRunning = { video: old.video, title: old.title, startedAt: Date.now(), fraction: 0, folder };
  pending.write({ kind: 'again', folder, title: old.title, video: old.video, at: Date.now() });
  pushAnalysisState();
  try {
    const keep = path.join(folder, '.sklip', 'avant-reanalyse');
    for (const f of fs.readdirSync(folder).filter((n) => /^montage-[\w-]+\.json$/.test(n))) {
      fs.mkdirSync(keep, { recursive: true });
      fs.renameSync(path.join(folder, f), path.join(keep, f));
    }
    fs.copyFileSync(path.join(folder, 'session.json'), path.join(folder, '.sklip', 'session-avant-reanalyse.json'));
    const agentsDir = await agentsService().ensureIcons().catch(() => null);
    const session = await engine('analyze', {
      video: old.video, root: libraryRoot(), folder, title: old.title,
      themes: s.themes, target: themeTargets(s), extra_moments: extraMoments,
      extra_stats: { peak_viewers: (old.stats || {}).peak_viewers, raids: (old.stats || {}).raids || [] },
      record_started_at: old.record_started_at || undefined,
      segments: (old.segments || []).some((x) => x.type) ? old.segments : undefined,
      chat: old.chat && old.chat.length ? old.chat : undefined,
      known_tracks: old.tracks || undefined, agents_dir: agentsDir || undefined,
    });
    log.info(`Réanalyse terminée : ${session.moments.length} moments → ${folder}`);
    send('analysis:done', { folder, title: session.title, stats: session.stats });
    return { folder };
  } catch (e) {
    if (cancelling) throw new Error('Analyse annulée');
    throw e;
  } finally {
    if (!quitting) pending.clear();
    cancelling = false;
    analysisRunning = null;
    pushAnalysisState();
  }
}

/**
 * État de l'analyse pour l'interface : avancement, en pause (enregistrement en cours), analyses qui attendent.
 * Le temps passé en pause est retiré du chrono, pour que le temps restant affiché reste juste.
 */
function analysisState() {
  const queue = analysisQueue.titles();
  if (!analysisRunning) return { running: false, queue, interrupted };
  const p = analysisPause.state();
  const paused = p.paused ? Date.now() - p.pausedAt : 0;
  return { running: true, ...analysisRunning, startedAt: analysisRunning.startedAt + p.pausedTotal + paused,
    phaseStartedAt: analysisRunning.phaseStartedAt ? analysisRunning.phaseStartedAt + paused : undefined,
    paused: p.paused, pauseWanted: analysisPause.wanted, queue };
}
const pushAnalysisState = () => send('analysis:state', analysisState());

// Pistes audio du live : sur le disque choisi dans Réglages (sinon dans le dossier de l'appli, comme avant).
const capturesDir = () => (settings.get().libraryRoot ? path.join(libraryRoot(), 'Captures') : path.join(app.getPath('userData'), 'captures'));

/** Démarre la capture des pistes (jeu, micro, Discord, musique) par Sklip, en même temps que l'enregistrement OBS. */
function startAudioCapture() {
  const s = settings.get();
  if (!s.audio.captureEnabled) { jadd('audio', 'Capture des pistes audio désactivée (Réglages)', { level: 'warn' }); return; }
  if (audioCapture) return;
  const folder = path.join(capturesDir(), new Date().toISOString().replace(/[:.]/g, '-'));
  log.info('Capture audio :', folder);
  const done = engine('capture', { folder, music_exe: s.audio.musicApp || undefined, game_exe: s.audio.gameApp || undefined })
    .catch((e) => {
      log.error('Capture audio :', e);
      jadd('audio', 'La capture audio a planté', { detail: String((e && e.message) || e), level: 'error' });
      return null;
    });
  audioCapture = { folder, done };
  jadd('audio', 'Capture des pistes audio lancée');
  send('capture:state', { running: true });
}

/** Arrête la capture (fichier « stop ») ; renvoie la promesse des infos de capture. */
function stopAudioCapture() {
  if (!audioCapture) return null;
  const { folder, done } = audioCapture;
  audioCapture = null;
  try { fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(path.join(folder, 'stop'), ''); } catch (e) { log.error('Arrêt de la capture :', e); }
  send('capture:state', { running: false });
  return done;
}

/** Supprime les captures de Sklip plus vieilles que la durée choisie (jamais l'enregistrement OBS). */
function cleanupCaptures() {
  const max = (settings.get().retentionDays || 7) * 86400e3;
  const dirs = [path.join(app.getPath('userData'), 'captures'), ...libraryRoots().map((r) => path.join(r, 'Captures'))];
  for (const dir of new Set(dirs)) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      try { if (Date.now() - fs.statSync(p).mtimeMs > max) fs.rmSync(p, { recursive: true, force: true }); } catch { /* fichier occupé */ }
    }
  }
}

/** Fin d'un enregistrement OBS : analyse automatique (sauf en mode manuel). */
async function onRecordingFinished(e, capturePromise, livePromise, sharedPromise) {
  const s = settings.get();
  const info = capturePromise ? await capturePromise : null;
  if (info) { const c = captureEvent(info); jadd('audio', c.label, c); }
  const live = livePromise ? await livePromise : null;
  if (!e.path) { jadd('analysis', "OBS n'a pas donné le fichier enregistré : analyse impossible", { level: 'error' }); return; }
  if (s.analysisMode === 'manual') { jadd('analysis', "Analyse en mode manuel : lance-la depuis l'accueil"); return; }
  const rec = { start: obsTimes.recordStartedAt, stop: e.at, markers: [...markers],
    capture: info ? { info, record_started_at: obsTimes.recordStartedAt / 1000 } : null,
    segments: e.segments && e.segments.length ? e.segments : null,
    partialScans: live && live.video && path.resolve(live.video) === path.resolve(e.path) ? live.chunks : [] };
  // Twitch prévient de la fin du live avec un peu de retard : on lui laisse le temps d'arriver.
  if (twitch && twitch.isConnected()) {
    jadd('analysis', 'Attente des infos Twitch (1 min 30)');
    await new Promise((r) => setTimeout(r, 90 * 1000));
  }
  if (sharedPromise) await sharedPromise.catch(() => {});      // au plus 40 s (en même temps que l'attente Twitch)
  await runAnalysis(e.path, rec);
}

const camText = (r) => (!r.cam ? 'pas de webcam dans cette scène' : r.full ? 'webcam en grand'
  : `webcam ${r.cam.y < 0.34 ? 'en haut' : r.cam.y > 0.5 ? 'en bas' : 'au milieu'} à ${r.cam.x + r.cam.w / 2 < 0.5 ? 'gauche' : 'droite'}`);

/** Scène OBS affichée et position de la webcam dedans (lecture seule), notées quand elles changent. */
async function trackScene() {
  if (!obs || !obs.identified || !obsTimes.recordStartedAt || obsTimes.recordStoppedAt) return;
  try {
    const r = await readCam(obs, settings.get().sceneTypes || {});
    if (r.type === 'jeu') {
      for (const o of r.overlays || []) {
        const key = `${r.scene}|${o.name}`;
        if (overlayWarned.has(key)) continue;
        overlayWarned.add(key);
        jadd('scene', `Overlay gênant : « ${o.name} »`, { level: 'warn',
          detail: `il cache ${o.zones.map((z) => READ_ZONES[z].label).join(' et ')} : des moments peuvent être ratés` });
      }
    }
    const last = sceneLog[sceneLog.length - 1];
    if (last && last.scene === r.scene && last.type === r.type && sameCam(last.cam, r.cam)) return;
    sceneLog.push({ at: Date.now(), ...r });
    const kind = { jeu: 'scène de jeu', discussion: 'scène de discussion', pause: 'pause : pas de clips ici' }[r.type];
    jadd('scene', `Scène OBS : ${r.scene}`, { detail: `${kind} · ${camText(r)}` });
  } catch (e) { log.warn('Scène OBS :', e); }
}

/** Catégorie Twitch (Valorant, Just Chatting…), notée quand elle change. */
async function trackGame() {
  if (!twitch || !twitch.isConnected() || !obsTimes.recordStartedAt || obsTimes.recordStoppedAt) return;
  try {
    const game = await twitch.getChannelGame(twitch.tokens.user.id);
    const last = gameLog[gameLog.length - 1];
    if (!game || (last && last.game === game)) return;
    gameLog.push({ at: Date.now(), game });
    jadd('game', `Catégorie Twitch : ${game}`);
  } catch (e) { log.warn('Catégorie Twitch :', e); }
}

/** Pendant l'enregistrement : chaque minute, qui est dans le chat partagé Twitch (pour les réactions des potes). */
function startSharedChatWatch() {
  stopSharedChatWatch();
  let before = new Set();
  let failed = false;
  const poll = async () => {
    trackScene();
    trackGame();
    if (!twitch || !twitch.isConnected() || !friendService) return;
    try {
      const logins = await twitch.getSharedChatLogins(twitch.tokens.user.id);
      if (logins.length) friendService.recordPresence(logins);
      const now = new Set(logins.map((l) => l.toLowerCase()));
      const trusted = new Set(friendService.friends().map((f) => f.login.toLowerCase()));
      for (const l of now) {
        if (!before.has(l)) {
          jadd('chat', `${l} en chat partagé`,
            { detail: trusted.has(l) ? 'ami de confiance : ses réactions sont possibles' : 'pas dans tes amis de confiance' });
        }
      }
      for (const l of before) if (!now.has(l)) jadd('chat', `${l} a quitté le chat partagé`);
      before = now;
      failed = false;
    } catch (e) {
      log.warn('Chat partagé :', e);
      if (!failed) jadd('chat', 'Chat partagé : Twitch ne répond pas', { detail: String((e && e.message) || e), level: 'warn' });
      failed = true;
    }
  };
  poll();
  sharedChatTimer = setInterval(poll, PRESENCE_EVERY);
}

function stopSharedChatWatch() {
  clearInterval(sharedChatTimer);
  sharedChatTimer = null;
}

// SKLIP_DEV_LOGIN : seulement pour tester sur un PC avec le serveur local (jetons factices refusés en vrai).
const devLogin = () => (!app.isPackaged && process.env.SKLIP_DEV_LOGIN) || '';
const myLogin = () => devLogin() || (twitch && twitch.isConnected() ? twitch.tokens.user.login.toLowerCase() : '');

/** Adresse du mini-serveur Sklip (dossier relay/ du dépôt), dans config.json. */
function relayUrl() {
  if (process.env.SKLIP_RELAY_URL) return process.env.SKLIP_RELAY_URL;
  try { return require('../../config.json').relayUrl || ''; } catch { return ''; }
}

/** Pseudo Twitch qui reçoit les rapports de bug (Sky), dans config.json. */
function bugReportsTo() {
  if (process.env.SKLIP_BUG_REPORTS_TO) return process.env.SKLIP_BUG_REPORTS_TO.toLowerCase();
  try { return String(require('../../config.json').bugReportsTo || '').toLowerCase(); } catch { return ''; }
}
const reportsDir = () => path.join(libraryRoot(), 'Rapports');

function startFriends() {
  friendService = new FriendService({
    getSettings: () => settings.get(), getLogin: myLogin, getToken: () => (devLogin() ? `dev:${devLogin()}` : twitch.accessToken()), relayUrl: relayUrl(),
    engine, log, dataDir: app.getPath('userData'), reportsDir,
    isRecording: () => !!(obsTimes.recordStartedAt && !obsTimes.recordStoppedAt),
    notify: (type, data) => {
      send('friends:event', { type, ...data });
      if (!Notification.isSupported()) return;
      if (type === 'reaction-request') new Notification({ title: 'Sklip : demande de réaction', body: `${data.from} voudrait ta réaction (${data.reason}). Ouvre Sklip → Réglages → Amis.` }).show();
      if (type === 'friend-invite') new Notification({ title: 'Sklip : un pote t’a ajouté', body: `${data.from} t'a ajouté dans ses amis Sklip. Ouvre Sklip → Réglages → Amis pour l'ajouter aussi ou refuser.` }).show();
      if (type === 'bug-report') new Notification({ title: 'Sklip : rapport de bug reçu', body: `De ${data.from}. Il est dans le dossier Rapports de Sklip.` }).show();
      if (type === 'reaction-received' && data.status === 'ok') new Notification({ title: 'Sklip : réaction reçue', body: `La réaction de ${data.friend} est dans ton montage.` }).show();
    },
  });
  const tick = () => friendService.tick();
  setTimeout(tick, 5000);
  setInterval(tick, 60 * 1000);
}

// Anciens lives (Sky 07/12) : rires / cris refaits avec les règles du 07/12 (beaucoup moins de faux) et piste
// Discord écoutée (rythme rapide), en arrière-plan à l'ouverture dans l'éditeur, sans relancer toute l'analyse.
// Pas pendant une analyse ni un enregistrement (le PC sert au live). Les montages enregistrés ne sont pas touchés.
const refreshing = new Set();
function refreshOldLive(folder) {
  if (!folder || refreshing.has(folder) || analysisRunning || (obs && obs.state && obs.state.recording)) return;
  let s;
  try { s = loadSession(folder); } catch { return; }
  if (!pipeline.needsVoiceRefresh(s)) return;
  refreshing.add(folder);
  log.info(`Ancien live mis à jour (rires, cris, Discord) : ${path.basename(folder)}`);
  engine('refresh-voice', { folder })
    .then((r) => {
      if (!r || !r.changed) return;
      log.info(`Rires et cris : ${r.before} avant, ${r.after} maintenant`);
      send('session:refreshed', { folder, before: r.before, after: r.after });
    })
    .catch((e) => log.warn('Mise à jour des rires et de Discord :', e))
    .finally(() => refreshing.delete(folder));
}

function loadSession(folder) {
  return JSON.parse(fs.readFileSync(path.join(folder, 'session.json'), 'utf8'));
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function startObs() {
  if (obs) obs.close();
  const { url, password, autoRecord } = settings.get().obs;
  obs = new ObsWatcher({ url, password, autoRecord });
  obs.on('connected', () => send('obs:status', { connected: true }));
  obs.on('disconnected', () => {
    send('obs:status', { connected: false });
    setAnalysisPaused(false);          // OBS fermé : l'analyse reprend (regelée si OBS revient en enregistrant)
    if (obsTimes.recordStartedAt && !obsTimes.recordStoppedAt) jadd('record', 'Connexion à OBS perdue', { level: 'warn' });
    setTimeout(() => obs && !obs.identified && obs.connect(), 5000); // OBS fermé : on réessaie
  });
  obs.on('state', (s) => send('obs:state', s));
  // L'accueil suit l'enregistrement (« Enregistrement en cours ») sans attendre le prochain état complet.
  const pushState = () => send('obs:state', { ...obs.state });
  obs.on('recordStarted', pushState);
  obs.on('recordStopped', pushState);
  obs.on('sceneChanged', () => trackScene());
  obs.on('streamStarted', () => send('obs:event', { type: 'streamStarted' }));
  obs.on('streamStopped', () => send('obs:event', { type: 'streamStopped' }));
  obs.on('recordStarted', (e) => {
    setAnalysisPaused(true);           // le PC est pour le jeu et OBS : l'analyse attend la fin de l'enregistrement
    // OBS reconnecté pendant un enregistrement déjà suivi : rien ne change (capture, marqueurs, journal continuent).
    if (e.late && obsTimes.recordStartedAt && !obsTimes.recordStoppedAt && Math.abs(e.at - obsTimes.recordStartedAt) < 15000) return;
    obsTimes = { recordStartedAt: e.at, recordStoppedAt: null };
    markers = [];
    if (journal) journal.start(e.at);
    if (e.late) {
      const min = Math.round(e.since / 60000);
      jadd('record', 'Enregistrement déjà en cours : Sklip le prend en route', { level: 'warn',
        detail: `commencé il y a ${min < 1 ? "moins d'une minute" : `${min} min`} : pistes audio séparées, F9 et Twitch à partir de maintenant, son de la vidéo avant` });
    }
    sceneLog = [];
    gameLog = [];
    overlayWarned = new Set();
    startSharedChatWatch();
    startAudioCapture();
    if (discordBot) discordBot.setRecording(audioCapture ? audioCapture.folder : null);
    const mode = settings.get().analysisMode;
    if ((mode === 'live' || mode === 'end_of_stream') && obs) {
      // « Pendant le stream » : toutes les 5 min. « À la fin » : seulement pendant les passages calmes (scène de
      // discussion, pause…), jamais en partie ; il reste moins à lire à la fin du live (Sky, 29/11).
      const isCalm = mode === 'end_of_stream' ? () => {
        const last = sceneLog[sceneLog.length - 1];
        return !!last && (last.type === 'discussion' || last.type === 'pause');
      } : null;
      liveAnalyzer = new LiveAnalyzer({ engine, obs, log, dir: path.join(capturesDir(), `live-${e.at}`), isCalm,
        onEvent: (label, level) => jadd('scan', label, { level }) });
      liveAnalyzer.start(e.at);
    }
  });
  obs.on('recordStopped', (e) => {
    obsTimes.recordStoppedAt = e.at;
    setAnalysisPaused(false);
    stopSharedChatWatch();
    if (journal) journal.stop(e.at, e.path ? path.basename(e.path) : '');
    const segments = buildSegments({ scenes: sceneLog, games: gameLog, start: obsTimes.recordStartedAt, stop: e.at });
    if (e.path && friendService) friendService.addRecording(e.path, obsTimes.recordStartedAt, e.at);
    send('obs:event', { type: 'recordStopped', ...e });
    // speakers.json fermé avant l'analyse ; shared : notes de l'autre bot Sklip du vocal, relues sur le serveur.
    const shared = discordBot ? discordBot.setRecording(null) : null;
    const capture = stopAudioCapture();
    const live = liveAnalyzer ? liveAnalyzer.stop() : null;
    liveAnalyzer = null;
    onRecordingFinished({ ...e, segments }, capture, live, shared).catch((err) => log.error('Analyse de fin de live :', err));
  });
  obs.on('error', (e) => { log.warn('OBS :', e); send('obs:error', { message: String(e && e.message || e) }); });
  obs.connect();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 1000, minHeight: 640,
    backgroundColor: '#0e0e12', title: 'Sklip', autoHideMenuBar: true,
    // Icône de Sklip dans la barre des tâches, même lancé en développement (avant : l'atome d'Electron).
    icon: path.join(__dirname, '..', '..', 'build', 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Erreurs de l'interface → journal.
  win.webContents.on('console-message', (e, level, message) => {
    const lvl = e && e.level !== undefined ? e.level : level;
    if (lvl === 'error' || lvl === 3) log.error('Interface :', (e && e.message) || message);
  });
  win.webContents.on('render-process-gone', (_e, d) => log.error('Interface plantée :', d));
}

function listStreams() {
  return streamsDirs().flatMap((dir) => listStreamsIn(dir)).sort((a, b) => b.name.localeCompare(a.name));
}

function listStreamsIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort().reverse().map((name) => {
    const folder = path.join(dir, name);
    let stats = null;
    try { stats = JSON.parse(fs.readFileSync(path.join(folder, 'stats.json'), 'utf8')); } catch { /* dossier incomplet */ }
    return { name, folder, hasSession: fs.existsSync(path.join(folder, 'session.json')), ...(stats || {}) };
  });
}

// Même identité que le raccourci de l'installeur : la fenêtre ouverte se range sous l'icône Sklip.
if (process.platform === 'win32') app.setAppUserModelId('fr.sklip.app');

// Une seule fenêtre Sklip : un 2e lancement (double-clic de trop, démarrage auto + clic) ramène la fenêtre déjà
// ouverte au lieu d'en lancer une autre qui se disputerait OBS, la capture audio et les mêmes fichiers.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

app.whenReady().then(() => {
  if (!app.hasSingleInstanceLock()) return;
  settings = new Settings(app.getPath('userData'));
  log = new Logger(path.join(app.getPath('userData'), 'logs'));
  journal = new LiveJournal({ dir: path.join(app.getPath('userData'), 'journal'), log, onChange: (j) => send('journal:update', j) });
  cleanupCaptures();
  startFriends();
  log.info(`Démarrage de Sklip ${app.getVersion()}`);
  process.env.SKLIP_VERSION = app.getVersion();   // pour le moteur : nouvelle version → les étapes sautées sont réessayées
  interrupted = pending.read();
  if (interrupted) interrupted.stoppedAt = steps.stoppedAt(interrupted.folder);   // étape où elle s'est arrêtée
  if (interrupted) log.info(`Analyse interrompue trouvée : ${interrupted.title || interrupted.video}${interrupted.stoppedAt ? ` (arrêtée à : ${interrupted.stoppedAt.label}, essai ${interrupted.stoppedAt.tries})` : ""}`);
  process.on('uncaughtException', (e) => log.error('Erreur non gérée :', e));
  process.on('unhandledRejection', (e) => log.error('Promesse rejetée :', e));

  ipcMain.handle('settings:get', () => settings.get());
  ipcMain.handle('settings:update', (_e, patch) => {
    const s = settings.update(patch);
    if (patch.obs) startObs();
    if (patch.markerHotkey !== undefined) markerService.setHotkey(globalShortcut, s.markerHotkey);
    return s;
  });
  ipcMain.handle('engine:run', (_e, command, params) => engine(command, params));
  ipcMain.handle('log:report', () => {
    const out = log.report(app.getPath('desktop'), { version: app.getVersion(), settings: settings.get() });
    shell.showItemInFolder(out);
    return out;
  });
  // « Envoyer le rapport à Sky » (Sky 30/11) : par le mini-serveur Sklip, avec la connexion Twitch. Sans Twitch ou
  // sans serveur : le fichier est créé sur le Bureau, comme avant, pour l'envoyer à la main.
  ipcMain.handle('log:send', async (_e, note) => {
    const to = bugReportsTo();
    const me = myLogin();
    let last = null;
    try { const l = journal.list()[0]; last = l ? journal.get(l.id) : null; } catch { /* sans journal */ }
    const info = { version: app.getVersion(), settings: settings.get(), note: String(note || '').slice(0, 2000), journal: last };
    if (!to || !relayUrl() || !me) {
      const out = log.report(app.getPath('desktop'), info);
      shell.showItemInFolder(out);
      return { ok: false, reason: !me ? 'twitch' : 'server', file: out };
    }
    const out = log.report(path.join(app.getPath('temp'), 'sklip-rapports'), info);
    try {
      const box = new RelayBox({ url: relayUrl(), getToken: () => (devLogin() ? `dev:${devLogin()}` : twitch.accessToken()) });
      await box.sendBugReport({ from: me, to, file: out, note: info.note, version: info.version });
      log.info('Rapport de bug envoyé à', to);
      return { ok: true, to };
    } catch (e) {
      log.warn('Rapport de bug pas envoyé :', e.message || e);
      const file = log.report(app.getPath('desktop'), info);
      shell.showItemInFolder(file);
      return { ok: false, reason: 'network', file, error: String(e.message || e) };
    } finally { fs.rmSync(out, { force: true }); }
  });
  // Rapports reçus des potes (chez Sky) : dans <bibliothèque>\Rapports.
  ipcMain.handle('log:received', () => {
    const dir = reportsDir();
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).sort().reverse(); } catch { /* aucun */ }
    return { dir, files, mine: !!myLogin() && myLogin() === bugReportsTo() };
  });
  ipcMain.handle('log:openReceived', () => { fs.mkdirSync(reportsDir(), { recursive: true }); return shell.openPath(reportsDir()); });
  ipcMain.handle('log:openFolder', () => shell.openPath(log.dir));
  ipcMain.handle('streams:list', () => listStreams());
  // Onglet « Clips » : vidéos exportées, à glisser vers TikTok Studio / YouTube Studio.
  const clipInLibrary = (f) => storage.inside(f, streamsDirs()) && /\.mp4$/i.test(f) && fs.existsSync(f);
  ipcMain.handle('clips:list', () => libraryRoots().flatMap((r) => clipsLib.listClips(r)).sort((a, b) => b.mtime - a.mtime));
  ipcMain.handle('clips:posted', (_e, file, posted) => clipInLibrary(file) && clipsLib.setPosted(file, !!posted));
  ipcMain.handle('clips:show', (_e, file) => { if (clipInLibrary(file)) shell.showItemInFolder(file); });
  // « Ouvrir le dossier des clips » (Sky 30/11 : « ma pote a exporté mais ne trouve pas son clip ») : le dossier
  // « montages » du dernier export, sa vidéo sélectionnée ; sans export, le dossier des lives de Sklip.
  ipcMain.handle('clips:openFolder', () => {
    const last = libraryRoots().flatMap((r) => clipsLib.listClips(r)).sort((a, b) => b.mtime - a.mtime)[0];
    if (last && clipInLibrary(last.file)) { shell.showItemInFolder(last.file); return last.file; }
    const dir = path.join(libraryRoot(), 'Streams');
    fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return dir;
  });
  ipcMain.handle('clips:open', (_e, file) => (clipInLibrary(file) ? shell.openPath(file) : null));
  // TikTok Studio / YouTube Studio : l'appli installée sur le PC (Chrome / Edge) si elle existe, sinon le site.
  const studioApp = (which) => {
    if (process.platform !== 'win32') return null;
    const dirs = [path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      path.join(process.env.ProgramData || 'C:/ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs')];
    const lnk = studioApps.pickShortcut(studioApps.startMenuLinks(dirs), which);
    if (!lnk) return null;
    try {
      const l = shell.readShortcutLink(lnk);
      return studioApps.launchCommand({ target: l.target, args: l.args }, studioApps.SITES[which].url);
    } catch { return null; }
  };
  const capcut = () => {
    if (process.platform !== 'win32') return null;
    const dirs = [path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      path.join(process.env.ProgramData || 'C:/ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs')];
    return studioApps.capcutExe({ localAppData: process.env.LOCALAPPDATA, links: studioApps.startMenuLinks(dirs),
      readLink: (l) => shell.readShortcutLink(l) });
  };
  ipcMain.handle('clips:apps', () => ({ tiktok: !!studioApp('tiktok'), youtube: !!studioApp('youtube'), capcut: !!capcut() }));
  // CapCut : ouvert, et la vidéo montrée dans l'Explorateur (à glisser dans CapCut : il n'accepte pas de fichier en argument).
  ipcMain.handle('clips:capcut', (_e, file) => {
    const exe = capcut();
    if (!exe || !clipInLibrary(file)) return false;
    try {
      require('node:child_process').spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
      shell.showItemInFolder(file);
      log.info('Clips : CapCut ouvert');
      return true;
    } catch (e) { log.warn(`Clips : CapCut pas ouvert (${e.message})`); return false; }
  });
  ipcMain.handle('clips:site', (_e, which) => {
    const site = studioApps.SITES[which];
    if (!site) return null;
    const cmd = studioApp(which);
    if (cmd) {
      try {
        require('node:child_process').spawn(cmd.file, cmd.args, { detached: true, stdio: 'ignore' }).unref();
        log.info(`Clips : appli ${which} ouverte`);
        return 'app';
      } catch (e) { log.warn(`Clips : appli ${which} pas ouverte (${e.message}), site à la place`); }
    }
    shell.openExternal(site.url);
    return 'web';
  });
  // Glisser une vidéo de Sklip vers la page d'envoi de TikTok / YouTube (le navigateur reçoit le vrai fichier).
  ipcMain.on('clips:drag', (e, file) => {
    // La vidéo, ou la miniature de la vidéo YouTube (sklip_youtube_16x9_miniature.jpg) à côté d'elle.
    const thumb = typeof file === 'string' && /_miniature\.jpg$/i.test(file) && clipInLibrary(file.replace(/_miniature\.jpg$/i, '.mp4'));
    if (!clipInLibrary(file) && !thumb) return;
    e.sender.startDrag({ file, icon: nativeImage.createFromDataURL(clipsLib.DRAG_ICON) });
  });
  ipcMain.handle('music:list', () => listMusic());
  ipcMain.handle('music:openFolder', () => shell.openPath(musicLib.ensureUserDir(libraryRoot())));
  // Mes têtes (Sky 28/11) : photos détourées pour les miniatures YouTube ; « Autre tête » refait la miniature.
  ipcMain.handle('faces:openFolder', () => shell.openPath(facesLib.ensureDir(libraryRoot())));
  ipcMain.handle('faces:list', () => facesLib.list(libraryRoot()));
  ipcMain.handle('clips:thumbnail', async (_e, file, index) => {
    if (!clipInLibrary(file)) return null;
    const fiche = file.replace(/\.mp4$/i, '.json');
    const post = JSON.parse(fs.readFileSync(fiche, 'utf8'));
    if (!post.thumbnail_params) return null;
    const res = await engine('thumbnail', { ...post.thumbnail_params, faces: facesLib.dir(libraryRoot()),
      index: Number(index) || 0, output: file.replace(/\.mp4$/i, '_miniature.jpg') });
    if (res && res.thumbnail) {
      fs.writeFileSync(fiche, JSON.stringify({ ...post, thumbnail: res.thumbnail, thumbnail_face: res.face,
        thumbnail_index: Number(index) || 0 }, null, 1));
    }
    return res;
  });
  ipcMain.handle('journal:list', () => journal.list());
  ipcMain.handle('journal:get', (_e, id) => journal.get(id));
  const inLibrary = (folder) => storage.inside(folder, streamsDirs());
  // État d'OBS au moment où la fenêtre s'ouvre (OBS a souvent été connecté avant qu'elle soit prête).
  ipcMain.handle('obs:current', () => (obs ? { connected: !!obs.identified, ...obs.state } : { connected: false }));
  ipcMain.handle('obs:scenes', async () => {
    if (!obs || !obs.identified) return null;
    try { return await readScenes(obs, settings.get().sceneTypes || {}); } catch (e) { log.warn('Scènes OBS :', e); return null; }
  });
  ipcMain.handle('lives:list', () => streamsDirs().flatMap((d) => lives.listLives(d))
    .sort((a, b) => (b.date || 0) - (a.date || 0) || b.name.localeCompare(a.name)));
  // Disque où Sklip range ses fichiers (pistes audio du live, lives analysés, montages).
  const storageInfo = () => ({ root: libraryRoot(), isDefault: !settings.get().libraryRoot, drives: storage.listDrives(),
    old: libraryRoots().slice(1).filter((r) => fs.existsSync(path.join(r, 'Streams'))), recording: !!audioCapture });
  ipcMain.handle('storage:info', () => storageInfo());
  // Accueil → « Ça enregistre bien ? » : état de l'enregistrement OBS et des pistes que Sklip capture (status.json du moteur).
  ipcMain.handle('recording:status', () => {
    const rec = !!(obsTimes.recordStartedAt && !obsTimes.recordStoppedAt);
    let capture = null;
    if (audioCapture) {
      try { capture = JSON.parse(fs.readFileSync(path.join(audioCapture.folder, 'status.json'), 'utf8')); } catch { /* pas encore écrit */ }
    }
    const last = sceneLog[sceneLog.length - 1];
    let free = null;
    try { const st = fs.statfsSync(path.parse(path.resolve(libraryRoot())).root); free = Number(st.bavail) * Number(st.bsize); } catch { /* disque absent */ }
    return { obsConnected: !!(obs && obs.identified), recording: rec, since: rec ? obsTimes.recordStartedAt : null,
      markers: rec ? markers.length : 0, scene: rec && last ? { name: last.scene, type: last.type } : null,
      captureEnabled: settings.get().audio.captureEnabled, capturing: !!audioCapture, capture,
      captureAge: capture ? Date.now() - capture.at * 1000 : null, free, analysisMode: settings.get().analysisMode };
  });
  ipcMain.handle('storage:choose', async (_e, choice) => {
    if (audioCapture) throw new Error('Pendant un live, Sklip ne change pas de disque : réessaie après.');
    let target = choice;
    if (choice === 'browse') {
      const r = await dialog.showOpenDialog(win, { title: 'Dossier où Sklip range ses fichiers', properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return storageInfo();
      target = r.filePaths[0];
    }
    const root = storage.rootFor(target);
    if (!storage.checkWritable(root)) throw new Error(`Impossible d'écrire dans ${root} (disque protégé ou plein ?).`);
    const before = libraryRoot();
    settings.update(storage.switchRoot(settings.get(), root, before));
    try { storage.carryPersonal(before, root, [musicLib.userDir, facesLib.dir]); } catch (e) { log.warn('Copie de Mes musiques / Mes têtes :', e); }
    log.info('Dossier de Sklip :', root);
    return storageInfo();
  });
  ipcMain.handle('lives:get', (_e, folder) => (inLibrary(folder)
    ? lives.liveDetail(folder, { journals: journal.list(), getJournal: (id) => journal.get(id) }) : null));
  // Miniature (data URL) : créée la première fois à partir de l'enregistrement (seulement lu).
  ipcMain.handle('lives:roster-rename', (_e, folder, game, from, to) => (inLibrary(folder) && Number.isInteger(game)
    ? lives.renameRosterPlayer(folder, game, String(from), String(to)) : null));
  ipcMain.handle('lives:thumb', async (_e, folder) => {
    if (!inLibrary(folder)) return null;
    const out = path.join(folder, 'thumb.jpg');
    if (!fs.existsSync(out)) {
      const session = lives.readJson(path.join(folder, 'session.json'));
      if (!session || !session.video || !fs.existsSync(session.video)) return null;
      try { await engine('thumb', { video: session.video, t: lives.thumbTime(session), out }); } catch { return null; }
    }
    try { return `data:image/jpeg;base64,${fs.readFileSync(out).toString('base64')}`; } catch { return null; }
  });
  ipcMain.handle('analysis:start', (_e, video) => {
    // Enregistrement OBS fait par Sklip (analyse de fin de live ratée…) : chat Twitch, raids, marqueurs et pistes
    // audio du live sont retrouvés, comme si l'analyse partait de la fin du live.
    const rec = recoverRec(video, { dataDir: app.getPath('userData'), captureDirs: libraryRoots().map((r) => path.join(r, 'Captures')) });
    if (rec) log.info(`Live retrouvé pour ${path.basename(video)} : ${rec.markers.length} marqueur(s), pistes audio ${rec.capture ? 'oui' : 'non'}`);
    return runAnalysis(video, rec || {});
  });
  ipcMain.handle('analysis:again', (_e, folder) => {
    if (!inLibrary(folder)) throw new Error('Dossier hors de la bibliothèque Sklip');
    return reanalyze(folder);
  });
  ipcMain.handle('analysis:status', () => analysisState());
  // Bouton « Annuler » : arrête le moteur (et FFmpeg) ; les analyses en attente continuent.
  ipcMain.handle('analysis:cancel', () => {
    const pid = analysisPause.pid;
    if (!analysisRunning || !pid) return false;
    cancelling = true;
    killTree(pid);
    return true;
  });
  // Analyse interrompue (Sklip fermé ou planté) : la reprendre là où elle en était, ou l'abandonner.
  ipcMain.handle('analysis:resume', () => resumeInterrupted());
  // Analyse qui n'avance plus depuis 20 min (stall-watch.js) : on arrête le moteur et elle repart toute seule.
  ipcMain.handle('analysis:restart', () => {
    const pid = analysisPause.pid;
    if (!analysisRunning || !pid) return false;
    restartWanted = true;
    killTree(pid);
    return true;
  });
  setInterval(() => {
    if (stallWatch.checkStall(analysisRunning, Date.now(), !!(analysisPause.state().paused || analysisPause.wanted))) {
      log.warn(`Analyse bloquée ? Plus d'avancement depuis 20 min (${analysisRunning.message || ''})`);
      jadd('analysis', "L'analyse semble bloquée", { detail: `Plus d'avancement depuis 20 min : ${analysisRunning.message || ''}`, level: 'warn' });
      pushAnalysisState();
    }
  }, 30 * 1000).unref();
  ipcMain.handle('analysis:dropInterrupted', () => {
    const p = interrupted;
    interrupted = null;
    // Pas pendant une autre analyse : c'est alors elle qui est notée (au cas où Sklip planterait).
    if (!analysisRunning) pending.clear();
    // Abandon : le dossier commencé (sans session.json) est retiré ; une réanalyse garde son live intact.
    if (p && p.kind === 'video' && p.folder && inLibrary(p.folder) && !fs.existsSync(path.join(p.folder, 'session.json'))) {
      try { fs.rmSync(p.folder, { recursive: true, force: true }); } catch (e) { log.warn('Analyse abandonnée :', e); }
    }
    pushAnalysisState();
    return true;
  });
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('update:state', () => (updater ? updater.state() : { status: 'idle' }));
  ipcMain.handle('update:install', () => (updater ? updater.install() : false));
  ipcMain.handle('update:check', () => (updater ? updater.checkNow() : { result: 'offline', error: 'pas disponible' }));
  ipcMain.handle('project:save', (_e, folder, theme, project) => {
    if (!folder || !fs.existsSync(path.join(folder, 'session.json')) || !/^[\w-]+$/.test(theme)) return false;
    fs.writeFileSync(path.join(folder, `montage-${theme}.json`), JSON.stringify(project));
    // Apprendre la façon de monter : ce montage retouché comparé à ce que Sklip avait proposé.
    if (settings.get().learnStyle !== false && project && project.edited) {
      try { styleStore().record(`${folder}|${theme}`, style.observe((loadSession(folder).clips || {})[theme] || [], project)); }
      catch (e) { log.warn('Habitudes de montage :', e); }
    }
    return true;
  });
  ipcMain.handle('style:get', () => style.profile(styleStore().all()));
  // Bruitages entendus dans l'aperçu de l'éditeur (les mêmes fichiers qu'à l'export).
  ipcMain.handle('sfx:files', () => engine('sfx').catch(() => null));
  ipcMain.handle('style:reset', () => { styleStore().reset(); return style.profile({}); });
  ipcMain.handle('agents:list', async () => { await agentsService().ensureIcons().catch(() => null); return agentsService().list(); });
  ipcMain.handle('agents:portrait', (_e, uuid) => agentsService().portrait(uuid).catch(() => null));
  // Image posée sur la vidéo à l'export (bulle du chat…) : PNG dessiné par l'éditeur, rangé dans le dossier du stream.
  ipcMain.handle('sticker:save', (_e, folder, name, dataUrl) => {
    if (!folder || !fs.existsSync(path.join(folder, 'session.json')) || !/^[\w-]{1,80}$/.test(String(name))) return null;
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
    if (!m || m[1].length > 8e6) return null;
    const dir = path.join(folder, '.sklip', 'stickers');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${name}.png`);
    fs.writeFileSync(file, Buffer.from(m[1], 'base64'));
    return file;
  });
  ipcMain.handle('session:editor', async (_e, folder, theme) => {
    // Vidéo YouTube ou « Tous les clips » demandés sur un live analysé avant qu'ils existent : Sklip choisit ses clips (sans réanalyse).
    const f = folder || settings.get().lastSessionFolder;
    if (['youtube', 'youtube_partie', 'tous'].includes(theme) && f && fs.existsSync(path.join(f, 'session.json')) && !(loadSession(f).clips || {})[theme]) {
      try { await engine('retarget', { folder: f, theme, target: 600 }); } catch (e) { log.warn('Vidéo YouTube :', e); }
    }
    const es = editorFor(folder, theme);
    if (es) refreshOldLive(f);
    return es;
  });
  // Menu « Durée » de l'éditeur (Sky 26/11) : refait les clips du thème pour 30 s / 1 min / 3 min / 5 min.
  // L'ancien montage retouché n'est pas effacé : renommé montage-<thème>.avant-duree.json.
  ipcMain.handle('session:retarget', async (_e, folder, theme, seconds) => {
    const f = folder || settings.get().lastSessionFolder;
    if (!f || !fs.existsSync(path.join(f, 'session.json'))) return null;
    await engine('retarget', { folder: f, theme, target: Number(seconds) });
    const saved = path.join(f, `montage-${theme}.json`);
    if (fs.existsSync(saved)) fs.renameSync(saved, path.join(f, `montage-${theme}.avant-duree.json`));
    return editorFor(f, theme);
  });
  function editorFor(folder, theme) {
    const f = folder || settings.get().lastSessionFolder;
    if (!f || !fs.existsSync(path.join(f, 'session.json'))) return null;
    const es = pipeline.editorSession(loadSession(f), theme, { cam: settings.get().cam });
    es.channel = twitch && twitch.isConnected() ? twitch.tokens.user.login : '';
    es.facesDir = facesLib.dir(libraryRoot());     // têtes pour la miniature YouTube
    try { es.reactions = JSON.parse(fs.readFileSync(path.join(f, 'reactions.json'), 'utf8')); } catch { es.reactions = []; }
    es.recordStartedAt = loadSession(f).record_started_at || null;
    try { es.project = JSON.parse(fs.readFileSync(path.join(f, `montage-${es.theme}.json`), 'utf8')); } catch { es.project = null; }
    // Montage refait (durée changée, réanalyse) : l'ancien, pour reprendre les choix du streamer (bulles cochées…).
    es.previous = null;
    if (!es.project) {
      const olds = [path.join(f, `montage-${es.theme}.avant-duree.json`), path.join(f, '.sklip', 'avant-reanalyse', `montage-${es.theme}.json`)]
        .filter((p) => fs.existsSync(p)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);   // le plus récent
      try { if (olds.length) es.previous = JSON.parse(fs.readFileSync(olds[0], 'utf8')); } catch { /* illisible : sans */ }
    }
    es.style = settings.get().learnStyle !== false ? style.profile(styleStore().all()) : null;
    es.bgm = settings.get().music || null;           // musique libre ajoutée par défaut aux nouveaux montages
    return es;
  }
  // Clips déposés : infos des fichiers (glissés ou choisis), aperçu, et lancement du montage.
  ipcMain.handle('compil:inspect', async (_e, files) => {
    const list = compilLib.inspect(Array.isArray(files) ? files : []);
    // Durée de chaque clip (et ceux qui ne se lisent pas) : lue par le moteur, sans bloquer si elle échoue.
    const infos = list.length ? await engine('clip-info', { files: list.map((c) => c.path) }).catch(() => null) : null;
    return list.map((c, i) => (infos && infos[i] ? { ...c, duration: infos[i].duration, ok: infos[i].ok } : c));
  });
  ipcMain.handle('compil:start', (_e, files, best) => runCompil(Array.isArray(files) ? files : [], best));
  // Réglages → Stockage : place prise par les copies de clips déposés, et ménage (jamais les clips d'origine).
  const compilCopies = () => compilLib.copies(streamsDirs(), libraryRoots().map((r) => path.join(r, 'Clips déposés')));
  ipcMain.handle('compil:copies', () => compilCopies());
  ipcMain.handle('compil:cleanup', () => {
    const r = compilLib.cleanup(compilCopies(), [analysisRunning && analysisRunning.video]);
    log.info(`Copies de clips déposés supprimées : ${r.count} (${Math.round(r.freed / 1e6)} Mo)`);
    return { ...r, ...compilCopies() };
  });
  ipcMain.handle('compil:append', (_e, folder, files, best) => runCompilAppend(folder, Array.isArray(files) ? files : [], best));
  ipcMain.handle('compil:thumb', async (_e, file) => {
    if (!compilLib.isVideo(file) || !fs.existsSync(file)) return null;
    const st = fs.statSync(file);       // même fichier modifié : nouvelle miniature
    const key = require('node:crypto').createHash('sha1').update(`${path.resolve(file).toLowerCase()}|${st.size}|${st.mtimeMs}`).digest('hex');
    const out = path.join(app.getPath('temp'), 'sklip-clips', `${key}.jpg`);
    if (!fs.existsSync(out)) {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      try { await engine('thumb', { video: file, t: 1, out }); } catch { return null; }
    }
    try { return `data:image/jpeg;base64,${fs.readFileSync(out).toString('base64')}`; } catch { return null; }
  });
  ipcMain.handle('dialog:openVideos', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], defaultPath: settings.get().clipsDir || undefined,
      title: 'Choisis tes clips (Medal ou autres)', filters: [{ name: 'Vidéos', extensions: compilLib.VIDEO_EXT }] });
    if (r.canceled || !r.filePaths.length) return [];
    settings.update({ clipsDir: path.dirname(r.filePaths[0]) });     // la prochaine fois, le même dossier
    return r.filePaths;
  });
  ipcMain.handle('dialog:openVideo', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'],
      filters: [{ name: 'Vidéos', extensions: ['mkv', 'mp4', 'mov', 'flv'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('system:test', async () => {
    send('engine:progress', { command: 'benchmark', fraction: 0, message: 'Lecture des infos du PC' });
    const info = await perf.systemInfo();
    const bench = await engine('benchmark');
    const result = { ...info, ...bench, ...perf.verdict({ ...info, ...bench }), at: new Date().toISOString() };
    settings.update({ pcTest: result });
    return result;
  });
  ipcMain.handle('shell:openFolder', (_e, p) => shell.openPath(p));
  ipcMain.handle('friends:status', () => friendService.status());
  ipcMain.handle('friends:forClip', (_e, folder, clip) => friendService.friendsForClip(loadSession(folder), clip));
  ipcMain.handle('friends:pending', () => friendService.pending());
  ipcMain.handle('friends:accept', (_e, id) => friendService.accept(id));
  ipcMain.handle('friends:refuse', (_e, id) => friendService.refuse(id));
  ipcMain.handle('friends:request', (_e, folder, clip, to) => friendService.requestManual(loadSession(folder), clip, to));
  ipcMain.handle('friends:check', () => friendService.tick());
  ipcMain.handle('friends:invites', () => friendService.invites());
  ipcMain.handle('friends:inviteAnswer', (_e, who, accepted) => {
    friendService.answerInvite(who, !!accepted);
    send('friends:event', { type: 'invite-answered', from: who });   // pastille du menu à jour tout de suite
  });

  ipcMain.handle('discord:status', () => botStatus());
  ipcMain.handle('discord:setKey', async (_e, key) => {
    const k = String(key || '').trim();
    if (!discordBotLib.validKey(k)) throw new Error("Ce n'est pas une clé de bot : dans le portail Discord, onglet Bot, « Reset Token » puis « Copy ».");
    botKeyStore().save(k);
    await startDiscordBot();
    return botStatus();
  });
  ipcMain.handle('discord:removeKey', async () => {
    if (discordBot) { await discordBot.stop(); discordBot = null; }
    botKeyStore().save(null);
    return botStatus();
  });
  ipcMain.handle('discord:restart', async () => { await startDiscordBot(); return botStatus(); });
  ipcMain.handle('discord:members', () => (discordBot ? discordBot.members() : []));
  // Pages Discord seulement (portail développeur, lien d'invitation du bot).
  ipcMain.handle('discord:open', (_e, url) => {
    if (/^https:\/\/discord\.com\/(developers\/applications|oauth2\/authorize\?)/.test(String(url))) shell.openExternal(url);
  });
  startDiscordBot().catch((e) => log.warn('Bot Discord :', e.message));

  twitch = new TwitchAuth({ store: tokenStore() });
  let loginAbort = null;
  ipcMain.handle('twitch:status', () => (twitch.isConnected() ? { connected: true, user: twitch.tokens.user } : { connected: false }));
  ipcMain.handle('twitch:login', async () => {
    const login = await twitch.startDeviceLogin();
    loginAbort = new AbortController();
    shell.openExternal(login.url);   // page Twitch officielle, code déjà rempli
    twitch.waitForLogin(login, { signal: loginAbort.signal })
      .then((user) => { send('twitch:status', { connected: true, user }); startTwitchLive(); })
      .catch((e) => send('twitch:status', { connected: false, error: e.message }));
    return { userCode: login.userCode, url: login.url };
  });
  ipcMain.handle('twitch:cancelLogin', () => loginAbort && loginAbort.abort());
  ipcMain.handle('twitch:logout', () => { if (twitchLive) twitchLive.stop(); twitch.logout(); return { connected: false }; });
  ipcMain.handle('twitch:videos', () => twitch.getVideos(twitch.tokens.user.id));

  createWindow();
  startObs();
  markerService = new Markers({
    log,
    onMarker: (m) => {
      // Un marqueur ne compte que pendant un enregistrement OBS (c'est lui qui sera analysé).
      const counted = !!(obs && obs.state.recording);
      if (counted) {
        markers.push(m);
        const where = { raccourci: 'raccourci clavier', streamdeck: 'Stream Deck', appli: 'bouton de Sklip' }[m.source] || m.source;
        jadd('marker', `Marqueur (${where})`, { at: m.at });
      }
      log.info(`Marqueur (${m.source})${counted ? '' : ' ignoré : aucun enregistrement en cours'}`);
      send('marker:added', { ...m, counted, total: markers.length });
    },
  });
  markerService.setHotkey(globalShortcut, settings.get().markerHotkey);
  markerService.startHttp();
  ipcMain.handle('marker:add', () => markerService.add('appli'));
  ipcMain.handle('marker:hotkeyOk', () => !!markerService.hotkey);
  // « Vérifier avant le live » (voir precheck.js) : tout est lu, seul le micro est essayé 2 secondes.
  ipcMain.handle('precheck:run', async () => {
    const rows = await precheck.runPrecheck({
      settings: settings.get(),
      obsConnected: !!(obs && obs.identified),
      scenes: () => readScenes(obs, settings.get().sceneTypes || {}),
      recordDir: async () => (await obs.request('GetRecordDirectory')).recordDirectory,
      freeBytes: async (dir) => { const st = await fs.promises.statfs(dir); return st.bavail * st.bsize; },
      micTest: async () => {
        const folder = path.join(app.getPath('temp'), `sklip-micro-${Date.now()}`);
        try {
          const info = await engine('capture', { folder, disabled: ['game', 'discord', 'music'], max_seconds: 2 });
          const mic = info && info.tracks && info.tracks.mic;
          return { ok: !!(mic && mic.source && !mic.error), error: mic && mic.error };
        } finally { fs.rmSync(folder, { recursive: true, force: true }); }
      },
      running: () => new Promise((resolve) => require('node:child_process').execFile('tasklist', ['/fo', 'csv', '/nh'],
        { windowsHide: true, maxBuffer: 8 << 20 }, (err, out) => resolve(new Set(err ? [] : out.split(/\r?\n/)
          .map((l) => (l.split('","')[0] || '').replace(/^"/, '').toLowerCase()).filter(Boolean))))),
      twitchConnected: !!(twitch && twitch.isConnected()),
      hotkey: markerService.hotkey,
      streamDeck: !!(markerService.server && markerService.server.listening),
    });
    return { rows, verdict: precheck.verdict(rows), at: Date.now() };
  });
  startTwitchLive();

  if (app.isPackaged) {
    // Mises à jour (GitHub Releases) : cherchées au lancement puis toutes les 2 h, proposées dans un bandeau.
    try {
      updater = require('./updater').createUpdater({
        autoUpdater: require('electron-updater').autoUpdater, log, onChange: (st) => send('update:state', st),
      });
      updater.start();
    } catch (e) { log.warn('Mise à jour :', e); }
  }
});

app.on('will-quit', () => {
  if (markerService) markerService.stop(globalShortcut);
  // Analyse en cours : le moteur est arrêté (avant : il continuait caché) ; elle sera proposée à la reprise.
  if (analysisRunning && analysisPause.pid) { quitting = true; killTree(analysisPause.pid); }
  if (engineWorker) engineWorker.close();
  if (discordBot) discordBot.setRecording(null);
  stopAudioCapture();   // Sklip fermé pendant un live : la capture s'arrête proprement
});

app.on('window-all-closed', () => {
  if (obs) obs.close();
  if (twitchLive) twitchLive.stop();
  if (discordBot) discordBot.stop().catch(() => {});
  app.quit();
});
