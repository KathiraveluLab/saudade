"""Optional photo step. A free model (Groq or local Ollama) lists what it sees, and the person confirms or edits
that list (`confirm`). Only the confirmed list is used; it goes through the same pipeline, tagged input = "image".
"""
import base64
import json
import mimetypes
import os
import re
import urllib.error
import urllib.request

from . import guardrail

KINDS = ("text", "image")  # priority order when an element appears in both
PROVIDERS = {  # name: (chat URL, env var holding the key or None, default model).
    "groq": ("https://api.groq.com/openai/v1/chat/completions", "GROQ_API_KEY", "qwen/qwen3.8-27b"),
    "ollama": (os.environ.get("OLLAMA_HOST", "http://localhost:11434") + "/v1/chat/completions", None, "gemma3"),
}
PROMPT = ("This photo shows someone's happy place. List only concrete objects, plants or animals you can see, as short "
          "noun phrases of 1 to 4 words, with a colour or material when clear (e.g. 'blue wooden table'). Do not guess "
          'who people are or how they feel. At most 10 items. Answer only JSON: {"items": ["...", "..."]}')


class PhotoError(RuntimeError):
    """The photo could not be described (no key, network, rate limit, unusable answer)."""


def describe_photo(path, provider, timeout=180):
    """Ask a free vision model what it sees. Returns a list of short item strings (not yet confirmed by anyone)."""
    if provider not in PROVIDERS:
        raise PhotoError(f"unknown provider {provider!r}; use groq or ollama")
    url, key_env, model = PROVIDERS[provider]
    model = os.environ.get("SAUDADE_VISION_MODEL", model)
    headers = {"Content-Type": "application/json"}
    if key_env:
        if not os.environ.get(key_env):
            raise PhotoError(f"{provider} needs a free API key in {key_env}")
        headers["Authorization"] = "Bearer " + os.environ[key_env]
    mime = mimetypes.guess_type(str(path))[0] or "image/jpeg"
    try:
        with open(path, "rb") as f:
            image = f"data:{mime};base64,{base64.b64encode(f.read()).decode()}"
    except OSError as e:
        raise PhotoError(f"cannot read photo {path}: {e.strerror}") from e
    body = {"model": model, "temperature": 0.2, "response_format": {"type": "json_object"},
            "messages": [{"role": "user", "content": [{"type": "text", "text": PROMPT},
                                                      {"type": "image_url", "image_url": {"url": image}}]}]}
    try:
        with urllib.request.urlopen(urllib.request.Request(url, json.dumps(body).encode(), headers), timeout=timeout) as r:
            reply = json.loads(r.read())["choices"][0]["message"]["content"] or ""
    except urllib.error.HTTPError as e:
        raise PhotoError("free-tier rate limit reached, try again later" if e.code == 429 else f"HTTP {e.code}") from e
    except (OSError, ValueError, KeyError, IndexError) as e:
        raise PhotoError(f"could not get an answer from {provider}: {e}") from e
    return parse_items(reply)


def parse_items(reply):
    """Models may wrap JSON in ``` fences or add <think> notes; take the first {...} block and clean each item."""
    m = re.search(r"\{.*\}", re.sub(r"<think>.*?</think>", "", reply, flags=re.S), re.S)
    try:
        items = json.loads(m.group())["items"] if m else None
    except (ValueError, KeyError, TypeError):
        items = None
    if not isinstance(items, list):
        raise PhotoError("the model did not return a list of items")
    out = []
    for it in items[:10]:
        it = " ".join(re.sub(r"[^\w' -]|[\d_]", " ", str(it)).split()[:5]).lower()
        if it and it not in out:
            out.append(it)
    return out


def confirm(items, ask=input, say=print):
    """The human check. Shows the model's list; the person removes (-N), fixes (N new words) or adds (+ words) items.
    Items the guardrail flags start removed. Enter on an empty line finishes. Returns the confirmed list."""
    keep = {i: guardrail.check(t)["verdict"] == "ok" for i, t in enumerate(items)}
    items = list(items)
    while True:
        say("Is this what's in your photo? [x] = kept")
        for i, t in enumerate(items):
            say(f"  {i + 1}. [{'x' if keep[i] else ' '}] {t}")
        cmd = ask("Enter = done | -2 remove | 2 new words = fix | + words = add: ").strip()
        if not cmd:
            return [t for i, t in enumerate(items) if keep[i]]
        m = re.match(r"^(-?)(\d+)\s*(.*)$", cmd)
        if cmd.startswith("+") and cmd[1:].strip():
            items.append(cmd[1:].strip())
            keep[len(items) - 1] = guardrail.check(items[-1])["verdict"] == "ok"
        elif m and 1 <= int(m.group(2)) <= len(items):
            i = int(m.group(2)) - 1
            if m.group(1):
                keep[i] = False
            elif m.group(3):
                items[i], keep[i] = m.group(3), guardrail.check(m.group(3))["verdict"] == "ok"
            else:
                keep[i] = True
        else:
            say("Sorry, I didn't understand that.")


def photo_part(items, describer):
    """Confirmed items -> one input part the extractor can read: "There is the blue table, the apple tree"."""
    items = [i if re.match(r"(?i)(the|a|an|my|some)\b", i) else "the " + i for i in items if i.strip()]
    return {"kind": "image", "text": "There is " + ", ".join(items), "describer": describer} if items else None


def _sentence(text):
    text = " ".join(text.split())
    return text if text[-1:] in ".!?" else text + "."


def combine(parts):
    """Join the texts of all inputs into one memory string (typed text first)."""
    return " ".join(_sentence(p["text"]) for p in parts if p["text"].strip())


def tag_inputs(spec, parts):
    """Record which input each from_memory element came from (first match in KINDS order, plus any others)."""
    from .extract import stem
    words = {p["kind"]: {stem(w) for w in re.findall(r"[^\W\d_]+", p["text"])} for p in parts}
    order = [k for k in KINDS if k in words]
    for el in spec["areas"] + spec["objects"] + spec.get("surfaces", []):
        prov = el["provenance"]
        if prov["origin"] != "from_memory":
            continue
        src = {stem(w) for w in re.findall(r"[^\W\d_]+", str(prov["source"]))}
        found = [k for k in order if src & words[k]]
        prov["input"] = found[0] if found else "text"
        prov["also_in"] = found[1:]
    spec["inputs"] = [{"kind": p["kind"], "describer": p.get("describer", "typed"), "text": p["text"]} for p in parts]
