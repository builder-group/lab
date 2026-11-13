import { type TProject, type TVec2, tieOf } from '@/modules/project';
import { shapesBounds, resolvedPieceShapes, shapesGap, layoutOf, isPathPieceType, soundsHit, shapeDistance, shapeClosestPoint, type TBounds2, type TPieceShape, HIT_TOLERANCE, IMPACT_SPEED, type TContact, type THitResult, type TMarbleSample, type TMarbleTrack, type TResolvedPiece, type TSimulationResult } from '@/modules/simulation';
import { sampleIndexFrom } from './trials';

// What's physically wrong with a run beyond its timing: pieces touching in the wall plane, a platform struck outside its
// note, a marble rolling on a platform. They're Problems, with no taste in them: every number here says what breaks.

/**
 * Least air between two pieces in the wall plane, in meters: a default marble's radius. A skin's body counts: every
 * built-in platform skin keeps the hitbox's top face and length but hangs below it (`visualShapes`). Pieces that only
 * lie over each other in the film's view are fine: the reference does that too.
 */
export const MIN_PIECE_GAP = 0.012;

/** A skin's body below its top face: Gift's 17 mm box at the 8 mm marble, in marble radii, and the deepest device housing */
const SKIN_DEPTH_RADII = 2.125;
const DEVICE_DEPTH_THICKNESS = 2;
const DEVICE_LIP_RADII = 0.15;
/** A Gift's ribbon stands a hair past the hitbox's ends, in marble radii */
const SKIN_OVERHANG_RADII = 0.05;

/**
 * Hitboxes of a resolved piece grown to the body of the deepest built-in skin, since that is what the film shows. A
 * platform's skin shares the hitbox's top face and ends and hangs below it: a Gift to 2.125 marble radii, a Key device
 * to two thicknesses and a lip. Thin chrome brackets behind a bar are left out, and other pieces look like their hitboxes.
 */
export function visualShapes(piece: TResolvedPiece, marbleRadius: number): TPieceShape[] {
	if (layoutOf(piece.type) !== 'box') return resolvedPieceShapes(piece);
	const thickness = piece.params['thickness'] ?? 0;
	const length = piece.params['length'] ?? 0;
	const depth = Math.max(thickness, SKIN_DEPTH_RADII * marbleRadius, DEVICE_DEPTH_THICKNESS * thickness + DEVICE_LIP_RADII * marbleRadius);
	// The body grows away from the top face, along the surface's own downward normal
	const drop = (depth - thickness) / 2;
	return [
		{
			kind: 'box',
			box: {
				cx: piece.position.x + Math.sin(piece.angle) * drop,
				cy: piece.position.y - Math.cos(piece.angle) * drop,
				angle: piece.angle,
				halfLength: length / 2 + SKIN_OVERHANG_RADII * marbleRadius,
				halfThickness: depth / 2
			}
		}
	];
}

/** Pieces of a run that stand anywhere on the wall: what a Blocked piece leaves out is not in the film */
function standingPieces(result: TSimulationResult): TResolvedPiece[] {
	return result.pieces.filter((piece) => piece.status === 'placed' || piece.status === 'held' || piece.status === 'free');
}

function marbleRadiusOf(project: TProject): number {
	return project.marbles[0]?.radius ?? 0.012;
}

export interface TTouchingPair {
	/** Piece IDs, the piece that plays first first */
	a: string;
	b: string;
	/** Air between them in the wall plane, in meters; negative when they overlap */
	gap: number;
	/** Where the two come closest, for bringing them into view */
	point: TVec2;
	/** The later of the two pieces' times */
	time: number;
}

/**
 * Pieces closer than `gap` in the wall plane, in time order. Free pieces and Decor are the person's own composition and
 * a Bowl stands apart from everything by its own search, so neither is judged.
 */
