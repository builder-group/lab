import { isPatternGroup, type TPiece, type TProject, type TSkin } from '@/modules/project';
import { ownSkin, skinOf } from './body-skins';
import { resolveElementLook } from './project-themes';
import { catalogSkin } from './skin-catalog';

/**
 * Skins a live Zigzag's second column wears in the film. The reference gives each column its own skin of a section's set,
 * so the second column wears the partner of the first column's skin (`partner` in `skin_catalog.json`: Gold and Copper
 * pair with Chrome Device, Silver with Dark Housing), the theme's or one applied to the whole Zigzag. A second-column
 * platform given a skin of its own that differs keeps it, and a skin with no partner dresses both columns. Columns follow
 * the Pattern's notes in time order, the first note's column first, so a refit keeps them.
 */
/**
 * Whether a platform's skin is a flattened Zigzag's column look: Flatten keeps the partner skin a second column wore as the
 * piece's own (`flattenCommands`), like Blender's Apply. It comes from the Pattern, so the theme row doesn't count it as a
 * change and its Reset leaves it. A platform in a Group whose skin is only the theme's partner skin
 */
export function isColumnLook(project: Pick<TProject, 'track' | 'film'>, piece: Pick<TPiece, 'id' | 'type'>): boolean {
	const skin = ownSkin(project.film, { kind: 'piece', id: piece.id });
	if (piece.type !== 'platform' || skin?.assetId == null || Object.entries(skin).some(([name, value]) => name !== 'assetId' && value != null)) return false;
	const partner = catalogSkin(resolveElementLook(project.film, 'platform', undefined).skin)?.partner;
	return partner != null && skin.assetId === partner && project.track.groups.some((group) => !isPatternGroup(group) && group.pieceIds.includes(piece.id));
}

export function columnSkins(project: Pick<TProject, 'track' | 'film'>): Map<string, TSkin> {
	const skins = new Map<string, TSkin>();
	const pieces = new Map(project.track.pieces.map((piece) => [piece.id, piece]));
	for (const group of project.track.groups) {
		if (!isPatternGroup(group) || group.pattern.kind !== 'zigzag') continue;
		const order = new Map(group.pattern.hitIds.map((hitId, index) => [hitId, index]));
		const columns: [TPiece[], TPiece[]] = [[], []];
		for (const id of group.pieceIds) {
			const piece = pieces.get(id);
			const index = piece?.type === 'platform' && piece.place.kind === 'plays' ? order.get(piece.place.hitId) : undefined;
			if (piece != null && index != null) columns[index % 2]?.push(piece);
		}
		const [first, second] = columns;
		const lead = first[0];
		if (lead == null || !second.length) continue;
		const firstSkin = resolveElementLook(project.film, 'platform', skinOf(project, lead)).skin;
		const partner = catalogSkin(firstSkin)?.partner;
		if (partner == null) continue;
		for (const piece of second) {
			if (resolveElementLook(project.film, 'platform', skinOf(project, piece)).skin === firstSkin) skins.set(piece.id, { assetId: partner });
		}
	}
	return skins;
}
