import React from 'react';
import { Button, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import { CURRENCY_SYMBOLS, storedCurrency } from '@/modules/costs/estimate';
import { DiagramThumbnail } from '@/modules/dashboard/DiagramThumbnail';
import { createDiagram, listDiagrams } from '@/modules/diagram';
import { loadEngine, useEngineStatus } from '@/modules/engine';
import { offerTourOnFirstDiagram } from '@/modules/tour/progress';
import { buildTemplate, GENERATED_NOTICE, type BuiltTemplate } from './build';
import { COMPLEXITIES, COMPLEXITY_LABELS, filterTemplates, NO_FILTERS, SOURCE_LABELS, specsFor, TEMPLATES, type ChargingSource, type Complexity, type StarterTemplate, type TemplateFilters } from './catalog';
import { HelpMeChoose } from './HelpMeChoose';

const architectureLabel = (template: StarterTemplate): string => (template.specs.architecture === 'AC + DC' ? 'AC / DC' : 'DC only');

function chipClass(selected: boolean): string {
	return cn('rounded-md border px-2 py-1 text-xs', selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted');
}

const SPEC_ROWS: { key: keyof ReturnType<typeof specsFor>; label: string }[] = [
	{ key: 'batteryCapacity', label: 'Battery' },
	{ key: 'solarSize', label: 'Solar' },
	{ key: 'inverterSize', label: 'Inverter' },
	{ key: 'alternatorCharging', label: 'Alternator charging' },
	{ key: 'shoreCharger', label: 'Shore charging' },
	{ key: 'systemVoltage', label: 'System voltage' }
];

function Filters(props: { filters: TemplateFilters; onChange: (filters: TemplateFilters) => void; count: number }) {
	const { filters, onChange, count } = props;
	const toggleSource = (source: ChargingSource) =>
		onChange({
			...filters,
			chargingSources: filters.chargingSources.includes(source) ? filters.chargingSources.filter((item) => item !== source) : [...filters.chargingSources, source]
		});
	const isFiltered = filters.complexity !== null || filters.architecture !== null || filters.chargingSources.length > 0 || filters.voltage !== null;
	return (
		<div className="border-border space-y-2 border-b px-3 py-2">
			<div className="grid grid-cols-3 gap-2">
				<select
					aria-label="Complexity"
					className={inputClass}
					value={filters.complexity ?? ''}
					onChange={(event) => onChange({ ...filters, complexity: (event.target.value || null) as Complexity | null })}
				>
					<option value="">Any complexity</option>
					{COMPLEXITIES.map((level) => (
						<option key={level} value={level}>
							{COMPLEXITY_LABELS[level]}
						</option>
					))}
				</select>
				<select
					aria-label="System architecture"
					className={inputClass}
					value={filters.architecture ?? ''}
					onChange={(event) => onChange({ ...filters, architecture: event.target.value || null })}
				>
					<option value="">AC or DC</option>
					<option value="AC + DC">AC + DC</option>
					<option value="DC Only">DC only</option>
				</select>
				<select aria-label="System voltage" className={inputClass} value={filters.voltage ?? ''} onChange={(event) => onChange({ ...filters, voltage: event.target.value || null })}>
					<option value="">Any voltage</option>
					<option value="12V">12 V</option>
					<option value="24V">24 V</option>
				</select>
			</div>
			<div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Charging sources">
				{(Object.keys(SOURCE_LABELS) as ChargingSource[]).map((source) => (
					<button key={source} type="button" aria-pressed={filters.chargingSources.includes(source)} className={chipClass(filters.chargingSources.includes(source))} onClick={() => toggleSource(source)}>
						{SOURCE_LABELS[source]}
					</button>
				))}
				<span className="text-muted-foreground ml-auto text-xs">
					<strong className="text-foreground">{count}</strong> {count === 1 ? 'template' : 'templates'}
				</span>
				{isFiltered ? (
					<Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => onChange(NO_FILTERS)}>
						Clear
					</Button>
				) : null}
			</div>
		</div>
	);
}

function Fact(props: { label: string; value: string }) {
	const { label, value } = props;
	return (
		<div className="flex justify-between gap-3 py-0.5 text-sm">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="text-right font-medium">{value}</dd>
		</div>
	);
}

function BuiltFacts(props: { built: BuiltTemplate }) {
	const { facts } = props.built;
	const currency = storedCurrency();
	return (
		<dl>
			<Fact label="Battery" value={`${facts.batteryAh} Ah${facts.batteryCount > 1 ? ` in ${facts.batteryCount} batteries` : ''}`} />
			{facts.solarW ? <Fact label="Solar" value={`${facts.solarW} W`} /> : null}
			{facts.inverterW ? <Fact label={facts.inverterCharger ? 'Inverter-charger' : 'Inverter'} value={`${facts.inverterW} W`} /> : null}
			{facts.dcdcA ? <Fact label="DC-DC charger" value={`${facts.dcdcA} A`} /> : null}
			{facts.mainsChargerA ? <Fact label="Mains charger" value={`${facts.mainsChargerA} A`} /> : null}
			<Fact label="Parts and cables" value={`${facts.partCount} parts, ${facts.wireCount} cables`} />
			<Fact label="Estimated cost" value={`${CURRENCY_SYMBOLS[currency]}${Math.round(facts.cost[currency]).toLocaleString()}`} />
			<Fact label="Safety issues" value={facts.safetyIssues === 0 ? 'None found' : String(facts.safetyIssues)} />
		</dl>
	);
}

function Detail(props: { template: StarterTemplate; brand: string | null; onBrand: (brand: string) => void; onUse: (built: BuiltTemplate) => void; onBack?: () => void }) {
	const { template, brand, onBrand, onUse, onBack } = props;
	const engine = useEngineStatus();
	const [built, setBuilt] = React.useState<BuiltTemplate | null>(null);
	const [error, setError] = React.useState<string | null>(null);

	React.useEffect(() => {
		if (engine.state !== 'ready') return;
		let cancelled = false;
		setBuilt(null);
		setError(null);
		buildTemplate(template, brand)
			.then((result) => {
				if (!cancelled) setBuilt(result);
			})
			.catch((cause: Error) => {
				if (!cancelled) setError(cause.message);
			});
		return () => {
			cancelled = true;
		};
	}, [template, brand, engine.state]);

	const specs = specsFor(template, brand);
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
				{onBack ? (
					<Button variant="ghost" className="h-7 px-2 text-xs" onClick={onBack}>
						‹ All templates
					</Button>
				) : null}
				<div>
					<h3 className="font-display text-lg font-semibold">{template.name}</h3>
					<p className="text-muted-foreground text-xs">
						{architectureLabel(template)} · {template.specs.systemVoltage} · {COMPLEXITY_LABELS[template.complexity]}
					</p>
				</div>
				<p className="text-muted-foreground text-sm">{template.description}</p>
				{template.variants.length > 0 ? (
					<div>
						<p className="text-muted-foreground mb-1.5 text-xs font-medium">Choose a version</p>
						<div role="group" aria-label="Version" className="flex flex-wrap gap-1.5">
							{template.variants.map((variant) => (
								<button key={variant.brand} type="button" aria-pressed={brand === variant.brand} className={chipClass(brand === variant.brand)} onClick={() => onBrand(variant.brand)}>
									{variant.brandDisplayName}
								</button>
							))}
						</div>
					</div>
				) : null}

				<section aria-label="The template's spec">
					<h4 className="text-muted-foreground mb-1 text-xs font-medium">The template's spec</h4>
					<dl>
						{SPEC_ROWS.flatMap(({ key, label }) => {
							const value = specs[key];
							return value ? [<Fact key={key} label={label} value={value} />] : [];
						})}
					</dl>
				</section>

				<section aria-label="What gets generated" className="border-border rounded-md border p-3">
					<h4 className="mb-1 text-sm font-medium">What gets generated</h4>
					<p className="text-muted-foreground mb-2 text-xs">{GENERATED_NOTICE}</p>
					{error ? (
						<p role="alert" className="text-destructive text-sm">
							{error}
						</p>
					) : built ? (
						<>
							<DiagramThumbnail doc={built.doc} title={`Preview of the generated ${template.name}`} className="border-border mb-3 h-44 w-full rounded border" />
							<BuiltFacts built={built} />
							{built.differences.length > 0 ? (
								<div className="mt-3">
									<p className="text-xs font-medium">Where it differs from the spec</p>
									<ul className="text-muted-foreground mt-1 list-disc space-y-1 pl-4 text-xs">
										{built.differences.map((line) => (
											<li key={line}>{line}</li>
										))}
									</ul>
								</div>
							) : null}
						</>
					) : (
						<p className="text-muted-foreground text-sm">Generating…</p>
					)}
				</section>
			</div>
			<div className="border-border border-t p-3">
				<Button variant="primary" className="w-full" disabled={!built} onClick={() => built && onUse(built)}>
					Use this template
				</Button>
			</div>
		</div>
	);
}

