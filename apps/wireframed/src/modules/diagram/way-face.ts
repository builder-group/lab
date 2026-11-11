import { modulesOnRail, railModuleInfo } from './boardCover';
import type { DiagramDoc, DiagramNode } from './types';

/**
 * What's printed on a module's face on an open board: the circuit, and its rating below. Canvas and
 * exports both draw this. On a board with several modules the face carries the name, so the label
 * underneath goes.
 */

export const WAY_FACE_INK = { fill: '#FFFFFF', stroke: '#B0B0B0', text: '#263238' };

const TEXT_SIZE = 7;
const LINE_HEIGHT = 8;
const BOX_PADDING = 1;
const TEXT_PADDING = 1;
const MAX_LINES = 2;
const SIDE_INSET = 2;
const CIRCUIT_AT = 0.276;
const RATING_AT = 0.713;
const CHAR_WIDTH = 0.6;

export interface WayFace {
	circuit: string;
	rating: string | null;
	/** The only module on its board, whose own label stays. */
	alone: boolean;
}

export function wayFacesOf(doc: DiagramDoc): Map<string, WayFace> {
	const faces = new Map<string, WayFace>();
	for (const module of doc.nodes) {
		const hostId = module.data['attachedToId'];
		if (typeof hostId !== 'string') continue;
		const host = doc.nodes.find((node) => node.id === hostId);
		const info = host && railModuleInfo(module, host, doc);
		if (!host || !info) continue;
		faces.set(module.id, { circuit: info.circuit, rating: info.rating, alone: modulesOnRail(host, doc).every((other) => other.id === module.id) });
	}
	return faces;
}

function wrapToBox(text: string, width: number, maxLines: number): string[] {
	const perLine = Math.max(1, Math.floor(width / (TEXT_SIZE * CHAR_WIDTH)));
	const lines: string[] = [];
	let rest = text.trim().replace(/\s+/g, ' ');
	while (rest && lines.length < maxLines) {
		if (rest.length <= perLine) {
			lines.push(rest);
			rest = '';
			break;
		}
		const space = rest.lastIndexOf(' ', perLine);
		const cut = space > 0 ? space : perLine;
		lines.push(rest.slice(0, cut).trimEnd());
		rest = rest.slice(cut).trimStart();
	}
	if (rest) {
		const last = lines[lines.length - 1] as string;
		lines[lines.length - 1] = `${last.slice(0, Math.max(1, perLine - 1)).replace(/[\s,;:]+$/, '')}…`;
	}
	return lines.length > 0 ? lines : [''];
}

export interface WayFaceBox {
	lines: string[];
	lineYs: number[];
	cx: number;
	cy: number;
	w: number;
	h: number;
	size: number;
}

const boxHeight = (lines: number): number => lines * LINE_HEIGHT + BOX_PADDING * 2;
const lineYs = (cy: number, lines: string[]): number[] => lines.map((_, index) => cy - ((lines.length - 1) * LINE_HEIGHT) / 2 + index * LINE_HEIGHT);

/** Where the circuit and rating sit on a module of this size, from its top-left corner. */
export function wayFaceLayout(face: WayFace, width: number, height: number): { circuit: WayFaceBox; rating: WayFaceBox | null } {
	const boxWidth = Math.max(0, width - SIDE_INSET * 2);
	const textWidth = boxWidth - TEXT_PADDING * 2;
	const lines = wrapToBox(face.circuit, textWidth, MAX_LINES);
	const circuitY = Math.round(height * CIRCUIT_AT);
	const circuit: WayFaceBox = { lines, lineYs: lineYs(circuitY, lines), cx: width / 2, cy: circuitY, w: boxWidth, h: boxHeight(lines.length), size: TEXT_SIZE };
	if (!face.rating) return { circuit, rating: null };
	const ratingLines = wrapToBox(face.rating, textWidth, 1);
	const ratingY = Math.round(height * RATING_AT);
	return {
		circuit,
		rating: { lines: ratingLines, lineYs: lineYs(ratingY, ratingLines), cx: width / 2, cy: ratingY, w: Math.min(boxWidth, (ratingLines[0] as string).length * TEXT_SIZE * CHAR_WIDTH + TEXT_PADDING * 2), h: boxHeight(1), size: TEXT_SIZE }
	};
}

/** The boxes a face draws, in page space, for a module where it stands. */
export function placedWayFace(node: DiagramNode, face: WayFace): WayFaceBox[] {
	const { circuit, rating } = wayFaceLayout(face, node.width, node.height);
	return [circuit, ...(rating ? [rating] : [])].map((box) => ({ ...box, cx: node.x + box.cx, cy: node.y + box.cy, lineYs: box.lineYs.map((y) => node.y + y) }));
}