export function touchingPairs(project: TProject, result: TSimulationResult): TTouchingPair[] {
	const gap = MIN_PIECE_GAP;
	const radius = marbleRadiusOf(project);
	const pieces = new Map(project.track.pieces.map((piece) => [piece.id, piece]));
	const items = standingPieces(result)
		.filter((piece) => tieOf(pieces.get(piece.pieceId)) != null && piece.type !== 'bowl')
		.map((piece) => ({ piece, shapes: visualShapes(piece, radius), time: piece.hitTime ?? piece.entryTime ?? 0 }));
	const pairs: TTouchingPair[] = [];
	for (const [i, j] of pairsWithin(items.map((item) => shapesBounds(item.shapes)), gap)) {
		const [first, second] = [items[i], items[j]];
		if (first == null || second == null) continue;
		const between = shapesGap(first.shapes, second.shapes, gap);
		if (between >= gap) continue;
		const [a, b] = first.time <= second.time ? [first, second] : [second, first];
		pairs.push({ a: a.piece.pieceId, b: b.piece.pieceId, gap: between, point: { x: (a.piece.position.x + b.piece.position.x) / 2, y: (a.piece.position.y + b.piece.position.y) / 2 }, time: b.time });
	}
	return pairs.sort((x, y) => x.time - y.time);
}

