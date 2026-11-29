// Accueil : « Enregistrement » — voir d'un coup d'œil que ça enregistre bien (OBS + pistes captées par Sklip).
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { trackRows, verdict } from './recording-view.js';

const DOT = { ok: '✓', warn: '!', bad: '✕', info: 'i' };
const css = (level) => (level === 'bad' ? 'error' : level);
const size = (n) => (n >= 1e12 ? `${(n / 1e12).toFixed(1).replace('.', ',')} To` : `${Math.round(n / 1e9)} Go`);

export function RecordingCard({ setPage }) {
  const [st, setSt] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => api.recordingStatus().then((s) => alive && setSt(s)).catch(() => {});
    load();
    const t = setInterval(load, 1000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  if (!st) return null;
  const v = verdict(st);
  const rows = st.recording && st.capturing ? trackRows(st.capture) : [];
  return (
    <div className="pc-card rec-card">
      <div className="pc-head">
        <div>
          <h3>{st.recording && <span className="rec-dot" />}Enregistrement</h3>
          <div className={'pc-verdict l-' + css(v.level)}>{v.title}</div>
          {v.detail && <div className="note">{v.detail}</div>}
        </div>
        {st.recording && (
          <div className="rec-facts">
            <div><b>{st.markers}</b> marqueur{st.markers > 1 ? 's' : ''}</div>
            {st.scene && <div className="note">Scène : {st.scene.name}</div>}
            {st.free != null && <div className={'note' + (st.free < 10e9 ? ' bad' : '')}>{size(st.free)} libres</div>}
          </div>)}
      </div>
      {rows.length > 0 && (
        <div className="pc-rows" style={{ marginTop: 10 }}>
          {rows.map((r) => (
            <div key={r.id} className={'pc-row rec-row l-' + css(r.level)}>
              <span className="pc-dot">{DOT[r.level]}</span>
              <b>{r.label}</b>
              <span className="rec-meter"><i style={{ width: `${Math.round(r.meter * 100)}%` }} /></span>
              <span className="note">{r.text}{r.id === 'music' && r.level === 'ok' ? ' (coupée à l’export)' : ''}</span>
            </div>
          ))}
        </div>)}
      {st.recording && st.analysisMode !== 'manual' && (
        <div className="note" style={{ marginTop: 8 }}>Quand tu arrêtes l'enregistrement, Sklip analyse tout seul la vidéo.</div>)}
      {st.recording && st.analysisMode === 'manual' && setPage && (
        <div className="note" style={{ marginTop: 8 }}>Analyse en mode manuel : lance-la depuis « Lives » après l'enregistrement.</div>)}
    </div>
  );
}
