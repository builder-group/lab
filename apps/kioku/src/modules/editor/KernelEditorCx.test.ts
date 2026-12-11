// @vitest-environment happy-dom
import { undo } from 'prosemirror-history';
import { Fragment, type Node } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { BUILT_IN_BLOCKS } from './blocks';
import { KernelEditorCx } from './KernelEditorCx';
import type { TMarkdownHost } from './markdown/host';
import { AttrsStep } from './model/attrs-step';
import { PLACED } from './model/page-source';
import { emptyBlock, emptyLine } from './model/read';
import { newBlock, newHolding } from './ops/blocks';
import { BlockRegistry } from './spec/registry';
import { isOpen, setOpen } from './state/view-state';
import { crateHost } from './testing/crate-host';
import { openEditor } from './testing/test-editor';

const host = crateHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.close());

describe('KernelEditorCx class', () => {
	it('should save typing through the engine and report the new text', async () => {
		// Prepare
		const { editor, view, changes } = await mount('One\n\n- Two\n');

		// Act
		type(view, 'Two', '!');
		await editor.settle();

		// Assert
		expect(changes).toEqual(['One\n\n- Two!\n']);
		expect(editor.currentText()).toBe('One\n\n- Two!\n');
	});

	it('should apply an outside change to changed blocks only, keeping the others and the caret', async () => {
		// Prepare
		const page = ':::toggle Tog\nInside\n:::\n\nMiddle\n\nLast\n';
		const { editor, view } = await mount(page);
		const toggle = view.nodeDOM(0);
		view.dispatch(setOpen(view.state.tr, [0], true));
		const last = lineEnd(view.state.doc, 'Last');
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, last)));

		// Act
		editor.receive(page.replace('Middle', 'Middle, by an agent'));
		await until(() => view.state.doc.child(1).textContent === 'Middle, by an agent');

		// Assert
		expect(view.nodeDOM(0)).toBe(toggle);
		expect(isOpen(view.state, 0)).toBe(true);
		expect(view.state.selection.from).toBe(lineEnd(view.state.doc, 'Last'));
		type(view, 'Last', '.');
		await editor.settle();
		expect(editor.currentText()).toBe(
			page.replace('Middle', 'Middle, by an agent').replace('Last', 'Last.')
		);
	});

	it('should keep the caret in a block an outside change gave only its anchor', async () => {
		// Prepare
		const { editor, view } = await mount('Intro\n\n:::synced\n\nOne\n\n:::\n\nAfter\n');
		const caret = lineEnd(view.state.doc, 'One');
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, caret)));

		// Act
		const received = await editor.receive('Intro\n\n:::synced ^one\n\nOne\n\n:::\n\nAfter\n');

		// Assert
		expect(received).toBe('applied');
		expect(view.state.selection.from).toBe(caret);
		type(view, 'One', '!');
		await editor.settle();
		expect(editor.currentText()).toBe('Intro\n\n:::synced ^one\n\nOne!\n\n:::\n\nAfter\n');
	});

	it('should keep the caret and the empty line before it when an outside change anchors a new synced block', async () => {
		// Prepare: Enter twice after a quote, then a synced block from / on the second empty line, saved without its
		// anchor; the synced block's empty first block isn't in the file
		const { editor, view } = await mount('> A quote\n\n> Next\n');
		const synced = registry.get('synced');
		if (synced == null) {
			throw new Error('No synced block');
		}
		const after = view.state.doc.child(0).nodeSize;
		const made = newHolding(synced, [emptyBlock('text')]);
		const tr = view.state.tr.insert(after, [emptyBlock('text'), made]);
		// In the line of the synced block's first block: past the empty line, into the synced block, past its own line
		// and into its group, block and line
		const inside = after + emptyBlock('text').nodeSize + 1 + emptyLine().nodeSize + 3;
		view.dispatch(tr.setSelection(TextSelection.create(tr.doc, inside)));
		await editor.settle();
		expect(editor.currentText()).toBe('> A quote\n\n\n:::synced\n:::\n\n> Next\n');

		// Act: Rust writes its anchor
		const received = await editor.receive('> A quote\n\n\n:::synced ^synced\n:::\n\n> Next\n');

		// Assert
		expect(received).toBe('applied');
		expect(view.state.doc.childCount).toBe(4);
		expect(view.state.selection.$from.node(1).attrs['kind']).toBe('synced');
		view.dispatch(view.state.tr.insertText('Water the beds'));
		await editor.settle();
		expect(editor.currentText()).toBe(
			'> A quote\n\n\n:::synced ^synced\n\nWater the beds\n\n:::\n\n> Next\n'
		);
	});

	it('should keep the typing and the anchor when an outside change anchors the block being typed in', async () => {
		// Prepare: typed while Rust writes the block's anchor, with saves held until the editor takes it
		const { editor, view } = await mount('Intro\n\n:::synced\n\nOne\n\n:::\n\nAfter\n');
		const release = editor.holdSaves();
		type(view, 'One', '!');

		// Act
		const received = await editor.receive('Intro\n\n:::synced ^one\n\nOne\n\n:::\n\nAfter\n');
		release();
		await editor.settle();

		// Assert
		expect(received).toBe('applied');
		expect(editor.currentText()).toBe('Intro\n\n:::synced ^one\n\nOne!\n\n:::\n\nAfter\n');
	});

	it('should keep the typing over an outside change of the same block that is more than an anchor', async () => {
		// Prepare
		const { editor, view } = await mount('Intro\n\n:::synced\n\nOne\n\n:::\n\nAfter\n');
		const release = editor.holdSaves();
		type(view, 'One', '!');

		// Act
		const received = await editor.receive('Intro\n\n:::synced ^one\n\nUno\n\n:::\n\nAfter\n');
		release();
		await editor.settle();

		// Assert
		expect(received).toBe('conflict');
		expect(editor.currentText()).toBe('Intro\n\n:::synced\n\nOne!\n\n:::\n\nAfter\n');
	});

	it('should keep a save when the page hands back the text from before it while it is written', async () => {
		// Prepare
		const page = 'One\n\nTwo\n';
		const { editor, view } = await mount(page);
		type(view, 'Two', '!');
		const saved = editor.settle();

		// Act
		const received = editor.receive(page);
		await saved;

		// Assert
		expect(await received).toBe('unchanged');
		expect(view.state.doc.child(1).textContent).toBe('Two!');
		expect(editor.currentText()).toBe('One\n\nTwo!\n');
	});

	it('should take no outside text read before a save the editor reported meanwhile', async () => {
		// Prepare
		const { editor, view } = await mount('One\n\nTwo\n');
		type(view, 'Two', '!');
		const saved = editor.settle();

		// Act: an agent's change, read before the typing reached the file
		const received = editor.receive('One, by an agent\n\nTwo\n');
		await saved;

		// Assert
		expect(await received).toBe('stale');
		expect(lines(view)).toEqual(['One', 'Two!']);
	});

	it('should take no outside text read before a save the editor reported before the text came', async () => {
		// Prepare
		const { editor, view } = await mount('One\n\nTwo\n');
		const written = editor.currentText();
		type(view, 'Two', '!');
		await editor.settle();

		// Act: an agent's change, read before the typing reached the file and handed over once it was saved
		const received = await editor.receive('One, by an agent\n\nTwo\n', written);

		// Assert
		expect(received).toBe('stale');
		expect(lines(view)).toEqual(['One', 'Two!']);
	});

	it('should keep typing not saved yet past an outside change in another block, and undo only the typing', async () => {
		// Prepare
		const { editor, view } = await mount('One\n\nTwo\n\nThree\n');
		type(view, 'One', ' typed');
		const caret = lineEnd(view.state.doc, 'One typed');
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, caret)));

		// Act
		const received = await editor.receive('One\n\nTwo\n\nThree, by an agent\n');

		// Assert
		expect(received).toBe('applied');
		expect(lines(view)).toEqual(['One typed', 'Two', 'Three, by an agent']);
		expect(view.state.selection.from).toBe(caret);
		undo(view.state, view.dispatch);
		expect(lines(view)).toEqual(['One', 'Two', 'Three, by an agent']);
		await editor.settle();
		expect(editor.currentText()).toBe('One\n\nTwo\n\nThree, by an agent\n');
	});

	it('should keep the person’s text where an outside change changed the block they type in', async () => {
		// Prepare
		const { editor, view } = await mount('One\n\nTwo\n\nThree\n');
		type(view, 'Two', ' typed');

		// Act
		const received = await editor.receive('One\n\nTwo, by an agent\n\nThree, by an agent\n');

		// Assert
		expect(received).toBe('conflict');
		expect(lines(view)).toEqual(['One', 'Two typed', 'Three, by an agent']);
		await editor.settle();
		expect(editor.currentText()).toBe('One\n\nTwo typed\n\nThree, by an agent\n');
	});

	it('should wait for an IME to end its composition before taking an outside change', async () => {
		// Prepare
		const { editor, view } = await mount('One\n\nTwo\n');
		view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
		expect(view.composing).toBe(true);

		// Act
		const received = editor.receive('One\n\nTwo, by an agent\n');
		await new Promise((resolve) => setTimeout(resolve, 150));
		const whileComposing = lines(view);
		view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }));

		// Assert
		expect(whileComposing).toEqual(['One', 'Two']);
		expect(await received).toBe('applied');
		expect(lines(view)).toEqual(['One', 'Two, by an agent']);
	});

	it('should save a line left empty, then what is typed into it, and take it out again', async () => {
		// Prepare
		const page = 'One\n\nTwo\n';
		const { editor, view, changes } = await mount(page);
		const end = view.state.doc.child(0).nodeSize;

		// Act
		view.dispatch(view.state.tr.insert(end, emptyBlock('text')));
		await editor.settle();
		view.dispatch(view.state.tr.insertText('New', end + 2));
		await editor.settle();
		view.dispatch(view.state.tr.delete(end + 2, end + 5));
		await editor.settle();
		type(view, 'Two', '!');
		await editor.settle();
		view.dispatch(view.state.tr.delete(end, end + 4));
		await editor.settle();

		// Assert
		expect(changes).toEqual([
			'One\n\n\nTwo\n',
			'One\n\nNew\n\nTwo\n',
			'One\n\n\nTwo\n',
			'One\n\n\nTwo!\n',
			'One\n\nTwo!\n'
		]);
	});

	it('should read the empty lines between blocks, and copy them when a block beside them changes', async () => {
		// Prepare
		const page = '# Plan\n\n\n  One\n\n\n\n* a\n\n\n* b\n';
		const { editor, view, changes } = await mount(page, { isHeadingTitle: true });
		const shown = lines(view);

		// Act
		type(view, 'a', '!');
		await editor.settle();

		// Assert
		expect(shown).toEqual(['', 'One', '', '', 'a', '', 'b']);
		expect(changes).toEqual([page.replace('* a', '* a!')]);
	});

	it('should keep an empty line at the end in the editor alone, below what an outside change adds', async () => {
		// Prepare
		const { editor, view, changes } = await mount('One\n');
		view.dispatch(view.state.tr.insert(view.state.doc.content.size, emptyBlock('text')));
		await editor.settle();

		// Act
		await editor.receive('One\n\n\nTwo, by an agent\n');
		const received = lines(view);
		view.dispatch(view.state.tr.insertText('Three', view.state.doc.content.size - 2));
		await editor.settle();

		// Assert
		expect(received).toEqual(['One', '', 'Two, by an agent', '']);
		expect(changes.at(-1)).toBe('One\n\n\nTwo, by an agent\n\nThree\n');
	});

	it('should save a line the / menu turned into a to-do while the line’s first save was on its way', async () => {
		// Prepare: the first save's answer waits until the line is a to-do
		let release = (): void => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		let saves = 0;
		const slow: TMarkdownHost = {
			parse: (text) => host.parse(text),
			serialize: async (edit, original) => {
				saves += 1;
				if (saves === 1) {
					await held;
				}
				return host.serialize(edit, original);
			}
		};
		const page = await openEditor('Notes\n', { host: slow, registry });
		page.caret('Notes');
		page.press('Enter');
		page.type('/todo');
		const first = page.saved();
		await until(() => saves === 1);

		// Act: the empty to-do is saved before its text is typed
		page.pick('todo');
		release();
		await first;
		await page.saved();
		page.type('Return it');

		// Assert
		expect(await page.saved()).toBe('Notes\n\n- [ ] Return it\n');
	});

	it('should give a block’s bytes after text beyond ASCII, whose spans count bytes', async () => {
		// Prepare: Ü takes two bytes and the emoji four, one and two UTF-16 units
		const { editor, view } = await mount('Über 🌱\n\n- Water\n\nLast\n');
		const item = view.state.doc.child(1);

		// Act
		const bytes = editor.bytesOf([item]);
		const lines = editor.linesOf([item]);

		// Assert
		expect(bytes).toBe('- Water');
		expect(lines).toMatchObject({ from: 3, to: 3 });
	});

	it('should take an outside change to a block after text beyond ASCII', async () => {
		// Prepare
		const { editor, view } = await mount('Über 🌱\n\nOne\n\nTwo\n');
		const first = view.nodeDOM(0);

		// Act
		const received = await editor.receive('Über 🌱\n\nOne\n\nTwo, by an agent\n');

		// Assert
		expect(received).toBe('applied');
		expect(lines(view)).toEqual(['Über 🌱', 'One', 'Two, by an agent']);
		expect(view.nodeDOM(0)).toBe(first);
	});

	it('should keep a toggle open when an outside change writes into it', async () => {
		// Prepare
		const page = 'Before\n\n:::toggle Tog\nInside\n:::\n';
		const { editor, view } = await mount(page);
		const at = view.state.doc.child(0).nodeSize;
		view.dispatch(setOpen(view.state.tr, [at], true));

		// Act
		await editor.receive('Before\n\n:::toggle Tog\nInside\n\nMore inside\n:::\n');

		// Assert
		expect(view.state.doc.child(1).textContent).toContain('More inside');
		expect(isOpen(view.state, at)).toBe(true);
	});

	it('should list headings and toggle headings as typed, and count words', async () => {
		// Prepare
		// The text after a frontmatter with `title:`, whose leading level-1 heading is an ordinary heading
		const page = '# Plan\n\nSome words here\n\n:::toggle Details {heading=2}\n### Inside\n:::\n';
		const { editor, view } = await mount(page);

		// Act
		view.dispatch(view.state.tr.insert(view.state.doc.content.size, heading('Next', 2)));

		// Assert
		expect(editor.outline().map((h) => [h.level, h.text])).toEqual([
			[1, 'Plan'],
			[2, 'Details'],
			[3, 'Inside'],
			[2, 'Next']
		]);
		expect(editor.words()).toBe(7);
	});

	it('should leave out a leading level-1 heading while it is the title, and keep it on a save', async () => {
		// Prepare
		const { editor, view, changes } = await mount('# Plan\n\nBeds\n', { isHeadingTitle: true });

		// Act
		type(view, 'Beds', '!');
		await editor.settle();

		// Assert
		expect(lines(view)).toEqual(['Beds!']);
		expect(editor.outline()).toEqual([]);
		expect(changes).toEqual(['# Plan\n\nBeds!\n']);
	});

	it('should show a leading level-1 heading as a block unless told it is the title', async () => {
		// Prepare: a part of a page, such as a gallery card's start or a review's first section, is told nothing
		const page = '# Plan\n\nBeds\n';

		// Act
		const { editor, view } = await mount(page);

		// Assert
		expect(lines(view)).toEqual(['Plan', 'Beds']);
		expect(editor.outline().map((h) => [h.level, h.text])).toEqual([[1, 'Plan']]);
	});

	it('should tell the outline only of a change of its headings, not of typing elsewhere', async () => {
		// Prepare: the Contents of a long page redraws on what the outline tells it, so typing in a paragraph must not
		const { editor, view } = await mount(
			'## Plan\n\nBeds\n\n:::toggle Tog {heading=2}\n### Inside\n:::\n'
		);
		const told = vi.fn();
		editor.onOutlineChange(told);
		const before = editor.outline();

		// Act
		type(view, 'Beds', ' and paths');

		// Assert
		expect(editor.outline()).toBe(before);
		expect(told).not.toHaveBeenCalled();

		// Act: a heading renamed, also one nested in a toggle
		type(view, 'Inside', ' out');

		// Assert
		expect(told).toHaveBeenCalledTimes(1);
		expect(editor.outline().map((h) => h.text)).toEqual(['Plan', 'Tog', 'Inside out']);
		expect(editor.headingElement(2)?.textContent).toBe('Inside out');
	});

	it('should reveal a heading in a closed toggle without moving the caret', async () => {
		// Prepare
		const { editor, view } = await mount('First\n\n:::toggle Tog\n## Hidden\n:::\n');
		const caret = lineEnd(view.state.doc, 'First');
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, caret)));
		const hidden = editor.outline().findIndex((h) => h.text === 'Hidden');
		const toggleAt = view.state.doc.child(0).nodeSize;

		// Act
		editor.revealHeading(hidden);

		// Assert
		expect(isOpen(view.state, toggleAt)).toBe(true);
		expect(view.state.selection.from).toBe(caret);
	});

	it.each<[string, string]>([
		['a simple table', '| Name | Qty |\n|---|---:|\n| Milk   |  2 |\n| Eggs | 12   |\n'],
		['a list with odd markers', '* One\n*   Two\n'],
		['an anchored line', 'Anchored ^a1b2\n']
	])(
		'should write %s back byte for byte when ⌘Z takes back a step Rust wrote',
		async (_, block) => {
			// Prepare
			const before = `Intro\n\n${block}\nEnd\n`;
			const after = `Intro\n\nEnd\n`;
			const { editor, view } = await mount(before);
			expect(await editor.receiveStep(after, (tr) => tr)).toBe(true);
			await editor.settle();

			// Act
			undo(view.state, view.dispatch);
			editor.tieTo(before);
			await editor.settle();

			// Assert
			expect(editor.currentText()).toBe(before);
		}
	);

	describe('a refused save', () => {
		it('should save the typing then and after it, read again against the page on disk', async () => {
			// Prepare: a bug ties a block to bytes that are no block of the page, which the engine refuses in every save
			// that names them
			const errors: unknown[] = [];
			const { editor, view, changes } = await mount('One\n\nTwo\n\nThree\n', {
				readText: () => Promise.resolve('One\n\nTwo\n\nThree\n'),
				onSaveRefused: (error) => errors.push(error)
			});
			untie(view, 'Two', [1, 3]);
			const caret = lineEnd(view.state.doc, 'Two');
			view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, caret)));

			// Act
			type(view, 'Two', '!');
			await editor.settle();
			type(view, 'Three', '?');
			await editor.settle();

			// Assert
			expect(errors).toEqual([]);
			expect(changes).toEqual(['One\n\nTwo!\n\nThree\n', 'One\n\nTwo!\n\nThree?\n']);
			expect(view.state.selection.from).toBe(caret + 1);
		});

		it('should keep the person’s text where the page read again changed the same block, and take the rest', async () => {
			// Prepare: an agent changed two blocks on disk, one of them the block the person types in
			const errors: unknown[] = [];
			const { editor, view, changes } = await mount('One\n\nTwo\n', {
				readText: () => Promise.resolve('One, by an agent\n\nTwo, by an agent\n'),
				onSaveRefused: (error) => errors.push(error)
			});
			untie(view, 'Two', [1, 3]);

			// Act
			type(view, 'Two', ' typed');
			await editor.settle();

			// Assert: the page's write then merges this with the file, the typing taking the lines both changed
			expect(errors).toEqual([]);
			expect(lines(view)).toEqual(['One, by an agent', 'Two typed']);
			expect(changes).toEqual(['One, by an agent\n\nTwo typed\n']);
		});

		it('should save what can’t be written as its block is as plain text, keep the block, and save it once it can', async () => {
			// Prepare: a page link whose page's name a link can't hold, in a quote
			let tells = 0;
			const { editor, view, changes } = await mount('One\n\n> Two\n>\n> Three\n', {
				onSavedPlain: () => (tells += 1)
			});
			const link = view.state.schema.nodes['wiki_link']?.create({ target: 'a]]b' });
			const at = lineEnd(view.state.doc, 'Three');

			// Act
			view.dispatch(view.state.tr.insert(at, link ?? []));
			await editor.settle();
			const shown = view.state.doc.toString();
			type(view, 'One', '!');
			await editor.settle();
			type(view, 'Two', '!');
			await editor.settle();
			const afterTyping = view.state.doc.toString();
			const linkAt = at + 2;
			view.dispatch(view.state.tr.delete(linkAt, linkAt + 1));
			await editor.settle();

			// Assert
			expect(shown).toContain('wiki_link');
			expect(afterTyping).toContain('wiki_link');
			expect(changes).toEqual([
				'One\n\n> Two\n>\n> Threea]]b\n',
				'One!\n\n> Two\n>\n> Threea]]b\n',
				'One!\n\n> Two!\n>\n> Threea]]b\n',
				'One!\n\n> Two!\n>\n> Three\n'
			]);
			expect(tells).toBe(1);
		});

		it('should tell a save refused again after recovering, once, and try again with the next change', async () => {
			// Prepare: an engine that refuses every save until it is fixed
			let isBroken = true;
			let saves = 0;
			const broken: TMarkdownHost = {
				parse: (text) => host.parse(text),
				serialize: (edit, original) => {
					saves += 1;
					return isBroken ? Promise.reject(new Error('refused')) : host.serialize(edit, original);
				}
			};
			const errors: unknown[] = [];
			const { editor, view, changes } = await mount('One\n\nTwo\n', {
				host: broken,
				onSaveRefused: (error) => errors.push(error)
			});

			// Act
			type(view, 'Two', '!');
			await editor.settle();
			await new Promise((resolve) => setTimeout(resolve, 400));
			const refused = saves;
			isBroken = false;
			type(view, 'One', '?');
			await editor.settle();

			// Assert
			expect(refused).toBe(2);
			expect(errors).toHaveLength(1);
			expect(changes).toEqual(['One?\n\nTwo!\n']);
		});

		it('should keep edits refused twice waiting, so the page settling before it closes tries them again', async () => {
			// Prepare: an engine that refuses every save until it is fixed
			let isBroken = true;
			const broken: TMarkdownHost = {
				parse: (text) => host.parse(text),
				serialize: (edit, original) =>
					isBroken ? Promise.reject(new Error('refused')) : host.serialize(edit, original)
			};
			const errors: unknown[] = [];
			const { editor, view, changes } = await mount('One\n\nTwo\n', {
				host: broken,
				onSaveRefused: (error) => errors.push(error)
			});
			type(view, 'Two', '!');
			await editor.settle();
			const isWaiting = editor.hasRefused;

			// Act: the page writes its typing as it closes, with no change since
			isBroken = false;
			await editor.settle();

			// Assert
			expect(isWaiting).toBe(true);
			expect(errors).toHaveLength(1);
			expect(editor.hasRefused).toBe(false);
			expect(changes).toEqual(['One\n\nTwo!\n']);
		});
	});
});

