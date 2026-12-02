# Versions Are Git Commits

Date: 2026-11-27
Last reviewed: 2026-11-30
Status: accepted

## Context

People need a history they can trust, a way to go back, sync between their own devices without a Kioku server, and a clear record of what an agent changed. Kioku also needs to keep facts about a workspace that aren't content: which text it wrote last, which agent wrote what, the search index, and the pages a device already made from repeating templates.

The approach needs to:

- keep history in a format other tools read, so leaving Kioku keeps it
- sync through any remote the person already has, with the credentials they already use
- keep Kioku's own records out of the content, so they are never committed or synced
- work in a folder that is already a repository, or inside one, and in linked worktrees

## Options Considered

### Kioku's own history store, or CRDT sync

A store of snapshots or operations, such as Automerge, gives fine-grained history and merging without conflicts. Not chosen because it needs a sync service, history would be unreadable without Kioku, and it adds a second truth beside the files.

### libgit2, through the `git2` crate

Git inside the process, with no external tool. Not chosen because pushes and pulls would need their own credential handling (Keychain, SSH agent, helpers) and would behave differently from the person's own `git`, and it brings a C dependency into the build.

### The system `git` command line

Kioku runs `git` as the person would. Credentials and configuration work as they do in a terminal, with no setup in the app. The cost is that `git` must be installed, and every call starts a process.

This is the current fit.

## Decision

- A version is an ordinary git commit on the workspace's current branch, made at natural breaks or on ⌘S. Sync merges with the remote and pushes, using the person's own credentials, see [sync merges, and asks only about what doesn't merge](sync-merges-and-asks.md).
- Kioku runs the system `git` CLI through one wrapper, `src-tauri/src/environment/git.rs`. Saving versions, listing them and blame are `modules/history`, sync is `modules/sync`.
- Git runs without the repository's hooks, so a formatter hook never rewrites a page as it is saved and a hook that hangs never holds a write. A version is built in an index of its own, so what the person staged with git stays staged and out of it.
- A folder in no repository gets `git init`. A folder inside a repository's checkout uses that repository and gets none of its own.
- Kioku's records live in the checkout's git folder, `<git dir>/kioku/<workspace>/`: the trust record, agents' attribution, the index, the repeats this device made and the lock every write takes. Refs under `refs/kioku/` keep the blobs they name from git's gc. Sync pushes only the branch.

## Consequences

- History, blame and diffs are readable with any git tool, and leaving Kioku keeps them.
- `git` must be installed. Sync uses the remote's credentials as git finds them, see [sync signs in with the system's git](sync-with-the-systems-git.md).
- Calls are batched to stay below argument limits, such as 500 paths per `status` or `hash-object`, and the watcher skips git's own files so Kioku's `git status` doesn't wake it.
- The records sit outside the working tree, so they are never committed, never synced and never seen by other tools. Each worktree keeps its own, git removes them with the worktree, and their blobs share the repository's object store.
- The records are per device. A second device starts with a fresh index and trust record from the same versions.
- A workspace inside a larger repository makes versions on that repository's branch: what is staged outside the folder stays staged, and sync merges the whole branch.
- Hooks the person relies on, such as Git LFS's `pre-push`, don't run for Kioku's versions and syncs.
