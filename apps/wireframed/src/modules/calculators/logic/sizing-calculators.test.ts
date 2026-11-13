import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { tables, type StandardId } from '@/modules/electrical';
import {
	ambientDeratingFactor,
	FUSE_FAMILIES,
	groupingDeratingFactor,
	guideCircuit,
	guideConductorAmpacity,
	guideFuseSize,
	guideWireSize,
	installationMethodId,
	type WireGuideRow
} from '@/modules/engine';
import { feetToMetres, formatRating, moveRunToSystem, type WireUnit } from '../units';
import data from './sizing-tables.json';
import { convertSize, findGauge, GAUGES, isSizeLarger, nextMetricUp, ohmsPer1000Ft } from './awg';
import { familiesInRange, FUSE_FAMILY_INFO, fuseCurrent, pickFuse, sizeFuse } from './fuseSize';
import { awgRows, activeDerating, effectiveAmps, groupingRowLabel, metricRows, referenceMethod, smallConductorList } from './reference';
import {
	emptyVoltage,
	fullVoltage,
	isBelowRecommended,
	isNearSoc,
	lookUpSoc,
	recommendedMinSoc,
	socRows,
	socStatus,
	socToVoltage,
	socTone,
	voltageLimits,
	voltageToSoc
} from './soc';
import {
	ambientPresets,
	ambientRange,
	ampacityColumn,
	bundlingOptions,
	installationMethods,
	insulationOptions,
	standardProfile
} from './standards';
import { comparisonRows, largestCableLabel, resolveWireConditions, sizeWire } from './wireSize';

const reference = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'sizing-calculator-cases.json'), 'utf8')) as Fixture;

interface WireCase {
	input: {
		standard: StandardId;
		wireUnit: WireUnit;
		amps: number;
		voltage: number;
		lengthM: number;
		allowedVoltageDrop: number;
		temperatureRating: number;
		ambientC: number;
		groupedCircuits: number;
		installationMethod: string;
		continuous: boolean;
	};
	fuse: { family: string; ratingA: number; label: string } | null;
	digest: string;
	designCurrent: number;
	requiredAmpacity: number;
	combinedDerating: number;
	suggestedSize: number | null;
	ampacity: number | null;
	voltageDropPercent: number | null;
	sizingMethod: string;
	exceeds: boolean;
	label: string;
	rule: string;
}

interface FuseCase {
	input: { standard: StandardId; wireUnit: WireUnit; amps: number; continuous: boolean; voltage: number };
	digest: string;
	designCurrent: number;
	roundedDesign: number;
	loadMultiplier: number;
	inRange: { id: string; family: string; rating: number; atMax: boolean; underMin: boolean }[];
	usable: string[];
	cable: string | null;
	picked: { family: string; ratingA: number; label: string } | null;
}

type Conversion = Record<string, unknown> | null;

interface Fixture {
	standards: {
		standard: StandardId;
		profile: Record<string, unknown>;
		defaultMethodId: string;
		methods: string[];
		byRating: { rating: number; range: { min: number; max: number }; presets: number[] }[];
		describe: (string | null)[] | null;
	}[];
	wire: WireCase[];
	fuse: FuseCase[];
	awg: {
		toMm: { text: string; result: Conversion }[];
		toAwg: { text: string; result: Conversion }[];
		nextUp: { mm2: number; next: number | null }[];
		larger: { awg: string; larger: boolean | null }[];
		ampacity: { standard: StandardId; rating: number; mm2: number; amps: number | null }[];
	};
	soc: {
		toSoc: [string, number, number, number][];
		toVoltage: [string, number, number, number][];
		rows: { id: string; system: number; rows: unknown[] }[];
		chemistry: (
			| { id: string; recommendedMin: number; below: boolean[]; system?: never }
			| { id: string; system: number; limits: unknown; full: number; empty: number; recommendedMin?: never }
		)[];
		statuses: { percent: number; below: boolean; status: string; bar: string }[];
	};
	reference: {
		factors: (
			| { standard: StandardId; kind: 'ambient'; temp: number; rating: number; factor: number }
			| { standard: StandardId; kind: 'grouping'; circuits: number; factor: number }
		)[];
		methods: { standard: StandardId; method: string | null; resolved: string }[];
		effective: { amps: number; cap: number | null; factor: number; value: number }[];
	};
	circuit: { input: Parameters<typeof guideCircuit>[0]; digest: string }[];
	units: { ratings: { rating: number; system: 'metric' | 'imperial'; text: string }[] };
}

