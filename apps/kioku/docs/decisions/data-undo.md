# Undo for Data Is the Window's Inverse Ops

Date: 2026-11-30
Last reviewed: 2026-12-05
Status: accepted

## Context

In Notion, ⌘Z takes back the last change wherever it was made: a cell, a card dragged to another column, a property's rename, a view's layout or filter, a page moved to Trash. ⌘⇧Z does it again. Kioku's page editor has its own history for text, but a change to data, which goes through `pages::apply` as a property, rename or `database.yaml` write, could only be taken back through Versions › Discard, which takes back every change to the file since the last version.

The undo needs to:

- take back one change at a time, in the order made, and redo it
- never overwrite a change made since, such as an agent's edit of the same value
- treat one action as one step, also when it writes twice, such as a card's new value and its column's order, or changes a page's text and another file, such as a block's Move to
- leave the editor's and text fields' own undo alone while they have the keys
- give a toast's Undo and ⌘Z one step to take back, so they never both take an action back or disagree

## Options Considered

### Versions as the undo

Each change is a version, and undo restores the one before. Not chosen because versions are made at natural breaks, not per change, and restoring a version takes back every file in it, also an agent's work in another page.

### An undo log in Rust

`pages::apply` keeps each op's files before and after, and an `undo` command writes them back. It would serve agents too. Not chosen for now because agents already have Discard per session, the before and after of a rename across 1,500 rows is large to keep, and writing files back as they were would overwrite a change made since unless it merged them, which the ops already do.

### Inverse ops in the window

Each write the window makes through `WorkspaceCx` records how to take it back and how to do it again, as calls of the same ops: a property set back to the value the person saw, a rename the other way, a `database.yaml` written back to the text it was made from, a page in Trash brought back. Chosen because the ops merge with what changed since and refuse an overlap, so an undo is as safe as any edit, and the window already holds what each change was made from.

## Decision

Every action that can be taken back is one recorded step, in one of two histories. Nothing else takes an action back: a toast's Undo runs the step its action recorded.

| What changed                                                                                                                                     | Its step                                                                                                                                              | ⌘Z and ⌘⇧Z                                      | The toast's Undo                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------- |
| Only the open page's text: typing, block actions, paste, formatting                                                                              | the page editor's history                                                                                                                             | in the editor, while it has the keys            | none                                                                    |
| The open page's text and other files: a block's Move to, Turn into Page, Turn into Synced block, Unsync and Delete and unsync copies             | one step of the page editor's history, tied to the change elsewhere (`BlockHistory.dispatchTied`, or `BlockHistory.takeFrom` for a change Rust wrote) | in the editor, taking back and doing again both | the editor's undo of that step, offered while it is the editor's latest |
| Data: properties, `.yaml` files, renames, a page's Move to, a sidebar drag, Duplicate, Move to Trash, a template's Delete, a row added in a view | `DataHistory`                                                                                                                                         | outside text, while a place of the step shows   | `DataHistory.undoStep` of the step (`DataHistory.toast`)                |
| Review's Discard, Discard rename and Discard all, History's Restore version                                                                      | `DataHistory`, as a step without places (`recordAction` or `record`)                                                                                  | never                                           | `DataHistory.undoStep` of the step                                      |

