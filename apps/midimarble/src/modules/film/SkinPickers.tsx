import { useFeatureState } from 'feature-react/state';
import { Ellipsis, RotateCcw } from 'lucide-react';
import React from 'react';
import { MenuButton, type TMenuEntry } from '@/components';
import { packsOnThisMac } from '@/modules/library';
import { type TLibraryItem, isThemeColorByNote, noneWallColor, ownSkin, resolveElementLook, resolveTheme, skinOf, targetOf, themeOriginLabel, PLAIN_PIECE_COLOR, pieceMarbleColor, wallCommands, wallLayer, catalogSkin, elementLabel, elementPlural, type TSkinElement, type TSkinned } from '@/modules/scene';
import type { TGroup, TProject, TSkin, TSkinTarget, TWallSkin } from '@/modules/project';
import { getPieceDefinition } from '@/modules/simulation';
import type { StudioCx } from '@/modules/studio';
import { builtInSkinCommands, itemFitsPieceType, resetToThemeCommands, skinAppliedMessage, skinScopeTargets, type TSkinScope } from './film-commands';
import { copyLabel, wornSkin } from './blender-round-trip';
import { libraryEntries, libraryItemGroup, libraryItemKey, libraryItemLabel } from './FilmLibraryCx';
import { LIBRARY_DRAG_TYPE } from './FilmInsert';
import { skinTiles, THEME_DEFAULT_TILE, usedSkinIds, wallTiles } from './skin-tiles';
import { TilePicker, type TPickerTile } from './TilePicker';

// The inspector's Skin row, opening a picker. Each pick is one undo step.

/**
 * The Skin row as every layer reads it, like its other values: the theme's skin by name, "Glass · From Studio", a skin of
 * its own by name, or Mixed
 */
function currentOf(tiles: readonly TPickerTile[], fallback: string, theme: { skinLabel: string | undefined; origin: string }): React.ComponentProps<typeof TilePicker>['current'] {
	const tile = tiles.find((item) => item.isCurrent);
	if (tile == null) return { label: fallback, previewUrl: null };
	const isTheme = tile.key === THEME_DEFAULT_TILE;
	return { label: isTheme ? (theme.skinLabel ?? tile.label) : tile.label, ...(isTheme ? { detail: theme.origin } : {}), previewUrl: tile.previewUrl, ...(tile.thumb != null ? { thumb: tile.thumb } : {}) };
}

/** Beside a skin of its own, as beside every value set on a layer: back to the theme's skin, with its colors and properties */
const SkinReset: React.FC<{ themeName: string; onReset: () => void }> = ({ themeName, onReset }) => (
	<button className="mm-icon-button shrink-0" onClick={onReset} title={`Use ${themeName}'s skin again, with its colors and properties`} aria-label="Reset Skin" type="button">
		<RotateCcw size={12} strokeWidth={1.9} />
	</button>
);

/**
 * The skin of the selected marbles or pieces of one type, or of a Group, which its pieces wear unless they have their
 * own, in one grid: the theme's, the Starter skins, the other Packs' and what an agent made or was imported. A click
 * applies to the selection, ⌥-click to every one of the type.
 */
