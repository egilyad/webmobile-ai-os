// Optional Research Gateway v1. Called only after session authentication.
const providers = [
  { id: "exa", displayName: "Exa", operations: ["search"], publicSource: true },
  { id: "jina", displayName: "Jina Reader", operations: ["read"], publicSource: true }
];
function envelope(operation, items, error = null) {
  return { schemaVersion: "1.0", requestId: crypto.randomUUID(), ok: !error,
    operation, items, error };
}
function respond(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers });
}
function failure(operation, code, message, status, headers, retryable = false) {
  return respond(envelope(operation, [], { code, message, retryable }), status, headers);
}
function safeUrl(value) {
  try {
    const u = new URL(value);
    return ["https:", "http:"].includes(u.protocol) && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}
export async function handleResearchGateway(request, env, user, headers) {
  const path = new URL(request.url).pathname;
  if (!path.startsWith("/research/")) return null;
  if (!user?.id) return failure("health", "UNAUTHORIZED", "Authentication required", 401, headers);
  const capabilities = providers.map(p => ({ ...p,
    status: p.id === "exa" && env.EXA_API_KEY ? "available" : "needs_setup" }));
  const statuses = capabilities.map(p => ({ id: p.id, status: p.status === "available" ? "success" : "disabled" }));
  if (request.method === "GET" && path === "/research/capabilities")
    return respond(envelope("capabilities", capabilities), 200, headers);
  if (request.method === "GET" && path === "/research/health")
    return respond(envelope("health", [{ status: env.EXA_API_KEY ? "healthy" : "degraded", checkedAt: new Date().toISOString(), providers: statuses }]), 200, headers);
  const operation = path === "/research/search" ? "search" :
    path === "/research/read" ? "read" :
    /^\/research\/evidence\/[a-zA-Z0-9-]+$/.test(path) ? "evidence" : null;
  if (!operation) return failure("health", "NOT_FOUND", "Unknown research route", 404, headers);
  const expected = operation === "evidence" ? "GET" : "POST";
  if (request.method !== expected) return failure(operation, "BAD_INPUT", "Method not allowed", 405, headers);
  if (operation !== "search") return failure(operation, "NEED_SETUP", "Operation is not enabled", 503, headers);
  if (!env.EXA_API_KEY) return failure(operation, "NEED_SETUP", "Exa is not configured", 503, headers);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 8192) throw new Error("Too large");
    body = JSON.parse(raw);
  } catch { return failure(operation, "BAD_INPUT", "Invalid request", 400, headers); }
  if (!body || typeof body.query !== "string" || !body.query.trim() || body.query.length > 1000 ||
      (body.limit !== undefined && (!Number.isInteger(body.limit) || body.limit < 1 || body.limit > 10)) ||
      (body.providers !== undefined && (!Array.isArray(body.providers) || body.providers.some(p => p !== "exa") || !body.providers.length)) ||
      (body.category !== undefined && !["web","academic","news","code","document"].includes(body.category)) ||
      (body.language !== undefined && (typeof body.language !== "string" || body.language.length > 32)) ||
      (body.saveEvidence !== undefined && typeof body.saveEvidence !== "boolean"))
    return failure(operation, "BAD_INPUT", "Invalid search parameters", 400, headers);
  if (body.saveEvidence) return failure(operation, "NEED_SETUP", "Evidence storage is not enabled", 503, headers);
  const started = Date.now();
  try {
    const response = await fetch("https://api.exa.ai/search", {
      method: "POST", headers: { "Content-Type": "application/json", "x-api-key": env.EXA_API_KEY },
      body: JSON.stringify({ query: body.query.trim(), type: "auto", numResults: body.limit ?? 5, contents: { highlights: true } }),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) return failure(operation, response.status === 429 ? "RATE_LIMITED" : "UPSTREAM_BROKEN",
      "Exa search failed", response.status === 429 ? 429 : 502, headers, response.status === 429 || response.status >= 500);
    const data = await response.json();
    if (!Array.isArray(data.results)) throw new Error("Invalid upstream response");
    const fetchedAt = new Date().toISOString();
    const items = data.results.slice(0, body.limit ?? 5).flatMap((r, i) => {
      const url = safeUrl(r?.url);
      if (!url) return [];
      const snippet = Array.isArray(r.highlights) ? r.highlights.filter(x => typeof x === "string").join(" ") : "";
      return [{ id: crypto.randomUUID(), title: String(r.title || url).slice(0,200), url,
        snippet: snippet.slice(0,500), category: body.category || "web", sourceType: "exa",
        relevanceScore: 1 / (i + 1), timestamp: Date.now(), provider: "exa", fetchedAt }];
    });
    const result = envelope(operation, items);
    result.providers = [{ id: "exa", status: items.length ? "success" : "empty", resultCount: items.length }];
    result.meta = { total: items.length, durationMs: Date.now() - started, cached: false };
    return respond(result, 200, headers);
  } catch (e) {
    return failure(operation, e?.name === "TimeoutError" ? "TIMEOUT" : "UPSTREAM_BROKEN",
      "Exa search unavailable", 502, headers, true);
  }
}
