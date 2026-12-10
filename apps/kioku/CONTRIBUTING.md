# Contributing to Kioku

Thanks for helping. This guide covers setting up, the checks a change must pass, how tests are written, commits and how decisions are recorded. The [README](README.md) explains what Kioku is, the [agent guide](AGENTS.md) its principles and a map of its modules, and [architecture](docs/architecture.md) how the code works.

## Set up

Install what the [README's requirements](README.md#requirements) list, then:

```sh
git clone https://github.com/builder-group/lab.git
cd lab/apps/kioku
pnpm install --frozen-lockfile --filter @repo/kioku
pnpm exec playwright install webkit
KIOKU_WORKSPACE=~/kioku-notes pnpm start:dev
```

Try changes on a copy of a workspace, or on a new folder, which Kioku makes, as `~/kioku-notes` here, never on notes you can't lose. `dev:web` runs the app in a plain browser against the real Rust commands, which is often quicker for UI work; drag and drop, native menus and file dialogs need the desktop app.

## Before you change something

- Read the topic doc for the area you touch, listed in the [README](README.md#docs), and the [decision](docs/decisions/README.md) behind it. A change that goes against a decision starts by updating the decision.
- Behavior that copies Notion is checked against Notion itself, not from memory, and goes into [behavior](docs/behavior.md) with its test.
- Files are the contract. A change to what Kioku writes updates the [specs](docs/workspace-format.md) first, and one an older reader would misread brings a new version of the format, see [format versions](docs/decisions/format-versions.md).

## Checks and tests

Run `pnpm check` after every change and `pnpm check:full` before you send one. [Testing](docs/testing.md) lists what each tier runs, the single checks and when to run the screenshots and budgets, and says how a test is written: what goes where, its name, its fixtures and how an e2e test stays sturdy. The generated bindings follow [commands](docs/architecture/rust.md#commands). A dependency's license must be compatible with the AGPL, see [the license decision](docs/decisions/license.md).

## Extending

A block, a view layout, a property type, a command and a setting are the five things made to be added. [Extending](docs/extending.md) describes each by its concept, with a real example to copy from.

## Code

- The window follows the [React app structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-react.md): a module under `src/modules/` is used from outside only through its `index.ts`, and modules never import each other in a cycle. `pnpm lint` enforces both.
- Rust follows the [Rust app structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-rust.md): `app` → `modules` → `environment` → `common`, see [layers](docs/architecture/rust.md#layers).
- A new kind of change of files is a new op of `pages::apply`, never a command that writes on its own, see [adding a change](docs/architecture/writing-files.md#adding-a-change). A new command follows the steps under [commands](docs/architecture/rust.md#commands).
- Comments explain what isn't obvious from the code: a constraint, a reason, a contract. Docs describe how Kioku works now, in plain present-tense sentences, not how it came to be.
- UI text follows [writing the UI](docs/writing-ui.md), and sizes, radii, widths and layers come from the scales in the UI library's `src/components/tokens/tokens.css`, and page content's from `src/styles.css`, which `pnpm lint` checks in the class names and the CSS files.

## Commits and pull requests

- One change per pull request, with the problem in a sentence or two, the fix and the checks you ran.
- Commit messages read `kioku: <lowercase summary>`, adding ` (#<issue>)` when the work belongs to an issue, such as `kioku: keep a toggle open after an outside change (#51)`.
- UI changes come with before and after screenshots, and changes to motion or timing with a short recording.

## Decisions

A choice that shapes the code or the file format for longer than one change is recorded in [`docs/decisions/`](docs/decisions/README.md), one file per decision, with its context, the options considered, the decision and its consequences. Add one when you make such a choice, and update the existing one, with its `Last reviewed` date, when you change it. The [index](docs/decisions/README.md#recording-a-decision) describes the format.

## License

By contributing, you agree that your contributions are licensed under the [GNU Affero General Public License v3.0](LICENSE), like the rest of Kioku.
