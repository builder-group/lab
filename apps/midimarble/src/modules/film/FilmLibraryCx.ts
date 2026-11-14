import { createState } from 'feature-state';
import type { StudioCx } from '@/modules/studio';
import { host } from '@/environment';
import { Err, Ok, type TResult } from 'tuple-result';
import { packsOnThisMac, library } from '@/modules/library';
import { packOriginOf, isBundledPack, withBuiltInPacks, type TLibraryItem, type TPack, packImportedNotice, packAdditions, packNameProblem, packThemeCommands, packThemeWearing, themeAssetIds, withThemeAssets, ownLookItemIds, packOrigin, lookNotes } from '@/modules/scene';
import { type TPackTheme, type TProject } from '@/modules/project';
import { blender } from '@/modules/blender';
import { catalogSkin, resolveElementLook, serializeAssetManifest, skinElementOf, skinOf, targetOf, type TAssetManifest, type TSkinned } from '@/modules/scene';
import { copiedNotice, copyLayout, copyManifest, copyStagingPath, wornSkin } from './blender-round-trip';
import { skinCommands, type TSkinScope } from './film-commands';
import { packGroup, type TTileGroup } from './skin-tiles';

/**
 * The library behind Film's Insert, the inspector's skin pickers, the Themes browser and Packs. An item lives in the project's
 * library or in a Pack; the UI shows one list. Applying a Pack's item copies it into the project first so the package stays
 * portable.
 */
export class FilmLibraryCx {
	readonly $projectItems = createState<TLibraryItem[]>([]);
	/** The Themes browser is open */
	readonly $isThemesOpen = createState(false);
	/** Packs, what this Mac has and what each holds, is open */
	readonly $isPacksOpen = createState(false);
	/** The Pack Packs shows, null for the first */
	readonly $packsFocus = createState<string | null>(null);
	readonly $status = createState<'idle' | 'loading' | 'ready' | 'unavailable' | 'error'>('idle');
	readonly $error = createState<string | null>(null);
	/** Film's Insert popover is open */
	readonly $insertOpen = createState(false);

	private loadedFor: string | null = null;
	/** Counts the listings started, so only the newest lands */
	private refreshes = 0;

	constructor(private readonly studio: StudioCx) {}

	/** Loads the project's library and the Packs; `force` reloads even when the package did not change */
	async refresh(force = true): Promise<void> {
		if (!library.isAvailable()) {
			// The browser surface has the Packs the app comes with, so Insert, the pickers, Themes and Packs read as on a Mac
			packsOnThisMac.set(withBuiltInPacks([]));
			this.$status.set('unavailable');
			return;
		}
		const packagePath = this.studio.$path.get();
		if (!force && this.loadedFor === packagePath && this.$status.get() === 'ready') return;
		this.$status.set('loading');
		const turn = ++this.refreshes;
		const [isProjectOk, projectErr, projectItems] = packagePath == null ? [true, null, []] as const : await library.list(packagePath);
		const [isPacksOk, , packs] = await library.listPacks();
		// A listing that a newer one started after, such as the next project's, never lands
		if (turn !== this.refreshes) return;
		if (isPacksOk) packsOnThisMac.set(withBuiltInPacks(packs));
		if (!isProjectOk) {
			const message = projectErr.message;
			if (import.meta.env.DEV) console.warn('[library]', message);
			this.$error.set(message);
			this.$status.set('error');
			return;
		}
		this.loadedFor = packagePath;
		this.$projectItems.set([...projectItems]);
		this.$error.set(null);
		this.$status.set('ready');
	}

	/** Sets the item as the linked skin of the target pieces in one undoable edit */
	async applySkin(item: TLibraryItem, target: TSkinScope): Promise<boolean> {
		const project = this.studio.project;
		const packagePath = this.studio.$path.get();
		if (project == null || packagePath == null) return false;
		const assetId = await this.inProject(item);
		if (assetId == null) return false;
		const commands = skinCommands(project, target, assetId);
		if (!commands.length) {
			this.studio.notify('No piece is selected. Select a piece, then apply the skin.');
			return false;
		}
		return this.studio.execute(commands);
	}

