// Guard against GLSL mistakes that only show up on the GPU: duplicate local names inside one function.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
test('bendPart declares each local once', () => {
  const body = html.match(/vec3 bendPart\([^)]*\) \{([\s\S]*?)\n      \}/)[1];
  const names = [...body.matchAll(/(?:(?:float|vec[234])\s+|,\s*)([A-Za-z_]\w*)\s*=(?!=)/g)].map(m => m[1]);
  const dup = names.filter((n, i) => names.indexOf(n) !== i);
  assert.deepEqual(dup, [], `duplicate locals: ${dup}`);
});
