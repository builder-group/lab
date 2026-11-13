import { useFeatureState } from 'feature-react/state';
import { Box, Package, Type } from 'lucide-react';
import React from 'react';
import { addedBuiltInDecor, addedPacks } from '@/modules/library';
import { HelpTip, openContextMenu, type TMenuEntry } from '@/components';
import { InsertPopover } from '@/modules/canvas';
import type { StudioCx } from '@/modules/studio';
import { builtInSource, bundledPackOf, type TDecorSource, type TLibraryItem, DECOR_HELP, listedDecorItems, STARTER_ORIGIN, usedDecorSources } from '@/modules/scene';
import { armLibraryDecor, libraryDecorSource, placeDecor } from './decor-actions';
import { TileDetail, TileGroupHeading } from './TilePicker';
import { libraryEntries, libraryItemGroup, libraryItemKey, libraryItemLabel } from './FilmLibraryCx';
import { grouped, packGroup, type TTileGroup } from './skin-tiles';
import type { TTitleStyle } from './film-commands';

/** MIME type of a library item dragged onto the preview or the inspector */
export const LIBRARY_DRAG_TYPE = 'application/x-midimarble-asset';
/** MIME type of a listed Decor item dragged onto the viewer */
const DECOR_DRAG_TYPE = 'application/x-midimarble-decor';
/** MIME type of a title style dragged onto the viewer */
const TITLE_DRAG_TYPE = 'application/x-midimarble-title';

/** Whether a drag over the viewer brings something Insert offers */
function isInsertDrag(event: React.DragEvent): boolean {
	const { types } = event.dataTransfer;
	return types.includes(LIBRARY_DRAG_TYPE) || types.includes(DECOR_DRAG_TYPE) || types.includes(TITLE_DRAG_TYPE);
}

/** The decoration a drop on the viewer brings: a built-in item, or a library item whose role is decoration */
function readDecorDrop(event: React.DragEvent, cx: StudioCx): TDecorSource | null {
	const builtIn = event.dataTransfer.getData(DECOR_DRAG_TYPE);
	if (builtIn !== '') return builtInSource(builtIn);
	const data = event.dataTransfer.getData(LIBRARY_DRAG_TYPE);
	return data !== '' ? libraryDecorSource(cx, JSON.parse(data) as { id: string; scope: string; packId?: string | null }) : null;
}

/** Adds the title a drop on the viewer brings; a screen title sits in the frame, so where it lands doesn't matter */
function dropTitle(event: React.DragEvent, cx: StudioCx): boolean {
	const style = event.dataTransfer.getData(TITLE_DRAG_TYPE);
	if (style === '') return false;
	event.preventDefault();
	cx.addScreenTitle(style as TTitleStyle);
	return true;
}

/**
 * Film's Insert popover, only what Film is for: Decor under a heading per Pack, Starter first, then what an agent made or
 * you imported, and titles, with Packs… at its foot. Marbles and pieces are Track's. A click adds the item, a drag onto
 * the viewer places it. How the selection looks, its skins and the theme, is in the inspector.
 */
/**
 * What a film preview does with a drag from Film's Insert: a title or Decor lands where it is dropped, a Library skin
 * on the piece under the pointer
 */
export function insertDropHandlers<E extends Element>(options: {
	studio: StudioCx;
	setDropTarget: (isTarget: boolean) => void;
	imagePoint: (event: React.DragEvent<E>) => { u: number; v: number };
	pieceAt: (event: React.DragEvent<E>) => string | null | Promise<string | null>;
	onDropAsset: (id: string, asset: { id: string; scope: string }) => void;
}): Pick<React.DOMAttributes<E>, 'onDragOver' | 'onDragLeave' | 'onDrop'> {
	const { studio, setDropTarget, imagePoint, pieceAt, onDropAsset } = options;
	return {
		onDragOver: (event) => {
			if (!isInsertDrag(event)) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = 'copy';
			setDropTarget(true);
		},
		onDragLeave: () => setDropTarget(false),
		onDrop: (event) => {
			setDropTarget(false);
			if (dropTitle(event, studio)) return;
			const decor = readDecorDrop(event, studio);
			if (decor != null) {
				event.preventDefault();
				const { u, v } = imagePoint(event);
				placeDecor(studio, decor, u, v);
				return;
			}
			const data = event.dataTransfer.getData(LIBRARY_DRAG_TYPE);
			if (!data) return;
			event.preventDefault();
			void Promise.resolve(pieceAt(event)).then((id) => {
				if (id != null) onDropAsset(id, JSON.parse(data) as { id: string; scope: string });
			});
		}
	};
}

