import React from 'react';
import {
	ArrowDownUpIcon,
	Button,
	buttonVariants,
	CheckIcon,
	ChevronDownIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	CopyIcon,
	EyeIcon,
	EyeOffIcon,
	GripVerticalIcon,
	IconButton,
	ImageIcon,
	LayoutGridIcon,
	ListFilterIcon,
	ListIcon,
	Menu,
	MenuContent,
	MenuGroup,
	MenuItem,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuSubContent,
	MenuSubmenu,
	MenuSubTrigger,
	MenuTrigger,
	PencilIcon,
	PlusIcon,
	Popover,
	PopoverContent,
	PopoverLabel,
	PopoverTrigger,
	Rows3Icon,
	SearchIcon,
	Select,
	Settings2Icon,
	SlidersHorizontalIcon,
	SquareKanbanIcon,
	Switch,
	Table2Icon,
	Trash2Icon,
	TriangleAlertIcon,
	XIcon
} from '@/components';
import type { CardSize, GroupSort } from '@/environment';
import { cn } from '@/lib';
import { OPEN_MODES, type TOpenPagesIn } from '../workspace';
import {
	DEFAULT_VIEW,
	GROUP_TYPES,
	hidesEmptyGroups,
	layoutView,
	shownProperties,
	type TProperty,
	type TPropertyType,
	type TView,
	type TViewType
} from './database';
import { ChipRow, FilterSortButtons, hasRules, RulePicker, type TChipBar } from './FilterBar';
import { countRules } from './filters';
import type { TViews } from './PropertyMenu';
import { PropertyIcon } from './PropertyValue';

/**
 * View tabs on the left; the row count, Filter, Sort, Group and Properties for the shown view on the right,
 * like Notion. A database's page and a view embedded in a page share it, the embed `compact`, under its database's
 * name, with its controls shown while the pointer is over the view. Tabs that don't fit go into a "+N" menu. A
 * compact bar never runs past its column: as it narrows, like Notion's, Filter, Sort, Group and Properties fold into
 * one View settings menu while the count and a lone view's tab go. Narrower still, `trailing` is asked for its
 * narrow form, and the shown view's tab names the view, as in Notion's linked views in a narrow column.
 */
export const ViewBar: React.FC<TViewBarProps> = (props) => {
	const {
		views,
		properties,
		count,
		countLabel,
		chips,
		canEditViews = true,
		isCompact = false,
		trailing,
		search,
		onSearch
	} = props;
	const barRef = React.useRef<HTMLDivElement>(null);
	const width = useBoxWidth(barRef);
	// A database's own bar has its whole page: it drops the count first, then folds the controls in a narrow window,
	// such as beside a side peek, so the tabs and New never run under them
	const isFolded = width != null && width < (isCompact ? FULL_BAR : PAGE_FOLDED_BAR);
	const isCountShown = width == null || width >= FULL_BAR;
	const isNarrow = isCompact && width != null && width < NARROW_BAR;
	// A folded bar in a page drops what repeats: the count, and a lone view's tab, which names nothing the database's
	// name above doesn't. A narrow one shows the view's tab, which is what names it there.
	const hasTabs = isNarrow || !(isFolded && isCompact && views.views.length === 1);

	return (
		<>
			<div
				ref={barRef}
				className={cn(
					'border-base-content/13 flex min-w-0 items-center gap-1 border-b-[0.5px]',
					isCompact ? 'h-9' : 'h-10',
					// The narrowest columns clip what still doesn't fit, rather than run into the next column
					isNarrow && 'overflow-hidden'
				)}
			>
				{hasTabs ? (
					<ViewTabs views={views} properties={properties} canEdit={canEditViews} />
				) : (
					<span className="flex-1" />
				)}
				{/*
				 * Inside a page, a view's controls show on hover like Notion's, so a dashboard of views stays calm. The count
				 * leads them, so it never floats alone in the middle of the bar while they're hidden.
				 */}
				<div
					className={cn(
						'flex shrink-0 items-center gap-1',
						isCompact &&
							'opacity-0 transition-opacity duration-150 group-hover/embed:opacity-100 focus-within:opacity-100 has-[[data-popup-open]]:opacity-100'
					)}
				>
					{!isCountShown ? null : (
						<span
							aria-label={countLabel}
							className="text-subtle mr-1 shrink-0 text-xs whitespace-nowrap tabular-nums"
						>
							{count}
						</span>
					)}
					<ViewSearch search={search} onSearch={onSearch} />
					{isFolded ? (
						<ViewSettings views={views} properties={properties} chips={chips} />
					) : (
						<FullControls
							views={views}
							properties={properties}
							chips={chips}
							canEditViews={canEditViews}
						/>
					)}
					{trailing != null ? (
						<div className="ml-1 flex shrink-0 items-center gap-1">{trailing(isNarrow)}</div>
					) : null}
				</div>
			</div>
			<ChipRow views={views} properties={properties} chips={chips} />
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
		<div className="flex h-7 items-center gap-1 px-1">
			<SearchIcon className="text-faint size-(--icon-sm) shrink-0" />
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
				<IconButton label="Clear search" size="2xs" onClick={close}>
					<XIcon />
				</IconButton>
			) : null}
		</div>
	);
};

