import { describe, expect, it } from 'vitest';
import { buildSceneDescription, catalogSkin, ownSkin, resolveElementLook, skinOf, skinAssetPath, themeCommands, defaultTitleColor, themePlatformColor } from '@/modules/scene';
import type { TLibraryItem } from '@/modules/scene';
import { toDecorKey, type TPiece, type TProject, type TSkinTarget } from '@/modules/project';
import { createStaircaseProject } from '@/modules/simulation/fixture-projects';
import { cameraCommands } from '@/modules/camera';
import { addScreenTextCommands, addTextDecorCommands, handChangeCount, resetHandChangesCommands, builtInSkinCommands, itemFitsPieceType, previewPointToWall, resetToThemeCommands, skinPropertyCommands, skinScopeTargets, skinCommands, pieceCountLabel, skinAppliedMessage, screenStyleTiming, withScreenStyle, withTextPlace, type TTextDecor } from './film-commands';
import { apply } from '@/modules/project/test-helpers';

function pieceIds(project: TProject): string[] {
	return project.track.pieces.map((piece) => piece.id);
}

const piecesOf = (ids: readonly (string | undefined)[]): TSkinTarget[] => ids.map((id) => ({ kind: 'piece', id: id ?? '' }));
const scopeOf = (ids: readonly (string | undefined)[]) => ({ kind: 'targets' as const, targets: piecesOf(ids) });
const pieceSkin = (project: TProject, id: string | undefined) => ownSkin(project.film, { kind: 'piece', id: id ?? '' });
const marbleSkin = (project: TProject, id: string | undefined) => ownSkin(project.film, { kind: 'marble', id: id ?? '' });

