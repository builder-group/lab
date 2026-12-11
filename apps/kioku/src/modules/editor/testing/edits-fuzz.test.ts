// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { redo, undo } from 'prosemirror-history';
import type { Node } from 'prosemirror-model';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../blocks';
import type { TMarkdownHost } from '../markdown/host';
import { readDocument } from '../model/read';
import { blockAttrs } from '../model/schema';
import {
	blockRange,
	duplicateRange,
	insertAt,
	moveRange,
	newBlock,
	removeRange,
	shiftRange,
	turnInto,
	type TBlock
} from '../ops/blocks';
import { canDropBeside, dropBeside, tidyColumns } from '../ops/columns';
import { addColumn, addRow, removeColumn, removeRow } from '../ops/table';
import { BlockRegistry } from '../spec/registry';
import { holdsBlocks } from '../spec/types';
import { crateHost } from './crate-host';
import { openEditor, type TTestEditor } from './test-editor';

/*
 * Random edits, saved: pages of everything other apps write, the crate's corpus and the playground's pages are each
 * edited as a person does, with the editor's keys and block operations, and saved after every few edits. Each save
 * must land, the page must hold every word the editor shows, and a save the engine refused at first must be rare.
 *
 * The pages and edits come from a seed, the test's number and one of its edits, so a failure runs again alone:
 *
 *   KIOKU_FUZZ_SEED=1234 KIOKU_FUZZ_CASES=1 pnpm vitest run src/modules/editor/testing/edits-fuzz.test.ts
 *
 * More pages find more: 2500 take half a minute, with the crate's example built in release.
 */

/* eslint-disable turbo/no-undeclared-env-vars */
const CASES = Number(process.env['KIOKU_FUZZ_CASES'] ?? 60);
const FIRST_SEED = Number(process.env['KIOKU_FUZZ_SEED'] ?? 1);
/* eslint-enable turbo/no-undeclared-env-vars */

const SAVES_PER_PAGE = 12;

const registry = new BlockRegistry(BUILT_IN_BLOCKS);
const crate = crateHost();
afterAll(() => crate.close());

describe('random edits', () => {
	it('should each be saved, with every word on the page', { timeout: 3600_000 }, async () => {
		const refusals: string[] = [];
		const failures: string[] = [];
		const host: TMarkdownHost = {
			parse: (text) => crate.parse(text),
			serialize: async (edit, original, isPlainly) => {
				try {
					const output = await crate.serialize(edit, original, isPlainly);
					if (output.is_plain === true) {
						refusals.push('written as plain text');
					}
					return output;
				} catch (error) {
					refusals.push(String(error));
					throw error;
				}
			}
		};
		const pasted = await readPieces();

		// Act
		for (let seed = FIRST_SEED; seed < FIRST_SEED + CASES; seed++) {
			const rng = new Rng(seed);
			const page = pageOf(rng);
			const editor = await openEditor(page, { host, registry });
			const edits: string[] = [];
			try {
				for (let save = 0; save < SAVES_PER_PAGE; save++) {
					for (let count = 1 + rng.below(3); count > 0; count--) {
						edits.push(act(editor, pasted, rng));
					}
					const saved = await editor.saved();
					const shown = letters(editor.view.state.doc.textContent);
					expect(isWithin(shown, letters(saved)), `${shown}\n${saved}`).toBe(true);
				}
			} catch (error) {
				failures.push(`seed ${seed}: ${String(error)}\n${edits.join('\n')}\n${page}`);
			} finally {
				editor.close();
			}
		}

		// Assert
		expect(failures).toEqual([]);
		expect(refusals.length / (CASES * SAVES_PER_PAGE), refusals.join('\n')).toBeLessThan(0.01);
	});
});

/** Only letters and digits: marks and escapes the Markdown has between them are no words, and entities others' */
function letters(text: string): string {
	return text.replace(/[^a-z0-9]/gi, '');
}

/** Whether `text` holds `part`'s characters in their order, with others between them, such as a link's address */
function isWithin(part: string, text: string): boolean {
	let at = 0;
	for (const char of text) {
		if (char === part[at]) {
			at += 1;
		}
	}
	return at === part.length;
}

// MARK: - Edits

type TEdit = (edit: TEditing) => string | null;

