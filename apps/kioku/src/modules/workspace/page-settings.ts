/*
 * A page's own settings, kept in its frontmatter like `icon:`: `full_width: true` for Notion's Full width and
 * `locked: true` for its Lock page. The open page reads them from its file, see `PageCx.$settings`, and the page's
 * menu in the top bar sets them through it.
 */

/** A page's frontmatter key for Full width: `true`, or left out for the reading width */
export const FULL_WIDTH_KEY = 'full_width';

/** A page's frontmatter key for Lock page: `true`, or left out */
export const LOCKED_KEY = 'locked';

export interface TPageSettings {
	isFullWidth: boolean;
	isLocked: boolean;
}

/** The settings a page's frontmatter holds; values Kioku doesn't write, such as `full_width: yes`, count as unset */
export function pageSettings(properties: Record<string, unknown>): TPageSettings {
	return {
		isFullWidth: properties[FULL_WIDTH_KEY] === true,
		isLocked: properties[LOCKED_KEY] === true
	};
}
