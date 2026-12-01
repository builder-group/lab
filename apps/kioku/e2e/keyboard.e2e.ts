import { devices, type Page } from '@playwright/test';
import { createWorkspace, editor, expect, sidebar, test, toggle, type TWorkspace } from './test';

/*
 * Writing a page without the mouse, as in Notion: one case per row of the keyboard spec, by its id (TX3, Q1 and
 * the like, see docs/behavior.md). Each case opens a page, puts the caret in the line reading `at` (or in the
 * title), presses `keys` and types `X`, so the file afterwards shows where the caret went. A case that ends on a
 * selected block, in the title or in another page checks that instead of typing.
 *
 * The cases share one workspace and window per worker, each on a page of its own, since loading the app for each
 * would cost more than the case itself. Cases that read or change the title, which names the page, or that leave a
 * dialog open get a fresh workspace of their own.
 */

interface TCase {
	/** The spec's id, and `I?` when the row is Notion's behavior as inferred, not yet checked in Notion by hand */
	id: string;
	does: string;
	/** Kioku's own behavior, where Notion does otherwise or nothing; see "Where Kioku differs" in docs/behavior.md */
	own?: true;
	md: string;
	/** The line the caret starts in, by its text, or the title, and where in it: an offset, or its end */
	at: { line: string; offset?: number | 'end' } | { title: number | 'end' };
	keys: string[];
	/** The page's file afterwards, with `X` typed where the caret ended; left out, the file is as it started */
	expect?: string;
	/** Instead of typing: the block selected afterwards, by its kind */
	selected?: string;
	/** Instead of typing in the text: `X` is typed in the title of the page `Blocks`, which must then read this */
	title?: string;
	/** Instead of typing: the page that opened, by its title */
	opens?: string;
	/** Instead of typing: a dialog shows, by its name */
	dialog?: string;
	/** The page `Blocks` was renamed to this title, and the file is read from there */
	renamed?: string;
}

const MOD = 'ControlOrMeta';
const CODE = '```\ncode\n```\n';
const TABLE = '| a | b |\n| - | - |\n| c | d |\n';

