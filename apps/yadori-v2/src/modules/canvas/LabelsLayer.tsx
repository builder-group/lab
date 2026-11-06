import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { cn } from '@/lib';
import { useShellCx } from '@/modules/shell';
import { DETAIL_MIN_PIXELS } from './art';
import { boxesTouch } from './camera';
import { useCanvasCx } from './CanvasProvider';
import { shapeScale } from './geometry';
import { formatMetres } from './rolls';
import { nearestOnRoute, routeLength } from './routes';
import { portOf, type TScene, type TScenePlacement, type TSceneRun } from './scene';
import type { TLabelEntry } from './scene-dom';

/**
 * Text that stays one size on screen: part names, frame names, notes, check pins and values. It sits in an HTML layer
 * above the drawing, moved as a whole when panning, so text never repaints while the camera moves.
 */
export const LabelsLayer: React.FC = () => {
	const cx = useCanvasCx();
	const shell = useShellCx();
	const scene = useFeatureState(cx.$scene);
	const isSimulating = useFeatureState(shell.$isSimulating);

	return (
		<div
			className="pointer-events-none absolute top-0 left-0 size-0"
			data-testid="labels"
			ref={(element) => {
				cx.dom.labels = element;
				if (element != null) {
					cx.dom.applyCamera(cx.$camera.value, true);
				}
			}}
		>
			{scene?.frames.map(({ id, frame }) => (
				<FrameLabel frame={frame} id={id} key={id} />
			))}
			{scene?.placements.map((item) => (item.shape.isTrueScale ? <PartLabel item={item} key={item.id} /> : null))}
			{scene?.notes.map(({ id, note }) => (
				<NoteLabel id={id} key={id} note={note} />
			))}
			<NewNote />
			{!isSimulating ? <Pins /> : null}
			{!isSimulating ? <RunTags /> : null}
			<HoverTip />
		</div>
	);
};

function useLabel(key: string, x: number, y: number, worldWidth: number | null, minPixels: number, isShrinking = false): (element: HTMLElement | null) => void {
	const cx = useCanvasCx();
	const entryRef = React.useRef<TLabelEntry | null>(null);
	const elementRef = React.useRef<HTMLElement | null>(null);

	React.useLayoutEffect(() => {
		if (elementRef.current != null) {
			entryRef.current = { element: elementRef.current, x, y, worldWidth, minPixels, isShrinking };
			cx.dom.registerLabel(key, entryRef.current);
		}
		return () => {
			cx.dom.registerLabel(key, null);
		};
	}, [cx, key, x, y, worldWidth, minPixels, isShrinking]);

	return React.useCallback((element: HTMLElement | null) => {
		elementRef.current = element;
	}, []);
}

const PartLabel = React.memo<{ item: TScenePlacement }>(
	(props) => {
		const { item } = props;
		const { placement, shape, definition } = item;
		const isPlain = definition.art == null;
		const ref = useLabel(`placement:${item.id}`, placement.x, placement.y, placement.rotation % 2 === 1 ? shape.height : shape.width, DETAIL_MIN_PIXELS);

		return (
			<div
				className="text-label absolute top-0 left-0"
				ref={ref}
			>
				<div
					className={cn('truncate font-medium', isPlain ? 'text-ink px-1.5 pt-1' : 'text-ink-2 -translate-y-full pb-[3px]')}
				>
					{placement.label ?? definition.name}
				</div>
			</div>
		);
	},
	(previous, next) => previous.item.placement === next.item.placement && previous.item.definition === next.item.definition
);

const FrameLabel = React.memo<{ id: string; frame: TCore.Frame }>((props) => {
	const { id, frame } = props;
	const cx = useCanvasCx();
	const editing = useFeatureState(cx.$editing);
	const ref = useLabel(`frame:${id}`, frame.x, frame.y, null, 0);
	const isEditing = editing?.kind === 'frame' && editing.id === id;

	return (
		<div
			className="text-label absolute top-0 left-0"
			ref={ref}
		>
			<div className="flex -translate-y-full items-center gap-1 pb-[3px]">
				{isEditing ? (
					<InlineEditor
						className="w-40"
						initial={frame.name}
						testId="frame-name-input"
					/>
				) : (
					<div
						className="text-ink-2 hover:text-ink pointer-events-auto max-w-72 cursor-default truncate font-medium"
						data-frame-label={id}
						data-testid={`frame-label-${id}`}
					>
						{frame.name}
					</div>
				)}
				{frame.isRealSize ? <span className="mono-tabular text-micro text-ink-3">1:1</span> : null}
			</div>
		</div>
	);
});

