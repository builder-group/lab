import React from 'react';
import { Button } from '@/components/ui';
import { cn } from '@/lib';
import { fileBaseName } from '@/modules/diagram/export';
import type { DiagramDoc } from '@/modules/diagram';
import { loadPalette } from '@/modules/catalog';
import { storedCurrency } from '@/modules/costs/estimate';
import { getDiagramDefaults } from '@/modules/settings';
import { priceBookEntries, priceEntryFor } from '@/modules/pricebook';
import { pricingRules } from '@/modules/pricebook/rules';
import { chooseSaveTarget, csvBlob, FILE_KINDS } from './save';
import type { ScheduleUnits } from './schedules';

const COLUMNS_KEY = 'wireframe-schedule-csv-columns-v1';
const SECTIONS_KEY = 'wireframe-schedule-csv-sections-v1';

const ISO: Record<string, string> = { gbp: 'GBP', usd: 'USD', eur: 'EUR' };

function storedJson<Value>(key: string, fallback: Value): Value {
	try {
		const text = localStorage.getItem(key);
		return text ? (JSON.parse(text) as Value) : fallback;
	} catch {
		return fallback;
	}
}

function remember(key: string, value: unknown): void {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		// A private window can refuse this. The choice just isn't remembered.
	}
}

interface ScheduleModule {
	csv: typeof import('./schedule-csv');
	schedules: typeof import('./schedules');
	materials: typeof import('./materials');
}

const SECTIONS = [
	{ id: 'cables', label: 'Cables', hint: 'For whoever cuts and crimps', group: 'Cable schedule', prefix: '' },
	{ id: 'protection', label: 'Protection', hint: 'Fuses, breakers and isolators', group: 'Protection & isolation', prefix: 'protection.' },
	{ id: 'materials', label: 'Bill of materials', hint: 'What to buy, and what it costs', group: 'Bill of materials', prefix: 'materials.' }
] as const;

type SectionId = (typeof SECTIONS)[number]['id'];

