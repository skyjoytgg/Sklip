// « Faire un montage avec mes clips » (Sky 07/12 : « j'ai des clips sur Medal, je voudrais en ajouter plusieurs
// et en faire un clip »). Les clips se glissent n'importe où dans Sklip (ou « Choisir des clips… ») : ils sont mis
// bout à bout, analysés comme un live (kills, rires…) puis ouverts dans l'éditeur, un morceau par clip.
// Les chemins changent d'un PC à l'autre (dossier Medal réglable) : glisser-déposer marche partout.
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { mergeClips } from './compil-model.js';

const VIDEO = /\.(mp4|mkv|mov|webm|avi|flv|m4v|wmv)$/i;
/** Chemins des vidéos d'un glisser-déposer (les autres fichiers sont ignorés). */
export function droppedVideos(dataTransfer) {
  return [...((dataTransfer && dataTransfer.files) || [])]
    .map((f) => (api.pathForFile ? api.pathForFile(f) : null) || f.path || null)
    .filter((p) => p && VIDEO.test(p));
}

/** Glisser des fichiers au-dessus de Sklip : un voile « Lâche tes clips ici », et les vidéos lâchées → onFiles. */
export function useClipDrop(onFiles) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e) => [...((e.dataTransfer && e.dataTransfer.types) || [])].includes('Files');
    const enter = (e) => { if (hasFiles(e)) { depth += 1; setOver(true); } };
    const leave = (e) => { if (hasFiles(e)) { depth = Math.max(0, depth - 1); if (!depth) setOver(false); } };
    // Sans ça, Electron ouvrirait la vidéo lâchée à la place de Sklip.
    const overFn = (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } };
    const drop = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      const files = droppedVideos(e.dataTransfer);
      if (files.length) onFiles(files);
      else window.alert('Glisse des vidéos (mp4, mkv, mov…) pour faire un montage avec tes clips.');
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', overFn);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', overFn);
      window.removeEventListener('drop', drop);
    };
  }, [onFiles]);
  return over;
}

function Thumb({ file }) {
  const [src, setSrc] = useState(null);
  useEffect(() => { let alive = true; api.compilThumb(file).then((s) => alive && setSrc(s)).catch(() => {}); return () => { alive = false; }; }, [file]);
  return src ? <img className="dc-thumb" src={src} alt="" /> : <div className="dc-thumb empty">🎞️</div>;
}

const fmtDate = (ms) => new Date(ms).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const fmtDur = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const fmtSize = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} Go` : `${Math.max(1, Math.round(b / 1e6))} Mo`);

/**
 * La fenêtre : liste des clips (ordre modifiable), « meilleur passage » ou clips entiers, puis « Faire le montage ».
 * `incoming` : chemins glissés ou choisis à ajouter ; `onStart(files, best)` lance l'assemblage et l'analyse.
 */
export function DropClips({ incoming, onClose, onStart, appendTo = null }) {
  const [clips, setClips] = useState([]);
  const [reordered, setReordered] = useState(false);
  const [best, setBest] = useState(true);
  const add = async (paths) => {
    if (!paths || !paths.length) return;
    const info = await api.compilInspect(paths);
    setClips((list) => mergeClips(list, info, reordered));
  };
  useEffect(() => { add(incoming && incoming.files); }, [incoming]);   // eslint-disable-line react-hooks/exhaustive-deps
  const choose = async () => add(await api.openVideos());
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= clips.length) return;
    const next = clips.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setClips(next);
    setReordered(true);
  };
  const remove = (i) => setClips(clips.filter((_, k) => k !== i));
  return (
    <div className="modal-back" onPointerDown={onClose}>
      <div className="modal drop-clips" onPointerDown={(e) => e.stopPropagation()}>
        <h2>🎬 {appendTo ? 'Ajouter des clips' : 'Faire un montage avec mes clips'}</h2>
        <p className="note">Tes clips Medal, ShadowPlay, OBS… Sklip les met bout à bout, repère les kills et les rires, puis
          ouvre le montage dans l'éditeur (un morceau par clip). Tes fichiers ne sont ni déplacés ni modifiés.
          Deux clips qui contiennent le même passage ? Il n'est gardé qu'une fois.</p>
        <div className="dc-zone">
          <div>📥 <b>Glisse tes clips ici</b> (plusieurs d'un coup), ou</div>
          <button className="btn ghost sm" onClick={choose}>Choisir des clips…</button>
        </div>
        {clips.length > 0 && (
          <ol className="dc-list">
            {clips.map((c, i) => (
              <li key={c.path}>
                <span className="dc-num">{i + 1}</span>
                <Thumb file={c.path} />
                <div className="dc-name">
                  <div title={c.path}>{c.name}</div>
                  <div className="note">{c.duration ? `${fmtDur(c.duration)} · ` : ''}{fmtDate(c.mtime)} · {fmtSize(c.size)}
                    {c.ok === false && <span className="bad-txt"> · illisible : sera laissé de côté</span>}</div>
                </div>
                <button className="btn ghost sm" title="Monter plus tôt" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                <button className="btn ghost sm" title="Descendre" disabled={i === clips.length - 1} onClick={() => move(i, 1)}>↓</button>
                <button className="btn ghost sm" title="Retirer ce clip" onClick={() => remove(i)}>✕</button>
              </li>))}
          </ol>)}
        {clips.some((c) => c.duration) && (
          <div className="note dc-total">Total : <b>{fmtDur(clips.reduce((n, c) => n + (c.ok === false ? 0 : c.duration || 0), 0))}</b> de clips
            {best ? ' — le montage sera plus court (le meilleur passage de chacun)' : ' — le montage les garde en entier'}</div>)}
        <label className="check dc-best">
          <input type="checkbox" checked={best} onChange={(e) => setBest(e.target.checked)} />
          <span>Garder seulement le meilleur passage de chaque clip (kill, ace, rire…)
            <span className="note"> — décoché : les clips entiers. Tu pourras ajuster chaque morceau dans l'éditeur.</span></span>
        </label>
        <p className="note dc-music">🎵 Le son d'un clip Medal est déjà mélangé : si une musique passait (Spotify…), elle sera dans
          le montage et Sklip ne peut pas la couper. Pour TikTok / YouTube (droits d'auteur), mets ta musique en pause quand
          tu joues, ou règle Medal pour n'enregistrer que le son du jeu.</p>
        <div className="row modal-actions" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>Annuler</button>
          {appendTo && (
            <button className="btn ghost" disabled={!clips.length} onClick={() => onStart(clips.map((c) => c.path), best, 'new')}
              title="Un montage à part, avec seulement ces clips">Nouveau montage</button>)}
          <button className="btn" disabled={!clips.length} onClick={() => onStart(clips.map((c) => c.path), best, appendTo ? 'append' : 'new')}
            title={appendTo ? `Ajoutés à la fin de « ${appendTo.title} », tes retouches restent` : ''}>
            {appendTo ? `Ajouter à « ${appendTo.title} »` : 'Faire le montage'}{clips.length ? ` (${clips.length} clip${clips.length > 1 ? 's' : ''})` : ''}</button>
        </div>
      </div>
    </div>);
}

/** Voile affiché pendant qu'on glisse des fichiers au-dessus de Sklip. */
export function DropVeil() {
  return <div className="drop-veil"><div>📥 Lâche tes clips ici<div className="note">Sklip en fera un montage</div></div></div>;
}
