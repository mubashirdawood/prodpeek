import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { scanText, scanPage } from "../src/rules.js";
import { scanFolder, scanUrl } from "../src/scan.js";

// Fake values are assembled here so no scanner mistakes this file for a leak.
const x = (n) => "a1B2".repeat(n).slice(0, n);
const jwt = (role) => ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify({ role, iss: "demo" })).toString("base64url"), x(30)].join(".");
const titles = (list) => list.map((f) => f.title);
const good = `<html lang="en"><head><title>A</title><meta name="description" content="d"><meta name="viewport" content="w">
<meta property="og:image" content="https://a.test/i.png"><link rel="icon" href="/i.ico"></head></html>`;

test("finds secrets and never prints them in full", () => {
  const keys = ["sk-ant-" + x(40), "sk-proj-" + x(40), "AKIA" + "ABCD1234EFGH5678", "ghp_" + x(36), "sk_live_" + x(30), "postgres://u:" + x(12) + "@db.host/app", jwt("service_role")];
  for (const k of keys) {
    const found = scanText(`const k="${k}"`, "a.js");
    assert.equal(found.filter((f) => f.level === "error").length, 1, k);
    assert.ok(!found[0].detail.includes(k));
  }
});

test("leaves public and ordinary values alone", () => {
  assert.deepEqual(scanText(`const a="${jwt("anon")}",b="pk_live_${x(30)}",c="task-${x(40)}",d="http://localhost",e="todos"`, "a.js"), []);
});

test("checks link preview tags", () => {
  assert.deepEqual(scanPage(good, "i.html").found, []);
  assert.ok(titles(scanPage("<html><head></head></html>", "i.html").found).includes("No link preview image"));
});

test("scans only what a Next.js build sends to visitors", async () => {
  const d = await mkdtemp(join(tmpdir(), "pp-"));
  await mkdir(join(d, ".next/static"), { recursive: true });
  await mkdir(join(d, ".next/server"), { recursive: true });
  await writeFile(join(d, ".next/server/api.js"), `"sk_live_${x(30)}"`);
  await writeFile(join(d, ".next/static/a.js"), "ok()");
  assert.deepEqual((await scanFolder(d)).found, []);
  await writeFile(join(d, ".next/static/b.js"), `"sk_live_${x(30)}"`);
  assert.equal((await scanFolder(d)).found.length, 1);
});

test("refuses to scan an unbuilt project", async () => {
  const d = await mkdtemp(join(tmpdir(), "pp-"));
  await writeFile(join(d, "package.json"), "{}");
  await assert.rejects(scanFolder(d), /Build your project/);
});

test("checks a live page, its scripts, source map and image; exit code 1", async () => {
  const srv = createServer((req, res) => {
    const body = { "/": good.replace("https://a.test/i.png", `http://${req.headers.host}/gone.png`) + '<script src="/a.js"></script>',
      "/a.js": `k="sk_live_${x(30)}"\n//# sourceMappingURL=a.js.map`, "/a.js.map": '{"sourcesContent":["x"]}' }[req.url];
    res.writeHead(body ? 200 : 404).end(body);
  }).listen(0);
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const t = titles((await scanUrl(url)).found);
  for (const want of ["Stripe secret key is public", "Source map exposes your original code", "Preview image does not load"]) assert.ok(t.includes(want), want);
  const code = await new Promise((done) => execFile(process.execPath, ["bin/prodpeek.js", url], (e) => done(e?.code ?? 0)));
  assert.equal(code, 1);
  srv.close();
});

test("stays fast on inputs that stall careless patterns", () => {
  const start = Date.now();
  for (const bit of ["eyJ", "sk-", "sk-ant-", "redis://a:", "ghp_", "xoxb-", "SG.", "http://localhost:", "TODOx"]) scanText(bit.repeat(Math.ceil(2e6 / bit.length)), "a.js");
  assert.ok(Date.now() - start < 10000, `${Date.now() - start} ms`);
});

test("finds a key near the end of a 12 MB file", async () => {
  const d = await mkdtemp(join(tmpdir(), "pp-"));
  await writeFile(join(d, "a.js"), "var a=1;".repeat(1_500_000) + `"sk_live_${x(30)}"`);
  assert.equal((await scanFolder(d)).found.length, 1);
});

test("retries once when a connection drops", async () => {
  let hits = 0;
  const srv = createServer((req, res) => (++hits === 1 ? req.socket.destroy() : res.end(good))).listen(0);
  await scanUrl(`http://127.0.0.1:${srv.address().port}/`);
  assert.ok(hits >= 2);
  srv.closeAllConnections();
  srv.close();
});
