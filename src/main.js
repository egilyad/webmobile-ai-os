import * as api from "./api.js";

const $ = (selector) => document.querySelector(selector);
const ui = {
  chat: $("#chat"), prompt: $("#prompt"), send: $("#send"), error: $("#error"),
  newChat: $("#new-chat"), settings: $("#settings"), modal: $("#settings-modal"),
  close: $("#close-settings"), key: $("#api-key"), save: $("#save-key"), remove: $("#remove-key"),
  loginModal: $("#login-modal"), password: $("#access-password"), loginButton: $("#login-button"),
  loginError: $("#login-error"),
};
let messages = [];
let conversationId = null;
let busy = false;
let authenticated = false;
let hasGeminiKey = false;

function showError(message = "") {
  ui.error.textContent = message;
  ui.error.hidden = !message;
}
function openSettings() {
  ui.key.value = "";
  ui.modal.hidden = false;
  ui.key.focus();
}
function closeSettings() { ui.modal.hidden = true; }
function openLogin() {
  ui.loginModal.hidden = false;
  ui.password.focus();
}
function closeLogin() { ui.loginModal.hidden = true; }

async function saveKey() {
  const nextKey = ui.key.value.trim();
  if (!nextKey) {
    showError("Вставь Gemini API Key, чтобы сохранить его в защищённом облачном хранилище.");
    return;
  }
  await api.saveGeminiKey(nextKey);
  hasGeminiKey = true;
  ui.key.value = "";
  closeSettings();
  showError("Gemini API Key сохранён на сервере. Браузер больше не хранит его.");
  render();
}
async function removeKey() {
  await api.removeGeminiKey();
  hasGeminiKey = false;
  ui.key.value = "";
  closeSettings();
  showError("Gemini API Key удалён из облачного хранилища.");
  render();
}

function render() {
  if (!messages.length) {
    ui.chat.innerHTML = `
      <div class="welcome">
        <div class="welcome-icon" aria-hidden="true">✳</div>
        <p class="eyebrow">ВАШЕ ПРОСТРАНСТВО ДЛЯ ИДЕЙ</p>
        <h1>С чего начнём?</h1>
        <p class="welcome-copy">Задайте вопрос, придумайте что-нибудь новое или просто начните разговор.</p>
        ${hasGeminiKey ? "" : '<button class="setup-link" data-action="setup">⌁ Подключить Google Gemini</button>'}
        <div class="suggestions">
          <button data-prompt="Объясни сложную тему простыми словами">Объясни сложную тему простыми словами <span>↗</span></button>
          <button data-prompt="Помоги придумать идею проекта">Помоги придумать идею проекта <span>↗</span></button>
          <button data-prompt="Составь план на сегодня">Составь план на сегодня <span>↗</span></button>
        </div>
      </div>`;
    ui.chat.querySelector('[data-action="setup"]')?.addEventListener("click", openSettings);
    ui.chat.querySelectorAll("[data-prompt]").forEach((button) => button.addEventListener("click", () => {
      ui.prompt.value = button.dataset.prompt;
      ui.prompt.focus();
      updateSendButton();
    }));
  } else {
    ui.chat.innerHTML = '<div class="messages"></div>';
    const list = ui.chat.querySelector(".messages");
    for (const message of messages) {
      const article = document.createElement("article");
      article.className = `message ${message.role === "user" ? "user-message" : "assistant-message"}`;
      if (message.role === "model") {
        const avatar = document.createElement("div");
        avatar.className = "assistant-avatar";
        avatar.textContent = "✳";
        article.append(avatar);
      }
      const bubble = document.createElement("div");
      bubble.className = "message-bubble";
      bubble.textContent = message.text;
      article.append(bubble);
      list.append(article);
    }
    if (busy) {
      const pending = document.createElement("article");
      pending.className = "message assistant-message";
      pending.innerHTML = '<div class="assistant-avatar">✳</div><div class="message-bubble typing"><i></i><i></i><i></i><span>Gemini думает…</span></div>';
      list.append(pending);
    }
  }
  ui.remove.hidden = !hasGeminiKey;
  updateSendButton();
  ui.chat.scrollTop = ui.chat.scrollHeight;
}

function updateSendButton() {
  ui.send.disabled = !authenticated || !ui.prompt.value.trim() || busy;
}

async function loadLatestConversation() {
  const data = await api.getConversations();
  if (data.conversations.length) {
    conversationId = Number(data.conversations[0].id);
  } else {
    const created = await api.createConversation();
    conversationId = Number(created.id);
  }
  const loaded = await api.loadMessages(conversationId);
  messages = loaded.messages.map(({ role, text }) => ({ role, text }));
}

async function sendMessage() {
  const text = ui.prompt.value.trim();
  if (!text || busy || !authenticated) return;
  if (!hasGeminiKey) {
    showError("Сначала добавь Gemini API Key в настройках.");
    openSettings();
    return;
  }
  messages.push({ role: "user", text });
  ui.prompt.value = "";
  ui.prompt.style.height = "auto";
  showError();
  busy = true;
  render();
  try {
    const result = await api.sendChat(conversationId, text);
    messages.push({ role: "model", text: result.answer });
  } catch (error) {
    showError(error instanceof Error ? error.message : "Не удалось получить ответ.");
  } finally {
    busy = false;
    render();
    ui.prompt.focus();
  }
}

async function startNewChat() {
  if (busy || !authenticated) return;
  const created = await api.createConversation();
  conversationId = Number(created.id);
  messages = [];
  ui.prompt.value = "";
  showError();
  render();
  ui.prompt.focus();
}

async function enterApp() {
  authenticated = true;
  closeLogin();
  try {
    await loadLatestConversation();
    const keyStatus = await api.getGeminiKeyStatus();
    hasGeminiKey = keyStatus.configured;
    render();
    showError();
  } catch (error) {
    authenticated = false;
    api.logout();
    openLogin();
    showError(error instanceof Error ? error.message : "Не удалось загрузить облачные данные.");
  }
}

async function submitLogin() {
  const password = ui.password.value;
  if (!password) {
    ui.loginError.textContent = "Введи пароль доступа.";
    return;
  }
  ui.loginButton.disabled = true;
  ui.loginError.textContent = "Подключаемся…";
  try {
    await api.login(password);
    ui.password.value = "";
    ui.loginError.textContent = "";
    await enterApp();
  } catch (error) {
    ui.loginError.textContent = error instanceof Error ? error.message : "Не удалось войти.";
  } finally {
    ui.loginButton.disabled = false;
  }
}

async function initialize() {
  render();
  try {
    if (await api.checkSession()) await enterApp();
    else openLogin();
  } catch (error) {
    openLogin();
    showError(error.message);
  }
}

ui.send.addEventListener("click", sendMessage);
ui.prompt.addEventListener("input", () => {
  ui.prompt.style.height = "auto";
  ui.prompt.style.height = `${Math.min(ui.prompt.scrollHeight, 120)}px`;
  updateSendButton();
});
ui.prompt.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
});
ui.newChat.addEventListener("click", () => startNewChat().catch((error) => showError(error.message)));
ui.settings.addEventListener("click", openSettings);
ui.close.addEventListener("click", closeSettings);
ui.modal.addEventListener("click", (event) => { if (event.target === ui.modal) closeSettings(); });
ui.save.addEventListener("click", () => saveKey().catch((error) => showError(error.message)));
ui.remove.addEventListener("click", () => removeKey().catch((error) => showError(error.message)));
ui.loginButton.addEventListener("click", submitLogin);
ui.password.addEventListener("keydown", (event) => { if (event.key === "Enter") submitLogin(); });
initialize();
