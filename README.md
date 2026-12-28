# WebMobile AI

A phone-first personal AI chat built with plain HTML, CSS and JavaScript.

## Architecture

- Frontend: GitHub Pages — static HTML, CSS and JavaScript.
- API: Cloudflare Workers — server-side JavaScript.
- Database: Cloudflare D1 — managed SQLite shared by both phones.
- Gemini key: encrypted with AES-GCM before storage in D1. The encryption secret is kept in Cloudflare Worker Secrets.
- Authentication: one private app password, exchanged for a time-limited signed session token. Each phone signs in separately.
- Gemini requests: sent by the Worker. The browser never receives the Gemini API key.

## Cloudflare setup

### 1. Create a D1 database

From a terminal with Wrangler authenticated to your Cloudflare account:

```bash
npx wrangler login
npx wrangler d1 create webmobile-ai
```

Copy the returned database ID into `wrangler.toml`, replacing `REPLACE_WITH_CLOUDFLARE_D1_DATABASE_ID`.

### 2. Apply the schema

```bash
npx wrangler d1 migrations apply webmobile-ai --remote
```

### 3. Add Worker secrets

Do not put secret values in this repository.

- `APP_LOGIN_PASSWORD` — a strong private password used to sign in on both phones.
- `SESSION_SECRET` — a random secret for signing sessions.
- `GEMINI_KEY_ENCRYPTION_SECRET` — a separate random secret for encrypting the Gemini API key in D1.

Set them with:

```bash
npx wrangler secret put APP_LOGIN_PASSWORD
npx wrangler secret put SESSION_SECRET
npx wrangler secret put GEMINI_KEY_ENCRYPTION_SECRET
```

Use unique, long random values for the two cryptographic secrets. Keep a secure backup of `GEMINI_KEY_ENCRYPTION_SECRET`: without it, the saved Gemini key cannot be decrypted.

### 4. Deploy the API

```bash
npx wrangler deploy
```

Copy the deployed Worker URL and set `API_BASE_URL` in `src/config.js`.

### 5. Publish the frontend

Publish the repository's static site on GitHub Pages. The Worker CORS allowlist currently includes `https://egilyad.github.io`.

## How to use

1. Open the app on the first phone and sign in with the app password.
2. Open Settings and save the Gemini API key once.
3. Open the app on the second phone and sign in with the same app password.
4. Both phones use the same D1 conversations and server-side Gemini key.

## Security and data

- D1 stores the shared conversations and messages.
- The Gemini key is encrypted with AES-GCM before being written to D1.
- Login, session, and encryption secrets are held only as Cloudflare Worker Secrets.
- The Gemini key is decrypted only inside the Worker for an API request.
- The browser stores only a temporary session token in `sessionStorage`; it does not store the Gemini key or the conversation database.
- Anyone with the shared app password can access the shared history and use the configured Gemini key.
- The Worker currently has one shared owner account. This is intended for the two personal devices, not public multi-user signup.

## Project constraints

The frontend and Worker are plain JavaScript. No React, TypeScript, JSX, Vite, or frontend build step.
