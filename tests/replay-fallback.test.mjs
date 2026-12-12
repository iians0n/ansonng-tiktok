import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startWorkspace } from '../scripts/workspace.mjs';

test("Local synthesis works without a fixture and the handoff survives restart", async () => {
  const workspace = await startWorkspace();
  async function post(base, route, data) {
    const response = await fetch(base + route, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data), signal: AbortSignal.timeout(5000),
    });
    const json = await response.json();
    assert.equal(response.status, 200, JSON.stringify(json));
    return json;
  }
  try {
    let base = workspace.origin;
    await post(base, "/api/reset", { seedProfile: "real_repos" });
    const first = await post(base, "/api/handoff", { nodeId: "api-gateway", mode: "replay" });
    assert.equal(first.executionMode, "replay");
    assert.match(first.traceLabel, /^\[LOCAL DETERMINISTIC SYNTHESIS\]/);
    assert.ok(first.humanBrief.currentGoal);
    assert.ok(first.agentPayload.nextActionTask);
    base = await workspace.restart();
    const second = await post(base, "/api/handoff", { nodeId: "api-gateway", mode: "replay" });
    assert.equal(second.generatedAt, first.generatedAt, "unchanged state uses the persisted handoff");
    assert.deepEqual(second.humanBrief, first.humanBrief);
  } finally {
    await workspace.close();
  }
});
