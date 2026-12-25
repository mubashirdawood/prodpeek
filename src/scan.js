import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { scanText, scanPage } from "./rules.js";

const TEXT = /\.(?:m?js|cjs|css|html?|json|map|txt|xml|svg|webmanifest)$|(?:^|[\\/])\.env[^\\/]*$/i;
const MAX = 50 * 1024 * 1024;

async function walk(dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git" || e.name === "cache") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) await walk(p, out);
    else if (e.isFile()) out.push(p);
  }
  return out;
}

const exists = (p) => stat(p).then(() => true, () => false);

/** Folders that reach visitors. In a Next.js build only .next/static and the prerendered pages do. */
export async function targets(path) {
  for (const next of [join(path, ".next"), path]) {
    if (await exists(join(next, "static")) && await exists(join(next, "server"))) {
      const pages = (await walk(join(next, "server"))).filter((f) => /\.(?:html|rsc)$/.test(f));
      return { files: [...await walk(join(next, "static")), ...pages], root: next };
    }
  }
  for (const name of ["dist", "build", "out"])
    if (await exists(join(path, name))) return { files: await walk(join(path, name)), root: join(path, name) };
  if (await exists(join(path, "package.json"))) throw new Error("No build folder found. Build your project first, or pass the folder.");
  return { files: await walk(path), root: path };
}

export async function scanFolder(path) {
  const { files, root } = await targets(path);
  const found = [];
  let scanned = 0;
  for (const f of files) {
    if (!TEXT.test(f) && !f.endsWith(".rsc")) continue;
    const name = relative(root, f).replaceAll("\\", "/");
    if ((await stat(f)).size > MAX) { found.push({ level: "warn", title: "File too large to scan", detail: "", file: name, fix: "Check it by hand." }); continue; }
    const text = await readFile(f, "utf8");
    scanned++;
    if (/(?:^|\/)\.env/.test(name)) found.push({ level: "error", title: ".env file is inside the build", detail: "", file: name, fix: "Delete it from the output folder and rotate its keys." });
    if (name.endsWith(".map") && text.includes('"sourcesContent"')) found.push({ level: "warn", title: "Source map exposes your original code", detail: "", file: name, fix: "Turn off production source maps." });
    found.push(...scanText(text, name));
    if (/\.html?$/i.test(name) && /<head[\s>]/i.test(text) && !/(?:^|\/)_|404|500/.test(name)) found.push(...scanPage(text, name).found);
  }
  return { found, scanned };
}

async function get(url) {
  const ask = () => fetch(url, { signal: AbortSignal.timeout(15000), headers: { "user-agent": "prodpeek" } });
  // One retry, so a brief network hiccup is not reported as a broken file.
  const res = await ask().catch(ask);
  const text = Number(res.headers.get("content-length")) > MAX ? "" : await res.text();
  return { ok: res.ok, status: res.status, url: res.url, type: res.headers.get("content-type") ?? "", text };
}

/** Looks at one live page and the scripts it loads from the same site. */
export async function scanUrl(address) {
  const page = await get(address);
  if (!page.ok) throw new Error(`The page answered ${page.status}.`);
  const origin = new URL(page.url).origin;
  const { found, image } = scanPage(page.text, page.url);
  found.push(...scanText(page.text, page.url));
  const scripts = new Set();
  for (const m of page.text.matchAll(/(?:src|href)\s*=\s*["']([^"']+\.m?js(?:\?[^"']*)?)["']/gi)) {
    const u = new URL(m[1].replaceAll("&amp;", "&"), page.url);
    if (u.origin === origin) scripts.add(u.href);
  }
  let scanned = 1;
  for (const src of [...scripts].slice(0, 100)) {
    const js = await get(src).catch(() => null);
    const name = new URL(src).pathname;
    if (!js?.ok) { found.push({ level: "warn", title: "Script did not load", detail: "", file: name, fix: "Check the address." }); continue; }
    scanned++;
    found.push(...scanText(js.text, name));
    const map = js.text.match(/\/\/# sourceMappingURL=(?!data:)(\S+)\s*$/);
    if (map) {
      const m = await get(new URL(map[1], src).href).catch(() => null);
      if (m?.ok && m.text.includes('"sourcesContent"')) found.push({ level: "warn", title: "Source map exposes your original code", detail: "", file: name, fix: "Turn off production source maps." });
    }
  }
  if (image && /^https?:/i.test(image)) {
    const img = await get(image.replaceAll("&amp;", "&")).catch(() => null);
    if (!img?.ok || !img.type.startsWith("image/")) found.push({ level: "warn", title: "Preview image does not load", detail: image.slice(0, 80), file: page.url, fix: "Fix the og:image address." });
  }
  return { found, scanned };
}
