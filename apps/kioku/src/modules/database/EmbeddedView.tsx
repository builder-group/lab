import { ArrowUpRight, Database, Trash2 } from 'lucide-react';
import React from 'react';
import { Button, IconButton, SearchList } from '@/components';
import { cn } from '@/lib';
import { PageIcon, pageTitle, useWorkspace } from '../workspace';
import { DEFAULT_VIEW, resolveDatabase, type TView } from './database';
import { DatabaseContent } from './DatabaseContent';
import { embedChange, embedView, parseEmbed, withEmbed, type TEmbedChange } from './embed';
import { NewRowButton } from './NewRowButton';
import type { TViews } from './PropertyMenu';
import { EMBED_ROWS, useDatabaseSchemas, useViewRows } from './use-database';
import { ViewBar } from './ViewBar';

/**
 * A database view inside a page, from a ` ```kioku-view ` block, like Notion's linked view: the database's name,
 * then the same toolbar as the database's page, the rows and a new row at the end. Its view, filters, sorts,
 * grouping and columns are written back into the block. A view that fails to show says why in its place, and the
 * rest of the page stays.
 */
export const EmbeddedView: React.FC<TEmbeddedViewProps> = (props) => (
	<EmbedErrorBoundary source={props.source}>
		<EmbeddedViewContent {...props} />
	</EmbedErrorBoundary>
);

// The first tab, the database's rows without a saved view's settings
const ALL_LABEL = 'All';

interface TEmbeddedViewProps {
	/** The block's YAML */
	source: string;
	/** The page showing the block, which `this` means */
	thisPath: string;
	readOnly: boolean;
	isSelected?: boolean;
	onSourceChange: (source: string) => void;
	onRemove: () => void;
}

const EmbeddedViewContent: React.FC<TEmbeddedViewProps> = (props) => {
	const { source, thisPath, readOnly, isSelected = false, onSourceChange, onRemove } = props;
	const workspace = useWorkspace();
	const schemas = useDatabaseSchemas();
	const spec = React.useMemo(() => parseEmbed(source), [source]);
	const folders = React.useMemo(() => [...schemas.keys()].sort(), [schemas]);
	const folder = spec.database == null ? null : resolveDatabase(spec.database, folders);
	const schema = folder == null ? null : (schemas.get(folder) ?? null);
	const views = React.useMemo(() => schema?.views ?? [DEFAULT_VIEW], [schema]);
	const view = React.useMemo(() => embedView(spec, views), [spec, views]);
	const rows = useViewRows(folder ?? '', schema, view, thisPath, EMBED_ROWS);
	const [isFilterOpen, setIsFilterOpen] = React.useState(false);

	const change = (next: TEmbedChange): void =>
		onSourceChange(withEmbed(source, next, rows.properties));

	if (folder == null || schema == null) {
		return (
			<DatabasePicker
				folders={folders}
				missing={spec.database}
				isLoading={!schemas.size}
				readOnly={readOnly}
				isSelected={isSelected}
				onPick={(picked) => change({ database: picked })}
				onRemove={onRemove}
			/>
		);
	}

	const saved = spec.view == null ? null : (views.find((v) => v.name === spec.view) ?? null);
	const viewLabel = saved?.name ?? 'All';
	const title = pageTitle(folder);
	// The editors change this block only: its own filters, and a sort, grouping and columns replacing the view's
	const { groups: _viewGroups, ...shown } = view;
	const local: TView = {
		...shown,
		name: viewLabel,
		filters: spec.filters.filters,
		...(spec.filters.groups != null ? { groups: spec.filters.groups } : {})
	};
	// The view tabs: All, then the database's saved views, the shown one carrying this block's own settings
	const tabs = [{ ...DEFAULT_VIEW, name: ALL_LABEL }, ...views.filter((v) => v.name !== ALL_LABEL)];
	const activeIndex =
		saved == null
			? 0
			: Math.max(
					0,
					tabs.findIndex((v) => v.name === saved.name)
				);
	const localViews: TViews = {
		views: tabs.map((v, i) => (i === activeIndex ? local : v)),
		view: local,
		activeIndex,
		select: (name) =>
			change({ view: name === ALL_LABEL && !views.some((v) => v.name === name) ? null : name }),
		change: () => undefined,
		updateView: (update) => change(embedChange(local, update(local), saved ?? DEFAULT_VIEW)),
		addView: () => '',
		renameView: () => undefined,
		removeView: () => undefined
	};
	const { page } = rows;
	const total = page?.total ?? 0;
	const matching = page?.matching ?? 0;
	const count = page == null ? '' : matching === total ? String(total) : `${matching} of ${total}`;
	const countLabel = `${matching} ${matching === 1 ? 'page' : 'pages'}`;
	const name = (
		<Button
			variant="ghost"
			onClick={() => workspace.open(folder)}
			className="-ml-2 max-w-48 min-w-0 shrink-0 text-sm font-semibold [--intent-text:var(--fg)]"
		>
			<PageIcon path={folder} kind="database" />
			<span className="truncate">{title}</span>
		</Button>
	);

	return (
		<section
			aria-label={`${title} · ${viewLabel}`}
			className={cn(
				'group/embed rounded-md transition-shadow',
				isSelected && 'ring-primary/40 ring-2'
			)}
		>
			{/* The same toolbar as the database's page, compact, so a view reads the same wherever it shows */}
			{readOnly ? (
				<header className="border-border-2 flex h-9 items-center gap-1 border-b-[0.5px]">
					{name}
					<span className="text-muted-foreground-1 truncate text-xs">{viewLabel}</span>
					<span className="flex-1" />
					<span
						aria-label={countLabel}
						className="text-muted-foreground-2 text-xs whitespace-nowrap tabular-nums"
					>
						{count}
					</span>
				</header>
			) : (
				<ViewBar
					views={localViews}
					properties={rows.properties}
					schemas={schemas}
					count={count}
					countLabel={countLabel}
					isFilterOpen={isFilterOpen}
					setIsFilterOpen={setIsFilterOpen}
					leading={name}
					canEditViews={false}
					isCompact
					trailing={
						<>
							<IconButton label={`Open ${title}`} onClick={() => workspace.open(folder)}>
								<ArrowUpRight />
							</IconButton>
							<NewRowButton
								folder={folder}
								schema={schema}
								properties={rows.properties}
								view={view}
								thisPath={thisPath}
								onCreated={rows.reload}
							/>
						</>
					}
				/>
			)}
			<DatabaseContent
				folder={folder}
				schema={schema}
				schemas={schemas}
				view={view}
				rows={rows}
				thisPath={thisPath}
				views={readOnly ? null : localViews}
			/>
		</section>
	);
};

