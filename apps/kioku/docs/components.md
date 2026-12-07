# Components

The UI library in `src/components/`, which every surface of the window is built from, and Settings › Components, which shows it in its states with the rule each part follows. The words a surface shows and the color roles are [writing the UI](writing-ui.md)'s.

## The library

`src/components/` holds the window's parts on Base UI, in groups: `display` for what shows a value or a state (badges, keys, avatars, chips, icons, toasts), `input` for what takes one (buttons, fields, switches, pickers), `layout` for the frame (cards, columns, headers, the sidebar's rows, toolbars, the floating bar, and Settings' headers, groups and rows), `overlay` for everything that floats (popovers, menus, lists, dialogs, tooltips) and `date-picker`. A part draws only from the color roles and scales in `src/styles.css`, and its closed axes, such as a button's variants or a badge's colors, are exported as lists, `BUTTON_VARIANTS` and the like, which its class table must match.

## The rule

A module builds its UI from the library, and asks the library for what it lacks rather than drawing its own:

- **A button is a `Button`**, `IconButton` or a row, never a raw `<button>` with its own classes: `ghost` for quiet actions, `bare` with an `auto` size for a control that is only its content, inside a row or a chip. Its size is AppKit's: `regular`, 24, the default in forms, panels, popovers, dialogs and Settings; `large`, 28, in a header or a toolbar; `small`, 20, inside a row; `xl`, 36, for the one action of an empty window.
- **A top bar's icon buttons are one size**, `IconButton size="large"`, in the tab band, a tab's header, the peek's bar and the page panel's: a 28px box with an 18px icon and no bezel, as macOS's toolbar items, so the bars beside each other never differ.
- **A popup is the library's.** Base UI's popovers, menus and selects through `Popover`, `Menu` and `Select`; a popup placed by hand, such as the `/` menu at the caret, on `PopupSurface`. The `OVERLAY_*` class strings are the library's own, never a module's.
- **Every row of a floating list is one `Row`**: `MenuItem`, `PopoverItem`, `ListRow` and a select's and a picker's items are the library's `Row` on their own Base UI part, sized `menu` (AppKit's 24), `picker` (Notion's 28, for a list with a search field) or `blocks` (32, the `/` menu), and highlighted one way for the pointer and the keys, `--menu-highlight`.
- **A list whose focus stays elsewhere**, in a search field above it or in the editor, is `ListRow`s highlighted by `useListNavigation`. Every such list keeps one keyboard model: ↑ and ↓ move the highlight past disabled rows, round from the last row to the first except in ⌘K, the pointer highlights the row it moves over, the highlighted row stays in view, and the highlight starts again as the query changes. A plain row of actions in a popover is a `PopoverItem`.
- **A row of tools** over a selection or a hovered block is a `Toolbar`; a mode or a selection of rows is the `FloatingBar`, see [writing the UI](writing-ui.md#floating-bar).
- **A thing named in a value**, such as a related page, is a `Chip`; an option is a `Badge`. Where the value can be taken out, in an editor or a picker, its × sits inside it at its end, as Notion's chips have it, through `onRemove`.
- **Nested choices** follow one rule, below.
- **The cursor is one rule**, set once in `src/styles.css`'s base, as in a desktop app and Notion's: the arrow on every control of the chrome, buttons, rows, tabs, cards and menus alike; the text cursor in text, the browser's own in fields and the editor; and the hand only on a link inside page content, a link, a page link and its line, a bookmark and a table of contents' entry. A part never sets a cursor of its own for a control, and `design/no-pointer-cursor` keeps `cursor-pointer` and `cursor: pointer` out of the window's code and CSS. Resize edges and drags keep their own cursors.

`design/no-raw-button` in `eslint.design-tokens.js` keeps raw buttons out of modules, next to the token rules, and `pnpm lint` keeps a module's own ‹ back out of its menus.

## Nested choices

A choice that leads to more choices opens them by the kind of container it sits in, as Notion's do, so a person learns one way per kind and never sees two menus behave differently for the same reason:

| Container                                                                                                   | What a choice does                                                                                                                                                                                                                                                                             | Parts                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **A floating menu**: a column's menu, the block menu, a date picker, the workspace menu, a view's tab       | A `›` row opens a submenu beside the menu, on a short hover without taking the keys, or on a click, Enter or → with them. The menu stays open; the submenu flips to the menu's other side where the window has no room and slides to stay in it. ←, Escape or resting on another row close it. | `MenuSubmenu` in a `Menu`, `PopoverSubmenu` in a popover of rows, `ListSubmenu` in a list whose focus stays in a search |
| **A panel**: View settings                                                                                  | A `›` row replaces the panel's content with its page, under the `← Title ×` header. ← goes back a page, × and Escape close the panel, which opens on its first page again.                                                                                                                     | `PopoverHeader` on every page, `PopoverDrillItem` rows, `useDrillIn`                                                    |
| **A `⌄` choice of one value**: a sort's direction, a filter's condition, a status option's group, a setting | A list drops down under the control, over what is below, never beside it, and closes as a value is picked.                                                                                                                                                                                     | `Select`; a chip's segment or a toolbar's button opens a `Menu` the same way                                            |
| **One item's own menu**: an option's ⋯, a filter rule's ⋯, a board column's ⋯                               | A popover at the item: beside its row in a picker, which stays open behind it, below its row in a panel, a submenu or a column's header.                                                                                                                                                       | `Popover` at the item; an option's is the database's `OptionPopover`, for every place an option is edited               |

A submenu has a safe triangle, the menu aim of macOS and Notion: while the pointer heads from a `›` row for the submenu beside it, a row it crosses on the way changes nothing, so a short diagonal never switches or closes the submenu. `PopoverSubmenu` and `ListSubmenu` take it from `useSubmenuAim`, and `MenuSubmenu` from Base UI's safe polygon. Every submenu sits the same way from its row, `SUBMENU_OFFSET`: a gap outside the menu's edge, its first row level with its row. A menu's rows abut, as AppKit's, so the pointer is always on a row.

A panel's `← Title ×` header sits apart from its rows as a header, over a line, and below the panel's first page the whole row is Back, highlighted as one row under the pointer, with × its own button at the end.

A menu's search, such as the block menu's, flattens its submenus into one list while something is typed, each match naming the submenu it comes from.

Kioku keeps Notion's rule with one difference: in Notion's Edit property each setting, such as a relation's database or a number's format, is a `›` row with a submenu of its own, a third menu beside two others. Kioku's are labeled `⌄` choices in Edit property's one column, so a property's whole setup reads at once and a choice never opens a fourth popup.

## Settings › Components

Settings lists Components while Developer tools is on, in Preferences, which a development build turns on by default. It ships in release builds too, loaded only when opened, since production CSS and the native bundle are where class strings break. Each category is a part of the Settings tab, listed under Components in the sidebar and found by ⌘K as "Components: Inputs" and the like.

The page is the library's rulebook as much as its gallery:

- **Every row has a rule.** A row is a label, one line on the rule its examples follow, and the examples, which are the real parts, never look-alikes.
- **Only what ships.** Examples show the combinations modules use; a closed axis shows each of its values, read from the component's own list, so a new value fails typecheck until it has a rule.
- **Both themes side by side.** Light, Dark or Both, whatever the app's theme: each half is a theme preview, `data-theme-preview`, which gives its inside that theme's roles, and popups opened inside it mount inside it.
- **Foundations are read live.** Color roles, type, radii, sizes, shadows, motion and layers come from the stylesheets as they are, so a token edited in `styles.css` shows without a page edit.
- **States are pinned** with the attributes components already style, such as `data-highlighted` and `data-popup-open`; hover and keyboard focus are left to the pointer and Tab, which the visual test drives.

## Adding a component

1. Write it in its group under `src/components/` and export it from the group's index. Closed axes are `as const` lists the class table `satisfies`.
2. Give it a section in its category's file under `src/modules/design/`: its name, the line it is for, then rows from sizes to variants, states, composition and live behavior, each with its rule. Add it to the category's `covers`.
3. `src/modules/design/coverage.test.ts` fails until every component the library exports is covered by a category or is one of the few providers it names; `@visual` takes a shot of each category in both themes, see [testing](testing.md).
