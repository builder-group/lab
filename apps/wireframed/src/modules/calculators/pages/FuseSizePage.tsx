import { Link } from '@tanstack/react-router';
import React from 'react';
import { CircuitOffer } from '../draw/CircuitOffer';
import { useStartingVoltage } from '../shell';
import { cn } from '@/lib';
import { FUSE_LOAD_TYPES, fuseCurrent, sizeFuse } from '../logic/fuseSize';
import { standardProfile } from '../logic/standards';
import {
	CalculatorColumns,
	CalculatorShell,
	FieldBlock,
	Notice,
	OptionGroup,
	Panel,
	SliderField,
	useCalculatorSettings
} from '../shell';
import { formatRating, formatTemperature } from '../units';

export function FuseSizePage() {
	return (
		<CalculatorShell
			title="Fuse size calculator"
			lead="What size fuse do I need? Find the fuse rating for any appliance or circuit in a 12 V, 24 V or 48 V system, and the cable that fuse protects."
			howItWorks={
				<>
					<p>
						Every circuit needs a fuse, and <strong>the fuse must protect the cable, not just the appliance</strong>. A common mistake is
						fitting a fuse based only on the device's current draw, without checking that the cable can handle the fuse rating. This calculator
						sizes the fuse using the <strong>125% continuous load rule</strong> and shows the smallest cable that can safely carry that fuse
						rating.
					</p>
					<p>
						It covers all common 12 V fuse types: <strong>Blade (ATC/ATO)</strong> for lighter circuits, <strong>MIDI</strong> for mid-range
						loads, and <strong>MEGA/ANL</strong> for high-current circuits like inverters and battery mains. It also says where a{' '}
						<strong>Class-T fuse</strong> belongs: on a lithium bank's main fuse and inverter feed, where only it can break the fault current.
					</p>
				</>
			}
		>
			<FuseSizeCalculator />
		</CalculatorShell>
	);
}

const LOAD_LABELS: Record<string, string> = { continuous: 'Continuous', 'non-continuous': 'Non-continuous' };

function WireSizeLink(props: { children: React.ReactNode; className?: string }) {
	const { children, className } = props;
	return (
		<Link to="/calculators/$slug" params={{ slug: 'wire-size' }} className={cn('text-primary hover:underline', className)}>
			{children}
		</Link>
	);
}

