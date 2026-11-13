import christmasManifest from '../../../packs/Christmas.marblepack/pack.json';
import neonManifest from '../../../packs/Neon.marblepack/pack.json';
import starterManifest from '../../../packs/Starter.marblepack/pack.json';
import studioManifest from '../../../packs/Studio.marblepack/pack.json';
import { SPackTheme, type TPackOrigin, type TPackTheme } from '@/modules/project';
import type { TAssetManifest } from './asset-manifest';

// What a Pack and a library item are, with nothing that talks to the host: the Starter Pack, its origin line and a theme as a Pack stores it.

export type TLibraryScope = 'project' | 'pack';

export interface TLibraryItem {
	id: string;
	scope: TLibraryScope;
	/** Absolute folder of the item */
	path: string;
	/** Null when `manifest.json` is missing or invalid; `manifestError` says why */
	manifest: TAssetManifest | null;
	manifestError: string | null;
	hasAsset: boolean;
	previewUrl: string | null;
	/** The imported Pack it lives in, null once in a project */
	packId: string | null;
}

/**
 * A Pack: one the app comes with, always there, or one imported on this Mac. Its themes and items as they stand in the
 * library, copied into a project when used.
 */
export interface TPack {
	id: string;
	/** Absolute folder; empty for one the app comes with, which the app reads itself */
	path: string;
	name: string;
	version: string;
	description: string | null;
	author: string | null;
	link: string | null;
	pictureUrl: string | null;
	themes: TPackTheme[];
	items: TLibraryItem[];
	/** Decor the app draws itself, by source such as `decor:bauble-red`, for a bundled Pack without assets yet */
	builtInDecor: string[];
	/** Themes and skins the app draws itself, for the Packs the app comes with */
	builtIn?: readonly TPackBuiltIn[];
	/** Its `AGENTS.md`: look notes for agents, such as mood, palette, which skin on what and what to avoid */
	agentNotes: string | null;
	/** Its `references/` stills, as URLs the window can show */
	referenceUrls: string[];
}

export interface TPackBuiltIn {
	kind: 'theme' | 'skin';
	label: string;
	source: string;
}

export const STARTER_PACK_ID = 'starter';
/** The origin line of everything in the Starter Pack */
export const STARTER_ORIGIN = 'Starter';

interface TBundledManifest {
	id: string;
	name: string;
	version: string;
	description: string;
	author: string;
	items: readonly { kind: string; id: string; label: string; source: string }[];
}

/** A Pack that ships inside the app, as its manifest describes it */
function bundledPack(manifest: TBundledManifest): TPack {
	return {
		id: manifest.id,
		path: '',
		name: manifest.name,
		version: manifest.version,
		description: manifest.description,
		author: manifest.author,
		link: null,
		pictureUrl: null,
		themes: [],
		items: [],
		builtInDecor: manifest.items.filter((item) => item.kind === 'decor').map((item) => item.source),
		builtIn: manifest.items.flatMap((item) => (item.kind === 'decor' ? [] : [{ kind: item.kind as TPackBuiltIn['kind'], label: item.label, source: item.source }])),
		// Read by `packNotes` in the library, as only Vite reads Markdown in
		agentNotes: null,
		referenceUrls: []
	};
}

export const STARTER_PACK: TPack = bundledPack(starterManifest);

/**
 * The Packs that ship inside the app, Starter first, like Blender's Essentials library: always there on every Mac, never
 * added or removed. Their themes and skins are drawn by the app, so they always render. `BUILT_IN_PACK_IDS` in pack.rs.
 */
export const BUNDLED_PACKS: readonly TPack[] = [STARTER_PACK, ...[studioManifest, neonManifest, christmasManifest].map(bundledPack)];

/** Whether a Pack is one the app comes with */
export function isBundledPack(packId: string): boolean {
	return BUNDLED_PACKS.some((pack) => pack.id === packId);
}

/** The themes and skins a bundled Pack holds that the app draws itself; none for any other Pack */
export function bundledBuiltIn(packId: string): readonly TPackBuiltIn[] {
	return BUNDLED_PACKS.find((pack) => pack.id === packId)?.builtIn ?? [];
}

const PACK_OF_SOURCE = new Map(BUNDLED_PACKS.flatMap((pack) => [...(pack.builtIn ?? []).map((item) => item.source), ...pack.builtInDecor].map((source) => [source, packOriginOf(pack)] as const)));

/** The bundled Pack a built-in theme (`theme:studio`), skin (`platform:gold`) or decor item comes from */
export function bundledPackOf(source: string): TPackOrigin | null {
	return PACK_OF_SOURCE.get(source) ?? null;
}

/** Every Pack on this Mac, Starter first and the rest by name, as the pickers head them: the ones the app comes with, whatever an older version left on disk under their IDs, and the imported ones */
export function withBuiltInPacks(imported: readonly TPack[]): TPack[] {
	const others = [...BUNDLED_PACKS.filter((pack) => pack.id !== STARTER_PACK_ID), ...imported.filter((pack) => !isBundledPack(pack.id))];
	return [STARTER_PACK, ...others.sort((a, b) => a.name.localeCompare(b.name))];
}

/** What a copy of this Pack's items records */
export function packOriginOf(pack: Pick<TPack, 'id' | 'name' | 'version' | 'author' | 'link'>): TPackOrigin {
	return { packId: pack.id, packName: pack.name, version: pack.version, ...(pack.author != null ? { author: pack.author } : {}), ...(pack.link != null ? { link: pack.link } : {}) };
}

/** A Pack's name as an origin line: "Christmas Pack", and the Starter Pack's own "Starter" */
export function packOrigin(name: string): string {
	if (name === STARTER_PACK.name) return STARTER_ORIGIN;
	return /\bpack$/i.test(name) ? name : `${name} Pack`;
}

/** The origin line of what came from a Pack: "Autumn Pack", with "· Not on This Mac" for an imported one this Mac doesn't have */
export function packOriginLine(origin: Pick<TPackOrigin, 'packId' | 'packName'>, hasPack: (packId: string) => boolean): string {
	return isBundledPack(origin.packId) || hasPack(origin.packId) ? packOrigin(origin.packName) : `${packOrigin(origin.packName)} · ${NOT_ON_THIS_MAC}`;
}

/** What a Pack's heading adds while this Mac doesn't have it */
export const NOT_ON_THIS_MAC = 'Not on This Mac';

export function parsePackTheme(json: string): TPackTheme | null {
	try {
		const parsed = SPackTheme.safeParse(JSON.parse(json));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}
