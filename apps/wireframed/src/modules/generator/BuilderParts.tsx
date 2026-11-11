import React from 'react';
import { cn } from '@/lib';
import { inputClass } from '@/components/ui';
import { loadComponentLibrary, type ComponentLibrary, type PaletteEntry } from '@/modules/catalog';
import type { PartsCatalog } from './materialise';

const titleCase = (value: string): string => value.replace(/^./, (letter) => letter.toUpperCase());

export function Segmented<T extends string>(props: {
	label: string;
	items: { value: T; label: string; disabled?: boolean; title?: string }[];
	value: T | '';
	onChange: (value: T) => void;
}) {
	const { label, items, value, onChange } = props;
	return (
		<div role="radiogroup" aria-label={label} className="border-border flex flex-wrap gap-px overflow-hidden rounded-md border">
			{items.map((item) => (
				<button
					key={item.value}
					type="button"
					role="radio"
					aria-checked={value === item.value}
					disabled={item.disabled}
					title={item.title}
					onClick={() => onChange(item.value)}
					className={cn(
						'min-w-12 flex-1 px-2 py-1 text-xs whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40',
						value === item.value ? 'bg-foreground text-background font-medium' : 'bg-card hover:bg-muted'
					)}
				>
					{item.label}
				</button>
			))}
		</div>
	);
}

export function Stepper(props: { value: number; min: number; max: number; lessLabel: string; moreLabel: string; onChange: (value: number) => void }) {
	const { value, min, max, lessLabel, moreLabel, onChange } = props;
	const buttonClass = 'border-border hover:bg-muted h-7 w-7 rounded border text-sm disabled:cursor-not-allowed disabled:opacity-40';
	return (
		<div className="flex items-center gap-2">
			<button type="button" aria-label={lessLabel} className={buttonClass} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
				−
			</button>
			<span className="min-w-8 text-center font-mono text-sm" role="status">
				{value}
			</span>
			<button type="button" aria-label={moreLabel} className={buttonClass} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
				+
			</button>
		</div>
	);
}

export function Stat(props: { value: string; label: string }) {
	return (
		<div className="border-border rounded-md border p-2 text-center">
			<div className="font-display text-base font-semibold whitespace-nowrap">{props.value}</div>
			<div className="text-muted-foreground text-xs">{props.label}</div>
		</div>
	);
}

export function SectionLabel(props: { children: React.ReactNode; dim?: boolean }) {
	return <h3 className={cn('text-muted-foreground mb-1 text-xs font-medium', props.dim && 'opacity-50')}>{props.children}</h3>;
}

/** Loads the parts a builder needs: the one chosen, and the fittings it adds. */
export function useBuilderCatalog(palette: PaletteEntry[], entry: PaletteEntry | undefined): { catalog: PartsCatalog; library: ComponentLibrary | null } {
	const [libraries, setLibraries] = React.useState<Map<string, ComponentLibrary>>(new Map());
	const componentId = entry ? (entry.baseComponentId ?? entry.id) : null;
	React.useEffect(() => {
		const wanted = ['busbar', ...(componentId && entry?.hasModels ? [componentId] : [])];
		for (const id of wanted) {
			loadComponentLibrary(id)
				.then((library) => setLibraries((current) => (current.has(id) ? current : new Map(current).set(id, library))))
				.catch(() => undefined);
		}
	}, [componentId, entry?.hasModels]);
	const catalog = React.useMemo<PartsCatalog>(() => ({ palette: new Map(palette.map((part) => [part.id, part])), libraries }), [libraries, palette]);
	return { catalog, library: componentId ? (libraries.get(componentId) ?? null) : null };
}

