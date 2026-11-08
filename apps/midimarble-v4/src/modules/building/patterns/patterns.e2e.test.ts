import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyProjectCommands, createProject, isPatternGroup, tieOf, type TMarble, type TPatternGroup, type TPiece, type TProject, type TProjectCommand, type TVec2 } from '@/modules/project';
import { createSimulator, type TSimulator, type TSimulationResult } from '@/modules/simulation';
import { extraStrikes, rollingHits, touchingPairs } from '../track-problems';
import { loadFixture } from '@/modules/project/test-helpers';
import { checkRun, NO_BLENDER_OBJECTS, problemSummary } from '../export-preflight';
import { checkPattern } from './check-pattern';
import { fitPattern } from './fit-pattern';
import { measurePattern } from './measures';
import { patternSpan, runGroupChange } from './run-group';

const MINUTES = 60_000;
let sim: TSimulator;

beforeAll(async () => {
	sim = await createSimulator();
});
afterAll(() => sim.dispose());

const MARBLE = 'marble';

interface TReferenceHits {
	gravity: number;
	release: TMarble['start'];
	startRail: { piece: Pick<TPiece, 'type' | 'params'>; transform: { position: TVec2; angle: number }; path: NonNullable<TPiece['path']> };
	hits: number[];
}

function apply(project: TProject, commands: TProjectCommand[]): TProject {
	const [isOk, err, next] = applyProjectCommands(project, commands);
	if (!isOk) throw err;
	return next;
}

/** The reference's 58 hit times on a bare project, with its release and start rail */
function referenceProject(): TProject {
	const reference = JSON.parse(readFileSync(new URL('../../../../fixtures/reference-hits.json', import.meta.url), 'utf8')) as TReferenceHits;
	const project = createProject({ id: 'chain', title: 'Chain' });
	const marble = project.marbles[0];
	const { piece, transform, path } = reference.startRail;
	if (marble == null) throw new Error('No marble');
	return apply({ ...project, gravity: reference.gravity }, [
		{ type: 'addMarble', marble: { ...marble, id: MARBLE, start: reference.release, hits: reference.hits.map((time, index) => ({ id: `h${index}`, time })) } },
		{ type: 'removeMarble', marbleId: marble.id },
		{ type: 'addPiece', piece: { id: 'start-rail', name: 'Rail 1', ...piece, angle: transform.angle, place: { kind: 'free', position: transform.position }, path } },
		{ type: 'updateProject', patch: { length: (reference.hits.at(-1) ?? 0) + 0.6 } }
	]);
}

const CHAIN: [number, number, 'zigzag' | 'staircase' | 'longRail'][] = [
	[0, 24, 'zigzag'],
	[24, 25, 'longRail'],
	[25, 29, 'staircase'],
	[30, 32, 'zigzag'],
	[32, 33, 'longRail'],
	[33, 42, 'zigzag'],
	[42, 43, 'longRail'],
	[43, 57, 'zigzag']
];

/** The chain as a person or an agent gets it, with no Width asked, and the refusals of the steps that didn't fit */
function buildChain(start: TProject): { project: TProject; refused: string[] } {
	const times = start.marbles[0]?.hits.map((hit) => hit.time) ?? [];
	let project = start;
	const refused: string[] = [];
	for (const [first, last, kind] of CHAIN) {
		const gap = kind === 'longRail' ? 0.02 : 0;
		const check = checkPattern(project, { marbleId: MARBLE, from: (times[first] ?? 0) + gap, to: (times[last] ?? 0) - gap, kind }, { sim });
		if (check.refusal != null) refused.push(check.refusal.words);
		else project = apply(project, check.commands);
	}
	return { project, refused };
}

function gapFalls(result: TSimulationResult): number[] {
	return [24, 32, 42].map((index) => (result.hits[index]?.dot?.y ?? 0) - (result.hits[index + 1]?.dot?.y ?? 0));
}

