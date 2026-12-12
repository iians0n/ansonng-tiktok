import { once } from 'node:events';
import { startWorkspace } from './workspace.mjs';

const demo = await startWorkspace({ BATON_DEMO_MODE: '1' });
try {
  const res = await fetch(demo.origin + '/api/state');
  if (!res.ok || !(await res.json()).demoMode) throw Error('Sample workspace failed to start.');
  console.log('\n  Baton sample workspace\n  ' + demo.origin + '/dashboard?node=sync-engine');
  console.log('  Open the URL above. Press Ctrl+C to discard this temporary workspace.\n');
  await Promise.race([once(process, 'SIGINT'), once(process, 'SIGTERM'), once(demo.child, 'exit')]);
} finally {
  await demo.close();
}
