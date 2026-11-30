import { createState } from 'feature-state';

/*
 * A page's own settings, kept in its frontmatter like `icon:`: `width: full` for Notion's Full width and
 * `locked: true` for its Lock page. The open page reads them from its file and offers them to the page's menu, which
 * sits in the top bar, outside the page, see `registerPageSettings`.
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

/** What an open page offers its menu: its settings, ways to change them and its find bar */
export interface TOpenPage extends TPageSettings {
	setFullWidth: (isFull: boolean) => void;
	setLocked: (isLocked: boolean) => void;
	/** Opens the page's find bar */
	find: () => void;
}

/** The pages open in a tab or the peek, by path */
export const $openPages = createState<Record<string, TOpenPage>>({});

/** Offers the menu what the page at `path` can do, until the returned function is called */
export function registerPageSettings(path: string, page: TOpenPage): () => void {
	$openPages.set({ ...$openPages.get(), [path]: page });
	return () => {
		if ($openPages.get()[path] === page) {
			const { [path]: _gone, ...rest } = $openPages.get();
			$openPages.set(rest);
		}
	};
}
