// Modèle de l'éditeur de montage : fonctions pures (testées dans test/editor-model.test.js).
// Un projet de montage = { streamDuration, fmt, bpm, clips: [...], volumes, texts }.

const { isViewerMessage, cleanChatText } = require('../main/chat-bots');
const FX = require('./effects-model');
const ADV = require('./advanced-model');

const TRACKS = ['game', 'mic', 'discord', 'music'];
const TRACK_LABELS = { game: 'Jeu', mic: 'Micro', discord: 'Discord', music: 'Musique' };
const DEFAULT_VOLUMES = { game: 1, mic: 1, discord: 1, music: 0 };
const LAYOUTS = { cam_top: 'Cam en haut', cam_bottom: 'Cam en bas', game_only: 'Jeu seul', cam_full: 'Cam en grand' };
const MIN_CLIP = 1.0;
// Contexte autour d'un moment (demande de Sky : 6 s c'est trop court, on ne voit pas l'action venir).
const CONTEXT_BEFORE = 30.0;     // s avant le moment (rire, kill, cri…)
const CONTEXT_AFTER = 8.0;       // s après : la réaction, et ne pas couper le streamer qui parle encore
const COMBO_LEAD = 10.0;         // multi-kill / ace / clutch : s avant le premier kill
// Un clip viewer est créé APRÈS l'action, et le viewer choisit son extrait jusqu'à ~90 s avant (Sky : 1 min à 1 min 30).
const VIEWER_CLIP = { before: 85.0, after: 10.0 };
// Fins de partie : le dernier round avant la bannière ; l'écran du rang ne dure que 1 à 3 s (avant : chargement).
const TYPE_WINDOW = { victory: [0.2, 1.8], defeat: [0.2, 1.8], rr: [1.5, 3.5] };   // comme le moteur (selection.py)

/** Fenêtre [début, fin] du clip proposé pour un moment. */
function momentWindow(m) {
  if (m.type === 'viewer_clip') {
    const mt = m.meta || {};
    if (mt.before != null) return { start: m.t - mt.before - 5, end: m.t + (mt.after || 0) + 3 };   // passage exact du clip
    return { start: m.t - VIEWER_CLIP.before, end: m.t + VIEWER_CLIP.after };
  }
  if (TYPE_WINDOW[m.type]) return { start: m.t - TYPE_WINDOW[m.type][0], end: m.t + TYPE_WINDOW[m.type][1] };
  const first = m.meta && m.meta.t_start != null ? Number(m.meta.t_start) : m.t;
  return { start: Math.min(m.t - CONTEXT_BEFORE, first - COMBO_LEAD), end: m.t + CONTEXT_AFTER };
}

let idSeq = 0;
const newId = () => `c${Date.now().toString(36)}${(idSeq++).toString(36)}`;

function makeClip(c) {
  return {
    id: c.id || newId(),
    start: c.start,
    end: c.end,
    layout: c.layout || 'cam_top',
    cam: c.cam || null,          // webcam de la scène OBS de ce clip (Just Chatting…), sinon celle du montage
    scene: c.scene || null,      // passage : « VALORANT », « Just Chatting »…
    focus: c.focus,              // « Cam en grand » : centre du visage dans la webcam ({ x, y } de 0 à 1) ;
                                 // undefined = pas encore cherché, null = pas trouvé (centre de la webcam)
    volumes: c.volumes || {},
    moments: c.moments || [],
    subs: c.subs || null,        // sous-titres : null = pas encore générés ; sinon lignes [{ start, end, words }]
    friend: c.friend || null,    // réaction d'un pote : { id, name, file, offset, duration, mode, pos, cutT, cutDur }
    voices: c.voices || [],      // répliques des coéquipiers : [{ agent, name, start, end, text, on, auto }]
    chat: c.chat || [],          // bulles du chat : [{ t, user, text, color, badges, start, end, auto }] (temps du stream)
    gameChat: c.gameChat || null, // messages du chat du jeu lus dans l'image : null = pas encore lus ; [{ t, user, text, team }]
    teaser: c.teaser || false,    // morceau du teaser du début (les meilleurs instants en coupes rapides)
    speed: c.speed || 1,          // montage avancé (advanced-model.js) : vitesse, transition vers le clip suivant, textes
    trans: c.trans || null,
    texts: c.texts || [],
    keys: c.keys || [],
    part: c.part || null,         // vidéo YouTube : « game:3 » (partie n° 3) ou « talk » (Just Chatting)
  };
}

function createProject({ clips = [], streamDuration, fmt = '9x16', bpm = null, volumes, texts, bgm } = {}) {
  return {
    streamDuration,
    fmt,
    bpm,
    clips: clips.map(makeClip),
    volumes: { ...DEFAULT_VOLUMES, ...(volumes || {}) },
    autoMix: true,               // niveaux cohérents, voix devant, volume final -14 LUFS
    cleanMic: false,             // à cocher : micro coupé entre les phrases, plus de clavier ni de souris (Sky 27/11)
    texts: { subtitles: true, subStyle: 'surligne', enabled: false, ace: true, killCounter: true, mates: true, pseudo: '', ...(texts || {}) },
    bgm: { on: false, seed: 0, volume: 1, ...(bgm || {}) },   // musique libre de droits ajoutée (voir planMusic)
  };
}

// ── Musique libre de droits (Sky 27/11) ────────────────────────────────────────────────────────────────────
// Morceaux du pack Sklip + du dossier « Mes musiques », choisis pour couvrir toute la durée du montage :
// un seul morceau s'il est assez long, sinon plusieurs enchaînés avec un fondu (le moteur fait le fondu).
const MUSIC_XFADE = 2.0;          // comme le moteur (render.MUSIC_XFADE)

