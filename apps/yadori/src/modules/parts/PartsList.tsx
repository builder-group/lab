import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { HelpList } from '@/modules/canvas/Canvas';
import { formatMoney } from '@/modules/inspector/format';
import { QuestionMark } from '@/modules/inspector/Explain';
import { ControlButton, MenuList, Popover, TextField, type TMenuItem } from '@/modules/inspector/kit';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { useProjectCx } from '@/modules/project';
import { useShellCx } from '@/modules/shell';
import { AddField } from './AddField';
import { hasPriceGap, isFilterActive, STATUS_LABEL, STATUS_ORDER, type TGroupBy, type TPartColumn, type TPartFilter } from './parts-model';
import { StatusGlyph } from './PartThumb';
import { PartsTable } from './PartsTable';

/** The project's overview: the budget above, three plain words for group, filter and sort, then the table */
export const PartsList: React.FC = () => {
	const { partsList } = usePanels();
	const rows = useFeatureState(partsList.$rows);
	const project = useProjectCx();
	const filePath = useFeatureState(project.$filePath);

	// A line about what was just done means nothing on another project
	React.useEffect(() => {
		partsList.$hint.set(null);
		partsList.$selected.set(new Set());
	}, [partsList, filePath]);

	if (!rows.length) {
		return <EmptyList />;
	}

	return (
		<div
			className="relative flex h-full flex-col"
			data-testid="parts-list"
		>
			<BudgetStrip />
			<Toolbar />
			<PartsTable />
			<HelpList />
		</div>
	);
};

/** Opens the add panel beside what was pressed, and what's picked joins the list */
function useAddToList(): (event: React.MouseEvent<HTMLElement>) => void {
	const { canvas } = usePanels();
	return React.useCallback(
		(event) => {
			const box = event.currentTarget.getBoundingClientRect();
			canvas.addToList({ x: box.left - 14, y: box.bottom + 32 });
		},
		[canvas]
	);
}

/** What's honest to say about an empty list, with the name field ready */
const EmptyList: React.FC = () => {
	const { partsList } = usePanels();
	const shell = useShellCx();
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const addToList = useAddToList();
	const canvasId = document.canvases[0]?.id;

	return (
		<div
			className="flex h-full flex-col justify-center px-[12%]"
			data-testid="parts-list-empty"
		>
			<h1 className="text-display text-ink font-semibold tracking-[var(--tracking-display)]">Nothing on the list yet.</h1>
			<div className="mt-6 flex max-w-[520px] items-center gap-2">
				<AddField
					className="bg-control border-line-strong focus-within:border-accent-strong h-[34px] flex-1 rounded-md border px-1"
					hasAutoFocus
					onAdded={() => {
						// The table replaces this field, and the next name goes in its field
						partsList.focusAddWhenTableOpens();
					}}
					onLeave={() => undefined}
					partsList={partsList}
					status="needed"
					category={null}
				/>
				<ControlButton onClick={addToList}>Add a part</ControlButton>
			</div>
			<p className="text-body text-ink-2 mt-4">
				Or{' '}
				<button
					className="text-ink underline underline-offset-2"
					onClick={() => {
						if (canvasId != null) {
							shell.showCanvas(canvasId);
						}
					}}
					type="button"
				>
					drag parts onto a canvas
				</button>
				. They join this list as you place them.
			</p>
		</div>
	);
};

// MARK: - Budget

