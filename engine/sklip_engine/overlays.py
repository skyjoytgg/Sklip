"""Sous-titres style TikTok (mot par mot) et textes à l'écran (« ACE », compteur de kills, pseudo).

Tout est écrit dans un fichier ASS par clip, puis incrusté par FFmpeg (filtre `ass`, police fournie).
"""
from __future__ import annotations

import os
from dataclasses import dataclass

FONTS_DIR = os.path.join(os.path.dirname(__file__), "fonts")
FONT = "Montserrat"

# Couleurs ASS : &HAABBGGRR
WHITE = "&H00FFFFFF"
HIGHLIGHT = "&H0000D7FF"    # jaune doré (mot prononcé)
VIOLET = "&H00FF4691"       # #9146FF
BLACK = "&H00000000"
GOLD = "&H0000C4FF"         # #FFC400
YELLOW = "&H004DE1FF"       # #FFE14D

# Styles de sous-titres (Sky 07/12 : « le style n'est pas joli ») : choisis dans l'éditeur (texts.subStyle).
# classique : 2-3 mots, le mot prononcé en jaune ; surligne : le mot prononcé dans un bloc violet ;
# mot : un seul gros mot à la fois qui « pop », un sur deux en jaune.
SUB_STYLES = ("classique", "surligne", "mot")


@dataclass
class Word:
    start: float   # secondes, relatives au début du clip
    end: float
    text: str


