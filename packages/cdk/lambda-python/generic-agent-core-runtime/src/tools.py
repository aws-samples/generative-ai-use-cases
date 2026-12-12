"""Tool management for the agent core runtime."""

import json
import logging
import os
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import boto3
from mcp import StdioServerParameters, stdio_client
from strands import tool
from strands.tools.mcp import MCPClient

from . import sandbox
from .config import WORKSPACE_DIR, get_aws_credentials, get_uv_environment
from .user_files import MY_FOLDER_MARKER, MyFiles, agent_output_key, object_url, put_new_object, upload_new_object, workspace_file

# Import strands-agents code interpreter tool
try:
    from strands_tools.code_interpreter import AgentCoreCodeInterpreter

    CODE_INTERPRETER_AVAILABLE = True
except ImportError as e:
    CODE_INTERPRETER_AVAILABLE = False
    logger = logging.getLogger(__name__)
    logger.warning(f"Strands code interpreter tool not available: {e}")
    AgentCoreCodeInterpreter = None

logger = logging.getLogger(__name__)

# Larger files are not read into the conversation
MAX_MY_FILE_READ_BYTES = 512 * 1024

# AgentCore Web Search (InvokeWebSearch). The API accepts a query of up to
# 200 characters and 1 to 25 results.
WEB_SEARCH_ID = "web-search.v1"
WEB_SEARCH_MAX_QUERY_LENGTH = 200
WEB_SEARCH_MAX_RESULTS = 25


def _web_search_exclude_domains() -> list[str]:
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


def _create_mcp_client(server_name: str, server_config: dict, uv_env: dict) -> tuple[str, MCPClient | None]:
    """Create and start an MCP client (for parallel execution)"""
    try:
        client = MCPClient(
            lambda: stdio_client(
                StdioServerParameters(
                    command=server_config["command"],
                    args=server_config.get("args", []),
                    env={**uv_env, **server_config.get("env", {})},
                )
            )
        )
        client.start()
        return server_name, client
    except Exception as e:
        logger.error(f"Error creating MCP client for {server_name}: {e}")
        return server_name, None


