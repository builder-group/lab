import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { useShellCx } from '@/modules/shell';
import { useCanvasCx } from './CanvasProvider';
import { routeLength, routePath } from './routes';
import type { TScene } from './scene';

/** The first number a connection's reading holds, with its unit. Named by whichever module produced it. */
function runValues(flows: TCore.Flows | undefined): Map<string, { value: number; unit: string | null; isEstimate: boolean }> {
	const values = new Map<string, { value: number; unit: string | null; isEstimate: boolean }>();
	for (const reading of flows?.runs ?? []) {
		const fact = reading.value;
		if (fact != null && typeof fact.value === 'number' && !values.has(reading.runId)) {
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
						className="bg-error text-micro absolute top-0 left-0 rounded-xs px-1 font-medium text-white"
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
			{scene.placements.flatMap((item) => (isSwitchable(scene, item.id) ? [<LoadSwitch id={item.id} isOn={project.scenario.on.includes(item.id)} key={item.id} x={item.placement.x * camera.zoom + camera.x} y={item.placement.y * camera.zoom + camera.y} />] : []))}
		</div>
	);
};

function isTrouble(state: string): boolean {
	return state !== 'closed' && state !== 'ok' && state !== 'normal' && state !== 'intact';
}

function isSwitchable(scene: TScene, placementId: string): boolean {
	const item = scene.placementById.get(placementId);
	return (item?.definition.behaviours ?? []).length > 0;
}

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

const LoadSwitch: React.FC<{ id: string; isOn: boolean; x: number; y: number }> = (props) => {
	const { id, isOn, x, y } = props;
	const cx = useCanvasCx();

	return (
		<button
			aria-label={isOn ? 'Switch off' : 'Switch on'}
			aria-pressed={isOn}
			className="bg-control shadow-control pointer-events-auto absolute top-0 left-0 h-3.5 w-6 rounded-full p-[2px]"
			data-testid={`load-switch-${id}`}
			onClick={() => {
				cx.project.run('scenario.setOn', { placementId: id, isOn: !isOn });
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