def ass_time(t: float) -> str:
    t = max(0.0, t)
    cs = int(round(t * 100))
    h, cs = divmod(cs, 360000)
    m, cs = divmod(cs, 6000)
    s, cs = divmod(cs, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _esc(text: str) -> str:
    return text.replace("\\", "\\\\").replace("{", "(").replace("}", ")").replace("\n", " ")


def group_words(words: list[Word], max_words: int = 3, max_gap: float = 0.6, max_chars: int = 22) -> list[list[Word]]:
    """Regroupe les mots en petites phrases affichées ensemble (2–3 mots, comme sur TikTok)."""
    groups: list[list[Word]] = []
    for w in words:
        if not w.text.strip():
            continue
        g = groups[-1] if groups else None
        if (g and len(g) < max_words and w.start - g[-1].end <= max_gap
                and sum(len(x.text) + 1 for x in g) + len(w.text) <= max_chars
                and not g[-1].text.rstrip().endswith((".", "!", "?"))):
            g.append(w)
        else:
            groups.append([w])
    return groups


def subtitle_events(words: list[Word], duration: float, style: str = "classique") -> list[str]:
    """Une ligne de dialogue par mot : la phrase entière, le mot prononcé en couleur (ou un seul mot, style « mot »)."""
    events = []
    words = merge_punctuation(words)                 # « ça » + « ! » tapés à la main → « ça! »
    if style == "mot":
        shown = [w for w in words if w.text.strip()]
        for i, w in enumerate(shown):
            end = min(shown[i + 1].start if i + 1 < len(shown) else w.end + 0.3, w.end + 0.6, duration)
            if end <= w.start:
                continue
            color = YELLOW if i % 2 else WHITE
            pop = f"{{\\c{color}\\fscx70\\fscy70\\t(0,90,\\fscx112\\fscy112)\\t(90,160,\\fscx100\\fscy100)}}"
            events.append(f"Dialogue: 1,{ass_time(w.start)},{ass_time(end)},Word,,0,0,0,,{pop}{_esc(w.text.strip().upper())}")
        return events
    groups = group_words(words)
    for gi, g in enumerate(groups):
        nxt = groups[gi + 1][0].start if gi + 1 < len(groups) else duration
        for i, w in enumerate(g):
            start = w.start
            end = g[i + 1].start if i + 1 < len(g) else w.end + 0.15
            end = min(end, nxt, duration)            # jamais deux phrases à l'écran en même temps
            if end <= start:
                continue
            parts = []
            for j, x in enumerate(g):
                txt = _esc(x.text.strip().upper())
                if j != i:
                    parts.append(txt)
                elif style == "surligne":                # bloc violet derrière le mot (contour très épais)
                    parts.append(f"{{\\3c{VIOLET}\\bord16\\shad0\\fscx106\\fscy106}}{txt}{{\\3c{BLACK}\\bord7\\shad3\\fscx100\\fscy100}}")
                else:
                    parts.append(f"{{\\c{HIGHLIGHT}\\fscx108\\fscy108}}{txt}{{\\c{WHITE}\\fscx100\\fscy100}}")
            events.append(f"Dialogue: 1,{ass_time(start)},{ass_time(end)},Sub,,0,0,0,,{' '.join(parts)}")
    return events


def _no_overlap(events: list[str]) -> list[str]:
    """Les gros textes (« 2 KILLS », « ACE », « CLUTCH ») sont au même endroit : quand un nouveau arrive, l'ancien
    s'arrête (Sky 07/12 : « les effets se superposent » — pareil pour les textes)."""
    def sec(s: str) -> float:
        h, m, x = s.split(":")
        return int(h) * 3600 + int(m) * 60 + float(x)
    parsed = sorted((sec(e.split(",")[1]), i, e) for i, e in enumerate(events))
    out = []
    for k, (start, _, e) in enumerate(parsed):
        parts = e.split(",", 3)
        end = sec(parts[2])
        if k + 1 < len(parsed):
            end = min(end, parsed[k + 1][0])
        if end - start < 0.15:
            continue
        parts[2] = ass_time(end)
        out.append(",".join(parts))
    return out


def _after(events: list[str], t: float) -> list[str]:
    """Gros textes (« 2 KILLS », « ACE ») décalés après l'instant t (fin du titre accroche) ; le pseudo reste."""
    out = []
    for e in events:
        if ",Kills," not in e and ",Ace," not in e:
            out.append(e)
            continue
        parts = e.split(",", 3)
        h, m, x = parts[1].split(":")
        start = int(h) * 3600 + int(m) * 60 + float(x)
        h, m, x = parts[2].split(":")
        end = int(h) * 3600 + int(m) * 60 + float(x)
        if start >= t:
            out.append(e)
        elif end - t >= 0.6:
            parts[1] = ass_time(t)
            out.append(",".join(parts))
    return out


def overlay_events(moments: list[dict], clip_start: float, duration: float, texts: dict, kill_count_before: int = 0) -> list[str]:
    """Textes à l'écran pour un clip. `moments` : moments du clip (temps du stream)."""
    if not texts or not texts.get("enabled"):
        return []
    ev = []
    pop = "{\\fscx40\\fscy40\\t(0,180,\\fscx115\\fscy115)\\t(180,300,\\fscx100\\fscy100)\\fad(0,250)}"
    kills = kill_count_before
    for m in sorted(moments, key=lambda m: m["t"]):
        t = m["t"] - clip_start
        if t < 0 or t > duration:
            continue
        if m["type"] == "ace" and texts.get("ace", True):
            ev.append(f"Dialogue: 2,{ass_time(t - 0.2)},{ass_time(min(duration, t + 1.6))},Ace,,0,0,0,,{pop}ACE")
        elif m["type"] in ("kill", "multikill") and texts.get("killCounter", True):
            n = int(m.get("meta", {}).get("count", 1)) if m["type"] == "multikill" else 1
            kills = n if m["type"] == "multikill" else kills + 1
            label = f"{kills} KILL" + ("S" if kills > 1 else "")
            knives = [k - clip_start for k in m.get("meta", {}).get("knives", [])]
            if any(abs(k - t) < 0.3 for k in knives):
                label += r"\NAU COUTEAU"                        # le kill du compteur est celui au couteau
            for k in knives:
                if abs(k - t) >= 0.3 and 0 <= k <= duration:
                    ev.append(f"Dialogue: 2,{ass_time(k - 0.1)},{ass_time(min(duration, k + 1.3))},Kills,,0,0,0,,{pop}AU COUTEAU")
            ev.append(f"Dialogue: 2,{ass_time(t - 0.1)},{ass_time(min(duration, t + 1.3))},Kills,,0,0,0,,{pop}{label}")
        elif m["type"] == "clutch" and texts.get("killCounter", True):
            sit = m.get("meta", {}).get("situation", "")
            ev.append(f"Dialogue: 2,{ass_time(t - 0.2)},{ass_time(min(duration, t + 1.6))},Kills,,0,0,0,,{pop}CLUTCH {_esc(sit).upper()}".rstrip())
        elif m["type"] in ("clutch_mate", "ace_mate") and texts.get("mates", True):
            from .youtube import mate_text                    # « CLUTCH DE BOM » : pas le clutch du streamer
            label = _esc(mate_text(m["type"], m.get("meta", {})))
            ev.append(f"Dialogue: 2,{ass_time(t - 0.2)},{ass_time(min(duration, t + 1.6))},Kills,,0,0,0,,{pop}{label}")
    ev = _no_overlap(ev)
    pseudo = (texts.get("pseudo") or "").strip()
    if pseudo:
        ev.append(f"Dialogue: 0,{ass_time(0)},{ass_time(duration)},Pseudo,,0,0,0,,{_esc(pseudo)}")
    return ev


def hook_events(hook: dict | None, duration: float) -> list[str]:
    """Titre accroche (Sky 07/12) : gros texte sur fond violet en haut, les ~2,5 premières secondes du montage.
    hook : {"text", "start", "end", "first"} en secondes dans CE clip (le titre passe sur plusieurs clips courts)."""
    if not hook or not str(hook.get("text") or "").strip():
        return []
    a, b = max(0.0, float(hook.get("start", 0))), min(duration, float(hook.get("end", 0)))
    if b - a < 0.05:
        return []
    pop = "{\\fscx60\\fscy60\\t(0,140,\\fscx106\\fscy106)\\t(140,240,\\fscx100\\fscy100)}" if hook.get("first") else ""
    # Emojis : absents de la police des textes (carré vide à l'export) → enlevés.
    raw = "".join(ch for ch in str(hook["text"]) if ord(ch) < 0x2190 or 0x2E80 <= ord(ch) < 0xE000)
    text = _esc(" ".join(raw.split()).upper())[:60]
    if not text:
        return []
    return [f"Dialogue: 3,{ass_time(a)},{ass_time(b)},Hook,,0,0,0,,{pop}{text}"]


def build_ass(fmt: str, duration: float, words: list[Word] | None = None, moments: list[dict] | None = None,
              clip_start: float = 0.0, texts: dict | None = None) -> str | None:
    """Retourne le contenu ASS du clip, ou None s'il n'y a rien à afficher."""
    texts = texts or {}
    style = texts.get("subStyle") if texts.get("subStyle") in SUB_STYLES else "classique"
    big = overlay_events(moments or [], clip_start, duration, texts)
    hook = texts.get("hookAt")
    if hook and str(hook.get("text") or "").strip():
        big = _after(big, float(hook.get("end", 0)))   # « 3 KILLS » juste sous « 3 KILLS EN 11 SECONDES » : en double
    events = subtitle_events(words or [], duration, style) + big + hook_events(hook, duration)
    if not events:
        return None
    vertical = fmt == "9x16"
    W, H = (1080, 1920) if vertical else (1920, 1080)
    sub_size, sub_margin = (88, 620) if vertical else (64, 90)       # 9:16 : sous la cam, dans le jeu
    styles = [
        f"Style: Sub,{FONT},{sub_size},{WHITE},{WHITE},{BLACK},&H80000000,-1,0,0,0,100,100,0,0,1,{7 if style == 'surligne' else 6},{3 if style == 'surligne' else 2},2,60,60,{sub_margin},1",
        f"Style: Word,{FONT},{150 if vertical else 104},{WHITE},{WHITE},{BLACK},&H90000000,-1,0,0,0,100,100,1,0,1,10,5,2,40,40,{sub_margin},1",
        f"Style: Hook,{FONT},{100 if vertical else 80},{WHITE},{WHITE},{VIOLET},&H00000000,-1,0,0,0,100,100,1,0,3,24,0,8,{60 if vertical else 540},{60 if vertical else 540},{150 if vertical else 70},1",
        f"Style: Ace,{FONT},{190 if vertical else 170},{GOLD},{GOLD},{BLACK},&H80000000,-1,0,0,0,100,100,4,0,1,9,4,5,40,40,0,1",
        f"Style: Kills,{FONT},{110 if vertical else 96},{WHITE},{WHITE},{VIOLET},&H80000000,-1,0,0,0,100,100,2,0,1,8,3,5,40,40,0,1",
        f"Style: Pseudo,{FONT},{44 if vertical else 36},{WHITE},{WHITE},{VIOLET},&H00000000,-1,0,0,0,100,100,1,0,3,12,0,1,40,40,40,1",
    ]
    # Les textes « ACE » / kills : un peu au-dessus du centre de la zone de jeu.
    pos = "{\\pos(%d,%d)}" % (W // 2, int(H * (0.52 if vertical else 0.42)))
    events = [e.replace(",Ace,,0,0,0,,", ",Ace,,0,0,0,," + pos).replace(",Kills,,0,0,0,,", ",Kills,,0,0,0,," + pos)
              for e in events]
    # Titre accroche en 9:16 : sur la jonction webcam / jeu (pas sur le visage), centré sur la ligne.
    if vertical:
        hook_pos = "{\\an5\\pos(%d,%d)}" % (W // 2, 640)
        events = [e.replace(",Hook,,0,0,0,,", ",Hook,,0,0,0,," + hook_pos) for e in events]
    return "\n".join([
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}", "WrapStyle: 0",
        "ScaledBorderAndShadow: yes", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, "
        "Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, "
        "MarginR, MarginV, Encoding",
        *styles, "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        *events, "",
    ])


def ffmpeg_path(p: str) -> str:
    """Échappe un chemin pour un filtre FFmpeg (Windows : C\\:/dossier/fichier.ass)."""
    p = os.path.abspath(p).replace("\\", "/")
    return p.replace(":", "\\:").replace("'", "\\'")


def ass_filter(ass_file: str) -> str:
    return f"ass='{ffmpeg_path(ass_file)}':fontsdir='{ffmpeg_path(FONTS_DIR)}'"


# ---------- Transcription (sous-titres en français) ----------

_model = None


def _whisper(model_size: str):
    """Modèle Whisper sur le PROCESSEUR. Avant : device="auto" → la carte NVIDIA dès qu'il y en a une. Mais Sklip
    n'embarque pas les bibliothèques CUDA (cuBLAS, cuDNN) : chez un pote avec une RTX 5070 Ti, les analyses ne
    finissaient jamais (rapport du 30/11). Le processeur suffit (≈ 20–30 min pour 1 h de live).
    SKLIP_WHISPER_DEVICE=cuda pour essayer la carte graphique quand CUDA est installé à part."""
    from faster_whisper import WhisperModel
    return WhisperModel(model_size, device=os.environ.get("SKLIP_WHISPER_DEVICE", "cpu"), compute_type="int8")


def transcribe(audio_path: str, start: float, end: float, language: str = "fr", model_size: str = "small",
               vad: bool = True) -> list[Word]:
    """Mots prononcés entre `start` et `end` (temps relatifs au clip). Utilise faster-whisper.
    Source conseillée : la piste micro séparée (sinon le son mixé)."""
    global _model
    try:
        from faster_whisper import WhisperModel  # import tardif : modèle lourd, optionnel
    except ImportError as e:
        raise RuntimeError("Sous-titres : faster-whisper n'est pas installé") from e
    import numpy as np
    from .audio_sync import load_audio
    if _model is None:
        _model = _whisper(model_size)
    audio = load_audio(audio_path, rate=16000, start=start, duration=end - start).astype(np.float32)
    return transcribe_audio(audio, language, model_size, vad)


def transcribe_audio(audio, language: str = "fr", model_size: str = "small", vad: bool = True,
                     clips: list[float] | None = None) -> list[Word]:
    """Comme transcribe, sur un signal déjà chargé (16 kHz mono). `clips` = [début, fin, début, fin…] (s) :
    ne transcrire que ces passages, chacun à part (temps des mots : depuis le début du signal)."""
    global _model
    from faster_whisper import WhisperModel
    if _model is None:
        _model = _whisper(model_size)
    extra = {"clip_timestamps": clips, "condition_on_previous_text": False} if clips else {}
    segments, _ = _model.transcribe(audio, language=language, word_timestamps=True, vad_filter=vad, **extra)
    return merge_punctuation([Word(w.start, w.end, w.word.strip()) for s in segments for w in (s.words or [])
                              if w.word.strip()])


def merge_punctuation(words: list[Word]) -> list[Word]:
    """Recolle la ponctuation seule (« ! ») et les élisions (« T » + « 'es ») au mot d'avant : « Oulah! », « T'es »."""
    out: list[Word] = []
    for w in words:
        t = w.text.strip()
        if out and (all(not ch.isalnum() for ch in t) or t[:1] in ("'", "’", "-")):
            prev = out[-1]
            sep = "" if t[:1] in ("'", "’", "-") or t[:1] in ".,!?…" else " "
            out[-1] = Word(prev.start, max(prev.end, w.end), prev.text + sep + t)
        else:
            out.append(Word(w.start, w.end, t))
    return out
