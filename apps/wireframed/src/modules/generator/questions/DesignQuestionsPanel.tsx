import React from 'react';
import { Button, inputClass } from '@/components/ui';
import { choosableSources, type ChargingSource } from '@/modules/calculators/logic/charging';
import { SOLAR_CHARGE_FACTOR } from '@/modules/calculators/logic/solar-array';
import { cn } from '@/lib';
import { ModelPickerDialog } from '@/modules/editor/sections/ModelPickerDialog';
import type { PartRole } from '../plan';
import { AppliancePicker, AppliancesDialog, energyText, FigureInput, IssueList } from './AppliancePicker';
import { isGenericPart } from './builds';
import { ComparePartsDialog } from './ComparePartsDialog';
import {
	applianceFrom,
	customAppliance,
	exactPlace,
	hasNoWatts,
	hoursToFull,
	noWattsNote,
	placesIn,
	REGION_LIST,
	regionHours,
	regionName,
	rowIssues,
	searchPlaces,
	SEASONS,
	seasonLabel,
	seasonPhrase,
	siteFrom,
	starterDailyWh,
	sunHoursOf,
	totalsOf,
	effectiveCharging,
	type Appliance,
	type BuildType,
	type Circuit,
	type Design,
	type Place,
	type Site,
	type UsageLevel
} from './design';
import {
	brandGroups,
	brandName,
	BUSBAR_PART,
	comboNotes,
	foldGroups,
	isCombo,
	ratingText,
	roleName,
	roofNeed,
	areaText,
	faceText,
	smallestGeneric,
	specRows,
	type BrandGroup,
	type FittedPart,
	type PartEntry
} from './parts';
import { answeredCount, QUESTION_LABELS, QUESTION_PROMPTS, remaining, type Question, type Session } from './session';
import type { DesignQuestions } from './useDesignQuestions';
import data from './questions-data.json';

export const BUILD_TILES: { id: BuildType; title: string; hint: string }[] = [
	{ id: 'van', title: 'Van / RV', hint: 'Charged on the move' },
	{ id: 'boat', title: 'Boat', hint: 'Shore, engine and solar' },
	{ id: 'off-grid', title: 'Off-grid', hint: 'Solar, backed by a generator or the grid' },
	{ id: 'hybrid', title: 'Hybrid (home backup)', hint: 'Grid, solar and battery at home' }
];
const BUILD_SUMMARY: Record<BuildType, string> = { van: 'Campervan', boat: 'Boat', 'off-grid': 'Off-grid cabin', hybrid: 'Home' };
const CHARGING_LABELS: Record<BuildType, Partial<Record<ChargingSource, string>>> = {
	van: { solar: 'Solar', alternator: 'Alternator', shore: 'Hook-up' },
	boat: { solar: 'Solar', alternator: 'Engine alternator', shore: 'Shore power' },
	'off-grid': { solar: 'Solar', generator: 'Generator', grid: 'Grid' },
	hybrid: { solar: 'Solar', grid: 'Grid' }
};
const CHARGING_ORDER: Record<BuildType, ChargingSource[]> = { van: ['solar', 'alternator', 'shore'], boat: ['solar', 'alternator', 'shore'], 'off-grid': ['solar', 'generator', 'grid'], hybrid: ['solar', 'grid'] };
const LEVELS: { id: UsageLevel; title: string }[] = [
	{ id: 'light', title: 'Light' },
	{ id: 'typical', title: 'Typical' },
	{ id: 'heavy', title: 'Heavy' }
];
const fmtKwh = (wh: number): string => `${Number((wh / 1000).toFixed(1))} kWh`;
const daysText = (days: number | null): string => (days === null ? '—' : `${days >= 10 ? Math.round(days) : Number(days.toFixed(1))} days`);
const hoursText = (days: number | null): string => (days === null ? '—' : `${Math.round(days * 24)} h`);

const tileClass = (selected: boolean): string => cn('border-border flex min-w-0 flex-col items-start rounded-md border px-2 py-1.5 text-left text-sm focus-visible:ring-primary focus-visible:ring-2 focus-visible:outline-none', selected ? 'border-primary bg-primary/10 ring-primary ring-1' : 'hover:bg-muted');

interface ScaleOption {
	key: string;
	label: React.ReactNode;
	detail?: React.ReactNode;
	recommended?: boolean;
}

/** One figure to choose: the sizes that make sense, the recommended one marked, or your own. */
function Scale(props: {
	label: string;
	aside?: string;
	options: ScaleOption[];
	value: string;
	onSelect: (key: string) => void;
	onReset?: (() => void) | undefined;
	note?: React.ReactNode;
	problem?: string | null;
	other?: { unit: string; value: number; min?: number; round?: (value: number) => number; onChange: (value: number) => void; onCommit: () => void; selected: boolean };
}) {
	const { label, aside, options, value, onSelect, onReset, note, problem, other } = props;
	const [text, setText] = React.useState('');
	const [isTyping, setIsTyping] = React.useState(false);
	const shown = other?.selected && Number.isFinite(other.value) ? String(Number(other.value.toFixed(2))) : '';
	React.useEffect(() => {
		if (!isTyping) setText(shown);
	}, [shown, isTyping]);
	return (
		<div>
			<div className="mb-1 flex items-baseline justify-between gap-2">
				<span className="text-xs font-medium">{label}</span>
				{onReset ? (
					<button type="button" className="text-primary text-xs hover:underline" onClick={onReset}>
						<span aria-hidden className="bg-primary mr-1 inline-block h-1.5 w-1.5 rounded-full" />
						Use recommended
					</button>
				) : aside ? (
					<span className="text-muted-foreground text-xs">{aside}</span>
				) : null}
			</div>
			<div role="group" aria-label={label} className="grid gap-1" style={{ gridTemplateColumns: `repeat(${options.length + (other ? 1 : 0)}, minmax(0, 1fr))` }}>
				{options.map((option) => (
					<button key={option.key} type="button" aria-pressed={option.key === value} className={cn(tileClass(option.key === value), 'relative items-center text-center')} onClick={() => onSelect(option.key)}>
						{option.recommended ? (
							<>
								<span aria-hidden className="bg-primary absolute top-1 right-1 h-1.5 w-1.5 rounded-full" />
								<span className="sr-only">recommended</span>
							</>
						) : null}
						<span className="font-mono text-xs font-medium">{option.label}</span>
						{option.detail ? <span className="text-muted-foreground text-[10px] leading-tight">{option.detail}</span> : null}
					</button>
				))}
				{other ? (
					<label className={cn(tileClass(other.selected), 'flex-row items-center justify-center gap-0.5')}>
						<input
							aria-label={`${label}, another figure in ${other.unit}`}
							inputMode="decimal"
							placeholder="Other"
							className="w-full min-w-0 bg-transparent text-center font-mono text-xs focus:outline-none"
							value={text}
							onFocus={() => setIsTyping(true)}
							onBlur={() => {
								setIsTyping(false);
								other.onCommit();
							}}
							onKeyDown={(event) => {
								if (event.key === 'Enter') event.currentTarget.blur();
							}}
							onChange={(event) => {
								setText(event.target.value);
								const parsed = Number(event.target.value.replace(',', '.'));
								if (event.target.value.trim() !== '' && Number.isFinite(parsed) && parsed >= (other.min ?? 1)) other.onChange((other.round ?? Math.round)(parsed));
							}}
						/>
						{text ? <span className="text-muted-foreground text-[10px]">{other.unit}</span> : null}
					</label>
				) : null}
			</div>
			{note ? <p className="text-muted-foreground mt-1 text-xs">{note}</p> : null}
			{problem ? <p className="text-warning-foreground dark:text-warning mt-1 text-xs">{problem}</p> : null}
		</div>
	);
}

