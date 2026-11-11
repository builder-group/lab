import React from 'react';
import { CircuitOffer } from '../draw/CircuitOffer';
import { useStartingVoltage } from '../shell';
import { cn } from '@/lib';
import { DropTargetField, useDropTarget } from '../cable-run';
import { BANK_AH_PRESETS } from '../logic/battery-bank';
import { fixed } from '../logic/format';
import { joinAllowed, MAX_JOINED_STRINGS, resolveJoin, stringsAreFused, type JoinMode } from '../logic/joins';
import { brandLabel, rankMppts, type MpptProduct } from '../logic/picks';
import { nearestSeries } from '../logic/series-parallel';
import { DEFAULT_SITE_MIN_TEMP_C, DEFAULT_SOLAR_RUN_M, SOLAR_CHARGE_CHEMISTRIES, sizeSolarArray, solarChargeTime } from '../logic/solar-array';
import { round2 } from '../logic/wireSize';
import { ProductPicks, useProductPicks } from '../ProductPicks';
import { AmountField, CableRunField, CalculatorShell, FoldingPanel, KeyValue, Notice, OptionGroup, Panel, SliderField, Stat, StatRow, Stepper, Tile, useCableRun, useCalculatorSettings } from '../shell';
import { celsiusToFahrenheit, fahrenheitToCelsius, formatLength, formatRating, formatTemperature } from '../units';

const FOREGROUND = 'var(--color-foreground)';
const MUTED = 'var(--color-muted-foreground)';
const DESTRUCTIVE = 'var(--color-destructive)';
const BACKGROUND = 'var(--color-background)';
const DASHES = [undefined, '6 3', '2 2', '9 3 2 3'];
const CAPS = { fontSize: 7, fontWeight: 600 };

const JOINS: { mode: JoinMode; label: string; drawn: string; parts: (count: number) => string }[] = [
	{ mode: 'mc4', label: 'MC4 branch', drawn: 'by MC4 branch connectors', parts: (count) => `A pair of ${count}-to-1 MC4 branch connectors on the roof.` },
	{ mode: 'combiner-box', label: 'Combiner box', drawn: 'in a combiner box', parts: (count) => `One box with ${count} string inputs, where the string fuses sit.` },
	{ mode: 'busbar', label: 'Busbars', drawn: 'on busbars', parts: () => 'A PV+ and a PV− busbar; takes any number of strings.' }
];

