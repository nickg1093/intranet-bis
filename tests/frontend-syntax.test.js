import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// Prevent one syntax error in an imported browser module from disabling
// the entire authenticated Intranet (navigation, panels and buttons).
test('all frontend JavaScript modules parse without syntax errors', () => {
  const directory = join(process.cwd(), 'public', 'js');
  const files = readdirSync(directory).filter(name => name.endsWith('.js'));
  assert.ok(files.length > 0, 'No frontend JS files found');
  for (const name of files) {
    const file = join(directory, name);
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(result.status, 0, `Invalid syntax in ${name}: ${result.stderr || result.stdout}`);
  }
});
