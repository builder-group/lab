import { useFeatureState } from 'feature-react/state';
import { Music } from 'lucide-react';
import React from 'react';
import type { TResolvedPiece } from '@/modules/simulation';
import type { StudioCx } from '@/modules/studio';
import { moveReason, moveVerdict } from './bar';
import { GhostPiece } from './GhostLayer';
import type { TrackCx } from './TrackCx';

/**
 * Where a live Pattern being moved would stand: its pieces with the pointer, then every piece where `propose` says, in
 * the marble's color. Where it doesn't fit, the pieces that don't play turn red and the chip by the pointer says why, as
 * the bar waits for the release. Nothing is on the track yet
 */
export const PatternMoveHint: React.FC<{ trackCx: TrackCx }> = (props) => {
	const { trackCx } = props;
	const move = useFeatureState(trackCx.studio.patterns.$move);
	const camera = useFeatureState(trackCx.$camera);
	useFeatureState(trackCx.$viewport);
	if (move == null) return null;
	const project = trackCx.studio.project;
	const group = project?.track.groups.find((item) => item.id === move.groupId);
	const color = project?.marbles.find((marble) => marble.id === group?.marbleId)?.labelColor ?? 'var(--text)';
	return (
		<g className="mm-ghost-in" data-pattern-move={move.proposal?.status ?? 'asking'}>
			{move.shape.map((piece) => (
				<GhostPiece key={piece.pieceId} trackCx={trackCx} piece={piece} scale={camera.view.scale} isOk={!move.misfits.has(piece.pieceId)} color={color} />
			))}
		</g>
	);
};

/**
 * What a drop would do, by the pointer while a Pattern is dragged on the wall or along its row, as Figma shows a
 * measurement and Logic a drag's help tag: "Plays", or "Breaks 3 notes" in red with one short line on why, from
 * `propose`. A drop that doesn't play changes nothing, so the chip says it all and no notice follows. Near the wall's
 * right edge it sits left of the pointer, so it stays on the wall and never over the inspector; in the strip it sits above,
 * right of the pointer unless the window's edge is near, so it never covers the track headers
 */
export const PatternMoveChip: React.FC<{ cx: StudioCx }> = (props) => {
	const move = useFeatureState(props.cx.patterns.$move);
	// Along the row it sits above the strip, like Logic's help tag above a dragged region, so it never covers the notes it judges
	const isAlongRow = useFeatureState(props.cx.$isStripDragging);
	const trackCx = useFeatureState(props.cx.$trackCx);
	const [pointer, setPointer] = React.useState<{ x: number; y: number } | null>(null);
	// Where the pointer last was, so a chip that appears after the pointer stopped, as along the row, shows at once
	const lastPointerRef = React.useRef<{ x: number; y: number } | null>(null);
	const ref = React.useRef<HTMLDivElement>(null);
	// Left of the pointer near the right edge, and the least left edge: right of the tool rail on the wall, so it never covers the tools
	const [place, setPlace] = React.useState({ isLeft: false, leftmost: 0, width: 0 });
	const isMoving = move != null;
	React.useEffect(() => {
		const onMove = (event: PointerEvent): void => {
			lastPointerRef.current = { x: event.clientX, y: event.clientY };
		};
		window.addEventListener('pointermove', onMove, true);
		window.addEventListener('pointerdown', onMove, true);
		return () => {
			window.removeEventListener('pointermove', onMove, true);
			window.removeEventListener('pointerdown', onMove, true);
		};
	}, []);
	React.useLayoutEffect(() => {
		const chip = ref.current;
		const wall = chip?.closest('main') ?? document.querySelector('main');
		if (chip == null || wall == null || pointer == null) return;
		// Along the row the timeline runs to the window's edge, so it stays right of the pointer, clear of the rows' Mute and Solo
		const right = isAlongRow ? window.innerWidth : wall.getBoundingClientRect().right;
		const leftmost = isAlongRow ? 8 : (document.querySelector('.mm-tool-rail')?.getBoundingClientRect().right ?? wall.getBoundingClientRect().left) + 8;
		setPlace({ isLeft: pointer.x + 14 + chip.offsetWidth > right - 8, leftmost, width: chip.offsetWidth });
	}, [pointer, move, isAlongRow]);
	React.useEffect(() => {
		if (!isMoving) return undefined;
		setPointer(lastPointerRef.current);
		const onMove = (event: PointerEvent): void => setPointer({ x: event.clientX, y: event.clientY });
		window.addEventListener('pointermove', onMove, true);
		return () => {
			window.removeEventListener('pointermove', onMove, true);
			setPointer(null);
		};
	}, [isMoving]);
	if (move == null || pointer == null) return null;
	const verdict = moveVerdict(move.proposal);
	const reason = moveReason(move.proposal);
	const off = isAlongRow || trackCx == null ? null : offWall(trackCx, move.shape, move.misfits);
	const top = isAlongRow ? pointer.y - 16 : pointer.y + 16;
	const left = Math.max(place.leftmost, place.isLeft ? pointer.x - 14 - place.width : pointer.x + 14);
	const transform = isAlongRow ? 'translateY(-100%)' : '';
	return (
		<div ref={ref} className="mm-snap-chip mm-move-chip" data-tone={verdict.tone} style={{ left, top, ...(transform !== '' ? { transform } : {}) }} role="status">
			{verdict.tone === 'good' ? <Music size={11} strokeWidth={2.2} /> : null}
			<span className="font-medium">{verdict.words}</span>
			{reason != null ? <span className="mm-move-chip-reason">{reason}</span> : null}
			{off != null ? (
				<span className="mm-move-chip-reason" data-tone={off.isMisfit ? 'bad' : undefined}>
					{off.words}
				</span>
			) : null}
		</div>
	);
};

/**
 * Where the ghost's pieces off the wall are, as the chip says it under its verdict: "1 more above", "2 more below", in red
 * when one of them won't play. Figma shows a whole dragged selection; at a readable zoom a tall Pattern can't, so the chip
 * points to the rest
 */
function offWall(trackCx: TrackCx, shape: readonly TResolvedPiece[], misfits: ReadonlySet<string>): { words: string; isMisfit: boolean } | null {
	const { height } = trackCx.$viewport.get();
	const above = shape.filter((piece) => trackCx.toScreen(piece.position).y < 0);
	const below = shape.filter((piece) => trackCx.toScreen(piece.position).y > height);
	if (above.length === 0 && below.length === 0) return null;
	const words = [above.length > 0 ? `${above.length} more above` : null, below.length > 0 ? `${below.length} more below` : null].filter((item) => item != null).join(', ');
	return { words, isMisfit: [...above, ...below].some((piece) => misfits.has(piece.pieceId)) };
}
