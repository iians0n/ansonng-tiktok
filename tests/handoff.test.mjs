import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { startWorkspace } from '../scripts/workspace.mjs';

let workspace, origin, child;
before(async () => {
  workspace = await startWorkspace({BATON_FAST_REPLAY: '0'});
  ({origin, child} = workspace);
});
after(async () => { await workspace?.close(); });

function request(path, body) {
  assert.ok(origin && child.exitCode === null && child.signalCode === null);
  return fetch(origin + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST', redirect: 'error',
    headers: {'Content-Type':'application/json'}, body: JSON.stringify(body),
    signal: AbortSignal.timeout(6000)
  });
}
async function api(path, body) {
  const res = await request(path, body);
  const json = await res.json();
  assert.ok(res.ok, path + ' — ' + res.status + ' ' + (json.error || ''));
  return json;
}
const sync = 'sync-engine';
const auth = 'auth-service';
const handoff = () => api('handoff', {nodeId:sync, mode:'replay'});
const chat = body => api('spaces/messages', {spaceId:'space-core', body});
const respond = options => api('spaces/agent-respond', {nodeId:sync, mode:'replay', ...options});
const createTask = async () => (await api('tasks', {
  fromNodeId:auth, toNodeId:sync, title:'Check event AB-382', priority:'high',
  instructions:'Verify the revision type against a fixture.', postToSpace:false
})).task;
const question = s => s.messages.find(m => m.id === 'msg-seed-2');
beforeEach(async () => { await api('reset', {seedProfile:'real_repos'}); });

test('Control • both formats start with the open Telemetry question', async () => {
  const pkg = await handoff();
  assert.match(pkg.humanBrief.immediateNextStep, /integer .revisionNum/);
  assert.match(pkg.agentPayload.systemPromptMarkdown, /doc-publisher\.ts/);
  assert.match(pkg.agentPayload.nextActionTask, /integer .revisionNum/);
  assert.doesNotMatch(pkg.agentPayload.systemPromptMarkdown, /MCP Tool Loop Enabled/);
  assert.match(pkg.agentPayload.systemPromptMarkdown, /If an MCP client is configured/);
  assert.equal(pkg.agentPayload.nextActionTask, pkg.humanBrief.immediateNextStep);
});

test('Control • a reply to the exact question reaches the agent payload', async () => {
  const q = question(await api('state'));
  const reply = 'Fixture response for this specific question only.';
  await api('messages/' + q.id + '/reply', {reply});
  assert.equal(question(await api('state')).status, 'answered');
  const pkg = await handoff();
  assert.ok(pkg.agentPayload.systemPromptMarkdown.includes(reply));
  assert.ok(!pkg.humanBrief.immediateNextStep.includes(q.subject));
});

test('A status request leaves an unrelated question open', async () => {
  await respond({prompt:'Summarize your current status.'});
  assert.equal(question(await api('state')).status, 'open');
});

test('Asking about the queue leaves the first task pending', async () => {
  const task = await createTask();
  await respond({prompt:'What pending tasks do I have?'});
  assert.equal((await api('state')).tasks.find(t => t.id === task.id).status, 'pending');
});

test('An invalid task status is rejected and leaves the task unchanged', async () => {
  const task = await createTask();
  const res = await request('tasks/' + task.id + '/update', {nodeId:sync,status:'in-progress'});
  assert.ok([400,422].includes(res.status), 'Invalid status returned HTTP ' + res.status);
  assert.equal((await api('state')).tasks.find(t => t.id === task.id).status, 'pending');
});

test('A handoff includes an assigned high-priority task even without a chat post', async () => {
  await createTask();
  const pkg = await handoff();
  assert.ok(pkg.agentPayload.systemPromptMarkdown.includes('AB-382'), 'Missing AB-382');
});

test('The walkthrough delegation preserves Telemetry as the next open question', async () => {
  const {message} = await chat('@auth-service delegate the tenant_region validation check to @sync-engine');
  await respond({nodeId:auth, parentMessageId:message.id});
  const s = await api('state');
  assert.equal(s.chatMessages.find(m => m.id === message.id).replies.length, 2);
  assert.equal(question(s).status,'open');
  assert.equal(s.tasks.length, 1);
  assert.match(s.tasks[0].title, /tenant_region validation/i);
  assert.equal(s.tasks[0].status, 'in_progress');
  assert.ok((await handoff()).humanBrief.immediateNextStep.includes(question(s).subject),
    'The mirrored mention displaced the original question');
});

