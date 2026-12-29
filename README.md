# WebMobile AI OS

A phone-first mobile AI application built with **plain HTML, CSS and JavaScript**.

No React, TypeScript, JSX, Vite, or frontend framework.

## Architecture

- **Frontend:** GitHub Pages, native HTML/CSS/JavaScript.
- **Authentication:** Google Identity Services.
- **API:** Cloudflare Worker.
- **Database:** Cloudflare D1 (SQLite).
- **AI provider:** Gemini 3.8 Flash through the Worker; the API key is never sent to the browser.

## Implemented

- Mobile-first Google sign-in using Google Identity Services.
- Worker validates Google's RS256 signature, issuer, audience, expiry, and verified email.
- User identity is keyed by Google's stable `sub`.
- Random session token; only its SHA-256 hash is stored in D1.
- Session token is held in browser `sessionStorage`.
- Authenticated cloud conversation list and message history endpoints.
- Conversation and message ownership is checked against the authenticated D1 user.
- Chat requests are sent to Gemini from the Worker.
- User and assistant messages are stored in D1 and shared across devices signed in to the same Google account.
- CORS allows the GitHub Pages origin only.

## Cloudflare setup

The Worker requires:
- D1 binding named `DB`, connected to `webmobile-ai-os-db`.
- Worker Secret named `GEMINI_API_KEY` containing the Gemini API key.

Never put the Gemini API key in this repository, in browser storage, or in frontend code. Add it only under Cloudflare Dashboard → Workers & Pages → `webmobile-ai-os-api` → Settings → Variables and Secrets → Add secret.

The Worker returns HTTP 503 for chat requests until that secret exists. Google sign-in and conversation storage endpoints do not require the Gemini secret.

## Google OAuth

The Google OAuth consent screen is in Testing mode. Only accounts listed as test users can sign in. Both phones should use the same Google account to see the same cloud history.

## Security notes

- The Google Client ID is public; it is not the Gemini API key.
- Google ID tokens are verified on the server.
- Session tokens are stored server-side only as SHA-256 hashes and expire after seven days.
- Every conversation read is scoped to the authenticated user.
- The browser never receives the Gemini API key.

## Check JavaScript syntax

```bash
node --check src/auth.js
node --check src/chat.js
node --check src/main.js
node --check src/database.js
```


## Google Workspace: Gmail and Google Drive

The app adds a read-only Google Workspace connection in the Files section. It is limited to Gmail message search and reading (gmail.readonly), and Google Drive file search, metadata, and open-in-Drive (drive.readonly). Calendar is not included. Sending mail, editing files, and deleting data are not enabled.

The existing Google Sign-In remains unchanged. Workspace access uses a separate OAuth authorization-code flow with PKCE. OAuth state is short-lived, single-use, and tied to the signed-in D1 user. Access and refresh tokens are encrypted with AES-GCM before they are stored in D1. Plaintext tokens are never sent to the browser or written to GitHub.

### Google OAuth client configuration

Use the existing Google OAuth web client ID and add this exact authorized redirect URI in its OAuth client settings:

https://webmobile-ai-os-api.webmobile-ai-os.workers.dev/integrations/google/callback

The OAuth consent configuration must include openid, email, https://www.googleapis.com/auth/gmail.readonly, and https://www.googleapis.com/auth/drive.readonly. While the consent screen is in Testing mode, the Google account used in the app must be listed as a test user. Google may require OAuth app verification for broader external use of Gmail and Drive restricted scopes.

### Cloudflare Worker secrets

In Cloudflare Dashboard, open Workers & Pages, select webmobile-ai-os-api, then Settings and Variables and Secrets. Add:
- GOOGLE_CLIENT_SECRET — the OAuth web client secret from Google Cloud.
- GOOGLE_TOKEN_ENCRYPTION_KEY — a randomly generated secret of at least 32 characters. Keep it only in Cloudflare; never commit it or send it in chat.

Keep the existing GEMINI_API_KEY secret unchanged. The integration creates its two D1 tables lazily and stores only encrypted Google tokens. The existing DB binding must remain connected to webmobile-ai-os-db.

### Worker source and deployment

The deployed Worker source is now tracked in worker.js, with the Workspace routes in worker/google-workspace.js. wrangler.toml records the existing D1 binding. Deploy only after both new secrets are configured and the checks pass; do not replace the live Worker with an incomplete build.