/** Index pairs in order whose bounds come within `gap` vertically, found by sweeping down the wall: a long song's 800 pieces make 300,000 pairs */
function pairsWithin(bounds: readonly TBounds2[], gap: number): [number, number][] {
	const down = bounds.map((_, index) => index).sort((a, b) => (bounds[a]?.minY ?? 0) - (bounds[b]?.minY ?? 0));
	const pairs: [number, number][] = [];
	for (let k = 0; k < down.length; k++) {
		const i = down[k] as number;
		const bottom = (bounds[i] as TBounds2).maxY;
		for (let l = k + 1; l < down.length; l++) {
			const j = down[l] as number;
			if ((bounds[j] as TBounds2).minY - bottom >= gap) break;
			pairs.push(i < j ? [i, j] : [j, i]);
		}
	}
	return pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** Air from `piece` to the nearest other standing piece in the wall plane, for a check while placing */
export function nearestPieceGap(project: TProject, result: TSimulationResult, pieceId: string, limit: number): number {
	const radius = marbleRadiusOf(project);
	const resolvedPieces = standingPieces(result);
	const piece = resolvedPieces.find((item) => item.pieceId === pieceId);
	if (piece == null) return Infinity;
	const pieces = new Map(project.track.pieces.map((piece) => [piece.id, piece]));
	const shapes = visualShapes(piece, radius);
	let nearest = Infinity;
	for (const other of resolvedPieces) {
		if (other === piece || tieOf(pieces.get(other.pieceId)) == null || other.type === 'bowl') continue;
		nearest = Math.min(nearest, shapesGap(shapes, visualShapes(other, radius), limit));
	}
	return nearest;
}

/** A marble falling this far between two notes leaves the frame on the way: about a film frame's height on the wall */
export const LONG_FALL = 1;
/**
 * A fall between two notes worth a tip: half the default frame's height on the wall (0.48 m away, about 0.67 m tall),
 * so the film shows the marble alone on half a frame of empty wall. The reference falls 4 to 5 cm between notes and
 * bridges every rest of 0.55 s or more with a wire; a Zigzag at Gravity 1 falls up to about 30 cm in a hop
 */
export const FALL_TIP = 0.33;

/** A platform its own marble strikes more than the once its note asks for */
export interface TExtraStrike {
	pieceId: string;
	marbleId: string;
	hitId: string;
	/** Every strike of the marble on it, the note's included */
	times: number;
	/** When the first strike without a note happens */
	time: number;
	position: TVec2;
}

/** A marble that stays on a platform is reported again by every step it re-touches; these count as one strike */
const SAME_STRIKE = HIT_TOLERANCE + 0.01;
/** Slower than this is Rapier's early report of a contact that never comes */
const NO_TOUCH_SPEED = 0.02;

/**
 * Platforms a marble strikes outside their note: a second bounce, a roll along the top, or a graze on the way to an
 * earlier note. Only platforms that sound a hit count: a marble riding a rail or landing in a Bowl is
 * meant to, and a free platform is scenery. A hit that is already Blocked or Missed is reported as that.
 */
export function extraStrikes(project: TProject, result: TSimulationResult): TExtraStrike[] {
	const strikes: TExtraStrike[] = [];
	for (const hit of result.hits) {
		const pieceId = hit.pieceId;
		if (pieceId == null || hit.actualTime == null || (hit.status !== 'onTime' && hit.status !== 'drifting')) continue;
		const piece = project.track.pieces.find((item) => item.id === pieceId);
		const type = piece?.type;
		if (type == null || layoutOf(type) !== 'box' || !soundsHit(type, tieOf(piece))) continue;
		const isLast = project.marbles.find((marble) => marble.id === hit.marbleId)?.hits.at(-1)?.id === hit.hitId;
		const extra = strikesBesideNote(result, hit.marbleId, pieceId, hit.actualTime, isLast);
		const first = extra[0];
		if (first == null) continue;
		strikes.push({ pieceId, marbleId: hit.marbleId, hitId: hit.hitId, times: extra.length + 1, time: first.time, position: first.position });
	}
	return strikes.sort((a, b) => a.time - b.time);
}

/**
 * A marble's real touches of its platform other than the note's strike, in time order: before the note, or after it,
 * when it lands on the platform again. After the marble's last note it may come to rest, and only another real bounce
 * still shows.
 */
function strikesBesideNote(result: TSimulationResult, marbleId: string, pieceId: string, note: number, isLast: boolean): TContact[] {
	return result.contacts.filter((contact) => {
		if (contact.marbleId !== marbleId || contact.otherId !== pieceId || contact.time > result.duration || Math.abs(contact.time - note) <= SAME_STRIKE || (contact.speed ?? 1) < NO_TOUCH_SPEED) return false;
		return !isLast || contact.time < note || (contact.speed ?? Infinity) >= IMPACT_SPEED;
	});
}

/** How far into a skin's body a marble's center must come to count as passing through it: a graze of the edge isn't one */
const PASS_DEPTH_RADII = 0.25;

/** A piece whose skin a marble goes through, where it has no hitbox */
export interface TPassThrough {
	pieceId: string;
	marbleId: string;
	time: number;
	position: TVec2;
}

/**
 * Standing platforms whose body a marble's path runs through: the hitbox is only the top face, so nothing stops the
 * marble below it and the film shows it inside the piece. A marble can't enter a hitbox, so only what hangs below can
 * count, and a rail or tunnel never does (`visualShapes`).
 */
export function passThroughs(project: TProject, result: TSimulationResult): TPassThrough[] {
	const boxes = standingPieces(result).filter((piece) => layoutOf(piece.type) === 'box');
	const passes: TPassThrough[] = [];
	for (const marble of result.marbles) {
		const limit = marble.radius * (1 - PASS_DEPTH_RADII);
		const chunks = sampleChunks(marble.samples);
		const shaped = boxes.map((piece) => ({ piece, shapes: visualShapes(piece, marble.radius), reach: (piece.params['length'] ?? 0) / 2 + 3 * marble.radius }));
		for (const { piece, shapes, reach } of shaped) {
			const { x, y } = piece.position;
			let found: TMarbleSample | undefined;
			for (const chunk of chunks) {
				if (chunk.maxX <= x - reach || chunk.minX >= x + reach || chunk.maxY <= y - reach || chunk.minY >= y + reach) continue;
				for (let index = chunk.from; index < chunk.to && found == null; index++) {
					const sample = marble.samples[index] as TMarbleSample;
					const { time, position } = sample;
					if (time <= result.duration && Math.abs(position.x - x) < reach && Math.abs(position.y - y) < reach && shapes.some((shape) => shapeDistance(shape, position.x, position.y) < limit)) found = sample;
				}
				if (found != null) break;
			}
			if (found != null) passes.push({ pieceId: piece.pieceId, marbleId: marble.marbleId, time: found.time, position: found.position });
		}
	}
	return passes.sort((a, b) => a.time - b.time);
}

/** The first sample between two times with the marble's center inside this box piece's skin, past a graze of its edge */
export function passingSample(samples: readonly TMarbleSample[], radius: number, piece: TResolvedPiece, from: number, until: number): TMarbleSample | undefined {
	const limit = radius * (1 - PASS_DEPTH_RADII);
	const reach = (piece.params['length'] ?? 0) / 2 + 3 * radius;
	const { x, y } = piece.position;
	// Only the samples of the stretch, and the skin only for one that comes near: Auto place asks this of every platform
	let shapes: TPieceShape[] | null = null;
	for (let index = sampleIndexFrom(samples, from); index < samples.length; index++) {
		const sample = samples[index] as TMarbleSample;
		const { position } = sample;
		if (sample.time > until) break;
		if (Math.abs(position.x - x) >= reach || Math.abs(position.y - y) >= reach) continue;
		shapes ??= visualShapes(piece, radius);
		if (shapes.some((shape) => shapeDistance(shape, position.x, position.y) < limit)) return sample;
	}
	return undefined;
}

const SAMPLE_CHUNK = 64;

/** A marble's path in runs of samples with their bounds: asking every sample of a long song about every piece took half a second */
function sampleChunks(samples: readonly TMarbleSample[]): { from: number; to: number; minX: number; maxX: number; minY: number; maxY: number }[] {
	const chunks = [];
	for (let from = 0; from < samples.length; from += SAMPLE_CHUNK) {
		const to = Math.min(samples.length, from + SAMPLE_CHUNK);
		let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
		for (let index = from; index < to; index++) {
			const { x, y } = (samples[index] as TMarbleSample).position;
			if (x < minX) minX = x;
			if (x > maxX) maxX = x;
			if (y < minY) minY = y;
			if (y > maxY) maxY = y;
		}
		chunks.push({ from, to, minX, maxX, minY, maxY });
	}
	return chunks;
}

/**
 * How high a marble aims to rise off a platform, in marble radii, and how soon, in seconds. Next and Build Track ask this
 * takeoff of a bounce; Jingle Bells' bounces reach it in about 0.02 s, at 0.04 s at the slowest.
 */
const BOUNCE_RISE_RADII = 1;
const BOUNCE_RISE_WITHIN = 0.1;
/**
 * Less than this rise off the surface in that time is a roll, not a bounce, measured along the surface's normal: on a
 * 3 cm bar a marble with no bounce at all skids off the end and gets a radius away from the bar in 0.06 s, so distance
 * from the bar can't tell. Measured on Zigzags of 3 cm bars at Gravity 0.5 and 1: a dead bar (Bounce 0 to 0.1) reaches
 * 0.11 to 0.19 radii, real bounces 1.45 and up, and every 9 cm fixture's that isn't a roll 0.71 and up.
 */
const ROLL_RISE_RADII = 0.5;

/** Least takeoff speed off a platform that reaches the height of a bounce in time, at this gravity */
export function bounceTakeoff(marbleRadius: number, gravity: number): number {
	return (BOUNCE_RISE_RADII * marbleRadius) / BOUNCE_RISE_WITHIN + (gravity * BOUNCE_RISE_WITHIN) / 2;
}

/** A platform its marble rolls along instead of bouncing off */
export interface TRollingHit {
	pieceId: string;
	marbleId: string;
	hitId: string;
	/** Height the marble reached above the platform in the time a bounce has, in meters */
	rise: number;
	time: number;
	position: TVec2;
}

/**
 * Whether a marble struck `piece` at `note` and failed to leave its surface: a platform is for bouncing. The marble must
 * rise `ROLL_RISE_RADII` within `BOUNCE_RISE_WITHIN`, or by its next note when that comes sooner. Null while the run
 * doesn't reach that far, since nothing is known yet.
 */
export function riseAfterHit(piece: TResolvedPiece, marble: TMarbleTrack, note: number, nextNote: number | null): { rise: number; isBounce: boolean } | null {
	const { samples, radius } = marble;
	const until = Math.min(note + BOUNCE_RISE_WITHIN, nextNote ?? Infinity);
	if ((samples.at(-1)?.time ?? -Infinity) < until) return null;
	const normal = { x: -Math.sin(piece.angle), y: Math.cos(piece.angle) };
	const surface = (piece.params['thickness'] ?? 0) / 2 + radius;
	const needed = ROLL_RISE_RADII * radius;
	let low = 0;
	let high = samples.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if ((samples[middle]?.time ?? Infinity) < note) low = middle + 1;
		else high = middle;
	}
	let rise = 0;
	for (let index = low; index < samples.length; index++) {
		const sample = samples[index];
		if (sample == null || sample.time > until) break;
		rise = Math.max(rise, Math.abs((sample.position.x - piece.position.x) * normal.x + (sample.position.y - piece.position.y) * normal.y) - surface);
		if (rise >= needed) return { rise, isBounce: true };
	}
	return { rise, isBounce: false };
}