describe('Patterns chained on the reference hits', () => {
	it('should play all 58 on time on a fresh run with no Width asked, with rails in the gaps, also when an earlier Width changes', { timeout: 5 * MINUTES }, async () => {
		const startedAt = performance.now();
		const { project: chain, refused } = buildChain(referenceProject());
		const chainMs = performance.now() - startedAt;
		// A fresh simulator: a project is opened with nothing resumed, and a marginal bounce can tell
		const fresh = await createSimulator();
		const result = fresh.simulate(chain);
		fresh.dispose();
		const measures = measurePattern(chain, result, MARBLE);
		const falls = gapFalls(result);
		console.log('chain', JSON.stringify({ ...measures, falls, ms: Math.round(chainMs), touching: touchingPairs(chain, result).length, refused }));

		expect(result.hits.filter((hit) => hit.status === 'missed' || hit.status === 'blocked')).toEqual([]);
		expect(extraStrikes(chain, result)).toEqual([]);
		expect(rollingHits(chain, result)).toEqual([]);
		expect(refused).toEqual([]);
		expect(measures.onTime).toBe(58);
		for (const fall of falls) expect(fall).toBeLessThan(0.4);

		const spanOf = (group: TPatternGroup) => { const marble = chain.marbles.find((item) => item.id === MARBLE); return marble != null ? patternSpan(marble, group) : null; };
		const first = chain.track.groups?.filter(isPatternGroup).find((group) => (spanOf(group)?.from ?? Infinity) < 2);
		const firstSpan = first != null ? spanOf(first) : null;
		const changedAt = performance.now();
		const changed = runGroupChange(chain, { marbleId: MARBLE, groupId: first?.id, from: firstSpan?.from ?? 0, to: firstSpan?.to ?? 0, kind: 'zigzag', width: 0.15, bounce: 0.5 }, { sim });
		const after = apply(chain, changed.commands);
		const rerun = sim.simulate(after);
		const again = measurePattern(after, rerun, MARBLE);
		console.log('rerun', JSON.stringify({ onTime: again.onTime, later: changed.later.length, ms: Math.round(performance.now() - changedAt), falls: gapFalls(rerun) }));

		expect(changed.later.length).toBe(chain.track.groups.filter(isPatternGroup).length - 1);
		// Later Groups keep their Width too: what no longer fits is said, not hidden
		if (again.onTime < 58) expect(changed.later.some((item) => item.problems.length > 0)).toBe(true);
	});

	it('should fit real ranges of a built song, and never leave it worse', { timeout: 20 * MINUTES }, () => {
		const project = loadFixture('jingle-bells');
		const ranges = project.marbles.flatMap((marble) => [10, 30].map((first) => ({ marble, first, last: first + 7 })));
		const before = sim.simulate(project);
		const onTime = (result: TSimulationResult): Set<string> => new Set(result.hits.filter((hit) => hit.status === 'onTime' || hit.status === 'drifting').map((hit) => hit.hitId));
		const problems = (next: TProject, result: TSimulationResult): number => problemSummary(checkRun(next, result, NO_BLENDER_OBJECTS), 'track').problems.length;
		const fitted = { zigzag: 0, staircase: 0 };
		for (const { marble, first, last } of ranges) {
			for (const kind of ['zigzag', 'staircase'] as const) {
				const check = checkPattern(project, { marbleId: marble.id, from: marble.hits[first]?.time ?? 0, to: marble.hits[last]?.time ?? 0, kind }, { sim });
				if (check.refusal != null) {
					expect(check.commands).toEqual([]);
					expect(check.refusal.words).toMatch(/Nothing changed\.$/);
					continue;
				}
				fitted[kind]++;
				const after = apply(project, check.commands);
				const result = sim.simulate(after);
				const now = onTime(result);
				expect([...onTime(before)].filter((hitId) => !now.has(hitId))).toEqual([]);
				expect(problems(after, result)).toBeLessThanOrEqual(problems(project, before));
			}
		}
		console.log('fitted', JSON.stringify(fitted), 'of', ranges.length, 'each');
		// A Pattern that's always refused isn't useful. A Staircase fits far less often beside another marble (`references.md`)
		expect(fitted.zigzag).toBeGreaterThanOrEqual(ranges.length / 2);
	});

	it('should answer a hover preview on real rhythm quickly', { timeout: MINUTES }, () => {
		const project = referenceProject();
		const hits = project.marbles[0]?.hits ?? [];
		const start = runGroupChange(project, { marbleId: MARBLE, from: hits[0]?.time ?? 0, to: hits[24]?.time ?? 0, kind: 'zigzag', width: 0.14, bounce: 0.5 }, { sim });
		const base = apply(project, start.commands);
		const times: number[] = [];
		for (let first = 0; first + 8 < 25; first += 2) {
			const from = hits[first]?.time ?? 0;
			const to = hits[first + 8]?.time ?? 0;
			const startedAt = performance.now();
			runGroupChange(base, { marbleId: MARBLE, from, to, kind: 'zigzag', width: 0.14, bounce: 0.5 }, { sim, isPreview: true });
			times.push(performance.now() - startedAt);
		}
		const sorted = [...times].sort((a, b) => a - b);
		const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
		console.log('hover', JSON.stringify({ median: Math.round(median), max: Math.round(sorted.at(-1) ?? 0), n: sorted.length }));
		expect(median).toBeLessThan(1000);
	});
});

