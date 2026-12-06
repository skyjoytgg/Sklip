// Bot Discord Sklip (Sky, 06/12) : pendant l'enregistrement OBS, le bot du streamer entre dans le salon vocal où est
// un membre qui a le rôle « Sklip » et note QUI parle et QUAND. Il n'enregistre aucun son (les pistes audio restent
// capturées par Sklip sur le PC). À l'analyse, chaque phrase de la piste Discord est donnée au pote qui parlait,
// puis « Mes potes » (Discord ↔ Valorant) donne son pseudo en jeu et donc son agent.
//
// Règles :
// - le bot suit le vocal du streamer (le compte Discord qui a créé le bot) : il n'entre que dans le salon où il est,
//   et seulement s'il y a au moins un membre « Sklip » avec lui (Sky 06/12 : « il suit le vocal ») ;
// - seuls les membres avec le rôle « Sklip » (pas le rôle automatique du bot) sont notés, jamais le streamer lui-même
//   (sa voix n'est pas dans la piste Discord : la noter ferait donner des phrases de ses potes au streamer) ;
// - un seul bot Sklip par salon : si le bot d'un autre streamer Sklip est déjà là, le nôtre n'entre pas ;
// - le bot n'entre que pendant l'enregistrement et repart à la fin (sa présence dit aux potes que ça tourne) ;
// - le bot crée le rôle « Sklip » s'il manque (permission « Gérer les rôles ») et chacun le prend ou le retire
//   avec /sklip, sans demander à un admin ;
// - vocal partagé (Sky 06/12) : le bot qui est dans le vocal dépose « qui parle quand » sur le serveur Sklip (tableau
//   du salon, effacé au bout de 2 jours), y compris son streamer ; le Sklip resté dehors le relit à la fin de son
//   enregistrement pour les moments où il était bloqué. Sans connexion Twitch, rien n'est partagé.
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const ROLE = 'sklip';
const ROLE_COLOR = 0x9146ff;
// Voir les salons (1 << 10) + Se connecter (1 << 20) + Gérer les rôles (1 << 28).
const INVITE_PERMISSIONS = String((1 << 10) + (1 << 20) + (1 << 28));
const COMMAND = { name: 'sklip', description: 'Prendre ou retirer le rôle Sklip (Sklip note quand tu parles pendant les lives)' };

/** Une clé de bot a la forme « id en base64 . horodatage . signature ». */
function validKey(key) {
  return typeof key === 'string' && /^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/.test(key.trim());
}

/** L'identifiant de l'application Discord, écrit en base64 au début de la clé (pas besoin de le demander). */
function appIdFromKey(key) {
  if (!validKey(key)) return null;
  try {
    const id = Buffer.from(key.trim().split('.')[0], 'base64').toString('utf8');
    return /^\d{15,22}$/.test(id) ? id : null;
  } catch { return null; }
}

/** Lien à envoyer aux admins des serveurs : ajoute le bot avec juste les permissions utiles (guildId : serveur déjà choisi). */
function inviteUrl(appId, guildId) {
  if (!appId) return null;
  const g = guildId ? `&guild_id=${guildId}&disable_guild_select=true` : '';
  return `https://discord.com/oauth2/authorize?client_id=${appId}&scope=bot%20applications.commands&permissions=${INVITE_PERMISSIONS}${g}`;
}

/**
 * Ce qui manque sur un serveur, dans l'ordre où le régler (null = tout est prêt).
 * r : { manageRoles, role, assignable, command, members }
 */
function guildProblem(r) {
  if (!r.manageRoles && !r.role) return 'perm';     // pas le droit de créer le rôle
  if (!r.role) return 'role';
  if (!r.manageRoles) return 'perm';                // /sklip ne pourra pas donner le rôle
  if (!r.assignable) return 'order';                // rôle du bot sous le rôle « Sklip »
  if (!r.command) return 'command';
  if (!r.members) return 'members';
  return null;
}

