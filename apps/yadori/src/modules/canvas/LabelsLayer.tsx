import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { cn } from '@/lib';
import { chooseMaterial, fitOfConnections, materialChoices, MaterialMenu, materialOffers } from '@/modules/inspector/MaterialMenu';
import { formatNumber } from '@/modules/inspector/format';
import { useShellCx } from '@/modules/shell';
import { DETAIL_MIN_PIXELS } from './art';
import { boxesTouch, type TBox, type TPoint } from './camera';
import type { TSide } from './geometry';
import { BoxGrid, NAME_LINE, runLengthText, sizesInView, textBoxesOf, type TBoardLayout, type TFrameTag, type TMeasure, type TPartName, type TPartUnder, type TRunSize } from './board-layout';
import { useCanvasCx } from './CanvasProvider';
import { shortMaterialName } from './looks';
import { portLayout } from './ports';
import { nearestOnRoute, routeLength } from './routes';
import { pinMarks, pinThings, pointAlong, type TPinMark, type TPinThing } from './pins';
import { connectionsOnPort, boxOfPlacement, noteForm, noteWords, portRings, pressBox, TINY_PART_PIXELS, type THit, type TScene, type TScenePlacement } from './scene';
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
				const name = layout.names.get(item.id) ?? null;
				const under = layout.unders.get(item.id) ?? null;
				return name != null || under != null ? <PartLabel item={item} key={item.id} name={name} under={under} /> : null;
			})}
			{scene?.notes.map(({ id, note }) => (layout.notesUnderTitles.has(id) ? null : <NoteLabel id={id} key={id} note={note} />))}
			<NewNote />
			{!isSimulating ? <Pins layout={layout} /> : null}
			{!isSimulating ? <RunTags sizes={layout.sizes} /> : null}
			{!isSimulating ? <MaterialChip layout={layout} /> : null}
			{!isSimulating ? <SelectedPortNames /> : null}
			<HoverTip layout={layout} />
			<ResizeBadge />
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

const EMPTY_LAYOUT: TBoardLayout = { notesUnderTitles: new Set(), names: new Map(), unders: new Map(), frames: new Map(), taken: new BoxGrid(), parts: new BoxGrid(), sizes: [] };

/**
 * Where the board's text goes, from the one pass that places it. Panning doesn't need that pass, only a look at which sizes are
 * near the screen, so they aren't all in the page at once.
 */
export function useBoardLayout(): TBoardLayout {
	const cx = useCanvasCx();
	const scene = useFeatureState(cx.$scene);
	const zoom = useFeatureState(cx.$zoom);
	const rested = useFeatureState(cx.$rested);
	return React.useMemo(() => {
		if (scene == null) {
			return EMPTY_LAYOUT;
		}
		const layout = cx.boardLayouts.at(scene, zoom, measureText);
		const view = cx.visibleWorldBox();
		const margin = OVERSCAN / zoom;
		return { ...layout, sizes: sizesInView(layout, zoom, { x: view.x - margin, y: view.y - margin, width: view.width + margin * 2, height: view.height + margin * 2 }) };
		// `rested` stands for the view having moved
	}, [cx, scene, zoom, rested]);
}

/** The canvas as it looks inside this many frames, as each one tints it a little more. What a label lies over doesn't show through, and it doesn't stand out as a patch. */
function groundIn(frames: number): string {
	const tints = Array.from({ length: frames }, () => 'linear-gradient(var(--color-frame-fill), var(--color-frame-fill))');
	return [...tints, 'var(--color-canvas)'].join(', ');
}