const digest = (value: unknown): string => crypto.createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 16);

const STANDARDS: StandardId[] = ['iec', 'abyc', 'nec'];

describe('wire size', () => {
	it('gives each standard the same options', () => {
		for (const row of reference.standards) {
			const profile = standardProfile(row.standard);
			const { ambientOptions: _ambientOptions, bundlingNote, ...expected } = row.profile;
			expect(profile).toEqual({ ...expected, ...(bundlingNote ? { bundlingNote } : {}) });
			expect(installationMethods(row.standard).map((method) => method.id)).toEqual(row.methods);
			for (const { rating, range, presets } of row.byRating) {
				expect(ambientRange(row.standard, rating)).toEqual(range);
				expect(ambientPresets(row.standard, rating)).toEqual(presets);
			}
			expect(insulationOptions(row.standard).map((option) => option.value)).toEqual([60, 75, 90, 105]);
			// Bundles are described in conductors only where the standard counts them that way.
			expect(bundlingOptions(row.standard)?.counts === 'conductors').toBe(row.describe?.[0] != null);
		}
	});

	it(`matches ${reference.wire.length} sized circuits`, () => {
		for (const row of reference.wire) {
			const result = sizeWire(row.input);
			expect(digest(result.guide), JSON.stringify(row.input)).toBe(row.digest);
			expect(result.fuse).toEqual(row.fuse);
			expect(result.exceeds).toBe(row.exceeds);
			expect(result.label).toBe(row.label);
			expect(result.rule).toBe(row.rule);
			expect(result.guide.designCurrent).toBe(row.designCurrent);
			expect(result.guide.requiredAmpacity).toBe(row.requiredAmpacity);
			expect(result.guide.sizing.suggestedSize).toBe(row.suggestedSize);
			expect(result.guide.sizing.ampacity).toBe(row.ampacity);
			expect(result.guide.sizing.voltageDropPercent).toBe(row.voltageDropPercent);
		}
	});

	it('covers the outcomes the page words differently', () => {
		const rules = new Set(reference.wire.map((row) => row.rule));
		expect(rules).toContain('ampacity');
		expect(rules).toContain('voltage drop');
		expect(rules).toContain('the 1mm² minimum for DC power wiring');
		expect(reference.wire.some((row) => row.exceeds)).toBe(true);
		expect(reference.wire.some((row) => row.fuse === null)).toBe(true);
	});

	it('still works for callers that only give the basic inputs', () => {
		const guide = guideWireSize({
			amps: 20,
			voltage: 12,
			lengthM: 5,
			groupedCircuits: 1,
			continuous: true,
			installationStandard: 'abyc',
			allowedVoltageDrop: 3,
			temperatureRating: 105,
			ambientC: 30
		});
		expect(guide.sizing.suggestedUnit).toBe('AWG');
		expect(guide.rows.length).toBeGreaterThan(0);
	});

	it('names the largest cable', () => {
		expect(largestCableLabel('mm2')).toBe('500mm²');
		expect(largestCableLabel('AWG')).toBe('1000 kcmil');
	});

	it('keeps choices valid when the standard changes', () => {
		const choices = { temperatureRating: null, ambientC: null, installationMethod: 'A1', bundled: 6, allowedVoltageDrop: 10 };
		const iec = resolveWireConditions('iec', choices);
		expect(iec).toMatchObject({ installationMethod: 'A1', groupedCircuits: 6, allowedVoltageDrop: 3, temperatureRating: 90, ampacityColumn: 90 });
		const abyc = resolveWireConditions('abyc', choices);
		expect(abyc).toMatchObject({ installationMethod: 'standard', groupedCircuits: 1, allowedVoltageDrop: 10, temperatureRating: 105 });
		const nec = resolveWireConditions('nec', { ...choices, temperatureRating: 105, ambientC: 200 });
		expect(nec.ampacityColumn).toBe(90);
		expect(nec.ambientC).toBe(ambientRange('nec', 105).max);
		expect(ampacityColumn('iec', 105)).toBe(105);
	});

	it('compares from the first size that passes anything', () => {
		const row = (mm2: number, amp: boolean, drop: boolean): WireGuideRow => ({
			mm2,
			label: `${mm2}mm²`,
			awg: '',
			baseAmpacity: 1,
			deratedAmpacity: 1,
			passesAmpacity: amp,
			voltageDropVolts: 0,
			voltageDropPercent: 0,
			passesVoltageDrop: drop
		});
		const failing = [1, 2, 3, 4, 5, 6, 7, 8].map((size) => row(size, false, false));
		expect(comparisonRows(failing).map((candidate) => candidate.mm2)).toEqual([3, 4, 5, 6, 7, 8]);
		const passing = [row(1, false, false), row(2, false, true), row(3, true, true), ...[4, 5, 6, 7, 8, 9].map((size) => row(size, true, true))];
		expect(comparisonRows(passing).map((candidate) => candidate.mm2)).toEqual([2, 3, 4, 5, 6, 7]);
		expect(comparisonRows([])).toEqual([]);
	});

	it('wraps the other guides the same way', () => {
		for (const row of reference.circuit) expect(digest(guideCircuit(row.input))).toBe(row.digest);
		for (const row of reference.awg.ampacity) {
			expect(guideConductorAmpacity(row.mm2, row.rating, row.standard)).toBe(row.amps);
		}
	});
});

