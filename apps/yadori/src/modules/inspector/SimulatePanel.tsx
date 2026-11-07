import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { cn } from '@/lib';
import { placementName } from '@/modules/parts/part-names';
import { useProjectCx } from '@/modules/project';
import { useShellCx } from '@/modules/shell';
import { deviceViews, isNoteworthyState, networkViews, type TNetworkView } from './analysis-fields';
import { humanise } from './format';
import { PanelSection, TextButton } from './kit';

/**
 * Turn things on and off and see what the core makes of it. What can be switched and how comes from the core's answer,
 * and a part it doesn't model still gets a switch, so nothing here knows a domain. Values show on the connections.
 */
export const SimulatePanel: React.FC = () => {
	const project = useProjectCx();
	const shell = useShellCx();
	const document = useFeatureState(project.$document);
	const analysis = useFeatureState(project.$analysis);
	const packs = useFeatureState(project.$catalog);

	const devices = React.useMemo(() => deviceViews(analysis), [analysis]);
	const switches = React.useMemo(() => {
		const reported = new Map(devices.map((device) => [device.placementId, device]));
		const passive = new Set(packs.flatMap((pack) => pack.passiveBehaviours ?? []));
		const named = Object.entries(document.placements).flatMap(([id, placement]) => {
			const definition = document.parts[placement.partId]?.definition;
			const device = reported.get(id);
			const behaviours = definition?.behaviours ?? [];
			const isModelled = behaviours.length > 0 && !behaviours.every((behaviour) => passive.has(behaviour.type)) && (definition?.ports?.length ?? 0) > 0;
			if (device == null && !isModelled) {
				return [];
			}
			return [{ id, name: placementName(document, id), control: device != null ? device.control : ('on' as const), state: device?.state ?? null, stoppedBy: device?.stoppedBy ?? [] }];
		});
		const sorted = named.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
		// Two of the same part need telling apart
		const totals = new Map<string, number>();
		for (const { name } of sorted) {
			totals.set(name, (totals.get(name) ?? 0) + 1);
		}
		const seen = new Map<string, number>();
		return sorted.map((entry) => {
			const index = (seen.get(entry.name) ?? 0) + 1;
			seen.set(entry.name, index);
			return { ...entry, name: (totals.get(entry.name) ?? 0) > 1 ? `${entry.name} ${String(index)}` : entry.name };
		});
	}, [document, devices, packs]);

	const loads = switches.filter((entry) => entry.control === 'on');
	const breakers = switches.filter((entry) => entry.control === 'open');
	const others = switches.filter((entry) => entry.control == null && isNoteworthyState(entry.state));
	const on = new Set(document.scenario.on);
	const open = new Set(document.scenario.open ?? []);
	const onCount = loads.filter(({ id }) => on.has(id)).length;
	const unsettled = networkViews(analysis).filter((network) => network.status !== 'solved');
	const hasReadings = (analysis?.flows.runs ?? []).some((reading) => reading.isMoving && typeof reading.value?.value === 'number' && reading.value.value !== 0);

	const setAll = (isOn: boolean): void => {
		project.runAll(loads.map(({ id }) => ({ name: 'scenario.setOn', input: { placementId: id, isOn } })));
	};

	return (
		<div
			className="pb-6"
			data-testid="simulate-panel"
		>
			<div className="flex items-baseline gap-3 px-4 pt-3 pr-10 pb-3">
				<h2 className="text-title text-ink font-semibold tracking-[var(--tracking-title)]">Simulate</h2>
				<span
					className="mono-tabular text-ui text-ink-2"
					data-testid="simulate-count"
				>
					{onCount} of {loads.length} on
				</span>
			</div>
			{switches.length > 0 && !hasReadings ? (
				<div className="border-line text-ui flex items-baseline justify-between gap-3 border-t px-4 py-2.5" data-testid="simulate-needs">
					{onCount === 0 && loads.length > 0 ? (
						<>
							<span className="text-ink-2">Switch something on to see readings.</span>
							<TextButton
								className="text-ink shrink-0 underline decoration-current"
								onClick={() => {
									setAll(true);
								}}
							>
								All on
							</TextButton>
						</>
					) : (
						<>
							<span className="text-ink-2">Readings need a supply and the figures from each part.</span>
							<TextButton
								className="text-ink shrink-0 underline decoration-current"
								data-testid="simulate-needs-open"
								onClick={() => {
									shell.openRight({ kind: 'checks', instanceKey: null });
								}}
							>
								What's missing
							</TextButton>
						</>
					)}
				</div>
			) : null}
			<NetworkNotes
				document={document}
				networks={unsettled}
			/>
			{!switches.length ? (
				<p className="text-ui text-ink-2 border-line border-t px-4 py-3">Nothing placed can be switched yet. Place a part with ports and something it does.</p>
			) : null}
			{loads.length > 0 ? (
				<PanelSection
					aside={
						<span className="flex gap-2">
							<TextButton
								data-testid="simulate-all-on"
								onClick={() => {
									setAll(true);
								}}
							>
								All on
							</TextButton>
							<TextButton
								data-testid="simulate-all-off"
								onClick={() => {
									setAll(false);
								}}
							>
								All off
							</TextButton>
						</span>
					}
					title="Scenario"
				>
					{loads.map(({ id, name, state, stoppedBy }) => (
						<Switch
							isOn={on.has(id)}
							key={id}
							label={name}
							note={stateNote(state, on.has(id))}
							why={on.has(id) && stoppedBy.length > 0 ? `No power: ${stoppedBy.map((one) => placementName(document, one)).join(', ')} is open` : null}
							onToggle={(isOn) => {
								project.run('scenario.setOn', { placementId: id, isOn });
							}}
							testId="load-switch"
						/>
					))}
				</PanelSection>
			) : null}
			{breakers.length > 0 ? (
				<PanelSection
					testId="simulate-switches"
					title="Switches"
				>
					{breakers.map(({ id, name, state }) => (
						<Switch
							isOn={!open.has(id)}
							key={id}
							label={name}
							note={isNoteworthyState(state) ? humanise(state ?? '') : null}
							why={null}
							onToggle={(isClosed) => {
								project.run('scenario.setOpen', { placementId: id, isOpen: !isClosed });
							}}
							testId="open-switch"
						/>
					))}
				</PanelSection>
			) : null}
			{others.length > 0 ? (
				<PanelSection
					testId="simulate-devices"
					title="Also"
				>
					{others.map(({ id, name, state }) => (
						<div
							className="text-ui flex min-h-[24px] items-center justify-between gap-3"
							key={id}
						>
							<span className="text-ink min-w-0 truncate">{name}</span>
							<span className="text-ink-2 shrink-0">{state != null ? humanise(state) : ''}</span>
						</div>
					))}
				</PanelSection>
			) : null}
		</div>
	);
};

