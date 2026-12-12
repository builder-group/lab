# Apps Are Sandboxed Pages in the Workspace

Date: 2026-12-12
Status: draft, a prototype on its own branch; each choice below waits for the owner's review

## Context

People want blocks and views Kioku doesn't have, a habit heatmap, a weather line, a year of a daily log, and want to prompt an agent to make them. [Every block follows one contract](custom-blocks.md) settled what a block declares; this settles how code that isn't Kioku's shows and changes a workspace. It has to be safe to open a workspace someone else shared, simple enough that an agent with no other context builds a working app, and keep the workspace plain files.

## Decision

Each choice with the alternative it was weighed against.

- **The name is Apps; an app has blocks and views; its manifest is `app.yaml` with `permissions`.** Notion, Shopify and Obsidian call such things apps, plugins or extensions; "apps" is the word people already use for what they install, and one word covers both what it adds. The alternative, "custom blocks", doesn't cover views.
- **Apps live in `.kioku/apps/<owner.name>/`, in the workspace.** A page using a block then works on every device the workspace is on, the app shows in Changes and goes back with a version, and an agent writes it through the one write pipeline. The alternative, apps installed per device in the app's folder, makes a shared workspace show "Needs the app" everywhere else; it stays possible later.
- **Approval is per device, never in the workspace.** It and whether the person turned the app off are kept with Kioku's other records in git's folder, so no commit, sync, import or agent can allow an app. The alternative, an allow list in `kioku.yaml`, would let anyone who can push to the workspace run code on every device.
- **Kioku asks again when permissions widen, when the app's files arrive from outside the device, and when a block is connected to a database it wasn't allowed other than by the person's click.** A write through `pages::apply` carries the approval forward, so an agent building the app through `kioku mcp` never makes the person click again while its permissions stay. The alternatives, asking on every change or only on the first run, either make building an app tiring or let a pull swap the code silently. Files an agent's own file tools write count as outside; a developer setting could relax that.
- **Apps are managed in Workspace settings › Apps, and approved there, not in the block.** The list shows each app's icon, name, line and status; its page shows what it adds and can do, with Allow on this device, Turn off and Remove app. A waiting block only says so, with Review app to the page. Obsidian, Notion, Raycast and Figma keep apps in settings, and Shopify approves an app's access where it is installed; the alternatives, a fourth mode beside Pages and Versions, which VS Code gives extensions only because they are central there, or Allow in each block, as Notion's custom blocks ask, spread one decision over every page an app shows on.
- **The block's Review app carries its database to the app's page**, so Allow there covers the database too, one click as the block's Allow was. A block naming a database the app isn't connected to on this device, as an agent or a sync wrote it, asks in place to Connect it: connecting is setting the block up, and the click is the consent, as picking a database is. The alternative, listing pending databases on the app's page, needs a scan of every page for the app's blocks.
- **Turn off keeps the approval.** An app turned off doesn't run, and Turn on runs it without asking, as a browser's extension switch; Remove forgets the approval with the folder. The alternative, Revoke, which forgot the approval, made off and never-allowed one state, and the person allowed again what they had read before.
- **An update that widens the permissions keeps the app off until allowed**, Chrome's rule, and its page marks what is new; a toast tells of it and of a new app once, with Review. Opening a workspace tells only of apps waiting again, not of every app, so a workspace with apps doesn't open with a stack of toasts.
- **The icon is one emoji or a square image in the app's folder**, Notion's and Shopify's, with the name's initial in its place without one. Rust hands the image to the window as a `data:` URL, since the app's files are served only once it is allowed, and refuses one over 256 KB. The `/` menu shows the app's icon beside its blocks, so a person sees whose they are; a block's own `icon:` from the editor's set stays for an app without one. The alternative, an icon from Kioku's set as before, looks like Kioku's own blocks rather than the app's.
- **A block is ` ```<owner>.<app>.<block>@1 `.** The body spec's identity for blocks of others, so an older reader keeps it as code byte for byte. The alternative, a container `:::`, suits blocks holding page content, which no app block does yet.
- **A database is connected by folder, `database: daily-tracking`, and apps read its real property names.** The manifest names the property types a shape needs; the person picks a database that fits. This differs from the research's Notion-style mapping of the app's keys to columns: a mapping is one more thing to set up and for an agent to get wrong, and most apps take a column the person picks in the block anyway, such as Habits' `habit:`. The alternative stays open if apps need fixed roles for several columns.
- **The sandbox is an iframe with `sandbox="allow-scripts"`, no `allow-same-origin`, a strict policy and a typed `MessageChannel` API, framed by a shell of Kioku's on the loopback server.** The shell's `frame-src` allows only the app's own path, which closes the gap of a frame navigating itself elsewhere. The alternatives: a Web Worker or a JavaScript sandbox without a DOM makes every app draw through Kioku's own components, much more to build and teach; a WebView of its own per app costs memory and isn't in the browser build.
- **The network goes through Rust, to declared HTTPS origins only, with `connect-src 'none'`.** One place checks every request, sends no cookies and follows no redirect. The alternative, letting the page connect to its declared origins under its own policy, leaves the check to each WebKit's policy handling and can't log or cap requests.
- **No build step; Kioku ships a runtime and a `.d.ts`.** An agent writes HTML and a module script and sees them run at once. The alternative, a bundler and npm packages, is what developers know but makes the first app a toolchain.
- **Writes: a block's data is its fence's YAML; a database's rows change through the window's own writes, which go through `pages::apply`.** One Undo step per action, merged with agents' writes like the person's typing. They are credited to the person; crediting the app needs a name for it in the attribution records, which is left for later.
- **The look: Kioku's design tokens as `--kioku-*` variables, the window's values for the theme shown, and a small stylesheet for plain elements.** An app looks like Kioku without importing its components. The alternative, Kioku's React components in the frame, ties apps to the window's code and versions.

Later, not part of this: background functions, a gallery or directory to find apps in, with screenshots on an app's page once there is one, paid apps, per-device installs, apps on a row's page.

## Consequences

- An app is files an agent can read, write and check like pages, and a person can diff.
- A shared workspace's apps never run until this device's person allows them, and again after code arrives from elsewhere.
- Changes shows an app's row edits as the person's until apps have a name in attribution.
- An editor keeps the block registry it started with, so a page reopens when the workspace's app blocks change.

See [apps](../apps.md) for how it works.
