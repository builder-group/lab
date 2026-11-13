import type { TCore } from '@/environment/core';
import { categoryLabel, formatFactValue, formatSize, formatUnit, roundFigure } from '@/modules/inspector/format';
import { catalogParts } from '@/modules/project';

export interface TCatalogEntry {
	pack: TCore.Pack;
	part: TCore.PartDefinition;
}

interface TSearchText {
	/** Everything a search can find */
	text: string;
	/** The name, also as a person might run it together: "5 A" reads as "5a" too */
	name: string;
	nameWords: ReadonlySet<string>;
	/** What it is, by its category and the everyday words a pack gives */
	isWords: ReadonlySet<string>;
	/** The kind of thing it joins, so a search can bring the most common kind up first */
	family: string | null;
}

/** What a name is cut at into the words it goes by. `12.8V/100Ah` is two words, and a decimal point stays in its number. */
const WORD_BREAK = /[^\p{L}\p{N}.]+/u;

const searchTexts = new WeakMap<TCore.PartDefinition, TSearchText>();

function factOf(part: TCore.PartDefinition, name: string): unknown {
	for (const behaviour of part.behaviours ?? []) {
		const value = behaviour.facts?.[name]?.value;
		if (value != null) {
			return value;
		}
	}
	return undefined;
}

const twinsOfPacks = new WeakMap<TCore.Pack, ReadonlySet<TCore.PartDefinition>>();

/**
 * Parts with no size that a part of the same family and rating, of known size, says all about: the same fuse twice in a list, once
 * as a dashed box. They stay in the pack and in projects that use them, and a search for the exact name still finds them.
 */
function sizelessTwins(pack: TCore.Pack): ReadonlySet<TCore.PartDefinition> {
	const cached = twinsOfPacks.get(pack);
	if (cached != null) {
		return cached;
	}
	const key = (part: TCore.PartDefinition): string | null => {
		const family = factOf(part, 'family');
		const rating = factOf(part, 'rating');
		return family != null && rating != null ? `${String(family)}|${String(rating)}` : null;
	};
	const sized = new Set(pack.parts.filter((part) => formatSize(part.body) != null).map(key));
	const twins = new Set(pack.parts.filter((part) => formatSize(part.body) == null && key(part) != null && sized.has(key(part))));
	twinsOfPacks.set(pack, twins);
	return twins;
}

/** Everyday words a pack gives for a part or for its category */
function searchWordsOf(pack: TCore.Pack, part: TCore.PartDefinition): string[] {
	const words = pack.searchWords ?? {};
	return [...(words[part.id.replace(`${pack.manifest.id}/`, '')] ?? []), ...(words[part.id] ?? []), ...(part.category != null ? (words[part.category] ?? []) : [])];
}

function searchTextOf(entry: TCatalogEntry): TSearchText {
	const { part, pack } = entry;
	const cached = searchTexts.get(part);
	if (cached != null) {
		return cached;
	}
	const lower = part.name.toLowerCase();
	const name = `${lower} ${lower.replace(/(\d) ([a-z])\b/g, '$1$2')}`;
	const text = [name, part.brand, part.model, part.category != null ? categoryLabel(part.category) : null, keySpec(part), ...searchWordsOf(pack, part)].filter((item) => item != null).join(' ').toLowerCase();
	const isWords = new Set([part.category != null ? categoryLabel(part.category).toLowerCase() : '', ...searchWordsOf(pack, part).map((word) => word.toLowerCase())].flatMap((phrase) => [phrase, ...phrase.split(/\s+/)]).filter((word) => word !== ''));
	const family = part.material != null ? null : (part.ports?.[0]?.kind ?? null);
	// `Water pump, compact` is called a pump as much as `Diesel dosing pump` is, and a typed `12.8v/100ah` is still whole
	const spaced = name.split(/\s+/);
	const nameWords = new Set(/[^\p{L}\p{N}.\s]/u.test(name) ? [...spaced, ...name.split(WORD_BREAK)] : spaced);
	const found = { text, name, nameWords, isWords, family };
	searchTexts.set(part, found);
	return found;
}

