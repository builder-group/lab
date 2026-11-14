import type { TDecor, TDecorBurst, TDecorWash, TDecorPulse, TDecorReactsTo, TProject } from '@/modules/project';
import { trajectoryAt, type TSimulationResult } from '@/modules/simulation';
import { decorItem } from './decor-catalog';
import { markerNames, type TSceneEvent, type TSceneTriggers } from './triggers';

// Decor that reacts: a Reacts To row names its source, what it moves with (shown by its name), a marble or a Marker. An ordinary
// item then pulses; a Burst throws sparks at chosen hits; a Color Wash needs no source, its In and Out are its timing.
// The app picks every event here, so the Blender worker (`decor.py`, `decor_effects.py`) only draws them and the app's
// look can draw the same.

/** A Pulse swells by 30 %, enough to see on a phone, and is over within a quarter second, the length of `Hit · pulse` */
export const PULSE_DEFAULTS: TDecorPulse = { amount: 0.3, decay: 0.25 };
/** A Burst on every fourth hit: twelve sparks, gone within 0.4 s. Longer or on every hit, they fill a fast run. */
export const BURST_DEFAULTS: TDecorBurst = { every: 4, count: 12, size: 1, decay: 0.4 };
export const WASH_DEFAULTS: TDecorWash = { color: '#ff4f9a', intensity: 1, fade: 0.5 };

export type TDecorReaction = 'pulse' | 'burst' | 'wash';

/** How a decoration can react: a Burst and a Color Wash are their own, a Text and Particles don't, the rest pulse */
export function decorReaction(decor: Pick<TDecor, 'source' | 'text'>): TDecorReaction | null {
	if (decor.text != null) return null;
	const effect = decorItem(decor.source)?.effect;
	if (effect === 'burst' || effect === 'wash') return effect;
	return effect == null ? 'pulse' : null;
}

export function pulseOf(decor: Pick<TDecor, 'pulse'>): TDecorPulse {
	return decor.pulse ?? PULSE_DEFAULTS;
}

export function burstOf(decor: Pick<TDecor, 'burst'>): TDecorBurst {
	return decor.burst ?? BURST_DEFAULTS;
}

export function washOf(decor: Pick<TDecor, 'wash'>): TDecorWash {
	return decor.wash ?? WASH_DEFAULTS;
}

/** What a new Decor of this source starts with */
export function reactionDefaults(source: string): Pick<TDecor, 'burst' | 'wash'> {
	const effect = decorItem(source)?.effect;
	return effect === 'burst' ? { burst: { ...BURST_DEFAULTS } } : effect === 'wash' ? { wash: { ...WASH_DEFAULTS } } : {};
}

/** A Reacts To choice as a select's value, and back */
export function reactsToValue(reactsTo: TDecorReactsTo | undefined): string {
	return reactsTo == null ? 'none' : reactsTo.kind === 'body' ? 'body' : `${reactsTo.kind}:${reactsTo.id}`;
}

export function reactsToOf(value: string): TDecorReactsTo | undefined {
	if (value === 'body') return { kind: 'body' };
	const [kind, id] = [value.slice(0, value.indexOf(':')), value.slice(value.indexOf(':') + 1)];
	return (kind === 'marble' || kind === 'marker') && id !== '' ? { kind, id } : undefined;
}

/**
 * The Reacts To choices of a decoration: the piece or marble it moves with, by `bodyName`, then each marble and each
 * Marker. Without a source an ordinary item doesn't react (None) and a Burst follows every marble (All Marbles).
 */
export function reactsToOptions(project: Pick<TProject, 'marbles' | 'markers'>, decor: Pick<TDecor, 'source' | 'text' | 'follows'>, bodyName: string): { value: string; label: string }[] {
	const reaction = decorReaction(decor);
	if (reaction == null || reaction === 'wash') return [];
	const follows = decor.follows;
	return [
		{ value: 'none', label: reaction === 'burst' ? 'All Marbles' : 'None' },
		...(reaction === 'pulse' && follows != null && follows.kind !== 'camera' ? [{ value: 'body', label: bodyName }] : []),
		...project.marbles.map((marble) => ({ value: `marble:${marble.id}`, label: marble.name })),
		...project.markers.map((marker) => ({ value: `marker:${marker.id}`, label: marker.name }))
	];
}

