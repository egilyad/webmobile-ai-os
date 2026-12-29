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
export async function handleResearchGateway(request, env, user, headers) {
  const path = new URL(request.url).pathname;
  if (!path.startsWith("/research/")) return null;
  if (!user?.id) return respond(envelope("health", [], {
    code: "UNAUTHORIZED", message: "Authentication required"
  }), 401, headers);
  const capabilities = providers.map(p => ({ ...p, status: "disabled" }));
  const statuses = providers.map(p => ({ id: p.id, status: "disabled" }));
  if (request.method === "GET" && path === "/research/capabilities")
    return respond(envelope("capabilities", capabilities), 200, headers);
  if (request.method === "GET" && path === "/research/health")
    return respond(envelope("health", [{ status: "degraded", checkedAt: new Date().toISOString(), providers: statuses }]), 200, headers);
  const operation = path === "/research/search" ? "search" :
    path === "/research/read" ? "read" :
    /^\/research\/evidence\/[a-zA-Z0-9-]+$/.test(path) ? "evidence" : null;
  if (!operation) return respond(envelope("health", [], {
    code: "NOT_FOUND", message: "Unknown research route"
  }), 404, headers);
  const expected = operation === "evidence" ? "GET" : "POST";
  if (request.method !== expected) return respond(envelope(operation, [], {
    code: "BAD_INPUT", message: "Method not allowed"
  }), 405, headers);
  return respond(envelope(operation, [], {
    code: "NEED_SETUP", message: "Research providers are not enabled", retryable: false
  }), 503, headers);
}
