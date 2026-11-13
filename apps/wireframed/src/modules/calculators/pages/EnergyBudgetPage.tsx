import React from 'react';
import { CircuitOffer } from '../draw/CircuitOffer';
import { useStartingVoltage } from '../shell';
import { Button, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import { BANK_AH_PRESETS } from '../logic/battery-bank';
import {
	DEFAULT_LOADS,
	DOD_BY_CHEMISTRY,
	energyBudget,
	groupDevices,
	hoursToReplace,
	INVERTER_EFFICIENCY,
	MAX_CUSTOM_HOURS,
	percentOfMax,
	QUICK_ADD_DEVICES,
	solarChargeAmps,
	type QuickAddDevice
} from '../logic/energy-budget';
import { fixed } from '../logic/format';
import { AmountField, CalculatorShell, KeyValue, Meter, NumberField, OptionGroup, Panel, SliderField, Stat, StatRow } from '../shell';

interface AddedLoad {
	id: string;
	label: string;
	watts: number;
	hours: number;
	ac?: boolean | undefined;
}

function LoadRow(props: {
	label: string;
	description?: string | undefined;
	watts: number;
	hours: number;
	maxHours: number;
	batteryVoltage: number;
	onHours: (hours: number) => void;
	onRemove?: () => void;
	className?: string;
}) {
	const { label, description, watts, hours, maxHours, batteryVoltage, onHours, onRemove, className } = props;
	const wattHours = watts * hours;
	return (
		<div className={cn('space-y-1.5', className)}>
			<div className="flex items-center justify-between gap-3">
				<span className="min-w-0 truncate text-sm font-medium">{label}</span>
				<span className="text-muted-foreground flex shrink-0 items-center gap-3 text-xs">
					{description ? <span className="hidden sm:inline">{description}</span> : null}
					<span className="text-foreground text-right">
						{fixed(wattHours, 0)} Wh · {fixed(wattHours / batteryVoltage, 1)} Ah
					</span>
					{onRemove ? (
						<button type="button" aria-label={`Remove ${label}`} onClick={onRemove} className="hover:text-destructive px-1 text-base leading-none">
							×
						</button>
					) : null}
				</span>
			</div>
			<SliderField
				label={`${label} hours per day`}
				hideLabel
				value={hours}
				onChange={onHours}
				min={0}
				max={maxHours}
				step={0.5}
				decimals={1}
				unit="h/day"
			/>
		</div>
	);
}

function ChargingSourceRow(props: {
	label: string;
	what: string;
	on: boolean;
	setOn: (on: boolean) => void;
	value: number;
	setValue: (value: number) => void;
	unit: string;
	min: number;
	max: number;
	step: number;
}) {
	const { label, what, on, setOn, value, setValue, unit, min, max, step } = props;
	return (
		<div className="border-border flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 border-b py-1 last:border-b-0">
			<label className="flex min-w-24 cursor-pointer items-center gap-2 text-sm">
				<input type="checkbox" checked={on} onChange={(event) => setOn(event.target.checked)} className="accent-primary" />
				{label}
			</label>
			{on ? (
				<span className="flex items-center gap-2">
					<span className="w-24">
						<NumberField value={value} onChange={setValue} min={min} max={max} step={step} unit={unit} ariaLabel={`${label}, ${what}`} />
					</span>
					<span className="text-muted-foreground hidden text-xs sm:inline">{what}</span>
				</span>
			) : null}
		</div>
	);
}

function QuickAdd(props: { added: Set<string>; onAdd: (device: QuickAddDevice) => void; onAddCustom: (load: AddedLoad) => void }) {
	const { added, onAdd, onAddCustom } = props;
	const [name, setName] = React.useState('');
	const [watts, setWatts] = React.useState('');
	const [hours, setHours] = React.useState('');
	const [ac, setAc] = React.useState(false);
	const groups = React.useMemo(() => groupDevices(QUICK_ADD_DEVICES), []);

	const addCustom = () => {
		const parsedWatts = Number.parseFloat(watts.replace(',', '.'));
		const parsedHours = Number.parseFloat(hours.replace(',', '.'));
		if (!name.trim() || Number.isNaN(parsedWatts) || Number.isNaN(parsedHours) || parsedWatts <= 0 || parsedHours <= 0) return;
		onAddCustom({ id: `custom-${Date.now()}`, label: name.trim(), watts: parsedWatts, hours: Math.min(parsedHours, MAX_CUSTOM_HOURS), ac });
		setName('');
		setWatts('');
		setHours('');
		setAc(false);
	};

	return (
		<div className="border-border space-y-3 rounded-md border p-3">
			{Object.entries(groups).map(([category, devices]) => (
				<div key={category}>
					<span className="text-muted-foreground text-xs font-medium">{category}</span>
					<div className="mt-1.5 flex flex-wrap gap-1.5">
						{devices.map((device) => {
							const isAdded = added.has(device.id);
							return (
								<button
									key={device.id}
									type="button"
									disabled={isAdded}
									onClick={() => onAdd(device)}
									className={cn('border-border rounded-full border px-2 py-0.5 text-xs', isAdded ? 'border-primary bg-primary/10 cursor-default' : 'hover:bg-muted')}
								>
									{device.label} <span className="opacity-70">{device.watts}W</span>
									{isAdded ? <span className="opacity-70"> added</span> : null}
								</button>
							);
						})}
					</div>
				</div>
			))}
			<div className="border-border border-t pt-2.5">
				<span className="text-muted-foreground text-xs font-medium">Custom device</span>
				<div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
					<input aria-label="Device name" placeholder="Device name" value={name} onChange={(event) => setName(event.target.value)} className={inputClass} />
					<input aria-label="Watts" placeholder="Watts" type="number" min="1" value={watts} onChange={(event) => setWatts(event.target.value)} className={inputClass} />
					<div className="flex gap-1.5">
						<input
							aria-label="Hours per day"
							placeholder="Hrs/day"
							type="number"
							min="0.1"
							max="24"
							step="0.5"
							value={hours}
							onChange={(event) => setHours(event.target.value)}
							className={cn(inputClass, 'flex-1')}
						/>
						<Button aria-label="Add custom device" onClick={addCustom}>
							+
						</Button>
					</div>
				</div>
				<label className="text-muted-foreground mt-2 flex cursor-pointer items-center gap-2 text-xs">
					<input type="checkbox" checked={ac} onChange={(event) => setAc(event.target.checked)} className="accent-primary" />
					Runs from mains, through an inverter (adds its {Math.round((1 - INVERTER_EFFICIENCY) * 100)}% loss)
				</label>
			</div>
		</div>
	);
}

function EnergyBudget() {
	const [batteryAh, setBatteryAh] = React.useState(200);
	const startingVoltage = useStartingVoltage();
	const [voltage, setVoltage] = React.useState(startingVoltage);
	const [chemistry, setChemistry] = React.useState<'lithium' | 'agm'>('lithium');
	const dod = DOD_BY_CHEMISTRY[chemistry] as number;

	const [presetHours, setPresetHours] = React.useState<Record<string, number>>(() => Object.fromEntries(DEFAULT_LOADS.map((load) => [load.id, load.defaultHours])));
	const [addedLoads, setAddedLoads] = React.useState<AddedLoad[]>([]);
	const [addOpen, setAddOpen] = React.useState(false);

	const [solarOn, setSolarOn] = React.useState(false);
	const [solarWatts, setSolarWatts] = React.useState(200);
	const [dcdcOn, setDcdcOn] = React.useState(false);
	const [dcdcAmps, setDcdcAmps] = React.useState(30);
	const [shoreOn, setShoreOn] = React.useState(false);
	const [shoreAmps, setShoreAmps] = React.useState(15);

	const budget = React.useMemo(
		() =>
			energyBudget(
				[
					...DEFAULT_LOADS.map((load) => ({ id: load.id, name: load.label, watts: load.watts, hoursPerDay: presetHours[load.id] ?? load.defaultHours })),
					...addedLoads.map((load) => ({ id: load.id, name: load.label, watts: load.watts, hoursPerDay: load.hours, ac: load.ac }))
				],
				{ batteryAh, batteryVoltage: voltage, maxDodPercent: dod }
			),
		[presetHours, addedLoads, batteryAh, voltage, dod]
	);
	const { usableAh, usableWh, dailyWh, dailyAh, daysOfAutonomy, batteryPercentPerDay } = budget;

	const sources: { label: string; amps: number }[] = [];
	if (solarOn && solarWatts > 0) sources.push({ label: `${solarWatts}W solar`, amps: solarChargeAmps(solarWatts, voltage) });
	if (dcdcOn && dcdcAmps > 0) sources.push({ label: `DC-DC ${dcdcAmps}A`, amps: dcdcAmps });
	if (shoreOn && shoreAmps > 0) sources.push({ label: `Mains charger ${shoreAmps}A`, amps: shoreAmps });
	const replenish = sources.map((source) => ({ ...source, hours: hoursToReplace(dailyAh, source.amps) }));
	const longest = Math.max(1, ...replenish.map((source) => source.hours));

	const usageTone = batteryPercentPerDay > dod ? 'destructive' : batteryPercentPerDay > dod / 2 ? 'primary' : 'success';
	const added = new Set(addedLoads.map((load) => load.id));

	return (
		<div className="space-y-6">
			<Panel title="Your battery bank">
				<div className="space-y-3">
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
						<OptionGroup
							label="Chemistry"
							value={chemistry}
							onChange={setChemistry}
							options={[
								{ id: 'lithium' as const, label: 'LiFePO4' },
								{ id: 'agm' as const, label: 'AGM' }
							]}
						/>
						<OptionGroup label="System voltage" value={voltage} onChange={setVoltage} options={[12, 24, 48].map((option) => ({ id: option, label: `${option} V` }))} />
						<AmountField label="Battery capacity" value={batteryAh} onChange={setBatteryAh} presets={BANK_AH_PRESETS} unit="Ah" min={10} max={5000} />
					</div>
					<p className="text-muted-foreground text-xs">
						{chemistry === 'lithium' ? 'LiFePO4' : 'AGM'}: usable capacity at {dod}% DoD:{' '}
						<span className="text-foreground">
							{fixed(usableAh, 0)}Ah ({fixed(usableWh, 0)}Wh)
						</span>
					</p>
				</div>
			</Panel>

			<Panel title="Your charging sources">
				<p className="text-muted-foreground mb-3 text-xs">Switch one on to see how long it takes to replenish your daily draw.</p>
				<ChargingSourceRow label="Solar" what="panel watts" on={solarOn} setOn={setSolarOn} value={solarWatts} setValue={setSolarWatts} unit="W" min={10} max={3000} step={10} />
				<ChargingSourceRow label="DC-DC" what="charger output" on={dcdcOn} setOn={setDcdcOn} value={dcdcAmps} setValue={setDcdcAmps} unit="A" min={1} max={100} step={5} />
				<ChargingSourceRow
					label="Mains charger"
					what="charger DC output, not the hook-up"
					on={shoreOn}
					setOn={setShoreOn}
					value={shoreAmps}
					setValue={setShoreAmps}
					unit="A"
					min={1}
					max={200}
					step={5}
				/>
			</Panel>

			<Panel title="Your daily loads">
				<div className="space-y-4">
					{DEFAULT_LOADS.map((load) => (
						<LoadRow
							key={load.id}
							label={load.label}
							description={load.description}
							watts={load.watts}
							hours={presetHours[load.id] ?? load.defaultHours}
							maxHours={load.maxHours}
							batteryVoltage={voltage}
							onHours={(hours) => setPresetHours((current) => ({ ...current, [load.id]: hours }))}
						/>
					))}
					{addedLoads.map((load) => (
						<LoadRow
							key={load.id}
							label={load.label}
							description={load.ac ? `${load.watts}W · mains, via inverter` : `${load.watts}W`}
							watts={load.ac ? load.watts / INVERTER_EFFICIENCY : load.watts}
							hours={load.hours}
							maxHours={MAX_CUSTOM_HOURS}
							batteryVoltage={voltage}
							onHours={(hours) => setAddedLoads((current) => current.map((item) => (item.id === load.id ? { ...item, hours } : item)))}
							onRemove={() => setAddedLoads((current) => current.filter((item) => item.id !== load.id))}
							className="border-l-primary border-l-2 pl-3"
						/>
					))}
					<div className="space-y-2">
						<button
							type="button"
							aria-expanded={addOpen}
							onClick={() => setAddOpen(!addOpen)}
							className="border-border text-muted-foreground hover:text-foreground hover:border-foreground w-full rounded-md border border-dashed py-2.5 text-xs"
						>
							+ Add a device
						</button>
						{addOpen ? (
							<QuickAdd
								added={added}
								onAdd={(device) => {
									if (added.has(device.id)) return;
									setAddedLoads((current) => [...current, { id: device.id, label: device.label, watts: device.watts, hours: device.defaultHours, ac: device.ac }]);
								}}
								onAddCustom={(load) => setAddedLoads((current) => [...current, load])}
							/>
						) : null}
					</div>
				</div>
			</Panel>

			<CircuitOffer
				title="Your system, drawn in Wireframed"
				body="Your battery, the charging you switched on and every load on its own fused circuit, with a suggested size for every cable. Open it to make it yours."
				summary={`${voltage} V ${batteryAh} Ah bank`}
				spec={{
					kind: 'energy',
					voltage,
					chemistry,
					ah: batteryAh,
					loads: [
						...DEFAULT_LOADS.filter((load) => (presetHours[load.id] ?? 0) > 0).map((load) => ({ label: load.label, watts: load.watts })),
						...addedLoads.filter((load) => load.hours > 0).map((load) => ({ label: load.label, watts: load.watts, ...(load.ac ? { ac: true } : {}) }))
					],
					solarW: solarOn ? solarWatts : undefined,
					dcdcA: dcdcOn ? dcdcAmps : undefined,
					shoreA: shoreOn ? shoreAmps : undefined
				}}
			/>
			<Panel title="Your daily budget">
				<div className="space-y-4">
					<StatRow className="sm:grid-cols-3">
						<Stat label="Daily consumption" value={fixed(dailyWh, 0)} unit="Wh" tone="accent" />
						<Stat label={`Daily draw @ ${voltage} V`} value={fixed(dailyAh, 0)} unit="Ah" />
						<Stat
							label="Days of autonomy (no charging)"
							value={daysOfAutonomy === Number.POSITIVE_INFINITY ? '∞' : fixed(daysOfAutonomy, 1)}
							unit="days"
							tone={daysOfAutonomy > 1.5 ? 'ink' : 'danger'}
						/>
					</StatRow>
					<div className="space-y-1.5">
						<KeyValue label="Battery usage per day" value={`${fixed(batteryPercentPerDay, 0)}% of ${batteryAh}Ah`} />
						<Meter percent={batteryPercentPerDay} tone={usageTone} label="Battery usage per day" />
					</div>
					{replenish.length > 0 ? (
						<div className="border-border space-y-2 border-t pt-4">
							<span className="text-muted-foreground text-xs font-medium">Hours to put back a day's use (solar: peak-sun hours at 75% of its rating)</span>
							{replenish.map((source) => (
								<div key={source.label} className="flex items-center gap-3">
									<span className="text-muted-foreground min-w-24 truncate text-xs sm:min-w-40">{source.label}</span>
									<Meter percent={percentOfMax(source.hours, longest)} className="flex-1" label={source.label} />
									<span className="min-w-13 text-right text-xs">{fixed(source.hours, 1)}h</span>
								</div>
							))}
						</div>
					) : null}
				</div>
			</Panel>
		</div>
	);
}

export function EnergyBudgetPage() {
	return (
		<CalculatorShell
			title="Energy budget calculator"
			lead="How much power do I need? Add up your daily use in Ah and Wh, see how many days your battery lasts, and plan the charging to keep up."
			showSettings={false}
			howItWorks={
				<>
					<p>
						Before sizing your solar, batteries, or charger, you need to know <strong>how much power you actually use</strong>. This energy budget calculator lets you add every appliance in your van, from
						the fridge and lights to the diesel heater and USB chargers, and calculates your <strong>total daily consumption in both Ah and Wh</strong>.
					</p>
					<p>
						It then estimates how many <strong>days of autonomy</strong> your battery bank provides, accounting for usable capacity (80% depth of discharge for lithium, 50% for lead-acid). This is the
						starting point for sizing every other component in your electrical system.
					</p>
				</>
			}
		>
			<EnergyBudget />
		</CalculatorShell>
	);
}
