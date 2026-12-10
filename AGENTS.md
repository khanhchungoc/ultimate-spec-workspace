<!-- CODEGRAPH_START -->
## CodeGraph

Use CodeGraph only when a task requires exploring or editing source code in this repository. Skip CodeGraph for non-code tasks (docs, planning, or reviews) so startup stays fast.

- **On-demand init (first code task in a session or worktree):** If `.codegraph/codegraph.db` does not exist yet, initialize it once (`CODEGRAPH_TELEMETRY=0 codegraph init -y --local-only` if `codegraph` is on `PATH`, or `CODEGRAPH_TELEMETRY=0 npx -y @colbymchenry/codegraph init -y --local-only`). Indexing takes about 12 seconds for this repo. If `.codegraph/codegraph.db` already exists, use it directly or run `CODEGRAPH_TELEMETRY=0 codegraph sync -q` if it is stale.
- **MCP tool (when available via `.mcp.json`):** Use `codegraph_explore` to get verbatim line-numbered source, call paths, and blast radius in one call.
- **Shell fallback:** Run `codegraph explore "<symbol names or question>"` (or `npx -y @colbymchenry/codegraph explore "<query>"`) to print the same output.
<!-- CODEGRAPH_END -->