const BudgetStrip: React.FC = () => {
	const { partsList } = usePanels();
	const project = useProjectCx();
	const analysis = useFeatureState(project.$analysis);
	const rows = useFeatureState(partsList.$rows);

	const budget = analysis?.budget;
	if (budget == null) {
		return null;
	}

	const totals = budget.totals.filter((total) => total.known !== 0 || total.bought !== 0);
	const bought = totals.filter((total) => total.bought !== 0);
	const missing = rows.filter(hasPriceGap).length;
	const paidUnknown = rows.filter((row) => row.gaps.includes('bought-without-price')).length;
	const quantityUnknown = rows.filter((row) => row.gaps.includes('unknown-quantity')).length;
	const undecided = analysis?.materials.undecided.runIds.length ?? 0;

	return (
		<div
			className="border-line shrink-0 border-b px-4 py-3"
			data-testid="budget"
		>
			{/* A narrow table keeps what matters most: what doesn't fit wraps out of sight */}
			<div className="flex h-[52px] flex-wrap items-end gap-x-8 overflow-hidden">
			<div>
				<div className="flex items-center gap-2">
					<span
						className="mono-tabular text-value text-ink font-medium tracking-[var(--tracking-value)] whitespace-nowrap"
						data-testid="budget-known"
					>
						{totals.length > 0 ? formatMoney(totals[0]?.known ?? 0, totals[0]?.currency ?? 'EUR') : '–'}
					</span>
					{totals.slice(1).map((total) => (
						<span
							className="mono-tabular text-title text-ink font-medium whitespace-nowrap"
							key={total.currency}
						>
							+ {formatMoney(total.known, total.currency)}
						</span>
					))}
					<QuestionMark
						explanation={{
							summary: budget.isComplete
								? 'This adds what was paid where that is known, and the list price otherwise. Each currency adds up by itself.'
								: "This adds what was paid where that is known, and the list price otherwise. Lines with no price aren't in it, so the real cost is higher. Each currency adds up by itself."
						}}
						label="How the total adds up"
					/>
				</div>
				<div className="text-ui text-ink-2">{budget.isComplete ? 'total' : 'known so far'}</div>
			</div>
			{bought.length > 0 ? (
				<Stat
					caption="bought"
					value={bought.map((total) => formatMoney(total.bought, total.currency)).join(' + ')}
				/>
			) : null}
			{missing > 0 ? (
				<Stat
					caption={missing === 1 ? 'has no price yet' : 'have no price yet'}
					onClick={() => {
						partsList.setFilter({ isMissingPrice: true });
					}}
					testId="budget-missing"
					value={String(missing)}
				/>
			) : null}
			{paidUnknown > 0 ? (
				<Stat
					caption="bought, paid not entered"
					onClick={() => {
						partsList.setFilter({ statuses: ['bought'] });
					}}
					value={String(paidUnknown)}
				/>
			) : null}
			{quantityUnknown > 0 ? (
				<Stat
					caption={quantityUnknown === 1 ? 'quantity unknown' : 'quantities unknown'}
					value={String(quantityUnknown)}
				/>
			) : null}
			{undecided > 0 ? (
				<Stat
					caption={undecided === 1 ? 'connection has no material' : 'connections have no material'}
					value={String(undecided)}
				/>
			) : null}
			</div>
		</div>
	);
};

const Stat: React.FC<{ value: string; caption: string; onClick?: () => void; testId?: string }> = (props) => {
	const { value, caption, onClick, testId } = props;
	const content = (
		<>
			<div className="mono-tabular text-title text-ink whitespace-nowrap">{value}</div>
			<div className="text-ui text-ink-2 whitespace-nowrap">{caption}</div>
		</>
	);

	return onClick != null ? (
		<button
			className="hover:bg-hover -mx-1.5 rounded-sm px-1.5 text-left"
			data-testid={testId}
			onClick={onClick}
			title="Show these lines"
			type="button"
		>
			{content}
		</button>
	) : (
		<div data-testid={testId}>{content}</div>
	);
};

// MARK: - Toolbar

const GROUP_LABEL: Record<TGroupBy, string> = { none: 'None', category: 'Category', status: 'Status', canvas: 'Canvas' };
const SORT_LABEL: Record<TPartColumn, string> = { name: 'Name', status: 'Status', quantity: 'Quantity', each: 'Each', total: 'Total', placed: 'Placed' };

