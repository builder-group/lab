# Why pages are written this way

The [spec](SPEC.md) says what a page looks like. This says why, one entry per choice: the form, the reason, what was turned down, and what the choice costs. An entry changes when its reason stops holding.

## Borrow before inventing

A thing to write takes the first of these that can hold it:

1. **Base Markdown,** CommonMark and GFM.
2. **A form people know from GitHub or Obsidian,** as they write it: `> [!tip]`, `[[page]]`, `==highlight==`, `^id`, `$math$`, ` ```mermaid `.
3. **One of three marks** (next entry).

**Why.** A page outlives the app that wrote it. Base Markdown shows everywhere, a known form shows in many places, and a form of our own shows nowhere else. Borrowing as written matters as much as borrowing: `> Text {callout=tip}` would be a plain quote everywhere, while `> [!tip]` is a callout wherever callouts are known.

**Turned down.**

- _HTML for what Markdown lacks,_ `<details>` for toggles and `<span style>` for colors. GitHub folds the one and drops the other. Both are hard to read and edit as text, and code that runs could hide in them. Two tags are left, `<u>` and a table cell's `<br>`, where Markdown has no form and other apps read the tag.
- _MDX or JSX components._ Reading a page would need a JavaScript toolchain, and content would become code.
- _New syntax for each block._ Every block would change the parser, and two blocks could claim the same characters.

**Cost.** The list of forms isn't the smallest there could be: `==highlight==` and `[text]{background=yellow}` say the same, so a writer has to know which one is canonical.

## Three marks, one job each

| Mark                         | Job                      |
| ---------------------------- | ------------------------ |
| A fence, ` ```kioku.name@1 ` | holds data a block draws |
| Colons, `:::name`            | hold Markdown            |
| Braces, `{key=value}`        | say how something looks  |

**Why.** One question picks the mark. Is it Markdown a person writes? Colons. Is it settings or data? A fence. Would the content be the same without it? Braces. A new block needs a name and no new syntax, so a parser that knows the three reads every block there will be, and keeps the ones it can't draw.

**Turned down.**

- _One mark for everything,_ such as generic directives for views too. A filter is a nested list, which braces and colons can't hold; YAML in a code block can, and shows as a tidy code block elsewhere.
- _Braces that carry content,_ such as a title or a caption that has to be there. Braces can be dropped and nothing is lost: that is the test that keeps them small.

**Cost.** Someone new meets three marks rather than none. GitHub shows the colons and the braces as text.

## A title is always on its line

`:::toggle Week 49`, and a toggle heading is `:::toggle Week 49 {heading=2}`.

**Why.** The line that opens a block names it, for toggles, toggle headings and callouts alike. `heading` says how the title looks, so it is a brace.

**Turned down.** _A heading as the first block inside,_ `:::toggle` and then `## Week 49`. Other apps would see the heading. But then one kind of toggle has its title inside and the others on the line, a title inside needs a blank line after it or it runs into the text, and nothing says whether the first heading in a toggle is its title or its content.

**Cost.** Other apps don't see a toggle heading as a heading. Parsers of generic directives that want `:::name[Title]` read the line as text.

## A bookmark is a link

`[Council Tax](https://… "Bands and how to pay") {show=card}`, and `{show=embed}` for a frame.

**Why.** A card and a frame are two ways to show a link. As a link it can be clicked in every app, and the title and description go where Markdown has places for them.

**Turned down.** _A fence of YAML with the address in it._ The address sits in a code block everywhere else, where it isn't a link.

**Cost.** Pictures and captions make a long line of braces, and a caption there is the one text that dropping the braces would lose.

## A fenced block names its owner, and nothing else does

Kioku's fenced blocks start with `kioku.`: `kioku.view`, `kioku.contents`. Containers and braces are bare: `:::toggle`, `{color=red}`.

**Why.** The first word of a fence is a programming language, and languages are called whatever they are called, so a bare `view` could become one. The `kioku.` is what tells a block from code, and every other word stays a language, also `go.mod` or a file's name, `index.js`: code is base Markdown, and no form of ours may break it. `:::` has no such words to keep clear of, and a page full of `kioku.` would read as an app's file rather than as text.

**Turned down.**

