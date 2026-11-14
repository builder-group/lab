import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectToFrame, type TCameraTrack, filmCamera } from '@/modules/camera';
import { parseProject, serializeProject, type TDecor, type TProject, type TProjectCommand, toDecorKey, toMadeInBlenderKey, tieOf } from '@/modules/project';
import { buildSceneDescription } from './scene-builder';
import { createSimulator, type TSimulator } from '@/modules/simulation';
import type { TSimulationResult } from '@/modules/simulation';
import { createStaircaseProject } from '@/modules/simulation/fixture-projects';
import { buildOutline, collapsedGroups, DECOR_KEY, groupsOfSelection } from '@/modules/studio/outline';
import { inspectorTarget } from '@/modules/studio/inspector-target';
import { addDecorCommands, assetDecorSource, builtInSource, decorBox, decorOverlaps, deleteDecorCommands, duplicateDecorCommands, madeInBlenderCommands, moveDecorClear, MOVE_CLEAR_MARGIN, overlapLabel, updateDecorCommands } from './decor';
import { DECOR_ITEMS, isFrameEffect } from './decor-catalog';
import { effectDefaults, flakeAt, snowFlakes } from './decor-effects';
import { buildObstacleField, distanceToBox, nearestRunPoint, type TWallBox } from './decor-clearance';
import { applyDecorPatternCommands, decorPatternPlacements, flattenDecorPatternCommands, groupDecorCommands, SCATTER_MARGIN, scatterPlacements, ungroupDecorCommands, type TScatterOptions } from '@/modules/film';
import { NO_BLENDER_OBJECTS, decorTips, checkRun } from '@/modules/building';
import { pieceOutline } from './track-geometry';
import { apply, loadFixture } from '@/modules/project/test-helpers';

/** A Scatter Pattern's commands, made again over its own items when `groupId` names one */
function scatterCommands(project: TProject, result: TSimulationResult, track: TCameraTrack, options: TScatterOptions, groupId = 'group-scatter'): { commands: TProjectCommand[]; count: number } {
	const own = project.film.decorGroups.find((group) => group.id === groupId)?.decorIds ?? [];
	const placements = scatterPlacements(project, result, track, { ...options, ownIds: own });
	return applyDecorPatternCommands(project, { id: groupId }, { kind: 'scatter', sources: options.items.map((item) => item.source), density: options.density, seed: options.seed }, placements);
}

function loadBare(name: string): TProject {
	const project = loadFixture(name);
	// These tests place their own decor
	return { ...project, film: { ...project.film, decor: [] } };
}

/** Distance from a box to a marble's path as a polyline, its radius taken off: the exact check, not the grid the code uses */
function clearanceToRuns(result: TSimulationResult, box: TWallBox): number {
	let best = Infinity;
	for (const marble of result.marbles) {
		let last = marble.samples[0];
		for (const sample of marble.samples) {
			if (sample.time > result.duration) break;
			if (last != null) {
				const [ax, ay, bx, by] = [last.position.x, last.position.y, sample.position.x, sample.position.y];
				const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.001));
				for (let step = 0; step <= steps; step++) {
					best = Math.min(best, distanceToBox(box, ax + ((bx - ax) * step) / steps, ay + ((by - ay) * step) / steps) - marble.radius);
				}
			}
			last = sample;
		}
	}
	return best;
}

