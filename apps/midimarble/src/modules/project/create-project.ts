import type { TMarble, TProject } from './schema';

/**
 * Marble radius of new projects. The kit is 1.5 times the Marble Race Kit scale (16 mm marbles), which reads at
 * the reference film's size; piece defaults follow `KIT_SCALE` in the simulation's piece definitions.
 */
export const DEFAULT_MARBLE_RADIUS = 0.012;
/**
 * Gravity of new projects as a share of Earth's. Chosen by measurement so a default-kit zigzag hops about one
 * bar length per hit like the reference film; see `references.md`.
 */
export const DEFAULT_GRAVITY = 0.25;
/**
 * Follow camera of new projects, measured from the reference (`references.md`): close through a wide lens, 32° to the
 * right of straight on and nearly level, so bars recede toward a point right of the frame, and a single marble spans
 * about 5.9 % of the frame width. Groups of marbles pull back only as far as they need (`camera.py`).
 */
export const DEFAULT_CAMERA_DISTANCE = 0.55;
export const DEFAULT_CAMERA_TILT = 0.56;
/** The Turn of a project that sets none, `SIDE_ANGLE` in `camera.py`: at the right of the run, a little below it */
export const DEFAULT_CAMERA_TURN = (95 * Math.PI) / 180;
/** Sway of new projects: the reference doesn't lean or roll, so the wall stays upright */
export const DEFAULT_CAMERA_SWAY = 0;
/** Focal length of the film camera in mm, `LENS` in `camera.py`, and the sensor it's on: the sensor spans the frame's longer side */
export const CAMERA_LENS = 30;
export const CAMERA_SENSOR = 36;

/** Width in meters of the film frame at `distance` from the camera, for a frame of `aspect`, width over height */
export function frameWidthAt(distance: number, aspect: number): number {
	return distance * (CAMERA_SENSOR / CAMERA_LENS) * Math.min(aspect, 1);
}
/** Distance between the releases of neighboring marbles, and between their marbles' bands in the frame */
export const MARBLE_SPACING = 0.26;

export function createId(prefix: string): string {
	const random = Math.random().toString(36).slice(2, 10);
	return `${prefix}-${Date.now().toString(36)}${random}`;
}

export function createProject(options: TCreateProjectOptions = {}): TProject {
	const { title = 'Untitled', id = createId('project') } = options;
	return {
		$schema: 'marble-project@7',
		id,
		title,
		revision: 0,
		format: { width: 9, height: 16 },
		length: 12,
		gravity: DEFAULT_GRAVITY,
		songs: [],
		markers: [],
		marbles: [createMarble(0, { x: 0, y: 0.6 })],
		track: { pieces: [], groups: [] },
		film: {
			// The Starter Pack's theme, which every Mac has
			theme: { base: 'pegboard' },
			wall: {},
			lights: { added: [] },
			skins: [],
			decor: [],
			decorGroups: [],
			madeInBlender: [],
			titles: [],
			quality: 'final',
			camera: {
				auto: true,
				distance: DEFAULT_CAMERA_DISTANCE,
				tilt: DEFAULT_CAMERA_TILT,
				sway: DEFAULT_CAMERA_SWAY,
				shots: []
			}
		}
	};
}

interface TCreateProjectOptions {
	title?: string;
	id?: string;
}

export const marbleColors = ['#3478f6', '#8a3f9e', '#30d158', '#ff9f0a', '#ff375f', '#64d2ff'];

export function createMarble(index: number, position: { x: number; y: number }, id = createId('marble')): TMarble {
	return {
		id,
		name: `Marble ${index + 1}`,
		labelColor: marbleColors[index % marbleColors.length] ?? '#3478f6',
		// General MIDI 9 is Glockenspiel, a clear default for marble strikes
		sound: 9,
		radius: DEFAULT_MARBLE_RADIUS,
		start: { position, time: 0 },
		hits: []
	};
}
