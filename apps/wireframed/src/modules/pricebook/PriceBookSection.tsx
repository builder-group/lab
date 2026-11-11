import React from 'react';
import { Button, CommitInput, Field, inputClass } from '@/components/ui';
import { loadPalette, type PaletteEntry } from '@/modules/catalog';
import { FILE_KINDS, saveFile } from '@/modules/exports/save';
import { formatWireSize, useEngineStatus } from '@/modules/engine';
import { CURRENCIES, CURRENCY_SYMBOLS, type Currency } from '@/modules/costs/money';
import { parsePriceBookCsv, priceBookToCsv, type PriceBookEntry, type PriceBookImportProblem } from './book';
import { isKnownPriceKey, priceBookItems, templateEntries } from './items';
import { PricingRulesSection } from './PricingRulesSection';
import { priceBookCurrency, removePriceBookEntry, savePriceBookEntries, setPriceBookCurrency, usePriceBook } from './store';

const parseAmount = (value: string): number | undefined => {
	const amount = Number(value);
	return value.trim() !== '' && Number.isFinite(amount) && amount >= 0 ? amount : undefined;
};

function EntryRow(props: { entry: PriceBookEntry }) {
	const { entry } = props;
	const change = (patch: Partial<PriceBookEntry>) => void savePriceBookEntries([{ ...entry, ...patch }]);
	const changeAmount = (field: 'cost' | 'price', value: string) => {
		const { [field]: _old, ...rest } = entry;
		const amount = parseAmount(value);
		void savePriceBookEntries([amount === undefined ? rest : { ...rest, [field]: amount }]);
	};
	return (
		<tr className="border-border/60 border-b last:border-0">
			<td className="py-1 pr-2">
				<span className="block">{entry.label}</span>
				<span className="text-muted-foreground block font-mono text-xs break-all">{entry.id}</span>
			</td>
			<td className="w-20 py-1 pr-2">
				<CommitInput aria-label={`Cost of ${entry.label}`} type="number" value={String(entry.cost ?? '')} onCommit={(value) => changeAmount('cost', value)} />
			</td>
			<td className="w-20 py-1 pr-2">
				<CommitInput aria-label={`Price of ${entry.label}`} type="number" value={String(entry.price ?? '')} onCommit={(value) => changeAmount('price', value)} />
			</td>
			<td className="w-28 py-1 pr-2">
				<CommitInput aria-label={`Supplier of ${entry.label}`} value={entry.supplier ?? ''} onCommit={(supplier) => change({ supplier })} />
			</td>
			<td className="py-1 text-right">
				<Button variant="ghost" aria-label={`Remove ${entry.label}`} onClick={() => void removePriceBookEntry(entry.id)}>
					Remove
				</Button>
			</td>
		</tr>
	);
}

