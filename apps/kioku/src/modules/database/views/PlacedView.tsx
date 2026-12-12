import React from 'react';
import type { RowPage } from '@/environment';
import { useWhileShown } from '@/hooks';
import { useWorkspace } from '../../workspace';
import { viewProblems, type TDatabaseSchema } from '../database';
import { DatabaseContent } from '../DatabaseContent';
import { openFilterChip, openFilters, useChipBar } from '../filters/FilterBar';
import type { TDatabaseControls, TLinkedViews, TViews } from '../properties/PropertyMenu';
import { useIsViewReadOnly, ViewLocked } from '../read-only';
import { NewRowButton } from '../rows/NewRowButton';
import { useViewRows } from '../rows/use-view-rows';
import { useDatabaseSchemas, type TDatabaseSchemaState } from '../use-database';
import { useDatabaseViews, type TViewsState } from './use-views';
import {
	defaultLimitOf,
	limitOf,
	PAGE_PLACE,
	placeRequest,
	thisPathOf,
	type TViewPlace
} from './view-place';
import { inLayout, useShownView } from './view-query';
import { ViewBar } from './ViewBar';

/**
 * A database's shown view wherever it shows: its toolbar, then its rows in its layout. A database's page, an inline
 * database and a linked view all draw it, differing only in what they hand it: the database, the views and where they
 * are written (`state`), the place it shows in (`place`), and whether that place is locked (`isLocked`). The place
 * decides the rest: the page `$this` means, the load limit, a compact bar and the block handles on the left in a page.
 */
export const PlacedView: React.FC<TPlacedViewProps> = (props) => {
	const { isLocked = false, ...rest } = props;
	return (
		<ViewLocked value={isLocked}>
			<PlacedViewContent {...rest} />
		</ViewLocked>
	);
};

interface TPlacedViewProps {
	place: TViewPlace;
	folder: string;
	schema: TDatabaseSchema;
	/** The database's file, which its properties' menus change */
	database: TDatabaseSchemaState;
	/** The views and the one shown, the database's or a linked view's own */
	state: TViewsState;
	/** What a linked view's + offers; left out, the view is of the database itself */
	linked?: TLinkedViews;
	/** What Rust found that changes what the view shows, see `viewProblems` */
	problems: readonly string[];
	/** Whether the place it shows in is locked, such as a locked page, see `useIsViewReadOnly` */
	isLocked?: boolean;
	/** A view block's database name, see `ViewBar` */
	title?: React.ReactNode;
	titleSwitch?: React.ComponentProps<typeof ViewBar>['titleSwitch'];
	/** A view block's way to open its database, see `ViewBar` */
	open?: React.ReactNode;
	/** A database just made here shows nothing until its first rows are read, so its title takes the caret as it shows */
	isJustMade?: boolean;
}

const PlacedViewContent: React.FC<Omit<TPlacedViewProps, 'isLocked'>> = (props) => {
	const { place, folder, schema, database, state, linked, problems } = props;
	const { title, titleSwitch, open, isJustMade = false } = props;
	const workspace = useWorkspace();
	const schemas = useDatabaseSchemas();
	const isReadOnly = useIsViewReadOnly();
	const isInPage = place.kind === 'block';
	const { view } = state;
	// Not saved in the view, as in Notion
	const [search, setSearch] = React.useState('');
	const request = React.useMemo(
		() => placeRequest(place, folder, schema, view, search),
		[place, folder, schema, view, search]
	);
	const shown = useShownView(request);
	const rows = useViewRows(schema, shown, limitOf(place, view));
	// A view in a page starts with its chips hidden, as Notion's linked views do, so a dashboard shows its rows
	const chips = useChipBar(isInPage);
	// Its database is on screen while it shows, so ⌘Z here takes back changes made to it; not in a tab kept hidden
	useWhileShown(() => workspace.places.showDatabase(folder), [workspace, folder]);

	const views: TViews = {
		...state,
		columns: shown?.columns ?? [],
		inLayout: (next, layout) => inLayout(folder, schema, next, layout.type),
		linked
	};
	// The header's menus and widths change the shown view, and its properties change the database
	const controls: TDatabaseControls | null = isReadOnly
		? null
		: {
				views,
				editSchema: database.editSchema,
				reload: database.reload,
				openFilter: (property) => openFilterChip(views, chips, property, rows.properties),
				editFilters: () => openFilters(views, chips)
			};
	const { page } = rows;
	if (isJustMade && (page == null || shown == null)) {
		return null;
	}
	const { count, countLabel } = countOf(page);
	const bar = (
		// The same toolbar wherever the view shows, compact in a page, so a view reads the same everywhere
		<ViewBar
			views={views}
			properties={rows.properties}
			count={count}
			countLabel={countLabel}
			chips={chips}
			search={search}
			onSearch={setSearch}
			isCompact={isInPage}
			title={title}
			titleSwitch={titleSwitch}
			defaultLimit={defaultLimitOf(place)}
			open={open}
			toolbarOf={isInPage ? undefined : folder}
			trailing={
				isReadOnly
					? undefined
					: (isNarrow) => (
							// In a narrow column New is its "+"
							<NewRowButton
								folder={folder}
								schema={schema}
								variant={isNarrow ? 'icon' : 'split'}
								onNew={(template) => rows.held.addRow({ template, isOpened: true })}
							/>
						)
			}
		/>
	);
	return (
		<>
			{isInPage ? bar : <div className="mt-4">{bar}</div>}
			<DatabaseContent
				folder={folder}
				schema={schema}
				schemas={schemas}
				shown={shown}
				rows={rows}
				thisPath={thisPathOf(place)}
				controls={controls}
				views={isReadOnly ? null : views}
				search={search}
				problems={problems}
				onClearSearch={() => setSearch('')}
				isInPage={isInPage}
			/>
		</>
	);
};

/**
 * A database's own page below its title: its views, written in its database.yaml, and the shown one. The page module
 * puts the cover, icon and title above it, see `DatabasePage`.
 */
export const DatabasePageView: React.FC<TDatabasePageViewProps> = (props) => {
	const { folder, schema, database } = props;
	const state = useDatabaseViews(folder, schema.views, database.edit);
	return (
		<PlacedView
			place={PAGE_PLACE}
			folder={folder}
			schema={schema}
			database={database}
			state={state}
			problems={viewProblems(schema.diagnostics, state.view.name)}
		/>
	);
};

interface TDatabasePageViewProps {
	folder: string;
	schema: TDatabaseSchema;
	database: TDatabaseSchemaState;
}

/** The rows a view shows, as "3" or "1 of 3", and in words, empty until they are read */
function countOf(page: RowPage | null): { count: string; countLabel: string } {
	const matching = page?.matching ?? 0;
	const total = page?.total ?? 0;
	const count = matching === total ? String(total) : `${String(matching)} of ${String(total)}`;
	return {
		count: page == null ? '' : count,
		countLabel: `${count} ${total === 1 ? 'page' : 'pages'}`
	};
}
