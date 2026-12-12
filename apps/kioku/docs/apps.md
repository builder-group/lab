# Apps

An app adds blocks to pages, layouts to databases' views and jobs that run in the background: a habit heatmap on a page, a Year view beside a daily log's table, a feed pulled into a reading list every hour. It lives in the workspace as a folder of plain files, `.kioku/apps/<owner.name>/`, so it travels with the workspace, shows in Changes and goes back with a version like a page. What a person allows an app stays on their device. The format is the workspace spec's [section 12](../crates/kioku-format/SPEC.md#12-apps), the manifest's schema `crates/kioku-format/schemas/app.json`, and the choices behind the design are in [apps as sandboxed pages](decisions/apps.md).

## What an app is

- **`app.yaml`**, the manifest: who the app is and its icon, the shapes of database it works with, its blocks, views and jobs, the settings they share, its secrets among them, and its permissions, each with a reason a person reads. Rust reads and checks it in `kioku-format`'s `apps` module, so the window, `kioku mcp` and `kioku app check` name the same problems.
- **Pages**, HTML with scripts and styles beside them, one per block and view, and a module per job. There is no build step: Kioku serves the files as they are, adds its runtime first in each page's head, and gives the runtime's types in `kioku-app.d.ts`, so an editor checks the calls.

## Blocks

An app's block is a fenced block named by the app and the block, ` ```example.habits.heatmap@1 `, whose body is YAML. The body is the block's data: `database:`, the database a person connected it to by folder, or `databases:`, a key per database for a block of several, and the app's own keys, its settings among them, such as `habit: Workout`. The page calls `kioku.block.data()` and `setData()`; it never sets the databases, which only the person's click does. A reader without the app keeps the fence as code, byte for byte, and Kioku shows "Needs the Habits app" in its place. The block is the app's own UI, so its YAML stays out of sight: a click on it selects it, as on an embed, and Settings › Edit YAML in its block menu, or Enter on the selected block, opens the YAML in a popover under it, as an equation's TeX, where Enter is Done and Shift+Enter a new line. An edit there is one Undo step like the app's own writes. The blocks join the editor's registry beside the built-ins, so they are in the `/` menu, Turn into and the blocks agents read, with the examples their manifest gives. In the `/` menu the apps' blocks share one Apps section, each with its app's icon and, unless the block's name holds it, the app's name muted on the right; the app's name finds its blocks.

### Settings

Settings live on two levels. What an app's parts share, such as Feeds' reading list or GitHub's token, is the app's: its manifest's top-level `settings:`, set once on its page on each device, kept in the app's state in Kioku's own folder, and read by every block and job as their own. Everything else is a part's, set where the part lives: a block's through its block menu's Settings ›, a layout's under View settings › Layout of the view that shows it, a job's on its page under the app's. The manifest decides which level a setting is, and a part can't declare a key the app's settings have.

A block, view or job declares its settings in the manifest, each by the key it keeps its value under, with a type, a label and an optional description:

- `text`, `number`, `toggle`, and `date`, a day
- `select`, one of its `options`, each a `value` and the `label` a person reads
- `property`, a property of a connected database, of the `types` given; `database:` names which of a block's databases when it has several, and `multiple: true` picks several, a list of names
- the app's own only: `database`, keyed by one of its `databases:`, the database its parts use, picked from those that fit or made from the template, and `secret`, see [secrets](#secrets); both are required unless they say otherwise

A setting has a `default`, or is `required`, which a person sets before the block shows; one can't be both, since a required setting waits for the person. Its description shows behind a `?` beside its name, so each row stays one line. The block menu's **Settings ›** is a submenu, as Turn into is, built from View settings' rows: the name on the left and the value on the right, a switch or a field written as it is left, and for a choice, a property or a day a row with › that opens its picker in place under `← Name`. A property picker offers only the connected database's properties of the setting's types. **Edit YAML** is its last row, for the rest of the body. A block missing a required setting shows one line in its place, its name and what it waits for, with **Set up**, which opens the block menu at Settings ›, or the app's page for a setting of the app's. The block menu's **“<App> settings…”** opens the app's page in Settings › Apps.

