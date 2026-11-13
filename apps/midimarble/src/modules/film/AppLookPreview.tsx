import { useFeatureState } from 'feature-react/state';
import { LoaderCircle } from 'lucide-react';
import React from 'react';
import { openContextMenu } from '@/components';
import { toPoints } from '@/modules/canvas';
import { SCREEN_TITLE_BACKING, SCREEN_TITLE_FONT, SCREEN_TITLE_OUTLINE_COLOR, SCREEN_TITLE_SHADOW, type TScreenTitleLayout } from '@/modules/scene';
import type { TVec2 } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { startDecorDrag, withDecorGroupItems } from './decor-actions';
import { AppLookDecorShape } from './AppLookDecorShape';
import { AppLookEffects } from './AppLookEffects';
import { insertDropHandlers } from './FilmInsert';
import { AppLookPreviewCx, type TAppLookTitle } from './AppLookPreviewCx';
import { HitboxOverlay } from './HitboxOverlay';

/**
 * The film frame in the app's look through the film camera, standing in for Blender's frames while they are not
 * there. Clicks pick pieces and titles or place a title, library drops skin the piece under the pointer.
 */
export const AppLookPreview: React.FC<TAppLookPreviewProps> = (props) => {
	const { studio, frame, isPlacing, cover, onPick, onPlace, onDropAsset } = props;
	const [look] = React.useState(() => new AppLookPreviewCx(studio));
	const containerRef = React.useRef<HTMLDivElement>(null);
	const canvasRef = React.useRef<HTMLCanvasElement>(null);
	const [dropTarget, setDropTarget] = React.useState(false);
	const swallowClickRef = React.useRef(false);
	const hasResult = useFeatureState(studio.simulation.$result) != null;

	React.useEffect(() => {
		const container = containerRef.current;
		const canvas = canvasRef.current;
		if (container == null || canvas == null) return;
		return look.mount(container, canvas);
	}, [look]);

	React.useEffect(
		() =>
			studio.$selection.listen(({ value }) => {
				const [only, other] = value;
				if (only != null && other == null) look.revealPiece(only);
			}),
		[look, studio]
	);

	function pointOf(event: React.MouseEvent<HTMLElement>): { point: TVec2; u: number; v: number } {
		const rect = event.currentTarget.getBoundingClientRect();
		const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
		return { point, u: point.x / rect.width, v: point.y / rect.height };
	}

	function onClick(event: React.MouseEvent<HTMLDivElement>): void {
		if (swallowClickRef.current) {
			swallowClickRef.current = false;
			return;
		}
		const { point, u, v } = pointOf(event);
		if (isPlacing) {
			onPlace(u, v, event.shiftKey);
			return;
		}
		onPick(look.pick(point, titleBoxes(look.titles())), event.shiftKey);
	}

	// Letterboxed: the frame keeps the film's aspect at the largest size the pane fits, however narrow it is
	return (
		<div
			className="flex h-full min-h-0 w-full min-w-0 items-center justify-center"
			style={{ containerType: 'size' }}
			onClick={(event) => {
				if (event.target === event.currentTarget && !event.shiftKey && !isPlacing) studio.$selection.set([]);
			}}
		>
			<div className="relative" style={{ aspectRatio: `${frame.width} / ${frame.height}`, width: `min(100cqw, 100cqh * ${frame.width / frame.height})` }}>
				<div
					ref={containerRef}
					role="img"
					aria-label="Film in the app's look at the playhead"
					data-placing={isPlacing}
					data-drop-target={dropTarget}
					className="mm-preview absolute inset-0 overflow-hidden rounded-[6px]"
					style={{ boxShadow: '0 0 0 0.5px rgb(0 0 0 / 0.15), 0 12px 40px rgb(0 0 0 / 0.18)' }}
					onClick={onClick}
					onContextMenu={(event) => {
						// Over nothing the menu of Film's empty space opens, on the view around it
						const id = look.pick(pointOf(event).point, titleBoxes(look.titles()));
						if (id == null) return;
						if (!studio.$selection.get().includes(id)) onPick(id, false);
						const menu = studio.menus.filmObject(id);
						if (menu != null) openContextMenu(event, menu);
					}}
					onPointerDown={(event) => {
						if (isPlacing || event.button !== 0 || !withDecorGroupItems(studio.project, studio.$selection.get()).some((key) => key.startsWith('decor:'))) return;
						startDecorDrag(studio, event, (point) => look.decorAt(point), (wasDragged) => {
							swallowClickRef.current = wasDragged;
						});
					}}
					{...insertDropHandlers<HTMLDivElement>({
						studio,
						setDropTarget,
						imagePoint: pointOf,
						pieceAt: (event) => look.pick(pointOf(event).point, new Map()),
						onDropAsset
					})}
				>
					<canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
					<AppLookOverlay look={look} />
					<AppLookEffects look={look} />
					{cover}
					<SelectionOverlay look={look} />
					<AgentTouchedOverlay look={look} />
					<HitboxOverlay look={look} />
					{!hasResult ? (
						<div className="absolute inset-0 flex items-center justify-center text-[var(--text-tertiary)]">
							<LoaderCircle className="animate-spin" size={22} />
						</div>
					) : null}
				</div>
			</div>
		</div>
	);
};

