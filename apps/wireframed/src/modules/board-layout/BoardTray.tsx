import React from 'react';
import { Button, CommitInput, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import { BUILD_FAMILIES, loadComponentMeta, type ComponentMeta, type PaletteEntry } from '@/modules/catalog';
import type { BoardPart } from './parts';
import { CATEGORY_LABELS, catalogueParts, filterLibrary } from './parts';
import type { Board, BoardItem, BoardSheet, UnitSystem } from './types';
import { formatSize } from './units';
import { categoryTint } from './drawing';

export type TrayTab = 'place' | 'boards' | 'library';

/** Something that can be dragged off the tray or armed to place by clicking. */
export interface TrayPart {
	key: string;
	label: string;
	widthMm: number;
	heightMm: number;
	category: string;
	part?: BoardPart;
	entry?: PaletteEntry;
}

const trayRow = 'hover:bg-muted flex w-full cursor-grab items-center gap-2 rounded px-2 py-1 text-left text-sm';

function PartDot(props: { category: string }) {
	return <span aria-hidden className="border-border h-3 w-3 shrink-0 rounded-sm border" style={{ background: categoryTint(props.category) }} />;
}

interface Group {
	id: string;
	parts: BoardPart[];
}

function groupByComponent(parts: BoardPart[]): Group[] {
	const groups = new Map<string, BoardPart[]>();
	for (const part of parts) groups.set(part.componentId, [...(groups.get(part.componentId) ?? []), part]);
	return [...groups].map(([id, members]) => ({ id, parts: members }));
}

function byCategory(parts: BoardPart[]): [string, BoardPart[]][] {
	const groups = new Map<string, BoardPart[]>();
	for (const part of parts) groups.set(part.category, [...(groups.get(part.category) ?? []), part]);
	return Object.keys(CATEGORY_LABELS).flatMap((category) => {
		const members = groups.get(category);
		return members ? [[category, members] as [string, BoardPart[]]] : [];
	});
}

const asTrayPart = (part: BoardPart): TrayPart => ({ key: part.node.id, label: part.label, widthMm: part.widthMm, heightMm: part.heightMm, category: part.category, part });

function PlaceTab(props: {
	toPlace: BoardPart[];
	elsewhere: BoardPart[];
	skipped: BoardPart[];
	orphanCount: number;
	placedCount: number;
	units: UnitSystem;
	activeBoardName: string;
	armedKey: string | null;
	onPlaceAll: () => void;
	onDragStart: (parts: TrayPart[], event: React.PointerEvent) => void;
	onPartMenu: (part: BoardPart[], event: React.MouseEvent) => void;
	onRestore: (nodeId: string) => void;
	onShowOrphans: () => void;
}) {
	const { toPlace, elsewhere, skipped, orphanCount, placedCount, units, activeBoardName, armedKey, onPlaceAll, onDragStart, onPartMenu, onRestore, onShowOrphans } = props;
	const [query, setQuery] = React.useState('');
	const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
	const needle = query.trim().toLowerCase();
	const matches = (part: BoardPart) => !needle || part.label.toLowerCase().includes(needle) || part.componentId.includes(needle);
	const shown = toPlace.filter(matches);
	const total = placedCount + toPlace.length;
	const isEmpty = total === 0;
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="border-border space-y-2 border-b p-3">
				<p className="text-sm font-medium">{toPlace.length === 0 ? (isEmpty ? 'Nothing to place yet' : 'Everything is placed') : `${toPlace.length} to place`}</p>
				{!isEmpty ? (
					<div role="progressbar" aria-label="Board parts placed" aria-valuemin={0} aria-valuemax={total} aria-valuenow={placedCount} className="bg-secondary h-1.5 overflow-hidden rounded">
						<div className="bg-primary h-full" style={{ width: `${(placedCount / total) * 100}%` }} />
					</div>
				) : null}
				{toPlace.length > 0 ? (
					<>
						<Button variant="primary" className="w-full" onClick={onPlaceAll}>
							Place all on {activeBoardName}
						</Button>
						<input aria-label="Find a part" placeholder="Find a part…" className={inputClass} value={query} onChange={(event) => setQuery(event.target.value)} />
					</>
				) : null}
			</div>
			<div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2">
				{isEmpty ? (
					<div className="p-2">
						<p className="text-sm font-medium">No board parts on the schematic yet</p>
						<p className="text-muted-foreground text-xs">Chargers, fuses, busbars, inverters and batteries you add to the schematic appear here to place.</p>
					</div>
				) : toPlace.length === 0 ? (
					<p className="text-muted-foreground p-2 text-xs">
						<b>Every board part is on a board.</b> Add one to the schematic and it shows up here to place.
					</p>
				) : shown.length === 0 ? (
					<p className="text-muted-foreground p-2 text-xs">No part matches “{query}”.</p>
				) : null}
				{byCategory(shown).map(([category, parts]) => (
					<section key={category}>
						<h3 className="text-muted-foreground px-2 pb-1 text-xs font-medium">{CATEGORY_LABELS[category]}</h3>
						{groupByComponent(parts).map((group) => {
							const first = group.parts[0] as BoardPart;
							const isOpen = expanded.has(group.id);
							const armed = armedKey !== null && group.parts.some((part) => part.node.id === armedKey);
							const size = first.genericSize ? 'size unknown' : formatSize(first.widthMm, first.heightMm, units);
							return (
								<div key={group.id}>
									<div className={cn(trayRow, armed && 'bg-muted ring-primary ring-1')} data-tray-part={first.label} title={first.genericSize ? 'No catalogue size — set its real size once it is placed.' : `Place ${first.label}`} onPointerDown={(event) => onDragStart(group.parts.map(asTrayPart), event)}>
										<PartDot category={category} />
										<span className="min-w-0 flex-1">
											<span className="block truncate">
												{first.label}
												{group.parts.length > 1 ? ` × ${group.parts.length}` : ''}
											</span>
											<span className="text-muted-foreground block truncate text-xs">{size}</span>
										</span>
										{group.parts.length > 1 ? (
											<button
												type="button"
												className="text-muted-foreground hover:text-foreground text-xs"
												aria-label={isOpen ? 'Hide each one' : 'Show each one'}
												title={isOpen ? 'Hide each one' : 'Show each one'}
												onPointerDown={(event) => event.stopPropagation()}
												onClick={() =>
													setExpanded((current) => {
														const next = new Set(current);
														if (next.has(group.id)) next.delete(group.id);
														else next.add(group.id);
														return next;
													})
												}
											>
												{isOpen ? '▾' : '▸'}
											</button>
										) : null}
										<button type="button" aria-label={`Options for ${first.label}`} className="text-muted-foreground hover:text-foreground px-1" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => onPartMenu(group.parts, event)}>
											⋯
										</button>
									</div>
									{isOpen
										? group.parts.map((part) => (
												<div key={part.node.id} className={cn(trayRow, 'pl-7')} onPointerDown={(event) => onDragStart([asTrayPart(part)], event)}>
													<span className="min-w-0 flex-1 truncate text-xs">{part.label}</span>
													<button type="button" aria-label={`Options for ${part.label}`} className="text-muted-foreground px-1" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => onPartMenu([part], event)}>
														⋯
													</button>
												</div>
											))
										: null}
								</div>
							);
						})}
					</section>
				))}
				{orphanCount > 0 ? (
					<button type="button" className="text-warning w-full px-2 text-left text-xs underline" onClick={onShowOrphans}>
						{orphanCount} {orphanCount === 1 ? 'part' : 'parts'} on boards {orphanCount === 1 ? 'is' : 'are'} no longer in the schematic
					</button>
				) : null}
				{elsewhere.length > 0 ? (
					<section>
						<h3 className="text-muted-foreground px-2 text-xs font-medium">Usually mounted elsewhere</h3>
						<p className="text-muted-foreground px-2 pb-1 text-xs">Panels, loads, the alternator — real hardware that isn't screwed to a board. Not counted above; place them if you want them drawn.</p>
						{elsewhere.filter(matches).map((part) => (
							<div key={part.node.id} className={trayRow} data-tray-part={part.label} onPointerDown={(event) => onDragStart([asTrayPart(part)], event)}>
								<PartDot category={part.category} />
								<span className="min-w-0 flex-1">
									<span className="block truncate">{part.label}</span>
									<span className="text-muted-foreground block truncate text-xs">{part.reason}</span>
								</span>
								<button type="button" aria-label={`Options for ${part.label}`} className="text-muted-foreground px-1" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => onPartMenu([part], event)}>
									⋯
								</button>
							</div>
						))}
					</section>
				) : null}
				{skipped.length > 0 ? (
					<section>
						<h3 className="text-muted-foreground px-2 text-xs font-medium">Not going on a board</h3>
						<p className="text-muted-foreground px-2 pb-1 text-xs">Parts you said don't belong on a board.</p>
						{skipped.map((part) => (
							<div key={part.node.id} className="flex items-center gap-2 px-2 py-1 text-sm">
								<span className="min-w-0 flex-1 truncate">{part.label}</span>
								<Button variant="ghost" className="h-7 px-2" onClick={() => onRestore(part.node.id)}>
									Restore
								</Button>
							</div>
						))}
					</section>
				) : null}
			</div>
			<p className="border-border text-muted-foreground border-t p-2 text-xs">
				Drag a part onto a board, or click it and click where it goes. <kbd>R</kbd> turns it.
			</p>
		</div>
	);
}

