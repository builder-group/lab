import React from 'react';
import {
	ArrowDownUpIcon,
	Button,
	CARRIED,
	ChevronDownIcon,
	ChoiceTiles,
	CopyIcon,
	DatabaseIcon,
	DROP_LINE_DOWN,
	EyeIcon,
	EyeOffIcon,
	GripVerticalIcon,
	IconButton,
	ListFilterIcon,
	Menu,
	MenuContent,
	MenuGroup,
	MenuItem,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuTrigger,
	PencilIcon,
	PlusIcon,
	Popover,
	PopoverContent,
	PopoverControlRow,
	PopoverDrillItem,
	PopoverHeader,
	PopoverLabel,
	PopoverSeparator,
	PopoverTrigger,
	Rows3Icon,
	SearchIcon,
	Select,
	Settings2Icon,
	SlidersHorizontalIcon,
	Switch,
	Tab,
	tabVariants,
	Trash2Icon,
	TriangleAlertIcon,
	tryOrTell,
	useDrillIn,
	XIcon
} from '@/components';
import type { GroupSort } from '@/environment';
import { cn } from '@/lib';
import { OPEN_MODES, useIsReadOnly, type TOpenPagesIn } from '../../workspace';
import { CarriedName } from '../CarriedName';
import {
	columnsOf,
	DEFAULT_VIEW,
	groupedBy,
	isGroupableType,
	TITLE,
	type TProperty,
	type TPropertyType,
	type TView
} from '../database';
import {
	ChipRow,
	FilterSortButtons,
	hasRules,
	RulePicker,
	type TChipBar
} from '../filters/FilterBar';
import { countFilters } from '../filters/filters';
import { layoutKey, layoutOf, useLayouts, type TLayout } from '../layouts';
import type { TLinkedViews, TViews } from '../properties/PropertyMenu';
import { PropertyIcon } from '../properties/PropertyValue';
import { usePointerDrag } from '../use-pointer-drag';
import { useToolbarAsk } from './toolbar-request';

/**
 * View tabs on the left, and the shown view's controls on the right in Notion's order: Filter, Sort, Search, `open`
 * (a view block's ↗), View settings, which holds every option of the view, and New. Notion shows no count either: the
 * rows shown are told to screen readers only. A database's page and a view block share it, the view block `compact`,
 * under its database's name, with its controls always shown, as Notion's are in a page, so the room they take is the
 * room the tabs see. A bar never runs past its column: as it narrows, like Notion's, the tabs fold to the shown one,
 * whose menu lists the others, Filter, Sort and Search go and a lone view's tab goes; narrower still, `trailing` is
 * asked for its narrow form, and the shown view's tab names the view, as in Notion's linked views in a narrow column.
 */
export const ViewBar: React.FC<TViewBarProps> = (props) => {
	const {
		views,
		properties,
		count,
		countLabel,
		chips,
		isCompact = false,
		title,
		titleSwitch,
		defaultLimit = null,
		open,
		trailing,
		search,
		onSearch,
		toolbarOf
	} = props;
	const isReadOnly = useIsReadOnly();
	const barRef = React.useRef<HTMLDivElement>(null);
	const width = useBoxWidth(barRef);
	// A database's own bar has its whole page: it drops Filter, Sort and Search only in a narrow window, such as
	// beside a side peek, so the tabs and New never run under them
	const isFolded = width != null && width < (isCompact ? FULL_BAR : PAGE_FOLDED_BAR);
	const isNarrow = isCompact && width != null && width < NARROW_BAR;
	// A folded bar in a page drops what repeats: a lone view's tab, which names nothing the database's name above
	// doesn't. A narrow one shows the view's tab, which is what names it there.
	const hasTabs = isNarrow || !(isFolded && isCompact && views.views.length === 1);
	// A view block whose database has one view puts its name on the bar's row, with no tabs row under it, as Notion's
	// does, which saves a row per view on a dashboard. A folded one keeps the name above, where it has its whole
	// width rather than ending in an ellipsis beside the controls, and a narrow one's tab names the view.
	const isTitleRow = title != null && views.views.length === 1 && !isFolded;
	const [renaming, setRenaming] = React.useState<number | null>(null);
	// Notion's + for a view, after the name under the pointer while no row of tabs holds it, and in the narrowest
	// columns, whose row the shown view's tab takes
	const addByTitle =
		!isReadOnly && title != null && (isNarrow || views.views.length === 1) ? (
			<AddView
				views={views}
				onAdded={setRenaming}
				className="opacity-0 group-hover/title:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100"
			/>
		) : null;

	return (
		<>
			{isTitleRow || title == null ? null : (
				<div className="group/title flex min-w-0 items-center gap-1">
					{title}
					{addByTitle}
				</div>
			)}
			<div
				ref={barRef}
				className={cn(
					'group/title flex min-w-0 items-center gap-1',
					// A line under the tabs, unless the layout draws its own along its top, as a table's header does
					!views.layout.hasTopLine && 'border-separator border-b-[0.5px]',
					isTitleRow || !isCompact ? 'h-(--h-view-bar)' : 'h-(--h-view-bar-compact)',
					// The narrowest columns clip what still doesn't fit, rather than run into the next column
					isNarrow && 'overflow-hidden'
				)}
			>
				{isTitleRow ? (
					<div className="flex min-w-0 flex-1 items-center gap-1">
						{title}
						{addByTitle}
					</div>
				) : hasTabs ? (
					<ViewTabs
						views={views}
						canEdit={!isReadOnly}
						canAdd={!isReadOnly && addByTitle == null}
						renaming={renaming}
						onRenaming={setRenaming}
						toolbarOf={toolbarOf}
					/>
				) : (
					<span className="flex-1" />
				)}
				{/* The rows shown, told to screen readers only: Notion's header has no count, and its place is a Count calculation */}
				<span role="status" aria-label={countLabel} className="sr-only">
					{count}
				</span>
				<div className="flex shrink-0 items-center gap-1">
					{isFolded || isReadOnly ? null : (
						<FilterSortButtons
							views={views}
							properties={properties}
							chips={chips}
							toolbarOf={toolbarOf}
						/>
					)}
					{/* A search being typed stays, since its words still filter the rows */}
					{isFolded && search === '' ? null : <ViewSearch search={search} onSearch={onSearch} />}
					{open}
					{isReadOnly ? null : (
						<ViewSettings
							views={views}
							properties={properties}
							chips={chips}
							titleSwitch={titleSwitch}
							defaultLimit={defaultLimit}
							isFolded={isFolded}
							toolbarOf={toolbarOf}
						/>
					)}
					{trailing != null ? (
						<div className="ml-1 flex shrink-0 items-center gap-1">{trailing(isNarrow)}</div>
					) : null}
				</div>
			</div>
			{isReadOnly ? null : <ChipRow views={views} properties={properties} chips={chips} />}
		</>
	);
};

