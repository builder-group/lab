import React from 'react';
import { cn } from '@/lib';
import { Button, CommitInput, Field, inputClass } from '@/components/ui';
import { StandardReferenceDialog } from '@/modules/calculators/pages/StandardReferenceDialog';
import type { PortTermination } from '@/modules/catalog';
import { connectorLabel, terminationOf } from '@/modules/exports/schedules';
import {
	bundleRefusal,
	bendCount,
	bundleOffer,
	bundleParallelWires,
	bundleSizeText,
	bundlesOf,
	clearWireBends,
	conductorInfo,
	conductorMenu,
	findPort,
	MAX_PARALLEL,
	parallelCountOf,
	parallelMembers,
	parallelWires,
	removeFromBundle,
	removeItems,
	resetWireRoute,
	setBundleTieSpacing,
	setParallelCount,
	unbundle,
	updateBundleSpec,
	updateNode,
	wireColour,
	wireLabelSize,
	connectorChoices,
	wireRules,
	wireThickness,
	type Bundle,
	type BundleOffer,
	type DiagramDoc,
	type DiagramNode,
	type DiagramWire,
	type LengthUnit
} from '@/modules/diagram';
import {
	bundleWires,
	convertLength,
	awgToMm2,
	formatWireSize,
	hasOwnLength,
	isMirroredLength,
	lengthInMetres,
	runContaining,
	runSiblings,
	setSegmentLength,
	shouldAutoSizeWire,
	sizeWire,
	updateWireInRun,
	type CableSizing,
	type WirePatch
} from '@/modules/engine';
import { tables } from '@/modules/electrical';
import { unitSwitchDefaults, unitSwitchOffers, updateDiagramDefaults, useDiagramDefaults } from '@/modules/settings';
import type { EditorDialog } from './commands';
import type { DiagramEditor } from './useDiagramEditor';
import { useViewSettings } from './viewSettings';
import { EMPTY_SELECTION } from './selection';

const { labelSizeMin: LABEL_MIN, labelSizeMax: LABEL_MAX } = wireRules.drawing;
const WIRE_WIDTH_MIN = 1;
const WIRE_WIDTH_MAX = 8;
const METRIC_UNITS: LengthUnit[] = ['cm', 'm', 'inch', 'feet'];
const IMPERIAL_UNITS: LengthUnit[] = ['feet', 'inch', 'm', 'cm'];
const UNIT_NAMES: Record<LengthUnit, string> = { cm: 'cm', m: 'm', inch: 'in', feet: 'ft' };
const VOLTAGE_DROPS = [
	{ value: 3, label: '3% (critical / lighting)' },
	{ value: 5, label: '5% (general circuits)' },
	{ value: 10, label: '10% (non-critical / ABYC relaxed)' }
];
const TEMP_RATINGS = [
	{ value: 60, label: '60 °C (PVC, general purpose)' },
	{ value: 75, label: '75 °C (thermoplastic)' },
	{ value: 90, label: '90 °C (XLPE / marine tinned)' },
	{ value: 105, label: '105 °C (high-temp marine)' }
];
const AMBIENTS = [
	{ value: 25, label: '25 °C' },
	{ value: 30, label: '30 °C (reference)' },
	{ value: 35, label: '35 °C' },
	{ value: 40, label: '40 °C' },
	{ value: 45, label: '45 °C' },
	{ value: 50, label: '50 °C (engine bay)' },
	{ value: 55, label: '55 °C' },
	{ value: 60, label: '60 °C' }
];
const GROUPED = [2, 3, 4, 5, 6, 7, 8, 9, 10];

const CONNECTOR_NAMES: Record<string, string> = {
	none: 'No Connector',
	lug: 'Lug',
	ring: 'Ring',
	spade: 'Spade',
	fork: 'Fork',
	ferrule: 'Ferrule',
	butt: 'Butt',
	bullet: 'Bullet',
	piggyback: 'Piggyback',
	camlock: 'Cam Lock',
	other: 'Other'
};

const sectionHeading = 'text-muted-foreground text-xs font-medium uppercase tracking-wide';
const numberOf = (value: string): number | undefined => {
	const parsed = Number(value);
	return value.trim() !== '' && Number.isFinite(parsed) ? parsed : undefined;
};

/** Asks whether a setting just made on one cable should go on the rest of its run too. */
interface RunPrompt {
	title: string;
	body: string;
	descriptions: string[];
	apply: () => void;
	revert: () => void;
}

function RunPromptDialog(props: { prompt: RunPrompt; onClose: () => void }) {
	const { prompt, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);
	return (
		<dialog
			ref={dialogRef}
			className="bg-card text-foreground m-auto w-[28rem] rounded-lg p-5 shadow-xl backdrop:bg-black/40"
			onCancel={(event) => {
				event.preventDefault();
				prompt.revert();
				onClose();
			}}
		>
			<h2 className="text-base font-semibold">{prompt.title}</h2>
			<p className="text-muted-foreground mt-2 text-sm">{prompt.body}</p>
			{prompt.descriptions.length > 0 ? (
				<div className="mt-3">
					<p className="text-muted-foreground text-xs font-medium">Run includes:</p>
					<ul className="mt-1 list-disc pl-5 text-xs">
						{prompt.descriptions.map((description) => (
							<li key={description}>{description}</li>
						))}
					</ul>
				</div>
			) : null}
			<div className="mt-4 flex justify-end gap-2">
				<Button onClick={onClose}>Just this wire</Button>
				<Button
					variant="primary"
					onClick={() => {
						prompt.apply();
						onClose();
					}}
				>
					Apply to whole run
				</Button>
			</div>
		</dialog>
	);
}

const STANDARD_NOTES = {
	abyc: { colours: 'ABYC (US standard)', standard: 'ABYC E-11 (US marine)', short: 'ABYC' },
	iec: { colours: 'IEC (EU/UK standard)', standard: 'IEC 60364 (UK / EU / AU)', short: 'IEC' }
} as const;

