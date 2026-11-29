import io
import json

from sklip_engine import __main__ as m


def test_serve_answers_each_request_with_its_id(capsys):
    lines = "\n".join([json.dumps({"id": 1, "command": "version"}), "", "pas du json",
                       json.dumps({"id": 2, "command": "inconnue"}),
                       json.dumps({"id": 3, "command": "themes", "params": {}})]) + "\n"
    assert m.serve(io.StringIO(lines)) == 0
    out = [json.loads(x) for x in capsys.readouterr().out.splitlines()]
    by_id = {o["id"]: o for o in out}
    assert by_id[1]["type"] == "result" and "version" in by_id[1]["data"]
    assert by_id[2]["type"] == "error" and "inconnue" in by_id[2]["message"]
    assert by_id[3]["type"] == "result" and by_id[3]["data"]["themes"]
