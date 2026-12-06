"""Pseudo du streamer lu dans le fil des kills, vérifié avec les tableaux des joueurs (Sky 06/12 : « Perte »)."""
from sklip_engine.killfeed import check_player

# Live du 06/12 : trois parties, SkyjoyTGG lu dans deux tableaux (la première, en spectateur ou mal lue).
ROSTER = [{"game": 0, "players": [{"name": "MrFivesTv"}, {"name": "Help us"}, {"name": "Bronzie"}, {"name": "AK47"}]},
          {"game": 1, "players": [{"name": "SkyjoyTGG"}, {"name": "Erin Jeager"}, {"name": "Huzuha"},
                                  {"name": "Noëllindra"}, {"name": "PRSM 169MatouW"}]},
          {"game": 2, "players": [{"name": "SkyjoyTGG"}, {"name": "NonoLePetitRobot"}]}]


def test_mot_du_jeu_lu_comme_pseudo_remplace_par_le_tableau():
    assert check_player("Perte", ROSTER) == "SkyjoyTGG"
    assert check_player(None, ROSTER) == "SkyjoyTGG"


def test_bon_pseudo_garde_meme_mal_lu_dans_le_tableau():
    assert check_player("SkyjoyTGG", ROSTER) == "SkyjoyTGG"
    roster = [{"game": 0, "players": [{"name": "SkyjoyTG6"}, {"name": "Bom"}]},
              {"game": 1, "players": [{"name": "SkyjoyTG6"}, {"name": "Bom"}]}]
    assert check_player("SkyjoyTGG", roster) == "SkyjoyTGG"      # pas remplacé par Bom, aussi présent 2 fois


def test_pas_de_devinette_sans_certitude():
    one = [{"game": 0, "players": [{"name": "A"}, {"name": "B"}]}]
    assert check_player("Perte", one) is None                     # une seule partie : personne n'est sûr
    tie = [{"game": 0, "players": [{"name": "Sky"}, {"name": "Bom"}]}, {"game": 1, "players": [{"name": "Sky"}, {"name": "Bom"}]}]
    assert check_player("Perte", tie) is None                     # deux joueurs à égalité
    assert check_player("Moi", ROSTER) == "Moi"                   # pseudo caché : gardé
    assert check_player("Perte", None) == "Perte"                 # pas de tableau : rien à vérifier