/** Le rôle « Sklip » donné par les humains (Discord crée aussi un rôle « Sklip » automatique pour le bot : exclu). */
const isSklipRole = (r) => !!r && String(r.name).toLowerCase() === ROLE && !r.managed;
const hasRole = (m) => !!m && !!m.user && !m.user.bot && [...m.roles.cache.values()].some(isSklipRole);
// Le bot d'un autre streamer : reconnu à son nom (le tuto demande d'appeler son bot « Sklip »).
const isOtherSklipBot = (m, selfId) => !!m && !!m.user && m.user.bot && m.id !== selfId && /sklip/i.test(m.user.username);

/**
 * Le salon où aller : celui où est le streamer (owners : ses comptes Discord), s'il y a avec lui au moins un membre
 * « Sklip » et pas d'autre bot Sklip. channels : [{ id, name, members: [member] }] (salons vocaux du serveur).
 * Renvoie { channel, blockedBy, alone } : blockedBy = son salon, déjà suivi par un autre bot ; alone = son salon,
 * mais sans membre « Sklip ».
 */
// Identifiants Discord (nombres en texte) comparés sans perte de précision.
const idLess = (a, b) => a.length !== b.length ? a.length < b.length : a < b;

function pickChannel(channels, selfId, owners) {
  const own = owners instanceof Set ? owners : new Set(owners || []);
  const ch = channels.find((c) => c.members.some((m) => own.has(m.id)));
  if (!ch) return { channel: null, blockedBy: null, alone: null };
  // Un bot Sklip déjà dans le salon y reste. Deux entrés en même temps (deux streamers qui lancent l'enregistrement
  // ensemble) : celui au plus petit identifiant reste, l'autre sort (les deux font le même calcul : pas de va-et-vient).
  const inside = ch.members.some((m) => m.id === selfId);
  if (ch.members.some((m) => isOtherSklipBot(m, selfId) && (!inside || idLess(String(m.id), String(selfId))))) {
    return { channel: null, blockedBy: ch, alone: null };
  }
  if (!ch.members.some((m) => hasRole(m) && !own.has(m.id))) return { channel: null, blockedBy: null, alone: ch };
  return { channel: ch, blockedBy: null, alone: null };
}

/**
 * Qui parle quand, écrit dans <dossier de capture>/speakers.json : { v, spans: [{ id, name, user, start, end }] }
 * (heure du PC en secondes, comme capture.json). Réécrit à chaque fin de prise de parole : rien n'est perdu si
 * Sklip se ferme pendant le live.
 */
const MAX_SPAN = 30e3;        // une prise de parole de plus de 30 s d'un bloc : fin jamais reçue (départ, coupure)
const FLUSH_EVERY = 4;        // dépôt sur le serveur toutes les 4 × 5 s
const SHARED_WAIT = 40e3;     // fin d'enregistrement : le temps que l'autre bot dépose ses dernières notes

/** Tableau du salon sur le serveur Sklip : empreinte du serveur et du salon Discord (rien de lisible). */
const roomOf = (guildId, channelId) => crypto.createHash('sha256').update(`sklip-voice:${guildId}:${channelId}`).digest('hex');

class SpeakerLog {
  /** onSpan(span, room) : chaque prise de parole finie dont la parole a un salon partagé (room). */
  constructor(file, { now = () => Date.now(), onSpan = null } = {}) {
    this.file = file; this.now = now; this.onSpan = onSpan; this.open = new Map(); this.spans = [];
  }

  start(id, who) {
    if (!this.open.has(id)) this.open.set(id, { ...who, start: this.now() });
  }

  end(id) {
    const o = this.open.get(id);
    if (!o) return;
    this.open.delete(id);
    const end = Math.min(this.now(), o.start + MAX_SPAN);
    if (end - o.start < 150) return;            // clic de micro, pas une phrase
    const span = { id, name: o.name, user: o.user, start: o.start / 1000, end: end / 1000 };
    if (o.self) span.self = true;
    if (o.room && this.onSpan) this.onSpan(span, o.room);
    if (o.self) return;                         // le streamer : seulement pour l'autre Sklip (pas dans sa piste Discord)
    this.spans.push(span);
    this.save();
  }

