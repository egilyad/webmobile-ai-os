import { useRef, useState } from "react";
import { GoogleGenAI } from "@google/genai";
import { ArrowUp, Bot, KeyRound, MessageCircle, Plus, Settings2, ShieldCheck, Trash2, X } from "lucide-react";

type ChatMessage = { role: "user" | "model"; text: string };
const KEY_STORAGE = "webmobile-ai-gemini-key";
const MODEL = "gemini-2.5-flash";

export default function App() {
  const [apiKey, setApiKey] = useState(() => localStorage.getItem(KEY_STORAGE) ?? "");
  const [keyDraft, setKeyDraft] = useState(apiKey);
  const [showSettings, setShowSettings] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  function saveKey() {
    const next = keyDraft.trim();
    if (next) localStorage.setItem(KEY_STORAGE, next);
    else localStorage.removeItem(KEY_STORAGE);
    setApiKey(next);
    setKeyDraft(next);
    setShowSettings(false);
    setError("");
  }

  function removeKey() {
    localStorage.removeItem(KEY_STORAGE);
    setApiKey("");
    setKeyDraft("");
    setMessages([]);
    setError("");
  }

  async function sendMessage() {
    const text = prompt.trim();
    if (!text || busy) return;
    if (!apiKey) {
      setError("Сначала добавьте Gemini API key в настройках.");
      setShowSettings(true);
      return;
    }

    const nextMessages: ChatMessage[] = [...messages, { role: "user", text }];
    setMessages(nextMessages);
    setPrompt("");
    setError("");
    setBusy(true);

    try {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: nextMessages.map((message) => ({
          role: message.role,
          parts: [{ text: message.text }],
        })),
      });
      const answer = response.text?.trim() || "Модель вернула пустой ответ.";
      setMessages([...nextMessages, { role: "model", text: answer }]);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Не удалось получить ответ.";
      setError(message);
      setMessages(messages);
      setPrompt(text);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function startNewChat() {
    setMessages([]);
    setError("");
    setPrompt("");
    inputRef.current?.focus();
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><Bot size={21} strokeWidth={2.1} /></div>
          <div><strong>WebMobile AI</strong><span>Личный AI-чат</span></div>
        </div>
        <div className="top-actions">
          <button className="icon-button" onClick={startNewChat} aria-label="Новый чат" title="Новый чат"><Plus size={20} /></button>
          <button className="icon-button" onClick={() => { setKeyDraft(apiKey); setShowSettings(true); }} aria-label="Настройки" title="Настройки"><Settings2 size={20} /></button>
        </div>
      </header>

      <section className="chat-area" aria-live="polite">
        {messages.length === 0 ? (
          <div className="welcome">
            <div className="welcome-icon"><MessageCircle size={27} /></div>
            <p className="eyebrow">ВАШЕ ПРОСТРАНСТВО ДЛЯ ИДЕЙ</p>
            <h1>С чего начнём?</h1>
            <p className="welcome-copy">Задайте вопрос, придумайте что-нибудь новое или просто начните разговор.</p>
            {!apiKey && <button className="setup-link" onClick={() => setShowSettings(true)}><KeyRound size={16} /> Подключить Google Gemini</button>}
            <div className="suggestions">
              {["Объясни сложную тему простыми словами", "Помоги придумать идею проекта", "Составь план на сегодня"].map((item) => (
                <button key={item} onClick={() => { setPrompt(item); inputRef.current?.focus(); }}>{item}<span>↗</span></button>
              ))}
            </div>
          </div>
        ) : (
          <div className="messages">
            {messages.map((message, index) => (
              <article className={`message ${message.role === "user" ? "user-message" : "assistant-message"}`} key={index}>
                {message.role === "model" && <div className="assistant-avatar"><Bot size={16} /></div>}
                <div className="message-bubble">{message.text}</div>
              </article>
            ))}
            {busy && <div className="message assistant-message"><div className="assistant-avatar"><Bot size={16} /></div><div className="message-bubble typing"><i></i><i></i><i></i><span>Gemini думает…</span></div></div>}
          </div>
        )}
      </section>

      {error && <div className="error-banner" role="alert">{error}</div>}

      <footer className="composer-wrap">
        <div className="composer">
          <textarea
            ref={inputRef}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }}
            placeholder="Напишите сообщение…"
            rows={1}
            aria-label="Сообщение"
          />
          <button className="send-button" onClick={() => void sendMessage()} disabled={!prompt.trim() || busy} aria-label="Отправить сообщение"><ArrowUp size={21} /></button>
        </div>
        <div className="composer-caption"><span><ShieldCheck size={13} /> Запросы отправляются напрямую в Google Gemini</span><span>Enter — отправить</span></div>
      </footer>

      {showSettings && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowSettings(false); }}>
          <section className="settings-sheet" role="dialog" aria-modal="true" aria-labelledby="settings-title">
            <div className="sheet-handle" />
            <div className="sheet-heading"><div><p className="eyebrow">ПОДКЛЮЧЕНИЕ</p><h2 id="settings-title">Настройки Gemini</h2></div><button className="icon-button" onClick={() => setShowSettings(false)} aria-label="Закрыть"><X size={20} /></button></div>
            <label className="field-label" htmlFor="api-key">Google Gemini API key</label>
            <input id="api-key" className="key-input" type="password" autoComplete="off" spellCheck={false} placeholder="Вставьте ваш API key" value={keyDraft} onChange={(event) => setKeyDraft(event.target.value)} />
            <p className="privacy-note"><ShieldCheck size={16} /> Ключ сохраняется только в локальном хранилище этого браузера и используется для прямых запросов к Google. Он не отправляется на сервер этого приложения. На общем или чужом устройстве не сохраняйте ключ.</p>
            <button className="primary-button" onClick={saveKey}>Сохранить ключ</button>
            {apiKey && <button className="remove-button" onClick={removeKey}><Trash2 size={16} /> Удалить сохранённый ключ</button>}
            <p className="model-note">Модель: {MODEL}</p>
          </section>
        </div>
      )}
    </main>
  );
}