/**
 * Best first: a name that is the search, then what the search says it is and its name says too, then what it says it is by its
 * category, then names that hold each word whole, then parts of words, then anything else that holds it. Among equals what's most
 * common among the results comes first, then a part of no named brand comes first, as it claims the least.
 */
export function searchCatalog(packs: TCore.Pack[], query: string): TCatalogEntry[] {
	const words = query.trim().toLowerCase().split(/\s+/).filter((word) => word !== '');
	const entries = catalogParts(packs);
	if (!words.length) {
		return entries;
	}
	const scored: { entry: TCatalogEntry; score: number; family: string | null }[] = [];
	const familySizes = new Map<string, number>();
	for (const entry of entries) {
		const { text, name, nameWords, isWords, family } = searchTextOf(entry);
		if (!words.every((word) => text.includes(word))) {
			continue;
		}
		if (sizelessTwins(entry.pack).has(entry.part) && entry.part.name.toLowerCase() !== words.join(' ')) {
			continue;
		}
		const isInName = words.every((word) => name.includes(word));
		const isWhole = words.every((word) => nameWords.has(word));
		const isTheName = entry.part.name.toLowerCase() === words.join(' ');
		const isWhatItIs = words.every((word) => isWords.has(word));
		scored.push({ entry, score: isTheName ? -3 : isWhatItIs ? (isWhole ? -2 : -1) : (isInName ? (name.startsWith(words[0] ?? '') ? 0 : 1) : 2) + (isWhole ? 0 : 3), family });
		if (family != null) {
			familySizes.set(family, (familySizes.get(family) ?? 0) + 1);
		}
	}
	const familySize = (one: { family: string | null }): number => (one.family != null ? (familySizes.get(one.family) ?? 0) : 0);
	return scored.sort((a, b) => a.score - b.score || familySize(b) - familySize(a) || Number(a.entry.part.brand != null) - Number(b.entry.part.brand != null) || compareNames(a.entry.part.name, b.entry.part.name)).map(({ entry }) => entry);
}

/** How much of a word still being typed has to be there before it counts as the word */
const LEAST_TYPED = 3;

/**
 * Whether a part really is what was searched for, so Enter can take it unseen. Every word has to be one the part goes by, whole,
 * or the start of one for the word still being typed. Letters that merely occur somewhere in its text aren't enough.
 */
export function isStrongMatch(entry: TCatalogEntry, query: string): boolean {
	const words = query.toLowerCase().split(WORD_BREAK).filter((word) => word !== '');
	if (words.length === 0) {
		return false;
	}
	const { name, isWords } = searchTextOf(entry);
	const allWords = new Set([...`${name} ${entry.part.brand ?? ''} ${entry.part.model ?? ''}`.toLowerCase().split(WORD_BREAK), ...isWords].filter((one) => one !== ''));
	return words.every((word, index) => allWords.has(word) || (index === words.length - 1 && word.length >= LEAST_TYPED && [...allWords].some((one) => one.startsWith(word))));
}

/** Numbers in order, so a 40 A fuse comes before a 150 A one */
function compareNames(a: string, b: string): number {
	return a.localeCompare(b, undefined, { numeric: true });
}

/** What you draw with is known by its size: an area, then a diameter, then whatever else it measures */
export function materialMeasure(part: TCore.PartDefinition): { value: number; unit: string } | null {
	const measured = Object.values(part.material?.facts ?? {}).flatMap((fact) => (fact != null && typeof fact.value === 'number' && fact.unit != null ? [{ value: fact.value, unit: fact.unit }] : []));
	return measured.find((one) => one.unit === 'mm2') ?? measured.find((one) => one.unit === 'mm') ?? measured[0] ?? null;
}

export function materialSize(part: TCore.PartDefinition): string | null {
	const facts = Object.values(part.material?.facts ?? {}).flatMap((fact) => (fact != null && typeof fact.value !== 'object' ? [fact] : []));
	const measure = materialMeasure(part);
	const fact = measure ?? facts[0];
	// A size converted from another system has more digits than anyone buys by, as `2/0 AWG` is 67.43 mm²
	return fact != null ? formatFactValue(typeof fact.value === 'number' ? roundFigure(fact.value, fact.unit) : fact.value, fact.unit) : null;
}

