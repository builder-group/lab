import React from 'react';
import { Button, inputClass } from '@/components/ui';
import type { DiagramDoc } from '@/modules/diagram';
import { SuppliesDialog } from '@/modules/exports/SuppliesDialog';
import { usePriceBook } from '@/modules/pricebook';
import { useDiagramDefaults } from '@/modules/settings';
import {
	cableLength,
	CURRENCIES,
	CURRENCY_SYMBOLS,
	estimateCost,
	formatMoney,
	rememberCurrency,
	storedCurrency,
	type Currency
} from './estimate';

function Section(props: { title: string; total: string; children: React.ReactNode }) {
	const { title, total, children } = props;
	return (
		<section className="mt-5">
			<div className="border-border mb-1 flex items-baseline justify-between border-b pb-1">
				<h3 className="font-display text-sm font-semibold">{title}</h3>
				<span className="text-sm font-medium">{total}</span>
			</div>
			<table className="w-full text-sm">
				<tbody>{children}</tbody>
			</table>
		</section>
	);
}

function Row(props: { label: string; detail?: string; quantity: string; cost?: string }) {
	const { label, detail, quantity, cost } = props;
	return (
		<tr className="border-border/60 border-b last:border-0">
			<td className="py-1 pr-3">
				{label}
				{detail ? <span className="text-muted-foreground ml-2 text-xs">{detail}</span> : null}
			</td>
			<td className="text-muted-foreground w-20 py-1 pr-3 text-right font-mono text-xs whitespace-nowrap">{quantity}</td>
			<td className="w-24 py-1 text-right whitespace-nowrap">{cost}</td>
		</tr>
	);
}

/** The system's parts list with a rough cost, ready to read or download as a spreadsheet. */
export function CostsDialog(props: { doc: DiagramDoc; name: string; onNotice: (message: string) => void; onClose: () => void }) {
	const { doc, name, onNotice, onClose } = props;
	const [isExporting, setIsExporting] = React.useState(false);
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const [currency, setCurrency] = React.useState<Currency>(storedCurrency);
	const priceBook = usePriceBook();
	const imperial = useDiagramDefaults().unitSystem === 'imperial';
	// Worked out on every render, since a change to the price book changes it too.
	const estimate = estimateCost(doc);
	const money = (value: Parameters<typeof formatMoney>[0]): string => formatMoney(value, currency);
	const guessedRuns = estimate.cables.reduce((total, line) => total + line.estimatedRuns, 0);

	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);

	const changeCurrency = (next: Currency) => {
		setCurrency(next);
		rememberCurrency(next);
	};

	return (
		<dialog
			ref={dialogRef}
			aria-labelledby="costs-title"
			onClose={onClose}
			className="bg-card text-foreground m-auto max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-lg p-6 shadow-xl backdrop:bg-black/40"
		>
			<div className="flex items-start justify-between gap-4">
				<div>
					<h2 id="costs-title" className="font-display text-xl font-semibold">
						Parts and costs
					</h2>
					<p className="font-display mt-2 text-3xl font-semibold">{money(estimate.total)}</p>
					<p className="text-muted-foreground text-sm">
						Rough estimate for {estimate.pricedCount} of {estimate.partCount} parts, plus cable and terminals.
					</p>
				</div>
				<div className="w-24 shrink-0">
					<select
						aria-label="Currency"
						className={inputClass}
						value={currency}
						onChange={(event) => changeCurrency(event.target.value as Currency)}
					>
						{CURRENCIES.map((option) => (
							<option key={option} value={option}>
								{CURRENCY_SYMBOLS[option]} {option.toUpperCase()}
							</option>
						))}
					</select>
				</div>
			</div>

			{estimate.partCount === 0 ? <p className="text-muted-foreground mt-6 text-sm">Add some parts to see a list.</p> : null}

			{estimate.parts.length > 0 ? (
				<Section title="Parts" total={money(estimate.partsTotal)}>
					{estimate.parts.map((line) => (
						<Row key={line.label} label={line.label} quantity={`× ${line.count}`} cost={money(line.cost)} />
					))}
				</Section>
			) : null}

			{estimate.cables.length > 0 ? (
				<Section title="Cable" total={money(estimate.wiringTotal)}>
					{estimate.cables.map((line) => (
						<Row
							key={`${line.size}-${line.cable}-${line.solar}`}
							label={line.size}
							detail={`${line.cable}${line.solar ? ' solar' : ''}`}
							quantity={cableLength(line.metres, imperial)}
							{...(line.size === 'Supplied' ? {} : { cost: money(line.cost) })}
						/>
					))}
				</Section>
			) : null}

			{estimate.consumables.length > 0 ? (
				<Section title="Terminals and heat shrink" total={money(estimate.consumablesTotal)}>
					{estimate.consumables.map((line) => (
						<Row
							key={`${line.kind}-${line.label}-${line.description}`}
							label={line.label}
							detail={line.description}
							quantity={`× ${line.quantity}`}
							cost={money(line.cost)}
						/>
					))}
				</Section>
			) : null}

			{estimate.unpriced.length > 0 ? (
				<p className="text-muted-foreground mt-4 text-sm">No price available for: {estimate.unpriced.join(', ')}.</p>
			) : null}
			{guessedRuns > 0 ? (
				<p className="text-muted-foreground mt-2 text-sm">
					{guessedRuns} {guessedRuns === 1 ? 'cable has' : 'cables have'} no length set, so each is counted as {cableLength(1, imperial)}.
				</p>
			) : null}
			<p className="text-muted-foreground mt-2 text-xs">
				{priceBook.length > 0
					? 'Prices come from your price book where it has them, and typical figures elsewhere.'
					: 'Prices are typical figures for planning. Check them with your supplier.'}
			</p>

			<div className="mt-6 flex justify-end gap-2">
				<Button onClick={() => setIsExporting(true)} disabled={estimate.partCount === 0}>
					Download supplies CSV
				</Button>
				<Button variant="primary" onClick={() => dialogRef.current?.close()}>
					Done
				</Button>
			</div>
			{isExporting ? <SuppliesDialog doc={doc} name={name} onNotice={onNotice} onClose={() => setIsExporting(false)} /> : null}
		</dialog>
	);
}