function BoardsTab(props: {
	sheet: BoardSheet;
	units: UnitSystem;
	zones: { id: string; label: string; partCount: number; hasBoard: boolean }[];
	hiddenParts: Set<string>;
	onTogglePartsHidden: (boardId: string) => void;
	onActivate: (boardId: string) => void;
	onNewBoard: () => void;
	onDraw: () => void;
	onFromZone: (zoneId: string) => void;
	onRename: (boardId: string, name: string) => void;
	onBoardMenu: (board: Board, event: React.MouseEvent) => void;
	onSelectItem: (item: BoardItem) => void;
	badItems: (board: Board) => number;
}) {
	const { sheet, units, zones, hiddenParts, onTogglePartsHidden, onActivate, onNewBoard, onDraw, onFromZone, onRename, onBoardMenu, onSelectItem, badItems } = props;
	const [renaming, setRenaming] = React.useState<string | null>(null);
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="border-border flex flex-wrap gap-2 border-b p-3">
				<Button onClick={onNewBoard}>New board</Button>
				<Button title="Draw a board — click its corners (P)" onClick={onDraw}>
					Draw a board
				</Button>
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto p-2">
				{sheet.boards.map((board) => {
					const isActive = board.id === sheet.activeBoardId;
					const problems = badItems(board);
					const isHidden = hiddenParts.has(board.id);
					return (
						<section key={board.id} className={cn('border-border mb-2 rounded border', isActive && 'ring-primary ring-1')} data-board-row={board.name}>
							<div className="flex items-center gap-1 p-2" onClick={() => onActivate(board.id)}>
								{renaming === board.id ? (
									<CommitInput
										aria-label="Board name"
										value={board.name}
										onCommit={(name) => {
											onRename(board.id, name);
											setRenaming(null);
										}}
									/>
								) : (
									<button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-medium" onDoubleClick={() => setRenaming(board.id)} title={isActive ? 'Parts are placed here' : board.name}>
										{board.name}
									</button>
								)}
								<span className="text-muted-foreground shrink-0 text-xs">
									{board.items.length} {board.items.length === 1 ? 'part' : 'parts'}
								</span>
								{problems > 0 ? (
									<span className="text-destructive shrink-0 text-xs" title={`${problems} parts need attention`}>
										⚠ {problems}
									</span>
								) : null}
								<button type="button" className="text-muted-foreground px-1 text-xs" aria-label={isHidden ? 'Show parts' : 'Hide parts'} title={isHidden ? 'Show parts' : 'Hide parts'} onClick={() => onTogglePartsHidden(board.id)}>
									{isHidden ? '▸' : '▾'}
								</button>
								<button type="button" className="text-muted-foreground px-1" aria-label={`${board.name} options`} onClick={(event) => onBoardMenu(board, event)}>
									⋯
								</button>
							</div>
							{isHidden ? null : board.items.length === 0 ? (
								<p className="text-muted-foreground px-2 pb-2 text-xs">Nothing on this board yet.</p>
							) : (
								<ul className="px-1 pb-1">
									{board.items.map((item) => (
										<li key={item.id}>
											<button type="button" className="hover:bg-muted flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-xs" onClick={() => onSelectItem(item)}>
												<PartDot category={item.category ?? 'other'} />
												<span className="min-w-0 flex-1 truncate">{item.label}</span>
												<span className="text-muted-foreground shrink-0">{formatSize(item.widthMm, item.heightMm, units)}</span>
											</button>
										</li>
									))}
								</ul>
							)}
						</section>
					);
				})}
				<section className="mt-3">
					<h3 className="text-muted-foreground px-1 pb-1 text-xs font-medium">From a zone</h3>
					{zones.length === 0 ? <p className="text-muted-foreground px-1 text-xs">Draw a zone on the schematic first</p> : null}
					{zones.map((zone) => (
						<button key={zone.id} type="button" aria-label={`Make a board from the zone ${zone.label}`} className="hover:bg-muted flex w-full items-center gap-2 rounded px-1 py-1 text-left text-sm" onClick={() => onFromZone(zone.id)}>
							<span className="min-w-0 flex-1 truncate">{zone.label}</span>
							<span className="text-muted-foreground shrink-0 text-xs">
								{zone.partCount} {zone.partCount === 1 ? 'part' : 'parts'}
								{zone.hasBoard ? ' · update' : ''}
							</span>
						</button>
					))}
				</section>
				<p className="text-muted-foreground mt-3 px-1 text-xs">The order here is the order boards export in. Double-click a name to rename it.</p>
			</div>
		</div>
	);
}

