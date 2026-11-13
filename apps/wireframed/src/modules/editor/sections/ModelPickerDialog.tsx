import React from 'react';
import { Button, inputClass } from '@/components/ui';
import type { CatalogModel, ComponentLibrary, ModelProperty } from '@/modules/catalog';
import { checkOwnSpecs, specFields, specDraft, specValue, type SpecField } from '@/modules/diagram';
import { DialogFrame, SectionLabel, ToggleRow } from './shared';

type Filters = Record<string, Set<string>>;

export function filterModels(models: CatalogModel[], query: string, filters: Filters, hideDiscontinued: boolean, keepId?: string): CatalogModel[] {
	const terms = query.trim().toLowerCase();
	return models.filter((model) => {
		if (hideDiscontinued && model.discontinued && model.id !== keepId) return false;
		if (terms && ![model.name, model.series ?? '', model.summary ?? '', ...(model.searchTokens ?? []), ...(model.filters ?? [])].join(' ').toLowerCase().includes(terms)) return false;
		const tags = new Set((model.filters ?? []).map((tag) => tag.toLowerCase()));
		return Object.values(filters).every((chosen) => chosen.size === 0 || [...chosen].some((value) => tags.has(value.toLowerCase())));
	});
}

function SpecList(props: { properties: ModelProperty[] }) {
	return (
		<dl className="divide-border divide-y text-xs">
			{props.properties.filter((property) => property.value).map((property) => (
				<div key={property.id} className="flex justify-between gap-3 py-1">
					<dt className="text-muted-foreground">{property.name}</dt>
					<dd className="font-mono">{property.value}</dd>
				</div>
			))}
		</dl>
	);
}

function OwnSpecs(props: { library: ComponentLibrary; from: CatalogModel; onBack: () => void; onApply: (values: Record<string, string>) => void }) {
	const { library, from, onBack, onApply } = props;
	const fields = React.useMemo(() => specFields(library, from), [library, from]);
	const original = React.useMemo(() => specDraft(fields, from), [fields, from]);
	const [draft, setDraft] = React.useState(original);
	const checks = checkOwnSpecs(fields, draft);
	const blocked = checks.some((check) => check.tone === 'danger');
	const isBranded = !!library.brand && library.brand !== 'generic';
	const fieldCheck = (field: SpecField) => checks.find((check) => check.fieldId === field.id);
	return (
		<div className="space-y-2">
			<p className="text-muted-foreground text-xs">
				{isBranded ? `Type the figures from your own datasheet. They replace the ${library.brand} model's, so the component won't be linked to a ${library.brand} part any more.` : 'Type the figures from your own datasheet. Anything you leave keeps the value shown.'}
			</p>
			<p className="text-xs font-medium">{library.title} · starting from {from.name}</p>
			{fields.length === 0 ? <p className="text-muted-foreground text-sm">This model has no figures to change here. Edit it in the inspector instead.</p> : null}
			<div className="max-h-80 space-y-2 overflow-y-auto pr-1">
				{fields.map((field) => {
					const check = fieldCheck(field);
					const changed = draft[field.id] !== original[field.id];
					return (
						<label key={field.id} className="block">
							<span className="text-muted-foreground mb-1 block text-xs font-medium">
								{field.name}
								{field.kind === 'number' && field.unit ? ` (${field.unit})` : ''}
							</span>
							{field.kind === 'choice' ? (
								<select aria-label={field.name} className={inputClass} value={draft[field.id]} onChange={(event) => setDraft({ ...draft, [field.id]: event.target.value })}>
									{field.options.map((option) => (
										<option key={option}>{option}</option>
									))}
								</select>
							) : (
								<input aria-label={field.name} inputMode="decimal" aria-invalid={check?.tone === 'danger' || undefined} className={inputClass} value={draft[field.id]} onChange={(event) => setDraft({ ...draft, [field.id]: event.target.value })} />
							)}
							{changed && !check ? <span className="text-muted-foreground mt-0.5 block text-xs">Changed from {original[field.id]}</span> : null}
							{check ? <span className={`mt-0.5 block text-xs ${check.tone === 'danger' ? 'text-destructive' : 'text-warning'}`}>{check.message}</span> : null}
						</label>
					);
				})}
			</div>
			{checks.filter((check) => !check.fieldId).map((check) => (
				<p key={check.message} className={`text-xs ${check.tone === 'danger' ? 'text-destructive' : 'text-warning'}`}>
					{check.message}
				</p>
			))}
			<div className="flex justify-between gap-2 pt-1">
				<Button onClick={onBack}>Back to models</Button>
				<Button variant="primary" disabled={blocked} onClick={() => onApply(Object.fromEntries(fields.map((field) => [field.id, specValue(field, draft[field.id] ?? '')])))}>
					Use these specs
				</Button>
			</div>
		</div>
	);
}

