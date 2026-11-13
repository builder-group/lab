import { Link } from '@tanstack/react-router';
import React from 'react';
import { inputClass } from '@/components/ui';
import { cn } from '@/lib';
import {
	COMMON_SIZES,
	convertSize,
	findGauge,
	GAUGES,
	gaugeName,
	isSizeLarger,
	nextMetricUp,
	ohmsPer1000Ft,
	type ConversionDirection
} from '../logic/awg';
import { CalculatorShell, Notice, OptionGroup, Panel, useCalculatorSettings } from '../shell';

const OVER_LARGEST = 'none (over 500mm²)';

const metricText = (mm2: number | null): string => (mm2 === null ? OVER_LARGEST : `${mm2}mm²`);

export function AwgConverterPage() {
	return (
		<CalculatorShell
			title="AWG to mm² converter"
			lead="Convert between American Wire Gauge (AWG) and metric mm² cable sizes, with the next metric size up and a full reference table."
			showStandard={false}
			howItWorks={
				<>
					<p>
						If you're working with US-spec components or following American wiring guides, you'll encounter{' '}
						<strong>AWG (American Wire Gauge)</strong> sizes. European and UK installations use <strong>metric mm²</strong>. The two systems don't
						map 1:1: for example, 10 AWG is 5.26mm², but the nearest standard metric size is <strong>6mm²</strong> (always round up for safety).
					</p>
					<p>
						This converter uses the <strong>ASTM B258</strong> areas for each gauge and maps it to the <strong>next IEC 60228 metric size up</strong>.
						Going the other way, it gives the closest gauge and the smallest stocked gauge at least as big. The reference table includes each size's
						resistance. What a cable may carry is not a conversion: it depends on the standard you build to, its insulation and how it is run, so size
						that with the wire size calculator.
					</p>
				</>
			}
		>
			<AwgConverter />
		</CalculatorShell>
	);
}

function WireSizeLink(props: { children: React.ReactNode }) {
	const { children } = props;
	return (
		<Link to="/calculators/$slug" params={{ slug: 'wire-size' }} className="text-primary hover:underline">
			{children}
		</Link>
	);
}