- `WorkspaceCx.history`, a `DataHistory`, keeps the last 100 steps of the window's data changes and the steps undone since. A new change drops what was undone.
- These record a step: `setProperties` (cells and page properties, without a rename of a page's own property), `write` of a `.yaml` file (the workspace's settings), `editDatabase` (views, properties, options, templates and a database's look), which takes an edit back by writing the text from before it, `renameProperty`, `renameOption` other than a delete, `rename` (a page's or database's title), `place` (a sidebar drag), `move` (Move to), `duplicate`, `remove` (Move to Trash) and `createRow` (a row added in a view, whose undo takes the links it got out of the rows they were written in and moves it to Trash, and whose redo brings both back).
- An action that writes more than once is one step: `joined` and `action` make its writes one, as Move to Trash of several pages and a template's Delete with its settings do, and `recordAction` runs an action whose writes record nothing and records the step it answers, as Restore version does.
- An action that changes the open page's text and another file, such as a block's Move to or Turn into Page, is one step of the page editor's history: the chrome marks the transaction, and the step's undo and redo take back and do again the change elsewhere, after the text's.
- An op Rust writes in the open page, and maybe in other pages, such as Move to with the blocks' anchors, Turn into Synced block, Unsync and Delete and unsync copies, is such a step too, by one mechanism (`BlockHistory.takeFrom`): the op answers the page's text after it, which the editor takes in as an outside change but as a step of its history, and the other pages' texts before and after it, which the step's undo and redo write back, merging with what changed since. ⌘Z and ⌘⇧Z pressed in the editor while Rust writes the op wait until it is a step, so they take back the op rather than the step before it. The page isn't read again, unless the editor can't take the text as a step, such as on a page changed meanwhile beyond what it retries: then it reads the page again, and the toast says what was done without Undo. The step's undo and redo tie the editor's blocks to the page's text before and after the op (`KernelEditorCx.tieTo`), so the save writes those texts as Rust wrote them, every block's bytes included, such as its anchor or a table's padding. ⌘Z there is where the person is, and the editor's history can't take back a step under later ones, so this step's toast closes once it is no longer the editor's latest, or the page closes.
- Discard, Discard rename, Discard all and Restore version are taken back only from their toast. Their steps have no places, so ⌘Z and ⌘⇧Z never reach them: Discard all changes files across the workspace, and ⌘Z on one of its pages would quietly change the others.
- A Discard's undo needs what it overwrote, which may be an outside change no other record keeps, so Rust keeps that copy, with the file's credits and its entry in the trust record, and answers its blob id, and the step puts it back through `Op::Undiscard`, credited as it was. Discard all is one op over every file and one step, whose undo puts its files back in the opposite order, a discarded rename renamed again inside its file's `Op::Undiscard`. The step stays in the window; Rust only keeps the copies, as many as the history keeps steps.
- ⌘Z takes back only what is on screen, as Notion leaves a database alone while another page shows. Each step names its places: the pages and database folders it changed, the place that lists a moved or deleted page, the place the current tab showed when it was asked for, and, for a page action that opens or closes a page, the place shown once it landed. `undo` and `redo` take the latest step with a place on screen: the current tab's place, the page in the peek, or a database a view there shows (`ScreenPlaces.showDatabase`). The others wait in the history until a place of theirs shows again. Where an undo or redo leaves the person becomes a place of its step, so ⌘⇧Z right after an undo that closed a page does it again, and a step still on its way back or forth counts as shown, so a ⌘⇧Z pressed before that undo lands is meant for it.
- A step is recorded when the change is asked for, and its undo waits for the change to land, so ⌘Z right after an edit takes that edit back. A change that fails has nothing to take back.
- An undo or redo runs the inverse through the same op, so one that would overwrite another change is refused, told as "Couldn't undo", and dropped. A rename's undo and redo send the title they expect, so one an agent changed since is refused too. A step of several writes is whole or not done: when a later part is refused, the parts already taken back or done again are put back. While it runs, its own writes record nothing.
- `joinNext` makes the writes of the next moment one step, for a board's card move, whose value and order land 400 ms apart, and `joined` the writes of one action, such as a range of cells cleared or pasted, a property set on selected rows, or rows moved to Trash together.
- ⌘Z and ⌘⇧Z reach the history from `ShellCx` while no text field, page editor or text mode has the keys, which keep their own undo. With nothing to undo, the key is left alone.

## Consequences

- Undo is per window and lasts until it closes; another window's or an agent's changes aren't in it, and Discard stays the way to take back an agent's work.
- ⌘Z never changes a page out of sight, so steps are taken back out of the order they were made in when they belong to different places. Since each runs through its op, which merges with what changed since, that is as safe as taking them back in order; steps of one place keep their order.
- A data step's toast takes it back wherever the person is, and a later ⌘Z doesn't take it back again. ⌘⇧Z does it again where the toast was used, unless the step has no places. Once ⌘Z takes the step back, its toast closes.
- A tied editor step's toast offers Undo only while the step is the editor's latest: once the person types on or leaves the page, ⌘Z in the page is the way back.
- A view's change is saved 400 ms after the last edit, so ⌘Z within that moment takes back the change before it.
- A deleted option's values are gone from the rows, so deleting an option is not undone; renaming one is.
- Changes made from the page editor, such as a view block's settings in its block, are the editor's text and undo there.
- Steps name paths, so an undo after the page moved outside the window is refused rather than applied elsewhere.