describe('film commands', () => {
	it('should dress a skin the same in every theme', () => {
		// A skin looks the same in every theme, as the Blender worker dresses it
		const copper = { color: '#3478f6', skin: { assetId: 'platform:copper' } };
		expect(themePlatformColor('neon', copper)).toBe(themePlatformColor('studio', copper));
	});

	it('should link a built-in skin, and follow the theme again with the theme\'s own skin', () => {
		const project = { ...createStaircaseProject(), film: { ...createStaircaseProject().film, theme: { base: 'studio' } } };
		const [first] = pieceIds(project);
		if (first == null) throw new Error('fixture');
		const linked = apply(project, builtInSkinCommands(project, { kind: 'pieceType', pieceType: 'platform' }, 'platform:copper'));
		expect(pieceSkin(linked, first)?.assetId).toBe('platform:copper');
		const cleared = apply(linked, builtInSkinCommands(linked, scopeOf([first]), 'platform:gold'));
		expect(pieceSkin(cleared, first)).toBeUndefined();
	});

	it('should show the theme\'s skin on one piece of a Group that wears another', () => {
		const base = { ...createStaircaseProject(), film: { ...createStaircaseProject().film, theme: { base: 'studio' } } };
		const [first, second] = pieceIds(base);
		if (first == null || second == null) throw new Error('fixture');
		const project = apply(base, [
			{ type: 'addGroup', group: { id: 'steps', name: 'Steps', pieceIds: [first, second] } },
			{ type: 'setSkin', target: { kind: 'group', id: 'steps' }, skin: { assetId: 'platform:copper' } }
		]);
		const worn = (from: TProject, id: string) => skinOf(from, from.track.pieces.find((piece) => piece.id === id) as TPiece)?.assetId;
		expect(worn(project, first)).toBe('platform:copper');
		const picked = apply(project, builtInSkinCommands(project, scopeOf([first]), 'platform:gold'));
		expect(worn(picked, first)).toBe('platform:gold');
		expect(worn(picked, second)).toBe('platform:copper');
	});

	it('should write property overrides as one edit, keep them through a skin change and reset to the theme', () => {
		const project = createStaircaseProject();
		const ids = pieceIds(project).slice(0, 2);
		const commands = skinPropertyCommands(project, piecesOf(ids), { colorSource: 'note', onHit: 'glow', glowColor: '#00ff88' });
		expect(commands).toHaveLength(2);
		const set = apply(project, commands);
		const skinOf = (next: TProject) => pieceSkin(next, ids[0]);
		expect(skinOf(set)).toEqual({ colorSource: 'note', onHit: 'glow', glowColor: '#00ff88' });
		const skinned = apply(set, skinCommands(set, scopeOf(ids), 'platform:key'));
		expect(skinOf(skinned)).toMatchObject({ assetId: 'platform:key', colorSource: 'note' });
		const cleared = apply(skinned, skinPropertyCommands(skinned, piecesOf(ids), { glowColor: null }));
		expect(skinOf(cleared)).not.toHaveProperty('glowColor');
		const extra = apply(set, skinPropertyCommands(set, piecesOf(ids), { property: { name: 'Ribbon Color', value: '#ff0000' } }));
		expect(skinOf(extra)?.properties).toEqual({ 'Ribbon Color': '#ff0000' });
		const reset = apply(skinned, resetToThemeCommands(skinned, piecesOf(ids)));
		expect(reset.film.skins).toEqual([]);
		// Fit isn't a change over the theme, so Reset keeps it
		const fitted = apply(skinned, skinPropertyCommands(skinned, piecesOf(ids), { fit: 'keep' }));
		expect(apply(fitted, resetToThemeCommands(fitted, piecesOf(ids))).film.skins.map((entry) => entry.skin)).toEqual([{ fit: 'keep' }, { fit: 'keep' }]);
		// Only overrides that leave nothing remove the entry
		const back = apply(set, skinPropertyCommands(set, piecesOf(ids), { colorSource: null, onHit: null, glowColor: null }));
		expect(skinOf(back)).toBeUndefined();
	});

	it('should skin marbles too and never touch their physics', () => {
		const project = createStaircaseProject();
		const marble = project.marbles[0];
		if (marble == null) throw new Error('fixture');
		const next = apply(project, builtInSkinCommands(project, { kind: 'pieceType', pieceType: 'marble' }, 'marble:glass'));
		const skinned = next.marbles.find((item) => item.id === marble.id);
		expect(marbleSkin(next, marble.id)?.assetId).toBe('marble:glass');
		// The marble's record, its physics among it, stays the very same
		expect(skinned).toBe(marble);
		expect(skinScopeTargets(next, { kind: 'pieceType', pieceType: 'marble' })).toEqual([{ kind: 'marble', id: marble.id }]);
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
		const next = apply(project, skinCommands(project, scopeOf([first]), 'piano-key'));
		expect(pieceSkin(next, first)).toEqual({ assetId: 'piano-key' });
		expect(pieceSkin(next, second)).toBeUndefined();
	});

	it('should skin every piece of a type', () => {
		const project = createStaircaseProject();
		const skinned = apply(project, skinCommands(project, { kind: 'pieceType', pieceType: 'platform' }, 'piano-key'));
		expect(skinned.film.skins.filter((entry) => entry.skin.assetId === 'piano-key')).toHaveLength(pieceIds(project).length);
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

	const screenText = (style: 'caption' | 'songName' | 'endCard', timing: { in?: number; out?: number } = {}): TTextDecor => ({
		id: 'text-1',
		name: 'Text',
		source: 'text',
		position: { x: 0, y: 0 },
		scale: 1,
		rotation: 0,
		text: { body: 'Text', font: 'Bfont Regular', size: 0.03, color: '#ffffff', screen: { style } },
		...timing
	});

	it('should give a Text on the screen its style\'s size and default timing, keeping times set by hand', () => {
		// One made before its style is chosen shows the whole film, as one an agent sets by hand
		const text = screenText('endCard');
		const context = { playhead: 6, end: 35, songName: 'Jingle Bells', aspect: 9 / 16 };
		expect(withScreenStyle(text, 'caption', context)).toEqual({ ...text, text: { ...text.text, size: 0.035, screen: { style: 'caption' } }, in: 6, out: 9 });
		// Song Name opens the film in the frame, shrunk to fit the frame width
		expect(withScreenStyle(text, 'songName', context)).toEqual({ ...text, name: 'Jingle Bells', text: { ...text.text, body: 'Jingle Bells', size: 0.047, screen: { style: 'songName' } }, out: 3 });
		expect(withScreenStyle(screenText('caption'), 'endCard', context)).toMatchObject({ text: { size: 0.08, screen: { style: 'endCard' } }, in: 32 });
		expect(withScreenStyle({ ...text, in: 2 }, 'caption', context).in).toBe(2);
		// A time at a Marker is set by hand too
		expect(withScreenStyle({ ...text, in: { markerId: 'drop' } }, 'caption', context).in).toEqual({ markerId: 'drop' });
		// A new Text starts in its style's own times
		const project = createStaircaseProject();
		expect(addScreenTextCommands(project, 'songName', { ...context, end: project.length }).decor).toMatchObject({ name: 'Jingle Bells', source: 'text', text: { body: 'Jingle Bells', size: 0.047, screen: { style: 'songName' } }, out: 3 });
		expect(addScreenTextCommands(project, 'caption', { ...context, playhead: 1, end: project.length }, { body: 'Verse' }).decor).toMatchObject({ name: 'Verse', text: { body: 'Verse', screen: { style: 'caption' } }, in: 1, out: 4 });
	});

	it('should re-time a Text on the screen only while it still has its style\'s own times', () => {
		const text = screenText('caption');
		const context = { playhead: 31, end: 35, songName: null, aspect: 9 / 16 };
		const songName = withScreenStyle(text, 'songName', context);
		expect(songName).toMatchObject({ out: 3 });
		expect(songName.in).toBeUndefined();
		// Song Name's own times become End Card's, then Caption's at the playhead, then the whole film again
		const endCard = withScreenStyle(songName, 'endCard', context);
		expect(endCard).toMatchObject({ in: 32 });
		expect(endCard.out).toBeUndefined();
		const caption = withScreenStyle(endCard, 'caption', context);
		expect(caption).toMatchObject({ in: 31, out: 34 });
		// A caption made earlier at another playhead still has its own 3 s
		expect(withScreenStyle(caption, 'songName', { ...context, playhead: 10 })).toMatchObject({ out: 3 });
		// Times typed by hand stay
		const typed = { ...songName, out: 5 };
		expect(withScreenStyle(typed, 'endCard', context)).toMatchObject({ out: 5 });
		expect(withScreenStyle(typed, 'endCard', context).in).toBeUndefined();
		// A caption near the end of the film still gets 3 s
		expect(withScreenStyle(text, 'caption', { ...context, playhead: 34 })).toMatchObject({ in: 32 });
		expect(screenStyleTiming('caption', { playhead: 0, end: 35 })).toEqual({ out: 3 });
		expect(screenStyleTiming('songName', { playhead: 0, end: 2 })).toEqual({});
	});

	it('should move a Text between the wall and the screen, keeping its words and color', () => {
		const project = createStaircaseProject();
		const { decor } = addTextDecorCommands(project, { x: 0.2, y: -0.4 }, { frameHeight: 0.5, body: 'Verse' });
		const context = { playhead: 2, end: 35, songName: null, aspect: 9 / 16 };
		const onScreen = withTextPlace({ ...decor, follows: { kind: 'camera' } }, 'screen', context, { point: { x: 0, y: 0 }, frameHeight: 0.5 });
		expect(onScreen).toMatchObject({ position: { x: 0, y: 0 }, text: { body: 'Verse', size: 0.035, screen: { style: 'caption' } }, in: 2, out: 5 });
		expect(onScreen.follows).toBeUndefined();
		const onWall = withTextPlace(onScreen, 'wall', context, { point: { x: 0.1, y: -0.3 }, frameHeight: 0.5 });
		expect(onWall).toMatchObject({ position: { x: 0.1, y: -0.3 }, text: { body: 'Verse', size: 0.03 }, in: 2, out: 5 });
		expect(onWall.text.screen).toBeUndefined();
		expect(withTextPlace(onWall, 'wall', context, { point: { x: 9, y: 9 }, frameHeight: 0.5 })).toBe(onWall);
	});

	it('should recolor Text that still has the old theme\'s title color when the theme changes', () => {
		const project = createStaircaseProject();
		const title = { ...screenText('caption'), text: { ...screenText('caption').text, color: defaultTitleColor(project.film) } };
		const custom = { ...title, id: 'text-2', text: { ...title.text, color: '#ff0000' } };
		const { decor } = addTextDecorCommands(project, { x: 0, y: 0 }, { frameHeight: 0.5 });
		const text = { ...decor, text: { ...decor.text, color: defaultTitleColor(project.film) } };
		const withTitles = apply(project, [{ type: 'updateFilm', film: { decor: [text, title, custom] } }]);
		const other = withTitles.film.theme.base === 'studio' ? 'pegboard' : 'studio';
		const next = apply(withTitles, themeCommands(withTitles, other));
		expect(next.film.decor.find((item) => item.id === 'text-1')?.text?.color).toBe(defaultTitleColor(next.film));
		expect(next.film.decor.find((item) => item.id === 'text-2')?.text?.color).toBe('#ff0000');
		expect(next.film.decor[0]?.text?.color).toBe(defaultTitleColor(next.film));
	});
});

describe('hand changes', () => {
	it('should count skins of their own and values set on a layer, and clear them as one edit', () => {
		const project = createStaircaseProject();
		expect(handChangeCount(project)).toBe(0);
		const piece = project.track.pieces[0];
		const changed = apply(project, [
			...skinCommands(project, scopeOf([piece?.id]), 'platform:copper'),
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
			{ type: 'setSkin', target: { kind: 'piece', id: second?.id as string }, skin: { assetId: partner as string } }
		]);
		expect(handChangeCount(flattened)).toBe(0);
		expect(resetHandChangesCommands(flattened)).toHaveLength(resetHandChangesCommands(project).length);
	});
});

describe('a skin and the label color', () => {
	it("should leave a marble's label color and film color alone when a skin is applied", () => {
		const project = createStaircaseProject();
		const marble = project.marbles[0];
		const target = { kind: 'targets' as const, targets: [{ kind: 'marble' as const, id: marble?.id as string }] };
		const next = apply(project, builtInSkinCommands(project, target, 'marble:glass-green'));
		expect(marbleSkin(next, marble?.id)?.assetId).toBe('marble:glass-green');
		expect(next.marbles[0]?.labelColor).toBe(project.marbles[0]?.labelColor);
	});
});
