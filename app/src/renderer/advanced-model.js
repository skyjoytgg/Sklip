// « Montage avancé » (Sky 12/12) : vitesse d'un clip, transitions entre deux clips, textes libres.
// Fonctions pures (test/advanced-model.test.js). Mêmes formules que le moteur (engine/sklip_engine/advanced.py).
//   clip.speed : 0,25 à 4 (absent = vitesse normale)
//   clip.trans : { type, dur } = transition vers le clip SUIVANT
//   clip.texts : [{ id, start, end, text, font, size, color, look, anim, x, y }], temps du stream, comme les bulles

const round = (x) => Math.round(x * 1000) / 1000;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const patchClip = (p, id, patch) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

// ---------- Vitesse ----------
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const speedOf = (c) => { const s = Number(c && c.speed); return s > 0 ? clamp(s, 0.25, 4) : 1; };
/** Durée du clip dans la vidéo finale (la moitié en ×2). */
const outDur = (c) => (c.end - c.start) / speedOf(c);
const speedLabel = (s) => `×${String(Math.round(s * 100) / 100).replace('.', ',')}`;
const setSpeed = (p, id, s) => patchClip(p, id, { speed: speedOf({ speed: s }) });

// ---------- Transitions ----------
const TRANSITIONS = {
  fondu: { name: 'Fondu enchaîné', icon: '🌫', help: 'Le clip se dissout dans le suivant' },
  noir: { name: 'Fondu au noir', icon: '⬛', help: "L'image passe par le noir" },
  flash: { name: 'Flash blanc', icon: '⚡', help: 'Un éclair blanc sur la coupe' },
  zoom: { name: 'Zoom', icon: '🔍', help: "L'image fonce vers l'avant, le clip suivant se pose" },
  glisse: { name: 'Glissé', icon: '💨', help: "L'image file sur le côté, le clip suivant arrive" },
  flou: { name: 'Flou', icon: '🔹', help: "L'image devient floue puis redevient nette" },
};
const TRANS_DURATIONS = [[0.3, 'Rapide'], [0.5, 'Normale'], [1, 'Lente']];
const ZOOM_AMOUNT = 0.6;

/**
 * Transition à la coupe après le clip n° i : { type, dur } ou null. Jamais après le dernier clip, ni quand un écran
 * « PARTIE 2 » passe entre les deux (`cards`, vidéo YouTube). La durée laisse au moins la moitié de chaque clip tranquille.
 */
function transitionAfter(p, i, cards = null) {
  const a = p.clips[i]; const b = p.clips[i + 1];
  const tr = a && a.trans;
  if (!tr || !TRANSITIONS[tr.type] || !b || (cards && cards[i + 1])) return null;
  const dur = Math.min(clamp(Number(tr.dur) || 0.5, 0.1, 2), outDur(b) / 2, tr.type === 'fondu' ? Infinity : outDur(a) / 2);
  return dur >= 0.1 ? { type: tr.type, dur: round(dur) } : null;
}

const setTransition = (p, id, type, dur = null) => {
  const c = p.clips.find((x) => x.id === id);
  if (!c) return p;
  return patchClip(p, id, { trans: TRANSITIONS[type] ? { type, dur: dur ?? ((c.trans && c.trans.dur) || 0.5) } : null });
};

/** La même transition à toutes les coupes (pas dans le teaser : ses coupes d'une seconde sont faites pour claquer,
 * ni entre deux morceaux d'un même clip dont on a enlevé un passage). type null : plus aucune transition. */
function setAllTransitions(p, type, dur = 0.5) {
  const on = !!TRANSITIONS[type];
  return { ...p, clips: p.clips.map((c, i) => {
    const next = p.clips[i + 1];
    if (!on) return c.trans ? { ...c, trans: null } : c;
    return !next || c.teaser || next.joined ? c : { ...c, trans: { type, dur } };
  }) };
}

const IDLE = { scale: 1, shift: 0, blur: 0, black: 0, white: 0, ghost: 0 };
/**
 * Image à l'instant `t` (s, temps final) du clip n° i : { scale, shift (largeurs d'image), blur (px sur 1080),
 * black, white (0 à 1), ghost (0 à 1 : dernière image du clip d'avant, fondu enchaîné) }.
 */