const FAMILY_KEY = 'wireframe-palette-family-v1';

function storedFamily(): string | null {
	try {
		return localStorage.getItem(FAMILY_KEY);
	} catch {
		return null;
	}
}

function LibraryTab(props: {
	palette: PaletteEntry[];
	units: UnitSystem;
	placedComponents: Set<string>;
	onDragStart: (parts: TrayPart[], event: React.PointerEvent) => void;
	onAddTrunking: (style: 'slotted' | 'cable-slot') => void;
}) {
	const { palette, units, placedComponents, onDragStart, onAddTrunking } = props;
	const [query, setQuery] = React.useState('');
	const [brand, setBrand] = React.useState('');
	const [family, setFamily] = React.useState<string | null>(storedFamily);
	const [meta, setMeta] = React.useState<Record<string, ComponentMeta> | null>(null);
	React.useEffect(() => {
		loadComponentMeta()
			.then(setMeta)
			.catch(() => setMeta({}));
	}, []);
	const chooseFamily = (next: string | null) => {
		setFamily(next);
		try {
			if (next) localStorage.setItem(FAMILY_KEY, next);
			else localStorage.removeItem(FAMILY_KEY);
		} catch {
			// The choice just isn't remembered.
		}
	};
	const entries = React.useMemo(() => {
		const byId = new Map(palette.map((entry) => [entry.id, entry]));
		return catalogueParts().flatMap(([id, size]) => {
			const entry = byId.get(id);
			return entry && size.boardMountable ? [{ entry, size }] : [];
		});
	}, [palette]);
	const brands = React.useMemo(() => [...new Set(entries.map(({ entry }) => entry.brand).filter(Boolean))].sort(), [entries]);
	const filtered = filterLibrary(entries, { query, brand, family, meta });
	const shown = filtered.shown.slice(0, 200);
	const familyLabel = BUILD_FAMILIES.find((option) => option.id === family)?.label;
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="border-border space-y-2 border-b p-3">
				<p className="text-muted-foreground text-xs">Extra parts that aren't on your schematic. Hardware you wire belongs on the schematic, where it is sized and protected.</p>
				<input aria-label="Search components" placeholder="Search components…" className={inputClass} value={query} onChange={(event) => setQuery(event.target.value)} />
				<select aria-label="Brand" className={inputClass} value={brand} onChange={(event) => setBrand(event.target.value)}>
					<option value="">All Brands</option>
					{brands.map((name) => (
						<option key={name} value={name}>
							{name}
						</option>
					))}
				</select>
				<label className="text-muted-foreground flex items-center gap-2 text-xs">
					Build:
					<select aria-label="Build type" className={inputClass} value={family ?? ''} onChange={(event) => chooseFamily(event.target.value || null)}>
						<option value="">All builds</option>
						{BUILD_FAMILIES.map((option) => (
							<option key={option.id} value={option.id}>
								{option.label}
							</option>
						))}
					</select>
				</label>
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto p-2">
				<section className="mb-3">
					<h3 className="text-muted-foreground px-2 pb-1 text-xs font-medium">Cable management</h3>
					<button type="button" className={cn(trayRow, 'cursor-pointer')} onClick={() => onAddTrunking('slotted')}>
						<span className="min-w-0 flex-1">
							<span className="block">Trunking</span>
							<span className="text-muted-foreground block text-xs">Slotted cable trunking</span>
						</span>
					</button>
					<button type="button" className={cn(trayRow, 'cursor-pointer')} onClick={() => onAddTrunking('cable-slot')}>
						<span className="min-w-0 flex-1">
							<span className="block">Cable slot</span>
							<span className="text-muted-foreground block text-xs">Open cable routing slot</span>
						</span>
					</button>
				</section>
				{shown.length === 0 ? <p className="text-muted-foreground px-2 text-xs">No board-mountable components found</p> : null}
				{filtered.hiddenByBuild > 0 && familyLabel ? (
					<p className="text-muted-foreground px-2 pb-1 text-xs">
						{filtered.hiddenByBuild} more {filtered.hiddenByBuild === 1 ? 'match' : 'matches'} hidden by Build: {familyLabel}{' '}
						<button type="button" className="text-primary hover:underline" onClick={() => chooseFamily(null)}>
							Show all builds
						</button>
					</p>
				) : null}
				{shown.map(({ entry, size }) => (
					<div
						key={entry.id}
						className={trayRow}
						data-library-part={entry.id}
						onPointerDown={(event) => onDragStart([{ key: entry.id, label: entry.label, widthMm: size.widthMm, heightMm: size.heightMm, category: size.category, entry }], event)}
					>
						<PartDot category={size.category} />
						<span className="min-w-0 flex-1">
							<span className="block truncate">{entry.label}</span>
							<span className="text-muted-foreground block truncate text-xs">
								{formatSize(size.widthMm, size.heightMm, units)}
								{placedComponents.has(entry.id) ? ' · Already on board' : ''}
							</span>
						</span>
					</div>
				))}
			</div>
		</div>
	);
}

