# Typed Commands and Errors with tauri-specta

Date: 2026-11-28
Last reviewed: 2026-11-29
Status: accepted

## Context

The window calls Rust through Tauri commands, and Rust sends it events. The same commands must also run in a plain browser and in the e2e tests, through a development bridge over HTTP, and `kioku mcp` calls the same Rust code directly.

Kept by hand, the contract lives in several lists: the Tauri handler, a TypeScript client with its types, and the bridge's routes. They drift, and errors arrive as strings the window compares.

The contract needs to:

- list each command and event once
- give the window Rust's types, and fail a check when they are out of date
- carry errors with a kind the window can branch on and a message a person or agent can read
- run the same client in the app, the browser build and the e2e tests

## Options Considered

### A hand-written TypeScript client

No dependency. Not chosen because every command and type is written twice, and nothing catches a mismatch until it fails at runtime.

### Types only, such as with ts-rs

Rust types are exported, and the calls stay hand-written. Not chosen because the command list, argument names and events still drift.

### tauri-specta

Commands and events are marked in Rust, collected in one table, and exported as typed TypeScript: `commands.*`, `events.*` and every type they use. It is a release candidate that Tauri apps already ship with.

This is the current fit.

## Decision

- `tauri-specta` and `specta` are pinned to `=2.0.0-rc.25`, with `specta-typescript` `=0.0.12`, a pair known to work together; a release candidate can break between versions, so an update is its own change.
- `src-tauri/src/app/commands.rs` lists every command and event once. The Tauri handler, the bindings in `src/environment/host/bindings.gen.ts`, constants both runtimes read and the dev bridge's routes all come from that table.
- The bindings are written by a test, `cargo test export_bindings`, which fails when the committed file was stale, so `test:rust` catches a binding that wasn't committed.
- Every command returns `Result<_, KiokuError>`. `KiokuError` has a `kind`, such as `changedSinceRead` or `deletedSinceRead`, and a `message` written for whoever made the call. The window throws it as a `CommandError` and branches with `isErrorKind`; `kioku mcp` gives the agent the message.
- In a plain browser, Tauri's IPC mock sends each generated command to the dev bridge, which calls the command by name, so the browser build and the e2e tests use the same client as the app.
- Commands take the workspace's root path. There are no session ids, so a reload or a restarted bridge never holds a stale one.

The details are in [architecture](../architecture/rust.md#commands).

## Consequences

- Adding a command is writing it, adding it to the table and running `cargo test export_bindings`.
- The project depends on a pre-1.0 release, pinned exactly. Moving to a newer line is a decision of its own.
- Large integers are typed as `number` in TypeScript, which holds for what they are: Unix seconds, counts and request ids.
- Module code below the commands returns `Result<_, String>`, which becomes an `io` error at the command. A refusal the window or an agent can act on gets its kind where it is found.
