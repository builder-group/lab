import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { listPartChoices, type DesignData, type GeneratorSource, type PartChoices, type SystemSpec } from '../index';
import { designFrom, initialAnswers, reduceAnswers, type AnswerAction } from './design';
import { brandGroups, COLUMNS, FIT_SORT, needOf, nextSort, PART_ROLES, rightSized, roofNeed, sortEntries, type SortOrder } from './parts';
import sortReference from './part-sort-cases.json';
import reference from './question-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const wideIndex = readJson<Record<string, string>>('data/design-wide/index.json');
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`),
	loadWideDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design-wide/${wideIndex[`${brand}-${chemistry}-${acVoltage}-${systemVoltage}`]}.json`)
};

const ids = (entries: Iterable<{ componentId: string; modelId: string }>): string[] => [...entries].map((entry) => `${entry.componentId}:${entry.modelId}`);

describe('choosing parts', { timeout: 60000 }, () => {
	describe.each(reference.alternatives.map((run) => [run.name, run] as const))('%s', (name, expected) => {
		let choices: PartChoices | undefined;
		const load = async (): Promise<PartChoices> => (choices ??= await listPartChoices({ ...expected.spec, standard: 'iec' } as SystemSpec, source));
		const run = reference.runs.find((candidate) => candidate.name === name);
		let answers = initialAnswers(230, { label: 'United Kingdom', region: 'uk', matched: true });
		for (const action of run?.actions ?? []) answers = reduceAnswers(answers, action as AnswerAction);

		it.each(PART_ROLES)('%s', async (role) => {
			const design = designFrom(answers);
			const { entries, catalogue, order } = await load();
			const list = entries[role];
			const want = expected.roles[role];
			expect(ids(list)).toEqual(want.entries);
			expect(ids(rightSized(list))).toEqual(want.rightSized);
			expect(needOf(role, design, list)).toEqual(want.need);
			expect(ids(list.filter((entry) => entry.inBasePool))).toEqual(want.inBase);
			expect(ids(list.filter((entry) => entry.generic))).toEqual(want.generic);
			expect(list.slice(0, 20).map((entry) => entry.name)).toEqual(want.names);
			expect(brandGroups(list, expected.spec.brand, catalogue, order).map((group) => ({ brand: group.brand, components: group.components.map((part) => part.componentId), picks: group.components.map((part) => `${part.pick.componentId}:${part.pick.modelId}`) }))).toEqual(want.brandGroups);
			const named = list.filter((entry) => !entry.generic);
			expect(ids(sortEntries(named, FIT_SORT, catalogue))).toEqual(want.sortedByFit);
			expect(ids(sortEntries(named, { key: 'brand', dir: 1 }, catalogue))).toEqual(want.sortedByBrand);
			if (role === 'panel') expect(roofNeed(list, design.solar?.chosen.watts ?? 0)).toEqual(want.roof);
		});
	});
});

describe('sorting by every column', { timeout: 60000 }, () => {
	const digest = (list: string[]) => crypto.createHash('sha1').update(list.join('\n')).digest('hex').slice(0, 16);

	describe.each(sortReference.runs.map((run) => [run.name, run] as const))('%s', (_, expected) => {
		let choices: PartChoices | undefined;
		const load = async (): Promise<PartChoices> => (choices ??= await listPartChoices({ ...expected.spec, standard: 'iec' } as SystemSpec, source));

		it.each(PART_ROLES)('%s', async (role) => {
			const { entries, catalogue } = await load();
			const want = expected.roles[role];
			const named = entries[role].filter((entry) => !entry.generic);
			expect(named.length).toBe(want.count);
			expect(['model', 'brand', ...COLUMNS[role].map((column) => column.key), 'fit']).toEqual(want.keys);
			for (const { key, dir, hash, first } of want.sorts) {
				const sorted = ids(sortEntries(named, { key, dir: dir as 1 | -1 }, catalogue));
				expect(sorted.slice(0, 5), `${role} by ${key} ${dir}`).toEqual(first);
				expect(digest(sorted), `${role} by ${key} ${dir}`).toBe(hash);
			}
		});
	});

	it('covers every role with parts in it', () => {
		for (const role of PART_ROLES) expect(sortReference.runs.some((run) => run.roles[role].count > 0), role).toBe(true);
	});

	it('a header click moves the sort', () => {
		for (const { current, key, next } of sortReference.nextSort) expect(nextSort(current as SortOrder, key)).toEqual(next);
	});
});

describe('what a system fits', { timeout: 60000 }, () => {
	it.each(reference.systems.map((system) => [system.name, system] as const))('%s', async (_, expected) => {
		const { fitted } = await listPartChoices({ ...expected.spec, standard: 'iec' } as SystemSpec, source);
		const summary = fitted.map(({ role, componentId, modelId, name, brand, rating }) => ({ role, componentId, modelId, name, brand, rating }));
		expect(summary).toEqual(expected.fitted);
	});
});
