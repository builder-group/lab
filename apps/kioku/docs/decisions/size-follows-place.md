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
- **Heights come from tokens.** `design/region-size` also refuses a fixed height and a control height picked by hand in modules, without a `// size:` reason, so a box can't drift from its place's size.
- **A plate in a group is concentric with it.** Inside a visible capsule or track, a button's fills sit `--group-inset` inside its edge with the group's corner less the inset, as macOS 27's grouped toolbar items, and its box keeps its size, so nothing moves. The inset is one token at 1px for every size, rather than macOS's, which grows with the capsule, 2 to 4: one rule is visible everywhere, the step between 1 and 2px at the large sizes is subtle, and 1px still shows the track's edge all round. It was a value per control size first, which a segmented control took from whichever ancestor set a size; one token on `:root` leaves nothing to inherit. A lone button, menu rows, the sidebar's and a list's rows and the emoji grid aren't plates in a group and keep their own fills.
- **Choosing among a few is one look.** A track on the control fill, a capsule in a bar, with the current option raised on its own fill and no accent: `SegmentedControl` for a value, `Tab` on a `TabTrack` for what a pane shows, the window's tabs with New tab on the band's. A database's views keep Notion's text tabs: they are page content, many and scrolling, and a track around them would be heavy. This retires the rule that drew a value and a view two ways.

## Consequences

- The sidebar is the one place whose size a setting outside Kioku changes; the e2e tests pin it to Medium and check all three.
- A new part sized by its place needs no size prop, and a frame that is a new kind of place adds a region to `tokens.css`, which a unit test holds to the same set of sizes as the others.
- The size a part takes is not visible at its call site; Settings › Components shows the same parts in each region.
- Blue is left for on, checked, focused and selected, so a segmented control no longer stands out in its row.
