"""Scene mapping: surfaces style the room, places are never keepsakes, whole phrases and colours survive, clean titles."""
from saudade.export import export_html
from saudade.extract import COLOURS, PLACE, extract
from saudade.fidelity import check
from saudade.generate import RuleGenerator
from saudade.loop import build

CAMPUS = "My college campus in Boston: the oak tree courtyard, the tea stall, the red library steps, and my bicycle"
GRANNY = ("My late grandmother's kitchen in Lisbon: the blue wooden table, jars of jam, the old radio playing French "
          "songs. I miss her so much.")
CORAL = "An underwater coral library: glowing jellyfish lanterns, glass bookshelves, a sunken brass telescope, and pearl stepping stones"
PHOTO = ("My grandmother's kitchen in Lisbon. There is the tile floor, the blue wall, the metal gas cylinder, the wooden window "
         "frame, the metal window bars, the ceramic cups, the pink plastic container, the brown countertop.")


def spec_of(memory):
    res = build(memory, RuleGenerator())
    assert res["status"] == "ok", res.get("status")
    return res["spec"]


def obj(spec, name):
    return next(o for o in spec["objects"] if o["name"] == name)


def test_walls_and_floors_style_the_room_and_never_become_objects():
    spec = spec_of(PHOTO)
    style = spec["areas"][0]["style"]
    assert style["wall"] == COLOURS["blue"] and style["floor"] == "tile" and style["window"]
    names = {o["name"].lower() for o in spec["objects"]}
    assert not any(w in n for n in names for w in ("floor", "wall", "window"))
    assert {s["name"] for s in spec["surfaces"]} == {"Tile floor", "Blue wall", "Wooden window frame", "Metal window bars"}
    kp = obj(spec, next(o["name"] for o in spec["objects"] if o["id"] == spec["goal"]["keepsake"]))
    assert kp["name"] == "Ceramic cups"


def test_styled_surfaces_count_for_fidelity_and_their_loss_is_caught():
    spec = spec_of(PHOTO)
    assert spec["fidelity"]["ok"] and {"floor", "wall"} <= set(spec["fidelity"]["styled"])
    spec["surfaces"] = []
    assert {"floor", "wall"} <= set(check(PHOTO, spec)["silently_missing"])  # dropping the style is not silent


def test_a_place_is_never_the_keepsake():
    spec = spec_of(CAMPUS)
    kp = next(o for o in spec["objects"] if o["id"] == spec["goal"]["keepsake"])
    assert kp["name"] == "Bicycle"
    assert [a["name"] for a in spec["areas"]] == ["College campus", "Oak tree courtyard"]
    assert not any(o["name"].lower().split()[-1] in PLACE for o in spec["objects"])
    assert "Oak tree" in {o["name"] for o in spec["objects"]}  # the tree inside "oak tree courtyard" is kept


def test_whole_phrases_survive_ing_words():
    assert "metal cooking utensils" in [t["name"] for t in extract("a box of metal cooking utensils")["things"]]
    assert "Pearl stepping stones" in {o["name"] for o in spec_of(CORAL)["objects"]}
    # but an -ing verb still ends the phrase
    assert [t["name"] for t in extract("the old radio playing French songs")["things"]] == ["old radio"]
    assert [t["name"] for t in extract("the radio playing songs")["things"]] == ["radio"]


def test_colour_words_tint_objects():
    assert obj(spec_of(GRANNY), "Blue wooden table")["color"] == COLOURS["blue"]
    assert obj(spec_of(CAMPUS), "Red library steps")["color"] == COLOURS["red"]
    assert obj(spec_of(PHOTO), "Pink plastic container")["color"] == COLOURS["pink"]


def test_objects_get_distinct_drawings_not_crates():
    looks = {o["name"]: o["look"] for s in (CAMPUS, GRANNY, CORAL, PHOTO) for o in spec_of(s)["objects"]}
    assert looks["Old radio"] == "radio" and looks["Tea stall"] == "stall" and looks["Bicycle"] == "bicycle"
    assert looks["Glass bookshelves"] == "books" and looks["Metal gas cylinder"] == "cylinder"
    assert "crate" not in looks.values()  # crates exist only as injected faults


def test_clean_titles():
    assert spec_of(GRANNY)["title"] == "Grandmother's kitchen, Lisbon"
    assert spec_of(CAMPUS)["title"] == "College campus, Boston"
    assert spec_of(CORAL)["title"] == "Underwater coral library"


def test_memory_cards_quote_the_persons_words():
    spec = spec_of(GRANNY)
    radio = obj(spec, "Old radio")
    assert radio["card"]["quote"] == "the old radio playing French songs" and radio["card"]["prompt"]
    assert "french" in spec["fidelity"]["present"]  # carried by the radio's memory card
    mat = next(o for o in spec["objects"] if o["provenance"]["origin"] == "added_by_system" and o["kind"] == "decor")
    assert mat["card"]["quote"] == "" and "Added by the system" in mat["card"]["prompt"]


def test_exported_game_is_safe_and_has_the_new_controls(tmp_path):
    html = export_html(spec_of(GRANNY), tmp_path / "g.html").read_text(encoding="utf-8")
    assert "innerHTML" not in html and "<script src" not in html and "http" not in html
    for part in ('id="bView"', 'id="card"', "toggle('e')", '"look": "radio"'):
        assert part in html
