import type { TCore } from '@/environment/core';
import { catalogGroupOf, catalogItems, catalogSections, type TCatalogEntry, type TCatalogItem } from '@/modules/catalog/catalog-search';
import { categoryLabel, humanise } from '@/modules/inspector/format';
import { catalogParts, materialWords, portKindsConnect } from '@/modules/project';
import type { TFlowPlace } from './placement';

/** One thing to press in the add panel: a shelf to look along, a family of versions to choose from, or a part */
export type TAddTile =
	| { type: 'shelf'; key: string; label: string; entries: TCatalogEntry[]; sample: TCatalogEntry | null }
	| { type: 'family'; key: string; name: string; entries: TCatalogEntry[] }
	| { type: 'part'; key: string; entry: TCatalogEntry };

/** The shelf of everything drawn with, across categories, which the sidebar and `R` open on */
export const DRAWN_WITH = 'drawn-with';

export function entryKey(entry: TCatalogEntry): string {
	return `${entry.pack.manifest.id}/${entry.part.id}`;
}

function isDrawn(entry: TCatalogEntry): boolean {
	return entry.part.art != null || entry.part.artSvg != null;
}

function shelfOf(key: string, label: string, entries: TCatalogEntry[]): TAddTile {
	return { type: 'shelf', key, label, entries, sample: entries.find(isDrawn) ?? entries[0] ?? null };
}

/** Shelves under one head, or none when no pack gathers anything */
export interface TAddGroup {
	label: string | null;
	shelves: TAddTile[];
}

/**
 * The shelves to browse, in the groups packs give them and the order that goes in, so they read as a system is thought of. One
 * shelf per category in a group, however many packs bring it. A category no pack gathers still gets a shelf, in a group at the
 * end, in the order of its name, so a pack with no groups at all still shows everything.
 */
export function addGroups(packs: TCore.Pack[]): TAddGroup[] {
	const groups = new Map<string, { order: number; categories: Map<string, TCatalogEntry[]> }>();
	const homes = new Map<string, string>();
	for (const pack of packs) {
		for (const group of pack.catalogGroups ?? []) {
			const found = groups.get(group.name) ?? { order: group.order, categories: new Map<string, TCatalogEntry[]>() };
			found.order = Math.min(found.order, group.order);
			groups.set(group.name, found);
			for (const category of group.categories) {
				homes.set(`${pack.manifest.id}/${category}`, group.name);
				found.categories.set(category, found.categories.get(category) ?? []);
			}
		}
	}
	const others = new Map<string, TCatalogEntry[]>();
	for (const section of catalogSections(packs)) {
		for (const entry of section.entries) {
			const category = entry.part.category ?? '';
			const home = groups.get(homes.get(`${entry.pack.manifest.id}/${category}`) ?? '');
			const shelf = home?.categories.get(category);
			if (shelf != null) {
				shelf.push(entry);
			} else {
				others.set(section.label, [...(others.get(section.label) ?? []), entry]);
			}
		}
	}
	const gathered = [...groups.entries()]
		.sort(([, a], [, b]) => a.order - b.order)
		.map(([label, group]): TAddGroup => ({ label, shelves: [...group.categories.entries()].filter(([, entries]) => entries.length > 0).map(([category, entries]) => shelfOf(`${label}/${category}`, categoryLabel(category), sortedByName(entries))) }))
		.filter((group) => group.shelves.length > 0);
	const rest = [...others.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, entries]) => shelfOf(label, label, entries));
	return [...gathered, ...(rest.length > 0 ? [{ label: gathered.length > 0 ? 'Other' : null, shelves: rest }] : [])];
}

/** Everything drawn with, as one shelf */
export function drawnWithShelf(packs: TCore.Pack[]): TAddTile | null {
	const entries = catalogSections(packs).flatMap((section) => section.entries.filter((entry) => entry.part.material != null));
	return entries.length > 0 ? shelfOf(DRAWN_WITH, materialWords(packs).shelf, entries) : null;
}

function sortedByName(entries: TCatalogEntry[]): TCatalogEntry[] {
	return [...entries].sort((a, b) => a.part.name.localeCompare(b.part.name, undefined, { numeric: true }));
}

/** Where a part lies along the way a system runs, as its own pack orders them. A pack that says nothing, or a category it doesn't list, gives nothing to go by. */
export function flowPlaceOf(packs: TCore.Pack[], packId: string | null, category: string | null | undefined): TFlowPlace | null {
	const pack = packs.find((one) => one.manifest.id === packId);
	const order = pack?.flowOrder ?? [];
	const rank = category != null ? order.indexOf(category) : -1;
	return pack != null && rank >= 0 ? { pack: pack.manifest.id, rank, along: order.length > 1 ? rank / (order.length - 1) : 0 } : null;
}

/** The pack's one quiet line for a shelf or a family of versions. A family's own line comes before its category's. */
export function noteFor(entry: TCatalogEntry | null, familyName: string | null): string | null {
	if (entry == null) {
		return null;
	}
	const notes = entry.pack.catalogNotes ?? {};
	return (familyName != null ? notes[familyName] : null) ?? (entry.part.category != null ? notes[entry.part.category] : null) ?? null;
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

/**
 * The port on a part that fits this one best: the same on the fact its kind's connections differ by, then one that states
 * none, then the one facing back along `towards`
 */
export function portToTake(definition: TCore.PartDefinition, from: TCore.Port, kinds: Map<string, TCore.PortKind>, towards: { x: number; y: number } | null): TCore.Port | null {
	const fromKind = kinds.get(from.kind);
	const fact = fromKind?.looksByFact?.fact;
	const wanted = fact != null ? from.facts?.[fact]?.value : null;
	const ports = (definition.ports ?? []).filter((port) => {
		const kind = kinds.get(port.kind);
		return kind != null && fromKind != null ? portKindsConnect(fromKind, kind) : port.kind === from.kind;
	});
	const rank = (port: TCore.Port): number => {
		const own = fact != null ? port.facts?.[fact]?.value : null;
		return own === wanted ? 0 : own == null || wanted == null ? 1 : 2;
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
