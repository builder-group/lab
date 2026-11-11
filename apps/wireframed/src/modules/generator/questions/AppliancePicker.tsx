import React from 'react';
import { Button, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import {
	applianceFrom,
	CUSTOM_APPLIANCE,
	customAppliance,
	hasNoWatts,
	noWattsNote,
	otherAppliances,
	rowIssues,
	suggestedAppliances,
	type AnswerAction,
	type Appliance,
	type ApplianceOption,
	type BuildType,
	type Circuit,
	type Design
} from './design';

const BUILD_SUGGESTED: Record<BuildType, string> = { van: 'Suggested for a campervan', boat: 'Suggested for a boat', 'off-grid': 'Suggested for an off-grid cabin', hybrid: 'Suggested for a home' };
const SEARCH_PROMPT: Record<Circuit | 'any', string> = { any: 'Search appliances…', dc: 'Search 12/24 V appliances…', ac: 'Search mains appliances…' };
export const circuitName = (circuit: Circuit): string => (circuit === 'dc' ? '12/24 V' : 'Mains');
export const energyText = (wh: number): string => (wh >= 1000 ? `${Number((wh / 1000).toFixed(1))} kWh` : `${Math.round(wh)} Wh`);

/** The appliance picker. Opens where it was asked for, in a list that scrolls by itself. */
export function AppliancePicker(props: {
	buildType: BuildType;
	acVoltage: number;
	circuit?: Circuit;
	onPick: (option: ApplianceOption) => void;
	onCustom?: () => void;
	label: string;
	className?: string;
	children: React.ReactNode;
}) {
	const { buildType, acVoltage, circuit, onPick, onCustom, label, className, children } = props;
	const [place, setPlace] = React.useState<{ top: number; left: number } | null>(null);
	const [query, setQuery] = React.useState('');
	const buttonRef = React.useRef<HTMLButtonElement>(null);
	const boxRef = React.useRef<HTMLDivElement>(null);
	const suggested = React.useMemo(() => suggestedAppliances(buildType, acVoltage).filter((option) => !circuit || option.circuit === circuit), [buildType, acVoltage, circuit]);
	const rest = React.useMemo(() => otherAppliances(new Set(suggested.map((option) => option.componentId))), [suggested]);

	React.useEffect(() => {
		if (!place) return;
		const close = (event: MouseEvent) => {
			if (!boxRef.current?.contains(event.target as Node) && !buttonRef.current?.contains(event.target as Node)) setPlace(null);
		};
		document.addEventListener('mousedown', close);
		return () => document.removeEventListener('mousedown', close);
	}, [place]);

	const toggle = () => {
		if (place) {
			setPlace(null);
			return;
		}
		const box = buttonRef.current?.getBoundingClientRect();
		if (!box) return;
		setQuery('');
		setPlace({ top: Math.min(box.bottom + 4, window.innerHeight - 340), left: Math.max(8, Math.min(box.left, window.innerWidth - 300)) });
	};
	const matches = (option: ApplianceOption): boolean => {
		const terms = query.trim().toLowerCase();
		if (!terms) return true;
		return [option.label, option.componentId, option.circuit === 'ac' ? 'mains ac' : '12v 24v dc'].join(' ').toLowerCase().includes(terms);
	};
	const item = (option: ApplianceOption) => (
		<button
			key={option.componentId}
			type="button"
			className="hover:bg-muted flex w-full items-center gap-2 px-2 py-1 text-left text-sm"
			onClick={() => {
				setPlace(null);
				onPick(option);
			}}
		>
			<span className="min-w-0 flex-1 truncate">{option.label}</span>
			{option.watts > 0 ? <span className="text-muted-foreground font-mono text-xs">{option.watts * option.qty} W</span> : null}
			<span className="border-border text-muted-foreground rounded border px-1 text-[10px]">{circuitName(option.circuit)}</span>
		</button>
	);
	const group = (heading: string, options: ApplianceOption[]) =>
		options.length === 0 ? null : (
			<div key={heading}>
				<p className="text-muted-foreground px-2 pt-2 pb-1 text-xs font-medium">{heading}</p>
				{options.map(item)}
			</div>
		);
	const shownSuggested = suggested.filter(matches);
	const shownDc = circuit === 'ac' ? [] : rest.filter((option) => option.circuit === 'dc' && matches(option));
	const shownAc = circuit === 'dc' ? [] : rest.filter((option) => option.circuit === 'ac' && matches(option));
	const isEmpty = shownSuggested.length + shownDc.length + shownAc.length === 0;

	return (
		<>
			<button ref={buttonRef} type="button" aria-label={label} aria-expanded={!!place} className={className} onClick={toggle}>
				{children}
			</button>
			{place ? (
				<div ref={boxRef} role="dialog" aria-label="Choose an appliance" className="border-border bg-card fixed z-50 flex max-h-80 w-72 flex-col rounded-md border shadow-lg" style={{ top: place.top, left: place.left }}>
					<input
						autoFocus
						type="search"
						aria-label={SEARCH_PROMPT[circuit ?? 'any']}
						placeholder={SEARCH_PROMPT[circuit ?? 'any']}
						className={cn(inputClass, 'rounded-b-none border-0 border-b')}
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === 'Escape') {
								event.stopPropagation();
								event.preventDefault();
								setPlace(null);
							}
						}}
					/>
					<div className="min-h-0 flex-1 overflow-y-auto pb-1">
						{isEmpty ? <p className="text-muted-foreground p-2 text-sm">No appliance matches.</p> : null}
						{group(BUILD_SUGGESTED[buildType], shownSuggested)}
						{group('12/24 V appliances', shownDc)}
						{group('Mains appliances', shownAc)}
					</div>
					{onCustom ? (
						<button
							type="button"
							className="border-border text-primary hover:bg-muted border-t px-2 py-1.5 text-left text-sm"
							onClick={() => {
								setPlace(null);
								onCustom();
							}}
						>
							+ Not listed? Add a custom appliance
						</button>
					) : null}
				</div>
			) : null}
		</>
	);
}