	/**
	 * The item's ID in the project, copying a Pack's item in first so the package stays portable. Null with a
	 * notice when it can't be copied.
	 */
	async inProject(item: TLibraryItem): Promise<string | null> {
		const packagePath = this.studio.$path.get();
		if (packagePath == null) return null;
		if (item.packId == null) return item.id;
		const [isImportedOk, importedErr, imported] = await library.import(packagePath, item.id, item.packId);
		if (!isImportedOk) {
			this.studio.notify(`“${label(item)}” couldn't be copied into the project: ${importedErr.message}`, 'error');
			return null;
		}
		void this.refresh();
		return imported.id;
	}

	// MARK: - Make a Copy and Open in Blender

	/**
	 * Make a Copy: the skin `bodies` wear becomes the project's own, "<Skin> Copy" with the same settings, and they wear
	 * it. A Pack's skin stays as it is and its updates no longer reach the copy. Its library ID, or null with a notice.
	 */
	async makeSkinCopy(bodies: readonly TSkinned[]): Promise<string | null> {
		const project = this.studio.project;
		const packagePath = this.studio.$path.get();
		const first = bodies[0];
		if (project == null || first == null) return null;
		if (packagePath == null) {
			this.studio.notify('Save the project first: a copy lives in its package.');
			return null;
		}
		const source = wornSkin(project, this.$projectItems.get(), bodies);
		if (source == null) {
			this.studio.notify('These wear different skins. Select bodies that wear one skin, then Make a Copy.');
			return null;
		}
		if (source.kind === 'project') return source.item.id;
		const taken = this.$projectItems.get().map((item) => item.id);
		let path: string;
		let manifest: TAssetManifest;
		if (source.kind === 'packItem') {
			path = source.item.path;
			manifest = copyManifest(source, first, taken);
		} else {
			const layout = copyLayout(first);
			if (layout == null) {
				this.studio.notify(`${source.label} bends along its piece, so it can't be copied. Make a skin with an agent instead.`);
				return null;
			}
			const look = resolveElementLook(project.film, skinElementOf(first), skinOf(project, first));
			const reaction = look.onHit ?? catalogSkin(source.skinId)?.reacts ?? 'none';
			const staged = copyStagingPath(copyManifest(source, first, taken).id);
			const [isCopiedOk, copiedErr, copied] = await this.studio.film.copySkin({ id: first.id, path: staged, ...layout, reaction });
			if (!isCopiedOk) {
				this.studio.notify(`${source.label} couldn't be copied: ${copiedErr.message}`, 'error');
				return null;
			}
			await this.stagePreview(packagePath, staged, catalogSkin(source.skinId)?.previewUrl ?? null);
			path = copied.path;
			manifest = copyManifest(source, first, taken, copied.reactions);
		}
		const [isAddedOk, addedErr, added] = await library.addAsset(packagePath, path, serializeAssetManifest(manifest), undefined, 'copy');
		if (!isAddedOk) {
			this.studio.notify(`${source.label} couldn't be copied: ${addedErr.message}`, 'error');
			return null;
		}
		await this.refresh();
		const current = this.studio.project ?? project;
		if (!this.studio.execute(skinCommands(current, { kind: 'targets', targets: bodies.map(targetOf) }, added.id), { label: `Make a Copy of ${source.label}` })) return null;
		this.studio.notify(copiedNotice(source));
		return added.id;
	}

	/**
	 * Open in Blender on a skin: the project's own opens as its own file in a Blender window, and saving there reaches
	 * every body wearing it; a Pack's skin first offers Make a Copy, as Final Cut's "Open a copy in Motion"
	 */
	async openSkinInBlender(bodies: readonly TSkinned[]): Promise<void> {
		const project = this.studio.project;
		if (project == null || bodies.length === 0) return;
		const source = wornSkin(project, this.$projectItems.get(), bodies);
		if (source == null) {
			this.studio.notify('These wear different skins. Select bodies that wear one skin, then Open in Blender.');
			return;
		}
		let itemId: string | null;
		if (source.kind === 'project') itemId = source.item.id;
		else {
			const isCopying = await this.studio.confirm({
				question: `Make a copy of ${source.label} to open in Blender?`,
				detail: `${source.packName} skins stay as they are. The copy is this project's own skin, and ${source.packName} updates no longer reach it.`,
				action: 'Make a Copy'
			});
			if (!isCopying) return;
			itemId = await this.makeSkinCopy(bodies);
		}
		if (itemId != null) await this.studio.film.openFile(`assets/${itemId}/asset.blend`);
	}