/**
 * Platforms a marble rolls along after its note, or after it lands on the platform again later. Rails and the Bowl are
 * exempt, since rolling is their job, a free platform is scenery, and after a marble's last note it may come to rest. A
 * hit that is already Blocked or Missed is reported as that.
 */
export function rollingHits(project: TProject, result: TSimulationResult): TRollingHit[] {
	const resolvedPieces = new Map(result.pieces.map((piece) => [piece.pieceId, piece]));
	const pieces = new Map(project.track.pieces.map((piece) => [piece.id, piece]));
	const rolls: TRollingHit[] = [];
	for (const marble of project.marbles) {
		const marbleTrack = result.marbles.find((item) => item.marbleId === marble.id);
		if (marbleTrack == null) continue;
		const hits = new Map(result.hits.filter((hit) => hit.marbleId === marble.id).map((hit) => [hit.hitId, hit]));
		marble.hits.forEach((item, index) => {
			const hit = hits.get(item.id);
			const following = marble.hits[index + 1];
			if (following == null || hit?.pieceId == null || hit.actualTime == null || (hit.status !== 'onTime' && hit.status !== 'drifting')) return;
			const piece = pieces.get(hit.pieceId);
			const resolvedPiece = resolvedPieces.get(hit.pieceId);
			const type = piece?.type;
			if (resolvedPiece == null || type == null || layoutOf(type) !== 'box' || !soundsHit(type, tieOf(piece))) return;
			const note = hit.actualTime;
			const landings = [{ time: note, position: hit.dot ?? resolvedPiece.position }, ...strikesBesideNote(result, marble.id, hit.pieceId, note, false).filter((contact) => contact.time > note)];
			for (const landing of landings) {
				const nextNote = marble.hits.find((later) => later.time > landing.time + HIT_TOLERANCE)?.time ?? null;
				const risen = riseAfterHit(resolvedPiece, marbleTrack, landing.time, nextNote);
				if (risen == null || risen.isBounce) continue;
				rolls.push({ pieceId: hit.pieceId, marbleId: marble.id, hitId: hit.hitId, rise: risen.rise, time: landing.time, position: landing.position });
				return;
			}
		});
	}
	return rolls.sort((a, b) => a.time - b.time);
}

