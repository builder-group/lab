import { useFeatureState } from 'feature-react/state';
import { Anchor } from 'lucide-react';
import React from 'react';
import { MenuButton, TextField, type TMenuEntry } from '@/components';
import { anchoredAt, anchorLabel, formatTime, isTimeAnchor, parseTime, roundStored, type TProject, type TTime, type TTimeAnchor } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';

/** A note this near the playhead, in seconds, is the one "Note at Playhead" means */
const NOTE_REACH = 0.25;

/** The note nearest the playhead, any marble's or Backing's, within `NOTE_REACH` */
function noteAtPlayhead(project: TProject, playhead: number): { hitId: string; time: number } | null {
	let nearest: { hitId: string; time: number } | null = null;
	for (const hits of [...project.marbles.map((marble) => marble.hits), ...project.songs.map((song) => song.backing)]) {
		for (const hit of hits) {
			if (Math.abs(hit.time - playhead) > NOTE_REACH) continue;
			if (nearest == null || Math.abs(hit.time - playhead) < Math.abs(nearest.time - playhead)) nearest = { hitId: hit.id, time: hit.time };
		}
	}
	return nearest;
}

/**
 * One time of the film, the same for Decor's In and Out and a Shot: type it in seconds, or tie it to a Marker or the note
 * at the playhead from the anchor menu, as Final Cut connects a clip and Logic snaps to a marker. A tied time moves with
 * its note or Marker; typing then sets how far after it. The line under the field says what it is tied to.
 */
export const TimeField: React.FC<TTimeFieldProps> = (props) => {
	const { cx, project, id, label, name, value, seconds, onChange } = props;
	const playhead = useFeatureState(cx.$playhead);
	// A typed time the edit refuses shows the time it had again
	const [resetKey, setResetKey] = React.useState(0);
	const anchor = isTimeAnchor(value) ? value : null;
	const tied = anchorLabel(project, value, formatTime);
	const note = noteAtPlayhead(project, playhead);

	function change(time: TTime): void {
		if (!onChange(time)) setResetKey((key) => key + 1);
	}

	function commit(typed: string): void {
		const parsed = parseTime(typed);
		if (parsed == null) {
			setResetKey((key) => key + 1);
			return;
		}
		change(anchor != null ? anchoredAt(project, anchor, parsed) : roundStored(Math.max(0, parsed)));
	}

	const isAt = (target: TTimeAnchor): boolean => anchor != null && JSON.stringify({ ...anchor, offset: 0 }) === JSON.stringify({ ...target, offset: 0 });
	const items: TMenuEntry[] = [
		{ label: 'Time', title: 'Stays at its seconds', checked: anchor == null, onSelect: () => change(roundStored(seconds)) },
		'separator',
		{
			label: note != null ? `Note at Playhead · ${formatTime(note.time)}` : 'Note at Playhead',
			title: note != null ? 'Moves with this note' : 'Put the playhead on a note first',
			disabled: note == null,
			checked: anchor != null && 'hitId' in anchor && note != null && isAt({ hitId: note.hitId }),
			onSelect: () => (note != null ? change({ hitId: note.hitId }) : undefined)
		},
		...(project.markers.length > 0 ? [{ section: 'Marker' }] : []),
		...project.markers.map(
			(marker): TMenuEntry => ({ label: `${marker.name} · ${formatTime(marker.time)}`, title: 'Moves with this Marker', checked: isAt({ markerId: marker.id }), onSelect: () => change({ markerId: marker.id }) })
		)
	];

	return (
		<>
			<TextField key={`${id}-${resetKey}`} id={id} label={label} name={name} value={formatTime(seconds)} span={2} onCommit={commit}>
				<MenuButton
					className="mm-icon-button"
					title={tied != null ? `At ${tied}. Choose what this time moves with` : 'Choose a note or Marker this time moves with'}
					label={<Anchor size={11} strokeWidth={1.9} />}
					align="right"
					isOn={anchor != null}
					items={items}
				/>
			</TextField>
			{tied != null ? (
				<span className="mm-insp-row" data-span="2" data-muted="true">
					At {tied}
				</span>
			) : null}
		</>
	);
};

interface TTimeFieldProps {
	cx: StudioCx;
	project: TProject;
	id: string;
	label: string;
	/** Full name for the tooltip and assistive technology */
	name: string;
	/** The time as stored: seconds, an anchor, or absent for the film's start or end */
	value: TTime | undefined;
	/** The seconds it stands at now */
	seconds: number;
	/** Applies the new time; false when the edit was refused, so the field shows the time it had */
	onChange: (time: TTime) => boolean;
}
