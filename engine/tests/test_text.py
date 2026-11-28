from sklip_engine.text import is_self, name_key, plain, same_player


def test_textes_lus_compares_sans_accents():
    assert plain("ACE D’ÉQUIPE") == "ACE D'EQUIPE"
    assert plain("  économe ") == "ECONOME"
    assert name_key("Soumi Passion") == "SOUMIPASSION"
    assert is_self("Moi") and not is_self("bom") and not is_self(None)


def test_pseudos_du_streamer():
    assert same_player("SKYJOYTGG", "SkyjoyTGG") and same_player("Skyj0yTGG", "SkyjoyTGG")
    assert same_player("Moi", "SkyjoyTGG") is True
    assert same_player("bom", "SkyjoyTGG") is False
    assert same_player("bom", "Moi") is False            # pseudo caché : un autre nom est un coéquipier
    assert same_player("", "SkyjoyTGG") is None and same_player("bom", None) is None
