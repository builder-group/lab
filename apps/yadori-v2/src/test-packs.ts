import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildPack, type TCore } from '@/environment/core';

/** Loads a pack folder through the real validation, as a host does */
export function loadPackFolder(folder: string): TCore.Pack {
	const inFolder = (name: string): TCore.PackFile[] => {
		const path = join(folder, name);
		const exists = readdirSync(folder).includes(name) && statSync(path).isDirectory();
		return exists ? readdirSync(path).map((file) => ({ path: `${name}/${file}`, text: readFileSync(join(path, file), 'utf8') })) : [];
	};
	const [isPackOk, packErr, pack] = buildPack({
		pack: readFileSync(join(folder, 'pack.json'), 'utf8'),
		portKinds: readFileSync(join(folder, 'port-kinds.json'), 'utf8'),
		parts: inFolder('parts'),
		art: inFolder('art'),
		tables: inFolder('tables'),
		rules: inFolder('rules'),
		guide: inFolder('guide')
	});
	if (!isPackOk) {
		throw new Error(JSON.stringify(packErr));
	}
	return pack;
}

export const samplePack = (): TCore.Pack => loadPackFolder('crates/core/tests/packs/core-sample');
export const canBusPack = (): TCore.Pack => loadPackFolder('crates/core/tests/packs/can-bus');

export function partOf(pack: TCore.Pack, id: string): TCore.PartDefinition {
	const part = pack.parts.find((candidate) => candidate.id === id);
	if (part == null) {
		throw new Error(`No part ${id}`);
	}
	return part;
}
