import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../worker/research-gateway.js", import.meta.url), "utf8");
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const { isAllowedReaderUrl, validateSearchRequest, validateReadRequest } = await import(moduleUrl);

test("Jina requires an exact operator-approved HTTPS hostname", () => {
  assert.equal(isAllowedReaderUrl("https://docs.example.com/page", ["docs.example.com"]), true);
  assert.equal(isAllowedReaderUrl("https://docs.example.com/page", []), false);
  assert.equal(isAllowedReaderUrl("https://sub.docs.example.com/page", ["docs.example.com"]), false);
  assert.equal(isAllowedReaderUrl("http://docs.example.com/page", ["docs.example.com"]), false);
  assert.equal(isAllowedReaderUrl("https://docs.example.com:8443/page", ["docs.example.com"]), false);
  assert.equal(isAllowedReaderUrl("https://user:pass@docs.example.com/page", ["docs.example.com"]), false);
});

test("Jina rejects local and private network destinations even if allowlisted", () => {
  for (const url of [
    "https://localhost/", "https://service.local/", "https://127.0.0.1/",
    "https://10.0.0.8/", "https://192.168.1.2/", "https://169.254.169.254/"
  ]) assert.equal(isAllowedReaderUrl(url, ["localhost", "service.local", "127.0.0.1", "10.0.0.8", "192.168.1.2", "169.254.169.254"]), false, url);
});

test("search validation enforces bounded supported inputs", () => {
  assert.equal(validateSearchRequest({ query: "agent architecture", limit: 5, category: "web", providers: ["exa"] }), true);
  assert.equal(validateSearchRequest({ query: "   " }), false);
  assert.equal(validateSearchRequest({ query: "x".repeat(1001) }), false);
  assert.equal(validateSearchRequest({ query: "valid", limit: 11 }), false);
  assert.equal(validateSearchRequest({ query: "valid", limit: 0 }), false);
  assert.equal(validateSearchRequest({ query: "valid", providers: ["unknown"] }), false);
  assert.equal(validateSearchRequest({ query: "valid", saveEvidence: "yes" }), false);
  assert.equal(validateSearchRequest(null), false);
});

test("read validation enforces bounded inputs", () => {
  assert.equal(validateReadRequest({ url: "https://docs.example.com/", maxCharacters: 12000 }), true);
  assert.equal(validateReadRequest({ url: "x".repeat(2049) }), false);
  assert.equal(validateReadRequest({ url: "https://docs.example.com/", maxCharacters: 12001 }), false);
  assert.equal(validateReadRequest({ url: "https://docs.example.com/", saveEvidence: 1 }), false);
  assert.equal(validateReadRequest({ url: 42 }), false);
});
