import type { TIcon } from '@/components';
import { foldText, rankMatch } from '@/lib';
import { APP_BLOCK_GROUP, type TBlockGroup } from '../spec/host';
import { blockIcon } from '../spec/icons';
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
	icon: TIcon;
	group: TBlockGroup;
	/** The Markdown shortcut that makes it, shown on the right, such as `#` */
	hint?: string;
	/** What it is in one short sentence, see `TSlashEntry.about` */
	about?: string;
	/** More words the / menu matches, such as `todo` for To-do list */
	keywords?: readonly string[];
	/** Whether Turn into offers it: blocks with a line of text or code. A table's source isn't a line. */
	canTurnInto: boolean;
	/** Its place among Suggested, see `TSlashEntry.suggested` */
	suggested?: number;
}

/** The groups of the built-in blocks, in the `/` menu's order */
const BUILT_IN_GROUPS: readonly TBlockGroup[] = ['Basic blocks', 'Media', APP_BLOCK_GROUP];

/** The `/` menu's groups in its order: the built-ins' groups, then any other a block names, as they first come */
export function blockGroups(entries: readonly TMenuEntry[]): TBlockGroup[] {
	const groups = [...BUILT_IN_GROUPS];
	for (const entry of entries) {
		if (!groups.includes(entry.group)) {
			groups.push(entry.group);
		}
	}
	return groups;
}

/** Whether `group` is an app's, whose blocks the app's manifest adds, rather than one of Kioku's own */
export function isAppGroup(group: TBlockGroup): boolean {
	return !BUILT_IN_GROUPS.includes(group);
}

/**
 * The entries the / menu offers for what was typed after the slash, best match first: names that start with it,
 * then names with a word that does, then other words and the Markdown shortcut, then names that hold it anywhere
 */
export function filterBlocks(query: string, entries: readonly TMenuEntry[]): TMenuEntry[] {
	const needle = foldText(query.trim());
	if (needle === '') {
		return [...entries];
	}
	const ranked = entries
		.map((entry, index) => ({ entry, index, rank: matchRank(entry, needle) }))
		.filter((ranking) => ranking.rank != null);
	ranked.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.index - b.index);
	return ranked.map((ranking) => ranking.entry);
}

// The menu keeps its own order within a rank, so blocks that match alike stay as the menu lists them
function matchRank(entry: TMenuEntry, needle: string): number | null {
	const label = rankMatch(entry.label, needle)?.kind;
	if (label === 'prefix') {
		return 0;
	}
	if (label === 'word') {
		return 1;
	}
	const isKeyword = (entry.keywords ?? []).some((keyword) => {
		const kind = rankMatch(keyword, needle)?.kind;
		return kind === 'prefix' || kind === 'word';
	});
	if (isKeyword || entry.hint === needle || entry.id === needle) {
		return 2;
	}
	return label != null ? 3 : null;
}

function menuEntry(
	spec: TBlockDefinition,
	entry: NonNullable<TBlockDefinition['slash']>[number]
): TMenuEntry {
	return {
		kind: 'block',
		id: entry.id,
		label: entry.label,
		icon:
			entry.icon == null && spec.glyph != null ? spec.glyph : blockIcon(entry.icon ?? spec.icon),
		group: spec.group ?? 'Basic blocks',
		hint: entry.hint,
		about: entry.about,
		keywords: entry.keywords,
		// The kernel turns blocks through their specs, see `ops/blocks.ts`
		canTurnInto: (hasLine(spec) || isCode(spec)) && spec.traits?.layout == null,
		suggested: entry.suggested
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
		about: inline.about,
		keywords: inline.keywords,
		canTurnInto: false
	};
}
