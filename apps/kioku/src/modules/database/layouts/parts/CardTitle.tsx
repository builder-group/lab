import React from 'react';
import type { Row } from '@/environment';
import { cn } from '@/lib';
import { PageIcon, type TTypedTitle } from '../../../workspace';
import { NameEditor } from './NameEditor';

/**
 * A board's or gallery's card title, as Notion's: the row's icon, centered on its first line, then the title at the
 * card's 15px over 22.5, wrapping to `lines` lines at most, or the field its pencil turns it into
 */
export const CardTitle: React.FC<TCardTitleProps> = (props) => {
	const { row, lines, isRenaming = false, onRename, onRenamed, children } = props;
	return (
		<span className="text-base-content flex max-w-full items-start gap-1.5 text-(length:--content-card-title) leading-(--content-card-title-line) font-medium">
			<span className="flex h-(--content-card-title-line) shrink-0 items-center">
				<PageIcon path={row.path} />
			</span>
			<span
				className={cn(
					'min-w-0 break-words',
					isRenaming ? 'flex-1' : lines === 2 ? 'line-clamp-2' : 'line-clamp-3'
				)}
			>
				{isRenaming ? (
					<NameEditor
						row={row}
						placeholder="Type a name…"
						onLeave={() => onRenamed?.()}
						onRename={(title) => onRename?.(row, title)}
						isWrapped
						className="w-full"
					/>
				) : (
					children
				)}
			</span>
		</span>
	);
};

interface TCardTitleProps {
	row: Row;
	lines: 2 | 3;
	/** Whether it is a field, from the card's pencil */
	isRenaming?: boolean;
	onRename?: (row: Row, title: TTypedTitle) => void;
	/** The field is done, renamed or not */
	onRenamed?: () => void;
	children: React.ReactNode;
}
