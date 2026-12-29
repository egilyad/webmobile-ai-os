import test from "node:test";
import assert from "node:assert/strict";
import { handleResearchGateway } from "../worker/research-gateway.js";

const headers = { "Content-Type": "application/json" };
const user = { id: "test-user" };
const req = (path, method = "GET") => new Request("https://example.test" + path, { method });

test("unrelated routes pass through", async () => {
  assert.equal(await handleResearchGateway(req("/conversations"), {}, user, headers), null);
});
test("research requires an authenticated user", async () => {
  const r = await handleResearchGateway(req("/research/health"), {}, null, headers);
  assert.equal(r.status, 401);
  assert.equal((await r.json()).error.code, "UNAUTHORIZED");
});
test("capabilities honestly report disabled providers", async () => {
  const r = await handleResearchGateway(req("/research/capabilities"), {}, user, headers);
  const b = await r.json();
  assert.equal(b.schemaVersion, "1.0");
  assert.equal(b.operation, "capabilities");
  assert.equal(b.ok, true);
  assert.deepEqual(b.items.map(p => p.id), ["exa", "jina"]);
  assert.ok(b.items.every(p => p.status === "disabled"));
});
test("health reports degraded until providers are configured", async () => {
  const r = await handleResearchGateway(req("/research/health"), {}, user, headers);
  assert.equal((await r.json()).items[0].status, "degraded");
});
test("unimplemented operations fail closed", async () => {
  for (const path of ["/research/search", "/research/read"]) {
    const r = await handleResearchGateway(req(path, "POST"), {}, user, headers);
    assert.equal(r.status, 503);
    assert.equal((await r.json()).error.code, "NEED_SETUP");
  }
  const r = await handleResearchGateway(req("/research/evidence/abc"), {}, user, headers);
  assert.equal(r.status, 503);
});
test("unknown routes and wrong methods are rejected", async () => {
  assert.equal((await handleResearchGateway(req("/research/unknown"), {}, user, headers)).status, 404);
  assert.equal((await handleResearchGateway(req("/research/search"), {}, user, headers)).status, 405);
});