  /** Notes du bot d'un autre streamer (vocal partagé), ajoutées sans doublon. */
  addShared(list) {
    const key = (x) => `${x.id}@${Math.round(x.start * 10)}`;
    const have = new Set(this.spans.map(key));
    let n = 0;
    for (const x of list) {
      if (have.has(key(x))) continue;
      have.add(key(x));
      this.spans.push({ id: x.id, name: x.name, user: x.user, start: x.start, end: x.end, shared: x.by || true });
      n++;
    }
    this.spans.sort((a, b) => a.start - b.start);
    if (n) this.save();
    return n;
  }

  /** Toutes les 5 s : une parole ouverte depuis plus de 30 s est close (la fin n'arrivera pas). */
  sweep() {
    const t = this.now();
    for (const [id, o] of [...this.open]) if (t - o.start > MAX_SPAN) this.end(id);
  }

  /** Le bot quitte le salon : ceux qui parlaient sont coupés maintenant. */
  endAll() {
    for (const id of [...this.open.keys()]) this.end(id);
  }

  /** Fin de l'enregistrement : ceux qui parlent encore sont coupés maintenant. */
  close() {
    this.endAll();
    this.save();
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, spans: this.spans }));
      fs.renameSync(tmp, this.file);
    } catch { /* dossier de capture supprimé : tant pis pour ce live */ }
  }
}

/**
 * Le bot. discord.js n'est chargé qu'au démarrage (Sklip sans bot ne le charge jamais).
 * Événements : 'state' ({ state, tag, channel, guilds, error, note }).
 */
class DiscordBot extends EventEmitter {
  /** getRelay : () => client du serveur Sklip (relay.js) ou null (pas de Twitch, pas de serveur). */
  constructor({ key, log = console, libs = null, getRelay = () => null, sharedWait = SHARED_WAIT }) {
    super();
    this.key = key; this.log = log; this.libs = libs; this.getRelay = getRelay; this.sharedWait = sharedWait;
    this.outbox = new Map();                       // salon partagé → prises de parole à déposer
    this.blocked = new Map();                      // serveur → { room, name, from } : un autre bot Sklip suit le vocal
    this.blockedDone = [];                         // intervalles bloqués finis (à relire à la fin)
    this.ticks = 0;
    this.client = null; this.folder = null; this.speakers = null; this.connections = new Map();
    this.commandOk = new Map();                    // serveur → /sklip enregistré
    this.fetched = new Set();                      // serveurs dont la liste des membres est chargée (une seule fois)
    this.owners = new Set();                       // comptes Discord du streamer (créateur du bot)
    this.sweeper = null;
    this.status = { state: 'off' };
  }

  setStatus(patch) {
    this.status = { ...this.status, ...patch };
    this.emit('state', this.status);
  }