const Toolbar: React.FC = () => {
	const { partsList } = usePanels();
	const group = useFeatureState(partsList.$group);
	const sort = useFeatureState(partsList.$sort);
	const filter = useFeatureState(partsList.$filter);
	const wantsFilterFocus = useFeatureState(partsList.$wantsFilterFocus);
	const addToList = useAddToList();

	const [openMenu, setOpenMenu] = React.useState<'group' | 'filter' | 'sort' | null>(null);
	const groupRef = React.useRef<HTMLButtonElement>(null);
	const filterRef = React.useRef<HTMLButtonElement>(null);
	const sortRef = React.useRef<HTMLButtonElement>(null);

	const lastFocusRequestRef = React.useRef(wantsFilterFocus);
	React.useEffect(() => {
		if (wantsFilterFocus !== lastFocusRequestRef.current) {
			lastFocusRequestRef.current = wantsFilterFocus;
			setOpenMenu('filter');
		}
	}, [wantsFilterFocus]);

	const wantsGroupMenu = useFeatureState(partsList.$wantsGroupMenu);
	const lastGroupRequestRef = React.useRef(wantsGroupMenu);
	React.useEffect(() => {
		if (wantsGroupMenu !== lastGroupRequestRef.current) {
			lastGroupRequestRef.current = wantsGroupMenu;
			setOpenMenu('group');
		}
	}, [wantsGroupMenu]);

	const wantsSortMenu = useFeatureState(partsList.$wantsSortMenu);
	const lastSortRequestRef = React.useRef(wantsSortMenu);
	React.useEffect(() => {
		if (wantsSortMenu !== lastSortRequestRef.current) {
			lastSortRequestRef.current = wantsSortMenu;
			setOpenMenu('sort');
		}
	}, [wantsSortMenu]);
	const line = useFeatureState(partsList.$line);

	const closeMenu = (): void => {
		setOpenMenu(null);
	};

	return (
		<div className="border-line flex h-[36px] shrink-0 items-center gap-1 border-b px-2.5">
			<ToolbarWord
				isOpen={openMenu === 'group'}
				label="Group"
				onClick={() => {
					setOpenMenu(openMenu === 'group' ? null : 'group');
				}}
				ref={groupRef}
				testId="group-button"
				value={group !== 'none' ? GROUP_LABEL[group] : null}
			/>
			<ToolbarWord
				isOpen={openMenu === 'filter'}
				label="Filter"
				onClick={() => {
					setOpenMenu(openMenu === 'filter' ? null : 'filter');
				}}
				ref={filterRef}
				testId="filter-button"
				value={null}
			/>
			<ToolbarWord
				isOpen={openMenu === 'sort'}
				label="Sort"
				onClick={() => {
					setOpenMenu(openMenu === 'sort' ? null : 'sort');
				}}
				ref={sortRef}
				testId="sort-button"
				value={sort != null ? `${SORT_LABEL[sort.column]} ${sort.isDescending ? '↓' : '↑'}` : null}
			/>
			<FilterChips filter={filter} />
			<div className="text-ui text-ink-2 ml-2 min-w-0 flex-1 truncate" data-testid="table-hint" role="status">
				{line}
			</div>
			<ControlButton onClick={addToList}>Add a part</ControlButton>

			{openMenu === 'group' ? (
				<Popover
					anchorRef={groupRef}
					label="Group by"
					onClose={closeMenu}
					width={160}
				>
					<MenuList
						items={(Object.keys(GROUP_LABEL) as TGroupBy[]).map((id): TMenuItem<TGroupBy> => ({ id, label: GROUP_LABEL[id] }))}
						label="Group by"
						onPick={(id) => {
							partsList.setGroup(id);
							closeMenu();
						}}
						selected={group}
					/>
				</Popover>
			) : null}
			{openMenu === 'sort' ? (
				<Popover
					anchorRef={sortRef}
					label="Sort by"
					onClose={closeMenu}
					width={180}
				>
					<MenuList
						items={(Object.keys(SORT_LABEL) as TPartColumn[]).map((id): TMenuItem<TPartColumn> => ({ id, label: SORT_LABEL[id], glyph: sort?.column === id ? <span className="mono-tabular text-ink-2 w-3">{sort.isDescending ? '↓' : '↑'}</span> : <span className="w-3" /> }))}
						label="Sort by"
						onPick={(id) => {
							partsList.cycleSort(id);
						}}
						selected={sort?.column ?? null}
					/>
				</Popover>
			) : null}
			{openMenu === 'filter' ? (
				<Popover
					anchorRef={filterRef}
					label="Filter"
					onClose={closeMenu}
					width={240}
				>
					<FilterForm onDone={closeMenu} />
				</Popover>
			) : null}
		</div>
	);
};

const ToolbarWord: React.FC<TToolbarWordProps> = (props) => {
	const { label, value, isOpen, onClick, ref, testId } = props;

	return (
		<button
			aria-expanded={isOpen}
			className={cn('text-ui text-ink-2 hover:bg-hover active:bg-press flex h-[24px] items-center gap-1 rounded-sm px-1.5', isOpen && 'bg-hover')}
			data-testid={testId}
			onClick={onClick}
			ref={ref}
			type="button"
		>
			{label}
			{value != null ? <span className="text-ink font-medium">{value}</span> : null}
		</button>
	);
};

interface TToolbarWordProps {
	label: string;
	value: string | null;
	isOpen: boolean;
	onClick: () => void;
	ref: React.Ref<HTMLButtonElement>;
	testId: string;
}

