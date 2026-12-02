import assert from 'node:assert/strict';
import { test } from 'node:test';

const origin = process.env.MARKETCLOUD_TEST_ORIGIN || 'http://localhost:4321';
const assigned = new URL('/api/deliveries/assigned', origin);

// Solo se usa para ejercitar respuestas locales previas a MS4.
function fixtureCookie(role) {
  const payload = Buffer.from(JSON.stringify({ role, exp: Math.floor(Date.now() / 1000) + 60 })).toString('base64url');
  return `mc_session=e30.${payload}.test`;
}

test('el portal de reparto redirige a login sin sesión', async () => {
  const response = await fetch(new URL('/mis-envios', origin), { redirect: 'manual' });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/login?next=%2Fmis-envios');
});

test('las asignaciones requieren sesión', async () => {
  assert.equal((await fetch(assigned)).status, 401);
});

test('ni B2C ni B2B pueden consultar asignaciones de conductor', async () => {
  for (const role of ['B2C', 'B2B']) {
    const response = await fetch(assigned, { headers: { Cookie: fixtureCookie(role) } });
    assert.equal(response.status, 403);
    const result = await response.json();
    assert.equal(result.success, false);
    assert.equal(result.data, undefined);
  }
});

test('checkout exige dirección en DELIVERY y no lo convierte a PICKUP', async () => {
  const response = await fetch(new URL('/api/checkout', origin), {
    method: 'POST',
    headers: { Cookie: fixtureCookie('B2C'), Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({store_id:'10000000-0000-4000-8000-000000000001',delivery_type:'DELIVERY',
      items:[{product_id:'10000000-0000-4000-8000-000000000002',quantity:1}]}),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error,/Dirección/);
});
