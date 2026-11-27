import { ArrowDown, ArrowUp, ArrowUpRight, ListFilter, Plus } from 'lucide-react';
import React from 'react';
import {
	Menu,
	MenuContent,
	MenuItem,
	MenuSeparator,
	MenuTrigger,
	PAGE_TITLE,
	PageFrame
} from '@/components';
import type { TRow } from '@/environment';
import { cn } from '@/lib';
import {
	pageTitle,
	parsePageFile,
	serializePageFile,
	useWorkspace,
	withProperty
} from '../workspace';
import { newRowProperties, TITLE, toRowQuery, type TDatabaseSchema } from './database';
import { PropertyInput } from './PropertyList';
import { useDatabaseRows, useDatabaseSchema } from './use-database';
import { useViews } from './use-views';
import { newFilter, ViewBar } from './ViewBar';

// Rows shown at first and added by "Load more", so big databases open fast
const PAGE_SIZE = 100;

// Capy's table: 32px rows split by hairlines
const DIVIDER = 'border-border-2 border-b-[0.5px]';
const COLUMN_DIVIDER = 'border-border-2 border-l-[0.5px]';

/** Table of a database folder: one row per page, one column per property, in saved views */
export const DatabaseView: React.FC<TDatabaseViewProps> = (props) => {
	const { folder } = props;
	const workspace = useWorkspace();
	const { schema, saveViews } = useDatabaseSchema(folder);
	const views = useViews(folder, schema, saveViews);
	const [limit, setLimit] = React.useState({ view: '', rows: PAGE_SIZE });
	const [isFilterOpen, setIsFilterOpen] = React.useState(false);
	const [newTitle, setNewTitle] = React.useState('');

	const viewKey = JSON.stringify(views.view);
	// A different view starts again from the first rows
	const rowLimit = limit.view === viewKey ? limit.rows : PAGE_SIZE;
	const query = React.useMemo(
		() => (schema == null ? null : toRowQuery(folder, schema, views.view, rowLimit)),
		[folder, schema, views.view, rowLimit]
	);
	const { page, isStale, reload } = useDatabaseRows(query);

	const setValue = async (row: TRow, name: string, value: unknown): Promise<void> => {
		const file = parsePageFile(await workspace.read(row.path));
		await workspace.write(row.path, serializePageFile(withProperty(file, name, value)));
		reload();
		await workspace.versions.refresh();
	};

	const addRow = async (): Promise<void> => {
		const title = newTitle.trim();
		if (title === '' || schema == null) {
			return;
		}
		setNewTitle('');
		const properties = newRowProperties(schema, views.view);
		const content = serializePageFile({ properties, rawFrontmatter: null, body: '' });
		await workspace.createPage(folder, title, content);
	};

	if (schema == null) {
		return null;
	}
	const title = <h1 className={PAGE_TITLE}>{pageTitle(folder)}</h1>;
	if (page == null) {
		// The first query of a big database reads every row into the index
		return (
			<PageFrame width="wide">
				{title}
				<p className="text-muted-2 mt-6 animate-pulse text-sm">Loading pages…</p>
			</PageFrame>
		);
	}
	const { rows, matching, total } = page;
	const columns = schema.properties.length + 1;
	return (
		<PageFrame width="wide">
			{title}
			<div className="mt-6">
				<ViewBar
					schema={schema}
					views={views}
					count={matching === total ? String(total) : `${matching} of ${total}`}
					countLabel={`${matching === total ? total : `${matching} of ${total}`} ${total === 1 ? 'page' : 'pages'}`}
					isFilterOpen={isFilterOpen}
					setIsFilterOpen={setIsFilterOpen}
				/>
			</div>
			<div className={cn('overflow-x-auto transition-opacity', isStale && 'opacity-70')}>
				<table className="w-full border-collapse text-sm">
					<thead>
						<tr className={cn(DIVIDER, 'text-muted-2 text-left text-xs')}>
							<ColumnHeader
								name={TITLE}
								schema={schema}
								views={views}
								onFilter={() => setIsFilterOpen(true)}
								className="min-w-56"
							/>
							{schema.properties.map((property) => (
								<ColumnHeader
									key={property.name}
									name={property.name}
									schema={schema}
									views={views}
									onFilter={() => setIsFilterOpen(true)}
									className={cn(COLUMN_DIVIDER, 'min-w-32')}
								/>
							))}
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<tr
								key={row.path}
								className={cn(DIVIDER, 'group hover:bg-card-hover transition-colors duration-100')}
							>
								<td className="h-8 max-w-0 px-2">
									<button
										type="button"
										onClick={() => workspace.open(row.path)}
										className="text-fg flex max-w-full items-center gap-1.5 text-left font-medium"
									>
										<span className="truncate">{row.title}</span>
										<ArrowUpRight className="text-icon size-3.5 shrink-0 opacity-0 group-hover:opacity-100" />
									</button>
								</td>
								{schema.properties.map((property) => (
									<td key={property.name} className={cn(COLUMN_DIVIDER, 'h-8 p-0')}>
										<PropertyInput
											property={property}
											value={row.properties[property.name]}
											readOnly={false}
											onChange={(value) => void setValue(row, property.name, value)}
											className="focus:bg-secondary h-8 w-full px-2"
										/>
									</td>
								))}
							</tr>
						))}
						{!rows.length && total > 0 ? (
							<tr className={DIVIDER}>
								<td colSpan={columns} className="text-muted-2 px-2 py-10 text-center text-sm">
									No pages match the filters
								</td>
							</tr>
						) : null}
						{matching > rows.length ? (
							<tr className={DIVIDER}>
								<td colSpan={columns} className="h-8 px-1">
									<button
										type="button"
										onClick={() => setLimit({ view: viewKey, rows: rowLimit + PAGE_SIZE })}
										className="text-muted-1 hover:bg-secondary hover:text-fg h-6 rounded-md px-2 text-xs font-medium transition-colors"
									>
										Load {Math.min(PAGE_SIZE, matching - rows.length)} more
									</button>
								</td>
							</tr>
						) : null}
						<tr>
							<td colSpan={columns} className="h-8 px-2">
								<div className="text-icon flex items-center gap-1.5">
									<Plus className="size-3.5" />
									<input
										value={newTitle}
										onChange={(e) => setNewTitle(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === 'Enter') {
												void addRow();
											}
										}}
										placeholder="New page"
										aria-label="New page"
										className="text-fg placeholder:text-muted-3 flex-1 bg-transparent text-sm outline-none"
									/>
								</div>
							</td>
						</tr>
					</tbody>
				</table>
			</div>
		</PageFrame>
	);
};

