import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { useShellCx } from '@/modules/shell';
import { textBoxesOf } from './board-layout';
import { boxesTouch, type TBox, type TPoint } from './camera';
import { useCanvasCx } from './CanvasProvider';
import { measureText, useBoardLayout } from './LabelsLayer';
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

/** A reading on screen, in pixels: its line, its padding and the room it keeps around it */
const VALUE_HEIGHT = 12;
const VALUE_PADDING = 4;
const VALUE_ROOM = 2;
/** The same reading doesn't repeat this close, where connections run side by side */
const VALUE_REPEAT_PIXELS = 48;
const SWITCH_BOX = { width: 24, height: 14 };
const SWITCH_GAP = 6;

function boxOnScreen(box: TBox, zoom: number): TBox {
	return { x: box.x * zoom, y: box.y * zoom, width: box.width * zoom, height: box.height * zoom };
}

function isClear(box: TBox, others: TBox[]): boolean {
	return others.every((other) => !boxesTouch(box, other));
}

function valueText(reading: { value: number; unit: string | null; isEstimate: boolean }): string {
	return `${reading.isEstimate && reading.value !== 0 ? '~' : ''}${Number(reading.value.toFixed(2))} ${reading.unit ?? ''}`.trim();
}

export const SimulateValues: React.FC = () => {
	const shell = useShellCx();
	const isSimulating = useFeatureState(shell.$isSimulating);

	return isSimulating ? <LiveValues /> : null;
};

/**
 * Values on connections, and the state of protective devices, while simulating. A reading shows only where something is
 * moving, or on the connection being looked at, so an idle system stays quiet. A value keeps off the drawings and the
 * board's text, and with no room it gives way, the smallest first, unless it's the connection being looked at. A part's
 * switch keeps off the values.
 */
const LiveValues: React.FC = () => {
	const cx = useCanvasCx();
	const analysis = useFeatureState(cx.project.$analysis);
	const scene = useFeatureState(cx.$scene);
	const camera = useFeatureState(cx.$camera);
	const zoom = useFeatureState(cx.$zoom);
	const selection = useFeatureState(cx.$selection);
	const board = useBoardLayout();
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
		if (scene == null) {
			return null;
		}
		const parts = scene.placements.map((item) => boxOnScreen(boxOfPlacement(scene, item), zoom));
		const values = new Map<string, { x: number; y: number; text: string }>();
		const taken: TBox[] = textBoxesOf(scene, zoom, board);
		const readings = runValues(flows);
		const selected = new Set(selection.flatMap((ref) => (ref.kind === 'run' ? [ref.id] : [])));
		const isLookedAt = (id: string): boolean => selected.has(id) || hoveredRun === id;
		const placedOf = new Map<string, TPoint[]>();
		const largestFirst = scene.runs
			// Below what the label can show, it reads as nothing moving
			.flatMap((run) => {
				const reading = readings.get(run.id);
				return reading != null && (Number(reading.value.toFixed(2)) !== 0 || isLookedAt(run.id)) ? [{ run, reading }] : [];
			})
			.sort((a, b) => Number(isLookedAt(b.run.id)) - Number(isLookedAt(a.run.id)) || Math.abs(b.reading.value) - Math.abs(a.reading.value));
		for (const { run, reading } of largestFirst) {
			const text = valueText(reading);
			const width = measureText(text, 'size') + VALUE_PADDING * 2;
			const length = routeLength(run.drawn);
			const spots = ALONG_ROUTE.map((fraction) => pointAlong(run.drawn, length * fraction)).map((point) => ({ x: point.x * zoom, y: point.y * zoom }));
			const boxAt = (spot: TPoint): TBox => ({ x: spot.x - width / 2 - VALUE_ROOM, y: spot.y - VALUE_HEIGHT / 2 - VALUE_ROOM, width: width + VALUE_ROOM * 2, height: VALUE_HEIGHT + VALUE_ROOM * 2 });
			const isFree = (one: TPoint): boolean => isClear(boxAt(one), parts) && isClear(boxAt(one), taken) && !(placedOf.get(text) ?? []).some((other) => Math.hypot(other.x - one.x, other.y - one.y) < VALUE_REPEAT_PIXELS);
			const spot = spots.find(isFree) ?? (isLookedAt(run.id) ? (spots.find((one) => isClear(boxAt(one), parts)) ?? spots[0]) : null);
			if (spot == null) {
				continue;
			}
			taken.push(boxAt(spot));
			placedOf.set(text, [...(placedOf.get(text) ?? []), spot]);
			values.set(run.id, { ...spot, text });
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
				{ x: box.x + box.width + SWITCH_GAP, y: box.y + box.height / 2 - height / 2 },
				{ x: box.x - width - SWITCH_GAP, y: box.y },
				{ x: box.x - width - SWITCH_GAP, y: box.y + box.height / 2 - height / 2 },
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
	}, [scene, zoom, flows, selection, hoveredRun, board]);
	if (scene == null || layout == null) {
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
					style={{ transform: `translate(${reading.x * scale + camera.x}px, ${reading.y * scale + camera.y - VALUE_HEIGHT / 2}px) translateX(-50%)` }}
				>
					{reading.text}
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
