"""The research agent reasons ("thinks deeply") as the chat does, when asked."""

from claude_agent_sdk import ThinkingBlock

from src.config import get_thinking_options
from src.converters import ContentBlockConverter


def _model(config):
    return {"modelId": "m", "region": "r", "modelParameters": {"reasoningConfig": config}}


def test_no_options_without_a_reasoning_setting():
    assert get_thinking_options({"modelId": "m"}) == {}
    assert get_thinking_options({"modelId": "m", "modelParameters": None}) == {}
    assert get_thinking_options(None) == {}
    assert get_thinking_options(_model({"type": "disabled", "effort": "high"})) == {}


def test_adaptive_thinking_with_the_chosen_effort():
    assert get_thinking_options(_model({"type": "adaptive", "effort": "low"})) == {
        "thinking": {"type": "adaptive", "display": "summarized"},
        "effort": "low",
    }


def test_adaptive_thinking_falls_back_to_high_effort():
    for effort in (None, "extreme", 3):
        assert get_thinking_options(_model({"type": "adaptive", "effort": effort}))["effort"] == "high"


def test_extended_thinking_with_the_budget():
    assert get_thinking_options(_model({"type": "enabled", "budgetTokens": 4096})) == {
        "thinking": {"type": "enabled", "budget_tokens": 4096, "display": "summarized"},
    }


def test_extended_thinking_needs_a_budget():
    for budget in (None, 0, -1, "4096", True):
        assert get_thinking_options(_model({"type": "enabled", "budgetTokens": budget})) == {}


def test_the_thinking_text_reaches_the_trace():
    converter = ContentBlockConverter()
    events = list(converter._convert_content_block(ThinkingBlock(thinking="Check the sources first.", signature="sig")))
    deltas = [e["contentBlockDelta"]["delta"] for e in events if "contentBlockDelta" in e]
    assert {"reasoningContent": {"text": "Check the sources first."}} in deltas
