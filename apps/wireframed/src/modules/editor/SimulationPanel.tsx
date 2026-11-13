import React from 'react';
import { Button, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import type { DiagramNode } from '@/modules/diagram';
import { describeNode, isAcLoad, type EnergyFlow, type EnergyNode } from '@/modules/engine';
import {
	acShortfall,
	arrayFraction,
	arrayGroups,
	batteryReading,
	exactReading,
	feedingAndFed,
	isNewPosition,
	limitReading,
	neighboursOf,
	neighboursOfPort,
	overrideText,
	parseAmpsEntry,
	placeholderText,
	positiveOrNull,
	powerReading,
	shortfallReading,
	summarise,
	type SimulationChoices
} from './simulation';

const MANY_POSITIONS = 4;

/** Name for a part in the panel: its label. */
const nameOf = (node: DiagramNode | undefined): string => node?.label ?? 'Component';

export interface SimulationActions {
	setPosition: (nodeId: string, state: string) => void;
	setDevicePosition: (nodeId: string, deviceId: string, state: string) => void;
	setAmps: (nodeId: string, amps: number | null) => void;
	setArrayOutput: (panels: EnergyNode[], fraction: number) => void;
	reset: () => void;
	hover: (nodeId: string | null) => void;
}

function Group(props: { legend: string; footer?: React.ReactNode; children: React.ReactNode }) {
	return (
		<fieldset className="space-y-1">
			<legend className="text-muted-foreground mb-1 text-xs font-medium">{props.legend}</legend>
			<ul className="space-y-2">{props.children}</ul>
			{props.footer}
		</fieldset>
	);
}

function Toggle(props: { checked: boolean; label: string; onChange: (checked: boolean) => void }) {
	return <input type="checkbox" role="switch" aria-label={props.label} checked={props.checked} onChange={(event) => props.onChange(event.target.checked)} />;
}

function PositionPicker(props: { label: string; positions: { id: string; label: string }[]; value: string; onChange: (value: string) => void }) {
	const { label, positions, value, onChange } = props;
	if (positions.length > MANY_POSITIONS) {
		return (
			<select aria-label={label} className={cn(inputClass, 'py-1 text-xs')} value={value} onChange={(event) => onChange(event.target.value)}>
				{positions.map((position) => (
					<option key={position.id} value={position.id}>
						{position.label}
					</option>
				))}
			</select>
		);
	}
	return (
		<div role="radiogroup" aria-label={label} className="border-border flex gap-px overflow-hidden rounded-md border">
			{positions.map((position) => (
				<button
					key={position.id}
					type="button"
					role="radio"
					aria-checked={value === position.id}
					onClick={() => onChange(position.id)}
					className={cn('flex-1 px-2 py-1 text-xs', value === position.id ? 'bg-foreground text-background font-medium' : 'bg-card hover:bg-muted')}
				>
					{position.label}
				</button>
			))}
		</div>
	);
}

function AmpsInput(props: { nodeId: string; name: string; rated: number | null | undefined; cap: number | null | undefined; override: number | undefined; wattsPerAmp: number | null; onSet: (amps: number | null) => void }) {
	const { name, rated, cap, override, wattsPerAmp, onSet } = props;
	const [draft, setDraft] = React.useState<string | null>(null);
	const isBad = draft !== null && parseAmpsEntry(draft, wattsPerAmp).kind === 'keep';
	const commit = () => {
		if (draft === null) return;
		setDraft(null);
		const entry = parseAmpsEntry(draft, wattsPerAmp);
		if (entry.kind === 'clear') onSet(null);
		else if (entry.kind === 'set') onSet(entry.amps);
	};
	return (
		<span className="relative shrink-0">
			<input
				type="text"
				inputMode="decimal"
				data-simulation-amps={props.nodeId}
				aria-label={wattsPerAmp ? `${name} power` : `${name} current`}
				aria-invalid={isBad || undefined}
				title={cap === null || cap === undefined ? undefined : `Fuse ${Math.round(cap * 10) / 10} A`}
				placeholder={placeholderText(rated, wattsPerAmp)}
				value={draft ?? (override === undefined ? '' : overrideText(override, wattsPerAmp))}
				onChange={(event) => setDraft(event.target.value)}
				onBlur={commit}
				onKeyDown={(event) => {
					if (event.key === 'Enter') {
						event.preventDefault();
						commit();
					} else if (event.key === 'Escape') {
						event.stopPropagation();
						setDraft(null);
					}
				}}
				className={cn(inputClass, 'w-16 py-1 pr-5 text-right font-mono text-xs', isBad && 'border-destructive')}
			/>
			<span aria-hidden className="text-muted-foreground pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px]">
				{wattsPerAmp ? 'W' : 'A'}
			</span>
		</span>
	);
}

function ControlRow(props: { sim: EnergyNode; name: string; context: string | undefined; wattsPerAmp: number | null; showsMeter: boolean; override: number | undefined; actions: SimulationActions }) {
	const { sim, name, context, wattsPerAmp, showsMeter, override, actions } = props;
	const control = sim.control;
	if (!control) return null;
	const state = sim.state ?? '';
	const isSelect = control.kind === 'select';
	const supplied = sim.suppliedFraction;
	const amps = sim.amps;
	const isShort = sim.kind === 'load' && state !== 'off' && sim.power === 'live' && supplied !== null && supplied !== undefined && supplied < 1 && amps !== null && amps > 0;
	const delivered = isShort ? (amps as number) * (supplied as number) : 0;
	const isUnrated = control.settableAmps && (sim.ratedAmps === null || sim.ratedAmps === undefined) && override === undefined;
	const isFuseLimited = control.settableAmps && sim.fuseLimited && state !== 'off';
	return (
		<li data-simulation-control={sim.id} onMouseEnter={() => actions.hover(sim.id)} onMouseLeave={() => actions.hover(null)}>
			<div className="flex items-center gap-2">
				<span className="min-w-0 flex-1">
					<span className={cn('block truncate text-sm', sim.power === 'live' ? 'text-foreground' : 'text-muted-foreground')} title={name}>
						{name}
					</span>
					{context ? (
						<span className="text-muted-foreground block truncate text-xs" title={context}>
							{context}
						</span>
					) : null}
				</span>
				{control.settableAmps ? <AmpsInput nodeId={sim.id} name={name} rated={sim.ratedAmps} cap={sim.maxAmps} override={override} wattsPerAmp={wattsPerAmp} onSet={(value) => actions.setAmps(sim.id, value)} /> : null}
				{isSelect ? null : <Toggle checked={state !== 'off'} label={name} onChange={(checked) => actions.setPosition(sim.id, checked ? 'on' : 'off')} />}
			</div>
			{isUnrated ? <p className="text-muted-foreground mt-0.5 text-xs">No published rating, so it runs at 0 A until you set a current.</p> : null}
			{isFuseLimited ? (
				<p data-simulation-fuse-limit className="text-destructive mt-0.5 text-xs">
					Fuse limit <span className="font-mono">{limitReading(amps ?? sim.maxAmps ?? 0, wattsPerAmp)}</span>
				</p>
			) : null}
			{isSelect ? (
				<div className="mt-1">
					<PositionPicker
						label={name}
						positions={control.positions}
						value={state}
						onChange={(value) => {
							if (isNewPosition(state, value)) actions.setPosition(sim.id, value);
						}}
					/>
				</div>
			) : null}
			{showsMeter && isShort ? (
				<p
					data-simulation-supplied
					role="meter"
					aria-valuemin={0}
					aria-valuemax={amps as number}
					aria-valuenow={delivered}
					aria-label={`${name}: max. load ${powerReading(delivered, wattsPerAmp)}`}
					title={`Can take ${exactReading(delivered, wattsPerAmp)} of the ${exactReading(amps as number, wattsPerAmp)} it asks for`}
					className="text-destructive mt-0.5 text-xs"
				>
					Max. load <span className="font-mono">{powerReading(delivered, wattsPerAmp, '')}</span>
				</p>
			) : null}
		</li>
	);
}

function ArrayRow(props: { panels: EnergyNode[]; context: string | undefined; ratedWatts: number | null; fraction: number; actions: SimulationActions }) {
	const { panels, context, ratedWatts, fraction, actions } = props;
	const [first] = panels;
	if (!first) return null;
	const isOn = panels.some((panel) => panel.state !== 'off');
	const name = panels.length === 1 ? 'Solar panel' : 'Solar panels';
	return (
		<li data-simulation-control="solar-array" data-simulation-array={first.id} onMouseEnter={() => actions.hover(first.id)} onMouseLeave={() => actions.hover(null)}>
			<div className="flex items-center gap-2">
				<span className="min-w-0 flex-1">
					<span className={cn('block truncate text-sm', first.power === 'live' ? 'text-foreground' : 'text-muted-foreground')}>{name}</span>
					{context ? <span className="text-muted-foreground block truncate text-xs">{context}</span> : null}
				</span>
				<Toggle checked={isOn} label={name} onChange={(checked) => actions.setPosition(first.id, checked ? 'on' : 'off')} />
			</div>
			<div className="mt-1 flex items-center gap-2">
				<input
					type="range"
					aria-label={`${name} output`}
					min={0}
					max={1}
					step={0.01}
					disabled={!isOn}
					value={fraction}
					className="min-w-0 flex-1"
					onChange={(event) => actions.setArrayOutput(panels, Number(event.target.value))}
				/>
				<span data-simulation-array-output className="w-16 shrink-0 text-right font-mono text-xs">
					{ratedWatts === null ? `${Math.round(fraction * 100)} %` : `${Math.round(fraction * ratedWatts)} W`}
				</span>
			</div>
		</li>
	);
}

function deviceName(device: { label?: string; type?: string; ratedCurrent?: string } | undefined, way: number | null) {
	const TYPE_NAMES: Record<string, string> = { mcb: 'MCB', rcbo: 'RCBO', rcd: 'RCD', spd: 'Surge protector', isolator: 'Main switch' };
	if (!device) return { name: 'Device', detail: undefined };
	const parts = [way === null ? null : `Way ${way}`, device.ratedCurrent].filter(Boolean);
	return { name: device.label || (device.type ? TYPE_NAMES[device.type] : undefined) || 'Device', detail: parts.join(' · ') || undefined };
}

interface PanelDevice {
	id: string;
	label?: string;
	type?: string;
	ratedCurrent?: string;
}

function Legend() {
	const rows: { kind: 'flowing' | 'live' | 'dormant'; label: string }[] = [
		{ kind: 'flowing', label: 'Flowing' },
		{ kind: 'live', label: 'Live, no current' },
		{ kind: 'dormant', label: 'Dormant' }
	];
	return (
		<fieldset>
			<legend className="text-muted-foreground mb-1 text-xs font-medium">Legend</legend>
			<ul className="space-y-1.5">
				{rows.map(({ kind, label }) => (
					<li key={kind} className="flex items-center gap-2 text-sm">
						<svg width={20} height={8} viewBox="0 0 20 8" fill="none" stroke="currentColor" aria-hidden className={kind === 'dormant' ? 'text-muted-foreground' : 'text-primary'}>
							{kind === 'dormant' ? <line x1={1} y1={4} x2={19} y2={4} strokeWidth={1.4} strokeDasharray="2 2.5" strokeOpacity={0.6} /> : <line x1={1} y1={4} x2={19} y2={4} strokeWidth={kind === 'live' ? 3 : 5} strokeOpacity={kind === 'live' ? 0.24 : 0.72} />}
							{kind === 'flowing' ? <line x1={9} y1={4} x2={14} y2={4} stroke="#fff" strokeWidth={2.5} strokeLinecap="round" /> : null}
						</svg>
						{label}
					</li>
				))}
			</ul>
		</fieldset>
	);
}

/** The right panel while simulating: every switch, set current and reading in the system. */
export function SimulationPanel(props: { flow: EnergyFlow | null; reference: EnergyFlow | null; nodes: DiagramNode[]; choices: SimulationChoices; actions: SimulationActions }) {
	const { flow, reference, nodes, choices, actions } = props;
	const byId = React.useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
	const shown = (flow?.nodes ?? []).filter((node) => !node.collapsed && byId.has(node.id));
	const controls = shown.filter((node) => node.control);
	const groups = arrayGroups(reference);
	const arrays = groups.map((ids) => controls.filter((node) => ids.includes(node.id))).filter((list) => list.length > 0);
	const inArray = new Set(groups.flat());
	const sources = controls.filter((node) => node.kind === 'source' && !inArray.has(node.id));
	const loads = controls.filter((node) => node.kind === 'load');
	const acLoads = loads.filter((node) => {
		const part = byId.get(node.id);
		return part ? isAcLoad(part) : false;
	});
	const acIds = new Set(acLoads.map((node) => node.id));
	const dcLoads = loads.filter((node) => !acIds.has(node.id));
	const shortfall = acShortfall(acLoads.filter((node) => !node.outlet));
	const switches = controls.filter((node) => node.kind !== 'source' && node.kind !== 'load');
	const boards = shown.filter((node) => node.boardDevices?.some((device) => device.control));
	const batteries = shown.filter((node) => node.batteryMode);
	const summary = summarise(flow);
	const hasAny = controls.length > 0 || boards.length > 0 || batteries.length > 0;

	const contextFor = (sim: EnergyNode): string | undefined => {
		if (sim.kind === 'source' || sim.kind === 'load') return undefined;
		const { feeding, fed } = feedingAndFed(reference, sim.id, byId.get(sim.id)?.ports ?? []);
		const names = (ids: string[]) => ids.map((id) => nameOf(byId.get(id))).join(', ');
		if (feeding.length > 0 && fed.length > 0) return `${names(feeding)} → ${names(fed)}`;
		return names([...feeding, ...fed]) || undefined;
	};
	const row = (sim: EnergyNode) => (
		<ControlRow
			key={sim.id}
			sim={sim}
			name={nameOf(byId.get(sim.id))}
			context={contextFor(sim)}
			wattsPerAmp={acIds.has(sim.id) ? positiveOrNull(sim.wattsPerAmp) : null}
			showsMeter={!acIds.has(sim.id) || sim.outlet === true}
			override={choices[sim.id]?.amps}
			actions={actions}
		/>
	);
	const ratedWatts = (panels: EnergyNode[]): number | null => {
		let total = 0;
		for (const panel of panels) {
			const part = byId.get(panel.id);
			const watts = part ? describeNode(part)['panelWattage'] : null;
			if (typeof watts !== 'number') return null;
			total += watts;
		}
		return total > 0 ? total : null;
	};

	return (
		<aside aria-label="Simulation" data-simulation-panel className="border-border bg-card flex w-80 shrink-0 flex-col border-l">
			<div className="border-border flex items-center justify-between gap-2 border-b p-3">
				<h2 className="text-muted-foreground text-xs font-medium">Simulation</h2>
				<Button variant="ghost" className="h-7 px-2 text-xs" disabled={Object.keys(choices).length === 0} onClick={actions.reset}>
					Reset
				</Button>
			</div>
			<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
				{!flow ? (
					<p className="text-muted-foreground text-sm">The Wireframed engine is not running in this session, so nothing can be simulated.</p>
				) : (
					<>
						<dl className="flex justify-between text-sm">
							<dt className="text-muted-foreground">Energised</dt>
							<dd data-simulation-energised className="font-medium">
								{summary.energised} of {summary.components}
							</dd>
						</dl>
						{!hasAny ? (
							<div className="p-4 text-center">
								<p className="text-sm font-medium">Nothing to switch</p>
								<p className="text-muted-foreground mt-1 text-xs">Add a source, a load, an isolator or a selector switch to see what each one feeds.</p>
							</div>
						) : (
							<>
								{arrays.length > 0 || sources.length > 0 ? (
									<Group legend="Sources">
										{arrays.map((panels) => (
											<ArrayRow
												key={(panels[0] as EnergyNode).id}
												panels={panels}
												context={
													neighboursOf(reference, panels.map((panel) => panel.id))
														.map((id) => nameOf(byId.get(id)))
														.join(', ') || undefined
												}
												ratedWatts={ratedWatts(panels)}
												fraction={arrayFraction(choices, panels)}
												actions={actions}
											/>
										))}
										{sources.map(row)}
									</Group>
								) : null}
								{dcLoads.length > 0 ? <Group legend="DC loads">{dcLoads.map(row)}</Group> : null}
								{acLoads.length > 0 ? (
									<Group
										legend="AC loads"
										footer={
											shortfall ? (
												<div role="status" data-simulation-ac-shortfall title={`${shortfallReading(shortfall.asked, shortfall.unit)} asked for, ${shortfallReading(shortfall.got, shortfall.unit)} available`} className="border-warning bg-warning/10 mt-2 rounded-md border p-2 text-xs">
													<span className="font-medium">{shortfall.got <= 0 ? 'No AC supply' : 'Over capacity by'}</span>
													{shortfall.got > 0 ? <span className="ml-1.5 font-mono">{shortfallReading(shortfall.asked - shortfall.got, shortfall.unit)}</span> : null}
												</div>
											) : null
										}
									>
										{acLoads.map(row)}
									</Group>
								) : null}
								{switches.length > 0 ? <Group legend="Switches">{switches.map(row)}</Group> : null}
								{boards.map((board) => {
									const part = byId.get(board.id);
									const listed = (part?.data['consumerUnitDevices'] as PanelDevice[] | undefined) ?? [];
									return (
										<Group key={board.id} legend={nameOf(part)}>
											{(board.boardDevices ?? [])
												.filter((device) => device.control)
												.map((device) => {
													const named = deviceName(listed.find((candidate) => candidate.id === device.id), null);
													const label = device.kind === 'way' && device.portId
														? { name: neighboursOfPort(reference, board.id, device.portId).map((id) => nameOf(byId.get(id))).join(', ') || 'Switch', detail: part?.ports.find((port) => port.id === device.portId)?.ordinal ? `Way ${part.ports.find((port) => port.id === device.portId)?.ordinal}` : undefined }
														: named;
													const isSelect = device.control?.kind === 'select';
													return (
														<li key={device.id} data-simulation-device={device.id} onMouseEnter={() => actions.hover(board.id)} onMouseLeave={() => actions.hover(null)}>
															<div className="flex items-center gap-2">
																<span className="min-w-0 flex-1">
																	<span className={cn('block truncate text-sm', device.power === 'live' ? 'text-foreground' : 'text-muted-foreground')}>{label.name}</span>
																	{label.detail ? <span className="text-muted-foreground block truncate text-xs">{label.detail}</span> : null}
																</span>
																{isSelect ? null : <Toggle checked={device.state !== 'off'} label={label.name} onChange={(checked) => actions.setDevicePosition(board.id, device.id, checked ? 'on' : 'off')} />}
															</div>
															{isSelect ? (
																<div className="mt-1">
																	<PositionPicker
																		label={label.name}
																		positions={device.control?.positions ?? []}
																		value={device.state ?? ''}
																		onChange={(value) => {
																			if (isNewPosition(device.state, value)) actions.setDevicePosition(board.id, device.id, value);
																		}}
																	/>
																</div>
															) : null}
														</li>
													);
												})}
										</Group>
									);
								})}
								{batteries.length > 0 ? (
									<Group legend="Batteries">
										{batteries.map((sim) => (
											<li key={sim.id} data-simulation-battery={sim.id} className="flex items-center gap-2 text-sm" onMouseEnter={() => actions.hover(sim.id)} onMouseLeave={() => actions.hover(null)}>
												<span className={cn('min-w-0 flex-1 truncate', sim.power === 'live' ? 'text-foreground' : 'text-muted-foreground')}>{nameOf(byId.get(sim.id))}</span>
												<span className="shrink-0 text-xs">
													{sim.batteryMode === 'idle' ? 'Idle' : `${sim.batteryMode === 'charging' ? 'Charging' : 'Discharging'} ${batteryReading(Math.abs(sim.amps ?? 0))}`}
												</span>
											</li>
										))}
									</Group>
								) : null}
							</>
						)}
						<Legend />
					</>
				)}
			</div>
		</aside>
	);
}
