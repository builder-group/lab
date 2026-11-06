import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { useShellCx } from '@/modules/shell';
import { boxesTouch, type TBox, type TPoint } from './camera';
import { useCanvasCx } from './CanvasProvider';
import { ALONG_ROUTE, pointAlong } from './pins';
import { routeLength, routePath } from './routes';
import { boxOfPlacement } from './scene';

/** What moves along each connection, by run, with its unit. The core says which reading that is. */
function runValues(flows: TCore.Flows | undefined): Map<string, { value: number; unit: string | null; isEstimate: boolean }> {
	const values = new Map<string, { value: number; unit: string | null; isEstimate: boolean }>();
	for (const reading of flows?.runs ?? []) {
		const fact = reading.value;
		if (reading.isMoving && fact != null && typeof fact.value === 'number') {
			values.set(reading.runId, { value: fact.value, unit: fact.unit, isEstimate: reading.isEstimate });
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
						d={routePath(run.drawn)}
						key={run.id}
						stroke="var(--color-accent-strong)"
						style={{ '--flow-duration': `${0.9 / speed}s` } as React.CSSProperties}
					/>
				];
			})}
		</g>
	);
};

/** What's near a label in the way, in pixels */
const VALUE_BOX = { width: 56, height: 18 };
const SWITCH_BOX = { width: 24, height: 14 };
const SWITCH_GAP = 6;

function boxOnScreen(box: TBox, zoom: number): TBox {
	return { x: box.x * zoom, y: box.y * zoom, width: box.width * zoom, height: box.height * zoom };
}

function isClear(box: TBox, others: TBox[]): boolean {
	return others.every((other) => !boxesTouch(box, other));
}

/**
 * Values on connections, and the state of protective devices, while simulating. A reading shows only where something is
 * moving, or on the connection being looked at, so an idle system stays quiet. A value keeps off the drawings, and a
 * part's switch keeps off the values.
 */
