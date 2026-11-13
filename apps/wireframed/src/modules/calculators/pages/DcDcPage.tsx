import React from 'react';
import { CircuitOffer } from '../draw/CircuitOffer';
import { useStartingVoltage } from '../shell';
import { Button } from '@/components/ui';
import { DropTargetField, useDropTarget } from '../cable-run';
import { BANK_AH_PRESETS } from '../logic/battery-bank';
import { chargerLimits, CHARGER_RUNGS, DCDC_CHEMISTRIES, DEFAULT_BANK_RUN_M, DEFAULT_VEHICLE_RUN_M, recommendCharger, sizeDcDc, VEHICLE_VOLTAGE, type DcDcSide } from '../logic/dcdc';
import { fixed } from '../logic/format';
import { rankDcDcChargers } from '../logic/picks';
import { standardProfile } from '../logic/standards';
import { round2 } from '../logic/wireSize';
import { ProductPicks, useProductPicks } from '../ProductPicks';
import { AmountField, CableRunField, CalculatorShell, KeyValue, Meter, Notice, OptionGroup, Panel, SliderField, Stat, StatRow, useCableRun, useCalculatorSettings } from '../shell';
import { formatLength, formatRating, formatTemperature } from '../units';

const shortName = (label: string): string => label.replace(/\s*\(.*\)$/, '');

const LIMIT_LABELS: Record<string, string> = {
	alternator: 'Alternator capacity',
	battery: 'Battery charge rate',
	range: 'Largest charger in the range'
};

function SideRow(props: { label: string; side: DcDcSide }) {
	const { label, side } = props;
	const { system } = useCalculatorSettings();
	const length = formatLength(side.lengthM, system);
	return (
		<div className="space-y-1">
			<div className="flex flex-wrap items-baseline justify-between gap-x-3">
				<span className="text-muted-foreground text-xs font-medium">{label}</span>
				<span className="text-xs font-medium">
					{fixed(side.current, 1)} A · {side.cable} · {side.fuseAmps} A {side.fuseType}
					{side.fuseAtMax ? ' (no larger rung)' : ''}
				</span>
			</div>
			<p className="text-muted-foreground text-xs">
				{side.voltageDropPercent != null ? `${length} run, sized by ${side.cableRule} (${round2(side.voltageDropPercent)}% drop at the fuse's current).` : `${length} run, sized by ${side.cableRule}.`}
			</p>
		</div>
	);
}