describe('Patterns over a rest', () => {
	/** A marble playing these notes, released 0.35 s before the first */
	function smallProject(times: number[]): TProject {
		const project = createProject({ id: 'small', title: 'Small' });
		const marble = project.marbles[0];
		const [first = 1, last = 1] = [times[0], times.at(-1)];
		if (marble == null) throw new Error('No marble');
		return apply(project, [
			{ type: 'addMarble', marble: { ...marble, id: MARBLE, start: { position: { x: 0, y: 0.6 }, time: first - 0.35 }, hits: times.map((time, index) => ({ id: `h${index + 1}`, time })) } },
			{ type: 'removeMarble', marbleId: marble.id },
			{ type: 'updateProject', patch: { length: last + 0.6 } }
		]);
	}
	const ids = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, index) => `h${from + index}`);
	const change = { marbleId: MARBLE, from: 1, to: 2.2, kind: 'zigzag' as const, width: 0.14, bounce: 0.5 };

	it('should say when no rail holds a silence over the rail limit, showing the closest', () => {
		const project = { ...smallProject([1, 3]), gravity: 0.5 };
		const placed = fitPattern({ project, marbleId: MARBLE, hitIds: ['h1'], kind: 'zigzag', width: 0.14, drop: 0.08 }, { sim });
		const rail = fitPattern({ project: placed.project, marbleId: MARBLE, hitIds: ['h1', 'h2'], kind: 'longRail' }, { sim });

		// A Switchback lets go 0.47 s early and touches a piece; the curled ramp shown lets go 0.25 s early
		expect(rail.blocking[0]?.words).toMatch(/^The rail lets go 0\.\d+ s early/);
		expect(rail.blocking[0]?.words).not.toMatch(/touches/);
	});

	it('should hold a rest inside a Zigzag with a Curved Rail fitted with the bars after it', () => {
		// A section change: 0.65 s of silence between two stretches of 0.3 s notes
		const project = smallProject([1, 1.3, 1.6, 2.25, 2.55, 2.85]);
		const fit = fitPattern({ project, marbleId: MARBLE, hitIds: ids(1, 6), kind: 'zigzag', width: 0.1, drop: 0.08 }, { sim });
		expect(fit.blocking).toEqual([]);
		const rail = fit.pieces.find((piece) => piece.type === 'rail');
		expect(tieOf(rail)?.hitId).toBe('h3');
		const played = sim.simulate(apply(project, fit.commands)).hits;
		expect(played.every((hit) => hit.status === 'onTime' || hit.status === 'drifting')).toBe(true);
	});

	it('should hold the marble on a rail across a hop too long for a bounce', () => {
		const project = { ...smallProject([1, 1.25, 1.5, 2.5, 2.74]), gravity: 1 };
		const outcome = runGroupChange(project, { ...change, to: 2.74 }, { sim });
		const result = sim.simulate(apply(project, outcome.commands));

		expect(outcome.madePieces.filter((piece) => piece.type === 'rail')).toHaveLength(1);
		expect(outcome.madePieces.filter((piece) => piece.type === 'platform')).toHaveLength(5);
		expect(outcome.problems.some((problem) => /falls [\d.]+ m/.test(problem.words))).toBe(false);
		expect(result.hits.every((hit) => hit.status === 'onTime' || hit.status === 'drifting')).toBe(true);
	});
});
