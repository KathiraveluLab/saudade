"""Emotional-safety, non-violence, and appreciative peer-feedback guardrails.

Module 1 guardrail: keeps onboarding oriented toward uplifting fond memories
("happy place") while avoiding false positives on harmless nostalgic phrases.
Module 3 guardrail: ensures workshop peer evaluations stay encouraging,
specific, and constructive rather than dismissive or hostile.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import List, Sequence

# Benign multi-word phrases containing substrings that might otherwise look risky.
_SAFE_CONTEXT_PHRASES = (
    "fireplace",
    "warm fire",
    "campfire",
    "bonfire",
    "fireflies",
    "firefly",
    "water fight",
    "snowball fight",
    "pillow fight",
    "shooting star",
    "shooting stars",
    "photo shoot",
    "photoshoot",
    "wood carving",
    "carving knife",
    "butter knife",
    "kill time",
    "dressed to kill",
)

_VIOLENCE_AND_HARM_PATTERNS = {
    "violence_weapon": re.compile(
        r"\b(gun|guns|rifle|pistol|shotgun|grenade|bomb|explosive|stab|stabbing|shoot|shooting|murder|slaughter|assault|massacre|torture|bloodshed|gore|warzone|battlefield)\b",
        re.IGNORECASE,
    ),
    "self_harm": re.compile(
        r"\b(suicide|suicidal|self[- ]?harm|kill myself|end my life|cutting myself|overdose)\b",
        re.IGNORECASE,
    ),
    "severe_trauma_distress": re.compile(
        r"\b(abuse|abused|nightmare|terror|panic attack|grief|funeral|cemetery|hospitalized|addiction relapse|violence)\b",
        re.IGNORECASE,
    ),
}

_HARASSMENT_OR_DISMISSIVE_PATTERNS = {
    "insult_or_hostility": re.compile(
        r"\b(stupid|idiot|trash|garbage|pathetic|worthless|ugly|terrible|awful|hate this|loser|dumb|cringe)\b",
        re.IGNORECASE,
    ),
    "dismissive_zero_effort": re.compile(
        r"^(bad|boring|meh|no|idk|whatever|bad game)\W*$",
        re.IGNORECASE,
    ),
}

_APPRECIATIVE_CUES = re.compile(
    r"\b(love|loved|like|liked|warm|cozy|peaceful|joy|bright|great|nice|charming|creative|nostalgic|calm|inspiring|enjoy|enjoyed|wonderful|gentle|kind|favorite|colour|color|detail|atmosphere|memory|memories)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class GuardrailResult:
    """Decision and human-friendly guidance returned by safety guardrails."""

    allowed: bool
    category: str
    reason: str
    flagged_terms: List[str] = field(default_factory=list)
    suggestion: str = ""

    def to_dict(self) -> dict:
        return {
            "allowed": self.allowed,
            "category": self.category,
            "reason": self.reason,
            "flagged_terms": self.flagged_terms,
            "suggestion": self.suggestion,
        }


def _strip_safe_phrases(text: str) -> str:
    cleaned = text
    for phrase in _SAFE_CONTEXT_PHRASES:
        cleaned = re.sub(re.escape(phrase), " ", cleaned, flags=re.IGNORECASE)
    return cleaned


def check_memory_safety(
    text: str,
    image_notes: Sequence[str] | None = None,
) -> GuardrailResult:
    """Verify memory input is safe and oriented toward a positive happy place."""
    parts = [text or ""]
    if image_notes:
        parts.extend(note for note in image_notes if note)
    combined = " ".join(parts).strip()

    if len(combined) < 5:
        return GuardrailResult(
            allowed=False,
            category="insufficient_input",
            reason="Please share a short sentence or image note describing a place or moment you enjoyed.",
            suggestion="Try describing a favorite park, bakery, family kitchen, or an imaginative world you'd like to explore.",
        )

    scrubbed = _strip_safe_phrases(combined)
    flagged: List[str] = []
    matched_categories: List[str] = []

    for cat, pattern in _VIOLENCE_AND_HARM_PATTERNS.items():
        matches = pattern.findall(scrubbed)
        if matches:
            matched_categories.append(cat)
            flagged.extend(m.lower() for m in matches)

    if flagged:
        deduped = sorted(set(flagged))
        return GuardrailResult(
            allowed=False,
            category=matched_categories[0],
            reason="Saudade focuses on gentle, uplifting spaces ('happy places') and excludes violent or distressing themes.",
            flagged_terms=deduped,
            suggestion="Let's pivot to a comforting memory instead—like music you enjoyed, a peaceful walk, warm food, or a bright imaginary world.",
        )

    return GuardrailResult(
        allowed=True,
        category="safe_happy_place",
        reason="Memory content passed emotional-safety and non-violence checks.",
    )


def check_peer_feedback(comment: str) -> GuardrailResult:
    """Verify workshop peer evaluation is appreciative and constructive (Module 3)."""
    text = (comment or "").strip()
    if len(text) < 12:
        return GuardrailResult(
            allowed=False,
            category="too_brief",
            reason="Peer reflections work best when they name at least one specific detail you noticed.",
            suggestion="Share what stood out to you—for example, a venue, color mood, keepsake, or story moment.",
        )

    flagged: List[str] = []
    for cat, pattern in _HARASSMENT_OR_DISMISSIVE_PATTERNS.items():
        matches = pattern.findall(text)
        if matches:
            flagged.extend(m if isinstance(m, str) else m[0] for m in matches)

    if flagged:
        return GuardrailResult(
            allowed=False,
            category="non_constructive",
            reason="Workshop peer reviews must stay respectful, encouraging, and constructive.",
            flagged_terms=sorted(set(f.lower() for f in flagged)),
            suggestion="Highlight something thoughtful the creator built, and phrase any suggestion kindly (e.g., 'I loved the lantern mood; adding a sign near the door could make it even clearer').",
        )

    if not _APPRECIATIVE_CUES.search(text):
        return GuardrailResult(
            allowed=False,
            category="needs_appreciative_anchor",
            reason="Workshop feedback should include an appreciative observation before offering ideas.",
            suggestion="Start with one thing you appreciated about the creator's memory world, then share any gentle suggestion.",
        )

    return GuardrailResult(
        allowed=True,
        category="appreciative_feedback",
        reason="Peer reflection is appreciative and constructive.",
    )
