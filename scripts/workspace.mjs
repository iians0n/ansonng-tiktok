import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

// Use a fresh working directory so Next cannot load the developer's .env.local.
// The child binds its own port. A failed start can never point tests at another app.
export async function startWorkspace(options = {}) {
  await access(join(root, '.next', 'BUILD_ID'));
  const dir = await mkdtemp(join(tmpdir(), 'baton-run-'));
  let child;
  async function stop() {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGTERM');
      await exited;
    }
  }
  async function close() {
    await stop();
    await rm(dir, { recursive: true, force: true });
  }
  async function start() {
    child = spawn(process.execPath, [join(root, 'scripts', 'serve.mjs')], {
      cwd: dir, stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      env: {
        HOME: dir, PATH: process.env.PATH, NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1', BATON_FAST_REPLAY: '1',
        ...options, BATON_DB_PATH: join(dir, 'workspace.db'), BATON_DEMO_ROOT: join(dir, 'examples')
      }
    });
    const [port] = await Promise.race([
      once(child, 'message', {signal: AbortSignal.timeout(30000)}),
      once(child, 'exit').then(() => {throw Error('Private server exited before startup');})
    ]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid local port');
    return 'http://127.0.0.1:' + port;
  }
  try {
    for (const name of ['.next', 'package.json', 'node_modules', 'next.config.ts', 'cli']) {
      await symlink(join(root, name), join(dir, name));
    }
    return { origin: await start(), dir, close, get child() { return child; },
      async restart() { await stop(); this.origin = await start(); return this.origin; } };
  } catch (err) {
    await close();
    throw err;
  }
}
