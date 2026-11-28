import type { $NodeSchema } from '@milkdown/kit/utils';

/**
 * Named sets of inline types a text block holds. A text block picks one set instead of listing inline types,
 * so adding an inline type to a set enables it in every block using that set. Marks and plain text are always
 * allowed, except in `plainText`.
 *
 * In ProseMirror terms each set is a node group: an inline type joins the groups of the sets that list it, and
 * a text block's content is the core inline nodes plus its set's group.
 */
export const INLINE_SETS: Record<TInlineSet, readonly string[]> = {
	// Paragraphs, and with them list items, callouts, toggles and table cells, which hold paragraphs
	richText: ['page-link', 'date-mention', 'inline-math'],
	headingText: ['page-link', 'date-mention', 'inline-math'],
	plainText: []
};

export type TInlineSet = 'richText' | 'headingText' | 'plainText';

/** The ProseMirror groups an inline type joins, one for each set that lists it */
export function inlineGroups(inlineId: string): string {
	return (Object.keys(INLINE_SETS) as TInlineSet[])
		.filter((set) => INLINE_SETS[set].includes(inlineId))
		.map(groupName)
		.join(' ');
}

/** The ProseMirror content expression of a text block that holds `set` */
export function inlineContent(set: TInlineSet): string {
	if (set === 'plainText') {
		return 'text*';
	}
	return INLINE_SETS[set].length > 0 ? `(inline | ${groupName(set)})*` : 'inline*';
}

/** A Milkdown node schema, such as CommonMark's paragraph, holding `set` */
export function withInlineSet<T extends string>(
	schema: $NodeSchema<T>,
	set: TInlineSet
): $NodeSchema<T> {
	return schema.extendSchema((previous) => (ctx) => ({
		...previous(ctx),
		content: inlineContent(set)
	}));
}

function groupName(set: TInlineSet): string {
	return `inline_${set}`;
}
