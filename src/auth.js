import { initializeChat } from "./chat.js";

const API_BASE = "https://webmobile-ai-os-api.webmobile-ai-os.workers.dev";
const GOOGLE_CLIENT_ID = "350195027260-ckvlgsa0l5cqogpfinskqufjaeoa0sv3.apps.googleusercontent.com";
const SESSION_KEY = "webmobile_ai_session";

const loginHost = document.querySelector("#google-login");
const statusNode = document.querySelector("#auth-status");
const signedInPanel = document.querySelector("#signed-in");
const emailNode = document.querySelector("#user-email");
const authPage = document.querySelector("#auth-page");
const appShell = document.querySelector("#app-shell");
let chatInitialized = false;

function setStatus(message, isError = false) {
  statusNode.textContent = message;
  statusNode.classList.toggle("is-error", isError);
}

function showSignedIn(user) {
  authPage.hidden = true;
  appShell.hidden = false;
  if (!chatInitialized) {
    chatInitialized = true;
    initializeChat(user);
  }
}

function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
  appShell.hidden = true;
  authPage.hidden = false;
  signedInPanel.hidden = true;
  loginHost.hidden = false;
  emailNode.textContent = "";
  setStatus("Войдите через Google, чтобы продолжить.");
}

async function exchangeGoogleCredential(credential) {
  setStatus("Проверяем ваш аккаунт…");
  const response = await fetch(`${API_BASE}/auth/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ credential }),
  });
  const data = await response.json();
  if (!response.ok || !data.ok || !data.sessionToken) {
    throw new Error(data.detail || data.error || "Не удалось выполнить вход.");
  }
  sessionStorage.setItem(SESSION_KEY, data.sessionToken);
  showSignedIn(data.user);
}

async function restoreSession() {
  const token = sessionStorage.getItem(SESSION_KEY);
  if (!token) {
    setStatus("Войдите через Google, чтобы продолжить.");
    return;
  }
  try {
    const response = await fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error("Сессия завершилась.");
    showSignedIn(data.user);
  } catch {
    clearSession();
    setStatus("Сессия завершилась. Войдите снова.");
  }
}

function initializeGoogleSignIn() {
  if (!window.google?.accounts?.id) {
    setStatus("Не удалось загрузить Google Sign-In. Проверьте подключение и обновите страницу.", true);
    return;
  }
  window.google.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    callback: async ({ credential }) => {
      try {
        await exchangeGoogleCredential(credential);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : "Ошибка входа.", true);
      }
    },
    auto_select: false,
    cancel_on_tap_outside: true,
  });
  window.google.accounts.id.renderButton(loginHost, {
    type: "standard",
    theme: "outline",
    size: "large",
    text: "signin_with",
    shape: "pill",
    width: Math.min(320, Math.max(240, window.innerWidth - 96)),
    locale: "ru",
  });
  restoreSession();
}

const googleScript = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
if (window.google?.accounts?.id) {
  initializeGoogleSignIn();
} else {
  googleScript.addEventListener("load", initializeGoogleSignIn, { once: true });
  googleScript.addEventListener("error", () => {
    setStatus("Google Sign-In недоступен. Проверьте подключение к интернету.", true);
  }, { once: true });
}
