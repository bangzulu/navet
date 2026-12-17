// Röktest av en byggd datarelease. Körs med DATA=<ut-mapp> npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const DATA = process.env.DATA;
const las = f => JSON.parse(readFileSync(join(DATA, f), 'utf8'));

test('meta.json finns och har schema 1', { skip: !DATA }, () => {
  const m = las('meta.json');
  assert.equal(m.schema, 1);
  assert.ok(m.byggd);
});
