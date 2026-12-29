import { openGoogleWorkspacePanel, handleGoogleWorkspaceReturn } from "./integrations.js";
const API_BASE = "https://webmobile-ai-os-api.webmobile-ai-os.workers.dev";
const SESSION_KEY = "webmobile_ai_session";
const MODEL_KEY = "webmobile_ai_model";
const $ = (selector) => document.querySelector(selector);

const ui = {
  chat: $("#chat"), prompt: $("#prompt"), send: $("#send"), error: $("#error"),
  moreChat: $("#more-chat"), chatMenu: $("#chat-menu"), shareChat: $("#share-chat"),
  newChat: $("#new-chat"), exportChat: $("#export-chat"), history: $("#conversation-history"),
  historyPanel: $("#history-panel"), closeHistory: $("#close-history"),
  signOut: $("#app-sign-out"), account: $("#account-label"),
  modelPicker: $("#model-picker"), selectedModel: $("#selected-model"),
  modelPanel: $("#model-panel"), modelList: $("#model-list"), modelStatus: $("#model-status"),
  closeModels: $("#close-models"), refreshModels: $("#refresh-models"),
};
let conversations = [];
let messages = [];
let activeConversationId = null;
let busy = false;
let availableModels = [];
let selectedModel = localStorage.getItem(MODEL_KEY) || "";

function token() {
  const value = sessionStorage.getItem(SESSION_KEY);
  if (!value) throw new Error("Сессия завершилась. Войдите снова.");
  return value;
}