/**
 * Ties the block whose line reads `line` to `span` as if a save had placed it there, as a bug in placing an answer
 * would
 */
function untie(view: EditorView, line: string, span: [number, number]): void {
	const pos = lineEnd(view.state.doc, line) - line.length - 2;
	const block = view.state.doc.nodeAt(pos);
	if (block?.type.name !== 'block') {
		throw new Error(`No block reading ${line}`);
	}
	const step = new AttrsStep(new Map([[pos, { ...block.attrs, span }]]));
	view.dispatch(view.state.tr.step(step).setMeta(PLACED, true).setMeta('addToHistory', false));
}

/** A heading block made as the `/` menu makes one */
function heading(text: string, level: number): Node {
	const block = registry.get('heading');
	if (block == null) {
		throw new Error('No heading block');
	}
	return newBlock(block, { level }, Fragment.from(emptyBlock('text').type.schema.text(text)));
}

function lines(view: EditorView): string[] {
	const texts: string[] = [];
	view.state.doc.forEach((node) => texts.push(node.textContent));
	return texts;
}

async function mount(
	text: string,
	options: {
		isHeadingTitle?: boolean;
		host?: TMarkdownHost;
		readText?: () => Promise<string | null>;
		onSavedPlain?: () => void;
		onSaveRefused?: (error: unknown) => void;
	} = {}
): Promise<{ editor: KernelEditorCx; view: EditorView; changes: string[] }> {
	const changes: string[] = [];
	const editor = new KernelEditorCx({
		registry,
		host: options.host ?? host,
		rememberAs: 'Page.md',
		label: 'Page text',
		plugins: [],
		isReadOnly: () => false,
		isHeadingTitle: () => options.isHeadingTitle ?? false,
		onChange: (next) => changes.push(next),
		readText: options.readText,
		onSavedPlain: options.onSavedPlain,
		onSaveRefused:
			options.onSaveRefused ??
			((error) => {
				throw error;
			}),
		onError: (error) => {
			throw error;
		}
	});
	const root = document.createElement('div');
	document.body.append(root);
	editor.mount(root, text);
	await editor.ready();
	const view = (editor as unknown as { view: EditorView }).view;
	return { editor, view, changes };
}

function lineEnd(doc: Node, line: string): number {
	let at = -1;
	doc.descendants((node, pos) => {
		if (at < 0 && node.type.name === 'line' && node.textContent === line) {
			at = pos + 1 + node.content.size;
		}
		return at < 0;
	});
	return at;
}

function type(view: EditorView, line: string, text: string): void {
	view.dispatch(view.state.tr.insertText(text, lineEnd(view.state.doc, line)));
}

async function until(check: () => boolean): Promise<void> {
	for (let i = 0; i < 50 && !check(); i++) {
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
}
