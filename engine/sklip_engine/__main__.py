"""Point d'entrée du moteur, appelé par l'appli Electron.

Usage : python -m sklip_engine <commande>   (paramètres JSON sur l'entrée standard)
Sortie : une ligne JSON par message — {"type": "progress"|"result"|"error", ...}
"""
from __future__ import annotations

import json
import os
import re
import sys
import traceback
from pathlib import Path


def _utf8_stdio():
    """Échanges avec l'appli toujours en UTF-8. L'exe de l'installeur (PyInstaller) ignore PYTHONIOENCODING et
    parlait en cp1252 : chaque « é » arrivait en « � » dans l'appli (sous-titres « REP�R� » chez une pote, 01/12)."""
    for name, errors in (("stdin", "replace"), ("stdout", "replace"), ("stderr", "backslashreplace")):
        s = getattr(sys, name, None)
        if s is not None and hasattr(s, "reconfigure"):
            try:
                s.reconfigure(encoding="utf-8", errors=errors)
            except Exception:  # pas bloquant
                pass


_utf8_stdio()

from . import __version__
from .moments import Moment, THEMES
from .selection import select_clips
from .audio_sync import sync_track
from .beat import detect_bpm_file
from .render import MontageSpec, RenderClip, Rect, TrackFile, render_montage, detect_encoder
from .stream_folder import create_stream_folder, write_stats_html


import contextvars
import threading

# Mode « serve » : plusieurs demandes à la fois, chaque message porte le numéro de sa demande.
_request = contextvars.ContextVar("sklip_request", default=None)
_out = threading.Lock()


def emit(kind: str, **data):
    rid = _request.get()
    msg = {"type": kind, **data}
    if rid is not None:
        msg["id"] = rid
    with _out:
        sys.stdout.write(json.dumps(msg, ensure_ascii=False) + "\n")
        sys.stdout.flush()


def cmd_select(p):
    moments = [Moment(m["type"], m["t"], m.get("score"), m.get("meta", {})) for m in p["moments"]]
    from .analyze import target_for
    th = p["theme"]
    clips = select_clips(moments, th, target_for(p.get("target", 30), th) if isinstance(th, str) else p.get("target", 30), p.get("bpm"), p.get("stream_duration"),
                         p.get("speech"))
    return {"clips": [c.to_dict() for c in clips]}


def cmd_render(p):
    spec = MontageSpec(
        video=p["video"], output=p["output"], fmt=p.get("fmt", "9x16"),
        clips=[RenderClip(c["start"], c["end"], c.get("layout", "cam_top"), c.get("volumes", {}),
                          c.get("moments", []), c.get("words"), c.get("friend"),
                          Rect(*(float(c["cam"][k]) for k in "xywh")) if c.get("cam") else None,
                          (float(c["focus"]["x"]), float(c["focus"]["y"])) if c.get("focus") else None,
                          c.get("stickers") or [], c.get("fade"), c.get("part"), c.get("effects") or [],
                          c.get("hook"), c.get("sfx") or [], c.get("mute_subs") or [],
                          float(c.get("speed") or 1), c.get("trans_in"), c.get("trans_out"), c.get("keys") or [])
               for c in p["clips"]],
        cam=Rect(*(float(p["cam"][k]) for k in "xywh")) if p.get("cam") and p["cam"].get("enabled", True) else None,
        tracks={k: TrackFile(v["path"], v.get("offset", 0.0)) for k, v in p.get("tracks", {}).items()},
        volumes={**MontageSpec.__dataclass_fields__["volumes"].default_factory(), **p.get("volumes", {})},
        texts=p.get("texts") or {}, subtitles=bool(p.get("subtitles")), auto_mix=p.get("auto_mix", True),
        music_file=p.get("music_file"), music_start=p.get("music_start", 0.0),
        music_volume=p.get("music_volume", 0.8), music=p.get("music") or [], encoder=p.get("encoder"),
        mic_speech=p.get("mic_speech"), cards=bool(p.get("cards")), outro=bool(p.get("outro")),
        outro_channel=p.get("outro_channel"), cam_zoom=bool(p.get("cam_zoom")),
    )
    out = render_montage(spec, progress=lambda f, msg: emit("progress", fraction=round(f, 3), message=msg))
    extra = {}
    if p.get("youtube"):
        # Vidéo YouTube : description avec chapitres (dans la fiche .json et en .txt) et miniature 1280×720.
        from . import youtube
        desc = youtube.description_text(p.get("post"), youtube.chapters(spec.clips, spec.cards), p.get("outro_channel"))
        txt = str(Path(out).with_suffix("")) + "_description.txt"
        with open(txt, "w", encoding="utf-8") as f:
            f.write(desc)
        extra["description_file"] = txt
        extra["youtube_description"] = desc
        # Miniature avec la tête du streamer (bibliothèque « Têtes »), refaisable depuis l'onglet Clips.
        tp = {"video": spec.video, "cam": p.get("cam") if spec.cam else None, "faces": p.get("faces"),
              "partie": p.get("theme") == "youtube_partie",
              "clips": [{"start": c.start, "end": c.end, "moments": c.moments, "part": c.part} for c in spec.clips]}
        thumb = make_thumbnail({**tp, "output": str(Path(out).with_suffix("")) + "_miniature.jpg", "index": 0})
        if thumb.get("thumbnail"):
            extra["thumbnail"] = thumb["thumbnail"]
            extra["thumbnail_face"] = thumb.get("face")
        extra["thumbnail_params"] = tp
    if p.get("post"):
        # Fiche de publication à côté de la vidéo : prête pour une future publication automatique.
        with open(Path(out).with_suffix(".json"), "w", encoding="utf-8") as f:
            json.dump({"video": str(Path(out).resolve()), **p["post"], **extra, "published": {}}, f, ensure_ascii=False, indent=1)
    return {"output": out, **extra}


