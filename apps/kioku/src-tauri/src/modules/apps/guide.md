# Building a Kioku app

A Kioku app adds blocks to pages and views to databases. It is a folder of plain files in the workspace, `.kioku/apps/<owner>.<name>/`: a manifest, `app.yaml`, and an HTML page with its script and styles for each block and view. There is no build step and no package to install. Kioku serves the files as they are, adds its runtime to each page, and shows the page in a sandboxed frame in the block's or view's place.

## The steps

1. Pick an id, `owner.name` in lowercase letters, digits and dashes, such as `acme.reading-log`. Start from a template with `create_app`: `blank` (a block that keeps a line of text), `weather` (a block that asks a web API) or `habits` (a block and a view over a database's rows). Its answer holds the template's files; `read_app_file` reads one back later, or lists them without a path.
2. Write `app.yaml` and the pages with `write_app_file`, one whole file per call, and remove what you don't use with `delete_app_file`, such as a template's other pages. `delete_app` removes a whole app, such as a scratch one. Writing through Kioku keeps the person's Allow, so the block in their window reloads with your change at once.
3. Run `check_app` after each change. It lists the manifest's problems, entries that are missing, a script that doesn't parse, with its line, and what the page's policy will refuse, such as an inline script or a `fetch` of its own. Fix every line it names. It doesn't run the page, so an error while it runs shows only in `app_logs`, once the person opens it.
4. Put the block on a page with `edit_page` or `create_page`, using one of the block's `examples` as a starting point, and ask the person to look. When you know which of their databases the block is for, write its folder as `database:`; without it, Kioku shows the databases that fit and Create, which makes one from your template, and the person picks. Leave a required setting out when you don't know the person's choice: the block then shows Set up, which opens its Settings. The first time, the block says the app needs their OK, with Review app, which opens the app's page in Settings › Apps, where they allow it on their device; Kioku also tells them in a toast when your app arrives. Kioku draws the block's cards itself: your page runs only once the app is allowed, connected to each database it needs and set up, so `kioku.context.database` and every required setting are there.
5. Read `app_logs` to see what the page logged: `console` output, uncaught errors and policy refusals. A call that failed says why in its result too.

## The manifest

````yaml
id: acme.reading-log
name: Reading log
version: 1.0.0
description: Minutes read each day, as bars on a page.
icon: 📚
api: 1
databases:
  days:
    label: Reading log
    description: One row per day, with a date and the minutes read.
    properties:
      Date: date
      Minutes: number
blocks:
  - name: bars
    label: Reading bars
    description: The last weeks' minutes read, a bar a day.
    keywords: [reading, chart]
    entry: bars.html
    database: days
    height: 140
    examples:
      - "```acme.reading-log.bars@1\ndatabase: reading\nweeks: 6\n```\n"
    settings:
      minutes:
        type: property
        label: Minutes
        description: The number each bar shows.
        types: [number]
        required: true
      weeks:
        type: number
        label: Weeks
        default: 4
permissions:
  - database: days
    can: [read]
    reason: Shows the minutes you logged.
````

- `databases:` names a shape of database by a template, a property name for each type it needs, `Date: date`. A database fits when it has a property of each of those types, whatever their names. The person connects a block to one of theirs that fits, or presses Create, which makes a database with the template's properties, titled with the `label`; the click writes `database: <folder>` into the block. Template types: `text`, `number`, `select`, `multi_select`, `status`, `date`, `checkbox`, `url`, `email`, `phone`, `files`. Your page reads the real property names from `kioku.context.database.properties`, so look a property up by its type, or make it a `property` setting the person picks.
- A block's `database:` names the shape it needs; a block without one needs no database. A block of several lists them, `databases: [tasks, days]`; it is connected to each in turn, its YAML keeps them as `databases: {tasks: actions, days: daily-tracking}`, `kioku.context.databases.tasks` holds each one's properties, and each `kioku.rows` call names the one it means, `{ database: 'tasks' }`.
- `settings:` declares what the person sets in the block's Settings, in the block menu, without YAML: a key per setting, which is also the key its value has in the block's data, with `type`, `label` and an optional `description`. Types: `text`, `number`, `toggle`, `date` (`"2026-12-11"`), `select` with `options: [{ value, label }]`, and `property`, a property of the connected database, limited by `types: [checkbox]`, with `database: <key>` for a block of several and `multiple: true` for a list of names. Give a `default`, or `required: true` for a setting the block can't show without; never both. A block missing a required setting shows Set up instead of your page.
- `views:` adds a layout to a database's views: `name`, `label`, `entry`, the `database` shape and its own `settings:`, which show under View settings › Layout and are kept in the view's `settings:` in database.yaml. The person picks it from the view's `+` menu beside Table and Board. To add one yourself, add a view with `type: <app id>.<name>`, such as `type: acme.reading-log.month`, to the database's database.yaml with `edit_page`, after its own views, since the first view is the one the database opens with. Its page gets the view's rows: the view's filters and sorts apply before the query's own.
- `permissions:` lists everything the app may do, each with a `reason` the person reads before allowing it. `database: <key>` with `can:` some of `read`, `update`, `create`; `network: https://api.example.com`, an HTTPS origin, or `https://*.example.com`. Ask for only what you use: widening the permissions asks the person again.
- The app's `icon:` is one emoji, such as `📚`, or the path of a square PNG, SVG or WebP image in the app's folder, such as `icon.svg`, at most 256 KB. The person sees it in Settings › Apps, beside the app's blocks in the `/` menu and in a block waiting for their OK; without one, Kioku draws the name's first letter. `check_app` says when the image is missing, too large or not square.
- `jobs:` adds code that runs in the background while Kioku is open, never while it is closed: `name`, `label`, a `description` that finishes its permission line ("adds each feed's new items to the reading list"), an `entry` module, its `database:` or `databases:`, its `settings:`, and at least one trigger: `schedule: 1h` (`30m`, `1h`, `1d`; 15 minutes to 7 days), `change: <database key>`, which runs it a short while after that database changes but never for its own writes, and `manual: true`, Run now on the app's page and your `run_app_job`. Adding a job, or changing when it runs, asks the person again. The person sets up its own database and settings on its page, under the app's.
- The app's top-level `settings:` are what its parts share, set once on the app's page on each device and read by every block and job with their own: keys as a block's, plus two types only the app's settings have. `database`, keyed by one of the app's `databases:`, is the database every part uses, so no block's YAML names it: give it when the blocks and jobs of the app work on the same data, such as a feed's reading list. `secret` is what the app needs but must never hold, such as an API token: its key is the name (`GITHUB_TOKEN`), with `label`, a `help` URL where the person gets one, and the `origin` it is sent to, which a `network` permission declares. The person pastes it on the app's page; it stays on their device. Name it in a request, never ask for its value: `kioku.fetch(url, { headers: { Authorization: 'Bearer {{secret.GITHUB_TOKEN}}' } })`, and Kioku puts it in on the way to that origin only. A part can't declare a key the app's settings have.
- A block's or view's own `icon:` is a name from Kioku's block icons, such as `calendar`, `sun`, `star`, `heart`, `globe`, `clock`, `layout-grid` or `shapes`, which shows where the app has no icon of its own.

## A block's data

A block on a page is a fenced block named by your app and block, with YAML in it:

````markdown
```acme.reading-log.bars@1
database: reading
weeks: 6
```
````

`database:` is the connected database's folder, which the page reads as `kioku.context.database` and can't change. Everything else is the block's data, its settings' values among it. Read the settings with `kioku.settings()`, which fills in each default; `kioku.block.data()` reads the same, and `kioku.block.setData({ weeks: 8 })` replaces the data, writing the YAML as one Undo step. Prefer settings for anything the person chooses, and keep the data small and readable, since people and agents edit it too.

## A page

```html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <link rel="stylesheet" href="bars.css" />
    <script type="module" src="bars.js"></script>
  </head>
  <body>
    <div id="bars"></div>
  </body>
</html>
```

```js
await kioku.ready();
const database = kioku.context.database;
const date = database.properties.find((p) => p.type === 'date').name;
const settings = await kioku.settings();
const minutes = settings.value.minutes;

async function draw() {
  const read = await kioku.rows.query({
    filter: [{ property: date, op: 'on_or_after', value: '2026-11-01' }],
    sort: [{ property: date, direction: 'ascending' }]
  });
  if (!read.ok) {
    document.body.textContent = read.message;
    return;
  }
  // read.value.rows: [{ id, title, values: { [property]: value } }]
}

kioku.on('changed', () => void draw());
await draw();
```

- Scripts and styles are files of their own: the page's policy refuses inline `<script>`, `eval`, and any file from outside the app's folder. Use `type="module"` scripts, so `await` works at the top and one file can import another with a relative path.
- The page can't reach the web itself. `kioku.fetch(url)` asks Kioku, which makes the request to a declared origin; its answer has `status`, `headers`, `text` and `json()`.
- The page has no `localStorage` or cookies. `kioku.storage` keeps values for your app on this device, shared by all its blocks and views. Keep what should travel with the page in the block's data, and key one block's own values, such as a running timer, by `await kioku.block.id()`: the block's page and an anchor Kioku writes on its fence the first time you ask, ` ```acme.timer.clock@1 ^code `, so two blocks on a page keep their own and a copy of a block starts afresh. Ask only once the block has something to keep; until then `kioku.context.instance.id` is `null`. A view keys its values by `kioku.context.page.id`.
- Every call returns `{ ok: true, value }` or `{ ok: false, code, message }` and never throws. Check `ok`, and show the `message` to the person where it helps.
- `kioku.on('changed')` says the block's data or settings, or the database's rows, changed elsewhere, such as by the person or an agent: read again what you show. `kioku.on('context')` says the theme or the connected database changed.
- A query's `filter` is a view's: `{ property, op, value }`, with `in_group` for a status's group (`todo`, `doing`, `done`), `within` for a span from today (`today`, `this_week`, `past_7_days`), `between` for two days, and `{ any: [...] }` or `{ all: [...] }` of them. A status property in `kioku.context.database.properties` has `groups`, its options by group, so an app tells done tasks without knowing their names.
- `kioku.rows.get(id)` reads one row as it is now, such as before adding to a number it holds.
- `kioku.rows.upsert({ key: 'Link', values: { Link: url, Read: false }, title })` sets the values of the row whose `Link` is that url, or makes it, so a sync keeps one row per item. It needs `update` and `create`.
- Every write to rows is credited to your app in Changes and History, where the person reviews and discards it, as an agent's edit; it is no step of the person's Undo.
- A row's id is its page; `kioku.open(id)` shows it in the side peek. A date reads and writes as `"2026-12-11"`, a checkbox as `true` or `false`.
- `kioku.context.today` is today in the person's time zone, and `kioku.context.readOnly` says writes are refused, such as in a review.

## A job

A job's entry is a module whose default export is the job. Kioku calls it with `kioku` in a hidden page, the same API but `block` and `open`, and the line it returns shows as the run's result on the app's page; a throw fails the run. A run has 30 seconds, 50 requests and 1,000 rows written, and three failures in a row turn the job off, so let a run do what fits and leave the rest to the next.

```js
/** @type {KJob} */
export default async function pull(kioku) {
  const { value: settings } = await kioku.settings();
  const answer = await kioku.fetch(settings.feed);
  if (!answer.ok) throw new Error(answer.message);
  let added = 0;
  for (const item of itemsOf(answer.value.text)) {
    const written = await kioku.rows.upsert({
      key: 'Link',
      values: { Link: item.link },
      title: item.title
    });
    if (written.ok && written.value.created) added += 1;
  }
  return `Added ${added} new items.`;
}
```

`app_jobs` says how each job stands on the person's device, and `run_app_job` asks Kioku to run a manual one within a minute while it is open; read its result with `app_jobs` and its logs with `app_logs`.

## Looking like Kioku

Kioku's stylesheet comes first in every page: plain buttons, inputs and selects already look like Kioku's, and the page's background is transparent on the page. Use its variables for anything of your own, so the app follows the person's theme as it changes:

- colors: `--kioku-text`, `--kioku-text-muted`, `--kioku-text-faint`, `--kioku-bg`, `--kioku-bg-subtle`, `--kioku-line`, `--kioku-fill-hover`, `--kioku-fill-control`, `--kioku-accent`, `--kioku-accent-text`, `--kioku-success`, `--kioku-warning`, `--kioku-error`, `--kioku-link`
- type and shape: `--kioku-font`, `--kioku-font-mono`, `--kioku-text-size`, `--kioku-small-size`, `--kioku-radius`, `--kioku-radius-box`, `--kioku-control-h`
- icons: small inline SVGs with `stroke="currentColor"`, drawn in the text's color, as the Weather example's `icons.js`; an emoji looks different on each system and blurs when scaled
- classes: `kioku-field` (a label over its input), `kioku-muted` (secondary text), `kioku-card` (a raised box), `kioku-primary` (a button that is the main action)

A block's frame takes its page's height as it changes, so let the content set it; `height:` in the manifest is only the room it keeps while loading. A view fills its place. Keep blocks quiet like Notion's: no border around the whole block, no title that repeats the page's, text at the page's size.