interface TAppLookPreviewProps {
	studio: StudioCx;
	frame: { width: number; height: number };
	isPlacing: boolean;
	/** Drawn over the frame, such as Blender's background preview frame; clicks still pick through the app's look */
	cover?: React.ReactNode;
	onPick: (id: string | null, shiftKey: boolean) => void;
	/** Click while placing, in 0..1 image coordinates; ⇧-click keeps the tool for another placement */
	onPlace: (u: number, v: number, keepTool: boolean) => void;
	onDropAsset: (id: string, asset: { id: string; scope: string }) => void;
}

/** Film's own layers over the app's look, plainly: Decor on the wall, Blender's own objects as outlines, titles as text */
const AppLookOverlay: React.FC<{ look: AppLookPreviewCx }> = (props) => {
	const { look } = props;
	useFeatureState(look.$frame);
	const titles = look.titles();

	return (
		<svg className="mm-scene pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
			{/* Decor sits on the wall, so it comes first; the outlines of Blender's own objects say they show only there */}
			{look.decor().map((decor) => (
				<AppLookDecorShape key={decor.key} decor={decor} />
			))}
			{look.blenderOutlines().map((outline) => (
				<polygon key={outline.key} points={toPoints(outline.points)} fill="none" stroke="currentColor" strokeOpacity={0.35 * outline.opacity} strokeWidth={1} strokeDasharray="4 3" />
			))}
			{titles.map((title) => (title.screen != null ? <ScreenTitle key={title.titleId} title={title} screen={title.screen} /> : <WallTitle key={title.titleId} title={title} />))}
		</svg>
	);
};

/**
 * The selection's outlines, through the film camera. They lie above the cover too, so a selected piece stays marked
 * over Blender's preview frames, which follow the same camera.
 */
const SelectionOverlay: React.FC<{ look: AppLookPreviewCx }> = (props) => {
	const { look } = props;
	useFeatureState(look.$frame);
	const selected = useFeatureState(look.studio.$selection);
	// A selected Group or Pattern outlines its items
	const selection = withDecorGroupItems(look.studio.project, selected);
	if (!selection.length) return null;
	const titles = look.titles();
	const boxes = titleBoxes(titles);

	return (
		<svg className="mm-scene pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden data-selection-outlines>
			{look
				.pieces()
				.filter((piece) => selection.includes(piece.pieceId))
				.map((piece) => {
					const points = toPoints(look.selectionOutline(piece));
					// A white halo and a light fill under the accent stroke keep the outline readable on Blender's frames too
					return (
						<g key={piece.pieceId}>
							<polygon points={points} fill="none" stroke="white" strokeOpacity={0.9} strokeWidth={3.75} strokeLinejoin="round" />
							<polygon points={points} fill="color-mix(in srgb, var(--accent) 12%, transparent)" stroke="var(--accent-strong)" strokeWidth={1.75} strokeLinejoin="round" />
						</g>
					);
				})}
			{titles
				// A title outside its In and Out shows no outline, so no stray box crosses the frame
				.filter((title) => selection.includes(title.titleId) && title.opacity > 0)
				.map((title) => {
					const box = boxes.get(title.titleId);
					return box == null ? null : <polygon key={title.titleId} points={toPoints(box)} fill="none" stroke="var(--accent-strong)" strokeWidth={1.75} />;
				})}
			{selection.flatMap((key) => {
				// Text Decor has its outline round its words above, so it's never drawn twice
				const outline = (key.startsWith('decor:') || key.startsWith('blender:')) && !boxes.has(key) ? look.decorOutline(key) : null;
				return outline != null ? [<polygon key={key} points={toPoints(outline)} fill="none" stroke="var(--accent-strong)" strokeWidth={1.75} strokeLinejoin="round" />] : [];
			})}
		</svg>
	);
};

/** What an agent's edit just changed, drawn like the selection and fading in about a second */
const AgentTouchedOverlay: React.FC<{ look: AppLookPreviewCx }> = (props) => {
	const { look } = props;
	const touched = useFeatureState(look.studio.mcp.presence.$touched);
	// Only a mark that shows follows the frames
	return touched.length > 0 ? <AgentTouchedOutlines look={look} touched={touched} /> : null;
};