/** Up to three sizes: the recommended one, the chosen one, and their neighbours. */
export function nearbyOptions(all: number[], recommended: number, chosen: number, limit = 3): number[] {
	const picked = new Set<number>();
	if (all.includes(recommended)) picked.add(recommended);
	if (all.includes(chosen)) picked.add(chosen);
	const at = Math.max(0, all.indexOf(recommended));
	for (let step = 1; picked.size < limit && step <= all.length; step += 1) {
		const above = all[at + step];
		if (above !== undefined && picked.size < limit) picked.add(above);
		const below = all[at - step];
		if (below !== undefined && picked.size < limit) picked.add(below);
	}
	return [...picked].sort((a, b) => a - b);
}

function BuildStep(props: { questions: DesignQuestions; session: Session }) {
	const { questions, session } = props;
	const isReopened = session.reopened.includes('build');
	return (
		<div className="grid grid-cols-2 gap-2">
			{BUILD_TILES.map((tile) => (
				<button key={tile.id} type="button" aria-pressed={isReopened && session.answers.buildType === tile.id} className={tileClass(isReopened && session.answers.buildType === tile.id)} onClick={() => questions.update({ type: 'buildType', buildType: tile.id }, { answer: 'build' })}>
					<span className="font-medium">{tile.title}</span>
					<span className="text-muted-foreground text-xs">{tile.hint}</span>
				</button>
			))}
		</div>
	);
}

function ApplianceChips(props: { title: string; rows: Appliance[]; onRemove: (id: string) => void; onAddWatts: () => void; add: React.ReactNode; children?: React.ReactNode }) {
	const { title, rows, onRemove, onAddWatts, add, children } = props;
	if (rows.length === 0) return null;
	const count = rows.reduce((total, row) => total + row.qty, 0);
	return (
		<div className="border-border border-t pt-2">
			<div className="mb-1 flex justify-between text-xs">
				<span className="font-medium">{title}</span>
				<span className="text-muted-foreground">{count === 1 ? '1 appliance' : `${count} appliances`}</span>
			</div>
			<ul className="flex flex-wrap gap-1">
				{rows.map((row) => {
					const missing = hasNoWatts(row);
					const name = row.label || 'appliance';
					return (
						<li key={row.id} title={missing ? 'No watts yet, so it is not in the design' : undefined} className="border-border bg-muted/50 flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2 text-xs">
							{row.label}
							{row.qty > 1 ? <span className="text-muted-foreground font-mono">×{row.qty}</span> : null}
							{missing ? (
								<button type="button" aria-label={`Add watts for ${name}`} className="text-destructive font-mono" onClick={onAddWatts}>
									? W
								</button>
							) : null}
							<button type="button" aria-label={`Remove ${name}`} className="text-muted-foreground hover:text-destructive px-0.5" onClick={() => onRemove(row.id)}>
								×
							</button>
						</li>
					);
				})}
				<li>{add}</li>
			</ul>
			{children}
		</div>
	);
}