/**
 * Notion's search in a view: a magnifier that opens a field, whose words filter the rows by their title, values and
 * text as they are typed. Escape, or ✕, clears it and closes it; leaving it empty closes it too.
 */
const ViewSearch: React.FC<{ search: string; onSearch: (search: string) => void }> = (props) => {
	const { search, onSearch } = props;
	const [isOpen, setIsOpen] = React.useState(search !== '');
	const close = (): void => {
		onSearch('');
		setIsOpen(false);
	};
	if (!isOpen) {
		return (
			<IconButton label="Search in view" onClick={() => setIsOpen(true)}>
				<SearchIcon />
			</IconButton>
		);
	}
	return (
		<div className="flex h-(--control-h) items-center gap-1 px-1">
			<SearchIcon className="text-faint size-icon-sm shrink-0" />
			<input
				autoFocus
				value={search}
				onChange={(e) => onSearch(e.target.value)}
				onBlur={() => search === '' && setIsOpen(false)}
				onKeyDown={(e) => {
					if (e.key === 'Escape') {
						e.preventDefault();
						e.stopPropagation();
						close();
					}
				}}
				placeholder="Type to search…"
				aria-label="Search in view"
				className="text-base-content placeholder:text-faint w-36 min-w-0 bg-transparent text-sm outline-none"
			/>
			{search !== '' ? (
				<IconButton
					label="Clear search"
					// size: inside the search field, as in a row
					size="small"
					onClick={close}
				>
					<XIcon />
				</IconButton>
			) : null}
		</div>
	);
};

// Bar widths, in px, below which a compact bar drops Filter, Sort and Search, and then turns narrow
const FULL_BAR = 520;
// A database page's bar keeps them down to this
const PAGE_FOLDED_BAR = 400;
// Under the width of one of two columns in the page's column, about 306 at the 15px body, so a view beside another
// column keeps its name above and leaves out a lone tab; three columns and narrower turn narrow
const NARROW_BAR = 296;

/** The width of `ref`'s box while `isOn`, following resizes; `null` until measured or while off */
function useBoxWidth(ref: React.RefObject<HTMLElement | null>): number | null {
	const [width, setWidth] = React.useState<number | null>(null);
	React.useLayoutEffect(() => {
		const box = ref.current;
		if (box == null) {
			return;
		}
		const update = (): void => setWidth(box.clientWidth);
		update();
		const observer = new ResizeObserver(update);
		observer.observe(box);
		return () => observer.disconnect();
	}, [ref]);
	return width;
}

type TSettingsSection = 'menu' | 'layout' | 'filter' | 'sort' | 'group' | 'subgroup' | 'properties';

/**
 * Notion's View settings, the one place for a view's options, a panel: one icon whose root page holds Layout, Filter,
 * Sort, Group, Sub-group once the view groups, and Properties. Filter and Sort show the chips once the view has some,
 * else pick a property as their icons do. Each row drills into its page in place, under the shared `← Title ×`
 * header, as Notion's panel does.
 */
