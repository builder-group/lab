import React from 'react';

/**
 * How a gallery's card draws its page's start, read-only, as Notion's card shows the page's content: the page's own
 * renderer, which the app gives through this context, since the page module builds on the database's. Without it, a
 * card shows its page's first lines as text.
 */
export const CardContentContext = React.createContext<TCardContentRender | null>(null);

/**
 * Draws `markdown`, the start of the page at `path`'s body, as the page draws it, read-only, without its leading
 * heading when that is the page's title, `isHeadingTitle`, which the card shows as its name
 */
export type TCardContentRender = (
	path: string,
	markdown: string,
	options: { isHeadingTitle: boolean }
) => React.ReactNode;
