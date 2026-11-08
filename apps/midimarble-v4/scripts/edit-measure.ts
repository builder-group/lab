// What an edit in the middle of a song runs again: a note's piece taken out, or put back, at a quarter, half and three
// quarters of two-marble Jingle Bells, as the app lands it (`answerEdit`, then the run). Prints the hops and physics steps
// that ran and the time, and a digest of each landed project and its run, so two commits can be compared for the same
// tracks to the bit. The warm simulator's run is checked against a fresh one's. Nothing here chooses for the app.
// Usage: tsx scripts/edit-measure.ts [out.json]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { answerEdit, withEditAnswer } from '../src/modules/building';
import { tieOf, type TProject } from '../src/modules/project';
import { parseProject } from '../src/modules/project/project-file';
import { createSimulator, type TSimulationResult, type TSimulator } from '../src/modules/simulation';

const [out = ''] = process.argv.slice(2);

// Each hop that runs builds one world and frees it
let worlds = 0;
const free = RAPIER.World.prototype.free;
RAPIER.World.prototype.free = function (this: RAPIER.World): void {
	worlds++;
	free.call(this);
};

const [isOk, error, song] = parseProject(readFileSync('fixtures/jingle-bells.marble.json', 'utf8'));
if (!isOk) throw error;

/** The note's piece of the first marble nearest `share` of the song */
function pieceAt(project: TProject, share: number): string {
	const marble = project.marbles[0];
	const times = new Map((marble?.hits ?? []).map((hit) => [hit.id, hit.time]));
	let best = { id: '', distance: Infinity };
	for (const piece of project.track.pieces) {
		const tie = tieOf(piece);
		if (tie == null || tie.kind !== 'plays' || tie.marbleId !== marble?.id) continue;
		const distance = Math.abs((times.get(tie.hitId) ?? Infinity) - share * project.length);
		if (distance < best.distance) best = { id: piece.id, distance };
	}
	return best.id;
}

function without(project: TProject, id: string): TProject {
	return { ...project, revision: project.revision + 1, track: { ...project.track, pieces: project.track.pieces.filter((piece) => piece.id !== id) } };
}

function digest(value: unknown): string {
	return createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 12);
}

function runDigest(result: TSimulationResult): string {
	return digest([result.duration, result.marbles.map((marble) => marble.samples), result.hits.map((hit) => [hit.hitId, hit.status, hit.actualTime, hit.dot]), result.contacts.map((contact) => [contact.time, contact.marbleId, contact.otherId, contact.speed]), result.pieces.map((piece) => [piece.pieceId, piece.status, piece.position, piece.angle])]);
}

/** Lands an edit as the app does and measures what ran */
function land(simulator: TSimulator, before: TProject, after: TProject): { landed: TProject; result: TSimulationResult; hops: number; steps: number; ms: number } {
	const startWorlds = worlds;
	const started = performance.now();
	const landed = { ...withEditAnswer(after, answerEdit(simulator, { before, after })), revision: after.revision + 1 };
	const result = simulator.simulate(landed);
	return { landed, result, hops: worlds - startWorlds, steps: result.stats?.steps ?? 0, ms: Math.round(performance.now() - started) };
}

// One edit first, so the times below don't carry the engine's warm-up
const warm = await createSimulator();
warm.simulate(song);
land(warm, song, without(song, pieceAt(song, 0.1)));
warm.dispose();

const rows: unknown[] = [];
for (const share of [0.25, 0.5, 0.75]) {
	const id = pieceAt(song, share);
	const bare = without(song, id);
	for (const [edit, before, after] of [
		['remove', song, bare],
		['add', bare, { ...song, revision: bare.revision + 1 }]
	] as const) {
		const simulator = await createSimulator();
		simulator.simulate(before);
		const { landed, result, hops, steps, ms } = land(simulator, before, after);
		const fresh = (await createSimulator()).simulate(landed);
		const row = { share, edit, pieceId: id, hops, steps, ms, project: digest([landed.marbles.map((marble) => marble.handOvers ?? null), landed.track.pieces]), run: runDigest(result), sameAsFresh: runDigest(fresh) === runDigest(result) };
		simulator.dispose();
		rows.push(row);
		console.log(JSON.stringify(row));
	}
}
if (out !== '') writeFileSync(out, JSON.stringify(rows, null, '\t'));
