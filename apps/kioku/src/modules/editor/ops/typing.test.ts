// @vitest-environment happy-dom
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../blocks';
import { BlockRegistry } from '../spec/registry';
import { isOpen } from '../state/view-state';
import { crateHost } from '../testing/crate-host';
import { toggle } from '../testing/markdown';
import { openEditor, type TTestEditor } from '../testing/test-editor';

/*
 * Notion's typing behavior on a page, by the editor behavior checklist's ids in brackets, see docs/behavior.md.
 * Each test opens a page as the app does, types and presses keys, and reads what the editor saves. What needs the
 * window, such as arrows, clicks, drags and block selection, is in tests/e2e/editor/editor-feel.e2e.ts and
 * tests/e2e/editor/keyboard.e2e.ts.
 */

/*
 * The keyboard spec's rows that need no window, by their id (TX3, Q1 and the like, see docs/behavior.md): Enter,
 * Shift+Enter, Backspace, Delete, Tab and Shift+Tab at a line's edges, and typed characters. Backspace inside a line's
 * text is the browser's, not a key command, so a row that deletes text that way needs the window. Each case opens a
 * page, puts the caret in the line reading `at.line`, `at.offset` characters in or at its end, presses `keys` and types
 * `X`, so the saved text shows where the caret went. The rows that need arrows, block selection, the title or dialogs
 * are in tests/e2e/editor/keyboard.e2e.ts.
 */

interface TKeyCase {
	/** The spec's id, and `I?` when the row is Notion's behavior as inferred, not yet checked in Notion by hand */
	id: string;
	does: string;
	md: string;
	at: { line: string; offset?: number };
	/** Keys in ProseMirror's notation, such as `Shift-Enter`; a single character is typed */
	keys: string[];
	/** The saved text, with `X` typed where the caret ended */
	expect: string;
}

const CODE = '```\ncode\n```\n';
const TABLE = '| a | b |\n| - | - |\n| c | d |\n';

