/**
 * Whether `mutation` is a modal popup marking what is outside it, such as the question a view block's row drop asks:
 * Base UI hides everything but the popup from the pointer and screen readers by attributes on the elements around it,
 * the page's blocks and lines too. They are never the document's, so a view that read them as an edit would draw the
 * block again, unmounting the part that opened the popup and the popup with it.
 */
export function isOutsideMark(
	mutation: MutationRecord | { type: 'selection'; target: globalThis.Node }
): boolean {
	return (
		mutation.type === 'attributes' &&
		mutation.attributeName != null &&
		OUTSIDE_MARKS.has(mutation.attributeName)
	);
}

const OUTSIDE_MARKS = new Set(['aria-hidden', 'inert', 'data-base-ui-inert']);
