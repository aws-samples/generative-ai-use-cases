"""Configuration management for the research agent core runtime."""

import logging
import os
from typing import Tuple

logger = logging.getLogger(__name__)

# Workspace directory
WORKSPACE_DIR = "/tmp/ws"


def extract_model_info(model_info: dict) -> Tuple[str, str]:
    """Extract model ID and region from model info"""
    model_id = model_info.get("modelId", "global.anthropic.claude-sonnet-4-5-20250929-v1:0")
    region = model_info.get("region", "us-east-1")
    return model_id, region


def get_max_iterations() -> int:
    """Get maximum iteration count from environment"""
    return int(os.getenv("MAX_ITERATIONS", "200"))


# Reasoning ("think deeply") as the chat screens send it in the model info,
# turned into the Claude Agent SDK's options. The same setting as the chat's
# Bedrock request (createConverseCommandInput in lambda/utils/models.ts).
REASONING_EFFORTS = {"low", "medium", "high", "xhigh", "max"}


def get_thinking_options(model_info: dict | None) -> dict:
    """ClaudeAgentOptions fields for the reasoning setting, or {} for none.

    `model_info["modelParameters"]["reasoningConfig"]` is the chat's setting:
    `{"type": "adaptive", "effort": "high"}` or
    `{"type": "enabled", "budgetTokens": 4096}`. The thinking text is asked
    for summarized: newer models return none unless asked (display).
    """
    params = model_info.get("modelParameters") if isinstance(model_info, dict) else None
    config = params.get("reasoningConfig") if isinstance(params, dict) else None
    if not isinstance(config, dict):
        return {}

    if config.get("type") == "adaptive":
        effort = config.get("effort")
        return {
            "thinking": {"type": "adaptive", "display": "summarized"},
            "effort": effort if effort in REASONING_EFFORTS else "high",
        }

    if config.get("type") == "enabled":
        budget = config.get("budgetTokens")
        if not isinstance(budget, int) or isinstance(budget, bool) or budget <= 0:
            return {}
        return {"thinking": {"type": "enabled", "budget_tokens": budget, "display": "summarized"}}

    return {}
