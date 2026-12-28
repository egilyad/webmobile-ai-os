const KEY_NAME = "webmobile-ai-gemini-key";
const MODEL = "gemini-2.5-flash";
const $ = (selector) => document.querySelector(selector);
const ui = {
  chat: $("#chat"), prompt: $("#prompt"), send: $("#send"), error: $("#error"),
  newChat: $("#new-chat"), settings: $("#settings"), modal: $("#settings-modal"),
  close: $("#close-settings"), key: $("#api-key"), save: $("#save-key"), remove: $("#remove-key"),
};
let apiKey = localStorage.getItem(KEY_NAME) || "";
let messages = [];
let busy = false;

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
function saveKey() {
  apiKey = ui.key.value.trim();
  if (apiKey) localStorage.setItem(KEY_NAME, apiKey);
  else localStorage.removeItem(KEY_NAME);
  closeSettings();
  showError();
  render();
}
function removeKey() {
  apiKey = "";
  localStorage.removeItem(KEY_NAME);
  messages = [];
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
function updateSendButton() { ui.send.disabled = !ui.prompt.value.trim() || busy; }

async function sendMessage() {
  const text = ui.prompt.value.trim();
  if (!text || busy) return;
  if (!apiKey) {
    showError("Сначала добавьте Gemini API key в настройках.");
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
  } catch (error) {
    messages.pop();
    ui.prompt.value = text;
    showError(error instanceof Error ? error.message : "Не удалось получить ответ.");
  } finally {
    busy = false;
    render();
    ui.prompt.focus();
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
ui.newChat.addEventListener("click", () => {
  messages = [];
  ui.prompt.value = "";
  showError();
  render();
  ui.prompt.focus();
});
ui.settings.addEventListener("click", openSettings);
ui.close.addEventListener("click", closeSettings);
ui.modal.addEventListener("click", (event) => { if (event.target === ui.modal) closeSettings(); });
ui.save.addEventListener("click", saveKey);
ui.remove.addEventListener("click", removeKey);
render();
