import { useFeatureState } from 'feature-react/state';
import { LoaderCircle, Type } from 'lucide-react';
import React from 'react';
import { openContextMenu } from '@/components';
import { isEditingTarget } from '@/lib';
import { CAMERA_KEY } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { startCameraOrbit } from '@/modules/canvas';
import { FilmShadingSwitch } from './FilmShadingSwitch';
import type { FilmCx } from './FilmCx';
import { decorAtWall } from '@/modules/scene';
import { filmEscapeSelection, placeDecor, startDecorDrag, withDecorGroupItems } from './decor-actions';
import { insertDropHandlers } from './FilmInsert';
import { AppLookPreview } from './AppLookPreview';
import { DecorGhost } from './DecorGhost';
import { lookupFrame } from './live-preview';
import { LivePreviewFrame } from './LivePreviewFrame';

/**
 * Viewer for the Blender scene at the playhead, like the viewer of Final Cut Pro. While Blender's picture is not
 * there (the browser, Blender not installed, starting or failed), or the View menu's Rendered Preview is off, Film draws the
 * scene in the app's look through the same camera, like Blender's Solid shading beside its
 * Rendered. Playback and scrubbing show Blender's background frames over the app's look where they are rendered.
 * With the Camera selected, a drag orbits it, drawn by the app's look until Blender catches up.
 */
