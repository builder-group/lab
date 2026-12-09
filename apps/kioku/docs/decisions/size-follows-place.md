# Size Follows Place, and Choosing Among a Few Is One Look

Date: 2026-12-08
Last reviewed: 2026-12-09
Status: accepted

## Context

Every sizing part chose its own size with a `size` prop that defaulted to AppKit's regular, so each call site picked a size to match its neighbors. Most were right, about two hundred props, seventy of them the default again, and the ones that weren't were the drifts people saw: the sidebar's search and Save version thinner than its rows, the `/` menu's rows taller than every other menu's, the page panel's lists at 28 beside the sidebar's 32. A menu opened from the tab band had to be told it wasn't a bar.

The library also drew the current one of a set two ways, a rule from the third round of refinement: a choice of value, such as Theme, as macOS's segmented control filled with the accent, and tabs that switch what a pane shows with the selected gray. The accent made a quiet choice the loudest thing in its row, and the window's own tabs, unselected ones on the bare band, read poorly beside its round plates.

## Options Considered

- **Keep the props and fix the drifts one by one.** The smallest change, but every new call site chooses again, and nothing says which size is right where.
- **A React context for the size.** SwiftUI's `controlSize` environment, but a popup in a portal would take the size of what opened it, and every sizing part would need a hook.
- **CSS custom properties that inherit, set by regions.** A popup's surface is its own place, as native's menus are; no part re-renders; a size prop stays as an override that sets the same properties. Chosen.
- **Two looks for the current one of a set.** Kept the distinction between a value and a view visible, at the cost of the accent where nothing is on and of two recipes for one gesture.
- **One look, a track with the current option raised.** What macOS 27's segmented control and Safari's tab bar without glass both draw. Chosen; roles and keys still tell a value from a view.

## Decision

- **Size follows place.** A region, set by the part that frames it, decides the size of the controls, fields and rows it holds: a bar, the sidebar, a side surface's body, a popup, a dialog, ⌘K's palette, a page, and a pane everywhere else. Parts read `--control-h`, `--field-h` and `--row-h` with their bundles, a row holds the small controls, and a `size` prop is an override for a different role, `xl` for the one action of an empty window, `auto` for a button that is only its content, anything else with its reason in a `// size:` comment, which `design/region-size` asks for. See [components](../components.md#sizes-by-place).
- **The sidebar follows the Mac's sidebar size.** Small, Medium or Large sets the sidebar's and the page panel's rows, labels and icons, as it sets every native sidebar's, while its bands and insets stay one size; a pane's lists keep a fixed 32, as native panes do. Emoji take a scale per region, measured so their ink matches an icon's beside them.
- **Sizes are roles, steps are private.** Whether a size is a role or a coincidence shows in its name: a part or a module reads a region's `--control-h`, `--field-h` or `--row-h`, or a role for one concept wherever it sits, such as Notion's property line, a group's label or a content toolbar's height, and the raw steps under them, `--step-*`, never leave `tokens.css`, which `design/no-raw-steps` holds without exception. A concept drawn by hand in several places becomes a part, such as `ContentRow` for a row of content that is one target. `design/region-size` still asks for a `// size:` reason where a module means a fixed height. When the property line changes, one token moves, not every line that draws it.
- **Glyphs follow their role, the stroke with the glyph.** An icon-only button draws one of four recipes, the window's bar glyph, a content toolbar's tool, an action of a row, a card, a popover or a pane, and a disclosure, each a size, the stroke that goes with that size and a color at rest, as one utility a control size or a part takes. A size from one place and a stroke from another drew a heavy ⋯ in the sidebar's rows, and a ⋯ came in six looks.
- **A plate in a group is concentric with it.** Inside a visible capsule, track or toolbar, a button's fills sit `--group-inset` inside its box with the group's corner less the inset, as macOS 27's grouped toolbar items, and its box keeps its size, so nothing moves and the boxes meet with no gap for the pointer to fall into. A toolbar padded its plates in its own edge first, 2px apart, a third way to draw the same inset; it now draws them as a capsule does, 4px apart. The inset is one token for every size, `--group-inset`, rather than macOS's, which grows with the capsule: one rule is visible everywhere, and it shows the track all round the plate, where a hairline inset read cramped against a light window tab. It was a value per control size first, which a segmented control took from whichever ancestor set a size; one token on `:root` leaves nothing to inherit. A lone button, menu rows, the sidebar's and a list's rows and the emoji grid aren't plates in a group and keep their own fills.
- **One bar of tools, on a plate only over content.** Every row of tools is `Toolbar`, the floating bar at a page's foot included, which drew 24px buttons with muted 14px glyphs on a 40px bar of its own, so a person saw two bars within a minute. It sits on a plate where something busy is under it, an image, an embed, a PDF or selected text, and is bare and muted in a block's own empty padding, code's, a diagram's and a file row's, as Notion's: the padding already keeps the tools off the content, so a plate there was only noise.
- **Choosing among a few is one look.** A track on the control fill, a capsule in a bar, with the current option raised on its own fill and no accent: `SegmentedControl` for a value, `Tab` on a `TabTrack` for what a pane shows, the window's tabs with New tab on the band's. A database's views keep Notion's text tabs: they are page content, many and scrolling, and a track around them would be heavy. This retires the rule that drew a value and a view two ways.

## Consequences

- The sidebar is the one place whose size a setting outside Kioku changes; the e2e tests pin it to Medium and check all three.
- A new part sized by its place needs no size prop, and a frame that is a new kind of place adds a region to `tokens.css`, which a unit test holds to the same set of sizes as the others. Two places that would declare the same sizes are one region, as a dialog is a popup.
- A size with no role yet costs a token in `tokens.css` before a part can use it, which is the point: the token names what the size is.
- The size a part takes is not visible at its call site; Settings › Components shows the same parts in each region.
- Blue is left for on, checked, focused and selected, so a segmented control no longer stands out in its row.
