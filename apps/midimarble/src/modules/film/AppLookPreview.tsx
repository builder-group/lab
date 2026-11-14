import { useFeatureState } from 'feature-react/state';
import { LoaderCircle } from 'lucide-react';
import React from 'react';
import { openContextMenu } from '@/components';
import { toPoints } from '@/modules/canvas';
import { decorAtWall, SCREEN_TEXT_BACKING, SCREEN_TEXT_FONT, SCREEN_TEXT_OUTLINE_COLOR, SCREEN_TEXT_SHADOW, type TScreenTextLayout } from '@/modules/scene';
import type { TVec2 } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { startDecorDrag, withDecorGroupItems } from './decor-actions';
import { AppLookDecorShape } from './AppLookDecorShape';
import { AppLookEffects } from './AppLookEffects';
import { AppLookPreviewCx, type TAppLookText } from './AppLookPreviewCx';
import { HitboxOverlay } from './HitboxOverlay';
import { useFilmDropTarget } from './use-film-drag';

/**
 * The film frame in the app's look through the film camera, with Blender's pictures as its cover where they are there,
 * and the selection, hitboxes and drop target over either. Clicks pick pieces and Text or place a Text; a Library skin
 * dragged here skins the piece under the pointer.
 */
export const AppLookPreview: React.FC<TAppLookPreviewProps> = (props) => {
	const { studio, frame, isPlacing, cover, pickStill, onPick, onPlace } = props;
	const [look] = React.useState(() => new AppLookPreviewCx(studio));
	const containerRef = React.useRef<HTMLDivElement>(null);
	const canvasRef = React.useRef<HTMLCanvasElement>(null);
	const swallowClickRef = React.useRef(false);
	const hasResult = useFeatureState(studio.simulation.$result) != null;
	const isDropTarget = useFeatureState(studio.film.drag.$isOver);
	useFilmDropTarget(studio.film.drag, { element: () => containerRef.current, pieceAt: ({ point, u, v }) => (pickStill != null ? pickStill(u, v) : look.pick(point, new Map())) });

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

	async function onClick(event: React.MouseEvent<HTMLDivElement>): Promise<void> {
		if (swallowClickRef.current) {
			swallowClickRef.current = false;
			return;
		}
		const { point, u, v } = pointOf(event);
		if (isPlacing) {
			onPlace(u, v, event.shiftKey);
			return;
		}
		// ⌘-click or a double click reaches the piece or item inside its Pattern or Group, as Figma's deep select
		const isDeep = event.metaKey || event.detail >= 2;
		onPick(pickStill != null ? await pickStill(u, v) : look.pick(point, textBoxes(look.texts())), event.shiftKey, isDeep);
	}

	function onContextMenu(event: React.MouseEvent<HTMLDivElement>): void {
		const { point, u, v } = pointOf(event);
		if (pickStill == null) {
			// Over nothing the menu of Film's empty space opens, on the view around it
			const id = look.pick(point, textBoxes(look.texts()));
			if (id == null) return;
			if (!studio.$selection.get().includes(id)) onPick(id, false);
			const menu = studio.menus.filmObject(id);
			if (menu != null) openContextMenu(event, menu);
			return;
		}
		// Blender's object ID pass answers later, so the menu opens here, Film's own over nothing
		event.preventDefault();
		const { clientX, clientY } = event;
		void pickStill(u, v).then((id) => {
			if (id != null && !studio.$selection.get().includes(id)) onPick(id, false);
			openContextMenu({ clientX, clientY, preventDefault: () => undefined }, (id != null ? studio.menus.filmObject(id) : null) ?? studio.menus.film());
		});
	}

	function onPointerDown(event: React.PointerEvent<HTMLDivElement>): void {
		const project = studio.project;
		if (project == null || isPlacing || event.button !== 0 || !withDecorGroupItems(project, studio.$selection.get()).some((key) => key.startsWith('decor:'))) return;
		// Blender's still hits the Decor on the wall, as its picture shows it
		const decorAt = pickStill != null ? (point: TVec2) => decorAtWall(project, studio.$playhead.get(), point) : (point: TVec2) => look.decorAt(point);
		startDecorDrag(studio, event, decorAt, (wasDragged) => {
			swallowClickRef.current = wasDragged;
		});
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
					data-drop-target={isDropTarget}
					className="mm-preview absolute inset-0 overflow-hidden rounded-md"
					style={{ boxShadow: '0 0 0 0.5px rgb(0 0 0 / 0.15), 0 12px 40px rgb(0 0 0 / 0.18)' }}
					onClick={(event) => void onClick(event)}
					onContextMenu={onContextMenu}
					onPointerDown={onPointerDown}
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
	/** Drawn over the frame under the overlays, Blender's background frames and still, covering the app's look where they show */
	cover?: React.ReactNode;
	/**
	 * While Blender's still covers the frame, what it shows at a point in 0..1 image coordinates, from its object ID
	 * pass: clicks, the context menu and drops pick through it. Otherwise they pick through the app's look.
	 */
	pickStill?: ((u: number, v: number) => Promise<string | null>) | null;
	onPick: (id: string | null, shiftKey: boolean, isDeep?: boolean) => void;
	/** Click while placing, in 0..1 image coordinates; ⇧-click keeps the tool for another placement */
	onPlace: (u: number, v: number, keepTool: boolean) => void;
}

/**
 * Film's own layers over the app's look, plainly: Decor on the wall, Blender's own objects as outlines with the
 * Selection overlay, Text as letters
 */
const AppLookOverlay: React.FC<{ look: AppLookPreviewCx }> = (props) => {
	const { look } = props;
	useFeatureState(look.$frame);
	const { selection: isOutlined } = useFeatureState(look.studio.$overlays);
	const texts = look.texts();

	return (
		<svg className="mm-scene pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
			{/* Decor sits on the wall, so it comes first; the outlines of Blender's own objects say they show only there */}
			{look.decor().map((decor) => (
				<AppLookDecorShape key={decor.key} decor={decor} />
			))}
			{(isOutlined ? look.blenderOutlines() : []).map((outline) => (
				<polygon key={outline.key} points={toPoints(outline.points)} fill="none" stroke="currentColor" strokeOpacity={0.35 * outline.opacity} strokeWidth={1} strokeDasharray="4 3" />
			))}
			{texts.map((item) => (item.screen != null ? <ScreenText key={item.key} item={item} screen={item.screen} /> : <WallText key={item.key} item={item} />))}
		</svg>
	);
};

/**
 * The selection's outlines, through the film camera, with the Selection overlay. They lie above the cover too, so a
 * selected piece stays marked over Blender's pictures, which follow the same camera.
 */
const SelectionOverlay: React.FC<{ look: AppLookPreviewCx }> = (props) => {
	const { look } = props;
	useFeatureState(look.$frame);
	const selected = useFeatureState(look.studio.$selection);
	const { selection: isOutlined } = useFeatureState(look.studio.$overlays);
	// A selected Group or Pattern outlines its items
	const selection = withDecorGroupItems(look.studio.project, selected);
	if (!isOutlined || !selection.length) return null;
	const texts = look.texts();
	const boxes = textBoxes(texts);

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
			{texts
				// A Text outside its In and Out shows no outline, so no stray box crosses the frame
				.filter((item) => selection.includes(item.key) && item.opacity > 0)
				.map((item) => {
					const box = boxes.get(item.key);
					return box == null ? null : <polygon key={item.key} points={toPoints(box)} fill="none" stroke="var(--accent-strong)" strokeWidth={1.75} />;
				})}
			{selection.flatMap((key) => {
				// Text Decor has its outline round its words above, so it's never drawn twice
				const outline = (key.startsWith('decor:') || key.startsWith('blender:')) && !boxes.has(key) ? look.decorOutline(key) : null;
				return outline != null ? [<polygon key={key} points={toPoints(outline)} fill="none" stroke="var(--accent-strong)" strokeWidth={1.75} strokeLinejoin="round" />] : [];
			})}
		</svg>
	);
};

