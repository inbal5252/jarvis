// Finding a folder by name in the home folder (27 Dec: "open the Guy and Inbal AI videos folder" took four tries).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { homeNames, quietStderr } from '../tools.mjs';

test('a regex-like pattern finds the folder by its words, never inside Library', async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'hn-'));
  await fs.mkdir(path.join(home, 'Guy and Inbal AI videos')); await fs.mkdir(path.join(home, 'Library', 'Guy Inbal video'), { recursive: true });
  const none = async () => ({ stdout: '' });
  const r = await homeNames('.*Guy.*Inbal.*video.*', { home, runner: none });
  assert.match(r, /Guy and Inbal AI videos\/ \(folder\)/); assert.doesNotMatch(r, /Library/);
  assert.match(await homeNames('zebra', { home, runner: none }), /Nothing in your home folder/);
});
test('mdfind locale chatter is not an error', () => {
  assert.equal(quietStderr('2026-12-27 15:44:49.289 mdfind[74045:1121513] [UserQueryParser] Loading keywords and predicates for locale "en"\n'), '');
  assert.equal(quietStderr('real problem'), 'real problem');
});
