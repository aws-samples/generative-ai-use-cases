"""What an agent remembers about a user, and who can reach it.

The tests that matter are the ones about whose memory a request touches: one
user's memory must not be read or deleted by another, nor carried from one
agent to another. AgentCore itself is replaced by a fake that keeps what it is
given.
"""

import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from starlette.testclient import TestClient

import app as app_module
from src import memory

ME = "5704ea68-5021-70a5-cf9b-d6008ea5cbe1"
SOMEONE_ELSE = "11111111-2222-3333-4444-555555555555"
AGENT = "agent-1"
OTHER_AGENT = "agent-2"


class FakeAgentCore:
    """Keeps records by namespace, and events by actor and session."""

    def __init__(self):
        self.records = {}  # id -> record
        self.events = []  # (actor, session, payload)
        self.deleted = []

    def add(self, rid, namespace, text, created_at=None):
        self.records[rid] = {
            "memoryRecordId": rid,
            "content": {"text": text},
            "namespaces": [namespace],
            "createdAt": created_at or datetime(2026, 11, 1, tzinfo=UTC),
        }

    def _match(self, r, namespace=None, namespacePath=None):
        return any(ns == namespace or (namespacePath and ns.startswith(namespacePath)) for ns in r["namespaces"])

    def retrieve_memory_records(self, memoryId, searchCriteria, namespace=None, namespacePath=None):
        found = [r for r in self.records.values() if self._match(r, namespace, namespacePath)]
        return {"memoryRecordSummaries": found[: searchCriteria["topK"]]}

    def list_memory_records(self, memoryId, maxResults, namespace=None, namespacePath=None, nextToken=None):
        # Pages of maxResults, as AgentCore returns them
        found = [r for r in self.records.values() if self._match(r, namespace, namespacePath)]
        start = int(nextToken or 0)
        page = {"memoryRecordSummaries": found[start : start + maxResults]}
        if start + maxResults < len(found):
            page["nextToken"] = str(start + maxResults)
        return page

    def create_event(self, memoryId, actorId, sessionId, eventTimestamp, payload):
        self.events.append((actorId, sessionId, payload))

    def get_memory_record(self, memoryId, memoryRecordId):
        return {"memoryRecord": self.records[memoryRecordId]}

    def delete_memory_record(self, memoryId, memoryRecordId):
        self.deleted.append(memoryRecordId)
        self.records.pop(memoryRecordId)

    def batch_delete_memory_records(self, memoryId, records):
        for r in records:
            self.delete_memory_record(memoryId, r["memoryRecordId"])

    def list_sessions(self, memoryId, actorId, maxResults, nextToken=None):
        sessions = sorted({s for a, s, _ in self.events if a == actorId})
        return {"sessionSummaries": [{"sessionId": s, "actorId": actorId} for s in sessions]}

    def list_events(self, memoryId, actorId, sessionId, maxResults, nextToken=None):
        return {"events": [{"eventId": f"{i}#ab"} for i, (a, s, _) in enumerate(self.events) if a == actorId and s == sessionId]}

    def delete_event(self, memoryId, actorId, sessionId, eventId):
        index = int(eventId.split("#")[0])
        self.events[index] = (None, None, None)


@pytest.fixture
def agentcore(monkeypatch):
    fake = FakeAgentCore()
    monkeypatch.setattr(memory, "MEMORY_ID", "GenUAgentBuilderMemory-abcdefghij")
    monkeypatch.setattr(memory, "_client", fake)
    return fake


def facts_of(user, agent):
    return memory.namespace("facts", memory.actor_id(user, agent))


# ---------- whose memory ----------


def test_users_and_agents_get_actors_of_their_own():
    actors = {memory.actor_id(u, a) for u in (ME, SOMEONE_ELSE) for a in (AGENT, OTHER_AGENT)}
    assert len(actors) == 4


def test_an_actor_id_keeps_to_the_characters_agentcore_allows():
    actor = memory.actor_id("user@example.com", "agent:1/../x")
    assert all(c.isalnum() or c in "-_" for c in actor)


def test_a_session_id_is_cut_to_what_agentcore_allows():
    assert len(memory.session_id("x" * 300)) == 100


@pytest.fixture
def stores(monkeypatch):
    """What the request's memory is built with, instead of AgentCore stores."""
    seen = {}

    def capture(**kwargs):
        seen.update(kwargs)
        return ["store"]

    def manager(stores, search_tool_config):
        seen["search_tool_config"] = search_tool_config
        return "manager"

    monkeypatch.setattr(memory, "MEMORY_ID", "GenUAgentBuilderMemory-abcdefghij")
    monkeypatch.setattr(memory, "create_agentcore_memory_stores", capture)
    monkeypatch.setattr(memory, "MemoryManager", manager)
    return seen