def make_thumbnail(p):
    """Miniature YouTube : {video, clips, cam, faces (dossier des têtes), index (quelle tête), partie, output}."""
    import tempfile

    from . import youtube
    clips = [RenderClip(c["start"], c["end"], moments=c.get("moments") or [], part=c.get("part")) for c in p["clips"]]
    cam = Rect(*(float(p["cam"][k]) for k in "xywh")) if p.get("cam") else None
    spec = MontageSpec(video=p["video"], clips=clips, output=p["output"], fmt="16x9", cam=cam)
    face = youtube.pick_face(p.get("faces"), youtube.mood_of(youtube.best_moment(clips)), int(p.get("index") or 0))
    with tempfile.TemporaryDirectory(prefix="sklip_thumb_") as d:
        out = youtube.thumbnail(spec, p["output"], d, face=face,
                                lines=youtube.thumb_lines(clips, partie=bool(p.get("partie"))))
    return {"thumbnail": out, "face": face, "faces": len(youtube.list_faces(p.get("faces")))}


def cmd_game_chat(p):
    """Messages écrits dans le chat du jeu pendant chaque clip (et un peu avant) : {"clips": {id: [{t, user, text, team}]}}."""
    from .gamechat import chat_between
    out = {}
    clips = p["clips"]
    before = float(p.get("before", 10.0))
    for i, c in enumerate(clips):
        emit("progress", fraction=round(i / len(clips), 3), message=f"Chat du jeu : clip {i + 1}/{len(clips)}")
        try:
            out[c["id"]] = chat_between(p["video"], max(0.0, c["start"] - before), c["end"])
        except Exception:
            out[c["id"]] = []                 # lecture impossible : le clip reste sans messages du jeu
    return {"clips": out}


def cmd_transcribe(p):
    """Sous-titres des clips, pour les afficher et les corriger dans l'éditeur.
    Renvoie les mots en temps du stream : {"clips": {id: [{"start", "end", "text"}]}}."""
    from .overlays import transcribe
    mic = (p.get("tracks") or {}).get("mic")
    out = {}
    clips = p["clips"]
    for i, c in enumerate(clips):
        emit("progress", fraction=round(i / len(clips), 3), message=f"Sous-titres : clip {i + 1}/{len(clips)}")
        if mic:   # piste micro séparée : bien meilleure reconnaissance
            off = float(mic.get("offset", 0.0))
            start = max(0.0, c["start"] - off)
            words = transcribe(mic["path"], start, c["end"] - off)
            base = start + off
        else:
            words = transcribe(p["video"], c["start"], c["end"])
            base = c["start"]
        out[str(c["id"])] = [{"start": round(base + w.start, 3), "end": round(base + w.end, 3), "text": w.text}
                             for w in words]
    emit("progress", fraction=1.0, message="Sous-titres prêts")
    return {"clips": out}