/** A marble back on a rail or tunnel of its own after it left it and played the note after it */
export interface TRailReturn {
	/** The rail or tunnel */
	pieceId: string;
	marbleId: string;
	/** The note the marble played after the rail, and the piece it played it on, which sends it back */
	hitId: string;
	notePieceId: string;
	time: number;
	position: TVec2;
}

/**
 * A marble whose surface is this close to a rail is on it, in meters: one rolling along a rail's capsules rises up to
 * 1.5 mm off them at the joints
 */
const ON_RAIL = 0.0015;
/**
 * Rolling or resting on a rail keeps the marble on it at least this long, in seconds. A bounce that clips a rail's end
 * at the top of its arc is on it for 0.04 s, which the film doesn't show as a landing
 */
const LANDED_FOR = 0.08;

/**
 * Rails and tunnels a marble lands on again after the note that follows them: it bounces off that note's platform back
 * onto the rail it just left and rolls or rests on it, which reads as a mistake, as a second strike of a platform does.
 * A ride along the rail before that note is the rail's job and doesn't count. Rapier reports a contact up to 2 cm
 * before a touch that may never come, and a graze is no landing, so the marble's own path decides. A Bowl is no rail.
 */
export function railReturns(project: TProject, result: TSimulationResult): TRailReturn[] {
	const returns: TRailReturn[] = [];
	const resolvedPieces = new Map(result.pieces.map((piece) => [piece.pieceId, piece]));
	const paths = new Map<string, TMarblePath>();
	for (const piece of project.track.pieces) {
		const marbleId = tieOf(piece)?.marbleId;
		const resolvedPiece = resolvedPieces.get(piece.id);
		const marble = result.marbles.find((item) => item.marbleId === marbleId);
		if (marbleId == null || !isPathPieceType(piece.type) || resolvedPiece == null || marble == null) continue;
		// Every touch starts with a contact report, so the first one is where the path can first be on the rail
		const reported = result.contacts.reduce((first, contact) => (contact.marbleId === marbleId && contact.otherId === piece.id ? Math.min(first, contact.time) : first), Infinity);
		if (reported > result.duration) continue;
		const path = paths.get(marbleId) ?? { samples: marble.samples, chunks: sampleChunks(marble.samples), radius: marble.radius };
		paths.set(marbleId, path);
		const shapes = resolvedPieceShapes(resolvedPiece);
		const entry = railLanding(path, shapes, reported, result.duration, 0)?.time;
		if (entry == null) continue;
		const note = result.hits
			.filter((hit) => hit.marbleId === marbleId && hit.pieceId != null && hit.pieceId !== piece.id && hit.actualTime != null && hit.actualTime > entry && (hit.status === 'onTime' || hit.status === 'drifting'))
			.reduce<THitResult | null>((first, hit) => (first == null || (hit.actualTime ?? Infinity) < (first.actualTime ?? Infinity) ? hit : first), null);
		if (note?.actualTime == null || note.pieceId == null) continue;
		const back = railLanding(path, shapes, note.actualTime + SAME_STRIKE, result.duration, LANDED_FOR);
		if (back != null) returns.push({ pieceId: piece.id, marbleId, hitId: note.hitId, notePieceId: note.pieceId, time: back.time, position: back.position });
	}
	return returns.sort((a, b) => a.time - b.time);
}

