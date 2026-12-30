import test from "node:test";
import assert from "node:assert/strict";
import { fetchGeminiWithTimeout, getGeminiModels } from "../worker.js";
import { handleGoogleOAuthCallback, workspaceChatContext } from "../worker/google-workspace.js";

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function mockD1(savedState) {
  const writes = [];
  return {
    writes,
    prepare(sql) {
      return {
        async run() {
          return { success: true };
        },
        bind(...values) {
          return {
            async run() {
              if (sql.includes("INSERT INTO google_workspace_accounts")) writes.push({ sql, values });
              return { success: true };
            },
            async first() {
              if (sql.includes("SELECT state_hash,user_id,code_verifier")) {
                return savedState || null;
              }
              if (sql.includes("SELECT refresh_token_enc")) return null;
              return null;
            }
          };
        }
      };
    }
  };
}

test("Gemini model discovery is aborted at the configured timeout", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  });
  try {
    await assert.rejects(
      getGeminiModels({ GEMINI_API_KEY: "test-key" }, true),
      (error) => error.code === "GEMINI_REQUEST_TIMEOUT"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini model discovery follows pagination beyond ten pages", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls += 1;
    const pageToken = new URL(url).searchParams.get("pageToken");
    const page = pageToken ? Number(pageToken) : 0;
    return Response.json({
      models: [{ name: "models/gemini-page-" + page, supportedGenerationMethods: ["generateContent"] }],
      ...(page < 10 ? { nextPageToken: String(page + 1) } : {})
    });
  };
  try {
    const models = await getGeminiModels({ GEMINI_API_KEY: "test-key" }, true, 5000);
    assert.equal(calls, 11);
    assert.equal(models.length, 11);
    assert.equal(models.at(-1).name, "gemini-page-10");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini model discovery uses one deadline across all pages", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (_url, init) => {
    calls += 1;
    if (calls === 1) {
      await new Promise((resolve) => setTimeout(resolve, 12));
      return Response.json({
        models: [{ name: "models/gemini-first", supportedGenerationMethods: ["generateContent"] }],
        nextPageToken: "next"
      });
    }
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  };
  try {
    await assert.rejects(
      getGeminiModels({ GEMINI_API_KEY: "test-key" }, true, 25),
      (error) => error.code === "GEMINI_REQUEST_TIMEOUT"
    );
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini request is aborted at the configured timeout and classified", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  });
  try {
    await assert.rejects(
      fetchGeminiWithTimeout("https://example.invalid/generate", { method: "POST" }, 5),
      (error) => error.code === "GEMINI_REQUEST_TIMEOUT"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini timeout remains active while reading a stalled response body", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => new Response(new ReadableStream({
    start(controller) {
      init.signal.addEventListener("abort", () => controller.error(new Error("body aborted")), { once: true });
    }
  }));
  try {
    await assert.rejects(
      fetchGeminiWithTimeout("https://example.invalid/generate", { method: "POST" }, 5),
      (error) => error.code === "GEMINI_REQUEST_TIMEOUT"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OAuth callback rejects a state whose stored hash does not match", async () => {
  const db = mockD1({
    state_hash: "not-the-request-state-hash",
    user_id: "test-user",
    code_verifier: "test-verifier",
    expires_at: Math.floor(Date.now() / 1000) + 600
  });
  const originalWarn = console.warn;
  const logs = [];
  console.warn = (entry) => logs.push(String(entry));
  try {
    const request = new Request("https://webmobile-ai-os-api.webmobile-ai-os.workers.dev/integrations/google/callback?state=test-state&code=one-time-code");
    const response = await handleGoogleOAuthCallback(request, { DB: db });
    assert.equal(response.status, 302);
    assert.match(response.headers.get("Location"), /google_workspace=expired_state/);
    assert.ok(logs.some((entry) => entry.includes('"reason":"hash_mismatch"')));
  } finally {
    console.warn = originalWarn;
  }
});

test("Google Workspace account lookup is bounded by its request deadline", async () => {
  const db = {
    prepare() {
      return {
        async run() { return { success: true }; },
        bind() {
          return {
            first() { return new Promise(() => {}); }
          };
        }
      };
    }
  };
  const result = await workspaceChatContext({ DB: db }, "test-user", "покажи последние письма", 5);
  assert.deepEqual(result, { status: "timeout" });
});

test("OAuth callback reports token exchange failure without logging credentials", async () => {
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const logs = [];
  console.error = (entry) => logs.push(String(entry));
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://oauth2.googleapis.com/token");
    const body = new URLSearchParams(init.body);
    assert.equal(body.get("redirect_uri"), "https://webmobile-ai-os-api.webmobile-ai-os.workers.dev/integrations/google/callback");
    assert.equal(body.get("code_verifier"), "test-verifier");
    assert.equal(body.get("code"), "one-time-code");
    return Response.json({ error: "invalid_grant" }, { status: 400 });
  };
  const db = mockD1({
    state_hash: await sha256Hex("test-state"),
    user_id: "test-user",
    code_verifier: "test-verifier",
    expires_at: Math.floor(Date.now() / 1000) + 600
  });
  try {
    const request = new Request("https://webmobile-ai-os-api.webmobile-ai-os.workers.dev/integrations/google/callback?state=test-state&code=one-time-code");
    const response = await handleGoogleOAuthCallback(request, {
      DB: db,
      GOOGLE_CLIENT_SECRET: "test-client-secret",
      GOOGLE_TOKEN_ENCRYPTION_KEY: "test-encryption-key-at-least-32-characters"
    });
    assert.equal(response.status, 302);
    assert.match(response.headers.get("Location"), /google_workspace=token_exchange_failed/);
    assert.ok(logs.some((entry) => entry.includes("google_oauth_token_exchange_failed")));
    assert.ok(logs.every((entry) => !entry.includes("one-time-code") && !entry.includes("test-client-secret") && !entry.includes("test-verifier")));
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  }
});

