const GOOGLE_CLIENT_ID = "350195027260-ckvlgsa0l5cqogpfinskqufjaeoa0sv3.apps.googleusercontent.com";
const GOOGLE_CALLBACK_URL = "https://webmobile-ai-os-api.webmobile-ai-os.workers.dev/integrations/google/callback";
const APP_URL = "https://egilyad.github.io/webmobile-ai-os/";
const GOOGLE_SCOPES = [
  "openid", "email",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/drive.readonly"
].join(" ");

function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers });
}
function bytesToB64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function b64urlToBytes(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function sha256(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
async function ensureTables(env) {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS google_oauth_states (state_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,code_verifier TEXT NOT NULL,expires_at INTEGER NOT NULL)").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS google_workspace_accounts (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,google_email TEXT NOT NULL,refresh_token_enc TEXT NOT NULL,access_token_enc TEXT,access_expires_at INTEGER,scopes TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
}
async function encryptionKey(env) {
  if (!env.GOOGLE_TOKEN_ENCRYPTION_KEY || env.GOOGLE_TOKEN_ENCRYPTION_KEY.length < 32) {
    throw new Error("Google token encryption secret is not configured.");
  }
  return crypto.subtle.importKey("raw", await sha256(env.GOOGLE_TOKEN_ENCRYPTION_KEY), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function encryptToken(value, env) {
  const key = await encryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return bytesToB64url(iv) + "." + bytesToB64url(new Uint8Array(cipher));
}
async function decryptToken(value, env) {
  if (!value) return "";
  const parts = value.split(".");
  if (parts.length !== 2) throw new Error("Stored Google token has an invalid format.");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64urlToBytes(parts[0]) },
    await encryptionKey(env),
    b64urlToBytes(parts[1])
  );
  return new TextDecoder().decode(plain);
}
async function awaitWithSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) throw new Error("Google Workspace request timed out.");
  let onAbort;
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(new Error("Google Workspace request timed out."));
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try { return await Promise.race([promise, aborted]); }
  finally { signal.removeEventListener("abort", onAbort); }
}
async function connectedAccount(env, userId, signal) {
  await awaitWithSignal(ensureTables(env), signal);
  return awaitWithSignal(env.DB.prepare("SELECT user_id,google_email,refresh_token_enc,access_token_enc,access_expires_at,scopes,created_at FROM google_workspace_accounts WHERE user_id=?").bind(userId).first(), signal);
}
async function googleAccessToken(env, userId, signal) {
  const account = await connectedAccount(env, userId, signal);
  if (!account) throw new Error("Google Workspace is not connected.");
  const now = Math.floor(Date.now() / 1000);
  if (account.access_token_enc && account.access_expires_at > now + 60) return decryptToken(account.access_token_enc, env);
  if (!env.GOOGLE_CLIENT_SECRET) throw new Error("Google OAuth client secret is not configured.");
  const refreshToken = await decryptToken(account.refresh_token_enc, env);
  const body = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: refreshToken, grant_type: "refresh_token"
  });
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body, signal
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error(data.error_description || data.error || "Google access token refresh failed.");
  await env.DB.prepare("UPDATE google_workspace_accounts SET access_token_enc=?,access_expires_at=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?")
    .bind(await encryptToken(data.access_token, env), now + Number(data.expires_in || 3600), userId).run();
  return data.access_token;
}
async function googleApi(env, userId, url, init = {}) {
  const headers = new Headers(init.headers || {});
  headers.set("Authorization", "Bearer " + await googleAccessToken(env, userId, init.signal));
  return fetch(url, { ...init, headers });
}
function parseHeader(headers, name) {
  const found = (headers || []).find((item) => String(item.name || "").toLowerCase() === name.toLowerCase());
  return found?.value || "";
}
function decodeBody(data) {
  if (!data) return "";
  return new TextDecoder().decode(b64urlToBytes(data));
}
function findPlainText(payload) {
  if (!payload) return "";
  if (String(payload.mimeType || "").toLowerCase() === "text/plain" && payload.body?.data) return decodeBody(payload.body.data);
  for (const part of payload.parts || []) {
    const text = findPlainText(part);
    if (text) return text;
  }
  return "";
}
async function handleGoogleOAuthCallback(request, env) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") || "";
  const code = url.searchParams.get("code") || "";
  const providerError = url.searchParams.get("error");
  const redirect = (result) => Response.redirect(APP_URL + "?google_workspace=" + encodeURIComponent(result), 302);
  if (providerError) {
    console.warn(JSON.stringify({ event: "google_oauth_provider_returned_error", provider_error: String(providerError).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 60) }));
    return redirect("error");
  }
  if (!state || !code) {
    console.error(JSON.stringify({ event: "google_oauth_callback_invalid_parameters", has_state: Boolean(state), has_code: Boolean(code) }));
    return redirect("invalid_callback");
  }

  let stage = "ensure_tables";
  try {
    await ensureTables(env);
    stage = "state_lookup";
    const stateHash = Array.from(await sha256(state), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const saved = await env.DB.prepare("SELECT state_hash,user_id,code_verifier,expires_at FROM google_oauth_states WHERE state_hash=?").bind(stateHash).first();
    await env.DB.prepare("DELETE FROM google_oauth_states WHERE state_hash=?").bind(stateHash).run();
    if (!saved || saved.state_hash !== stateHash || saved.expires_at < Math.floor(Date.now() / 1000)) {
      console.warn(JSON.stringify({ event: "google_oauth_state_rejected", reason: !saved ? "not_found" : saved.state_hash !== stateHash ? "hash_mismatch" : "expired" }));
      return redirect("expired_state");
    }
    if (!env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_TOKEN_ENCRYPTION_KEY) {
      console.error(JSON.stringify({ event: "google_oauth_configuration_missing", has_client_secret: Boolean(env.GOOGLE_CLIENT_SECRET), has_encryption_key: Boolean(env.GOOGLE_TOKEN_ENCRYPTION_KEY) }));
      return redirect("configuration_missing");
    }

    stage = "token_exchange";
    const body = new URLSearchParams({
      code, client_id: GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: GOOGLE_CALLBACK_URL, grant_type: "authorization_code", code_verifier: saved.code_verifier
    });
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(15000)
    });
    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error(JSON.stringify({
        event: "google_oauth_token_exchange_failed",
        http_status: tokenResponse.status,
        google_error: String(tokenData.error || "unknown").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 60)
      }));
      return redirect("token_exchange_failed");
    }

    stage = "refresh_token";
    let refreshToken = tokenData.refresh_token || "";
    const existing = await env.DB.prepare("SELECT refresh_token_enc FROM google_workspace_accounts WHERE user_id=?").bind(saved.user_id).first();
    if (!refreshToken && existing?.refresh_token_enc) refreshToken = await decryptToken(existing.refresh_token_enc, env);
    if (!refreshToken) {
      console.error(JSON.stringify({ event: "google_oauth_refresh_token_missing" }));
      return redirect("refresh_token_missing");
    }

    stage = "profile_lookup";
    const userResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: "Bearer " + tokenData.access_token },
      signal: AbortSignal.timeout(10000)
    });
    const profile = await userResponse.json().catch(() => ({}));
    if (!userResponse.ok || !profile.email) {
      console.error(JSON.stringify({ event: "google_oauth_profile_lookup_failed", http_status: userResponse.status }));
      return redirect("profile_lookup_failed");
    }

    stage = "encrypt_and_persist";
    await env.DB.prepare("INSERT INTO google_workspace_accounts (user_id,google_email,refresh_token_enc,access_token_enc,access_expires_at,scopes) VALUES (?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET google_email=excluded.google_email,refresh_token_enc=excluded.refresh_token_enc,access_token_enc=excluded.access_token_enc,access_expires_at=excluded.access_expires_at,scopes=excluded.scopes,updated_at=CURRENT_TIMESTAMP")
      .bind(
        saved.user_id, String(profile.email).slice(0, 320),
        await encryptToken(refreshToken, env), await encryptToken(tokenData.access_token, env),
        Math.floor(Date.now() / 1000) + Number(tokenData.expires_in || 3600),
        String(tokenData.scope || GOOGLE_SCOPES)
      ).run();
    console.log(JSON.stringify({ event: "google_oauth_connected", stage: "complete" }));
    return redirect("connected");
  } catch (error) {
    console.error(JSON.stringify({
      event: "google_oauth_callback_failed",
      stage,
      error_name: error instanceof Error ? error.name : "UnknownError"
    }));
    return redirect("connection_failed");
  }
}
export async function handleGoogleWorkspace(request, env, user, cors) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith("/integrations/google/") && !path.startsWith("/integrations/gmail/") && !path.startsWith("/integrations/drive/")) return null;
  try {
    if (path === "/integrations/google/connect" && request.method === "GET") {
      if (!env.GOOGLE_CLIENT_SECRET) return json({ error: "Google OAuth client secret is not configured." }, 503, cors);
      await ensureTables(env);
      const state = bytesToB64url(crypto.getRandomValues(new Uint8Array(32)));
      const verifier = bytesToB64url(crypto.getRandomValues(new Uint8Array(32)));
      const challenge = bytesToB64url(await sha256(verifier));
      const stateHash = Array.from(await sha256(state), (byte) => byte.toString(16).padStart(2, "0")).join("");
      await env.DB.prepare("DELETE FROM google_oauth_states WHERE expires_at<?").bind(Math.floor(Date.now() / 1000)).run();
      await env.DB.prepare("INSERT INTO google_oauth_states(state_hash,user_id,code_verifier,expires_at) VALUES(?,?,?,?)")
        .bind(stateHash, user.id, verifier, Math.floor(Date.now() / 1000) + 600).run();
      const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authUrl.search = new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID, redirect_uri: GOOGLE_CALLBACK_URL,
        response_type: "code", scope: GOOGLE_SCOPES, access_type: "offline",
        prompt: "consent", include_granted_scopes: "true", state,
        code_challenge: challenge, code_challenge_method: "S256"
      }).toString();
      return json({ authUrl: authUrl.toString() }, 200, cors);
    }
    if (path === "/integrations/google/status" && request.method === "GET") {
      const account = await connectedAccount(env, user.id);
      return json({
        connected: Boolean(account), email: account?.google_email || null,
        scopes: account?.scopes ? account.scopes.split(" ") : [],
        connectedAt: account?.created_at || null
      }, 200, cors);
    }
    if (path === "/integrations/google/disconnect" && request.method === "POST") {
      await ensureTables(env);
      await env.DB.prepare("DELETE FROM google_workspace_accounts WHERE user_id=?").bind(user.id).run();
      await env.DB.prepare("DELETE FROM google_oauth_states WHERE user_id=?").bind(user.id).run();
      return json({ ok: true }, 200, cors);
    }
    if (path === "/integrations/gmail/messages" && request.method === "GET") {
      const query = (url.searchParams.get("q") || "").slice(0, 500);
      const maxResults = Math.min(25, Math.max(1, Number(url.searchParams.get("maxResults") || 10)));
      const apiUrl = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
      apiUrl.searchParams.set("maxResults", String(maxResults));
      if (query) apiUrl.searchParams.set("q", query);
      const response = await googleApi(env, user.id, apiUrl.toString());
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return json({ error: "Gmail request failed.", detail: data.error?.message || "Google API error." }, response.status, cors);
      return json({ messages: data.messages || [], resultSizeEstimate: data.resultSizeEstimate || 0, nextPageToken: data.nextPageToken || null }, 200, cors);
    }
    const messageMatch = path.match(/^\/integrations\/gmail\/messages\/([A-Za-z0-9_-]+)$/);
    if (messageMatch && request.method === "GET") {
      const apiUrl = "https://gmail.googleapis.com/gmail/v1/users/me/messages/" + encodeURIComponent(messageMatch[1]) + "?format=full";
      const response = await googleApi(env, user.id, apiUrl);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return json({ error: "Gmail message request failed.", detail: data.error?.message || "Google API error." }, response.status, cors);
      const headers = data.payload?.headers || [];
      return json({
        id: data.id, threadId: data.threadId, snippet: data.snippet || "",
        subject: parseHeader(headers, "Subject"), from: parseHeader(headers, "From"),
        to: parseHeader(headers, "To"), date: parseHeader(headers, "Date"),
        text: findPlainText(data.payload).slice(0, 100000)
      }, 200, cors);
    }
    if (path === "/integrations/drive/files" && request.method === "GET") {
      const search = (url.searchParams.get("q") || "").slice(0, 300);
      const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get("pageSize") || 20)));
      const apiUrl = new URL("https://www.googleapis.com/drive/v3/files");
      apiUrl.searchParams.set("pageSize", String(pageSize));
      apiUrl.searchParams.set("orderBy", "modifiedTime desc");
      apiUrl.searchParams.set("fields", "files(id,name,mimeType,modifiedTime,webViewLink,size),nextPageToken");
      apiUrl.searchParams.set("q", search ? "trashed=false and name contains '" + search.replace(/['\\]/g, "\\$&") + "'" : "trashed=false");
      const response = await googleApi(env, user.id, apiUrl.toString());
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return json({ error: "Google Drive request failed.", detail: data.error?.message || "Google API error." }, response.status, cors);
      return json({ files: data.files || [], nextPageToken: data.nextPageToken || null }, 200, cors);
    }
    const fileMatch = path.match(/^\/integrations\/drive\/files\/([A-Za-z0-9_-]+)$/);
    if (fileMatch && request.method === "GET") {
      const apiUrl = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileMatch[1]) + "?fields=id,name,mimeType,modifiedTime,webViewLink,size";
      const response = await googleApi(env, user.id, apiUrl);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return json({ error: "Google Drive file request failed.", detail: data.error?.message || "Google API error." }, response.status, cors);
      return json({ file: data }, 200, cors);
    }
    return json({ error: "Not found" }, 404, cors);
  } catch (error) {
    return json({ error: "Google Workspace integration error.", detail: error instanceof Error ? error.message : "Unknown error." }, 500, cors);
  }
}
export { handleGoogleOAuthCallback };