export const FilmView: React.FC<TFilmViewProps> = (props) => {
	const { cx, studio, frame, onPick, onPlace, onDropAsset } = props;
	const status = useFeatureState(cx.$status);
	const preview = useFeatureState(cx.$preview);
	const error = useFeatureState(cx.$error);
	const placing = useFeatureState(cx.$placing);
	const [dropTarget, setDropTarget] = React.useState(false);
	const rootRef = React.useRef<HTMLDivElement>(null);
	const swallowClickRef = React.useRef(false);
	const isLiveEnabled = useFeatureState(cx.live.$enabled);
	const isLiveMode = useLiveMode(cx, studio);
	const orbit = useFeatureState(cx.$orbit);
	const selection = useFeatureState(studio.$selection);
	const isCameraAuto = useFeatureState(studio.$history)?.present.film.camera.auto;
	const canOrbit = selection.includes(CAMERA_KEY) && isCameraAuto === true && placing == null;
	const busy = status === 'starting' || status === 'syncing' || status === 'rendering';

	// Escape leaves the placing mode before it reaches the studio shortcuts
	React.useEffect(() => {
		if (placing == null) return;
		function onKeyDown(event: KeyboardEvent): void {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			event.stopPropagation();
			cx.$placing.set(null);
		}
		window.addEventListener('keydown', onKeyDown, true);
		return () => window.removeEventListener('keydown', onKeyDown, true);
	}, [cx, placing]);

	// Escape selects the Scene, as it does on the Track canvas. Menus, sheets and text fields handle their own Escape
	// first.
	React.useEffect(() => {
		function onKeyDown(event: KeyboardEvent): void {
			if (event.key !== 'Escape' || event.defaultPrevented || isEditingTarget(event) || event.metaKey || event.altKey || event.ctrlKey) return;
			const selection = studio.$selection.get();
			if (!selection.length) return;
			event.preventDefault();
			// One level out at a time, as Figma's: an item or piece inside a Group selects it whole, then nothing
			studio.$selection.set(studio.project != null ? filmEscapeSelection(studio.project, selection) : []);
		}
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [studio]);

	const canRunBlender = status !== 'unavailable' && status !== 'missing';
	// Blender's frames hold every layer, so with a layer hidden the view is the app's look, which leaves it out
	const themePeek = useFeatureState(cx.$themePeek);
	const hasHiddenLayer = useFeatureState(studio.$hidden).length > 0;
	const isAppLook = preview == null || !canRunBlender || status === 'error' || !isLiveEnabled || isLiveMode || orbit != null || hasHiddenLayer;
	const canShowLive = isLiveEnabled && canRunBlender && !hasHiddenLayer;

	function toImage(event: React.MouseEvent<HTMLElement>): { u: number; v: number } {
		const rect = event.currentTarget.getBoundingClientRect();
		return { u: (event.clientX - rect.left) / rect.width, v: (event.clientY - rect.top) / rect.height };
	}

	/**
	 * Places a Text or Decor and returns to Move like Figma's Text tool, so the next click selects instead of stacking a
	 * second one; ⇧-click keeps the tool for another one
	 */
	function placeAt(u: number, v: number, keepTool: boolean): void {
		if (placing != null && placing !== 'text') placeDecor(studio, placing, u, v);
		else onPlace(u, v);
		if (!keepTool) cx.$placing.set(null);
	}

	async function onClick(event: React.MouseEvent<HTMLImageElement>): Promise<void> {
		if (swallowClickRef.current) {
			swallowClickRef.current = false;
			return;
		}
		const { u, v } = toImage(event);
		if (placing != null) {
			placeAt(u, v, event.shiftKey);
			return;
		}
		// ⌘-click or a double click reaches the piece or item inside its Pattern or Group, as Figma's deep select
		const isDeep = event.metaKey || event.detail >= 2;
		onPick(await cx.pick(u, v), event.shiftKey, isDeep);
	}

	return (
		<div
			ref={rootRef}
			className="relative flex h-full w-full items-center justify-center bg-[var(--canvas)] p-8"
			data-orbit={canOrbit}
			onPointerDownCapture={(event) => {
				if (canOrbit && event.button === 0 && event.target instanceof Element && event.target.closest('.mm-preview') != null) startCameraOrbit(studio, event);
			}}
			onContextMenu={(event) => {
				if (!event.defaultPrevented) openContextMenu(event, studio.menus.film());
			}}
			onClick={(event) => {
				// The surroundings of the preview are empty space, like the wall around a piece
				if (event.target === event.currentTarget && !event.shiftKey && placing == null) studio.$selection.set([]);
			}}
		>
			<FilmShadingSwitch cx={studio} canRender={canRunBlender && status !== 'error'} />
			{themePeek != null ? (
				// The Theme picker's hovered theme, over whichever preview shows, until the pointer leaves its tile
				<div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-8">
					<img alt="" src={themePeek} draggable={false} className="h-full max-h-full max-w-full rounded-md object-contain" />
				</div>
			) : null}
			{isAppLook ? (
				<AppLookPreview
					studio={studio}
					frame={frame}
					isPlacing={placing != null}
					cover={canShowLive && orbit == null ? <LivePreviewFrame live={cx.live} studio={studio} /> : null}
					onPick={onPick}
					onPlace={placeAt}
					onDropAsset={onDropAsset}
				/>
			) : preview != null ? (
				<img
					alt="Blender preview at the playhead"
					style={{
						aspectRatio: `${frame.width} / ${frame.height}`,
						boxShadow: '0 0 0 0.5px rgb(0 0 0 / 0.15), 0 12px 40px rgb(0 0 0 / 0.18)',
						opacity: busy ? 0.85 : 1
					}}
					draggable={false}
					src={preview.url}
					data-placing={placing != null}
					data-drop-target={dropTarget}
					className="mm-preview max-h-full max-w-full rounded-md object-contain"
					onClick={(event) => void onClick(event)}
					onContextMenu={(event) => {
						event.preventDefault();
						const { clientX, clientY } = event;
						const { u, v } = toImage(event);
						void cx.pick(u, v).then((id) => {
							if (id != null && !studio.$selection.get().includes(id)) onPick(id, false);
							openContextMenu({ clientX, clientY, preventDefault: () => undefined }, (id != null ? studio.menus.filmObject(id) : null) ?? studio.menus.film());
						});
					}}
					onPointerDown={(event) => {
						const project = studio.project;
						if (project == null || placing != null || event.button !== 0 || !withDecorGroupItems(studio.project, studio.$selection.get()).some((key) => key.startsWith('decor:'))) return;
						startDecorDrag(studio, event, (point) => decorAtWall(project, studio.$playhead.get(), point), (wasDragged) => {
							swallowClickRef.current = wasDragged;
						});
					}}
					{...insertDropHandlers<HTMLImageElement>({
						studio,
						setDropTarget,
						imagePoint: toImage,
						pieceAt: (event) => {
							const { u, v } = toImage(event);
							return cx.pick(u, v);
						},
						onDropAsset
					})}
				/>
			) : (
				<div
					className="flex max-h-full items-center justify-center rounded-md bg-[var(--content)] text-[var(--text-tertiary)]"
					style={{ aspectRatio: `${frame.width} / ${frame.height}`, height: '100%' }}
				>
					{busy ? <LoaderCircle className="animate-spin" size={22} /> : 'No preview yet'}
				</div>
			)}

			<DecorGhost studio={studio} rootRef={rootRef} />

			{placing != null ? (
				<div className="mm-floating absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 px-3 py-1.5 text-body">
					{placing === 'text' ? <Type size={13} strokeWidth={1.8} /> : null}
					<span>Click the wall to place {placing === 'text' ? 'a Text' : placing.label} · ⇧-click to place more</span>
					<kbd className="mm-keycap">esc</kbd>
				</div>
			) : null}

			{status === 'error' && error != null ? (
				<div
					role="alert"
					className="absolute bottom-4 left-1/2 max-w-[520px] -translate-x-1/2 rounded-lg bg-[var(--content-raised)] px-4 py-2 text-body text-[var(--bad)]"
					style={{ boxShadow: 'var(--shadow-popover)' }}
				>
					{error}
					<button className="ml-3 underline" onClick={() => cx.requestPreview(0)} type="button">
						Try Again
					</button>
				</div>
			) : null}
		</div>
	);
};

/**
 * Whether the viewer draws in the app rather than showing Blender's still: always while playing, and while
 * paused when the still is not at the playhead yet but a background preview frame is
 */
function useLiveMode(cx: FilmCx, studio: StudioCx): boolean {
	const subscribe = React.useCallback(
		(onChange: () => void) => {
			const stops = [studio.$playing.listen(onChange), studio.$playhead.listen(onChange), cx.live.$frames.listen(onChange), cx.live.$enabled.listen(onChange), cx.$preview.listen(onChange)];
			return () => {
				for (const stop of stops) stop();
			};
		},
		[cx, studio]
	);
	const snapshot = React.useCallback((): boolean => {
		if (studio.$playing.get()) return true;
		const frames = cx.live.$frames.get();
		if (!cx.live.$enabled.get() || frames == null || frames.folder === '') return false;
		const time = studio.$playhead.get();
		const preview = cx.$preview.get();
		const isStillAtPlayhead = preview != null && Math.abs(preview.time - time) < 1e-3;
		return !isStillAtPlayhead && lookupFrame(frames, time) != null;
	}, [cx, studio]);
	return React.useSyncExternalStore(subscribe, snapshot);
}

interface TFilmViewProps {
	cx: FilmCx;
	studio: StudioCx;
	frame: { width: number; height: number };
	/** A click on the preview; Shift adds to or removes from the selection */
	onPick: (id: string | null, shiftKey: boolean, isDeep?: boolean) => void;
	/** Click while placing, in 0..1 image coordinates */
	onPlace: (u: number, v: number) => void;
	/** A library item dropped on a piece of the preview */
	onDropAsset: (id: string, asset: { id: string; scope: string }) => void;
}
