import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { storedCurrency } from '@/modules/costs/estimate';
import { portColor } from '@/modules/diagram/ports';
import { EMPTY_DOC, type DiagramDoc } from '@/modules/diagram/types';
import fixture from '@/modules/diagram/legacy-import/exported-files.json';
import { importDiagramFile } from '@/modules/diagram/legacy-import';
import { tables } from '@/modules/electrical';
import { preferredCableUnit, sizeSystem, standardOf } from '@/modules/engine';
import { getDiagramDefaults, resolvePortColour, sizingBuffers, standardDefaults, unitSwitchDefaults, unitSwitchOffers, updateDiagramDefaults } from './store';

const publicDir = path.resolve(import.meta.dirname, '../../../public');

// Stores are kept per module, so each test gets a clean copy with its own localStorage.
function fakeWindow(stored: Record<string, string> = {}) {
	const items = new Map(Object.entries(stored));
	vi.stubGlobal('window', {
		localStorage: {
			getItem: (key: string) => items.get(key) ?? null,
			setItem: (key: string, value: string) => items.set(key, value),
			removeItem: (key: string) => items.delete(key)
		},
		addEventListener: () => {},
		removeEventListener: () => {}
	});
	return items;
}

const start = getDiagramDefaults();

beforeEach(() => fakeWindow());
afterEach(() => {
	updateDiagramDefaults(start);
	vi.unstubAllGlobals();
});

describe('moving the default wire unit', () => {
	const on = (patch: Partial<typeof start>) => ({ ...start, ...patch });

	it('offers the standard and colours that go with the unit', () => {
		expect(unitSwitchOffers(on({ installationStandard: 'iec', wireColorStandard: 'iec' }), 'AWG')).toEqual({ colours: 'abyc', standard: 'abyc' });
		expect(unitSwitchOffers(on({ installationStandard: 'abyc', wireColorStandard: 'abyc' }), 'mm2')).toEqual({ colours: 'iec', standard: 'iec' });
	});

	it('offers nothing a user already has, and leaves NEC alone on AWG', () => {
		expect(unitSwitchOffers(on({ installationStandard: 'nec', wireColorStandard: 'nec' }), 'AWG')).toEqual({ colours: null, standard: null });
		expect(unitSwitchOffers(on({ installationStandard: 'iec', wireColorStandard: 'iec' }), 'mm2')).toEqual({ colours: null, standard: null });
	});

	it('changes only the unit when the offers are declined', () => {
		expect(unitSwitchDefaults(on({}), 'AWG', { colours: false, standard: false })).toEqual({ preferredUnit: 'AWG', unitSystem: 'imperial' });
	});

	it('takes the colours alone', () => {
		expect(unitSwitchDefaults(on({}), 'AWG', { colours: true, standard: false })).toEqual({ preferredUnit: 'AWG', unitSystem: 'imperial', wireColorStandard: 'abyc' });
	});

	it("takes the standard's own defaults when kept", () => {
		const next = unitSwitchDefaults(on({}), 'AWG', { colours: false, standard: true });
		expect(next).toMatchObject({ installationStandard: 'abyc', preferredUnit: 'AWG', unitSystem: 'imperial', wireColorStandard: 'abyc' });
	});
});

describe('defaults', () => {
	it('match the shipped defaults', () => {
		expect(start).toMatchObject({
			autoSizingEnabled: true,
			installationStandard: 'iec',
			temperatureRating: 90,
			allowedVoltageDrop: 3,
			defaultAmbientTempC: 30,
			defaultGroupedCircuits: 1,
			defaultInstallationMethod: 'C',
			continuousBuffer: 1.25,
			nonContinuousBuffer: 1.1,
			siteMinTempC: -10,
			currency: 'gbp'
		});
	});

	it('switch to what a standard asks for', () => {
		const abyc = tables.standards.abyc;
		expect(standardDefaults('abyc')).toMatchObject({
			installationStandard: 'abyc',
			temperatureRating: abyc.defaultTempRating,
			defaultAmbientTempC: abyc.defaultAmbientC,
			defaultInstallationMethod: abyc.defaultMethodId,
			unitSystem: 'imperial',
			preferredUnit: 'AWG',
			wireColorStandard: 'abyc'
		});
	});

	it('are saved and shared with listeners', () => {
		const items = fakeWindow();
		updateDiagramDefaults({ allowedVoltageDrop: 5 });
		expect(getDiagramDefaults().allowedVoltageDrop).toBe(5);
		expect(JSON.parse(items.get('wireframe-wire-sizing-settings') ?? '{}').allowedVoltageDrop).toBe(5);
	});
});