Rust works settings out, so every surface agrees: `read_app_block` fills each default, adds the app's shared values and databases, lists the required settings without a value, and counts a property setting set only when the connected database has that property. The page reads the values with `kioku.settings()`, defaults filled; a default is never written into the fence, so a change to the manifest's default reaches every block that didn't set its own. A view's settings are its rows of View settings › Layout, under a label naming the app's layout, below the layout tiles and the view's own rows, kept in the view's `settings:` in `database.yaml`, so they are the view's for everyone, as its filters are.

### One block's own state

A block that keeps something of its own on the device, such as a running timer, asks `kioku.block.id()` and keys `kioku.storage` by it. The id is the block's page and its anchor, `focus.md#^code`, the address a link to the block has: the first time a block asks, Kioku gives its fence an anchor through Rust, ` ```example.focus.timer@1 ^code `, as Copy link to block does. A block that never asks gets none, and `context.instance.id` is `null` until it has one.

The anchor is the body spec's identity of a block already ([section 8.4](../crates/kioku-markdown/SPEC.md#84-block-anchors)), so it needs no hidden registry and no new rule: writers keep it as the block is edited and moved within its page, and never give one to a copy, so a duplicated timer starts afresh rather than sharing the original's. An `id:` key in the fence's YAML would travel with a copy and need its own rule against duplicates, and an id derived from the block's place or content changes as the page around it does. Moving the block to another page changes its id, which loses what the device kept for it, as a moved embed's link is pointed again.

A database view whose `type:` names an app's view, `type: example.habits.year`, shows the app's page in the view's place, offered beside Table and Board in the view's `+` menu and its Layout settings. Rust works the view's rows out as a table's, so its filters and sorts hold: the page's `kioku.rows.query` adds its own filter to the view's and its sort replaces the view's. A reader without the app shows the view as a table and keeps its `type:`.

## Databases

A manifest's `databases:` names the shapes of database the app works with, each a template of named properties, `properties: {Date: date, Workout: checkbox}`. A database fits a shape when it has a property of each type the template has, whatever their names, which Rust works out in `fitting_databases`. A database of a `database` setting is the app's, picked on its page, so every block and job of the app uses it and no fence names it. A block's own database, not yet connected, offers the workspace's databases that fit, one click each, and **Create “<label>”**, which makes a database from the template at the workspace's top, titled with the shape's label and holding its properties, through `pages::apply` as New database does, then connects it. A view is connected to its own database.

A block may work with several databases, `databases: [tasks, days]` in its manifest entry. It asks for each in the manifest's order, and its fence keeps them by key, `databases: {tasks: actions, days: daily-tracking}`; a block of one keeps the shorthand `database: actions`. Each permission names the key it covers. The page reads every connected database's properties by their real names, from `kioku.context.databases` by key, and `kioku.context.database` is the first; a rows call names its database by key, `{ database: 'days' }`, and may leave it out when the block has one, or for a row id, whose database Kioku knows. There is no mapping of keys to columns to keep: a column the person picks is a `property` setting.

## Jobs

A job is code of the app that runs without a page in view, as Shortcuts' automations and Zapier's zaps do. The manifest's `jobs:` gives each a name, a label, an `entry` module whose default export is the job, the databases it works with, its settings, and its triggers, at least one:

- `schedule: 1h`, an interval from 15 minutes to 7 days
- `change: <database key>`, a short while after that database changes, never for the app's own writes
- `manual: true`, Run now on the app's page, and an agent's `run_app_job` over `kioku mcp`

Jobs run only while Kioku is open. When a workspace opens, a scheduled job that never ran, or whose last run is at least one interval old, runs once; then the window looks every minute. The window's clock decides, and Rust decides what is due from it and keeps how each run went, so a test's clock moves schedules.

