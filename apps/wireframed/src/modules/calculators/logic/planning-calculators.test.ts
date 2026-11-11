import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import products from '../product-picks.json';
import { bankWarningMessage, bankWarnings, compareBankConfigs, sizeBank, type BankShape } from './battery-bank';
import { choosableSources, firstAcSource, hasAcSource, normalizeSources, offersSource, type ChargingChoice, type ChargingSource, type SystemKind } from './charging';
import { chargerLimits, recommendCharger, sizeDcDc } from './dcdc';
import {
	chargingVoltageFor,
	chemistryForDod,
	energyBudget,
	groupDevices,
	hoursToReplace,
	percentOfMax,
	QUICK_ADD_DEVICES,
	solarChargeAmps,
	usableCapacity,
	type EnergyLoad
} from './energy-budget';
import { groupAppliances, inverterRuntime, inverterRung, inverterWattsNeeded, sizeInverter, vaToWatts } from './inverter';
import { joinAllowed, MAX_JOINED_STRINGS, resolveJoin, stringsAreFused, type JoinMode } from './joins';
import { brandCounts, pickKey, rankBatteries, rankDcDcChargers, rankInverters, rankMppts, rankShoreChargers, shortlist, visiblePicks, type RankedPick } from './picks';
import { configDimensions, factorPairs, nearestSeries } from './series-parallel';
import { shoreCharge } from './shore';
import { sizeSolarArray, solarChargeTime } from './solar-array';
import picksReference from './product-pick-cases.json';
import reference from './planning-calculator-cases.json';

// The fixture writes these three as text, since JSON can't hold them.
const encode = <T,>(value: T): unknown =>
	JSON.parse(
		JSON.stringify(value, (_, item: unknown) =>
			item === Number.POSITIVE_INFINITY ? '∞' : item === Number.NEGATIVE_INFINITY ? '-∞' : typeof item === 'number' && Number.isNaN(item) ? 'NaN' : item
		)
	);

function expectAll<C>(cases: C[], run: (entry: C) => unknown, expected: (entry: C) => unknown): void {
	expect(cases.length).toBeGreaterThan(0);
	for (const entry of cases) {
		const actual = encode(run(entry));
		if (JSON.stringify(actual) !== JSON.stringify(expected(entry))) {
			expect({ entry, actual }).toEqual({ entry, actual: expected(entry) });
		}
	}
}

// Weird inputs are part of the grid on purpose, so the fixture's loose JSON goes straight in.
type Loose = any; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('energy budget', () => {
	const { energy } = reference;
	it('daily budget', () => {
		expectAll(energy.budget as Loose[], (entry) => energyBudget(entry.loads as EnergyLoad[], entry.battery), (entry) => entry.output);
	});
	it('solar amps, hours, percent, usable', () => {
		expectAll(energy.charge as Loose[], (entry) => solarChargeAmps(entry.watts, entry.voltage, entry.factor), (entry) => entry.output);
		expectAll(energy.hours as Loose[], (entry) => hoursToReplace(entry.ah, entry.amps), (entry) => entry.output);
		expectAll(energy.percent as Loose[], (entry) => percentOfMax(entry.value, entry.max), (entry) => entry.output);
		expectAll(energy.usable as Loose[], (entry) => usableCapacity(entry.ah, entry.dod, entry.voltage), (entry) => entry.output);
	});
	it('chemistry from DoD, charging voltage, device groups', () => {
		expectAll(energy.chemistryForDod, (entry) => chemistryForDod(entry.dod ?? undefined), (entry) => entry.output);
		expectAll(energy.chargingVoltage, (entry) => chargingVoltageFor(entry.voltage), (entry) => entry.output);
		expect(encode(groupDevices(QUICK_ADD_DEVICES))).toEqual(energy.groups);
	});
	it('has 25 quick adds', () => {
		expect(QUICK_ADD_DEVICES).toHaveLength(25);
	});
});

describe('battery bank', () => {
	it('sizes the bank, warnings included', () => {
		expectAll(reference.bank.size as Loose[], (entry) => sizeBank(entry.input), (entry) => entry.output);
	});
	it('compares the wirings', () => {
		expectAll(reference.bank.compare as Loose[], (entry) => compareBankConfigs(entry.input), (entry) => entry.output);
	});
	it('warning codes and messages', () => {
		expectAll(
			reference.bank.warningCodes as Loose[],
			(entry) => {
				const codes = bankWarnings(entry.input as BankShape);
				return { input: entry.input, codes, messages: codes.map(bankWarningMessage) };
			},
			(entry) => entry
		);
	});
});

describe('series, parallel and joins', () => {
	const { seriesParallel, joins } = reference;
	it('factor pairs, dimensions, nearest series', () => {
		expectAll(seriesParallel.factorPairs, (entry) => factorPairs(entry.count), (entry) => entry.output);
		expectAll(seriesParallel.dimensions, (entry) => configDimensions(entry.input), (entry) => entry.output);
		expectAll(seriesParallel.nearestSeries, (entry) => nearestSeries(entry.count, entry.series), (entry) => entry.output);
	});
	it('joining strings', () => {
		expect(MAX_JOINED_STRINGS).toBe(joins.maxMc4);
		expectAll(joins.allowed, (entry) => joinAllowed(entry.mode, entry.strings), (entry) => entry.output);
		expectAll(joins.resolve, (entry) => resolveJoin(entry.strings, (entry.mode ?? undefined) as JoinMode | undefined), (entry) => entry.output);
		expectAll(joins.fuses, (entry) => stringsAreFused(entry.strings, entry.chosen), (entry) => entry.output);
	});
});