// Bar widths, in px, below which a compact bar folds its view controls into View settings, and then turns narrow
const FULL_BAR = 520;
// A database page's bar keeps its controls as icons down to this, below its count
const PAGE_FOLDED_BAR = 400;
const NARROW_BAR = 320;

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

/** Filter, Sort, Group and Properties as icons, for a bar with room for them */
const FullControls: React.FC<{
	views: TViews;
	properties: TProperty[];
	chips: TChipBar;
	canEditViews: boolean;
}> = (props) => {
	const { views, properties, chips, canEditViews } = props;
	const { view } = views;
	return (
		<>
			<FilterSortButtons views={views} properties={properties} chips={chips} />
			<Popover>
				<PopoverTrigger
					render={
						<IconButton
							label={view.groupBy != null ? `Grouped by ${view.groupBy.property}` : 'Group'}
							intent={view.groupBy != null ? 'primary' : 'neutral'}
						/>
					}
				>
					<Rows3Icon />
				</PopoverTrigger>
				<PopoverContent align="end" className="w-(--w-menu)">
					<GroupEditor views={views} properties={properties} />
				</PopoverContent>
			</Popover>
			<Popover>
				<PopoverTrigger
					render={
						<IconButton
							label="Properties"
							intent={view.columns != null && !canEditViews ? 'primary' : 'neutral'}
						/>
					}
				>
					<Settings2Icon />
				</PopoverTrigger>
				<PopoverContent align="end" className="w-(--w-menu)">
					<ColumnsEditor views={views} properties={properties} />
				</PopoverContent>
			</Popover>
		</>
	);
};

type TSettingsSection = 'menu' | 'layout' | 'filter' | 'sort' | 'group' | 'properties';

/**
 * Notion's View settings for a narrow view: one icon whose menu holds Layout, Filter, Sort, Group and Properties.
 * Filter and Sort show the chips once the view has some, else pick a property as their icons do; Layout, Group and
 * Properties open in place, with a way back.
 */
