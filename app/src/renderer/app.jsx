import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api.js';
import { Editor } from './editor.jsx';
import { Clips } from './clips.jsx';
import { TOUR_VERSION } from './tour.jsx';
import { THEMES, MODES, durationLabel } from './constants.js';
import { ThemeDurations, durationsSummary } from './durations.jsx';
import { TwitchBlock } from './twitch-block.jsx';
import { Onboarding, PcTest } from './onboarding.jsx';
import { FriendsBlock } from './friends-block.jsx';
import { PotesBlock } from './potes-block.jsx';
import { DiscordBotBlock } from './discord-bot-block.jsx';
import { BotTuto, unseenNews, allNewsSeen } from './news.jsx';
import { LiveJournalCard } from './live-journal.jsx';
import { PrecheckCard } from './precheck.jsx';
import { RecordingCard } from './recording-card.jsx';
import { LivesPage } from './lives.jsx';
import { SceneTypes } from './scene-types.jsx';
import { BugReportButton, ReceivedReports } from './bug-report.jsx';
import { percent, remaining } from './analysis-progress.js';
import { DropClips, DropVeil, useClipDrop } from './drop-clips.jsx';

/** Rafraîchit l'affichage toutes les `ms` (temps restant qui défile). */
function useTick(on, ms = 10000) {
  const [, set] = useState(0);
  useEffect(() => { if (!on) return undefined; const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t); }, [on]);
}

/**
 * Bouton « Mettre à jour » (Sky, 30/11 : « un bouton mettre à jour qui s'affiche uniquement si une mise à jour est
 * disponible »). Sklip demande à GitHub au lancement puis toutes les 2 h s'il y a une version plus récente
 * (updater.js) et la télécharge en fond ; le bouton apparaît dans la barre de gauche dès qu'elle est prête.
 * Sans clic, elle s'installe quand on ferme Sklip.
 */
function UpdateButton({ analysis = {} }) {
  const [st, setSt] = useState({ status: 'idle' });
  useEffect(() => { api.updateState().then(setSt).catch(() => {}); return api.onUpdateState(setSt); }, []);
  if (st.status === 'downloading') {
    return <div className="pill update-dl" title="Nouvelle version en téléchargement">⬇️ Mise à jour… {st.percent ? `${st.percent} %` : ''}</div>;
  }
  if (st.status !== 'ready') return null;
  const go = () => {
    const msg = analysis.running
      ? `Installer Sklip v${st.version} ? Une analyse est en cours : Sklip redémarre et la reprend là où elle en était.`
      : `Installer Sklip v${st.version} ? Sklip va redémarrer (une dizaine de secondes).`;
    if (window.confirm(msg)) api.updateInstall();
  };
  return (
    <button className="btn update-btn" onClick={go} title={`Nouvelle version prête : v${st.version}`}>
      ⬆️ Mettre à jour<span className="note">v{st.version}</span>
    </button>);
}

/** « 🔄 Rechercher une mise à jour » (Sky 30/11) : demande à GitHub tout de suite, au lieu d'attendre 2 h. */
function UpdateCheck({ compact }) {
  const [st, setSt] = useState({ status: 'idle' });
  const look = async () => {
    setSt({ status: 'checking' });
    const r = await (api.updateCheck ? api.updateCheck() : Promise.resolve({ result: 'offline' })).catch(() => ({ result: 'offline' }));
    setSt({ status: r.result, version: r.version });
  };
  const msg = {
    checking: 'Recherche…',
    latest: '✓ Tu as la dernière version.',
    downloading: `Nouvelle version v${st.version} trouvée : elle se télécharge. Le bouton « Mettre à jour » apparaîtra à gauche.`,
    ready: `v${st.version} est prête : clique sur « ⬆️ Mettre à jour » en bas à gauche.`,
    offline: 'Impossible de joindre GitHub (internet ?). Réessaie dans un moment.',
  }[st.status];
  return (
    <span className="update-check">
      <button className={compact ? 'link' : 'btn ghost sm'} disabled={st.status === 'checking'} onClick={look}>🔄 Rechercher une mise à jour</button>
      {msg && <span className={'note' + (st.status === 'latest' ? ' bug-ok' : st.status === 'offline' ? ' bug-fail' : '')}>{msg}</span>}
    </span>);
}