/** What a switched-on thing is doing, when the switch alone doesn't say. Off, it's off, whatever lies behind it. */
function stateNote(state: string | null, isOn: boolean): string | null {
	if (!isOn || !isNoteworthyState(state)) {
		return null;
	}
	return state === 'no-supply' ? 'No power' : humanise(state ?? '');
}

const NETWORK_SENTENCE: Record<string, [string, string]> = {
	'not-converged': ["This network didn't settle, so it has no readings.", "{count} networks didn't settle, so they have no readings."],
	'no-supply': ['Nothing is supplying this network, so it has no readings.', 'Nothing is supplying {count} networks, so they have no readings.'],
	'not-verified': ["This network has no readings until a figure from its parts is known.", "{count} networks have no readings until figures from their parts are known."]
};

/** Networks with no readings, gathered by why, in a line each so the controls stay on top. Opening one says where and what. */
const NetworkNotes: React.FC<{ networks: TNetworkView[]; document: TCore.Project }> = (props) => {
	const { networks, document } = props;
	const groups = new Map<string, TNetworkView[]>();
	for (const network of networks) {
		groups.set(network.status, [...(groups.get(network.status) ?? []), network]);
	}

	return (
		<>
			{[...groups.entries()].map(([status, members]) => (
				<NetworkNote
					document={document}
					key={status}
					networks={members}
					status={status}
				/>
			))}
		</>
	);
};