describe('fuse size', () => {
	it(`matches ${reference.fuse.length} circuits`, () => {
		for (const row of reference.fuse) {
			const { standard, wireUnit, amps, continuous, voltage } = row.input;
			const guide = guideFuseSize({ amps, continuous, installationStandard: standard });
			expect(digest(guide), JSON.stringify(row.input)).toBe(row.digest);
			const result = sizeFuse({ standard, wireUnit, amps, continuous, voltage });
			expect(result.designCurrent).toBe(row.roundedDesign);
			expect(result.guide.loadMultiplier).toBe(row.loadMultiplier);
			expect(result.inRange.map(({ info: _info, ...rest }) => ({ id: rest.family, ...rest }))).toEqual(row.inRange);
			expect(result.usable.map((candidate) => candidate.family)).toEqual(row.usable);
			expect(result.cable).toBe(row.cable);
			expect(pickFuse(amps, continuous, standard)).toEqual(row.picked);
		}
	});

	it('covers a circuit with no fuse and one under a family minimum', () => {
		expect(reference.fuse.some((row) => row.usable.length === 0 && row.inRange.length > 0)).toBe(true);
		expect(reference.fuse.some((row) => row.inRange.some((family) => family.underMin))).toBe(true);
		expect(familiesInRange(100000).map((family) => family.id)).toEqual(['mega', 'class-t']);
		expect(familiesInRange(10).map((family) => family.id)).toEqual(['blade']);
	});

	it('takes the family limits from the table', () => {
		expect(FUSE_FAMILIES).toEqual(data.fuse.order);
		expect(FUSE_FAMILY_INFO.blade.maxDesignCurrent).toBe(40);
		expect(FUSE_FAMILY_INFO.mega.minDesignCurrent).toBe(80);
	});

	it('rounds a current from watts', () => {
		expect(fuseCurrent('watts', 200, 17, 12)).toBe(16.7);
		expect(fuseCurrent('amps', 200, 17, 12)).toBe(17);
	});
});

