# Kioku workspace format: compatibility

This is how a reader takes files other tools made, such as Obsidian's vaults, GitHub's READMEs and Notion's export, beyond the [workspace format](SPEC.md): pages without `title:`, names that aren't slugs, links by a short path or a title, and `aliases`. A writer keeps these as they are until a change of its own touches them, and then writes the format's forms. What a reader accepts inside a page's body is the [body's compatibility](../kioku-markdown/COMPATIBILITY.md). Examples are as the format spec's section 1 defines them.

## 1. Titles

A page without `title:` takes its title from the first of these:

1. a level-1 heading, ATX or setext, that is the body's first block, which then isn't shown as a block
2. the file name without `.md`, as it is, so Obsidian's `Garden plan.md` reads as "Garden plan"

- A writer writes `title:` into such a page only when its title changes. Editing other blocks adds no frontmatter.
- A title read from a heading or a file name is text: its words are as written, and a writer writing it into `title:` escapes what would read as a mention or a link there (format spec, section 4).
- When a title read from a heading changes, the heading moves into `title:`, as its text without inline syntax or attributes. That is a change of the title, not of a block.
- With `title:` present, a leading heading is an ordinary heading.

A README from another tool keeps its heading and gets no frontmatter when only its text is edited:

<a id="read-title-heading"></a>

```md
# Project

Install with `make`.
```

Reads: `readme.md` is titled "Project". After the paragraph is edited:

<a id="ex-title-heading-edited"></a>

```md
# Project

Install with `make install`.
```

Writes: `read-title-heading` with its paragraph edited

<a id="read-title-file-name"></a>

```md
Beds go in after the last frost.
```

Reads: `Garden plan.md` is titled "Garden plan"

## 2. Names

- A file or folder whose name isn't a slug, such as `Garden plan.md` or `Notes/2026 Q1/`, is read as it is and keeps its name until its title next changes, when it takes its title's slug (format spec, section 3).
- Names compare as the format spec's section 3 says, so a link or a `database:` names `Garden plan.md` in any letter case.

## 3. Links

Other tools write a link's target by a file name alone, by the end of a path, or by a title. A reader resolves every target, its own full paths included, by the first of these steps that finds a page, comparing names as the format spec's section 3 says:

1. the page at that path from the workspace's root, whatever any page is titled
2. in a database's row, a row of the same database with that file name
3. a page whose path ends with the target after a folder separator, where a template counts only when no other page does
4. a page whose title's words (format spec, section 4), or one of whose `aliases`, is the target, where a template counts only when no other page does

- The link is **ambiguous** when the deciding step finds more than one page, or when step 2 or 3 finds one page and step 4 another. A reader says so and doesn't pick one.
- When no page matches, the same steps find a database by its folder path, its folder's name or its title's words, when only one database has it.
- A Markdown link to a `.md` file, `[Wiring](van/wiring.md)` or `[Fuses](van/wiring.md#fuses)`, its path relative to the page and percent-decoded, is a page link to that page, kept in its form.
- A writer rewrites a link in these forms only by the format spec's "Keeping links true", and then by its full path.

<a id="read-page-link-short"></a>

```md
See [[wiring]], [[Van/Wiring]] and [[van/wiring]].
```

Workspace: `van/wiring.md` "Wiring"

Reads: `[[wiring]]` names `van/wiring.md`; `[[Van/Wiring]]` names `van/wiring.md`; `[[van/wiring]]` names `van/wiring.md`

Both of these name `garden-plan.md`, whose title is "Garden plan", while no other page has that file name or title:

<a id="read-page-link-title"></a>

```md
[[garden-plan]] and [[Garden plan]]
```

Workspace: `garden-plan.md` "Garden plan"

Reads: `[[garden-plan]]` names `garden-plan.md`; `[[Garden plan]]` names `garden-plan.md`

Another tool's link names a page by its file name, and another page has that title:

<a id="read-page-link-ambiguous"></a>

```md
[[Meeting]]
```

Workspace: `work/meeting.md` "Standup", `notes.md` "Meeting"

Reads: `[[Meeting]]` is ambiguous

The page's full path always names it, whatever another page is titled:

<a id="read-page-link-full-path"></a>

```md
[[work/meeting]] and [[meeting]]
```

Workspace: `work/meeting.md` "Standup", `meeting.md` "Plans", `notes.md` "Meeting"

Reads: `[[work/meeting]]` names `work/meeting.md`; `[[meeting]]` names `meeting.md`

**Elsewhere.** Obsidian resolves links by file name and path, and shows the target as written unless the link has a label. It doesn't resolve a link by `title:` or by an alias it doesn't read.

## 4. Aliases

- `aliases` in a page's frontmatter lists other names for it, as Obsidian's do: a list, or one name, each trimmed, empty ones left out. A writer writes it as a list `[a, b]`, each a valid link target.
- Links match an alias as they match a title (section 3, step 4).

<a id="read-page-link-alias"></a>

```md
See [[GP]].
```

Workspace: `garden-plan.md` "Garden plan" also "GP"

Reads: `[[GP]]` names `garden-plan.md`

## 5. Filters

- Only `$this` names the page holding a view block (format spec, section 7.6). A reader takes no other spelling for it: the value `this` names a row called "this", as any other word names its row. A row may have that name, and a form never takes a new meaning (format spec, section 9).
