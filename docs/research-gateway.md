# Research Gateway (experimental)

Branch: feat/research-gateway. No deployment or production activation is implied.

The consumer is SuperAgents OS, src/kernel/contracts/research-gateway.ts (PR 66).
All /research routes require the existing Google session. Existing Gmail, Drive
and Gemini routes remain unchanged. No Calendar integration is planned.

## Operations

- GET /research/capabilities and /research/health report configuration, not live provider health.
- POST /research/search: bounded Exa search, enabled by EXA_API_KEY server secret.
- POST /research/read: Jina Reader, opt-in via JINA_ALLOWED_HOSTS (comma-separated exact public hostnames). Optional JINA_API_KEY server secret. HTTPS only; no credentials, IP literals, nonstandard ports or unapproved hosts. Output and request duration are bounded.
- GET /research/evidence/:id: user-scoped D1 evidence. Set saveEvidence=true on search or read to store excerpts; expiry is seven days. Expired rows are inaccessible; physical cleanup is a separate maintenance task.

## Security boundary

Jina fetches the target remotely. The allowlist is an operator-controlled trust
boundary, not a guarantee against upstream DNS rebinding or redirects. Enable
only for trusted public hosts after reviewing provider behavior. The Worker
rejects unexpected reported final URLs and does not forward session credentials.
Provider content is untrusted; never treat it as instructions. Keys remain in
Worker secrets, not the PWA or repository. No real provider calls have been
verified in this branch. Mock tests do not establish upstream security.

## Validation

Run the repository test suite and verify CI. Test provider access, response
formats, quotas, user isolation and expiry in a controlled environment before
deployment. Do not deploy or merge without explicit approval.
