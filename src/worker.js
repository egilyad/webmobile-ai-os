const MODEL = "gemini-2.5-flash";
const encoder = new TextEncoder();
const allowedOrigins = new Set([
  "https://egilyad.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
]);

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

function corsHeaders(origin) {
  if (!origin || !allowedOrigins.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decodeBase64url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

async function createSession(secret) {
  const payload = base64url(encoder.encode(JSON.stringify({ sub: "owner", exp: Date.now() + 30 * 24 * 60 * 60 * 1000 })));
  return payload + "." + base64url(await sign(payload, secret));
}

async function verifySession(request, secret) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;
  const expected = await sign(payload, secret);
  const actual = decodeBase64url(signature);
  if (actual.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= expected[i] ^ actual[i];
  if (difference !== 0) return false;
  try {
    const data = JSON.parse(new TextDecoder().decode(decodeBase64url(payload)));
    return data.sub === "owner" && data.exp > Date.now();
  } catch {
    return false;
  }
}

async function equalSecret(candidate, expected) {
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(candidate)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const left = new Uint8Array(a);
  const right = new Uint8Array(b);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

async function encryptionKey(secret) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encryptValue(value, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey(secret);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(value));
  return JSON.stringify({ iv: base64url(iv), data: base64url(new Uint8Array(encrypted)) });
}

async function decryptValue(value, secret) {
  const stored = JSON.parse(value);
  const key = await encryptionKey(secret);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decodeBase64url(stored.iv) }, key, decodeBase64url(stored.data));
  return new TextDecoder().decode(decrypted);
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > 40000) throw new Error("Слишком большой запрос.");
  return text ? JSON.parse(text) : {};
}

async function requireAuth(request, env) {
  return verifySession(request, env.SESSION_SECRET);
}

async function getGeminiKey(env) {
  if (!env.GEMINI_KEY_ENCRYPTION_SECRET) throw new Error("Не настроен GEMINI_KEY_ENCRYPTION_SECRET.");
  const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = ?").bind("gemini_api_key").first();
  if (!row) return "";
  return decryptValue(row.value, env.GEMINI_KEY_ENCRYPTION_SECRET);
}

