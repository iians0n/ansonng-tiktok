import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, cp, copyFile, mkdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { startWorkspace } from './workspace.mjs';
import { runDemoChat } from './demo-chat.mjs';

const root = resolve(import.meta.dirname, '..');
const shutdown = new AbortController();
const stop = () => shutdown.abort();
// A terminal and npm can both forward the same interrupt. Keep listening
// until both disposable servers have closed and their directories are gone.
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

async function runNode(args, cwd, env, signal) {
  const proc = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'] });
  const done = once(proc, 'exit');
  const cancel = () => proc.kill('SIGTERM');
  signal.addEventListener('abort', cancel, { once: true });
  try {
    if (signal.aborted) cancel();
    const [code] = await done;
    signal.throwIfAborted();
    if (code !== 0) throw Error('Command failed. See the diagnostic above.');
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

async function installIfNeeded(signal) {
  const deps = join(root, 'node_modules');
  const installed = await stat(deps).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!installed) {
    if (!process.env.npm_execpath) throw Error('From the checkout, run npm run demo to install the locked packages.');
    console.log('First run: installing the locked packages with npm ci. A cold cache needs network access.');
    await runNode([process.env.npm_execpath, 'ci', '--include=dev', '--no-audit', '--no-fund'], root, process.env, signal);
  }
  try {
    await access(join(deps, 'next', 'dist', 'bin', 'next'));
    await access(join(deps, 'typescript', 'package.json'));
  } catch {
    throw Error('This checkout has an incomplete dependency install. Run npm ci --include=dev, then npm run demo.');
  }
}

// Build in the same disposable directory as the server. A developer can keep
// their normal .next output, environment files, database and port in use.
async function buildSample({ root, dir, env, signal }) {
  console.log('Building the sample in its temporary workspace…');
  await cp(join(root, 'src'), join(dir, 'src'), { recursive: true });
  await mkdir(join(dir, 'data'));
  for (const file of ['tsconfig.json', 'postcss.config.mjs', 'data/doc.synced.v2.schema.json']) {
    await copyFile(join(root, file), join(dir, file));
  }
  await runNode([join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'build'], dir, env, signal);
}

let workspace;
let sample;
try {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 13)) throw Error('Use Node.js 22.13 or newer with npm, then run npm run demo.');
  const args = process.argv.slice(2);
  if (args.some(arg => !['--skip-build', '--dashboard'].includes(arg))) throw Error('Usage: npm run demo [-- --dashboard]. The demo selects an available loopback port.');
  await installIfNeeded(shutdown.signal);
  const prepareBuild = args.includes('--skip-build') ? undefined : buildSample;
  const dashboardOnly = args.includes('--dashboard');
  // The protected seeded sample rejects team joins. Use the ordinary team API
  // in a separate empty workspace and serve both rooms from the same build.
  const rehearsal = { BATON_DEMO_MODE: '1', BATON_PLAN_DEMO: '1' };
  const mode = dashboardOnly ? rehearsal : { BATON_CLOUD_MODE: '1' };
  workspace = await startWorkspace(mode, { prepareBuild, signal: shutdown.signal });
  if (!dashboardOnly) {
    sample = await startWorkspace(rehearsal, { buildDir: join(workspace.dir, '.next'), signal: shutdown.signal });
  }
  const dashboard = sample || workspace;
  const state = await fetch(dashboard.origin + '/api/state', { signal: shutdown.signal });
  if (!state.ok || !(await state.json()).demoMode) throw Error('Sample workspace failed to start.');
  console.log('\nBaton sample workspace');
  if (!dashboardOnly) console.log('Team chat: ' + workspace.origin + '/team');
  console.log('Seeded service dashboard (separate sample): ' + dashboard.origin + '/dashboard?node=sync-engine');
  console.log('Plan rehearsal (same seeded sample): ' + dashboard.origin + '/dashboard/plan');
  console.log('Press Ctrl+C to stop and discard temporary demo data.\n');
  if (dashboardOnly) {
    await Promise.race([once(shutdown.signal, 'abort'), once(workspace.child, 'exit')]);
  } else {
    workspace.child.once('exit', stop);
    await runDemoChat({ origin: workspace.origin, signal: shutdown.signal });
  }
} catch (error) {
  if (!shutdown.signal.aborted) {
    console.error('Baton demo: ' + error.message);
    process.exitCode = 1;
  }
} finally {
  try {
    if (sample) await sample.close();
  } finally {
    if (workspace) await workspace.close();
  }
  process.removeListener('SIGINT', stop);
  process.removeListener('SIGTERM', stop);
}
