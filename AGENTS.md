<!-- CODEGRAPH_START -->
## CodeGraph

Use CodeGraph when exploring or editing source code in this repository to save tokens and avoid repetitive grep/read loops. Skip it for non-code tasks (docs-only or planning).

- **On-demand init (first code task in a session/worktree):** If `.codegraph/codegraph.db` does not exist yet, initialize it once (`CODEGRAPH_TELEMETRY=0 codegraph init -y` if `codegraph` is on `PATH`, or `CODEGRAPH_TELEMETRY=0 npx -y @colbymchenry/codegraph init -y`). Indexing takes ~12s for this repo. If `.codegraph/codegraph.db` already exists, use it directly (or run `CODEGRAPH_TELEMETRY=0 codegraph sync -q` if stale).
- **MCP tool** (when available via `.mcp.json`): `codegraph_explore` returns matching symbols' verbatim line-numbered source plus call paths and blast radius in one call.
- **Shell fallback:** `codegraph explore "<symbol names or question>"` (or `npx -y @colbymchenry/codegraph explore "<query>"`) prints the same output.
<!-- CODEGRAPH_END -->