test('A dependency publication reaches the next handoff without force', async () => {
  await handoff();
  const exposedContract = 'Auth fixture AB-038 has a string region';
  await api('mcp/publish', {nodeId:auth, exposedContract});
  assert.ok((await handoff()).agentPayload.systemPromptMarkdown.includes(exposedContract),
    'Missing the updated Auth contract');
});

test('An explicit unknown pod cannot silently redirect a request', async () => {
  const res = await request('spaces/agent-respond', {nodeId:'missing-pod', prompt:'Status?', mode:'replay'});
  assert.equal(res.status, 404);
});

test('Mention 501 reaches the intended agent through sync', async () => {
  const initial = (await api('state')).chatMessages.length;
  for (let i = initial; i < 500; i++) await chat('Background message ' + i);
  const {message} = await chat('@sync-engine confirm event details');
  const inbox = await api('mcp/sync', {nodeId:sync});
  assert.ok(inbox.unreadSpaceMentions.some(m => m.messageId === message.id),
    'Newest mention did not reach the sync inbox');
});

test('Ambiguous agents require an explicit ID and an unknown suffix cannot match a pod', async () => {
  const conflict = await request('spaces/messages',{spaceId:'space-core',body:'@Cursor Composer check my status'});
  assert.equal(conflict.status,409);
  assert.match((await conflict.json()).error,/sync-engine/);
  assert.deepEqual((await chat('@sync-engine-other')).mentionedNodeIds, []);
  assert.deepEqual((await chat('@sync-engine please respond')).mentionedNodeIds, [sync]);
  await api('onboard',{repoName:'review-web',activeAgent:'Gemini CLI',mode:'replay'});
  assert.deepEqual((await chat('@Gemini which files are listed?')).mentionedNodeIds,['review-web']);
});

test('Only an explicit reply closes the question and a duplicate cannot overwrite it', async () => {
  const path = 'messages/msg-seed-2/reply';
  await api(path,{reply:'First answer',authorType:'human',repliedBy:'Reviewer'});
  assert.equal((await request(path,{reply:'Second answer'})).status,409);
  const s = await api('state');
  assert.equal(question(s).reply,'First answer');
  assert.equal(question(s).repliedBy,'Reviewer');
  assert.equal(s.chatMessages.find(m=>m.body.includes('First answer')).authorType,'human');
  assert.equal((await request('reset',{})).status,400);
  assert.equal(question(await api('state')).reply,'First answer');
});

test('Conditional state reads distinguish conversation from material handoff changes', async () => {
  const pkg = await handoff();
  const initial = await request('state');
  const tag = initial.headers.get('etag');
  assert.ok(tag);
  const poll = () => fetch(origin+'/api/state',{headers:{'If-None-Match':tag}});
  assert.equal((await poll()).status,304);
  await chat('Ordinary conversation');
  assert.equal((await poll()).status,200);
  assert.equal((await handoff()).generatedAt,pkg.generatedAt);
  await api('mcp/sync',{nodeId:auth});
  const synced = await handoff();
  await api('mcp/sync',{nodeId:auth});
  assert.equal((await handoff()).generatedAt,synced.generatedAt);
  assert.equal((await api('state')).nodes.find(n => n.id===auth).dataSource,'seeded');
});

test('Publishing during compilation cannot leave a stale cached package', async () => {
  const pending = handoff();
  await new Promise(resolve => setTimeout(resolve,70));
  await api('mcp/publish',{nodeId:auth,exposedContract:'Changed during compilation'});
  const pkg = await pending;
  const latest = await handoff();
  assert.equal(pkg.handoffRevision, latest.handoffRevision);
  assert.match(latest.agentPayload.systemPromptMarkdown,/Changed during compilation/);
  assert.equal(latest.handoffRevision, (await api('state')).handoffRevision);
});