/** Your own prices, used in place of the typical figures in every estimate. */
export function PriceBookSection() {
	const book = usePriceBook();
	const engine = useEngineStatus();
	const [palette, setPalette] = React.useState<PaletteEntry[]>([]);
	const [currency, setCurrency] = React.useState<Currency>(priceBookCurrency);
	const [picked, setPicked] = React.useState('');
	const [amount, setAmount] = React.useState('');
	const [addError, setAddError] = React.useState<string | null>(null);
	const [report, setReport] = React.useState<{ imported: number; problems: PriceBookImportProblem[] } | null>(null);
	const fileRef = React.useRef<HTMLInputElement>(null);

	React.useEffect(() => {
		loadPalette()
			.then(setPalette)
			.catch(() => setPalette([]));
	}, []);

	const items = React.useMemo(
		() => (engine.state === 'ready' ? priceBookItems(palette, formatWireSize) : []),
		[palette, engine.state]
	);

	const changeCurrency = (next: Currency) => {
		setCurrency(next);
		setPriceBookCurrency(next);
	};

	const add = async (event: React.FormEvent) => {
		event.preventDefault();
		const item = items.find((candidate) => candidate.label === picked || candidate.id === picked);
		const price = parseAmount(amount);
		if (!item) {
			setAddError('Pick an item from the list.');
			return;
		}
		if (price === undefined) {
			setAddError('Enter a price.');
			return;
		}
		setAddError(null);
		await savePriceBookEntries([{ ...item, currency, price }]);
		setPicked('');
		setAmount('');
	};

	const download = () => {
		const csv = priceBookToCsv(templateEntries(items, book, currency), currency);
		void saveFile(new Blob([csv], { type: 'text/csv' }), 'price-book.csv', FILE_KINDS.csv);
	};

	const importFile = async (file: File) => {
		const partIds = new Set(palette.map((entry) => entry.baseComponentId ?? entry.id));
		const { entries, problems } = parsePriceBookCsv(await file.text(), {
			currency,
			isKnownKey: (key) => isKnownPriceKey(key, partIds)
		});
		await savePriceBookEntries(entries);
		setReport({ imported: entries.length, problems });
	};

	return (
		<section aria-labelledby="price-book-title">
			<h2 id="price-book-title" className="font-display text-lg font-semibold">
				Price book
			</h2>
			<p className="text-muted-foreground mb-4 text-sm">
				Your own prices. Costs and parts lists use them in place of the typical figures. Prices are never converted between currencies.
			</p>

			<div className="mb-4 flex flex-wrap items-end gap-3">
				<div className="w-32">
					<Field label="Price book currency">
						<select
							className={inputClass}
							value={currency}
							disabled={book.length > 0}
							onChange={(event) => changeCurrency(event.target.value as Currency)}
						>
							{CURRENCIES.map((option) => (
								<option key={option} value={option}>
									{CURRENCY_SYMBOLS[option]} {option.toUpperCase()}
								</option>
							))}
						</select>
					</Field>
				</div>
				<Button onClick={download} disabled={items.length === 0}>
					Download file
				</Button>
				<Button onClick={() => fileRef.current?.click()}>Upload file</Button>
				<input
					ref={fileRef}
					type="file"
					accept=".csv,text/csv"
					aria-label="Price book file"
					className="hidden"
					onChange={(event) => {
						const file = event.target.files?.[0];
						event.target.value = '';
						if (file) void importFile(file);
					}}
				/>
			</div>
			{book.length > 0 ? <p className="text-muted-foreground mb-3 text-xs">Remove every price to change the currency.</p> : null}

			<PricingRulesSection />

			{report ? (
				<div role="status" className="border-border mb-4 rounded-md border p-3 text-sm">
					<p className="font-medium">
						{report.imported} {report.imported === 1 ? 'price' : 'prices'} imported.
					</p>
					{report.problems.length > 0 ? (
						<ul className="text-destructive mt-1 list-inside list-disc">
							{report.problems.map((problem) => (
								<li key={`${problem.line ?? 'file'}-${problem.message}`}>
									{problem.line ? `Line ${problem.line}: ` : ''}
									{problem.message}
								</li>
							))}
						</ul>
					) : null}
				</div>
			) : null}

			<form className="mb-4 flex flex-wrap items-end gap-2" onSubmit={(event) => void add(event)}>
				<div className="min-w-56 flex-1">
					<Field label="Item">
						<input
							className={inputClass}
							list="price-book-items"
							placeholder="Search parts and cable"
							value={picked}
							onChange={(event) => setPicked(event.target.value)}
						/>
					</Field>
					<datalist id="price-book-items">
						{items.map((item) => (
							<option key={item.id} value={item.label} />
						))}
					</datalist>
				</div>
				<div className="w-28">
					<Field label={`Price (${currency.toUpperCase()})`}>
						<input className={inputClass} type="number" step="any" min="0" value={amount} onChange={(event) => setAmount(event.target.value)} />
					</Field>
				</div>
				<Button type="submit">Add price</Button>
			</form>
			{addError ? (
				<p role="alert" className="text-destructive mb-3 text-sm">
					{addError}
				</p>
			) : null}

			{book.length === 0 ? (
				<p className="text-muted-foreground border-border rounded-md border border-dashed py-8 text-center text-sm">No prices yet.</p>
			) : (
				<table className="w-full text-sm">
					<thead>
						<tr className="text-muted-foreground border-border border-b text-left text-xs">
							<th className="py-1 font-medium">Item</th>
							<th className="py-1 font-medium">Cost</th>
							<th className="py-1 font-medium">Price</th>
							<th className="py-1 font-medium">Supplier</th>
							<th />
						</tr>
					</thead>
					<tbody>
						{book.map((entry) => (
							<EntryRow key={entry.id} entry={entry} />
						))}
					</tbody>
				</table>
			)}
		</section>
	);
}