	/** A built-in skin's picture beside its copy's file, which the copy takes as its preview */
	private async stagePreview(packagePath: string, staged: string, url: string | null): Promise<void> {
		if (url == null) return;
		try {
			const response = await fetch(url);
			if (!response.ok) return;
			const bytes = new Uint8Array(await response.arrayBuffer());
			await blender.writePackageFile(packagePath, staged.replace(/asset\.blend$/, 'preview.png'), bytes);
		} catch (error) {
			if (import.meta.env.DEV) console.warn('[library] copy preview', error);
		}
	}

	// MARK: - Packs

	/**
	 * Import Pack…, or with `path` the Pack there: it stays on this Mac for every project, its themes in Themes and its skins
	 * and Decor in the pickers and Insert, and the look stays as it is. Ok(null) when canceled.
	 */
	async importPack(path?: string): Promise<TResult<TPack | null, Error>> {
		const chosen = path ?? (await host.choosePackToImport());
		if (chosen == null) return Ok(null);
		const [isAddedOk, addedErr, pack] = await library.importPack(chosen);
		if (!isAddedOk) {
			this.studio.notify(`That Pack couldn't be imported: ${addedErr.message}`, 'error');
			return Err(addedErr);
		}
		await this.refresh();
		this.studio.notify(packImportedNotice(pack.name, packCounts(pack)));
		return Ok(pack);
	}

	/** Opens Packs, on `packId`'s Pack when given, as a tile's Pack badge does */
	openPacks(packId?: string): void {
		if (packId != null) this.$packsFocus.set(packId);
		this.$isPacksOpen.set(true);
	}

	/**
	 * New Pack…: a Pack of this Mac's own called `name`, beside the imported ones, with this film's look as a theme of the
	 * same name, the film's own skins and Decor, and Notes for Agents started from what it wears (or `notes`). Packs then
	 * shows it.
	 */
	async newPack(name: string, notes?: string): Promise<TResult<TPack, Error>> {
		const refusal = packNameProblem(name);
		if (refusal != null) return this.refuse(refusal);
		const ready = this.packageAndProject();
		if (ready == null) return this.refuse('Save the project first: a Pack is filled from its package.');
		const items = this.$projectItems.get();
		const [isAddedOk, addedErr, added] = packAdditions(ready.project, items, { themeName: name, assetIds: ownLookItemIds(ready.project, items) });
		if (!isAddedOk) return this.refuse(addedErr.message);
		const [isMadeOk, madeErr, pack] = await library.createPack(ready.packagePath, name.trim(), added.themes, added.assetIds, notes ?? lookNotes(ready.project));
		if (!isMadeOk) return this.refuse(`The Pack couldn't be made: ${madeErr.message}`);
		await this.refresh();
		this.$packsFocus.set(pack.id);
		this.studio.notify(`Made ${packOrigin(pack.name)} with ${packContents(pack)}`);
		return Ok(pack);
	}

	/** ＋ This Film's Look, or ＋ on Skins or Decor: the look as a theme called `themeName`, or project items, into an own Pack */
	async addToPack(pack: TPack, options: { themeName?: string; assetIds?: readonly string[] }): Promise<TResult<TPack, Error>> {
		const refusal = notOwnRefusal(pack);
		if (refusal != null) return this.refuse(refusal);
		const ready = this.packageAndProject();
		if (ready == null) return this.refuse('Save the project first: a Pack is filled from its package.');
		const [isAddedOk, addedErr, added] = packAdditions(ready.project, this.$projectItems.get(), options);
		if (!isAddedOk) return this.refuse(addedErr.message);
		const [isFilledOk, filledErr, filled] = await library.addToPack(ready.packagePath, pack.id, added.themes, added.assetIds);
		if (!isFilledOk) return this.refuse(filledErr.message);
		await this.refresh();
		return Ok(filled);
	}