/** The hits a Burst fires on: every `every`th of a marble's, starting with its first, so they stay accents */
export function accentEvents<T>(events: readonly T[], every: number): T[] {
	const step = Math.max(1, Math.round(every));
	return events.filter((_, index) => index % step === 0);
}

export interface TSceneBurstEvent {
	/** Seconds, on the contact frame */
	time: number;
	x: number;
	y: number;
	/** Index of the marble in the description's `marbles`, whose depth the sparks start at */
	marble: number;
	color: string;
}

/** A Pulse as the worker takes it: the Trigger it reads, on a holder by its ID or, without one, on the Scene */
export interface TScenePulse extends TDecorPulse {
	holder?: string;
	trigger: string;
}

export interface TSceneBurst {
	count: number;
	size: number;
	decay: number;
	events: TSceneBurstEvent[];
}

const HIT_SINCE = 'Hit · since';

/** The Trigger a Pulse reads, or null when its source is gone or it has none */
export function pulseSource(project: Pick<TProject, 'markers' | 'marbles' | 'track'>, decor: Pick<TDecor, 'reactsTo' | 'follows'>): Pick<TScenePulse, 'holder' | 'trigger'> | null {
	const reactsTo = decor.reactsTo;
	if (reactsTo == null) return null;
	if (reactsTo.kind === 'marker') {
		const named = markerNames(project.markers).find((item) => item.marker.id === reactsTo.id);
		return named != null ? { trigger: `Marker · ${named.name} · since` } : null;
	}
	const body = reactsTo.kind === 'body' ? (decor.follows != null && decor.follows.kind !== 'camera' ? decor.follows.id : null) : reactsTo.id;
	const exists = body != null && (project.marbles.some((marble) => marble.id === body) || project.track.pieces.some((piece) => piece.id === body));
	return exists ? { holder: body, trigger: HIT_SINCE } : null;
}

/** The events a Burst fires on, with where its sparks start and their color: its own, or each marble's */
export function burstEvents(project: Pick<TProject, 'markers' | 'marbles'>, result: Pick<TSimulationResult, 'marbles'>, events: readonly TSceneEvent[], decor: Pick<TDecor, 'reactsTo' | 'burst'>): TSceneBurstEvent[] {
	const burst = burstOf(decor);
	const reactsTo = decor.reactsTo;
	const colorOf = (index: number): string => burst.color ?? project.marbles.find((marble) => marble.id === result.marbles[index]?.marbleId)?.labelColor ?? '#ffffff';
	if (reactsTo?.kind === 'marker') {
		// At a Marker every marble in play bursts where it is
		const time = project.markers.find((marker) => marker.id === reactsTo.id)?.time;
		if (time == null) return [];
		return result.marbles.flatMap((track, index) => {
			const at = trajectoryAt(track.samples, time);
			return at != null ? [{ time, x: at.position.x, y: at.position.y, marble: index, color: colorOf(index) }] : [];
		});
	}
	return result.marbles
		.flatMap((track, index) => {
			if (reactsTo?.kind === 'marble' && reactsTo.id !== track.marbleId) return [];
			const own = events.filter((event) => event.marble === index).sort((a, b) => a.time - b.time);
			return accentEvents(own, burst.every).map((event) => ({ time: event.time, x: event.x, y: event.y, marble: index, color: colorOf(index) }));
		})
		.sort((a, b) => a.time - b.time);
}

/** A decoration's reaction as the scene description holds it; `reactsTo` itself stays in the project */
export function sceneReaction(
	project: Pick<TProject, 'markers' | 'marbles' | 'track'>,
	result: Pick<TSimulationResult, 'marbles'>,
	triggers: Pick<TSceneTriggers, 'events'>,
	decor: TDecor
): { pulse?: TScenePulse; burst?: TSceneBurst; wash?: TDecorWash } {
	const reaction = decorReaction(decor);
	if (reaction === 'wash') return { wash: washOf(decor) };
	if (reaction === 'burst') {
		const { count, size, decay } = burstOf(decor);
		return { burst: { count, size, decay, events: burstEvents(project, result, triggers.events, decor) } };
	}
	const source = reaction === 'pulse' ? pulseSource(project, decor) : null;
	return source != null ? { pulse: { ...pulseOf(decor), ...source } } : {};
}
