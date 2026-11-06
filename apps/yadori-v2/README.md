# `@lab/yadori-v2`

Yadori is a local desktop app for designing a van's wiring and plumbing. See [docs/architecture.md](docs/architecture.md), [docs/words.md](docs/words.md), [docs/packs.md](docs/packs.md) and [docs/agents.md](docs/agents.md).

```sh
pnpm --filter @lab/yadori-v2 ui:start:dev   # the real app in a plain browser, on port 1440
pnpm --filter @lab/yadori-v2 start:dev      # the desktop app
cargo run -p yadori-v2 -- check fixtures/sample-van.yadori --json
cargo run -p yadori-v2 -- --help                       # the CLI
```

Agents connect from the app's Agent menu, over the MCP server `yadori mcp`.