const NoteLabel = React.memo<{ id: string; note: TCore.Note }>((props) => {
	const { id, note } = props;
	const cx = useCanvasCx();
	const editing = useFeatureState(cx.$editing);
	const isEditing = editing?.kind === 'note' && editing.id === id;
	// A note is 13 px text at true size and shrinks with the canvas below it, so many notes never bury a zoomed-out project. Editing keeps it readable.
	const ref = useLabel(`note:${id}`, note.x, note.y, null, 0, !isEditing);

	return (
		<div
			className="text-ui text-ink absolute top-0 left-0 origin-top-left px-1.5 py-1"
			ref={ref}
		>
			{isEditing ? <InlineEditor className="w-56" initial={note.text} isMultiline testId="note-input" /> : <div className="w-max max-w-80 whitespace-pre-wrap">{note.text}</div>}
		</div>
	);
});

const NewNote: React.FC = () => {
	const cx = useCanvasCx();
	const editing = useFeatureState(cx.$editing);
	const zoom = useFeatureState(cx.$zoom);
	if (editing?.kind !== 'new-note') {
		return null;
	}

	return (
		<div
			className="text-ui text-ink absolute top-0 left-0 px-1.5 py-1"
			style={{ transform: `translate(${editing.x * zoom}px, ${editing.y * zoom}px)` }}
		>
			<InlineEditor className="w-56" initial="" isMultiline testId="note-input" />
		</div>
	);
};

/** Enter or a click elsewhere keeps the text, Esc drops it */
const InlineEditor: React.FC<{ initial: string; isMultiline?: boolean; className?: string; testId: string }> = (props) => {
	const { initial, isMultiline = false, className, testId } = props;
	const cx = useCanvasCx();
	const isDoneRef = React.useRef(false);

	const finish = (text: string | null): void => {
		if (!isDoneRef.current) {
			isDoneRef.current = true;
			cx.commitEditing(text);
			cx.dom.stage?.focus({ preventScroll: true });
		}
	};
	const shared = {
		autoFocus: true,
		className: cn('bg-control text-ink shadow-control pointer-events-auto rounded-xs px-1 outline-none', className),
		'data-testid': testId,
		defaultValue: initial,
		onBlur: (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
			finish(event.currentTarget.value);
		},
		onFocus: (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
			event.currentTarget.select();
		},
		onKeyDown: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
			event.stopPropagation();
			if (event.key === 'Escape') {
				finish(null);
			} else if (event.key === 'Enter' && (!isMultiline || !event.shiftKey)) {
				event.preventDefault();
				finish(event.currentTarget.value);
			}
		},
		onPointerDown: (event: React.PointerEvent) => {
			event.stopPropagation();
		}
	};

	return isMultiline ? <textarea {...shared} rows={2} /> : <input {...shared} />;
};

// MARK: - Pins

const SEVERITY_ORDER: TCore.Severity[] = ['error', 'warning', 'not-verified', 'info'];

/** Checks on the thing they concern. Not verified stays a small ring until hover or zoom. Hidden while dragging. */
const Pins: React.FC = () => {
	const cx = useCanvasCx();
	const shell = useShellCx();
	const project = cx.project;
	const analysis = useFeatureState(project.$analysis);
	const scene = useFeatureState(cx.$scene);
	const gesture = useFeatureState(cx.$gesture);
	const openPanel = useFeatureState(shell.$rightPanel);
	const zoom = useFeatureState(cx.$zoom);
	if (scene == null || analysis == null || (gesture != null && gesture !== 'pan' && gesture !== 'marquee')) {
		return null;
	}

	// One pin per thing, showing the worst, with a count of the rest
	const byThing = new Map<string, TCore.Finding[]>();
	for (const finding of analysis.findings) {
		if (finding.isDismissed || finding.severity === 'info') {
			continue;
		}
		const key = finding.placementIds[0] != null ? `p:${finding.placementIds[0]}` : finding.runIds[0] != null ? `r:${finding.runIds[0]}` : null;
		if (key != null) {
			byThing.set(key, [...(byThing.get(key) ?? []), finding]);
		}
	}
	const openKey = openPanel?.kind === 'checks' ? openPanel.instanceKey : null;

	return (
		<>
			{[...byThing.entries()].flatMap(([key, findings]) => {
				const spot = pinSpot(scene, key);
				if (spot == null) {
					return [];
				}
				const sorted = [...findings].sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
				return [<Pin finding={sorted[0] as TCore.Finding} isExpanded={zoom >= 0.6} isFarAway={zoom < 0.3} isOpen={findings.some((one) => one.instanceKey === openKey)} key={key} more={sorted.length - 1} pinKey={key} spot={spot} />];
			})}
		</>
	);
};