function seeded(seed) {
  let x = ((Math.abs(Math.floor(seed)) * 2654435761 + 12345) % 2147483646) + 1;
  const next = () => (x = (x * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 8; i++) next();          // les premiers tirages se ressemblent d'un numéro à l'autre
  return next;
}

/** [{ file, start, dur, title, artist }] : morceaux joués l'un après l'autre. `seed` change le tirage (« Changer »). */
function planMusic(tracks, total, seed = 0) {
  const pool = (tracks || []).filter((t) => t && t.file && t.duration > MUSIC_XFADE * 3);
  if (!pool.length || !(total > 0)) return [];
  const rnd = seeded(seed + 1);
  const order = pool.map((t) => [rnd(), t]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const one = order.find((t) => t.duration >= total);
  const pick = (t, dur) => ({ file: t.file, start: 0, dur: round(dur), title: t.title || null, artist: t.artist || null });
  if (one) return [pick(one, total)];
  const out = [];
  let left = total;
  for (let i = 0; left > 0 && i < 50; i++) {
    const t = order[i % order.length];
    if (order.length > 1 && out.length && out[out.length - 1].file === t.file) continue;
    const dur = Math.min(left, t.duration - MUSIC_XFADE);
    out.push(pick(t, dur));
    left -= dur;
  }
  return out;
}

const musicName = (m) => (m.title ? (m.artist ? `${m.title} – ${m.artist}` : m.title)
  : String(m.file).split(/[\\/]/).pop().replace(/\.[a-z0-9]+$/i, ''));

function setBgm(p, patch) {
  return { ...p, bgm: { on: false, seed: 0, volume: 1, ...(p.bgm || {}), ...patch } };
}

const totalDuration = (p) => p.clips.reduce((s, c) => s + ADV.outDur(c), 0);

// ── Vidéo YouTube (Sky 26/11 et 28/11) ──────────────────────────────────────────────────────────────────────
// Deux thèmes : « youtube » (best-of du live, 8–15 min) et « youtube_partie » (la meilleure partie, round par
// round). 16:9, sans teaser, sous-titres coupés, coupes sèches. Elle s'ouvre sur le Just Chatting du début et
// finit par celui de la fin. À l'export, le moteur met un écran « PARTIE 2 » seulement quand on change de partie,
// grossit la webcam quand le streamer réagit (option), ajoute 15 s « Abonne-toi / rejoins-moi sur Twitch » (la
// place des écrans de fin YouTube), et écrit la description avec chapitres + une miniature avec sa tête.
const LONG_THEMES = ['youtube', 'youtube_partie'];
const YT_CARD = 1.2;              // comme le moteur (youtube.CARD_DUR)
const YT_OUTRO = 15;              // youtube.OUTRO_DUR
const isLongTheme = (theme) => LONG_THEMES.includes(theme);
// « Tous les clips du live » (Sky 30/11) : pas de durée à choisir, tout ce que Sklip a repéré.
const ALL_THEME = 'tous';
const COMPIL_THEME = 'compil';     // « Mes clips » : montage fait avec des clips déposés (Medal…, Sky 07/12)
const isAutoLength = (theme) => isLongTheme(theme) || theme === ALL_THEME || theme === COMPIL_THEME;

// ---------- Clips déposés (Medal ou autres, Sky 07/12) ----------
// Les clips sont bout à bout dans une vidéo de travail : p.parts = [{ name, start, end }] dit où est chacun.
// Un morceau du montage ne déborde jamais sur le clip d'à côté (ce serait un autre moment, une autre partie).
/** Le clip déposé qui contient l'instant t (temps de la vidéo de travail), ou null. */
function partAt(p, t) {
  return (p.parts || []).find((x) => x.start <= t && t < x.end) || null;
}
/** Bords [start, end] gardés dans le clip déposé qui contient `ref` (sans clips déposés : inchangés). */
function clampToPart(p, ref, start, end) {
  const part = partAt(p, ref);
  if (!part) return { start, end };
  const s = Math.max(part.start, start);
  const e = Math.min(part.end, end);
  // Trop court une fois rogné : au moins MIN_CLIP (ou tout le clip déposé s'il est plus court).
  return { start: round(Math.max(part.start, Math.min(s, part.end - MIN_CLIP))), end: round(Math.min(part.end, Math.max(e, part.start + MIN_CLIP))) };
}
/**
 * Clips ajoutés à un montage « Mes clips » déjà retouché (Sky 08/12) : les nouveaux clips déposés (parts en plus)
 * arrivent à la fin, avec les morceaux proposés par Sklip ; tout ce qui était déjà retouché ne bouge pas.
 */
function appendParts(p, parts, clips = [], moments = [], streamDuration = null) {
  const known = (p.parts || []).length;
  if (!parts || parts.length <= known) return p;
  const fresh = parts.slice(known);
  const inFresh = (t) => fresh.some((x) => x.start <= t && t < x.end);
  const added = clips.filter((c) => inFresh((c.start + c.end) / 2))
    .map((c) => makeClip({ ...c, moments: moments.filter((m) => m.t >= c.start && m.t <= c.end) }));
  return { ...p, parts: parts.map(({ name, start, end }) => ({ name, start, end })), clips: [...p.clips, ...added],
    streamDuration: streamDuration ?? p.streamDuration };
}

/** « Clip entier » : le morceau reprend tout son clip déposé (avec tous ses moments). */
function wholeClip(p, id, moments = []) {
  const c = p.clips.find((x) => x.id === id);
  const part = c && partAt(p, (c.start + c.end) / 2);
  if (!part) return p;
  const ms = (moments || []).filter((m) => m.t >= part.start && m.t <= part.end);
  return updateClip(p, id, { start: part.start, end: part.end, moments: ms.length ? ms : c.moments });
}
const TALK_TYPES = ['laugh', 'scream', 'chat_spike', 'raid', 'viewer_peak', 'viewer_clip', 'marker'];

function asYoutube(p, theme = 'youtube') {
  return { ...p, youtube: true, ytTheme: isLongTheme(theme) ? theme : 'youtube', fmt: '16x9', teaserOff: true,
    camZoom: p.camZoom !== false, clips: p.clips.filter((c) => !c.teaser), texts: { ...p.texts, subtitles: false } };
}

/** Partie de chaque clip (« game:3 », « talk ») ; un clip sans info prend celle d'avant (comme youtube.parts). */
function clipParts(clips) {
  let prev = null;
  return clips.map((c) => {
    const ms = c.moments || [];
    const g = ms.find((m) => m.meta && m.meta.game != null);
    const own = c.part || (g ? `game:${g.meta.game}` : ms.every((m) => TALK_TYPES.includes(m.type)) ? 'talk' : null);
    prev = own || prev;
    return prev;
  });
}

/** Écran de transition avant le clip i : seulement quand on change de partie (youtube.has_card). */
function ytCards(p) {
  if (!p.youtube) return p.clips.map(() => false);
  const ps = clipParts(p.clips);
  return ps.map((x, i) => i > 0 && !!x && !!ps[i - 1] && x !== ps[i - 1]);
}

/** Durée de la vidéo exportée : les clips, plus les écrans de transition et la fin d'une vidéo YouTube. */
const exportDuration = (p) => totalDuration(p)
  + (p.youtube && p.clips.length ? YT_CARD * ytCards(p).filter(Boolean).length + YT_OUTRO : 0);

const setCamZoom = (p, on) => ({ ...p, camZoom: !!on });

/** Position de début de chaque clip dans le montage final. */
function clipOffsets(p) {
  let t = 0;
  return p.clips.map((c) => { const o = t; t += ADV.outDur(c); return o; });
}

/** Instant du montage où passe l'instant `t` du stream, dans le clip n° i (un clip accéléré passe plus vite). */
const atStream = (p, i, t) => clipOffsets(p)[i] + Math.max(0, t - p.clips[i].start) / ADV.speedOf(p.clips[i]);

function updateClip(p, id, patch) {
  return { ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}

/** Déplace un clip à une nouvelle position dans la timeline (glisser-déposer). */
function moveClip(p, id, toIndex) {
  const from = p.clips.findIndex((c) => c.id === id);
  if (from < 0) return p;
  const clips = p.clips.slice();
  const [c] = clips.splice(from, 1);
  const to = Math.max(0, Math.min(clips.length, toIndex > from ? toIndex - 1 : toIndex));
  clips.splice(to, 0, c);
  return { ...p, clips };
}

function snapDuration(d, bpm) {
  if (!bpm) return d;
  const beat = 60 / bpm;
  return Math.max(1, Math.round(d / beat)) * beat;
}

/**
 * Rogne un clip en tirant un de ses bords. `edge` = 'start' | 'end', `delta` en secondes
 * (positif = vers la droite). Respecte : durée min, bornes du stream, grille BPM.
 */
function trimClip(p, id, edge, delta, speech = null) {
  const c = p.clips.find((x) => x.id === id);
  if (!c) return p;
  let { start, end } = c;
  const maxEnd = p.streamDuration ?? Infinity;
  const sp = ADV.speedOf(c);
  const onBeat = (d) => snapDuration(d / sp, p.bpm) * sp;      // la durée FINALE tombe sur le tempo
  if (edge === 'start') {
    start = Math.max(0, Math.min(end - MIN_CLIP, start + delta));
    if (p.bpm) start = Math.max(0, end - onBeat(end - start));
    else if (speech) start = Math.min(end - MIN_CLIP, snapToSpeech(start, 'start', speech));
  } else {
    end = Math.min(maxEnd, Math.max(start + MIN_CLIP, end + delta));
    if (p.bpm) end = Math.min(maxEnd, start + onBeat(end - start));
    else if (speech) end = Math.min(maxEnd, Math.max(start + MIN_CLIP, snapToSpeech(end, 'end', speech)));
  }
  if (p.parts) ({ start, end } = clampToPart(p, (c.start + c.end) / 2, start, end));
  return updateClip(p, id, { start: round(start), end: round(end) });
}

// La voix du streamer (`speech` = [[début, fin], …] dans le temps du stream, trouvé à l'analyse).
const SNAP = 0.35;        // s : un bord tiré près d'un début/fin de phrase s'y colle (aimant)
const SENTENCE_MAX = 6;   // s : « Ajuster aux phrases » ne bouge pas un bord de plus de 6 s

/** Aimant : colle `t` au début (edge 'start') ou à la fin (edge 'end') de phrase le plus proche, s'il est tout près. */
function snapToSpeech(t, edge, speech) {
  let best = t; let dist = SNAP;
  for (const [a, b] of speech || []) {
    const x = edge === 'start' ? Math.max(0, a - 0.15) : b + 0.2;
    if (Math.abs(x - t) < dist) { dist = Math.abs(x - t); best = x; }
  }
  return best;
}

/** La phrase en cours à l'instant t, ou null (phrases triées : recherche par moitiés). */
function sentenceAt(t, speech) {
  if (!speech || !speech.length) return null;
  const s = speech[FX.speechFrom(speech, t)];
  return s && s[0] < t && t < s[1] ? s : null;
}

const EDGE_BACK = 2.5;     // s : un début en pleine phrase recule jusqu'au début de la phrase (au plus)
const EDGE_ON = 3;        // s : une fin en pleine phrase attend la fin de la phrase (au plus)
const EDGE_TRIM = 1;      // s : sinon, un bout de phrase de moins d'1 s au bord est enlevé

/** Bords d'un clip qui ne coupent pas une phrase (Sky 07/12), sans perdre ses moments. { start, end }. */
function smoothEdges(c, speech, maxT = null) {
  let { start, end } = c;
  const ts = (c.moments || []).flatMap((m) => ((m.meta && m.meta.kills) || [m.t]).map(Number)).filter(Number.isFinite);
  const first = ts.length ? Math.min(...ts) : Infinity;
  const last = ts.length ? Math.max(...ts) : -Infinity;
  const s = sentenceAt(start, speech);
  if (s) {
    if (start - s[0] <= EDGE_BACK) start = Math.max(0, s[0] - 0.15);
    else if (s[1] - start <= EDGE_TRIM && s[1] + 0.05 < first - 1) start = s[1] + 0.05;
  }
  const e = sentenceAt(end, speech);
  if (e) {
    if (e[1] - end <= EDGE_ON) end = e[1] + 0.2;
    else if (end - e[0] <= EDGE_TRIM && e[0] - 0.05 > last + 1) end = e[0] - 0.05;
  }
  if (maxT != null) end = Math.min(end, maxT);
  return end - start >= MIN_CLIP ? { start: round(start), end: round(end) } : { start: c.start, end: c.end };
}

/** Tous les clips d'un nouveau montage (pas le teaser, ni les morceaux collés d'une coupe) calés sur les phrases. */
function fitEdges(p, speech) {
  if (!speech || !speech.length || p.youtube) return p;
  const clips = p.clips.map((c, i) => {
    if (c.teaser || c.joined) return c;
    const next = p.clips[i + 1];
    const f = smoothEdges(c, speech, p.streamDuration);
    const e = clampToPart(p, (c.start + c.end) / 2, f.start, f.end);
    return { ...c, start: e.start, end: next && next.joined ? c.end : e.end };
  });
  return { ...p, clips };
}

/** « Ajuster aux phrases » : si un bord coupe une phrase, on recule le début / prolonge la fin jusqu'à elle. */
function fitToSentences(p, id, speech) {
  const c = p.clips.find((x) => x.id === id);
  if (!c || !speech) return p;
  let { start, end } = c;
  const s = sentenceAt(start, speech);
  if (s && start - s[0] <= SENTENCE_MAX) start = Math.max(0, s[0] - 0.15);
  const e = sentenceAt(end, speech);
  if (e && e[1] - end <= SENTENCE_MAX) end = Math.min(p.streamDuration ?? Infinity, e[1] + 0.2);
  if (p.parts) ({ start, end } = clampToPart(p, (c.start + c.end) / 2, start, end));
  return updateClip(p, id, { start: round(start), end: round(end) });
}

const REACTION_STATUS = {
  refused: 'demande refusée',
  absent: "pas d'enregistrement à ce moment-là",
  not_together: "son Sklip ne vous a pas vus en chat partagé à ce moment-là",
  error: "son Sklip n'a pas réussi à découper sa webcam",
  expired: "pas de réponse en 7 jours (il n'a pas ouvert Sklip)",
};
/** Pourquoi une réaction n'est pas arrivée, en clair. */
function reactionStatusText(status) { return REACTION_STATUS[status] || 'réaction indisponible'; }

/** Bords qui coupent une phrase : { start: bool, end: bool }. */
function cutsSentence(c, speech) {
  return { start: !!sentenceAt(c.start, speech), end: !!sentenceAt(c.end, speech) };
}

function round(x) { return Math.round(x * 1000) / 1000; }

/**
 * Place d'un clip ajouté (Sky 07/12 : « qu'ils se rajoutent par rapport à la timeline et pas à la fin ») : dans
 * l'ordre du live, avant le premier clip qui commence après lui ; jamais devant le teaser du début.
 */
function chronoIndex(clips, start) {
  const i = clips.findIndex((c) => !c.teaser && c.start > start);
  return i < 0 ? clips.length : i;
}

/** Ajoute un moment détecté comme nouveau clip (à sa place dans l'ordre du live, ou à l'index donné). */
function addMoment(p, moment, index = null, speech = null) {
  const w = momentWindow(moment);
  let start = Math.max(0, w.start);
  let end = w.end;
  if (p.streamDuration != null) end = Math.min(end, p.streamDuration);
  if (p.bpm) start = Math.max(0, end - snapDuration(end - start, p.bpm));
  else if (speech) ({ start, end } = smoothEdges({ start, end, moments: [moment] }, speech, p.streamDuration));
  if (p.parts) ({ start, end } = clampToPart(p, Number(moment.t), start, end));
  // Sky 07/12 : le même passage deux fois dans le montage (un kill et le multi-kill qui le contient). Le moment
  // tombe dans un clip, ou sa fenêtre en recouvre une bonne partie : ce clip s'agrandit au lieu d'un doublon.
  const twin = p.clips.find((c) => !c.teaser && Math.min(c.end, end) - Math.max(c.start, start) >= Math.min(1, (end - start) / 2));
  if (twin) {
    const moments = twin.moments.some((m) => m.type === moment.type && m.t === moment.t) ? twin.moments : [...twin.moments, moment];
    return updateClip(p, twin.id, { start: round(Math.min(twin.start, start)), end: round(Math.max(twin.end, end)), moments });
  }
  const clips = p.clips.slice();
  clips.splice(index == null ? chronoIndex(clips, start) : index, 0, makeClip({ start: round(start), end: round(end), moments: [moment] }));
  return { ...p, clips };
}

/**
 * Aperçu d'un moment sans l'ajouter au montage : un projet d'un seul clip (même découpe que « + Ajouter »),
 * avec la mise en page du clip qui le contient s'il y en a un (`like` : clips du montage ou proposés par Sklip).
 */
function peekProject(p, moment, like = []) {
  const q = addMoment({ ...p, clips: [] }, moment);
  const near = like.find((c) => moment.t >= c.start && moment.t <= c.end);
  if (near) q.clips[0] = { ...q.clips[0], layout: near.layout || q.clips[0].layout, cam: near.cam, focus: near.focus };
  return q;
}

/**
 * Coupe un clip en deux à l'instant `at` (temps du stream) : deux clips qui se suivent, mêmes réglages.
 * Moments, répliques, bulles du chat et sous-titres vont dans la moitié où ils tombent ; la réaction d'un pote
 * reste dans la moitié où elle commence. Rien si la coupe laisse un morceau de moins de MIN_CLIP.
 */
function splitClip(p, id, at) {
  const i = p.clips.findIndex((c) => c.id === id);
  if (i < 0) return p;
  const c = p.clips[i];
  if (!(at - c.start >= MIN_CLIP && c.end - at >= MIN_CLIP)) return p;
  at = round(at);
  const side = (t) => (t < at ? 0 : 1);
  const part = (k) => makeClip({
    ...c, id: undefined,
    start: k ? at : c.start, end: k ? c.end : at,
    moments: c.moments.filter((m) => side(m.t) === k),
    voices: (c.voices || []).filter((v) => side(v.start) === k),
    chat: (c.chat || []).filter((m) => side(m.start != null ? m.start : m.t) === k),
    gameChat: c.gameChat ? c.gameChat.filter((m) => side(m.t) === k) : null,
    subs: c.subs ? c.subs.filter((l) => side(l.start) === k) : null,
    friend: c.friend && side(c.friend.offset) === k ? c.friend : null,
    texts: (c.texts || []).filter((x) => (k ? x.end > at : x.start < at)),     // à cheval : le texte continue
    trans: k ? c.trans : null,                                               // la transition reste à la fin
  });
  const clips = p.clips.slice();
  clips.splice(i, 1, part(0), part(1));
  return { ...p, clips };
}

/**
 * Enlève le passage [a, b] (temps du stream) d'un clip, ex. 10 s où on marche entre deux kills (Sky 28/11).
 * Le clip devient deux morceaux collés l'un à l'autre : les moments restent sur les deux (chaque morceau n'affiche
 * que ce qui tombe dedans). Si le passage touche un bord, le clip est simplement rogné.
 */
function cutPassage(p, id, a, b) {
  const i = p.clips.findIndex((c) => c.id === id);
  if (i < 0) return p;
  const c = p.clips[i];
  if (a > b) [a, b] = [b, a];
  a = Math.max(c.start, a); b = Math.min(c.end, b);
  if (b - a < 0.3) return p;
  const keepA = a - c.start >= MIN_CLIP;
  const keepB = c.end - b >= MIN_CLIP;
  if (!keepA && !keepB) return p;
  if (!keepA) return updateClip(p, id, { start: round(b) });
  if (!keepB) return updateClip(p, id, { end: round(a) });
  const r = splitClip(p, id, b);                          // [début → b] [b → fin]
  const s = splitClip(r, r.clips[i].id, a);              // [début → a] [a → b] [b → fin]
  const clips = s.clips.slice();
  clips.splice(i, 3, { ...s.clips[i], moments: c.moments }, { ...s.clips[i + 2], moments: c.moments, joined: true });
  return { ...p, clips };
}

const DEAD_MIN = 6;        // s : un trou de plus de 6 s entre deux kills est un temps mort
const DEAD_KEEP = [2.5, 3];  // s gardées après un kill et avant le suivant

/** Temps morts d'un clip : passages [début, fin] (temps du stream) entre deux kills éloignés, sans couper une phrase. */
function deadTimes(c, speech = null) {
  const kills = new Set();
  for (const m of c.moments || []) {
    for (const k of (m.meta && m.meta.kills) || []) kills.add(Number(k));
    if (m.type === 'kill') kills.add(Number(m.t));
  }
  const ks = [...kills].filter((k) => k >= c.start && k <= c.end).sort((x, y) => x - y);
  const out = [];
  for (let j = 1; j < ks.length; j++) {
    let a = ks[j - 1] + DEAD_KEEP[0];
    let b = ks[j] - DEAD_KEEP[1];
    const sa = sentenceAt(a, speech); if (sa) a = sa[1] + 0.2;
    const sb = sentenceAt(b, speech); if (sb) b = sb[0] - 0.15;
    if (ks[j] - ks[j - 1] > DEAD_MIN && b - a >= 1) out.push([round(a), round(b)]);
  }
  return out;
}

/** « Enlever les temps morts » : enlève tous les temps morts du clip (du dernier au premier). */
function removeDeadTimes(p, id, speech = null) {
  const c = p.clips.find((x) => x.id === id);
  if (!c) return p;
  let q = p;
  let cur = id;
  for (const [a, b] of deadTimes(c, speech).reverse()) {
    const i = q.clips.findIndex((x) => x.id === cur);
    q = cutPassage(q, cur, a, b);
    cur = q.clips[i].id;                         // le morceau du début, qui contient encore les trous d'avant
  }
  return q;
}

// ---------- Rythme rapide (Sky 07/12 : « un meilleur montage », temps morts coupés) ----------
// Dans chaque clip, les passages où il ne se passe rien (pas de phrase du streamer, de pote sur Discord, ni de
// moment) sont enlevés : coupes sèches, comme un monteur TikTok. On garde le début et la fin du clip.
const IDLE_MIN = 3.5;          // s : un passage calme plus long est coupé
const IDLE_KEEP = 0.6;         // s gardées de chaque côté du passage enlevé
const IDLE_EDGE = 1.5;         // s jamais touchées au début et à la fin du clip

/** Passages calmes d'un clip [début, fin] (temps du stream). Sans paroles connues : rien (on ne sait pas). */
function idleSpans(c, speech = null, others = null) {
  if (!speech || !speech.length || c.teaser) return [];
  const busy = [];
  // Les potes sur Discord (Sky 07/12) : jamais coupés en pleine phrase.
  if (others && others.length) {
    for (let i = FX.speechFrom(others, c.start - 0.4); i < others.length && others[i][0] < c.end + 0.3; i++) {
      busy.push([others[i][0] - 0.3, others[i][1] + 0.4]);
    }
  }
  for (let i = FX.speechFrom(speech, c.start - 0.4); i < speech.length && speech[i][0] < c.end + 0.3; i++) {
    busy.push([speech[i][0] - 0.3, speech[i][1] + 0.4]);
  }
  for (const v of c.voices || []) busy.push([v.start - 0.3, v.end + 0.4]);
  for (const m of c.moments || []) {
    const ks = ((m.meta && m.meta.kills) || []).map(Number).filter(Number.isFinite);
    for (const k of ks.length ? ks : [Number(m.t)]) busy.push([k - 2.5, k + 1.5]);
  }
  busy.sort((x, y) => x[0] - y[0]);
  const out = [];
  let cur = c.start + IDLE_EDGE;
  const stop = c.end - IDLE_EDGE;
  for (const [a, b] of [...busy, [stop, stop]]) {
    const gapEnd = Math.min(a, stop);
    if (gapEnd - cur >= IDLE_MIN) out.push([round(cur + IDLE_KEEP), round(gapEnd - IDLE_KEEP)]);
    cur = Math.max(cur, b);
    if (cur >= stop) break;
  }
  return out;
}

/** Coupe les passages calmes de tous les clips. Le morceau d'après une coupe est marqué `tightCut` : « Les remettre »
 * recolle seulement ces morceaux-là (les retouches faites depuis, le teaser, les coupes à la main restent). */
function tightenProject(p, speech = null, others = null) {
  if (p.youtube) return p;
  let q = p;
  for (const c of p.clips) {
    let cur = c.id;
    for (const [a, b] of idleSpans(c, speech, others).reverse()) {
      const i = q.clips.findIndex((x) => x.id === cur);
      const before = q.clips.length;
      q = cutPassage(q, cur, a, b);
      if (q.clips.length === before + 1) q = { ...q, clips: q.clips.map((x, k) => (k === i + 1 ? { ...x, tightCut: true } : x)) };
      cur = q.clips[i].id;
    }
  }
  const cut = totalDuration(p) - totalDuration(q);
  return cut > 0.5 ? q : p;
}

/** Secondes enlevées par le rythme rapide (trous entre un morceau `tightCut` et celui d'avant). */
function tightSeconds(p) {
  let t = 0;
  p.clips.forEach((c, i) => {
    const prev = p.clips[i - 1];
    if (c.tightCut && prev && !prev.teaser && c.start > prev.end) t += c.start - prev.end;
  });
  return round(t);
}
const isTight = (p) => p.clips.some((c) => c.tightCut && !c.teaser);

/** Remet les temps morts : chaque morceau `tightCut` est recollé au clip d'avant (s'il le suit toujours). */
function untighten(p) {
  if (!isTight(p)) return p;
  const out = [];
  for (const c of p.clips) {
    const prev = out[out.length - 1];
    if (c.tightCut && !c.teaser && prev && !prev.teaser && c.start >= prev.end && c.start - prev.end < 120) {
      const cat = (k) => [...(prev[k] || []), ...(c[k] || [])];
      out[out.length - 1] = {
        ...prev, end: c.end,
        moments: [...prev.moments, ...c.moments.filter((m) => !prev.moments.includes(m))],
        voices: cat('voices'), chat: cat('chat'),
        gameChat: prev.gameChat || c.gameChat ? cat('gameChat') : null,
        subs: prev.subs && c.subs ? cat('subs') : null,         // le passage remis n'a pas de sous-titres : refaits
        friend: prev.friend || c.friend || null,
      };
    } else out.push(c.tightCut ? { ...c, tightCut: undefined } : c);
  }
  return { ...p, clips: out };
}

// ---------- Titre accroche (Sky 07/12 : « attirer l'attention des gens qui regardent sur TikTok ») ----------
// Gros texte les 2,5 premières secondes, tiré du moment le plus fort du montage ; modifiable dans l'éditeur.
const HOOK_DUR = 2.5;
const SUB_STYLES = [['surligne', 'Surligné'], ['mot', 'Un mot à la fois'], ['classique', 'Classique']];
const subStyleOf = (p) => (p.texts && p.texts.subStyle) || 'surligne';

// À score égal, le type le plus fort l'emporte (un ace avant un simple kill).
const HOOK_RANK = { ace: 6, clutch: 5, multikill: 4, ace_mate: 3, clutch_mate: 3, raid: 2, victory: 2, laugh: 1, scream: 1, funny_death: 1 };
const hookPower = (m) => momentPower(m) + 0.01 * (HOOK_RANK[m.type] || 0);

function autoHook(p) {
  let best = null;
  for (const c of p.clips) {
    for (const m of c.moments || []) if (!best || hookPower(m) > hookPower(best)) best = m;
  }
  if (!best) return 'Regarde ça';
  const meta = best.meta || {};
  const ks = (meta.kills || []).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const span = ks.length > 1 ? Math.max(1, Math.round(ks[ks.length - 1] - ks[0])) : null;
  switch (best.type) {
    case 'ace': return span ? `Ace en ${span} secondes` : 'Ace';
    case 'multikill': return span ? `${meta.count || ks.length} kills en ${span} secondes` : `${meta.count || ks.length} kills d'affilée`;
    case 'clutch': return meta.situation ? `Clutch ${meta.situation}` : 'Le clutch';
    case 'ace_mate': case 'clutch_mate': return mateText(best);
    case 'kill': return (meta.knives || []).length ? 'Au couteau' : 'Regarde ça';
    case 'laugh': case 'scream': case 'funny_death': return 'Attends la fin';
    case 'raid': return 'Le raid';
    case 'victory': return 'La victoire';
    default: return 'Regarde ça';
  }
}

/** 2 ou 3 titres accroche au choix (Sky 07/12) : celui tiré du moment, ta phrase du moment (sous-titres), un classique. */
function hookIdeas(p) {
  const ideas = [autoHook(p)];
  let best = null, bc = null;
  for (const c of p.clips) {
    if (c.teaser) continue;
    for (const m of c.moments || []) if (!best || hookPower(m) > hookPower(best)) { best = m; bc = c; }
  }
  if (best && bc && bc.subs) {
    const lines = bc.subs.filter((l) => !l.off && l.words && l.words.length >= 2 && l.words.length <= 7);
    const near = lines.sort((a, b) => Math.abs(a.start - best.t) - Math.abs(b.start - best.t))[0];
    if (near && Math.abs(near.start - best.t) < 8) {
      const said = near.words.map((w) => w.text).join(' ').replace(/[\s.,;:]+$/, '');
      if (said.length <= 38) ideas.push(`« ${said} »`);
    }
  }
  ideas.push(best && ['laugh', 'scream', 'funny_death'].includes(best.type) ? "Regarde jusqu'à la fin" : 'Attends la fin');
  ideas.push('Regarde ça');
  return [...new Set(ideas.map((x) => String(x).trim()).filter(Boolean))].slice(0, 3);
}

/** Texte du titre accroche, ou null (coupé, ou vidéo YouTube). */
function hookOf(p) {
  if (p.youtube || !p.clips.length) return null;
  const h = p.hook || {};
  if (h.on === false) return null;
  // Emojis enlevés comme à l'export (absents de la police de la vidéo).
  const text = Array.from(h.text != null ? String(h.text) : autoHook(p))
    .filter((ch) => { const n = ch.codePointAt(0); return n < 0x2190 || (n >= 0x2e80 && n < 0xe000); }).join('');
  const clean = text.split(/\s+/).filter(Boolean).join(' ');
  return clean || null;
}

/** Titre accroche réparti sur les premiers clips (le teaser est fait de coupes d'une seconde) : temps de chaque clip. */
function hookForClips(p) {
  const text = hookOf(p);
  let t = 0;
  return p.clips.map((c, i) => {
    const sp = ADV.speedOf(c);
    const d = c.end - c.start;
    const a = t;
    t += d / sp;
    if (!text || a >= HOOK_DUR) return null;
    return { text, start: 0, end: round(Math.min(d, (HOOK_DUR - a) * sp)), first: i === 0 };
  });
}

/** Le titre accroche est-il à l'écran (clip n° `idx`, `local` s dans le clip) ? Bulles du chat et répliques des
 * mates attendent qu'il soit fini : ils se mettent au même endroit (jonction webcam / jeu). */
function hookCovers(p, idx, local) {
  if (!hookOf(p)) return false;
  const off = clipOffsets(p)[idx];
  return off != null && off + local / ADV.speedOf(p.clips[idx]) < HOOK_DUR;
}

/** Images posées sur un clip (bulles, répliques) décalées après la fin du titre accroche. */
function afterHook(list, hook) {
  if (!list || !list.length || !hook) return list;
  // Textes libres : le streamer a choisi leur place et leur moment, on n'y touche pas.
  return list.map((s) => (!s.free && s.start < hook.end ? { ...s, start: hook.end } : s)).filter((s) => s.free || s.end - s.start >= 0.3);
}

// ---------- Bruitages (Sky 07/12) ----------
// « impact » sur le dernier kill d'un ace, d'un multi-kill (3 et plus) ou d'un clutch.
// Plus de « whoosh » entre deux clips (Sky 07/12, v0.1.26 : agressif et beaucoup trop fort).
// Sky 13/12 : « enlève aussi les sons des tremblements » → le « boum » n'est plus mis tout seul (case à cocher).
const SFX_GAIN = { whoosh: 0.55, impact: 0.4 };   // comme engine/sklip_engine/sfx.py (GAIN)
const SFX_LEVELS = [['leger', 'Léger', 0.6], ['normal', 'Normal', 1], ['fort', 'Fort', 1.5]];
const sfxLevel = (p) => (SFX_LEVELS.find(([id]) => id === p.sfxLevel) || SFX_LEVELS[1])[2];
const WHOOSH_PEAK = 0.18;    // s : le souffle est au plus fort à 0,18 s → la 1re partie finit le clip d'avant

function sfxForClips(p) {
  if (p.youtube || p.sfx !== true) return p.clips.map(() => []);
  const all = p.clips.map(() => []);
  p.clips.forEach((c, i) => {
    const out = all[i];
    if (c.teaser) return;      // teaser : déjà chargé (coupes d'une seconde), pas de « boum » en plus
    let hit = null;
    for (const m of c.moments || []) {
      const big = m.type === 'ace' || m.type === 'clutch' || (m.type === 'multikill' && ((m.meta && m.meta.count) || 0) >= 3);
      if (!big) continue;
      const ks = ((m.meta && m.meta.kills) || []).map(Number).filter(Number.isFinite);
      const k = ks.length ? Math.max(...ks) : Number(m.t);
      if (k >= c.start && k < c.end - 0.05) hit = Math.max(hit ?? -Infinity, k);
    }
    if (hit != null) out.push({ kind: 'impact', t: round(Math.max(0, hit - c.start - 0.03)) });
  });
  const lvl = sfxLevel(p);
  return lvl === 1 ? all : all.map((list) => list.map((x) => ({ ...x, volume: lvl })));
}

/** Instants (temps du clip) où une réplique de mate est à l'écran : pas de sous-titres en même temps (Sky 07/12). */
function muteSubs(c) {
  const out = [];
  for (const v of c.voices || []) {
    if (!v.on || !v.agent || !String(v.text || '').trim()) continue;
    const s = voiceShown(c, v);
    if (s.end > s.start) out.push([round(s.start - c.start), round(s.end - c.start)]);
  }
  return out;
}

// ---------- Teaser ----------
// Sky (26/11) : le meilleur moment au tout début, comme un teaser (« un multi-kill mais juste les 3 kills avec
// coupure rapide »), puis le clip entier reste à sa place dans le montage.
const TEASER_MAX = 3.0;          // s en tout
const TEASER_KILL = [0.7, 0.3];  // autour de chaque kill : le tir et l'élimination (1 s)
const TEASER_ONE = [2.0, 1.0];   // un seul instant (rire, ace, clutch…) : 3 s

const momentPower = (m) => (Number(m.score) || 0) + 10 * Math.max(0, ((m.meta && m.meta.count) || 1) - 1);

/** Les instants du teaser pour un montage : [{ start, end, from }] (temps du stream), ou [] s'il n'y a rien de fort. */
function teaserCuts(p) {
  let best = null;
  let from = null;
  for (const c of p.clips) {
    if (c.teaser) continue;
    for (const m of c.moments || []) {
      const inside = m.t >= c.start && m.t <= c.end;     // clip coupé en morceaux : le moment est sur chacun
      const better = !best || momentPower(m) > momentPower(best)
        || (momentPower(m) === momentPower(best) && inside && !(best.t >= from.start && best.t <= from.end));
      if (better) { best = m; from = c; }
    }
  }
  if (!best) return [];
  const kills = ((best.meta && best.meta.kills) || []).map(Number).filter((t) => t >= from.start && t <= from.end);
  let cuts;
  if (kills.length >= 2) {
    const each = Math.min(TEASER_KILL[0] + TEASER_KILL[1], TEASER_MAX / Math.min(kills.length, 3));
    const keep = kills.slice(-3);                                  // les 3 derniers : la fin de l'action
    cuts = keep.map((k) => ({ start: k - each * 0.7, end: k + each * 0.3 }));
    for (let i = 1; i < cuts.length; i++) cuts[i].start = Math.max(cuts[i].start, cuts[i - 1].end);   // pas de doublon
    cuts = cuts.filter((x) => x.end - x.start >= 0.4);
  } else {
    cuts = [{ start: best.t - TEASER_ONE[0], end: best.t + TEASER_ONE[1] }];
  }
  return cuts.map((x) => ({ start: round(Math.max(from.start, x.start)), end: round(Math.min(from.end, x.end)), from }))
    .filter((x) => x.end - x.start >= 0.4);
}

const hasTeaser = (p) => p.clips.some((c) => c.teaser);

/** Ajoute (ou enlève avec `on = false`) le teaser au début du montage. */
function setTeaser(p, on = true) {
  const rest = p.clips.filter((c) => !c.teaser);
  if (!on) return { ...p, clips: rest, teaserOff: true };
  const cuts = teaserCuts({ ...p, clips: rest });
  if (!cuts.length) return { ...p, clips: rest };
  const parts = cuts.map((x) => makeClip({
    start: x.start, end: x.end, layout: x.from.layout, cam: x.from.cam, scene: x.from.scene, focus: x.from.focus,
    volumes: x.from.volumes, teaser: true, subs: [], gameChat: [], chat: [], voices: [],
  }));
  return { ...p, clips: [...parts, ...rest], teaserOff: false };
}

function removeClip(p, id) {
  return { ...p, clips: p.clips.filter((c) => c.id !== id) };
}

// ---------- Répliques des mates sur toute la vidéo (Sky 06/12 : « l'option en haut comme teaser pour que les
// agents et sous-titres apparaissent quand des mates parlent ») ----------
const usableVoice = (v) => !!(v.agent && String(v.text || '').trim());
/** { total, on } : répliques des coéquipiers trouvées dans le montage (hors teaser), et combien sont affichées. */
function voicesCount(p) {
  const all = p.clips.filter((c) => !c.teaser).flatMap((c) => (c.voices || []).filter(usableVoice));
  return { total: all.length, on: all.filter((v) => v.on).length };
}
/** Affiche (on) ou cache toutes les répliques des coéquipiers (portrait de l'agent + sa phrase). */
function setAllVoices(p, on) {
  return { ...p, voicesAll: on,
    clips: p.clips.map((c) => (c.teaser || !(c.voices || []).length ? c
      : { ...c, voices: c.voices.map((v) => (usableVoice(v) ? { ...v, on } : v)) })) };
}

// ---------- Cases à cocher des moments (Sky 02/12 : « décocher ou cocher les clips pour qu'ils apparaissent
// dans la timeline ») ----------
/** Le clip du montage (hors teaser) qui contient ce moment. */
const clipOfMoment = (p, m) => p.clips.find((c) => !c.teaser && m.t >= c.start && m.t <= c.end) || null;

/**
 * Coche (on) ou décoche un moment. Décoché : son clip sort de la timeline mais est mis de côté (p.parked) avec sa
 * place et tous ses réglages ; recoché, il revient tel quel. Sinon (jamais dans le montage) : nouveau clip à la fin.
 */
function toggleMoment(p, m, on, speech = null) {
  const parked = p.parked || [];
  if (!on) {
    const c = clipOfMoment(p, m);
    if (!c) return p;
    return { ...removeClip(p, c.id), parked: [...parked.filter((x) => x.clip.id !== c.id), { clip: c, index: p.clips.indexOf(c) }] };
  }
  if (clipOfMoment(p, m)) return p;
  const back = parked.find((x) => m.t >= x.clip.start && m.t <= x.clip.end);
  if (!back) return addMoment(p, m, null, speech);
  const clips = p.clips.slice();
  clips.splice(Math.min(back.index, clips.length), 0, back.clip);
  return { ...p, clips, parked: parked.filter((x) => x !== back) };
}

// ---------- Moments retirés de la liste (le streamer n'en veut pas) ----------
const momentKey = (m) => `${m.type}@${Math.round(m.t * 10) / 10}`;
const isMomentHidden = (p, m) => (p.hiddenMoments || []).includes(momentKey(m));

/** Retire un moment de la liste « Moments détectés » (ou le remet avec `hidden = false`). Gardé dans le projet. */
function hideMoment(p, m, hidden = true) {
  const k = momentKey(m);
  const list = (p.hiddenMoments || []).filter((x) => x !== k);
  return { ...p, hiddenMoments: hidden ? [...list, k] : list };
}

/** Un moment est « utilisé » s'il tombe dans un des clips du montage. */
function isMomentUsed(p, moment) {
  return p.clips.some((c) => moment.t >= c.start && moment.t <= c.end);
}

function setGlobalVolume(p, track, value) {
  return { ...p, volumes: { ...p.volumes, [track]: value } };
}

function setClipVolume(p, id, track, value) {
  const c = p.clips.find((x) => x.id === id);
  if (!c) return p;
  const volumes = { ...c.volumes };
  if (value === null) delete volumes[track]; else volumes[track] = value;
  return updateClip(p, id, { volumes });
}

/** Volume réellement appliqué à un clip (réglage du clip, sinon réglage global). */
function effectiveVolume(p, clip, track) {
  return clip.volumes[track] ?? p.volumes[track] ?? DEFAULT_VOLUMES[track];
}

/** Le clip garde-t-il la musique qui passait pendant le live ? */
function hasLiveMusic(p, clip) {
  return effectiveVolume(p, clip, 'music') > 0;
}

/**
 * Garder (ou non) la musique du live sur ce clip, par ex. quand le streamer chante dessus.
 * Activé : volume musique du clip à 100 %. Désactivé : on revient au réglage global (coupé par défaut).
 */
function setLiveMusic(p, id, on) {
  const c = p.clips.find((x) => x.id === id);
  if (!c) return p;
  const volumes = { ...c.volumes };
  if (on) volumes.music = 1;
  else if ((p.volumes.music ?? DEFAULT_VOLUMES.music) > 0) volumes.music = 0;
  else delete volumes.music;
  return updateClip(p, id, { volumes });
}

/**
 * Texte proposé pour poster la vidéo (titre, description, hashtags). Gardé à côté du montage dans un .json,
 * pour qu'une future publication automatique (TikTok, YouTube Shorts) n'ait plus qu'à l'envoyer.
 */
function suggestPost(p, { streamTitle = '', theme = 'kills', channel = '' } = {}) {
  const all = p.clips.flatMap((c) => c.moments || []);
  const has = (t) => all.find((m) => m.type === t);
  const best = all.reduce((a, m) => (!a || (m.meta?.count || 1) > (a.meta?.count || 1) ? m : a), null);
  let title;
  const rr = has('rr') && has('rr').meta?.rr;
  if (theme === 'youtube') {
    const min = Math.max(1, Math.round(exportDuration(p) / 60));
    title = `Mon live en ${min} minutes${has('ace') ? ' (avec un ACE)' : ''} 🔥`;
  }
  else if (theme === 'youtube_partie') {
    const v = has('victory');
    title = has('ace') ? 'La partie où je mets un ACE 🔥'
      : v ? `La partie la plus folle de mon live${v.meta?.score ? ` (${v.meta.score})` : ''} 🔥` : 'La partie la plus folle de mon live 🔥';
  }
  else if (theme === 'tous') title = has('ace') ? 'Tous les moments du live (avec un ACE) 🔥' : 'Tous les moments du live 🔥';
  else if (theme === 'bestof') title = has('ace') ? 'Le best-of du live (avec un ACE) 🔥' : 'Le best-of du live 🔥';
  else if (all.some((m) => m.meta?.knives?.length)) title = 'Kill au couteau 🔪';
  else if (has('ace')) title = 'ACE 🔥';
  else if (has('clutch')) title = `Clutch ${has('clutch').meta?.vs ? `1v${has('clutch').meta.vs}` : ''} 🧠`.replace('  ', ' ');
  else if (best && best.type === 'multikill') title = `${best.meta.count}K 😤`;
  else if (has('victory')) title = `VICTOIRE${has('victory').meta?.score ? ` ${has('victory').meta.score}` : ''} 🏆${rr > 0 ? ` (+${rr} RR)` : ''}`;
  else if (rr < 0) title = `${rr} RR… 💀`;
  else if (has('clutch_mate') || has('ace_mate')) {
    const mm = has('ace_mate') || has('clutch_mate');
    const who = mm.meta?.player ? ` de ${mm.meta.player}` : ' de mon mate';
    title = `${mm.type === 'ace_mate' ? 'L’ACE' : 'Le clutch'}${who} 😱`;
  }
  else if (has('team_ace')) title = 'ACE D’ÉQUIPE 🤝';
  else if (theme === 'drole') title = 'Le moment où tout part en vrille 😂';
  else if (theme === 'communaute') title = 'Merci la commu ❤️';
  else if (theme === 'discussion') title = 'En direct avec le chat 🎙️';
  else title = 'Les meilleurs kills du stream 🎯';
  const tags = ['#valorant', '#valorantclips', '#twitch', '#gaming'];
  if (p.fmt === '9x16') tags.push('#shorts', '#fyp');
  if (theme === 'youtube') tags.push('#bestof', '#twitchfr');
  if (theme === 'youtube_partie') tags.push('#ranked', '#twitchfr');
  if (all.some((m) => m.meta?.knives?.length)) tags.push('#knife');
  if (theme === 'drole') tags.push('#funny');
  if (has('rr') || has('victory')) tags.push('#ranked');
  if (theme === 'discussion') tags.push('#justchatting');
  const desc = [streamTitle && `Extrait du live « ${streamTitle} »`, channel && `En live sur twitch.tv/${channel}`]
    .filter(Boolean).join(' — ');
  return { title: title.trim(), description: desc, hashtags: tags, format: p.fmt, duration: Math.round(totalDuration(p) * 10) / 10 };
}

// ---------- Sous-titres modifiables ----------
// Les temps sont ceux du stream : rogner ou déplacer un clip ne décale pas ce qui a été écrit.

const LINE_MAX_WORDS = 6;
const LINE_MAX_GAP = 0.8;

/** Mots reconnus → lignes faciles à corriger (coupées sur un blanc, une ponctuation ou 6 mots). */
function linesFromWords(words) {
  const lines = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    const prev = last && last.words[last.words.length - 1];
    if (last && last.words.length < LINE_MAX_WORDS && w.start - prev.end <= LINE_MAX_GAP && !/[.!?…]$/.test(prev.text)) {
      last.words.push(w);
      last.end = w.end;
    } else {
      lines.push({ start: w.start, end: w.end, words: [w] });
    }
  }
  return lines;
}

const lineText = (line) => line.words.map((w) => w.text).join(' ');

/** Ajoute les sous-titres générés (mots en temps du stream) au clip. */
function setClipWords(p, id, words) {
  return updateClip(p, id, { subs: linesFromWords(words) });
}

/**
 * Corrige le texte d'une ligne. Même nombre de mots : on garde le timing de chaque mot (correction d'une faute).
 * Sinon (blague, phrase réécrite) : les nouveaux mots se partagent la durée de la ligne. Texte vide : ligne supprimée.
 */
function setLineText(p, id, index, text) {
  const c = p.clips.find((x) => x.id === id);
  if (!c || !c.subs || !c.subs[index]) return p;
  const line = c.subs[index];
  const parts = text.trim().split(/\s+/).filter(Boolean);
  const subs = c.subs.slice();
  if (!parts.length) {
    subs.splice(index, 1);
  } else if (parts.length === line.words.length) {
    subs[index] = { ...line, words: line.words.map((w, i) => ({ ...w, text: parts[i] })) };
  } else {
    const step = Math.max(0.05, (line.end - line.start) / parts.length);
    subs[index] = { ...line, words: parts.map((t, i) => ({ start: round(line.start + i * step), end: round(line.start + (i + 1) * step), text: t })) };
  }
  return updateClip(p, id, { subs });
}

/** Affiche ou cache une ligne de sous-titre (`index`), ou toutes les lignes du clip (`index` = null). Le texte est gardé. */
function setLineOn(p, id, index, on) {
  const c = p.clips.find((x) => x.id === id);
  if (!c || !c.subs) return p;
  const subs = c.subs.map((l, i) => (index == null || i === index ? { ...l, off: !on } : l));
  return updateClip(p, id, { subs });
}

/** Ajoute une ligne à l'instant `t` (temps du stream), par ex. pour une blague. */
function addLine(p, id, t, text = 'Texte', duration = 1.5) {
  const c = p.clips.find((x) => x.id === id);
  if (!c) return p;
  const start = round(Math.max(c.start, Math.min(t, c.end - 0.3)));
  const end = round(Math.min(c.end, start + duration));
  const subs = [...(c.subs || []), { start, end, words: [{ start, end, text }] }].sort((a, b) => a.start - b.start);
  return updateClip(p, id, { subs });
}

/** Mots du clip pour le rendu (temps relatifs au clip), ou undefined si jamais générés (le moteur s'en charge). */
function clipWordsForRender(c) {
  if (!c.subs) return undefined;
  return c.subs.filter((l) => !l.off).flatMap((l) => l.words)
    .filter((w) => w.end > c.start && w.start < c.end)
    .map((w) => ({ start: round(Math.max(0, w.start - c.start)), end: round(Math.min(c.end, w.end) - c.start), text: w.text }));
}

/** Rang du mot prononcé à l'instant t parmi tous les mots du clip (comme le moteur : alternance blanc / jaune). */
function wordRank(c, t) {
  if (!c || !c.subs) return -1;
  let k = -1;
  for (const l of c.subs) {
    if (l.off) continue;
    for (const w of l.words || []) {
      if (w.end <= c.start || w.start >= c.end || !/[\p{L}\p{N}]/u.test(w.text || '')) continue;
      if (w.start <= t) k += 1;
    }
  }
  return k;
}

/** Ligne affichée dans l'aperçu à l'instant `t` (temps du stream), avec l'index du mot prononcé. */
function subtitleAt(c, t) {
  if (!c || !c.subs) return null;
  const line = c.subs.find((l) => !l.off && t >= l.start && t <= l.end + 0.15);
  if (!line) return null;
  let k = line.words.findIndex((w) => t >= w.start && t < w.end);
  if (k < 0) k = line.words.filter((w) => w.start <= t).length - 1;
  return { words: line.words.map((w) => w.text), current: k };
}

// ---------- Messages du chat sur la vidéo ----------
const CHAT_LOOKBACK = 180;      // messages proposés : jusqu'à 3 min avant le clip (le streamer lit avec du retard)

const sameMsg = (a, b) => a.t === b.t && a.user === b.user && a.text === b.text;

/** Messages du chat autour d'un clip, du plus récent au plus ancien. */
function chatNear(chat, c, lookback = CHAT_LOOKBACK) {
  // Les streams déjà analysés peuvent encore contenir des messages de bots : on les écarte ici aussi.
  return (chat || []).filter((m) => m.t >= c.start - lookback && m.t <= c.end && isViewerMessage(m))
    .map((m) => ({ ...m, text: cleanChatText(m.text) })).sort((a, b) => b.t - a.t);
}

// Chat du jeu (Valorant) : couleur du pseudo comme dans le jeu, bleu allié / rouge ennemi.
const GAME_CHAT_COLORS = { ally: '#5ECBEF', enemy: '#FF4655' };
const GAME_CHAT_LOOKBACK = 10;
const GAME_CHAT_SHOW = 3;        // s : durée d'affichage d'un message du chat du jeu

/** Messages du chat du jeu d'un clip, au format des messages Twitch (pour la même liste et la même bulle). */
/** Chat du jeu lu pendant l'analyse ({ spans, messages }) pour ce clip, ou null s'il n'a pas été lu là. */
function gameChatFromSession(gc, c, lookback = GAME_CHAT_LOOKBACK) {
  if (!gc || !gc.spans) return null;
  const a = c.start - lookback;
  if (!gc.spans.some(([x, y]) => x <= a + 0.5 && y >= c.end - 0.5)) return null;
  return (gc.messages || []).filter((m) => m.t >= a && m.t <= c.end);
}

function gameChatNear(c, lookback = GAME_CHAT_LOOKBACK) {
  return (c.gameChat || []).filter((m) => m.t >= c.start - lookback && m.t <= c.end)
    .map((m) => ({ ...m, color: GAME_CHAT_COLORS[m.team] || null, badges: [], game: true })).sort((a, b) => b.t - a.t);
}

/** Temps de lecture d'un message (s) : de 2,5 à 7 s selon sa longueur. */
function chatReadTime(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean).length;
  return Math.min(7, Math.max(2.5, 1.2 + 0.32 * words));
}

const isChatShown = (c, m) => (c.chat || []).some((b) => sameMsg(b, m));

/** Ajoute ou enlève la bulle d'un message dans un clip. Ajoutée à la main : quand le message arrive (ou au début du clip). */
function toggleChat(p, id, m) {
  const c = p.clips.find((x) => x.id === id);
  if (!c) return p;
  if (isChatShown(c, m)) return updateClip(p, id, { chat: c.chat.filter((b) => !sameMsg(b, m)) });
  const dur = m.game ? GAME_CHAT_SHOW : chatReadTime(m.text);       // chat du jeu : 3 s (Sky)
  let start = Math.max(m.t, c.start) + 0.2;
  if (start > c.end - 1.5) start = c.start + 0.3;
  for (const o of [...(c.chat || [])].sort((x, y) => x.start - y.start)) {   // pas deux bulles en même temps
    if (start < o.end && start + dur > o.start && o.end + 0.1 < c.end - 1) start = o.end + 0.1;
  }
  const end = Math.min(c.end, start + dur);
  const b = { t: m.t, user: m.user, text: m.text, color: m.color || null, badges: m.badges || [],
    start: round(start), end: round(end), auto: false };
  return updateClip(p, id, { chat: [...(c.chat || []), b].sort((x, y) => x.start - y.start) });
}

/**
 * Montage refait (menu « Durée », réanalyse) : reprend ce que le streamer avait choisi dans l'ancien montage
 * (Sky 26/11 : « je n'ai plus le message pd ») : bulles du chat cochées, répliques affichées, sous-titres, textes,
 * volumes, format, teaser enlevé. Une bulle ou une réplique n'est reprise que si son instant tombe dans un nouveau clip.
 */
function carryChoices(p, previous) {
  if (!previous || !previous.clips) return p;
  const olds = previous.clips.filter((c) => !c.teaser);
  const bubbles = olds.flatMap((c) => c.chat || []);
  const voicesOn = olds.flatMap((c) => (c.voices || []).filter((v) => v.on));
  const clips = p.clips.map((c) => {
    if (c.teaser) return c;
    const inside = (t) => t >= c.start && t < c.end;
    let chat = [...(c.chat || [])];
    for (const b of bubbles) {
      if (!inside(b.start) || chat.some((x) => sameMsg(x, b))) continue;
      chat.push({ ...b, end: Math.min(b.end, c.end) });
    }
    let voices = [...(c.voices || [])];
    for (const v of voicesOn) {
      if (!inside(v.start)) continue;
      const k = voices.findIndex((x) => Math.abs(x.start - v.start) < 0.5 && x.text === v.text);
      if (k >= 0) voices[k] = { ...voices[k], ...v };
      else voices.push({ ...v, end: Math.min(v.end ?? c.end, c.end) });
    }
    chat = chat.sort((x, y) => x.start - y.start);
    voices = voices.sort((x, y) => x.start - y.start);
    return { ...c, chat, voices, ...ADV.carryAdvanced(c, olds) };
  });
  const out = { ...p, clips };
  if (previous.texts) out.texts = { ...p.texts, ...previous.texts };
  if (previous.volumes) out.volumes = { ...p.volumes, ...previous.volumes };
  if (previous.fmt) out.fmt = previous.fmt;
  // « 🗣 Mates » coché ou décoché la dernière fois : pareil pour ce montage.
  const res = previous.voicesAll != null ? setAllVoices(out, previous.voicesAll) : out;
  if ((previous.teaserOff || res.youtube) && hasTeaser(res)) return setTeaser(res, false);
  return res;
}

/** Déplace la bulle pour qu'elle commence à `t` (temps du stream), même durée, sans sortir du clip. */
function moveChat(p, id, m, t) {
  const c = p.clips.find((x) => x.id === id);
  if (!c) return p;
  return updateClip(p, id, { chat: c.chat.map((b) => {
    if (!sameMsg(b, m)) return b;
    const d = b.end - b.start;
    const s = Math.min(Math.max(c.start, t), Math.max(c.start, c.end - d));
    return { ...b, start: round(s), end: round(Math.min(c.end, s + d)) };
  }) });
}

/** Bulles visibles à l'instant `t` du stream. */
const chatAt = (c, t) => (c.chat || []).filter((b) => t >= b.start && t < b.end);

/**
 * Où poser la bulle dans l'image finale (px) : à cheval entre la webcam et le jeu en 9:16 (comme sur TikTok),
 * en haut du jeu sans webcam, en bas à gauche en 16:9. `h` : hauteur de la bulle.
 */
function chatPlacement(fmt, layout, h) {
  if (fmt === '16x9') return { x: 60, y: Math.round(1080 * 0.58 - h / 2), w: 760 };
  const w = 920, x = 80;
  if (layout === 'cam_top') return { x, y: Math.max(20, Math.round(640 - h * 0.6)), w };
  if (layout === 'cam_bottom') return { x, y: Math.round(1280 - h * 0.4), w };
  return { x, y: 260, w };
}
const chatWidth = (fmt) => (fmt === '16x9' ? 760 : 920);

// ---------- Répliques des coéquipiers (vocal du jeu) : l'agent en grand + sa phrase façon BD ----------
const VOICE_MIN = 2.5;           // une réplique reste au moins 2,5 s à l'écran…
const VOICE_AFTER = 0.8;         // … et un peu après la fin de la phrase

/** Moment où la réplique est affichée (temps du stream), sans sortir du clip. */
function voiceShown(c, v) {
  // Time code réglé à la main (Sky 30/11) : affichée exactement de « start » à « end ».
  if (v.manual) return { start: round(Math.max(c.start, v.start)), end: round(Math.min(c.end, Math.max(v.end, v.start + 0.3))) };
  const a = Math.max(c.start, v.start - 0.2);
  return { start: round(a), end: round(Math.min(c.end, Math.max(v.end + VOICE_AFTER, a + VOICE_MIN))) };
}

function setVoice(p, id, i, patch) {
  const c = p.clips.find((x) => x.id === id);
  if (!c || !c.voices[i]) return p;
  return updateClip(p, id, { voices: c.voices.map((v, k) => (k === i ? { ...v, ...patch } : v)) });
}

/**
 * Time code d'une réplique (Sky 30/11 : « mettre un time code pour que ce soit plus précis ») : `from` / `to` en
 * secondes depuis le début du clip, l'un ou l'autre. La réplique s'affiche alors exactement sur ce passage.
 */
function setVoiceTimes(p, id, i, { from, to } = {}) {
  const c = p.clips.find((x) => x.id === id);
  if (!c || !c.voices[i]) return p;
  const cur = voiceShown(c, c.voices[i]);
  const len = c.end - c.start;
  let a = from === undefined ? cur.start - c.start : Math.min(Math.max(0, from), Math.max(0, len - 0.3));
  let b = to === undefined ? cur.end - c.start : Math.min(Math.max(0, to), len);
  if (b < a + 0.3) {
    if (to === undefined) b = Math.min(len, a + Math.max(0.3, cur.end - cur.start));   // début déplacé : même durée
    else a = Math.max(0, b - 0.3);
  }
  if (b < a + 0.3) b = Math.min(len, a + 0.3);
  return setVoice(p, id, i, { start: round(c.start + a), end: round(c.start + b), manual: true });
}

/** « 3 », « 3.4 », « 3,4 », « 1:05 », « 1:05.2 » → secondes (null si illisible). */
function parseClock(text) {
  const m = /^\s*(?:(\d+):)?(\d+(?:[.,]\d*)?)\s*s?\s*$/.exec(String(text || ''));
  if (!m) return null;
  const sec = Number(m[2].replace(',', '.'));
  if (m[1] !== undefined && sec >= 60) return null;
  return (m[1] ? Number(m[1]) * 60 : 0) + sec;
}

/** Secondes → « 0:03.4 » (au dixième, pour les time codes des répliques). */
function fmtClock(s) {
  const t = Math.round(Math.max(0, s) * 10) / 10;
  const m = Math.floor(t / 60);
  const sec = (t - m * 60).toFixed(1).padStart(4, '0');
  return `${m}:${sec}`;
}

/** Réplique ajoutée à la main à l'instant `t` (agent choisi, texte à écrire). */
function addVoice(p, id, t, agent) {
  const c = p.clips.find((x) => x.id === id);
  if (!c) return p;
  const start = round(Math.min(Math.max(c.start, t), Math.max(c.start, c.end - 1)));
  const v = { agent: agent ? agent.uuid : null, name: agent ? agent.name : '?', start, end: round(Math.min(c.end, start + 2)),
    text: '', on: true, auto: false };
  return updateClip(p, id, { voices: [...c.voices, v].sort((a, b) => a.start - b.start) });
}

/** Partie d'un clip (n°) : « game:3 » ou meta.game de ses moments ; null hors partie. */
function clipGame(c) {
  const m = /^game:(\d+)$/.exec((c && c.part) || '');
  if (m) return Number(m[1]);
  const g = ((c && c.moments) || []).map((x) => x.meta && x.meta.game).find((x) => Number.isInteger(x));
  return g === undefined ? null : g;
}

const SELF = /^(moi|me|you|toi)$/i;

/** Coéquipiers de la partie du clip (session.roster, lu dans le fil des kills) : [{ name, agent, agentName }],
 *  sans le streamer lui-même (« Moi » ou son pseudo). */
/** Pseudo comparable : sans #tag, sans accents ni majuscules (« Noëllindra#EUW » = « noellindra »). */
function normName(s) {
  return String(s || '').split('#')[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Le pote de « Mes potes » (Réglages) qui joue sous ce pseudo, ou null. */
function poteOf(potes, name) {
  const n = normName(name);
  return n ? (potes || []).find((p) => normName(p.valorant) === n) || null : null;
}

/** Coéquipiers de la partie du clip ; `discord` : son pseudo Discord s'il est dans « Mes potes ». */
function teamOf(roster, c, player, potes = []) {
  const g = clipGame(c);
  const entry = (roster || []).find((r) => r.game === g);
  if (!entry) return [];
  const me = (player || '').toLowerCase();
  return entry.players.filter((p) => !SELF.test(p.name) && p.name.toLowerCase() !== me)
    .map((p) => {
      const pote = poteOf(potes, p.name);
      return { name: p.name, agent: p.agent, agentName: p.agent_name, ...(pote && pote.discord ? { discord: pote.discord } : {}),
        ...(pote && pote.id ? { discordId: pote.id } : {}) };
    });
}

/** Pseudo de celui qui parle : choisi à la main (v.who), sinon le joueur de cet agent dans la partie. */
function whoSays(team, v) {
  if (v.who) return v.who;
  const p = (team || []).find((x) => x.agent === v.agent);
  return p ? p.name : null;
}

/** Texte d'un clutch / ace de mate sur la vidéo : « CLUTCH DE BOM » (comme le moteur, youtube.mate_text). */
function mateText(m) {
  const name = ((m.meta && m.meta.player) || '').trim();
  const word = m.type === 'clutch_mate' ? 'CLUTCH' : 'ACE';
  return name ? `${word} DE ${name.toUpperCase()}` : `${word} DU MATE`;
}

/** Coéquipiers triés : d'abord les potes souvent choisis pour Discord (`counts` : { pseudo: nombre }). */
function rankTeam(team, counts = {}) {
  // Les potes de « Mes potes » d'abord, puis ceux souvent choisis.
  const score = (p) => (p.discord ? 1e6 : 0) + (counts[p.name] || 0);
  return [...(team || [])].sort((a, b) => score(b) - score(a));
}

/**
 * Le coéquipier qui dit une phrase Discord, d'après le bot Discord Sklip (`speaker` : pseudo sur le serveur,
 * `speaker_user` : nom d'utilisateur) : relié par « Mes potes » (team[].discord), sinon même pseudo qu'en jeu.
 */
function speakerMate(team, v) {
  if (!v || v.src !== 'discord' || !(v.speaker || v.speaker_user)) return null;
  const names = [v.speaker, v.speaker_user].map(normName).filter(Boolean);
  const list = team || [];
  return (v.speaker_id && list.find((p) => p.discordId === v.speaker_id))
    || list.find((p) => p.discord && names.includes(normName(p.discord)))
    || list.find((p) => names.includes(normName(p.name))) || null;
}

/** Le pote de « Mes potes » qui a dit cette phrase Discord (par son ID, sinon son pseudo Discord), même s'il ne joue pas. */
function poteOfSpeaker(potes, v) {
  if (!v || !(v.speaker || v.speaker_id || v.speaker_user)) return null;
  const names = [v.speaker, v.speaker_user].map(normName).filter(Boolean);
  const list = potes || [];
  return (v.speaker_id && list.find((p) => p.id === v.speaker_id)) || list.find((p) => names.includes(normName(p.discord))) || null;
}

/**
 * Phrases Discord dont le bot connaît l'auteur : l'agent qu'il joue dans la partie est mis tout seul et la phrase
 * est cochée. Jamais sur une phrase où le streamer a déjà choisi quelqu'un. Renvoie le même projet si rien ne change.
 */
function applySpeakers(p, roster, player, potes) {
  let changed = false;
  const clips = p.clips.map((c) => {
    if (!(c.voices || []).some((v) => v.src === 'discord' && !v.agent && (v.speaker || v.speaker_user))) return c;
    const team = teamOf(roster, c, player, potes);
    let touched = false;
    const voices = c.voices.map((v) => {
      if (v.src !== 'discord' || v.agent) return v;
      const m = speakerMate(team, v);
      if (!m) return v;
      touched = true;
      // Sûr de qui parle : la phrase s'affiche d'office (Sky 06/12), sauf si « Mates » a été coupé pour tout le montage.
      return { ...v, agent: m.agent, name: m.agentName, who: m.name, on: p.voicesAll === false ? !!v.on : true };
    });
    if (!touched) return c;
    changed = true;
    return { ...c, voices };
  });
  return changed ? { ...p, clips } : p;
}

/**
 * Le streamer choisit qui dit une phrase Discord dont le bot connaît l'auteur : Sklip retient « ce compte Discord joue
 * sous ce pseudo » dans « Mes potes » (plus rien à remplir à la main). Un pote peut avoir plusieurs comptes Valorant :
 * une ligne par compte. Renvoie la même liste si c'est déjà connu.
 */
function learnPote(potes, { id, discord, valorant }) {
  const list = potes || [];
  if (!id || !valorant) return list;
  const v = normName(valorant);
  if (list.some((p) => p.id === id && normName(p.valorant) === v)) return list;
  // Ligne remplie à la main pour ce pseudo Discord (sans ID) : complétée plutôt que doublée.
  const k = list.findIndex((p) => !p.id && normName(p.discord) === normName(discord) && (!p.valorant || normName(p.valorant) === v));
  if (k >= 0) return list.map((p, i) => (i === k ? { ...p, id, valorant: p.valorant || valorant } : p));
  return [...list, { discord: discord || '', valorant, id }];
}

/** Pote probable d'une phrase Discord : celui de la partie que le streamer choisit le plus souvent (ou null). */
function discordGuess(team, counts = {}) {
  // Un seul pote de « Mes potes » dans la partie : c'est forcément lui qui parle sur Discord.
  const listed = (team || []).filter((p) => p.discord);
  if (listed.length === 1) return listed[0];
  const pool = listed.length ? listed : team;
  const best = rankTeam(pool, counts)[0];
  return best && (counts[best.name] || 0) > 0 ? best : null;
}

function removeVoice(p, id, i) {
  const c = p.clips.find((x) => x.id === id);
  if (!c) return p;
  return updateClip(p, id, { voices: c.voices.filter((_, k) => k !== i) });
}

/** Répliques affichées à l'instant `t` du stream (la plus récente si elles se chevauchent). */
function voiceAt(c, t) {
  const on = (c.voices || []).filter((v) => v.on && v.agent && v.text.trim());
  const now = on.filter((v) => { const s = voiceShown(c, v); return t >= s.start && t < s.end; });
  return now.length ? now[now.length - 1] : null;
}

/**
 * Où poser l'agent et le texte dans l'image finale (px). `ratio` = hauteur / largeur du portrait.
 * 9:16 cam en haut : texte en haut du jeu, agent en bas à droite (il dépasse un peu du bord, comme sur TikTok).
 */
function voicePlacement(fmt, layout, ratio = 1.6) {
  if (fmt === '16x9') {
    const h = 760, w = Math.round(h / ratio);
    return { agent: { x: 1920 - Math.round(w * 0.9), y: 1080 - h, w }, text: { x: 60, y: 110, w: 1100 } };
  }
  const zone = layout === 'cam_top' ? [640, 1920] : layout === 'cam_bottom' ? [0, 1280] : [0, 1920];
  const h = Math.round((zone[1] - zone[0]) * 0.82);
  const w = Math.round(h / ratio);
  return { agent: { x: 1080 - Math.round(w * 0.82), y: zone[1] - h, w },
    text: { x: 50, y: zone[0] + (layout === 'cam_top' ? 50 : 160), w: 980 } };
}

/** Paramètres envoyés au moteur (commande `render`). */
// ---------- Réactions des amis ----------
const REACTION_MODES = { pip: 'Incrustation', cut: 'Plan de coupe' };
const PIP_POSITIONS = { tr: 'Haut droite', tl: 'Haut gauche', br: 'Bas droite', bl: 'Bas gauche' };
const CUT_DURATIONS = [1.5, 2.5, 4];

/** Réactions reçues → clips qui contiennent le moment (incrustation par défaut). Une réaction retirée ne revient pas. */
function attachReactions(p, reactions) {
  const dismissed = new Set(p.dismissedReactions || []);
  const used = new Set(p.clips.filter((c) => c.friend).map((c) => c.friend.id));
  let changed = false;
  const clips = p.clips.map((c) => {
    if (c.friend) return c;
    const r = (reactions || []).find((x) => x.status === 'ok' && x.file && !dismissed.has(x.id) && !used.has(x.id)
      && x.t >= c.start && x.t <= c.end);
    if (!r) return c;
    used.add(r.id);
    changed = true;
    return { ...c, friend: { id: r.id, name: r.friend, file: r.file, offset: r.offset, duration: r.duration || null,
      mode: 'pip', pos: null, cutT: round(r.t + 0.3), cutDur: 2.5 } };
  });
  return changed ? { ...p, clips } : p;
}

function setFriend(p, id, patch) {
  const c = p.clips.find((x) => x.id === id);
  if (!c || !c.friend) return p;
  if (patch === null) {   // retirer la réaction de ce clip
    return { ...updateClip(p, id, { friend: null }), dismissedReactions: [...(p.dismissedReactions || []), c.friend.id] };
  }
  return updateClip(p, id, { friend: { ...c.friend, ...patch } });
}

/** Ce qu'on voit du pote à l'instant `t` du stream : null, ou { u (temps dans son extrait), full (plan de coupe) }. */
function friendAt(c, t) {
  const f = c.friend;
  if (!f) return null;
  const u = t - f.offset;
  if (u < 0 || (f.duration && u > f.duration)) return null;
  if (f.mode === 'cut') return t >= f.cutT && t < f.cutT + f.cutDur ? { u, full: true } : null;
  return { u, full: false };
}

function friendForRender(c) {
  const f = c.friend;
  if (!f) return undefined;
  return { file: f.file, offset: f.offset, mode: f.mode, pos: f.pos || undefined,
    cut_at: round(Math.max(0, f.cutT - c.start)), cut_dur: f.cutDur };
}

/** Webcam d'un clip : celle de sa scène OBS si on la connaît (sauf webcam réglée à la main pour les clips de jeu). */
/** « Cam en grand » avec une petite webcam (moins de la moitié de la hauteur, comme le moteur) : l'image sera floue. */
const FULL_MIN_H = 0.5;
function blurryFull(c, cam, camManual = false) {
  const k = c && c.layout === 'cam_full' ? clipCam(c, cam, camManual) : null;
  return !!(k && k.h < FULL_MIN_H);
}

function clipCam(c, cam, camManual = false) {
  if (!cam || !c.cam) return cam || null;
  return c.layout === 'cam_full' || !camManual ? c.cam : cam;
}

/** Sous-titres abîmés par l'ancien moteur (accents en « � ») : à refaire (null = regénérés à l'ouverture). */
function dropBrokenSubs(p) {
  const broken = (c) => (c.subs || []).some((l) => (l.words || []).some((w) => String(w.text).includes('�')));
  return p.clips.some(broken) ? { ...p, clips: p.clips.map((c) => (broken(c) ? { ...c, subs: null } : c)) } : p;
}

/** Disposition vraiment montrée : sans webcam (aucune ou désactivée), le jeu prend tout l'écran, comme à l'export. */
function shownLayout(c, cam, camManual = false) {
  const layout = (c && c.layout) || 'cam_top';
  return layout !== 'game_only' && !clipCam(c || {}, cam, camManual) ? 'game_only' : layout;
}

function toRenderSpec(p, { video, output, cam, tracks, musicFile, musicStart, post, camManual = false, stickers = {}, musicTracks = [], speech = null, channel = null, faces = null }) {
  const bgm = p.bgm && p.bgm.on ? planMusic(musicTracks, exportDuration(p), p.bgm.seed) : [];
  const parts = p.youtube ? clipParts(p.clips) : [];
  const hooks = hookForClips(p);
  const sfx = sfxForClips(p);
  const cards = p.youtube ? ytCards(p) : null;
  return {
    post: post || null,
    auto_mix: p.autoMix !== false,
    video, output, cam: cam && cam.enabled !== false ? { x: cam.x, y: cam.y, w: cam.w, h: cam.h } : null, fmt: p.fmt,
    tracks: tracks || {},
    volumes: p.volumes,
    texts: { ...p.texts, subStyle: subStyleOf(p) },
    subtitles: !!p.texts.subtitles,
    bpm: p.bpm,
    music_file: musicFile || null,
    music_start: musicStart || 0,
    music: bgm.map(({ file, start, dur }) => ({ file, start, dur })),
    // Clavier / souris : le micro est coupé entre les phrases (seulement si on sait quand le streamer parle).
    mic_speech: p.cleanMic === true && tracks && tracks.mic && speech && speech.length ? speech : null,
    music_volume: bgm.length ? (p.bgm.volume ?? 1) : 0.8,
    cards: !!p.youtube, outro: !!p.youtube, youtube: !!p.youtube,
    ...(p.youtube ? { theme: p.ytTheme || 'youtube', cam_zoom: p.camZoom !== false, outro_channel: channel || null,
      faces: faces || null } : {}),
    clips: p.clips.map((c, i) => ({ start: c.start, end: c.end, layout: c.layout, volumes: c.volumes,
      cam: c.cam && cam ? clipCam(c, cam, camManual) : undefined,
      focus: c.layout === 'cam_full' && c.focus ? c.focus : undefined,
      moments: c.moments, words: p.texts.subtitles ? clipWordsForRender(c) : undefined, friend: friendForRender(c),
      stickers: (() => { const st = afterHook(stickers[c.id], hooks[i]); return st && st.length ? st : undefined; })(),
      part: parts[i] || undefined,
      effects: (() => { const fx = FX.effectsForRender(p, c, speech); return fx.length ? fx : undefined; })(),   // zoom, tremblement…
      hook: hooks[i] || undefined,
      mute_subs: p.texts.subtitles && muteSubs(c).length ? muteSubs(c) : undefined,
      sfx: sfx[i].length ? sfx[i] : undefined,
      speed: ADV.speedOf(c) !== 1 ? ADV.speedOf(c) : undefined,
      keys: ADV.hasKeys(c) ? ADV.keysForRender(c) : undefined,           // zoom / cadrage à la main
      ...ADV.transitionsForRender(p, i, { cards, camFor: (a) => (a.cam && cam ? clipCam(a, cam, camManual) : null) }),
      fade: c.teaser || p.youtube ? 0 : undefined })),        // teaser, YouTube : coupes franches, sans fondu au noir
  };
}

function fmtTime(s) {
  s = Math.max(0, s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(sec).padStart(2, '0')}`;
}

module.exports = {
  clipGame, teamOf, whoSays, mateText, rankTeam, discordGuess, speakerMate, applySpeakers, learnPote, poteOfSpeaker,
  TRACKS, TRACK_LABELS, DEFAULT_VOLUMES, LAYOUTS, MIN_CLIP,
  clipCam, shownLayout, normName, poteOf, voicesCount, setAllVoices, clipOfMoment, toggleMoment, dropBrokenSubs, blurryFull, createProject, totalDuration, clipOffsets, atStream, moveClip, trimClip, addMoment, peekProject, removeClip, updateClip,
  snapToSpeech, fitToSentences, cutsSentence, reactionStatusText,
  LONG_THEMES, ALL_THEME, isAutoLength, YT_CARD, YT_OUTRO, isLongTheme, asYoutube, exportDuration, clipParts, ytCards, setCamZoom,
  momentWindow, splitClip, cutPassage, deadTimes, removeDeadTimes, idleSpans, tightenProject, tightSeconds, isTight, untighten,
  smoothEdges, fitEdges, muteSubs, COMPIL_THEME, partAt, clampToPart, wholeClip, appendParts, WHOOSH_PEAK, SFX_GAIN, SFX_LEVELS, sfxLevel, hookIdeas, wordRank, HOOK_DUR, SUB_STYLES, subStyleOf, autoHook, hookOf, hookForClips, hookCovers, afterHook, sfxForClips, chronoIndex, teaserCuts, setTeaser, hasTeaser, TEASER_MAX, isMomentUsed, isMomentHidden, hideMoment, setGlobalVolume, setClipVolume, effectiveVolume, hasLiveMusic, setLiveMusic, toRenderSpec, suggestPost,
  REACTION_MODES, PIP_POSITIONS, CUT_DURATIONS, attachReactions, setFriend, friendAt,
  chatNear, gameChatNear, gameChatFromSession, carryChoices, GAME_CHAT_COLORS, chatReadTime, isChatShown, toggleChat, moveChat, chatAt, chatPlacement, chatWidth,
  voiceShown, setVoice, setVoiceTimes, parseClock, fmtClock, addVoice, removeVoice, voiceAt, voicePlacement,
  planMusic, musicName, setBgm, MUSIC_XFADE,
  linesFromWords, lineText, setClipWords, setLineText, setLineOn, addLine, clipWordsForRender, subtitleAt, snapDuration, fmtTime,
};
