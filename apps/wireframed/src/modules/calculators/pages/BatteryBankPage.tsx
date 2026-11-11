import React from 'react';
import { CircuitOffer } from '../draw/CircuitOffer';
import { CapacityPanel, ChargingComparisonPanel } from '../PageNotes';
import { useStartingVoltage } from '../shell';
import { BANK_CHEMISTRIES, BATTERY_AH_PRESETS, compareBankConfigs, MAX_CHAINED_STRINGS, sizeBank, type BankChemistry } from '../logic/battery-bank';
import { fixed } from '../logic/format';
import { rankBatteries } from '../logic/picks';
import { nearestSeries } from '../logic/series-parallel';
import { ProductPicks, useProductPicks } from '../ProductPicks';
import { AmountField, CalculatorShell, DataTable, Notice, OptionGroup, Panel, Stat, StatRow, Stepper, Tile, useCalculatorSettings } from '../shell';
import { formatWeight } from '../units';

type BankJoin = 'busbar' | 'daisy-chain';

const FOREGROUND = 'var(--color-foreground)';
const MUTED = 'var(--color-muted-foreground)';
const DESTRUCTIVE = 'var(--color-destructive)';
const BACKGROUND = 'var(--color-background)';
const DASHES = [undefined, '6 3', '2 2', '9 3 2 3', '1 3', '12 4'];

const shortName = (chemistry: BankChemistry): string => chemistry.label.replace(/\s*\(.*\)$/, '');
const configLabel = (label: string, series: number, parallel: number): string =>
	label === 'All Series' || label === 'All Parallel' ? label : `${series}S${parallel}P`;