export function PartPicker(props: {
	label: string;
	searchLabel: string;
	emptyLabel: string;
	filterLabel: string;
	filterValues: string[];
	filterOf: (part: PaletteEntry) => string;
	parts: PaletteEntry[];
	selectedId: string;
	onSelect: (part: PaletteEntry) => void;
}) {
	const { label, searchLabel, emptyLabel, filterLabel, filterValues, filterOf, parts, selectedId, onSelect } = props;
	const [search, setSearch] = React.useState('');
	const [filter, setFilter] = React.useState('all');
	const [brand, setBrand] = React.useState('all');
	const brands = React.useMemo(() => {
		const counts = new Map<string, number>();
		for (const part of parts) counts.set(part.brand, (counts.get(part.brand) ?? 0) + 1);
		return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
	}, [parts]);
	const visible = React.useMemo(() => {
		const words = search.trim().toLowerCase();
		return parts.filter((part) => {
			if (filter !== 'all' && filterOf(part) !== filter) return false;
			if (brand !== 'all' && part.brand !== brand) return false;
			return !words || part.label.toLowerCase().includes(words) || part.brand.toLowerCase().includes(words);
		});
	}, [brand, filter, filterOf, parts, search]);
	return (
		<div className="space-y-2">
			<input aria-label={searchLabel} placeholder={searchLabel} className={inputClass} value={search} onChange={(event) => setSearch(event.target.value)} />
			<div className="flex flex-wrap items-center gap-2">
				<Segmented label={filterLabel} items={['all', ...filterValues].map((value) => ({ value, label: value === 'all' ? 'All' : value }))} value={filter} onChange={setFilter} />
				<select aria-label="Filter by brand" className={cn(inputClass, 'ml-auto w-auto py-1 text-xs capitalize')} value={brand} onChange={(event) => setBrand(event.target.value)}>
					<option value="all">All brands</option>
					{brands.map(([name, count]) => (
						<option key={name} value={name}>
							{titleCase(name)} ({count})
						</option>
					))}
				</select>
			</div>
			<ul aria-label={label} className="border-border divide-border max-h-56 divide-y overflow-y-auto rounded-md border">
				{visible.map((part) => (
					<li key={part.id}>
						<button
							type="button"
							aria-current={part.id === selectedId}
							onClick={() => onSelect(part)}
							className={cn('hover:bg-muted flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm', part.id === selectedId && 'bg-muted font-medium')}
						>
							<span className="truncate">{part.label}</span>
							{part.baseComponentId ? <span className="text-muted-foreground shrink-0 text-xs">Custom</span> : part.brand !== 'generic' ? <span className="text-muted-foreground shrink-0 text-xs capitalize">{part.brand}</span> : null}
						</button>
					</li>
				))}
				{visible.length === 0 ? <li className="text-muted-foreground px-3 py-2 text-sm">{emptyLabel}</li> : null}
			</ul>
		</div>
	);
}

