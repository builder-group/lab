# Agents

A person's Claude Code or Codex can do everything in Yadori, and add a missing part from a pasted link. There is no chat in the app. Agents connect from outside, over an MCP server and a CLI, and every edit they make shows live in the window and undoes in one step. This page is for people connecting one and for anyone changing the interface. What an agent reads at run time is in the guides, `src-tauri/src/modules/mcp/guides/`.

## Connect

The Agent menu holds:

| Item | What it does |
| --- | --- |
| Status line | Says whether MCP is on and who's connected |
| Connect Claude Code, Connect Codex | Runs the tool's own `mcp add`, with this binary. Reads Disconnect when the tool's config lists this binary. |
| Copy Command | Copies the server command, for any other agent |
| Enable MCP | On unless turned off. The socket only exists while the app is open and only this user can reach it. |

Only the agent tools write their config. The app reads `~/.claude.json` and `~/.codex/config.toml` to say whether they list this binary, and it runs a tool's command only when a person clicks. When a tool isn't found, Connect copies its command instead.

By hand: `claude mcp add --scope user yadori -- <path to yadori> mcp`, or `codex mcp add yadori -- <path to yadori> mcp`.

## How it fits together

```txt
Claude Code ── stdio ──▶ yadori mcp ── Unix socket ──▶ the open app's host ── event ──▶ McpCx ── commands ──▶ ProjectCx
                            │
                            └─ guides, Catalog, add_part, and anything given a `file`, with no window
```

- **`yadori mcp`** is the app's own binary, with no window. JSON-RPC is by hand, one message per line, and stdout carries only the protocol (`mcp/protocol.rs`, `mcp/stdio.rs`).
- **Socket.** `~/Library/Caches/Yadori/mcp-<hash of the binary's path>[-debug].sock`, in a 0700 folder and itself 0600, with no network port. Both ends work the path out the same way, so a debug build, a debug bundle and a release bundle never meet (`mcp/socket.rs`). A live socket is left alone, and a stale one replaced. `YADORI_MCP_SOCKET` overrides it for tests.
- **Bridge.** The host emits `McpRequestEvent`, and `McpCx` runs calls one at a time, asking `mcp_begin` as each one's turn comes (`mcp/host.rs`, `src/modules/mcp/McpCx.ts`). A call that waits 60 s for its turn is cancelled and says so, and `mcp_begin` then refuses it, so it never runs after all and is safe to try again. One that has started is waited for, up to 5 minutes as it may be on a dialog, and if that passes it says it may yet change the project. A person mid-drag makes an edit wait 2 s, then say so.
- **Read tools** run in the stdio process over a snapshot from the app or a file, so both give one answer through one code path, shared with the CLI (`mcp/read_tools.rs`).
- **Presence.** Once a client has initialized, its stdio process holds one more connection open for its whole life. Hanging up is how the app learns it left.

## Tools

A small fixed set. A new command needs no new tool, as `list_commands` and `run_command` reach it.

| Tool | With the app closed |
| --- | --- |
| `get_guide` | Works |
| `search_catalog` | Works |
| `add_part` | Works. The app picks the part up when it next loads its packs. |
| `get_state`, `check`, `suggest`, `simulate` | Works with `file`. Otherwise says the app isn't open. |
| `list_commands`, `run_command`, `preview` | Says the app isn't open: only the app has the commands and the rendering |

`get_state` is bounded: it gives the project in short by default, `include` asks for more, and every list has `limit` and `offset`. A placement carries its `box` and each port's place on the canvas and the `side` it faces, and `search_catalog` gives the same from a part's top-left before it's placed, so an agent needn't work out a dashed box. `src-tauri/src/modules/catalog/shape.rs` answers this for the geometry in `src/modules/canvas/geometry.ts`, and `e2e/mcp.e2e.ts` holds them together.

An argument a tool doesn't list fails the call, naming it and those it takes, and nothing runs. Commands' inputs are just as strict.

