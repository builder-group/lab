# Agents

Agents work on a workspace through `kioku mcp`, an MCP server in the app's binary. Their writes change the files at once, like Claude Code editing files in VS Code, and show in Changes under the agent's name until they are a version of their own. The server is `src-tauri/src/modules/agents/`, and it calls the same module code as the app's commands.

## Connecting

`kioku mcp` serves MCP on stdin and stdout, and works while the app is closed. Its workspace is `KIOKU_WORKSPACE`, or the one last opened in the app, which the app remembers in `~/Library/Application Support/com.buildergroup.kioku/last-workspace`, named by `APP_ID` in `src-tauri/src/environment/configs/app.rs`. A session keeps the workspace it started in: when the app opens another one meanwhile, each answer says so and the session goes on in its own. A debug build, such as `tauri dev`, keeps its own in `com.buildergroup.kioku.dev`, so it never changes which workspace the release app's agents edit, and `KIOKU_STATE_DIR` moves it elsewhere. `kioku serve`, the dev bridge the browser build and the e2e tests use, remembers nothing. "Connect an agent" in the workspace menu or ⌘K runs `claude mcp add --scope user kioku -- <binary> mcp`, so Claude Code starts the server in every project, or copies the setup for the Claude desktop app. An agent's first tool call notes its name in `agents.json` in the same folder, by workspace, which ticks off "Connect an agent" on the sidebar's "Finish setting up" card.

`kioku mcp --read-only` offers only the tools that read, and writes nothing to the workspace: it doesn't make the repeating templates' pages either. It is what a workspace a newer Kioku saved gets without the option too, see [format versions](decisions/format-versions.md). Read only in "Connect an agent" adds the option to the command and the copied setup, and connecting again replaces Claude Code's entry, so the switch moves an agent between the two modes. The option belongs to a connection rather than to the workspace, so one agent app can read while another writes, and an agent can't turn it off by editing a file.

To try it by hand:

1. `cargo build --manifest-path src-tauri/Cargo.toml`, then start the debug app once on a workspace (`KIOKU_WORKSPACE=~/Notes pnpm start:dev`) so the debug `kioku mcp` remembers it.
2. Use "Connect an agent" → Connect Claude Code, or run `claude mcp add --scope user kioku -- "$PWD/target/debug/kioku" mcp`. `claude mcp list` shows it.
3. In a new Claude Code session, ask: "Read the Welcome page in Kioku and write a clearer first paragraph, then mark Piranesi as Reading."
4. The open page shows the edit at once. ⇧⌘G shows Changes in the sidebar with both files under Claude Code's mark. A file opens its change as the page with the new text marked, and Discard takes it back. ⌘S saves the person's edits and the agent's as two versions; `git log -1` shows the agent's with the `Kioku-Agent:` trailer.
5. Type on a page while the agent edits it: the typing and the agent's lines merge, and an agent edit made from an older text that overlaps the typing is refused with a message.

## Tools

