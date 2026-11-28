# Architecture

## Rust

The Rust code is a Cargo workspace at `apps/kioku` with two members:

- `src-tauri`, the app.
- `crates/kioku-markdown`, the Markdown engine. It does no I/O and builds for `wasm32` too. `src-tauri` doesn't depend on it.

They share one `Cargo.lock` and one `target/` at the app's root. `pnpm --filter @repo/kioku test:rust` runs `cargo test --workspace`. Tauri finds the workspace through `src-tauri/tauri.conf.json`, so `tauri dev` and `tauri build` run from the app's root as before, and the bundle lands in `target/release/bundle/`.

`src-tauri/src` follows the [Rust app structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-rust.md):

```txt
src-tauri/src/
├── main.rs        `kioku`, `kioku mcp`, `kioku import-notion` and, in debug builds, `kioku serve`
├── lib.rs         declares the three folders and exports what main.rs runs
├── app/           the Tauri shell: builder, command table, IPC wrappers, dev bridge, menu, window, closing
├── environment/   the workspaces this run opened, and the lock the commands share
└── modules/       files, pages, database, index, history, changes, agents, import
```

There is no `common/`: every helper belongs to the module that uses it. Add `common/` when a thin helper serves several unrelated modules.

### Commands

A command is a plain function in its module's `commands.rs`. Most take the workspace's path as `root_path` and return `Result<_, String>`. The rest of the module holds what the commands are built from, such as the trust record in `files/trust.rs` or git in `history/git.rs`. Opening a workspace and the folder to open on launch are commands of `environment/workspace.rs`.

- `app/commands.rs` gathers every command into one table.
- `app/ipc.rs` wraps each one for Tauri. Tauri names a command after its wrapper, so the frontend calls it by that name.
- `app/bridge.rs` routes the same table for `kioku serve`, the HTTP bridge the web build and the e2e tests use.

So the desktop app, the browser build and the Rust tests run the same code. A command that reads or writes the trust record takes `environment::workspace::LOCK`. Every write also runs under `trust::locked`, the cross-process records lock that `kioku mcp` holds for agents' writes.

To add a command:

1. Write it in the owning module's `commands.rs`, with its tests beside it.
2. Add it to `app/commands.rs`.
3. Add a wrapper in `app/ipc.rs` and list it in `generate_handler!` in `app/mod.rs`.
4. Add a `route!` entry in `app/bridge.rs`.
5. Add it to the host interface in `src/environment/host/`: `types.ts`, `tauri.ts` and `http.ts`.

### Modules

- A module never uses `app`. `environment` is shared by all of them.
- State a module keeps for itself stays in it, such as the index's connections, the parsed schemas, the last folder walk and the workspace whose edits become a version on close.
- `kioku mcp` (`modules/agents/mcp.rs`) and the importer (`modules/import/`) run without a window, so they call module code directly, never the Tauri wrappers.
- Command tests share their workspaces and agents' writes through `modules/testing.rs`, built only for tests.
