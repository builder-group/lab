/**
 * Which tabs stay mounted in the tab's card, by tab id, the one shown first and then those shown before it, latest
 * first. `shown` is the Pages tab shown now, `null` while Versions or Settings shows; `tabs` are the Pages tabs there
 * are. A tab shown moves to the front; tabs closed, or now Versions or Settings, drop out.
 */
export function withShown(
	kept: readonly string[],
	shown: string | null,
	tabs: ReadonlySet<string>
): string[] {
	const rest = kept.filter((id) => id !== shown && tabs.has(id));
	return shown == null ? rest : [shown, ...rest];
}

/**
 * `kept` without the hidden tabs past the bound, the oldest first: at most `KEPT_HIDDEN` hidden tabs, holding at most
 * `HIDDEN_ELEMENTS` elements together, as `sizeOf` counts a tab's. The tab shown, `kept`'s first while one shows, always
 * stays.
 */
export function withinBound(
	kept: readonly string[],
	isFirstShown: boolean,
	sizeOf: (id: string) => number
): string[] {
	const [first, ...rest] = kept;
	const hidden = isFirstShown ? rest : kept;
	let elements = 0;
	const keptHidden = hidden.filter((id, i) => {
		elements += sizeOf(id);
		return i < KEPT_HIDDEN && elements <= HIDDEN_ELEMENTS;
	});
	return isFirstShown && first != null ? [first, ...keptHidden] : keptHidden;
}

/** Hidden tabs kept at most, beside the one shown, so switching among the last few is instant */
export const KEPT_HIDDEN = 4;

/**
 * Elements the hidden tabs hold at most together, which bounds the memory they keep: a long page of a thousand blocks
 * holds about ten thousand, a table's window of rows a few thousand
 */
export const HIDDEN_ELEMENTS = 40_000;