interface TDatabaseViewProps {
	folder: string;
}

/** A column title that opens Sort and Filter for that column, like Notion's header menu */
const ColumnHeader: React.FC<TColumnHeaderProps> = (props) => {
	const { name, schema, views, onFilter, className } = props;
	const sort = views.view.sorts.find((s) => s.property === name);
	const isFiltered = views.view.filters.some((f) => f.property === name);
	const sortBy = (descending: boolean): void => {
		views.updateView((v) => ({ ...v, sorts: [{ property: name, descending }] }));
	};

	return (
		<th className={cn('h-8 p-0 font-medium', className)}>
			<Menu>
				<MenuTrigger className="hover:bg-secondary data-popup-open:bg-secondary flex h-8 w-full items-center gap-1 px-2 text-left transition-colors duration-100">
					<span className="truncate">{name}</span>
					{sort != null ? (
						sort.descending ? (
							<ArrowDown className="size-3 shrink-0" />
						) : (
							<ArrowUp className="size-3 shrink-0" />
						)
					) : null}
					{isFiltered ? <ListFilter className="text-primary-ink size-3 shrink-0" /> : null}
				</MenuTrigger>
				<MenuContent>
					<MenuItem onClick={() => sortBy(false)}>
						<ArrowUp />
						Sort ascending
					</MenuItem>
					<MenuItem onClick={() => sortBy(true)}>
						<ArrowDown />
						Sort descending
					</MenuItem>
					<MenuSeparator />
					<MenuItem
						onClick={() => {
							views.updateView((v) => ({ ...v, filters: [...v.filters, newFilter(name, schema)] }));
							onFilter();
						}}
					>
						<ListFilter />
						Filter
					</MenuItem>
				</MenuContent>
			</Menu>
		</th>
	);
};

interface TColumnHeaderProps {
	name: string;
	schema: TDatabaseSchema;
	views: ReturnType<typeof useViews>;
	onFilter: () => void;
	className?: string;
}
