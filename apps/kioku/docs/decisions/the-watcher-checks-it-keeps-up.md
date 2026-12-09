# The Watcher Checks That FSEvents Keeps Up

Date: 2026-12-09
Last reviewed: 2026-12-09
Status: accepted

## Context

While a window has a workspace open, `files::watcher` follows it through macOS's FSEvents, and the index reads only the files the watcher named, see [the index and events](../architecture/index-and-events.md#the-watcher). A change the watcher doesn't hear of, such as an agent's write through `kioku mcp`, stays unseen until something checks every stamp.

FSEvents is one system service, `fseventsd`, for every app on the Mac. When it is busy, it delivers events to every stream seconds late, in bursts, and now and then a stream gets nothing more for minutes, and it doesn't say so: the flags for dropped events never came in our runs. On a Mac building and running test suites, `fseventsd` used a whole core for many minutes at a time, even at a load average of 3 to 5; writes were seen 4 to 6 seconds late, and in one run of a single stream nothing came for the last two and a half minutes. A new stream also gets events from before it started. Nothing in how a process sets up its stream changes this: latency, flags, one stream or several, and stopping other streams made no difference in a reproduction.

The watcher needs to:

- tell of an outside change within a few seconds however late FSEvents is
- do almost nothing while nothing changes, in a workspace of thousands of pages, or while nobody looks
- never report the app's own writes as outside changes

## Options Considered

### Trust FSEvents

Not chosen because an outside write can stay unseen for as long as `fseventsd` is behind, and nothing tells the watcher it is.

### Check every stamp on a timer

What the app does without a watcher. Not chosen as the rule because it reads every folder and stamp of a large workspace every few seconds while nothing changes.

### Check when the window comes to the front

Not chosen alone because an agent writes while the person watches the window, which doesn't change focus.

### A probe on the stream, and stamps while it is late

The watcher writes a probe file of its own every 2 seconds, in a temp folder on the same stream. FSEvents delivers a stream's events about in order, so once the probe's event comes back, the changes made a little before it were told of. While a probe is overdue, the watcher looks for changes by their stamps.

This is the current fit.

### Probe always, or only while someone may be looking

A probe every 2 seconds per open workspace, all day, keeps `fseventsd` busier for every app, and on a busy Mac, where FSEvents is late, it walks every 2 seconds too. Lateness only matters while someone may be looking at what a change shows: while the window is active, and while an agent or another app is writing, which the person often watches from another app's window. Chosen: the watcher probes only then.

### The app's own writes as probes

A save's event coming back also tells that FSEvents caught up to it. Not chosen because the app writes only while the person works in the window, when a probe costs as little, and taking its writes as probes would tie `pages::apply` to the probe's timing for no gain while the person reads.

## Decision

Every watcher follows a probe folder in the system's temp folder beside the workspace, on one FSEvents stream. While someone may be looking, it writes its probe every 2 seconds: while the app's window is active, a dev bridge's window always counting as active, for a minute after the watcher reported an outside change, and for a minute after Kioku's records of the workspace changed, which an agent's write through `kioku mcp` does from its own process, told by the records folder's stamp, which the watcher looks at every 2 seconds whatever FSEvents does. A probe not back within a second means FSEvents is behind; on a Mac that keeps up, its event takes milliseconds. Until one comes back, the watcher walks the workspace every 2 seconds and takes every file and folder whose change time is past 5 seconds before the last probe that came back, since a write's event can come a little after a later probe's, and the git refs and `HEAD` likewise, as if FSEvents had named them. An entry gone between two walks counts too, and on the first walk, any file or folder the app wrote or the watcher reported that is gone. These go through the same check as events: a file still as the app wrote it or last reported it is no change, and nor is one neither wrote nor reported whose change time is before the watcher started, which is a late event of a write the index already checked by its stamp. A probe not back after 30 seconds counts as lost and another one goes out.

The rules live in `files::watcher`: `Attention` decides whether someone may be looking, `KeepingUp` when to probe and when to walk, and `changed_since` walks. A walk that started goes on until a probe comes back, looked at or not.

## Consequences

- While someone may be looking, an outside change is told of within about 4 seconds, 2 to the next probe, 1 for it to be overdue and the walk, however late FSEvents is, and at once while FSEvents keeps up. An agent's first write through `kioku mcp` after a quiet spell is told of as quickly, since its record starts the probing.
- Another app's first write while the window is in the background and nothing changed for a minute is told of when FSEvents delivers it, or once the window becomes active, whose first probe finds FSEvents behind and walks from the last probe that came back.
- Only workspaces a window shows are followed: the app's window shows one at a time, and opening another stops the watcher of the one before.
- While FSEvents keeps up and someone may be looking, a watcher writes a few bytes every 2 seconds outside the workspace and hears its event back; otherwise it looks at one folder's stamp every 2 seconds. It never writes in the workspace or its git folder, which other tools watch.
- While FSEvents is behind, each walk reads every folder and the stamp of every entry, without reading files, about 15 ms for five thousand pages on a busy Mac, and only files whose stamp moved are read and hashed.
- A file deleted outside in the seconds before FSEvents falls behind, which the app never wrote or reported, is told of once FSEvents catches up, since the first walk has no earlier list of entries to compare with. A new or changed file is found by the next walk.
- A ref that moved in the seconds before a probe can be reported again by a walk, which reads the history once more. A file is never reported twice, since a walk's finds go through the same check as events.
- Tests prove the walk with a watcher that hears nothing from FSEvents, rather than relying on FSEvents' timing, see `files::watcher::tests::watching`. The dev bridge's window always counts as active, so the e2e tests probe as the app's active window does, and what the background changes is held by unit tests of `Attention` and `KeepingUp`.
