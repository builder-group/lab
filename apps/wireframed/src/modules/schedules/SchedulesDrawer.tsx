import React from 'react';
import { Button, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import type { PaletteEntry } from '@/modules/catalog';
import { CURRENCY_SYMBOLS, storedCurrency } from '@/modules/costs/estimate';
import type { DiagramDoc } from '@/modules/diagram/types';
import { useViewSettings } from '@/modules/editor/viewSettings';
import type { DiagramEditor } from '@/modules/editor/useDiagramEditor';
import { brandNames, buildMaterials, totalsOf, type MaterialRow } from '@/modules/exports/materials';
import { allProtection, buildSchedules, formatLength, scheduleUnits, type CableRow, type ProtectionRow, type ScheduleUnits } from '@/modules/exports/schedules';
import { priceEntryFor, savePriceBookEntries, usePriceBook, type PriceBookEntry } from '@/modules/pricebook';
import { useDiagramDefaults } from '@/modules/settings';
import { usePricingRules, type PricingRules } from '@/modules/pricebook/rules';
import { addSavedValue, SAVED_CABLE_TYPES, SAVED_SUPPLIERS, useSavedValues } from '@/modules/settings/savedValues';
import cableTypes from './cable-types.json';
import { isProtectionFieldEditable, protectionChoices, renameParts, setCableCurrent, setCableNotes, setCableSize, setCableText, setLoomName, setPartsBrand, setProtectionField, setRowOverride, setRunLength, setSegmentLength, type EditResult, type ProtectionField, type RowOverrideField } from './edits';
import { AFTER_SAVING_TO_BOOK, hasUnsavedPrice, lockLines, lockSummary, parsePriceInput, renamesOnDrawing, setMaterialOverride, unlockLines, type OverridePatch } from './pricing';
import { ScheduleTable, type ScheduleColumn } from './ScheduleTable';
import { TerminationsEditor } from './TerminationsEditor';

export type ScheduleTab = 'cables' | 'protection' | 'materials';

const HEIGHT_KEY = 'wireframe-schedule-height-v1';
const LENGTH_UNIT_KEY = 'wireframe-schedule-length-unit-v1';
const OLD_CABLE_TYPES_KEY = 'wireframe-schedule-cable-types-v1';
const DEFAULT_HEIGHT = 320;
const RUN_MISMATCH_M = 5e-4;
const MIN_HEIGHT = 160;
const MAX_HEIGHT_MARGIN = 160;

const CABLE_FACETS = [
	{ id: 'undersized', label: 'Undersized' },
	{ id: 'missing-length', label: 'Missing length' },
	{ id: 'overridden', label: 'Manual size' },
	{ id: 'issues', label: 'Has issue' }
];
const MATERIAL_FACETS = [
	{ id: 'unpriced', label: 'Unpriced' },
	{ id: 'estimated', label: 'Estimated' },
	{ id: 'edited', label: 'Edited' },
	{ id: 'excluded', label: 'Excluded' }
];

function readStored(key: string): string | null {
	try {
		return window.localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStored(key: string, value: string): void {
	try {
		window.localStorage.setItem(key, value);
	} catch {
		// A remembered choice is only a convenience.
	}
}

const formatDate = (iso: string): string => {
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

const plural = (count: number, one: string, other: string): string => (count === 1 ? one : other).replace('{count}', String(count));

function useMaterials(doc: DiagramDoc, palette: PaletteEntry[], imperial: boolean, active: boolean, book: PriceBookEntry[], rules: PricingRules) {
	return React.useMemo(() => {
		if (!active) return null;
		return buildMaterials(doc, {
			palette,
			currency: storedCurrency(),
			imperial,
			rules,
			priceFor: (keys) => priceEntryFor(book, keys)
		});
	}, [active, doc, palette, imperial, book, rules]);
}

function FacetChips(props: { facets: { id: string; label: string }[]; active: Set<string>; onToggle: (id: string) => void; counts?: Record<string, number> }) {
	const { facets, active, onToggle, counts } = props;
	return (
		<div role="group" aria-label="Filters" className="flex flex-wrap gap-1">
			{facets.map((facet) => {
				const isOn = active.has(facet.id);
				return (
					<button
						key={facet.id}
						type="button"
						aria-pressed={isOn}
						onClick={() => onToggle(facet.id)}
						className={cn('h-7 rounded-md border px-2 text-xs', isOn ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted')}
					>
						{facet.label}
						{counts ? ` ${counts[facet.id] ?? 0}` : ''}
					</button>
				);
			})}
		</div>
	);
}

export function SchedulesDrawer(props: {
	editor: DiagramEditor;
	name: string;
	tab: ScheduleTab;
	palette: PaletteEntry[];
	onTab: (tab: ScheduleTab) => void;
	onClose: () => void;
	onNotice: (message: string) => void;
	onExport: (offered: ('cables' | 'protection' | 'materials')[]) => void;
	onLocate: (nodeIds: string[], wireIds: string[]) => void;
}) {
	const { editor, tab, palette, onTab, onClose, onNotice, onExport, onLocate } = props;
	const { doc, apply, selection } = editor;
	const view = useViewSettings();
	const [height, setHeight] = React.useState(() => Number(readStored(HEIGHT_KEY)) || DEFAULT_HEIGHT);
	const [lengthUnit, setLengthUnit] = React.useState<ScheduleUnits['lengthUnit'] | undefined>(() => (readStored(LENGTH_UNIT_KEY) as ScheduleUnits['lengthUnit'] | null) ?? undefined);
	const [search, setSearch] = React.useState('');
	const [cableFacets, setCableFacets] = React.useState<Set<string>>(new Set());
	const [materialFacets, setMaterialFacets] = React.useState<Set<string>>(new Set());
	const [onlyCables, setOnlyCables] = React.useState<{ label: string; ids: Set<string> } | null>(null);
	const [focusedProtection, setFocusedProtection] = React.useState<string | null>(null);
	const [ticked, setTicked] = React.useState<Set<string>>(new Set());
	const savedTypes = useSavedValues(SAVED_CABLE_TYPES);
	const savedSuppliers = useSavedValues(SAVED_SUPPLIERS);
	React.useEffect(() => {
		// Cable types saved before they joined the shared lists.
		try {
			const old = JSON.parse(readStored(OLD_CABLE_TYPES_KEY) ?? '[]') as string[];
			old.forEach((type) => addSavedValue(SAVED_CABLE_TYPES, type));
			if (old.length > 0) writeStored(OLD_CABLE_TYPES_KEY, '[]');
		} catch {
			// Nothing readable to bring across.
		}
	}, []);
	const book = usePriceBook();
	const currency = storedCurrency();
	const symbol = CURRENCY_SYMBOLS[currency];
	// View settings can change the words and colours the schedules read from the drawing.
	void view;

	const { unitSystem, allowedVoltageDrop } = useDiagramDefaults();
	const units = React.useMemo(() => scheduleUnits(unitSystem === 'imperial' ? 'imperial' : 'metric', undefined, lengthUnit), [unitSystem, lengthUnit]);

	const schedules = React.useMemo(() => buildSchedules(doc, { units }), [doc, units]);
	const protection = React.useMemo(() => allProtection(schedules), [schedules]);
	const rules = usePricingRules();
	const materials = useMaterials(doc, palette, units.imperial, tab === 'materials', book, rules);
	const rows = React.useMemo(() => materials?.rows ?? [], [materials]);

	const wireOf = (id: string) => doc.wires.find((wire) => wire.id === id);
	const commit = (result: EditResult) => {
		if (!result.ok) {
			onNotice(result.reason);
			return;
		}
		apply(() => result.doc);
	};

	// Following the canvas: picking a wire shows the cables, and a part shows its protection row.
	const selectedWire = selection.wireIds[0] ?? null;
	const selectedNode = selection.nodeIds[0] ?? null;
	React.useEffect(() => {
		if (tab === 'materials') return;
		if (selectedWire) onTab('cables');
		else if (selectedNode && protection.some((row) => row.nodeId === selectedNode)) onTab('protection');
		// Only a new selection moves the tab, so someone can still click over to the other one.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [selectedWire, selectedNode]);

	const startResize = (event: React.PointerEvent) => {
		const startY = event.clientY;
		const startHeight = height;
		const limit = window.innerHeight - MAX_HEIGHT_MARGIN;
		const move = (next: PointerEvent) => setHeight(Math.max(MIN_HEIGHT, Math.min(limit, startHeight + startY - next.clientY)));
		const up = (next: PointerEvent) => {
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', up);
			writeStored(HEIGHT_KEY, String(Math.max(MIN_HEIGHT, Math.min(limit, startHeight + startY - next.clientY))));
		};
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
	};

	const toggleIn = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) =>
		setter((current) => {
			const next = new Set(current);
			if (!next.delete(id)) next.add(id);
			return next;
		});

	// Cables ---------------------------------------------------------------------------------
	const cableColumns: ScheduleColumn<CableRow>[] = [
		{
			key: 'id',
			header: 'ID',
			width: 78,
			sticky: true,
			render: (row) => row.id,
			sortValue: (row) => row.id,
			edit: (row) => ({ value: row.id, set: (text) => apply((current) => setCableText(current, row.key, 'cableTag', text)) }),
			warn: (row) => (row.id && schedules.cables.filter((other) => other.id === row.id).length > 1 ? `More than one cable is called ${row.id}. Give this one its own name.` : null)
		},
		{
			key: 'circuit',
			header: 'Circuit',
			width: 96,
			render: (row) => row.circuit + (row.voltage && row.circuit !== 'Earth' && row.circuit !== 'Signal' ? ` ${Math.round(row.voltage)} V` : ''),
			sortValue: (row) => `${row.circuitType} ${String(row.voltage ?? 0).padStart(5, '0')}`,
			hint: (row) => (row.circuitType === 'Earth' ? 'An earth or bonding conductor. It carries no working voltage.' : row.voltage === null ? 'The diagram does not say what voltage this cable runs at.' : `A ${row.circuitType} circuit running at ${Math.round(row.voltage)} volts.`)
		},
		{
			key: 'from',
			header: 'From',
			width: 170,
			render: (row) => row.from,
			sortValue: (row) => row.from,
			edit: (row) => ({ value: row.from, set: (text) => apply((current) => setCableText(current, row.key, 'scheduleFrom', text)) }),
			overridden: (row) => !!wireOf(row.key)?.scheduleFrom
		},
		{
			key: 'to',
			header: 'To',
			width: 170,
			render: (row) => row.to,
			sortValue: (row) => row.to,
			edit: (row) => ({ value: row.to, set: (text) => apply((current) => setCableText(current, row.key, 'scheduleTo', text)) }),
			overridden: (row) => !!wireOf(row.key)?.scheduleTo
		},
		{
			key: 'function',
			header: 'Function',
			width: 150,
			render: (row) => row.function,
			edit: (row) => ({ value: row.function, set: (text) => apply((current) => setCableText(current, row.key, 'scheduleFunction', text)) }),
			overridden: (row) => !!wireOf(row.key)?.scheduleFunction
		},
		{
			key: 'size',
			header: 'Size',
			width: 96,
			render: (row) => row.sizeDisplay,
			sortValue: (row) => row.sizeMm2 ?? -1,
			edit: (row) => ({ value: row.sizeDisplay, set: (text) => commit(setCableSize(doc, wireOf(row.key) as NonNullable<ReturnType<typeof wireOf>>, text, wireOf(row.key)?.wireSizeUnit ?? units.sizeUnit)) }),
			overridden: (row) => !row.isAutoSized,
			warn: (row) => (row.isUnderSized ? 'This cable is smaller than the size this run needs.' : null),
			hint: (row) => (row.isAutoSized ? 'Worked out for you. Type a size here to use your own instead, and it will stop changing.' : 'You chose this size. Clear the cell to go back to working it out for you.')
		},
		{
			key: 'parallel',
			header: 'Parallel',
			width: 70,
			render: (row) => (row.parallelCount > 1 ? `${row.parallelCount}×` : ''),
			sortValue: (row) => row.parallelCount,
			hint: (row) => (row.parallelCount > 1 ? `This run is ${row.parallelCount} cables side by side sharing the current, not one.` : 'Blank means a single cable.')
		},
		{
			key: 'colour',
			header: 'Colour',
			width: 120,
			render: (row) => row.colour,
			sortValue: (row) => row.colour,
			edit: (row) => ({ value: row.colour, set: (text) => apply((current) => setCableText(current, row.key, 'scheduleColour', text)) }),
			overridden: (row) => !!wireOf(row.key)?.scheduleColour,
			hint: () => 'The colour this cable should be. Type over it to word it differently. The drawing does not change.'
		},
		{
			key: 'cableType',
			header: 'Cable type',
			width: 150,
			render: (row) => row.cableType,
			sortValue: (row) => row.cableType,
			hint: () => 'What the cable itself is. Pick one, or type your own and it is saved for next time.',
			edit: (row) => ({
				value: row.cableType,
				combo: {
					groups: [
						{ heading: 'Yours', items: savedTypes.values, removable: true },
						{ heading: 'Common', items: cableTypes }
					],
					onSave: savedTypes.add,
					onForget: savedTypes.forget
				},
				set: (text) => apply((current) => setCableText(current, row.key, 'scheduleCableType', text))
			})
		},
		{
			key: 'length',
			header: `Segment (${units.lengthLabel})`,
			width: 100,
			align: 'right',
			render: (row) => formatLength(row.lengthM, units),
			sortValue: (row) => row.lengthM ?? -1,
			edit: (row) => ({ value: formatLength(row.lengthM, units), set: (text) => commit(setSegmentLength(doc, row.key, text, units)) }),
			hint: () => 'How long this cable is: what you cut and buy.'
		},
		{
			key: 'runLength',
			header: `Run (${units.lengthLabel})`,
			width: 90,
			align: 'right',
			render: (row) => formatLength(row.runLengthM, units),
			sortValue: (row) => row.runLengthM ?? -1,
			edit: (row) => ({ value: formatLength(row.runLengthM, units), set: (text) => commit(setRunLength(doc, row.key, text, units)) }),
			hint: () => 'The distance from the power source to the load, one way. Cable sizes are worked out from this.',
			warn: (row) =>
				row.runLengthM !== null && row.segmentsSumM !== null && Math.abs(row.runLengthM - row.segmentsSumM) > RUN_MISMATCH_M
					? `This says ${formatLength(row.runLengthM, units)}${units.lengthLabel}, but the cables in the run add up to ${formatLength(row.segmentsSumM, units)}${units.lengthLabel}. Sizing uses this number.`
					: null
		},
		{
			key: 'current',
			header: 'Design current',
			width: 110,
			align: 'right',
			render: (row) => (row.currentA === null ? '' : String(Math.round(row.currentA))),
			sortValue: (row) => row.currentA ?? -1,
			edit: (row) => ({ value: row.currentA === null ? '' : String(Math.round(row.currentA)), set: (text) => commit(setCableCurrent(doc, row.key, text)) }),
			overridden: (row) => wireOf(row.key)?.scheduleMaxCurrentA !== undefined,
			hint: (row) => (wireOf(row.key)?.scheduleMaxCurrentA !== undefined ? 'In amps. A number typed here is for the document only: sizing still uses the current it worked out.' : `In amps. ${row.currentSource}`)
		},
		{
			key: 'vdrop',
			header: 'V-drop',
			width: 70,
			align: 'right',
			render: (row) => (row.voltageDropPercent === null ? '' : `${row.voltageDropPercent.toFixed(1)}%`),
			sortValue: (row) => row.voltageDropPercent ?? -1,
			warn: (row) => (row.voltageDropPercent !== null && row.voltageDropPercent > allowedVoltageDrop ? `More voltage is lost along this run than the ${allowedVoltageDrop}% you allow. A bigger cable, or a shorter run, fixes it.` : null)
		},
		{
			key: 'fuse',
			header: 'Fuse / breaker',
			width: 148,
			render: (row) => row.fuseBreaker,
			link: (row) => {
				const tag = /\(([^)]+)\)$/.exec(row.fuseBreaker)?.[1];
				const target = tag ? protection.find((candidate) => candidate.id === tag) : null;
				if (!target) return null;
				return () => {
					setFocusedProtection(target.key);
					onTab('protection');
				};
			},
			hint: (row) => (row.fuseBreaker ? 'The device protecting this cable. Click to open it in the protection schedule, where its rating can be changed.' : 'No protection found on this cable’s run.')
		},
		{
			key: 'terminations',
			header: 'Terminations',
			width: 210,
			render: (row) => row.terminations,
			sortValue: (row) => row.terminations,
			hint: (row) => (row.terminations ? 'The connector at each end, the stud it bolts to, and “HS” where heat shrink goes over it. Click to change them.' : 'No connector set for either end. Click to choose one.'),
			canCustomEdit: (row) => wireOf(row.key)?.connectionType !== 'direct',
			customEdit: (row) => {
				const wire = wireOf(row.key);
				return wire ? <TerminationsEditor doc={doc} wire={wire} imperial={units.imperial} onChange={(change) => apply(change)} /> : null;
			}
		},
		{
			key: 'bundle',
			header: 'Loom',
			width: 120,
			render: (row) => row.bundle,
			sortValue: (row) => row.bundle,
			edit: (row) => (row.bundle ? { value: row.bundle, set: (text) => apply((current) => setLoomName(current, row.key, text)) } : null),
			hint: (row) => (row.bundle ? 'Cables tied together and run along the same path on the drawing. Type over this to name the loom.' : 'This cable runs on its own. To fill this in, select two or more cables that share a path on the canvas and choose Bundle.')
		},
		{
			key: 'notes',
			header: 'Notes',
			width: 240,
			render: (row) => row.notes,
			sortValue: (row) => row.notes,
			edit: (row) => ({ value: row.notes, set: (text) => apply((current) => setCableNotes(current, row.key, text)) }),
			hint: () => 'Anything worth saying about this cable, including where it runs.'
		}
	];

	const shownCables = React.useMemo(() => {
		const query = search.trim().toLowerCase();
		return schedules.cables.filter((row) => {
			if (cableFacets.has('undersized') && !row.isUnderSized) return false;
			if (cableFacets.has('missing-length') && (row.lengthM !== null || row.runLengthM !== null)) return false;
			if (cableFacets.has('overridden') && row.isAutoSized) return false;
			if (cableFacets.has('issues') && row.issueCount === 0) return false;
			if (onlyCables && !onlyCables.ids.has(row.id)) return false;
			if (query) return [row.id, row.circuit, row.from, row.to, row.function, row.colour, row.cableType, row.terminations, row.bundle, row.fuseBreaker, row.notes].join(' ').toLowerCase().includes(query);
			return true;
		});
	}, [schedules.cables, search, cableFacets, onlyCables]);

	// Protection -----------------------------------------------------------------------------
	const overrideColumn = (key: string, header: string, width: number, field: RowOverrideField, read: (row: ProtectionRow) => string, isAllowed: (row: ProtectionRow) => boolean = () => true): ScheduleColumn<ProtectionRow> => ({
		key,
		header,
		width,
		render: read,
		sortValue: read,
		edit: (row) => (isAllowed(row) ? { value: read(row), set: (text) => apply((current) => setRowOverride(current, row, field, text)) } : null)
	});
	const fieldColumn = (key: string, header: string, width: number, field: ProtectionField, read: (row: ProtectionRow) => string, hint?: string): ScheduleColumn<ProtectionRow> => ({
		key,
		header,
		width,
		render: read,
		sortValue: read,
		...(hint ? { hint: () => hint } : {}),
		edit: (row) => {
			if (!isProtectionFieldEditable(doc, row, field)) return null;
			const choices = protectionChoices(field);
			return { value: read(row), ...(choices ? { choices } : {}), set: (text) => commit(setProtectionField(doc, row, field, text)) };
		}
	});
	const protectionColumns: ScheduleColumn<ProtectionRow>[] = [
		{ ...overrideColumn('id', 'ID', 66, 'tag', (row) => row.id), sticky: true, warn: (row) => (protection.filter((other) => other.id.toLowerCase() === row.id.toLowerCase()).length > 1 ? `More than one device is called ${row.id}. Give this one its own name.` : null), hint: () => 'The device’s own designation: "F1", "Q3". Leave it empty to have the schedule number it.' },
		{ key: 'domain', header: 'Domain', width: 84, render: (row) => row.domain, sortValue: (row) => row.domain },
		overrideColumn('location', 'Location', 170, 'location', (row) => row.location),
		overrideColumn('protecting', 'Protecting', 170, 'protecting', (row) => row.protecting, (row) => row.domain !== 'Isolation'),
		{
			key: 'cableProtected',
			header: 'Cable protected',
			width: 120,
			render: (row) => row.cableProtected,
			link: (row) => {
				if (!row.cableProtected) return null;
				return () => {
					setOnlyCables({ label: row.id, ids: new Set(row.cableProtected.split(',').map((tag) => tag.trim())) });
					onTab('cables');
				};
			},
			hint: (row) => (row.cableProtected ? `${row.domain === 'Isolation' ? 'Isolates' : 'Protects'} cable ${row.cableProtected}. Click to see them in the cable schedule.` : 'No cable on the drawing lands on this device.')
		},
		{ key: 'device', header: 'Device', width: 150, render: (row) => row.deviceType, sortValue: (row) => row.deviceType },
		fieldColumn('poles', 'Poles', 70, 'poleCount', (row) => row.poles, 'How many conductors the device breaks. Changing it adds or removes the matching terminal on the drawing.'),
		{ ...fieldColumn('rating', 'Rating', 80, 'rating', (row) => row.rating, 'The rating actually fitted. Changing it here changes the device on the drawing and re-sizes the cables it protects.'), warn: (row) => (row.domain !== 'Isolation' && !row.rating ? 'No fuse rating set. Cables on this run are sized without protection.' : null) },
		fieldColumn('tripCurve', 'Trip curve', 76, 'tripCurve', (row) => row.tripCurve, 'How much inrush the breaker tolerates before it trips instantly.'),
		fieldColumn('rcdType', 'RCD type', 70, 'rcdType', (row) => row.rcdType, 'Which kind of earth-leakage current the RCD can detect.'),
		fieldColumn('residual', 'Residual (mA)', 96, 'residualCurrent', (row) => row.residualCurrent, 'The leakage current an RCD trips at: 30 mA where people can touch what it protects.'),
		fieldColumn('ratedVoltage', 'Rated V', 76, 'ratedVoltage', (row) => row.ratedVoltage, 'The highest voltage this device is rated to break.'),
		overrideColumn('breaking', 'Breaking capacity', 120, 'interruptRating', (row) => row.breakingCapacity),
		overrideColumn('purpose', 'Purpose', 170, 'purpose', (row) => row.purpose),
		overrideColumn('notes', 'Notes', 220, 'notes', (row) => row.notes)
	];

	const shownProtection = React.useMemo(() => {
		const query = search.trim().toLowerCase();
		if (!query) return protection;
		return protection.filter((row) => [row.id, row.domain, row.location, row.protecting, row.deviceType, row.rating, row.poles, row.tripCurve, row.rcdType, row.residualCurrent, row.ratedVoltage, row.breakingCapacity, row.cableProtected, row.purpose, row.notes].join(' ').toLowerCase().includes(query));
	}, [protection, search]);

	// Bill of materials ----------------------------------------------------------------------
	const liveKeys = React.useMemo(() => new Set(rows.map((row) => row.key)), [rows]);
	const patchLine = (row: MaterialRow, patch: OverridePatch) => apply((current) => setMaterialOverride(current, row.key, patch, liveKeys));
	const minorToText = (minor: number | null): string => (minor === null ? '' : (minor / 100).toFixed(2));
	const setPrice = (row: MaterialRow, field: 'costMinor' | 'sellMinor', text: string) => {
		const typed = text.trim();
		if (typed === '') {
			patchLine(row, { [field]: null });
			return;
		}
		const minor = parsePriceInput(typed);
		if (minor === null) {
			onNotice(`Enter a price in ${symbol}, e.g. 1234.50`);
			return;
		}
		const derived = field === 'costMinor' ? row.meta.derived.unitCostMinor : row.meta.derived.unitSellMinor;
		if (minor === derived && row.meta.bookEntry) {
			patchLine(row, { [field]: null });
			return;
		}
		patchLine(row, { [field]: minor, currency });
		onNotice(`Saved on this diagram only. ${row.meta.bookEntry ? 'Your price book still says what it said.' : 'Add it to your price book to use it on every diagram.'}`);
	};
	const setQuantity = (row: MaterialRow, text: string) => {
		const typed = text.trim();
		if (typed === '') {
			patchLine(row, { quantity: null });
			return;
		}
		const value = Number.parseFloat(typed.replace(',', '.'));
		if (!Number.isFinite(value) || value < 0) {
			onNotice(row.unit === 'each' ? 'Enter a quantity, e.g. 4' : `Enter a length in ${row.unit}, e.g. 12.5`);
			return;
		}
		const rounded = Math.round(value * 100) / 100;
		patchLine(row, { quantity: rounded === row.meta.derived.quantity ? null : rounded });
	};
	const setWord = (row: MaterialRow, field: 'description' | 'supplier' | 'sku' | 'notes', text: string) => {
		const typed = text.trim();
		const derived = field === 'notes' ? '' : row.meta.derived[field];
		patchLine(row, { [field]: typed === '' || typed === derived ? null : typed });
	};
	const priceHint = (row: MaterialRow, which: 'cost' | 'sell'): string => {
		if (row.meta.staleCurrency) return `A price for this is saved in ${row.meta.staleCurrency.toUpperCase()}, but this schedule is in ${currency.toUpperCase()}. It has been left out. Retype it, or change the currency in the price book.`;
		const source = which === 'cost' ? row.meta.costSource : row.meta.sellSource;
		if (source === 'typed') return 'You typed this. Clear the cell to go back to the price book or estimate.';
		if (row.meta.lock) return `Locked ${formatDate(row.meta.lock.at)}, so changes to your price book won't move it.${row.meta.lockChanged ? ' Your price book has changed since.' : ' Your price book still agrees.'} Type over it to use a different figure on this diagram.`;
		if (source === 'book') return 'From your price book. Type over it to use a different figure on this diagram only.';
		if (source === 'markup') {
			if (row.meta.markupFrom === 'brand') return `Your cost plus ${row.meta.markupPct}% markup: the rate set for ${row.brand} in the price book's pricing rules. Type a price to set it directly.`;
			if (row.meta.markupFrom === 'category') return `Your cost plus ${row.meta.markupPct}% markup: the rate set for ${row.categoryLabel.toLowerCase()} in the price book's pricing rules. Type a price to set it directly.`;
			return `Your cost plus ${row.meta.markupPct}% markup: your default rate in the price book's pricing rules. Type a price to set it directly.`;
		}
		if (source === 'estimate') return 'Wireframed’s estimate: a typical retail price, not yours. Type your price, or add one to your price book so every diagram gets it.';
		return which === 'cost' ? 'No cost yet. Type your trade price, or add one to your price book.' : 'Nothing prices this yet. Type a price, or add one to your price book.';
	};
	const brandList = React.useMemo(() => brandNames(), []);
	const itemHint = (row: MaterialRow): string => {
		if (renamesOnDrawing(row)) return row.meta.drawingNodeIds.length === 1 ? 'Renames this component on the drawing too.' : `Renames all ${row.meta.drawingNodeIds.length} of these on the drawing too.`;
		if (row.meta.overridden.description) return `You typed this. Clear the cell to go back to ${row.meta.derived.description}.`;
		return row.meta.kind === 'cable' ? 'One line per size and conductor. Type over it to name it the way your supplier does.' : 'Type over it to name it the way your supplier does.';
	};
	const materialColumns: ScheduleColumn<MaterialRow>[] = [
		{
			key: 'item',
			header: 'Item',
			width: 220,
			sticky: true,
			render: (row) => row.description,
			sortValue: (row) => row.description,
			edit: (row) => ({
				value: row.description,
				set: (text) => {
					if (renamesOnDrawing(row)) apply((current) => renameParts(current, row.meta.drawingNodeIds, text));
					else setWord(row, 'description', text);
				}
			}),
			overridden: (row) => row.meta.overridden.description,
			hint: itemHint
		},
		{ key: 'category', header: 'Category', width: 120, render: (row) => row.categoryLabel, sortValue: (row) => row.categoryLabel },
		{
			key: 'brand',
			header: 'Brand',
			width: 96,
			render: (row) => row.brand,
			sortValue: (row) => row.brand,
			edit: (row) => (row.meta.kind === 'component' && row.meta.drawingNodeIds.length > 0 ? { value: row.brand, suggestions: brandList, set: (text) => apply((current) => setPartsBrand(current, row.meta.drawingNodeIds, text)) } : null),
			hint: (row) => (row.meta.kind === 'component' && row.meta.drawingNodeIds.length > 0 ? 'The brand on the drawing. Pick one, or type your own.' : null)
		},
		{ key: 'spec', header: 'Specification', width: 170, render: (row) => row.spec, sortValue: (row) => row.spec },
		{ key: 'qty', header: 'Qty', width: 72, align: 'right', render: (row) => (row.unit === 'each' ? String(row.quantity) : `${row.quantity} ${row.unit}`), sortValue: (row) => row.quantity, edit: (row) => ({ value: String(row.quantity), set: (text) => setQuantity(row, text) }), overridden: (row) => row.meta.overridden.quantity, warn: (row) => (row.meta.lengthUnknown && !row.meta.overridden.quantity ? 'No length is set on any of these cables, so one metre each is assumed. Set lengths in the cable schedule, or type the length to buy here.' : null), hint: (row) => (row.meta.overridden.quantity ? `You typed this. The drawing needs ${row.meta.derived.quantity}. Clear the cell to go back to that.` : 'Counted from the drawing. Type over it to order more, or to round up to a pack.') },
		{ key: 'supplier', header: 'Supplier', width: 120, render: (row) => row.supplier, sortValue: (row) => row.supplier, edit: (row) => ({
				value: row.supplier,
				combo: { groups: [{ heading: 'Yours', items: savedSuppliers.values, removable: true }], onSave: savedSuppliers.add, onForget: savedSuppliers.forget },
				set: (text) => {
					if (text.trim()) savedSuppliers.add(text);
					setWord(row, 'supplier', text);
				}
			}), overridden: (row) => row.meta.overridden.supplier, hint: () => 'Who you buy this from. Sort by this column for a purchase order per supplier.' },
		{ key: 'sku', header: 'SKU / part no', width: 110, render: (row) => row.sku, sortValue: (row) => row.sku, edit: (row) => ({ value: row.sku, set: (text) => setWord(row, 'sku', text) }), overridden: (row) => row.meta.overridden.sku },
		{ key: 'unitCost', header: `Unit cost (${symbol})`, width: 96, align: 'right', render: (row) => minorToText(row.unitCostMinor), sortValue: (row) => row.unitCostMinor ?? -1, edit: (row) => ({ value: minorToText(row.unitCostMinor), set: (text) => setPrice(row, 'costMinor', text) }), overridden: (row) => row.meta.overridden.cost, hint: (row) => priceHint(row, 'cost') },
		{ key: 'unitPrice', header: `Unit price (${symbol})`, width: 96, align: 'right', render: (row) => minorToText(row.unitSellMinor), sortValue: (row) => row.unitSellMinor ?? -1, edit: (row) => ({ value: minorToText(row.unitSellMinor), set: (text) => setPrice(row, 'sellMinor', text) }), overridden: (row) => row.meta.overridden.sell, muted: (row) => row.meta.sellSource === 'estimate', hint: (row) => priceHint(row, 'sell'), warn: (row) => (row.meta.staleCurrency ? priceHint(row, 'sell') : null) },
		{ key: 'lineCost', header: `Line cost (${symbol})`, width: 96, align: 'right', render: (row) => minorToText(row.lineCostMinor), sortValue: (row) => row.lineCostMinor ?? -1 },
		{ key: 'linePrice', header: `Line price (${symbol})`, width: 96, align: 'right', render: (row) => minorToText(row.lineSellMinor), sortValue: (row) => row.lineSellMinor ?? -1 },
		{ key: 'margin', header: 'Margin', width: 70, align: 'right', render: (row) => (row.marginPct === null ? '' : `${Math.round(row.marginPct)}%`), sortValue: (row) => row.marginPct ?? -1, warn: (row) => (row.marginPct !== null && row.marginPct < 0 ? 'Priced below cost.' : null) },
		{ key: 'include', header: 'Include', width: 64, render: (row) => (row.excluded ? 'No' : 'Yes'), sortValue: (row) => (row.excluded ? 0 : 1), edit: (row) => ({ value: row.excluded ? 'No' : 'Yes', choices: ['Yes', 'No'], set: (text) => patchLine(row, { excluded: text === 'No' ? true : null }) }) },
		{ key: 'notes', header: 'Notes', width: 220, render: (row) => row.notes, edit: (row) => ({ value: row.notes, set: (text) => setWord(row, 'notes', text) }), hint: () => 'Anything worth saying about buying this. Left out of a client export.' }
	];

	const shownMaterials = React.useMemo(() => {
		const query = search.trim().toLowerCase();
		return rows.filter((row) => {
			if (materialFacets.has('unpriced') && (row.unitSellMinor !== null || row.excluded)) return false;
			if (materialFacets.has('estimated') && row.meta.sellSource !== 'estimate') return false;
			if (materialFacets.has('edited') && !Object.values(row.meta.overridden).some(Boolean) && !row.excluded) return false;
			if (materialFacets.has('excluded') && !row.excluded) return false;
			if (query) return [row.categoryLabel, row.description, row.brand, row.spec, row.supplier, row.sku, row.notes].join(' ').toLowerCase().includes(query);
			return true;
		});
	}, [rows, materialFacets, search]);
	const facetCounts = React.useMemo(
		() => ({
			unpriced: rows.filter((row) => row.unitSellMinor === null && !row.excluded).length,
			estimated: rows.filter((row) => row.meta.sellSource === 'estimate').length,
			edited: rows.filter((row) => Object.values(row.meta.overridden).some(Boolean) || row.excluded).length,
			excluded: rows.filter((row) => row.excluded).length
		}),
		[rows]
	);
	const totals = React.useMemo(() => totalsOf(rows, rules.taxPct), [rows, rules.taxPct]);
	const lock = React.useMemo(() => lockSummary(rows), [rows]);
	const unsaved = React.useMemo(() => rows.filter(hasUnsavedPrice), [rows]);
	const tickedRows = rows.filter((row) => ticked.has(row.key));
	const tickedToSave = tickedRows.filter(hasUnsavedPrice);

	const lockRows = (lines: MaterialRow[]) => {
		apply((current) => lockLines(current, lines, currency, new Date().toISOString()));
		onNotice(lines.length === rows.length ? 'Prices locked. Price book changes will no longer move this bill of materials.' : plural(lines.length, '{count} line locked at today’s prices', '{count} lines locked at today’s prices'));
	};
	const saveToBook = (lines: MaterialRow[]) => {
		const entries: PriceBookEntry[] = lines.map((row) => ({
			id: row.meta.priceKey,
			label: [row.description, row.spec].filter(Boolean).join(' · '),
			currency,
			unit: row.unit === 'ft' ? 'ft' : row.unit === 'm' ? 'm' : 'each',
			...(row.unitCostMinor !== null && row.meta.costSource !== null ? { cost: row.unitCostMinor / 100 } : {}),
			...(row.unitSellMinor !== null && (row.meta.sellSource === 'typed' || row.meta.sellSource === 'book') ? { price: row.unitSellMinor / 100 } : {}),
			...(row.supplier ? { supplier: row.supplier } : {}),
			...(row.sku ? { sku: row.sku } : {})
		}));
		savePriceBookEntries(entries)
			.then(() => {
				apply((current) => lines.reduce((next, row) => setMaterialOverride(next, row.key, AFTER_SAVING_TO_BOOK), current));
				setTicked(new Set());
				onNotice(plural(lines.length, 'Saved {count} price to your price book', 'Saved {count} prices to your price book'));
			})
			.catch((cause: Error) => onNotice(cause.message));
	};
	const moneyText = (minor: number): string => `${symbol}${(minor / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

	// Which row follows the canvas -----------------------------------------------------------
	const selectedCableKey = selectedWire ?? null;
	const selectedProtectionKey = (selectedNode ? (protection.find((row) => row.key === focusedProtection && row.nodeId === selectedNode) ?? protection.find((row) => row.nodeId === selectedNode))?.key : null) ?? focusedProtection;
	const selectedMaterialKey = rows.find((row) => (selectedNode && row.meta.sourceNodeIds.includes(selectedNode)) || (selectedWire && row.meta.sourceWireIds.includes(selectedWire)))?.key ?? null;

	const isMaterials = tab === 'materials';
	const tabs: { id: ScheduleTab; label: string; count: number }[] = [
		{ id: 'cables', label: 'Cables', count: schedules.cables.length },
		{ id: 'protection', label: 'Protection & isolation', count: protection.length }
	];

	return (
		<section aria-label={isMaterials ? 'Bill of materials' : 'Cable and protection schedules'} style={{ height }} className="border-border bg-card relative flex shrink-0 flex-col border-t">
			<div role="separator" aria-orientation="horizontal" aria-label={isMaterials ? 'Drag to resize the bill of materials' : 'Drag to resize the schedules panel'} onPointerDown={startResize} className="hover:bg-primary absolute inset-x-0 -top-1 z-30 h-2 cursor-row-resize touch-none" />
			<div className="border-border flex flex-wrap items-center gap-2 border-b px-3 py-1.5">
				<h2 className="text-xs font-semibold">{isMaterials ? 'Bill of materials' : 'Schedules'}</h2>
				{isMaterials ? null : (
					<div role="tablist" aria-label="Schedules" className="flex gap-1">
						{tabs.map((item) => (
							<button
								key={item.id}
								type="button"
								role="tab"
								aria-selected={tab === item.id}
								onClick={() => onTab(item.id)}
								className={cn('h-7 rounded-md px-2 text-xs', tab === item.id ? 'bg-secondary font-medium' : 'text-muted-foreground hover:bg-muted')}
							>
								{item.label}
								<span className="ml-1 opacity-70">{item.count}</span>
							</button>
						))}
					</div>
				)}
				<input
					aria-label="Search"
					placeholder={tab === 'cables' ? 'Search cables…' : tab === 'protection' ? 'Search devices…' : 'Search materials…'}
					className={cn(inputClass, 'h-7 w-40 text-xs')}
					value={search}
					onChange={(event) => setSearch(event.target.value)}
				/>
				{tab === 'cables' ? <FacetChips facets={CABLE_FACETS} active={cableFacets} onToggle={(id) => toggleIn(setCableFacets, id)} /> : null}
				{tab === 'materials' ? <FacetChips facets={MATERIAL_FACETS} active={materialFacets} onToggle={(id) => toggleIn(setMaterialFacets, id)} counts={facetCounts} /> : null}
				{tab === 'cables' && onlyCables ? (
					<button type="button" onClick={() => setOnlyCables(null)} className="border-primary text-primary h-7 rounded-md border px-2 text-xs">
						Protected by {onlyCables.label} ✕
					</button>
				) : null}
				<div className="ml-auto flex items-center gap-2">
					{tab !== 'protection' ? (
						<label className="text-muted-foreground flex items-center gap-1 text-xs" title={`Read the Segment and Run columns in ${units.imperial ? 'in or ft' : 'cm or m'}`}>
							Length
							<select
								className={cn(inputClass, 'h-7 w-16 px-1 text-xs')}
								value={units.lengthUnit}
								onChange={(event) => {
									const next = event.target.value as ScheduleUnits['lengthUnit'];
									setLengthUnit(next);
									writeStored(LENGTH_UNIT_KEY, next);
								}}
							>
								{(units.imperial ? (['inch', 'feet'] as const) : (['cm', 'm'] as const)).map((unit) => (
									<option key={unit} value={unit}>
										{unit === 'inch' ? 'in' : unit === 'feet' ? 'ft' : unit}
									</option>
								))}
							</select>
						</label>
					) : null}
					<Button className="h-7 px-2 text-xs" onClick={() => onExport(isMaterials ? ['materials'] : ['cables', 'protection'])}>
						Export CSV
					</Button>
					<Button variant="ghost" className="h-7 px-2 text-xs" aria-label={isMaterials ? 'Close bill of materials' : 'Close schedules'} onClick={onClose}>
						✕
					</Button>
				</div>
			</div>

			{tab === 'materials' && lock ? (
				<div className="border-border flex flex-wrap items-center gap-3 border-b bg-amber-50 px-3 py-1.5 text-xs dark:bg-amber-950/30">
					<span className="font-medium">Prices locked {formatDate(lock.at)}</span>
					{lock.changed.length > 0 ? <span>{plural(lock.changed.length, '{count} has changed in your price book since', '{count} have changed in your price book since')}</span> : <span className="text-muted-foreground">Nothing has changed since it was locked</span>}
					{lock.added.length > 0 ? <span>{plural(lock.added.length, '{count} line added since, priced live', '{count} lines added since, priced live')}</span> : null}
					<div className="ml-auto flex gap-1">
						{lock.added.length > 0 ? (
							<Button className="h-7 px-2 text-xs" onClick={() => lockRows(lock.added)}>
								{plural(lock.added.length, 'Lock it', 'Lock the {count} new lines')}
							</Button>
						) : null}
						{lock.changed.length > 0 ? (
							<Button className="h-7 px-2 text-xs" onClick={() => lockRows(rows.filter((row) => row.meta.lock))}>
								Update to today’s prices
							</Button>
						) : null}
						<Button
							variant="ghost"
							className="h-7 px-2 text-xs"
							onClick={() => {
								apply((current) => unlockLines(current, rows));
								onNotice('Prices unlocked. This bill of materials follows your price book again.');
							}}
						>
							Unlock
						</Button>
					</div>
				</div>
			) : null}

			{tab === 'cables' ? (
				<ScheduleTable
					label="Cable schedule"
					rows={shownCables}
					columns={cableColumns}
					selectedKey={selectedCableKey}
					onRowClick={(row) => {
						onLocate([], [row.key]);
					}}
					emptyTitle={schedules.cables.length === 0 ? 'No cables in this diagram yet' : 'No cables match these filters'}
					emptyHint={schedules.cables.length === 0 ? 'Connect two components and they will appear here.' : 'Try clearing a filter.'}
				/>
			) : null}
			{tab === 'protection' ? (
				<ScheduleTable
					label="Protection and isolation schedule"
					rows={shownProtection}
					columns={protectionColumns}
					selectedKey={selectedProtectionKey}
					onRowClick={(row) => {
						setFocusedProtection(row.key);
						onLocate([row.nodeId], []);
					}}
					emptyTitle={protection.length === 0 ? 'No protection or isolation devices' : 'No devices match this search'}
					emptyHint={protection.length === 0 ? 'Fuses, breakers, RCDs and battery switches appear here once placed.' : 'Try clearing the search.'}
				/>
			) : null}
			{tab === 'materials' ? (
				<>
					<ScheduleTable
						label="Bill of materials"
						rows={shownMaterials}
						columns={materialColumns}
						selectedKey={selectedMaterialKey}
						onRowClick={(row) => onLocate(row.meta.sourceNodeIds, row.meta.sourceNodeIds.length === 0 ? row.meta.sourceWireIds : [])}
						isDimmed={(row) => row.excluded}
						selection={{
							selected: ticked,
							onToggle: (key) => toggleIn(setTicked, key),
							onToggleAll: (on) => setTicked((current) => {
								const next = new Set(current);
								for (const row of shownMaterials) {
									if (on) next.add(row.key);
									else next.delete(row.key);
								}
								return next;
							})
						}}
						emptyTitle={rows.length === 0 ? 'Nothing to buy yet' : 'No materials match these filters'}
						emptyHint={rows.length === 0 ? 'Place components and connect them, and every part, fuse, cable and terminal appears here.' : 'Try clearing a filter.'}
					/>
					{tickedRows.length > 0 ? (
						<div className="border-border flex flex-wrap items-center gap-2 border-t px-3 py-1.5 text-xs">
							<span className="font-medium">{tickedRows.length} selected</span>
							<Button className="h-7 px-2 text-xs" onClick={() => apply((current) => tickedRows.reduce((next, row) => setMaterialOverride(next, row.key, { excluded: null }), current))}>
								Include
							</Button>
							<Button className="h-7 px-2 text-xs" onClick={() => apply((current) => tickedRows.reduce((next, row) => setMaterialOverride(next, row.key, { excluded: true }), current))}>
								Exclude
							</Button>
							<Button className="h-7 px-2 text-xs" disabled={tickedToSave.length === 0} title={tickedToSave.length === 0 ? 'Nothing here to add: these lines are estimates, or your price book already says this.' : undefined} onClick={() => saveToBook(tickedToSave)}>
								{tickedToSave.length > 0 ? plural(tickedToSave.length, 'Save {count} price to price book', 'Save {count} prices to price book') : 'Save to price book'}
							</Button>
							<Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => setTicked(new Set())}>
								Clear selection
							</Button>
						</div>
					) : null}
					<div className="border-border flex flex-wrap items-center gap-4 border-t px-3 py-1.5 text-xs">
						<span>
							<span className="text-muted-foreground">Cost </span>
							<strong>{moneyText(totals.costMinor)}</strong> <span className="text-muted-foreground">({totals.costed} of {totals.included} lines)</span>
						</span>
						<span>
							<span className="text-muted-foreground">Price </span>
							<strong>{moneyText(totals.sellMinor)}</strong>
							{totals.estimated > 0 ? <span className="text-muted-foreground"> ({totals.estimated} estimated)</span> : null}
						</span>
						<span>
							<span className="text-muted-foreground">Margin </span>
							{totals.marginPct === null ? <span className="text-muted-foreground">needs cost and price</span> : <strong>{`${Math.round(totals.marginPct)}%`}</strong>}
						</span>
						{totals.taxPct !== null && totals.sellIncTaxMinor !== null ? (
							<span>
								<span className="text-muted-foreground">{`Inc. ${totals.taxPct}% tax `}</span>
								<strong>{moneyText(totals.sellIncTaxMinor)}</strong>
								{totals.taxMinor !== null ? <span className="text-muted-foreground">{` (${moneyText(totals.taxMinor)} tax)`}</span> : null}
							</span>
						) : null}
						{totals.unpriced > 0 ? <span className="text-destructive">{totals.unpriced} unpriced</span> : null}
						<div className="ml-auto flex items-center gap-2">
							{unsaved.length > 0 ? (
								<>
									<span className="text-muted-foreground">{plural(unsaved.length, '{count} typed price is not in your price book', '{count} typed prices are not in your price book')}</span>
									<Button className="h-7 px-2 text-xs" onClick={() => saveToBook(unsaved)}>
										{plural(unsaved.length, 'Add it to price book', 'Add all to price book')}
									</Button>
								</>
							) : null}
							{!lock && rows.length > 0 ? (
								<Button className="h-7 px-2 text-xs" title="Keep every price on this bill of materials as it is today. Changes to your price book or Wireframed’s estimates will no longer move it: for a quote that has gone out." onClick={() => lockRows(rows)}>
									Lock prices
								</Button>
							) : null}
						</div>
					</div>
				</>
			) : null}
		</section>
	);
}