describe('AWG converter', () => {
	it('converts every input the same way', () => {
		for (const { text, result } of reference.awg.toMm) expect(convertSize(text, 'awg-to-mm'), text).toEqual(result);
		for (const { text, result } of reference.awg.toAwg) expect(convertSize(text, 'mm-to-awg'), text).toEqual(result);
	});

	it('finds the next metric size', () => {
		for (const { mm2, next } of reference.awg.nextUp) expect(nextMetricUp(mm2), String(mm2)).toBe(next);
		for (const { awg, larger } of reference.awg.larger) {
			const gauge = GAUGES.find((row) => row.awg === awg);
			const next = gauge ? nextMetricUp(gauge.mm2) : null;
			expect(next === null || !gauge ? null : isSizeLarger(gauge.mm2, next)).toBe(larger);
		}
	});

	it('includes the odd gauges and their resistance', () => {
		expect(GAUGES).toHaveLength(data.wire.awgSizes.length + data.wire.oddAwgSizes.length);
		expect(findGauge('13')?.ohm_per_km).toBe(6.78);
		expect(findGauge('0000')?.awg).toBe('4/0 (0000)');
		expect(GAUGES[0]?.awg).toBe('1000 kcmil');
		expect(GAUGES[GAUGES.length - 1]?.awg).toBe('20');
		expect(ohmsPer1000Ft(3.38)).toBe(1.03);
	});
});

describe('battery state of charge', () => {
	it('reads voltages and charge levels the same way', () => {
		for (const [id, system, volts, expected] of reference.soc.toSoc) expect(voltageToSoc(volts, id, system)).toBe(expected);
		for (const [id, system, percent, expected] of reference.soc.toVoltage) expect(socToVoltage(percent, id, system)).toBe(expected);
	});

	it('has the same limits and table', () => {
		for (const row of reference.soc.chemistry) {
			if (row.system === undefined) {
				expect(recommendedMinSoc(row.id)).toBe(row.recommendedMin);
				expect([0, 19, 20, 49, 50, 100].map((percent) => isBelowRecommended(percent, row.id))).toEqual(row.below);
			} else {
				expect(voltageLimits(row.id, row.system)).toEqual(row.limits);
				expect(fullVoltage(row.id, row.system)).toBe(row.full);
				expect(emptyVoltage(row.id, row.system)).toBe(row.empty);
			}
		}
		for (const row of reference.soc.rows) expect(socRows(row.id, row.system)).toEqual(row.rows);
	});

	it('labels each band the same way', () => {
		const WORDS: Record<string, string> = {
			'status.healthy': 'Healthy',
			'status.good': 'Good',
			'status.belowRecommended': 'Below recommended',
			'status.low': 'Low',
			'status.critical': 'Critical'
		};
		const TONES: Record<string, string> = { 'bg-success': 'success', 'bg-primary': 'primary', 'bg-destructive': 'destructive' };
		for (const { percent, below, status, bar } of reference.soc.statuses) {
			expect(socStatus(percent, below)).toBe(WORDS[status]);
			expect(socTone(percent)).toBe(TONES[bar]);
		}
	});

	it('flags a reading above full, below empty and under the minimum', () => {
		const base = { chemistryId: 'lifepo4', system: 12, direction: 'voltage' as const, targetSoc: 50 };
		expect(lookUpSoc({ ...base, volts: 14.6 })).toMatchObject({ onCharge: true, underLoad: false, soc: 100 });
		expect(lookUpSoc({ ...base, chemistryId: 'agm', volts: 11 })).toMatchObject({ underLoad: true, onCharge: false, soc: 0, belowRecommended: true });
		expect(lookUpSoc({ ...base, chemistryId: 'agm', volts: 12.1 })).toMatchObject({ belowRecommended: true, underLoad: false });
		// A reading off the scale is held at what a meter could show.
		expect(lookUpSoc({ ...base, volts: 99 }).measured).toBe(14.6);
		expect(lookUpSoc({ ...base, volts: 1 }).measured).toBe(10);
		// Asking by charge level never warns about the reading.
		expect(lookUpSoc({ ...base, direction: 'soc', volts: 99, targetSoc: 5 })).toMatchObject({ onCharge: false, underLoad: false, belowRecommended: true, soc: 5 });
		expect(lookUpSoc({ ...base, direction: 'soc', system: 24, volts: 99, targetSoc: 100 }).voltage).toBe(27.2);
		expect(isNearSoc(50, 45)).toBe(true);
		expect(isNearSoc(50, 44)).toBe(false);
	});
});