// Keep the Gmail result cap in one testable behavior helper.
export function limitGmailMessages(messages) {
  return (Array.isArray(messages) ? messages : []).slice(0, 10);
}

// Only explicit read requests may access private Workspace data.
export function workspaceIntent(message) {
  const text = String(message || "").trim();
  const nonReadMail = /\b(?:configure|configuration|setup|settings|notification|notifications|ideas|write|draft)\b|(?:настро\w*|уведомлен\w*|сочинен\w*)/iu.test(text);
  const mail = !nonReadMail && (
    /(?:проверь(?:те)?|покажи(?:те)?|прочитай(?:те)?|найди(?:те)?|ищи|поиск)\s+(?:(?:мне|мою|моё|мой|мои|последни[еих]|новы[еих]|входящи[еих])\s+){0,3}(?:почт(?:у|ы|е|ой|а)|пис(?:ьмо|ьма|ьме|ьмом|ем|ема))(?![а-яёa-z])/iu.test(text)
    || /(?:последни[еих]|новы[еих]|входящи[еих])\s+(?:\d+\s+)?(?:почт(?:у|ы|е|ой|а)|пис(?:ьмо|ьма|ьме|ьмом|ем|ема))(?![а-яёa-z])/iu.test(text)
    || /\b(?:check|show|read|find|search|list)\s+(?:(?:me|my|latest|recent|new|inbox)\s+){0,3}(?:\d+\s+)?(?:gmail|inbox|emails?|mail)\b|\b(?:latest|recent|new)\s+(?:\d+\s+)?(?:emails?|messages?|mail)\b/i.test(text)
  );
  const drive = /(?:покажи|покажите|найди|найдите|ищи|поиск|список)\s+(?:(?:мои|файлы|документы|на|в|с|моем|моём)\s+){0,5}(?:google\s*drive|гугл\s*диск|диске|диска|диск)(?![а-яёa-z])/iu.test(text)
    || /(?:show|find|search|list)\s+(?:(?:my|files|documents|on|in)\s+){0,5}(?:google\s*drive|drive)(?![a-z])/i.test(text);
  return { mail, drive };
}

