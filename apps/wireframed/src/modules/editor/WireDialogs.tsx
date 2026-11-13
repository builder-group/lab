import React from 'react';
import { cn } from '@/lib';
import { Button, inputClass } from '@/components/ui';
import { loadComponentLibrary, loadedComponentLibrary, type PaletteEntry } from '@/modules/catalog';
import { replaceComponent, spliceIntoWire, spliceOptions, type DiagramDoc, type LengthUnit, type Point, type SpliceOption, type SpliceTab } from '@/modules/diagram';
import { describeNode, pairedDcRun, acPeerRuns, pvPeerRuns, traceCircuits, updateWireInRun, wireType, type CircuitRun } from '@/modules/engine';
import { useDiagramDefaults } from '@/modules/settings';
import type { DiagramEditor } from './useDiagramEditor';

function useModal(): React.RefObject<HTMLDialogElement | null> {
	const ref = React.useRef<HTMLDialogElement>(null);
	React.useEffect(() => {
		ref.current?.showModal();
	}, []);
	return ref;
}

const TABS: { id: SpliceTab; label: string }[] = [
	{ id: 'fuse', label: 'Fuses & Breakers' },
	{ id: 'switch', label: 'Switches & Isolators' },
	{ id: 'connector', label: 'Connectors' }
];

/** "Insert into wire": pick a part, and the wire is split around it where it was tapped. */
/** Swaps a placeholder connector for the real thing, keeping its wires. */
export function ConnectorDialog(props: { editor: DiagramEditor; palette: PaletteEntry[]; nodeId: string; onNotice: (message: string) => void; onClose: () => void }) {
	const { editor, palette, nodeId, onNotice, onClose } = props;
	const ref = useModal();
	const node = editor.doc.nodes.find((candidate) => candidate.id === nodeId);
	const conductor = node?.ports.find((port) => port.type !== 'OPEN')?.type;
	const options = spliceOptions(palette, conductor).connector.filter((option) => option.paletteId !== node?.componentId || option.dataOverrides);
	const pick = (option: SpliceOption): void => {
		const entry = palette.find((candidate) => candidate.id === option.paletteId);
		if (!entry) return;
		const result = replaceComponent(editor.getDoc(), nodeId, entry);
		if (!result) return;
		const lost = result.orphanedWireIds.length;
		if (lost > 0) onNotice(`${lost} ${lost === 1 ? 'wire' : 'wires'} disconnected. ${result.newLabel} has fewer matching terminals.`);
		const { width, height, ...data } = option.dataOverrides ?? {};
		editor.apply(() => ({
			...result.doc,
			nodes: result.doc.nodes.map((candidate) =>
				candidate.id === nodeId ? { ...candidate, ...(typeof width === 'number' ? { width } : {}), ...(typeof height === 'number' ? { height } : {}), data: { ...candidate.data, ...data } } : candidate
			)
		}));
		onClose();
	};
	return (
		<dialog ref={ref} className="bg-card text-foreground m-auto w-[28rem] max-w-[95vw] rounded-lg p-5 shadow-xl backdrop:bg-black/40" onClose={onClose}>
			<h2 className="text-base font-semibold">Choose a connector</h2>
			<p className="text-muted-foreground mt-1 text-sm">Replace the placeholder with the connector you're actually using. Wires on the placeholder are remapped automatically.</p>
			<ul className="mt-3 max-h-72 overflow-y-auto">
				{options.map((option) => (
					<li key={option.key}>
						<button type="button" className="hover:bg-muted w-full rounded px-2 py-1.5 text-left text-sm" onClick={() => pick(option)}>
							{option.label}
							{option.description ? <span className="text-muted-foreground block text-xs">{option.description}</span> : null}
						</button>
					</li>
				))}
				{options.length === 0 ? <li className="text-muted-foreground px-2 py-3 text-sm">No compatible connectors for this wire type.</li> : null}
			</ul>
			<div className="mt-3 flex justify-end">
				<Button onClick={onClose}>Cancel</Button>
			</div>
		</dialog>
	);
}