def test_a_request_reaches_only_the_callers_memory_of_this_agent(stores):
    assert memory.manager(ME, AGENT, "chat-1") == "manager"
    assert stores["actor_id"] == memory.actor_id(ME, AGENT)
    assert stores["session_id"] == "chat-1"
    # Recalled for each user turn; the agent gets no memory tools
    assert stores["search_tool_config"] is False


def test_recall_searches_where_the_strategies_file_the_memories(stores):
    # The templates of AGENT_MEMORY_NAMESPACES in generic-agent-core.ts; the
    # store fills in {actorId} itself.
    memory.manager(ME, AGENT, "chat-1")
    assert sorted(n["namespace"] for n in stores["namespaces"]) == ["/genu/facts/{actorId}", "/genu/preferences/{actorId}"]


def test_only_the_words_of_a_turn_are_remembered(stores):
    memory.manager(ME, AGENT, "chat-1")
    excluded = stores["extraction"]["filter"].exclude
    for kind in ("toolUse", "toolResult", "image", "document"):
        assert kind in excluded
    assert "text" not in excluded


def test_an_unidentified_caller_has_no_memory(stores):
    assert memory.manager(None, AGENT, "chat-1") is None
    assert memory.manager(ME, None, "chat-1") is None
    assert stores == {}
    assert "error" in memory.handle_action("list", None, AGENT)


def test_memory_off_does_nothing(monkeypatch):
    monkeypatch.setattr(memory, "MEMORY_ID", "")
    assert memory.manager(ME, AGENT, "chat-1") is None
    assert "error" in memory.handle_action("list", ME, AGENT)


# ---------- the memory screen ----------


def test_list_shows_only_the_callers_memory(agentcore):
    agentcore.add("mine", facts_of(ME, AGENT), "Mine")
    agentcore.add("theirs", facts_of(SOMEONE_ELSE, AGENT), "Theirs")
    listed = memory.handle_action("list", ME, AGENT)["memories"]
    assert [x["text"] for x in listed["facts"]] == ["Mine"]


def test_a_user_cannot_delete_someone_elses_memory(agentcore):
    agentcore.add("theirs", facts_of(SOMEONE_ELSE, AGENT), "Theirs")
    assert memory.handle_action("delete", ME, AGENT, "theirs") == {"deleted": False}
    assert "theirs" in agentcore.records


def test_a_user_cannot_delete_their_memory_of_another_agent_through_this_one(agentcore):
    agentcore.add("other-agent", facts_of(ME, OTHER_AGENT), "Told to another agent")
    assert memory.handle_action("delete", ME, AGENT, "other-agent") == {"deleted": False}


def test_an_agent_whose_id_starts_like_another_does_not_reach_its_memory(agentcore):
    agentcore.add("agent-10", facts_of(ME, "agent-10"), "Told to agent-10")
    assert memory.handle_action("delete", ME, "agent-1", "agent-10") == {"deleted": False}
    assert "agent-10" in agentcore.records


def test_a_user_can_delete_their_own_memory(agentcore):
    agentcore.add("mine", facts_of(ME, AGENT), "Mine")
    assert memory.handle_action("delete", ME, AGENT, "mine") == {"deleted": True}
    assert "mine" not in agentcore.records


def test_delete_all_forgets_memories_and_recorded_turns_of_this_agent_only(agentcore):
    agentcore.add("mine", facts_of(ME, AGENT), "Mine")
    agentcore.add("other-agent", facts_of(ME, OTHER_AGENT), "Other agent")
    agentcore.create_event("m", memory.actor_id(ME, AGENT), "chat-1", None, [])
    agentcore.create_event("m", memory.actor_id(ME, OTHER_AGENT), "chat-2", None, [])
    result = memory.handle_action("delete_all", ME, AGENT)["deleted"]
    assert result == {"records": 1, "events": 1}
    assert "other-agent" in agentcore.records
    assert agentcore.events[1][0] == memory.actor_id(ME, OTHER_AGENT)


# ---------- through the endpoint ----------


def test_the_endpoint_answers_memory_requests_for_the_verified_caller(agentcore, monkeypatch):
    agentcore.add("mine", facts_of(ME, AGENT), "Mine")
    agentcore.add("theirs", facts_of(SOMEONE_ELSE, AGENT), "Theirs")
    monkeypatch.setattr(app_module, "runtime_config", lambda: {"userPoolId": "pool", "userPoolClientId": "client"})
    monkeypatch.setattr(app_module, "verified_user_sub", lambda token, pool, client: ME if token == "my-id-token" else None)
    # The browser may claim to be someone else; the verified id token decides.
    r = TestClient(app_module.app).post(
        "/invocations",
        json={"memory_action": "list", "agent_id": AGENT, "user_id": SOMEONE_ELSE, "id_token": "my-id-token"},
    )
    assert [x["text"] for x in r.json()["memories"]["facts"]] == ["Mine"]


