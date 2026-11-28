import {
	ArrowDownUp,
	ArrowUpRight,
	ChevronDown,
	Database,
	ListFilter,
	Rows3,
	Settings2,
	Trash2
} from 'lucide-react';
import React from 'react';
import {
	IconButton,
	Menu,
	MenuCheckboxItem,
	MenuContent,
	MenuTrigger,
	Popover,
	PopoverContent,
	PopoverTrigger,
	SearchList
} from '@/components';
import { cn } from '@/lib';
import { pageTitle, useWorkspace } from '../workspace';
import { DEFAULT_VIEW, resolveDatabase, type TView } from './database';
import { DatabaseContent } from './DatabaseContent';
import { embedChange, embedView, parseEmbed, withEmbed, type TEmbedChange } from './embed';
import { FilterEditor } from './FilterEditor';
import { countConditions } from './filters';
import { NewRowButton } from './NewRowButton';
import type { TViews } from './PropertyMenu';
import { useDatabaseSchemas, useViewRows } from './use-database';
import { ColumnsEditor, GroupEditor, SortEditor } from './ViewBar';

/**
 * A database view inside a page, from a ` ```kioku-view ` block, like Notion's linked view: the database and view
 * as its title, the rows, a new row at the end, and its own filter and sort written back into the block.
 * A view that fails to show says why in its place, and the rest of the page stays.
 */
export const EmbeddedView: React.FC<TEmbeddedViewProps> = (props) => (
	<EmbedErrorBoundary source={props.source}>
		<EmbeddedViewContent {...props} />
	</EmbedErrorBoundary>
);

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
	const rows = useViewRows(folder ?? '', schema, schemas, view, thisPath);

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
	const localViews: TViews = {
		views: [local],
		view: local,
		activeIndex: 0,
		select: () => undefined,
		change: () => undefined,
		updateView: (update) => change(embedChange(local, update(local), saved ?? DEFAULT_VIEW)),
		addView: () => '',
		renameView: () => undefined,
		removeView: () => undefined
	};
	const filterCount = countConditions(local);
	const sortCount = spec.sorts?.length ?? 0;
	const active = 'text-primary-ink hover:text-primary-ink data-popup-open:text-primary-ink';
	const { page } = rows;
	const total = page?.total ?? 0;
	const matching = page?.matching ?? 0;

	return (
		<section
			aria-label={`${title} · ${viewLabel}`}
			className={cn(
				'group/embed rounded-md transition-shadow',
				isSelected && 'ring-primary/40 ring-2'
			)}
		>
			<header className="border-border-2 flex h-9 items-center gap-0.5 border-b-[0.5px]">
				<button
					type="button"
					onClick={() => workspace.open(folder)}
					className="hover:bg-secondary text-foreground flex h-7 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-sm font-[560] transition-colors"
				>
					<Database className="text-icon-muted size-3.5 shrink-0" />
					<span className="truncate">{title}</span>
				</button>
				<Menu>
					<MenuTrigger
						disabled={readOnly}
						render={
							<button
								type="button"
								aria-label={`View: ${viewLabel}`}
								className="text-muted-foreground-1 hover:bg-secondary hover:text-foreground flex h-7 items-center gap-1 rounded-md px-1.5 text-xs font-medium transition-colors [&_svg]:size-3"
							/>
						}
					>
						{viewLabel}
						<ChevronDown />
					</MenuTrigger>
					<MenuContent>
						<MenuCheckboxItem checked={saved == null} onClick={() => change({ view: null })}>
							All
						</MenuCheckboxItem>
						{views
							.filter((v) => v !== DEFAULT_VIEW)
							.map((v) => (
								<MenuCheckboxItem
									key={v.name}
									checked={saved?.name === v.name}
									onClick={() => change({ view: v.name })}
								>
									{v.name}
								</MenuCheckboxItem>
							))}
					</MenuContent>
				</Menu>
				<span className="flex-1" />
				{/*
				 * Like Notion, a view's tools show while the pointer is over it, so a dashboard stays calm. The row count
				 * sits at the end until then, and the tools take its place.
				 */}
				<div className="group/tools relative flex h-7 items-center">
					<span
						aria-label={`${matching} ${matching === 1 ? 'page' : 'pages'}`}
						className="text-muted-foreground-2 mr-1 text-xs tabular-nums transition-opacity group-focus-within/tools:opacity-0 group-hover/embed:opacity-0 group-has-[[data-popup-open]]/tools:opacity-0"
					>
						{page == null ? '' : matching === total ? total : `${matching} of ${total}`}
					</span>
					<div className="absolute right-0 flex items-center gap-0.5 opacity-0 transition-opacity group-hover/embed:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100">
						{readOnly ? null : (
							<>
								<Popover>
									<PopoverTrigger
										render={
											<IconButton
												label={filterCount > 0 ? `${filterCount} filters` : 'Filter'}
												className={cn(filterCount > 0 && active)}
											/>
										}
									>
										<ListFilter />
									</PopoverTrigger>
									<PopoverContent align="end">
										<FilterEditor
											views={localViews}
											properties={rows.properties}
											schemas={schemas}
										/>
									</PopoverContent>
								</Popover>
								<Popover>
									<PopoverTrigger
										render={<IconButton label="Sort" className={cn(sortCount > 0 && active)} />}
									>
										<ArrowDownUp />
									</PopoverTrigger>
									<PopoverContent align="end">
										<SortEditor views={localViews} properties={rows.properties} />
									</PopoverContent>
								</Popover>
								<Popover>
									<PopoverTrigger
										render={
											<IconButton
												label={
													view.groupBy != null ? `Grouped by ${view.groupBy.property}` : 'Group'
												}
												className={cn(spec.groupBy !== undefined && active)}
											/>
										}
									>
										<Rows3 />
									</PopoverTrigger>
									<PopoverContent align="end" className="w-64">
										<GroupEditor views={localViews} properties={rows.properties} />
									</PopoverContent>
								</Popover>
								<Popover>
									<PopoverTrigger
										render={
											<IconButton
												label="Properties"
												className={cn(spec.columns != null && active)}
											/>
										}
									>
										<Settings2 />
									</PopoverTrigger>
									<PopoverContent align="end" className="w-64">
										<ColumnsEditor views={localViews} properties={rows.properties} />
									</PopoverContent>
								</Popover>
							</>
						)}
						<IconButton label={`Open ${title}`} onClick={() => workspace.open(folder)}>
							<ArrowUpRight />
						</IconButton>
						{readOnly ? null : (
							<div className="ml-1">
								<NewRowButton
									folder={folder}
									schema={schema}
									properties={rows.properties}
									view={view}
									thisPath={thisPath}
									onCreated={rows.reload}
								/>
							</div>
						)}
					</div>
				</div>
			</header>
			<DatabaseContent
				folder={folder}
				schema={schema}
				schemas={schemas}
				view={view}
				rows={rows}
				thisPath={thisPath}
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
