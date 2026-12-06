// « Mes potes » (Sky 06/12) : pseudo Discord ↔ pseudo Valorant, rempli une fois. Dans l'éditeur, une phrase dite sur
// Discord est reliée au pote, et Sklip met tout seul l'agent qu'il joue dans la partie (lu dans le tableau des joueurs).
// Le bot Discord dit qui parle : cette liste fait le lien avec le pseudo Valorant.
import { useEffect, useState } from 'react';
import { api } from './api.js';

export function PotesBlock({ settings, set }) {
  const saved = settings.potes || [];
  const [rows, setRows] = useState(saved.length ? saved : [{ discord: '', valorant: '' }]);
  // L'éditeur ajoute des potes appris (bot Discord) : relus à l'ouverture pour ne pas les écraser.
  useEffect(() => {
    api.getSettings().then((s) => { const p = (s && s.potes) || []; if (p.length) setRows(p); }).catch(() => {});
  }, []);
  const seen = Object.keys(settings.discordMates || {});        // pseudos Valorant déjà choisis pour Discord
  const [members, setMembers] = useState([]);                    // membres « Sklip » vus par le bot
  useEffect(() => { api.discordMembers().then((m) => setMembers(m || [])).catch(() => {}); }, []);
  const save = (next) => set({ potes: next.filter((r) => r.discord.trim() || r.valorant.trim())
    .map((r) => ({ discord: r.discord.trim(), valorant: r.valorant.trim(), ...(r.id ? { id: r.id } : {}) })) });
  const edit = (i, patch) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <div className="potes">
      <p className="note">Pour chaque pote : son pseudo Discord et son pseudo dans Valorant (celui affiché en jeu, sans le #).
        Quand il parle sur Discord, Sklip retrouve l'agent qu'il joue dans la partie pour le faire parler à l'écran.
        Avec le bot Discord, pas besoin de remplir : la première fois que tu choisis qui parle, Sklip le retient (🔗).</p>
      <datalist id="potes-vus">{seen.map((n) => <option key={n} value={n} />)}</datalist>
      <datalist id="potes-discord">{members.map((m) => <option key={m.user} value={m.name}>{m.user}</option>)}</datalist>
      <div className="potes-head note"><span>Pseudo Discord</span><span>Pseudo Valorant</span><span /></div>
      {rows.map((r, i) => (
        <div key={i} className="potes-row">
          <input value={r.discord} placeholder="ex. Goomsi" list="potes-discord" title={r.id ? 'Retenu grâce au bot Discord' : undefined}
            className={r.id ? 'learned' : undefined} onChange={(e) => edit(i, { discord: e.target.value })}
            onBlur={() => save(rows)} />
          <input value={r.valorant} placeholder="ex. goomsii" list="potes-vus" onChange={(e) => edit(i, { valorant: e.target.value })}
            onBlur={() => save(rows)} />
          <button className="link" title="Enlever ce pote" onClick={() => { const next = rows.filter((_, k) => k !== i); setRows(next); save(next); }}>✕</button>
        </div>))}
      <button className="btn ghost sm" onClick={() => setRows([...rows, { discord: '', valorant: '' }])}>+ Ajouter un pote</button>
    </div>);
}