/** What an agent's edit just changed, drawn like the selection, with the Selection overlay, and fading in about a second */
const AgentTouchedOverlay: React.FC<{ look: AppLookPreviewCx }> = (props) => {
	const { look } = props;
	const touched = useFeatureState(look.studio.mcp.presence.$touched);
	const { selection: isOutlined } = useFeatureState(look.studio.$overlays);
	// Only a mark that shows follows the frames
	return isOutlined && touched.length > 0 ? <AgentTouchedOutlines look={look} touched={touched} /> : null;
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
const WallText: React.FC<{ item: TAppLookText }> = (props) => {
	const { item } = props;
	return (
		<text
			x={item.center.x}
			y={item.center.y}
			fill={item.color}
			opacity={item.opacity}
			fontSize={item.fontSize}
			fontWeight={700}
			textAnchor="middle"
			dominantBaseline="central"
			transform={`rotate(${item.angle} ${item.center.x} ${item.center.y})`}
			style={{ fontFamily: '-apple-system, "Helvetica Neue", sans-serif', textShadow: '0 1px 3px rgb(0 0 0 / 0.4)' }}
		>
			{item.text}
		</text>
	);
};

/**
 * A Caption, Song Name or End Card as Blender lays it over the film: bold and centered, on a soft dark plate with a shadow
 * if it asks for one, otherwise with a thin dark outline and a soft shadow
 */
const ScreenText: React.FC<{ item: TAppLookText; screen: TScreenTextLayout }> = (props) => {
	const { item, screen } = props;
	const hasPlate = item.hasPlate === true;
	const width = textWidth(item.text, screen.fontSize);
	// A line of text is about the font's ascent and descent high
	const height = screen.fontSize * 1.1;
	return (
		<g opacity={item.opacity}>
			{hasPlate ? (
				<rect
					x={screen.center.x - width / 2 - screen.padding}
					y={screen.center.y - height / 2 - screen.padding}
					width={width + screen.padding * 2}
					height={height + screen.padding * 2}
					fill={SCREEN_TEXT_BACKING}
				/>
			) : null}
			<text
				x={screen.center.x}
				y={screen.center.y}
				fill={item.color}
				fontSize={screen.fontSize}
				fontWeight={700}
				textAnchor="middle"
				dominantBaseline="central"
				stroke={hasPlate ? undefined : SCREEN_TEXT_OUTLINE_COLOR}
				strokeWidth={hasPlate ? undefined : screen.outline * 2}
				paintOrder="stroke"
				strokeLinejoin="round"
				style={{ fontFamily: SCREEN_TEXT_FONT, textShadow: `0 ${hasPlate ? screen.shadow : screen.drop}px 0 ${SCREEN_TEXT_SHADOW}` }}
			>
				{item.text}
			</text>
		</g>
	);
};

let measureContext: CanvasRenderingContext2D | null | undefined;

/** Width of a screen Text's letters in CSS pixels, measured in Blender's font, estimated without a canvas */
function textWidth(text: string, fontSize: number): number {
	if (measureContext === undefined) measureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
	if (measureContext == null) return text.length * fontSize * 0.6;
	measureContext.font = `700 ${fontSize}px ${SCREEN_TEXT_FONT}`;
	return measureContext.measureText(text).width;
}

/** Picking boxes of Texts: the letters' approximate extent around its center, turned with it, plus a small margin */
function textBoxes(texts: TAppLookText[]): Map<string, TVec2[]> {
	const boxes = new Map<string, TVec2[]>();
	for (const item of texts) {
		// Screen Texts pick on their plate's box
		const screen = item.screen;
		const halfWidth = screen != null ? textWidth(item.text, screen.fontSize) / 2 + screen.padding : (Math.max(1, item.text.length) * item.fontSize * 0.58) / 2 + 4;
		const halfHeight = screen != null ? (screen.fontSize * 1.1) / 2 + screen.padding : (item.fontSize * 0.8) / 2 + 4;
		const radians = (item.angle * Math.PI) / 180;
		const cos = Math.cos(radians);
		const sin = Math.sin(radians);
		boxes.set(
			item.key,
			[
				[-halfWidth, -halfHeight],
				[halfWidth, -halfHeight],
				[halfWidth, halfHeight],
				[-halfWidth, halfHeight]
			].map(([x = 0, y = 0]) => ({ x: item.center.x + x * cos - y * sin, y: item.center.y + x * sin + y * cos }))
		);
	}
	return boxes;
}