A run is the job's module in a hidden frame of its app, the same sandbox, runtime and API as a block's but `block` and `open`, under the run's limits: 30 seconds, 50 requests and 1,000 rows written. The function's returned line is the run's result, a throw its failure; three failures in a row turn the job off, and its row says so. Runs go one at a time. `kioku.rows.upsert({ key, values })` keeps one row per item, found by the property `key`, so a sync adds what is new and updates what changed.

A job is a part under **Adds** on the app's page, saying when it runs. Its row opens its page: when it runs, how its last run went or what it waits for, Run now and Turn off, a database of its own it waits for, from those that fit or a new one from the app's template, and its own settings. When it runs is allowed with the app, so a job added by an update asks for the person's OK again: the card that asks lists it, and its row is marked New. Its setup, its runs and whether it is off are this device's, in the app's state in Kioku's own folder, so a shared workspace's apps never run on someone's device unasked and its collaborators don't all run them.

## Secrets

A `secret` setting of the app names what it needs and must not hold, such as an API token: its key is the name a request gives it, `GITHUB_TOKEN`, with a label, a `help` URL and the `origin` it is for, which a `network` permission declares. It is a password field with a lock among the app's settings, whose `?` says it is kept on this Mac only; the value is kept in the app's state in Kioku's own folder on this device, never in the workspace, its versions, sync or the Keychain, and the field never shows it again. The app names it in a request, `Authorization: 'Bearer {{secret.GITHUB_TOKEN}}'` in a header or the query, and Rust puts the value in on the way out, only to the secret's own origin; the page never holds it. A block whose app misses a required secret shows Set up, which opens the app's page.

## Adding an app from a file

A `.kiokuapp` file is a zip of an app's folder, which `kioku app pack <id>` makes. Picked with **Add from file…** in Settings › Apps, or dropped on the window, it opens one **Add app** sheet, as a browser's Add extension: the app's icon, name, author and description, what it adds and what it can do. Rust reads the file with the same checks as `check_app`, its size, files and paths kept to limits, and refuses a broken app with the reason. **Add and allow** writes the folder through `pages::apply` as the person's change, so Changes lists it and Discard takes it back, and allows the app, in one step; Cancel adds nothing. An app of the same id shows as an update, from its version to the new one, with what is new marked.

## Managing apps

An app is managed in one place, Workspace settings › Apps, as Shopify's, Obsidian's and Notion's apps are managed in their settings rather than where they show. It is a section of settings, not a mode beside Pages and Versions: managing apps is rare, and the bar's modes are for daily work.

- **The list** shows each app with its icon, name, one line and how it stands on this device: needs your OK, on, off, or has problems, which `check_app` names. Without apps, it says how to get one: an agent's `create_app`, or `kioku app new` in a terminal.
- **The app's page**, opened from its row in the list or its row under Apps in the sidebar, which is selected while it shows, with Apps or Back to the list: its icon, name, id, version and author, how it stands with the one action that changes it, its shared **settings**, what it **adds**, and what it **can** do, one line per database and per site in plain words with the developer's reason, the databases by the names of those it is connected to; a site of an app that reads rows says it can send what it reads there. **Adds** is one list, blocks, then layouts, then jobs, each in the manifest's order, with its kind's glyph in the neutral color of row icons and where it shows: "In the / menu", "In a database's Layout", or when a job runs. A part's row opens its page under the app's: a block's lists the pages it is on and a layout's the views that show it, each a link, as they are set up where they live; a job's is where it is set up. Then its folder, with Show in Finder, and **Remove app**, which asks first, then deletes the folder as the person's change through `pages::apply`, so Changes lists it and Discard brings it back; pages keep its blocks as written.
- **Arrivals.** When an app arrives, by an agent's `create_app`, a sync or a copied folder, or starts waiting again after an update, a toast says so once, with Review to its page. Opening a workspace tells only of apps waiting again, not of every app it has.

## Asking before an app runs

