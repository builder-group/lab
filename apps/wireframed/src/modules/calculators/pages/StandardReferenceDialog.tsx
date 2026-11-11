import React from 'react';
import { Button } from '@/components/ui';
import { cn } from '@/lib';
import type { ElectricalStandard, StandardId } from '@/modules/electrical';
import {
	activeDerating,
	ambientColumns,
	awgRows,
	groupingRowLabel,
	metricRows,
	REFERENCE_RATINGS,
	referenceMethod,
	smallConductorList,
	type ActiveDerating,
	type AmpacityRow
} from '../logic/reference';
import { getStandard, isRatingPublished } from '../logic/standards';
import { CALCULATOR_STANDARDS, OptionGroup } from '../shell';

const headClass = 'text-muted-foreground px-2 py-1 text-left text-xs font-medium';
const numClass = 'px-2 py-1 text-right tabular-nums';

/** The tables the sizing engine reads, with the current page's derating applied on request. */
export function StandardReferenceDialog(props: {
	onClose: () => void;
	standardId: StandardId;
	highlightMetric?: number | undefined;
	highlightAwg?: string | undefined;
	initialRating?: number;
	effectiveAmbientC?: number;
	effectiveCircuits?: number;
	effectiveMethodId?: string;
}) {
	const { onClose, standardId, highlightMetric, highlightAwg, initialRating = 90, effectiveAmbientC, effectiveCircuits, effectiveMethodId } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const [selected, setSelected] = React.useState<StandardId>(standardId);
	const [rating, setRating] = React.useState(initialRating);
	const [showEffective, setShowEffective] = React.useState(true);

	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);

	const standard = getStandard(selected);
	const canApply =
		selected === standardId && effectiveAmbientC !== undefined && effectiveCircuits !== undefined && effectiveMethodId !== undefined;
	const applying = showEffective && canApply;
	const method = referenceMethod(selected, effectiveMethodId);
	const activeRating = isRatingPublished(standard, rating) ? rating : 90;
	const active: ActiveDerating | null = applying
		? activeDerating({
				standard: selected,
				ambientC: effectiveAmbientC,
				circuits: effectiveCircuits,
				methodId: method.id,
				rating
			})
		: null;
	// NEC free air has its own table, used when it's the method in force.
	const table = applying && method.ampacity ? method.ampacity : standard.ampacity;
	const conductors = standard.derating.groupingCounts === 'conductors';

	return (
		<dialog
			ref={dialogRef}
			aria-label="Ampacity and derating reference"
			onClose={onClose}
			className="bg-card text-foreground m-auto max-h-[90dvh] w-[calc(100vw-2rem)] max-w-4xl overflow-y-auto rounded-lg p-0 backdrop:bg-black/50"
		>
			<header className="border-border bg-card sticky top-0 z-10 flex items-start justify-between gap-3 border-b p-4">
				<div className="min-w-0">
					<h2 className="font-display text-lg font-semibold">Ampacity and derating reference</h2>
					<p className="text-muted-foreground text-sm">
						The exact tables the wire-sizing engine reads. Switch standard or insulation rating to compare.
					</p>
				</div>
				<Button className="shrink-0" onClick={() => dialogRef.current?.close()}>
					Close
				</Button>
			</header>
			<div className="space-y-4 p-4">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<OptionGroup
						label="Installation standard"
						hideLabel
						value={selected}
						onChange={setSelected}
						options={CALCULATOR_STANDARDS.map((option) => ({ id: option.id, label: getStandard(option.id).shortLabel }))}
					/>
					<p className="text-muted-foreground text-xs">{standard.ampacity.basis}</p>
				</div>
				<div className="flex items-center justify-between gap-2 text-sm">
					<span className="font-medium">{standard.ampacity.citation}</span>
					{standard.ampacity.citationUrl ? (
						<a href={standard.ampacity.citationUrl} target="_blank" rel="noopener noreferrer" className="text-primary shrink-0 hover:underline">
							Reference
						</a>
					) : null}
				</div>
				{active ? (
					<div className="border-border bg-muted/40 space-y-1 rounded-md border p-3 text-xs">
						<div className="flex items-center justify-between gap-2">
							<span className="font-medium">Your active derating</span>
							<Button variant="ghost" onClick={() => setShowEffective(false)}>
								Hide effective column
							</Button>
						</div>
						<p className="text-muted-foreground">
							Ambient <b className="text-foreground">{active.ambientC}°C</b> (×{active.ambientFactor.toFixed(2)}) · Bundling{' '}
							<b className="text-foreground">{active.circuits}</b> {active.circuits === 1 ? 'circuit' : 'circuits'}
							{conductors ? ' of 2 conductors (a three-phase circuit counts 3)' : ''} (×{active.groupingFactor.toFixed(2)}) · {active.methodLabel.startsWith('Method') ? '' : 'Method '}
							<b className="text-foreground">{active.methodLabel}</b> (×{active.methodFactor.toFixed(2)}
							{active.capColumnC ? `, capped at its ${active.capColumnC} °C column` : ''})
						</p>
						<p>
							Combined factor: <strong>×{active.factor.toFixed(2)}</strong> applied to base ampacity below.
						</p>
					</div>
				) : !showEffective ? (
					<Button variant="ghost" onClick={() => setShowEffective(true)}>
						Show effective ampacity column
					</Button>
				) : null}
				<OptionGroup
					label="Insulation rating"
					hideLabel
					value={activeRating}
					onChange={setRating}
					options={REFERENCE_RATINGS.filter((value) => isRatingPublished(standard, value)).map((value) => ({
						id: value,
						label: `${value} °C`
					}))}
				/>
				{table !== standard.ampacity ? (
					<p className="text-muted-foreground text-xs">Showing {table.citation}, your installation method's table.</p>
				) : null}
				<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<div>
						<h3 className="text-muted-foreground mb-1.5 text-xs font-medium">Metric (mm²)</h3>
						<AmpacityTable sizeLabel="Size (mm²)" rows={metricRows(table, activeRating, active)} highlight={highlightMetric} active={active} />
					</div>
					<div>
						<h3 className="text-muted-foreground mb-1.5 text-xs font-medium">AWG</h3>
						<AmpacityTable sizeLabel="Size (AWG)" rows={awgRows(table, activeRating, active)} highlight={highlightAwg} active={active} />
					</div>
				</div>
				<div className="border-border grid grid-cols-1 gap-4 border-t pt-3 md:grid-cols-2">
					<AmbientTable standard={standard} />
					<GroupingTable standard={standard} />
				</div>
				<Terminations standard={standard} />
				<div className="border-border text-muted-foreground space-y-1 border-t pt-3 text-sm">
					<p>
						<span className="text-foreground font-medium">Voltage drop target:</span>{' '}
						{standard.voltageDrop.nonCritical !== standard.voltageDrop.critical
							? `${standard.voltageDrop.nonCritical}% applied to every circuit (critical ${standard.voltageDrop.critical}% available per-wire)`
							: `${standard.voltageDrop.nonCritical}% applied to every circuit`}{' '}
						· {standard.voltageDrop.citation}
					</p>
					<p className="text-xs">
						Wireframed doesn't classify loads as critical vs non-critical, so the stricter target is used everywhere unless you override a
						specific wire.
					</p>
					<p>
						<span className="text-foreground font-medium">Continuous load factor:</span> ×{standard.continuous.factor} ·{' '}
						{standard.continuous.citation}
					</p>
				</div>
			</div>
		</dialog>
	);
}