`run_command` takes one command, or `commands` as one edit. Each call is one Undo step, shown to the person with what it did and an Undo button, and what changed lights up on the canvas. The reply carries `changed`, `undo` and `checks`. A bad input answers with the problem and the command's input schema, and nothing changes. An edit that leaves the project as it was makes no Undo step. Beside the document's commands in `src/modules/project/commands`, `src/modules/mcp/mcp-tools.ts` has those a person reaches through the window: `catalog.add`, `run.reroute`, `layout.check`, `edit.undo`, `edit.redo`, `selection.set` and `project.*`. `edit.undo` refuses a step that's the person's own unless told otherwise, and `project.new` and `project.open` refuse to drop unsaved edits. `project.saveAs` onto another file asks the person in the app's own dialog, which nothing an agent passes can answer. `project.listRecovered` and `project.restoreRecovered` reach what an earlier run left unsaved, and discarding it stays the person's.

`preview` draws with the browser engine the canvas uses: a drawing not saved yet, a part, or the canvas on screen with its styles written out. The canvas's names, frame titles, sizes and notes are HTML over it, so `preview-text.ts` writes them in where the board's layout puts them at that zoom.

## Who did it

The person owns the result: it's their electrical system. So what an agent does stays marked as its own, and an agent can't close an error for them. Everything through `run_command` runs as an agent. That comes from where the call came from, and an input naming `by` is refused, so an agent can't sign for the person.

| What | The file records | What shows |
| --- | --- | --- |
| Dismissing a check | `dismissed[instanceKey]`: `{ by, reason, against }`, with what the check read then. An agent has to give a `reason`. | On an error, a proposal. On anything else, "Dismissed by agent" in the Dismissed group, with the reason a press away and Restore beside it. |
| Stating a fact or a condition | `by` on the fact, as `part.setFact`, `part.add`, `part.edit`, `part.startFrom`, `run.setConditions` and `project.setConditions` write it. An agent's has no `source`, and naming one is refused: it counts as stated, not as a part's own sourced fact. A part the app finds word for word in a loaded pack, as `catalog.add` and a fix's `part.add` bring, stays the pack's. | "Stated by agent" in one line on the part or wire, and once for all in Checks. |
| Recording a price | `recordedBy` on the observation, `person` or `agent`, and `research` on a pack's own. Naming it is refused. | |
| Confirming a length | `by` on the run's `length` | "stated by agent" where it would say "confirmed" |

**An agent can't close an error.** Its `finding.dismiss` on one is a proposal. `analyze` decides this, by reading who dismissed against the finding's severity, so the app, `check` and `yadori check` give one answer: `isDismissed` stays false, `dismissal` holds who and why, the counts and pins stay, and `yadori check` still exits 1. The check shows one line, "Agent proposes dismissing", with Accept and Reject beside it and the reason in the row. Accept is a person's `finding.dismiss`, which makes it theirs and keeps the reason. Reject is `finding.restore`. A proposal never folds under a family, a fault or a rule's count, as it waits on the person. `edit.undo` and `edit.redo` refuse a step of the person's that would bring back their closing a check.

**A dismissal ends when what it was about changes.** Either's dismissal reopens when the check has [materially changed](checks.md#dismissed-checks-reopen), and a proposal stops being one then. A person's dismissal that has reopened stays theirs to replace: an agent's `finding.dismiss` on it changes nothing.

**Warnings and not-verified lines don't need accepting.** An agent's dismissal closes them, marked as its own, and one press restores them. A warning rests on advice, not on a source's must, so deciding against one is a judgement that can be seen and taken back. A press on each would teach people to press without reading, and the press on an error has to mean something.

What an agent stated counts in the checks. A value reads the same whoever stated it, and what isn't stated stays an assumption, named as one in `working.assumptions`. The exception is `isResistanceMeasured`, which says a person measured something: from an agent, it doesn't count.

`check` carries `dismissal` on each finding, and `dismissedByAgent`, `proposedDismissals` and `statedByAgent` in its summary, with `statedByAgent` listing the values. `yadori check` prints the same, and the JSON has the `Analysis` as it is.

