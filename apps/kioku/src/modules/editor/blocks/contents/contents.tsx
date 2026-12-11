import React from 'react';
import { Button } from '@/components';
import { defineBlock, type TBlockPartProps } from '../../spec';

/**
 * Notion's table of contents: the page's headings and toggle headings as links, indented by level and kept up to
 * date as the page changes. A click scrolls to the heading.
 *
 * The outline tells it only when a heading changes, so typing in a paragraph never redraws it, and its rows are keyed
 * by `TPageOutline.keys`, so a heading added or renamed redraws only its own row.
 */
const ContentsPart: React.FC<TBlockPartProps> = (props) => {
	const { outline } = props;
	const headings = React.useSyncExternalStore(outline.watch, outline.headings);

	if (!headings.length) {
		return <p className="kioku-contents-empty">Add headings to create a table of contents.</p>;
	}
	// Indented from the shallowest level on the page, so a page of `##` headings starts at the left
	const top = Math.min(...headings.map((h) => h.level));
	const keys = outline.keys(headings);
	return (
		<nav aria-label="Table of contents">
			{headings.map((heading, index) => (
				<ContentsRow
					key={keys[index]}
					text={heading.text}
					depth={Math.min(heading.level - top, 2)}
					index={index}
					reveal={outline.reveal}
				/>
			))}
		</nav>
	);
};

const ContentsRow = React.memo<{
	text: string;
	depth: number;
	index: number;
	reveal: (index: number) => void;
}>((props) => {
	const { text, depth, index, reveal } = props;
	return (
		<Button
			variant="bare"
			size="auto"
			// contents.css draws the row; a long heading wraps
			className="kioku-contents-row border-0 whitespace-normal"
			data-depth={depth}
			onClick={() => reveal(index)}
		>
			{text.trim() || 'Untitled'}
		</Button>
	);
});

/** Table of contents: an empty ```` ```kioku.contents@1 ```` fence, since it shows the page and holds nothing */
export const contents = defineBlock({
	id: 'contents',
	label: 'Table of contents',
	description:
		"The page's headings and toggle headings as links, kept up to date as the page changes.",
	examples: ['```kioku.contents@1\n```\n'],
	icon: 'table-of-contents',
	markdown: { fence: 'contents', version: 1 },
	content: 'none',
	slash: [
		{
			id: 'contents',
			label: 'Table of contents',
			about: "Links to the page's headings.",
			keywords: ['toc', 'outline', 'headings', 'contents']
		}
	],
	view: {
		className: 'kioku-contents',
		preview: ContentsPart,
		handle: { center: '.kioku-contents-row' }
	}
});