function Sidebar({ page, setPage, obs, analysis = {} }) {
  useTick(analysis.running);
  const [mk, setMk] = useState(null);
  useEffect(() => api.onMarker((m) => { setMk(m); setTimeout(() => setMk((x) => (x === m ? { ...m, old: true } : x)), 3000); }), []);
  // Pastille sur « Réglages » : un pote t'a ajouté, ou attend ta réaction.
  const [friendNews, setFriendNews] = useState(0);
  useEffect(() => {
    const load = () => Promise.all([api.friendsInvites ? api.friendsInvites() : [], api.friendsPending()])
      .then(([a, b]) => setFriendNews((a || []).length + (b || []).length)).catch(() => {});
    load();
    const off = api.onFriendsEvent(load);
    const t = setInterval(load, 60000);
    return () => { if (off) off(); clearInterval(t); };
  }, [page]);
  const items = [['accueil', 'Accueil'], ['lives', 'Lives'], ['montage', 'Montage'], ['clips', 'Clips'], ['historique', 'Historique'], ['reglages', 'Réglages']];
  return (
    <aside className="side">
      <div className="logo">Sk<span>lip</span></div>
      {items.map(([id, label]) => (
        <button key={id} className={'nav' + (page === id ? ' on' : '')} onClick={() => setPage(id)}>{label}
          {id === 'reglages' && friendNews > 0 && <span className="nav-badge" title="Tes potes t'attendent (Réglages → Amis)">{friendNews}</span>}</button>
      ))}
      <div className="grow" />
      <UpdateButton analysis={analysis} />
      <div className="pill"><span className={'dot' + (obs.connected ? ' ok' : '')} />OBS {obs.connected ? 'connecté' : 'non connecté'}</div>
      <div className="pill"><span className={'dot' + (obs.streaming ? ' live' : '')} />{obs.streaming ? 'En live' : 'Hors live'}</div>
      {analysis.running && (
        <button className="pill analysis-pill" title="Voir l'analyse sur l'accueil" onClick={() => setPage('accueil')}>
          <span className={'dot' + (analysis.paused ? '' : ' busy')} />Analyse {percent(analysis)}
          <span className="mini-bar"><span style={{ width: percent(analysis).replace(' ', '') }} /></span>
          <span className="note">{remaining(analysis)}</span>
        </button>)}
      {mk && <div className={'pill' + (mk.old ? '' : ' flash')}>📍 {mk.counted ? `${mk.total} marqueur${mk.total > 1 ? 's' : ''}` : "Marqueur ignoré (pas d'enregistrement)"}</div>}
    </aside>
  );
}

