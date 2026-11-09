import { describe, expect, it } from 'vitest';
import { buildSceneDescription, catalogSkin, resolveElementLook, skinAssetPath, themeCommands, defaultTitleColor, draftPieceColors } from '@/modules/scene';
import type { TLibraryItem } from '@/modules/scene';
import { toDecorKey, type TProject } from '@/modules/project';
import { createStaircaseProject } from '@/modules/simulation/fixture-projects';
import { cameraCommands } from '@/modules/camera';
import { addTextDecorCommands, handChangeCount, newTitle, resetHandChangesCommands, builtInSkinCommands, itemFitsPieceType, previewPointToWall, resetToThemeCommands, skinPropertyCommands, skinTargetIds, skinCommands, pieceCountLabel, skinAppliedMessage, titleStyleTiming, withTitleStyle } from './film-commands';
import { apply } from '@/modules/project/test-helpers';

function pieceIds(project: TProject): string[] {
	return project.track.pieces.map((piece) => piece.id);
}

describe('film commands', () => {
	it('should dress a skin the same in every theme', () => {
		// The Draft Preview dresses a skin the same in every theme, like the Blender worker
		const copper = { type: 'platform', color: '#3478f6', skin: { assetId: 'platform:copper' } };
		expect(draftPieceColors('neon', copper)).toEqual(draftPieceColors('studio', copper));
	});

	it('should link a built-in skin, and follow the theme again with the theme\'s own skin', () => {
		const project = { ...createStaircaseProject(), film: { ...createStaircaseProject().film, theme: { base: 'studio' } } };
		const [first] = pieceIds(project);
		if (first == null) throw new Error('fixture');
		const linked = apply(project, builtInSkinCommands(project, { kind: 'pieceType', pieceType: 'platform' }, 'platform:copper'));
		const piece = linked.track.pieces.find((piece) => piece.id === first);
		expect(piece?.skin?.assetId).toBe('platform:copper');
		const cleared = apply(linked, builtInSkinCommands(linked, { kind: 'pieces', skinnedIds: [first] }, 'platform:gold'));
		const clearedPiece = cleared.track.pieces.find((piece) => piece.id === first);
		expect(clearedPiece?.skin).toBeUndefined();
	});

	it('should write property overrides as one edit, keep them through a skin change and reset to the theme', () => {
		const project = createStaircaseProject();
		const ids = pieceIds(project).slice(0, 2);
		const commands = skinPropertyCommands(project, ids, { colorSource: 'note', onHit: 'glow', glowColor: '#00ff88' });
		expect(commands).toHaveLength(2);
		const set = apply(project, commands);
		const skinOf = (next: TProject) => next.track.pieces.find((piece) => piece.id === ids[0])?.skin;
		expect(skinOf(set)).toEqual({ colorSource: 'note', onHit: 'glow', glowColor: '#00ff88' });
		const skinned = apply(set, skinCommands(set, { kind: 'pieces', skinnedIds: ids }, 'platform:key'));
		expect(skinOf(skinned)).toMatchObject({ assetId: 'platform:key', colorSource: 'note' });
		const cleared = apply(skinned, skinPropertyCommands(skinned, ids, { glowColor: null }));
		expect(skinOf(cleared)).not.toHaveProperty('glowColor');
		const extra = apply(set, skinPropertyCommands(set, ids, { property: { name: 'Ribbon Color', value: '#ff0000' } }));
		expect(skinOf(extra)?.properties).toEqual({ 'Ribbon Color': '#ff0000' });
		const reset = apply(skinned, resetToThemeCommands(skinned, ids));
		expect(reset.track.pieces.some((piece) => piece.skin != null)).toBe(false);
		// Only overrides that leave nothing remove the component
		const back = apply(set, skinPropertyCommands(set, ids, { colorSource: null, onHit: null, glowColor: null }));
		expect(skinOf(back)).toBeUndefined();
	});

	it('should skin marbles too and never touch their physics', () => {
		const project = createStaircaseProject();
		const marble = project.marbles[0];
		if (marble == null) throw new Error('fixture');
		const next = apply(project, builtInSkinCommands(project, { kind: 'pieceType', pieceType: 'marble' }, 'marble:glass'));
		const skinned = next.marbles.find((item) => item.id === marble.id);
		expect(skinned?.skin?.assetId).toBe('marble:glass');
		expect(skinned?.radius).toBe(marble.radius);
		expect(skinned?.start).toEqual(marble.start);
		expect(skinTargetIds(next, { kind: 'pieces', skinnedIds: [marble.id] })).toEqual([marble.id]);
	});

	it('should set the theme once and skip an unchanged theme', () => {
		const project = createStaircaseProject();
		expect(themeCommands(project, project.film.theme.base)).toEqual([]);
		expect(apply(project, themeCommands(project, 'studio')).film.theme).toEqual({ base: 'studio' });
	});

	it('should keep the other camera settings when one changes', () => {
		const project = createStaircaseProject();
		const next = apply(project, cameraCommands(project, { sway: 0.4 }));
		expect(next.film.camera).toEqual({ ...project.film.camera, sway: 0.4 });
	});

	it('should link a skin to the selected pieces only', () => {
		const project = createStaircaseProject();
		const [first, second] = pieceIds(project);
		const next = apply(project, skinCommands(project, { kind: 'pieces', skinnedIds: [first ?? ''] }, 'piano-key'));
		expect(next.track.pieces.find((piece) => piece.id === first)?.skin).toEqual({ assetId: 'piano-key' });
		expect(next.track.pieces.find((piece) => piece.id === second)?.skin).toBeUndefined();
	});

	it('should skin every piece of a type', () => {
		const project = createStaircaseProject();
		const skinned = apply(project, skinCommands(project, { kind: 'pieceType', pieceType: 'platform' }, 'piano-key'));
		expect(skinned.track.pieces.filter((piece) => piece.skin?.assetId === 'piano-key')).toHaveLength(pieceIds(project).length);
	});

	it('should add text on the wall as a Text Decor that reaches Blender as wall text by its Decor key', () => {
		const project = createStaircaseProject();
		const { commands, decorId } = addTextDecorCommands(project, { x: 0.1, y: 0.3 }, { frameHeight: 0.5, body: 'Fin' });
		const next = apply(project, commands);
		const decor = next.film.decor.find((item) => item.id === decorId);
		expect(decor).toMatchObject({ name: 'Fin', source: 'text', position: { x: 0.1, y: 0.3 }, text: { body: 'Fin', size: 0.03 } });
		const build = buildSceneDescription(next, { revision: next.revision, duration: 1, marbles: [], pieces: [], hits: [] } as never, { fps: 30 });
		expect(build.description.wallTexts).toEqual([expect.objectContaining({ id: toDecorKey(decorId), text: 'Fin', size: 0.03, position: { x: 0.1, y: 0.3 }, color: defaultTitleColor(next.film) })]);
		// Blender draws it as text, never as a Decor mesh
		expect(build.description.decor).toBeUndefined();
	});

	it('should map the preview center to the frame band center at the release height', () => {
		const project = createStaircaseProject();
		const release = project.marbles[0]?.start;
		const point = previewPointToWall(project, null, 0, 0.5, 0.5);
		expect(point.x).toBeCloseTo(release?.position.x ?? 0);
		expect(point.y).toBeCloseTo(release?.position.y ?? 0);
		expect(previewPointToWall(project, null, 0, 0.5, 0).y).toBeGreaterThan(point.y);
	});
});

