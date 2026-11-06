import type { TCore } from '@/environment/core';
import { categoryLabel, formatFactValue, formatSize, formatUnit } from '@/modules/inspector/format';
import { catalogParts } from '@/modules/project';

export interface TCatalogEntry {
	pack: TCore.Pack;
	part: TCore.PartDefinition;
}

const searchTexts = new WeakMap<TCore.PartDefinition, string>();

function searchTextOf(part: TCore.PartDefinition): string {
	const cached = searchTexts.get(part);
	if (cached != null) {
		return cached;
	}
	const text = [part.name, part.brand, part.model, part.category != null ? categoryLabel(part.category) : null, keySpec(part)].filter((item) => item != null).join(' ').toLowerCase();
	searchTexts.set(part, text);
	return text;
}

/** Best first: names that start with the search, then names that hold it, then anything else that holds it */
export function searchCatalog(packs: TCore.Pack[], query: string): TCatalogEntry[] {
	const words = query.trim().toLowerCase().split(/\s+/).filter((word) => word !== '');
	const entries = catalogParts(packs);
	if (!words.length) {
		return entries;
	}
	const scored: { entry: TCatalogEntry; score: number }[] = [];
	for (const entry of entries) {
		const text = searchTextOf(entry.part);
		if (!words.every((word) => text.includes(word))) {
			continue;
		}
		const name = entry.part.name.toLowerCase();
		const isInName = words.every((word) => name.includes(word));
		scored.push({ entry, score: isInName ? (name.startsWith(words[0] ?? '') ? 0 : 1) : 2 });
	}
	return scored.sort((a, b) => a.score - b.score || a.entry.part.name.localeCompare(b.entry.part.name)).map(({ entry }) => entry);
}

/** What you draw with is known by its size: an area, then a diameter, then whatever else it measures */
export function materialSize(part: TCore.PartDefinition): string | null {
	const facts = Object.values(part.material?.facts ?? {}).flatMap((fact) => (fact != null && typeof fact.value !== 'object' ? [fact] : []));
	const measured = facts.filter((fact) => typeof fact.value === 'number');
	const fact = measured.find((one) => one.unit === 'mm2') ?? measured.find((one) => one.unit === 'mm') ?? measured.find((one) => one.unit != null) ?? facts[0];
	return fact != null ? formatFactValue(fact.value, fact.unit) : null;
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

export interface TCatalogSection {
	key: string;
	label: string;
	entries: TCatalogEntry[];
	/** Set above the first section of a pack when more than one pack is loaded */
	packLabel: string | null;
}

/** Sections by pack, then category. Parts with no category sit last in their pack. */
export function catalogSections(packs: TCore.Pack[]): TCatalogSection[] {
	const sections: TCatalogSection[] = [];
	for (const pack of packs) {
		const byCategory = new Map<string, TCatalogEntry[]>();
		for (const part of pack.parts) {
			const key = part.category ?? '';
			byCategory.set(key, [...(byCategory.get(key) ?? []), { pack, part }]);
		}
		const keys = [...byCategory.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : categoryLabel(a).localeCompare(categoryLabel(b))));
		keys.forEach((key, index) => {
			sections.push({
				key: `${pack.manifest.id}/${key}`,
				label: key === '' ? 'Other' : categoryLabel(key),
				entries: (byCategory.get(key) ?? []).sort((a, b) => a.part.name.localeCompare(b.part.name)),
				packLabel: index === 0 && packs.length > 1 ? `${pack.manifest.name} ${pack.manifest.version}` : null
			});
		});
	}
	return sections;
}
