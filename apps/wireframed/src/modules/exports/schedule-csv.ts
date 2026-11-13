import type { MaterialRow, MaterialTotals } from './materials';
import { allProtection, formatLength, scheduleUnits, type CableRow, type ProtectionRow, type Schedules, type ScheduleUnits } from './schedules';

// The schedule CSV: sections stack with a blank line between.

const DELIMITER = ',';

export const csvCell = (value: string): string =>
	value.includes(DELIMITER) || value.includes('"') || value.includes('\n') ? `"${value.replaceAll('"', '""')}"` : value;

const cell = (value: string | number | null | undefined): string => (value === null || value === undefined || value === '' ? '' : csvCell(String(value)));
const round3 = (value: number | null): string => (value === null || !Number.isFinite(value) ? '' : String(Math.round(value * 1000) / 1000));
const round1 = (value: number | null): string => (value === null || !Number.isFinite(value) ? '' : String(Math.round(value * 10) / 10));
const isAwgLabel = (label: string): string => (/awg|kcmil|\/0/i.test(label) ? label : '');

type Column<Row> = [id: string, label: string, read: (row: Row) => string];

export function cableColumns(units: ScheduleUnits): Column<CableRow>[] {
	return [
		['id', 'ID', (row) => cell(row.id)],
		['circuit', 'Circuit', (row) => cell(row.circuitType)],
		['voltage', 'Voltage (V)', (row) => (row.circuitType === 'Signal' || row.circuitType === 'Earth' ? '' : round3(row.voltage))],
		['from', 'From', (row) => cell(row.from)],
		['to', 'To', (row) => cell(row.to)],
		['function', 'Function', (row) => cell(row.function)],
		['size', 'Cable Size (mm²)', (row) => round3(row.sizeMm2)],
		...(units.sizeUnit === 'AWG' ? ([['sizeAwg', 'Cable Size (AWG)', (row) => cell(isAwgLabel(row.sizeDisplay))]] as Column<CableRow>[]) : []),
		['parallel', 'Parallel Conductors', (row) => round3(row.parallelCount)],
		['colour', 'Colour', (row) => cell(row.colour)],
		['cableType', 'Cable Type', (row) => cell(row.cableType)],
		['length', `Segment Length (${units.lengthLabel})`, (row) => formatLength(row.lengthM, units)],
		['runLength', `Run Length (${units.lengthLabel})`, (row) => formatLength(row.runLengthM, units)],
		['current', 'Design Current (A)', (row) => round1(row.currentA)],
		['vdrop', 'Voltage Drop (%)', (row) => round1(row.voltageDropPercent)],
		['fuse', 'Fuse / Breaker', (row) => cell(row.fuseBreaker)],
		['terminations', 'Terminations', (row) => cell(row.terminations)],
		['bundle', 'Loom', (row) => cell(row.bundle)],
		['notes', 'Notes', (row) => cell(row.notes)]
	];
}

export const protectionColumns = (): Column<ProtectionRow>[] => [
	['id', 'ID', (row) => cell(row.id)],
	['domain', 'Domain', (row) => cell(row.domain)],
	['location', 'Location', (row) => cell(row.location)],
	['protecting', 'Protecting', (row) => cell(row.protecting)],
	['cableProtected', 'Cable Protected', (row) => cell(row.cableProtected)],
	['deviceType', 'Device Type', (row) => cell(row.deviceType)],
	['poleCount', 'Poles', (row) => cell(row.poles)],
	['rating', 'Rating', (row) => cell(row.rating)],
	['tripCurve', 'Trip Curve', (row) => cell(row.tripCurve)],
	['rcdType', 'RCD Type', (row) => cell(row.rcdType)],
	['residualCurrent', 'Residual Current (IΔn)', (row) => cell(row.residualCurrent)],
	['ratedVoltage', 'Rated Voltage', (row) => cell(row.ratedVoltage)],
	['breakingCapacity', 'Breaking Capacity', (row) => cell(row.breakingCapacity)],
	['purpose', 'Purpose', (row) => cell(row.purpose)],
	['notes', 'Notes', (row) => cell(row.notes)]
];

const money = (minor: number | null, digits = 2): string => (minor === null || !Number.isFinite(minor) ? '' : (minor / 10 ** digits).toFixed(digits));

