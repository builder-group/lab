import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { catalogGroupOf, isStrongMatch, keySpec, searchCatalog, type TCatalogEntry } from '@/modules/catalog/catalog-search';
import { formatFactValue } from '@/modules/inspector/format';
import { PartThumb } from '@/modules/parts/PartThumb';
import { CopyButton, TextButton } from '@/modules/inspector/kit';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { originOf, ownPartStarts, portKindsOf, useProjectCx } from '@/modules/project';
import { useShellCx } from '@/modules/shell';
import { addGroups, CABLES_AND_HOSES, connectsTo, drawnWithShelf, entryKey, kindName, noteFor, partTiles, recentEntries, tileName, tilesOf, type TAddGroup, type TAddTile } from './add-parts';
import type { TAddOrigin } from './AddCx';
import { useCanvasCx } from './CanvasProvider';
import { materialLook } from './looks';
import { RollDisc } from './Roll';
import type { TRoll } from './rolls';
import { portOf } from './scene';

const WIDTH = 340;
const MOST_HEIGHT = 560;
const COLUMNS = 2;
const SHELF_COLUMNS = 3;
const TILE_ROW = 122;
const SHELF_ROW = 90;
const LIST_ROW = 30;
const HEAD_ROW = 28;
const OVERSCAN_ROWS = 2;

type TRow = { type: 'head'; key: string; label: string } | { type: 'tiles'; key: string; tiles: TAddTile[]; isInFamily: boolean; isShelves: boolean; isList: boolean };

function heightOf(row: TRow): number {
	return row.type === 'head' ? HEAD_ROW : row.isList ? LIST_ROW : row.isShelves ? SHELF_ROW : TILE_ROW;
}

/** What's drawn with has no outline to tell it by, only its size, so it reads as a list where many fit at a glance */
function isDrawnWith(tile: TAddTile): boolean {
	return tile.type === 'part' ? tile.entry.part.material != null : tile.type === 'family' && tile.entries.every((entry) => entry.part.material != null);
}

function rowsOfTiles(key: string, tiles: TAddTile[], isInFamily = false, isShelves = false): TRow[] {
	const columns = isShelves ? SHELF_COLUMNS : COLUMNS;
	const rows: TRow[] = [];
	let index = 0;
	while (index < tiles.length) {
		const tile = tiles[index] as TAddTile;
		if (isDrawnWith(tile)) {
			rows.push({ type: 'tiles', key: `${key}:${String(index)}`, tiles: [tile], isInFamily, isShelves, isList: true });
			index += 1;
		} else {
			// Tiles keep to what's beside them, in the order they rank, up to what's drawn with
			const next = tiles.slice(index, index + columns).findIndex(isDrawnWith);
			const taken = tiles.slice(index, index + (next < 0 ? columns : next));
			rows.push({ type: 'tiles', key: `${key}:${String(index)}`, tiles: taken, isInFamily, isShelves, isList: false });
			index += taken.length;
		}
	}
	return rows;
}

/** The one way to add: search first, what's recent, then shelves with real drawings at a size you can recognise */
export const AddPanel: React.FC = () => {
	const cx = useCanvasCx();
	const origin = useFeatureState(cx.add.$origin);
	const shell = useShellCx();
	const isDragging = useFeatureState(shell.drag.$drag) != null;

	return origin != null && !isDragging ? (
		<OpenPanel
			key={origin.kind === 'rail' ? 'rail' : `${String(origin.client.x)}:${String(origin.client.y)}`}
			origin={origin}
		/>
	) : null;
};

