import React from 'react';
import { Button, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import type { PartRole, PinnedPart } from '../plan';
import type { Design } from './design';
import {
	brandName,
	byComponent,
	COLUMNS,
	componentName,
	datasheetOf,
	figureOf,
	FIT_NAMES,
	FIT_ORDER,
	FIT_SORT,
	isCombo,
	matchesSearch,
	needOf,
	nextSort,
	rightSized,
	ROLE_UNITS,
	roleName,
	sortEntries,
	type Cell,
	type Fit,
	type FittedPart,
	type Need,
	type PartEntries,
	type PartEntry,
	type PartsCatalogue,
	type SortOrder
} from './parts';

const rowKey = (part: { componentId: string; modelId: string }): string => `${part.componentId}:${part.modelId}`;

/** Which part a combo unit makes unnecessary. */
const COMBO_ROLE: Partial<Record<PartRole, PartRole>> = { dcdc: 'mppt', inverter: 'acdc' };
const NAME_WIDTH = 'minmax(12rem,1fr)';
const BRAND_WIDTH = '6rem';
const FIT_WIDTH = '5.5rem';

function Gauge(props: { figure: number; need: number | null; max: number; meets: boolean }) {
	const { figure, need, max, meets } = props;
	const percent = (value: number): number => Math.max(0, Math.min(100, (value / max) * 100));
	const filled = need === null ? figure : Math.min(figure, need);
	return (
		<span aria-hidden className="bg-muted relative block h-1.5 w-full overflow-hidden rounded-full">
			{meets ? (
				<>
					<span className="bg-primary absolute inset-y-0 left-0" style={{ width: `${percent(filled)}%` }} />
					{need !== null && figure > need ? <span className="bg-primary/40 absolute inset-y-0" style={{ left: `${percent(need)}%`, width: `${percent(figure) - percent(need)}%` }} /> : null}
				</>
			) : (
				<>
					<span className="bg-muted-foreground absolute inset-y-0 left-0" style={{ width: `${percent(figure)}%` }} />
					{need !== null ? <span className="bg-destructive/40 absolute inset-y-0" style={{ left: `${percent(figure)}%`, width: `${percent(need) - percent(figure)}%` }} /> : null}
				</>
			)}
			{need !== null ? <span className="bg-foreground absolute inset-y-0 w-0.5" style={{ left: `calc(${percent(need)}% - 1px)` }} /> : null}
		</span>
	);
}

function PartPicture(props: { entry: PartEntry; catalogue: PartsCatalogue; large?: boolean }) {
	const { entry, catalogue, large = false } = props;
	const model = catalogue.library(entry.componentId)?.models.find((candidate) => candidate.id === entry.modelId);
	const shape = model?.resolved?.shape ?? catalogue.entry(entry.componentId)?.shape;
	return (
		<span aria-hidden className={cn('bg-muted flex shrink-0 items-center justify-center overflow-hidden rounded', large ? 'h-16 w-16' : 'h-8 w-8')}>
			{shape ? <img src={`/shapes/${shape}.svg`} alt="" loading="lazy" className="max-h-full max-w-full object-contain" /> : null}
		</span>
	);
}

function Row(props: {
	entry: PartEntry;
	catalogue: PartsCatalogue;
	ticked: boolean;
	pinned: boolean;
	small: boolean;
	cells: Cell[];
	need: Need | null;
	gaugeMax: number;
	inBlock: boolean;
	columns: string;
	onPick: () => void;
}) {
	const { entry, catalogue, ticked, pinned, small, cells, need, gaugeMax, inBlock, columns, onPick } = props;
	const sheet = datasheetOf(entry, catalogue);
	const quiet = small && !ticked;
	return (
		<div data-part-row data-selected={ticked} data-in-effect={ticked || undefined} className={cn('relative grid items-center border-b border-border text-sm', ticked ? 'bg-primary/10' : 'hover:bg-muted')} style={{ gridTemplateColumns: columns }}>
			<button
				type="button"
				aria-pressed={ticked}
				aria-label={ticked ? (pinned ? `${entry.name}, chosen by you` : `${entry.name}, in your system`) : `Use ${entry.name}`}
				onClick={onPick}
				className="focus-visible:ring-primary absolute inset-0 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
			/>
			<span className="pointer-events-none flex min-w-0 items-center gap-2 px-2 py-1.5">
				{inBlock ? null : <PartPicture entry={entry} catalogue={catalogue} />}
				{ticked ? <span aria-hidden className="text-primary font-medium">✓</span> : null}
				<span className={cn('truncate', ticked && 'font-medium', quiet && 'text-muted-foreground')} title={entry.summary ?? entry.name}>
					{entry.name}
				</span>
				{!inBlock && sheet ? (
					<a href={sheet.url} target="_blank" rel="noreferrer" aria-label={`${brandName(entry.brand)} ${sheet.kind} for ${entry.name}`} title={sheet.kind === 'datasheet' ? 'Datasheet' : 'Product page'} className="text-muted-foreground hover:text-foreground pointer-events-auto relative z-10 text-xs underline">
						{sheet.kind === 'datasheet' ? 'Datasheet' : 'Page'}
					</a>
				) : null}
			</span>
			{inBlock ? null : <span className="text-muted-foreground pointer-events-none truncate px-2 text-xs">{brandName(entry.brand)}</span>}
			{cells.map((cell, index) => (
				<span key={index} className={cn('pointer-events-none px-2 text-right font-mono text-xs whitespace-nowrap', quiet ? 'text-muted-foreground' : 'text-foreground')}>
					{cell.tick ? `✓ ${cell.text}` : cell.text}
				</span>
			))}
			<span className="pointer-events-none px-2">
				<Gauge figure={figureOf(entry)} need={need?.figure ?? null} max={gaugeMax} meets={entry.meets} />
			</span>
		</div>
	);
}

/** The parts chooser: every part that could fill each role, compared side by side. */
export function ComparePartsDialog(props: {
	brand: string;
	pins: Partial<Record<PartRole, PinnedPart>>;
	fitted: FittedPart[];
	entries: PartEntries;
	catalogue: PartsCatalogue;
	design: Design | null;
	initialRole?: PartRole | null;
	doneLabel?: string;
	onPin: (role: PartRole, part: PinnedPart | null, combo?: boolean) => void;
	/** Choosing a combo unit or going back from one changes which roles the system has. */
	onRolesChanged?: () => void;
	onClearPins: () => void;
	onClose: () => void;
}) {
	const { brand, pins, fitted, entries, catalogue, design, initialRole = null, doneLabel = 'Rebuild with these parts', onPin, onRolesChanged, onClearPins, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const listRef = React.useRef<HTMLDivElement>(null);
	const [activeRole, setActiveRole] = React.useState<PartRole | null>(initialRole);
	const [search, setSearch] = React.useState('');
	const [brandFilter, setBrandFilter] = React.useState('all');
	const [showSmall, setShowSmall] = React.useState(false);
	const [sort, setSort] = React.useState<SortOrder>(FIT_SORT);
	const [group, setGroup] = React.useState<'fit' | 'component'>('fit');

	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);

	const pinnedEntry = (role: PartRole): PartEntry | undefined => {
		const pin = pins[role];
		return pin ? entries[role].find((entry) => entry.componentId === pin.componentId && entry.modelId === pin.modelId) : undefined;
	};
	const shownEntry = (role: PartRole): PartEntry | undefined => pinnedEntry(role) ?? entries[role].find((entry) => entry.chosen);
	const pinnedCombo = (role: PartRole): boolean | undefined => {
		const pinned = pinnedEntry(role);
		return pinned ? isCombo(pinned) : undefined;
	};
	const fittedCombo = (role: PartRole): boolean => fitted.some((part) => part.role === role && (role === 'dcdc' ? part.chargesSolar : part.isInverterCharger) === true);
	const hiddenRoles = new Set((Object.entries(COMBO_ROLE) as [PartRole, PartRole][]).filter(([role]) => pinnedCombo(role) === true).map(([, partner]) => partner));
	const roles = fitted.filter((part) => !hiddenRoles.has(part.role));
	const labelFor = (part: FittedPart): string => {
		const combo = pinnedCombo(part.role);
		if (combo === undefined || !COMBO_ROLE[part.role]) return roleName(part);
		return roleName(part.role === 'dcdc' ? { ...part, chargesSolar: combo } : { ...part, isInverterCharger: combo });
	};
	const pin = (role: PartRole, part: PinnedPart | null, combo?: boolean) => {
		onPin(role, part, combo);
		if (!COMBO_ROLE[role]) return;
		const wasCombo = pinnedCombo(role) ?? fittedCombo(role);
		const isNow = part === null ? fittedCombo(role) : combo === true;
		if (isNow !== wasCombo) onRolesChanged?.();
	};

	const role = activeRole && roles.some((part) => part.role === activeRole) ? activeRole : (roles[0]?.role ?? null);
	const roleEntries = role ? entries[role] : [];
	const named = React.useMemo(() => roleEntries.filter((entry) => !entry.generic), [roleEntries]);
	const rightSet = React.useMemo(() => rightSized(roleEntries), [roleEntries]);
	const need = React.useMemo(() => (role ? needOf(role, design, roleEntries) : null), [role, design, roleEntries]);
	const filtered = named.filter((entry) => (brandFilter === 'all' || entry.brand === brandFilter) && matchesSearch(entry, search));
	const sorted = sortEntries(filtered, sort, catalogue);
	const brandOptions = React.useMemo(() => {
		const counts = new Map<string, number>();
		for (const entry of named) counts.set(entry.brand, (counts.get(entry.brand) ?? 0) + 1);
		return [...counts].map(([value, count]) => ({ value, label: brandName(value), count })).sort((a, b) => (a.value === brand ? 0 : 1) - (b.value === brand ? 0 : 1) || a.label.localeCompare(b.label));
	}, [named, brand]);
	const pinnedHere = role ? pins[role] : undefined;
	const inSystem = named.find((entry) => entry.chosen);
	const effective = pinnedHere ? rowKey(pinnedHere) : inSystem ? rowKey(inSystem) : null;
	const fitOf = (entry: PartEntry): Fit => (entry.meets ? (rightSet.has(entry) ? 'right' : 'headroom') : 'small');
	const isFiltering = search.trim().length > 0 || brandFilter !== 'all';
	const sections = FIT_ORDER.map((fit) => ({ fit, rows: sorted.filter((entry) => fitOf(entry) === fit) })).filter((section) => section.rows.length > 0);
	const revealSmall = showSmall || isFiltering || sorted.some((entry) => fitOf(entry) === 'small' && rowKey(entry) === effective);
	const byBlock = group === 'component';
	const blockRows = showSmall || isFiltering ? sorted : sorted.filter((entry) => fitOf(entry) !== 'small' || rowKey(entry) === effective);
	const foldedCount = sorted.length - blockRows.length;
	const blocks = byComponent(blockRows, brand);
	const gaugeMax = Math.max(...named.map(figureOf), need?.figure ?? 0, 1) * 1.08;
	const columns = role ? COLUMNS[role] : [];
	const template = (withBrand: boolean): string => [NAME_WIDTH, ...(withBrand ? [BRAND_WIDTH] : []), ...columns.map((column) => column.width), FIT_WIDTH].join(' ');
	const undersized = roles.filter((part) => {
		const shown = shownEntry(part.role);
		return shown != null && !shown.meets;
	});
	const chosenCount = Object.keys(pins).length;

	const selectRole = (next: PartRole) => {
		setActiveRole(next);
		setSearch('');
		setBrandFilter('all');
		setShowSmall(false);
		setSort(FIT_SORT);
		listRef.current?.scrollTo({ top: 0 });
	};
	const pick = (entry: PartEntry) => {
		if (!role) return;
		if (rowKey(entry) === effective && pinnedHere) pin(role, null);
		else pin(role, { componentId: entry.componentId, modelId: entry.modelId }, isCombo(entry));
	};

	React.useLayoutEffect(() => {
		const list = listRef.current;
		const row = list?.querySelector('[data-in-effect]');
		if (!list || !row) return;
		const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
		if (top + (row as HTMLElement).offsetHeight > list.clientHeight) list.scrollTop = Math.max(0, top - 72);
	}, [role]);

	const row = (entry: PartEntry, inBlock: boolean) => (
		<Row
			key={rowKey(entry)}
			entry={entry}
			catalogue={catalogue}
			ticked={rowKey(entry) === effective}
			pinned={!!pinnedHere}
			small={fitOf(entry) === 'small'}
			cells={columns.map((column) => column.read(entry, catalogue))}
			need={need}
			gaugeMax={gaugeMax}
			inBlock={inBlock}
			columns={template(!inBlock)}
			onPick={() => pick(entry)}
		/>
	);
	const foldButton = (count: number) => (
		<button type="button" onClick={() => setShowSmall(true)} className="text-muted-foreground hover:bg-muted flex w-full items-center justify-between px-3 py-2 text-left text-sm">
			<span>{count === 1 ? '1 model is below what this system needs' : `${count} models are below what this system needs`}</span>
			<span className="text-primary">Show</span>
		</button>
	);
	const headers = [
		{ key: 'model', label: 'Model', numeric: false },
		...(byBlock ? [] : [{ key: 'brand', label: 'Brand', numeric: false }]),
		...columns.map((column) => ({ key: column.key, label: column.label, numeric: true })),
		{ key: 'fit', label: 'Fit', numeric: false }
	];

	return (
		<dialog ref={dialogRef} aria-labelledby="compare-title" onClose={(event) => {
			// It can open from inside another dialog, which React would close too.
			event.stopPropagation();
			onClose();
		}} className="bg-card text-foreground m-auto flex h-[92dvh] w-[min(64rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg shadow-xl backdrop:bg-black/40 [&:not([open])]:hidden">
			<div className="border-border shrink-0 border-b p-4">
				<h2 id="compare-title" className="font-display text-lg font-semibold">
					Compare all parts
				</h2>
				<p className="text-muted-foreground text-sm">Compare what fits each part of your system. The cables and fuses are re-sized when you rebuild.</p>
			</div>
			<div role="group" aria-label="Your system" className="border-border flex shrink-0 gap-1 overflow-x-auto border-b p-2">
				{roles.map((part) => {
					const shown = shownEntry(part.role) ?? null;
					const pinnedOne = pinnedEntry(part.role);
					const tooSmall = shown !== null && !shown.meets;
					return (
						<button key={part.role} type="button" aria-pressed={role === part.role} onClick={() => selectRole(part.role)} className={cn('border-border min-w-36 rounded-md border px-2 py-1 text-left', role === part.role ? 'bg-primary/10 border-primary' : 'hover:bg-muted')}>
							<span className="block text-xs font-medium">{labelFor(part)}</span>
							<span className={cn('block max-w-44 truncate text-xs', tooSmall ? 'text-muted-foreground/70' : 'text-muted-foreground')}>{shown?.name ?? part.name}</span>
							{tooSmall ? (
								<span className="text-destructive block text-xs">
									Too small · {figureOf(shown)} {ROLE_UNITS[part.role]}
								</span>
							) : pinnedOne ? (
								<span className="text-primary block text-xs">Your pick · {brandName(pinnedOne.brand)}</span>
							) : null}
						</button>
					);
				})}
			</div>
			<div className="border-border flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2 text-sm">
				{need && role ? (
					<span>
						<span className="text-muted-foreground">{need.source === 'answers' ? 'You need' : 'Smallest that fits'}</span>{' '}
						<span className="font-mono">
							{need.figure} {ROLE_UNITS[role]}
						</span>
					</span>
				) : null}
				<span className="ml-auto flex items-center gap-1">
					<span className="text-muted-foreground text-xs">Group</span>
					<span role="group" aria-label="Group by" className="border-border flex overflow-hidden rounded-md border">
						{(['fit', 'component'] as const).map((value) => (
							<button key={value} type="button" aria-pressed={group === value} onClick={() => setGroup(value)} className={cn('px-2 py-0.5 text-xs', group === value ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>
								{value === 'fit' ? 'Fit' : 'Component'}
							</button>
						))}
					</span>
				</span>
				<span role="group" aria-label="Filter by brand" className="flex items-center gap-1">
					{brandOptions.length > 1 ? (
						<select aria-label="Filter by brand" className={cn(inputClass, 'w-36')} value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)}>
							<option value="all">All brands ({named.length})</option>
							{brandOptions.map((option) => (
								<option key={option.value} value={option.value}>
									{option.label} ({option.count})
								</option>
							))}
						</select>
					) : null}
					{isFiltering ? <span className="text-muted-foreground text-xs">{`${filtered.length} of ${named.length} models`}</span> : null}
				</span>
				<span className="relative">
					<input type="search" aria-label="Search models" placeholder="Search models" className={cn(inputClass, 'w-44')} value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => {
						if (event.key === 'Enter') event.preventDefault();
					}} />
				</span>
			</div>
			<div ref={listRef} className="min-h-40 flex-1 overflow-auto">
				<div className="min-w-[38rem]">
					{filtered.length > 0 ? (
						<div role="group" aria-label="Sort by" className="bg-card border-border sticky top-0 z-20 grid border-b" style={{ gridTemplateColumns: byBlock ? template(false) : template(true) }}>
							{headers.map((header) => {
								const active = sort.key === header.key && header.key !== 'fit';
								return (
									<button key={header.key} type="button" data-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined} onClick={() => setSort((current) => nextSort(current, header.key))} className={cn('text-muted-foreground hover:text-foreground px-2 py-1 text-xs', header.numeric ? 'text-right' : 'text-left', active && 'text-foreground font-medium')}>
										{header.label}
										{active ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
									</button>
								);
							})}
						</div>
					) : (
						<p className="text-muted-foreground p-4 text-sm">{named.length === 0 ? 'No branded parts fit this system for this role. It keeps the part the design gave it.' : 'No model matches. Clear the search or pick another brand.'}</p>
					)}
					{byBlock
						? blocks.map((block) => {
								const first = block.entries[0] as PartEntry;
								const holds = block.entries.some((entry) => rowKey(entry) === effective);
								const sheet = datasheetOf(first, catalogue);
								return (
									<section key={block.componentId} aria-label={componentName(catalogue, block.componentId)} data-component-block className="border-border border-b">
										<div className="bg-muted/50 flex items-center gap-3 px-2 py-2">
											<PartPicture entry={first} catalogue={catalogue} large />
											<span className="min-w-0">
												<span className="block text-sm font-medium">{componentName(catalogue, block.componentId)}</span>
												<span className="text-muted-foreground text-xs">
													{brandName(block.brand)}
													{holds ? ' · ✓ In your system' : ''}
													{sheet ? (
														<>
															{' · '}
															<a href={sheet.url} target="_blank" rel="noreferrer" className="underline">
																Datasheet
															</a>
														</>
													) : null}
												</span>
											</span>
										</div>
										{block.entries.map((entry) => row(entry, true))}
									</section>
								);
							})
						: sections.map((section) => (
								<section key={section.fit} aria-label={FIT_NAMES[section.fit]}>
									<div className="bg-muted/50 flex items-center gap-2 px-2 py-1">
										<h3 data-group-heading className="text-xs font-medium">
											{FIT_NAMES[section.fit]}
										</h3>
										<span className="text-muted-foreground text-xs">{section.rows.length}</span>
									</div>
									{section.fit === 'small' && !revealSmall ? foldButton(section.rows.length) : section.rows.map((entry) => row(entry, false))}
								</section>
							))}
					{byBlock && foldedCount > 0 ? foldButton(foldedCount) : null}
				</div>
			</div>
			<div className="border-border flex shrink-0 flex-wrap items-center gap-2 border-t p-3 text-sm">
				{undersized.length > 0 ? (
					<span className="text-destructive">Too small for your requirements: {undersized.map(labelFor).join(', ')}</span>
				) : (
					<span className="text-muted-foreground">{chosenCount > 0 ? (chosenCount === 1 ? '1 part chosen' : `${chosenCount} parts chosen`) : `Following ${brandName(brand)}`}</span>
				)}
				{chosenCount > 0 ? (
					<button type="button" onClick={onClearPins} className="text-primary hover:underline">
						Reset all
					</button>
				) : null}
				<Button variant="primary" className="ml-auto" onClick={() => dialogRef.current?.close()}>
					{doneLabel}
				</Button>
			</div>
		</dialog>
	);
}
