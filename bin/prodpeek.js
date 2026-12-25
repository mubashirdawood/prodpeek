#!/usr/bin/env node
import { scanFolder, scanUrl } from "../src/scan.js";

const args = process.argv.slice(2);
if (args.includes("-h") || args.includes("--help")) {
  console.log(`prodpeek: see what your site really ships

  npx github:mubashirdawood/prodpeek                 check the build folder here (.next, dist, build, out)
  npx github:mubashirdawood/prodpeek ./public        check a folder
  npx github:mubashirdawood/prodpeek https://my.site check a live page and its scripts

  --json     machine-readable output
  --strict   also fail on warnings`);
  process.exit(0);
}
const target = args.find((a) => !a.startsWith("-")) ?? ".";
try {
  const { found, scanned } = await (/^https?:\/\//i.test(target) ? scanUrl : scanFolder)(target);
  // The same problem in many files is reported once.
  const grouped = new Map();
  for (const f of found) {
    const key = `${f.level}|${f.title}|${f.level === "error" ? f.detail : ""}`;
    const g = grouped.get(key);
    if (g) g.files.add(f.file); else grouped.set(key, { ...f, files: new Set([f.file]) });
  }
  const list = [...grouped.values()].sort((a, b) => (a.level === b.level ? 0 : a.level === "error" ? -1 : 1));
  const errors = list.filter((f) => f.level === "error").length;
  const warnings = list.length - errors;
  if (args.includes("--json")) console.log(JSON.stringify({ scanned, errors, warnings, findings: list.map(({ file, files, ...f }) => ({ ...f, files: [...files] })) }, null, 2));
  else {
    for (const f of list) {
      console.log(`${f.level === "error" ? "✖" : "!"} ${f.title}${f.detail ? `: ${f.detail}` : ""}`);
      const [first, ...rest] = f.files;
      console.log(`  in ${first}${rest.length ? ` and ${rest.length} more` : ""}\n  fix: ${f.fix}\n`);
    }
    console.log(`${scanned} files checked: ${errors} errors, ${warnings} warnings`);
  }
  process.exitCode = errors || (args.includes("--strict") && warnings) ? 1 : 0;
} catch (e) {
  console.error(`prodpeek: ${e.message}`);
  process.exitCode = 2;
}
