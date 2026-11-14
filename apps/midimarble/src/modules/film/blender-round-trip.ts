import { catalogSkin, bundledPackOf, packOrigin, toItemId, uniqueItemId, wornSkinId, type TAssetManifest, type TLibraryItem, type TSkinned } from '@/modules/scene';
import { parseDecorKey, parseMadeInBlenderKey, toDecorKey, type TProject } from '@/modules/project';
import type { TMenuEntry } from '@/components';
import type { StudioCx } from '@/modules/studio';

/**
 * What Open in Blender opens for a selection: the skin the selected bodies wear, the selected Decor and Made in Blender
 * objects in the scene, or the whole scene
 */
export type TBlenderTarget = { kind: 'skin'; bodies: TSkinned[] } | { kind: 'objects'; ids: string[]; names: string[] } | { kind: 'scene' };

export function blenderTarget(project: TProject, selection: readonly string[]): TBlenderTarget {
	const bodies: TSkinned[] = [...project.track.pieces, ...project.marbles].filter((body) => selection.includes(body.id));
	if (bodies.length > 0) return { kind: 'skin', bodies };
	const ids = selection.filter((key) => parseDecorKey(key) != null && project.film.decor.some((item) => toDecorKey(item.id) === key));
	const names = selection.flatMap((key) => parseMadeInBlenderKey(key) ?? []);
	return ids.length + names.length > 0 ? { kind: 'objects', ids, names } : { kind: 'scene' };
}

/** Open in Blender for the selection, from the right-click menus, the Skin row's menu and ⌘K */
export function openSelectionInBlender(cx: StudioCx): void {
	const project = cx.project;
	const target = project != null ? blenderTarget(project, cx.$selection.get()) : ({ kind: 'scene' } as const);
	if (target.kind === 'skin') void cx.library.openSkinInBlender(target.bodies);
	else if (target.kind === 'objects') void cx.film.openInBlender({ ids: target.ids, names: target.names });
	else void cx.film.openInBlender();
}

/**
 * What the inspector header's ⋯ offers for bodies wearing one skin, as Figma's More actions beside a component's name:
 * Open in Blender, waiting for Blender as the right-click's does, and Make a Copy for a Pack's skin, which stays as it
 * is. None while they wear different skins.
 */
export function skinActionItems(cx: StudioCx, project: TProject, bodies: readonly TSkinned[], canOpen: boolean): TMenuEntry[] {
	const source = wornSkin(project, cx.library.$projectItems.get(), bodies);
	if (source == null) return [];
	const isPacks = source.kind !== 'project';
	const list = [...bodies];
	return [
		{ label: 'Open in Blender', disabled: !canOpen, title: isPacks ? 'Makes a copy first, as Pack skins stay as they are' : "Opens its own file; saving there changes every body wearing it. Shape and timing stay MidiMarble's", onSelect: () => void cx.library.openSkinInBlender(list) },
		...(isPacks ? [{ label: 'Make a Copy', title: `This project's own ${copyLabel(source.label)}, with the same settings; ${source.packName} updates no longer reach it`, onSelect: () => void cx.library.makeSkinCopy(list) }] : [])
	];
}

/** Make a Copy for the selected bodies' skin */
export function copySelectedSkin(cx: StudioCx): void {
	const project = cx.project;
	const target = project != null ? blenderTarget(project, cx.$selection.get()) : null;
	if (target?.kind === 'skin') void cx.library.makeSkinCopy(target.bodies);
}

// Make a Copy and Open in Blender on a skin, like Final Cut's "Open a copy in Motion": a Pack's skin never changes, so
// it is copied into the project first, and the project's own skin opens as its own file in Blender.

/**
 * Where the skin some bodies wear comes from, or null when they wear different ones. `project`: the project's own
 * (a copy or an agent's), whose file Blender opens. `builtIn`: a Pack skin the worker draws. `packItem`: a Pack's asset.
 */
export type TWornSkin =
	| { kind: 'project'; label: string; item: TLibraryItem }
	| { kind: 'builtIn'; label: string; skinId: string; packName: string }
	| { kind: 'packItem'; label: string; item: TLibraryItem; packName: string };

/** The one skin `bodies` wear, read as the Skin row reads it */
export function wornSkin(project: TProject, items: readonly TLibraryItem[], bodies: readonly TSkinned[]): TWornSkin | null {
	const ids = new Set(bodies.map((body) => wornSkinId(project, body)));
	const [id] = [...ids];
	if (ids.size !== 1 || id == null) return null;
	const builtIn = catalogSkin(id);
	if (builtIn != null) return { kind: 'builtIn', label: builtIn.label, skinId: id, packName: packOrigin(bundledPackOf(id)?.packName ?? 'Starter') };
	const item = items.find((candidate) => candidate.id === id);
	if (item == null) return null;
	const label = item.manifest?.label ?? item.id;
	const pack = item.manifest?.pack;
	return pack != null ? { kind: 'packItem', label, item, packName: packOrigin(pack.packName) } : { kind: 'project', label, item };
}

/** "Gold Plate Copy", as Finder and Final Cut name a copy */
export function copyLabel(label: string): string {
	return `${label} Copy`;
}

/**
 * How the worker lays a built-in skin out as an asset: a marble's from its center, a box's from its contact face; null
 * for a skin that bends along its piece, a Rail's, a Tunnel's or a Windmill's, which a copy can't hold
 */
export function copyLayout(body: TSkinned): { layout: 'box' | 'sphere'; thickness: number } | null {
	if (!('type' in body)) return { layout: 'sphere', thickness: 0 };
	if (body.type === 'rail' || body.type === 'tunnel' || body.type === 'windmill') return null;
	return { layout: 'box', thickness: Number(body.params['thickness'] ?? 0) };
}

/**
 * The copy's manifest: a Pack asset's own with a new name and no Pack, or for a built-in skin one fitted to `body`, so a
 * body of its size wears it as it is. `reactions` are the parts the worker named `MM_REACT_*`.
 */
export function copyManifest(source: TWornSkin, body: TSkinned, takenIds: Iterable<string>, reactions: TAssetManifest['reactions'] = []): TAssetManifest {
	const label = copyLabel(source.label);
	const id = uniqueItemId(toItemId(label), takenIds);
	if (source.kind !== 'builtIn' && source.item.manifest != null) {
		const { pack: _pack, ...rest } = source.item.manifest;
		return { ...rest, id, label, origin: 'copy' };
	}
	const isMarble = !('type' in body);
	const fittedParams = isMarble ? { radius: body.radius } : Object.fromEntries(Object.entries(body.params).filter(([name, value]) => ['length', 'thickness', 'depth', 'radius'].includes(name) && typeof value === 'number'));
	return {
		$schema: 'marble-asset@1',
		id,
		label,
		role: 'skin',
		pieceType: isMarble ? 'marble' : body.type,
		fittedParams,
		...(reactions != null && reactions.length > 0 ? { reactions } : {}),
		origin: 'copy'
	};
}

/** Where the worker writes a built-in skin's copy before it joins the project's library */
export function copyStagingPath(itemId: string): string {
	return `.cache/skin-copy/${itemId}/asset.blend`;
}

/** The notice once the selection wears the copy */
export function copiedNotice(source: Exclude<TWornSkin, { kind: 'project' }>): string {
	return `Made ${copyLabel(source.label)}, this project's own skin. ${source.packName} updates no longer reach it.`;
}
