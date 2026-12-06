// « Bot Discord » (Sky, 06/12) : chaque streamer a son propre bot (gratuit, il tourne dans Sklip, sur son PC).
// Pendant l'enregistrement, le bot entre dans le vocal où sont les membres qui ont le rôle « Sklip » et note qui parle
// et quand (jamais le son). À l'analyse, chaque phrase Discord est donnée au bon pote, puis à son agent.
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { BotTuto } from './news.jsx';

const PORTAL = 'https://discord.com/developers/applications';

// Ce qui manque sur un serveur (main/discord-bot.js guildProblem) → quoi faire, en clair.
const FIX = {
  perm: { text: "Le bot n'a pas la permission « Gérer les rôles » : il ne peut pas créer le rôle « Sklip » ni le donner avec /sklip.",
    how: "Clique « Donner la permission », choisis Autoriser (l'admin du serveur doit le faire si ce n'est pas toi)." },
  role: { text: "Pas encore de rôle « Sklip » sur ce serveur.", how: 'Donne la permission « Gérer les rôles » au bot : il le crée tout seul.' },
  order: { text: 'Le rôle du bot est sous le rôle « Sklip » : /sklip ne peut pas le donner.',
    how: "Discord → Paramètres du serveur → Rôles : glisse le rôle « Sklip » du bot (gris, avec l'icône de robot) au-dessus du rôle « Sklip »." },
  command: { text: "La commande /sklip n'a pas pu être ajoutée.", how: "Rouvre le lien d'invitation de ce serveur et Autorise : il ajoute la permission des commandes." },
  members: { text: "Personne n'a encore le rôle « Sklip ».", how: 'Dis à tes potes de taper /sklip dans Discord.' },
};

function GuildChecks({ guilds }) {
  if (!guilds.length) return <div className="note">Le bot n'est sur aucun serveur : utilise le lien ci-dessous.</div>;
  return (
    <div className="gchecks">
      {guilds.map((g) => {
        const fix = g.problem && FIX[g.problem];
        return (
          <div key={g.id} className={'gcheck' + (fix && g.problem !== 'members' ? ' warn' : '')}>
            <div className="row nowrap">
              <b>{g.name}</b>
              <span className="note">{fix ? (g.problem === 'members' ? '· presque prêt' : '· à régler') : `✓ prêt · ${g.members} pote${g.members > 1 ? 's' : ''} avec le rôle`}</span>
              {(g.problem === 'perm' || g.problem === 'role' || g.problem === 'command') && (
                <button className="btn ghost sm" onClick={() => api.discordOpen(g.invite)}>Donner la permission</button>)}
            </div>
            {fix && <div className="note">{fix.text} <b>{fix.how}</b></div>}
          </div>);
      })}
    </div>);
}

export function DiscordBotBlock() {
  const [st, setSt] = useState(null);
  useEffect(() => {
    api.discordStatus().then(setSt);
    return api.onDiscordState((s) => setSt(s));
  }, []);
  const [tuto, setTuto] = useState(false);
  if (!st) return null;
  return (
    <>
      {st.hasKey ? <BotOn st={st} setSt={setSt} /> : <BotSetup setSt={setSt} />}
      <button className="link" onClick={() => setTuto(true)}>📖 Revoir le tuto du bot</button>
      {tuto && <BotTuto title="Le bot Discord Sklip" onClose={() => setTuto(false)} />}
    </>);
}

function BotSetup({ setSt }) {
  const [key, setKey] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(null);
    try { setSt(await api.discordSetKey(key)); setKey(''); } catch (e) { setErr(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
    setBusy(false);
  };
  return (
    <div className="dbot">
      <p className="note">Ton bot entre dans le vocal Discord pendant tes enregistrements et note <b>qui parle et quand</b> (jamais
        le son). Les phrases de tes potes sont alors données au bon agent dans les clips. Gratuit, il tourne dans Sklip.</p>
      <ol className="dbot-steps">
        <li><button className="link" onClick={() => api.discordOpen(PORTAL)}>Ouvre le portail Discord</button> → <b>New Application</b>, nomme-la <b>exactement « Sklip »</b>.</li>
        <li>Onglet <b>Bot</b> : active <b>Server Members Intent</b>, enregistre.</li>
        <li>Toujours dans <b>Bot</b> : <b>Reset Token</b> puis <b>Copy</b>, et colle la clé ici.</li>
      </ol>
      <div className="row">
        <input type="password" className="dbot-key" value={key} placeholder="Clé du bot (elle reste chiffrée sur ce PC)"
          onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && key.trim() && save()} />
        <button className="btn" disabled={!key.trim() || busy} onClick={save}>{busy ? 'Connexion…' : 'Connecter le bot'}</button>
      </div>
      {err && <div className="bad">{err}</div>}
    </div>);
}

function BotOn({ st, setSt }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(st.invite); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* presse-papiers refusé */ }
  };
  const n = (st.guilds || []).length;
  const line = st.state === 'ready' ? <><b>Bot connecté</b> ({st.tag}) · {n} serveur{n > 1 ? 's' : ''}</>
    : st.state === 'connecting' ? <>Connexion du bot…</>
      : st.state === 'error' ? <b>Bot pas connecté</b> : <>Bot arrêté</>;
  return (
    <div className="dbot">
      <div className="twitch on">
        <div>{line}
          {st.channel && <div className="note">🎧 Dans le vocal « {st.channel} » : il note qui parle.</div>}
          {!st.channel && st.state === 'ready' && <div className="note">Il entre dans ton vocal quand tu enregistres et qu'un membre « Sklip » est avec toi.</div>}
          {st.note && <div className="note">{st.note}</div>}
          {st.rename && <div className="bad">Ton bot s'appelle « {st.tag} » : renomme-le « Sklip » (portail Discord → Bot → Username),
            sinon les bots Sklip des autres streamers ne le reconnaîtront pas et vous serez deux dans le vocal.</div>}
          {st.state === 'ready' && st.owner && <div className="note">Il suit le vocal de {st.owner} (le compte qui a créé le bot).</div>}
          {st.error && <div className="bad">{st.error}</div>}</div>
        <div className="row">
          {st.state === 'error' && <button className="btn ghost sm" onClick={async () => setSt(await api.discordRestart())}>Réessayer</button>}
          <button className="btn ghost sm" onClick={async () => { if (window.confirm('Retirer la clé du bot de ce PC ?')) setSt(await api.discordRemoveKey()); }}>Retirer la clé</button>
        </div>
      </div>
      {st.state === 'ready' && <GuildChecks guilds={st.guilds || []} />}
      {st.invite && (
        <div className="field"><label>Ajouter le bot à un serveur</label>
          <div className="row">
            <button className="btn ghost sm" onClick={() => api.discordOpen(st.invite)}>Ouvrir le lien</button>
            <button className="btn ghost sm" onClick={copy}>{copied ? 'Lien copié ✓' : 'Copier le lien'}</button>
            <span className="note">À envoyer à l'admin d'un serveur qui n'est pas à toi.</span>
          </div></div>)}
      <p className="note">Sur chaque serveur, le bot crée le rôle <b>« Sklip »</b>. Tes potes tapent <b>/sklip</b> dans Discord pour le
        prendre (ou le retirer) : seuls ceux qui l'ont sont suivis. Si le bot Sklip d'un autre streamer est déjà dans le vocal,
        le tien reste dehors et récupère ses notes à la fin de ton enregistrement (avec ta connexion Twitch, par le serveur Sklip).</p>
    </div>);
}
