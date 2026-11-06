import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { CopyButton, TextButton } from '@/modules/inspector/kit';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { useProjectCx } from '@/modules/project';
import { originOf } from '@/modules/project/catalog';
import { IconPlus, useShellCx } from '@/modules/shell';
import { PartThumb } from '@/modules/parts/PartThumb';
import { catalogGroupOf, catalogSections, keySpec, searchCatalog, type TCatalogEntry, type TCatalogSection } from './catalog-search';

const PART_ROW = 44;
const SECTION_ROW = 26;
const PACK_ROW = 26;
const OVERSCAN = 6;
/** Up to this many parts, every category starts open. Beyond it they start folded, so the list reads as a set of shelves. */
const OPEN_ALL_UP_TO = 40;

type TListRow =
	| { type: 'pack'; key: string; label: string }
	| { type: 'section'; key: string; section: TCatalogSection; isOpen: boolean }
	| { type: 'family'; key: string; name: string; entries: TCatalogEntry[]; isOpen: boolean }
	| { type: 'part'; key: string; entry: TCatalogEntry; isInFamily: boolean };

function rowHeight(row: TListRow): number {
	switch (row.type) {
		case 'pack':
			return PACK_ROW;
		case 'section':
			return SECTION_ROW;
		case 'family':
		case 'part':
			return PART_ROW;
	}
}