function Accueil({ settings, setSettings, obs, analysis, openSession, setPage, onClips }) {
  const [job, setJob] = useState(null);
  const [error, setError] = useState(null);
  const [version, setVersion] = useState('');
  useEffect(() => { api.appVersion().then(setVersion).catch(() => {}); }, []);
  useEffect(() => api.onEngineProgress((p) => p.command === 'analyze' && setJob((j) => j && ({ ...j, ...p }))), []);
  const themes = settings.themes || [];
  const toggle = async (id) => {
    const next = themes.includes(id) ? themes.filter((t) => t !== id) : [...themes, id];
    setSettings(await api.updateSettings({ themes: next }));
  };
  const analyse = async () => {
    const video = await api.openVideo();
    if (!video) return;
    setError(null);
    setJob({ message: 'Préparation…', fraction: 0, video, startedAt: Date.now() });
    try {
      const r = await api.analyzeVideo(video);
      openSession(r.folder);
    } catch (e) { if (!/annulée|relancée/.test(String(e.message || e))) setError(String(e.message || e)); }
    setJob(null);
  };
  // « Annuler » : ce qui a été lu est perdu (le dossier commencé est retiré), l'enregistrement OBS ne bouge pas.
  const cancel = async () => {
    if (!window.confirm("Annuler l'analyse en cours ? Ce qui est déjà lu sera perdu (ta vidéo, elle, ne bouge pas).")) return;
    await api.analysisCancel();
  };
  const resume = async () => {
    setError(null);
    try {
      const r = await api.analysisResume();
      if (r && r.folder) openSession(r.folder);
    } catch (e) { if (!/annulée|relancée/.test(String(e.message || e))) setError(String(e.message || e)); }
  };
  const drop = async () => {
    if (!window.confirm("Abandonner cette analyse ? Ce qui est déjà lu sera perdu (ta vidéo, elle, ne bouge pas).")) return;
    await api.analysisDropInterrupted();
  };
  const stopped = !analysis.running && analysis.interrupted;
  const running = analysis.running || job;
  useTick(!!running);
  return (
    <>
      <h1>Salut 👋{version && <span className="version-tag" title="Version de Sklip installée. Quand une nouvelle version est prête, le bouton « Mettre à jour » apparaît à gauche.">v{version}</span>}<UpdateCheck compact /></h1>
      <p className="sub">Sklip observe OBS sans jamais modifier tes réglages, et monte tes meilleurs moments.</p>
      <div className="cards">
        <div className="card"><h3>OBS</h3><div className="big">{obs.connected ? 'Connecté' : 'En attente'}</div>
          <div className="note">{obs.recording ? 'Enregistrement en cours' : "Pas d'enregistrement en cours"}</div></div>
        <div className="card"><h3>Analyse</h3><div className="big">{MODES[settings.analysisMode]}</div>
          <div className="note">Modifiable dans les réglages</div></div>
        <div className="card"><h3>Durée des montages</h3><div className="big sm">{durationsSummary(settings) || '—'}</div>
          <div className="note">{(settings.formats || []).join(' · ').replace('9x16', '9:16').replace('16x9', '16:9')}</div></div>
      </div>
      <RecordingCard setPage={setPage} />
      <h3 style={{ margin: '0 0 4px' }}>Thèmes à monter</h3>
      <div className="themes">
        {THEMES.map((t) => (
          <button key={t.id} className={'chip' + (themes.includes(t.id) ? ' on' : '')} onClick={() => toggle(t.id)}>{t.label}</button>
        ))}
        <button className="chip">+ Thème perso</button>
      </div>
      <div className="row">
        <button className="btn" onClick={analyse} disabled={!!running}>Analyser une vidéo…</button>
        <button className="btn ghost" onClick={onClips} title="Tes clips Medal, ShadowPlay, OBS… mis bout à bout en un montage">🎬 Montage avec mes clips…</button>
        {settings.lastSessionFolder && <button className="btn ghost" onClick={() => openSession(settings.lastSessionFolder)}>Ouvrir le dernier stream</button>}
      </div>
      <p className="note">Après un live, Sklip analyse tout seul ton enregistrement OBS (sauf en mode manuel). Une VOD Twitch téléchargée s'ouvre avec « Analyser une vidéo ».
        Tes clips Medal (ou autres) : glisse-les n'importe où dans Sklip.</p>
      {stopped && (
        <div className="card interrupted" style={{ marginTop: 20 }}>
          <div><b>{stopped.failed ? 'Analyse échouée' : 'Analyse interrompue'}</b> — {stopped.title || 'ta vidéo'}</div>
          <div className="note">{stopped.failed
            ? <>Erreur : {stopped.failed}. En la relançant, ce qui est déjà fait n'est pas refait, et le chat Twitch, les marqueurs et les pistes audio du live sont gardés.</>
            : "Sklip a été fermé (ou s'est arrêté) pendant l'analyse. En la reprenant, ce qui est déjà fait n'est pas refait."}</div>
          {stopped.stoppedAt && (
            <div className="note stopped-at">Arrêtée à l'étape : <b>{stopped.stoppedAt.label}</b>
              {stopped.stoppedAt.tries > 1 ? ` (${stopped.stoppedAt.tries}e essai)` : ''}.{' '}
              {stopped.stoppedAt.willSkip
                ? 'Elle a déjà bloqué plusieurs fois : à la reprise, Sklip la saute et finit sans elle.'
                : stopped.stoppedAt.tries > 1 ? 'Si ça bloque encore au même endroit, envoie le rapport à Sky.' : ''}
            </div>)}
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn" onClick={resume}>{stopped.failed ? "Relancer l'analyse" : "Reprendre l'analyse"}</button>
            <button className="btn ghost" onClick={drop}>Abandonner</button>
          </div>
        </div>
      )}
      {running && (
        <div className="card" style={{ marginTop: 20 }}>
          <div className="row nowrap" style={{ justifyContent: 'space-between' }}>
            <div><b>{analysis.paused ? 'Analyse en pause' : 'Analyse en cours'}</b>{analysis.title ? ` — ${analysis.title}` : ''}</div>
            {analysis.running && <button className="btn ghost sm" onClick={cancel} title="Arrête l'analyse (ta vidéo ne bouge pas)">Annuler</button>}
          </div>
          <div className="row nowrap" style={{ justifyContent: 'space-between' }}>
            <div className="note">{(job && job.message) || analysis.message || 'Lecture de la vidéo…'}</div>
            <div className="note"><b>{percent(job || analysis)}</b>{remaining({ running: true, ...(job || analysis) }) ? ` · ${remaining({ running: true, ...(job || analysis) })}` : ''}</div>
          </div>
          <div className={'bar' + (analysis.paused ? ' paused' : '')}><div style={{ width: `${Math.round(((job && job.fraction) || analysis.fraction || 0) * 100)}%` }} /></div>
          {analysis.stalled && (
            <div className="bad stalled" style={{ marginTop: 8 }}>⚠️ L'analyse n'avance plus depuis 20 minutes : elle est peut-être bloquée.
              <div className="row" style={{ marginTop: 8 }}>
                {!(analysis.span && analysis.span[1] < 1) && (
                  <button className="btn sm" onClick={() => api.analysisRestart()}
                    title="Arrête le moteur et reprend l'analyse là où elle en était">Arrêter et relancer</button>)}
                <button className="btn ghost sm" onClick={cancel}>Annuler</button>
                <BugReportButton defaultNote="L'analyse n'avançait plus (bloquée)." />
              </div></div>)}
          {analysis.paused
            ? <div className="note">⏸ En pause pendant ton enregistrement, pour garder le PC pour ton jeu et OBS. Elle reprend toute seule quand tu arrêtes l'enregistrement.</div>
            : <div className="note">Tu peux continuer à utiliser ton PC : Sklip tourne en priorité basse.</div>}
          {analysis.queue && analysis.queue.length > 0 && (
            <div className="note">Ensuite : {analysis.queue.join(', ')} (analysé{analysis.queue.length > 1 ? 's' : ''} juste après, tout seul).</div>)}
        </div>
      )}
      {error && <div className="bad" style={{ marginTop: 12 }}>L'analyse a échoué : {error}
        <div style={{ marginTop: 8 }}><BugReportButton defaultNote="L'analyse a échoué." /></div></div>}
      <PrecheckCard />
      <LiveJournalCard onOpenLives={() => setPage('lives')} />
    </>
  );
}