- `get_guide`: the workspace's rules, a database.yaml's properties and how a row writes each type's value, how to make a database in a page, the view and filter syntax with every setting a view keeps, templates, date mentions, colors and attributes, every block with its description and examples from the editor's registry (`blocks.gen.json`, see [blocks](blocks.md#the-fields)), and the workspace's `AGENTS.md`
- `list_pages`, `read_page` (text, properties and `base_id`, under `views` what each view block shows, an inline database with its views or a linked view's own views with their databases, under `embeds` what each embed of the page shows, one level deep, or why it shows nothing, and under `diagnostics` what its view blocks say that doesn't fit), `search` and `query_database` read files and the index directly
- `edit_page`: find and replace edits, a whole text with `allow_removing` when it removes most of the page, or `properties` to set
- `create_page`: a path, or a database and title, answering the file it made
- `create_from_template`: a database, and optionally a template, a day `at`, a `title` and `properties`, see [templates](../crates/kioku-format/SPEC.md#77-templates-and-repeats)
- `rename_page` (a page's `.md` can be left out), `move_page` (into a folder, under its own name or with `-2`) and `delete_page`
- `rename_property`: a database's property, or one of its options, renamed in its `database.yaml`, every row and template holding it and the views and view blocks naming it, as the app's property menu does, or an option removed; a name changed in `database.yaml` by `edit_page` would leave the rows' values behind
- `get_app_guide`: how to build an app, the runtime's types (`kioku-app.d.ts`), `app.yaml`'s schema, the Weather example whole, and the workspace's apps with their problems, see [apps](apps.md)
- `create_app` (from the `blank`, `weather` or `habits` template, answering the template's files, since `read_page` doesn't read an app's folder) and `write_app_file` (one file of an app's folder, whole) write `.kioku/apps/<id>/` through `pages::apply` like a page; `check_app` lists an app's problems and what its frame would refuse, and `app_logs` what its pages logged in the window. `kioku app new` and `kioku app check` do the same in a terminal.

Each tool carries MCP's annotations, so an agent app can ask the person before a call that changes what is there. The read tools are `readOnlyHint`. `edit_page`, `rename_page`, `move_page`, `rename_property`, `delete_page` and `write_app_file` are `destructiveHint`, and `create_page`, `create_from_template` and `create_app` only add. Every write but the three that create is `idempotentHint`, since calling it again with the same arguments changes nothing more. No tool reaches beyond the workspace (`openWorldHint: false`).

Every write takes a `reason`, and can name the session's whole work with `summary`. Before a tool call, the server makes the repeating templates' pages that are due, at most once a minute, so today's page is there for an agent while the app is closed. Those pages are the person's, not the agent's.

## Writes

Agents' writes and the app's go through one pipeline, `pages::apply`, under `records.lock`, see [writing files](architecture/writing-files.md). So an agent gets the app's checks and merges, and its rename or move is the app's: the page's folder of subpages and images, a database's templates and favorites go with it, and links, image paths and database names follow, credited to the agent.

- **Writes apply at once.** Each write is recorded as trusted, so it is no outside change, and credited to the agent's session in `attribution.json`. The app sees it within half a second through its watcher and shows it on the page and in Changes under the agent's mark.
- **Writing from an older text.** `edit_page` takes the `base_id` the agent read, the blob id of the file as read, and refuses any other git name, such as a revision or a branch. When the file changed since, the edit is merged three ways with the file as it is, and refused with `changedSinceRead` where both change the same or neighboring lines; the agent reads the page again. An edit that leaves the page as it was, also one that only quotes or reorders the same properties, writes nothing.
- **The person's typing.** The app's writes merge with an agent's the same way, since each carries the text it was made from. Typing saved after an agent's write to the same page keeps the agent's lines, and where both changed the same lines the typing wins and the page says so. Any other app write, such as a cell's value, a view or a favorite, is refused where it overlaps, so it never overwrites an agent's write it didn't see.
- **Broken Markdown.** A page an agent writes is parsed by the Markdown crate before `apply`, and refused, naming each line, when it has a container that is never closed, a `:::` line that closes nothing, a code fence that is never closed, or frontmatter that doesn't read as YAML, see [containers](../crates/kioku-markdown/SPEC.md#93-containers). A problem the page already had, known by its kind and the text of its line wherever that moved, isn't the agent's, so a write that keeps it passes. The checks are in `agents/checks.rs`.
- **Removing most of a page.** A whole text for `edit_page` that would remove half or more of the page's text, and at least 200 characters, is refused unless the call passes `allow_removing: true`. What is removed is the words of the text the agent read that the new text no longer has, in any order, counted by their characters: moving a section removes nothing, and rewording a sentence removes only the changed words. Half catches the usual accidents, a text cut short, a "rest unchanged" placeholder or a page replaced by only its new part, while smaller cuts show in Changes, where Discard takes them back. Find and replace edits aren't counted.
- **Outside changes.** A change made outside Kioku is credited to Outside Kioku before an agent's write to the file, so the write never makes it the agent's, and the two merge as any writes do.
- **Files agents create.** `create_page` makes a page, adding `.md` to a path without an extension, or one of the YAML files Kioku reads, `kioku.yaml` and a database's `database.yaml`, with the body as its text. Other extensions are refused. A row made from a database and a title is named by the title's slug as the app names pages, so a `/` in it never makes a folder, see [names](../crates/kioku-format/SPEC.md#3-names). A title is written as `title:`, also for a page made at a path of its own, and the answer names the file made.
- **A row's properties.** Properties an agent sets on a row of a database, with `edit_page`, `create_page` or `create_from_template`, are checked against its `database.yaml` before anything is written, as the app's cells only offer what fits: a number, a checkbox's `true` or `false`, a date or a range, `2026-12-14/2026-12-16`, a select's, status's or multi-select's options, a relation's page links, and no value for what Kioku works out itself, a formula, rollup, reverse side or the created and edited times. Each problem is named with how to write it, all at once (`agents/checks.rs`). A name the database doesn't declare is a key of the row's own, which the format keeps, so it is written with a note in the answer.
- **Queries.** `query_database` takes filters written like a view's, `{"property": "Date", "on_or_after": "today"}`, or the index's form, `{"property": "Date", "op": "on_or_after", "value": "today"}`, with `any` and `all` groups, and sorts as `{"property": "Date", "direction": "descending"}`. With `view`, a saved view's name, it answers that view's rows as the person sees them, the filters added and the sorts replacing the view's, the properties the view shows and the totals of its `calculate`. `group_by` groups the rows by a property, replacing a view's grouping, and a grouped answer lists its groups in order with their counts, since a row with several values comes once in each. A filter's value that is no option of a select or status isn't an error, since a row may hold one another app wrote, but the answer names it under `notes` with the options. A property the database doesn't have, an unknown operator, a status group or relative date that doesn't exist, or a date that doesn't read as a day is an error that names it and lists what would work.
- **Checked views.** Views a write adds or changes, in a `database.yaml` or a ` ```kioku.view ` block, are checked the same way: the layout, the filter, and the properties in `sort`, `group_by` and `columns`, which can be declared, reverse or computed properties, or `Name`. A block's databases must exist. Views already in the file aren't checked, since they aren't the agent's; `read_page` lists what doesn't fit in them as `diagnostics`.
- **Anchors and embeds.** A write may not give a second block of a page an anchor's id, compared without case, nor add a synced block without an anchor, see [block anchors](../crates/kioku-markdown/SPEC.md#84-block-anchors). An embed it adds must show something: a page, or a block its page holds, by one page, and not the block holding the embed. An embed of the page being written reads its new text, so one write may add an anchor and an embed of it. Embeds and anchors already in the page aren't checked.
- **Errors.** An agent gets a refusal's message alone, worded for it, see [errors](architecture/rust.md#errors).

## Discarding an agent's change

Discard on a file agents wrote takes only the agents' change out: a three-way merge from what the agents last wrote to the file without their writes (`before` in the attribution), applied to the file as it is. The person's typing in the same page, before, between or after the agents' writes, stays. Where the two change the same or neighboring lines, nothing is discarded and the app offers to discard the whole file instead. Discarding again then puts the person's own change back to the last version. A change that holds both names both, "Claude Code and you edited", and its Discard reads "Discard Claude Code's change", so the person sees that their typing stays.

The review splits a file's change into parts and credits each to the person or the agent session whose lines are in it, so one part can be discarded at a time, see [parts](architecture/source-control.md#parts). The agents' files become a version of their own, see [versions](versions-and-sync.md#versions).

## Attribution

`attribution.json` among Kioku's [local records](versions-and-sync.md#local-records) lists, per file not in a version yet, each agent session that wrote it, and changes made outside Kioku as one more session, `outside` under the name Outside Kioku, without reasons (`changes/agent_edits.rs`):

- the agent's name and session: Claude Code's `CLAUDE_CODE_SESSION_ID`, otherwise the client's name, process id and start time
- the reasons it gave and its `summary`
- the blob it last wrote and when
- `before`: the file as it would be without any agent's writes, `""` for a file an agent created

```json
{
  "Reading list/Dune.md": [
    {
      "agent": "Claude Code",
      "session": "8c1f…",
      "reasons": ["You finished it"],
      "summary": "Finish Dune",
      "written": "<blob>",
      "before": "<blob>",
      "time": 1764280000
    }
  ]
}
```

The session that wrote last comes last. `before` is the file when an agent first wrote it; when the person edits the file between agents' writes, the next write takes the agents' change so far out of the file to keep those edits in `before`. Where that overlaps, `before` is left out, and the file's change can only be discarded as a whole until it is in a version.

Changes shows the agents' marks on a file, and yours too once your own edits are in it, made before, between or after theirs: the file differs from what the agents last wrote, or the file without their writes differs from the last version (`agent_edits::has_persons_edits`). Lines of a page found in an agent's last write are credited to it in a block's "last edited" and in the top bar's "Edited … by". A rename or move, the person's or an agent's, takes a file's entries to its new path. Discarding a file's change, saving a version or a pull drops its entries.

## Direct edits

An agent that edits files directly, without the tools, is still noticed, because the file differs from what Kioku last wrote. Its change is credited to Outside Kioku, without the agent's name or reasons, and merges with the person's typing like any outside change, see [your edits and outside changes](versions-and-sync.md#your-edits-and-outside-changes).

`get_guide` tells agents these rules. The workspace's own `AGENTS.md`, which `get_guide` adds at its end, says only how the workspace is laid out, and is the person's to change.
