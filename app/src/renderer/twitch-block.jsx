import { useEffect, useState } from 'react';
import { api } from './api.js';

export function TwitchBlock() {
  return (<><TwitchConnect /><PrivacyNote /></>);
}

function TwitchConnect() {
  const [st, setSt] = useState({ connected: false });
  const [code, setCode] = useState(null);
  useEffect(() => {
    api.twitchStatus().then(setSt);
    return api.onTwitchStatus((s) => { setSt(s); setCode(null); });
  }, []);
  if (st.connected) {
    return (
      <div className="twitch on">
        <div><b>Connecté à Twitch</b> en tant que {st.user?.name}</div>
        <button className="btn ghost sm" onClick={async () => setSt(await api.twitchLogout())}>Se déconnecter</button>
      </div>);
  }
  if (code) {
    return (
      <div className="twitch">
        <div>Une page Twitch s'est ouverte. Vérifie que ce code s'affiche, puis clique sur <b>Activer</b> :
          <div className="code">{code.userCode}</div>
          <span className="note">En attente de ta validation…</span></div>
        <button className="btn ghost sm" onClick={() => { api.twitchCancelLogin(); setCode(null); }}>Annuler</button>
      </div>);
  }
  return (
    <div className="twitch">
      <div><b>Twitch</b><div className="note">Pour les raids, les viewers, le chat et les clips de tes viewers.</div>
        {st.error && <div className="bad">{st.error}</div>}</div>
      <button className="btn" onClick={async () => setCode(await api.twitchLogin())}>Se connecter avec Twitch</button>
    </div>);
}

/**
 * Confidentialité (Sky, 29/11 : « on doit se connecter avec Twitch, ils ont accès à nos infos ? »).
 * Visible avant de se connecter. À garder vrai : seul scope demandé = user:read:chat (main/twitch.js).
 */
export function PrivacyNote({ open = false }) {
  return (
    <details className="privacy" open={open}>
      <summary>🔒 Ce que Sklip voit (et ne voit pas)</summary>
      <p>Tu te connectes <b>sur la page officielle de Twitch</b> : Sklip ne voit jamais ton mot de passe. Twitch t'affiche
        ce que Sklip demande, et il ne demande <b>qu'une seule chose : lire le chat de ton live</b>.</p>
      <div className="privacy-cols">
        <div>
          <b>Sklip n'a pas accès à</b>
          <ul>
            <li>ton e-mail, ton mot de passe, ton téléphone</li>
            <li>tes messages privés (chuchotements)</li>
            <li>tes abonnés payants, tes revenus, tes paiements</li>
            <li>tes réglages de chaîne et de modération</li>
            <li>écrire ou publier quoi que ce soit à ta place</li>
          </ul>
        </div>
        <div>
          <b>Ce qu'il voit</b> (déjà public sur ta chaîne)
          <ul>
            <li>ton pseudo</li>
            <li>le chat pendant ton live</li>
            <li>les raids, les clips, les viewers, la catégorie</li>
          </ul>
        </div>
      </div>
      <p><b>Tout reste sur ton PC.</b> Tes vidéos, ton micro et ton Discord sont analysés ici. La connexion Twitch est rangée
        chiffrée sur ton ordi. Pas de compte, pas de pub, pas de statistiques : rien ne remonte chez le créateur de Sklip.
        Seule exception, si tu utilises « Amis de confiance » : le serveur Sklip voit ton pseudo Twitch pour savoir à qui
        envoyer les extraits de réaction (effacés dès qu'ils sont récupérés, au plus tard après 7 jours).</p>
      <p className="note">Tu peux retirer l'accès quand tu veux : Twitch → Paramètres → Connexions → Sklip → Déconnecter
        (ou « Se déconnecter » ici). Le code de Sklip est public sur GitHub.</p>
    </details>);
}
