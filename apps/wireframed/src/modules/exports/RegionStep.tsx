import React from 'react';
import { Button, Field, inputClass } from '@/components/ui';
import { fileBaseName } from '@/modules/diagram/export';
import type { DiagramDoc, Point, Rect, TitleBlock, TitleBlockPosition } from '@/modules/diagram';
import { buildDiagramScene, drawingBounds, svgDataUrl } from './drawing';
import { clampZoom, defaultFrame, fitView, reshapeFrame, resizeFrame, zoomAbout, type FrameHandle, type View } from './frame';
import { ExportCancelled, type RasterProgress } from './paint';
import { hasSheets, largestPrintableSheet, longEdgePixels, orientedSize, PAPER_SHAPES, QUALITIES, shapeAspect, sheetsOfShape, type Orientation } from './paper';
import { drawnWidthMm, estimatedSize, PDF_MARGIN_MM, rasterPlan, type RasterFormat } from './raster';
import { currentDrawingView, isVectorFormat, runExport, type DrawingFormat, type ExportRequest } from './render';
import { chooseSaveTarget, FILE_KINDS } from './save';
import { LAYERS } from './scene';
import { sceneItemsSvg, sceneToSvg } from './svg-writer';
import {
	clampHeightFraction,
	clampTextScale,
	clampWidthFraction,
	DEFAULT_HEIGHT_FRACTION,
	DEFAULT_POSITION,
	DEFAULT_WATERMARK_OPACITY,
	DEFAULT_WIDTH_FRACTION,
	titleBlockBox,
	titleBlockItems,
	titleBlockShare,
	type TitleBlockCompany
} from './title-block';
import { POSITIONS } from './TitleBlockStep';

const FREEFORM = '__freeform__';
const CUSTOM = '__custom__';
const SHAPE_KEY = 'wireframe-paper-shape';
const QUALITY_KEY = 'wireframe-export-quality';
const DEFAULT_QUALITY = 'medium';
const HANDLES: FrameHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const CORNERS = new Set<FrameHandle>(['nw', 'ne', 'se', 'sw']);

function stored(key: string, fallback: string): string {
	try {
		return localStorage.getItem(key) ?? fallback;
	} catch {
		return fallback;
	}
}

function remember(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {
		// A private window can refuse this. The choice just isn't remembered.
	}
}

const HANDLE_POSITION: Record<FrameHandle, React.CSSProperties> = {
	nw: { left: 0, top: 0, cursor: 'nwse-resize' },
	n: { left: '50%', top: 0, cursor: 'ns-resize' },
	ne: { left: '100%', top: 0, cursor: 'nesw-resize' },
	e: { left: '100%', top: '50%', cursor: 'ew-resize' },
	se: { left: '100%', top: '100%', cursor: 'nwse-resize' },
	s: { left: '50%', top: '100%', cursor: 'ns-resize' },
	sw: { left: 0, top: '100%', cursor: 'nesw-resize' },
	w: { left: 0, top: '50%', cursor: 'ew-resize' }
};

type Gesture =
	| { kind: 'pan'; start: Point; from: View }
	| { kind: 'move'; start: Point; from: Rect }
	| { kind: 'resize'; handle: FrameHandle; start: Point; from: Rect }
	| { kind: 'block-height'; start: Point; from: number; onTop: boolean }
	| { kind: 'block-width'; start: Point; from: number; centred: boolean; onRight: boolean };

