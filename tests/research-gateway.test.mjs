import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../worker/research-gateway.js", import.meta.url), "utf8");
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const { isAllowedReaderUrl, validateSearchRequest, validateReadRequest, handleResearchGateway, handleResearchTokenManagement } = await import(moduleUrl);
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const hash = (value) => createHash("sha256").update(value).digest("hex");

function mockDb({ acceptedHash = null, acceptedTokenExpiresAt = Number.MAX_SAFE_INTEGER, evidenceUserId = null, evidenceId = "evidence-1" } = {}) {
  const state = { insertedToken: null, revoked: false };
  return {
    state,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (sql.startsWith("INSERT INTO research_gateway_tokens")) state.insertedToken = args;
              if (sql.startsWith("DELETE FROM research_gateway_tokens")) state.revoked = true;
            },
            async first() {
              if (sql.includes("FROM research_gateway_tokens JOIN users")) {
                return args[0] === acceptedHash && args[1] < acceptedTokenExpiresAt ? { id: "user-1" } : null;
              }
              if (sql.includes("FROM research_evidence WHERE id=? AND user_id=?")) {
                if (args[0] !== evidenceId || args[1] !== evidenceUserId) return null;
                return {
                  id: evidenceId, requestId: "request-1", url: "https://docs.example.com/",
                  title: "Evidence", excerpt: "Scoped evidence", provider: "jina",
                  capturedAt: new Date().toISOString(),
                  expiresAt: new Date(Date.now() + 3600000).toISOString()
                };
              }
              if (sql.includes("SELECT expires_at,created_at FROM research_gateway_tokens")) {
                return null;
              }
              return null;
            }
          };
        },
        async run() {}
      };
    },
    async batch() {}
  };
}

test("Jina requires an exact operator-approved HTTPS hostname", () => {
  assert.equal(isAllowedReaderUrl("https://docs.example.com/page", ["docs.example.com"]), true);
  assert.equal(isAllowedReaderUrl("https://docs.example.com/page", []), false);
  assert.equal(isAllowedReaderUrl("https://sub.docs.example.com/page", ["docs.example.com"]), false);
  assert.equal(isAllowedReaderUrl("http://docs.example.com/page", ["docs.example.com"]), false);
  assert.equal(isAllowedReaderUrl("https://docs.example.com:8443/page", ["docs.example.com"]), false);
  assert.equal(isAllowedReaderUrl("https://user:pass@docs.example.com/page", ["docs.example.com"]), false);
});

test("Jina rejects local and private network destinations even if allowlisted", () => {
  for (const url of [
    "https://localhost/", "https://localhost./", "https://service.local/", "https://service.local./", "https://127.0.0.1/",
    "https://10.0.0.8/", "https://192.168.1.2/", "https://169.254.169.254/",
    "https://[::1]/", "https://[::]/", "https://[::ffff:127.0.0.1]/",
    "https://2130706433/", "https://0x7f000001/"
  ]) assert.equal(isAllowedReaderUrl(url, [
    "localhost", "service.local", "127.0.0.1", "10.0.0.8", "192.168.1.2",
    "169.254.169.254", "::1", "::", "::ffff:127.0.0.1", "2130706433", "0x7f000001"
  ]), false, url);
});

test("search validation enforces bounded supported inputs", () => {
  assert.equal(validateSearchRequest({ query: "agent architecture", limit: 5, category: "web", providers: ["exa"] }), true);
  assert.equal(validateSearchRequest({ query: "   " }), false);
  assert.equal(validateSearchRequest({ query: "x".repeat(1001) }), false);
  assert.equal(validateSearchRequest({ query: "valid", limit: 11 }), false);
  assert.equal(validateSearchRequest({ query: "valid", limit: 0 }), false);
  assert.equal(validateSearchRequest({ query: "valid", providers: ["unknown"] }), false);
  assert.equal(validateSearchRequest({ query: "valid", saveEvidence: "yes" }), false);
  assert.equal(validateSearchRequest(null), false);
});