interface TEditing {
	editor: TTestEditor;
	state: EditorState;
	block: TBlock;
	kind: string;
	blocks: readonly TBlock[];
	pasted: readonly Node[];
	rng: Rng;
	dispatch: (tr: Transaction) => void;
}

/** One edit, named for a failure's report */
function act(editor: TTestEditor, pasted: readonly Node[], rng: Rng): string {
	const { state } = editor.view;
	const blocks = blocksOf(state.doc);
	const block = rng.pick(blocks);
	const kind = blockAttrs(block.node).kind;
	const dispatch = (tr: Transaction): void => editor.view.dispatch(tr);
	const hasLine = linesOf(state.doc).length > 0;
	const name = hasLine ? rng.pick(Object.keys(EDITS)) : 'insert';
	const edited = EDITS[name]?.({ editor, state, block, kind, blocks, pasted, rng, dispatch });
	return `${name}: ${edited ?? 'nothing to do'}`;
}

const EDITS: Record<string, TEdit> = {
	type: (edit) => {
		const at = putCaret(edit);
		const text = edit.rng.pick(TYPED);
		edit.editor.type(text);
		return `${JSON.stringify(text)} ${at}`;
	},
	enter: (edit) => {
		const at = putCaret(edit);
		press(edit.editor, 'Enter');
		const text = edit.rng.pick(['', ...TYPED]);
		edit.editor.type(text);
		return `${at}, then ${JSON.stringify(text)}`;
	},
	breakLine: (edit) => {
		const at = putCaret(edit);
		press(edit.editor, 'Shift-Enter');
		edit.editor.type('zebra');
		return at;
	},
	backspace: (edit) => {
		const at = putCaret(edit, 'start');
		press(edit.editor, 'Backspace');
		return at;
	},
	delete: (edit) => {
		const at = putCaret(edit, 'end');
		press(edit.editor, 'Delete');
		return at;
	},
	indent: (edit) => {
		const at = putCaret(edit);
		const key = edit.rng.pick(['Tab', 'Shift-Tab']);
		press(edit.editor, key);
		return `${key} ${at}`;
	},
	replaceSelection: ({ editor, state, rng, dispatch }) => {
		const lines = linesOf(state.doc);
		const first = rng.below(lines.length);
		const start = lines[first];
		const end = lines[Math.min(lines.length - 1, first + rng.below(4))];
		if (start == null || end == null) {
			return null;
		}
		const from = rng.within(start);
		const to = rng.within(end);
		if (from >= to) {
			return null;
		}
		const selected = TextSelection.between(state.doc.resolve(from), state.doc.resolve(to));
		dispatch(state.tr.setSelection(selected));
		const key = rng.pick(['Backspace', 'Enter', 'x']);
		if (key === 'x') {
			editor.type('x');
		} else {
			press(editor, key);
		}
		return `${key} over ${JSON.stringify(state.doc.textBetween(from, to, '|'))}`;
	},
	mark: ({ state, rng, dispatch }) => {
		const line = rng.pick(linesOf(state.doc));
		const type = state.schema.marks[rng.pick(MARKS)];
		const [from, to] = [rng.within(line), rng.within(line)].sort((a, b) => a - b);
		if (type == null || from == null || to == null || from === to) {
			return null;
		}
		if (state.doc.resolve(from).parent.type.name === 'code_text') {
			return null;
		}
		dispatch(state.tr.addMark(from, to, type.create()));
		return `${type.name} on ${JSON.stringify(state.doc.textBetween(from, to))}`;
	},
	color: ({ state, block, kind, rng, dispatch }) => {
		if (registry.get(kind)?.colors !== true) {
			return null;
		}
		const attrs = blockAttrs(block.node);
		const data = { ...attrs.data, [rng.pick(['color', 'background'])]: 'red' };
		dispatch(state.tr.setNodeMarkup(block.pos, undefined, { ...attrs, data }));
		return kind;
	},
	turnInto: ({ state, block, kind, rng, dispatch }) => {
		const { spec, attrs } = rng.pick(INSERTED);
		const tr = state.tr;
		if (!turnInto(tr, block.pos, spec, attrs, registry)) {
			return null;
		}
		dispatch(tr);
		return `${kind} into ${spec.id}`;
	},
	insert: ({ state, block, kind, rng, dispatch }) => {
		const { spec, attrs } = rng.pick(INSERTED);
		const { from, to } = blockRange(block);
		dispatch(state.tr.insert(rng.pick([from, to]), newBlock(spec, attrs)));
		return `${spec.id} beside ${kind}`;
	},
	paste: ({ state, block, kind, pasted, rng, dispatch }) => {
		const { from, to } = blockRange(block);
		const tr = state.tr;
		const content = rng.pick(pasted);
		insertAt(tr, rng.pick([{ before: from }, { after: to }]), [...content.children]);
		dispatch(tr);
		return `${JSON.stringify(content.textContent)} beside ${kind}`;
	},
	move: ({ state, block, kind, blocks, rng, dispatch }) => {
		const target = rng.pick(blocks);
		if (isLayout(block) || isLayout(target)) {
			return null;
		}
		const { from, to } = blockRange(target);
		const places = [{ before: from }, { after: to }];
		const isHolder = holdsBlocks(registry.get(blockAttrs(target.node).kind));
		const place =
			isHolder && rng.chance(30) ? { into: from, isFirst: rng.chance(50) } : rng.pick(places);
		const tr = state.tr;
		if (moveRange(tr, blockRange(block), place) == null) {
			return null;
		}
		return dispatchTidied(tr, dispatch, `${kind} ${JSON.stringify(place)}`);
	},
	moveBeside: ({ state, block, kind, blocks, rng, dispatch }) => {
		const target = rng.pick(blocks);
		if (isLayout(block) || !canDropBeside(state.doc, target.pos, registry)) {
			return null;
		}
		const tr = state.tr;
		const place = { beside: target.pos, side: 'right' } as const;
		if (dropBeside(tr, [blockRange(block)], place, false, registry) == null) {
			return null;
		}
		dispatch(tr);
		return kind;
	},
	shift: ({ state, block, kind, rng, dispatch }) => {
		if (isLayout(block)) {
			return null;
		}
		const tr = state.tr;
		shiftRange(tr, blockRange(block), rng.pick([1, -1]));
		return dispatchTidied(tr, dispatch, kind);
	},
	duplicate: ({ state, block, kind, dispatch }) => {
		if (isLayout(block)) {
			return null;
		}
		const tr = state.tr;
		duplicateRange(tr, blockRange(block));
		return dispatchTidied(tr, dispatch, kind);
	},
	remove: ({ state, block, kind, dispatch }) => {
		if (isLayout(block)) {
			return null;
		}
		const tr = state.tr;
		removeRange(tr, blockRange(block));
		return dispatchTidied(tr, dispatch, kind);
	},
	changeTable: ({ state, rng, dispatch }) => {
		const tables: TBlock[] = [];
		state.doc.descendants((node, pos) => {
			if (node.type.name === 'table') {
				tables.push({ node, pos });
			}
		});
		if (tables.length === 0) {
			return null;
		}
		const { node, pos } = rng.pick(tables);
		const tr = state.tr;
		const change = rng.pick([
			() => addRow(tr, pos, node.childCount),
			() => addColumn(tr, pos, 1),
			() => removeRow(tr, pos, rng.below(node.childCount)),
			() => removeColumn(tr, pos, 0)
		]);
		dispatch(change());
		return String(change);
	},
	undo: ({ state, rng, dispatch }) => {
		const run = rng.pick([undo, redo]);
		run(state, dispatch);
		return run === undo ? 'undo' : 'redo';
	}
};