describe('Decor', () => {
	let simulator: TSimulator;
	let project: TProject;
	let result: TSimulationResult;
	let track: TCameraTrack;

	beforeAll(async () => {
		simulator = await createSimulator();
		project = loadBare('zigzag');
		result = simulator.simulate(project);
		const camera = filmCamera(project, result).track;
		if (camera == null) throw new Error('The fixture has no film camera');
		track = camera;
	});

	afterAll(() => {
		simulator.dispose();
	});

	function onTheRun(): { x: number; y: number } {
		const sample = result.marbles[0]?.samples[Math.floor((result.marbles[0]?.samples.length ?? 0) / 2)];
		if (sample == null) throw new Error('no samples');
		return sample.position;
	}

	describe('model', () => {
		it('should round-trip decor through the project file', () => {
			const { commands } = addDecorCommands(project, builtInSource('decor:star'), { x: 1, y: 2 });
			const withDecor = apply(apply(project, commands), madeInBlenderCommands(project, 'Tree', { in: 1, out: 2, hidden: true }));
			const [isOk, err, parsed] = parseProject(serializeProject(withDecor));
			if (!isOk) throw err;
			expect(parsed.film.decor).toEqual(withDecor.film.decor);
			expect(parsed.film.madeInBlender).toEqual([{ name: 'Tree', in: 1, out: 2, hidden: true }]);
			expect(parsed.$schema).toBe('marble-project@7');
			expect(project.film.decor).toEqual([]);
		});

		it('should never reach the simulation: the hits are the same with decor over the run', () => {
			const { commands } = addDecorCommands(project, builtInSource('decor:gift-box'), onTheRun());
			const after = simulator.simulate(apply(project, commands));
			expect(after.hits.map((hit) => hit.actualTime)).toEqual(result.hits.map((hit) => hit.actualTime));
		});

		it('should number names', () => {
			const first = apply(project, addDecorCommands(project, builtInSource('decor:star'), { x: 0, y: 0 }).commands);
			const second = apply(first, addDecorCommands(first, builtInSource('decor:star'), { x: 0, y: 0 }).commands);
			expect(second.film.decor.map((item) => item.name)).toEqual(['Star', 'Star 2']);
		});
	});

	describe('commands', () => {
		const added = (): { project: TProject; id: string } => {
			const { commands, decorId } = addDecorCommands(project, builtInSource('decor:star'), { x: 0.1, y: 0.2 });
			return { project: apply(project, commands), id: decorId };
		};

		it('should rename, hide, delete and duplicate', () => {
			const { project: base, id } = added();
			const renamed = apply(base, updateDecorCommands(base, [id], { name: 'North Star' }));
			expect(renamed.film.decor[0]?.name).toBe('North Star');
			const hidden = apply(renamed, updateDecorCommands(renamed, [id], { hidden: true }));
			expect(hidden.film.decor[0]?.hidden).toBe(true);
			const shown = apply(hidden, updateDecorCommands(hidden, [id], { hidden: false }));
			expect(shown.film.decor[0]?.hidden).toBeUndefined();
			const { commands, decorIds } = duplicateDecorCommands(shown, [id]);
			const copied = apply(shown, commands);
			expect(copied.film.decor).toHaveLength(2);
			expect(copied.film.decor[1]?.id).toBe(decorIds[0]);
			expect(copied.film.decor[1]?.position.x).toBeGreaterThan(0.1);
			const deleted = apply(copied, deleteDecorCommands(copied, [id, ...decorIds]));
			expect(deleted.film.decor).toEqual([]);
		});

		it('should clear Made in Blender entries that set nothing', () => {
			const set = apply(project, madeInBlenderCommands(project, 'Tree', { hidden: true }));
			expect(set.film.madeInBlender).toEqual([{ name: 'Tree', hidden: true }]);
			expect(apply(set, madeInBlenderCommands(set, 'Tree', { hidden: null })).film.madeInBlender).toEqual([]);
		});

		it('should send what Blender needs and nothing about scatter tags', () => {
			const { project: base } = added();
			const description = buildSceneDescription(apply(base, madeInBlenderCommands(base, 'Tree', { out: 3 })), result, { fps: 30 }).description;
			expect(description.decor?.[0]).toMatchObject({ item: 'star', scale: 1 });
			expect(description.decor?.[0]?.id.startsWith('decor:')).toBe(true);
			expect(description.madeInBlender).toEqual([{ name: 'Tree', out: 3 }]);
			const asset = apply(project, addDecorCommands(project, assetDecorSource('holly', 'Holly', { width: 0.04, height: 0.02 }), { x: 0, y: 0 }).commands);
			expect(buildSceneDescription(asset, result, { fps: 30 }).description.decor?.[0]).toMatchObject({ assetPath: 'assets/holly/asset.blend' });
		});
	});

	describe('Layers', () => {
		it('should list Decor after Titles in Film only, Made in Blender last', () => {
			const { project: base, decorId } = (() => {
				const { commands, decorId: id } = addDecorCommands(project, builtInSource('decor:star'), { x: 0, y: 0 });
				return { project: apply(project, commands), decorId: id };
			})();
			const objects = [{ name: 'Tree', bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 } }];
			const film = buildOutline(base, { workspace: 'film', blenderObjects: objects });
			const group = film.findIndex((row) => row.id === DECOR_KEY);
			expect(group).toBeGreaterThan(film.findIndex((row) => row.kind === 'camera'));
			expect(film.slice(group + 1).map((row) => row.kind)).toEqual(['decor', 'madeInBlender']);
			expect(buildOutline(base, { workspace: 'track', blenderObjects: objects }).some((row) => row.id === DECOR_KEY || row.kind === 'decor')).toBe(false);
			expect(inspectorTarget(base, [toDecorKey(decorId)])).toEqual({ kind: 'decor', id: decorId });
			expect(inspectorTarget(base, [toMadeInBlenderKey('Tree')])).toEqual({ kind: 'madeInBlender', name: 'Tree' });
		});
	});

	describe('path awareness', () => {
		it('should tip decor over a marble\'s path, through the problem model, as a tip and not a problem', () => {
			const { commands, decorId } = addDecorCommands(project, builtInSource('decor:star'), onTheRun());
			const over = apply(project, commands);
			const run = { ...result, revision: over.revision };
			const preflight = checkRun(over, run, NO_BLENDER_OBJECTS);
			const tip = decorTips(preflight).get(toDecorKey(decorId));
			expect(tip?.severity).toBe('info');
			expect(tip?.label).toMatch(/^Overlaps .+'s path/);
			expect(tip?.target?.workspace).toBe('film');
			const warnings = checkRun(project, result, NO_BLENDER_OBJECTS).warnings;
			expect(preflight.warnings).toBe(warnings);
		});

		it('should say nothing for hidden decor or outside its In and Out', () => {
			const { commands, decorId } = addDecorCommands(project, builtInSource('decor:star'), onTheRun());
			const over = apply(project, commands);
			const hidden = apply(over, updateDecorCommands(over, [decorId], { hidden: true }));
			expect(decorOverlaps(hidden, result, [])).toEqual([]);
			const time = decorOverlaps(over, result, [])[0]?.marbles[0]?.time ?? 0;
			const later = apply(over, updateDecorCommands(over, [decorId], { in: time + 100 }));
			expect(decorOverlaps(later, result, []).length).toBe(0);
		});

		it('should use the bounds Blender reports, and respect Hidden there', () => {
			const { x, y } = onTheRun();
			const object = { name: 'Tree', bounds: { minX: x - 0.02, minY: y - 0.02, maxX: x + 0.02, maxY: y + 0.02 } };
			expect(decorOverlaps(project, result, [object])[0]?.key).toBe(toMadeInBlenderKey('Tree'));
			expect(decorOverlaps(apply(project, madeInBlenderCommands(project, 'Tree', { hidden: true })), result, [object])).toEqual([]);
			expect(decorTips(checkRun(project, result, [object])).has(toMadeInBlenderKey('Tree'))).toBe(true);
		});

		it('should word several marbles', () => {
			expect(overlapLabel(['Melody'])).toBe("Overlaps Melody's path");
			expect(overlapLabel(['Melody', 'Bass'])).toBe("Overlaps Melody's and Bass's paths");
		});

		it('should Move Clear to a spot clear of every run, and the tip should go', () => {
			const { commands, decorId } = addDecorCommands(project, builtInSource('decor:gift-box'), onTheRun());
			const over = apply(project, commands);
			const fix = moveDecorClear(over, result, decorId);
			expect(fix).not.toBeNull();
			const moved = apply(over, fix?.commands ?? []);
			const decor = moved.film.decor[0] as TDecor;
			expect(clearanceToRuns(result, decorBox(decor))).toBeGreaterThanOrEqual(MOVE_CLEAR_MARGIN);
			expect(decorOverlaps(moved, result, [])).toEqual([]);
		});
	});

	describe('Scatter Decor', () => {
		const items = ['decor:bauble-gold', 'decor:snowflake-gold', 'decor:star'].map(builtInSource);
		const options = { items, density: 0.5, seed: 7 };

		it('should be deterministic for a seed and move with another', () => {
			const first = scatterPlacements(project, result, track, options);
			expect(scatterPlacements(project, result, track, options)).toEqual(first);
			expect(scatterPlacements(project, result, track, { ...options, seed: 8 })).not.toEqual(first);
			expect(first.length).toBeGreaterThan(10);
		});

		it('should keep every item clear of every run by the margin', () => {
			const placements = scatterPlacements(project, result, track, options);
			for (const placement of placements) {
				const box = decorBox({ source: placement.source.source, scale: placement.scale, position: placement.position, rotation: placement.rotation });
				expect(clearanceToRuns(result, box)).toBeGreaterThanOrEqual(SCATTER_MARGIN);
			}
			expect(decorOverlaps(apply(project, scatterCommands(project, result, track, options).commands), result, [])).toEqual([]);
		});

		it('should keep the middle of the frame clear as the run passes', () => {
			const field = buildObstacleField(result);
			const placements = scatterPlacements(project, result, track, options);
			expect(placements.length).toBeGreaterThan(5);
			for (const { position } of placements) {
				const near = nearestRunPoint(field, position.x, position.y, 0.25);
				const frame = Math.min(track.frameCount - 1, Math.round((near?.time ?? 0) * track.fps));
				const [u] = projectToFrame(track, frame, position.x, position.y, 0);
				expect(u <= 0.3 || u >= 0.7).toBe(true);
			}
		});

		it('should keep every item clear of the pieces', () => {
			const field = buildObstacleField(result);
			expect(field.x.length).toBeGreaterThan(1000);
			for (const placement of scatterPlacements(project, result, track, options)) {
				const box = decorBox({ source: placement.source.source, scale: placement.scale, position: placement.position, rotation: placement.rotation });
				for (const piece of result.pieces) {
					if (piece.status === 'blocked' || piece.status === 'unreached' || piece.type === 'windmill') continue;
					for (const corner of pieceOutline(piece)) expect(distanceToBox(box, corner.x, corner.y)).toBeGreaterThanOrEqual(SCATTER_MARGIN);
				}
			}
		});

		it('should stay inside what the film camera shows and beside the run', () => {
			for (const placement of scatterPlacements(project, result, track, options)) {
				let isShown = false;
				for (let time = 0; time < track.frameCount / track.fps && !isShown; time += 0.1) {
					isShown = projectsInside(track, time, placement.position);
				}
				expect(isShown).toBe(true);
				expect(clearanceToRuns(result, { x: placement.position.x, y: placement.position.y, halfX: 0, halfY: 0, angle: 0 })).toBeLessThan(0.22);
			}
		});

		it('should place more with more density, mix the set evenly, and leave out text items by default', () => {
			const sparse = scatterPlacements(project, result, track, { ...options, density: 0 });
			const dense = scatterPlacements(project, result, track, { ...options, density: 1 });
			expect(dense.length).toBeGreaterThan(sparse.length);
			const counts = new Map<string, number>();
			for (const placement of dense) counts.set(placement.source.source, (counts.get(placement.source.source) ?? 0) + 1);
			expect(counts.size).toBe(items.length);
			expect(Math.max(...counts.values()) - Math.min(...counts.values())).toBeLessThanOrEqual(1);
			expect(DECOR_ITEMS.filter((item) => !item.scatter).map((item) => item.label)).toEqual(['Particles', 'Burst', 'Color Wash']);
		});

		it('should replace only its own items, in one edit, and keep clear of the user\'s decor', () => {
			// Scatter is live as an Array is: its items are its Group's, and a change makes them again in place
			const { commands: mine, decorId } = addDecorCommands(project, builtInSource('decor:star'), { x: 0.5, y: -3 });
			const base = apply(project, mine);
			const first = scatterCommands(base, result, track, options);
			expect(first.commands).toHaveLength(1);
			const once = apply(base, first.commands);
			const group = once.film.decorGroups[0];
			expect(group).toMatchObject({ name: 'Scatter', pattern: { kind: 'scatter', density: 0.5, seed: 7 } });
			expect(group?.decorIds).toHaveLength(first.count);
			const twice = apply(once, scatterCommands(once, result, track, { ...options, seed: 9 }).commands);
			expect(twice.film.decor.some((item) => item.id === decorId)).toBe(true);
			expect(twice.film.decorGroups).toHaveLength(1);
			expect(twice.film.decor.filter((item) => !twice.film.decorGroups[0]?.decorIds.includes(item.id))).toHaveLength(1);
		});
	});

	describe('Arrays and Scatters', () => {
		const star = builtInSource('decor:star');
		const resolve = (source: string): ReturnType<typeof builtInSource> | null => (source.startsWith('decor:') ? builtInSource(source) : null);
		const line = { kind: 'line' as const, sources: ['decor:star', 'decor:bauble-red'], position: { x: 0.1, y: 0.2 }, rotation: 0, count: 4, width: 0.05, scale: 1 };

		it('should line an Array up from its start and step a Zigzag Array to the side and back, the items in turn', () => {
			const placed = decorPatternPlacements(project, line, { result: null, track: null, resolve }) ?? [];
			expect(placed.map((item) => item.position)).toEqual([0.1, 0.15, 0.2, 0.25].map((x) => ({ x, y: 0.2 })));
			expect(placed.map((item) => item.source.source)).toEqual(['decor:star', 'decor:bauble-red', 'decor:star', 'decor:bauble-red']);
			const zigzag = decorPatternPlacements(project, { ...line, kind: 'zigzag', height: 0.03, rotation: Math.PI / 2 }, { result: null, track: null, resolve }) ?? [];
			// Running up the wall, the side is to the left
			expect(zigzag[1]?.position.x).toBeCloseTo(0.07);
			expect(zigzag[2]?.position).toEqual({ x: 0.1, y: 0.3 });
			// A Scatter waits for a run and its camera
			expect(decorPatternPlacements(project, { kind: 'scatter', sources: ['decor:star'], density: 0.5, seed: 1 }, { result: null, track: null, resolve })).toBeNull();
		});

		it('should make its items again in place, keeping their IDs, and Flatten them into a plain Group', () => {
			const placed = decorPatternPlacements(project, line, { result: null, track: null, resolve }) ?? [];
			const made = apply(project, applyDecorPatternCommands(project, { id: 'group-array' }, line, placed).commands);
			const [group] = made.film.decorGroups;
			expect(group).toMatchObject({ id: 'group-array', name: 'Array', pattern: line });
			const longer = { ...line, count: 6 };
			const again = apply(made, applyDecorPatternCommands(made, { id: 'group-array' }, longer, decorPatternPlacements(made, longer, { result: null, track: null, resolve }) ?? []).commands);
			expect(again.film.decor).toHaveLength(6);
			expect(again.film.decorGroups[0]?.decorIds.slice(0, 4)).toEqual(group?.decorIds);
			// Flatten, like Figma's Detach Instance: the items stay, in a plain Group with the Pattern's name
			const flat = apply(again, flattenDecorPatternCommands(again, 'group-array'));
			expect(flat.film.decor).toEqual(again.film.decor);
			expect(flat.film.decorGroups).toEqual([{ id: 'group-array', name: 'Array', decorIds: again.film.decorGroups[0]?.decorIds }]);
			// ⇧⌘G takes the plain Group apart; a live Pattern stays
			expect(apply(flat, ungroupDecorCommands(flat, ['group-array'])).film.decorGroups).toEqual([]);
			expect(ungroupDecorCommands(again, ['group-array'])).toEqual([]);
			expect(groupDecorCommands(again, [again.film.decor[0]?.id ?? ''])).toBeNull();
			// Deleting its items takes the Pattern along
			expect(apply(again, deleteDecorCommands(again, again.film.decor.map((item) => item.id))).film.decorGroups).toEqual([]);
		});

		it('should group loose Decor by hand, and select a grouped item\'s Group in Layers and the inspector', () => {
			const one = apply(project, addDecorCommands(project, star, { x: 0, y: 0 }).commands);
			const two = apply(one, addDecorCommands(one, star, { x: 0.1, y: 0 }).commands);
			const grouped = groupDecorCommands(two, two.film.decor.map((item) => item.id), 'group-hand');
			const withGroup = apply(two, grouped?.commands ?? []);
			expect(withGroup.film.decorGroups).toEqual([{ id: 'group-hand', name: 'Group', decorIds: two.film.decor.map((item) => item.id) }]);
			const rows = buildOutline(withGroup, { collapsed: [] });
			expect(rows.filter((row) => row.kind === 'decorGroup').map((row) => row.id)).toEqual(['pattern:group-hand']);
			expect(rows.filter((row) => row.kind === 'decor').every((row) => row.depth === 2)).toBe(true);
			expect(inspectorTarget(withGroup, ['pattern:group-hand'])).toEqual({ kind: 'decorGroup', id: 'group-hand' });
			expect(groupsOfSelection(withGroup, [toDecorKey(two.film.decor[0]?.id ?? '')])).toEqual([DECOR_KEY, 'group-hand']);
		});
	});

	describe('agent', () => {
		it('should scatter library items by their asset path with their manifest size', () => {
			const source = assetDecorSource('holly', 'Holly', { width: 0.04, height: 0.03 });
			expect(source.footprint).toEqual({ x: 0.02, y: 0.015 });
			const { commands, count } = scatterCommands(project, result, track, { items: [source], density: 0.5, seed: 1 });
			expect(count).toBeGreaterThan(0);
			expect(new Set(apply(project, commands).film.decor.map((item) => item.source))).toEqual(new Set(['assets/holly/asset.blend']));
		});
	});

	describe('Particles', () => {
		function withEffects(): { project: TProject; result: TSimulationResult; track: TCameraTrack } {
			let project = loadBare('zigzag');
			for (const source of ['decor:snowfall']) project = apply(project, addDecorCommands(project, builtInSource(source), { x: 0, y: 0 }).commands);
			const result = simulator.simulate(project);
			const track = filmCamera(project, result).track;
			if (track == null) throw new Error('The fixture has a film camera');
			return { project, result, track };
		}

		it('come as Library items with their settings', () => {
			expect(DECOR_ITEMS.filter((item) => item.effect === 'snowfall').map((item) => item.label)).toEqual(['Particles']);
			// Particles follow the camera, as an ordinary Decor following something
			expect(effectDefaults('decor:snowfall')).toEqual({ follows: { kind: 'camera' }, snowfall: { density: 0.5, size: 1, speed: 1, color: '#fff1d6' } });
			expect(effectDefaults('decor:star')).toEqual({});
			expect(isFrameEffect({ source: 'decor:snowfall' })).toBe(true);
			expect(isFrameEffect({ source: 'decor:star' })).toBe(false);
		});

		it('have no path warning, no pick and survive a save', () => {
			const { project, result } = withEffects();
			// At the very start of the run, right over the marble's path, they still overlap nothing
			expect(decorOverlaps(project, result, [])).toEqual([]);
			expect(decorTips(checkRun(project, result, [])).size).toBe(0);
			const [isOk, err, loaded] = parseProject(serializeProject(project));
			if (!isOk) throw err;
			expect(loaded.film.decor.map((item) => item.snowfall)).toEqual([{ density: 0.5, size: 1, speed: 1, color: '#fff1d6' }]);
			expect(buildSceneDescription(project, result, { fps: 30 }).description.decor?.map((item) => item.item)).toEqual(['snowfall']);
		});

		it('Scatter Decor ignores them, as items and as obstacles', () => {
			const { project, result, track } = withEffects();
			const items = [builtInSource('decor:star')];
			const bare = loadBare('zigzag');
			const barePlacements = scatterPlacements(bare, simulator.simulate(bare), track, { items, density: 0.3, seed: 1 });
			expect(scatterPlacements(project, result, track, { items, density: 0.3, seed: 1 })).toEqual(barePlacements);
			expect(scatterPlacements(project, result, track, { items: [builtInSource('decor:snowfall')], density: 0.3, seed: 1 })).toEqual([]);
			const placed = scatterPlacements(project, result, track, { items: [...items, builtInSource('decor:snowfall')], density: 0.3, seed: 1 });
			expect(placed.every((placement) => placement.source.source === 'decor:star')).toBe(true);
		});

		it('snow is seeded by the layer and placed by time alone', () => {
			const flakes = snowFlakes('decor-snowfall', 0.5);
			expect(snowFlakes('decor-snowfall', 0.5)).toEqual(flakes);
			expect(snowFlakes('other', 0.5)).not.toEqual(flakes);
			expect(snowFlakes('decor-snowfall', 1).length).toBeGreaterThan(flakes.length);
			const flake = flakes[0];
			if (flake == null) throw new Error('There are flakes');
			expect(flakeAt(flake, 3, 1)).toEqual(flakeAt(flake, 3, 1));
			expect(flakeAt(flake, 3, 1)).not.toEqual(flakeAt(flake, 4, 1));
			const place = flakeAt(flake, 1000, 1);
			expect(place.u >= 0 && place.u < 1 && place.v >= 0 && place.v < 1).toBe(true);
			// Speed 0: it stays where it fell from, apart from its sway
			expect(flakeAt(flake, 1, 0).v).toBe(flakeAt(flake, 99, 0).v);
		});
	});

	function projectsInside(camera: TCameraTrack, time: number, point: { x: number; y: number }): boolean {
		const frame = Math.min(camera.frameCount - 1, Math.round(time * camera.fps));
		return isInFrameAt(camera, frame, point);
	}
});