function AmpacityTable<Size extends string | number>(props: {
	sizeLabel: string;
	rows: AmpacityRow<Size>[];
	highlight: Size | undefined;
	active: ActiveDerating | null;
}) {
	const { sizeLabel, rows, highlight, active } = props;
	return (
		<table className="w-full text-sm">
			<thead>
				<tr>
					<th className={headClass}>{sizeLabel}</th>
					<th className={cn(headClass, 'text-right')}>Base (A)</th>
					{active ? <th className={cn(headClass, 'text-right')}>Effective (A) × {active.factor.toFixed(2)}</th> : null}
				</tr>
			</thead>
			<tbody>
				{rows.map((row) => (
					<tr key={row.size} className={cn('border-border/60 border-t', row.size === highlight && 'bg-primary/10 font-medium')}>
						<td className="px-2 py-1 font-mono">{row.size}</td>
						<td className={numClass}>{row.amps}</td>
						{active ? <td className={cn(numClass, 'text-primary')}>{row.effective}</td> : null}
					</tr>
				))}
			</tbody>
		</table>
	);
}

function AmbientTable(props: { standard: ElectricalStandard }) {
	const { standard } = props;
	const columns = ambientColumns(standard);
	const title = (
		<h3 className="text-muted-foreground text-xs font-medium">Ambient correction · {standard.derating.ambientCitation}</h3>
	);
	if (columns) {
		const byRating = standard.derating.ambientByRating ?? {};
		return (
			<div className="space-y-2">
				{title}
				<table className="w-full text-sm">
					<thead>
						<tr>
							<th className={headClass}>Ambient up to (°C)</th>
							{columns.columns.map((column) => (
								<th key={column} className={cn(headClass, 'text-right')}>
									{column} °C
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{columns.temps.map((temp) => (
							<tr key={temp} className="border-border/60 border-t">
								<td className="px-2 py-1 font-mono">{temp}</td>
								{columns.columns.map((column) => {
									const row = byRating[column]?.find((candidate) => candidate.tempC === temp);
									return (
										<td key={column} className={numClass}>
											{row ? row.factor.toFixed(2) : '—'}
										</td>
									);
								})}
							</tr>
						))}
					</tbody>
				</table>
				<p className="text-muted-foreground text-xs">
					Banded, not interpolated: 31–35 °C reads the 35 °C row. A dash means that conductor may not be used at that ambient.
				</p>
			</div>
		);
	}
	return (
		<div className="space-y-2">
			{title}
			<table className="w-full text-sm">
				<thead>
					<tr>
						<th className={headClass}>Ambient (°C)</th>
						<th className={cn(headClass, 'text-right')}>Factor</th>
					</tr>
				</thead>
				<tbody>
					{standard.derating.ambient.map((row) => (
						<tr key={row.tempC} className="border-border/60 border-t">
							<td className="px-2 py-1 font-mono">{row.tempC}</td>
							<td className={numClass}>{row.factor.toFixed(2)}</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

function GroupingTable(props: { standard: ElectricalStandard }) {
	const { standard } = props;
	const conductors = standard.derating.groupingCounts === 'conductors';
	return (
		<div className="space-y-2">
			<h3 className="text-muted-foreground text-xs font-medium">Grouping · {standard.derating.groupingCitation}</h3>
			<table className="w-full text-sm">
				<thead>
					<tr>
						<th className={headClass}>{conductors ? 'Current-carrying conductors' : 'Circuits'}</th>
						<th className={cn(headClass, 'text-right')}>Factor</th>
					</tr>
				</thead>
				<tbody>
					{standard.derating.grouping.map((row, index) => (
						<tr key={row.circuits} className="border-border/60 border-t">
							<td className="px-2 py-1 font-mono">{groupingRowLabel(standard, index)}</td>
							<td className={numClass}>{row.factor.toFixed(2)}</td>
						</tr>
					))}
				</tbody>
			</table>
			{conductors ? (
				<p className="text-muted-foreground text-xs">
					Each circuit is two current-carrying conductors (DC pair, L + N, or L1 + L2), three for a balanced three-phase circuit. Grounding
					conductors never count.
				</p>
			) : null}
		</div>
	);
}

function Terminations(props: { standard: ElectricalStandard }) {
	const { standard } = props;
	const { terminationLimit, smallConductorLimits, minimumConductor } = standard;
	if (!terminationLimit && !smallConductorLimits) return null;
	return (
		<div className="border-border text-muted-foreground space-y-1 border-t pt-3 text-sm">
			{terminationLimit ? (
				<p>
					<span className="text-foreground font-medium">Terminations (AC circuits):</span> {terminationLimit.lowColumnC} °C column for circuits
					of {terminationLimit.thresholdAmps} A or less, {terminationLimit.highColumnC} °C above, checked before derating ·{' '}
					{terminationLimit.citation}
				</p>
			) : null}
			{smallConductorLimits ? (
				<p>
					<span className="text-foreground font-medium">Small conductors (AC circuits):</span> {smallConductorList(standard)} protection ·{' '}
					{smallConductorLimits.citation}
				</p>
			) : null}
			{minimumConductor ? (
				<p>
					<span className="text-foreground font-medium">Smallest conductor:</span> {minimumConductor.awg} AWG · {minimumConductor.citation}
				</p>
			) : null}
			<p className="text-xs">
				The effective column above is the derated insulation figure. On an AC circuit a conductor's allowable ampacity is also capped by its
				termination column; DC circuits are sized by the table and deratings alone.
			</p>
		</div>
	);
}