export function SpliceDialog(props: { editor: DiagramEditor; palette: PaletteEntry[]; wireId: string; point: Point; onNotice: (message: string) => void; onClose: () => void }) {
	const { editor, palette, wireId, point, onNotice, onClose } = props;
	const ref = useModal();
	const { doc, apply, setSelection } = editor;
	const conductor = React.useMemo(() => {
		try {
			return wireType(doc, wireId) ?? undefined;
		} catch {
			return undefined;
		}
	}, [doc, wireId]);
	const options = React.useMemo(() => spliceOptions(palette, conductor), [conductor, palette]);
	const [tab, setTab] = React.useState<SpliceTab>(() => TABS.find(({ id }) => options[id].length > 0)?.id ?? 'fuse');
	const [search, setSearch] = React.useState('');
	const query = search.trim().toLowerCase();
	const shown = options[tab].filter((option) => !query || option.label.toLowerCase().includes(query) || (option.brand ?? '').toLowerCase().includes(query));

	const pick = async (option: SpliceOption): Promise<void> => {
		const entry = palette.find((candidate) => candidate.id === option.paletteId);
		if (!entry) return;
		// Sizing a fuse can settle on another model, so its range has to be to hand first.
		const componentId = entry.baseComponentId ?? entry.id;
		if (entry.hasModels && !loadedComponentLibrary(componentId)) await loadComponentLibrary(componentId).catch(() => null);
		const result = spliceIntoWire(editor.getDoc(), wireId, entry, point, option.dataOverrides);
		if (!result.ok) {
			onNotice(result.reason);
			return;
		}
		apply(() => result.doc);
		setSelection({ nodeIds: [result.nodeId], wireIds: [] });
		if (result.droppedWires > 0) onNotice(`${result.droppedWires} ${result.droppedWires === 1 ? 'wire' : 'wires'} disconnected. ${entry.label} has fewer matching terminals.`);
		onClose();
	};

	return (
		<dialog ref={ref} className="bg-card text-foreground m-auto w-[32rem] max-w-[95vw] rounded-lg p-5 shadow-xl backdrop:bg-black/40" onClose={onClose}>
			<h2 className="text-base font-semibold">Insert into wire</h2>
			<p className="text-muted-foreground mt-1 text-sm">Pick a component to splice into this wire. The wire is split at the point you tapped and reconnected to the new component.</p>
			<div className="mt-3 flex gap-1" role="tablist">
				{TABS.map(({ id, label }) => (
					<Button key={id} role="tab" aria-selected={tab === id} variant={tab === id ? 'primary' : 'secondary'} onClick={() => setTab(id)}>
						{label}
					</Button>
				))}
			</div>
			<input aria-label="Search parts" className={cn(inputClass, 'mt-3')} placeholder="Search…" value={search} onChange={(event) => setSearch(event.target.value)} />
			<ul className="mt-2 max-h-72 overflow-y-auto">
				{shown.map((option) => (
					<li key={option.key}>
						<button type="button" className="hover:bg-muted w-full rounded px-2 py-1.5 text-left text-sm" onClick={() => void pick(option)}>
							{option.label}
							{option.description ? <span className="text-muted-foreground block text-xs">{option.description}</span> : null}
						</button>
					</li>
				))}
				{shown.length === 0 ? <li className="text-muted-foreground px-2 py-3 text-sm">No compatible components for this wire type.</li> : null}
			</ul>
			<div className="mt-3 flex justify-end">
				<Button onClick={onClose}>Cancel</Button>
			</div>
		</dialog>
	);
}

type RunCategory = 'battery' | 'solar' | 'inverter' | 'charger' | 'dc-loads' | 'ac' | 'ground' | 'other';

const CATEGORIES: { id: RunCategory; label: string; description: string; canDismiss: boolean }[] = [
	{ id: 'battery', label: 'Battery', description: 'Battery to busbar / distribution', canDismiss: false },
	{ id: 'solar', label: 'Solar', description: 'Panels to charge controller & bus', canDismiss: false },
	{ id: 'inverter', label: 'Inverter', description: 'Inverter / charger to busbar', canDismiss: false },
	{ id: 'charger', label: 'Chargers', description: 'DC-DC & AC-DC chargers to busbar', canDismiss: false },
	{ id: 'dc-loads', label: 'DC Loads', description: 'Appliance circuits, typically sharing a common size (e.g. 2.5mm²)', canDismiss: true },
	{ id: 'ac', label: 'AC Circuits', description: 'Mains wiring, often a uniform size per circuit (e.g. 2.5mm²)', canDismiss: true },
	{ id: 'ground', label: 'Ground / Chassis', description: 'Ground and chassis bonding', canDismiss: true },
	{ id: 'other', label: 'Other Runs', description: 'Remaining cable runs', canDismiss: true }
];

interface RunRow {
	run: CircuitRun;
	category: RunCategory;
	length: number | undefined;
	unit: LengthUnit;
	wireIds: string[];
	merged: string | null;
}

function categoryOf(doc: DiagramDoc, run: CircuitRun): RunCategory {
	if (run.circuitKind === 'GND') return 'ground';
	if (run.circuitKind === 'AC') return 'ac';
	const ends = [run.sourceNodeId, run.loadNodeId].flatMap((id) => {
		const node = doc.nodes.find((candidate) => candidate.id === id);
		return node ? [describeNode(node)] : [];
	});
	if (ends.some((end) => end.isBattery)) return 'battery';
	if (ends.some((end) => end.isSolarPanel || end['isChargeController'])) return 'solar';
	if (ends.some((end) => end.isInverter || end['isInverterCharger'])) return 'inverter';
	if (ends.some((end) => end['isAnyCharger'])) return 'charger';
	if (ends.some((end) => end['isDCLoad'])) return 'dc-loads';
	return 'other';
}

