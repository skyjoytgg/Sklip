// « Montage avancé » (Sky 12/12) : panneau du clip (vitesse, transition, textes) et ce qui s'affiche dans l'aperçu.
import { useEffect, useRef } from 'react';
import * as A from './advanced-model.js';
import { freeTextImage } from './free-text.js';

// ---------- Panneau du clip ----------
export function AdvancedPanel({ project, setProject, clip, now, textSel, setTextSel, seek, Clock, card = false }) {
  const i = project.clips.indexOf(clip);
  const next = project.clips[i + 1];
  const speed = A.speedOf(clip);
  const tr = clip.trans;
  const texts = A.clipTexts(clip);
  const sel = texts.find((t) => t.id === textSel) || null;
  const edit = (patch) => setProject((p) => A.editText(p, clip.id, sel.id, patch));
  return (
    <div className="advpanel" data-tour="advanced">
      <div className="lbl">Vitesse de ce clip{speed !== 1 && <span className="note"> · dure {A.outDur(clip).toFixed(1).replace('.', ',')} s</span>}</div>
      <div className="adv-speeds" role="radiogroup" aria-label="Vitesse">
        {A.SPEEDS.map((s) => (
          <button key={s} role="radio" aria-checked={speed === s} className={speed === s ? 'on' : ''}
            title={s < 1 ? 'Ralenti' : s > 1 ? 'Accéléré' : 'Vitesse normale'}
            onClick={() => setProject(A.setSpeed(project, clip.id, s))}>{A.speedLabel(s)}</button>))}
      </div>
      {speed !== 1 && <div className="note">Tout suit : image, voix, sous-titres et effets. Pour ralentir un seul instant, coupe d'abord le clip autour (touche C).</div>}

      <div className="lbl">Transition vers le clip suivant</div>
      {!next ? <div className="note">C'est le dernier clip : rien après.</div> : card ? (
        <div className="note">Un écran « PARTIE » passe déjà entre ces deux clips.</div>
      ) : (
        <>
          <div className="adv-trans">
            <button className={!tr ? 'on' : ''} title="Coupe simple" onClick={() => setProject(A.setTransition(project, clip.id, null))}>✂<span>Aucune</span></button>
            {Object.entries(A.TRANSITIONS).map(([k, t]) => (
              <button key={k} className={tr && tr.type === k ? 'on' : ''} title={t.help}
                onClick={() => { setProject(A.setTransition(project, clip.id, k)); seek(Math.max(clip.start, clip.end - 1.2 * speed)); }}>
                {t.icon}<span>{t.name}</span></button>))}
          </div>
          <div className="row" style={{ marginTop: 6 }}>
            {tr && (
              <div className="seg">{A.TRANS_DURATIONS.map(([d, l]) => (
                <button key={d} className={tr.dur === d ? 'on' : ''} title={`${String(d).replace('.', ',')} s`}
                  onClick={() => setProject(A.setTransition(project, clip.id, tr.type, d))}>{l}</button>))}</div>)}
            {tr ? <button className="link" title="La même transition entre tous les clips (sauf dans le teaser)"
              onClick={() => setProject(A.setAllTransitions(project, tr.type, tr.dur))}>Mettre partout</button>
              : project.clips.some((c) => c.trans) && <button className="link" onClick={() => setProject(A.setAllTransitions(project, null))}>Enlever toutes les transitions</button>}
          </div>
        </>)}

      <KeyPanel project={project} setProject={setProject} clip={clip} now={now} seek={seek} />

      <div className="lbl">Textes</div>
      {texts.map((t) => (
        <div key={t.id} className={'adv-text' + (sel === t ? ' on' : '')}>
          <button className="link grow" title="Modifier ce texte" onClick={() => { setTextSel(sel === t ? null : t.id); if (sel !== t) seek(Math.min(t.end - 0.05, Math.max(clip.start, t.start) + 0.25 * speed)); }}>
            {t.text.trim() || '(vide)'}</button>
          <button className="link danger" title="Supprimer ce texte" onClick={() => setProject(A.removeText(project, clip.id, t.id))}>✕</button>
        </div>))}
      {sel && (
        <div className="adv-edit">
          <textarea rows={2} value={sel.text} autoFocus onFocus={(e) => e.target.select()} placeholder="Ton texte" onChange={(e) => edit({ text: e.target.value })} />
          <select value={sel.font} title="Police" onChange={(e) => edit({ font: e.target.value })}>
            {Object.entries(A.FONTS).map(([k, [name, css]]) => <option key={k} value={k} style={{ fontFamily: css }}>{name}</option>)}
          </select>
          <label className="row nowrap note">Taille
            <input type="range" min="40" max="280" step="5" value={sel.size} onChange={(e) => edit({ size: Number(e.target.value) })} /></label>
          <div className="adv-colors">
            {A.COLORS.map((c) => <button key={c} className={sel.color === c ? 'on' : ''} style={{ background: c }} title={c} aria-label={`Couleur ${c}`} onClick={() => edit({ color: c })} />)}
            <input type="color" value={sel.color} title="Autre couleur" onChange={(e) => edit({ color: e.target.value })} />
          </div>
          <div className="seg full">{Object.entries(A.LOOKS).map(([k, l]) => <button key={k} className={sel.look === k ? 'on' : ''} onClick={() => edit({ look: k })}>{l}</button>)}</div>
          <div className="seg full" title="Comment le texte arrive">{Object.entries(A.ANIMS).map(([k, l]) => (
            <button key={k} className={sel.anim === k ? 'on' : ''} onClick={() => { edit({ anim: k }); seek(Math.max(clip.start, sel.start)); }}>{l}</button>))}</div>
          <div className="voicetimes">
            <span className="note">De</span>
            <Clock value={Math.max(0, sel.start - clip.start)} title="Début (temps dans le clip)" onCommit={(s) => edit({ start: clip.start + s, end: Math.max(sel.end, clip.start + s + 0.3) })} />
            <button className="link" title="Commencer à la barre rouge" onClick={() => edit({ start: now })}>⏱</button>
            <span className="note">à</span>
            <Clock value={Math.min(clip.end, sel.end) - clip.start} title="Fin (temps dans le clip)" onCommit={(s) => edit({ end: clip.start + s })} />
            <button className="link" title="Finir à la barre rouge" disabled={now <= sel.start} onClick={() => edit({ end: now })}>⏱</button>
          </div>
          <div className="note">Glisse le texte dans l'aperçu pour le placer.
            <button className="link" onClick={() => edit({ start: clip.start, end: clip.end })}>Tout le clip</button>
            <button className="link" onClick={() => edit({ x: 0.5, y: 0.5 })}>Au centre</button></div>
        </div>)}
      <button className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => {
        const inside = now >= clip.start && now < clip.end;
        const r = A.addText(project, clip.id, inside ? now : clip.start);
        setProject(r.project); setTextSel(r.id);
        seek(r.project.clips[i].texts.at(-1).start + 0.25 * speed);
      }}>+ Ajouter un texte ici</button>
    </div>);
}

