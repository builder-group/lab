import { useFeatureState } from 'feature-react/state';
import { Box } from 'lucide-react';
import React from 'react';
import { packsBuiltInDecor, packsOnThisMac } from '@/modules/library';
import { openContextMenu, Tile, type TMenuEntry } from '@/components';
import { InsertPopover } from '@/modules/canvas';
import type { StudioCx } from '@/modules/studio';
import { assetDecorSource, builtInSource, bundledPackOf, type TLibraryItem, listedDecorItems, STARTER_ORIGIN, usedDecorSources } from '@/modules/scene';
import { armLibraryDecor, placeDecor } from './decor-actions';
import type { TFilmDrag } from './film-drag';
import { useFilmTileDrag } from './use-film-drag';
import { PackBadge } from './TilePicker';
import { libraryEntries, libraryItemGroup, libraryItemKey, libraryItemLabel } from './FilmLibraryCx';
import { grouped, packGroup, type TTileGroup } from './skin-tiles';

/** What each item without a place on the wall adds, on its tile */
const EFFECT_TITLES = {
	snowfall: 'Snow, dust or sparks in front of everything, over the whole film',
	burst: "A few sparks where a marble hits, on every fourth hit of each marble or at a Marker",
	wash: 'A colored light over the whole picture, from its In to its Out: set them to two Markers to wash the stretch between them'
} as const;

/**
 * Film's Insert popover, only what Film is for: Decor in one grid by Pack, Starter first with Text, then what an agent
 * made or you imported. Marbles and pieces are Track's. A click adds the item, a drag onto the viewer places it. How the
 * selection looks, its skins and the theme, is in the inspector.
 */
export const FilmInsert: React.FC<TFilmInsertProps> = (props) => {
	const { cx, anchor, onAddText } = props;
	const status = useFeatureState(cx.library.$status);
	const error = useFeatureState(cx.library.$error);
	const projectItems = useFeatureState(cx.library.$projectItems);
	const packs = useFeatureState(packsOnThisMac);
	const history = useFeatureState(cx.$history);
	const close = React.useCallback(() => cx.library.$insertOpen.set(false), [cx]);
	const tileDrag = useFilmTileDrag(cx.film.drag, close);
	const items = React.useMemo(() => libraryEntries(projectItems, packs).filter((item) => item.manifest?.role === 'decoration'), [projectItems, packs]);

	// Escape closes it before it reaches the studio shortcuts
	React.useEffect(() => {
		function onKeyDown(event: KeyboardEvent): void {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			event.stopPropagation();
			cx.library.$insertOpen.set(false);
		}
		window.addEventListener('keydown', onKeyDown, true);
		return () => window.removeEventListener('keydown', onKeyDown, true);
	}, [cx]);

	/** Runs a tile's action, then gets out of the way */
	function add(action: () => void): void {
		close();
		action();
	}

	// Every Decor item with its Pack for the order and the badge: the built-in ones, then the library's, and Text last in Starter's
	const starter = packGroup(bundledPackOf('decor:sphere'), STARTER_ORIGIN);
	const decorTiles: { key: string; group: TTileGroup; node: React.ReactNode }[] = [
		...listedDecorItems(packsBuiltInDecor(), usedDecorSources(history?.present.film)).map((item) => ({
			key: item.id,
			group: packGroup(bundledPackOf(item.id), item.origin ?? STARTER_ORIGIN),
			node: (
				<InsertTile
					label={item.label}
					title={item.effect != null ? EFFECT_TITLES[item.effect] : `Click the wall where ${item.label} goes, or drag it there`}
					preview={<img alt="" src={item.previewUrl} draggable={false} />}
					// Particles, a Burst and a Color Wash have no spot to ask for; the rest wait for a click on the wall, as Track's tiles do
					onAdd={() => add(() => (item.effect != null ? placeDecor(cx, builtInSource(item.id)) : cx.film.$placing.set(builtInSource(item.id))))}
					onStartDrag={(event) => tileDrag.start({ kind: 'builtIn', source: builtInSource(item.id) }, event)}
				/>
			)
		})),
		...items.map((item) => ({ key: libraryItemKey(item), group: libraryItemGroup(item), node: <LibraryTile cx={cx} item={item} onAdd={add} onStartDrag={tileDrag.start} /> })),
		{ key: 'text', group: starter, node: <InsertTile label="Text" title="Click the wall where the text goes (T)" preview={<img alt="" src="/decor/text.png" draggable={false} />} onAdd={() => add(onAddText)} /> }
	];

	return (
		<InsertPopover
			anchor={anchor}
			onClose={close}
			shortcut="⇧I"
			isHidden={tileDrag.isDragging}
		>
			<section aria-label="Decor">
				{/* One grid, by Pack in the pickers' order; each tile's badge names its Pack */}
				<div className="mm-tile-grid">
					{grouped(decorTiles, (tile) => tile.group)
						.flatMap(({ items: tiles }) => tiles)
						.map((tile) => (
							<div key={tile.key} className="mm-tile-wrap">
								{tile.node}
								<PackBadge
									group={tile.group}
									onOpenPack={(packId) => {
										close();
										cx.library.openPacks(packId);
									}}
									onImportPack={() => void cx.library.importPack()}
								/>
							</div>
						))}
				</div>
			</section>
			{status === 'error' && error != null ? (
				<p role="alert" className="mm-caption px-1 pt-2 !text-[var(--bad)]">
					{error}
				</p>
			) : null}
		</InsertPopover>
	);
};

