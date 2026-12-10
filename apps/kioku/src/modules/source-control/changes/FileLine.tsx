import React from 'react';
import { SidebarRow, Tooltip } from '@/components';
import { DATABASE_FILE, SETTINGS_FILE, type VersionFile } from '@/environment';
import { cn } from '@/lib';
import { folderTitle, PageIcon, parentPath, useWorkspace } from '../../workspace';
import { CHANGE_INK, type TChangeKind } from '../change-colors';
import type { TReviewStatus } from '../review-items';

/**
 * A changed file as a row of the sidebar, as Changes and History draw it, like VS Code's: its icon, title, its folder
 * muted beside it as a breadcrumb names it, so two pages of one title are told apart,
 * and its status as a letter on the right; the open one takes the sidebar's selection. The title takes the room it
 * needs first and fades over its end where it runs out, as every sidebar row's label does, and the folder shows whole
 * where the rest has room for it, else not at all.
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
			: parentPath(path) === ''
				? ''
				: folderTitle(parentPath(path), workspace.tree);
	return (
		<SidebarRow
			isCurrent={isActive}
			data-tree-row={level != null ? '' : undefined}
			data-level={level}
			onClick={onClick}
			title={path}
			style={{ paddingLeft: 8 + indent }}
		>
			<PageIcon path={path} size="sidebar" />
			{/* The fade's room given back, so the folder follows at the row's gap; the folder covers it when the title fades */}
			<span
				className={cn(
					'label-fade -me-(--mask-fade-ramp) [--mask-fade-ramp:24px]',
					status === 'deleted' ? 'text-muted line-through' : 'text-base-content'
				)}
			>
				{title}
			</span>
			<Folder name={folder} />
			<StatusBadge status={status} />
		</SidebarRow>
	);
};

/**
 * A file's folder after its title, whole or not at all, as Finder's path bar drops a name rather than cutting it: a
 * first item of no width lets the folder wrap onto a line of its own, which the one-line box hides, when it doesn't fit.
 * It keeps at least the title's fade wide, so the status never sits over the fading end of a long title.
 */
const Folder: React.FC<{ name: string }> = (props) => {
	const { name } = props;
	// Kept when there is no folder too, so the status stays at the row's end
	return (
		<span className="flex h-4 min-w-6 flex-1 basis-0 flex-wrap overflow-hidden text-xs leading-4">
			{/* A line's height, so the first line is one the folder can't join */}
			<span aria-hidden className="h-4 w-0" />
			<span className="text-subtle font-normal whitespace-nowrap">{name}</span>
		</span>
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
				<SidebarRow
					data-tree-row
					data-level={level}
					isDisabled={shown >= files.length}
					onClick={() => setShown(shown + FILES_MORE)}
					style={{ paddingLeft: 8 + indent }}
					className="text-subtle text-xs"
				>
					Show {Math.min(more, FILES_MORE)} more
				</SidebarRow>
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
 * What happened to a file as a letter, N new, E edited, D deleted, R renamed, as VS Code's and Xcode's lists mark files,
 * in the color its marks have in the review, `CHANGE_INK`: green for new, red for deleted and blue for edited or
 * renamed, so a letter reads at a glance and says what its review shows; a deleted file is struck through as well. The
 * word, as Notion's page history says it, names it on hover and for assistive tech.
 */
export const StatusBadge: React.FC<{ status: TReviewStatus }> = (props) => {
	const { status } = props;
	const { letter, label, kind } = STATUSES[status];
	return (
		<Tooltip content={label} side="right">
			<span
				aria-label={label}
				className={cn(
					'w-3 shrink-0 text-center text-xs font-semibold tabular-nums select-none',
					CHANGE_INK[kind]
				)}
			>
				{letter}
			</span>
		</Tooltip>
	);
};

const STATUSES: Record<TReviewStatus, { letter: string; label: string; kind: TChangeKind }> = {
	modified: { letter: 'E', label: 'Edited', kind: 'change' },
	added: { letter: 'N', label: 'New', kind: 'add' },
	deleted: { letter: 'D', label: 'Deleted', kind: 'del' },
	renamed: { letter: 'R', label: 'Renamed', kind: 'change' }
};