export function ScheduleStep(props: { doc: DiagramDoc; name: string; offered?: SectionId[]; backLabel?: string; onBack: () => void; onDone: (summary: string) => void }) {
	const { doc, name, offered, backLabel = 'Back', onBack, onDone } = props;
	const [modules, setModules] = React.useState<ScheduleModule | null>(null);
	const [storedSections, setSections] = React.useState<Record<SectionId, boolean>>(() => storedJson(SECTIONS_KEY, { cables: true, protection: true, materials: true }));
	const shownSections = offered ? SECTIONS.filter((section) => offered.includes(section.id)) : SECTIONS;
	const sections: Record<SectionId, boolean> = { cables: isOffered('cables') && storedSections.cables, protection: isOffered('protection') && storedSections.protection, materials: isOffered('materials') && storedSections.materials };
	function isOffered(id: SectionId): boolean {
		return !offered || offered.includes(id);
	}
	if (!Object.values(sections).some(Boolean) && offered?.[0]) sections[offered[0]] = true;
	const [columns, setColumns] = React.useState<Record<string, boolean>>(() => storedJson(COLUMNS_KEY, {}));
	const [lengthUnit, setLengthUnit] = React.useState<ScheduleUnits['lengthUnit'] | null>(null);
	const [error, setError] = React.useState<string | null>(null);
	const [isBuilding, setIsBuilding] = React.useState(false);

	// The tables behind the schedules are nearly a megabyte, so they load when asked for.
	React.useEffect(() => {
		void Promise.all([import('./schedule-csv'), import('./schedules'), import('./materials')])
			.then(([csv, schedules, materials]) => setModules({ csv, schedules, materials }))
			.catch((cause: Error) => setError(cause.message));
	}, []);

	const imperial = getDiagramDefaults().unitSystem === 'imperial';
	const iso = ISO[storedCurrency()] ?? 'GBP';

	const setColumn = (next: Record<string, boolean>) => {
		setColumns(next);
		remember(COLUMNS_KEY, next);
	};
	const toggleSection = (id: SectionId) => {
		const next = { ...sections, [id]: !sections[id] };
		if (!next.cables && !next.protection && !next.materials) return;
		const merged = { ...storedSections, ...Object.fromEntries(shownSections.map((section) => [section.id, next[section.id]])) };
		setSections(merged);
		remember(SECTIONS_KEY, merged);
	};

	const units = modules?.schedules.scheduleUnits(imperial ? 'imperial' : 'metric', undefined, lengthUnit ?? undefined);
	const groups = modules && units
		? {
				cables: modules.csv.cableColumns(units).map(([id, label]) => ({ id, label })),
				protection: modules.csv.protectionColumns().map(([id, label]) => ({ id: `protection.${id}`, label })),
				materials: modules.csv.materialColumns(iso).map(([id, label]) => ({ id: `materials.${id}`, label }))
			}
		: null;

	const preset = modules?.csv.matchingPreset(columns) ?? null;
	const selectedCount = groups
		? SECTIONS.reduce((sum, section) => (sections[section.id] ? sum + groups[section.id].filter((column) => columns[column.id] !== false).length : sum), 0)
		: 0;

	const build = async () => {
		if (!modules || !units) return;
		setError(null);
		setIsBuilding(true);
		const stem = fileBaseName(name);
		const kinds = [sections.cables ? 'cable-schedule' : null, sections.protection ? 'protection-schedule' : null, sections.materials ? 'bill-of-materials' : null].filter((kind) => kind !== null);
		const save = chooseSaveTarget(`${stem}-${kinds.length === 1 ? kinds[0] : 'schedules'}${FILE_KINDS.csv.extension}`, FILE_KINDS.csv);
		try {
			const schedules = modules.schedules.buildSchedules(doc, { units });
			const palette = await loadPalette();
			const book = priceBookEntries();
			const material = sections.materials
				? modules.materials.buildMaterials(doc, {
						palette,
						currency: storedCurrency(),
						imperial,
						rules: pricingRules(),
						priceFor: (keys) => priceEntryFor(book, keys)
					})
				: null;
			const csv = modules.csv.buildScheduleCsv(schedules, {
				projectName: name,
				generatedAt: new Date(),
				units,
				columns,
				sections,
				...(material ? { materials: { ...material, iso } } : {})
			});
			const result = await save(csvBlob(csv));
			if (result !== 'cancelled') onDone(sections.cables || sections.protection ? `Exported ${sections.cables ? schedules.cables.length : 0} cables and ${material?.rows.length ?? 0} material lines.` : `Exported ${material?.rows.length ?? 0} material lines.`);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		} finally {
			setIsBuilding(false);
		}
	};

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				void build();
			}}
		>
			<h2 id="export-title" className="font-display text-xl font-semibold">
				Choose what goes in the CSV
			</h2>
			<p className="text-muted-foreground mt-1 text-sm">{shownSections.length > 1 ? 'Pick the schedules, then untick' : 'Untick'} anything this document doesn't need. Columns appear in the file in the order shown here.</p>

			<div className={cn('mt-4 grid gap-2 sm:grid-cols-3', shownSections.length === 1 && 'hidden')}>
				{shownSections.map((section) => (
					<label key={section.id} className="border-border flex items-start gap-2 rounded-md border p-2 text-sm">
						<input type="checkbox" className="mt-0.5" checked={sections[section.id]} onChange={() => toggleSection(section.id)} />
						<span>
							{section.label}
							<span className="text-muted-foreground block text-xs">{section.hint}</span>
						</span>
					</label>
				))}
			</div>

			{sections.materials && modules ? (
				<fieldset className="mt-4">
					<legend className="text-muted-foreground mb-1 text-xs font-medium">Who the bill of materials is for</legend>
					<div className="grid gap-2 sm:grid-cols-3">
						{modules.csv.MATERIAL_PRESETS.map((option) => (
							<label key={option.id} className="border-border flex items-start gap-2 rounded-md border p-2 text-sm">
								<input type="radio" name="materials-preset" className="mt-0.5" checked={preset === option.id} onChange={() => setColumn(modules.csv.applyPreset(columns, option.id))} />
								<span>
									{option.label}
									<span className="text-muted-foreground block text-xs">{option.hint}</span>
								</span>
							</label>
						))}
					</div>
				</fieldset>
			) : null}

			{sections.cables && units ? (
				<label className="mt-4 flex items-center gap-2 text-sm">
					Length unit
					<select aria-label="Length unit" className="border-border bg-card h-8 rounded-md border px-2 text-sm" value={units.lengthUnit} onChange={(event) => setLengthUnit(event.target.value as ScheduleUnits['lengthUnit'])}>
						{(imperial ? (['inch', 'feet'] as const) : (['cm', 'm'] as const)).map((option) => (
							<option key={option} value={option}>
								{option}
							</option>
						))}
					</select>
				</label>
			) : null}

			{groups
				? SECTIONS.filter((section) => sections[section.id]).map((section) => {
						const list = groups[section.id];
						const allOn = (on: boolean) => {
							const ids = new Set(list.map((column) => column.id));
							const others = Object.entries(columns).filter(([id]) => !ids.has(id));
							setColumn(Object.fromEntries(on ? others : [...others, ...list.map((column) => [column.id, false] as const)]));
						};
						return (
							<fieldset key={section.id} className="mt-4">
								<legend className="flex w-full items-center gap-2 text-sm font-medium">
									{section.group}
									<button type="button" className="text-muted-foreground text-xs underline" onClick={() => allOn(true)}>
										All
									</button>
									<button type="button" className="text-muted-foreground text-xs underline" onClick={() => allOn(false)}>
										None
									</button>
								</legend>
								<div className="mt-1 grid gap-x-3 gap-y-1 sm:grid-cols-2">
									{list.map((column) => (
										<label key={column.id} className="flex items-center gap-2 text-xs">
											<input
												type="checkbox"
												checked={columns[column.id] !== false}
												onChange={(event) => {
													setColumn({ ...columns, [column.id]: event.target.checked });
												}}
											/>
											{column.label}
										</label>
									))}
								</div>
							</fieldset>
						);
					})
				: <p className="text-muted-foreground mt-4 text-sm">Loading…</p>}

			{error ? (
				<p role="alert" className="text-destructive mt-4 text-sm">
					{error}
				</p>
			) : null}
			<div className="mt-6 flex items-center justify-end gap-2">
				<span className="text-muted-foreground mr-auto text-xs" data-testid="column-count">
					{selectedCount} columns selected
				</span>
				<Button onClick={onBack}>{backLabel}</Button>
				<Button type="submit" variant="primary" disabled={!modules || isBuilding}>
					{isBuilding ? 'Building…' : 'Export CSV'}
				</Button>
			</div>
		</form>
	);
}