const AgentTouchedOutlines: React.FC<{ look: AppLookPreviewCx; touched: readonly { key: string; stamp: number }[] }> = (props) => {
	const { look, touched } = props;
	useFeatureState(look.$frame);
	const pieces = look.pieces();
	return (
		<svg className="mm-scene pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
			{touched.map((item) => {
				const piece = pieces.find((candidate) => candidate.pieceId === item.key);
				const outline = piece != null ? look.selectionOutline(piece) : item.key.startsWith('decor:') ? look.decorOutline(item.key) : null;
				return outline != null ? <polygon key={`${item.key}-${item.stamp}`} className="mm-agent-touched" points={toPoints(outline)} fill="none" stroke="var(--accent-strong)" strokeWidth={2} strokeLinejoin="round" /> : null;
			})}
		</svg>
	);
};

/** A Text Decor in the frame, turned with the wall */
const WallTitle: React.FC<{ title: TAppLookTitle }> = (props) => {
	const { title } = props;
	return (
		<text
			x={title.center.x}
			y={title.center.y}
			fill={title.color}
			opacity={title.opacity}
			fontSize={title.fontSize}
			fontWeight={700}
			textAnchor="middle"
			dominantBaseline="central"
			transform={`rotate(${title.angle} ${title.center.x} ${title.center.y})`}
			style={{ fontFamily: '-apple-system, "Helvetica Neue", sans-serif', textShadow: '0 1px 3px rgb(0 0 0 / 0.4)' }}
		>
			{title.text}
		</text>
	);
};

/**
 * A Caption, Song Name or End Card as the encoded film draws it: bold and centered, on a soft dark plate with a shadow
 * if it asks for one, otherwise with a thin dark outline and a soft shadow
 */
const ScreenTitle: React.FC<{ title: TAppLookTitle; screen: TScreenTitleLayout }> = (props) => {
	const { title, screen } = props;
	const hasPlate = title.hasPlate === true;
	const width = textWidth(title.text, screen.fontSize);
	// FFmpeg's text height is about the font's ascent and descent
	const height = screen.fontSize * 1.1;
	return (
		<g opacity={title.opacity}>
			{hasPlate ? (
				<rect
					x={screen.center.x - width / 2 - screen.padding}
					y={screen.center.y - height / 2 - screen.padding}
					width={width + screen.padding * 2}
					height={height + screen.padding * 2}
					fill={SCREEN_TITLE_BACKING}
				/>
			) : null}
			<text
				x={screen.center.x}
				y={screen.center.y}
				fill={title.color}
				fontSize={screen.fontSize}
				fontWeight={700}
				textAnchor="middle"
				dominantBaseline="central"
				stroke={hasPlate ? undefined : SCREEN_TITLE_OUTLINE_COLOR}
				strokeWidth={hasPlate ? undefined : screen.outline * 2}
				paintOrder="stroke"
				strokeLinejoin="round"
				style={{ fontFamily: SCREEN_TITLE_FONT, textShadow: `0 ${hasPlate ? screen.shadow : screen.drop}px 0 ${SCREEN_TITLE_SHADOW}` }}
			>
				{title.text}
			</text>
		</g>
	);
};

let measureContext: CanvasRenderingContext2D | null | undefined;

/** Width of a screen title's text in CSS pixels, measured in the encoder's font, estimated without a canvas */
function textWidth(text: string, fontSize: number): number {
	if (measureContext === undefined) measureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
	if (measureContext == null) return text.length * fontSize * 0.6;
	measureContext.font = `700 ${fontSize}px ${SCREEN_TITLE_FONT}`;
	return measureContext.measureText(text).width;
}

/** Picking boxes of titles: the text's approximate extent around its center, turned with it, plus a small margin */
function titleBoxes(titles: TAppLookTitle[]): Map<string, TVec2[]> {
	const boxes = new Map<string, TVec2[]>();
	for (const title of titles) {
		// Screen titles pick on their backing
		const screen = title.screen;
		const halfWidth = screen != null ? textWidth(title.text, screen.fontSize) / 2 + screen.padding : (Math.max(1, title.text.length) * title.fontSize * 0.58) / 2 + 4;
		const halfHeight = screen != null ? (screen.fontSize * 1.1) / 2 + screen.padding : (title.fontSize * 0.8) / 2 + 4;
		const radians = (title.angle * Math.PI) / 180;
		const cos = Math.cos(radians);
		const sin = Math.sin(radians);
		boxes.set(
			title.titleId,
			[
				[-halfWidth, -halfHeight],
				[halfWidth, -halfHeight],
				[halfWidth, halfHeight],
				[-halfWidth, halfHeight]
			].map(([x = 0, y = 0]) => ({ x: title.center.x + x * cos - y * sin, y: title.center.y + x * sin + y * cos }))
		);
	}
	return boxes;
}
