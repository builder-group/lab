import React from 'react';
import { cn } from '@/lib';
import {
	isNearSoc,
	lookUpSoc,
	recommendedMinSoc,
	SOC_CHEMISTRIES,
	socRows,
	socStatus,
	socToVoltage,
	socTone,
	STARTING_SOC,
	voltageScale,
	type SocTone
} from '../logic/soc';
import { CalculatorShell, FieldBlock, Notice, OptionGroup, Panel, SliderField, Stat } from '../shell';

const SHORT_NAMES: Record<string, string> = { lifepo4: 'LiFePO4', agm: 'AGM', gel: 'Gel', flooded: 'Flooded Lead-Acid' };

const BAR_TONES: Record<SocTone, string> = { success: 'bg-success', primary: 'bg-primary', destructive: 'bg-destructive' };

export function BatterySocPage() {
	return (
		<CalculatorShell
			title="Battery state of charge chart"
			lead="How charged is my battery? Look up state of charge from resting voltage for LiFePO4, AGM, gel and flooded lead-acid at 12 V, 24 V and 48 V."
			showSettings={false}
		>
			<BatterySocLookup />
		</CalculatorShell>
	);
}

function BatterySocLookup() {
	const firstChemistry = SOC_CHEMISTRIES[0];
	const [chemistryId, setChemistryId] = React.useState(firstChemistry?.id ?? '');
	const [system, setSystem] = React.useState(12);
	const [direction, setDirection] = React.useState<'voltage' | 'soc'>('voltage');
	const [volts, setVolts] = React.useState(() => socToVoltage(STARTING_SOC, chemistryId, 12));
	const [targetSoc, setTargetSoc] = React.useState(50);

	const chemistry = SOC_CHEMISTRIES.find((row) => row.id === chemistryId) ?? firstChemistry;
	const lookup = lookUpSoc({ chemistryId, system, direction, volts, targetSoc });
	const { soc, voltage, measured, limits, belowRecommended, onCharge, underLoad, full } = lookup;
	const minimum = recommendedMinSoc(chemistryId);
	const label = chemistry?.label ?? '';
	const shortName = SHORT_NAMES[chemistryId] ?? label.replace(/\s*\(.*\)$/, '');

	return (
		<div className="space-y-6">
			<Panel title="Battery chemistry">
				<div className="space-y-4">
					<div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
						{SOC_CHEMISTRIES.map((row) => (
							<SocChemistryTile
								key={row.id}
								selected={chemistryId === row.id}
								label={row.label}
								description={row.description}
								onSelect={() => {
									setChemistryId(row.id);
									setVolts(socToVoltage(STARTING_SOC, row.id, system));
								}}
							/>
						))}
					</div>
					<div className="grid gap-4 sm:grid-cols-2">
						<FieldBlock label="System voltage">
							<OptionGroup
								label="System voltage"
								hideLabel
								fill
								value={system}
								onChange={(next) => {
									setVolts(Math.round(volts * (next / system) * 100) / 100);
									setSystem(next);
								}}
								options={[12, 24, 48].map((value) => ({ id: value, label: `${value} V` }))}
							/>
						</FieldBlock>
						<FieldBlock label="I want to look up…">
							<OptionGroup
								label="Lookup direction"
								hideLabel
								fill
								value={direction}
								onChange={setDirection}
								options={[
									{ id: 'voltage' as const, label: 'Voltage → SoC' },
									{ id: 'soc' as const, label: 'SoC → Voltage' }
								]}
							/>
						</FieldBlock>
					</div>
				</div>
			</Panel>
			<Panel>
				{direction === 'voltage' ? (
					<SliderField
						label="Measured resting voltage"
						info="Measure voltage after the battery has rested for at least 30 minutes (LiFePO4) or 4+ hours (lead-acid) with no load or charge connected."
						value={measured}
						onChange={(value) => setVolts(Math.round(value * 100) / 100)}
						min={limits.min}
						max={limits.max}
						step={0.01 * voltageScale(system)}
						decimals={2}
						unit="V"
					/>
				) : (
					<SliderField label="Target state of charge" value={targetSoc} onChange={setTargetSoc} min={0} max={100} decimals={0} unit="%" />
				)}
			</Panel>
			<section aria-label="Result" className={cn('border-border bg-card space-y-3 rounded-lg border border-l-2 p-5', belowRecommended ? 'border-l-destructive' : 'border-l-primary')}>
				<div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
					<Stat label="State of charge" value={`${soc}%`} tone={belowRecommended ? 'danger' : 'accent'} />
					<Stat label="Resting voltage" value={voltage.toFixed(2)} unit="V" />
				</div>
				<div className="bg-muted h-2 overflow-hidden rounded-full">
					<div className={cn('h-full', BAR_TONES[socTone(soc)])} style={{ width: `${soc}%` }} />
				</div>
				<div className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
					<span>0%: empty</span>
					<span>Recommended min {minimum}%</span>
					<span>100%: full</span>
				</div>
				{onCharge ? (
					<Notice>
						{measured.toFixed(2)} V is above a full {shortName} battery's resting voltage ({full.toFixed(2)} V): it is charging, or has just come off charge.{' '}
						{chemistryId === 'lifepo4' ? 'Let it rest 30 minutes' : 'Let it rest a few hours'} with nothing connected, then read it again.
					</Notice>
				) : null}
				{underLoad ? (
					<Notice tone="danger">
						{measured.toFixed(2)} V is below an empty battery's resting voltage: it is under load, or deeply discharged. Disconnect the loads, let it rest, and
						read it again before trusting a figure.
					</Notice>
				) : null}
				{belowRecommended && !underLoad ? (
					<Notice tone="danger">
						Below the recommended minimum SoC ({minimum}%) for {label}.{' '}
						{chemistryId === 'lifepo4' ? 'The BMS may disconnect to protect cells.' : 'Discharging further will significantly reduce battery cycle life.'}
					</Notice>
				) : null}
			</section>
			<section className="border-border bg-card overflow-hidden rounded-lg border">
				<h2 className="font-display border-border border-b px-4 py-2 text-sm font-semibold">
					{label}: voltage to SoC, {system} V system
				</h2>
				<div className="overflow-x-auto">
					<table className="w-full text-sm">
						<thead>
							<tr className="text-muted-foreground text-left text-xs">
								<th className="px-3 py-2 font-medium">SoC</th>
								<th className="px-3 py-2 font-medium">Resting voltage ({system} V)</th>
								<th className="px-3 py-2 font-medium">Status</th>
								<th className="hidden px-3 py-2 font-medium sm:table-cell">Bar</th>
							</tr>
						</thead>
						<tbody>
							{socRows(chemistryId, system).map((row) => (
								<tr
									key={row.soc}
									className={cn(
										'border-border/60 border-t',
										isNearSoc(row.soc, soc) && 'bg-primary/10 font-medium',
										row.belowRecommendedMin && 'text-destructive'
									)}
								>
									<td className="px-3 py-1.5 font-mono">{row.soc}%</td>
									<td className="px-3 py-1.5 font-mono">{row.voltage.toFixed(2)} V</td>
									<td className="px-3 py-1.5">{socStatus(row.soc, row.belowRecommendedMin)}</td>
									<td className="hidden px-3 py-1.5 sm:table-cell">
										<div className="bg-muted h-1.5 max-w-[100px] overflow-hidden rounded-full">
											<div className={cn('h-full', BAR_TONES[socTone(row.soc)])} style={{ width: `${row.soc}%` }} />
										</div>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</section>
			<Notice tone="warning" title={`${label}: important notes`}>
				<ul className="mt-1 list-inside list-disc space-y-0.5">
					{chemistry?.warnings.map((warning) => <li key={warning}>{warning}</li>)}
				</ul>
			</Notice>
			<Panel title="Data sources">
				<ul className="text-muted-foreground list-inside list-disc space-y-0.5 text-xs">
					<li>
						<strong className="text-foreground">LiFePO4</strong>: Victron Energy Smart LiFePO4 datasheet; Battle Born BB10012 specifications
					</li>
					<li>
						<strong className="text-foreground">AGM</strong>: Victron AGM Deep Cycle; Trojan Battery Company technical documentation
					</li>
					<li>
						<strong className="text-foreground">Gel</strong>: Victron Gel Deep Cycle; Sonnenschein A500/A600 series datasheets
					</li>
					<li>
						<strong className="text-foreground">Flooded</strong>: Trojan T-105/T-125 datasheets; US Battery US 2200 specifications
					</li>
					<li>
						All voltages are <strong className="text-foreground">resting/open-circuit</strong> values at ~25°C (77°F)
					</li>
					<li>Under load, voltages will read lower. Under charge, they will read higher. Always measure at rest.</li>
				</ul>
			</Panel>
			<Notice>
				A voltage reading is only a rough guide to state of charge, and only after the battery has rested with nothing connected. A battery monitor with a shunt
				is far more accurate.
			</Notice>
		</div>
	);
}

function SocChemistryTile(props: { selected: boolean; label: string; description: string; onSelect: () => void }) {
	const { selected, label, description, onSelect } = props;
	return (
		<button
			type="button"
			aria-pressed={selected}
			onClick={onSelect}
			className={cn(
				'border-border flex w-full min-w-0 flex-col gap-1 rounded-md border p-2 text-left',
				selected ? 'border-primary bg-primary/10' : 'hover:bg-muted'
			)}
		>
			<span className="block text-sm leading-tight font-medium">{label}</span>
			<span className="text-muted-foreground block text-xs">{description}</span>
		</button>
	);
}
