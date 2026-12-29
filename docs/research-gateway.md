# Research Gateway (experimental)

Branch: feat/research-gateway. No deployment or production activation is implied.

## Contract
The consumer is SuperAgents OS, `src/kernel/contracts/research-gateway.ts` (PR 66).
All /research routes require the existing Google session. The worker routes these
requests only after authentication; existing Gmail, Drive and Gemini routes remain unchanged.

## Current scope
- GET /research/capabilities: Exa search and Jina read, both disabled.
- GET /research/health: degraded while providers are disabled.
- POST /research/search, POST /research/read, GET /research/evidence/:id:
  return NEED_SETUP (503); no upstream requests or evidence writes.
- Unknown routes and methods fail closed.

## Next steps
1. Verify provider API contracts, quotas and secret configuration.
2. Implement bounded search with server-side credentials and cancellation.
3. Implement safe URL validation and reader access; reject private destinations,
   redirects to private destinations, unsupported schemes and oversized responses.
4. Add user-scoped D1 evidence with expiry and access checks.
5. Test provider errors, authorization, isolation, SSRF and cancellation.
6. Validate the client against the gateway before any deployment.

External content is untrusted. Never expose provider keys to the PWA. No Calendar
integration is planned. Do not deploy or merge without explicit approval.
