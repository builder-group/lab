/*
 * A page's own settings, kept in its frontmatter like `icon:`: `width: full` for Notion's Full width and
 * `locked: true` for its Lock page. The open page reads them from its file, see `PageCx.$settings`, and the page's
 * menu in the top bar sets them through it.
 */

/** A page's frontmatter key for its width: `full`, or left out for the reading width */
export const WIDTH_KEY = 'width';

/** A page's frontmatter key for Lock page: `true`, or left out */
export const LOCKED_KEY = 'locked';

export interface TPageSettings {
	isFullWidth: boolean;
	isLocked: boolean;
}

/** The settings a page's frontmatter holds; values Kioku doesn't write, such as `width: wide`, count as unset */
export function pageSettings(properties: Record<string, unknown>): TPageSettings {
	const width = properties[WIDTH_KEY];
	const locked = properties[LOCKED_KEY];
	return {
		isFullWidth: typeof width === 'string' && width.trim().toLowerCase() === 'full',
		isLocked: locked === true
	};
}