export const FilmInsert: React.FC<TFilmInsertProps> = (props) => {
	const { cx, anchor, onAddText } = props;
	const status = useFeatureState(cx.library.$status);
	const error = useFeatureState(cx.library.$error);
	const projectItems = useFeatureState(cx.library.$projectItems);
	const packs = useFeatureState(addedPacks);
	const history = useFeatureState(cx.$history);
	const [isDragging, setIsDragging] = React.useState(false);
	const close = React.useCallback(() => cx.library.$insertOpen.set(false), [cx]);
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

	function drag(type: string, data: string): Pick<TInsertTileProps, 'onDragStart' | 'onDragEnd'> {
		return {
			onDragStart: (event) => {
				event.dataTransfer.setData(type, data);
				event.dataTransfer.effectAllowed = 'copy';
				// Hidden on the next frame, since the browser ends a drag whose source goes away while it starts
				requestAnimationFrame(() => setIsDragging(true));
			},
			onDragEnd: close
		};
	}

	// Every Decor item under its Pack's heading: the built-in ones, then the library's, and Text last in the Starter Pack's
	const starter = packGroup(bundledPackOf('decor:sphere'), STARTER_ORIGIN);
	const decorTiles: { key: string; group: TTileGroup; node: React.ReactNode }[] = [
		...listedDecorItems(addedBuiltInDecor(), usedDecorSources(history?.present.film)).map((item) => ({
			key: item.id,
			group: packGroup(bundledPackOf(item.id), item.origin ?? STARTER_ORIGIN),
			node: (
				<InsertTile
					label={item.label}
					title={item.effect === 'snowfall' ? 'Snow, dust or sparks in front of everything, over the whole film' : `Click the wall where ${item.label} goes, or drag it there`}
					preview={<img alt="" src={item.previewUrl} draggable={false} />}
					// Particles fill the frame, so they have no spot to ask for; the rest wait for a click on the wall, as Track's tiles do
					onAdd={() => add(() => (item.effect === 'snowfall' ? placeDecor(cx, builtInSource(item.id)) : cx.film.$placing.set(builtInSource(item.id))))}
					{...drag(DECOR_DRAG_TYPE, item.id)}
				/>
			)
		})),
		...items.map((item) => ({ key: libraryItemKey(item), group: libraryItemGroup(item), node: <LibraryTile cx={cx} item={item} onAdd={add} drag={drag} /> })),
		{ key: 'text', group: starter, node: <InsertTile label="Text" title="Click the wall where the text goes (T)" preview={<Type size={22} strokeWidth={1.4} />} onAdd={() => add(onAddText)} /> }
	];

	return (
		<InsertPopover
			anchor={anchor}
			onClose={close}
			shortcut="⇧I"
			isHidden={isDragging}
			isDense
			footer={
				<button className="mm-button w-full" onClick={() => add(() => cx.library.$isPacksOpen.set(true))} title="The Packs of more themes, skins and decor: add, remove or export one" type="button">
					<Package size={12} strokeWidth={1.8} />
					Packs…
				</button>
			}
		>
			<section className="mm-library-section" aria-label="Decor">
				<div className="mm-library-section-title">
					Decor
					<HelpTip text={DECOR_HELP} side="right" />
				</div>
				{grouped(decorTiles, (tile) => tile.group).map(({ group, items: tiles }) => (
					<div key={group.key} role="group" aria-label={group.title} className="mm-library-group">
						<TileGroupHeading group={group} onAddPack={(heading) => (heading.missing != null ? void cx.library.addPackOf(heading.missing) : undefined)} />
						<div className="mm-library-grid">
							{tiles.map((tile) => (
								<React.Fragment key={tile.key}>{tile.node}</React.Fragment>
							))}
						</div>
					</div>
				))}
			</section>
			<InsertSection title="Titles">
				{TITLE_TILES.map((title) => (
					<InsertTile key={title.style} label={title.label} title={title.description} preview={<span className="mm-title-preview" data-style={title.style} />} onAdd={() => add(() => cx.addScreenTitle(title.style))} {...drag(TITLE_DRAG_TYPE, title.style)} />
				))}
			</InsertSection>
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

const TITLE_TILES: readonly { style: TTitleStyle; label: string; description: string }[] = [
	{ style: 'caption', label: 'Caption', description: 'Shows for 3 s from the playhead' },
	{ style: 'songName', label: 'Song Name', description: "Opens the film with the song's name" },
	{ style: 'endCard', label: 'End Card', description: 'Closes the film' }
];

const InsertSection: React.FC<{ title: string; help?: string; children: React.ReactNode }> = (props) => {
	const { title, help, children } = props;
	return (
		<section className="mm-library-section" aria-label={title}>
			<div className="mm-library-section-title">
				{title}
				{help != null ? <HelpTip text={help} side="right" /> : null}
			</div>
			<div className="mm-library-grid">{children}</div>
		</section>
	);
};

const InsertTile: React.FC<TInsertTileProps> = (props) => {
	const { label, detail, onDetail, title, preview, onAdd, onDragStart, onDragEnd, onContextMenu } = props;
	return (
		<button className="mm-library-tile" data-film draggable={onDragStart != null} title={title} onClick={onAdd} onDragStart={onDragStart} onDragEnd={onDragEnd} onContextMenu={onContextMenu} type="button">
			<span className="mm-library-preview">{preview}</span>
			<span className="mm-library-label">
				<span className="line-clamp-2 text-center leading-tight">{label}</span>
			</span>
			{detail != null ? <TileDetail text={detail} onClick={onDetail} /> : null}
		</button>
	);
};

interface TInsertTileProps {
	label: string;
	/** Quiet origin line: Starter, a Pack's name, Made by Agent or Imported */
	detail?: string;
	/** Clicking the detail line, for an origin that opens its Pack's card */
	onDetail?: (() => void) | undefined;
	title: string;
	preview: React.ReactNode;
	onAdd: () => void;
	onDragStart?: (event: React.DragEvent) => void;
	onDragEnd?: () => void;
	onContextMenu?: (event: React.MouseEvent) => void;
}

/** A library item: what a Pack brings, an agent made or you imported, under its heading */
const LibraryTile: React.FC<{ cx: StudioCx; item: TLibraryItem; onAdd: (action: () => void) => void; drag: (type: string, data: string) => Pick<TInsertTileProps, 'onDragStart' | 'onDragEnd'> }> = (props) => {
	const { cx, item, onAdd, drag } = props;
	const label = libraryItemLabel(item);
	const pack = addedPacks.get().find((candidate) => candidate.id === item.packId);
	const menu = (): TMenuEntry[] =>
		pack != null
			? [{ label: 'Remove Pack', onSelect: () => void cx.library.removePack(pack) }]
			: [{ label: 'Remove', onSelect: () => void cx.library.remove(item) }];
	return (
		<div className="mm-tile-wrap">
			<InsertTile
				label={label}
				{...(item.manifestError != null ? { detail: "Can't be read" } : {})}
				title={`Click the wall where ${label} goes, or drag it there`}
				preview={item.previewUrl != null ? <img alt="" src={item.previewUrl} draggable={false} /> : <Box size={22} strokeWidth={1.4} />}
				onAdd={() => onAdd(() => void armLibraryDecor(cx, item, label))}
				onContextMenu={(event) => openContextMenu(event, menu())}
				{...drag(LIBRARY_DRAG_TYPE, JSON.stringify({ id: item.id, scope: item.scope, packId: item.packId }))}
			/>
		</div>
	);
};