/** The sidebar's Catalog tab, like a store. Windowed, so hundreds of parts scroll and filter at once. */
export const CatalogPanel: React.FC = () => {
	const { catalog, partsList } = usePanels();
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const loads = useFeatureState(project.$packLoads);
	const document = useFeatureState(project.$document);
	const query = useFeatureState(catalog.$query);
	const toggled = useFeatureState(catalog.$toggled);
	const focusRequest = useFeatureState(catalog.$focusRequest);

	const searchRef = React.useRef<HTMLInputElement>(null);
	const scrollerRef = React.useRef<HTMLDivElement>(null);
	const [scrollTop, setScrollTop] = React.useState(0);
	const [viewport, setViewport] = React.useState(600);
	const [active, setActive] = React.useState(-1);

	React.useEffect(() => {
		if (focusRequest > 0) {
			searchRef.current?.focus();
			searchRef.current?.select();
		}
	}, [focusRequest]);

	// The tray's `+`: what's drawn with, whatever the search was
	const shell = useShellCx();
	const materialsRequest = useFeatureState(shell.$catalogMaterialsRequest);
	const pendingScrollRef = React.useRef(false);
	React.useEffect(() => {
		if (materialsRequest > 0) {
			const defaultsOpen = packs.reduce((sum, pack) => sum + pack.parts.length, 0) <= OPEN_ALL_UP_TO;
			const materials = catalogSections(packs).filter((section) => section.entries.some(({ part }) => part.material != null));
			pendingScrollRef.current = true;
			catalog.showSections(materials.map((section) => section.key), defaultsOpen);
		}
		// Only a new request: the packs changing is no reason to jump
		// eslint-disable-next-line react-hooks/exhaustive-deps -- The request is what asks
	}, [materialsRequest]);

	const isSearching = query.trim() !== '';
	const results = React.useMemo(() => (isSearching ? searchCatalog(packs, query) : []), [isSearching, packs, query]);
	const sections = React.useMemo(() => catalogSections(packs), [packs]);
	const partCount = React.useMemo(() => packs.reduce((sum, pack) => sum + pack.parts.length, 0), [packs]);

	const rows = React.useMemo((): TListRow[] => {
		if (isSearching) {
			return results.map((entry) => ({ type: 'part', key: `${entry.pack.manifest.id}/${entry.part.id}`, entry, isInFamily: false }));
		}
		const opensByDefault = partCount <= OPEN_ALL_UP_TO;
		const list: TListRow[] = [];
		for (const section of sections) {
			if (section.packLabel != null) {
				list.push({ type: 'pack', key: `pack:${section.key}`, label: section.packLabel });
			}
			const isOpen = toggled.has(section.key) ? !opensByDefault : opensByDefault;
			list.push({ type: 'section', key: `section:${section.key}`, section, isOpen });
			if (isOpen) {
				for (const item of section.items) {
					if (item.type === 'part') {
						list.push({ type: 'part', key: `${item.entry.pack.manifest.id}/${item.entry.part.id}`, entry: item.entry, isInFamily: false });
						continue;
					}
					const isFamilyOpen = toggled.has(item.key);
					list.push({ type: 'family', key: item.key, name: item.name, entries: item.entries, isOpen: isFamilyOpen });
					if (isFamilyOpen) {
						for (const entry of item.entries) {
							list.push({ type: 'part', key: `${entry.pack.manifest.id}/${entry.part.id}`, entry, isInFamily: true });
						}
					}
				}
			}
		}
		return list;
	}, [isSearching, results, sections, toggled, partCount]);

	const offsets = React.useMemo(() => {
		const list: number[] = [];
		let top = 0;
		for (const row of rows) {
			list.push(top);
			top += rowHeight(row);
		}
		list.push(top);
		return list;
	}, [rows]);

	React.useLayoutEffect(() => {
		const element = scrollerRef.current;
		if (element == null) {
			return;
		}
		const observer = new ResizeObserver(() => {
			setViewport(element.clientHeight);
		});
		observer.observe(element);
		setViewport(element.clientHeight);
		return () => {
			observer.disconnect();
		};
	}, []);

	// A new search starts at the top with nothing picked yet
	const [lastQuery, setLastQuery] = React.useState(query);
	if (query !== lastQuery) {
		setLastQuery(query);
		setActive(-1);
		setScrollTop(0);
	}
	React.useLayoutEffect(() => {
		if (scrollerRef.current != null) {
			scrollerRef.current.scrollTop = 0;
		}
	}, [query]);

	React.useLayoutEffect(() => {
		if (!pendingScrollRef.current || scrollerRef.current == null) {
			return;
		}
		pendingScrollRef.current = false;
		const first = rows.findIndex((row) => row.type === 'part' && row.entry.part.material != null);
		const section = first > 0 && rows[first - 1]?.type === 'section' ? first - 1 : first;
		scrollerRef.current.scrollTop = Math.max(0, offsets[section] ?? 0);
	}, [rows, offsets]);

	const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
		switch (event.key) {
			case 'ArrowDown':
			case 'ArrowUp': {
				event.preventDefault();
				const parts = rows.flatMap((row, index) => (row.type === 'part' || row.type === 'family' ? [index] : []));
				if (!parts.length) {
					return;
				}
				const position = parts.indexOf(active);
				const next = event.key === 'ArrowDown' ? Math.min(parts.length - 1, position + 1) : Math.max(0, position - 1);
				const index = parts[next] ?? -1;
				setActive(index);
				const top = offsets[index] ?? 0;
				const element = scrollerRef.current;
				if (element != null && (top < element.scrollTop || top + PART_ROW > element.scrollTop + element.clientHeight)) {
					element.scrollTop = Math.max(0, top - element.clientHeight / 2);
				}
				break;
			}
			case 'Enter': {
				const row = rows[active] ?? (rows[0]?.type === 'part' ? rows[0] : undefined);
				if (row?.type === 'part') {
					event.preventDefault();
					partsList.addCatalogPart(row.entry.pack, row.entry.part);
				} else if (row?.type === 'family') {
					event.preventDefault();
					catalog.toggleSection(row.key);
				}
				break;
			}
			case 'Escape':
				catalog.$query.set('');
				break;
			default:
		}
	};

	const listed = React.useMemo(() => {
		const set = new Set<string>();
		for (const part of Object.values(document.parts)) {
			if (part.origin != null) {
				set.add(`${part.origin.packId}/${part.definition.id}`);
			}
		}
		return set;
	}, [document.parts]);

	const rejected = loads.filter((load) => load.pack == null);

	const items: React.ReactNode[] = [];
	const first = Math.max(0, lowerBound(offsets, scrollTop) - OVERSCAN);
	const last = Math.min(rows.length, lowerBound(offsets, scrollTop + viewport) + OVERSCAN);
	for (let index = first; index < last; index += 1) {
		const row = rows[index];
		const top = offsets[index];
		if (row == null || top == null) {
			continue;
		}
		items.push(
			<div
				className="absolute inset-x-0 top-0"
				key={row.key}
				style={{ transform: `translateY(${String(top)}px)` }}
			>
				{row.type === 'pack' ? <div className="text-label text-ink-2 flex h-[26px] items-end px-3 pb-1 font-semibold">{row.label}</div> : null}
				{row.type === 'section' ? (
					<button
						aria-expanded={row.isOpen}
						className="text-ui text-ink hover:bg-hover mx-1.5 flex h-[26px] w-[calc(100%-12px)] items-center gap-1.5 rounded-sm px-1.5 text-left font-medium"
						data-testid="catalog-section"
						onClick={() => {
							catalog.toggleSection(row.section.key);
						}}
						type="button"
					>
						<svg
							aria-hidden
							className={cn('text-ink-2 shrink-0 transition-transform [transition-duration:var(--duration-fast)]', !row.isOpen && '-rotate-90')}
							fill="currentColor"
							height="8"
							viewBox="0 0 8 8"
							width="8"
						>
							<path d="M1 2.25h6L4 6Z" />
						</svg>
						<span className="min-w-0 flex-1 truncate">{row.section.label}</span>
						<span className="mono-tabular text-micro text-ink-2 font-normal">{row.section.items.length}</span>
					</button>
				) : null}
				{row.type === 'family' ? (
					<FamilyRow
						entries={row.entries}
						isActive={index === active}
						isOpen={row.isOpen}
						name={row.name}
						onToggle={() => {
							catalog.toggleSection(row.key);
						}}
					/>
				) : null}
				{row.type === 'part' ? (
					<CatalogRow
						entry={row.entry}
						isActive={index === active}
						isInFamily={row.isInFamily}
						isListed={listed.has(row.key)}
						onAdd={() => {
							partsList.addCatalogPart(row.entry.pack, row.entry.part);
						}}
					/>
				) : null}
			</div>
		);
	}

	const showsEmpty = isSearching && !results.length;

	return (
		<div
			className="flex min-h-0 flex-1 flex-col"
			data-testid="catalog-panel"
		>
			<div className="shrink-0 px-2 pb-1.5">
				<input
					aria-label="Search the Catalog"
					className="bg-control border-line-strong text-ui text-ink placeholder:text-ink-3 focus:border-accent-strong h-[26px] w-full rounded-md border px-2 outline-none!"
					data-testid="catalog-search"
					onChange={(event) => {
						catalog.$query.set(event.target.value);
					}}
					onKeyDown={onSearchKeyDown}
					placeholder="Search the Catalog"
					ref={searchRef}
					value={query}
				/>
			</div>
			{showsEmpty ? (
				<AskAgent query={query.trim()} />
			) : !packs.length ? (
				<p className="text-ui text-ink-2 px-3 py-2">No packs are loaded, so the Catalog is empty.</p>
			) : (
				<div
					className="min-h-0 flex-1 overflow-y-auto"
					onScroll={(event) => {
						setScrollTop(event.currentTarget.scrollTop);
					}}
					ref={scrollerRef}
				>
					<div
						className="relative"
						style={{ height: offsets[offsets.length - 1] ?? 0 }}
					>
						{items}
					</div>
				</div>
			)}
			{rejected.length > 0 ? (
				<p
					className="text-micro text-ink-2 border-line shrink-0 border-t px-3 py-1.5"
					title={rejected.map((load) => `${load.location}: ${load.issues.map((issue) => issue.message).join('; ')}`).join('\n')}
				>
					{rejected.length === 1 ? '1 pack could not load' : `${String(rejected.length)} packs could not load`}
				</p>
			) : null}
		</div>
	);
};

