import os

import numpy as np

from sklip_engine import kill_detect as kd


def test_scan_reprend_aux_morceaux_deja_lus(tmp_path, monkeypatch):
    """Analyse interrompue : les segments déjà lus sont repris tels quels, seuls les autres sont relus."""
    read = []

    def fake_segment(video, w, h, s0, dur, fps, gpu=False):
        read.append(s0)
        n = int(round(dur * fps))
        return [float(s0)] * n, [0.0] * n
    monkeypatch.setattr(kd, "_probe", lambda v: (1920, 1080, 25.0))
    monkeypatch.setattr(kd, "_scan_segment", fake_segment)
    parts = str(tmp_path / "parts")
    first = kd.scan_video("v.mp4", fps=2, segment=10, parts_dir=parts)
    assert read == [0.0, 10.0, 20.0] and len(os.listdir(parts)) == 3
    os.remove(sorted(os.path.join(parts, f) for f in os.listdir(parts))[-1])   # coupé pendant le dernier morceau
    read.clear()
    again = kd.scan_video("v.mp4", fps=2, segment=10, parts_dir=parts)
    assert read == [20.0]
    assert np.array_equal(first.t, again.t) and np.array_equal(first.banner, again.banner)
