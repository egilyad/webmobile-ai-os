# WebMobile AI OS

A phone-first mobile AI application built with **plain HTML, CSS and JavaScript**.

No React, TypeScript, JSX, Vite, or frontend framework.

## Architecture

- **Frontend:** GitHub Pages, native HTML/CSS/JavaScript.
- **Authentication:** Google Identity Services.
- **API:** Cloudflare Worker.
- **Database:** Cloudflare D1 (SQLite).
- **AI provider:** Google Gemini, called through the Worker so the API key is never exposed to the browser.

## Current milestone: Google sign-in

- Mobile-first Google sign-in screen.
- Google ID token is sent to the Worker over HTTPS.
- Worker validates Google's RS256 signature using Google's public signing keys, plus issuer, audience, expiry, and verified email.
- User identity is keyed by Google's stable `sub`, not by a browser-supplied email.
- Worker creates a random session token; only its SHA-256 hash is stored in D1.
- The browser keeps the session token in `sessionStorage`, not `localStorage`.
- The Worker accepts requests only from the GitHub Pages origin `https://egilyad.github.io`.

The Google OAuth consent screen is currently in Testing mode. Only accounts listed as test users can sign in.

## Next milestone

Implement authenticated conversation and message endpoints in the Worker, store the Gemini API key as a Cloudflare Worker secret, and move all chat history into D1 so the same Google account sees the same conversations on both phones.

## Security notes

- The Google Client ID is a public identifier, not a secret.
- Never put the Gemini API key in this repository or frontend code.
- Google ID tokens are verified on the server; the frontend does not decide which account is trusted.
- Session tokens are short-lived (7 days) and stored server-side only as SHA-256 hashes.
- The current sign-in screen is an authentication milestone; shared chat synchronization and Gemini requests through the Worker are not implemented yet.

## Check JavaScript syntax

```bash
node --check src/auth.js
node --check src/main.js
node --check src/database.js
```
