# A Page's Text Is Ratios of One Body Size, 15 by Default

Date: 2026-12-09
Last reviewed: 2026-12-09
Status: accepted

## Context

Page content took Notion's sizes one by one: a 16px body, a 40px title, headings at 30, 24 and 20. Notion sets that page beside a 14pt sidebar, a step of about 1.14 from chrome to text. Kioku's chrome is the Mac's 13pt, so the same page sat a step of 1.23 above it, and its 40px title stood out as the largest thing on any screen: a page read too large next to Settings, the sidebar and the panels around it.

Apps that pair native 13pt chrome with a page keep the smaller step: Tolaria writes a 15px body with a 32px first heading in a 760px column beside a 13pt sidebar. Obsidian's default body is 16 with 13 chrome, as Kioku had.

Each size was also its own number, so trying another body meant changing a dozen values that had to stay in proportion, and nothing held them there.

## Options Considered

- **Keep Notion's sizes.** Familiar to people coming from Notion, but a page reads a size larger than the chrome around it, and the title is the loudest thing in the window.
- **Every size a ratio of one body size, the body at 16.** One value to try another body, but the same proportion as before.
- **Every size a ratio of one body size, the body at 15.** Notion's own proportion of page to chrome, kept beside the Mac's chrome, as Tolaria does. Chosen.
- **Scale the chrome up to 14 instead.** Matches Notion's step from the other side, but leaves every native pane, menu and sidebar a size off from macOS, and the chrome is what the Mac's own apps set the person's eye to.

## Decision

- `--content-body-base` is the one body size, Notion's, and `--content-body` is it times Page text size. Every size of page content is a ratio of `--content-body`, in `src/styles.css`.
- The title is 2.125 of the body, about 32, a peek's and a database's own page's 1.875, and the headings 1.75, 1.4 and 1.2, about 26, 21 and 18, so H1, H2 and H3 stay clearly apart, each a step a reader sees, and the title stays above H1.
- Code is 0.85 of the body; tables, properties and captions 0.875; meta and a card's values 0.75; a card's title 0.9375. Line boxes and rows are ratios too, rounded to whole pixels: a block's lead 1.5, a property row 2.125, a table's row 2.25.
- The page's column is 50.25 bodies, 754px at 15, Notion's 804 at 16 in proportion and Tolaria's 760. It follows the base and not Page text size, as Notion's column keeps its width as text grows.
- A box follows what it holds: a table's row holds page text, so it follows the page's scale; a database's toolbar holds chrome, so it follows Interface size.

## Consequences

- A page reads a step above the chrome, as Notion's and Tolaria's do, and the title no longer outweighs the window.
- Trying another default body is one value; Page text size still scales the whole page from it, so a person who wants Notion's 16 sets it there.
- People coming from Notion see a page a little smaller than they know at the default.
- Sizes are fractional at some steps, such as a 13.125px table; WebKit draws them cleanly, and heights are rounded so rows and lines stay on whole pixels.
