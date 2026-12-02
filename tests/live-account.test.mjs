import assert from "node:assert/strict";
import { test } from "node:test";
import account from "../../livemarket-ms-auth/src/routes/account.ts";
import { sign } from "../../livemarket-ms-auth/node_modules/hono/dist/middleware/jwt/index.js";

test("Live persiste solo para el titular B2B y devuelve el valor guardado", async t => {
  const owner = crypto.randomUUID();
  const other = crypto.randomUUID();
  const env = { JWT_SECRET: "fixture", SUPABASE_URL: "https://fixture.invalid", SUPABASE_SERVICE_ROLE_KEY: "fixture" };
  let live = false;
  let updates = 0;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/profiles")) return Response.json({ role: "B2B" });
    assert.equal(url.pathname, "/rest/v1/b2b_stores");
    assert.equal(url.searchParams.get("profile_id"), "eq." + owner);
    assert.equal(options.method, "PATCH");
    live = JSON.parse(options.body).is_live;
    updates++;
    return Response.json({ profile_id: owner, is_live: live });
  });
  const token = (role, store_id) => sign({ sub: owner, store_id, role, iss: "ms1-auth", exp: Math.floor(Date.now()/1000) + 60 }, env.JWT_SECRET);
  const send = (jwt, body) => account.request("/live", {
    method: "PATCH", headers: { "content-type": "application/json", ...(jwt ? { authorization: "Bearer " + jwt } : {}) },
    body: JSON.stringify(body)
  }, env);
  assert.equal((await send(null, { is_live: true })).status, 401);
  assert.equal((await send(await token("B2C", owner), { is_live: true })).status, 403);
  assert.equal((await send(await token("B2B", other), { is_live: true })).status, 403);
  const jwt = await token("B2B", owner);
  assert.equal((await send(jwt, { is_live: true, store_id: other })).status, 400);
  assert.equal(updates, 0);
  for (const expected of [true, false]) {
    const response = await send(jwt, { is_live: expected });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.is_live, expected);
    assert.equal(live, expected);
  }
  assert.equal(updates, 2);
});
