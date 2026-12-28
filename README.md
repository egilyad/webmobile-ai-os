# WebMobile AI

A phone-first personal AI chat built with plain HTML, CSS and JavaScript.

## Architecture

- **Frontend:** GitHub Pages — static HTML, CSS and JavaScript.
- **API:** Cloudflare Workers — server-side JavaScript API.
- **Database:** Cloudflare D1 — managed SQLite database shared by both phones.
- **Gemini key:** stored encrypted in D1 using AES-GCM; the encryption secret stays in Cloudflare Worker Secrets.
- **Authentication:** one private app password, exchanged for a time-limited signed session token. Each phone signs in separately.
- **Gemini requests:** sent from the Worker, never directly from the browser. The Gemini key is never returned to the frontend.

## Cloudflare setup

The Worker uses three Cloudflare secrets. Do not put their values in this repository:

- `APP_LOGIN_PASSWORD` — private password used to sign in on both phones.
- `SESSION_SECRET` — random secret used to sign session tokens.
- `GEMINI_KEY_ENCRYPTION_SECRET` — random secret used to encrypt the Gemini API key before it is stored in D1.

### 1. Create the D1 database

From a terminal with Wrangler authenticated to your Cloudflare account:

```bash
npx wrangler login
npx wrangler d1 create webmobile-ai
```

Copy the returned database ID into `wrangler.toml`, replacing `REPLACE_WITH_CLOUDFLARE_D1_DATABASE_ID`.

### 2. Create the database tables

```bash
npx wrangler d1 migrations apply webmobile-ai --remote
```

### 3. Add secrets

Use long, unique values. Do not reuse the Gemini API key as either encryption or session secret.

```bash
npx wrangler secret put APP_LOGIN_PASSWORD
npx wrangler secret put SESSION_SECRET
npx wrangler secret put GEMINI_KEY_ENCRYPTION_SECRET
```

For the two random secrets, generate long random values locally (for example, 32 random bytes encoded as hex) and paste them only into the Wrangler secret prompts. Never commit them.

### 4. Deploy the API

```bash
npx wrangler deploy
```

Copy the Worker URL and put it in `src/config.js` as `API_BASE_URL`.

### 5. Connect the frontend

The frontend is hosted separately on GitHub Pages. It sends authenticated requests to the Worker. Only the GitHub Pages origin and local development origins listed in `src/worker.js` are accepted by CORS.

## Data and privacy

- D1 stores conversations and messages for the shared app account.
- The Gemini key is encrypted with AES-GCM before being written to D1.
- The encryption secret and login/session secrets exist only as Cloudflare Worker Secrets.
- The Gemini key is only decrypted inside the Worker for an API request.
- The browser stores only a temporary session token in `sessionStorage`; it does not store the Gemini key or conversation database.
- Anyone with the shared app password can access the same chat history and use the configured Gemini key. Keep that password private.
- Losing the encryption secret means the stored Gemini key cannot be decrypted. Back it up securely outside GitHub.

## Project constraints

The frontend and Worker are plain JavaScript. No React, TypeScript, JSX, Vite, or frontend build step.
