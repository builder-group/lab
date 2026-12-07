# One Icon Module, Lucide and Kioku's Own

Date: 2026-11-30
Last reviewed: 2026-12-05
Status: accepted

## Context

The window imported Lucide's icons straight from `lucide-react` in about ninety files, and the few icons Lucide lacks lived where they were needed: the toggle heading icons in the toggle block, an outside change as Lucide's FilePen. Authors in Versions needed marks Lucide doesn't have and never will, since it carries no brand marks: Claude, OpenAI for Codex, Cursor, GitHub and Notion for an import; so do embeds, for the sites they show.

Kioku needs:

- one place to see every icon the window uses, and to swap one
- product marks beside Lucide's icons, taking the same props and sizes
- a record of where each mark comes from, since a mark is a trademark even where its artwork is free to copy

## Options Considered

### Lucide imported everywhere, marks where they're used

What the window had. Nothing to build, but no one place lists the icons, and marks drawn in a component are hard to find and check before a release.

### An icon font or a sprite

One file of every icon. It loses Lucide's tree shaking and typed names, and needs a build step.

### One module of icons

`src/components/display/icons/`: Lucide's icons re-exported under their `…Icon` names, and Kioku's own beside them, all typed `TIconProps`.

This is the current fit.

## Decision

Icons come from `@/components`, which re-exports `components/display/icons/`:

- **Lucide** for every general icon, each under its `…Icon` name, such as `CheckIcon`, so none clashes with a component such as `Calendar`. The index lists the ones the window uses; a new one is added there.
- **Kioku's own** in two files. `brands.tsx` holds product marks: `ClaudeIcon` in Claude's orange, `OpenAIIcon`, `CursorIcon`, `GithubIcon` and `NotionIcon` for authors, `YouTubeIcon` and `SpotifyIcon` for embeds, each with a comment naming its source and license. A site without a mark shows a Lucide icon for its kind, such as a map. `glyphs.tsx` holds glyphs Kioku draws on Lucide's 24px grid and 2px stroke, such as `OutsideEditIcon` for a change made outside Kioku.
- **Places have one icon each.** Where a page opens, the side peek, the center peek, the full page and the page panel, is drawn by `glyphs.tsx` after Notion's peek icons, a window with the page filled where it shows, and named once in `PLACE_ICONS`, which every menu row, button and tooltip that opens the place shows, and a block's spec names as `side-peek` and `full-page`. Lucide's arrows and expand marks don't stand for a place, since they said three things for the full page. A later place, such as a split pane, gets its glyph and its entry there. `pnpm lint` keeps modules from importing the places' glyphs directly.
- **Types.** Every icon takes `TIconProps`, Lucide's props: `size`, `strokeWidth` and SVG attributes. A prop that takes an icon is typed `TIcon`, so Lucide's and Kioku's are interchangeable.
- **Sizes** come from where an icon sits, not from the icon: 14px inside controls, chips and breadcrumbs (`--icon-sm`), 16px in the sidebar's rows and for a page's icon in any row (`--icon-base`, `--icon-row`), 20px where an icon stands for a whole thing (`--icon-lg`), and 12px only for marks such as chevrons and a chip's remove × (`--icon-xs`). Places have their own names, `--icon-row`, `-crumb`, `-link`, `-title` and `-header`, set with `size-(--icon-row)` and the like, and a place at one of those sizes takes its value from the scale, so each size has one value. A button sizes its icon by its own size, and a menu row sizes its own icons to 14px, as Capy's do, while a page's icon in it stays 16px.
- **Authors** show through source-control's `ActorMark`, which picks the mark: a person's initials, an agent's product mark or its two letters, Notion's logo for an import, `OutsideEditIcon` for an outside change. See [versions and sync](../versions-and-sync.md).

## Consequences

- A product mark identifies the product and nothing more. Before Kioku is published, each mark is checked against its owner's brand guidelines, and Cursor's, which is drawn for Kioku after Cursor's cube, is replaced with Cursor's own artwork or dropped for its two letters.
- `lucide-react` is imported only by the icon module and Lucide-specific code such as `createLucideIcon`; `pnpm lint` enforces it.
- An agent Kioku has no mark for shows its two letters on its own hue, so a new agent needs no change to show.