const MARKS = ['strong', 'em', 'code', 'strike', 'underline', 'highlight'];

/** What the `/` menu inserts and turns blocks into, but what asks Rust for something first */
const INSERTED = registry.specs
	.filter((spec) => spec.traits?.synced !== true && spec.traits?.layout == null)
	.flatMap((spec) => (spec.slash ?? []).map((entry) => registry.slash(entry.id)))
	.filter((entry) => entry != null);

/** Puts the caret in some line, and says where */
function putCaret({ state, rng, dispatch }: TEditing, side?: 'start' | 'end'): string {
	const line = rng.pick(linesOf(state.doc));
	const at = side === 'start' ? line.from : side === 'end' ? line.to : rng.within(line);
	dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)));
	return `at ${at - line.from} of ${JSON.stringify(state.doc.textBetween(line.from, line.to))}`;
}

/** Presses a key, which the browser handles where the editor doesn't, as Backspace within a word */
function press(editor: TTestEditor, key: string): void {
	try {
		editor.press(key);
	} catch (error) {
		if (!String(error).includes('Nothing handled')) {
			throw error;
		}
	}
}

function dispatchTidied(
	tr: Transaction,
	dispatch: (tr: Transaction) => void,
	done: string
): string {
	tidyColumns(tr, registry);
	dispatch(tr);
	return done;
}

