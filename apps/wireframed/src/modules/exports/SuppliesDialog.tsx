import React from 'react';
import { Button, Field, inputClass } from '@/components/ui';
import { fileBaseName } from '@/modules/diagram/export';
import { loadPalette } from '@/modules/catalog';
import { storedCurrency } from '@/modules/costs/money';
import type { DiagramDoc } from '@/modules/diagram/types';
import { getDiagramDefaults } from '@/modules/settings';
import { chooseSaveTarget, csvBlob, FILE_KINDS } from './save';
import { buildSuppliesCsv, loadSupplyOptions, saveSupplyOptions, SUPPLY_CURRENCIES, SUPPLY_SECTIONS, type SupplyOptions } from './supplies';

const COMMON = SUPPLY_CURRENCIES.filter((currency) => currency.common);
const OTHER = SUPPLY_CURRENCIES.filter((currency) => !currency.common).sort((a, b) => a.label.localeCompare(b.label));

/** The supplies export: which sections, whether to show prices, and in what currency. */
export function SuppliesDialog(props: { doc: DiagramDoc; name: string; onNotice: (message: string) => void; onClose: () => void }) {
	const { doc, name, onNotice, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const [options, setOptions] = React.useState<SupplyOptions>(() => loadSupplyOptions(storedCurrency()));
	const canExport = Object.values(options.sections).some(Boolean);

	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);

	const download = async () => {
		saveSupplyOptions(options);
		const stem = fileBaseName(name);
		const save = chooseSaveTarget(`${stem}-supplies${FILE_KINDS.csv.extension}`, FILE_KINDS.csv);
		try {
			const palette = await loadPalette();
			const csv = buildSuppliesCsv(doc, palette, name, { ...options, unitSystem: getDiagramDefaults().unitSystem });
			const result = await save(csvBlob(csv));
			if (result !== 'cancelled') dialogRef.current?.close();
		} catch (cause) {
			onNotice(cause instanceof Error ? cause.message : 'Could not export the supplies list');
		}
	};

	return (
		<dialog ref={dialogRef} className="bg-card text-foreground m-auto max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-lg p-6 shadow-xl backdrop:bg-black/40" onClose={onClose}>
			<h2 className="font-display text-lg font-semibold">Export Supplies CSV</h2>
			<p className="text-muted-foreground mt-1 mb-4 text-sm">Choose what to include in your CSV. Your preferences are remembered for next time.</p>

			<fieldset>
				<legend className="mb-2 text-sm font-medium">Include in export</legend>
				<div className="flex flex-col gap-2">
					{SUPPLY_SECTIONS.map((section) => (
						<label key={section.key} className="flex items-start gap-2 text-sm">
							<input
								type="checkbox"
								className="mt-0.5"
								checked={options.sections[section.key]}
								onChange={(event) => setOptions({ ...options, sections: { ...options.sections, [section.key]: event.target.checked } })}
							/>
							<span>
								{section.label}
								{section.hint ? <span className="text-muted-foreground block text-xs">{section.hint}</span> : null}
							</span>
						</label>
					))}
				</div>
				{canExport ? null : (
					<p role="alert" className="text-destructive mt-2 text-sm">
						Select at least one section to export.
					</p>
				)}
			</fieldset>

			<label className="mt-4 flex items-start gap-2 text-sm">
				<input type="checkbox" className="mt-0.5" checked={options.showPrices} onChange={(event) => setOptions({ ...options, showPrices: event.target.checked })} />
				<span>
					Show estimated prices
					<span className="text-muted-foreground block text-xs">Adds Unit Price + Line Total columns and a cost summary.</span>
				</span>
			</label>

			{options.showPrices ? (
				<div className="mt-3 max-w-64">
					<Field label="Currency">
						<select className={inputClass} value={options.currency} onChange={(event) => setOptions({ ...options, currency: event.target.value })}>
							<optgroup label="Common">
								{COMMON.map((currency) => (
									<option key={currency.code} value={currency.code}>
										{currency.iso} · {currency.label}
									</option>
								))}
							</optgroup>
							<optgroup label="All currencies">
								{OTHER.map((currency) => (
									<option key={currency.code} value={currency.code}>
										{currency.iso} · {currency.label}
									</option>
								))}
							</optgroup>
						</select>
					</Field>
				</div>
			) : null}

			<div className="mt-6 flex justify-end gap-2">
				<Button onClick={() => dialogRef.current?.close()}>Cancel</Button>
				<Button variant="primary" disabled={!canExport} onClick={() => void download()}>
					Export CSV
				</Button>
			</div>
		</dialog>
	);
}
