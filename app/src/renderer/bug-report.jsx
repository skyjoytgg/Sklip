// « Envoyer le rapport à Sky » (Sky 30/11 : « un bouton rapport de bug pour que tu le reçoives, analyses et
// corriges »). Le rapport (journaux, version, PC, sans mot de passe ni jeton) part par le mini-serveur Sklip ;
// sans connexion Twitch, il est créé sur le Bureau pour l'envoyer à la main.
import { useEffect, useState } from 'react';
import { api } from './api.js';

export function BugReportButton({ label = '📨 Envoyer le rapport à Sky', defaultNote = '' }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(defaultNote);
  const [st, setSt] = useState({ status: 'idle' });
  const send = async () => {
    setSt({ status: 'sending' });
    const r = await api.sendBugReport(note).catch((e) => ({ ok: false, reason: 'network', error: String(e) }));
    setSt({ status: r.ok ? 'sent' : 'failed', ...r });
  };
  if (st.status === 'sent') return <div className="note bug-ok">✓ Rapport envoyé à Sky. Merci ! Il regarde et corrige dès qu'il peut.</div>;
  if (st.status === 'failed') {
    return (
      <div className="note bug-fail">
        {st.reason === 'twitch' ? "Pas connecté à Twitch dans Sklip : le rapport n'a pas pu partir tout seul."
          : "Le rapport n'a pas pu partir (internet ?)."}
        {st.file ? <> Il est sur ton Bureau (<code>{st.file.split(/[\\/]/).pop()}</code>) : envoie-le à Sky sur Discord.</> : ''}
      </div>);
  }
  if (!open) return <button className="btn ghost sm" onClick={() => setOpen(true)}>{label}</button>;
  return (
    <div className="bug-form">
      <textarea rows={2} value={note} maxLength={1000} placeholder="Ce qui s'est passé (facultatif) : ce que tu faisais, ce qui a bloqué…"
        onChange={(e) => setNote(e.target.value)} />
      <div className="row">
        <button className="btn sm" disabled={st.status === 'sending'} onClick={send}>
          {st.status === 'sending' ? 'Envoi…' : 'Envoyer'}</button>
        <button className="btn ghost sm" onClick={() => setOpen(false)}>Annuler</button>
      </div>
      <div className="note">Le rapport contient les journaux de Sklip, la version et les infos du PC, <b>sans mot de passe ni
        jeton</b>. Il est effacé du serveur dès que Sky l'a reçu.</div>
    </div>);
}

/** Chez Sky : les rapports reçus de ses potes. */
export function ReceivedReports() {
  const [r, setR] = useState(null);
  useEffect(() => { (api.receivedReports ? api.receivedReports() : Promise.resolve(null)).then(setR).catch(() => {}); }, []);
  if (!r || (!r.mine && !r.files.length)) return null;
  return (
    <div className="row" style={{ marginTop: 6 }}>
      <button className="btn ghost sm" onClick={() => api.openReceivedReports()}>📥 Rapports reçus ({r.files.length})</button>
      <span className="note">{r.files.length ? `Dernier : ${r.files[0]}` : 'Aucun pour l’instant.'}</span>
    </div>);
}