/** What is filtering now, each one removable. Nothing shows when nothing filters. */
const FilterChips: React.FC<{ filter: TPartFilter }> = (props) => {
	const { filter } = props;
	const { partsList } = usePanels();

	if (!isFilterActive(filter)) {
		return null;
	}
	const chips: { key: string; label: string; clear: () => void }[] = [];
	if (filter.text.trim() !== '') {
		chips.push({
			key: 'text',
			label: `“${filter.text.trim()}”`,
			clear: () => {
				partsList.setFilter({ text: '' });
			}
		});
	}
	for (const status of filter.statuses) {
		chips.push({
			key: status,
			label: STATUS_LABEL[status],
			clear: () => {
				partsList.setFilter({ statuses: filter.statuses.filter((other) => other !== status) });
			}
		});
	}
	if (filter.placed != null) {
		chips.push({
			key: 'placed',
			label: PLACED_FILTER_LABEL[filter.placed],
			clear: () => {
				partsList.setFilter({ placed: null });
			}
		});
	}
	if (filter.isMissingPrice) {
		chips.push({
			key: 'price',
			label: 'No price',
			clear: () => {
				partsList.setFilter({ isMissingPrice: false });
			}
		});
	}

	return (
		<div
			className="ml-1 flex min-w-0 items-center gap-1 overflow-hidden"
			data-testid="filter-chips"
		>
			{chips.map((chip) => (
				<button
					className="bg-track text-ui text-ink hover:bg-press flex h-[22px] shrink-0 items-center gap-1 rounded-sm px-1.5"
					key={chip.key}
					onClick={chip.clear}
					title="Remove this filter"
					type="button"
				>
					{chip.label}
					<span
						aria-hidden
						className="text-ink-2"
					>
						×
					</span>
				</button>
			))}
		</div>
	);
};

const PLACED_FILTER_LABEL: Record<NonNullable<TPartFilter['placed']>, string> = { 'not-placed': 'Not placed', 'on-canvas': 'Placed', 'list-only': 'List only' };

const FilterForm: React.FC<{ onDone: () => void }> = (props) => {
	const { onDone } = props;
	const { partsList } = usePanels();
	const filter = useFeatureState(partsList.$filter);
	const ref = React.useRef<HTMLInputElement>(null);

	React.useEffect(() => {
		ref.current?.focus();
		ref.current?.select();
	}, []);

	return (
		<div
			className="flex flex-col gap-2.5 p-2.5"
			data-testid="filter-form"
		>
			<TextField
				onChange={(event) => {
					partsList.setFilter({ text: event.target.value });
				}}
				onKeyDown={(event) => {
					if (event.key === 'Enter') {
						event.preventDefault();
						onDone();
					}
				}}
				placeholder="Name, brand or category"
				ref={ref}
				value={filter.text}
			/>
			<div className="flex flex-col gap-0.5">
				{STATUS_ORDER.map((status) => (
					<ToggleRow
						glyph={<StatusGlyph status={status} />}
						isOn={filter.statuses.includes(status)}
						key={status}
						label={STATUS_LABEL[status]}
						onToggle={() => {
							partsList.setFilter({ statuses: filter.statuses.includes(status) ? filter.statuses.filter((other) => other !== status) : [...filter.statuses, status] });
						}}
					/>
				))}
			</div>
			<div className="border-line flex flex-col gap-0.5 border-t pt-2">
				{(Object.keys(PLACED_FILTER_LABEL) as NonNullable<TPartFilter['placed']>[]).map((placed) => (
					<ToggleRow
						isOn={filter.placed === placed}
						key={placed}
						label={PLACED_FILTER_LABEL[placed]}
						onToggle={() => {
							partsList.setFilter({ placed: filter.placed === placed ? null : placed });
						}}
					/>
				))}
				<ToggleRow
					isOn={filter.isMissingPrice}
					label="No price"
					onToggle={() => {
						partsList.setFilter({ isMissingPrice: !filter.isMissingPrice });
					}}
				/>
			</div>
		</div>
	);
};

const ToggleRow: React.FC<{ label: string; glyph?: React.ReactNode; isOn: boolean; onToggle: () => void }> = (props) => {
	const { label, glyph, isOn, onToggle } = props;

	return (
		<button
			aria-pressed={isOn}
			className="text-ui text-ink hover:bg-hover flex h-[24px] items-center gap-2 rounded-sm px-1.5 text-left"
			onClick={onToggle}
			type="button"
		>
			{glyph}
			<span className="flex-1">{label}</span>
			{isOn ? (
				<span
					aria-hidden
					className="text-accent-strong"
				>
					✓
				</span>
			) : null}
		</button>
	);
};