export function RegionStep(props: {
	doc: DiagramDoc;
	name: string;
	format: DrawingFormat;
	titleBlock: TitleBlock | null;
	company: TitleBlockCompany | null;
	onTitleBlockChange: (titleBlock: TitleBlock) => void;
	onEditTitleBlock: () => void;
	onBack: () => void;
	onDone: (summary: string) => void;
	onClose: () => void;
}) {
	const { doc, name, format, titleBlock, company, onTitleBlockChange, onEditTitleBlock, onBack, onDone, onClose } = props;
	const isVector = isVectorFormat(format);
	const usesPaperByDefault = format !== 'png';

	const [paper, setPaper] = React.useState(() => {
		const shape = stored(SHAPE_KEY, 'iso-a');
		const known = PAPER_SHAPES.some((candidate) => candidate.id === shape) ? shape : 'iso-a';
		return usesPaperByDefault ? known : FREEFORM;
	});
	const drawing = React.useMemo(() => drawingBounds(doc), [doc]);
	const [orientation, setOrientation] = React.useState<Orientation>(drawing.width >= drawing.height ? 'landscape' : 'portrait');
	const [sheetId, setSheetId] = React.useState('a3');
	const [qualityId, setQualityId] = React.useState(() => stored(QUALITY_KEY, DEFAULT_QUALITY));
	const [customRatio, setCustomRatio] = React.useState({ width: 16, height: 9 });
	const [includeGrid, setIncludeGrid] = React.useState(false);
	const [showBlock, setShowBlock] = React.useState(titleBlock !== null);
	const [includePartsList, setIncludePartsList] = React.useState(false);
	const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
	const [error, setError] = React.useState<string | null>(null);
	const [stage, setStage] = React.useState<string | null>(null);
	const [progress, setProgress] = React.useState<RasterProgress | null>(null);
	const abortRef = React.useRef<AbortController | null>(null);

	const shapeSheets = sheetsOfShape(paper);
	const sheet = shapeSheets.find((candidate) => candidate.id === sheetId) ?? shapeSheets.find((candidate) => candidate.id === 'a3') ?? shapeSheets[0] ?? null;

	const ratio = React.useMemo(() => {
		if (paper === FREEFORM) return null;
		if (paper === CUSTOM) {
			return customRatio.width > 0 && customRatio.height > 0 ? customRatio.width / customRatio.height : null;
		}
		return shapeAspect(paper, orientation);
	}, [customRatio, orientation, paper]);

	const date = React.useMemo(() => new Date(), []);
	const activeBlock = showBlock ? titleBlock : null;
	const blockInput = React.useMemo(
		() => (activeBlock ? { name, titleBlock: activeBlock, company, date } : null),
		[activeBlock, company, date, name]
	);
	const position: TitleBlockPosition = activeBlock?.position ?? DEFAULT_POSITION;
	const initialFrame = (shapeRatio: number | null): Rect =>
		defaultFrame(drawing, shapeRatio, blockInput ? titleBlockShare(blockInput, shapeRatio ?? drawing.width / drawing.height) : 0, position === 'top-center');

	const [frame, setFrame] = React.useState<Rect>(() => initialFrame(ratio));
	const [view, setView] = React.useState<View>({ x: 0, y: 0, zoom: 1 });
	const containerRef = React.useRef<HTMLDivElement>(null);
	const gestureRef = React.useRef<Gesture | null>(null);
	const latest = React.useRef({ frame, view, ratio, titleBlock });
	React.useLayoutEffect(() => {
		latest.current = { frame, view, ratio, titleBlock };
	});

	const fitToScreen = React.useCallback((box: Rect) => {
		const bounds = containerRef.current?.getBoundingClientRect();
		if (bounds) setView(fitView(box, bounds));
	}, []);

	React.useLayoutEffect(() => {
		fitToScreen(latest.current.frame);
		// Only when the step opens. After that the view is the person's.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	React.useEffect(() => {
		let isCurrent = true;
		let url: string | null = null;
		buildDiagramScene(doc, { bounds: drawing, view: currentDrawingView() })
			.then((scene) => {
				if (!isCurrent) return;
				const items = scene.items.filter((item) => item.layer !== LAYERS.background && item.layer !== LAYERS.grid);
				url = svgDataUrl(sceneToSvg({ ...scene, items }));
				setPreviewUrl(url);
			})
			.catch((cause: Error) => {
				if (isCurrent) setError(cause.message);
			});
		return () => {
			isCurrent = false;
		};
	}, [doc, drawing]);

	React.useEffect(() => {
		if (ratio === null) return;
		const current = latest.current.frame;
		if (Math.abs(current.width / current.height - ratio) < 1e-6) return;
		const next = reshapeFrame(current, ratio);
		setFrame(next);
		fitToScreen(next);
	}, [fitToScreen, ratio]);

	React.useEffect(() => {
		const element = containerRef.current;
		if (!element) return;
		const handleWheel = (event: WheelEvent) => {
			event.preventDefault();
			const bounds = element.getBoundingClientRect();
			if (event.ctrlKey || event.metaKey) {
				setView((current) => zoomAbout(current, Math.exp(-event.deltaY * 0.01), { x: event.clientX - bounds.left, y: event.clientY - bounds.top }));
			} else {
				setView((current) => ({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }));
			}
		};
		element.addEventListener('wheel', handleWheel, { passive: false });
		return () => element.removeEventListener('wheel', handleWheel);
	}, []);

	React.useEffect(() => {
		const handleMove = (event: PointerEvent) => {
			const gesture = gestureRef.current;
			if (!gesture) return;
			const { view: currentView, ratio: currentRatio, titleBlock: currentBlock, frame: currentFrame } = latest.current;
			const delta = { x: (event.clientX - gesture.start.x) / currentView.zoom, y: (event.clientY - gesture.start.y) / currentView.zoom };
			if (gesture.kind === 'pan') {
				setView({ ...gesture.from, x: gesture.from.x + event.clientX - gesture.start.x, y: gesture.from.y + event.clientY - gesture.start.y });
			} else if (gesture.kind === 'move') {
				setFrame({ ...gesture.from, x: gesture.from.x + delta.x, y: gesture.from.y + delta.y });
			} else if (gesture.kind === 'resize') {
				setFrame(resizeFrame(gesture.from, gesture.handle, delta, currentRatio));
			} else if (currentBlock && gesture.kind === 'block-height') {
				const change = (gesture.onTop ? delta.y : -delta.y) / currentFrame.height;
				onTitleBlockChange({ ...currentBlock, heightFraction: clampHeightFraction(gesture.from + change) });
			} else if (currentBlock && gesture.kind === 'block-width') {
				const reach = gesture.centred ? 2 : 1;
				const change = ((gesture.onRight ? delta.x : -delta.x) * reach) / currentFrame.width;
				onTitleBlockChange({ ...currentBlock, widthFraction: clampWidthFraction(gesture.from + change) });
			}
		};
		const handleUp = () => {
			gestureRef.current = null;
		};
		window.addEventListener('pointermove', handleMove);
		window.addEventListener('pointerup', handleUp);
		return () => {
			window.removeEventListener('pointermove', handleMove);
			window.removeEventListener('pointerup', handleUp);
		};
	}, [onTitleBlockChange]);

	const startGesture = (event: React.PointerEvent, gesture: Gesture) => {
		if (event.button !== 0) return;
		event.stopPropagation();
		event.preventDefault();
		gestureRef.current = gesture;
	};

	const choosePaper = (value: string) => {
		setPaper(value);
		if (value === FREEFORM || value === CUSTOM) return;
		remember(SHAPE_KEY, value);
		const options = sheetsOfShape(value);
		if (options.length > 0 && !options.some((candidate) => candidate.id === sheetId)) setSheetId((options[Math.min(2, options.length - 1)] as { id: string }).id);
	};

	const rasterFormat: RasterFormat | null = isVector ? null : (format as RasterFormat);
	const oriented = sheet ? orientedSize(sheet, orientation) : null;
	const quality = QUALITIES.find((candidate) => candidate.id === qualityId) ?? (QUALITIES[1] as (typeof QUALITIES)[number]);
	const plan = rasterFormat
		? rasterPlan({
				bounds: frame,
				format: rasterFormat,
				...(oriented ? { pageWidthMm: drawnWidthMm(oriented.widthMm, rasterFormat) } : { targetLongPx: longEdgePixels(quality) })
			})
		: null;
	const dpi = plan && oriented ? Math.round(plan.width / (drawnWidthMm(oriented.widthMm, rasterFormat as RasterFormat) / 25.4)) : null;
	const bestSheet = rasterFormat && hasSheets(paper) ? largestPrintableSheet(paper, rasterFormat) : null;

	const startExport = () => {
		setError(null);
		const kind = FILE_KINDS[format];
		const save = chooseSaveTarget(`${fileBaseName(name)}${kind.extension}`, kind);
		const controller = new AbortController();
		abortRef.current = controller;
		const request: ExportRequest = {
			format,
			name,
			doc,
			frame,
			sheetId: oriented && sheet ? sheet.id : null,
			orientation,
			qualityId: quality.id,
			includeGrid,
			titleBlock: activeBlock,
			company,
			includePartsList,
			date
		};
		setStage('Preparing');
		runExport(request, {
			save,
			signal: controller.signal,
			onStage: setStage,
			onProgress: (next) => {
				setStage('Rendering');
				setProgress(next);
			}
		})
			.then(({ result, summary }) => {
				onDone(result === 'cancelled' ? 'Export cancelled' : summary);
			})
			.catch((cause: Error) => {
				if (cause instanceof ExportCancelled) onDone('Export cancelled');
				else setError(cause.message);
			})
			.finally(() => {
				abortRef.current = null;
				setStage(null);
				setProgress(null);
			});
	};

	const isBusy = stage !== null;
	const screen = {
		left: frame.x * view.zoom + view.x,
		top: frame.y * view.zoom + view.y,
		width: frame.width * view.zoom,
		height: frame.height * view.zoom
	};
	const box = blockInput ? titleBlockBox(blockInput, frame) : null;
	const blockSvg = blockInput ? sceneItemsSvg(titleBlockItems(blockInput, frame)) : '';
	const gridSize = 25 * view.zoom;
	const percent = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : null;

	const setBlock = (patch: Partial<TitleBlock>) => {
		if (titleBlock) onTitleBlockChange({ ...titleBlock, ...patch });
	};

	return (
		<div className="flex h-full min-h-0 flex-col md:flex-row">
			<div
				ref={containerRef}
				data-testid="region-canvas"
				className="relative min-h-64 flex-1 cursor-grab touch-none overflow-hidden bg-neutral-500 select-none active:cursor-grabbing"
				onPointerDown={(event) => startGesture(event, { kind: 'pan', start: { x: event.clientX, y: event.clientY }, from: view })}
			>
				<div
					aria-hidden
					className="pointer-events-none absolute"
					style={{
						...screen,
						background: includeGrid ? 'hsl(210 20% 98%)' : 'white',
						...(includeGrid
							? {
									backgroundImage: `radial-gradient(circle at ${view.zoom}px ${view.zoom}px, hsl(214 20% 82%) ${view.zoom}px, transparent ${view.zoom}px)`,
									backgroundSize: `${gridSize}px ${gridSize}px`,
									backgroundPosition: `${-frame.x * view.zoom}px ${-frame.y * view.zoom}px`
								}
							: {})
					}}
				>
					{activeBlock?.logoWatermark && company?.logo ? (
						<img
							src={company.logo}
							alt=""
							className="absolute top-[8%] left-[8%] h-[84%] w-[84%] object-contain"
							style={{ opacity: activeBlock.watermarkOpacity ?? DEFAULT_WATERMARK_OPACITY }}
						/>
					) : null}
				</div>
				{previewUrl ? (
					<img
						src={previewUrl}
						alt="Your drawing"
						draggable={false}
						className="pointer-events-none absolute max-w-none"
						style={{
							left: drawing.x * view.zoom + view.x,
							top: drawing.y * view.zoom + view.y,
							width: drawing.width * view.zoom,
							height: drawing.height * view.zoom
						}}
					/>
				) : (
					<p className="absolute top-3 left-3 text-sm text-white">Loading the drawing…</p>
				)}
				<div
					role="group"
					aria-label="Export region. Drag to move it, or drag a handle to resize it."
					data-testid="region-frame"
					className="border-primary absolute cursor-move border-2"
					style={{ ...screen, boxShadow: '0 0 0 100000px rgb(0 0 0 / 0.35)' }}
					onPointerDown={(event) => startGesture(event, { kind: 'move', start: { x: event.clientX, y: event.clientY }, from: frame })}
				>
					{box ? (
						<svg
							viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}
							preserveAspectRatio="none"
							className="pointer-events-none absolute inset-0 h-full w-full"
							data-testid="title-block-preview"
							dangerouslySetInnerHTML={{ __html: blockSvg }}
						/>
					) : null}
					{box && position !== 'strip' ? (
						<>
							<button
								type="button"
								aria-label="Drag to resize title block height"
								className="bg-primary absolute h-1.5 cursor-ns-resize rounded-full"
								style={{
									left: `${(((box.x - frame.x + box.width / 2) / frame.width) * 100).toFixed(2)}%`,
									top: `${(((position === 'top-center' ? box.y + box.height : box.y) - frame.y) / frame.height) * 100}%`,
									width: 40,
									transform: 'translate(-50%, -50%)'
								}}
								onPointerDown={(event) =>
									startGesture(event, {
										kind: 'block-height',
										start: { x: event.clientX, y: event.clientY },
										from: clampHeightFraction(activeBlock?.heightFraction ?? DEFAULT_HEIGHT_FRACTION),
										onTop: position === 'top-center'
									})
								}
							/>
							<button
								type="button"
								aria-label="Drag to resize title block width"
								className="bg-primary absolute w-1.5 cursor-ew-resize rounded-full"
								style={{
									left: `${((box.x - frame.x) / frame.width) * 100}%`,
									top: `${((box.y - frame.y + box.height / 2) / frame.height) * 100}%`,
									height: 40,
									transform: 'translate(-50%, -50%)'
								}}
								onPointerDown={(event) =>
									startGesture(event, {
										kind: 'block-width',
										start: { x: event.clientX, y: event.clientY },
										from: clampWidthFraction(activeBlock?.widthFraction ?? DEFAULT_WIDTH_FRACTION),
										centred: position !== 'bottom-right',
										onRight: false
									})
								}
							/>
						</>
					) : null}
					{HANDLES.filter((handle) => ratio === null || CORNERS.has(handle)).map((handle) => (
						<button
							key={handle}
							type="button"
							aria-label={`Resize region from ${handle}`}
							data-testid={`region-handle-${handle}`}
							className="border-primary absolute h-3 w-3 rounded-sm border-2 bg-white"
							style={{ ...HANDLE_POSITION[handle], transform: 'translate(-50%, -50%)' }}
							onPointerDown={(event) => startGesture(event, { kind: 'resize', handle, start: { x: event.clientX, y: event.clientY }, from: frame })}
						/>
					))}
				</div>
				<div className="absolute bottom-3 left-3 flex gap-1" onPointerDown={(event) => event.stopPropagation()}>
					<Button aria-label="Zoom out" onClick={() => setView((current) => ({ ...zoomCentre(current, 1 / 1.25, containerRef.current) }))}>
						−
					</Button>
					<Button aria-label="Zoom in" onClick={() => setView((current) => ({ ...zoomCentre(current, 1.25, containerRef.current) }))}>
						+
					</Button>
					<Button onClick={() => fitToScreen(frame)}>Fit to screen</Button>
					<Button
						onClick={() => {
							const next = initialFrame(ratio);
							setFrame(next);
							fitToScreen(next);
						}}
					>
						Frame the whole drawing
					</Button>
				</div>
			</div>

			<aside className="border-border bg-card w-full shrink-0 space-y-3 overflow-y-auto border-l p-4 md:w-80">
				<h2 id="export-title" className="font-display text-lg font-semibold">
					Choose the region
				</h2>
				<p className="text-muted-foreground text-xs">Drag the frame over what you want on the page. Scroll or pinch to zoom, and drag outside the frame to pan.</p>

				<Field label="Paper format">
					<select aria-label="Paper format" className={inputClass} value={paper} onChange={(event) => choosePaper(event.target.value)}>
						{PAPER_SHAPES.map((shape) => (
							<option key={shape.id} value={shape.id}>
								{shape.label} ({shape.sublabel})
							</option>
						))}
						<option value={FREEFORM}>Freeform (no lock)</option>
						<option value={CUSTOM}>Custom ratio</option>
					</select>
				</Field>

				{paper === CUSTOM ? (
					<div className="flex items-end gap-2">
						<Field label="Width">
							<input
								aria-label="Custom ratio width"
								type="number"
								min="0.1"
								step="any"
								className={inputClass}
								value={customRatio.width}
								onChange={(event) => setCustomRatio((current) => ({ ...current, width: Number(event.target.value) }))}
							/>
						</Field>
						<span className="pb-1.5 text-sm">:</span>
						<Field label="Height">
							<input
								aria-label="Custom ratio height"
								type="number"
								min="0.1"
								step="any"
								className={inputClass}
								value={customRatio.height}
								onChange={(event) => setCustomRatio((current) => ({ ...current, height: Number(event.target.value) }))}
							/>
						</Field>
					</div>
				) : null}

				{paper !== FREEFORM && paper !== CUSTOM ? (
					<fieldset>
						<legend className="text-muted-foreground mb-1 text-xs font-medium">Orientation</legend>
						<div className="flex gap-3 text-sm">
							{(['portrait', 'landscape'] as const).map((option) => (
								<label key={option} className="flex items-center gap-1.5 capitalize">
									<input type="radio" name="orientation" checked={orientation === option} onChange={() => setOrientation(option)} />
									{option}
								</label>
							))}
						</div>
					</fieldset>
				) : null}

				{shapeSheets.length > 0 ? (
					<Field label="Sheet">
						<select aria-label="Sheet" className={inputClass} value={sheet?.id ?? ''} onChange={(event) => setSheetId(event.target.value)}>
							{shapeSheets.map((option) => (
								<option key={option.id} value={option.id}>
									{option.label} · {Math.round(option.widthMm)} × {Math.round(option.heightMm)} mm
								</option>
							))}
						</select>
					</Field>
				) : !isVector ? (
					<Field label="Quality" hint={`${longEdgePixels(quality).toLocaleString('en-GB')} px on the long edge`}>
						<select
							aria-label="Quality"
							className={inputClass}
							value={quality.id}
							onChange={(event) => {
								setQualityId(event.target.value);
								remember(QUALITY_KEY, event.target.value);
							}}
						>
							{QUALITIES.map((option) => (
								<option key={option.id} value={option.id}>
									{option.label}
								</option>
							))}
						</select>
					</Field>
				) : null}

				{plan ? (
					<p className="bg-muted rounded-md p-2 text-xs" data-testid="export-size">
						{plan.width.toLocaleString('en-GB')} × {plan.height.toLocaleString('en-GB')} px, {estimatedSize(plan)}
						{dpi ? `, ${dpi} DPI` : ''}.
						{plan.clamped && bestSheet ? ` Best up to ${bestSheet.label}: this device caps here.` : plan.clamped ? ' This device caps here.' : ''}
						{format === 'pdf' ? ` Page margins ${PDF_MARGIN_MM} mm.` : ''}
					</p>
				) : (
					<p className="bg-muted rounded-md p-2 text-xs">
						{format === 'svg'
							? oriented && sheet
								? `Vector. The drawing opens at this sheet's size: ${sheet.label}.`
								: 'Vector. No sheet, so one drawing unit is one canvas unit, as a pixel.'
							: oriented && sheet
								? `Vector. One drawing unit is one millimetre on ${sheet.label}.`
								: 'Vector. No sheet, so one drawing unit is one canvas unit, as a millimetre.'}
					</p>
				)}

				<label className="flex items-start gap-2 text-sm">
					<input type="checkbox" className="mt-0.5" checked={includeGrid} onChange={(event) => setIncludeGrid(event.target.checked)} />
					<span>
						Include grid
						<span className="text-muted-foreground block text-xs">
							{includeGrid ? 'Grid and background will be in the export.' : 'Grid hidden and background white, which is cleaner for print.'}
						</span>
					</span>
				</label>

				{format === 'pdf' ? (
					<label className="flex items-center gap-2 text-sm">
						<input type="checkbox" checked={includePartsList} onChange={(event) => setIncludePartsList(event.target.checked)} />
						Add a parts list page
					</label>
				) : null}

				<div className="border-border border-t pt-3">
					<label className="flex items-center gap-2 text-sm font-medium">
						<input type="checkbox" checked={showBlock} disabled={!titleBlock} onChange={(event) => setShowBlock(event.target.checked)} />
						Title block
					</label>
					{activeBlock ? (
						<div className="mt-2 space-y-2">
							<Field label="Position">
								<select className={inputClass} value={position} onChange={(event) => setBlock({ position: event.target.value as TitleBlockPosition })}>
									{POSITIONS.map((option) => (
										<option key={option.id} value={option.id}>
											{option.label}
										</option>
									))}
								</select>
							</Field>
							{position !== 'strip' ? (
								<>
									<RangeField label="Height" min={0.08} max={0.5} step={0.01} value={clampHeightFraction(activeBlock.heightFraction ?? DEFAULT_HEIGHT_FRACTION)} onChange={(value) => setBlock({ heightFraction: value })} />
									<RangeField label="Width" min={0.2} max={1} step={0.01} value={clampWidthFraction(activeBlock.widthFraction ?? DEFAULT_WIDTH_FRACTION)} onChange={(value) => setBlock({ widthFraction: value })} />
								</>
							) : null}
							<RangeField label="Text" min={0.5} max={2} step={0.05} value={clampTextScale(activeBlock.textScale ?? 1)} onChange={(value) => setBlock({ textScale: value })} />
							{activeBlock.logoWatermark && company?.logo ? (
								<RangeField label="Watermark" min={0.02} max={0.5} step={0.01} value={activeBlock.watermarkOpacity ?? DEFAULT_WATERMARK_OPACITY} onChange={(value) => setBlock({ watermarkOpacity: value })} />
							) : null}
							<Button onClick={onEditTitleBlock}>Edit fields</Button>
						</div>
					) : !titleBlock ? (
						<Button className="mt-2" onClick={onEditTitleBlock}>
							Add a title block
						</Button>
					) : null}
				</div>

				{error ? (
					<p role="alert" className="text-destructive text-sm">
						{error}
					</p>
				) : null}
				{isBusy ? (
					<div role="status" aria-live="polite" className="space-y-1">
						<p className="text-sm">
							{percent !== null ? `${stage} ${format.toUpperCase()}: ${percent}% (${progress?.done}/${progress?.total})` : `${stage}…`}
						</p>
						{percent !== null ? <progress className="h-2 w-full" max={100} value={percent} /> : null}
					</div>
				) : null}

				<div className="flex flex-wrap justify-end gap-2 pt-1">
					{isBusy ? (
						<Button onClick={() => abortRef.current?.abort()}>Cancel export</Button>
					) : (
						<>
							<Button className="mr-auto" onClick={onBack}>
								Back
							</Button>
							<Button onClick={onClose}>Close</Button>
							<Button variant="primary" disabled={!previewUrl} onClick={startExport}>
								Export {format.toUpperCase()}
							</Button>
						</>
					)}
				</div>
			</aside>
		</div>
	);
}

function zoomCentre(view: View, factor: number, element: HTMLElement | null): View {
	const bounds = element?.getBoundingClientRect();
	const next = zoomAbout(view, factor, { x: (bounds?.width ?? 0) / 2, y: (bounds?.height ?? 0) / 2 });
	return { ...next, zoom: clampZoom(next.zoom) };
}

function RangeField(props: { label: string; min: number; max: number; step: number; value: number; onChange: (value: number) => void }) {
	const { label, min, max, step, value, onChange } = props;
	return (
		<label className="flex items-center gap-2 text-xs">
			<span className="text-muted-foreground w-16 shrink-0 font-medium">{label}</span>
			<input aria-label={`Title block ${label.toLowerCase()}`} type="range" className="min-w-0 flex-1" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
		</label>
	);
}

