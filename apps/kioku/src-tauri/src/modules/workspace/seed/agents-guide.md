# Workspace guide for agents

How this workspace is laid out. Kioku's `get_guide` covers its tools and file format; this file is the person's to change as the workspace grows.

## Layout

- `welcome-to-kioku.md` and `welcome-to-kioku/`: a short tour of Kioku, one page per part, which the person may delete
- `journal/YYYY-MM-DD.md`: one page per day, made each day from `journal/_templates/daily.md`
- `reviews/YYYY-wWW.md`: weekly reviews with ISO week numbers, made each Monday from `reviews/_templates/weekly-review.md`
- `reading-list/`: a database with a row per book, by status, author, rating and when it was finished

Every page's title is `title:` in its frontmatter, and its file name a slug of the title.