export const SkinPicker: React.FC<{ cx: StudioCx; project: TProject; element: TSkinElement; pieceType: string; pieces: TSkinned[]; selected?: TSkinned[]; group?: TGroup }> = (props) => {
	const { cx, project, element, pieceType, pieces, selected = pieces, group } = props;
	const projectItems = useFeatureState(cx.library.$projectItems);
	const packs = useFeatureState(packsOnThisMac);
	const typeLabel = pieceType === 'marble' ? elementLabel('marble') : (getPieceDefinition(pieceType)?.label ?? pieceType);
	const plural = elementPlural(element);
	const ids = pieces.map((piece) => piece.id);
	const items = libraryEntries(projectItems, packs).filter((item) => itemFitsPieceType(item, pieceType));
	const targets: TSkinTarget[] = group != null ? [{ kind: 'group', id: group.id }] : pieces.map(targetOf);
	// What the Skin row shows: the Group's own skin, or each body's own over its Group's
	const worn = group != null ? [ownSkin(project.film, { kind: 'group', id: group.id })] : pieces.map((piece) => skinOf(project, piece));
	const scopeOf = (toAll: boolean): TSkinScope => (toAll ? { kind: 'pieceType', pieceType } : { kind: 'targets', targets });
	const tileTitle = (label: string): string => `${label}: click applies to the selection, ⌥-click to all ${plural.toLowerCase()}`;

	function notify(label: string, assetId: string | null): void {
		if (element !== 'marble') notifySkinApplied(cx, project, label, pieceType, selected, assetId);
	}

	function apply(id: string, label: string, toAll: boolean): void {
		const scope = scopeOf(toAll);
		const commands = id === THEME_DEFAULT_TILE ? resetToThemeCommands(project, skinScopeTargets(project, scope)) : builtInSkinCommands(project, scope, id);
		if (commands.length > 0 && cx.execute(commands) && !toAll) notify(label, id === THEME_DEFAULT_TILE ? null : id);
	}

	async function applyItem(item: TLibraryItem, toAll: boolean): Promise<void> {
		const isApplied = await cx.library.applySkin(item, scopeOf(toAll));
		if (isApplied && !toAll) notify(libraryItemLabel(item), item.id);
	}

	function menu(run: (toAll: boolean) => void): TMenuEntry[] {
		return [
			{ label: group != null ? `Apply to ${group.name}` : ids.length > 1 ? `Apply to ${ids.length} ${plural}` : 'Apply to Selection', onSelect: () => run(false) },
			{ label: `Apply to All ${plural}`, shortcut: '⌥ Click', onSelect: () => run(true) }
		];
	}

	const lookTiles = skinTiles(project.film, element, worn, pieces[0], usedSkinIds(project));
	const themeTile = lookTiles.find((tile) => tile.id === THEME_DEFAULT_TILE);
	const isOwn = themeTile?.isCurrent === false && targets.some((target) => ownSkin(project.film, target)?.assetId != null);
	const tiles: TPickerTile[] = [
		...lookTiles.map((tile) => ({
			key: tile.id,
			label: tile.label,
			detail: tile.detail,
			group: tile.group,
			previewUrl: tile.previewUrl,
			...(tile.label === 'None' ? { thumb: <NoneThumb isMarble={element === 'marble'} color={noneColor(project, pieces[0])} /> } : {}),
			isCurrent: tile.isCurrent,
			title: tile.id === THEME_DEFAULT_TILE ? `${tile.label}, back to the theme with its colors and properties: click for the selection, ⌥-click for all ${plural.toLowerCase()}` : tileTitle(tile.group != null ? `${tile.label} (${tile.group.title})` : tile.label),
			onApply: (toAll: boolean) => apply(tile.id, tile.label, toAll),
			onMenu: () => menu((toAll) => apply(tile.id, tile.label, toAll))
		})),
		...items.map((item) => libraryTile(cx, project, item, worn, tileTitle(libraryItemLabel(item)), (toAll) => void applyItem(item, toAll), () => menu((toAll) => void applyItem(item, toAll))))
	];
	// A single piece in something the tiles don't list yet, such as a skin of a project still loading its library
	const wornIds = new Set(worn.map((skin) => skin?.assetId));
	const only = wornIds.size === 1 ? [...wornIds][0] : undefined;
	const fallback = only != null ? (catalogSkin(only)?.label ?? only) : 'Mixed';

	return (
		<TilePicker
			heading="Skin"
			label={`${typeLabel} skins`}
			current={currentOf(tiles, fallback, { skinLabel: themeTile?.skinLabel, origin: themeOriginLabel(project.film) })}
			title={`Choose the ${typeLabel.toLowerCase()}'s skin`}
			tiles={tiles}
			onImportPack={() => void cx.library.importPack()}
			onOpenPack={(packId) => cx.library.openPacks(packId)}
			accessory={
				<>
					{isOwn ? <SkinReset themeName={resolveTheme(project.film).name} onReset={() => void cx.execute(resetToThemeCommands(project, targets))} /> : null}
					{group == null ? <SkinMore cx={cx} project={project} bodies={pieces} /> : null}
				</>
			}
		/>
	);
};

