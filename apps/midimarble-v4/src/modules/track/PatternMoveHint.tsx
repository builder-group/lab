import { useFeatureState } from 'feature-react/state';
import { Music } from 'lucide-react';
import React from 'react';
import type { StudioCx } from '@/modules/studio';
import { moveVerdict, oneLine } from './bar';
import { GhostPiece } from './GhostLayer';
import type { TrackCx } from './TrackCx';

/**
 * Where a live Pattern being moved would stand: its pieces with the pointer, then where `propose` says, in the marble's
 * color. Where it doesn't fit, the ghost turns red and says why beside it, as the bar waits for the release. Nothing is on
 * the track yet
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
	const isOk = move.proposal == null || move.proposal.status === 'fits';
	return (
		<g className="mm-ghost-in" data-pattern-move={move.proposal?.status ?? 'asking'}>
			{move.shape.map((piece) => (
				<GhostPiece key={piece.pieceId} trackCx={trackCx} piece={piece} scale={camera.view.scale} isOk={isOk} color={color} />
			))}
		</g>
	);
};

/**
 * What a drop would do, by the pointer while a Pattern is dragged on the wall or along its row, as Figma shows a
 * measurement live: "Plays", or "Breaks 3 notes" in red, from `propose`. A drop that doesn't play changes nothing, so the
 * chip says it all and no notice follows
 */
export const PatternMoveChip: React.FC<{ cx: StudioCx }> = (props) => {
	const move = useFeatureState(props.cx.patterns.$move);
	const [pointer, setPointer] = React.useState<{ x: number; y: number } | null>(null);
	const isMoving = move != null;
	React.useEffect(() => {
		if (!isMoving) return undefined;
		const onMove = (event: PointerEvent): void => setPointer({ x: event.clientX, y: event.clientY });
		window.addEventListener('pointermove', onMove, true);
		return () => {
			window.removeEventListener('pointermove', onMove, true);
			setPointer(null);
		};
	}, [isMoving]);
	if (move == null || pointer == null) return null;
	const verdict = moveVerdict(move.proposal);
	return (
		<div className="mm-snap-chip mm-move-chip" data-tone={verdict.tone} style={{ left: pointer.x + 14, top: pointer.y + 16 }} role="status">
			{verdict.tone === 'good' ? <Music size={11} strokeWidth={2.2} /> : null}
			<span className="font-medium">{verdict.words}</span>
		</div>
	);
};

/**
 * Why a moved Pattern doesn't fit where it is, in the bar's place at the bottom of the wall while the drag goes on, as
 * the bar steps aside until release and the ghost may stand out of view
 */
export const PatternMoveReason: React.FC<{ trackCx: TrackCx }> = (props) => {
	const { trackCx } = props;
	const move = useFeatureState(trackCx.studio.patterns.$move);
	const proposal = move?.proposal;
	if (proposal == null || proposal.status === 'fits') return null;
	const words = oneLine(proposal.words?.replace(/ Nothing changed\.$/, '') ?? "Doesn't fit here");
	return (
		<div className="mm-snap-chip mm-move-reason" data-snapped={false} role="status">
			{words}
		</div>
	);
};
