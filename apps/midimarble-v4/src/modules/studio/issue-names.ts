import type { TExportPreflight, TPreflightIssue } from '@/modules/building';
import type { TProject } from '@/modules/project';
import { getPieceDefinition } from '@/modules/simulation';

/**
 * A piece's name as Layers and the timeline show it: a live Pattern of one piece, a Curved Rail or a Switchback, by
 * its Pattern's name, which is its row and its block; any other piece by its own
 */
export function layerName(project: TProject, pieceId: string): string | undefined {
	const group = project.track.groups.find((item) => item.pattern != null && item.pieceIds.length === 1 && item.pieceIds[0] === pieceId);
	if (group != null) return group.name;
	const piece = project.track.pieces.find((item) => item.id === pieceId);
	return piece == null ? undefined : (piece.name ?? getPieceDefinition(piece.type)?.label ?? piece.type);
}

/**
 * The problems with each piece named as Layers names it, as Xcode's issues name the file the navigator shows: "Melody
 * bounces back onto Curved Rail", not the "Rail 1" the Curved Rail holds. The checks name a piece by its own name
 */
export function withLayerNames(project: TProject, preflight: TExportPreflight): TExportPreflight {
	const memo = layerNamesMemo.get(preflight);
	if (memo?.project === project) return memo.preflight;
	let isRenamed = false;
	const issues = preflight.issues.map((issue) => {
		const renamed = renamedIssue(project, issue);
		isRenamed ||= renamed !== issue;
		return renamed;
	});
	const named = isRenamed ? { ...preflight, issues } : preflight;
	layerNamesMemo.set(preflight, { project, preflight: named });
	return named;
}

const layerNamesMemo = new WeakMap<TExportPreflight, { project: TProject; preflight: TExportPreflight }>();

function renamedIssue(project: TProject, issue: TPreflightIssue): TPreflightIssue {
	let { title, listTitle, detail } = issue;
	for (const id of issue.target?.ids ?? []) {
		const own = project.track.pieces.find((piece) => piece.id === id)?.name;
		const shown = layerName(project, id);
		if (own == null || shown == null || own === shown) continue;
		title = replaceName(title, own, shown);
		listTitle = listTitle != null ? replaceName(listTitle, own, shown) : listTitle;
		detail = detail != null ? replaceName(detail, own, shown) : detail;
	}
	if (title === issue.title && listTitle === issue.listTitle && detail === issue.detail) return issue;
	return { ...issue, title, ...(listTitle != null ? { listTitle } : {}), ...(detail != null ? { detail } : {}) };
}

/** `name` as a whole name in `text`, so "Rail 1" stays in "Rail 12" */
function replaceName(text: string, name: string, by: string): string {
	const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'gu'), by);
}