const NetworkNote: React.FC<{ networks: TNetworkView[]; status: string; document: TCore.Project }> = (props) => {
	const { networks, status, document } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const words = NETWORK_SENTENCE[status];
	const sentence = words != null ? (networks.length === 1 ? words[0] : words[1].replace('{count}', String(networks.length))) : `Not worked out: ${humanise(status)}.`;
	const assumptions = [...new Set(networks.flatMap((network) => network.assumptions))];
	const names = [...new Set(networks.flatMap((network) => network.placementIds).map((id) => placementName(document, id)))];

	return (
		<div
			className="border-line text-ui border-t"
			data-status={status}
			data-testid="network-note"
		>
			<button
				aria-expanded={isOpen}
				className="text-ink-2 hover:bg-hover hover:text-ink flex w-full items-start gap-2 px-4 py-2 text-left"
				data-testid="network-note-toggle"
				onClick={() => {
					setIsOpen(!isOpen);
				}}
				type="button"
			>
				<span className="min-w-0 flex-1">{sentence}</span>
				<svg
					aria-hidden
					className={cn('mt-[5px] shrink-0 transition-transform [transition-duration:var(--duration-fast)]', isOpen && 'rotate-90')}
					height={8}
					viewBox="0 0 8 8"
					width={8}
				>
					<path d="M2.5 1 5.5 4 2.5 7" fill="none" stroke="currentColor" strokeWidth={1.25} />
				</svg>
			</button>
			{isOpen ? (
				<div className="text-ink-2 flex flex-col gap-1.5 px-4 pb-2.5">
					{names.length > 0 ? <p>{names.slice(0, 6).join(', ')}{names.length > 6 ? `, and ${String(names.length - 6)} more` : ''}</p> : null}
					{assumptions.length > 0 ? (
						<ul className="flex flex-col gap-0.5">
							{assumptions.map((assumption) => (
								<li key={assumption}>{assumption}</li>
							))}
						</ul>
					) : null}
				</div>
			) : null}
		</div>
	);
};

const Switch: React.FC<{ label: string; note: string | null; why: string | null; isOn: boolean; onToggle: (isOn: boolean) => void; testId: string }> = (props) => {
	const { label, note, why, isOn, onToggle, testId } = props;

	return (
		<button
			aria-checked={isOn}
			className="text-ui text-ink hover:bg-hover -mx-1 flex min-h-[26px] w-[calc(100%+2*var(--spacing))] items-center justify-between gap-3 rounded-sm px-1 py-[3px] text-left"
			data-testid={testId}
			onClick={() => {
				onToggle(!isOn);
			}}
			role="switch"
			type="button"
		>
			<span className="min-w-0 flex-1">
				<span className="block truncate">{label}</span>
				{why != null ? <span className="text-ink-2 block" data-testid="switch-why">{why}</span> : null}
			</span>
			{note != null && why == null ? <span className="text-ink-2 shrink-0">{note}</span> : null}
			<span className={cn('relative h-[16px] w-[28px] shrink-0 rounded-full transition-colors [transition-duration:var(--duration-fast)]', isOn ? 'bg-accent' : 'bg-track')}>
				<span className={cn('bg-control shadow-control absolute top-[2px] size-[12px] rounded-full transition-[left] [transition-duration:var(--duration-fast)]', isOn ? 'left-[14px]' : 'left-[2px]')} />
			</span>
		</button>
	);
};
