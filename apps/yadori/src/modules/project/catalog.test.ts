import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeProject, parseProject, type TCore } from '@/environment/core';
import { loadPackFolder } from '@/test-packs';
import { applyCommand } from './commands';
import { isPacksOwnPart, pinnedDefinition } from './catalog';

const packs = (): TCore.Pack[] => ['electrical-eu', 'gas-diesel', 'water-eu'].map((name) => loadPackFolder(`packs/${name}`));

describe('isPacksOwnPart function', () => {
	it('should know every bundled part as its pack states it, with its drawing pinned or not', () => {
		const loaded = packs();
		for (const pack of loaded) {
			for (const part of pack.parts) {
				expect(isPacksOwnPart(loaded, JSON.parse(JSON.stringify(pinnedDefinition(pack, part))), { packId: pack.manifest.id, version: pack.manifest.version }), part.id).toBe(true);
			}
		}
	});

	it('should know what a fix brings, so an agent running the fix gets what the person would', () => {
		const loaded = packs();
		const [isParsedOk, parsedErr, project] = parseProject(readFileSync('fixtures/example-van.yadori', 'utf8'));
		if (!isParsedOk) {
			throw new Error(JSON.stringify(parsedErr));
		}
		// Thin cables everywhere, so the checks have cables to offer
		const thinnest = Object.entries(project.parts).find(([, part]) => part.definition.material?.kind === 'cable')?.[0] ?? null;
		const thin: TCore.Project = { ...project, runs: Object.fromEntries(Object.entries(project.runs).map(([id, run]) => [id, { ...run, materialId: run.materialId != null ? thinnest : null }])) };
		const [isAnalysisOk, analysisErr, analysis] = analyzeProject(thin, loaded);
		if (!isAnalysisOk) {
			throw new Error(JSON.stringify(analysisErr));
		}
		const brought = Object.values(analysis.fixParts);
		expect(brought.length).toBeGreaterThan(0);
		for (const part of brought) {
			expect(isPacksOwnPart(loaded, part.definition, part.origin), part.definition.id).toBe(true);
		}
		const [isAdded] = applyCommand(thin, 'part.add', { id: 'fix-part', ...brought[0] }, 'pack');
		expect(isAdded).toBe(true);
	});

	it("should not take a changed value or another pack's name for the pack's own", () => {
		const loaded = packs();
		const pack = loaded[0];
		const part = pack?.parts.find((candidate) => (candidate.behaviours?.[0]?.facts != null));
		if (pack == null || part == null) {
			throw new Error('No part to compare');
		}
		const changed = structuredClone(part);
		changed.name = `${part.name} really`;
		expect(isPacksOwnPart(loaded, changed, null)).toBe(false);
		expect(isPacksOwnPart(loaded, part, { packId: 'water-eu', version: '1' })).toBe(false);
		expect(isPacksOwnPart(loaded, null, null)).toBe(false);
	});
});
