import type { DiagramDoc } from '@/modules/diagram';
import { validateDiagram, type DiagramIssue } from '@/modules/engine';

/** Parts and cables picked out on the canvas, for issues or a simulation being pointed at. */
export interface CanvasHighlight {
	nodeIds: string[];
	wireIds: string[];
}

export interface IssuesResult {
	issues: DiagramIssue[];
	error: string | null;
}

const results = new WeakMap<DiagramDoc, IssuesResult>();

/** The toolbar count, the pins and the checks panel all want these, so a diagram is checked once. */
export function issuesFor(doc: DiagramDoc): IssuesResult {
	const known = results.get(doc);
	if (known) return known;
	let result: IssuesResult;
	try {
		result = { issues: validateDiagram(doc), error: null };
	} catch (cause) {
		result = { issues: [], error: (cause as Error).message };
	}
	results.set(doc, result);
	return result;
}
