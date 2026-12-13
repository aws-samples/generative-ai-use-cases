"""What an Agent Builder agent remembers about a user, past one conversation.

Recalling and recording are left to Strands' MemoryManager with the AgentCore
Memory stores of bedrock-agentcore. Before each user turn it searches the
user's facts and preferences and folds what it finds into that turn's model
input, without adding it to the conversation. The turn itself (what the user
wrote and the answer, without tool traffic or attachments) is sent to
AgentCore, which draws long-term memories from it in the background. Only the
messages added during this request are sent, so the history that the browser
sends again with every request is not recorded twice.

Memory belongs to one user of one agent. The actor is built from the subject
of the caller's verified token and the agent id, so a request can neither read
nor delete another user's memory, nor carry what a user told one agent into
another. A caller the runtime could not identify has no memory at all, rather
than sharing one with everybody else.

The namespaces match AGENT_MEMORY_NAMESPACES in generic-agent-core.ts, where
the strategies are created.
"""

from __future__ import annotations

import json
import logging
import os
import re
from typing import Any

import boto3
from bedrock_agentcore.memory.integrations.strands.memorystore import create_agentcore_memory_stores
from strands.memory import MemoryManager, MemoryMessageFilter

logger = logging.getLogger(__name__)

MEMORY_ID = os.environ.get("AGENT_MEMORY_ID", "")
KINDS = ("preferences", "facts")
# Most of what is searched per kind and user turn
RECALL_TOP_K = 5
# Only the words are remembered: not tool calls and results, attachments, or
# the model's reasoning.
NOT_REMEMBERED = MemoryMessageFilter(exclude=["toolUse", "toolResult", "image", "document", "video", "reasoningContent", "cachePoint"])
LIST_LIMIT = 200

_client = None


def enabled() -> bool:
    return bool(MEMORY_ID)


def _agentcore():
    global _client
    if _client is None:
        _client = boto3.client("bedrock-agentcore", region_name=os.environ.get("AWS_REGION"))
    return _client


def _safe(value: str, limit: int) -> str:
    """Letters, digits, hyphens and underscores: what actor and session ids allow."""
    return re.sub(r"[^a-zA-Z0-9_-]", "-", value)[:limit].strip("-") or "unknown"


def actor_id(user_sub: str, agent_id: str) -> str:
    """One user of one agent."""
    return _safe(f"u-{user_sub}_a-{agent_id}", 255)


def session_id(value: str | None) -> str:
    return _safe(value or "default", 100)


def namespace(kind: str, actor: str) -> str:
    return f"/genu/{kind}/{actor}"


def _text(record: dict) -> str:
    content = record.get("content") or {}
    return content.get("text", "") if isinstance(content, dict) else str(content)


def _readable(kind: str, text: str) -> str:
    """A record as the memory screen shows it.

    AgentCore stores a preference as JSON; the screen shows the preference
    itself. What the agent recalls is left as stored.
    """
    if kind == "preferences":
        try:
            parsed = json.loads(text)
        except ValueError:
            return text
        if isinstance(parsed, dict) and isinstance(parsed.get("preference"), str):
            return parsed["preference"]
    return text


def _owns(record: dict, actor: str) -> bool:
    """Whether a record is filed under this actor (checked before deleting it).

    The actor has to be a whole part of the namespace: as a substring,
    u-x_a-agent-1 would also own the records of u-x_a-agent-10.
    """
    return any(actor in ns.split("/") for ns in record.get("namespaces", []))


# ---------- during a conversation ----------


def manager(user_sub: str | None, agent_id: str | None, session: str | None) -> MemoryManager | None:
    """The memory of this user of this agent, for one request. None without memory."""
    if not (enabled() and user_sub and agent_id):
        return None
    stores = create_agentcore_memory_stores(
        memory_id=MEMORY_ID,
        actor_id=actor_id(user_sub, agent_id),
        session_id=session_id(session),
        namespaces=[{"namespace": f"/genu/{kind}/{{actorId}}", "max_search_results": RECALL_TOP_K} for kind in KINDS],
        # One store sends the turns; AgentCore files what it draws from them
        # under both namespaces.
        extraction={"filter": NOT_REMEMBERED},
        region_name=os.environ.get("AWS_REGION"),
    )
    # Recalled before each user turn only; the agent gets no memory tools
    return MemoryManager(stores=stores, search_tool_config=False)


