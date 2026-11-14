import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { FilmCameraCache, sampleCameraTrack, type TCameraPose } from '@/modules/camera';
import { decorExtent, decorItem, defaultTextColor, type TDecorSource } from '@/modules/scene';
import type { StudioCx } from '@/modules/studio';
import { AppLookDecorShape } from './AppLookDecorShape';
import { textSize } from './film-commands';
import { imageToWall, wallFrameMatrix } from './image-to-wall';

/**
 * What a drop or a click would place, under the pointer over Film's preview: Decor dragged out of Insert, or armed by a
 * tile or T. It is the app's look of the item, see-through, at its real size through the film camera at the same point
 * the drop and the click read, so it sits where the item lands, over Solid and Rendered alike. A move only sets its
 * transform, so nothing renders per frame. Burst, Color Wash and Particles have no place, so no ghost.
 */
export const DecorGhost: React.FC<TDecorGhostProps> = (props) => {
	const { studio, rootRef } = props;
	const dragging = useFeatureState(studio.film.$dragging);
	const placing = useFeatureState(studio.film.$placing);
	const source: TDecorSource | 'text' | null = dragging ?? placing;
	const svgRef = React.useRef<SVGSVGElement>(null);
	const shapeRef = React.useRef<SVGGElement>(null);
	const item = source != null && source !== 'text' ? decorItem(source.source) : null;
	const hasPlace = source != null && item?.effect == null;
	const [cameras] = React.useState(() => new FilmCameraCache());
	const [textHeight, setTextHeight] = React.useState<number | null>(null);

	React.useEffect(() => {
		const root = rootRef.current;
		if (root == null || !hasPlace) return;
		const svg = svgRef.current;
		const shape = shapeRef.current;
		if (svg == null || shape == null) return;
		let pose: { key: unknown[]; value: TCameraPose | null } | null = null;

		// The film camera at the playhead, as placing reads it, sampled again only when the run or the playhead changes
		function cameraPose(): TCameraPose | null {
			const project = studio.project;
			const result = studio.simulation.$result.get();
			if (project == null || result == null) return null;
			const key = [project, result, studio.$playhead.get()];
			if (pose == null || key.some((value, index) => value !== pose?.key[index])) {
				const track = cameras.at(project, result, null).track;
				pose = { key, value: track != null ? sampleCameraTrack(track, studio.$playhead.get()) : null };
			}
			return pose.value;
		}

		function hide(): void {
			svg?.setAttribute('visibility', 'hidden');
		}

		function move(event: PointerEvent | DragEvent): void {
			const project = studio.project;
			const preview = event.target instanceof Element ? event.target.closest('.mm-preview') : null;
			const camera = cameraPose();
			if (project == null || preview == null || camera == null || svg == null || shape == null) return hide();
			const rect = preview.getBoundingClientRect();
			const origin = root?.getBoundingClientRect();
			if (origin == null || rect.width <= 0 || rect.height <= 0) return hide();
			const aspect = project.format.width / project.format.height;
			const center = imageToWall(camera, aspect, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
			const matrix = center != null ? wallFrameMatrix(camera, aspect, rect, center) : null;
			if (matrix == null) return hide();
			Object.assign(svg.style, { left: `${rect.left - origin.left}px`, top: `${rect.top - origin.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
			shape.setAttribute('transform', matrix);
			svg.setAttribute('visibility', 'visible');
			if (source === 'text') {
				// A new Text's letters follow the frame's height on the wall, as placing it sizes them
				const [top, bottom] = [imageToWall(camera, aspect, 0.5, 0), imageToWall(camera, aspect, 0.5, 1)];
				setTextHeight(textSize(top != null && bottom != null ? Math.hypot(top.x - bottom.x, top.y - bottom.y) : 0.5));
			}
		}

		function leave(event: PointerEvent | DragEvent): void {
			if (!(event.relatedTarget instanceof Node) || !root?.contains(event.relatedTarget)) hide();
		}

		hide();
		root.addEventListener('pointermove', move);
		root.addEventListener('dragover', move);
		root.addEventListener('pointerleave', leave);
		root.addEventListener('dragleave', leave);
		root.addEventListener('drop', hide);
		return () => {
			root.removeEventListener('pointermove', move);
			root.removeEventListener('dragover', move);
			root.removeEventListener('pointerleave', leave);
			root.removeEventListener('dragleave', leave);
			root.removeEventListener('drop', hide);
		};
	}, [rootRef, studio, cameras, source, hasPlace]);

	if (!hasPlace) return null;
	const project = studio.project;
	return (
		<svg ref={svgRef} className="mm-scene pointer-events-none absolute z-20 overflow-hidden rounded-md" visibility="hidden" aria-hidden data-decor-ghost>
			<g ref={shapeRef} opacity={0.55}>
				{source === 'text' ? (
					textHeight != null && project != null ? (
						<text x={0} y={0} fill={defaultTextColor(project.film)} fontSize={textHeight} fontWeight={700} textAnchor="middle" dominantBaseline="central" style={{ fontFamily: '-apple-system, "Helvetica Neue", sans-serif' }}>
							Text
						</text>
					) : null
				) : source != null ? (
					<AppLookDecorShape decor={{ key: 'ghost', item, matrix: '', opacity: 1, extent: decorExtent({ source: source.source, scale: 1, ...(source.footprint != null ? { footprint: source.footprint } : {}) }) }} />
				) : null}
			</g>
		</svg>
	);
};

interface TDecorGhostProps {
	studio: StudioCx;
	/** Film's viewer, around whichever preview shows, whose pointer and drag events move the ghost */
	rootRef: React.RefObject<HTMLDivElement | null>;
}
