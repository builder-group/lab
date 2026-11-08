import { Err, Ok, type TResult } from 'tuple-result';
import type { TPiece, TProject, TVec2 } from '@/modules/project';
import { gravityOf, hitPlace, nextPieceName, switchbackHoldTime, railParams, resolvePieceParams, type TSimulationResult } from '@/modules/simulation';
import { touchingPairs } from '../track-problems';
import { checkGapPiece, findEntryTime, type TGapPieceProposal } from '../gap-pieces';
import { sampleAt, withPiece } from './fit-bars';
import { frameBand } from '../frame-band';
import { stageBand, startRailId } from '@/modules/scene';
import { type TSimulateFn } from '../trials';

// Long Rail: a rail whose shape is solved so the marble leaves it a chosen time before the next hit, against the real
// simulator. Promoted from the Patterns experiment (`.local/patterns/longrail.mts`).

const DEGREE = Math.PI / 180;
/** Seconds from where a short ramp stops holding well and a Switchback takes over (the report's 1.5 s) */
const RAMP_LIMIT = 1.55;
/**
 * How far a ramp's wire curls up behind where the marble meets it, so it reads as one curved wire as the reference's
 * between sections do; a ramp without the curl is tried only where no curled one holds. Bending the part the marble rides
 * held fewer rests: a wire that ran uphill at its end took Build Entire Track on Jingle Bells from about 20 s to over
 * 80 s
 */
const RAMP_CURLS = [70 * DEGREE, 0];
/** The curl's length, the plain lead-in's without one, and the steps the curl is drawn in */
const RAMP_CURL_LENGTH = 0.04;
const RAMP_LEAD = 0.006;
const RAMP_CURL_STEPS = 4;

interface TRailFit {
	piece: TPiece;
	project: TProject;
	kind: 'ramp' | 'switchback';
	/** Seconds it was asked to hold the marble, and how far off it came */
	wanted: number;
	holdErr: number;
	dot: TVec2 | null;
	sims: number;
	width: number;
	turns: number;
	slope: number;
	isTouching: boolean;
}

interface TRailAnswer {
	fit: TRailFit | null;
	/** What went wrong most often while looking, in words that finish "No rail holds the marble here:" */
	why: string | null;
}

interface TTrial extends TRailFit {
	why: string | null;
}

/** Seconds a rail may let go off its time and still fit, as the Curved Rail's verdict says */
export const HOLD_LIMIT = 0.05;

export interface TLongRailOptions {
	onTry?: () => void;
	/** Only the single ramp, never the Switchback layout */
	isSingle?: boolean;
	id?: string;
}

/**
 * The rail up to a hit, or why none holds the marble: the longest hold tried and what went wrong with it. It starts at
 * the note before, or at the marble's release with no hit: then it's the marble's start rail, tied to no hit. Up to
 * `RAMP_LIMIT` a single ramp is tried first and kept when it fits, before the Switchback layout's hooks
 */