const ViewSettings: React.FC<{ views: TViews; properties: TProperty[]; chips: TChipBar }> = (
	props
) => {
	const { views, properties, chips } = props;
	const { view } = views;
	const [isOpen, setIsOpen] = React.useState(false);
	const [section, setSection] = React.useState<TSettingsSection>('menu');
	const filterCount = view.filters.length + countRules(view);
	const shownCount = shownProperties(view, properties).length;
	const isSet = filterCount > 0 || view.sorts.length > 0 || view.groupBy != null;
	const close = (): void => setIsOpen(false);
	const pickRules = (kind: 'filter' | 'sort'): void => {
		if (hasRules(view, kind)) {
			chips.setIsHidden(false);
			chips.setOpen(null);
			close();
		} else {
			setSection(kind);
		}
	};
	const layout = LAYOUTS.find((l) => l.type === (view.type ?? 'table')) ?? LAYOUTS[0];
	const rows: { section: TSettingsSection; icon: React.ReactNode; label: string; value: string }[] =
		[
			{
				section: 'layout',
				icon: <LayoutIcon view={view} />,
				label: 'Layout',
				value: layout?.label ?? ''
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
			{
				section: 'properties',
				icon: <Settings2Icon />,
				label: 'Properties',
				value: `${shownCount} shown`
			}
		];

	return (
		<Popover
			open={isOpen}
			onOpenChange={(next) => {
				setIsOpen(next);
				if (next) {
					setSection('menu');
				}
			}}
		>
			<PopoverTrigger
				render={<IconButton label="View settings" intent={isSet ? 'primary' : 'neutral'} />}
			>
				<SlidersHorizontalIcon />
			</PopoverTrigger>
			<PopoverContent align="end" className="flex w-(--w-menu) flex-col p-0">
				{section === 'menu' ? (
					<div role="menu" aria-label="View settings" className="flex flex-col p-1">
						{rows.map((row) => (
							<button
								key={row.section}
								type="button"
								role="menuitem"
								onClick={() =>
									row.section === 'filter' || row.section === 'sort'
										? pickRules(row.section)
										: setSection(row.section)
								}
								className="hover:bg-base-content/6 text-base-content flex h-8 items-center gap-2 rounded px-2 text-sm [&_svg]:size-(--icon-sm) [&>svg]:shrink-0"
							>
								<span className="text-faint flex">{row.icon}</span>
								<span className="flex-1 text-left">{row.label}</span>
								<span className="text-subtle truncate text-xs">{row.value}</span>
								<ChevronRightIcon className="text-faint" />
							</button>
						))}
					</div>
				) : (
					<>
						<button
							type="button"
							onClick={() => setSection('menu')}
							className="text-muted hover:text-base-content flex h-8 shrink-0 items-center gap-1 px-2 text-xs"
						>
							<ChevronLeftIcon className="size-(--icon-xs)" />
							View settings
						</button>
						{section === 'filter' || section === 'sort' ? (
							<RulePicker
								kind={section}
								views={views}
								properties={properties}
								chips={chips}
								onDone={close}
							/>
						) : section === 'layout' ? (
							<div role="menu" aria-label="Layout" className="flex flex-col p-1 pt-0">
								{LAYOUTS.map((choice) => (
									<button
										key={choice.type}
										type="button"
										role="menuitemradio"
										aria-checked={choice.type === layout?.type}
										onClick={() => {
											views.updateView((v) => withLayout(v, choice.type, properties));
											close();
										}}
										className="hover:bg-base-content/6 text-base-content flex h-8 items-center gap-2 rounded px-2 text-sm [&_svg]:size-(--icon-sm) [&>svg]:shrink-0"
									>
										<choice.icon className="text-faint" />
										<span className="flex-1 text-left">{choice.label}</span>
										{choice.type === layout?.type ? <CheckIcon className="text-faint" /> : null}
									</button>
								))}
							</div>
						) : (
							<div className="p-2 pt-0">
								{section === 'group' ? (
									<GroupEditor views={views} properties={properties} />
								) : (
									<ColumnsEditor views={views} properties={properties} />
								)}
							</div>
						)}
					</>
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
	/** Whether views can be added, renamed and deleted here; an embedded view only picks one */
	canEditViews?: boolean;
	/** A 36px bar for a view inside a page */
	isCompact?: boolean;
	/** After the view's settings, such as the New button, in its narrow form when the bar is narrow */
	trailing?: (isNarrow: boolean) => React.ReactNode;
	/** The words typed in the view's search, which filters the rows shown and isn't saved */
	search: string;
	onSearch: (search: string) => void;
}

// Tabs as ghost buttons, the shown one marked `data-selected`
const TAB = buttonVariants({ variant: 'ghost', size: 'sm' });

// In the order Notion offers them
const LAYOUTS: { type: TViewType; label: string; icon: React.FC<{ className?: string }> }[] = [
	{ type: 'table', label: 'Table', icon: Table2Icon },
	{ type: 'board', label: 'Board', icon: SquareKanbanIcon },
	{ type: 'list', label: 'List', icon: ListIcon },
	{ type: 'gallery', label: 'Gallery', icon: LayoutGridIcon }
];

/**
 * `view` in another layout. A board gets its columns' property written, the one it shows by default, like
 * Notion's new board.
 */
function withLayout(view: TView, type: TViewType, properties: TProperty[]): TView {
	const next: TView = { ...view, type: type === 'table' ? undefined : type };
	return type === 'board' ? layoutView(next, properties) : next;
}

/**
 * The shown view's layouts, which switch it, like the Layout part of Notion's view menu, and for a gallery its Card
 * preview and Card size
 */
const LayoutChoice: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
	const { views, properties } = props;
	const isGallery = views.view.type === 'gallery';
	return (
		<>
			<LayoutRadio views={views} properties={properties} />
			{isGallery ? <GallerySettings views={views} properties={properties} /> : null}
		</>
	);
};

// Notion's Card preview choices; a files property's name follows them
const PREVIEWS: { value: string; label: string }[] = [
	{ value: 'none', label: 'None' },
	{ value: 'cover', label: 'Page cover' },
	{ value: 'content', label: 'Page content' }
];

const SIZES: { value: CardSize; label: string }[] = [
	{ value: 'small', label: 'Small' },
	{ value: 'medium', label: 'Medium' },
	{ value: 'large', label: 'Large' }
];

/** A gallery's Card preview, from the page or a files property, and its Card size, as in Notion's Layout */
const GallerySettings: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
	const { views, properties } = props;
	const preview = views.view.preview ?? 'content';
	const size = views.view.cardSize ?? 'medium';
	const choices = [
		...PREVIEWS,
		...properties.filter((p) => p.type === 'files').map((p) => ({ value: p.name, label: p.name }))
	];
	return (
		<>
			<MenuSubmenu>
				<MenuSubTrigger value={choices.find((c) => c.value === preview)?.label ?? preview}>
					<ImageIcon />
					Card preview
				</MenuSubTrigger>
				<MenuSubContent>
					<MenuRadioGroup
						value={preview}
						onValueChange={(next: string) => views.updateView((v) => ({ ...v, preview: next }))}
					>
						{choices.map((choice) => (
							<MenuRadioItem key={choice.value} value={choice.value} closeOnClick>
								{choice.label}
							</MenuRadioItem>
						))}
					</MenuRadioGroup>
				</MenuSubContent>
			</MenuSubmenu>
			<MenuSubmenu>
				<MenuSubTrigger value={SIZES.find((s) => s.value === size)?.label}>
					<LayoutGridIcon />
					Card size
				</MenuSubTrigger>
				<MenuSubContent>
					<MenuRadioGroup
						value={size}
						onValueChange={(next: CardSize) =>
							views.updateView((v) => ({ ...v, cardSize: next === 'medium' ? null : next }))
						}
					>
						{SIZES.map((choice) => (
							<MenuRadioItem key={choice.value} value={choice.value} closeOnClick>
								{choice.label}
							</MenuRadioItem>
						))}
					</MenuRadioGroup>
				</MenuSubContent>
			</MenuSubmenu>
		</>
	);
};

const LayoutRadio: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
	const { views, properties } = props;
	return (
		<MenuGroup>
			<MenuLabel>Layout</MenuLabel>
			<MenuRadioGroup
				value={views.view.type ?? 'table'}
				onValueChange={(type: TViewType) =>
					views.updateView((v) => withLayout(v, type, properties))
				}
			>
				{LAYOUTS.map((layout) => (
					<MenuRadioItem key={layout.type} value={layout.type} closeOnClick>
						<layout.icon />
						{layout.label}
					</MenuRadioItem>
				))}
			</MenuRadioGroup>
		</MenuGroup>
	);
};

const LayoutIcon: React.FC<{ view: TView }> = (props) => {
	const Icon = LAYOUTS.find((l) => l.type === (props.view.type ?? 'table'))?.icon ?? Table2Icon;
	return <Icon />;
};

// The "+N" button's width and the gap between tabs, for fitting them
const MORE_WIDTH = 44;
const TAB_GAP = 2;

const ViewTabs: React.FC<{ views: TViews; properties: TProperty[]; canEdit: boolean }> = (
	props
) => {
	const { views, properties, canEdit } = props;
	const [renaming, setRenaming] = React.useState<number | null>(null);
	const rowRef = React.useRef<HTMLDivElement>(null);
	const measureRef = React.useRef<HTMLDivElement>(null);
	const [fitCount, setFitCount] = React.useState(views.views.length);
	const names = views.views.map((v) => v.name).join('\u0000');

	// Fits as many tabs as the row has room for, measured from an unseen copy of them
	React.useLayoutEffect(() => {
		const row = rowRef.current;
		const measure = measureRef.current;
		if (row == null || measure == null) {
			return;
		}
		const update = (): void => {
			const widths = Array.from(measure.children, (child) => (child as HTMLElement).offsetWidth);
			const available = row.clientWidth - (canEdit ? 24 + TAB_GAP : 0);
			let used = 0;
			let count = 0;
			for (const width of widths) {
				const isLast = count === widths.length - 1;
				if (used + width + (isLast ? 0 : MORE_WIDTH + TAB_GAP) > available) {
					break;
				}
				used += width + TAB_GAP;
				count++;
			}
			// Too narrow for a tab and "+N" beside it: the shown tab alone, its menu listing the others
			setFitCount(count === 0 && widths.length > 1 ? 0 : Math.max(1, count));
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(row);
		return () => observer.disconnect();
	}, [names, canEdit]);

	// The shown view always has a tab: it takes the last place that fits
	const indexes = views.views.map((_view, i) => i);
	const isFolded = fitCount === 0;
	const shown = isFolded
		? [views.activeIndex]
		: views.activeIndex < fitCount
			? indexes.slice(0, fitCount)
			: [...indexes.slice(0, fitCount - 1), views.activeIndex];
	const hidden = isFolded ? [] : indexes.filter((i) => !shown.includes(i));
	const otherViews = isFolded ? <OtherViews views={views} /> : null;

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
						<span key={view.name} className={TAB}>
							<LayoutIcon view={view} />
							{view.name}
							{i === views.activeIndex ? <ChevronDownIcon className="size-(--icon-xs)" /> : null}
						</span>
					);
				})}
			</div>
			{shown.map((i) => {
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
								setRenaming(null);
							}}
							onKeyDown={(e) => {
								// Escape keeps the typed name too, as every inline field does
								if (e.key === 'Enter' || e.key === 'Escape') {
									e.currentTarget.blur();
								}
							}}
							data-selected=""
							className={cn(TAB, 'w-32')}
						/>
					);
				}
				if (isActive && !canEdit) {
					// An embedded view switches only its layout, which its block keeps
					return (
						<Menu key={view.name}>
							<MenuTrigger data-selected="" className={cn(TAB, 'min-w-0')}>
								<LayoutIcon view={view} />
								{/* Clipped like Notion's in a narrow column, never folded to a letter and dots */}
								<span className="min-w-0 overflow-hidden whitespace-nowrap">{view.name}</span>
								<ChevronDownIcon className="text-faint size-(--icon-xs)" />
							</MenuTrigger>
							<MenuContent>
								{otherViews}
								<LayoutChoice views={views} properties={properties} />
							</MenuContent>
						</Menu>
					);
				}
				if (!isActive) {
					return (
						<button
							key={view.name}
							type="button"
							data-selected={isActive ? '' : undefined}
							aria-pressed={isActive}
							onClick={() => views.select(view.name)}
							className={cn(TAB, 'min-w-0')}
						>
							<LayoutIcon view={view} />
							<span className="truncate">{view.name}</span>
						</button>
					);
				}
				// The shown view opens its menu, like Notion
				return (
					<Menu key={view.name}>
						<MenuTrigger data-selected="" className={cn(TAB, 'min-w-0')}>
							<LayoutIcon view={view} />
							<span className="truncate">{view.name}</span>
							<ChevronDownIcon className="text-faint size-(--icon-xs)" />
						</MenuTrigger>
						<MenuContent>
							{otherViews}
							<LayoutChoice views={views} properties={properties} />
							<MenuSeparator />
							<MenuGroup>
								<MenuLabel>Open pages in</MenuLabel>
								<MenuRadioGroup
									value={views.view.open ?? 'side_peek'}
									onValueChange={(open: TOpenPagesIn) => views.updateView((v) => ({ ...v, open }))}
								>
									{OPEN_MODES.map((mode) => (
										<MenuRadioItem key={mode.mode} value={mode.mode} closeOnClick>
											<mode.icon />
											{mode.label}
										</MenuRadioItem>
									))}
								</MenuRadioGroup>
							</MenuGroup>
							<MenuSeparator />
							<MenuItem onClick={() => setRenaming(views.activeIndex)}>
								<PencilIcon />
								Rename
							</MenuItem>
							<MenuItem
								onClick={() => views.addView({ ...views.view, name: `${views.view.name} copy` })}
							>
								<CopyIcon />
								Duplicate
							</MenuItem>
							<MenuSeparator />
							<MenuItem
								intent="error"
								disabled={views.views.length <= 1}
								onClick={() => views.removeView(views.activeIndex)}
							>
								<Trash2Icon />
								Delete view
							</MenuItem>
						</MenuContent>
					</Menu>
				);
			})}
			{hidden.length > 0 ? (
				<Menu>
					<MenuTrigger
						aria-label={`${hidden.length} more views`}
						className={cn(TAB, 'text-subtle shrink-0')}
					>
						+{hidden.length}
						<ChevronDownIcon className="text-faint size-(--icon-xs)" />
					</MenuTrigger>
					<MenuContent>
						{hidden.map((i) => {
							const view = views.views[i];
							if (view == null) {
								return null;
							}
							return (
								<MenuItem key={view.name} onClick={() => views.select(view.name)}>
									<LayoutIcon view={view} />
									{view.name}
								</MenuItem>
							);
						})}
					</MenuContent>
				</Menu>
			) : null}
			{canEdit ? (
				// Like Notion's "+", which asks for the layout first and names the view after it
				<Menu>
					<MenuTrigger render={<IconButton label="Add a view" size="xs" className="shrink-0" />}>
						<PlusIcon />
					</MenuTrigger>
					<MenuContent>
						<MenuGroup>
							<MenuLabel>Add a view</MenuLabel>
							{LAYOUTS.map((layout) => (
								<MenuItem
									key={layout.type}
									onClick={() => {
										views.addView(
											withLayout({ ...DEFAULT_VIEW, name: layout.label }, layout.type, properties)
										);
										setRenaming(views.views.length);
									}}
								>
									<layout.icon />
									{layout.label}
								</MenuItem>
							))}
						</MenuGroup>
					</MenuContent>
				</Menu>
			) : null}
		</div>
	);
};