// ---------- Zoom et cadrage (images clés) ----------
const pct = (v) => `${Math.round(v * 100)} %`;
const secs = (v) => `${v.toFixed(1).replace('.', ',')} s`;

function KeyPanel({ project, setProject, clip, now, seek }) {
  const box = useRef(null);
  const held = useRef(false);
  const inside = now >= clip.start - 0.01 && now <= clip.end + 0.01;
  const t = inside ? Math.min(clip.end, Math.max(clip.start, now)) : clip.start;
  const v = A.shownView(A.viewAt(clip, t));
  const here = A.keyAt(clip, t);
  const keys = A.clipKeys(clip);
  const speed = A.speedOf(clip);
  const set = (patch) => setProject((p) => A.setKey(p, clip.id, t, patch));
  // Forme de l'image du jeu : bande sous la webcam en 9:16, tout l'écran sinon.
  const ratio = project.fmt === '16x9' ? 16 / 9 : ['cam_top', 'cam_bottom'].includes(clip.layout) ? 1080 / 1280 : 9 / 16;
  const moveTo = (e) => {
    const r = box.current.getBoundingClientRect();
    set({ x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) });
  };
  return (
    <>
      <div className="lbl">Zoom et cadrage{keys.length > 0 && <span className="note"> · {keys.length} image{keys.length > 1 ? 's' : ''} clé{keys.length > 1 ? 's' : ''}</span>}</div>
      <div className="adv-keys">
        <div ref={box} className="adv-minimap" style={{ aspectRatio: String(ratio), width: ratio > 1 ? 150 : 86 }} title="Glisse pour choisir ce qu'on voit"
          onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); held.current = true; moveTo(e); }}
          onPointerMove={(e) => { if (held.current) moveTo(e); }}
          onPointerUp={() => { held.current = false; }} onPointerCancel={() => { held.current = false; }}>
          <div className="adv-view" style={{ left: `${(v.x - 0.5 / v.zoom) * 100}%`, top: `${(v.y - 0.5 / v.zoom) * 100}%`,
            width: `${100 / v.zoom}%`, height: `${100 / v.zoom}%` }} />
        </div>
        <div className="adv-keyctl">
          <label className="adv-zoom note">Zoom <b>{pct(v.zoom)}</b>
            <input type="range" min="100" max={A.KEY_ZOOM_MAX * 100} step="5" value={Math.round(v.zoom * 100)}
              onChange={(e) => set({ zoom: Number(e.target.value) / 100 })} /></label>
          <div className="row wrap">
            {here
              ? <button className="btn ghost sm" title="Enlever l'image clé de la barre rouge" onClick={() => setProject(A.removeKey(project, clip.id, here.id))}>◇ Enlever cette image clé</button>
              : <button className="btn ghost sm" title="Garder le cadrage actuel à cet instant" onClick={() => set({})}>◆ Image clé ici</button>}
            <button className="btn ghost sm" title="Zoome sur le centre du cadre pendant 2 secondes, puis revient"
              onClick={() => setProject(A.quickZoom(project, clip.id, t, v.zoom > 1.05 ? { zoom: v.zoom, x: v.x, y: v.y } : {}))}>⚡ Zoom éclair</button>
            {(v.zoom !== 1 || v.x !== 0.5 || v.y !== 0.5) && <button className="link" onClick={() => set({ zoom: 1, x: 0.5, y: 0.5 })}>Image entière</button>}
          </div>
          {here && keys.indexOf(keys.find((k) => k.id === here.id)) > 0 && (
            <div className="seg full" title="Comment l'image arrive sur ce cadrage">{Object.entries(A.EASES).map(([k, l]) => (
              <button key={k} className={(here.ease || 'doux') === k ? 'on' : ''} onClick={() => set({ ease: k })}>{l}</button>))}</div>)}
        </div>
      </div>
      {keys.length > 0 && (
        <div className="adv-keylist">
          {keys.map((k) => (
            <span key={k.id} className={'adv-key' + (here && here.id === k.id ? ' on' : '')}>
              <button className="link" title="Aller à cette image clé" onClick={() => seek(k.t)}>◆ {secs((k.t - clip.start) / speed)} · {pct(k.zoom)}</button>
              <button className="link danger" title="Enlever" onClick={() => setProject(A.removeKey(project, clip.id, k.id))}>✕</button>
            </span>))}
          <button className="link" onClick={() => setProject(A.clearKeys(project, clip.id))}>Tout enlever</button>
        </div>)}
      <div className="note">Place la barre rouge, puis zoome ou glisse le cadre : ça pose une image clé. Entre deux images clés, l'image bouge toute seule.</div>
    </>);
}