- _Bare names for fences,_ ` ```view `. It collides with languages.
- _Any word with a dot is a block._ It reads another owner's block as one before anyone has it, and takes `go.mod` and `index.js` from code.
- _The owner on everything,_ `:::kioku.toggle`. Noise on the forms people type most.

**Cost.** A fence says whose block it is only for Kioku's: another owner's is code until a reader has that block (next entry).

## Blocks from others carry their owner

` ```acme.habits@1 `, `:::acme.quiz@1 Capitals` and ` ```kioku.view@1 `: an owner, a name and the version of the block's own format.

**Why.** A name with its owner in it never collides. The last dot parts owner from block, so a domain works as an owner: `com.acme.habits`. A version of its own lets a block change without the rest: an older reader keeps that block as it is and still edits the page, which a version for the whole workspace would lock. Kioku's fenced blocks carry theirs as anyone's do, so the rules are tested on ours. To a reader without the block, the fence is code in a language it doesn't know, which can be read and edited as it can in any other app, and the container a frame of its Markdown.

**Turned down.**

- _A block that claims a code language, a callout kind or a pattern of text,_ such as ` ```chart ` or `BEN-12`. What a page says would depend on what is installed.
- _No version until there is a second._ Two forms for one thing, and a block's first version looks like one nobody versioned.
- _The workspace's version for Kioku's own._ A change to one block would leave an older Kioku unable to edit any page.
- _A dash,_ `acme-habits`. Names hold dashes, so nothing would say where the owner ends.

**Cost.** A block's name is longer than a word. A reader can't say that a fence is a block it lacks, and someone who installs a block named as a language of their code, `go.mod`, gets the block for it.

## Callouts are GitHub's and Obsidian's

`> [!tip] Budget {background=green}`.

**Why.** People and agents know it, and it is a quote where it isn't known. The kinds are GitHub's five, which both apps show.

**Turned down.** _A container,_ `:::callout`. It would be the more regular form here, and text with colon lines everywhere else.

**Cost.** GitHub draws the box only for a callout with neither a title nor braces.

## A date is `@2026-12-09`

The one form outside the three marks.

**Why.** It is typed in the middle of a sentence, so it is short. The file holds the day, and an app shows it as Today or Dec 9, so the text stays right tomorrow.

**Turned down.** _A span,_ `[Dec 9]{date=2026-12-09}`. Braces say how something looks, and a date is content; it would be there twice, and the words go stale. A color goes around a date as around any text: `[@2026-12-09]{color=red}`.

**Cost.** It is no one else's form, so other apps show it as written.

## Colons count

A container inside another has fewer colons than the one around it, as a code fence inside another has fewer backticks.

**Why.** A closing line is only colons. It closes the outermost container with as many or fewer, which is how CommonMark's fences work and how the parsers of `:::` there are work too, comrak, markdown-it's and remark's, so a container starts and ends at the same lines in each.

**Turned down.** _Equal counts that nest,_ where a closing line closes the innermost container. It is what most people guess. It needs a parser of its own, and one stray `:::` then closes something different from what another parser closes.

**Cost.** Two toggles of three colons, one in the other, both close at the first `:::`. An app counts for its user. Someone writing by hand, or an agent, has to know. A closing line also ends a code block inside, so a sample of colon lines needs more colons around it.

## Braces come last on the line

`## Plans {color=blue} ^plans`: marker, text, braces, name.

**Why.** Every block reads the same way, and the text comes first. An app that doesn't know braces shows them after the text, where they disturb least. A space parts them from the text; without one they belong to what they touch, as in `[red]{color=red}`.

**Turned down.** _Braces before the block,_ on a line of their own. They could drift away from their block, and a line of braces is a paragraph elsewhere.

**Cost.** GitHub makes a heading's link from the whole line, braces included.

## A block has a name once something points at it

`^packing` at the end of its line, and a link `[[lisbon#^packing]]` or an embed `![[lisbon#^packing]]` elsewhere. Blocks meant to be shown on several pages stand in `:::synced ^packing`.

**Why.** It is Obsidian's form. A name made of the block's words says what a link points at, and pages whose blocks nobody points at hold none. What an embed shows is in one page, so two copies never differ.

**Turned down.**

- _An id on every block._ Noise in every line, for the few that are ever linked.
- _A copy of the text in each page,_ kept alike by the app. Any other editor would change one of them.

**Cost.** Elsewhere an embed shows as its brackets, so the page doesn't hold what it shows.

## An empty line is a blank line

One blank line separates two blocks, and each more is a line left empty for room.

**Why.** It is what people already type to leave room, and it is quiet: in a plain text editor the page has the same room, and every app reads the same blocks. Other apps lose only the room.

**Turned down.**

- _`<br>`, `&nbsp;` or a `\` on a line of its own._ Each shows in every app, some as text, and reads as noise in the file.
- _A `:::space` block._ Two lines of syntax, shown elsewhere as text, for nothing.
- _Dropping them._ People leave lines empty to set a page's parts apart, and one that goes when the page is reopened reads as lost work.

**Cost.** A page from elsewhere with two blank lines in a row shows room its author may not have meant. An empty line between two items makes two lists of one, where other apps see a single one.

## An edit changes what was edited

A writer keeps the bytes of everything else.

**Why.** Pages live in version control and are edited by people, agents and other apps. A writer that tidies a page while saving it buries a one-word change and fights whoever wrote it another way.

**Turned down.** _Writing the whole page in canonical form on each save,_ as formatters do.

**Cost.** A page edited by hand may hold several spellings of one thing, all of which a reader has to accept.
