const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bot = require('../src/main/discord-bot');

const role = (name, managed = false) => ({ name, managed });
const member = (id, { roles = [], bot: isBot = false, username = id } = {}) =>
  ({ id, user: { bot: isBot, username }, roles: { cache: new Map(roles.map((r, i) => [String(i), r])) } });

test('clé du bot : forme vérifiée et identifiant de l\'application retrouvé', () => {
  const id = '1579129552368836719';
  const key = `${Buffer.from(id).toString('base64').replace(/=+$/, '')}.GaBcDe.${'x'.repeat(38)}`;
  assert.equal(bot.validKey(key), true);
  assert.equal(bot.appIdFromKey(key), id);
  assert.equal(bot.validKey('pas une clé'), false);
  assert.equal(bot.appIdFromKey('abc'), null);
  const url = bot.inviteUrl(id);
  assert.match(url, /client_id=1579129552368836719/);
  assert.match(url, /scope=bot%20applications\.commands/);
  assert.match(url, /permissions=269485056/);         // voir les salons + se connecter + gérer les rôles
  assert.equal(bot.inviteUrl(null), null);
});

test('rôle « Sklip » : celui des humains, pas le rôle automatique du bot', () => {
  assert.equal(bot.hasRole(member('a', { roles: [role('Sklip')] })), true);
  assert.equal(bot.hasRole(member('b', { roles: [role('Sklip', true)] })), false);
  assert.equal(bot.hasRole(member('c', { roles: [role('Sklip')], bot: true })), false);
  assert.equal(bot.hasRole(member('d', { roles: [role('Admin')] })), false);
});

test('salon choisi : celui du streamer, avec au moins un membre Sklip, sans autre bot Sklip', () => {
  const sky = member('sky', { roles: [role('Sklip')] });
  const bom = member('bom', { roles: [role('Sklip')] });
  const lia = member('lia', { roles: [role('Sklip')] });
  const other = member('other', { bot: true, username: 'Sklip de Lia' });
  const me = member('me', { bot: true, username: 'Sklip' });
  const owners = new Set(['sky']);
  // Plus de membres Sklip ailleurs : le bot suit quand même le salon de Sky.
  const chans = [{ id: '1', name: 'Game', members: [sky, bom] }, { id: '2', name: 'Chill', members: [lia, member('x'), member('y', { roles: [role('Sklip')] })] }];
  assert.equal(bot.pickChannel(chans, 'me', owners).channel.id, '1');
  // Sky seul avec des gens sans le rôle (lui-même ne compte pas) : le bot attend.
  const r1 = bot.pickChannel([{ id: '3', name: 'Solo', members: [sky, member('z')] }], 'me', owners);
  assert.equal(r1.channel, null);
  assert.equal(r1.alone.name, 'Solo');
  // Le bot d'un autre streamer est déjà là : le nôtre reste dehors.
  const r2 = bot.pickChannel([{ id: '1', name: 'Game', members: [sky, bom, other] }], 'me', owners);
  assert.equal(r2.channel, null);
  assert.equal(r2.blockedBy.name, 'Game');
  // Notre propre bot dans le salon ne bloque pas ; Sky dans aucun vocal : rien.
  assert.equal(bot.pickChannel([{ id: '1', name: 'Game', members: [sky, bom, me] }], 'me', owners).channel.id, '1');
  assert.equal(bot.pickChannel([{ id: '2', name: 'Chill', members: [bom, lia] }], 'me', owners).channel, null);
  assert.equal(bot.pickChannel(chans, 'me', []).channel, null);
});