function ArraySchematic(props: { numPanels: number; panelsInSeries: number; combineMode: JoinMode; fuseStrings: boolean }) {
	const { numPanels, panelsInSeries, combineMode, fuseStrings } = props;
	const strings = Math.ceil(numPanels / panelsInSeries);
	const panelWidth = 56;
	const panelHeight = 36;
	const panelGap = 16;
	const stringGap = 26;
	const sideMargin = 64;
	const top = 16;
	const labelSpace = 14;
	const joined = strings > 1;
	const foot = joined ? (combineMode === 'combiner-box' ? 70 : 52) : 40;
	const stringWidth = panelsInSeries * panelWidth + (panelsInSeries - 1) * panelGap;
	const width = stringWidth + sideMargin * 2;
	const stacked = strings * (panelHeight + labelSpace) + (strings - 1) * (stringGap - labelSpace);
	const height = top + stacked + foot;
	const left = sideMargin;
	const right = sideMargin + stringWidth;
	const positiveX = left - 40;
	const negativeX = right + 40;
	const stringTop = (index: number): number => top + index * (panelHeight + stringGap);
	const stringMiddle = (index: number): number => stringTop(index) + panelHeight / 2;
	const lastMiddle = stringMiddle(strings - 1);
	const joinY = top + stacked + 18;
	const bottom = height - 4;
	const centre = (positiveX + negativeX) / 2;
	const combinerWideEnough = joined && combineMode === 'combiner-box';

	let placed = 0;
	return (
		<svg viewBox={`0 0 ${width} ${height}`} className="mx-auto w-full" style={{ maxHeight: 340, maxWidth: width * 1.6 }} role="img" aria-label={`${panelsInSeries} in series, ${strings} in parallel`}>
			{Array.from({ length: strings }).map((_, stringIndex) => {
				const dash = DASHES[stringIndex % DASHES.length];
				const y = stringTop(stringIndex);
				const middle = stringMiddle(stringIndex);
				const inString = Math.min(panelsInSeries, numPanels - placed);
				const panels = Array.from({ length: inString }).map((__, index) => {
					placed += 1;
					return { x: left + index * (panelWidth + panelGap), id: placed };
				});
				return (
					<g key={stringIndex}>
						{panels.slice(0, -1).map((panel, index) => (
							<line key={panel.id} x1={panel.x + panelWidth} y1={middle} x2={(panels[index + 1] as { x: number }).x} y2={middle} stroke={FOREGROUND} strokeDasharray={dash} strokeWidth={1.5} />
						))}
						<line x1={left} y1={middle} x2={joined ? positiveX : left - 18} y2={middle} stroke={DESTRUCTIVE} strokeDasharray={dash} strokeWidth={1.5} />
						<line x1={right} y1={middle} x2={joined ? negativeX : right + 18} y2={middle} stroke={FOREGROUND} strokeDasharray={dash} strokeWidth={1.5} />
						{fuseStrings && joined ? (
							<g>
								<rect x={left - 30} y={middle - 4} width={14} height={8} fill={BACKGROUND} stroke={FOREGROUND} strokeWidth={1} />
								<line x1={left - 27} y1={middle} x2={left - 19} y2={middle} stroke={FOREGROUND} strokeWidth={1} />
							</g>
						) : null}
						{panels.map((panel) => (
							<g key={panel.id}>
								<rect x={panel.x} y={y} width={panelWidth} height={panelHeight} fill={BACKGROUND} stroke={FOREGROUND} strokeWidth={1} />
								<line x1={panel.x + panelWidth / 2} y1={y + 3} x2={panel.x + panelWidth / 2} y2={y + panelHeight - 3} stroke={FOREGROUND} strokeWidth={0.5} opacity={0.3} />
								<line x1={panel.x + 4} y1={middle} x2={panel.x + panelWidth - 4} y2={middle} stroke={FOREGROUND} strokeWidth={0.5} opacity={0.3} />
								<text x={panel.x + panelWidth / 2} y={middle + 4} textAnchor="middle" fontSize={10} fontWeight={500} fill={FOREGROUND}>
									{panel.id}
								</text>
							</g>
						))}
						{joined ? (
							<text x={(left + right) / 2} y={y + panelHeight + 10} textAnchor="middle" fontSize={7} fill={MUTED}>
								String {stringIndex + 1}
							</text>
						) : null}
					</g>
				);
			})}
			{joined && combineMode === 'busbar' ? (
				<g>
					<rect x={positiveX - 3} y={stringMiddle(0) - 6} width={6} height={lastMiddle - stringMiddle(0) + 12} fill={DESTRUCTIVE} opacity={0.85} />
					<rect x={negativeX - 3} y={stringMiddle(0) - 6} width={6} height={lastMiddle - stringMiddle(0) + 12} fill={FOREGROUND} />
					<text x={positiveX - 6} y={stringMiddle(0) - 9} textAnchor="middle" {...CAPS} fill={DESTRUCTIVE}>
						PV+ BAR
					</text>
					<text x={negativeX + 6} y={stringMiddle(0) - 9} textAnchor="middle" {...CAPS} fill={FOREGROUND}>
						PV− BAR
					</text>
					<line x1={positiveX} y1={lastMiddle + 6} x2={positiveX} y2={bottom} stroke={DESTRUCTIVE} strokeWidth={2} />
					<line x1={negativeX} y1={lastMiddle + 6} x2={negativeX} y2={bottom} stroke={FOREGROUND} strokeWidth={2} />
				</g>
			) : null}
			{joined && combineMode === 'mc4' ? (
				<g>
					<line x1={positiveX} y1={stringMiddle(0)} x2={positiveX} y2={joinY} stroke={DESTRUCTIVE} strokeWidth={1.5} />
					<line x1={negativeX} y1={stringMiddle(0)} x2={negativeX} y2={joinY} stroke={FOREGROUND} strokeWidth={1.5} />
					{[positiveX, negativeX].map((x, index) => {
						const colour = index ? FOREGROUND : DESTRUCTIVE;
						return (
							<g key={x}>
								<path d={`M ${x - 6} ${joinY - 8} L ${x} ${joinY} L ${x + 6} ${joinY - 8}`} fill="none" stroke={colour} strokeWidth={1.5} />
								<circle cx={x} cy={joinY} r={3} fill={colour} />
								<line x1={x} y1={joinY} x2={x} y2={bottom} stroke={colour} strokeWidth={2} />
							</g>
						);
					})}
					<text x={centre} y={joinY + 3} textAnchor="middle" {...CAPS} fill={MUTED}>
						{strings}-TO-1 MC4 BRANCH
					</text>
				</g>
			) : null}
			{combinerWideEnough ? (
				<g>
					<line x1={positiveX} y1={stringMiddle(0)} x2={positiveX} y2={joinY} stroke={DESTRUCTIVE} strokeWidth={1.5} />
					<line x1={negativeX} y1={stringMiddle(0)} x2={negativeX} y2={joinY} stroke={FOREGROUND} strokeWidth={1.5} />
					<rect x={positiveX - 8} y={joinY} width={negativeX - positiveX + 16} height={30} fill={BACKGROUND} stroke={FOREGROUND} strokeWidth={1.2} />
					<text x={centre} y={joinY + 13} textAnchor="middle" {...CAPS} fill={FOREGROUND}>
						COMBINER BOX
					</text>
					<text x={centre} y={joinY + 23} textAnchor="middle" fontSize={7} fill={MUTED}>
						{strings} {strings === 1 ? 'input' : 'inputs'}
						{fuseStrings ? ', fused' : ''}
					</text>
					<line x1={centre - 10} y1={joinY + 30} x2={centre - 10} y2={bottom} stroke={DESTRUCTIVE} strokeWidth={2} />
					<line x1={centre + 10} y1={joinY + 30} x2={centre + 10} y2={bottom} stroke={FOREGROUND} strokeWidth={2} />
				</g>
			) : null}
			{joined && combineMode === 'none' ? (
				<g>
					<line x1={positiveX} y1={stringMiddle(0)} x2={positiveX} y2={bottom} stroke={DESTRUCTIVE} strokeWidth={1.5} />
					<line x1={negativeX} y1={stringMiddle(0)} x2={negativeX} y2={bottom} stroke={FOREGROUND} strokeWidth={1.5} />
				</g>
			) : null}
			{!joined ? (
				<g>
					<line x1={left - 18} y1={stringMiddle(0)} x2={left - 18} y2={bottom} stroke={DESTRUCTIVE} strokeWidth={2} />
					<line x1={right + 18} y1={stringMiddle(0)} x2={right + 18} y2={bottom} stroke={FOREGROUND} strokeWidth={2} />
				</g>
			) : null}
			{combinerWideEnough ? (
				<text x={centre + 16} y={bottom - 2} textAnchor="start" {...CAPS} fill={MUTED}>
					TO PV BREAKER + MPPT
				</text>
			) : (
				<text x={width / 2} y={bottom - 2} textAnchor="middle" {...CAPS} fill={MUTED}>
					TO PV BREAKER + MPPT
				</text>
			)}
		</svg>
	);
}

