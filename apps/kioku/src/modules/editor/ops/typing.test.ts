// @vitest-environment happy-dom
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../blocks';
import { BlockRegistry } from '../spec/registry';
import { isOpen } from '../state/view-state';
import { crateHost } from '../testing/crate-host';
import { openEditor, type TTestEditor } from '../testing/test-editor';

/*
 * Notion's typing behavior on a page, by the editor behavior checklist's ids in brackets, see docs/behavior.md.
 * Each test opens a page as the app does, types and presses keys, and reads what the editor saves. What needs the
 * window, such as arrows, clicks, drags and block selection, is in e2e/editor-feel.e2e.ts and e2e/keyboard.e2e.ts.
 */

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
});

function open(text: string): Promise<TTestEditor> {
	return openEditor(text, { host, registry });
}

/** A toggle's Markdown with its blocks, each one line, as e2e/test.ts writes it */
function toggle(title: string, ...blocks: string[]): string {
	return [`:::toggle ${title}`, ...(blocks.length > 0 ? [blocks.join('\n\n')] : []), ':::'].join(
		'\n'
	);
}