/** A number typed freely. It reaches the answers when it's a real one, so a half-typed figure doesn't count. */
export function FigureInput(props: { label: string; value: number; unit: string; min?: number; placeholder?: string; onChange: (value: number) => void; className?: string }) {
	const { label, value, unit, min = 0, placeholder, onChange, className } = props;
	const shown = Number.isFinite(value) ? String(Number(value.toFixed(2))) : '';
	const [text, setText] = React.useState(shown);
	const [isTyping, setIsTyping] = React.useState(false);
	React.useEffect(() => {
		if (!isTyping) setText(shown);
	}, [shown, isTyping]);
	return (
		<label className={cn('border-border bg-card focus-within:ring-primary flex h-8 items-center gap-1 rounded-md border px-2 focus-within:ring-2', className)}>
			<input
				aria-label={label}
				inputMode="decimal"
				className="w-full min-w-0 bg-transparent text-right font-mono text-sm focus:outline-none"
				placeholder={placeholder}
				value={text}
				onFocus={() => setIsTyping(true)}
				onBlur={() => setIsTyping(false)}
				onChange={(event) => {
					setText(event.target.value);
					const parsed = Number(event.target.value.replace(',', '.'));
					if (event.target.value.trim() !== '' && Number.isFinite(parsed) && parsed >= min) onChange(parsed);
				}}
			/>
			<span className="text-muted-foreground text-xs">{unit}</span>
		</label>
	);
}

export function IssueList(props: { issues: { severity: 'warning' | 'error'; message: string }[] }) {
	const { issues } = props;
	if (issues.length === 0) return null;
	return (
		<ul className="space-y-1 text-xs">
			{issues.map((issue) => (
				<li key={issue.message} className={issue.severity === 'error' ? 'text-destructive' : 'text-warning-foreground dark:text-warning'}>
					{issue.message}
				</li>
			))}
		</ul>
	);
}

