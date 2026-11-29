import type { LucideIcon } from 'lucide-react';
import type { TBlockGroup } from '../spec/host';
import type { BlockRegistry } from '../spec/registry';
import {
	hasLine,
	isCode,
	type TBlockAttrs,
	type TBlockDefinition,
	type TInlineDefinition
} from '../spec/types';

/**
 * What the menus list, all from the specs: the `/` menu's rows, Turn into's targets and the names the block menu and
 * the selection toolbar show. Each spec's `slash` entry and each inline definition becomes one entry, by its id.
 */
export class MenuCatalog {
	readonly entries: readonly TMenuEntry[];
	private readonly inlines = new Map<string, TInlineDefinition>();

	constructor(
		private readonly registry: BlockRegistry,
		inlines: readonly TInlineDefinition[]
	) {
		const blocks = registry.specs.flatMap((spec) =>
			(spec.slash ?? []).map((entry) => menuEntry(spec, entry))
		);
		for (const inline of inlines) {
			this.inlines.set(inline.id, inline);
		}
		this.entries = [...blocks, ...inlines.map(inlineEntry)];
	}

	/** Turn into's targets: the blocks with text or code */
	turnIntoTargets(): TMenuEntry[] {
		return this.entries.filter((entry) => entry.canTurnInto);
	}

	/** The entry a block shows as, such as Heading 2 for a heading of level 2 */
	entryOf(kind: string, data: TBlockAttrs): TMenuEntry | null {
		const spec = this.registry.get(kind);
		const id = spec != null ? this.registry.slashIdOf(spec, data) : null;
		return id != null ? (this.entries.find((entry) => entry.id === id) ?? null) : null;
	}

	inline(id: string): TInlineDefinition | null {
		return this.inlines.get(id) ?? null;
	}
}

/** One row of the menus: a block with its presets, such as Heading 2, or something typed into text */
export interface TMenuEntry {
	/** A block, or an inline node or text typed into a line, such as a page link */
	kind: 'block' | 'inline';
	/** The `/` menu id, such as `h2` */
	id: string;
	/** The name menus show, such as "Heading 2" */
	label: string;
	icon: LucideIcon;
	group: TBlockGroup;
	/** The Markdown shortcut that makes it, shown on the right, such as `#` */
	hint?: string;
	/** More words the / menu matches, such as `todo` for To-do list */
	keywords?: readonly string[];
	/** Whether Turn into offers it: blocks with a line of text or code. A table's source isn't a line. */
	canTurnInto: boolean;
}

export const BLOCK_GROUPS: readonly TBlockGroup[] = ['Basic blocks', 'Media', 'Kioku'];

/**
 * The entries the / menu offers for what was typed after the slash, best match first: names that start with it,
 * then names with a word that does, then other words and the Markdown shortcut
 */
export function filterBlocks(query: string, entries: readonly TMenuEntry[]): TMenuEntry[] {
	const needle = fold(query.trim());
	if (needle === '') {
		return [...entries];
	}
	const ranked = entries
		.map((entry, index) => ({ entry, index, rank: matchRank(entry, needle) }))
		.filter((ranking) => ranking.rank != null);
	ranked.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.index - b.index);
	return ranked.map((ranking) => ranking.entry);
}

function matchRank(entry: TMenuEntry, needle: string): number | null {
	const label = fold(entry.label);
	if (label.startsWith(needle)) {
		return 0;
	}
	const words = label.split(/[\s-]+/);
	if (words.some((word) => word.startsWith(needle))) {
		return 1;
	}
	const keywords = (entry.keywords ?? []).map(fold);
	if (keywords.some((keyword) => keyword.startsWith(needle) || keyword.includes(` ${needle}`))) {
		return 2;
	}
	if (entry.hint === needle || entry.id === needle) {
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

function menuEntry(
	spec: TBlockDefinition,
	entry: NonNullable<TBlockDefinition['slash']>[number]
): TMenuEntry {
	return {
		kind: 'block',
		id: entry.id,
		label: entry.label,
		icon: entry.icon ?? spec.icon,
		group: spec.group ?? 'Basic blocks',
		hint: entry.hint,
		keywords: entry.keywords,
		// The kernel turns blocks through their specs, see `ops/blocks.ts`
		canTurnInto: (hasLine(spec) || isCode(spec)) && spec.traits?.layout == null
	};
}

function inlineEntry(inline: TInlineDefinition): TMenuEntry {
	return {
		kind: 'inline',
		id: inline.id,
		label: inline.label,
		icon: inline.icon,
		group: inline.group ?? 'Basic blocks',
		hint: inline.hint,
		keywords: inline.keywords,
		canTurnInto: false
	};
}
