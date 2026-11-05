import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { placementName } from '@/modules/parts/part-names';
import { useProjectCx } from '@/modules/project';
import { readingView } from './analysis-fields';
import { formatFactValue, humanise } from './format';
import { FactRow, PanelSection, TextButton } from './kit';

/**
 * Turn things on and off and see what flows. What can be switched comes from which parts have behaviours, and what's
 * flowing comes from the core, so nothing here knows a domain.
 */
export const SimulatePanel: React.FC = () => {
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const analysis = useFeatureState(project.$analysis);

	const switches = React.useMemo(() => {
		const named = Object.entries(document.placements)
			.filter(([, placement]) => {
				const definition = document.parts[placement.partId]?.definition;
				return (definition?.behaviours?.length ?? 0) > 0 && (definition?.ports?.length ?? 0) > 0;
			})
			.map(([id]) => ({ id, name: placementName(document, id) }))
			.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
		// Two of the same part need telling apart
		const seen = new Map<string, number>();
		const totals = new Map<string, number>();
		for (const { name } of named) {
			totals.set(name, (totals.get(name) ?? 0) + 1);
		}
		return named.map(({ id, name }) => {
			const index = (seen.get(name) ?? 0) + 1;
			seen.set(name, index);
			return { id, name: (totals.get(name) ?? 0) > 1 ? `${name} ${String(index)}` : name };
		});
	}, [document]);
	const on = new Set(document.scenario.on);
	const readings = analysis?.flows.runs.map(readingView) ?? [];
	const devices = analysis?.flows.devices ?? [];

	const setAll = (isOn: boolean): void => {
		project.runAll(switches.map(({ id }) => ({ name: 'scenario.setOn', input: { placementId: id, isOn } })));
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
					{on.size} of {switches.length} on
				</span>
			</div>
			{!switches.length ? (
				<p className="text-ui text-ink-2 border-line border-t px-4 py-3">Nothing placed can be switched yet. Place a part with ports and something it does.</p>
			) : (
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
					{switches.map(({ id, name }) => (
						<Switch
							isOn={on.has(id)}
							key={id}
							label={name}
							onToggle={(isOn) => {
								project.run('scenario.setOn', { placementId: id, isOn });
							}}
						/>
					))}
				</PanelSection>
			)}
			{readings.length > 0 ? (
				<PanelSection title="What flows">
					{readings.slice(0, 40).map((reading) => (
						<FactRow
							key={`${reading.name}-${String(readings.indexOf(reading))}`}
							label={reading.name}
							value={
								reading.value != null ? (
									<>
										{reading.isEstimate ? '≈ ' : ''}
										{formatFactValue(reading.value.value, reading.value.unit)}
									</>
								) : (
									<span className="text-ink-3">unknown</span>
								)
							}
						/>
					))}
				</PanelSection>
			) : null}
			{devices.length > 0 ? (
				<PanelSection title="Devices">
					{devices.map((device) => (
						<FactRow
							isMono={false}
							key={device.placementId}
							label={placementName(document, device.placementId)}
							value={<span className="text-ink-2">{humanise(device.state)}</span>}
						/>
					))}
				</PanelSection>
			) : null}
		</div>
	);
};

const Switch: React.FC<{ label: string; isOn: boolean; onToggle: (isOn: boolean) => void }> = (props) => {
	const { label, isOn, onToggle } = props;

	return (
		<button
			aria-checked={isOn}
			className="text-ui text-ink hover:bg-hover -mx-1 flex h-[26px] w-[calc(100%+8px)] items-center justify-between gap-3 rounded-sm px-1 text-left"
			data-testid="load-switch"
			onClick={() => {
				onToggle(!isOn);
			}}
			role="switch"
			type="button"
		>
			<span className="min-w-0 truncate">{label}</span>
			<span className={cn('relative h-[16px] w-[28px] shrink-0 rounded-full transition-colors [transition-duration:var(--duration-fast)]', isOn ? 'bg-accent' : 'bg-track')}>
				<span
					className={cn('bg-control shadow-control absolute top-[2px] size-[12px] rounded-full transition-[left] [transition-duration:var(--duration-fast)]', isOn ? 'left-[14px]' : 'left-[2px]')}
				/>
			</span>
		</button>
	);
};
