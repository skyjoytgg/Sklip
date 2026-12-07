"""Montage à partir de clips déposés (Medal ou autres) — Sky 07/12."""
import json
import subprocess

import numpy as np
import pytest

from sklip_engine.compil import BEST_MIN, assemble, assemble_cmd, clip_info, pick_clips
from sklip_engine.kill_detect import Scan, find_kills
from sklip_engine.moments import THEMES, Moment


def _video(path, size="640x360", dur=2, rate=30, audio=True):
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc=s={size}:d={dur}:r={rate}"]
    if audio:
        cmd += ["-f", "lavfi", "-i", f"sine=f=440:d={dur}"]
    cmd += ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", *(["-c:a", "aac"] if audio else []),
            "-shortest", str(path)]
    subprocess.run(cmd, check=True)
    return str(path)


def test_theme_mes_clips():
    assert THEMES["compil"]["label"] == "Mes clips"
    assert "multikill" in THEMES["compil"]["types"] and "laugh" in THEMES["compil"]["types"]


def test_commande_assemblage_tailles_et_son_differents():
    cmd = assemble_cmd([{"path": "a.mp4", "duration": 30, "audio": True},
                        {"path": "b.mp4", "duration": 12.5, "audio": False}], "out.mp4", "libx264")
    graph = cmd[cmd.index("-filter_complex") + 1]
    assert graph.count("scale=1920:1080:force_original_aspect_ratio=decrease") == 2   # même taille, bandes noires
    assert "anullsrc" in graph and "atrim=duration=12.500" in graph                    # clip sans son : silence
    assert "concat=n=2:v=1:a=1" in graph
    assert cmd[-1] == "out.mp4"


def test_assemblage_reel(tmp_path):
    a = _video(tmp_path / "medal 1.mp4", "1280x720", 2, 30)
    b = _video(tmp_path / "medal 2.mp4", "1920x1080", 1.5, 60, audio=False)
    (tmp_path / "pas une video.txt").write_text("x")
    r = assemble([a, str(tmp_path / "pas une video.txt"), b], str(tmp_path / "work" / "clips.mp4"))
    assert [p["name"] for p in r["parts"]] == ["medal 1", "medal 2"]
    assert r["parts"][0]["start"] == 0 and r["parts"][1]["start"] == pytest.approx(r["parts"][0]["end"])
    assert r["skipped"] == [str(tmp_path / "pas une video.txt")]
    info = clip_info(r["video"])
    assert (info["width"], info["height"], info["audio"]) == (1920, 1080, True)
    assert info["duration"] == pytest.approx(3.5, abs=0.15)
    with pytest.raises(ValueError):
        assemble([str(tmp_path / "pas une video.txt")], str(tmp_path / "w2.mp4"))


def test_meilleur_passage_ou_clip_entier():
    parts = [{"start": 0, "end": 30}, {"start": 30, "end": 60}, {"start": 60, "end": 70}]
    ms = [Moment("multikill", 24.5, None, {"count": 4, "kills": [12, 14.75, 19.25, 24.5], "t_start": 12}),
          Moment("kill", 31, None, {}), Moment("laugh", 50, None, {"t_start": 49})]
    best = pick_clips(ms, parts, best=True)
    assert len(best) == 3
    assert all(a["start"] <= c.start < c.end <= a["end"] for c, a in zip(best, parts))   # jamais hors de son clip
    assert best[0].start > 0 and best[0].end <= 30 and [m.type for m in best[0].moments] == ["multikill"]
    assert best[1].end - best[1].start >= BEST_MIN
    assert (best[2].start, best[2].end, best[2].moments) == (60, 70, [])                 # rien repéré : entier
    whole = pick_clips(ms, parts, best=False)
    assert [(c.start, c.end) for c in whole] == [(0, 30), (30, 60), (60, 70)]
    assert [len(c.moments) for c in whole] == [1, 2, 0]


def test_ecran_de_choix_d_agent_n_efface_pas_les_kills_du_clip_d_avant():
    """Sky 07/12 : 2 kills sur 3 perdus à la fin d'un clip, suivi d'un clip avec un long « emblème »."""
    fps = 4.0
    t = np.arange(0, 85, 1 / fps)
    banner = np.zeros_like(t)
    for k in (40.5, 49.75):
        banner[(t >= k) & (t < k + 2)] = 120
    banner[t >= 60] = 30                       # 25 s d'affilée : écran de choix d'agent (pas un kill)
    scan = Scan(fps, t, banner, np.zeros_like(t))
    assert [e.t for e in find_kills(scan)] == [40.5]          # dans un live : écartés près de cet écran
    scan.cuts = [30.0, 60.0]
    assert [e.t for e in find_kills(scan)] == [40.5, 49.75]   # clips différents : gardés


def test_session_compil_garde_ses_clips(tmp_path):
    """retarget du thème « Mes clips » : un morceau par clip déposé (pas les règles d'un live)."""
    from sklip_engine.analyze import retarget
    session = {"video": "x.mp4", "duration": 60, "moments": [{"type": "kill", "t": 40, "meta": {}}],
               "clips": {"compil": []}, "themes": ["compil"], "parts": [{"start": 0, "end": 30}, {"start": 30, "end": 60}],
               "compil_best": False, "segments": []}
    (tmp_path / ".sklip").mkdir()
    (tmp_path / "session.json").write_text(json.dumps(session), encoding="utf-8")
    s = retarget(str(tmp_path), "compil", 60)
    assert [(c["start"], c["end"]) for c in s["clips"]["compil"]] == [(0, 30), (30, 60)]


def test_clips_au_meme_format_colles_sans_reencoder(tmp_path):
    """Clips Medal enregistrés avec les mêmes réglages : collés tels quels (quelques secondes au lieu de minutes)."""
    from sklip_engine.compil import same_format
    a = _video(tmp_path / "medal'1.mp4", "1920x1080", 2, 60)      # apostrophe dans le nom : liste FFmpeg échappée
    b = _video(tmp_path / "medal 2.mp4", "1920x1080", 1.5, 60)
    r = assemble([a, b], str(tmp_path / "w" / "copie.mp4"))
    assert r["method"] == "copy"
    assert clip_info(r["video"])["duration"] == pytest.approx(3.5, abs=0.15)
    assert not list((tmp_path / "w").glob("*.txt"))                # liste temporaire enlevée
    c = _video(tmp_path / "petit.mp4", "1280x720", 2, 60)
    assert not same_format([clip_info(a), clip_info(c)])           # tailles différentes : réencodé
    assert assemble([a, c], str(tmp_path / "w" / "mix.mp4"))["method"] == "encode"
    assert not same_format([{**clip_info(a), "audio": False}])     # sans son : réencodé (silence ajouté)