export function TemplatesDialog(props: { onClose: () => void; onOpenDiagram: (id: string) => void; startWithWizard?: boolean }) {
	const { onClose, onOpenDiagram, startWithWizard = false } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const [filters, setFilters] = React.useState<TemplateFilters>(NO_FILTERS);
	const [selectedId, setSelectedId] = React.useState<string | null>(null);
	const [brand, setBrand] = React.useState<string | null>(null);
	const [isWizard, setIsWizard] = React.useState(startWithWizard);
	const [error, setError] = React.useState<string | null>(null);

	React.useEffect(() => {
		dialogRef.current?.showModal();
		void loadEngine();
	}, []);

	const shown = React.useMemo(() => filterTemplates(TEMPLATES, filters), [filters]);
	const selected = TEMPLATES.find((template) => template.id === selectedId) ?? null;

	const select = (template: StarterTemplate, chosenBrand?: string) => {
		setSelectedId(template.id);
		setBrand(chosenBrand ?? template.variants[0]?.brand ?? null);
	};

	const openBuilt = (built: BuiltTemplate) => {
		setError(null);
		createDiagram(built.name, built.doc)
			.then(async (record) => {
				offerTourOnFirstDiagram(record.id, await listDiagrams());
				dialogRef.current?.close();
				onOpenDiagram(record.id);
			})
			.catch((cause: Error) => setError(cause.message));
	};

	const chooseFromWizard = (template: StarterTemplate, chosenBrand: string | null) => {
		setIsWizard(false);
		select(template, chosenBrand ?? undefined);
	};

	return (
		<dialog ref={dialogRef} aria-labelledby="templates-title" onClose={onClose} className="bg-card text-foreground m-auto h-[90dvh] w-full max-w-5xl overflow-hidden rounded-lg p-0 shadow-xl backdrop:bg-black/40">
			<div className="flex h-full flex-col">
				<header className="border-border flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
					<div className="min-w-0 flex-1 basis-40">
						<h2 id="templates-title" className="font-display text-lg font-semibold">
							{isWizard ? 'Help me choose' : 'Browse templates'}
						</h2>
						<p className="text-muted-foreground hidden text-xs md:block">A system to start from, generated from the template's spec. Everything in it is editable.</p>
					</div>
					<div className="flex items-center gap-2">
						<Button onClick={() => setIsWizard((current) => !current)}>{isWizard ? 'All templates' : 'Help me choose'}</Button>
						<Button variant="ghost" aria-label="Close" onClick={() => dialogRef.current?.close()}>
							✕
						</Button>
					</div>
				</header>
				{error ? (
					<p role="alert" className="text-destructive px-4 py-2 text-sm">
						{error}
					</p>
				) : null}
				{isWizard ? (
					<HelpMeChoose onUse={chooseFromWizard} />
				) : (
					<div className="flex min-h-0 flex-1">
						<div className={cn('border-border flex min-h-0 w-full flex-col md:w-[45%] md:border-r', selected && 'hidden md:flex')}>
							<Filters filters={filters} onChange={setFilters} count={shown.length} />
							<ul className="min-h-0 flex-1 overflow-y-auto">
								{shown.map((template) => (
									<li key={template.id}>
										<button
											type="button"
											aria-current={template.id === selectedId}
											onClick={() => select(template)}
											className={cn('border-border hover:bg-muted w-full border-b px-3 py-3 text-left', template.id === selectedId && 'bg-secondary')}
										>
											<span className="block text-sm font-medium">{template.name}</span>
											<span className="text-muted-foreground block text-xs">
												{architectureLabel(template)}
												{template.specs.systemVoltage === '12V' ? '' : ` · ${template.specs.systemVoltage}`} · {COMPLEXITY_LABELS[template.complexity]}
												{template.variants.length > 1 ? ` · ${template.variants.length} versions` : ''}
											</span>
											<span className="text-muted-foreground mt-1 line-clamp-2 block text-xs">{template.shortDescription}</span>
										</button>
									</li>
								))}
								{shown.length === 0 ? (
									<li className="p-6 text-center text-sm">
										<p className="font-medium">No templates match these filters</p>
										<p className="text-muted-foreground">Try clearing a filter.</p>
									</li>
								) : null}
							</ul>
						</div>
						<div className={cn('min-h-0 min-w-0 flex-1 flex-col', selected ? 'flex' : 'hidden md:flex')}>
							{selected ? (
								<Detail key={selected.id} template={selected} brand={brand} onBrand={setBrand} onUse={openBuilt} onBack={() => setSelectedId(null)} />
							) : (
								<div className="text-muted-foreground m-auto max-w-xs p-6 text-center text-sm">Pick a template to see its spec and what gets generated from it.</div>
							)}
						</div>
					</div>
				)}
			</div>
		</dialog>
	);
}
