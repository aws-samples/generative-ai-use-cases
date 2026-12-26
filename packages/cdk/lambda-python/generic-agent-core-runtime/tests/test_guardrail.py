"""The agents use GenU's guardrail only when agentCoreGuardrailEnabled passes it in."""

from src.config import get_guardrail_params, guard_user_texts


def test_no_guardrail_by_default(monkeypatch):
    monkeypatch.delenv("GUARDRAIL_IDENTIFIER", raising=False)
    monkeypatch.delenv("GUARDRAIL_VERSION", raising=False)
    assert get_guardrail_params() == {}


def test_guardrail_needs_both_identifier_and_version(monkeypatch):
    monkeypatch.setenv("GUARDRAIL_IDENTIFIER", "abc123")
    monkeypatch.delenv("GUARDRAIL_VERSION", raising=False)
    assert get_guardrail_params() == {}


def test_guardrail_params_for_bedrock_model(monkeypatch):
    monkeypatch.setenv("GUARDRAIL_IDENTIFIER", "abc123")
    monkeypatch.setenv("GUARDRAIL_VERSION", "DRAFT")
    assert get_guardrail_params() == {
        "guardrail_id": "abc123",
        "guardrail_version": "DRAFT",
        "guardrail_stream_processing_mode": "async",
        "guardrail_latest_message": True,
    }


def test_guard_user_texts_checks_the_users_texts_not_the_answers():
    image = {"image": {"format": "png", "source": {"bytes": b"x"}}}
    messages = [
        {"role": "user", "content": [{"text": "my email is taro@example.com"}, image]},
        {"role": "assistant", "content": [{"text": "https://example.com"}]},
    ]
    assert guard_user_texts(messages) == [
        {"role": "user", "content": [{"guardContent": {"text": {"text": "my email is taro@example.com"}}}, image]},
        {"role": "assistant", "content": [{"text": "https://example.com"}]},
    ]
