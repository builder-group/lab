import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DesignData, SystemSpec } from '../plan';
import { listForBuild } from './builds';
import reference from './build-cases.json';

const designDir = path.resolve(import.meta.dirname, '../../../../public/data/design');

const stable = (value: unknown): unknown => {
	if (Array.isArray(value)) return value.map(stable);
	if (value && typeof value === 'object') {
		const record = value as Record<string, unknown>;
		return Object.fromEntries(Object.keys(record).sort().map((key) => [key, stable(record[key])]));
	}
	return value;
};
const hash = (value: unknown): string => crypto.createHash('sha1').update(JSON.stringify(stable(value))).digest('hex').slice(0, 12);

describe('parts lists for a build type', () => {
	it('match the recorded lists for every brand, chemistry, voltage, build and mains source', () => {
		const wrong: string[] = [];
		const base = new Map<string, DesignData>();
		for (const [key, expected] of Object.entries(reference as Record<string, string>)) {
			const match = /^(.*)-(lithium|agm)-(\d+)-(\d+)-(van|boat|off-grid|hybrid)-(shore|generator|grid)$/.exec(key);
			if (!match) throw new Error(`Unreadable key: ${key}`);
			const [, brand, chemistry, ac, voltage, buildType, source] = match as unknown as [string, string, SystemSpec['chemistry'], string, string, SystemSpec['buildType'], string];
			const file = `${brand}-${chemistry}-${ac}-${voltage}`;
			if (!base.has(file)) base.set(file, JSON.parse(fs.readFileSync(path.join(designDir, `${file}.json`), 'utf8')) as DesignData);
			const list = listForBuild(
				base.get(file) as DesignData,
				{ buildType, chemistry, systemVoltage: Number(voltage) as SystemSpec['systemVoltage'], ...(source === 'shore' ? {} : { acSource: source as 'generator' | 'grid' }) },
				Number(ac)
			);
			if (hash({ candidates: list.candidates, parts: list.parts }) !== expected) wrong.push(key);
		}
		expect(wrong).toEqual([]);
	}, 60000);
});
