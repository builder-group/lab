import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { cn } from '@/lib';
import { formatMoney } from '@/modules/inspector/format';
import { useShellCx } from '@/modules/shell';
import { DETAIL_MIN_PIXELS } from './art';
import { layoutBoard, NAME_LINE, runLengthText, type TBoardLayout, type TFrameTag, type TMeasure, type TPartName, type TRunSize } from './board-layout';
import { useCanvasCx } from './CanvasProvider';
import { portLayout } from './ports';
import { nearestOnRoute, routeLength } from './routes';
import { pinMarks, pinThings, pointAlong, type TPinMark, type TPinThing } from './pins';
import { boxOfPlacement, portRings, TINY_PART_PIXELS, type THit, type TScenePlacement } from './scene';
import { OVERSCAN, type TLabelEntry } from './scene-dom';

/**
 * Text that stays one size on screen: part names, frame names, notes, check pins and values. It sits in an HTML layer
 * above the drawing, moved as a whole when panning, so text never repaints while the camera moves.
 */
export const LabelsLayer: React.FC = () => {
	const cx = useCanvasCx();
	const shell = useShellCx();
	const scene = useFeatureState(cx.$scene);
	const isSimulating = useFeatureState(shell.$isSimulating);
	const layout = useBoardLayout();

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
			{!isSimulating ? <RunSizes sizes={layout.sizes} /> : null}
			{scene?.frames.map(({ id, frame }) => (
				<FrameLabel frame={frame} id={id} key={id} tag={layout.frames.get(id) ?? null} />
			))}
			{scene?.placements.map((item) => {
				const name = layout.names.get(item.id);
				return name != null ? <PartLabel item={item} key={item.id} name={name} /> : null;
			})}
			{scene?.notes.map(({ id, note }) => (
				<NoteLabel id={id} key={id} note={note} />
			))}
			<NewNote />
			{!isSimulating ? <Pins /> : null}
			{!isSimulating ? <RunTags sizes={layout.sizes} /> : null}
			{!isSimulating ? <SuggestionChip /> : null}
			<HoverTip />
			<Refusal />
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

const EMPTY_LAYOUT: TBoardLayout = { names: new Map(), frames: new Map(), sizes: [] };

const FONT_SIZES: Record<Parameters<TMeasure>[1], { size: string; family: string }> = {
	name: { size: '500 12px', family: '--font-ui' },
	frame: { size: '600 12px', family: '--font-ui' },
	size: { size: '400 10px', family: '--font-mono' }
};

const measured = new Map<string, number>();
let measuring: CanvasRenderingContext2D | null = null;

/** Text widths for laying out the board, without touching the page's layout */
export const measureText: TMeasure = (text, font) => {
	const key = `${font}:${text}`;
	const known = measured.get(key);
	if (known != null) {
		return known;
	}
	measuring ??= document.createElement('canvas').getContext('2d');
	const { size, family } = FONT_SIZES[font];
	let width = text.length * 6.2;
	if (measuring != null) {
		measuring.font = `${size} ${getComputedStyle(document.documentElement).getPropertyValue(family)}`;
		width = measuring.measureText(text).width;
	}
	measured.set(key, width);
	return width;
};

/** Where the board's text goes, worked out again when the drawing changes and when the camera has moved */
export function useBoardLayout(): TBoardLayout {
	const cx = useCanvasCx();
	const scene = useFeatureState(cx.$scene);
	const zoom = useFeatureState(cx.$zoom);
	const rested = useFeatureState(cx.$rested);
	const analysis = useFeatureState(cx.project.$analysis);
	return React.useMemo(() => {
		if (scene == null) {
			return EMPTY_LAYOUT;
		}
		const view = cx.visibleWorldBox();
		const margin = OVERSCAN / zoom;
		const marks = analysis != null ? pinMarks(scene, pinThings(scene, analysis.findings).filter((thing) => thing.worst !== 'not-verified'), zoom) : [];
		return layoutBoard(scene, zoom, { x: view.x - margin, y: view.y - margin, width: view.width + margin * 2, height: view.height + margin * 2 }, measureText, marks);
		// `rested` stands for the view having moved
	}, [cx, scene, zoom, rested, analysis]);
}

/** Working close, a part says beneath it what it costs. Further out, across the whole board, it would be a field of numbers. */
const PRICE_ZOOM = 0.75;
/** And from here a dashed box's own size leaves room to say why it's dashed */
const SIZE_UNKNOWN_ZOOM = 1;

const PartLabel = React.memo<{ item: TScenePlacement; name: TPartName }>(
	(props) => {
		const { item, name } = props;
		const { placement, shape } = item;
		const { price } = item.definition;
		const cx = useCanvasCx();
		const ref = useLabel(`placement:${item.id}`, placement.x, placement.y, null, 0);
		const zoom = useFeatureState(cx.$zoom);
		const hover = useFeatureState(cx.$hover);
		const box = cx.scene != null ? boxOfPlacement(cx.scene, item) : null;
		const isHovered = (hover?.kind === 'port' && hover.placementId === item.id) || (hover?.kind === 'placement' && hover.id === item.id);
		// Rings stepped out above the part take its name's place, so the name stands above them
		const isLifted = isHovered && name.dy < 0 && portLayout(shape, placement.rotation, zoom).isStepped;

		return (
			<div className="absolute top-0 left-0" ref={ref}>
				<div
					className={cn('text-ui absolute top-0 left-0 flex', name.width > (box?.width ?? 0) * zoom ? 'justify-center' : 'justify-start')}
					style={{ transform: `translate(${name.dx}px, ${name.dy - (isLifted ? 20 : 0)}px)`, width: name.width }}
				>
					<div
						className={cn('text-ink w-fit max-w-full rounded-[3px] px-1 font-medium', name.lines === 2 ? 'line-clamp-2 text-center' : 'truncate', name.isOverLine && 'canvas-part-name')}
						data-testid={name.isTiny ? 'tiny-part-name' : 'part-name'}
					>
						{name.text}
					</div>
				</div>
				{zoom >= PRICE_ZOOM && box != null && (price != null || (!shape.isTrueScale && zoom >= SIZE_UNKNOWN_ZOOM)) ? (
					<div
						className="mono-tabular text-micro text-ink-3 absolute top-0 left-0 flex gap-2 whitespace-nowrap"
						data-testid="part-under"
						style={{ transform: `translate(0, ${box.height * zoom + 3 + (name.dy > 0 && name.dx < box.width * zoom ? name.lines * NAME_LINE + 2 : 0)}px)` }}
					>
						{price != null ? <span>{formatMoney(price.amount, price.currency)}</span> : null}
						{!shape.isTrueScale && zoom >= SIZE_UNKNOWN_ZOOM ? <span>size unknown</span> : null}
					</div>
				) : null}
			</div>
		);
	},
	(previous, next) => previous.item.placement === next.item.placement && previous.item.definition === next.item.definition && previous.name.dx === next.name.dx && previous.name.dy === next.name.dy && previous.name.width === next.name.width && previous.name.lines === next.name.lines && previous.name.isOverLine === next.name.isOverLine
);

const FrameLabel = React.memo<{ id: string; frame: TCore.Frame; tag: TFrameTag | null }>((props) => {
	const { id, frame, tag } = props;
	const cx = useCanvasCx();
	const editing = useFeatureState(cx.$editing);
	const ref = useLabel(`frame:${id}`, frame.x, frame.y, null, 0);
	const isEditing = editing?.kind === 'frame' && editing.id === id;

	return (
		<div
			className="absolute top-0 left-0"
			ref={ref}
		>
			<div
				className="flex items-center gap-1"
				style={{ transform: `translate(${tag?.dx ?? 5}px, ${tag?.dy ?? 5}px)`, maxWidth: tag?.maxWidth ?? 280, width: 'max-content' }}
			>
				{isEditing ? (
					<InlineEditor
						className="text-label w-40"
						initial={frame.name}
						testId="frame-name-input"
					/>
				) : (
					<div
						className="bg-frame-tag text-ink text-ui pointer-events-auto h-5 cursor-default truncate rounded-xs px-1.5 leading-5 font-semibold"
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
			{isEditing ? <InlineEditor className="w-56" initial={note.text} isMultiline keepsOnEscape testId="note-input" /> : <div className="w-max max-w-80 whitespace-pre-wrap">{note.text}</div>}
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
			<InlineEditor className="w-56" initial="" isMultiline keepsOnEscape testId="note-input" />
		</div>
	);
};

/** Enter or a click elsewhere keeps the text. Esc drops it, except on a note, where it keeps what was written. */
const InlineEditor: React.FC<{ initial: string; isMultiline?: boolean; keepsOnEscape?: boolean; className?: string; testId: string }> = (props) => {
	const { initial, isMultiline = false, keepsOnEscape = false, className, testId } = props;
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
				finish(keepsOnEscape ? event.currentTarget.value : null);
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
	const zoom = useFeatureState(cx.$zoom);
	// So far out, a part is hardly bigger than its pin, and pressing it should take the part
	const isTooSmallToPress = zoom < 0.1;
	const pillRef = React.useRef<HTMLSpanElement>(null);
	const [isFlipped, setIsFlipped] = React.useState(false);

	// Words that would run under the stage's edge read to the left of their mark instead
	React.useLayoutEffect(() => {
		const stage = cx.dom.stage?.getBoundingClientRect();
		const pill = pillRef.current?.getBoundingClientRect();
		if (stage != null && pill != null && !isFlipped && pill.right > stage.right - 8) {
			setIsFlipped(true);
		} else if (pillRef.current == null && isFlipped) {
			setIsFlipped(false);
		}
	});
	const [first] = thing.findings;
	if (first == null) {
		return null;
	}
	const found = thing.findings.filter((finding) => finding.severity !== 'not-verified').length;
	// Selected, what couldn't run is the panel's to say. Over the part itself it would only be in the way.
	const isPill = isHovered || isOpen || (isNamed && found > 0);
	const words = found > 0 || thing.findings.length === 1 ? first.title : `${String(thing.findings.length)} checks couldn't run here`;
	const more = found > 0 ? found - 1 : 0;
	const size = markSize(zoom);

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
				data-consequence={thing.isConsequence === true ? true : undefined}
				data-severity={thing.worst}
				data-testid="check-pin"
				onClick={() => {
					cx.focusFindingOn(first, thing.ref);
				}}
				onPointerDown={(event) => {
					// A port under a mark comes first: wiring is what a press near one means
					if (!cx.isPortAt(event.clientX, event.clientY)) {
						event.stopPropagation();
					}
				}}
				onPointerMove={(event) => {
					if (!cx.isPortAt(event.clientX, event.clientY)) {
						event.stopPropagation();
					}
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
						className={cn('bg-control text-ink shadow-float text-label absolute top-[-1px] flex h-[22px] max-w-72 items-center gap-1.5 rounded-full pr-2 pl-[6px] font-medium', isFlipped ? 'right-0' : 'left-0', isOpen && 'outline-accent-strong outline-2')}
						data-testid="check-pin-words"
						ref={pillRef}
					>
						<SeverityMark severity={thing.worst} />
						<span className="truncate">{words}</span>
						{more > 0 ? <span className="text-ink-2 mono-tabular text-micro">+{more}</span> : null}
					</span>
				) : (
					<span className="grid size-5 place-items-center">
						<RestingMark
							isQuiet={thing.isConsequence === true}
							severity={thing.worst}
							size={size}
						/>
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
	const zoom = useFeatureState(cx.$zoom);
	const isQuiet = zoom < CLUSTER_COUNT_ZOOM;

	return (
		<div
			className="absolute top-0 left-0 size-0"
			ref={ref}
		>
			<button
				aria-label={`${String(mark.things.length)} things with checks. Zoom in.`}
				className={cn(
					isQuiet ? 'absolute top-[-7px] left-[-7px] grid size-3.5 place-items-center' : 'bg-control shadow-control text-micro text-ink-2 mono-tabular absolute top-[-9px] left-[-9px] flex h-[18px] items-center gap-1 rounded-full pr-1.5 pl-[5px]',
					isHolding ? 'pointer-events-none' : 'pointer-events-auto'
				)}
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
				{isQuiet ? (
					<RestingMark severity={mark.worst} size={markSize(zoom)} />
				) : (
					<>
						<SeverityMark severity={mark.worst} />
						{mark.things.length}
					</>
				)}
			</button>
		</div>
	);
});

/** A mark at rest. A hairline of canvas around it keeps it apart from the line it sits on. */
const RestingMark: React.FC<{ severity: TCore.Severity; isQuiet?: boolean; size?: number }> = (props) => {
	const { severity, isQuiet = false, size = 9 } = props;
	const style = { width: size, height: size };
	if (severity === 'error') {
		return <span className={cn('bg-error ring-canvas rounded-full ring-1', isQuiet && 'opacity-40')} style={style} />;
	}
	if (severity === 'warning') {
		return <span className={cn('bg-warning ring-canvas rounded-[2px] ring-1', isQuiet && 'opacity-40')} style={style} />;
	}
	return <span className="bg-canvas border-not-verified rounded-full border border-dashed" style={style} />;
};

/** Below this zoom several marks together are one mark, with no count to read */
const CLUSTER_COUNT_ZOOM = 0.4;

/** Marks grow with attention: small over a whole project, full size when working close */
function markSize(zoom: number): number {
	return zoom < 0.2 ? 5 : zoom < 0.4 ? 6 : zoom < 0.7 ? 8 : 9;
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

// MARK: - Connection sizes

/**
 * Each connection says what it is at rest, as a small tag on a good stretch of its line. A selected or hovered one says more,
 * so it has one label at a time.
 */
const RunSizes: React.FC<{ sizes: TRunSize[] }> = (props) => {
	const { sizes } = props;
	const cx = useCanvasCx();
	const gesture = useFeatureState(cx.$gesture);
	const selection = useFeatureState(cx.$selection);
	const [hovered, setHovered] = React.useState<string | null>(null);

	React.useEffect(
		() =>
			cx.$hover.listen(({ value }) => {
				setHovered(value?.kind === 'run' ? value.id : null);
			}),
		[cx]
	);
	if (gesture === 'move') {
		return null;
	}
	const selected = new Set(selection.length <= 3 ? selection.filter((ref) => ref.kind === 'run').map((ref) => ref.id) : []);

	return (
		<>
			{sizes.map((size) =>
				size.id === hovered || selected.has(size.id) ? null : (
					<div
						className="canvas-run-size mono-tabular text-micro text-ink-2 absolute top-0 left-0 rounded-[3px] px-1 leading-[13px] whitespace-pre"
						data-testid="run-size"
						key={size.id}
						style={{ transform: `translate(${size.x}px, ${size.y}px) translate(-50%, -50%)` }}
					>
						{size.text}
					</div>
				)
			)}
		</>
	);
};

/** What a selected connection is, in full. Tags on many at once would bury the drawing, whatever selected them. */
const RunTags: React.FC<{ sizes: TRunSize[] }> = (props) => {
	const { sizes } = props;
	const cx = useCanvasCx();
	const selection = useFeatureState(cx.$selection);
	const zoom = useFeatureState(cx.$zoom);
	const scene = useFeatureState(cx.$scene);
	const gesture = useFeatureState(cx.$gesture);
	const findings = useFeatureState(cx.project.$analysis)?.findings;
	if (scene == null || gesture != null) {
		return null;
	}
	const selectedRuns = selection.filter((ref) => ref.kind === 'run');
	const selected = new Set(selectedRuns.length <= 3 ? selectedRuns.map((ref) => ref.id) : []);
	// Selected, a pin says its words on the line, and the panel says what it is
	for (const finding of findings ?? []) {
		if (!finding.isDismissed && finding.severity !== 'info') {
			for (const id of finding.runIds) {
				selected.delete(id);
			}
		}
	}
	const runs = scene.runs.filter((run) => selected.has(run.id));

	return (
		<>
			{runs.map((run) => {
				const size = sizes.find((one) => one.id === run.id);
				const middle = pointAlong(run.drawn, routeLength(run.drawn) / 2);
				const x = size?.x ?? middle.x * zoom;
				const y = size?.y ?? middle.y * zoom;
				return (
					<div
						className="bg-control shadow-control text-micro text-ink absolute top-0 left-0 rounded-xs px-1 py-px whitespace-pre"
						data-testid="run-tag"
						key={run.id}
						style={{ transform: `translate(${x}px, ${y}px) translate(-50%, -50%)` }}
					>
						{run.run.materialId != null ? `${scene.project.parts[run.run.materialId]?.definition.name ?? ''}  ` : ''}
						<span className="mono-tabular text-ink-2">{runLengthText(run)}</span>
					</div>
				);
			})}
		</>
	);
};

/** Right after a connection is drawn, or when one is selected: what the app suggests for it, one press from accepted */
const SuggestionChip: React.FC = () => {
	const cx = useCanvasCx();
	const selection = useFeatureState(cx.$selection);
	const scene = useFeatureState(cx.$scene);
	const zoom = useFeatureState(cx.$zoom);
	const gesture = useFeatureState(cx.$gesture);
	const analysis = useFeatureState(cx.project.$analysis);
	const [only] = selection;
	const run = only?.kind === 'run' && selection.length === 1 ? scene?.runById.get(only.id) : null;
	if (run == null || run.run.materialId != null || gesture != null) {
		return null;
	}
	const fix = analysis?.suggestions.find((one) => one.runId === run.id && one.fix?.commands.some((command) => command.name === 'run.setMaterial'))?.fix;
	if (fix == null) {
		return null;
	}
	const spot = pointAlong(run.drawn, routeLength(run.drawn) * 0.75);

	return (
		<button
			className="bg-accent text-on-accent shadow-float text-label pointer-events-auto absolute top-0 left-0 h-[22px] rounded-full px-2.5 font-medium whitespace-nowrap"
			data-testid="suggestion-chip"
			onClick={() => {
				cx.project.runAll(fix.commands);
			}}
			onPointerDown={(event) => {
				event.stopPropagation();
			}}
			style={{ transform: `translate(${spot.x * zoom}px, ${spot.y * zoom}px) translate(-50%, -50%)` }}
			type="button"
		>
			{fix.label}
		</button>
	);
};

// MARK: - Hover tip

/** How much a part's name needs above it, so a port's tip above the part leaves it readable */
const NAME_BAND_PIXELS = 18;

/**
 * One small tip at a time: a port's name, or a connection's material and length. A port's tip stands on the outward side of
 * its ring, beyond the part, so it covers no other port and not the part's name.
 */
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

	if (hover.kind === 'port') {
		const item = scene.placementById.get(hover.placementId);
		const ring = item != null ? portRings(scene, item).find((one) => one.ref.portId === hover.portId) : null;
		const shapePort = item?.ports.get(hover.portId);
		if (item == null || ring == null || shapePort == null) {
			return null;
		}
		const box = boxOfPlacement(scene, item);
		const kind = scene.kinds.get(shapePort.port.kind)?.name ?? shapePort.port.kind;
		const x = ring.x * zoom;
		const y = ring.y * zoom;
		const placement = {
			top: `translate(${x}px, ${Math.min(y - 10, box.y * zoom - NAME_BAND_PIXELS)}px) translate(-50%, -100%)`,
			bottom: `translate(${x}px, ${Math.max(y + 10, (box.y + box.height) * zoom + 4)}px) translateX(-50%)`,
			left: `translate(${Math.min(x - 10, box.x * zoom - 4)}px, ${y}px) translate(-100%, -50%)`,
			right: `translate(${Math.max(x + 10, (box.x + box.width) * zoom + 4)}px, ${y}px) translateY(-50%)`
		}[ring.side];
		return (
			<div className="bg-ink text-on-ink text-label absolute top-0 left-0 z-10 flex gap-1.5 rounded-sm px-1.5 py-0.5 whitespace-pre" data-testid="hover-tip" style={{ transform: placement }}>
				<span>{shapePort.port.name}</span>
				{kind !== shapePort.port.name ? <span className="opacity-70">{kind}</span> : null}
			</div>
		);
	}

	let text: string | null = null;
	let point: { x: number; y: number } | null = null;
	if (hover.kind === 'run') {
		const run = scene.runById.get(hover.id);
		// Selected, it has its tag and its panel already
		if (run != null && !cx.isSelected({ kind: 'run', id: run.id })) {
			const material = run.run.materialId != null ? scene.project.parts[run.run.materialId]?.definition.name : null;
			text = `${material ?? 'Undecided'}  ${runLengthText(run)}`;
			point = nearestOnRoute(run.drawn, hover.point)?.point ?? hover.point;
		}
	} else if (hover.kind === 'placement') {
		const item = scene.placementById.get(hover.id);
		// A name that has no room of its own says itself on hover
		if (item?.shape.isTrueScale === true && Math.max(item.shape.width, item.shape.height) * zoom < DETAIL_MIN_PIXELS) {
			text = item.placement.label ?? item.definition.name;
			point = { x: item.placement.x + item.shape.width / 2, y: item.placement.y - TINY_PART_PIXELS / 2 / zoom };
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

/** Why this can't connect, right where the pointer is */
const Refusal: React.FC = () => {
	const cx = useCanvasCx();
	const refusal = useFeatureState(cx.$refusal);
	const zoom = useFeatureState(cx.$zoom);
	if (refusal == null) {
		return null;
	}
	const isNearTop = refusal.y * zoom + cx.$camera.value.y < 56;

	return (
		<div
			className="bg-ink text-on-ink text-label absolute top-0 left-0 z-20 rounded-sm px-2 py-1 whitespace-nowrap"
			data-testid="refusal"
			role="status"
			style={{ transform: `translate(${refusal.x * zoom}px, ${refusal.y * zoom + (isNearTop ? 24 : -16)}px) translate(-50%, ${isNearTop ? '0' : '-100%'})` }}
		>
			{refusal.text}
		</div>
	);
};