function pinSpot(scene: TScene, key: string): { x: number; y: number; width: number | null } | null {
	const id = key.slice(2);
	if (key.startsWith('p:')) {
		const item = scene.placementById.get(id);
		if (item == null) {
			return null;
		}
		const isSideways = item.placement.rotation % 2 === 1 && item.shape.isTrueScale;
		const scale = shapeScale(item.shape, scene.zoom);
		const width = (isSideways ? item.shape.height : item.shape.width) * scale;
		return { x: item.placement.x + width, y: item.placement.y, width: item.shape.isTrueScale ? width : null };
	}
	const run = scene.runById.get(id);
	if (run == null) {
		return null;
	}
	const middle = pointAlong(run.route, routeLength(run.route) / 2);
	return { x: middle.x, y: middle.y, width: null };
}

function pointAlong(route: TSceneRun['route'], distance: number): { x: number; y: number } {
	let left = distance;
	for (let index = 0; index < route.length - 1; index++) {
		const from = route[index] as { x: number; y: number };
		const to = route[index + 1] as { x: number; y: number };
		const length = Math.hypot(to.x - from.x, to.y - from.y);
		if (left <= length && length > 0) {
			return { x: from.x + ((to.x - from.x) * left) / length, y: from.y + ((to.y - from.y) * left) / length };
		}
		left -= length;
	}
	return route[0] ?? { x: 0, y: 0 };
}

const Pin: React.FC<TPinProps> = (props) => {
	const { finding, more, pinKey, spot, isExpanded, isFarAway, isOpen } = props;
	const cx = useCanvasCx();
	const [isHovered, setIsHovered] = React.useState(false);
	const minPixels = finding.severity === 'not-verified' ? 28 : 0;
	const ref = useLabel(`pin:${pinKey}`, spot.x, spot.y, spot.width, minPixels);
	// Zoomed far out, words would cover the parts they're about and take presses meant for them
	const isPill = (finding.severity !== 'not-verified' && !isFarAway) || isHovered || isExpanded || isOpen;
	// A roll in hand presses on ports, so a pin never gets in its way
	const isHolding = useFeatureState(cx.$heldMaterial) !== undefined;
	// So far out, a part is hardly bigger than its pin, and pressing it should take the part
	const isTooSmallToPress = useFeatureState(cx.$zoom) < 0.1;

	return (
		<div
			className="absolute top-0 left-0"
			ref={ref}
		>
			<button
				aria-label={finding.title}
				className={cn(
					'flex h-[18px] max-w-44 -translate-y-full translate-x-0.5 items-center gap-1 rounded-full text-micro font-medium transition-shadow [transition-duration:var(--duration-fast)]',
					isHolding || isTooSmallToPress ? 'pointer-events-none' : 'pointer-events-auto',
					isPill ? 'bg-control text-ink shadow-float pr-2 pl-1.5' : 'bg-control shadow-control w-[18px] justify-center',
					isOpen ? 'outline-accent-strong outline-2' : null
				)}
				data-testid="check-pin"
				onClick={() => {
					cx.focusFinding(finding);
				}}
				onPointerDown={(event) => {
					event.stopPropagation();
				}}
				onPointerEnter={() => {
					setIsHovered(true);
				}}
				onPointerLeave={() => {
					setIsHovered(false);
				}}
				type="button"
			>
				<SeverityMark severity={finding.severity} />
				{isPill ? <span className="truncate">{finding.title}</span> : null}
				{isPill && more > 0 ? <span className="text-ink-3 mono-tabular">+{more}</span> : null}
			</button>
		</div>
	);
};