function blocksOf(doc: Node): TBlock[] {
	const blocks: TBlock[] = [];
	doc.descendants((node, pos) => {
		if (node.type.name === 'block') {
			blocks.push({ pos, node });
		}
	});
	return blocks;
}

function linesOf(doc: Node): TLine[] {
	const lines: TLine[] = [];
	doc.descendants((node, pos) => {
		if (node.isTextblock) {
			lines.push({ from: pos + 1, to: pos + 1 + node.content.size });
		}
	});
	return lines;
}

interface TLine {
	from: number;
	to: number;
}

function isLayout(block: TBlock): boolean {
	return registry.get(blockAttrs(block.node).kind)?.traits?.layout != null;
}

/** Pieces of text a person types, with what Markdown and the editor's input rules read */
const TYPED = [
	'zebra',
	'zebra',
	' word',
	'x',
	'- ',
	'1. ',
	'[] ',
	'> ',
	'# ',
	'---',
	'```',
	'+ ',
	'" ',
	'^fuses',
	' ^fuses',
	'[ref]: /u',
	'[^1]: note',
	':::',
	':::toggle',
	'$$',
	'$',
	'{color=red}',
	' {color=red}',
	'|',
	'| a |',
	'===',
	'<div>',
	'<!--',
	'%%',
	'![[a]]',
	'@2026-12-02',
	'**bold**',
	'`code`',
	'  ',
	'    code',
	'\\',
	'2) ',
	'![](x.png)',
	'[]()',
	'https://a.example',
	'[!note]',
	'&amp;',
	'*',
	'_',
	'~~',
	'==',
	'<br>',
	'[[a',
	'a]]',
	'#'
];

// MARK: - Pages

/** A page of the corpus or the playground, or pieces in any order, some of them in a quote, an item or a toggle */
function pageOf(rng: Rng): string {
	if (rng.chance(30)) {
		// A caret inside a surrogate pair is none a person can set
		const text = fs.readFileSync(rng.pick(FILES), 'utf8').replace(/[\u{10000}-\u{10ffff}]/gu, 'x');
		return text.length > 6000 ? text.slice(0, 3000) : text;
	}
	let page = rng.chance(10) ? '---\ntitle: x\n---\n' : '';
	for (let count = 1 + rng.below(7); count > 0; count--) {
		const piece = rng.pick(PIECES);
		const held = [
			piece.replace(/^/gm, '> '),
			`- item\n\n${piece.replace(/^(?=.)/gm, '  ')}`,
			`::::::toggle T\n\n${piece}\n\n::::::`
		];
		page += rng.chance(35) ? rng.pick(held) : piece;
		page += rng.pick(['\n\n', '\n\n', '\n\n', '\n', '\n\n\n']);
	}
	if (rng.chance(10)) {
		page = page.trimEnd();
	}
	return rng.chance(5) ? page.replace(/\n/g, '\r\n') : page;
}

const APP = path.join(import.meta.dirname, '../../../..');
const FILES = [
	'crates/kioku-markdown/tests/corpus',
	'tests/playground/workspace/blocks',
	'tests/playground/workspace/notes',
	'tests/playground/workspace/projects'
].flatMap((folder) =>
	fs
		.readdirSync(path.join(APP, folder))
		.filter((file) => file.endsWith('.md'))
		.map((file) => path.join(APP, folder, file))
);

function readPieces(): Promise<Node[]> {
	const read = async (piece: string): Promise<Node> =>
		readDocument(await crate.parse(`${piece}\n`), `${piece}\n`, registry, -1);
	return Promise.all(PIECES.map(read));
}