/** A panel's label figure. Unlike the other fields it takes anything, even 0, so a missing Voc can be spoken about. */
function PanelSpecField(props: { label: string; hint: string; value: number; onChange: (value: number) => void; min: number; max: number; step: number; unit: string }) {
	const { label, hint, value, onChange, min, max, step, unit } = props;
	const [draft, setDraft] = React.useState<string | null>(null);
	return (
		<label className="min-w-0 space-y-1">
			<span className="text-muted-foreground block text-xs font-medium">{label}</span>
			<span className="border-border bg-card focus-within:ring-primary flex h-8 items-center rounded-md border focus-within:ring-2">
				<input
					type="number"
					aria-label={hint}
					value={draft ?? value}
					min={min}
					max={max}
					step={step}
					className="w-full min-w-0 bg-transparent px-2 text-sm outline-none"
					onChange={(event) => {
						setDraft(event.target.value);
						onChange(Number.parseFloat(event.target.value.replace(',', '.')) || 0);
					}}
					onBlur={() => setDraft(null)}
				/>
				<span className="text-muted-foreground pr-2 text-xs">{unit}</span>
			</span>
			<span className="text-muted-foreground block text-xs">{hint}</span>
		</label>
	);
}

function WattsStepper(props: { value: number; onChange: (value: number) => void }) {
	const { value, onChange } = props;
	const min = 50;
	const max = 700;
	const [draft, setDraft] = React.useState<string | null>(null);
	return (
		<Stepper label="Watts per panel" value={value} onChange={onChange} min={min} max={max} step={10}>
			<span className="border-border flex h-8 items-center border-y">
				<input
					type="number"
					aria-label="Watts per panel"
					value={draft ?? value}
					min={min}
					max={max}
					step={10}
					className="w-14 bg-transparent text-center text-sm outline-none"
					onFocus={() => setDraft(String(value))}
					onChange={(event) => setDraft(event.target.value)}
					onBlur={() => {
						const parsed = Number.parseFloat((draft ?? '').replace(',', '.'));
						if (!Number.isNaN(parsed)) onChange(Math.min(max, Math.max(min, parsed)));
						setDraft(null);
					}}
				/>
				<span className="text-muted-foreground pr-2 text-xs">W</span>
			</span>
		</Stepper>
	);
}

