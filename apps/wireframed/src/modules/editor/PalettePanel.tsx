import React from 'react';
import { cn } from '@/lib';
import { Button, inputClass } from '@/components/ui';
import {
	BUILD_FAMILIES,
	CATEGORY_LABELS,
	componentTables,
	countActiveFilters,
	loadComponentMeta,
	matchesFamily,
	NO_PALETTE_FILTERS,
	passesPaletteFilters,
	PHASES,
	RATING_STEPS,
	SYSTEM_VOLTAGES,
	type ComponentMeta,
	type PaletteEntry,
	type PaletteFilters
} from '@/modules/catalog';
import { COMPONENT_DRAG_TYPE } from './DiagramCanvas';
import paletteGroups from './palette-groups.json';

const FAMILY_KEY = 'wireframe-palette-family-v1';
const DISCONTINUED_KEY = 'wireframe-palette-hide-discontinued';
const PORT_CHOICES = Object.keys(componentTables.portTypes).filter((type) => type !== 'OPEN');
// A section's rows only render when it's open, and the browser skips those off screen.
const ROW_STYLE: React.CSSProperties = { contentVisibility: 'auto', containIntrinsicSize: '0 52px' };

function stored(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function remember(key: string, value: string | null): void {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {
		// A private window keeps it for this session only.
	}
}

const GROUPS = paletteGroups.groups as Record<string, { id: string; label: string }[]>;
const GROUP_MEMBERS = paletteGroups.members as Record<string, Record<string, string>>;

/** The sub-group names a part sits under, which a search also reads. */
const groupLabelsOf = (entry: PaletteEntry): string =>
	entry.categories
		.map((category) => {
			const group = GROUP_MEMBERS[category]?.[entry.id];
			return GROUPS[category]?.find((candidate) => candidate.id === group)?.label ?? '';
		})
		.join(' ');

/** A section's parts under sub-group headings, with anything else under Other. Null when the category has none. */
function groupedEntries(category: string, entries: PaletteEntry[]): { id: string; label: string; entries: PaletteEntry[] }[] | null {
	const groups = GROUPS[category];
	if (!groups) return null;
	const members = GROUP_MEMBERS[category] ?? {};
	const listed = groups.map((group) => ({ ...group, entries: entries.filter((entry) => members[entry.id] === group.id) }));
	const other = entries.filter((entry) => !members[entry.id] || !groups.some((group) => group.id === members[entry.id]));
	return [...listed, { id: '__other', label: 'Other', entries: other }].filter((group) => group.entries.length > 0);
}

function matchesSearch(entry: PaletteEntry, terms: string[]): boolean {
	const haystack = `${entry.label} ${entry.brand} ${entry.type} ${entry.id} ${entry.subtitle ?? ''} ${groupLabelsOf(entry)}`.toLowerCase();
	return terms.every((term) => haystack.includes(term));
}

function score(entry: PaletteEntry, query: string): number {
	const label = entry.label.toLowerCase();
	if (label === query) return 3;
	if (label.startsWith(query)) return 2;
	return label.includes(query) ? 1 : 0;
}

const PaletteRow = React.memo(function PaletteRow(props: {
	entry: PaletteEntry;
	isArmed: boolean;
	isDiscontinued: boolean;
	onAdd: (entry: PaletteEntry) => void;
	onRemoveSaved: (id: string) => void;
}) {
	const { entry, isArmed, isDiscontinued, onAdd, onRemoveSaved } = props;
	return (
		<li className="group relative" style={ROW_STYLE}>
			<button
				type="button"
				draggable
				title="Click, then click the canvas to place it. Or drag it onto the canvas."
				aria-pressed={isArmed}
				onClick={() => onAdd(entry)}
				onDragStart={(event) => {
					event.dataTransfer.setData(COMPONENT_DRAG_TYPE, entry.id);
					event.dataTransfer.effectAllowed = 'copy';
				}}
				className={`hover:bg-muted flex w-full cursor-grab items-center gap-2 rounded-md p-1.5 text-left ${isArmed ? 'bg-muted ring-primary ring-2' : ''}`}
			>
				<span className="bg-muted flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded">
					{entry.shape ? (
						<img src={`/shapes/${entry.shape}.svg`} alt="" loading="lazy" draggable={false} className="max-h-full max-w-full object-contain" />
					) : (
						<span className="h-5 w-6 rounded-sm border-2" style={{ borderColor: entry.brandColor ?? 'hsl(214 12% 62%)' }} />
					)}
				</span>
				<span className="min-w-0">
					<span className="block truncate text-sm">{entry.label}</span>
					<span className="text-muted-foreground block truncate text-xs capitalize">
						{entry.brand}
						{isDiscontinued ? <span className="text-warning ml-1 normal-case">Discontinued</span> : null}
					</span>
				</span>
			</button>
			{entry.baseComponentId ? (
				<button type="button" aria-label={`Remove ${entry.label} from My parts`} onClick={() => onRemoveSaved(entry.id)} className="text-muted-foreground hover:text-destructive absolute top-2 right-2 hidden text-xs group-hover:block">
					Remove
				</button>
			) : null}
		</li>
	);
});

function ChoiceRow<Value extends string | number>(props: {
	label: string;
	value: Value | null;
	options: { value: Value; label: string }[];
	onChange: (value: Value | null) => void;
}) {
	const { label, value, options, onChange } = props;
	return (
		<div className="flex items-center justify-between gap-2">
			<span className="text-muted-foreground text-xs">{label}</span>
			<div role="group" aria-label={label} className="flex flex-wrap justify-end gap-1">
				{options.map((option) => (
					<button key={String(option.value)} type="button" aria-pressed={value === option.value} onClick={() => onChange(value === option.value ? null : option.value)} className={`border-border rounded border px-1.5 py-0.5 text-xs ${value === option.value ? 'bg-primary text-primary-foreground' : 'bg-card'}`}>
						{option.label}
					</button>
				))}
			</div>
		</div>
	);
}

function MoreFilters(props: { filters: PaletteFilters; onChange: (filters: PaletteFilters) => void }) {
	const { filters, onChange } = props;
	const set = (patch: Partial<PaletteFilters>) => onChange({ ...filters, ...patch });
	return (
		<div className="border-border bg-muted/40 space-y-2 rounded-md border p-2">
			<ChoiceRow<'dc' | 'ac'> label="Circuit" value={filters.side} options={[{ value: 'dc', label: 'DC' }, { value: 'ac', label: 'AC' }]} onChange={(side) => set({ side })} />
			<ChoiceRow label="System voltage" value={filters.voltage} options={SYSTEM_VOLTAGES.map((volts) => ({ value: volts, label: `${volts} V` }))} onChange={(voltage) => set({ voltage })} />
			<ChoiceRow<'single' | 'split' | 'three'> label="Phase" value={filters.phase} options={PHASES.map((phase) => ({ value: phase.value, label: phase.label }))} onChange={(phase) => set({ phase })} />
			<ChoiceRow label="Rating" value={filters.minRating} options={RATING_STEPS.map((amps) => ({ value: amps, label: `${amps}+ A` }))} onChange={(minRating) => set({ minRating })} />
			<label className="flex items-center justify-between gap-2 text-xs">
				<span className="text-muted-foreground">Ports</span>
				<select
					aria-label="Filter by ports"
					className={cn(inputClass, 'h-7 w-32 text-xs')}
					value=""
					onChange={(event) => {
						if (event.target.value) set({ ports: [...filters.ports, event.target.value] });
					}}
				>
					<option value="">{filters.ports.length > 0 ? `${filters.ports.length} selected` : 'Any'}</option>
					{PORT_CHOICES.filter((type) => !filters.ports.includes(type)).map((type) => (
						<option key={type}>{type}</option>
					))}
				</select>
			</label>
			{filters.ports.length > 0 ? (
				<div className="flex flex-wrap gap-1">
					{filters.ports.map((port) => (
						<button key={port} type="button" title={`Remove ${port}`} className="bg-primary text-primary-foreground rounded px-1.5 text-xs" onClick={() => set({ ports: filters.ports.filter((other) => other !== port) })}>
							{port} ×
						</button>
					))}
				</div>
			) : null}
			<label className="flex items-center justify-between gap-2 text-xs" title="Clips onto a DIN rail, and the rail itself">
				<span className="text-muted-foreground">Mounting: DIN rail</span>
				<input type="checkbox" aria-label="DIN rail" checked={filters.dinMount} onChange={(event) => set({ dinMount: event.target.checked })} />
			</label>
			<label className="flex items-center justify-between gap-2 text-xs" title="No longer made or sold. Kept so you can draw one you already have.">
				<span className="text-muted-foreground">Hide discontinued</span>
				<input type="checkbox" aria-label="Hide discontinued" checked={filters.hideDiscontinued} onChange={(event) => set({ hideDiscontinued: event.target.checked })} />
			</label>
			{countActiveFilters(filters) > 0 ? (
				<Button className="h-7 w-full text-xs" onClick={() => onChange(NO_PALETTE_FILTERS)}>
					Clear filters
				</Button>
			) : null}
		</div>
	);
}

const BUILDERS = [
	{ kind: 'buildBank', label: 'Build battery bank', hint: 'Place several batteries at once, wired in series and parallel.' },
	{ kind: 'buildArray', label: 'Build solar array', hint: 'Place several panels at once, wired into series strings and combined.' },
	{ kind: 'buildBoard', label: 'Build distribution board', hint: 'Set up a board’s main switch, RCD and breakers, with its cover on or off.' }
] as const;

export const PalettePanel = React.memo(function PalettePanel(props: {
	palette: PaletteEntry[];
	armedId: string | null;
	onAdd: (entry: PaletteEntry) => void;
	onRemoveSaved: (id: string) => void;
	onBuild?: (kind: 'buildBank' | 'buildArray' | 'buildBoard') => void;
}) {
	const { palette: usable, armedId, onAdd, onRemoveSaved, onBuild } = props;
	const [query, setQuery] = React.useState('');
	const deferredQuery = React.useDeferredValue(query);
	const [brand, setBrand] = React.useState('');
	const [family, setFamily] = React.useState<string | null>(() => stored(FAMILY_KEY));
	const [filters, setFilters] = React.useState<PaletteFilters>(() => ({ ...NO_PALETTE_FILTERS, hideDiscontinued: stored(DISCONTINUED_KEY) === 'true' }));
	const [showMore, setShowMore] = React.useState(false);
	const [meta, setMeta] = React.useState<Record<string, ComponentMeta> | null>(null);
	const [opened, setOpened] = React.useState<Set<string>>(new Set(['general']));
	const [closedWhileFiltering, setClosedWhileFiltering] = React.useState<Set<string>>(new Set());

	React.useEffect(() => {
		loadComponentMeta()
			.then(setMeta)
			.catch(() => setMeta({}));
	}, []);

	const brands = React.useMemo(() => [...new Set(usable.map((entry) => entry.brand))].sort((a, b) => a.localeCompare(b)), [usable]);
	const terms = React.useMemo(() => deferredQuery.toLowerCase().split(/\s+/).filter(Boolean), [deferredQuery]);
	const activeCount = countActiveFilters(filters);
	const isFiltering = terms.length > 0 || brand !== '' || activeCount > 0;

	const { sections, uniqueCount, hiddenByFamily } = React.useMemo(() => {
		const passes = (entry: PaletteEntry) => (entry.baseComponentId ? activeCount === 0 : passesPaletteFilters(meta?.[entry.id], filters));
		const pool = usable.filter((entry) => (!brand || entry.brand === brand) && matchesSearch(entry, terms) && passes(entry));
		const inFamily = pool.filter((entry) => entry.baseComponentId || matchesFamily(meta?.[entry.id], family));
		const groups = new Map<string, PaletteEntry[]>();
		for (const entry of inFamily) {
			// Listed under every category it belongs to. A search shows it once, in the first.
			for (const category of entry.categories.length > 0 ? entry.categories : ['general']) {
				const list = groups.get(category);
				if (list) list.push(entry);
				else groups.set(category, [entry]);
			}
		}
		const phrase = terms.join(' ');
		const order = Object.keys(CATEGORY_LABELS);
		const rank = (id: string) => (id === 'my-parts' ? -1 : order.indexOf(id));
		const sorted = [...groups.entries()]
			.map(([id, entries]) => {
				entries.sort((a, b) => (phrase ? score(b, phrase) - score(a, phrase) : 0) || (a.brand === 'generic' ? -1 : 0) - (b.brand === 'generic' ? -1 : 0) || a.label.localeCompare(b.label));
				return { id, label: CATEGORY_LABELS[id] ?? id, entries };
			})
			.sort((a, b) => rank(a.id) - rank(b.id));
		const seen = new Set<string>();
		const shown = terms.length === 0 ? sorted : sorted.map((section) => ({
			...section,
			entries: section.entries.filter((entry) => {
				if (seen.has(entry.id)) return false;
				seen.add(entry.id);
				return true;
			})
		})).filter((section) => section.entries.length > 0);
		return { sections: shown, uniqueCount: inFamily.length, hiddenByFamily: pool.length - inFamily.length };
	}, [usable, brand, terms, meta, family, filters, activeCount]);

	const total = uniqueCount;
	const isOpen = (id: string): boolean => (isFiltering ? !closedWhileFiltering.has(id) : opened.has(id) || id === 'my-parts');
	const toggle = (id: string) => {
		const flip = (set: Set<string>) => {
			const next = new Set(set);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		};
		if (isFiltering) setClosedWhileFiltering(flip);
		else setOpened(flip);
	};
	const setBuild = (value: string | null) => {
		setFamily(value);
		remember(FAMILY_KEY, value);
	};

	return (
		<aside aria-label="Components" className="border-border bg-card flex w-72 shrink-0 flex-col border-r">
			<div className="border-border space-y-2 border-b p-3">
				<input type="search" aria-label="Search components" placeholder={`Search ${usable.length} components`} value={query} onChange={(event) => setQuery(event.target.value)} className={inputClass} />
				<div className="grid grid-cols-2 gap-2">
					<select aria-label="Build type" value={family ?? ''} onChange={(event) => setBuild(event.target.value || null)} className={inputClass}>
						<option value="">All builds</option>
						{BUILD_FAMILIES.map((option) => (
							<option key={option.id} value={option.id}>
								{option.label}
							</option>
						))}
					</select>
					<select aria-label="Brand" value={brand} onChange={(event) => setBrand(event.target.value)} className={cn(inputClass, 'capitalize')}>
						<option value="">All brands</option>
						{brands.map((value) => (
							<option key={value} value={value}>
								{value}
							</option>
						))}
					</select>
				</div>
				<Button className="h-7 w-full text-xs" aria-expanded={showMore} aria-label={activeCount > 0 ? `More filters, ${activeCount} on` : 'More filters'} onClick={() => setShowMore((current) => !current)}>
					More filters{activeCount > 0 ? ` (${activeCount} on)` : ''}
				</Button>
				{showMore ? (
					<MoreFilters
						filters={filters}
						onChange={(next) => {
							setFilters(next);
							remember(DISCONTINUED_KEY, next.hideDiscontinued ? 'true' : null);
						}}
					/>
				) : null}
				{isFiltering || family ? <p className="text-muted-foreground text-xs">{total} matching</p> : null}
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto p-2">
				{onBuild && !isFiltering ? (
					<section aria-label="Builders" className="mb-2 space-y-1">
						{BUILDERS.map((builder) => (
							<button key={builder.kind} type="button" title={builder.hint} onClick={() => onBuild(builder.kind)} className="border-border hover:bg-muted block w-full rounded-md border border-dashed px-2 py-1.5 text-left text-xs">
								<span className="font-medium">{builder.label}</span>
								<span className="text-muted-foreground block">{builder.hint}</span>
							</button>
						))}
					</section>
				) : null}
				{sections.map((section) => (
					<section key={section.id} aria-label={section.label}>
						<button type="button" aria-expanded={isOpen(section.id)} onClick={() => toggle(section.id)} className="hover:bg-muted flex w-full items-center justify-between rounded px-1.5 py-1 text-left text-xs font-semibold">
							<span>{section.label}</span>
							<span className="text-muted-foreground font-mono font-normal">{section.entries.length}</span>
						</button>
						{isOpen(section.id) ? (
							<ul>
								{(groupedEntries(section.id, section.entries) ?? [{ id: '', label: '', entries: section.entries }]).flatMap((group) => [
									...(group.label ? [<li key={`group-${group.id}`} role="presentation" className="text-muted-foreground px-2 pt-2 pb-0.5 text-[11px] font-medium">{group.label}</li>] : []),
									...group.entries.map((entry) => (
									<PaletteRow key={entry.id} entry={entry} isArmed={armedId === entry.id} isDiscontinued={meta?.[entry.id]?.discontinued === true} onAdd={onAdd} onRemoveSaved={onRemoveSaved} />
									))
								])}
							</ul>
						) : null}
					</section>
				))}
				{total === 0 ? <p className="text-muted-foreground p-3 text-center text-sm">No components match.</p> : null}
				{hiddenByFamily > 0 && family ? (
					<div className="text-muted-foreground p-3 text-center text-xs">
						{hiddenByFamily} more {hiddenByFamily === 1 ? 'match' : 'matches'} hidden by Build: {BUILD_FAMILIES.find((option) => option.id === family)?.label}.
						<Button className="mt-1 h-7 w-full text-xs" onClick={() => setBuild(null)}>
							Show all builds
						</Button>
					</div>
				) : null}
			</div>
		</aside>
	);
});
