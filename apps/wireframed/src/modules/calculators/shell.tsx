import { Link } from '@tanstack/react-router';
import React from 'react';
import { AppHeader, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import type { StandardId } from '@/modules/electrical';
import { useEngineStatus } from '@/modules/engine';
import {
	defaultStandardFor,
	detectUnitSystem,
	displayToMetres,
	formatLength,
	metresToDisplay,
	moveRunToSystem,
	RUN_INPUT,
	RUN_SLIDER,
	snapRunToSlider,
	wireUnitFor,
	type UnitSystem,
	type WireUnit
} from './units';

const STANDARD_KEY = 'wireframe-calculator-standard';
const UNITS_KEY = 'wireframe-calculator-units';

export const CALCULATOR_STANDARDS: { id: StandardId; label: string; who: string }[] = [
	{ id: 'iec', label: 'IEC 60364 (BS 7671)', who: 'BS 7671 / IEC 60364: vans, boats and buildings in the UK, Europe and Australia.' },
	{ id: 'abyc', label: 'ABYC', who: 'ABYC E-11: boats in the US and Canada, and the usual reference for DC wiring in an American RV.' },
	{ id: 'nec', label: 'NEC', who: 'The NEC (NFPA 70): US buildings, such as off-grid cabins, sheds and home backup.' }
];

function readSetting(key: string): string | null {
	try {
		return window.localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeSetting(key: string, value: string): void {
	try {
		window.localStorage.setItem(key, value);
	} catch {
		// A remembered choice is only a convenience.
	}
}

export interface CalculatorSettings {
	system: UnitSystem;
	standard: StandardId;
	wireUnit: WireUnit;
	setSystem: (system: UnitSystem) => void;
	setStandard: (standard: StandardId) => void;
}

const SettingsContext = React.createContext<CalculatorSettings | null>(null);

/** Inside the editor's panel a calculator shows just its working, and starts from the diagram's standard and voltage. */
export const EmbeddedCalculator = React.createContext<{ standard: StandardId; voltage: number } | null>(null);

/** The system voltage a calculator starts on. */
export const useStartingVoltage = (): number => {
	const voltage = React.useContext(EmbeddedCalculator)?.voltage;
	return voltage === 24 || voltage === 48 ? voltage : 12;
};

export function CalculatorSettingsProvider(props: { children: React.ReactNode }) {
	const { children } = props;
	const [system, setSystemState] = React.useState<UnitSystem>(() => {
		const stored = readSetting(UNITS_KEY);
		return stored === 'metric' || stored === 'imperial' ? stored : detectUnitSystem();
	});
	const embedded = React.useContext(EmbeddedCalculator);
	// Until a standard is picked it follows the units, so switching to imperial brings ABYC with it.
	const [standard, setStandardState] = React.useState<StandardId | null>(() => {
		if (embedded) return embedded.standard;
		const stored = readSetting(STANDARD_KEY);
		return CALCULATOR_STANDARDS.some((option) => option.id === stored) ? (stored as StandardId) : null;
	});
	const value = React.useMemo<CalculatorSettings>(
		() => ({
			system,
			standard: standard ?? defaultStandardFor(system),
			wireUnit: wireUnitFor(system),
			setSystem: (next) => {
				writeSetting(UNITS_KEY, next);
				setSystemState(next);
			},
			setStandard: (next) => {
				writeSetting(STANDARD_KEY, next);
				setStandardState(next);
			}
		}),
		[system, standard]
	);
	return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

/** The chosen standard and units, shared by every calculator and kept between visits. */
export function useCalculatorSettings(): CalculatorSettings {
	const settings = React.useContext(SettingsContext);
	if (!settings) throw new Error('useCalculatorSettings needs to be inside CalculatorShell.');
	return settings;
}

export function SettingsBar(props: { showStandard?: boolean }) {
	const { showStandard = true } = props;
	const { system, standard, wireUnit, setSystem, setStandard } = useCalculatorSettings();
	const who = CALCULATOR_STANDARDS.find((option) => option.id === standard)?.who;
	return (
		<div className="border-border bg-card mb-6 rounded-lg border p-3">
			<div className="flex flex-wrap items-end gap-x-6 gap-y-3">
				{showStandard ? (
					<OptionGroup label="Standard" value={standard} onChange={setStandard} options={CALCULATOR_STANDARDS} />
				) : null}
				<OptionGroup
					label="Units"
					value={system}
					onChange={setSystem}
					options={[
						{ id: 'metric' as const, label: 'Metric', title: 'mm², metres, °C' },
						{ id: 'imperial' as const, label: 'Imperial', title: 'AWG, feet, °F' }
					]}
				/>
			</div>
			<p className="text-muted-foreground mt-2 text-xs">
				{showStandard
					? `${who ?? ''} Cables in ${wireUnit === 'AWG' ? 'AWG' : 'mm²'}, lengths in ${system === 'imperial' ? 'feet' : 'metres'}.`
					: `Resistance per ${system === 'imperial' ? '1000 ft' : 'km'}.`}
			</p>
		</div>
	);
}

const PageNotes = React.lazy(() => import('./PageNotes').then((module) => ({ default: module.PageNotes })));

/** Page frame for a calculator: header, title, standard and units, then the tool. */
export function CalculatorShell(props: {
	title: string;
	lead?: string;
	/** Tools that don't depend on the standard or units hide the picker. */
	showSettings?: boolean;
	/** Tools that depend on the units but not the standard keep only the units picker. */
	showStandard?: boolean;
	/** "How this calculator works", shown after the tool. */
	howItWorks?: React.ReactNode;
	children: React.ReactNode;
}) {
	const { title, lead, showSettings = true, showStandard = true, howItWorks, children } = props;
	const engine = useEngineStatus();
	const embedded = React.useContext(EmbeddedCalculator);
	if (embedded) {
		return (
			<CalculatorSettingsProvider>
				{showSettings ? <SettingsBar showStandard={showStandard} /> : null}
				{engine.state === 'ready' ? children : <p className="text-muted-foreground text-sm">Loading…</p>}
			</CalculatorSettingsProvider>
		);
	}
	return (
		<div className="min-h-full">
			<AppHeader current="calculators" />
			<CalculatorSettingsProvider>
				<main className="mx-auto max-w-4xl px-4 py-8">
					<nav aria-label="Breadcrumb" className="text-muted-foreground mb-2 text-sm">
						<Link to="/calculators" className="hover:text-foreground">
							Calculators
						</Link>
					</nav>
					<h1 className="font-display text-2xl font-semibold">{title}</h1>
					{lead ? <p className="text-muted-foreground mt-1 mb-4">{lead}</p> : <div className="mb-4" />}
					{showSettings ? <SettingsBar showStandard={showStandard} /> : null}
					{engine.state === 'error' ? (
						<Notice tone="danger">The sizing engine couldn't load, so this calculator can't run. Try reloading the page.</Notice>
					) : engine.state === 'ready' ? (
						children
					) : (
						<p className="text-muted-foreground text-sm">Loading…</p>
					)}
					{howItWorks ? (
						<details className="border-border mt-6 rounded-lg border p-4">
							<summary className="cursor-pointer text-sm font-medium">How this calculator works</summary>
							<div className="text-muted-foreground mt-3 space-y-2 text-sm">{howItWorks}</div>
						</details>
					) : null}
					<p className="text-muted-foreground mt-6 text-xs">These are estimates to check before you build, not a final design.</p>
					<React.Suspense fallback={null}>
						<PageNotes />
					</React.Suspense>
				</main>
			</CalculatorSettingsProvider>
		</div>
	);
}

export function Panel(props: { title?: React.ReactNode; aside?: React.ReactNode; className?: string; children: React.ReactNode }) {
	const { title, aside, className, children } = props;
	return (
		<section className={cn('border-border bg-card rounded-lg border p-4', className)}>
			{title || aside ? (
				<header className="mb-3 flex items-center justify-between gap-3">
					<h2 className="font-display min-w-0 text-sm font-semibold">{title}</h2>
					{aside}
				</header>
			) : null}
			{children}
		</section>
	);
}

/** Inputs on one side, results on the other, stacked on a phone. */
export function CalculatorColumns(props: { inputs: React.ReactNode; results: React.ReactNode }) {
	const { inputs, results } = props;
	return (
		<div className="grid gap-4 md:grid-cols-2">
			<div className="min-w-0 space-y-4">{inputs}</div>
			<div className="min-w-0 space-y-4">{results}</div>
		</div>
	);
}

export function Stat(props: { label?: string; value: React.ReactNode; unit?: string; tone?: 'ink' | 'accent' | 'danger' }) {
	const { label, value, unit, tone = 'ink' } = props;
	return (
		<div className="flex min-w-0 flex-col gap-1">
			{label ? <span className="text-muted-foreground text-xs font-medium">{label}</span> : null}
			<span className="flex items-baseline gap-1.5">
				<span
					className={cn(
						'font-display text-2xl font-semibold',
						tone === 'accent' && 'text-primary',
						tone === 'danger' && 'text-destructive'
					)}
				>
					{value}
				</span>
				{unit ? <span className="text-muted-foreground text-sm">{unit}</span> : null}
			</span>
		</div>
	);
}

export function StatRow(props: { className?: string; children: React.ReactNode }) {
	const { className, children } = props;
	return <div className={cn('border-border grid grid-cols-2 gap-4 border-y py-4 sm:grid-cols-4', className)}>{children}</div>;
}

export function Notice(props: { tone?: 'info' | 'warning' | 'danger' | 'success'; title?: string; children: React.ReactNode }) {
	const { tone = 'info', title, children } = props;
	return (
		<div
			role={tone === 'danger' ? 'alert' : undefined}
			className={cn(
				'rounded-md border p-3 text-sm',
				tone === 'info' && 'border-border bg-muted/40',
				tone === 'success' && 'border-emerald-500/40 bg-emerald-500/10',
				tone === 'warning' && 'border-amber-500/50 bg-amber-500/10',
				tone === 'danger' && 'border-destructive/50 bg-destructive/10'
			)}
		>
			{title ? <p className="mb-1 font-medium">{title}</p> : null}
			{children}
		</div>
	);
}

/** A row of mutually exclusive buttons. */
export function OptionGroup<T extends string | number>(props: {
	label: string;
	/** For a group inside a FieldBlock, which shows the label. */
	hideLabel?: boolean;
	/** Buttons share the width of the row. */
	fill?: boolean;
	value: T;
	onChange: (value: T) => void;
	options: { id: T; label: string; title?: string }[];
	hint?: React.ReactNode;
}) {
	const { label, hideLabel = false, fill = false, value, onChange, options, hint } = props;
	return (
		<div className="min-w-0 space-y-1">
			{hideLabel ? null : <span className="text-muted-foreground block text-xs font-medium">{label}</span>}
			<div role="group" aria-label={label} className="flex flex-wrap gap-1">
				{options.map((option) => (
					<button
						key={option.id}
						type="button"
						title={option.title}
						aria-pressed={option.id === value}
						onClick={() => onChange(option.id)}
						className={cn(
							'border-border h-8 rounded-md border px-2.5 text-sm',
							fill && 'flex-1',
							option.id === value ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'
						)}
					>
						{option.label}
					</button>
				))}
			</div>
			{hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
		</div>
	);
}

/** A selectable card for a configuration or a product. */
export function Tile(props: {
	selected: boolean;
	onSelect: () => void;
	overline?: React.ReactNode;
	value: React.ReactNode;
	caption?: React.ReactNode;
	meta?: React.ReactNode;
	disabled?: boolean;
	picture?: React.ReactNode;
	className?: string;
}) {
	const { selected, onSelect, overline, value, caption, meta, disabled, picture, className } = props;
	const text = (
		<>
			{overline ? <span className="text-muted-foreground block truncate text-xs">{overline}</span> : null}
			<span className="block truncate text-sm font-medium">{value}</span>
			{caption ? <span className="text-muted-foreground block truncate text-xs">{caption}</span> : null}
			{meta ? <span className="text-primary block truncate text-xs">{meta}</span> : null}
		</>
	);
	return (
		<button
			type="button"
			aria-pressed={selected}
			disabled={disabled}
			onClick={onSelect}
			className={cn(
				'border-border flex w-full min-w-0 gap-0.5 rounded-md border p-2 text-left disabled:opacity-50',
				picture ? 'flex-row items-center gap-3' : 'flex-col',
				selected ? 'border-primary bg-primary/10' : 'hover:bg-muted',
				className
			)}
		>
			{picture}
			{picture ? <span className="flex min-w-0 flex-1 flex-col gap-0.5">{text}</span> : text}
		</button>
	);
}

/**
 * A typed number that commits while it's in range and clamps when you leave the field, so
 * typing "1" on the way to "12" never fights you.
 */
export function NumberField(props: {
	label?: string;
	hint?: React.ReactNode;
	value: number;
	onChange: (value: number) => void;
	min: number;
	max: number;
	step?: number;
	unit?: string;
	integer?: boolean;
	disabled?: boolean;
	/** For a field with no visible label of its own. */
	ariaLabel?: string;
}) {
	const { label, hint, value, onChange, min, max, step = 1, unit, integer = false, disabled, ariaLabel } = props;
	const [draft, setDraft] = React.useState<string | null>(null);
	const tidy = (number: number): number => (integer ? Math.round(number) : number);
	const parse = (text: string): number => Number.parseFloat(text.replace(',', '.'));

	const input = (
		<span className="relative block">
			<input
				type="number"
				inputMode={integer ? 'numeric' : 'decimal'}
				aria-label={label ?? ariaLabel}
				min={min}
				max={max}
				step={step}
				disabled={disabled}
				value={draft ?? String(value)}
				className={cn(inputClass, unit ? 'pr-12' : undefined)}
				onChange={(event) => {
					const text = event.target.value;
					setDraft(text);
					const parsed = parse(text);
					if (text.trim() !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max) onChange(tidy(parsed));
				}}
				onBlur={() => {
					if (draft !== null) {
						const parsed = parse(draft);
						if (draft.trim() !== '' && Number.isFinite(parsed)) onChange(tidy(Math.min(max, Math.max(min, parsed))));
					}
					setDraft(null);
				}}
			/>
			{unit ? (
				<span aria-hidden className="text-muted-foreground pointer-events-none absolute inset-y-0 right-2 flex items-center text-sm">
					{unit}
				</span>
			) : null}
		</span>
	);
	if (!label && !hint) return input;
	return (
		<label className="block min-w-0">
			{label ? <span className="text-muted-foreground mb-1 block text-xs font-medium">{label}</span> : null}
			{input}
			{hint ? <span className="text-muted-foreground mt-1 block text-xs">{hint}</span> : null}
		</label>
	);
}

/** A number with one-click presets. */
export function AmountField(props: {
	label: string;
	info?: React.ReactNode;
	hint?: React.ReactNode;
	value: number;
	onChange: (value: number) => void;
	presets: number[];
	unit: string;
	presetLabel?: (preset: number) => string;
	min: number;
	max: number;
	integer?: boolean;
}) {
	const { label, info, hint, value, onChange, presets, unit, presetLabel, min, max, integer = true } = props;
	return (
		<div className="min-w-0 space-y-1.5">
			<FieldLabel label={label} info={info} />
			<NumberField ariaLabel={label} value={value} onChange={onChange} min={min} max={max} unit={unit} integer={integer} />
			<div role="group" aria-label={`${label} presets`} className="flex flex-wrap gap-1">
				{presets.map((preset) => (
					<button
						key={preset}
						type="button"
						aria-pressed={preset === value}
						onClick={() => onChange(preset)}
						className={cn(
							'border-border rounded-full border px-2 py-0.5 text-xs',
							preset === value ? 'border-primary bg-primary/10' : 'hover:bg-muted'
						)}
					>
						{presetLabel ? presetLabel(preset) : `${preset} ${unit}`}
					</button>
				))}
			</div>
			{hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
		</div>
	);
}

/** A slider paired with a typed number. */
export function SliderField(props: {
	label: string;
	/** For a slider inside a FieldBlock, which shows the label. */
	hideLabel?: boolean;
	info?: React.ReactNode;
	hint?: React.ReactNode;
	value: number;
	onChange: (value: number) => void;
	min: number;
	max: number;
	step?: number;
	unit?: string;
	inputMin?: number;
	inputMax?: number;
	/** Rounds what's typed and shown, so a unit conversion doesn't print 16.404199 in the box. */
	decimals?: number;
}) {
	const { label, hideLabel = false, info, hint, value, onChange, min, max, step = 1, unit, inputMin = min, inputMax = max, decimals } = props;
	const round = (number: number): number => (decimals === undefined ? number : Math.round(number * 10 ** decimals) / 10 ** decimals);
	return (
		<div className="min-w-0 space-y-1.5">
			{hideLabel ? null : <FieldLabel label={label} info={info} />}
			<div className="flex items-center gap-3">
				<input
					type="range"
					aria-label={label}
					className="accent-primary min-w-0 flex-1"
					min={min}
					max={max}
					step={step}
					value={Math.min(max, Math.max(min, Math.round(value / step) * step))}
					onChange={(event) => onChange(Number(event.target.value))}
				/>
				<div className="w-28 shrink-0">
					<NumberField
						value={round(value)}
						onChange={(next) => onChange(round(next))}
						min={inputMin}
						max={inputMax}
						step={decimals === undefined ? step : decimals > 0 ? 10 ** -decimals : 1}
						ariaLabel={`${label}, typed`}
						{...(unit ? { unit } : {})}
					/>
				</div>
			</div>
			{hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
		</div>
	);
}

/** A one-way cable run in metres that keeps a sensible value when the units change. */
export function useCableRun(initialMetres: number): [number, (metres: number) => void] {
	const { system } = useCalculatorSettings();
	const [metres, setMetres] = React.useState(() => snapRunToSlider(initialMetres, system));
	const previous = React.useRef(system);
	React.useEffect(() => {
		const from = previous.current;
		if (from === system) return;
		previous.current = system;
		setMetres((current) => moveRunToSystem(current, from, system));
	}, [system]);
	return [metres, setMetres];
}

/** A one-way cable run, shown in the chosen units and held in metres. */
export function CableRunField(props: { label: string; info?: string; value: number; onChange: (metres: number) => void }) {
	const { label, info, value, onChange } = props;
	const { system } = useCalculatorSettings();
	const slider = RUN_SLIDER[system];
	const typed = RUN_INPUT[system];
	return (
		<SliderField
			label={label}
			info={`Distance from source to load, one way. The calculator doubles it for the round trip through the positive and negative cables.${info ? ` ${info}` : ''}`}
			hint={`Round trip ${formatLength(value * 2, system)}`}
			value={metresToDisplay(value, system)}
			onChange={(display) => onChange(Math.round(displayToMetres(display, system) * 1e6) / 1e6)}
			min={slider.min}
			max={slider.max}
			step={slider.step}
			unit={slider.unit}
			inputMin={typed.min}
			inputMax={typed.max}
			decimals={typed.decimals}
		/>
	);
}

/** The working behind a result, one step per line. */
export function Breakdown(props: { title?: string; steps: { label: React.ReactNode; value?: React.ReactNode }[] }) {
	const { title = 'The working', steps } = props;
	return (
		<Panel title={title}>
			<ol className="space-y-1.5 text-sm">
				{steps.map((step, index) => (
					<li key={index} className="flex justify-between gap-3">
						<span className="text-muted-foreground min-w-0">{step.label}</span>
						{step.value !== undefined ? <span className="shrink-0 text-right font-medium">{step.value}</span> : null}
					</li>
				))}
			</ol>
		</Panel>
	);
}

/** Assumptions from the engine, grouped under their category. */
export function Assumptions(props: { items: { text: string; category?: string }[] }) {
	const { items } = props;
	if (items.length === 0) return null;
	const groups = new Map<string, string[]>();
	for (const item of items) {
		const key = item.category ?? 'General';
		groups.set(key, [...(groups.get(key) ?? []), item.text]);
	}
	return (
		<details className="text-sm">
			<summary className="cursor-pointer font-medium">Assumptions</summary>
			<div className="mt-2 space-y-2">
				{[...groups].map(([category, texts]) => (
					<div key={category}>
						<p className="text-muted-foreground text-xs font-medium capitalize">{category}</p>
						<ul className="text-muted-foreground list-disc pl-4">
							{texts.map((text) => (
								<li key={text}>{text}</li>
							))}
						</ul>
					</div>
				))}
			</div>
		</details>
	);
}

/** A label with an optional note behind a "?" button, so it can be read on a phone too. */
export function FieldLabel(props: { label: React.ReactNode; info?: React.ReactNode }) {
	const { label, info } = props;
	const [open, setOpen] = React.useState(false);
	return (
		<>
			<span className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
				{label}
				{info ? (
					<button
						type="button"
						aria-expanded={open}
						aria-label={`About ${typeof label === 'string' ? label.toLowerCase() : 'this'}`}
						onClick={() => setOpen(!open)}
						className="border-border hover:bg-muted flex size-4 shrink-0 items-center justify-center rounded-full border text-[10px] leading-none"
					>
						?
					</button>
				) : null}
			</span>
			{info && open ? <span className="text-muted-foreground bg-muted/40 block rounded-md p-2 text-xs">{info}</span> : null}
		</>
	);
}

/** A label over any control, with a hint under it. */
export function FieldBlock(props: {
	label: React.ReactNode;
	info?: React.ReactNode;
	hint?: React.ReactNode;
	className?: string;
	children: React.ReactNode;
}) {
	const { label, info, hint, className, children } = props;
	return (
		<div className={cn('min-w-0 space-y-1.5', className)}>
			<FieldLabel label={label} info={info} />
			{children}
			{hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
		</div>
	);
}

export function KeyValue(props: { label: React.ReactNode; value: React.ReactNode }) {
	const { label, value } = props;
	return (
		<div className="border-border flex items-baseline justify-between gap-3 border-b py-1.5 text-sm last:border-b-0">
			<span className="text-muted-foreground min-w-0">{label}</span>
			<span className="shrink-0 text-right font-medium">{value}</span>
		</div>
	);
}

/** A panel that folds away. */
export function FoldingPanel(props: { title: React.ReactNode; defaultOpen?: boolean; children: React.ReactNode }) {
	const { title, defaultOpen = false, children } = props;
	return (
		<details open={defaultOpen} className="border-border bg-card rounded-lg border">
			<summary className="font-display hover:bg-muted/40 cursor-pointer rounded-lg px-4 py-3 text-sm font-semibold">{title}</summary>
			<div className="border-border border-t p-4">{children}</div>
		</details>
	);
}

/** A whole number with minus and plus buttons. */
export function Stepper(props: { label: string; value: number; onChange: (value: number) => void; min: number; max: number; step?: number; unit?: string; children?: React.ReactNode }) {
	const { label, value, onChange, min, max, step = 1, unit = '', children } = props;
	const buttonClass = 'border-border hover:bg-muted h-8 w-8 border text-sm disabled:opacity-40 disabled:hover:bg-transparent';
	return (
		<div className="border-border flex items-center justify-between gap-3 rounded-md border px-3 py-2">
			<span className="text-muted-foreground text-xs font-medium">{label}</span>
			<div className="flex items-center">
				<button
					type="button"
					aria-label={`Decrease ${label}`}
					disabled={value <= min}
					onClick={() => onChange(Math.max(min, value - step))}
					className={cn(buttonClass, 'rounded-l-md')}
				>
					−
				</button>
				{children ?? (
					<span className="border-border flex h-8 w-16 items-center justify-center border-y text-sm font-medium">
						{value}
						{unit}
					</span>
				)}
				<button
					type="button"
					aria-label={`Increase ${label}`}
					disabled={value >= max}
					onClick={() => onChange(Math.min(max, value + step))}
					className={cn(buttonClass, 'rounded-r-md')}
				>
					+
				</button>
			</div>
		</div>
	);
}

/** A bar from 0 to 100. */
export function Meter(props: { percent: number; tone?: 'primary' | 'success' | 'destructive'; className?: string; label?: string }) {
	const { percent, tone = 'primary', className, label } = props;
	const fill = Math.min(100, Math.max(0, percent));
	return (
		<div
			role="meter"
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round(fill)}
			className={cn('bg-muted h-2 overflow-hidden rounded-full', className)}
		>
			<div
				className={cn('h-full transition-[width] duration-500', tone === 'primary' && 'bg-primary', tone === 'success' && 'bg-success', tone === 'destructive' && 'bg-destructive')}
				style={{ width: `${fill}%` }}
			/>
		</div>
	);
}

/** A table that scrolls sideways by itself on a narrow screen. */
export function DataTable(props: { headers: React.ReactNode[]; rows: { key: string; selected?: boolean; cells: React.ReactNode[] }[] }) {
	const { headers, rows } = props;
	return (
		<div className="overflow-x-auto">
			<table className="w-full text-left text-sm">
				<thead>
					<tr className="border-border text-muted-foreground border-b text-xs">
						{headers.map((header, index) => (
							<th key={index} scope="col" className="px-2 py-1.5 font-medium whitespace-nowrap">
								{header}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<tr key={row.key} className={cn('border-border border-b last:border-b-0', row.selected && 'bg-primary/10')}>
							{row.cells.map((cell, index) => (
								<td key={index} className="px-2 py-1.5 whitespace-nowrap">
									{cell}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
