import os
import subprocess
import sys
import tempfile
import time

import pytest

from sklip_engine.suspend import descendants, set_paused

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="pause Windows")

# Un « moteur » qui lance un enfant (comme FFmpeg) ; chacun écrit un compteur dans un fichier.
CHILD = "import sys,time\nn=0\nwhile True:\n    n+=1\n    open(sys.argv[1],'w').write(str(n))\n    time.sleep(0.02)\n"


def _count(path):
    # Le compteur vide son fichier avant d'y réécrire : une lecture pile entre les deux donne "" (CI GitHub 06/12,
    # « 0 > 3 »). On relit jusqu'à avoir un nombre.
    for _ in range(50):
        try:
            with open(path) as f:
                text = f.read().strip()
            if text:
                return int(text)
        except (OSError, ValueError):
            pass
        time.sleep(0.01)
    return -1


def _wait_more(path, than, timeout=5.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if _count(path) > than:
            return True
        time.sleep(0.05)
    return False


def test_pause_freezes_process_and_children():
    d = tempfile.mkdtemp()
    script = os.path.join(d, "c.py")
    with open(script, "w") as f:
        f.write(CHILD)
    parent_code = (f"import subprocess,sys,runpy\nsubprocess.Popen([sys.executable,{script!r},{os.path.join(d, 'b')!r}])\n"
                   f"sys.argv=[{script!r},{os.path.join(d, 'a')!r}]\nrunpy.run_path({script!r})\n")
    p = subprocess.Popen([sys.executable, "-c", parent_code])
    try:
        deadline = time.time() + 10
        while time.time() < deadline and (_count(os.path.join(d, "a")) < 3 or _count(os.path.join(d, "b")) < 3):
            time.sleep(0.05)
        assert len(descendants(p.pid)) >= 2
        assert set_paused(p.pid, True) >= 2
        time.sleep(0.2)
        a, b = _count(os.path.join(d, "a")), _count(os.path.join(d, "b"))
        time.sleep(0.5)
        assert (_count(os.path.join(d, "a")), _count(os.path.join(d, "b"))) == (a, b)    # plus rien ne bouge
        set_paused(p.pid, False)
        assert _wait_more(os.path.join(d, "a"), a) and _wait_more(os.path.join(d, "b"), b)    # ça repart
    finally:
        for pid in reversed(descendants(p.pid)):
            subprocess.run(["taskkill", "/F", "/PID", str(pid)], capture_output=True)
