import { Box, ChevronDown, Package, Search } from 'lucide-react';
import React from 'react';
import { createPortal } from 'react-dom';
import { openContextMenu, Tile, type TMenuEntry } from '@/components';
import { InsertPopover } from '@/modules/canvas';
import type { FilmDragCx } from './FilmDragCx';
import type { TFilmDrag } from './film-drag';
import { filterTiles, grouped, showsTileSearch, type TTileGroup } from './skin-tiles';
import { useFilmTileDrag } from './use-film-drag';

/** The Pack a tile's group names, null for one with no Pack such as Made by Agent */
export function packIdOf(group: TTileGroup | null | undefined): string | null {
	return group?.key.startsWith('pack:') === true ? group.key.slice('pack:'.length) : null;
}

/**
 * The box in a tile's corner, shown while the tile is hovered: it names the tile's Pack, and a click opens Packs on it, or,
 * for an imported Pack this Mac doesn't have, imports it. Tiles of no Pack have none.
 */
export const PackBadge: React.FC<{ group: TTileGroup | null | undefined; onOpenPack?: ((packId: string) => void) | undefined; onImportPack?: (() => void) | undefined }> = (props) => {
	const { group, onOpenPack, onImportPack } = props;
	const packId = packIdOf(group);
	if (group == null || packId == null) return null;
	const isMissing = group.missing != null;
	if (isMissing ? onImportPack == null : onOpenPack == null) return null;
	return (
		<button
			className="mm-pack-badge"
			title={isMissing ? `${group.title}: import its file to use more of it` : `${group.title}: show it in Packs`}
			aria-label={group.title}
			onClick={(event) => {
				event.stopPropagation();
				if (isMissing) onImportPack?.();
				else onOpenPack?.(packId);
			}}
			type="button"
		>
			<Package size={11} strokeWidth={1.9} />
		</button>
	);
};

/** One choice of a picker, as a picture; a ring marks the current one */
export interface TPickerTile {
	key: string;
	label: string;
	/** Quiet second line, for what the tooltip can't say, such as "Can't be read" */
	detail?: string;
	/** Where it comes from, its Pack named by the tile's badge; none for the theme's own tile, which comes first */
	group?: TTileGroup | null;
	previewUrl: string | null;
	/** Drawn in place of a rendered preview */
	thumb?: React.ReactNode;
	isCurrent: boolean;
	title: string;
	onApply: (toAll: boolean) => void;
	onMenu?: () => TMenuEntry[];
	/** What a drag of the tile brings to Film's preview, where the picker's `dragCx` drops it */
	drag?: TFilmDrag;
	/** The pointer or focus came onto the tile (true) or left it (false), for a preview of the choice elsewhere */
	onHover?: (isOver: boolean) => void;
}

/**
 * What a selection wears as one compact row, the picture and the name; a click opens the same floating panel as Insert
 * with the choices as pictures. A pick applies and closes it, ⌥ applies to all of a type, Esc or a click outside cancels.
 */
export const TilePicker: React.FC<{
	/** The row's element id, for ⌘K to focus it */
	id?: string;
	/** The panel's heading, such as "Skin" */
	heading: string;
	/** Names the choices for screen readers: "Platform skins" */
	label: string;
	current: { label: string; detail?: string; previewUrl: string | null; thumb?: React.ReactNode };
	/** The row's tooltip */
	title: string;
	tiles: readonly TPickerTile[];
	/** Inside the row at its right end, shown while the row is hovered: a `ResetButton` while the choice is the layer's own */
	reset?: React.ReactNode;
	/** A badge's import, for an imported Pack this Mac doesn't have */
	onImportPack?: () => void;
	/** A badge's click: Packs on that Pack */
	onOpenPack?: (packId: string) => void;
	/** The panel opened (true) or closed (false) */
	onOpenChange?: (isOpen: boolean) => void;
	/** Film's preview, where a tile with a `drag` drops */
	dragCx?: FilmDragCx;
}> = (props) => {
	const { id, heading, label, current, title, tiles, reset, onImportPack, onOpenPack, onOpenChange, dragCx } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const rowRef = React.useRef<HTMLButtonElement>(null);
	const changeOpen = React.useCallback(
		(next: boolean) => {
			setIsOpen(next);
			onOpenChange?.(next);
		},
		[onOpenChange]
	);
	const close = React.useCallback(() => changeOpen(false), [changeOpen]);
	return (
		<div className="mm-picker-row-wrap" data-span="2">
			<span className="mm-picker-row-box">
			<button ref={rowRef} {...(id != null ? { id } : {})} className="mm-picker-row" data-reset={reset != null} aria-haspopup="dialog" aria-expanded={isOpen} title={title} onClick={() => changeOpen(!isOpen)} type="button">
				<span className="mm-picker-row-thumb">{current.thumb ?? (current.previewUrl != null ? <img alt="" src={current.previewUrl} draggable={false} /> : <Box size={14} strokeWidth={1.4} className="text-[var(--text-tertiary)]" />)}</span>
				<span className="mm-picker-row-label min-w-0 flex-1 truncate text-left font-medium">
					{current.label}
					{current.detail != null && current.detail !== '' ? <span className="font-normal text-[var(--text-tertiary)]"> · {current.detail}</span> : null}
				</span>
				<ChevronDown size={12} strokeWidth={2} className="shrink-0 text-[var(--text-tertiary)]" />
			</button>
			{reset}
			</span>
			{isOpen
				? createPortal(
						<PickerPanel
							heading={heading}
							label={label}
							anchor={rowRef}
							tiles={tiles}
							onClose={close}
							onImportPack={onImportPack}
							dragCx={dragCx}
							{...(onOpenPack != null
								? {
										onOpenPack: (packId: string) => {
											close();
											onOpenPack(packId);
										}
									}
								: {})}
						/>,
						document.body
					)
				: null}
		</div>
	);
};