describe('skinAssetPath function', () => {
	it('should point project items at their blend and leave built-in skins alone', () => {
		expect(skinAssetPath('piano-key')).toBe('assets/piano-key/asset.blend');
		expect(skinAssetPath('studio:gold')).toBeNull();
		expect(skinAssetPath(undefined)).toBeNull();
	});
});

describe('itemFitsPieceType function', () => {
	const item = (pieceType?: string, role: 'skin' | 'decoration' = 'skin'): TLibraryItem => ({
		id: 'item',
		scope: 'project',
		path: '/item',
		manifest: { $schema: 'marble-asset@1', id: 'item', label: 'Item', role, pieceType },
		manifestError: null,
		hasAsset: true, packId: null,
		previewUrl: null
	});

	it('should accept skins for the type or for any type and reject decorations', () => {
		expect(itemFitsPieceType(item('platform'), 'platform')).toBe(true);
		expect(itemFitsPieceType(item('rail'), 'platform')).toBe(false);
		expect(itemFitsPieceType(item(undefined), 'windmill')).toBe(true);
		expect(itemFitsPieceType(item('platform', 'decoration'), 'platform')).toBe(false);
	});

	it('should offer a marble only a skin made for marbles', () => {
		expect(itemFitsPieceType(item('marble'), 'marble')).toBe(true);
		expect(itemFitsPieceType(item(undefined), 'marble')).toBe(false);
		expect(itemFitsPieceType(item('platform'), 'marble')).toBe(false);
	});

	it('should say what a skin did on a selection with other piece types or under Color by Note', () => {
		const piece = (id: string, type: string, name: string): TProject['track']['pieces'][number] => ({ id, name, type: type, params: {}, angle: 0, place: { kind: 'free', position: { x: 0, y: 0 } } }) as TProject['track']['pieces'][number];
		const platforms = [1, 2, 3, 4, 5].map((index) => piece(`p${index}`, 'platform', `Platform ${index}`));
		const rail = piece('r1', 'rail', 'Rail 1');
		expect(pieceCountLabel([...platforms, rail])).toBe('5 Platforms, 1 Rail');
		expect(skinAppliedMessage({ skinLabel: 'Copper', pieceType: 'platform', selected: [...platforms, rail], keepsSkinColor: false })).toBe('Copper applied to 5 platforms; Rail 1 kept its skin');
		expect(skinAppliedMessage({ skinLabel: 'Copper', pieceType: 'platform', selected: platforms, keepsSkinColor: false })).toBeNull();
		expect(skinAppliedMessage({ skinLabel: 'Copper', pieceType: 'platform', selected: platforms.slice(0, 1), keepsSkinColor: true })).toBe("Copper applied to 1 platform. It keeps Copper's color with Color by Note");
		expect(skinAppliedMessage({ skinLabel: 'Copper', pieceType: 'platform', selected: platforms, keepsSkinColor: true })).toBe("Copper applied to 5 platforms. They keep Copper's color with Color by Note");
	});

	it('should give a title style its size and default timing, keeping times set by hand', () => {
		// A title made before its style is chosen shows the whole film, as one an agent sets by hand
		const text = { id: 'text-1', text: 'Title', font: 'Bfont Regular', size: 0.03, color: '#ffffff', style: 'endCard' as const };
		const context = { playhead: 6, end: 35, songName: 'Jingle Bells', aspect: 9 / 16 };
		expect(withTitleStyle(text, 'caption', context)).toEqual({ ...text, style: 'caption', size: 0.035, in: 6, out: 9 });
		// Song Name opens the film in the frame, shrunk to fit the frame width
		const songName = withTitleStyle(text, 'songName', context);
		expect(songName).toEqual({ ...text, text: 'Jingle Bells', style: 'songName', size: 0.047, out: 3 });
		expect(withTitleStyle({ ...text, style: 'caption' }, 'endCard', context)).toEqual({ ...text, style: 'endCard', size: 0.08, in: 32 });
		expect(withTitleStyle({ ...text, in: 2 }, 'caption', context).in).toBe(2);
		// A new title starts in its style's own times
		expect(newTitle('songName', context)).toMatchObject({ text: 'Jingle Bells', style: 'songName', size: 0.047, out: 3 });
		expect(newTitle('caption', { ...context, text: 'Verse' })).toMatchObject({ text: 'Verse', name: 'Verse', style: 'caption', in: 6, out: 9 });
	});

	it('should re-time a title only while it still has its style\'s own times', () => {
		const text = { id: 'text-1', text: 'Title', font: 'Bfont Regular', size: 0.03, color: '#ffffff', style: 'caption' as const };
		const context = { playhead: 31, end: 35, songName: null };
		const songName = withTitleStyle(text, 'songName', context);
		expect(songName).toMatchObject({ out: 3 });
		expect(songName.in).toBeUndefined();
		// Song Name's own times become End Card's, then Caption's at the playhead, then the whole film again
		const endCard = withTitleStyle(songName, 'endCard', context);
		expect(endCard).toMatchObject({ in: 32 });
		expect(endCard.out).toBeUndefined();
		const caption = withTitleStyle(endCard, 'caption', context);
		expect(caption).toMatchObject({ in: 31, out: 34 });
		// A caption made earlier at another playhead still has its own 3 s
		expect(withTitleStyle(caption, 'songName', { ...context, playhead: 10 })).toMatchObject({ out: 3 });
		// Times typed by hand stay
		const typed = { ...songName, out: 5 };
		expect(withTitleStyle(typed, 'endCard', context)).toMatchObject({ out: 5 });
		expect(withTitleStyle(typed, 'endCard', context).in).toBeUndefined();
		// A caption near the end of the film still gets 3 s
		expect(withTitleStyle(text, 'caption', { ...context, playhead: 34 })).toMatchObject({ in: 32 });
		expect(titleStyleTiming('caption', { playhead: 0, end: 35 })).toEqual({ out: 3 });
		expect(titleStyleTiming('songName', { playhead: 0, end: 2 })).toEqual({});
	});

	it('should recolor titles and Text that still have the old theme\'s title color when the theme changes', () => {
		const project = createStaircaseProject();
		const title = { id: 'text-1', name: 'Title', text: 'Title', font: 'Bfont Regular', size: 0.03, color: defaultTitleColor(project.film), style: 'caption' as const };
		const custom = { ...title, id: 'text-2', color: '#ff0000' };
		const { decor } = addTextDecorCommands(project, { x: 0, y: 0 }, { frameHeight: 0.5 });
		const text = { ...decor, text: { ...decor.text, color: defaultTitleColor(project.film) } };
		const withTitles = apply(project, [{ type: 'updateFilm', film: { titles: [title, custom], decor: [text] } }]);
		const other = withTitles.film.theme.base === 'studio' ? 'pegboard' : 'studio';
		const next = apply(withTitles, themeCommands(withTitles, other));
		expect(next.film.titles.find((item) => item.id === 'text-1')?.color).toBe(defaultTitleColor(next.film));
		expect(next.film.titles.find((item) => item.id === 'text-2')?.color).toBe('#ff0000');
		expect(next.film.decor[0]?.text?.color).toBe(defaultTitleColor(next.film));
	});
});

