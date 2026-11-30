// Effets vidéo du montage (Sky 30/11 : « zoom, tremblement de cam etc. » ; « 1, tu peux les mettre de base,
// 2-3 seraient à cocher »).
//
// Les effets « auto » ne sont pas stockés : ils sont recalculés depuis les moments de chaque clip (kills, aces,
// clutchs…), donc ils suivent les coupes, les rognages et le teaser. Ce que le streamer change à la main est gardé
// dans project.fx : `added` (effets ajoutés ou modifiés, temps du stream) et `removed` (effets auto retirés).
// La même formule sert à l'aperçu (fxState) et à l'export (le moteur, render.effects_filter).

const round = (x) => Math.round(x * 1000) / 1000;

/** Les effets, dans l'ordre du panneau. `base` : posés tout seuls par défaut (étape 1) ; les autres sont à cocher. */
const EFFECTS = {
  zoom: { icon: '🔍', name: 'Zoom punch', dur: 0.5, base: true, help: 'Zoom rapide sur chaque kill' },
  shake: { icon: '📳', name: 'Tremblement', dur: 0.4, base: true, help: "L'image tremble : multi-kill, ace, cri" },
  flash: { icon: '⚡', name: 'Flash blanc', dur: 0.35, base: true, help: "Éclair blanc sur le dernier kill d'un ace ou d'un clutch" },
  zoomslow: { icon: '🔎', name: 'Zoom lent', dur: 3, base: false, help: "Zoom progressif avant le kill qui gagne un clutch" },
  glitch: { icon: '🌈', name: 'Glitch', dur: 0.3, base: false, help: 'Couleurs décalées sur les kills d’un multi-kill' },
  bw: { icon: '⚫', name: 'Noir et blanc', dur: 2, base: false, help: 'Sur une mort drôle ou une défaite' },
  vignette: { icon: '🌑', name: 'Vignette', dur: 4, base: false, help: 'Bords assombris pendant un clutch' },
};
const POWERS = [[1, 'Léger'], [2, 'Moyen'], [3, 'Fort']];
const DEFAULT_AUTO = Object.fromEntries(Object.entries(EFFECTS).map(([k, e]) => [k, e.base]));

/** Réglages des effets d'un montage (anciens montages : effets de base activés). */
function fxOf(p) {
  const fx = (p && p.fx) || {};
  return { on: fx.on !== false, auto: { ...DEFAULT_AUTO, ...(fx.auto || {}) }, added: fx.added || [], removed: fx.removed || [] };
}
const setFx = (p, patch) => ({ ...p, fx: { ...fxOf(p), ...patch } });

const KILL_TYPES = new Set(['kill', 'multikill', 'ace', 'clutch']);
function killsOf(m) {
  const ks = ((m.meta && m.meta.kills) || []).map(Number).filter(Number.isFinite);
  return ks.length ? ks.sort((a, b) => a - b) : [Number(m.t)];
}

