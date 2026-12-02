# What Rust Owns and What the Window Owns

Date: 2026-11-28
Last reviewed: 2026-12-02
Status: accepted

## Context

Kioku runs in two runtimes: Rust in the Tauri process and in `kioku mcp`, and TypeScript in the window. Agents work through `kioku mcp`, a separate process that runs while the app is closed. The importers and the repeating templates also run without a window.

When the same rule lives in both runtimes, such as how a page is parsed, how a title becomes a file name or which filter operators exist, the two copies drift, and the person and agents see different answers for the same file.

The split needs to:

- give every rule about files one owner
- keep agents, importers and the app consistent while the window is closed
- keep the window fast for what only the person sees

## Options Considered

### Logic in the window, Rust as a thin file layer

Most product code would be TypeScript, close to the UI. Not chosen because `kioku mcp` and the importers would need the window, or a second copy of every rule.

### Splitting feature by feature

Each feature picks its own side. Not chosen because there is no rule to check a change against, and shared rules end up on both sides.

### One rule: what must hold with the window closed is Rust's

Anything an agent, an importer or a cold start relies on lives in Rust. What exists only while the person looks at the app lives in the window.

This is the current fit.

## Decision

Rust owns:

- files, the watcher, the trust record and every write, see [one write pipeline](one-write-pipeline.md)
- the Markdown grammar, parsing and serializing, see [one Markdown engine](one-markdown-engine.md)
- frontmatter writes, reading and editing `database.yaml`, file names and link resolution
- the index, search, database queries and computed values
- templates and repeats
- versions, sync, blame and agents' attribution
- `kioku mcp` and the importers

The window owns the editor, the views, property editors, menus and what the person is doing right now. It never parses Markdown or frontmatter, or reads or writes `database.yaml` itself. It takes a page's properties as Rust splits its text (`read_page_file`), and changes `database.yaml` by sending what to change, such as a new property or a view's filters, which Rust writes keeping the file's comments and lines (`database::edit`). Constants both sides need, such as the filter operators, what each property type offers in a view, a page's own frontmatter keys and the workspace format's file names, come from Rust through the generated bindings.

## Consequences

- An agent's answer and the app's answer about the same file come from the same code.
- The editor makes two calls per page: one to parse when it opens, one to serialize on a save. A page's text crosses IPC on each.
- Rules the window needs at once, such as which operators a filter offers, are exported from Rust rather than written again.
- The window has no Markdown or `database.yaml` parser to fall back on, so a feature that needs one asks Rust through a command, such as `parse_page` or `read_database`. How the commands are typed is [typed commands](typed-commands.md).