test("OAuth callback encrypts and persists tokens after a successful exchange", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url) === "https://oauth2.googleapis.com/token") {
      return Response.json({
        access_token: "access-token-secret",
        refresh_token: "refresh-token-secret",
        expires_in: 3600,
        scope: "openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/drive.readonly"
      });
    }
    if (String(url) === "https://www.googleapis.com/oauth2/v2/userinfo") return Response.json({ email: "user@example.test" });
    throw new Error("Unexpected outbound URL");
  };
  const db = mockD1({
    state_hash: await sha256Hex("test-state"),
    user_id: "test-user",
    code_verifier: "test-verifier",
    expires_at: Math.floor(Date.now() / 1000) + 600
  });
  try {
    const request = new Request("https://webmobile-ai-os-api.webmobile-ai-os.workers.dev/integrations/google/callback?state=test-state&code=one-time-code");
    const response = await handleGoogleOAuthCallback(request, {
      DB: db,
      GOOGLE_CLIENT_SECRET: "test-client-secret",
      GOOGLE_TOKEN_ENCRYPTION_KEY: "test-encryption-key-at-least-32-characters"
    });
    assert.equal(response.status, 302);
    assert.match(response.headers.get("Location"), /google_workspace=connected/);
    assert.equal(db.writes.length, 1);
    const storedValues = db.writes[0].values.join("|");
    assert.ok(!storedValues.includes("access-token-secret"));
    assert.ok(!storedValues.includes("refresh-token-secret"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Wrangler config keeps redacted full-sample invocation logs enabled", async () => {
  const { readFile } = await import("node:fs/promises");
  const config = await readFile(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(config, /\[observability\][^[]*?enabled = true/);
  assert.match(config, /redact_query_string = true/);
  assert.match(config, /\[observability\.logs\][^[]*?invocation_logs = true/);
  assert.match(config, /head_sampling_rate = 1/);
});