const PickerPanel: React.FC<{ heading: string; label: string; anchor: React.RefObject<HTMLButtonElement | null>; tiles: readonly TPickerTile[]; onClose: () => void; onImportPack?: (() => void) | undefined; onOpenPack?: ((packId: string) => void) | undefined; dragCx?: FilmDragCx | undefined }> = (props) => {
	const { heading, label, anchor, tiles, onClose, onImportPack, onOpenPack, dragCx } = props;
	const [query, setQuery] = React.useState('');
	const tileDrag = useFilmTileDrag(dragCx, onClose);
	const shown = filterTiles(tiles, query);
	// One grid, no headings: the theme's own tile first, then by Pack in the pickers' order; each tile's badge names its Pack
	const ordered = [
		...shown.filter((tile) => tile.group == null),
		...grouped(
			shown.filter((tile) => tile.group != null),
			(tile) => tile.group as TTileGroup
		).flatMap(({ items }) => items)
	];
	const renderTile = (tile: TPickerTile): React.ReactElement => (
		<PickerTile
			key={tile.key}
			tile={tile}
			onImportPack={onImportPack}
			onOpenPack={onOpenPack}
			onPick={(toAll) => {
				onClose();
				tile.onApply(toAll);
			}}
			onStartDrag={tileDrag.start}
		/>
	);

	// Escape cancels before it reaches the studio shortcuts
	React.useEffect(() => {
		function onKeyDown(event: KeyboardEvent): void {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			event.stopPropagation();
			onClose();
		}
		window.addEventListener('keydown', onKeyDown, true);
		return () => window.removeEventListener('keydown', onKeyDown, true);
	}, [onClose]);

	return (
		<InsertPopover
			anchor={anchor}
			onClose={onClose}
			title={heading}
			isHidden={tileDrag.isDragging}
			side="end"
			head={
				showsTileSearch(tiles) ? (
					<label className="mm-picker-search">
						<Search size={12} strokeWidth={1.8} className="shrink-0 text-[var(--text-tertiary)]" />
						<input className="min-w-0 flex-1 bg-transparent outline-none" autoFocus aria-label={`Search ${label}`} placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.stopPropagation()} />
					</label>
				) : null
			}
		>
			<div role="listbox" aria-label={label} className="mm-tile-grid">
				{ordered.map(renderTile)}
			</div>
			{shown.length === 0 ? <p className="mm-caption px-1 py-3 text-center">Nothing called “{query.trim()}”</p> : null}
		</InsertPopover>
	);
};

const PickerTile: React.FC<{ tile: TPickerTile; onPick: (toAll: boolean) => void; onStartDrag: (drag: TFilmDrag, event: React.PointerEvent) => void; onImportPack?: (() => void) | undefined; onOpenPack?: ((packId: string) => void) | undefined }> = (props) => {
	const { tile, onPick, onStartDrag, onImportPack, onOpenPack } = props;
	const { drag, onMenu, onHover } = tile;
	return (
		<div
			className="mm-tile-wrap"
			role="option"
			aria-selected={tile.isCurrent}
			{...(onHover != null ? { onMouseEnter: () => onHover(true), onMouseLeave: () => onHover(false), onFocus: () => onHover(true), onBlur: () => onHover(false) } : {})}
		>
			<Tile
				picture={tile.thumb ?? (tile.previewUrl != null ? <img alt="" src={tile.previewUrl} draggable={false} /> : <Box size={20} strokeWidth={1.4} />)}
				name={tile.label}
				{...(tile.detail != null ? { detail: tile.detail } : {})}
				isCurrent={tile.isCurrent}
				data-drag={drag != null}
				title={tile.title}
				onClick={(event) => onPick(event.altKey)}
				onContextMenu={onMenu != null ? (event) => openContextMenu(event, onMenu()) : undefined}
				onPointerDown={drag != null ? (event) => onStartDrag(drag, event) : undefined}
			/>
			<PackBadge group={tile.group} onOpenPack={onOpenPack} onImportPack={onImportPack} />
		</div>
	);
};
