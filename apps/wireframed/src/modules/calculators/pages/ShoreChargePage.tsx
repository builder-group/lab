import React from 'react';
import { CircuitOffer } from '../draw/CircuitOffer';
import { useStartingVoltage } from '../shell';
import { tables } from '@/modules/electrical';
import { BANK_AH_PRESETS } from '../logic/battery-bank';
import { fixed } from '../logic/format';
import { rankShoreChargers, shoreProductAmps } from '../logic/picks';
import { CHARGER_EFFICIENCY, HOOKUPS, SHORE_CHEMISTRIES, shoreCharge } from '../logic/shore';
import { ProductPicks, useProductPicks } from '../ProductPicks';
import { AmountField, CalculatorShell, FieldBlock, NumberField, Notice, OptionGroup, Panel, SliderField, Stat, StatRow, Tile, useCalculatorSettings } from '../shell';

/** The charge rate that suits each chemistry best, for ranking chargers. */
const IDEAL_C_RATE: Record<string, number> = { lifepo4: 0.25, agm: 0.15, gel: 0.1 };
const shortName = (label: string): string => label.replace(/\s*\(.*\)$/, '');

function ShoreCharge() {
	const { standard } = useCalculatorSettings();
	const mainsDefault = tables.standards[standard].defaultAcVoltage;
	const firstChemistry = SHORE_CHEMISTRIES[0] as (typeof SHORE_CHEMISTRIES)[number];
	const startingVoltage = useStartingVoltage();
	const [batteryVoltage, setBatteryVoltage] = React.useState(startingVoltage);
	const [chosenHookup, setChosenHookup] = React.useState<string | null>(null);
	const defaultHookupId = mainsDefault === 120 ? '120-30' : '230-16';
	const hookup = (HOOKUPS.find((option) => option.id === chosenHookup) ?? HOOKUPS.find((option) => option.id === defaultHookupId)) as (typeof HOOKUPS)[number];
	const hookupOptions = [...HOOKUPS].sort((a, b) => Number(b.volts === mainsDefault) - Number(a.volts === mainsDefault));
	const [batteryAh, setBatteryAh] = React.useState(200);
	const [chemistryId, setChemistryId] = React.useState(firstChemistry.id);
	const [ownCharger, setOwnCharger] = React.useState(false);
	const [customAmps, setCustomAmps] = React.useState(30);
	const [startSoc, setStartSoc] = React.useState(20);

	const chemistry = SHORE_CHEMISTRIES.find((option) => option.id === chemistryId) ?? firstChemistry;
	const chargingVoltage = (chemistry.chargingVoltage12 * batteryVoltage) / 12;
	const hookupLimitAmps = Math.floor((hookup.amps * hookup.volts * CHARGER_EFFICIENCY) / chargingVoltage);
	const ranked = React.useMemo(
		() =>
			rankShoreChargers({
				bankVoltage: batteryVoltage,
				mainsVolts: hookup.volts,
				idealA: batteryAh * (IDEAL_C_RATE[chemistry.id] as number),
				maxA: Math.min(batteryAh * chemistry.maxChargeC, hookupLimitAmps)
			}),
		[batteryVoltage, hookup.volts, batteryAh, chemistry.id, chemistry.maxChargeC, hookupLimitAmps]
	);
	const picks = useProductPicks(ranked);
	const useCustom = ownCharger || !picks.selected;
	const picked = useCustom ? null : (picks.selected?.entry ?? null);
	const chargerAmps = picked ? shoreProductAmps(picked) : customAmps;
	const result = shoreCharge({
		batteryAh,
		chargerAmps,
		startSocPercent: startSoc,
		chemistry: chemistry.id,
		batteryVoltage,
		mainsVolts: hookup.volts,
		hookupLimitA: hookup.amps
	});
	const { maxSafeChargeAmps, effectiveChargeAmps, usableAh, ahToCharge, bulkHours, absorptionHours, totalHours, acWatts, acAmps, exceedsHookup } = result;
	const max = fixed(maxSafeChargeAmps, 0);

	return (
		<div className="space-y-6">
			<Panel title="Step 1: your battery bank and hook-up">
				<div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
					<AmountField label="Battery capacity" value={batteryAh} onChange={setBatteryAh} presets={BANK_AH_PRESETS} unit="Ah" min={10} max={5000} />
					<OptionGroup label="Battery bank voltage" value={batteryVoltage} onChange={setBatteryVoltage} options={[12, 24, 48].map((option) => ({ id: option, label: `${option} V` }))} />
					<OptionGroup
						label="Battery chemistry"
						value={chemistryId}
						onChange={setChemistryId}
						options={SHORE_CHEMISTRIES.map((option) => ({ id: option.id, label: shortName(option.label) }))}
						hint={`Usable ${usableAh} Ah at ${chemistry.dod}% DoD · max charge ${max} A (${chemistry.maxChargeC}C)`}
					/>
					<SliderField
						label="Starting state of charge"
						info={'How full the battery is when you plug in. 20% is a typical "empty" for lithium; lead-acid (AGM, Gel) should not go below 50%, so 50% is its usual "empty".'}
						value={startSoc}
						onChange={setStartSoc}
						min={0}
						max={90}
						step={5}
						inputMax={99}
						decimals={0}
						unit="%"
						hint={`${fixed(ahToCharge, 0)} Ah to charge`}
					/>
					<FieldBlock label="Hook-up" hint={hookup.where} className="sm:col-span-2">
						<div role="group" aria-label="Hook-up supply" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
							{hookupOptions.map((option) => (
								<Tile key={option.id} selected={hookup.id === option.id} onSelect={() => setChosenHookup(option.id)} value={`${option.volts} V · ${option.amps} A`} />
							))}
						</div>
					</FieldBlock>
				</div>
			</Panel>

			<Panel title="Step 2: shore power charger">
				<div className="space-y-4">
					<ProductPicks
						title={`Chargers for a ${batteryAh} Ah ${shortName(chemistry.label)} bank on ${hookup.label}`}
						ranked={ranked}
						state={{
							...picks,
							select: (pick) => {
								setOwnCharger(false);
								picks.select(pick);
							}
						}}
						empty={`Nothing in the catalogue charges a ${batteryVoltage} V bank from ${hookup.volts} V at a rate this bank and hook-up take. Enter your own charger's output.`}
					>
						<Tile selected={useCustom} onSelect={() => setOwnCharger(true)} overline="Your own" value="Custom" caption="Enter its output" />
					</ProductPicks>
					{useCustom ? (
						<div className="max-w-52">
							<NumberField label="Charger output (DC)" value={customAmps} onChange={setCustomAmps} min={1} max={200} integer unit="A" />
						</div>
					) : null}
					{result.isChargeRateLimited ? (
						<Notice tone="warning">
							{chemistry.id === 'lifepo4'
								? `A ${chargerAmps} A charger is more than a ${batteryAh} Ah bank takes: its BMS will hold it to about ${max} A (${chemistry.maxChargeC}C), and the times below assume that.`
								: `A ${chargerAmps} A charger is over the ${chemistry.maxChargeC}C (about ${max} A) a ${batteryAh} Ah ${chemistry.label} bank should take. It risks overheating it and shortens its life. Set the charger's current limit, or pick a smaller one. The times below assume ${max} A.`}
						</Notice>
					) : null}
				</div>
			</Panel>

			<CircuitOffer
				title="Your hook-up, drawn in Wireframed"
				body="The inlet, consumer unit and this charger feeding your battery, with a suggested size for every cable and fuse. Open it to add the rest of your system."
				summary={`${chargerAmps} A charger, ${batteryAh} Ah ${chemistry.label}`}
				spec={{ kind: 'shore', chargerAmps, batteryAh, chemistry: chemistry.id, voltage: batteryVoltage, mainsVoltage: hookup.volts }}
			/>
			<Panel title="Charge time estimate">
				<div className="space-y-4">
					<StatRow>
						<Stat label={`${startSoc}% → 100%`} value={fixed(totalHours, 1)} unit="h" tone="accent" />
						<Stat label="Effective charge rate" value={fixed(effectiveChargeAmps, 0)} unit="A" />
						<Stat label={`Mains draw (${hookup.volts} V)`} value={fixed(acWatts, 0)} unit="W" />
						<Stat label={`Mains current (${hookup.volts} V)`} value={fixed(acAmps, 1)} unit="A" tone={exceedsHookup ? 'danger' : 'ink'} />
					</StatRow>
					{exceedsHookup ? (
						<Notice tone="danger">
							This charger alone draws {fixed(acAmps, 1)} A: more than a {hookup.amps} A hook-up allows, so its breaker will trip. Pick a smaller charger, or set the charger's input current limit if it has one.
						</Notice>
					) : acAmps > hookup.amps * 0.6 ? (
						<p className="text-muted-foreground text-xs">
							That leaves {fixed(hookup.amps - acAmps, 1)} A of the {hookup.amps} A hook-up for everything else running at the same time.
						</p>
					) : null}
					<div className="space-y-2">
						<span className="text-muted-foreground block text-xs font-medium">Charge timeline</span>
						<div className="border-border bg-muted/50 flex h-5 overflow-hidden rounded border">
							{bulkHours > 0 ? (
								<div
									title={`Bulk phase: ${fixed(effectiveChargeAmps, 0)} A constant current`}
									className="bg-primary text-primary-foreground flex h-full items-center justify-center text-xs"
									style={{ width: `${(bulkHours / totalHours) * 100}%`, minWidth: 30 }}
								>
									{fixed(bulkHours, 1)}h
								</div>
							) : null}
							{absorptionHours > 0 ? (
								<div
									title="Absorption phase: current tapers as the battery approaches 100%. Takes longer per Ah."
									className="bg-primary/30 flex h-full items-center justify-center text-xs"
									style={{ width: `${(absorptionHours / totalHours) * 100}%`, minWidth: 30 }}
								>
									{fixed(absorptionHours, 1)}h
								</div>
							) : null}
						</div>
						<div className="text-muted-foreground flex justify-between text-xs">
							<span>Bulk (constant current)</span>
							<span>Absorption (tapering)</span>
						</div>
					</div>
					<div className="border-border border-l-2 pl-3">
						<div className="mb-1 text-xs font-medium">Overnight: 10 hours plugged in</div>
						<p className="text-muted-foreground text-sm">
							{result.overnightReachesFull
								? `From ${startSoc}%, full in ${fixed(totalHours, 1)} hours: you wake up to a full bank.`
								: `From ${startSoc}%, about ${Math.min(Math.floor(result.overnightSoc), 99)}% by morning. A full charge takes ${fixed(totalHours, 1)} hours.`}
						</p>
					</div>
					<p className="text-muted-foreground text-xs">
						{chemistry.id === 'lifepo4'
							? `${fixed(CHARGER_EFFICIENCY * 100, 0)}% charger efficiency; the last few percent taper briefly on lithium. Temperature and BMS limits change it.`
							: `${fixed(CHARGER_EFFICIENCY * 100, 0)}% charger efficiency; the last 20% tapers slowly on ${chemistry.label}. Temperature and BMS limits change it.`}
					</p>
				</div>
			</Panel>
		</div>
	);
}

export function ShoreChargePage() {
	return (
		<CalculatorShell
			title="Shore power charging calculator"
			lead="How long does it take to charge from shore power? Estimate the charge time from a campsite hook-up, and what the charger pulls from it."
			howItWorks={
				<>
					<p>
						When you plug into a <strong>campsite hook-up</strong> (typically 230V/16A in the UK and Europe, 120V/30A at a North American RV park), your AC-DC charger converts mains power into the correct charge profile for your leisure batteries. But charge time depends on several factors: your <strong>charger's output rating</strong>, your <strong>battery chemistry</strong>, and how depleted the bank is.
					</p>
					<p>
						This calculator estimates total charge time accounting for the <strong>absorption phase</strong>, where charge rate tapers as the battery approaches full. LiFePO4 batteries charge faster than AGM or Gel because they take full current for most of the charge.
					</p>
				</>
			}
		>
			<ShoreCharge />
		</CalculatorShell>
	);
}