function ChargeTime(props: { totalWatts: number; maxChargeAmps: number; batteryVoltage: number; mpptName: string }) {
	const { totalWatts, maxChargeAmps, batteryVoltage, mpptName } = props;
	const firstChemistry = SOLAR_CHARGE_CHEMISTRIES[0] as (typeof SOLAR_CHARGE_CHEMISTRIES)[number];
	const [capacity, setCapacity] = React.useState(200);
	const [chemistryId, setChemistryId] = React.useState(firstChemistry.id);
	const [sunHours, setSunHours] = React.useState(4);
	const chemistry = SOLAR_CHARGE_CHEMISTRIES.find((option) => option.id === chemistryId) ?? firstChemistry;
	const { usableAh, chargeAmps, hoursToFull, ahPerDay, percentPerDay } = solarChargeTime({
		totalWatts,
		maxChargeAmps,
		systemVoltage: batteryVoltage,
		batteryAh: capacity,
		dodPercent: chemistry.dod,
		sunHours
	});
	return (
		<FoldingPanel title="How long to charge my battery?" defaultOpen>
			<div className="space-y-4">
				<div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
					<AmountField label="Battery capacity" value={capacity} onChange={setCapacity} presets={BANK_AH_PRESETS} unit="Ah" min={10} max={5000} />
					<OptionGroup
						label="Battery type"
						value={chemistryId}
						onChange={setChemistryId}
						options={SOLAR_CHARGE_CHEMISTRIES.map((option) => ({ id: option.id, label: option.label }))}
						hint={`${chemistry.dod}% usable (${usableAh} Ah)`}
					/>
					<SliderField label="Peak sun hours per day" value={sunHours} onChange={setSunHours} min={1} max={8} step={0.5} inputMin={0.5} inputMax={10} decimals={1} unit="h" />
				</div>
				<StatRow>
					<Stat label="Charge current" value={fixed(chargeAmps, 1)} unit="A" tone="accent" />
					<Stat label={`${100 - chemistry.dod}% → full, in sun hours`} value={fixed(hoursToFull, 1)} unit="h" />
					<Stat label={`Per day (${sunHours} h sun)`} value={fixed(ahPerDay, 0)} unit="Ah" />
					<Stat label="Of usable capacity, per day" value={`${fixed(percentPerDay, 0)}%`} tone={percentPerDay > 30 ? 'ink' : 'danger'} />
				</StatRow>
				<p className="text-muted-foreground text-xs">With the {mpptName}. Panels assumed to make 75% of their rating; season and shade change it.</p>
			</div>
		</FoldingPanel>
	);
}

