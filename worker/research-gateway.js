const TOKEN_TTL_SECONDS = 90 * 24 * 60 * 60;
const MAX_QUERY_LENGTH = 1000;
const MAX_SEARCH_RESULTS = 10;
const MAX_READ_CHARACTERS = 12000;
const EXA_URL = "https://api.exa.ai/search";
const JINA_ORIGIN = "https://r.jina.ai/";

function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers });
}

function bytesToB64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function ensureResearchTables(env) {
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS research_gateway_tokens (token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires_at INTEGER NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
  ).run();
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS research_evidence (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,request_id TEXT NOT NULL,url TEXT NOT NULL,title TEXT NOT NULL,excerpt TEXT NOT NULL,provider TEXT NOT NULL,captured_at TEXT NOT NULL,expires_at TEXT NOT NULL)"
  ).run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_research_evidence_user_expiry ON research_evidence(user_id,expires_at)").run();
}

async function sessionUser(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 256) return null;
  const hash = await sha256Hex(token);
  return env.DB.prepare(
    "SELECT users.id FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires_at>?"
  ).bind(hash, Math.floor(Date.now() / 1000)).first();
}

async function gatewayUser(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length < 32 || token.length > 256) return null;
  await ensureResearchTables(env);
  const hash = await sha256Hex(token);
  return env.DB.prepare(
    "SELECT users.id FROM research_gateway_tokens JOIN users ON users.id=research_gateway_tokens.user_id WHERE research_gateway_tokens.token_hash=? AND research_gateway_tokens.expires_at>?"
  ).bind(hash, Math.floor(Date.now() / 1000)).first();
}

export async function handleResearchTokenManagement(request, env, user, cors) {
  await ensureResearchTables(env);
  if (request.method === "GET") {
    const token = await env.DB.prepare(
      "SELECT expires_at,created_at FROM research_gateway_tokens WHERE user_id=? AND expires_at>? ORDER BY created_at DESC LIMIT 1"
    ).bind(user.id, Math.floor(Date.now() / 1000)).first();
    return json({ configured: Boolean(token), expiresAt: token?.expires_at || null, createdAt: token?.created_at || null }, 200, cors);
  }
  if (request.method === "POST") {
    const raw = bytesToB64url(crypto.getRandomValues(new Uint8Array(32)));
    const hash = await sha256Hex(raw);
    const expiresAt = Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS;
    await env.DB.prepare("DELETE FROM research_gateway_tokens WHERE user_id=?").bind(user.id).run();
    await env.DB.prepare("INSERT INTO research_gateway_tokens(token_hash,user_id,expires_at) VALUES(?,?,?)")
      .bind(hash, user.id, expiresAt).run();
    return json({ token: raw, expiresAt, warning: "Copy this token now. It is shown only once." }, 201, cors);
  }
  if (request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM research_gateway_tokens WHERE user_id=?").bind(user.id).run();
    return json({ ok: true }, 200, cors);
  }
  return json({ error: "Method not allowed" }, 405, cors);
}

function envelope(operation, items, options = {}) {
  return {
    schemaVersion: "1.0",
    requestId: options.requestId || crypto.randomUUID(),
    ok: options.ok !== false,
    operation,
    items,
    providers: options.providers || [],
    meta: options.meta || { total: items.length, durationMs: 0, cached: false },
    error: options.error || null
  };
}

function failure(operation, code, message, status, cors, requestId) {
  return json(envelope(operation, [], {
    ok: false,
    requestId,
    error: { code, message, retryable: code === "TIMEOUT" || code === "UPSTREAM_BROKEN" }
  }), status, cors);
}

export function safePublicHttpsUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") return null;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  // The reader allowlist is intended for DNS hostnames, never literal IP targets.
  // Rejecting all IP literals also closes IPv6/mapped-IPv6 and alternate IPv4 forms.
  if (!host || host.includes(":") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return null;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return null;
  if (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(host)) return null;
  const match = host.match(/^172\.(\d+)\./);
  if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return null;
  if (host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:") || host === "0.0.0.0") return null;
  return url;
}

export function isAllowedReaderUrl(value, allowedHosts) {
  const url = safePublicHttpsUrl(value);
  if (!url) return false;
  const allowlist = (Array.isArray(allowedHosts) ? allowedHosts : String(allowedHosts || "").split(","))
    .map((host) => String(host).trim().toLowerCase()).filter(Boolean);
  return allowlist.includes(url.hostname.toLowerCase());
}

export function validateSearchRequest(body) {
  return Boolean(body && typeof body === "object" && !Array.isArray(body) &&
    typeof body.query === "string" && body.query.trim().length > 0 && body.query.length <= MAX_QUERY_LENGTH &&
    (body.limit === undefined || Number.isInteger(body.limit) && body.limit >= 1 && body.limit <= MAX_SEARCH_RESULTS) &&
    (body.category === undefined || ["web", "academic", "news", "code", "document"].includes(body.category)) &&
    (body.saveEvidence === undefined || typeof body.saveEvidence === "boolean") &&
    (body.providers === undefined || Array.isArray(body.providers) && body.providers.length > 0 && body.providers.every((p) => p === "exa")));
}

export function validateReadRequest(body) {
  return Boolean(body && typeof body === "object" && !Array.isArray(body) &&
    typeof body.url === "string" && body.url.length <= 2048 &&
    (body.maxCharacters === undefined || Number.isInteger(body.maxCharacters) && body.maxCharacters >= 1 && body.maxCharacters <= MAX_READ_CHARACTERS) &&
    (body.saveEvidence === undefined || typeof body.saveEvidence === "boolean"));
}

async function saveEvidence(env, userId, requestId, item, excerpt) {
  await env.DB.prepare("DELETE FROM research_evidence WHERE expires_at<=?").bind(new Date().toISOString()).run();
  const id = crypto.randomUUID();
  const capturedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO research_evidence(id,user_id,request_id,url,title,excerpt,provider,captured_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)"
  ).bind(id, userId, requestId, item.url, item.title, String(excerpt || "").slice(0, 20000), item.provider, capturedAt, expiresAt).run();
  return id;
}