function FuseSizeCalculator() {
	const { standard, system, wireUnit } = useCalculatorSettings();
	const [mode, setMode] = React.useState<'watts' | 'amps'>('watts');
	const [watts, setWatts] = React.useState(200);
	const [amps, setAmps] = React.useState(17);
	const startingVoltage = useStartingVoltage();
	const [voltage, setVoltage] = React.useState(startingVoltage);
	const [loadType, setLoadType] = React.useState('continuous');

	const current = fuseCurrent(mode, watts, amps, voltage);
	const continuous = loadType === 'continuous';
	const result = React.useMemo(
		() => sizeFuse({ standard, wireUnit, amps: current, voltage, continuous }),
		[standard, wireUnit, current, voltage, continuous]
	);
	const { best, guide, designCurrent, cable, usable, inRange } = result;
	const profile = standardProfile(standard);
	const multiplier = guide.loadMultiplier;
	const margin = Math.round((multiplier - 1) * 100);
	const cableText = cable ?? '';

	return (
		<div className="space-y-6">
			<CalculatorColumns
				inputs={
					<Panel title="Circuit details">
						<div className="space-y-5">
							<FieldBlock label="I know my…" hint={mode === 'watts' ? `= ${current} A at ${voltage} V` : undefined}>
								<OptionGroup
									label="Input mode"
									hideLabel
									fill
									value={mode}
									onChange={setMode}
									options={[
										{ id: 'watts' as const, label: 'Watts' },
										{ id: 'amps' as const, label: 'Amps' }
									]}
								/>
								{mode === 'watts' ? (
									<SliderField
										label="Load, watts"
										hideLabel
										value={watts}
										onChange={setWatts}
										min={5}
										max={5000}
										step={5}
										inputMin={1}
										inputMax={20000}
										decimals={0}
										unit="W"
									/>
								) : (
									<SliderField
										label="Circuit current, amps"
										hideLabel
										value={amps}
										onChange={setAmps}
										min={1}
										max={400}
										inputMin={0.1}
										inputMax={1000}
										decimals={1}
										unit="A"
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
							<FieldBlock
								label="Load type"
								info="A continuous load (3 hours or more) takes a fuse rated at 125% of its current. An intermittent load still gets a 10% margin."
								hint={FUSE_LOAD_TYPES.find((row) => row.id === loadType)?.description}
							>
								<OptionGroup
									label="Load type"
									hideLabel
									fill
									value={loadType}
									onChange={setLoadType}
									options={FUSE_LOAD_TYPES.map((row) => ({ id: row.id, label: LOAD_LABELS[row.id] ?? row.label }))}
								/>
							</FieldBlock>
						</div>
					</Panel>
				}
				results={
					<div className="space-y-4 md:sticky md:top-4">
						{best ? (
							<CircuitOffer
								title="Your circuit, drawn in Wireframed"
								body="The battery, this fuse, your load and a cable it protects. Open it to wire in the rest of your system."
								summary={`${best.rating} A ${best.info.label}, ${current} A at ${voltage} V`}
								spec={{ kind: 'circuit', voltage, amps: current, lengthM: 2, continuous, fuse: { family: best.family, ratingA: best.rating } }}
							/>
						) : null}
						{best ? (
							<section aria-label="Result" className="border-border border-l-primary bg-primary/5 space-y-2 rounded-lg border border-l-2 p-4">
								<h2 className="font-display text-lg font-semibold">
									{best.rating} A {best.info.label}
								</h2>
								<p className="text-muted-foreground text-sm">
									Circuit current: {current} A × {multiplier} ({continuous ? 'continuous' : 'intermittent'}) = {designCurrent} A, and the next
									rating sold at or above it
								</p>
								<p className="text-muted-foreground text-sm">
									Smallest cable this fuse protects: <strong className="text-foreground">{cableText}</strong> (
									{formatRating(profile.defaultTempRating, system)} cable at {formatTemperature(profile.defaultAmbientC, system)}, run singly). A long
									run, a hot space or a bundle needs more.
								</p>
								{best.underMin ? (
									<Notice tone="warning">
										The smallest {best.info.label} sold is {best.rating} A, which is larger than this circuit needs. The cable above is sized to carry
										it.
									</Notice>
								) : null}
								<p>
									<WireSizeLink className="text-sm">Size the cable for your run in the wire size calculator. It pairs the same fuse with it</WireSizeLink>
								</p>
								<p className="text-muted-foreground text-xs italic">{best.info.note}</p>
							</section>
						) : (
							<Notice tone="warning" title={`No single fuse covers ${designCurrent}A`}>
								<p className="text-muted-foreground">
									{inRange.length > 0
										? `The largest catalogue rating in range is ${Math.max(...inRange.map((row) => row.rating))} A, which is below the design current. A circuit this size needs a different protective device: a high-current DC breaker, or parallel feeds each with their own fuse.`
										: 'A circuit this size is outside the fuse families this guide covers. Size it as parallel feeds, each with its own protection.'}
								</p>
							</Notice>
						)}
					</div>
				}
			/>
			{usable.length > 1 ? (
				<section className="border-border bg-card overflow-hidden rounded-lg border">
					<h2 className="font-display border-border border-b px-4 py-2 text-sm font-semibold">Compatible fuse types</h2>
					<ul>
						{usable.map((row, index) => (
							<li key={row.family} className={cn('border-border/60 border-t px-4 py-3 first:border-t-0', index === 0 && 'border-l-primary bg-primary/5 border-l-2')}>
								<p className="flex flex-wrap items-center gap-2 text-sm font-medium">
									{row.rating} A {row.info.label}
									{index === 0 ? <span className="border-primary/40 bg-primary/10 rounded-full border px-2 py-0.5 text-xs font-normal">Recommended</span> : null}
								</p>
								<p className="text-muted-foreground mt-0.5 text-xs">{row.info.note}</p>
							</li>
						))}
					</ul>
				</section>
			) : null}
			<details className="border-border bg-card rounded-lg border">
				<summary className="cursor-pointer px-4 py-3 text-sm font-semibold">How this was calculated</summary>
				<div className="border-border text-muted-foreground space-y-3 border-t px-4 pt-4 pb-5 text-xs">
					<div className="space-y-1">
						<h3 className="text-foreground text-sm font-medium">1. Circuit current</h3>
						<p className="font-mono">
							{mode === 'watts' ? `I = P ÷ V = ${watts} W ÷ ${voltage} V = ${current} A` : `I = ${amps} A (direct input)`}
						</p>
					</div>
					<div className="space-y-1">
						<h3 className="text-foreground text-sm font-medium">2. Design current (with safety factor)</h3>
						<p className="font-mono">
							I_design = {current} A × {multiplier} = {designCurrent} A
						</p>
						<p className="italic">
							{continuous ? `${margin}% above the load for a continuous circuit (NEC 210.20(A))` : `A ${margin}% margin for an intermittent load`}
						</p>
					</div>
					<div className="space-y-1">
						<h3 className="text-foreground text-sm font-medium">3. Fuse selection rule</h3>
						<p>
							The fuse rating must be <strong className="text-foreground">≥ the design current</strong>, so the next rung up each family is actually
							sold in is selected: the same catalogues the app snaps a fuse to on the canvas.
						</p>
						<p>
							The fuse must also never be larger than the cable's derated ampacity. The minimum cable above carries it at reference conditions; the{' '}
							<WireSizeLink>wire size calculator</WireSizeLink> adds your run's length, temperature and bundling.
						</p>
					</div>
					<div className="space-y-1">
						<h3 className="text-foreground text-sm font-medium">4. Result</h3>
						<p>
							{best ? (
								<>
									Smallest catalogued {best.info.label} ≥ {designCurrent} A → <strong className="text-foreground">{best.rating} A</strong>
								</>
							) : (
								`No family in range is sold in a rating that reaches ${designCurrent} A`
							)}
						</p>
					</div>
				</div>
			</details>
			<Notice tone="warning" title="Critical safety rules">
				<ul className="text-muted-foreground list-inside list-disc space-y-0.5 text-xs">
					<li>
						The fuse protects the <strong className="text-foreground">cable</strong>, not the appliance. Never install a fuse larger than the cable's
						ampacity.
					</li>
					<li>Fuse every positive as close to the battery as you can: within 7 in (178 mm) under ABYC E-11.</li>
					<li>
						On a battery main or an inverter feed from a lithium bank, use a <strong className="text-foreground">Class-T</strong>: ANL and MEGA cannot
						safely break its fault current. Further down the system, ANL or MEGA is fine.
					</li>
				</ul>
			</Notice>
			<Panel title="Standards and references">
				<ul className="text-muted-foreground list-inside list-disc space-y-0.5 text-xs">
					<li>
						<strong className="text-foreground">BS 7671:2018+A2:2022</strong>: Regulation 433.1: Fuse must not exceed cable's current-carrying capacity
					</li>
					<li>
						<strong className="text-foreground">NEC 240.4</strong>: Overcurrent protection shall not exceed conductor ampacity
					</li>
					<li>
						<strong className="text-foreground">ABYC E-11</strong>: Fuse within 7 in (178 mm) of the battery positive terminal
					</li>
					<li>
						<strong className="text-foreground">EN 1648-2</strong>: Overcurrent protection for leisure vehicle DC circuits
					</li>
					<li>125% continuous load factor: NEC 210.19(A)(1) for the conductor, 210.20(A) for the fuse</li>
				</ul>
			</Panel>
		</div>
	);
}
