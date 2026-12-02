# Media in Plain Git

Date: 2026-11-28
Last reviewed: 2026-11-29
Status: accepted

## Context

Pages hold images, videos and attachments: pasted, uploaded, or brought over by the Notion importers. In a real Notion export of about 7,000 pages, media were 89% of 917 MB: 1,590 images, a few dozen PDFs and videos, none over 20 MB, and only about 1% duplicates.

Media are part of a page, so they need to be versioned and synced with it, while a repository full of images grows large.

The approach needs to:

- keep a page and its media together, readable by other tools
- version and sync media like pages, with no service to set up
- leave room for another store later without changing pages

## Options Considered

### Git LFS for all media

Large files are pointers in git and bytes on an LFS server. Not chosen as the default because it needs `git lfs` installed and a remote that supports it, and adds a failure mode to every sync for files that are mostly small.

### An object store, such as S3 or R2

A manifest maps relative paths to content hashes, and the bytes live in a bucket. Not chosen as the default because it needs an account and keys, and moves media out of the versions people can read.

### Deduplicating on import

Measured at about 1% of the bytes, and git already stores identical files once. Not worth building.

### Plain files beside pages, committed with them

A page's media live in the folder of its name beside it, linked by relative path, and are committed and synced like pages.

This is the current fit.

## Decision

- Images and attachments are files in the folder of the page's name, `Trips/Lisbon.md` and `Trips/Lisbon/photo.png`, linked from the page by relative path. A database's go in its own folder. The importers put attachments in the same place.
- They are committed in versions and synced in plain git, like pages.
- The format never names where the bytes are stored: a page holds only the relative path. The window loads media through the app's `kioku-file:` protocol or the dev bridge's `/file/`, which serve only media inside an open workspace, through `files::read_media`.

## Consequences

- A workspace with many images makes a large repository, and a large first push. GitHub, for one, recommends keeping a repository under 1 GB and strongly under 5 GB.
- The watcher doesn't hash files over 64 MB, so they count as changed whenever they move on disk.
- Another store can come later behind the same relative paths, such as LFS for files over a size or a bucket adapter, without changing a page. Keeping media access in `files` is what keeps that possible.
- Renaming or moving a page moves its media folder and rewrites the paths, see [renaming and moving](../../crates/kioku-format/SPEC.md#2-files-and-folders).
