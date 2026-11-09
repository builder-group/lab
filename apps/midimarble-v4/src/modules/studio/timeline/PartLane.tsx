import { useFeatureState } from 'feature-react/state';
import { AudioLines, Drum, Guitar, Mic, Piano } from 'lucide-react';
import React from 'react';
import { openContextMenu } from '@/components';
import { BACKING_COLOR, partCountWords, partMixId, partNotes } from '@/modules/music';
import { BACKING_ID, formatTime, noteName, type THit, type TProject, type TSong, type TSongPart, toHitKey } from '@/modules/project';
import { isNoteSelection, playedByMenu } from '@/modules/track';
import { partMenu } from '../menus';
import type { StudioCx } from '../StudioCx';
import { MixToggles } from './MixToggles';
import { TimeGutter } from './Ruler';
import { Waveform } from './SongTrack';
import { HEADER_WIDTH, PART_LANE_HEIGHT } from './timeline-layout';

/**
 * One part of a split recording, a lane under its song as Logic shows a Stem Splitter's parts: the part's waveform with
 * its notes on top, by pitch within the part's range like a small piano roll, the drums as hits. Notes are in the
 * marble's color once handed over and Backing's gray before. Click selects a note, Shift-click adds it and dragging on
 * empty space selects a box of them; number keys or the menu hand them over, as anywhere. Mute and Solo listen to the
 * part alone or without it; the right-click menu offers Give Part a Marble.
 */
export const PartLane: React.FC<TPartLaneProps> = (props) => {
	const { cx, project, song, part, zoom, width, selection } = props;
	const peaks = useFeatureState(cx.sources.$partPeaks)[part.audio];
	const isMuted = useFeatureState(cx.$mix).muted.includes(partMixId(song.id, part.id));
	const ref = React.useRef<HTMLDivElement>(null);
	const [box, setBox] = React.useState<TBox | null>(null);
	const notes = React.useMemo(() => laneNotes(project, song, part), [project, song, part]);
	const range = React.useMemo(() => pitchRange(notes), [notes]);
	const selected = React.useMemo(() => new Set(selection), [selection]);
	const noteHeight = part.kind === 'drums' ? DRUM_HEIGHT : NOTE_HEIGHT;
	const inBacking = notes.filter((note) => note.ownerId === BACKING_ID).length;
	const details = [partCountWords(part, notes.length), inBacking < notes.length ? `${notes.length - inBacking} on marbles` : null].filter(Boolean).join(' · ');

	React.useEffect(() => {
		void cx.sources.loadPartPeaks(song, part);
	}, [cx, song, part]);

	function top(note: TLaneNote): number {
		if (part.kind === 'drums' || note.hit.pitch == null || range.high === range.low) return (PART_LANE_HEIGHT - 1 - noteHeight) / 2;
		return PAD + ((range.high - note.hit.pitch) / (range.high - range.low)) * (PART_LANE_HEIGHT - 1 - PAD * 2 - noteHeight);
	}

	function selectNote(note: TLaneNote, event: React.PointerEvent): void {
		if (event.button !== 0) return;
		event.stopPropagation();
		if (event.shiftKey) cx.$selection.set(selected.has(note.key) ? selection.filter((key) => key !== note.key) : [...selection, note.key]);
		else cx.$selection.set([note.key]);
	}

	function openNoteMenu(note: TLaneNote, event: React.MouseEvent): void {
		event.stopPropagation();
		const keys = selected.has(note.key) ? selection : [note.key];
		if (!selected.has(note.key)) cx.$selection.set(keys);
		const name = note.hit.pitch != null && part.kind !== 'drums' ? `${noteName(note.hit.pitch)} · ` : '';
		openContextMenu(event, [{ section: `${name}${formatTime(note.hit.time)}` }, { label: 'Go to Note', onSelect: () => cx.$playhead.set(note.hit.time) }, 'separator', ...playedByMenu(cx, keys)]);
	}

	function openLaneMenu(event: React.MouseEvent): void {
		const handing = isNoteSelection(selection) && notes.some((note) => selected.has(note.key)) ? [...playedByMenu(cx, selection), 'separator' as const] : [];
		openContextMenu(event, [...handing, ...partMenu(cx, song, part)]);
	}

	function point(event: React.PointerEvent): { x: number; y: number } {
		const rect = ref.current?.getBoundingClientRect();
		return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
	}

	const handlers = {
		onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
			if (event.button !== 0 || (event.target as HTMLElement).closest('button') != null) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			const start = point(event);
			setBox({ from: start, to: start });
		},
		onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
			if (box != null) setBox({ ...box, to: point(event) });
		},
		onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => {
			if (box == null) return;
			setBox(null);
			const rect = boxRect(box);
			if (rect.width < 3 && rect.height < 3) {
				if (!event.shiftKey) cx.$selection.set([]);
				return;
			}
			const keys = notes
				.filter((note) => {
					const x = note.hit.time * zoom;
					const y = top(note) + noteHeight / 2;
					return x >= rect.left && x <= rect.left + rect.width && y >= rect.top && y <= rect.top + rect.height;
				})
				.map((note) => note.key);
			cx.$selection.set(event.shiftKey ? [...new Set([...selection, ...keys])] : keys);
		}
	};

	const Icon = PART_ICONS[part.id] ?? AudioLines;
	return (
		<div className="flex shrink-0" style={{ height: PART_LANE_HEIGHT }}>
			<div
				className="mm-track-header sticky left-0 z-20 flex shrink-0 items-center gap-1.5 border-r border-b border-[var(--separator)] pr-2"
				style={{ width: HEADER_WIDTH, paddingLeft: PART_INDENT }}
				data-muted={isMuted}
				onContextMenu={(event) => openContextMenu(event, partMenu(cx, song, part))}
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
			<div
				ref={ref}
				className="mm-song-row relative flex-1 overflow-hidden border-b border-[var(--separator)]"
				style={{ minWidth: width }}
				aria-label={`${part.name} notes`}
				{...handlers}
				onContextMenu={openLaneMenu}
			>
				{peaks != null ? <Waveform analysis={peaks} offset={song.start} zoom={zoom} height={PART_LANE_HEIGHT - 1} isFaint /> : null}
				{notes.map((note) => {
					const isSelected = selected.has(note.key);
					const label = `${note.hit.pitch != null && part.kind !== 'drums' ? `${noteName(note.hit.pitch)} at ` : ''}${formatTime(note.hit.time)}, ${note.ownerName}`;
					return (
						<button
							key={note.key}
							className="mm-part-note"
							data-selected={isSelected}
							data-backing={note.ownerId === BACKING_ID}
							aria-label={label}
							aria-pressed={isSelected}
							title={label}
							style={{
								left: note.hit.time * zoom - (part.kind === 'drums' ? 1 : 0),
								width: part.kind === 'drums' ? 2 : Math.max(3, Math.min(note.hit.duration ?? 0.1, 4) * zoom),
								top: top(note),
								height: noteHeight,
								['--row-color' as string]: note.color
							}}
							onPointerDown={(event) => selectNote(note, event)}
							onContextMenu={(event) => openNoteMenu(note, event)}
							type="button"
						/>
					);
				})}
				{box != null ? <span className="pointer-events-none absolute z-10 rounded-[3px] border border-[var(--accent-strong)] bg-[var(--selection)]" style={boxRect(box)} /> : null}
			</div>
		</div>
	);
};