export const materialColumns = (iso: string): Column<MaterialRow>[] => [
	['category', 'Category', (row) => cell(row.categoryLabel)],
	['item', 'Item', (row) => cell(row.description)],
	['brand', 'Brand', (row) => cell(row.brand)],
	['spec', 'Specification', (row) => cell(row.spec)],
	['quantity', 'Quantity', (row) => String(Math.round(row.quantity * 100) / 100)],
	['unit', 'Unit', (row) => cell(row.unit)],
	['supplier', 'Supplier', (row) => cell(row.supplier)],
	['sku', 'SKU / Part No', (row) => cell(row.sku)],
	['unitCost', `Unit Cost (${iso})`, (row) => money(row.unitCostMinor)],
	['unitSell', `Unit Price (${iso})`, (row) => money(row.unitSellMinor)],
	['lineCost', `Line Cost (${iso})`, (row) => money(row.lineCostMinor)],
	['lineSell', `Line Price (${iso})`, (row) => money(row.lineSellMinor)],
	['margin', 'Margin (%)', (row) => round1(row.marginPct)],
	['source', 'Price Source', (row) => cell(row.source)],
	['notes', 'Notes', (row) => cell(row.notes)]
];

/** Who a bill of materials is for, and the columns that leaves out. */
export const MATERIAL_PRESETS = [
	{ id: 'internal', label: 'Internal', hint: 'Everything: cost, price and margin', hides: [] as string[] },
	{ id: 'client', label: 'Client', hint: 'Prices only. No cost, margin, supplier or notes', hides: ['supplier', 'sku', 'unitCost', 'lineCost', 'margin', 'source', 'notes'] },
	{ id: 'purchase-order', label: 'Purchase order', hint: 'Cost, supplier and part numbers. No prices', hides: ['unitSell', 'lineSell', 'margin', 'source'] }
];

export const MATERIAL_PREFIX = 'materials.';
export const PROTECTION_PREFIX = 'protection.';

export type ColumnChoices = Record<string, boolean>;

/** Turns a preset into column choices, leaving what's chosen for other schedules alone. */
export function applyPreset(columns: ColumnChoices, presetId: string): ColumnChoices {
	const next: ColumnChoices = {};
	for (const [id, value] of Object.entries(columns)) {
		if (!id.startsWith(MATERIAL_PREFIX)) next[id] = value;
	}
	for (const id of MATERIAL_PRESETS.find((preset) => preset.id === presetId)?.hides ?? []) next[`${MATERIAL_PREFIX}${id}`] = false;
	return next;
}

/** The preset some column choices amount to, if any. */
export function matchingPreset(columns: ColumnChoices): string | null {
	const hidden = new Set(
		materialColumns('GBP')
			.map(([id]) => id)
			.filter((id) => columns[`${MATERIAL_PREFIX}${id}`] === false)
	);
	return MATERIAL_PRESETS.find((preset) => preset.hides.length === hidden.size && preset.hides.every((id) => hidden.has(id)))?.id ?? null;
}

export interface ScheduleSections {
	cables: boolean;
	protection: boolean;
	materials: boolean;
}

export interface ScheduleCsvOptions {
	projectName: string;
	generatedAt: Date;
	units?: ScheduleUnits;
	columns?: ColumnChoices;
	sections?: ScheduleSections;
	materials?: { rows: MaterialRow[]; totals: MaterialTotals; iso: string };
}

