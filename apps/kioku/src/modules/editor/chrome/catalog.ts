import type { TBlockSpec } from '../../blocks';
import { nativeOf, type BlockRegistry } from '../spec/registry';
import {
	hasLine,
	isCode,
	type TBlockAttrs,
	type TBlockDefinition,
	type TInlineDefinition
} from '../spec/types';

/**
 * What the reused menus list on the kernel, all from its specs: the `/` menu's rows, Turn into's targets and the
 * names the block menu and the selection toolbar show. The popups of `src/modules/blocks/kit/chrome` take the
 * Milkdown registry's entry shape, so each spec's `slash` entry and each inline definition becomes one, by its id.
 */
export class MenuCatalog {
	readonly entries: readonly TBlockSpec[];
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
	turnIntoTargets(): TBlockSpec[] {
		return this.entries.filter((entry) => entry.turnInto != null);
	}

	/** The entry a block shows as, such as Heading 2 for a heading of level 2 */
	entryOf(kind: string, data: TBlockAttrs): TBlockSpec | null {
		const spec = this.registry.get(kind);
		const id = spec != null ? this.registry.slashIdOf(spec, data) : null;
		return id != null ? (this.entries.find((entry) => entry.id === id) ?? null) : null;
	}

	inline(id: string): TInlineDefinition | null {
		return this.inlines.get(id) ?? null;
	}
}

function menuEntry(
	spec: TBlockDefinition,
	entry: NonNullable<TBlockDefinition['slash']>[number]
): TBlockSpec {
	return {
		id: entry.id,
		label: entry.label,
		icon: spec.icon,
		matches: () => false,
		menu: { group: spec.group ?? 'Basic blocks', hint: entry.hint, keywords: entry.keywords },
		// Only its presence counts: the kernel turns blocks through its specs, see `ops/blocks.ts`. A table's
		// source isn't a line of text, so nothing turns into one.
		turnInto: hasLine(spec) || (isCode(spec) && nativeOf(spec) !== 'table') ? () => null : undefined
	};
}

function inlineEntry(inline: TInlineDefinition): TBlockSpec {
	return {
		kind: 'inline',
		id: inline.id,
		label: inline.label,
		icon: inline.icon,
		matches: () => false,
		menu: { group: inline.group ?? 'Basic blocks', hint: inline.hint, keywords: inline.keywords }
	};
}
