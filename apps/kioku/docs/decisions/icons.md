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

General icons come from `@/components`, which re-exports `components/display/icons/`, and Kioku's own from `@/ui`, in `src/ui/icons/`:

- **Lucide** for every general icon, each under its `…Icon` name, such as `CheckIcon`, so none clashes with a component such as `Calendar`. The index lists the ones the window uses; a new one is added there. The library's own `glyphs.tsx` beside it holds the Mac's shapes Lucide draws as a web app's, such as the sidebar toggle and the pop-up button's chevrons.
- **Kioku's own** in `src/ui/icons/`, outside the library, which another app wouldn't take. `logo.tsx` holds Kioku's mark, `brands.tsx` holds product marks: `ClaudeIcon` in Claude's orange, `OpenAIIcon`, `CursorIcon`, `GithubIcon` and `NotionIcon` for authors, `YouTubeIcon` and `SpotifyIcon` for embeds, each with a comment naming its source and license. A site without a mark shows a Lucide icon for its kind, such as a map. `glyphs.tsx` holds glyphs Kioku draws on Lucide's 24px grid and 2px stroke, such as `OutsideEditIcon` for a change made outside Kioku.
- **Places have one icon each.** Where a page opens, the side peek, the center peek, the full page and the page panel, is drawn by `glyphs.tsx` after Notion's peek icons, the sidebar toggle's window with the page filled where it shows, the full page's, which fills the window, as a tint, since so much solid ink outweighs every glyph beside it, and named once in `PLACE_ICONS`, which every menu row, button and tooltip that opens the place shows, and a block's spec names as `side-peek` and `full-page`. Lucide's arrows and expand marks don't stand for a place, since they said three things for the full page. A later place, such as a split pane, gets its glyph and its entry there. `pnpm lint` keeps modules from importing the places' glyphs directly.
- **Types.** Every icon takes `TIconProps`, Lucide's props: `size`, `strokeWidth` and SVG attributes. A prop that takes an icon is typed `TIcon`, so Lucide's and Kioku's are interchangeable.
- **Sizes** come from where an icon sits, not from the icon: `--icon-sm` inside controls and chips, `--icon-base` and `--icon-row` in the sidebar's rows and for a page's icon in any row, a crumb and a tab alike, as Notion draws one page's icon one size in all three, where a crumb's at 14 drew an emoji of 10 beside 13px text, `--icon-lg` where an icon stands for a whole thing, and `--icon-xs` only for marks such as chevrons and a chip's remove ×. Places have their own names, `--icon-row`, `-link`, `-title` and `-header`, and a place at one of those sizes takes its value from the scale, so each size has one value. An icon's stroke comes with its size, 2 at 12 and 14px, 1.75 at 16 and 18px, 1.5 at 20px: an icon that sets its own size takes the class that sets both, `size-icon-row` and the like, and an icon sized by its part takes the pair from the part's bundle, so no place pairs a 16px glyph with a 14px glyph's stroke, which drew a table's column headers and a new tab's rows a step heavy. `design/icon-size` holds it, and `tests/e2e/shell/sizes.e2e.ts` reads every icon shown. A button sizes its icon by its own size, and a menu row sizes its own icons smaller, as Capy's do, while a page's icon in it keeps a row's size.
- **Authors** show through source-control's `ActorMark`, which picks the mark: a person's initials, an agent's product mark or its two letters, Notion's logo for an import, `OutsideEditIcon` for an outside change. See [versions and sync](../versions-and-sync.md).

## Consequences

- A product mark identifies the product and nothing more. Before Kioku is published, each mark is checked against its owner's brand guidelines, and Cursor's, which is drawn for Kioku after Cursor's cube, is replaced with Cursor's own artwork or dropped for its two letters.
- `lucide-react` is imported only by the icon module and Lucide-specific code such as `createLucideIcon`; `pnpm lint` enforces it.
- An agent Kioku has no mark for shows its two letters on its own hue, so a new agent needs no change to show.
