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