// One row per line, as the spec's tables are
// prettier-ignore
const KEY_CASES: TKeyCase[] = [
	// MARK: Text
	{ id: 'TX1', does: 'Enter at the end starts a text line below', md: 'One\n', at: { line: 'One' }, keys: ['Enter'], expect: 'One\n\nX\n' },
	{ id: 'TX2', does: 'Enter in the middle splits the line', md: 'Hello\n', at: { line: 'Hello', offset: 2 }, keys: ['Enter'], expect: 'He\n\nXllo\n' },
	{ id: 'TX3', does: 'Enter at the start pushes the line down with its color', md: 'Line {color=red}\n', at: { line: 'Line', offset: 0 }, keys: ['Enter'], expect: '\n\nXLine {color=red}\n' },
	{ id: 'TX5', does: 'Shift+Enter breaks the line', md: 'Line\n', at: { line: 'Line' }, keys: ['Shift-Enter'], expect: 'Line\\\nX\n' },
	{ id: 'TX6', does: 'Backspace at the start joins the line above', md: 'One\n\nTwo\n', at: { line: 'Two', offset: 0 }, keys: ['Backspace'], expect: 'OneXTwo\n' },
	{ id: 'TX6', does: 'Backspace below code goes to its end without joining', md: `${CODE}\nAfter\n`, at: { line: 'After', offset: 0 }, keys: ['Backspace'], expect: '```\ncodeX\n```\n\nAfter\n' },
	{ id: 'TX6', does: 'Backspace below a table goes to its last cell', md: `${TABLE}\nAfter\n`, at: { line: 'After', offset: 0 }, keys: ['Backspace'], expect: '| a | b |\n| - | - |\n| c | dX |\n\nAfter\n' },
	{ id: 'TX6', does: 'Backspace below an equation goes to its end', md: '$$\nx^2\n$$\n\nAfter\n', at: { line: 'After', offset: 0 }, keys: ['Backspace'], expect: '$$\nx^2X\n$$\n\nAfter\n' },
	{ id: 'TX9', does: 'Delete at the end pulls the next line up', md: 'One\n\nTwo\n', at: { line: 'One' }, keys: ['Delete'], expect: 'OneXTwo\n' },
	{ id: 'TX10', does: 'Tab nests the line under the list item above', md: '- One\n\nPara\n', at: { line: 'Para' }, keys: ['Tab'], expect: '- One\n\n  ParaX\n' },
	{ id: 'TX20', does: '~text~ strikes through', md: 'One\n', at: { line: 'One' }, keys: [' ', '~', 's', '~'], expect: 'One ~~s~~X\n' },

	// MARK: Headings
	{ id: 'H1', does: 'Enter at the end of a heading starts text', md: 'One\n\n# Title\n', at: { line: 'Title' }, keys: ['Enter'], expect: 'One\n\n# Title\n\nX\n' },
	{ id: 'H2 I?', does: 'Enter in a heading splits off text', md: 'One\n\n# Title\n', at: { line: 'Title', offset: 2 }, keys: ['Enter'], expect: 'One\n\n# Ti\n\nXtle\n' },
	{ id: 'H3', does: 'Enter at the start pushes the heading down', md: 'One\n\n# Title\n', at: { line: 'Title', offset: 0 }, keys: ['Enter'], expect: 'One\n\n\n# XTitle\n' },
	{ id: 'H6', does: 'Backspace at the start turns a heading into text', md: 'One\n\n# Title\n', at: { line: 'Title', offset: 0 }, keys: ['Backspace'], expect: 'One\n\nXTitle\n' },

	// MARK: Lists and to-dos
	{ id: 'BL1', does: 'Enter at the end starts another bullet', md: '- One\n', at: { line: 'One' }, keys: ['Enter'], expect: '- One\n- X\n' },
	{ id: 'BL2', does: 'Enter in the middle splits the bullet', md: '- Hello\n', at: { line: 'Hello', offset: 2 }, keys: ['Enter'], expect: '- He\n- Xllo\n' },
	{ id: 'BL4', does: 'Enter on an empty bullet turns it into text', md: '- One\n', at: { line: 'One' }, keys: ['Enter', 'Enter'], expect: '- One\n\nX\n' },
	{ id: 'BL4', does: 'Enter on an empty nested bullet lifts it', md: '- One\n  - Two\n', at: { line: 'Two' }, keys: ['Enter', 'Enter'], expect: '- One\n  - Two\n- X\n' },
	{ id: 'BL5', does: 'Shift+Enter breaks the line in a bullet', md: '- One\n', at: { line: 'One' }, keys: ['Shift-Enter'], expect: '- One\\\n  X\n' },
	{ id: 'BL6', does: 'Backspace at the start turns a bullet into text', md: '- One\n', at: { line: 'One', offset: 0 }, keys: ['Backspace'], expect: 'XOne\n' },
	{ id: 'BL10', does: 'Tab nests the bullet', md: '- One\n- Two\n', at: { line: 'Two' }, keys: ['Tab'], expect: '- One\n  - TwoX\n' },
	{ id: 'BL10', does: 'Shift+Tab on a middle bullet keeps the order', md: '- A\n  - B\n  - C\n  - D\n', at: { line: 'C' }, keys: ['Shift-Tab'], expect: '- A\n  - B\n- CX\n  - D\n' },
	{ id: 'NL14', does: 'Enter at the end of a numbered item starts the next number', md: '1. One\n', at: { line: 'One' }, keys: ['Enter'], expect: '1. One\n2. X\n' },
	{ id: 'TD13', does: 'Enter after a checked to-do starts an unchecked one', md: '- [x] Done\n', at: { line: 'Done' }, keys: ['Enter'], expect: '- [x] Done\n- [ ] X\n' },
	{ id: 'TD15', does: '⌘Enter checks the to-do', md: '- [ ] Task\n', at: { line: 'Task' }, keys: ['Mod-Enter'], expect: '- [x] TaskX\n' },

	// MARK: Toggles
	{ id: 'TG1', does: 'Enter at the end of a closed toggle starts a toggle below', md: `${toggle('Tog', 'Child')}\n`, at: { line: 'Tog' }, keys: ['Enter'], expect: `${toggle('Tog', 'Child')}\n\n${toggle('X')}\n` },
	{ id: 'TG1', does: 'Enter at the end of an open toggle starts its first block', md: `${toggle('Tog', 'Child')}\n`, at: { line: 'Tog' }, keys: ['Mod-Enter', 'Enter'], expect: `${toggle('Tog', 'X', 'Child')}\n` },
	{ id: 'TG9 I?', does: 'Delete at the end of an open toggle pulls its first line up', md: `${toggle('Tog', 'Child')}\n`, at: { line: 'Tog' }, keys: ['Mod-Enter', 'Delete'], expect: `${toggle('TogXChild')}\n` },
	{ id: 'TH1 I?', does: 'Enter at the end of a closed toggle heading starts text', md: ':::toggle Big {heading=2}\nChild\n:::\n', at: { line: 'Big' }, keys: ['Enter'], expect: ':::toggle Big {heading=2}\nChild\n:::\n\nX\n' },

	// MARK: Quotes
	{ id: 'Q1', does: 'Enter at the end of a quote leaves it', md: '> Said\n', at: { line: 'Said' }, keys: ['Enter'], expect: '> Said\n\nX\n' },
	{ id: 'Q1', does: 'Enter at the end of a quote of paragraphs leaves it', md: '> One\n>\n> Two\n', at: { line: 'One' }, keys: ['Enter'], expect: '> One\n>\n> Two\n\nX\n' },
	{ id: 'Q1', does: "Enter at the end of a quote's last paragraph leaves it", md: '> One\n>\n> Two\n', at: { line: 'Two' }, keys: ['Enter'], expect: '> One\n>\n> Two\n\nX\n' },
	{ id: 'Q2 I?', does: 'Enter in the middle of a quote splits off text below', md: '> Hello\n', at: { line: 'Hello', offset: 2 }, keys: ['Enter'], expect: '> He\n\nXllo\n' },
	{ id: 'Q5', does: 'Shift+Enter stays in the quote', md: '> Said\n', at: { line: 'Said' }, keys: ['Shift-Enter'], expect: '> Said\\\n> X\n' },
	{ id: 'Q6', does: 'Backspace at the start turns a quote into text', md: '> Said\n', at: { line: 'Said', offset: 0 }, keys: ['Backspace'], expect: 'XSaid\n' },

	// MARK: Callouts
	{ id: 'CO1', does: 'Enter at the end of a callout goes on inside it', md: '> [!note]\n> Body\n', at: { line: 'Body' }, keys: ['Enter'], expect: '> [!note]\n> Body\n>\n> X\n' },
	{ id: 'CO3', does: "Enter at the start of a callout's line moves its text into its first nested line", md: '> [!note]\n> Body\n', at: { line: 'Body', offset: 0 }, keys: ['Enter'], expect: '> [!note]\n>\n> XBody\n' },
	{ id: 'CO3', does: "Enter at the start of a titled callout's line moves its title into its first nested line", md: '> [!tip] Budget\n> 600 for both.\n', at: { line: 'Budget', offset: 0 }, keys: ['Enter'], expect: '> [!tip]\n>\n> XBudget\n>\n> 600 for both.\n' },
	{ id: 'CO5', does: 'Shift+Enter stays in the callout line', md: '> [!note]\n> Body\n', at: { line: 'Body' }, keys: ['Shift-Enter'], expect: '> [!note]\n> Body\\\n> X\n' },
	{ id: 'CO6', does: 'Backspace at the start of a callout holding nothing else joins the line above', md: 'Above\n\n> [!note]\n> Body\n', at: { line: 'Body', offset: 0 }, keys: ['Backspace'], expect: 'AboveXBody\n' },
	{ id: 'CO8', does: 'Enter on an empty last line inside a callout leaves it', md: '> [!note]\n> Body\n', at: { line: 'Body' }, keys: ['Enter', 'Enter'], expect: '> [!note]\n> Body\n\nX\n' },

	// MARK: Code
	{ id: 'CD1', does: 'Enter in code types a new line', md: CODE, at: { line: 'code' }, keys: ['Enter'], expect: '```\ncode\nX\n```\n' },
	{ id: 'CD3', does: 'Shift+Enter in code leaves it for a line below', md: CODE, at: { line: 'code' }, keys: ['Shift-Enter'], expect: '```\ncode\n```\n\nX\n' },
	{ id: 'CD5', does: 'Backspace at the start of code does nothing', md: `One\n\n${CODE}`, at: { line: 'code', offset: 0 }, keys: ['Backspace'], expect: 'One\n\n```\nXcode\n```\n' },
	{ id: 'CD7', does: 'Shift+Tab in code outdents the line', md: '```\n\tcode\n```\n', at: { line: '\tcode' }, keys: ['Shift-Tab'], expect: '```\ncodeX\n```\n' }
];

