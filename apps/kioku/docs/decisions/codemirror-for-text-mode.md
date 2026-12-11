# CodeMirror for Text Mode, Over the File's Bytes

Date: 2026-11-29
Last reviewed: 2026-12-11
Status: accepted

## Context

Kioku's files are the truth, and agents and imports write them, so a person needs to see and fix a page's exact text: frontmatter that doesn't parse, an import's leftovers, what an agent wrote, Markdown the page's editor has no form for. A database's `database.yaml` holds what its menus don't show, such as a comment, and a whole view is quicker to write there. Text mode shows the whole file as text and lets it be edited, a page's as Markdown and a database's as YAML.

It needs to:

- show and write the file byte for byte, frontmatter and line endings included
- switch back to the page without losing anything, and without re-rendering the blocks that didn't change
- take an agent's write while it is open, keeping the caret, as the page's editor does
- find text, undo its own typing, and stay smooth on pages of thousands of lines
- highlight Markdown and YAML in the code blocks' colors, light and dark

## Options Considered

### A textarea

No dependency. Not chosen because it has no highlighting, no line numbers and no way to apply an agent's write as a difference: setting its value moves the caret and empties its undo.

### Shiki over a textarea

The code blocks' highlighter under a transparent textarea. Not chosen because re-highlighting a long page after each key runs in a worker and lags behind typing, and the overlay breaks with soft wrap and IME.

### Monaco

VS Code's editor. Not chosen because it is several megabytes, needs workers of its own, and brings VS Code's look and keys into a page that should read as the page in another form.

### Serializing the page's editor, as Tolaria does

Tolaria writes its BlockNote document to Markdown on the way in and parses it on the way out. Not chosen because that round trip is lossy and needs placeholder tricks; Kioku already has the exact text on disk.

### CodeMirror 6

MIT, in separate packages, with Lezer parsers for Markdown and YAML frontmatter, search, its own history, and a viewport that renders only the visible lines. Changes are dispatched as ranges, so an outside write applies as a difference that maps the selection and the undo history.

This is the current fit.

## Decision

Text mode is CodeMirror 6 (`@codemirror/state`, `view`, `commands`, `language`, `lang-markdown`, `lang-yaml`, `search`, and `@lezer/highlight`) over the file's text as read from disk, in `src/modules/editor/file-text/`. It loads with the first use, so the page's editor never waits for it.

- Nothing is parsed or written on the way in or out: the text is what `read` returned, and saving sends the typed text through `save_page` with the text it was typed from, as the page's editor does.
- Only `\n` ends a line (`EditorState.lineSeparator`), so a `\r` stays in the text, and the text is the file byte for byte.
- Leaving hands the file to `KernelEditorCx.receive`, the path every outside change takes, so unchanged blocks keep their nodes.
- An outside write is applied as a line diff (`text-changes.ts`), outside the undo history.
- Colors come from the code blocks' Shiki themes, mapped from Lezer's tags to TextMate scopes (`highlight.ts`), as `light-dark()` pairs.
- The mode is entered and left from the ⋯, "Edit as Markdown" on a page or "Edit as YAML" on a database and "Edit as page", the View menu and ⇧⌘\. The page's bar shows no Page or Markdown switch: Notion's page has none, and the code editor with its line numbers already says which mode shows. Page and Markdown tabs in the bar were tried first and read as a second, louder control for something the ⋯ already holds; a review keeps them, since comparing a change two ways is what a review is for.
- A database's file is the same editor with YAML's syntax. Its save refuses YAML that doesn't read, since every view would go at once, so the text stays as typed and a bar says what's wrong until it reads. What reads but doesn't fit the format is written and shows as a problem where it belongs, as an agent's or another app's edit does.

## Consequences

- Kioku has two editors: ProseMirror for pages, CodeMirror for their text. They share no state; the file and the page view's save path sit between them.
- Typing in text mode isn't in the page editor's undo history after leaving, and CodeMirror's history is gone once the mode is left.
- The highlighting is Lezer's, not Shiki's, so a construct the two grammars read differently can color differently from a code block of Markdown.
- `lang-markdown` brings `lang-html` and its CSS and JavaScript parsers along, for inline HTML; they load with the mode, not with the app.

See [architecture](../architecture/editor.md#text-mode) and [behavior](../behavior.md#text-mode).
