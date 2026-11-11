import React from 'react';
import { CircuitOffer } from '../draw/CircuitOffer';
import { useStartingVoltage } from '../shell';
import { Button, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import { tables } from '@/modules/electrical';
import { DropTargetField, useDropTarget } from '../cable-run';
import { BANK_AH_PRESETS } from '../logic/battery-bank';
import { fixed, grouped } from '../logic/format';
import {
	DEFAULT_APPLIANCES,
	DEFAULT_INVERTER_RUN_M,
	groupAppliances,
	INVERTER_HEADROOM,
	inverterRuntime,
	inverterWattsNeeded,
	RUNTIME_CHEMISTRIES,
	sizeInverter,
	vaToWatts
} from '../logic/inverter';
import { rankInverters } from '../logic/picks';
import { standardProfile } from '../logic/standards';
import { round2 } from '../logic/wireSize';
import { ProductPicks, useProductPicks } from '../ProductPicks';
import { AmountField, CableRunField, CalculatorShell, FieldBlock, FoldingPanel, KeyValue, Notice, OptionGroup, Panel, Stat, StatRow, useCableRun, useCalculatorSettings } from '../shell';
import { formatLength, formatRating, formatTemperature } from '../units';

interface Appliance {
	id: string;
	label: string;
	watts: number;
	surge: boolean;
}

function Runtime(props: { totalWatts: number; batteryVoltage: number }) {
	const { totalWatts, batteryVoltage } = props;
	const firstChemistry = RUNTIME_CHEMISTRIES[0] as (typeof RUNTIME_CHEMISTRIES)[number];
	const [capacity, setCapacity] = React.useState(200);
	const [chemistryId, setChemistryId] = React.useState(firstChemistry.id);
	const chemistry = RUNTIME_CHEMISTRIES.find((option) => option.id === chemistryId) ?? firstChemistry;
	const { usableAh, usableWh, runtimeHours } = inverterRuntime({ loadWatts: totalWatts, batteryAh: capacity, batteryVoltage, dod: chemistry.dod });
	const runtime = runtimeHours >= 1 ? `${fixed(runtimeHours, 1)}h` : `${Math.round(runtimeHours * 60)} min`;
	return (
		<FoldingPanel title="How long will my battery last?" defaultOpen>
			<div className="space-y-4">
				<div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
					<AmountField label="Battery capacity" value={capacity} onChange={setCapacity} presets={BANK_AH_PRESETS} unit="Ah" min={10} max={5000} />
					<OptionGroup
						label="Battery type"
						value={chemistryId}
						onChange={setChemistryId}
						options={RUNTIME_CHEMISTRIES.map((option) => ({ id: option.id, label: option.label }))}
						hint={`${chemistry.dod}% usable (${fixed(usableAh, 0)} Ah / ${fixed(usableWh, 0)} Wh)`}
					/>
				</div>
				<StatRow className="sm:grid-cols-3">
					<Stat label="Runtime (all loads)" value={runtime} tone={runtimeHours > 0.5 ? 'accent' : 'danger'} />
					<Stat label="Usable energy" value={fixed(usableWh, 0)} unit="Wh" />
					<Stat label="Total load" value={totalWatts} unit="W" />
				</StatRow>
				<p className="text-muted-foreground text-xs">Everything on at once, at 90% inverter efficiency. A kettle runs for minutes, so real use lasts far longer.</p>
			</div>
		</FoldingPanel>
	);
}

function VaHelper() {
	const [va, setVa] = React.useState('3000');
	const watts = vaToWatts(Number(va.replace(',', '.').trim() || Number.NaN));
	return (
		<FoldingPanel title="Have a VA rating? Convert it to watts">
			<div className="space-y-3">
				<p className="text-muted-foreground text-sm">
					Inverters are often rated in <strong className="text-foreground">VA</strong> (apparent power) but DC current draw depends on <strong className="text-foreground">watts</strong> (real power). Multiply VA by the power factor, typically{' '}
					<strong className="text-foreground">0.8</strong> for Victron and most quality inverters, to get the real continuous wattage.
				</p>
				<div className="flex flex-wrap items-end gap-2">
					<FieldBlock label="VA rating" className="w-28 flex-none">
						<input type="number" min="1" aria-label="VA rating" value={va} onChange={(event) => setVa(event.target.value)} className={inputClass} />
					</FieldBlock>
					<span className="text-muted-foreground pb-1.5 text-sm">×</span>
					<FieldBlock label="Power factor" className="w-20 flex-none">
						<div className="border-border bg-muted/30 flex h-8 items-center justify-center rounded-md border text-sm">0.8</div>
					</FieldBlock>
					<span className="text-muted-foreground pb-1.5 text-sm">=</span>
					<FieldBlock label="Real power" className="w-28 flex-none">
						<div className="border-primary text-primary flex h-8 items-center justify-center rounded-md border text-sm font-medium">{grouped(watts)} W</div>
					</FieldBlock>
				</div>
				<p className="text-muted-foreground text-xs">
					Example: a Victron MultiPlus <strong className="text-foreground">3000VA</strong> = 2,400 W continuous real power. Use this watts value when adding the inverter as an appliance below, or for any DC sizing calculations.
				</p>
			</div>
		</FoldingPanel>
	);
}

function AddAppliance(props: { present: Set<string>; onAdd: (appliance: Omit<Appliance, 'id'>, id: string) => void }) {
	const { present, onAdd } = props;
	const [name, setName] = React.useState('');
	const [watts, setWatts] = React.useState('');
	const [motor, setMotor] = React.useState(false);
	const groups = React.useMemo(() => groupAppliances(), []);
	const addCustom = () => {
		const parsed = Number.parseFloat(watts.replace(',', '.'));
		if (!name.trim() || Number.isNaN(parsed) || parsed <= 0) return;
		onAdd({ label: name.trim(), watts: parsed, surge: motor }, `custom-${Date.now()}`);
		setName('');
		setWatts('');
		setMotor(false);
	};
	return (
		<div className="border-border space-y-3 rounded-md border p-3">
			{Object.entries(groups).map(([category, appliances]) => (
				<div key={category}>
					<span className="text-muted-foreground text-xs font-medium">{category}</span>
					<div className="mt-1.5 flex flex-wrap gap-1.5">
						{appliances.map((appliance) => {
							const isAdded = present.has(appliance.label);
							return (
								<button
									key={appliance.label}
									type="button"
									disabled={isAdded}
									onClick={() => onAdd({ label: appliance.label, watts: appliance.watts, surge: appliance.surge }, `qa-${Date.now()}-${Math.random()}`)}
									className={cn('border-border rounded-full border px-2 py-0.5 text-xs', isAdded ? 'border-primary bg-primary/10 cursor-default' : 'hover:bg-muted')}
								>
									{appliance.label} <span className="opacity-70">{appliance.watts}W</span>
									{isAdded ? <span className="opacity-70"> added</span> : null}
								</button>
							);
						})}
					</div>
				</div>
			))}
			<div className="border-border border-t pt-2.5">
				<span className="text-muted-foreground text-xs font-medium">Custom appliance</span>
				<div className="mt-1.5 grid grid-cols-2 items-center gap-2 sm:flex">
					<input aria-label="Name" placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} className={cn(inputClass, 'col-span-2 sm:flex-1')} />
					<input aria-label="Watts" placeholder="Watts" type="number" min="1" value={watts} onChange={(event) => setWatts(event.target.value)} className={cn(inputClass, 'sm:w-20')} />
					<label className="text-muted-foreground flex cursor-pointer items-center gap-1.5 text-xs">
						<input type="checkbox" checked={motor} onChange={(event) => setMotor(event.target.checked)} aria-label="Motor-driven (accounts for startup surge)" className="accent-primary" />
						Motor
					</label>
					<Button aria-label="Add custom appliance" onClick={addCustom}>
						+
					</Button>
				</div>
				<p className="text-muted-foreground mt-2 text-xs">Motor-driven appliances (compressors, pumps, blenders) draw 2–3× their rated watts on startup. Tick Motor to account for that surge in your inverter sizing.</p>
			</div>
		</div>
	);
}

