import React from 'react';
import { Tooltip } from '@/components';
import { DATABASE_FILE } from '@/environment';
import { cn } from '@/lib';
import { PageIcon, pageTitle, parentPath } from '../workspace';
import type { TReviewStatus } from './review-items';

/**
 * A changed file as one quiet 24px row, like VS Code's Changes: its icon, title, folder muted beside it, and its
 * status letter on the right
 */
export const FileLine: React.FC<TFileLineProps> = (props) => {
	const { path, status, isActive, indent = 0, onClick } = props;
	const isSchema = path.endsWith(`/${DATABASE_FILE}`) || path === DATABASE_FILE;
	const title = isSchema ? pageTitle(parentPath(path)) : pageTitle(path);
	const folder = isSchema ? 'columns and views' : (parentPath(path).split('/').pop() ?? '');
	return (
		<button
			type="button"
			data-active={isActive ? '' : undefined}
			onClick={onClick}
			title={path}
			style={indent > 0 ? { paddingLeft: 8 + indent } : undefined}
			className="hover:bg-secondary data-active:bg-secondary focus-visible:outline-ring-inset flex h-6 min-w-0 shrink-0 items-center gap-1.5 rounded px-2 text-left text-[13px] transition-colors duration-100 outline-none"
		>
			<PageIcon path={path} className="size-(--icon-sm) text-[12px]" />
			<span
				className={cn(
					'max-w-[70%] shrink-0 truncate',
					status === 'deleted' ? 'text-muted-foreground-1 line-through' : 'text-foreground'
				)}
			>
				{title}
			</span>
			<span className="text-muted-foreground-2 min-w-0 flex-1 truncate text-xs">{folder}</span>
			<StatusLetter status={status} />
		</button>
	);
};

interface TFileLineProps {
	path: string;
	status: TReviewStatus;
	isActive: boolean;
	/** Pixels the row starts further in, such as a version's files under it */
	indent?: number;
	onClick: (e: React.MouseEvent) => void;
}

/** VS Code's status letter, M edited, A new, D deleted, R renamed, each in its colour and named in words on hover */
export const StatusLetter: React.FC<{ status: TReviewStatus }> = (props) => {
	const { status } = props;
	const { letter, label, className } = LETTERS[status];
	return (
		<Tooltip content={label}>
			<span
				aria-label={label}
				className={cn('w-3 shrink-0 text-center font-mono text-[11px] font-semibold', className)}
			>
				{letter}
			</span>
		</Tooltip>
	);
};

/** A status in words, such as Edited */
export function statusLabel(status: TReviewStatus): string {
	return LETTERS[status].label;
}

const LETTERS: Record<TReviewStatus, { letter: string; label: string; className: string }> = {
	modified: { letter: 'M', label: 'Edited', className: 'text-attention' },
	added: { letter: 'A', label: 'New', className: 'text-diff-add' },
	deleted: { letter: 'D', label: 'Deleted', className: 'text-diff-del' },
	renamed: { letter: 'R', label: 'Renamed', className: 'text-primary' }
};