def cmd_friend_extract(p):
    """Côté pote : sa webcam sur les secondes demandées (jamais toute la VOD)."""
    from .friends import extract_reaction
    return extract_reaction(p["video"], float(p["start"]), float(p["duration"]), p["out"], p.get("cam"))


def cmd_friend_sync(p):
    """Côté streamer : cale l'extrait du pote sur la piste Discord (ou le son de la vidéo)."""
    from .friends import sync_reaction
    return sync_reaction(p["extract"], p["reference"], float(p["guess"]), float(p.get("ref_offset", 0.0)))


def cmd_detect_kills(p):
    """Kills du streamer à l'image. Les kills des coéquipiers regardés après la mort sont écartés."""
    from .kill_detect import scan_video, find_kills, find_deaths, alive_checker, Scan
    if p.get("scan_file") and Path(p["scan_file"]).exists():
        scan = Scan.load(p["scan_file"])
    else:
        scan = scan_video(p["video"], fps=p.get("fps", 4.0), start=p.get("start", 0.0), duration=p.get("duration"),
                          workers=p.get("workers", 1),
                          progress=lambda f, msg: emit("progress", fraction=round(f, 3), message=msg))
        if p.get("scan_file"):
            scan.save(p["scan_file"])
    from .rounds import Hud, read_hud, rounds_from_scores, group_kills, find_clutches
    events = find_kills(scan)
    kill_times = [round(e.t, 2) for e in events if not e.spectating]
    rounds, clutches = [], []
    if p.get("rounds", True) and p.get("video"):
        if p.get("hud_file") and Path(p["hud_file"]).exists():
            hud = Hud.load(p["hud_file"])
        else:
            emit("progress", fraction=1.0, message="Lecture du score et des joueurs en vie")
            hud = read_hud(p["video"])
            if p.get("hud_file"):
                hud.save(p["hud_file"])
        rounds = rounds_from_scores(hud.t, hud.scores)
        clutches = find_clutches(hud, rounds, kill_times, alive_checker(scan))
    moments = sorted(group_kills(kill_times, rounds) + clutches, key=lambda m: m.t)
    return {"moments": [m.to_dict() for m in moments],
            "spectated_kills": sum(e.spectating for e in events),
            "deaths": [round(d, 2) for d in find_deaths(scan)],
            "rounds": len(rounds), "games": len({r.game for r in rounds})}


def cmd_analyze(p):
    """Analyse complète d'un stream et préparation de son dossier (voir analyze.py)."""
    from .analyze import analyze_stream
    return analyze_stream(p["video"], p["root"], p.get("title") or Path(p["video"]).stem, p.get("themes"),
                          p.get("target", 30.0), p.get("extra_moments"), p.get("extra_stats"), p.get("folder"),
                          p.get("day"), capture=p.get("capture"), record_started_at=p.get("record_started_at"),
                          partial_scans=p.get("partial_scans"), segments=p.get("segments"), chat=p.get("chat"), agents_dir=p.get("agents_dir"),
                          known_tracks=p.get("known_tracks"), progress=lambda f, msg: emit("progress", fraction=round(f, 3), message=msg),
                          on_folder=lambda path: emit("folder", path=path), compil=p.get("compil"))


def cmd_clip_info(p):
    """Durée (et lisibilité) des clips déposés, pour la fenêtre « Montage avec mes clips »."""
    from .compil import clip_info
    out = []
    for f in p.get("files") or []:
        info = clip_info(f)
        out.append({"path": f, "duration": round(info["duration"], 2) if info else None, "ok": bool(info)})
    return out


def cmd_assemble(p):
    """Clips déposés (Medal ou autres) mis bout à bout dans une vidéo de travail (voir compil.py)."""
    from .compil import assemble
    return assemble(p["files"], p["out"], progress=lambda f, msg: emit("progress", fraction=round(f, 3), message=msg),
                    keep_first=bool(p.get("keep_first")))


