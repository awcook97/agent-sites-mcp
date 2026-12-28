// Offline test: runs server.mjs over stdio against a local stub (no network, no keys). Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";

const seen = [];
const stub = http.createServer((req, res) => {
  let b = ""; req.on("data", (d) => (b += d));
  req.on("end", () => {
    seen.push([req.method, req.url, req.headers.authorization]);
    res.writeHead(req.url.includes("/upgrade") ? 402 : req.url === "/api/v1/accounts" ? 201 : 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.url === "/api/v1/accounts" ? { api_key: "as_test" } : { ok: true }));
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const p = spawn("node", ["server.mjs"], { env: { ...process.env, AGENT_SITES_URL: `http://127.0.0.1:${stub.address().port}` } });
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
test.after(() => { p.kill(); stub.close(); });
