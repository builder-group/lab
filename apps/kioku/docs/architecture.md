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
├── app/           the Tauri shell: builder, command table, dev bridge, menu, window, closing
├── environment/   the workspaces this run opened, the lock the commands share, where events go
└── modules/       files, pages, database, index, history, changes, agents, import
```

There is no `common/`: every helper belongs to the module that uses it. Add `common/` when a thin helper serves several unrelated modules.

### Commands

A command is a plain function in its module's `commands.rs`, marked `#[tauri::command]` and `#[specta::specta]`. Most take the workspace's path as `root_path`, and every one returns `Result<_, String>`. Rust tests and `kioku mcp` call it like any other function. The rest of the module holds what the commands are built from, such as the trust record in `files/trust.rs` or git in `history/git.rs`. Opening a workspace and the folder to open on launch are commands of `environment/workspace.rs`.

`app/commands.rs` lists every command and event once. Three things come from that table:

- **The Tauri handler**, in `app/mod.rs`.
- **The TypeScript bindings**, `src/environment/host/bindings.gen.ts`: `commands.*`, `events.*` and a type for each Rust type they use, under its Rust name. `cargo test export_bindings` writes them, and fails when the file it found was stale, so `test:rust` catches a binding that wasn't committed.
- **The dev bridge's routes**, in `app/bridge.rs`. `kioku serve` calls a command by its name, with its arguments read by the names specta records, so the bridge has no list of its own. It answers three commands its own way: `launch_workspace` with the folder `serve` was given, `open_workspace` without remembering the folder for `kioku mcp`, and `connect_agent` without changing Claude Code's settings.

The window imports `commands` and `events` from `@/environment`. In the app they go through Tauri. In a plain browser, `src/environment/host/bridge.ts` installs Tauri's IPC mock, which sends each command to the bridge, re-emits the bridge's `/events` stream to the generated listeners, points `convertFileSrc` at the bridge's `/file/` and answers native dialogs as cancelled. So the desktop app, the browser build, the e2e tests and the Rust tests run the same code through the same client.

A command resolves to its value or throws an `Error` whose message is the command's error. `typedError` in `src/environment/host/errors.ts` is the one place that happens on the window's side, and `answer` in `app/bridge.rs` on the bridge's. Large integers are typed as `number`: they are Unix seconds, counts and request ids.

Events go from Rust to the window. One is a type deriving `tauri_specta::Event`, listed in `collect_events!`. A module sends one with `environment::events::emit`, which reaches the window in the app and the bridge's stream under `kioku serve`, and goes nowhere in tests and `kioku mcp`.

A command that reads or writes the trust record takes `environment::workspace::LOCK`. Every write also runs under `trust::locked`, the cross-process records lock that `kioku mcp` holds for agents' writes.

To add a command:

1. Write it in the owning module's `commands.rs` with `#[tauri::command(async)]` and `#[specta::specta]`, and its tests beside it. Plain `#[tauri::command]` runs it on the main thread in the order calls arrive. Types it takes or returns derive `specta::Type`.
2. Add it to the table in `app/commands.rs`.
3. Run `cargo test export_bindings` and call it from the window as `commands.<name>`.

### Modules

- A module never uses `app`. `environment` is shared by all of them.
- State a module keeps for itself stays in it, such as the index's connections, the parsed schemas, the last folder walk and the workspace whose edits become a version on close.
- `kioku mcp` (`modules/agents/mcp.rs`) and the importer (`modules/import/`) run without a window, so they call module code directly, never the Tauri wrappers.
- Command tests share their workspaces and agents' writes through `modules/testing.rs`, built only for tests.
