import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import Database from "better-sqlite3";
import { startWorkspace } from "../scripts/workspace.mjs";

const operator = randomUUID();
const bearer = (token) => (token ? { Authorization: `Bearer ${token}` } : {});
const digest = (token) => createHash("sha256").update(token).digest("hex");

describe("Protected team member invitations", () => {
  let app;
  before(async () => {
    app = await startWorkspace({ BATON_ACCESS_TOKEN: operator, BATON_CLOUD_MODE: "1" });
  });
  after(async () => app?.close());

  function request(body, token, path = "/api/member") {
    return fetch(app.origin + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...bearer(token) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: "manual",
    });
  }
  async function ok(response) {
    assert.ok(response.ok, `Expected success; received HTTP ${response.status}`);
    return response.json();
  }
  async function issue(name, team = "Export") {
    return ok(await request({ action: "invite", name, team }, operator));
  }
  function redeem(invite) {
    return request({ action: "redeem", invite });
  }
  function revoke(invite) {
    return request({ action: "revoke", invite }, operator);
  }

  test("An invite binds a single session to the named teammate and shares only chat", async () => {
    const { invite } = await issue("Rin");
    assert.match(invite, /^bti_[A-Za-z0-9_-]{43}$/);
    const { session, name, team } = await ok(await redeem(invite));
    assert.match(session, /^bts_[A-Za-z0-9_-]{43}$/);
    assert.deepEqual({ name, team }, { name: "Rin", team: "Export" });

    const db = new Database(join(app.dir, "workspace.db"), { readonly: true });
    try {
      const row = db.prepare("SELECT * FROM member_invites WHERE invite_hash = ?").get(digest(invite));
      assert.ok(row);
      assert.ok(row.session_hash === digest(session));
      assert.ok(!Object.values(row).some((value) => value === invite || value === session));
    } finally {
      db.close();
    }

    const note = { action: "chat", message: "Note: the sample export has two rows.", requestId: randomUUID() };
    const first = await ok(await request(note, session));
    assert.ok(first.userMessageId);
    assert.match(first.reply, /saved/i);
    const retry = await ok(await request(note, session));
    assert.equal(retry.userMessageId, first.userMessageId);
    const ownerView = await ok(await request(null, operator, "/api/team"));
    const matching = ownerView.messages.filter((message) => message.body === note.message);
    assert.deepEqual(matching.map((message) => message.author), ["Rin"]);

    const second = "Note: the reviewer checked the column names.";
    await ok(await request({ action: "chat", name: "Reviewer", message: second }, operator, "/api/team"));
    const memberView = await ok(await request(null, session));
    assert.deepEqual(Object.keys(memberView).sort(), ["messages", "name", "team"]);
    assert.ok(memberView.messages.some((m) => m.body === second && m.author === "Reviewer"));
    const memberOutput = JSON.stringify([memberView, first]);
    assert.ok(![operator, session, invite].some((secret) => memberOutput.includes(secret)));
  });

  test("Minting requires a protected workspace operator; a member stays in the chat boundary", async (t) => {
    const body = { action: "invite", name: "Ari", team: "QA" };
    assert.equal((await request(body)).status, 401);
    const { invite } = await issue("Ari", "QA");
    const { session } = await ok(await redeem(invite));
    assert.equal((await request(body, session)).status, 401);
    assert.equal((await request({ action: "revoke", invite }, session)).status, 401);
    for (const path of ["/api/state", "/api/team", "/api/mcp", "/api/repos/files"]) {
      assert.equal((await request(null, session, path)).status, 401, path);
    }
    const message = { action: "chat", message: "Note: the validation is complete.", requestId: randomUUID() };
    assert.equal((await request({ ...message, name: "Reviewer" }, session)).status, 400);
    assert.equal((await request({ ...message, mode: "live" }, session)).status, 400);
    assert.equal((await request(message, invite)).status, 401);
    assert.equal((await request(message)).status, 401);
    const local = await startWorkspace();
    t.after(() => local.close());
    const disabled = await fetch(local.origin + "/api/member", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    assert.equal(disabled.status, 403);
  });

  test("Concurrent redemptions issue exactly one session and a later use fails", async () => {
    const { invite } = await issue("Sol", "Docs");
    const responses = await Promise.all([redeem(invite), redeem(invite)]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 401]);
    const { session } = await ok(responses.find((response) => response.ok));
    assert.equal((await request(null, session)).status, 200);
    assert.equal((await redeem(invite)).status, 401);
  });

  test("An expired invite cannot join; an expired member session cannot read or post", async () => {
    const invitation = await issue("Lee");
    const joined = await issue("Sam");
    const { session } = await ok(await redeem(joined.invite));
    const db = new Database(join(app.dir, "workspace.db"));
    try {
      // Move only these disposable fixtures across the real stored deadlines.
      const past = Date.now() - 1000;
      assert.equal(db.prepare("UPDATE member_invites SET invite_expires_at = ? WHERE invite_hash = ?")
        .run(past, digest(invitation.invite)).changes, 1);
      assert.equal(db.prepare("UPDATE member_invites SET session_expires_at = ? WHERE session_hash = ?")
        .run(past, digest(session)).changes, 1);
    } finally {
      db.close();
    }
    assert.equal((await redeem(invitation.invite)).status, 401);
    assert.equal((await request(null, session)).status, 401);
    assert.equal((await request({ action: "chat", message: "Expired session note", requestId: randomUUID() }, session)).status, 401);
  });

  test("Revocation works before or after joining and leaves an unrelated teammate active", async () => {
    const beforeJoin = await issue("Mel");
    const afterJoin = await issue("Jo");
    const unrelated = await issue("Noa");
    assert.ok(new Set([beforeJoin.invite, afterJoin.invite, unrelated.invite]).size === 3);
    const member = await ok(await redeem(afterJoin.invite));
    const other = await ok(await redeem(unrelated.invite));
    assert.equal((await ok(await revoke(beforeJoin.invite))).revoked, true);
    assert.equal((await redeem(beforeJoin.invite)).status, 401);
    assert.equal((await ok(await revoke(afterJoin.invite))).revoked, true);
    assert.equal((await request(null, member.session)).status, 401);
    assert.equal((await request({ action: "chat", message: "Revoked session note", requestId: randomUUID() }, member.session)).status, 401);
    assert.equal((await request(null, other.session)).status, 200);
  });
});
