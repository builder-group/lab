import { targetKey, type TFilmSkin, type TGroup, type TMarble, type TPiece, type TProject, type TProjectCommand, type TSkin, type TSkinTarget } from '@/modules/project';
import { catalogSkin, skinElementOf, type TSkinElement } from './skin-catalog';

// What a body wears in the film. Track's pieces and marbles carry no look: `film.skins` holds one entry per piece, marble
// or Group, and a body wears its own entry over its Group's over its theme's part (`resolveSkinLook`).

/** What wears a skin: a piece, or a marble, which has no `type` */
export type TSkinned = TPiece | TMarble;

/** The `film.skins` target of a piece or a marble */
export function targetOf(body: TSkinned): TSkinTarget {
	return 'type' in body ? { kind: 'piece', id: body.id } : { kind: 'marble', id: body.id };
}

const skinIndexes = new WeakMap<readonly TFilmSkin[], Map<string, TSkin>>();
const groupIndexes = new WeakMap<readonly TGroup[], Map<string, TGroup>>();

function skinIndex(skins: readonly TFilmSkin[]): Map<string, TSkin> {
	let index = skinIndexes.get(skins);
	if (index == null) {
		index = new Map(skins.map((entry) => [targetKey(entry.target), entry.skin]));
		skinIndexes.set(skins, index);
	}
	return index;
}

/** The entry set on exactly this target, without its Group's */
export function ownSkin(film: Pick<TProject['film'], 'skins'>, target: TSkinTarget): TSkin | undefined {
	return skinIndex(film.skins).get(targetKey(target));
}

/** The Group a piece is in, a Pattern's or a plain one */
export function groupOfPiece(track: Pick<TProject['track'], 'groups'>, pieceId: string): TGroup | undefined {
	let index = groupIndexes.get(track.groups);
	if (index == null) {
		index = new Map(track.groups.flatMap((group) => group.pieceIds.map((id) => [id, group] as const)));
		groupIndexes.set(track.groups, index);
	}
	return index.get(pieceId);
}

/**
 * What a body wears over its theme: its own entry over its Group's, field by field while both name the same skin (or the
 * body's names none), and its own alone when it names another. A Group's skin dresses only its pieces of that skin's
 * kind, so a Zigzag in Gold keeps its rest's Rail in the theme's; a library skin names no kind and dresses them all.
 */
export function skinOf(project: Pick<TProject, 'film' | 'track'>, body: TSkinned): TSkin | undefined {
	const own = ownSkin(project.film, targetOf(body));
	if (!('type' in body)) return own;
	return layeredSkin(groupSkinOf(project, body), own);
}

/** What a piece's Group gives it to wear: the Group's entry when it dresses pieces of this kind */
export function groupSkinOf(project: Pick<TProject, 'film' | 'track'>, piece: TPiece): TSkin | undefined {
	const group = groupOfPiece(project.track, piece.id);
	const groupSkin = group != null ? ownSkin(project.film, { kind: 'group', id: group.id }) : undefined;
	return groupSkin != null && dresses(groupSkin, skinElementOf(piece)) ? groupSkin : undefined;
}

/** A body's own skin over its Group's */
export function layeredSkin(groupSkin: TSkin | undefined, own: TSkin | undefined): TSkin | undefined {
	if (groupSkin == null) return own;
	if (own == null) return groupSkin;
	if (own.assetId != null && own.assetId !== groupSkin.assetId) return own;
	const properties = { ...groupSkin.properties, ...own.properties };
	return { ...groupSkin, ...own, ...(Object.keys(properties).length > 0 ? { properties } : {}) };
}

function dresses(skin: TSkin, element: TSkinElement): boolean {
	const entry = skin.assetId != null ? catalogSkin(skin.assetId) : null;
	return entry == null || entry.element === element;
}

/** The edit that sets what a body or Group wears; null or a skin that says nothing takes the entry away */
export function setSkinCommand(target: TSkinTarget, skin: TSkin | null): TProjectCommand {
	const isEmpty = skin == null || Object.values(skin).every((value) => value == null);
	return { type: 'setSkin', target, skin: isEmpty ? null : skin };
}

/** The edit that gives a piece or a marble its own skin; null takes it away */
export function skinCommand(body: TSkinned, skin: TSkin | null): TProjectCommand {
	return setSkinCommand(targetOf(body), skin);
}