const PartLabel = React.memo<{ item: TScenePlacement; name: TPartName | null; under: TPartUnder | null }>(
	(props) => {
		const { item, under } = props;
		const { placement, shape } = item;
		const cx = useCanvasCx();
		// What another zoom hides fades where it stood, and comes back there
		const lastName = React.useRef(props.name);
		lastName.current = props.name ?? lastName.current;
		const isFading = props.name == null;
		const name = lastName.current;
		const ref = useLabel(`placement:${item.id}`, placement.x, placement.y, null, 0);
		const zoom = useFeatureState(cx.$zoom);
		const hover = useFeatureState(cx.$hover);
		const box = cx.scene != null ? boxOfPlacement(cx.scene, item) : null;
		const isHovered = (hover?.kind === 'port' && hover.placementId === item.id) || (hover?.kind === 'placement' && hover.id === item.id);
		// At rest a part says its name, and its price when it's among the few being looked at
		const selection = useFeatureState(cx.$selection);
		const [only] = selection;
		const isOnlySelected = selection.length === 1 && only?.kind === 'placement' && only.id === item.id;
		const showsPrice = isHovered || (selection.length <= MOST_SPOKEN && selection.some((ref) => ref.kind === 'placement' && ref.id === item.id));
		// Rings stepped out above the part take its name's place, so the name stands above them
		const isLifted = (isHovered || isOnlySelected) && name != null && name.dy < 0 && portLayout(shape, placement.rotation, zoom).isStepped;
		// Selected, its ports say their names, and the part's own name makes way for them
		const away = isOnlySelected && name != null && cx.scene != null && box != null ? nameAwayFromPorts(cx.scene, item, box, name, zoom) : { x: 0, y: 0 };

		return (
			<div className="absolute top-0 left-0" ref={ref}>
				{name != null ? (
					<div
						aria-hidden={isFading}
						className={cn('text-ui absolute top-0 left-0 flex transition-opacity [transition-duration:var(--duration-fast)] starting:opacity-0', name.place.slide === 0 && (name.place.side === 'top' || name.place.side === 'bottom') ? 'justify-center' : name.width > (box?.width ?? 0) * zoom ? 'justify-center' : 'justify-start', isFading && 'pointer-events-none opacity-0')}
						style={{ transform: `translate(${name.dx + away.x}px, ${name.dy + away.y - (isLifted && away.y === 0 ? 20 : 0)}px)`, width: name.width }}
					>
						<div
							className={cn('text-ink w-fit max-w-full rounded-[3px] px-1 font-medium', name.lines === 2 ? 'line-clamp-2 text-center' : 'truncate')}
							data-label-of={isFading ? undefined : `part:${item.id}`}
							data-label-place={isFading ? undefined : `${name.place.side} ${String(name.place.slide)} ${String(name.place.out)}`}
							data-testid={isFading ? undefined : name.isTiny ? 'tiny-part-name' : 'part-name'}
							style={name.isOverLine ? { background: groundIn(name.frames) } : undefined}
						>
							{name.text}
						</div>
					</div>
				) : null}
				{under != null && (under.isSizeUnknown || showsPrice) ? (
					<div className="mono-tabular text-micro text-ink-3 absolute top-0 left-0 flex gap-2 whitespace-nowrap" data-testid="part-under" style={{ transform: `translate(${under.dx}px, ${under.dy}px)` }}>
						{under.price != null && showsPrice ? <span>{under.price}</span> : null}
						{under.isSizeUnknown ? <span>size unknown</span> : null}
					</div>
				) : null}
			</div>
		);
	},
	(previous, next) => previous.item.placement === next.item.placement && previous.item.definition === next.item.definition && (previous.name == null) === (next.name == null) && previous.name?.dx === next.name?.dx && previous.name?.dy === next.name?.dy && previous.name?.width === next.name?.width && previous.name?.lines === next.name?.lines && previous.name?.isOverLine === next.name?.isOverLine && previous.name?.frames === next.name?.frames && previous.name?.text === next.name?.text && previous.under?.dx === next.under?.dx && previous.under?.dy === next.under?.dy && previous.under?.price === next.under?.price && previous.under?.isSizeUnknown === next.under?.isSizeUnknown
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
						className={cn('bg-frame-tag text-ink pointer-events-auto cursor-default truncate rounded-xs px-1.5 font-semibold', tag?.isLarge === true ? 'text-title h-6 leading-6' : 'text-ui h-5 leading-5')}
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

/**
 * A note reads at the zoom a person works at. Its words shrink with the canvas until they'd be too small to read and stay that
 * size, and where they'd cover parts it's a small mark with its first words, or the mark alone far out, so many notes never bury
 * a project. Pointing at a mark or selecting it opens the note.
 */
const NoteLabel = React.memo<{ id: string; note: TCore.Note }>((props) => {
	const { id, note } = props;
	const cx = useCanvasCx();
	const editing = useFeatureState(cx.$editing);
	const scene = useFeatureState(cx.$scene);
	useFeatureState(cx.$zoom);
	const selection = useFeatureState(cx.$selection);
	// Selecting many selects them and opens nothing, as what's opened would lie over the work
	const isOnlySelected = selection.length === 1 && selection[0]?.kind === 'note' && selection[0].id === id;
	const [isHovered, setIsHovered] = React.useState(false);
	React.useEffect(
		() =>
			cx.$hover.listen(({ value }) => {
				setIsHovered(value?.kind === 'note' && value.id === id);
			}),
		[cx, id]
	);
	const isEditing = editing?.kind === 'note' && editing.id === id;
	const form = scene != null ? noteForm(scene, note) : 'full';
	const ref = useLabel(`note:${id}`, note.x, note.y, null, 0, form === 'full' && !isEditing);
	if (form === 'none' && !isEditing && !isOnlySelected) {
		return <div className="hidden" ref={ref} />;
	}
	const isOpen = form !== 'full' && (isHovered || isOnlySelected);

	return (
		<div className={cn('text-ui text-ink absolute top-0 left-0 origin-top-left', isOpen && 'z-30', !isEditing && form !== 'full' ? '' : 'px-1.5 py-1')} data-note-form={form} data-testid="note" ref={ref}>
			{isEditing ? (
				<InlineEditor className="w-56" initial={note.text} isMultiline keepsOnEscape testId="note-input" />
			) : form === 'full' ? (
				<div className="w-max max-w-80 whitespace-pre-wrap">{note.text}</div>
			) : (
				<>
					<div className="text-ink-2 canvas-part-name flex h-5 items-center gap-1.5 rounded-[3px] pr-1 whitespace-nowrap" data-testid="note-mark">
						<NoteGlyph />
						{form === 'excerpt' && scene != null ? <span className="text-label">{noteWords(scene, note)}</span> : null}
					</div>
					{isOpen ? (
						<div className="bg-control shadow-popover canvas-pop absolute top-5 left-0 w-max max-w-80 rounded-md px-2 py-1.5 whitespace-pre-wrap" data-testid="note-open">
							{note.text}
						</div>
					) : null}
				</>
			)}
		</div>
	);
});

/** What says "there's a note here" in the place of its words */
const NoteGlyph: React.FC = () => (
	<svg aria-hidden className="shrink-0" height={14} viewBox="0 0 14 14" width={14}>
		<path d="M2.5 1.5H11.5A1 1 0 0 1 12.5 2.5V8L8.5 12.5H2.5A1 1 0 0 1 1.5 11.5V2.5A1 1 0 0 1 2.5 1.5Z" fill="var(--color-control)" stroke="currentColor" strokeLinejoin="round" />
		<path d="M4 5H10M4 7.5H8" stroke="currentColor" strokeLinecap="round" />
	</svg>
);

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

	// By the canvas's edge it opens to the left, rather than running under what stands beside the canvas
	const keepInView = (field: HTMLElement | null): void => {
		const stage = cx.dom.stage?.getBoundingClientRect();
		if (field != null && stage != null) {
			field.style.marginLeft = '';
			const over = field.getBoundingClientRect().right + 8 - stage.right;
			if (over > 0) {
				field.style.marginLeft = `${String(-over)}px`;
			}
		}
	};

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
		},
		ref: keepInView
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
const Pins: React.FC<{ layout: TBoardLayout }> = (props) => {
	const { layout } = props;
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
	// A question isn't a problem, so its rings show on the canvas only once someone has asked what's waiting
	const isRestAsked = useFeatureState(cx.shell.$isChecksRestAsked);
	const asksQuestions = areChecksOpen && isRestAsked;
	const marks = React.useMemo(() => {
		if (scene == null) {
			return [];
		}
		// Whatever's looked at keeps its own mark. A whole board selected isn't being looked at piece by piece.
		const standAlone = new Set(selected.size <= MOST_SPOKEN ? selected : []);
		if (hoverKey != null) {
			standAlone.add(hoverKey);
		}
		const shown = things.filter((thing) => thing.worst !== 'not-verified' || asksQuestions || standAlone.has(thing.key));
		// Marks come last and keep off the text, so a check appearing never moves a name
		const text = textBoxesOf(scene, zoom, layout).map((box) => ({ x: box.x / zoom, y: box.y / zoom, width: box.width / zoom, height: box.height / zoom }));
		const sizes = layout.sizes.map((size) => ({ x: (size.x - size.width / 2) / zoom, y: (size.y - 7) / zoom, width: size.width / zoom, height: 14 / zoom }));
		return pinMarks(scene, shown, zoom, standAlone, [...text, ...sizes]);
	}, [scene, things, zoom, asksQuestions, selected, hoverKey, layout]);
	if (scene == null || analysis == null || (gesture != null && gesture !== 'pan' && gesture !== 'marquee')) {
		return null;
	}
	const openKey = openPanel?.kind === 'checks' ? openPanel.instanceKey : null;
	const spoken = whoSpeaks(marks, openKey, selected, zoom, cx.visibleWorldBox(), scene.placements.map((item) => boxOfPlacement(scene, item)));

	return (
		<>
			{marks.map((mark) => {
				const [only] = mark.things;
				return mark.things.length === 1 && only != null ? (
					<Pin
						isAmongOpen={only.findings.some((one) => one.instanceKey === openKey)}
						key={mark.key}
						mark={mark}
						spoken={spoken.get(mark.key) ?? null}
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

/** A mark's words when they're out without a hover: the finding, and how many places it's on */
interface TSpoken {
	finding: TCore.Finding;
	places: number;
	isOpen: boolean;
}

/** How many things selected at once still say what's on them */
const MOST_SPOKEN = 3;
/** Roughly how far a mark's words reach, in pixels */
const WORDS_PIXELS = 240;
const WORDS_HEIGHT = 24;

/**
 * Which marks say their words. A finding says itself once, however many things it's on: on the first of them in view, with how
 * many places it covers, and the other marks stay marks. Two different findings don't say themselves on top of each other. With
 * many things selected, words would hide what's selected, so only an open check speaks.
 */
function whoSpeaks(marks: TPinMark[], openKey: string | null, selected: ReadonlySet<string>, zoom: number, view: TBox, parts: TBox[]): Map<string, TSpoken> {
	const candidates: { mark: TPinMark; finding: TCore.Finding; isOpen: boolean }[] = [];
	for (const mark of marks) {
		const [thing] = mark.things;
		if (mark.things.length !== 1 || thing == null) {
			continue;
		}
		const open = thing.findings.find((one) => one.instanceKey === openKey);
		const found = selected.size <= MOST_SPOKEN && selected.has(thing.key) ? thing.findings.find((one) => one.severity !== 'not-verified') : undefined;
		const finding = open ?? found;
		if (finding != null) {
			candidates.push({ mark, finding, isOpen: open != null });
		}
	}
	const isInView = (mark: TPinMark): boolean => mark.x >= view.x && mark.x <= view.x + view.width && mark.y >= view.y && mark.y <= view.y + view.height;
	const spoken = new Map<string, TSpoken>();
	const titles = new Set<string>();
	const placed: TBox[] = [];
	const wordsAt = (mark: TPinMark): TBox => ({ x: mark.x * zoom, y: mark.y * zoom - WORDS_HEIGHT / 2, width: WORDS_PIXELS, height: WORDS_HEIGHT });
	// Words go where they cover the least of the drawing
	const covered = (mark: TPinMark): number => {
		const box = wordsAt(mark);
		return parts.filter((part) => boxesTouch({ x: part.x * zoom, y: part.y * zoom, width: part.width * zoom, height: part.height * zoom }, box)).length;
	};
	const inOrder = candidates.map((one) => ({ ...one, covers: covered(one.mark) })).sort((a, b) => Number(isInView(b.mark)) - Number(isInView(a.mark)) || a.covers - b.covers || a.mark.y - b.mark.y || a.mark.x - b.mark.x);
	for (const { mark, finding, isOpen } of inOrder) {
		const box = wordsAt(mark);
		if (titles.has(finding.title) || placed.some((other) => boxesTouch(other, box))) {
			continue;
		}
		titles.add(finding.title);
		placed.push(box);
		spoken.set(mark.key, { finding, isOpen, places: candidates.filter((one) => one.finding.title === finding.title).length });
	}
	return spoken;
}

const Pin = React.memo<TPinProps>((props) => {
	const { mark, thing, spoken, isAmongOpen } = props;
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
	const isPill = isHovered || spoken != null;
	const said = spoken?.finding ?? first;
	const words = spoken != null || found > 0 || thing.findings.length === 1 ? said.title : `${String(thing.findings.length)} checks couldn't run here`;
	const more = spoken != null && spoken.places > 1 ? 0 : found > 0 ? found - 1 : 0;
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
					cx.focusFindingOn(said, thing.ref);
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
					// What the mark covers isn't what a press here would take, so it doesn't stay lit as if it were
					cx.$hover.set(null);
				}}
				onPointerLeave={() => {
					setIsHovered(false);
				}}
				type="button"
			>
				{isPill ? (
					<span
						className={cn('bg-control text-ink shadow-float text-label canvas-pop absolute top-[-1px] flex h-[22px] max-w-72 items-center gap-1.5 rounded-full pr-2 pl-[6px] font-medium', isFlipped ? 'right-0' : 'left-0', spoken?.isOpen === true && 'outline-accent-strong pointer-events-none outline-2')}
						data-testid="check-pin-words"
						ref={pillRef}
					>
						<SeverityMark severity={said.severity} />
						<span className="truncate">{words}</span>
						{spoken != null && spoken.places > 1 ? <span className="text-ink-2 mono-tabular text-micro shrink-0">{spoken.places} places</span> : null}
						{more > 0 ? <span className="text-ink-2 mono-tabular text-micro">+{more}</span> : null}
					</span>
				) : (
					<span className="grid size-5 place-items-center">
						<RestingMark
							isOpen={isAmongOpen}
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
	/** What this mark says at rest, when it's the one to say it */
	spoken: TSpoken | null;
	/** One of the places an open check covers */
	isAmongOpen: boolean;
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
					<RestingMark isFar={zoom < FAR_MARK_ZOOM} severity={mark.worst} size={markSize(zoom)} />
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

/**
 * A mark at rest. A hairline of canvas around it keeps it apart from the line it sits on. Across a whole board what's read is the
 * names and frames, so a mark stays findable without the hairline's extra size, and a warning steps well back from an error.
 */
const RestingMark: React.FC<{ severity: TCore.Severity; isQuiet?: boolean; isOpen?: boolean; isFar?: boolean; size?: number }> = (props) => {
	const { severity, isQuiet = false, isOpen = false, isFar = false, size = 9 } = props;
	const ring = isOpen ? 'ring-1 ring-accent-strong' : isFar ? '' : 'ring-1 ring-canvas';
	if (severity === 'error') {
		return <span className={cn('bg-error rounded-full', ring, isQuiet && !isOpen && 'opacity-40')} style={{ width: size, height: size }} />;
	}
	if (severity === 'warning') {
		const side = isFar ? size - 1 : size;
		return <span className={cn('bg-warning rounded-[2px]', ring, isQuiet && !isOpen ? 'opacity-40' : isFar && !isOpen && 'opacity-60')} style={{ width: side, height: side }} />;
	}
	return <span className="bg-canvas border-not-verified rounded-full border border-dashed" style={{ width: size, height: size }} />;
};

/** Below this zoom several marks together are one mark, with no count to read */
const CLUSTER_COUNT_ZOOM = 0.4;
/** Below this zoom a board is read like a map */
const FAR_MARK_ZOOM = 0.35;

/** Marks grow with attention: small over a whole project, full size when working close */
function markSize(zoom: number): number {
	return zoom < 0.2 ? 4 : zoom < 0.4 ? 5 : zoom < 0.7 ? 8 : 9;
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
						className="mono-tabular text-micro text-ink-2 absolute top-0 left-0 rounded-[3px] px-1 leading-[13px] whitespace-pre"
							data-label-of={`run:${size.id}`}
						data-testid="run-size"
						key={size.id}
						style={{ background: groundIn(size.frames), transform: `translate(${size.x}px, ${size.y}px) translate(-50%, -50%)` }}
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

/** How far back along the line from where it was let go of the chip starts, on screen, so it covers neither the port nor the part */
const CHIP_BACK_PIXELS = 28;
/** How much room a chip keeps around it, past a ring on a part's edge */
const CHIP_ROOM = 7;

/**
 * Material is decided on the connection. A connection with none selected has this beside it, at the point it was let go of if
 * it's just been drawn: its length, then what fits best, first what meets the suggestion. It can be ignored, and goes
 * with the selection. It never picks a size itself.
 */
const MaterialChip: React.FC<{ layout: TBoardLayout }> = (props) => {
	const { layout } = props;
	const cx = useCanvasCx();
	const selection = useFeatureState(cx.$selection);
	const scene = useFeatureState(cx.$scene);
	const zoom = useFeatureState(cx.$zoom);
	const gesture = useFeatureState(cx.$gesture);
	const project = cx.project;
	const analysis = useFeatureState(project.$analysis);
	const packs = useFeatureState(project.$catalog);
	const drop = useFeatureState(cx.$wireDrop);
	const held = useFeatureState(cx.$heldMaterial);
	const [isChoosing, setIsChoosing] = React.useState(false);
	const chooseRef = React.useRef<HTMLButtonElement>(null);
	const chipRef = React.useRef<HTMLDivElement>(null);
	const [only] = selection;
	const run = only?.kind === 'run' && selection.length === 1 ? scene?.runById.get(only.id) : null;

	React.useLayoutEffect(() => {
		const element = chipRef.current;
		const stage = cx.dom.stage?.getBoundingClientRect();
		if (element == null || stage == null) {
			return;
		}
		element.style.translate = '';
		const box = element.getBoundingClientRect();
		const { x: cameraX, y: cameraY } = cx.$camera.value;
		const left = box.left - stage.left - cameraX;
		const top = box.top - stage.top - cameraY;
		// The chip is about what's under it, so it looks for a spot beside the line that covers no part, port or word
		const across = box.height + 24;
		const tries = [[0, 0], [0, across], [-60, 0], [60, 0], [-60, across], [60, across], [0, -30], [-120, 0], [120, 0], [0, across + 30]] as const;
		const isClear = ([x, y]: readonly [number, number]): boolean => {
			const spot = { x: left + x - CHIP_ROOM, y: top + y - CHIP_ROOM, width: box.width + CHIP_ROOM * 2, height: box.height + CHIP_ROOM * 2 };
			return !layout.parts.hits(spot) && !layout.taken.hits(spot);
		};
		const [nudgeX, nudgeY] = tries.find(isClear) ?? [0, 0];
		const shifted = { left: box.left + nudgeX, right: box.right + nudgeX, top: box.top + nudgeY, bottom: box.bottom + nudgeY };
		const dx = nudgeX + (shifted.right > stage.right - 8 ? stage.right - 8 - shifted.right : shifted.left < stage.left + 8 ? stage.left + 8 - shifted.left : 0);
		const dy = nudgeY + (shifted.bottom > stage.bottom - 8 ? stage.bottom - 8 - shifted.bottom : shifted.top < stage.top + 8 ? stage.top + 8 - shifted.top : 0);
		if (dx !== 0 || dy !== 0) {
			element.style.translate = `${String(dx)}px ${String(dy)}px`;
		}
	});

	if (run == null || scene == null || run.run.materialId != null || gesture != null || held !== undefined) {
		return null;
	}
	const fit = fitOfConnections(scene.project, analysis, [run.id]);
	// A size a different fuse would make far less isn't one to press first
	const isBetterElsewhere = analysis?.suggestions.some((suggestion) => suggestion.runId === run.id && suggestion.hasBetterWay) === true;
	const choices = materialChoices(scene.project, packs, fit);
	const offers = materialOffers(choices, fit);
	const length = routeLength(run.drawn);
	const back = CHIP_BACK_PIXELS / zoom;
	const start = run.drawn[0];
	const isDropAtStart = drop?.runId === run.id && start != null && Math.hypot(drop.point.x - start.x, drop.point.y - start.y) < 1;
	const fromEnd = isDropAtStart ? Math.min(back, length / 2) : Math.max(length - back, length / 2);
	const spot = pointAlong(run.drawn, fromEnd);
	// It reaches back along the way the line came, away from the port it landed on
	const landed = isDropAtStart ? run.drawn[0] : run.drawn.at(-1);
	const reach = landed == null || Math.abs(landed.x - spot.x) < 1 ? '-50%' : landed.x > spot.x ? '-100%' : '0%';
	const stopPress = (event: React.PointerEvent): void => {
		event.stopPropagation();
	};

	return (
		<div
			className="bg-control shadow-float canvas-pop pointer-events-auto absolute top-0 left-0 flex h-[26px] items-center gap-0.5 rounded-lg pr-0.5 pl-2 whitespace-nowrap"
			data-testid="material-chip"
			onPointerDown={(event) => {
				if (!cx.isPortAt(event.clientX, event.clientY)) {
					event.stopPropagation();
				}
			}}
			onPointerMove={stopPress}
			onPointerUp={stopPress}
			ref={chipRef}
			style={{ transform: `translate(${String(spot.x * zoom)}px, ${String(spot.y * zoom - 12)}px) translate(${reach}, -100%)` }}
		>
			<span className="mono-tabular text-micro text-ink-2 mr-1" data-testid="material-chip-length">
				{runLengthText(run)}
			</span>
			{offers.map((offer, index) => (
				<button
					className={cn('text-label flex h-[22px] items-center rounded-md px-1.5 font-medium', index === 0 && fit.suggested != null && !isBetterElsewhere ? 'bg-accent text-on-accent' : 'text-ink hover:bg-hover active:bg-press')}
					data-testid="material-offer"
					key={offer.id}
					onClick={() => {
						chooseMaterial(project, packs, [run.id], offer.id);
					}}
					title={offer.label}
					type="button"
				>
					{shortMaterialName(offer.label)}
				</button>
			))}
			<button
				className="text-label text-ink-2 hover:bg-hover hover:text-ink active:bg-press flex h-[22px] items-center rounded-md px-1.5"
				data-testid="material-more"
				onClick={() => {
					setIsChoosing(!isChoosing);
				}}
				ref={chooseRef}
				title="Choose what it's made of (M)"
				type="button"
			>
				{offers.length > 0 ? 'More' : 'Choose'}
			</button>
			{isChoosing ? (
				<MaterialMenu
					align="start"
					anchorRef={chooseRef}
					onClose={() => {
						setIsChoosing(false);
					}}
					runIds={[run.id]}
				/>
			) : null}
		</div>
	);
};

// MARK: - Port names

/** Further out there's no room for the names of a part's ports */
const PORT_NAMES_FROM_ZOOM = 0.2;
const PORT_NAME_GAP = 4;
const PORT_NAME_ROW = 13;

interface TPortName {
	key: string;
	name: string;
	side: TSide;
	/** The ring, in pixels */
	x: number;
	y: number;
	/** Standing past another name, so a hairline ties it to its ring */
	isFarOut: boolean;
	out: number;
	/** The box it takes, in pixels */
	box: TBox;
}

/** Where the names of a part's ports stand: on the outward side of each ring, in a further row where they'd run into each other. A sign is on the ring already. */
function portNamesOf(scene: TScene, item: TScenePlacement, zoom: number): TPortName[] {
	const lanesOf: Record<TSide, { end: number; reach: number }[]> = { top: [], bottom: [], left: [], right: [] };
	return portRings(scene, item)
		.map((ring) => ({ ring, name: item.ports.get(ring.ref.portId)?.port.name ?? '' }))
		.filter(({ name }) => !/^[+\-−]$/.test(name) && name !== '')
		.sort((a, b) => (a.ring.side === 'left' || a.ring.side === 'right' ? a.ring.y - b.ring.y : a.ring.x - b.ring.x))
		.map(({ ring, name }) => {
			const width = measureText(name, 'size') + 6;
			const x = ring.x * zoom;
			const y = ring.y * zoom;
			const isAcross = ring.side === 'top' || ring.side === 'bottom';
			const along = isAcross ? x : y;
			const size = isAcross ? width : PORT_NAME_ROW;
			const lanes = lanesOf[ring.side];
			// The first row it fits in along this side
			let lane = lanes.findIndex((one) => along - size / 2 >= one.end + PORT_NAME_GAP);
			lane = lane < 0 ? lanes.length : lane;
			const reach = isAcross ? PORT_NAME_ROW : width;
			lanes[lane] = { end: along + size / 2, reach: Math.max(lanes[lane]?.reach ?? 0, reach) };
			const out = 8 + lanes.slice(0, lane).reduce((total, one) => total + one.reach, 0);
			const box = {
				top: { x: x - width / 2, y: y - out - PORT_NAME_ROW, width, height: PORT_NAME_ROW },
				bottom: { x: x - width / 2, y: y + out, width, height: PORT_NAME_ROW },
				left: { x: x - out - width, y: y - PORT_NAME_ROW / 2, width, height: PORT_NAME_ROW },
				right: { x: x + out, y: y - PORT_NAME_ROW / 2, width, height: PORT_NAME_ROW }
			}[ring.side];
			return { key: ring.ref.portId, name, side: ring.side, x, y, isFarOut: lane > 0, out, box };
		});
}

/** How far a selected part's name has to step away, along the side it stands on, to clear its ports' names */
function nameAwayFromPorts(scene: TScene, item: TScenePlacement, part: TBox, name: TPartName, zoom: number): TPoint {
	if (zoom < PORT_NAMES_FROM_ZOOM) {
		return { x: 0, y: 0 };
	}
	const spot = { x: part.x * zoom + name.dx, y: part.y * zoom + name.dy, width: name.width, height: NAME_LINE * name.lines };
	const onSide = portNamesOf(scene, item, zoom).filter((one) => one.side === name.place.side).map((one) => one.box);
	if (!onSide.some((box) => boxesTouch(box, spot))) {
		return { x: 0, y: 0 };
	}
	const hit = onSide;
	switch (name.place.side) {
		case 'top':
			return { x: 0, y: Math.min(...hit.map((box) => box.y)) - spot.y - spot.height - 2 };
		case 'bottom':
			return { x: 0, y: Math.max(...hit.map((box) => box.y + box.height)) - spot.y + 2 };
		case 'right':
			return { x: Math.max(...hit.map((box) => box.x + box.width)) - spot.x + 2, y: 0 };
		case 'left':
			return { x: Math.min(...hit.map((box) => box.x)) - spot.x - spot.width - 2, y: 0 };
	}
}

/**
 * What's selected says its ports by name, so which one is which doesn't take a hover or a guess. A name standing past another has
 * a hairline back to its ring, so it's never left floating.
 */
const SelectedPortNames: React.FC = () => {
	const cx = useCanvasCx();
	const selection = useFeatureState(cx.$selection);
	const scene = useFeatureState(cx.$scene);
	const zoom = useFeatureState(cx.$zoom);
	const gesture = useFeatureState(cx.$gesture);
	const hover = useFeatureState(cx.$hover);
	const [only] = selection;
	const item = only?.kind === 'placement' && selection.length === 1 ? scene?.placementById.get(only.id) : null;
	if (item == null || scene == null || gesture != null || zoom < PORT_NAMES_FROM_ZOOM) {
		return null;
	}
	const names = portNamesOf(scene, item, zoom).filter((one) => !(hover?.kind === 'port' && hover.placementId === item.id && hover.portId === one.key));

	return (
		<>
			{names.filter((one) => one.isFarOut).map((one) => {
				const isAcross = one.side === 'top' || one.side === 'bottom';
				const left = isAcross ? one.x : one.side === 'left' ? one.x - one.out : one.x + 6;
				const top = isAcross ? (one.side === 'top' ? one.y - one.out : one.y + 6) : one.y;
				return <div className="bg-ink-3 pointer-events-none absolute top-0 left-0 opacity-60" data-testid="port-name-leader" key={`${one.key}-leader`} style={{ transform: `translate(${String(left)}px, ${String(top)}px)`, width: isAcross ? 1 : one.out - 6, height: isAcross ? one.out - 6 : 1 }} />;
			})}
			{names.map((one) => (
				<div className="text-micro text-ink-2 bg-canvas/85 pointer-events-none absolute top-0 left-0 rounded-xs px-0.5 whitespace-nowrap" data-testid="port-name" key={one.key} style={{ transform: `translate(${String(one.box.x)}px, ${String(one.box.y)}px)` }}>
					{one.name}
				</div>
			))}
		</>
	);
};

// MARK: - Hover tip

/**
 * One small tip at a time: a port's name, or a connection's material and length. A port's tip stands on the outward side of
 * its ring, beyond the part, so it covers no other port and not the part's name.
 */
const HoverTip: React.FC<{ layout: TBoardLayout }> = (props) => {
	const { layout } = props;
	const cx = useCanvasCx();
	const hover = useFeatureState(cx.$hover);
	const zoom = useFeatureState(cx.$zoom);
	const gesture = useFeatureState(cx.$gesture);
	const connect = useFeatureState(cx.$connect);
	const refusal = useFeatureState(cx.$refusal);
	const scene = cx.scene;
	// One thing says itself at a time, and why a connection was refused is what matters then
	if (scene == null || gesture != null || connect != null || hover == null || refusal != null) {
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
		const onPort = connectionsOnPort(scene, { placementId: hover.placementId, portId: hover.portId });
		const x = ring.x * zoom;
		const y = ring.y * zoom;
		// Past the part's name when that's on the same side, wherever it stands
		const name = layout.names.get(hover.placementId);
		const above = name != null && name.place.side === 'top' ? box.y * zoom + name.dy - 2 : box.y * zoom - 4;
		const below = name != null && name.place.side === 'bottom' ? box.y * zoom + name.dy + name.lines * NAME_LINE + 2 : (box.y + box.height) * zoom + 4;
		const placement = {
			top: `translate(${x}px, ${Math.min(y - 10, above)}px) translate(-50%, -100%)`,
			bottom: `translate(${x}px, ${Math.max(y + 10, below)}px) translateX(-50%)`,
			left: `translate(${Math.min(x - 10, box.x * zoom - 4)}px, ${y}px) translate(-100%, -50%)`,
			right: `translate(${Math.max(x + 10, (box.x + box.width) * zoom + 4)}px, ${y}px) translateY(-50%)`
		}[ring.side];
		return (
			<TipInCanvas className="flex gap-1.5" placement={placement}>
				<span>{shapePort.port.name}</span>
				{kind !== shapePort.port.name ? <span className="opacity-70">{kind}</span> : null}
				{onPort > 0 ? <span className="opacity-70" data-testid="port-tip-count">{onPort === 1 ? '1 connection' : `${String(onPort)} connections`}, takes more</span> : null}
			</TipInCanvas>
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
		const name = layout.names.get(hover.id);
		// A name that has no room of its own, or that says less than all of itself, says itself on hover
		if (item != null && (name == null || name.isShortened || (item.shape.isTrueScale && Math.max(item.shape.width, item.shape.height) * zoom < DETAIL_MIN_PIXELS))) {
			const box = pressBox(boxOfPlacement(scene, item), zoom);
			text = item.placement.label ?? item.definition.name;
			// Over the name it says in full, in its place, rather than just off it
			if (name != null) {
				const part = boxOfPlacement(scene, item);
				return <TipInCanvas placement={`translate(${String(part.x * zoom + name.dx + name.width / 2)}px, ${String(part.y * zoom + name.dy)}px) translateX(-50%)`}>{text}</TipInCanvas>;
			}
			point = { x: box.x + box.width / 2, y: box.y };
		}
	}
	if (text == null || point == null) {
		return null;
	}

	return (
		<TipInCanvas placement={`translate(${point.x * zoom}px, ${point.y * zoom - 26}px) translateX(-50%)`}>{text}</TipInCanvas>
	);
};

/** A tip, moved just far enough to stay whole inside the canvas */
const TipInCanvas: React.FC<{ placement: string; className?: string; children: React.ReactNode }> = (props) => {
	const { placement, className, children } = props;
	const cx = useCanvasCx();
	const ref = React.useRef<HTMLDivElement>(null);
	React.useLayoutEffect(() => {
		const element = ref.current;
		const stage = cx.dom.stage?.getBoundingClientRect();
		if (element == null || stage == null) {
			return;
		}
		element.style.translate = '';
		const box = element.getBoundingClientRect();
		const dx = box.right > stage.right - 6 ? stage.right - 6 - box.right : box.left < stage.left + 24 ? stage.left + 24 - box.left : 0;
		const dy = box.bottom > stage.bottom - 6 ? stage.bottom - 6 - box.bottom : box.top < stage.top + 24 ? stage.top + 24 - box.top : 0;
		if (dx !== 0 || dy !== 0) {
			element.style.translate = `${dx}px ${dy}px`;
		}
	});

	return (
		<div className={cn('bg-ink text-on-ink text-label canvas-tip absolute top-0 left-0 z-10 rounded-sm px-1.5 py-0.5 whitespace-pre', className)} data-testid="hover-tip" ref={ref} style={{ transform: placement }}>
			{children}
		</div>
	);
};

/** A frame's size as it's dragged, under its foot */
const ResizeBadge: React.FC = () => {
	const cx = useCanvasCx();
	const resizing = useFeatureState(cx.$frameResize);
	const zoom = useFeatureState(cx.$zoom);
	if (resizing == null) {
		return null;
	}
	const { box } = resizing;

	return (
		<div
			className="bg-ink text-on-ink text-label mono-tabular absolute top-0 left-0 z-20 rounded-sm px-1.5 py-0.5 whitespace-nowrap"
			data-testid="size-badge"
			style={{ transform: `translate(${(box.x + box.width / 2) * zoom}px, ${(box.y + box.height) * zoom + 8}px) translate(-50%, 0)` }}
		>
			{`${formatNumber(box.width)} × ${formatNumber(box.height)} mm`}
		</div>
	);
};

/** Why this can't connect, right where the pointer is */
const Refusal: React.FC = () => {
	const cx = useCanvasCx();
	const refusal = useFeatureState(cx.$refusal);
	const zoom = useFeatureState(cx.$zoom);
	const lineRef = React.useRef<HTMLDivElement>(null);

	// It moves just far enough to stay whole inside the canvas
	React.useLayoutEffect(() => {
		const element = lineRef.current;
		const stage = cx.dom.stage?.getBoundingClientRect();
		if (element == null || stage == null) {
			return;
		}
		element.style.translate = '';
		const box = element.getBoundingClientRect();
		// Past the ruler on the left, which would cut its first letters off
		const dx = box.right > stage.right - 8 ? stage.right - 8 - box.right : box.left < stage.left + 26 ? stage.left + 26 - box.left : 0;
		element.style.translate = dx !== 0 ? `${String(dx)}px 0` : '';
	});

	if (refusal == null) {
		return null;
	}
	const isNearTop = refusal.y * zoom + cx.$camera.value.y < 56;

	return (
		<div
			className="bg-ink text-on-ink text-label absolute top-0 left-0 z-20 rounded-sm px-2 py-1 whitespace-nowrap"
			data-testid="refusal"
			ref={lineRef}
			role="status"
			style={{ transform: `translate(${refusal.x * zoom}px, ${refusal.y * zoom + (isNearTop ? 24 : -16)}px) translate(-50%, ${isNearTop ? '0' : '-100%'})` }}
		>
			{refusal.text}
		</div>
	);
};
