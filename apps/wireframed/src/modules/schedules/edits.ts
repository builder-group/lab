import type { PortTermination } from '@/modules/catalog';
import { DEVICE_POLES, RCD_TYPES, TRIP_CURVES } from '@/modules/diagram/board';
import { updateProperty } from '@/modules/diagram/components';
import { updateNode, updateWire } from '@/modules/diagram/operations';
import type { DiagramDoc, DiagramNode, DiagramWire, LengthUnit } from '@/modules/diagram/types';
import { awgToMm2, getEngine, traceCircuits } from '@/modules/engine';
import { lengthInMetres, runContaining, updateWireInRun } from '@/modules/engine/wire-sizing';
import { brandIdOf } from '@/modules/exports/materials';
import { conceptProperty, protectionSources, rowKey, type ProtectionRow, type ProtectionSource, type ScheduleUnits } from '@/modules/exports/schedules';
import scheduleData from '@/modules/exports/schedule-data.json';

// What editing a cell in the schedules does to the diagram.

export type EditResult = { ok: true; doc: DiagramDoc } | { ok: false; reason: string };

const PROPERTY_IDS = scheduleData.propertyIds as Record<string, string>;
const LENGTH_PER_METRE: Record<LengthUnit, number> = { cm: 100, m: 1, inch: 1 / 0.0254, feet: 1 / 0.3048 };
const FAIL = (reason: string): EditResult => ({ ok: false, reason });

// Sizes ------------------------------------------------------------------------------------

const OUGHT_NAMES: Record<string, string> = { '00': '2/0', '000': '3/0', '0000': '4/0' };
const gaugeArea = (name: string): number | null => awgToMm2(OUGHT_NAMES[name] ?? name);

