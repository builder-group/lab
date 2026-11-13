import { PIECE_TYPES, pieceDefinitions } from '@/modules/simulation';
import { pieceToolId, type TCommandId } from './commands';
import type { TWorkspace } from './StudioCx';

// The one Add menu, like Blender's ⇧A: the + beside each Layers heading, the timeline column's + and the menu bar's
// Insert all list from here, filtered to the workspace and the place. The tool rail's Insert stays a library of
// tiles to place on the wall.

/** Where an Add menu opens: a + beside the Layers heading, the timeline column's + or the menu bar's Insert */
export type TAddPlace = 'layers' | 'timeline' | 'menuBar';

/** One command of the Add menu, by the plain noun the menus read */
export interface TAddChoice {
	command: TCommandId;
	title: string;
}

export type TAddItem = {
	/** The plain noun the menus read */
	title: string;
	workspaces: readonly TWorkspace[];
	places: readonly TAddPlace[];
	/** Items of one kind stand together, with a separator between kinds: songs, the track, the film, the camera */
	group: 'song' | 'track' | 'film' | 'camera';
} & (
	| {
			command: TCommandId;
			/** Shows its single key after the title in the menu bar */
			showsKey?: boolean;
	  }
	// A submenu of kinds of one thing, like Blender's Mesh ▸
	| { submenu: readonly TAddChoice[] }
);

const EVERYWHERE: readonly TAddPlace[] = ['layers', 'timeline', 'menuBar'];

/** Array ▸ Line, Zigzag: a new Array of each Layout, as Blender's Array modifier repeats. Make Array, on selected Decor, turns it into one */
export const DECOR_ARRAY_ITEM: TAddItem = {
	title: 'Array',
	submenu: [
		{ command: 'decor.array', title: 'Line' },
		{ command: 'decor.zigzag', title: 'Zigzag' }
	],
	workspaces: ['film'],
	places: ['layers', 'menuBar'],
	group: 'film'
};

/** In the order Layers lists what they add, so a new layer lands where the menu put it */
const ADD_ITEMS: readonly TAddItem[] = [
	// The menu bar has it as File › Import Song…
	{ command: 'file.importMidi', title: 'Song…', workspaces: ['track', 'film'], places: ['layers', 'timeline'], group: 'song' },
	{ command: 'marble.add', title: 'Marble', workspaces: ['track'], places: EVERYWHERE, group: 'track', showsKey: true },
	// Pieces have no timeline row, so the timeline's + leaves them out
	...PIECE_TYPES.map((type): TAddItem => ({ command: pieceToolId(type), title: pieceDefinitions[type].label, workspaces: ['track'], places: ['layers', 'menuBar'], group: 'track', showsKey: true })),
	{ command: 'decor.add', title: 'Decor…', workspaces: ['film'], places: ['layers', 'menuBar'], group: 'film' },
	DECOR_ARRAY_ITEM,
	{ command: 'decor.scatter', title: 'Scatter', workspaces: ['film'], places: ['layers', 'menuBar'], group: 'film' },
	{ command: 'film.addText', title: 'Text', workspaces: ['film'], places: ['layers', 'menuBar'], group: 'film', showsKey: true },
	{ command: 'film.addTitle', title: 'Title', workspaces: ['film'], places: EVERYWHERE, group: 'film' },
	{ command: 'light.add', title: 'Light', workspaces: ['film'], places: ['layers', 'menuBar'], group: 'film' },
	{ command: 'camera.addShot', title: 'Shot', workspaces: ['track', 'film'], places: EVERYWHERE, group: 'camera', showsKey: true }
];

/** What an Add menu lists at `place`, with `'separator'` between kinds. The menu bar lists both workspaces' items, dimmed where they don't apply */
export function addMenu(place: TAddPlace, workspace?: TWorkspace): (TAddItem | 'separator')[] {
	const items = ADD_ITEMS.filter((item) => item.places.includes(place) && (workspace == null || item.workspaces.includes(workspace)));
	return items.flatMap((item, index) => (index > 0 && items[index - 1]?.group !== item.group ? ['separator' as const, item] : [item]));
}
