import React from 'react';
import { Button, CommitInput, Field, inputClass } from '@/components/ui';
import { autoTracerColour, cableMode, cableSecondColour, clearCableStyle, setCableMode, type CableMode } from '@/modules/diagram/wire-style';
import { STANDARD_IDS, tables, type StandardId } from '@/modules/electrical';
import {
	PORT_COLOUR_KINDS,
	resolvePortColour,
	standardDefaults,
	updateDiagramDefaults,
	WIRE_COLOUR_STANDARDS,
	type Currency,
	type DiagramDefaults,
	type WireColourStandard
} from './store';
import { TourLevelSection } from './TourLevelSection';
import { useDiagramDefaults } from './useDiagramDefaults';

const CURRENCY_OPTIONS: { id: Currency; label: string }[] = [
	{ id: 'gbp', label: '£ GBP' },
	{ id: 'usd', label: '$ USD' },
	{ id: 'eur', label: '€ EUR' }
];
const TEMPERATURE_RATINGS = [60, 75, 90, 105];
const COLOUR_GROUPS: { label: string; kinds: string[] }[] = [
	{ label: 'DC', kinds: ['DC+', 'DC-'] },
	{ label: 'Solar (PV)', kinds: ['PV+', 'PV-'] },
	{ label: 'AC', kinds: ['L', 'L1', 'L2', 'L3', 'N'] },
	{ label: 'Earth and bonding', kinds: ['EARTH'] },
	{ label: 'Signal', kinds: ['SIG'] },
	{ label: 'Data', kinds: ['VE.Bus', 'VE.Can', 'VE.Direct', 'NMEA2000', 'ETHERNET', 'USB', 'HDMI', 'OPEN'] }
];
const KIND_LABELS: Record<string, string> = { EARTH: 'Earth (PE, GND)', SIG: 'SIG, SENSE', OPEN: 'Open' };

// A colour input only takes #rrggbb, and the standards are written as hsl().
function toHex(colour: string): string {
	if (colour.startsWith('#')) return colour;
	const match = /hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/.exec(colour);
	if (!match) return '#808080';
	const hue = Number(match[1]);
	const saturation = Number(match[2]) / 100;
	const lightness = Number(match[3]) / 100;
	const channel = (shift: number) => {
		const k = (shift + hue / 30) % 12;
		const value = lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
		return Math.round(value * 255)
			.toString(16)
			.padStart(2, '0');
	};
	return `#${channel(0)}${channel(8)}${channel(4)}`;
}

function NumberSetting(props: { label: string; hint?: string; value: number; onChange: (value: number) => void; className?: string }) {
	const { label, hint, value, onChange } = props;
	return (
		<Field label={label} {...(hint ? { hint } : {})}>
			<CommitInput
				aria-label={label}
				type="number"
				value={String(value)}
				onCommit={(next) => {
					const parsed = Number(next);
					if (next.trim() !== '' && Number.isFinite(parsed)) onChange(parsed);
				}}
			/>
		</Field>
	);
}

function StandardPrompt(props: { standard: StandardId; onChoose: (apply: boolean) => void; onCancel: () => void }) {
	const { standard, onChoose, onCancel } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const info = tables.standards[standard];
	const method = info.methods.find((candidate) => candidate.id === info.defaultMethodId);
	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);
	return (
		<dialog
			ref={dialogRef}
			aria-labelledby="standard-title"
			onClose={onCancel}
			className="bg-card text-foreground m-auto w-full max-w-md rounded-lg p-6 shadow-xl backdrop:bg-black/40"
		>
			<h2 id="standard-title" className="font-display text-lg font-semibold">
				Apply {info.shortLabel} defaults?
			</h2>
			<p className="mt-2 text-sm">Switching to {info.label}. Apply its recommended defaults?</p>
			<p className="text-muted-foreground mt-2 text-sm">
				Cable {info.defaultTempRating ?? 90}°C, ambient {info.defaultAmbientC}°C, bundling 1, {method?.label ?? info.defaultMethodId}, voltage drop{' '}
				{info.voltageDrop.nonCritical}%.
			</p>
			<p className="text-muted-foreground mt-2 text-sm">Choose "Keep my values" to swap the standard but leave your derating as it is.</p>
			<div className="mt-5 flex justify-end gap-2">
				<Button onClick={() => onChoose(false)}>Keep my values</Button>
				<Button variant="primary" onClick={() => onChoose(true)}>
					Apply defaults
				</Button>
			</div>
		</dialog>
	);
}

