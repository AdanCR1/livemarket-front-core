import assert from "node:assert/strict";
import { test } from "node:test";

const origin = process.env.MARKETCLOUD_TEST_ORIGIN || "http://localhost:4321";
const validBody = { plan: "PRO", idempotency_key: "entrega-a-smoke-test" };

// Claims sin firma para probar los rechazos tempranos del BFF, sin cuentas ni llamadas de pago.
function fixtureCookie(role) {
  const claims = Buffer.from(JSON.stringify({
    role,
    store_id: "00000000-0000-4000-8000-000000000001",
    exp: Math.floor(Date.now() / 1000) + 60,
  })).toString("base64url");
  return `mc_session=e30.${claims}.test`;
}

const cases = [
  { name: "rechaza una sesión ausente", status: 401 },
  { name: "rechaza un origen externo", status: 403, requestOrigin: "https://example.invalid" },
  { name: "rechaza a B2C", status: 403, role: "B2C" },
  { name: "rechaza Enterprise", status: 400, role: "B2B", fields: { plan: "ENTERPRISE" } },
  { name: "rechaza un monto alterado", status: 400, role: "B2B", fields: { amount: 0.01 } },
  { name: "rechaza una referencia ajena", status: 400, role: "B2B", fields: { reference_id: "otra-tienda" } },
  { name: "rechaza una cuenta destino del cliente", status: 400, role: "B2B", fields: { target_account_id: "otra-cuenta" } },
];

for (const scenario of cases) {
  test(scenario.name, async () => {
    const headers = new Headers({
      Origin: scenario.requestOrigin ?? origin,
      "Content-Type": "application/json",
    });
    if (scenario.role) headers.set("Cookie", fixtureCookie(scenario.role));
    const response = await fetch(new URL("/api/plans/qr", origin), {
      method: "POST",
      headers,
      body: JSON.stringify({ ...validBody, ...scenario.fields }),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, scenario.status);
    assert.equal((await response.json()).success, false);
  });
}