const ViewSettings: React.FC<{
	views: TViews;
	properties: TProperty[];
	chips: TChipBar;
	titleSwitch: TTitleSwitch | undefined;
	defaultLimit: number | null;
	/** Whether the bar has folded Filter and Sort into it, so its icon marks the rules they would */
	isFolded: boolean;
	/** The database's folder on its own page, whose Filter ⌘K opens here while the bar has folded it in */
	toolbarOf?: string;
}> = (props) => {
	const { views, properties, chips, titleSwitch, defaultLimit, isFolded, toolbarOf } = props;
	const { view } = views;
	const [isOpen, setIsOpen] = React.useState(false);
	const drill = useDrillIn<TSettingsSection>('menu');
	const section = drill.page;
	const filterCount = countFilters(views.view);
	const { layout } = views;
	const shownCount = views.columns.length;
	// The accent says the view has a filter or a sort, as Notion's Filter and Sort turn blue. Those buttons say it while
	// they show; once the bar folds them in here, this icon says it for them. Grouping and the properties shown aren't
	// marked, since the view shows them itself, and a board always groups.
	const isSet = isFolded && (hasRules(views, 'filter') || hasRules(views, 'sort'));
	const close = (): void => setIsOpen(false);
	const pickRules = (kind: 'filter' | 'sort'): void => {
		if (hasRules(views, kind)) {
			chips.setIsHidden(false);
			chips.setOpen(null);
			close();
		} else {
			drill.go(kind);
		}
	};
	// Asked from ⌘K's Filter… while Filter is folded in here: the chips that filter already, else this panel at Filter
	useToolbarAsk(isFolded ? toolbarOf : undefined, 'filter', () => {
		if (hasRules(views, 'filter')) {
			chips.setIsHidden(false);
		} else {
			drill.reset();
			drill.go('filter');
			setIsOpen(true);
		}
	});
	const rows: { section: TSettingsSection; icon: React.ReactNode; label: string; value: string }[] =
		[
			{
				section: 'layout',
				icon: <LayoutIcon view={view} />,
				label: 'Layout',
				value: layout.label
			},
			{
				section: 'filter',
				icon: <ListFilterIcon />,
				label: 'Filter',
				value: filterCount > 0 ? `${filterCount} ${filterCount === 1 ? 'filter' : 'filters'}` : ''
			},
			{
				section: 'sort',
				icon: <ArrowDownUpIcon />,
				label: 'Sort',
				value:
					view.sorts.length > 0
						? `${view.sorts.length} ${view.sorts.length === 1 ? 'sort' : 'sorts'}`
						: ''
			},
			{
				section: 'group',
				icon: <Rows3Icon />,
				label: 'Group',
				value: view.groupBy?.property ?? ''
			},
			// As Notion's, Sub-group shows once the view groups
			...(view.groupBy == null || !layout.subGroups
				? []
				: [
						{
							section: 'subgroup' as const,
							icon: <Rows3Icon />,
							label: 'Sub-group',
							value: view.subGroupBy?.property ?? ''
						}
					]),
			{
				section: 'properties',
				icon: <Settings2Icon />,
				label: 'Properties',
				value: `${shownCount} shown`
			}
		];

	const page = rows.find((row) => row.section === section);
	return (
		<Popover
			open={isOpen}
			opener="trigger"
			onOpenChange={(next) => {
				setIsOpen(next);
				if (next) {
					drill.reset();
				}
			}}
		>
			<PopoverTrigger
				render={<IconButton label="View settings" intent={isSet ? 'primary' : 'neutral'} />}
			>
				<SlidersHorizontalIcon />
			</PopoverTrigger>
			<PopoverContent
				align="end"
				aria-label="View settings"
				className="flex w-(--w-menu) flex-col p-0"
			>
				<PopoverHeader
					title={page?.label ?? 'View settings'}
					onBack={drill.isRoot ? undefined : drill.back}
					onClose={close}
				/>
				{section === 'menu' ? (
					<div role="menu" aria-label="View settings" className="flex flex-col p-1 pt-0">
						{rows.map((row) => (
							<PopoverDrillItem
								key={row.section}
								role="menuitem"
								value={row.value}
								onClick={() =>
									row.section === 'filter' || row.section === 'sort'
										? pickRules(row.section)
										: drill.go(row.section)
								}
							>
								{row.icon}
								<span className="flex-1">{row.label}</span>
							</PopoverDrillItem>
						))}
					</div>
				) : section === 'filter' || section === 'sort' ? (
					<RulePicker
						kind={section}
						views={views}
						properties={properties}
						chips={chips}
						onDone={close}
					/>
				) : section === 'layout' ? (
					<LayoutPage
						views={views}
						properties={properties}
						titleSwitch={titleSwitch}
						defaultLimit={defaultLimit}
					/>
				) : (
					<div className="p-2 pt-0">
						{section === 'group' || section === 'subgroup' ? (
							<GroupEditor
								views={views}
								properties={properties}
								level={section === 'group' ? 'groupBy' : 'subGroupBy'}
							/>
						) : (
							<ColumnsEditor views={views} properties={properties} />
						)}
					</div>
				)}
			</PopoverContent>
		</Popover>
	);
};

interface TViewBarProps {
	views: TViews;
	/** The database's properties and the reverse sides other databases add */
	properties: TProperty[];
	/** Rows shown, such as "12" or "3 of 12" */
	count: string;
	/** The count in words, for screen readers and tests */
	countLabel: string;
	/** The chip row under the bar, with the shown view's filters and sorts */
	chips: TChipBar;
	/** A 36px bar for a view inside a page */
	isCompact?: boolean;
	/**
	 * A view block's database name, over the bar, or on its row in place of the tab while the database has one view
	 */
	title?: React.ReactNode;
	/** View settings › Layout's switch for showing `title`, as Notion's "Show data source titles" */
	titleSwitch?: TTitleSwitch;
	/** How many rows a view without a load limit of its own shows, `null` for all of them */
	defaultLimit?: number | null;
	/** Before View settings, such as a view block's way to open its database */
	open?: React.ReactNode;
	/** After View settings, such as the New button, in its narrow form when the bar is narrow */
	trailing?: (isNarrow: boolean) => React.ReactNode;
	/** The words typed in the view's search, which filters the rows shown and isn't saved */
	search: string;
	onSearch: (search: string) => void;
	/** The database's folder on its own page, whose Filter and Add a view ⌘K can open, see `askToolbar` */
	toolbarOf?: string;
}

interface TTitleSwitch {
	isShown: boolean;
	onChange: (isShown: boolean) => void;
}

/*
 * A view's tab: the window's one look for the current one of a set, as the page panel's Info and Contents and the
 * sidebar's tabs, a ghost button with the shown one on the selected fill, marked `data-current`. At the regular
 * size, as every control of the bar beside it, since a database's bar is a toolbar in content, not a top bar.
 */
// A view's tab, the library's, for the measuring copy, the rename field and the shown view's menu trigger too
const TAB = tabVariants();