function PortColourRow(props: { kind: string; defaults: DiagramDefaults }) {
	const { kind, defaults } = props;
	const label = KIND_LABELS[kind] ?? kind;
	const custom = defaults.portColorOverrides[kind];
	const setColour = (colour: string | null) => {
		const { [kind]: _old, ...rest } = defaults.portColorOverrides;
		updateDiagramDefaults({ portColorOverrides: colour ? { ...rest, [kind]: colour } : rest });
	};
	const own = resolvePortColour(kind, defaults);
	const mode = cableMode(kind, defaults.cableStyles);
	const second = cableSecondColour(kind, defaults.cableStyles);
	const hasStyle = !!second || mode !== cableMode(kind, {});
	const reset = () => {
		const { [kind]: _old, ...rest } = defaults.portColorOverrides;
		updateDiagramDefaults({ portColorOverrides: rest, cableStyles: clearCableStyle(defaults.cableStyles, kind) });
	};
	const setMode = (next: CableMode) => updateDiagramDefaults({ cableStyles: setCableMode(defaults.cableStyles, kind, next, next === 'striped' ? (second ?? toHex(autoTracerColour(own))) : undefined) });
	const setSecond = (colour: string | null) =>
		updateDiagramDefaults({ cableStyles: mode === 'striped' ? setCableMode(defaults.cableStyles, kind, 'striped', colour ?? undefined) : setCableMode(defaults.cableStyles, kind, 'tracer', colour ?? '') });
	const sharesColour = !!custom && PORT_COLOUR_KINDS.some((other) => other !== kind && toHex(resolvePortColour(other, defaults)) === toHex(own));
	return (
		<div className="flex flex-wrap items-center gap-2 text-sm">
			<input
				type="color"
				aria-label={`${label} colour`}
				className="border-border h-7 w-9 shrink-0 cursor-pointer rounded border bg-transparent"
				value={toHex(resolvePortColour(kind, defaults))}
				onChange={(event) => setColour(event.target.value)}
			/>
			<span className="min-w-0 flex-1 truncate">{label}</span>
			{sharesColour ? (
				<span role="img" aria-label="Shares a colour with another port" title="Another port uses this colour. They'll be indistinguishable on the diagram." className="text-destructive text-xs">
					!
				</span>
			) : null}
			<select aria-label={`${label} cable`} className="border-border bg-background h-7 rounded border px-1 text-xs" value={mode} onChange={(event) => setMode(event.target.value as CableMode)}>
				<option value="solid">Solid</option>
				<option value="tracer">Tracer</option>
				<option value="striped">Bands</option>
			</select>
			{mode === 'solid' ? null : (
				<input
					type="color"
					aria-label={`${label} ${mode === 'tracer' ? 'tracer' : 'bands'} colour`}
					title={mode === 'tracer' && !second ? 'Auto tracer (a lighter shade of the cable)' : undefined}
					className="border-border h-7 w-7 shrink-0 cursor-pointer rounded border bg-transparent"
					value={second ?? toHex(autoTracerColour(own))}
					onChange={(event) => setSecond(event.target.value)}
				/>
			)}
			{mode === 'tracer' && second ? (
				<button type="button" className="text-muted-foreground text-xs hover:underline" onClick={() => setSecond(null)}>
					Auto
				</button>
			) : null}
			{custom || hasStyle ? (
				<button type="button" className="text-muted-foreground text-xs hover:underline" onClick={reset}>
					Reset
				</button>
			) : null}
		</div>
	);
}