/** The table of appliances: a day of use, row by row. */
export function AppliancesDialog(props: { buildType: BuildType; acVoltage: number; appliances: Appliance[]; design: Design; dispatch: (action: AnswerAction) => void; onClose: () => void }) {
	const { buildType, acVoltage, appliances, design, dispatch, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);
	const add = (row: Appliance) => dispatch({ type: 'addAppliance', appliance: row });
	const swap = (id: string, option: ApplianceOption) => dispatch({ type: 'swapAppliance', id, appliance: applianceFrom(option) });
	const note = noWattsNote(appliances);
	const issues = [...rowIssues(appliances).map((message) => ({ severity: 'error' as const, message })), ...(note ? [{ severity: 'warning' as const, message: note }] : [])];
	const { energy } = design;
	const voltage = design.voltage.chosen;
	const smallButton = 'border-border hover:bg-muted flex h-8 min-w-0 flex-1 items-center justify-between gap-1 rounded-md border px-2 text-left text-sm';
	return (
		<dialog ref={dialogRef} aria-labelledby="appliances-title" onClose={onClose} className="bg-card text-foreground m-auto flex max-h-[92dvh] w-[min(52rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg shadow-xl backdrop:bg-black/40 [&:not([open])]:hidden">
			<div className="border-border shrink-0 border-b p-4">
				<h2 id="appliances-title" className="font-display text-lg font-semibold">
					Your appliances
				</h2>
				<p className="text-muted-foreground text-sm">A day of use sizes the batteries, the solar and the inverter. The canvas is rebuilt when you close this.</p>
			</div>
			<div className="flex shrink-0 items-center justify-between gap-2 p-3">
				<p className="text-muted-foreground text-xs">Watts, hours of use a day and how many. A row of several is wired as one circuit.</p>
				<AppliancePicker buildType={buildType} acVoltage={acVoltage} label="Add appliance" className="border-border bg-card hover:bg-muted inline-flex h-8 items-center gap-1 rounded-md border px-3 text-sm whitespace-nowrap" onPick={(option) => add(applianceFrom(option))} onCustom={() => add(customAppliance('', 0, buildType === 'hybrid' ? 'ac' : 'dc', 1))}>
					+ Add appliance
				</AppliancePicker>
			</div>
			<div className="min-h-0 flex-1 overflow-auto px-3">
				{appliances.length === 0 ? (
					<p className="text-muted-foreground border-border rounded-md border border-dashed p-6 text-center text-sm">No appliances yet. The system is sized to sensible starting figures, and you can add loads later.</p>
				) : (
					<div className="min-w-[40rem]">
						<div className="text-muted-foreground grid grid-cols-[minmax(0,1fr)_6rem_5.5rem_5rem_4.5rem_2rem] gap-2 py-1 text-xs font-medium">
							<span>Appliance</span>
							<span>Power</span>
							<span>Use</span>
							<span>How many</span>
							<span className="text-right">A day</span>
							<span />
						</div>
						{appliances.map((row) => {
							const isCustom = row.componentId === CUSTOM_APPLIANCE;
							const name = row.label || 'appliance';
							return (
								<div key={row.id} id={`appliance-${row.id}`} className="border-border grid grid-cols-[minmax(0,1fr)_6rem_5.5rem_5rem_4.5rem_2rem] items-center gap-2 border-t py-1.5">
									<div className="flex min-w-0 items-center gap-1">
										{isCustom ? (
											<>
												<input aria-label="Appliance name" placeholder="Name, e.g. Hair dryer" autoFocus={row.label === ''} className={inputClass} value={row.label} onChange={(event) => dispatch({ type: 'updateAppliance', id: row.id, patch: { label: event.target.value } })} />
												<AppliancePicker buildType={buildType} acVoltage={acVoltage} label="Choose a listed appliance instead" className="border-border hover:bg-muted h-8 rounded-md border px-1.5 text-xs" onPick={(option) => swap(row.id, option)}>
													▾
												</AppliancePicker>
												<select aria-label="Runs on" className={cn(inputClass, 'w-20 shrink-0')} value={row.circuit} onChange={(event) => dispatch({ type: 'updateAppliance', id: row.id, patch: { circuit: event.target.value as Circuit } })}>
													<option value="dc">12/24 V</option>
													<option value="ac">Mains</option>
												</select>
											</>
										) : (
											<>
												<AppliancePicker buildType={buildType} acVoltage={acVoltage} label={`Appliance: ${name}`} className={smallButton} onPick={(option) => swap(row.id, option)} onCustom={() => dispatch({ type: 'swapAppliance', id: row.id, appliance: customAppliance('', 0, row.circuit, 1) })}>
													<span className="truncate">{row.label}</span>
													<span aria-hidden>▾</span>
												</AppliancePicker>
												<span className="border-border text-muted-foreground shrink-0 rounded border px-1 text-[10px]">{circuitName(row.circuit)}</span>
											</>
										)}
									</div>
									<FigureInput label={`${name} watts`} unit="W" value={row.watts} className={hasNoWatts(row) ? 'border-destructive' : ''} onChange={(watts) => dispatch({ type: 'updateAppliance', id: row.id, patch: { watts } })} />
									<FigureInput label={`${name} hours a day`} unit="h" value={row.hoursPerDay} onChange={(hours) => dispatch({ type: 'updateAppliance', id: row.id, patch: { hoursPerDay: Math.min(hours, 24) } })} />
									<FigureInput label={`How many ${name}`} unit="qty" min={1} value={row.qty} onChange={(qty) => dispatch({ type: 'updateAppliance', id: row.id, patch: { qty: Math.max(1, Math.round(qty)) } })} />
									<span className="text-right font-mono text-xs">{energyText(row.watts * row.hoursPerDay * row.qty)}</span>
									<button type="button" aria-label={`Remove ${name}`} className="text-muted-foreground hover:text-destructive" onClick={() => dispatch({ type: 'removeAppliance', id: row.id })}>
										×
									</button>
								</div>
							);
						})}
					</div>
				)}
				<div className="py-2">
					<IssueList issues={issues} />
				</div>
			</div>
			<div className="border-border flex shrink-0 flex-wrap items-baseline justify-between gap-2 border-t p-3 text-sm">
				<span className="text-muted-foreground">From the batteries each day</span>
				<span className="flex flex-wrap items-baseline gap-2">
					<span className="font-mono font-medium">{energyText(energy.dailyWh)}</span>
					<span className="text-muted-foreground font-mono text-xs">{`${Math.round(energy.dailyWh / voltage)} Ah at ${voltage} V`}</span>
					{energy.dailyWhAc > 0 ? (
						<span className="text-muted-foreground text-xs">
							{energyText(energy.dailyWhDc)} DC, {energyText(energy.dailyWhAc)} through the inverter
						</span>
					) : null}
					<Button variant="primary" onClick={() => dialogRef.current?.close()}>
						Done
					</Button>
				</span>
			</div>
		</dialog>
	);
}
