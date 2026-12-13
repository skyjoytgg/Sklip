"""Montage avancé : vitesse, transitions, textes libres (Sky 12/12)."""
import subprocess

import pytest

from sklip_engine import advanced
from sklip_engine.render import MontageSpec, Rect, RenderClip, montage_duration, probe, render_montage


@pytest.fixture(scope="module")
def stream(tmp_path_factory):
    """Deux « scènes » : rouge de 0 à 10 s, bleue ensuite, avec un son."""
    v = tmp_path_factory.mktemp("adv") / "rec.mkv"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=red:s=1280x720:r=30:d=10",
                    "-f", "lavfi", "-i", "color=blue:s=1280x720:r=30:d=10", "-f", "lavfi", "-i", "sine=f=440:d=20",
                    "-filter_complex", "[0][1]concat=n=2[v]", "-map", "[v]", "-map", "2:a", "-c:v", "libx264",
                    "-preset", "ultrafast", "-c:a", "aac", str(v)], check=True)
    return str(v)


def pixel(path, t, x="iw/2", y="ih/2"):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.3f}", "-i", path, "-frames:v", "1", "-vf",
                          f"crop=8:8:{x}:{y},scale=1:1,format=rgb24", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    return tuple(raw[:3])


def render(stream, out, clips, **kw):
    render_montage(MontageSpec(video=stream, output=str(out), fmt="16x9", clips=clips, encoder="libx264",
                               auto_mix=False, **kw))
    return str(out)


def lengths(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=duration", "-of", "csv=p=0", path],
                       capture_output=True, text=True, check=True).stdout.split()
    return [float(x) for x in r]


@pytest.mark.parametrize("speed,final", [(2, 2), (0.5, 8), (0.25, 16), (4, 1)])
def test_vitesse_change_la_duree_image_et_son(stream, tmp_path, speed, final):
    out = render(stream, tmp_path / "v.mp4", [RenderClip(2, 6, layout="game_only", speed=speed)])
    v, a = lengths(out)
    assert v == pytest.approx(final, abs=0.06)
    assert a == pytest.approx(final, abs=0.08)


def test_duree_du_montage_avec_vitesses():
    spec = MontageSpec(video="x", output="y", clips=[RenderClip(0, 4, speed=2), RenderClip(10, 12, speed=0.5), RenderClip(0, 3)])
    assert montage_duration(spec) == pytest.approx(9)


def test_vitesse_absurde_bornee():
    assert advanced.speed_of(RenderClip(0, 1, speed=99)) == 4
    assert advanced.speed_of(RenderClip(0, 1, speed=0)) == 1
    assert advanced.tempo_filter(0.25).count("atempo") == 2


@pytest.mark.parametrize("typ", ["fondu", "noir", "flash", "zoom", "glisse", "flou"])
@pytest.mark.parametrize("speed", [1, 2])
def test_transitions_ne_changent_pas_la_duree(stream, tmp_path, typ, speed):
    tr_in = {"type": typ, "dur": 0.5}
    if typ == "fondu":
        tr_in["tail"] = {"end": 5, "room": 3, "layout": "game_only", "speed": speed}
    out = render(stream, tmp_path / "t.mp4", [
        RenderClip(1, 5, layout="game_only", speed=speed, trans_out=None if typ == "fondu" else {"type": typ, "dur": 0.25}),
        RenderClip(12, 15, layout="game_only", trans_in=tr_in)])
    cut = 4 / speed
    assert lengths(out)[0] == pytest.approx(cut + 3, abs=0.1)
    r, g, b = pixel(out, cut + 0.03)
    if typ == "fondu":
        assert r > 150 and b < 110                     # encore le clip d'avant
        r, g, b = pixel(out, cut + 0.25)
        assert 60 < r < 200 and 60 < b < 200           # les deux mélangés
    elif typ == "noir":
        assert max(r, g, b) < 60
    elif typ == "flash":
        assert min(r, g, b) > 180
    else:
        assert b > 200
    assert pixel(out, cut + 1)[2] > 200 and pixel(out, cut - 0.8 / speed)[0] > 200       # plus loin : image normale


def test_fondu_enchaine_sans_suite_disponible(stream, tmp_path):
    """Clip posé tout à la fin de la vidéo : la dernière image reste figée le temps du fondu."""
    out = render(stream, tmp_path / "f.mp4", [
        RenderClip(17, 19.97, layout="game_only"),
        RenderClip(1, 4, layout="game_only", trans_in={"type": "fondu", "dur": 1.0,
                                                      "tail": {"end": 19.97, "room": 0, "layout": "game_only"}})])
    assert lengths(out)[0] == pytest.approx(5.97, abs=0.1)
    r, _, b = pixel(out, 2.97 + 0.5)
    assert r > 50 and b > 50


