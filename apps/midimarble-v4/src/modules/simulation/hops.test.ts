import { beforeAll, describe, expect, it } from 'vitest';
import { createMarble, tieOf, type TProject } from '@/modules/project';
import { loadFixture } from '@/modules/project/test-helpers';
import { createStaircaseProject } from './fixture-projects';
import { createLinkedPiece } from './placement';
import { createSimulator, handOversOf, type TSimulator } from './simulate';
import type { TSimulationResult } from './types';

let chain: TSimulator;
let oneWorld: TSimulator;

beforeAll(async () => {
	chain = await createSimulator();
	oneWorld = await createSimulator({ isOneRun: true });
});

function expectSameRun(a: TSimulationResult, b: TSimulationResult, name: string): void {
	expect(a.marbles.map((track) => track.samples.length), name).toEqual(b.marbles.map((track) => track.samples.length));
	for (const [index, track] of a.marbles.entries()) {
		const other = b.marbles[index];
		for (const [i, sample] of track.samples.entries()) expect(sample, `${name} ${track.marbleId} sample ${i}`).toEqual(other?.samples[i]);
	}
	expect(a.hits, name).toEqual(b.hits);
	expect(a.contacts, name).toEqual(b.contacts);
}

function withoutHandOvers(project: TProject): TProject {
	return { ...project, marbles: project.marbles.map(({ handOvers: _, ...marble }) => marble) };
}

function withHandOvers(simulator: TSimulator, project: TProject): TProject {
	const walk = simulator.walk(project);
	return { ...project, marbles: project.marbles.map((marble, index) => ({ ...marble, handOvers: handOversOf(walk, index) })) };
}