// Note: React catches render errors only in class components
class EmbedErrorBoundary extends React.Component<
	TEmbedErrorBoundaryProps,
	TEmbedErrorBoundaryState
> {
	override state: TEmbedErrorBoundaryState = { error: null, source: this.props.source };

	static getDerivedStateFromError(error: unknown): Partial<TEmbedErrorBoundaryState> {
		return { error: error instanceof Error ? error.message : String(error) };
	}

	static getDerivedStateFromProps(
		props: TEmbedErrorBoundaryProps,
		state: TEmbedErrorBoundaryState
	): TEmbedErrorBoundaryState | null {
		// An edit to the block tries again
		return props.source === state.source ? null : { error: null, source: props.source };
	}

	override componentDidCatch(error: unknown): void {
		console.error(error);
	}

	override render(): React.ReactNode {
		if (this.state.error != null) {
			return (
				<p role="alert" className="text-muted-foreground-1 flex h-9 items-center gap-1.5 text-sm">
					<Database className="text-icon-muted size-3.5 shrink-0" />
					Couldn’t show this view: {this.state.error}
				</p>
			);
		}
		return this.props.children;
	}
}

interface TEmbedErrorBoundaryProps {
	source: string;
	children: React.ReactNode;
}

interface TEmbedErrorBoundaryState {
	error: string | null;
	source: string;
}

/** "Select a database", for a new linked view or one whose database is gone */
const DatabasePicker: React.FC<TDatabasePickerProps> = (props) => {
	const { folders, missing, isLoading, readOnly, isSelected, onPick, onRemove } = props;
	const [query, setQuery] = React.useState('');
	if (isLoading && missing != null) {
		return (
			<p className="text-muted-foreground-2 flex h-9 animate-pulse items-center gap-1.5 text-sm">
				<Database className="text-icon-muted size-3.5 shrink-0" />
				{missing}
			</p>
		);
	}
	return (
		<section
			aria-label="Linked view of database"
			className={cn(
				'border-border-2 bg-secondary/40 rounded-lg border-[0.5px] p-1',
				isSelected && 'ring-primary/40 ring-2'
			)}
		>
			<div className="flex h-8 items-center gap-1.5 px-2">
				<Database className="text-icon-muted size-3.5" />
				<p className="text-muted-foreground-1 flex-1 text-sm">
					{missing == null ? 'Select a database' : `No database named “${missing}”`}
				</p>
				{readOnly ? null : (
					<IconButton label="Remove view" size="xs" onClick={onRemove}>
						<Trash2 />
					</IconButton>
				)}
			</div>
			{readOnly ? null : (
				<SearchList
					className="max-h-64"
					items={folders.map((folder) => ({ value: folder, label: folder }))}
					query={query}
					onQueryChange={setQuery}
					onSelect={onPick}
					placeholder="Search databases"
					emptyText="No databases"
				/>
			)}
		</section>
	);
};

interface TDatabasePickerProps {
	folders: string[];
	missing: string | null;
	isLoading: boolean;
	readOnly: boolean;
	isSelected: boolean;
	onPick: (folder: string) => void;
	onRemove: () => void;
}