def test_the_endpoint_refuses_memory_requests_it_cannot_verify(agentcore, monkeypatch):
    agentcore.add("mine", facts_of(ME, AGENT), "Mine")
    monkeypatch.setattr(app_module, "runtime_config", lambda: {"userPoolId": "pool", "userPoolClientId": "client"})
    monkeypatch.setattr(app_module, "verified_user_sub", lambda token, pool, client: None)
    r = TestClient(app_module.app).post(
        "/invocations",
        json={"memory_action": "list", "agent_id": AGENT, "user_id": ME, "id_token": "forged"},
    )
    assert "memories" not in r.json()
    assert "Unauthorized" in r.text


def test_memory_enabled_reaches_the_agent(monkeypatch):
    seen = {}

    async def capture(**kwargs):
        seen.update(kwargs)
        yield '{"event": {}}\n'

    monkeypatch.setattr(app_module.agent_manager, "process_request_streaming", capture)
    TestClient(app_module.app).post(
        "/invocations",
        json={"model": {"modelId": "m"}, "prompt": [{"text": "hi"}], "memory_enabled": True},
    )
    assert seen["memory_enabled"] is True


# ---------- in the agent ----------


def run_agent(monkeypatch, memory_enabled, user_sub=ME):
    from src import agent as agent_module

    seen = {"order": []}

    class FakeStrandsAgent:
        def __init__(self, system_prompt, messages, model, tools, callback_handler, hooks=None, memory_manager=None):
            seen["memory_manager"] = memory_manager

        async def stream_async(self, prompt):
            seen["order"].append("answer")
            yield {"event": {"contentBlockDelta": {"delta": {"text": "Due on the 5th."}}}}

    class FakeManager:
        async def flush(self):
            seen["order"].append("flush")

    monkeypatch.setattr(agent_module, "StrandsAgent", FakeStrandsAgent)
    monkeypatch.setattr(agent_module, "BedrockModel", lambda **kwargs: None)
    monkeypatch.setattr(memory, "manager", lambda user, agent, session: FakeManager() if user and agent else None)

    manager = agent_module.AgentManager()
    monkeypatch.setattr(manager.tool_manager, "get_tools_with_options", lambda **kwargs: [])

    async def run():
        async for _ in manager.process_request_streaming(
            messages=[],
            system_prompt="You help with expenses.",
            prompt="When is the deadline?",
            model_info={"modelId": "m", "region": "ap-northeast-1"},
            user_sub=user_sub,
            session_id="s1",
            agent_id=AGENT,
            memory_enabled=memory_enabled,
        ):
            pass

    asyncio.run(run())
    return seen


def test_the_agent_remembers_and_sends_the_turn_before_the_request_ends(monkeypatch):
    seen = run_agent(monkeypatch, memory_enabled=True)
    assert seen["memory_manager"] is not None
    assert seen["order"] == ["answer", "flush"]


def test_an_agent_without_memory_gets_none(monkeypatch):
    assert run_agent(monkeypatch, memory_enabled=False)["memory_manager"] is None
    assert run_agent(monkeypatch, memory_enabled=True, user_sub=None)["memory_manager"] is None


def test_the_memory_screen_shows_a_preference_as_text():
    preference = '{"context":"questions","preference":"Answer in bullet points","categories":["format"]}'
    assert memory._readable("preferences", preference) == "Answer in bullet points"
    assert memory._readable("facts", "<b>kept</b>") == "<b>kept</b>"
    assert memory._readable("preferences", "not json") == "not json"


def test_the_screen_lists_the_newest_and_delete_all_removes_every_record(agentcore):
    # More than one page, and more than the screen lists
    for i in range(250):
        agentcore.add(f"f{i}", facts_of(ME, AGENT), f"fact {i}", datetime(2026, 1, 1, tzinfo=UTC) + timedelta(minutes=i))
    listed = memory.list_memories(ME, AGENT)["facts"]
    assert len(listed) == memory.LIST_LIMIT
    assert listed[0]["text"] == "fact 249"
    assert listed[-1]["text"] == f"fact {250 - memory.LIST_LIMIT}"

    result = memory.delete_all(ME, AGENT)
    assert result["records"] == 250
    assert memory.list_memories(ME, AGENT)["facts"] == []