def cmd_refresh_voice(p):
    """Ancien live : rires / cris refaits (règles du 07/12) et piste Discord écoutée, sans tout réanalyser."""
    from .analyze import refresh_voice
    return refresh_voice(p["folder"], progress=lambda f, msg: emit("progress", fraction=round(f, 3), message=msg))


def cmd_sfx(p):
    """Fichiers des bruitages (aperçu de l'éditeur : les mêmes sons qu'à l'export)."""
    from . import sfx
    return {k: sfx.sound_file(k) for k in sfx.KINDS}


def cmd_retarget(p):
    """Refait les clips d'un thème pour une autre durée (menu « Durée » de l'éditeur)."""
    from .analyze import retarget
    return retarget(p["folder"], p["theme"], float(p["target"]),
                    progress=lambda f, msg: emit("progress", fraction=round(f, 3), message=msg))


def cmd_scan_chunk(p):
    """Analyse pendant le live : mesure un morceau de l'enregistrement en cours et le garde dans `out`."""
    from .kill_detect import scan_video
    scan = scan_video(p["video"], start=p["start"], duration=p["duration"])
    scan.save(p["out"])
    # Fins de partie du morceau (images clés seulement : léger), pour gagner ~2 min à la fin du live.
    try:
        from .endgame import scan_endgames
        ends = scan_endgames(p["video"], p["start"], p["duration"])
        with open(str(p["out"]) + ".endgame.json", "w", encoding="utf-8") as f:
            json.dump({"start": p["start"], "end": p["start"] + p["duration"], "found": ends}, f, ensure_ascii=False)
    except Exception:
        pass
    return {"out": p["out"], "end": round(scan.end, 3), "frames": len(scan.t)}


def cmd_capture(p):
    """Capture des pistes audio jusqu'à l'apparition du fichier « stop » dans le dossier."""
    from .audio_capture import DEFAULT_TRACKS, capture
    tracks = {k: dict(v) for k, v in DEFAULT_TRACKS.items()}
    if p.get("game_exe"):
        tracks["game"] = {"exe": p["game_exe"] if isinstance(p["game_exe"], list) else [p["game_exe"]]}
    if p.get("music_exe"):
        tracks["music"] = {"exe": p["music_exe"] if isinstance(p["music_exe"], list) else [p["music_exe"]]}
    for name in p.get("disabled", []):
        tracks.pop(name, None)
    return capture(p["folder"], tracks, p.get("max_seconds"),
                   progress=lambda f, msg: emit("progress", fraction=f, message=msg))


def cmd_pause(p):
    """Analyse mise en pause (le streamer relance un enregistrement) ou reprise : gèle / dégèle le processus `pid`."""
    from .suspend import set_paused
    return {"processes": set_paused(int(p["pid"]), bool(p.get("paused", True)))}


def cmd_benchmark(p):
    from .benchmark import run_benchmark
    return run_benchmark(p.get("seconds", 15.0),
                         progress=lambda f, msg: emit("progress", fraction=round(f, 3), message=msg))


def cmd_focus(p):
    """Éditeur : le streamer passe un clip en « Cam en grand » → où est son visage dans la webcam ?"""
    from .camfocus import clip_focus
    return {"focus": clip_focus(p["video"], p["cam"], float(p["start"]), float(p["end"]))}


def cmd_find_cam(p):
    """Éditeur : chercher de nouveau la webcam d'un live déjà analysé → {cam} ou {cam: null}."""
    from .analyze import find_cam_again
    return {"cam": find_cam_again(p["folder"])}


def cmd_thumb(p):
    """Miniature d'un live (une image de la vidéo, 320 px de large). La vidéo est seulement lue."""
    import subprocess
    out = p["out"]
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{float(p.get('t', 0)):.2f}", "-i", p["video"],
                        "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "4", out],
                       capture_output=True, text=True)
    if r.returncode != 0 or not os.path.exists(out):
        raise RuntimeError(f"Miniature impossible : {r.stderr.strip()[-200:]}")
    return {"out": out}


def cmd_stream_folder(p):
    folder = create_stream_folder(p["root"], p["title"])
    write_stats_html(folder["path"], p["title"], p.get("stats", {}), p.get("moments", []))
    return folder