# ---------- the user's own view of their memory ----------


def _all_records(kind: str, actor: str) -> list[dict]:
    """Every record of one kind that this actor owns, in no particular order."""
    records, token = [], None
    while True:
        params: dict[str, Any] = {"memoryId": MEMORY_ID, "namespace": namespace(kind, actor), "maxResults": 100}
        if token:
            params["nextToken"] = token
        r = _agentcore().list_memory_records(**params)
        records += [x for x in r.get("memoryRecordSummaries", []) if _owns(x, actor)]
        token = r.get("nextToken")
        if not token:
            return records


def _created_at(record: dict) -> str:
    value = record.get("createdAt", "")
    return value.isoformat() if hasattr(value, "isoformat") else str(value)


def list_memories(user_sub: str, agent_id: str) -> dict[str, list[dict]]:
    """What this user's agent remembers, by kind, the newest LIST_LIMIT of each."""
    actor = actor_id(user_sub, agent_id)
    out: dict[str, list[dict]] = {}
    for kind in KINDS:
        # Sorted before it is cut, so that the newest are the ones shown
        records = sorted(_all_records(kind, actor), key=_created_at, reverse=True)[:LIST_LIMIT]
        out[kind] = [{"id": x["memoryRecordId"], "text": _readable(kind, _text(x)), "createdAt": _created_at(x)} for x in records]
    return out


def delete_memory(user_sub: str, agent_id: str, record_id: str) -> bool:
    """Delete one memory, only if it is this user's (of this agent)."""
    actor = actor_id(user_sub, agent_id)
    try:
        record = _agentcore().get_memory_record(memoryId=MEMORY_ID, memoryRecordId=record_id)["memoryRecord"]
    except Exception as e:  # noqa: BLE001
        logger.warning(f"Memory record {record_id} not found: {e}")
        return False
    if not _owns(record, actor):
        logger.warning(f"Refused to delete memory record {record_id}: not the caller's")
        return False
    _agentcore().delete_memory_record(memoryId=MEMORY_ID, memoryRecordId=record_id)
    return True


def delete_all(user_sub: str, agent_id: str) -> dict[str, int]:
    """Forget everything about this user in this agent: long-term memories and the recorded turns."""
    actor = actor_id(user_sub, agent_id)
    # Every record, not only those the screen lists
    ids = [x["memoryRecordId"] for kind in KINDS for x in _all_records(kind, actor)]
    for i in range(0, len(ids), 100):
        _agentcore().batch_delete_memory_records(memoryId=MEMORY_ID, records=[{"memoryRecordId": rid} for rid in ids[i : i + 100]])
    events = 0
    token = None
    while True:
        params: dict[str, Any] = {"memoryId": MEMORY_ID, "actorId": actor, "maxResults": 100}
        if token:
            params["nextToken"] = token
        r = _agentcore().list_sessions(**params)
        for s in r.get("sessionSummaries", []):
            ev_token = None
            while True:
                ep: dict[str, Any] = {"memoryId": MEMORY_ID, "actorId": actor, "sessionId": s["sessionId"], "maxResults": 100}
                if ev_token:
                    ep["nextToken"] = ev_token
                er = _agentcore().list_events(**ep)
                for ev in er.get("events", []):
                    _agentcore().delete_event(memoryId=MEMORY_ID, actorId=actor, sessionId=s["sessionId"], eventId=ev["eventId"])
                    events += 1
                ev_token = er.get("nextToken")
                if not ev_token:
                    break
        token = r.get("nextToken")
        if not token:
            break
    return {"records": len(ids), "events": events}


def handle_action(action: str, user_sub: str | None, agent_id: str | None, record_id: str | None = None) -> dict:
    """The memory screen's requests: list, delete one, delete all."""
    if not enabled():
        return {"error": "Memory is not enabled"}
    if not user_sub:
        return {"error": "The caller could not be identified"}
    if not agent_id:
        return {"error": "agent_id is required"}
    if action == "list":
        return {"memories": list_memories(user_sub, agent_id)}
    if action == "delete":
        if not record_id:
            return {"error": "record_id is required"}
        return {"deleted": delete_memory(user_sub, agent_id, record_id)}
    if action == "delete_all":
        return {"deleted": delete_all(user_sub, agent_id)}
    return {"error": f"Unknown memory action: {action}"}