interface TFilmInsertProps {
	cx: StudioCx;
	/** The rail's Insert button, which the popover opens beside */
	anchor: React.RefObject<HTMLButtonElement | null>;
	/** Arms a Text, the Decor of letters on the wall, for the next click on the preview */
	onAddText: () => void;
}

const InsertTile: React.FC<TInsertTileProps> = (props) => {
	const { label, detail, title, preview, onAdd, onStartDrag, onContextMenu } = props;
	return (
		<Tile
			picture={preview}
			name={label}
			{...(detail != null ? { detail } : {})}
			data-drag={onStartDrag != null}
			title={title}
			onClick={onAdd}
			onPointerDown={onStartDrag}
			onContextMenu={onContextMenu}
		/>
	);
};

interface TInsertTileProps {
	label: string;
	/** Quiet second line, for what the tooltip can't say, such as "Can't be read" */
	detail?: string;
	title: string;
	preview: React.ReactNode;
	onAdd: () => void;
	/** A press that may become a drag onto the preview; a release in place is the click */
	onStartDrag?: (event: React.PointerEvent) => void;
	onContextMenu?: (event: React.MouseEvent) => void;
}

/** A library item: what a Pack brings, an agent made or you imported */
const LibraryTile: React.FC<{ cx: StudioCx; item: TLibraryItem; onAdd: (action: () => void) => void; onStartDrag: (drag: TFilmDrag, event: React.PointerEvent) => void }> = (props) => {
	const { cx, item, onAdd, onStartDrag } = props;
	const label = libraryItemLabel(item);
	// A Pack's item goes with its Pack, which Packs removes
	const menu = (): TMenuEntry[] => [{ label: 'Remove', onSelect: () => void cx.library.remove(item) }];
	return (
		<InsertTile
				label={label}
				{...(item.manifestError != null ? { detail: "Can't be read" } : {})}
				title={`Click the wall where ${label} goes, or drag it there`}
				preview={item.previewUrl != null ? <img alt="" src={item.previewUrl} draggable={false} /> : <Box size={22} strokeWidth={1.4} />}
				onAdd={() => onAdd(() => void armLibraryDecor(cx, item, label))}
				{...(item.packId == null ? { onContextMenu: (event: React.MouseEvent) => openContextMenu(event, menu()) } : {})}
				onStartDrag={(event) => onStartDrag({ kind: 'library', asset: { id: item.id, scope: item.scope, packId: item.packId }, ghost: assetDecorSource(item.id, label, item.manifest?.fittedParams) }, event)}
			/>
	);
};
