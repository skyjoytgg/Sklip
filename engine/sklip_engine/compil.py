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

import numpy as np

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


# --- Clips qui se chevauchent (Sky 08/12) -------------------------------------------------------------------------
# Medal enregistre « les N dernières secondes » : deux clips pris l'un après l'autre contiennent souvent le même
# passage (et donc le même kill deux fois). On compare l'enveloppe du son (volume toutes les 10 ms) : le début du
# clip suivant retrouvé dans le précédent = passage en double, coupé (ou clip entier laissé de côté s'il est dedans).
ENV_RATE = 100          # valeurs par seconde
MATCH_WIN = 3.0         # s : début du clip cherché dans l'autre
MIN_OVERLAP = 1.0       # s : chevauchement plus court ignoré
MATCH_CORR = 0.9        # ressemblance minimale (corrélation de l'enveloppe en dB)


def sound_envelope(path: str) -> np.ndarray | None:
    """Volume (dB) toutes les 10 ms, ou None sans son."""
    try:
        out = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-map", "0:a:0", "-ac", "1", "-ar", "8000",
                              "-f", "f32le", "-"], capture_output=True, timeout=600).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    x = np.frombuffer(out, dtype=np.float32)
    hop = 8000 // ENV_RATE
    n = len(x) // hop
    if n < ENV_RATE * MIN_OVERLAP:
        return None
    e = np.sqrt(np.mean(x[:n * hop].reshape(n, hop).astype(np.float64) ** 2, axis=1))
    return 20 * np.log10(e + 1e-5)


def _corr(a: np.ndarray, b: np.ndarray) -> float:
    a, b = a - a.mean(), b - b.mean()
    d = np.sqrt((a * a).sum() * (b * b).sum())
    return float((a * b).sum() / d) if d > 0 else 0.0


def find_start_in(big: np.ndarray, small: np.ndarray) -> float | None:
    """Où (s) le début de `small` se retrouve dans `big`, ou None. Le chevauchement doit faire au moins
    MIN_OVERLAP s, ressembler sur toute sa longueur et ne pas être un silence."""
    w = min(int(MATCH_WIN * ENV_RATE), len(small))
    minw = int(MIN_OVERLAP * ENV_RATE)
    head = small[:w]
    if w < minw or head.std() < 2.0:                    # début trop court ou plat : pas de comparaison sûre
        return None
    best, best_o = MATCH_CORR, None
    full = len(big) - w + 1
    if full > 0:                                         # fenêtre entière : calcul d'un coup
        from numpy.lib.stride_tricks import sliding_window_view
        win = sliding_window_view(big, w)
        h = head - head.mean()
        wc = win - win.mean(axis=1, keepdims=True)
        den = np.sqrt((wc * wc).sum(axis=1) * (h * h).sum())
        c = np.where(den > 0, wc @ h / np.where(den > 0, den, 1), 0.0)
        k = int(np.argmax(c))
        if c[k] > best:
            best, best_o = float(c[k]), k
    for o in range(max(0, full), len(big) - minw + 1):   # fin de `big` : chevauchement plus court que la fenêtre
        n = len(big) - o
        c = _corr(big[o:], small[:n])
        if c > best and small[:n].std() >= 2.0:
            best, best_o = c, o
    if best_o is None:
        return None
    n = min(len(small), len(big) - best_o)               # vérification sur tout le passage commun
    a, b = big[best_o:best_o + n], small[:n]
    if _corr(a, b) < MATCH_CORR - 0.05 or np.median(np.abs(a - b)) > 3.0:
        return None
    return best_o / ENV_RATE


def remove_overlaps(items: list[dict], keep_first: bool = False) -> tuple[list[dict], list[dict]]:
    """Retire les passages en double entre clips déposés. Chaque item reçoit `trim` (s coupées au début) et
    `duration` (durée gardée). Renvoie (items gardés, notes [{name, kind: "cut"|"dup", seconds, of}]).
    `keep_first` : le 1er item (vidéo d'un montage existant) n'est jamais coupé ni retiré."""
    envs = [sound_envelope(it["path"]) if it.get("audio") else None for it in items]
    kept: list[int] = []
    notes: list[dict] = []
    name = lambda it: os.path.splitext(os.path.basename(it["path"]))[0]
    for j, it in enumerate(items):
        it.setdefault("trim", 0.0)
        drop = False
        for i in reversed(kept):
            a, ea, eb = items[i], envs[i], envs[j]
            if ea is None or eb is None:
                continue
            a_end = a["trim"] + a["duration"]                # fin gardée du clip i (dans le fichier i)
            o = find_start_in(ea[:int(a_end * ENV_RATE)], eb)
            if o is not None and o + MIN_OVERLAP <= a_end:
                over = a_end - o                              # secondes du début de j déjà dans i
                if over >= it["duration"] - MIN_OVERLAP:
                    drop = True
                    notes.append({"name": name(it), "kind": "dup", "seconds": round(it["duration"], 1), "of": name(a)})
                else:
                    it["trim"] = round(over, 2)
                    it["duration"] = round(it["duration"] - over, 3)
                    notes.append({"name": name(it), "kind": "cut", "seconds": round(over, 1), "of": name(a)})
                break
            if keep_first and i == 0:
                continue
            p = find_start_in(eb, ea[int(a["trim"] * ENV_RATE):int(a_end * ENV_RATE)])
            if p is not None and p + a["duration"] <= len(eb) / ENV_RATE + 0.2:
                # le clip i est tout entier dans j (j est plus long) : i laissé de côté, j gardé
                kept.remove(i)
                notes.append({"name": name(a), "kind": "dup", "seconds": round(a["duration"], 1), "of": name(it)})
                break
        if not drop:
            kept.append(j)
    return [items[k] for k in kept], notes


