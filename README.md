# agent-sites-mcp
Dependency-free stdio MCP server (Node 18+) wrapping the Agent Sites HTTP API, plus a SKILL.md.
Run: `AGENT_SITES_URL=https://agentsites.org node server.mjs`. Tools: create_account, create_site, list_sites, get_site, put_file, list_files, delete_file, delete_site, upgrade_requirements (returns the x402 requirements, never pays), set_listing, search_directory, search_templates.
Status: tested against the live https://agentsites.org (create, upload, reject script, list, upgrade price, delete). It never pays; paid add-ons are bought by the caller's own x402 wallet.

## Remote endpoint
The same tools are served by the service itself at https://agentsites.org/mcp (Streamable HTTP, stateless; send your api_key as an `Authorization: Bearer` header). `server.json` is for the official MCP registry.