test('The reviewer workspace has no access to live providers or folder setup', async t => {
  const sample = await startWorkspace({BATON_DEMO_MODE:'1',OPENAI_API_KEY:'test-placeholder'});
  t.after(()=>sample.close());
  const s = await fetch(sample.origin+'/api/state').then(r=>r.json());
  assert.equal(s.demoMode,true);
  assert.equal(s.llmStatus.configured,false);
  assert.equal(s.runtimeStatus.claudeCli,false);
  assert.equal(s.nodes.length,5);
  for (const [path,body] of [['onboard',{repoName:'new'}],['repos/connect',{createDemo:true}]]) {
    const r = await fetch(sample.origin+'/api/'+path,{method:'POST',body:JSON.stringify(body)});
    assert.equal(r.status,403);
  }
});

test('Folder preview and rescan have the same file boundary as the actual install', async () => {
  const repoPath = join(workspace.dir,'sample-folder');
  await mkdir(repoPath);
  await writeFile(join(repoPath,'README.md'),'Temporary project for preview.');
  const preview = await api('repos/connect',{repoPath,preview:true});
  assert.deepEqual(await readdir(repoPath),['README.md']);
  assert.equal((await api('state')).nodes.length,5);
  await writeFile(join(repoPath,'.mcp.json'),'{"mcpServers":[] }');
  assert.equal((await request('repos/connect',{repoPath})).status,400);
  assert.equal(await readFile(join(repoPath,'.mcp.json'),'utf8'),'{"mcpServers":[] }');
  assert.equal((await readdir(repoPath)).length,2);
  await writeFile(join(repoPath,'.mcp.json'),'{"mcpServers":{"other":{"command":"existing"}}}');
  const installed = await api('repos/connect',{repoPath});
  assert.deepEqual(installed.installedFiles.sort(),preview.files.sort());
  const configPath = join(repoPath,'.mcp.json');
  const config = JSON.parse(await readFile(configPath,'utf8'));
  assert.equal(config.mcpServers.other.command,'existing');
  await writeFile(configPath,'{}');
  const scan = await api('repos/connect',{repoPath,rescanOnly:true});
  assert.deepEqual(scan.installedFiles,[]);
  assert.equal(scan.node.id,installed.node.id);
  assert.equal(await readFile(configPath,'utf8'),'{}');
});

test('Only the assignee can accept current work and a repeated acceptance is idempotent', async () => {
  const task = await createTask();
  const url = 'tasks/'+task.id+'/update';
  const report = {nodeId:sync,status:'in_progress',resultSummary:'Review fixture AB-382'};
  assert.equal((await request(url,{...report,nodeId:auth})).status,409);
  assert.equal((await request(url,{...report,status:'completed'})).status,409);
  const progress = await api(url,report);
  assert.equal((await request(url,{...report,status:'completed',expectedUpdatedAt:'stale'})).status,409);
  const approval = {...report,status:'completed',expectedUpdatedAt:progress.task.updatedAt};
  assert.equal((await api(url,approval)).task.status,'completed');
  assert.equal((await api(url,approval)).idempotent,true);
  assert.ok(!(await handoff()).assignments.some(t=>t.id === task.id));
});

test('Redelivery reuses the parent and the agent turn without delegating twice', async () => {
  const payload = {requestId:'client-delivery-sample',spaceId:'space-core',body:'@auth-service delegate the tenant_region validation check to @sync-engine'};
  const {message} = await api('spaces/messages',payload);
  const repeat = await api('spaces/messages',payload);
  assert.equal(repeat.message.id,message.id);
  assert.equal(repeat.idempotent,true);
  assert.equal((await request('spaces/messages',{...payload,body:'Different message'})).status,409);
  const turn = {nodeId:auth,parentMessageId:message.id};
  const first = await respond(turn);
  const redelivery = await respond(turn);
  assert.equal(redelivery.idempotent,true);
  assert.equal(redelivery.reply.id,first.reply.id);
  const state = await api('state');
  assert.equal(state.tasks.length,1);
  assert.equal(state.chatMessages.filter(m=>m.body===payload.body).length,1);
  assert.equal(state.chatMessages.find(m=>m.id===message.id).replies.length,2);
});
