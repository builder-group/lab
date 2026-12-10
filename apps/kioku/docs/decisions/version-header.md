# A Version Reads as a Line of Activity

Date: 2026-11-30
Last reviewed: 2026-12-10
Status: accepted

## Context

A change or a version opens in the Versions tab as the page with what changed marked. Its header held a breadcrumb ending in "Changes" or the version's message, a Page | Markdown switch, an icon to compare with now, Restore as a ghost button, the authors' avatars on the right, and a close button. People couldn't tell who made the change without hovering, the compare icon said nothing until clicked, and the close button repeated the tab's.

The header needs to:

- say who did what to which page and when, at a glance, with the same marks History and Changes use
- make the one thing a version is for, restoring it, easy to find, in the place a change's Discard has
- say what the marks are compared with, and let the person see the page as it was without marks
- stay one 44px row in a window of any width, with nothing a Notion user has to learn

## Options Considered

### Notion's version history

A takeover of the whole window: versions on the left, "Today at 9:29 AM" on top of the page, "Begin restore" in blue and a close button. A row reads the person's name with a colored dot, and "<name> with Claude edited a page" with Claude's mark on the person's avatar. Changes show marked in place ("Deleted content" on red), with "1 / 1 change" to step through them. There is no way to turn the marks off or to compare with the page now; Begin restore starts a mode that shows the difference to now and lets the person pick blocks.

Its strengths are the time and person on top and one blue action. A takeover doesn't fit Kioku's tabs, where a version is a tab of its own.

### Google Docs' version history

The document as it was, a list of versions on the right with who edited in their colors, "Restore this version" at the top and Back at the top left. "Show changes" at the foot of the list marks what each version changed, in each editor's color. Restoring asks to confirm.

Its strength is Show changes: one switch that says what the marks are and turns them off.

### The desktop reference's diff and activity rows

A diff section has a one-line description and one display-options icon, no close button; activity rows read "[mark] octocat reviewed #217", the actor's 16px mark, then name, verb and object as a link.

Its strength is the sentence: who, what, which, in one line, with the mark doing the identifying.

### One row: who did what, then the controls

Kioku's own mix: the desktop reference's sentence on the left, "[mark] Claude Code edited Garden plan · Today at 09:24", with the page's name opening it and everyone's names and reasons on hovering the author; Google Docs' Show changes switch on the right with "Compared with: Previous version ▾" beside it while it's on; Page | Markdown at 24px; Notion's "Restore version" as the one accent button; a ⋯ menu for Open page, the whole version and Markdown's Side by side.

This is the current fit.

## Decision

A review's header is one row, `ReviewFrame`:

- **Left, who did what.** The lead author's 24px mark (`ActorMark`), their name, what they did to the file, "edited", "created", "renamed" or "deleted", the page's title as a link that opens it, and when: "Today at 09:24" for a version, "5 min ago" for an agent's change, "Not in a version yet" for yours. A whole version reads "You saved a version". Hovering the author lists every author with their reasons, as before. A change not in a version yet names everyone whose edits are in it, under their overlapping marks (`ActorStack`): "Claude Code and you edited Garden plan · 5 min ago". It named the last writer alone at first, the lead of a version; review 6 found the person's own typing, made before an agent wrote, shown as the agent's change next to Discard, which reads as if Discard would take the typing too. It doesn't: Discard takes out only the credited change, so a change both made says so in its words, "Discard Claude Code's change", and its toast, "Your own edits stay". The agent leads, as History leads a version with the agent's mark saved by you, so the words and the Changes list's marks keep one order. A version keeps its lead alone, since "saved by" in its hover already names the rest.
- **Right, in order.** Compared with for a version, then one plate, as a page's bar groups its buttons, with Restore for a version or Discard for a change, then ⋯: the same capsule, ↶ ⋯, for a change and a version, so the two headers are one pattern.
  - A version of a page has one control, **Compared with: Previous version ▾**, the default, which marks its changes against the version before it, as Notion marks them. **Now** marks how the version differs from the page today: what Restore would change, Notion's Begin restore view made a choice rather than a mode, so it can be looked at before restoring. **Nothing** shows the version as it was, with no marks, in Markdown too, which Google Docs' Show changes switch did off. The choice is remembered per device.
  - Every control in the row has the bar's height. **Restore** is a word on the plate, a ghost `Button` at the bar's size before ⋯, where a change has Discard. It was the row's one accent button first, as Notion's blue Begin restore; that made the version's header a second pattern beside the change's and put a full accent fill in a bar that has none elsewhere, so it moved onto the plate, first as a glyph, ↶, named by its tooltip. A glyph alone wasn't found: restoring is what a version is opened for, and people looked for it by its word, as Notion labels its own. So it keeps the plate, the change's place and look, and says what it does; Discard stays a glyph, as a change is mostly kept, and ⌘⌫ reaches it. It restores at once, as an edit of the person's not in a version yet, with Undo in the toast, so it needs no confirmation as Google Docs' does.
  - A change not in a version yet has Discard, an icon, on the plate before ⋯.
  - **⋯** holds what is used less: Open page, Show the whole version, and Side by side in Markdown.
- **Page or Markdown leads the row's right side.** It switches what is shown, so it is a row of tabs, `PageModeTabs`, on the track every choice among a few shares. A page's own bar has no such switch: a page goes in and out of Markdown mode from its ⋯, Edit as Markdown and Edit as page, and ⇧⌘\, as Notion's page has no tabs, while comparing a change two ways is a review tool and keeps its switch in view. It sat at the top of the content first, but the content's column changes width between Page and Markdown, which moved the tabs under the pointer; in the bar nothing below can move it. As an accent segmented control in the row it read as a choice of value and was louder than Restore version, the row's one action; the track has no accent, see [size follows place](size-follows-place.md).
- **No close button.** The tab closes the review, as every tab closes, see [every tab has a mode](tabs-and-modes.md).
- The breadcrumb is gone: the page's name in the sentence opens the page, and its folder shows in History and Changes.

The same words and Compared with serve the page's history shown in place, in the floating bar at the page's foot, see [writing the UI](../writing-ui.md#floating-bar).

## Consequences

- History, Changes, the page panel and the header all identify people and agents by the same mark, so who did what reads the same everywhere.
- Show changes and Compared with were two controls for one question, what the marks are against, and the switch hid the menu while off. One menu with three answers says it in one place; seeing the version as it was takes two clicks instead of one.
- Restore and Discard share the plate but not its look: a word for the version's one action, a glyph for the change's. The floating bar of a version shown in place says "Restore version", since no sentence beside it says it is a version, at the header's weight, a word on the plate: one action keeps one look wherever a version shows, and a filled accent there made it louder than the same action in the header.
- A version's message stays its name: History's first line and the tooltip show it, and the header says what happened in its place.
- The Versions view's own action is Save version, a filled `SplitButton` at the foot of Changes, the list scrolling above it: the changes come first, then what to do with them. It was across the sidebar's top first, as VS Code's Commit, saying No changes while nothing waited; it named the action before what it acts on, and its label changed under the person. Now Changes says No changes, the reason, and the button under it keeps its name, dimmed. It is the one accent of that view; a version's header keeps Restore a word on the plate, so a version opened beside it adds no second filled button. Save version was a row of the sidebar's list under Changes first, weighing what the rows weigh, but it left with Changes once everything was saved, and the view's one action read as one more row.
- The header is wider than before. On a narrow window the sentence truncates first and the controls stay whole.