// One row per line, as the spec's tables are
// prettier-ignore
const CASES: TCase[] = [
	// MARK: Text
	{ id: 'TX1', does: 'Enter at the end starts a text line below', md: 'One\n', at: { line: 'One' }, keys: ['Enter'], expect: 'One\n\nX\n' },
	{ id: 'TX2', does: 'Enter in the middle splits the line', md: 'Hello\n', at: { line: 'Hello', offset: 2 }, keys: ['Enter'], expect: 'He\n\nXllo\n' },
	{ id: 'TX3', does: 'Enter at the start pushes the line down with its color', md: 'Line {color=red}\n', at: { line: 'Line', offset: 0 }, keys: ['Enter'], expect: 'XLine {color=red}\n' },
	{ id: 'TX3', does: 'Enter at the start leaves an empty line above', md: 'Line {color=red}\n', at: { line: 'Line', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: 'X\n\nLine {color=red}\n' },
	{ id: 'TX5', does: 'Shift+Enter breaks the line', md: 'Line\n', at: { line: 'Line' }, keys: ['Shift+Enter'], expect: 'Line\\\nX\n' },
	{ id: 'TX6', does: 'Backspace at the start joins the line above', md: 'One\n\nTwo\n', at: { line: 'Two', offset: 0 }, keys: ['Backspace'], expect: 'OneXTwo\n' },
	{ id: 'TX6', does: 'Backspace below code goes to its end without joining', md: `${CODE}\nAfter\n`, at: { line: 'After', offset: 0 }, keys: ['Backspace'], expect: '```\ncodeX\n```\n\nAfter\n' },
	{ id: 'TX6', does: 'Backspace below a table goes to its last cell', md: `${TABLE}\nAfter\n`, at: { line: 'After', offset: 0 }, keys: ['Backspace'], expect: '| a | b |\n| - | - |\n| c | dX |\n\nAfter\n' },
	{ id: 'TX6', does: 'Backspace below an equation goes to its end', md: '$$\nx^2\n$$\n\nAfter\n', at: { line: 'After', offset: 0 }, keys: ['Backspace'], expect: '$$\nx^2X\n$$\n\nAfter\n' },
	{ id: 'TX6', does: 'Backspace below a divider selects it', md: 'One\n\n---\n\nAfter\n', at: { line: 'After', offset: 0 }, keys: ['Backspace'], selected: 'divider' },
	{ id: 'TX7', does: 'Backspace on an empty line below code deletes the line', md: `${CODE}\nAb\n`, at: { line: 'Ab' }, keys: ['Backspace', 'Backspace', 'Backspace'], expect: '```\ncodeX\n```\n' },
	{ id: 'TX9', does: 'Delete at the end pulls the next line up', md: 'One\n\nTwo\n', at: { line: 'One' }, keys: ['Delete'], expect: 'OneXTwo\n' },
	{ id: 'TX10', does: 'Tab nests the line under the list item above', md: '- One\n\nPara\n', at: { line: 'Para' }, keys: ['Tab'], expect: '- One\n\n  ParaX\n' },
	{ id: 'TX13', does: '↓ on the last line goes into the next block', md: 'One\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', 'Home'], expect: 'One\n\nXTwo\n' },
	{ id: 'TX14', does: '↓ onto a divider selects it', md: 'One\n\n---\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown'], selected: 'divider' },
	{ id: 'TX14', does: '↓ past a selected divider goes on to the next line', md: 'One\n\n---\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', 'ArrowDown'], expect: 'One\n\n---\n\nXTwo\n' },
	{ id: 'TX14', does: '↑ onto a divider selects it', md: 'One\n\n---\n\nTwo\n', at: { line: 'Two', offset: 0 }, keys: ['ArrowUp'], selected: 'divider' },
	{ id: 'TX15', does: '↑ on the first line goes to the title', md: 'One\n', at: { line: 'One', offset: 1 }, keys: ['ArrowUp'], title: 'BlocksX' },
	{ id: 'TX16', does: '← at the start of the first block goes to the title', md: 'One\n', at: { line: 'One', offset: 0 }, keys: ['ArrowLeft'], title: 'BlocksX' },
	{ id: 'TX17', does: 'Esc selects the block', md: 'One\n', at: { line: 'One' }, keys: ['Escape'], selected: 'text' },
	{ id: 'TX17', does: 'Typing over the selected block changes nothing, and Enter goes back to its end', md: 'One\n', at: { line: 'One' }, keys: ['Escape', 'y', 'z', 'Enter'], expect: 'OneX\n' },
	{ id: 'TX20', does: '~text~ strikes through', md: 'One\n', at: { line: 'One' }, keys: ['Space', '~', 's', '~'], expect: 'One ~~s~~X\n' },

	// MARK: Headings
	{ id: 'H1', does: 'Enter at the end of a heading starts text', md: 'One\n\n# Title\n', at: { line: 'Title' }, keys: ['Enter'], expect: 'One\n\n# Title\n\nX\n' },
	{ id: 'H2 I?', does: 'Enter in a heading splits off text', md: 'One\n\n# Title\n', at: { line: 'Title', offset: 2 }, keys: ['Enter'], expect: 'One\n\n# Ti\n\nXtle\n' },
	{ id: 'H3', does: 'Enter at the start pushes the heading down', md: 'One\n\n# Title\n', at: { line: 'Title', offset: 0 }, keys: ['Enter'], expect: 'One\n\n# XTitle\n' },
	{ id: 'H3', does: 'Enter at the start leaves text above', md: 'One\n\n# Title\n', at: { line: 'Title', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: 'One\n\nX\n\n# Title\n' },
	{ id: 'H6', does: 'Backspace at the start turns a heading into text', md: 'One\n\n# Title\n', at: { line: 'Title', offset: 0 }, keys: ['Backspace'], expect: 'One\n\nXTitle\n' },

	// MARK: Lists and to-dos
	{ id: 'BL1', does: 'Enter at the end starts another bullet', md: '- One\n', at: { line: 'One' }, keys: ['Enter'], expect: '- One\n- X\n' },
	{ id: 'BL2', does: 'Enter in the middle splits the bullet', md: '- Hello\n', at: { line: 'Hello', offset: 2 }, keys: ['Enter'], expect: '- He\n- Xllo\n' },
	{ id: 'BL3', does: 'Enter at the start pushes the bullet down with its blocks', md: '- One\n  - Child\n', at: { line: 'One', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: '- X\n- One\n  - Child\n' },
	{ id: 'BL4', does: 'Enter on an empty bullet turns it into text', md: '- One\n', at: { line: 'One' }, keys: ['Enter', 'Enter'], expect: '- One\n\nX\n' },
	{ id: 'BL4', does: 'Enter on an empty nested bullet lifts it', md: '- One\n  - Two\n', at: { line: 'Two' }, keys: ['Enter', 'Enter'], expect: '- One\n  - Two\n- X\n' },
	{ id: 'BL5', does: 'Shift+Enter breaks the line in a bullet', md: '- One\n', at: { line: 'One' }, keys: ['Shift+Enter'], expect: '- One\\\n  X\n' },
	{ id: 'BL6', does: 'Backspace at the start turns a bullet into text', md: '- One\n', at: { line: 'One', offset: 0 }, keys: ['Backspace'], expect: 'XOne\n' },
	{ id: 'BL10', does: 'Tab nests the bullet', md: '- One\n- Two\n', at: { line: 'Two' }, keys: ['Tab'], expect: '- One\n  - TwoX\n' },
	{ id: 'BL10', does: 'Shift+Tab on a middle bullet keeps the order', md: '- A\n  - B\n  - C\n  - D\n', at: { line: 'C' }, keys: ['Shift+Tab'], expect: '- A\n  - B\n- CX\n  - D\n' },
	{ id: 'NL14', does: 'Enter at the end of a numbered item starts the next number', md: '1. One\n', at: { line: 'One' }, keys: ['Enter'], expect: '1. One\n2. X\n' },
	{ id: 'TD13', does: 'Enter after a checked to-do starts an unchecked one', md: '- [x] Done\n', at: { line: 'Done' }, keys: ['Enter'], expect: '- [x] Done\n- [ ] X\n' },
	{ id: 'TD14', does: 'Enter at the start pushes the to-do down, checked', md: '- [x] Done\n', at: { line: 'Done', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: '- [ ] X\n- [x] Done\n' },
	{ id: 'TD15', does: '⌘Enter checks the to-do', md: '- [ ] Task\n', at: { line: 'Task' }, keys: [`${MOD}+Enter`], expect: '- [x] TaskX\n' },

	// MARK: Toggles
	{ id: 'TG1', does: 'Enter at the end of a closed toggle starts a toggle below', md: `${toggle('Tog', 'Child')}\n`, at: { line: 'Tog' }, keys: ['Enter'], expect: `${toggle('Tog', 'Child')}\n\n${toggle('X')}\n` },
	{ id: 'TG1', does: 'Enter at the end of an open toggle starts its first block', md: `${toggle('Tog', 'Child')}\n`, at: { line: 'Tog' }, keys: [`${MOD}+Enter`, 'Enter'], expect: `${toggle('Tog', 'X', 'Child')}\n` },
	{ id: 'TG3', does: 'Enter at the start pushes the toggle down with its blocks', md: `${toggle('Tog', 'Child')}\n`, at: { line: 'Tog', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: `${toggle('X')}\n\n${toggle('Tog', 'Child')}\n` },
	{ id: 'TG4', does: 'Enter on an empty toggle turns it into text', md: `${toggle('T')}\n`, at: { line: 'T' }, keys: ['Backspace', 'Enter'], expect: 'X\n' },
	{ id: 'TG16', does: 'Enter on an empty last line inside a toggle leaves it', md: `${toggle('Tog', 'Child')}\n`, at: { line: 'Tog' }, keys: [`${MOD}+Enter`, 'ArrowDown', 'End', 'Enter', 'Enter'], expect: `${toggle('Tog', 'Child')}\n\nX\n` },
	{ id: 'TG9 I?', does: 'Delete at the end of an open toggle pulls its first line up', md: `${toggle('Tog', 'Child')}\n`, at: { line: 'Tog' }, keys: [`${MOD}+Enter`, 'Delete'], expect: `${toggle('TogXChild')}\n` },
	{ id: 'TH1 I?', does: 'Enter at the end of a closed toggle heading starts text', md: ':::toggle Big {level=2}\nChild\n:::\n', at: { line: 'Big' }, keys: ['Enter'], expect: ':::toggle Big {level=2}\nChild\n:::\n\nX\n' },

	// MARK: Quotes
	{ id: 'Q1', does: 'Enter at the end of a quote leaves it', md: '> Said\n', at: { line: 'Said' }, keys: ['Enter'], expect: '> Said\n\nX\n' },
	{ id: 'Q1', does: 'Enter at the end of a quote of paragraphs leaves it', md: '> One\n>\n> Two\n', at: { line: 'One' }, keys: ['Enter'], expect: '> One\n>\n> Two\n\nX\n' },
	{ id: 'Q1', does: "Enter at the end of a quote's last paragraph leaves it", md: '> One\n>\n> Two\n', at: { line: 'Two' }, keys: ['Enter'], expect: '> One\n>\n> Two\n\nX\n' },
	{ id: 'Q2 I?', does: 'Enter in the middle of a quote splits off text below', md: '> Hello\n', at: { line: 'Hello', offset: 2 }, keys: ['Enter'], expect: '> He\n\nXllo\n' },
	{ id: 'Q3', does: 'Enter at the start pushes the quote down', md: '> Said\n', at: { line: 'Said', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: 'X\n\n> Said\n' },
	{ id: 'Q4', does: 'Enter on an empty quote turns it into text', md: '> S\n', at: { line: 'S' }, keys: ['Backspace', 'Enter'], expect: 'X\n' },
	{ id: 'Q5', does: 'Shift+Enter stays in the quote', md: '> Said\n', at: { line: 'Said' }, keys: ['Shift+Enter'], expect: '> Said\\\n> X\n' },
	{ id: 'Q6', does: 'Backspace at the start turns a quote into text', md: '> Said\n', at: { line: 'Said', offset: 0 }, keys: ['Backspace'], expect: 'XSaid\n' },

	// MARK: Callouts
	{ id: 'CO1', does: 'Enter at the end of a callout goes on inside it', md: '> [!note]\n> Body\n', at: { line: 'Body' }, keys: ['Enter'], expect: '> [!note]\n> Body\n>\n> X\n' },
	{ id: 'CO3 I?', does: 'Enter at the start pushes the callout down', md: '> [!note]\n> Body\n', at: { line: 'Body', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: 'X\n\n> [!note]\n> Body\n' },
	{ id: 'CO5', does: 'Shift+Enter stays in the callout line', md: '> [!note]\n> Body\n', at: { line: 'Body' }, keys: ['Shift+Enter'], expect: '> [!note]\n> Body\\\n> X\n' },
	{ id: 'CO8', does: 'Enter on an empty last line inside a callout leaves it', md: '> [!note]\n> Body\n', at: { line: 'Body' }, keys: ['Enter', 'Enter'], expect: '> [!note]\n> Body\n\nX\n' },
	{ id: 'CO12', does: "↓ from the last line of the page's last callout adds a line below", own: true, md: '> [!note]\n> Body\n>\n> Inner\n', at: { line: 'Inner' }, keys: ['ArrowDown'], expect: '> [!note]\n> Body\n>\n> Inner\n\nX\n' },

	// MARK: Code
	{ id: 'CD1', does: 'Enter in code types a new line', md: CODE, at: { line: 'code' }, keys: ['Enter'], expect: '```\ncode\nX\n```\n' },
	{ id: 'CD3', does: 'Shift+Enter in code types a new line', md: CODE, at: { line: 'code' }, keys: ['Shift+Enter'], expect: '```\ncode\nX\n```\n' },
	{ id: 'CD5', does: 'Backspace at the start of code does nothing', md: `One\n\n${CODE}`, at: { line: 'code', offset: 0 }, keys: ['Backspace'], expect: 'One\n\n```\nXcode\n```\n' },
	{ id: 'CD7', does: 'Shift+Tab in code outdents the line', md: '```\n\tcode\n```\n', at: { line: '\tcode' }, keys: ['Shift+Tab'], expect: '```\ncodeX\n```\n' },
	{ id: 'CD12', does: "↓ from the last line of the page's last code block adds a line below", own: true, md: CODE, at: { line: 'code' }, keys: ['ArrowDown'], expect: `${CODE}\nX\n` },
	{ id: 'TB9', does: "↓ from the last row of the page's last table adds a line below", own: true, md: TABLE, at: { line: 'c' }, keys: ['ArrowDown'], expect: `${TABLE}\nX\n` },

	// MARK: Images, dividers, views and page links
	{ id: 'IM1', does: '↓ onto an image selects it', own: true, md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown'], selected: 'image' },
	{ id: 'IM2', does: 'Enter on a selected image keeps it selected', own: true, md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', 'Enter'], selected: 'image' },
	{ id: 'IM3', does: 'Space on a selected image opens it full screen', md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', 'Space'], dialog: 'Pic' },
	{ id: 'IM3', does: 'Esc closes an image opened full screen from the keyboard, keeping it selected', md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', 'Space', 'Escape'], selected: 'image' },
	{ id: 'IM4', does: '⌘Enter on a selected image opens it full screen', md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', `${MOD}+Enter`], dialog: 'Pic' },
	{ id: 'IM7', does: 'Delete at the end of the line above an image selects it', md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['Delete'], selected: 'image' },
	{ id: 'IM5', does: 'Backspace on a selected image deletes it', md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', 'Backspace'], expect: 'OneX\n\nTwo\n' },
	{ id: 'DV1', does: '↑ from below onto a divider and Backspace deletes it', md: 'One\n\n---\n\nTwo\n', at: { line: 'Two', offset: 0 }, keys: ['ArrowUp', 'Backspace'], expect: 'OneX\n\nTwo\n' },
	{ id: 'DB1', does: '↓ onto a database view selects it', own: true, md: 'One\n\n```kioku-view\ndatabase: Reading list\n```\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown'], selected: 'view' },
	{ id: 'F5', does: "↓ from a selected divider at the page's end adds a line below", own: true, md: 'One\n\n---\n', at: { line: 'One' }, keys: ['ArrowDown', 'ArrowDown'], expect: 'One\n\n---\n\nX\n' },
	{ id: 'PL2', does: 'Enter on a selected page link opens the page', md: 'One\n\n[[Welcome]]\n', at: { line: 'One' }, keys: ['ArrowDown', 'Escape', 'Enter'], opens: 'Welcome' },
	{ id: 'PL3', does: '⌘Enter on a page link line opens the page', md: 'One\n\n[[Welcome]]\n', at: { line: 'One' }, keys: ['ArrowDown', `${MOD}+Enter`], opens: 'Welcome' },

	// MARK: Title
	{ id: 'TI1', does: 'Enter at the end of the title starts a first line', md: 'One\n', at: { title: 'end' }, keys: ['Enter'], expect: 'X\n\nOne\n' },
	{ id: 'TI5', does: '↓ in the title goes to the first block', md: 'One\n', at: { title: 'end' }, keys: ['ArrowDown'], expect: 'XOne\n' },
	{ id: 'TI5', does: '→ at the end of the title goes to the first block', md: 'One\n', at: { title: 'end' }, keys: ['ArrowRight'], expect: 'XOne\n' },
	{ id: 'TI7 I?', does: 'Backspace on an empty first line goes back to the title', md: 'One\n', at: { title: 'end' }, keys: ['Enter', 'Backspace'], title: 'BlocksX' },
	{ id: 'TI7 I?', does: 'Backspace at the start of the first block goes to the title', md: 'One\n', at: { line: 'One', offset: 0 }, keys: ['Backspace'], title: 'BlocksX' },
	{ id: 'TI8 I?', does: 'Esc in the title keeps what was typed', md: 'One\n', at: { title: 'end' }, keys: ['s', 'Escape'], renamed: 'Blockss' },
	{ id: 'TI2 I?', does: 'Enter in the middle of the title splits it', md: 'One\n', at: { title: 3 }, keys: ['Enter'], renamed: 'Blo', expect: 'Xcks\n\nOne\n' },

	// MARK: Block selection
	{ id: 'SEL2', does: '↓ out of a nested group selects the block after it', md: '- A\n  - B\n- C\n', at: { line: 'B' }, keys: ['Escape', 'ArrowDown'], selected: 'bullet' },
	{ id: 'SEL2', does: '↑ out of a nested group selects its parent', md: '- A\n  - B\n- C\n', at: { line: 'B' }, keys: ['Escape', 'ArrowUp', 'Enter'], expect: '- AX\n  - B\n- C\n' },
	{ id: 'SEL2', does: '↓ out of a nested group and Enter edits the block after', md: '- A\n  - B\n- C\n', at: { line: 'B' }, keys: ['Escape', 'ArrowDown', 'Enter'], expect: '- A\n  - B\n- CX\n' },
	{ id: 'SEL8', does: 'Tab nests the selected blocks', md: '- A\n- B\n- C\n', at: { line: 'B' }, keys: ['Escape', 'Shift+ArrowDown', 'Tab', 'Enter'], expect: '- A\n  - BX\n  - C\n' },
	{ id: 'SEL8', does: 'Shift+Tab lifts the selected blocks', md: '- A\n  - B\n', at: { line: 'B' }, keys: ['Escape', 'Shift+Tab', 'Enter'], expect: '- A\n- BX\n' },
	{ id: 'SEL14', does: '⌘Enter checks the selected to-do', md: '- [ ] Task\n', at: { line: 'Task' }, keys: ['Escape', `${MOD}+Enter`, 'Enter'], expect: '- [x] TaskX\n' }
];

// Playwright traces every window open in a worker during each of its tests, screencasting it, so a shared window
// in a worker that runs other suites too slows every case more the longer the worker runs. An option of their own
// gives these cases workers of their own, and a trace without screenshots keeps WebKit from encoding its frames.
test.use({ trace: { mode: 'retain-on-failure', screenshots: false } });

/** One workspace and window per worker, for the cases that leave the title alone */
const shared = test.extend<object, { blocks: { page: Page; workspace: TWorkspace } }>({
	blocks: [
		async ({ browser }, provide, workerInfo) => {
			const workspace = await createWorkspace('basic');
			await workspace.write('pic.png', '');
			workspace.commit();
			const context = await browser.newContext({
				...devices['Desktop Safari'],
				baseURL: workerInfo.project.use.baseURL
			});
			const page = await context.newPage();
			// The cases save their pages in versions, which one the app makes meanwhile would race
			await workspace.saveVersionsByHand(page);
			await workspace.open(page);
			await provide({ page, workspace });
			await context.close();
			await workspace.remove();
		},
		{ scope: 'worker' }
	]
});

test.describe('keyboard', () => {
	CASES.forEach((item, index) => {
		const name = `${caseName(item)} [${item.id}]`;
		if (item.title != null || item.renamed != null || item.dialog != null) {
			test(name, async ({ page, workspace }) => {
				await workspace.write('Blocks.md', item.md);
				await workspace.write('pic.png', '');
				workspace.commit();
				await workspace.open(page);
				await openCase(page, 'Blocks');
				await runCase(page, workspace, 'Blocks', item);
			});
			return;
		}
		shared(name, async ({ blocks: { page, workspace } }) => {
			const file = `Case ${index + 1}`;
			await workspace.write(`${file}.md`, item.md);
			workspace.commit();
			await openCase(page, file);
			await runCase(page, workspace, file, item);
		});
	});
});

/** What a case's test is named: whether it holds Notion's behavior, Notion's as inferred, or Kioku's own */
function caseName(item: TCase): string {
	if (item.own === true) {
		return `should differ from Notion on purpose: ${item.does}`;
	}
	if (item.id.endsWith('I?')) {
		return `should match Notion as inferred: ${item.does}`;
	}
	return `should match Notion: ${item.does}`;
}

async function openCase(page: Page, name: string): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name, exact: true }).click();
	await expect(title(page)).toHaveValue(name);
	await expect(editor(page)).toBeVisible();
}

async function runCase(
	page: Page,
	workspace: TWorkspace,
	name: string,
	item: TCase
): Promise<void> {
	await placeCaret(page, item.at);
	for (const key of item.keys) {
		await page.keyboard.press(key);
	}
	if (item.selected != null) {
		const selected = editor(page).locator('.kioku-block-selected');
		await expect(selected).toHaveCount(1);
		await expect(selected).toHaveAttribute('data-kind', item.selected);
		// Selected on the page, with nothing open over it
		await expect(page.getByRole('dialog')).toHaveCount(0);
	} else if (item.opens != null) {
		await expect(title(page)).toHaveValue(item.opens);
	} else if (item.dialog != null) {
		await expect(page.getByRole('dialog', { name: item.dialog })).toBeVisible();
	} else if (item.renamed != null && item.expect == null) {
		await expect(title(page)).toHaveValue(item.renamed);
		await expect(title(page)).not.toBeFocused();
	} else if (item.title != null) {
		await page.keyboard.type('X');
		await expect(title(page)).toHaveValue(item.title);
		await expect(title(page)).toBeFocused();
	} else {
		const renamed = item.renamed;
		if (renamed != null) {
			// The rename opens the page again under its new name, the title's slug, with the caret where it was
			await expect.poll(() => workspace.exists(`${renamed.toLowerCase()}.md`)).toBe(true);
			await expect(editor(page)).toBeFocused();
		}
		await page.keyboard.type('X');
	}
	// A new title is written as `title:`, and the file takes its slug
	const file = item.renamed == null ? `${name}.md` : `${item.renamed.toLowerCase()}.md`;
	const titled = item.renamed == null ? '' : `---\ntitle: ${item.renamed}\n---\n`;
	await expect
		.poll(() => workspace.read(file).catch(() => null))
		.toBe(`${titled}${item.expect ?? item.md}`);
}

function title(page: Page) {
	return page.getByRole('textbox', { name: 'Page title' });
}

/** Puts the caret `offset` characters into the line reading `line`, or into the title */
async function placeCaret(page: Page, at: TCase['at']): Promise<void> {
	if ('title' in at) {
		await title(page).click();
		await title(page).evaluate((input: HTMLInputElement, offset) => {
			const pos = offset === 'end' ? input.value.length : offset;
			input.setSelectionRange(pos, pos);
		}, at.title);
		return;
	}
	const line = editor(page)
		.locator('.kk-line, .kk-code-text, td')
		.filter({ hasText: new RegExp(`^${escape(at.line)}$`) })
		.first();
	await line.click();
	// The editor's Home and End go to the line's start and end, then the arrows go along it
	const offset = at.offset ?? 'end';
	await page.keyboard.press(offset === 'end' ? 'End' : 'Home');
	for (let i = 0; offset !== 'end' && i < offset; i++) {
		await page.keyboard.press('ArrowRight');
	}
}

function escape(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
