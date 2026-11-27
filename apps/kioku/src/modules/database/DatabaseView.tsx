import { ArrowDown, ArrowUp, ArrowUpRight, ListFilter, Plus } from 'lucide-react';
import React from 'react';
import { MenuItem, Popover } from '@/components';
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
	const title = (
		<h1 className="text-fg text-[34px] leading-tight font-bold tracking-[-0.03em]">
			{pageTitle(folder)}
		</h1>
	);
	if (page == null) {
		// The first query of a big database reads every row into the index
		return (
			<div className="mx-auto w-full max-w-[1000px] px-14 pt-16 pb-24">
				{title}
				<p className="text-fg-3 mt-1 animate-pulse text-sm">Loading pages…</p>
			</div>
		);
	}
	const { rows, matching, total } = page;
	return (
		<div className="mx-auto w-full max-w-[1000px] px-14 pt-16 pb-24">
			{title}
			<p className="text-fg-3 mt-1 text-sm">
				{matching === total ? total : `${matching} of ${total}`} {total === 1 ? 'page' : 'pages'}
			</p>
			<div className="mt-5">
				<ViewBar
					schema={schema}
					views={views}
					isFilterOpen={isFilterOpen}
					setIsFilterOpen={setIsFilterOpen}
				/>
			</div>
			<div className={cn('overflow-x-auto transition-opacity', isStale && 'opacity-70')}>
				<table className="w-full border-collapse text-sm">
					<thead>
						<tr className="border-border-1 text-fg-3 border-b text-left text-xs">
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
									className="border-border-1 min-w-32 border-l"
								/>
							))}
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<tr key={row.path} className="group border-border-1 hover:bg-hover/50 border-b">
								<td className="h-9 px-2">
									<button
										type="button"
										onClick={() => workspace.open(row.path)}
										className="text-fg flex items-center gap-1.5 text-left font-medium hover:underline"
									>
										{row.title}
										<ArrowUpRight className="text-fg-3 size-3.5 shrink-0 opacity-0 group-hover:opacity-100" />
									</button>
								</td>
								{schema.properties.map((property) => (
									<td key={property.name} className="border-border-1 h-9 border-l p-0">
										<PropertyInput
											property={property}
											value={row.properties[property.name]}
											readOnly={false}
											onChange={(value) => void setValue(row, property.name, value)}
											className="focus:bg-hover h-9 w-full px-2"
										/>
									</td>
								))}
							</tr>
						))}
						{!rows.length && total > 0 ? (
							<tr className="border-border-1 border-b">
								<td
									colSpan={schema.properties.length + 1}
									className="text-fg-3 h-16 px-2 text-center text-sm"
								>
									No pages match the filters
								</td>
							</tr>
						) : null}
						{matching > rows.length ? (
							<tr className="border-border-1 border-b">
								<td colSpan={schema.properties.length + 1} className="h-9 px-1">
									<button
										type="button"
										onClick={() => setLimit({ view: viewKey, rows: rowLimit + PAGE_SIZE })}
										className="text-fg-2 hover:bg-hover hover:text-fg h-7 rounded-md px-2 text-sm"
									>
										Load {Math.min(PAGE_SIZE, matching - rows.length)} more
										<span className="text-fg-3"> · {matching - rows.length} not shown</span>
									</button>
								</td>
							</tr>
						) : null}
						<tr>
							<td colSpan={schema.properties.length + 1} className="h-9 px-2">
								<div className="text-fg-3 flex items-center gap-1.5">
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
										className="text-fg placeholder:text-fg-3 flex-1 bg-transparent text-sm outline-none"
									/>
								</div>
							</td>
						</tr>
					</tbody>
				</table>
			</div>
		</div>
	);
};

interface TDatabaseViewProps {
	folder: string;
}

/** A column title that opens Sort and Filter for that column, like Notion's header menu */
const ColumnHeader: React.FC<TColumnHeaderProps> = (props) => {
	const { name, schema, views, onFilter, className } = props;
	const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
	const [isOpen, setIsOpen] = React.useState(false);
	const sort = views.view.sorts.find((s) => s.property === name);
	const isFiltered = views.view.filters.some((f) => f.property === name);
	const sortBy = (descending: boolean): void => {
		setIsOpen(false);
		views.updateView((v) => ({ ...v, sorts: [{ property: name, descending }] }));
	};

	return (
		<th className={cn('h-8 p-0 font-normal', className)}>
			<button
				ref={setAnchor}
				type="button"
				onClick={() => setIsOpen(true)}
				className="hover:bg-hover flex h-8 w-full items-center gap-1 px-2 text-left"
			>
				{name}
				{sort != null ? (
					sort.descending ? (
						<ArrowDown className="size-3" />
					) : (
						<ArrowUp className="size-3" />
					)
				) : null}
				{isFiltered ? <ListFilter className="text-primary size-3" /> : null}
			</button>
			<Popover anchor={anchor} isOpen={isOpen} onClose={() => setIsOpen(false)} className="w-48">
				<MenuItem onClick={() => sortBy(false)}>
					<ArrowUp />
					Sort ascending
				</MenuItem>
				<MenuItem onClick={() => sortBy(true)}>
					<ArrowDown />
					Sort descending
				</MenuItem>
				<MenuItem
					onClick={() => {
						setIsOpen(false);
						views.updateView((v) => ({ ...v, filters: [...v.filters, newFilter(name, schema)] }));
						onFilter();
					}}
				>
					<ListFilter />
					Filter
				</MenuItem>
			</Popover>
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
