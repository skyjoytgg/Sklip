# Sklip — historique de la conversation et état du projet

Ce fichier remplace la conversation Claude d'origine (projet « Clip Montage »), pour reprendre le travail
dans Claude Code sans rien perdre. Dernière mise à jour : 24/11/2026, 22 h 35.

---

## 1. L'idée de départ (demande initiale de Sky, conversation sur téléphone)

> « Je voudrais créer une appli ou quelque chose comme ça pour mon PC qui récupère les moments importants
> de mon stream Twitch, comme par exemple les raids, les peaks de viewers, mais aussi chaque kill que je
> fais sur Valorant, mais aussi les aces etc., et que je donne un thème, par exemple "kills" ou
> "moments drôles", et que le montage se fasse tout seul, puis que je regarde et valide ou modifie en
> déplaçant les différents clips. »

Cette première conversation (sur téléphone) a fixé le cahier des charges complet : voir
`docs/CAHIER-DES-CHARGES.md`. Décisions principales prises à ce moment-là :
- nom **Sklip** ; appli Windows clé en main, **gratuite**, d'abord pour Sky et ses potes streamers ;
- **OBS Studio uniquement** ; **Valorant uniquement** (passages hors Valorant repérés automatiquement,
  utiles pour les thèmes Drôle et Communauté) ;
- interface **en français**, design sombre gaming, accent violet Twitch ;
- **tout le périmètre en v1** ;
- montages **courts, 15 à 60 s** ; découpe **≈ 4 s avant / 2 s après** chaque moment ;
- formats **16:9 et 9:16** (9:16 par défaut : cam en haut, jeu en bas ; modifiable par clip) ;
- **sous-titres auto** style TikTok mot par mot, en français ; textes à l'écran (ACE, compteur, pseudo)
  désactivés par défaut ;
- musique : soit un morceau de la bibliothèque (coupes calées sur le BPM détecté), soit **sans musique
  calée sur un BPM choisi** (métronome d'aperçu, BPM dans le nom du fichier, 1re coupe sur le temps 1,
  musique ajoutée ensuite dans TikTok Studio) ;
- 5 pistes audio (mix, jeu, micro, Discord, musique), mixeur 4 pistes dans l'éditeur, Discord actif par
  défaut, **musique coupée par défaut à l'export** (droits d'auteur) ;
- un **dossier par stream** (`Sklip/Streams/AAAA-MM-JJ_titre/` avec `stats.html`, `moments/`, `montages/`)
  + écran **Historique** ;
- analyse au choix : auto à la fin du live / pendant le live (PC puissants, priorité basse) / manuelle ;
  test de performances au premier lancement pour proposer le mode ;
- marqueurs manuels : raccourci clavier (marche en jeu), `!clip` (streamer + modos), Stream Deck ;
- peaks de viewers : critère au choix (record du stream, montée rapide +X % en N minutes, seuil fixe) ;
- pics de chat : emotes de base + liste perso de mots-clés par streamer (« mdr », « ptdr »…) ;
- export = fichier sur le PC + ouverture du dossier, **pas de publication automatique** ;
- mises à jour **automatiques au lancement** via GitHub ; Sklip **ne se lance pas avec Windows** ;
- multi-streamers : toutes résolutions (dont 4:3 étirée), tous GPU (NVIDIA / AMD / Intel / CPU),
  position de webcam réglable.

## 2. Conversation sur PC (24/11/2026, soir)

### 20 h 11 — reprise sur PC
Sky demande si Claude a la conversation du téléphone → oui via le cahier des charges du projet et la mémoire.

### 20 h 12 — nouvelle exigence importante
> « Je voudrais aussi que quand le streamer lance ce clip, ça lui change pas ses paramètres OBS, les pistes, etc. »

Conséquences (cahier des charges mis à jour) :
- plus d'assistant qui reconfigure OBS (avant, Sklip devait créer les 5 pistes dans OBS) ;
- OBS en **lecture seule** via obs-websocket + **liste blanche** de requêtes ;
- option « Lancer l'enregistrement OBS au début du live » : appuie seulement sur le bouton, avec les
  réglages du streamer ; n'arrête que l'enregistrement qu'il a lui-même lancé ;
- **pistes séparées capturées par Sklip lui-même** (capture audio par application Windows : VALORANT,
  Discord, lecteur de musique + micro choisi dans Sklip), puis **synchronisées** sur la vidéo OBS par
  corrélation audio ;
- si le streamer a déjà des pistes séparées dans son enregistrement, Sklip peut les utiliser ;
- limite acceptée : sans Sklip ouvert pendant le live (VOD seule), seul le mix est disponible ;
- l'enregistrement OBS original n'est jamais supprimé ni déplacé.

### 20 h 13 — « tu peux commencer » → version 0.1
Construit et testé : structure du projet, client OBS lecture seule (+ tests), moments / scores / thèmes /
sélection, synchro audio, BPM + métronome, rendu FFmpeg 16:9 / 9:16 (cam en haut / en bas / jeu seul,
4:3 étirée, mix 4 pistes, encodeur GPU auto), dossier de stream + `stats.html`, interface
(Accueil, Historique, Réglages), pont Electron ↔ moteur Python.

### 22 h 16 — Sky ne va pas live, « pose-moi des questions avant de continuer »
Réponses de Sky :
- travailler sur **les 4** : éditeur de montage, connexion Twitch, sous-titres et textes, installeur Windows ;
- enregistrements pour calibrer : **des VOD Twitch** ;
- outils sur le PC : « je ne sais pas » ;
- comptes : **ni GitHub ni appli Twitch Developer** au départ.

### 22 h 19 — liste des VOD de Sky (capture du Tableau de bord Twitch)
Toutes en 1080p, catégorie VALORANT sauf la dernière :
| Titre | Date | Durée |
|---|---|---|
| SWIFT CHILL | 22/11/2026 | 6:16:35 |
| RANKED PLAT NEON | 18/11/2026 | 3:19:57 |
| ranked plat | 15/11/2026 | 5:23:29 |
| VALO CHILL | 13/11/2026 | 1:57:16 |
| VALO CHILL | 01/11/2026 | 3:45:36 |
| Elles veulent faire un live (Just Chatting) | 01/11/2026 | 0:08:48 |

Conseillées pour calibrer : **VALO CHILL du 13/11** (la plus courte) + **RANKED PLAT NEON du 18/11**.
Constat : plusieurs VOD ont des passages **« Son coupé »** (musique retirée par Twitch) → l'audio des VOD
n'est pas fiable ; la webcam de Sky est **en haut à gauche**.