export function ModelSelect(props: { library: ComponentLibrary | null; modelId: string | undefined; hint: string; typical: string; onChange: (modelId: string) => void }) {
	const { library, modelId, hint, typical, onChange } = props;
	const model = library?.models.find((candidate) => candidate.id === modelId);
	if (!library || library.models.length === 0) return <p className="text-muted-foreground text-xs">{typical}</p>;
	return (
		<div className="space-y-1">
			<select aria-label="Model" className={inputClass} value={modelId ?? ''} onChange={(event) => onChange(event.target.value)}>
				{library.models.map((candidate) => (
					<option key={candidate.id} value={candidate.id}>
						{candidate.name}
					</option>
				))}
			</select>
			{model?.summary ? <p className="text-muted-foreground truncate text-xs">{model.summary}</p> : null}
			{library.models.length > 1 ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
		</div>
	);
}

/** Remembers the last part picked in a builder. Storage can be missing, so a miss is fine. */
export function recentPart(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

export function rememberPart(key: string, partId: string): void {
	try {
		localStorage.setItem(key, partId);
	} catch {
		// Only a convenience.
	}
}

const CELL_WIDTH = 46;
const CELL_HEIGHT = 30;
const CELL_GAP = 16;
const BAR_THICKNESS = 8;
const BAR_ROOM = 34;
const POS_COLOUR = 'hsl(0 70% 50%)';
const NEG_COLOUR = 'hsl(215 20% 25%)';

/** A small drawing of how the units are arranged and joined, in the shape they'll land. */
export function StringsPreview(props: { count: number; rows: number; cols: number; series: number; joined: 'busbar' | 'links' | 'none'; orientation: 'vertical' | 'horizontal'; fused?: boolean }) {
	const { count, rows, cols, series, joined, orientation, fused } = props;
	const strings = Math.max(1, Math.round(count / series));
	const isHorizontal = orientation === 'horizontal';
	const cellX = (col: number): number => BAR_ROOM + col * (CELL_WIDTH + CELL_GAP);
	const cellY = (row: number): number => BAR_ROOM + row * (CELL_HEIGHT + CELL_GAP);
	const width = BAR_ROOM * 2 + cols * CELL_WIDTH + (cols - 1) * CELL_GAP;
	const height = BAR_ROOM * 2 + rows * CELL_HEIGHT + (rows - 1) * CELL_GAP;
	const position = (unit: number) => {
		const col = isHorizontal ? Math.floor(unit / rows) : unit % cols;
		const row = isHorizontal ? unit % rows : Math.floor(unit / cols);
		return { x: cellX(col), y: cellY(row) };
	};
	const lines: React.ReactNode[] = [];
	for (let string = 0; string < strings; string++) {
		const start = string * series;
		for (let unit = 0; unit < series - 1; unit++) {
			const from = position(start + unit);
			const to = position(start + unit + 1);
			lines.push(<line key={`s${start + unit}`} x1={from.x + CELL_WIDTH / 2} y1={from.y + CELL_HEIGHT / 2} x2={to.x + CELL_WIDTH / 2} y2={to.y + CELL_HEIGHT / 2} stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" />);
		}
	}
	if (strings > 1) {
		for (let string = 0; string < strings; string++) {
			const posUnit = position(string * series + series - 1);
			const negUnit = position(string * series);
			if (joined === 'busbar') {
				const posEnd = isHorizontal ? { x: posUnit.x + CELL_WIDTH / 2, y: BAR_ROOM - BAR_THICKNESS } : { x: BAR_ROOM - BAR_THICKNESS, y: posUnit.y + CELL_HEIGHT / 2 };
				const negEnd = isHorizontal ? { x: negUnit.x + CELL_WIDTH / 2, y: height - BAR_ROOM + BAR_THICKNESS } : { x: width - BAR_ROOM + BAR_THICKNESS, y: negUnit.y + CELL_HEIGHT / 2 };
				lines.push(
					<line key={`bp${string}`} x1={posUnit.x + CELL_WIDTH / 2} y1={posUnit.y + CELL_HEIGHT / 2} x2={posEnd.x} y2={posEnd.y} stroke={POS_COLOUR} strokeWidth={1.5} strokeDasharray={fused ? '3 2' : undefined} />,
					<line key={`bn${string}`} x1={negUnit.x + CELL_WIDTH / 2} y1={negUnit.y + CELL_HEIGHT / 2} x2={negEnd.x} y2={negEnd.y} stroke={NEG_COLOUR} strokeWidth={1.5} />
				);
			} else if (joined === 'links' && string < strings - 1) {
				const nextPos = position((string + 1) * series + series - 1);
				const nextNeg = position((string + 1) * series);
				lines.push(
					<polyline key={`lp${string}`} points={`${posUnit.x + CELL_WIDTH},${posUnit.y + CELL_HEIGHT / 2} ${width - BAR_ROOM / 2},${posUnit.y + CELL_HEIGHT / 2} ${width - BAR_ROOM / 2},${nextPos.y + CELL_HEIGHT / 2} ${nextPos.x + CELL_WIDTH},${nextPos.y + CELL_HEIGHT / 2}`} fill="none" stroke={POS_COLOUR} strokeWidth={1.5} />,
					<polyline key={`ln${string}`} points={`${negUnit.x},${negUnit.y + CELL_HEIGHT / 2} ${BAR_ROOM / 2},${negUnit.y + CELL_HEIGHT / 2} ${BAR_ROOM / 2},${nextNeg.y + CELL_HEIGHT / 2} ${nextNeg.x},${nextNeg.y + CELL_HEIGHT / 2}`} fill="none" stroke={NEG_COLOUR} strokeWidth={1.5} />
				);
			}
		}
	}
	const showBars = strings > 1 && joined === 'busbar';
	return (
		<svg role="img" aria-label={`${count} arranged ${rows} by ${cols}`} viewBox={`0 0 ${width} ${height}`} className="text-foreground max-h-48 w-full">
			{lines}
			{Array.from({ length: count }, (_, unit) => {
				const { x, y } = position(unit);
				return (
					<g key={unit}>
						<rect x={x} y={y} width={CELL_WIDTH} height={CELL_HEIGHT} rx={3} className="fill-muted stroke-border" strokeWidth={1.5} />
						<text x={x + CELL_WIDTH / 2} y={y + CELL_HEIGHT / 2 + 4} textAnchor="middle" className="fill-muted-foreground" fontSize={11}>
							{unit + 1}
						</text>
					</g>
				);
			})}
			{showBars ? (
				isHorizontal ? (
					<>
						<rect x={BAR_ROOM} y={BAR_ROOM - BAR_THICKNESS * 2} width={width - BAR_ROOM * 2} height={BAR_THICKNESS} rx={2} fill={POS_COLOUR} opacity={0.85} />
						<rect x={BAR_ROOM} y={height - BAR_ROOM + BAR_THICKNESS} width={width - BAR_ROOM * 2} height={BAR_THICKNESS} rx={2} fill={NEG_COLOUR} opacity={0.85} />
					</>
				) : (
					<>
						<rect x={BAR_ROOM - BAR_THICKNESS * 2} y={BAR_ROOM} width={BAR_THICKNESS} height={height - BAR_ROOM * 2} rx={2} fill={POS_COLOUR} opacity={0.85} />
						<rect x={width - BAR_ROOM + BAR_THICKNESS} y={BAR_ROOM} width={BAR_THICKNESS} height={height - BAR_ROOM * 2} rx={2} fill={NEG_COLOUR} opacity={0.85} />
					</>
				)
			) : null}
		</svg>
	);
}