/** The views without a tab of their own, first in the shown tab's menu while the row has room for that tab only */
const OtherViews: React.FC<{ views: TViews }> = (props) => {
	const { views } = props;
	return (
		<>
			<MenuGroup>
				<MenuLabel>Views</MenuLabel>
				{views.views.map((view, i) =>
					i === views.activeIndex ? null : (
						<MenuItem key={view.name} onClick={() => views.select(view.name)}>
							<LayoutIcon view={view} />
							{view.name}
						</MenuItem>
					)
				)}
			</MenuGroup>
			<MenuSeparator />
		</>
	);
};

const NO_GROUP = '\u0000none';

/** Group rows by a select, status, multi-select, relation or checkbox, in option order */
export const GroupEditor: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
	const { views, properties } = props;
	const { groupBy } = views.view;
	const options = properties.filter((p) => GROUP_TYPES.has(p.type));
	// A board's columns are its groups, so it always groups by something
	const isBoard = views.view.type === 'board';
	const isCheckbox = properties.find((p) => p.name === groupBy?.property)?.type === 'checkbox';
	return (
		<div className="flex flex-col gap-1">
			<div className="flex items-center gap-2">
				<span className="text-subtle w-20 shrink-0 px-1 text-xs">Group by</span>
				<Select
					value={groupBy?.property ?? NO_GROUP}
					label="Group by"
					options={[
						...(isBoard ? [] : [{ value: NO_GROUP, label: 'None' }]),
						...options.map((p) => ({ value: p.name, label: p.name }))
					]}
					onValueChange={(name) =>
						views.updateView((v) => {
							if (name === NO_GROUP) {
								const { groupBy: _removed, ...rest } = v;
								return rest;
							}
							return {
								...v,
								groupBy: { property: name, hideEmpty: v.groupBy?.hideEmpty ?? hidesEmptyGroups(v) }
							};
						})
					}
					className="min-w-0 flex-1"
				/>
			</div>
			<div className="flex items-center gap-2">
				<span className="text-subtle w-20 shrink-0 px-1 text-xs">Sort</span>
				<Select
					value={groupBy?.sort ?? 'manual'}
					label="Sort groups"
					disabled={groupBy == null}
					options={groupSorts(properties.find((p) => p.name === groupBy?.property)?.type)}
					onValueChange={(sort) =>
						views.updateView((v) =>
							v.groupBy == null ? v : { ...v, groupBy: { ...v.groupBy, sort } }
						)
					}
					className="min-w-0 flex-1"
				/>
			</div>
			<label
				className={cn(
					'text-base-content flex h-7 items-center gap-2 px-1 text-sm',
					groupBy == null && 'opacity-55'
				)}
			>
				<span className="flex-1">Hide empty groups</span>
				<Switch
					checked={groupBy?.hideEmpty ?? false}
					disabled={groupBy == null}
					onCheckedChange={(hideEmpty) =>
						views.updateView((v) =>
							v.groupBy == null ? v : { ...v, groupBy: { ...v.groupBy, hideEmpty } }
						)
					}
				/>
			</label>
			{isBoard ? (
				<label
					className={cn(
						'text-base-content flex h-7 items-center gap-2 px-1 text-sm',
						groupBy == null && 'opacity-55'
					)}
				>
					<span className="flex-1">Color columns</span>
					<Switch
						checked={groupBy?.colors !== false}
						disabled={groupBy == null}
						onCheckedChange={(colors) =>
							views.updateView((v) =>
								v.groupBy == null
									? v
									: { ...v, groupBy: { ...v.groupBy, colors: colors ? null : false } }
							)
						}
					/>
				</label>
			) : null}
			{/* A board leaves out its column without a value while it is empty, unless this keeps it */}
			{isBoard && groupBy != null && !isCheckbox ? (
				<label
					className={cn(
						'text-base-content flex h-7 items-center gap-2 px-1 text-sm',
						groupBy.hideEmpty && 'opacity-55'
					)}
				>
					<span className="flex-1">Show “No {groupBy.property}” when empty</span>
					<Switch
						checked={groupBy.showNoValue === true && !groupBy.hideEmpty}
						disabled={groupBy.hideEmpty}
						onCheckedChange={(isShown) =>
							views.updateView((v) =>
								v.groupBy == null
									? v
									: { ...v, groupBy: { ...v.groupBy, showNoValue: isShown ? true : null } }
							)
						}
					/>
				</label>
			) : null}
		</div>
	);
};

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

