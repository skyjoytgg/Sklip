import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CamEditor, CamCrop, camStatus } from './cam-editor.jsx';
import { BufferedVideo } from './buffered-video.jsx';
import * as M from './editor-model.js';
import * as FX from './effects-model.js';
import * as ADV from './advanced-model.js';
import { AdvancedPanel, FreeTexts, GhostFrame } from './advanced-panel.jsx';
import { freeTextImage } from './free-text.js';
import * as S from './style-model.js';
import { MOMENT_INFO } from './demo-data.js';
import { api } from './api.js';
import { Tour, EDITOR_TOUR, tourSteps } from './tour.jsx';
import { THEMES, OTHER_THEMES, durationLabel } from './constants.js';
import { overlapNote } from './compil-model.js';
import { chatBubbleImage, userColor } from './chat-bubble.js';
import { CapcutButton } from './clips.jsx';
import { voiceTextImage } from './voice-card.js';

const THEME_LABELS = Object.fromEntries([...THEMES, ...OTHER_THEMES].map((t) => [t.id, t.label]));

const info = (t) => MOMENT_INFO[t] || { label: t, color: '#8a8a99' };
// Nom d'un moment dans la frise et la liste. Fins de partie classée (Sky 26/11) : « win », « loose », « rr+15 ».
const momentLabel = (m) => (m.type === 'rr' && m.meta?.rr != null ? `rr${m.meta.rr > 0 ? '+' : ''}${m.meta.rr}` : info(m.type).label);
const mainMoment = (clip) => [...(clip.moments || [])].sort((a, b) => (b.score || 0) - (a.score || 0))[0];

function initProject(session) {
  const p0 = initProject0(session);
  return session.deaths ? { ...p0, deaths: session.deaths } : p0;     // pas de zoom quand le streamer meurt (effets)
}

function initProject0(session) {
  // Montage déjà retouché (sauvegardé dans le dossier du stream) : on le reprend tel quel.
  if (session.project && session.project.clips) {
    const saved = M.dropBrokenSubs({ ...M.createProject({}), ...session.project });
    // Clips ajoutés depuis (« Montage avec mes clips » → Ajouter) : à la fin du montage retouché.
    const grown = session.parts ? M.appendParts(saved, session.parts, session.clips, session.moments, session.stream.duration) : saved;
    return M.attachReactions(grown, session.reactions);
  }
  const clips = session.clips.map((c) => ({
    ...c, moments: session.moments.filter((m) => m.t >= c.start && m.t <= c.end),
  }));
  // Nouveau montage : ajusté aux habitudes du streamer (s'il en a), puis teaser au début, enlevable d'un clic.
  const bgm = (session.previous && session.previous.bgm) || session.bgm || undefined;   // musique libre (Réglages)
  const styled = S.applyStyle(M.createProject({ clips, streamDuration: session.stream.duration, fmt: '9x16', bgm }), session.style);
  // Clips déposés (Medal…) : où est chaque clip, pour qu'un morceau ne déborde jamais sur le voisin.
  const parts = session.parts ? session.parts.map(({ name, start, end }) => ({ name, start, end })) : undefined;
  const p = { ...styled.project, learned: styled.changes, ...(parts ? { parts } : {}) };
  // Vidéo YouTube : 16:9, commence par le Just Chatting (pas de teaser), sous-titres coupés (Sky 28/11).
  if (M.isLongTheme(session.theme)) return M.attachReactions(M.carryChoices(M.asYoutube(p, session.theme), session.previous), session.reactions);
  // Montage refait (durée changée, réanalyse) : tes choix de l'ancien montage sont repris.
  // Rythme rapide (Sky 07/12) : passages calmes enlevés, après le teaser (qui garde ainsi tous les kills du moment),
  // sauf si le streamer l'a coupé sur l'ancien montage de ce thème ou presque toujours.
  // Bords calés sur les phrases après la durée et les habitudes (qui les redéplacent) : pas de clip coupé en pleine phrase.
  const teased = S.wantsTeaser(session.style) ? M.setTeaser(M.fitEdges(p, session.speech)) : M.fitEdges(p, session.speech);
  const fastOff = (session.previous && session.previous.fastOff) || !S.wantsFast(session.style);
  const fast = fastOff ? { ...teased, fastOff: true } : M.tightenProject(teased, session.speech, session.discordSpeech);
  const q = M.carryChoices(fast, session.previous);
  return M.attachReactions(q, session.reactions);
}

const videoUrl = (v) => (!v ? null : /^https?:/.test(v) ? v : `file:///${v}`);      // http : aperçu de démo seulement

// ---------- Lecture (aperçu) ----------
const EDITOR_DURATIONS = [30, 60, 180, 300];      // menu « Durée » à côté du thème (Sky 26/11)

function usePlayer(project) {
  const [t, setT] = useState(0);          // temps dans le montage
  const [playing, setPlaying] = useState(false);
  const total = M.totalDuration(project);
  const last = useRef(null);
  const stallRef = useRef(null);          // la vidéo de l'aperçu attend ses images : le chrono l'attend aussi
  useEffect(() => {
    if (!playing) return undefined;
    let raf;
    const step = (now) => {
      const dt = last.current != null ? (now - last.current) / 1000 : 0;
      last.current = now;
      if (dt > 0 && !(stallRef.current && stallRef.current())) {
        setT((x) => {
          const nx = x + dt;
          if (nx >= total) { setPlaying(false); return total; }
          return nx;
        });
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); last.current = null; };
  }, [playing, total]);
  useEffect(() => { if (t > total) setT(total); }, [total]);
  const offsets = M.clipOffsets(project);
  let idx = offsets.findIndex((o, i) => t >= o && t < o + ADV.outDur(project.clips[i]));
  if (idx < 0) idx = project.clips.length - 1;
  const out = idx >= 0 ? t - offsets[idx] : 0;                                    // temps final dans le clip
  const local = idx >= 0 ? out * ADV.speedOf(project.clips[idx]) : 0;             // temps du stream depuis son début
  return { t, setT, out, playing, setPlaying: (v) => { if (v && t >= total) setT(0); setPlaying(v); }, idx, local, total, stallRef };
}

/** La webcam du pote dans l'aperçu : incrustée dans un coin, ou en plein écran pendant le plan de coupe. */
function FriendPreview({ clip, t, playing, vertical, rate = 1 }) {
  const ref = useRef(null);
  const fr = M.friendAt(clip, t);
  useEffect(() => {
    const v = ref.current;
    if (!v || !fr) return;
    if (Math.abs(v.currentTime - fr.u) > 0.3) v.currentTime = fr.u;
    if (v.playbackRate !== rate) v.playbackRate = rate;
    if (playing && v.paused) v.play().catch(() => {});
    if (!playing && !v.paused) v.pause();
  });
  if (!fr) return null;
  const pos = clip.friend.pos || (vertical ? 'tr' : 'br');
  const top = vertical && clip.layout === 'cam_top' ? 35 : 2;
  const style = fr.full ? {} : {
    [pos[0] === 't' ? 'top' : 'bottom']: pos[0] === 't' ? `${top}%` : '2%', [pos[1] === 'r' ? 'right' : 'left']: '3%',
  };
  return (
    <div className={'pv-friend' + (fr.full ? ' full' : '')} style={style}>
      <video ref={ref} src={`file:///${clip.friend.file}`} muted />
      {!fr.full && <span>{clip.friend.name}</span>}
    </div>
  );
}

/** Bulle d'un message du chat dans l'aperçu : la même image que celle posée sur la vidéo à l'export. */
function ChatBubbleView({ b, fmt, layout }) {
  const img = chatBubbleImage(b, M.chatWidth(fmt));
  const pl = M.chatPlacement(fmt, layout, img.h);
  const [W, H] = fmt === '9x16' ? [1080, 1920] : [1920, 1080];
  return <img className="pv-chat" src={img.url} alt="" style={{ left: `${(pl.x / W) * 100}%`, top: `${(pl.y / H) * 100}%`, width: `${(pl.w / W) * 100}%` }} />;
}

/** Messages autour du clip : cocher = bulle sur la vidéo. Deux listes (Sky 27/11 : « je ne trouve pas où cocher
 * le pd de l'ennemi ») : `source` = 'live' (chat Twitch ; ceux que tu lis à voix haute sont cochés tout seuls)
 * ou 'game' (chat écrit dans Valorant, lu dans l'image). */
function ChatPicker({ project, setProject, clip, chat, now, gameBusy, source = 'live' }) {
  const game = source === 'game';
  const near = game ? [...M.gameChatNear(clip)].sort((a, b) => a.t - b.t) : M.chatNear(chat, clip).slice(0, 40).sort((a, b) => b.t - a.t);
  if (game) {
    if (gameBusy && clip.gameChat == null) return <div className="note">Lecture du chat du jeu…</div>;
    if (!near.length) return <div className="note">Personne n'a écrit dans le chat de Valorant pendant ce clip (ou Sklip ne l'a pas vu).</div>;
  } else {
    if (!chat.length) return <div className="note">Pendant tes lives (Twitch connecté), Sklip garde les messages du chat : ceux que tu lis à voix haute
      s'affichent tout seuls, et tu pourras en ajouter ici.</div>;
    if (!near.length) return <div className="note">Aucun message dans le chat Twitch pendant ce clip ni juste avant.</div>;
  }
  return (
    <div className="chatpick">
      {near.map((m) => {
        const shown = (clip.chat || []).find((b) => b.t === m.t && b.user === m.user && b.text === m.text);
        const ago = clip.start - m.t;
        return (
          <div key={`${m.t}-${m.user}`} className={'chatrow' + (shown ? ' on' : '')}>
            <label className="check">
              <input type="checkbox" checked={!!shown} onChange={() => setProject(M.toggleChat(project, clip.id, m))} />
              <span><b style={{ color: m.game ? m.color : userColor(m.user, m.color) }}>{m.user}</b> : {m.text}</span>
            </label>
            <div className="note">
              {m.game && <span className={'gtag ' + m.team}>{m.team === 'ally' ? 'allié' : 'ennemi'}</span>}
              {ago > 0 ? `${Math.round(ago)} s avant le clip` : `pendant le clip (${M.fmtTime(m.t - clip.start)})`}
              {shown && shown.auto ? ' · lu par toi' : ''}
              {shown && <button className="link" onClick={() => setProject(M.moveChat(project, clip.id, m, now))}>Afficher à partir d'ici</button>}
            </div>
          </div>);
      })}
    </div>
  );
}

/** Réplique d'un coéquipier dans l'aperçu : son agent en grand (il glisse depuis la droite) + le texte façon BD. */
function VoiceView({ v, fmt, layout, portrait }) {
  const [W, H] = fmt === '9x16' ? [1080, 1920] : [1920, 1080];
  const ratio = portrait && portrait.width ? portrait.height / portrait.width : 1.6;
  const pl = M.voicePlacement(fmt, layout, ratio);
  const txt = voiceTextImage(v.text, pl.text.w);
  const box = (r) => ({ left: `${(r.x / W) * 100}%`, top: `${(r.y / H) * 100}%`, width: `${(r.w / W) * 100}%` });
  return (
    <>
      {portrait && <img className="pv-agent" src={`file:///${portrait.file}`} alt={v.name} style={box(pl.agent)} />}
      <img className="pv-voice" src={txt.url} alt="" style={box(pl.text)} />
    </>
  );
}

/** Un time code modifiable (« 0:03.4 ») : validé avec Entrée ou en quittant le champ ; illisible → remis comme avant. */
function ClockField({ value, onCommit, title }) {
  const [text, setText] = useState(M.fmtClock(value));
  useEffect(() => setText(M.fmtClock(value)), [value]);
  const commit = () => {
    const s = M.parseClock(text);
    if (s === null) setText(M.fmtClock(value));
    else if (Math.abs(s - value) > 0.04) onCommit(s);
    else setText(M.fmtClock(value));
  };
  return <input className="clock" value={text} title={title} onChange={(e) => setText(e.target.value)} onBlur={commit}
    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(M.fmtClock(value)); e.currentTarget.blur(); } }} />;
}

/**
 * Quand la réplique s'affiche, en temps du clip (Sky 30/11 : « mettre un time code pour que ce soit plus précis ») :
 * à taper, ou « ⏱ » pour prendre l'instant où est la vidéo.
 */
function VoiceTimes({ clip, v, now, onChange }) {
  const shown = M.voiceShown(clip, v);
  const a = shown.start - clip.start;
  const b = shown.end - clip.start;
  const here = Math.max(0, Math.min(clip.end, now) - clip.start);
  const inClip = now >= clip.start && now <= clip.end;
  return (
    <div className="voicetimes">
      <span className="note">Affichée de</span>
      <ClockField value={a} title="Début (temps dans le clip, ex. 0:03.4)" onCommit={(s) => onChange({ from: s })} />
      <button className="link" disabled={!inClip} title="Commencer à l'instant où est la vidéo" onClick={() => onChange({ from: here })}>⏱</button>
      <span className="note">à</span>
      <ClockField value={b} title="Fin (temps dans le clip)" onCommit={(s) => onChange({ to: s })} />
      <button className="link" disabled={!inClip} title="Finir à l'instant où est la vidéo" onClick={() => onChange({ to: here })}>⏱</button>
      {v.manual && <span className="note">· réglé à la main</span>}
    </div>);
}

