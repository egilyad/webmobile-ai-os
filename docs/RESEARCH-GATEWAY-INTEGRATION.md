# Research Gateway — integration status

## Scope

This document tracks the optional Research Gateway connecting WebMobile AI OS to the Research Engine in SuperAgents OS. It is separate from Google Workspace: the gateway token grants no Gmail, Google Drive, or chat-session access.

## Current implementation branch

Branch: `feat/research-gateway-secure-integration`

This branch is based on the current `main` and ports the dedicated-token integration without merging the older, diverged draft PR branch.

Implemented in this branch:

- A dedicated 256-bit random Research Gateway token, shown once at creation.
- Only the SHA-256 token hash is stored in D1; token expiry is 90 days.
- Token creation, status, and revocation require a valid WebMobile session.
- Research API requests authenticate only with the dedicated Research Gateway token.
- Evidence rows are scoped to the authenticated user and expire after seven days; expired rows are pruned opportunistically when new evidence is saved.
- Exa Search and Jina Reader use the v1.0 Research Gateway response envelope.
- Jina Reader is disabled until an operator configures the exact-host allowlist in the Worker variable `JINA_ALLOWED_HOSTS`. Separate hostnames with commas; subdomains are not implicitly trusted.
- The requested Jina URL and the final URL reported by the reader must both match the allowlist. Redirect following is disabled at the Worker fetch boundary.
- Search/read inputs have bounded lengths and supported-value validation.
- The WebMobile Tools panel exposes token creation, one-time copy, status, and revocation.
- Focused tests cover exact host allowlisting, IPv4/IPv6 and local-target rejection, bounded request validation, dedicated-token hashing, separation from WebMobile session tokens, token expiry, and evidence ownership isolation.

## Worker configuration

Required for search:

- `EXA_API_KEY` — configure as a Cloudflare Worker secret.

Optional for Jina reading:

- `JINA_ALLOWED_HOSTS` — exact approved public hostnames, comma-separated (for example, `docs.example.org,arxiv.org`). Do not use wildcards. Leave unset to keep Jina Reader disabled.
- `JINA_API_KEY` is not required for the current public-reader flow.

Do not place provider secrets or user tokens in the repository, frontend bundle, or `wrangler.toml`.

## Pairing

1. Sign in to WebMobile AI OS.
2. Open Tools → Research Gateway and create a token.
3. Copy the token immediately; it cannot be retrieved again.
4. In SuperAgents OS, open Settings → Research Gateway, unlock the vault, and save the token there.
5. Run the connection check, then run a small search and read request.
6. Revoke the token in WebMobile to invalidate the connection.

## Verification still required

This branch is code-only. It has not been deployed to Cloudflare and no production secrets or allowlist have been configured.

Before merge/deployment:

- Run `npm run check` and `npm test`. The workflow is included in this branch, but no GitHub Actions run has been reported for this PR yet.
- Verify unauthenticated requests return 401.
- Verify a WebMobile session token cannot call Research API routes.
- Verify a Research Gateway token cannot call chat, Gmail, or Drive routes.
- Verify user A cannot read user B's evidence.
- Verify expired/revoked tokens are rejected.
- Verify Jina is unavailable without `JINA_ALLOWED_HOSTS`, rejects non-allowlisted hosts, and rejects a final URL outside the allowlist.
- Verify Exa and Jina with real provider credentials only after explicit deployment approval.
- Connect SuperAgents ResearchAgent and perform an end-to-end smoke test.

No Cloudflare deployment is authorized by this change.