function SolarArray() {
	const settings = useCalculatorSettings();
	const { system, standard, wireUnit } = settings;
	const isImperial = system === 'imperial';
	const startingVoltage = useStartingVoltage();
	const [batteryVoltage, setBatteryVoltage] = React.useState(startingVoltage);
	const [panelWatts, setPanelWatts] = React.useState(200);
	const [numPanels, setNumPanels] = React.useState(2);
	const [vmp, setVmp] = React.useState(20);
	const [imp, setImp] = React.useState(10);
	const [voc, setVoc] = React.useState(24.3);
	const [isc, setIsc] = React.useState(11.08);
	// Starts with every panel in series: two panels, two in series.
	const [series, setSeries] = React.useState(2);
	const [runLength, setRunLength] = useCableRun(DEFAULT_SOLAR_RUN_M);
	const [drop, setDrop] = useDropTarget();
	const [siteMinTemp, setSiteMinTemp] = React.useState(DEFAULT_SITE_MIN_TEMP_C);
	const [chosenJoin, setChosenJoin] = React.useState<JoinMode>('mc4');
	const [fuseChosen, setFuseChosen] = React.useState(false);

	const result = React.useMemo(
		() =>
			sizeSolarArray({
				panelWatts,
				vmp,
				imp,
				voc,
				isc,
				count: numPanels,
				series,
				systemVoltage: batteryVoltage,
				brand: 'generic',
				cableLengthM: runLength,
				allowedVoltageDrop: drop,
				siteMinTempC: siteMinTemp,
				installationStandard: standard,
				wireUnit
			}),
		[batteryVoltage, panelWatts, numPanels, vmp, imp, voc, isc, series, runLength, drop, siteMinTemp, standard, wireUnit]
	);
	const ranked = React.useMemo(
		() =>
			!result.failLowPv && !result.missingVoc
				? rankMppts({
						bankVoltage: batteryVoltage,
						requiredPvVoltage: result.requiredPvVoltage,
						totalIsc: result.totalIsc,
						arrayW: result.totalWatts,
						requiredChargeA: result.requiredChargeCurrent
					})
				: [],
		[result, batteryVoltage]
	);
	const picks = useProductPicks<MpptProduct>(ranked);
	const mppt = picks.selected?.entry ?? null;
	const clips = !!mppt && mppt.maxChargeCurrent < result.requiredChargeCurrent;
	const strings = result.numStrings;
	const joinMode = resolveJoin(strings, chosenJoin);
	const fuseRequired = strings >= 3 || !!result.fuseNeeded;
	const fuseStrings = fuseRequired || stringsAreFused(strings, fuseChosen);
	const join = JOINS.find((option) => option.mode === joinMode);
	const temperatureUnit = isImperial ? '°F' : '°C';

	const breakerOver = result.pvMcbAtMax;
	const carry = breakerOver
		? `the array's ${round2(result.pvCableDesignCurrent)} A`
		: `the ${result.pvMcbRating} A breaker in front of it (${round2(result.pvCableDesignCurrent)} A)`;
	const dropText =
		result.pvVoltageDropPercent != null
			? ` (${round2(result.pvVoltageDropPercent)}% drop at ${round2(result.stringVmp)} V, worked at that current; the panels' working current drops less)`
			: '';

	return (
		<div className="space-y-6">
			<Panel title="Solar panel specs">
				<div className="space-y-3">
					<Stepper
						label="Number of panels"
						value={numPanels}
						min={1}
						max={8}
						onChange={(count) => {
							setNumPanels(count);
							setSeries(nearestSeries(count, series));
						}}
					/>
					<WattsStepper value={panelWatts} onChange={setPanelWatts} />
					<div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
						<PanelSpecField label="Vmp" hint="Max power voltage" value={vmp} onChange={setVmp} min={10} max={60} step={0.1} unit="V" />
						<PanelSpecField label="Imp" hint="Max power current" value={imp} onChange={setImp} min={1} max={20} step={0.01} unit="A" />
						<PanelSpecField label="Voc" hint="Open circuit voltage" value={voc} onChange={setVoc} min={12} max={70} step={0.1} unit="V" />
						<PanelSpecField label="Isc" hint="Short circuit current" value={isc} onChange={setIsc} min={1} max={30} step={0.01} unit="A" />
					</div>
				</div>
			</Panel>

			<Panel title="Battery bank and site">
				<div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
					<OptionGroup label="Battery bank voltage" value={batteryVoltage} onChange={setBatteryVoltage} options={[12, 24, 48].map((option) => ({ id: option, label: `${option} V` }))} />
					<SliderField
						label="Coldest morning the panels will see"
						value={isImperial ? Math.round(celsiusToFahrenheit(siteMinTemp)) : siteMinTemp}
						onChange={(next) => setSiteMinTemp(isImperial ? Math.round(fahrenheitToCelsius(next) * 10) / 10 : next)}
						min={-40}
						max={isImperial ? 59 : 15}
						step={1}
						decimals={0}
						unit={temperatureUnit}
						hint="A panel's voltage rises in the cold. The controller has to survive the coldest sunrise of the year."
					/>
				</div>
			</Panel>

			<Panel title="PV cable run">
				<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
					<CableRunField label="Array to controller run" value={runLength} onChange={setRunLength} info="Roof to the cupboard the MPPT lives in, following the cable rather than the straight line." />
					<DropTargetField value={drop} onChange={setDrop} />
				</div>
			</Panel>

			<Panel title="Array configuration">
				<div className="grid gap-5 lg:grid-cols-2">
					<div className="min-w-0 space-y-4">
						<div className="grid grid-cols-2 gap-2">
							{result.configs.map((config) => {
								const selected = config.series === series;
								return (
									<Tile
										key={`${config.series}s${config.parallel}p`}
										selected={selected}
										onSelect={() => setSeries(config.series)}
										className={cn(!config.viable && !selected && 'opacity-60')}
										value={`${config.series}S${config.parallel}P`}
										caption={
											<>
												<span className="block truncate">
													{config.label === 'All Series'
														? `${numPanels} in series`
														: config.label === 'All Parallel'
															? `${numPanels} in parallel`
															: `${config.series} in series × ${config.parallel}`}
												</span>
												<span className="block truncate">
													{fixed(config.stringVoc, 0)}V · {fixed(config.stringIsc, 1)}A{config.viable ? '' : ' · no controller'}
												</span>
											</>
										}
									/>
								);
							})}
						</div>
						{strings > 1 ? (
							<OptionGroup
								label="Joining the strings"
								value={joinMode}
								onChange={setChosenJoin}
								options={JOINS.filter((option) => joinAllowed(option.mode, strings)).map((option) => ({ id: option.mode, label: option.label }))}
								hint={strings > MAX_JOINED_STRINGS ? `Branch connectors and combiner boxes take up to ${MAX_JOINED_STRINGS} strings.` : join?.parts(strings)}
							/>
						) : null}
						{strings > 1 ? (
							<label className={cn('flex items-start gap-2 text-sm', fuseRequired ? 'text-muted-foreground' : 'cursor-pointer')}>
								<input type="checkbox" checked={fuseStrings} disabled={fuseRequired} onChange={(event) => setFuseChosen(event.target.checked)} className="accent-primary mt-0.5" />
								<span>
									Fuse each string{result.fuseRating ? ` · ${result.fuseRating} A` : ''}
									<span className="text-muted-foreground block text-xs">
										{fuseRequired ? `Required with ${strings} strings. Never above the panel's max series fuse rating.` : "Optional with two strings. Never above the panel's max series fuse rating."}
									</span>
								</span>
							</label>
						) : null}
					</div>
					<div className="border-border min-w-0 self-start rounded-md border p-3 lg:sticky lg:top-24">
						<div className="mb-2 flex flex-wrap items-center justify-between gap-2">
							<span className="text-muted-foreground text-xs font-medium">
								{series}S{strings}P
							</span>
							<span className="text-muted-foreground text-xs">
								{numPanels}× {panelWatts}W = {panelWatts * numPanels}W
							</span>
						</div>
						<ArraySchematic numPanels={numPanels} panelsInSeries={series} combineMode={joinMode} fuseStrings={fuseStrings} />
					</div>
				</div>
			</Panel>

			{result.failLowPv || result.missingVoc ? null : (
				<CircuitOffer
					title="Your solar system, drawn in Wireframed"
					body="Your panels as you wired them, the PV breaker and cable you sized, and a charge controller rated like the one recommended. Open it to add the rest."
					summary={`${result.totalWatts} W array, ${series}S${strings}P, ${batteryVoltage} V bank`}
					spec={{
						kind: 'solar',
						batteryVoltage,
						panelW: panelWatts,
						vmp,
						imp,
						voc,
						isc,
						count: numPanels,
						series,
						mppt: mppt ? { label: mppt.name, chargeA: mppt.maxChargeCurrent, maxPvV: mppt.maxPvVoltage, componentId: mppt.componentId } : null,
						pvLengthM: runLength,
						pvCableMm2: result.pvCableMm2,
						pvCableUnit: wireUnit,
						pvBreakerA: result.pvMcbAtMax ? null : (result.pvMcbRating ?? null),
						combineMode: joinMode,
						fuseStrings: stringsAreFused(strings, fuseChosen) || fuseRequired,
						stringFuseA: result.fuseAtMax ? null : (result.fuseRating ?? null)
					}}
				/>
			)}
			<Panel title="Array electrical summary">
				<div className="space-y-4">
					<StatRow>
						<Stat label="Array Vmp" value={fixed(result.arrayVmp, 1)} unit="V" tone="accent" />
						<Stat label="Array Imp" value={fixed(result.arrayImp, 2)} unit="A" />
						<Stat label="String Voc" value={fixed(result.arrayVoc, 1)} unit="V" />
						<Stat label={`Voc cold (+${Math.round((result.coldVocFactor - 1) * 100)}%)`} value={fixed(result.coldVoc, 1)} unit="V" tone="danger" />
					</StatRow>
					<div>
						<KeyValue label="Total Isc (parallel strings)" value={`${fixed(result.totalIsc, 2)} A`} />
						<KeyValue label="PV circuit current (Isc × 1.25 × 1.25, NEC 690.8)" value={`${result.pvDesignCurrent} A`} />
					</div>
				</div>
			</Panel>

			<Panel title="Wiring and protection">
				<div className="space-y-3">
					<div>
						<KeyValue label="Recommended PV cable" value={result.pvCable} />
						<KeyValue label="PV breaker (double-pole DC)" value={result.pvMcbAtMax ? `over ${result.pvMcbRating} A: none` : `${result.pvMcbRating} A`} />
						{fuseStrings ? <KeyValue label="MC4 inline fuse (per string)" value={result.fuseAtMax ? `over ${result.fuseRating} A: none` : `${result.fuseRating} A`} /> : null}
					</div>
					<p className="text-muted-foreground text-xs">
						Sized by <strong className="text-foreground">{result.pvCableRule}</strong> to carry {carry} over your {formatLength(result.pvCableLengthM, system)} run{dropText}, {formatRating(result.temperatureRating, system)} cable at{' '}
						{formatTemperature(result.ambientC, system)}, never below the {isImperial ? '2.5mm² (12 AWG) minimum' : '2.5mm² minimum'} for MC4 string cable. A hot roof derates further.
					</p>
					{result.pvMcbAtMax ? (
						<Notice tone="warning">No single PV breaker on the common ladder (up to {result.pvMcbRating} A) carries this array. Split it across two controllers, each on its own breaker.</Notice>
					) : null}
					{result.pvCableMm2 != null && result.pvCableMm2 > 16 ? (
						<Notice tone="warning">That is a very heavy PV cable. Put more panels in series (higher voltage, less current) or shorten the run.</Notice>
					) : null}
				</div>
			</Panel>

			<Panel title="MPPT charge controller">
				<div className="space-y-4">
					<StatRow>
						<Stat label="Total array" value={result.totalWatts} unit="W" />
						<Stat label="Max charge current" value={result.requiredChargeCurrent} unit="A" tone="accent" />
						<Stat label="Controller PV rating" value={`${result.requiredPvVoltage}+`} unit="V" />
						<Stat label="Controller Isc rating" value={`${result.requiredIscRating}+`} unit="A" />
					</StatRow>
					<p className="text-muted-foreground text-xs">
						The PV rating covers the string on a {formatTemperature(siteMinTemp, system)} morning, when it reaches {fixed(result.coldVoc, 0)} V (NEC 690.7(A), ×{result.coldVocFactor}).
					</p>
					{mppt ? (
						<div className="space-y-3">
							<ProductPicks title="MPPT controllers that take this array" ranked={ranked} state={picks} empty="" />
							{clips ? (
								<Notice tone="warning">
									The array can make more than this controller passes on: it charges at up to {mppt.maxChargeCurrent} A ({Math.round(mppt.maxChargeCurrent * result.chargingVoltage)} W of {result.totalWatts} W). That is normal for an MPPT and helps on dull days. Check the
									controller's maximum PV power.
								</Notice>
							) : null}
							{mppt.maxPvShortCircuitCurrent == null ? (
								<p className="text-muted-foreground text-xs">
									{brandLabel(mppt.brand)} rates this controller by PV power ({mppt.maxPvPowerW} W at 12 V), not short-circuit current. The array is within it.
								</p>
							) : null}
						</div>
					) : result.missingVoc ? (
						<Notice tone="danger">Enter the panel's Voc (open-circuit voltage) from its label or datasheet. Without it there is no knowing whether a cold morning over-volts the controller.</Notice>
					) : result.failLowPv ? (
						<Notice tone="danger">
							{strings > 1 || series > 1
								? `${series} ${series === 1 ? 'panel' : 'panels'} in series make ${round2(result.arrayVmp)} V, and an MPPT needs about ${Math.ceil(result.minStringVmp)} V to charge a ${batteryVoltage} V bank. Put more panels in series.`
								: `One panel makes ${round2(result.arrayVmp)} V, and an MPPT needs about ${Math.ceil(result.minStringVmp)} V to charge a ${batteryVoltage} V bank. Put more panels in series.`}
						</Notice>
					) : (
						<Notice tone="danger">
							No MPPT in Wireframed's catalogue takes all of this on a {batteryVoltage} V bank.{' '}
							{result.failVoltage ? `The cold-morning voltage (${result.requiredPvVoltage} V) is too high: fewer panels in series. ` : ''}
							{result.failIsc ? `The short-circuit current (${result.requiredIscRating} A) is too high: fewer strings in parallel. ` : ''}
							{!result.failVoltage && !result.failIsc ? 'None takes both the voltage and the current. Split the array across two controllers.' : ''}
						</Notice>
					)}
				</div>
			</Panel>

			{mppt ? <ChargeTime totalWatts={result.totalWatts} maxChargeAmps={mppt.maxChargeCurrent} batteryVoltage={batteryVoltage} mpptName={`${brandLabel(mppt.brand)} ${mppt.name}`} /> : null}
		</div>
	);
}

export function SolarArrayPage() {
	return (
		<CalculatorShell title="Solar and MPPT calculator" lead="How much solar do I need? Size your array, wire it in series or parallel, and get a matched MPPT charge controller.">
			<SolarArray />
		</CalculatorShell>
	);
}
