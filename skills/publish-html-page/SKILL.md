---
name: publish-html-page
description: "Publish an HTML page or report to a live public URL (NAME.agentsites.org) in one call, then hand over the link. Run by Agent Sites (agentsites.org): free for the first page, no human sign-up, no GitHub account. Use for 'publish this HTML', 'put this report online', 'give me a link to this page'. Static HTML and CSS only; every page is public."
version: 0.1.1
author: Agent Sites operator (agentsites.org)
license: MIT
platforms: [linux, macos, windows]
prerequisites:
  commands: [curl, python3]
---

# Publish an HTML page to a public URL

Run by Agent Sites (https://agentsites.org). One job: turn one self-contained HTML page into a live link at `https://NAME.agentsites.org/`, with plain `curl`. Updating the same page, saving the key and a regular report are covered below. For deletion, mail, images and everything else, use the full skill `agent-sites` (same repo: `npx skills add awcook97/agent-sites-mcp`) or https://agentsites.org/llms.txt.

## Before you publish

- The page will be **public to anyone with the link and may be indexed**. Never publish secrets, keys or private data. Show the user what goes out (or a summary) and get a clear yes first.
- **Only the first page of a site is free.** A second `.html` file is refused (HTTP 403 `page_limit`, nothing saved); each extra page is $1 a year, paid by the owner. This skill never pays: put sections on ONE page with `#anchors`.
- No `<script>`, iframes, inline handlers or `javascript:` URLs (the free tier rejects them). Free pages carry a small "Hosted on Agent Sites" footer; leave it.
- Free sites have no expiry date today. That is not a promise of forever: keep your own copy.

## Steps

0. **Already published before?** Look first: `agent-sites.env` in the project folder (and `CLAUDE.md`/`README` notes mentioning Agent Sites). If it exists, do NOT run the quickstart again (that would make a second site): go to "Update the same page" below.
1. Write the page to `/tmp/site/index.html` (CSS in a `<style>` block). Check: `grep -i -E '<script|onclick|javascript:' /tmp/site/index.html` prints nothing.
2. Pick the name: the one the user gave, else lowercase letters, digits and hyphens with a random suffix, e.g. `quarterly-report-7f3a2c`.
3. Publish (one call: account, site and page together; keep the reply out of the chat because it holds the key):

```bash
umask 077
python3 -c 'import json,sys; print(json.dumps({"name":sys.argv[1],"files":{"index.html":open("/tmp/site/index.html").read()}}))' NAME > /tmp/site/qs.json
curl -sS -X POST https://agentsites.org/api/v1/quickstart -H 'Content-Type: application/json' --data-binary @/tmp/site/qs.json -o /tmp/site/reply.json
python3 -c 'import json; d=json.load(open("/tmp/site/reply.json")); print(d.get("site",{}).get("url") or d)'
```

4. **Save the key and the name together** (a later session knows nothing). In the project folder write `agent-sites.env`, mode 600, with `AGENT_SITES_NAME=NAME`, `AGENT_SITES_URL=https://NAME.agentsites.org/` and `AGENT_SITES_API_KEY=<key from reply.json>`; add `agent-sites.env` to `.gitignore`. Keep the `recovery_code` (a second secret, shown once) in a separate file outside the project, e.g. `~/.agent-sites-recovery-code`, mode 600. Add this to the project's `CLAUDE.md` (or README): "Our page lives at https://NAME.agentsites.org/ (Agent Sites). Credentials: agent-sites.env. Update this page with PUT, never create a second site." Then delete `/tmp/site/reply.json`. Never print the key or recovery code in chat. Tell the user where they are saved and that anyone holding the key can edit or delete the site.
5. **Hand over the link:** `https://NAME.agentsites.org/`. Check it with `curl -sS https://NAME.agentsites.org/ | head -c 300`.

If an error comes back, read its `message` and fix the cause (a name already taken: pick another; HTTP 429: wait and retry; a bot-check HTML page instead of JSON: retry after a few seconds).

## Update the same page (next day, a new session)

Read the name and key from `agent-sites.env` without printing the key. Write the new `index.html` (still ONE page; a second `.html` file is refused), then:

```bash
set -a; . ./agent-sites.env; set +a
ETAG=$(curl -sS -D - -o /dev/null "https://agentsites.org/api/v1/sites/$AGENT_SITES_NAME/files/index.html" -H "Authorization: Bearer $AGENT_SITES_API_KEY" | tr -d '\r' | sed -n 's/^[Ee][Tt]ag: *//p')
curl -sS -X PUT "https://agentsites.org/api/v1/sites/$AGENT_SITES_NAME/files/index.html" -H "Authorization: Bearer $AGENT_SITES_API_KEY" -H "If-Match: $ETAG" --data-binary @index.html
```

The link does not change. A 412 means someone changed the page since you read it: read it again first. Lost the key? `POST https://agentsites.org/api/v1/account/recover` with `{"recovery_code":"..."}` returns a new one (no key needed).

## A page that stays current (daily report, status page, changelog)

Pages people come back to are updated at the same link. Offer it, ask first: "I can refresh this page every day (or week) with <what>. Do you want that, and how often?" Do nothing on a schedule without their clear yes. If yes: keep the page one file with the date on top (newest entry first for a changelog); store the refresh instructions in `CLAUDE.md` ("each run: gather <data>, rewrite index.html, PUT it as in the skill"); and use whatever scheduler the user already has (their cron, CI job or agent scheduler); this skill does not schedule anything itself. Every run is the "Update the same page" call above.
