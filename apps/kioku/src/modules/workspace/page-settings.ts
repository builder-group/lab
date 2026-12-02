import { FULL_WIDTH_KEY, LOCKED_KEY } from '@/environment';

/*
 * A page's own settings, kept in its frontmatter like `icon:`: `full_width: true` for Notion's Full width and
 * `locked: true` for its Lock page, keys Rust names. The open page reads them from its file, see `PageCx.$settings`,
 * and the page's menu in the top bar sets them through it.
 */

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