	/** Remove from Pack: a theme or item leaves an own Pack. An item one of its themes wears stays until that theme goes. */
	async removeFromPack(pack: TPack, itemId: string): Promise<TResult<TPack, Error>> {
		const refusal = notOwnRefusal(pack);
		if (refusal != null) return this.refuse(refusal);
		const wearer = packThemeWearing(pack, itemId);
		const item = pack.items.find((candidate) => candidate.id === itemId);
		if (wearer != null && item != null) return this.refuse(`${wearer} wears ${label(item)}, so it stays in the Pack. Remove ${wearer} first.`);
		const [isRemovedOk, removedErr, removed] = await library.removeFromPack(pack.id, itemId);
		if (!isRemovedOk) return this.refuse(removedErr.message);
		await this.refresh();
		return Ok(removed);
	}

	async renamePackTheme(pack: TPack, themeId: string, name: string): Promise<TResult<TPack, Error>> {
		const refusal = notOwnRefusal(pack);
		if (refusal != null) return this.refuse(refusal);
		const [isRenamedOk, renamedErr, renamed] = await library.renamePackTheme(pack.id, themeId, name);
		if (!isRenamedOk) return this.refuse(renamedErr.message);
		await this.refresh();
		return Ok(renamed);
	}

	/** Notes for Agents of an own Pack, its `AGENTS.md`; unchanged notes write nothing */
	async setPackNotes(pack: TPack, notes: string): Promise<void> {
		if (notOwnRefusal(pack) != null || notes.trim() === (pack.agentNotes ?? '').trim()) return;
		const [isSavedOk, savedErr] = await library.setPackNotes(pack.id, notes);
		if (!isSavedOk) {
			this.studio.notify(savedErr.message, 'error');
			return;
		}
		await this.refresh();
	}

	/** Show in Finder on a Pack's folder: how a Pack is shared */
	async showPackInFinder(pack: TPack): Promise<void> {
		const [isShownOk, shownErr] = await host.revealInFinder(pack.path);
		if (!isShownOk) this.studio.notify(shownErr.message, 'error');
	}

	private packageAndProject(): { project: TProject; packagePath: string } | null {
		const project = this.studio.project;
		const packagePath = this.studio.$path.get();
		return project != null && packagePath != null ? { project, packagePath } : null;
	}

	private refuse(message: string): TResult<never, Error> {
		this.studio.notify(message, 'error');
		return Err(new Error(message));
	}

	/** Remove in an imported or own Pack's heading; the Packs the app comes with are always there */
	async removePack(pack: TPack): Promise<boolean> {
		if (isBundledPack(pack.id)) return false;
		// An imported Pack can come back from its file; this Mac's own has no other copy
		if (pack.isOwn === true && !(await this.studio.confirm({ question: `Remove ${packOrigin(pack.name)}?`, detail: 'It was made on this Mac, so nothing can bring it back. Projects keep what they use from it.', action: 'Remove' }))) return false;
		const [isRemovedOk, removedErr] = await library.removePack(pack.id);
		if (!isRemovedOk) {
			this.studio.notify(removedErr.message, 'error');
			return false;
		}
		await this.refresh();
		this.studio.notify(`${packOrigin(pack.name)} removed. Projects keep what they use from it.`);
		return true;
	}

	/** Wears a Pack's theme: the items it needs are copied in, then its look goes on the film, as one edit */
	async applyPackTheme(pack: TPack, theme: TPackTheme): Promise<boolean> {
		const ready = await this.packThemeInProject(pack, theme);
		const project = this.studio.project;
		if (ready == null || project == null) return false;
		return this.studio.execute(packThemeCommands(project, ready, packOriginOf(pack)));
	}

