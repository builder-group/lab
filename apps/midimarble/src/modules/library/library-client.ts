import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import { createState } from 'feature-state';
import { Err, Ok, type TResult } from 'tuple-result';
import { specta } from '@/environment/specta';
import type { TPackOrigin } from '@/modules/project';
import { parseAssetManifest, parseCandidateManifest, serializeAssetManifest, uniqueItemId, type TAssetManifest, parsePackTheme, bundledBuiltIn, isBundledPack, withBuiltInPacks, type TLibraryItem, type TPack } from '@/modules/scene';

/**
 * Asset libraries: the project library in `<package>/assets/` and imported Packs in the app's support folder. Both
 * use `<id>/{manifest.json, asset.blend, preview.png}`. The Packs the app comes with are its own. The browser
 * development surface has no libraries: it has only those, and can't import or remove any.
 */
export const library = {
	isAvailable(): boolean {
		return isTauri();
	},

	async list(packagePath: string): Promise<TResult<TLibraryItem[], Error>> {
		if (!isTauri()) return Ok([]);
		const result = await specta.commands.libraryList(packagePath);
		if (result.status === 'error') return Err(new Error(result.error));
		return Ok(result.data.map(toLibraryItem));
	},

	/** Copies an added Pack's item into the project so the package stays portable */
	async import(packagePath: string, itemId: string, packId: string): Promise<TResult<TLibraryItem, Error>> {
		if (!isTauri()) return Err(unavailable());
		const result = await specta.commands.libraryImport(packagePath, itemId, packId);
		if (result.status === 'error') return Err(new Error(result.error));
		return Ok(toLibraryItem(result.data));
	},

	async remove(packagePath: string, itemId: string): Promise<TResult<void, Error>> {
		if (!isTauri()) return Err(unavailable());
		const result = await specta.commands.libraryRemove(packagePath, itemId);
		if (result.status === 'error') return Err(new Error(result.error));
		return Ok(undefined);
	},

	/**
	 * Adds an asset from outside the project, checking its manifest. `path` is a folder with
	 * `asset.blend` or a `.blend` file; `manifestJson` is the manifest as an agent wrote it, or Make a Copy's (`copy`).
	 */
	async addAsset(packagePath: string, path: string, manifestJson: string, pack?: TPackOrigin, origin: 'agent' | 'copy' = 'agent'): Promise<TResult<TLibraryItem, Error>> {
		if (!isTauri()) return Err(unavailable());
		const [isManifestOk, manifestErr, manifest] = parseCandidateManifest(manifestJson);
		if (!isManifestOk) return Err(new Error(`This item's manifest can't be read: ${manifestErr.message}`));
		const [isListOk, listErr, items] = await library.list(packagePath);
		if (!isListOk) return Err(listErr);
		const itemId = uniqueItemId(
			manifest.id,
			items.map((item) => item.id)
		);
		const stored: TAssetManifest = { ...manifest, id: itemId, origin, ...(pack != null ? { pack } : {}) };
		const result = await specta.commands.libraryAddAsset(packagePath, path, itemId, serializeAssetManifest(stored));
		if (result.status === 'error') return Err(new Error(result.error));
		return Ok(toLibraryItem(result.data));
	},

	/** The imported Packs and this Mac's own, in the app's library folder */
	async listPacks(): Promise<TResult<TPack[], Error>> {
		if (!isTauri()) return Ok([]);
		const result = await specta.commands.libraryListPacks();
		if (result.status === 'error') return Err(new Error(result.error));
		return Ok(result.data.map(toPack));
	},

	async importPack(path: string): Promise<TResult<TPack, Error>> {
		if (!isTauri()) return Err(unavailable());
		const result = await specta.commands.libraryImportPack(path);
		if (result.status === 'error') return Err(new Error(result.error));
		return Ok(toPack(result.data));
	},

	/** New Pack…: a Pack of this Mac's own beside the imported ones, filled from the project */
	async createPack(packagePath: string, name: string, themes: specta.PackThemeDto[], assetIds: string[], agentNotes: string | null): Promise<TResult<TPack, Error>> {
		if (!isTauri()) return Err(unavailable());
		return packResult(await specta.commands.libraryCreatePack(packagePath, name, themes, assetIds, agentNotes));
	},

	/** The project's themes and items into a Pack of this Mac's own; the others refuse */
	async addToPack(packagePath: string, packId: string, themes: specta.PackThemeDto[], assetIds: string[]): Promise<TResult<TPack, Error>> {
		if (!isTauri()) return Err(unavailable());
		return packResult(await specta.commands.libraryAddToPack(packagePath, packId, themes, assetIds));
	},

	async removeFromPack(packId: string, itemId: string): Promise<TResult<TPack, Error>> {
		if (!isTauri()) return Err(unavailable());
		return packResult(await specta.commands.libraryRemoveFromPack(packId, itemId));
	},

	async renamePackTheme(packId: string, themeId: string, name: string): Promise<TResult<TPack, Error>> {
		if (!isTauri()) return Err(unavailable());
		return packResult(await specta.commands.libraryRenamePackTheme(packId, themeId, name));
	},

	/** Notes for Agents of a Pack of this Mac's own, its `AGENTS.md` */
	async setPackNotes(packId: string, notes: string): Promise<TResult<TPack, Error>> {
		if (!isTauri()) return Err(unavailable());
		return packResult(await specta.commands.librarySetPackNotes(packId, notes));
	},

	async removePack(packId: string): Promise<TResult<void, Error>> {
		if (!isTauri()) return Err(unavailable());
		const result = await specta.commands.libraryRemovePack(packId);
		if (result.status === 'error') return Err(new Error(result.error));
		return Ok(undefined);
	}
};