export function fitLongRail(sim: { simulate: (project: TProject) => TSimulationResult }, base: TProject, marbleId: string, start: { hitId: string | null; time: number }, toHitId: string, options: TLongRailOptions = {}): TRailAnswer {
	const { onTry, isSingle = false } = options;
	let sims = 0;
	const whys = new Map<string, number>();
	const marble = base.marbles.find((item) => item.id === marbleId);
	const { hitId: fromHitId, time: from } = start;
	const to = marble?.hits.find((hit) => hit.id === toHitId)?.time;
	if (to == null) return { fit: null, why: null };
	const gap = to - from;
	const tail = 0.1;
	const id = options.id ?? (fromHitId != null ? `long-rail-${fromHitId}` : startRailId(marbleId));
	// Numbered like any rail, so a tip or a Problem names it as Layers does ("Rail 4"); one fitted again keeps its name
	const name = base.track.pieces.find((piece) => piece.id === id)?.name ?? nextPieceName('rail', base.track.pieces);
	const entryDrop = gap <= RAMP_LIMIT ? 0.002 : 0.006;
	if (isSingle && gap > RAMP_LIMIT) return { fit: null, why: `it holds the marble ${RAMP_LIMIT.toFixed(2)} s at most` };
	const kinds: ('ramp' | 'switchback')[] = isSingle ? ['ramp'] : gap <= RAMP_LIMIT ? ['ramp', 'switchback'] : ['switchback', 'ramp'];
	const run = (next: TProject, until: number): TSimulationResult => {
		sims++;
		onTry?.();
		return sim.simulate({ ...next, length: until });
	};
	const free = run(base, to + 0.02);
	const entryTime = findEntryTime(free, marbleId, from, to, entryDrop) ?? from + 0.12;
	let delay = Math.round((entryTime - from) * 1000) / 1000;
	const samples = free.marbles.find((marble) => marble.marbleId === marbleId)?.samples ?? [];
	const entry = samples.find((sample) => sample.time >= entryTime);
	if (entry == null) return { fit: null, why: 'the marble has stopped by then' };
	const wanted = gap - tail;
	const band = stageBand(base, entry.position.y);
	const downhill0 = Math.abs(entry.velocity.x) > 0.05 ? Math.sign(entry.velocity.x) : Math.sign(frameBand(base, marbleId, entry.position.y).centerX - entry.position.x) || 1;
	const results: TTrial[] = [];
	let curl = RAMP_CURLS[0] ?? 0;
	const wireRadius = resolvePieceParams('rail', {})['radius'] ?? 0.00375;

	/** How the rail stands: tied to the hit before it, or where the marble is that long after its release */
	const tieOf = (angle: number, contactAt: number, isDrawn: boolean): TRailTie => {
		if (fromHitId != null) return { place: hitPlace('rail', marbleId, fromHitId, contactAt), angle };
		const marble = sampleAt(samples, from + delay)?.position ?? entry.position;
		// A generated layout enters at its position; a drawn path's origin is on the wire, under the marble
		const onWire = isDrawn ? marbleRadius(base, marbleId) + wireRadius : 0;
		return { place: { kind: 'free', position: { x: marble.x + Math.sin(angle) * onWire, y: marble.y - Math.cos(angle) * onWire } }, angle };
	};

	const trial = (kind: 'ramp' | 'switchback', width: number, turns: number, slope: number, downhill: number, contactAt: number): TTrial => {
		const piece = { ...(kind === 'ramp' ? rampPiece(id, tieOf(-downhill * slope, 0.5, true), delay, width, slope, downhill, curl) : switchbackPiece(id, tieOf(-downhill * slope, contactAt, false), delay, width, turns)), name };
		const next = withPiece(base, piece);
		const result = run(next, to + 0.02);
		const ride = railRide(result, marbleId, id, to, marbleRadius(base, marbleId));
		const nextHit = result.hits.find((hit) => hit.hitId === toHitId);
		const marble = result.marbles.find((item) => item.marbleId === marbleId);
		const last = [...(marble?.samples ?? [])].reverse().find((sample) => sample.time <= to);
		const leave = ride.leave != null ? ride.leave - from : null;
		const isStruck = result.contacts.some((contact) => contact.kind === 'piece' && contact.marbleId === marbleId && contact.otherId !== id && contact.time > from + 0.03 && contact.time < to - 0.004 && base.track.pieces.find((item) => item.id === contact.otherId)?.type === 'platform');
		const isTouching = !ride.isBlocked && touchingPairs(next, result).some((pair) => pair.a === id || pair.b === id);
		const why = ride.isBlocked ? 'it would run through the marble’s path' : ride.isTrapped ? 'the marble stops on it' : leave == null ? 'the marble misses it' : isStruck ? 'the marble strikes a platform on the way' : null;
		if (why != null) whys.set(why, (whys.get(why) ?? 0) + 1);
		return { piece, project: next, kind, wanted, holdErr: leave == null ? Infinity : leave - wanted, dot: nextHit?.dot ?? last?.position ?? null, sims: 0, width, turns, slope, isTouching, why };
	};
	const isBetter = (item: TTrial, best: TTrial | null): boolean => item.why == null && (best == null || Math.abs(item.holdErr) < Math.abs(best.holdErr));

	const solveSlope = (width: number, turns: number, downhill: number, contactAt: number, low: number, high: number): void => {
		// Hold falls as the slope rises. Scan then bisect
		const steps = 6;
		let previous: TTrial | null = null;
		let best: TTrial | null = null;
		for (let step = 0; step <= steps; step++) {
			const item = trial('switchback', width, turns, low + ((high - low) * step) / steps, downhill, contactAt);
			if (isBetter(item, best)) best = item;
			if (previous != null && item.why == null && previous.why == null && previous.holdErr * item.holdErr <= 0) {
				let a: TTrial = previous;
				let b: TTrial = item;
				for (let round = 0; round < 7; round++) {
					const weight = a.holdErr / (a.holdErr - b.holdErr);
					const middle = trial('switchback', width, turns, a.slope + (b.slope - a.slope) * Math.max(0.15, Math.min(0.85, weight)), downhill, contactAt);
					if (isBetter(middle, best)) best = middle;
					if (middle.why != null || Math.abs(middle.holdErr) < 0.01) break;
					if (a.holdErr * middle.holdErr <= 0) b = middle;
					else a = middle;
				}
				break;
			}
			previous = item;
		}
		if (best != null) results.push(best);
	};

	const roomTo = (direction: number): number => (direction > 0 ? band.centerX + band.halfWidth - entry.position.x - 0.03 : entry.position.x - band.centerX + band.halfWidth - 0.03);

	for (const kind of kinds) {
		if (kind === 'ramp') {
			// Shallow and short: the catch takes most of the speed, so the length sets the hold. Longest fit first
			const directions = [downhill0, -downhill0].sort((a, b) => roomTo(b) - roomTo(a));
			const firstDelay = delay;
			const delays = [0.03, 0.06, 0.1, 0.15, 0.2].map((extra) => firstDelay + extra);
			// A curled wire first; one without the curl only where none holds
			for (const tryCurl of RAMP_CURLS) {
				curl = tryCurl;
				rampLoop: for (const travel of directions) {
					for (const nextDelay of delays) {
						for (const slope of [2, 3, 4, 6, 9].map((degrees) => degrees * DEGREE)) {
							const longest = Math.min(0.4, roomTo(travel));
							if (longest < 0.04) continue;
							delay = Math.round(nextDelay * 1000) / 1000;
							let previous: TTrial | null = null;
							let best: TTrial | null = null;
							for (let step = 0; step <= 5; step++) {
								const width = 0.03 + ((longest - 0.03) * step) / 5;
								const item = trial('ramp', width, 1, slope, travel, 0.5);
								if (isBetter(item, best)) best = item;
								if (previous != null && previous.why == null && item.why == null && previous.holdErr * item.holdErr <= 0) {
									let a: TTrial = previous;
									let b: TTrial = item;
									for (let round = 0; round < 7; round++) {
										const weight = a.holdErr / (a.holdErr - b.holdErr);
										const middle = trial('ramp', a.width + (b.width - a.width) * Math.max(0.15, Math.min(0.85, weight)), 1, slope, travel, 0.5);
										if (isBetter(middle, best)) best = middle;
										if (middle.why != null || Math.abs(middle.holdErr) < 0.008) break;
										if (a.holdErr * middle.holdErr <= 0) b = middle;
										else a = middle;
									}
									break;
								}
								previous = item;
							}
							if (best != null) {
								results.push(best);
								const found: TTrial = best;
								if (Math.abs(found.holdErr) < 0.02 && !found.isTouching) break rampLoop;
							}
						}
					}
				}
				if (results.some((item) => item.kind === 'ramp' && Math.abs(item.holdErr) <= HOLD_LIMIT && !item.isTouching)) break;
			}
		} else {
			// Candidates by the formula, simulated from nearest. Both directions
			const candidates: { width: number; turns: number; err: number }[] = [];
			for (const width of [0.1, 0.13, 0.16, 0.2, 0.25]) {
				for (let turns = 1; turns <= 6; turns++) {
					for (const slope of [3, 8, 14].map((degrees) => degrees * DEGREE)) {
						const hold = switchbackHoldTime(railParams('switchback', { turns, width }), slope, Math.abs(gravityOf(base)), Math.hypot(entry.velocity.x, entry.velocity.y));
						candidates.push({ width, turns, err: Math.abs(hold + (entryTime - from) - wanted) });
					}
				}
			}
			const seen = new Set<string>();
			for (const candidate of candidates.sort((a, b) => a.err - b.err)) {
				const key = `${candidate.width}/${candidate.turns}`;
				if (seen.has(key)) continue;
				seen.add(key);
				if (seen.size > 4) break;
				solveSlope(candidate.width, candidate.turns, downhill0, 0.25, 2 * DEGREE, 18 * DEGREE);
				solveSlope(candidate.width, candidate.turns, -downhill0, 0.25, 2 * DEGREE, 18 * DEGREE);
				if (results.some((item) => item.kind === 'switchback' && Math.abs(item.holdErr) < 0.015 && !item.isTouching)) break;
			}
		}
		if (results.some((item) => item.kind === kind && Math.abs(item.holdErr) < 0.02 && !item.isTouching)) break;
		// A single ramp that fits is kept: one stroke before the hooks of the Switchback layout
		if (kind === 'ramp' && results.some((item) => item.kind === 'ramp' && Math.abs(item.holdErr) <= HOLD_LIMIT && !item.isTouching)) break;
	}
	const cost = (item: TTrial): number => Math.abs(item.holdErr) + (item.isTouching ? 0.05 : 0);
	const best = results.sort((a, b) => cost(a) - cost(b))[0];
	if (best == null) return { fit: null, why: [...whys].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null };
	return { fit: { ...best, sims }, why: null };
}

