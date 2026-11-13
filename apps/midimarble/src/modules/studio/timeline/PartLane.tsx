import { useFeatureState } from 'feature-react/state';
import { AudioLines, Drum, Guitar, Mic, Piano } from 'lucide-react';
import React from 'react';
import { openContextMenu } from '@/components';
import { isPartNoteShown, partCountWords, partMixId, partNoteTime, partNotesTakenBy, takenCount } from '@/modules/music';
import { formatTime, noteName, type TProject, type TSong, type TSongPart, toPartNoteKey } from '@/modules/project';
import { noteMenu, partMenu } from '../menus';
import type { StudioCx } from '../StudioCx';
import { MixToggles } from './MixToggles';
import { boxPartNotes, clickPartNote } from './part-selection';
import { TimeGutter } from './Ruler';
import { Waveform } from './SongTrack';
import { HEADER_WIDTH, PART_LANE_HEIGHT } from './timeline-layout';

/**
 * One part of a split recording, a lane under its song as Logic shows a Stem Splitter's parts: the part's waveform with
 * the notes it suggests on top as ticks, by pitch within the part's range like a small piano roll, the drums as hits:
 * faint, or in a marble's color once that marble plays the same note. The notes select as a marble's do, a click, ⇧-click
 * or a time marquee within this lane, and are handed over from their right-click menu or 1 to 9, one marble at most playing each; they are
 * read-only, so nothing drags, adds or deletes them. Mute and Solo listen to the part alone or without it; the lane's own
 * right-click menu offers Give Part a Marble. Show Part Notes in the timeline's menu hides the ticks, leaving the waveforms.
 */
