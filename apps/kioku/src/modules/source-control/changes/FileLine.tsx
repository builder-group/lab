import React from 'react';
import { Tooltip } from '@/components';
import { DATABASE_FILE, SETTINGS_FILE, type VersionFile } from '@/environment';
import { cn } from '@/lib';
import { PageIcon, parentPath, useWorkspace } from '../../workspace';
import type { TReviewStatus } from '../review-items';

/**
 * A changed file as one quiet 24px row, like VS Code's Changes: its icon, title, folder muted beside it, and its
 * status in words on the right
 */
export const FileLine: React.FC<TFileLineProps> = (props) => {
	const { path, status, isActive, indent = 0, level, onClick } = props;
	const workspace = useWorkspace();
	const isSchema = path.endsWith(`/${DATABASE_FILE}`) || path === DATABASE_FILE;
	const title = isSchema
		? workspace.tree.pageTitle(parentPath(path))
		: workspace.tree.pageTitle(path);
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
			className="hover:bg-base-content/5 data-active:bg-base-content/5 focus-visible:outline-ring-inset flex h-(--h-row-sm) min-w-0 shrink-0 items-center gap-1.5 rounded px-2 text-left text-sm transition-colors duration-100 outline-none"
		>
			<PageIcon path={path} className="size-(--icon-sm)" />
			<span
				className={cn(
					'max-w-[70%] shrink-0 truncate',
					status === 'deleted' ? 'text-muted line-through' : 'text-base-content'
				)}
			>
				{title}
			</span>
			<span className="text-subtle min-w-0 flex-1 truncate text-xs">{folder}</span>
			<StatusBadge status={status} />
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
					className="text-subtle hover:text-base-content hover:bg-base-content/5 focus-visible:outline-ring-inset flex h-(--h-row-sm) shrink-0 items-center rounded px-2 text-left text-xs transition-colors duration-100 outline-none"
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

/**
 * What happened to a file as a colored letter, like VS Code's: N new, E edited, D deleted, R renamed. The word, as
 * Notion's page history says it, names it on hover and for assistive tech.
 */
export const StatusBadge: React.FC<{ status: TReviewStatus }> = (props) => {
	const { status } = props;
	const { letter, label, className } = STATUSES[status];
	return (
		<Tooltip content={label} side="right">
			<span
				aria-label={label}
				className={cn(
					'text-2xs w-3 shrink-0 text-center font-semibold tabular-nums select-none',
					className
				)}
			>
				{letter}
			</span>
		</Tooltip>
	);
};

const STATUSES: Record<TReviewStatus, { letter: string; label: string; className: string }> = {
	modified: { letter: 'E', label: 'Edited', className: 'text-accent' },
	added: { letter: 'N', label: 'New', className: 'text-success' },
	deleted: { letter: 'D', label: 'Deleted', className: 'text-error-ink' },
	renamed: { letter: 'R', label: 'Renamed', className: 'text-primary' }
};