/**
 * View settings › Layout, Notion's page: the layouts as tiles, then the view's options in Notion's order, the
 * database's name over a view block, the layout's own options such as a gallery's Card preview, where the rows open
 * and the Load limit. The panel stays open on a new layout, as Notion's does, so its options show at once.
 */
const LayoutPage: React.FC<{
	views: TViews;
	properties: TProperty[];
	titleSwitch: TTitleSwitch | undefined;
	defaultLimit: number | null;
}> = (props) => {
	const { views, properties, titleSwitch, defaultLimit } = props;
	const { Settings } = views.layout;
	const layouts = useLayouts();
	return (
		<div className="flex flex-col p-1 pt-0">
			{/* The four in one row, so no tile is left alone on a row of its own */}
			<ChoiceTiles
				label="Layout"
				value={layoutKey(views.layout)}
				options={layouts.map((choice) => ({
					value: layoutKey(choice),
					label: choice.label,
					icon: <choice.icon />
				}))}
				onValueChange={(key) => {
					const choice = layouts.find((l) => layoutKey(l) === key);
					if (choice != null) {
						switchLayout(views, choice);
					}
				}}
				className="grid-cols-4 px-1 pt-1 pb-2"
			/>
			<PopoverSeparator />
			{titleSwitch != null ? (
				<PopoverControlRow
					control={<Switch checked={titleSwitch.isShown} onCheckedChange={titleSwitch.onChange} />}
				>
					Show database title
				</PopoverControlRow>
			) : null}
			{Settings != null ? <Settings views={views} properties={properties} /> : null}
			<PopoverControlRow
				render={<div />}
				control={
					<Select
						kind="dropdown"
						variant="ghost"
						label="Open pages in"
						value={views.view.open ?? 'side_peek'}
						options={OPEN_MODES.map((mode) => ({
							value: mode.mode,
							label: mode.label,
							icon: <mode.icon />
						}))}
						onValueChange={(open: TOpenPagesIn) => views.updateView((v) => ({ ...v, open }))}
					/>
				}
			>
				Open pages in
			</PopoverControlRow>
			<PopoverControlRow
				render={<div />}
				control={<LoadLimit views={views} defaultLimit={defaultLimit} />}
			>
				Load limit
			</PopoverControlRow>
		</div>
	);
};

/** Notion's Load limit: how many rows the view shows before "Load more" */
const LoadLimit: React.FC<{ views: TViews; defaultLimit: number | null }> = (props) => {
	const { views, defaultLimit } = props;
	const limit = views.view.limit ?? defaultLimit;
	// With one written by hand in its place
	const limits = [...new Set([...LOAD_LIMITS, ...(limit == null ? [] : [limit])])].sort(
		(a, b) => a - b
	);
	return (
		<Select
			kind="dropdown"
			variant="ghost"
			label="Load limit"
			value={limit == null ? NO_LIMIT : String(limit)}
			options={[
				...(defaultLimit == null ? [{ value: NO_LIMIT, label: 'All' }] : []),
				...limits.map((n) => ({ value: String(n), label: String(n) }))
			]}
			onValueChange={(next) =>
				views.updateView((v) => ({ ...v, limit: next === NO_LIMIT ? null : Number(next) }))
			}
		/>
	);
};

// The load limits Notion offers
const LOAD_LIMITS = [10, 25, 50, 100];

const NO_LIMIT = 'all';

const LayoutRadio: React.FC<{ views: TViews }> = (props) => {
	const { views } = props;
	const layouts = useLayouts();
	return (
		<MenuGroup>
			<MenuLabel>Layout</MenuLabel>
			<MenuRadioGroup
				value={layoutKey(views.layout)}
				onValueChange={(key: string) => {
					const layout = layouts.find((l) => layoutKey(l) === key);
					if (layout != null) {
						switchLayout(views, layout);
					}
				}}
			>
				{layouts.map((layout) => (
					<MenuRadioItem key={layoutKey(layout)} value={layoutKey(layout)} closeOnClick>
						<layout.icon />
						{layout.label}
					</MenuRadioItem>
				))}
			</MenuRadioGroup>
		</MenuGroup>
	);
};

export const LayoutIcon: React.FC<{ view: TView }> = (props) => {
	const Icon = layoutOf(props.view).icon;
	return <Icon />;
};

// The gap between tabs, for fitting them
const TAB_GAP = 2;

interface TViewTabsProps {
	views: TViews;
	canEdit: boolean;
	/** Whether the + that adds a view follows the tabs */
	canAdd: boolean;
	/** The tab whose name is typed, by its place */
	renaming: number | null;
	onRenaming: (index: number | null) => void;
	/** The database's folder on its own page, whose Add a view ⌘K can open, see `askToolbar` */
	toolbarOf?: string;
}

