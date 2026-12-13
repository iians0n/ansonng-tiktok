import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startWorkspace } from '../scripts/workspace.mjs';

const request = (base, path, payload, headers = {}) => fetch(new URL(path, base), {
  method: payload === undefined ? 'GET' : 'POST',
  headers: { ...(payload === undefined ? {} : { 'Content-Type':'application/json' }), ...headers },
  body: payload === undefined ? undefined : JSON.stringify(payload),
  signal: AbortSignal.timeout(10_000),
});
async function json(response, status = 200) {
  const data = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return data;
}
const team = (base, name, group, headers) =>
  request(base, '/api/team', { action:'join', name, team:group }, headers).then(r => json(r));
const post = (base, body, status, headers) => request(base, '/api/plan', body, headers).then(r => json(r, status));

test('A shared plan is drafted, edited and published; only changed proposals need another human decision', async t => {
  const workspace = await startWorkspace({ BATON_PLAN_DEMO: '1' });
  t.after(() => workspace.close());
  const base = workspace.origin;
  const [api, web] = await Promise.all([team(base, 'Rin', 'Weather API'), team(base, 'Lee', 'Weather Web')]);
  const page = await request(base, '/dashboard/plan');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Shared plan/);
  const initial = await json(await request(base, '/api/plan'));
  assert.equal(initial.demoRoles, true);
  assert.equal(initial.liveAvailable, false);
  await post(base, { action:"draft", mode:"live", idea:"Do not call a model" }, 409);
  assert.equal(initial.plan.revision, 0);
  const idea = 'Show weather without double-converting temperatures';
  const draft = await post(base, { action:'draft', idea });
  assert.equal(draft.mode, 'local_template');
  assert.match(draft.document, /double-converting/);
  assert.equal((await json(await request(base, '/api/plan'))).plan.revision, 0);
  const assignments = [
    { id:'api', podId:api.nodeId, title:'Document the API contract', instructions:'Publish the Celsius fixture.' },
    { id:'web', podId:web.nodeId, title:'Display local units', instructions:'Convert once; verify 14 Celsius displays as 57 Fahrenheit.' },
  ];
  const save = { action:'save', expectedRevision:0, idea, document:draft.document + '\n\nStart with the unit contract.', assignments };
  const stored = await post(base, save);
  assert.equal(stored.plan.revision, 1);
  assert.deepEqual(stored.plan.proposals, []);
  await post(base, save, 409);
  const published = await post(base, { action:'publish', expectedRevision:1 });
  assert.equal(published.plan.revision, 2);
  assert.deepEqual(published.plan.proposals.map(p => [p.id, p.status, p.version]), [['api','pending',1],['web','pending',1]]);
  const teamView = await json(await request(base, '/api/team'));
  assert.ok(teamView.updates.some(event => /new plan proposal/i.test(event.title) && /Display local units/.test(event.detail)));
  const decide = (id, podId, version, decision, status, feedback) => post(base, { action:'decide', id, podId, version, decision, feedback }, status);
  await decide('api', web.nodeId, 1, 'accepted', 403);
  const accepted = await decide('api', api.nodeId, 1, 'accepted');
  assert.equal(accepted.plan.proposals[0].status, 'accepted');
  await decide('api', api.nodeId, 1, 'accepted', 409);
  await decide('web', web.nodeId, 1, 'sent_back', 400);
  const feedback = await decide('web', web.nodeId, 1, 'sent_back', 200, 'Add a below-freezing case.');
  assert.equal(feedback.plan.proposals[1].feedback, 'Add a below-freezing case.');
  const change = structuredClone(assignments);
  change[1].instructions += ' Also verify below freezing.';
  const saved = await post(base, { ...save, expectedRevision:2, assignments:change });
  assert.equal(saved.plan.proposals[1].status, 'sent_back', 'a private draft does not replace published work');
  const publishedChange = await post(base, { action:'publish', expectedRevision:3 });
  assert.deepEqual(publishedChange.plan.proposals.map(p => [p.id, p.status, p.version]), [['api','accepted',1],['web','pending',2]]);
  await decide('web', web.nodeId, 1, 'accepted', 409);
  await decide('web', web.nodeId, 2, 'accepted');
  const view = await json(await request(base, '/api/team'));
  assert.ok(view.updates.some(event => /revised plan proposal/i.test(event.title) && /version 2/.test(event.detail)));
  let savedPlan = await json(await request(base, '/api/plan'));
  await post(base, { ...save, expectedRevision:4, assignments:[change[0]] });
  const withdrawn = await post(base, { action:'publish', expectedRevision:5 });
  assert.equal(withdrawn.plan.proposals[1].status, 'withdrawn');
  await decide('web', web.nodeId, 2, 'accepted', 409);
  const tasks = await json(await request(base, '/api/tasks'));
  assert.equal(tasks.tasks.length, 0, 'proposals do not start agent work or enqueue jobs');
  savedPlan = await json(await request(base, '/api/plan'));
  await workspace.restart();
  const restored = await json(await request(workspace.origin, '/api/plan'));
  assert.deepEqual(restored.plan, savedPlan.plan);
});

test('A hosted-style shared passcode cannot claim a pod identity for proposal decisions', async t => {
  const workspace = await startWorkspace({ BATON_ACCESS_TOKEN: 'test-only-plan-pass', BATON_CLOUD_MODE: '1', BATON_PLAN_DEMO: '1' });
  t.after(() => workspace.close());
  const base = workspace.origin;
  assert.equal((await request(base, '/api/plan')).status, 401);
  const headers = { Authorization:'Bearer test-only-plan-pass' };
  const api = await team(base, 'Rin', 'Weather API', headers);
  const check = await json(await request(base, '/api/plan', undefined, headers));
  assert.equal(check.demoRoles, false);
  const save = { action:'save', expectedRevision:0, idea:'Protect approvals', document:'Review first.',
    assignments:[{ id:'api', podId:api.nodeId, title:'Review first', instructions:'Review before starting.' }] };
  await post(base, save, 403, { ...headers, Origin:'https://different.invalid' });
  await post(base, save, 200, headers);
  await post(base, { action:'publish', expectedRevision:1 }, 200, headers);
  await post(base, { action:'decide', id:'api', podId:api.nodeId, version:1, decision:'accepted' }, 403, headers);
});


test('A loopback hostname alone or a cloud process cannot activate rehearsal roles', async t => {
  const defaultWorkspace = await startWorkspace();
  t.after(() => defaultWorkspace.close());
  const cloud = await startWorkspace({ BATON_PLAN_DEMO: '1', BATON_CLOUD_MODE: '1' });
  t.after(() => cloud.close());
  for (const workspace of [defaultWorkspace, cloud]) {
    const snapshot = await json(await request(workspace.origin, '/api/plan'));
    assert.equal(snapshot.demoRoles, false);
    await post(workspace.origin, { action:'decide', id:'example', podId:'someone', version:1, decision:'accepted' }, 403);
  }
});
