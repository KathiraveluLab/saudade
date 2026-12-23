"""Regression tests for the follow-up fixes: negation, ordinary words, extra people, accents, HTML, exit codes."""
import json

import pytest

from saudade import guardrail
from saudade.__main__ import main
from saudade.extract import extract
from saudade.generate import RuleGenerator
from saudade.guardrail import GuardrailConfigError, check
from saudade.inputs import parse_items
from saudade.loop import build

from conftest import KITCHEN


@pytest.fixture(autouse=True)
def default_rules():
    guardrail.use_config()
    yield
    guardrail.use_config()


@pytest.mark.parametrize("text,verdict", [
    ("I will never forget how he hit me in that kitchen", "review"),
    ("I will not forget the day he hit me", "review"),
    ("He never hit me, he only sang old songs", "ok"),
    ("my father beat me", "review"),
    ("he was hitting me", "review"),
    ("he tried to choke me", "review"),
    ("I wanted to end my life", "review"),
    ("he cut me with the kitchen knife", "review"),
    ("I beat him at chess every Sunday", "ok"),
    ("We beat them in the game and laughed", "ok"),
])
def test_negation_lookback_and_harm_phrases(text, verdict):
    assert check(text)["verdict"] == verdict


@pytest.mark.parametrize("text", [
    "chopped onions with her old knife",
    "a bread knife for the Sunday roast",
    "Grandpa kept his war medals",
    "We watched the war movie with Dad",
    "We shot hoops",
    "Dad shot a video",
    "Grandpa's gun collection",
    "Grandma cut the bread with the bread knife",
])
def test_ordinary_kitchen_and_family_words_are_not_blocked(text):
    assert check(text)["verdict"] == "ok"


@pytest.mark.parametrize("text,verdict", [
    ("he held a knife to my throat", "redirect"),
    ("A game where we stab the monsters with knives", "redirect"),
    ("The war destroyed our street and I hid from the bombs", "redirect"),
    ("He pulled a gun on us", "redirect"),
    ("he threatened me with a bread knife", "review"),
    ("Dad shot a deer", "redirect"),
])
def test_violent_memories_still_block_or_escalate(text, verdict):
    assert check(text)["verdict"] == verdict


@pytest.mark.parametrize("memory,extra", [
    ("My kitchen: my mother and my father, a blue table and strawberry jam", "father"),
    ("My kitchen: my mother and the cat, a blue table and strawberry jam", "cat"),
])
def test_extra_people_and_pets_are_listed_as_dropped(memory, extra, tmp_path):
    res = build(memory, RuleGenerator())
    assert res["status"] == "ok"
    assert {"noun": extra, "reason": "only one person is placed"} in res["spec"]["fidelity"]["dropped"]
    assert main([memory, "--out", str(tmp_path / "g.html")]) == 0


@pytest.mark.parametrize("memory,word", [
    ("La cocina de mi abuela en México: mesa azul, mermelada y radio", "México"),
    ("My café in São Paulo with my avó", "São"),
])
def test_accented_words_stay_whole(memory, word, tmp_path):
    assert word in extract(memory)["proper"]
    res = build(memory, RuleGenerator())
    assert res["status"] == "ok" and "m" not in res["spec"]["fidelity"]["silently_missing"]
    assert main([memory, "--out", str(tmp_path / "g.html")]) == 0


def test_photo_items_keep_accents():
    assert parse_items('{"items": ["café table", "avó"]}') == ["café table", "avó"]


def test_html_comment_opener_does_not_break_the_page(tmp_path):
    out = tmp_path / "g.html"
    assert main(["My kitchen <!--<script> blue table and jam, the radio", "--out", str(out)]) == 0
    html = out.read_text(encoding="utf-8")
    assert "<!--" not in html and "\\u003c!--\\u003cscript>" in html


def _rules_without(tmp_path, key):
    cfg = json.loads(guardrail.DEFAULT_CONFIG.read_text(encoding="utf-8"))
    del cfg["messages"][key]
    path = tmp_path / "rules.json"
    path.write_text(json.dumps(cfg), encoding="utf-8")
    return path


@pytest.mark.parametrize("key", ["block", "escalate_to_moderator"])
def test_missing_message_is_a_config_error(tmp_path, key):
    path = _rules_without(tmp_path, key)
    with pytest.raises(GuardrailConfigError, match=f"messages.{key}"):
        guardrail.load_rules(path)
    assert main(["He killed the man", "--guardrail-config", str(path), "--out", str(tmp_path / "g.html")]) == 6


def test_unwritable_paths_exit_6(tmp_path, capsys):
    bad = str(tmp_path / "missing" / "x")
    assert main([KITCHEN, "--out", bad]) == 6
    assert main([KITCHEN, "--out", str(tmp_path / "g.html"), "--log", bad]) == 6
    assert main([KITCHEN, "--out", str(tmp_path / "g.html"), "--json", bad]) == 6
    assert main([KITCHEN, "--photo", bad, "--provider", "ollama"]) == 6
    assert "Traceback" not in capsys.readouterr().err


def test_check_config(tmp_path, capsys):
    assert main(["--check-config"]) == 0
    assert len(capsys.readouterr().out.strip().splitlines()) == 3
    broken = tmp_path / "broken.json"
    broken.write_text("{bad")
    assert main(["--check-config", "--guardrail-config", str(broken)]) == 6
    cfg = json.loads(guardrail.DEFAULT_CONFIG.read_text(encoding="utf-8"))
    next(r for r in cfg["rules"] if r["name"] == "loss")["level"] = "escalate_to_moderator"
    strict = tmp_path / "strict.json"
    strict.write_text(json.dumps(cfg))
    assert main(["--check-config", "--guardrail-config", str(strict)]) == 6
