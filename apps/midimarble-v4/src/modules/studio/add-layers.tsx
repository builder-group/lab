import { Plus } from 'lucide-react';
import React from 'react';
import { openContextMenu, type TMenuEntry } from '@/components';
import { addMenu, type TAddPlace } from './add-menu';
import { commandItem } from './commands';
import type { StudioCx, TWorkspace } from './StudioCx';

function addLayerEntries(cx: StudioCx, workspace: TWorkspace, place: TAddPlace): TMenuEntry[] {
	return addMenu(place, workspace).map((item) =>
		item === 'separator'
			? item
			: {
					...commandItem(cx, item.command),
					label: item.title,
					// An Add menu adds, so an armed tool shows no check mark here
					checked: undefined,
					// From a list a marble is added at once, as a new track is; the rail's Insert is what waits for a click on the wall
					...(item.command === 'marble.add' ? { onSelect: () => cx.addMarble() } : {})
				}
	);
}

/** The small + beside a Layers heading and atop the timeline's column: Blender's ⇧A and Logic's + above its tracks */
export const AddLayerButton: React.FC<{ cx: StudioCx; workspace: TWorkspace; place: Exclude<TAddPlace, 'menuBar'> }> = (props) => {
	const { cx, workspace, place } = props;
	return (
		<button
			className="mm-icon-button !h-5 !w-5"
			onClick={(event) => openContextMenu(event, addLayerEntries(cx, workspace, place))}
			title="Add a Layer"
			aria-label="Add a Layer"
			aria-haspopup="menu"
			type="button"
		>
			<Plus size={13} strokeWidth={1.75} />
		</button>
	);
};
