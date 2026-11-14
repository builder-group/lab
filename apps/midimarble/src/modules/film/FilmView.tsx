import { useFeatureState } from 'feature-react/state';
import { Type } from 'lucide-react';
import React from 'react';
import { openContextMenu } from '@/components';
import { isEditingTarget } from '@/lib';
import { CAMERA_KEY } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { startCameraOrbit } from '@/modules/canvas';
import { FilmShadingSwitch } from './FilmShadingSwitch';
import type { FilmCx } from './FilmCx';
import { filmEscapeSelection, placeDecor } from './decor-actions';
import { AppLookPreview } from './AppLookPreview';
import { DecorGhost } from './DecorGhost';
import { filmPreviewCover, lookupFrame } from './live-preview';
import { LivePreviewFrame } from './LivePreviewFrame';

/**
 * Viewer for the Blender scene at the playhead, like the viewer of Final Cut Pro. Film draws the scene in the app's
 * look through the film camera, like Blender's Solid shading, and in Rendered shading lays Blender's pictures over it:
 * the background frames where they are rendered, and the still while the playhead rests. The selection, hitboxes and
 * placing lie over whichever shows. With the Camera selected, a drag orbits it, drawn by the app's look until Blender
 * catches up.
 */
export const FilmView: React.FC<TFilmViewProps> = (props) => {
	const { cx, studio, frame, onPick, onPlace } = props;
	const status = useFeatureState(cx.$status);
	const preview = useFeatureState(cx.$preview);
	const error = useFeatureState(cx.$error);
	const placing = useFeatureState(cx.$placing);
	const rootRef = React.useRef<HTMLDivElement>(null);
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
	const themePeek = useFeatureState(cx.$themePeek);
	const hasHiddenLayer = useFeatureState(studio.$hidden).length > 0;
	const cover = filmPreviewCover({
		hasStill: preview != null,
		canRunBlender,
		isFailed: status === 'error',
		isRendered: isLiveEnabled,
		isLiveMode,
		isOrbiting: orbit != null,
		hasHiddenLayer
	});

	/**
	 * Places a Text or Decor and returns to Move like Figma's Text tool, so the next click selects instead of stacking a
	 * second one; ⇧-click keeps the tool for another one
	 */
	function placeAt(u: number, v: number, keepTool: boolean): void {
		if (placing != null && placing !== 'text') placeDecor(studio, placing, u, v);
		else onPlace(u, v);
		if (!keepTool) cx.$placing.set(null);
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
			<AppLookPreview
				studio={studio}
				frame={frame}
				isPlacing={placing != null}
				cover={
					cover.hasFrames ? (
						<>
							<LivePreviewFrame live={cx.live} studio={studio} />
							{/* Mounted while hidden, so the still is decoded when the playhead stops on it */}
							{preview != null ? <BlenderStill url={preview.url} isShown={cover.hasStill} isBusy={busy} /> : null}
						</>
					) : null
				}
				pickStill={cover.hasStill ? (u, v) => cx.pick(u, v) : null}
				onPick={onPick}
				onPlace={placeAt}
			/>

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
 * Blender's still at the playhead, over its background frames and the app's look, covering them fully while it shows.
 * The same image stays while the next still after an edit decodes. While Blender works it dims a little toward the
 * view's background.
 */
const BlenderStill: React.FC<TBlenderStillProps> = (props) => {
	const { url, isShown, isBusy } = props;
	return (
		<div className="pointer-events-none absolute inset-0" style={{ visibility: isShown ? 'visible' : 'hidden' }}>
			<img alt="Blender preview at the playhead" src={url} draggable={false} className="absolute inset-0 h-full w-full" />
			{/* Over the opaque still, the same blend as the still at 85 % over the view's background */}
			{isBusy ? <div className="absolute inset-0 bg-[var(--canvas)]" style={{ opacity: 0.15 }} /> : null}
		</div>
	);
};

interface TBlenderStillProps {
	url: string;
	isShown: boolean;
	isBusy: boolean;
}

/**
 * Whether the viewer shows the background frames rather than Blender's still: always while playing, and while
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
}