function lowerBound(sorted: number[], value: number): number {
	let low = 0;
	let high = sorted.length - 1;
	while (low < high) {
		const middle = (low + high) >> 1;
		if ((sorted[middle] ?? 0) < value) {
			low = middle + 1;
		} else {
			high = middle;
		}
	}
	return low;
}

const CatalogRow: React.FC<TCatalogRowProps> = React.memo(function CatalogRow(props) {
	const { entry, isListed, isActive, isInFamily, onAdd } = props;
	const { pack, part } = entry;
	const shell = useShellCx();
	const spec = keySpec(part);
	const name = isInFamily ? (catalogGroupOf(part)?.option ?? part.name) : part.name;

	return (
		<div
			className={cn('group/row hover:bg-hover mx-1.5 flex h-[44px] items-center gap-2 rounded-sm pr-1 pl-1.5', isActive && 'bg-hover', isInFamily && 'pl-6')}
			data-part-id={part.id}
			data-testid="catalog-part"
			onPointerDown={(event) => {
				if ((event.target as HTMLElement).closest('button') == null) {
					shell.drag.begin(event, { type: 'catalog-part', pack, definition: part }, part);
				}
			}}
			title={part.brand != null ? `${part.brand} ${part.name}` : part.name}
		>
			<PartThumb
				definition={part}
				height={28}
				origin={originOf(pack)}
				width={36}
			/>
			<div className="min-w-0 flex-1">
				<div className="text-ui text-ink line-clamp-2">{name}</div>
				{spec != null ? <div className="mono-tabular text-micro text-ink-2 truncate">{spec}</div> : null}
			</div>
			{isListed ? (
				<span
					aria-label="On the parts list"
					className="text-ink-2 shrink-0"
					title="On the parts list"
				>
					✓
				</span>
			) : null}
			<button
				aria-label={`Add ${part.name} to the list`}
				className="bg-control text-ink shadow-control hover:bg-hover active:bg-press grid size-[22px] shrink-0 place-items-center rounded-sm opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
				data-testid="catalog-add"
				onClick={onAdd}
				title="Add to the list, not placed"
				type="button"
			>
				<IconPlus size={12} />
			</button>
		</div>
	);
});