describe('solar', () => {
	it('sizes the array in every standard', () => {
		expectAll(reference.solar.size as Loose[], (entry) => sizeSolarArray(entry.input), (entry) => entry.output);
	});
	it('charge time', () => {
		expectAll(reference.solar.charge as Loose[], (entry) => solarChargeTime(entry.input), (entry) => entry.output);
	});
});

describe('inverter', () => {
	const { inverter } = reference;
	it('sizes the inverter in every standard', () => {
		expectAll(inverter.size as Loose[], (entry) => sizeInverter(entry.input), (entry) => entry.output);
	});
	it('runtime', () => {
		expectAll(inverter.runtime as Loose[], (entry) => inverterRuntime(entry.input), (entry) => entry.output);
	});
	it('VA, needed watts and rungs', () => {
		expectAll(inverter.vaToWatts as Loose[], (entry) => vaToWatts(entry.va, entry.factor), (entry) => entry.output);
		expectAll(inverter.needed as Loose[], (entry) => inverterWattsNeeded(entry.continuous, entry.surge), (entry) => entry.output);
		expectAll(inverter.rung as Loose[], (entry) => inverterRung(entry.continuous, entry.surge), (entry) => entry.output);
		expect(encode(groupAppliances())).toEqual(inverter.groups);
	});
});

describe('DC-DC', () => {
	const { dcdc } = reference;
	it('limits and recommendation', () => {
		expectAll(dcdc.legacy as Loose[], (entry) => chargerLimits(entry.input), (entry) => entry.output);
		expectAll(dcdc.recommend as Loose[], (entry) => recommendCharger(entry.input), (entry) => entry.output);
	});
	it('sizes both sides in every standard', () => {
		expectAll(dcdc.size as Loose[], (entry) => sizeDcDc(entry.input), (entry) => entry.output);
	});
});

describe('shore charging', () => {
	it('times and mains draw', () => {
		expectAll(reference.shore.size as Loose[], (entry) => shoreCharge(entry.input), (entry) => entry.output);
	});
});

describe('charging sources', () => {
	it('sources by system', () => {
		expectAll(
			reference.charging.sources as Loose[],
			(entry) => {
				const kind = entry.kind as SystemKind;
				if (entry.fn === 'offers') return offersSource(kind, entry.source as ChargingSource);
				if (entry.fn === 'choosable') return choosableSources(kind);
				return normalizeSources(kind, entry.picks as ChargingChoice);
			},
			(entry) => entry.output
		);
	});
	it('AC sources', () => {
		expectAll(
			reference.charging.ac as Loose[],
			(entry) => ({ first: firstAcSource(entry.picks), has: hasAcSource(entry.picks) }),
			(entry) => ({ first: entry.first, has: entry.has })
		);
	});
});

describe('product picks rank', () => {
	const rankers: Record<string, (input: Loose) => RankedPick[]> = {
		solar: rankMppts,
		dcdc: rankDcDcChargers,
		inverter: rankInverters,
		shore: rankShoreChargers,
		battery: rankBatteries
	};
	it('ranks, notes, brand counts and shortlists', () => {
		expect(picksReference.length).toBeGreaterThan(100);
		for (const entry of picksReference as Loose[]) {
			const ranked = (rankers[entry.name] as (input: Loose) => RankedPick[])(entry.input);
			expect(ranked.map((pick) => [pickKey(pick), pick.headline, pick.note ?? null, !!pick.best])).toEqual(entry.ranked);
			expect(brandCounts(ranked)).toEqual(entry.brands);
			for (const [brand, keys] of Object.entries(entry.shortlist)) {
				expect(shortlist(ranked, brand).map(pickKey)).toEqual(keys);
			}
		}
	});
	it('keeps a chosen pick on show', () => {
		const ranked = rankBatteries({ batteryVoltage: 12, capacityAh: 100, chemistry: 'lifepo4' });
		const list = shortlist(ranked, 'all');
		const hidden = ranked.find((pick) => !list.includes(pick)) as RankedPick;
		const shown = visiblePicks(ranked, 'all', pickKey(hidden));
		expect(shown.map(pickKey)).toContain(pickKey(hidden));
		expect(shown.length).toBe(list.length);
	});
	it('shows every chosen brand alone', () => {
		const ranked = rankMppts({ bankVoltage: 12, requiredPvVoltage: 30, totalIsc: 5, arrayW: 200, requiredChargeA: 10 });
		expect(visiblePicks(ranked, 'renogy', null).every((pick) => pick.entry.brand === 'renogy')).toBe(true);
	});
	it('has 290 products, each resolving to a part in the catalogue', () => {
		const publicDir = path.resolve(import.meta.dirname, '../../../../public');
		const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
		const palette = new Set(readJson<PaletteEntry[]>('data/palette.json').map((entry) => entry.id));
		const tables: Loose[] = [products.mppts, products.dcdc, products.inverters, products.chargers, products.batteries];
		const entries = tables.flat() as { componentId: string; modelId: string; variants?: Record<string, string> }[];
		expect(entries).toHaveLength(290);
		const libraries = new Map<string, ComponentLibrary>();
		for (const entry of entries) {
			expect(palette.has(entry.componentId)).toBe(true);
			let library = libraries.get(entry.componentId);
			if (!library) {
				library = readJson<ComponentLibrary>(`data/models/${entry.componentId}.json`);
				libraries.set(entry.componentId, library);
			}
			const models = new Set(library.models.map((model) => model.id));
			for (const modelId of [entry.modelId, ...Object.values(entry.variants ?? {})]) expect(models.has(modelId)).toBe(true);
		}
	});
});
