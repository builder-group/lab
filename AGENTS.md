# Project Agent Guide

## Repository Context

- Lab contains experimental applications and product prototypes
- TypeScript workspaces use pnpm and Turbo across `apps/*` and `packages/*`
- `apps/kairos` is an Expo and React Native interval timer with local native Expo modules under `modules/`
- Kairos's `ios/` and `android/` directories are generated and gitignored
- `apps/kioku` is a Tauri prototype of a local-first notes app that versions plain Markdown with git and reviews agent edits as diffs; its own AGENTS.md and docs/ govern it
- `apps/learnlinesfaster` is a React Router web app deployed with the Vercel React Router adapter
- `apps/midimarble` is a Tauri macOS app (React, Rust, Rapier) that films marble-run music shorts through Blender; its own AGENTS.md and docs/ govern it
- `apps/wireframed` is a local-first web app for wiring diagrams
- `apps/yadori` is a Tauri desktop app for designing a van's wiring and plumbing
- Standalone Swift projects, `apps/derive` and `apps/selfiemirror` (an Xcode project with CocoaPods under `ios/`), are outside the pnpm workspace
- Retired apps are kept as `archive/<name>` git tags, not in the tree. To use one as a reference, open it in a temporary worktree (`git worktree add <tmp dir> archive/<name>`) and remove it afterwards; never restore or update it unless explicitly requested.
- Applications are private experiments. Preserve their behavior and local conventions without assuming published-package API requirements.

## Working Model

- Treat clarification questions as requests for explanation. Edit files only when the user asks for changes.
- Say plainly when you disagree with an idea of the user's, including something they wrote or decided earlier, think a result is weaker than they believe, or see a better option, and give the reason. Unearned agreement costs rework later.
- Follow the task's explicit constraints. More specific package or pattern guidance takes precedence over general conventions.
- Read the matching rules below and nearby implementation for the work at hand. Do not load every reference.
- For library usage, consult the relevant README sections matching the installed dependency version. For library changes, also inspect public types, the package manifest, and nearby tests.
- Follow local patterns and keep changes focused. Avoid unrelated cleanup or migrations.
- Before product behavior, native integration, or deployment changes, read the owning app README and relevant project documentation

## Git

- Read-only git commands are allowed
- Do not stage, commit, create or switch branches, push, or otherwise mutate git state unless the user explicitly asks for that specific git action
- Commit messages: `<package or area>: <lowercase summary>`, adding ` (#<issue>)` when the work belongs to an issue, e.g. `openapi-ts-router: fix path templates for express and hono (#125)`

## Pull Requests

- Open a pull request only when the user asks for one
- Title: the commit message format. Put `Resolves #<issue>` in the description when the PR closes an issue.
- Description: the problem in a sentence or two, the fix, and the checks run
- UI changes need before and after screenshots, and motion or timing changes need a short recording. Save them outside the repository, never commit them, and say where they are so they can be attached.
- One request is one pull request

## Validation

- Choose checks from the owning `package.json` or Xcode project
- Prefer focused checks such as `pnpm --filter <package> test`, `pnpm --filter <package> lint`, or `pnpm --filter <package> typecheck`. Use workspace checks for shared tooling or changes across packages.
- Do not validate routine changes with browser-driven, Playwright/Cypress-style, or manual browser e2e testing unless explicitly asked. For UI-specific tasks, ask before starting browser-based validation.
- Report checks run and relevant checks skipped

## Rules

These references capture project conventions. API details belong in package documentation.

- TypeScript, file organization, and tuple-result usage: [.agents/rules/typescript.md](.agents/rules/typescript.md)
- React components: [.agents/rules/react.md](.agents/rules/react.md)
- Application state and forms using feature libraries: [.agents/rules/state-and-forms.md](.agents/rules/state-and-forms.md)
- HTTP clients in application code: [.agents/rules/fetch-client.md](.agents/rules/fetch-client.md)
- `Cx` ownership and lifecycle: [.agents/rules/cx-pattern.md](.agents/rules/cx-pattern.md)
- Prose and comments: [.agents/rules/writing.md](.agents/rules/writing.md)
- Package READMEs: [.agents/rules/package-readme.md](.agents/rules/package-readme.md)
- Vitest tests: [.agents/rules/vitest.md](.agents/rules/vitest.md)
- Swift and SwiftUI: [.agents/rules/swift.md](.agents/rules/swift.md)

## Architecture References

Consult these when changing app structure or module boundaries.

- [React app structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-react.md)
- [Swift app structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-swift.md)

## Workflows

- Staged pre-commit review: [.agents/commands/review.md](.agents/commands/review.md)
- Maintaining or sharing this setup: [.agents/README.md](.agents/README.md)