function MainsVoltage(props: { questions: DesignQuestions; session: Session }) {
	const { questions, session } = props;
	return (
		<div className="mt-2 flex items-center justify-between text-xs">
			<span>Mains voltage</span>
			<span role="group" aria-label="Mains voltage" className="border-border flex overflow-hidden rounded-md border">
				{[230, 120].map((value) => (
					<button key={value} type="button" aria-pressed={session.answers.acVoltage === value} className={cn('px-2 py-0.5', session.answers.acVoltage === value ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')} onClick={() => questions.update({ type: 'set', patch: { acVoltage: value } })}>
						{value} V
					</button>
				))}
			</span>
		</div>
	);
}

function TotalsStep(props: { questions: DesignQuestions; session: Session; design: Design }) {
	const { questions, session, design } = props;
	const totals = session.answers.loadTotals as NonNullable<Session['answers']['loadTotals']>;
	const set = (circuit: Circuit, patch: Partial<(typeof totals)['dc']>) => questions.update({ type: 'loadTotals', totals: { ...totals, [circuit]: { ...totals[circuit], ...patch } } });
	const allDay = (['dc', 'ac'] as const).filter((circuit) => totals[circuit].watts > 0 && totals[circuit].whPerDay > totals[circuit].watts * 24);
	const noPower = (['dc', 'ac'] as const).filter((circuit) => !(totals[circuit].watts > 0) && totals[circuit].whPerDay > 0);
	const row = (circuit: Circuit, title: string) => (
		<>
			<span className="text-sm">{title}</span>
			<FigureInput label={`${title} watts`} unit="W" value={totals[circuit].watts} onChange={(watts) => set(circuit, { watts })} />
			<FigureInput label={`${title} watt-hours a day`} unit="Wh" value={totals[circuit].whPerDay} onChange={(whPerDay) => set(circuit, { whPerDay })} />
		</>
	);
	return (
		<div className="space-y-2">
			<div className="grid grid-cols-[auto_1fr_1fr] items-center gap-2">
				<span />
				<span className="text-muted-foreground text-xs">Power</span>
				<span className="text-muted-foreground text-xs">Energy a day</span>
				{row('dc', 'DC load')}
				{row('ac', 'AC load')}
			</div>
			{totals.ac.watts > 0 ? <MainsVoltage questions={questions} session={session} /> : null}
			<div className="flex items-center justify-between text-xs">
				<span className="text-muted-foreground">
					<span className="text-foreground font-medium">{energyText(design.energy.dailyWh)}</span> a day from the batteries
				</span>
				<button type="button" className="text-primary hover:underline" onClick={() => questions.update({ type: 'listAppliances' })}>
					List appliances instead
				</button>
			</div>
			<IssueList
				issues={[
					...noPower.map((circuit) => ({ severity: 'warning' as const, message: `Add the ${circuit === 'dc' ? 'DC' : 'AC'} load's power: without it, its energy is not counted.` })),
					...allDay.map((circuit) => ({ severity: 'warning' as const, message: `More energy than the ${circuit === 'dc' ? 'DC' : 'AC'} load's power gives in 24 hours: it is counted as on all day.` }))
				]}
			/>
		</div>
	);
}

function AppliancesStep(props: { questions: DesignQuestions; session: Session; design: Design }) {
	const { questions, session, design } = props;
	const { answers } = session;
	const [isTableOpen, setIsTableOpen] = React.useState(false);
	const { buildType, acVoltage, appliances, starterLevel } = answers;
	const levelTotals = React.useMemo(() => new Map(LEVELS.map((level) => [level.id, starterDailyWh(buildType, level.id)])), [buildType]);
	if (answers.loadTotals) return <TotalsStep questions={questions} session={session} design={design} />;
	const isCustom = starterLevel === null;
	const add = (row: Appliance) => questions.update({ type: 'addAppliance', appliance: row });
	const remove = (id: string) => questions.update({ type: 'removeAppliance', id });
	const addCustom = (circuit: Circuit) => {
		add(customAppliance('', 0, circuit, 1));
		setIsTableOpen(true);
	};
	const adder = (circuit: Circuit, onlyCircuit = true) => (
		<AppliancePicker buildType={buildType} acVoltage={acVoltage} {...(onlyCircuit ? { circuit } : {})} label="Add an appliance" className="border-border hover:bg-muted rounded-full border border-dashed px-2 py-0.5 text-xs" onPick={(option) => add(applianceFrom(option))} onCustom={() => addCustom(circuit)}>
			+ Add
		</AppliancePicker>
	);
	const note = noWattsNote(appliances);
	return (
		<div className="space-y-2">
			<div className="grid grid-cols-4 gap-1">
				{LEVELS.map((level) => (
					<button key={level.id} type="button" aria-pressed={starterLevel === level.id} className={cn(tileClass(starterLevel === level.id), 'items-center')} onClick={() => questions.update({ type: 'starter', level: level.id })}>
						<span className="text-xs font-medium">{level.title}</span>
						<span className="text-muted-foreground font-mono text-[10px]">{fmtKwh(levelTotals.get(level.id) ?? 0)}</span>
					</button>
				))}
				<button type="button" aria-pressed={isCustom} className={cn(tileClass(isCustom), 'items-center')} onClick={() => setIsTableOpen(true)}>
					<span className="text-xs font-medium">Custom</span>
					<span className="text-muted-foreground text-[10px]">{isCustom ? <span className="font-mono">{fmtKwh(design.energy.dailyWh)}</span> : 'Your own'}</span>
				</button>
			</div>
			{appliances.length === 0 ? (
				<div className="flex items-center justify-between text-sm">
					<span className="text-muted-foreground">No appliances yet.</span>
					{adder('dc', false)}
				</div>
			) : null}
			<ApplianceChips title={`${design.voltage.chosen} V`} rows={appliances.filter((row) => row.circuit === 'dc')} onRemove={remove} onAddWatts={() => setIsTableOpen(true)} add={adder('dc')} />
			<ApplianceChips title="Mains" rows={appliances.filter((row) => row.circuit === 'ac')} onRemove={remove} onAddWatts={() => setIsTableOpen(true)} add={adder('ac')}>
				<MainsVoltage questions={questions} session={session} />
				<div className="mt-2 flex items-center justify-between text-xs">
					<span title="Like the kettle and the induction hob running together. Together sizes the inverter to carry all of them at once; one at a time sizes it for the biggest.">Big appliances on at once?</span>
					<span role="group" aria-label="Big appliances on at once?" className="border-border flex overflow-hidden rounded-md border">
						{[
							{ value: false, label: 'One at a time' },
							{ value: true, label: 'Together' }
						].map((option) => (
							<button key={option.label} type="button" aria-pressed={answers.highPowerTogether === option.value} className={cn('px-2 py-0.5', answers.highPowerTogether === option.value ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')} onClick={() => questions.update({ type: 'set', patch: { highPowerTogether: option.value } })}>
								{option.label}
							</button>
						))}
					</span>
				</div>
			</ApplianceChips>
			<div className="border-border flex items-center justify-between border-t pt-2 text-xs">
				<span className="text-muted-foreground">
					<span className="text-foreground font-medium">{energyText(design.energy.dailyWh)}</span> a day from the batteries
				</span>
				<button type="button" className="text-primary hover:underline" onClick={() => setIsTableOpen(true)}>
					Edit appliance figures
				</button>
			</div>
			<IssueList issues={[...rowIssues(appliances).map((message) => ({ severity: 'error' as const, message })), ...(note ? [{ severity: 'warning' as const, message: note }] : [])]} />
			<p className="text-muted-foreground text-xs">
				Don't want to list appliances?{' '}
				<button type="button" className="text-primary hover:underline" onClick={() => questions.update({ type: 'loadTotals', totals: totalsOf(appliances) })}>
					Enter your DC and AC load
				</button>
			</p>
			{isTableOpen ? (
				<AppliancesDialog
					buildType={buildType}
					acVoltage={acVoltage}
					appliances={appliances}
					design={design}
					dispatch={(action) => questions.update(action, { rebuild: 'later' })}
					onClose={() => {
						setIsTableOpen(false);
						questions.rebuildNow();
					}}
				/>
			) : null}
		</div>
	);
}

/** Where it will be, which says how much sun to expect. */
function PlacePicker(props: { site: Site; onChange: (site: Site) => void }) {
	const { site, onChange } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const [query, setQuery] = React.useState('');
	const typed = query.trim();
	const places = React.useMemo(() => (typed ? searchPlaces(typed) : placesIn(site.region)), [typed, site.region]);
	const choose = (place: Place) => {
		setIsOpen(false);
		setQuery('');
		onChange(siteFrom(place));
	};
	const useTyped = () => {
		setIsOpen(false);
		setQuery('');
		const known = exactPlace(typed);
		onChange(known ? siteFrom(known) : { label: typed, region: site.region, matched: false });
	};
	return (
		<div>
			<div className="mb-1 flex justify-between text-xs">
				<span className="font-medium">Where will it be?</span>
				{site.matched ? <span className="text-muted-foreground">{regionName(site.region)}</span> : null}
			</div>
			<div className="relative">
				<button type="button" role="combobox" aria-expanded={isOpen} aria-controls="place-list" aria-label="Where will it be?" className={cn(inputClass, 'hover:bg-muted flex items-center justify-between text-left')} onClick={() => setIsOpen((open) => !open)}>
					<span className="truncate">{site.label}</span>
					<span aria-hidden>▾</span>
				</button>
				{isOpen ? (
					<div className="border-border bg-card absolute z-30 mt-1 w-full rounded-md border shadow-lg">
						<input
							autoFocus
							type="search"
							aria-label="Country, region or state"
							placeholder="Country, region or state…"
							className={cn(inputClass, 'rounded-b-none border-0 border-b')}
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === 'Enter') {
									const [first] = places;
									if (first) choose(first);
									else if (typed) useTyped();
								} else if (event.key === 'Escape') {
									event.stopPropagation();
									setIsOpen(false);
								}
							}}
						/>
						<div id="place-list" className="max-h-52 overflow-y-auto py-1">
							{places.length === 0 ? <p className="text-muted-foreground px-2 py-1 text-xs">No place matches. Use what you typed and pick the nearest region.</p> : null}
							{!typed ? <p className="text-muted-foreground px-2 pt-1 text-xs font-medium">Nearby</p> : null}
							{places.map((place) => (
								<button key={`${place.kind}:${place.name}`} type="button" className="hover:bg-muted flex w-full justify-between gap-2 px-2 py-1 text-left text-sm" onClick={() => choose(place)}>
									<span className="truncate">{place.name}</span>
									<span className="text-muted-foreground shrink-0 text-xs">{regionName(place.region)}</span>
								</button>
							))}
							{typed ? (
								<button type="button" className="text-primary border-border hover:bg-muted w-full border-t px-2 py-1 text-left text-sm" onClick={useTyped}>
									+ Use “{typed}”
								</button>
							) : null}
						</div>
					</div>
				) : null}
			</div>
			{!site.matched ? (
				<label className="mt-2 flex items-center justify-between gap-2 text-xs">
					<span>Pick the nearest region</span>
					<select aria-label="Nearest region" className={cn(inputClass, 'w-44')} value={site.region} onChange={(event) => onChange({ ...site, region: event.target.value })}>
						{REGION_LIST.map((region) => (
							<option key={region.id} value={region.id}>
								{regionName(region.id)}
							</option>
						))}
					</select>
				</label>
			) : null}
		</div>
	);
}

function ChargingStep(props: { questions: DesignQuestions; session: Session; design: Design }) {
	const { questions, session, design } = props;
	const { buildType, charging } = session.answers;
	const set = (patch: Partial<typeof charging>, rebuild: 'now' | 'later' = 'now') => questions.update({ type: 'charging', patch }, { rebuild });
	const { hours, source } = sunHoursOf(charging);
	const choosable = new Set(choosableSources(buildType));
	const energyPer100 = energyText(100 * SOLAR_CHARGE_FACTOR * hours);
	const solarDetail = (
		<div className="space-y-2">
			<PlacePicker site={charging.site} onChange={(site) => set({ site })} />
			<Scale
				label="Seasons"
				aside="peak sun hours a day"
				options={SEASONS.map((season) => ({ key: season, label: <span className="font-sans">{seasonLabel(season)}</span>, detail: `${regionHours(charging.site.region, season)} h` }))}
				value={charging.sunHours === null ? charging.seasons : 'own'}
				onSelect={(key) => set({ seasons: key as (typeof SEASONS)[number], sunHours: null })}
				other={{ unit: 'h', min: 0.5, round: (value) => Math.round(value * 2) / 2, value: hours, selected: charging.sunHours !== null, onChange: (value) => set({ sunHours: value }, 'later'), onCommit: questions.rebuildNow }}
			/>
			<p className="text-muted-foreground text-xs">{source === 'site' ? `Each 100 W makes about ${energyPer100} a day in ${regionName(charging.site.region)} ${seasonPhrase(charging.seasons)}.` : `Each 100 W makes about ${energyPer100} a day.`}</p>
		</div>
	);
	const alternatorDetail = (
		<label className="flex items-center justify-between gap-2 text-xs">
			<span>Rating, if you know it</span>
			<span onBlur={questions.rebuildNow}>
				<FigureInput className="w-24" label="Alternator rating" unit="A" placeholder="120" value={charging.alternatorAmps ?? Number.NaN} onChange={(value) => set({ alternatorAmps: value > 0 ? value : null }, 'later')} />
			</span>
		</label>
	);
	const nothing = design.issues.filter((issue) => issue.message === 'Nothing charges the batteries.');
	return (
		<div className="space-y-2">
			<ul className="border-border divide-border divide-y rounded-md border">
				{CHARGING_ORDER[buildType].filter((sourceId) => choosable.has(sourceId)).map((sourceId) => {
					const label = CHARGING_LABELS[buildType][sourceId] as string;
					const isOn = effectiveCharging(buildType, charging)[sourceId];
					const detail = sourceId === 'solar' ? solarDetail : sourceId === 'alternator' ? alternatorDetail : null;
					return (
						<li key={sourceId} className="p-2">
							<label className="flex items-center justify-between gap-2 text-sm">
								<span>{label}</span>
								<input type="checkbox" role="switch" aria-label={label} checked={isOn} onChange={(event) => set({ [sourceId]: event.target.checked })} />
							</label>
							{isOn && detail ? <div className="mt-2">{detail}</div> : null}
						</li>
					);
				})}
			</ul>
			<IssueList issues={nothing} />
		</div>
	);
}

function SizingStep(props: { questions: DesignQuestions; session: Session; design: Design }) {
	const { questions, session, design } = props;
	const { answers } = session;
	const { choices: pinned, chemistry, buildType } = answers;
	const { voltage, bank, solar, inverter } = design;
	const fitted = questions.choices?.fitted ?? [];
	const alternatives = questions.choices?.entries;
	const isHybrid = buildType === 'hybrid';
	const monitorBuiltIn = (questions.choices?.monitoringBuiltIn ?? false) && pinned.monitoring === null;

	// What's fitted can be a different size from what the answers asked for, so it's what's shown.
	const fittedDcdc = fitted.find((part) => part.role === 'dcdc' && !part.chargesSolar)?.rating.amps;
	const dcdc = design.dcdc && pinned.dcdcA === null && fittedDcdc != null ? { ...design.dcdc, amps: fittedDcdc, recommendedA: fittedDcdc } : design.dcdc;
	const fittedCombo = fitted.find((part) => part.role === 'inverter' && part.isInverterCharger);
	const fittedCharger = fitted.find((part) => part.role === 'acdc')?.rating.amps ?? fittedCombo?.rating.chargerA;
	const charger = design.shore
		? pinned.chargerA != null || fittedCharger == null
			? { ...design.shore, inverterCharger: !!fittedCombo }
			: { ...design.shore, chargerA: fittedCharger, recommendedA: fittedCharger, hoursToFull: hoursToFull(bank.chosen.ah, fittedCharger, chemistry, voltage.chosen), inverterCharger: !!fittedCombo }
		: null;
	const dcdcList = dcdc ? [...new Set([...(alternatives?.dcdc ?? []).filter((part) => part.inBasePool).flatMap((part) => part.amps ?? []), dcdc.recommendedA, dcdc.amps])].sort((a, b) => a - b) : [];
	const chargerList = charger
		? [...new Set([...(charger.inverterCharger ? (alternatives?.inverter ?? []).filter((part) => part.inBasePool && part.chargerA != null).map((part) => part.chargerA as number) : (alternatives?.acdc ?? []).filter((part) => part.inBasePool).flatMap((part) => part.amps ?? [])), charger.recommendedA, charger.chargerA])].sort((a, b) => a - b)
		: [];
	const pick = (key: keyof typeof pinned, rawValue: string | number) => questions.update({ type: 'choose', patch: { [key]: Number(rawValue) } });
	const size = (key: keyof typeof pinned, label: string, unit: string, value: number, recommended: number, options: ScaleOption[], extra: { aside?: string; note?: React.ReactNode; problem?: string | null; min?: number; pinnedHere: boolean }) => (
		<Scale
			label={label}
			{...(extra.aside ? { aside: extra.aside } : {})}
			options={options}
			value={String(value)}
			onSelect={(selected) => pick(key, selected)}
			onReset={extra.pinnedHere && value !== recommended ? () => questions.update({ type: 'resetChoice', key }) : undefined}
			note={extra.note}
			problem={extra.problem ?? null}
			other={{ unit, ...(extra.min !== undefined ? { min: extra.min } : {}), value, selected: !options.some((option) => option.key === String(value)), onChange: (next) => questions.update({ type: 'choose', patch: { [key]: next } }, { rebuild: 'later' }), onCommit: questions.rebuildNow }}
		/>
	);
	const roof = solar ? roofNeed(alternatives?.panel, solar.chosen.watts) : null;
	return (
		<div className="space-y-3">
			<p className="text-muted-foreground text-xs">
				<span aria-hidden className="bg-primary mr-1 inline-block h-1.5 w-1.5 rounded-full" />
				Recommended for your appliances
			</p>
			<div className="grid grid-cols-[1fr_1.4fr] gap-2">
				<Scale
					label="Battery type"
					options={[
						{ key: 'lithium', label: 'Lithium' },
						{ key: 'agm', label: 'AGM' }
					]}
					value={chemistry}
					onSelect={(key) => questions.update({ type: 'set', patch: { chemistry: key as typeof chemistry } })}
				/>
				<Scale
					label="System voltage"
					options={[12, 24, 48].map((value) => ({ key: String(value), label: `${value} V`, recommended: voltage.recommended === value }))}
					value={String(voltage.chosen)}
					onSelect={(key) => pick('systemVoltage', key)}
					onReset={pinned.systemVoltage !== null && voltage.chosen !== voltage.recommended ? () => questions.update({ type: 'resetChoice', key: 'systemVoltage' }) : undefined}
					problem={voltage.chosen !== voltage.recommended ? voltage.reason : null}
				/>
			</div>
			{size(
				'bankAh',
				'Battery bank',
				'Ah',
				bank.chosen.ah,
				bank.recommendedAh,
				nearbyOptions(bank.candidates.map((candidate) => candidate.ah), bank.recommendedAh, bank.chosen.ah).map((ah) => ({ key: String(ah), label: `${ah} Ah`, detail: (isHybrid ? hoursText : daysText)(bank.candidates.find((candidate) => candidate.ah === ah)?.days ?? null), recommended: bank.recommendedAh === ah })),
				{ aside: isHybrid ? 'hours of backup' : 'days without charging', problem: inverter.chosenW > 0 && !bank.chosen.feedsInverter ? 'Too small to feed the inverter at full load.' : null, pinnedHere: pinned.bankAh !== null }
			)}
			{solar
				? size(
						'solarW',
						'Solar',
						'W',
						solar.chosen.watts,
						solar.recommendedW,
						nearbyOptions(solar.candidates.map((candidate) => candidate.watts), solar.recommendedW, solar.chosen.watts).map((watts) => {
							const share = solar.candidates.find((candidate) => candidate.watts === watts)?.shareOfDay;
							return { key: String(watts), label: `${watts} W`, ...(share != null ? { detail: `${Math.round(share * 100)}% of a day` } : {}), recommended: solar.recommendedW === watts };
						}),
						{
							aside: "share of a day's use",
							note: roof?.panels ? `Needs about ${areaText(roof.m2)} of roof as ${roof.panels.count === 1 ? 'one panel' : `${roof.panels.count} panels`} of ${faceText(roof.panels.face)}, the smallest array that fits.` : roof ? `Needs about ${areaText(roof.m2)} of roof.` : null,
							pinnedHere: pinned.solarW !== null
						}
					)
				: null}
			{dcdc
				? size(
						'dcdcA',
						'DC-DC charger',
						'A',
						dcdc.amps,
						dcdc.recommendedA,
						nearbyOptions(dcdcList, dcdc.recommendedA, dcdc.amps).map((amps) => ({ key: String(amps), label: `${amps} A`, recommended: dcdc.recommendedA === amps })),
						{ ...(dcdc.alternatorLimitA ? { aside: `alternator gives about ${dcdc.alternatorLimitA} A` } : {}), pinnedHere: pinned.dcdcA !== null }
					)
				: null}
			{size(
				'inverterW',
				'Inverter',
				'W',
				inverter.chosenW,
				inverter.recommendedW,
				[{ key: '0', label: 'None', recommended: inverter.recommendedW === 0 }, ...nearbyOptions(inverter.options, inverter.recommendedW, inverter.chosenW).map((watts) => ({ key: String(watts), label: `${watts} W`, recommended: inverter.recommendedW === watts }))],
				{ min: 0, problem: inverter.chosenW > 0 && inverter.chosenW < inverter.peakW ? `Too small. Your appliances draw up to ${inverter.peakW} W.` : null, pinnedHere: pinned.inverterW !== null }
			)}
			{charger
				? size(
						'chargerA',
						'Mains charger',
						'A',
						charger.chargerA,
						charger.recommendedA,
						nearbyOptions(chargerList, charger.recommendedA, charger.chargerA).map((amps) => ({ key: String(amps), label: `${amps} A`, recommended: charger.recommendedA === amps })),
						{ aside: charger.inverterCharger ? 'in the inverter/charger' : `full in about ${Math.round(charger.hoursToFull)} h`, pinnedHere: pinned.chargerA != null }
					)
				: null}
			<Scale
				label="Battery monitor"
				aside="state of charge"
				options={[
					{ key: 'off', label: <span className="font-sans">{monitorBuiltIn ? 'Built in' : 'None'}</span> },
					{ key: 'on', label: <span className="font-sans">Fitted</span> }
				]}
				value={design.monitoring && !monitorBuiltIn ? 'on' : 'off'}
				onSelect={(key) => questions.update({ type: 'choose', patch: { monitoring: key === 'on' } })}
			/>
			<IssueList issues={[...design.issues, ...rowIssues(answers.appliances).map((message) => ({ severity: 'error' as const, message }))]} />
		</div>
	);
}

function PartRow(props: { part: FittedPart; questions: DesignQuestions; session: Session; isOpen: boolean; onToggle: () => void }) {
	const { part, questions, session, isOpen, onToggle } = props;
	const { role } = part;
	const { answers } = session;
	const choices = questions.choices;
	const [showAll, setShowAll] = React.useState(false);
	const [pickingModel, setPickingModel] = React.useState(false);
	const list = choices?.entries[role] ?? [];
	const pinned = answers.pins[role];
	const { componentId, modelId } = pinned ?? part;
	const entry: PartEntry | undefined = list.find((candidate) => candidate.componentId === componentId && candidate.modelId === modelId);
	const name = pinned ? (entry?.name ?? choices?.catalogue.library(componentId)?.models.find((model) => model.id === modelId)?.name ?? modelId) : part.name;
	const brand = pinned ? (entry?.brand ?? choices?.catalogue.entry(componentId)?.brand ?? 'generic') : part.brand;
	const set = (next: { componentId: string; modelId: string } | null) => {
		const found = next ? list.find((candidate) => candidate.componentId === next.componentId && candidate.modelId === next.modelId) : undefined;
		questions.pin(role, next, found ? isCombo(found) : false);
	};
	const generic = isGenericPart(componentId) || entry?.generic === true;
	const genericOption = smallestGeneric(list);
	const usesFused = role === 'distributor' && list.some((candidate) => !candidate.bars && candidate.preferred && candidate.meets);
	const leaveToBrand = (role === 'distributor' && !usesFused) || (answers.brand === 'generic' && role !== 'feed');
	const useGeneric = generic
		? null
		: usesFused
			? () => set(BUSBAR_PART)
			: leaveToBrand
				? pinned
					? () => set(null)
					: null
				: genericOption
					? () => set({ componentId: genericOption.componentId, modelId: genericOption.modelId })
					: null;
	const genericLabel = role === 'distributor' ? 'Use busbars instead' : role === 'feed' ? 'Land the batteries on the Distributor' : 'Use generic part';
	const groups: BrandGroup[] = isOpen && choices ? brandGroups(list, answers.brand, choices.catalogue, choices.order) : [];
	const folded = showAll ? { shown: groups, hidden: [] as BrandGroup[] } : foldGroups(groups, brand);
	const library = !generic ? choices?.catalogue.library(componentId) : undefined;
	const pickable = library ? { ...library, models: library.models.filter((model) => list.some((candidate) => candidate.componentId === componentId && candidate.modelId === model.id && candidate.meets)) } : null;
	const panelId = `part-${role}`;
	return (
		<li className="border-border border-b last:border-b-0">
			<button type="button" aria-expanded={isOpen} aria-controls={isOpen ? panelId : undefined} disabled={!choices} className="hover:bg-muted flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm disabled:opacity-60" onClick={onToggle}>
				<span className="min-w-0 flex-1">
					<span className="block text-xs font-medium">{roleName(part)}</span>
					{!generic ? <span className="text-muted-foreground block truncate text-xs">{brandName(brand)}</span> : null}
				</span>
				<span className="font-mono text-xs">{ratingText(part.rating)}</span>
				<span aria-hidden className={cn('text-muted-foreground transition-transform', isOpen && 'rotate-180')}>
					▾
				</span>
			</button>
			{isOpen ? (
				<div id={panelId} role="group" aria-label={`${roleName(part)}: choose a component`} className="bg-muted/30 space-y-2 px-2 pb-2">
					<p className="text-sm">
						<span className="font-medium">{name}</span>
						{pickable && pickable.models.some((model) => model.id !== modelId) ? (
							<button type="button" aria-haspopup="dialog" className="text-primary ml-2 text-xs hover:underline" onClick={() => setPickingModel(true)}>
								Change model
							</button>
						) : null}
					</p>
					{entry ? (
						<dl className="grid grid-cols-[auto_1fr] gap-x-3 text-xs">
							{specRows(entry).map((row) => (
								<React.Fragment key={row.label}>
									<dt className="text-muted-foreground">{row.label}</dt>
									<dd>{row.value}</dd>
								</React.Fragment>
							))}
						</dl>
					) : null}
					{groups.length > 0 ? (
						<div className="space-y-1">
							{folded.shown.map((group) => (
								<div key={group.brand}>
									<p className="text-muted-foreground text-xs">{brandName(group.brand)}</p>
									<div role="group" aria-label={brandName(group.brand)} className="flex flex-wrap gap-1">
										{group.components.map(({ componentId: id, label, pick }) => (
											<button
												key={id}
												type="button"
												aria-pressed={id === componentId}
												className={cn('border-border rounded border px-1.5 py-0.5 text-left text-xs', id === componentId ? 'border-primary font-medium' : 'hover:bg-muted')}
												onClick={() => {
													if (id !== componentId) set({ componentId: pick.componentId, modelId: pick.modelId });
												}}
											>
												{label}
											</button>
										))}
									</div>
								</div>
							))}
							{folded.hidden.length > 0 ? (
								<button type="button" aria-label={`Show ${folded.hidden.map((group) => brandName(group.brand)).join(', ')}`} className="text-primary text-xs hover:underline" onClick={() => setShowAll(true)}>
									Show {folded.hidden.length} more brands
								</button>
							) : null}
						</div>
					) : (
						<p className="text-muted-foreground text-xs">No branded part fits this system.</p>
					)}
					{useGeneric ? (
						<button type="button" className="text-primary text-xs hover:underline" onClick={useGeneric}>
							{genericLabel}
						</button>
					) : null}
					{pickingModel && pickable ? (
						<ModelPickerDialog
							library={pickable}
							currentModelId={modelId}
							onSelect={(model) => {
								if (model.id !== modelId) set({ componentId, modelId: model.id });
							}}
							onClose={() => setPickingModel(false)}
						/>
					) : null}
				</div>
			) : null}
		</li>
	);
}

function BrandStep(props: { questions: DesignQuestions; session: Session; design: Design }) {
	const { questions, session, design } = props;
	const { answers } = session;
	const { choices } = questions;
	const [openRole, setOpenRole] = React.useState<PartRole | null>(null);
	const [isComparing, setIsComparing] = React.useState(false);
	const { focusPart } = questions;
	const focused = openRole && choices?.fitted.some((part) => part.role === openRole) ? openRole : null;
	React.useEffect(() => focusPart(focused), [focusPart, focused]);
	React.useEffect(() => () => focusPart(null), [focusPart]);
	const pinCount = Object.keys(answers.pins).length;
	const available = new Set(data.brandsForBuild[answers.buildType]);
	const families = (data.families as Record<BuildType, Record<string, string[]>>)[answers.buildType][String(answers.acVoltage === 120 ? 120 : 230)]?.filter((brand) => available.has(brand)) ?? [];
	const others = data.brands
		.filter((brand) => brand.id !== 'generic' && available.has(brand.id) && !families.includes(brand.id))
		.sort((a, b) => a.displayName.localeCompare(b.displayName));
	const pickBrand = (brand: string) => {
		if (brand === answers.brand && pinCount > 0) questions.update({ type: 'clearPins' });
		else questions.update({ type: 'set', patch: { brand } });
	};
	const brandTile = (brand: string) => (
		<button key={brand} type="button" aria-pressed={pinCount === 0 && answers.brand === brand} className={cn(tileClass(pinCount === 0 && answers.brand === brand), 'items-center')} onClick={() => pickBrand(brand)}>
			<span className="text-xs font-medium">{brandName(brand)}</span>
		</button>
	);
	const notes = choices ? comboNotes(choices.fitted, choices.catalogue) : [];
	return (
		<div className="space-y-2">
			{families.length > 0 ? (
				<div>
					<p className="text-muted-foreground mb-1 text-xs font-medium">Families</p>
					<div className="grid grid-cols-4 gap-1">{families.map(brandTile)}</div>
				</div>
			) : null}
			<div className="grid grid-cols-[1fr_auto_auto] gap-1">
				{others.length > 0 ? (
					<label className="contents">
						<span className="sr-only">More brands</span>
						<select aria-label="More brands" className={inputClass} value={pinCount === 0 && others.some((brand) => brand.id === answers.brand) ? answers.brand : ''} onChange={(event) => event.target.value && pickBrand(event.target.value)}>
							<option value="">More brands</option>
							{others.map((brand) => (
								<option key={brand.id} value={brand.id}>
									{brand.displayName}
								</option>
							))}
						</select>
					</label>
				) : null}
				{brandTile('generic')}
				<button type="button" aria-pressed={pinCount > 0} disabled={!choices} title={choices ? undefined : "The parts that fit this system aren't listed yet."} className={cn(tileClass(pinCount > 0), 'items-center border-dashed disabled:opacity-60')} onClick={() => setOpenRole('bank')}>
					<span className="text-xs font-medium">Custom</span>
				</button>
			</div>
			<ul className="border-border rounded-md border">
				{!choices ? <li className="text-muted-foreground p-2 text-xs">{session.regen === 'paused' ? 'The parts list comes back once the diagram is rebuilt from your answers.' : 'Working out what fits…'}</li> : null}
				{choices?.fitted.map((part) => <PartRow key={part.role} part={part} questions={questions} session={session} isOpen={openRole === part.role} onToggle={() => setOpenRole((current) => (current === part.role ? null : part.role))} />)}
			</ul>
			{notes.map((note) => (
				<p key={note} className="text-muted-foreground text-xs">
					{note}
				</p>
			))}
			<Button disabled={!choices} onClick={() => setIsComparing(true)}>
				Compare all parts
			</Button>
			{isComparing && choices ? (
				<ComparePartsDialog
					brand={answers.brand}
					pins={answers.pins}
					fitted={choices.fitted}
					entries={choices.entries}
					catalogue={choices.catalogue}
					design={design}
					initialRole={openRole}
					onPin={(role, part, combo) => questions.pin(role, part, combo, 'later')}
					onRolesChanged={questions.rebuildNow}
					onClearPins={() => questions.update({ type: 'clearPins' }, { rebuild: 'later' })}
					onClose={() => {
						setIsComparing(false);
						questions.rebuildNow();
					}}
				/>
			) : null}
		</div>
	);
}

function chargingSummary(session: Session): string {
	const { buildType, charging } = session.answers;
	const labels = CHARGING_LABELS[buildType];
	const on = CHARGING_ORDER[buildType].filter((source) => effectiveCharging(buildType, charging)[source]);
	if (on.length === 0) return 'No charging';
	const parts = on.map((source, index) => {
		const label = labels[source] as string;
		const shown = index === 0 ? label : label.toLowerCase();
		if (source !== 'solar') return shown;
		const { hours, source: basis } = sunHoursOf(charging);
		return basis === 'stated' ? `${shown} at ${hours} sun hours` : `${shown} in ${charging.site.label} ${seasonPhrase(charging.seasons)} (${hours} sun hours)`;
	});
	return parts.length <= 1 ? (parts[0] as string) : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export function answerSummary(question: Question, session: Session, design: Design): string {
	const { answers } = session;
	const energy = energyText(design.energy.dailyWh);
	switch (question) {
		case 'build':
			return BUILD_SUMMARY[answers.buildType];
		case 'appliances': {
			if (answers.loadTotals) {
				const { dc, ac } = answers.loadTotals;
				if (dc.watts > 0 && ac.watts > 0) return `${dc.watts} W DC and ${ac.watts} W AC loads, ${energy} a day`;
				if (dc.watts > 0) return `${dc.watts} W DC loads, ${energy} a day`;
				return ac.watts > 0 ? `${ac.watts} W AC loads, ${energy} a day` : 'No loads';
			}
			const count = answers.appliances.reduce((total, row) => total + row.qty, 0);
			const waiting = answers.appliances.filter(hasNoWatts).length;
			if (count === 0) return 'No appliances';
			const word = count === 1 ? 'appliance' : 'appliances';
			return waiting > 0 ? `${count} ${word}, ${waiting} without watts, ${energy} a day` : `${count} ${word}, ${energy} a day`;
		}
		case 'charging':
			return chargingSummary(session);
		case 'sizing':
			return [`${design.voltage.chosen} V`, `${design.bank.chosen.ah} Ah ${answers.chemistry === 'lithium' ? 'lithium' : 'AGM'}`, ...(design.solar ? [`${design.solar.chosen.watts} W solar`] : []), design.inverter.chosenW > 0 ? `${design.inverter.chosenW} W inverter` : 'no inverter'].join(', ');
		case 'brand': {
			const count = Object.keys(answers.pins).length;
			const name = brandName(answers.brand);
			return count === 0 ? name : `Custom · ${count === 1 ? '1 part chosen' : `${count} parts chosen`}, the rest ${name}`;
		}
	}
}

function Summary(props: { questions: DesignQuestions; session: Session; design: Design }) {
	const { questions, session, design } = props;
	const { findings, choices, advisories } = questions;
	const isKept = session.regen === 'paused';
	const parts = (choices?.fitted ?? []).filter((part) => part.role !== 'distributor' || !isGenericPart(part.componentId));
	return (
		<section aria-label="Your system" className="space-y-3">
			<p className="text-sm">{isKept ? 'Your answers are saved, and your diagram is as you left it.' : session.buildError ? `Your answers couldn't be built. ${session.buildError}` : 'Your system is built and in your diagram.'}</p>
			<div className="flex items-baseline justify-between gap-2 text-sm">
				<span className="truncate font-medium">{questions.systemName}</span>
				<span className="text-muted-foreground shrink-0 text-xs">Rev A</span>
			</div>
			{findings ? (
				<dl className="grid grid-cols-4 gap-1 text-center">
					{[
						{ figure: findings.cables, label: 'Cables sized' },
						{ figure: findings.protection, label: 'Fuses & breakers' },
						{ figure: findings.checks, label: 'Checks run' },
						{ figure: findings.safety, label: findings.safety === 1 ? 'Safety finding' : 'Safety findings' }
					].map((stat) => (
						<div key={stat.label} className="border-border rounded-md border p-1">
							<dd className="font-mono text-sm font-medium">{stat.figure}</dd>
							<dt className="text-muted-foreground text-[10px] leading-tight">{stat.label}</dt>
						</div>
					))}
				</dl>
			) : null}
			<ul aria-label="Your answers" className="space-y-1 text-xs">
				{(['build', 'appliances', 'charging', 'sizing', 'brand'] as Question[]).map((question) => (
					<li key={question} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-baseline gap-x-2">
						<span className="text-muted-foreground">{QUESTION_LABELS[question]}</span>
						<span>{answerSummary(question, session, design)}</span>
						<button type="button" className="text-primary hover:underline" onClick={() => questions.reopen(question)}>
							change
						</button>
						{question === 'brand' && parts.length > 0 ? (
							<ul aria-label="Parts fitted" className="col-span-3 mt-1 space-y-0.5">
								{parts.map((part) => (
									<li key={part.role} className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] gap-x-2">
										<span className="text-muted-foreground truncate">{roleName(part)}</span>
										<span className="truncate" title={part.name}>
											{part.name}
										</span>
										<span className="font-mono">{ratingText(part.rating)}</span>
									</li>
								))}
							</ul>
						) : null}
					</li>
				))}
			</ul>
			{findings && findings.safety + findings.review > 0 ? <p className={cn('text-xs', findings.safety > 0 ? 'text-destructive' : 'text-warning-foreground dark:text-warning')}>{findings.safety > 0 ? (findings.safety === 1 ? '1 safety finding to check in the diagram' : `${findings.safety} safety findings to check in the diagram`) : `${findings.review} to review in the diagram`}</p> : null}
			{!isKept ? advisories.slice(0, 2).map((advisory) => <p key={advisory} className="text-muted-foreground text-xs">{advisory}</p>) : null}
			<p className="text-muted-foreground text-xs">
				<span className="text-foreground font-medium">Check before you build.</span> Confirm every cable and fuse against the manuals and local rules; the installer is responsible.
			</p>
		</section>
	);
}

const STEP_VIEWS = { build: BuildStep, appliances: AppliancesStep, charging: ChargingStep, sizing: SizingStep, brand: BrandStep } as const;

/** Design Questions, docked beside the canvas, which rebuilds as you answer. */
export function DesignQuestionsPanel(props: { questions: DesignQuestions }) {
	const { questions } = props;
	const { session, design, current, steps, blockers, isBuilding, notes } = questions;
	if (!questions.isOpen || !session) return null;
	if (!questions.engineReady || !design) {
		return (
			<aside aria-label="Design questions" className="border-border bg-card pointer-events-auto absolute top-3 left-3 z-20 w-96 max-w-[calc(100%-1.5rem)] rounded-lg border p-4 text-sm shadow-lg">
				Starting the design engine…
			</aside>
		);
	}
	const StepView = current ? STEP_VIEWS[current] : null;
	const others = remaining(session).filter((question) => question !== current);
	const nextLabel = others[0] ? `Next: ${QUESTION_LABELS[others[0]]}` : 'Finish design';
	const isDisabled = current === 'appliances' ? rowIssues(session.answers.appliances).length > 0 : current === 'sizing' || current === 'brand' ? blockers.length > 0 : false;
	const pausedLast = session.regen === 'paused' && current !== null && current !== 'build' && remaining(session).every((question) => question === current);
	const hasPausedNote = session.regen === 'paused';

	return (
		<aside aria-label="Design questions" className={cn('border-border bg-card pointer-events-auto absolute top-3 left-3 z-20 flex w-[26rem] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-lg border shadow-lg', !session.exited && 'bottom-3')}>
			<div className="border-border flex items-center justify-between gap-2 border-b px-3 py-2">
				<h2 className="font-display text-sm font-semibold">Design questions</h2>
				<div className="flex items-center gap-2">
					{isBuilding ? (
						<span role="status" className="text-muted-foreground text-xs">
							Drawing your system…
						</span>
					) : null}
					<button type="button" aria-label="Close the questions" className="text-muted-foreground hover:text-foreground px-1" onClick={questions.hide}>
						×
					</button>
				</div>
			</div>
			{session.exited ? (
				<div className="space-y-2 p-3 text-sm">
					<p>You've left the questions. Your diagram stays as it is, and you can pick them up again whenever you like.</p>
					<div className="border-border flex items-center justify-between gap-2 rounded-md border p-2">
						<span>
							<span className="block font-medium">{`Design questions · paused at ${QUESTION_LABELS[session.pausedAt ?? 'sizing']}`}</span>
							<span className="text-muted-foreground block text-xs">{`${answeredCount(session)} of 5 answered. The rest use the recommended sizes.`}</span>
						</span>
						<Button onClick={questions.resume}>Resume</Button>
					</div>
				</div>
			) : (
				<>
					<nav aria-label="Design questions" className="border-border grid border-b px-2 py-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
						{steps.map((step) => (
							<button key={step.question} type="button" aria-current={step.state === 'current' ? 'step' : undefined} disabled={step.state !== 'done'} title={step.state === 'done' ? `Change ${QUESTION_LABELS[step.question].toLowerCase()}` : undefined} className={cn('flex flex-col items-center gap-0.5 text-[11px]', step.state === 'current' ? 'text-foreground font-medium' : step.state === 'done' ? 'text-primary hover:underline' : 'text-muted-foreground')} onClick={() => questions.reopen(step.question)}>
								<span aria-hidden className={cn('h-1 w-full rounded-full', step.state === 'todo' ? 'bg-muted' : 'bg-primary')} />
								{step.label}
							</button>
						))}
					</nav>
					<div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
						{notes.map((note) => (
							<p key={note.id} className={cn('flex items-start justify-between gap-2 rounded-md border p-2 text-xs', note.tone === 'error' ? 'border-destructive text-destructive' : 'border-border text-muted-foreground')}>
								<span>{note.text}</span>
								<button type="button" aria-label="Dismiss" className="shrink-0" onClick={() => questions.clearNote(note.id)}>
									×
								</button>
							</p>
						))}
						{hasPausedNote && !pausedLast && StepView ? (
							<Button disabled={blockers.length > 0} onClick={questions.rebuild}>
								Rebuild from my answers
							</Button>
						) : null}
						{StepView ? (
							<div data-question={current}>
								<p className="mb-2 text-sm font-medium">{QUESTION_PROMPTS[current as Question]}</p>
								<StepView questions={questions} session={session} design={design} />
							</div>
						) : (
							<Summary questions={questions} session={session} design={design} />
						)}
					</div>
					<div className="border-border flex flex-wrap items-center gap-2 border-t p-2">
						{current ? (
							<>
								{current !== 'build' && pausedLast ? (
									<>
										<Button
											variant="primary"
											disabled={isDisabled}
											onClick={() => {
												questions.rebuild();
												questions.answer(current);
											}}
										>
											Rebuild from my answers
										</Button>
										<Button onClick={() => questions.answer(current)}>Keep my diagram</Button>
									</>
								) : current !== 'build' ? (
									<Button variant="primary" disabled={isDisabled} onClick={() => questions.answer(current)}>
										{nextLabel} →
									</Button>
								) : null}
								<Button variant="ghost" className="ml-auto" onClick={questions.exit}>
									Leave the questions
								</Button>
							</>
						) : (
							<Button variant="ghost" className="ml-auto" onClick={questions.hide}>
								Close
							</Button>
						)}
					</div>
				</>
			)}
		</aside>
	);
}

