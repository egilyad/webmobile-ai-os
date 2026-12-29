const API_BASE = "https://webmobile-ai-os-api.webmobile-ai-os.workers.dev";
const SESSION_KEY = "webmobile_ai_session";
const GOOGLE_DIAGNOSTIC_KEY = "wm_google_workspace_diagnostic";
function readGoogleDiagnostic() { try { return JSON.parse(localStorage.getItem(GOOGLE_DIAGNOSTIC_KEY) || "null"); } catch { return null; } }
function saveGoogleDiagnostic(value) { try { if (value) localStorage.setItem(GOOGLE_DIAGNOSTIC_KEY, JSON.stringify(value)); else localStorage.removeItem(GOOGLE_DIAGNOSTIC_KEY); } catch {} }
const $ = (selector) => document.querySelector(selector);
const navPanel = $("#nav-panel");
const content = $("#nav-content");

async function api(path, options = {}) {
  const token = sessionStorage.getItem(SESSION_KEY);
  if (!token) throw new Error("Сессия завершилась. Войдите снова.");
  const response = await fetch(API_BASE + path, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || data.error || ("HTTP " + response.status));
  return data;
}
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function actionButton(text, handler, secondary = false) {
  const button = element("button", secondary ? "workspace-button secondary" : "workspace-button", text);
  button.type = "button";
  button.addEventListener("click", handler);
  return button;
}
function showPanel(title, body) {
  $("#nav-title").textContent = title;
  content.replaceChildren(body);
  navPanel.hidden = false;
}
function showErrorIn(host, message) {
  host.prepend(element("p", "workspace-error", message));
}
async function connectGoogle() {
  const result = await api("/integrations/google/connect");
  window.location.assign(result.authUrl);
}
function makeCard(title, description, icon) {
  const card = element("section", "workspace-card");
  card.append(element("div", "workspace-card-icon", icon), element("h3", "", title), element("p", "", description));
  return card;
}
async function loadGoogleStatus(host) {
  host.replaceChildren(element("p", "workspace-muted", "Проверяем подключение…"));
  try {
    const status = await api("/integrations/google/status");
    host.replaceChildren();
    if (!status.connected) {
      const diagnostic = readGoogleDiagnostic();
      if (diagnostic && diagnostic.result !== "connected") {
        const note = element("section", "workspace-card");
        note.append(element("h3", "", "Результат последней попытки подключения"));
        note.append(element("p", "workspace-error", diagnostic.message || "Подключение не завершено."));
        if (diagnostic.code) note.append(element("p", "workspace-muted", "Код: " + diagnostic.code));
        note.append(element("p", "workspace-muted", "Если Google сообщил, что приложение не проверено, это означает, что OAuth-приложение ещё ожидает проверку Google."));
        note.append(actionButton("Скрыть сообщение", () => { saveGoogleDiagnostic(null); loadGoogleStatus(host); }, true));
        host.append(note);
      }
      const gmail = makeCard("Gmail", "Поиск и чтение писем после подключения Google.", "✉");
      const drive = makeCard("Google Drive", "Поиск и просмотр ваших файлов и документов.", "▤");
      const connect = () => connectGoogle().catch((error) => showErrorIn(host, error.message));
      gmail.append(actionButton("Подключить Google", connect));
      drive.append(actionButton("Подключить Google", connect));
      host.append(gmail, drive, element("p", "workspace-muted", "Доступ только для чтения. Отправка писем и изменение файлов не включены."));
      return;
    }
    saveGoogleDiagnostic(null);
    host.append(element("p", "workspace-connected", "Подключён аккаунт: " + status.email));
    const gmail = makeCard("Gmail", "Искать письма, читать сообщения и просматривать содержимое.", "✉");
    const drive = makeCard("Google Drive", "Искать файлы, просматривать сведения и открывать документы.", "▤");
    gmail.append(actionButton("Открыть Gmail", () => openGmail()));
    drive.append(actionButton("Открыть Google Drive", () => openDrive()));
    host.append(gmail, drive);
    host.append(actionButton("Отключить Google", async () => {
      if (!window.confirm("Отключить Gmail и Google Drive от этого приложения?")) return;
      try { await api("/integrations/google/disconnect", { method: "POST", body: "{}" }); await loadGoogleStatus(host); }
      catch (error) { showErrorIn(host, error.message); }
    }, true));
    host.append(element("p", "workspace-muted", "Разрешения: Gmail — чтение; Drive — чтение. Токены хранятся в зашифрованном виде на сервере."));
  } catch (error) { host.replaceChildren(); showErrorIn(host, error.message); }
}
function openGmail() {
  const host = element("div", "workspace-view");
  const header = element("div", "workspace-view-header");
  header.append(actionButton("← Назад", () => openGoogleWorkspacePanel(), true), element("h3", "", "Gmail"));
  const search = document.createElement("input");
  search.className = "workspace-search"; search.type = "search"; search.placeholder = "Поиск в Gmail"; search.value = "in:inbox";
  const list = element("div", "workspace-list");
  const detail = element("article", "workspace-detail");
  host.append(header, search, list, detail); showPanel("Gmail", host);
  async function load() {
    list.replaceChildren(element("p", "workspace-muted", "Загружаем письма…")); detail.replaceChildren();
    try {
      const result = await api("/integrations/gmail/messages?q=" + encodeURIComponent(search.value) + "&maxResults=12");
      list.replaceChildren();
      const details = await Promise.all((result.messages || []).map(async (item) => {
        try { return { message: await api("/integrations/gmail/messages/" + encodeURIComponent(item.id)) }; }
        catch (error) { return { error: error.message }; }
      }));
      const messages = details.filter((item) => item.message).map((item) => item.message);
      const failed = details.filter((item) => item.error);
      if (failed.length) showErrorIn(list, "Не удалось прочитать писем: " + failed.length + ". " + failed[0].error);
      if (!messages.length && !failed.length) list.append(element("p", "workspace-muted", "Письма не найдены."));
      messages.forEach((message) => {
        const item = actionButton(message.subject || "(без темы)", () => {
          detail.replaceChildren(
            element("h4", "", message.subject || "(без темы)"),
            element("p", "workspace-muted", message.from + " · " + message.date),
            element("p", "workspace-message-text", message.text || message.snippet || "Текст письма недоступен.")
          );
        }, true);
        item.append(element("small", "workspace-preview", message.from || message.snippet || ""));
        list.append(item);
      });
    } catch (error) { list.replaceChildren(); showErrorIn(list, error.message); }
  }
  search.addEventListener("keydown", (event) => { if (event.key === "Enter") load(); });
  load();
}
function openDrive() {
  const host = element("div", "workspace-view");
  const header = element("div", "workspace-view-header");
  header.append(actionButton("← Назад", () => openGoogleWorkspacePanel(), true), element("h3", "", "Google Drive"));
  const search = document.createElement("input");
  search.className = "workspace-search"; search.type = "search"; search.placeholder = "Поиск файлов по названию";
  const list = element("div", "workspace-list");
  host.append(header, search, list); showPanel("Google Drive", host);
  async function load() {
    list.replaceChildren(element("p", "workspace-muted", "Загружаем файлы…"));
    try {
      const result = await api("/integrations/drive/files?q=" + encodeURIComponent(search.value) + "&pageSize=30");
      list.replaceChildren();
      const files = result.files || [];
      if (!files.length) list.append(element("p", "workspace-muted", "Файлы не найдены."));
      files.forEach((file) => {
        const row = element("div", "workspace-file");
        const info = element("div", "workspace-file-info");
        info.append(element("strong", "", file.name || "Без названия"), element("small", "workspace-preview", file.mimeType || "Файл"));
        row.append(info);
        if (file.webViewLink) {
          const link = element("a", "workspace-open-link", "Открыть");
          link.href = file.webViewLink; link.target = "_blank"; link.rel = "noopener noreferrer"; row.append(link);
        }
        list.append(row);
      });
    } catch (error) { list.replaceChildren(); showErrorIn(list, error.message); }
  }
  search.addEventListener("keydown", (event) => { if (event.key === "Enter") load(); });
  load();
}
export function openGoogleWorkspacePanel() {
  const host = element("div", "workspace-view");
  showPanel("Google Workspace", host);
  loadGoogleStatus(host);
}
export function handleGoogleWorkspaceReturn() {
  const url = new URL(window.location.href);
  const result = url.searchParams.get("google_workspace");
  if (!result) return;
  const code = url.searchParams.get("google_error") || "";
  const messages = {
    connected: "Gmail и Google Drive подключены.",
    error: "Google отклонил или отменил запрос доступа. Возможно, OAuth-приложение ещё ожидает проверку Google.",
    invalid_callback: "Google вернул неполный ответ авторизации.",
    expired_state: "Срок попытки авторизации истёк. Начните подключение заново.",
    configuration_missing: "На сервере не настроены секреты Google OAuth.",
    token_exchange_failed: "Google не выдал токен доступа. Проверьте OAuth Client ID/Secret и точный Redirect URI.",
    refresh_token_missing: "Google не выдал токен длительного доступа. Повторное согласие может помочь.",
    profile_lookup_failed: "Авторизация прошла, но профиль Google получить не удалось.",
    connection_failed: "Сервер не смог завершить сохранение подключения. Проверьте журнал Worker."
  };
  const codeMessages = {
    access_denied: "Доступ отменён на странице Google.",
    invalid_client: "Google не распознал OAuth-клиент: проверьте Client ID и Client Secret.",
    invalid_grant: "Google отклонил код авторизации. Возможна ошибка Redirect URI или повторное использование кода.",
    redirect_uri_mismatch: "Redirect URI в Google Cloud Console не совпадает с callback приложения.",
    unauthorized_client: "OAuth-клиенту не разрешён этот тип запроса.",
    admin_policy_enforced: "Политика Google Workspace запрещает это подключение.",
    disallowed_useragent: "Google заблокировал встроенный браузер. Используйте внешний браузер.",
    invalid_scope: "Google отклонил запрошенные разрешения Gmail/Drive."
  };
  const message = codeMessages[code] || messages[result] || ("Статус подключения Google: " + result);
  saveGoogleDiagnostic({ result, code, message, at: new Date().toISOString() });
  const banner = $("#error");
  if (banner) { banner.textContent = message; banner.hidden = false; }
  url.searchParams.delete("google_workspace");
  url.searchParams.delete("google_error");
  window.history.replaceState({}, "", url.pathname + url.search + url.hash);
}
