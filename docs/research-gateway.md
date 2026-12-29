# Research Gateway (experimental)

Branch: feat/research-gateway. No deployment or production activation is implied.

## Contract
The consumer is SuperAgents OS, `src/kernel/contracts/research-gateway.ts` (PR 66).
All /research routes require the existing Google session. The worker routes these
requests only after authentication; existing Gmail, Drive and Gemini routes remain unchanged.

## Current scope
- GET /research/capabilities: Exa search is available when EXA_API_KEY is set; Jina read remains disabled.
- GET /research/health: healthy when Exa is configured, otherwise degraded.
- POST /research/search: bounded Exa search with server-side key; no evidence writes. Without the key, returns NEED_SETUP.
- POST /research/read and GET /research/evidence/:id: return NEED_SETUP (503).
- saveEvidence is not enabled. No real upstream request has been verified yet.
- Unknown routes and methods fail closed.

## Next steps
1. Verify provider API contracts, quotas and secret configuration.
2. Verify bounded Exa search with server-side credentials and cancellation in a controlled test.
3. Verify Jina Reader's public-only and redirect handling before enabling it. Jina documents public URL reading and optional API keys; do not forward cookies or credentials. Enforce bounded output and timeouts. A local hostname check alone cannot guarantee protection against DNS rebinding or upstream redirects.
4. Add user-scoped D1 evidence with expiry and access checks.
5. Test provider errors, authorization, isolation, SSRF and cancellation.
6. Validate the client against the gateway before any deployment.

External content is untrusted. Never expose provider keys to the PWA. No Calendar
integration is planned. Do not deploy or merge without explicit approval.
