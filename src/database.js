const DB_FILE = "webmobile-ai.sqlite";
const SQL_JS_VERSION = "1.13.0";
let SQL;
let db;
let fileHandle;

async function openDatabase() {
  if (!navigator.storage?.getDirectory) {
    throw new Error("Этот браузер не поддерживает файловое хранилище OPFS, необходимое для SQLite. Откройте приложение в актуальном Chrome.");
  }

  const root = await navigator.storage.getDirectory();
  fileHandle = await root.getFileHandle(DB_FILE, { create: true });
  const file = await fileHandle.getFile();
  const bytes = await file.arrayBuffer();

  const module = await import(`https://cdn.jsdelivr.net/npm/sql.js@${SQL_JS_VERSION}/+esm`);
  const initSqlJs = module.default;
  SQL = await initSqlJs({
    locateFile: (name) => `https://cdn.jsdelivr.net/npm/sql.js@${SQL_JS_VERSION}/dist/${name}`,
  });

  db = bytes.byteLength ? new SQL.Database(new Uint8Array(bytes)) : new SQL.Database();
  db.run(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL DEFAULT 'Новый чат',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK(role IN ('user', 'model')),
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_messages_conversation
      ON messages(conversation_id, id);
    CREATE INDEX IF NOT EXISTS idx_conversations_updated
      ON conversations(updated_at DESC);
  `);

  await persist();
  return db;
}

async function persist() {
  if (!db || !fileHandle) return;
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(db.export());
  } finally {
    await writable.close();
  }
}

function queryOne(sql, values = []) {
  const statement = db.prepare(sql);
  try {
    statement.bind(values);
    return statement.step() ? statement.getAsObject() : null;
  } finally {
    statement.free();
  }
}

function queryAll(sql, values = []) {
  const statement = db.prepare(sql);
  const rows = [];
  try {
    statement.bind(values);
    while (statement.step()) rows.push(statement.getAsObject());
    return rows;
  } finally {
    statement.free();
  }
}

async function getSetting(key) {
  return queryOne("SELECT value FROM settings WHERE key = ?", [key])?.value || "";
}

async function setSetting(key, value) {
  db.run(
    `INSERT INTO settings(key, value, updated_at) VALUES(?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
    [key, value],
  );
  await persist();
}

async function deleteSetting(key) {
  db.run("DELETE FROM settings WHERE key = ?", [key]);
  await persist();
}

async function createConversation(title = "Новый чат") {
  db.run("INSERT INTO conversations(title) VALUES(?)", [title]);
  const row = queryOne("SELECT last_insert_rowid() AS id");
  await persist();
  return Number(row.id);
}

async function getLatestConversation() {
  const row = queryOne("SELECT id FROM conversations ORDER BY updated_at DESC, id DESC LIMIT 1");
  return row ? Number(row.id) : createConversation();
}

async function loadMessages(conversationId) {
  return queryAll(
    "SELECT role, content AS text FROM messages WHERE conversation_id = ? ORDER BY id",
    [conversationId],
  );
}

async function addMessage(conversationId, role, content) {
  db.run(
    "INSERT INTO messages(conversation_id, role, content) VALUES(?, ?, ?)",
    [conversationId, role, content],
  );
  if (role === "user") {
    const title = content.replace(/\s+/g, " ").slice(0, 48) || "Новый чат";
    db.run(
      "UPDATE conversations SET title = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [title, conversationId],
    );
  } else {
    db.run(
      "UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [conversationId],
    );
  }
  await persist();
}

export {
  openDatabase,
  getSetting,
  setSetting,
  deleteSetting,
  createConversation,
  getLatestConversation,
  loadMessages,
  addMessage,
};
