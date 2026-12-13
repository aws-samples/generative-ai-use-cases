"""Agents write math the way the chat screens render it."""

from src.config import MATH_SYSTEM_PROMPT, get_system_prompt


def test_every_agent_gets_the_math_instruction():
    for prompt in (get_system_prompt(), get_system_prompt("You answer questions about invoices.")):
        assert MATH_SYSTEM_PROMPT in prompt


def test_the_instruction_keeps_the_latex_delimiters_and_no_single_dollar():
    assert "\\( ... \\)" in MATH_SYSTEM_PROMPT
    assert "\\[ ... \\]" in MATH_SYSTEM_PROMPT
    assert "never a single $" in MATH_SYSTEM_PROMPT
    assert "\\lvert" in MATH_SYSTEM_PROMPT


def test_the_user_prompt_comes_first():
    prompt = get_system_prompt("You answer questions about invoices.")
    assert prompt.startswith("You answer questions about invoices.")