This guards the commands, and it isn't a lock. An agent that can write files could write a `.yadori` file directly, which the guides tell it not to.

## Adding a part

`add_part` takes the part, its SVG and a reference image, and writes to `my-parts` in the user's pack folder. `src-tauri/src/modules/catalog` owns this, and the guide `add-part` walks an agent through it from a pasted link.

Everything is checked against what the pack would become before a file is written, so a rejected part leaves the folder as it was, and all problems come back at once, each with a `code`, a `path`, a `message` and usually a `fix`.

| Check | Codes |
| --- | --- |
| The drawing's view box against the body | `art-view-box-mismatch` |
| Allowed elements and attributes only, nothing active or external, and no comments or processing instructions | `art-element-not-allowed`, `art-unsafe`, `art-root-attribute`, `art-no-namespace`, `art-not-valid-svg` |
| No text or named logos | `art-text`, `art-logo` |
| Shapes inside the view box and filling it | `art-outside-view-box`, `art-doesnt-fill-body` |
| Ports inside the body | `port-outside-body` |
| Every unknown said out loud as null | `unknown-not-explicit` |
| Every fact sourced, every source traceable, every price dated | `fact-not-sourced`, `source-not-traceable`, `price-not-dated` |
| It connects, and doesn't contradict another pack | `unknown-port-kind`, `catalog-conflict` |

A logo drawn as plain shapes can't be told from a shape. The check catches writing and a layer named as a logo, and the rest rests on the art guide.

A person's own product photo is passed by path as `referenceImagePath` or `imagePath`. It's embedded in the part, as in a project, because the user's pack stays on this Mac. A pack anyone else gets stores links, and `yadori pack validate` holds it to that.

A part can bring a kind of connection no pack has, with `portKinds`. It then draws, connects and costs as usual, and its checks answer not verified.

## CLI

All of it runs headless on a file. `--help` on any command says more.

```sh
yadori check <file> [--json]
yadori suggest <file> [--json]
yadori simulate <file> [--json] [--on a,b] [--off c] [--all-on]
yadori materials <file> [--json]
yadori pack validate <dir> [--json]
yadori part validate <file> [--json] [--svg <file>]
yadori part import <dir> [--json] [--replace] [--dry-run]
yadori mcp
```

| Exit code | Means |
| --- | --- |
| 0 | Fine. For `check`, no open error, and an error an agent proposes dismissing is still open. That isn't a statement that the system is safe. |
| 1 | The file has problems: an open error, or an invalid pack or part |
| 2 | It couldn't run: a bad command, a missing file, or a file that isn't a valid project |

`yadori pack validate` runs the core's checks and the strict drawing check above. The app's own loader runs only the core's, so a drawing the strict check dislikes still loads, as long as it holds only what `drawing-vocabulary.json` lists.

`YADORI_USER_PACKS` overrides the user's pack folder, and `YADORI_RECOVERY_DIR` the folder of copies of unsaved work, for tests.

## Testing

- `e2e/mcp.e2e.ts`: the real `yadori mcp` process and a real socket, with a small host running each call in the real app in Chrome, as a browser can't receive Tauri events.
- `e2e/mcp-tauri.e2e.ts`: the same in the real desktop app, with its real bridge and default socket path, and the window's policy, killing the process, and a system quit. It opens a window, so it runs only with `YADORI_TAURI_APP` set. It runs with a temporary home, so what it writes stays in a temporary folder, and with `YADORI_TEST_ANSWERS`, which a debug build alone reads, so a question such as saving or replacing gets the test's answer and no dialog a person could press. A debug build alone has `window.checkGuard`, which it uses to see what the built window refuses.

Tests never touch a person's agent config: `mcp/connect.rs` is tested with a stand-in tool in a temporary home.

## Adding to this

- A new edit: add a command in `src/modules/project/commands`. Agents have it at once.
- A new thing only the window can do: add it to `APP_COMMANDS` in `src/modules/mcp/mcp-tools.ts`.
- A new tool should be rare. It goes in `tool_definitions` in `mcp/protocol.rs`, and its guide says when to use it.
