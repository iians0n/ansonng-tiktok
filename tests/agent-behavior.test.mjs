import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { startWorkspace } from '../scripts/workspace.mjs';
let BASE_URL, workspace;

describe("Agent routing and task behavior", () => {
  before(async () => {
    workspace = await startWorkspace();
    BASE_URL = workspace.origin;
    const connected = await fetch(`${BASE_URL}/api/repos/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ createDemo: true }),
    });
    assert.equal(connected.status, 200);
  });

  after(async () => { await workspace?.close(); });

  test("Space mentions notify via canonical pod IDs without creating duplicate peer questions", async () => {
    const response = await fetch(`${BASE_URL}/api/spaces/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spaceId: "space-core",
        authorType: "human",
        body: "Please review this, @Codex",
      }),
    });
    assert.equal(response.status, 200);
    const { message, mentionedNodeIds } = await response.json();
    assert.deepEqual(mentionedNodeIds, ["realtime-notifier"]);
    assert.ok(message.mentions.includes("realtime-notifier"));

    const peerMessages = await fetch(`${BASE_URL}/api/messages`);
    const { messages } = await peerMessages.json();
    assert.equal(messages.some((item) => item.body === message.body), false);
  });

  test("agent response requires an explicit existing pod ID", async () => {
    const response = await fetch(`${BASE_URL}/api/spaces/agent-respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "Summarize status" }),
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /nodeId is required/);
  });

  test("task reports update only the selected task and preserve pod identity/status", async () => {
    const created = await Promise.all(["Selected task", "Unrelated task"].map((title) =>
      fetch(`${BASE_URL}/api/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromNodeId: "session-vault",
          toNodeId: "realtime-notifier",
          title,
          instructions: `Report on ${title}.`,
          postToSpace: false,
        }),
      })
    ));
    assert.ok(created.every((response) => response.status === 201));
    const tasks = await Promise.all(created.map(async (response) => (await response.json()).task));
    const stateBefore = await (await fetch(`${BASE_URL}/api/state`)).json();
    const podBefore = stateBefore.nodes.find((node) => node.id === "realtime-notifier");

    const run = await fetch(`${BASE_URL}/api/spaces/agent-respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeId: "realtime-notifier",
        taskId: tasks[0].id,
        mode: "replay",
      }),
    });
    assert.equal(run.status, 200);
    const stateAfter = await (await fetch(`${BASE_URL}/api/state`)).json();
    assert.equal(stateAfter.tasks.find((task) => task.id === tasks[0].id).status, "in_progress");
    assert.equal(stateAfter.tasks.find((task) => task.id === tasks[1].id).status, "pending");
    const podAfter = stateAfter.nodes.find((node) => node.id === "realtime-notifier");
    assert.equal(podAfter.status, podBefore.status);
    assert.equal(podAfter.dataSource, podBefore.dataSource);
    assert.deepEqual(podAfter.exposedContracts, podBefore.exposedContracts);
  });

  test("agent response leaves peer questions open and stores only a conversation draft", async () => {
    const created = await fetch(`${BASE_URL}/api/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromNodeId: "session-vault",
        toNodeId: "realtime-notifier",
        subject: "Confirm the event header",
        body: "What type is x-tenant-region?",
      }),
    });
    assert.equal(created.status, 200);
    const question = (await created.json()).message;

    const run = await fetch(`${BASE_URL}/api/spaces/agent-respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeId: "realtime-notifier",
        questionId: question.id,
        mode: "replay",
      }),
    });
    assert.equal(run.status, 200);

    const inbox = await fetch(`${BASE_URL}/api/messages?nodeId=realtime-notifier`);
    const { messages } = await inbox.json();
    assert.equal(messages.find((item) => item.id === question.id).status, "open");
    assert.ok((await run.json()).messageId, "Draft should be saved as a Space conversation message");
  });
});