test('qui parle quand : speakers.json réécrit à chaque phrase, les micro-clics ignorés', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sklip-spk-'));
  const file = path.join(dir, 'speakers.json');
  let t = 1_000_000;
  const log = new bot.SpeakerLog(file, { now: () => t });
  log.start('42', { name: 'Bom', user: 'bom_77' });
  log.start('42', { name: 'Bom', user: 'bom_77' });          // déjà en train de parler : début gardé
  t += 2500; log.end('42');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).spans,
    [{ id: '42', name: 'Bom', user: 'bom_77', start: 1000, end: 1002.5 }]);
  log.start('7', { name: 'Lia', user: 'lia' }); t += 100; log.end('7');   // 0,1 s : clic de micro
  log.start('7', { name: 'Lia', user: 'lia' }); t += 800;
  log.end('inconnu');
  log.close();                                              // fin de l'enregistrement : Lia coupée maintenant
  const spans = JSON.parse(fs.readFileSync(file, 'utf8')).spans;
  assert.deepEqual(spans.map((s) => s.name), ['Bom', 'Lia']);
  assert.ok(Math.abs(spans[1].end - spans[1].start - 0.8) < 1e-6);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('parole jamais terminée (départ, coupure) : coupée à 30 s, jamais étalée sur tout le live', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sklip-spk-'));
  let t = 0;
  const log = new bot.SpeakerLog(path.join(dir, 'speakers.json'), { now: () => t });
  log.start('1', { name: 'Bom' });
  t = 20e3; log.sweep();
  assert.equal(log.spans.length, 0);                // 20 s : peut encore être une vraie tirade
  t = 31e3; log.sweep();
  assert.deepEqual(log.spans.map((s) => [s.start, s.end]), [[0, 30]]);
  log.start('2', { name: 'Lia' }); t = 45e3;
  log.start('3', { name: 'Kam' }); t = 46e3;
  log.endAll();                                     // le bot quitte le salon
  assert.deepEqual(log.spans.map((s) => s.name), ['Bom', 'Lia', 'Kam']);
  log.start('4', { name: 'Zed' }); t = 500e3; log.end('4');
  assert.equal(log.spans[3].end - log.spans[3].start, 30);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('vérification d\'un serveur : ce qui manque, dans l\'ordre où le régler', () => {
  const ok = { manageRoles: true, role: true, assignable: true, command: true, members: 3 };
  assert.equal(bot.guildProblem(ok), null);
  assert.equal(bot.guildProblem({ ...ok, manageRoles: false, role: false }), 'perm');
  assert.equal(bot.guildProblem({ ...ok, manageRoles: false }), 'perm');
  assert.equal(bot.guildProblem({ ...ok, assignable: false }), 'order');
  assert.equal(bot.guildProblem({ ...ok, command: false }), 'command');
  assert.equal(bot.guildProblem({ ...ok, members: 0 }), 'members');
  assert.match(bot.inviteUrl('123456789012345678', '42'), /&guild_id=42&disable_guild_select=true$/);
});

// Vocal partagé (Sky 06/12) : le bot de Kamel est dans le vocal, celui de Sky reste dehors et relit ses notes à la fin,
// par le vrai code du serveur Sklip (relay/) en mémoire.
test('vocal partagé : les notes du bot qui suit le vocal arrivent chez le Sklip resté dehors', async () => {
  const { createHandler, memoryStore } = await import('../../relay/src/relay.js');
  const { RelayBox } = require('../src/main/relay');
  const handle = createHandler({ store: memoryStore(), validate: async (tok) => ({ 'tok-sky': 'sky', 'tok-kamel': 'kamel' })[tok] || null });
  const box = (tok) => new RelayBox({ url: 'https://relay.test', getToken: () => tok, retryDelays: [],
    fetchImpl: (url, init) => handle(new Request(url, init)) });
  const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `sklip-share-${n}-`));
  const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'speakers.json'), 'utf8')).spans;

  const BOM = '111111111111111111';
  const KAMEL = '222222222222222222';      // streamer dont le bot est dans le vocal
  const SKY = '333333333333333333';        // streamer resté dehors
  const room = bot.roomOf('45', '67');
  assert.match(room, /^[0-9a-f]{64}$/);
  assert.notEqual(room, bot.roomOf('45', '68'));

  // Kamel : son bot note Bom, Kamel lui-même (seulement pour le partage) et Sky (qui a le rôle).
  const kamel = new bot.DiscordBot({ key: 'x', getRelay: () => box('tok-kamel') });
  const dirK = tmp('k');
  kamel.setRecording(dirK);
  const now = Date.now();
  let t = now - 50e3;
  kamel.speakers.now = () => t;
  const say = (id, name, from, to, extra = {}) => { t = from; kamel.speakers.start(id, { name, user: name.toLowerCase(), room, ...extra }); t = to; kamel.speakers.end(id); };
  say(BOM, 'Bom', now - 40e3, now - 38e3);
  say(KAMEL, 'Kamel', now - 30e3, now - 27e3, { self: true });
  say(SKY, 'Sky', now - 20e3, now - 19e3);
  say(BOM, 'Bom', now - 90e3, now - 89e3);                      // avant que Sky soit bloqué : pas pour lui
  assert.deepEqual(read(dirK).map((s) => s.name), ['Bom', 'Sky', 'Bom']);    // pas Kamel dans sa propre piste
  kamel.flush();
  await new Promise((ok) => setTimeout(ok, 20));

  // Sky : son bot est resté dehors pendant 60 s ; à la fin, il relit le tableau du salon.
  const sky = new bot.DiscordBot({ key: 'x', getRelay: () => box('tok-sky'), sharedWait: 0 });
  sky.owners.add(SKY);
  const dirS = tmp('s');
  sky.setRecording(dirS);
  sky.markBlocked({ id: '45' }, { id: '67', name: 'Game' });
  sky.blocked.get('45').from -= 60;
  const events = [];
  sky.on('event', (label) => events.push(label));
  const n = await sky.setRecording(null);
  assert.equal(n, 2);
  const got = read(dirS);
  assert.deepEqual(got.map((s) => s.name), ['Bom', 'Kamel']);   // pas sa propre voix, pas avant le blocage
  assert.equal(got[0].shared, 'kamel');
  assert.ok(Math.abs(got[0].start - (now - 40e3) / 1000) < 1);
  assert.match(events[0], /2 prises de parole récupérées/);
  kamel.setRecording(null);

  // Sans connexion Twitch : rien n'est partagé ni relu, et on le dit.
  const solo = new bot.DiscordBot({ key: 'x', sharedWait: 0 });
  solo.setRecording(tmp('o'));
  solo.markBlocked({ id: '45' }, { id: '67', name: 'Game' });
  solo.blocked.get('45').from -= 60;
  const ev = [];
  solo.on('event', (label) => ev.push(label));
  assert.equal(await solo.setRecording(null), 0);
  assert.match(ev[0], /connecte Twitch/);
});