// Explicit Gmail search operators are supported; otherwise only an explicit
// latest/inbox request can list messages. Never silently substitute inbox for a search.
export function workspaceMailQuery(message) {
  const text = String(message || "");
  const operator = text.match(/(?:^|\s)((?:from|to|subject|after|before|label):(?:"[^"]+"|[^\s]+))/i);
  if (operator) return operator[1].slice(0, 200);
  if (/(?:последни[еих]|новы[еих]|входящи[еих]|проверь(?:те)?\s+(?:мою\s+)?почту|latest|recent|inbox|check\s+(?:my\s+)?(?:gmail|mail))/iu.test(text)) return "in:inbox";
  return null;
}

export async function workspaceChatContext(env, userId, message, timeoutMs = 25000) {
  const intent = workspaceIntent(message);
  if (!intent.mail && !intent.drive) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const read = async (url) => {
    const res = await googleApi(env, userId, url, { signal: controller.signal });
    if (!res.ok) throw new Error("Google API HTTP " + res.status);
    return res.json();
  };
  const context = {};
  try {
    const account = await connectedAccount(env, userId, controller.signal);
    if (!account) return { status: "not_connected" };
    if (intent.mail) {
      const query = workspaceMailQuery(message);
      if (!query) context.gmail = { status: "search_query_required", note: "Уточните запрос Gmail, например from:адрес." };
      else {
        const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
        url.searchParams.set("maxResults", "10");
        url.searchParams.set("q", query);
        const list = await read(url);
        const items = limitGmailMessages(list.messages);
        const messages = [];
        // Two concurrent requests at a time; no unbounded fan-out.
        for (let i = 0; i < items.length; i += 2) {
          const batch = await Promise.all(items.slice(i, i + 2).map(async item => {
            try {
              const data = await read("https://gmail.googleapis.com/gmail/v1/users/me/messages/" + encodeURIComponent(item.id) + "?format=full");
              const h = data.payload?.headers || [];
              return { id: data.id, subject: parseHeader(h, "Subject").slice(0, 200), from: parseHeader(h, "From").slice(0, 200), date: parseHeader(h, "Date").slice(0, 100), text: findPlainText(data.payload).slice(0, 1800) };
            } catch { return { error: "message_unavailable" }; }
          }));
          messages.push(...batch);
        }
        context.gmail = { query, messages };
      }
    }
    if (intent.drive) {
      const url = new URL("https://www.googleapis.com/drive/v3/files");
      url.searchParams.set("q", "trashed=false");
      url.searchParams.set("pageSize", "10");
      url.searchParams.set("orderBy", "modifiedTime desc");
      url.searchParams.set("fields", "files(id,name,mimeType,modifiedTime,webViewLink)");
      const list = await read(url);
      context.drive = { files: list.files || [], note: "Последние 10 файлов: только метаданные, не содержимое. Поиск по имени в чате не реализован." };
    }
    return context;
  } catch {
    return { ...context, status: controller.signal.aborted ? "timeout" : "unavailable" };
  } finally { clearTimeout(timer); }
}
