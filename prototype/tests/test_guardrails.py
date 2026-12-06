import unittest

from saudade.guardrails import check_memory_safety, check_peer_feedback


class GuardrailTests(unittest.TestCase):
    def test_accepts_uplifting_personal_and_imaginary_memories(self) -> None:
        res1 = check_memory_safety("Warm cinnamon pastries in Lisbon and tram bells at sunset.")
        res2 = check_memory_safety("An underwater mermaid kingdom with singing coral lanterns.")
        self.assertTrue(res1.allowed)
        self.assertTrue(res2.allowed)

    def test_allows_harmless_nostalgic_context_phrases(self) -> None:
        res = check_memory_safety(
            "Sitting by grandpa's fireplace after a backyard snowball fight while watching shooting stars."
        )
        self.assertTrue(res.allowed)

    def test_blocks_violent_and_distressing_inputs_with_redirection(self) -> None:
        res = check_memory_safety("A dark battlefield with guns and bloodshed.")
        self.assertFalse(res.allowed)
        self.assertEqual(res.category, "violence_weapon")
        self.assertIn("guns", res.flagged_terms)
        self.assertTrue(res.suggestion)

    def test_blocks_self_harm_inputs(self) -> None:
        res = check_memory_safety("Thinking about self-harm when alone.")
        self.assertFalse(res.allowed)
        self.assertEqual(res.category, "self_harm")

    def test_blocks_short_or_empty_input(self) -> None:
        res = check_memory_safety("hi")
        self.assertFalse(res.allowed)
        self.assertEqual(res.category, "insufficient_input")

    def test_peer_feedback_accepts_appreciative_specific_notes(self) -> None:
        res = check_peer_feedback(
            "I loved the warm lantern atmosphere in Grandmother's Porch and the pressed leaf keepsake!"
        )
        self.assertTrue(res.allowed)

    def test_peer_feedback_rejects_dismissive_or_insulting_reviews(self) -> None:
        r1 = check_peer_feedback("boring")
        r2 = check_peer_feedback("This layout looks stupid and awful.")
        r3 = check_peer_feedback("Move the door to the left wall.")
        self.assertFalse(r1.allowed)
        self.assertFalse(r2.allowed)
        self.assertFalse(r3.allowed)
        self.assertEqual(r3.category, "needs_appreciative_anchor")


if __name__ == "__main__":
    unittest.main()
