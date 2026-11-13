import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createImportCommands } from '@/modules/music';
import { applyProjectCommands, createProject, type TProject } from '@/modules/project';
import { createSimulator, type TSimulator } from '@/modules/simulation';
import { buildTrack, localBuildDeps } from './build-track';
import { releaseFrame } from './release-frame';
import { reasonWords } from './verdict';

let simulator: TSimulator;

beforeAll(async () => {
	simulator = await createSimulator();
});
afterAll(() => simulator.dispose());

/** Two marbles of two notes each, released as the import places them, `MARBLE_SPACING` apart */
function twoMarbles(): TProject {
	const project = createProject({ id: 'release-frame', title: 'Release Frame' });
	const notes = [[1, 1.5], [1.25, 1.75]].map((times) => times.map((time, index) => ({ time, duration: 0.2, midi: 60 + index, velocity: 0.8, id: `note-${index}` })));
	const [isOk, error, applied] = applyProjectCommands(project, createImportCommands(project, { marbles: notes as never }));
	if (!isOk) throw error;
	return applied;
}

/** The project with the second marble's release moved sideways to `x` */
function withSecondAt(project: TProject, x: number): TProject {
	return { ...project, marbles: project.marbles.map((marble, index) => (index === 1 ? { ...marble, start: { ...marble.start, position: { ...marble.start.position, x } } } : marble)) };
}

describe('releaseFrame function', () => {
	it('holds marbles released as the import places them', () => {
		expect(releaseFrame(twoMarbles())).toEqual({ refusal: null, risks: [] });
	});

	it('refuses marbles released further apart than the frame holds, naming them and the fix', () => {
		const project = twoMarbles();
		const [first, second] = project.marbles;
		const { refusal } = releaseFrame(withSecondAt(project, (first?.start.position.x ?? 0) + 0.8));
		expect(refusal).toBe(`${first?.name} and ${second?.name} are released 80 cm apart, and the frame holds marbles at most 56 cm apart, so the first notes of ${first?.name} and ${second?.name} would lie outside the frame. Move a release nearer the other, to within 56 cm.`);
	});

	it('only warns of a release that fits with less room than its band needs', () => {
		const project = twoMarbles();
		const frame = releaseFrame(withSecondAt(project, (project.marbles[0]?.start.position.x ?? 0) + 0.4));
		expect(frame.refusal).toBeNull();
		expect(frame.risks).toHaveLength(2);
	});
});

describe('buildTrack function with releases the frame cannot hold', () => {
	it('places nothing and answers at once with the refusal', async () => {
		const project = twoMarbles();
		const far = withSecondAt(project, (project.marbles[0]?.start.position.x ?? 0) + 0.8);
		const outcome = await buildTrack(far, localBuildDeps(simulator));
		expect(outcome.refusal).toBe(releaseFrame(far).refusal);
		expect(outcome.project).toBe(far);
		expect(outcome.attempts).toBe(0);
	});

	it('builds marbles released as the import places them', async () => {
		const outcome = await buildTrack(twoMarbles(), localBuildDeps(simulator));
		expect(outcome.refusal).toBeNull();
		expect(outcome.risks).toEqual([]);
		expect(outcome.added).toBeGreaterThan(0);
	}, 60_000);
});

describe('reasonWords function for a note outside the frame', () => {
	it('names the release when the release lies outside, and the piece before it otherwise', () => {
		const project = twoMarbles();
		const [first, second] = project.marbles;
		const hitId = second?.hits[0]?.id ?? '';
		const reason = { kind: 'outsideBand', marbleId: second?.id ?? '', hitId } as const;
		expect(reasonWords(project, reason)).toBe(`Note 1 of ${second?.name} lies outside the frame. Turn the piece before it toward the middle of the frame.`);
		const far = withSecondAt(project, (first?.start.position.x ?? 0) + 0.8);
		expect(reasonWords(far, reason)).toBe(`Note 1 of ${second?.name} lies outside the frame. ${first?.name} and ${second?.name} are released 80 cm apart, and the frame holds marbles at most 56 cm apart, so ${second?.name}'s first note would lie outside the frame. Move a release nearer the other, to within 56 cm.`);
	});
});
