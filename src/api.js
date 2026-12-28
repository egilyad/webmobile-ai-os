import { API_BASE_URL } from "./config.js";

const TOKEN_KEY = "webmobile_ai_session";

function baseUrl() {
  if (!API_BASE_URL || API_BASE_URL.includes("REPLACE_WITH")) {
    throw new Error("Сначала укажи адрес Cloudflare Worker в src/config.js.");
  }
  return API_BASE_URL.replace(/\/$/, "");
}

function token() {
  return sessionStorage.getItem(TOKEN_KEY) || "";
}

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (token()) headers.Authorization = `Bearer ${token()}`;
  let response;
  try {
    response = await fetch(`${baseUrl()}${path}`, { ...options, headers, cache: "no-store" });
  } catch {
    throw new Error("Не удалось подключиться к облачному серверу. Проверь адрес Worker и интернет-соединение.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Ошибка сервера: HTTP ${response.status}`);
  return data;
}

async function login(password) {
  const data = await request("/api/auth/login", { method: "POST", body: JSON.stringify({ password }) });
  sessionStorage.setItem(TOKEN_KEY, data.token);
  return data;
}

async function checkSession() {
  if (!token()) return false;
  try {
    await request("/api/auth/me");
    return true;
  } catch {
    sessionStorage.removeItem(TOKEN_KEY);
    return false;
  }
}

function logout() { sessionStorage.removeItem(TOKEN_KEY); }
const getConversations = () => request("/api/conversations");
const createConversation = () => request("/api/conversations", { method: "POST", body: "{}" });
const loadMessages = (id) => request(`/api/conversations/${encodeURIComponent(id)}/messages`);
const sendChat = (conversationId, message) => request("/api/chat", { method: "POST", body: JSON.stringify({ conversationId, message }) });
const getGeminiKeyStatus = () => request("/api/settings/gemini-key");
const saveGeminiKey = (key) => request("/api/settings/gemini-key", { method: "PUT", body: JSON.stringify({ key }) });
const removeGeminiKey = () => request("/api/settings/gemini-key", { method: "DELETE" });

export {
  login, checkSession, logout, getConversations, createConversation, loadMessages,
  sendChat, getGeminiKeyStatus, saveGeminiKey, removeGeminiKey,
};
