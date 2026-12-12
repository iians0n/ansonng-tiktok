import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { startWorkspace } from '../scripts/workspace.mjs';

test('A reviewer can verify the sample, answer it once and download the updated brief', async t => {
  const app = await startWorkspace({BATON_DEMO_MODE:'1'});
  t.after(() => app.close());
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport:{width:1440, height:940} });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const button = name => page.getByRole('button', {name, exact:true});
  const state = () => fetch(app.origin + '/api/state').then(r => r.json());
  const initial = await state();
  assert.equal(initial.demoMode, true);
  assert.equal(initial.nodes.length, 5);
  assert.equal(initial.llmStatus.configured, false);
  await page.route('**/api/state', route => route.fulfill({status:503,json:{error:'offline'}}));
  await page.goto(app.origin + '/dashboard?node=sync-engine');
  await page.getByText('Workspace unavailable', {exact:true}).waitFor();
  await page.unroute('**/api/state');
  await button('Retry').click();
  await page.getByText('Needs your answer', { exact:true }).waitFor();
  await page.getByText('View sample schema evidence').click();
  const question = page.getByRole('region', {name: 'Open handoff questions'});
  const schema = JSON.parse(await question.locator('pre').innerText());
  assert.equal(schema.properties.tenantRegion.type, 'string');
  assert.equal(schema.properties.revisionNum.type, 'integer');
  const reply = 'Sample producer schema confirmed. tenantRegion is a top-level string and revisionNum is an integer.';
  await question.locator('textarea').fill(reply);
  if (process.env.BATON_CAPTURE_DEMO) {
    await question.evaluate(el => el.scrollIntoView({block:'center'}));
    await page.screenshot({path: 'docs/sample.png'});
  }
  const answered = page.waitForResponse(r => r.url().endsWith('/api/messages/msg-seed-2/reply'));
  await button('Reply to question').click();
  assert.equal((await answered).status(), 200);
  await question.waitFor({state:'detached'});
  assert.equal((await state()).messages.find(q => q.id === 'msg-seed-2').status, 'answered');
  await button('Agent Context Payload').click();
  await page.locator('pre').filter({hasText:reply}).first().waitFor();
  const file = page.waitForEvent('download');
  await page.getByTitle('Download Markdown').click();
  const md = await readFile(await (await file).path(), 'utf8');
  assert.ok(md.includes(reply));
  assert.ok(md.includes('doc-publisher.ts'));
  assert.ok(!md.includes('OPEN QUESTION [`msg-seed-2`]'));

  await page.route('**/api/state', route => route.fulfill({status:503,json:{error:'offline'}}));
  await button('Retry now').waitFor();
  await page.unroute('**/api/state');
  await button('Retry now').click();
  await button('Retry now').waitFor({state:'detached'});
  await button('Messages').click();
  const input = page.locator('textarea:visible').first();
  await page.route('**/api/spaces/messages', route => route.fulfill({status:503,json:{error:'Offline test'}}));
  const draft = 'Keep this unsent draft';
  await input.fill(draft);
  const failed = page.waitForResponse(r => r.status() === 503);
  await input.press('Enter');
  await failed;
  await page.getByText(/Offline test/i).first().waitFor();
  assert.equal(await input.inputValue(), draft);
  for (const width of [1280,1024,768,390]) {
    await page.setViewportSize({width,height:820});
    await page.waitForFunction(() => [...document.querySelectorAll('textarea')].some(el => el.getBoundingClientRect().width >= 120));
    const rect = await input.boundingBox();
    assert.ok(rect.width >= 120 && rect.x >= 0 && rect.x+rect.width <= width+1, JSON.stringify({width, rect}));
    assert.equal(await input.inputValue(), draft);
  }
  await page.unroute('**/api/spaces/messages');
  await page.setViewportSize({width:1280, height:900});
  // Lose the acknowledgement *after* SQLite has saved the note. A retry must
  // preserve its request ID and must not leave a second message in the space.
  const lost = 'Saved before the simulated connection loss';
  const endpoint = app.origin + '/api/spaces/messages';
  await page.route(endpoint, async route => {
    if (route.request().method() !== 'POST') return route.continue();
    const saved = await route.fetch();
    assert.ok(saved.ok());
    await route.fulfill({status:503,json:{error:'Lost response after save'}});
  });
  await input.fill(lost);
  await input.press('Enter');
  await page.getByText(/Lost response after save/).first().waitFor();
  assert.equal(await input.inputValue(), lost);
  const copies = async () => (await (await fetch(endpoint)).json()).messages.filter(m => m.body === lost);
  assert.equal((await copies()).length, 1);
  await page.unroute(endpoint);
  const retry = page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'POST');
  await input.press('Enter');
  assert.ok((await retry).ok());
  await page.waitForFunction(() => document.querySelector('textarea')?.value === '');
  assert.equal((await copies()).length, 1);

  await input.fill('@auth-service delegate the tenant_region validation check to @sync-engine');
  const agent = page.waitForResponse(r => r.url().endsWith('/api/spaces/agent-respond'));
  await input.press('Enter');
  assert.equal((await agent).status(),200);
  const {tasks} = await state();
  assert.equal(tasks.length,1);
  assert.equal(tasks[0].status,'in_progress');
  await button('Context & Handoff').click();
  await page.getByText(tasks[0].id, {exact:true}).first().waitFor();
  await button('Accept report').click();
  await page.getByText('Report accepted', {exact:true}).first().waitFor();
  assert.equal((await state()).tasks[0].status,'completed');
  await page.reload();
  await page.locator('text=Human Brief').first().waitFor();
  await button('Agent Context Payload').click();
  await page.locator('pre').filter({hasText:reply}).first().waitFor();
  const updatedRules = await fetch(app.origin+'/api/admin/rules', {
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'add',rule:'A peer changed this rule during the browser session',severity:'hard'})
  });
  assert.equal(updatedRules.status,200);
  await page.locator('pre').filter({hasText:'A peer changed this rule during the browser session'}).first().waitFor();
  await page.setViewportSize({width:390,height:820});
  await page.goto(app.origin + '/docs');
  assert.equal(await page.locator('body').evaluate(el => el.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
});