function Historique({ openSession }) {
  const [streams, setStreams] = useState([]);
  useEffect(() => { api.listStreams().then(setStreams); }, []);
  return (
    <>
      <h1>Historique</h1>
      <p className="sub">Tes streams passés, leurs stats et leurs montages.</p>
      {streams.length === 0 ? <div className="banner">Aucun stream pour l'instant. Ils apparaîtront ici après ton prochain live.</div> : (
        <table>
          <thead><tr><th>Stream</th><th>Kills</th><th>Aces</th><th>Raids</th><th>Peak</th><th /></tr></thead>
          <tbody>{streams.map((s) => (
            <tr key={s.name}>
              <td><b>{s.title || s.name}</b><div className="note">{s.name.slice(0, 10)}</div></td>
              <td>{s.stats?.kills ?? '—'}</td><td>{s.stats?.aces ?? '—'}</td>
              <td>{s.stats?.raids?.length ?? '—'}</td><td>{s.stats?.peak_viewers ?? '—'}</td>
              <td><div className="row nowrap">
                {s.hasSession && <button className="btn sm" onClick={() => openSession(s.folder)}>Monter</button>}
                <button className="btn ghost sm" onClick={() => api.openFolder(s.folder)}>Dossier</button></div></td>
            </tr>))}
          </tbody>
        </table>)}
    </>
  );
}

// Habitudes de montage apprises (style-model.js) : ce que Sklip a retenu, et un bouton pour tout oublier.
function LearnStyle({ settings, set }) {
  const [prof, setProf] = useState(null);
  useEffect(() => { if (api.styleGet) api.styleGet().then(setProf).catch(() => setProf(null)); }, []);
  const lines = prof ? habitLines(prof) : [];
  return (
    <div>
      <input type="checkbox" checked={settings.learnStyle !== false} onChange={(e) => set({ learnStyle: e.target.checked })} />
      <div className="note">Sklip regarde ce que tu changes dans tes montages (début / fin des clips, clips retirés, mise en page,
        teaser, volumes) et propose les suivants comme tu les aimes. Il faut 3 montages retouchés pour qu'une habitude compte.</div>
      {prof && <div className="habits">
        <div className="note">{prof.montages ? `${prof.montages} montage(s) retouché(s) observé(s)` : "Rien appris pour l'instant."}</div>
        {lines.map((l) => <div key={l} className="habit">✨ {l}</div>)}
        {prof.montages > 0 && <button className="btn ghost sm" onClick={async () => setProf(await api.styleReset())}>Oublier mes habitudes</button>}
      </div>}
    </div>);
}

const HABIT_TYPES = { kill: 'Kills', multikill: 'Multi-kills', ace: 'Aces', clutch: 'Clutchs', laugh: 'Rires', scream: 'Cris',
  funny_death: 'Morts drôles', chat_spike: 'Pics de chat', raid: 'Raids', viewer_peak: 'Peaks', viewer_clip: 'Clips viewers',
  marker: 'Marqueurs', victory: 'Victoires', defeat: 'Défaites', rr: 'RR', clutch_mate: 'Clutchs (mate)', ace_mate: 'Aces (mate)', team_ace: 'Aces d’équipe', flawless: 'Sans faute', thrifty: 'Économes', };
const HABIT_LAYOUTS = { cam_top: 'cam en haut', cam_bottom: 'cam en bas', game_only: 'jeu seul', cam_full: 'cam en grand' };

