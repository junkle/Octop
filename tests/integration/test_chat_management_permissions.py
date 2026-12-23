"""Chat access is independent of creating or managing an expert, team or bridge."""

from tests.support.auth import create_user, resolve_user_id


async def test_chat_only_can_read_shared_experts_but_not_manage_resources(env_with_provider):
    client, _, admin = env_with_provider
    chat = await create_user(client, admin, username="chat_only", permissions=[])
    created = await client.post(
        "/api/agents", headers=admin, json={"name": "Shared", "is_shared": True}
    )
    assert created.status_code == 201, created.text
    aid = created.json()["agent_id"]
    agents = await client.get("/api/agents", headers=chat)
    assert aid in {item["agent_id"] for item in agents.json()}
    assert (await client.post(f"/api/agents/{aid}/read", headers=chat)).status_code == 204

    second = await client.post(
        "/api/agents", headers=admin, json={"name": "Other", "is_shared": True}
    )
    assert second.status_code == 201, second.text
    team = await client.post(
        "/api/teams",
        headers=admin,
        json={
            "name": "Shared team",
            "is_shared": True,
            "member_ids": [aid, second.json()["agent_id"]],
        },
    )
    assert team.status_code == 200, team.text
    tid = team.json()["agent_id"]
    visible = await client.get("/api/teams", headers=chat)
    assert tid in {item["agent_id"] for item in visible.json()}
    assert (await client.get(f"/api/teams/{tid}", headers=chat)).status_code == 200
    assert (
        await client.patch(f"/api/teams/{tid}", json={"name": "Denied"}, headers=chat)
    ).status_code == 403

    for url, body in [
        ("/agents", {"name": "Denied"}),
        ("/agents/from-expert/default", {"name": "Denied"}),
        ("/managed-agents", {"name": "Denied"}),
        ("/experts/published/missing/install", {}),
        ("/experts/hub/missing/install", {}),
        ("/teams", {"name": "Denied"}),
        ("/bridge/connections", {}),
    ]:
        result = await client.post("/api" + url, json=body, headers=chat)
        assert result.status_code == 403, (url, result.text)


async def test_expert_grant_and_revocation_apply_to_existing_owner(env_with_provider):
    client, _, admin = env_with_provider
    owner = await create_user(client, admin, username="builder", permissions=["experts"])
    agent = await client.post("/api/agents", headers=owner, json={"name": "Mine"})
    assert agent.status_code == 201, agent.text
    aid = agent.json()["agent_id"]
    second = await client.post("/api/agents", headers=owner, json={"name": "Second"})
    assert second.status_code == 201, second.text
    team = await client.post(
        "/api/teams",
        headers=owner,
        json={"name": "My team", "member_ids": [aid, second.json()["agent_id"]]},
    )
    assert team.status_code == 200, team.text
    tid = team.json()["agent_id"]
    assert (await client.get("/api/bridge/connections", headers=owner)).status_code == 403
    uid = await resolve_user_id(client, admin, "builder")
    changed = await client.patch(f"/api/users/{uid}", headers=admin, json={"permissions": []})
    assert changed.status_code == 200, changed.text
    for url in (f"/api/agents/{aid}", f"/api/teams/{tid}"):
        assert (await client.get(url, headers=owner)).status_code == 200
        assert (
            await client.patch(url, json={"name": "forbidden"}, headers=owner)
        ).status_code == 403
        assert (await client.delete(url, headers=owner)).status_code == 403
    for action in ("start", "stop", "reload", "publish-expert"):
        result = await client.post(f"/api/agents/{aid}/{action}", json={}, headers=owner)
        assert result.status_code == 403, (action, result.text)
