import test from "node:test";
import assert from "node:assert/strict";
import { workspaceIntent, workspaceMailQuery, workspaceChatContext, limitGmailMessages } from "../worker/google-workspace.js";

test("ordinary chat never reads private workspace", async () => {
  const env = { get DB() { throw new Error("Unexpected database access"); } };
  for (const text of ["документация", "дисконт", "дискуссия", "почтовый индекс", "письменный ответ", "напиши email клиенту", "напиши письмо клиенту"]) {
    assert.deepEqual(workspaceIntent(text), {mail:false, drive:false}, text);
    assert.equal(await workspaceChatContext(env, "user", text), null, text);
  }
});
test("explicit requests only", async () => {
  assert.equal(workspaceIntent("проверь мою почту").mail, true);
  assert.equal(workspaceIntent("Покажи последние письма").mail, true);
  assert.equal(workspaceIntent("show my mail").mail, true);
  assert.equal(workspaceIntent("Покажи последние 10 писем из моего Gmail").mail, true);
  assert.equal(workspaceIntent("Покажи последние письма из Gmail").mail, true);
  assert.equal(workspaceIntent("show me how to configure inbox notifications").mail, false);
  assert.equal(workspaceIntent("check inbox notifications").mail, false);
  assert.equal(workspaceIntent("list ideas for an email subject").mail, false);
  assert.equal(workspaceIntent("напиши письмо клиенту").mail, false);
  assert.equal(workspaceIntent("как настроить уведомления Gmail").mail, false);
  assert.equal(workspaceMailQuery("Покажи последние 10 писем из моего Gmail"), "in:inbox");
  assert.equal(workspaceIntent("найди письмо from:alice@example.com").mail, true);
  assert.equal(workspaceIntent("покажи мои документы на Google Drive").drive, true);
  assert.equal(workspaceIntent("show my files on Google Drive").drive, true);
  assert.equal(workspaceMailQuery("найди письмо from:alice@example.com"), "from:alice@example.com");
  assert.equal(workspaceMailQuery("найди письмо про договор"), null);
  assert.equal(workspaceMailQuery("проверь мою почту"), "in:inbox");
  const listed = Array.from({length: 25}, (_, id) => ({id: String(id)}));
  assert.deepEqual(limitGmailMessages(listed), listed.slice(0, 10));
  assert.equal(limitGmailMessages(null).length, 0);
});
test("workspace data is not included in system instruction", async () => {
  const {readFile} = await import("node:fs/promises");
  const source = await readFile(new URL("../worker.js", import.meta.url), "utf8");
  assert.ok(!source.includes("[rolePrompt,workspaceContext]"));
  assert.ok(source.includes("last.parts.push"));
});
