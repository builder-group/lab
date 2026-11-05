import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { placementName } from '@/modules/parts/part-names';
import { useProjectCx } from '@/modules/project';
import { deviceViews, networkViews, type TDeviceView, type TNetworkView } from './analysis-fields';
import { humanise } from './format';
import { PanelSection, TextButton } from './kit';

/**
 * Turn things on and off and see what the core makes of it. What can be switched and how comes from the core's answer,
 * and a part it doesn't model still gets a switch, so nothing here knows a domain. Values show on the connections.
 */
export const SimulatePanel: React.FC = () => {
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const analysis = useFeatureState(project.$analysis);

	const devices = React.useMemo(() => deviceViews(analysis), [analysis]);
	const switches = React.useMemo(() => {
		const reported = new Map(devices.map((device) => [device.placementId, device]));
		const named = Object.entries(document.placements).flatMap(([id, placement]) => {
			const definition = document.parts[placement.partId]?.definition;
			const device = reported.get(id);
			const isModelled = (definition?.behaviours?.length ?? 0) > 0 && (definition?.ports?.length ?? 0) > 0;
			if (device == null && !isModelled) {
				return [];
			}
			return [{ id, name: placementName(document, id), control: device != null ? device.control : ('on' as const), state: device?.state ?? null }];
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
	}, [document, devices]);

	const loads = switches.filter((entry) => entry.control === 'on');
	const breakers = switches.filter((entry) => entry.control === 'open');
	const others = switches.filter((entry) => entry.control == null && isNoteworthy(entry.state));
	const on = new Set(document.scenario.on);
	const open = new Set((document.scenario as { open?: string[] }).open ?? []);
	const onCount = loads.filter(({ id }) => on.has(id)).length;
	const unsettled = networkViews(analysis).filter((network) => network.status !== 'solved');

	const setAll = (isOn: boolean): void => {
		project.runAll(loads.map(({ id }) => ({ name: 'scenario.setOn', input: { placementId: id, isOn } })));
	};

	return (
		<div
			className="pb-6"
			data-testid="simulate-panel"
		>
			<div className="flex items-baseline gap-3 px-4 pt-3 pr-10 pb-3">
				<h2 className="text-title text-ink font-semibold tracking-[var(--tracking-title)]">Loads</h2>
				<span
					className="mono-tabular text-ui text-ink-2"
					data-testid="simulate-count"
				>
					{onCount} of {loads.length} on
				</span>
			</div>
			{unsettled.map((network) => (
				<NetworkNote
					key={network.id}
					network={network}
					names={network.placementIds.slice(0, 3).map((id) => placementName(document, id))}
				/>
			))}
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
					{loads.map(({ id, name, state }) => (
						<Switch
							isOn={on.has(id)}
							key={id}
							label={name}
							note={isNoteworthy(state) ? state : null}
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
							note={isNoteworthy(state) ? state : null}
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

/** A state worth a word. An ordinary one reads from the switch itself. */
function isNoteworthy(state: TDeviceView['state'] | null): boolean {
	return state != null && !['on', 'off', 'open', 'closed', 'connected', 'available', 'unavailable'].includes(state);
}

/** Says plainly when a network has no readings, and why */
const NetworkNote: React.FC<{ network: TNetworkView; names: string[] }> = (props) => {
	const { network, names } = props;
	const where = names.length > 0 ? names.join(', ') : humanise(network.domain);

	return (
		<div
			className="border-line text-ui text-ink border-t px-4 py-2.5"
			data-testid="network-note"
			data-status={network.status}
		>
			{NETWORK_SENTENCE[network.status] ?? `Not worked out: ${humanise(network.status)}.`}
			<div className="text-ink-2 mt-0.5 truncate">{where}</div>
			{network.assumptions.length > 0 ? (
				<ul className="text-ink-2 mt-1 flex flex-col gap-0.5">
					{network.assumptions.map((assumption) => (
						<li key={assumption}>{assumption}</li>
					))}
				</ul>
			) : null}
		</div>
	);
};

const NETWORK_SENTENCE: Record<string, string> = {
	'not-converged': "This network didn't settle, so it has no readings.",
	'no-supply': 'Nothing is supplying this network, so it has no readings.',
	'not-verified': "Something this network needs isn't known, so it has no readings."
};

const Switch: React.FC<{ label: string; note: string | null; isOn: boolean; onToggle: (isOn: boolean) => void; testId: string }> = (props) => {
	const { label, note, isOn, onToggle, testId } = props;

	return (
		<button
			aria-checked={isOn}
			className="text-ui text-ink hover:bg-hover -mx-1 flex h-[26px] w-[calc(100%+2*var(--spacing))] items-center justify-between gap-3 rounded-sm px-1 text-left"
			data-testid={testId}
			onClick={() => {
				onToggle(!isOn);
			}}
			role="switch"
			type="button"
		>
			<span className="min-w-0 flex-1 truncate">{label}</span>
			{note != null ? <span className="text-ink-2 shrink-0">{humanise(note)}</span> : null}
			<span className={cn('relative h-[16px] w-[28px] shrink-0 rounded-full transition-colors [transition-duration:var(--duration-fast)]', isOn ? 'bg-accent' : 'bg-track')}>
				<span className={cn('bg-control shadow-control absolute top-[2px] size-[12px] rounded-full transition-[left] [transition-duration:var(--duration-fast)]', isOn ? 'left-[14px]' : 'left-[2px]')} />
			</span>
		</button>
	);
};