function transitionAt(p, i, t, cards = null) {
  const c = p.clips[i];
  if (!c) return IDLE;
  const out = { ...IDLE };
  const before = i > 0 ? transitionAfter(p, i - 1, cards) : null;
  const after = transitionAfter(p, i, cards);
  const put = (type, u, inn) => {          // u : 0 loin de la coupe → 1 sur la coupe
    if (type === 'noir') out.black = Math.max(out.black, u);
    if (type === 'flash') out.white = Math.max(out.white, u);
    if (type === 'zoom') out.scale += ZOOM_AMOUNT * u * u;
    if (type === 'glisse') { out.shift += inn ? u * u : -u * u; if (u > 0.4) out.blur = Math.max(out.blur, 24); }
    if (type === 'flou') out.blur = Math.max(out.blur, [8, 20, 40][Math.min(2, Math.floor(u * 3))]);
  };
  if (before) {
    if (before.type === 'fondu') out.ghost = clamp(1 - t / before.dur, 0, 1);
    else if (t < before.dur / 2) put(before.type, 1 - t / (before.dur / 2), true);
  }
  if (after && after.type !== 'fondu') {
    const h = after.dur / 2; const s = outDur(c) - h;
    if (t >= s) put(after.type, Math.min(1, (t - s) / h), false);
  }
  return out;
}

/** Transitions du clip n° i pour le moteur : { trans_in, trans_out } (absents s'il n'y en a pas). */
function transitionsForRender(p, i, { cards = null, camFor = () => null } = {}) {
  const before = i > 0 ? transitionAfter(p, i - 1, cards) : null;
  const after = transitionAfter(p, i, cards);
  const out = {};
  if (before && before.type === 'fondu') {
    const a = p.clips[i - 1];
    // La suite du clip d'avant, tant qu'il y en a : jamais le clip déposé d'à côté (« Mes clips »), ni après la fin du live.
    const part = (p.parts || []).find((x) => x.start < a.end && a.end <= x.end + 0.05);
    const limit = part ? part.end : p.streamDuration ?? a.end;
    out.trans_in = { type: 'fondu', dur: before.dur, tail: { end: a.end, room: round(Math.max(0, limit - a.end - 0.05)),
      layout: a.layout, speed: speedOf(a), cam: camFor(a) || undefined, focus: a.layout === 'cam_full' && a.focus ? a.focus : undefined } };
  } else if (before) out.trans_in = { type: before.type, dur: round(before.dur / 2) };
  // Fondu enchaîné : rien à dessiner sur la fin de ce clip, mais le moteur doit savoir qu'il ne passe pas par le noir.
  if (after) out.trans_out = { type: after.type, dur: round(after.dur / 2) };
  return out;
}

// ---------- Textes libres ----------
const FONTS = {
  impact: ['Impact', 'Impact, "Arial Black", sans-serif'],
  gras: ['Gras', '"Arial Black", "Segoe UI Black", Arial, sans-serif'],
  moderne: ['Moderne', '"Segoe UI Semibold", "Segoe UI", Arial, sans-serif'],
  bd: ['BD', '"Comic Sans MS", "Comic Sans", cursive'],
  machine: ['Machine à écrire', 'Consolas, "Courier New", monospace'],
  elegant: ['Élégant', 'Georgia, "Times New Roman", serif'],
};
const LOOKS = { contour: 'Contour noir', fond: 'Sur un fond', ombre: 'Ombre' };
const ANIMS = { pop: 'Pop', fondu: 'Fondu', monte: 'Monte', glisse: 'Glisse', sec: 'Direct' };
const COLORS = ['#ffffff', '#ffe14d', '#ff4f5e', '#9146ff', '#3ddc84', '#4dc3ff', '#000000'];
const TEXT_IN = 0.2; const TEXT_OUT = 0.2; const TEXT_MOVE = 120;       // comme advanced.py
const TEXT_MIN = 0.3;

let seq = 0;
/** Nouveau texte de 3 s à l'instant `at` (temps du stream). Renvoie { project, id }. */
function addText(p, clipId, at, patch = {}) {
  const c = p.clips.find((x) => x.id === clipId);
  if (!c) return { project: p, id: null };
  const len = Math.min(3 * speedOf(c), c.end - c.start);       // 3 s à l'écran, même si le clip est accéléré
  const start = clamp(at, c.start, c.end - len);
  const id = `t${Date.now().toString(36)}${(seq++).toString(36)}`;
  const tx = { id, start: round(start), end: round(start + len), text: 'Ton texte', font: 'impact', size: 110, color: '#ffffff',
    look: 'contour', anim: 'pop', x: 0.5, y: 0.5, ...patch };
  return { project: patchClip(p, clipId, { texts: [...(c.texts || []), tx] }), id };
}

