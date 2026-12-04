"""AgentCore Web Search for the research agent.

The research agent runs on the Claude Agent SDK, whose tools come from MCP
servers. This module serves AgentCore Web Search (InvokeWebSearch) as an
in-process MCP server, so it needs no API key and no extra process.
"""

import asyncio
import json
import logging
import os
from typing import Any

import boto3

logger = logging.getLogger(__name__)

SERVER_NAME = "agentcore-web-search"
TOOL_NAME = "web_search"
# The name the Claude Agent SDK gives the tool, for allowed_tools
ALLOWED_TOOL_NAME = f"mcp__{SERVER_NAME}__{TOOL_NAME}"

# The API accepts a query of up to 200 characters and 1 to 25 results.
WEB_SEARCH_ID = "web-search.v1"
WEB_SEARCH_MAX_QUERY_LENGTH = 200
WEB_SEARCH_MAX_RESULTS = 25

# Appended to the mode's system prompt when the tool is on.
# The acceptable use of the Web Search Tool requires that source citations and
# links provided with each search result are retained and displayed to the user.
WEB_SEARCH_SYSTEM_PROMPT = f"""

## AgentCore Web Search
- The `{ALLOWED_TOOL_NAME}` tool searches the web with Amazon Bedrock AgentCore Web Search. Queries are processed within AWS.
- Use it for general and recent information. When Brave Search or Tavily is not available, use it in their place.
- It can narrow results to domains (`include_domains`) and to publication dates (`published_after`, `published_before`, YYYY-MM-DD).
- You MUST cite the sources you used as Markdown links `[title](url)`, with the publication date when it is available. Never present search results without their source links.
"""

INPUT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "query": {"type": "string", "description": "What to search for, up to 200 characters"},
        "max_results": {"type": "integer", "description": "Number of results, from 1 to 25. Defaults to 10"},
        "include_domains": {
            "type": "array",
            "items": {"type": "string"},
            "description": 'Search only these domains, for example ["aws.amazon.com"]',
        },
        "published_after": {"type": "string", "description": "Only pages published on or after this date (YYYY-MM-DD)"},
        "published_before": {"type": "string", "description": "Only pages published on or before this date (YYYY-MM-DD)"},
    },
    "required": ["query"],
}


def web_search_enabled() -> bool:
    return os.environ.get("WEB_SEARCH_ENABLED", "").lower() == "true"


def exclude_domains() -> list[str]:
    """Domains excluded from every web search, from WEB_SEARCH_EXCLUDE_DOMAINS (a JSON array)."""
    raw = os.environ.get("WEB_SEARCH_EXCLUDE_DOMAINS", "").strip()
    if not raw:
        return []
    try:
        domains = json.loads(raw)
    except json.JSONDecodeError:
        logger.warning("WEB_SEARCH_EXCLUDE_DOMAINS is not a JSON array, ignoring it")
        return []
    if not isinstance(domains, list):
        logger.warning("WEB_SEARCH_EXCLUDE_DOMAINS is not a JSON array, ignoring it")
        return []
    return [d for d in domains if isinstance(d, str) and d]


def build_request(args: dict[str, Any], excluded: list[str]) -> dict[str, Any]:
    """The InvokeWebSearch request for the tool's arguments.

    The excluded domains always apply, whatever the model asks for.
    """
    try:
        max_results = int(args.get("max_results") or 10)
    except (TypeError, ValueError):
        max_results = 10
    request: dict[str, Any] = {
        "webSearchId": WEB_SEARCH_ID,
        "searchQuery": str(args.get("query", "")).strip()[:WEB_SEARCH_MAX_QUERY_LENGTH],
        "maxResults": min(max(max_results, 1), WEB_SEARCH_MAX_RESULTS),
    }
    filters: dict[str, Any] = {}
    domain_filter: dict[str, list[str]] = {}
    include = args.get("include_domains")
    if isinstance(include, str):
        # One domain given as a string, not a list
        include = [include]
    if include:
        domain_filter["include"] = [d for d in include if isinstance(d, str) and d]
    if excluded:
        domain_filter["exclude"] = excluded
    if domain_filter:
        filters["domainFilter"] = domain_filter
    date_filter = {key: args[name] for key, name in (("publishedAfter", "published_after"), ("publishedBefore", "published_before")) if args.get(name)}
    if date_filter:
        filters["publishedDateFilter"] = date_filter
    if filters:
        request["filters"] = filters
    return request


def format_results(response: dict[str, Any]) -> str:
    results = [
        {
            "title": result.get("title", ""),
            "url": result.get("url", ""),
            "publishedAt": result["publishedAt"].isoformat() if result.get("publishedAt") else None,
            "text": result.get("text", ""),
        }
        for result in response.get("results", [])
    ]
    return json.dumps(results, ensure_ascii=False)


def create_web_search_server(region: str, client: Any = None):
    """The in-process MCP server with the web_search tool, for ClaudeAgentOptions.mcp_servers."""
    from claude_agent_sdk import create_sdk_mcp_server, tool

    client = client or boto3.client("bedrock-agentcore", region_name=region)
    excluded = exclude_domains()

    @tool(
        TOOL_NAME,
        "Search the web for current information with Amazon Bedrock AgentCore Web Search. Returns a JSON array of results with title, url, publishedAt and text. Cite the source URLs.",
        INPUT_SCHEMA,
    )
    async def web_search(args: dict[str, Any]) -> dict[str, Any]:
        try:
            # boto3 blocks: run it off the event loop, which also serves the
            # response stream and the other tools
            response = await asyncio.to_thread(client.invoke_web_search, **build_request(args, excluded))
        except Exception as e:
            logger.warning(f"Web search failed: {e}")
            return {"content": [{"type": "text", "text": f"Web search failed: {e}"}], "is_error": True}
        text = format_results(response)
        logger.info(f"Web search returned {len(response.get('results', []))} results")
        return {"content": [{"type": "text", "text": text}]}

    return create_sdk_mcp_server(name=SERVER_NAME, version="1.0.0", tools=[web_search])