async function api(path, options = {}) {
  const response = await fetch(API_BASE + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token()}`,
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    sessionStorage.removeItem(SESSION_KEY);
    window.location.reload();
    throw new Error("Сессия завершилась. Выполните вход снова.");
  }
  if (!response.ok) {
    const summary = data.error || "Ошибка сервера.";
    const detail = typeof data.detail === "string" && data.detail.trim()
      ? data.detail.trim()
      : "";
    const status = `HTTP ${response.status}`;
    throw new Error(detail ? `${summary} (${status}): ${detail}` : `${summary} (${status})`);
  }
  return data;
}

async function loadModels(force = false) {
  ui.modelStatus.textContent = "Получаем список доступных моделей…";
  ui.modelList.replaceChildren();
  ui.refreshModels.disabled = true;
  try {
    const data = await api(force ? "/models?refresh=1" : "/models");
    availableModels = Array.isArray(data.models) ? data.models : [];
    if (!availableModels.length) throw new Error("Для этого API-ключа не найдено моделей с поддержкой generateContent.");
    const selectedExists = availableModels.some((model) => model.name === selectedModel);
    if (!selectedExists) {
      selectedModel = availableModels.some((model) => model.name === "gemini-3.8-flash")
        ? "gemini-3.8-flash"
        : availableModels[0].name;
      localStorage.setItem(MODEL_KEY, selectedModel);
    }
    renderModelPicker();
    renderModelList();
    ui.modelStatus.textContent = `Доступно моделей: ${availableModels.length}`;
  } catch (error) {
    ui.modelStatus.textContent = error instanceof Error ? error.message : "Не удалось загрузить модели.";
  } finally {
    ui.refreshModels.disabled = false;
  }
}

function renderModelPicker() {
  const current = availableModels.find((model) => model.name === selectedModel);
  ui.selectedModel.textContent = current?.displayName || selectedModel || "Выбрать модель";
  ui.modelPicker.title = current?.name || "Выбрать модель";
}

function renderModelList() {
  ui.modelList.replaceChildren();
  for (const model of availableModels) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "model-option";
    button.classList.toggle("selected", model.name === selectedModel);
    const details = document.createElement("span");
    details.className = "model-option-details";
    const name = document.createElement("strong");
    name.textContent = model.displayName || model.name;
    const description = document.createElement("small");
    description.textContent = model.description || model.name;
    details.append(name, description);
    const check = document.createElement("span");
    check.className = "model-check";
    check.textContent = model.name === selectedModel ? "✓" : "";
    button.append(details, check);
    button.addEventListener("click", () => {
      selectedModel = model.name;
      localStorage.setItem(MODEL_KEY, selectedModel);
      renderModelPicker();
      renderModelList();
      ui.modelPanel.hidden = true;
      ui.modelPicker.setAttribute("aria-expanded", "false");
    });
    ui.modelList.append(button);
  }
}

function showError(message = "") {
  ui.error.textContent = message;
  ui.error.hidden = !message;
}

function renderMessages() {
  ui.exportChat.disabled = messages.length === 0;
  ui.shareChat.disabled = messages.length === 0;
  if (!messages.length) {
    ui.chat.innerHTML = `
      <div class="welcome">
        <div class="welcome-icon" aria-hidden="true">✳</div>
        <p class="eyebrow">ВАШЕ ЛИЧНОЕ ПРОСТРАНСТВО</p>
        <h1>С чего начнём?</h1>
        <p class="welcome-copy">Ваши чаты сохраняются в облаке и доступны на обоих телефонах.</p>
        <div class="suggestions">
          <button data-prompt="Объясни сложную тему простыми словами">Объясни сложную тему простыми словами <span>↗</span></button>
          <button data-prompt="Помоги придумать идею проекта">Помоги придумать идею проекта <span>↗</span></button>
          <button data-prompt="Составь план на сегодня">Составь план на сегодня <span>↗</span></button>
        </div>
      </div>`;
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
      if (message.role !== "user") {
        const avatar = document.createElement("div");
        avatar.className = "assistant-avatar";
        avatar.textContent = "✳";
        article.append(avatar);
      }
      const bubble = document.createElement("div");
      bubble.className = "message-bubble";
      bubble.textContent = message.content;
      article.append(bubble);
      if (message.workspaceDiagnostics) {
        const labels = { gmail: "Gmail", drive: "Google Drive" };
        const statuses = { ok: "данные получены", empty: "нет результатов", error: "ошибка доступа", partial: "частично получены", disconnected: "не подключён", pending: "не проверено" };
        for (const [key, info] of Object.entries(message.workspaceDiagnostics)) {
          if (!labels[key]) continue;
          const status = document.createElement("small");
          status.className = "workspace-diagnostic";
          status.textContent = labels[key] + ": " + (statuses[info.status] || "неизвестно") +
            (typeof info.count === "number" ? " · " + info.count : "");
          bubble.append(document.createElement("br"), status);
        }
      }
      list.append(article);
    }
    if (busy) {
      const pending = document.createElement("article");
      pending.className = "message assistant-message";
      pending.innerHTML = '<div class="assistant-avatar">✳</div><div class="message-bubble typing"><i></i><i></i><i></i><span>Gemini думает…</span></div>';
      list.append(pending);
    }
  }
  ui.chat.scrollTop = ui.chat.scrollHeight;
}


function closeChatMenu() {
  ui.chatMenu.hidden = true;
  ui.moreChat.setAttribute("aria-expanded", "false");
}

async function shareConversation() {
  closeChatMenu();
  if (!messages.length) return;
  const title = conversations.find((item) => item.id === activeConversationId)?.title || "Новый чат";
  const text = messages.map((message) =>
    `${message.role === "user" ? "Пользователь" : "Ассистент"}:\n${message.content || ""}`
  ).join("\n\n");
  try {
    if (navigator.share) {
      await navigator.share({ title, text });
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(`${title}\n\n${text}`);
      showError("Диалог скопирован в буфер обмена.");
    } else {
      showError("Поделиться недоступно. Используйте сохранение MD.");
    }
  } catch (error) {
    if (error.name !== "AbortError") showError("Не удалось поделиться диалогом.");
  }
}

function exportConversation() {
  closeChatMenu();
  if (!messages.length || !activeConversationId) return;
  const conversation = conversations.find((item) => item.id === activeConversationId);
  const title = conversation?.title || "Новый чат";
  const exportedAt = new Date();
  const lines = [
    `# ${title}`,
    "",
    `Экспортировано: ${exportedAt.toLocaleString("ru-RU")}`,
    `Модель: ${selectedModel || "не указана"}`,
    "",
    "---",
    "",
  ];
  for (const message of messages) {
    const role = message.role === "user" ? "Пользователь" : "Ассистент";
    const timestamp = message.created_at
      ? new Date(message.created_at).toLocaleString("ru-RU")
      : "";
    lines.push(`## ${role}${timestamp ? ` · ${timestamp}` : ""}`, "", message.content || "", "", "---", "");
  }
  const markdown = lines.join("\n");
  const blob = new Blob(["\uFEFF", markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const slug = title.toLocaleLowerCase("ru-RU")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "chat";
  anchor.href = url;
  anchor.download = `${slug}-${exportedAt.toISOString().slice(0, 10)}.md`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function updateSendButton() {
  ui.send.disabled = !ui.prompt.value.trim() || busy;
}

function renderHistory() {
  ui.history.replaceChildren();
  if (!conversations.length) {
    const empty = document.createElement("p");
    empty.className = "history-empty";
    empty.textContent = "Пока нет сохранённых чатов.";
    ui.history.append(empty);
    return;
  }
  for (const conversation of conversations) {
    const button = document.createElement("button");
    button.className = "history-item";
    button.type = "button";
    button.textContent = conversation.title || "Новый чат";
    button.classList.toggle("active", conversation.id === activeConversationId);
    button.addEventListener("click", () => openConversation(conversation.id));
    ui.history.append(button);
  }
}

async function loadConversations() {
  const data = await api("/conversations");
  conversations = data.conversations || [];
  renderHistory();
}

async function openConversation(id) {
  if (busy) return;
  const data = await api(`/conversations/${encodeURIComponent(id)}/messages`);
  activeConversationId = id;
  restoreRole();
  await syncRole();
  messages = data.messages || [];
  renderHistory();
  renderMessages();
  ui.historyPanel.hidden = true;
  showError();
}

async function createConversation() {
  const data = await api("/conversations", { method: "POST", body: "{}" });
  activeConversationId = data.conversation.id;
  restoreRole();
  messages = [];
  await loadConversations();
  renderMessages();
  ui.historyPanel.hidden = true;
  ui.prompt.focus();
}

async function sendMessage() {
  const text = ui.prompt.value.trim();
  if (!text || busy) return;
  showError();
  busy = true;
  const optimistic = { role: "user", content: text };
  messages.push(optimistic);
  ui.prompt.value = "";
  ui.prompt.style.height = "auto";
  renderMessages();
  updateSendButton();
  try {
    const data = await api("/chat", {
      method: "POST",
      body: JSON.stringify({ conversationId: activeConversationId, message: text, model: selectedModel, ...rolePayload() }),
    });
    activeConversationId = data.conversationId;
    saveRole();
    messages = data.messages || [];
    const last = messages[messages.length - 1];
    if (last?.role === "assistant" && data.workspaceDiagnostics) last.workspaceDiagnostics = data.workspaceDiagnostics;
    await loadConversations();
  } catch (error) {
    showError(error instanceof Error ? error.message : "Не удалось отправить сообщение.");
    try {
      if (activeConversationId) await openConversation(activeConversationId);
    } catch {}
  } finally {
    busy = false;
    renderMessages();
    updateSendButton();
    ui.prompt.focus();
  }
}

async function signOut() {
  sessionStorage.removeItem(SESSION_KEY);
  window.location.reload();
}

export async function initializeChat(user) {
  roleUser = user?.id || user?.email || "user";
  handleGoogleWorkspaceReturn();
  restoreRole();
  roleUI();
  ui.account.textContent = user?.email || "Google аккаунт";
  const navPanel = $("#nav-panel");
  const navContent = {
    agents: ["Агенты", "Раздел агентов готовится."],
    files: ["Файлы", "Раздел файлов готовится."],
    modules: ["Модули", "Раздел модулей готовится."],
    projects: ["Проекты", "Демонстрационный раздел для проектирования: Проекты."],
    tools: ["Инструменты", "Демонстрационный раздел для проектирования: Инструменты."],
    graph: ["Граф", "Демонстрационный раздел для проектирования: Граф."],
    notes: ["Заметки", "Демонстрационный раздел для проектирования: Заметки."],
    settings: ["Настройки", "Демонстрационный раздел для проектирования: Настройки."],
    more: ["Ещё", "Дополнительные разделы скоро появятся."]
  };
  document.querySelectorAll("[data-nav]").forEach((button) => {
    button.addEventListener("click", () => {
      const section = button.dataset.nav;
      if (section === "home") { navPanel.hidden = true; return; }
      if (section === "agents") { openRoles(); return; }
      if (section === "files") { openGoogleWorkspacePanel(); return; }
      const [title, copy] = navContent[section];
      $("#nav-title").textContent = title;
      $("#nav-content").replaceChildren(document.createTextNode(copy));
      navPanel.hidden = false;
    });
  });
  $("#close-nav").addEventListener("click", () => { navPanel.hidden = true; });
  navPanel.addEventListener("click", (event) => { if (event.target === navPanel) navPanel.hidden = true; });
  ui.newChat.addEventListener("click", () => createConversation().catch((error) => showError(error.message)));
  ui.exportChat.addEventListener("click", exportConversation);
  ui.shareChat.addEventListener("click", shareConversation);
  ui.moreChat.addEventListener("click", () => {
    const opening = ui.chatMenu.hidden;
    ui.chatMenu.hidden = !opening;
    ui.moreChat.setAttribute("aria-expanded", String(opening));
  });
  document.addEventListener("click", (event) => {
    if (!ui.chatMenu.contains(event.target) && !ui.moreChat.contains(event.target)) closeChatMenu();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeChatMenu();
  });
  ui.closeHistory.addEventListener("click", () => { ui.historyPanel.hidden = true; });
  ui.historyPanel.addEventListener("click", (event) => { if (event.target === ui.historyPanel) ui.historyPanel.hidden = true; });
  ui.signOut.addEventListener("click", signOut);
  ui.modelPicker.addEventListener("click", () => {
    ui.modelPanel.hidden = false;
    ui.modelPicker.setAttribute("aria-expanded", "true");
    if (!availableModels.length) loadModels();
  });
  ui.closeModels.addEventListener("click", () => { ui.modelPanel.hidden = true; ui.modelPicker.setAttribute("aria-expanded", "false"); });
  ui.modelPanel.addEventListener("click", (event) => { if (event.target === ui.modelPanel) { ui.modelPanel.hidden = true; ui.modelPicker.setAttribute("aria-expanded", "false"); } });
  ui.refreshModels.addEventListener("click", () => loadModels(true));
  ui.historyPanel.querySelector("[data-open-history]")?.addEventListener("click", () => { ui.historyPanel.hidden = false; });
  $("#open-history").addEventListener("click", () => { renderHistory(); ui.historyPanel.hidden = false; });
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
  try {
    await Promise.all([loadConversations(), loadModels()]);
    if (conversations.length) await openConversation(conversations[0].id);
    else renderMessages();
  } catch (error) {
    showError(error instanceof Error ? error.message : "Не удалось загрузить чаты.");
  }
}

const presets = [
 {id:"default",name:"Обычный ассистент",avatar:"✳",prompt:""},
 {id:"programmer",name:"Программист",avatar:"💻",prompt:"Ты опытный программист. Помогай проектировать, писать и проверять код. Объясняй решения и учитывай безопасность."},
 {id:"scientist",name:"Учёный",avatar:"🔬",prompt:"Ты учёный. Опирайся на доказательства, отделяй гипотезы от фактов и указывай неопределённость."},
 {id:"researcher",name:"Исследователь",avatar:"🔎",prompt:"Ты исследователь. Анализируй вопрос системно, сравнивай источники и отмечай ограничения."},
 {id:"designer",name:"Дизайнер",avatar:"🎨",prompt:"Ты дизайнер. Предлагай продуманные интерфейсы, учитывай доступность и удобство."},
 {id:"teacher",name:"Преподаватель",avatar:"📚",prompt:"Ты преподаватель. Объясняй понятно, пошагово, с примерами."},
 {id:"analyst",name:"Аналитик",avatar:"📊",prompt:"Ты аналитик. Структурируй данные, проверяй предположения и выводы."}
];
let roleUser="user", currentRole=presets[0], customRoles=[];
function roleKey(){return "wm-role:"+roleUser+":"+(activeConversationId||"draft");}
function restoreRole(){try{const v=JSON.parse(localStorage.getItem(roleKey())||"null");currentRole=v||presets[0];}catch{currentRole=presets[0];} updateRoleBadge();}
function saveRole(){localStorage.setItem(roleKey(),JSON.stringify(currentRole));updateRoleBadge();}
function rolePayload(){return currentRole.id==="default"?{}:currentRole.custom?{roleId:currentRole.id}:{rolePrompt:currentRole.prompt};}
function updateRoleBadge(){const b=document.getElementById("role-badge");if(b)b.textContent=currentRole.avatar+" "+currentRole.name;}
function roleUI(){
 if(document.getElementById("role-dialog"))return;
 const badge=document.createElement("button");badge.id="role-badge";badge.type="button";badge.className="model-picker";badge.style.marginLeft="8px";badge.onclick=openRoles;document.querySelector(".model-control").append(badge);updateRoleBadge();
 const panel=document.createElement("div");panel.id="role-dialog";panel.className="modal-backdrop";panel.hidden=true;
 panel.innerHTML='<section class="settings-sheet model-sheet" role="dialog" aria-modal="true" aria-label="Роли"><div class="sheet-heading"><h2>Агенты и роли</h2><button type="button" class="icon-button" id="role-close">×</button></div><p id="role-status" role="status"></p><div id="role-list" class="model-list"></div><button type="button" class="refresh-models" id="role-add">＋ Создать роль</button><form id="role-form" hidden><p><label>Название <input name="name" maxlength="80" required></label></p><p><label>Аватар (эмодзи) <input name="avatar" maxlength="16" value="🤖"></label></p><p><label>Инструкция роли <textarea name="prompt" maxlength="8000" rows="5" required></textarea></label></p><button type="submit">Сохранить</button> <button type="button" id="role-cancel">Отмена</button></form></section>';
 document.querySelector("#app-shell").append(panel);
 panel.querySelector("#role-close").onclick=()=>panel.hidden=true;
 panel.onclick=e=>{if(e.target===panel)panel.hidden=true;};
 panel.querySelector("#role-add").onclick=()=>editRole(null);
 panel.querySelector("#role-cancel").onclick=()=>panel.querySelector("#role-form").hidden=true;
 panel.querySelector("#role-form").onsubmit=async e=>{e.preventDefault();const f=e.currentTarget;const d=new FormData(f);const body={name:d.get("name"),avatar:d.get("avatar"),prompt:d.get("prompt")};try{await api(f.dataset.id?"/roles/"+f.dataset.id:"/roles",{method:"POST",body:JSON.stringify(body)});f.hidden=true;await loadRoles();}catch(err){document.querySelector("#role-status").textContent=err.message;}};
}
function editRole(role){const f=document.querySelector("#role-form");f.reset();f.dataset.id=role?.id||"";if(role){f.elements.name.value=role.name;f.elements.avatar.value=role.avatar;f.elements.prompt.value=role.prompt;}f.hidden=false;f.elements.name.focus();}
async function loadRoles(){
 const status=document.querySelector("#role-status");status.textContent="Загрузка…";
 try{const d=await api("/roles");customRoles=(d.roles||[]).map(r=>({...r,custom:true}));status.textContent="Выберите роль для текущего чата.";renderRoles();}
 catch(e){status.textContent=e.message;renderRoles();}
}
function renderRoles(){
 const list=document.querySelector("#role-list");list.replaceChildren();
 for(const role of [...presets,...customRoles]){
 const row=document.createElement("div");row.className="model-option";
 const b=document.createElement("button");b.type="button";b.textContent=role.avatar+" "+role.name+(currentRole.id===role.id?" ✓":"");b.onclick=async()=>{try{if(activeConversationId)await api("/conversations/"+activeConversationId+"/role",{method:"POST",body:JSON.stringify({roleId:role.id})});currentRole=role;saveRole();document.querySelector("#role-dialog").hidden=true;}catch(e){document.querySelector("#role-status").textContent=e.message;}};row.append(b);
 if(role.custom){const edit=document.createElement("button");edit.type="button";edit.textContent="✎";edit.title="Изменить";edit.onclick=()=>editRole(role);const del=document.createElement("button");del.type="button";del.textContent="×";del.title="Удалить";del.onclick=async()=>{if(!confirm("Удалить роль?"))return;try{await api("/roles/"+role.id,{method:"POST",body:JSON.stringify({delete:true})});if(currentRole.id===role.id){currentRole=presets[0];saveRole();}await loadRoles();}catch(e){document.querySelector("#role-status").textContent=e.message;}};row.append(edit,del);}
 list.append(row);
 }
}
function openRoles(){roleUI();const p=document.querySelector("#role-dialog");p.hidden=false;p.querySelector("#role-form").hidden=true;renderRoles();loadRoles();}

async function syncRole(){
 if(!activeConversationId)return;
 try{const d=await api("/conversations/"+activeConversationId+"/role");let role=presets.find(r=>r.id===d.roleId);
 if(!role){const list=await api("/roles");const found=(list.roles||[]).find(r=>r.id===d.roleId);if(found)role={...found,custom:true};}
 currentRole=role||presets[0];saveRole();
 }catch(e){console.warn("Role sync:",e.message);}
}
