import React from 'react';
import { Button, CommitInput, Field, inputClass } from '@/components/ui';
import data from '@/modules/exports/schedule-data.json';
import { readPercent, setPricingRules, usePricingRules, type PricingRules } from './rules';

const CATEGORIES = data.materialCategories;
const BRANDS = Object.entries(data.brandLabels as Record<string, string>).sort((a, b) => a[1].localeCompare(b[1]));

type RateField = 'markupByCategory' | 'markupByBrand';

function RateList(props: { title: string; addLabel: string; field: RateField; rules: PricingRules; choices: [string, string][] }) {
	const { title, addLabel, field, rules, choices } = props;
	const rates = rules[field];
	const names = new Map(choices);
	const unused = choices.filter(([id]) => rates[id] === undefined);
	const [picked, setPicked] = React.useState('');
	const setRate = (id: string, value: number | null) => {
		const { [id]: _old, ...rest } = rates;
		setPricingRules({ ...rules, [field]: value === null ? rest : { ...rest, [id]: value } });
	};
	return (
		<div>
			<h4 className="mb-1 text-sm font-medium">{title}</h4>
			<ul className="mb-2 flex flex-col gap-1">
				{Object.entries(rates).map(([id, rate]) => (
					<li key={id} className="flex items-center gap-2 text-sm">
						<span className="min-w-0 flex-1 truncate">{names.get(id) ?? id}</span>
						<div className="w-20">
							<CommitInput aria-label={`Markup for ${names.get(id) ?? id}, percent`} type="number" value={String(rate)} onCommit={(text) => setRate(id, readPercent(text))} />
						</div>
						<Button variant="ghost" aria-label={`Remove the markup for ${names.get(id) ?? id}`} onClick={() => setRate(id, null)}>
							Remove
						</Button>
					</li>
				))}
			</ul>
			<div className="flex items-center gap-2">
				<select aria-label={addLabel} className={inputClass} value={picked} onChange={(event) => setPicked(event.target.value)}>
					<option value="">{addLabel}</option>
					{unused.map(([id, label]) => (
						<option key={id} value={id}>
							{label}
						</option>
					))}
				</select>
				<Button
					disabled={!picked}
					onClick={() => {
						setRate(picked, rules.defaultMarkupPct ?? 0);
						setPicked('');
					}}
				>
					Add
				</Button>
			</div>
		</div>
	);
}

/** Markups turn a cost into a price where the book has no price of its own. Tax is shown on the bill's totals. */
export function PricingRulesSection() {
	const rules = usePricingRules();
	return (
		<div className="border-border mb-4 rounded-md border p-3">
			<h3 className="text-sm font-semibold">Pricing rules</h3>
			<p className="text-muted-foreground mb-3 text-xs">
				A line with a cost and no price takes your markup: the brand's rate first, then the category's, then the default. Tax is added to the bill of materials' totals.
			</p>
			<div className="mb-3 flex flex-wrap gap-3">
				<div className="w-36">
					<Field label="Default markup (%)">
						<CommitInput aria-label="Default markup, percent" type="number" value={rules.defaultMarkupPct === null ? '' : String(rules.defaultMarkupPct)} onCommit={(text) => setPricingRules({ ...rules, defaultMarkupPct: readPercent(text) })} />
					</Field>
				</div>
				<div className="w-36">
					<Field label="Tax (%)">
						<CommitInput aria-label="Tax, percent" type="number" value={rules.taxPct === null ? '' : String(rules.taxPct)} onCommit={(text) => setPricingRules({ ...rules, taxPct: readPercent(text) })} />
					</Field>
				</div>
			</div>
			<div className="grid gap-4 sm:grid-cols-2">
				<RateList title="Markup by category" addLabel="Add a category" field="markupByCategory" rules={rules} choices={CATEGORIES.map((category) => [category.id, category.label])} />
				<RateList title="Markup by brand" addLabel="Add a brand" field="markupByBrand" rules={rules} choices={BRANDS} />
			</div>
		</div>
	);
}
