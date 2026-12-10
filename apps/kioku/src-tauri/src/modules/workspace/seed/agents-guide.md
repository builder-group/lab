# Workspace guide for agents

How this workspace is laid out, the person's to change as it grows. Its pages are Markdown with a few additions of Kioku's: `:::toggle` holds blocks, `{color=red}` says how something looks, and ` ```kioku.view ` shows a database. Kioku's `get_guide` and [the format](https://github.com/builder-group/lab/tree/develop/apps/kioku/crates/kioku-markdown) say the rest.

## Layout

- `welcome-to-kioku.md` and `welcome-to-kioku/`: a short tour of Kioku, one page per part, which the person may delete
- `reading-list/`: a database with a row per book, by status, author, rating and when it was finished

Every page's title is `title:` in its frontmatter, and its file name a slug of the title.
