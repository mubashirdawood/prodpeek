// level: "error" fails the run, "warn" does not.
export const SECRETS = [
  ["Anthropic API key", /(?<![A-Za-z0-9_-])sk-ant-[A-Za-z0-9_-]{20,200}/g],
  ["OpenAI API key", /(?<![A-Za-z0-9_-])sk-(?:proj-|svcacct-)?(?!ant-)[A-Za-z0-9_-]{32,200}/g],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/g],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/g],
  ["Stripe secret key", /\b[sr]k_live_[A-Za-z0-9]{20,}/g],
  ["Slack token", /\bxox[abprs]-[0-9]{8,}-[A-Za-z0-9-]{10,}/g],
  ["SendGrid key", /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}/g],
  ["Private key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\s*(?:\\n)?[A-Za-z0-9+/]{40}/g],
  ["Database URL with password", /\b(?:postgres(?:ql)?|mongodb(?:\+srv)?|mysql|rediss?):\/\/[^\s"'`:@/]{1,100}:[^\s"'`@/]{3,200}@[^\s"'`/]{1,200}/g],
];

const isServiceRole = (jwt) => {
  try { return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url")).role === "service_role"; }
  catch { return false; }
};

const hide = (s) => `${s.slice(0, 8)}…(${s.length} characters)`;

export function scanText(text, file) {
  const found = [];
  const add = (level, title, detail, fix) => found.push({ level, title, detail, file, fix });
  for (const [name, re] of SECRETS)
    for (const m of new Set(text.match(re) ?? []))
      add("error", `${name} is public`, hide(m), "Revoke this key now, then move the call to your server.");
  for (const m of new Set(text.match(/(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,500}\.eyJ[A-Za-z0-9_-]{10,4000}\.[A-Za-z0-9_-]{10,500}/g) ?? []))
    if (isServiceRole(m)) add("error", "Supabase service_role key is public", hide(m), "Rotate it. Browsers may only get the anon key.");
  const local = text.match(/https?:\/\/(?:localhost|127\.0\.0\.1):\d{2,5}[^\s"'`<>)\\]*/);
  if (local) add("warn", "Link to localhost", local[0].slice(0, 80), "Use your real address, or an environment variable.");
  // TODO and FIXME must be in capitals: "todo" is an ordinary word in many apps.
  const note = /\b(?:TODO|FIXME)\b/.exec(text) ?? /do not (?:ship|publish|commit)|lorem ipsum/i.exec(text);
  if (note) add("warn", "Leftover note or placeholder", text.slice(Math.max(0, note.index - 30), note.index + 50).replace(/\s+/g, " ").trim(), "Remove it: visitors can read it.");
  return found;
}

export function scanPage(html, file) {
  const found = [];
  const tags = html.match(/<(?:meta|link|html)\b[^>]*>/gi) ?? [];
  const attr = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))?.slice(1).find((v) => v !== undefined);
  const meta = (key) => attr(tags.find((t) => (attr(t, "property") ?? attr(t, "name"))?.toLowerCase() === key) ?? "", "content");
  const miss = (title, fix) => found.push({ level: "warn", title, detail: "", file, fix });
  if (!/<title[^>]*>\s*[^<\s]/i.test(html)) miss("No page title", "Add <title>.");
  if (!meta("description")) miss("No description", 'Add <meta name="description">.');
  if (!meta("viewport")) miss("No viewport tag", "Phones will show a zoomed-out page.");
  const image = meta("og:image");
  if (!image) miss("No link preview image", 'Add <meta property="og:image"> so shared links show a picture.');
  else if (!/^https?:\/\//i.test(image)) miss("Preview image address is not absolute", "Use a full https:// address in og:image.");
  if (!tags.some((t) => /icon/i.test(attr(t, "rel") ?? ""))) miss("No icon link", 'Add <link rel="icon">.');
  if (!tags.some((t) => /^<html/i.test(t) && attr(t, "lang"))) miss("No language set", 'Add <html lang="en">.');
  return { found, image };
}