describe('hand changes', () => {
	it('should count skins of their own and values set on a layer, and clear them as one edit', () => {
		const project = createStaircaseProject();
		expect(handChangeCount(project)).toBe(0);
		const piece = project.track.pieces[0];
		const changed = apply(project, [
			...skinCommands(project, { kind: 'pieces', skinnedIds: [piece?.id as string] }, 'platform:copper'),
			{ type: 'updateFilm', film: { wall: { color: '#112233', kind: 'grid' }, lights: { key: { strength: 2 }, added: [] } } }
		]);
		expect(handChangeCount(changed)).toBe(4);
		expect(handChangeCount(apply(changed, resetHandChangesCommands(changed)))).toBe(0);
	});

	it("should leave a flattened Zigzag's column look out of the count and the Reset, as the Pattern gave it", () => {
		const base = createStaircaseProject();
		const project = apply(base, themeCommands(base, 'studio'));
		const partner = catalogSkin(resolveElementLook(project.film, 'platform', undefined).skin)?.partner;
		const [first, second] = project.track.pieces.filter((piece) => piece.type === 'platform');
		expect(partner).not.toBeNull();
		const flattened = apply(project, [
			{ type: 'addGroup', group: { id: 'zigzag', name: 'Zigzag', pieceIds: [first?.id as string, second?.id as string] } },
			{ type: 'updatePiece', pieceId: second?.id as string, patch: { skin: { assetId: partner as string } } }
		]);
		expect(handChangeCount(flattened)).toBe(0);
		expect(resetHandChangesCommands(flattened)).toHaveLength(resetHandChangesCommands(project).length);
	});
});

describe('a skin and the label color', () => {
	it("should leave a marble's label color and film color alone when a skin is applied", () => {
		const project = createStaircaseProject();
		const marble = project.marbles[0];
		const target = { kind: 'pieces' as const, skinnedIds: [marble?.id as string] };
		const next = apply(project, builtInSkinCommands(project, target, 'marble:glass-green'));
		const dressed = next.marbles.find((item) => item.id === marble?.id);
		expect(dressed?.skin?.assetId).toBe('marble:glass-green');
		expect(next.marbles[0]?.labelColor).toBe(project.marbles[0]?.labelColor);
	});
});
