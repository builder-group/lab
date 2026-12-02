# Commands Mix into ⌘K's Results

Date: 2026-11-30
Last reviewed: 2026-11-30
Status: accepted

## Context

⌘K finds pages, and the app has commands people reach for by name: New page, Today's page, Versions, the page's panel, Markdown mode, the appearance. They need one place to be found, with their shortcuts shown, so typing a few letters is enough even for someone who doesn't know the keys.

The three apps Kioku follows answer this differently:

- **Notion** has no command palette. Its search lists recent pages before typing and only pages for a query: "dark" and "version history" find pages that mention the words, checked in Notion on 30 November 2026. Settings and the appearance are reached from the sidebar.
- **The desktop reference** has one command menu, "Type a command or search threads…": an Actions group with shortcuts, then the matching threads.
- **VS Code** keeps two modes: Quick Open lists files, and typing `>` switches it to commands, with recent commands first and their keybindings beside them.

## Options Considered

### A `>` prefix, like VS Code

Pages and commands never crowd each other, and a command list can be long. But it is a mode to learn: someone who types "dark mode" or "versions" without the prefix finds nothing, and Notion's users don't know it.

### Commands mixed in with the pages, like the desktop reference

One field finds everything, in the same words a person would use. The cost is that commands could push pages down, and pages could push a command the person asked for out of sight, as "versions" once listed a dozen pages before Versions.

## Decision

Commands mix into ⌘K's results without a prefix. Before typing, the pages opened lately come first, then the few everyday commands. For a query of three letters or more that starts a command's name, one of the other words it is found by, or a word of either, such as "dark", "markdown", "versions" or "chang" for Versions by "changes", the person asked for the command, so the matching commands come first, as the desktop reference lists its Actions first, then the pages matching by title, then pages matching by their text. Otherwise the commands come after the pages that match by title. A query found only inside such a word, such as "hange", lists the command after the pages.

Commands are one list, `APP_COMMANDS` in `src/modules/shell/palette/app-commands.ts`. A command that is also an app menu item names it, runs through `ShellCx.run` as its shortcut does, and shows the shortcut Rust gives the menu (`MENU_SHORTCUTS`), so ⌘K, the menu and the keys can't disagree.

## Consequences

- A new command is one entry in the list; giving it a menu item gives it a shortcut in ⌘K too.
- Commands that only make sense on a page, such as Edit as Markdown, say when they are available, and show only then.
- If the list grows past what fits below the pages, a `>` mode can be added on top without changing how commands are declared.
- How pages rank is in [architecture](../architecture/index-and-events.md#the-index) and [behavior](../behavior.md#sidebar-and-search).
