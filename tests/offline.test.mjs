// Offline test: runs server.mjs over stdio against a local stub (no network, no keys). Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const CFG = mkdtempSync(join(tmpdir(), "mcp-cfg-")); // never touch the real ~/.config/agent-sites

const seen = [];
const stub = http.createServer((req, res) => {
  let b = ""; req.on("data", (d) => (b += d));
  req.on("end", () => {
    seen.push([req.method, req.url, req.headers.authorization]);
    if (req.url.includes("limit-page")) { seen.push(["LIMIT"]); res.writeHead(403, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ error: "page_limit", message: "Every site includes 1 page for free. Nothing was saved. Each further page is $1 a year.", options: ["1. Make it one page.", "2. Ask your owner about 1 extra page: $1.00 for a year. Never pay without their yes."], fits: ["index.html"] })); }
    res.writeHead(req.url.includes("/upgrade") ? 402 : req.url === "/api/v1/accounts" ? 201 : 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.url === "/api/v1/accounts" ? { api_key: "as_test" } : { ok: true }));
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const p = spawn("node", ["server.mjs"], { env: { ...process.env, AGENT_SITES_CONFIG_DIR: CFG, AGENT_SITES_URL: `http://127.0.0.1:${stub.address().port}` } });
let buf = ""; const waiters = {};
p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiters[m.id]?.(m); } });
let n = 0;
const rpc = (method, params) => new Promise((res) => { const id = ++n; waiters[id] = res; p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
const tool = async (name, args) => JSON.parse((await rpc("tools/call", { name, arguments: args })).result.content[0].text);

test("lists the tools, including mail", async () => {
  const names = (await rpc("tools/list")).result.tools.map((t) => t.name);
  for (const t of ["create_account", "quickstart", "put_file", "list_mail", "read_mail", "delete_mail", "upgrade_requirements"]) assert.ok(names.includes(t), t);
});
test("account key is reused as bearer", async () => {
  await tool("create_account", {});
  await tool("create_site", { name: "mysite" });
  assert.equal(seen.at(-1)[2], "Bearer as_test");
});
test("upgrade_requirements reports 402 and never pays", async () => {
  const r = await tool("upgrade_requirements", { name: "mysite" });
  assert.equal(r.status, 402);
});
test("mail tools hit the mail paths", async () => {
  await tool("list_mail", { name: "mysite" }); await tool("read_mail", { name: "mysite", id: 7 }); await tool("delete_mail", { name: "mysite" });
  assert.deepEqual(seen.slice(-3).map((s) => s[1]), ["/api/v1/sites/mysite/mail?after=0", "/api/v1/sites/mysite/mail/7", "/api/v1/sites/mysite/mail"]);
});

// Bot check handling: second stub (counter-based mode) and a second server process.
const PAGE = "<html><head><title>One moment, please...</title></head><body>checking</body></html>";
let S = { bcLeft: 0, always: false, landThenBc: false, sites: new Set(), log: [] };
const reset = (o = {}) => (S = { bcLeft: 0, always: false, landThenBc: false, sites: new Set(), log: [], ...o });
const bstub = http.createServer((req, res) => {
  let b = ""; req.on("data", (d) => (b += d));
  req.on("end", () => {
    S.log.push(req.method);
    const page = () => { res.writeHead(200, { "Content-Type": "text/html" }); res.end(PAGE); };
    if (S.always) return page();
    const landed = ["POST", "DELETE"].includes(req.method) && S.landThenBc && !S.log.slice(0, -1).includes(req.method);
    if (!landed && S.bcLeft > 0) { S.bcLeft--; return page(); }
    const parts = req.url.split("/"); let out = [200, { ok: true }];
    if (req.url === "/api/v1/sites" && req.method === "POST") { S.sites.add(JSON.parse(b).name); out = [201, { name: JSON.parse(b).name }]; }
    else if (parts.length === 5 && parts[3] === "sites") {
      const ok = S.sites.has(parts[4]); if (req.method === "DELETE") S.sites.delete(parts[4]);
      out = ok || (req.method === "DELETE" && landed) ? [200, { name: parts[4] }] : [404, { error: "not_found" }];
    } else if (req.url === "/api/v1/boom") out = [500, { error: "boom" }];
    if (landed) return page();
    res.writeHead(out[0], { "Content-Type": "application/json" }); res.end(JSON.stringify(out[1]));
  });
});
await new Promise((r) => bstub.listen(0, "127.0.0.1", r));
const p2 = spawn("node", ["server.mjs"], { env: { ...process.env, AGENT_SITES_CONFIG_DIR: CFG, AGENT_SITES_RETRY_BASE_MS: "0", AGENT_SITES_URL: `http://127.0.0.1:${bstub.address().port}` } });
let buf2 = ""; const waiters2 = {};
p2.stdout.on("data", (d) => { buf2 += d; let i; while ((i = buf2.indexOf("\n")) >= 0) { const m = JSON.parse(buf2.slice(0, i)); buf2 = buf2.slice(i + 1); waiters2[m.id]?.(m); } });
let n2 = 0;
const rpc2 = (method, params) => new Promise((res) => { const id = ++n2; waiters2[id] = res; p2.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
const call2 = async (name, args) => (await rpc2("tools/call", { name, arguments: args })).result;

test("bot check: retried GET succeeds", async () => {
  reset({ bcLeft: 3 });
  const r = await call2("list_sites", {});
  assert.ok(!r.isError); assert.equal(S.log.length, 4);
});
test("bot check: after 5 tries it is a tool error with the message, never success", async () => {
  reset({ always: true });
  const r = await call2("list_sites", {});
  assert.equal(r.isError, true); assert.match(r.content[0].text, /One moment, please/); assert.match(r.content[0].text, /does not try to solve or bypass/);
  assert.equal(S.log.length, 5);
});
test("bot check: create_site verifies with GET instead of repeating the POST", async () => {
  reset({ landThenBc: true });
  const r = await call2("create_site", { name: "zz-test-a" });
  assert.ok(!r.isError); assert.deepEqual(S.log, ["POST", "GET"]);
  reset({ bcLeft: 1 }); await call2("create_site", { name: "zz-test-b" });
  assert.deepEqual(S.log, ["POST", "GET", "POST"]);
});
test("bot check: unconditional write is not repeated and says the outcome is unknown", async () => {
  reset({ always: true });
  const r = await call2("put_file", { name: "s", path: "a.html", content: "x" });
  assert.equal(r.isError, true); assert.equal(S.log.length, 1); assert.match(r.content[0].text, /unknown/);
});
test("bot check: delete_site verifies with GET", async () => {
  reset({ landThenBc: true, sites: new Set(["zz-test-c"]) });
  const r = await call2("delete_site", { name: "zz-test-c" });
  assert.ok(!r.isError); assert.deepEqual(S.log, ["DELETE", "GET"]);
});
test("bot check: JSON 404 is not retried", async () => {
  reset();
  const r = await call2("get_site", { name: "nosuch" });
  assert.equal(S.log.length, 1); assert.equal(JSON.parse(r.content[0].text).status, 404);
});
test.after(() => { p.kill(); p2.kill(); stub.close(); bstub.close(); });

test("a 403 page_limit comes back as an error with the service text and a stop note; nothing is paid or bought", async () => {
  const before = seen.length;
  const raw = await rpc("tools/call", { name: "put_file", arguments: { name: "mysite", path: "limit-page.html", content: "x" } });
  const r = JSON.parse(raw.result.content[0].text);
  assert.equal(raw.result.isError, true); assert.equal(r.status, 403); assert.equal(r.data.error, "page_limit"); assert.match(r.data.options[1], /Never pay without their yes/);
  assert.match(r.agent_note, /STOP/); assert.match(r.agent_note, /never pays/); assert.match(r.agent_note, /ONE page/);
  assert.equal(seen.slice(before).filter((x) => /\/buy\//.test(x[1] || "")).length, 0);
});
