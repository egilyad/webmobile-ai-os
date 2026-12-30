# Research Gateway — integration status

## Scope

Research Gateway connects the WebMobile AI OS Tools panel to the Research Engine in SuperAgents OS. Its dedicated token grants no Gmail, Google Drive, chat-session, or general WebMobile API access.

## Implementation

Merged into `main` through PR #9:

- PR: https://github.com/egilyad/webmobile-ai-os/pull/9
- Merge commit: `ae6ebf0857c0adcfa5e463b791bef592d963dc21`

Implemented:

- Dedicated 256-bit random Research Gateway token, shown once at creation.
- Only the SHA-256 token hash is stored in D1; token expiry is 90 days.
- Token creation, status, and revocation require a valid WebMobile session.
- Research API requests authenticate only with the dedicated Research Gateway token.
- Evidence rows are scoped to the authenticated user and expire after seven days; expired rows are pruned opportunistically when new evidence is saved.
- Exa Search and Jina Reader use the v1.0 Research Gateway response envelope.
- Jina Reader requires an exact-host allowlist. Subdomains are not implicitly trusted.
- Both the requested Jina URL and the final URL reported by the reader must match the allowlist; redirects are disabled at the Worker fetch boundary.
- Search/read inputs have bounded lengths and supported-value validation.
- WebMobile Tools → Research Gateway exposes token creation, one-time copy, status, and revocation.
- Focused tests cover exact-host allowlisting, IPv4/IPv6 and local-target rejection, bounded request validation, dedicated-token hashing, separation from WebMobile session tokens, token expiry, and evidence ownership isolation.

## Cloudflare deployment

Deployed to the Worker `webmobile-ai-os-api` on 2026-12-30.

- Active Worker version: `26`
- Version ID: `dd81b3b5-edec-49dc-9665-3f824153e6ce`
- Deployment ID: `32c1de52-4a37-4586-824d-36d0d821954a`
- Traffic allocation: 100% to version 26.
- D1 binding and existing secret bindings were preserved.
- `JINA_ALLOWED_HOSTS` is configured as a plain-text Worker variable with these exact hosts: `github.com,docs.github.com,developers.cloudflare.com,developer.mozilla.org,arxiv.org,wikipedia.org`.
- Existing secrets were not read or changed. `JINA_API_KEY` remains optional and was not added.

The Cloudflare API confirmed the active deployment and version bindings. A direct external HTTP smoke-test could not be completed through the available execution channel, so runtime provider behavior is not yet marked as verified.

## Pairing with SuperAgents OS

1. Sign in to WebMobile AI OS.
2. Open Tools → Research Gateway and create a token.
3. Copy the token immediately; it cannot be retrieved again.
4. In SuperAgents OS, open Settings → Research Gateway, unlock the vault, and save the token there.
5. Run the connection check, then run a small search and read request.
6. Revoke the token in WebMobile to invalidate the connection.

## Remaining end-to-end verification

- Verify unauthenticated requests return 401.
- Verify a WebMobile session token cannot call Research API routes.
- Verify a Research Gateway token cannot call chat, Gmail, or Drive routes.
- Verify user A cannot read user B's evidence.
- Verify expired and revoked tokens are rejected.
- Verify Exa search with the configured provider key.
- Verify Jina reading succeeds for an allowlisted hostname and rejects non-allowlisted or redirected hosts.
- Save/retrieve evidence and confirm user scoping and expiry.
- Connect SuperAgents ResearchAgent and perform an end-to-end smoke test.

After Research Gateway is paired and tested, proceed to the separate Agent Device integration.