function DcDcCharger() {
	const { system, standard, wireUnit } = useCalculatorSettings();
	const profile = standardProfile(standard);
	const firstChemistry = DCDC_CHEMISTRIES[0] as (typeof DCDC_CHEMISTRIES)[number];
	const startingVoltage = useStartingVoltage();
	const [batteryVoltage, setBatteryVoltage] = React.useState(startingVoltage);
	const [alternatorAmps, setAlternatorAmps] = React.useState(120);
	const [chemistryId, setChemistryId] = React.useState(firstChemistry.id);
	const [batteryAh, setBatteryAh] = React.useState(200);
	const [driveHours, setDriveHours] = React.useState(3);
	const [overriding, setOverriding] = React.useState(false);
	const [manualAmps, setManualAmps] = React.useState(50);
	const [vehicleRun, setVehicleRun] = useCableRun(DEFAULT_VEHICLE_RUN_M);
	const [bankRun, setBankRun] = useCableRun(DEFAULT_BANK_RUN_M);
	const [drop, setDrop] = useDropTarget();

	const chemistry = DCDC_CHEMISTRIES.find((option) => option.id === chemistryId) ?? firstChemistry;
	const limits = React.useMemo(() => chargerLimits({ alternatorAmps, batteryAh, maxChargeRate: chemistry.maxChargeRate }), [alternatorAmps, batteryAh, chemistry]);
	const recommendation = React.useMemo(
		() => recommendCharger({ alternatorAmps, batteryAh, maxChargeRate: chemistry.maxChargeRate, batteryVoltage }),
		[alternatorAmps, batteryAh, chemistry, batteryVoltage]
	);
	const recommended = recommendation.amps;
	const noneFits = recommended === null;
	const ranked = React.useMemo(
		() => (recommended != null ? rankDcDcChargers({ bankVoltage: batteryVoltage, vehicleVoltage: VEHICLE_VOLTAGE, targetA: recommended, maxA: recommended }) : []),
		[recommended, batteryVoltage]
	);
	const picks = useProductPicks(ranked);
	const picked = overriding ? null : (picks.selected?.entry ?? null);
	const chargerAmps = overriding ? manualAmps : (picked?.chargeCurrent ?? recommended ?? limits.recommended);

	const result = React.useMemo(
		() =>
			sizeDcDc({
				chargerAmps,
				batteryAh,
				driveHours,
				alternatorAmps,
				batteryVoltage,
				batteryTypeId: chemistry.id,
				vehicleLengthM: vehicleRun,
				bankLengthM: bankRun,
				allowedVoltageDrop: drop,
				installationStandard: standard,
				wireUnit
			}),
		[chargerAmps, batteryAh, driveHours, batteryVoltage, chemistry, alternatorAmps, vehicleRun, bankRun, drop, standard, wireUnit]
	);
	const percentTone = result.percentPerDrive > 60 ? 'success' : result.percentPerDrive > 30 ? 'primary' : 'destructive';

	return (
		<div className="space-y-6">
			<Panel title="Step 1: size your charger">
				<div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
					<SliderField
						label="Alternator output"
						info="Your vehicle alternator's rated output in amps, from the vehicle's handbook: typically 80–180 A for a van. A DC-DC charger should draw no more than about 35% of it."
						value={alternatorAmps}
						onChange={setAlternatorAmps}
						min={60}
						max={250}
						step={10}
						inputMin={30}
						inputMax={400}
						decimals={0}
						unit="A"
					/>
					<OptionGroup
						label="Leisure battery voltage"
						value={batteryVoltage}
						onChange={setBatteryVoltage}
						options={[
							{ id: 12, label: '12 V' },
							{ id: 24, label: '24 V' }
						]}
					/>
					<OptionGroup label="Leisure battery type" value={chemistryId} onChange={setChemistryId} options={DCDC_CHEMISTRIES.map((option) => ({ id: option.id, label: shortName(option.label) }))} />
					<AmountField label="Battery capacity" value={batteryAh} onChange={setBatteryAh} presets={BANK_AH_PRESETS} unit="Ah" min={10} max={5000} />
				</div>
			</Panel>

			<Panel title="Recommended DC-DC charger" aside={<Button onClick={() => setOverriding(!overriding)}>{overriding ? 'Use recommendation' : 'Override manually'}</Button>} className="border-l-primary border-l-2">
				<div className="space-y-4">
					{overriding ? (
						<SliderField label="Charger output" value={manualAmps} onChange={setManualAmps} min={10} max={100} step={5} inputMin={5} inputMax={200} decimals={0} unit="A" hint={`Into the ${batteryVoltage} V bank`} />
					) : noneFits ? (
						<Notice tone="danger">
							No standard charger fits: the smallest, {CHARGER_RUNGS[0]} A, would draw more than this alternator can spare or charge the battery faster than its {limits.maxFromBattery} A limit. Override to see a size anyway.
						</Notice>
					) : (
						<div className="space-y-4">
							<Stat tone="accent" value={`${recommended} A`} unit={`at ${batteryVoltage} V`} />
							<ProductPicks
								title={`Chargers up to ${recommended} A for a ${batteryVoltage} V bank`}
								ranked={ranked}
								state={picks}
								empty={`Nothing in the catalogue charges a ${batteryVoltage} V bank from a 12 V vehicle at ${recommended} A or less.`}
							/>
						</div>
					)}
					<div>
						<KeyValue label={`Alternator can spare (35% of ${alternatorAmps} A)`} value={`${limits.maxFromAlternator} A`} />
						<KeyValue label={`A ${chargerAmps} A charger draws`} value={`${fixed(result.alternatorDraw, 1)} A`} />
						<KeyValue label={`Max charge rate for ${shortName(chemistry.label)} (${chemistry.maxChargeRate}C on ${batteryAh} Ah)`} value={`${limits.maxFromBattery} A`} />
						{!overriding ? <KeyValue label="Limiting factor" value={LIMIT_LABELS[recommendation.limitedBy]} /> : null}
					</div>
				</div>
			</Panel>

			<Panel title="Step 2: cable runs">
				<div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
					<CableRunField label="Vehicle side run" value={vehicleRun} onChange={setVehicleRun} info="Charger to the starter battery or alternator, usually the long one." />
					<CableRunField label="Bank side run" value={bankRun} onChange={setBankRun} info="Charger to the leisure bank it is mounted beside." />
					<DropTargetField value={drop} onChange={setDrop} />
				</div>
			</Panel>

			<CircuitOffer
				title="Your charging circuit, drawn in Wireframed"
				body="Alternator, starter battery, the charger and your leisure battery, on the cables and fuses you just sized. Open it to add the rest of your system."
				summary={`${chargerAmps} A DC-DC charger at ${batteryVoltage} V`}
				spec={{
					kind: 'dcdc',
					chargerAmps,
					alternatorAmps,
					batteryAh,
					chemistry: chemistry.id,
					bankVoltage: batteryVoltage,
					vehicleLengthM: vehicleRun,
					bankLengthM: bankRun,
					vehicleSide: { mm2: result.vehicleSide.cableMm2, unit: wireUnit, fuseA: result.vehicleSide.fuseAmps },
					bankSide: { mm2: result.bankSide.cableMm2, unit: wireUnit, fuseA: result.bankSide.fuseAmps }
				}}
			/>
			<Panel title="Step 3: charge estimate">
				<div className="space-y-4">
					<SliderField label="Drive time per day" value={driveHours} onChange={setDriveHours} min={0.5} max={10} step={0.5} inputMin={0.1} inputMax={24} decimals={1} unit="h" />
					<StatRow>
						<Stat label="Charged per drive" value={fixed(result.ahPerDrive, 0)} unit="Ah" tone="accent" />
						<Stat label="Energy per drive" value={fixed(result.whPerDrive, 0)} unit="Wh" />
						<Stat label="Of usable capacity" value={`${fixed(result.percentPerDrive, 0)}%`} tone={percentTone === 'destructive' ? 'danger' : 'ink'} />
						<Stat label={`${100 - chemistry.dod}% → full`} value={fixed(result.hoursToFull, 1)} unit="h" />
					</StatRow>
					<div className="space-y-1.5">
						<KeyValue label={`Usable capacity put back per ${driveHours} h drive`} value={`${fixed(result.percentPerDrive, 0)}%`} />
						<Meter percent={result.percentPerDrive} tone={percentTone} label="Usable capacity put back per drive" />
					</div>
					<div className="border-border space-y-3 border-t pt-3">
						<SideRow label={`Vehicle side (${result.vehicleSide.voltage} V)`} side={result.vehicleSide} />
						<SideRow label={`Bank side (${result.bankSide.voltage} V)`} side={result.bankSide} />
						<p className="text-muted-foreground text-xs">
							{formatRating(result.temperatureRating, system)} cable at {formatTemperature(result.ambientC, system)}, {profile.ampacityCitation}, ≤{drop}% drop, {VEHICLE_VOLTAGE} V vehicle. A hot engine bay derates further: size that run in the Wire size calculator.
						</p>
					</div>
					{overriding && result.exceedsBatteryRate ? (
						<Notice tone="warning">
							A {chargerAmps} A charger is more than this {batteryAh} Ah {shortName(chemistry.label)} bank should take ({result.maxFromBattery} A). Set the charger's current limit to match, or the figures above assume it is held to {result.maxFromBattery} A.
						</Notice>
					) : null}
					{result.alternatorOverloaded ? (
						<Notice tone="warning">
							A {chargerAmps} A DC-DC charger draws ~{fixed(result.alternatorDraw, 1)} A from your alternator: {fixed(result.alternatorLoad, 0)}% of its {alternatorAmps} A. Over ~35% for hours wears it out: pick a smaller charger or a bigger alternator.
						</Notice>
					) : null}
				</div>
			</Panel>
		</div>
	);
}

export function DcDcPage() {
	return (
		<CalculatorShell
			title="DC-DC charger calculator"
			lead="What size DC-DC charger do I need? Size the charger from your alternator, its cables and fuses, and see how long it takes to charge while you drive."
			howItWorks={
				<>
					<p>
						A <strong>DC-DC charger</strong> (also called a battery-to-battery charger or B2B charger) takes power from your vehicle alternator and charges your leisure battery bank with the correct charge profile. Sizing it correctly means balancing <strong>how much current your alternator can spare</strong> against how fast you want to charge.
					</p>
					<p>
						This calculator keeps the charger within what your alternator can spare, about 35% of its rating counting the charger's own losses, and what your battery can accept, since <strong>LiFePO4 batteries</strong> take far more than lead-acid. Then it estimates how much a day's driving puts back.
					</p>
				</>
			}
		>
			<DcDcCharger />
		</CalculatorShell>
	);
}
