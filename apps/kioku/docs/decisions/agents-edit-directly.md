# Agents Edit Directly, with Attribution and Discard

Date: 2026-11-28
Last reviewed: 2026-12-02
Status: accepted

## Context

Agents such as Claude Code connect to a workspace through `kioku mcp` and change pages and databases for the person. The person must see what each agent changed, why, and take it back, as reliably as reviewing a code change.

The model needs to:

- show an agent's work on the page as soon as it is made
- let an agent read back what it just wrote
- keep the person's typing and an agent's edits on the same page apart, and undo only the agent's
- keep the agents' work separate in history

## Options Considered

### Suggestions reviewed before they touch files

An agent's edits are kept as change sets the person keeps or undoes, hunk by hunk, before the files change. Not chosen because the files no longer hold the agent's work: an agent needs overlays to read its own pending edits, every surface needs a second "pending" state, and suggestions must be rebased whenever the person types under them.

### An agent inside the app

A chat panel that edits through the app. Not chosen because people already have agents they trust in their own apps, and Kioku would duplicate them. Agents connect over MCP from wherever they run.

### Direct edits, credited and reversible

An agent writes the files at once, through the same pipeline as the app, and every write is credited to its session. The change shows like an editor's change of files in VS Code: in Changes, under the agent's name, until it is in a version.

This is the current fit.

## Decision

- Agents' writes go through `pages::apply` like the app's, see [one write pipeline](one-write-pipeline.md), and apply at once. Each takes a `reason`, and a session can name its whole work with `summary`.
- Each write is credited to the agent's session in `attribution.json` among Kioku's local records: its reasons, the blob it last wrote and `before`, the file as it would be without any agent's writes.
- Changes shows each file under its authors' avatars, and the review splits a change into parts credited to the person or an agent session.
- Discard takes out only the agents' change, by a three-way merge from `before`, keeping the person's typing before, between and after the agents' writes.
- At a break, the person's edits become one version and the agents' files another, with a `Kioku-Agent:` and a `Kioku-Session:` trailer for each agent.
- An agent that edits files directly, without `kioku mcp`, is noticed as an outside change and credited to Outside Kioku, without its name, see [outside edits are credited](outside-edits-are-credited.md).

The tools and rules are in [agents](../agents.md).

## Consequences

- There is no gate before an agent's change lands. The safety is in attribution, Discard, separate versions and the write pipeline's merges.
- ⌘Z undoes only the person's typing, never an agent's; an agent's change is taken back with Discard.
- Where an agent's change and the person's edits touch the same or neighboring lines, they can't be told apart: Discard offers to discard the whole file, and the file goes into the agents' version as a whole.
- Blocks that write to other files, such as a habit tick in a database row, write as the person's edit for built-in blocks. How untrusted custom blocks are credited is decided when they exist.