const OpenPanel: React.FC<{ origin: TAddOrigin }> = (props) => {
	const { origin } = props;
	const cx = useCanvasCx();
	const { add } = cx;
	const shell = useShellCx();
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const document = useFeatureState(project.$document);
	const query = useFeatureState(add.$query);
	const path = useFeatureState(add.$path);
	const openings = useFeatureState(add.$openings);
	const panelRef = React.useRef<HTMLDivElement>(null);
	const searchRef = React.useRef<HTMLInputElement>(null);
	const scrollerRef = React.useRef<HTMLDivElement>(null);
	const [scrollTop, setScrollTop] = React.useState(add.scrollPosition);
	const [viewport, setViewport] = React.useState(480);
	const [active, setActive] = React.useState<string | null>(null);
	const [position, setPosition] = React.useState<{ left: number; top: number; maxHeight: number } | null>(null);

	// MARK: - What it shows

	const kinds = React.useMemo(() => portKindsOf(packs), [packs]);
	const wire = origin.kind === 'wire' ? origin : null;
	const scene = cx.scene;
	const fromPort = wire != null && scene != null ? (portOf(scene, wire.from)?.port ?? null) : null;
	const fromKind = fromPort != null ? kindName(packs, fromPort.kind) : null;
	const fits = React.useCallback(
		(entry: TCatalogEntry): boolean => {
			if (fromPort == null) {
				return true;
			}
			return connectsTo(entry.part, fromPort, kinds);
		},
		[fromPort, kinds]
	);

	const isSearching = query.trim() !== '';
	const found = React.useMemo(() => (isSearching ? searchCatalog(packs, query) : []), [isSearching, packs, query]);
	const groups = React.useMemo((): TAddGroup[] => {
		const all = addGroups(packs);
		return wire == null
			? all
			: all.flatMap((group) => {
					const shelves = group.shelves.flatMap((one): TAddTile[] => {
						if (one.type !== 'shelf') {
							return [];
						}
						const entries = one.entries.filter(fits);
						return entries.length > 0 ? [{ ...one, entries, sample: entries.find((entry) => entry.part.art != null) ?? entries[0] ?? null }] : [];
					});
					return shelves.length > 0 ? [{ ...group, shelves }] : [];
				});
	}, [packs, wire, fits]);

	const drawnWith = React.useMemo(() => drawnWithShelf(packs), [packs]);
	const shelf = path[0] === CABLES_AND_HOSES ? (drawnWith ?? undefined) : path[0] != null ? groups.flatMap((group) => group.shelves).find((one) => one.key === path[0]) : undefined;
	const shelfEntries = shelf?.type === 'shelf' ? shelf.entries : [];
	const family = path[1] != null ? tilesOf(shelfEntries).find((one) => one.key === path[1]) : undefined;

	const refused = isSearching && wire != null ? found.filter((entry) => !fits(entry) && entry.part.material == null) : [];
	const rows = React.useMemo((): TRow[] => {
		if (isSearching) {
			return rowsOfTiles('found', partTiles(found.filter(fits)));
		}
		if (family?.type === 'family') {
			return rowsOfTiles('family', partTiles(family.entries), true);
		}
		if (shelf != null) {
			return rowsOfTiles('shelf', tilesOf(shelfEntries));
		}
		const recents = recentEntries(packs).filter(fits);
		return [
			...(recents.length > 0 ? [{ type: 'head' as const, key: 'recent', label: 'Recent' }, ...rowsOfTiles('recent', partTiles(recents))] : []),
			...groups.flatMap((group): TRow[] => [...(group.label != null ? [{ type: 'head' as const, key: `head:${group.label}`, label: group.label }] : []), ...rowsOfTiles(`group:${group.label ?? ''}`, group.shelves, false, true)])
		];
		// `shelfEntries` follows `shelf`
		// eslint-disable-next-line react-hooks/exhaustive-deps -- It's derived from `shelf` on each render
	}, [isSearching, found, fits, family, shelf, packs, groups]);

	const offsets = React.useMemo(() => {
		const list: number[] = [];
		let top = 0;
		for (const row of rows) {
			list.push(top);
			top += heightOf(row);
		}
		list.push(top);
		return list;
	}, [rows]);

	const grid = React.useMemo(() => rows.flatMap((row) => (row.type === 'tiles' ? [row] : [])), [rows]);
	const firstTile = grid[0]?.tiles[0] ?? null;
	// Enter only takes what it can't be wrong about unseen. Anything else it just points at, for a second Enter or the arrows.
	// What's drawn with is told apart by its size, so a word many of them go by, such as `hose`, doesn't say which
	const isTopSure = React.useMemo(() => {
		if (!isSearching || firstTile?.type !== 'part' || !isStrongMatch(firstTile.entry, query)) {
			return false;
		}
		const isTheName = firstTile.entry.part.name.toLowerCase() === query.trim().toLowerCase();
		return firstTile.entry.part.material == null || isTheName || !grid.flatMap((row) => row.tiles).some((tile) => tile !== firstTile && (tile.type === 'part' ? isStrongMatch(tile.entry, query) : tile.entries.some((entry) => isStrongMatch(entry, query))));
	}, [firstTile, grid, isSearching, query]);

	// A rating the checks already suggest for this project, by what its family calls that version. Words and numbers are the core's.
	const analysis = useFeatureState(project.$analysis);
	const suggested = React.useMemo(() => {
		const byOption = new Map<string, string>();
		for (const suggestion of analysis?.suggestions ?? []) {
			if (!suggestion.isHandPicked && suggestion.value != null && suggestion.value.value != null) {
				byOption.set(formatFactValue(suggestion.value.value, suggestion.value.unit), suggestion.summary);
			}
		}
		return byOption;
	}, [analysis]);

	const listed = React.useMemo(() => {
		const set = new Set<string>();
		for (const part of Object.values(document.parts)) {
			if (part.origin != null) {
				set.add(`${part.origin.packId}/${part.definition.id}`);
			}
		}
		return set;
	}, [document.parts]);

	// MARK: - Where it sits

	React.useLayoutEffect(() => {
		const element = panelRef.current;
		if (element == null) {
			return;
		}
		const margin = 8;
		const height = window.innerHeight;
		if (origin.kind === 'rail') {
			const rail = window.document.querySelector('[data-testid=tool-rail]')?.getBoundingClientRect();
			const left = (rail?.right ?? 44) + margin;
			const top = (rail?.top ?? 38) + margin;
			setPosition({ left, top, maxHeight: Math.min(MOST_HEIGHT, height - top - margin) });
			return;
		}
		const fullHeight = Math.min(MOST_HEIGHT, height - margin * 2);
		const left = Math.max(margin, Math.min(origin.client.x + 14, window.innerWidth - WIDTH - margin));
		const top = Math.max(margin, Math.min(origin.client.y - 28, height - fullHeight - margin));
		setPosition({ left, top, maxHeight: fullHeight });
	}, [origin]);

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
		element.scrollTop = add.scrollPosition;
		return () => {
			observer.disconnect();
		};
		// Only on opening: from then on the list scrolls as it's used
		// eslint-disable-next-line react-hooks/exhaustive-deps -- Reads where it was, once
	}, []);

	React.useEffect(() => {
		searchRef.current?.focus();
		searchRef.current?.select();
		return () => {
			if (window.document.activeElement == null || window.document.activeElement === window.document.body) {
				shell.focusWork();
			}
		};
	}, [shell, openings]);

	// A press anywhere else closes it, and goes on to do what it would have done
	React.useEffect(() => {
		const onPress = (event: PointerEvent): void => {
			if (panelRef.current?.contains(event.target as Node) !== true && (event.target as Element).closest('[data-add-button], [data-testid=empty-add]') == null) {
				add.close();
			}
		};
		window.addEventListener('pointerdown', onPress, true);
		return () => {
			window.removeEventListener('pointerdown', onPress, true);
		};
	}, [add]);

	// MARK: - Actions

	const goTo = (next: string[]): void => {
		add.$path.set(next);
		add.rememberScroll(0);
		setScrollTop(0);
		setActive(null);
		if (scrollerRef.current != null) {
			scrollerRef.current.scrollTop = 0;
		}
	};

	const pressTile = (tile: TAddTile, isGoingOn = false): void => {
		if (tile.type === 'shelf') {
			goTo([tile.key]);
		} else if (tile.type === 'family') {
			goTo([path[0] ?? '', tile.key]);
		} else {
			add.pick(tile.entry, isGoingOn);
		}
	};

	const moveActive = (dx: number, dy: number): void => {
		const at = grid.findIndex((row) => row.tiles.some((tile) => tile.key === active));
		if (at < 0) {
			setActive(firstTile?.key ?? null);
			return;
		}
		const row = grid[at];
		const column = row?.tiles.findIndex((tile) => tile.key === active) ?? 0;
		const next = dy !== 0 ? grid[at + dy] : row;
		const tile = next?.tiles[Math.min(column + dx, next.tiles.length - 1)] ?? (dx > 0 ? grid[at + 1]?.tiles[0] : dx < 0 ? grid[at - 1]?.tiles.at(-1) : null);
		if (tile != null && column + dx >= 0) {
			setActive(tile.key);
			const rowIndex = rows.findIndex((one) => one.type === 'tiles' && one.tiles.includes(tile));
			const top = offsets[rowIndex] ?? 0;
			const high = rows[rowIndex] != null ? heightOf(rows[rowIndex]) : TILE_ROW;
			const element = scrollerRef.current;
			if (element != null && (top < element.scrollTop || top + high > element.scrollTop + element.clientHeight)) {
				element.scrollTop = Math.max(0, top - element.clientHeight / 2 + high / 2);
			}
		}
	};

	const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
		const walkedTo = grid.flatMap((row) => row.tiles).find((one) => one.key === active);
		const tile = walkedTo ?? (isTopSure ? firstTile : null);
		switch (event.key) {
			case 'ArrowDown':
			case 'ArrowUp':
				event.preventDefault();
				moveActive(0, event.key === 'ArrowDown' ? 1 : -1);
				break;
			case 'ArrowLeft':
			case 'ArrowRight':
				if (active != null || !isSearching) {
					event.preventDefault();
					moveActive(event.key === 'ArrowRight' ? 1 : -1, 0);
				}
				break;
			case 'Enter':
				event.preventDefault();
				if (tile?.type === 'part' && (event.metaKey || event.ctrlKey)) {
					add.addToList(tile.entry);
				} else if (tile != null) {
					pressTile(tile, event.shiftKey);
				} else {
					setActive(firstTile?.key ?? null);
				}
				break;
			case 'Backspace':
				if (query === '' && path.length > 0) {
					event.preventDefault();
					goTo(path.slice(0, -1));
				}
				break;
			case 'Escape':
				event.preventDefault();
				add.close();
				break;
			default:
		}
	};

	// MARK: - UI

	const showsEmpty = isSearching && !grid.length;
	const title = family?.type === 'family' ? family.name : shelf?.type === 'shelf' ? shelf.label : null;
	const topEntry = firstTile?.type === 'part' ? firstTile.entry : null;
	const note = isSearching ? noteFor(topEntry, topEntry != null ? (catalogGroupOf(topEntry.part)?.name ?? null) : null) : family?.type === 'family' ? noteFor(family.entries[0] ?? null, family.name) : shelf?.type === 'shelf' ? noteFor(shelf.entries[0] ?? null, null) : null;
	const first = Math.max(0, lowerBound(offsets, scrollTop) - OVERSCAN_ROWS);
	const last = Math.min(rows.length, lowerBound(offsets, scrollTop + viewport) + OVERSCAN_ROWS);

	return (
		<div
			aria-label="Add a part"
			className="bg-control border-line-strong shadow-popover canvas-pop fixed z-40 flex flex-col overflow-hidden rounded-lg border"
			data-testid="add-panel"
			onMouseDown={(event) => {
				// The search keeps focus, so the next key still types and Esc still closes
				if (!(event.target instanceof HTMLInputElement)) {
					event.preventDefault();
				}
			}}
			onPointerDown={(event) => {
				event.stopPropagation();
			}}
			ref={panelRef}
			role="dialog"
			style={{ left: position?.left ?? 0, top: position?.top ?? 0, width: WIDTH, height: position?.maxHeight ?? MOST_HEIGHT, opacity: position != null ? 1 : 0 }}
		>
			<div className="shrink-0 p-2 pb-1.5">
				<input
					aria-label="Search parts"
					autoFocus
					className="bg-canvas border-line-strong text-body text-ink placeholder:text-ink-3 focus:border-accent-strong h-[30px] w-full rounded-md border px-2.5 outline-none!"
					data-testid="add-search"
					onChange={(event) => {
						add.$query.set(event.target.value);
						add.rememberScroll(0);
						setScrollTop(0);
						setActive(null);
						if (scrollerRef.current != null) {
							scrollerRef.current.scrollTop = 0;
						}
					}}
					onKeyDown={onKeyDown}
					placeholder={wire != null ? 'What does it go to?' : 'Search parts'}
					ref={searchRef}
					value={query}
				/>
			</div>
			{title != null && !isSearching ? (
				<nav aria-label="Where you are" className="text-ui mx-2 mb-1 flex h-[24px] shrink-0 items-center gap-0.5" data-testid="add-crumbs">
					<button
						className="text-ink-2 hover:bg-hover hover:text-ink flex h-[22px] shrink-0 items-center gap-1 rounded-sm px-1"
						data-testid={family != null ? 'add-top' : 'add-back'}
						onClick={() => {
							goTo([]);
						}}
						type="button"
					>
						<svg aria-hidden className="shrink-0" height={10} viewBox="0 0 10 10" width={10}>
							<path d="M6.5 1.5 3 5l3.5 3.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
						</svg>
						All parts
					</button>
					{family != null && shelf?.type === 'shelf' ? (
						<>
							<span aria-hidden className="text-ink-3">
								/
							</span>
							<button
								className="text-ink-2 hover:bg-hover hover:text-ink h-[22px] shrink-0 rounded-sm px-1"
								data-testid="add-back"
								onClick={() => {
									goTo(path.slice(0, 1));
								}}
								type="button"
							>
								{shelf.label}
							</button>
						</>
					) : null}
					<span aria-hidden className="text-ink-3">
						/
					</span>
					<span className="text-ink min-w-0 truncate px-1 font-medium" data-testid="add-here">
						{title}
					</span>
				</nav>
			) : null}
			{note != null ? (
				<p className="text-ui text-ink-2 shrink-0 px-3 pb-1.5" data-testid="add-note">
					{note}
				</p>
			) : null}
			{fromKind != null && !isSearching && path.length === 0 ? (
				<p className="text-ui text-ink-2 shrink-0 px-3 pb-1" data-testid="add-wire-note">
					Only what connects to {fromKind} is listed.
				</p>
			) : null}
			{showsEmpty && refused.length === 0 ? (
				<div className="min-h-0 flex-1 overflow-y-auto">
					<NotInCatalog
						fits={fits}
						isOnWire={wire != null}
						query={query.trim()}
					/>
				</div>
			) : (
				<div
					className="min-h-0 flex-1 overflow-y-auto"
					onScroll={(event) => {
						add.rememberScroll(event.currentTarget.scrollTop);
						setScrollTop(event.currentTarget.scrollTop);
					}}
					ref={scrollerRef}
				>
					<div className="relative" style={{ height: offsets.at(-1) ?? 0 }}>
						{rows.slice(first, last).map((row, index) => (
							<div
								className="absolute inset-x-0 top-0"
								key={row.key}
								style={{ transform: `translateY(${String(offsets[first + index] ?? 0)}px)` }}
							>
								{row.type === 'head' ? (
									<div className="text-label text-ink-2 flex h-[28px] items-end px-3 pb-1 font-semibold">{row.label}</div>
								) : (
									<div className={cn('px-2', !row.isList && 'grid gap-1', !row.isList && (row.isShelves ? 'grid-cols-3' : 'grid-cols-2'))}>
										{row.tiles.map((tile) => (
											<Tile
												isActive={tile.key === (active ?? (isTopSure ? firstTile?.key : null))}
												isInFamily={row.isInFamily}
												isList={row.isList}
												isListed={tile.type === 'part' && listed.has(entryKey(tile.entry))}
												suggestedBecause={(row.isInFamily || isSearching) && tile.type === 'part' ? (suggested.get(catalogGroupOf(tile.entry.part)?.option ?? '') ?? null) : null}
												key={tile.key}
												onPress={(isGoingOn) => {
													pressTile(tile, isGoingOn);
												}}
												tile={tile}
												canDrag={origin.kind === 'rail'}
											/>
										))}
									</div>
								)}
							</div>
						))}
					</div>
					{refused.length > 0 && fromKind != null ? (
						<div className="border-line text-ui text-ink-3 border-t px-3 py-1.5" data-testid="add-refused">
							<div className="text-ink-2">Doesn't connect to {fromKind}</div>
							{refused.slice(0, 6).map((entry) => (
								<div className="truncate" key={entryKey(entry)}>
									{entry.part.name}
								</div>
							))}
							{refused.length > 6 ? <div>and {refused.length - 6} more</div> : null}
						</div>
					) : null}
				</div>
			)}
			{origin.kind === 'rail' && grid.some((row) => row.tiles.some((tile) => tile.type !== 'shelf')) ? (
				<p className="border-line text-micro text-ink-2 shrink-0 border-t px-3 py-1" data-testid="add-foot">
					{grid.every((row) => row.isList) ? 'Press one to draw with it.' : 'Press to place. Hold ⇧ to add another.'}
				</p>
			) : null}
		</div>
	);
};

