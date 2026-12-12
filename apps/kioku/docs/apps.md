# Apps

An app adds blocks to pages and layouts to databases' views: a habit heatmap on a page, a Year view beside a daily log's table. It lives in the workspace as a folder of plain files, `.kioku/apps/<owner.name>/`, so it travels with the workspace, shows in Changes and goes back with a version like a page. What a person allows an app stays on their device. The format is the workspace spec's [section 12](../crates/kioku-format/SPEC.md#12-apps), the manifest's schema `crates/kioku-format/schemas/app.json`, and the choices behind the design are in [apps as sandboxed pages](decisions/apps.md).

## What an app is

- **`app.yaml`**, the manifest: who the app is, the shapes of database it works with, its blocks and views, and its permissions, each with a reason a person reads. Rust reads and checks it in `kioku-format`'s `apps` module, so the window, `kioku mcp` and `kioku app check` name the same problems.
- **Pages**, HTML with scripts and styles beside them, one per block and view. There is no build step: Kioku serves the files as they are, adds its runtime first in each page's head, and gives the runtime's types in `kioku-app.d.ts`, so an editor checks the calls.

## Blocks

An app's block is a fenced block named by the app and the block, ` ```example.habits.heatmap@1 `, whose body is YAML. The body is the block's data: `database:`, the database a person connected it to by folder, and the app's own keys, such as `habit: Workout`. The page calls `kioku.block.data()` and `setData()`; it never sets `database:`, which only the person's click does. A reader without the app keeps the fence as code, byte for byte, and Kioku shows "Needs the Habits app" in its place. The block is the app's own UI, so its YAML stays out of sight: a click on it selects it, as on an embed, and Edit YAML in its block menu, or Enter on the selected block, opens the YAML in a popover under it, as an equation's TeX, where Enter is Done and Shift+Enter a new line. An edit there is one Undo step like the app's own writes. The blocks join the editor's registry beside the built-ins, so they are in the `/` menu, Turn into and the blocks agents read, with the examples their manifest gives.

### One block's own state

A block that keeps something of its own on the device, such as a running timer, asks `kioku.block.id()` and keys `kioku.storage` by it. The id is the block's page and its anchor, `focus.md#^code`, the address a link to the block has: the first time a block asks, Kioku gives its fence an anchor through Rust, ` ```example.focus.timer@1 ^code `, as Copy link to block does. A block that never asks gets none, and `context.instance.id` is `null` until it has one.

The anchor is the body spec's identity of a block already ([section 8.4](../crates/kioku-markdown/SPEC.md#84-block-anchors)), so it needs no hidden registry and no new rule: writers keep it as the block is edited and moved within its page, and never give one to a copy, so a duplicated timer starts afresh rather than sharing the original's. An `id:` key in the fence's YAML would travel with a copy and need its own rule against duplicates, and an id derived from the block's place or content changes as the page around it does. Moving the block to another page changes its id, which loses what the device kept for it, as a moved embed's link is pointed again.

A database view whose `type:` names an app's view, `type: example.habits.year`, shows the app's page in the view's place, offered beside Table and Board in the view's `+` menu and its Layout settings. Rust works the view's rows out as a table's, so its filters and sorts hold: the page's `kioku.rows.query` adds its own filter to the view's and its sort replaces the view's. A reader without the app shows the view as a table and keeps its `type:`.

## Databases

A manifest's `databases:` names the shapes of database the app works with by the property types they need, `days: [date, checkbox]`. A block offers the workspace's databases that fit and is connected with one click; a view is connected to its own database. The page reads the connected database's properties by their real names from `kioku.context.database`, so there is no mapping of keys to columns to keep.

## Asking before an app runs

An app runs only once the person allowed it on this device. Its block or view shows a card in its place, as Notion's embeds wait for a click: what the app will do, one line per permission with the developer's reason, and Allow or Not now. An app that asks for nothing runs without the card. Kioku asks again when:

- the app's permissions widen, such as a new origin or `create` on a database
- its files change outside Kioku, such as by a pull or another editor, since that is code the person hasn't seen run; a write through Kioku's own pipeline, such as `kioku mcp`'s `write_app_file`, keeps the approval, so an agent's edits show at once
- a block is connected to a database the person hasn't allowed the app