const isoDate = (date: Date): string => {
	const pad = (value: number): string => String(value).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

function materialSummary(totals: MaterialTotals, iso: string, shows: (id: string) => boolean): [string, string][] {
	const lines: [string, string][] = [['Materials Lines', String(totals.included)]];
	if (totals.excluded > 0) lines.push(['Materials Lines Excluded', String(totals.excluded)]);
	const hasCost = shows('unitCost') || shows('lineCost');
	const hasPrice = shows('unitSell') || shows('lineSell');
	if (hasCost) {
		lines.push([`Materials Total Cost (${iso})`, money(totals.costMinor)]);
		if (totals.costed < totals.included) lines.push(['Materials Lines Without A Cost', String(totals.included - totals.costed)]);
	}
	if (hasPrice) {
		lines.push([`Materials Total Price (${iso})`, money(totals.sellMinor)]);
		if (totals.taxPct !== null && totals.taxMinor !== null && totals.sellIncTaxMinor !== null) {
			lines.push([`Materials Tax at ${round1(totals.taxPct)}% (${iso})`, money(totals.taxMinor)]);
			lines.push([`Materials Total Price inc. Tax (${iso})`, money(totals.sellIncTaxMinor)]);
		}
	}
	if (hasCost && hasPrice && shows('margin') && totals.marginMinor !== null) {
		lines.push([`Materials Margin (${iso})`, money(totals.marginMinor)]);
		lines.push(['Materials Margin (%)', round1(totals.marginPct)]);
	}
	if (hasPrice) {
		if (totals.estimated > 0 && shows('source')) lines.push(['Materials Lines Priced From Wireframed Estimate', String(totals.estimated)]);
		if (totals.unpriced > 0) lines.push(['Materials Lines Unpriced', String(totals.unpriced)]);
	}
	return lines;
}

/** The whole file, with Windows line ends, as Excel expects. */
export function buildScheduleCsv(schedules: Schedules, options: ScheduleCsvOptions): string {
	const units = options.units ?? scheduleUnits('metric', 'mm2');
	const shows = (id: string): boolean => options.columns?.[id] !== false;
	const sections = options.sections ?? { cables: true, protection: true, materials: false };
	const lines: string[] = [];
	const section = (title: string, headers: string[], rows: string[][]): void => {
		if (lines.length > 0) lines.push('');
		lines.push(csvCell(title));
		lines.push(headers.map(csvCell).join(DELIMITER));
		for (const row of rows) lines.push(row.join(DELIMITER));
	};
	lines.push(['Project', cell(options.projectName)].join(DELIMITER));
	lines.push(['Generated', isoDate(options.generatedAt)].join(DELIMITER));

	const cableCols = cableColumns(units).filter(([id]) => shows(id));
	if (sections.cables) {
		section(
			'CABLE SCHEDULE',
			cableCols.map(([, label]) => label),
			schedules.cables.map((row) => cableCols.map(([, , read]) => read(row)))
		);
	}
	const protectionCols = protectionColumns().filter(([id]) => shows(`${PROTECTION_PREFIX}${id}`));
	if (sections.protection) {
		section(
			'PROTECTION & ISOLATION SCHEDULE',
			protectionCols.map(([, label]) => label),
			allProtection(schedules).map((row) => protectionCols.map(([, , read]) => read(row)))
		);
	}
	const iso = options.materials?.iso ?? 'GBP';
	const materialCols = materialColumns(iso).filter(([id]) => shows(`${MATERIAL_PREFIX}${id}`));
	if (sections.materials) {
		section(
			'BILL OF MATERIALS',
			materialCols.map(([, label]) => label),
			(options.materials?.rows ?? []).filter((row) => !row.excluded).map((row) => materialCols.map(([, , read]) => read(row)))
		);
	}
	const { cables } = schedules;
	const summary: string[][] = [];
	if (sections.cables) {
		summary.push(
			['Total Cables', String(cables.length)],
			['Cables Missing Length', String(cables.filter((row) => row.lengthM === null && row.runLengthM === null).length)],
			['Cables With Manual Size Override', String(cables.filter((row) => !row.isAutoSized).length)],
			['Cables Flagged Undersized', String(cables.filter((row) => row.isUnderSized).length)],
			['Cables With Validation Issues', String(cables.filter((row) => row.issueCount > 0).length)]
		);
	}
	if (sections.protection) {
		summary.push(
			['Protection Devices (DC)', String(schedules.dcProtection.length)],
			['Protection Devices (AC)', String(schedules.acProtection.length)],
			['Isolation & Switching Devices', String(schedules.isolation.length)]
		);
	}
	if (sections.materials && options.materials) {
		for (const [label, value] of materialSummary(options.materials.totals, iso, (id) => shows(`${MATERIAL_PREFIX}${id}`))) summary.push([cell(label), cell(value)]);
	}
	section('SUMMARY', ['Metric', 'Value'], summary);
	return lines.join('\r\n');
}