/**
 * Effets du clip (Sky 30/11) : ceux posés tout seuls sur les kills, aces, clutchs… et ceux ajoutés à la main, avec
 * leur time code et leur force. En bas : quels effets Sklip pose tout seul (zoom, tremblement, flash de base ;
 * zoom lent, glitch, noir et blanc, vignette à cocher), retenus pour les prochains montages.
 */
function EffectsPanel({ project, setProject, clip, now, speech }) {
  const fx = FX.fxOf(project);
  const list = FX.clipEffects(project, clip, speech);
  const [kind, setKind] = useState('zoom');
  const setAuto = (k, on) => {
    const auto = { ...fx.auto, [k]: on };
    setProject(FX.setFx(project, { auto, on: true }));
    api.updateSettings({ effectsAuto: auto }).catch(() => {});
  };
  return (
    <div className="fxpanel">
      {!fx.on && <div className="note">Effets coupés sur toute la vidéo. <button className="link" onClick={() => setProject(FX.setFx(project, { on: true }))}>Les remettre</button></div>}
      {fx.on && !list.length && <div className="note">Pas d'effet dans ce clip.</div>}
      {list.map((e) => {
        const info = FX.EFFECTS[e.type];
        return (
          <div key={e.id} className="fxrow">
            <div className="row nowrap">
              <span className="fx-name" title={info.help}>{info.icon} {info.name}</span>
              <span className="note">{e.auto ? 'auto' : 'à la main'}</span>
              <select value={e.power || 2} title="Force" onChange={(ev) => setProject(FX.editEffect(project, clip, e, { power: Number(ev.target.value) }))}>
                {FX.POWERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <button className="link" onClick={() => setProject(FX.removeEffect(project, e))}>Retirer</button>
            </div>
            <div className="voicetimes">
              <span className="note">De</span>
              <ClockField value={e.start - clip.start} title="Début (temps dans le clip)" onCommit={(s) => setProject(FX.editEffect(project, clip, e, { from: s }))} />
              <span className="note">à</span>
              <ClockField value={e.end - clip.start} title="Fin (temps dans le clip)" onCommit={(s) => setProject(FX.editEffect(project, clip, e, { to: s }))} />
            </div>
          </div>);
      })}
      <div className="row nowrap" style={{ marginTop: 6 }}>
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          {Object.entries(FX.EFFECTS).map(([k, e]) => <option key={k} value={k}>{e.icon} {e.name}</option>)}
        </select>
        <button className="btn ghost sm" title="À l'endroit de la barre rouge (touches : Z zoom, S tremblement, F flash)"
          onClick={() => setProject(FX.addEffect(project, clip, kind, now))}>+ Ajouter ici</button>
      </div>
      <details className="fx-auto">
        <summary>Effets posés tout seuls</summary>
        {Object.entries(FX.EFFECTS).map(([k, e]) => (
          <label key={k} className="check" title={e.help}>
            <input type="checkbox" checked={!!fx.auto[k]} onChange={(ev) => setAuto(k, ev.target.checked)} /> {e.icon} {e.name}
            <span className="note"> — {e.help}</span>
          </label>))}
      </details>
    </div>);
}

/** Répliques des coéquipiers (vocal du jeu) : cocher = l'agent et sa phrase s'affichent sur la vidéo. */
function VoicePicker({ project, setProject, clip, agents, now, team: rawTeam = [], potes = [], mates = {}, onMate = () => {}, onLearn = () => {} }) {
  const voices = clip.voices || [];
  const team = M.rankTeam(rawTeam, mates);                 // les potes de Discord habituels en premier
  const guess = M.discordGuess(rawTeam, mates);
  // Un coéquipier choisi par son pseudo : l'agent qu'il joue dans cette partie est mis tout seul (Sky 28/11).
  const pick = (i, value) => {
    if (value.startsWith('p:')) {
      const p = team.find((x) => x.name === value.slice(2));
      if (p) {
        if (voices[i] && voices[i].src === 'discord') {
          onMate(p.name);                                                  // retenu pour les prochaines phrases
          // Le bot savait qui parlait : ce compte Discord = ce pseudo en jeu, retenu dans « Mes potes ».
          if (voices[i].speaker_id) onLearn({ id: voices[i].speaker_id, discord: voices[i].speaker, valorant: p.name });
        }
        return setProject(M.setVoice(project, clip.id, i, { agent: p.agent, name: p.agentName, who: p.name }));
      }
    }
    const a = agents.find((x) => x.uuid === value);
    setProject(M.setVoice(project, clip.id, i, { agent: a ? a.uuid : null, name: a ? a.name : '?', who: null }));
  };
  return (
    <div className="voicepick">
      {!voices.length && <div className="note">Personne n'a parlé dans le vocal du jeu pendant ce clip (ou Sklip ne l'a pas vu).
        Tu peux quand même faire parler un agent :</div>}
      {voices.map((v, i) => (
        <div key={i} className={'voicerow' + (v.on ? ' on' : '')}>
          <div className="row nowrap">
            <input type="checkbox" checked={!!v.on} title="Afficher sur la vidéo"
              onChange={(e) => setProject(M.setVoice(project, clip.id, i, { on: e.target.checked }))} />
            <select value={(() => { const w = M.whoSays(team, v); return w && team.some((p) => p.name === w && p.agent === v.agent) ? `p:${w}` : v.agent || ''; })()}
              onChange={(e) => pick(i, e.target.value)} title="Choisis le pote : Sklip met l'agent qu'il jouait dans cette partie">
              {!agents.some((a) => a.uuid === v.agent) && !team.some((p) => p.agent === v.agent) && <option value={v.agent || ''}>{v.agent ? v.name || 'Agent ?' : 'Qui parle ?'}</option>}
              {team.length > 0 && <optgroup label="Dans cette partie">
                {team.map((p) => <option key={p.name} value={`p:${p.name}`}>{p.name} — {p.agentName}{p.discord ? ` (Discord : ${p.discord})` : ''}</option>)}
              </optgroup>}
              <optgroup label="Tous les agents">
                {agents.map((a) => <option key={a.uuid} value={a.uuid}>{a.name}</option>)}
              </optgroup>
            </select>
            <span className="note" title={v.speaker ? 'Le bot Discord Sklip a vu qui parlait' : undefined}>
              {v.src === 'discord' ? (v.speaker ? `Discord · ${v.speaker}` : 'Discord') : v.auto ? 'entendu' : ''}</span>
            {v.src === 'discord' && !v.agent && v.speaker && !M.speakerMate(team, v) && (M.poteOfSpeaker(potes, v)
              ? <span className="note" title="Il parle sur Discord mais n'est pas dans ta partie (il regarde, joue ailleurs…) : choisis un agent si tu veux le faire parler">
                  (ne joue pas dans cette partie)</span>
              : <span className="note" title="Choisis-le une fois dans la liste : Sklip le retient pour les prochaines fois">
                  (choisis qui c'est : Sklip le retiendra)</span>)}
            {v.src === 'discord' && !v.agent && !v.speaker && guess && (
              <button className="link" title={guess.discord ? `${guess.discord} (Discord) joue ${guess.name} en ${guess.agentName} dans cette partie` : 'Le pote que tu choisis le plus souvent pour Discord'}
                onClick={() => pick(i, `p:${guess.name}`)}>C'est {guess.discord || guess.name} ?</button>)}
            <button className="link" onClick={() => setProject(M.removeVoice(project, clip.id, i))}>Retirer</button>
          </div>
          <VoiceTimes clip={clip} v={v} now={now}
            onChange={(t) => setProject(M.setVoiceTimes(project, clip.id, i, t))} />
          <input className="voicetext" value={v.text} placeholder="Ce que dit l'agent…"
            onChange={(e) => setProject(M.setVoice(project, clip.id, i, { text: e.target.value }))} />
        </div>))}
      <button className="btn ghost sm" disabled={!agents.length}
        onClick={() => {
          const p = team[0];                    // d'abord le premier coéquipier de la partie, avec son agent
          const np = M.addVoice(project, clip.id, now, p ? { uuid: p.agent, name: p.agentName } : agents[0]);
          if (!p) return setProject(np);
          const c = np.clips.find((x) => x.id === clip.id);
          const k = c.voices.findIndex((v) => !v.auto && v.agent === p.agent && !v.text && !v.who);
          setProject(k >= 0 ? M.setVoice(np, clip.id, k, { who: p.name }) : np);
        }}>+ Faire parler un pote ici</button>
      {!agents.length && <div className="note">Liste des agents indisponible (pas de connexion internet ?).</div>}
    </div>
  );
}

/** Liste déroulante à côté de « Moments détectés » : cocher les types de moments à afficher (Sky 02/12). */
function TypeFilter({ moments, off, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  const counts = new Map();
  for (const m of moments) counts.set(m.type, (counts.get(m.type) || 0) + 1);
  const types = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
  const shown = types.filter((t) => !off.includes(t)).length;
  if (types.length < 2) return null;
  return (
    <div className="tfilter" ref={ref}>
      <button className={'btn ghost sm' + (shown < types.length ? ' on' : '')} onClick={() => setOpen(!open)}
        title="Choisir les types de moments affichés dans la liste">
        Types {shown < types.length ? `${shown}/${types.length}` : ''} ▾</button>
      {open && (
        <div className="tfilter-menu">
          <div className="row nowrap tfilter-all">
            <button className="link" onClick={() => onChange([])}>Tout cocher</button>
            <button className="link" onClick={() => onChange(types)}>Tout décocher</button>
          </div>
          <div className="tfilter-list">
            {types.map((t) => (
              <label key={t} className="tfilter-item">
                <input type="checkbox" className="mcheck" checked={!off.includes(t)}
                  onChange={(e) => onChange(e.target.checked ? off.filter((x) => x !== t) : [...off, t])} />
                <span className="mdot" style={{ background: info(t).color }} />
                <span className="grow">{info(t).label}</span>
                <span className="note">{counts.get(t)}</span>
              </label>))}
          </div>
        </div>)}
    </div>);
}

// Bruitages entendus dans l'aperçu (Sky 07/12), les mêmes fichiers qu'à l'export (moteur : commande « sfx »).
let sfxFilesOnce = null;
function useSfxPreview(project, player) {
  const [files, setFiles] = useState(null);
  const last = useRef({ idx: -1, local: 0 });
  useEffect(() => { (sfxFilesOnce || (sfxFilesOnce = api.sfxFiles().catch(() => null))).then(setFiles); }, []);
  const list = useMemo(() => M.sfxForClips(project), [project]);
  useEffect(() => {
    const prev = last.current;
    last.current = { idx: player.idx, local: player.local };
    if (!files || !player.playing) return;
    const fresh = prev.idx !== player.idx;
    if (fresh ? player.local > 0.4 : (player.local < prev.local || player.local - prev.local > 0.5)) return;   // saut
    const from = fresh ? -1 : prev.local;
    for (const s of list[player.idx] || []) {
      if (!(s.t > from && s.t <= player.local + 0.02) || !files[s.kind]) continue;
      const a = new Audio(`file:///${String(files[s.kind]).replace(/\\/g, '/')}`);
      a.volume = Math.min(1, (M.SFX_GAIN[s.kind] || 0.6) * (s.volume ?? 1));
      if (s.from) a.currentTime = s.from;
      a.play().catch(() => {});
    }
  }, [player.idx, player.local, player.playing, files, list]);
}

function Preview({ project, player, videoSrc, cam, camManual = false, portraits = {}, needPortrait = () => {}, speech = null, adv = null }) {
  useSfxPreview(project, player);
  const clip = project.clips[player.idx];
  const rate = ADV.speedOf(clip);
  const frameRef = useRef(null);
  // Transitions : mêmes formules qu'à l'export (advanced.py).
  const cards = useMemo(() => (project.youtube ? M.ytCards(project) : null), [project]);
  const tr = ADV.transitionAt(project, player.idx, player.out, cards);
  const px = (frameRef.current ? frameRef.current.clientWidth : 300) / (project.fmt === '9x16' ? 1080 : 1920);
  const trStyle = tr.scale !== 1 || tr.shift || tr.blur ? {
    transform: `translateX(${(tr.shift * 100).toFixed(2)}%) scale(${tr.scale.toFixed(4)})`, filter: tr.blur ? `blur(${(tr.blur * px).toFixed(1)}px)` : undefined } : undefined;
  // Débuts des clips suivants : préparés à l'avance, pour couper sans temps de chargement (teaser surtout).
  const upcoming = project.clips.slice(player.idx + 1, player.idx + 3).map((c) => c.start);
  const vertical = project.fmt === '9x16';
  const mm = clip && mainMoment(clip);
  const showText = project.texts.enabled && mm;
  const theCam = clip ? M.clipCam(clip, cam, camManual) : cam;
  // Sans webcam, pas de case « CAM » vide : le jeu prend tout l'écran (comme à l'export).
  const layout = clip ? M.shownLayout(clip, cam, camManual) : (cam ? 'cam_top' : 'game_only');
  const camBox = videoSrc && theCam && clip
    ? <CamCrop src={videoSrc} cam={theCam} time={clip.start + player.local} playing={player.playing} upcoming={upcoming} rate={rate} boxRatio={1080 / 640} />
    : <div className="pv-cam">CAM</div>;
  const camFull = vertical && layout === 'cam_full';
  // Effets (zoom, tremblement, flash…) : mêmes formules qu'à l'export, appliqués à l'image du jeu.
  const fx = clip ? FX.fxState(FX.clipEffects(project, clip, speech), clip.start + player.local) : null;
  // Zoom / cadrage à la main (images clés) : appliqué avant les effets, comme à l'export.
  const kv = clip ? ADV.shownView(ADV.viewAt(clip, clip.start + player.local)) : null;
  const keyT = kv && kv.zoom > 1.0005 ? ` scale(${kv.zoom.toFixed(4)}) translate(${((0.5 - kv.x) * 100).toFixed(3)}%, ${((0.5 - kv.y) * 100).toFixed(3)}%)` : '';
  const fxOn = fx && (fx.zoom !== 1 || fx.gray || fx.glitch);
  const fxStyle = fxOn || keyT ? {
    transform: (fxOn ? `translate(${(fx.dx * 100).toFixed(2)}%, ${(fx.dy * 100).toFixed(2)}%) scale(${fx.zoom.toFixed(4)})` : '') + keyT || undefined,
    filter: !fxOn ? undefined : [fx.gray ? 'grayscale(1)' : '', fx.glitch ? `drop-shadow(${fx.glitch * 2}px 0 0 rgba(255,0,60,.65)) drop-shadow(-${fx.glitch * 2}px 0 0 rgba(0,220,255,.65))` : '']
      .join(' ').trim() || undefined,
  } : undefined;
  const fxLayers = fx && (fx.flash > 0 || fx.vignette > 0) ? (
    <>
      {fx.vignette > 0 && <div className="pv-fx-vignette" style={{ opacity: 0.35 + fx.vignette * 0.2 }} />}
      {fx.flash > 0 && <div className="pv-fx-flash" style={{ opacity: fx.flash }} />}
    </>) : null;
  const gameBox = (
    <div className="pv-game" style={{ '--c': mm ? info(mm.type).color : '#333' }}>
      {videoSrc && clip ? <div className="bv" style={fxStyle}><BufferedVideo src={videoSrc} time={clip.start + player.local} playing={player.playing}
        upcoming={upcoming} rate={rate} muted={false} stallRef={player.stallRef} /></div> : (
        <span className="pv-noclip" style={fxStyle}>{clip ? `${mm ? momentLabel(mm) : 'Clip'} · ${M.fmtTime(clip.start + player.local)}` : 'Aucun clip'}</span>
      )}
      {fxLayers}
    </div>
  );
  return (
    <div className={'preview ' + (vertical ? 'v' : 'h')}>
      <div className="pv-frame" ref={frameRef}>
       <div className="pv-trans" style={trStyle}>
        {vertical && layout === 'cam_top' && camBox}
        {camFull && (videoSrc && theCam && clip
          ? <div className="pv-keyed" style={fxStyle}><CamCrop src={videoSrc} cam={theCam} time={clip.start + player.local} playing={player.playing} upcoming={upcoming} rate={rate} boxRatio={1080 / 1920} full focus={clip.focus} /></div>
          : <div className="pv-cam full">CAM EN GRAND</div>)}
        {camFull ? <div className="pv-hidden">{gameBox}</div> : gameBox}
        {vertical && layout === 'cam_bottom' && camBox}
        {!vertical && !videoSrc && <div className="pv-cam pv-cam-corner">CAM</div>}
        {showText && !M.hookCovers(project, player.idx, player.local) && mm.type === 'ace' && project.texts.ace && <div className="pv-text big">ACE</div>}
        {showText && !M.hookCovers(project, player.idx, player.local) && ['multikill', 'kill'].includes(mm.type) && project.texts.killCounter && (
          <div className="pv-text">{mm.meta?.count ? `${mm.meta.count} KILLS` : 'KILL'}{mm.meta?.knives?.length ? <><br />AU COUTEAU</> : null}</div>)}
        {showText && ['clutch_mate', 'ace_mate'].includes(mm.type) && project.texts.mates !== false && (
          <div className="pv-text">{M.mateText(mm)}</div>)}
        {clip && clip.friend && <FriendPreview clip={clip} t={clip.start + player.local} playing={player.playing} vertical={vertical} rate={rate} />}
        {clip && !M.hookCovers(project, player.idx, player.local) && (() => {
          const v = M.voiceAt(clip, clip.start + player.local);
          if (!v) return null;
          if (!(v.agent in portraits)) needPortrait(v.agent);
          return <VoiceView v={v} fmt={project.fmt} layout={layout} portrait={portraits[v.agent]} />;
        })()}
        {clip && !M.hookCovers(project, player.idx, player.local) && M.chatAt(clip, clip.start + player.local).map((b) => (
          <ChatBubbleView key={`${b.t}-${b.user}`} b={b} fmt={project.fmt} layout={layout} />))}
        {project.texts.enabled && project.texts.pseudo && <div className="pv-pseudo">{project.texts.pseudo}</div>}
        {project.texts.subtitles && clip && !clip.teaser && !M.muteSubs(clip).some(([a, b]) => player.local > a - 0.1 && player.local < b + 0.1) && (() => {
          const st = M.subtitleAt(clip, clip.start + player.local);
          if (!st) return null;
          const style = M.subStyleOf(project);
          // Comme à l'export : 3 mots au plus à l'écran (« Un mot à la fois » : le mot prononcé seul).
          const from = style === 'mot' ? Math.max(0, st.current) : Math.max(0, st.current) - (Math.max(0, st.current) % 3);
          const shown = st.words.slice(from, style === 'mot' ? from + 1 : from + 3);
          return <div className={`pv-sub st-${style}` + (vertical ? '' : ' h')}>{shown.map((w, i) => (
            <span key={`${from}-${i}`} className={from + i === st.current ? 'on' + (style === 'mot' && M.wordRank(clip, clip.start + player.local) % 2 ? ' alt' : '') : ''}>{w.toUpperCase()} </span>))}</div>;
        })()}
        {(() => {
          const hook = M.hookOf(project);
          const at = player.t;
          return hook && at < M.HOOK_DUR ? <div className={'pv-hook' + (vertical ? '' : ' h')}>{hook.toUpperCase()}</div> : null;
        })()}
        {clip && <FreeTexts project={project} clip={clip} t={clip.start + player.local} adv={adv} frameRef={frameRef} />}
       </div>
       <GhostFrame project={project} player={player} opacity={tr.ghost} cards={cards} frameRef={frameRef} />
       {tr.black > 0 && <div className="pv-fx-flash" style={{ background: '#000', opacity: tr.black }} />}
       {tr.white > 0 && <div className="pv-fx-flash" style={{ opacity: tr.white }} />}
      </div>
    </div>
  );
}

// ---------- Montage TikTok (Sky 07/12 : « attirer l'attention des gens qui regardent sur TikTok ») ----------
function TiktokPanel({ project, setProject, speech, discordSpeech }) {
  const hook = project.hook || {};
  const on = hook.on !== false;
  const auto = M.autoHook(project);
  return (
    <>
      <h3 style={{ marginTop: 26 }}>Montage TikTok</h3>
      <label className="check"><input type="checkbox" checked={on}
        onChange={(e) => setProject({ ...project, hook: { ...hook, on: e.target.checked } })} /> Titre accroche au début ({String(M.HOOK_DUR).replace('.', ',')} s)</label>
      {on && (
        <div className="row" style={{ gap: 6, margin: '4px 0 8px 24px' }}>
          <input className="hook-input" value={hook.text ?? auto} maxLength={40} aria-label="Texte du titre accroche"
            onChange={(e) => setProject({ ...project, hook: { ...hook, on: true, text: e.target.value } })} />
          {hook.text != null && hook.text !== auto && (
            <button className="link" title={`Revenir à « ${auto} »`} onClick={() => setProject({ ...project, hook: { ...hook, text: null } })}>Auto</button>)}
        </div>)}
      {on && (
        <div className="row hook-ideas">
          {M.hookIdeas(project).filter((x) => x !== (hook.text ?? auto)).map((x) => (
            <button key={x} className="btn ghost sm" title="Prendre ce titre"
              onClick={() => setProject({ ...project, hook: { ...hook, on: true, text: x === auto ? null : x } })}>{x}</button>))}
        </div>)}
      <label className="check"><input type="checkbox" checked={project.sfx === true}
        onChange={(e) => setProject({ ...project, sfx: e.target.checked })} /> Bruitage « boum » sur les gros kills (ace, multi-kill, clutch)</label>
      {project.sfx === true && (
        <div className="row sub-styles" role="radiogroup" aria-label="Volume des bruitages">
          {M.SFX_LEVELS.map(([id, label]) => {
            const cur = (project.sfxLevel || 'normal') === id;
            return <button key={id} className={'btn ghost sm' + (cur ? ' on' : '')} role="radio" aria-checked={cur}
              onClick={() => setProject({ ...project, sfxLevel: id })}>{label}</button>;
          })}
        </div>)}
      <div className="row" style={{ gap: 8, marginTop: 6 }}>
        {M.isTight(project) ? (
          <>
            <span className="note">⏩ Rythme rapide : {Math.round(M.tightSeconds(project))} s de temps morts enlevés</span>
            <button className="link" onClick={() => {
              setProject({ ...M.untighten(project), fastOff: true });
            }}>Les remettre</button>
          </>
        ) : (
          <button className="btn ghost sm" disabled={!speech || !speech.length}
            title={speech && speech.length ? 'Enlève les passages sans parole ni action dans chaque clip' : 'Il faut la piste micro pour savoir quand tu parles'}
            onClick={() => {
              const q = M.tightenProject(project, speech, discordSpeech);
              if (q === project) window.alert('Aucun temps mort à enlever.');
              else setProject({ ...q, fastOff: false });
            }}>⏩ Couper les temps morts</button>)}
      </div>
    </>);
}

// ---------- Titre et hashtags proposés (à coller sur TikTok / YouTube) ----------
function PostIdea({ post }) {
  const [copied, setCopied] = useState('');
  const text = `${post.title}
${post.hashtags.join(' ')}`;
  const copy = (what, s) => {
    navigator.clipboard.writeText(s).then(() => { setCopied(what); setTimeout(() => setCopied(''), 1500); }).catch(() => {});
  };
  return (
    <div className="post-idea">
      <div className="note">Titre proposé</div>
      <div className="pi-title">{post.title}</div>
      <div className="pi-tags">{post.hashtags.join(' ')}</div>
      <div className="row">
        <button className="btn sm" onClick={() => copy('all', text)}>{copied === 'all' ? 'Copié ✓' : 'Copier titre + hashtags'}</button>
        <button className="btn ghost sm" onClick={() => copy('title', post.title)}>{copied === 'title' ? 'Copié ✓' : 'Titre seul'}</button>
      </div>
    </div>);
}

// ---------- Timeline ----------
function Timeline({ project, setProject, selected, setSelected, player, speech, advanced = false, onAdvanced = () => {}, onText = () => {} }) {
  const [pps, setPps] = useState(28);        // pixels par seconde (zoom)
  const [drag, setDrag] = useState(null);    // { id, x0, dx, insert } | { trim, id, edge, x0, snap }
  const [mark, setMark] = useState(null);    // « Enlever un passage » : { id, t } = début marqué (temps du stream)
  const offsets = M.clipOffsets(project);
  const total = M.totalDuration(project);
  const ref = useRef(null);

  const timeAt = (e) => {
    const rect = ref.current.getBoundingClientRect();
    return Math.max(0, Math.min(total, (e.clientX - rect.left + ref.current.scrollLeft - 12) / pps));
  };
  const onClipDown = (e, clip) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelected(clip.id);
    setDrag({ id: clip.id, x0: e.clientX, dx: 0, insert: null, t: timeAt(e) });
  };
  // Tête de lecture (barre rouge) : on l'attrape (ou on clique la règle / un vide) et on la glisse.
  const onScrubDown = (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    ref.current.setPointerCapture(e.pointerId);
    player.setT(timeAt(e));
    setDrag({ scrub: true });
  };
  const onTrimDown = (e, clip, edge) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelected(clip.id);
    setDrag({ trim: true, id: clip.id, edge, x0: e.clientX, snap: project });
  };
  const onMove = (e) => {
    if (!drag) return;
    if (drag.scrub) { player.setT(timeAt(e)); return; }
    const dx = e.clientX - drag.x0;
    if (drag.trim) {
      setProject(M.trimClip(drag.snap, drag.id, drag.edge, (dx / pps) * ADV.speedOf(drag.snap.clips.find((c) => c.id === drag.id)), speech));
      return;
    }
    const rect = ref.current.getBoundingClientRect();
    const x = (e.clientX - rect.left + ref.current.scrollLeft - 12) / pps;
    let insert = project.clips.length;
    for (let i = 0; i < project.clips.length; i++) {
      const mid = offsets[i] + ADV.outDur(project.clips[i]) / 2;
      if (x < mid) { insert = i; break; }
    }
    setDrag({ ...drag, dx, insert });
  };
  const onUp = () => {
    if (drag && !drag.trim && !drag.scrub) {
      if (Math.abs(drag.dx) > 4 && drag.insert != null) setProject(M.moveClip(project, drag.id, drag.insert));
      else if (Math.abs(drag.dx) <= 4 && drag.t != null) player.setT(drag.t);     // simple clic sur un clip : on y va
    }
    setDrag(null);
  };
  const seek = (e) => {
    const t = e.target;
    if (t === e.currentTarget || t.classList.contains('ruler') || t.classList.contains('tl-inner') || t.classList.contains('tl-track')) onScrubDown(e);
  };
  // Couper le clip sous la tête de lecture.
  const under = player.idx >= 0 ? project.clips[player.idx] : null;
  const cutAt = under ? under.start + player.local : null;
  const canCut = under && cutAt - under.start >= 1 && under.end - cutAt >= 1;
  const cut = () => { if (canCut) { setProject(M.splitClip(project, under.id, cutAt)); setSelected(null); } };
  // Enlever un passage (Sky 28/11) : 1er clic = début du passage à la barre rouge, 2e clic = fin, le passage part.
  const markClip = mark && project.clips.find((c) => c.id === mark.id);
  useEffect(() => { if (mark && !markClip) setMark(null); }, [mark, markClip]);
  const canEnd = markClip && under && under.id === mark.id && Math.abs(cutAt - mark.t) >= 0.3;
  const passage = () => {
    if (!markClip) { if (under) setMark({ id: under.id, t: cutAt }); return; }
    if (!canEnd) return;
    const i = project.clips.findIndex((c) => c.id === mark.id);
    const next = M.cutPassage(project, mark.id, mark.t, cutAt);
    setProject(next); setMark(null); setSelected(null);
    if (next !== project) player.setT(M.clipOffsets(next)[i] + Math.max(0, Math.min(mark.t, cutAt) - markClip.start) / ADV.speedOf(markClip));
  };
  const markZone = markClip ? (() => {
    const i = project.clips.indexOf(markClip);
    const b = under && under.id === mark.id ? cutAt : mark.t;
    const x = (t) => (offsets[i] + (t - markClip.start) / ADV.speedOf(markClip)) * pps;
    return { left: x(Math.min(mark.t, b)), width: Math.max(2, Math.abs(x(b) - x(mark.t))) };
  })() : null;
  // Après un zoom à la molette, garde sous la souris l'instant qui y était.
  const anchor = useRef(null);
  useLayoutEffect(() => {
    if (anchor.current && ref.current) ref.current.scrollLeft = anchor.current.t * pps + 12 - anchor.current.x;
    anchor.current = null;
  }, [pps]);
  // Molette : fait défiler la timeline de gauche à droite (Sky, 26/11) ; Ctrl + molette : zoom autour de la souris.
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (e.ctrlKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const t = (e.clientX - rect.left + el.scrollLeft - 12) / pps;
        const next = Math.max(8, Math.min(80, Math.round(pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15))));
        anchor.current = { t, x: e.clientX - rect.left };
        setPps(next);
        return;
      }
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!d || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaMode === 1 ? d * 40 : d;      // deltaMode 1 = en lignes
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [pps]);
  useEffect(() => {
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === 'c' || e.key === 'C') cut();
      if (e.key === 'x' || e.key === 'X') passage();
      if (e.key === 'Escape') setMark(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const ticks = [];
  const tickStep = pps > 40 ? 1 : pps > 15 ? 5 : 10;
  for (let s = 0; s <= total + tickStep; s += tickStep) ticks.push(s);
  const beats = project.bpm ? Array.from({ length: Math.floor(total * project.bpm / 60) + 1 }, (_, i) => i * 60 / project.bpm) : [];
  const insertX = drag && !drag.trim && drag.insert != null && Math.abs(drag.dx) > 4
    ? (drag.insert < project.clips.length ? offsets[drag.insert] : total) * pps : null;

  return (
    <div className="timeline-wrap" data-tour="timeline">
      <div className="tl-tools">
        {markClip ? <span className="note mark-note">Début du passage marqué à {M.fmtTime(mark.t)} : avance la barre rouge à la fin du passage, puis « ✂ Enlever jusqu'ici » (touche X).</span> : <span className="note">Glisse un clip pour le déplacer · tire ses bords pour le rogner · glisse la barre rouge pour revoir · molette pour défiler (Ctrl + molette : zoom)</span>}
        <div className="row nowrap">
          <button className={'btn ghost sm nowrap' + (advanced ? ' on' : '')} data-tour="advanced-btn"
            title={advanced ? "Revenir à l'éditeur simple (tes réglages restent)" : 'Vitesse des clips, transitions et textes à placer où tu veux'}
            onClick={() => onAdvanced(!advanced)}>🎬 Montage avancé{advanced ? ' ✓' : ''}</button>
          <button className="btn ghost sm" disabled={!canCut} onClick={cut}
            title={canCut ? 'Coupe le clip en deux à la barre rouge (touche C)' : "Place la barre rouge dans un clip (à plus d'1 s des bords)"}>✂ Couper ici</button>
          <button className={'btn sm ' + (markClip ? '' : 'ghost')} data-tour="passage" disabled={markClip ? !canEnd : !under} onClick={passage}
            title={markClip ? 'Avance la barre rouge à la fin du passage à enlever, puis clique (touche X)'
              : 'Place la barre rouge au début du passage à enlever (ex. quand tu marches entre deux kills), puis clique (touche X)'}>
            {markClip ? "✂ Enlever jusqu'ici" : '✂ Enlever un passage'}</button>
          {markClip && <button className="btn ghost sm" onClick={() => setMark(null)} title="Échap">Annuler</button>}
          <span className="note">Zoom</span>
          <input type="range" min="8" max="80" value={pps} onChange={(e) => setPps(Number(e.target.value))} />
        </div>
      </div>
      <div className="timeline" ref={ref} onPointerMove={onMove} onPointerUp={onUp} onPointerDown={seek}>
        <div className="tl-inner" style={{ width: Math.max(total * pps + 200, 600) }}>
          <div className="ruler">
            {ticks.map((s) => <span key={s} style={{ left: s * pps }}>{M.fmtTime(s)}</span>)}
          </div>
          {beats.map((b, i) => <div key={i} className={'beat' + (i % 4 === 0 ? ' bar1' : '')} style={{ left: b * pps }} />)}
          <div className="tl-track">
            {project.clips.map((c, i) => {
              const mm = mainMoment(c);
              const dragging = drag && !drag.trim && drag.id === c.id && Math.abs(drag.dx) > 4;
              const cut = M.cutsSentence(c, speech);
              const sp = ADV.speedOf(c);
              return (
                <div key={c.id}
                  className={'tl-clip' + (selected === c.id ? ' sel' : '') + (dragging ? ' dragging' : '') + (c.teaser ? ' teaser' : '')}
                  title={c.teaser ? 'Teaser : un des meilleurs instants, rejoué en entier plus loin' : undefined}
                  style={{ left: offsets[i] * pps, width: ADV.outDur(c) * pps, '--c': c.teaser ? '#9146FF' : mm ? info(mm.type).color : '#666',
                    transform: dragging ? `translateX(${drag.dx}px)` : undefined }}
                  onPointerDown={(e) => onClipDown(e, c)}>
                  <div className={'h l' + (cut.start ? ' cuts' : '')} title={cut.start ? 'Coupe une phrase' : undefined}
                    onPointerDown={(e) => onTrimDown(e, c, 'start')} />
                  <div className="tl-label">
                    <b>{c.teaser ? '⚡ Teaser' : mm ? momentLabel(mm) : 'Clip'}{M.hasLiveMusic(project, c) && <span title="Musique du live gardée"> 🎵</span>}</b>
                    <span>{ADV.outDur(c).toFixed(1)} s{sp !== 1 && <b className="tl-speed" title={sp < 1 ? 'Ralenti' : 'Accéléré'}> {sp < 1 ? '🐢' : '⏩'} {ADV.speedLabel(sp)}</b>}</span>
                    <span className="tl-time" title="Moment du stream où commence ce clip">{c.joined ? '✂ ' : ''}{M.fmtTime(c.start)}</span>
                  </div>
                  <div className="tl-fx">
                    {FX.clipEffects(project, c, speech).map((e) => (
                      <span key={e.id} className="tl-fx-mark" title={`${FX.EFFECTS[e.type].name} à ${M.fmtClock(e.start - c.start)}`}
                        style={{ left: ((e.start - c.start) / sp) * pps, width: Math.max(10, ((e.end - e.start) / sp) * pps) }}
                        onPointerDown={(ev) => { ev.stopPropagation(); player.setT(offsets[i] + (e.start - c.start) / sp); }}>
                        {FX.EFFECTS[e.type].icon}</span>))}
                  </div>
                  {ADV.clipTexts(c).length > 0 && (
                    <div className="tl-fx tl-texts">
                      {ADV.clipTexts(c).map((x) => {
                        const a = Math.max(x.start, c.start); const b = Math.min(x.end, c.end);
                        return <span key={x.id} className="tl-fx-mark tl-text" title={`Texte : ${x.text}`}
                          style={{ left: ((a - c.start) / sp) * pps, width: Math.max(10, ((b - a) / sp) * pps) }}
                          onPointerDown={(ev) => { ev.stopPropagation(); setSelected(c.id); onText(x.id); player.setT(offsets[i] + Math.min(b - a - 0.05, 0.25 * sp) / sp + (a - c.start) / sp); }}>T {x.text}</span>;
                      })}
                    </div>)}
                  {ADV.hasKeys(c) && ADV.clipKeys(c).length > 0 && (
                    <div className="tl-keys">
                      {ADV.clipKeys(c).map((k) => (
                        <span key={k.id} className="tl-key" title={`Image clé · zoom ${Math.round(k.zoom * 100)} %`} style={{ left: ((k.t - c.start) / sp) * pps }}
                          onPointerDown={(ev) => { ev.stopPropagation(); setSelected(c.id); onText(null); player.setT(offsets[i] + (k.t - c.start) / sp); }}>◆</span>))}
                    </div>)}
                  <div className={'h r' + (cut.end ? ' cuts' : '')} title={cut.end ? 'Coupe une phrase' : undefined}
                    onPointerDown={(e) => onTrimDown(e, c, 'end')} />
                </div>
              );
            })}
            {project.clips.slice(0, -1).map((c, i) => {
              const tr = c.trans && ADV.TRANSITIONS[c.trans.type];
              if (!tr && !advanced) return null;
              return (
                <button key={`tr-${c.id}`} className={'tl-trans' + (tr ? ' on' : '')} style={{ left: offsets[i + 1] * pps }}
                  title={tr ? `Transition : ${tr.name}` : 'Ajouter une transition ici'}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => { setSelected(c.id); onAdvanced(true); player.setT(Math.max(offsets[i], offsets[i + 1] - 1)); }}>{tr ? tr.icon : '+'}</button>);
            })}
            {insertX != null && <div className="insert" style={{ left: insertX }} />}
            {markZone && <div className="tl-mark" style={markZone} title="Passage qui sera enlevé" />}
          </div>
          <div className="playhead" style={{ left: player.t * pps }}>
            <div className="ph-knob" title="Glisse pour revoir un passage" onPointerDown={onScrubDown} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Mixeur ----------
/** Allonger / raccourcir un clip : la vidéo du stream continue de chaque côté, on peut toujours reprendre plus large. */
function ClipBounds({ project, setProject, clip, speech, moments = [] }) {
  const nudge = (edge, d) => setProject(M.trimClip(project, clip.id, edge, d));
  const cut = M.cutsSentence(clip, speech);
  const part = project.parts && M.partAt(project, (clip.start + clip.end) / 2);
  const whole = part && clip.start <= part.start + 0.05 && clip.end >= part.end - 0.05;
  return (
    <div className="bounds">
      {part && (
        <div className="bounds-row part-row" title="Le clip que tu as déposé : ce morceau ne peut pas aller plus loin que lui">
          <span>📼 {part.name || 'Clip déposé'} <span className="note">({Math.round(part.end - part.start)} s)</span></span>
          <span className="sp" />
          {whole ? <span className="note">Clip entier</span>
            : <button className="btn sm ghost" title="Reprendre tout ce clip, du début à la fin" onClick={() => setProject(M.wholeClip(project, clip.id, moments))}>Clip entier</button>}
        </div>)}
      <div className="bounds-row">
        <span>Début</span>
        <button className="btn sm ghost" title="Commencer 1 s plus tôt" onClick={() => nudge('start', -1)}>−1 s</button>
        <button className="btn sm ghost" title="Commencer 1 s plus tard" onClick={() => nudge('start', 1)}>+1 s</button>
        <span className="sp" />
        <span>Fin</span>
        <button className="btn sm ghost" title="Finir 1 s plus tôt" onClick={() => nudge('end', -1)}>−1 s</button>
        <button className="btn sm ghost" title="Finir 1 s plus tard" onClick={() => nudge('end', 1)}>+1 s</button>
      </div>
      {(cut.start || cut.end) && (
        <div className="bounds-warn">
          ✂️ Ce clip coupe une phrase {cut.start && cut.end ? 'au début et à la fin' : cut.start ? 'au début' : 'à la fin'}.
          <button className="link" onClick={() => setProject(M.fitToSentences(project, clip.id, speech))}>Ajuster aux phrases</button>
        </div>)}
    </div>
  );
}

// Musique libre de droits (pack Sklip + « Mes musiques ») : choisie selon la durée du montage.
function BgmPanel({ project, setProject, tracks }) {
  const audio = useRef(null);
  const [listening, setListening] = useState(null);
  const bgm = project.bgm || { on: false, seed: 0, volume: 1 };
  const plan = bgm.on ? M.planMusic(tracks || [], M.totalDuration(project), bgm.seed) : [];
  const listen = (m) => {
    const a = audio.current;
    if (!a) return;
    if (listening === m.file) { a.pause(); setListening(null); return; }
    a.src = `file:///${m.file}`;
    a.volume = 0.6;
    a.play().then(() => setListening(m.file)).catch(() => setListening(null));
  };
  useEffect(() => () => audio.current && audio.current.pause(), []);
  return (
    <div className="bgm" data-tour="bgm">
      <audio ref={audio} onEnded={() => setListening(null)} />
      <label className="check" title="Musique libre de droits : postable sur TikTok et YouTube sans souci de droits d'auteur.">
        <input type="checkbox" checked={!!bgm.on} disabled={tracks && !tracks.length}
          onChange={(e) => setProject(M.setBgm(project, { on: e.target.checked }))} />
        <b>🎶 Musique libre</b></label>
      {tracks === null && <div className="note">Recherche des musiques…</div>}
      {tracks && !tracks.length && <div className="note">Aucune musique. Mets-en dans « Mes musiques ».</div>}
      {plan.length > 0 && (
        <>
          <div className="bgm-list">{plan.map((m, i) => (
            <button key={i} className="link" title={`Écouter « ${M.musicName(m)} »`} onClick={() => listen(m)}>
              {listening === m.file ? '⏸' : '▶'} {M.musicName(m)}</button>))}</div>
          <div className="row nowrap">
            <button className="btn ghost sm" title="Prendre d'autres musiques"
              onClick={() => setProject(M.setBgm(project, { seed: (bgm.seed || 0) + 1 }))}>🔀 Changer</button>
            <input type="range" min="0" max="2" step="0.05" value={bgm.volume ?? 1} title={`Volume : ${Math.round((bgm.volume ?? 1) * 100)} %`}
              onChange={(e) => setProject(M.setBgm(project, { volume: Number(e.target.value) }))} />
          </div>
        </>)}
      <button className="link" onClick={() => api.openMusicFolder()}>📁 Mes musiques</button>
    </div>
  );
}

function Fader({ label, value, onChange, inherited }) {
  const muted = value === 0;
  return (
    <div className={'fader' + (inherited ? ' inherit' : '')}>
      <div className="fader-top"><span>{label}</span><span className="note">{Math.round(value * 100)} %</span></div>
      <div className="row nowrap">
        <button className={'mute' + (muted ? ' on' : '')} title={muted ? 'Réactiver' : 'Couper'}
          onClick={() => onChange(muted ? 1 : 0)}>{muted ? '🔇' : '🔊'}</button>
        <input type="range" min="0" max="2" step="0.05" value={value} onChange={(e) => onChange(Number(e.target.value))} />
      </div>
    </div>
  );
}

// ---------- Éditeur ----------
export function Editor({ session, onBack, onTheme, onRetarget, showTour, tourSeen = 0, onTourDone, onClips }) {
  const [project, setProject] = useState(() => initProject(session));
  // « Retouché » = le streamer a changé les clips, la mise en page, les textes ou les volumes (pas juste les
  // sous-titres ou le chat lus tout seuls) : seuls ces montages servent à apprendre ses habitudes.
  const firstLook = useRef(S.signature(project));
  const [retargeting, setRetargeting] = useState(false);
  const [musicTracks, setMusicTracks] = useState(null);     // musiques libres (pack + « Mes musiques »)
  const [discordMates, setDiscordMates] = useState({});     // potes choisis pour Discord (réglages) : { bom: 7 }
  const [potes, setPotes] = useState([]);                   // « Mes potes » : [{ discord, valorant }]
  useEffect(() => {
    api.getSettings().then((s) => {
      setDiscordMates((s && s.discordMates) || {});
      setPotes((s && s.potes) || []);
      // Effets posés tout seuls : ceux cochés la dernière fois (nouveau montage seulement).
      const auto = s && s.effectsAuto;
      if (auto && Object.keys(auto).length) setProject((p) => ((p.fx && p.fx.auto) ? p : FX.setFx(p, { auto })));
    }).catch(() => {});
  }, []);
  useEffect(() => { api.listMusic().then(setMusicTracks).catch(() => setMusicTracks([])); }, []);
  // Bot Discord : les phrases dont on sait qui parle reçoivent l'agent du pote (relié par « Mes potes »).
  useEffect(() => { setProject((p) => M.applySpeakers(p, session.roster, session.player, potes)); }, [potes, session]);
  // Sauvegarde automatique (1 s après la dernière modification) : rien n'est perdu en fermant l'éditeur.
  useEffect(() => {
    if (!session.stream.folder || !window.sklip) return undefined;
    const edited = project.edited || S.signature(project) !== firstLook.current;
    const t = setTimeout(() => api.saveProject(session.stream.folder, session.theme, edited ? { ...project, edited } : project), 1000);
    return () => clearTimeout(t);
  }, [project]);
  const [selected, setSelected] = useState(project.clips[0]?.id || null);
  const [exportState, setExportState] = useState(null);
  const player = usePlayer(project);
  // Aperçu d'un moment détecté (clic sur la liste) sans l'ajouter au montage.
  const [peek, setPeek] = useState(null);
  const peekP = useMemo(() => (peek ? M.peekProject(project, peek, [...project.clips, ...(session.clips || [])]) : { ...project, clips: [] }),
    [peek, project.fmt, project.texts, project.volumes]);
  const peekPlayer = usePlayer(peekP);
  useEffect(() => { if (peek) { player.setPlaying(false); peekPlayer.setT(0); peekPlayer.setPlaying(true); } }, [peek]);
  const view = peek ? { project: peekP, player: peekPlayer } : { project, player };
  const clip = project.clips.find((c) => c.id === selected);
  // « Montage avancé » : vitesse, transitions, textes libres. Coupé par défaut, gardé pour la prochaine fois.
  const [advanced, setAdvanced] = useState(() => { try { return localStorage.getItem('sklip.advanced') === '1'; } catch { return false; } });
  const [textSel, setTextSel] = useState(null);
  const toggleAdvanced = (on) => { setAdvanced(on); setTextSel(null); try { localStorage.setItem('sklip.advanced', on ? '1' : '0'); } catch { /* pas grave */ } };
  const [subsJob, setSubsJob] = useState(null);
  const [friendMsg, setFriendMsg] = useState(null);
  const [agents, setAgents] = useState([]);           // agents Valorant (liste de l'éditeur)
  const [portraits, setPortraits] = useState({});     // uuid → { file, width, height } | null
  useEffect(() => { if (api.agentsList) api.agentsList().then((l) => setAgents(l || [])).catch(() => {}); }, []);
  const portraitAsked = useRef(new Set());
  const needPortrait = (uuid) => {
    if (!uuid || portraitAsked.current.has(uuid) || !api.agentPortrait) return;
    portraitAsked.current.add(uuid);
    api.agentPortrait(uuid).then((p) => setPortraits((x) => ({ ...x, [uuid]: p || null }))).catch(() => {});
  };
  const [askTo, setAskTo] = useState('');
  const [together, setTogether] = useState([]);   // potes en chat partagé pendant le clip sélectionné
  const selClip = project.clips.find((c) => c.id === selected);
  useEffect(() => {
    setFriendMsg(null);
    if (!selClip || !session.stream.folder || !api.friendsForClip) { setTogether([]); return; }
    api.friendsForClip(session.stream.folder, { start: selClip.start, end: selClip.end })
      .then((l) => { setTogether(l || []); setAskTo((l || [])[0] || ''); }).catch(() => setTogether([]));
  }, [selected, selClip && selClip.start, selClip && selClip.end]);
  // Réaction d'un pote reçue pendant que l'éditeur est ouvert : on l'ajoute au clip concerné.
  useEffect(() => api.onFriendsEvent && api.onFriendsEvent(async (ev) => {
    if (ev.type !== 'reaction-received' || !session.stream.folder) return;
    const es = await api.editorSession(session.stream.folder, session.theme);
    setProject((p) => M.attachReactions(p, es.reactions));
    setFriendMsg(ev.status === 'ok' ? `Réaction de ${ev.friend} reçue` : `${ev.friend} : ${M.reactionStatusText(ev.status)}`);
  }), []);
  const subsPending = useRef(new Set());

  // Chat du jeu (Valorant, en bas à gauche) : lu dans l'image pour les clips qui ne l'ont pas encore été.
  const [gameChatBusy, setGameChatBusy] = useState(false);
  const gamePending = useRef(new Set());
  useEffect(() => {
    if (!session.stream.video) return;
    // Déjà lu pendant l'analyse (fin de live) : rien à attendre.
    const known = project.clips.filter((c) => c.gameChat == null && M.gameChatFromSession(session.gameChat, c));
    if (known.length) {
      setProject((p) => known.reduce((acc, c) => M.updateClip(acc, c.id, { gameChat: M.gameChatFromSession(session.gameChat, c) }), p));
      return;
    }
    const missing = project.clips.filter((c) => c.gameChat == null && !gamePending.current.has(c.id));
    if (!missing.length) return;
    missing.forEach((c) => gamePending.current.add(c.id));
    setGameChatBusy(true);
    api.engine('game-chat', { video: session.stream.video, clips: missing.map((c) => ({ id: c.id, start: c.start, end: c.end })) })
      .then((r) => setProject((p) => Object.entries(r.clips || {}).reduce((acc, [id, msgs]) => M.updateClip(acc, id, { gameChat: msgs }), p)))
      .catch(() => setProject((p) => missing.reduce((acc, c) => M.updateClip(acc, c.id, { gameChat: [] }), p)))
      .finally(() => { missing.forEach((c) => gamePending.current.delete(c.id)); setGameChatBusy(gamePending.current.size > 0); });
  }, [project.clips.map((c) => `${c.id}:${c.gameChat == null}`).join()]);

  // Sous-titres activés : on génère ceux des clips qui n'en ont pas encore (clips ajoutés compris).
  useEffect(() => {
    if (!project.texts.subtitles || !session.stream.video) return;
    const missing = project.clips.filter((c) => c.subs === null && !subsPending.current.has(c.id));
    if (!missing.length) return;
    missing.forEach((c) => subsPending.current.add(c.id));
    setSubsJob({ count: missing.length });
    api.engine('transcribe', { video: session.stream.video, tracks: session.tracks || {},
      clips: missing.map((c) => ({ id: c.id, start: c.start, end: c.end })) })
      .then((r) => setProject((p) => Object.entries(r.clips || {}).reduce((acc, [id, words]) => M.setClipWords(acc, id, words), p)))
      .catch((e) => setSubsJob({ error: String(e.message || e) }))
      .finally(() => { missing.forEach((c) => subsPending.current.delete(c.id)); setSubsJob((j) => (j && j.error ? j : null)); });
  }, [project.texts.subtitles, project.clips.map((c) => `${c.id}:${c.subs === null}`).join()]);

  const seekStream = (c, t) => {
    const i = project.clips.findIndex((x) => x.id === c.id);
    player.setT(M.atStream(project, i, t));
  };
  const total = M.totalDuration(project);

  useEffect(() => api.onEngineProgress((p) => p.command === 'render' && setExportState((s) => ({ ...s, ...p }))), []);
  useEffect(() => {
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;   // on écrit : pas de raccourci
      if (e.code === 'Space') { e.preventDefault(); view.player.setPlaying(!view.player.playing); }
      if (e.key === 'Escape' && peek) setPeek(null);
      if (e.key === 'Home') view.player.setT(0);
      // Effets à l'endroit de la barre rouge : Z zoom, S tremblement (secousse), F flash.
      const fxKey = { z: 'zoom', s: 'shake', f: 'flash' }[e.key.toLowerCase()];
      if (fxKey && !peek && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const c = view.project.clips[view.player.idx];
        if (c) setProject((p) => FX.addEffect(p, c, fxKey, c.start + view.player.local));
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
        setProject((p) => M.removeClip(p, selected)); setSelected(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const moments = useMemo(() => [...session.moments].sort((a, b) => a.t - b.t), [session]);
  const [showHidden, setShowHidden] = useState(false);
  // Largeur des panneaux de gauche (moments) et de droite (clip sélectionné) : réglable, gardée pour la prochaine fois.
  const [cols, setCols] = useState(() => {
    try { return { left: 250, right: 280, ...JSON.parse(localStorage.getItem('sklip.editorCols') || '{}') }; } catch { return { left: 250, right: 280 }; }
  });
  useEffect(() => { try { localStorage.setItem('sklip.editorCols', JSON.stringify(cols)); } catch { /* pas grave */ } }, [cols]);
  const startResize = (e, side) => {
    e.preventDefault();
    const x0 = e.clientX; const w0 = cols[side];
    const other = side === 'left' ? cols.right : cols.left;
    const max = Math.max(side === 'left' ? 200 : 240, Math.min(window.innerWidth * 0.45, window.innerWidth - 220 - other - 320));   // l'aperçu garde 320 px
    const move = (ev) => {
      const d = side === 'left' ? ev.clientX - x0 : x0 - ev.clientX;
      setCols((c) => ({ ...c, [side]: Math.round(Math.max(side === 'left' ? 200 : 240, Math.min(max, w0 + d))) }));
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); document.body.classList.remove('resizing'); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    document.body.classList.add('resizing');
  };
  const nHidden = moments.filter((m) => M.isMomentHidden(project, m)).length;

  // Webcam : réglage de ce stream (project.cam) s'il existe, sinon celle trouvée toute seule / le réglage de base.
  const [camOpen, setCamOpen] = useState(false);
  const cam = project.cam ? (project.cam.enabled === false ? null : project.cam) : session.cam;
  const camSource = project.cam ? (project.cam.enabled === false ? 'none' : project.cam.auto ? 'auto' : 'project') : session.camSource;

  // « Cam en grand » choisi dans l'éditeur : on demande au moteur où est le visage (une fois par clip).
  // focus : undefined = pas encore cherché, null = rien trouvé (centre de la webcam).
  const focusPending = useRef(new Set());
  useEffect(() => {
    if (!session.stream.video || !window.sklip) return;
    for (const c of project.clips) {
      const camC = M.clipCam(c, cam, ['manual', 'project'].includes(camSource));
      if (c.layout !== 'cam_full' || c.focus !== undefined || !camC || focusPending.current.has(c.id)) continue;
      focusPending.current.add(c.id);
      api.engine('focus', { video: session.stream.video, cam: camC, start: c.start, end: c.end })
        .then((r) => setProject((p) => M.updateClip(p, c.id, { focus: (r && r.focus) || null })))
        .catch(() => setProject((p) => M.updateClip(p, c.id, { focus: null })))
        .finally(() => focusPending.current.delete(c.id));
    }
  }, [project.clips.map((c) => `${c.id}:${c.layout}:${c.focus === undefined}`).join(), cam]);

  const doExport = async () => {
    setExportState({ fraction: 0, message: 'Préparation…' });
    const name = `sklip_${session.theme}_${project.fmt}${project.bpm ? `_${Math.round(project.bpm)}bpm` : ''}.mp4`;
    const output = session.stream.folder ? `${session.stream.folder}/montages/${name}` : name;
    const post = M.suggestPost(project, { streamTitle: session.stream.title, theme: session.theme, channel: session.channel });
    try {
      // Bulles du chat : dessinées ici (comme dans l'aperçu), enregistrées en PNG, posées sur la vidéo par le moteur.
      const stickers = {};
      for (const c of project.clips) {
        for (const [k, b] of (c.chat || []).entries()) {
          if (b.end <= c.start || b.start >= c.end) continue;      // clip raccourci depuis : la bulle n'y est plus
          const img = chatBubbleImage(b, M.chatWidth(project.fmt));
          const file = await api.saveSticker(session.stream.folder, `chat_${c.id}_${k}`, img.url);
          if (!file) continue;
          const pl = M.chatPlacement(project.fmt, M.shownLayout(c, cam, ['manual', 'project'].includes(camSource)), img.h);
          (stickers[c.id] = stickers[c.id] || []).push({ file, start: Math.max(0, b.start - c.start), end: Math.min(c.end, b.end) - c.start,
            x: pl.x, y: pl.y, w: pl.w, anim: 'fade' });
        }
      }
      // Répliques des coéquipiers : le grand portrait de l'agent (glisse depuis la droite) puis sa phrase façon BD.
      for (const c of project.clips) {
        for (const [k, v] of (c.voices || []).entries()) {
          if (!v.on || !v.agent || !v.text.trim()) continue;
          const shown = M.voiceShown(c, v);
          if (shown.end <= shown.start) continue;
          const portrait = await api.agentPortrait(v.agent).catch(() => null);
          const ratio = portrait && portrait.width ? portrait.height / portrait.width : 1.6;
          const pl = M.voicePlacement(project.fmt, M.shownLayout(c, cam, ['manual', 'project'].includes(camSource)), ratio);
          const txt = voiceTextImage(v.text, pl.text.w);
          const txtFile = await api.saveSticker(session.stream.folder, `voice_${c.id}_${k}`, txt.url);
          const at = { start: shown.start - c.start, end: shown.end - c.start };
          const list = (stickers[c.id] = stickers[c.id] || []);
          if (portrait) list.push({ file: portrait.file, ...at, ...pl.agent, anim: 'slide' });
          if (txtFile) list.push({ file: txtFile, ...at, ...pl.text, anim: 'fade' });
        }
      }
      for (const c of project.clips) {
        for (const [k, tx] of ADV.clipTexts(c).entries()) {
          if (!tx.text.trim()) continue;
          const img = freeTextImage(tx, project.fmt);
          const file = await api.saveSticker(session.stream.folder, `text_${c.id}_${k}`, img.url);
          if (file) (stickers[c.id] = stickers[c.id] || []).push(ADV.textSticker(c, tx, img, file, project.fmt));
        }
      }
      const spec = M.toRenderSpec(project, { video: session.stream.video, output, cam, tracks: session.tracks || {}, post,
        camManual: ['manual', 'project'].includes(camSource), stickers, musicTracks: musicTracks || [], speech: session.speech,
        channel: session.channel, faces: session.facesDir });
      const res = await api.engine('render', spec);
      setExportState({ fraction: 1, message: 'Montage exporté', output: res.output, post });
    } catch (e) {
      setExportState({ error: String(e.message || e) });
    }
  };

  return (
    <div className="editor">
      <header className="ed-head">
        <div className="row">
          <button className="btn ghost sm" onClick={onBack}>← Retour</button>
          <div>
            <div className="ed-title">{session.stream.title}
              {onClips && <button className="link ed-clips" onClick={onClips}
                title="Un nouveau montage avec tes clips Medal, ShadowPlay, OBS… (tu peux aussi les glisser dans Sklip)">🎬 Montage avec mes clips…</button>}</div>
            <div className="note row nowrap">Thème :
              {onTheme ? (
                <select value={session.theme} onChange={(e) => onTheme(e.target.value)} style={{ padding: '2px 6px' }}
                  title="« Tous les clips du live » et la vidéo YouTube (8–15 min) sont toujours proposés, même si ce live a été analysé avant">
                  {[...new Set(session.parts ? [session.theme] : [...(session.themes || [session.theme]), M.ALL_THEME, ...M.LONG_THEMES])]
                    .map((t) => <option key={t} value={t}>{THEME_LABELS[t] || t}</option>)}</select>
              ) : ` ${THEME_LABELS[session.theme] || session.theme}`}
              <span data-tour="duree">· Durée :</span>
              {M.isAutoLength(session.theme) ? <span style={{ whiteSpace: 'nowrap' }}
                title={session.theme === M.COMPIL_THEME ? 'Un morceau par clip déposé, dans ton ordre'
                  : session.theme === M.ALL_THEME ? 'Tout ce que Sklip a repéré dans le live, dans l’ordre, sans limite de durée'
                  : session.theme === 'youtube_partie' ? 'La meilleure partie du live, round par round, sans les temps morts (15 min au plus)'
                  : '8 à 15 min : Sklip prend tout ce qui est bien dans le live'}>
                {' '}{durationLabel(Math.round(M.exportDuration(project)))} (auto)</span> : onRetarget ? (
                <select value={session.target} disabled={retargeting} title="Sklip refait le montage de ce thème à cette durée"
                  onChange={(e) => {
                    const secs = Number(e.target.value);
                    const edited = project.edited || S.signature(project) !== firstLook.current;
                    if (edited && !window.confirm(`Sklip va refaire le montage pour ${durationLabel(secs)}. Tes retouches de ce montage seront remplacées (gardées dans le dossier du stream). Continuer ?`)) return;
                    setRetargeting(true);
                    Promise.resolve(onRetarget(secs)).finally(() => setRetargeting(false));
                  }} style={{ padding: '2px 6px' }}>
                  {[...new Set([...EDITOR_DURATIONS, session.target])].filter(Boolean).sort((a, b) => a - b)
                    .map((d) => <option key={d} value={d}>{durationLabel(d)}</option>)}
                </select>
              ) : ` ${durationLabel(session.target)}`}
              {retargeting && <span className="note">Sklip refait le montage…</span>}</div>
            {overlapNote(session.overlaps) && (
              <div className="note ed-overlaps" title={overlapNote(session.overlaps).details}>{overlapNote(session.overlaps).short}</div>)}
          </div>
        </div>
        <div className="row">
          <div className="row" data-tour="format"><div className="seg">
            {['9x16', '16x9'].map((f) => (
              <button key={f} className={project.fmt === f ? 'on' : ''} onClick={() => setProject({ ...project, fmt: f })}>
                {f.replace('x', ':')}</button>))}
          </div>
          {project.youtube && (
            <label className="check nowrap note" title="Ta webcam grossit quelques secondes quand tu réagis (rire, cri, après un ace ou un clutch)">
              <input type="checkbox" checked={project.camZoom !== false} onChange={(e) => setProject(M.setCamZoom(project, e.target.checked))} />
              Zoom webcam sur tes réactions</label>)}
          <label className="row nowrap note">BPM
            <input type="number" min="60" max="200" placeholder="—" value={project.bpm || ''} style={{ width: 70 }}
              onChange={(e) => setProject({ ...project, bpm: e.target.value ? Number(e.target.value) : null })} />
          </label>
          <div className={'dur' + (total > (session.target || 60) + 15 ? ' over' : '')}
            title={`Durée visée : ${durationLabel(session.target || 60)}`}>{total.toFixed(1)} s</div></div>
          {project.learned && project.learned.length > 0 && (
            <span className="learned" title={['Proposé selon tes habitudes :', ...project.learned].join(String.fromCharCode(10))}>✨ Selon tes habitudes</span>)}
          <button className={'btn ghost sm' + (M.hasTeaser(project) ? ' on' : '')} data-tour="teaser"
            title={M.hasTeaser(project) ? 'Enlever le teaser du début' : 'Mettre au début les meilleurs instants en coupes rapides (3 s)'}
            onClick={() => setProject(M.setTeaser(project, !M.hasTeaser(project)))}>
            ⚡ Teaser{M.hasTeaser(project) ? ' ✓' : ''}</button>
          <button className={'btn ghost sm' + (project.texts.subtitles ? ' on' : '')} data-tour="subs-all"
            title={project.texts.subtitles ? 'Enlever les sous-titres de toute la vidéo' : 'Mettre les sous-titres sur toute la vidéo'}
            onClick={() => setProject({ ...project, texts: { ...project.texts, subtitles: !project.texts.subtitles } })}>
            💬 Sous-titres{project.texts.subtitles ? ' ✓' : ''}</button>
          {(() => {
            const vc = M.voicesCount(project);
            const on = vc.total > 0 && vc.on === vc.total;
            return (
              <button className={'btn ghost sm' + (vc.on > 0 ? ' on' : '')} data-tour="voices-all" disabled={!vc.total}
                title={!vc.total ? 'Aucun coéquipier ne parle dans le vocal du jeu pendant ces clips'
                  : on ? 'Enlever les répliques des mates (agent + phrase) de toute la vidéo'
                    : `Afficher les ${vc.total} répliques des mates : l'agent qui parle et ce qu'il dit, sur toute la vidéo`}
                onClick={() => setProject(M.setAllVoices(project, !on))}>
                🗣 Mates{on ? ' ✓' : vc.on > 0 ? ` ${vc.on}/${vc.total}` : ''}</button>);
          })()}
          <button className={'btn ghost sm' + (FX.fxOf(project).on ? ' on' : '')}
            title={FX.fxOf(project).on ? 'Enlever les effets (zoom, tremblement, flash…) de toute la vidéo' : 'Mettre les effets (zoom sur les kills, tremblement, flash…)'}
            onClick={() => setProject(FX.setFx(project, { on: !FX.fxOf(project).on }))}>
            ✨ Effets{FX.fxOf(project).on ? ' ✓' : ''}</button>
          <button className="btn ghost sm" title={`Webcam : ${camStatus(camSource)}`} onClick={() => setCamOpen(true)}>
            📷 Webcam{camSource === 'auto_failed' ? ' ⚠' : ''}</button>
          <button className="btn" data-tour="export" onClick={doExport} disabled={!project.clips.length}>Exporter</button>
        </div>
      </header>

      <div className="ed-body" style={{ gridTemplateColumns: `${cols.left}px minmax(0, 1fr) ${cols.right}px` }}>
        <div className="col-split" style={{ left: cols.left - 3 }} title="Glisse pour élargir" onPointerDown={(e) => startResize(e, 'left')} />
        <div className="col-split" style={{ right: cols.right - 3 }} title="Glisse pour élargir" onPointerDown={(e) => startResize(e, 'right')} />
        <section className="panel moments" data-tour="moments">
          <div className="moments-head">
            <h3>Moments détectés</h3>
            {session.refreshed && (
              <span className="note" title="Rires et cris refaits avec les nouvelles règles, et piste Discord écoutée. Ton montage en cours n'a pas changé : les nouveaux montages en tiennent compte.">
                ✓ Mis à jour : {session.refreshed.before} → {session.refreshed.after} rires / cris</span>)}
            <TypeFilter moments={moments} off={project.typesOff || []}
              onChange={(typesOff) => setProject({ ...project, typesOff })} />
          </div>
          <div className="list">
            {moments.map((m, i) => {
              const used = M.isMomentUsed(project, m);
              const hidden = M.isMomentHidden(project, m);
              const inTimeline = M.clipOfMoment(project, m);
              if (hidden && !showHidden) return null;
              if ((project.typesOff || []).includes(m.type)) return null;
              const open = () => {
                if (!used) { setPeek(peek === m ? null : m); return; }
                // Déjà dans le montage : on y va directement.
                const c = project.clips.find((x) => m.t >= x.start && m.t <= x.end);
                setPeek(null);
                if (c) { setSelected(c.id); seekStream(c, Math.max(c.start, m.t - 2)); player.setPlaying(true); }
              };
              return (
                <div key={i} className={'mrow clickable' + (inTimeline ? '' : ' off') + (hidden ? ' hidden' : '') + (peek === m ? ' peek' : '')}
                  title={used ? 'Voir ce moment dans le montage' : 'Voir ce moment (sans l\'ajouter)'} onClick={open}>
                  {!hidden && (
                    <input type="checkbox" className="mcheck" checked={!!inTimeline}
                      title={inTimeline ? 'Décocher : enlever ce clip de la timeline (il revient tel quel si tu recoches)' : 'Cocher : mettre ce moment dans la timeline'}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const on = e.target.checked;
                        if (!on && inTimeline && selected === inTimeline.id) setSelected(null);
                        const p = M.toggleMoment(project, m, on, session.speech);
                        setPeek(null); setProject(p);
                        if (on) { const c = M.clipOfMoment(p, m); if (c) setSelected(c.id); }
                      }} />)}
                  <span className="mdot" style={{ background: info(m.type).color }} />
                  <div className="grow">
                    <div>{momentLabel(m)}{m.meta?.count ? ` ×${m.meta.count}` : ''}{m.meta?.channel ? ` · ${m.meta.channel}` : ''}
                      {m.meta?.score ? ` ${m.meta.score}` : ''}</div>
                    <div className="note">{M.fmtTime(m.t)}</div>
                  </div>
                  {inTimeline ? null : hidden ? (
                    <button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); setProject(M.hideMoment(project, m, false)); }}>Remettre</button>
                  ) : (
                    <>
                      <button className="mhide" title="Retirer de la liste (je n'en veux pas)" onClick={(e) => {
                        e.stopPropagation();
                        if (peek === m) setPeek(null);
                        setProject(M.hideMoment(project, m));
                      }}>✕</button>
                    </>)}
                </div>);
            })}
          </div>
          {nHidden > 0 && (
            <button className="link" style={{ marginTop: 8 }} onClick={() => setShowHidden(!showHidden)}>
              {showHidden ? 'Cacher les moments retirés' : `Voir les ${nHidden} moment${nHidden > 1 ? 's' : ''} retiré${nHidden > 1 ? 's' : ''}`}
            </button>)}
        </section>

        <section className="stage" data-tour="preview">
          {peek && (
            <div className="peekbar">
              <span>👁 Aperçu : <b>{momentLabel(peek)}</b> à {M.fmtTime(peek.t)} <span className="note">(pas dans le montage)</span></span>
              <span className="row nowrap">
                <button className="btn sm" onClick={() => {
                  const p = M.addMoment(project, peek, null, session.speech);
                  const had = new Set(project.clips.map((c) => c.id));
                  const added = p.clips.find((c) => !had.has(c.id)) || M.clipOfMoment(p, peek);   // ou le clip agrandi
                  setPeek(null); setProject(p); if (added) setSelected(added.id);
                }}>+ Ajouter au montage</button>
                <button className="btn ghost sm" onClick={() => setPeek(null)}>✕ Revenir au montage</button>
              </span>
            </div>)}
          <Preview project={view.project} player={view.player} videoSrc={videoUrl(session.stream.video)} cam={cam} speech={session.speech}
            adv={advanced && !peek ? { setProject, textSel, setTextSel, select: setSelected } : null}
            camManual={['manual', 'project'].includes(camSource)} portraits={portraits} needPortrait={needPortrait} />
          <div className="transport">
            <button className="btn ghost sm" title="Revenir au début (touche Début)" onClick={() => view.player.setT(0)}>⏮</button>
            <button className="btn sm" onClick={() => view.player.setPlaying(!view.player.playing)}>{view.player.playing ? '⏸ Pause' : '▶ Lire'}</button>
            <span className="note">{M.fmtTime(view.player.t)} / {M.fmtTime(view.player.total)}</span>
          </div>
        </section>

        <section className="panel props" data-tour="props">
          {clip && clip.teaser ? (() => {
            // Teaser (Sky 27/11 : « ça met que personne n'a écrit pd ») : coupes d'1 s, sans chat ni sous-titres.
            // Tout se règle sur le clip entier, plus loin dans le montage.
            const full = project.clips.find((c) => !c.teaser && c.start <= clip.start + 0.01 && c.end >= clip.end - 0.01)
              || project.clips.find((c) => !c.teaser && c.start < clip.end && clip.start < c.end);
            return (
              <>
                <h3>⚡ Teaser</h3>
                <div className="note" style={{ marginBottom: 12 }}>
                  Les meilleurs instants en coupes rapides au début du montage ({M.fmtTime(clip.start)} dans le stream).
                  Pas de chat, de répliques ni de sous-titres sur ces coupes : ils se règlent sur le clip entier, rejoué plus loin.
                </div>
                {full && <button className="btn" onClick={() => { setSelected(full.id); seekStream(full, Math.max(full.start, clip.start - 2)); }}>
                  Aller au clip entier ({momentLabel(mainMoment(full) || { type: 'clip' })})</button>}
                <button className="btn ghost danger" style={{ marginTop: 14 }}
                  onClick={() => { setProject(M.setTeaser(project, false)); setSelected(null); }}>Enlever le teaser</button>
              </>
            );
          })() : clip ? (
            <>
              <h3>Clip sélectionné</h3>
              <div className="note" style={{ marginBottom: 12 }}>
                Dans le stream : {M.fmtTime(clip.start)} → {M.fmtTime(clip.end)} ({(clip.end - clip.start).toFixed(1)} s)
              </div>
              <ClipBounds project={project} setProject={setProject} clip={clip} speech={session.speech} moments={session.moments} />
              {advanced && <AdvancedPanel project={project} setProject={setProject} clip={clip} textSel={textSel} setTextSel={setTextSel}
                now={Math.round((clip.start + (project.clips[player.idx] === clip ? player.local : 0)) * 100) / 100}
                card={!!M.ytCards(project)[project.clips.indexOf(clip) + 1]} seek={(t) => seekStream(clip, t)} Clock={ClockField} />}
              {(() => {
                const dead = M.deadTimes(clip, session.speech);
                if (!dead.length) return null;
                const sec = dead.reduce((t, [a, b]) => t + b - a, 0);
                return (
                  <button className="btn sm" style={{ margin: '4px 0 12px' }} data-tour="deadtimes"
                    title={'Enlève les passages sans action entre les kills (on garde 2,5 s après un kill et 3 s avant le suivant) : '
                      + dead.map(([a, b]) => `${M.fmtTime(a)} → ${M.fmtTime(b)}`).join(', ')}
                    onClick={() => { setProject(M.removeDeadTimes(project, clip.id, session.speech)); setSelected(null); }}>
                    ⏩ Enlever les temps morts entre les kills ({Math.round(sec)} s)</button>);
              })()}
              {project.fmt === '9x16' && (
                <>
                  <div className="lbl">Mise en page 9:16</div>
                  <div className="seg full">
                    {Object.entries(M.LAYOUTS).map(([k, v]) => (
                      <button key={k} className={clip.layout === k ? 'on' : ''}
                        onClick={() => setProject(M.updateClip(project, clip.id, { layout: k }))}>{v}</button>))}
                  </div>
                  {M.blurryFull(clip, cam, ['manual', 'project'].includes(camSource)) && (
                    <div className="blur-tip">
                      Ta webcam est petite dans ce passage : en grand, l'image sera floue.
                      <button className="link" onClick={() => setProject(M.updateClip(project, clip.id, { layout: 'cam_top' }))}>Mettre « Cam en haut »</button>
                    </div>)}
                </>)}
              <label className={'livemusic' + (M.hasLiveMusic(project, clip) ? ' on' : '')}>
                <input type="checkbox" checked={M.hasLiveMusic(project, clip)}
                  onChange={(e) => setProject(M.setLiveMusic(project, clip.id, e.target.checked))} />
                <div>
                  <b>🎵 Garder la musique du live</b>
                  <div className="note">On entend la chanson qui passait pendant cet extrait (pratique si tu chantes dessus).
                    {session.tracks && !session.tracks.music
                      ? " Ici, la musique est déjà mélangée au son du stream : elle s'entend dans tous les cas."
                      : ' Attention : une chanson connue peut faire couper le son ou bloquer la vidéo sur TikTok / YouTube.'}</div>
                </div>
              </label>
              <div className="lbl">Son de ce clip</div>
              {M.TRACKS.map((tr) => (
                <div key={tr} className="clipfader">
                  <Fader label={M.TRACK_LABELS[tr]} value={M.effectiveVolume(project, clip, tr)}
                    inherited={clip.volumes[tr] == null}
                    onChange={(v) => setProject(M.setClipVolume(project, clip.id, tr, v))} />
                  {clip.volumes[tr] != null && (
                    <button className="link" onClick={() => setProject(M.setClipVolume(project, clip.id, tr, null))}>
                      Suivre le réglage global</button>)}
                </div>))}
              <div className="lbl">Réaction d'un pote</div>
              {clip.friend ? (
                <div className="friendbox">
                  <div><b>{clip.friend.name}</b> <span className="note">(sa webcam, son son vient de ta piste Discord)</span></div>
                  <div className="seg full">
                    {Object.entries(M.REACTION_MODES).map(([k, v]) => (
                      <button key={k} className={clip.friend.mode === k ? 'on' : ''}
                        onClick={() => setProject(M.setFriend(project, clip.id, { mode: k }))}>{v}</button>))}
                  </div>
                  {clip.friend.mode === 'pip' ? (
                    <select value={clip.friend.pos || (project.fmt === '9x16' ? 'tr' : 'br')}
                      onChange={(e) => setProject(M.setFriend(project, clip.id, { pos: e.target.value }))}>
                      {Object.entries(M.PIP_POSITIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  ) : (
                    <div className="row">
                      <span className="note">À {M.fmtTime(clip.friend.cutT)}</span>
                      <button className="btn ghost sm" onClick={() => setProject(M.setFriend(project, clip.id, { cutT: Math.round((clip.start + player.local) * 100) / 100 }))}>Placer ici</button>
                      <select value={clip.friend.cutDur} onChange={(e) => setProject(M.setFriend(project, clip.id, { cutDur: Number(e.target.value) }))}>
                        {M.CUT_DURATIONS.map((d) => <option key={d} value={d}>{d} s</option>)}
                      </select>
                    </div>
                  )}
                  <button className="link" onClick={() => setProject(M.setFriend(project, clip.id, null))}>Retirer la réaction</button>
                </div>
              ) : together.length ? (
                <div className="row">
                  <select value={askTo} onChange={(e) => setAskTo(e.target.value)}>
                    {together.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                  <button className="btn ghost sm" onClick={async () => {
                    try {
                      await api.friendsRequest(session.stream.folder, { start: clip.start, end: clip.end, moments: clip.moments }, askTo);
                      setFriendMsg(`Demande envoyée à ${askTo}. Sa réaction arrivera ici toute seule.`);
                    } catch (e) { setFriendMsg(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
                  }}>Demander sa réaction</button>
                </div>
              ) : <div className="note">Aucun ami de confiance en chat partagé avec toi pendant ce clip.</div>}
              {friendMsg && <div className="note friendmsg">{friendMsg}</div>}
              <div data-tour="voices">
                <div className="lbl">Ce que disent tes coéquipiers</div>
                <VoicePicker project={project} setProject={setProject} clip={clip} agents={agents}
                  team={M.teamOf(session.roster, clip, session.player, potes)} potes={potes} mates={discordMates}
                  onMate={(name) => {
                    const next = { ...discordMates, [name]: (discordMates[name] || 0) + 1 };
                    setDiscordMates(next);
                    api.updateSettings({ discordMates: { [name]: next[name] } }).catch(() => {});
                  }}
                  onLearn={(who) => {
                    const next = M.learnPote(potes, who);
                    if (next === potes) return;
                    setPotes(next);                     // les autres phrases de ce pote reçoivent son agent tout de suite
                    api.updateSettings({ potes: next }).catch(() => {});
                  }}
                  now={Math.round((clip.start + player.local) * 100) / 100} />
              </div>
              <div data-tour="chat">
                <div className="lbl">Chat du live (Twitch) sur la vidéo</div>
                <ChatPicker project={project} setProject={setProject} clip={clip} chat={session.chat || []} source="live"
                  now={Math.round((clip.start + player.local) * 100) / 100} />
              </div>
              <div data-tour="gamechat" style={{ marginTop: 12 }}>
                <div className="lbl">Chat en jeu (Valorant) sur la vidéo</div>
                <ChatPicker project={project} setProject={setProject} clip={clip} gameBusy={gameChatBusy} source="game"
                  now={Math.round((clip.start + player.local) * 100) / 100} />
              </div>
              <div className="lbl" style={{ marginTop: 14 }}>✨ Effets</div>
              <EffectsPanel project={project} setProject={setProject} clip={clip} speech={session.speech}
                now={Math.round((clip.start + player.local) * 100) / 100} />
              <button className="btn ghost danger" style={{ marginTop: 14 }}
                onClick={() => { setProject(M.removeClip(project, clip.id)); setSelected(null); }}>Retirer ce clip</button>
            </>
          ) : <div className="note">Sélectionne un clip dans la timeline.</div>}

          {!project.youtube && <TiktokPanel project={project} setProject={setProject} speech={session.speech} discordSpeech={session.discordSpeech} />}

          <h3 style={{ marginTop: 26 }} data-tour="subs">Sous-titres</h3>
          <label className="check"><input type="checkbox" checked={project.texts.subtitles}
            onChange={(e) => setProject({ ...project, texts: { ...project.texts, subtitles: e.target.checked } })} /> Sous-titres sur toute la vidéo (auto, mot par mot)</label>
          {project.texts.subtitles && (
            <div className="row sub-styles" role="radiogroup" aria-label="Style des sous-titres">
              {M.SUB_STYLES.map(([id, label]) => (
                <button key={id} className={'btn ghost sm' + (M.subStyleOf(project) === id ? ' on' : '')} role="radio"
                  aria-checked={M.subStyleOf(project) === id}
                  onClick={() => setProject({ ...project, texts: { ...project.texts, subStyle: id } })}>{label}</button>))}
            </div>)}
          {project.texts.subtitles && clip && !clip.teaser && (
            <div className="subs">
              {subsJob && !subsJob.error && <div className="note">Écoute de ta voix et écriture des sous-titres…</div>}
              {subsJob && subsJob.error && <div className="bad">Sous-titres impossibles : {subsJob.error}</div>}
              {clip.subs && clip.subs.length === 0 && <div className="note">Rien n'a été dit dans ce clip.</div>}
              {clip.subs && clip.subs.length > 1 && (
                <div className="row" style={{ gap: 10, marginBottom: 4 }}>
                  <span className="note">{clip.subs.filter((l) => !l.off).length}/{clip.subs.length} affichées</span>
                  <button className="link" onClick={() => setProject(M.setLineOn(project, clip.id, null, true))}>Tout cocher</button>
                  <button className="link" onClick={() => setProject(M.setLineOn(project, clip.id, null, false))}>Tout décocher</button>
                </div>)}
              {clip.subs && clip.subs.map((line, i) => (
                <div key={`${line.start}-${M.lineText(line)}`} className={'subline' + (line.off ? ' off' : '')}>
                  <input type="checkbox" checked={!line.off} title={line.off ? 'Ligne cachée : coche pour l’afficher' : 'Décoche pour cacher cette ligne (le texte est gardé)'}
                    onChange={(e) => setProject(M.setLineOn(project, clip.id, i, e.target.checked))} />
                  <button className="link" title="Écouter ce passage" onClick={() => seekStream(clip, line.start)}>{M.fmtTime(line.start - clip.start)}</button>
                  <textarea rows={2} defaultValue={M.lineText(line)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.blur(); } }}
                    onBlur={(e) => { if (e.target.value !== M.lineText(line)) setProject(M.setLineText(project, clip.id, i, e.target.value)); }} />
                  <button className="link danger" title="Supprimer la ligne" onClick={() => setProject(M.setLineText(project, clip.id, i, ''))}>✕</button>
                </div>))}
              {clip.subs && (
                <div className="row" style={{ marginTop: 6 }}>
                  <button className="btn ghost sm" onClick={() => {
                    const here = project.clips[player.idx]?.id === clip.id ? clip.start + player.local : clip.start;
                    setProject(M.addLine(project, clip.id, here, 'Ton texte'));
                  }}>+ Ajouter une ligne ici</button>
                  <button className="link" onClick={() => { if (window.confirm('Réécrire les sous-titres de ce clip ? Tes corrections seront perdues.')) setProject(M.updateClip(project, clip.id, { subs: null })); }}>Regénérer</button>
                </div>)}
              <div className="note">Décoche une ligne pour la cacher. Clique dans une ligne pour corriger une faute ou écrire une blague. Entrée pour valider.</div>
            </div>)}

          <h3 style={{ marginTop: 26 }}>Textes à l'écran</h3>
          <label className="check"><input type="checkbox" checked={project.texts.enabled}
            onChange={(e) => setProject({ ...project, texts: { ...project.texts, enabled: e.target.checked } })} /> Activer</label>
          {project.texts.enabled && (
            <>
              <label className="check"><input type="checkbox" checked={project.texts.ace}
                onChange={(e) => setProject({ ...project, texts: { ...project.texts, ace: e.target.checked } })} /> « ACE »</label>
              <label className="check"><input type="checkbox" checked={project.texts.killCounter}
                onChange={(e) => setProject({ ...project, texts: { ...project.texts, killCounter: e.target.checked } })} /> Compteur de kills</label>
              <label className="check"><input type="checkbox" checked={project.texts.mates !== false}
                onChange={(e) => setProject({ ...project, texts: { ...project.texts, mates: e.target.checked } })} /> Clutch / ace des mates (« CLUTCH DE BOM »)</label>
              <input placeholder="Pseudo (optionnel)" value={project.texts.pseudo}
                onChange={(e) => setProject({ ...project, texts: { ...project.texts, pseudo: e.target.value } })} />
            </>)}
        </section>
      </div>

      <div className="mixer" data-tour="mixer">
        <div className="mixer-title">Mixeur<span className="note">tout le montage</span></div>
        {M.TRACKS.map((tr) => (
          <Fader key={tr} label={M.TRACK_LABELS[tr]} value={project.volumes[tr]}
            onChange={(v) => setProject(M.setGlobalVolume(project, tr, v))} />))}
        <BgmPanel project={project} setProject={setProject} tracks={musicTracks} />
        <div className="mixer-hint">
          <label className="check" title="Chaque son est remis à niveau, la musique baisse quand tu parles, et le volume final suit TikTok / YouTube.">
            <input type="checkbox" checked={project.autoMix !== false} onChange={(e) => setProject({ ...project, autoMix: e.target.checked })} />
            <b>Mixage auto</b></label>
          {session.tracks && session.tracks.mic && (
            <label className="check" data-tour="cleanmic" title="Le micro est coupé entre tes phrases : on n'entend plus le clavier ni la souris. Ta voix n'est pas touchée.">
              <input type="checkbox" checked={project.cleanMic === true} onChange={(e) => setProject({ ...project, cleanMic: e.target.checked })} />
              <b>Sans clavier ni souris</b></label>)}
          <div className="note">{project.autoMix !== false
            ? 'Ta voix reste devant : le jeu et la musique sont remis à niveau et baissent quand tu parles. 100 % = niveau idéal.'
            : "Volumes bruts : chaque piste garde son volume d'origine."}
            {project.volumes.music === 0 && ' Musique coupée : évite les problèmes de droits.'}</div>
        </div>
      </div>

      <div onPointerDownCapture={() => peek && setPeek(null)}><Timeline project={project} setProject={setProject} selected={selected} setSelected={setSelected} player={player}
        speech={session.speech} advanced={advanced} onAdvanced={toggleAdvanced} onText={(id) => { setAdvanced(true); setTextSel(id); }} /></div>

      {showTour && tourSteps(EDITOR_TOUR, tourSeen).length > 0 && <Tour steps={tourSteps(EDITOR_TOUR, tourSeen)} onDone={onTourDone} />}

      {camOpen && (
        <CamEditor videoSrc={session.stream.video ? `file:///${session.stream.video}` : null}
          time={clip ? clip.start + (player.idx >= 0 && project.clips[player.idx] === clip ? player.local : 0) : 0}
          cam={cam} detected={session.camDetected}
          onApply={async (rect, remember) => {
            setProject({ ...project, cam: { ...rect, enabled: true } });
            if (remember) await api.updateSettings({ cam: { ...rect, enabled: true, auto: false } });
            setCamOpen(false);
          }}
          onAuto={async () => {
            const d = session.camDetected;
            setProject({ ...project, cam: { x: d.x, y: d.y, w: d.w, h: d.h, enabled: true, auto: true } });
            await api.updateSettings({ cam: { enabled: true, auto: true } });
            setCamOpen(false);
          }}
          onSearch={session.stream.video && session.stream.folder && !session.parts
            ? async () => (await api.engine('find-cam', { folder: session.stream.folder })).cam : null}
          onNone={() => { setProject({ ...project, cam: { enabled: false } }); setCamOpen(false); }}
          onClose={() => setCamOpen(false)} />
      )}
      {exportState && (
        <div className="toast">
          {exportState.error ? <span className="bad">Échec de l'export : {exportState.error}</span> : (
            <>
              <div>{exportState.message}</div>
              <div className="bar"><div style={{ width: `${Math.round((exportState.fraction || 0) * 100)}%` }} /></div>
              {exportState.post && exportState.fraction >= 1 && <PostIdea post={exportState.post} />}
              {exportState.output && exportState.fraction >= 1 && (
                <div className="row export-next">
                  <div className="export-drag" draggable title="Glisse la vidéo dans CapCut, TikTok Studio ou YouTube Studio"
                    onDragStart={(e) => { e.preventDefault(); api.dragClip(exportState.output); }}>⇱ Glisse la vidéo</div>
                  <CapcutButton file={exportState.output} />
                </div>)}
            </>)}
          <button className="link" onClick={() => setExportState(null)}>Fermer</button>
        </div>)}
    </div>
  );
}
