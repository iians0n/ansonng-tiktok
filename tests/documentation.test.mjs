import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const docs = ['README.md','DEMO_SCRIPT.md',
  ...fs.readdirSync(path.join(root, 'examples'), {recursive:true})
    .filter(file => file.endsWith('.md') && !file.split(path.sep).some(part => part.startsWith('.') || part === 'node_modules'))
    .map(file => 'examples/'+file),...fs.readdirSync(path.join(root, 'docs'))
  .filter(file => file.endsWith('.md')).map(file => 'docs/'+file)];

test('Documentation points at existing project files and sections', () => {
  for (const file of docs) {
    const content = read(file).replace(/```[\s\S]*?```/g,'');
    for (const [,url] of content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      if (/^https?:/.test(url)) continue;
      const [relative,hash] = decodeURIComponent(url).split('#');
      const target = relative ? path.join(path.dirname(file),relative) : file;
      assert.ok(fs.existsSync(path.join(root,target)), file+' → '+url);
      if (hash && target.endsWith('.md')) {
        const ids = Array.from(read(target).matchAll(/^#+ (.*)$/gm), m =>
          m[1].toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').replaceAll(' ','-'));
        assert.ok(ids.includes(hash), file+' → '+url);
      }
    }
  }
});

test('The HTTP reference covers each route and method', () => {
  const api = read('docs/API.md');
  const documented = Array.from(api.matchAll(/^\| `(GET|POST|DELETE) (\/api\/[^`?]+)(?:\?[^`]*)?` \|/gm),
    m => m[1]+' '+m[2]);
  const implemented = [];
  for (const file of fs.readdirSync(path.join(root,'src/app/api'), {recursive:true})) {
    if (!file.endsWith('route.ts')) continue;
    const url = '/api/'+path.dirname(file).split(path.sep).join('/').replace(/\[(\w+)\]/g, ':$1');
    for (const [,method] of read('src/app/api/'+file).matchAll(/export (?:async )?function (GET|POST|DELETE)\(/g)) {
      implemented.push(method+' '+url);
    }
  }
  assert.deepEqual(documented.sort(), implemented.sort());
});

test('The CLI reference matches tool names and required arguments', () => {
  const tools = JSON.parse(read('cli/tools.json'));
  const rows = read('docs/CLI.md').split('\n').filter(line => line.startsWith('| `baton_'));
  assert.equal(rows.length,tools.length);
  for (const {name,inputSchema} of tools) {
    const row = rows.find(line => line.split('`')[1] === name);
    assert.ok(row,name);
    const params = Array.from(row.split('|')[2].matchAll(/`(\w+)`/g), m=>m[1]);
    assert.deepEqual(params.sort(), (inputSchema.required || []).sort(),name);
  }
});