COPY_VIDEO = ("h264", "hevc")
COPY_AUDIO = ("aac",)


def same_format(items: list[dict]) -> bool:
    """Clips collables tels quels (sans réencoder, quelques secondes au lieu de minutes) : même codec, même taille
    (1920×1080, celle que l'analyse connaît), même fréquence d'images, même son — c'est le cas des clips Medal
    enregistrés avec les mêmes réglages."""
    if not items or any(not it.get("audio") or not it.get("format") or it.get("trim") for it in items):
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
        cmd += [*(["-ss", f"{it['trim']:.3f}"] if it.get("trim") else []), "-i", it["path"]]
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


from .ffrun import STALL_SECONDS, run_with_progress  # noqa: F401  (garde-fou FFmpeg)


BATCH = 20              # clips réencodés ensemble au plus (voir _encode)


def _encode(items: list[dict], tmp: str, encoder: str, total: float, report) -> tuple[bool, str]:
    """Réencode les clips dans `tmp`, par paquets de BATCH (Sky 09/12) : au-delà de ~85 clips la commande FFmpeg
    dépassait la longueur permise par Windows, et chaque clip ouvert en même temps coûte ~20 Mo de mémoire.
    Chaque paquet donne un morceau ; les morceaux (mêmes réglages) sont ensuite collés sans réencoder."""
    groups = [items[i:i + BATCH] for i in range(0, len(items), BATCH)]
    msg = f"Assemblage de {len(items)} clip(s)"
    if len(groups) == 1:
        rc, err = run_with_progress(assemble_cmd(items, tmp, encoder), total,
                                    lambda t: report(min(0.99, t / total), msg))
        return rc == 0, err
    chunks, before = [], 0.0
    try:
        for k, g in enumerate(groups):
            chunk = f"{tmp}.lot{k}.mp4"
            chunks.append(chunk)
            rc, err = run_with_progress(assemble_cmd(g, chunk, encoder), total,
                                        lambda t, b=before: report(min(0.98, (b + t) / total), msg))
            if rc != 0:
                return False, err
            before += sum(it["duration"] for it in g)
        lots = [{"path": c, "duration": sum(it["duration"] for it in g)} for c, g in zip(chunks, groups)]
        if not _concat_copy(lots, tmp):
            return False, "collage des morceaux impossible"
        return True, ""
    finally:
        for c in chunks:
            try:
                os.remove(c)
            except OSError:
                pass


def assemble(files: list[str], out: str, progress=None, keep_first: bool = False) -> dict:
    """Met les clips bout à bout dans `out`. Renvoie {video, parts: [{file, name, start, end}], skipped: [fichiers],
    overlaps: [notes de remove_overlaps]}. `parts` : où chaque clip déposé se trouve dans la vidéo de travail (s).
    `keep_first` : le 1er fichier est la vidéo d'un montage existant (ajout de clips), jamais coupée."""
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
    overlaps = []
    if len(items) > 1:
        report(0.0, "Recherche des passages en double")
        items, overlaps = remove_overlaps(items, keep_first)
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
        return {"video": os.path.abspath(out), "parts": parts, "skipped": skipped, "method": "copy", "overlaps": overlaps}
    enc = detect_encoder()
    for attempt in (enc, "libx264") if enc != "libx264" else ("libx264",):
        ok, err = _encode(items, tmp, attempt, total, report)
        if ok:
            break
    else:
        raise RuntimeError(f"Assemblage des clips impossible : {err.strip()[-400:]}")
    os.replace(tmp, out)
    report(1.0, "Clips assemblés")
    return {"video": os.path.abspath(out), "parts": parts, "skipped": skipped, "method": "encode", "overlaps": overlaps}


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
