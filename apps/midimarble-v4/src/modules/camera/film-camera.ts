import { buildSceneDescription, type TSceneBuild, renderFps } from '@/modules/scene';
import { bakeFollowCamera, followCameraInput, type TCameraTrack } from './follow-camera';
import type { TProject, TProjectCommand } from '@/modules/project';
import type { TSimulationResult } from '@/modules/simulation';

/**
 * Scene description and follow camera of a run, the way Blender builds the film camera. A manual camera lives in
 * Blender, which the app cannot see, so the draft follows the automatic camera instead (`isManual`).
 */
export interface TFilmCamera {
	build: TSceneBuild;
	track: TCameraTrack | null;
	isManual: boolean;
}

export interface TCameraAngles {
	/** In radians */
	turn: number;
	/** In radians */
	tilt: number;
}

export function filmCamera(project: TProject, result: TSimulationResult): TFilmCamera {
	const build = buildSceneDescription(project, result, { fps: renderFps(project) });
	const isManual = build.description.camera?.mode === 'manual';
	const description = isManual && build.description.camera != null ? { ...build.description, camera: { ...build.description.camera, mode: 'rig' as const } } : build.description;
	return { build, track: bakeFollowCamera(followCameraInput(description, build.motionFiles)), isManual };
}

/** The same run through other angles, for a drag on the preview: the scene stays, only the camera bakes again */
export function filmCameraAt(film: TFilmCamera, angles: TCameraAngles): TFilmCamera {
	const { description, motionFiles } = film.build;
	const camera = description.camera != null ? { ...description.camera, side: angles.turn, pitch: angles.tilt } : undefined;
	return { ...film, track: bakeFollowCamera(followCameraInput({ ...description, ...(camera != null ? { camera } : {}) }, motionFiles)) };
}

/** The film's camera for the current project and run, computed once per edit, and turned while `orbit` is set */
export class FilmCameraCache {
	private camera: { project: TProject; result: TSimulationResult; value: TFilmCamera } | null = null;
	private orbited: { base: TFilmCamera; turn: number; tilt: number; value: TFilmCamera } | null = null;

	/** What the last `at` was computed from, before any orbit */
	get base(): TFilmCamera | null {
		return this.camera?.value ?? null;
	}

	at(project: TProject, result: TSimulationResult, orbit: TCameraAngles | null): TFilmCamera {
		// Keyed by the run and project themselves: every preview of a drag shares one revision, and the description also
		// carries skins, colors and theme options
		if (this.camera?.project !== project || this.camera.result !== result) this.camera = { project, result, value: filmCamera(project, result) };
		const base = this.camera.value;
		if (orbit == null) return base;
		if (this.orbited?.base !== base || this.orbited.turn !== orbit.turn || this.orbited.tilt !== orbit.tilt) this.orbited = { base, turn: orbit.turn, tilt: orbit.tilt, value: filmCameraAt(base, orbit) };
		return this.orbited.value;
	}
}

export function cameraCommands(project: TProject, patch: Partial<TProject['film']['camera']>): TProjectCommand[] {
	return [{ type: 'updateFilm', film: { camera: { ...project.film.camera, ...patch } } }];
}