/**
 * A single Curved Rail across the long gap before `toHitId`, as a gap piece: one ramp that holds the marble through the
 * silence and lets go in time, or an error saying why none does. The note after it is placed where the marble arrives
 */
export function createCurveForGap(project: TProject, _result: TSimulationResult, marbleId: string, fromHitId: string, toHitId: string, options: { simulate: TSimulateFn; id?: string }): TResult<TGapPieceProposal, Error> {
	const hits = project.marbles.find((item) => item.id === marbleId)?.hits ?? [];
	const [from, to] = [hits.find((hit) => hit.id === fromHitId), hits.find((hit) => hit.id === toHitId)];
	if (from == null || to == null) return Err(new Error('That note is gone.'));
	const { fit, why } = fitLongRail({ simulate: options.simulate }, project, marbleId, { hitId: fromHitId, time: from.time }, toHitId, { isSingle: true, ...(options.id != null ? { id: options.id } : {}) });
	if (fit == null) return Err(new Error(`No single rail holds the marble here${why != null ? `: ${why}` : ''}`));
	if (Math.abs(fit.holdErr) > HOLD_LIMIT) return Err(new Error(`The single rail lets go ${Math.abs(fit.holdErr).toFixed(2)} s ${fit.holdErr > 0 ? 'late' : 'early'}`));
	if (fit.isTouching) return Err(new Error('The single rail touches a piece beside it'));
	const piece = fit.piece;
	const entryTime = from.time + (piece.params['entryDelay'] ?? 0);
	const trial = options.simulate({ ...withPiece(project, piece), length: to.time + 0.02 });
	return Ok({ piece, commands: [{ type: 'addPiece', piece }], entryTime, length: fit.width, slope: fit.slope, check: checkGapPiece(trial, project, marbleId, piece.id, entryTime, toHitId, to.time) });
}

