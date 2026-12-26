"""Configuration and environment setup for the agent core runtime."""

import json
import logging
import os
import re
from typing import Any

# Configure root logger
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)

WORKSPACE_DIR = "/tmp/ws"

DEFAULT_MAX_ITERATIONS = 20

FIXED_SYSTEM_PROMPT = f"""## About File Output
- You are running on AWS Bedrock AgentCore. Therefore, when writing files, always write them under `{WORKSPACE_DIR}`.
- Similarly, if you need a workspace, please use the `{WORKSPACE_DIR}` directory. Do not ask the user about their current workspace. It's always `{WORKSPACE_DIR}`.
- Also, users cannot directly access files written under `{WORKSPACE_DIR}`. So when submitting these files to users, *always upload them to S3 using the `upload_file_to_s3_and_retrieve_s3_url` tool and provide the S3 URL*. The S3 URL must be included in the final output.
- If the output file is an image file, the S3 URL output must be in Markdown format.
"""

# The chat screens render \( \) and \[ \] and $$ as math; a single $ stays
# text, so that prices do not turn into math
MATH_SYSTEM_PROMPT = r"""## About Math
- Write math as \( ... \) inline, and $$...$$ or \[ ... \] on their own lines (never a single $). Inside a table, write \lvert ... \rvert instead of |.
"""

CODE_INTERPRETER_PROMPT = f"""## About the Code Interpreter
- The code interpreter runs in a sandbox of its own. Write the files you make there under `{WORKSPACE_DIR}` too, and upload them with `upload_file_to_s3_and_retrieve_s3_url` by the same path: it fetches them from the sandbox. Do not read them back with `readFiles` to deliver them.
- The sandbox cannot reach the internet, so `pip install` fails. Use the libraries already installed.
"""


def get_code_interpreter_prompt(attachment_paths: list[str]) -> str:
    """What the model needs to know to work on files with the code interpreter"""
    prompt = CODE_INTERPRETER_PROMPT
    prompt += "- matplotlib is set up to draw Japanese, Chinese and Korean text before your first code runs. Do not change the font or translate labels to avoid missing glyphs.\n"
    if attachment_paths:
        listed = "\n".join(f"  - `{path}`" for path in attachment_paths)
        prompt += f"- The files the user attached are in the sandbox as they are. Open these rather than recreating them from the text you were shown:\n{listed}\n"
    return prompt


# Appended when the web search tool is enabled.
# The acceptable use of the Web Search Tool requires that source citations and
# links provided with each search result are retained and displayed to the user.
WEB_SEARCH_SYSTEM_PROMPT = """## About Web Search
- When a question depends on current information, use the web search tool before answering.
- You MUST cite the sources you used. Write each citation as a Markdown link in the form `[title](url)`, and include the publication date when it is available.
- Never present search results without their source links.
"""


def get_aws_credentials() -> dict[str, str]:
    """Get AWS credentials from environment or IAM role"""
    credentials = {}

    if "AWS_ACCESS_KEY_ID" in os.environ:
        credentials["AWS_ACCESS_KEY_ID"] = os.environ["AWS_ACCESS_KEY_ID"]
    if "AWS_SECRET_ACCESS_KEY" in os.environ:
        credentials["AWS_SECRET_ACCESS_KEY"] = os.environ["AWS_SECRET_ACCESS_KEY"]
    if "AWS_SESSION_TOKEN" in os.environ:
        credentials["AWS_SESSION_TOKEN"] = os.environ["AWS_SESSION_TOKEN"]

    credentials["AWS_REGION"] = os.environ.get("AWS_REGION", "us-east-1")

    return credentials


def get_uv_environment() -> dict[str, str]:
    """Get UV environment with AWS credentials"""
    aws_creds = get_aws_credentials()
    return {
        "UV_NO_CACHE": "1",
        "UV_PYTHON": "/usr/local/bin/python",
        "UV_TOOL_DIR": "/tmp/.uv/tool",
        "UV_TOOL_BIN_DIR": "/tmp/.uv/tool/bin",
        "UV_PROJECT_ENVIRONMENT": "/tmp/.venv",
        "npm_config_cache": "/tmp/.npm",
        **aws_creds,
    }


DOCUMENT_SEARCH_SYSTEM_PROMPT = """
When a question may depend on the organization's own documents, search them with the search_documents tool before answering.
Answer from what the documents say, and cite each document you use by copying its cite_as (a Markdown link) as it is.
If the documents do not answer the question, say so instead of guessing.
"""