/** Effets posés tout seuls d'après les moments d'un clip (temps du stream). */
function autoEffects(c, auto = DEFAULT_AUTO) {
  const out = [];
  const add = (type, start, end, power = 2) => {
    if (!auto[type]) return;
    const s = Math.max(c.start, start);
    const e = Math.min(c.end, end ?? start + EFFECTS[type].dur);
    if (e - s < 0.1) return;
    // Même effet presque au même moment (le kill d'un multi-kill est aussi un « kill ») : un seul.
    if (out.some((x) => x.type === type && Math.abs(x.start - s) < 0.6)) return;
    out.push({ id: `${type}@${round(start).toFixed(2)}`, type, start: round(s), end: round(e), power, auto: true });
  };
  for (const m of c.moments || []) {
    if (KILL_TYPES.has(m.type)) {
      const ks = killsOf(m);
      const last = ks[ks.length - 1];
      for (const k of ks) add('zoom', k - 0.05);
      if (m.type === 'multikill') {
        add('shake', last);
        for (const k of ks) add('glitch', k - 0.05);
      }
      if (m.type === 'ace') { add('shake', last, undefined, 3); add('flash', last); }
      if (m.type === 'clutch') {
        add('flash', last);
        add('zoomslow', last - 3, last + 0.05, 2);
        add('vignette', last - 4, last + 0.6, 2);
      }
    }
    if (m.type === 'scream') add('shake', Number(m.t), undefined, 1);
    if (m.type === 'funny_death' || m.type === 'defeat') add('bw', Number(m.t) - 0.3, Number(m.t) + 1.7, 2);
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Tous les effets d'un clip : auto (sauf retirés) + ajoutés à la main. Vide si les effets sont coupés. */
function clipEffects(p, c) {
  const fx = fxOf(p);
  if (!fx.on || !c) return [];
  const removed = new Set(fx.removed);
  const autos = autoEffects(c, fx.auto).filter((e) => !removed.has(e.id));
  const hand = fx.added.filter((e) => EFFECTS[e.type] && e.end > c.start && e.start < c.end)
    .map((e) => ({ ...e, start: Math.max(c.start, e.start), end: Math.min(c.end, e.end), auto: false }));
  return [...autos, ...hand].sort((a, b) => a.start - b.start);
}

let seq = 0;
const newFxId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Effet ajouté à la main à l'instant `t` (temps du stream), dans le clip `c`. */
function addEffect(p, c, type, t) {
  if (!EFFECTS[type] || !c) return p;
  const start = round(Math.min(Math.max(c.start, t), Math.max(c.start, c.end - 0.2)));
  const end = round(Math.min(c.end, start + EFFECTS[type].dur));
  const fx = fxOf(p);
  return setFx(p, { on: true, added: [...fx.added, { id: newFxId(), type, start, end, power: 2 }] });
}

/** Retirer un effet (auto : retenu comme retiré ; ajouté : supprimé). */
function removeEffect(p, e) {
  const fx = fxOf(p);
  return e.auto ? setFx(p, { removed: [...fx.removed, e.id] }) : setFx(p, { added: fx.added.filter((x) => x.id !== e.id) });
}

/**
 * Changer un effet (`patch` : { from, to } en secondes dans le clip, ou { power }). Un effet auto modifié devient
 * un effet « à la main » (l'auto est retiré, la copie modifiée gardée).
 */
function editEffect(p, c, e, patch) {
  const len = c.end - c.start;
  let a = e.start - c.start;
  let b = e.end - c.start;
  if (patch.from !== undefined) { const d = b - a; a = Math.min(Math.max(0, patch.from), Math.max(0, len - 0.1)); if (patch.to === undefined) b = Math.min(len, a + d); }
  if (patch.to !== undefined) b = Math.min(Math.max(patch.to, a + 0.1), len);
  const next = { type: e.type, start: round(c.start + a), end: round(c.start + Math.max(b, a + 0.1)), power: patch.power ?? e.power ?? 2 };
  const fx = fxOf(p);
  if (e.auto) return setFx(p, { removed: [...fx.removed, e.id], added: [...fx.added, { id: newFxId(), ...next }] });
  return setFx(p, { added: fx.added.map((x) => (x.id === e.id ? { ...x, ...next } : x)) });
}

// ── Calcul image par image (aperçu) — mêmes formules que le moteur (render.effects_filter) ──────────────────
const ZOOM = [0.1, 0.18, 0.28];
const ZOOM_SLOW = [0.08, 0.15, 0.25];
const SHAKE = [0.008, 0.015, 0.025];          // amplitude, en part de l'image
const FLASH = [0.35, 0.55, 0.8];
const lvl = (e) => Math.min(3, Math.max(1, e.power || 2)) - 1;

/** État des effets à l'instant `t` (temps du stream) : zoom (≥ 1), décalage (dx, dy en part de l'image), flash… */
function fxState(effects, t) {
  const st = { zoom: 1, dx: 0, dy: 0, flash: 0, gray: false, vignette: 0, glitch: 0 };
  for (const e of effects || []) {
    if (t < e.start || t > e.end) continue;
    const u = t - e.start;
    const d = Math.max(0.05, e.end - e.start);
    const k = lvl(e);
    if (e.type === 'zoom') st.zoom += ZOOM[k] * (u < 0.08 ? u / 0.08 : Math.exp(-(u - 0.08) / (d * 0.35)));
    if (e.type === 'zoomslow') st.zoom += ZOOM_SLOW[k] * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, u / d)));
    if (e.type === 'shake') {
      const a = SHAKE[k];
      const env = 1 - u / d;
      st.zoom += 2.2 * a;
      st.dx += a * env * Math.sin(u * 2 * Math.PI * 13);
      st.dy += a * env * Math.cos(u * 2 * Math.PI * 11);
    }
    if (e.type === 'flash') st.flash += FLASH[k] * Math.exp(-u / (d * 0.35));
    if (e.type === 'bw') st.gray = true;
    if (e.type === 'vignette') st.vignette = Math.max(st.vignette, k + 1);
    if (e.type === 'glitch') st.glitch = Math.max(st.glitch, k + 1);
  }
  st.flash = Math.min(1, st.flash);
  return st;
}

/** Effets d'un clip pour le moteur : temps dans le clip. */
function effectsForRender(p, c) {
  return clipEffects(p, c).map((e) => ({ type: e.type, start: round(e.start - c.start), end: round(e.end - c.start), power: e.power || 2 }));
}

module.exports = {
  EFFECTS, POWERS, DEFAULT_AUTO, fxOf, setFx, autoEffects, clipEffects, addEffect, removeEffect, editEffect,
  fxState, effectsForRender,
};
