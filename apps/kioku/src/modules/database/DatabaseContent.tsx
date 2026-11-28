import { useEventCallback } from 'feature-react/state';
import { Plus } from 'lucide-react';
import React from 'react';
import type { TRow } from '@/environment';
import { cn } from '@/lib';
import { baseName, tryOrTell, useWorkspace } from '../workspace';
import { newRowProperties, shownProperties, type TDatabaseSchema, type TView } from './database';
import { GalleryView } from './GalleryView';
import { ListView } from './ListView';
import type { TDatabaseControls } from './PropertyMenu';
import { createRow, setRowValue } from './rows';
import { TableView } from './TableView';
import { PAGE_SIZE, rowSections, type useViewRows } from './use-database';

/**
 * A view's rows as a table, list or gallery, grouped when the view groups, with "Load more" and a new row at
 * the end. It takes the rows from `useViewRows`, so a page can show a database's view the same way.
 */
export const DatabaseContent: React.FC<TDatabaseContentProps> = (props) => {
	const { folder, schema, schemas, view, rows, thisPath = null, controls = null } = props;
	const workspace = useWorkspace();
	const [collapsed, setCollapsed] = React.useState<ReadonlySet<string>>(() => new Set());
	const { page, error, properties, isStale, reload, loadMore } = rows;

	// A refused write, such as a row that changed outside Kioku, is told and the rows are read again, so cells
	// show what is on disk rather than the edit
	const onSetValue = useEventCallback((row: TRow, name: string, value: unknown) => {
		void tryOrTell(`Couldn't change ${name}`, () =>
			setRowValue(workspace, row.path, name, value)
		).then(async () => {
			reload();
			await workspace.versions.refresh();
		});
	});
	const onRename = useEventCallback((row: TRow, title: string) => {
		void tryOrTell("Couldn't rename the page", () => workspace.rename(row.path, title)).then(
			reload
		);
	});
	const onToggleGroup = (key: string): void =>
		setCollapsed((current) => {
			const next = new Set(current);
			if (!next.delete(key)) {
				next.add(key);
			}
			return next;
		});

	if (error != null) {
		return (
			<p role="alert" className="text-muted-foreground-1 py-3 text-sm">
				Couldn’t show these pages: {error}
			</p>
		);
	}
	if (page == null) {
		// The first query of a big database reads every row into the index
		return <p className="text-muted-foreground-2 mt-6 animate-pulse text-sm">Loading pages…</p>;
	}
	const sections = rowSections(page);
	const columns = shownProperties(view, properties);
	const groupName = view.groupBy?.property ?? '';
	const groupProperty = properties.find((p) => p.name === groupName);
	const shared = { sections, columns, groupProperty, groupName, collapsed, onToggleGroup };
	const type = view.type ?? 'table';

	return (
		<div className={cn('transition-opacity', isStale && 'opacity-70')}>
			{type === 'table' ? (
				<TableView
					{...shared}
					folder={folder}
					properties={properties}
					schemas={schemas}
					controls={controls}
					onSetValue={onSetValue}
					onRename={onRename}
				/>
			) : type === 'list' ? (
				<ListView {...shared} />
			) : (
				<GalleryView {...shared} />
			)}
			{!page.rows.length && page.total > 0 ? (
				<p className="text-muted-foreground-2 py-10 text-center text-sm">
					No pages match the filters
				</p>
			) : null}
			{page.matching > page.rows.length ? (
				<div
					className={cn(
						'flex h-8 items-center px-1',
						type === 'table' && 'border-border-2 border-b-[0.5px]'
					)}
				>
					<button
						type="button"
						onClick={loadMore}
						className="text-muted-foreground-1 hover:bg-secondary hover:text-foreground h-6 rounded-md px-2 text-xs font-medium transition-colors"
					>
						Load {Math.min(PAGE_SIZE, page.matching - page.rows.length)} more
					</button>
				</div>
			) : null}
			<NewRow
				onCreate={async (title) => {
					const full = { ...schema, properties };
					const thisTitle = thisPath == null ? null : baseName(thisPath);
					await tryOrTell("Couldn't add the page", () =>
						createRow(workspace, folder, full, title, newRowProperties(full, view, thisTitle))
					);
					reload();
					await workspace.versions.refresh();
				}}
			/>
		</div>
	);
};

interface TDatabaseContentProps {
	folder: string;
	schema: TDatabaseSchema;
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	view: TView;
	rows: ReturnType<typeof useViewRows>;
	/** The page showing the view, which `contains: this` means */
	thisPath?: string | null;
	/** Header menus that change views and properties, on the database's own page */
	controls?: TDatabaseControls | null;
}

/** "New page" at the end: type a title and press Enter to add a row and stay in the view */
const NewRow: React.FC<{ onCreate: (title: string) => Promise<void> }> = (props) => {
	const { onCreate } = props;
	const [title, setTitle] = React.useState('');
	return (
		<div className="text-icon-muted flex h-8 items-center gap-1.5 px-2">
			<Plus className="size-3.5" />
			<input
				value={title}
				onChange={(e) => setTitle(e.target.value)}
				onKeyDown={(e) => {
					const next = title.trim();
					if (e.key === 'Enter' && next !== '') {
						setTitle('');
						void onCreate(next);
					}
				}}
				placeholder="New page"
				aria-label="New page"
				className="text-foreground placeholder:text-muted-foreground-3 flex-1 bg-transparent text-sm outline-none"
			/>
		</div>
	);
};
