import React from 'react';
import { DATABASE_FILE, SETTINGS_FILE, type VersionFile } from '@/environment';
import { cn } from '@/lib';
import { PageIcon, pageTitle, parentPath } from '../workspace';
import type { TReviewStatus } from './review-items';

/**
 * A changed file as one quiet 24px row, like VS Code's Changes: its icon, title, folder muted beside it, and its
 * status in words on the right
 */
export const FileLine: React.FC<TFileLineProps> = (props) => {
	const { path, status, isActive, indent = 0, level, onClick } = props;
	const isSchema = path.endsWith(`/${DATABASE_FILE}`) || path === DATABASE_FILE;
	const title = isSchema ? pageTitle(parentPath(path)) : pageTitle(path);
	const folder = isSchema
		? 'columns and views'
		: path === SETTINGS_FILE
			? 'favorites and sidebar'
			: (parentPath(path).split('/').pop() ?? '');
	return (
		<button
			type="button"
			data-active={isActive ? '' : undefined}
			data-tree-row={level != null ? '' : undefined}
			data-level={level}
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
			<StatusWord status={status} />
		</button>
	);
};

interface TFileLineProps {
	path: string;
	status: TReviewStatus;
	isActive: boolean;
	/** Pixels the row starts further in, such as a version's files under it */
	indent?: number;
	/** Its depth in a tree, for the tree's arrow keys */
	level?: number;
	onClick: (e: React.MouseEvent) => void;
}

/**
 * A version's files as `FileLine`s, the first `FILES_SHOWN` and then more on request, so a version of a big import
 * opens at once. `total` counts files not loaded yet too.
 */
export const VersionFileList: React.FC<TVersionFileListProps> = (props) => {
	const { files, total, level, indent = 0, renderFile } = props;
	const [shown, setShown] = React.useState(FILES_SHOWN);
	const more = total - Math.min(shown, files.length);
	return (
		<>
			{files.slice(0, shown).map(renderFile)}
			{more > 0 ? (
				<button
					type="button"
					data-tree-row
					data-level={level}
					disabled={shown >= files.length}
					onClick={() => setShown(shown + FILES_MORE)}
					style={{ paddingLeft: 8 + indent }}
					className="text-muted-foreground-2 hover:text-foreground hover:bg-secondary focus-visible:outline-ring-inset flex h-6 shrink-0 items-center rounded px-2 text-left text-xs transition-colors duration-100 outline-none"
				>
					Show {Math.min(more, FILES_MORE)} more
				</button>
			) : null}
		</>
	);
};

interface TVersionFileListProps {
	files: VersionFile[];
	total: number;
	/** The rows' depth for the tree's arrow keys */
	level?: number;
	indent?: number;
	renderFile: (file: VersionFile) => React.ReactNode;
}

const FILES_SHOWN = 100;
const FILES_MORE = 500;

/** What happened to a file in words, as Notion's page history says it: New, Edited, Deleted or Renamed, in its colour */
export const StatusWord: React.FC<{ status: TReviewStatus }> = (props) => {
	const { status } = props;
	const { label, className } = STATUSES[status];
	return (
		<span aria-label={label} className={cn('shrink-0 text-[11px] font-medium', className)}>
			{label}
		</span>
	);
};

const STATUSES: Record<TReviewStatus, { label: string; className: string }> = {
	modified: { label: 'Edited', className: 'text-attention' },
	added: { label: 'New', className: 'text-diff-add' },
	deleted: { label: 'Deleted', className: 'text-diff-del' },
	renamed: { label: 'Renamed', className: 'text-primary' }
};
