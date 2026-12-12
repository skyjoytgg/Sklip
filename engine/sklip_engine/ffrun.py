"""FFmpeg lancé avec un garde-fou (Sky 09/12) : ses erreurs sont lues au fil de l'eau (un tuyau plein le bloquait
pour toujours) et il est arrêté s'il n'avance plus pendant STALL_SECONDS (clip abîmé, disque débranché…)."""
from __future__ import annotations

import os
import subprocess

STALL_SECONDS = 300     # FFmpeg arrêté s'il n'avance plus pendant 5 min


def run_with_progress(cmd: list[str], total: float, on_time, stall: float = STALL_SECONDS) -> tuple[int, str]:
    """Lance FFmpeg (`-progress pipe:1`) et appelle on_time(secondes faites). Renvoie (code, fin des erreurs).

    Sky 09/12 : un pote bloqué 2 h à 5 % (« environ 44 h ») avec ses clips Medal. Un clip abîmé fait écrire à
    FFmpeg des milliers de lignes d'erreur ; on ne les lisait qu'à la fin → tuyau plein, FFmpeg attendait pour
    toujours. Les erreurs sont maintenant lues au fil de l'eau, et un FFmpeg qui n'avance plus est arrêté."""
    import queue
    import threading
    import time
    from collections import deque
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8",
                            errors="replace")
    tail: deque[str] = deque(maxlen=40)
    lines: queue.Queue = queue.Queue()
    threading.Thread(target=lambda: [tail.append(l) for l in proc.stderr], daemon=True).start()
    threading.Thread(target=lambda: ([lines.put(l) for l in proc.stdout], lines.put(None)), daemon=True).start()
    done, moved = -1.0, time.monotonic()
    while True:
        try:
            line = lines.get(timeout=min(5.0, stall))
        except queue.Empty:
            line = ""
        if line is None:
            break
        if line.startswith("out_time_us=") and line.strip()[12:].isdigit():
            t = int(line.strip()[12:]) / 1e6
            if t > done + 0.01:
                done, moved = t, time.monotonic()
                on_time(t)
        if time.monotonic() - moved > stall:
            proc.kill()
            proc.wait()
            return -9, f"FFmpeg n'avançait plus depuis {int(stall // 60)} min (clip abîmé ?)\n" + "".join(tail)
    return proc.wait(), "".join(tail)


def run_guarded(cmd: list[str], stall: float = STALL_SECONDS) -> subprocess.CompletedProcess:
    """Comme subprocess.run(cmd, capture_output=True, text=True), mais un FFmpeg qui n'avance plus est arrêté
    (returncode non nul, la raison au début de stderr)."""
    if not os.path.basename(str(cmd[0])).lower().startswith("ffmpeg"):
        return subprocess.run(cmd, capture_output=True, text=True)
    full = [cmd[0], "-progress", "pipe:1", "-nostats", *cmd[1:]]
    rc, err = run_with_progress(full, 0, lambda t: None, stall)
    return subprocess.CompletedProcess(cmd, rc, "", err)
