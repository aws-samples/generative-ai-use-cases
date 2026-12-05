"""The agents use GenU's guardrail only when agentCoreGuardrailEnabled passes it in."""

from src.config import get_guardrail_params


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