	/** A Pack's theme with the items it needs copied in; null with a notice when one can't be */
	async packThemeInProject(pack: TPack, theme: TPackTheme): Promise<TPackTheme | null> {
		const ids = new Map<string, string>();
		for (const id of themeAssetIds(theme)) {
			const item = pack.items.find((candidate) => candidate.id === id);
			const copied = item != null ? await this.inProject(item) : null;
			if (copied == null) return null;
			ids.set(id, copied);
		}
		return withThemeAssets(theme, ids);
	}

	async remove(item: TLibraryItem): Promise<void> {
		const packagePath = this.studio.$path.get();
		if (packagePath == null) return;
		const [isRemovedOk, removedErr] = await library.remove(packagePath, item.id);
		if (!isRemovedOk) {
			this.studio.notify(removedErr.message, 'error');
			return;
		}
		await this.refresh();
	}

}


/**
 * The project's and the Packs' items as one list, the project's first. A Pack's item the project copied under another
 * ID, or holds under the same ID from elsewhere, still shows until it is the same Pack's.
 */
export function libraryEntries(projectItems: TLibraryItem[], packs: readonly TPack[] = []): TLibraryItem[] {
	const copiedFromPacks = new Set(projectItems.flatMap((item) => (item.manifest?.pack != null ? [`${item.manifest.pack.packId}:${item.manifest.label}`] : [])));
	return [...projectItems, ...packs.flatMap((pack) => pack.items.filter((item) => !copiedFromPacks.has(`${pack.id}:${item.manifest?.label ?? item.id}`)))];
}

/** The key of a library tile: the same ID may be in the project and in several Packs */
export function libraryItemKey(item: TLibraryItem): string {
	return `${item.scope}:${item.packId ?? ''}:${item.id}`;
}

/** The heading an item sits under in Insert and the pickers: its Pack, else This Project (Make a Copy's), Made by Agent or Imported */
export function libraryItemGroup(item: TLibraryItem): TTileGroup {
	const origin = item.manifest?.origin;
	return packGroup(item.manifest?.pack, origin === 'copy' ? 'This Project' : origin === 'agent' ? 'Made by Agent' : 'Imported');
}


/** Why a Pack can't change, or null for one made on this Mac */
export function notOwnRefusal(pack: Pick<TPack, 'id' | 'name' | 'isOwn'>): string | null {
	if (pack.isOwn === true) return null;
	const how = isBundledPack(pack.id) ? 'comes with MidiMarble' : 'was imported';
	return `${packOrigin(pack.name)} ${how}, so it isn't yours to change. New Pack… makes one that is.`;
}

/** How many themes, skins and decor items a Pack holds, its own and the ones the app draws */
function packCounts(pack: Pick<TPack, 'themes' | 'items' | 'builtInDecor' | 'builtIn'>): { themes: number; skins: number; decor: number } {
	const builtIn = pack.builtIn ?? [];
	return {
		themes: pack.themes.length + builtIn.filter((item) => item.kind === 'theme').length,
		skins: pack.items.filter((item) => item.manifest?.role === 'skin').length + builtIn.filter((item) => item.kind === 'skin').length,
		decor: pack.items.filter((item) => item.manifest?.role !== 'skin').length + pack.builtInDecor.length
	};
}

/** What a Pack holds, in words: "1 theme, 4 skins, 8 decor items" */
export function packContents(pack: Pick<TPack, 'themes' | 'items' | 'builtInDecor' | 'builtIn'>): string {
	const { themes, skins, decor } = packCounts(pack);
	const counted = (count: number, one: string, many: string): string => (count > 0 ? `${count} ${count === 1 ? one : many}` : '');
	const parts = [counted(themes, 'theme', 'themes'), counted(skins, 'skin', 'skins'), counted(decor, 'decor item', 'decor items')];
	return parts.filter(Boolean).join(', ') || 'Nothing yet';
}

export function libraryItemLabel(item: TLibraryItem): string {
	return label(item);
}

function label(item: TLibraryItem): string {
	return item.manifest?.label ?? item.id;
}