def get_system_prompt(user_system_prompt: str = None, web_search_enabled: bool = False, document_search_enabled: bool = False) -> str:
    """Combine user system prompt with fixed system prompt"""
    prompts = []
    if user_system_prompt:
        prompts.append(user_system_prompt)
    prompts.append(FIXED_SYSTEM_PROMPT)
    prompts.append(MATH_SYSTEM_PROMPT)
    if web_search_enabled:
        prompts.append(WEB_SEARCH_SYSTEM_PROMPT)
    if document_search_enabled:
        prompts.append(DOCUMENT_SEARCH_SYSTEM_PROMPT)
    return "\n".join(prompts)


def extract_model_info(model_info: Any) -> tuple[str, str]:
    """Extract model ID and region from model info"""
    aws_creds = get_aws_credentials()

    if isinstance(model_info, str):
        model_id = model_info
        region = aws_creds.get("AWS_REGION", "us-east-1")
    else:
        model_id = model_info.get("modelId", "us.anthropic.claude-3-5-sonnet-20241022-v2:0")
        region = model_info.get("region", aws_creds.get("AWS_REGION", "us-east-1"))

    return model_id, region


def get_max_iterations() -> int:
    """Get maximum iterations from environment or default to {DEFAULT_MAX_ITERATIONS}"""
    try:
        return int(os.environ.get("MAX_ITERATIONS", DEFAULT_MAX_ITERATIONS))
    except ValueError:
        logger.warning(f"Invalid MAX_ITERATIONS value. Defaulting to {DEFAULT_MAX_ITERATIONS}.")
        return DEFAULT_MAX_ITERATIONS


# CRI (Cross-Region Inference) prefix pattern
CRI_PREFIX_PATTERN = re.compile(r"^(global|us|eu|apac|jp)\.")

# Prompt caching configuration
# Based on: https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html
# Load from environment variable (injected by CDK from TypeScript definition)
_supported_cache_fields_env = os.environ.get("SUPPORTED_CACHE_FIELDS")
if _supported_cache_fields_env:
    SUPPORTED_CACHE_FIELDS: dict[str, list[str]] = json.loads(_supported_cache_fields_env)
else:
    # Fallback if environment variable is not set (should not happen in production)
    logger.warning("SUPPORTED_CACHE_FIELDS not found in environment, using empty fallback")
    SUPPORTED_CACHE_FIELDS: dict[str, list[str]] = {}


def get_supported_cache_fields(model_id: str) -> list[str]:
    """Get supported cache fields for a model (removes CRI prefix before lookup)"""
    base_model_id = CRI_PREFIX_PATTERN.sub("", model_id)
    return SUPPORTED_CACHE_FIELDS.get(base_model_id, [])


# Output token limit of each model, as the Converse path sets it (from CDK)
MODEL_MAX_TOKENS: dict[str, int] = json.loads(os.environ.get("MODEL_MAX_TOKENS") or "{}")


def get_max_tokens(model_id: str) -> int | None:
    """The output token limit for a model, or None to leave Bedrock's default (4,096)"""
    return MODEL_MAX_TOKENS.get(model_id)


def supports_prompt_cache(model_id: str) -> bool:
    """Check if a model supports prompt caching (system or messages)"""
    return len(get_supported_cache_fields(model_id)) > 0


def supports_tools_cache(model_id: str) -> bool:
    """Check if a model supports tools caching"""
    return "tools" in get_supported_cache_fields(model_id)


# Reasoning ("think deeply") as the chat screens send it in the model info.
# The fields follow the chat's Bedrock request (createConverseCommandInput in
# packages/cdk/lambda/utils/models.ts), so an agent thinks as the chat does.
REASONING_EFFORTS = {"low", "medium", "high", "xhigh", "max"}


def get_reasoning_request_fields(model_info: Any) -> dict[str, Any] | None:
    """Bedrock request fields that turn on reasoning, or None to leave it off.

    `model_info["modelParameters"]["reasoningConfig"]` is the chat's setting:
    `{"type": "adaptive", "effort": "high"}` for models with adaptive thinking
    (Claude Opus 4.6+), or `{"type": "enabled", "budgetTokens": 4096}` for
    extended thinking (Claude 3.7 Sonnet, Claude 4 to 4.5). The screens send it
    only for models that reason; anything else leaves reasoning off.
    """
    params = model_info.get("modelParameters") if isinstance(model_info, dict) else None
    config = params.get("reasoningConfig") if isinstance(params, dict) else None
    if not isinstance(config, dict):
        return None

    if config.get("type") == "adaptive":
        effort = config.get("effort")
        return {
            # Opus 4.7+ and the 5.x models return no thinking text without display
            "thinking": {"type": "adaptive", "display": "summarized"},
            "output_config": {"effort": effort if effort in REASONING_EFFORTS else "high"},
        }

    if config.get("type") == "enabled":
        budget = config.get("budgetTokens")
        if not isinstance(budget, int) or isinstance(budget, bool) or budget <= 0:
            return None
        return {"reasoning_config": {"type": "enabled", "budget_tokens": budget}}

    return None
