// Nouveautés après une mise à jour (Sky 06/12 : « le lien pour inviter le bot sur Sklip, avec un tuto pour les maj »).
// Montrées une fois à ceux qui utilisaient déjà Sklip ; un nouvel utilisateur les voit marquées lues à la fin de
// l'assistant de départ. Revoir le tuto : bouton dans Réglages → Bot Discord.
import { useEffect, useState } from 'react';
import { api } from './api.js';

const PORTAL = 'https://discord.com/developers/applications';

export const NEWS = ['bot-discord'];

export function unseenNews(settings) {
  const seen = (settings && settings.newsSeen) || {};
  return NEWS.filter((id) => !seen[id]);
}

export const allNewsSeen = () => Object.fromEntries(NEWS.map((id) => [id, true]));

/** Le tuto du bot Discord, page par page. onSetup : aller à Réglages → Bot Discord. */
export function BotTuto({ onClose, onSetup, title = 'Nouveau : le bot Discord Sklip' }) {
  const [page, setPage] = useState(0);
  const [bot, setBot] = useState(null);                  // lien d'invitation (connu une fois la clé collée)
  useEffect(() => { api.discordStatus().then(setBot).catch(() => {}); }, []);
  const go = (url) => api.discordOpen(url);
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(bot.invite).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {});
  const toSettings = onSetup && <button className="link" onClick={onSetup}>Réglages → Bot Discord</button>;
  const pages = [
    { h: 'À quoi il sert', body: (
      <>
        <p>Quand tes potes parlent sur Discord pendant ton live, Sklip met maintenant <b>leur agent</b> à côté de leurs
          phrases dans tes clips, tout seul.</p>
        <p>Pour ça, ton bot entre dans le vocal pendant que tu enregistres et note <b>qui parle et quand</b>.
          Il n'enregistre <b>jamais le son</b> (ce sont tes pistes audio, sur ton PC, comme avant).</p>
        <p className="note">Gratuit : le bot tourne dans Sklip, sur ton PC. Un bot par streamer, et un seul bot Sklip
          entre dans un même vocal : les autres récupèrent ses notes à la fin (avec la connexion Twitch).</p>
      </>) },
    { h: '1. Crée ton bot (3 min)', body: (
      <ol className="tuto-list">
        <li>Ouvre le <button className="link" onClick={() => go(PORTAL)}>portail des développeurs Discord ↗</button>{' '}
          (connecte-toi avec ton compte Discord si besoin).</li>
        <li><b>New Application</b>, nomme-la <b>exactement « Sklip »</b> (c'est à ce nom que les bots Sklip se reconnaissent
          pour ne pas entrer à deux dans le même vocal), accepte les conditions.</li>
        <li>Onglet <b>Bot</b> : active <b>Server Members Intent</b>, puis <b>Save Changes</b>.</li>
        <li>Toujours dans <b>Bot</b> : <b>Reset Token</b> puis <b>Copy</b>.</li>
        <li>Colle la clé dans {toSettings || <b>Réglages → Bot Discord</b>} → <b>Connecter le bot</b>. Elle reste chiffrée
          sur ton PC : ne la donne à personne.</li>
      </ol>) },
    { h: '2. Invite-le sur ton serveur', body: (
      <ol className="tuto-list">
        <li>{bot && bot.invite
          ? <><button className="link" onClick={() => go(bot.invite)}>Ouvre le lien d'invitation de ton bot ↗</button>, </>
          : <>Une fois la clé collée, ouvre le lien d'invitation (dans {toSettings || <b>Réglages → Bot Discord</b>}), </>}
          choisis ton serveur, <b>Autoriser</b>.</li>
        <li>Le bot crée tout seul le rôle <b>« Sklip »</b>.</li>
        <li>Un serveur qui n'est pas à toi : {bot && bot.invite
          ? <button className="link" onClick={copy}>{copied ? 'lien copié ✓' : 'copie le lien'}</button>
          : <b>Copier le lien</b>} et envoie-le à son admin.</li>
        <li>Sklip vérifie chaque serveur et te dit s'il manque quelque chose (permission, ordre des rôles…).</li>
      </ol>) },
    { h: '3. Ce que font tes potes', body: (
      <>
        <p>Rien à installer. Dans Discord, ils tapent <b>/sklip</b> une fois : ils prennent le rôle « Sklip ».
          Retaper /sklip l'enlève.</p>
        <p>Ceux sans le rôle sont ignorés : leur voix est toujours dans ta piste Discord, mais le bot ne note pas
          quand ils parlent.</p>
        <p>Le bot suit <b>ton</b> vocal : il entre dans le salon où tu es, dès qu'un membre « Sklip » est avec toi. Ta propre
          voix n'est jamais notée (elle est déjà sur ta piste micro).</p>
        <p>Dans l'éditeur, choisis une fois qui dit une phrase Discord : Sklip retient ce pote (🔗 dans « Mes potes »)
          et met son agent tout seul ensuite.</p>
      </>) },
  ];
  const last = page === pages.length - 1;
  return (
    <div className="modal-back">
      <div className="modal news">
        <div className="news-top"><b>{title}</b><span className="note">{page + 1} / {pages.length}</span></div>
        <h3>{pages[page].h}</h3>
        <div className="news-body">{pages[page].body}</div>
        <div className="row modal-actions">
          <button className="link" onClick={onClose}>{last ? 'Fermer' : 'Plus tard'}</button>
          <span style={{ flex: 1 }} />
          {page > 0 && <button className="btn ghost sm" onClick={() => setPage(page - 1)}>Retour</button>}
          {!last && <button className="btn sm" onClick={() => setPage(page + 1)}>Suivant</button>}
          {last && onSetup && <button className="btn sm" onClick={onSetup}>Configurer le bot</button>}
        </div>
      </div>
    </div>);
}
