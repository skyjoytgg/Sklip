"""Analyse complète d'un stream : vidéo → moments → clips par thème → dossier du stream prêt pour l'éditeur.

Le fichier vidéo (enregistrement OBS ou VOD) est seulement lu : jamais déplacé ni supprimé.
Tout ce que Sklip produit va dans le dossier du stream (Sklip/Streams/AAAA-MM-JJ_titre/) :
  session.json  — ce que l'éditeur ouvre (moments, clips par thème, vidéo, pistes)
  stats.json / stats.html — le récap
  .sklip/       — mesures gardées en cache (réanalyse instantanée)
"""
from __future__ import annotations

import json
import os
from datetime import date

from .kill_detect import Scan, _probe, alive_checker, find_deaths, find_kills, refine_kills, scan_video, weak_kill_candidates
from .moments import BASE_SCORES, THEMES, Moment
from .ranking import funny_deaths, rank_moments
from .rounds import Hud, find_clutches, group_kills, read_hud, rounds_from_scores
from .selection import select_clips
from .progress import Stages
from .stream_folder import create_stream_folder, write_stats_html

SESSION_VERSION = 1


def _stats(moments: list[Moment], deaths: list[float], rounds, duration: float, extra: dict) -> dict:
    count = lambda t: sum(m.type == t for m in moments)
    kills = count("kill") + sum(int(m.meta.get("count", 1)) for m in moments if m.type in ("multikill", "ace"))
    games: dict[int, list] = {}
    for r in rounds:
        games.setdefault(r.game, []).append(r)
    in_game = sum(max(r.end for r in rs) - min(r.start for r in rs) for rs in games.values())
    return {"kills": kills, "multikills": count("multikill"), "aces": count("ace"), "clutchs": count("clutch"),
            "moments_mates": count("clutch_mate") + count("ace_mate"),
            "morts": len(deaths), "pics_chat": count("chat_spike"), "clips_viewers": count("viewer_clip"),
            "marqueurs": count("marker"), "parties": len(games), "rounds": len(rounds),
            "duree_stream": round(duration), "duree_valorant": round(in_game),
            "peak_viewers": extra.get("peak_viewers"), "raids": extra.get("raids", [])}


def target_for(target, theme: str, default: float = 60.0) -> float:
    """Durée visée pour un thème : un nombre (la même pour tous) ou {thème: secondes} (réglage par thème)."""
    if isinstance(target, dict):
        return float(target.get(theme) or default)
    return float(target if target is not None else default)


def _endgames(video: str, cache: str, duration: float, partial_scans) -> list[dict]:
    """Fins de partie : VICTOIRE / DÉFAITE et points de rang (« +16 RR »). Gardé en cache."""
    end_file = os.path.join(cache, "endgame.json")
    if os.path.exists(end_file):
        with open(end_file, encoding="utf-8") as f:
            return json.load(f)
    from .endgame import merge_endgames, scan_endgames
    try:
        # Analyse pendant le live : les morceaux déjà lus ont leurs fins de partie ; on ne lit que la suite
        # (en reprenant 3 min avant, l'écran du rang peut tomber juste après un morceau).
        parts = []
        for sp in partial_scans or []:
            try:
                with open(sp + ".endgame.json", encoding="utf-8") as f:
                    parts.append(json.load(f))
            except OSError:
                pass
        done_until = max([x["end"] for x in parts], default=0.0)
        first = [e for x in parts for e in x["found"]]
        rest = scan_endgames(video, start=max(0.0, done_until - 200.0)) if done_until < duration - 1 else []
        endgames = merge_endgames(first + rest)
    except Exception:
        endgames = []
    with open(end_file, "w", encoding="utf-8") as f:
        json.dump(endgames, f, ensure_ascii=False)
    return endgames


def _kill_events(video: str, scan, cache: str):
    """Kills du streamer, prêts : (événements, kills au couteau, pseudo du streamer ou None)."""
    events = refine_kills(video, find_kills(scan), gpu=True)   # kills très rapprochés : relecture fine de l'emblème
    from .killfeed import confirm_kills, drop_menu_kills, knife_kills, player_name
    try:                                                 # emblèmes pâles confirmés par le fil des kills
        events = sorted(events + confirm_kills(video, weak_kill_candidates(scan, events)), key=lambda e: e.t)
    except Exception:
        pass
    events = drop_menu_kills(video, events)            # menu d'achat ouvert / fermé : pas un kill
    knives = knife_kills(video, events)
    path = os.path.join(cache, "player.json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            player = json.load(f).get("name")
    else:
        try:
            player = player_name(video, [e.t for e in events if not e.spectating])
        except Exception:
            player = None
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"name": player}, f, ensure_ascii=False)
    return events, knives, player


VOICE_VERSION = 3               # voice.json : refait si plus ancien (voir analyze_stream, étape 3 bis)
                                # 3 (07/12) : moins de faux rires / cris (voice.rhythm, voice.classify)


def _ceremonies(video: str, cache: str, rounds) -> list[dict] | None:
    """Bannières de fin de round (ceremony.py), gardées en cache. None si la lecture de texte manque."""
    path = os.path.join(cache, "ceremonies-v2.json")    # v2 : avec le pseudo sous la bannière
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    from .ceremony import scan_ceremonies
    found = scan_ceremonies(video, rounds)
    if found is not None:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(found, f, ensure_ascii=False)
    return found


