import type { TMdInline } from '../markdown/ast';
import { labelText, type editInlines } from '../model/inline';

/** A line as text, as the engine's inline nodes read from a file, or as the edit tree's, JSON, as it was typed */
export type TLine = { text: string } | { parts: readonly TMdInline[] } | { content: string };

/** What a line holds in order: its text, date mentions and page links */
export type TLinePiece =
	| { type: 'text'; text: string }
	| { type: 'date'; start: string | null; end: string | null; md?: TMdInline }
	| {
			type: 'link';
			target: string;
			heading: string | null;
			label: string | null;
			md?: TMdInline;
	  };

type TEditLineNode = ReturnType<typeof editInlines>[number];

/** The pieces of a line, however it came, each one read from a file with the engine's node it is, `md` */
export function linePieces(line: TLine): TLinePiece[] {
	if ('parts' in line) {
		return line.parts.flatMap(pieceOfPart);
	}
	return 'content' in line
		? (JSON.parse(line.content) as TEditLineNode[]).flatMap(pieceOfEdit)
		: [{ type: 'text', text: line.text }];
}

function pieceOfPart(part: TMdInline): TLinePiece[] {
	switch (part.type) {
		case 'text':
			return [{ type: 'text', text: part.text }];
		case 'date':
			return [{ type: 'date', start: part.start ?? null, end: part.end ?? null, md: part }];
		case 'wiki_link':
			return [
				{
					type: 'link',
					target: part.target,
					heading: part.heading ?? null,
					label: part.children.length > 0 ? labelText(part.children) : null,
					md: part
				}
			];
		default:
			return [];
	}
}

function pieceOfEdit(node: TEditLineNode): TLinePiece[] {
	switch (node.type) {
		case 'text':
			return [{ type: 'text', text: node.text }];
		case 'date':
			return [{ type: 'date', start: node.start ?? null, end: node.end ?? null }];
		case 'wiki_link':
			return [
				{
					type: 'link',
					target: node.target,
					heading: node.heading ?? null,
					label:
						node.children.length > 0
							? node.children.map((child) => ('text' in child ? child.text : '')).join('')
							: null
				}
			];
		default:
			return [];
	}
}
