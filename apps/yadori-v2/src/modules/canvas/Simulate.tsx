import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { useShellCx } from '@/modules/shell';
import { useCanvasCx } from './CanvasProvider';
import { routeLength, routePath } from './routes';

/** The readings that move along a line. A module names its readings, and these two are the ones that travel. */
const MOVING_READINGS = new Set(['current', 'flow']);

/** What moves along each connection, by run, with its unit */
function runValues(flows: TCore.Flows | undefined): Map<string, { value: number; unit: string | null; isEstimate: boolean }> {
	const values = new Map<string, { value: number; unit: string | null; isEstimate: boolean }>();
	for (const reading of flows?.runs ?? []) {
		const fact = reading.value;
		if (MOVING_READINGS.has(reading.name) && fact != null && typeof fact.value === 'number') {
			values.set(reading.runId, { value: fact.value, unit: fact.unit, isEstimate: (reading as { isEstimate?: boolean }).isEstimate === true });
		}
	}
	return values;
}

/** Quiet dots along each line, faster with more current or flow. Under Reduce Motion they stand still. */
export const SimulateFlows: React.FC = () => {
	const cx = useCanvasCx();
	const shell = useShellCx();
	const isSimulating = useFeatureState(shell.$isSimulating);
	const analysis = useFeatureState(cx.project.$analysis);
	const scene = useFeatureState(cx.$scene);
	if (!isSimulating || scene == null) {
		return null;
	}
	const values = runValues(analysis?.flows);
	const peak = Math.max(1, ...[...values.values()].map((one) => Math.abs(one.value)));

	return (
		<g data-testid="flows">
			{scene.runs.flatMap((run) => {
				const reading = values.get(run.id);
				if (reading == null || reading.value === 0) {
					return [];
				}
				const speed = 0.25 + (Math.abs(reading.value) / peak) * 0.75;
				return [
					<path
						className="canvas-flow"
						d={routePath(run.route)}
						key={run.id}
						stroke="var(--color-accent-strong)"
						style={{ '--flow-duration': `${0.9 / speed}s` } as React.CSSProperties}
					/>
				];
			})}
		</g>
	);
};

/** Values on connections, and the state of protective devices, while simulating */
export const SimulateValues: React.FC = () => {
	const cx = useCanvasCx();
	const shell = useShellCx();
	const isSimulating = useFeatureState(shell.$isSimulating);
	const analysis = useFeatureState(cx.project.$analysis);
	const scene = useFeatureState(cx.$scene);
	const camera = useFeatureState(cx.$camera);
	if (!isSimulating || scene == null) {
		return null;
	}
	const values = runValues(analysis?.flows);
	const switchable = switchablePlacements(analysis?.flows);
	const project = scene.project;

	return (
		<div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="simulate-values">
			{scene.runs.flatMap((run) => {
				const reading = values.get(run.id);
				if (reading == null) {
					return [];
				}
				const point = middleOf(run.route);
				return [
					<div
						className="bg-control shadow-control mono-tabular text-micro text-ink absolute top-0 left-0 rounded-xs px-1"
						key={run.id}
						style={{ transform: `translate(${point.x * camera.zoom + camera.x}px, ${point.y * camera.zoom + camera.y - 9}px) translateX(-50%)` }}
					>
						{reading.isEstimate ? '~' : ''}
						{Number(reading.value.toFixed(2))} {reading.unit ?? ''}
					</div>
				];
			})}
			{(analysis?.flows.devices ?? []).flatMap((device) => {
				const item = scene.placementById.get(device.placementId);
				if (item == null) {
					return [];
				}
				return [
					<div
						className="bg-error text-micro absolute top-0 left-0 rounded-xs px-1 font-medium [color:white]"
						data-testid="device-state"
						key={`${device.placementId}-${device.behaviourType}`}
						style={{
							transform: `translate(${item.placement.x * camera.zoom + camera.x}px, ${item.placement.y * camera.zoom + camera.y}px)`,
							display: isTrouble(device.state) ? undefined : 'none'
						}}
					>
						{device.state}
					</div>
				];
			})}
			{scene.placements.flatMap((item) => {
				const operation = switchable.get(item.id);
				if (operation == null) {
					return [];
				}
				const open = (project.scenario as { open?: string[] }).open ?? [];
				const isOn = operation === 'on' ? project.scenario.on.includes(item.id) : !open.includes(item.id);
				return [<LoadSwitch id={item.id} isOn={isOn} key={item.id} operation={operation} x={item.placement.x * camera.zoom + camera.x} y={item.placement.y * camera.zoom + camera.y} />];
			})}
		</div>
	);
};

/** A protective device that has acted. Anything else stays quiet. */
function isTrouble(state: string): boolean {
	return state === 'blown' || state === 'tripped';
}

/** How each thing a person can operate is operated: turned on, as a load or an outlet, or opened, as a switch or breaker */
function switchablePlacements(flows: TCore.Flows | undefined): Map<string, 'on' | 'open'> {
	const switches = new Map<string, 'on' | 'open'>();
	for (const device of flows?.devices ?? []) {
		if (device.state === 'on' || device.state === 'off' || device.behaviourType === 'outlet') {
			switches.set(device.placementId, 'on');
		} else if (OPENABLE_BEHAVIOURS.has(device.behaviourType)) {
			switches.set(device.placementId, 'open');
		}
	}
	return switches;
}

const OPENABLE_BEHAVIOURS = new Set(['switch', 'breaker', 'rcd']);

function middleOf(route: TCore.Point[]): TCore.Point {
	const half = routeLength(route) / 2;
	let left = half;
	for (let index = 0; index < route.length - 1; index++) {
		const from = route[index] as TCore.Point;
		const to = route[index + 1] as TCore.Point;
		const length = Math.hypot(to.x - from.x, to.y - from.y);
		if (left <= length && length > 0) {
			return { x: from.x + ((to.x - from.x) * left) / length, y: from.y + ((to.y - from.y) * left) / length };
		}
		left -= length;
	}
	return route[0] ?? { x: 0, y: 0 };
}

const LoadSwitch: React.FC<{ id: string; isOn: boolean; operation: 'on' | 'open'; x: number; y: number }> = (props) => {
	const { id, isOn, operation, x, y } = props;
	const cx = useCanvasCx();

	return (
		<button
			aria-label={isOn ? 'Switch off' : 'Switch on'}
			aria-pressed={isOn}
			className="bg-control shadow-control pointer-events-auto absolute top-0 left-0 h-3.5 w-6 rounded-full p-[2px]"
			data-testid={`load-switch-${id}`}
			onClick={() => {
				if (operation === 'on') {
					cx.project.run('scenario.setOn', { placementId: id, isOn: !isOn });
				} else {
					cx.project.run('scenario.setOpen', { placementId: id, isOpen: isOn });
				}
			}}
			onPointerDown={(event) => {
				event.stopPropagation();
			}}
			style={{ transform: `translate(${x}px, ${y - 18}px)` }}
			type="button"
		>
			<span className={`block size-2.5 rounded-full transition-transform [transition-duration:var(--duration-fast)] ${isOn ? 'bg-accent translate-x-2.5' : 'bg-ink-3'}`} />
		</button>
	);
};