describe('standard reference table', () => {
	it('has the same derating factors', () => {
		for (const row of reference.reference.factors) {
			if (row.kind === 'ambient') expect(ambientDeratingFactor(row.standard, row.temp, row.rating)).toBe(row.factor);
			else expect(groupingDeratingFactor(row.standard, row.circuits)).toBe(row.factor);
		}
	});

	it('resolves an installation method the same way', () => {
		for (const row of reference.reference.methods) expect(installationMethodId(row.standard, row.method)).toBe(row.resolved);
	});

	it('works out effective amps the same way', () => {
		for (const row of reference.reference.effective) expect(effectiveAmps(row.amps, row.cap ?? undefined, row.factor)).toBe(row.value);
	});

	it('lists sizes in order and applies the method cap', () => {
		const standard = tables.standards.nec;
		const metric = metricRows(standard.ampacity, 90, null);
		expect(metric.map((row) => row.size)).toEqual([...metric.map((row) => row.size)].sort((a, b) => a - b));
		expect(metric[0]?.effective).toBeNull();
		const nmCable = activeDerating({ standard: 'nec', ambientC: 30, circuits: 1, methodId: 'nm-cable', rating: 90 });
		expect(nmCable.capColumnC).toBe(60);
		const capped = awgRows(standard.ampacity, 90, nmCable);
		const twelve = capped.find((row) => row.size === '12');
		expect(twelve?.effective).toBe(Math.round(Math.min((twelve?.amps ?? 0) * nmCable.factor, standard.ampacity.awg[60]?.['12'] ?? 0)));
		expect(capped.findIndex((row) => row.size === '12')).toBeLessThan(capped.findIndex((row) => row.size === '10'));
		expect(referenceMethod('nec', 'nonsense').id).toBe('raceway');
	});

	it('labels grouping rows by band under the NEC', () => {
		expect(groupingRowLabel(tables.standards.nec, 0)).toBe('1–3');
		const last = tables.standards.nec.derating.grouping.length - 1;
		expect(groupingRowLabel(tables.standards.nec, last)).toMatch(/\+$/);
		expect(groupingRowLabel(tables.standards.iec, 0)).toBe('1');
		expect(smallConductorList(tables.standards.iec)).toBe('');
	});
});

describe('units', () => {
	it('writes a rating', () => {
		for (const { rating, system, text } of reference.units.ratings) expect(formatRating(rating, system)).toBe(text);
	});

	it('carries a run over a change of units', () => {
		// 3 m is a slider stop, so it lands on the nearest stop in feet.
		expect(moveRunToSystem(3, 'metric', 'imperial')).toBeCloseTo(feetToMetres(10), 5);
		// 3.2 m was typed, so it keeps its value to the typed precision.
		expect(moveRunToSystem(3.2, 'metric', 'imperial')).toBeCloseTo(feetToMetres(10.5), 5);
		expect(moveRunToSystem(feetToMetres(10), 'imperial', 'metric')).toBe(3);
	});

	it('every standard has a table for every rating it offers', () => {
		for (const id of STANDARDS) {
			for (const option of insulationOptions(id)) {
				expect(tables.standards[id].ampacity.metric[ampacityColumn(id, option.value)]).toBeDefined();
			}
		}
	});
});
