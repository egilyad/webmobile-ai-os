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