test('vocal partagé : notes en double ignorées, la fin de l\'intervalle bloqué est notée', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sklip-dup-'));
  const log = new bot.SpeakerLog(path.join(dir, 'speakers.json'));
  const x = { id: '1', name: 'Bom', user: 'bom', start: 10, end: 12, by: 'kamel' };
  assert.equal(log.addShared([x, { ...x }]), 1);
  assert.equal(log.addShared([x]), 0);
  const b = new bot.DiscordBot({ key: 'x' });
  b.folder = dir;
  b.markBlocked({ id: 'g' }, { id: 'c', name: 'Game' });
  b.markBlocked({ id: 'g' }, { id: 'c', name: 'Game' });             // toujours bloqué : même intervalle
  assert.equal(b.blocked.size, 1);
  b.markBlocked({ id: 'g' }, null);                                   // le bot de l'autre est parti
  assert.equal(b.blocked.size, 0);
  assert.equal(b.blockedDone.length, 1);
});

test('deux bots Sklip entrés en même temps : un seul reste (pas de va-et-vient)', () => {
  const sky = member('1', { roles: [role('Sklip')] });
  const bom = member('2', { roles: [role('Sklip')] });
  const small = member('100000000000000001', { bot: true, username: 'Sklip' });
  const big = member('200000000000000002', { bot: true, username: 'Sklip' });
  const ch = [{ id: '9', name: 'Game', members: [sky, bom, small, big] }];
  const ownersBig = new Set(['1']);
  // Les deux bots sont dedans : le plus grand identifiant sort, le plus petit reste.
  assert.equal(bot.pickChannel(ch, big.id, ownersBig).blockedBy.name, 'Game');
  assert.equal(bot.pickChannel(ch, small.id, ownersBig).channel.id, '9');
  // Identifiants de longueurs différentes : comparés comme des nombres.
  const tiny = member('99999999999999999', { bot: true, username: 'Sklip' });
  assert.equal(bot.pickChannel([{ id: '9', name: 'Game', members: [sky, bom, tiny, small] }], small.id, ownersBig).blockedBy.name, 'Game');
  // Pas encore dedans : bloqué par n'importe quel bot Sklip déjà là, même plus grand.
  assert.equal(bot.pickChannel([{ id: '9', name: 'Game', members: [sky, bom, big] }], small.id, ownersBig).blockedBy.name, 'Game');
});

test('dépôt refusé : serveur pas à jour → on arrête ; coupure → une seule nouvelle chance', async () => {
  const warn = [];
  const fail = (status) => async () => { const e = new Error('x'); e.status = status; throw e; };
  const b = new bot.DiscordBot({ key: 'x', log: { warn: (...a) => warn.push(a.join(' ')), info() {} } });
  let post = fail(404);
  b.getRelay = () => ({ voicePost: (...a) => post(...a) });
  b.outbox.set('r', [{ id: '1', start: 1, end: 2 }]);
  b.flush();
  await new Promise((ok) => setTimeout(ok, 5));
  assert.equal(b.shareOff, true);
  b.outbox.set('r', [{ id: '1', start: 1, end: 2 }]);
  b.flush();                                                      // plus rien n'est envoyé
  assert.equal(warn.length, 1);
  const c = new bot.DiscordBot({ key: 'x', log: { warn() {}, info() {} } });
  post = fail(503);
  let sent = 0;
  c.getRelay = () => ({ voicePost: async (...a) => { sent++; return post(...a); } });
  c.outbox.set('r', [{ id: '1', start: 1, end: 2 }]);
  c.flush();
  await new Promise((ok) => setTimeout(ok, 5));
  assert.equal(c.outbox.get('r').length, 1);                      // remis pour le prochain dépôt
  c.flush();
  await new Promise((ok) => setTimeout(ok, 5));
  assert.equal(c.outbox.size, 0);                                 // pas une 3e fois
  assert.equal(sent, 2);
});
