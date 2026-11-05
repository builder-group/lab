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

export function originOf(pack: TCore.Pack): TCore.PartOrigin {
	return { packId: pack.manifest.id, version: pack.manifest.version };
}

/**
 * The copy of a catalog part that goes onto the parts list, with its drawing's text inside it, so the project opens
 * without its pack. Everything that runs `part.add` for a catalog part goes through this. The field is set only where the
 * core's definition has it.
 */
export function pinnedDefinition(pack: TCore.Pack, definition: TCore.PartDefinition): TCore.PartDefinition {
	if (!('artSvg' in definition)) {
		return definition;
	}
	return { ...definition, artSvg: definition.art != null ? (pack.art[definition.art] ?? null) : null } as TCore.PartDefinition;
}
