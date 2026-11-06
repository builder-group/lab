import type { TCore } from '@/environment/core';

/** The port kinds of every loaded pack, by ID. The first pack wins, as in the core. */
export function portKindsOf(packs: TCore.Pack[]): Map<string, TCore.PortKind> {
	const kinds = new Map<string, TCore.PortKind>();
	for (const pack of packs) {
		for (const kind of pack.portKinds) {
			if (!kinds.has(kind.id)) {
				kinds.set(kind.id, kind);
			}
		}
	}
	return kinds;
}

/** Which ports stay lit during a drag. One side listing the other is enough, as in the core's check. */
export function portKindsConnect(a: TCore.PortKind, b: TCore.PortKind): boolean {
	return (a.connectsTo ?? []).includes(b.id) || (b.connectsTo ?? []).includes(a.id);
}

/** The parts available to add, across the loaded packs */
export function catalogParts(packs: TCore.Pack[]): { pack: TCore.Pack; part: TCore.PartDefinition }[] {
	return packs.flatMap((pack) => pack.parts.map((part) => ({ pack, part })));
}

/** What a person's own part can start from when what they want isn't in the catalog, from what packs offer */
export interface TOwnPartStart {
	pack: TCore.Pack;
	part: TCore.PartDefinition;
	label: string;
	connects: string;
}

export function ownPartStarts(packs: TCore.Pack[]): TOwnPartStart[] {
	return packs.flatMap((pack) =>
		(pack.ownPartStarts ?? []).flatMap((start) => {
			const part = pack.parts.find((one) => one.id === start.part);
			return part != null ? [{ pack, part, label: start.label, connects: start.connects }] : [];
		})
	);
}

export function originOf(pack: TCore.Pack): TCore.PartOrigin {
	return { packId: pack.manifest.id, version: pack.manifest.version };
}

/**
 * The copy of a catalog part that goes onto the parts list, with its drawing's text inside it, so the project opens
 * without its pack. Everything that runs `part.add` for a catalog part goes through this.
 */
export function pinnedDefinition(pack: TCore.Pack, definition: TCore.PartDefinition): TCore.PartDefinition {
	return { ...definition, artSvg: definition.art != null ? (pack.art[definition.art] ?? null) : null };
}

/** The part on the list that came from this catalog part, if it's there */
export function listedPartOf(project: TCore.Project, pack: TCore.Pack, definition: TCore.PartDefinition): string | null {
	for (const [id, part] of Object.entries(project.parts)) {
		if (part.origin?.packId === pack.manifest.id && part.definition.id === definition.id) {
			return id;
		}
	}
	return null;
}

/**
 * The key a catalog part goes under on the list. A pack's part ID already names it across packs, so it stays recognisable,
 * and a hand-made part that took the key first doesn't block it.
 */
export function catalogPartKey(project: TCore.Project, definition: TCore.PartDefinition): string {
	if (project.parts[definition.id] == null) {
		return definition.id;
	}
	for (let index = 2; ; index += 1) {
		const candidate = `${definition.id}-${String(index)}`;
		if (project.parts[candidate] == null) {
			return candidate;
		}
	}
}

/** Puts a catalog part on the list without placing it, or asks for one more when it's there already */
export function addFromCatalogCommands(project: TCore.Project, pack: TCore.Pack, definition: TCore.PartDefinition): { partId: string; commands: { name: string; input: unknown }[] } {
	const listed = listedPartOf(project, pack, definition);
	if (listed != null) {
		const extraQuantity = (project.parts[listed]?.extraQuantity ?? 0) + 1;
		return { partId: listed, commands: [{ name: 'part.setExtraQuantity', input: { id: listed, extraQuantity } }] };
	}
	const partId = catalogPartKey(project, definition);
	// A part first added to the list is wanted once, so it counts for one until it's placed. What you draw with counts by what's drawn.
	const extraQuantity = definition.material != null ? 0 : 1;
	return { partId, commands: [{ name: 'part.add', input: { id: partId, definition: pinnedDefinition(pack, definition), origin: originOf(pack), extraQuantity } }] };
}
