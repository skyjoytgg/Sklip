"""Montage TikTok (Sky 07/12) : styles de sous-titres, titre accroche, bruitages, zoom rythmé, rythme des rires."""
import subprocess
import wave

import numpy as np

from sklip_engine import sfx
from sklip_engine.overlays import Word, build_ass, hook_events, overlay_events, subtitle_events
from sklip_engine.render import effects_filter
from sklip_engine.voice import HOP, rhythm

WORDS = [Word(0.0, 0.3, "oh"), Word(0.3, 0.6, "non"), Word(0.6, 1.0, "regarde")]


def test_style_surligne_bloc_violet_sur_le_mot_dit():
    ev = subtitle_events(WORDS, 5, "surligne")
    assert len(ev) == 3
    assert "\\bord16" in ev[1] and ev[1].index("\\bord16") < ev[1].index("NON")
    assert "OH" in ev[1] and "REGARDE" in ev[1]          # la phrase entière reste à l'écran


def test_style_un_mot_a_la_fois_couleurs_alternees():
    ev = subtitle_events(WORDS, 5, "mot")
    assert [e.split(",,")[-1].split("}")[-1] for e in ev] == ["OH", "NON", "REGARDE"]
    assert all(",Word," in e for e in ev)
    assert ev[0] != ev[1].replace("NON", "OH")            # blanc puis jaune


def test_style_inconnu_ou_absent_classique():
    a = build_ass("9x16", 5, WORDS, texts={})
    b = build_ass("9x16", 5, WORDS, texts={"subStyle": "nimporte"})
    assert a == b and "\\bord16" not in a


def test_titre_accroche():
    assert hook_events(None, 3) == [] and hook_events({"text": "  ", "start": 0, "end": 2}, 3) == []
    ev = hook_events({"text": "Ace en 6 secondes", "start": 0, "end": 2.5, "first": True}, 1.2)
    assert len(ev) == 1 and "ACE EN 6 SECONDES" in ev[0] and "0:00:01.20" in ev[0] and "\\fscx60" in ev[0]
    assert "\\fscx60" not in hook_events({"text": "x", "start": 0, "end": 1}, 3)[0]   # pas de « pop » sur la suite
    ass = build_ass("9x16", 3, texts={"hookAt": {"text": "Clutch 1v3", "start": 0, "end": 2.5}})
    assert "\\pos(540,640)" in ass and "Style: Hook," in ass   # sur la jonction webcam / jeu, pas sur le visage


def test_bruitages_fabriques(tmp_path):
    for kind in sfx.KINDS:
        p = sfx.sound_file(kind, str(tmp_path))
        with wave.open(p) as w:
            assert w.getnchannels() == 2 and w.getframerate() == 48000
            assert 0.3 < w.getnframes() / 48000 < 1
            x = np.frombuffer(w.readframes(w.getnframes()), "<i2")
        assert np.abs(x).max() > 20000                     # pas un fichier muet
        assert sfx.sound_file(kind, str(tmp_path)) == p    # gardé, pas refait


def test_zoom_rythme_dans_le_filtre_et_accepte_par_ffmpeg():
    f = effects_filter([{"type": "punchin", "start": 1, "end": 3, "power": 2}], 1080, 1280)
    assert "*0.1*" in f          # puissance 2 sur 3
    r = subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=gray:s=1080x1280:d=4:r=30",
                        "-vf", f, "-f", "null", "-"], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr


def test_rythme_un_son_continu_n_est_pas_un_rire():
    t = np.arange(int(2 / HOP)) * HOP
    assert rhythm(-20 + 10 * t)[0] == 0                    # pente : maximum au bord, pas de « ha-ha »
    strength, period = rhythm(-20 + 10 * np.sin(2 * np.pi * t / 0.22))
    assert strength > 0.5 and abs(period - 0.22) < 0.03


def test_titre_accroche_sans_emoji():
    ev = hook_events({"text": "Ace 🔥 de fou 😱", "start": 0, "end": 2}, 3)
    assert ev[0].endswith("ACE DE FOU")
    assert hook_events({"text": "🔥🔥", "start": 0, "end": 2}, 3) == []