An app runs only once the person allowed it on this device. Until then its block or view shows one line in its place, the app's icon and name and "Needs your OK on this device", with **Review app**, which opens the app's page; nothing in the block allows anything. Allow on this device there allows the app and the database of the block or view the person came from, so one click on the page covers both. An app that asks for nothing runs without it. Kioku asks again when:

- the app's permissions widen, such as a new origin or `create` on a database: the app stays off until allowed, as Chrome disables an extension whose update asks for more, and its page marks what is new
- its files change outside Kioku, such as by a pull or another editor, since that is code the person hasn't seen run; a write through Kioku's own pipeline, such as `kioku mcp`'s `write_app_file`, keeps the approval, so an agent's edits show at once

A block or view that names a database the app isn't connected to on this device, as an agent or a sync wrote it, asks in its place to connect that one, with Connect: connecting a database is setting the block up, as picking one is, and the person's click is the consent; the app's permissions were allowed on its page.

**Turn off** on the app's page stops it on this device and keeps the approval, so **Turn on** runs it again without asking; its blocks wait meanwhile, saying it is turned off.

The approval is the app's permissions, a hash of its files, the databases it is connected to and whether it is off, kept per workspace in git's folder, `<git dir>/kioku/<workspace>/`, as Kioku's other records of the device. Removing the app forgets it and what the app kept in storage.

## The icon

`app.yaml`'s `icon:` is one emoji, `icon: 🔥`, or the path of a square PNG, SVG or WebP image in the app's folder, `icon: icon.svg`, as Shopify's apps have an image and Notion's blocks an emoji. Rust reads the image and hands it to the window as a `data:` URL, so the list shows it before the app is allowed, when the loopback server serves none of its files; an image over 256 KB isn't handed over. Without an icon, the window draws the name's first letter on an avatar's tile. The icon shows in the list, at the top of the app's page, in a waiting block, and in the `/` menu. The manifest's check names an `icon:` that is neither, and a missing image as a problem; `check_app` also says when the image is too large to show or isn't square.

## The sandbox

An app's page never runs in the window. Kioku's loopback server, the one that serves YouTube's player, serves it under `/app/<token>/`, a token per app and run. The window frames a shell of Kioku's there, whose policy lets it frame only that app's pages; the shell frames the app's page with `sandbox="allow-scripts"` and no `allow-same-origin`, so the page has an opaque origin, no cookies or storage, and no reach into the window or Rust. The page's own policy lets it load only its app's files and the runtime, and connect nowhere (`connect-src 'none'`); its frame can't navigate elsewhere, since the shell's `frame-src` refuses it. The server serves an app's files only while it is allowed.

The window hands the shell a `MessagePort`, which the shell passes to the page. Every call goes over that port, is checked against what the app declares and what the person allowed, and is answered by the window.

## The API

The runtime defines `kioku` before the page's scripts run; `kioku-app.d.ts` is its reference. Every call answers `{ ok: true, value }` or `{ ok: false, code, message }`, never a throw, and gives up after ten seconds. The message says what to change, such as the properties a database has.