/** Nothing found: one quiet step makes it a part they can wire, by saying what it connects with. The agent's way is one press further. */
const NotInCatalog: React.FC<{ query: string; isOnWire: boolean; fits: (entry: TCatalogEntry) => boolean }> = (props) => {
	const { query, isOnWire, fits } = props;
	const cx = useCanvasCx();
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const [isAsking, setIsAsking] = React.useState(false);
	const starts = ownPartStarts(packs).filter(fits);

	return (
		<div className="flex flex-col gap-1.5 px-3 py-2" data-testid="add-own">
			<p className="text-body text-ink">Not in the Catalog yet. Add “{query}” as your own part. What does it connect with?</p>
			<div className="-mx-1 flex flex-col">
				{starts.map((start) => (
					<button
						className="hover:bg-hover active:bg-press flex min-h-[30px] items-baseline gap-2 rounded-sm px-1 py-1 text-left"
						data-testid="add-own-start"
						key={start.part.id}
						onClick={() => {
							cx.add.pickOwn(query, start);
						}}
						type="button"
					>
						<span className="text-ui text-ink shrink-0 font-medium">{start.label}</span>
						<span className="text-ui text-ink-2 min-w-0">{start.connects}</span>
					</button>
				))}
			</div>
			<div className="flex flex-col items-start gap-1">
				<TextButton
					onClick={() => {
						setIsAsking(!isAsking);
					}}
				>
					Have a product link?
				</TextButton>
			</div>
			{isAsking ? (
				<div className="-mx-3">
					<AskAgent query={query} />
				</div>
			) : null}
			{!isAsking && !isOnWire ? <AddPlainBox query={query} /> : null}
		</div>
	);
};

