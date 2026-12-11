# Behave Like Notion, Look Like a Desktop App

Date: 2026-11-27
Last reviewed: 2026-12-08
Status: accepted

## Context

Kioku is for people who would otherwise use Notion every day. What makes such a tool feel right is mostly behavior: where Enter goes, how a toggle opens, what a drop does, how a filter reads. Kioku also has parts Notion doesn't: files people own, versions in git, and agents' changes to review.

The product needs a reference for each of these, so decisions don't start from nothing and the result feels familiar.

## Options Considered

### Kioku's own design and behavior

Free to be different everywhere. Not chosen because unfamiliar behavior costs every person who moves over, and the details take years to get right.

### Notion's look and behavior

Familiar throughout. Not chosen for the look, since Notion's chrome is built around its cloud and collaboration, and Kioku's parts that Notion lacks, versions and review, would have nothing to follow.

### A reference per concern

Notion for how pages, blocks and databases behave; a native-feeling desktop app, the desktop reference, for how the chrome looks; VS Code's source control for changes, versions and review.

This is the current fit.

## Decision

- **Behavior follows Notion.** Keys, blocks, menus, databases, views and templates behave as Notion's do, each kept in the [behavior](../behavior.md) checklist with the e2e test that holds it. Where Notion's behavior needs something the file can't hold, such as a block nested under text, the file format wins. Behavior Kioku adds is marked as its own.
- **The look follows the desktop reference.** Spacing, type scale, surfaces and component shapes follow it, on Base UI, in `src/components`, named by role rather than after it. Page content uses the same spacing and colors at a reading scale.
- **The chrome is macOS 27's, measured.** Controls, fills, colors and type are what macOS draws, read from AppKit and from captures at 1x, and kept in their own layer, `src/components/tokens/macos.css`, which only the roles read. Kioku goes beyond the Mac where that serves people better, such as a hover on push buttons, and the role that differs says why.
- **Changes follow VS Code.** Changes is a tree of files with status letters, versions sit below it, and a change opens as a diff of the page.
- The references are studied in the real apps, not from memory, and taken where they work, not copied where Kioku's files, versions or agents need something else.
- The interface explains itself through familiar behavior rather than captions and hints.

## Consequences

- A change to behavior starts from how Notion does it, and a new behavior gets a line and a test in the checklist.
- Some behavior is Kioku's own where Notion has no answer, such as keys that leave a page's last code block.
- The desktop reference is a closed app, so Kioku takes its design direction, not its code or assets. Values, class strings or themes taken over from it as they are need to be Kioku's own, or cleared for reuse, before the code is published. Code, tokens and comments never name it.
- References change. A behavior checked against one version of Notion may need checking again.
