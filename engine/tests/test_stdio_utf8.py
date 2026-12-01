"""L'exe de l'installeur ignore PYTHONIOENCODING : le moteur doit parler UTF-8 tout seul (« REP?R? » chez une pote)."""
import os
import subprocess
import sys

ENGINE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORD = "rep" + chr(0xE9) + "r" + chr(0xE9) + " " + chr(0x1F525)   # repéré + emoji


def test_moteur_parle_utf8_meme_sans_pythonioencoding():
    env = {k: v for k, v in os.environ.items() if not k.startswith("PYTHON")}
    # -E -X utf8=0 : comme l'exe PyInstaller, Python ignore PYTHONIOENCODING et parle cp1252 dans les tuyaux.
    code = ("import sys, sklip_engine.__main__; s = sys.stdin.read(); "
            "sys.stdout.write(ascii(s) + '|' + s + '|' + chr(0xE9))")
    out = subprocess.run([sys.executable, "-E", "-X", "utf8=0", "-c", code], input=WORD.encode("utf-8"),
                         capture_output=True, cwd=ENGINE_DIR, env=env, timeout=120)
    assert out.returncode == 0, out.stderr.decode("utf-8", "replace")
    got_ascii, got, e = out.stdout.decode("utf-8").split("|")
    assert got_ascii == ascii(WORD)      # l'appli → le moteur
    assert got == WORD and e == chr(0xE9)  # le moteur → l'appli