### 22 h 22 — vérification du PC
Résultats (Claude a regardé les dossiers ; Sky a confirmé dans l'invite de commandes) :
- Node.js **v24.22.0** ✅, Python **3.15.0** ✅ (trop récent pour certaines libs → Python 3.13 via uv pour Sklip),
  **uv** ✅, Git ✅, OBS Studio ✅ ;
- FFmpeg absent → Sky l'a installé : `winget install Gyan.FFmpeg` → **FFmpeg 9.1** ✅
  (rouvrir l'invite de commandes pour que le PATH soit pris en compte).
- Sky a un dossier `C:\projets` (contient aussi « Myst of you ») → Sklip vit dans **`C:\projets\Sklip`**.

### 22 h 16 → 22 h 28 — version 0.2
- **Éditeur de montage** (testé dans un navigateur : glisser-déposer, rognage, ajout de raid, lecture, export).
- **Connexion Twitch** (Device Code Flow, EventSub, Helix) + conversion en moments.
- **Sous-titres TikTok** mot par mot + textes ACE / KILLS / CLUTCH / pseudo (vérifiés sur images rendues).
- **Installeur** : PyInstaller + electron-builder + GitHub Actions + FFmpeg embarqué + mises à jour auto.
- Icône de l'appli (S blanc sur violet + triangle lecture jaune).

### 22 h 29 — comptes de Sky
- GitHub : **`skyjoytgg`** (dépôt prévu : `skyjoytgg/sklip`, déjà mis dans `app/package.json`).
- Appli Twitch Developer **« Sklip »** créée (URL `http://localhost`) ; Client ID :
  **`88d0w53zc9hsemjvt486ekjgmkep9k`** (dans `app/config.json`). Vérifier dans la console Twitch que
  le type de client est bien **Public** (sinon le Device Code Flow sans secret ne marche pas).
- Sky a créé `C:\projets\Sklip\vods` et y a mis les VOD.

### 22 h 33 — passage à Claude Code
Sky veut continuer dans Claude Code « sans rien oublier » → ce fichier + `CLAUDE.md` + le code.

---

## 3. Ce qui est fait (v0.2) — 31 tests moteur + 25 tests appli, tous verts

| Domaine | Fichiers | État |
|---|---|---|
| OBS lecture seule | `app/src/main/obs-watcher.js` | ✅ testé avec un faux OBS (pas encore sur le vrai OBS) |
| Réglages | `app/src/main/settings.js` | ✅ |
| Pont appli ↔ moteur | `app/src/main/engine-bridge.js`, `engine/sklip_engine/__main__.py` | ✅ testé (commandes JSON) |
| Moments, thèmes, sélection | `engine/sklip_engine/moments.py`, `selection.py` | ✅ |
| Synchro des pistes | `engine/sklip_engine/audio_sync.py` | ✅ (précision ~1 ms sur signaux de test) |
| BPM, grille, métronome | `engine/sklip_engine/beat.py` | ✅ |
| Rendu | `engine/sklip_engine/render.py` | ✅ (x264 testé ; NVENC/AMF/QSV détectés automatiquement, non testés ici) |
| Sous-titres et textes | `engine/sklip_engine/overlays.py` + `fonts/Montserrat.ttf` (OFL) | ✅ incrustation ; transcription faster-whisper écrite mais **non testée** (pas installable dans l'environnement de Claude) |
| Dossier de stream | `engine/sklip_engine/stream_folder.py` | ✅ |
| Éditeur | `app/src/renderer/editor.jsx`, `editor-model.js` | ✅ testé en navigateur avec données d'exemple |
| Twitch | `app/src/main/twitch.js`, `twitch-moments.js` | ✅ testé avec de faux serveurs ; **pas encore testé sur le vrai Twitch** |
| Interface | `app/src/renderer/app.jsx`, `api.js`, `styles.css` | ✅ (Accueil, Montage, Historique, Réglages) |
| Installeur | `engine/build.bat`, `app/package.json`, `.github/workflows/release.yml` | ✅ écrit ; **jamais construit** (se fera sur GitHub ou sur le PC) |

Points jamais exécutés pour de vrai (à vérifier en premier sur le PC de Sky) :
1. `npm install` + `npm start` (Electron n'était pas installable dans l'environnement de Claude) ;
2. connexion au vrai OBS (activer : OBS → Outils → Paramètres du serveur WebSocket) ;
3. connexion au vrai Twitch avec le Client ID ;
4. `engine\setup-dev.bat` (uv + Python 3.13) et la transcription faster-whisper ;
5. `engine\build.bat` (PyInstaller) et l'installeur.

## 4. À faire (ordre proposé)

1. **Vérifier que tout démarre sur le PC** (liste ci-dessus).
2. **Détection à l'image sur les VOD de `vods/`** (OpenCV) :
   - bannière de kill du joueur (icône centrale en bas, n'apparaît que pour SES kills ; 1 à 5 → multi-kill / ace) ;
   - killfeed en haut à droite (confirmation, nom du joueur surligné) ;
   - HUD du haut (joueurs vivants des deux équipes, score des rounds) → clutchs, fin de round ;
   - présence du HUD Valorant → passages Valorant / hors Valorant ;
   - coordonnées normalisées selon la résolution (16:9, 4:3 étirée) ; analyse à quelques images/s
     (pas besoin de 60 i/s), décodage FFmpeg réduit pour aller vite ;
   - outil de calibrage : extraire des images autour des kills et vérifier à l'œil.
3. **Capture audio** pendant le live : module natif Windows (WASAPI, capture par processus) pour
   VALORANT, Discord, lecteur de musique + micro.
4. **Rires / cris** (pistes micro + Discord), **morts drôles** (mort + réaction chat/audio).
5. **Marqueurs** : raccourci clavier global (marche en jeu), Stream Deck.
6. **Relier le tout** : fin du live → analyse → dossier de stream → éditeur ouvert avec les clips proposés
   (aujourd'hui l'éditeur utilise `app/src/renderer/demo-data.js`).
7. Premier lancement : assistant (connexion OBS, Twitch, position de la webcam, test de performances).
8. Mettre le code sur GitHub (`skyjoytgg/sklip`), ajouter la variable `SKLIP_TWITCH_CLIENT_ID`, première release.

---

## 5. Claude Code — 24/11/2026, soirée

- Environnement installé : `engine\.venv` (Python 3.13), `app\node_modules` ; 40 tests moteur + 25 tests appli verts ; `git init` (rien commité).
  - `setup-dev.bat` / `build.bat` étaient en fins de ligne Unix → mal lus par cmd ; remis en CRLF (+ `.gitattributes`).
  - uv n'arrivait pas à suivre son lien vers Python 3.13 : venv créé en donnant directement
    `%APPDATA%\uv\python\cpython-3.13.18-windows-x86_64-none\python.exe`.
- VOD présentes : VALO CHILL du 01/11 (3 h 45, fichier `2916761426-…`) et RANKED PLAT NEON du 18/11 (3 h 20, `2932517166-…`).
- **Détection des kills à l'image : `engine/sklip_engine/kill_detect.py`** (commande moteur `detect-kills`).
  - Emblème de kill en bas au centre (centre 960,862 en 1080p) ; son dessin dépend du skin, mais il est
    toujours circulaire (cercle complet ou arcs) → score « contours circulaires centrés » en coordonnées polaires.
  - **Kills des mates regardés après la mort** (demande de Sky) : écartés grâce à l'icône « < souris > »
    de la carte « CHANGER DE JOUEUR » en bas à gauche (`assets/spectate_icon.png`), indépendante de la langue.
  - Faux positifs de l'écran de choix d'agent écartés (cercles affichés longtemps).
  - Sur la VOD du 01/11 : 70 kills de Sky, 108 kills de mates écartés ; les 4 kills donnés par Sky retrouvés
    (34:35, 43:10, 49:51, 52:48) ; les 70 emblèmes vérifiés à l'œil.
  - Vitesse : ~41 min pour 3 h 45 (CPU, 4 i/s). À accélérer.
- Reste à faire pour cette étape : regrouper les kills par round (multi-kills, aces), clutchs (HUD du haut),
  confirmation par le fil des kills en haut à droite (pseudo du streamer), deux kills enchaînés comptés comme un seul,
  autres résolutions (4:3 étirée), VOD du 18/11.
- **Rounds, multi-kills, aces : `engine/sklip_engine/rounds.py`** (idée de Sky : le score en haut change à chaque round).
  - Score lu seulement sur les images clés (`-skip_frame nokey`, une toutes les ~4 s) → toute la VOD en ~1 min 40.
  - Chiffres reconnus par modèles (`assets/score_digits.npz`, extraits de la VOD du 01/11) ; somme des scores
    qui monte = round suivant, qui retombe = nouvelle partie.
  - VOD du 01/11 : 16 parties (beaucoup d'Escarmouche 2v2), 139 rounds ; 70 kills de Sky → 50 kills seuls +
    9 multi-kills (8 × 2K, 1 × 4K à 2:38:14 → 2:38:47, score resté 2-2), pas d'ace.
  - Un multi-kill/ace = un seul moment (au dernier kill, `meta.t_start` = premier kill) → un seul clip qui couvre tout.

## 6. Claude Code — nuit du 24 au 25/11/2026 (Sky au téléphone : « lance tout ce qu'il y a à améliorer »)

- **Morts de Sky** (`kill_detect.find_deaths`) : début du mode spectateur − 2,5 s. VOD 01/11 : 97 morts ; VOD 18/11 : 76.
  Limite : mort en dernier de son équipe non vue.
- **Kills enchaînés** (`kill_detect._retriggers`) : l'emblème « redémarre » (score sous la moitié puis remonte).
  Vérifié avec le fil des kills (contour jaune = kills du joueur) : 25:30, 2:10:37, 2:22:08 (×3), 3:44:18.
  VOD 01/11 : 13 multi-kills (12 × 2K, 1 × 3K, 1 × 4K) au lieu de 9.
- **Joueurs en vie** (`rounds.read_hud`) : portraits du bandeau du haut (5 cases par équipe, serrés vers le centre,
  un mort disparaît) ; lus avec le score sur les images clés.
- **Clutchs** (`rounds.find_clutches`) : Sky dernier vivant de son équipe (et pas en spectateur, en regardant
  4 s après car la carte spectateur arrive 2,5 s après la mort) face à ≥ 2, round gagné (notre score monte).
  On ignore les 10 s après un changement de score (fin du round précédent).
  Résultat : **0 clutch de Sky sur les 2 VOD** — les 2 candidats étaient des clutchs de mates (Vermaille, darkz).
  Pas encore vu de vrai clutch de Sky pour valider. Idée : Valorant affiche « CLUTCH » à l'écran.
- **VOD 18/11 (RANKED PLAT NEON)** : 62 kills de Sky (tous vérifiés à l'œil), 87 de mates écartés, 76 morts,
  5 parties, 100 rounds, 13 multi-kills, 0 ace. Doublé suspect à vérifier : 2:09:31 → 2:10:42 (71 s d'écart).
- **Appli** : bug au lancement corrigé — Electron 33 (Node 20) n'avait pas WebSocket → OBS ne se connectait jamais.
  Passage à **Electron 45**, electron-builder 26, esbuild 0.28 (accord de Sky). Failles npm : 19 → 6 modérées
  (outils de construction seulement, 0 dans l'appli livrée). Le binaire Electron s'installe avec
  `node node_modules/electron/install.js` si npm ne l'a pas téléchargé (nouvelle politique `allowScripts`).
  Appli lancée et vérifiée (accueil + éditeur) ; l'éditeur utilise encore `demo-data.js`.
- Moteur : tolère le BOM ajouté par PowerShell sur l'entrée JSON. 50 tests moteur, 25 tests appli verts.
- `detect-kills` renvoie maintenant : moments (kill / multikill / ace / clutch), morts, rounds, parties ;
  `scan_file` / `hud_file` pour mettre les mesures en cache.

### Reste à faire
1. Relier analyse → dossier de stream → éditeur (remplacer `demo-data.js`).
2. Vitesse de l'analyse des kills (~40 min pour 3 h 45) : essayer `-skip_frame noref`, analyse pendant le live.
3. Vérifier un vrai clutch de Sky dès qu'il y en a un ; valider sur une VOD d'un pote (autre résolution).
4. Tester le vrai OBS et le vrai Twitch (besoin de Sky devant le PC).
5. Capture audio WASAPI, rires/cris, marqueurs, Stream Deck.

## 7. Claude Code — 25/11/2026 : tuto de départ et test du PC

Demande de Sky : un tuto au premier lancement (réglages + apprendre le montage, avec une option pour le passer)
et une analyse du PC pour savoir si faire les clips pendant le jeu va laguer ; le streamer choisit ensuite.

Choix de Sky : bulles guidées dans le vrai éditeur ; test lancé avant le stream ou une partie ;
réglages du départ = OBS + Twitch, webcam, thèmes et formats, pistes audio.

- **Assistant de départ** (`app/src/renderer/onboarding.jsx`) : s'affiche tant que `firstRunDone` est faux.
  7 étapes : bienvenue → OBS (aide pour activer obs-websocket) + Twitch → position et taille de la webcam
  (4 coins ou « pas de webcam », réglage `cam`) → thèmes, formats, durée → son (capture séparée, Discord oui,
  musique non par défaut) → test du PC + choix du mode d'analyse → fin. « Passer le tuto » à chaque étape
  (passe aussi les bulles de l'éditeur).
- **Bulles guidées** (`app/src/renderer/tour.jsx`) : à la première ouverture de « Montage » (`editorTourDone`),
  7 bulles qui éclairent les zones de l'éditeur (attributs `data-tour`) : moments, timeline, aperçu, clip,
  mixeur, format/durée, export. Échap ou « Passer le tuto » pour quitter.
- **Test du PC** : moteur `benchmark` (`engine/sklip_engine/benchmark.py`) fabrique 15 s de vidéo 1080p60
  bruitée et mesure la vitesse d'analyse avec un seul processus (celui d'un live) + l'encodeur de la carte
  graphique. L'appli (`app/src/main/perf.js`) ajoute processeur, RAM, carte graphique, charge actuelle et
  détecte si Valorant / OBS sont ouverts (sinon elle suppose 55 % de charge pour le jeu). Verdict
  `live` / `limite` / `apres`, avec les raisons ; le mode conseillé est marqué « Conseillé » mais c'est
  le streamer qui choisit. Résultat gardé dans `pcTest`.
  Sur le PC de Sky (Ryzen 7 5800X, 32 Go, RX 6600 AMF) : analyse ~11–14× le temps réel (une vraie VOD : ~10×),
  verdict « pendant le live OK ».
- **Réglages** : bloc « Test du PC » (refaire le test) et bouton « Relancer le tuto ».
- Tests : 51 côté moteur (dont le test du PC), 30 côté appli (dont 5 pour le verdict), tous OK.

### Garder la musique du live sur un clip (25/11/2026)
Demande de Sky : pouvoir garder, clip par clip, la chanson qui passait pendant le live (ex. quand il chante dessus).
- Éditeur → « Clip sélectionné » : case **🎵 Garder la musique du live** (`setLiveMusic` / `hasLiveMusic` dans
  `editor-model.js`) ; la timeline affiche 🎵 sur ces clips. Par défaut la musique reste coupée (droits d'auteur).
- Si une musique est ajoutée sur tout le montage (`music_file`), elle est coupée pendant ces clips pour ne pas
  entendre deux chansons (`live_music_ranges` / `added_music_volume` dans `render.py`). Son volume a maintenant
  son propre réglage `music_volume` (avant, il partageait celui de la musique du live).
- Sans piste musique séparée (VOD, Sklip lancé en retard), la musique est déjà dans le son du stream :
  l'éditeur le signale.
- Test de rendu réel : la musique (900 Hz) s'entend sur le clip gardé et disparaît sur le suivant.

## 8. Claude Code — 25/11/2026 : la grande série d'améliorations

Demande de Sky : « fais tout sauf la publication (mais prévois-la) ; je récupérerai une VOD d'un pote plus tard ».

- **Tests sur GitHub** (`.github/workflows/tests.yml`) : moteur + appli à chaque envoi sur `main`.
  `release.yml` installe maintenant FFmpeg **avant** les tests (les tests de rendu en ont besoin).
- **Journal de bug** (`app/src/main/logger.js`) : `logs/sklip-AAAA-MM-JJ.log` (7 jours), erreurs du moteur,
  d'OBS, de Twitch et de l'interface. Réglages → « Créer un rapport de bug » : un .txt sur le Bureau,
  mots de passe et jetons masqués.
- **Analyse 5× plus rapide** : on ne décode plus les images B (`-skip_frame noref`) et un seul FFmpeg à la fois
  (plusieurs en parallèle se gênaient : 4 → 8× le temps réel, 1 → 16×). Le décodage par la carte graphique
  (RX 6600) a été mesuré : pas plus rapide (13×), donc pas utilisé.
  VOD du 01/11 (3 h 45) : **8 min 37 au lieu de 41 min**, mêmes 75 kills et 97 morts.
- **Analyse → éditeur** (`engine/sklip_engine/analyze.py`, commande `analyze`) : vidéo → kills / multi-kills /
  aces / clutchs / morts + moments Twitch et marqueurs → classement → clips par thème → dossier du stream
  (`session.json`, `stats.json`, `stats.html`, cache `.sklip/`). Côté appli (`pipeline.js`, `main.js`) :
  fin d'enregistrement OBS → analyse automatique (sauf mode manuel ; on attend 90 s le résumé Twitch),
  notification Windows « Tes montages sont prêts », bandeau dans l'appli, Historique → « Monter ».
  L'éditeur ouvre le vrai stream (vidéo, moments, thèmes) ; les données d'exemple ne servent plus que dans un navigateur.
- **Classement plus malin** (`ranking.py`) : bonus si le chat réagit, si le streamer rit, si un viewer a clippé
  ou si un marqueur est proche (plafond +40). Nouvelles « morts drôles » : mort suivie d'un rire ou d'un pic de chat.
- **Marqueur** (`markers.js`) : raccourci global (F9, réglable ; vérifie s'il est libre) et, pour le Stream Deck,
  `http://127.0.0.1:47811/marker` (local uniquement). Compté seulement pendant un enregistrement OBS ;
  la barre latérale affiche « 📍 3 marqueurs ».
- **Capture du son à part** (`audio_capture.py`, commande `capture`) : « process loopback » de Windows → une piste
  par logiciel (Valorant, Discord, Spotify — réglables) + le micro par défaut, encodées en Opus 160 kb/s,
  silence ajouté quand un logiciel se tait ou n'est pas ouvert. Démarre/s'arrête avec l'enregistrement OBS
  (fichier `stop`). Décalage = horloge, affiné par corrélation sur le son du jeu (`tracks_for_video`).
  Testé pour de vrai : un son de 1000 Hz joué par un processus n'apparaît que sur sa piste.
  Captures gardées dans `captures/` (supprimées après « Garder les fichiers de travail » jours).
  **Pas encore testé pendant un vrai live** avec Valorant/Discord/Spotify.
- **Analyse pendant le live** (`live-analysis.js`, commande `scan-chunk`) : en mode « Pendant le stream »,
  toutes les 5 min, Sklip mesure le morceau d'enregistrement déjà écrit (fichier trouvé avec `GetRecordDirectory`,
  lecture seule) ; à la fin il ne reste que les dernières minutes. Vérifié sur un MKV en cours d'écriture.
  Un MP4 classique n'est pas lisible pendant l'écriture → on retombe sur l'analyse après le live.
- **Publication (plus tard)** : chaque export écrit une fiche `montage.json` à côté de la vidéo (titre proposé,
  description, hashtags, format, durée, `published: {}`) — une future publication TikTok / YouTube n'aura qu'à l'envoyer.
- Webcam par défaut calée sur la vraie cam de Sky (x 2,6 %, y 5,6 %, 22,4 × 22,2 %).
- Essai de bout en bout dans l'appli : extrait de 4 min de la VOD du 01/11 → analyse en 13 s → éditeur avec
  le kill de 34:38 et un 2K → export 9:16 de 24 s + fiche de publication.
- Tests : 62 moteur, 43 appli, tous OK.

### Reste à faire
1. Tester pendant un vrai live : capture des pistes (Valorant, Discord, Spotify), marqueur F9, analyse auto.
2. VOD d'un pote (autre résolution, 4:3 étiré) quand Sky l'aura.
3. Publication TikTok / YouTube Shorts (la fiche .json est prête).
4. Détecter les rires et les cris dans la piste micro (maintenant qu'elle existe).
5. Détecter la webcam automatiquement (aujourd'hui : coins ou position de Sky par défaut).

## 9. Claude Code — 25/11/2026 : sous-titres modifiables et mixage automatique

Demande de Sky : pouvoir corriger les sous-titres générés (erreurs, blagues) et un mixage cohérent
(la musique pas plus forte que la voix).

**Sous-titres**
- Générés automatiquement à l'ouverture de l'éditeur (faster-whisper, piste micro si elle existe),
  commande moteur `transcribe`. Ponctuation et élisions recollées (« T'es », « ça! »).
- Panneau de droite : une zone de texte par ligne, on retape ce qu'on veut, ✕ pour supprimer,
  « + Ajouter une ligne ici » (à la position de lecture), « Regénérer » (avec confirmation).
  Si le nombre de mots change, les nouveaux mots sont répartis sur la durée de la ligne.
- Aperçu en direct dans l'éditeur, mot prononcé surligné ; même rendu incrusté à l'export
  (une seule phrase à l'écran à la fois).
- Le montage est sauvegardé tout seul (`montage-<thème>.json` dans le dossier du stream) :
  corrections gardées si on ferme l'appli.

**Mixage automatique** (`engine/sklip_engine/mixing.py`, case « Mixage auto » cochée par défaut)
1. Chaque piste est ramenée à son niveau : voix −18 dB, Discord −20, jeu −24, musique −29
   (mesuré seulement quand la piste fait du bruit). Les curseurs du streamer s'appliquent ensuite.
2. Quand le streamer parle, la musique baisse fort et le jeu un peu (ducking).
3. Volume final du montage à −14 LUFS (recommandation TikTok / YouTube), crêtes à −1,5 dB.
Vérifié : test avec voix + jeu + musique synthétiques (voix devant, musique qui remonte dans les pauses),
et export réel dans l'appli (−14,8 LUFS, sous-titre corrigé visible dans la vidéo).

## 10. Claude Code — 25/11/2026 : réactions des amis de confiance

Demande de Sky : quand il fait un ace ou un clutch en chat partagé avec un pote, récupérer la réaction
du pote (sa vidéo ; son son est déjà sur la piste Discord de Sky), sans demander toute sa VOD.
Choix de Sky : amis de confiance (le pote a Sklip), webcam du pote **en incrustation par défaut**,
le streamer peut passer en **plan de coupe** ; les extraits passent par un **dossier partagé** (OneDrive / Google Drive).

**Comment ça marche** (`app/src/main/friends.js`, `engine/sklip_engine/friends.py`)
- Réglages → Amis de confiance : dossier partagé, pseudo (Twitch par défaut), liste des potes,
  « Envoyer ma réaction sans me demander » (sinon le pote valide chaque demande), demandes reçues.
- Pendant l'enregistrement, Sklip regarde toutes les 2 min qui est dans le chat partagé Twitch
  (`GET /shared_chat/session`, aucun droit en plus). Après l'analyse : une demande par ace/clutch
  et par ami de confiance présent. Dans l'éditeur : bouton « Demander sa réaction » sur n'importe quel clip.
- Dossier partagé : `demandes/<id>.json` (heures de début/fin), `extraits/<id>.json` + `.mp4`.
  Rien de local (dossiers du PC) n'est écrit dedans ; tout est effacé une fois la réaction récupérée.
- Côté pote : Sklip note chaque enregistrement OBS (`recordings.json`), retrouve le passage, découpe
  **seulement sa webcam** (480p) sur ces secondes. Jamais pendant son live (fait après). OBS non modifié, enregistrement juste lu.
- Côté streamer : la réaction est copiée dans `<stream>/reactions/`, calée au son sur la piste Discord
  (corrige l'écart d'horloge entre les PC), listée dans `reactions.json`, ajoutée au clip du moment.
- Éditeur : Incrustation (coin au choix, cadre violet) / Plan de coupe (« Placer ici », 1,5 / 2,5 / 4 s), « Retirer la réaction ».
- `session.json` contient maintenant `record_started_at` (heure du début de l'enregistrement).

Vérifié : tests moteur (découpe webcam, calage au son avec 2,4 s d'écart d'horloge, rendu incrustation et
plan de coupe) et appli (aller-retour complet entre deux Sklip, refus, pote en live, fichier en cours de synchro) ;
puis deux Sklip lancés en même temps sur le PC de Sky avec un dossier partagé : réaction reçue en 26 s,
horloge du « pote » décalée de 1,5 s corrigée exactement, exports incrustation et plan de coupe vérifiés à l'image.
Pas encore testé : un vrai chat partagé Twitch et un vrai dossier OneDrive entre deux PC.

### 10 bis. Même jour : chat partagé obligatoire et mini-serveur (plus de dossier partagé)

Demandes de Sky : même un ami de confiance ne reçoit la webcam **que si on était en chat partagé** ;
et le streamer doit avoir le moins possible à régler. Choix de Sky : **mini-serveur gratuit**.
- Règle du chat partagé vérifiée **chez le pote** : son Sklip relève lui-même le chat partagé Twitch toutes les 2 min
  pendant ses lives (`presence.json`, gardé 30 jours). Sans relevé commun → réponse `not_together`, rien n'est découpé.
  Dans l'éditeur, « Demander sa réaction » ne propose que les potes vus en chat partagé pendant le clip.
- Le dossier partagé (OneDrive) est supprimé. À la place : `relay/` = Cloudflare Workers + D1 (offre gratuite).
  Identité = le jeton Twitch déjà dans Sklip (vérifié auprès de Twitch, seulement les jetons de l'appli Sklip).
  Messages et fichiers (morceaux de 1 Mo) lisibles seulement par l'expéditeur et le destinataire, effacés dès récupération,
  ménage quotidien après 7 jours. Tables créées automatiquement. Client : `app/src/main/relay.js`.
- Réglages → Amis de confiance : juste les pseudos Twitch des potes (+ « Envoyer ma réaction sans me demander »).
- Extraits limités à ~900 kbit/s (16 s ≈ 1 Mo).
- Adresse du serveur : `relayUrl` dans `app/config.json` (vide tant que Sky ne l'a pas mis en ligne :
  voir `docs/SERVEUR-AMIS.md`). Tests GitHub : ajout des tests du serveur.
Vérifié : tests serveur (6), appli (53, avec le vrai code du serveur en mémoire, dont « pote pas en chat partagé »),
serveur lancé en local avec la vraie base D1, deux Sklip sur le PC : réaction reçue en 111 s, calage exact,
serveur vide après récupération. Pas encore testé : le serveur en ligne et un vrai chat partagé Twitch.

## 11. Claude Code — 25/11/2026 : webcam trouvée toute seule, rires et cris

Demande de Sky : « 1 2 et 3 mais pour le 3 je veux qu'on puisse aussi le régler manuellement »
(1 = commit/push c6809c3, 2 = rires/cris dans la piste micro, 3 = webcam détectée automatiquement).
- **Webcam** (`engine/sklip_engine/camdetect.py`) : 24 images réparties sur le stream ; le jeu change tout le temps,
  la webcam montre toujours la même pièce → grand rectangle calme aux bords nets. Aucun modèle à télécharger.
  Résultat sur les 2 VOD : à 1–2 px près, ~11 s par vidéo. Gardé en cache (`.sklip/cam.json`).
  Réglage `cam.auto` (vrai par défaut). Si rien n'est trouvé : réglage de base + ⚠ sur le bouton « 📷 Webcam ».
- **Réglage à la main** : bouton « 📷 Webcam » dans l'éditeur → fenêtre avec une image du stream, cadre violet à
  déplacer / redimensionner, « Garder ce réglage pour mes prochains streams », « Automatique », « Pas de webcam ».
  L'aperçu montre la vraie webcam découpée, comme à l'export. Vérifié à l'écran (glisser-déposer à la souris).
- **Rires et cris** (`engine/sklip_engine/voice.py`), seulement dans la piste micro capturée par Sklip :
  cri = voix ≥ 10 dB au-dessus du niveau de parole habituel pendant ≥ 0,3 s ; rire = petites rafales voisées
  régulières (3 à 8 par seconde). Les tirs/explosions sont écartés (pas une voix). Chaque passage candidat est
  ensuite écouté par Whisper (un seul appel, chaque passage à part) : « hahaha / mdr » ou rien → rire,
  exclamation courte (« NOOON », « regarde regarde », « oh stop ») → cri, une phrase dite fort (« Merci ») → rien.
  Au plus 8 rires et 8 cris par heure. Nouveau type de moment `scream` (« Cri », thème Moments drôles),
  bonus de classement pour un kill suivi d'un cri, « mort drôle » aussi après un cri. Cache `.sklip/voice.json`.
Vérifié : tests moteur (dont 16 sur la voix, 5 sur la webcam), appli 54. Sur 20 min de vraie VOD (son mixé, faute
de piste micro séparée) : 3 cris et 2 rires plausibles en 96 s, dont le vrai « Ha ha ha ha ».
Pas encore testé : une vraie piste micro séparée pendant un live.

## 12. Claude Code — 25/11/2026 : améliorations faites pendant que Sky n'était pas devant l'ordi

Demande de Sky : « Fait les tous », et « ce serait compliqué d'analyser ce qui est dit pour couper le clip au bon moment ?
Ou avoir une marge pour raccourcir ou allonger le clip ? »
- **Coupe aux fins de phrase** : à l'analyse, Sklip repère quand le streamer parle (piste micro, sinon le son de la vidéo :
  ~40 s pour 3 h 30). Si un clip commence ou finit au milieu d'une phrase, le début recule (≤ 2,5 s) / la fin attend
  la fin de la phrase (≤ 3 s). `selection.snap_to_speech`, phrases gardées dans `session.json` (`speech`).
- **Marge dans l'éditeur** : la vidéo du stream continue de chaque côté du clip. Boutons Début/Fin −1 s / +1 s,
  bords de la timeline aimantés aux débuts/fins de phrase, bord en jaune + « ✂️ Ce clip coupe une phrase » →
  « Ajuster aux phrases » (≤ 6 s). Vérifié à l'écran.
- **Longs streams** : la piste micro est lue par morceaux de 10 min (`voice.track_features`) au lieu d'un bloc
  (~1 Go pour 4 h avant). Transcription des passages candidats : un seul appel Whisper, chaque passage à part.
- **Webcam** : la détection regarde de préférence les instants où le HUD de Valorant est lu (pas les scènes
  « Just Chatting » / pause, où la webcam est ailleurs).
- **Export plus rapide** : l'encodage AMD (AMF) passe de « quality » à « balanced » (l'encodeur était le goulot),
  2 clips préparés en même temps. 35 s de montage : 17,7 s → 11,1 s, image vérifiée.
- **Réactions des potes** : requêtes au serveur réessayées 2 fois (coupure, erreur 500) ; demandes gardées dans une boîte
  d'envoi si pas d'internet à la fin du live, renvoyées toutes seules ; une tâche qui échoue 5 fois est abandonnée et
  le pote prévenu (« error ») ; demandes sans réponse depuis 7 jours → « expired ». Réglages → Amis affiche
  « serveur injoignable », les demandes pas encore envoyées et celles en attente.
- **Répétition générale** (faux OBS sur le PC, `obs-websocket` imité) : enregistrement de 5 min qui grossit en temps
  réel, capture audio par Sklip, 2 marqueurs Stream Deck, arrêt → analyse automatique en 24 s, 3 moments
  (2 marqueurs + 1 kill), webcam trouvée, enregistrement intact. Sklip n'a envoyé à OBS que GetStreamStatus /
  GetRecordStatus. La capture audio démarre ~2,5 s après OBS (décalage bien corrigé). L'analyse pendant le live
  fait sa 1re mesure à 5 min : rien à mesurer sur un live de 5 min, normal.
- **Installeur** : `engine\build.bat` utilise maintenant `engine\.venv` (Python 3.13) s'il existe, jamais le Python 3.15
  du système. Moteur construit en local (455 Mo) et testé (transcription, sélection). `vendor/` ignoré par git.
Pas encore testé : un vrai live avec Valorant, micro et Discord réels.

## 13. Chat partagé précis, journal du live en frise, fiche premier live (25/11/2026)
- **Chat partagé** : relevé toutes les minutes (avant : 2 min). Un moment ne compte qu'entre le premier et le dernier
  relevé où le pote était là, plus 1 min de marge (avant : ±3 min autour de n'importe quel relevé, donc un ace fait
  juste avant d'entrer en chat partagé pouvait compter). Un relevé raté ne coupe pas le passage.
- **Journal du live** (`app/src/main/live-journal.js`) : chaque étape d'un enregistrement est notée (capture audio et
  pistes trouvées, marqueurs, pote en chat partagé, analyse pendant le live toutes les 30 min, raids, analyse finale,
  erreurs). Affiché sur l'accueil en **frise chronologique avec marque-pages** (`live-journal.jsx`), en direct pendant
  le live ; « ! » orange/rouge = point à vérifier. Aussi écrit dans le journal texte (rapport de bug). 20 lives gardés.
  Sky veut voir ce que ça donne : peut-être retiré ensuite.
- **docs/PREMIER-LIVE.md** : fiche courte avant / pendant / après le premier vrai live.
- Ménage : installeur, moteur construit et `vendor/ffmpeg` supprimés (≈ 3 Go, tout se reconstruit : `engine\build.bat`,
  copie de ffmpeg.exe/ffprobe.exe dans `vendor\ffmpeg`, `npm run dist`).
- **Retour de Sky sur la frise** : il aime le principe mais pas les émojis → icônes dessinées (`icons.jsx`).
  Filtre « une seule catégorie à la fois » (Tout, Kills, Multi-kills, Aces, Clutchs, Rires, Cris, Marqueurs,
  Communauté, Coulisses). Nouvel onglet **Lives** (`lives.jsx`, `app/src/main/lives.js`) : une ligne par live
  (miniature tirée de l'enregistrement au plus beau moment, titre, date, durée, kills/aces/clutchs/clips) ; un clic
  ouvre la page du live : stats, frise (moments + coulisses du journal + clips le long de l'axe, cliquables vers
  l'éditeur) et liste des clips. Au-delà de 45 événements, les kills deviennent des points sur l'axe.
  Moteur : commande `thumb` (miniature, vidéo seulement lue).
- **Changement de jeu / Just Chatting** (Sky : Valorant surtout, mais Just Chatting en début/fin de live, caméra en
  grand). On ne peut pas enregistrer la webcam à part (Windows la réserve à OBS) → Sklip **demande à OBS, en lecture
  seule**, la scène affichée et la position de la webcam dedans (`obs-scenes.js` : GetCurrentProgramScene,
  GetSceneItemList, GetGroupSceneItemList ; source « Périphérique de capture vidéo », groupes et scènes imbriquées
  suivis), à chaque changement de scène et chaque minute. Il note aussi la **catégorie Twitch** (Helix /channels).
  À la fin : passages `segments` (main/segments.js → moteur). Chaque clip prend la mise en page de son passage :
  Valorant → cam en haut + jeu ; ailleurs → **« Cam en grand »** (webcam recadrée 9:16, choix « a » de Sky).
  Sans infos (VOD) : passages d'après le bandeau de score Valorant. Frise : une couleur par catégorie
  (Valorant rouge, Just Chatting bleu) + temps passé sur chacune. Limite : recadrage centré sur la webcam (pas
  encore centré sur le visage).
- **Types de scène** (accord de Sky) : c'est la **scène OBS** qui décide de la mise en page, plus la catégorie Twitch
  (souvent déjà « VALORANT » pendant le Just Chatting ; elle ne sert plus qu'aux couleurs de la frise). Chaque scène
  est **Jeu** (capture de jeu ≥ 50 % de l'image), **Discussion** (webcam visible, sinon) ou **Pause** (ni l'un ni
  l'autre : « Je reviens »… → aucun clip). Deviné en lisant la scène dans OBS (GetSceneList ajouté à la liste blanche,
  lecture seule), confirmé/corrigé par le streamer : nouvelle étape « Tes scènes OBS » de l'assistant + Réglages
  (`scene-types.jsx`, réglage `sceneTypes`). Le choix du streamer passe avant la devinette.
- **Overlays des potes** (question de Sky, capture d'un overlay « Rang actuel » en haut à droite) : sans effet, Sklip
  ne lit pas le killfeed. Il lit l'emblème de kill (bas-centre), le score (haut-centre) et l'icône spectateur
  (bas-gauche) : un overlay posé sur ces zones-là empêcherait la détection.

## 14. Alerte overlays, cam centrée sur le visage, thème Discussion, répétition avec scènes (25/11/2026)
Sky : « Fait tout ça y compris le commite » (commit 25f4aa1 poussé avant de commencer).
- **Alerte overlay** (`obs-scenes.js`, `READ_ZONES`, `overlaysOnZones`) : dans une scène de jeu, toute source posée
  PAR-DESSUS la capture du jeu qui cache au moins 15 % d'une zone lue (score en haut au centre, bannière des kills en
  bas au centre, icône spectateur en bas à gauche) est signalée dans « Tes scènes OBS » (Réglages + assistant),
  avec son nom. Ignorés : sources sous le jeu, webcam, overlays plein écran (alertes, en général transparents).
  Toujours en lecture seule.
- **« Cam en grand » centrée sur le visage** (`engine/sklip_engine/camfocus.py`) : OpenCV 5 n'embarque plus de
  détecteur de visage sans modèle à télécharger → même idée que la détection de webcam : dans la webcam la pièce est
  fixe, le streamer bouge ; on prend le plus gros bloc qui bouge sur 8 images du clip, le haut de ce bloc = la tête.
  Résultat `focus` {x, y} sur le clip → rendu (`_layout`, recadrage qui reste dans la webcam) et aperçu de l'éditeur.
  Rien ne bouge → centre de la webcam. Vérifié sur la VOD (3 cas sur 4 pile sur la tête ; le 4e : cadre de test
  qui débordait sur le jeu, ce qui n'arrive pas avec le cadre lu dans OBS).
- **Thème « Discussion (Just Chatting) »** : rires, cris, chat qui s'emballe, raids, marqueurs, clips de viewers,
  peaks — seulement pendant les passages discussion (scène OBS, sinon hors du bandeau de score Valorant).
  Titre proposé « En direct avec le chat 🎙️ », #justchatting.
- **Bug corrigé** (vu pendant la répétition) : OBS déjà ouvert au lancement de Sklip → la connexion se faisait avant
  que la fenêtre soit prête, l'accueil affichait « OBS non connecté » / « Pas d'enregistrement ». La fenêtre demande
  maintenant l'état d'OBS à l'ouverture (`obs:current`) et l'état d'enregistrement est envoyé à chaque début/fin.
- **Couleurs de la frise sans catégorie Twitch** : une scène de discussion / pause prend le nom de sa scène OBS
  (« Just Chatting » en bleu) au lieu de la devinette du bandeau de score.
- **Répétition générale avec scènes** (faux OBS v5 : Just Chatting cam en grand → Valorant avec webcam en haut à
  gauche + overlays « Rang actuel », « Logo » sur la bannière des kills, « Alertes » plein écran → Just Chatting ;
  4 min de live, 2 marqueurs Stream Deck) dans la vraie appli : Sklip n'a envoyé que GetStreamStatus,
  GetRecordStatus, GetCurrentProgramScene, GetVideoSettings, GetSceneItemList, GetSceneList ; journal avec les
  3 changements de scène ; 3 passages ; clips de jeu en « cam en haut », marqueur du Just Chatting en « Cam en
  grand » avec cadrage visage, thème Discussion limité à ce passage ; seul « Logo » signalé dans les Réglages ;
  onglet Lives (miniature, stats, frise bleu/rouge/bleu) OK.
- Reste à vérifier pendant un vrai live : vrai OBS de Sky, vraie catégorie Twitch, cadrage visage sur une vraie
  scène Just Chatting.

### 14 bis. Même jour : corrections et finitions (Sky : « Fait tout maintenant »)
- **Bug : image floue sur une VOD** : hors jeu, une VOD (sans OBS) passait en « Cam en grand » avec la petite webcam
  de jeu (≈ 430 × 240 px) agrandie en plein écran vertical. Maintenant « Cam en grand » seulement si la webcam fait au
  moins la moitié de la hauteur de l'image (`segments.FULL_MIN_H`), sinon webcam en haut + image.
- **Cadrage visage depuis l'éditeur** : passer un clip en « Cam en grand » demande au moteur où est le visage
  (commande `focus`) ; aperçu et export centrés dessus. `focus` : absent = pas encore cherché, null = pas trouvé.
- **Analyse** : un clip présent dans deux thèmes n'est regardé qu'une fois pour le cadrage (cache).
- **Overlay gênant** dessiné en jaune dans la mini-scène des Réglages, et noté dans le **journal du live** (en
  orange, une fois par scène et par overlay) s'il apparaît pendant le live.
- Vérifié dans la vraie appli avec le faux OBS (live de 90 s) : alerte dans le journal au passage sur Valorant,
  overlay dessiné, « Cam en grand » choisi dans l'éditeur → visage centré, cadrage enregistré dans le montage.

### 14 ter. Bouton « Vérifier avant le live » (accueil)
- `app/src/main/precheck.js` + `precheck.jsx` : un clic juste avant le live. OBS connecté ? scènes de jeu /
  discussion reconnues, overlays gênants, place libre sur le disque de l'enregistrement (GetRecordDirectory, lecture
  seule ; rouge < 10 Go, orange < 30 Go), micro essayé 2 s par la capture de Sklip (fichier temporaire supprimé),
  Valorant / Discord / musique ouverts (liste des logiciels ; « pas encore ouvert » n'est pas une erreur : la capture
  les attrape dès qu'ils démarrent), Twitch connecté, marqueurs (F9, Stream Deck), mode d'analyse. Résumé :
  « Tout est prêt », « Prêt, N points à vérifier » ou « N problèmes à régler ».
- Essayé sur le PC de Sky : OBS fermé → rouge avec la marche à suivre ; micro capté, Discord et Spotify vus ; avec le
  faux OBS : scènes, overlay « Logo », 160 Go libres. Requêtes OBS : toujours uniquement des Get….
- **Installeur construit sur le PC de Sky** (`engine\build.bat` puis `npm run dist`, rien de publié) :
  Sklip-Setup-0.1.0.exe (619 Mo). Version dépaquetée (`app\dist\win-unpacked\Sklip.exe`) lancée avec un profil de
  test : démarre, moteur empaqueté OK (commande `focus`, essai du micro de « Vérifier avant le live »).
- **2e VOD analysée de bout en bout** (3 h 20, 5 parties) : 62 kills, 13 multi-kills, 0 ace / clutch, 76 morts ;
  passages Valorant / hors jeu retrouvés ; webcam trouvée (en haut à gauche). Montage Kills 30 s = 2 multi-kills
  (27 s), version 60 s = 5 clips. Drôle / Communauté / Discussion vides sur une VOD (ni micro séparé, ni chat, ni
  marqueurs) : normal. Copies légères pour le téléphone dans `apercus/` (ignoré par git).
- Nouveau test `syntax.test.js` : vérifie la syntaxe de tout le processus principal (une erreur dans main.js
  empêchait Sklip de démarrer et aucun test ne le voyait).
- **Proposition « ce sera flou »** (éditeur) : un clip mis à la main en « Cam en grand » avec une petite webcam
  (moins de la moitié de la hauteur, même seuil que le moteur) affiche un conseil en jaune et un bouton
  « Mettre « Cam en haut » ». Rien n'est imposé.

### 14 quater. Optimisations (Sky : « Oui » aux points 1, 2, 3)
- **Exports plus légers** (`render.encoder_args`) : débit cible 8 Mbit/s, plafond 12 Mbit/s, pour tous les encodeurs
  (AMD, NVIDIA, Intel, CPU). La carte AMD de Sky en « qualité fixe » sortait ~15 Mbit/s : 58 s = 112 Mo → 61 Mo,
  aucune différence visible (comparaison image par image), et TikTok / YouTube réencodent de toute façon.
- **Installeur plus petit** : scipy retiré (seuls `fftconvolve` et `stft` servaient, réécrits avec numpy, résultats
  identiques à 1e-17), `hf_xet` et `onnxruntime.transformers` exclus, DLL vidéo d'OpenCV supprimée après
  construction (les vidéos sont lues par FFmpeg). Moteur 455 → 335 Mo.
  **Bug trouvé** : `"files": ["dist/**"]` embarquait dans l'appli… les installeurs précédents rangés dans app/dist
  (sur le PC : 242 → 619 → 995 Mo à chaque construction ; pas sur GitHub où le dossier part vide). Maintenant
  `dist/renderer.js` seulement. Installeur : 619 → 217 Mo. Moteur empaqueté vérifié : analyse complète, BPM
  (119,8 pour 120), calage audio (7,3 s retrouvé), cadrage visage.
- **Best-of du live** (thème `bestof`, 60 s) : tous les types de moments, répartis entre les parties (chaque clip
  déjà pris dans une partie rend les suivants de cette partie moins prioritaires). Ajouté tout seul aux lives
  d'au moins 45 min avec au moins 10 moments. 2e VOD : 4 clips sur 4 parties différentes (60 s).
- Attention en local : un fichier .bat réécrit avec des fins de ligne Linux casse `build.bat` (Windows lit mal) ;
  .gitattributes force déjà CRLF dans le dépôt.

### 14 quinquies. Retours de Sky sur le best-of de la 2e VOD
- **Kills très rapprochés** (« sur l'avant-dernier clip j'ai fait 3 kills ») : à 82:44 les deux premiers kills
  sont à ~0,3 s ; l'emblème ne « retombe » qu'1/10 s, invisible à 4 images/s. `kill_detect.refine_kills` relit
  chaque apparition de l'emblème à 10 images/s (2-3 s de vidéo à chaque fois, ~1 min 30 pour un live de 3 h 20)
  et sépare les kills ; il n'en retire jamais. 2e VOD : 62 → 66 kills de Sky, le clip devient un 3K.
- **Ordre du best-of** (« échanger les deux derniers clips ») : règle retenue, ordre du live mais le meilleur
  clip à la fin (`selection.finale_last`, à égalité le plus tardif).
- **Kills au couteau (« au cut »)** : Sky a confirmé que le 3e kill du 3K de 82:44 est au couteau (« 2 coups de
  shorty puis je le termine au couteau »). `killfeed.py` lit le fil des kills en haut à droite : sur les lignes
  « vert tue rouge », l'icône de l'arme est blanche et toujours dessinée pareil ; le couteau est la seule icône fine et
  pleine (63×12 px en 1080p, les armes ≥ 17 px de haut). Un kill du streamer est au couteau si une icône de couteau
  de plus apparaît dans le fil juste après lui. Sur les 2 VOD (137 kills) : exactement 1 trouvé, le bon.
  ~50 s de plus par live de 3 h. Bonus de score +55 (`KNIFE_BONUS`) : un kill au couteau seul passe devant un 3K.
  À l'écran : « 3 KILLS / AU COUTEAU » ; titre proposé « Kill au couteau 🔪 », hashtag #knife.
  Limite : un skin de couteau avec une icône très différente (large, ajourée) pourrait ne pas être reconnu.

### 14 sexies. Messages du chat sur la vidéo (TikTok de goomsii montré par Sky)
Sky : « quand je lis le message de quelqu'un sur le chat, une option pour mettre le message sur la vidéo ».
Réponses de Sky : 1C (automatique + à la main), 2A (style Twitch : fond sombre, pseudo dans sa couleur, badges).
- Pendant le live, `twitch.js` garde chaque message (pseudo, texte, badges, **couleur**). `pipeline.twitchExtras` les met
  dans le temps de l'enregistrement (sans les commandes « !… ») → `analyze` (paramètre `chat`) → `session.json`.
- `engine/sklip_engine/chatread.py` : dans chaque clip choisi qui a des messages récents (3 min avant), la piste micro
  est transcrite (faster-whisper) et Sklip cherche les mots du message prononcés dans l'ordre, après qu'il a été posté
  (fautes de transcription tolérées, mots ajoutés aussi ; messages de moins de 3 mots ignorés). Bulle affichée pendant
  la lecture (au moins 2,5 s). Testé sur la voix de Sky (VOD du 25/11, 10:45 « ça me rend fou avec la Fantôme »).
- Éditeur : « Messages du chat sur la vidéo » dans le clip sélectionné : les messages autour du clip, à cocher ;
  ceux lus sont cochés tout seuls (« lu par toi ») ; « Afficher à partir d'ici ». Deux bulles ne se chevauchent pas.
- Dessin de la bulle (`chat-bubble.js`, canvas) : le même PNG sert à l'aperçu et à l'export ; enregistré par
  `sticker:save` dans `.sklip/stickers` du dossier du stream ; posé par le moteur (`render.sticker_filter`, fondu).
  9:16 : à cheval entre la webcam et le jeu, comme sur le TikTok.
- Limite : les VOD téléchargées n'ont pas le chat (Twitch ne le donne pas) : seulement les lives enregistrés avec Sklip.

### 14 septies. L'agent qui parle, en grand sur la vidéo (même TikTok)
Réponses de Sky : 3A (pote sur Discord), 4A (Sklip devine l'agent), 5A (images officielles Riot téléchargées par Sklip).
Pour savoir qui parle, Sky a choisi C : d'abord B (Sklip propose, Sky choisit l'agent), puis A (empreintes vocales
des potes habituels). Il a aussi demandé : et les joueurs qui parlent dans le vocal **du jeu** ? → fait en premier.
- `app/src/main/agents.js` : liste des agents + icônes depuis valorant-api.com (rafraîchie toutes les 2 semaines,
  dans `<données Sklip>/agents`) ; grand portrait téléchargé au besoin et détouré (`cropTransparent`, nativeImage).
- `engine/sklip_engine/voicechat.py` : l'indicateur du vocal du jeu (en bas à gauche : icône de l'agent qui parle)
  est lu 2 fois/s (comparaison avec les icônes, `cv2.matchTemplate`), puis la piste jeu est transcrite et chaque
  phrase est donnée à l'agent qui parlait. L'agent de Sky (celui qui « parle » en même temps que son micro) est retiré.
  Vérifié sur la VOD du 24/11 vers 20:06–20:42 (bom = Viper, Reyna, Sky = Neon).
- Éditeur : « Ce que disent tes coéquipiers » : répliques entendues (non cochées par défaut), agent et texte
  modifiables, « + Faire parler un agent ici » (pour Discord en attendant B). À l'export : le portrait glisse depuis
  la droite, la phrase en grosses lettres blanches contour noir (`voice-card.js`) apparaît en fondu.
- Testé dans la vraie appli : aperçu + export 9:16 regardés image par image (Viper + « Oui oui c'est bon… »).
- Limite : sur une VOD, toutes les voix sont mélangées dans le son du stream → la phrase attribuée peut être un peu
  fausse (c'est pour ça qu'elle est modifiable). En live avec les pistes séparées de Sklip, c'est plus propre.
- Reste : B (transcrire la piste Discord, proposer les phrases, Sky choisit l'agent), puis A (empreintes vocales).

### Idées de Sky pour plus tard (26/11/2026)
- Durée des montages : pouvoir **choisir plusieurs durées** à la fois (ex. 15 s + 30 s + 60 s) au lieu d'une seule
  cible. Sky : « on le fera après ».
- Empêcher Sklip de s'ouvrir deux fois (raccourci du bureau `lancer-sklip.vbs` créé le 26/11) : proposé, pas encore fait.
- Publication (décision de Sky, 26/11) : **pas de connexion TikTok / YouTube pour l'instant**. Sklip prépare des
  montages prêts à poster (TikTok/Shorts 9:16 courts + **vidéo YouTube 16:9 d'environ 10 min** avec toutes les
  options), et le streamer les publie lui-même depuis son PC. Connexions directes plus tard (YouTube : vidéos privées
  tant que Google n'a pas vérifié l'appli ; TikTok : « moi seulement » et 5 comptes/jour sans validation).

### 14 octies. Avant la première version publique (26/11/2026)
- Enregistrement OBS lancé tout seul avec le streaming **par défaut** (tuto de départ + ligne « Enregistrement »
  dans « Avant le live »). Raccourci « Sklip » sur le bureau (`lancer-sklip.vbs`, version de développement).
- Discord (B) côté moteur : la piste Discord est transcrite dans chaque clip, les phrases sont proposées dans
  « Ce que disent tes coéquipiers » avec « Choisis l'agent… » (pas encore testé sur un vrai live).
- Vidéo YouTube 8–15 min : choix de Sky 1A (Just Chatting du début en premier, de la fin en dernier), 2C (écran
  « ROUND 7 · ACE » + swoosh), 3C, 4AB (description + chapitres + miniature), 5 = court « abonne-toi ».
  **Commencée, pas finie, pas dans la version 0.1.0** : brouillon du moteur gardé hors git dans
  `.claude/wip-video-youtube/` (youtube.py + render/analyze/moments/__main__ modifiés). Reste : appli (thème,
  16:9 par défaut, options cochées), tests, rendu regardé.
- Dépôt GitHub passé en public par Sky (pour que sa pote télécharge l'installeur et ait les mises à jour).
  `scripts/write-config.js` garde maintenant le config.json du dépôt (avant, il effaçait `relayUrl`),
  publication en « release » (pas en brouillon).
- Serveur des réactions **en ligne** (26/11) : `https://sklip-relay.sklip-relay.workers.dev` (compte Cloudflare de Sky,
  base D1 `sklip-relay` en Europe de l'Est), adresse dans `app/config.json`. Vérifié : répond 401 sans jeton Twitch.
  Pas encore testé : une vraie réaction entre deux PC.
- Piège trouvé : les commandes lancées depuis l'appli Claude écrivent dans une copie privée de %APPDATA% ;
  le Python 3.13 de uv (utilisé par `engine\.venv`) n'existait que là → copié dans le vrai `%APPDATA%\uv\python`.

### 14 nonies. Après le premier vrai live (26/11/2026)
- **Progression de l'analyse** : pastille « Analyse 42 % · environ N min » dans la barre de gauche et sur l'accueil.
- **Éditeur** : clic sur un moment = aperçu sans l'ajouter (« + Ajouter au montage » / « ✕ Revenir ») ;
  **✕** sur une ligne pour retirer un moment de la liste (« Voir les N moments retirés » → « Remettre »), gardé dans le montage.
- **Bots du chat** (WizeBot, Nightbot…, pseudos en « bot ») et commandes « ! » jamais en bulle (`chat-bots.js`).
- **Clips plus larges** (Sky : « 6 secondes c'est trop court, on n'a pas le contexte ») :
  montages auto 12 s avant / 5 s après (multi-kill : 6 s avant le 1er kill ; clip viewer : 25 s avant, il est créé
  après l'action), fin prolongée jusqu'à 8 s tant que le streamer parle ; éditeur (aperçu / « + Ajouter ») 30 s avant / 8 s après.
  Le streamer rogne ensuite.
- **Durée des montages** : 30 s, **1 min (défaut)**, 2, 3 ou 5 min. L'ancien défaut 30 s passe à 1 min une fois.
- **Kill raté** (live du 26/11, 20:09, 3e kill du round) : emblème pâle sur fond clair (score 19 < 30). 2e passage :
  emblème pâle gardé seulement si une ligne « allié tue ennemi » de plus apparaît dans le fil des kills.
  Sur les 3 h : 13 candidats, 1 confirmé (le bon), aucun faux kill.
- **Réanalyser** (page du live) : même dossier, image en cache (~2 min), reprend Twitch / marqueurs / pistes / passages ;
  les montages retouchés vont dans `.sklip/avant-reanalyse`.
- **Mises à jour** : electron-updater télécharge la nouvelle version au lancement, installée à la fermeture de Sklip.
- **Éditeur (v0.1.3)** : barre rouge qu'on attrape et glisse (règle, clic sur un clip, ⏮ / touche Début) ;
  « ✂ Couper ici » (touche C) coupe un clip en deux ; panneaux de gauche et de droite élargissables (bord à tirer,
  largeur gardée) ; l'éditeur ne déborde plus quand la fenêtre est petite ; sous-titres : case à cocher par ligne
  (cachée à l'aperçu et à l'export, texte gardé), « Tout cocher / Tout décocher ».
- **Releases** : la construction crée une seule release brouillon avant electron-builder et la publie à la fin
  (v0.1.0 et v0.1.1 étaient en double ; la v0.1.1 n'était pas trouvée par la mise à jour auto).
- **Clips viewers (v0.1.4)** : le viewer choisit son extrait jusqu'à ~90 s avant de créer le clip → la fenêtre
  remonte à ~1 min 25 avant (Sky : « 1 min à 1 min 30 »), ou découpe exactement le passage quand Twitch donne vod_offset.
- **Chat du jeu (v0.1.5)** : les messages écrits dans le chat de Valorant (en bas à gauche de l'enregistrement ;
  à droite c'est l'overlay du chat Twitch) sont lus avec la reconnaissance de texte de Windows
  (`engine/sklip_engine/gamechat.py`, commande moteur `game-chat`, à la demande pour les clips du montage).
  Pseudo bleu = allié, rouge = ennemi ; messages blancs (système) et pings « (Émission) » ignorés. Ils ne créent
  jamais de clip : l'éditeur les propose dans « Messages du chat sur la vidéo » (étiquette « jeu · allié/ennemi »),
  affichés 3 s par défaut. Vu sur le live du 26/11 : « (Tout) tuffboy : pd » (Omen ennemi) vers 19:50.
  Tuto de l'éditeur v3 : étapes « Nouveau » (retirer un moment, barre rouge et coupes, panneaux élargissables,
  sous-titres à cocher, chat du jeu). Sauvegarde du montage : automatique ~1 s après chaque changement.
- **Durée des montages 3 min par défaut (v0.1.6)** : Sky, 26/11 au soir. Migration une fois (`durationsV3`) :
  les anciens défauts (1 min, ou 30 s d'avant la v0.1.1) passent à 3 min ; un choix fait exprès est gardé.
  Sur le live du 26/11 : 7 clips pour Kills et Rires au lieu de 2.
- **v0.1.7 (26/11 au soir, idées de Sky)** :
  - **Durée par thème** (Réglages et premier lancement) : Kills / Drôle / Communauté / Discussion 1 min, Best-of 5 min.
    Dans l'éditeur, menu **« Durée »** à côté du thème (30 s, 1 min, 3 min, 5 min) : commande moteur `retarget`,
    refait les clips du thème avec les moments déjà trouvés (0 à 7 s), l'ancien montage gardé en
    `montage-<thème>.avant-duree.json`.
  - **Teaser** : 3 s des meilleurs instants au début (multi-kill : ~1 s autour de chacun des 3 derniers kills), le clip
    entier reste à sa place ; bouton « ⚡ Teaser ». Export : coupes franches (plus de fondu au noir de 0,12 s
    entre les coupes, qui faisait une « pause » entre les kills). Aperçu : 3 lecteurs de la même vidéo, les clips
    suivants préparés à l'avance (`buffered-video.jsx`) : chaque saut dans le live coûtait 0,04 à 0,55 s.
  - **Fins de partie** (`endgame.py`) : grand écran VICTOIRE / DÉFAITE au centre (pas la bannière de round, plus petite
    en haut avec « Équipe éliminée »…), puis « DÉTAILS DU RANG » « -25 SC » (masque des pixels colorés, plusieurs tailles,
    vote). Live du 26/11 : 5 défaites, VICTOIRE 13-11, RR -25 / +16 / -21. Chaque partie classée (écran du rang lu)
    ajoute en plus de la durée visée, dans l'ordre du live, aux montages Kills et Best-of : « win » / « loose » (~6 s)
    puis « rr+16 » (~5 s) (noms demandés par Sky).
  - **Titres et hashtags** proposés après l'export (« Copier titre + hashtags »).
  - **Export automatique** à la fin du live (case, décochée par défaut ; sans bulles du chat ni répliques).
  - **Apprendre de mes montages** (`style-model.js`) : après 3 montages retouchés, les suivants sont proposés comme le
    streamer les retouche (bords des clips, types retirés, mise en page, teaser, volumes) ; « Oublier mes habitudes ».
  - **Une seule fenêtre Sklip** ; **molette** pour défiler dans la timeline (Ctrl + molette : zoom) ; tuto v4.
  - **Analyse plus rapide** : fins de partie lues en parallèle du score / de la webcam / de la voix (cachées
    derrière, ~2 min 15 gagnées sur 3 h), lecture vidéo `-skip_frame noref` (chat du jeu 14 → 9 s). Lire plusieurs
    passages du chat en même temps perdait des messages : non retenu. Pistes audio déjà en Opus.
  - Reste : cases de style (« ensuite »), publication TikTok / YouTube (« pas encore »), rires / cris à tester en vrai live.
- **v0.1.8 (27/11)** :
  - Clips « win » / « loose » : **2 s** (Sky : « 6 s → 2 s »), qui commencent à l'apparition de l'écran VICTOIRE / DÉFAITE
    (`endgame.find_banners` relit les 4 s d'avant à 2 images/s : l'image clé tombait au milieu ou avant l'écran).
  - **Best-of dans l'ordre du live** (Sky 27/11) : plus de « meilleur clip à la fin » (`finale_last` retiré).
  - Éditeur : bouton **« 💬 Sous-titres »** en haut (toute la vidéo) ; listes séparées **« Chat du live (Twitch) »** et
    **« Chat en jeu (Valorant) »** ; teaser sélectionné → panneau « ⚡ Teaser » + « Aller au clip entier » (le « pd »
    introuvable : le teaser était sélectionné, ses coupes d'1 s n'ont pas de chat).
  - Montage refait (menu Durée, réanalyse) : les choix de l'ancien montage sont repris (`editor-model.carryChoices` :
    bulles cochées, répliques, sous-titres, textes, volumes, format, teaser enlevé).
  - Live analysé avant la v0.1.7 : « Réanalyser » une fois pour avoir les win / loose / rr.
- **v0.1.9 (27/11)** :
  - **Onglet « Clips »** (Sky : « voir nos clips finis, juste à les glisser vers TikTok Studio ou YouTube ») : toutes
    les vidéos exportées (`montages/` de chaque stream), titre + hashtags à copier, glisser la vidéo dans la page
    d'envoi (`startDrag` d'Electron), boutons TikTok Studio / YouTube Studio, « Déjà posté » (gardé dans la fiche .json).
  - **Musique libre de droits** (Sky : « bandes son open source, choisies selon la durée, postables sans problème
    de droits » ; style voulu : Chase Atlantic, The Weeknd, The Neighbourhood). Rien de CC0 dans ce style avec voix :
    pack de 10 morceaux **synthwave CC0** d'OpenGameArt (`app/music`, crédits dans `CREDITS.txt`) + dossier
    **« Mes musiques »** (Documents/Sklip/Musiques) pour les siennes (ex. Pixabay « dark rnb », licence Pixabay,
    pas CC0 : pas dans le pack). Éditeur : « 🎶 Musique libre » dans le mixeur (▶ écouter, 🔀 Changer, volume) ;
    `planMusic` : un morceau s'il couvre la durée, sinon plusieurs enchaînés (fondu de 2 s, `render.music_inputs`),
    volume égalisé (loudnorm), baisse sous la voix, fondu de fin. Réglage « Musique libre de droits » (décoché par
    défaut) pour les nouveaux montages et l'export automatique. Tuto v5.
- **v0.1.10 (27/11)** : même contenu que la v0.1.9, qui a été publiée **sans ses fichiers** (electron-builder ne trouvait
  pas tout de suite le brouillon créé avant lui et envoyait l'installeur dans un autre brouillon → plus de mise à
  jour automatique). Maintenant : `npm run release` construit seulement (`--publish never`), puis `gh release upload`
  envoie latest.yml + l'installeur + le .blockmap dans LA release, et la construction échoue s'il manque un fichier.
  Vraie cause trouvée ensuite : `app/package.json` était resté en 0.1.8 (seul package-lock avait été changé) →
  installeur « 0.1.8 ». La construction vérifie maintenant que le tag = la version de app/package.json.
  - **Pack de musiques vidé** (Sky : « enlève les anciens sons ») : les 10 morceaux synthwave CC0 sont retirés
    (récupérables au commit 7dfc59b). Les 5 lofi de Sky (Pixabay, licence qui interdit sans doute de les redistribuer
    dans une appli) sont dans **son** dossier « Mes musiques », renommés « lofi 1 » à « lofi 5 ». Il en ajoutera d'autres.
- **v0.1.11 (28/11)** :
  - **« Sans clavier ni souris »** (case à cocher, décochée par défaut) : à l'export, le micro capturé par Sklip est
    coupé entre les phrases (`render.mic_gate`, phrases = `speech` de l'analyse). RNNoise essayé puis abandonné
    (voix baissée de ~10 dB, clics pas enlevés). Sky va d'abord essayer de régler son micro Fifine.
  - **Enlever un passage** dans un clip (Sky : « 10 s où je ne fais que marcher entre deux kills ») : bouton
    « ✂ Enlever un passage » / touche X, deux clics à la barre rouge (`cutPassage` : deux morceaux collés, les moments
    restent sur les deux). Sur un multi-kill : « ⏩ Enlever les temps morts entre les kills » (`deadTimes` : trous de
    plus de 6 s, on garde 2,5 s après un kill et 3 s avant le suivant, sans couper une phrase).
  - **Heure du stream** sous la durée de chaque clip dans la timeline (« ✂ » devant un morceau coupé).
  - **Fins de partie ratées** : sur le live du 28/11, « 7 DÉFAITE 13 » (4:20:15) n'est restée que 3 s, entre deux
    images clés (4:20:14,1 et 4:20:18,3) → ni loose ni RR. Maintenant `endgame.rescue_endgames` relit en net les 30 s
    après le dernier score de chaque partie sans bannière (cache `endgame-rescue.json`). Sur ce live : la défaite,
    « -18 SC » et deux autres fins de partie ratées (14:38, 30:59). Il faut « Réanalyser » le live.
  - **Onglet Clips** : « Ouvrir TikTok Studio » ouvre l'appli web installée depuis Chrome / Edge (raccourci du menu
    Démarrer, `studio-apps.js`, `--app-launch-url-for-shortcuts-menu-item` = page d'envoi), sinon le site. Copie
    « titre + hashtags », « Titre » ou « Hashtags » ; titre proposé pour les vieux clips sans fiche.
  - Tuto v6 : toutes ces nouveautés.
- **v0.1.12 (28/11)** — **Vidéos YouTube** — Sky : « commencer à travailler la version YouTube ». Ses choix :
  26/11 1A 2C 3C 4AB 5 ; 28/11 : pas de teaser (elle commence par du Just Chatting), sous-titres coupés, export auto.
  Puis, inspiré d'une vidéo de Goomsii (« LE meilleur TRIO sur Valorant ??? », monteur pro : une partie racontée
  round par round, plans de ~4 s, coupes sèches, zoom sur la facecam, 15 s « Abonne-toi » noires, miniature avec sa
  tête détourée) : A oui, B oui (activable), C oui, D oui, E oui + bibliothèque de têtes, F oui.
  - Thème **« youtube »** (best-of du live 8–15 min, `youtube.select_long`) et **« youtube_partie »** (A : la
    meilleure partie, `youtube.select_game` : par round, de 6 s avant la première action — kill, mort, clutch,
    le streamer qui parle — à 3 s après la dernière, trou de plus de 15 s coupé ; resserré jusqu'à 12 min ; puis
    VICTOIRE / DÉFAITE + RR). Ajoutés tout seuls aux lives longs, en 16:9 seulement.
  - Les parties du live : les rounds du bandeau (`rounds_from_scores`). sur le live du 28/11, des parties de 9 rounds et une de 20 ;
    la bannière de fin tombe pendant le dernier round lu, avant la partie suivante (`youtube._games`).
  - C : `clip.part` (« game:3 » / « talk ») ; écran « PARTIE 2 » / « LA PARTIE » / « LE MOT DE LA FIN » (1,2 s +
    swoosh) seulement quand on change de partie, coupes sèches sinon (fade 0).
  - B : `youtube.reaction_zooms` (rires, cris, morts drôles, juste après un ace / clutch / 3 kills) → la webcam
    grossit 2,4× (bord violet) dans son coin ; case « Zoom webcam sur tes réactions » (cochée par défaut).
  - D : 15 s de fin, « ABONNE-TOI » en haut, « et rejoins-moi en live sur Twitch » + twitch.tv/<chaîne> en bas, le
    milieu libre pour les écrans de fin de YouTube Studio. Le lien Twitch aussi dans la description.
  - E : miniature 1280×720 : image du meilleur moment, tête détourée de **Documents/Sklip/Têtes** (rire.png,
    choc.png, content.png, rage.png… choisie selon le meilleur moment ; LISEZ-MOI : Paint « Supprimer
    l'arrière-plan »), sinon la webcam ; deux lignes blanc / jaune. Onglet Clips : « 🔀 Autre tête », « 📁 Mes têtes »
    (commande moteur `thumbnail`, paramètres gardés dans la fiche .json).
  - F : Just Chatting du début en ouverture et de la fin en conclusion (`intro_span` / `outro_span`, 45 s où le
    streamer parle le plus s'il n'y a pas de moment).
  - Tuto v7.
  - **Sklip ouvert pendant l'enregistrement** — Sky : « si je lance Sklip après avoir lancé le
    stream, ça marche ? ». Avant : seulement l'analyse de fin (pas de pistes séparées, F9 ni Twitch). Maintenant, à la
    connexion, `obs-watcher` lit `GetRecordStatus` (lecture seule, `outputDuration`) et émet `recordStarted` avec
    l'heure du vrai début (`late: true`) : capture audio, F9, Twitch, scènes et journal à partir de là. Une simple
    reconnexion à OBS pendant un enregistrement déjà suivi ne change rien. Moteur : le calage des pistes cherche au bon
    endroit (`sync_track(guess=…)`), et un clip d'avant les pistes prend le son mixé de la vidéo (`render.LATE_TRACKS`).

## 28/11/2026 (après-midi) — améliorations demandées par Sky (« 1 oui 2 oui 3 fait comme pour tiktok 4 oui 5 oui 6 oui »)

Choix de Sky : détourage par mini IA (MODNet), YouTube « comme TikTok », VOD d'un pote : Goomsii
(https://www.twitch.tv/videos/2928418692, 4 h 15, **1280×720 60 i/s**, téléchargée dans `vods/pote-goomsii-2928418692.mp4`).

1. **Têtes détourées toutes seules** (`engine/sklip_engine/cutout.py`) : MODNet (Apache-2.0, ONNX ~25 Mo,
   Hugging Face `Xenova/modnet`, téléchargé une fois dans le cache Hugging Face comme le modèle des sous-titres).
   Dans une pièce sombre, MODNet prend aussi la chaise / l'étagère : `bust()` ne garde que la grande tache sûre puis
   une forme de buste autour de la tête. Photo du streamer jamais touchée : copie dans `Têtes/Détourées auto`
   (refaite si la photo change), PNG déjà transparent gardé tel quel. **Sans photo**, la miniature détoure la webcam
   au meilleur moment (`youtube._cut_webcam`). LISEZ-MOI mis à jour (plus besoin de Paint ; la note est réécrite).
2. **Rires et cris sans piste micro** : ils existaient déjà pour la piste micro Sklip (section 11). Maintenant aussi
   dans le son de la vidéo (VOD, live d'un pote, Sklip ouvert en retard) : `voice.vocal_moments_from(mixed=True)`,
   transcription obligatoire, cris ≥ 13 dB, 4 par heure, 6 passages écoutés par heure (~4 min pour 4 h).
   `voice.json` version 2 : refait à la réanalyse des lives sans piste micro. Goomsii : 6 (« Ah ah ah ah », « Non »…).
3. **YouTube comme TikTok** : le bouton ouvre `youtube.com/upload` (fenêtre d'envoi de YouTube Studio), dans
   l'appli « YouTube Studio » ou « YouTube » installée depuis Chrome / Edge si elle existe (pas sur le PC de Sky :
   l'infobulle explique comment l'installer), sinon dans le navigateur ; on glisse la vidéo et la miniature.
4. **Analyse plus rapide** : l'image est décodée par la carte graphique (`kill_detect.GPU_DECODE`, d3d11va, RX 6600
   de Sky ; seules les 4 images / s analysées reviennent) : 30 min de VOD 1080p en 80 s au lieu de 143 s, mêmes
   détections (0 désaccord sur 15 min). Retour au processeur si ça échoue ; jamais pendant le live (scan-chunk).
   Le processeur étant libre, le bandeau du haut et les fins de partie sont lus **en même temps** que l'image.
5. **Clutchs par la bannière de Valorant** (`engine/sklip_engine/ceremony.py`) : à chaque round gagné, la bannière
   (« CLUTCH », « ACE », « SANS FAUTE », « ÉCONOME », « ACE D'ÉQUIPE », « VICTOIRE »…) lue avec l'OCR de Windows
   (~2 min, en parallèle). CLUTCH + streamer pas en spectateur → clutch (ajouté s'il manquait) ; round lu sans
   CLUTCH → le clutch compté est écarté. Live du 28/11 : 7 bannières CLUTCH, toutes de coéquipiers (Sky regardait
   « bom » — le pseudo est sous la bannière) ; le « clutch » de 0:53:02 (Valorant : VICTOIRE) est écarté.
   Toujours pas vu de vrai clutch de Sky.
6. **VOD d'un pote (720p)** — tout se lit à l'échelle. Corrigé grâce à elle :
   - **Menu d'achat** pris pour l'emblème de kill (ouvert / fermé vite : les cases de compétences au centre en bas) :
     27 faux kills sur 147, dont 2 dans un « ace ». `killfeed.drop_menu_kills` (grand écran gris foncé : vrais
     kills ≤ 34 %, menu 54–73 %).
   - **Kills hors partie** (25 min de match à mort par équipe avant la 1re partie) tous comptés dans le 1er round →
     « ace » de 54 kills. `rounds_from_scores` : le 1er round d'une partie commence au plus 60 s avant le 1er score
     lu, le dernier finit 30 s après le dernier (`GAME_LEAD`, `GAME_TAIL`).
   - **Webcam** collée sous la mini-carte (calme elle aussi) : prise avec. `camdetect._aspect_bonus` (16:9 / 4:3).
   - Résultat Goomsii : 120 kills, 16 multi-kills, 0 ace / clutch à elle (l'ACE et les 2 CLUTCH lus sont de ses
     mates), 77 morts, 8 parties, 112 rounds, webcam (0 ; 0,374 ; 0,310 ; 0,315).
   - Reste : le fil des kills (`weapon_icons`) rate des lignes en 720p (pas utilisé pour trier, seulement couteau).

### 28/11/2026 (soir) — 2e série d'améliorations (réponses de Sky : « 1 oui mais met bien mates derrière… »)
1. **Moments des mates** : la bannière CLUTCH / ACE d'un coéquipier devient `clutch_mate` / `ace_mate` (avec son
   pseudo, `meta.player`), libellés « Clutch de bom (mate) », « Ace (mate) », catégorie « Mates » dans la frise.
   Nouveau thème **« Réactions (mates) »** (`reactions`), ajouté tout seul dès 2 moments de mates. Scores bas
   (50 / 55) : ils passent après les moments du streamer dans le best-of.
2. **Autres bannières** : `team_ace` (ACE D'ÉQUIPE), `flawless` (SANS FAUTE), `thrifty` (ÉCONOME) deviennent des
   moments ; la bannière ACE du streamer confirme son ace (un 4K lu dans le même round devient un ace).
3. **Pseudo du streamer** : `killfeed.player_name` lit le fil des kills juste après 20 de ses kills (« SkyjoyTGG »
   18 fois sur 20 ; Goomsii cache son pseudo → « Moi »), en cache `player.json`, dans `session.player`. La zone de
   la bannière descend jusqu'au pseudo dessous (`ceremony.BOX` 0,10–0,31) : la bannière est à lui si le pseudo
   correspond, sinon on regarde s'il est en spectateur (`ceremony.is_mine`). Cache `ceremonies-v2.json`.
4. **Fin d'analyse en parallèle** : relecture des kills, menu d'achat, couteau et pseudo (`analyze._kill_events`)
   tournent pendant la webcam, la voix et les bannières.
5. **Miniature** : la webcam d'origine est floutée dans l'image du jeu derrière la tête (plus de tête en double).

### 28/11/2026 (nuit) — 3e série (Sky : « oui met tout en place » + qui joue quel agent)
1. **Qui joue quel agent** (`engine/sklip_engine/roster.py`) : dans le fil des kills, le portrait de l'agent est
   juste à gauche du pseudo. Sklip lit les pseudos (OCR Windows) et compare le portrait aux portraits officiels du
   fil des kills (`killfeed_<uuid>.png`, téléchargés par `app/src/main/agents.js`, liste rafraîchie si elle date
   d'avant). Jusqu'à 40 images par partie, en parallèle de l'analyse, cache `roster.json`, `session.roster`.
   Goomsii : « bom » Sage puis Reyna, « m8tof » Clove, elle-même (« Moi ») Neon / Cypher / Reyna / Killjoy… (90 s
   pour 112 rounds). Les textes qui ne sont pas des pseudos sont écartés (« Erreur de tir », nom d'un agent).
   Éditeur : « Qui parle ? » propose d'abord « bom — Viper » (coéquipiers de la partie du clip, sans le streamer) ;
   choisir le pote met tout seul l'agent qu'il jouait dans cette partie. « + Faire parler un pote ici ».
2. **Webcam de la VOD du 01/11** : était collée au coin (0 ; 0 ; 25 % ; 27 %), maintenant 2,7 % / 5,6 % / 22,3 % ×
   21,9 % comme sur les autres lives. Bords de l'image un peu moins favorisés, cadre net et permanent de la webcam
   compté même si Sky bouge juste à côté (`camdetect.FRAME_EDGE`). Test sur les cartes de la vraie VOD
   (`tests/data/cam-vod-0111.npz`).
3. **Fil des kills en 720p** : l'arme cherchée dans les 12 % avant la victime (après elle, Valorant ajoute de petites
   icônes chez Goomsii) et lignes coupées par l'arme acceptées : ligne trouvée sur 40 kills sur 40, 0 faux couteau
   sur 120 kills, le couteau de Sky (VOD du 25/11) toujours reconnu.
4. **Thème « Réactions »** : clips des mates plus courts (8 dernières s du clutch, 14 s avant un ace) : 3 clips en
   1 min sur Goomsii au lieu de 1.
5. **Relecture des kills 2 fois plus rapide** : relecture fine, fil des kills, menu d'achat et couteau lisent 4 kills
   en même temps (`kill_detect.pmap`) : 74 s → 35 s pour 40 kills, mêmes résultats. (Le chat du jeu ne prend que
   ~11 s : pas la peine de le déplacer.)
6. **Éditeur** : texte « CLUTCH DE BOM » dans l'aperçu et à l'export, case « Clutch / ace des mates » pour l'enlever
   (`texts.mates`) ; icône à part pour les mates (frise, page du live).
7. **GitHub Actions** : checkout, setup-python, setup-node en v7 (Node 24 ; les v4/v5 allaient être retirées).
8. Reste : test pendant un vrai live (Sky : plus tard).

### 28/11/2026 (nuit) — 4e série (Sky : « oui met tout en place »)
1. **Sa propre voix jamais proposée** : les répliques du vocal du jeu dites par l'agent que le streamer joue dans la
   partie du clip (lu dans `session.roster`) sont écartées (`voicechat.own_agents`, `attach_voices(own=…)`), même
   quand la piste micro manque.
2. **Discord : les potes retenus** : quand Sky choisit « bom » pour une phrase entendue sur Discord, Sklip le retient
   (`settings.discordMates`) ; la liste « Qui parle ? » range d'abord les potes les plus choisis et un bouton
   « C'est bom ? » propose le plus probable (`editor-model.rankTeam`, `discordGuess`).
3. **Carte « Équipes » sur la page du live** : une ligne par partie (« Toi Neon / bom Viper / roxo Reyna ») ; un clic
   sur un pseudo mal lu permet de le corriger (`lives.renameRosterPlayer`, met à jour `session.json` et le cache
   `roster.json`, marqué `fixed`).
4. **Noms des thèmes identiques partout** : « Réactions des mates », « Best-of du live »… ; un test compare
   `renderer/constants.js` à `moments.py` (`app/test/themes.test.js`).
5. **Un seul code pour comparer les pseudos** : `engine/sklip_engine/text.py` (`plain`, `name_key`, `is_self`,
   `same_player`), utilisé par ceremony, endgame, killfeed, roster et voicechat.
6. **Temps réel d'une analyse complète sans cache** (VOD de Goomsii, 720p, 112 rounds, pendant que d'autres tests tournaient) : plus de 14 min ; l'image prend ~11 min (26 morceaux de ~27 s), la voix ~2,5 min, les rires ~2,5 min.

### 29/11/2026 — disque de Sklip et « un pote m'a ajouté »
1. **Choisir le disque** (Réglages → « Disque de Sklip ») : boutons C:, D:… avec la place libre, ou « Autre dossier… ».
   Disque choisi → dossier « D:\Sklip » : pistes audio capturées pendant le live (`Captures`), lives analysés, montages.
   Les lives d'avant restent visibles là où ils étaient (`oldLibraryRoots`), « Mes musiques » / « Mes têtes » sont copiés
   (rien d'écrasé ni d'effacé). Pas de changement pendant un live. L'enregistrement OBS reste là où OBS le met.
   Code : `app/src/main/storage.js`, tests `app/test/storage.test.js`.
2. **Un pote m'a ajouté** : quand on ajoute un pote, Sklip le prévient une fois (message `inv-<moi>-<lui>` sur le
   serveur des amis, envoyé comme une « réponse » : aucun changement du serveur, les anciennes versions l'ignorent).
   Chez lui : notification Windows, pastille sur « Réglages », et « Ils t'ont ajouté » avec « Ajouter aussi » / « Refuser »
   (refusé = plus proposé). À côté de chaque pote : « ✓ t'a ajouté aussi » ou « en attente : il doit t'ajouter ».
3. **Accueil → carte « Enregistrement »** (Sky : « voir si ça enregistre bien ») : point rouge qui clignote, « Ça enregistre
   bien depuis 1 h 12 », un vu-mètre par piste (jeu, micro, Discord, musique) avec « son reçu » / « silencieux depuis… » /
   « pas ouvert », marqueurs, scène OBS, place libre. Le moteur écrit `status.json` toutes les 2 s dans le dossier de
   capture (`audio_capture.write_status`) ; l'appli le lit chaque seconde (`recording:status`, `renderer/recording-view.js`).
   Essai réel de 5 s sur le PC de Sky : Valorant, micro, Discord, Spotify captés avec leur niveau. Marche aussi en
   enregistrement seul, sans live.
4. **Barre d'analyse au rythme du temps réel** (Sky : « on arrive vite à 96 % mais les 4 derniers prennent beaucoup
   plus de temps »). Mesure sur son PC, VOD de 3 h 20 sans cache : 35 min, dont image 11 min 50 (l'ancienne barre lui
   donnait 2 → 85 %), webcam 1 min 25, voix + rires 8 min, chat du jeu 1 min 30, **vocal du jeu 12 min** (bloqué à 98 %).
   Maintenant chaque étape a la part de la barre qu'elle prend en temps (`engine/sklip_engine/progress.py`, durées dans
   `analyze._plan`) ; une étape qui ne dit pas où elle en est avance toute seule en douceur ; une fois les clips choisis,
   la fin est recalée sur leur durée (la barre ne recule jamais). Vérifié sur 40 min de VOD : barre à 10 points près du
   temps réel (avant : 96 % aux deux tiers du temps). Le temps restant est donc affiché jusqu'à 99 %.
   Pas de case « priorité haute » : après le live le PC ne fait rien d'autre, ça ne changerait presque rien, et pendant
   une partie ça ferait ramer Valorant et OBS.
   À faire ensuite : accélérer « Vocal du jeu » (ne transcrire que quand l'icône d'un coéquipier s'allume).
5. **Relancer un live pendant une analyse** (Sky : « les deux ») — `app/src/main/analysis-control.js` :
   - **File d'attente** : une analyse à la fois ; celle qui arrive pendant une autre (fin d'un 2e enregistrement,
     réanalyse) attend son tour et démarre toute seule ensuite (avant : refusée, « Une analyse est déjà en cours »).
   - **Pause pendant l'enregistrement** : dès qu'OBS enregistre, l'analyse en cours est gelée (moteur + FFmpeg, commande
     moteur `pause` → `engine/sklip_engine/suspend.py`, NtSuspendProcess de Windows) et reprend toute seule à l'arrêt
     (ou si OBS se ferme). Rien n'est perdu. Sklip fermé pendant une pause : le moteur est dégelé avant de quitter.
     Le temps en pause est retiré du chrono (temps restant juste). Accueil : « Analyse en pause », barre grisée,
     « Ensuite : … » pour celles qui attendent.
   Vérifié : tests (file, pause, processus + enfant vraiment gelés puis repartis) et essai réel sur une commande du
   moteur (4 processus gelés, FFmpeg figé pendant 10 s puis reparti). Pas encore essayé pendant un vrai enregistrement OBS.
6. **Optimisations de l'analyse** (Sky : « tout ») — même VOD de 3 h 20, sans cache : **35 min → 21 min**, mêmes
   résultats (63 moments, 84 clips, webcam au même endroit, 19 répliques au lieu de 18).
   - Webcam, calage des pistes, voix / rires / cris : lancés dès le début, pendant que la carte graphique lit l'image
     (`analyze._find_cam`, `analyze._listen`) → plus aucune attente après l'image (avant : ~10 min).
   - Vocal du jeu : 12 min → 3 min 15. Recherche des icônes seulement dans la bande où elles apparaissent + plusieurs
     images à la fois (même résultat, ~3,5× plus vite) ; « noref » au décodage ; chaque passage lu une seule fois
     même s'il est dans plusieurs thèmes ; Whisper seulement autour des prises de parole (avant : le clip entier).
     Discord : chaque passage transcrit une fois (`voicechat.merge_spans`).
   - Moteur « léger » qui reste ouvert pour les petites commandes (miniatures, cadrage, sous-titres, chat du jeu,
     musiques) : plus de ~1 s de démarrage à chaque fois, Whisper reste chargé ; se ferme tout seul après 5 min sans
     demande (mémoire libérée pendant le jeu). `python -m sklip_engine serve`, `engine-bridge.createWorker`.
   - Reste le plus long après l'image : relecture fine des kills + bannières + agents (~5 min 20 sur 3 h 20).
7. **Encore plus vite + avancer pendant le live** (Sky : « 1 et 4 oui ») :
   - Après l'image : relecture fine des kills par la carte graphique (128 s → 65 s, mêmes kills) ; images de la liste
     des agents lues 4 à la fois (90 s → 59 s, même équipe). Même VOD de 3 h 20 : **35 → 21 → 16 min**, mêmes
     résultats (63 moments, 84 clips, 70 kills, 19 répliques, pseudo trouvé). Barre recalée (écart ≤ 2 points).
   - Mode « à la fin du stream » (celui de Sky) : Sklip lit déjà l'enregistrement **pendant les passages calmes**
     (scène OBS de discussion ou de pause), toutes les 30 s, par morceaux de 10 min max, jamais pendant une scène de
     jeu (`live-analysis.js`, `isCalm`). À la fin du live il ne reste que le reste ; la barre en tient compte.
     Le mode « Pendant le stream » ne change pas (toutes les 5 min). Pas encore essayé pendant un vrai live (un
     enregistrement MP4 n'est pas lisible pendant l'écriture : Sklip le voit et lit tout à la fin, comme avant).
8. **Version visible, reprise d'analyse, bouton Annuler** (Sky : « la version visible à l'accueil », « ajoute une
   reprise d'analyse », « et un bouton annuler ») :
   - Accueil : pastille « v0.1.15 » à côté de « Salut » (`app:version`).
   - Lecture de l'image gardée morceau par morceau (`.sklip/scan-parts`, `kill_detect.scan_video(parts_dir=…)`).
     Analyse notée dans `analyse-en-cours.json` (userData) avec son dossier (message moteur `folder`). Sklip fermé
     ou planté : à la réouverture, « Analyse interrompue » → **Reprendre** (même dossier, ce qui est fait n'est pas
     refait) ou **Abandonner** (dossier commencé retiré, vidéo intacte). Essai réel : coupée après 3 morceaux sur 20,
     reprise → les 3 morceaux relus instantanément, la suite continue.
   - Quand Sklip se ferme pendant une analyse, le moteur est arrêté (avant : il continuait caché, sans affichage).
   - Bouton **Annuler** sur l'analyse en cours (confirmation) : moteur + FFmpeg arrêtés, dossier commencé retiré ;
     les analyses en attente continuent.
   - Construction GitHub v0.1.15 en échec à « Tests de l'appli » (journal illisible sans connexion) : les tests en
     échec s'affichent maintenant en annotations ; le test du moteur léger ne tourne qu'avec engine\.venv.
9. **Confidentialité Twitch** (Sky : « on doit se connecter avec Twitch, ils ont accès à nos infos ? » → « oui ajoute ») :
   bloc repliable « 🔒 Ce que Sklip voit (et ne voit pas) » sous le bouton Twitch (tuto et Réglages,
   `twitch-block.jsx` → `PrivacyNote`). Une seule permission demandée (`user:read:chat`) ; pas d'accès à l'e-mail,
   au mot de passe, aux MP, aux revenus, aux réglages de chaîne, ni d'écriture dans le chat. Tout reste sur le PC ;
   seule exception : le relais « Amis de confiance » voit le pseudo pour acheminer les extraits. Comment retirer l'accès.
   À garder vrai si on ajoute un jour une permission Twitch.
10. **Réanalyse bloquée sur 1 %** (Sky, v0.1.17, live de 4 h 22) : l'image était en cache, mais voice.json v1
    (avant le 28/11) oblige à réécouter toute la voix (~4,5 min par heure, mesuré) alors que la barre comptait 0 s
    pour cette étape. `_plan` : la voix compte maintenant `PER_HOUR["voice"]` quand elle doit être refaite et que
    l'image est déjà faite (`_voice_cached`, même règle que `_listen`) ; 1re analyse inchangée (voix lue pendant l'image).
11. **Mises à jour proposées** (Sky : « quand une maj est dispo elle soit proposée, ça ne se met pas à jour chez
    mes potes ») : avant, `checkForUpdatesAndNotify()` une fois au lancement, téléchargement silencieux, installation
    seulement à la fermeture (Sklip fermé trop tôt → rien). `app/src/main/updater.js` : recherche au lancement puis
    toutes les 2 h, journalisée ; bouton « ⬆️ Mettre à jour » dans la barre de gauche
    (`UpdateButton`, Sky 30/11 : « uniquement si une mise à jour est disponible »), visible seulement quand la nouvelle
    version est téléchargée (« Mise à jour… 42 % » pendant le téléchargement) ; clic → confirmation, quitAndInstall
    silencieux + relance (l'analyse en cours est reprise). Sans clic : installée à la fermeture. Les potes reçoivent le bandeau à partir de la version suivante.

## 30/11/2026

1. **Time code des répliques des coéquipiers** (Sky : « quand les agents parlent, ajouter la possibilité de mettre un
   time code pour que ce soit plus précis ») : dans l'éditeur, chaque réplique a « Affichée de [0:03.4] ⏱ à [0:05.8] ⏱ »
   (temps dans le clip, au dixième ; « 3,4 », « 1:05.2 »… acceptés ; ⏱ = instant où est la vidéo). Réglé à la main →
   `manual: true`, affichée exactement sur ce passage, dans l'aperçu comme à l'export (`voiceShown`, `setVoiceTimes`).
2. **Losanges dans certains sous-titres** (Sky) : la réponse du moteur (sous-titres, plusieurs Ko) arrive à l'appli
   en morceaux ; `chunk.toString('utf8')` cassait un « é » coupé entre deux morceaux → « �� », au hasard.
   `engine-bridge.js` : `utf8Reader()` (StringDecoder) pour le moteur et le moteur léger. Vérifié sur une vraie VOD.
3. **CapCut pour PC** (Sky : « à l'export, la possibilité de mettre sur CapCut en ouvrant l'appli du PC si elle est
   installée ») : bouton « ✂️ CapCut » à la fin de l'export (avec « ⇱ Glisse la vidéo ») et sur chaque carte de
   l'onglet Clips, seulement si CapCut est trouvé (`studio-apps.capcutExe` : %LOCALAPPDATA%\CapCut\Apps\CapCut.exe,
   sinon raccourci « CapCut » du menu Démarrer). CapCut n'accepte pas de vidéo en argument (rien de documenté) :
   Sklip l'ouvre et montre la vidéo dans l'Explorateur, à glisser dans CapCut.
4. **Effets vidéo** (Sky : « zoom, tremblement de cam etc. » → « 1, tu peux les mettre de base, 2-3 seraient à
   cocher ») : `app/src/renderer/effects-model.js` + `engine render.effects_filter`. De base, posés tout seuls :
   🔍 zoom punch sur chaque kill, 📳 tremblement (multi-kill, ace, cri), ⚡ flash (dernier kill d'un ace / clutch).
   À cocher (« Effets posés tout seuls », retenus dans les réglages) : 🔎 zoom lent avant le kill qui gagne un clutch,
   🌈 glitch sur les kills d'un multi-kill, ⚫ noir et blanc (mort drôle, défaite), 🌑 vignette pendant un clutch.
   Les effets auto sont recalculés depuis les moments (suivent coupes, rognages, teaser) ; project.fx garde les
   ajouts / retraits à la main. Éditeur : bouton « ✨ Effets ✓ », repères dans la timeline (clic = y aller), panneau
   « ✨ Effets » du clip (time code, force Léger / Moyen / Fort, Retirer, + Ajouter ici), touches Z / S / F.
   Aperçu en direct (mêmes formules, CSS) ; à l'export, seulement l'image du jeu (la webcam ne bouge pas).
   Pas encore : ralenti et arrêt sur image (changent la durée du clip → musique, sous-titres, répliques à décaler).
5. **« 📂 Ouvrir le dossier des clips »** dans l'onglet Clips (Sky : « ma pote a exporté mais ne trouve pas son
   clip ») : ouvre l'Explorateur sur la dernière vidéo exportée (sélectionnée), sinon sur Sklip\Streams ; le chemin
   ouvert est affiché, avec « chaque live a son dossier, les vidéos sont dans montages ».
6. **Thème « Tous les clips du live »** (Sky : « un thème où il y a un montage avec tous les clips du live ») :
   chaque moment repéré, tous thèmes confondus (kills, drôle, communauté, réactions des mates…), dans l'ordre du
   live, sans limite de durée (« auto »), avec les fins de partie classée. Toujours proposé dans le menu « Thème »
   de l'éditeur, même pour un live déjà analysé (créé à la demande, sans réanalyse), et cochable dans les réglages.
   Sur le live du 29/11 : 84 clips, ~31 min.
7. **Analyse échouée chez une pote** : « 'utf-8' codec can't encode character '\udc8f' … surrogates not allowed ».
   Un texte envoyé au moteur (message du chat, titre…) contenait une moitié d'emoji ; l'écriture de session.json
   plantait. Les moitiés d'emoji sont maintenant retirées à l'envoi (appli) et à la réception (moteur). Message
   reproduit à l'identique avant correction ; tests ajoutés des deux côtés.
8. **« 📨 Envoyer le rapport à Sky »** (Sky : « un bouton rapport de bug pour que tu le reçoives, analyses et corriges ») :
   dans Réglages → « Un problème ? », sur le bandeau « L'analyse a échoué » et sous la frise du journal quand un live a
   une erreur. Le rapport (journaux, version, PC, journal du dernier live, sans mot de passe ni jeton, + un mot
   facultatif) part compressé par le mini-serveur Sklip, avec la connexion Twitch : message « réponse » de type « bug »
   comme les invitations (rien à changer ni redéployer sur le serveur). Le Sklip de Sky le range dans
   `<bibliothèque>\Rapports\<date>_<pseudo>_v<version>.txt`, notifie, et l'efface du serveur. Sans Twitch ou sans
   internet : le fichier est créé sur le Bureau comme avant. Destinataire : `bugReportsTo` dans app/config.json.
   Pour corriger : Sky dit « regarde les rapports », Claude lit ce dossier.
9. **Rapport d'un pote (RTX 5070 Ti, Ultra 7 265KF)** : aucune analyse jamais terminée depuis le 29/11 (« Moteur :
   analyze » sans « terminé », relancée 4 fois, 30 min à 2 h 20 chaque fois, pas d'erreur). Seule différence avec le
   PC de Sky : une carte NVIDIA. Whisper était en device="auto" → CUDA, alors que Sklip n'embarque ni cuBLAS ni cuDNN.
   Whisper forcé sur le processeur (SKLIP_WHISPER_DEVICE=cuda pour essayer la carte). Hypothèse non confirmée :
   chaque étape de l'analyse (et les pauses pendant l'enregistrement) est maintenant écrite dans le journal, le
   prochain rapport dira où ça bloque. (« Une analyse est déjà en cours » à la fin du live : déjà réglé par la file
   d'attente depuis la v0.1.15 ; il était en v0.1.14.)
10. **« 🔄 Rechercher une mise à jour »** (Sky : « ajouter un bouton recherche de mise à jour ») : à côté de la version
    sur l'accueil et dans Réglages → Mise à jour. Demande à GitHub tout de suite (au lieu d'attendre la recherche
    toutes les 2 h) et répond : « Tu as la dernière version », « v… trouvée, elle se télécharge », « prête : clique sur
    Mettre à jour » ou « impossible de joindre GitHub ». (updater.checkNow, IPC update:check.)
11. **Points de sauvegarde de l'analyse** (Sky : « si la première analyse bug, qu'elle sache où ça s'est arrêté et
    garde en mémoire ce qu'elle a déjà analysé » → « ajouter 1, 2 et 3 ») — `engine/sklip_engine/checkpoint.py` :
    - `.sklip/etapes.json` : étape en cours + essais de chaque étape. Accueil : « Arrêtée à l'étape : Vocal du jeu
      (2e essai) » sur le bandeau « Analyse interrompue » (app `analysis-steps.js`), et dans le journal Sklip.
    - Filet de sécurité : une étape facultative (webcam, voix, fins de partie, bannières, agents, chat du jeu, chat lu
      à voix haute, vocal, Discord, cadrage) bloquée 2 fois est sautée à la reprise ; une étape qui lève une erreur
      est sautée tout de suite (erreur notée). L'analyse finit sans elle : `session.skipped_steps`, ligne rouge
      « Analyse finie sans certaines étapes » dans le journal (avec le bouton du rapport). Image, score et kills : jamais
      sautés. Nouvelle version de Sklip (SKLIP_VERSION) : tout est réessayé.
    - `.sklip/transcriptions.json` : ce que Whisper a entendu, passage par passage (micro, jeu, Discord) : une étape
      longue reprend où elle en était.
12. **Analyse échouée : rien du live n'est perdu** (Sky : « si ma pote fait la maj et réanalyse, elle aura quand même
    tous les moments, y compris l'interaction avec le chat Twitch ? ») — avant, un échec de l'analyse de fin de live
    oubliait ce qui venait du live, et « Analyser une vidéo » repartait de la vidéo seule (sans chat, raids,
    marqueurs ni pistes audio séparées).
    - L'échec reste proposé sur l'Accueil : bandeau « Analyse échouée » avec l'erreur et « Relancer l'analyse »
      (reprend avec les points de sauvegarde et tout le live).
    - « Analyser une vidéo » sur un enregistrement OBS fait par Sklip retrouve tout seul le live (app
      `recover-live.js`) : heures de `recordings.json` → chat/raids/viewers Twitch (`pending/twitch-*.json`),
      marqueurs du journal, pistes audio de `captures/` (dossier le plus proche du début ; gardées 7 jours).
      Vérifié sur le live de Sky du 29/11 : 4 pistes + données Twitch retrouvées.

## 01/12/2026

1. **Accents cassés « REP�R� » chez une pote (WhiteColors_)** — l'exe du moteur (PyInstaller) ignore
   PYTHONIOENCODING : il parlait à l'appli en cp1252. Chaque « é » sorti du moteur arrivait en « � » (sous-titres),
   et ce que l'appli lui envoyait était mal lu (chat Twitch, titres, chemins avec accents). Vérifié avec un mini exe
   PyInstaller. Corrigé deux fois : `_utf8_stdio()` en tête de `__main__.py` + option `--python-option "X utf8"` dans
   `engine/build.bat`. Test `test_stdio_utf8.py` (échoue sans la correction). Les sous-titres déjà enregistrés
   avec « � » sont regénérés à l'ouverture du montage (`dropBrokenSubs`). Chez Sky (lancé en dev avec
   PYTHONIOENCODING), rien n'était visible.
2. **9:16 sans webcam** (« quand j'active pas la cam, on voit rien, c'est pas complet l'écran » ; Sky : « si la cam
   est désactivée, que l'emplacement reste sur le jeu mais en grand ») — l'export mettait déjà le jeu en plein
   écran, mais l'aperçu de l'éditeur gardait une case « CAM » vide. `shownLayout()` : sans webcam, l'aperçu, les
   bulles du chat et les répliques sont placés comme « Jeu seul ».

## 02/12/2026

1. **Cases à cocher dans « Moments détectés »** (Sky : « une option pour décocher ou cocher les clips afin qu'ils
   apparaissent dans la timeline ») — une case devant chaque moment : cochée = son clip est dans la timeline.
   Décochée : le clip sort de la timeline mais est gardé de côté (`project.parked`) avec sa place et ses réglages
   (découpe, cam, sous-titres…) ; recoché, il revient tel quel. Jamais ajouté : nouveau clip à la fin. Remplace le
   bouton « + Ajouter » (le ✕ pour retirer un moment de la liste reste). `toggleMoment` / `clipOfMoment` dans
   `editor-model.js`, texte du tuto mis à jour.
2. **Filtre par type à côté de « Moments détectés »** (Sky : « une liste déroulante qu'on peut cocher à côté de
   moments détectés » → choix « Filtrer par type ») — bouton « Types ▾ » : cases à cocher par type (Kill,
   Multi-kill, Raid, Clutch, Rire…, avec leur nombre), « Tout cocher » / « Tout décocher ». Ne change que la liste,
   pas la timeline. Gardé dans le montage (`project.typesOff`). Composant `TypeFilter` dans `editor.jsx`.

## 06/12/2026

1. **Bouton « 🗣 Mates » en haut de l'éditeur** (Sky : « quand des mates parlent en jeu, l'option en haut comme teaser
   pour que les agents et sous-titres apparaissent ; ils ne sont pas proposés quand des gens parlent dans mon équipe »)
   — les répliques étaient bien trouvées (live du 06/12 : 59 dans le montage Kills) mais proposées décochées, clip
   par clip, dans le panneau de droite. Le bouton les affiche toutes (portrait de l'agent + sa phrase) ou les enlève ;
   « Mates 3/12 » quand seules certaines sont cochées ; grisé si personne ne parle. Le choix suit au montage suivant
   (`voicesAll`, `carryChoices`). `voicesCount` / `setAllVoices` dans `editor-model.js`. Discord n'est pas concerné.
2. **Lecture de texte de Windows en parallèle** — live du 06/12 : « Bannières de fin de round » sautée (« Another
   RecognizeAsync operation is already running! ») et moteur planté sur game-chat (code 3221225477). Un seul
   OcrEngine était partagé par toutes les étapes et les demandes de l'éditeur ; il ne lit qu'une image à la fois.
   Maintenant un lecteur par fil (`gamechat._ocr_engine`, threading.local). Reproduit : 8 fils × 15 lectures →
   109 échecs sur 120 avant, 0 après. Test `test_ocr_threads.py`.
3. **« Mes potes » (Discord ↔ Valorant)**, étape 1 du projet « qui parle sur Discord » (Sky : un seul bot visible,
   gratuit, chacun son bot ; rôle « Sklip » = seuls ces membres sont suivis ; le bot ne partagera que « qui parle
   quand », jamais les voix). Réglages : une ligne par pote, pseudo Discord + pseudo en jeu (`settings.potes`,
   `potes-block.jsx`). Éditeur : dans « Ce que disent tes coéquipiers », les potes listés passent en premier
   (« Huzuha — Killjoy (Discord : Huzu) ») et, s'il n'y a qu'un pote listé dans la partie, une phrase Discord
   propose « C'est Goomsi ? » qui met son agent. Pseudos comparés sans #tag, accents ni majuscules (`normName`,
   `poteOf`). Étapes suivantes : bot Discord (rôle « Sklip », un seul bot par salon, partage via le relais), puis
   apprentissage des voix.
4. **Icône de la fenêtre** (Sky : « fais en sorte que ce soit la même quand elle est ouverte ») — Sky lance Sklip en
   développement (`electron.exe`) : sans icône de fenêtre, la barre des tâches montrait l'atome d'Electron.
   `BrowserWindow({ icon: build/icon.ico })` + `app.setAppUserModelId('fr.sklip.app')` (même identité que le
   raccourci de l'installeur) ; `build/icon.ico` ajouté aux fichiers de l'appli installée. PNG 1024×1024 pour le bot
   Discord : `docs/captures/sklip-icone-1024.png` (agrandi depuis l'image 256 px de l'icône).
5. **Bot Discord Sklip** (Sky : « un bot Discord c'est possible ? un rôle "sklip" et quand une personne ayant ce rôle
   entre, le bot entre aussi » ; « un seul bot et ne pas payer, chacun son bot mais qu'il n'apparaisse pas en x3 » ;
   « on ajoutera le gérer les rôles pour qu'il le fasse automatiquement »). Chaque streamer a son bot (gratuit, il
   tourne dans Sklip). `app/src/main/discord-bot.js` (discord.js 14.28 + @discordjs/voice 0.19 + @snazzah/davey pour
   le chiffrement DAVE obligatoire depuis mars 2026) :
   - pendant l'enregistrement OBS seulement, le bot entre dans le vocal où il y a le plus de membres avec le rôle
     « Sklip » (celui des humains, pas le rôle automatique du bot), jamais là où un autre bot Sklip est déjà ;
   - il n'enregistre **aucun son** : `receiver.speaking` start/end → `speakers.json` dans le dossier de capture
     (`{ id, name, user, start, end }`, heure du PC, réécrit à chaque phrase) ; seuls les membres « Sklip » ;
   - il crée le rôle « Sklip » s'il manque (permission « Gérer les rôles ») et enregistre `/sklip` : chacun prend ou
     retire le rôle lui-même (réponse visible de lui seul) ;
   - clé du bot chiffrée (safeStorage, `discord-bot.bin`) ; en développement, reprise une fois depuis
     `.secrets/discord-bot.txt` (ignoré par git). Jamais écrite dans le journal.
   - Réglages → « Bot Discord » : guide en 3 étapes, clé à coller, état (connecté, dans quel vocal), lien d'invitation
     fabriqué depuis la clé (l'identifiant de l'appli est au début de la clé) : voir les salons + se connecter +
     gérer les rôles, `scope=bot applications.commands`. « Mes potes » propose les pseudos des membres « Sklip ».
   - Moteur : `voicechat.load_speakers` (vidéo = heure − `started_at` de capture.json + décalage de la piste Discord) et
     `speaker_of` (la personne qui couvre le plus la phrase, au moins 30 %) → `speaker`, `speaker_user` sur la phrase.
   - Éditeur : `applySpeakers` met tout seul l'agent du pote (pseudo Discord → « Mes potes » → pseudo en jeu → agent
     du tableau des joueurs ; sinon même pseudo qu'en jeu), jamais sur une phrase déjà choisie. « Discord · Goomsi »
     affiché à côté de la phrase.
   - Essai sur le serveur de Sky : connecté, 5 membres « Sklip », `/sklip` enregistré. Le bot avait été invité avant
     sans « Gérer les rôles » : il faut repasser par le nouveau lien. Reste : partage par le relais quand le bot d'un
     autre streamer suit déjà le vocal, essai pendant un vrai enregistrement.
6. **Bot Discord : tuto, vérification des serveurs, potes appris tout seuls** (Sky : « que doivent faire mes potes ?
   le lien pour inviter le bot sur Sklip, avec un tuto pour les maj » → « Nouveautés après mise à jour » ; améliorations
   choisies : « Vérif du serveur » et « Pas de Mes potes à remplir ») :
   - `renderer/news.jsx` : fenêtre « Nouveau : le bot Discord Sklip » en 4 pages (à quoi il sert, créer le bot,
     l'inviter, ce que font les potes), montrée une fois à ceux qui utilisaient déjà Sklip (`settings.newsSeen`) ;
     un nouvel utilisateur l'a marquée lue d'office. « 📖 Revoir le tuto du bot » dans Réglages. Liens cliquables
     dans le tuto : portail des développeurs Discord, lien d'invitation du bot (ouvrir / copier), Réglages → Bot Discord.
   - Vérification de chaque serveur (`DiscordBot.guilds()`, `guildProblem`) : permission « Gérer les rôles », rôle
     « Sklip », rôle du bot au-dessus, `/sklip` enregistré, membres avec le rôle → ce qu'il faut cliquer, et un lien
     d'invitation avec le serveur déjà choisi. Mis à jour quand un rôle change. Serveur de Sky : il ne manque que la
     permission (bot invité avec l'ancien lien).
   - `learnPote` : quand Sky choisit qui dit une phrase Discord dont le bot connaît l'auteur, l'ID Discord est retenu
     avec le pseudo Valorant dans « Mes potes » (🔗) ; les autres phrases de ce pote reçoivent son agent tout de suite,
     même s'il change de pseudo sur le serveur. Plusieurs comptes Valorant = plusieurs lignes.
7. **Bot Discord : problèmes prévus avant le premier essai, corrigés** (Sky : « prévois quels bugs on pourrait avoir »
   → « fais tout, 3 il suit le vocal, 6 a ») :
   - le streamer n'est jamais noté (sa voix n'est pas dans la piste Discord) : le bot le reconnaît comme le compte qui
     l'a créé (`application.owner`, ou les membres de l'équipe) — essai : « .skyjoy » ;
   - **le bot suit le vocal du streamer** : il n'entre que dans son salon, s'il y a au moins un membre « Sklip » avec
     lui (avant : le salon avec le plus de membres « Sklip », et un vocal par serveur) ;
   - un pote qui part en pleine phrase : sa parole est close à son départ, et aucune parole ne dépasse 30 s d'un bloc
     (vérifié toutes les 5 s) ; le bot qui quitte le salon clôt toutes les paroles en cours ;
   - coupure : Discord laisse 5 s pour revenir, sinon le bot repart de zéro 5 s plus tard (30 s si le vocal ne
     répond pas) ; « Bot Discord déconnecté du vocal : il réessaie » dans le journal du live ;
   - liste des membres chargée une seule fois par serveur (avant : à chaque rôle modifié) ;
   - moteur : une phrase Discord est aussi coupée quand la personne qui parle change (`discord_lines(words, speakers)`) ;
   - éditeur : « (ne joue pas dans cette partie) » pour un pote connu absent de la partie, sinon « (choisis qui c'est :
     Sklip le retiendra) » ;
   - nom « Sklip » imposé (c'est à ce nom que les bots se reconnaissent) : tuto, guide, et avertissement dans Réglages
     si le bot s'appelle autrement. Le partage par le relais (bot d'un autre nom) reste pour plus tard.
8. **Pseudo du streamer vérifié avec les tableaux des joueurs** — live du 06/12 : « Perte » lu dans le fil des kills au
   lieu de SkyjoyTGG (Sky pouvait apparaître comme son propre coéquipier). `killfeed.check_player` : un pseudo absent
   de tous les tableaux (ressemblance, pas égalité) est remplacé par le joueur présent dans le plus de parties (au
   moins deux, seul à ce nombre), sinon rien ; « PERTE » ajouté aux mots ignorés. Session du 06/12 corrigée à la main
   (copie : `session.avant-pseudo.json`).
9. **Phrases Discord dont le bot connaît l'auteur cochées d'office** (agent trouvé) ; pas si « Mates » est coupé pour
   tout le montage. Transcription limitée aux moments où parlent les potes : pas faite — Whisper saute déjà les
   silences (`vad_filter`), le gain serait faible, et les potes sans le rôle « Sklip » ne seraient plus transcrits.
10. **Vocal partagé par le serveur Sklip** (Sky : « Oui, fais-le ») — deux streamers Sklip dans le même vocal : un seul
    bot entre. Il dépose toutes les 20 s « qui parle quand » sur le tableau du salon (`POST /v1/voice/<room>`, room =
    sha256 de « sklip-voice:serveur:salon »), y compris son propre streamer (pas écrit dans son speakers.json : sa voix
    n'est pas dans sa piste Discord, mais elle est dans celle de l'autre). Le Sklip resté dehors note quand il était
    bloqué et, 40 s après la fin de son enregistrement (pendant l'attente Twitch), relit le tableau pour ces moments
    (`GET`, sans sa propre voix) et l'ajoute à speakers.json (`shared: <pseudo Twitch>`) avant l'analyse. Heures
    recalées sur l'horloge du serveur (PC décalés). Jamais de son ; effacé au bout de 2 jours ; lisible par un Sklip
    connecté à Twitch qui connaît les identifiants du serveur et du salon Discord. Sans Twitch : rien de partagé (dit
    dans Réglages et le journal). Nouvelle table `voice` créée toute seule : il faut juste redéployer le serveur
    (`cd relay` puis `npx wrangler deploy`). Vérifié avec le vrai serveur en local (D1).
11. **Avant publication : bugs anticipés et corrigés** (Sky : « anticipe les bugs possibles… avant de publier ») :
    - deux streamers qui lancent l'enregistrement ensemble : les deux bots entraient puis se chassaient en boucle.
      Maintenant un bot déjà dans le salon y reste ; à deux dedans, le plus petit identifiant Discord reste (même calcul
      des deux côtés) ;
    - erreur en entrant dans le vocal : le bot restait « en cours de connexion » pour toujours sur ce serveur ;
    - vocal qui ne répond jamais : un avertissement dans le journal la 1re fois seulement, essais espacés (30 s → 5 min) ;
    - modules Discord absents (installation abîmée, antivirus) : message « réinstalle Sklip » au lieu de « Connexion… »
      sans fin ;
    - dépôt sur le serveur Sklip : serveur pas à jour (404) → plus d'essai ni de messages à répétition ; coupure
      internet → les notes sont renvoyées une fois au dépôt suivant ;
    - serveur : pseudos Discord coupés sans moitié d'emoji ; la relecture ne lit que les dépôts utiles (après le début
      du moment bloqué), plus rapide sur un long live.
    Restent connus : notes non relues si Sklip est fermé dans les 40 s après la fin de l'enregistrement.

## 07/12/2026 — « un meilleur montage » (Sky)
Sky : « le montage automatique n'est pas forcément au top… je voudrais un meilleur montage en soit ». Réponses à mes
questions : sous-titres = « style pas joli » ; pour TikTok : titre accroche, zooms dynamiques, rythme plus rapide,
bruitages de transition ; style par défaut : Surligné.
1. **Clip ajouté à sa place dans la timeline** (et plus à la fin) : `chronoIndex` — avant le premier clip (hors teaser)
   qui commence plus tard dans le live. Le clip ajouté est sélectionné.
2. **Moins de faux rires / cris** (live du 06/12 : 23 → 4, tous de vrais rires) : `voice.rhythm` refuse un « rythme »
   dont le maximum est au bord de la plage (la pente d'un son continu, pas des « ha » répétés) ; sans texte, rire
   seulement si rythme ≥ 0,8 ; cri = 5 mots au plus, surtout des exclamations. Les anciennes sessions gardent leurs
   faux rires jusqu'à une nouvelle analyse.
3. **Styles de sous-titres** : Surligné (bloc violet derrière le mot dit, par défaut), Un mot à la fois (gros mot qui
   « pop », blanc / jaune), Classique (l'ancien). Choix sous « Sous-titres » ; même rendu dans l'aperçu (3 mots).
4. **Bloc « Montage TikTok »** dans l'éditeur (pas en vidéo YouTube) :
   - **Titre accroche** 2,5 s au début, tiré du meilleur moment (« Ace en 6 secondes », « 3 kills en 4 secondes »,
     « Clutch 1v3 »…), modifiable ; en 9:16 sur la jonction webcam / jeu (pas sur le visage) ;
   - **Bruitages** (à l'export) : « whoosh » quand on saute à un autre passage du live, « boum » sur le dernier kill
     d'un ace, d'un clutch ou d'un multi-kill de 3+. Sons fabriqués par Sklip (`engine/sklip_engine/sfx.py`), aucun
     droit d'auteur ;
   - **Rythme rapide** : dans chaque clip, les passages de plus de 3,5 s sans phrase du streamer, de pote ni de kill
     sont coupés (coupe sèche, 0,6 s gardées de chaque côté), fait d'office sur un nouveau montage ; « Les remettre »
     revient en arrière (et reste coupé au montage suivant). Il faut la piste micro.
5. **Zoom rythmé** (nouvel effet, actif par défaut) : plan un peu resserré une phrase sur deux du streamer ; petit
   zoom au début d'un rire ou d'un cri.
Tests : `app/test/montage-tiktok.test.js`, `engine/tests/test_montage_tiktok.py`, rendu réel dans `test_render.py`.
6. **Avant publication (Sky : « anticipe des bugs, améliorations, optimisation »)** :
   - « Les remettre » (rythme rapide) restaurait une copie du montage d'avant : le teaser disparaissait et les
     retouches faites depuis étaient perdues. Maintenant seuls les morceaux coupés par le rythme rapide (`tightCut`)
     sont recollés à leur clip ; teaser, clips ajoutés, mises en page et coupes à la main restent. Plus de copie du
     montage dans le fichier sauvegardé ;
   - l'export automatique à la fin du live n'avait pas le rythme rapide : ajouté (comme l'éditeur) ;
   - vidéo YouTube : pas de zoom rythmé (un plan qui bouge toutes les deux phrases pendant 10 min fatigue), sauf coché ;
   - deux exports en même temps pouvaient écrire le même fichier de bruitage temporaire : nom unique ;
   - emojis tapés dans le titre accroche : enlevés à l'export (absents de la police → carré vide) ;
   - mesuré : le zoom rythmé ajoute ~1 s de calcul pour 20 s de vidéo (laissé, autre réglage d'image peu utile).
7. **Deuxième relecture avant publication** :
   - « Les remettre » ne suivait pas au montage suivant du même thème (le 2e d'après était de nouveau coupé) : suivi ;
   - habitude apprise : si le streamer remet presque toujours les temps morts (3 montages au moins), le rythme rapide
     n'est plus fait d'office (éditeur et export automatique) ;
   - teaser fait avant le rythme rapide : il garde tous les kills du moment, même éloignés ;
   - titre accroche en 16:9 : il touchait la webcam (en haut à gauche) → resserré au centre, sur 2 lignes si besoin.
8. **Troisième relecture** :
   - éditeur plus fluide sur un long live : les phrases du streamer sont cherchées par moitiés (zoom rythmé, rythme
     rapide) au lieu d'être toutes relues à chaque image — timeline 10 fois plus rapide sur le live du 06/12
     (1 803 phrases) ; phrases triées une fois au chargement par sécurité ;
   - emojis du titre accroche aussi enlevés dans l'aperçu (comme à l'export).
9. **Effets qui se superposent** (Sky : « les effets zoom ou tremblement se superposent, et pour un kill j'ai deux
   effets ») — live du 06/12 : 11 clips sur 23 du montage Kills (Sky avait déjà retiré à la main les deux effets d'un
   même kill). Causes : sur le dernier kill d'un multi-kill / ace, zoom punch + tremblement (qui zoome déjà) ; zoom
   rythmé + zoom d'un kill qui s'additionnaient. Maintenant (`effects-model.settle`) :
   - un seul effet de mouvement à la fois (zoom, zoom rythmé, tremblement, zoom lent) : le suivant prend le relais ;
   - le kill qui tremble n'a pas de zoom en plus (s'il est retiré à la main, le zoom revient) ; pareil pour le kill
     qui gagne un clutch avec le zoom lent ;
   - pas de zoom rythmé pendant l'action ; un effet posé à la main passe avant les effets auto.
   Vérifié : 0 chevauchement sur les 3 montages du 06/12 (160 effets).
   Problèmes du même genre trouvés et réglés : gros textes (« 2 KILLS », « ACE », « CLUTCH 1V3 ») au même endroit
   l'un sur l'autre → le précédent s'arrête quand le suivant arrive ; titre accroche au même endroit que les bulles
   du chat et les répliques des mates → elles attendent la fin du titre (aperçu et export).
10. **Autres problèmes du même genre** (Sky : « tu as des idées de problèmes dans ce genre ? » → « tout ») :
    1. *Même passage deux fois* : ajouter (ou cocher) un moment qui tombe dans un clip, ou dont la fenêtre en recouvre
       une bonne partie, agrandit ce clip au lieu d'en créer un 2e (le kill et le multi-kill qui le contient).
    2. *Clips coupés en pleine phrase* : le moteur calait les bords à l'analyse, mais la durée choisie et les
       habitudes les redéplaçaient (montage Kills du 06/12 : 13 bords en pleine phrase). `fitEdges` à la création
       du montage (éditeur et export auto) et pour un clip ajouté : début reculé au début de la phrase (≤ 2,5 s), fin
       prolongée jusqu'à sa fin (≤ 3 s), sinon un bout de phrase de moins d'1 s au bord est enlevé ; jamais de kill
       perdu. 06/12 : 13 → 2 (les 2 restants : très longues phrases).
    3. *Teaser surchargé* : un seul effet par coupe d'une seconde (le plus fort), pas de « boum ».
    4. *Texte en double* : pas de « 3 KILLS » / « ACE » sous le titre accroche « 3 KILLS EN 11 SECONDES » (décalé
       après le titre, ou enlevé s'il serait fini).
    5. *Deux textes à lire* : pas de sous-titres pendant qu'une réplique de mate est à l'écran (aperçu et export).
    6. *Pote coupé* : l'analyse écoute aussi la piste Discord (en même temps que la voix du streamer, cache
       `discord_speech.json`, `session.discord_speech`) ; le rythme rapide ne coupe jamais pendant qu'un pote parle.
       Anciens lives : il faut relancer l'analyse (la voix déjà écoutée est reprise, seule la piste Discord est lue).
    7. *Whoosh* : centré sur la coupe (la montée à la fin du clip d'avant, le plus fort pile sur la coupe, `from`
       0,18 s) et posé après le fondu du clip (plus étouffé).
    8. *Boum + son du jeu* : son du jeu baissé de moitié 0,45 s sous le boum, limiteur sur le mix du clip.
11. **Encore des améliorations** (Sky : « d'autres améliorations ? » → « tout ») :
    - **Anciens lives mis à jour tout seuls** : erreur trouvée — une réanalyse gardait les anciens faux rires quand il
      y avait une piste micro (voice.json réutilisé). `VOICE_VERSION` 3 : refait pour tout le monde. Et à l'ouverture
      d'un ancien live dans l'éditeur, en arrière-plan (pas pendant une analyse ni un enregistrement), commande moteur
      `refresh-voice` : rires / cris refaits, morts drôles recalculées, piste Discord écoutée, clips proposés refaits ;
      les montages enregistrés ne sont pas touchés. L'éditeur affiche « ✓ Mis à jour : 21 → n rires / cris ».
    - **Bruitages entendus dans l'aperçu** (mêmes fichiers qu'à l'export, commande moteur `sfx`).
    - **Titres accroche au choix** : celui tiré du moment, ta phrase du moment (sous-titres), un classique — un clic.
    - **Export plus rapide** : un seul passage de Whisper pour les clips voisins dans le live (morceaux coupés par le
      rythme rapide, coupes du teaser) au lieu d'un par clip ; plus de mot coupé à la jointure.
    - **Bruitages Léger / Normal / Fort** (×0,6 / ×1 / ×1,5).
    - **« Un mot à la fois »** : même alternance blanc / jaune dans l'aperçu qu'à l'export (rang du mot dans le clip).

### 07/12/2026 — retours sur la v0.1.26
- « Le bruit de transition entre 2 clips est agressif et beaucoup trop fort » → **whoosh retiré** (`sfxForClips`) ;
  seul le « boum » sur le dernier kill d'un ace / multi-kill 3+ / clutch reste.
- « Le son du tremblement est un peu trop fort » → « boum » (impact) moitié moins fort : GAIN 0.8 → 0.4 (sfx.py + SFX_GAIN).
- « Certains zooms n'ont pas de sens quand quelqu'un parle sans action » (le 🎯 Zoom rythmé) → **coupé par défaut**
  (`EFFECTS.punchin.base = false`), toujours cochable dans les effets. Vérifié sur les montages du 06/12 :
  0 mouvement d'image dans un clip sans moment.

### 08/12/2026 — « Montage avec mes clips » (clips Medal ou autres)
Demande de Sky : « j'ai des clips sur Medal, je voudrais en ajouter plusieurs et à partir de ces clips faire un clip ».
Choix de Sky : on glisse les clips dans Sklip (les chemins changent d'un PC à l'autre, le dossier Medal est réglable),
et une case à cocher choisit « meilleur passage de chaque clip » ou « clips entiers ».
- **Où** : glisser des vidéos n'importe où dans Sklip (voile « Lâche tes clips ici »), ou bouton « 🎬 Montage avec mes
  clips… » (Accueil, onglet Montage sans live ouvert, en-tête de l'éditeur). « Choisir des clips… » retient le dossier.
- **Fenêtre** (`renderer/drop-clips.jsx`) : miniatures, ordre par date puis ↑ ↓ à la main, ✕, case « Garder seulement
  le meilleur passage de chaque clip » (cochée par défaut), « Faire le montage (N clips) ».
- **Moteur** (`engine/sklip_engine/compil.py`) : `assemble` met les clips bout à bout dans une vidéo de travail
  (1920×1080, 60 i/s, son 48 kHz stéréo, silence si un clip n'a pas de son, fichiers illisibles laissés de côté) dans
  `<bibliothèque>/Clips déposés/`. Les originaux ne bougent jamais. Puis analyse normale avec `compil={parts, best}` →
  un seul thème **« Mes clips »** (`compil`), un morceau par clip (`pick_clips`).
- Kills : un « écran de choix d'agent » dans un clip effaçait les kills à moins de 15 s… y compris ceux de la fin du clip
  d'avant → `scan.cuts` : la règle reste à l'intérieur de chaque clip (2 kills sur 3 retrouvés dans le test).
- **Éditeur** : `p.parts` ; un morceau ne déborde jamais sur le clip voisin (tirer les bords, ±1 s, ajuster aux phrases,
  ajouter un moment) ; ligne « 📼 nom du clip — Clip entier » ; durée « auto » ; pas d'autres thèmes proposés.
  Pas de webcam des réglages sur des clips sans webcam (sinon elle découpait un coin du jeu) → jeu en plein 9:16.
- Bug trouvé en route : `retarget` plantait sur une session qui n'a que « Mes clips » (max d'une liste vide).
- Testé de bout en bout sur 3 faux clips Medal tirés du live du 06/12 (dont un en 720p 30 i/s et un sans son) :
  assemblage 31 s, analyse 23 s, 2 multi-kills (4 et 3 kills) trouvés, export 9:16 de 73 s en 53 s.
- Limites : le son d'un clip Medal est déjà mélangé (pas de réglage micro / Discord / musique séparé).
- Passe « opti, améliore, corrige » avant publication (v0.1.28) : clips au même format (Medal, mêmes réglages, 1080p)
  **collés sans réencoder** (0,9 s au lieu de ~20 s pour 2 clips, `same_format` + concat en copie, vérifié par la durée,
  sinon réencodage) ; miniatures en cache par empreinte du fichier ; éditeur ouvert tout seul seulement si tu n'es pas
  déjà en train de monter ; annulation : vidéo de travail et assemblage commencé supprimés.

### 08/12/2026 — Améliorations proposées après la v0.1.28 (Sky : « tout »)
1. **Pas de faux ace à cheval sur deux clips** : deux clips de parties différentes au même score (ex. 9-8) étaient vus
   comme le même round → 2 + 3 kills = « ace ». `group_kills` regroupe maintenant par (clip, partie, round).
2. **Pas de faux double kill sur les clips compressés** : le flash d'intro du bandeau (emblème) remontait lentement et
   comptait comme un 2e kill. En lecture fine, un 2e kill doit remonter en moins de 0,2 s (`_retriggers(rise)`).
   Vérifié sur le vrai live du 06/12 : 113 kills avant / 113 après, le vrai double kill de 82:44 compte toujours 2.
3. **Ajouter des clips à un montage déjà fait** : dans l'éditeur d'un montage « Mes clips », la fenêtre propose
   « Ajouter à « titre » » (ou « Nouveau montage »). Nouvelle vidéo de travail = l'ancienne + les nouveaux clips
   (collée sans réencoder quand c'est possible), analyse refaite, et les nouveaux morceaux arrivent **à la fin** du
   montage : les retouches restent (`editor-model.appendParts`). Testé : retouche gardée, 4e clip ajouté, assemblage 1,1 s.
4. **Durée de chaque clip** dans la fenêtre (+ total, et « illisible : sera laissé de côté » pour un fichier cassé).
5. **Une seule barre de progression** pour « assembler + analyser » (assemblage = 0–10 %, analyse = 10–100 %).
6. **Réglages → Stockage** : place prise par les vidéos de travail des clips déposés, avec « Libérer » pour celles dont
   le montage est déjà exporté ou qui ne servent plus (jamais celle en cours d'analyse, jamais tes clips d'origine).

### 08/12/2026 — Clips qui se chevauchent, musique dans les clips (Sky : « 2 et 3, puis publie »)
- **Passages en double** (`compil.remove_overlaps`) : Medal enregistre « les N dernières secondes », donc deux clips
  pris de suite contiennent souvent le même passage. Sklip compare le volume du son toutes les 10 ms : début d'un clip
  retrouvé dans un clip d'avant → début coupé ; clip tout entier dans un autre → laissé de côté (on garde le plus long).
  Vérifié sur le live du 06/12 : 0 faux doublon sur 400 paires de passages différents, 100/100 chevauchements retrouvés
  au centième près ; raccord parfait dans la vidéo de travail (4129 → 4130 → 4200 s du live). L'éditeur affiche
  « ✂️ N clips en double… » (détail au survol). Ajout de clips : la vidéo du montage existant n'est jamais coupée.
- **Musique** : détecteur automatique essayé (notes tenues, tempo régulier, partie tonale du spectre) puis **abandonné** :
  une lofi sous le son du jeu ne se distingue pas des sons de Valorant (seule la musique du menu ressort). Un vrai
  détecteur demanderait un petit modèle d'IA de reconnaissance de sons (à télécharger, à valider avec Sky). À la place :
  un avertissement clair dans la fenêtre des clips (son déjà mélangé → mettre la musique en pause ou régler Medal).

### 09/12/2026 — Analyse d'un pote bloquée à 5 % (« environ 44 h ») avec ses clips Medal
- Cause trouvée et reproduite : un clip abîmé fait écrire à FFmpeg des milliers de lignes d'erreur pendant
  l'assemblage ; Sklip ne les lisait qu'à la fin → tuyau plein, FFmpeg attendait pour toujours (bloqué au milieu de
  l'assemblage = 5 % de la barre). Corrigé (`compil.run_with_progress`) : erreurs lues au fil de l'eau, et FFmpeg
  arrêté s'il n'avance plus pendant 5 min. Le clip abîmé de test s'assemble maintenant en 17 s.
- Temps restant : assemblage (0–10 % de la barre) et analyse (10–100 %) estimés chacun à part
  (« assemblage des clips : environ 6 min »), au lieu d'extrapoler l'assemblage à toute la barre.

### 09/12/2026 — Autres blocages possibles (Sky : « d'autres bugs comme ça à prévoir ? » → « tout »)
- **Beaucoup de clips d'un coup** : au-delà de ~85 clips, la commande FFmpeg dépassait la longueur permise par
  Windows (« Nom de fichier ou extension trop long »), et chaque clip ouvert en même temps coûtait ~20 Mo
  (40 clips = 1,5 Go). Réencodage par paquets de 20 (`compil._encode`), morceaux collés sans réencoder. Testé : 95 clips.
- **Alarme « analyse bloquée » (seuil 20 min : la vraie analyse du 06/12 reste au plus 51 s sans avancement)** (`app/src/main/stall-watch.js`) : plus aucun avancement pendant 20 min (hors pause
  pendant un enregistrement) → l'accueil le dit, avec « Arrêter et relancer » (reprend là où elle en était),
  « Annuler » et « Envoyer le rapport ». Noté dans le journal.
- **Moteur léger** (miniatures, cadrage, sous-titres…) : s'il ne répond plus pendant 10 min, il est arrêté avec son
  FFmpeg et relancé à la demande suivante (avant : tout attendait jusqu'au redémarrage de Sklip).
- **Exports** : même garde-fou que l'assemblage (`sklip_engine/ffrun.run_guarded` : erreurs lues au fil de l'eau,
  FFmpeg arrêté après 5 min sans avancer).
- Les messages d'erreur du moteur gardés en mémoire par l'appli sont limités aux derniers 20 000 caractères.
- Vérifié sans risque : lecture des kills, du score, du chat (erreurs FFmpeg jetées, pas de tuyau qui se remplit).
- Publication : le tag v0.1.30 n'a jamais donné d'installeur (un test du moteur léger échouait sous Node 22, la version
  de GitHub ; Node 24 sur le PC de Sky). Test corrigé, même contenu publié en **v0.1.31**.

### 12/12/2026 — « Montage avancé », 1re étape, publiée en **v0.1.32** (Sky : « une option de montage poussé, comme sur CapCut » → « ton conseil »)
Bouton « 🎬 Montage avancé » à côté des outils de la timeline. Coupé par défaut : l'éditeur simple ne change pas ; le
choix est gardé. Notre propre présentation, pas une copie de celle de CapCut.
- **Vitesse** de chaque clip, ×0,25 à ×4. Le clip est fabriqué en temps du live puis accéléré / ralenti d'un bloc
  (`engine/sklip_engine/advanced.py`) : voix (même hauteur), sous-titres, bulles, effets et bruitages suivent.
- **Transitions** : fondu enchaîné, fondu au noir, flash, zoom, glissé, flou ; rapide / normale / lente ; « Mettre
  partout » (sauf teaser et morceaux recollés). Elles ne changent pas la durée du montage. Le fondu enchaîné efface la
  suite du clip d'avant sur le début du suivant (image figée s'il n'y a pas de suite, jamais le clip déposé d'à côté).
- **Textes libres** : 6 polices, taille, couleur, contour / fond / ombre, 5 arrivées, début et fin ; on les glisse dans
  l'aperçu. Attachés au clip : ils le suivent quand on le déplace ou qu'on le coupe. Dessinés en image par l'éditeur :
  l'aperçu et la vidéo exportée sont identiques.
- Code : `advanced-model.js` (calculs, partagés avec l'aperçu), `advanced-panel.jsx`, `free-text.js`.
- Vérifié dans Electron avec le vrai live du 06/12 (lecture ×2 calée, texte déplacé à la souris, fondu), puis export
  9:16 et 16:9 : 20,0 s pour 20 s prévues, images regardées une à une.
- **Limite** : un ralenti répète les images (60 images/s) ; dans l'aperçu, le « Glissé » montre un instant de noir entre
  les deux clips, pas la vidéo exportée.
- Étapes suivantes annoncées à Sky : images / GIF / vidéos par-dessus, vraie timeline à plusieurs pistes, zooms et
  mouvements à la main, filtres de couleur.

### 13/12/2026 — CapCut regardé, « Montage avancé » 2e étape : zooms et cadrages à la main (images clés) — **v0.1.33**
Sky : « est-ce que tu peux voir l'interface CapCut avec toutes les options et les mettre sur Sklip ? pose-moi des
questions ». Réponses : ouvrir CapCut (oui), tout dans « Montage avancé », priorités = zooms / images clés, ralenti
fluide + courbes de vitesse, plusieurs pistes + incrustations, filtres et couleurs ; publier d'abord la v0.1.32 (fait).
- CapCut 7.3 ouvert sur le PC de Sky (projet existant ouvert, rien modifié) : liste complète des options et ce que
  Sklip a déjà dans `docs/CAPCUT-COMPARAISON.md`. On reprend des fonctions, pas l'apparence ni les contenus de CapCut.
  À noter : les légendes auto sont devenues payantes dans CapCut (gratuites dans Sklip).
- **Zoom et cadrage** (panneau du montage avancé) : mini-carte où on glisse le cadre, curseur de zoom 100–300 %.
  Chaque changement pose une image clé à la barre rouge ; entre deux, l'image bouge (en douceur, régulier ou
  instantané). « ⚡ Zoom éclair » : zoome, tient ~1,5 s et revient. Losanges ◆ jaunes sur les clips de la timeline.
- Ne touche que l'image du jeu (la webcam reste en place en 9:16), avant les effets ; textes, bulles et sous-titres ne
  bougent pas. Suit la vitesse du clip, la coupe d'un clip et le fondu enchaîné (la suite garde le cadrage de la fin).
- Code : `clip.keys` (advanced-model.js : viewAt, setKey, quickZoom…) et `advanced.keyframe_filter` côté moteur, mêmes
  formules. Tests : 7 moteur, 5 appli ; essai Electron avec le vrai live (curseur, mini-carte, zoom éclair en lecture),
  export 9:16 réel regardé image par image.
- Reste (choisi par Sky) : ralenti fluide + courbes de vitesse, plusieurs pistes + incrustations, filtres et couleurs.

### 13/12/2026 — Effets automatiques plus sobres
Sky : « pour les effets je ne veux pas que tu en abuses pendant les montages, je veux que ça ressemble quand même à
des montages faits à la main ».
- Un seul coup par moment fort, sur le kill qui compte : zoom léger pour un kill seul, zoom moyen sur le dernier kill
  d'un multi-kill ou d'un clutch, tremblement moyen (au lieu de fort) sur le dernier kill d'un ace. Plus de zoom sur
  chaque kill, plus de tremblement sur les multi-kills, plus de zoom sur les rires (cri : léger tremblement).
- Flash blanc devenu « à cocher ». Au plus un coup toutes les 4 s dans un clip (le plus fort gagne).
- Sur les vrais montages de Sky : best-of du 06/12 24 → 8 effets (322 s), « kills » 7 → 2, compil du 13/12 6 → 1.
- Les effets mis à la main et les cases cochées ne changent pas.
- Sky : « enlève aussi les sons des tremblements » → le « boum » sur le dernier kill d'un ace / multi-kill / clutch
  n'est plus mis tout seul (case « Bruitage boum » décochée par défaut, y compris dans les montages déjà faits).
- Sky : « et ne zoome pas quand je me fais tuer » → plus de zoom / tremblement / flash automatique si le streamer meurt
  dans les 2,5 s qui suivent (ou vient de mourir) : morts de l'analyse (`session.deaths`) passées à l'éditeur et à
  l'export automatique (`project.deaths`). Cas réel : multi-kill du 06/12 à 47:55, mort 1,3 s après → plus de zoom.
  Les effets mis à la main restent.
