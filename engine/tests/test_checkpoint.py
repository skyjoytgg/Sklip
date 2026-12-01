"""Points de sauvegarde de l'analyse (Sky 30/11 : savoir où ça s'est arrêté, garder ce qui est fait, sauter ce qui plante)."""
import json

from sklip_engine.checkpoint import MAX_TRIES, Checkpoint, TranscriptCache


def test_etape_bloquee_deux_fois_est_sautee_a_la_reprise(tmp_path):
    for essai in range(MAX_TRIES):                 # Sklip fermé / bloqué pendant « vocal », deux fois
        ck = Checkpoint(str(tmp_path), "0.1.23")
        if essai:
            assert ck.interrupted == "vocal"       # l'appli peut dire « arrêtée à : Vocal du jeu »
        assert ck.begin("vocal") is True
    ck = Checkpoint(str(tmp_path), "0.1.23")
    ran = []
    assert ck.run("vocal", lambda: ran.append(1), default="sans") == "sans"
    assert ran == []                               # pas relancée
    assert ck.skipped() == [{"step": "vocal", "label": "Vocal du jeu : qui parle", "reason": f"bloquée {MAX_TRIES} fois"}]
    assert ck.run("discord", lambda: "ok") == "ok"  # les autres étapes continuent


def test_etape_qui_plante_est_sautee_tout_de_suite_avec_l_erreur(tmp_path):
    ck = Checkpoint(str(tmp_path), "0.1.23")

    def boom():
        raise RuntimeError("Library cublas64_12.dll is not found")
    assert ck.run("chatread", boom, default=None) is None
    data = json.loads((tmp_path / "etapes.json").read_text(encoding="utf-8"))
    assert "cublas64_12.dll" in data["errors"]["chatread"]
    assert data["current"] is None
    assert Checkpoint(str(tmp_path), "0.1.23").should_skip("chatread")      # pas réessayée à la reprise…
    assert not Checkpoint(str(tmp_path), "0.1.24").should_skip("chatread")  # … sauf avec une nouvelle version


def test_etape_reussie_efface_ses_essais(tmp_path):
    ck = Checkpoint(str(tmp_path), "v")
    ck.mark("image")
    assert Checkpoint(str(tmp_path), "v").interrupted == "image"
    ck = Checkpoint(str(tmp_path), "v")
    ck.mark("image")
    ck.end("image")
    assert ck.run("focus", lambda: 3) == 3
    ck.finish()
    again = Checkpoint(str(tmp_path), "v")
    assert again.interrupted is None and again.d["attempts"] == {} and again.skipped() == []


def test_transcriptions_gardees_passage_par_passage(tmp_path):
    calls = []

    def whisper(a, b):
        calls.append((a, b))
        return [{"start": a, "end": b, "text": "gg"}]
    t = TranscriptCache(str(tmp_path)).wrap("game", whisper)
    t(10, 20)
    t(30, 40)
    t(10, 20)
    assert calls == [(10, 20), (30, 40)]
    t2 = TranscriptCache(str(tmp_path)).wrap("game", whisper)   # reprise après une interruption
    assert t2(30, 40) == [{"start": 30, "end": 40, "text": "gg"}]
    assert calls == [(10, 20), (30, 40)]                         # pas réécouté
    TranscriptCache(str(tmp_path)).wrap("discord", whisper)(30, 40)
    assert len(calls) == 3                                       # autre piste : autre passage
