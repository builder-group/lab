# One Write Pipeline for the App and Agents

Date: 2026-11-28
Last reviewed: 2026-12-02
Status: accepted

## Context

The person, through the app, and agents, through one or more `kioku mcp` processes, change the same files at the same time. Kioku records every change it makes, so it can tell its own writes from outside changes, credit agents and bring files back.

When the app and agents write through separate code, they drift: a write made with an in-process lock means nothing to another process, a read-modify-write without a base silently overwrites an agent's edit that landed in between and credits it to the person, and a rename that rewrites links for the person can be a bare file move for an agent.

The pipeline needs to:

- give the person and agents the same checks, merges, renames and records
- hold across processes, including while the app is closed
- never overwrite a write it didn't see, and never record an outside change as someone's edit
- leave no file half written or half renamed

## Options Considered

### Writes per command, with a lock in the app

Each command writes its own way under an in-process lock. Not chosen because that lock doesn't cover `kioku mcp`, and every command repeats the checks.

### A long-running process that owns the files

The app serves writes and agents call it. Not chosen because agents would need the app running, and it adds a server to keep alive.

### One pipeline in Rust under a file lock

Every change of files is an operation of one function, run under a lock file that every process takes.

This is the current fit.

## Decision

Kioku changes a workspace's files one way: `pages::apply(root, author, ops)` in `src-tauri/src/modules/pages/apply/`, where `author` is the person or an agent with its reason. The app's commands and `kioku mcp`'s tools both build ops and call it. Under `records.lock`, held from an op's first check to its last record:

- Every write carries the text it was made from and merges three ways with a write that landed since. Where both change the same lines, it is refused or the typing wins, by the caller's merge rule.
- An outside change of a file is credited to Outside Kioku before the op writes it, so that change is never recorded as the writer's, see [outside edits are credited](outside-edits-are-credited.md).
- Every file an op changed goes into the trust record as the author's, and an agent's change into the attribution with the file as it was before.
- A file is written to a temporary file and renamed over the original. An op's checks come before its first write, and a rename that fails later undoes its steps in reverse.

Refusals are typed errors that the window and agents can act on, see [typed commands](typed-commands.md). The details are in [writing files](../architecture/writing-files.md).

## Consequences

- An agent's rename is the app's: links, image paths, a database's templates and favorites follow, credited to the agent.
- A new kind of change is a new `Op`, never a command that writes on its own.
- Writes from all processes are serialized by the lock. A burst from the watcher waits for a running op, so its writes are recorded first.
- `kioku mcp` works while the app is closed, and the app learns of agents' writes from its watcher.
- Operations that change only records or work through git, such as saving a version or a pull, take the same lock without going through `apply`.