def test_gros_textes_jamais_l_un_sur_l_autre():
    moments = [{"type": "kill", "t": 10.0}, {"type": "clutch", "t": 10.6, "meta": {"situation": "1v2"}},
               {"type": "kill", "t": 10.6}]
    ev = overlay_events(moments, 0, 20, {"enabled": True})
    spans = sorted((e.split(",")[1], e.split(",")[2]) for e in ev)
    assert len(spans) >= 2
    for (a0, a1), (b0, b1) in zip(spans, spans[1:]):
        assert a1 <= b0


def test_4_pas_de_compteur_sous_le_titre_accroche():
    moments = [{"type": "kill", "t": 1.0}, {"type": "kill", "t": 2.2}, {"type": "kill", "t": 5.0}]
    hook = {"text": "3 kills en 4 secondes", "start": 0, "end": 2.5}
    ass = build_ass("9x16", 8, moments=moments, texts={"enabled": True, "hookAt": hook})
    kills = [l for l in ass.splitlines() if ",Kills," in l]
    assert all(l.split(",")[1] >= "0:00:02.50" for l in kills)
    assert any("3 KILLS" in l for l in kills)
    assert len(kills) == 2                       # le 1er kill (fini avant la fin du titre) disparaît, le 2e est décalé


def test_5_sous_titres_enleves_pendant_une_replique():
    from sklip_engine.render import _muted
    words = [Word(0.5, 0.8, "oh"), Word(2.0, 2.3, "non"), Word(4.0, 4.3, "go")]
    assert [w.text for w in _muted(words, [[1.8, 3.0]])] == ["oh", "go"]
    assert _muted(words, []) == words


def test_8_jeu_baisse_sous_le_boum():
    from sklip_engine.render import impact_duck
    assert impact_duck([{"kind": "whoosh", "t": 0}], 5) is None
    f = impact_duck([{"kind": "impact", "t": 2.0}], 5)
    assert "between(t,2.000,2.450)" in f and "0.5" in f


def test_6_activite_discord_en_cache(tmp_path):
    import json
    from sklip_engine.analyze import _discord_activity, discord_speech
    wav = tmp_path / "discord.wav"
    t = np.arange(48000 * 6) / 48000
    voice = np.sin(2 * np.pi * 180 * t) * (1 + 0.5 * np.sin(2 * np.pi * 5 * t)) * ((t > 2) & (t < 4)) * 0.3
    with wave.open(str(wav), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(48000)
        w.writeframes((voice * 32000).astype("<i2").tobytes())
    assert _discord_activity(str(tmp_path), {}) == []
    spans = _discord_activity(str(tmp_path), {"discord": {"path": str(wav), "offset": 10.0}})
    assert json.loads((tmp_path / "discord_speech.json").read_text()) == spans
    assert discord_speech(str(tmp_path)) == spans
    for a, b in spans:
        assert 11.5 < a and b < 14.6


def test_4_transcription_groupee_pour_les_clips_voisins(monkeypatch):
    from sklip_engine import render
    from sklip_engine.render import MontageSpec, RenderClip
    calls = []

    def fake(spec, a, b):
        calls.append((a, b))
        return [Word(t - a, t - a + 0.3, f"m{t}") for t in (101.0, 104.0, 111.0, 300.5)]
    monkeypatch.setattr(render, "_transcribe_range", fake)
    clips = [RenderClip(100, 105), RenderClip(110, 115), RenderClip(300, 302), RenderClip(500, 501, words=[])]
    spec = MontageSpec(video="x", output="y", clips=clips, subtitles=True)
    render._prefetch_words(spec)
    assert calls == [(100, 115)]                         # 100-105 et 110-115 ensemble ; 300 seul : plus tard
    assert [w.text for w in clips[0].words] == ["m101.0", "m104.0"] and clips[0].words[0].start == 1.0
    assert [w.text for w in clips[1].words] == ["m111.0"] and clips[1].words[0].start == 1.0
    assert clips[2].words is None and clips[3].words == []


def test_commande_sfx():
    from sklip_engine.__main__ import cmd_sfx
    files = cmd_sfx({})
    assert set(files) == {"whoosh", "impact"}