function runRows(doc: DiagramDoc, fallback: LengthUnit): RunRow[] {
	const runs = traceCircuits(doc).filter((run) => !(run as CircuitRun & { isDirect?: boolean }).isDirect);
	const wire = (id: string) => doc.wires.find((candidate) => candidate.id === id);
	const merged = new Set<string>();
	const rows: RunRow[] = [];
	for (const run of runs) {
		if (merged.has(run.id)) continue;
		let wireIds = [...run.wireIds];
		let label: string | null = null;
		if (run.circuitKind === 'AC') {
			const peers = acPeerRuns(doc, run, runs);
			if (peers.length > 0) {
				wireIds = [...wireIds, ...peers.flatMap((peer) => peer.wireIds)];
				const count = 1 + peers.length;
				label = `${count} conductors (${count >= 3 ? 'L · N · PE' : count === 2 ? 'L · N' : 'AC'})`;
				for (const peer of peers) merged.add(peer.id);
			}
		} else if (run.circuitKind === 'PV') {
			const peers = pvPeerRuns(doc, run, runs);
			if (peers.length > 0) {
				wireIds = [...wireIds, ...peers.flatMap((peer) => peer.wireIds)];
				label = `${1 + peers.length} conductors (PV+ · PV−)`;
				for (const peer of peers) merged.add(peer.id);
			} else {
				label = 'PV conductor';
			}
		} else if (run.circuitKind === 'DC+') {
			const paired = pairedDcRun(doc, run, runs);
			if (paired) {
				wireIds = [...wireIds, ...paired.wireIds];
				label = '2 conductors (DC+ · DC−)';
			}
		}
		const withLength = wireIds.map(wire).find((candidate) => candidate?.circuitRunLength !== undefined && candidate.circuitRunLength > 0);
		const withSegment = run.wireIds.map(wire).find((candidate) => candidate?.wireLength !== undefined && candidate.wireLength > 0);
		const length = withLength?.circuitRunLength ?? withSegment?.wireLength;
		const unit = withLength?.circuitRunLengthUnit ?? withLength?.wireLengthUnit ?? withSegment?.wireLengthUnit ?? fallback;
		const isDismissed = run.wireIds.some((id) => wire(id)?.sizingDismissed);
		if (!isDismissed) rows.push({ run, category: categoryOf(doc, run), length, unit, wireIds, merged: label });
	}
	const seenPv = new Set<string>();
	return rows.filter((row) => {
		if (row.run.circuitKind === 'DC-') return false;
		if (row.run.circuitKind !== 'PV') return true;
		const key = [row.run.sourceNodeId, row.run.loadNodeId].sort().join('|');
		if (seenPv.has(key)) return false;
		seenPv.add(key);
		return true;
	});
}

const METRIC_UNITS: LengthUnit[] = ['cm', 'm', 'inch', 'feet'];
const IMPERIAL_UNITS: LengthUnit[] = ['feet', 'inch', 'm', 'cm'];
const UNIT_NAMES: Record<LengthUnit, string> = { cm: 'cm', m: 'm', inch: 'in', feet: 'ft' };

function RunLengthRow(props: { row: RunRow; units: LengthUnit[]; canDismiss: boolean; onSet: (row: RunRow, length: number, unit: LengthUnit) => void; onDismiss: (row: RunRow) => void }) {
	const { row, units, canDismiss, onSet, onDismiss } = props;
	const [draft, setDraft] = React.useState(row.length?.toString() ?? '');
	const [unit, setUnit] = React.useState(row.unit);
	const commit = (value: string, chosen: LengthUnit): void => {
		const length = Number(value);
		if (Number.isFinite(length) && length > 0) onSet(row, length, chosen);
	};
	return (
		<li className="flex items-center gap-2 py-1 text-sm" data-run-row={row.run.id}>
			<div className="min-w-0 flex-1">
				<p className="truncate" title={row.run.description}>
					{row.run.description}
				</p>
				{row.merged || row.run.wireIds.length > 1 ? (
					<p className="text-muted-foreground text-xs">
						{row.merged}
						{row.merged && row.run.wireIds.length > 1 ? ' · ' : ''}
						{row.run.wireIds.length > 1 ? `${row.run.wireIds.length} cables end to end` : ''}
					</p>
				) : null}
			</div>
			<input
				aria-label={`Length of ${row.run.description}`}
				type="number"
				min={0}
				step="any"
				className={cn(inputClass, 'w-20')}
				placeholder="length"
				value={draft}
				onChange={(event) => setDraft(event.target.value)}
				onBlur={() => commit(draft, unit)}
				onKeyDown={(event) => {
					if (event.key === 'Enter') event.currentTarget.blur();
				}}
			/>
			<select
				aria-label={`Unit of ${row.run.description}`}
				className={cn(inputClass, 'w-16')}
				value={unit}
				onChange={(event) => {
					const next = event.target.value as LengthUnit;
					setUnit(next);
					commit(draft, next);
				}}
			>
				{units.map((candidate) => (
					<option key={candidate} value={candidate}>
						{UNIT_NAMES[candidate]}
					</option>
				))}
			</select>
			{canDismiss ? (
				<button type="button" aria-label="Dismiss this run" title="Dismiss this run" className="text-muted-foreground hover:text-destructive px-1" onClick={() => onDismiss(row)}>
					×
				</button>
			) : null}
		</li>
	);
}