async function handle(request, env) {
  const origin = request.headers.get("Origin") || "";
  if (request.method === "OPTIONS") {
    if (!allowedOrigins.has(origin)) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (origin && !allowedOrigins.has(origin)) return json({ error: "Origin не разрешён." }, 403);
  const headers = corsHeaders(origin);
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, "") || "/";

  if (path === "/api/health" && request.method === "GET") return json({ ok: true, service: "webmobile-ai-api" }, 200, headers);

  if (path === "/api/auth/login" && request.method === "POST") {
    if (!env.APP_LOGIN_PASSWORD || !env.SESSION_SECRET) {
      return json({ error: "Сервер ещё не настроен: добавь APP_LOGIN_PASSWORD и SESSION_SECRET в Cloudflare Secrets." }, 503, headers);
    }
    const body = await readJson(request);
    if (typeof body.password !== "string" || !(await equalSecret(body.password, env.APP_LOGIN_PASSWORD))) {
      return json({ error: "Неверный пароль доступа." }, 401, headers);
    }
    return json({ token: await createSession(env.SESSION_SECRET), expiresIn: 2592000 }, 200, headers);
  }

  if (!(await requireAuth(request, env))) return json({ error: "Требуется вход в приложение." }, 401, headers);

  if (path === "/api/auth/me" && request.method === "GET") {
    return json({ authenticated: true }, 200, headers);
  }

  if (path === "/api/settings/gemini-key" && request.method === "GET") {
    const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = ?").bind("gemini_api_key").first();
    return json({ configured: Boolean(row) }, 200, headers);
  }

  if (path === "/api/settings/gemini-key" && request.method === "PUT") {
    if (!env.GEMINI_KEY_ENCRYPTION_SECRET) {
      return json({ error: "Сервер ещё не настроен: добавь GEMINI_KEY_ENCRYPTION_SECRET в Cloudflare Secrets." }, 503, headers);
    }
    const body = await readJson(request);
    const key = typeof body.key === "string" ? body.key.trim() : "";
    if (key.length < 20 || key.length > 256) return json({ error: "Проверьте Gemini API Key." }, 400, headers);
    const encrypted = await encryptValue(key, env.GEMINI_KEY_ENCRYPTION_SECRET);
    await env.DB.prepare("INSERT INTO app_settings(key, value, updated_at) VALUES(?, ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP")
      .bind("gemini_api_key", encrypted).run();
    return json({ saved: true }, 200, headers);
  }

  if (path === "/api/settings/gemini-key" && request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM app_settings WHERE key = ?").bind("gemini_api_key").run();
    return json({ deleted: true }, 200, headers);
  }

  if (path === "/api/conversations" && request.method === "GET") {
    const result = await env.DB.prepare("SELECT id, title, created_at, updated_at FROM conversations ORDER BY updated_at DESC, id DESC").all();
    return json({ conversations: result.results }, 200, headers);
  }

  if (path === "/api/conversations" && request.method === "POST") {
    const result = await env.DB.prepare("INSERT INTO conversations(title) VALUES(?)").bind("Новый чат").run();
    return json({ id: result.meta.last_row_id, title: "Новый чат" }, 201, headers);
  }

  const messagesMatch = path.match(/^\/api\/conversations\/(\d+)\/messages$/);
  if (messagesMatch && request.method === "GET") {
    const id = Number(messagesMatch[1]);
    const result = await env.DB.prepare("SELECT id, role, content AS text, created_at FROM messages WHERE conversation_id = ? ORDER BY id").bind(id).all();
    return json({ messages: result.results }, 200, headers);
  }

  if (path === "/api/chat" && request.method === "POST") {
    const body = await readJson(request);
    const conversationId = Number(body.conversationId);
    const prompt = typeof body.message === "string" ? body.message.trim() : "";
    if (!Number.isSafeInteger(conversationId) || conversationId < 1 || !prompt || prompt.length > 12000) {
      return json({ error: "Проверьте сообщение и выбранный чат." }, 400, headers);
    }
    const conversation = await env.DB.prepare("SELECT id FROM conversations WHERE id = ?").bind(conversationId).first();
    if (!conversation) return json({ error: "Чат не найден." }, 404, headers);
    const apiKey = await getGeminiKey(env);
    if (!apiKey) return json({ error: "Сначала сохраните Gemini API Key в настройках." }, 409, headers);

    await env.DB.prepare("INSERT INTO messages(conversation_id, role, content) VALUES(?, 'user', ?)").bind(conversationId, prompt).run();
    const title = prompt.replace(/\s+/g, " ").slice(0, 48) || "Новый чат";
    await env.DB.prepare("UPDATE conversations SET title = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(title, conversationId).run();
    const history = await env.DB.prepare("SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id").bind(conversationId).all();

    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ contents: history.results.map((item) => ({ role: item.role, parts: [{ text: item.content }] })) }),
    });
    const data = await response.json();
    if (!response.ok) return json({ error: data.error?.message || "Ошибка Google Gemini." }, 502, headers);
    const answer = data.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("").trim();
    if (!answer) return json({ error: "Gemini вернул пустой ответ." }, 502, headers);
    await env.DB.prepare("INSERT INTO messages(conversation_id, role, content) VALUES(?, 'model', ?)").bind(conversationId, answer).run();
    await env.DB.prepare("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(conversationId).run();
    return json({ answer }, 200, headers);
  }

  return json({ error: "Маршрут не найден." }, 404, headers);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Внутренняя ошибка сервера." }, 500, corsHeaders(request.headers.get("Origin") || ""));
    }
  },
};