function BankSchematic(props: { numBatteries: number; batteriesInSeries: number; batteryVoltage: number; batteryAh: number; joinMode: BankJoin }) {
	const { numBatteries, batteriesInSeries, batteryVoltage, batteryAh, joinMode } = props;
	const strings = Math.ceil(numBatteries / batteriesInSeries);
	const batteryWidth = 64;
	const batteryHeight = 40;
	const seriesGap = 24;
	const stringGap = 32;
	const marginX = 80;
	const marginY = 32;
	const terminal = 8;
	const lead = strings > 1 ? 26 : 10;
	const width = batteriesInSeries * batteryWidth + (batteriesInSeries - 1) * seriesGap + marginX * 2 + 80;
	const height = strings * batteryHeight + (strings - 1) * stringGap + marginY * 2 + 20;
	const firstY = marginY + batteryHeight / 2;
	const lastY = marginY + (strings - 1) * (batteryHeight + stringGap) + batteryHeight / 2;
	const positiveBusX = marginX - terminal - lead;
	const negativeBusX = marginX + (batteriesInSeries - 1) * (batteryWidth + seriesGap) + batteryWidth + terminal + lead;
	const labelX = positiveBusX - 10;
	const labelY = marginY + ((strings - 1) * (batteryHeight + stringGap)) / 2 + batteryHeight / 2 + 3;
	const negativeOutY = joinMode === 'busbar' ? firstY : lastY;

	let placed = 0;
	return (
		<svg viewBox={`0 0 ${width} ${height}`} className="w-full" style={{ maxHeight: Math.min(300, height) }} role="img" aria-label={`${batteriesInSeries} in series, ${strings} in parallel`}>
			{Array.from({ length: strings }).map((_, stringIndex) => {
				const dash = DASHES[stringIndex % DASHES.length];
				const inString = Math.min(batteriesInSeries, numBatteries - placed);
				const batteries = Array.from({ length: inString }).map((__, index) => {
					placed += 1;
					return { x: marginX + index * (batteryWidth + seriesGap), y: marginY + stringIndex * (batteryHeight + stringGap), id: placed };
				});
				const first = batteries[0];
				const last = batteries[batteries.length - 1];
				if (!first || !last) return null;
				return (
					<g key={stringIndex}>
						{batteries.slice(0, -1).map((battery, index) => {
							const next = batteries[index + 1] as { x: number };
							const y = battery.y + batteryHeight / 2;
							return (
								<g key={battery.id}>
									<line x1={battery.x + batteryWidth + terminal} y1={y} x2={next.x - terminal} y2={y} stroke={FOREGROUND} strokeDasharray={dash} strokeWidth={1.5} />
									{strings === 1 ? (
										<text x={(battery.x + batteryWidth + terminal + next.x - terminal) / 2} y={y - 6} textAnchor="middle" fontSize={7} fill={MUTED}>
											series
										</text>
									) : null}
								</g>
							);
						})}
						<line x1={first.x - terminal} y1={first.y + batteryHeight / 2} x2={first.x - terminal - lead} y2={first.y + batteryHeight / 2} stroke={FOREGROUND} strokeDasharray={dash} strokeWidth={1.5} />
						<circle cx={first.x - terminal - lead} cy={first.y + batteryHeight / 2} r={2.5} fill={FOREGROUND} />
						{joinMode === 'busbar' && strings > 1 ? (
							<rect x={first.x - terminal - 20} y={first.y + batteryHeight / 2 - 4} width={12} height={8} fill={BACKGROUND} stroke={FOREGROUND} strokeWidth={1} />
						) : null}
						<line
							x1={last.x + batteryWidth + terminal}
							y1={last.y + batteryHeight / 2}
							x2={last.x + batteryWidth + terminal + lead}
							y2={last.y + batteryHeight / 2}
							stroke={FOREGROUND}
							strokeDasharray={dash}
							strokeWidth={1.5}
						/>
						<circle cx={last.x + batteryWidth + terminal + lead} cy={last.y + batteryHeight / 2} r={2.5} fill={FOREGROUND} />
						{batteries.map((battery) => {
							const y = battery.y + batteryHeight / 2;
							return (
								<g key={battery.id}>
									<rect x={battery.x} y={battery.y} width={batteryWidth} height={batteryHeight} fill={BACKGROUND} stroke={FOREGROUND} strokeWidth={1} />
									<rect x={battery.x - terminal} y={y - 4} width={terminal} height={8} fill={DESTRUCTIVE} fillOpacity={0.7} stroke={DESTRUCTIVE} strokeWidth={0.5} />
									<text x={battery.x - terminal / 2} y={y + 3} textAnchor="middle" fontSize={7} fontWeight={600} fill={DESTRUCTIVE}>
										+
									</text>
									<rect x={battery.x + batteryWidth} y={y - 4} width={terminal} height={8} fill={MUTED} fillOpacity={0.3} stroke={MUTED} strokeWidth={0.5} />
									<text x={battery.x + batteryWidth + terminal / 2} y={y + 3} textAnchor="middle" fontSize={7} fontWeight={600} fill={MUTED}>
										−
									</text>
									<text x={battery.x + batteryWidth / 2} y={y - 3} textAnchor="middle" fontSize={9} fontWeight={500} fill={FOREGROUND}>
										{batteryVoltage}V
									</text>
									<text x={battery.x + batteryWidth / 2} y={y + 8} textAnchor="middle" fontSize={8} fill={MUTED}>
										{batteryAh}Ah
									</text>
								</g>
							);
						})}
						{strings > 1 ? (
							<text x={marginX + (inString * batteryWidth + (inString - 1) * seriesGap) / 2} y={first.y + batteryHeight + 14} textAnchor="middle" fontSize={8} fontWeight={500} fill={MUTED}>
								String {stringIndex + 1} ({inString} in series)
							</text>
						) : null}
					</g>
				);
			})}
			{strings > 1 ? (
				<>
					<line
						x1={positiveBusX}
						y1={firstY}
						x2={positiveBusX}
						y2={lastY}
						stroke={joinMode === 'busbar' ? DESTRUCTIVE : MUTED}
						strokeWidth={joinMode === 'busbar' ? 5 : 1.5}
						strokeDasharray={joinMode === 'busbar' ? undefined : '4 2'}
					/>
					<line
						x1={negativeBusX}
						y1={firstY}
						x2={negativeBusX}
						y2={lastY}
						stroke={joinMode === 'busbar' ? FOREGROUND : MUTED}
						strokeWidth={joinMode === 'busbar' ? 5 : 1.5}
						strokeDasharray={joinMode === 'busbar' ? undefined : '4 2'}
					/>
					<text x={labelX} y={labelY} textAnchor="middle" fontSize={8} fill={MUTED} writingMode="vertical-rl" transform={`rotate(180, ${labelX}, ${labelY})`}>
						{joinMode === 'busbar' ? 'Busbars' : 'Parallel'}
					</text>
					<line x1={positiveBusX} y1={firstY} x2={positiveBusX - 14} y2={firstY} stroke={DESTRUCTIVE} strokeWidth={2} />
					<text x={positiveBusX - 16} y={firstY - 4} textAnchor="end" fontSize={7} fontWeight={600} fill={DESTRUCTIVE}>
						+ OUT
					</text>
					<line x1={negativeBusX} y1={negativeOutY} x2={negativeBusX + 14} y2={negativeOutY} stroke={FOREGROUND} strokeWidth={2} />
					<text x={negativeBusX + 16} y={negativeOutY - 4} textAnchor="start" fontSize={7} fontWeight={600} fill={FOREGROUND}>
						− OUT
					</text>
				</>
			) : null}
		</svg>
	);
}

