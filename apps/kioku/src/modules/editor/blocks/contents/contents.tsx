import React from 'react';
import { Button } from '@/components';
import { defineBlock, type TBlockPartProps, type TOutlineHeading } from '../../spec';

/**
 * Notion's table of contents: the page's headings and toggle headings as links, indented by level and kept up to
 * date as the page changes. A click scrolls to the heading.
 */
const ContentsPart: React.FC<TBlockPartProps> = (props) => {
	const { outline } = props;
	const shownRef = React.useRef<TOutlineHeading[]>([]);
	// The same list while the headings stay the same, so typing elsewhere doesn't redraw the block
	const read = React.useCallback((): TOutlineHeading[] => {
		const next = outline.headings();
		if (!isSameOutline(shownRef.current, next)) {
			shownRef.current = next;
		}
		return shownRef.current;
	}, [outline]);
	const headings = React.useSyncExternalStore(outline.watch, read);

	if (!headings.length) {
		return <p className="kioku-contents-empty">Add headings to create a table of contents.</p>;
	}
	// Indented from the shallowest level on the page, so a page of `##` headings starts at the left
	const top = Math.min(...headings.map((h) => h.level));
	return (
		<nav aria-label="Table of contents">
			{headings.map((heading) => (
				<Button
					key={heading.pos}
					variant="bare"
					size="auto"
					// contents.css draws the row; a long heading wraps
					className="kioku-contents-row border-0 whitespace-normal"
					data-depth={Math.min(heading.level - top, 2)}
					onClick={() => outline.reveal(heading.pos)}
				>
					{heading.text.trim() || 'Untitled'}
				</Button>
			))}
		</nav>
	);
};

function isSameOutline(a: TOutlineHeading[], b: TOutlineHeading[]): boolean {
	return (
		a.length === b.length &&
		a.every((h, i) => h.pos === b[i]?.pos && h.level === b[i]?.level && h.text === b[i]?.text)
	);
}

/** Table of contents: an empty ```` ```kioku-contents ```` fence, since it shows the page and holds nothing */
export const contents = defineBlock({
	id: 'contents',
	label: 'Table of contents',
	description:
		"The page's headings and toggle headings as links, kept up to date as the page changes.",
	examples: ['```kioku-contents@1\n```\n'],
	icon: 'table-of-contents',
	markdown: { fence: 'contents' },
	content: 'none',
	slash: [
		{
			id: 'contents',
			label: 'Table of contents',
			keywords: ['toc', 'outline', 'headings', 'contents']
		}
	],
	view: {
		className: 'kioku-contents',
		preview: ContentsPart,
		handle: { center: '.kioku-contents-row' }
	}
});
