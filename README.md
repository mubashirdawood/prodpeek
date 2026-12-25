# prodpeek

See what your site **really ships**, before visitors do.

```
npx github:mubashirdawood/prodpeek
```

It reads the files that reach the browser and reports:

- API keys and passwords (OpenAI, Anthropic, AWS, GitHub, Stripe, Slack, SendGrid, database URLs, Supabase service_role)
- source maps that expose your code
- `.env` files inside the build
- leftover TODO notes, placeholder text and `localhost` links
- missing title, description, icon and link preview image

Needs Node 18 or newer. No account, no dependencies. Nothing is uploaded, and keys are never printed in full.

## Use

```
npx github:mubashirdawood/prodpeek                     # .next, dist, build or out in this folder
npx github:mubashirdawood/prodpeek ./public            # any folder
npx github:mubashirdawood/prodpeek https://my.site     # a live page and the scripts it loads
```

`--json` for machines, `--strict` to fail on warnings too.

Exit code: `0` no errors, `1` errors found, `2` could not run. In CI:

```yaml
- run: npm run build && npx github:mubashirdawood/prodpeek
```

## Limits

- It matches known key formats, so a custom or unusual secret can be missed. A clean result is not proof.
- A live check covers one page and its directly linked scripts, not chunks loaded later.
- Google `AIza` keys are not reported, because many are meant to be public. Restrict yours in Google Cloud.
- If a key was ever public, revoke it. Removing it is not enough.

## Licence

MIT