def test_fondu_enchaine_9x16_webcam(stream, tmp_path):
    out = str(tmp_path / "w.mp4")
    cam = Rect(0.7, 0.7, 0.2, 0.2)
    render_montage(MontageSpec(video=stream, output=out, cam=cam, encoder="libx264", clips=[
        RenderClip(1, 3), RenderClip(12, 14, trans_in={"type": "fondu", "dur": 0.5, "tail": {
            "end": 3, "room": 2, "layout": "cam_top", "cam": {"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}}})]))
    assert probe(out)["height"] == 1920


@pytest.mark.parametrize("anim", ["fondu", "pop", "monte", "glisse", "sec"])
def test_texte_libre(stream, tmp_path, anim):
    png = tmp_path / "t.png"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=lime:s=400x200", "-frames:v", "1", str(png)], check=True)
    s = {"file": str(png), "start": 1.0, "end": 3.0, "x": 760, "y": 440, "w": 400, "h": 200, "anim": anim, "free": True}
    out = render(stream, tmp_path / "x.mp4", [RenderClip(1, 5, layout="game_only", stickers=[s])])
    green = lambda t: pixel(out, t)[1] > 200
    assert not green(0.8) and green(2.0) and not green(3.2)
    if anim == "pop":                                  # centré et à sa taille une fois posé
        assert pixel(out, 2.0, 775, 455)[1] > 200 and pixel(out, 2.0, 740, 455)[1] < 60


def test_texte_qui_suit_la_vitesse(stream, tmp_path):
    png = tmp_path / "t.png"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=lime:s=400x200", "-frames:v", "1", str(png)], check=True)
    s = {"file": str(png), "start": 2.0, "end": 4.0, "x": 760, "y": 440, "w": 400, "h": 200, "anim": "sec", "free": True}
    out = render(stream, tmp_path / "x.mp4", [RenderClip(1, 5, layout="game_only", stickers=[s], speed=2)])
    assert pixel(out, 0.8)[1] < 60 and pixel(out, 1.2)[1] > 200 and pixel(out, 1.8)[1] > 200


# ── Zooms et cadrages à la main (images clés, Sky 13/12) ─────────────────────────────────────────────────────
@pytest.fixture(scope="module")
def halves(tmp_path_factory):
    """Image coupée en deux : rouge à gauche, bleue à droite (6 s)."""
    v = tmp_path_factory.mktemp("keys") / "halves.mkv"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=red:s=640x720:r=30:d=6",
                    "-f", "lavfi", "-i", "color=blue:s=640x720:r=30:d=6", "-f", "lavfi", "-i", "sine=f=440:d=6",
                    "-filter_complex", "[0][1]hstack[v]", "-map", "[v]", "-map", "2:a", "-c:v", "libx264",
                    "-preset", "ultrafast", "-c:a", "aac", str(v)], check=True)
    return str(v)


ZOOM_LEFT = [{"t": 1, "zoom": 1, "x": 0.5, "y": 0.5}, {"t": 1.5, "zoom": 2, "x": 0.25, "y": 0.5}]


def test_cadrage_par_defaut_ne_fait_rien():
    assert advanced.keyframe_filter([], 1920, 1080) == ""
    assert advanced.keyframe_filter([{"t": 0, "zoom": 1, "x": 0.5, "y": 0.5}], 1920, 1080) == ""
    assert advanced.keyframe_filter([{"t": "x"}], 1920, 1080) == ""


def test_zoom_par_images_cles(halves, tmp_path):
    out = render(halves, tmp_path / "k.mp4", [RenderClip(0, 4, layout="game_only", keys=ZOOM_LEFT)])
    assert lengths(out)[0] == pytest.approx(4, abs=0.06)
    assert pixel(out, 0.5, x="iw*3/4")[2] > 200          # avant : image entière (bleu à droite)
    assert pixel(out, 2.5, x="iw*3/4")[0] > 200          # après : zoomé sur la moitié gauche, tout rouge
    assert pixel(out, 2.5, x="iw-16")[0] > 200


def test_cadrage_jamais_hors_image(halves, tmp_path):
    keys = [{"t": 0, "zoom": 2, "x": 0, "y": 0}]          # centre trop à gauche : recalé sur le bord
    out = render(halves, tmp_path / "e.mp4", [RenderClip(0, 2, layout="game_only", keys=keys)])
    assert pixel(out, 1, x="iw-16", y="ih-16")[0] > 200 and pixel(out, 1, x="8", y="8")[0] > 200


def test_saut_instantane(halves, tmp_path):
    keys = [{"t": 0, "zoom": 1, "x": 0.5, "y": 0.5}, {"t": 1, "zoom": 2, "x": 0.25, "y": 0.5, "ease": "net"}]
    out = render(halves, tmp_path / "n.mp4", [RenderClip(0, 2, layout="game_only", keys=keys)])
    assert pixel(out, 0.9, x="iw*3/4")[2] > 200 and pixel(out, 1.1, x="iw*3/4")[0] > 200


def test_cadrage_suit_la_vitesse(halves, tmp_path):
    out = render(halves, tmp_path / "s.mp4", [RenderClip(0, 4, layout="game_only", keys=ZOOM_LEFT, speed=2)])
    assert pixel(out, 0.3, x="iw*3/4")[2] > 200 and pixel(out, 1.4, x="iw*3/4")[0] > 200


def test_cadrage_9x16_webcam_ne_bouge_pas(halves, tmp_path):
    # Webcam (en haut à gauche, rouge) : le zoom ne touche que le jeu, la webcam reste rouge.
    render_montage(MontageSpec(video=halves, output=str(tmp_path / "v.mp4"), fmt="9x16", encoder="libx264", auto_mix=False,
                               cam=Rect(0, 0, 0.3, 0.3),
                               clips=[RenderClip(0, 3, layout="cam_top", keys=[{"t": 0, "zoom": 3, "x": 0.9, "y": 0.5}])]))
    out = str(tmp_path / "v.mp4")
    assert pixel(out, 1, y="200")[0] > 200                # webcam : toujours la même
    assert pixel(out, 1, y="1300")[2] > 200               # jeu : zoomé à droite, tout bleu


def test_fondu_enchaine_garde_le_cadrage(halves, tmp_path):
    tail = {"end": 2, "room": 3, "layout": "game_only", "speed": 1, "len": 2, "keys": ZOOM_LEFT}
    out = render(halves, tmp_path / "f.mp4", [
        RenderClip(0, 2, layout="game_only", keys=ZOOM_LEFT),
        RenderClip(3, 5, layout="game_only", trans_in={"type": "fondu", "dur": 0.5, "tail": tail})])
    assert pixel(out, 2.03, x="iw*3/4")[0] > 200         # la suite du clip d'avant, toujours zoomée