/** Picking a wire unit that isn't the default offers to make it the default. */
function UnitSwitchDialog(props: { unit: 'mm2' | 'AWG'; onClose: () => void; onRevert: () => void }) {
	const { unit, onClose, onRevert } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const defaults = useDiagramDefaults();
	const [offers] = React.useState(() => unitSwitchOffers(defaults, unit));
	const [keepColours, setKeepColours] = React.useState(true);
	const [keepStandard, setKeepStandard] = React.useState(true);
	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);
	const isAwg = unit === 'AWG';
	const coloursTo = offers.colours === 'abyc' || offers.colours === 'iec' ? offers.colours : null;
	const standardTo = offers.standard === 'abyc' || offers.standard === 'iec' ? offers.standard : null;
	return (
		<dialog
			ref={dialogRef}
			data-dialog="unit-switch"
			className="bg-card text-foreground m-auto w-[28rem] rounded-lg p-5 shadow-xl backdrop:bg-black/40"
			onCancel={(event) => {
				event.preventDefault();
				onClose();
			}}
		>
			<div className="flex items-start justify-between gap-2">
				<h2 className="text-base font-semibold">{isAwg ? 'Switch to imperial (AWG)?' : 'Switch to metric (mm²)?'}</h2>
				<button type="button" aria-label="Cancel and revert unit change" className="text-muted-foreground hover:text-foreground" onClick={onRevert}>
					×
				</button>
			</div>
			<p className="text-muted-foreground mt-2 text-sm">
				Your default wire unit is currently <strong>{defaults.preferredUnit === 'AWG' ? 'AWG (imperial)' : 'mm² (metric)'}</strong>. Update your default so every wire stays in {isAwg ? 'AWG' : 'mm²'}?
			</p>
			{coloursTo ? (
				<label className="mt-3 flex items-start gap-2 text-sm">
					<input type="checkbox" className="mt-0.5" checked={keepColours} onChange={(event) => setKeepColours(event.target.checked)} />
					<span>
						Also switch wire colours to <strong>{STANDARD_NOTES[coloursTo].colours}</strong>.
						<span className="text-muted-foreground mt-0.5 block text-xs">This will recolour existing wires using {STANDARD_NOTES[coloursTo].short} conventions.</span>
					</span>
				</label>
			) : null}
			{standardTo ? (
				<label className="mt-3 flex items-start gap-2 text-sm">
					<input type="checkbox" className="mt-0.5" checked={keepStandard} onChange={(event) => setKeepStandard(event.target.checked)} />
					<span>
						Also switch installation standard to <strong>{STANDARD_NOTES[standardTo].standard}</strong>.
						<span className="text-muted-foreground mt-0.5 block text-xs">Updates ampacity tables, validations, voltage-drop target, ambient and installation-method defaults and insulation temp to {STANDARD_NOTES[standardTo].short} recommendations.</span>
					</span>
				</label>
			) : null}
			<div className="mt-4 flex justify-end gap-2">
				<Button onClick={onClose}>Just this wire</Button>
				<Button
					variant="primary"
					onClick={() => {
						updateDiagramDefaults(unitSwitchDefaults(defaults, unit, { colours: keepColours, standard: keepStandard }));
						onClose();
					}}
				>
					Update default to {isAwg ? 'AWG' : 'mm²'}
				</Button>
			</div>
		</dialog>
	);
}

/** Picking a length unit from the other system offers to make that system the default. */
function LengthSwitchDialog(props: { unit: LengthUnit; onClose: () => void }) {
	const { unit, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const defaults = useDiagramDefaults();
	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);
	const toImperial = unit === 'feet' || unit === 'inch';
	const current = defaults.unitSystem === 'imperial' ? 'imperial (ft/in)' : 'metric (m/cm)';
	return (
		<dialog
			ref={dialogRef}
			data-dialog="length-switch"
			className="bg-card text-foreground m-auto w-[28rem] rounded-lg p-5 shadow-xl backdrop:bg-black/40"
			onCancel={(event) => {
				event.preventDefault();
				onClose();
			}}
		>
			<h2 className="text-base font-semibold">{toImperial ? 'Switch to imperial lengths?' : 'Switch to metric lengths?'}</h2>
			<p className="text-muted-foreground mt-2 text-sm">
				Your default length system is currently <strong>{current}</strong>. Update your default so every new wire uses {toImperial ? 'imperial' : 'metric'} lengths?
			</p>
			<div className="mt-4 flex justify-end gap-2">
				<Button onClick={onClose}>Just this wire</Button>
				<Button
					variant="primary"
					onClick={() => {
						updateDiagramDefaults({ unitSystem: toImperial ? 'imperial' : 'metric' });
						onClose();
					}}
				>
					Update default
				</Button>
			</div>
		</dialog>
	);
}

const PAIRING: Record<string, string> = {
	'DC+': 'the DC+ pathway and its paired DC- return',
	'DC-': 'the DC+ pathway and its paired DC- return',
	PV: 'every PV conductor in this PV run',
	AC: 'every conductor in this AC circuit',
	GND: 'every grounding/bonding conductor in this run'
};
const pairingOf = (kind: string | null): string => (kind ? PAIRING[kind] : null) ?? 'every segment in this cable run';
const otherSegments = (count: number, kind: string | null): string => `${count} other ${count === 1 ? 'segment' : 'segments'} (${pairingOf(kind)})`;