The approval is the app's permissions and a hash of its files, kept per workspace in git's folder, `<git dir>/kioku/<workspace>/`, as Kioku's other records of the device. Settings › Apps lists the apps, what each may do and whether this device allowed it, with Revoke.

## The sandbox

An app's page never runs in the window. Kioku's loopback server, the one that serves YouTube's player, serves it under `/app/<token>/`, a token per app and run. The window frames a shell of Kioku's there, whose policy lets it frame only that app's pages; the shell frames the app's page with `sandbox="allow-scripts"` and no `allow-same-origin`, so the page has an opaque origin, no cookies or storage, and no reach into the window or Rust. The page's own policy lets it load only its app's files and the runtime, and connect nowhere (`connect-src 'none'`); its frame can't navigate elsewhere, since the shell's `frame-src` refuses it. The server serves an app's files only while it is allowed.

The window hands the shell a `MessagePort`, which the shell passes to the page. Every call goes over that port, is checked against what the app declares and what the person allowed, and is answered by the window.

## The API

The runtime defines `kioku` before the page's scripts run; `kioku-app.d.ts` is its reference. Every call answers `{ ok: true, value }` or `{ ok: false, code, message }`, never a throw, and gives up after ten seconds. The message says what to change, such as the properties a database has.

- **Context**: the app, where it shows, the page or the database, the connected database's properties, the theme, whether writes are refused and today's date. It is sent again when it changes.
- **Block data**: read and write the fence's YAML. A write is one Undo step of the page. `block.id()` names this one block, see [one block's own state](#one-blocks-own-state).
- **Rows**: query, get, update and create rows of the connected database. A query's filter is a view's: the same ops, `in_group` for a status's group and `within` for a span from today among them, and `any` and `all` of them, which Rust's query takes as they are. A status property in the context carries its options' groups. A write goes through the window's own path for a cell's value or a new row, so it is one Undo step, merges with an agent's writes and is credited as the person's in Changes.
- **Open**: a row in the side peek.
- **Fetch**: a request through Rust to an origin the manifest declares, HTTPS only. Rust checks the origin again and sends no cookies, follows no redirect, and caps the time and the size of the answer.
- **Storage**: values for the app on this device, kept in the window's storage by workspace and app, and cleared by Revoke. Every block and view of the app shares them, so a block keys its own by its id.
- **Height and logs**: a block's frame follows its page's height; the page's console, errors and what its policy refused go to `kioku mcp`'s `app_logs`.

## The look

The runtime's stylesheet sets Kioku's design tokens as `--kioku-*` variables, the window's colors resolved for the theme shown, its fonts, sizes and radii, and styles plain buttons, fields and selects like the window's. A page that uses the variables follows the theme as it changes. Each frame's `color-scheme` is the window's, the shell's and the page's alike, since WebKit paints an opaque canvas behind a frame whose page has another. Icons are best as small inline SVGs in the text's color, as the Weather example draws its own, which look like Kioku's and stay sharp where an emoji's look differs by system.

## Building an app

`kioku mcp`'s `get_app_guide` gives an agent everything it needs with no other context: how an app is put together, the API's types, the manifest's schema and a whole example. `create_app` starts one from a template, `read_app_file` reads a file or lists them, `write_app_file` writes one and `delete_app_file` deletes one, `delete_app` deletes a whole app, `check_app` lists its problems, a script that doesn't parse and what its frame would refuse, and `app_logs` what its pages logged. Each write and delete goes through `pages::apply`, credited to the agent, and keeps the person's Allow as an edit through Kioku does; deleting an app forgets it. In a terminal, `kioku app new` and `kioku app check` do the same. The playground's `.kioku/apps/` holds the examples: Habits and Weather, which are also the templates, and Focus, a timer that writes a task's minutes and a Today view of the tasks due.

`check_app` parses each script with macOS's JavaScriptCore, the engine the frame runs it in, as a module: JavaScriptCore's public API checks a classic script, so the check reads the module as an async function's body in strict mode, its imports and exports written as blanks first. It runs nothing of the app, so an error at run time shows only in `app_logs` once a person opens the page; loading the pages headless, with the person's Allow still pending, is later work.

## Not yet

Background functions, an app gallery, paid apps, apps installed for one device rather than the workspace, and apps on a row's page are later work. Writes are credited to the person, not yet to the app.
