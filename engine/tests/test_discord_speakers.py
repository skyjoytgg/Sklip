"""Bot Discord Sklip : qui parle quand (speakers.json) → la phrase Discord est donnée au bon pote."""
import json

from sklip_engine.voicechat import attach_discord, load_speakers, speaker_of


def test_load_speakers_temps_de_la_video(tmp_path):
    (tmp_path / "capture.json").write_text(json.dumps({"started_at": 1000.0, "tracks": {}}))
    (tmp_path / "speakers.json").write_text(json.dumps({"spans": [
        {"id": "42", "name": "Bom", "user": "bom_77", "start": 1010.0, "end": 1012.5},
        {"id": "7", "name": "", "start": 1020.0, "end": 1021.0},          # sans nom : ignoré
        {"id": "8", "name": "Lia", "start": 1030.0, "end": 1029.0}]}))    # fin avant début : ignoré
    track = {"path": str(tmp_path / "discord.wav"), "offset": 3.0}
    assert load_speakers(track) == [{"start": 13.0, "end": 15.5, "name": "Bom", "id": "42", "user": "bom_77"}]
    assert load_speakers({"path": str(tmp_path / "rien" / "discord.wav")}) == []
    assert load_speakers(None) == []


def test_speaker_of_choisit_qui_parle_le_plus():
    sp = [{"start": 10.0, "end": 11.0, "name": "Bom", "id": "1"}, {"start": 11.0, "end": 14.0, "name": "Lia", "id": "2"}]
    assert speaker_of({"start": 10.5, "end": 13.5}, sp)["name"] == "Lia"
    assert speaker_of({"start": 30.0, "end": 32.0}, sp) is None
    # Personne ne couvre 30 % de la phrase : pas de devinette.
    assert speaker_of({"start": 15.0, "end": 25.0}, [{"start": 14.0, "end": 15.0, "name": "Lia", "id": "2"}]) is None


def test_attach_discord_avec_speakers():
    words = [{"start": 10.0, "end": 10.3, "text": "vas-y"}, {"start": 10.4, "end": 11.2, "text": "go"}]
    clips = [{"start": 5.0, "end": 20.0}]
    attach_discord(clips, lambda a, b: words, speakers=[{"start": 9.9, "end": 11.0, "name": "Bom", "id": "42", "user": "bom_77"}])
    v = clips[0]["voices"][0]
    assert v["speaker"] == "Bom" and v["speaker_id"] == "42" and v["speaker_user"] == "bom_77" and v["agent"] is None


def test_phrase_coupee_quand_la_personne_change():
    """« T'es où ? » (Bom) puis « B site » (Lia) sans silence : deux phrases, chacune à la bonne personne."""
    words = [{"start": 10.0, "end": 10.3, "text": "t'es"}, {"start": 10.35, "end": 10.7, "text": "où"},
             {"start": 11.3, "end": 11.6, "text": "B"}, {"start": 11.65, "end": 12.0, "text": "site"}]
    speakers = [{"start": 9.9, "end": 10.8, "name": "Bom", "id": "1"}, {"start": 11.2, "end": 12.1, "name": "Lia", "id": "2"}]
    clips = [{"start": 5.0, "end": 20.0}]
    attach_discord(clips, lambda a, b: words, speakers=speakers)
    v = clips[0]["voices"]
    assert [(x["text"], x["speaker"]) for x in v] == [("t'es où", "Bom"), ("B site", "Lia")]
    # Sans le bot : une seule phrase, comme avant.
    clips = [{"start": 5.0, "end": 20.0}]
    attach_discord(clips, lambda a, b: words)
    assert [x["text"] for x in clips[0]["voices"]] == ["t'es où B site"]
