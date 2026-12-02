# Architecture

How Kioku's code is split and how its parts talk, in one page per part. What the files hold is the [workspace format](workspace-format.md), why the code is built this way is in [decisions](decisions/README.md), and a map of the folders is in the [agent guide](../AGENTS.md#module-map).

Kioku is a Tauri app. Rust owns everything that must hold with the window closed: the files, the index, versions, sync and agents. The window, React on ProseMirror, shows what Rust works out and asks it for every change. See [what Rust owns and what the window owns](decisions/rust-and-the-window.md).

```txt
crates/kioku-markdown    the page body's grammar
crates/kioku-format      the workspace format's rules        ← on kioku-markdown
crates/kioku-interop     other tools' notes into a workspace  ← on both
src-tauri                the app: commands, pages::apply, index, history, sync, kioku mcp
src                      the window, calling src-tauri's commands and hearing its events
```

| Page                                                     | What it covers                                                                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [Rust](architecture/rust.md)                             | the crates and the app's layers, `cli/`, commands and their bindings, the dev bridge, errors, per-workspace state and link previews         |
| [Writing files](architecture/writing-files.md)           | `pages::apply` and its ops, its guarantees, names, the frontmatter writer, renames and moves, resolving links, and saving from the window   |
| [Databases](architecture/databases.md)                   | reading and checking `database.yaml`, queries and computed values, templates and repeats, and the view layouts in the window                |
| [The index and events](architecture/index-and-events.md) | the index and search, events, the watcher, and how the window hears of changes                                                              |
| [Source control](architecture/source-control.md)         | changes and their parts, who made each, versions, and the Versions sidebar and review                                                       |
| [The window](architecture/window.md)                     | modules and their boundaries, `WorkspaceCx` and its parts, calling Rust, undo for data, device storage, components, tabs and the page panel |
| [The editor](architecture/editor.md)                     | the editor kernel, reading and saving through the engine, outside changes, Markdown mode, the clipboard and the block chrome                |

Versions, sync and Kioku's local records, as the person meets them, are in [versions and sync](versions-and-sync.md); `kioku mcp` is in [agents](agents.md).
