import { describe, expect, it } from 'vitest';
import { createHistory, parseProject, pushHistory, serializeProject, undoHistory, type TProject, type TProjectCommand } from '@/modules/project';
import { createStaircaseProject } from '@/modules/simulation/fixture-projects';
import { themeWall } from './display-colors';
import { appliedColors, sceneThemeOverrides, themeCommands } from './project-themes';
import { addLightCommands, deleteLightsCommands, imageCommands, imageLayer, keyLightCommands, keyLightLayer, lightPlacement, resetKeyLightCommands, sceneLayers, updateLightCommands, wallCommands, wallKindOverride, wallLayer } from './scene-layers';
import { apply } from '@/modules/project/test-helpers';
import { handChangeCount, resetHandChangesCommands } from '@/modules/film/film-commands';

function withTheme(base: string): TProject {
	const project = createStaircaseProject();
	return { ...project, film: { ...project.film, theme: { base } } };
}

describe('wall layer', () => {
	it('should show plain Pegboard in its color under the skin None, whatever the theme, and leave it out of a theme\'s changes', () => {
		const project = createStaircaseProject();
		const studio = apply(project, themeCommands(project, 'studio'));
		const colored = apply(studio, [{ type: 'updateFilm', film: { wall: { labelColor: '#2f6f8f' } } }]);
		// Under any other skin the theme's wall stays
		expect(appliedColors(colored.film).wallColor).toBeUndefined();

		const none = apply(colored, wallCommands(colored, { kind: 'none' }));
		expect(appliedColors(none.film).wallColor).toBe('#2f6f8f');
		expect(sceneLayers(none.film).wallKind).toBe('pegboard');
		expect(wallLayer(none.film)).toMatchObject({ kind: 'none', color: '#2f6f8f' });
	});

	it('should override a built-in theme per project and return to the theme on reset', () => {
		const project = withTheme('studio');
		expect(wallLayer(project.film)).toMatchObject({ color: '#a79ebc', kind: 'plaster', own: {} });

		const colored = apply(project, wallCommands(project, { color: '#336699', backgroundColor: '#112233', kind: 'grid' }));
		expect(wallLayer(colored.film)).toMatchObject({ color: '#336699', backgroundColor: '#112233', kind: 'grid' });
		expect(sceneThemeOverrides(colored.film)).toEqual({ wallColor: '#336699', backgroundColor: '#112233' });
		expect(sceneLayers(colored.film)).toEqual({ wallKind: 'grid' });
		expect(themeWall('studio', appliedColors(colored.film), wallKindOverride(colored.film))).toEqual({ color: '#336699', holes: null });

		const reset = apply(colored, wallCommands(colored, { color: null, backgroundColor: null, kind: null }));
		expect(reset.film.wall).toEqual({});
		expect(sceneThemeOverrides(reset.film)).toBeUndefined();
		expect(sceneLayers(reset.film)).toEqual({});
	});

	it('should put peg holes on any theme with the Pegboard skin', () => {
		const project = withTheme('neon');
		const pegs = apply(project, wallCommands(project, { kind: 'pegboard' }));
		expect(themeWall('neon', {}, wallKindOverride(pegs.film)).holes).not.toBeNull();
	});

	it('should keep the override through a theme switch, like a piece skin', () => {
		const project = withTheme('studio');
		const colored = apply(project, wallCommands(project, { color: '#336699' }));
		const neon = apply(colored, themeCommands(colored, 'neon'));
		expect(wallLayer(neon.film).color).toBe('#336699');
	});

	it('should change nothing when the value is already set', () => {
		const colored = apply(withTheme('studio'), wallCommands(withTheme('studio'), { color: '#336699' }));
		expect(wallCommands(colored, { color: '#336699' })).toEqual([]);
	});
});

describe('key light layer', () => {
	it('should read the theme until the project changes it, then reset to the theme', () => {
		const project = withTheme('studio');
		const themed = keyLightLayer(project.film);
		expect(themed).toMatchObject({ color: '#fff9f1', strength: 5.2, own: {} });
		expect(themed.side).toBeLessThan(0);

		const lit = apply(project, keyLightCommands(project, { color: '#FF8800', strength: 9, side: 0.25 }));
		expect(keyLightLayer(lit.film)).toMatchObject({ color: '#ff8800', strength: 9, side: 0.25, height: themed.height });
		expect(sceneThemeOverrides(lit.film)).toEqual({ lightColor: '#ff8800' });
		expect(sceneLayers(lit.film)).toEqual({ keyLight: { strength: 9, side: 0.25 } });
		// Softness: read from the theme until set, stored with the pose, cleared by Reset
		expect(themed.softness).toBeCloseTo(30 / 60);
		const soft = apply(lit, keyLightCommands(lit, { softness: 0.5 }));
		expect(keyLightLayer(soft.film)).toMatchObject({ softness: 0.5 });
		expect(sceneLayers(soft.film).keyLight).toEqual({ strength: 9, side: 0.25, softness: 0.5 });

		const reset = apply(lit, resetKeyLightCommands(lit));
		expect(reset.film.lights).toEqual({ added: [] });
		expect(keyLightLayer(reset.film)).toMatchObject({ color: themed.color, strength: 5.2 });
	});

	it('should turn a travel direction into Side and Height', () => {
		expect(lightPlacement([0, 1, 0])).toEqual({ side: 0, height: 0 });
		expect(lightPlacement([1, 0, 0]).side).toBe(-1);
		expect(lightPlacement([0, 0, -1]).height).toBe(1);
		expect(lightPlacement([0.62, 0.62, -0.48]).side).toBeCloseTo(-0.5, 3);
	});
});