interface TPinProps {
	finding: TCore.Finding;
	more: number;
	pinKey: string;
	spot: { x: number; y: number; width: number | null };
	isExpanded: boolean;
	isFarAway: boolean;
	isOpen: boolean;
}

/** Severity uses shape as well as colour: a round dot, a square, and a dashed ring */
export const SeverityMark: React.FC<{ severity: TCore.Severity }> = (props) => {
	const { severity } = props;
	if (severity === 'error') {
		return <span className="bg-error size-2 shrink-0 rounded-full" />;
	}
	if (severity === 'warning') {
		return <span className="bg-warning size-2 shrink-0 rounded-[2px]" />;
	}
	return <span className="border-not-verified size-2 shrink-0 rounded-full border border-dashed" />;
};

// MARK: - Connection tags

/** What a connection is, only when it's selected or up close. Never on every connection at a normal zoom. */
const RunTags: React.FC = () => {
	const cx = useCanvasCx();
	const selection = useFeatureState(cx.$selection);
	const zoom = useFeatureState(cx.$zoom);
	const scene = useFeatureState(cx.$scene);
	const gesture = useFeatureState(cx.$gesture);
	if (scene == null || gesture != null) {
		return null;
	}
	const selected = new Set(selection.filter((ref) => ref.kind === 'run').map((ref) => ref.id));
	const isClose = zoom >= 1.5;
	const view = cx.visibleWorldBox();
	const runs = scene.runs.filter((run) => selected.has(run.id) || (isClose && boxesTouch(run.box, view)));

	return (
		<>
			{runs.map((run) => {
				const middle = pointAlong(run.route, routeLength(run.route) / 2);
				return (
					<div
						className="bg-control shadow-control text-micro text-ink absolute top-0 left-0 rounded-xs px-1 py-px whitespace-pre"
						data-testid="run-tag"
						key={run.id}
						style={{ transform: `translate(${middle.x * zoom}px, ${middle.y * zoom}px) translate(-50%, -50%)` }}
					>
						{run.run.materialId != null ? `${scene.project.parts[run.run.materialId]?.definition.name ?? ''}  ` : ''}
						<span className="mono-tabular text-ink-2">{runLengthText(run)}</span>
					</div>
				);
			})}
		</>
	);
};

// MARK: - Hover tip

/** One small tip at a time: a port's name, or a connection's material and length */
const HoverTip: React.FC = () => {
	const cx = useCanvasCx();
	const hover = useFeatureState(cx.$hover);
	const zoom = useFeatureState(cx.$zoom);
	const gesture = useFeatureState(cx.$gesture);
	const connect = useFeatureState(cx.$connect);
	const scene = cx.scene;
	if (scene == null || gesture != null || connect != null || hover == null) {
		return null;
	}

	let text: string | null = null;
	let point: { x: number; y: number } | null = null;
	if (hover.kind === 'port') {
		const ref = { placementId: hover.placementId, portId: hover.portId };
		const port = portOf(scene, ref);
		const anchor = cx.lastPointer?.world ?? null;
		text = port?.port.name ?? null;
		point = anchor;
	} else if (hover.kind === 'run') {
		const run = scene.runById.get(hover.id);
		if (run != null) {
			const material = run.run.materialId != null ? scene.project.parts[run.run.materialId]?.definition.name : null;
			text = `${material ?? 'Undecided'}  ${runLengthText(run)}`;
			point = nearestOnRoute(run.route, hover.point)?.point ?? hover.point;
		}
	}
	if (text == null || point == null) {
		return null;
	}

	return (
		<div
			className="bg-ink text-on-ink text-label absolute top-0 left-0 rounded-sm px-1.5 py-0.5 whitespace-pre"
			data-testid="hover-tip"
			style={{ transform: `translate(${point.x * zoom}px, ${point.y * zoom - 26}px) translateX(-50%)` }}
		>
			{text}
		</div>
	);
};

/** A drawn length is always marked as an estimate */
export function runLengthText(run: TSceneRun): string {
	const { length } = run.run;
	if (length.status === 'confirmed' && length.metres != null) {
		return formatMetres(length.metres);
	}
	return `~${formatMetres((length.metres ?? routeLength(run.route) / 1000) + run.run.extraMetres)}`;
}