function InverterSizing() {
	const { system, standard, wireUnit } = useCalculatorSettings();
	const profile = standardProfile(standard);
	const startingVoltage = useStartingVoltage();
	const [batteryVoltage, setBatteryVoltage] = React.useState(startingVoltage);
	const [appliances, setAppliances] = React.useState<Appliance[]>(() => DEFAULT_APPLIANCES.map((item, index) => ({ id: `default-${index + 1}`, label: item.label, watts: item.watts, surge: item.surge })));
	const [addOpen, setAddOpen] = React.useState(false);
	const [runLength, setRunLength] = useCableRun(DEFAULT_INVERTER_RUN_M);
	const [sizeFor, setSizeFor] = React.useState<'all' | 'largest'>('all');
	const [drop, setDrop] = useDropTarget();
	const present = new Set(appliances.map((item) => item.label));

	const inputs = React.useMemo(
		() => ({ loads: appliances, sizeFor, batteryVoltage, cableLengthM: runLength, allowedVoltageDrop: drop, installationStandard: standard, wireUnit }),
		[appliances, sizeFor, batteryVoltage, runLength, drop, standard, wireUnit]
	);
	const unpicked = React.useMemo(() => sizeInverter(inputs), [inputs]);
	const mainsVolts = tables.standards[standard].defaultAcVoltage;
	const ranked = React.useMemo(
		() => (unpicked.tooBigForOne ? [] : rankInverters({ bankVoltage: batteryVoltage, mainsVolts, neededW: inverterWattsNeeded(unpicked.totalContinuous, unpicked.totalSurge) })),
		[unpicked, batteryVoltage, mainsVolts]
	);
	const picks = useProductPicks(ranked);
	const picked = picks.selected?.entry ?? null;
	const result = React.useMemo(() => (picked ? sizeInverter({ ...inputs, inverterW: picked.continuousW }) : unpicked), [picked, inputs, unpicked]);
	const hasAppliances = appliances.length > 0;
	const headroom = Math.round((INVERTER_HEADROOM - 1) * 100);

	return (
		<div className="space-y-6">
			<VaHelper />

			<Panel title="Your AC appliances">
				<div className="space-y-2">
					<div>
						{appliances.map((appliance) => (
							<div key={appliance.id} className="border-border flex items-center justify-between gap-3 border-b py-2">
								<span className="flex min-w-0 items-center gap-2">
									<span className="truncate text-sm">{appliance.label}</span>
									{appliance.surge ? <span className="border-primary bg-primary/10 rounded-full border px-1.5 text-xs">Surge</span> : null}
								</span>
								<span className="flex shrink-0 items-center gap-1">
									<span className="text-sm">{appliance.watts}W</span>
									<button
										type="button"
										aria-label={`Remove ${appliance.label}`}
										onClick={() => setAppliances((current) => current.filter((item) => item.id !== appliance.id))}
										className="text-muted-foreground hover:text-destructive px-1 text-base leading-none"
									>
										×
									</button>
								</span>
							</div>
						))}
					</div>
					{!hasAppliances ? <p className="text-muted-foreground py-6 text-center text-sm">Add the AC appliances you plan to run.</p> : null}
					{appliances.length > 1 ? (
						<FieldBlock
							label="Size the inverter for"
							className="pt-2"
							info="Most people run one big appliance at a time, the kettle and then the hair dryer, so an inverter only has to carry the biggest. Sizing for everything at once is safer if you really will, and costs a bigger inverter and fatter cable."
							hint={
								sizeFor === 'all'
									? 'Everything on the list running at the same time.'
									: `One at a time: the biggest appliance (${result.largestLabel}) with ${headroom}% headroom. Anything always on, like a fridge or a charger, runs beside it, so add those to the biggest yourself.`
							}
						>
							<OptionGroup
								hideLabel
								label="Size the inverter for"
								value={sizeFor}
								onChange={setSizeFor}
								options={[
									{ id: 'all' as const, label: 'All at once' },
									{ id: 'largest' as const, label: 'The biggest one' }
								]}
							/>
						</FieldBlock>
					) : null}
					<div className="space-y-2 pt-2">
						<button
							type="button"
							aria-expanded={addOpen}
							onClick={() => setAddOpen(!addOpen)}
							className="border-border text-muted-foreground hover:text-foreground hover:border-foreground w-full rounded-md border border-dashed py-2.5 text-xs"
						>
							+ Add an appliance
						</button>
						{addOpen ? (
							<AddAppliance
								present={present}
								onAdd={(appliance, id) => {
									if (id.startsWith('qa-') && present.has(appliance.label)) return;
									setAppliances((current) => [...current, { ...appliance, id }]);
								}}
							/>
						) : null}
					</div>
				</div>
			</Panel>

			{hasAppliances ? (
				<Panel title="Battery bank and DC cable run">
					<div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
						<OptionGroup label="Battery bank voltage" value={batteryVoltage} onChange={setBatteryVoltage} options={[12, 24, 48].map((option) => ({ id: option, label: `${option} V` }))} />
						<CableRunField
							label="Battery to inverter run"
							value={runLength}
							onChange={setRunLength}
							info={`An inverter belongs beside the bank. At 12 V this is the fattest cable in the build, and every ${system === 'imperial' ? 'foot' : 'metre'} costs volts.`}
						/>
						<DropTargetField value={drop} onChange={setDrop} />
					</div>
				</Panel>
			) : null}

			{hasAppliances ? (
				<CircuitOffer
					title="Your inverter, drawn in Wireframed"
					body="Battery, fuse, isolator and inverter on the cable you sized, with your appliances on the AC side. Open it to add the rest of your system."
					summary={`${result.recommendedInverter} W inverter, ${result.recommendedFuse} A ${result.fuseType} at ${batteryVoltage} V`}
					spec={{
						kind: 'inverter',
						voltage: batteryVoltage,
						batteryAh: 200,
						inverterW: result.recommendedInverter,
						fuse: { family: /class/i.test(result.fuseType) ? 'class-t' : 'mega', ratingA: result.recommendedFuse },
						appliances: appliances.map((item) => ({ label: item.label, watts: item.watts })),
						lengthM: runLength,
						cableMm2: result.recommendedCableMm2,
						cableUnit: wireUnit
					}}
				/>
			) : null}

			{hasAppliances ? (
				<Panel title="Inverter sizing">
					<div className="space-y-4">
						<StatRow>
							<Stat label={result.sizeFor === 'largest' ? 'Biggest appliance' : 'Continuous load'} value={grouped(result.totalContinuous)} unit="W" />
							<Stat label="Peak (with surge)" value={grouped(result.totalSurge)} unit="W" tone="accent" />
							<Stat label={`DC current at ${batteryVoltage} V`} value={fixed(result.dcCurrent, 0)} unit="A" />
							<Stat label="Recommended inverter" value={result.tooBigForOne ? '—' : grouped(result.recommendedInverter)} {...(result.tooBigForOne ? {} : { unit: 'W' })} tone="accent" />
						</StatRow>
						{result.tooBigForOne ? (
							<Notice tone="danger">
								{result.totalSurge > result.totalContinuous
									? `No single inverter here carries ${grouped(result.totalContinuous)} W (${grouped(result.totalSurge)} W at start-up).`
									: `No single inverter here carries ${grouped(result.totalContinuous)} W.`}{' '}
								{result.sizeFor === 'all' && appliances.length > 1 ? (
									<>
										Will they really all run at once?{' '}
										<button type="button" className="underline" onClick={() => setSizeFor('largest')}>
											Size it for the biggest appliance instead
										</button>
										, or split them across two inverters.
									</>
								) : (
									'Split the load across two inverters, or move to a higher-voltage bank.'
								)}
							</Notice>
						) : (
							<>
								{result.surgeRaisedSize ? <p className="text-muted-foreground text-xs">Sized up for the start-up surge. An inverter rides through about twice its rating for a few seconds.</p> : null}
								<ProductPicks
									title={`Inverters for a ${batteryVoltage} V bank, ${mainsVolts} V out`}
									ranked={ranked}
									state={picks}
									empty={`Nothing in the catalogue makes ${mainsVolts} V from a ${batteryVoltage} V bank at ${grouped(Math.ceil(inverterWattsNeeded(unpicked.totalContinuous, unpicked.totalSurge)))} W. The DC side below is sized for a ${grouped(result.recommendedInverter)} W inverter.`}
								/>
								<div>
									<KeyValue label={`DC fuse (${result.fuseType})`} value={`${result.recommendedFuse} A`} />
									<KeyValue label="DC cable size" value={result.recommendedCable} />
								</div>
								<p className="text-muted-foreground text-xs">
									Fuse and cable are sized for the inverter's full {grouped(result.recommendedInverter)} W ({fixed(result.circuitCurrent, 0)} A at {batteryVoltage} V, including its losses), so it can be loaded to its rating; the draw climbs about a tenth higher as the battery sags. Cable by{' '}
									<strong className="text-foreground">{result.cableRule}</strong> over your {formatLength(result.cableLengthM, system)} run
									{result.voltageDropPercent != null ? ` (${round2(result.voltageDropPercent)}% drop at the fuse's current)` : ''}, {formatRating(result.temperatureRating, system)} cable at {formatTemperature(result.ambientC, system)}, {profile.ampacityCitation}.
								</p>
							</>
						)}
						{result.exceedsCommonInverter ? (
							<Notice tone="warning">{grouped(result.totalContinuous)} W total load exceeds most common campervan inverters. Consider a 24 V system to halve DC current, or avoid running all appliances simultaneously.</Notice>
						) : null}
						{result.highDcCurrentFor12V ? (
							<Notice tone="danger">
								A DC current of {fixed(result.dcCurrent, 0)} A is extremely high for a 12 V system. A 24 V system would halve this to {fixed(result.dcCurrent / 2, 0)} A, significantly reducing cable costs and voltage drop.
							</Notice>
						) : null}
						<p className="text-muted-foreground text-xs">
							{result.sizeFor === 'all'
								? 'This adds up everything on the list running at once. Most people run one big appliance at a time: switch to sizing for the biggest one above, and add anything always on.'
								: `Sized for the biggest appliance alone. Run two big ones together (${grouped(result.listContinuous)} W if everything is on) and the inverter shuts down on overload.`}
						</p>
					</div>
				</Panel>
			) : null}

			{hasAppliances ? <Runtime totalWatts={result.listContinuous} batteryVoltage={batteryVoltage} /> : null}
		</div>
	);
}

export function InverterPage() {
	return (
		<CalculatorShell
			title="Inverter size calculator"
			lead="What size inverter do I need? Add your appliances to size the inverter, and the DC fuse and cable that feed it."
			howItWorks={
				<>
					<p>
						Choosing the right inverter means understanding both your <strong>continuous power draw</strong> and your <strong>peak surge loads</strong>. A 1,500W kettle draws 1,500W from the moment it is switched on; a compressor fridge or an air conditioner draws two to three times its running power for a moment as its motor starts. This calculator adds up both to recommend an inverter that won't trip under real-world use.
					</p>
					<p>
						It also estimates <strong>battery runtime</strong> at your calculated load and recommends the correct <strong>fuse rating and cable size</strong> for the DC side of your inverter: the most safety-critical cable in your system, often carrying 100A+ at 12V.
					</p>
				</>
			}
		>
			<InverterSizing />
		</CalculatorShell>
	);
}
