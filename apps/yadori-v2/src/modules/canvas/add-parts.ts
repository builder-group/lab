import type { TCore } from '@/environment/core';
import { catalogGroupOf, catalogItems, catalogSections, type TCatalogEntry, type TCatalogItem } from '@/modules/catalog/catalog-search';
import { humanise } from '@/modules/inspector/format';
import { catalogParts, portKindsConnect } from '@/modules/project';

/** One thing to press in the add panel: a shelf to look along, a family of versions to choose from, or a part */
export type TAddTile =
	| { type: 'shelf'; key: string; label: string; entries: TCatalogEntry[]; sample: TCatalogEntry | null }
	| { type: 'family'; key: string; name: string; entries: TCatalogEntry[] }
	| { type: 'part'; key: string; entry: TCatalogEntry };

const CABLES_AND_HOSES = 'cables-and-hoses';

export function entryKey(entry: TCatalogEntry): string {
	return `${entry.pack.manifest.id}/${entry.part.id}`;
}

function isDrawn(entry: TCatalogEntry): boolean {
	return entry.part.art != null || entry.part.artSvg != null;
}

function shelfOf(key: string, label: string, entries: TCatalogEntry[]): TAddTile {
	return { type: 'shelf', key, label, entries, sample: entries.find(isDrawn) ?? entries[0] ?? null };
}

/**
 * The shelves to browse: what's drawn with comes first, then each category, one shelf however many packs bring it. Who sells
 * it doesn't matter when looking for a kind of thing.
 */
export function addShelves(packs: TCore.Pack[]): TAddTile[] {
	const materials: TCatalogEntry[] = [];
	const shelves = new Map<string, TCatalogEntry[]>();
	for (const section of catalogSections(packs)) {
		for (const entry of section.entries) {
			if (entry.part.material != null) {
				materials.push(entry);
			} else {
				shelves.set(section.label, [...(shelves.get(section.label) ?? []), entry]);
			}
		}
	}
	const named = [...shelves.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, entries]) => shelfOf(label, label, entries));
	return [...(materials.length > 0 ? [shelfOf(CABLES_AND_HOSES, 'Cables and hoses', materials)] : []), ...named];
}

export function isCablesShelf(key: string): boolean {
	return key === CABLES_AND_HOSES;
}

/** What's on a shelf, with the versions one thing is sold in folded into one tile */
export function tilesOf(entries: TCatalogEntry[]): TAddTile[] {
	return catalogItems(entries).map(itemTile);
}

function itemTile(item: TCatalogItem): TAddTile {
	return item.type === 'part' ? { type: 'part', key: entryKey(item.entry), entry: item.entry } : { type: 'family', key: item.key, name: item.name, entries: item.entries };
}

export function partTiles(entries: TCatalogEntry[]): TAddTile[] {
	return entries.map((entry) => ({ type: 'part', key: entryKey(entry), entry }));
}

/** A version of something by what tells it from the others */
export function tileName(tile: Extract<TAddTile, { type: 'part' }>, isInFamily: boolean): string {
	return isInFamily ? (catalogGroupOf(tile.entry.part)?.option ?? tile.entry.part.name) : tile.entry.part.name;
}

/** The port on a part that fits this one best: the same polarity first, then one that states none, then the one facing back along `towards` */
export function portToTake(definition: TCore.PartDefinition, from: TCore.Port, kinds: Map<string, TCore.PortKind>, towards: { x: number; y: number } | null): TCore.Port | null {
	const fromKind = kinds.get(from.kind);
	const polarity = from.facts?.['polarity']?.value;
	const ports = (definition.ports ?? []).filter((port) => {
		const kind = kinds.get(port.kind);
		return kind != null && fromKind != null ? portKindsConnect(fromKind, kind) : port.kind === from.kind;
	});
	const rank = (port: TCore.Port): number => {
		const own = port.facts?.['polarity']?.value;
		return own === polarity ? 0 : own == null || polarity == null ? 1 : 2;
	};
	const facing = (port: TCore.Port): number => (towards != null ? port.x * towards.x + port.y * towards.y : 0);
	return [...ports].sort((a, b) => rank(a) - rank(b) || facing(b) - facing(a))[0] ?? null;
}

/** Whether this part has somewhere to take this port. What's cut to length has no ports of its own. */
export function connectsTo(definition: TCore.PartDefinition, from: TCore.Port, kinds: Map<string, TCore.PortKind>): boolean {
	return definition.material == null && portToTake(definition, from, kinds, null) != null;
}

const RECENTS_KEY = 'yadori.recent-parts';
const MOST_RECENTS = 6;

function readRecentKeys(): string[] {
	try {
		const stored = JSON.parse(localStorage.getItem(RECENTS_KEY) ?? '[]') as unknown;
		return Array.isArray(stored) ? stored.filter((key): key is string => typeof key === 'string') : [];
	} catch {
		return [];
	}
}

export function noteRecent(entry: TCatalogEntry): void {
	try {
		const key = entryKey(entry);
		localStorage.setItem(RECENTS_KEY, JSON.stringify([key, ...readRecentKeys().filter((one) => one !== key)].slice(0, MOST_RECENTS)));
	} catch {
		// Storage is a convenience here. Without it, there's nothing recent to offer next time.
	}
}

export function recentEntries(packs: TCore.Pack[]): TCatalogEntry[] {
	const byKey = new Map(catalogParts(packs).map((entry) => [entryKey(entry), entry]));
	return readRecentKeys().flatMap((key) => {
		const entry = byKey.get(key);
		return entry != null ? [entry] : [];
	});
}

export function kindName(packs: TCore.Pack[], kind: string): string {
	return packs.flatMap((pack) => pack.portKinds).find((one) => one.id === kind)?.name ?? humanise(kind);
}