- **Context**: the app, where it shows, the page or the database, the connected databases' properties by key, the theme, whether writes are refused and today's date. It is sent again when it changes.
- **Settings**: `kioku.settings()`, the block's, view's or job's settings with their defaults and the app's shared ones, see [settings](#settings).
- **Block data**: read and write the fence's YAML. A write is one Undo step of the page. `block.id()` names this one block, see [one block's own state](#one-blocks-own-state).
- **Rows**: query, get, update, create and upsert rows of a connected database, named by key when the block has several. A query's filter is a view's: the same ops, `in_group` for a status's group and `within` for a span from today among them, and `any` and `all` of them, which Rust's query takes as they are. A status property in the context carries its options' groups. A write goes to Rust's `pages::app_writes`, which checks it against the manifest and what the person connected again and writes it through `pages::apply` as the app's: Changes credits it to the app by its id, the session `app:<id>`, and History by name, as a version keeps it, with its icon, as they credit an agent, and the person reviews and discards it there. A block's or view's write is the person's click in the app, so it is a step of their ⌘Z, which the runtime passes on from the app's page outside its fields: undoing an update writes the values it replaced, again as the app's, and undoing a new row moves it to Trash. A job's writes are no step of it.
- **Open**: a row in the side peek.
- **Fetch**: a request through Rust to an origin the manifest declares, HTTPS only. Rust checks the origin again, puts in the secrets it names, sends no cookies, follows no redirect, and caps the time and the size of the answer.
- **Storage**: values for the app on this device, kept in the window's storage by workspace and app, and cleared when the app is removed. Every block and view of the app shares them, so a block keys its own by its id.
- **Height and logs**: a block's frame follows its page's height; the page's console, errors and what its policy refused go to `kioku mcp`'s `app_logs`.

## The look

The runtime's stylesheet sets Kioku's design tokens as `--kioku-*` variables, the window's colors resolved for the theme shown, its fonts, sizes and radii, and styles plain buttons, fields and selects like the window's. A page that uses the variables follows the theme as it changes. Each frame's `color-scheme` is the window's, the shell's and the page's alike, since WebKit paints an opaque canvas behind a frame whose page has another. Icons are best as small inline SVGs in the text's color, as the Weather example draws its own, which look like Kioku's and stay sharp where an emoji's look differs by system.

## Building an app

`kioku mcp`'s `get_app_guide` gives an agent everything it needs with no other context: how an app is put together, the API's types, the manifest's schema and a whole example. `create_app` starts one from a template, `read_app_file` reads a file or lists them, `write_app_file` writes one and `delete_app_file` deletes one, `delete_app` deletes a whole app, `check_app` lists its problems, a script that doesn't parse and what its frame would refuse, `app_logs` what its pages logged, `app_jobs` how its jobs stand, and `run_app_job` asks Kioku to run one within a minute while it is open. Each write and delete goes through `pages::apply`, credited to the agent, and keeps the person's Allow as an edit through Kioku does; deleting an app forgets it. In a terminal, `kioku app new` and `kioku app check` do the same, and `kioku app pack` makes a `.kiokuapp` file to share. The playground's `.kioku/apps/` holds the examples, each small enough to copy:

- **Habits**: a heatmap of the habit picked in its settings, a `property` of checkboxes, and a Year view of every habit. It and Weather are also the templates.
- **Weather**: a forecast for the latitude and longitude set in its settings, `number` settings, through `kioku.fetch`.
- **Focus**: a timer that writes a task's minutes, and a Today view of the tasks due.
- **Charts**: a bar, line or donut chart, or one number, of any database, as a block or a view, its group, measure and number picked in settings and drawn with the theme's colors.
- **Form**: fields picked in its settings, a `property` setting of several, that add a row, then say so.
- **Today**: one block over two databases, the tasks due and today's habits.
- **Feeds**: a scheduled job that pulls the RSS and Atom feeds in its settings into a reading list with `upsert`, from a database template, and a block of the latest items.
- **Repeat**: no UI; a job that a tasks database's change runs, which makes the next task when a repeating one is done.
- **GitHub**: a block of the person's open pull requests, with a token secret.

Feeds' reading list is a `database` setting of the app, which its job and its block share.

`check_app` parses each script with macOS's JavaScriptCore, the engine the frame runs it in, as a module: JavaScriptCore's public API checks a classic script, so the check reads the module as an async function's body in strict mode, its imports and exports written as blanks first. It runs nothing of the app, so an error at run time shows only in `app_logs` once a person opens the page; loading the pages headless, with the person's Allow still pending, is later work.

## Not yet

Jobs while Kioku is closed, an app gallery or directory with screenshots, paid apps, apps installed for one device rather than the workspace, and apps on a row's page are later work. A feed or site an app reaches must be a declared origin, so Feeds follows only the sites its manifest names.
