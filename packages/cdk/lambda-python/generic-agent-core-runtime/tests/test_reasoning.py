"""Agents reason ("think deeply") as the chat does, when the screen asks."""

from src.config import get_reasoning_request_fields


def test_off_without_a_reasoning_setting():
    assert get_reasoning_request_fields({"modelId": "m", "region": "r"}) is None
    assert get_reasoning_request_fields({"modelId": "m", "modelParameters": None}) is None
    # Only under modelParameters, where the chat keeps it
    assert get_reasoning_request_fields({"modelId": "m", "reasoningConfig": {"type": "adaptive"}}) is None
    assert get_reasoning_request_fields("m") is None


def test_off_when_the_setting_says_so():
    assert get_reasoning_request_fields({"modelParameters": {"reasoningConfig": {"type": "disabled", "effort": "high"}}}) is None


def test_adaptive_thinking_with_the_chosen_effort():
    assert get_reasoning_request_fields({"modelParameters": {"reasoningConfig": {"type": "adaptive", "effort": "low"}}}) == {
        "thinking": {"type": "adaptive", "display": "summarized"},
        "output_config": {"effort": "low"},
    }


def test_adaptive_thinking_falls_back_to_high_effort():
    for effort in (None, "extreme", 3):
        fields = get_reasoning_request_fields({"modelParameters": {"reasoningConfig": {"type": "adaptive", "effort": effort}}})
        assert fields["output_config"] == {"effort": "high"}


def test_extended_thinking_with_the_budget():
    assert get_reasoning_request_fields({"modelParameters": {"reasoningConfig": {"type": "enabled", "budgetTokens": 4096}}}) == {
        "reasoning_config": {"type": "enabled", "budget_tokens": 4096},
    }


def test_extended_thinking_needs_a_budget():
    for budget in (None, 0, -1, "4096", True):
        assert get_reasoning_request_fields({"modelParameters": {"reasoningConfig": {"type": "enabled", "budgetTokens": budget}}}) is None
