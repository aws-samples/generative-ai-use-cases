"""Agents tag their model calls with the user and use case, as the Lambda functions do."""

from src.config import get_request_metadata


def test_agent_builder_with_user():
    assert get_request_metadata("97145a08-8051-7074-d56d-043393c20df4", "agent-1") == {
        "genu": "genu",
        "genu_user": "97145a08-8051-7074-d56d-043393c20df4",
        "genu_usecase": "agent-builder",
    }


def test_agentcore_use_case_without_agent_id():
    assert get_request_metadata("abc", None)["genu_usecase"] == "agent-core"


def test_no_user_without_verified_sub():
    assert get_request_metadata(None, "agent-1") == {"genu": "genu", "genu_usecase": "agent-builder"}


def test_unsafe_characters_are_dropped():
    assert get_request_metadata("a b/c:d", None)["genu_user"] == "abcd"
