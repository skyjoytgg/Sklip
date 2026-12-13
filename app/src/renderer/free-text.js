// Texte libre du montage avancé, dessiné en image : la même dans l'aperçu et sur la vidéo exportée.
import { FONTS } from './advanced-model';

const MAX_W = 0.94;        // part de la largeur de l'image : au-delà, le texte passe à la ligne

function wrap(ctx, text, maxW) {
  const out = [];
  for (const row of String(text || '').split('\n')) {
    let cur = '';
    for (const w of row.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${w}` : w;
      if (cur && ctx.measureText(next).width > maxW) { out.push(cur); cur = w; } else cur = next;
    }
    out.push(cur);
  }
  while (out.length > 1 && !out[out.length - 1]) out.pop();
  return out;
}

/** Noir ou blanc, selon ce qui se lit le mieux sur `hex`. */
const readable = (hex) => {
  const n = parseInt(String(hex).slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150 ? '#000000' : '#ffffff';
};

export function drawFreeText(tx, fmt, doc = document) {
  const W = fmt === '9x16' ? 1080 : 1920;
  const canvas = doc.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let size = tx.size || 110;
  const font = () => `${size}px ${(FONTS[tx.font] || FONTS.impact)[1]}`;
  ctx.font = font();
  const pad = () => Math.ceil(size * (tx.look === 'fond' ? 0.3 : 0.2));
  // Un mot plus large que l'image : la police rapetisse jusqu'à ce qu'il rentre.
  const widest = () => Math.max(1, ...String(tx.text || '').split(/\s+/).map((w) => ctx.measureText(w).width));
  while (size > 20 && widest() > W * MAX_W - 2 * pad()) { size = Math.floor(size * 0.93); ctx.font = font(); }
  const lines = wrap(ctx, tx.text, W * MAX_W - 2 * pad());
  const lineH = Math.round(size * 1.18);
  const textW = Math.max(...lines.map((l) => ctx.measureText(l).width), size * 0.5);
  canvas.width = Math.ceil((textW + 2 * pad()) / 2) * 2;
  canvas.height = Math.ceil((lines.length * lineH + 2 * pad()) / 2) * 2;
  ctx.font = font();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const color = tx.color || '#ffffff';
  if (tx.look === 'fond') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, size * 0.22);
    ctx.fill();
  }
  lines.forEach((l, i) => {
    const x = canvas.width / 2, y = pad() + (i + 0.53) * lineH;
    if (tx.look === 'contour' || !tx.look) {
      ctx.lineWidth = size * 0.2;
      ctx.strokeStyle = color === '#000000' ? '#ffffff' : '#000000';
      ctx.strokeText(l, x, y);
    }
    if (tx.look === 'ombre') { ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = size * 0.14; ctx.shadowOffsetY = size * 0.05; }
    ctx.fillStyle = tx.look === 'fond' ? readable(color) : color;
    ctx.fillText(l, x, y);
  });
  return canvas;
}

const cache = new Map();
export function freeTextImage(tx, fmt) {
  const key = [fmt, tx.font, tx.size, tx.color, tx.look, tx.text].join('|');
  if (!cache.has(key)) {
    const c = drawFreeText(tx, fmt);
    cache.set(key, { url: c.toDataURL('image/png'), w: c.width, h: c.height });
    if (cache.size > 200) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}