export function BoardTray(props: {
	tab: TrayTab;
	onTab: (tab: TrayTab) => void;
	isDragOver: boolean;
	place: React.ComponentProps<typeof PlaceTab>;
	boards: React.ComponentProps<typeof BoardsTab>;
	library: React.ComponentProps<typeof LibraryTab>;
	onHide: () => void;
}) {
	const { tab, onTab, isDragOver, place, boards, library, onHide } = props;
	const tabs: { id: TrayTab; label: string }[] = [
		{ id: 'place', label: place.toPlace.length > 0 ? `To place (${place.toPlace.length})` : 'To place' },
		{ id: 'boards', label: 'Boards' },
		{ id: 'library', label: 'Library' }
	];
	return (
		<aside aria-label="Parts tray" data-board-tray className="border-border bg-card relative flex w-72 shrink-0 flex-col border-r select-none">
			<div role="tablist" className="border-border flex items-center border-b">
				{tabs.map(({ id, label }) => (
					<button key={id} type="button" role="tab" aria-selected={tab === id} className={cn('flex-1 px-2 py-2 text-xs font-medium', tab === id ? 'border-primary border-b-2' : 'text-muted-foreground')} onClick={() => onTab(id)}>
						{label}
					</button>
				))}
				<button type="button" aria-label="Hide panel" title="Hide panel" className="text-muted-foreground hover:text-foreground px-2" onClick={onHide}>
					‹
				</button>
			</div>
			{tab === 'place' ? <PlaceTab {...place} /> : tab === 'boards' ? <BoardsTab {...boards} /> : <LibraryTab {...library} />}
			{isDragOver ? (
				<div className="bg-card/90 border-primary pointer-events-none absolute inset-0 flex flex-col items-center justify-center border-2 border-dashed p-4 text-center">
					<p className="text-sm font-medium">Release to return to the tray</p>
					<p className="text-muted-foreground text-xs">It stays on your schematic</p>
				</div>
			) : null}
		</aside>
	);
}