function isInFrameAt(camera: TCameraTrack, frame: number, point: { x: number; y: number }): boolean {
	const [u, v] = projectToFrame(camera, frame, point.x, point.y, 0);
	return u >= 0 && u <= 1 && v >= 0 && v <= 1;
}

describe('Film Layers', () => {
	it('should open with the marbles closed in both tabs and Decor closed in Film, each toggled the other way by hand', () => {
		const project = createStaircaseProject();
		const marbleId = project.marbles[0]?.id as string;
		expect(collapsedGroups(project, 'film', [])).toEqual(expect.arrayContaining([marbleId, DECOR_KEY]));
		expect(collapsedGroups(project, 'track', [])).toEqual([marbleId]);
		expect(collapsedGroups(project, 'film', [marbleId])).not.toContain(marbleId);
		expect(collapsedGroups(project, 'track', [marbleId])).toEqual([]);
		const rows = buildOutline(project, { workspace: 'film', collapsed: collapsedGroups(project, 'film', []) });
		expect(rows.some((row) => row.kind === 'piece')).toBe(false);
		expect(rows.some((row) => row.kind === 'wall')).toBe(true);
	});

	it('should name the group a selection made elsewhere opens', () => {
		const project = createStaircaseProject();
		const piece = project.track.pieces.find((piece) => tieOf(piece) != null);
		expect(groupsOfSelection(project, [piece?.id as string])).toEqual([tieOf(piece)?.marbleId]);
		expect(groupsOfSelection(project, ['decor:1'])).toEqual([DECOR_KEY]);
		expect(groupsOfSelection(project, ['wall'])).toEqual([]);
	});
});
