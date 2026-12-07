"""Montage à partir de clips déposés (Sky 07/12 : « j'ai des clips sur Medal, je voudrais en ajouter plusieurs et
en faire un clip »).

Les clips (Medal ou autres) sont mis bout à bout dans UNE vidéo de travail (même taille, 60 i/s, son stéréo) :
Sklip l'analyse ensuite comme un live (kills, rires, cris, sous-titres…) et chaque clip déposé devient un morceau du
montage. Les fichiers d'origine ne sont jamais modifiés ni déplacés.
"""
from __future__ import annotations

import json
import os
import subprocess

from .moments import Clip, Moment, moments_to_clips

W, H, FPS = 1920, 1080, 60
MIN_PART = 1.0          # s : un fichier plus court (ou illisible) est laissé de côté
BEST_MIN = 6.0          # s : « meilleur passage » jamais plus court (sinon le clip entier s'il est court)


def clip_info(path: str) -> dict | None:
    """{width, height, duration, audio, format} d'une vidéo, ou None si elle est illisible.
    `format` : ce qui doit être pareil pour coller les clips sans les réencoder (voir same_format)."""
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                              "stream=codec_type,codec_name,width,height,pix_fmt,r_frame_rate,sample_rate,channels"
                              ":format=duration,format_name", "-of", "json", path],
                             capture_output=True, text=True, timeout=60)
        d = json.loads(out.stdout or "{}")
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None
    streams = d.get("streams") or []
    v = next((s for s in streams if s.get("codec_type") == "video" and s.get("width")), None)
    try:
        dur = float((d.get("format") or {}).get("duration") or 0)
    except ValueError:
        dur = 0.0
    if not v or dur < MIN_PART:
        return None
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    fmt = (v.get("codec_name"), int(v["width"]), int(v["height"]), v.get("pix_fmt"), v.get("r_frame_rate"),
           a and a.get("codec_name"), a and a.get("sample_rate"), a and a.get("channels"),
           ((d.get("format") or {}).get("format_name") or "").split(",")[0])
    return {"width": int(v["width"]), "height": int(v["height"]), "duration": dur, "audio": a is not None,
            "format": list(fmt)}


COPY_VIDEO = ("h264", "hevc")
COPY_AUDIO = ("aac",)


def same_format(items: list[dict]) -> bool:
    """Clips collables tels quels (sans réencoder, quelques secondes au lieu de minutes) : même codec, même taille
    (1920×1080, celle que l'analyse connaît), même fréquence d'images, même son — c'est le cas des clips Medal
    enregistrés avec les mêmes réglages."""
    if not items or any(not it.get("audio") or not it.get("format") for it in items):
        return False
    f = items[0]["format"]
    return (all(it["format"] == f for it in items) and f[0] in COPY_VIDEO and (f[1], f[2]) == (W, H)
            and f[5] in COPY_AUDIO)


def _concat_copy(items: list[dict], out: str) -> bool:
    """Colle les clips sans réencoder (FFmpeg « concat », copie). False si ça n'a pas marché (on réencode alors)."""
    lst = out + ".liste.txt"
    try:
        with open(lst, "w", encoding="utf-8") as f:
            for it in items:
                p = os.path.abspath(it["path"]).replace("\\", "/").replace("'", "'\\''")
                f.write(f"file '{p}'\n")
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-map", "0:v:0",
                            "-map", "0:a:0", "-c", "copy", "-movflags", "+faststart", out], capture_output=True, text=True)
        if r.returncode != 0:
            return False
        got = clip_info(out)
        want = sum(it["duration"] for it in items)
        return bool(got) and abs(got["duration"] - want) <= max(0.5, 0.01 * want)   # pas de morceau perdu
    finally:
        try:
            os.remove(lst)
        except OSError:
            pass


