import { anchoredAt, isTimeAnchor, resolveTime, roundStored, createId, type TProject, type TProjectCommand, type TShot } from '@/modules/project';
import { SHOT_HOLD } from './shot-timing';

// Shot markers ease the follow camera to their distance after their time. The presets are shares of the rig's distance.

export const shotPresets: readonly { id: string; label: string; scale: number }[] = [
	{ id: 'wide', label: 'Wide', scale: 1.6 },
	{ id: 'normal', label: 'Normal', scale: 1 },
	{ id: 'pushIn', label: 'Push In', scale: 0.7 },
	{ id: 'closeUp', label: 'Close-Up', scale: 0.45 }
];

/** Share of the rig's distance a new shot stands at: Push In */
const NEW_SHOT_SCALE = 0.7;

/** Distance of a preset for a rig with the given base distance */
export function shotPresetDistance(scale: number, baseDistance: number): number {
	return roundStored(baseDistance * scale);
}

/** The preset a shot stands at, or null when its distance is its own */
export function shotPresetOf(shot: Pick<TShot, 'distance'>, baseDistance: number): (typeof shotPresets)[number] | null {
	return shotPresets.find((preset) => shotPresetDistance(preset.scale, baseDistance) === shot.distance) ?? null;
}


/** Adds a Shot at the given time, seconds or a note or Marker with an offset: a Push In that holds 2 s unless `options` say otherwise, and returns its id */
export function addShotCommands(project: TProject, time: TShot['time'], id = createId('shot'), options: Partial<Pick<TShot, 'distance' | 'hold'>> = {}): { commands: TProjectCommand[]; shotId: string } {
	const camera = project.film.camera;
	const shot: TShot = { id, time: typeof time === 'number' ? roundStored(Math.max(0, time)) : time, distance: roundStored(options.distance ?? shotPresetDistance(NEW_SHOT_SCALE, camera.distance)), hold: options.hold ?? SHOT_HOLD };
	return { commands: shotsCommands(project, [...camera.shots, shot]), shotId: id };
}

/** Seconds a framing fix's Wide shot starts before the marble leaves, so the camera has eased back by then */
const FRAMING_FIX_LEAD = 0.5;

/**
 * Fix for a marble out of frame: a Wide shot from just before it leaves until it's back, so the camera stands back
 * meanwhile, like an Xcode Fix-it that applies the suggested change and stays undoable
 */
export function framingFixCommands(project: TProject, span: { from: number; to: number }): { commands: TProjectCommand[]; shotId: string; time: number } {
	const wide = shotPresets.find((preset) => preset.id === 'wide')?.scale ?? 1.6;
	const time = roundStored(Math.max(0, span.from - FRAMING_FIX_LEAD));
	const added = addShotCommands(project, time, undefined, { distance: shotPresetDistance(wide, project.film.camera.distance), hold: roundStored(Math.max(0.1, span.to - time)) });
	return { ...added, time };
}

/**
 * Changes one Shot. Seconds for its `time` keep it at its note or Marker when it has one, with the offset that puts it
 * there; `at` gives it another anchor, or plain seconds.
 */
export function updateShotCommands(project: TProject, shotId: string, patch: Partial<Omit<TShot, 'id' | 'time'>> & { time?: number; at?: TShot['time'] }): TProjectCommand[] {
	const camera = project.film.camera;
	const shot = camera.shots.find((item) => item.id === shotId);
	if (shot == null) return [];
	const { time: seconds, at, ...rest } = patch;
	const moved = seconds == null ? undefined : isTimeAnchor(shot.time) ? anchoredAt(project, shot.time, Math.max(0, seconds)) : roundStored(Math.max(0, seconds));
	const time = at ?? moved;
	const next: TShot = { ...shot, ...rest, ...(time != null ? { time } : {}) };
	return shotsCommands(
		project,
		camera.shots.map((item) => (item.id === shotId ? next : item))
	);
}

export function removeShotsCommands(project: TProject, shotIds: string[]): TProjectCommand[] {
	const shots = project.film.camera.shots;
	const kept = shots.filter((shot) => !shotIds.includes(shot.id));
	return kept.length === shots.length ? [] : shotsCommands(project, kept);
}

function shotsCommands(project: TProject, shots: TShot[]): TProjectCommand[] {
	return [{ type: 'updateFilm', film: { camera: { ...project.film.camera, shots: [...shots].sort((a, b) => (resolveTime(project, a.time) ?? 0) - (resolveTime(project, b.time) ?? 0)) } } }];
}
