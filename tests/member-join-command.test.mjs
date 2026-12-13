import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { createMemberJoin } from "../src/lib/member-join.mjs";

const execute = promisify(execFile);
const freshInvite = () => "bti_" + randomBytes(32).toString("base64url");

test("member link and command accept only clean HTTPS or loopback origins and opaque invites", () => {
  const invite = freshInvite();
  for (const origin of ["https://team.example", "http://[::1]:4631", "http://localhost:4631"]) {
    const { url, command } = createMemberJoin(origin, invite);
    assert.equal(url, origin + "/join#invite=" + invite);
    assert.match(command, /^node --input-type=module -e /);
    assert.doesNotMatch(command, /[\r\n]/);
  }
  for (const origin of ["http://team.example", "https://team.example/path", "https://name@team.example", "https://team.example?workspace=1"]) {
    assert.throws(() => createMemberJoin(origin, invite));
  }
  assert.throws(() => createMemberJoin("https://team.example", "invalid"));
});

test("the pasted terminal command sends the invite only in the POST body and refuses a redirect", async (t) => {
  const paths = [];
  const received = [];
  const server = createServer(async (request, response) => {
    paths.push(request.url);
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    received.push({ method: request.method, body: Buffer.concat(chunks).toString(), authorization: request.headers.authorization });
    response.writeHead(307, { Location: "/other" });
    response.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const invite = freshInvite();
  const { command } = createMemberJoin("http://127.0.0.1:" + server.address().port, invite);
  await assert.rejects(
    execute("/bin/sh", ["-c", command], {
      cwd: tmpdir(), env: { PATH: dirname(process.execPath) }, timeout: 10_000,
    }),
    (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /Could not join/);
      assert.ok(!error.stderr.includes(invite));
      return true;
    }
  );
  assert.deepEqual(paths, ["/api/member"]);
  assert.deepEqual(received, [{
    method: "POST", body: JSON.stringify({ action: "redeem", invite }), authorization: undefined,
  }]);
});
