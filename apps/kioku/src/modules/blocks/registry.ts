import { InitReady, remarkPluginsCtx } from '@milkdown/kit/core';
import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import type { Node } from '@milkdown/kit/prose/model';
import { callout } from './blocks/callout/callout';
import { code } from './blocks/code/code';
import { databaseView } from './blocks/database-view/database-view';
import { divider } from './blocks/divider/divider';
import { heading1, heading2, heading3 } from './blocks/heading/heading';
import { image } from './blocks/image/image';
import { bulletList, numberedList, todoList } from './blocks/list/list';
import { inlineMath, mathBlock } from './blocks/math/math';
import { mermaidBlock } from './blocks/mermaid/mermaid';
import { quote } from './blocks/quote/quote';
import { table } from './blocks/table/table';
import { text } from './blocks/text/text';
import { toggle } from './blocks/toggle/toggle';
import { textColor } from './inline/color/color';
import { dateMention } from './inline/date-mention/date-mention';
import { wikiLink } from './inline/wikilink/wikilink';
import type { TBlockGroup, TBlockSpec, TEditorEnv, TRemarkPlugin } from './types';

/**
 * Every block and inline atom Kioku knows, in the order the / menu and Turn into list them. Inline ones come
 * last, so their remark transforms run on the blocks' text.
 */
export const BLOCKS: readonly TBlockSpec[] = [
	text,
	heading1,
	heading2,
	heading3,
	bulletList,
	numberedList,
	todoList,
	toggle,
	code,
	mathBlock,
	quote,
	callout,
	divider,
	table,
	image,
	mermaidBlock,
	databaseView,
	wikiLink,
	dateMention,
	inlineMath,
	// After page links, so `[[Page]]` is a link before brackets are read as spans
	textColor
];

export const BLOCK_GROUPS: readonly TBlockGroup[] = ['Basic blocks', 'Media', 'Kioku'];

/** The remark plugins blocks bring, each once, in the order blocks list them */
export function blockRemarkPlugins(blocks: readonly TBlockSpec[] = BLOCKS): TRemarkPlugin[] {
	return [...new Set(blocks.flatMap((block) => block.remark ?? []))];
}

/** The Milkdown plugins for every block: their remark plugins, editor nodes and node views, each once */
export function blockEditorPlugins(env: TEditorEnv): MilkdownPlugin[] {
	return [remarkBlocks, ...new Set(BLOCKS.flatMap((block) => block.editor?.(env) ?? []).flat())];
}

export function blockSpecById(id: string): TBlockSpec | null {
	return BLOCKS.find((block) => block.id === id) ?? null;
}

/** The block an editor node is, if Kioku knows it */
export function blockSpecOf(node: Node, parent: Node | null): TBlockSpec | null {
	return BLOCKS.find((block) => block.kind !== 'inline' && block.matches(node, parent)) ?? null;
}

/** Runs the blocks' remark plugins before Milkdown's own, which wrap block html in paragraphs */
const remarkBlocks: MilkdownPlugin = (ctx) => async () => {
	await ctx.wait(InitReady);
	const plugins = blockRemarkPlugins().map((plugin) => ({ plugin, options: {} }));
	ctx.update(remarkPluginsCtx, (current) => [
		...(plugins as unknown as typeof current),
		...current
	]);
	return () => {
		ctx.update(remarkPluginsCtx, (current) =>
			current.filter((p) => !(plugins as unknown[]).includes(p))
		);
	};
};

// The document's children are all blocks
const NESTING = new Map<string, number>([
	['doc', 0],
	...BLOCKS.flatMap((block) => Object.entries(block.nesting ?? {}))
]);

/** The index of the first child of a node that is a block of its own, `null` when none are */
export function nestingStart(nodeName: string): number | null {
	return NESTING.get(nodeName) ?? null;
}

/** Blocks Turn into offers */
export function turnIntoBlocks(): TBlockSpec[] {
	return BLOCKS.filter((block) => block.kind !== 'inline' && block.turnInto != null);
}

/**
 * Blocks the / menu offers for what was typed after the slash, best match first: names that start with it,
 * then names with a word that does, then other words and the Markdown shortcut
 */
export function filterBlocks(query: string, blocks: readonly TBlockSpec[] = BLOCKS): TBlockSpec[] {
	const needle = fold(query.trim());
	const offered = blocks.filter((block) => block.menu != null);
	if (needle === '') {
		return offered;
	}
	const ranked = offered
		.map((block, index) => ({ block, index, rank: matchRank(block, needle) }))
		.filter((entry) => entry.rank != null);
	ranked.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.index - b.index);
	return ranked.map((entry) => entry.block);
}

function matchRank(block: TBlockSpec, needle: string): number | null {
	const label = fold(block.label);
	if (label.startsWith(needle)) {
		return 0;
	}
	const words = label.split(/[\s-]+/);
	if (words.some((word) => word.startsWith(needle))) {
		return 1;
	}
	const keywords = (block.menu?.keywords ?? []).map(fold);
	if (keywords.some((keyword) => keyword.startsWith(needle) || keyword.includes(` ${needle}`))) {
		return 2;
	}
	if (block.menu?.hint === needle || block.id === needle) {
		return 2;
	}
	return label.includes(needle) ? 3 : null;
}

function fold(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();
}
