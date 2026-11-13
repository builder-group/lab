import { Link } from '@tanstack/react-router';
import React from 'react';
import { CircuitOffer } from '../draw/CircuitOffer';
import { useStartingVoltage } from '../shell';
import { Button, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import type { StandardId } from '@/modules/electrical';
import {
	ambientPresets,
	ambientRange,
	bundlingOptions,
	conductorCount,
	getStandard,
	insulationOptions,
	standardProfile,
	WIRE_LOAD_TYPES
} from '../logic/standards';
import {
	comparisonRows,
	largestCableLabel,
	resolveWireConditions,
	round2,
	sizeWire,
	type WireSizeResult
} from '../logic/wireSize';
import {
	AmountField,
	CableRunField,
	CalculatorColumns,
	CALCULATOR_STANDARDS,
	CalculatorShell,
	FieldBlock,
	Notice,
	OptionGroup,
	Panel,
	SliderField,
	useCableRun,
	useCalculatorSettings
} from '../shell';
import {
	celsiusToFahrenheit,
	fahrenheitToCelsius,
	formatLength,
	formatRating,
	formatTemperature
} from '../units';
import { StandardReferenceDialog } from './StandardReferenceDialog';

export function WireSizePage() {
	return (
		<CalculatorShell
			title="Wire size calculator"
			lead="What size cable do I need? Size the cable for any 12 V, 24 V or 48 V DC circuit to BS 7671, ABYC E-11 or the NEC, from its current, length and conditions."
			howItWorks={
				<>
					<p>
						Choosing the correct cable size is one of the most important safety decisions in any 12 V electrical system.{' '}
						<strong>Undersized cables overheat</strong> and can cause fires. This calculator sizes a cable two ways: by{' '}
						<strong>ampacity</strong> (how much current it can carry, from the standard's own tables) and by{' '}
						<strong>voltage drop</strong> (3% for lighting or 5% for other circuits under BS 7671; 3% for critical loads or 10%
						for the rest under ABYC E-11; 3% on a branch under the NEC), and recommends the larger. It also names the{' '}
						<strong>fuse</strong> for the circuit, and sizes the cable to carry it.
					</p>
					<p>
						Pick the <strong>standard</strong> you build to: BS 7671 / IEC 60364 in the UK, Europe and Australia, ABYC E-11 for
						boats in North America, or the NEC for US buildings. Then pick <strong>metric</strong> or <strong>imperial</strong>{' '}
						units. Every answer is sized on that standard's own table, in mm² or AWG, never converted from the other. It accounts
						for the conductor's insulation rating, how it is installed, the ambient temperature, the circuits bundled with it and
						the continuous-load margin. Under the NEC it also checks the rating of the terminals it lands on, before derating as
						well as after.
					</p>
				</>
			}
		>
			<WireSizeCalculator />
		</CalculatorShell>
	);
}

const WORKING_GROUPS = [
	{ category: 'circuit', title: 'The circuit' },
	{ category: 'conductor', title: 'The conductor and its conditions' },
	{ category: 'sizing', title: 'How the size was chosen' }
];

const LOAD_LABELS: Record<string, string> = { continuous: 'Continuous', 'non-continuous': 'Non-continuous' };

function WireSizeCalculator() {
	const { standard, system, wireUnit } = useCalculatorSettings();
	const [mode, setMode] = React.useState<'amps' | 'watts'>('amps');
	const [amps, setAmps] = React.useState(30);
	const [watts, setWatts] = React.useState(360);
	const startingVoltage = useStartingVoltage();
	const [voltage, setVoltage] = React.useState(startingVoltage);
	const [lengthM, setLengthM] = useCableRun(3);
	const [loadType, setLoadType] = React.useState('continuous');
	const [ratingChoice, setRatingChoice] = React.useState<number | null>(null);
	const [ambientChoice, setAmbientChoice] = React.useState<number | null>(null);
	const [methodChoice, setMethodChoice] = React.useState<string | null>(null);
	const [bundled, setBundled] = React.useState(1);
	const [dropChoice, setDropChoice] = React.useState(3);
	const [referenceOpen, setReferenceOpen] = React.useState(false);

	const profile = standardProfile(standard);
	const details = getStandard(standard);
	const conditions = resolveWireConditions(standard, {
		temperatureRating: ratingChoice,
		ambientC: ambientChoice,
		installationMethod: methodChoice,
		bundled,
		allowedVoltageDrop: dropChoice
	});
	const { temperatureRating, ambientC, installationMethod, groupedCircuits, allowedVoltageDrop } = conditions;
	const method = details.methods.find((candidate) => candidate.id === installationMethod) ?? details.methods[0];
	const circuitAmps = mode === 'amps' ? amps : watts / voltage;
	const continuous = loadType === 'continuous';

	const result = React.useMemo(
		() =>
			sizeWire({
				standard,
				wireUnit,
				amps: circuitAmps,
				voltage,
				lengthM,
				allowedVoltageDrop,
				temperatureRating,
				ambientC,
				groupedCircuits,
				installationMethod,
				continuous
			}),
		[standard, wireUnit, circuitAmps, voltage, lengthM, allowedVoltageDrop, temperatureRating, ambientC, groupedCircuits, installationMethod, continuous]
	);
	const { guide } = result;
	const margin = Math.round((guide.loadMultiplier - 1) * 100);

	const imperial = system === 'imperial';
	const toDisplayTemp = (celsius: number): number => Math.round(imperial ? celsiusToFahrenheit(celsius) : celsius);
	const range = ambientRange(standard, temperatureRating);
	const bundling = bundlingOptions(standard);
	const insulation = insulationOptions(standard);
	const standardLabel = CALCULATOR_STANDARDS.find((option) => option.id === standard)?.label ?? '';
	const loadDescription = WIRE_LOAD_TYPES.find((row) => row.id === loadType)?.description;
	const ambientFactorText =
		guide.ambientFactor < 1 ? 'reduced capacity' : guide.ambientFactor > 1 ? 'extra capacity' : 'reference';

	const methodHint = method?.ampacity
		? `${method.description} Uses ${method.citation}.`
		: method?.maxAmpacityColumnC
			? `${method.description} Capped at the ${method.maxAmpacityColumnC}°C column.`
			: `${method?.description ?? ''} Factor ${(method?.factor ?? 1).toFixed(2)}.`;

	const inputs = (
		<>
			<Panel title="The circuit">
				<div className="space-y-5">
					<FieldBlock label="I know my…" hint={mode === 'watts' ? `= ${round2(watts / voltage)} A at ${voltage} V` : undefined}>
						<OptionGroup
							label="Input mode"
							hideLabel
							fill
							value={mode}
							onChange={setMode}
							options={[
								{ id: 'amps' as const, label: 'Amps' },
								{ id: 'watts' as const, label: 'Watts' }
							]}
						/>
						{mode === 'amps' ? (
							<SliderField
								label="Circuit current, amps"
								hideLabel
								value={amps}
								onChange={setAmps}
								min={1}
								max={500}
								inputMin={0.1}
								inputMax={2000}
								decimals={1}
								unit="A"
							/>
						) : (
							<SliderField
								label="Load, watts"
								hideLabel
								value={watts}
								onChange={setWatts}
								min={5}
								max={5000}
								step={5}
								inputMin={1}
								inputMax={50000}
								decimals={0}
								unit="W"
							/>
						)}
					</FieldBlock>
					<FieldBlock label="System voltage">
						<OptionGroup
							label="System voltage"
							hideLabel
							fill
							value={voltage}
							onChange={setVoltage}
							options={[12, 24, 48].map((volts) => ({ id: volts, label: `${volts} V` }))}
						/>
					</FieldBlock>
					<CableRunField label="One-way cable length" value={lengthM} onChange={setLengthM} />
					<FieldBlock
						label="Load type"
						info={`A continuous load (running 3 hours or more) is sized at ${continuous ? margin : 25}% above its current (${profile.continuousCitation}). An intermittent load still carries a ${continuous ? 10 : margin}% margin.`}
						hint={loadDescription}
					>
						<OptionGroup
							label="Load type"
							hideLabel
							fill
							value={loadType}
							onChange={setLoadType}
							options={WIRE_LOAD_TYPES.map((row) => ({ id: row.id, label: LOAD_LABELS[row.id] ?? row.label }))}
						/>
					</FieldBlock>
				</div>
			</Panel>
			<Panel
				title={`The cable and its installation · ${standardLabel}`}
				aside={
					<Button className="shrink-0" onClick={() => setReferenceOpen(true)}>
						Reference table
					</Button>
				}
			>
				<div className="space-y-5">
					<FieldBlock
						label="Insulation rating"
						info={`The temperature the cable's insulation is rated to, printed on its jacket. Higher-rated insulation carries more current. Each rating reads its own column of ${profile.ampacityCitation}.`}
						hint={insulation.find((option) => option.value === temperatureRating)?.description}
					>
						<OptionGroup
							label="Insulation temperature rating"
							hideLabel
							fill
							value={temperatureRating}
							onChange={setRatingChoice}
							options={insulation.map((option) => ({
								id: option.value,
								label: `${option.value}°C`,
								title: formatRating(option.value, system)
							}))}
						/>
					</FieldBlock>
					<FieldBlock
						label="Installation method"
						info={`How the cable is run sets how well it sheds heat. ${details.shortLabel}'s tables are rated at its reference method (${(details.methods[0]?.label ?? '').replace(/ \(.*\)$/, '')}); the rest carry more or less.`}
						hint={methodHint}
					>
						<select
							aria-label="Installation method"
							className={inputClass}
							value={installationMethod}
							onChange={(event) => setMethodChoice(event.target.value)}
						>
							{details.methods.map((option) => (
								<option key={option.id} value={option.id}>
									{option.label}
								</option>
							))}
						</select>
					</FieldBlock>
					<AmountField
						key={`${system}-${temperatureRating}`}
						label="Ambient temperature"
						info={`${profile.ambientCitation}. The hotter the air around a cable, the less current it can carry. An engine space runs at ${formatTemperature(50, system)} to ${formatTemperature(60, system)}; a sunny roof or a locker beside a heater can too. Up to ${formatTemperature(range.max, system)} for ${temperatureRating} °C insulation. Past that the standard does not rate it.`}
						value={toDisplayTemp(ambientC)}
						onChange={(value) => setAmbientChoice(imperial ? Math.round(fahrenheitToCelsius(value) * 10) / 10 : value)}
						presets={ambientPresets(standard, temperatureRating).map(toDisplayTemp)}
						unit={imperial ? '°F' : '°C'}
						min={toDisplayTemp(range.min)}
						max={Math.floor(imperial ? celsiusToFahrenheit(range.max) : range.max)}
						hint={`Factor ×${round2(guide.ambientFactor)} (${ambientFactorText})`}
					/>
					{bundling ? (
						<AmountField
							key={standard}
							label="Circuits bundled together"
							info={`${profile.groupingCitation}. Circuits run together in a loom, trunking or conduit shed heat less well, so each carries less. Count this circuit as one. ${
								bundling.counts === 'conductors'
									? 'The NEC counts current-carrying conductors: two for each DC or single-phase circuit.'
									: `The table stops at ${bundling.max}; a larger bundle derates further.`
							}`}
							value={groupedCircuits}
							onChange={setBundled}
							presets={bundling.presets}
							presetLabel={(preset) => (preset === 1 ? 'On its own' : `${preset}`)}
							unit={groupedCircuits === 1 ? 'circuit' : 'circuits'}
							min={1}
							max={bundling.max}
							hint={[
								bundling.counts === 'conductors'
									? `${conductorCount(groupedCircuits)} current-carrying conductors, up to three need no adjustment`
									: null,
								`Factor ×${round2(guide.groupingFactor)}`
							]
								.filter(Boolean)
								.join(' · ')}
						/>
					) : (
						<FieldBlock label="Circuits bundled together">
							<p className="text-muted-foreground text-xs">{profile.bundlingNote}</p>
						</FieldBlock>
					)}
					<FieldBlock
						label="Max voltage drop"
						info={`${profile.vdCitation} Use ${profile.vdTargets[0]?.value}% for the most conservative sizing.`}
						hint={profile.vdTargets.find((target) => target.value === allowedVoltageDrop)?.label}
					>
						<OptionGroup
							label="Max voltage drop"
							hideLabel
							fill
							value={allowedVoltageDrop}
							onChange={setDropChoice}
							options={profile.vdTargets.map((target) => ({ id: target.value, label: `${target.value}%`, title: target.label }))}
						/>
					</FieldBlock>
					<div className="border-border text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-3 text-xs">
						<span>Combined derating:</span>
						<span className="text-foreground font-mono">
							Ct({round2(guide.ambientFactor)}) × Cg({round2(guide.groupingFactor)})
							{guide.methodFactor !== 1 ? ` × Cm(${round2(guide.methodFactor)})` : ''} = ×{round2(guide.combinedDerating)}
						</span>
						<span>
							Insulation: <span className="text-foreground font-medium">{formatRating(temperatureRating, system)}</span>
						</span>
						<span>
							Method: <span className="text-foreground font-medium">{guide.methodLabel}</span>
						</span>
						{guide.combinedDerating < 0.7 ? <Chip accent>Significant derating</Chip> : null}
					</div>
				</div>
			</Panel>
		</>
	);

	return (
		<div className="space-y-6">
			<CalculatorColumns
				inputs={inputs}
				results={
					<div className="space-y-4 md:sticky md:top-4">
						<ResultCard result={result} standardName={profile.name} voltage={voltage} wireUnit={wireUnit} />
						{result.guide.sizing.suggestedSize ? (
							<CircuitOffer
								title="Your circuit, drawn in Wireframed"
								body="The battery, the fuse, your load and the cable you just sized. Open it to wire in the rest of your system."
								summary={`${circuitAmps} A at ${voltage} V${result.fuse ? `, ${result.fuse.ratingA} A fuse` : ''}`}
								spec={{
									kind: 'circuit',
									voltage,
									amps: circuitAmps,
									lengthM,
									continuous: loadType === 'continuous',
									fuse: result.fuse ? { family: result.fuse.family, ratingA: result.fuse.ratingA } : undefined,
									cableMm2: result.guide.sizing.suggestedSize,
									cableUnit: wireUnit,
									cable: {
										voltageDropOverride: allowedVoltageDrop,
										tempRatingOverride: temperatureRating,
										ambientTempOverride: ambientC,
										groupedCircuitsOverride: groupedCircuits,
										installationMethodOverride: installationMethod
									}
								}}
							/>
						) : null}
					</div>
				}
			/>
			<ComparisonTable
				result={result}
				column={conditions.ampacityColumn}
				target={allowedVoltageDrop}
				showMm2={wireUnit === 'AWG'}
			/>
			<WireBreakdown
				result={result}
				mode={mode}
				watts={watts}
				voltage={voltage}
				lengthM={lengthM}
				groupedCircuits={groupedCircuits}
				ambientC={ambientC}
				target={allowedVoltageDrop}
				column={conditions.ampacityColumn}
				methodCitation={method?.citation ?? ''}
				tableCitation={method?.ampacity?.citation ?? profile.ampacityCitation}
				standard={standard}
				continuous={continuous}
			/>
			<Safety standard={standard} />
			<References
				standard={standard}
				tableCitation={method?.ampacity?.citation ?? profile.ampacityCitation}
				methodCitation={method?.citation ?? ''}
			/>
			{referenceOpen ? (
				<StandardReferenceDialog
					onClose={() => setReferenceOpen(false)}
					standardId={standard}
					highlightMetric={wireUnit === 'mm2' ? (result.guide.sizing.suggestedSize ?? undefined) : undefined}
					highlightAwg={
						wireUnit === 'AWG'
							? result.guide.rows.find((row) => Math.abs(row.mm2 - (result.guide.sizing.suggestedSize ?? -1)) < 0.01)?.label.replace(' AWG', '')
							: undefined
					}
					initialRating={temperatureRating}
					effectiveAmbientC={ambientC}
					effectiveCircuits={groupedCircuits}
					effectiveMethodId={installationMethod}
				/>
			) : null}
		</div>
	);
}

function Chip(props: { accent?: boolean; children: React.ReactNode }) {
	const { accent = false, children } = props;
	return (
		<span
			className={cn(
				'rounded-full border px-2 py-0.5 text-xs',
				accent ? 'border-primary/40 bg-primary/10 text-foreground' : 'border-border text-muted-foreground'
			)}
		>
			{children}
		</span>
	);
}

function ResultCard(props: { result: WireSizeResult; standardName: string; voltage: number; wireUnit: 'mm2' | 'AWG' }) {
	const { result, standardName, voltage, wireUnit } = props;
	const { guide, fuse, exceeds, minimumSetsSize, ampacityLimits, dropLimits, rule } = result;
	const { sizing } = guide;
	const metricNote = wireUnit === 'AWG' && sizing.suggestedSize !== null ? ` (${round2(sizing.suggestedSize)} mm²)` : '';
	const ampacityIsLimit = ampacityLimits && !minimumSetsSize;
	return (
		<section aria-label="Result" className="border-border border-l-primary bg-primary/5 space-y-3 rounded-lg border border-l-2 p-4">
			<div>
				<p className="text-muted-foreground text-xs font-medium">Sized to {standardName}</p>
				<h2 className="font-display mt-1 text-lg font-semibold">
					{exceeds ? 'No single cable is big enough' : `Recommended: ${sizing.suggestedSizeDisplay}${metricNote}`}
				</h2>
				<p className="text-muted-foreground mt-1 text-sm">
					{fuse ? (
						<>
							Fuse it at <strong className="text-foreground">{fuse.ratingA} A</strong> ({fuse.label}). The cable is sized to carry
							it.
						</>
					) : (
						"No single fuse in the fuse calculator's families covers this circuit."
					)}
				</p>
				<p className="text-muted-foreground mt-1 text-sm">
					Derated capacity: {sizing.ampacity !== null ? `${round2(sizing.ampacity)} A` : '—'} • Voltage drop at {guide.designCurrent}{' '}
					A:{' '}
					{sizing.voltageDropPercent !== null
						? `${round2((sizing.voltageDropPercent / 100) * voltage)} V (${round2(sizing.voltageDropPercent)}%)`
						: '—'}
				</p>
			</div>
			<div className="flex flex-wrap gap-2">
				{sizing.ampacitySizeDisplay ? (
					<Chip accent={ampacityIsLimit}>
						Ampacity: {sizing.ampacitySizeDisplay}
						{ampacityIsLimit ? ' · limiting' : ''}
					</Chip>
				) : null}
				{sizing.voltageDropSizeDisplay ? (
					<Chip accent={dropLimits}>
						Voltage drop: {sizing.voltageDropSizeDisplay}
						{dropLimits ? ' · limiting' : ''}
					</Chip>
				) : null}
			</div>
			{exceeds ? (
				<Notice tone="warning">
					Beyond the largest single cable ({largestCableLabel(wireUnit)}). Shorten the run, raise the system voltage, or run cables in
					parallel, sized and fused as a set, which this calculator does not do.
				</Notice>
			) : minimumSetsSize ? (
				<Notice tone="success">Both requirements are met by something smaller: {rule} sets the size.</Notice>
			) : (
				<Notice tone="success">Passes both ampacity and voltage drop.</Notice>
			)}
			{sizing.warning ? <Notice tone="warning">{sizing.warning}</Notice> : null}
		</section>
	);
}

function ComparisonTable(props: { result: WireSizeResult; column: number; target: number; showMm2: boolean }) {
	const { result, column, target, showMm2 } = props;
	const { guide } = result;
	const rows = comparisonRows(guide.rows);
	if (rows.length === 0) return null;
	const headClass = 'text-muted-foreground px-3 py-2 text-left text-xs font-medium whitespace-nowrap';
	const cellClass = 'px-3 py-1.5 whitespace-nowrap';
	return (
		<section className="border-border bg-card overflow-hidden rounded-lg border">
			<h2 className="font-display border-border border-b px-4 py-2 text-sm font-semibold">
				Cable comparison at {guide.designCurrent} A
			</h2>
			<div className="overflow-x-auto">
				<table className="w-full text-sm">
					<thead>
						<tr>
							<th className={headClass}>Size</th>
							<th className={headClass}>Table amps ({column} °C)</th>
							<th className={headClass}>Derated</th>
							<th className={headClass}>Ampacity</th>
							<th className={headClass}>V-drop</th>
							<th className={headClass}>Drop %</th>
							<th className={headClass}>Within target</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<tr
								key={row.label}
								className={cn(
									'border-border/60 border-t',
									Math.abs(row.mm2 - (guide.sizing.suggestedSize ?? -1)) < 0.01 && 'bg-primary/10 font-medium'
								)}
							>
								<td className={cn(cellClass, 'font-mono')}>
									{row.label}
									{showMm2 ? ` (${round2(row.mm2)} mm²)` : ''}
								</td>
								<td className={cellClass}>{row.baseAmpacity !== null ? `${row.baseAmpacity} A` : '—'}</td>
								<td className={cellClass}>{row.deratedAmpacity !== null ? `${round2(row.deratedAmpacity)} A` : '—'}</td>
								<td className={cn(cellClass, row.passesAmpacity ? 'text-success' : 'text-destructive')}>
									{row.passesAmpacity ? 'Pass' : 'Fail'}
								</td>
								<td className={cellClass}>{round2(row.voltageDropVolts)} V</td>
								<td className={cellClass}>{round2(row.voltageDropPercent)}%</td>
								<td className={cn(cellClass, row.passesVoltageDrop ? 'text-success' : 'text-destructive')}>
									{row.passesVoltageDrop ? `≤${target}%` : `Over ${target}%`}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</section>
	);
}

function Step(props: { title: string; children: React.ReactNode }) {
	const { title, children } = props;
	return (
		<div className="space-y-1">
			<h3 className="text-sm font-medium">{title}</h3>
			<div className="text-muted-foreground space-y-1 text-xs">{children}</div>
		</div>
	);
}

function WireBreakdown(props: {
	result: WireSizeResult;
	mode: 'amps' | 'watts';
	watts: number;
	voltage: number;
	lengthM: number;
	groupedCircuits: number;
	ambientC: number;
	target: number;
	column: number;
	methodCitation: string;
	tableCitation: string;
	standard: StandardId;
	continuous: boolean;
}) {
	const { result, mode, watts, voltage, lengthM, groupedCircuits, ambientC, target, column, methodCitation, tableCitation, standard, continuous } = props;
	const { system, wireUnit } = useCalculatorSettings();
	const { guide, exceeds } = result;
	const { sizing } = guide;
	const profile = standardProfile(standard);
	const details = getStandard(standard);
	const margin = Math.round((guide.loadMultiplier - 1) * 100);
	const minimum = wireUnit === 'AWG' ? '16 AWG' : '1mm²';
	return (
		<details className="border-border bg-card rounded-lg border">
			<summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Calculation breakdown and methodology</summary>
			<div className="border-border space-y-4 border-t px-4 pt-4 pb-5">
				<Step title="Step 1: circuit current (Ib)">
					{mode === 'watts' ? (
						<p className="font-mono">
							Ib = P ÷ V = {watts} W ÷ {voltage} V = <strong>{round2(guide.circuitCurrent)} A</strong>
						</p>
					) : (
						<p className="font-mono">
							Ib = <strong>{guide.circuitCurrent} A</strong> (direct input)
						</p>
					)}
				</Step>
				<Step title="Step 2: the fuse, then the design current">
					<p className="font-mono">
						Load: ⌈Ib × {guide.loadMultiplier}⌉ = ⌈{round2(guide.circuitCurrent)} A × {guide.loadMultiplier}⌉ ={' '}
						{Math.ceil(guide.circuitCurrent * guide.loadMultiplier)} A
					</p>
					{guide.fuseRating !== null ? (
						<p className="font-mono">
							Fuse: the next rung at or above {round2(guide.circuitCurrent * guide.loadMultiplier)} A → {guide.fuseRating} A, and the
							cable must carry it
						</p>
					) : null}
					<p className="font-mono">
						I_design = <strong>{guide.designCurrent} A</strong>
						{guide.designCurrentFromFuse ? ', set by the fuse' : ''}
					</p>
					<p className="italic">
						{continuous
							? `${profile.continuousCitation}: a continuous load is sized at ${margin}% above its current.`
							: `An intermittent load: a ${margin}% margin, the same one the app applies to a DC appliance.`}{' '}
						A fuse may never be larger than the cable it protects, so where the fuse is the bigger figure the cable is sized for it.
					</p>
				</Step>
				<Step title="Step 3: required ampacity (after derating)">
					<p className="font-mono">
						I_required = I_design ÷ (Ct × Cg × Cm) = {guide.designCurrent} A ÷ {round2(guide.combinedDerating)} ={' '}
						<strong>{round2(guide.requiredAmpacity)} A</strong>
					</p>
					<p>
						• Ct (ambient, {formatTemperature(ambientC, system)}): <strong>{round2(guide.ambientFactor)}</strong>, {profile.ambientCitation}
					</p>
					<p>
						• Cg (bundling, {groupedCircuits === 1 ? 'run on its own' : `${groupedCircuits} circuits`}):{' '}
						<strong>{round2(guide.groupingFactor)}</strong>, {profile.groupingCitation}
					</p>
					<p>
						• Cm (installation, {guide.methodLabel}): <strong>{round2(guide.methodFactor)}</strong>, {methodCitation}
					</p>
					<p>
						• Ampacity table: <strong>{column} °C column</strong>, {tableCitation}
					</p>
				</Step>
				<Step title="Step 4: ampacity selection">
					<p>
						Smallest cable that clears {guide.designCurrent} A once derated: <strong>{sizing.ampacitySizeDisplay ?? '—'}</strong>
					</p>
				</Step>
				<Step title="Step 5: voltage drop check">
					<p className="font-mono">V_drop = I_design × ρ × L_roundtrip ÷ A</p>
					<p>
						Round-trip length = 2 × {formatLength(lengthM, system)} = <strong>{formatLength(guide.roundTripLengthM, system)}</strong>.
						Copper resistivity ρ is taken at <strong>{formatTemperature(guide.voltageDropConductorTempC, system)}</strong>,{' '}
						{guide.voltageDropConductorTempCitation}. The drop is worked at the design current, which is more than the circuit normally
						draws, so the real drop is smaller.
					</p>
					<p className="font-mono">
						Voltage drop requires <strong>{sizing.voltageDropSizeDisplay ?? '—'}</strong> for ≤{target}%
						{sizing.voltageDropPercent !== null ? (
							<>
								, the recommended cable drops <strong>{round2(sizing.voltageDropPercent)}%</strong>
							</>
						) : null}
					</p>
					<p className="italic">{profile.vdCitation}</p>
				</Step>
				<div className="border-border border-t pt-3">
					<Step title="Step 6: final selection">
						<p>
							The recommended cable is the <strong>larger of the ampacity and voltage drop requirements</strong>, never below the minimum
							for DC power wiring ({minimum}
							{details.minimumConductor ? `, or ${details.minimumConductor.awg} AWG under ${details.shortLabel}` : ''}). That keeps the
							cable from both overheating and losing too many volts.
						</p>
						<p>
							Ampacity requires: {sizing.ampacitySizeDisplay ?? '—'} • Voltage drop requires: {sizing.voltageDropSizeDisplay ?? '—'} →{' '}
							<strong>Use {exceeds ? 'parallel cables' : sizing.suggestedSizeDisplay}</strong>
						</p>
					</Step>
				</div>
				{sizing.assumptions.length > 0 ? (
					<div className="border-border space-y-3 border-t pt-3">
						<h3 className="text-sm font-medium">The engine's working, line by line</h3>
						{WORKING_GROUPS.map((group) => {
							const lines = sizing.assumptions.filter((line) => line.category === group.category);
							return lines.length === 0 ? null : (
								<div key={group.category} className="space-y-1">
									<p className="text-muted-foreground text-xs font-medium">{group.title}</p>
									<ul className="text-muted-foreground list-inside list-disc space-y-0.5 text-xs">
										{lines.map((line, index) => (
											<li key={index}>{line.text}</li>
										))}
									</ul>
								</div>
							);
						})}
					</div>
				) : null}
			</div>
		</details>
	);
}

function Safety(props: { standard: StandardId }) {
	const { standard } = props;
	return (
		<Notice tone="warning" title="Before you buy cable">
			<ul className="text-muted-foreground list-inside list-disc space-y-0.5 text-xs">
				{standard === 'nec' ? (
					<>
						<li>
							Use building wire listed for the location: <strong className="text-foreground">THHN/THWN-2</strong> in conduit,{' '}
							<strong className="text-foreground">NM-B</strong> indoors, <strong className="text-foreground">UF-B</strong> or a wet-rated
							conductor outside, and pick the matching method above.
						</li>
						<li>
							The NEC is enforced by your local inspector, who may have amended it. A permit and an inspection are usually required; check
							before you start.
						</li>
					</>
				) : (
					<>
						<li>
							Use <strong className="text-foreground">finely stranded, flexible copper cable</strong> in a vehicle or boat (IEC Class 5, or
							ABYC Type 2/3 boat cable), never solid-core house wire.
						</li>
						<li>
							Engine bay and other hot runs need <strong className="text-foreground">high-temperature insulation</strong> (90 °C or more:
							XLPE, TXL, 105 °C boat cable), not basic PVC, and the ambient set above.
						</li>
					</>
				)}
				<li>
					Fuse the cable at its source, as close to the battery as you can, rated{' '}
					<strong className="text-foreground">at or below what the cable carries</strong>. The fuse above is.
				</li>
				<li>Check the insulation rating printed on the cable you buy matches the one set above. A cable sold without one should be treated as 60 °C.</li>
				<li>
					These figures assume <strong className="text-foreground">copper conductors</strong>. Aluminium cable needs different sizing.
				</li>
				<li>
					Terminals, lugs and the devices at each end have current ratings of their own. A cable sized here can still be let down by a crimp
					or a terminal rated below it.
				</li>
				<li>The answer assumes copper conductors in good condition, correctly crimped. A poor crimp or an undersized terminal fails long before the cable does.</li>
			</ul>
		</Notice>
	);
}

function References(props: { standard: StandardId; tableCitation: string; methodCitation: string }) {
	const { standard, tableCitation, methodCitation } = props;
	const profile = standardProfile(standard);
	return (
		<Panel title="Standards and references">
			<ul className="text-muted-foreground list-inside list-disc space-y-0.5 text-xs">
				{standard === 'abyc' ? (
					<li>
						<strong className="text-foreground">ABYC E-11</strong>: AC and DC Electrical Systems on Boats
					</li>
				) : standard === 'nec' ? (
					<>
						<li>
							<strong className="text-foreground">NFPA 70 (NEC) 2023</strong>: National Electrical Code
						</li>
						<li>Conductor ampacity: Tables 310.16 (raceway, cable, buried) and 310.17 (free air), with the 310.15 ambient and bundling corrections</li>
					</>
				) : (
					<>
						<li>
							<strong className="text-foreground">BS 7671:2018+A2:2022</strong>: Requirements for Electrical Installations (IET Wiring
							Regulations, 18th Edition)
						</li>
						<li>
							<strong className="text-foreground">EN 1648-2</strong>: Leisure accommodation vehicles, 12 V DC electrical installations
						</li>
						<li>
							<strong className="text-foreground">IEC 60228</strong>: Conductors of insulated cables (Class 5 flexible)
						</li>
					</>
				)}
				<li>
					Ampacity: {tableCitation}, {profile.ampacityBasis}
				</li>
				<li>Installation method: {methodCitation}</li>
				<li>Temperature derating: {profile.ambientCitation}</li>
				{profile.offersBundling ? <li>Grouping derating: {profile.groupingCitation}</li> : null}
				<li>Continuous-load factor: {profile.continuousCitation}</li>
				<li>Voltage drop: {profile.vdCitation}</li>
				<li>These are the same tables Wireframed sizes a cable with on the canvas, so the calculator and the app agree.</li>
			</ul>
			<p className="text-muted-foreground mt-2 text-xs">
				For a fuse on its own, use the{' '}
				<Link to="/calculators/$slug" params={{ slug: 'fuse-size' }} className="text-primary hover:underline">
					fuse size calculator
				</Link>
				.
			</p>
		</Panel>
	);
}