describe('image', () => {
	it("should read the theme's Exposure and Bloom until set, send them to Blender, count them as changes and reset them", () => {
		const project = withTheme('studio');
		expect(imageLayer(project.film)).toEqual({ exposure: 0, bloom: 0, own: {} });
		expect(sceneLayers(project.film).image).toBeUndefined();

		const bright = apply(project, imageCommands(project, { exposure: 1.25, bloom: 0.2 }));
		expect(imageLayer(bright.film)).toMatchObject({ exposure: 1.25, bloom: 0.2 });
		// The scene description carries them apart from the Key Light, where the worker's Color Management and Bloom read them
		expect(sceneLayers(bright.film)).toEqual({ image: { exposure: 1.25, bloom: 0.2 } });
		expect(handChangeCount(bright)).toBe(2);
		// A Pack theme's Image is the default under the project's own
		const packed = { ...bright, film: { ...bright.film, theme: { base: 'studio', image: { exposure: -0.5, bloom: 0.6 } }, image: { exposure: 1.25 } } };
		expect(imageLayer(packed.film)).toMatchObject({ exposure: 1.25, bloom: 0.6 });

		const reset = apply(bright, resetHandChangesCommands(bright));
		expect(imageLayer(reset.film)).toEqual({ exposure: 0, bloom: 0, own: {} });
		expect(imageCommands(reset, { exposure: null })).toEqual([]);
	});
});

describe('added lights', () => {
	it('should add, edit and delete a light, each as one undo step', () => {
		const project = withTheme('studio');
		let history = createHistory(project);
		const edit = (current: TProject, commands: TProjectCommand[]): TProject => {
			const next = apply(current, commands);
			history = pushHistory(history, next);
			return next;
		};
		const { commands, lightId } = addLightCommands(project);
		const added = edit(project, commands);
		expect(added.film.lights.added).toMatchObject([{ id: lightId, name: 'Light 1', color: '#ffffff' }]);
		// The first light fills from the other side of the wall than Studio's Key Light on the left
		expect(added.film.lights.added[0]?.side).toBeGreaterThan(0);

		const changed = edit(added, updateLightCommands(added, lightId, { color: '#00FF88', strength: 4, side: -0.2, height: 0.6 }));
		expect(changed.film.lights.added[0]).toMatchObject({ color: '#00ff88', strength: 4, side: -0.2, height: 0.6 });
		expect(sceneLayers(changed.film).lights).toEqual([{ id: lightId, name: 'Light 1', color: '#00ff88', strength: 4, side: -0.2, height: 0.6 }]);

		const deleted = edit(changed, deleteLightsCommands(changed, [lightId]));
		expect(deleted.film.lights.added).toEqual([]);
		expect(deleted.film.lights).toEqual({ added: [] });

		history = undoHistory(history);
		expect(history.present.film.lights.added[0]?.color).toBe('#00ff88');
		history = undoHistory(history);
		expect(history.present.film.lights.added[0]?.color).toBe('#ffffff');
		history = undoHistory(history);
		expect(history.present.film.lights).toEqual({ added: [] });
	});

	it('should name the next light after the taken ones and ignore unknown IDs', () => {
		const project = withTheme('pegboard');
		const first = apply(project, addLightCommands(project).commands);
		const second = apply(first, addLightCommands(first).commands);
		expect(second.film.lights.added.map((light) => light.name)).toEqual(['Light 1', 'Light 2']);
		expect(updateLightCommands(second, 'light-unknown', { strength: 1 })).toEqual([]);
		expect(deleteLightsCommands(second, ['light-unknown'])).toEqual([]);
	});
});

describe('project file', () => {
	it('should round-trip the layers', () => {
		const project = withTheme('studio');
		const plain = serializeProject(project);
		expect(JSON.parse(plain).film.wall).toEqual({});
		expect(parseProject(plain)[2]).toEqual(project);

		let current = apply(project, wallCommands(project, { color: '#336699', kind: 'grid' }));
		current = apply(current, keyLightCommands(current, { side: -0.4 }));
		current = apply(current, addLightCommands(current).commands);
		const [isParsedOk, , parsed] = parseProject(serializeProject(current));
		expect(isParsedOk).toBe(true);
		expect(parsed?.film.wall).toEqual({ color: '#336699', kind: 'grid' });
		expect(parsed?.film.lights).toEqual(current.film.lights);

		const reset = apply(current, [...wallCommands(current, { color: null, kind: null })]);
		expect(JSON.parse(serializeProject(reset)).film.wall).toEqual({});
	});
});
