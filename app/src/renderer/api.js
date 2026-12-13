// Dans Electron : window.sklip (preload). Dans un navigateur : données factices pour l'aperçu.
import { DEMO_SESSION, DEMO_JOURNAL, DEMO_LIVES, demoLive } from './demo-data.js';
const progressCbs = new Set();
const twitchCbs = new Set();
let twitchState = { connected: false };
const demoRecStart = Date.now() - (72 * 60 + 14) * 1000;
let demoInvites =[{ from: 'goomsii', at: Date.now() - 2 * 3600e3 }];
const demoStorage = { root: 'C:/Users/sky/Documents/Sklip'.replace(/\//g, '\\'), isDefault: true, old: [], recording: false, drives: [
  { letter: 'C', root: 'C:\\', free: 38e9, total: 500e9 }, { letter: 'D', root: 'D:\\', free: 1.2e12, total: 2e12 }] };
const mock = (() => {
  let settings = {
    obs: { url: 'ws://127.0.0.1:4455', password: '', autoRecord: true },
    analysisMode: 'end_of_stream', themes: ['kills', 'drole'], targetDuration: 180, themeDurations: { kills: 60, reactions: 60, drole: 60, communaute: 60, discussion: 60, bestof: 300 }, formats: ['9x16', '16x9'], autoExport: false,
    audio: { captureEnabled: true, volumes: { game: 1, mic: 1, discord: 1, music: 0 } }, markerHotkey: 'F9', retentionDays: 7,
    cam: { x: 0, y: 0, w: 0.22, h: 0.3 }, friends: [{ login: 'kamel', autoAccept: true }], firstRunDone: false, editorTourDone: false, pcTest: null,
  };
  const merge = (a, b) => (b && typeof b === 'object' && !Array.isArray(b) && a && typeof a === 'object'
    ? Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, k in b ? merge(a[k], b[k]) : a[k]]))
    : (b === undefined ? a : b));
  const noop = () => () => {};
  return {
    getSettings: async () => settings,
    updateSettings: async (p) => {
      settings = merge(settings, p);
      return settings;
    },
    engine: async (command, params) => {
      if (command === 'game-chat') {   // Aperçu : faux messages du chat du jeu
        await new Promise((r) => setTimeout(r, 900));
        return { clips: Object.fromEntries(params.clips.map((c, i) => [c.id, i ? [] : [
          { t: c.start + 2, user: 'tuffboy', text: 'pd', team: 'enemy', scope: 'Tout' },
          { t: c.start + 6, user: 'MaxTesLa', text: 'nice one', team: 'ally', scope: 'Équipe' }]])) };
      }
      if (command === 'transcribe') {   // Aperçu : faux sous-titres
        await new Promise((r) => setTimeout(r, 600));
        return { clips: Object.fromEntries(params.clips.map((c) => [c.id, [
          { start: c.start + 0.5, end: c.start + 0.9, text: 'Oh' }, { start: c.start + 0.9, end: c.start + 1.3, text: 'non' },
          { start: c.start + 1.3, end: c.start + 1.9, text: 'regarde!' }, { start: c.start + 3, end: c.start + 3.6, text: 'Il' },
          { start: c.start + 3.6, end: c.start + 4.1, text: 'est' }, { start: c.start + 4.1, end: c.start + 4.8, text: 'mort!' }]])) };
      }
      // Aperçu : simule l'avancement d'un rendu.
      for (let i = 1; i <= 5; i++) {
        await new Promise((r) => setTimeout(r, 300));
        progressCbs.forEach((cb) => cb({ command, fraction: i / 5, message: i < 5 ? `Clip ${i}/4` : 'Terminé' }));
      }
      return { output: 'Sklip/Streams/2026-11-24_ranked-avec-les-potes/montages/sklip_kills_9x16.mp4' };
    },
    listClips: async () => [
      { file: 'C:/demo/sklip_kills_9x16.mp4', name: 'sklip_kills_9x16.mp4', stream: 'Ranked avec les potes', day: '2026-11-26',
        themeName: 'Kills', fmt: '9x16', size: 41e6, mtime: Date.now() - 3600e3, posted: false,
        post: { title: 'Triple kill au Vandal 🔥', hashtags: ['#valorant', '#valorantclips', '#fyp'] } },
      { file: 'C:/demo/sklip_bestof_16x9.mp4', name: 'sklip_bestof_16x9.mp4', stream: 'Ranked avec les potes', day: '2026-11-26',
        themeName: 'Best-of', fmt: '16x9', size: 180e6, mtime: Date.now() - 7200e3, posted: true,
        post: { title: 'Best-of du live : VICTOIRE 13-11 🏆 (+16 RR)', hashtags: ['#valorant', '#ranked'] } },
    ],
    clipPosted: async () => true,
    showClip: noop, openClip: noop, openClipsFolder: async () => 'C:/Users/sky/Documents/Sklip/Streams/2026-11-26_ranked/montages/sklip_kills_9x16.mp4'.split('/').join(String.fromCharCode(92)), openUploadSite: noop, studioApps: async () => ({ tiktok: true, youtube: false, capcut: true }),
    openCapcut: async () => true, dragClip: noop,
    listMusic: async () => [
      { file: 'C:/demo/Night Drive.mp3', title: 'Night Drive', artist: 'Pack Sklip', duration: 152 },
      { file: 'C:/demo/Neon Tears.mp3', title: 'Neon Tears', artist: 'Pack Sklip', duration: 128 },
      { file: 'C:/demo/Afterhours.mp3', title: 'Afterhours', artist: 'Pack Sklip', duration: 175 },
    ],
    openMusicFolder: noop, openFacesFolder: noop, listFaces: async () => ['choc.png', 'rire.png'],
    redoThumbnail: async () => ({ thumbnail: null, face: 'C:/demo/rire.png', faces: 2 }),
    listStreams: async () => [
      { name: '2026-11-24_ranked-avec-les-potes', title: 'Ranked avec les potes', folder: '',
        stats: { kills: 87, aces: 1, raids: [{ channel: 'Kamel', viewers: 42 }], peak_viewers: 134 } },
    ],
    journalList: async () => [{ id: DEMO_JOURNAL.id, start: DEMO_JOURNAL.start, stop: DEMO_JOURNAL.stop, count: DEMO_JOURNAL.events.length, problems: 1 },
      { id: DEMO_JOURNAL.id - 2 * 86400e3, start: DEMO_JOURNAL.id - 2 * 86400e3, stop: DEMO_JOURNAL.id - 2 * 86400e3 + 3 * 3600e3, count: 9, problems: 0 }],
    journalGet: async () => DEMO_JOURNAL,
    onJournal: noop,
    obsScenes: async () => [
      { name: 'Just Chatting', guess: 'discussion', type: settings.sceneTypes?.['Just Chatting'] || 'discussion', chosen: !!settings.sceneTypes?.['Just Chatting'], cam: { x: 0.125, y: 0, w: 0.75, h: 1 }, full: true },
      { name: 'Valorant', guess: 'jeu', type: settings.sceneTypes?.Valorant || 'jeu', chosen: !!settings.sceneTypes?.Valorant, cam: { x: 0.026, y: 0.056, w: 0.224, h: 0.222 }, full: false, overlays: [{ name: 'Logo', zones: ['kill'], rect: { x: 0.448, y: 0.759, w: 0.104, h: 0.111 } }] },
      { name: 'Je reviens', guess: 'pause', type: settings.sceneTypes?.['Je reviens'] || 'pause', chosen: !!settings.sceneTypes?.['Je reviens'], cam: null, full: false },
      { name: 'Valo + grande cam', guess: 'discussion', type: settings.sceneTypes?.['Valo + grande cam'] || 'discussion', chosen: !!settings.sceneTypes?.['Valo + grande cam'], cam: { x: 0.55, y: 0.3, w: 0.45, h: 0.7 }, full: false },
    ],
    livesList: async () => DEMO_LIVES,
    liveGet: async (folder) => demoLive(folder),
    liveRosterRename: async (_f, game, from, to) => {
      const p = (DEMO_SESSION.roster.find((r) => r.game === game) || { players: [] }).players.find((x) => x.name === from);
      if (p) p.name = to;
      return DEMO_SESSION.roster;
    },
    liveThumb: async (folder) => (typeof window !== 'undefined' && window.__demoThumbs ? window.__demoThumbs[folder] : null) || null,
    openVideo: async () => null,
    pathForFile: () => null,
    openVideos: async () => ['C:/Users/sky/Videos/Medal/Clips/Valorant ace sur Bind.mp4', 'C:/Users/sky/Videos/Medal/Clips/Clutch 1v3.mp4'],
    compilInspect: async (files) => files.map((f, i) => ({ path: f, name: f.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, ''), size: 48e6 + i * 9e6, mtime: Date.now() - (files.length - i) * 36e5, duration: 30 + i * 7.5, ok: true })),
    compilThumb: async () => null, compilStart: async () => ({ folder: 'demo' }), compilAppend: async () => ({ folder: 'demo' }),
    compilCopies: async () => ({ total: 1.4e9, items: [{ size: 9e8, exported: true, title: 'Mes clips du 07/12' }, { size: 5e8, exported: false, title: 'Mes clips du 08/12' }] }),
    compilCleanup: async () => ({ freed: 9e8, count: 1, total: 5e8, items: [{ size: 5e8, exported: false, title: 'Mes clips du 08/12' }] }),
    analyzeVideo: async () => ({ folder: 'demo' }),
    reanalyze: async () => { await new Promise((r) => setTimeout(r, 1500)); return { folder: 'demo' }; },
    appVersion: async () => '0.1.32',
    // Aperçu : localStorage demoUpdate = {"status":"ready","version":"0.1.18"} pour voir le bandeau.
    updateState: async () => { try { return JSON.parse(localStorage.getItem('demoUpdate') || 'null') || { status: 'idle' }; } catch { return { status: 'idle' }; } },
    updateInstall: async () => { window.alert('Aperçu : Sklip redémarrerait sur la nouvelle version.'); return true; },
    updateCheck: async () => { await new Promise((r) => setTimeout(r, 700)); return { result: 'latest' }; },
    onUpdateState: noop,
    analysisCancel: async () => true,
    analysisRestart: async () => true,
    analysisResume: async () => null,
    analysisDropInterrupted: async () => true,
    analysisStatus: async () => { try { const d = JSON.parse(localStorage.getItem('demoAnalysis') || 'null'); if (d) return { ...d, startedAt: Date.now() - d.ago * 1000 }; } catch { /* aperçu */ } return { running: false }; },
    editorSession: async (_f, theme) => ({ ...DEMO_SESSION, theme: theme || 'kills', themes: ['kills', 'drole'],
      // Aperçu : localStorage demoVideo = adresse d'une vidéo pour voir l'éditeur avec de vraies images.
      ...(localStorage.getItem('demoVideo') ? { stream: { ...DEMO_SESSION.stream, video: localStorage.getItem('demoVideo') } } : {}) }),
    sessionRetarget: async (_f, theme, seconds) => {
      await new Promise((r) => setTimeout(r, 600));
      return { ...DEMO_SESSION, theme: theme || 'kills', themes: ['kills', 'drole'], target: seconds, project: null };
    },
    onAnalysisState: noop, onAnalysisDone: noop, onSessionRefreshed: noop,
    sfxFiles: async () => null,
    saveSticker: async (_f, name) => `demo/${name}.png`,
    styleGet: async () => ({ montages: 4, types: { kill: { n: 9, kept: 8, removedRate: 0.11, dStart: -5, dEnd: 2, layout: 'cam_full' },
      raid: { n: 4, kept: 0, removedRate: 1, dStart: 0, dEnd: 0, layout: null } }, teaser: true, subtitles: true, volumes: { mic: 1.2 } }),
    styleReset: async () => ({ montages: 0, types: {} }),
    agentsList: async () => [{ uuid: '707eab51-4836-f488-046a-cda6bf494859', name: 'Viper' }, { uuid: 'a3bfb853-43b2-7238-a4f1-ad90e9e46bcc', name: 'Reyna' },
      { uuid: 'bb2a4828-46eb-8cd1-e765-15848195d751', name: 'Neon' }],
    agentPortrait: async (uuid) => (typeof window !== 'undefined' && window.__demoPortraits ? window.__demoPortraits[uuid] : null) || null,
    addMarker: async () => ({ at: Date.now() }),
    markerHotkeyOk: async () => true,
    onMarker: noop,
    bugReport: async () => 'Bureau/sklip-rapport.txt',
    sendBugReport: async () => { await new Promise((r) => setTimeout(r, 600)); return { ok: true, to: 'sky' }; },
    receivedReports: async () => ({ dir: 'C:/Users/sky/Documents/Sklip/Rapports', files: ['2026-11-30-17-49_goomsii_v0.1.19.txt'], mine: true }),
    openReceivedReports: async () => {},
    openLogs: async () => {},
    testPc: async () => {
      // Aperçu : faux test d'un PC puissant.
      for (const [f, m] of [[0.05, 'Préparation de la vidéo de test'], [0.35, "Mesure de la vitesse d'analyse"], [0.85, "Recherche de l'encodeur vidéo"]]) {
        progressCbs.forEach((cb) => cb({ command: 'benchmark', fraction: f, message: m }));
        await new Promise((r) => setTimeout(r, 500));
      }
      settings.pcTest = { verdict: 'live', mode: 'live', projected: 62, cpu: 'AMD Ryzen 7 (aperçu)', cores: 16, ramGB: 32, gpus: ['AMD Radeon (aperçu)'],
        reasons: ["Valorant n'était pas ouvert : on a supposé qu'il prendrait ~55 % du processeur.", 'Analyse : 11.4× plus rapide que le temps réel.'] };
      return settings.pcTest;
    },
    twitchStatus: async () => twitchState,
    twitchLogin: async () => {
      setTimeout(() => { twitchState = { connected: true, user: { name: 'Sky', login: 'sky' } }; twitchCbs.forEach((cb) => cb(twitchState)); }, 2500);
      return { userCode: 'WXYZ-1234', url: 'https://www.twitch.tv/activate' };
    },
    twitchCancelLogin: async () => {},
    twitchLogout: async () => { twitchState = { connected: false }; return twitchState; },
    twitchVideos: async () => [],
    onTwitchStatus: (cb) => { twitchCbs.add(cb); return () => twitchCbs.delete(cb); },
    onTwitchEvent: noop,
    // Aperçu : localStorage demoBot = '1' pour voir le bot connecté.
    discordStatus: async () => (localStorage.getItem('demoBot') ? { hasKey: true, state: 'ready', tag: 'Sklip#8453', guilds: 2,
      channel: localStorage.getItem('demoBot') === 'vocal' ? 'Game🎮 (Chez Sky)' : null,
      guilds: [{ id: '1', name: 'Chez Sylvaé et Skyjoy', problem: 'perm', members: 5, invite: 'https://discord.com/oauth2/authorize?client_id=1' },
        { id: '2', name: 'La team', problem: null, members: 3 }, { id: '3', name: 'Serveur de Bom', problem: 'order', members: 0 }],
      invite: 'https://discord.com/oauth2/authorize?client_id=1579129552368836719&scope=bot%20applications.commands&permissions=269485056' }
      : { hasKey: false, state: 'off' }),
    discordSetKey: async () => { localStorage.setItem('demoBot', '1'); return api.discordStatus(); },
    discordRemoveKey: async () => { localStorage.removeItem('demoBot'); return { hasKey: false, state: 'off' }; },
    discordRestart: async () => api.discordStatus(),
    discordMembers: async () => [{ name: 'Bom', user: 'bom_77' }, { name: 'Lia', user: 'lia.v' }],
    onDiscordState: noop,
    discordOpen: async (url) => { window.open(url, '_blank'); },
    openFolder: async () => {},
    onObsStatus: (cb) => { setTimeout(() => cb({ connected: true }), 0); return () => {}; },
    obsCurrent: async () => ({ connected: true }),
    precheck: async () => ({ at: Date.now(), verdict: { level: 'warn', text: 'Prêt, 1 point à vérifier' }, rows: [
      { id: 'obs', label: 'OBS', level: 'ok', detail: 'Connecté (lecture seule : Sklip ne touche à rien).' },
      { id: 'scenes', label: 'Scènes OBS', level: 'ok', detail: 'Jeu : Valorant · Discussion : Just Chatting' },
      { id: 'ov', label: 'Overlay « Logo »', level: 'warn', detail: 'Dans « Valorant », il cache la bannière des kills : des moments peuvent être ratés.' },
      { id: 'disk', label: "Disque de l'enregistrement", level: 'ok', detail: '412 Go libres.' },
      { id: 'mic', label: 'Micro', level: 'ok', detail: 'Capté (essai de 2 secondes).' },
      { id: 'game', label: 'Son du jeu', level: 'info', detail: 'Valorant pas encore ouvert : Sklip le captera dès que tu le lances.' },
      { id: 'discord', label: 'Discord', level: 'ok', detail: 'Discord ouvert : son capté.' },
      { id: 'twitch', label: 'Twitch', level: 'ok', detail: 'Connecté : raids, chat, catégorie et clips des viewers.' },
      { id: 'markers', label: 'Marqueurs', level: 'ok', detail: 'Prêts : touche F9 et Stream Deck.' }] }),
    onObsState: noop, onObsEvent: noop, onObsError: noop,
    onEngineProgress: (cb) => { progressCbs.add(cb); return () => progressCbs.delete(cb); },
    friendsStatus: async () => ({ ready: true, login: 'sky', mutual: ['kamel'] }),
    friendsInvites: async () => demoInvites,
    friendsInviteAnswer: async (who) => { demoInvites = demoInvites.filter((i) => i.from !== who); },
    recordingStatus: async () => {   // Aperçu : enregistrement en cours depuis 1 h 12, niveaux qui bougent
      const w = (a) => Math.max(0, a * (0.5 + 0.5 * Math.sin(Date.now() / 300 + a * 9)));
      return { obsConnected: true, recording: true, since: demoRecStart, markers: 2, scene: { name: 'Valorant', type: 'jeu' },
        captureEnabled: true, capturing: true, captureAge: 800, free: 250e9, analysisMode: 'end_of_stream',
        capture: { at: Date.now() / 1000, tracks: {
          game: { source: 'VALORANT-Win64-Shipping.exe', level: w(0.3), seconds: 4300, heard_ago: 0.2 },
          mic: { source: 'micro par défaut', level: w(0.15), seconds: 4300, heard_ago: 1.1 },
          discord: { source: 'Discord.exe', level: w(0.05), seconds: 4300, heard_ago: 12 },
          music: { source: null, level: 0, seconds: 4300, heard_ago: null } } } };
    },
    storageInfo: async () => ({ ...demoStorage, root: settings.libraryRoot || demoStorage.root, isDefault: !settings.libraryRoot }),
    storageChoose: async (choice) => {
      settings = merge(settings, { libraryRoot: choice === 'browse' ? 'E:\\Montages\\Sklip' : `${choice}Sklip` });
      return { ...demoStorage, root: settings.libraryRoot, isDefault: false, old: [demoStorage.root] };
    },
    friendsForClip: async () => ['kamel'],
    friendsPending: async () => [{ id: 'kamel-sky-1', from: 'kamel', reason: 'ace', wall_start: Date.now() - 3600e3 }],
    friendsAccept: async () => {}, friendsRefuse: async () => {},
    friendsRequest: async () => 'demo', friendsCheck: async () => {},
    onFriendsEvent: noop,
  };
})();

export const api = typeof window !== 'undefined' && window.sklip ? window.sklip : mock;
