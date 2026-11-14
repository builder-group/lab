import { Plus } from 'lucide-react';
import React from 'react';
import { openContextMenu, type TMenuEntry, type TMenuItem } from '@/components';
import { addMenu, type TAddChoice, type TAddItem, type TAddPlace } from './add-menu';
import { commandItem } from './commands';
import type { StudioCx, TWorkspace } from './StudioCx';

function addLayerEntries(cx: StudioCx, workspace: TWorkspace, place: TAddPlace): TMenuEntry[] {
	return addMenu(place, workspace).map((item) => (item === 'separator' ? item : addEntry(cx, item)));
}

/** One line of the Add menu as a menu entry: a command, or a submenu of its kinds such as Array ▸ */
export function addEntry(cx: StudioCx, item: TAddItem | TAddChoice): TMenuItem {
	if ('submenu' in item) {
		const submenu = item.submenu.map((choice) => addEntry(cx, choice));
		return { label: item.title, disabled: submenu.every((entry) => entry.disabled === true), submenu, onSelect: () => undefined };
	}
	return {
		...commandItem(cx, item.command),
		label: item.title,
		// An Add menu adds, so an armed tool shows no check mark here
		checked: undefined,
		// From a list a marble is added at once, as a new track is; the rail's Insert is what waits for a click on the wall
		...(item.command === 'marble.add' ? { onSelect: () => cx.addMarble() } : {})
	};
}

/** The small + beside a Layers heading and atop the timeline's column: Blender's ⇧A and Logic's + above its tracks */
export const AddLayerButton: React.FC<{ cx: StudioCx; workspace: TWorkspace; place: Exclude<TAddPlace, 'menuBar'> }> = (props) => {
	const { cx, workspace, place } = props;
	return (
		<button
			className="mm-icon-button" data-size="small"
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
