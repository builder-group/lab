# `@lab/yadori-v2`

Yadori is a local desktop app for designing a van's wiring and plumbing. See [docs/architecture.md](docs/architecture.md), [docs/words.md](docs/words.md), [docs/packs.md](docs/packs.md), [docs/checks.md](docs/checks.md) and [docs/agents.md](docs/agents.md).

## Run it

```sh
pnpm install --frozen-lockfile                 # from the repository root
pnpm --filter @lab/yadori-v2 ui:start:dev      # the real app in a plain browser, on port 1440
pnpm --filter @lab/yadori-v2 start:dev         # the desktop app
```

A new project starts empty: press `+` or `A` to add a part, drag one in from the Catalog, or choose "Start from an example", which only a blank project offers. The browser keeps a saved project in local storage, and Cmd+S and Cmd+O save and reopen it. The desktop app uses real files.

## The CLI

```sh
cargo run -p yadori-v2 -- check fixtures/example-van.yadori --json
cargo run -p yadori-v2 -- --help
```

Agents connect from the app's Agent menu, over the MCP server `yadori mcp`.

## Check it

```sh
pnpm --filter @lab/yadori-v2 typecheck
pnpm --filter @lab/yadori-v2 lint
pnpm --filter @lab/yadori-v2 test
pnpm --filter @lab/yadori-v2 test:rust
pnpm --filter @lab/yadori-v2 bindings:check
pnpm --filter @lab/yadori-v2 test:e2e          # YADORI_E2E_PORT picks the port
```

The tests in `e2e/` drive the real app in Chrome, with the real core and the bundled packs. `crates/core/tests/packs` holds the small packs the Rust tests use; they never ship. [crates/core/tests/README.md](crates/core/tests/README.md) describes the accuracy suites.

## A debug bundle

```sh
pnpm --filter @lab/yadori-v2 exec tauri build --debug --bundles app
YADORI_TAURI_APP=<path to the .app> pnpm --filter @lab/yadori-v2 exec playwright test mcp-tauri
```