/** Modifie un texte. Les temps restent dans le clip, la position dans l'image. */
function editText(p, clipId, id, patch) {
  const c = p.clips.find((x) => x.id === clipId);
  if (!c) return p;
  return patchClip(p, clipId, { texts: (c.texts || []).map((tx) => {
    if (tx.id !== id) return tx;
    const n = { ...tx, ...patch };
    n.size = clamp(Number(n.size) || 110, 30, 320);
    n.x = round(clamp(n.x, 0, 1)); n.y = round(clamp(n.y, 0, 1));
    if (patch.start != null || patch.end != null) {
      // Début déplacé seul : le texte garde sa durée.
      if (patch.start != null && patch.end == null) n.end = n.start + (tx.end - tx.start);
      n.start = round(clamp(n.start, c.start, c.end - TEXT_MIN));
      n.end = round(clamp(n.end, n.start + TEXT_MIN, c.end));
    }
    return n;
  }) });
}
const removeText = (p, clipId, id) => {
  const c = p.clips.find((x) => x.id === clipId);
  return c ? patchClip(p, clipId, { texts: (c.texts || []).filter((x) => x.id !== id) }) : p;
};

/** Textes du clip encore dedans (un clip raccourci peut en laisser dehors), avec du texte. */
const clipTexts = (c) => ((c && c.texts) || []).filter((x) => x.start < c.end - 0.05 && x.end > c.start + 0.05);

/** Ce qu'on voit d'un texte à l'instant `t` du stream : { opacity, dx, dy (px sur 1080 de large ou de haut), scale } ou null. */
function textState(c, tx, t) {
  const a = Math.max(tx.start, c.start); const b = Math.min(tx.end, c.end);
  if (t < a || t >= b) return null;
  const st = { opacity: 1, dx: 0, dy: 0, scale: 1 };
  if (tx.anim === 'sec') return st;
  const inT = tx.start < c.start - 0.02 ? 0 : Math.min(TEXT_IN, (b - a) / 3);
  const outT = tx.end > c.end + 0.02 ? 0 : Math.min(TEXT_OUT, (b - a) / 3);
  if (inT && t - a < inT) {
    const u = (t - a) / inT;
    st.opacity = tx.anim === 'pop' ? Math.min(1, u * 2) : u;
    if (tx.anim === 'pop') st.scale = Math.max(0.01, 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2);
    if (tx.anim === 'monte') st.dy = TEXT_MOVE * (1 - u) ** 3;
    if (tx.anim === 'glisse') st.dx = TEXT_MOVE * 3 * (1 - u) ** 3;
  }
  if (outT && b - t < outT) st.opacity = Math.min(st.opacity, (b - t) / outT);
  return st;
}

/** Texte libre pour le moteur. `img` = { w, h } de l'image dessinée, `file` = son PNG. */
function textSticker(c, tx, img, file, fmt) {
  const [W, H] = fmt === '9x16' ? [1080, 1920] : [1920, 1080];
  const a = Math.max(tx.start, c.start); const b = Math.min(tx.end, c.end);
  return { file, free: true, anim: tx.anim || 'fondu', start: round(a - c.start), end: round(b - c.start),
    x: Math.round(tx.x * W - img.w / 2), y: Math.round(tx.y * H - img.h / 2), w: img.w, h: img.h,
    ...(tx.start < c.start - 0.02 ? { cont_in: true } : {}), ...(tx.end > c.end + 0.02 ? { cont_out: true } : {}) };
}

/** Le clip a-t-il des réglages du montage avancé ? */
const hasAdvanced = (c) => !!c && (speedOf(c) !== 1 || !!c.trans || clipTexts(c).length > 0);

/** Réglages repris quand un montage est refait (durée changée, réanalyse) : `olds` = clips de l'ancien montage. */
function carryAdvanced(clip, olds) {
  const twin = olds.find((o) => Math.min(o.end, clip.end) - Math.max(o.start, clip.start) >= (clip.end - clip.start) * 0.5);
  const texts = olds.flatMap((o) => clipTexts(o)).filter((t, i, all) => all.findIndex((x) => x.id === t.id) === i
    && t.start >= clip.start && t.start < clip.end);
  return { ...(twin && speedOf(twin) !== 1 ? { speed: twin.speed } : {}), ...(twin && twin.trans ? { trans: twin.trans } : {}),
    ...(texts.length ? { texts } : {}) };
}

module.exports = {
  SPEEDS, speedOf, outDur, speedLabel, setSpeed, TRANSITIONS, TRANS_DURATIONS, transitionAfter, setTransition, setAllTransitions,
  transitionAt, transitionsForRender, FONTS, LOOKS, ANIMS, COLORS, addText, editText, removeText, clipTexts, textState, textSticker,
  hasAdvanced, carryAdvanced,
};