test("read validation enforces bounded inputs", () => {
  assert.equal(validateReadRequest({ url: "https://docs.example.com/", maxCharacters: 12000 }), true);
  assert.equal(validateReadRequest({ url: "x".repeat(2049) }), false);
  assert.equal(validateReadRequest({ url: "https://docs.example.com/", maxCharacters: 12001 }), false);
  assert.equal(validateReadRequest({ url: "https://docs.example.com/", saveEvidence: 1 }), false);
  assert.equal(validateReadRequest({ url: 42 }), false);
});

test("Research API accepts the dedicated token hash, not a WebMobile session token", async () => {
  const gatewayToken = "research-gateway-token-".padEnd(43, "x");
  const db = mockDb({ acceptedHash: hash(gatewayToken) });
  const env = { DB: db };
  const gatewayRequest = new Request("https://api.example.test/research/capabilities", {
    headers: { Authorization: "Bearer " + gatewayToken }
  });
  const gatewayResponse = await handleResearchGateway(gatewayRequest, env, headers);
  assert.equal(gatewayResponse.status, 200);

  const sessionRequest = new Request("https://api.example.test/research/capabilities", {
    headers: { Authorization: "Bearer " + "webmobile-session-token".padEnd(43, "s") }
  });
  const sessionResponse = await handleResearchGateway(sessionRequest, env, headers);
  assert.equal(sessionResponse.status, 401);
  assert.equal((await sessionResponse.json()).error.code, "UNAUTHORIZED");
});

test("token creation stores only SHA-256 and returns the raw token once", async () => {
  const db = mockDb();
  const env = { DB: db };
  const response = await handleResearchTokenManagement(
    new Request("https://api.example.test/research/token", { method: "POST" }),
    env,
    { id: "user-1" },
    headers
  );
  const payload = await response.json();
  assert.equal(response.status, 201);
  assert.equal(typeof payload.token, "string");
  assert.equal(payload.token.length, 43);
  assert.equal(db.state.insertedToken[0], hash(payload.token));
  assert.notEqual(db.state.insertedToken[0], payload.token);
  assert.equal(db.state.insertedToken[1], "user-1");
  assert.equal(payload.expiresAt > Math.floor(Date.now() / 1000), true);
});

test("token revocation removes the user's active gateway token", async () => {
  const db = mockDb();
  const response = await handleResearchTokenManagement(
    new Request("https://api.example.test/research/token", { method: "DELETE" }),
    { DB: db },
    { id: "user-1" },
    headers
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(db.state.revoked, true);
});

test("expired Research Gateway tokens are rejected", async () => {
  const token = "expired-research-gateway-token".padEnd(43, "x");
  const db = mockDb({ acceptedHash: hash(token), acceptedTokenExpiresAt: 1 });
  const response = await handleResearchGateway(
    new Request("https://api.example.test/research/capabilities", {
      headers: { Authorization: "Bearer " + token }
    }),
    { DB: db },
    headers
  );
  assert.equal(response.status, 401);
});

test("evidence retrieval is scoped to the token owner's user ID", async () => {
  const token = "research-gateway-token".padEnd(43, "x");
  const db = mockDb({
    acceptedHash: hash(token),
    evidenceUserId: "user-2",
    evidenceId: "evidence-1"
  });
  const response = await handleResearchGateway(
    new Request("https://api.example.test/research/evidence/evidence-1", {
      headers: { Authorization: "Bearer " + token }
    }),
    { DB: db },
    headers
  );
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, "NOT_FOUND");
});

test("evidence can be retrieved by its owning user", async () => {
  const token = "research-gateway-token".padEnd(43, "x");
  const db = mockDb({
    acceptedHash: hash(token),
    evidenceUserId: "user-1",
    evidenceId: "evidence-1"
  });
  const response = await handleResearchGateway(
    new Request("https://api.example.test/research/evidence/evidence-1", {
      headers: { Authorization: "Bearer " + token }
    }),
    { DB: db },
    headers
  );
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.items[0].id, "evidence-1");
  assert.equal(payload.items[0].excerpt, "Scoped evidence");
});