/** The one thing to know at a glance: its size, or for what you draw with its size and roll length, or its unit */
export function keySpec(part: TCore.PartDefinition): string | null {
	if (part.material != null) {
		const rolls = part.material.rollLengths ?? [];
		const pieces = [materialSize(part), rolls.length > 0 ? `${rolls.join(' or ')} m roll` : part.unit !== 'piece' ? `by the ${formatUnit(part.unit)}` : null];
		const text = pieces.filter((piece) => piece != null).join(', ');
		return text !== '' ? text : null;
	}
	const size = formatSize(part.body);
	if (size != null) {
		return size;
	}
	return part.unit !== 'piece' ? `by the ${formatUnit(part.unit)}` : part.brand;
}

/** Where a part sits among the versions it's sold in, from the fact `catalogGroup` on a behaviour. Packs choose the words. */
export interface TCatalogGroupFact {
	name: string;
	option: string;
	order: number;
}

export function catalogGroupOf(part: TCore.PartDefinition): TCatalogGroupFact | null {
	for (const behaviour of part.behaviours ?? []) {
		const value = behaviour.facts?.['catalogGroup']?.value;
		if (value != null && typeof value === 'object' && !Array.isArray(value)) {
			const { name, option, order } = value as Record<string, unknown>;
			if (typeof name === 'string' && typeof option === 'string' && typeof order === 'number') {
				return { name, option, order };
			}
		}
	}
	return null;
}

/** One row of a section: a single part, or a family of the versions one thing is sold in, which unfolds */
export type TCatalogItem = { type: 'part'; entry: TCatalogEntry } | { type: 'family'; key: string; name: string; entries: TCatalogEntry[] };

/** Folds parts that share a group into one row at the name's place. A group of one stays a plain part. */
export function catalogItems(entries: TCatalogEntry[]): TCatalogItem[] {
	const families = new Map<string, TCatalogEntry[]>();
	for (const entry of entries) {
		const group = catalogGroupOf(entry.part);
		if (group != null) {
			const key = `${entry.pack.manifest.id}/${group.name}`;
			families.set(key, [...(families.get(key) ?? []), entry]);
		}
	}
	const named: { name: string; item: TCatalogItem }[] = [];
	for (const entry of entries) {
		const group = catalogGroupOf(entry.part);
		const key = group != null ? `${entry.pack.manifest.id}/${group.name}` : '';
		const members = families.get(key);
		if (group == null || members == null || members.length < 2) {
			named.push({ name: entry.part.name, item: { type: 'part', entry } });
		} else if (members[0] === entry) {
			const inOrder = [...members].sort((a, b) => (catalogGroupOf(a.part)?.order ?? 0) - (catalogGroupOf(b.part)?.order ?? 0));
			named.push({ name: group.name, item: { type: 'family', key: `family:${key}`, name: group.name, entries: inOrder } });
		}
	}
	return named.sort((a, b) => compareNames(a.name, b.name)).map(({ item }) => item);
}

export interface TCatalogSection {
	key: string;
	label: string;
	entries: TCatalogEntry[];
	items: TCatalogItem[];
	/** Set above the first section of a pack when more than one pack is loaded */
	packLabel: string | null;
}

/** Sections by pack, then category. Parts with no category sit last in their pack. */
export function catalogSections(packs: TCore.Pack[]): TCatalogSection[] {
	const sections: TCatalogSection[] = [];
	for (const pack of packs) {
		const byCategory = new Map<string, TCatalogEntry[]>();
		for (const part of pack.parts) {
			if (sizelessTwins(pack).has(part)) {
				continue;
			}
			const key = part.category ?? '';
			byCategory.set(key, [...(byCategory.get(key) ?? []), { pack, part }]);
		}
		const keys = [...byCategory.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : categoryLabel(a).localeCompare(categoryLabel(b))));
		keys.forEach((key, index) => {
			const entries = (byCategory.get(key) ?? []).sort((a, b) => compareNames(a.part.name, b.part.name));
			sections.push({
				key: `${pack.manifest.id}/${key}`,
				label: key === '' ? 'Other' : categoryLabel(key),
				entries,
				items: catalogItems(entries),
				packLabel: index === 0 && packs.length > 1 ? `${pack.manifest.name} ${pack.manifest.version}` : null
			});
		});
	}
	return sections;
}
