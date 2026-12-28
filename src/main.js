import {
  openDatabase,
  getSetting,
  setSetting,
  deleteSetting,
  createConversation,
  getLatestConversation,
  loadMessages,
  addMessage,
} from "./database.js";

const KEY_NAME = "gemini_api_key";
const MODEL = "gemini-2.5-flash";
const $ = (selector) => document.querySelector(selector);
const ui = {
  chat: $("#chat"), prompt: $("#prompt"), send: $("#send"), error: $("#error"),
  newChat: $("#new-chat"), settings: $("#settings"), modal: $("#settings-modal"),
  close: $("#close-settings"), key: $("#api-key"), save: $("#save-key"), remove: $("#remove-key"),
};
let apiKey = "";
let messages = [];
let conversationId = null;
let busy = false;
let databaseReady = false;

function showError(message = "") {
  ui.error.textContent = message;
  ui.error.hidden = !message;
}
function openSettings() {
  ui.key.value = apiKey;
  ui.modal.hidden = false;
  ui.key.focus();
}
function closeSettings() { ui.modal.hidden = true; }

async function saveKey() {
  const nextKey = ui.key.value.trim();
  if (nextKey) await setSetting(KEY_NAME, nextKey);
  else await deleteSetting(KEY_NAME);
  apiKey = nextKey;
  closeSettings();
  showError();
  render();
}
async function removeKey() {
  await deleteSetting(KEY_NAME);
  apiKey = "";
  ui.key.value = "";
  closeSettings();
  showError();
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
        ${apiKey ? "" : '<button class="setup-link" data-action="setup">⌁ Подключить Google Gemini</button>'}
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
  ui.remove.hidden = !apiKey;
  updateSendButton();
  ui.chat.scrollTop = ui.chat.scrollHeight;
}

function updateSendButton() {
  ui.send.disabled = !databaseReady || !ui.prompt.value.trim() || busy;
}

async function sendMessage() {
  const text = ui.prompt.value.trim();
  if (!text || busy) return;
  if (!apiKey) {
    showError("Сначала добавьте Gemini API key в настройках.");
    openSettings();
    return;
  }

  const userMessage = { role: "user", text };
  messages.push(userMessage);
  await addMessage(conversationId, "user", text);
  ui.prompt.value = "";
  ui.prompt.style.height = "auto";
  showError();
  busy = true;
  render();

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: messages.map(({ role, text: messageText }) => ({
            role,
            parts: [{ text: messageText }],
          })),
        }),
      },
    );
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || `Ошибка Google Gemini: HTTP ${response.status}`);
    const answer = data.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("").trim();
    if (!answer) throw new Error("Gemini вернул пустой ответ.");
    messages.push({ role: "model", text: answer });
    await addMessage(conversationId, "model", answer);
  } catch (error) {
    messages.pop();
    showError(error instanceof Error ? error.message : "Не удалось получить ответ.");
  } finally {
    busy = false;
    render();
    ui.prompt.focus();
  }
}

async function startNewChat() {
  if (busy) return;
  conversationId = await createConversation();
  messages = [];
  ui.prompt.value = "";
  showError();
  render();
  ui.prompt.focus();
}

async function initialize() {
  try {
    await openDatabase();
    apiKey = await getSetting(KEY_NAME);
    conversationId = await getLatestConversation();
    messages = await loadMessages(conversationId);
    databaseReady = true;
    render();
  } catch (error) {
    showError(error instanceof Error ? error.message : "Не удалось открыть SQLite-базу.");
    ui.chat.innerHTML = '<div class="welcome"><div class="welcome-icon">!</div><h1>Не удалось открыть базу</h1><p class="welcome-copy">Приложение не будет использовать localStorage как запасное хранилище. Обновите Chrome и откройте страницу снова.</p></div>';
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
ui.newChat.addEventListener("click", startNewChat);
ui.settings.addEventListener("click", openSettings);
ui.close.addEventListener("click", closeSettings);
ui.modal.addEventListener("click", (event) => { if (event.target === ui.modal) closeSettings(); });
ui.save.addEventListener("click", () => saveKey().catch((error) => showError(error.message)));
ui.remove.addEventListener("click", () => removeKey().catch((error) => showError(error.message)));
initialize();
