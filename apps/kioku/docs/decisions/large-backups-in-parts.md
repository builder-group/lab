# Large Backups Go Up in Parts, Without LFS

Date: 2026-11-30
Last reviewed: 2026-11-30
Status: provisional

## Context

A Notion import with its media can be several GB in one version: a real one was 3 GB. Hosts limit what a push may carry. GitHub refuses a push over 2 GB and any file over 100 MB, recommends repositories under 1 GB and strongly under 5 GB, and other hosts set their own limits.

[Media in plain git](media-in-plain-git.md) keeps media as plain files in versions. The backup has to get such a workspace onto the host, or say plainly why it can't.

## Options Considered

### Git LFS for large files

Large files become pointers in versions and their bytes go to the host's LFS store, one request per file, outside the push's size limit. Not chosen for now because `git lfs` isn't on a Mac by default, moving files already in versions to LFS rewrites history, LFS storage on GitHub is metered, and every sync would gain a second way to fail. The media decision keeps room for it behind the same relative paths.

### Fail with a message only

Simple, but a first backup of an import over 2 GB could then never reach GitHub, with nothing the person can do in Kioku.

### Push in parts

Before pushing versions larger than 1 GB, Kioku uploads their files in parts of at most 1 GB, each part a commit of just those files on a branch of its own, `kioku-upload`, built on the part before. The remote then has those files, so the push of the versions carries only what the parts left out, and the branch is deleted after. Plain git, any host.

This is the current fit.

## Decision

- A push estimates what it sends from the files in versions the remote doesn't have. Over 1 GB, it goes up in parts first, as above (`sync/remote.rs`, `push_in_parts`).
- For a GitHub remote, a file over 100 MB in versions to push stops the sync before uploading, naming the file: GitHub can't hold it, and the version that holds it stays in history.
- A host's refusal of an upload or a file as too large reads as such, in plain words, whatever the host.

## Consequences

- A first backup of a large import reaches GitHub in parts. Each part is a push of its own, so a slow connection that drops partway keeps the parts already sent.
- A file over 100 MB can't go to GitHub at all. The person keeps it out of the workspace or backs up to another host. Taking it out of the history isn't something Kioku does.
- The `kioku-upload` branch shows on the host while a large backup goes up, and is deleted once the versions are pushed.
- Large repositories stay large: GitHub's guidance on repository size still applies, and cloning one on another device takes as long as its size.