const ViewTabs: React.FC<TViewTabsProps> = (props) => {
	const { views, canEdit, canAdd, renaming, onRenaming, toolbarOf } = props;
	const rowRef = React.useRef<HTMLDivElement>(null);
	const measureRef = React.useRef<HTMLDivElement>(null);
	const [fit, setFit] = React.useState<TTabFit | null>(null);
	const names = views.views.map((v) => v.name).join('\u0000');

	// Shows the tabs that fit, in order and the shown one always, then "N more…" for the rest, as Notion's do, measured
	// from an unseen copy of every tab and of the more button; where not even that fits, the shown one alone
	React.useLayoutEffect(() => {
		const row = rowRef.current;
		const measure = measureRef.current;
		if (row == null || measure == null) {
			return;
		}
		const update = (): void => {
			const children = Array.from(measure.children) as HTMLElement[];
			const more = children.pop()?.offsetWidth ?? 0;
			const widths = children.map((child) => child.offsetWidth);
			const available = row.clientWidth - (canAdd ? ADD_VIEW + TAB_GAP : 0);
			setFit(fitTabs(widths, views.activeIndex, available, more));
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(row);
		return () => observer.disconnect();
	}, [names, canAdd, views.activeIndex]);

	const shownTabs = fit?.tabs ?? views.views.map((_view, i) => i);
	const isFolded = fit?.isFolded === true;
	const hidden = views.views.map((_view, i) => i).filter((i) => !shownTabs.includes(i));

	// The view whose menu is open, the shown one's
	const [menuOf, setMenuOf] = React.useState<string | null>(null);
	const shownTabRef = React.useRef<HTMLButtonElement>(null);
	const openMenu = (event: React.MouseEvent, name: string): void => {
		event.preventDefault();
		views.select(name);
		setMenuOf(name);
	};
	// Where a dragged tab would go, as a place between the tabs, 0 before the first, and that place's x in the row
	const [drop, setDrop] = React.useState<{ place: number; x: number } | null>(null);
	const dropAt = (x: number): { place: number; x: number } => {
		const boxes = [...(rowRef.current?.querySelectorAll('[data-view-tab]') ?? [])].map((tab) =>
			tab.getBoundingClientRect()
		);
		const place = boxes.filter((box) => box.left + box.width / 2 < x).length;
		const after = boxes[place]?.left;
		const edge = after != null ? after - TAB_GAP / 2 : (boxes.at(-1)?.right ?? 0) + TAB_GAP / 2;
		return { place, x: edge - (rowRef.current?.getBoundingClientRect().left ?? 0) };
	};
	// A tab dragged sideways reorders the views, as Notion's does; Escape puts it back
	const drag = usePointerDrag<number>({
		isStartedOnItself: true,
		onMove: (_from, x) => setDrop(dropAt(x)),
		onDrop: (from, x) => {
			setDrop(null);
			const { place } = dropAt(x);
			const index = shownTabs[from];
			if (index != null && place !== from && place !== from + 1) {
				views.moveView(index, shownTabs[place] ?? (shownTabs.at(-1) ?? 0) + 1);
			}
		},
		onCancel: () => setDrop(null)
	});
	const carriedTab = drag.dragging?.item ?? null;
	const carriedView = views.views[shownTabs[carriedTab ?? -1] ?? -1];
	// The line shows only where the tab would move to
	const isMove =
		carriedTab != null &&
		drop != null &&
		drop.place !== carriedTab &&
		drop.place !== carriedTab + 1;

	return (
		<div
			ref={rowRef}
			className="relative flex min-w-16 flex-1 items-center gap-0.5 overflow-hidden"
		>
			<div
				ref={measureRef}
				aria-hidden
				className="pointer-events-none invisible absolute top-0 left-0 flex h-0 gap-0.5 overflow-hidden"
			>
				{views.views.map((view, i) => {
					return (
						<span
							key={view.name}
							data-current={i === views.activeIndex ? '' : undefined}
							className={TAB}
						>
							<LayoutIcon view={view} />
							{view.name}
							{i === views.activeIndex ? <ChevronDownIcon className="size-icon-xs" /> : null}
						</span>
					);
				})}
				<span className={TAB}>{moreLabel(views.views.length)}</span>
			</div>
			{isMove ? (
				<div
					aria-hidden
					data-drop-line=""
					style={{ left: `max(calc(var(--w-indicator) / 2), ${drop.x}px)` }}
					className={cn(DROP_LINE_DOWN, 'absolute inset-y-0 z-[1] -translate-x-1/2')}
				/>
			) : null}
			<CarriedName
				carried={carriedView == null ? null : drag.dragging}
				// See-through, as the line where it lands is no taller than it
				className={cn(TAB, CARRIED)}
			>
				{carriedView == null ? null : (
					<>
						<LayoutIcon view={carriedView} />
						{carriedView.name}
					</>
				)}
			</CarriedName>
			{shownTabs.map((i, at) => {
				const view = views.views[i];
				if (view == null) {
					return null;
				}
				const isActive = i === views.activeIndex;
				if (renaming === i) {
					return (
						<input
							key={view.name}
							autoFocus
							defaultValue={view.name}
							aria-label="View name"
							onFocus={(e) => e.currentTarget.select()}
							onBlur={(e) => {
								views.renameView(i, e.currentTarget.value);
								onRenaming(null);
							}}
							onKeyDown={(e) => {
								// Escape keeps the typed name too, as every inline field does
								if (e.key === 'Enter' || e.key === 'Escape') {
									e.currentTarget.blur();
								}
							}}
							data-view-tab=""
							data-current=""
							className={cn(TAB, 'w-32')}
						/>
					);
				}
				if (isActive && !canEdit) {
					return (
						<Menu key={view.name}>
							<MenuTrigger data-current="" className={cn(TAB, 'min-w-0')}>
								<LayoutIcon view={view} />
								{/* Clipped like Notion's in a narrow column, never folded to a letter and dots */}
								<span className="min-w-0 overflow-hidden whitespace-nowrap">{view.name}</span>
								<ChevronDownIcon className="text-faint size-icon-xs" />
							</MenuTrigger>
							<MenuContent>
								{isFolded ? <FoldedViews views={views} hidden={hidden} /> : null}
								<LayoutRadio views={views} />
							</MenuContent>
						</Menu>
					);
				}
				if (!isActive) {
					return (
						<Tab
							key={view.name}
							variant="text"
							data-view-tab=""
							aria-pressed={false}
							onPointerDown={(e) => canEdit && drag.start(at, e)}
							onClick={() => {
								if (!drag.wasDropped()) {
									views.select(view.name);
								}
							}}
							onContextMenu={(e) => canEdit && openMenu(e, view.name)}
							className={cn('min-w-0', carriedTab === at && CARRIED)}
						>
							<LayoutIcon view={view} />
							<span className="truncate">{view.name}</span>
						</Tab>
					);
				}
				// The shown view opens its menu, like Notion
				return (
					<Menu
						key={view.name}
						open={menuOf === view.name}
						opener={shownTabRef}
						onOpenChange={(isOpen, details) => {
							// A press may become a drag, so the menu waits for the click
							if (isOpen && details.event.type === 'mousedown') {
								details.cancel();
							} else {
								setMenuOf(isOpen ? view.name : null);
							}
						}}
					>
						<MenuTrigger
							ref={shownTabRef}
							data-view-tab=""
							data-current=""
							onPointerDown={(e) => drag.start(at, e)}
							onClick={() => {
								if (!drag.wasDropped()) {
									setMenuOf(view.name);
								}
							}}
							onContextMenu={(e) => openMenu(e, view.name)}
							className={cn(TAB, 'min-w-0', carriedTab === at && CARRIED)}
						>
							<LayoutIcon view={view} />
							<span className="truncate">{view.name}</span>
							<ChevronDownIcon className="text-faint size-icon-xs" />
						</MenuTrigger>
						<MenuContent>
							{isFolded ? <FoldedViews views={views} hidden={hidden} /> : null}
							<LayoutRadio views={views} />
							<MenuSeparator />
							<MenuItem onClick={() => onRenaming(views.activeIndex)}>
								<PencilIcon />
								Rename
							</MenuItem>
							<MenuItem
								onClick={() =>
									views.addView({ ...views.view, name: `${views.view.name} copy` }, views.view.name)
								}
							>
								<CopyIcon />
								Duplicate
							</MenuItem>
							<MenuSeparator />
							<MenuItem
								intent="error"
								isDisabled={views.views.length <= 1}
								onClick={() => views.removeView(views.activeIndex)}
							>
								<Trash2Icon />
								Delete view
							</MenuItem>
						</MenuContent>
					</Menu>
				);
			})}
			{hidden.length > 0 && !isFolded ? <MoreViews views={views} hidden={hidden} /> : null}
			{canAdd ? (
				<AddView views={views} onAdded={onRenaming} toolbarOf={toolbarOf} className="shrink-0" />
			) : null}
		</div>
	);
};

/** Notion's "+", which asks for the layout first and names the view after it, its name ready to type over */
const AddView: React.FC<TAddViewProps> = (props) => {
	const { views, onAdded, toolbarOf, className } = props;
	const { linked } = views;
	const [isOpen, setIsOpen] = React.useState(false);
	const layouts = useLayouts();
	useToolbarAsk(toolbarOf, 'add-view', () => setIsOpen(true));
	return (
		<Menu open={isOpen} opener="trigger" onOpenChange={setIsOpen}>
			<MenuTrigger render={<IconButton label="Add a view" className={className} />}>
				<PlusIcon />
			</MenuTrigger>
			<MenuContent>
				<MenuGroup>
					<MenuLabel>Add a view</MenuLabel>
					{layouts.map((layout) => (
						<MenuItem
							key={layoutKey(layout)}
							onClick={() => {
								const at = views.views.length;
								void tryOrTell("Couldn't add the view", async () => {
									const base = { ...DEFAULT_VIEW, name: layout.label };
									views.addView(
										layout.appType != null
											? { ...base, otherType: layout.appType }
											: await views.inLayout(base, layout)
									);
									onAdded(at);
								});
							}}
						>
							<layout.icon />
							{layout.label}
						</MenuItem>
					))}
				</MenuGroup>
				{linked != null ? <LinkedAdds views={views} linked={linked} /> : null}
			</MenuContent>
		</Menu>
	);
};

/** What a linked view's + offers too: a copy of one of its database's views, and a view of another database */
const LinkedAdds: React.FC<{ views: TViews; linked: TLinkedViews }> = (props) => {
	const { views, linked } = props;
	return (
		<>
			<MenuSeparator />
			<MenuGroup>
				<MenuLabel>Views on {linked.database}</MenuLabel>
				{linked.saved.map((view) => (
					<MenuItem key={view.name} onClick={() => views.addView(view)}>
						<LayoutIcon view={view} />
						<span className="truncate">{view.name}</span>
					</MenuItem>
				))}
			</MenuGroup>
			<MenuSeparator />
			<MenuItem onClick={linked.addOther}>
				<DatabaseIcon />
				View of another database…
			</MenuItem>
		</>
	);
};

interface TAddViewProps {
	views: TViews;
	/** A view was added at this place */
	onAdded: (index: number) => void;
	toolbarOf?: string;
	className?: string;
}

// The add-a-view button's width beside the tabs
const ADD_VIEW = 24;

/**
 * The tabs that fit in `available`, in order: as many from the first as leave room for the more button when some don't
 * fit, with the shown one taking the last place when it would be left out. Where the shown one and the more button
 * don't fit either, the shown one alone, whose menu then lists the others.
 */
function fitTabs(
	widths: readonly number[],
	active: number,
	available: number,
	more: number
): TTabFit {
	const total = widths.reduce((sum, width) => sum + width + TAB_GAP, -TAB_GAP);
	if (total <= available) {
		return { tabs: widths.map((_width, i) => i), isFolded: false };
	}
	const room = available - more - TAB_GAP;
	if ((widths[active] ?? 0) > room) {
		return { tabs: [active], isFolded: true };
	}
	const fitted: number[] = [];
	let used = -TAB_GAP;
	for (const [i, width] of widths.entries()) {
		if (used + TAB_GAP + width > room) {
			break;
		}
		used += TAB_GAP + width;
		fitted.push(i);
	}
	if (!fitted.includes(active)) {
		while (fitted.length > 0 && used + TAB_GAP + (widths[active] ?? 0) > room) {
			const last = fitted.pop() ?? 0;
			used -= TAB_GAP + (widths[last] ?? 0);
		}
		fitted.push(active);
	}
	return { tabs: fitted, isFolded: false };
}

interface TTabFit {
	/** The views with a tab, by index */
	tabs: number[];
	/** Only the shown view's tab fits, without the more button */
	isFolded: boolean;
}

function moreLabel(count: number): string {
	return `${String(count)} more…`;
}

/** "N more…" after the tabs that fit, Notion's, listing the views that don't */
const MoreViews: React.FC<{ views: TViews; hidden: number[] }> = (props) => {
	const { views, hidden } = props;
	return (
		<Menu>
			<MenuTrigger className={cn(TAB, 'shrink-0')}>{moreLabel(hidden.length)}</MenuTrigger>
			<MenuContent>
				<ViewItems views={views} hidden={hidden} />
			</MenuContent>
		</Menu>
	);
};

/** The other views, at the top of the shown one's menu while its tab is the only one that fits, as Notion's */
const FoldedViews: React.FC<{ views: TViews; hidden: number[] }> = ({ views, hidden }) =>
	hidden.length === 0 ? null : (
		<>
			<MenuGroup>
				<MenuLabel>Views</MenuLabel>
				<ViewItems views={views} hidden={hidden} />
			</MenuGroup>
			<MenuSeparator />
		</>
	);

/** The views without a tab, a click showing one */
const ViewItems: React.FC<{ views: TViews; hidden: number[] }> = ({ views, hidden }) =>
	hidden.map((i) => {
		const view = views.views[i];
		return view == null ? null : (
			<MenuItem key={view.name} onClick={() => views.select(view.name)}>
				<LayoutIcon view={view} />
				{view.name}
			</MenuItem>
		);
	});

const NO_GROUP = '\u0000none';

/**
 * Groups rows by a select, status, multi-select, relation or checkbox, in option order, or, as `subGroupBy`, the rows of
 * each group by another, Notion's Sub-group. A view without groups has no sub-groups, so taking its grouping away
 * takes them too.
 */
const GroupEditor: React.FC<{
	views: TViews;
	properties: TProperty[];
	level: 'groupBy' | 'subGroupBy';
}> = (props) => {
	const { views, properties, level } = props;
	const grouping = views.view[level];
	const isSub = level === 'subGroupBy';
	const options = properties.filter(
		(p) => isGroupableType(p.type) && !(isSub && p.name === views.view.groupBy?.property)
	);
	const { groups, GroupSettings } = views.layout;
	const update = (change: (g: TViewGrouping) => TViewGrouping): void =>
		views.updateView((v) => {
			const current = v[level];
			return current == null ? v : { ...v, [level]: change(current) };
		});
	return (
		<div className="flex flex-col gap-1">
			<div className="flex items-center gap-2">
				<span className="text-subtle w-20 shrink-0 px-1 text-xs">
					{isSub ? 'Sub-group' : 'Group by'}
				</span>
				<Select
					kind="dropdown"
					value={grouping?.property ?? NO_GROUP}
					label={isSub ? 'Sub-group by' : 'Group by'}
					options={[
						// A layout whose columns are its groups, as a board's, always groups by something
						...(groups === 'columns' && !isSub ? [] : [{ value: NO_GROUP, label: 'None' }]),
						...options.map((p) => ({ value: p.name, label: p.name }))
					]}
					onValueChange={(name) =>
						views.updateView((v) => {
							if (name === NO_GROUP) {
								const { [level]: _removed, ...rest } = v;
								return isSub ? rest : { ...rest, subGroupBy: null };
							}
							if (isSub) {
								return {
									...v,
									subGroupBy: { property: name, hideEmpty: v.subGroupBy?.hideEmpty ?? true }
								};
							}
							const next = groupedBy(v, name, groups);
							// Grouped by the property it was sub-grouped by, it has no sub-groups left
							return next.subGroupBy?.property === name ? { ...next, subGroupBy: null } : next;
						})
					}
					className="min-w-0 flex-1"
				/>
			</div>
			<div className="flex items-center gap-2">
				<span className="text-subtle w-20 shrink-0 px-1 text-xs">Sort</span>
				<Select
					kind="dropdown"
					value={grouping?.sort ?? 'manual'}
					label={isSub ? 'Sort sub-groups' : 'Sort groups'}
					isDisabled={grouping == null}
					options={groupSorts(properties.find((p) => p.name === grouping?.property)?.type)}
					onValueChange={(sort) => update((g) => ({ ...g, sort }))}
					className="min-w-0 flex-1"
				/>
			</div>
			<PopoverControlRow
				isDisabled={grouping == null}
				// Level with the page's choices above it, which sit in its wider inset
				className="pr-0 pl-1"
				control={
					<Switch
						// Without a word of its own, as the layout does, see `TLayout.groups`
						checked={grouping?.hideEmpty ?? (grouping != null && groups === 'optional')}
						isDisabled={grouping == null}
						onCheckedChange={(hideEmpty) => update((g) => ({ ...g, hideEmpty }))}
					/>
				}
			>
				Hide empty groups
			</PopoverControlRow>
			{GroupSettings != null && !isSub ? (
				<GroupSettings views={views} properties={properties} />
			) : null}
		</div>
	);
};

type TViewGrouping = NonNullable<TView['groupBy']>;

/** Notion's group sorts: option order by hand, or by name, worded for the property's type */
function groupSorts(type: TPropertyType | undefined): { value: GroupSort; label: string }[] {
	const byName =
		type === 'multi_select' || type === 'relation'
			? ['Alphabetical', 'Reverse alphabetical']
			: ['Ascending', 'Descending'];
	return [
		{ value: 'manual', label: 'Manual' },
		{ value: 'ascending', label: byName[0] ?? 'Ascending' },
		{ value: 'descending', label: byName[1] ?? 'Descending' }
	];
}

/** Shows the view in `layout`, with what that layout fills in written, see `TViews.inLayout` */
function switchLayout(views: TViews, layout: TLayout): void {
	if (layout.appType != null) {
		const otherType = layout.appType;
		views.updateView((v) => ({ ...v, type: null, otherType }));
		return;
	}
	void tryOrTell("Couldn't change the layout", async () => {
		const next = await views.inLayout(views.view, layout);
		views.updateView((v) => ({
			...v,
			type: next.type,
			otherType: null,
			...(v.groupBy?.hideEmpty == null && next.groupBy != null ? { groupBy: next.groupBy } : {})
		}));
	});
}

/**
 * Which properties the view shows and in what order, like Notion's Properties menu. Shown ones are dragged by
 * their handle to reorder.
 */
const ColumnsEditor: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
	const { views, properties } = props;
	const shown = columnsOf(views.columns, properties);
	const hidden = properties.filter((p) => !shown.includes(p));
	const [drag, setDrag] = React.useState<{
		from: number;
		to: number;
		startY: number;
		// A row's height as drawn, the menu row at the interface size, which the drag moves by
		step: number;
	} | null>(null);
	const setColumns = (columns: string[]): void => views.updateView((v) => ({ ...v, columns }));
	const names = shown.map((p) => p.name);
	// Columns naming no property, such as after a rename outside Kioku; the title shows anyway
	const unknown = (views.view.columns ?? []).filter(
		(name) => name !== TITLE && !properties.some((p) => p.name === name)
	);

	const ordered = [...shown];
	if (drag != null) {
		const [moved] = ordered.splice(drag.from, 1);
		if (moved != null) {
			ordered.splice(drag.to, 0, moved);
		}
	}

	return (
		<div className="flex flex-col">
			{unknown.length > 0 ? (
				<p
					role="note"
					className="text-muted flex items-start gap-1.5 px-1 pt-0.5 pb-1.5 text-xs leading-snug"
				>
					<TriangleAlertIcon className="text-accent size-icon-sm mt-px shrink-0" />
					<span>
						{unknown.length === 1 ? 'No property is named ' : 'No properties are named '}
						{unknown.map((name) => `“${name}”`).join(', ')}, so{' '}
						{unknown.length === 1 ? "it doesn't show" : "they don't show"}.
					</span>
				</p>
			) : null}
			<div className="flex items-center">
				<PopoverLabel className="flex-1">Shown</PopoverLabel>
				<Button variant="ghost" isDisabled={!shown.length} onClick={() => setColumns([])}>
					Hide all
				</Button>
			</div>
			{ordered.map((property, i) => (
				<PopoverControlRow
					key={property.name}
					render={<div />}
					className={cn('pl-1', drag?.to === i && 'bg-fill-hover')}
					control={
						<IconButton
							label={`Hide ${property.name}`}
							// size: an action in a popover's row
							size="small"
							onClick={() => setColumns(names.filter((n) => n !== property.name))}
						>
							<EyeIcon />
						</IconButton>
					}
				>
					<span
						aria-label={`Move ${property.name}`}
						className="text-faint flex cursor-grab touch-none items-center active:cursor-grabbing"
						onPointerDown={(e) => {
							e.currentTarget.setPointerCapture(e.pointerId);
							const step = e.currentTarget.parentElement?.getBoundingClientRect().height ?? 24;
							setDrag({ from: i, to: i, startY: e.clientY, step });
						}}
						onPointerMove={(e) => {
							if (drag != null) {
								const offset = Math.round((e.clientY - drag.startY) / drag.step);
								const to = Math.max(0, Math.min(shown.length - 1, drag.from + offset));
								if (to !== drag.to) {
									setDrag({ ...drag, to });
								}
							}
						}}
						onPointerUp={() => {
							if (drag != null && drag.to !== drag.from) {
								setColumns(ordered.map((p) => p.name));
							}
							setDrag(null);
						}}
						onPointerCancel={() => setDrag(null)}
					>
						<GripVerticalIcon className="size-icon-sm" />
					</span>
					<PropertyIcon property={property} />
					<span className="truncate">{property.name}</span>
				</PopoverControlRow>
			))}
			{hidden.length > 0 ? (
				<>
					<div className="mt-2 flex items-center">
						<PopoverLabel className="flex-1">Hidden</PopoverLabel>
						<Button variant="ghost" onClick={() => setColumns(properties.map((p) => p.name))}>
							Show all
						</Button>
					</div>
					{hidden.map((property) => (
						<PopoverControlRow
							key={property.name}
							render={<div />}
							className="pl-1"
							control={
								<IconButton
									label={`Show ${property.name}`}
									// size: an action in a popover's row
									size="small"
									onClick={() => setColumns([...names, property.name])}
								>
									<EyeOffIcon />
								</IconButton>
							}
						>
							<span className="w-3.5" />
							<PropertyIcon property={property} />
							<span className="text-muted truncate">{property.name}</span>
						</PopoverControlRow>
					))}
				</>
			) : null}
		</div>
	);
};