/** Reads what someone types in the size column. */
export function parseWireSize(text: string, currentUnit: string): { areaMm2: number; unit: 'mm2' | 'AWG' } | null {
	const typed = text
		.trim()
		.toLowerCase()
		.replace(/mm²|sq\.?\s*mm|mm\^2/g, 'mm2')
		.replace(/,/g, '.')
		.replace(/\s+/g, ' ');
	if (!typed) return null;
	const positive = (value: number) => (Number.isFinite(value) && value > 0 ? { areaMm2: value, unit: 'mm2' as const } : null);
	const metric = /^(\d+(?:\.\d+)?)\s*(?:mm2|mm)$/.exec(typed);
	if (metric) return positive(Number.parseFloat(metric[1] as string));
	const asGauge = (name: string) => {
		const area = gaugeArea(name);
		return area === null ? null : { areaMm2: area, unit: 'AWG' as const };
	};
	const kcmil = /^(\d+)\s*(?:kcmil|mcm)$/.exec(typed);
	if (kcmil) return asGauge(`${kcmil[1]} kcmil`);
	const gauge = /^(?:awg\s*|#)?(\d\/0|0{2,4}|\d{1,2})(?:\s*(?:awg|ga|gauge))?$/.exec(typed);
	const saysGauge = gauge && (typed.includes('awg') || typed.includes('ga') || typed.startsWith('#') || typed.includes('/0') || /^0{2,4}$/.test(typed));
	if (gauge && saysGauge) return asGauge(gauge[1] as string);
	const plain = /^(\d+(?:\.\d+)?)$/.exec(typed);
	if (!plain) return null;
	return currentUnit === 'AWG' ? asGauge(plain[1] as string) : positive(Number.parseFloat(plain[1] as string));
}

export function setCableSize(doc: DiagramDoc, wire: DiagramWire, text: string, currentUnit: string): EditResult {
	if (text.trim() === '') {
		return { ok: true, doc: wire.isAutoSized === false ? updateWireInRun(doc, wire.id, { isAutoSized: true }) : doc };
	}
	const parsed = parseWireSize(text, currentUnit);
	if (!parsed) return FAIL('Not a size I recognise. Try "16", "16mm²", "6 AWG", "4/0" or "250 kcmil".');
	return { ok: true, doc: updateWireInRun(doc, wire.id, { wireSize: parsed.areaMm2, wireSizeUnit: parsed.unit, isAutoSized: false }) };
}

// Lengths ----------------------------------------------------------------------------------

const roundFor = (value: number, unit: LengthUnit): number => {
	const places = unit === 'cm' || unit === 'inch' ? 10 : 1000;
	return Math.round(value * places) / places;
};

/** A length in the schedule's unit, or null. A bare number or one followed by a unit symbol is fine. */
export function parseLength(text: string): number | null {
	const match = /^(\d+(?:[.,]\d+)?)\s*(?:cm|mm|m|in|inch|ft|feet|'|")?$/i.exec(text.trim());
	const value = match ? Number.parseFloat((match[1] as string).replace(',', '.')) : Number.NaN;
	return !Number.isFinite(value) || value <= 0 ? null : value;
}

function runFacts(doc: DiagramDoc, wireId: string) {
	const run = runContaining(doc, wireId);
	const wires = (run ? run.wireIds : [wireId]).flatMap((id) => doc.wires.find((wire) => wire.id === id) ?? []);
	const lengths = wires.map((wire) => lengthInMetres(wire.wireLength, wire.wireLengthUnit));
	const known = lengths.every((length) => length !== null);
	const sum = known ? lengths.reduce<number>((total, length) => total + (length as number), 0) : null;
	const stated = wires.flatMap((wire) => lengthInMetres(wire.circuitRunLength, wire.circuitRunLengthUnit) ?? [])[0] ?? null;
	return { wires, sum, stated };
}

/** Typing a cable's own length. If the run was the sum of its cables it stays that way. */
export function setSegmentLength(doc: DiagramDoc, wireId: string, text: string, units: ScheduleUnits): EditResult {
	if (text.trim() === '') {
		return { ok: true, doc: updateWire(doc, wireId, { wireLength: undefined, wireLengthUnit: undefined, isSegmentLength: undefined } as Partial<DiagramWire>) };
	}
	const value = parseLength(text);
	if (value === null) return FAIL(units.imperial ? 'Enter a length in feet, e.g. 1.5' : 'Enter a length in metres, e.g. 0.4');
	const before = runFacts(doc, wireId);
	const next = updateWireInRun(doc, wireId, { wireLength: value, wireLengthUnit: units.lengthUnit, isSegmentLength: true });
	const after = runFacts(next, wireId);
	const followsSum = before.stated === null || (before.sum !== null && Math.abs(before.stated - before.sum) < 0.0005);
	if (after.wires.length > 1 && after.sum !== null && followsSum) {
		const total = roundFor(after.sum * LENGTH_PER_METRE[units.lengthUnit], units.lengthUnit);
		return { ok: true, doc: updateWireInRun(next, wireId, { circuitRunLength: total, circuitRunLengthUnit: units.lengthUnit }) };
	}
	return { ok: true, doc: next };
}

export function setRunLength(doc: DiagramDoc, wireId: string, text: string, units: ScheduleUnits): EditResult {
	if (text.trim() === '') {
		const run = runContaining(doc, wireId);
		const ids = new Set(run ? run.wireIds : [wireId]);
		return {
			ok: true,
			doc: { ...doc, wires: doc.wires.map((wire) => (ids.has(wire.id) ? (({ circuitRunLength: _length, circuitRunLengthUnit: _unit, ...rest }) => rest)(wire) : wire)) }
		};
	}
	const value = parseLength(text);
	if (value === null) return FAIL(units.imperial ? 'Enter a length in feet, e.g. 20' : 'Enter a length in metres, e.g. 6');
	return { ok: true, doc: updateWireInRun(doc, wireId, { circuitRunLength: value, circuitRunLengthUnit: units.lengthUnit }) };
}

export const runWireIds = (doc: DiagramDoc, wireId: string): string[] => {
	const run = traceCircuits(doc).find((candidate) => candidate.wireIds.includes(wireId));
	return run ? run.wireIds : [wireId];
};

// Words ------------------------------------------------------------------------------------

export type CableTextField = 'cableTag' | 'scheduleFrom' | 'scheduleTo' | 'scheduleFunction' | 'scheduleColour' | 'scheduleCableType';

export function setCableText(doc: DiagramDoc, wireId: string, field: CableTextField, text: string): DiagramDoc {
	const value = text.trim() === '' ? undefined : text.trim();
	const patch: Partial<DiagramWire> = { [field]: value } as Partial<DiagramWire>;
	if (field === 'cableTag') patch.isAutoTagged = value === undefined ? undefined : false;
	return updateWire(doc, wireId, patch);
}

export function setCableNotes(doc: DiagramDoc, wireId: string, text: string): DiagramDoc {
	const value = text.trim();
	return updateWire(doc, wireId, { scheduleNotes: value === '' ? undefined : value, scheduleRoute: undefined } as Partial<DiagramWire>);
}

export function setCableCurrent(doc: DiagramDoc, wireId: string, text: string): EditResult {
	const typed = text.trim();
	if (typed === '') return { ok: true, doc: updateWire(doc, wireId, { scheduleMaxCurrentA: undefined } as Partial<DiagramWire>) };
	const match = /^(\d+(?:[.,]\d+)?)\s*a?$/i.exec(typed);
	const value = match ? Number.parseFloat((match[1] as string).replace(',', '.')) : Number.NaN;
	if (!Number.isFinite(value) || value <= 0) return FAIL('Enter a current in amps, e.g. 45');
	return { ok: true, doc: updateWire(doc, wireId, { scheduleMaxCurrentA: value }) };
}

/** A loom's name lives on the one wire that keeps the bundle's description. */
export function setLoomName(doc: DiagramDoc, wireId: string, text: string): DiagramDoc {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	if (!wire?.bundleId) return doc;
	const holder = doc.wires.find((candidate) => candidate.bundleId === wire.bundleId && candidate.bundleSpec);
	if (!holder) return doc;
	const typed = text.trim();
	const { name: _old, ...spec } = holder.bundleSpec as { name?: string };
	return updateWire(doc, holder.id, { bundleSpec: typed === '' ? spec : { ...spec, name: typed } });
}

// Terminations and parts -------------------------------------------------------------------

export function setPortTermination(doc: DiagramDoc, nodeId: string, portId: string, termination: PortTermination): DiagramDoc {
	const node = doc.nodes.find((candidate) => candidate.id === nodeId);
	if (!node) return doc;
	return updateNode(doc, nodeId, { ports: node.ports.map((port) => (port.id === portId ? { ...port, termination } : port)) });
}

export function renameParts(doc: DiagramDoc, nodeIds: string[], label: string): DiagramDoc {
	const typed = label.trim();
	return typed ? nodeIds.reduce((next, id) => updateNode(next, id, { label: typed }), doc) : doc;
}

/** A brand we know becomes the part's brand. Anything else is the person's own, and empty means none. */
export function setPartsBrand(doc: DiagramDoc, nodeIds: string[], text: string): DiagramDoc {
	const typed = text.trim();
	const known = brandIdOf(typed);
	return nodeIds.reduce((next, id) => {
		const node = next.nodes.find((candidate) => candidate.id === id);
		if (!node) return next;
		const { customBrand: _customBrand, ...data } = node.data;
		if (known) return updateNode(next, id, { brand: known, data });
		if (typed) return updateNode(next, id, { data: { ...data, customBrand: typed } });
		return updateNode(next, id, { brand: 'generic', data });
	}, doc);
}

// Protection -------------------------------------------------------------------------------

export type ProtectionField = 'rating' | 'poleCount' | 'tripCurve' | 'rcdType' | 'residualCurrent' | 'ratedVoltage';
export type RowOverrideField = 'tag' | 'location' | 'protecting' | 'interruptRating' | 'purpose' | 'notes';

interface BoardDevice {
	id: string;
	type?: string;
	[key: string]: unknown;
}

const FIELD_RULES: Record<Exclude<ProtectionField, 'rating'>, { propertyId: string; propertyName: string; deviceKey: string; deviceTypes: string[]; archetypes: string[]; upper?: boolean; onEveryDevice?: boolean; unit?: string; choices?: readonly string[] }> = {
	poleCount: { propertyId: PROPERTY_IDS['POLES'] as string, propertyName: 'Poles', deviceKey: 'poles', deviceTypes: ['mcb', 'rcbo', 'rcd', 'isolator'], archetypes: ['mcb', 'rcd-rcbo', 'dc-breaker', 'isolation-switch'], choices: DEVICE_POLES },
	tripCurve: { propertyId: PROPERTY_IDS['TRIP_CURVE'] as string, propertyName: 'Trip Curve', deviceKey: 'tripCurve', deviceTypes: ['mcb', 'rcbo'], archetypes: ['mcb', 'rcd-rcbo', 'dc-breaker'], upper: true, choices: TRIP_CURVES },
	rcdType: { propertyId: PROPERTY_IDS['RCD_TYPE'] as string, propertyName: 'Type', deviceKey: 'rcdType', deviceTypes: ['rcd', 'rcbo'], archetypes: ['rcd-rcbo'], upper: true, choices: RCD_TYPES },
	residualCurrent: { propertyId: PROPERTY_IDS['RESIDUAL_CURRENT'] as string, propertyName: 'Residual Current', deviceKey: 'residualCurrent', deviceTypes: ['rcd', 'rcbo'], archetypes: ['rcd-rcbo'], unit: 'mA' },
	ratedVoltage: { propertyId: PROPERTY_IDS['MAX_VOLTAGE'] as string, propertyName: 'Max Voltage', deviceKey: 'ratedCurrent', deviceTypes: [], archetypes: [], onEveryDevice: true, unit: 'V' }
};

/** The choices a cell offers, when it's a pick from a list. */
export const protectionChoices = (field: ProtectionField): readonly string[] | null => (field === 'rating' ? null : (FIELD_RULES[field].choices ?? null));

function numberWithUnit(text: string, unit: string): { ok: true; value: string } | { ok: false; reason: string } {
	const typed = text.trim();
	if (!typed) return { ok: true, value: '' };
	const match = /^(\d+(?:\.\d+)?)\s*([a-zA-Zµ]*)$/.exec(typed);
	if (!match) return { ok: false, reason: `Enter one number in ${unit}: "32" or "32 ${unit}". Anything else has its own column.` };
	const [, amount, suffix] = match;
	if (suffix && suffix.toLowerCase() !== unit.toLowerCase()) return { ok: false, reason: `This column is in ${unit}, not ${suffix}.` };
	return { ok: true, value: Number(amount) === 0 ? '' : `${amount} ${unit}` };
}

const rowPart = (row: ProtectionRow): string => row.key.slice(row.key.indexOf(':') + 1 + row.nodeId.length + 1);

function sourceOf(node: DiagramNode, row: ProtectionRow): ProtectionSource | null {
	return protectionSources([node]).find((source) => rowKey(source) === rowPart(row)) ?? null;
}

const archetypeOf = (node: DiagramNode): string | null =>
	(getEngine() as unknown as { effective_archetype(a: string, b?: string): string | undefined }).effective_archetype(node.componentId || node.type, typeof node.data['classifiedArchetype'] === 'string' ? (node.data['classifiedArchetype'] as string) : undefined) ?? null;

const hasProperty = (node: DiagramNode, id: string): boolean => (node.modelProperties ?? []).some((property) => property.id === id);

const MANUAL_ENTRY = { ratedCurrent: 0, calculatedMin: 0, source: 'Manual entry', wasAutoSized: false, userOverride: true };

function setPropertyValue(doc: DiagramDoc, node: DiagramNode, id: string, name: string, value: string, overrides = false): DiagramDoc {
	const withProperty = hasProperty(node, id) ? node : { ...node, modelProperties: [...(node.modelProperties ?? []), { id, name, value: '', visible: true }] };
	const patch = updateProperty(withProperty, id, { value, ...(overrides ? { calculationInfo: MANUAL_ENTRY } : {}) } as Parameters<typeof updateProperty>[2]);
	return updateNode(doc, node.id, { ...(withProperty === node ? {} : { modelProperties: withProperty.modelProperties }), ...patch });
}

type Editor = (text: string) => EditResult;

function ratingEditor(doc: DiagramDoc, node: DiagramNode, source: ProtectionSource): Editor | null {
	switch (source.kind) {
		case 'slot': {
			const slots = (node.data['fuses'] as ({ calculationInfo?: Record<string, unknown> } | null)[] | undefined) ?? [];
			return (text) => ({
				ok: true,
				doc: updateNode(doc, node.id, {
					data: {
						...node.data,
						fuses: slots.map((slot, index) => (index === source.slotIndex && slot ? { ...slot, amp: text.trim(), calculationInfo: { ...MANUAL_ENTRY, ...slot.calculationInfo, wasAutoSized: false, userOverride: true } } : slot))
					}
				})
			});
		}
		case 'legacy-array':
			return null;
		case 'consumer-unit-device':
			return (text) => {
				const parsed = numberWithUnit(text, 'A');
				if (!parsed.ok) return parsed;
				return { ok: true, doc: setDevice(doc, node, source.device.id, (device) => ({ ...device, ratedCurrent: parsed.value || undefined })) };
			};
		case 'integrated-fuse':
			return (text) => {
				const parsed = numberWithUnit(text, 'A');
				if (!parsed.ok) return parsed;
				return { ok: true, doc: setPropertyValue(doc, node, PROPERTY_IDS['INTEGRATED_FUSE_RATING'] as string, 'Integrated Fuse', parsed.value, true) };
			};
		case 'node':
			return (text) => {
				const parsed = numberWithUnit(text, 'A');
				if (!parsed.ok) return parsed;
				const properties = node.modelProperties ?? [];
				const located = conceptProperty(node, 'fuse-rating') !== '' ? properties.find((property) => property.value === conceptProperty(node, 'fuse-rating')) : undefined;
				const id = located?.id ?? (PROPERTY_IDS['RATED_CURRENT'] as string);
				return { ok: true, doc: setPropertyValue(doc, node, id, located?.name ?? 'Rated Current', parsed.value, true) };
			};
	}
}

function setDevice(doc: DiagramDoc, node: DiagramNode, deviceId: string, change: (device: BoardDevice) => BoardDevice): DiagramDoc {
	const devices = (node.data['consumerUnitDevices'] as BoardDevice[] | undefined) ?? [];
	return updateNode(doc, node.id, { data: { ...node.data, consumerUnitDevices: devices.map((device) => (device.id === deviceId ? change(device) : device)) } });
}

function editorFor(doc: DiagramDoc, row: ProtectionRow, field: ProtectionField): Editor | null {
	const node = doc.nodes.find((candidate) => candidate.id === row.nodeId);
	if (!node) return null;
	const source = sourceOf(node, row);
	if (field === 'rating') return source ? ratingEditor(doc, node, source) : null;
	// An isolator has no protection source of its own, only the row for the node.
	if (!source && rowPart(row) !== 'node') return null;
	const rule = FIELD_RULES[field];
	const read = (text: string): { ok: true; value: string } | { ok: false; reason: string } => {
		const parsed = rule.unit ? numberWithUnit(text, rule.unit) : { ok: true as const, value: text.trim() };
		if (!parsed.ok) return parsed;
		return { ok: true, value: rule.upper ? parsed.value.toUpperCase() : parsed.value };
	};
	if (source?.kind === 'consumer-unit-device') {
		if (!rule.deviceTypes.includes(source.device.type ?? '')) return null;
		return (text) => {
			const parsed = read(text);
			if (!parsed.ok) return parsed;
			return { ok: true, doc: setDevice(doc, node, source.device.id, (device) => ({ ...device, [rule.deviceKey]: parsed.value || undefined })) };
		};
	}
	if (source && source.kind !== 'node') return null;
	if (!rule.onEveryDevice && !hasProperty(node, rule.propertyId) && !rule.archetypes.includes(archetypeOf(node) ?? '')) return null;
	return (text) => {
		const parsed = read(text);
		if (!parsed.ok) return parsed;
		return { ok: true, doc: setPropertyValue(doc, node, rule.propertyId, rule.propertyName, parsed.value) };
	};
}

export const isProtectionFieldEditable = (doc: DiagramDoc, row: ProtectionRow, field: ProtectionField): boolean => editorFor(doc, row, field) !== null;

/** Changes the device on the drawing, so the rest of the app sees the new rating or poles. */
export function setProtectionField(doc: DiagramDoc, row: ProtectionRow, field: ProtectionField, text: string): EditResult {
	const editor = editorFor(doc, row, field);
	if (!editor) return FAIL('This device has no such setting. Open the component to edit it there.');
	return editor(text);
}

/** Words that exist only on the schedule row. */
export function setRowOverride(doc: DiagramDoc, row: ProtectionRow, field: RowOverrideField, text: string): DiagramDoc {
	const node = doc.nodes.find((candidate) => candidate.id === row.nodeId);
	if (!node) return doc;
	const key = rowPart(row);
	const source = key.startsWith('slot:') ? sourceOf(node, row) : null;
	let nextKey = key;
	let fuses: unknown[] | undefined;
	if (source?.kind === 'slot' && !source.slot.slotId) {
		const slotId = crypto.randomUUID();
		fuses = ((node.data['fuses'] as object[] | undefined) ?? []).map((slot, index) => (index === source.slotIndex ? { ...slot, slotId } : slot));
		nextKey = `slot:${slotId}`;
	}
	const all = (node.data['scheduleRowOverrides'] as Record<string, Record<string, string>> | undefined) ?? {};
	const own = { ...(all[key] ?? {}) };
	const typed = text.trim();
	if (typed === '') delete own[field];
	else own[field] = typed;
	const { [key]: _old, ...others } = all;
	const next = Object.keys(own).length > 0 ? { ...others, [nextKey]: own } : others;
	const { scheduleRowOverrides: _previous, ...data } = node.data;
	return updateNode(doc, node.id, { data: { ...data, ...(Object.keys(next).length > 0 ? { scheduleRowOverrides: next } : {}), ...(fuses ? { fuses } : {}) } });
}
