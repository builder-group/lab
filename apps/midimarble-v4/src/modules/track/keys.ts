import { isPathPieceType, PIECE_TYPES, pieceDefinitions, type TPathPieceType, type TPieceType } from '@/modules/simulation';

// Track keyboard map. Tools use single letters like Figma and Paper (V, H, O, P, B, W), U draws a tunnel with
// the path tool, ⇧I opens the Insert library like Figma's assets, the build assists
// keep theirs (N, ⇧N, M, A, Tab), ⇧1 to ⇧3 frame like Figma, F turns Follow on and off like Logic's Catch Playhead, D is 2D or 3D and
// T stays free for tapping hits.

export interface TKeyInput {
	key: string;
	code: string;
	shiftKey: boolean;
	metaKey: boolean;
	ctrlKey: boolean;
	altKey: boolean;
}

export interface TKeyContext {
	/** The selection holds pieces */
	hasPieces: boolean;
	/** The selection holds anything */
	hasSelection: boolean;
	/** The floating bar shows, whose dropdown Tab opens */
	hasBar?: boolean;
	/** A rail is being drawn with the path tool */
	isDrawing?: boolean;
	/** The selection holds a piece, or a hit with a platform, that ↑ ↓ can tilt */
	canTilt?: boolean;
	/** The selection holds notes, whose piano roll owns 0 to 9 for handing them over */
	hasNotes?: boolean;
}

/** Tools of the Track tool rail, then the pieces the Insert library arms: each piece the path tool doesn't draw has a tool of its own */
export type TTrackTool = 'select' | 'hand' | 'marble' | 'path' | Exclude<TPieceType, TPathType>;

/** Piece the path tool draws; the inspector switches a drawn path between both */
export type TPathType = TPathPieceType;

export type TTrackKeyAction =
	| { type: 'zoom'; factor: number }
	| { type: 'zoom100' }
	| { type: 'fit'; target: 'all' | 'selection' }
	| { type: 'tool'; tool: TTrackTool; pathType?: TPathType }
	| { type: 'library' }
	| { type: 'next' }
	| { type: 'buildTrack' }
	| { type: 'barMenu' }
	| { type: 'escape' }
	| { type: 'delete' }
	| { type: 'nudge'; degrees: number }
	| { type: 'flip' }
	| { type: 'fix' }
	| { type: 'finishPath' }
	| { type: 'undoPathPoint' }
	| { type: 'follow' }
	| { type: 'snap' }
	| { type: 'overlays' }
	| { type: 'view3d' };

/** The piece types placed with a click or drag, each by its own tool; the path tool draws the others */
const placedPieceTypes = PIECE_TYPES.filter((type): type is Exclude<TPieceType, TPathType> => !isPathPieceType(type));

/** The key a piece's tile names */
function pieceKey(type: TPieceType): { code: string; key: string } {
	const key = pieceDefinitions[type].tile.shortcut ?? '';
	return { code: `Key${key}`, key };
}

/** Tool keys, shared by the rail tooltips, the Insert tiles and the command palette */
export const toolKeys: { tool: TTrackTool; code: string; key: string }[] = [
	{ tool: 'select', code: 'KeyV', key: 'V' },
	{ tool: 'hand', code: 'KeyH', key: 'H' },
	{ tool: 'marble', code: 'KeyO', key: 'O' },
	{ tool: 'path', ...pieceKey('rail') },
	...placedPieceTypes.filter((tool) => pieceDefinitions[tool].tile.shortcut != null).map((tool) => ({ tool, ...pieceKey(tool) }))
];

/** F turns Follow on and off, shared by the canvas toggle's tooltip and the command palette */
export const followKey = { code: 'KeyF', key: 'F' };

/** ⇧⇥ turns Snap on or off, as in Blender */
export const snapKey = { key: '⇧⇥' };

/** ⌥⇧Z hides every overlay and brings them back, Blender's Toggle Overlays */
export const overlaysKey = { code: 'KeyZ', key: '⌥⇧Z' };

/** U arms the path tool with the tunnel type, like Figma's shape tools that share one rail slot */
export const tunnelPathKey = pieceKey('tunnel');

/** Piece type each placing tool puts down with a click or drag; the path tool draws instead */
export const toolPieceType: Partial<Record<TTrackTool, string>> = Object.fromEntries(placedPieceTypes.map((type) => [type, type]));

/** The action a key press asks for, or null when Track leaves it to the studio or the browser */
export function trackKeyAction(input: TKeyInput, context: TKeyContext): TTrackKeyAction | null {
	const key = input.key.toLowerCase();
	if (input.metaKey && !input.ctrlKey && !input.altKey) {
		if (key === '=' || key === '+') return { type: 'zoom', factor: 2 };
		if (key === '-') return { type: 'zoom', factor: 0.5 };
		if (key === '0') return { type: 'zoom100' };
		return null;
	}
	if (input.altKey && input.shiftKey && !input.metaKey && !input.ctrlKey && input.code === overlaysKey.code) return { type: 'overlays' };
	if (input.metaKey || input.ctrlKey || input.altKey) return null;
	if (input.shiftKey && (input.code === 'Digit1' || input.code === 'Digit2')) {
		return { type: 'fit', target: input.code === 'Digit1' ? 'all' : 'selection' };
	}
	if (context.isDrawing === true) {
		if (input.key === 'Enter') return { type: 'finishPath' };
		if (input.key === 'Backspace' || input.key === 'Delete') return { type: 'undoPathPoint' };
	}

	switch (input.key) {
		case 'Enter':
			// With nothing selected and no bar, Return keeps its timeline meaning: back to the start
			return context.hasSelection || context.hasBar === true ? { type: 'next' } : null;
		case 'Tab':
			if (input.shiftKey) return { type: 'snap' };
			return context.hasBar === true ? { type: 'barMenu' } : null;
		case 'Escape':
			return { type: 'escape' };
		case 'Backspace':
		case 'Delete':
			// The bar's Remove, on a note selected by its key too
			return context.hasPieces || context.hasBar === true ? { type: 'delete' } : null;
		// ← → always step hits (Previous and Next Hit); ↑ ↓ always tilt, raising the value like any scrub field
		case 'ArrowUp':
		case 'ArrowDown':
			if (context.canTilt !== true) return null;
			return { type: 'nudge', degrees: (input.key === 'ArrowUp' ? 1 : -1) * (input.shiftKey ? 5 : 1) };
	}
	if (input.shiftKey) {
		// ⇧A is Blender's way to Insert, an alias
		if (input.code === 'KeyI' || input.code === 'KeyA') return { type: 'library' };
		return input.code === 'KeyN' ? { type: 'buildTrack' } : null;
	}
	if (input.code === followKey.code) return { type: 'follow' };
	if (input.code === 'KeyD') return { type: 'view3d' };

	const tool = toolKeys.find((item) => item.code === input.code);
	if (tool != null) return tool.tool === 'path' ? { type: 'tool', tool: 'path', pathType: 'rail' } : { type: 'tool', tool: tool.tool };
	if (input.code === tunnelPathKey.code) return { type: 'tool', tool: 'path', pathType: 'tunnel' };
	switch (key) {
		case 'n':
			return { type: 'next' };
		case 'm':
			return { type: 'flip' };
		case 'a':
			return { type: 'fix' };
		// Blender's Delete, an alias
		case 'x':
			return context.hasPieces ? { type: 'delete' } : null;
	}
	return null;
}
