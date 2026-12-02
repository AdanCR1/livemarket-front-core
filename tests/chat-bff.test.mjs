import assert from 'node:assert/strict';
import { test } from 'node:test';

const base = process.env.MARKETCLOUD_TEST_ORIGIN || 'http://localhost:4321';
const route = `${base}/api/chat/conversations`;
function cookie(role) {
  const claims = Buffer.from(JSON.stringify({ role, exp: Math.floor(Date.now() / 1000) + 60 })).toString('base64url');
  return `mc_session=e30.${claims}.test`;
}
test('BFF de chat deniega visitante, DRIVER y mutación cruzada', async () => {
  for (const [role, origin, expected] of [[null, base, 401], ['DRIVER', base, 403], ['B2C', 'https://example.invalid', 403]]) {
    const headers = { Origin: origin, 'Content-Type': 'application/json' };
    if (role) headers.Cookie = cookie(role);
    const response = await fetch(route, { method: 'POST', headers, body: '{}', signal: AbortSignal.timeout(10000) });
    assert.equal(response.status, expected);
  }
});
