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
test("capabilities report missing provider setup", async () => {
  const r = await handleResearchGateway(req("/research/capabilities"), {}, user, headers);
  const b = await r.json();
  assert.equal(b.schemaVersion, "1.0");
  assert.equal(b.operation, "capabilities");
  assert.equal(b.ok, true);
  assert.deepEqual(b.items.map(p => p.id), ["exa", "jina"]);
  assert.ok(b.items.every(p => p.status === "needs_setup"));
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

test("Exa search maps results to gateway contract", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://api.exa.ai/search");
    assert.equal(init.headers["x-api-key"], "test-key");
    const body = JSON.parse(init.body);
    assert.equal(body.query, "research");
    assert.equal(body.numResults, 2);
    return Response.json({ results: [{ url: "https://example.com/page", title: "Example", highlights: ["Relevant text"] }, { url: "file:///etc/passwd" }] });
  };
  try {
    const r = await handleResearchGateway(new Request("https://example.test/research/search", {
      method: "POST", body: JSON.stringify({ query: "research", limit: 2 })
    }), { EXA_API_KEY: "test-key" }, user, headers);
    const b = await r.json();
    assert.equal(r.status, 200);
    assert.equal(b.items.length, 1);
    assert.equal(b.items[0].sourceType, "exa");
    assert.equal(b.items[0].snippet, "Relevant text");
    assert.equal(b.providers[0].status, "success");
  } finally { globalThis.fetch = original; }
});
test("invalid search and evidence requests never reach upstream", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw Error("Unexpected upstream call"); };
  try {
    for (const body of [{query:""}, {query:"x",limit:100}, {query:"x",providers:["unknown"]}, {query:"x",saveEvidence:true}]) {
      const r = await handleResearchGateway(new Request("https://example.test/research/search", {method:"POST",body:JSON.stringify(body)}), {EXA_API_KEY:"test-key"}, user, headers);
      assert.ok([400,503].includes(r.status));
    }
  } finally { globalThis.fetch = original; }
});

test("reader is opt-in and rejects unapproved URLs before upstream", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw Error("Unexpected upstream call"); };
  try {
    for (const url of ["http://example.com/", "https://127.0.0.1/", "https://localhost/", "https://example.com.evil.org/", "https://user@example.com/", "https://example.com:8443/"]) {
      const r = await handleResearchGateway(new Request("https://example.test/research/read", {method:"POST",body:JSON.stringify({url})}), {JINA_ALLOWED_HOSTS:"example.com"}, user, headers);
      assert.equal(r.status, 403, url);
    }
  } finally { globalThis.fetch = original; }
});
test("reader maps bounded content and does not forward session credentials", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://r.jina.ai/https://example.com/page");
    assert.equal(init.headers.Authorization, "Bearer jina-test");
    assert.equal(init.redirect, "error");
    return Response.json({data:{url:"https://example.com/page",title:"Page",content:"abcdef"}});
  };
  try {
    const r = await handleResearchGateway(new Request("https://example.test/research/read", {method:"POST",headers:{Authorization:"Bearer session-secret"},body:JSON.stringify({url:"https://example.com/page",maxCharacters:3})}), {JINA_ALLOWED_HOSTS:"example.com",JINA_API_KEY:"jina-test"}, user, headers);
    const b = await r.json();
    assert.equal(r.status,200);
    assert.equal(b.items[0].text,"abc");
    assert.equal(b.items[0].provider,"jina");
  } finally { globalThis.fetch = original; }
});
test("reader rejects reported redirects outside allowlist", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({data:{url:"https://other.example.org/",content:"content"}});
  try {
    const r = await handleResearchGateway(new Request("https://example.test/research/read", {method:"POST",body:JSON.stringify({url:"https://example.com/"})}), {JINA_ALLOWED_HOSTS:"example.com"}, user, headers);
    assert.equal(r.status,502);
  } finally { globalThis.fetch = original; }
});
