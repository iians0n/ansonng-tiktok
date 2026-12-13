import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { startWorkspace } from '../scripts/workspace.mjs';

const root = resolve(import.meta.dirname, '..');

async function launch(t, dir, { npm = false, env = {} } = {}) {
  const options = {
    cwd: root,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, TEMP: dir, TMP: dir, ...env },
  };
  const child = npm
    ? spawn('npm', ['run', 'demo', '--', '--skip-build'], options)
    : spawn(process.execPath, ['scripts/demo.mjs', '--skip-build'], options);
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
  }
  const closed = once(child, 'close');
  async function waitForExit() {
    let timer;
    try {
      return await Promise.race([closed, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Demo did not exit within 10 seconds.')), 10_000);
      })]);
    } finally {
      clearTimeout(timer);
    }
  }
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.stdin.end('/quit\n');
      try {
        await waitForExit();
      } catch (error) {
        child.kill('SIGTERM');
        throw error;
      }
    }
  });
  async function waitFor(text) {
    const deadline = Date.now() + 30_000;
    while (!output.includes(text)) {
      if (child.exitCode !== null || child.signalCode !== null || Date.now() >= deadline) {
        assert.fail(`Waiting for "${text}". Demo output:\n${output.slice(-2500)}`);
      }
      await delay(25);
    }
  }
  await waitFor('/quit ends the demo');
  const url = output.match(/http:\/\/127\.0\.0\.1:\d+\/team\b/)?.[0];
  assert.ok(url, 'the launcher prints a loopback team room URL');
  const dashboard = output.match(/http:\/\/127\.0\.0\.1:\d+\/dashboard\?node=sync-engine\b/)?.[0];
  assert.ok(dashboard, 'the launcher prints the existing sample dashboard URL');
  return { child, waitForExit, waitFor, url, dashboard, send: (text) => child.stdin.write(text + '\n') };
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'baton-chat-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function snapshot(url) {
  const response = await fetch(new URL('/api/team', url), { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  return response.json();
}

async function postNote(url, name, message) {
  const response = await fetch(new URL('/api/team', url), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'chat', name, message }),
  });
  assert.equal(response.status, 200);
  await response.json();
}

async function assertStopped(demo, dir) {
  const exit = await demo.waitForExit();
  for (const url of [demo.url, demo.dashboard]) {
    await assert.rejects(fetch(url, { signal: AbortSignal.timeout(3000) }), /fetch failed/);
  }
  const remaining = (await readdir(dir)).filter((name) => name.startsWith('baton-run-'));
  assert.deepEqual(remaining, [], 'stopping the room removes its disposable workspace');
  return exit;
}

test('npm run demo delivers typed messages both ways and recovers from rejected input', async (t) => {
  const dir = await fixture(t);
  const demo = await launch(t, dir, { npm: true });
  const page = await fetch(demo.url);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /team chat/i);
  const initial = await snapshot(demo.url);
  assert.equal(initial.liveAvailable, false);
  assert.deepEqual(initial.members.map((member) => member.owner).sort(), ['Implementer', 'Reviewer']);
  assert.deepEqual(initial.messages, []);
  assert.notEqual(new URL(demo.dashboard).origin, new URL(demo.url).origin);
  const dashboard = await fetch(demo.dashboard);
  assert.equal(dashboard.status, 200);
  const sample = await (await fetch(new URL('/api/state', demo.dashboard))).json();
  assert.equal(sample.demoMode, true);
  assert.ok(sample.nodes.some((node) => node.id === 'sync-engine'));
  const rehearsal = await fetch(new URL('/api/plan', demo.dashboard));
  assert.equal(rehearsal.status, 200);
  const rehearsalPlan = await rehearsal.json();
  assert.equal(rehearsalPlan.demoRoles, true);
  assert.equal(rehearsalPlan.liveAvailable, false);
  assert.equal(rehearsalPlan.plan.revision, 0);

  const invalid = 'z'.repeat(2001);
  demo.send(invalid);
  await demo.waitFor('Message rejected: message must be 2000 characters or fewer.');
  assert.deepEqual((await snapshot(demo.url)).messages, initial.messages);

  const note = `Handoff: check the selected rows in fixture ${randomUUID()}.`;
  demo.send(note);
  await demo.waitFor(`Reviewer sees Implementer: ${note}`);
  await demo.waitFor('Baton (local deterministic reply):');
  const otherClient = `One more check from an independent client: ${randomUUID()}.`;
  await postNote(demo.url, 'Implementer', otherClient);
  demo.send('/switch');
  await demo.waitFor('You now type as Reviewer.');
  await demo.waitFor(`Latest room message from Implementer: ${otherClient}`);
  const reply = `Verified both selected rows for ${randomUUID()}.`;
  demo.send(reply);
  await demo.waitFor(`Implementer sees Reviewer: ${reply}`);
  const shared = await snapshot(demo.url);
  assert.equal(shared.mode, 'replay');
  assert.deepEqual(
    shared.messages.filter((message) => message.role === 'human').map(({ author, body }) => [author, body]),
    [['Implementer', note], ['Implementer', otherClient], ['Reviewer', reply]],
  );
  assert.equal((await snapshot(demo.dashboard)).messages.some((message) => message.body === note), false);
  demo.send('/quit');
  assert.deepEqual(await assertStopped(demo, dir), [0, null]);
});

test('demo ignores an ordinary workspace, starts fresh and handles Ctrl-C', {
  skip: process.platform === 'win32' && 'POSIX SIGINT',
}, async (t) => {
  const dir = await fixture(t);
  const normal = await startWorkspace();
  t.after(() => normal.close());
  const normalNote = `Ordinary workspace marker ${randomUUID()}`;
  await postNote(normal.origin, 'Owner', normalNote);
  const before = await snapshot(normal.origin);
  assert.ok(before.messages.some((message) => message.body === normalNote));
  const env = {
    PORT: new URL(normal.origin).port,
    BATON_URL: normal.origin,
    BATON_DB_PATH: join(normal.dir, 'workspace.db'),
  };
  const first = await launch(t, dir, { env });
  assert.notEqual(new URL(first.url).origin, normal.origin);
  assert.deepEqual((await snapshot(first.url)).messages, []);
  const marker = `Temporary workspace marker ${randomUUID()}`;
  first.send(marker);
  await first.waitFor(`Reviewer sees Implementer: ${marker}`);
  first.child.kill('SIGINT');
  await assertStopped(first, dir);

  const fresh = await launch(t, dir, { env });
  assert.deepEqual((await snapshot(fresh.url)).messages, []);
  fresh.send('/quit');
  await assertStopped(fresh, dir);
  assert.deepEqual(await snapshot(normal.origin), before);
});