/**
 * The Skin row's ⋯, as Figma's More actions beside a component's name: Open in Blender, and Make a Copy for a Pack's
 * skin, which stays as it is
 */
const SkinMore: React.FC<{ cx: StudioCx; project: TProject; bodies: TSkinned[] }> = (props) => {
	const { cx, project, bodies } = props;
	const projectItems = useFeatureState(cx.library.$projectItems);
	const source = wornSkin(project, projectItems, bodies);
	if (source == null) return null;
	const isPacks = source.kind !== 'project';
	return (
		<MenuButton
			className="mm-icon-button shrink-0"
			title="Skin actions"
			tooltip={`${source.label} · ${isPacks ? source.packName : 'This Project'}`}
			label={<Ellipsis size={12} strokeWidth={1.9} />}
			align="right"
			items={[
				{ label: 'Open in Blender', title: isPacks ? 'Makes a copy first, as Pack skins stay as they are' : 'Opens its own file; saving there changes every body wearing it. Shape and timing stay MidiMarble\'s', onSelect: () => void cx.library.openSkinInBlender(bodies) },
				...(isPacks ? [{ label: 'Make a Copy', title: `This project's own ${copyLabel(source.label)}, with the same settings; ${source.packName} updates no longer reach it`, onSelect: () => void cx.library.makeSkinCopy(bodies) }] : [])
			]}
		/>
	);
};

/** A skin from a Pack, made by an agent or imported, with where it comes from and its star */
function libraryTile(cx: StudioCx, project: TProject, item: TLibraryItem, worn: readonly (TSkin | undefined)[], title: string, onApply: (toAll: boolean) => void, menu: () => TMenuEntry[]): TPickerTile {
	// Removing an item the film still shows would leave its pieces without a skin
	const isInUse = project.film.skins.some((entry) => entry.skin.assetId === item.id);
	return {
		key: libraryItemKey(item),
		label: libraryItemLabel(item),
		...(item.manifestError != null ? { detail: "Can't be read" } : {}),
		group: libraryItemGroup(item),
		previewUrl: item.previewUrl,
		isCurrent: worn.length > 0 && worn.every((skin) => skin?.assetId === item.id),
		title,
		onApply,
		// A Pack's skin goes with its Pack, which Packs removes
		onMenu: () => [...menu(), ...(item.packId != null ? [] : ['separator' as const, { label: 'Remove', disabled: isInUse, onSelect: () => void cx.library.remove(item) }])],
		onDragStart: (event) => {
			event.dataTransfer.setData(LIBRARY_DRAG_TYPE, JSON.stringify({ id: item.id, scope: item.scope, packId: item.packId }));
			event.dataTransfer.effectAllowed = 'copy';
		}
	};
}

