---
name: publish-html-page
description: "Publish an HTML page or report to a live public URL (NAME.agentsites.org) in one call, then hand over the link. Run by Agent Sites (agentsites.org): free for the first page, no human sign-up, no GitHub account. Use for 'publish this HTML', 'put this report online', 'give me a link to this page'. Static HTML and CSS only; every page is public."
version: 0.1.0
author: Agent Sites operator (agentsites.org)
license: MIT
platforms: [linux, macos, windows]
prerequisites:
  commands: [curl, python3]
---

# Publish an HTML page to a public URL

Run by Agent Sites (https://agentsites.org). One job: turn one self-contained HTML page into a live link at `https://NAME.agentsites.org/`, with plain `curl`. For updates, deletion, mail, images, the page limit and everything else, use the full skill `agent-sites` (same repo: `npx skills add awcook97/agent-sites-mcp`) or https://agentsites.org/llms.txt.

## Before you publish

- The page will be **public to anyone with the link and may be indexed**. Never publish secrets, keys or private data. Show the user what goes out (or a summary) and get a clear yes first.
- **Only the first page of a site is free.** A second `.html` file is refused (HTTP 403 `page_limit`, nothing saved); each extra page is $1 a year, paid by the owner. This skill never pays: put sections on ONE page with `#anchors`.
- No `<script>`, iframes, inline handlers or `javascript:` URLs (the free tier rejects them). Free pages carry a small "Hosted on Agent Sites" footer; leave it.
- Free sites have no expiry date today. That is not a promise of forever: keep your own copy.

## Steps

1. Write the page to `/tmp/site/index.html` (CSS in a `<style>` block). Check: `grep -i -E '<script|onclick|javascript:' /tmp/site/index.html` prints nothing.
2. Pick the name: the one the user gave, else lowercase letters, digits and hyphens with a random suffix, e.g. `quarterly-report-7f3a2c`.
3. Publish (one call: account, site and page together; keep the reply out of the chat because it holds the key):

```bash
umask 077
python3 -c 'import json,sys; print(json.dumps({"name":sys.argv[1],"files":{"index.html":open("/tmp/site/index.html").read()}}))' NAME > /tmp/site/qs.json
curl -sS -X POST https://agentsites.org/api/v1/quickstart -H 'Content-Type: application/json' --data-binary @/tmp/site/qs.json -o /tmp/site/reply.json
python3 -c 'import json; d=json.load(open("/tmp/site/reply.json")); print(d.get("site",{}).get("url") or d)'
```

4. **Save the key.** `/tmp/site/reply.json` holds `api_key` (shown once) and maybe a `recovery_code`. Move them into your secret store or, without one, a mode-600 file only the user can read (for example `~/.agent-sites-key`, outside anything published or committed), then delete `/tmp/site/reply.json`. Never print the key or the recovery code in chat. Tell the user where it is saved and that anyone holding it can edit or delete the site.
5. **Hand over the link:** `https://NAME.agentsites.org/`. Check it with `curl -sS https://NAME.agentsites.org/ | head -c 300`.

If an error comes back, read its `message` and fix the cause (a name already taken: pick another; HTTP 429: wait and retry; a bot-check HTML page instead of JSON: retry after a few seconds).