function marbleRadius(project: TProject, marbleId: string): number {
	return project.marbles.find((item) => item.id === marbleId)?.radius ?? 0.012;
}

type TRailTie = Pick<TPiece, 'place' | 'angle'>;

/**
 * A ramp: straight where the marble rides it, and behind where it meets the marble the wire curls up and back by `curl`
 * over RAMP_CURL_LENGTH, where the marble never rides, so it reads as one curved wire
 */
function rampPiece(id: string, tie: TRailTie, delay: number, width: number, slope: number, downhill: number, curl: number): TPiece {
	const behind: TVec2[] = [];
	const reach = curl > 0 ? RAMP_CURL_LENGTH : RAMP_LEAD;
	let x = 0;
	let y = 0;
	for (let step = 1; step <= RAMP_CURL_STEPS; step++) {
		const rise = (curl * (step - 0.5)) / RAMP_CURL_STEPS;
		x -= (reach / RAMP_CURL_STEPS) * Math.cos(rise);
		y += (reach / RAMP_CURL_STEPS) * Math.sin(rise);
		behind.push({ x: downhill * x, y });
	}
	return {
		id,
		type: 'rail',
		params: railParams('path', { entryDelay: delay }),
		path: { points: [...behind.reverse(), { x: 0, y: 0 }, { x: (downhill * width) / Math.cos(slope), y: 0 }] },
		...tie
	};
}

function switchbackPiece(id: string, tie: TRailTie, delay: number, width: number, turns: number): TPiece {
	return {
		id,
		type: 'rail',
		layout: 'switchback',
		params: railParams('switchback', { entryDelay: delay, turns, width }),
		...tie
	};
}

function distanceToPath(path: TVec2[], point: TVec2): number {
	let best = Infinity;
	for (let index = 1; index < path.length; index++) {
		const a = path[index - 1] as TVec2;
		const b = path[index] as TVec2;
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const along = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
		best = Math.min(best, Math.hypot(point.x - a.x - along * dx, point.y - a.y - along * dy));
	}
	return best;
}

/** When the marble last touches the rail before the next hit, and whether it stands still on it */
function railRide(result: TSimulationResult, marbleId: string, pieceId: string, until: number, radius: number): { leave: number | null; isTrapped: boolean; isBlocked: boolean } {
	const marble = result.marbles.find((item) => item.marbleId === marbleId);
	const piece = result.pieces.find((item) => item.pieceId === pieceId);
	if (piece == null || marble == null) return { leave: null, isTrapped: false, isBlocked: true };
	const paths = piece.paths ?? (piece.path != null ? [piece.path] : []);
	const reach = radius + (piece.params['radius'] ?? 0.004) + 0.003;
	let leave: number | null = null;
	let stillFor = 0;
	let isTrapped = false;
	for (const sample of marble.samples) {
		if (sample.time > until) break;
		if (!paths.some((path) => distanceToPath(path, sample.position) < reach)) continue;
		leave = sample.time;
		if (Math.hypot(sample.velocity.x, sample.velocity.y) < 0.03) {
			stillFor += 1 / 240;
			if (stillFor > 0.25) isTrapped = true;
		} else stillFor = 0;
	}
	return { leave, isTrapped, isBlocked: piece.status === 'blocked' };
}