/** A marble's path with the bounds of its runs of samples, to pass over the stretches far from a piece */
interface TMarblePath {
	samples: readonly TMarbleSample[];
	chunks: ReturnType<typeof sampleChunks>;
	radius: number;
}

/**
 * The first sample between two times where the marble comes onto a rail's shapes and stays on them at least `staying`
 * seconds, with the point of the rail it touches. Zero takes any real touch
 */
function railLanding(path: TMarblePath, shapes: TPieceShape[], from: number, until: number, staying: number): { time: number; position: TVec2 } | null {
	const { samples, chunks } = path;
	const reach = path.radius + ON_RAIL;
	const bounds = shapesBounds(shapes);
	const [minX, maxX, minY, maxY] = [bounds.minX - reach, bounds.maxX + reach, bounds.minY - reach, bounds.maxY + reach];
	const first = sampleIndexFrom(samples, from);
	let landing: TMarbleSample | null = null;
	for (const chunk of chunks) {
		if (chunk.to <= first) continue;
		if ((samples[chunk.from] as TMarbleSample).time > until) break;
		// A run of samples that never comes near the rail breaks any landing
		if (chunk.maxX <= minX || chunk.minX >= maxX || chunk.maxY <= minY || chunk.minY >= maxY) {
			landing = null;
			continue;
		}
		for (let index = Math.max(first, chunk.from); index < chunk.to; index++) {
			const sample = samples[index] as TMarbleSample;
			if (sample.time > until) return null;
			const { x, y } = sample.position;
			if (!(x > minX && x < maxX && y > minY && y < maxY && shapes.some((shape) => shapeDistance(shape, x, y) <= reach))) {
				landing = null;
				continue;
			}
			const start = (landing ??= sample);
			if (sample.time - start.time < staying) continue;
			const at = start.position;
			const nearest = shapes.reduce((best, shape) => (shapeDistance(shape, at.x, at.y) < shapeDistance(best, at.x, at.y) ? shape : best));
			return { time: start.time, position: shapeClosestPoint(nearest, at.x, at.y) };
		}
	}
	return null;
}
