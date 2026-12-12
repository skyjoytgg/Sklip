"""Montage à partir de clips déposés (Medal ou autres) — Sky 07/12."""
import json
import os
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


def test_pas_de_faux_ace_a_cheval_sur_deux_clips():
    """Sky 08/12 : deux clips de parties différentes au même score (9-8) → 2 + 3 kills comptés comme un ace."""
    from sklip_engine.rounds import Round, group_kills
    rounds = [Round(game=0, number=18, start=0, end=60)]          # même score lu dans les deux clips
    kills = [10, 14, 35, 40, 44]
    live = group_kills(kills, rounds)
    assert [m.type for m in live] == ["ace"]                      # dans un live, c'est bien le même round
    clips = group_kills(kills, rounds, cuts=[30.0])
    assert [(m.type, m.meta.get("count")) for m in clips] == [("multikill", 2), ("multikill", 3)]


def _clip_with_sound(tmp_path, name, wav, start, dur):
    """Clip vidéo dont le son est le passage [start, start+dur] d'un même enregistrement (comme Medal)."""
    out = str(tmp_path / f"{name}.mp4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc=s=640x360:d={dur}:r=30",
                    "-ss", str(start), "-t", str(dur), "-i", wav, "-c:v", "libx264", "-preset", "ultrafast",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", out], check=True)
    return out


@pytest.fixture
def partie(tmp_path):
    """40 s de « son de partie » : bruit dont le volume change sans arrêt (tirs, pas, voix…)."""
    import wave
    rng = np.random.default_rng(7)
    rate = 48000
    env = np.repeat(10 ** (rng.uniform(-40, 0, 40 * 20) / 20), rate // 20)
    x = (rng.standard_normal(len(env)) * env * 0.5 * 32767).astype(np.int16)
    path = str(tmp_path / "partie.wav")
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(x.tobytes())
    return path


def test_clips_qui_se_chevauchent(tmp_path, partie):
    """Sky 08/12 : deux clips Medal pris l'un après l'autre contiennent le même passage → gardé une seule fois."""
    from sklip_engine.compil import remove_overlaps
    a = _clip_with_sound(tmp_path, "clip 1", partie, 0, 20)
    b = _clip_with_sound(tmp_path, "clip 2", partie, 12, 20)      # ses 8 premières secondes sont dans clip 1
    c = _clip_with_sound(tmp_path, "clip 3", partie, 4, 10)       # tout entier dans clip 1
    items = [{"path": p, **clip_info(p)} for p in (a, b, c)]
    kept, notes = remove_overlaps(items)
    assert [os.path.basename(k["path"]) for k in kept] == ["clip 1.mp4", "clip 2.mp4"]
    assert kept[1]["trim"] == pytest.approx(8, abs=0.1)
    assert [(n["name"], n["kind"]) for n in notes] == [("clip 2", "cut"), ("clip 3", "dup")]
    r = assemble([a, b, c], str(tmp_path / "w" / "sans-double.mp4"))
    assert r["method"] == "encode"
    assert [p["name"] for p in r["parts"]] == ["clip 1", "clip 2"]
    assert r["parts"][1]["end"] - r["parts"][1]["start"] == pytest.approx(12, abs=0.1)
    assert clip_info(r["video"])["duration"] == pytest.approx(32, abs=0.2)


def test_clips_differents_pas_touches(tmp_path, partie):
    from sklip_engine.compil import remove_overlaps
    a = _clip_with_sound(tmp_path, "a", partie, 0, 15)
    b = _clip_with_sound(tmp_path, "b", partie, 20, 15)
    kept, notes = remove_overlaps([{"path": p, **clip_info(p)} for p in (a, b)])
    assert len(kept) == 2 and not notes and all(k["trim"] == 0 for k in kept)


def test_clip_plus_long_qui_contient_le_precedent(tmp_path, partie):
    """Le 2e clip (plus long) contient tout le 1er : on garde le long. Sauf la vidéo d'un montage existant."""
    from sklip_engine.compil import remove_overlaps
    a = _clip_with_sound(tmp_path, "court", partie, 10, 10)
    b = _clip_with_sound(tmp_path, "long", partie, 5, 30)
    kept, notes = remove_overlaps([{"path": p, **clip_info(p)} for p in (a, b)])
    assert [os.path.basename(k["path"]) for k in kept] == ["long.mp4"] and notes[0]["of"] == "long"
    kept, _ = remove_overlaps([{"path": p, **clip_info(p)} for p in (a, b)], keep_first=True)
    assert len(kept) == 2


def test_clip_abime_ne_bloque_pas_l_assemblage():
    """Sky 09/12 : analyse d'un pote bloquée à 5 % (« environ 44 h ») — un clip abîmé fait écrire des milliers de
    lignes d'erreur à FFmpeg ; lues seulement à la fin, elles remplissaient le tuyau et FFmpeg attendait pour toujours."""
    import sys
    from sklip_engine.compil import run_with_progress
    script = ("import sys\n"
              "for i in range(20000): sys.stderr.write('[h264] Invalid NAL unit size\\n')\n"
              "print('out_time_us=2000000', flush=True)\n")
    seen = []
    rc, err = run_with_progress([sys.executable, "-c", script], 2, seen.append, stall=20)
    assert rc == 0 and seen == [2.0] and "Invalid NAL" in err


def test_ffmpeg_qui_n_avance_plus_est_arrete():
    import sys
    import time
    from sklip_engine.compil import run_with_progress
    seen = []
    t = time.monotonic()
    rc, err = run_with_progress([sys.executable, "-c", "print('out_time_us=1000000', flush=True); import time; time.sleep(60)"],
                                10, seen.append, stall=1.5)
    assert rc != 0 and "n'avançait plus" in err and seen == [1.0]
    assert time.monotonic() - t < 15


def test_beaucoup_de_clips_assembles_par_paquets(tmp_path, monkeypatch):
    """Sky 09/12 : au-delà de ~85 clips, la commande FFmpeg était trop longue pour Windows → paquets de BATCH clips."""
    import sklip_engine.compil as C
    monkeypatch.setattr(C, "BATCH", 2)
    files = [_video(tmp_path / f"c{k}.mp4", "640x360", 1.5, 30) for k in range(5)]
    r = assemble(files, str(tmp_path / "w" / "lots.mp4"))
    assert r["method"] == "encode" and len(r["parts"]) == 5
    assert clip_info(r["video"])["duration"] == pytest.approx(7.5, abs=0.2)
    assert sorted(os.listdir(tmp_path / "w")) == ["lots.mp4"]          # morceaux intermédiaires enlevés


def test_export_ffmpeg_avec_garde_fou(tmp_path):
    """Exports (render.py) : même garde-fou que l'assemblage, et le résultat se lit comme subprocess.run."""
    from sklip_engine.ffrun import run_guarded
    ok = run_guarded(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=320x240:d=1", str(tmp_path / "a.mp4")])
    assert ok.returncode == 0 and (tmp_path / "a.mp4").exists()
    bad = run_guarded(["ffmpeg", "-v", "error", "-y", "-i", str(tmp_path / "absent.mp4"), str(tmp_path / "b.mp4")])
    assert bad.returncode != 0 and "absent" in bad.stderr
