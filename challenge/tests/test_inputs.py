"""The optional photo step. Model answers are mocked in the real OpenAI-style response shape; no network is used."""
import io
import json
import urllib.error

import pytest

from saudade import inputs
from saudade.__main__ import main
from saudade.inputs import PhotoError, confirm, describe_photo, parse_items, photo_part

from conftest import KITCHEN


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def chat_answer(content):
    return {"id": "chatcmpl-x", "object": "chat.completion", "model": "qwen/qwen3.8-27b",
            "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}]}


@pytest.fixture
def photo(tmp_path):
    p = tmp_path / "kitchen.jpg"
    p.write_bytes(b"\xff\xd8fake-jpeg")
    return p


@pytest.fixture
def server(monkeypatch):
    seen = []

    def urlopen(req, timeout):
        seen.append(req)
        return FakeResponse(json.dumps(chat_answer(seen.reply)).encode())
    seen = type("Seen", (list,), {"reply": '{"items": ["Blue table", "radio", "blue table", "hunting gun"]}'})()
    monkeypatch.setattr(inputs.urllib.request, "urlopen", urlopen)
    return seen


def test_groq_request_shape_and_parsing(monkeypatch, server, photo):
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    assert describe_photo(photo, "groq") == ["blue table", "radio", "hunting gun"]
    req = server[0]
    body = json.loads(req.data)
    assert req.full_url == "https://api.groq.com/openai/v1/chat/completions"
    assert req.get_header("Authorization") == "Bearer gsk_test" and body["model"] == "qwen/qwen3.8-27b"
    assert body["messages"][0]["content"][1]["image_url"]["url"].startswith("data:image/jpeg;base64,")


def test_ollama_is_local_and_needs_no_key(server, photo):
    describe_photo(photo, "ollama")
    assert server[0].full_url.startswith("http://localhost:11434/") and not server[0].get_header("Authorization")


def test_missing_key_unknown_provider_and_rate_limit(monkeypatch, photo):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    with pytest.raises(PhotoError, match="GROQ_API_KEY"):
        describe_photo(photo, "groq")
    with pytest.raises(PhotoError):
        describe_photo(photo, "paid-service")

    def limited(req, timeout):
        raise urllib.error.HTTPError(req.full_url, 429, "Too Many Requests", {}, io.BytesIO(b""))
    monkeypatch.setattr(inputs.urllib.request, "urlopen", limited)
    with pytest.raises(PhotoError, match="rate limit"):
        describe_photo(photo, "ollama")


def test_parse_items_handles_fences_thinking_and_junk():
    assert parse_items('<think>hm</think>```json\n{"items": ["Apple tree!"]}\n```') == ["apple tree"]
    with pytest.raises(PhotoError):
        parse_items("I can't see the image.")


def test_confirm_lets_the_person_remove_fix_and_add():
    said, answers = [], iter(["-2", "1 red gas cylinder", "+ apple tree", "huh", ""])
    out = confirm(["grey gas cylinder", "metal shelves", "hunting gun"], ask=lambda _: next(answers), say=said.append)
    assert out == ["red gas cylinder", "apple tree"]  # "hunting gun" was flagged by the guardrail, so it started unticked
    assert any("didn't understand" in s for s in said)


def test_photo_part_reads_as_nouns():
    assert photo_part(["wooden table", "a red door"], "x")["text"] == "There is the wooden table, a red door"
    assert photo_part([" "], "x") is None


def test_cli_photo_with_model_and_confirmation(server, photo, tmp_path):
    spec_path = tmp_path / "s.json"
    code = main([KITCHEN, "--photo", str(photo), "--provider", "ollama", "--out", str(tmp_path / "g.html"),
                 "--json", str(spec_path)], ask=lambda _: "")
    spec = json.loads(spec_path.read_text())
    assert code == 0
    tags = {o["name"]: o["provenance"]["input"] for o in spec["objects"] if o["provenance"]["origin"] == "from_memory"}
    assert tags["Blue table"] == "text"  # typed text wins when both inputs mention it
    assert "Hunting gun" not in tags  # flagged by the guardrail, so it started unticked and was never confirmed
    assert spec["inputs"][1]["describer"] == "ollama vision model, confirmed by participant"


def test_cli_typed_photo_items_need_no_model(tmp_path):
    spec_path = tmp_path / "s.json"
    assert main(["The lane outside my home", "--photo-items", "oak tree, red bicycle", "--setting", "personal_place",
                 "--out", str(tmp_path / "g.html"), "--json", str(spec_path)]) == 0
    spec = json.loads(spec_path.read_text())
    assert spec["setting"] == "personal_place"
    assert next(o for o in spec["objects"] if o["name"] == "Oak tree")["provenance"]["input"] == "image"


def test_cli_photo_errors_exit_6(monkeypatch, photo, tmp_path):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    assert main([KITCHEN, "--photo", str(photo), "--provider", "groq", "--out", str(tmp_path / "g.html")]) == 6