export const SimulateValues: React.FC = () => {
	const cx = useCanvasCx();
	const shell = useShellCx();
	const isSimulating = useFeatureState(shell.$isSimulating);
	const analysis = useFeatureState(cx.project.$analysis);
	const scene = useFeatureState(cx.$scene);
	const camera = useFeatureState(cx.$camera);
	const zoom = useFeatureState(cx.$zoom);
	const selection = useFeatureState(cx.$selection);
	const [hoveredRun, setHoveredRun] = React.useState<string | null>(null);

	React.useEffect(
		() =>
			cx.$hover.listen(({ value }) => {
				setHoveredRun(value?.kind === 'run' ? value.id : null);
			}),
		[cx]
	);

	const flows = analysis?.flows;
	const layout = React.useMemo(() => {
		if (!isSimulating || scene == null) {
			return null;
		}
		const parts = scene.placements.map((item) => boxOnScreen(boxOfPlacement(scene, item), zoom));
		const values = new Map<string, { x: number; y: number; value: number; unit: string | null; isEstimate: boolean }>();
		const taken: TBox[] = [];
		const readings = runValues(flows);
		const selected = new Set(selection.flatMap((ref) => (ref.kind === 'run' ? [ref.id] : [])));
		for (const run of scene.runs) {
			const reading = readings.get(run.id);
			// Below what the label can show, it reads as nothing moving
			if (reading == null || (Number(reading.value.toFixed(2)) === 0 && !selected.has(run.id) && hoveredRun !== run.id)) {
				continue;
			}
			const length = routeLength(run.drawn);
			const spots = ALONG_ROUTE.map((fraction) => pointAlong(run.drawn, length * fraction)).map((point) => ({ x: point.x * zoom, y: point.y * zoom }));
			const boxAt = (spot: TPoint): TBox => ({ x: spot.x - VALUE_BOX.width / 2, y: spot.y - VALUE_BOX.height / 2, width: VALUE_BOX.width, height: VALUE_BOX.height });
			const spot = spots.find((one) => isClear(boxAt(one), parts) && isClear(boxAt(one), taken)) ?? spots.find((one) => isClear(boxAt(one), parts)) ?? (spots[0] as TPoint);
			taken.push(boxAt(spot));
			values.set(run.id, { ...spot, ...reading });
		}

		const switches = new Map<string, TPoint>();
		const operated = switchablePlacements(flows);
		for (const item of scene.placements) {
			if (!operated.has(item.id)) {
				continue;
			}
			const box = boxOnScreen(boxOfPlacement(scene, item), zoom);
			const { width, height } = SWITCH_BOX;
			const candidates: TPoint[] = [
				{ x: box.x + box.width + SWITCH_GAP, y: box.y },
				{ x: box.x - width - SWITCH_GAP, y: box.y },
				{ x: box.x + box.width - width, y: box.y + box.height + SWITCH_GAP },
				{ x: box.x + box.width - width, y: box.y - height - SWITCH_GAP - 16 }
			];
			const boxAt = (point: TPoint): TBox => ({ x: point.x - 4, y: point.y - 4, width: width + 8, height: height + 8 });
			const others = parts.filter((part) => part.x !== box.x || part.y !== box.y);
			const point = candidates.find((one) => isClear(boxAt(one), taken) && isClear(boxAt(one), others)) ?? candidates.find((one) => isClear(boxAt(one), taken)) ?? (candidates[0] as TPoint);
			taken.push(boxAt(point));
			switches.set(item.id, point);
		}
		return { values, switches };
	}, [isSimulating, scene, zoom, flows, selection, hoveredRun]);
	if (!isSimulating || scene == null || layout == null) {
		return null;
	}
	const switchable = switchablePlacements(flows);
	const project = scene.project;
	// Between redraws of a heavy view the labels follow the camera on their own
	const scale = camera.zoom / zoom;

	return (
		<div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="simulate-values">
			{[...layout.values.entries()].map(([id, reading]) => (
				<div
					className="bg-control shadow-control mono-tabular text-micro text-ink absolute top-0 left-0 rounded-xs px-1"
					data-testid="simulate-value"
					key={id}
					style={{ transform: `translate(${reading.x * scale + camera.x}px, ${reading.y * scale + camera.y - 8}px) translateX(-50%)` }}
				>
					{reading.isEstimate && reading.value !== 0 ? '~' : ''}
					{Number(reading.value.toFixed(2))} {reading.unit ?? ''}
				</div>
			))}
			{(flows?.devices ?? []).flatMap((device) => {
				const item = scene.placementById.get(device.placementId);
				if (item == null || !device.hasActed) {
					return [];
				}
				return [
					<div
						className="bg-error text-on-error text-micro absolute top-0 left-0 rounded-xs px-1 font-medium"
						data-testid="device-state"
						key={`${device.placementId}-${device.behaviourType}`}
						style={{ transform: `translate(${item.placement.x * camera.zoom + camera.x}px, ${item.placement.y * camera.zoom + camera.y}px)` }}
					>
						{device.state}
					</div>
				];
			})}
			{[...layout.switches.entries()].map(([id, point]) => {
				const operation = switchable.get(id);
				if (operation == null) {
					return null;
				}
				const isOn = operation === 'on' ? project.scenario.on.includes(id) : !(project.scenario.open ?? []).includes(id);
				return <LoadSwitch id={id} isOn={isOn} key={id} operation={operation} x={point.x * scale + camera.x} y={point.y * scale + camera.y} />;
			})}
		</div>
	);
};

/** How each thing a person can operate is operated */
function switchablePlacements(flows: TCore.Flows | undefined): Map<string, TCore.DeviceControl> {
	const switches = new Map<string, TCore.DeviceControl>();
	for (const device of flows?.devices ?? []) {
		if (device.control != null) {
			switches.set(device.placementId, device.control);
		}
	}
	return switches;
}

const LoadSwitch: React.FC<{ id: string; isOn: boolean; operation: TCore.DeviceControl; x: number; y: number }> = (props) => {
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
			style={{ transform: `translate(${x}px, ${y}px)` }}
			type="button"
		>
			<span className={`block size-2.5 rounded-full transition-transform [transition-duration:var(--duration-fast)] ${isOn ? 'bg-accent translate-x-2.5' : 'bg-ink-3'}`} />
		</button>
	);
};
