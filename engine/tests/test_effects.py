"""Effets du montage (Sky 30/11 : zoom, tremblement, flash… ; glitch, noir et blanc, vignette à cocher)."""
import shutil
import subprocess

import pytest

from sklip_engine.render import Rect, _layout, effects_filter, video_filter


def test_rien_a_faire():
    assert effects_filter([], 1080, 1280) == ""
    assert effects_filter([{"type": "zoom", "start": 1, "end": 1.01}], 1080, 1280) == ""


def test_zoom_tremblement_flash_et_les_autres():
    fx = effects_filter([{"type": "zoom", "start": 1, "end": 1.5, "power": 2},
                         {"type": "shake", "start": 2, "end": 2.4, "power": 3},
                         {"type": "flash", "start": 3, "end": 3.35},
                         {"type": "glitch", "start": 4, "end": 4.3}, {"type": "bw", "start": 5, "end": 6},
                         {"type": "vignette", "start": 6, "end": 8, "power": 1}], 1080, 1280)
    assert fx.startswith("scale=w='2*trunc(1080*(1+")
    assert "crop=1080:1280:x='clip((iw-1080)/2+(" in fx and "sin(" in fx       # le tremblement décale le recadrage
    assert "eq=brightness='min(1," in fx
    assert "rgbashift=rh=12:bh=-12" in fx and "hue=s=0:enable='between(t,5.000,6.000)'" in fx and "vignette=a=0.35" in fx


def test_effets_sur_le_jeu_seulement_pas_sur_la_webcam():
    cam = Rect(0.02, 0.05, 0.22, 0.22)
    lay = _layout("9x16", "cam_top", 1920, 1080, cam, 60, effects=[{"type": "zoom", "start": 0, "end": 1}])
    game = lay.split(";[b]")[1].split("[game]")[0]
    camc = lay.split(";[a]")[1].split("[cam]")[0]
    assert "scale=w='2*trunc(1080*(1+" in game and "trunc" not in camc
    full = _layout("16x9", "cam_top", 1920, 1080, cam, 60, effects=[{"type": "bw", "start": 0, "end": 1}])
    assert full.endswith(";[lay0]hue=s=0:enable='between(t,0.000,1.000)'[lay]")
    assert "[lay0]" not in _layout("16x9", "cam_top", 1920, 1080, cam, 60, effects=[])


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="FFmpeg absent")
def test_ffmpeg_accepte_tous_les_effets(tmp_path):
    out = tmp_path / "fx.mp4"
    fx = [{"type": t, "start": i * 0.3, "end": i * 0.3 + 0.3, "power": 1 + i % 3}
          for i, t in enumerate(["zoom", "shake", "flash", "zoomslow", "glitch", "bw", "vignette"])]
    vf = video_filter("9x16", "game_only", 1280, 720, None, 30, 2.4, 0.1, effects=fx)
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=2.4",
                        "-filter_complex", vf, "-map", "[v]", "-c:v", "libx264", "-preset", "ultrafast", str(out)],
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr[-600:]
    assert out.stat().st_size > 1000