def assemble_cmd(items: list[dict], out: str, encoder: str) -> list[str]:
    """Commande FFmpeg : chaque clip mis à la même taille (bandes noires si besoin), 60 i/s, son 48 kHz stéréo
    (silence s'il n'a pas de son), puis tous bout à bout. `items` : [{path, duration, audio}]."""
    from .render import encoder_args
    cmd = ["ffmpeg", "-v", "error", "-y", "-progress", "pipe:1", "-nostats"]
    for it in items:
        cmd += ["-i", it["path"]]
    graph, pairs = [], []
    for i, it in enumerate(items):
        d = f"{it['duration']:.3f}"
        graph.append(f"[{i}:v:0]trim=duration={d},setpts=PTS-STARTPTS,scale={W}:{H}:force_original_aspect_ratio=decrease,"
                     f"pad={W}:{H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={FPS},format=yuv420p[v{i}]")
        if it.get("audio"):
            graph.append(f"[{i}:a:0]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration={d},"
                         f"asetpts=PTS-STARTPTS[a{i}]")
        else:
            graph.append(f"anullsrc=r=48000:cl=stereo,atrim=duration={d}[a{i}]")
        pairs.append(f"[v{i}][a{i}]")
    graph.append(f"{''.join(pairs)}concat=n={len(items)}:v=1:a=1[v][a]")
    cmd += ["-filter_complex", ";".join(graph), "-map", "[v]", "-map", "[a]", *encoder_args(encoder),
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out]
    return cmd


def assemble(files: list[str], out: str, progress=None) -> dict:
    """Met les clips bout à bout dans `out`. Renvoie {video, parts: [{file, name, start, end}], skipped: [fichiers]}.
    `parts` : où chaque clip déposé se trouve dans la vidéo de travail (secondes)."""
    from .render import detect_encoder
    report = progress or (lambda f, m: None)
    items, skipped = [], []
    for f in files:
        info = clip_info(f)
        if info:
            items.append({"path": f, **info})
        else:
            skipped.append(f)
    if not items:
        raise ValueError("Aucune vidéo lisible parmi les fichiers déposés.")
    parts, t = [], 0.0
    for it in items:
        parts.append({"file": it["path"], "name": os.path.splitext(os.path.basename(it["path"]))[0],
                      "start": round(t, 3), "end": round(t + it["duration"], 3)})
        t += it["duration"]
    total = t
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    tmp = out + ".part.mp4"
    report(0.0, f"Assemblage de {len(items)} clip(s)")
    # Clips au même format (Medal, mêmes réglages) : collés tels quels, en quelques secondes.
    if same_format(items) and _concat_copy(items, tmp):
        os.replace(tmp, out)
        report(1.0, "Clips assemblés")
        return {"video": os.path.abspath(out), "parts": parts, "skipped": skipped, "method": "copy"}
    enc = detect_encoder()
    for attempt in (enc, "libx264") if enc != "libx264" else ("libx264",):
        proc = subprocess.Popen(assemble_cmd(items, tmp, attempt), stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                text=True, encoding="utf-8", errors="replace")
        for line in proc.stdout:
            if line.startswith("out_time_us=") and line.strip()[12:].isdigit():
                report(min(0.99, int(line.strip()[12:]) / 1e6 / total), f"Assemblage de {len(items)} clip(s)")
        err = proc.stderr.read()
        if proc.wait() == 0:
            break
    else:
        raise RuntimeError(f"Assemblage des clips impossible : {err.strip()[-400:]}")
    os.replace(tmp, out)
    report(1.0, "Clips assemblés")
    return {"video": os.path.abspath(out), "parts": parts, "skipped": skipped, "method": "encode"}


def pick_clips(moments: list[Moment], parts: list[dict], best: bool = True) -> list[Clip]:
    """Un morceau de montage par clip déposé, dans l'ordre : le clip entier, ou (best) le passage autour de son
    meilleur moment (kill, ace, rire…). Un clip sans moment repéré est gardé entier."""
    out = []
    for p in parts:
        a, b = float(p["start"]), float(p["end"])
        ms = [m for m in moments if a <= m.t < b]
        start, end = a, b
        if best and ms:
            wins = [c for c in moments_to_clips(ms, stream_duration=b) if c.end > a]
            top = max(wins, key=lambda c: c.score)
            start, end = max(a, top.start), min(b, top.end)
            if end - start < BEST_MIN:              # trop court : élargi autour, dans le clip
                pad = (BEST_MIN - (end - start)) / 2
                start, end = max(a, start - pad), min(b, end + pad)
                start = max(a, min(start, end - BEST_MIN))
        out.append(Clip(round(start, 3), round(end, 3), [m for m in ms if start <= m.t <= end]))
    return out