interface TCatalogRowProps {
	entry: TCatalogEntry;
	isListed: boolean;
	isActive: boolean;
	isInFamily: boolean;
	onAdd: () => void;
}

/** The versions one thing is sold in, folded into a row. Clicking it unfolds them, and each drags or adds like any part. */
const FamilyRow: React.FC<TFamilyRowProps> = (props) => {
	const { entries, name, isOpen, isActive, onToggle } = props;
	const first = entries[0];
	if (first == null) {
		return null;
	}
	return (
		<button
			aria-expanded={isOpen}
			className={cn('hover:bg-hover mx-1.5 flex h-[44px] w-[calc(100%-12px)] items-center gap-2 rounded-sm pr-1 pl-1.5 text-left', isActive && 'bg-hover')}
			data-testid="catalog-family"
			onClick={onToggle}
			type="button"
		>
			<PartThumb
				definition={first.part}
				height={28}
				origin={originOf(first.pack)}
				width={36}
			/>
			<span className="min-w-0 flex-1">
				<span className="text-ui text-ink line-clamp-2">{name}</span>
				<span className="mono-tabular text-micro text-ink-2 block truncate">{entries.length} options</span>
			</span>
			<svg
				aria-hidden
				className={cn('text-ink-2 mr-1.5 shrink-0 transition-transform [transition-duration:var(--duration-fast)]', !isOpen && '-rotate-90')}
				fill="currentColor"
				height="8"
				viewBox="0 0 8 8"
				width="8"
			>
				<path d="M1 2.25h6L4 6Z" />
			</svg>
		</button>
	);
};

interface TFamilyRowProps {
	entries: TCatalogEntry[];
	name: string;
	isOpen: boolean;
	isActive: boolean;
	onToggle: () => void;
}

/** An empty result says how to get the part: the exact words to give an agent, or a plain box for now */
export const AskAgent: React.FC<{ query: string }> = (props) => {
	const { query } = props;
	const shell = useShellCx();
	const isConnected = useFeatureState(shell.$isAgentConnected);
	const prompt = `Add ${query} to my Yadori catalog: [paste product link]`;

	return (
		<div
			className="flex flex-col gap-2.5 px-3 py-2"
			data-testid="catalog-empty"
		>
			<p className="text-body text-ink">Not in the Catalog yet. Your agent can add it from a product link.</p>
			<pre
				className="bg-control border-line mono-tabular text-ui text-ink rounded-md border p-2 break-words whitespace-pre-wrap"
				data-testid="catalog-prompt"
			>
				{prompt}
			</pre>
			<div className="flex items-center gap-2">
				<CopyButton text={prompt} />
				<span className="text-ui text-ink-2 flex items-center gap-1.5">
					<span className={cn('inline-block size-[7px] rounded-full', isConnected ? 'bg-ok' : 'border-ink-3 border')} />
					{isConnected ? 'Agent connected' : 'No agent connected'}
				</span>
			</div>
			<p className="text-ui text-ink-2">It reads the page and datasheet, draws the part from a photo and the real size, and leaves anything unconfirmed as unknown.</p>
			<AddPlainBox query={query} />
		</div>
	);
};

/** A part with nothing to connect with, on the parts list only */
export const AddPlainBox: React.FC<{ query: string }> = (props) => {
	const { query } = props;
	const { partsList, catalog } = usePanels();
	return (
		<TextButton
			className="self-start"
			data-testid="catalog-add-by-hand"
			onClick={() => {
				partsList.addTyped(query, 'needed', null);
				catalog.$query.set('');
			}}
		>
			Add “{query}” as a plain box
		</TextButton>
	);
};
