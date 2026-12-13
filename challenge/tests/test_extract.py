"""Rule-based noun extraction, including the "-ed" adjective fix."""
from saudade.extract import extract
from saudade.generate import RuleGenerator
from saudade.loop import build


def names(memory):
    return [t["name"] for t in extract(memory)["things"]]


def test_ed_adjective_keeps_the_whole_name():
    # bug found with real photo items: "brown tiled floor" used to become an object called "Brown".
    # It is now a surface (room style), but the whole phrase must still survive.
    surf = extract("There is the brown tiled floor, the blue painted wall.")["surfaces"]
    assert [s["name"] for s in surf] == ["brown tiled floor", "blue painted wall"]
    assert names("a hand painted kite and the polished table") == ["hand painted kite", "polished table"]


def test_ed_verb_still_ends_the_phrase():
    assert names("the radio played old songs") == ["radio"]
    assert names("the radio played songs") == ["radio"]


def test_photo_items_with_ed_words_build_named_objects():
    spec = build("My aunt's kitchen in Lisbon, with my aunt, the steel kettle. There is the brown tiled floor, the carved door",
                 RuleGenerator())["spec"]
    objs = {o["name"] for o in spec["objects"]}
    assert "Carved door" in objs and "Brown" not in objs and "Brown tiled floor" not in objs
    assert [s["name"] for s in spec["surfaces"]] == ["Brown tiled floor"] and spec["areas"][0]["style"]["floor"] == "tile"


def test_places_people_and_unclassified_words_are_reported():
    ex = extract("The lane where we played football, a red kite and uncle's coffee stall")
    assert [p["head"] for p in ex["places"]] == ["lane"] and "uncle" in ex["people"]
    assert "football" in ex["unclassified"]  # skipped inside a verb clause, and said so