/** Choose the exact model: search, filter, see its specifications, or type your own. */
export function ModelPickerDialog(props: {
	library: ComponentLibrary;
	currentModelId?: string | undefined;
	onSelect: (model: CatalogModel) => void;
	onApplyCustom?: ((values: Record<string, string>) => void) | undefined;
	onClose: () => void;
}) {
	const { library, currentModelId, onSelect, onApplyCustom, onClose } = props;
	const [query, setQuery] = React.useState('');
	const [filters, setFilters] = React.useState<Filters>({});
	const hasDiscontinued = library.models.some((model) => model.discontinued);
	const [hideDiscontinued, setHideDiscontinued] = React.useState(hasDiscontinued);
	const [selectedId, setSelectedId] = React.useState<string | null>(currentModelId ?? null);
	const [ownFrom, setOwnFrom] = React.useState<CatalogModel | null>(null);
	const results = React.useMemo(() => filterModels(library.models, query, filters, hideDiscontinued, currentModelId), [library, query, filters, hideDiscontinued, currentModelId]);
	const selected = library.models.find((model) => model.id === selectedId) ?? null;
	const toggleFilter = (key: string, value: string) =>
		setFilters((before) => {
			const next = new Set(before[key]);
			if (next.has(value)) next.delete(value);
			else next.add(value);
			return { ...before, [key]: next };
		});
	const countFor = (key: string, value: string): number => filterModels(library.models, query, { ...filters, [key]: new Set([value]) }, hideDiscontinued, currentModelId).length;
	const fallback = selected ?? library.models[0];
	const isFiltering = query.trim() !== '' || Object.values(filters).some((chosen) => chosen.size > 0);
	return (
		<DialogFrame title={library.title} description="Pick the exact model you're using. Filter or search the range, then choose a model to see its specifications." onClose={onClose} width="max-w-4xl">
			{ownFrom && onApplyCustom ? (
				<OwnSpecs library={library} from={ownFrom} onBack={() => setOwnFrom(null)} onApply={onApplyCustom} />
			) : (
				<div className="grid grid-cols-[minmax(0,1fr)_18rem] gap-4">
					<div className="min-w-0 space-y-2">
						<input aria-label="Search models" type="search" className={inputClass} placeholder="Search models…" value={query} onChange={(event) => setQuery(event.target.value)} />
						{library.filters?.map((group) => (
							<div key={group.key} className="flex flex-wrap items-center gap-1">
								<span className="text-muted-foreground text-xs font-medium">{group.label}:</span>
								{group.options.map((option) => {
									const isOn = filters[group.key]?.has(option.value) === true;
									const count = countFor(group.key, option.value);
									return (
										<button key={option.value} type="button" aria-pressed={isOn} disabled={!isOn && count === 0} onClick={() => toggleFilter(group.key, option.value)} className={`border-border rounded-full border px-2 py-0.5 text-xs disabled:opacity-40 ${isOn ? 'bg-primary text-primary-foreground' : 'bg-card'}`}>
											{option.label} <span className="opacity-60">{count}</span>
										</button>
									);
								})}
							</div>
						))}
						<div className="flex items-center justify-between gap-2">
							<span className="text-muted-foreground text-xs">
								{results.length} of {library.models.length} models
							</span>
							{hasDiscontinued ? <ToggleRow label={`Hide discontinued (${library.models.filter((model) => model.discontinued).length})`} checked={hideDiscontinued} onChange={setHideDiscontinued} /> : null}
						</div>
						<ul aria-label="Models" className="border-border max-h-96 divide-y overflow-y-auto rounded-md border">
							{results.map((model) => (
								<li key={model.id}>
									<button type="button" aria-pressed={model.id === selectedId} onClick={() => setSelectedId(model.id)} className={`hover:bg-muted w-full p-2 text-left ${model.id === selectedId ? 'bg-muted' : ''}`}>
										<span className="block text-sm font-medium">
											{model.name}
											{model.id === currentModelId ? <span className="text-primary ml-2 text-xs">Current</span> : null}
											{model.discontinued ? <span className="text-warning ml-2 text-xs">Discontinued</span> : null}
										</span>
										{model.summary ? <span className="text-muted-foreground block text-xs">{model.summary}</span> : null}
									</button>
								</li>
							))}
							{results.length === 0 ? (
								<li className="p-3 text-center text-sm">
									<p className="text-muted-foreground mb-2">{onApplyCustom ? 'No models match. Enter the figures from your own datasheet instead.' : 'No models match.'}</p>
									{isFiltering ? (
										<Button
											onClick={() => {
												setQuery('');
												setFilters({});
											}}
										>
											Reset filters
										</Button>
									) : null}
								</li>
							) : null}
						</ul>
						{onApplyCustom && fallback ? <Button onClick={() => setOwnFrom(fallback)}>Enter my own specs</Button> : null}
					</div>
					<aside className="border-border min-w-0 border-l pl-4">
						{selected ? (
							<div className="space-y-2">
								<h3 className="text-sm font-semibold">{selected.name}</h3>
								{selected.discontinued ? <p className="text-warning text-xs">No longer made or sold.</p> : null}
								{selected.summary ? <p className="text-muted-foreground text-xs">{selected.summary}</p> : null}
								{selected.datasheetUrl ? (
									<a href={selected.datasheetUrl} target="_blank" rel="noreferrer" className="block text-xs underline underline-offset-2">
										{library.brand} product page
									</a>
								) : null}
								<SectionLabel>Specifications</SectionLabel>
								<div className="max-h-72 overflow-y-auto">
									<SpecList properties={selected.properties} />
								</div>
								<p className="text-muted-foreground text-xs">Specs from official {library.brand} datasheets. Cross-check before installation.</p>
								<Button variant="primary" className="w-full" onClick={() => onSelect(selected)}>
									{selected.id === currentModelId ? 'Re-apply this model' : 'Use this model'}
								</Button>
							</div>
						) : (
							<p className="text-muted-foreground text-sm">Select a model to see its specifications.</p>
						)}
					</aside>
				</div>
			)}
			<div className="mt-3 flex justify-end">
				<Button onClick={onClose}>Cancel</Button>
			</div>
		</DialogFrame>
	);
}