/** What every diagram starts from. Individual wires can still be changed in the editor. */
export function DiagramDefaultsSection() {
	const defaults = useDiagramDefaults();
	const [pendingStandard, setPendingStandard] = React.useState<StandardId | null>(null);
	const standard = tables.standards[defaults.installationStandard];
	const colourStandard = WIRE_COLOUR_STANDARDS.find((candidate) => candidate.id === defaults.wireColorStandard);
	const dropPresets = standard.voltageDrop.presets;
	const isPresetDrop = dropPresets.includes(defaults.allowedVoltageDrop);
	const hasCustomColours = Object.keys(defaults.portColorOverrides).length > 0 || Object.keys(defaults.cableStyles).length > 0;
	const known = new Set(COLOUR_GROUPS.flatMap((group) => group.kinds));
	const extraKinds = PORT_COLOUR_KINDS.filter((kind) => !known.has(kind));

	const chooseStandard = (apply: boolean) => {
		if (!pendingStandard) return;
		updateDiagramDefaults(apply ? standardDefaults(pendingStandard) : { installationStandard: pendingStandard });
		setPendingStandard(null);
	};

	return (
		<section aria-labelledby="defaults-title">
			<h2 id="defaults-title" className="font-display text-lg font-semibold">
				Default diagram settings
			</h2>
			<p className="text-muted-foreground mb-4 text-sm">Applied to every diagram. Individual wires can be changed in the editor.</p>

			<label className="mb-4 flex items-start gap-2 text-sm">
				<input
					type="checkbox"
					className="mt-1"
					checked={defaults.autoSizingEnabled}
					onChange={(event) => updateDiagramDefaults({ autoSizingEnabled: event.target.checked })}
				/>
				<span>
					<span className="font-medium">Enable auto wire sizing</span>
					<span className="text-muted-foreground block text-xs">Work out wire gauges automatically from current and voltage drop.</span>
				</span>
			</label>

			<div className="grid max-w-3xl gap-4 sm:grid-cols-2">
				<Field label="Installation standard" hint="Drives the ampacity tables, voltage-drop targets and citations beside every calculation.">
					<select
						className={inputClass}
						value={defaults.installationStandard}
						onChange={(event) => setPendingStandard(event.target.value as StandardId)}
					>
						{STANDARD_IDS.map((id) => (
							<option key={id} value={id}>
								{tables.standards[id].label}
							</option>
						))}
					</select>
				</Field>
				<Field label="Unit system">
					<select
						className={inputClass}
						value={defaults.unitSystem}
						onChange={(event) => {
							const unitSystem = event.target.value as DiagramDefaults['unitSystem'];
							updateDiagramDefaults({ unitSystem, preferredUnit: unitSystem === 'imperial' ? 'AWG' : 'mm2' });
						}}
					>
						<option value="metric">Metric</option>
						<option value="imperial">Imperial</option>
					</select>
				</Field>
				<Field label="Default voltage drop limit">
					<div className="flex gap-2">
						<select
							className={inputClass}
							value={isPresetDrop ? String(defaults.allowedVoltageDrop) : 'custom'}
							onChange={(event) => {
								if (event.target.value !== 'custom') updateDiagramDefaults({ allowedVoltageDrop: Number(event.target.value) });
							}}
						>
							{dropPresets.map((preset) => (
								<option key={preset} value={preset}>
									{preset}%{standard.voltageDrop.presetLabels[String(preset)] ? ` (${standard.voltageDrop.presetLabels[String(preset)]})` : ''}
								</option>
							))}
							<option value="custom">Custom</option>
						</select>
						{isPresetDrop ? null : (
							<CommitInput
								aria-label="Custom voltage drop percent"
								type="number"
								className="w-20"
								value={String(defaults.allowedVoltageDrop)}
								onCommit={(next) => {
									const parsed = Number(next);
									if (parsed > 0) updateDiagramDefaults({ allowedVoltageDrop: parsed });
								}}
							/>
						)}
					</div>
				</Field>
				<Field label="Currency" hint="Used for estimated costs, the parts list and exported spreadsheets.">
					<select
						className={inputClass}
						value={defaults.currency}
						onChange={(event) => updateDiagramDefaults({ currency: event.target.value as Currency })}
					>
						{CURRENCY_OPTIONS.map((option) => (
							<option key={option.id} value={option.id}>
								{option.label}
							</option>
						))}
					</select>
				</Field>
				<Field label="Wire colour standard" {...(colourStandard ? { hint: colourStandard.description } : {})}>
					<select
						className={inputClass}
						value={defaults.wireColorStandard}
						onChange={(event) => updateDiagramDefaults({ wireColorStandard: event.target.value as WireColourStandard })}
					>
						{WIRE_COLOUR_STANDARDS.map((option) => (
							<option key={option.id} value={option.id}>
								{option.label}
							</option>
						))}
					</select>
				</Field>
				{defaults.wireColorStandard === 'abyc' ? (
					<Field label="DC negative colour" hint="Colours only. Sizing, fusing and validation are unchanged.">
						<select
							className={inputClass}
							value={defaults.dcNegativeColor}
							onChange={(event) => updateDiagramDefaults({ dcNegativeColor: event.target.value as DiagramDefaults['dcNegativeColor'] })}
						>
							<option value="yellow">Yellow (boats, required by ABYC E-11)</option>
							<option value="black">Black (RV and automotive, SAE J1128)</option>
						</select>
					</Field>
				) : null}
			</div>

			<h3 className="font-display mt-8 text-base font-semibold">Advanced derating and appearance</h3>
			<p className="text-muted-foreground mb-4 text-sm">
				These are usually fine. Change them only if you regularly install in unusual conditions.
			</p>
			<div className="grid max-w-3xl gap-4 sm:grid-cols-2">
				<Field label="Default cable temperature rating" hint="Higher ratings allow smaller cables. 105°C is common for marine tinned cables.">
					<select
						className={inputClass}
						value={defaults.temperatureRating}
						onChange={(event) => updateDiagramDefaults({ temperatureRating: Number(event.target.value) })}
					>
						{TEMPERATURE_RATINGS.map((rating) => (
							<option key={rating} value={rating}>
								{rating}°C
							</option>
						))}
					</select>
				</Field>
				<NumberSetting
					label="Default ambient temperature (°C)"
					hint="Tables are rated at 30°C. Above that, conductors are derated."
					value={defaults.defaultAmbientTempC}
					onChange={(defaultAmbientTempC) => updateDiagramDefaults({ defaultAmbientTempC })}
				/>
				<NumberSetting
					label="Site minimum temperature (°C, solar)"
					hint="The coldest it gets at the site, used to check a solar string's voltage rise against the controller's limit. Doesn't affect wire or fuse sizing."
					value={defaults.siteMinTempC}
					onChange={(siteMinTempC) => updateDiagramDefaults({ siteMinTempC })}
				/>
				<Field label="Default bundled circuits" hint="Circuits sharing a conduit or bundle derate each other.">
					<select
						className={inputClass}
						value={defaults.defaultGroupedCircuits}
						onChange={(event) => updateDiagramDefaults({ defaultGroupedCircuits: Number(event.target.value) })}
					>
						{standard.derating.grouping.map((group) => (
							<option key={group.circuits} value={group.circuits}>
								{group.circuits === 1 ? '1 (none)' : `${group.circuits} (factor ${group.factor})`}
							</option>
						))}
					</select>
				</Field>
				<Field label="Default installation method" hint="How cables are installed sets the base ampacity. The reference method has a factor of 1.00.">
					<select
						className={inputClass}
						value={defaults.defaultInstallationMethod}
						onChange={(event) => updateDiagramDefaults({ defaultInstallationMethod: event.target.value })}
					>
						{standard.methods.map((method) => (
							<option key={method.id} value={method.id}>
								{method.label}
							</option>
						))}
					</select>
				</Field>
			</div>

			<h4 className="mt-6 text-sm font-medium">Sizing safety buffers</h4>
			<p className="text-muted-foreground mb-2 text-xs">
				Applied to source and load currents when sizing fuses and trunk wires. Defaults are 1.25 (continuous) and 1.10 (non-continuous). Lower values give smaller
				cables and fuses, so only change these if your standard allows it.
			</p>
			<div className="grid max-w-xl items-end gap-3 sm:grid-cols-3">
				<NumberSetting label="Continuous (sources)" value={defaults.continuousBuffer} onChange={(continuousBuffer) => updateDiagramDefaults({ continuousBuffer })} />
				<NumberSetting
					label="Non-continuous (loads)"
					value={defaults.nonContinuousBuffer}
					onChange={(nonContinuousBuffer) => updateDiagramDefaults({ nonContinuousBuffer })}
				/>
				<Button
					onClick={() => {
						const { continuousBuffer = 1.25, nonContinuousBuffer = 1.1 } = standardDefaults(defaults.installationStandard);
						updateDiagramDefaults({ continuousBuffer, nonContinuousBuffer });
					}}
				>
					Reset to defaults
				</Button>
			</div>

			<div className="mt-6 flex items-center justify-between gap-3">
				<h4 className="text-sm font-medium">Custom port and wire colours</h4>
				{hasCustomColours ? (
					<Button onClick={() => updateDiagramDefaults({ portColorOverrides: {}, cableStyles: {} })}>Reset all to {colourStandard?.shortLabel}</Button>
				) : null}
			</div>
			<p className="text-muted-foreground mb-3 text-xs">
				Wires take the colour of the ports they connect, so this recolours both. Anything you don't set stays on {colourStandard?.shortLabel}.
				{hasCustomColours ? ` Custom colours are no longer ${colourStandard?.shortLabel}-compliant.` : ''}
			</p>
			<div className="grid max-w-3xl gap-5 sm:grid-cols-2 lg:grid-cols-3">
				{[...COLOUR_GROUPS, ...(extraKinds.length > 0 ? [{ label: 'Other', kinds: extraKinds }] : [])].map((group) => (
					<div key={group.label}>
						<h5 className="text-muted-foreground mb-1 text-xs font-medium">{group.label}</h5>
						<div className="flex flex-col gap-1.5">
							{group.kinds.map((kind) => (
								<PortColourRow key={kind} kind={kind} defaults={defaults} />
							))}
						</div>
					</div>
				))}
			</div>

			<div className="mt-6">
				<Button onClick={() => updateDiagramDefaults(standardDefaults(defaults.installationStandard))}>Reset units, limits and wire colours to {standard.shortLabel} defaults</Button>
			</div>

			<TourLevelSection />

			{pendingStandard ? (
				<StandardPrompt standard={pendingStandard} onChoose={chooseStandard} onCancel={() => setPendingStandard(null)} />
			) : null}
		</section>
	);
}
