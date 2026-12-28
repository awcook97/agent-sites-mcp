// Key handling and conditional writes of the stdio server, against a local stub (no network). Never touches the real config folder.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const seen = [];
const stub = http.createServer((req, res) => {
  let b = ""; req.on("data", (d) => (b += d));
  req.on("end", () => {
    seen.push({ m: req.method, u: req.url, auth: req.headers.authorization, im: req.headers["if-match"], inm: req.headers["if-none-match"], b });
    const j = (c, o) => { res.writeHead(c, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.url === "/api/v1/quickstart") return j(201, { api_key: "as_SECRETKEY1", recovery_code: "rc_SECRETCODE1", url: "https://x.agentsites.org/", site: { name: "my-site", update_url: "https://x/api/v1/sites/my-site/files/index.html" }, next: ["PUT /api/v1/sites/my-site/files/index.html ..."], recovery_note: "POST /api/v1/account/recover ..." });
    if (req.url === "/api/v1/account/key/rotate") return j(200, { api_key: "as_ROTATEDKEY", state: "pending", recovery_code: "rc_ROTATEDCODE" });
    if (req.url === "/api/v1/account/recover") return j(200, { api_key: "as_RECOVEREDKEY", state: "pending", recovery_code: "rc_NEWCODE2", got: JSON.parse(b || "{}").recovery_code });
    j(200, { ok: true });
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const URL_ = `http://127.0.0.1:${stub.address().port}`;
function server(env) {
  const p = spawn("node", ["server.mjs"], { env: { ...process.env, AGENT_SITES_API_KEY: "", AGENT_SITES_URL: URL_, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  let buf = "", err = ""; const w = {}; let n = 0;
  p.stderr.on("data", (d) => (err += d));
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); w[m.id]?.(m); } });
  const tool = (name, args) => new Promise((res) => { const id = ++n; w[id] = (m) => res({ text: m.result.content[0].text, json: (() => { try { return JSON.parse(m.result.content[0].text); } catch { return null; } })() }); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }) + "\n"); });
  return { p, tool, err: () => err };
}

test("quickstart saves the key to a mode 600 file, hides it from the reply and logs, and a restart reuses it", async () => {
  const cfg = mkdtempSync(join(tmpdir(), "mcp-cfg-"));
  const s1 = server({ AGENT_SITES_CONFIG_DIR: cfg });
  const r = await s1.tool("quickstart", { name: "my-site", files: { "index.html": "x" }, recovery: true });
  assert.ok(!r.text.includes("SECRETKEY1") && !r.text.includes("SECRETCODE1"), "key or recovery code leaked into the reply");
  assert.match(r.json.data.api_key, new RegExp("saved in " + cfg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.equal(readFileSync(join(cfg, "key"), "utf8").trim(), "as_SECRETKEY1");
  assert.equal(statSync(join(cfg, "key")).mode & 0o777, 0o600);
  assert.equal(statSync(join(cfg, "recovery-code")).mode & 0o777, 0o600);
  assert.ok(!s1.err().includes("SECRET"));
  assert.equal(seen.at(-1).b.includes('"recovery":true'), true);
  await s1.tool("list_sites", {}); assert.equal(seen.at(-1).auth, "Bearer as_SECRETKEY1");
  s1.p.kill();
  const s2 = server({ AGENT_SITES_CONFIG_DIR: cfg });
  await s2.tool("list_sites", {}); assert.equal(seen.at(-1).auth, "Bearer as_SECRETKEY1", "key not reloaded after restart");
  s2.p.kill();
});
test("the environment variable wins over the file, and then no key file is written", async () => {
  const cfg = mkdtempSync(join(tmpdir(), "mcp-cfg-")); writeFileSync(join(cfg, "key"), "as_FILEKEY\n");
  const s = server({ AGENT_SITES_CONFIG_DIR: cfg, AGENT_SITES_API_KEY: "as_ENVKEY" });
  await s.tool("list_sites", {}); assert.equal(seen.at(-1).auth, "Bearer as_ENVKEY");
  const r = await s.tool("quickstart", { name: "other-site", files: { "index.html": "x" } });
  assert.equal(readFileSync(join(cfg, "key"), "utf8").trim(), "as_FILEKEY");
  assert.ok(r.text.includes("as_SECRETKEY1"), "with the env var set the new key must stay in the reply (nothing saved)");
  s.p.kill();
});
test("a different saved key is never overwritten", async () => {
  const cfg = mkdtempSync(join(tmpdir(), "mcp-cfg-")); writeFileSync(join(cfg, "key"), "as_OLDKEY\n");
  const s = server({ AGENT_SITES_CONFIG_DIR: cfg });
  const r = await s.tool("quickstart", { name: "third-site", files: { "index.html": "x" } });
  assert.equal(readFileSync(join(cfg, "key"), "utf8").trim(), "as_OLDKEY");
  const extra = readdirSync(cfg).filter((f) => f.startsWith("key-third-site-")); assert.equal(extra.length, 1);
  assert.equal(readFileSync(join(cfg, extra[0]), "utf8").trim(), "as_SECRETKEY1");
  assert.ok(!r.text.includes("as_SECRETKEY1")); s.p.kill();
});
test("put_file sends If-Match / If-None-Match (quotes added when missing) and get_file passes If-None-Match", async () => {
  const s = server({ AGENT_SITES_CONFIG_DIR: mkdtempSync(join(tmpdir(), "mcp-cfg-")), AGENT_SITES_API_KEY: "k" });
  await s.tool("put_file", { name: "my-site", path: "a/b.html", content: "x", if_match: "abc123" });
  assert.equal(seen.at(-1).im, '"abc123"'); assert.equal(seen.at(-1).u, "/api/v1/sites/my-site/files/a/b.html");
  await s.tool("put_file", { name: "my-site", path: "a.html", content: "x", if_match: '"abc123"' }); assert.equal(seen.at(-1).im, '"abc123"');
  await s.tool("put_file", { name: "my-site", path: "a.html", content: "x", if_none_match: "*" }); assert.equal(seen.at(-1).inm, "*");
  await s.tool("put_file", { name: "my-site", path: "a.html", content: "x" }); assert.equal(seen.at(-1).im, undefined);
  await s.tool("get_file", { name: "my-site", path: "a.html", if_none_match: "abc" }); assert.equal(seen.at(-1).m, "GET"); assert.equal(seen.at(-1).inm, '"abc"');
  s.p.kill();
});
test("payout and paywall tools hit the REST paths", async () => {
  const s = server({ AGENT_SITES_CONFIG_DIR: mkdtempSync(join(tmpdir(), "mcp-cfg-")), AGENT_SITES_API_KEY: "k" });
  await s.tool("set_payout_address", { address: "0xabc" }); await s.tool("get_payout_address", {});
  await s.tool("set_paywall", { name: "my-site", pages: { "/p/": "0.05" }, hours: 12 }); await s.tool("get_paywall", { name: "my-site" }); await s.tool("remove_paywall", { name: "my-site" });
  assert.deepEqual(seen.slice(-5).map((x) => x.m + " " + x.u), ["PUT /api/v1/account", "GET /api/v1/account", "PUT /api/v1/sites/my-site/paywall", "GET /api/v1/sites/my-site/paywall", "DELETE /api/v1/sites/my-site/paywall"]);
  assert.deepEqual(JSON.parse(seen.at(-3).b), { pages: { "/p/": "0.05" }, hours: 12 });
  s.p.kill();
});

test("quickstart hints name tools, not raw HTTP", async () => {
  const cfg = mkdtempSync(join(tmpdir(), "mcp-cfg-")); const s = server({ AGENT_SITES_CONFIG_DIR: cfg });
  const r = await s.tool("quickstart", { name: "my-site", files: { "index.html": "x" } });
  assert.ok(r.json.data.next.every((x) => !/\/api\/v1\//.test(x)) && r.json.data.next[0].startsWith("Change a file: put_file"));
  assert.equal(r.json.data.site.update_url, undefined); s.p.kill();
});
test("rotate_key and recover_account: new key and code go to files only, old key kept, first call activates", async () => {
  const cfg = mkdtempSync(join(tmpdir(), "mcp-cfg-")); writeFileSync(join(cfg, "key"), "as_OLDKEY\n", { mode: 0o600 });
  const s = server({ AGENT_SITES_CONFIG_DIR: cfg });
  const r = await s.tool("rotate_key", {});
  assert.ok(!r.text.includes("ROTATEDKEY") && !r.text.includes("ROTATEDCODE"), "secret in the reply");
  assert.equal(r.json.data.activated, true);
  assert.equal(readFileSync(join(cfg, "key"), "utf8").trim(), "as_ROTATEDKEY"); assert.equal(statSync(join(cfg, "key")).mode & 0o777, 0o600);
  const prev = readdirSync(cfg).filter((f) => f.startsWith("key-previous-")); assert.equal(prev.length, 1); assert.equal(readFileSync(join(cfg, prev[0]), "utf8").trim(), "as_OLDKEY");
  assert.equal(seen.at(-1).u, "/api/v1/sites"); assert.equal(seen.at(-1).auth, "Bearer as_ROTATEDKEY");
  assert.equal(readFileSync(join(cfg, "recovery-code"), "utf8").trim(), "rc_ROTATEDCODE");
  const q = await s.tool("recover_account", {});
  assert.ok(!q.text.includes("RECOVEREDKEY") && !q.text.includes("NEWCODE2"), "secret in the reply");
  const rec = seen.filter((x) => x.u === "/api/v1/account/recover").at(-1); assert.equal(JSON.parse(rec.b).recovery_code, "rc_ROTATEDCODE"); assert.equal(rec.auth, undefined);
  assert.equal(readFileSync(join(cfg, "key"), "utf8").trim(), "as_RECOVEREDKEY");
  assert.ok(!s.err().includes("KEY") && !s.err().includes("CODE"));
  s.p.kill();
  const s2 = server({ AGENT_SITES_CONFIG_DIR: mkdtempSync(join(tmpdir(), "mcp-cfg-")) });
  const n = await s2.tool("recover_account", {}); assert.equal(n.json.data.error, "no_recovery_code"); s2.p.kill();
});

after(() => { stub.closeAllConnections?.(); stub.close(); });