describe('port colours', () => {
	it('follow the standard and its groupings', () => {
		expect(portColor('DC+')).toBe('hsl(0 75% 50%)');
		expect(portColor('PV+')).toBe(portColor('DC+'));
		expect(portColor('PE')).toBe(portColor('GND'));
		expect(portColor('SENSE')).toBe(portColor('SIG'));
		updateDiagramDefaults({ wireColorStandard: 'abyc' });
		expect(portColor('DC-')).toBe('hsl(48 95% 50%)');
		expect(portColor('L')).toBe('hsl(0 0% 12%)');
		expect(portColor('USB')).toBe('hsl(340 70% 55%)');
	});

	it('let DC negative be black under ABYC only', () => {
		updateDiagramDefaults({ wireColorStandard: 'abyc', dcNegativeColor: 'black' });
		expect(portColor('DC-')).toBe('hsl(220 8% 18%)');
		expect(portColor('PV-')).toBe('hsl(220 8% 18%)');
		updateDiagramDefaults({ wireColorStandard: 'iec' });
		expect(portColor('DC-')).toBe('hsl(0 0% 20%)');
	});

	it('take a chosen colour over the standard, for grouped types too', () => {
		updateDiagramDefaults({ portColorOverrides: { 'DC+': '#123456', EARTH: '#abcdef' } });
		expect(resolvePortColour('DC+')).toBe('#123456');
		expect(resolvePortColour('PV+')).toBe('#123456');
		expect(portColor('PE')).toBe('#abcdef');
	});
});

describe('sizing', () => {
	const palette = JSON.parse(fs.readFileSync(path.resolve(publicDir, 'data/palette.json'), 'utf8')) as PaletteEntry[];
	const library = (id: string) => JSON.parse(fs.readFileSync(path.resolve(publicDir, `data/models/${id}.json`), 'utf8')) as ComponentLibrary;

	// A real system with every wire left for the engine to size, over a run long enough for drop to matter.
	async function realSystem(wireLength = 10): Promise<DiagramDoc> {
		const { doc } = await importDiagramFile(JSON.stringify(fixture.current), { loadPalette: async () => palette, loadLibrary: async (id) => library(id) });
		return { ...doc, wires: doc.wires.map((wire) => ({ ...wire, wireLength, isAutoSized: true })) };
	}
	const totalArea = (doc: DiagramDoc): number => doc.wires.reduce((sum, wire) => sum + (wire.wireSize ?? 0), 0);

	it('uses the saved standard when a diagram names none', () => {
		updateDiagramDefaults({ installationStandard: 'nec' });
		expect(standardOf(EMPTY_DOC)).toBe('nec');
		expect(standardOf({ ...EMPTY_DOC, settings: { installationStandard: 'iec' } })).toBe('iec');
	});

	it('uses the preferred unit only for the saved standard', () => {
		updateDiagramDefaults({ preferredUnit: 'AWG' });
		expect(preferredCableUnit('iec')).toBe('AWG');
		expect(preferredCableUnit('nec')).toBe('AWG');
		updateDiagramDefaults({ preferredUnit: 'mm2' });
		expect(preferredCableUnit('iec')).toBe('mm2');
		expect(preferredCableUnit('abyc')).toBe('AWG');
	});

	it('gives the engine the saved buffers', () => {
		updateDiagramDefaults({ continuousBuffer: 1.5, nonContinuousBuffer: 1.3 });
		expect(sizingBuffers()).toMatchObject({ continuous: 1.5, nonContinuous: 1.3 });
	});

	it('sizes bigger with a tighter drop limit', async () => {
		const doc = await realSystem();
		updateDiagramDefaults({ allowedVoltageDrop: 10 });
		const loose = totalArea(sizeSystem(doc).doc);
		updateDiagramDefaults({ allowedVoltageDrop: 1 });
		const tight = totalArea(sizeSystem(doc).doc);
		expect(loose).toBeGreaterThan(0);
		expect(tight).toBeGreaterThan(loose);
	});

	it('sizes bigger in hotter conditions and with bigger buffers', async () => {
		// On short runs, current sets the size rather than voltage drop.
		const doc = await realSystem(0.5);
		updateDiagramDefaults({ allowedVoltageDrop: 10 });
		const base = totalArea(sizeSystem(doc).doc);
		updateDiagramDefaults({ defaultAmbientTempC: 60 });
		expect(totalArea(sizeSystem(doc).doc)).toBeGreaterThan(base);
		updateDiagramDefaults({ defaultAmbientTempC: 30, continuousBuffer: 3, nonContinuousBuffer: 3 });
		expect(totalArea(sizeSystem(doc).doc)).toBeGreaterThan(base);
	});

	it('ignores saved figures for a diagram on another standard', async () => {
		const onNec: DiagramDoc = { ...(await realSystem()), settings: { installationStandard: 'nec' } };
		updateDiagramDefaults({ allowedVoltageDrop: 10 });
		const loose = totalArea(sizeSystem(onNec).doc);
		updateDiagramDefaults({ allowedVoltageDrop: 1 });
		expect(totalArea(sizeSystem(onNec).doc)).toBe(loose);
	});
});

describe('currency', () => {
	it('is the same setting in costs and settings', () => {
		updateDiagramDefaults({ currency: 'eur' });
		expect(storedCurrency()).toBe('eur');
	});

	it('picks up what the costs dialog remembered before it was a setting', async () => {
		fakeWindow({ 'wireframe-currency': 'usd' });
		vi.resetModules();
		const store = await import('./store');
		expect(store.getDiagramDefaults().currency).toBe('usd');
	});
});
