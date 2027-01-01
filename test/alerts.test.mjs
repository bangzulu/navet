import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Storningar } from '../packages/alerts/index.mjs';

// Efter en tyst period (data äldre än 15 min) ska första anropet vänta på den nya hämtningen,
// inte svara "inte tillgänglig" med noll störningar.
test('gammal data: första anropet väntar in ny hämtning', async () => {
  const srv = createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end('[]'); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  try {
    const s = new Storningar({ url: `http://127.0.0.1:${srv.address().port}/v1/messages` });
    s.data = []; s.hamtad = Date.now() - 90 * 60000; s.forsok = s.hamtad;
    const { data } = await s.hamta();
    assert.ok(Array.isArray(data), 'data ska finnas efter ny hämtning');
  } finally { srv.close(); }
});