function BatteryBank() {
	const { system } = useCalculatorSettings();
	const isImperial = system === 'imperial';
	const [numBatteries, setNumBatteries] = React.useState(3);
	const startingVoltage = useStartingVoltage();
	const [batteryVoltage, setBatteryVoltage] = React.useState(startingVoltage);
	const [batteryAh, setBatteryAh] = React.useState(100);
	const [batteriesInSeries, setBatteriesInSeries] = React.useState(1);
	const [chemistryId, setChemistryId] = React.useState((BANK_CHEMISTRIES[0] as BankChemistry).id);
	const [chosenJoin, setChosenJoin] = React.useState<BankJoin>('busbar');

	const chemistry = BANK_CHEMISTRIES.find((candidate) => candidate.id === chemistryId) ?? (BANK_CHEMISTRIES[0] as BankChemistry);
	const ranked = React.useMemo(() => rankBatteries({ batteryVoltage, capacityAh: batteryAh, chemistry: chemistry.id }), [batteryVoltage, batteryAh, chemistry.id]);
	const picks = useProductPicks(ranked, { autoSelect: false });
	const configs = React.useMemo(() => compareBankConfigs({ numBatteries, batteryVoltage, batteryAh, chemistry }), [numBatteries, batteryVoltage, batteryAh, chemistry]);
	const bank = React.useMemo(() => sizeBank({ numBatteries, batteriesInSeries, batteryVoltage, batteryAh, chemistry }), [numBatteries, batteriesInSeries, batteryVoltage, batteryAh, chemistry]);
	const { numStrings } = bank;
	const canChain = numStrings >= 2 && numStrings <= MAX_CHAINED_STRINGS;
	const joinMode: BankJoin = canChain ? chosenJoin : 'busbar';

	const joinHint =
		joinMode === 'busbar'
			? canChain
				? 'Each string on its own fuse to a positive and a negative bar.'
				: `Each string on its own fuse to a positive and a negative bar. A diagonal chain only balances up to ${MAX_CHAINED_STRINGS} strings.`
			: `Positive off Battery 1, negative off Battery ${numBatteries}, so every battery sees the same cable.`;

	return (
		<div className="space-y-6">
			<Panel title="Step 1: choose your battery">
				<div className="space-y-4">
					<OptionGroup label="Battery voltage" value={batteryVoltage} onChange={setBatteryVoltage} options={[12, 24, 48].map((option) => ({ id: option, label: `${option} V` }))} />
					<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<AmountField label="Battery capacity" value={batteryAh} onChange={setBatteryAh} presets={BATTERY_AH_PRESETS} unit="Ah" min={5} max={1000} />
						<OptionGroup
							label="Battery chemistry"
							value={chemistryId}
							onChange={setChemistryId}
							options={BANK_CHEMISTRIES.map((option) => ({ id: option.id, label: shortName(option) }))}
							hint={chemistry.notes}
						/>
					</div>
					<ProductPicks
						title={`${batteryVoltage} V ${shortName(chemistry)} batteries near ${batteryAh} Ah`}
						ranked={ranked}
						state={{
							...picks,
							select: (pick) => {
								picks.select(pick);
								setBatteryAh(pick.entry.capacityAh);
							}
						}}
						empty={`Nothing in Wireframed's catalogue is a ${batteryVoltage} V ${shortName(chemistry)} battery.`}
					/>
				</div>
			</Panel>

			<Panel title="Step 2: configure your bank">
				<div className="grid gap-5 lg:grid-cols-2">
					<div className="min-w-0 space-y-4">
						<Stepper
							label="Number of batteries"
							value={numBatteries}
							min={1}
							max={8}
							onChange={(count) => {
								setNumBatteries(count);
								setBatteriesInSeries(nearestSeries(count, batteriesInSeries));
							}}
						/>
						<div className="space-y-2">
							<span className="text-muted-foreground text-xs font-medium">Wiring configuration</span>
							<div className="grid grid-cols-2 gap-2">
								{configs.map((config) => (
									<Tile
										key={`${config.series}s${config.parallel}p`}
										selected={config.series === batteriesInSeries}
										onSelect={() => setBatteriesInSeries(config.series)}
										value={configLabel(config.label, config.series, config.parallel)}
										caption={`${config.voltage}V · ${config.ah}Ah · ${fixed(config.maxCurrentA, 0)}A`}
									/>
								))}
							</div>
						</div>
						{numStrings > 1 ? (
							<OptionGroup
								label="Joining the strings"
								value={joinMode}
								onChange={setChosenJoin}
								options={[{ id: 'busbar' as const, label: 'Busbars' }, ...(canChain ? [{ id: 'daisy-chain' as const, label: 'Diagonal chain' }] : [])]}
								hint={joinHint}
							/>
						) : null}
					</div>
					<div className="border-border min-w-0 self-start rounded-md border p-3 lg:sticky lg:top-24">
						<div className="mb-2 flex flex-wrap items-center justify-between gap-2">
							<span className="text-muted-foreground text-xs font-medium">
								{batteriesInSeries}S{numStrings}P
							</span>
							<span className="text-muted-foreground text-xs">
								{bank.totalVoltage}V · {bank.totalAh}Ah · {fixed(bank.totalWh / 1000, 1)}kWh
							</span>
						</div>
						<div className="overflow-x-auto">
							<BankSchematic numBatteries={numBatteries} batteriesInSeries={batteriesInSeries} batteryVoltage={batteryVoltage} batteryAh={batteryAh} joinMode={joinMode} />
						</div>
					</div>
				</div>
			</Panel>

			<CircuitOffer
				title="Your battery bank, drawn in Wireframed"
				body={numStrings > 1 ? (joinMode === 'busbar' ? 'Your batteries wired as you chose, on busbars with a fuse per string, and a main fuse sized for what the bank can deliver. Open it to wire the rest of your system.' : 'Your batteries wired as you chose, chained diagonally, and a main fuse sized for what the bank can deliver. Open it to wire the rest of your system.') : 'Your batteries wired as you chose, and a main fuse sized for what the bank can deliver. Open it to wire the rest of your system.'}
				summary={`${numBatteries} × ${batteryVoltage} V ${batteryAh} Ah, ${batteriesInSeries}S${numStrings}P`}
				spec={
					numBatteries % batteriesInSeries === 0
						? { kind: 'bank', count: numBatteries, series: batteriesInSeries, batteryVoltage, batteryAh, chemistry: chemistry.id, parallelMode: joinMode, battery: picks.selected ? { componentId: picks.selected.entry.componentId, label: picks.selected.entry.name } : undefined }
						: null
				}
			/>
			<CapacityPanel ah={bank.totalAh} usableWh={bank.usableWh} dod={chemistry.dod} />
			<ChargingComparisonPanel bank={{ ah: bank.totalAh, voltage: bank.totalVoltage, isLithium: chemistry.id === 'lifepo4', maxChargeA: bank.maxChargeCurrent }} />
			<Panel title="Bank specifications">
				<div className="space-y-4">
					<StatRow>
						<Stat label="System voltage" value={bank.totalVoltage} unit="V" />
						<Stat label="Total capacity" value={bank.totalAh} unit="Ah" />
						<Stat label="Total energy" value={fixed(bank.totalWh / 1000, 1)} unit="kWh" tone="accent" />
						<Stat label={`Usable (${chemistry.dod}% DoD)`} value={fixed(bank.usableWh / 1000, 1)} unit="kWh" />
					</StatRow>
					<StatRow>
						<Stat
							label={chemistry.dischargeIsLimit ? `Max discharge (${chemistry.maxDischargeCurrent}C)` : `Recommended discharge (${chemistry.maxDischargeCurrent}C)`}
							value={fixed(bank.maxContinuousCurrent, 0)}
							unit="A"
						/>
						<Stat label={`Max charge (${chemistry.maxChargeCurrent}C)`} value={fixed(bank.maxChargeCurrent, 0)} unit="A" />
						<Stat label={chemistry.dischargeIsLimit ? 'Max power output' : 'Power at that rate'} value={fixed(bank.maxPowerW / 1000, 1)} unit="kW" />
						<Stat
							label="Est. weight"
							value={formatWeight(bank.totalWeight, system).split(' ')[0]}
							unit={isImperial ? `lb · ${fixed(bank.totalWeight, 0)} kg` : `kg · ${fixed(bank.totalWeightLb, 0)} lb`}
						/>
					</StatRow>
					<p className="text-muted-foreground text-xs">
						{chemistry.dischargeIsLimit
							? "The discharge limit is each battery's BMS, typically 1C. Check your model; many 200–300 Ah batteries stop at 200 A."
							: `Lead-acid can deliver much more than ${chemistry.maxDischargeCurrent}C for a while, but the faster it is drawn the less of its rated capacity you get, and the shorter its life.`}
					</p>
				</div>
			</Panel>

			{bank.warnings.length > 0 ? (
				<div className="space-y-2">
					{bank.warnings.map((warning) => (
						<Notice key={warning} tone="warning">
							{warning}
						</Notice>
					))}
				</div>
			) : null}

			<Panel title="Wiring rules">
				<ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
					{[
						'Use identical batteries: same model, capacity and age.',
						numStrings > 1
							? joinMode === 'busbar'
								? 'Give every string the same length of cable to the busbars, each on its own fuse.'
								: `Take the positive from Battery 1 and the negative from Battery ${numBatteries}.`
							: 'Keep every link between batteries the same length and size.',
						isImperial ? 'Fuse the positive output within 7 in of the terminal (ABYC E-11).' : "Fuse the positive output as close to the terminal as you can: within 178 mm (ABYC E-11's 7 in).",
						'Use flexible Class 5 cable with hydraulically crimped lugs.'
					].map((rule) => (
						<li key={rule} className="border-border text-muted-foreground border-b py-2 text-xs">
							{rule}
						</li>
					))}
				</ul>
			</Panel>

			<Panel title="The same batteries, wired differently">
				<div className="space-y-3">
					<DataTable
						headers={['Config', 'Voltage', 'Capacity', 'Energy', chemistry.dischargeIsLimit ? 'Max current' : 'Recommended current', 'Best for']}
						rows={configs.map((config) => {
							const selected = config.series === batteriesInSeries;
							return {
								key: `${config.series}s${config.parallel}p`,
								selected,
								cells: [
									<React.Fragment key="config">
										{config.label}
										{selected ? <span className="text-primary ml-1 text-xs">(selected)</span> : null}
									</React.Fragment>,
									`${config.voltage}V`,
									`${config.ah}Ah`,
									`${fixed(config.kWh, 1)}kWh`,
									`${fixed(config.maxCurrentA, 0)}A`,
									<span key="best" className="text-muted-foreground">
										{config.bestFor}
									</span>
								]
							};
						})}
					/>
					<p className="text-muted-foreground text-xs">
						The energy is the same {fixed((batteryVoltage * batteryAh * numBatteries) / 1000, 1)} kWh however they are wired; only the voltage and current change.
					</p>
				</div>
			</Panel>

			<Panel title="Battery chemistry quick reference">
				<DataTable
					headers={['Chemistry', 'Usable DoD', 'Cycle life', 'Weight / 12 V 100Ah', 'Max charge', 'Discharge']}
					rows={BANK_CHEMISTRIES.map((option) => ({
						key: option.id,
						selected: option.id === chemistryId,
						cells: [
							<React.Fragment key="chemistry">
								{option.label}
								{option.id === chemistryId ? <span className="text-primary ml-1 text-xs">(selected)</span> : null}
							</React.Fragment>,
							`${option.dod}%`,
							option.cycleLife,
							`~${formatWeight(option.weight, system)}`,
							`${option.maxChargeCurrent}C`,
							option.dischargeIsLimit ? `${option.maxDischargeCurrent}C (BMS)` : `${option.maxDischargeCurrent}C recommended`
						]
					}))}
				/>
			</Panel>
		</div>
	);
}

export function BatteryBankPage() {
	return (
		<CalculatorShell
			title="Battery bank calculator"
			lead="What size leisure battery do I need? Wire your batteries in series or parallel and see the voltage, capacity and current the bank gives you."
			howItWorks={
				<>
					<p>
						Wiring batteries in <strong>series increases voltage</strong> while <strong>parallel increases capacity</strong> (Ah). Getting this right is critical: mismatched configurations can damage
						batteries or create dangerous imbalances. This calculator lets you select your battery chemistry, voltage, and capacity, then shows you exactly how to wire them.
					</p>
					<p>
						You'll get the bank's <strong>voltage, capacity and usable energy</strong>, its <strong>maximum charge and discharge current</strong>, a drawing of how the batteries connect, and the safety rules
						for wiring them. The cables and fuses depend on what the bank feeds, so size those with the <strong>Wire size</strong> and <strong>Fuse size</strong> calculators.
					</p>
				</>
			}
		>
			<BatteryBank />
		</CalculatorShell>
	);
}
