import { describe, expect, it } from 'vitest';
import { emptyProject, type TCore } from '@/environment/core';
import { loadPackFolder, samplePack } from '@/test-packs';
import { applyCommands } from './commands';
import { kindsAtEnds } from './material-carries';
import { jointLead, materialKindsOf, materialWords } from './material-words';

/** A domain no pack brings: compressed air, drawn with air lines and with rope. It has no analysis module. */
function inventedPack(): TCore.Pack {
	const sample = samplePack();
	const made = (id: string, kind: string, carries: string[]): TCore.PartDefinition => ({ ...sample.parts[0], id, name: id, ports: [], behaviours: [], body: null, art: null, sources: {}, price: null, priceHistory: [], material: { kind, rollLengths: [], facts: { carries: { value: carries, unit: null, source: null } } } }) as TCore.PartDefinition;
	const valve = { ...sample.parts[0], id: 'valve', name: 'Valve', behaviours: [], sources: {}, body: null, art: null, price: null, priceHistory: [], material: null, ports: [{ id: 'a', name: 'A', kind: 'air', x: 0, y: 0, facts: {} }, { id: 'b', name: 'B', kind: 'air', x: 0, y: 0, facts: {} }] } as TCore.PartDefinition;
	return {
		...sample,
		parts: [made('line', 'air-line', ['air']), made('rope', 'rope', ['pull']), valve],
		domains: [{ id: 'air', name: 'Air', analysis: null, conditions: [] }],
		portKinds: [{ id: 'air', name: 'Air', domain: 'air', connectsTo: ['air'] }] as TCore.PortKind[],
		materialKinds: { 'air-line': { one: 'air line', many: 'air lines', article: 'an', conductorsFact: null } }
	};
}

describe('materialWords function', () => {
	it('should speak of an invented domain in its own words, and of a kind no pack names by its name', () => {
		expect(materialWords([inventedPack()])).toEqual({ shelf: 'Air lines and ropes', add: 'Add an air line or rope', plain: 'air line or rope' });
	});

	it('should say what the bundled packs bring, each word once', () => {
		const packs = ['electrical-eu', 'gas-diesel', 'water-eu'].map((name) => loadPackFolder(`packs/${name}`));
		expect(materialWords(packs)).toEqual({ shelf: 'Cables and hoses', add: 'Add a cable or hose', plain: 'cable or hose' });
		expect(materialKindsOf(packs)['cable']?.conductorsFact).toBe('cores');
	});

	it('should say nothing of cables or hoses with nothing to draw with', () => {
		expect(materialWords([])).toEqual({ shelf: 'Rolls', add: 'Add a roll', plain: 'what you draw with' });
	});
});

describe('jointLead function', () => {
	function joined(pack: TCore.Pack): { project: TCore.Project; joint: TCore.Joint } {
		const [isOk, error, project] = applyCommands(emptyProject(), [
			{ name: 'part.add', input: { id: 'valve', definition: pack.parts.find((part) => part.id === 'valve') } },
			{ name: 'placement.add', input: { id: 'x', canvasId: 'canvas-1', partId: 'valve', x: 0, y: 0 } },
			{ name: 'placement.add', input: { id: 'y', canvasId: 'canvas-1', partId: 'valve', x: 100, y: 0 } }
		]);
		if (!isOk) {
			throw new Error(error.message);
		}
		return { project, joint: { a: { placementId: 'x', portId: 'a' }, b: { placementId: 'y', portId: 'b' } } };
	}

	it('should name what would otherwise join those ports, and nothing else', () => {
		const pack = inventedPack();
		const { project, joint } = joined(pack);
		expect(kindsAtEnds(project, [joint])).toEqual(['air']);
		expect(jointLead(project, [pack], joint)).toBe('Joined with no air line');
	});

	it('should read plainly when nothing in the catalog carries those ports', () => {
		const pack = { ...inventedPack(), portKinds: [] };
		const { project, joint } = joined(pack);
		expect(jointLead(project, [{ ...pack, parts: pack.parts.filter((part) => part.material == null) }], joint)).toBe('Joined directly');
	});
});