/** Markdown as Kioku and other apps write it, each block they have */
const PIECES = [
	'---',
	'***',
	'___',
	'* * *',
	'Text',
	'Text\nover lines',
	'Text  \nwith a break',
	'# Title',
	'## Head {color=red}',
	'Setext\n===',
	'Setext two\n---',
	'- one\n- two\n- three',
	'* one\n* two',
	'+ one\n+ two',
	'- one\n\n- two',
	'1. one\n2. two',
	'1) one\n2) two',
	'- [ ] todo\n- [x] done',
	'- one\n  - two\n    - three\n- four',
	'-   wide\n-   wider',
	'- one\n\n  para\n\n- two',
	'- ',
	'- [ ] ',
	'1. one\n   - two\n   - three',
	'- a\n    - notion\n        - deep',
	'- > quoted\n- x',
	'- # head\n- y',
	'- ```js\n  code\n  ```',
	'- one\n\n\n- two',
	'- {color=red}',
	'- red {color=red}\n- two ^item',
	'> quote',
	'> quote\nlazy',
	'> one\n>\n> two',
	'> - a\n> - b',
	'> > deep',
	'> colored {color=blue}',
	'>\n> x',
	'>',
	'> [!note]\n> text',
	'> [!tip] Title\n> text',
	'> [!warning]- Folded\n> text',
	'> [!note] Only',
	'> [!custom] T\n>\n> x',
	'> [!note]\n>\n> x',
	'> [!note]\n> - a',
	'```js\nx = 1\n```',
	'```\n---\n```',
	'~~~\ncode\n~~~',
	'    indented code',
	'```\nunclosed',
	'```mermaid\ngraph TD\n```',
	'```kioku.view@1\ndatabase: x\n```',
	'```kioku.contents@1\n```',
	'$$\nx^2\n$$',
	'Math $x$ and $y$',
	'$$x$$',
	'| a | b |\n| --- | --- |\n| 1 | 2 |',
	'| a |\n| - |',
	'a | b\n- | -\n1 | 2',
	'| a |\n| --- |\n| x<br>y |',
	':::toggle Title\n\nInner\n\n:::',
	':::toggle\n:::',
	'::::toggle A\n\n:::toggle B\n\nx\n\n:::\n::::',
	':::toggle H {heading=2}\n\n- a\n\n:::',
	'::::columns\n:::column\n\nA\n\n:::\n\n:::column\n\nB\n\n:::\n::::',
	':::acme.quiz Capitals\n\nx\n\n:::',
	':::synced ^abc\n\nx\n\n:::',
	':::toggle unclosed\n\nx',
	':::',
	'![](a.png)',
	'![alt](a.png "c") {width=200}',
	'[]()',
	'[f.zip](f.zip)',
	'[t](https://a.example "d") {show=card}',
	'https://a.example',
	'<https://a.example>',
	'![[van/wiring]]',
	'![[van/wiring#^fuses]]',
	'[[page]] text',
	'[[page|*label*]]',
	'<div>\nhtml\n</div>',
	'<details>\n<summary>Sum</summary>\n\nBody\n\n</details>',
	'<!-- comment -->',
	'<br>',
	'a<br>b',
	'%%\nhidden\n%%',
	'%% inline %%',
	'[^1]: A footnote',
	'Text[^1]',
	'[ref]: https://example.com',
	'[ref]',
	'[a]: /u "t"',
	'^fuses',
	'Text ^fuses',
	'^a b',
	'Text {color=red}',
	'Text {color=red} ^x',
	'{color=red}',
	'**bold** and *it* `c` ~~s~~ ==h== <u>u</u> [x]{color=red}',
	'*a **b** c*',
	'a_b_c 5 * 3 * 2',
	'\\* not a list',
	'1\\. not',
	'Line\\\nbreak',
	'&nbsp;',
	'&amp; &lt;',
	'tab\there',
	'\ttabbed',
	'@2026-12-02 day',
	'Emoji text',
	'+',
	'-',
	'1.',
	'#',
	'##',
	'=',
	'==',
	'~~~'
];

// MARK: - Random numbers

/** The same numbers for a seed every time, by xorshift */
class Rng {
	private state: number;

	constructor(seed: number) {
		this.state = Math.imul(seed, 0x9e3779b1) | 1;
	}

	below(count: number): number {
		this.state ^= this.state << 13;
		this.state ^= this.state >>> 17;
		this.state ^= this.state << 5;
		return (this.state >>> 0) % Math.max(1, count);
	}

	chance(percent: number): boolean {
		return this.below(100) < percent;
	}

	pick<T>(items: readonly T[]): T {
		return items[this.below(items.length)] as T;
	}

	/** A position in a line, often its start or end */
	within({ from, to }: TLine): number {
		return this.pick([from, to, from + this.below(to - from + 1)]);
	}
}
