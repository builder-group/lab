# Components

The UI library in `src/components/`, which every surface of the window is built from, and Settings › Components, which shows it in its states with the rule each part follows. The words a surface shows and the color roles are [writing the UI](writing-ui.md)'s.

## The library

`src/components/` is the UI library: Notion's content and interactions in the chrome of a native Mac app, the Mac's look on every platform, without glass or vibrancy. Native apps are its source of truth: its sizes, type, states and dark colors are measured through AppKit and native apps on a Mac. It lives in the app for now, behind a boundary that lets it move into a package of its own without a rewrite.

Its parts are on Base UI, in groups:

| Folder        | What it holds                                                                                                                                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tokens`      | `macos.css`, what macOS draws, and `tokens.css`: the palette, the color roles of light and dark, the state fills, type, control and row sizes, icon sizes and strokes, radii, motion, layers, and the utilities and base rules the parts rely on |
| `lib`         | the library's own helpers: `cn`, dates, matching, focus and scrolling, `useScrollEdges`, `usePaneShown`                                                                                                                                          |
| `display`     | what shows a value or a state: badges, keys, avatars, chips, icons, toasts                                                                                                                                                                       |
| `input`       | what takes one: buttons, fields, the search field, selects, switches, check boxes, the segmented control, pickers                                                                                                                                |
| `layout`      | the frame: cards, headers, the sidebar's rows and tree, toolbars, the floating bar, Settings' groups and rows                                                                                                                                    |
| `overlay`     | everything that floats: `Row`, menus, popovers, lists, the menu search, dialogs, tooltips                                                                                                                                                        |
| `date-picker` | the calendar and the date picker                                                                                                                                                                                                                 |
| `provider`    | `LibraryProvider` and the theme                                                                                                                                                                                                                  |

A part's file holds its closed axes as `as const` lists, such as `BUTTON_SIZES`, its `cva` table that `satisfies` them, the part and its props type. Every part carries `data-slot`, and its states come from Base UI's data attributes, `data-highlighted`, `data-checked`, `data-popup-open`, `data-disabled`, never from state of its own. Sizes are AppKit's by name, `small`, `regular`, `large`, `xl`, mapped to the `--h-control-*` tokens.

### Tokens

`tokens.css` is one set for light and dark, which `src/styles.css` imports beside the app's own: page content's scale, which follows Notion, the editor, the diff and find in page. A theme is the two theme blocks' role values and nothing else; sizes, type, states and the chrome's font are the same in every theme.

Values come in layers. `macos.css` holds what macOS 27 draws, measured on a Mac, under AppKit's names: `NSColor`'s colors as light and dark pairs, the system fills, the grouped form's fills and rows, the control sizes and the text styles. The palette in `tokens.css` holds Kioku's own raw colors. The roles take their values from the two, and a role that differs from macOS says why in its comment, so the roles are the one place that tells where Kioku follows the Mac and where it doesn't. Parts and the app's stylesheets read roles only; `design/no-native-tokens` keeps `--macos-*` inside the library's tokens.

- **Type**: the system font, SF Pro on a Mac, at macOS's text styles with no tracking: 11/14 for secondary text, small headings and tooltips, 13/16 for the chrome's text, 15/20 for a pane's title, up to 26/32.
- **Sizes**: AppKit's control heights, 16, 20, 24 (the default), 28 and 36; rows by kind, a menu's and a picker's 24, the sidebar's and the `/` menu's 32; icons at 12 for marks, 14 in controls, 16 in rows, 18 in the sidebar and top bars, 20 for a whole thing, each with a stroke that matches SF Symbols' Regular weight at that size.
- **Two sizes the person sets**, in Settings › Preferences, as Abstand's text size and beyond macOS, which fixes its chrome at 13pt: Interface size sets `--ui-scale`, by which the chrome's text, control and row heights and icons scale, heights rounded to whole pixels and the small drawn controls, switch and checkbox, whole by `ui-scaled`; Page text size sets the app's `--page-text-scale`, by which page content's type scales. Spacing, radii and lines keep their sizes in both.
- **States**: one token each, AppKit's system fills, black in light and white in dark at one strength: `fill-subtle`, `fill-hover`, `fill-pressed`, `fill-selected`, with `separator` and `separator-strong` for lines, `selection` for selected rows and cells and `focus-ring`, macOS's ring of the accent at half strength. The accent is the Mac's accent color where the web view knows it, the system blue elsewhere.
- **One highlight**: a row of a menu, picker, select or searchable list is highlighted one way for the pointer and the keys, Notion's gray, the hover fill with the row's own colors, as every other list and button answers the pointer; a pressed row takes the pressed fill. macOS paints a menu's row in the accent, but Kioku keeps blue for what is chosen, on, focused or selected, so a highlight never reads as a choice. A picker opens with its chosen value checked and nothing highlighted, as Notion's; the highlight is where the pointer or the keys put it, and on the first match once something is typed, so Enter picks it. A list without a chosen value, such as a list of actions, opens on its first row.
- **Dark**: the page stays Notion's #191919, since page content follows Notion, inside macOS's dark sidebar gray, read from captures of native apps in dark.

### The boundary

`pnpm lint` holds what keeps the library movable:

- **Imports**: React, Base UI, cva, clsx and tailwind-merge, Lucide, frimousse for the emoji picker, and its own files. Never the app's `@/` code, state libraries or the host.
- **No words of its own**: every word a part says, a name for a screen reader, a tooltip, a placeholder, an empty list, comes from a prop or from `LibraryProvider`'s `labels`, which Kioku fills from its glossary in `KiokuLibrary`.
- **No app state**: what a part keeps on a device, the theme, the emoji picked last, goes through `LibraryProvider`'s `storage`, and what it needs to know, the day a week starts on, how the app writes a day, through the provider too; what follows the theme outside the page, a native window's, is the provider's `onThemeChange`.

The app's `@/lib` passes the library's helpers on to the app's code, so each has one home.

## The rule

A module builds its UI from the library, and asks the library for what it lacks rather than drawing its own:

- **A button is a `Button`**, `IconButton` or a row, never a raw `<button>` with its own classes: `ghost` for quiet actions, `bare` with an `auto` size for a control that is only its content, inside a row or a chip. Its size is AppKit's: `regular`, 24, the default in forms, panels, popovers, dialogs and Settings; `large`, 28, in a header or a toolbar; `small`, 20, inside a row; `xl`, 36, for the one action of an empty window. A click on one doesn't take focus, as a Mac's buttons don't, so the editor keeps its caret, a table its keys and a panel its Escape, while Tab still reaches it: WebKit focuses a clicked button only when it has a tab index, which Base UI gives every button, so the library's buttons, `renderPlainButton`, take theirs off for the moment of a press.
- **A top bar's buttons sit on plates, one height**, in the tab band, a tab's header, the peek's bar and the page panel's: macOS 27's toolbar without glass, at the tabs' 28 rather than its 36 so the 40 and 44 bars keep room above and below. A lone action is `IconButton size="large" shape="round"`, a group of actions that belong together, such as back and forward or a page's star, Page info and ⋯, shares one capsule, `ToolbarCapsule`, and every other button in the bar, a crumb or a tab, is `large` too, so nothing in one bar differs in height. Toolbars in content, over a block or a selection, are one `Toolbar` at the regular size, 28 with 24 buttons, ghost as native content toolbars and Notion's are.
- **A popup is the library's.** Base UI's popovers, menus and selects through `Popover`, `Menu` and `Select`; a popup placed by hand, such as the `/` menu at the caret, on `PopupSurface`. The `OVERLAY_*` class strings are the library's own, never a module's.
- **Every row of a floating list is one `Row`**: `MenuItem`, `PopoverItem`, `ListRow` and a select's and a picker's items are the library's `Row` on their own Base UI part, sized `menu` (AppKit's 24, for every menu, select and picker, with a search field or without) or `blocks` (32, the `/` menu), and highlighted one way for the pointer and the keys. A row of two lines, a page with where it is in the `@` menu or a match with its snippet in ⌘K, is 40; ⌘K's one-line results take the sidebar's 32, since they list the same pages.
- **A list whose focus stays elsewhere**, in a search field above it or in the editor, is `ListRow`s highlighted by `useListNavigation`. Every such list keeps one keyboard model: ↑ and ↓ move the highlight past disabled rows, round from the last row to the first except in ⌘K, the pointer highlights the row it moves over, the highlighted row stays in view, and the highlight starts again as the query changes. A plain row of actions in a popover is a `PopoverItem`.
- **A row of tools** over a selection or a hovered block is a `Toolbar`; a mode or a selection of rows is the `FloatingBar`, see [writing the UI](writing-ui.md#floating-bar).
- **A thing named in a value**, such as a related page, is a `Chip`; an option is a `Badge`. Where the value can be taken out, in an editor or a picker, its × sits inside it at its end, as Notion's chips have it, through `onRemove`.
- **Nested choices** follow one rule, below.
- **The cursor is one rule**, as in a desktop app and Notion's, set once: the arrow and the text cursor in `tokens.css`'s base, the hand in `src/styles.css`'s for page content: the arrow on every control of the chrome, buttons, rows, tabs, cards and menus alike; the text cursor in text, the browser's own in fields and the editor; and the hand only on a link inside page content, a link, a page link and its line, a bookmark and a table of contents' entry. A part never sets a cursor of its own for a control, and `design/no-pointer-cursor` keeps `cursor-pointer` and `cursor: pointer` out of the window's code and CSS. Resize edges and drags keep their own cursors.

`design/no-raw-button` in `eslint.design-tokens.js` keeps raw buttons out of modules, next to the token rules, and `pnpm lint` keeps a module's own ‹ back out of its menus.

## Nested choices

A choice that leads to more choices opens them by the kind of container it sits in, as Notion's do, so a person learns one way per kind and never sees two menus behave differently for the same reason:

| Container                                                                                                   | What a choice does                                                                                                                                                                                                                                                                             | Parts                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **A floating menu**: a column's menu, the block menu, a date picker, the workspace menu, a view's tab       | A `›` row opens a submenu beside the menu, on a short hover without taking the keys, or on a click, Enter or → with them. The menu stays open; the submenu flips to the menu's other side where the window has no room and slides to stay in it. ←, Escape or resting on another row close it. | `MenuSubmenu` in a `Menu`, `PopoverSubmenu` in a popover of rows, `ListSubmenu` in a list whose focus stays in a search |
| **A panel**: View settings                                                                                  | A `›` row replaces the panel's content with its page, under the `← Title ×` header. ← goes back a page, × and Escape close the panel, which opens on its first page again.                                                                                                                     | `PopoverHeader` on every page, `PopoverDrillItem` rows, `useDrillIn`                                                    |
| **A `⌄` choice of one value**: a sort's direction, a filter's condition, a status option's group, a setting | A list opens over the control with the chosen value on it, under the pointer, as macOS's pop-up button, or drops down under it where the window has no room; never beside it, and it closes as a value is picked. A chip's segment or a toolbar's button drops its menu down under it.         | `Select`; a chip's segment's or a toolbar button's `Menu`                                                               |
| **One item's own menu**: an option's ⋯, a filter rule's ⋯, a board column's ⋯                               | A popover at the item: beside its row in a picker, which stays open behind it, below its row in a panel, a submenu or a column's header.                                                                                                                                                       | `Popover` at the item; an option's is the database's `OptionPopover`, for every place an option is edited               |

A submenu has a safe triangle, the menu aim of macOS and Notion: while the pointer heads from a `›` row for the submenu beside it, a row it crosses on the way changes nothing, so a short diagonal never switches or closes the submenu. `PopoverSubmenu` and `ListSubmenu` take it from `useSubmenuAim`, and `MenuSubmenu` from Base UI's safe polygon. Every submenu sits the same way from its row, `SUBMENU_OFFSET`: a gap outside the menu's edge, its first row level with its row. A menu's rows abut, as AppKit's, so the pointer is always on a row.

A panel's `← Title ×` header sits apart from its rows as a header, over a line, and below the panel's first page the whole row is Back, highlighted as one row under the pointer, with × its own button at the end.

A menu's search, such as the block menu's, flattens its submenus into one list while something is typed, each match naming the submenu it comes from.

Kioku keeps Notion's rule with one difference: in Notion's Edit property each setting, such as a relation's database or a number's format, is a `›` row with a submenu of its own, a third menu beside two others. Kioku's are labeled `⌄` choices in Edit property's one column, so a property's whole setup reads at once and a choice never opens a fourth popup.

## Settings › Components

Settings lists Components while Developer tools is on, in Preferences, which a development build turns on by default. It ships in release builds too, loaded only when opened, since production CSS and the native bundle are where class strings break. Its categories follow the library's groups, and each is a part of the Settings tab, listed under Components in the sidebar and found by ⌘K as "Components: Inputs" and the like.

The page is the library's documentation as much as its gallery:

- **Every component its props in one line**, its closed axes with their values, then rows from sizes to variants, states, composition and live behavior.
- **Every row has a rule.** A row is a label, one line on the rule its examples follow, and the examples, which are the real parts, never look-alikes.
- **Every state pinned.** Rest, hover, pressed, keyboard focus, selected and disabled show side by side: hover, press and focus through `data-pin`, which the library's `hover`, `active`, `focus` and `focus-visible` variants match, so a pinned part draws with exactly the classes of the live state; selected and disabled through the attributes the parts already style.
- **Only what ships.** Examples show the combinations modules use; a closed axis shows each of its values, read from the component's own list, so a new value fails typecheck until it has a rule.
- **Both themes side by side.** Light, Dark or Both, whatever the app's theme: each half is a theme preview, `data-theme-preview`, which gives its inside that theme's roles, and popups opened inside it mount inside it.
- **Foundations are read live.** Color roles, states, type, radii, sizes, shadows, motion and layers come from the stylesheets as they are, so a token edited in `tokens.css` shows without a page edit.
- **Experiments apart.** A look not yet in the app sits in a section of its own, to decide by.

## Adding a component

1. Write it in its group under `src/components/` and export it from the group's index. Closed axes are `as const` lists the class table `satisfies`; its words come from a prop or `LibraryProvider`'s labels.
2. Give it a section in its category's file under `src/modules/design/`: its name, the line it is for, its props, then rows from sizes to variants, its states through `States`, composition and live behavior, each with its rule. Add it to the category's `covers`.
3. `src/modules/design/coverage.test.ts` fails until every component the library exports is covered by a category or is one of the few providers it names; `@visual` takes a shot of each category in both themes, see [testing](testing.md).