/** The exact words to give an agent, or a plain box for now */
const AskAgent: React.FC<{ query: string }> = (props) => {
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
const AddPlainBox: React.FC<{ query: string }> = (props) => {
	const { query } = props;
	const cx = useCanvasCx();
	const { partsList } = usePanels();

	return (
		<TextButton
			className="self-start"
			data-testid="catalog-add-by-hand"
			onClick={() => {
				partsList.addTyped(query, 'needed', null);
				cx.add.close();
			}}
		>
			Add “{query}” as a plain box
		</TextButton>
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

/** A roll as a tile shows it. What's cut to length has no outline to draw. */
function tileRoll(definition: TCatalogEntry['part'], kinds: Map<string, Parameters<typeof materialLook>[2] extends Map<string, infer TKind> ? TKind : never>): TRoll {
	return { materialId: definition.id, name: definition.name, shortName: definition.name, definition, look: materialLook(definition, null, kinds), lengths: [], rollLength: null, left: null, demands: [], used: 0, rollCount: 0, isEstimate: false };
}

const TileDrawing: React.FC<{ entry: TCatalogEntry; isSmall: boolean; size?: number }> = (props) => {
	const { entry, isSmall, size } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	if (entry.part.material != null) {
		return (
			<RollDisc
				left={null}
				roll={tileRoll(entry.part, portKindsOf(packs))}
				size={size ?? (isSmall ? 36 : 52)}
			/>
		);
	}

	return (
		<PartThumb
			definition={entry.part}
			height={isSmall ? 44 : 64}
			origin={originOf(entry.pack)}
			width={isSmall ? 84 : 138}
		/>
	);
};

const Tile: React.FC<TTileProps> = (props) => {
	const { tile, isActive, isListed, isInFamily, isList, canDrag, suggestedBecause, onPress } = props;
	const cx = useCanvasCx();
	const shell = useShellCx();
	const sample = tile.type === 'shelf' ? tile.sample : tile.type === 'family' ? (tile.entries[0] ?? null) : tile.entry;
	const name = tile.type === 'shelf' ? tile.label : tile.type === 'family' ? tile.name : tileName(tile, isInFamily);
	const under = tile.type === 'shelf' ? String(tile.entries.length) : tile.type === 'family' ? `${String(tile.entries.length)} options` : keySpec(tile.entry.part);
	const entry = tile.type === 'part' ? tile.entry : null;
	const pressRef = React.useRef<{ x: number; y: number } | null>(null);
	const isShelf = tile.type === 'shelf';
	const toList =
		entry != null && canDrag ? (
			<button
				aria-label={`Add ${entry.part.name} to the parts list, not placed`}
				className={cn('bg-control text-ink shadow-control text-label hover:bg-hover active:bg-press h-[20px] rounded-sm px-1.5 font-medium whitespace-nowrap opacity-0 group-hover/tile:opacity-100 focus-visible:opacity-100', isList ? 'absolute top-[5px] right-1' : 'absolute top-1 right-1')}
				data-testid="add-to-list"
				onClick={(event) => {
					event.stopPropagation();
					cx.add.addToList(entry);
				}}
				title="On the parts list only, not placed"
				type="button"
			>
				List only
			</button>
		) : null;
	const press = {
		onClick: (event: React.MouseEvent): void => {
			const pressed = pressRef.current;
			if (pressed == null || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < 4) {
				onPress(event.shiftKey);
			}
		},
		onPointerDown: (event: React.PointerEvent): void => {
			pressRef.current = { x: event.clientX, y: event.clientY };
			if (entry != null && canDrag && (event.target as Element).closest('button') == null) {
				shell.drag.begin(event, { type: 'catalog-part', pack: entry.pack, definition: entry.part }, entry.part);
			}
		}
	};
	const testId = tile.type === 'shelf' ? 'add-shelf' : tile.type === 'family' ? 'add-family' : 'add-result';
	const title = suggestedBecause ?? (entry != null ? (entry.part.brand != null ? `${entry.part.brand} ${entry.part.name}` : entry.part.name) : undefined);

	if (isList) {
		return (
			<div
				className={cn('group/tile relative flex h-[30px] items-center gap-2 rounded-sm pr-1.5 pl-1 text-left select-none', isActive ? 'bg-hover ring-accent-strong ring-1' : 'hover:bg-hover active:bg-press')}
				data-active={isActive}
				data-part-id={entry?.part.id}
				data-testid={testId}
				role="button"
				title={title}
				{...press}
			>
				<span className="grid size-[22px] shrink-0 place-items-center">{sample != null ? <TileDrawing entry={sample} isSmall size={22} /> : null}</span>
				<span className="text-ui text-ink max-w-[62%] min-w-0 shrink-0 truncate">{name}</span>
				{isListed ? (
					<span aria-label="On the parts list" className="text-ink-2 text-micro -ml-1 shrink-0" title="On the parts list">
						✓
					</span>
				) : null}
				{under != null ? <span className="mono-tabular text-micro text-ink-2 min-w-0 flex-1 truncate text-right group-hover/tile:opacity-0" title={under}>{under}</span> : null}
				{toList}
			</div>
		);
	}

	return (
		<div
			className={cn('group/tile relative flex flex-col rounded-md p-1.5 text-left select-none', isShelf ? 'h-[86px]' : 'h-[118px]', isActive ? 'bg-hover ring-accent-strong ring-1' : 'hover:bg-hover active:bg-press')}
			data-active={isActive}
			data-part-id={entry?.part.id}
			data-testid={testId}
			role="button"
			title={title}
			{...press}
		>
			<div className={cn('grid shrink-0 place-items-center', isShelf ? 'h-[44px]' : 'h-[64px]')}>{sample != null ? <TileDrawing entry={sample} isSmall={isShelf} /> : null}</div>
			<div className={cn('text-ink mt-1 leading-[15px]', isShelf ? 'text-label -mx-1 truncate text-center' : 'text-ui line-clamp-2')}>{name}</div>
			{suggestedBecause != null ? (
				<div className="text-micro text-accent-strong mt-0.5 truncate font-medium" data-testid="add-suggested">
					Suggested here
				</div>
			) : under != null ? (
				<div className={cn('mono-tabular text-micro text-ink-2 mt-0.5 truncate', isShelf && 'text-center')}>{under}</div>
			) : null}
			{isListed ? (
				<span aria-label="On the parts list" className="text-ink-2 text-micro absolute top-1 left-1.5" title="On the parts list">
					✓
				</span>
			) : null}
			{toList}
		</div>
	);
};

interface TTileProps {
	tile: TAddTile;
	isActive: boolean;
	isListed: boolean;
	isInFamily: boolean;
	isList: boolean;
	canDrag: boolean;
	/** The core's words for why this version is the one it suggests for this project */
	suggestedBecause: string | null;
	onPress: (isGoingOn: boolean) => void;
}