/** Set Cable Run Lengths: every run in one place, grouped by what it does. */
export function RunLengthsDialog(props: { editor: DiagramEditor; onClose: () => void }) {
	const { editor, onClose } = props;
	const ref = useModal();
	const { doc, apply } = editor;
	const { unitSystem } = useDiagramDefaults();
	const fallback: LengthUnit = unitSystem === 'imperial' ? 'feet' : 'm';
	const units = unitSystem === 'imperial' ? IMPERIAL_UNITS : METRIC_UNITS;
	const rows = React.useMemo(() => (doc.wires.length > 0 ? runRows(doc, fallback) : []), [doc, fallback]);
	const sized = rows.filter((row) => row.length !== undefined && row.length > 0).length;
	const [openGroups, setOpenGroups] = React.useState<Set<RunCategory>>(() => new Set(CATEGORIES.filter((category) => !category.canDismiss).map((category) => category.id)));

	const setLength = (row: RunRow, length: number, unit: LengthUnit): void => {
		apply((current) => row.wireIds.reduce((next, id) => updateWireInRun(next, id, { circuitRunLength: length, circuitRunLengthUnit: unit }), current));
	};
	const dismiss = (wireIds: string[]): void => {
		const ids = new Set(wireIds);
		apply((current) => ({ ...current, wires: current.wires.map((wire) => (ids.has(wire.id) ? { ...wire, sizingDismissed: true } : wire)) }));
	};

	return (
		<dialog ref={ref} className="bg-card text-foreground m-auto w-[40rem] max-w-[95vw] rounded-lg p-5 shadow-xl backdrop:bg-black/40" onClose={onClose}>
			<h2 className="text-base font-semibold">Set Cable Run Lengths</h2>
			<p className="text-muted-foreground mt-1 text-sm">
				Set cable run lengths for voltage drop calculations. {sized} of {rows.length} runs sized.
			</p>
			<p className="text-muted-foreground mt-1 text-xs">One-way distance from source to load, for the whole path, including every cable in it.</p>
			<div className="mt-3 max-h-[60vh] space-y-2 overflow-y-auto">
				{rows.length === 0 ? (
					<div className="text-muted-foreground py-6 text-center text-sm">
						<p>No cable runs detected in your diagram.</p>
						<p>Add components and connect them with wires first.</p>
					</div>
				) : null}
				{CATEGORIES.map((category) => {
					const inGroup = rows.filter((row) => row.category === category.id);
					if (inGroup.length === 0) return null;
					const isOpen = openGroups.has(category.id);
					return (
						<section key={category.id} className="border-border rounded border p-2" data-run-group={category.id}>
							<div className="flex items-center justify-between">
								<button
									type="button"
									aria-expanded={isOpen}
									className="text-left text-sm font-medium"
									onClick={() =>
										setOpenGroups((current) => {
											const next = new Set(current);
											if (next.has(category.id)) next.delete(category.id);
											else next.add(category.id);
											return next;
										})
									}
								>
									{isOpen ? '▾' : '▸'} {category.label} <span className="text-muted-foreground text-xs">({inGroup.length})</span>
								</button>
								{category.canDismiss ? (
									<button type="button" className="text-muted-foreground text-xs hover:underline" onClick={() => dismiss(inGroup.flatMap((row) => row.wireIds))}>
										Dismiss all
									</button>
								) : null}
							</div>
							<p className="text-muted-foreground text-xs">{category.description}</p>
							{isOpen ? (
								<ul className="mt-1">
									{inGroup.map((row) => (
										<RunLengthRow key={row.run.id} row={row} units={units} canDismiss={category.canDismiss} onSet={setLength} onDismiss={(target) => dismiss(target.wireIds)} />
									))}
								</ul>
							) : null}
						</section>
					);
				})}
			</div>
			<div className="mt-4 flex justify-end">
				<Button variant="primary" onClick={onClose}>
					Done
				</Button>
			</div>
		</dialog>
	);
}

