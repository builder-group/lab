import { Type } from 'lucide-react';
import React from 'react';
import { screenTextClips, setDecorList } from '@/modules/scene';
import type { TDecor, TProject, TTime } from '@/modules/project';
import { anchoredAt, isTimeAnchor, roundStored, formatTime, toDecorKey } from '@/modules/project';
import { TEXT_ROW_KEY } from '../outline';
import type { StudioCx } from '../StudioCx';
import { TimeGutter } from './Ruler';
import { CAMERA_ROW_HEIGHT, HEADER_WIDTH } from './timeline-layout';

type TClipDrag = { decorId: string; edge: 'move' | 'in' | 'out'; originX: number; grab: number; start: number; end: number; moved: boolean };

/** Shortest clip the trim handles leave, in seconds */
const MIN_CLIP = 0.1;

/**
 * The Text track of the Film workspace, after Camera: each Text on the screen is a clip from its In to its Out, like a
 * title in Final Cut's timeline. Click selects the Text, dragging the clip moves it and dragging an edge trims it, each
 * as one undo step; an edge at a note or a Marker stays there, with the offset the drag gives it. Absent while no Text
 * is on the screen.
 */
export const TextRow: React.FC<TTextRowProps> = (props) => {
	const { cx, project, zoom, width, selection, timeAt } = props;
	const clips = screenTextClips(project);
	const [drag, setDrag] = React.useState<TClipDrag | null>(null);
	if (!clips.length) return null;
	const isSelected = clips.some((clip) => selection.includes(toDecorKey(clip.decorId)));

	function commit(next: TClipDrag, clip: { start: number; end: number }): void {
		const decor = project.film.decor.find((item) => item.id === next.decorId);
		if (decor == null) return;
		// An edge the drag didn't move keeps what it had; a moved one keeps its note or Marker, at a new offset
		const edge = (stored: TTime | undefined, seconds: number, isDefault: boolean): TTime | undefined => (isTimeAnchor(stored) ? anchoredAt(project, stored, seconds) : isDefault ? undefined : roundStored(seconds));
		const { in: start, out, ...rest } = decor;
		const value: TDecor = { ...rest };
		const nextIn = next.start !== clip.start ? edge(start, next.start, next.start <= 0) : start;
		const nextOut = next.end !== clip.end ? edge(out, next.end, next.end >= project.length) : out;
		if (nextIn != null) value.in = nextIn;
		if (nextOut != null) value.out = nextOut;
		cx.execute(setDecorList(project.film.decor.map((item) => (item.id === decor.id ? value : item))));
	}

	function dragTo(current: TClipDrag, clientX: number): TClipDrag {
		const clip = clips.find((item) => item.decorId === current.decorId);
		if (clip == null) return current;
		const time = timeAt(clientX);
		if (current.edge === 'in') return { ...current, start: Math.min(Math.max(0, time), clip.end - MIN_CLIP) };
		if (current.edge === 'out') return { ...current, end: Math.max(Math.min(project.length, time), clip.start + MIN_CLIP) };
		const length = clip.end - clip.start;
		const start = Math.min(Math.max(0, time - current.grab), project.length - length);
		return { ...current, start, end: start + length };
	}

	return (
		<div className="flex shrink-0" style={{ height: CAMERA_ROW_HEIGHT }}>
			<div
				className="mm-track-header sticky left-0 z-20 flex shrink-0 items-center gap-1.5 border-r border-b border-[var(--separator)] pr-2.5 pl-5"
				style={{ width: HEADER_WIDTH }}
				data-selected={isSelected}
				data-track={TEXT_ROW_KEY}
				onClick={() => cx.$selection.set(clips.map((clip) => toDecorKey(clip.decorId)))}
			>
				<span className="mm-song-icon">
					<Type size={12} strokeWidth={1.75} />
				</span>
				<span className="min-w-0 flex-1 truncate font-medium">Text</span>
				<span className="shrink-0 text-[11px] text-[var(--text-secondary)] tabular-nums">{clips.length === 1 ? '1 Text' : `${clips.length} Texts`}</span>
			</div>
			<TimeGutter />
			<div
				className="relative flex-1 border-b border-[var(--separator)]"
				style={{ minWidth: width }}
				aria-label="Text clips"
				onPointerDown={(event) => {
					if (event.button !== 0 || event.target !== event.currentTarget || event.shiftKey) return;
					cx.$selection.set([]);
				}}
			>
				{clips.map((clip, index) => {
					const key = toDecorKey(clip.decorId);
					const isClipSelected = selection.includes(key);
					const span = drag?.decorId === clip.decorId ? drag : clip;
					// Overlapping Texts stack in two rows so each stays clickable
					const top = clips.slice(0, index).some((other) => other.end > clip.start && other.start < clip.end) ? 15 : 4;
					const onEdgeDown = (edge: TClipDrag['edge']) => (event: React.PointerEvent<HTMLElement>) => {
						if (event.button !== 0) return;
						event.stopPropagation();
						if (event.shiftKey) {
							cx.$selection.set(isClipSelected ? selection.filter((item) => item !== key) : [...selection, key]);
							return;
						}
						event.currentTarget.setPointerCapture(event.pointerId);
						cx.$selection.set([key]);
						setDrag({ decorId: clip.decorId, edge, originX: event.clientX, grab: timeAt(event.clientX) - clip.start, start: clip.start, end: clip.end, moved: false });
					};
					const onMove = (event: React.PointerEvent<HTMLElement>): void => {
						if (drag?.decorId !== clip.decorId) return;
						const moved = drag.moved || Math.abs(event.clientX - drag.originX) > 2;
						if (moved) setDrag({ ...dragTo(drag, event.clientX), moved });
					};
					const onUp = (): void => {
						if (drag?.decorId !== clip.decorId) return;
						setDrag(null);
						if (drag.moved && (drag.start !== clip.start || drag.end !== clip.end)) commit(drag, clip);
					};
					return (
						<div
							key={clip.decorId}
							role="button"
							tabIndex={-1}
							className="mm-title-clip absolute z-10 flex h-[13px] cursor-grab items-center overflow-hidden rounded-[3px] px-1.5 text-[10px] leading-none whitespace-nowrap"
							data-selected={isClipSelected}
							style={{ left: span.start * zoom, width: Math.max(4, (span.end - span.start) * zoom), top }}
							title={`${clip.text} · ${formatTime(span.start)} to ${formatTime(span.end)}`}
							aria-label={`Text ${clip.text} from ${formatTime(span.start)} to ${formatTime(span.end)}`}
							aria-pressed={isClipSelected}
							onPointerDown={onEdgeDown('move')}
							onPointerMove={onMove}
							onPointerUp={onUp}
							onPointerCancel={() => setDrag(null)}
						>
							<span className="pointer-events-none truncate">{clip.text}</span>
							{(['in', 'out'] as const).map((edge) => (
								<span
									key={edge}
									className="mm-title-clip-edge"
									data-edge={edge}
									onPointerDown={onEdgeDown(edge)}
									// The clip itself handles move and up too, so the edge keeps them to itself
									onPointerMove={(event) => {
										event.stopPropagation();
										onMove(event);
									}}
									onPointerUp={(event) => {
										event.stopPropagation();
										onUp();
									}}
								/>
							))}
						</div>
					);
				})}
			</div>
		</div>
	);
};

interface TTextRowProps {
	cx: StudioCx;
	project: TProject;
	zoom: number;
	width: number;
	selection: string[];
	timeAt: (clientX: number) => number;
}
