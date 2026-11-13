import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { openContextMenu } from '@/components';
import { formatTime, markerTitle, roundStored, toMarkerKey, type TMarker, type TProject } from '@/modules/project';
import { commandItem } from '../commands';
import type { StudioCx } from '../StudioCx';

/**
 * The Markers on the ruler, Logic's and Final Cut's named flags: a line at the Marker's time and its name beside it. A press
 * selects one (⇧ adds it) and a drag moves it, one undo step; a double-click renames it in place; Delete removes the
 * selected ones. M adds one at the playhead.
 */
export const MarkerFlags: React.FC<{ cx: StudioCx; project: TProject; zoom: number; timeAt: (clientX: number) => number }> = (props) => {
	const { cx, project, zoom, timeAt } = props;
	const selection = useFeatureState(cx.$selection);
	const [drag, setDrag] = React.useState<{ markerId: string; grab: number; originX: number; time: number; moved: boolean } | null>(null);
	const [renaming, setRenaming] = React.useState<string | null>(null);

	return (
		<>
			{project.markers.map((marker) => {
				const key = toMarkerKey(marker.id);
				const isSelected = selection.includes(key);
				const time = drag?.markerId === marker.id ? drag.time : marker.time;
				return (
					<div
						key={marker.id}
						className="mm-marker"
						data-selected={isSelected}
						style={{ left: time * zoom }}
						title={markerTitle(project, marker, formatTime(time))}
						onPointerDown={(event) => {
							if (event.button !== 0 || renaming === marker.id) return;
							// The ruler around it scrubs; a press on a Marker is the Marker's
							event.stopPropagation();
							if (event.shiftKey) {
								cx.$selection.set(isSelected ? selection.filter((item) => item !== key) : [...selection, key]);
								return;
							}
							event.currentTarget.setPointerCapture(event.pointerId);
							cx.$selection.set([key]);
							setDrag({ markerId: marker.id, grab: timeAt(event.clientX) - marker.time, originX: event.clientX, time: marker.time, moved: false });
						}}
						onPointerMove={(event) => {
							if (drag?.markerId !== marker.id) return;
							event.stopPropagation();
							const moved = drag.moved || Math.abs(event.clientX - drag.originX) > 2;
							if (moved) setDrag({ ...drag, moved, time: roundStored(Math.max(0, timeAt(event.clientX) - drag.grab)) });
						}}
						onPointerUp={() => {
							if (drag?.markerId !== marker.id) return;
							setDrag(null);
							if (drag.moved && drag.time !== marker.time) cx.execute([{ type: 'updateMarker', markerId: marker.id, patch: { time: drag.time } }]);
						}}
						onPointerCancel={() => setDrag(null)}
						onDoubleClick={(event) => {
							event.stopPropagation();
							setRenaming(marker.id);
						}}
						onContextMenu={(event) => {
							event.stopPropagation();
							cx.$selection.set([key]);
							openContextMenu(event, [
								{ label: 'Rename Marker', onSelect: () => setRenaming(marker.id) },
								{ ...commandItem(cx, 'edit.delete'), label: 'Delete Marker' }
							]);
						}}
					>
						{renaming === marker.id ? <MarkerName marker={marker} onDone={(name) => rename(cx, marker, name, () => setRenaming(null))} /> : <span className="mm-marker-name">{marker.name}</span>}
					</div>
				);
			})}
		</>
	);
};

function rename(cx: StudioCx, marker: TMarker, name: string | null, done: () => void): void {
	done();
	const trimmed = name?.trim() ?? '';
	if (trimmed.length && trimmed !== marker.name) cx.execute([{ type: 'updateMarker', markerId: marker.id, patch: { name: trimmed } }]);
}

/** The name in place, as Logic renames a marker: Return keeps it, Escape keeps the old one */
const MarkerName: React.FC<{ marker: TMarker; onDone: (name: string | null) => void }> = (props) => {
	const { marker } = props;
	const [value, setValue] = React.useState(marker.name);
	// Return ends it, and the blur as the field goes must not end it again
	const isDoneRef = React.useRef(false);
	const onDone = (name: string | null): void => {
		if (isDoneRef.current) return;
		isDoneRef.current = true;
		props.onDone(name);
	};
	return (
		<input
			className="mm-marker-input"
			aria-label="Marker name"
			value={value}
			autoFocus
			onFocus={(event) => event.currentTarget.select()}
			onChange={(event) => setValue(event.currentTarget.value)}
			onPointerDown={(event) => event.stopPropagation()}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.key === 'Enter') onDone(value);
				if (event.key === 'Escape') onDone(null);
			}}
			onBlur={() => onDone(value)}
			size={Math.max(4, value.length)}
		/>
	);
};