interface TPartLaneProps {
	cx: StudioCx;
	project: TProject;
	song: TSong;
	part: TSongPart;
	zoom: number;
	width: number;
	selection: string[];
}

// Lanes sit under their song, indented past its disclosure
const PART_INDENT = 30;
const PAD = 5;
const NOTE_HEIGHT = 3;
const DRUM_HEIGHT = 14;

const PART_ICONS: Record<string, typeof Mic> = { vocals: Mic, drums: Drum, guitar: Guitar, piano: Piano };

interface TLaneNote {
	key: string;
	ownerId: string;
	ownerName: string;
	color: string;
	hit: THit;
}

/** The part's notes with who holds them: Backing gray, a marble its color */
function laneNotes(project: TProject, song: TSong, part: TSongPart): TLaneNote[] {
	const marbles = new Map(project.marbles.map((marble) => [marble.id, marble]));
	return partNotes(project, song.id, part.id).map(({ ownerId, hit }) => {
		const marble = marbles.get(ownerId);
		return { key: toHitKey(ownerId, hit.id), ownerId, ownerName: marble?.name ?? 'Backing', color: marble?.labelColor ?? BACKING_COLOR, hit };
	});
}

function pitchRange(notes: readonly TLaneNote[]): { low: number; high: number } {
	const pitches = notes.flatMap((note) => (note.hit.pitch != null ? [note.hit.pitch] : []));
	return pitches.length ? { low: Math.min(...pitches), high: Math.max(...pitches) } : { low: 60, high: 60 };
}

interface TBox {
	from: { x: number; y: number };
	to: { x: number; y: number };
}

function boxRect(box: TBox): { left: number; top: number; width: number; height: number } {
	return { left: Math.min(box.from.x, box.to.x), top: Math.min(box.from.y, box.to.y), width: Math.abs(box.to.x - box.from.x), height: Math.abs(box.to.y - box.from.y) };
}