function habitLines(prof) {
  const out = [];
  for (const [k, t] of Object.entries(prof.types || {})) {
    if (t.n < 3) continue;
    const name = HABIT_TYPES[k] || k;
    if (t.removedRate >= 0.7) { out.push(`${name} : tu les retires presque toujours`); continue; }
    const bits = [];
    if (Math.abs(t.dStart) >= 1) bits.push(`${Math.abs(Math.round(t.dStart))} s ${t.dStart < 0 ? 'de plus' : 'de moins'} avant`);
    if (Math.abs(t.dEnd) >= 1) bits.push(`${Math.abs(Math.round(t.dEnd))} s ${t.dEnd > 0 ? 'de plus' : 'de moins'} après`);
    if (t.layout) bits.push(HABIT_LAYOUTS[t.layout] || t.layout);
    if (bits.length) out.push(`${name} : ${bits.join(', ')}`);
  }
  if (prof.teaser === false) out.push('Pas de teaser au début');
  if (prof.subtitles === false) out.push('Pas de sous-titres');
  return out;
}

const size = (n) => (n >= 1e12 ? `${(n / 1e12).toFixed(1).replace('.', ',')} To` : `${Math.round(n / 1e9)} Go`);
const ipcMessage = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** Réglages → disque où Sklip range ses fichiers (pistes audio du live, lives analysés, montages). */
function StorageBlock() {
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.storageInfo().then(setInfo).catch(() => {}); }, []);
  if (!info) return <div className="note">…</div>;
  const cur = (info.root || '').slice(0, 1).toUpperCase();
  const drive = info.drives.find((d) => d.letter === cur);
  const choose = async (c) => {
    setErr(''); setBusy(true);
    try { setInfo(await api.storageChoose(c)); } catch (e) { setErr(ipcMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div>
      <div className="drives">
        {info.drives.map((d) => (
          <button key={d.letter} className={'drive' + (cur === d.letter ? ' on' : '')} disabled={busy || info.recording}
            onClick={() => cur !== d.letter && choose(d.root)} title={`${size(d.free)} libres sur ${size(d.total)}`}>
            <b>{d.letter}:</b><span>{size(d.free)} libres</span>
            <i><em style={{ width: `${Math.round(100 * (1 - d.free / d.total))}%` }} /></i>
          </button>))}
        <button className="btn ghost sm" disabled={busy || info.recording} onClick={() => choose('browse')}>Autre dossier…</button>
      </div>
      <div className="note">Dossier : <code>{info.root}</code>{info.isDefault ? ' (par défaut)' : ''}. Sklip y range les pistes audio
        enregistrées pendant le live, tes lives analysés et tes montages. Ton enregistrement OBS reste là où OBS le met : Sklip ne
        change jamais les réglages d'OBS.</div>
      {drive && drive.free < 30e9 && <div className="note bad">Plus que {size(drive.free)} sur ce disque : un live de 3 h prend
        environ 5 Go de pistes audio. Choisis un disque avec plus de place.</div>}
      {info.old.length > 0 && <div className="note">Tes lives d'avant restent dans Sklip, là où ils étaient : {info.old.join(', ')}.</div>}
      {info.recording && <div className="note">Pendant un live, le disque ne change pas : tu pourras le changer après.</div>}
      {err && <div className="bad">{err}</div>}
      <CompilCopies />
    </div>);
}

/** Copies de tes clips déposés (Montage avec mes clips) : place prise, et ménage des montages déjà exportés. */
function CompilCopies() {
  const mo = (n) => (n < 1e9 ? `${Math.max(1, Math.round(n / 1e6))} Mo` : `${(n / 1e9).toFixed(1).replace('.', ',')} Go`);
  const [c, setC] = useState(null);
  const [done, setDone] = useState(null);
  useEffect(() => { api.compilCopies().then(setC).catch(() => {}); }, []);
  if (!c || !c.items.length) return null;
  const freeable = c.items.filter((x) => x.exported || x.orphan);
  const free = freeable.reduce((n, x) => n + x.size, 0);
  const clean = async () => {
    if (!window.confirm(`Supprimer ${freeable.length} copie(s) (${mo(free)}) ?

Ce sont les copies assemblées des montages « Mes clips » déjà exportés : tes vidéos exportées et tes clips Medal d'origine ne bougent pas, mais tu ne pourras plus retoucher ces montages.`)) return;
    const r = await api.compilCleanup();
    setDone(r);
    setC(r);
  };
  return (
    <div className="note compil-copies">
      📼 Copies de tes clips déposés (« Montage avec mes clips ») : <b>{mo(c.total)}</b> ({c.items.length} montage{c.items.length > 1 ? 's' : ''}).
      {free > 0 && <button className="btn ghost sm" onClick={clean} title="Seulement les montages déjà exportés (et les copies qui ne servent plus)">
        Libérer {mo(free)}</button>}
      {done && <span className="bug-ok"> ✓ {mo(done.freed)} libérés</span>}
    </div>);
}

function Reglages({ settings, setSettings }) {
  const set = async (patch) => setSettings(await api.updateSettings(patch));
  const [report, setReport] = useState(null);
  const [hotkeyOk, setHotkeyOk] = useState(null);
  useEffect(() => { api.markerHotkeyOk().then(setHotkeyOk); }, []);
  return (
    <>
      <h1>Réglages</h1>
      <TwitchBlock />
      <FriendsBlock settings={settings} set={set} />
      <h3 id="bot-discord">Bot Discord</h3>
      <DiscordBotBlock />
      <h3>Mes potes (Discord ↔ Valorant)</h3>
      <PotesBlock settings={settings} set={set} />
      <h3>Test du PC</h3>
      <p className="note">Mesure si ton PC peut faire les clips pendant le live sans laguer. Le mieux : avec OBS et Valorant ouverts.</p>
      <PcTest settings={settings} setSettings={setSettings} compact />
      <div className="field"><label>Mise à jour</label>
        <div className="row"><UpdateCheck /></div></div>
      <div className="field"><label>Tutoriel</label>
        <div className="row">
          <button className="btn ghost sm" onClick={() => set({ firstRunDone: false, editorTourDone: false })}>Relancer le tuto</button>
          <span className="note">Réglages du début + bulles guidées dans l'éditeur.</span></div></div>
      <div className="field"><label>Un problème ?</label><div>
        <BugReportButton />
        <div className="row" style={{ marginTop: 6 }}>
          <button className="link" onClick={async () => setReport(await api.bugReport())}>Créer le rapport sur le Bureau</button>
          <button className="link" onClick={() => api.openLogs()}>Ouvrir le dossier du journal</button>
          {report && <span className="note">Rapport créé : {report}</span>}</div>
        <ReceivedReports /></div></div>
      <div className="banner">Sklip ne modifie jamais OBS : ni scènes, ni sources, ni pistes, ni format d'enregistrement.</div>
      <div className="field"><label>Adresse obs-websocket</label>
        <input defaultValue={settings.obs.url} onBlur={(e) => set({ obs: { url: e.target.value } })} /></div>
      <div className="field"><label>Mot de passe obs-websocket</label>
        <input type="password" defaultValue={settings.obs.password} onBlur={(e) => set({ obs: { password: e.target.value } })} /></div>
      <div className="field"><label>Tes scènes OBS</label>
        <SceneTypes settings={settings} set={set} /></div>
      <div className="field"><label>Enregistrer tout seul pendant le live</label>
        <div><input type="checkbox" checked={settings.obs.autoRecord} onChange={(e) => set({ obs: { autoRecord: e.target.checked } })} />
          <div className="note">Quand tu cliques « Démarrer le streaming » dans OBS, Sklip appuie sur « Démarrer l'enregistrement »
            (avec tes réglages OBS), et l'arrête à la fin du live. Un enregistrement lancé par toi n'est jamais arrêté.</div></div></div>
      <div className="field"><label>Déclenchement de l'analyse</label>
        <select value={settings.analysisMode} onChange={(e) => set({ analysisMode: e.target.value })}>
          {Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div className="field"><label>Durée des montages (par thème)</label>
        <ThemeDurations settings={settings} set={set} /></div>
      <div className="field"><label>Apprendre de mes montages</label>
        <LearnStyle settings={settings} set={set} /></div>
      <div className="field"><label>Exporter tout seul à la fin du live</label>
        <div><input type="checkbox" checked={!!settings.autoExport} onChange={(e) => set({ autoExport: e.target.checked })} />
          <div className="note">Après l'analyse, Sklip exporte chaque montage (tous tes thèmes, tous tes formats) dans le dossier
            du live : tu n'as plus qu'à poster. Tu peux toujours les ouvrir dans Montage pour les retoucher et réexporter.</div></div></div>
      <div className="field"><label>Musique libre de droits</label>
        <div><input type="checkbox" checked={!!(settings.music && settings.music.on)} onChange={(e) => set({ music: { on: e.target.checked } })} />
          <div className="note">Ajoute une musique libre de droits à tes nouveaux montages (postable sur TikTok et YouTube). Sklip la choisit
            selon la durée : une seule si elle est assez longue, sinon plusieurs enchaînées. Elle baisse quand tu parles.</div>
          <button className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => api.openMusicFolder()}>📁 Ouvrir « Mes musiques »</button></div></div>
      <div className="field"><label>Capturer les pistes séparées (jeu, micro, Discord, musique)</label>
        <div><input type="checkbox" checked={settings.audio.captureEnabled} onChange={(e) => set({ audio: { captureEnabled: e.target.checked } })} />
          <div className="note">Enregistrés par Sklip à part, puis calés automatiquement sur ta vidéo OBS.</div></div></div>
      <div className="field"><label>Raccourci marqueur</label>
        <div>
          <div className="row">
            <input defaultValue={settings.markerHotkey} style={{ width: 140 }}
              onBlur={async (e) => { await set({ markerHotkey: e.target.value.trim() }); setHotkeyOk(await api.markerHotkeyOk()); }} />
            {hotkeyOk === false && <span className="bad">Raccourci impossible (invalide ou déjà pris par un autre logiciel)</span>}
          </div>
          <div className="note">Pendant le live, appuie dessus après un moment marrant : Sklip le gardera à coup sûr. Exemples : F9, Ctrl+Shift+M.
            Attention, le jeu ne reçoit plus cette touche.</div>
          <div className="note"><b>Stream Deck</b> : ajoute une touche « Raccourci clavier » qui envoie {settings.markerHotkey || 'F9'},
            ou une touche « Site web » (cocher « GET en arrière-plan ») vers <code>http://127.0.0.1:47811/marker</code>.</div>
        </div></div>
      <div className="field"><label>Disque de Sklip</label>
        <StorageBlock /></div>
      <div className="field"><label>Garder les fichiers de travail</label>
        <div className="row"><input type="number" min="1" max="90" defaultValue={settings.retentionDays}
          onBlur={(e) => set({ retentionDays: Number(e.target.value) })} style={{ width: 80 }} /> jours
          <span className="note">Ton enregistrement OBS d'origine n'est jamais supprimé.</span></div></div>
    </>
  );
}

function NoSession({ settings, openSession, setPage, onClips }) {
  return (
    <div style={{ padding: '28px 34px' }}>
      <h1>Montage</h1>
      <p className="sub">Aucun stream ouvert pour l'instant.</p>
      <div className="row">
        {settings.lastSessionFolder && <button className="btn" onClick={() => openSession(settings.lastSessionFolder)}>Ouvrir le dernier stream</button>}
        <button className="btn ghost" onClick={() => setPage('accueil')}>Analyser une vidéo</button>
      </div>
      <button className="dc-zone big" onClick={onClips}>
        <div>🎬 <b>Montage avec mes clips</b></div>
        <div className="note">Glisse ici tes clips Medal, ShadowPlay, OBS… (plusieurs d'un coup) ou clique pour les choisir.</div>
      </button>
    </div>);
}

function App() {
  const [page, setPage] = useState('accueil');
  const [settings, setSettings] = useState(null);
  const [news, setNews] = useState(null);   // nouveautés à montrer (seulement à ceux qui utilisaient déjà Sklip)
  const [obs, setObs] = useState({ connected: false, streaming: false, recording: false });
  const [session, setSession] = useState(null);
  const sessionRef = useRef(null);
  sessionRef.current = session;
  const [analysis, setAnalysis] = useState({ running: false });
  const [ready, setReady] = useState(null);     // montages prêts après un live
  // Clips déposés (Medal…, Sky 07/12) : glissés n'importe où dans Sklip → fenêtre « Faire un montage avec mes clips ».
  const [dropIn, setDropIn] = useState(null);   // { files } : fenêtre ouverte (files = clips à ajouter)
  const onDropped = useCallback((files) => setDropIn({ files }), []);
  const dragging = useClipDrop(onDropped);
  const openClips = () => setDropIn({ files: [] });
  const pageRef = useRef(page);
  pageRef.current = page;
  // Un montage « Mes clips » est ouvert dans l'éditeur : les clips glissés peuvent s'y ajouter (Sky 08/12).
  const appendTo = page === 'montage' && session && session.parts ? { folder: session.stream.folder, title: session.stream.title } : null;
  const startCompil = async (files, best, mode = 'new') => {
    const target = mode === 'append' ? appendTo : null;
    setDropIn(null);
    setPage('accueil');                          // l'avancement s'affiche sur l'accueil, comme une analyse
    try {
      const r = target ? await api.compilAppend(target.folder, files, best) : await api.compilStart(files, best);
      if (target && r && r.folder) { await openSession(r.folder, 'compil'); return; }
      // Prêt : ouvert dans l'éditeur, sauf si tu es en train de monter autre chose (la bannière « prêts » le propose).
      if (r && r.folder && pageRef.current !== 'montage') await openSession(r.folder, 'compil');
    } catch (e) {
      if (!/annulée|relancée/.test(String(e.message || e))) window.alert(`Le montage avec tes clips a échoué : ${e.message || e}`);
    }
  };
  const openSession = async (folder, theme) => {
    const s = await api.editorSession(folder, theme);
    if (s) { setSession({ ...s, folderKey: folder, opened: Date.now() }); setPage('montage'); }
  };
  useEffect(() => {
    api.getSettings().then((s) => {
      setSettings(s);
      if (s && s.firstRunDone) setNews(unseenNews(s));
      else api.updateSettings({ newsSeen: allNewsSeen() }).catch(() => {});   // nouvel utilisateur : déjà à jour
    });
    api.analysisStatus().then(setAnalysis);
    api.obsCurrent().then((s) => s && setObs((o) => ({ ...o, ...s })));
    const offs = [
      api.onAnalysisState((s) => setAnalysis(s)),
      api.onEngineProgress((p) => (p.command === 'analyze' || p.command === 'assemble') && setAnalysis((a) => (a.running ? { ...a, ...p } : a))),
      api.onAnalysisDone((d) => { setReady(d); api.getSettings().then(setSettings); }),
      // Ancien live mis à jour en arrière-plan (rires / cris, Discord) : la liste des moments et les clips proposés
      // changent, le montage en cours non.
      api.onSessionRefreshed(async (d) => {
        const norm = (x) => String(x || '').replace(/\\/g, '/').toLowerCase();
        const cur = sessionRef.current;
        if (!cur || norm(cur.stream && cur.stream.folder) !== norm(d.folder)) return;
        const s = await api.editorSession(cur.folderKey, cur.theme).catch(() => null);
        if (!s) return;
        setSession((c) => (c && c.theme === cur.theme && norm(c.stream.folder) === norm(d.folder)
          ? { ...c, moments: s.moments, clips: s.clips, discordSpeech: s.discordSpeech, refreshed: d } : c));
      }),
      api.onObsStatus((s) => setObs((o) => ({ ...o, ...s }))),
      api.onObsState((s) => setObs((o) => ({ ...o, ...s }))),
      api.onObsEvent((e) => {
        if (e.type === 'streamStarted') setObs((o) => ({ ...o, streaming: true }));
        if (e.type === 'streamStopped') setObs((o) => ({ ...o, streaming: false }));
      }),
    ];
    return () => offs.forEach((off) => off && off());
  }, []);
  if (!settings) return null;
  if (!settings.firstRunDone) {
    return <Onboarding settings={settings} setSettings={setSettings} obs={obs} onDone={() => setPage('accueil')} />;
  }
  return (
    <div className="app">
      <Sidebar page={page} setPage={setPage} obs={obs} analysis={analysis} />
      {dragging && <DropVeil />}
      {dropIn && <DropClips incoming={dropIn} onClose={() => setDropIn(null)} onStart={startCompil} appendTo={appendTo} />}
      {news && news.includes('bot-discord') && (() => {
        const close = async () => { setNews([]); setSettings(await api.updateSettings({ newsSeen: allNewsSeen() })); };
        return <BotTuto onClose={close} onSetup={() => {
          close(); setPage('reglages');
          setTimeout(() => { const el = document.getElementById('bot-discord'); if (el) el.scrollIntoView({ block: 'start' }); }, 80);
        }} />;
      })()}
      <main className={page === 'montage' ? 'full' : ''}>
        {page === 'clips' && <Clips setPage={setPage} />}
        {page === 'montage' && !session && <NoSession settings={settings} openSession={openSession} setPage={setPage} onClips={openClips} />}
        {page === 'montage' && session && <Editor key={`${session.stream.folder}|${session.theme}|${session.target}|${session.opened || 0}`} session={session} onBack={() => setPage('accueil')} onClips={openClips}
          onTheme={(th) => openSession(session.folderKey, th)}
          onRetarget={async (secs) => {
            try {
              const s = await api.sessionRetarget(session.folderKey, session.theme, secs);
              if (s) setSession({ ...s, folderKey: session.folderKey });
            } catch (e) { window.alert(`Impossible de refaire le montage : ${e.message || e}`); }
          }}
          showTour={!settings.editorTourDone || (settings.editorTourVersion || 1) < TOUR_VERSION}
          tourSeen={settings.editorTourDone ? settings.editorTourVersion || 1 : 0}
          onTourDone={async () => setSettings(await api.updateSettings({ editorTourDone: true, editorTourVersion: TOUR_VERSION }))} />}
        {ready && page !== 'montage' && (
          <div className="ready">🎬 <b>Tes montages sont prêts</b> — {ready.title} ({ready.stats?.kills ?? 0} kills)
            <button className="btn sm" onClick={() => { openSession(ready.folder); setReady(null); }}>Ouvrir l'éditeur</button>
            <button className="link" onClick={() => setReady(null)}>Plus tard</button></div>)}
        {page === 'accueil' && <Accueil settings={settings} setSettings={setSettings} obs={obs} analysis={analysis} openSession={openSession} setPage={setPage} onClips={openClips} />}
        {page === 'lives' && <LivesPage openSession={openSession} />}
        {page === 'historique' && <Historique openSession={openSession} />}
        {page === 'reglages' && <Reglages settings={settings} setSettings={setSettings} />}
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