// ---------- Aperçu ----------
/** Textes libres dans l'aperçu ; en montage avancé (`adv`), on les attrape pour les déplacer. */
export function FreeTexts({ project, clip, t, adv, frameRef }) {
  const drag = useRef(null);
  const [W, H] = project.fmt === '9x16' ? [1080, 1920] : [1920, 1080];
  const snap = (v) => (Math.abs(v - 0.5) < 0.015 ? 0.5 : v);      // se colle au milieu
  return A.clipTexts(clip).map((tx) => {
    const st = A.textState(clip, tx, t);
    if (!st || !tx.text.trim()) return null;
    const img = freeTextImage(tx, project.fmt);
    const down = adv ? (e) => {
      e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
      adv.setTextSel(tx.id); adv.select(clip.id);
      drag.current = { x0: e.clientX, y0: e.clientY, x: tx.x, y: tx.y };
    } : undefined;
    const move = adv ? (e) => {
      const d = drag.current; const r = frameRef.current && frameRef.current.getBoundingClientRect();
      if (!d || !r) return;
      adv.setProject((p) => A.editText(p, clip.id, tx.id, { x: snap(d.x + (e.clientX - d.x0) / r.width), y: snap(d.y + (e.clientY - d.y0) / r.height) }));
    } : undefined;
    return <img key={tx.id} className={'pv-free' + (adv ? ' edit' : '') + (adv && adv.textSel === tx.id ? ' on' : '')} src={img.url} alt={tx.text} draggable={false}
      style={{ left: `${(tx.x + st.dx / W) * 100}%`, top: `${(tx.y + st.dy / H) * 100}%`, width: `${(img.w / W) * 100}%`, opacity: st.opacity,
        transform: `translate(-50%, -50%) scale(${st.scale.toFixed(3)})` }}
      onPointerDown={down} onPointerMove={move} onPointerUp={adv ? () => { drag.current = null; } : undefined} />;
  });
}