describe('hops', () => {
	it.each(['zigzag', 'long-gap', 'windmill', 'two-marbles', 'staircase'])('should run %s the same to the bit as one long world', (name) => {
		const project = withoutHandOvers(loadFixture(name));

		expectSameRun(chain.simulate(project), oneWorld.simulate(project), name);
	});

	it.each(['zigzag', 'windmill', 'two-marbles'])('should run %s from its stored hand-overs as it ran without them', (name) => {
		const project = withoutHandOvers(loadFixture(name));
		const fresh = chain.simulate(project);

		expectSameRun(chain.simulate(withHandOvers(chain, project)), fresh, name);
	});

	it('should run a marble into the platform another marble placed during its hop, as one long world does', () => {
		// Prepare: B's platform enters under A while A's first hop, to its only note, is long
		const project = createStaircaseProject();
		project.length = 1.6;
		project.track.pieces = [];
		project.marbles = [
			{ ...createMarble(0, { x: 0, y: 0.5 }, 'marble-a'), radius: 0.008, start: { position: { x: 0, y: 0.5 }, time: 0 }, hits: [{ id: 'a-1', time: 1 }] },
			{ ...createMarble(1, { x: 0, y: 0.3 }, 'marble-b'), radius: 0.008, start: { position: { x: 0, y: 0.3 }, time: 0 }, hits: [{ id: 'b-1', time: 0.15 }] }
		];
		project.track.pieces.push(createLinkedPiece('platform', 'marble-b', 'b-1', 0.5, { pieces: project.track.pieces, id: 'platform-b' }));
		project.track.pieces.push(createLinkedPiece('platform', 'marble-a', 'a-1', 0, { pieces: project.track.pieces, id: 'platform-a' }));

		// Act
		const run = chain.simulate(project);

		// Assert
		expectSameRun(run, oneWorld.simulate(project), 'two marbles');
		expect(run.hits.find((hit) => hit.hitId === 'b-1')?.status).toBe('onTime');
		expect(run.contacts.some((contact) => contact.marbleId === 'marble-a' && contact.otherId === 'platform-b')).toBe(true);
		// Asked again, the hop run before and after the platform came are both kept
		expect(chain.simulate(project).stats.steps).toBe(0);
	});

	it('should run nothing again when nothing changed', () => {
		const project = loadFixture('zigzag');
		chain.simulate(project);

		expect(chain.simulate(project).stats.steps).toBe(0);
	});

	it('should keep a shifted hop and move it whole', () => {
		const project = withHandOvers(chain, loadFixture('zigzag'));
		const run = chain.simulate(project);
		const marble = project.marbles[0];
		const from = marble?.handOvers?.[8];
		if (marble == null || from == null) throw new Error('No hand-over');
		const shifted = { ...project, marbles: [{ ...marble, handOvers: (marble.handOvers ?? []).map((handOver) => (handOver.step >= from.step ? { ...handOver, origin: { x: 0.004, y: -0.002 } } : handOver)) }] };

		const moved = chain.simulate(shifted);

		// A hop before it lands within a seam, so the hand-over stands. Only the hop that starts there sees what stands near it move
		expect(moved.stats.steps).toBeLessThan(200);
		const samples = run.marbles[0]?.samples ?? [];
		const after = moved.marbles[0]?.samples ?? [];
		for (const [i, sample] of samples.entries()) {
			if (sample.time * 240 < from.step + 1) expect(after[i]).toEqual(sample);
			else {
				expect(after[i]?.position.x).toBe(sample.position.x + 0.004);
				expect(after[i]?.position.y).toBe(sample.position.y - 0.002);
			}
		}
		expect(moved.hits.every((hit) => hit.status === 'onTime')).toBe(true);
	});

	it('should run only the hops near a piece added in their way', () => {
		const project = loadFixture('zigzag');
		chain.simulate(project);
		const far: TProject = { ...project, track: { ...project.track, pieces: [...project.track.pieces, { id: 'far', type: 'platform', params: {}, angle: 0, place: { kind: 'free', position: { x: 30, y: 30 } } }] } };

		const run = chain.simulate(far);

		expect(run.stats.steps).toBe(0);
		expectSameRun(run, chain.simulate(project), 'zigzag');
	});

	it("should keep another marble's later hops when a piece is taken out earlier in the song", () => {
		// Prepare: two marbles a meter apart, A's second note between B's second and third
		const project = createStaircaseProject();
		project.length = 1.2;
		project.track.pieces = [];
		project.marbles = [
			{ ...createMarble(0, { x: 0, y: 0.5 }, 'marble-a'), radius: 0.008, start: { position: { x: 0, y: 0.5 }, time: 0 }, hits: [{ id: 'a-1', time: 0.3 }, { id: 'a-2', time: 0.6 }] },
			{ ...createMarble(1, { x: 1, y: 0.5 }, 'marble-b'), radius: 0.008, start: { position: { x: 1, y: 0.5 }, time: 0 }, hits: [{ id: 'b-1', time: 0.2 }, { id: 'b-2', time: 0.4 }, { id: 'b-3', time: 0.8 }] }
		];
		for (const [marbleId, hitId] of [['marble-a', 'a-1'], ['marble-a', 'a-2'], ['marble-b', 'b-1'], ['marble-b', 'b-2'], ['marble-b', 'b-3']] as const) {
			project.track.pieces.push(createLinkedPiece('platform', marbleId, hitId, 0, { pieces: project.track.pieces, id: `platform-${hitId}` }));
		}
		chain.simulate(project);
		const taken: TProject = { ...project, track: { ...project.track, pieces: project.track.pieces.filter((piece) => piece.id !== 'platform-a-2') } };

		// Act
		const walk = chain.walk(taken);

		// Assert: B's hop after the note A lost comes from the store too
		expect(walk.marbles[1]?.hops.map((hop) => hop.isKept)).toEqual([true, true, true, true]);
	});

	it('should run a free windmill\'s new Bounce rather than replay the kept hops', async () => {
		// Prepare
		const fixture = withoutHandOvers(loadFixture('windmill'));
		const placed = chain.simulate(fixture).pieces.find((piece) => piece.pieceId === 'windmill-1');
		if (placed == null) throw new Error('No windmill');
		const withBounce = (bounce: number): TProject => ({
			...fixture,
			track: { ...fixture.track, pieces: fixture.track.pieces.map((piece) => (piece.id === 'windmill-1' ? { ...piece, params: { ...piece.params, bounce }, angle: placed.angle, place: { kind: 'free', position: placed.position } } : piece)) }
		});
		const kept = chain.simulate(withBounce(0.5));
		const fresh = (await createSimulator()).simulate(withBounce(0.9));
		expect(fresh.contacts).not.toEqual(kept.contacts);

		// Act
		const run = chain.simulate(withBounce(0.9));

		// Assert
		expectSameRun(run, fresh, 'windmill');
	});

	it.each(['zigzag', 'two-marbles'])('should run %s trials at a note from the checkpoint before it as from the release', async (name) => {
		// Prepare: the song built up to a note of the first marble, as a search has it, and trials of a platform there
		const project = withoutHandOvers(loadFixture(name));
		const marble = project.marbles[0];
		const hit = marble?.hits[Math.floor(marble.hits.length / 2)];
		if (marble == null || hit == null) throw new Error('No note');
		const timeOf = new Map(marble.hits.map((item) => [item.id, item.time]));
		const pieces = project.track.pieces.filter((piece) => {
			const tie = tieOf(piece);
			return tie?.marbleId !== marble.id || (timeOf.get(tie.hitId) ?? Infinity) < hit.time;
		});
		const before: TProject = { ...project, track: { ...project.track, pieces } };
		const trial = (angle: number): TProject => ({ ...before, length: Math.min(project.length, hit.time + 0.4), track: { ...before.track, pieces: [...pieces, createLinkedPiece('platform', marble.id, hit.id, angle, { pieces, id: 'trial' })] } });
		const resumed = await createSimulator();
		resumed.simulate(before);

		// Act
		const runs = [-0.2, 0, 0.2].map((angle) => resumed.simulate(trial(angle)));
		const firstPiece = pieces.find((piece) => tieOf(piece)?.marbleId === marble.id);
		const turnedEarly: TProject = { ...before, track: { ...before.track, pieces: pieces.map((piece) => (piece === firstPiece ? { ...piece, angle: piece.angle + 0.1 } : piece)) } };
		const early = resumed.simulate(turnedEarly);
		const again = resumed.simulate(before);

		// Assert: later trials went on from a checkpoint, and every run is the one walked from the release
		expect(runs.slice(1).every((run) => (run.stats.resumedFrom ?? 0) > 0)).toBe(true);
		const fromRelease = await createSimulator({ resumes: false });
		for (const [index, angle] of [-0.2, 0, 0.2].entries()) expectSameRun(runs[index] as TSimulationResult, fromRelease.simulate(trial(angle)), `${name} at ${angle}`);
		expectSameRun(early, fromRelease.simulate(turnedEarly), `${name} turned early`);
		expectSameRun(again, fromRelease.simulate(before), `${name} again`);
	});

	it('should run a marble that fell out again when the run reaches further down', async () => {
		// Prepare: a marble with no pieces falls out of the run; a piece far off and deep then lowers the fall limit
		const project: TProject = { ...withoutHandOvers(loadFixture('zigzag')), length: 6 };
		project.track = { ...project.track, pieces: [] };
		const deeper: TProject = { ...project, track: { ...project.track, pieces: [{ id: 'deep', type: 'platform', params: {}, angle: 0, place: { kind: 'free', position: { x: 30, y: -40 } } }] } };
		const fell = chain.simulate(project);

		// Act
		const run = chain.simulate(deeper);

		// Assert
		expect(fell.marbles[0]?.samples.at(-1)?.time ?? Infinity).toBeLessThan(5);
		expectSameRun(run, (await createSimulator()).simulate(deeper), 'deeper');
		expect(run.marbles[0]?.samples.length).toBeGreaterThan(fell.marbles[0]?.samples.length ?? 0);
	});

	it('should take a windmill where the hand-over has it', () => {
		const project = withHandOvers(chain, loadFixture('windmill'));
		const handOvers = project.marbles[0]?.handOvers ?? [];

		expect(handOvers.some((handOver) => (handOver.rotors ?? []).some((rotor) => rotor.spin !== 0))).toBe(true);
	});
});