export const PartLane: React.FC<TPartLaneProps> = (props) => {
	const { cx, project, song, preview, part, zoom, width, selection, timeAt } = props;
	// While the song's end is dragged the lane follows it, as a clip's linked audio does; who plays a note stays the song's
	const drawn = preview ?? song;
	const peaks = useFeatureState(cx.sources.$partPeaks)[part.audio];
	const isMuted = useFeatureState(cx.$mix).muted.includes(partMixId(song.id, part.id));
	const isShowingNotes = useFeatureState(cx.$partNotes);
	const takenBy = React.useMemo(() => partNotesTakenBy(project, song, part), [project, song, part]);
	const keys = React.useMemo(() => part.notes.map((note) => toPartNoteKey(song.id, part.id, note)), [song.id, part]);
	const laneKeys = React.useMemo(() => new Set(keys), [keys]);
	const range = React.useMemo(() => pitchRange(part), [part]);
	const [box, setBox] = React.useState<{ from: number; to: number } | null>(null);
	const selected = new Set(selection);
	const noteHeight = part.kind === 'drums' ? DRUM_HEIGHT : NOTE_HEIGHT;
	const isShownAt = (index: number): boolean => {
		const note = part.notes[index];
		return note != null && isPartNoteShown(drawn, note);
	};
	const taken = takenCount(takenBy.filter((_marble, index) => isShownAt(index)));
	const details = [partCountWords(part, part.notes.filter((_note, index) => isShownAt(index)).length), taken > 0 ? `${taken} on marbles` : null].filter(Boolean).join(' · ');

	// Empty space draws a time marquee over the lane's notes, as on a marble's row; a click there clears the selection
	const marquee = {
		onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
			if (event.button !== 0 || (event.target as HTMLElement).closest('button') != null) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			const time = timeAt(event.clientX);
			setBox({ from: time, to: time });
		},
		onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
			if (box != null) setBox({ ...box, to: timeAt(event.clientX) });
		},
		onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => {
			if (box == null) return;
			setBox(null);
			if (Math.abs(box.to - box.from) * zoom < 3 || !isShowingNotes) {
				if (!event.shiftKey) cx.$selection.set([]);
				return;
			}
			cx.$selection.set(boxPartNotes(song, part, selection, box.from, box.to, event.shiftKey));
		}
	};

	React.useEffect(() => {
		void cx.sources.loadPartPeaks(song, part);
	}, [cx, song, part]);

	function top(pitch: number | undefined): number {
		if (part.kind === 'drums' || pitch == null || range.high === range.low) return (PART_LANE_HEIGHT - 1 - noteHeight) / 2;
		return PAD + ((range.high - pitch) / (range.high - range.low)) * (PART_LANE_HEIGHT - 1 - PAD * 2 - noteHeight);
	}

	const openMenu = (event: React.MouseEvent): void => openContextMenu(event, partMenu(cx, song, part));
	const Icon = PART_ICONS[part.id] ?? AudioLines;
	return (
		<div className="flex shrink-0" style={{ height: PART_LANE_HEIGHT }}>
			<div
				className="mm-track-header sticky left-0 z-20 flex shrink-0 items-center gap-1.5 border-r border-b border-[var(--separator)] pr-2"
				style={{ width: HEADER_WIDTH, paddingLeft: PART_INDENT }}
				data-muted={isMuted}
				onContextMenu={openMenu}
				title={part.name}
			>
				<span className="mm-song-icon">
					<Icon size={11} strokeWidth={1.75} />
				</span>
				<span className="flex min-w-0 flex-1 flex-col leading-tight">
					<span className="mm-track-title truncate font-medium">{part.name}</span>
					<span className="truncate text-[11px] text-[var(--text-secondary)]">{details}</span>
				</span>
				<MixToggles cx={cx} id={partMixId(song.id, part.id)} name={part.name} />
			</div>
			<TimeGutter />
			<div className="mm-song-row relative flex-1 overflow-hidden border-b border-[var(--separator)]" style={{ minWidth: width }} aria-label={`${part.name} notes`} onContextMenu={openMenu} {...marquee}>
				{peaks != null ? <Waveform analysis={peaks} offset={drawn.start} zoom={zoom} height={PART_LANE_HEIGHT - 1} isFaint part={{ from: drawn.trimStart ?? 0, to: drawn.trimEnd ?? Infinity }} /> : null}
				{(isShowingNotes ? part.notes : []).map((note, index) => {
					// A part trims with its song, as a clip's linked audio does: the notes outside its trim come back with the edge
					if (!isShownAt(index)) return null;
					const marble = takenBy[index];
					// The splitter makes one strike of notes within 60 ms, so a time and pitch name one note
					const key = keys[index] ?? '';
					const time = partNoteTime(drawn, note);
					const end = drawn.trimEnd == null ? Infinity : drawn.start + drawn.trimEnd;
					const isSelected = selected.has(key);
					return (
						<button
							key={key}
							aria-label={`Note ${index + 1}${note.pitch != null ? ` ${noteName(note.pitch)}` : ''} at ${formatTime(time)}`}
							aria-pressed={isSelected}
							className="mm-part-note"
							data-taken={marble != null}
							data-selected={isSelected}
							style={{
								left: time * zoom - (part.kind === 'drums' ? 1 : 0),
								width: part.kind === 'drums' ? 2 : Math.max(3, Math.min(note.duration ?? 0.1, 4, end - time) * zoom),
								top: top(note.pitch),
								height: noteHeight,
								...(marble != null ? { ['--row-color' as string]: marble.labelColor } : {})
							}}
							title={`${part.name} · Note ${index + 1}${note.pitch != null ? ` · ${noteName(note.pitch)}` : ''} · ${formatTime(time)}${marble != null ? ` · played by ${marble.name}` : ''}`}
							onPointerDown={(event) => {
								if (event.button !== 0) return;
								event.stopPropagation();
								cx.$selection.set(clickPartNote(selection, laneKeys, key, event.shiftKey));
							}}
							onContextMenu={(event) => {
								event.stopPropagation();
								if (!isSelected) cx.$selection.set([key]);
								openContextMenu(event, noteMenu(cx, key));
							}}
							type="button"
						/>
					);
				})}
				{box != null ? (
					<span
						className="pointer-events-none absolute top-1 bottom-1 z-10 rounded-[3px] border border-[var(--accent-strong)] bg-[var(--selection)]"
						style={{ left: Math.min(box.from, box.to) * zoom, width: Math.abs(box.to - box.from) * zoom }}
					/>
				) : null}
			</div>
		</div>
	);
};

interface TPartLaneProps {
	cx: StudioCx;
	project: TProject;
	song: TSong;
	// The song as a dragged end will leave it, moved and trimmed
	preview?: TSong | undefined;
	part: TSongPart;
	zoom: number;
	width: number;
	selection: string[];
	timeAt: (clientX: number) => number;
}

// Lanes sit under their song, indented past its disclosure
const PART_INDENT = 30;
const PAD = 5;
const NOTE_HEIGHT = 3;
const DRUM_HEIGHT = 14;

const PART_ICONS: Record<string, typeof Mic> = { vocals: Mic, drums: Drum, guitar: Guitar, piano: Piano };

function pitchRange(part: Pick<TSongPart, 'notes'>): { low: number; high: number } {
	const pitches = part.notes.flatMap((note) => (note.pitch != null ? [note.pitch] : []));
	return pitches.length ? { low: Math.min(...pitches), high: Math.max(...pitches) } : { low: 60, high: 60 };
}
