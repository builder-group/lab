import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { cn } from '@/lib';
import { useShellCx } from '@/modules/shell';
import { DETAIL_MIN_PIXELS } from './art';
import { boxesTouch } from './camera';
import { useCanvasCx } from './CanvasProvider';
import { formatMetres } from './rolls';
import { nearestOnRoute, routeLength } from './routes';
import { pinMarks, pinThings, pointAlong, type TPinMark, type TPinThing } from './pins';
import { portOf, type THit, type TScenePlacement, type TSceneRun } from './scene';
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

function useLabel(key: string, x: number, y: number, worldWidth: number | null, minPixels: number): (element: HTMLElement | null) => void {
	const cx = useCanvasCx();
	const entryRef = React.useRef<TLabelEntry | null>(null);
	const elementRef = React.useRef<HTMLElement | null>(null);

	React.useLayoutEffect(() => {
		if (elementRef.current != null) {
			entryRef.current = { element: elementRef.current, x, y, worldWidth, minPixels };
			cx.dom.registerLabel(key, entryRef.current);
		}
		return () => {
			cx.dom.registerLabel(key, null);
		};
	}, [cx, key, x, y, worldWidth, minPixels]);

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
	const ref = useLabel(`note:${id}`, note.x, note.y, null, 0);
	const isEditing = editing?.kind === 'note' && editing.id === id;

	return (
		<div
			className="text-ui text-ink absolute top-0 left-0 px-1.5 py-1"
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

function keyOfHit(hit: THit | null): string | null {
	if (hit?.kind === 'placement' || hit?.kind === 'port') {
		return `p:${hit.kind === 'port' ? hit.placementId : hit.id}`;
	}
	return hit?.kind === 'run' ? `r:${hit.id}` : null;
}

/**
 * Checks on the thing they concern, as quiet as a comment pin: a small mark at rest, its words on hover or selection. A
 * problem found always marks its thing. Not verified only shows while the checks are open or on the thing being looked at,
 * since it's a question and not a problem. Marks that crowd on screen collapse into one, and hide while dragging.
 */
const Pins: React.FC = () => {
	const cx = useCanvasCx();
	const shell = useShellCx();
	const analysis = useFeatureState(cx.project.$analysis);
	const scene = useFeatureState(cx.$scene);
	const gesture = useFeatureState(cx.$gesture);
	const openPanel = useFeatureState(shell.$rightPanel);
	const zoom = useFeatureState(cx.$zoom);
	const selection = useFeatureState(cx.$selection);
	const [hoverKey, setHoverKey] = React.useState<string | null>(null);

	// A hover carries the pointer, and only what it's over matters here
	React.useEffect(
		() =>
			cx.$hover.listen(({ value }) => {
				setHoverKey(keyOfHit(value));
			}),
		[cx]
	);

	const things = React.useMemo(() => (scene != null && analysis != null ? pinThings(scene, analysis.findings) : []), [scene, analysis]);
	const selected = React.useMemo(() => new Set(selection.flatMap((ref) => (ref.kind === 'placement' ? [`p:${ref.id}`] : ref.kind === 'run' ? [`r:${ref.id}`] : []))), [selection]);
	const areChecksOpen = openPanel?.kind === 'checks';
	const marks = React.useMemo(() => {
		if (scene == null) {
			return [];
		}
		const standAlone = new Set(selected);
		if (hoverKey != null) {
			standAlone.add(hoverKey);
		}
		const shown = things.filter((thing) => thing.worst !== 'not-verified' || areChecksOpen || standAlone.has(thing.key));
		return pinMarks(scene, shown, zoom, standAlone);
	}, [scene, things, zoom, areChecksOpen, selected, hoverKey]);
	if (scene == null || analysis == null || (gesture != null && gesture !== 'pan' && gesture !== 'marquee')) {
		return null;
	}
	const openKey = openPanel?.kind === 'checks' ? openPanel.instanceKey : null;
	// With many selected, words would hide what's selected
	const namesSelected = selected.size <= 3;

	return (
		<>
			{marks.map((mark) => {
				const [only] = mark.things;
				return mark.things.length === 1 && only != null ? (
					<Pin
						isNamed={namesSelected && selected.has(only.key)}
						isOpen={only.findings.some((one) => one.instanceKey === openKey)}
						key={mark.key}
						mark={mark}
						thing={only}
					/>
				) : (
					<PinCluster
						key={mark.key}
						mark={mark}
					/>
				);
			})}
		</>
	);
};

const Pin = React.memo<TPinProps>((props) => {
	const { mark, thing, isNamed, isOpen } = props;
	const cx = useCanvasCx();
	const [isHovered, setIsHovered] = React.useState(false);
	const ref = useLabel(`pin:${mark.key}`, mark.x, mark.y, null, 0);
	// A roll in hand presses on ports, so a pin never gets in its way
	const isHolding = useFeatureState(cx.$heldMaterial) !== undefined;
	// So far out, a part is hardly bigger than its pin, and pressing it should take the part
	const isTooSmallToPress = useFeatureState(cx.$zoom) < 0.1;
	const [first] = thing.findings;
	if (first == null) {
		return null;
	}
	const isPill = isHovered || isNamed || isOpen;
	const found = thing.findings.filter((finding) => finding.severity !== 'not-verified').length;
	const words = found > 0 || thing.findings.length === 1 ? first.title : `${String(thing.findings.length)} checks couldn't run here`;
	const more = found > 0 ? found - 1 : 0;

	return (
		<div
			className={cn('absolute top-0 left-0 size-0', isPill && 'z-10')}
			ref={ref}
		>
			<button
				aria-label={words}
				className={cn(
					'absolute top-[-10px] left-[-10px] flex h-5 min-w-5 items-center justify-start whitespace-nowrap',
					isHolding || isTooSmallToPress ? 'pointer-events-none' : 'pointer-events-auto'
				)}
				data-severity={thing.worst}
				data-testid="check-pin"
				onClick={() => {
					cx.focusFindingOn(first, thing.ref);
				}}
				onPointerDown={(event) => {
					event.stopPropagation();
				}}
				onPointerMove={(event) => {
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
				{isPill ? (
					<span
						className={cn('bg-control text-ink shadow-float text-label flex h-[22px] items-center gap-1.5 rounded-full pr-2 pl-[6px] font-medium', isOpen && 'outline-accent-strong outline-2')}
						data-testid="check-pin-words"
					>
						<SeverityMark severity={thing.worst} />
						<span>{words}</span>
						{more > 0 ? <span className="text-ink-2 mono-tabular text-micro">+{more}</span> : null}
					</span>
				) : (
					<span className="grid size-5 place-items-center">
						<RestingMark severity={thing.worst} />
					</span>
				)}
			</button>
		</div>
	);
});

interface TPinProps {
	mark: TPinMark;
	thing: TPinThing;
	isNamed: boolean;
	isOpen: boolean;
}

/** Several things close together on screen. A press brings them close enough to tell apart. */
const PinCluster = React.memo<{ mark: TPinMark }>((props) => {
	const { mark } = props;
	const cx = useCanvasCx();
	const ref = useLabel(`pin:${mark.key}`, mark.x, mark.y, null, 0);
	const isHolding = useFeatureState(cx.$heldMaterial) !== undefined;

	return (
		<div
			className="absolute top-0 left-0 size-0"
			ref={ref}
		>
			<button
				aria-label={`${String(mark.things.length)} things with checks. Zoom in.`}
				className={cn('bg-control shadow-control text-micro text-ink-2 mono-tabular absolute top-[-9px] left-[-9px] flex h-[18px] items-center gap-1 rounded-full pr-1.5 pl-[5px]', isHolding ? 'pointer-events-none' : 'pointer-events-auto')}
				data-severity={mark.worst}
				data-testid="check-pin-cluster"
				onClick={() => {
					cx.zoomToItems(mark.things.map((thing) => thing.ref));
				}}
				onPointerDown={(event) => {
					event.stopPropagation();
				}}
				onPointerMove={(event) => {
					event.stopPropagation();
				}}
				title="Zoom in to tell them apart"
				type="button"
			>
				<SeverityMark severity={mark.worst} />
				{mark.things.length}
			</button>
		</div>
	);
});

/** A mark at rest. A hairline of canvas around it keeps it apart from the line it sits on. */
const RestingMark: React.FC<{ severity: TCore.Severity }> = (props) => {
	const { severity } = props;
	if (severity === 'error') {
		return <span className="bg-error ring-canvas size-[9px] rounded-full ring-[1.5px]" />;
	}
	if (severity === 'warning') {
		return <span className="bg-warning ring-canvas size-[9px] rounded-[2px] ring-[1.5px]" />;
	}
	return <span className="bg-canvas border-not-verified size-[9px] rounded-full border border-dashed" />;
};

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
	// Tags on many at once would bury the drawing, whatever selected them
	const selectedRuns = selection.filter((ref) => ref.kind === 'run');
	const selected = new Set(selectedRuns.length <= 3 ? selectedRuns.map((ref) => ref.id) : []);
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
