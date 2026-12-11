# The UI Library Is a Package in Waiting

Date: 2026-12-10
Last reviewed: 2026-12-10
Status: accepted

## Context

Kioku's UI library grew inside the app. Its ideas held, regions that set sizes, color roles over a measured macOS layer, words through `LibraryProvider`, but its surface didn't: each part named its sizes and its default look its own way, booleans came as `disabled`, `isActive` and `isSelected` for the same few states, modules imported parts by path, and the library held Kioku's page frame, its brand marks and app tokens such as the palette's width. Nothing kept a stranger from reading an app token in a part, so the library could not leave the app without a rewrite, and a reader had to learn each part on its own.

The library needs a surface that reads the same in every part, a contract for what a theme and an app may set, and a boundary a test holds rather than a reviewer.

## Options Considered

- **Move it into a package now.** The cleanest boundary, but it adds a build, versions and a release step while the library still changes daily with the app, and the app is its only user.
- **Keep it in the app, by convention.** No cost now, and what had drifted shows the convention doesn't hold.
- **Keep it in the app with the package's contract, held by tests and lint.** The folder behaves as a package, one entry, no imports out, a named token contract, and moving it later is a matter of a `package.json`. Chosen.

## Decision

The library promises:

- **One public surface**: the named exports of `src/components/index.ts`. A file's path, `internal/`, and anything the entry doesn't name may change without notice; modules import only `@/components`, which `pnpm lint` holds.
- **One vocabulary**: AppKit's size scale for `size`, `default` for every `variant`'s default, `isX` and `hasX` booleans drawn as `data-x`, closed axes as exported `as const` lists. See [the library](../library.md).
- **A token contract**: a theme sets `THEME_TOKENS` and nothing else. The size roles a region sets, `--control-h`, `--field-h`, `--row-h` and their bundles, the `density-*` regions and the named sizes in `tokens.css` are what parts and the app read; the raw steps, `--step-*`, `--macos-*` and the palette's hues, are private.
- **No reach into the app**: no `@/` import, no relative path out of the folder, and no custom property it doesn't define or set itself, which `src/components/boundary.test.ts` holds; no words and no app state of its own, which `pnpm lint` and `LibraryProvider` hold.

It leaves to the app what only Kioku means: its marks, glyphs for its own concepts and the page's frame in `src/ui/`, its tokens in `src/styles.css`, how its own elements draw a library state, such as a table row whose menu is open, and which element scrolls a page, which `FloatingBarHost` asks for through `scrollerOf`.

## Consequences

- A new part is exported by name and shown in Settings › Components, whose library categories import only `@/components`, so the gallery can travel with the library.
- A token an app needs that the library doesn't define lives in the app's stylesheet; a library token the app overrides is a theme token or a region's role, never a private step.
- Renaming a public export or a theme token is a breaking change for an app that takes the library, even while Kioku is its only user.
- Moving the library into a package still needs its own build of `tokens.css` and a home for the gallery's kit; nothing in the code needs to change for it.