class ToolManager:
    """Manages tools including MCP tools and built-in tools."""

    def __init__(self):
        self.mcp_tools = None
        self.session_id = None
        self.trace_id = None
        # The code interpreter of the current request, if code execution is on
        self.code_interpreter = None

    def set_session_info(self, session_id: str, trace_id: str):
        """Set session and trace IDs for tool operations"""
        self.session_id = session_id
        self.trace_id = trace_id

    def load_mcp_tools(self) -> list[Any]:
        """Load MCP tools from environment variable or mcp.json file"""
        if self.mcp_tools is not None:
            return self.mcp_tools

        try:
            # Log UV environment configuration
            uv_env = get_uv_environment()

            # Load from MCP_CONFIG_PATH
            mcp_config_path = os.environ.get("MCP_CONFIG_PATH")
            if mcp_config_path and os.path.exists(mcp_config_path):
                logger.info(f"Loading MCP configuration from {mcp_config_path}")
                with open(mcp_config_path) as f:
                    mcp_config = json.load(f)
                mcp_servers = mcp_config.get("mcpServers", {})
            else:
                return []

            mcp_clients = []

            with ThreadPoolExecutor() as executor:
                futures = [executor.submit(_create_mcp_client, name, config, uv_env) for name, config in mcp_servers.items()]
                for future in futures:
                    name, client = future.result()
                    if client:
                        mcp_clients.append(client)

            # Flatten the tools
            self.mcp_tools = sum([c.list_tools_sync() for c in mcp_clients], [])
            logger.info(f"Loaded {len(self.mcp_tools)} MCP tools")
            return self.mcp_tools

        except Exception as e:
            logger.error(f"Error loading MCP tools: {e}")
            self.mcp_tools = []
            return self.mcp_tools

    def load_mcp_tools_by_names(self, server_names: list[str]) -> list[Any]:
        """Load MCP tools from environment variable or mcp.json by server names"""
        if not server_names:
            return []

        try:
            # Log UV environment configuration
            uv_env = get_uv_environment()

            # Load from MCP_CONFIG_PATH
            mcp_config_path = os.environ.get("MCP_CONFIG_PATH")
            if mcp_config_path and os.path.exists(mcp_config_path):
                logger.info(f"Loading MCP configuration from {mcp_config_path}")
                with open(mcp_config_path) as f:
                    mcp_config = json.load(f)
                available_servers = mcp_config.get("mcpServers", {})
            else:
                return []

            logger.info(f"Found {len(available_servers)} available MCP servers")
            mcp_clients = []

            servers_to_load = {name: available_servers[name] for name in server_names if name in available_servers}

            with ThreadPoolExecutor() as executor:
                futures = [executor.submit(_create_mcp_client, name, config, uv_env) for name, config in servers_to_load.items()]
                for future in futures:
                    name, client = future.result()
                    if client:
                        mcp_clients.append(client)
                        logger.info(f"Successfully loaded MCP server: {name}")

            # Flatten the tools
            dynamic_tools = sum([c.list_tools_sync() for c in mcp_clients], [])
            logger.info(f"Loaded {len(dynamic_tools)} MCP tools from {len(mcp_clients)} servers")
            return dynamic_tools

        except Exception as e:
            logger.error(f"Error loading MCP tools by names: {e}")
            return []

    def get_upload_tool(self, user_sub: str | None, file_config: dict | None):
        """Get the S3 upload tool for one request's verified caller.

        The caller is bound into the tool rather than stored on this shared
        manager, so concurrent requests in one container never mix users.
        """
        config = file_config

        @tool
        def upload_file_to_s3_and_retrieve_s3_url(filepath: str) -> str:
            """Upload the file at /tmp/ws/* and retrieve the s3 path

            Args:
                filepath: The path to the uploading file
            """
            if not user_sub or not config:
                # Local testing without a GenU deployment
                logger.warning("No verified user or runtime config. S3 upload skipped.")
                return f"Local file path (S3 upload skipped): {filepath}"

            # A file made by the code interpreter is in its sandbox, not here.
            # Its bytes are uploaded as they are, without a copy on this disk.
            data = None
            if not os.path.exists(filepath) and self.code_interpreter is not None:
                data = sandbox.read_file(self.code_interpreter, filepath)
            # Anything else must be a regular file inside the workspace.
            real_path = workspace_file(filepath, WORKSPACE_DIR) if data is None else None

            bucket = config["fileBucket"]
            region = config["fileBucketRegion"]
            try:
                key = agent_output_key(user_sub, os.path.basename(real_path or filepath))

                s3 = boto3.client("s3", region_name=region)
                if data is not None:
                    put_new_object(s3, data, bucket, key)
                else:
                    upload_new_object(s3, real_path, bucket, key)

                return object_url(bucket, region, key)
            except Exception as e:
                logger.error(f"Error uploading file to S3: {e}")
                return f"Error uploading to S3: {str(e)}. Local file path: {filepath}"

        return upload_file_to_s3_and_retrieve_s3_url

    def get_my_files_tools(self, user_sub: str | None, file_config: dict | None) -> list[Any]:
        """Tools for the caller's own files (`users/<sub>/files/`), or none without a verified caller.

        As with the upload tool, the caller is bound into the tools, and a name
        from the model is only ever one file name under the caller's prefix.
        """
        files = MyFiles.for_caller(user_sub, file_config)
        if files is None:
            return []

        @tool
        def list_my_files() -> str:
            """List the user's own files (the files they keep in GenU, under "My Files").

            Returns one line per file: the path (folders separated by /), the size in bytes and
            when it was last changed.
            """
            lines = []
            for page in files.s3.get_paginator("list_objects_v2").paginate(Bucket=files.bucket, Prefix=files.prefix):
                for obj in page.get("Contents", []):
                    if obj["Key"].rsplit("/", 1)[-1] == MY_FOLDER_MARKER:
                        continue
                    lines.append(f"{files.name(obj['Key'])}\t{obj['Size']}\t{obj['LastModified'].isoformat()}")
            return "\n".join(lines) if lines else "The user has no files yet."

        @tool
        def read_my_file(name: str) -> str:
            """Read one of the user's own files as text.

            Args:
                name: The file's path, as list_my_files shows it, such as project/notes.md
            """
            obj = files.get(name)
            if obj is None:
                return f"There is no file named {name}. Call list_my_files to see the names."
            if obj["ContentLength"] > MAX_MY_FILE_READ_BYTES:
                return f"{name} is too large to read as text ({obj['ContentLength']} bytes; the limit is {MAX_MY_FILE_READ_BYTES})."
            try:
                return obj["Body"].read().decode("utf-8")
            except UnicodeDecodeError:
                return f"{name} is not a text file, so it cannot be read here."

        @tool
        def write_my_file(name: str, content: str, replace: bool = False) -> str:
            """Save text as one of the user's own files.

            A file that is already there is kept unless replace is true. Set replace only when the
            user asked to update that file; otherwise save under a new name.

            Args:
                name: The file's path, such as notes.md or project/notes.md (folders are made as needed)
                content: The whole text of the file
                replace: Replace the file if one is already at this path
            """
            key = files.key(name)
            return files.kept(key, replace) or files.put(key, content.encode("utf-8"), ContentType="text/plain; charset=utf-8")

        return [list_my_files, read_my_file, write_my_file]

    def get_my_files_sandbox_tools(self, user_sub: str | None, file_config: dict | None, code_interpreter) -> list[Any]:
        """Tools that move the caller's own files into the code interpreter's sandbox and back.

        The sandbox is this request's own, so code there sees only the files the
        model brings in from the caller's files, never anyone else's.
        """
        files = MyFiles.for_caller(user_sub, file_config)
        if files is None or code_interpreter is None:
            return []

        @tool
        def open_my_file_in_code_interpreter(name: str) -> str:
            """Copy one of the user's own files into the code interpreter, to work on it with code.

            Returns the path of the copy in the code interpreter. Save results back with
            save_code_interpreter_file_to_my_files.

            Args:
                name: The file's path, as list_my_files shows it, such as project/sales.csv
            """
            obj = files.get(name)
            if obj is None:
                return f"There is no file named {name}. Call list_my_files to see the names."
            key = files.key(name)
            paths = sandbox.put_attachments(code_interpreter, {os.path.basename(key): obj["Body"].read()})
            if not paths:
                return f"Could not copy {name} into the code interpreter."
            return f"Copied {files.name(key)} to {paths[0]} in the code interpreter."

        @tool
        def save_code_interpreter_file_to_my_files(path: str, name: str, replace: bool = False) -> str:
            """Save a file from the code interpreter as one of the user's own files.

            A file that is already there is kept unless replace is true. Set replace only when the
            user asked to update that file; otherwise save under a new name.

            Args:
                path: The file's path in the code interpreter, such as /tmp/ws/summary.csv
                name: The path to save it as in the user's files, such as project/summary.csv
                replace: Replace the file if one is already at this path
            """
            key = files.key(name)
            kept = files.kept(key, replace)
            if kept:
                return kept
            data = sandbox.read_file(code_interpreter, path)
            if data is None:
                return f"There is no file at {path} in the code interpreter."
            return files.put(key, data)

        return [open_my_file_in_code_interpreter, save_code_interpreter_file_to_my_files]

    def get_code_interpreter_tool(self) -> list[Any]:
        """Get code interpreter tool if available"""
        code_interpreter_tools = []

        if CODE_INTERPRETER_AVAILABLE and AgentCoreCodeInterpreter:
            try:
                aws_creds = get_aws_credentials()
                region = aws_creds.get("AWS_REGION", "us-east-1")
                code_interpreter = AgentCoreCodeInterpreter(region=region)
                self.code_interpreter = code_interpreter
                code_interpreter_tools.append(code_interpreter.code_interpreter)
                logger.info("Added code_interpreter tool (AgentCoreCodeInterpreter)")
            except Exception as e:
                logger.warning(f"Failed to initialize AgentCoreCodeInterpreter: {e}")

        return code_interpreter_tools

    def get_web_search_tool(self):
        """Get the web search tool, which calls AgentCore Web Search (InvokeWebSearch).

        Queries are processed within AWS. The domains in WEB_SEARCH_EXCLUDE_DOMAINS
        are excluded from every search, whatever the model asks for.
        """
        region = get_aws_credentials()["AWS_REGION"]
        client = boto3.client("bedrock-agentcore", region_name=region)
        exclude_domains = _web_search_exclude_domains()

        @tool
        def web_search(
            query: str,
            max_results: int = 10,
            include_domains: list[str] | None = None,
            published_after: str | None = None,
            published_before: str | None = None,
        ) -> str:
            """Search the web for current information with Amazon Bedrock AgentCore Web Search.

            Queries are processed within AWS and are not sent to third party search engines.
            Use this when an answer depends on recent or citable information, and cite the
            returned source URLs in the answer.

            Args:
                query: What to search for, up to 200 characters
                max_results: Number of results, from 1 to 25
                include_domains: Search only these domains, for example ["aws.amazon.com"]
                published_after: Only pages published on or after this date (YYYY-MM-DD)
                published_before: Only pages published on or before this date (YYYY-MM-DD)

            Returns:
                A JSON array of results with title, url, publishedAt and text
            """
            request: dict[str, Any] = {
                "webSearchId": WEB_SEARCH_ID,
                "searchQuery": query.strip()[:WEB_SEARCH_MAX_QUERY_LENGTH],
                "maxResults": min(max(int(max_results), 1), WEB_SEARCH_MAX_RESULTS),
            }
            filters: dict[str, Any] = {}
            domain_filter: dict[str, list[str]] = {}
            if include_domains:
                domain_filter["include"] = include_domains
            if exclude_domains:
                domain_filter["exclude"] = exclude_domains
            if domain_filter:
                filters["domainFilter"] = domain_filter
            date_filter = {key: value for key, value in (("publishedAfter", published_after), ("publishedBefore", published_before)) if value}
            if date_filter:
                filters["publishedDateFilter"] = date_filter
            if filters:
                request["filters"] = filters

            try:
                response = client.invoke_web_search(**request)
            except Exception as e:
                logger.warning(f"Web search failed: {e}")
                return f"Web search failed: {e}"

            results = [
                {
                    "title": result.get("title", ""),
                    "url": result.get("url", ""),
                    "publishedAt": result["publishedAt"].isoformat() if result.get("publishedAt") else None,
                    "text": result.get("text", ""),
                }
                for result in response.get("results", [])
            ]
            logger.info(f"Web search returned {len(results)} results")
            return json.dumps(results, ensure_ascii=False)

        return web_search

    def get_tools_with_options(
        self,
        code_execution_enabled: bool = False,
        web_search_enabled: bool = False,
        mcp_servers=None,
        user_sub: str | None = None,
        file_config: dict | None = None,
    ) -> list[Any]:
        """
        Get tools with optional code execution and MCP servers.

        Args:
            code_execution_enabled: Whether to include code interpreter tools
            web_search_enabled: Whether to include AgentCore Web Search tools
            mcp_servers: MCP server configurations
                - None: Load default MCP servers from mcp.json
                - []: Empty list, no MCP servers (File Upload only)
                - [...]: Load specified MCP servers
            user_sub: Verified caller; output files are stored under them
            file_config: Runtime config with the file bucket (None in local testing)

        Returns:
            List of all available tools
        """
        logger.info(f"get_tools_with_options called with code_execution_enabled={code_execution_enabled}, web_search_enabled={web_search_enabled}")
        logger.info(f"mcp_servers parameter: {mcp_servers} (type: {type(mcp_servers)})")

        all_tools = []
        self.code_interpreter = None

        # Handle MCP servers based on parameter
        if mcp_servers is None:
            # Load default MCP servers from mcp.json
            logger.info("Loading default MCP servers from mcp.json")
            mcp_tools = self.load_mcp_tools()
        elif isinstance(mcp_servers, list) and len(mcp_servers) == 0:
            # Empty list: no MCP servers
            logger.info("Empty MCP servers list provided, skipping MCP tools")
            mcp_tools = []
        elif isinstance(mcp_servers, list):
            # Load specified MCP servers by name
            logger.info(f"Loading {len(mcp_servers)} user-specified MCP servers by name")
            mcp_tools = self.load_mcp_tools_by_names(mcp_servers)
        else:
            # Fallback to default
            logger.warning(f"Unexpected mcp_servers type: {type(mcp_servers)}, using default")
            mcp_tools = self.load_mcp_tools()

        all_tools.extend(mcp_tools)

        # Add built-in tools (always included)
        upload_tool = self.get_upload_tool(user_sub, file_config)
        all_tools.append(upload_tool)

        # The caller's own files, when the caller is verified
        all_tools.extend(self.get_my_files_tools(user_sub, file_config))

        # Add code interpreter tools if enabled
        code_interpreter_tools = []
        if code_execution_enabled:
            code_interpreter_tools = self.get_code_interpreter_tool()
            all_tools.extend(code_interpreter_tools)
            # The caller's own files in the code interpreter's sandbox and back
            all_tools.extend(self.get_my_files_sandbox_tools(user_sub, file_config, self.code_interpreter))

        # Add web search tools if enabled
        web_search_tools = []
        if web_search_enabled:
            if os.environ.get("WEB_SEARCH_ENABLED") == "true":
                web_search_tools = [self.get_web_search_tool()]
                all_tools.extend(web_search_tools)
            else:
                logger.warning("Web search is not enabled for this deployment, skipping the web search tool")

        # Log final tool count
        logger.info(f"Total tools loaded: {len(all_tools)} (MCP: {len(mcp_tools)}, Built-in: 1, Code Interpreter: {len(code_interpreter_tools)} - {'enabled' if code_execution_enabled else 'disabled'}, Web Search: {len(web_search_tools)} - {'enabled' if web_search_enabled else 'disabled'})")

        return all_tools
