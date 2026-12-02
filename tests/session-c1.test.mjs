import assert from 'node:assert/strict';
import { test } from 'node:test';

const origin = process.env.MARKETCLOUD_TEST_ORIGIN || 'http://localhost:4321';

for (const [label, body, status] of [
  ['rechaza credenciales en el endpoint de cookies', { email: 'fixture@example.invalid', password: 'fixture' }, 400],
  ['rechaza un JWT malformado', { token: 'invalid' }, 401],
]) {
  test(label, async () => {
    const response = await fetch(`${origin}/api/session`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, status);
    assert.equal(response.headers.has('set-cookie'), false);
  });
}