function AwgConverter() {
	const { system } = useCalculatorSettings();
	const [direction, setDirection] = React.useState<ConversionDirection>('awg-to-mm');
	const [text, setText] = React.useState('');
	const [selected, setSelected] = React.useState<string | null>(null);
	const toAwg = direction === 'mm-to-awg';
	const result = React.useMemo(() => convertSize(text, direction), [text, direction]);
	const imperial = system === 'imperial';
	const resistanceText = (ohmPerKm: number): string =>
		imperial ? `${ohmsPer1000Ft(ohmPerKm)} Ω/1000 ft` : `${ohmPerKm} Ω/km`;

	return (
		<div className="space-y-6">
			<Panel>
				<div className="space-y-4">
					<OptionGroup
						label="Conversion direction"
						hideLabel
						value={direction}
						onChange={(next) => {
							setDirection(next);
							setText('');
						}}
						options={[
							{ id: 'awg-to-mm' as const, label: 'AWG → mm²' },
							{ id: 'mm-to-awg' as const, label: 'mm² → AWG' }
						]}
					/>
					<div className="grid items-start gap-4 sm:grid-cols-2">
						<label className="block min-w-0">
							<span className="text-muted-foreground mb-1 block text-xs font-medium">{toAwg ? 'Cable size (mm²)' : 'AWG size'}</span>
							<input
								className={inputClass}
								value={text}
								onChange={(event) => setText(event.target.value)}
								placeholder={toAwg ? 'e.g. 6, 25, 50' : 'e.g. 10, 4/0, 0000, 250 kcmil'}
								type={toAwg ? 'number' : 'text'}
								min={toAwg ? 0.1 : undefined}
								step={toAwg ? 0.1 : undefined}
								inputMode={toAwg ? 'decimal' : 'text'}
							/>
						</label>
						{result ? (
							<output className="border-primary bg-primary/5 block min-w-0 space-y-1 rounded-lg border p-3">
								{toAwg ? (
									<>
										<p className="flex flex-wrap items-center gap-2 text-sm">
											<span className="font-medium">{result.inputMm2}mm²</span>
											<span aria-hidden>→</span>
											<span className="text-primary font-mono text-lg">{gaugeName(result.awg)}</span>
										</p>
										<p className="text-muted-foreground text-xs">
											Closest gauge by area ({result.exactMm2}mm²). At least as big, in a size that is stocked:{' '}
											<strong className="text-foreground">{result.awgUp ? gaugeName(result.awgUp) : 'none, over 1000 kcmil'}</strong>.
										</p>
									</>
								) : (
									<>
										<p className="flex flex-wrap items-center gap-2 text-sm">
											<span className="font-medium">{gaugeName(result.awg)}</span>
											<span aria-hidden>→</span>
											<span className="text-primary font-mono text-lg">{result.exactMm2}mm²</span>
										</p>
										<p className="text-muted-foreground text-xs">
											Next metric size up: <strong className="text-foreground">{metricText(result.nearestStd)}</strong>
											{result.nearestStd !== null && isSizeLarger(result.exactMm2, result.nearestStd) ? ' (a size larger)' : ''}
										</p>
									</>
								)}
								<p className="text-muted-foreground text-xs">Resistance: {resistanceText(result.ohm_per_km)}</p>
							</output>
						) : text.trim() ? (
							<p className="bg-muted/50 text-muted-foreground rounded-lg p-3 text-sm">
								{toAwg
									? 'Enter a positive number in mm².'
									: 'No matching size. Try a gauge from 20 to 1 (14 and thinner come in even sizes), 1/0 to 4/0, or 250–1000 kcmil.'}
							</p>
						) : null}
					</div>
				</div>
			</Panel>
			<div className="grid gap-3 sm:grid-cols-2">
				<Panel title="Common van build sizes, next metric size up">
					<ul className="text-sm">
						{COMMON_SIZES.map(({ awg, use }) => {
							const gauge = findGauge(awg);
							return (
								<li key={awg} className="border-border/60 border-b py-1 last:border-b-0">
									<span className="flex justify-between gap-3 font-mono">
										<span>{awg} AWG</span>
										<span className="text-muted-foreground">→ {gauge ? metricText(nextMetricUp(gauge.mm2)) : '—'}</span>
									</span>
									<span className="text-muted-foreground block text-xs">{use}</span>
								</li>
							);
						})}
					</ul>
				</Panel>
				<Panel title="Key differences">
					<ul className="text-muted-foreground list-inside list-disc space-y-1.5 text-xs">
						<li>
							<strong className="text-foreground">AWG</strong> runs backwards: a smaller number is a thicker cable. North American cable and kit is sold
							in it (Renogy, Battle Born, Blue Sea).
						</li>
						<li>
							<strong className="text-foreground">mm²</strong> is the copper's cross-sectional area: larger is thicker. Cable in the UK, Europe and
							Australia is sold in it.
						</li>
						<li>
							AWG sizes don't map exactly onto metric ones. Swapping a gauge for metric cable, take the{' '}
							<strong className="text-foreground">next metric size up</strong>, never the one just under it.
						</li>
					</ul>
				</Panel>
			</div>
			<section className="border-border bg-card overflow-hidden rounded-lg border">
				<h2 className="font-display border-border border-b px-4 py-2 text-sm font-semibold">Full conversion table</h2>
				<div className="overflow-x-auto">
					<table className="w-full text-sm">
						<thead>
							<tr className="text-muted-foreground text-left text-xs">
								<th className="px-3 py-2 font-medium">AWG</th>
								<th className="px-3 py-2 font-medium" title="Calculated from ASTM B258 AWG formula">
									Exact mm²
								</th>
								<th className="px-3 py-2 font-medium" title="The smallest IEC 60228 size at least as big as the gauge: the metric cable that carries at least as much.">
									Next metric up
								</th>
								<th className="hidden px-3 py-2 text-right font-medium sm:table-cell">{imperial ? 'Ω/1000 ft' : 'Ω/km'} (20 °C)</th>
							</tr>
						</thead>
						<tbody>
							{GAUGES.map((gauge) => {
								const next = nextMetricUp(gauge.mm2);
								const isSelected = selected === gauge.awg;
								return (
									<tr
										key={gauge.awg}
										data-selected={isSelected || undefined}
										onClick={() => setSelected(isSelected ? null : gauge.awg)}
										className={cn('border-border/60 hover:bg-muted/50 cursor-pointer border-t', isSelected && 'bg-primary/10 font-medium')}
									>
										<td className="px-3 py-1.5 font-mono">{gauge.awg}</td>
										<td className="px-3 py-1.5 font-mono">{gauge.mm2}mm²</td>
										<td className="px-3 py-1.5">
											<span className="font-mono">{metricText(next)}</span>
											{next !== null && isSizeLarger(gauge.mm2, next) ? (
												<span className="text-muted-foreground ml-1 text-xs">(a size larger)</span>
											) : null}
										</td>
										<td className="text-muted-foreground hidden px-3 py-1.5 text-right tabular-nums sm:table-cell">
											{imperial ? ohmsPer1000Ft(gauge.ohm_per_km) : gauge.ohm_per_km}
										</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
			</section>
			<Panel title="Assumptions and data sources">
				<div className="text-muted-foreground grid gap-3 text-xs sm:grid-cols-2">
					<div className="space-y-1">
						<h3 className="text-foreground font-medium">What a size carries</h3>
						<p>
							A conversion says how big a cable is, not how much it may carry. That depends on the standard you build to, the cable's insulation rating
							and how it is run: the same 6 AWG carries far more as a single conductor in free air than bundled in conduit. Size it for your circuit
							with the <WireSizeLink>wire size calculator</WireSizeLink>.
						</p>
					</div>
					<div className="space-y-1">
						<h3 className="text-foreground font-medium">Conversion data</h3>
						<ul className="list-inside list-disc space-y-0.5">
							<li>
								<strong>ASTM B258</strong>: the AWG areas
							</li>
							<li>
								<strong>IEC 60228</strong>: standard metric cable sizes
							</li>
							<li>Resistance: stranded copper at 20 °C, about 3% above solid wire of the same area (ρ = 1.724 × 10⁻⁸ Ω·m)</li>
							<li>
								Metric equivalents always <strong>round up</strong> to the next size
							</li>
						</ul>
					</div>
				</div>
			</Panel>
			<Notice>
				The conversion is a size reference. What a cable may carry depends on its insulation, how it is installed and its surroundings: use the wire size
				calculator for that.
			</Notice>
		</div>
	);
}