/**
 * Every Pack on this Mac, for every project, like Blender's asset libraries: the ones the app comes with, always, then
 * the imported ones. Insert, the pickers and the Themes browser read this list.
 */
export const packsOnThisMac = createState<TPack[]>(withBuiltInPacks([]));

/** Whether this Mac has a Pack: always one the app comes with, else an imported one */
export function hasPack(packId: string): boolean {
	return isBundledPack(packId) || packsOnThisMac.get().some((pack) => pack.id === packId);
}

/** The built-in Decor the Packs offer, by source */
export function packsBuiltInDecor(): string[] {
	return packsOnThisMac.get().flatMap((pack) => pack.builtInDecor);
}

function packResult(result: { status: 'ok'; data: specta.PackDto } | { status: 'error'; error: string }): TResult<TPack, Error> {
	return result.status === 'error' ? Err(new Error(result.error)) : Ok(toPack(result.data));
}

function toPack(dto: specta.PackDto): TPack {
	return {
		id: dto.id,
		path: dto.path,
		name: dto.name,
		version: dto.version,
		description: dto.description,
		author: dto.author,
		link: dto.link,
		...(dto.isOwn ? { isOwn: true } : {}),
		pictureUrl: dto.picturePath != null ? convertFileSrc(dto.picturePath) : null,
		builtInDecor: dto.builtInDecor,
		builtIn: bundledBuiltIn(dto.id),
		agentNotes: dto.agentsMd,
		referenceUrls: dto.referencePaths.map((path) => convertFileSrc(path)),
		// A theme that can't be read is left out; the Pack's other items still work
		themes: dto.themesJson.flatMap((json) => parsePackTheme(json) ?? []),
		items: dto.items.map(toLibraryItem)
	};
}

function toLibraryItem(dto: specta.LibraryItemDto): TLibraryItem {
	let manifest: TAssetManifest | null = null;
	let manifestError: string | null = 'manifest.json is missing';
	if (dto.manifestJson != null) {
		const [isManifestOk, manifestErr, parsed] = parseAssetManifest(dto.manifestJson);
		manifest = isManifestOk ? parsed : null;
		manifestError = isManifestOk ? null : manifestErr.message;
	}
	return {
		id: dto.id,
		scope: dto.scope,
		path: dto.path,
		manifest,
		manifestError,
		hasAsset: dto.hasAsset,
		previewUrl: dto.previewPath != null ? convertFileSrc(dto.previewPath) : null,
		packId: dto.packId
	};
}

function unavailable(): Error {
	return new Error('Packs work in the desktop app. Open MidiMarble on your Mac.');
}