  async start() {
    if (this.client) return;
    let libs = this.libs;
    try {
      libs = libs || { djs: require('discord.js'), voice: require('@discordjs/voice') };
    } catch (e) {                                   // installation abîmée (antivirus, fichier manquant)
      this.log.warn('Bot Discord : modules introuvables :', e.message);
      this.setStatus({ state: 'error', error: 'Le bot ne peut pas démarrer sur ce PC : réinstalle Sklip (lien de téléchargement), puis réessaie.' });
      return;
    }
    this.libs = libs;
    const { Client, GatewayIntentBits } = libs.djs;
    this.client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMembers] });
    this.setStatus({ state: 'connecting', error: null });
    this.client.once('clientReady', () => this.onReady().catch((e) => this.log.warn('Bot Discord :', e.message)));
    this.client.on('guildCreate', (g) => this.prepareGuild(g).then(() => this.check(g)).catch(() => {}));
    this.client.on('voiceStateUpdate', (o, n) => {
      const g = (n || o).guild;
      if (!g) return;
      // Un pote quitte (ou change de) salon pendant qu'il parle : sa parole s'arrête là.
      const conn = this.connections.get(g.id);
      if (conn && this.speakers && o.channelId === conn.joinConfig.channelId && n.channelId !== o.channelId) this.speakers.end(o.id);
      this.check(g).catch(() => {});
    });
    this.client.on('interactionCreate', (i) => this.onCommand(i).catch((e) => this.log.warn('Bot Discord /sklip :', e.message)));
    this.client.on('error', (e) => this.log.warn('Bot Discord :', e.message));
    // Permission donnée, rôle déplacé, rôle pris avec /sklip… : la vérification des serveurs se met à jour.
    const refresh = (g) => { if (g) this.prepareGuild(g).catch(() => {}).finally(() => this.emit('state', this.status)); };
    this.client.on('roleUpdate', (_o, r) => refresh(r.guild));
    this.client.on('roleCreate', (r) => refresh(r.guild));
    this.client.on('roleDelete', (r) => refresh(r.guild));
    this.client.on('guildMemberUpdate', () => this.emit('state', this.status));
    this.client.on('guildDelete', () => this.emit('state', this.status));
    try {
      await this.client.login(this.key);
    } catch (e) {
      const bad = /token|401|invalid/i.test(String(e && e.message));
      const intents = /disallowed intents/i.test(String(e && e.message));
      this.setStatus({ state: 'error', error: intents
        ? 'Active « Server Members Intent » dans le portail Discord (onglet Bot), puis redémarre le bot.'
        : bad ? 'Clé refusée par Discord : recopie-la (onglet Bot → Reset Token).' : `Connexion impossible : ${e.message}` });
      this.client = null;
    }
  }

  async onReady() {
    const guilds = [...this.client.guilds.cache.values()];
    // Le streamer = le compte qui a créé le bot (ou les membres de son équipe de développeurs).
    try {
      const appli = await this.client.application.fetch();
      const o = appli.owner;
      if (o && o.members) for (const id of o.members.keys()) this.owners.add(id);
      else if (o) this.owners.add(o.id);
      this.ownerName = o ? (o.members ? o.name : o.username) : null;
    } catch (e) { this.log.warn('Bot Discord : créateur du bot inconnu :', e.message); }
    this.setStatus({ state: 'ready', tag: this.client.user.tag, appId: this.client.user.id, owner: this.ownerName || null,
      rename: !/sklip/i.test(this.client.user.username) });
    this.log.info(`Bot Discord connecté (${this.client.user.tag}, ${guilds.length} serveur(s))`);
    for (const g of guilds) {
      await this.prepareGuild(g).catch((e) => this.log.warn(`Bot Discord, serveur ${g.name} :`, e.message));
      await this.check(g).catch(() => {});
    }
  }

  /** Membres + rôle « Sklip » (créé s'il manque et que le bot en a le droit) + commande /sklip. */
  async prepareGuild(g) {
    // Liste des membres chargée une fois ; ensuite Discord envoie les changements (pas de rechargement à chaque rôle
    // modifié : sur un gros serveur, Discord ralentirait le bot).
    if (!this.fetched.has(g.id)) {
      await g.members.fetch().then(() => this.fetched.add(g.id)).catch(() => {});
    }
    if (!g.roles.cache.some(isSklipRole)) {
      const me = g.members.me;
      if (me && me.permissions.has(this.libs.djs.PermissionFlagsBits.ManageRoles)) {
        await g.roles.create({ name: 'Sklip', color: ROLE_COLOR, mentionable: false,
          reason: 'Rôle Sklip : le bot note quand ces membres parlent pendant les lives (aucun son enregistré)' });
        this.log.info(`Bot Discord : rôle « Sklip » créé sur ${g.name}`);
      }
    }
    if (!this.commandOk.get(g.id)) {                       // pas de permission « commandes » : pas de /sklip
      this.commandOk.set(g.id, await g.commands.set([COMMAND]).then(() => true).catch(() => false));
    }
  }

  async onCommand(i) {
    if (!i.isChatInputCommand || !i.isChatInputCommand() || i.commandName !== COMMAND.name || !i.guild) return;
    const reply = (content) => i.reply({ content, flags: this.libs.djs.MessageFlags.Ephemeral });
    const role = i.guild.roles.cache.find(isSklipRole);
    if (!role) return reply("Il n'y a pas encore de rôle « Sklip » ici : un admin doit donner au bot la permission « Gérer les rôles », ou le créer.");
    const m = await i.guild.members.fetch(i.user.id);
    const had = m.roles.cache.has(role.id);
    try {
      if (had) await m.roles.remove(role, '/sklip'); else await m.roles.add(role, '/sklip');
    } catch {
      return reply('Je ne peux pas changer ce rôle : dans les réglages du serveur, le rôle du bot Sklip doit être au-dessus du rôle « Sklip ».');
    }
    return reply(had
      ? "Rôle « Sklip » retiré : le bot ne note plus quand tu parles."
      : 'Rôle « Sklip » ajouté : pendant les lives, le bot note quand tu parles (jamais ta voix) pour que tes phrases aient ton agent dans les clips. Retape /sklip pour l\'enlever.');
  }

  /**
   * Début / fin de l'enregistrement OBS : dossier de capture (speakers.json) ou null. À la fin, renvoie la promesse de
   * relecture des notes de l'autre bot Sklip (vocal partagé), ou null : l'analyse l'attend.
   */
  setRecording(folder) {
    let fill = null;
    if (this.speakers) {
      this.speakers.close();
      this.flush();
      fill = this.fetchShared(this.speakers);
      this.speakers = null;
    }
    this.folder = folder || null;
    if (this.sweeper) { clearInterval(this.sweeper); this.sweeper = null; }
    this.joinFails = 0;
    if (this.folder) {
      this.speakers = new SpeakerLog(path.join(this.folder, 'speakers.json'), {
        onSpan: (span, room) => { if (!this.outbox.has(room)) this.outbox.set(room, []); this.outbox.get(room).push(span); },
      });
      this.sweeper = setInterval(() => {
        if (this.speakers) this.speakers.sweep();
        if (++this.ticks % FLUSH_EVERY === 0) this.flush();
      }, 5000);
      if (this.sweeper.unref) this.sweeper.unref();
    }
    if (this.client && this.client.isReady()) for (const g of this.client.guilds.cache.values()) this.check(g).catch(() => {});
    return fill;
  }

  /** Vocal partagé : dépose les prises de parole notées depuis le dernier dépôt. */
  flush() {
    if (!this.outbox.size) return;
    const relay = this.getRelay();
    const box = this.outbox;
    this.outbox = new Map();
    if (!relay || this.shareOff) return;
    for (const [room, spans] of box) {
      relay.voicePost(room, spans).catch((e) => {
        if (e.status === 404 || e.status === 400) {                 // serveur pas à jour : inutile d'insister
          if (!this.shareOff) this.log.warn('Bot Discord : le serveur Sklip ne connaît pas le vocal partagé :', e.message);
          this.shareOff = true;
          return;
        }
        this.log.warn('Bot Discord, dépôt sur le serveur Sklip :', e.message);
        const again = spans.filter((x) => !x.retried).map((x) => ({ ...x, retried: true }));   // une seule nouvelle chance
        if (again.length) { if (!this.outbox.has(room)) this.outbox.set(room, []); this.outbox.get(room).unshift(...again); }
      });
    }
  }

  /** Un autre bot Sklip suit le vocal du streamer (blockedBy) ou plus : début / fin de l'intervalle à relire. */
  markBlocked(g, blockedBy) {
    const t = Date.now() / 1000;
    const cur = this.blocked.get(g.id);
    const room = blockedBy && this.folder ? roomOf(g.id, blockedBy.id) : null;
    if (cur && cur.room === room) return;
    if (cur) { this.blockedDone.push({ ...cur, to: t }); this.blocked.delete(g.id); }
    if (room) this.blocked.set(g.id, { room, name: blockedBy.name, from: t });
  }

  /** Fin de l'enregistrement : relit sur le serveur Sklip ce que l'autre bot a noté pendant qu'il suivait le vocal. */
  async fetchShared(log) {
    const t = Date.now() / 1000;
    for (const [id, cur] of this.blocked) { this.blockedDone.push({ ...cur, to: t }); this.blocked.delete(id); }
    const list = this.blockedDone.filter((b) => b.to - b.from >= 1);
    this.blockedDone = [];
    if (!list.length) return 0;
    const relay = this.getRelay();
    if (!relay) {
      this.emit('event', "Bot Discord : un autre bot Sklip suivait le vocal, connecte Twitch pour récupérer ses notes", 'warn');
      return 0;
    }
    await new Promise((ok) => setTimeout(ok, this.sharedWait));
    let n = 0;
    try {
      for (const b of list) {
        const got = (await relay.voiceGet(b.room, b.from, b.to))
          .filter((x) => !this.owners.has(x.id))                // ma voix n'est pas dans ma piste Discord
          .map((x) => ({ ...x, start: Math.max(x.start, b.from), end: Math.min(x.end, b.to) }))
          .filter((x) => x.end - x.start >= 0.15);
        n += log.addShared(got);
      }
      this.log.info(`Bot Discord : ${n} prise(s) de parole récupérée(s) du bot Sklip qui suivait le vocal`);
      this.emit('event', n ? `Bot Discord : ${n} prise${n > 1 ? 's' : ''} de parole récupérée${n > 1 ? 's' : ''} de l'autre bot Sklip`
        : "Bot Discord : l'autre bot Sklip n'a rien partagé (Sklip pas à jour chez lui ?)", n ? 'info' : 'warn');
    } catch (e) {
      this.log.warn('Bot Discord, relecture du vocal partagé :', e.message);
      this.emit('event', "Bot Discord : notes de l'autre bot Sklip pas récupérées (serveur Sklip injoignable)", 'warn');
    }
    return n;
  }

  /** Le bot quitte le salon de ce serveur (paroles en cours closes). */
  leave(g, why) {
    const c = this.connections.get(g.id) || this.libs.voice.getVoiceConnection(g.id);
    if (!c) return;
    this.connections.delete(g.id);
    if (this.speakers) this.speakers.endAll();
    try { c.destroy(); } catch { /* déjà fermé */ }
    this.setStatus({ channel: null });
    if (why) this.log.info(`Bot Discord : quitte le vocal (${why})`);
  }

  async check(g) {
    const { joinVoiceChannel, entersState, VoiceConnectionStatus } = this.libs.voice;
    if (this.joining === g.id) return;                      // connexion en cours sur ce serveur
    const conn = this.connections.get(g.id);
    const here = conn && conn.joinConfig.channelId;
    const voice = [...g.channels.cache.values()].filter((c) => c.isVoiceBased())
      .map((c) => ({ id: c.id, name: c.name, members: [...c.members.values()] }));
    const pick = this.folder ? pickChannel(voice, this.client.user.id, this.owners) : { channel: null };
    const { channel, blockedBy, alone } = pick;
    this.markBlocked(g, blockedBy);
    if (here && channel && here === channel.id) return;     // déjà au bon endroit
    if (conn) this.leave(g, !this.folder ? "fin de l'enregistrement" : channel ? 'tu as changé de salon' : 'plus de membre « Sklip » avec toi');
    if (!channel) {
      if (this.folder && blockedBy) {
        this.setStatus({ note: this.getRelay()
          ? `Un autre bot Sklip suit déjà « ${blockedBy.name} » : le tien reste dehors et récupère ses notes à la fin.`
          : `Un autre bot Sklip suit déjà « ${blockedBy.name} » : le tien reste dehors (connecte Twitch pour récupérer ses notes).` });
      }
      else if (this.folder && alone) this.setStatus({ note: `Tu es dans « ${alone.name} » sans membre « Sklip » : le bot attend.` });
      return;
    }
    this.joining = g.id;
    let c;
    try {
      c = joinVoiceChannel({ channelId: channel.id, guildId: g.id, adapterCreator: g.voiceAdapterCreator, selfDeaf: false, selfMute: true });
    } catch (e) {                                            // sinon « connexion en cours » pour toujours
      this.joining = null;
      this.log.warn("Bot Discord : impossible d'entrer dans le vocal :", e.message);
      return;
    }
    this.connections.set(g.id, c);
    this.setStatus({ channel: `${channel.name} (${g.name})`, note: null });
    this.log.info(`Bot Discord : entre dans « ${channel.name} » (${g.name})`);
    this.emit('event', `Bot Discord dans « ${channel.name} »`, 'info');
    c.on('error', (e) => this.log.warn('Bot Discord, vocal :', e.message));
    // Coupure (internet, Discord) : Discord laisse 5 s pour se reconnecter ; sinon on repart de zéro.
    c.on('stateChange', async (_a, b) => {
      if (b.status !== VoiceConnectionStatus.Disconnected || this.connections.get(g.id) !== c) return;
      try {
        await Promise.race([entersState(c, VoiceConnectionStatus.Signalling, 5e3), entersState(c, VoiceConnectionStatus.Connecting, 5e3)]);
      } catch {
        this.log.warn('Bot Discord : vocal coupé, nouvel essai dans 5 s');
        this.emit('event', 'Bot Discord déconnecté du vocal : il réessaie', 'warn');
        this.leave(g);
        setTimeout(() => this.check(g).catch(() => {}), 5000);
      }
    });
    try {
      await entersState(c, VoiceConnectionStatus.Ready, 30e3);
    } catch {
      // Un avertissement dans le journal la 1re fois seulement ; essais de plus en plus espacés (au plus 5 min).
      this.joinFails = (this.joinFails || 0) + 1;
      this.log.warn(`Bot Discord : vocal pas prêt après 30 s (essai ${this.joinFails})`);
      if (this.joinFails === 1) this.emit('event', "Bot Discord : le vocal n'a pas répondu, il réessaie", 'warn');
      this.joining = null;
      if (this.connections.get(g.id) === c) this.leave(g);
      setTimeout(() => this.check(g).catch(() => {}), Math.min(10, this.joinFails) * 30e3);
      return;
    } finally {
      if (this.joining === g.id) this.joining = null;
    }
    this.joinFails = 0;
    const room = this.getRelay() ? roomOf(g.id, channel.id) : null;     // vocal partagé avec les autres Sklip
    c.receiver.speaking.on('start', (id) => {
      const m = g.members.cache.get(id);
      if (!m || !this.speakers) return;
      const who = { name: m.displayName, user: m.user.username, room };
      // Le streamer : sa voix n'est pas dans sa piste Discord, mais elle est dans celle de l'autre streamer Sklip.
      if (this.owners.has(id)) { if (room) this.speakers.start(id, { ...who, self: true }); return; }
      if (hasRole(m)) this.speakers.start(id, who);
    });
    c.receiver.speaking.on('end', (id) => { if (this.speakers) this.speakers.end(id); });
    setImmediate(() => this.check(g).catch(() => {}));      // le streamer a pu bouger pendant la connexion
  }

  /** Vérification de chaque serveur : [{ id, name, manageRoles, role, assignable, command, members, problem }]. */
  guilds() {
    if (!this.client || !this.client.isReady()) return [];
    const { PermissionFlagsBits } = this.libs.djs;
    return [...this.client.guilds.cache.values()].map((g) => {
      const me = g.members.me;
      const role = g.roles.cache.find(isSklipRole);
      const r = {
        id: g.id, name: g.name,
        manageRoles: !!(me && me.permissions.has(PermissionFlagsBits.ManageRoles)),
        role: !!role,
        assignable: !!(role && me && me.roles.highest.position > role.position),
        command: !!this.commandOk.get(g.id),
        members: role ? role.members.filter((m) => !m.user.bot).size : 0,
      };
      return { ...r, problem: guildProblem(r) };
    });
  }

  /** Pseudos des membres « Sklip » (pour remplir « Mes potes »). */
  members() {
    if (!this.client || !this.client.isReady()) return [];
    const out = new Map();
    for (const g of this.client.guilds.cache.values()) {
      for (const m of g.members.cache.values()) if (hasRole(m)) out.set(m.id, { id: m.id, name: m.displayName, user: m.user.username });
    }
    return [...out.values()];
  }

  async stop() {
    if (this.sweeper) { clearInterval(this.sweeper); this.sweeper = null; }
    if (this.speakers) { this.speakers.close(); this.speakers = null; }
    this.flush();
    for (const c of this.connections.values()) { try { c.destroy(); } catch { /* déjà fermé */ } }
    this.connections.clear();
    if (this.client) { try { await this.client.destroy(); } catch { /* déjà fermé */ } }
    this.client = null;
    this.setStatus({ state: 'off', channel: null, note: null });
  }
}

module.exports = { DiscordBot, SpeakerLog, roomOf, validKey, appIdFromKey, inviteUrl, guildProblem, pickChannel, hasRole, isSklipRole, INVITE_PERMISSIONS };
