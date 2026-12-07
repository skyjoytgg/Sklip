from sklip_engine.progress import Stages


class Clock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t


def make(plan):
    out = []
    clock = Clock()
    st = Stages(lambda f, m: out.append((round(f, 3), m)), plan, tick=0, clock=clock)
    return st, out, clock


def test_parts_proportional_to_time():
    st, out, clock = make([("image", 600), ("voix", 300), ("fin", 100)])
    st.start("image", "Image", timed=False)
    st.sub(1.0)
    assert out[-1][0] == 0.6
    st.start("voix", "Voix")
    clock.t = 300                      # temps habituel atteint : ~63 % de la part de la voix
    assert abs(st.value() - (0.6 + 0.3 * 0.97 * 0.632)) < 0.01
    clock.t = 3000                     # beaucoup plus long que prévu : la barre reste dans la part de la voix
    assert st.value() < 0.9
    st.finish()
    assert out[-1] == (1.0, "Terminé")


def test_never_goes_back():
    st, out, clock = make([("a", 10), ("b", 10)])
    st.start("a", "A")
    clock.t = 100
    st.sub(0.0)                         # avance avec le temps
    st.start("b", "B")                  # plus loin dans la barre
    st.start("a", "A encore")           # appel en retard : ignoré pour la barre
    values = [f for f, _ in out]
    assert values == sorted(values)
    assert all(f < 1 for f in values)


def test_replan_keeps_position():
    st, out, clock = make([("image", 50), ("clips", 50)])
    st.start("image", "Image", timed=False)
    st.sub(1.0)
    assert out[-1][0] == 0.5
    st.replan({"clips": 500})          # plus de clips que prévu : la part restante ne bouge pas, pas de saut
    st.start("clips", "Clips", timed=False)
    st.sub(0.5)
    assert out[-1][0] == 0.75


def test_replan_fewer_clips_jumps_forward():
    st, out, clock = make([("image", 100), ("moments", 1), ("clips", 100)])
    st.start("image", "Image", timed=False)
    st.sub(1.0)
    assert abs(out[-1][0] - 100 / 201) < 0.01
    st.start("moments", "Choix", timed=False)
    st.replan({"clips": 10})           # 3 petits clips seulement : il ne reste presque rien
    st.sub(1.0)
    assert abs(out[-1][0] - 101 / 111) < 0.01
    values = [f for f, _ in out]
    assert values == sorted(values)


def test_unknown_stage_ignored():
    st, out, _ = make([("a", 10)])
    st.start("x", "inconnue")
    assert out == []


def test_reanalyse_ancienne_voix_compte_dans_la_barre(tmp_path):
    """Sky 29/11 : réanalyse d'un live de 4 h 22 (image en cache, voice.json v1) → « reste longtemps sur 1 % »."""
    import json
    from sklip_engine.analyze import _plan
    for name in ("scan.npz", "hud.npz", "cam.json"):
        (tmp_path / name).write_bytes(b"")
    (tmp_path / "voice.json").write_text(json.dumps({"found": [], "speech": []}))
    plan = dict(_plan(4.37 * 3600, str(tmp_path), None, None, None, None, None, 300))
    assert plan["image"] == 0
    assert plan["voice"] > 900                       # ~18 min de réécoute : la plus grosse part de la barre
    assert plan["voice"] / sum(plan.values()) > 0.5
    (tmp_path / "voice.json").write_text(json.dumps({"v": 2, "found": [], "speech": []}))   # règles d'avant le 07/12
    assert dict(_plan(4.37 * 3600, str(tmp_path), None, None, None, None, None, 300))["voice"] > 900
    (tmp_path / "voice.json").write_text(json.dumps({"v": 3, "found": [], "speech": []}))
    assert dict(_plan(4.37 * 3600, str(tmp_path), None, None, None, None, None, 300))["voice"] == 0
    # Première analyse : la voix est lue pendant l'image, presque rien à attendre en plus.
    (tmp_path / "scan.npz").unlink()
    (tmp_path / "voice.json").unlink()
    first = dict(_plan(4.37 * 3600, str(tmp_path), None, None, None, None, None, 300))
    assert first["voice"] == 10