/** Recopie dans `canvas` ce que montrent les vidéos de l'aperçu (jeu et webcam, avec leur recadrage). */
function snapshot(frame, canvas) {
  const f = frame.getBoundingClientRect();
  canvas.width = Math.round(f.width); canvas.height = Math.round(f.height);
  const ctx = canvas.getContext('2d');
  for (const v of frame.querySelectorAll('video')) {
    const box = v.closest('.pv-cam.real, .pv-game');
    if (!box || v.closest('.pv-hidden') || v.style.opacity === '0' || v.readyState < 2) continue;
    const r = v.getBoundingClientRect(); const game = box.classList.contains('pv-game');
    const b = game ? v.closest('.bv').parentElement.getBoundingClientRect() : box.getBoundingClientRect();
    ctx.save();
    ctx.beginPath(); ctx.rect(b.left - f.left, b.top - f.top, b.width, b.height); ctx.clip();
    if (game) { ctx.beginPath(); ctx.rect(r.left - f.left, r.top - f.top, r.width, r.height); ctx.clip(); }
    const k = game ? Math.max(r.width / v.videoWidth, r.height / v.videoHeight) : 0;     // object-fit: cover
    const w = k ? v.videoWidth * k : r.width; const h = k ? v.videoHeight * k : r.height;
    ctx.drawImage(v, r.left - f.left + (r.width - w) / 2, r.top - f.top + (r.height - h) / 2, w, h);
    ctx.restore();
  }
}

/** Fondu enchaîné dans l'aperçu : la dernière image du clip d'avant, gardée puis effacée sur le suivant. */
export function GhostFrame({ project, player, opacity, cards, frameRef }) {
  const ref = useRef(null);
  const from = useRef(null);         // clip dont on a la dernière image
  const clip = project.clips[player.idx];
  const tr = clip && A.transitionAfter(project, player.idx, cards);
  const left = clip ? A.outDur(clip) - player.out : 0;
  useEffect(() => {
    if (tr && tr.type === 'fondu' && left < 0.25 && ref.current && frameRef.current) {
      try { snapshot(frameRef.current, ref.current); from.current = clip.id; } catch { from.current = null; }
    }
  });
  const prev = project.clips[player.idx - 1];
  return <canvas ref={ref} className="pv-ghost" style={{ opacity: opacity > 0 && prev && from.current === prev.id ? opacity : 0 }} />;
}