const ROW_HEIGHT = 28;

/**
 * Which properties the view shows and in what order, like Notion's Properties menu. Shown ones are dragged by
 * their handle to reorder.
 */
export const ColumnsEditor: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
	const { views, properties } = props;
	const shown = shownProperties(views.view, properties);
	const hidden = properties.filter((p) => !shown.includes(p));
	const [drag, setDrag] = React.useState<{ from: number; to: number; startY: number } | null>(null);
	const setColumns = (columns: string[]): void => views.updateView((v) => ({ ...v, columns }));
	const names = shown.map((p) => p.name);
	// Columns naming no property, such as after a rename outside Kioku; the title shows anyway
	const unknown = (views.view.columns ?? []).filter(
		(name) => name !== 'Name' && !properties.some((p) => p.name === name)
	);

	const ordered = [...shown];
	if (drag != null) {
		const [moved] = ordered.splice(drag.from, 1);
		if (moved != null) {
			ordered.splice(drag.to, 0, moved);
		}
	}

	const row = 'text-base-content flex h-7 items-center gap-2 rounded px-1 text-sm';
	return (
		<div className="flex flex-col">
			{unknown.length > 0 ? (
				<p
					role="note"
					className="text-muted flex items-start gap-1.5 px-1 pt-0.5 pb-1.5 text-xs leading-snug"
				>
					<TriangleAlertIcon className="text-accent mt-px size-(--icon-sm) shrink-0" />
					<span>
						{unknown.length === 1 ? 'No property is named ' : 'No properties are named '}
						{unknown.map((name) => `“${name}”`).join(', ')}, so{' '}
						{unknown.length === 1 ? "it doesn't show" : "they don't show"}.
					</span>
				</p>
			) : null}
			<div className="flex items-center">
				<PopoverLabel className="flex-1">Shown</PopoverLabel>
				<Button variant="ghost" size="xs" disabled={!shown.length} onClick={() => setColumns([])}>
					Hide all
				</Button>
			</div>
			{ordered.map((property, i) => (
				<div
					key={property.name}
					className={cn(row, drag?.to === i && 'bg-base-content/6')}
					style={{ height: ROW_HEIGHT }}
				>
					<span
						aria-label={`Move ${property.name}`}
						className="text-faint flex cursor-grab touch-none items-center active:cursor-grabbing"
						onPointerDown={(e) => {
							e.currentTarget.setPointerCapture(e.pointerId);
							setDrag({ from: i, to: i, startY: e.clientY });
						}}
						onPointerMove={(e) => {
							if (drag != null) {
								const offset = Math.round((e.clientY - drag.startY) / ROW_HEIGHT);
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
						<GripVerticalIcon className="size-(--icon-sm)" />
					</span>
					<PropertyIcon property={property} />
					<span className="flex-1 truncate">{property.name}</span>
					<IconButton
						label={`Hide ${property.name}`}
						size="2xs"
						onClick={() => setColumns(names.filter((n) => n !== property.name))}
					>
						<EyeIcon />
					</IconButton>
				</div>
			))}
			{hidden.length > 0 ? (
				<>
					<div className="mt-2 flex items-center">
						<PopoverLabel className="flex-1">Hidden</PopoverLabel>
						<Button
							variant="ghost"
							size="xs"
							onClick={() => setColumns(properties.map((p) => p.name))}
						>
							Show all
						</Button>
					</div>
					{hidden.map((property) => (
						<div key={property.name} className={row}>
							<span className="w-3.5" />
							<PropertyIcon property={property} />
							<span className="text-muted flex-1 truncate">{property.name}</span>
							<IconButton
								label={`Show ${property.name}`}
								size="2xs"
								onClick={() => setColumns([...names, property.name])}
							>
								<EyeOffIcon />
							</IconButton>
						</div>
					))}
				</>
			) : null}
		</div>
	);
};
