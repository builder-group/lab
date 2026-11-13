import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { commit, createHistory, undo, type DiagramDoc } from '@/modules/diagram';
import { buildMaterials, totalsOf, type MaterialRow, type PriceEntry } from '@/modules/exports/materials';
import { allProtection, buildSchedules, scheduleUnits } from '@/modules/exports/schedules';
import { buildScheduleCsv } from '@/modules/exports/schedule-csv';
import { generateSystem, type DesignData, type GeneratorSource } from '@/modules/generator/index';
import { isProtectionFieldEditable, parseLength, parseWireSize, setCableCurrent, setCableNotes, setCableSize, setCableText, setProtectionField, setRowOverride, setRunLength, setSegmentLength } from './edits';
import { AFTER_SAVING_TO_BOOK, hasUnsavedPrice, lockLines, lockSummary, parsePriceInput, setMaterialOverride, unlockLines } from './pricing';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const palette = readJson<PaletteEntry[]>('data/palette.json');
const source: GeneratorSource = {
	loadPalette: async () => palette,
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

const metres = scheduleUnits('metric', undefined, 'm');
let system: DiagramDoc;
beforeAll(async () => {
	const generated = await generateSystem({ systemVoltage: 12, chemistry: 'lithium', capacityAh: 200, inverterW: 1200, solarW: 400, alternator: true, shore: true, loads: 'typical', brand: 'generic', standard: 'iec' }, source);
	system = generated.doc;
});

const rowsOf = (doc: DiagramDoc, book: Record<string, PriceEntry> = {}): MaterialRow[] =>
	buildMaterials(doc, { palette, currency: 'gbp', priceFor: (keys) => keys.flatMap((key) => book[key] ?? [])[0] ?? null }).rows;
const applied = (result: { ok: true; doc: DiagramDoc } | { ok: false; reason: string }): DiagramDoc => {
	if (!result.ok) throw new Error(result.reason);
	return result.doc;
};

describe('cells of the cable schedule', () => {
	it('reads sizes', () => {
		expect(parseWireSize('16', 'mm2')).toEqual({ areaMm2: 16, unit: 'mm2' });
		expect(parseWireSize('16mm²', 'AWG')).toEqual({ areaMm2: 16, unit: 'mm2' });
		expect(parseWireSize('6 AWG', 'mm2')?.unit).toBe('AWG');
		expect(parseWireSize('6 AWG', 'mm2')?.areaMm2).toBeCloseTo(13.3, 0);
		expect(parseWireSize('4/0', 'mm2')?.areaMm2).toBeGreaterThan(100);
		expect(parseWireSize('250 kcmil', 'mm2')?.areaMm2).toBeGreaterThan(100);
		expect(parseWireSize('6', 'AWG')?.unit).toBe('AWG');
		expect(parseWireSize('nonsense', 'mm2')).toBeNull();
	});

	it('reads lengths', () => {
		expect(parseLength('1.5')).toBe(1.5);
		expect(parseLength('1,5 m')).toBe(1.5);
		expect(parseLength('0')).toBeNull();
		expect(parseLength('abc')).toBeNull();
	});

	it('sets a manual size and clearing it goes back to working it out', () => {
		const wire = system.wires.find((candidate) => candidate.wireSize) as DiagramDoc['wires'][number];
		const manual = applied(setCableSize(system, wire, '50', 'mm2'));
		expect(manual.wires.find((candidate) => candidate.id === wire.id)).toMatchObject({ wireSize: 50, isAutoSized: false });
		const row = buildSchedules(manual, { units: metres }).cables.find((candidate) => candidate.key === wire.id);
		expect(row?.isAutoSized).toBe(false);
		const manualWire = manual.wires.find((candidate) => candidate.id === wire.id) as DiagramDoc['wires'][number];
		const cleared = applied(setCableSize(manual, manualWire, '', 'mm2'));
		expect(cleared.wires.find((candidate) => candidate.id === wire.id)?.isAutoSized).toBe(true);
	});

	it('refuses a size it cannot read', () => {
		expect(setCableSize(system, system.wires[0] as DiagramDoc['wires'][number], 'huge', 'mm2').ok).toBe(false);
	});

	it('shows a typed length, and the run becomes the sum while it was one', () => {
		const wire = system.wires.find((candidate) => candidate.connectionType !== 'direct') as DiagramDoc['wires'][number];
		const next = applied(setSegmentLength(system, wire.id, '2.5', metres));
		const row = buildSchedules(next, { units: metres }).cables.find((candidate) => candidate.key === wire.id);
		expect(row?.lengthM).toBe(2.5);
		expect(next.wires.find((candidate) => candidate.id === wire.id)?.isSegmentLength).toBe(true);
	});

	it('gives every cable in the run the run length, and can clear it', () => {
		const wire = system.wires.find((candidate) => candidate.connectionType !== 'direct') as DiagramDoc['wires'][number];
		const next = applied(setRunLength(system, wire.id, '6', metres));
		const row = buildSchedules(next, { units: metres }).cables.find((candidate) => candidate.key === wire.id);
		expect(row?.runLengthM).toBe(6);
		const cleared = applied(setRunLength(next, wire.id, '', metres));
		expect(cleared.wires.find((candidate) => candidate.id === wire.id)?.circuitRunLength).toBeUndefined();
	});

	it('shows typed words over what it works out, until they are cleared', () => {
		const wire = system.wires[0] as DiagramDoc['wires'][number];
		const named = setCableText(system, wire.id, 'scheduleFrom', 'Battery locker');
		expect(buildSchedules(named, { units: metres }).cables.find((row) => row.key === wire.id)?.from).toBe('Battery locker');
		const back = setCableText(named, wire.id, 'scheduleFrom', '');
		expect(back.wires.find((candidate) => candidate.id === wire.id)?.scheduleFrom).toBeUndefined();
	});

	it('marks a typed cable number as no longer automatic', () => {
		const wire = system.wires[0] as DiagramDoc['wires'][number];
		const tagged = setCableText(system, wire.id, 'cableTag', 'BAT1');
		expect(tagged.wires.find((candidate) => candidate.id === wire.id)).toMatchObject({ cableTag: 'BAT1', isAutoTagged: false });
	});

	it('keeps notes and a typed current', () => {
		const wire = system.wires[0] as DiagramDoc['wires'][number];
		const noted = setCableNotes(system, wire.id, 'Through the bulkhead');
		expect(buildSchedules(noted, { units: metres }).cables.find((row) => row.key === wire.id)?.notes).toBe('Through the bulkhead');
		expect(buildSchedules(applied(setCableCurrent(system, wire.id, '45 A')), { units: metres }).cables.find((row) => row.key === wire.id)?.currentA).toBe(45);
		expect(setCableCurrent(system, wire.id, 'lots').ok).toBe(false);
	});

	it('is one undo step per edit', () => {
		const wire = system.wires[0] as DiagramDoc['wires'][number];
		let history = createHistory(system);
		history = commit(history, setCableNotes(history.present, wire.id, 'one'));
		history = commit(history, setCableNotes(history.present, wire.id, 'two'));
		history = undo(history);
		expect(history.present.wires.find((candidate) => candidate.id === wire.id)?.scheduleNotes).toBe('one');
		history = undo(history);
		expect(history.present).toBe(system);
	});
});

describe('cells of the protection schedule', () => {
	const firstFused = () => allProtection(buildSchedules(system, { units: metres })).find((row) => row.domain === 'DC' && row.key.endsWith(':node') && row.rating) as ReturnType<typeof allProtection>[number];

	it('changes the rating on the device itself', () => {
		const row = firstFused();
		const next = applied(setProtectionField(system, row, 'rating', '125'));
		const after = allProtection(buildSchedules(next, { units: metres })).find((candidate) => candidate.key === row.key);
		expect(after?.rating).toBe('125 A');
	});

	it('takes only one number in the right unit', () => {
		const row = firstFused();
		expect(setProtectionField(system, row, 'rating', '125 V')).toEqual({ ok: false, reason: 'This column is in A, not V.' });
		expect(setProtectionField(system, row, 'rating', 'big').ok).toBe(false);
	});

	it('says which cells a device has', () => {
		const rows = allProtection(buildSchedules(system, { units: metres }));
		const fuse = firstFused();
		expect(isProtectionFieldEditable(system, fuse, 'rating')).toBe(true);
		expect(isProtectionFieldEditable(system, fuse, 'rcdType')).toBe(false);
		const isolator = rows.find((row) => row.domain === 'Isolation');
		if (isolator) expect(isProtectionFieldEditable(system, isolator, 'rating')).toBe(false);
	});

	it('edits a fuse in a fuse box slot', () => {
		const row = allProtection(buildSchedules(system, { units: metres })).find((candidate) => candidate.key.includes(':slot:'));
		if (!row) throw new Error('No slot in the system');
		const next = applied(setProtectionField(system, row, 'rating', '7.5A'));
		const after = allProtection(buildSchedules(next, { units: metres })).find((candidate) => candidate.key === row.key);
		expect(after?.rating).toBe('7.5A');
	});

	it('keeps words on the row, and clearing them goes back', () => {
		const row = firstFused();
		const tagged = setRowOverride(system, row, 'tag', 'F1');
		const after = allProtection(buildSchedules(tagged, { units: metres })).find((candidate) => candidate.key === row.key);
		expect(after?.id).toBe('F1');
		const cleared = setRowOverride(tagged, row, 'tag', '');
		expect(allProtection(buildSchedules(cleared, { units: metres })).find((candidate) => candidate.key === row.key)?.id).toBe(row.id);
	});
});

describe('bill of materials', () => {
	const first = (doc: DiagramDoc, book?: Record<string, PriceEntry>) => rowsOf(doc, book).find((row) => row.meta.sourceNodeIds.length > 0 && row.unitSellMinor !== null) as MaterialRow;

	it('knows which parts and wires each line came from', () => {
		const rows = rowsOf(system);
		expect(rows.every((row) => row.meta.sourceNodeIds.length + row.meta.sourceWireIds.length > 0)).toBe(true);
		expect(rows.some((row) => row.category === 'cable' && row.meta.sourceWireIds.length > 1)).toBe(true);
	});

	it('uses a typed price over the estimate, on this diagram only', () => {
		const row = first(system);
		const next = setMaterialOverride(system, row.key, { sellMinor: 12345, currency: 'gbp' });
		const after = rowsOf(next).find((candidate) => candidate.key === row.key) as MaterialRow;
		expect(after.unitSellMinor).toBe(12345);
		expect(after.lineSellMinor).toBe(12345 * after.quantity);
		expect(after.meta.sellSource).toBe('typed');
		expect(after.meta.overridden.sell).toBe(true);
	});

	it('leaves out a price typed in another currency', () => {
		const row = first(system);
		const next = setMaterialOverride(system, row.key, { sellMinor: 500, currency: 'usd' });
		const after = rowsOf(next).find((candidate) => candidate.key === row.key) as MaterialRow;
		expect(after.unitSellMinor).toBe(row.unitSellMinor);
		expect(after.meta.staleCurrency).toBe('usd');
	});

	it('prefers the price book to the estimate', () => {
		const row = first(system);
		const book = { [row.meta.priceKey]: { cost: 10, price: 20, supplier: 'Acme', sku: 'A1', currency: 'gbp' } };
		const after = rowsOf(system, book).find((candidate) => candidate.key === row.key) as MaterialRow;
		expect(after).toMatchObject({ unitCostMinor: 1000, unitSellMinor: 2000, supplier: 'Acme', sku: 'A1' });
		expect(after.meta.sellSource).toBe('book');
		expect(after.marginPct).toBe(50);
	});

	it('leaves out a price book entry in another currency, and says so', () => {
		const row = first(system);
		const book = { [row.meta.priceKey]: { price: 20, currency: 'usd' } };
		expect((rowsOf(system, book).find((candidate) => candidate.key === row.key) as MaterialRow).meta.staleCurrency).toBe('usd');
	});

	it('takes a typed quantity, leaves out excluded lines from totals, and restores both', () => {
		const row = first(system);
		const counted = setMaterialOverride(system, row.key, { quantity: row.quantity + 5 });
		const after = rowsOf(counted).find((candidate) => candidate.key === row.key) as MaterialRow;
		expect(after.quantity).toBe(row.quantity + 5);
		expect(after.meta.derived.quantity).toBe(row.quantity);
		const excluded = setMaterialOverride(counted, row.key, { excluded: true });
		const rows = rowsOf(excluded);
		expect(totalsOf(rows).excluded).toBe(1);
		const back = setMaterialOverride(setMaterialOverride(excluded, row.key, { excluded: null }), row.key, { quantity: null });
		expect(back.materialsOverrides).toBeUndefined();
	});

	it('drops overrides of lines no longer on the drawing', () => {
		const row = first(system);
		const stale = setMaterialOverride(system, 'component:gone|x', { notes: 'old' });
		const kept = setMaterialOverride(stale, row.key, { notes: 'new' }, new Set(rowsOf(system).map((candidate) => candidate.key)));
		expect(Object.keys(kept.materialsOverrides ?? {})).toEqual([row.key]);
	});

	it('flows into the CSV', () => {
		const row = first(system);
		const next = setMaterialOverride(system, row.key, { description: 'My name for it', sellMinor: 999, currency: 'gbp' });
		const schedules = buildSchedules(next, { units: metres });
		const rows = rowsOf(next);
		const csv = buildScheduleCsv(schedules, { projectName: 'Test', generatedAt: new Date(0), units: metres, sections: { cables: false, protection: false, materials: true }, columns: {}, materials: { rows, totals: totalsOf(rows) }, currency: 'gbp' } as unknown as Parameters<typeof buildScheduleCsv>[1]);
		expect(csv).toContain('My name for it');
	});

	describe('price locking', () => {
		const at = '2026-01-02T00:00:00.000Z';

		it('holds prices still when the price book moves', () => {
			const row = first(system);
			const key = row.meta.priceKey;
			const before = { [key]: { cost: 10, price: 20, currency: 'gbp' } };
			const locked = lockLines(system, rowsOf(system, before), 'gbp', at);
			const later = { [key]: { cost: 15, price: 30, currency: 'gbp' } };
			const after = rowsOf(locked, later).find((candidate) => candidate.key === row.key) as MaterialRow;
			expect(after).toMatchObject({ unitCostMinor: 1000, unitSellMinor: 2000 });
			expect(after.meta.lock?.at).toBe(at);
			expect(after.meta.lockChanged).toBe(true);
			expect(after.meta.derived.unitSellMinor).toBe(3000);
			expect(lockSummary(rowsOf(locked, later))?.changed.map((candidate) => candidate.key)).toEqual([row.key]);
		});

		it('says nothing changed when the book agrees', () => {
			const locked = lockLines(system, rowsOf(system), 'gbp', at);
			const summary = lockSummary(rowsOf(locked));
			expect(summary).toMatchObject({ at, changed: [], added: [] });
		});

		it('holds an estimate too', () => {
			const row = first(system);
			const locked = lockLines(system, rowsOf(system), 'gbp', at);
			const after = rowsOf(locked).find((candidate) => candidate.key === row.key) as MaterialRow;
			expect(after.unitSellMinor).toBe(row.unitSellMinor);
			expect(after.meta.sellSource).toBe('estimate');
		});

		it('a typed price still beats a lock', () => {
			const row = first(system);
			const locked = lockLines(system, rowsOf(system), 'gbp', at);
			const typed = setMaterialOverride(locked, row.key, { sellMinor: 111, currency: 'gbp' });
			expect((rowsOf(typed).find((candidate) => candidate.key === row.key) as MaterialRow).unitSellMinor).toBe(111);
		});

		it('notices lines added after the lock', () => {
			const rows = rowsOf(system);
			const [one, ...rest] = rows as [MaterialRow, ...MaterialRow[]];
			const locked = lockLines(system, rest, 'gbp', at);
			const summary = lockSummary(rowsOf(locked));
			expect(summary?.added.map((row) => row.key)).toEqual([one.key]);
		});

		it('ignores a lock in another currency', () => {
			const row = first(system);
			const locked = lockLines(system, rowsOf(system), 'usd', at);
			const after = rowsOf(locked).find((candidate) => candidate.key === row.key) as MaterialRow;
			expect(after.meta.lock).toBeNull();
			expect(after.meta.staleCurrency).toBe('usd');
		});

		it('unlocking follows the price book again and keeps typed prices', () => {
			const row = first(system);
			const key = row.meta.priceKey;
			const locked = lockLines(setMaterialOverride(system, row.key, { notes: 'keep me' }), rowsOf(system), 'gbp', at);
			const unlocked = unlockLines(locked, rowsOf(locked));
			const after = rowsOf(unlocked, { [key]: { price: 42, currency: 'gbp' } }).find((candidate) => candidate.key === row.key) as MaterialRow;
			expect(after.unitSellMinor).toBe(4200);
			expect(after.notes).toBe('keep me');
			expect(Object.values(unlocked.materialsOverrides ?? {}).some((override) => override.locked)).toBe(false);
		});
	});

	it('knows which typed prices the book has not got', () => {
		const row = first(system);
		const typed = setMaterialOverride(system, row.key, { sellMinor: 500, currency: 'gbp', supplier: 'Acme' });
		const line = rowsOf(typed).find((candidate) => candidate.key === row.key) as MaterialRow;
		expect(hasUnsavedPrice(line)).toBe(true);
		const saved = setMaterialOverride(typed, row.key, AFTER_SAVING_TO_BOOK);
		expect(saved.materialsOverrides).toBeUndefined();
		const book = { [row.meta.priceKey]: { price: 5, supplier: 'Acme', currency: 'gbp' } };
		expect(hasUnsavedPrice(rowsOf(saved, book).find((candidate) => candidate.key === row.key) as MaterialRow)).toBe(false);
	});

	it('reads prices the way people type them', () => {
		expect(parsePriceInput('1,234.50')).toBe(123450);
		expect(parsePriceInput('1.234,50')).toBe(123450);
		expect(parsePriceInput('£12')).toBe(1200);
		expect(parsePriceInput('12,5')).toBe(1250);
		expect(parsePriceInput('abc')).toBeNull();
		expect(parsePriceInput('-3')).toBeNull();
	});
});
