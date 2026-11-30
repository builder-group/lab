# A Version Reads as a Line of Activity

Date: 2026-11-30
Last reviewed: 2026-11-30
Status: accepted

## Context

A change or a version opens in the Versions tab as the page with what changed marked. Its header held a breadcrumb ending in "Changes" or the version's message, a Page | Markdown switch, an icon to compare with now, Restore as a ghost button, the authors' avatars on the right, and a close button. People couldn't tell who made the change without hovering, the compare icon said nothing until clicked, and the close button repeated the tab's.

The header needs to:

- say who did what to which page and when, at a glance, with the same marks History and Changes use
- make the one thing a version is for, restoring it, the obvious action
- say what the marks are compared with, and let the person see the page as it was without marks
- stay one 44px row in a window of any width, with nothing a Notion user has to learn

## Options Considered

### Notion's version history

A takeover of the whole window: versions on the left, "Today at 9:29 AM" on top of the page, "Begin restore" in blue and a close button. A row reads the person's name with a coloured dot, and "<name> with Claude edited a page" with Claude's mark on the person's avatar. Changes show marked in place ("Deleted content" on red), with "1 / 1 change" to step through them. There is no way to turn the marks off or to compare with the page now; Begin restore starts a mode that shows the difference to now and lets the person pick blocks.

Its strengths are the time and person on top and one blue action. A takeover doesn't fit Kioku's tabs, where a version is a tab of its own.

### Google Docs' version history

The document as it was, a list of versions on the right with who edited in their colours, "Restore this version" at the top and Back at the top left. "Show changes" at the foot of the list marks what each version changed, in each editor's colour. Restoring asks to confirm.

Its strength is Show changes: one switch that says what the marks are and turns them off.

### The desktop reference's diff and activity rows

A diff section has a one-line description and one display-options icon, no close button; activity rows read "[mark] octocat reviewed #217", the actor's 16px mark, then name, verb and object as a link.

Its strength is the sentence: who, what, which, in one line, with the mark doing the identifying.

### One row: who did what, then the controls

Kioku's own mix: the desktop reference's sentence on the left, "[mark] Claude Code edited LifeOS · Today at 09:24", with the page's name opening it and everyone's names and reasons on hovering the author; Google Docs' Show changes switch on the right with "Compared with: Previous version ▾" beside it while it's on; Page | Markdown at 24px; Notion's "Restore version" as the one accent button; a ⋯ menu for Open page, the whole version and Markdown's Side by side.

This is the current fit.

## Decision

A review's header is one row, `ReviewFrame`:

- **Left, who did what.** The lead author's 24px mark (`ActorMark`), their name, what they did to the file, "edited", "created", "renamed" or "deleted", the page's title as a link that opens it, and when: "Today at 09:24" for a version, "5 min ago" for an agent's change, "Not in a version yet" for yours. A whole version reads "You saved a version". Hovering the author lists every author with their reasons, as before.
- **Right, in order.** The view's controls, Page | Markdown, the one action, then ⋯.
  - A version of a page has **Show changes**, Google Docs' word for it. On, its changes are marked against the version before it, as Notion marks them. Off, the page shows as it was, with no marks, in Markdown too. It is remembered per device.
  - While Show changes is on, **Compared with: Previous version ▾** offers **Now**, which marks how the version differs from the page today: what Restore would change. This is Notion's Begin restore view, made a choice rather than a mode, so it can be looked at before restoring.
  - **Restore version**, Notion's words, is the accent button. It restores at once, as an edit of the person's not in a version yet, with Undo in the toast, so it needs no confirmation as Google Docs' does.
  - A change not in a version yet has Discard, or Keep and Discard for an outside change, in the same place.
  - **⋯** holds what is used less: Open page, Show the whole version, and Side by side in Markdown.
- **No close button.** The tab closes the review, as every tab closes, see [every tab has a mode](tabs-and-modes.md).
- The breadcrumb is gone: the page's name in the sentence opens the page, and its folder shows in History and Changes.

The same words and switch serve the page's history shown in place in its panel.

## Consequences

- History, Changes, the page panel and the header all identify people and agents by the same mark, so who did what reads the same everywhere.
- Compare with now is a named choice next to the switch rather than an icon, at the cost of one more control while Show changes is on.
- A version's message stays its name: History's first line and the tooltip show it, and the header says what happened in its place.
- The header is wider than before. On a narrow window the sentence truncates first and the controls stay whole.
