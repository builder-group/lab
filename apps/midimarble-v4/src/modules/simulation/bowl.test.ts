import { beforeAll, describe, expect, it } from 'vitest';
import { type TPiece, type TProject } from '@/modules/project';
import { bowlCatch, bowlOfMarble } from './bowl';
import { createBareRunProject } from './fixture-projects';
import { bowlGeometry } from './piece-layout';
import { bowlDefinition, resolvePieceParams } from './pieces';
import { createSimulator, type TSimulator } from './simulate';

let simulator: TSimulator;

beforeAll(async () => {
	simulator = await createSimulator();
});

/** A marble that falls onto a free Bowl whose mouth is at the origin, arriving at `speed` with `vx` sideways */
function drop(speed: number, vx: number, gravity = 0.5): TProject {
	const g = 9.81 * gravity;
	const height = (speed * speed) / (2 * g);
	const time = speed / g;
	const project = createBareRunProject({
		id: 'bowl',
		title: 'Bowl',
		end: time + 2.5,
		gravity,
		marbles: [{ x: -vx * time, y: height, releaseTime: 0, velocity: { x: vx, y: 0 }, hitTimes: [] }]
	});
	project.track.pieces.push({ ...FREE_BOWL, place: { kind: 'free', position: { x: 0, y: 0 } } });
	return project;
}

const FREE_BOWL: TPiece = { id: 'bowl-1', name: 'Bowl 1', type: 'bowl', params: {}, angle: 0, place: { kind: 'free', position: { x: 0, y: 0 } } };

describe('bowlGeometry', () => {
	it('lies around the marble on the side `mirror` picks, its mouth clear of the wire', () => {
		const params = resolvePieceParams('bowl', {});
		const plain = bowlGeometry(params, { x: 0, y: 0 }, 0.012);
		const mirrored = bowlGeometry({ ...params, mirror: 1 }, { x: 0, y: 0 }, 0.012);
		expect(plain.center.x).toBeLessThan(0);
		expect(mirrored.center.x).toBeGreaterThan(0);
		expect(plain.top).toBeGreaterThan(0);
		expect(plain.bottom).toBeLessThan(-0.05);
	});

	it('closes into a bowl with both rims over the center', () => {
		const bowl = bowlGeometry(resolvePieceParams('bowl', {}), { x: 0, y: 0 }, 0.012);
		const first = bowl.wire[0];
		const last = bowl.wire[bowl.wire.length - 1];
		expect(first?.y).toBeCloseTo(last?.y ?? 0, 6);
		expect((first?.y ?? 0) - bowl.center.y).toBeGreaterThan(0.03);
	});
});

describe('bowlCatch', () => {
	it('catches the marble and holds it, up to 3 m/s', () => {
		// Faster, the marble can swirl up and out of its mouth
		for (const speed of [1, 1.5, 2, 3]) {
			for (const vx of [0, 0.3, 0.6]) {
				const result = simulator.simulate(drop(speed, vx));
				const caught = bowlCatch(result, FREE_BOWL);
				expect(caught.status, `${speed} m/s, ${vx} m/s sideways`).toBe('caught');
			}
		}
	}, 20_000);

	it('catches at Earth gravity too', () => {
		for (const speed of [1.5, 3, 4]) expect(bowlCatch(simulator.simulate(drop(speed, 0.3, 1)), FREE_BOWL).status).toBe('caught');
	});

	it('belongs to the marble it follows, though another marble grazes it first', () => {
		const result = simulator.simulate(drop(2, 0));
		const [own] = result.marbles;
		const [landing] = result.contacts.filter((contact) => contact.otherId === FREE_BOWL.id);
		if (own == null || landing == null) throw new Error('The marble lands in the Bowl');
		// Another marble touches the rim just before and falls on far from it
		const passing = { ...own, marbleId: 'other', samples: own.samples.map((sample) => ({ ...sample, position: { x: sample.position.x + 1, y: sample.position.y } })) };
		const grazed = { ...result, marbles: [...result.marbles, passing], contacts: [{ ...landing, marbleId: 'other', time: landing.time - 0.01 }, ...result.contacts] };
		const tied: TPiece = { ...FREE_BOWL, place: { kind: 'follows', marbleId: own.marbleId, hitId: 'last' } };
		expect(bowlCatch(grazed, tied)).toMatchObject({ status: 'caught', enterTime: landing.time });
	});

	it('reports a marble that falls past the Bowl as missed', () => {
		const project = drop(2, 0);
		const bowl = project.track.pieces.find((piece) => piece.id === 'bowl-1');
		if (bowl?.place.kind === 'free') bowl.place.position = { x: 0.3, y: 0 };
		expect(bowlCatch(simulator.simulate(project), FREE_BOWL).status).toBe('missed');
	});

	it('plays no note', () => {
		expect(bowlDefinition.musical).not.toBe(true);
		expect(bowlOfMarble(drop(1, 0), 'marble-1')).toBeUndefined();
	});
});