def _roster(video: str, cache: str, rounds, kill_times, agents_dir) -> list[dict] | None:
    """Équipe de chaque partie (roster.py), gardée en cache. None sans portraits des agents."""
    path = os.path.join(cache, "roster.json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    from .roster import scan_roster
    found = scan_roster(video, rounds, kill_times, agents_dir)
    if found is not None:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(found, f, ensure_ascii=False)
    return found


def _rescue_endgames(video: str, cache: str, hud, rounds, endgames: list[dict]) -> list[dict]:
    """Bannières VICTOIRE / DÉFAITE trop courtes pour la passe rapide : relues à chaque fin de partie. Gardé en cache."""
    rescue_file = os.path.join(cache, "endgame-rescue.json")
    try:
        if os.path.exists(rescue_file):
            with open(rescue_file, encoding="utf-8") as f:
                extra = json.load(f)
        else:
            from .endgame import last_scores, rescue_in_video
            extra = rescue_in_video(video, last_scores(hud.t, hud.scores, rounds), endgames)
            with open(rescue_file, "w", encoding="utf-8") as f:
                json.dump(extra, f, ensure_ascii=False)
    except Exception:
        return endgames
    from .endgame import merge_endgames
    return merge_endgames(endgames + extra)


def analyze_stream(video: str, root: str, title: str, themes: list[str] | None = None, target: float | dict = 30.0,
                   extra_moments: list[dict] | None = None, extra_stats: dict | None = None,
                   folder: str | None = None, day: str | None = None, scan: Scan | None = None,
                   hud: Hud | None = None, capture: dict | None = None, partial_scans: list[str] | None = None,
                   record_started_at: float | None = None, segments: list[dict] | None = None, progress=None,
                   chat: list[dict] | None = None, agents_dir: str | None = None,
                   known_tracks: dict | None = None, on_folder=None, compil: dict | None = None) -> dict:
    """Analyse `video` et prépare le dossier du stream. Renvoie la session (aussi écrite dans session.json).
    `on_folder(chemin)` : appelé dès que le dossier est choisi (l'appli le note pour reprendre après une interruption).
    `compil` : {parts, best} pour une vidéo faite de clips déposés (compil.py) → un seul thème « Mes clips »."""
    themes = [t for t in (themes or ["kills"]) if t in THEMES] or ["kills"]
    if compil:
        themes = ["compil"]
    if folder is None:
        folder = create_stream_folder(root, title, date.fromisoformat(day) if day else None)["path"]
    if on_folder:
        on_folder(folder)
    cache = os.path.join(folder, ".sklip")
    os.makedirs(cache, exist_ok=True)
    _, _, duration = _probe(video)
    stages = Stages(progress or (lambda f, m: None), _plan(duration, cache, partial_scans, capture, known_tracks,
                                                           chat, agents_dir, _guess_clip_seconds(duration, themes, target)))
    try:
        return _analyze(video, root, title, themes, target, extra_moments, extra_stats, folder, scan, hud, capture,
                        partial_scans, record_started_at, segments, chat, agents_dir, known_tracks, cache, duration,
                        stages, compil)
    finally:
        stages.close()


# Durées des étapes, mesurées sur le PC de Sky le 29/11 (VOD de 3 h 20 : 35 min d'analyse sans cache).
# En secondes par heure de vidéo, ou par seconde de clips proposés pour ce qui est lu clip par clip.
# Après les optimisations du 29/11 (même VOD : 21 min) : webcam et voix lues pendant l'image (plus d'attente),
# relecture des kills / bannières / agents ~5 min 20 après l'image, vocal du jeu ~4× plus rapide.
PER_HOUR = {"image": 175, "moments": 52, "voice": 270}      # 3e mesure (kills sur la carte graphique, agents en parallèle) : 16 min
PER_CLIP_SECOND = {"gamechat": 0.06, "chatread": 0.2, "vocal": 0.12, "discord": 0.3}
LONG_EXTRA_CLIP_SECONDS = 1150       # best-of + vidéos YouTube ajoutés aux longs lives (~20 min de clips pour 3 h 20)


def _guess_clip_seconds(duration, themes, target):
    """Durée des clips qui seront proposés, avant de les choisir : pour la part de la fin de la barre."""
    from .moments import BESTOF_MIN_DURATION
    guess = sum(target_for(target, th) for th in themes)
    if duration >= BESTOF_MIN_DURATION:
        guess += LONG_EXTRA_CLIP_SECONDS * min(1.0, duration / 12000)
    return min(guess, duration)


def _plan(duration, cache, partial_scans, capture, known_tracks, chat, agents_dir, clip_seconds):
    """Part de chaque étape dans la barre d'avancement (voir progress.py)."""
    h = duration / 3600
    has = lambda name: os.path.exists(os.path.join(cache, name))
    image = 0.0 if has("scan.npz") else PER_HOUR["image"] * h
    if image and partial_scans:
        # Analyse pendant le live (ou pendant les pauses) : il ne reste que ce qui n'a pas été lu.
        done = 0.0
        for sp in partial_scans:
            try:
                with open(sp + ".endgame.json", encoding="utf-8") as f:
                    done = max(done, float(json.load(f).get("end", 0.0)))
            except (OSError, ValueError, AttributeError):
                pass
        image *= max(0.05, 1 - done / duration) if duration else 1.0
    clips = clip_seconds
    live_tracks = bool(capture and capture.get("info")) or bool(known_tracks)
    # Voix (rires, cris) : lue en même temps que l'image, donc attendue seulement pour ce qui dépasse l'image.
    # Réanalyse d'un live plus ancien (voice.json v1, Sky 29/11 : « reste longtemps sur 1 % ») : toute la piste
    # est réécoutée (~4,5 min par heure) alors que l'image, déjà faite, ne prend plus rien.
    voice = 0.0 if _voice_cached(cache, known_tracks) else (10.0 if image else PER_HOUR["voice"] * h)
    return [("image", image), ("hud", 3), ("cam", 2),
            ("sync", 0),                              # calage des pistes : pendant l'image aussi
            ("voice", voice), ("laughs", 0),
            ("moments", 5 if has("ceremonies-v2.json") and has("roster.json") else PER_HOUR["moments"] * h + 5), ("gamechat", PER_CLIP_SECOND["gamechat"] * clips),
            ("chatread", PER_CLIP_SECOND["chatread"] * clips if chat else 0),
            ("vocal", PER_CLIP_SECOND["vocal"] * clips if agents_dir else 0),
            ("discord", PER_CLIP_SECOND["discord"] * clips if live_tracks else 0), ("focus", 3)]


def _analyze(video, root, title, themes, target, extra_moments, extra_stats, folder, scan, hud, capture,
             partial_scans, record_started_at, segments, chat, agents_dir, known_tracks, cache, duration, stages,
             compil=None):
    step = stages.start
    # Points de sauvegarde : étape en cours, essais, étapes sautées ; transcriptions gardées passage par passage.
    from . import __version__
    from .checkpoint import Checkpoint, TranscriptCache
    ck = Checkpoint(cache, os.environ.get("SKLIP_VERSION") or __version__)   # version de l'appli
    heard = TranscriptCache(cache)

    # Lus pendant que l'image est analysée (la carte graphique la décode, le processeur a de la place) :
    # le bandeau du haut (score, joueurs en vie) et les fins de partie (VICTOIRE / DÉFAITE / RR).
    from concurrent.futures import ThreadPoolExecutor
    pool = ThreadPoolExecutor(max_workers=6)
    hud_file = os.path.join(cache, "hud.npz")
    if hud is None and os.path.exists(hud_file):
        hud = Hud.load(hud_file)
    hud_job = pool.submit(read_hud, video) if hud is None else None
    endgame_job = pool.submit(_endgames, video, cache, duration, partial_scans)
    # Webcam (a besoin du score : attend le bandeau) et voix du streamer : sur le processeur, pendant que la carte
    # graphique lit l'image.
    hud_ready = (lambda: hud) if hud is not None else hud_job.result
    # Une étape qui a déjà bloqué n'est même pas lancée (elle serait sautée plus bas).
    cam_job = None if ck.should_skip("cam") else pool.submit(_find_cam, video, cache, duration, hud_ready)
    listen_job = None if ck.should_skip("voice") else pool.submit(_listen, video, cache, capture, known_tracks)

    # 1. L'image : emblème de kill + mode spectateur (le plus long, gardé en cache).
    scan_file = os.path.join(cache, "scan.npz")
    if scan is None and os.path.exists(scan_file):
        scan = Scan.load(scan_file)
    ck.mark("image")
    if scan is None and partial_scans:
        # Analyse pendant le live : la plus grande partie est déjà mesurée, on ne lit que la fin.
        done = Scan.concat([Scan.load(p) for p in partial_scans if os.path.exists(p)])
        step("image", "Analyse de l'image", timed=False)
        rest = scan_video(video, start=done.end, duration=max(0.0, duration - done.end), gpu=True,
                          progress=stages.sub, parts_dir=os.path.join(cache, "scan-parts")) if duration - done.end > 1 else None
        scan = Scan.concat([done] + ([rest] if rest is not None else []))
        scan.save(scan_file)
        import shutil
        shutil.rmtree(os.path.join(cache, "scan-parts"), ignore_errors=True)
    if scan is None:
        step("image", "Analyse de l'image", timed=False)
        # Carte graphique si possible ; morceaux gardés au fur et à mesure (reprise après une interruption).
        scan = scan_video(video, gpu=True, progress=stages.sub, parts_dir=os.path.join(cache, "scan-parts"))
        scan.save(scan_file)
        import shutil
        shutil.rmtree(os.path.join(cache, "scan-parts"), ignore_errors=True)   # scan.npz complet : plus utiles
    if compil:                                  # clips déposés : où commence chaque clip (voir find_kills)
        scan.cuts = [float(p["start"]) for p in compil["parts"][1:]]
    # Les kills (relecture fine, menu d'achat, couteau) et le pseudo du streamer : en parallèle de la suite.
    kills_job = pool.submit(_kill_events, video, scan, cache)
    ck.end("image")

    # 2. Le bandeau du haut : score (rounds, parties) et joueurs en vie (clutchs), lu en même temps que l'image.
    step("hud", "Lecture du score et des joueurs en vie")
    ck.mark("hud")
    if hud_job is not None:
        hud = hud_job.result()
        hud.save(hud_file)
    ck.end("hud")
    # Bannières de fin de round (« CLUTCH »…) : lues elles aussi en parallèle (~2 min pour 130 rounds).
    ceremony_job = None if ck.should_skip("ceremony") else pool.submit(
        _ceremonies, video, cache, rounds_from_scores(hud.t, hud.scores))
    # Qui joue quel agent dans chaque partie (portrait + pseudo dans le fil des kills) : pour l'éditeur.
    roster_job = None if ck.should_skip("roster") else pool.submit(
        _roster, video, cache, rounds_from_scores(hud.t, hud.scores), [e.t for e in find_kills(scan)], agents_dir)

    # 2 bis / 3. Webcam, pistes audio calées et voix du streamer : lancées dès le début, en même temps que
    # l'image (optimisation du 29/11 : avant, ~10 min d'attente après l'image sur un live de 3 h 20).
    step("cam", "Recherche de la webcam")
    cam = ck.run("cam", cam_job.result if cam_job else (lambda: None), None)
    step("voice", "Écoute de ta voix, des rires et des cris")
    # Sans cette étape : pas de rires / cris, et le son du stream à l'export (pas les pistes séparées).
    tracks, vocal, speech = ck.run("voice", listen_job.result if listen_job else (lambda: ({}, [], [])), ({}, [], []))

    # 3 ter. Fins de partie : lancées en même temps que le score / la webcam / la voix (voir plus haut), attendues ici.
    step("moments", "Recherche des victoires, défaites et RR")
    rounds = rounds_from_scores(hud.t, hud.scores)
    endgames = ck.run("endgame", lambda: _rescue_endgames(video, cache, hud, rounds, endgame_job.result()), [])
    stages.sub(0.3, "Choix des meilleurs moments")
    ck.mark("kills")
    events, knives, player = kills_job.result()
    ck.end("kills")
    pool.shutdown(wait=False)
    kill_times = [round(e.t, 2) for e in events if not e.spectating]
    deaths = [round(d, 2) for d in find_deaths(scan)]
    is_alive = alive_checker(scan)
    ceremonies = ck.run("ceremony", ceremony_job.result if ceremony_job else (lambda: None), None)
    roster = ck.run("roster", roster_job.result if roster_job else (lambda: None), None)
    from .killfeed import check_player
    player = check_player(player, roster)      # pseudo mal lu dans le fil des kills : corrigé par les tableaux
    from .ceremony import apply_ceremonies, ceremony_moments
    clutches = apply_ceremonies(find_clutches(hud, rounds, kill_times, is_alive), ceremonies, rounds, hud, is_alive,
                                player)
    moments = ceremony_moments(group_kills(kill_times, rounds, knives, getattr(scan, "cuts", None)) + clutches,
                               ceremonies, rounds, hud, is_alive,
                               player)
    for m in extra_moments or []:     # Twitch (raids, chat, clips, peak) et marqueurs, déjà en temps de la vidéo
        if m.get("type") in BASE_SCORES and 0 <= float(m["t"]) <= duration:
            moments.append(Moment(m["type"], float(m["t"]), m.get("score"), m.get("meta", {})))
    from .voice import to_moments
    for m in to_moments(vocal):
        if 0 <= m["t"] <= duration:
            moments.append(Moment(m["type"], m["t"], None, m["meta"]))
    for e in endgames:
        if 0 <= float(e["t"]) <= duration:
            moments.append(Moment(e["type"], float(e["t"]), None, e.get("meta", {})))
    moments += funny_deaths(deaths, moments)
    moments = sorted(rank_moments(moments), key=lambda m: m.t)
    from .segments import drop_paused
    moments = drop_paused(moments, segments)       # pas de clip pendant « Je reviens », écran de fin…

    from .segments import assign_layouts, hud_segments, in_scene, segment_at
    hud_segs = hud_segments(hud.t, hud.score_left, duration)

    # Long live avec beaucoup de moments : un « Best-of du live » de 60 s en plus des thèmes choisis.
    from .moments import BESTOF_MIN_DURATION, BESTOF_MIN_MOMENTS
    if not compil and "bestof" not in themes and duration >= BESTOF_MIN_DURATION and len(moments) >= BESTOF_MIN_MOMENTS:
        themes = themes + ["bestof"]
    if not compil and "youtube" not in themes and duration >= BESTOF_MIN_DURATION and len(moments) >= BESTOF_MIN_MOMENTS:
        themes = themes + ["youtube"]          # vidéo YouTube 8–15 min (Sky 28/11 : exportée toute seule elle aussi)
    if "youtube_partie" not in themes and "youtube" in themes and rounds:
        themes = themes + ["youtube_partie"]   # … et « une partie » racontée round par round (Sky 28/11)
    from .moments import MATE_TYPES, REACTIONS_MIN
    if not compil and "reactions" not in themes and sum(m.type in MATE_TYPES for m in moments) >= REACTIONS_MIN:
        themes = themes + ["reactions"]        # les clutchs / aces des mates et la réaction du streamer

    def theme_moments(th):
        # Thème lié à un type de scène (« Discussion ») : seulement les moments de ces passages.
        kind = THEMES[th].get("scene")
        return in_scene(moments, kind, segments, hud_segs) if kind else moments

    targets = {th: target_for(target, th) for th in themes}      # durée par thème (Kills 1 min, Best-of 5 min…)
    def pick(th):
        if th == "compil":                         # clips déposés : un morceau par clip, dans l'ordre
            from .compil import pick_clips
            return pick_clips(moments, compil["parts"], compil.get("best", True))
        if THEMES[th].get("long"):                 # vidéo YouTube 8–15 min
            from .youtube import pick_theme
            return pick_theme(th, moments, rounds, deaths, segments, hud_segs, duration, speech)
        return select_clips(theme_moments(th), th, targets[th], stream_duration=duration, speech=speech)

    clips = {th: [c.to_dict() for c in pick(th)] for th in themes}
    # On connaît maintenant les clips : la fin de la barre (lus clip par clip) est recalée sur leur durée.
    seen = {(round(c["start"]), round(c["end"])): c["end"] - c["start"] for th in clips for c in clips[th]}
    stages.replan(dict(_plan(duration, cache, partial_scans, capture, known_tracks, chat, agents_dir,
                             clip_seconds=sum(seen.values()))[7:]))
    # Chat écrit du jeu (alliés / ennemis) : lu maintenant pour tous les clips proposés, l'éditeur n'attend plus.
    chat_file = os.path.join(cache, "gamechat.json")

    def read_game_chat():
        from .gamechat import chat_for_clips
        cached = None
        if os.path.exists(chat_file):
            with open(chat_file, encoding="utf-8") as f:
                cached = json.load(f)
        in_game = [c for th in clips for c in clips[th]]       # hors jeu : rien à lire, vite passé
        step("gamechat", "Lecture du chat du jeu")
        out = chat_for_clips(video, in_game, cached, progress=stages.sub)
        with open(chat_file, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False)
        return out
    # Sans lecture de texte (autre Windows) ou si elle plante : l'éditeur fera sans.
    game_chat = ck.run("gamechat", read_game_chat, {"spans": [], "messages": []})
    # Passages (Valorant, Just Chatting…) : chaque clip prend la mise en page et la webcam de son passage.
    for th in clips:
        assign_layouts(clips[th], segments, hud_segs, cam)
    # Messages du chat que le streamer lit à voix haute : une bulle façon Twitch pendant qu'il les lit.
    chat = [m for m in (chat or []) if 0 <= float(m.get("t", -1)) <= duration]
    if chat:
        from .chatread import attach_chat
        from .overlays import transcribe
        mic_track = tracks.get("mic")

        def words_of(a, b):
            src, off = (mic_track["path"], float(mic_track.get("offset", 0.0))) if mic_track else (video, 0.0)
            s0 = max(0.0, a - off)
            return [{"start": s0 + off + w.start, "end": s0 + off + w.end, "text": w.text}
                    for w in transcribe(src, s0, b - off)]
        step("chatread", "Messages du chat lus à voix haute")
        ck.run("chatread", lambda: attach_chat([c for th in clips for c in clips[th]], chat, heard.wrap("mic", words_of),
                                               progress=stages.sub))
    # Vocal du jeu : quel coéquipier parle (icône de son agent en bas à gauche) et ce qu'il dit (piste du jeu).
    # Répliques proposées dans l'éditeur (agent en grand + texte façon BD), pas affichées d'office.
    if agents_dir:
        from .overlays import transcribe as _tr
        from .voicechat import attach_voices
        game_track = tracks.get("game")

        def game_words(a, b):
            src, off = (game_track["path"], float(game_track.get("offset", 0.0))) if game_track else (video, 0.0)
            s0 = max(0.0, a - off)
            return [{"start": s0 + off + w.start, "end": s0 + off + w.end, "text": w.text}
                    for w in _tr(src, s0, b - off)]
        game_clips = [c for th in clips for c in clips[th]]
        from .voicechat import own_agents
        step("vocal", "Vocal du jeu : qui parle")
        ck.run("vocal", lambda: attach_voices(game_clips, video, agents_dir, heard.wrap("game", game_words),
                                              speech=speech if tracks.get("mic") else None,
                                              progress=stages.sub, own=own_agents(roster, player)))
    # Discord : les phrases des potes sont proposées, le streamer choisit l'agent qui les dit (pas d'icône à lire).
    discord_track = tracks.get("discord")
    if discord_track:
        from .overlays import transcribe as _trd
        from .voicechat import attach_discord, load_speakers

        def discord_words(a, b):
            off = float(discord_track.get("offset", 0.0))
            s0 = max(0.0, a - off)
            return [{"start": s0 + off + w.start, "end": s0 + off + w.end, "text": w.text}
                    for w in _trd(discord_track["path"], s0, b - off)]
        step("discord", "Discord : ce que disent tes potes")
        ck.run("discord", lambda: attach_discord([c for th in clips for c in clips[th]], heard.wrap("discord", discord_words),
                                                 progress=stages.sub, speakers=load_speakers(discord_track)))
    # « Cam en grand » : centrée sur le visage du streamer (ce qui bouge dans la webcam).
    from .camfocus import add_focus
    step("focus", "Cadrage des clips webcam")
    focus_cache: dict = {}                         # un clip présent dans deux thèmes n'est regardé qu'une fois
    ck.run("focus", lambda: [add_focus(video, clips[th], cam, focus_cache) for th in clips])
    if segments:
        for s in segments:
            if not s.get("game"):
                h = segment_at(hud_segs, (s["start"] + s["end"]) / 2)
                # Pas de catégorie Twitch : une scène de discussion garde son nom (« Just Chatting »), sinon le
                # bandeau de score dit si c'est Valorant.
                if s.get("type") in ("discussion", "pause") and s.get("scene"):
                    s["game_guess"] = s["scene"]
                else:
                    s["game_guess"] = (h or {}).get("game") or "Hors jeu"
    segs_out = segments or hud_segs
    stats = _stats(moments, deaths, rounds, duration, extra_stats or {})
    session = {
        "version": SESSION_VERSION, "title": title, "folder": folder, "video": os.path.abspath(video),
        "duration": round(duration, 2), "target": max(targets.values()), "targets": targets, "themes": themes,
        "moments": [m.to_dict() for m in moments], "clips": clips, "deaths": deaths, "stats": stats,
        "spectated_kills": sum(e.spectating for e in events), "tracks": tracks, "cam_detected": cam,
        "player": player,                     # pseudo du streamer lu dans le fil des kills (« Moi » s'il le cache)
        "roster": roster or [],               # [{game, players: [{name, agent, agent_name}]}] : qui joue quel agent
        "chat": chat,                         # messages du chat (temps de la vidéo), pour les bulles
        "game_chat": game_chat,               # chat écrit du jeu déjà lu : {spans (passages lus), messages}
        "speech": speech,                     # quand le streamer parle : l'éditeur s'en sert pour ajuster les bords
        "discord_speech": discord_speech(cache),   # quand les potes parlent sur Discord (rythme rapide)
        "voice_v": VOICE_VERSION,             # règles des rires / cris utilisées (refresh_voice met à jour les anciens)
        "segments": segs_out,                 # passages : jeu / catégorie, scène OBS, webcam
        # Heure (secondes depuis 1970) du début de l'enregistrement : sert à retrouver le même instant chez un pote.
        "record_started_at": record_started_at or (capture or {}).get("record_started_at"),
        # Étapes sautées par le filet de sécurité (elles plantaient) : [{step, label, reason}], dit dans l'appli.
        "skipped_steps": ck.skipped(),
    }
    if compil:                                # clips déposés : d'où vient chaque morceau, et le choix « meilleur passage »
        session["parts"] = compil["parts"]
        session["compil_best"] = bool(compil.get("best", True))
        if compil.get("overlaps"):            # passages en double retirés à l'assemblage (affichés dans l'éditeur)
            session["compil_overlaps"] = compil["overlaps"]
    with open(os.path.join(folder, "session.json"), "w", encoding="utf-8") as f:
        json.dump(session, f, ensure_ascii=False, indent=1)
    with open(os.path.join(folder, "stats.json"), "w", encoding="utf-8") as f:
        json.dump({"title": title, "stats": stats}, f, ensure_ascii=False, indent=1)
    write_stats_html(folder, title, stats, [m.to_dict() for m in moments if m.type != "kill"])
    ck.finish()
    stages.finish()
    return session


CAM_VERSION = 2          # 2 = 28/12 : bords nets d'un bout à l'autre, webcam trouvée partout dans l'image


def _find_cam(video, cache, duration, hud_ready):
    """La webcam du streamer : trouvée toute seule (réglable à la main dans l'éditeur). Gardée en cache."""
    cam_file = os.path.join(cache, "cam.json")
    if os.path.exists(cam_file):
        with open(cam_file, encoding="utf-8") as f:
            seen = json.load(f)
        if seen.get("v", 1) >= CAM_VERSION:
            return seen.get("cam")
    from .camdetect import detect_cam
    try:
        hud = hud_ready()
        in_game = [float(t) for t, s in zip(hud.t, hud.score_left) if s is not None] if hud is not None else []
        cam = detect_cam(video, duration, in_game)
    except Exception:
        cam = None
    with open(cam_file, "w", encoding="utf-8") as f:
        json.dump({"v": CAM_VERSION, "cam": cam}, f)
    return cam


def find_cam_again(folder: str) -> dict | None:
    """Éditeur, « Trouver ma webcam » : la recherche refaite sur un live déjà analysé (règles du 28/12), sans tout
    réanalyser. Met à jour session.json si elle est trouvée ; sinon l'ancienne position reste."""
    path = os.path.join(folder, "session.json")
    with open(path, encoding="utf-8") as f:
        session = json.load(f)
    cache = os.path.join(folder, ".sklip")
    os.makedirs(cache, exist_ok=True)
    hud_file = os.path.join(cache, "hud.npz")
    cam_file = os.path.join(cache, "cam.json")
    if os.path.exists(cam_file):
        os.remove(cam_file)                    # vraiment refaite, même si une recherche est en cache
    # Sans bandeau de score en cache : _find_cam regarde tout le stream.
    hud = Hud.load(hud_file) if os.path.exists(hud_file) else None
    cam = _find_cam(session["video"], cache, float(session["duration"]), lambda: hud)
    if cam:
        with open(path, encoding="utf-8") as f:        # relue : elle a pu changer pendant la recherche
            session = json.load(f)
        session["cam_detected"] = cam
        with open(path, "w", encoding="utf-8") as f:
            json.dump(session, f, ensure_ascii=False, indent=1)
    return cam


def _voice_cached(cache, known_tracks) -> bool:
    """voice.json réutilisable tel quel (même règle que `_listen`) ?"""
    try:
        with open(os.path.join(cache, "voice.json"), encoding="utf-8") as f:
            v = json.load(f).get("v", 1)
    except (OSError, ValueError, AttributeError):
        return False
    return v >= VOICE_VERSION


def _discord_activity(cache, tracks) -> list:
    """Quand les potes parlent sur Discord (piste Discord de Sklip) : le « rythme rapide » de l'éditeur ne coupe pas
    pendant qu'un pote parle (Sky 07/12). Gardé en cache (discord_speech.json). [] sans piste Discord."""
    d = (tracks or {}).get("discord")
    if not d or not os.path.exists(d.get("path", "")):
        return []
    path = os.path.join(cache, "discord_speech.json")
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        pass
    from .voice import speech_spans, track_features
    off = float(d.get("offset", 0.0))
    spans = [[round(a + off, 2), round(b + off, 2)] for a, b in speech_spans(*track_features(d["path"]))]
    with open(path, "w", encoding="utf-8") as f:
        json.dump(spans, f)
    return spans


def discord_speech(cache) -> list:
    """Activité Discord déjà calculée (session.json), ou []."""
    try:
        with open(os.path.join(cache, "discord_speech.json"), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return []


def _listen(video, cache, capture, known_tracks):
    """Pistes audio capturées par Sklip (calées sur la vidéo), puis la voix du streamer : quand il parle (pour ne pas
    couper un clip au milieu d'une phrase), ses rires et ses cris. Renvoie (tracks, vocal, speech). Gardé en cache."""
    # Réanalyse : les pistes déjà calées la première fois (session.json) sont reprises telles quelles.
    tracks = {k: v for k, v in (known_tracks or {}).items() if v and os.path.exists(v.get("path", ""))}
    if not tracks and capture and capture.get("info") and capture.get("record_started_at"):
        from .audio_capture import tracks_for_video
        try:
            tracks = tracks_for_video(capture["info"], capture["record_started_at"], video)
        except Exception:
            tracks = {}
    # Piste Discord écoutée en même temps que la voix du streamer (pas d'attente en plus).
    from concurrent.futures import ThreadPoolExecutor
    side = ThreadPoolExecutor(max_workers=1)
    discord_job = side.submit(_discord_activity, cache, tracks)
    side.shutdown(wait=False)
    voice_file = os.path.join(cache, "voice.json")
    cached = None
    if os.path.exists(voice_file):
        with open(voice_file, encoding="utf-8") as f:
            cached = json.load(f)
        # Version 2 (28/11) : rires et cris cherchés aussi dans le son de la vidéo quand il n'y a pas de piste micro.
        # Version 3 (07/12) : nouvelles règles des rires / cris → refait pour tout le monde (avant, une réanalyse
        # gardait les anciens faux rires quand il y avait une piste micro).
        if cached.get("v", 1) < VOICE_VERSION:
            cached = None
    if cached is not None:
        _wait_quietly(discord_job)
        return tracks, cached.get("found", []), cached.get("speech", [])
    from .voice import detect_in_track, speech_spans, track_features
    mic = tracks.get("mic")
    try:
        src, off = (mic["path"], mic["offset"]) if mic else (video, 0.0)
        feats = track_features(src)
        speech = [(round(a + off, 2), round(b + off, 2)) for a, b in speech_spans(*feats)]
        # Sans piste micro (VOD, live d'un pote) : dans le son de la vidéo, en plus strict (voice.py, mixed).
        vocal = detect_in_track(src, offset=off, features=feats, mixed=not mic)
        with open(voice_file, "w", encoding="utf-8") as f:
            json.dump({"v": VOICE_VERSION, "found": vocal, "speech": speech}, f, ensure_ascii=False)
    except Exception:
        vocal, speech = [], []             # piste illisible : on continue sans
    _wait_quietly(discord_job)
    return tracks, vocal, speech


def _wait_quietly(job) -> None:
    """Attend un calcul d'à côté ; s'il plante, on continue sans (l'éditeur fera sans l'activité Discord)."""
    try:
        job.result()
    except Exception:  # noqa: BLE001
        pass


VOCAL_TYPES = ("laugh", "scream", "funny_death")


def refresh_voice(folder: str, progress=None) -> dict:
    """Ancien live (Sky 07/12) : rires et cris refaits avec les règles du 07/12 (beaucoup moins de faux), « morts
    drôles » recalculées avec eux, piste Discord écoutée (rythme rapide) — sans relancer toute l'analyse. Les clips
    proposés de chaque thème sont refaits ; les montages déjà enregistrés ne sont pas touchés.
    Renvoie {"changed", "before", "after"} (nombre de rires / cris avant et après)."""
    report = progress or (lambda f, m: None)
    path = os.path.join(folder, "session.json")
    with open(path, encoding="utf-8") as f:
        session = json.load(f)
    if session.get("voice_v", 0) >= VOICE_VERSION and "discord_speech" in session:
        return {"changed": False}
    cache = os.path.join(folder, ".sklip")
    os.makedirs(cache, exist_ok=True)
    duration = float(session["duration"])
    report(0.02, "Écoute des rires, des cris et de Discord")
    tracks, vocal, _ = _listen(session["video"], cache, None, session.get("tracks") or {})
    old = session.get("moments") or []
    before = sum(1 for m in old if m["type"] in ("laugh", "scream"))
    moments = [Moment(m["type"], float(m["t"]), m.get("score"), m.get("meta", {})) for m in old
               if m["type"] not in VOCAL_TYPES]
    from .voice import to_moments
    for m in to_moments(vocal):
        if 0 <= m["t"] <= duration:
            moments.append(Moment(m["type"], m["t"], None, m["meta"]))
    moments += funny_deaths([float(d) for d in session.get("deaths") or []], moments)
    moments = sorted(rank_moments(moments), key=lambda m: m.t)
    session["moments"] = [m.to_dict() for m in moments]
    session["discord_speech"] = discord_speech(cache)
    session["voice_v"] = VOICE_VERSION
    after = sum(1 for m in moments if m.type in ("laugh", "scream"))
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(session, f, ensure_ascii=False)
    os.replace(tmp, path)
    # Clips proposés refaits avec les nouveaux moments (même durée qu'avant pour chaque thème).
    themes = list((session.get("clips") or {}).keys())
    targets = session.get("targets") or {}
    for i, th in enumerate(themes):
        if th not in THEMES:
            continue
        report(0.6 + 0.4 * i / max(1, len(themes)), "Nouveaux clips proposés")
        try:
            retarget(folder, th, float(targets.get(th) or session.get("target") or 30.0))
        except Exception:  # noqa: BLE001 — un thème qui plante ne bloque pas les autres
            pass
    report(1.0, "Terminé")
    return {"changed": True, "before": before, "after": after}


def retarget(folder: str, theme: str, target: float, progress=None) -> dict:
    """Refait les clips d'un thème pour une autre durée (menu « Durée » de l'éditeur, Sky 26/11 : 30 s, 1 min,
    3 min, 5 min), sans relancer l'analyse : mêmes moments, mise en page par passage, chat du jeu (seuls les
    passages pas encore lus), cadrage « Cam en grand ». Les bulles du chat lu à voix haute et les répliques des
    coéquipiers déjà trouvées sont reprises quand elles tombent dans un nouveau clip. Renvoie la session à jour."""
    report = progress or (lambda f, m: None)
    with open(os.path.join(folder, "session.json"), encoding="utf-8") as f:
        session = json.load(f)
    if theme not in THEMES:
        raise ValueError(f"Thème inconnu : {theme}")
    cache = os.path.join(folder, ".sklip")
    video, duration = session["video"], float(session["duration"])
    moments = [Moment(m["type"], float(m["t"]), m.get("score"), m.get("meta", {})) for m in session.get("moments", [])]
    from .segments import assign_layouts, hud_segments, in_scene
    hud_segs, rounds = [], []
    hud_file = os.path.join(cache, "hud.npz")
    if os.path.exists(hud_file):
        hud = Hud.load(hud_file)
        hud_segs = hud_segments(hud.t, hud.score_left, duration)
        rounds = rounds_from_scores(hud.t, hud.scores)
    segs = session.get("segments") or []
    segments = segs if segs and any(sg.get("source") != "hud" for sg in segs) else None   # scènes OBS connues
    kind = THEMES[theme].get("scene")
    hud_segs = hud_segs or [sg for sg in segs if sg.get("source") == "hud"]
    pool = in_scene(moments, kind, segments, hud_segs) if kind else moments
    speech = [tuple(s) for s in session.get("speech") or []]
    report(0.1, "Choix des clips")
    if theme == "compil":
        from .compil import pick_clips
        chosen = pick_clips(moments, session.get("parts") or [{"start": 0, "end": duration}],
                            bool(session.get("compil_best", True)))
    elif THEMES[theme].get("long"):
        from .youtube import pick_theme
        chosen = pick_theme(theme, moments, rounds, session.get("deaths") or [], segments, hud_segs, duration, speech)
    else:
        chosen = select_clips(pool, theme, float(target), stream_duration=duration, speech=speech)
    clips = [c.to_dict() for c in chosen]
    assign_layouts(clips, segments, hud_segs, session.get("cam_detected"))
    # Bulles et répliques déjà trouvées (tous thèmes) : reprises si elles tombent dans un nouveau clip.
    old = [c for th in session.get("clips", {}) for c in session["clips"][th]]
    for c in clips:
        for field, at in (("chat", "start"), ("voices", "start")):
            seen, items = set(), []
            for o in old:
                for it in o.get(field) or []:
                    k = (round(float(it.get(at, 0)), 2), it.get("text"))
                    if c["start"] <= float(it.get(at, -1)) < c["end"] and k not in seen:
                        seen.add(k)
                        items.append({**it, "end": min(float(it.get("end", it[at])), c["end"])} if "end" in it else dict(it))
            if items:
                c[field] = sorted(items, key=lambda x: x[at])
    report(0.3, "Lecture du chat du jeu")
    try:
        from .gamechat import chat_for_clips
        session["game_chat"] = chat_for_clips(video, clips, session.get("game_chat"),
                                              progress=lambda f: report(0.3 + 0.5 * f, "Lecture du chat du jeu"))
        with open(os.path.join(cache, "gamechat.json"), "w", encoding="utf-8") as f:
            json.dump(session["game_chat"], f, ensure_ascii=False)
    except Exception:
        pass
    report(0.85, "Cadrage des clips webcam")
    try:
        from .camfocus import add_focus
        add_focus(video, clips, session.get("cam_detected"), {})
    except Exception:
        pass
    session["clips"][theme] = clips
    if theme not in session.get("themes", []):          # ex. vidéo YouTube demandée sur un live déjà analysé
        session["themes"] = [*session.get("themes", []), theme]
    session["targets"] = {**(session.get("targets") or {}), theme: float(target)}
    session["target"] = max((v for k, v in session["targets"].items()
                             if not THEMES.get(k, {}).get("long") and not THEMES.get(k, {}).get("all")),
                            default=float(target))       # « Mes clips » seul (clips déposés)
    with open(os.path.join(folder, "session.json"), "w", encoding="utf-8") as f:
        json.dump(session, f, ensure_ascii=False, indent=1)
    report(1.0, "Terminé")
    return session
