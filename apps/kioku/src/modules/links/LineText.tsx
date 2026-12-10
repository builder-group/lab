import React from 'react';
import { useNow } from '@/hooks';
import { cn, isoDay } from '@/lib';
import { linePieces, mentionWords, wikiLinkLabel, type TLine, type TLinePiece } from '../editor';
import { openTargetOf, PageIcon, ShownTitle, useWorkspace, type TWatchedLink } from '../workspace';

/**
 * A line of text as it shows where it isn't typed, such as a text property in a cell: its date mentions and page links
 * drawn as in a page's text (editor/inline/inline.css)
 */
export const LineText: React.FC<TLineTextProps> = (props) => {
	const { line, path, linkOpens, className } = props;
	const pieces = React.useMemo(() => linePieces(line), [line]);
	return (
		<span className={cn('kioku-line-text', className)}>
			{pieces.map((piece, i) => {
				// A piece is known by its place alone
				const key = `${piece.type}:${String(i)}`;
				switch (piece.type) {
					case 'text':
						return <React.Fragment key={key}>{piece.text}</React.Fragment>;
					case 'date':
						return <MentionText key={key} start={piece.start} end={piece.end} />;
					case 'link':
						return <LinkText key={key} link={piece} path={path} opens={linkOpens} />;
				}
			})}
		</span>
	);
};

interface TLineTextProps {
	line: TLine;
	/** The page the line is of, whose links its links are */
	path: string;
	/** What opens a link: a click, or where a click is for the text's editor, as in a table's cell, ⌘-click alone */
	linkOpens: 'click' | 'modifier';
	className?: string;
}

const MentionText: React.FC<{ start: string | null; end: string | null }> = (props) => {
	const today = isoDay(new Date(useNow(60_000)));
	return (
		<span className="kioku-date-mention-chip">
			<span className="kioku-date-mention-at">@</span>
			{mentionWords(props, today)}
		</span>
	);
};

const LinkText: React.FC<{
	link: Extract<TLinePiece, { type: 'link' }>;
	path: string;
	opens: 'click' | 'modifier';
}> = (props) => {
	const { link, path, opens } = props;
	const { target, heading, label } = link;
	const workspace = useWorkspace();
	const [found, setFound] = React.useState<TWatchedLink | null>(null);
	React.useEffect(
		() => workspace.links.watch(path, target, setFound),
		[workspace.links, path, target]
	);
	const page = found?.target.kind === 'page' ? found.target.path : null;
	const hasLabel = label != null && label.trim() !== '';
	const value = heading?.startsWith('^') === true ? `${target}#${heading}` : target;
	const onOpen = (event: React.MouseEvent): void => {
		event.preventDefault();
		const isMiddle = event.button === 1;
		if (opens === 'click' || isMiddle || event.metaKey) {
			event.stopPropagation();
			const { shiftKey } = event;
			void workspace.openLink(
				value,
				openTargetOf({ metaKey: isMiddle || event.metaKey, shiftKey }),
				path
			);
		}
	};
	return (
		<a
			href="#"
			// The text's editor has the keys
			tabIndex={-1}
			draggable={false}
			className="kioku-wikilink"
			onClick={onOpen}
			onAuxClick={(event) => event.button === 1 && onOpen(event)}
		>
			<PageIcon path={page ?? ''} size="inline" className="kioku-wikilink-icon" />
			{page != null && !hasLabel ? <ShownTitle path={page} /> : wikiLinkLabel(link)}
		</a>
	);
};
