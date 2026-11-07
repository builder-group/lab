import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { factWordings } from '@/modules/inspector/fact-wording';
import { partFacts } from './PartDetails';

const PACKS = 'packs';

function readJson<T>(path: string): T {
	return JSON.parse(readFileSync(path, 'utf8')) as T;
}

/** Enough of a pack for the wording of its facts */
function packsOnDisk(): TCore.Pack[] {
	return readdirSync(PACKS)
		.filter((id) => !id.startsWith('.'))
		.map((id) => {
			const kinds = readJson<{ facts?: TCore.Pack['facts'] }>(join(PACKS, id, 'port-kinds.json'));
			const parts = readdirSync(join(PACKS, id, 'parts')).map((file) => readJson<TCore.PartDefinition>(join(PACKS, id, 'parts', file)));
			return { facts: kinds.facts, parts } as TCore.Pack;
		});
}

// What only a fact's own data would say: a word cut short, an ID, or field names beside bare numbers
const RAW = [
	{ what: 'says unknown as if it were a value', pattern: /\bunknow\b|^unknown [A-Za-z/°]{1,5}$/ },
	{ what: 'an ID from data', pattern: /^[a-z]+([A-Z][a-z]+)+$|^[a-z0-9]+(-[a-z0-9]+)+$/ },
	{ what: 'field names beside bare numbers', pattern: /\b(Current|Voltage|Power|Area|Max length|Parallel|Pressure bar|Temperature c) [\d.]+/i },
	{ what: 'an object', pattern: /\[object|undefined|NaN|null/ }
];

describe('the facts of every part in every pack', () => {
	const packs = packsOnDisk();
	const wordings = factWordings(packs);

	it('should read in words, with nothing raw', () => {
		const problems: string[] = [];
		let lines = 0;
		for (const pack of packs) {
			for (const part of pack.parts) {
				for (const fact of partFacts(part, wordings)) {
					lines += 1;
					for (const { what, pattern } of RAW) {
						if (pattern.test(fact.value)) {
							problems.push(`${part.id}, ${fact.key} = "${fact.value}": ${what}`);
						}
					}
					if (/^[a-z]+[A-Z]/.test(fact.label)) {
						problems.push(`${part.id}, ${fact.key}: its label "${fact.label}" is its ID`);
					}
				}
			}
		}
		expect(lines).toBeGreaterThan(500);
		expect(problems).toEqual([]);
	});

	it('should say a list of figures with its units', () => {
		const lines = packs.flatMap((pack) => pack.parts).flatMap((part) => partFacts(part, wordings)).filter((fact) => fact.key === 'currentByVoltage');
		expect(lines.length).toBeGreaterThan(0);
		for (const line of lines) {
			expect(line.value).toMatch(/^[\d.]+ A at [\d.]+ V/);
		}
	});
});