/** The Wall's skin, drawn in the wall's color */
export const WallPicker: React.FC<{ cx: StudioCx; project: TProject }> = (props) => {
	const { cx, project } = props;
	const color = wallLayer(project.film).color;
	const lookTiles = wallTiles(project.film);
	const themeTile = lookTiles.find((tile) => tile.kind == null);
	const reset = (): void => void cx.execute(wallCommands(project, { kind: null, color: null }));
	const tiles: TPickerTile[] = lookTiles.map((tile) => ({
		key: tile.id,
		label: tile.label,
		detail: tile.detail,
		group: tile.group,
		previewUrl: null,
		thumb: <WallThumb kind={tile.shownKind} color={tile.kind === 'none' ? noneWallColor(project.film.wall.labelColor) : color} />,
		isCurrent: tile.isCurrent,
		title: tile.kind == null ? `${tile.label}, back to the theme's wall with its colors` : tile.kind === 'none' ? 'The plain Pegboard wall in the color Track gives it' : `A ${tile.label} wall`,
		onApply: () => {
			// The Background is the Scene's, under its Theme, so the theme's tile leaves it be
			if (tile.kind == null) reset();
			else cx.execute(wallCommands(project, { kind: tile.kind }));
		}
	}));
	return (
		<TilePicker
			heading="Skin"
			label="Wall skins"
			current={currentOf(tiles, 'Mixed', { skinLabel: themeTile?.skinLabel, origin: themeOriginLabel(project.film) })}
			title="Choose the wall's skin"
			tiles={tiles}
			onOpenPack={(packId) => cx.library.openPacks(packId)}
			accessory={themeTile?.isCurrent === false ? <SkinReset themeName={resolveTheme(project.film).name} onReset={reset} /> : null}
		/>
	);
};

/** What the skin None shows on the first of a selection: its marble's color, or plain wood */
function noneColor(project: TProject, piece: TSkinned | undefined): string {
	if (piece == null) return PLAIN_PIECE_COLOR;
	return 'type' in piece ? (pieceMarbleColor(project, piece) ?? PLAIN_PIECE_COLOR) : piece.labelColor;
}

/** The skin None in small: the plain shape in its color, since it has no rendered look of its own */
const NoneThumb: React.FC<{ isMarble: boolean; color: string }> = ({ isMarble, color }) => (
	<span className="absolute inset-0 flex items-center justify-center">
		<span className={isMarble ? 'h-1/2 aspect-square rounded-full' : 'h-[14%] w-3/5 rounded-[2px]'} style={{ background: color }} />
	</span>
);

/** A wall's kind in small: the walls have no rendered previews */
const WallThumb: React.FC<{ kind: TWallSkin; color: string }> = ({ kind, color }) => {
	const dark = 'rgb(0 0 0 / 0.28)';
	const holes: React.CSSProperties = { backgroundImage: `radial-gradient(circle, ${dark} 1.5px, transparent 2px)`, backgroundSize: '9px 9px' };
	const looks: Partial<Record<TWallSkin, React.CSSProperties>> = {
		pegboard: holes,
		none: holes,
		plaster: { backgroundImage: 'linear-gradient(120deg, rgb(255 255 255 / 0.35), transparent 55%, rgb(0 0 0 / 0.18)), radial-gradient(circle at 22% 30%, rgb(0 0 0 / 0.12) 0 1px, transparent 2px), radial-gradient(circle at 64% 58%, rgb(0 0 0 / 0.1) 0 1px, transparent 2px), radial-gradient(circle at 40% 78%, rgb(255 255 255 / 0.3) 0 1px, transparent 2px)', backgroundSize: '100% 100%, 11px 13px, 13px 9px, 9px 11px' },
		grid: { backgroundImage: `linear-gradient(${dark} 1px, transparent 1px), linear-gradient(90deg, ${dark} 1px, transparent 1px)`, backgroundSize: '12px 12px' }
	};
	return <span className="absolute inset-0" style={{ backgroundColor: color, ...looks[kind] }} />;
};

/**
 * Says what a skin did when the film alone doesn't show it: other piece types kept, or platforms keeping the skin's
 * color with Color by Note on. `assetId` is the applied skin, null for the theme's default.
 */
function notifySkinApplied(cx: StudioCx, project: TProject, skinLabel: string, pieceType: string, selected: TSkinned[], assetId: string | null): void {
	const keepsSkinColor = isThemeColorByNote(project.film) && !resolveElementLook(project.film, 'platform', assetId != null ? { assetId } : null).isThemeSkin;
	const message = skinAppliedMessage({ skinLabel, pieceType, selected, keepsSkinColor });
	if (message != null) cx.notifyEdit(message);
}