function WireStatusCard(props: { doc: DiagramDoc; wire: DiagramWire; sizing: CableSizing | null; allowedDrop: number; onRecalculate: () => void }) {
	const { doc, wire, sizing, allowedDrop, onRecalculate } = props;
	const [isReferenceOpen, setIsReferenceOpen] = React.useState(false);
	const defaults = useDiagramDefaults();
	if (!sizing) return null;
	if (sizing.currentSource === 'unknown') {
		return (
			<div className="bg-muted rounded-md p-3 text-sm" data-wire-status="cannot-size">
				<p className="font-medium">Cannot size this wire yet</p>
				<p className="text-muted-foreground mt-1 text-xs">
					No upstream fuse or device rating found. Add protection or a device rating on this circuit, then recalculate.
				</p>
				<Button className="mt-2" title="Re-run auto-sizing for this cable run" onClick={onRecalculate}>
					Recalculate
				</Button>
			</div>
		);
	}
	const isByHand = wire.isAutoSized === false;
	const suggested = sizing.suggestedSize;
	const hasDrifted = suggested !== null && wire.wireSize !== undefined && Math.abs(wire.wireSize - suggested) > 0.01;
	const isDifferent = isByHand || hasDrifted;
	const isUnderSized = (sizing as CableSizing & { isUnderSized?: boolean }).isUnderSized === true;
	const status = isUnderSized ? 'Wire may be undersized' : isByHand ? 'Custom size set' : hasDrifted ? 'Size differs from calculation' : 'Wire sizing OK';
	const governed: Record<string, string> = { ampacity: 'ampacity', 'voltage-drop': 'voltage drop', both: 'ampacity + drop', minimum: 'minimum size' };
	const rawFuse = (sizing as CableSizing & { rawFuseRating?: number | null }).rawFuseRating;
	const currentHint =
		sizing.currentSource === 'fuse-rating' && rawFuse != null
			? `${rawFuse}A fuse + 2.5% buffer`
			: sizing.currentSource === 'inverter-continuous'
				? 'max continuous draw'
				: sizing.currentSource === 'battery-main'
					? 'max sources/loads'
					: null;
	return (
		<div className={`rounded-md p-3 text-sm ${isUnderSized ? 'bg-warning/10' : 'bg-muted'}`} data-wire-status={isUnderSized ? 'warning' : isDifferent ? 'info' : 'ok'}>
			<p className="font-medium">{status}</p>
			<dl className="mt-2 space-y-1 text-xs">
				{sizing.suggestedSizeDisplay ? (
					<div className="flex justify-between gap-2">
						<dt className="text-muted-foreground">Suggested size</dt>
						<dd className="text-right">
							<span className="font-medium">{sizing.suggestedSizeDisplay}</span>
							{sizing.sizingMethod && governed[sizing.sizingMethod] ? <span className="text-muted-foreground"> · {governed[sizing.sizingMethod]}</span> : null}
						</dd>
					</div>
				) : null}
				{sizing.currentAmps !== null ? (
					<div className="flex justify-between gap-2">
						<dt className="text-muted-foreground">Current</dt>
						<dd className="text-right">
							{sizing.currentAmps >= 10 ? `${Math.round(sizing.currentAmps)}A` : `${sizing.currentAmps.toFixed(1)}A`}
							{currentHint ? <span className="text-muted-foreground"> · {currentHint}</span> : null}
						</dd>
					</div>
				) : null}
				{sizing.voltageDropPercent !== null ? (
					<div className="flex justify-between gap-2">
						<dt className="text-muted-foreground">Voltage drop (≤{allowedDrop}%)</dt>
						<dd className={sizing.voltageDropPercent > allowedDrop ? 'text-warning' : ''}>{sizing.voltageDropPercent.toFixed(1)}%</dd>
					</div>
				) : null}
			</dl>
			{sizing.currentSource === 'inverter-continuous' && sizing.isManufacturerOverride ? <p className="text-muted-foreground mt-2 text-xs"><strong className="text-foreground font-semibold">Victron guidelines:</strong> cable sized per manufacturer recommendation for this inverter-charger.</p> : null}
			{sizing.currentSource === 'inverter-continuous' && !sizing.isManufacturerOverride ? <p className="text-muted-foreground mt-2 text-xs">Inverter circuit: cable sized to the inverter's max continuous draw, not the fuse rating.</p> : null}
			{sizing.currentSource === 'battery-main' ? <p className="text-muted-foreground mt-2 text-xs">Battery main cable: sized to the larger of total sources or loads. The fuse provides short-circuit protection only.</p> : null}
			{sizing.warning ? <p className="text-warning mt-2 text-xs">{sizing.warning}</p> : null}
			{isByHand ? <p className="text-muted-foreground mt-2 text-xs">You set this size by hand.</p> : hasDrifted ? <p className="text-muted-foreground mt-2 text-xs">This wire no longer matches the calculation.</p> : null}
			{sizing.assumptions.length > 0 ? (
				<details className="mt-2 text-xs">
					<summary className="text-muted-foreground cursor-pointer">How this was worked out</summary>
					{sizing.ampacitySizeDisplay ? <p className="mt-1">Ampacity size: {sizing.ampacitySizeDisplay}</p> : null}
					{sizing.voltageDropSizeDisplay ? <p>Voltage drop size: {sizing.voltageDropSizeDisplay}</p> : null}
					<ul className="text-muted-foreground mt-1 list-disc space-y-1 pl-4">
						{sizing.assumptions.map((assumption) => (
							<li key={assumption.text}>{assumption.text}</li>
						))}
					</ul>
					<button type="button" className="text-primary mt-1 hover:underline" onClick={() => setIsReferenceOpen(true)}>
						View ampacity table
					</button>
				</details>
			) : null}
			<Button
				className="mt-2"
				title={isDifferent && sizing.suggestedSizeDisplay ? `Set this cable run to the suggested ${sizing.suggestedSizeDisplay}` : 'Re-run auto-sizing for this cable run'}
				onClick={onRecalculate}
			>
				{isDifferent && sizing.suggestedSizeDisplay ? `Set to ${sizing.suggestedSizeDisplay}` : 'Recalculate'}
			</Button>
			{isReferenceOpen ? (
				<StandardReferenceDialog
					onClose={() => setIsReferenceOpen(false)}
					standardId={doc.settings?.installationStandard ?? defaults.installationStandard}
					{...(suggested !== null ? { highlightMetric: suggested } : {})}
					initialRating={wire.tempRatingOverride ?? defaults.temperatureRating}
					effectiveAmbientC={wire.ambientTempOverride ?? defaults.defaultAmbientTempC}
					effectiveCircuits={wire.groupedCircuitsOverride ?? defaults.defaultGroupedCircuits}
					effectiveMethodId={wire.installationMethodOverride ?? defaults.defaultInstallationMethod}
				/>
			) : null}
		</div>
	);
}

function WireSizeControl(props: { doc: DiagramDoc; wire: DiagramWire; sizing: CableSizing | null; patch: (changes: WirePatch) => void }) {
	const { doc, wire, sizing, patch } = props;
	const defaults = useDiagramDefaults();
	const preferred = sizing?.suggestedUnit ?? defaults.preferredUnit;
	const unit = wire.wireSizeUnit ?? preferred;
	const canSize = React.useMemo(() => {
		try {
			return shouldAutoSizeWire(doc, wire.id);
		} catch {
			return false;
		}
	}, [doc, wire.id]);
	const isManual = wire.isAutoSized === false;
	const showsAuto = defaults.autoSizingEnabled && canSize && !isManual && (wire.isAutoSized === true || wire.wireSize === undefined);
	const placeholder = isManual && wire.wireSize === undefined ? 'No size' : sizing?.suggestedSizeDisplay ? `Suggested: ${sizing.suggestedSizeDisplay}` : unit === 'AWG' ? 'Select AWG' : 'e.g., 4';
	const awgValue = wire.wireSize !== undefined ? (tables.awgSizes.find((row) => formatWireSize(row.area, 'AWG') === formatWireSize(wire.wireSize as number, 'AWG'))?.awg ?? '') : '';
	const [unitSwitch, setUnitSwitch] = React.useState<{ to: 'mm2' | 'AWG'; from: string } | null>(null);
	return (
		<div>
			{unitSwitch ? (
				<UnitSwitchDialog
					unit={unitSwitch.to}
					onClose={() => setUnitSwitch(null)}
					onRevert={() => {
						patch({ wireSizeUnit: unitSwitch.from });
						setUnitSwitch(null);
					}}
				/>
			) : null}
			<div className="mb-1 flex items-center justify-between">
				<span className="text-xs font-medium">Wire size</span>
				{showsAuto ? <span className="bg-muted rounded px-1.5 text-[10px]">auto</span> : null}
			</div>
			<div className="flex gap-2">
				{unit === 'AWG' ? (
					<select
						aria-label="Wire size"
						className={inputClass}
						value={awgValue}
						onChange={(event) => {
							const area = event.target.value ? awgToMm2(event.target.value) : null;
							patch(area !== null ? { wireSize: area, wireSizeUnit: 'AWG', isAutoSized: false } : { wireSize: undefined, isAutoSized: false });
						}}
					>
						<option value="">{placeholder}</option>
						{tables.awgSizes.map((row) => (
							<option key={row.awg} value={row.awg}>
								{formatWireSize(row.area, 'AWG')}
							</option>
						))}
					</select>
				) : (
					<CommitInput
						aria-label="Wire size"
						type="number"
						placeholder={placeholder}
						value={wire.wireSize !== undefined ? String(Number.parseFloat(wire.wireSize.toFixed(1))) : ''}
						onCommit={(value) => {
							const size = numberOf(value);
							patch(size && size > 0 ? { wireSize: size, wireSizeUnit: unit, isAutoSized: false } : { wireSize: undefined, isAutoSized: false });
						}}
					/>
				)}
				<select
					aria-label="Wire size unit"
					className={cn(inputClass, 'w-20 shrink-0')}
					value={unit}
					onChange={(event) => {
						const to = event.target.value as 'mm2' | 'AWG';
						patch({ wireSizeUnit: to });
						if (defaults.preferredUnit !== to) setUnitSwitch({ to, from: unit });
					}}
				>
					<option value="AWG">AWG</option>
					<option value="mm2">mm²</option>
				</select>
			</div>
			{!canSize && defaults.autoSizingEnabled ? <p className="text-muted-foreground mt-1 text-xs">Data, signal or sense link: not auto-sized.</p> : null}
		</div>
	);
}

function LengthsControl(props: { doc: DiagramDoc; wire: DiagramWire; patch: (changes: WirePatch, ids?: string[]) => void; onSetSegment: (length: number, unit: LengthUnit) => void; onHighlight: (ids: string[]) => void }) {
	const { doc, wire, patch, onSetSegment, onHighlight } = props;
	const defaults = useDiagramDefaults();
	const run = React.useMemo(() => {
		try {
			return runContaining(doc, wire.id);
		} catch {
			return null;
		}
	}, [doc, wire.id]);
	const isMultiCable = !!run && run.wireIds.length > 1;
	const [lengthSwitch, setLengthSwitch] = React.useState<LengthUnit | null>(null);
	const fallbackUnit: LengthUnit = defaults.unitSystem === 'imperial' ? 'feet' : 'm';
	const unit = wire.circuitRunLengthUnit ?? wire.wireLengthUnit ?? fallbackUnit;
	const units = defaults.unitSystem === 'imperial' ? IMPERIAL_UNITS : METRIC_UNITS;

	const setRunLength = (value: string): void => {
		const length = numberOf(value);
		const changes: WirePatch = length === undefined || length <= 0 ? { circuitRunLength: undefined, wireLength: undefined } : { circuitRunLength: length, circuitRunLengthUnit: unit };
		patch(changes);
	};
	const setSegment = (value: string): void => {
		const length = numberOf(value);
		if (length === undefined || length <= 0) patch({ wireLength: undefined, wireLengthUnit: undefined, isSegmentLength: undefined });
		else onSetSegment(length, unit);
	};
	const segmentValue = (): string => {
		if (wire.wireLength === undefined || isMirroredLength(wire)) return '';
		if ((wire.wireLengthUnit ?? 'm') === unit) return String(wire.wireLength);
		const metres = lengthInMetres(wire.wireLength, wire.wireLengthUnit);
		return metres === null ? '' : String(convertLength(metres, unit));
	};
	const runInput = (
		<CommitInput
			aria-label="Run length"
			type="number"
			placeholder="e.g. 200"
			value={wire.circuitRunLength?.toString() ?? (wire.wireLength?.toString() ?? '')}
			onCommit={setRunLength}
		/>
	);
	const unitSelect = (
		<select
			aria-label="Length unit"
			className={cn(inputClass, 'w-16 shrink-0')}
			value={unit}
			onChange={(event) => {
				const next = event.target.value as LengthUnit;
				patch({ circuitRunLengthUnit: next, ...(hasOwnLength(wire) ? { wireLengthUnit: next } : {}) });
				const others = (run?.wireIds ?? []).filter((id) => id !== wire.id && doc.wires.some((candidate) => candidate.id === id && hasOwnLength(candidate)));
				if (others.length > 0) patch({ wireLengthUnit: next }, others);
				const isImperial = next === 'feet' || next === 'inch';
				if (isImperial !== (defaults.unitSystem === 'imperial')) setLengthSwitch(next);
			}}
		>
			{units.map((candidate) => (
				<option key={candidate} value={candidate}>
					{UNIT_NAMES[candidate]}
				</option>
			))}
		</select>
	);
	const lengthPrompt = lengthSwitch ? <LengthSwitchDialog unit={lengthSwitch} onClose={() => setLengthSwitch(null)} /> : null;
	if (!isMultiCable) {
		return (
			<div>
				{lengthPrompt}
				<span className="text-xs font-medium">Run length</span>
				<p className="text-muted-foreground mb-1 text-xs">Source → load, one-way.</p>
				<div className="flex gap-2">
					{runInput}
					{unitSelect}
				</div>
			</div>
		);
	}
	return (
		<div
			onFocusCapture={() => onHighlight(run.wireIds)}
			onBlurCapture={() => onHighlight([])}
		>
			{lengthPrompt}
			<span className="text-xs font-medium">Lengths</span>
			<div className="mt-1 flex items-end gap-2">
				<label className="flex-1 text-xs">
					<span title="One cable of this run: what you cut off the reel, not what the whole path measures.">Segment</span>
					<CommitInput aria-label="Segment length" type="number" placeholder="not set" value={segmentValue()} onCommit={setSegment} />
				</label>
				<label className="flex-1 text-xs">
					<span title="The source-to-load path this cable belongs to. Every cable in it carries the same current, so they are all sized from this one length.">Whole run</span>
					{runInput}
				</label>
				{unitSelect}
			</div>
			<p className="text-muted-foreground mt-1 text-xs" title={`${run.description}: ${run.wireIds.length} cables carrying the same current, so they are sized together from this one length.`}>
				Run: {run.description} · {run.wireIds.length} cables
			</p>
		</div>
	);
}

function OverrideSelect(props: { label: string; value: string; options: { value: string; label: string }[]; hint?: string | null; onChange: (value: string) => void }) {
	const { label, value, options, hint, onChange } = props;
	return (
		<Field label={label} {...(hint ? { hint } : {})}>
			<select className={inputClass} value={value} onChange={(event) => onChange(event.target.value)}>
				{options.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</select>
		</Field>
	);
}

function OverridesSection(props: { doc: DiagramDoc; wire: DiagramWire; patch: (changes: WirePatch, ids?: string[]) => void }) {
	const { doc, wire, patch } = props;
	const defaults = useDiagramDefaults();
	const standard = tables.standards[doc.settings?.installationStandard ?? defaults.installationStandard];
	const [prompt, setPrompt] = React.useState<RunPrompt | null>(null);
	const defaultMethod = standard.methods.find((method) => method.id === defaults.defaultInstallationMethod);

	/** Changes one assumption here, then asks whether the rest of the run should follow. */
	const change = (field: keyof WirePatch, value: number | string | undefined, title: string, describe: (others: string) => string): void => {
		const previous = wire[field as keyof DiagramWire];
		const changes = { [field]: value } as WirePatch;
		patch(changes);
		const { siblingIds, descriptions, kind } = runSiblings(doc, wire.id);
		if (siblingIds.length === 0) return;
		setPrompt({
			title,
			body: describe(otherSegments(siblingIds.length, kind)),
			descriptions,
			apply: () => patch(changes, siblingIds),
			revert: () => patch({ [field]: previous } as WirePatch)
		});
	};

	const anyOverride =
		wire.voltageDropOverride !== undefined ||
		wire.tempRatingOverride !== undefined ||
		wire.ambientTempOverride !== undefined ||
		wire.groupedCircuitsOverride !== undefined ||
		!!wire.installationMethodOverride;

	return (
		<section data-wire-section="overrides" className="space-y-3">
			<h3 className={sectionHeading}>Sizing assumptions</h3>
			<p className="text-muted-foreground text-xs">Assumptions behind auto-sizing, for this wire only. Anything left on "(default)" follows your settings.</p>
			<div className="flex gap-3 text-xs">
				{anyOverride ? (
					<button
						type="button"
						className="text-primary hover:underline"
						title="Clear every per-wire override and fall back to your defaults"
						onClick={() => {
							const previous = {
								voltageDropOverride: wire.voltageDropOverride,
								tempRatingOverride: wire.tempRatingOverride,
								ambientTempOverride: wire.ambientTempOverride,
								groupedCircuitsOverride: wire.groupedCircuitsOverride,
								installationMethodOverride: wire.installationMethodOverride
							};
							const cleared: WirePatch = {
								voltageDropOverride: undefined,
								tempRatingOverride: undefined,
								ambientTempOverride: undefined,
								groupedCircuitsOverride: undefined,
								installationMethodOverride: undefined
							};
							patch(cleared);
							const { siblingIds, descriptions, kind } = runSiblings(doc, wire.id);
							if (siblingIds.length > 0) {
								setPrompt({
									title: 'Reset sizing overrides for the whole run?',
									body: `Sizing overrides normally apply to every segment in a physical cable run. This run contains ${otherSegments(siblingIds.length, kind)}. Reset the whole run back to your defaults so sizing stays consistent end-to-end.`,
									descriptions,
									apply: () => patch(cleared, siblingIds),
									revert: () => patch(previous)
								});
							}
						}}
					>
						Reset to defaults
					</button>
				) : null}
				<a className="text-primary hover:underline" href="/settings" title="Open wire-sizing defaults in Settings">
					Edit defaults
				</a>
			</div>
			<OverrideSelect
				label="Voltage drop limit"
				value={wire.voltageDropOverride ? String(wire.voltageDropOverride) : 'inherit'}
				options={[{ value: 'inherit', label: `${defaults.allowedVoltageDrop}% (default)` }, ...VOLTAGE_DROPS.map(({ value, label }) => ({ value: String(value), label }))]}
				hint={wire.voltageDropOverride != null ? `Overrides your ${defaults.allowedVoltageDrop}% default.` : null}
				onChange={(value) => {
					const next = value === 'inherit' ? undefined : Number(value);
					change('voltageDropOverride', next, next ? `Apply ${next}% to the whole run?` : 'Apply global limit to the whole run?', (others) => `This wire is part of an electrical run with ${others}. Wire-sizing stays consistent when every segment in a run shares the same voltage-drop target.`);
				}}
			/>
			<OverrideSelect
				label="Insulation temp rating"
				value={wire.tempRatingOverride ? String(wire.tempRatingOverride) : 'inherit'}
				options={[{ value: 'inherit', label: `${defaults.temperatureRating} °C (default)` }, ...TEMP_RATINGS.map(({ value, label }) => ({ value: String(value), label }))]}
				hint={wire.tempRatingOverride != null ? `Overrides your ${defaults.temperatureRating} °C default.` : null}
				onChange={(value) => {
					const next = value === 'inherit' ? undefined : Number(value);
					change('tempRatingOverride', next, `Apply ${next ? `${next} °C` : 'this value'} to the whole run?`, (others) => `Insulation temp rating normally applies to every segment in a physical cable run. This run contains ${others}. Apply to the whole run so sizing stays consistent end-to-end.`);
				}}
			/>
			<OverrideSelect
				label="Ambient temperature"
				value={typeof wire.ambientTempOverride === 'number' ? String(wire.ambientTempOverride) : 'inherit'}
				options={[{ value: 'inherit', label: `${defaults.defaultAmbientTempC} °C (default)` }, ...AMBIENTS.map(({ value, label }) => ({ value: String(value), label }))]}
				hint={typeof wire.ambientTempOverride === 'number' ? (wire.ambientTempOverride === 30 ? '30 °C reference: no derating.' : 'Derating applied.') : null}
				onChange={(value) => {
					const next = value === 'inherit' ? undefined : Number(value);
					change('ambientTempOverride', next, `Apply ${next ? `${next} °C` : 'this value'} to the whole run?`, (others) => `Ambient temperature normally applies to every segment in a physical cable run. This run contains ${others}. Apply to the whole run so sizing stays consistent end-to-end.`);
				}}
			/>
			<OverrideSelect
				label="Grouped circuits"
				value={typeof wire.groupedCircuitsOverride === 'number' ? String(wire.groupedCircuitsOverride) : 'inherit'}
				options={[
					{ value: 'inherit', label: `${defaults.defaultGroupedCircuits} ${defaults.defaultGroupedCircuits === 1 ? 'circuit' : 'circuits'} (default)` },
					...GROUPED.map((count) => ({ value: String(count), label: `${count} circuits` }))
				]}
				hint={typeof wire.groupedCircuitsOverride === 'number' ? (wire.groupedCircuitsOverride > 1 ? 'Grouping derating applied.' : 'Single-circuit: no grouping derating.') : null}
				onChange={(value) => {
					const next = value === 'inherit' ? undefined : Number(value);
					change('groupedCircuitsOverride', next, `Apply ${next ? `${next} circuits` : 'this value'} to the whole run?`, (others) => `Grouped circuits normally applies to every segment in a physical cable run. This run contains ${others}. Apply to the whole run so sizing stays consistent end-to-end.`);
				}}
			/>
			<OverrideSelect
				label="Installation method"
				value={wire.installationMethodOverride || 'inherit'}
				options={[
					{ value: 'inherit', label: `${defaultMethod?.label ?? defaults.defaultInstallationMethod} (default)` },
					...standard.methods.map((method) => ({ value: method.id, label: method.label }))
				]}
				hint={wire.installationMethodOverride ? `Overrides your default (${defaultMethod?.label ?? defaults.defaultInstallationMethod}).` : null}
				onChange={(value) => {
					const next = value === 'inherit' ? undefined : value;
					change('installationMethodOverride', next, 'Apply this method to the whole run?', (others) => `Installation method affects ampacity, so cables in the same physical run should normally share the same method. This run contains ${others}. Apply to the whole run so sizing stays consistent end-to-end.`);
				}}
			/>
			{prompt ? <RunPromptDialog prompt={prompt} onClose={() => setPrompt(null)} /> : null}
		</section>
	);
}

const typeName = (type: string): string => conductorInfo(type)?.label ?? type;

function AppearanceSection(props: { doc: DiagramDoc; wire: DiagramWire; patch: (changes: WirePatch) => void; onApplyLabelSize: (size: number) => void }) {
	const { doc, wire, patch, onApplyLabelSize } = props;
	const view = useViewSettings();
	const menu = React.useMemo(() => {
		try {
			return conductorMenu(doc, wire);
		} catch {
			return null;
		}
	}, [doc, wire]);
	const resolvedInfo = menu?.resolved ? conductorInfo(menu.resolved) : undefined;
	const labelSize = wireLabelSize(wire, view.wireLabelFontSize);
	const width = wireThickness(doc, wire);
	const hasLabelContent = !!(wire.label || wire.wireSize || wire.wireLength);
	return (
		<section data-wire-section="appearance" className="space-y-3">
			<h3 className={sectionHeading}>Appearance</h3>
			<Field label="Label">
				<div className="flex gap-2">
					<CommitInput
						aria-label="Wire label"
						placeholder="e.g., Main Power"
						value={wire.label ?? ''}
						onCommit={(value) => patch({ label: value || undefined, ...(wire.label === undefined && value ? { showLabel: true } : {}) })}
					/>
					{wire.label ? (
						<Button
							title={wire.showLabel !== false ? 'Hide label' : 'Show label'}
							onClick={() => patch({ showLabel: wire.showLabel === undefined ? false : !wire.showLabel })}
						>
							{wire.showLabel !== false ? 'Hide' : 'Show'}
						</Button>
					) : null}
				</div>
			</Field>
			<Field label="Colour">
				<div className="flex items-center gap-2 text-xs">
					<input
						aria-label="Wire colour"
						type="color"
						className="h-7 w-10 cursor-pointer"
						value={wire.colorOverride ?? hexOr(wireColour(doc, wire))}
						onChange={(event) => patch({ colorOverride: event.target.value })}
					/>
					<span className="text-muted-foreground flex-1">{wire.colorOverride ? 'Custom override' : 'Using diagram standard'}</span>
					{wire.colorOverride ? <Button onClick={() => patch({ colorOverride: undefined })}>Reset</Button> : null}
				</div>
			</Field>
			{menu ? (
				<Field label="Type">
					<div className="flex items-center gap-2">
						<select
							aria-label="Conductor type"
							className={`${inputClass} min-w-0 flex-1`}
							title={resolvedInfo ? `${resolvedInfo.label}: ${resolvedInfo.meaning}` : undefined}
							value={menu.value}
							onChange={(event) => patch({ type: event.target.value || undefined })}
						>
							<option value="" title={menu.fromEnds ? conductorInfo(menu.fromEnds)?.meaning : 'Neither end has a conductor of its own: choose what this wire carries.'}>
								{menu.fromEnds ? `${typeName(menu.fromEnds)} — from its ends` : 'None — from its ends'}
							</option>
							{menu.options.map((type) => (
								<option key={type} value={type} title={conductorInfo(type)?.meaning}>
									{typeName(type)}
								</option>
							))}
						</select>
						{menu.isStale ? (
							<>
								<span className="text-muted-foreground truncate text-xs line-through">{typeName(wire.type as string)}</span>
								<Button onClick={() => patch({ type: undefined })}>Reset</Button>
							</>
						) : null}
					</div>
				</Field>
			) : null}
			<div>
				<span className="text-xs font-medium">Visual size</span>
				<label className="mt-1 flex items-center gap-2 text-xs">
					<span className="w-10">Wire</span>
					<input
						aria-label="Wire thickness"
						type="range"
						className="flex-1"
						min={WIRE_WIDTH_MIN}
						max={WIRE_WIDTH_MAX}
						step={0.5}
						value={width}
						onChange={(event) => patch({ strokeWidth: Number(event.target.value) })}
					/>
					<span className="w-8 text-right tabular-nums">{width}</span>
				</label>
				{hasLabelContent ? (
					<label className="mt-1 flex items-center gap-2 text-xs">
						<span className="w-10">Label</span>
						<input
							aria-label="Wire label size"
							type="range"
							className="flex-1"
							min={LABEL_MIN}
							max={LABEL_MAX}
							step={1}
							value={labelSize}
							onChange={(event) => patch({ labelFontSize: Number(event.target.value) })}
						/>
						<span className="w-8 text-right tabular-nums">{labelSize}</span>
					</label>
				) : null}
				{hasLabelContent ? (
					<div className="mt-1 flex gap-3 text-xs">
						<button type="button" className="text-primary hover:underline" title="Use this label size on every wire" onClick={() => onApplyLabelSize(labelSize)}>
							Apply to all
						</button>
						{wire.labelFontSize != null ? (
							<button type="button" className="text-primary hover:underline" title="Follow the diagram's label size again" onClick={() => patch({ labelFontSize: undefined })}>
								Reset to {view.wireLabelFontSize}px
							</button>
						) : null}
					</div>
				) : null}
			</div>
		</section>
	);
}

// Port colours are often stored as hsl(), which a colour input can't show.
function hexOr(colour: string): string {
	return /^#[0-9a-f]{6}$/i.test(colour) ? colour : '#888888';
}

const IS_TOUCH = typeof window !== 'undefined' && ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0);

export function WireInspector(props: { editor: DiagramEditor; wire: DiagramWire; onNotice: (message: string) => void; onOpenDialog?: ((dialog: EditorDialog) => void) | undefined }) {
	const { editor, wire, onNotice, onOpenDialog } = props;
	const { doc, apply, setSelection } = editor;
	const defaults = useDiagramDefaults();
	const source = findPort(doc, wire.sourceNodeId, wire.sourcePortId);
	const target = findPort(doc, wire.targetNodeId, wire.targetPortId);
	const sizing = React.useMemo(() => {
		try {
			return defaults.autoSizingEnabled ? sizeWire(doc, wire.id) : null;
		} catch {
			return null;
		}
	}, [defaults.autoSizingEnabled, doc, wire.id]);
	const members = parallelMembers(doc, wire.id);
	const conductorCount = parallelCountOf(doc, wire);
	const conductorIndex = members.findIndex((member) => member.id === wire.id) + 1;
	const bends = bendCount(doc, wire);
	const memberIds = members.map((member) => member.id);

	/** Edits a wire and the conductors alongside it, carrying the change across the run. */
	const patch = (changes: WirePatch, ids: string[] = memberIds): void => {
		apply((current) => ids.reduce((next, id) => updateWireInRun(next, id, changes), current));
	};

	// Worked out a moment after the wire settles, as it asks the engine to try the loom.
	const [offered, setOffered] = React.useState<{ wireId: string; offer: BundleOffer | null } | null>(null);
	const lastOfferedRef = React.useRef<string | null>(null);
	const canOffer = !wire.bundleId;
	React.useEffect(() => {
		if (!canOffer) return undefined;
		const timer = window.setTimeout(
			() => {
				lastOfferedRef.current = wire.id;
				setOffered({ wireId: wire.id, offer: bundleOffer(doc, wire.id) });
			},
			lastOfferedRef.current === wire.id ? 300 : 0
		);
		return () => window.clearTimeout(timer);
	}, [canOffer, doc, wire.id]);
	const offer = canOffer && offered?.wireId === wire.id ? offered.offer : null;
	const takeOffer = (ids: string[]): void => {
		const bundled = bundleWires(editor.getDoc(), ids);
		if (!bundled) {
			onNotice(bundleRefusal(editor.getDoc(), ids));
			return;
		}
		apply(() => bundled);
		const bundleId = bundled.wires.find((candidate) => candidate.id === wire.id)?.bundleId;
		const members = bundled.wires.filter((candidate) => candidate.bundleId === bundleId).map((candidate) => candidate.id);
		setSelection({ nodeIds: [], wireIds: members });
		onNotice(`Bundled ${members.length} wires`);
	};

	const setCount = (count: number): void => {
		const clamped = Math.max(1, Math.min(MAX_PARALLEL, count));
		if (clamped === conductorCount) return;
		apply((current) => {
			const base = wire.parallelCount != null && members.length === 1 ? updateWireInRun(current, wire.id, { parallelCount: undefined }) : current;
			return setParallelCount(base, wire.id, clamped);
		});
	};

	return (
		<div className="space-y-5 p-4">
			<div>
				<div className="flex items-start justify-between gap-2">
					<div className="min-w-0">
						<h2 className="text-sm font-semibold">{wire.label || (members.length > 1 ? 'Parallel run' : 'Wire')}</h2>
						<p className="text-muted-foreground text-xs">
							{source?.node.label} ({source?.port.marking ?? source?.port.type}) → {target?.node.label} ({target?.port.marking ?? target?.port.type})
						</p>
						{conductorCount > 1 ? (
							<p className="text-muted-foreground text-xs">{members.length > 1 ? `Conductor ${conductorIndex} of ${conductorCount}` : `All ${conductorCount} conductors`}</p>
						) : null}
					</div>
				</div>
				<div className="mt-2 flex flex-wrap gap-2">
					<Button
						disabled={wire.midpoints.length === 0}
						title={bends > 0 ? `Straighten: clear ${bends} ${bends === 1 ? 'bend' : 'bends'}` : 'Straighten (no bends in path)'}
						onClick={() => apply((current) => clearWireBends(current, wire.id))}
					>
						Straighten
					</Button>
					{wire.routingMode === 'manual' ? <Button onClick={() => apply((current) => resetWireRoute(current, wire.id))}>Reset route</Button> : null}
					{onOpenDialog ? (
						<Button title="Set all cable run lengths" onClick={() => onOpenDialog({ kind: 'runLengths' })}>
							Run lengths
						</Button>
					) : null}
					{onOpenDialog && !IS_TOUCH ? (
						<Button title="Help me size this wire" onClick={() => onOpenDialog({ kind: 'calculator', slug: 'wire-size' })}>
							Wire sizing
						</Button>
					) : null}
				</div>
				<div className="mt-2 flex flex-wrap gap-2">
					{wire.bundleId ? (
						<>
							<Button onClick={() => apply((current) => removeFromBundle(current, wire.id))}>Remove from bundle</Button>
							<Button onClick={() => setSelection({ nodeIds: [], wireIds: bundlesOf(doc).get(wire.bundleId as string)?.wireIds ?? [wire.id] })}>Select bundle</Button>
						</>
					) : parallelWires(doc, wire).length >= 2 && new Set(parallelWires(doc, wire).map((candidate) => `${candidate.sourcePortId}|${candidate.targetPortId}`)).size >= 2 ? (
						<Button
							onClick={() => {
								const bundled = bundleParallelWires(doc, wire);
								if (bundled) apply(() => bundled);
								else onNotice("These wires don't share a run to bundle. Pick cables that travel together for part of their length.");
							}}
						>
							Bundle {parallelWires(doc, wire).length} wires
						</Button>
					) : null}
					<Button
						variant="danger"
						onClick={() => {
							apply((current) => removeItems(current, [], [wire.id]));
							setSelection(EMPTY_SELECTION);
						}}
					>
						Delete wire
					</Button>
				</div>
			</div>

			<section data-wire-section="sizing" className="space-y-3">
				<WireStatusCard
					doc={doc}
					wire={wire}
					sizing={sizing}
					allowedDrop={wire.voltageDropOverride ?? defaults.allowedVoltageDrop}
					onRecalculate={() => patch({ isAutoSized: true }, [wire.id])}
				/>
				<WireSizeControl doc={doc} wire={wire} sizing={sizing} patch={patch} />
				<LengthsControl
					doc={doc}
					wire={wire}
					patch={patch}
					onSetSegment={(length, unit) => apply((current) => setSegmentLength(current, wire.id, length, unit))}
					onHighlight={(ids) => window.dispatchEvent(new CustomEvent('wireframe:highlight-wires', { detail: ids }))}
				/>
				{offer ? (
					<div className="flex items-center justify-between gap-2" data-wire-section="bundle-offer">
						<span className="text-xs font-medium">Bundle</span>
						<Button title={`Tie ${offer.names} together as one loom`} onClick={() => takeOffer(offer.ids)}>
							{offer.names}
						</Button>
					</div>
				) : null}
				<div>
					<div className="flex items-center justify-between">
						<span className="text-xs font-medium">Parallel wires</span>
						{conductorCount > 1 ? (
							<span className="text-muted-foreground text-xs" title={`This wire is one of ${conductorCount} parallel wires between the same two ports`}>
								{conductorCount}× parallel
							</span>
						) : null}
					</div>
					<div className="mt-1 flex items-center gap-2">
						<Button aria-label="Remove a parallel wire" disabled={conductorCount <= 1} onClick={() => setCount(conductorCount - 1)}>
							−
						</Button>
						<span className="w-6 text-center text-sm tabular-nums">{conductorCount}</span>
						<Button aria-label="Add a parallel wire" disabled={conductorCount >= MAX_PARALLEL} onClick={() => setCount(conductorCount + 1)}>
							+
						</Button>
					</div>
				</div>
				<Field label="Cable tag">
					<CommitInput value={wire.cableTag ?? ''} onCommit={(cableTag) => patch({ cableTag: cableTag || undefined }, [wire.id])} />
				</Field>
			</section>

			<OverridesSection doc={doc} wire={wire} patch={patch} />

			<AppearanceSection
				doc={doc}
				wire={wire}
				patch={patch}
				onApplyLabelSize={(size) => apply((current) => ({ ...current, wires: current.wires.map((candidate) => ({ ...candidate, labelFontSize: size })) }))}
			/>
		</div>
	);
}

/** A cable bundle: everything about the loom as a whole. */
export function BundleInspector(props: { editor: DiagramEditor; bundle: Bundle; onNotice: (message: string) => void }) {
	const { editor, bundle, onNotice } = props;
	const { doc, apply, setSelection } = editor;
	const view = useViewSettings();
	const { spec } = bundle;
	const update = (changes: Parameters<typeof updateBundleSpec>[2]): void => apply((current) => updateBundleSpec(current, bundle.id, changes));
	const sizes = bundleSizeText(bundle);
	const memberName = (wire: DiagramWire): string => {
		const source = findPort(doc, wire.sourceNodeId, wire.sourcePortId);
		const target = findPort(doc, wire.targetNodeId, wire.targetPortId);
		return `${source?.node.label ?? 'Source'} → ${target?.node.label ?? 'Target'}`;
	};
	return (
		<div className="space-y-4 p-4">
			<div>
				<h2 className="text-sm font-semibold">Cable bundle</h2>
				<p className="text-muted-foreground text-xs">
					{bundle.members.length} cables tied together along a shared run. Drag the handles at either end to change where the bundle starts and stops.
				</p>
			</div>
			<div>
				<span className="text-xs font-medium">In this bundle</span>
				<ul className="mt-1 space-y-1">
					{bundle.members.map((member) => (
						<li key={member.key} className="flex items-center justify-between gap-2 text-xs">
							<span className="min-w-0 truncate" title={memberName(member.lead)}>
								{member.lead.wireSize ? `${formatWireSize(member.lead.wireSize, member.lead.wireSizeUnit ?? 'mm2')} ` : ''}
								{memberName(member.lead)}
								{member.wires.length > 1 ? ` ×${member.wires.length}` : ''}
							</span>
							<button
								type="button"
								className="text-primary shrink-0 hover:underline"
								onClick={() => {
									const next = removeFromBundle(editor.getDoc(), member.lead.id);
									apply(() => next);
									setSelection({ nodeIds: [], wireIds: bundlesOf(next).get(bundle.id)?.wireIds ?? [] });
								}}
							>
								Remove
							</button>
						</li>
					))}
				</ul>
			</div>
			<div>
				<div className="flex items-center justify-between">
					<span className="text-xs font-medium">Label</span>
					{spec.labelPosition != null ? (
						<button type="button" className="text-primary text-xs hover:underline" title="Put the chip back in the middle of the loom" onClick={() => update({ labelPosition: undefined })}>
							Recentre
						</button>
					) : null}
				</div>
				<CommitInput
					aria-label="Bundle label"
					placeholder={sizes || 'e.g., Engine loom'}
					value={spec.label ?? ''}
					onCommit={(value) => update({ label: value || undefined })}
				/>
				<p className="text-muted-foreground mt-1 text-xs">
					{spec.label
						? "Replaces the cable sizes on the loom's chip. Drag the chip on the canvas to move it along the bundle."
						: "The loom's chip. Type to replace the cable sizes with your own text; drag the chip on the canvas to move it along the bundle."}
				</p>
				{spec.label ? (
					<label className="mt-1 flex items-center gap-2 text-xs">
						<input type="checkbox" checked={!!spec.labelShowsSizes} onChange={(event) => update({ labelShowsSizes: event.target.checked || undefined })} />
						Also show the cable sizes
					</label>
				) : null}
			</div>
			<div>
				<span className="text-xs font-medium">Label size</span>
				<label className="mt-1 flex items-center gap-2 text-xs">
					<input
						aria-label="Bundle label size"
						type="range"
						className="flex-1"
						min={LABEL_MIN}
						max={LABEL_MAX}
						value={spec.labelFontSize ?? view.wireLabelFontSize}
						onChange={(event) => update({ labelFontSize: Number(event.target.value) })}
					/>
					<span className="w-8 text-right tabular-nums">{spec.labelFontSize ?? view.wireLabelFontSize}</span>
				</label>
				{spec.labelFontSize != null ? (
					<button type="button" className="text-primary mt-1 text-xs hover:underline" title="Use the diagram-wide wire label size again" onClick={() => update({ labelFontSize: undefined })}>
						Follow the diagram
					</button>
				) : null}
			</div>
			<div>
				<span className="text-xs font-medium">Wrap spacing</span>
				<label className="mt-1 flex items-center gap-2 text-xs">
					<input
						aria-label="Wrap spacing"
						type="range"
						className="flex-1"
						min={8}
						max={40}
						value={bundle.tieSpacing}
						onChange={(event) => {
							const spacing = Number(event.target.value);
							apply((current) => setBundleTieSpacing(current, bundle.id, spacing));
						}}
					/>
					<span className="w-8 text-right tabular-nums">{bundle.tieSpacing}</span>
				</label>
			</div>
			<Button
				onClick={() => {
					apply((current) => unbundle(current, bundle.id));
					setSelection(EMPTY_SELECTION);
					onNotice('Bundle removed');
				}}
			>
				Unbundle
			</Button>
		</div>
	);
}

/** How each of a part's terminals is finished: connector, stud and heat shrink. */
export function PortWiringSection(props: { editor: DiagramEditor; node: DiagramNode }) {
	const { editor, node } = props;
	const { apply } = editor;
	const { unitSystem } = useDiagramDefaults();
	const studs = wireRules.terminations.studs[unitSystem];
	const setTermination = (portId: string, termination: PortTermination): void => {
		apply((current) => {
			const fresh = current.nodes.find((candidate) => candidate.id === node.id);
			if (!fresh) return current;
			return updateNode(current, node.id, { ports: fresh.ports.map((port) => (port.id === portId ? { ...port, termination } : port)) });
		});
	};
	const ports = node.ports.filter((port) => (port as { custom?: unknown }).custom == null);
	return (
		<div className="space-y-2">
			{ports.map((port) => {
				const termination = terminationOf(node, port);
				const hasStud = wireRules.terminations.withStud.includes(termination.connectorType);
				const stud = termination.studSize ?? studs.default;
				const lug = studs.lugs[stud as keyof typeof studs.lugs];
				return (
					<details key={port.id} className="text-xs" data-port-termination={port.id}>
						<summary className="cursor-pointer">
							{port.marking ?? port.type}
							<span className="text-muted-foreground"> · {CONNECTOR_NAMES[termination.connectorType] ?? connectorLabel(termination.connectorType)}{hasStud ? ` ${stud}` : ''}{termination.heatshrink === 'yes' ? ' · HS' : ''}</span>
						</summary>
						<div className="mt-1 grid grid-cols-2 gap-2 pl-3">
							<label>
								Connector
								<select
									className={inputClass}
									aria-label={`Connector for ${port.marking ?? port.type}`}
									value={termination.connectorType}
									onChange={(event) => {
										const connectorType = event.target.value;
										const { studSize, ...rest } = termination;
										setTermination(port.id, {
											...rest,
											connectorType,
											...(wireRules.terminations.withStud.includes(connectorType) ? { studSize: studSize ?? studs.default } : {})
										});
									}}
								>
									{connectorChoices(termination.connectorType).map((type) => (
										<option key={type} value={type}>
											{CONNECTOR_NAMES[type] ?? connectorLabel(type)}
										</option>
									))}
								</select>
							</label>
							{hasStud ? (
								<label>
									Stud size
									<select
										className={inputClass}
										aria-label={`Stud size for ${port.marking ?? port.type}`}
										value={stud}
										onChange={(event) => setTermination(port.id, { ...termination, studSize: event.target.value })}
									>
										{studs.groups.map((group) => (
											<optgroup key={group.system} label={group.label}>
												{group.sizes.map((size) => {
													const lugFor = studs.lugs[size as keyof typeof studs.lugs];
													return (
														<option key={size} value={size}>
															{lugFor ? `${size} stud · ${lugFor} lug` : size}
														</option>
													);
												})}
											</optgroup>
										))}
									</select>
									{lug ? <span className="text-muted-foreground">→ {lug}</span> : null}
								</label>
							) : null}
							<label className="col-span-2 flex items-center gap-2">
								<input
									type="checkbox"
									checked={termination.heatshrink === 'yes'}
									onChange={(event) => setTermination(port.id, { ...termination, heatshrink: event.target.checked ? 'yes' : 'no' })}
								/>
								Heat shrink
							</label>
						</div>
					</details>
				);
			})}
		</div>
	);
}