const host = crateHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.close());

describe('typing on a page', () => {
	it('should start a text line below a quote on Enter, and break the line on Shift+Enter [K2]', async () => {
		// Prepare
		const page = await open('> Said\n');

		// Act
		page.caret('Said');
		page.press('Shift-Enter');
		page.type('twice');
		page.press('Enter');
		page.type('```');

		// Assert
		expect(await page.saved()).toBe('> Said\\\n> twice\n\n```\n```\n');
	});

	it.each([
		['a to-do', '- [ ] Task\n', 'Task', 'Task\n'],
		['a toggle', `${toggle('Tog', 'Child')}\n`, 'Tog', 'Tog\n\nChild\n']
	])(
		'should turn %s into text on Backspace at its start, keeping its blocks [K5]',
		async (_, text, line, expected) => {
			// Prepare
			const page = await open(text);

			// Act
			page.caretBefore(line);
			page.press('Backspace');

			// Assert
			expect(await page.saved()).toBe(expected);
		}
	);

	it('should nest a block in the toggle above with Tab [K8]', async () => {
		// Prepare
		const page = await open(`${toggle('Tog', 'Child')}\n\nAfter\n`);

		// Act
		page.caret('After');
		page.press('Tab');

		// Assert
		expect(await page.saved()).toBe(`${toggle('Tog', 'Child', 'After')}\n`);
	});

	it('should leave a text line under a text line as it is on Tab, without typing spaces [K8]', async () => {
		// Prepare
		const page = await open('One\n\nTwo\n');

		// Act
		page.caret('Two');
		page.press('Tab');
		page.type('!');

		// Assert
		expect(await page.saved()).toBe('One\n\nTwo!\n');
	});

	it.each([
		['a bulleted list from "- " [M1]', '- ', '- X'],
		['a bulleted list from "* " [M1]', '* ', '- X'],
		['a numbered list from "1. " [M2]', '1. ', '1. X'],
		['a to-do from "[] " [M3]', '[] ', '- [ ] X'],
		['a heading from "# " [M4]', '# ', '# X'],
		['a toggle from "> " [M5]', '> ', toggle('X')],
		["a quote from '\" ' [M6]", '" ', '> X'],
		['a quote from "| " [M6]', '| ', '> X'],
		['a divider from "---", typing going on below it [M7]', '---', '---\n\nX'],
		['a code block from three backticks [M8]', '```', '```\nX\n```']
	])('should make %s', async (_, typed, expected) => {
		// Prepare
		const page = await open('Start\n');

		// Act
		page.caret('Start');
		page.press('Enter');
		page.type(typed);
		page.type('X');

		// Assert
		expect(await page.saved()).toBe(`Start\n\n${expected}\n`);
	});

	it.each([
		['a to-do', '4', '- [ ] Line'],
		['a bulleted list', '5', '- Line'],
		['a numbered list', '6', '1. Line'],
		['a toggle', '7', toggle('Line')],
		['code', '8', '```\nLine\n```']
	])('should turn a line into %s with ⌘⌥%s [S4]', async (_, key, expected) => {
		// Prepare
		const page = await open('Line\n');

		// Act
		page.caret('Line');
		page.press(`Mod-Alt-${key}`);

		// Assert
		expect(await page.saved()).toBe(`${expected}\n`);
	});

	it('should open and close the toggle at the caret with ⌘Enter, without writing it [T7]', async () => {
		// Prepare
		const text = `${toggle('Tog', 'Inside')}\n`;
		const page = await open(text);
		page.caret('Tog');

		// Act
		page.press('Mod-Enter');
		const opened = isOpen(page.view.state, 0);
		page.press('Mod-Enter');

		// Assert
		expect(opened).toBe(true);
		expect(isOpen(page.view.state, 0)).toBe(false);
		expect(await page.saved()).toBe(text);
	});

	it('should open every toggle with ⌥⌘T, and close them all once every one is open, without writing them [T7]', async () => {
		// Prepare
		const text = `${toggle('One', 'Inside')}\n\n${toggle('Two', 'Also inside')}\n`;
		const page = await open(text);
		page.caret('One');
		const second = page.view.state.doc.child(0).nodeSize;
		const opened = (): boolean[] => [0, second].map((pos) => isOpen(page.view.state, pos));

		// Act
		page.press('Mod-Enter');
		page.press('Mod-Alt-t');
		const allOpened = opened();
		page.press('Mod-Alt-t');

		// Assert
		expect(allOpened).toEqual([true, true]);
		expect(opened()).toEqual([false, false]);
		expect(await page.saved()).toBe(text);
	});

	it.each(KEY_CASES.map((item) => [`${caseName(item)} [${item.id}]`, item] as const))(
		'%s',
		async (_, item) => {
			// Prepare
			const page = await open(item.md);
			const { line, offset } = item.at;
			if (offset === 0) {
				page.caretBefore(line);
			} else {
				page.caret(offset == null ? line : line.slice(0, offset));
			}

			// Act
			for (const key of item.keys) {
				if (key.length === 1) {
					page.type(key);
				} else {
					page.press(key);
				}
			}
			page.type('X');

			// Assert
			expect(await page.saved()).toBe(item.expect);
		}
	);
});

function open(text: string): Promise<TTestEditor> {
	return openEditor(text, { host, registry });
}

/** What a case's test is named: whether it holds Notion's behavior or Notion's as inferred */
function caseName(item: TKeyCase): string {
	if (item.id.endsWith('I?')) {
		return `should match Notion as inferred: ${item.does}`;
	}
	return `should match Notion: ${item.does}`;
}
