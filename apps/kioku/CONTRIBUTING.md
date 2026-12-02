# Contributing to Kioku

Thanks for helping. This guide covers setting up, the checks a change must pass, how tests are written, commits and how decisions are recorded. The [README](README.md) explains what Kioku is, the [agent guide](AGENTS.md) its principles and a map of its modules, and [architecture](docs/architecture.md) how the code works.

## Set up

Install what the [README's requirements](README.md#requirements) list, then from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @repo/kioku exec playwright install webkit
KIOKU_WORKSPACE=~/Notes pnpm --filter @repo/kioku start:dev
```

Try changes on a copy of a workspace, or on a new folder, never on notes you can't lose. `dev:web` runs the app in a plain browser against the real Rust commands, which is often quicker for UI work; drag and drop, native menus and file dialogs need the desktop app.

## Before you change something

- Read the topic doc for the area you touch, listed in the [README](README.md#docs), and the [decision](docs/decisions/README.md) behind it. A change that goes against a decision starts by updating the decision.
- Behavior that copies Notion is checked against Notion itself, not from memory, and goes into [behavior](docs/behavior.md) with its test.
- Files are the contract. A change to what Kioku writes updates the [specs](docs/workspace-format.md) first, and never rewrites people's files on its own, see [format versions](docs/decisions/format-versions.md).

## Checks

Run these from the repository root before you send a change:

```sh
pnpm --filter @repo/kioku typecheck
pnpm --filter @repo/kioku lint          # ESLint with --max-warnings 0, module boundaries included
pnpm --filter @repo/kioku test          # unit tests
pnpm --filter @repo/kioku test:rust     # Rust tests and the bindings check
pnpm --filter @repo/kioku e2e <suites>  # the e2e suites of what you changed, by file name
pnpm exec prettier --check <changed files>   # never bindings.gen.ts, which Rust writes
```

- **Bindings.** A change to a command, event or a type they use rewrites `src/environment/host/bindings.gen.ts` when `test:rust` runs. The run fails once to say so; run it again and commit the file.
- **Rust.** Format with `cargo fmt`. Debug builds optimize the dependencies and the Markdown crate, so the first build takes a few minutes longer and a big workspace opens several times faster; Kioku's own crate rebuilds as quickly as before. The Markdown crate has its own checks, see [its README](crates/kioku-markdown/README.md#tests).
- **e2e.** A full run takes a while. Run the suites for the surfaces you touched, such as `e2e tabs versions`, and the editor's checklist when you change the editor, see [testing](docs/testing.md#the-editor). `KIOKU_E2E_PORT` moves the ports when two checkouts run at once.
- **Screenshots.** A change to the look runs `e2e:visual`, see [screenshots](docs/testing.md#screenshots).
- **Performance.** A change to the editor's rendering, saving or ⌘K runs `e2e:perf` and the budgets in [performance](docs/testing.md#performance).

## Tests

Core logic gets unit tests. Behavior a person sees and does gets e2e tests.

- **Unit tests** (Vitest beside the code, Rust tests beside the command) cover rules that can be worked out without a window: parsing, merging, queries, ranking, the editor's model and saves. Name each by its observable behavior, `should …`.
- **e2e tests** drive the real app in WebKit against the real Rust commands. A test plays another app by writing files, and an agent through the real `kioku mcp`. They wait on what a person would see, never on a fixed sleep, and hold no timing budget outside `e2e:perf`, so they pass on a loaded machine, see [writing a sturdy e2e test](docs/testing.md#writing-a-sturdy-e2e-test).
- **Names say what a test checks.** A test of Notion's behavior says whether Kioku matches Notion or differs from it on purpose, see [behavior](docs/behavior.md#where-kioku-differs).
- **No churn.** A test states a rule in the terms its callers use, so a refactor that keeps the behavior keeps the test as it is: no pixel sizes, popover coordinates, wording, timings or the arguments passed to a fake. Cover what matters; don't test every combination. The screenshots in `e2e/visual.e2e.ts` are the exception, since the look is what they hold, see [testing](docs/testing.md#screenshots).
- When better logic changes an expectation, update it and say why in the commit.
- Fixtures are made up. Never commit real notes, a recording of a real Notion workspace, or anything with a name, an email or a secret in it. Checks over real pages, such as the dry run, read a folder outside the repository.

## Extending

A block, a property type, a command and a setting are the four things made to be added. [Extending](docs/extending.md) describes each by its concept, with a real example to copy from.

## Code

- The window follows the [React app structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-react.md): a module under `src/modules/` is used from outside only through its `index.ts`, and modules never import each other in a cycle. `pnpm lint` enforces both.
- Rust follows the [Rust app structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-rust.md): `app` → `modules` → `environment` → `common`, see [layers](docs/architecture/rust.md#layers).
- A new kind of change of files is a new op of `pages::apply`, never a command that writes on its own, see [adding a change](docs/architecture/writing-files.md#adding-a-change). A new command follows the steps under [commands](docs/architecture/rust.md#commands).
- Comments explain what isn't obvious from the code: a constraint, a reason, a contract. Docs describe how Kioku works now, in plain present-tense sentences, not how it came to be.
- UI text follows [writing the UI](docs/writing-ui.md), and sizes, radii, widths and layers come from the scales in `src/styles.css`, which `pnpm lint` checks in the class names and the CSS files.

## Commits and pull requests

- One change per pull request, with the problem in a sentence or two, the fix and the checks you ran.
- Commit messages read `kioku: <lowercase summary>`, adding ` (#<issue>)` when the work belongs to an issue, such as `kioku: keep a toggle open after an outside change (#51)`.
- UI changes come with before and after screenshots, and changes to motion or timing with a short recording.

## Decisions

A choice that shapes the code or the file format for longer than one change is recorded in [`docs/decisions/`](docs/decisions/README.md), one file per decision, with its context, the options considered, the decision and its consequences. Add one when you make such a choice, and update the existing one, with its `Last reviewed` date, when you change it. The [index](docs/decisions/README.md#recording-a-decision) describes the format.

## License

By contributing, you agree that your contributions are licensed under the [GNU Affero General Public License v3.0](LICENSE), like the rest of Kioku.
