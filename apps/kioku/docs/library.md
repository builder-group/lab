# The UI Library

`src/components/` is Kioku's UI library: Notion's interactions in the chrome of a native Mac app, on [Base UI](https://base-ui.com), Tailwind CSS v4 and [cva](https://cva.style). It lives in the app, behind a boundary that lets another app take the folder as it is. This page is where to start; [components](components.md) holds the rules a surface follows, and [the library's decision](decisions/ui-library.md) what it promises.

## Using it

Everything comes from one entry, `@/components`, by name: `import { Button, Menu, MenuContent, CheckIcon } from '@/components'`. Nothing reaches a part's file, and `pnpm lint` rejects a deep import. The entry lists its exports by name, grouped as the folders are, so it reads as the library's table of contents.

| Folder        | What it holds                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `tokens`      | the stylesheets, `tokens.css` on `macos.css`, and the theme contract, `THEME_TOKENS`                                     |
| `provider`    | `LibraryProvider`, which an app mounts once with its words, storage and dates, and the theme                             |
| `input`       | buttons, fields, selects, switches, check boxes, sliders, the segmented control, the emoji picker, sortable lists        |
| `overlay`     | everything that floats: menus, popovers, pickers, lists, dialogs, alerts, tooltips, and `Row`, every floating list's row |
| `display`     | what shows a value or a state: badges, chips, keys, avatars, toasts, spinners, empty states, the icons                   |
| `layout`      | the frame: cards, headers, tabs, toolbars, the floating bar, the sidebar's rows, Settings' groups and rows               |
| `date-picker` | the calendar and the date picker                                                                                         |
| `lib`         | helpers a part's user needs too, such as `cn`, dates, matching and `useScrollEdges`                                      |
| `internal`    | what parts share and nothing outside them uses: overlay classes, the track, ref and opener helpers                       |

## The vocabulary

Every part speaks the same few words, so a prop read once is known everywhere:

- **`size`** is AppKit's scale, `mini`, `small`, `regular`, `large` and `xl`, plus `auto` where a part can be only its content. Most parts take their size from their place instead, see below, and a `size` prop is for a different role, not to match a neighbor.
- **`variant`** is how a part looks, and its default is always `default`. Another axis has a name of its own: a button's `intent`, a select's `kind`, an icon button's `shape`.
- **Booleans are `isX` or `hasX`**, such as `isDisabled`, `isCurrent`, `isChecked`, `isOpen` and `hasPreview`. Each one a part draws is a `data-*` attribute of the same name, `data-disabled`, `data-current`, `data-checked`, so a stylesheet or a test reads the state the same way everywhere. A controlled value keeps React's and Base UI's names, `open`, `checked`, `value`, each with its `on…Change`.
- **Closed axes are lists**, such as `BUTTON_SIZES` and `BUTTON_VARIANTS`, exported beside the part. The part's `cva` table `satisfies` them, and Settings › Components reads them, so a new value fails typecheck until it has a style and an example.
- **Every part carries `data-slot`**, its name in kebab case, and its other states come from Base UI's attributes, `data-highlighted`, `data-popup-open`, never from state of its own.

## Tokens

A theme sets `THEME_TOKENS`, the color roles, edges, shadows and text strengths that `tokens.css`'s light block gives values and its dark block overrides, and nothing else; every other color is worked out from them. A test keeps the list and the light block equal.

Sizes are roles by place. A region, `density-*`, set by the part that frames it, gives what it holds `--control-h`, `--field-h`, `--row-h` and their bundles, and the parts read those; `Region` names a place no frame is around. [Sizes by place](components.md#sizes-by-place) has the regions. The raw steps under them, `--step-*`, `--macos-*` and the palette's hues, are private to the tokens and may change: `pnpm lint` keeps `--step-*` and `--macos-*` out of parts and modules.

## The boundary

The library imports only itself and packages, and reads only the custom properties its tokens define or its parts set. `src/components/boundary.test.ts` fails on either, an `@/` import, a relative path out of the folder, or an app token such as a page's width, so the rule holds without a reviewer. `pnpm lint` holds the rest: no words of its own, every one from a prop or `LibraryProvider`'s `labels`, and no state of the app's, see [the boundary](components.md#the-boundary).

What is Kioku's alone sits in `src/ui/`, built on the library from outside it: Kioku's logo and other products' marks, glyphs for Kioku's own concepts such as where a page opens, and the page's frame and title. The app's stylesheet, `src/styles.css`, holds the app's tokens, such as page content's scale and the settings column.

Settings › Components shows the library in two groups: the library's categories, whose examples import only `@/components`, as another app would, and Kioku's, which show the app's own parts on it. `src/modules/design/coverage.test.ts` checks both: every exported part is shown, and the library's categories reach nothing else.

## Adding a part

1. Write it in its folder: its closed axes as `as const` lists, its `cva` table that `satisfies` them, the part with `data-slot`, and its props type. A boolean prop is `isX` drawn as `data-x`, `isDisabled` passed to Base UI as `disabled` through `TWithIsDisabled`. Its words come from a prop or `LibraryProvider`'s `labels`.
2. Export it by name from `src/components/index.ts`, in its group. A helper only parts use goes in `internal/` instead.
3. Show it in its category under `src/modules/design/`, with a rule for every row; [Settings › Components](components.md#settings--components) says how.
4. Run `pnpm check`. The coverage test fails until the part is shown, and the boundary test if it reaches the app.