def cmd_music_scan(p):
    """Durée (et tempo) des musiques libres : {"tracks": [{file, duration, bpm}]}. Un fichier illisible est ignoré."""
    from .music import scan
    return {"tracks": scan(p.get("files", []), p.get("cache"))}


COMMANDS = {
    "version": lambda p: {"version": __version__},
    "themes": lambda p: {"themes": THEMES},
    "encoder": lambda p: {"encoder": detect_encoder()},
    "select": cmd_select,
    "retarget": cmd_retarget,
    "refresh-voice": cmd_refresh_voice,
    "assemble": cmd_assemble,
    "clip-info": cmd_clip_info,
    "sfx": cmd_sfx,
    "render": cmd_render,
    "thumbnail": make_thumbnail,
    "sync": lambda p: sync_track(p["video"], p["track"]),
    "bpm": lambda p: detect_bpm_file(p["path"]),
    "stream-folder": cmd_stream_folder,
    "detect-kills": cmd_detect_kills,
    "transcribe": cmd_transcribe,
    "game-chat": cmd_game_chat,
    "friend-extract": cmd_friend_extract,
    "friend-sync": cmd_friend_sync,
    "benchmark": cmd_benchmark,
    "pause": cmd_pause,
    "analyze": cmd_analyze,
    "capture": cmd_capture,
    "scan-chunk": cmd_scan_chunk,
    "thumb": cmd_thumb,
    "focus": cmd_focus,
    "find-cam": cmd_find_cam,
    "music-scan": cmd_music_scan,
}


def _serve_one(rid, command, params):
    _request.set(rid)
    try:
        if command not in COMMANDS:
            raise ValueError(f"Commande inconnue : {command}")
        emit("result", data=COMMANDS[command](params or {}))
    except Exception as e:  # remonté proprement à l'interface
        emit("error", message=str(e), detail=traceback.format_exc())


_LONE_SURROGATE = re.compile(r"[\ud800-\udfff]")


def clean_text(x):
    """Enlève les moitiés d'emoji (un « \\udc8f » tout seul) : un message du chat coupé au milieu d'un emoji faisait
    échouer l'analyse à l'écriture (« surrogates not allowed », chez une pote de Sky le 30/11)."""
    if isinstance(x, str):
        return _LONE_SURROGATE.sub("", x)
    if isinstance(x, list):
        return [clean_text(v) for v in x]
    if isinstance(x, dict):
        return {clean_text(k): clean_text(v) for k, v in x.items()}
    return x


def serve(stream=None) -> int:
    """Moteur qui reste ouvert (optimisation du 29/11) : une demande JSON par ligne {id, command, params}.
    Évite ~1 s de démarrage par commande et garde en mémoire ce qui est long à charger (Whisper pour les
    sous-titres, OpenCV…). Chaque demande tourne dans son fil : une miniature n'attend pas des sous-titres.
    S'arrête quand l'appli ferme l'entrée standard."""
    threads = []
    for line in (stream or sys.stdin):
        line = line.strip().lstrip("\ufeff")
        if not line:
            continue
        try:
            req = json.loads(line)
        except ValueError:
            continue
        t = threading.Thread(target=_serve_one, args=(req.get("id"), req.get("command"), clean_text(req.get("params"))),
                             daemon=True)
        t.start()
        threads.append(t)
    for t in threads:
        t.join()
    return 0


def main(argv=None) -> int:
    argv = argv if argv is not None else sys.argv[1:]
    if argv and argv[0] == "serve":
        return serve()
    if not argv or argv[0] not in COMMANDS:
        emit("error", message=f"Commande inconnue. Disponibles : {', '.join(COMMANDS)}")
        return 2
    try:
        raw = sys.stdin.read() if not sys.stdin.isatty() else ""
        raw = raw.lstrip("﻿")    # PowerShell ajoute parfois un BOM en tête
        params = clean_text(json.loads(raw)) if raw.strip() else {}
        emit("result", data=COMMANDS[argv[0]](params))
        return 0
    except Exception as e:  # remonté proprement à l'interface
        emit("error", message=str(e), detail=traceback.format_exc())
        return 1


if __name__ == "__main__":
    sys.exit(main())
