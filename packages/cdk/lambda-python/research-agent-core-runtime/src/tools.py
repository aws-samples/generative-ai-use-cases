"""Tool management for the research agent core runtime."""

import logging
import os
from typing import Any, Dict
import json

logger = logging.getLogger(__name__)


BRAVE_PREFIX = "brave-search"
TAVILY_SERVER = "tavily-remote-mcp"


def _missing_api_key(name: str, config: dict[str, Any]) -> bool:
    """Whether a Brave Search or Tavily server is left with an empty API key.

    Looks at the server's own config after the keys from the environment are
    injected, so a key written in mcp.json counts too. A server that passes its
    key some other way is kept.
    """
    if name.startswith(BRAVE_PREFIX):
        env = config.get("env") or {}
        return "BRAVE_API_KEY" in env and not env["BRAVE_API_KEY"]
    if name == TAVILY_SERVER:
        for arg in config.get("args", []):
            if isinstance(arg, str) and "tavilyApiKey=" in arg:
                return not arg.split("tavilyApiKey=", 1)[1].split("&", 1)[0]
    return False


def without_unconfigured_search(servers: Dict[str, Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    """The servers without Brave Search and Tavily when their API key is empty."""
    return {name: config for name, config in servers.items() if not _missing_api_key(name, config)}


def search_tools_note(servers: Dict[str, Any], web_search_tool: str | None) -> str:
    """Tells the agent which web search tools this deployment has.

    The mode prompts name Brave Search and Tavily; when one is missing, the
    agent uses what is there instead.
    """
    available = []
    if any(name.startswith(BRAVE_PREFIX) for name in servers):
        available.append("Brave Search")
    if TAVILY_SERVER in servers:
        available.append("Tavily")
    if web_search_tool:
        available.append(f"AgentCore Web Search (`{web_search_tool}`)")
    missing = [name for name in ("Brave Search", "Tavily") if name not in available]
    if not missing:
        return ""
    if not available:
        return f"""

## Web search in this environment
- No web search tool is available ({", ".join(missing)} included). Where the instructions say to search the web, use the AWS documentation tools and WebFetch, and say that web search was not available.
"""
    return f"""

## Web search in this environment
- Available: {", ".join(available)}. Not available: {", ".join(missing)}.
- Where the instructions name {" or ".join(missing)}, use {available[0]} instead, with the same care (search one query at a time and cite the sources).
"""


class ToolManager:
    """Manages MCP server configurations."""

    def __init__(self):
        self.session_id = None
        self.trace_id = None

    def set_session_info(self, session_id: str, trace_id: str):
        """Set session and trace IDs for tool operations"""
        self.session_id = session_id
        self.trace_id = trace_id

    def get_mcp_config(self, mcp_servers: list[str] | None = None) -> Dict[str, Dict[str, Any]]:
        """
        Get MCP server configurations.
        
        Args:
            mcp_servers: Optional list of MCP server names to load.
                        If None, loads default configuration from mcp.json.
                        If empty list, returns empty config.
        
        Returns:
            Dict of MCP server configurations with API keys injected
        """
        if isinstance(mcp_servers, list) and len(mcp_servers) == 0:
            return {}
        
        # Load from MCP_CONFIG_PATH or use default
        mcp_config_path = os.environ.get("MCP_CONFIG_PATH")
        
        if mcp_config_path and os.path.exists(mcp_config_path):
            with open(mcp_config_path) as f:
                mcp_config = json.load(f)
            available_servers = mcp_config.get("mcpServers", {})
        else:
            available_servers = self._get_default_mcp_config()
        
        # Inject API keys from environment variables
        self._inject_api_keys(available_servers)
        # Leave out the search servers whose API key is not set: they cannot
        # work, and starting them only slows the agent down
        available_servers = without_unconfigured_search(available_servers)
        
        # Filter by requested servers if specified
        if mcp_servers is not None:
            filtered_servers = {
                name: config
                for name, config in available_servers.items()
                if name in mcp_servers
            }
            return filtered_servers
        
        return available_servers

    def _inject_api_keys(self, servers: Dict[str, Dict[str, Any]]):
        """Inject API keys from environment variables into MCP server configs"""
        
        # Brave Search API Key - inject into all brave-search-* servers
        brave_api_key = os.getenv("BRAVE_API_KEY", "")
        if brave_api_key:
            for server_name in servers.keys():
                if server_name.startswith("brave-search"):
                    if "env" not in servers[server_name]:
                        servers[server_name]["env"] = {}
                    servers[server_name]["env"]["BRAVE_API_KEY"] = brave_api_key
        
        # Tavily API Key
        tavily_api_key = os.getenv("TAVILY_API_KEY", "")
        if tavily_api_key and "tavily-remote-mcp" in servers:
            args = servers["tavily-remote-mcp"].get("args", [])
            for i, arg in enumerate(args):
                if isinstance(arg, str) and "tavilyApiKey=" in arg:
                    args[i] = arg.replace("tavilyApiKey=", f"tavilyApiKey={tavily_api_key}")

    def _get_default_mcp_config(self) -> Dict[str, Dict[str, Any]]:
        """Get default MCP server configuration"""
        config = {}
        
        # Brave Search MCP (single instance)
        brave_api_key = os.getenv("BRAVE_API_KEY", "")
        if brave_api_key:
            config["brave-search"] = {
                "command": "npx",
                "args": ["-y", "@brave/brave-search-mcp-server"],
                "env": {"BRAVE_API_KEY": brave_api_key}
            }
        
        # AWS Knowledge MCP Server (HTTP direct - no uvx wrapper for better performance)
        config["aws-knowledge-mcp-server"] = {
            "url": "https://knowledge-mcp.global.api.aws",
            "type": "http"
        }
        
        # Time MCP Server
        config["time-mcp-server"] = {
            "command": "uvx",
            "args": ["mcp-server-time"]
        }
        
        # Tavily Remote MCP (optional, single key)
        tavily_api_key = os.getenv("TAVILY_API_KEY", "")
        if tavily_api_key:
            config["tavily-remote-mcp"] = {
                "command": "npx",
                "args": ["-y", "mcp-remote", f"https://mcp.tavily.com/mcp/?tavilyApiKey={tavily_api_key}"],
                "env": {}
            }
        
        return config