async function searchExa(env, request, requestId, userId) {
  if (!env.EXA_API_KEY) {
    return { items: [], status: { id: "exa", status: "unavailable", errorCode: "NEED_SETUP" } };
  }
  const started = Date.now();
  const response = await fetch(EXA_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": env.EXA_API_KEY },
    body: JSON.stringify({
      query: request.query,
      type: "auto",
      numResults: Math.min(Math.max(Number(request.limit) || 5, 1), MAX_SEARCH_RESULTS),
      contents: { text: { maxCharacters: 1200 } }
    }),
    signal: AbortSignal.timeout(15000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error("Exa search provider returned HTTP " + response.status);
    error.status = response.status;
    throw error;
  }
  const results = Array.isArray(payload.results) ? payload.results : [];
  const items = [];
  for (const result of results) {
    const safeUrl = safePublicHttpsUrl(result.url);
    if (!safeUrl) continue;
    const item = {
      id: String(result.id || crypto.randomUUID()),
      title: String(result.title || safeUrl.hostname).slice(0, 200),
      url: safeUrl.toString(),
      snippet: String(result.text || result.highlights?.[0] || result.title || "").replace(/\s+/g, " ").slice(0, 500),
      category: ["web", "academic", "news", "code", "document"].includes(request.category) ? request.category : "web",
      sourceType: "exa",
      relevanceScore: Math.min(1, Math.max(0, Number(result.score) || 0)),
      timestamp: result.publishedDate ? Date.parse(result.publishedDate) || Date.now() : Date.now(),
      provider: "exa",
      fetchedAt: new Date().toISOString()
    };
    if (request.saveEvidence === true) {
      item.evidenceId = await saveEvidence(env, userId, requestId, item, result.text || item.snippet);
    }
    items.push(item);
  }
  return { items, status: { id: "exa", status: items.length ? "success" : "empty", resultCount: items.length }, durationMs: Date.now() - started };
}

async function readWithJina(env, request, requestId, userId) {
  const target = isAllowedReaderUrl(request.url, env.JINA_ALLOWED_HOSTS) ? safePublicHttpsUrl(request.url) : null;
  if (!target) {
    const error = new Error("URL must use HTTPS and its hostname must be configured in JINA_ALLOWED_HOSTS.");
    error.code = "PLATFORM_BLOCKED";
    throw error;
  }
  const started = Date.now();
  const readerHeaders = { Accept: "application/json", "X-Return-Format": "markdown", "X-Engine": "direct", "X-Token-Budget": "12000" };
  if (env.JINA_API_KEY) readerHeaders.Authorization = "Bearer " + env.JINA_API_KEY;
  const response = await fetch(JINA_ORIGIN + target.toString(), {
    headers: readerHeaders,
    redirect: "error",
    signal: AbortSignal.timeout(20000)
  });
  if (response.status >= 300 && response.status < 400) {
    const error = new Error("Redirects from the reader provider are not followed.");
    error.code = "PLATFORM_BLOCKED";
    throw error;
  }
  if (!response.ok) {
    const error = new Error("Reader provider returned HTTP " + response.status);
    error.status = response.status;
    throw error;
  }
  const raw = await response.text();
  if (raw.length > 262144) {
    const error = new Error("Reader response exceeded the size limit.");
    error.code = "PLATFORM_BLOCKED";
    throw error;
  }
  let payload;
  try { payload = JSON.parse(raw); } catch { throw new Error("Reader provider returned invalid JSON."); }
  const data = payload?.data;
  if (!data || typeof data.content !== "string" || !data.content.trim()) throw new Error("Reader provider returned no readable content.");
  if (data.url && !isAllowedReaderUrl(data.url, env.JINA_ALLOWED_HOSTS)) {
    const error = new Error("Reader provider redirected outside the approved host list.");
    error.code = "PLATFORM_BLOCKED";
    throw error;
  }
  const text = data.content.slice(0, request.maxCharacters || 8000);
  const item = {
    url: target.toString(),
    title: String(data.title || target.hostname).slice(0, 500),
    text,
    provider: "jina",
    fetchedAt: new Date().toISOString()
  };
  if (request.saveEvidence === true) {
    item.evidenceId = await saveEvidence(env, userId, requestId, item, text);
  }
  return { item, durationMs: Date.now() - started };
}

export async function handleResearchGateway(request, env, cors) {
  const user = await gatewayUser(request, env);
  const url = new URL(request.url);
  if (!user) {
    const operation = url.pathname.endsWith("/read") ? "read" : url.pathname.endsWith("/search") ? "search" : url.pathname.includes("/evidence/") ? "evidence" : "health";
    return failure(operation, "UNAUTHORIZED", "A valid Research Gateway token is required.", 401, cors, crypto.randomUUID());
  }
  const path = url.pathname;
  const requestId = crypto.randomUUID();
  const started = Date.now();
  try {
    if (path === "/research/capabilities" && request.method === "GET") {
      const items = [
        { id: "exa", displayName: "Exa Search", operations: ["search"], status: env.EXA_API_KEY ? "available" : "needs_setup", publicSource: true },
        { id: "jina", displayName: "Jina Reader", operations: ["read"], status: String(env.JINA_ALLOWED_HOSTS || "").trim() ? "available" : "needs_setup", publicSource: true }
      ];
      return json(envelope("capabilities", items, { requestId }), 200, cors);
    }
    if (path === "/research/health" && request.method === "GET") {
      const providers = [
        { id: "exa", status: env.EXA_API_KEY ? "success" : "unavailable", ...(env.EXA_API_KEY ? {} : { errorCode: "NEED_SETUP" }) },
        { id: "jina", status: String(env.JINA_ALLOWED_HOSTS || "").trim() ? "success" : "unavailable", ...(String(env.JINA_ALLOWED_HOSTS || "").trim() ? {} : { errorCode: "NEED_SETUP" }) }
      ];
      return json(envelope("health", [{ status: env.EXA_API_KEY && String(env.JINA_ALLOWED_HOSTS || "").trim() ? "healthy" : "degraded", checkedAt: new Date().toISOString(), providers }], { requestId, providers }), 200, cors);
    }
    if (path === "/research/search" && request.method !== "POST") return failure("search", "BAD_INPUT", "Method not allowed.", 405, cors, requestId);
    if (path === "/research/read" && request.method !== "POST") return failure("read", "BAD_INPUT", "Method not allowed.", 405, cors, requestId);
    if (path === "/research/search" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return failure("search", "BAD_INPUT", "A valid JSON body is required.", 400, cors, requestId); }
      if (!validateSearchRequest(body)) return failure("search", "BAD_INPUT", "Invalid search parameters.", 400, cors, requestId);
      const query = body.query.trim();
      const result = await searchExa(env, { ...body, query }, requestId, user.id);
      const providers = [result.status];
      return json(envelope("search", result.items, { requestId, providers, meta: { total: result.items.length, durationMs: result.durationMs || Date.now() - started, cached: false } }), 200, cors);
    }
    if (path === "/research/read" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return failure("read", "BAD_INPUT", "A valid JSON body is required.", 400, cors, requestId); }
      if (!validateReadRequest(body)) return failure("read", "BAD_INPUT", "Invalid read parameters.", 400, cors, requestId);
      const result = await readWithJina(env, body, requestId, user.id);
      return json(envelope("read", [result.item], { requestId, providers: [{ id: "jina", status: "success", resultCount: 1 }], meta: { total: 1, durationMs: result.durationMs, cached: false } }), 200, cors);
    }
    const evidenceMatch = path.match(/^\/research\/evidence\/([a-zA-Z0-9-]{1,80})$/);
    if (evidenceMatch && request.method === "GET") {
      await ensureResearchTables(env);
      const item = await env.DB.prepare(
        "SELECT id,request_id AS requestId,url,title,excerpt,provider,captured_at AS capturedAt,expires_at AS expiresAt FROM research_evidence WHERE id=? AND user_id=? AND expires_at>?"
      ).bind(evidenceMatch[1], user.id, new Date().toISOString()).first();
      if (!item) return failure("evidence", "NOT_FOUND", "Evidence was not found or has expired.", 404, cors, requestId);
      return json(envelope("evidence", [{ ...item, excerpt: String(item.excerpt).slice(0, 20000) }], { requestId }), 200, cors);
    }
    if (path.startsWith("/research/")) return failure("health", "NOT_FOUND", "Research operation not found.", 404, cors, requestId);
    return null;
  } catch (error) {
    const code = error?.code === "PLATFORM_BLOCKED" ? "PLATFORM_BLOCKED" : error?.name === "TimeoutError" || error?.name === "AbortError" ? "TIMEOUT" : error?.status === 429 ? "RATE_LIMITED" : "UPSTREAM_BROKEN";
    const operation = path.endsWith("/read") ? "read" : path.endsWith("/search") ? "search" : path.includes("/evidence/") ? "evidence" : "health";
    return failure(operation, code, String(error?.message || "Research provider request failed.").slice(0, 500), code === "PLATFORM_BLOCKED" ? 403 : code === "NOT_FOUND" ? 404 : 502, cors, requestId);
  }
}
