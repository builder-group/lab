import { defineSchema, type TSchemaValue } from 'versjon';
import { z } from 'zod';
import catalog from '../../../blender/mm_worker/skin_catalog.json';

// Wall-plane coordinates in meters: x points right, y points up, the wall surface is z = 0
const SVec2 = z.strictObject({ x: z.number(), y: z.number() });

// Letters, digits, - and _ only, since an ID is part of keys such as `decor:<id>` and of Blender's object names
const SId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'An ID is 1 to 64 letters, digits, - or _, with no dots or spaces');

// A note of the song. `duration` is the length of an imported MIDI note; Backing plays it, a marble strikes it. `songId` ties
// a hit imported from a song to it. A hit's time is absolute, so physics and audio never need to know about songs to place it.
// Only a note cut off a trimmed song's start can lie before 0, since trimming moves the song earlier; an edit refuses any
// other (`applyProjectCommands`).
export const SHit = z.strictObject({
	id: SId,
	time: z.number(),
	pitch: z.number().int().min(0).max(127).optional(),
	velocity: z.number().min(0).max(1).optional(),
	duration: z.number().nonnegative().optional(),
	songId: SId.optional()
});

// A note Split into Parts suggests for a part, read-only: `time` is seconds into the recording, so it moves with its song
// and needs no tie. Drums have no pitch.
const SPartNote = z.strictObject({
	time: z.number(),
	pitch: z.number().int().min(0).max(127).optional(),
	velocity: z.number().min(0).max(1).optional(),
	duration: z.number().nonnegative().optional()
});

// Musical meter of a song, known from an imported MIDI file
const STempo = z.strictObject({
	bpm: z.number().positive(),
	beatsPerBar: z.number().int().positive()
});

// What one instrument of a recording plays, from Split into Parts: its sound, kept in the package, and the notes it suggests,
// which marbles play with notes of their own and which stay the part's. A part the recording doesn't have isn't kept.
export const SSongPart = z.strictObject({
	// `vocals`, `drums`, `bass`, `guitar`, `piano` or `other`
	id: SId,
	name: z.string(),
	// Drums have hits without a pitch
	kind: z.enum(['melodic', 'drums']),
	// Package-relative M4A, such as `audio/parts/0fdda2d7a9861f24/vocals.m4a`
	audio: z.string(),
	// In time order
	notes: z.array(SPartNote)
});

export const SSong = z.strictObject({
	id: SId,
	name: z.string(),
	kind: z.enum(['midi', 'audio']),
	// Package-relative path, such as `audio/song.wav`. Absent is a song without a file: the notes no marble plays, kept after
	// the file went
	path: z.string().optional(),
	// Timeline time of the file's 0, its first second whether or not it plays
	start: z.number(),
	// The part of the file the song plays, in seconds of the file, like a trimmed clip's in and out: absent is the file's own
	// start or end. What lies outside stays in the file and comes back when an edge is dragged out (`trimSong`)
	trimStart: z.number().nonnegative().optional(),
	trimEnd: z.number().positive().optional(),
	tempo: STempo.optional(),
	// Every note no marble plays, heard in the film without a piece
	backing: z.array(SHit),
	// General MIDI program of Backing: the song's first MIDI program when the bank has it; absent means piano
	backingSound: z.number().int().min(0).max(127).optional(),
	// Backing's Level in dB, chosen by a person; absent is automatic, 10 dB under the melody
	backingLevel: z.number().optional(),
	// A recording's parts once split, in Logic's order: Vocals, Drums, Bass, Guitar, Piano, Other
	parts: z.array(SSongPart).optional()
});

// A named moment of the film, such as "Drop": Blender's, Final Cut's and Logic's marker. Tied to a song by `songId`, it moves
// with the song as its tied notes do; untied it stays at its time. The simulation never reads it.
export const SMarker = z.strictObject({
	id: SId,
	name: z.string().min(1),
	time: z.number(),
	songId: SId.optional()
});

// Where and when a marble is released. `spin` is radians per second around the wall normal: Fix's release carries on a run
// that was already rolling
const SMarbleStart = z.strictObject({
	position: SVec2,
	time: z.number(),
	velocity: SVec2.optional(),
	spin: z.number().optional()
});

const SContactAt = z.number().min(0).max(1);

const SFree = z.strictObject({ kind: z.literal('free'), position: SVec2 });

// A piece that sounds a hit. Reflow moves it along the run and keeps its angle.
const SPlays = z.strictObject({
	kind: z.literal('plays'),
	marbleId: SId,
	hitId: SId,
	// Where along the contact surface the marble lands, from 0 to 1
	contactAt: SContactAt
});

// A piece that follows a marble's run at the hit's time plus its `entryDelay` param and never sounds the hit
const SFollows = z.strictObject({
	kind: z.literal('follows'),
	marbleId: SId,
	hitId: SId,
	// Where the marble enters along the piece; absent is its middle
	contactAt: SContactAt.optional(),
	// Pose origin relative to the marble at that moment; without it the piece is placed touching the marble
	offset: SVec2.optional()
});

export const SPlace = z.discriminatedUnion('kind', [SFree, SPlays, SFollows]);

// Bézier anchor of a rail drawn with the path tool; handles are offsets from the point
const SPathNode = z.strictObject({
	point: SVec2,
	in: SVec2.optional(),
	out: SVec2.optional()
});

const SPath = z.strictObject({
	points: z.array(SVec2).min(2),
	// The editable curve the points were sampled from, set for rails drawn with the path tool. The engine
	// only reads `points`; files without nodes stay valid.
	nodes: z.array(SPathNode).min(2).optional(),
	// A Rail's further paths in the same local coordinates, with gaps between them
	paths: z.array(z.array(SVec2).min(2)).optional()
});

/**
 * A skin's properties, the same names on every skin. Absent fields come from the theme (while the piece shows the
 * theme's skin), else from the skin. `colorSource`: `skin` its own, `marble` its marble's color, `note` the note it plays. `onHit`
 * is the reaction: `glow` is the Flash, `lightUp` stays lit, `squash` is a marble's. `glowColor` is what a glow shines in,
 * `glowFrom: 'marble'` its marble's color instead; without either a Flash and a Light Up shine in the skin's own. The
 * reaction's settings: `hitStrength` (a Flash's share of the usual, a Light Up's Glow, how far a marble flattens),
 * `hitDecay` and `hitFadeIn` in seconds, and `litUntil: 'marker'`, which puts a Light Up out at the next Marker. `variant`
 * is an id from the skin's variants.
 */
const skinPropertyShape = {
	colorSource: z.enum(['skin', 'marble', 'note']).optional(),
	onHit: z.enum(['none', 'press', 'wobble', 'glow', 'lightUp', 'squash']).optional(),
	glowColor: z
		.string()
		.regex(/^#[0-9a-fA-F]{6}$/)
		.optional(),
	glowFrom: z.enum(['marble']).optional(),
	hitStrength: z.number().min(0).max(3).optional(),
	hitDecay: z.number().min(0.05).max(0.6).optional(),
	hitFadeIn: z.number().min(0).max(1).optional(),
	litUntil: z.enum(['marker']).optional(),
	variant: z.string().optional()
};

export const SSkin = z.strictObject({
	// A built-in skin such as `platform:copper`, or a library item's ID. Absent shows the theme's skin with the overrides
	// below
	assetId: z.string().optional(),
	...skinPropertyShape,
	// Values of the extra properties a library skin's manifest declares, by their names
	properties: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
	// How a library skin takes the body's size: `stretch` fills it on every axis (absent), `keep` scales it evenly to the
	// body's smallest fitted size, centered on the contact face. A body's size is never a change of its skin.
	fit: z.enum(['stretch', 'keep']).optional()
});

/** What wears a skin: a piece, a marble, or a Group (a Pattern's or a plain one), whose pieces wear it unless they have their own */
export const SSkinTarget = z.strictObject({ kind: z.enum(['piece', 'marble', 'group']), id: SId });

/** One body's or Group's skin in the film, keyed by what wears it; a body without one wears its Group's, else its theme's */
const SFilmSkin = z.strictObject({ target: SSkinTarget, skin: SSkin });

/** What a theme dresses one element type with: a skin and property defaults; absent fields keep the base's */
const SThemePart = z.strictObject({ skin: z.string().optional(), ...skinPropertyShape });

/** A project theme's parts per element type, on top of its base's */
const SThemeParts = z.strictObject(
	Object.fromEntries(Object.keys(catalog.elements).map((element) => [element, SThemePart.optional()])) as Record<keyof typeof catalog.elements, ReturnType<typeof SThemePart.optional>>
);

/**
 * A title: text on the screen, over the film, like a video editor's caption. Text on the wall is a Text Decor (`SDecor`'s
 * `text`). Its `style` places it in the frame, and `size` is the letter height as a fraction of the frame height.
 */
/** The styles of a Text on the screen: `caption` near the top of the frame, `songName` in its upper third, `endCard` centered */
export const SCREEN_TEXT_STYLES = ['caption', 'songName', 'endCard'] as const;

/**
 * A Text Decor's letters: what it says, its font, its size and its color. On the wall (no `screen`) `size` is the letter
 * height in meters at scale 1 and the letters take the scene's light. On the screen it is flat over the film, where depth of
 * field, bloom and light don't reach it: `size` is the letter height as a share of the frame height, `screen.style` says
 * where in the frame it sits, and the Decor's position, scale and rotation aren't read.
 */
const SDecorText = z.strictObject({
	body: z.string(),
	font: z.string(),
	size: z.number().positive(),
	// Absent reads in the color that stands apart from the wall (`defaultTitleColor`)
	color: z.string().optional(),
	screen: z
		.strictObject({
			style: z.enum(SCREEN_TEXT_STYLES),
			// A soft dark plate and shadow behind plain text; absent is plain text
			plate: z.boolean().optional()
		})
		.optional()
});

/**
 * When something timed starts or ends, the same for Decor's In and Out and a Shot: seconds of the film, or `offset` seconds
 * after a note (`hitId`, unique across the marbles and Backing) or a Marker (`markerId`). An anchored time moves with its
 * note or Marker, so with the song; it's never stored in seconds, `resolveTime` reads it. When the note or Marker goes it
 * becomes the seconds it stood at (`applyProjectCommands`).
 */
export const STime = z.union([z.number(), z.strictObject({ hitId: SId, offset: z.number().optional() }), z.strictObject({ markerId: SId, offset: z.number().optional() })]);

/**
 * Where a marble is at a note, from which the hop after it runs again to the bit: in the coordinates of the world it ran in,
 * with `origin` where that world's zero stands on the wall, so a hop shifted along the song keeps its run. An edit leaves a
 * seam a run from the release can't give, so these are kept with the track, as Blender keeps a bake. Samples aren't: each hop
 * runs again from its hand-over on load.
 */
const SHandOver = z.strictObject({
	step: z.number().int(),
	position: SVec2,
	origin: SVec2,
	velocity: SVec2,
	rotation: z.tuple([z.number(), z.number()]),
	spin: z.number(),
	rotors: z.array(z.strictObject({ pieceId: SId, rotation: z.tuple([z.number(), z.number()]), spin: z.number() })).optional()
});

// A line down the wall, from its highest point to its lowest: one x at every height, and straight down past its ends
const SGuideLine = z.strictObject({
	points: z.array(SVec2).min(2).refine((points) => points.every((point, index) => index === 0 || point.y < (points[index - 1]?.y ?? Infinity)), 'A guide line goes down: each point lower than the one before.')
});

// How Next and Build Entire Track place a marble's pieces, from its Build section; an absent field is the builder's default
const SMarbleBuild = z.strictObject({
	// How close a Pattern keeps the marble to its line, in meters, to be placed
	tolerance: z.number().positive().optional(),
	// How many notes past a Pattern are built on trial before it's placed
	lookAhead: z.number().int().min(0).max(8).optional(),
	// 0 is the usual order of Patterns; another number is a seed that varies it
	variety: z.number().int().min(0).optional()
});

// One marble: a name and color that organize it, what it sounds like, its body, where it starts, and the hits it plays
export const SMarble = z.strictObject({
	id: SId,
	name: z.string(),
	// Its one color: the icon, the timeline row, its run, and in the film what Color: Marble shows on it and on the pieces it plays
	labelColor: z.string(),
	// General MIDI program used for MIDI playback and the rendered soundtrack
	sound: z.number().int().min(0).max(127),
	// Its Level in dB, chosen by a person; absent is automatic: as it is for the melody, 10 dB under it for the rest
	level: z.number().optional(),
	radius: z.number().positive(),
	start: SMarbleStart,
	// The line its run stays near; absent is straight down from where it starts. Only the builder reads it, never a run.
	guide: SGuideLine.optional(),
	build: SMarbleBuild.optional(),
	hits: z.array(SHit),
	handOvers: z.array(SHandOver).optional(),
	// The hit from which this marble flies free and the pieces wait where its hand-overs have them
	waitsFrom: SId.optional()
});

export const SPiece = z.strictObject({
	id: SId,
	name: z.string().optional(),
	// Organizes Layers and colors the piece in Track; in the film only the skin None wears it
	labelColor: z
		.string()
		.regex(/^#[0-9a-fA-F]{6}$/)
		.optional(),
	type: z.string(),
	// How a Rail gets its paths; absent is one it holds itself, drawn or tapped in `path`
	layout: z.enum(['path', 'curve', 'c', 'chain', 'switchback']).optional(),
	params: z.record(z.string(), z.number()),
	// Absolute surface angle in radians
	angle: z.number(),
	// Exactly one of free, plays, follows
	place: SPlace,
	path: SPath.optional()
});

const SShot = z.strictObject({
	id: SId,
	time: STime,
	distance: z.number().positive(),
	// Seconds the shot holds before the camera eases back to the rig; absent or 0 holds until the next shot
	hold: z.number().nonnegative().optional()
});

const SHexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** The wall's skin in Film: `plain` is one smooth color with no pattern at all, `grid` the Neon wall's lit grid */
const SWallKind = z.enum(['plain', 'plaster', 'pegboard', 'grid']);

/**
 * How a light stands and how strong it is. `side` runs from the far left (-1) to the far right (1) of the wall and
 * `height` from below (-1) to above (1); both are shares of a quarter turn from straight in front of the wall.
 */
const lightPoseShape = {
	strength: z.number().nonnegative(),
	side: z.number().min(-1).max(1),
	height: z.number().min(-1).max(1)
};

/** What a film changes on the Key Light besides its color; absent fields keep the base theme's */
const SKeyLightPose = z.strictObject({
	strength: lightPoseShape.strength.optional(),
	side: lightPoseShape.side.optional(),
	height: lightPoseShape.height.optional(),
	// How soft its shadows are: a share of the widest sun, 0 hard and 1 very soft
	softness: z.number().min(0).max(1).optional(),
	// How much of the light falls in a pool that travels with the camera, instead of evenly on the whole wall; absent is none
	pool: z.number().min(0).max(1).optional()
});

/**
 * The whole frame after the render, like Blender's Color Management Exposure and its compositor's Bloom glare: the
 * brightness in stops on top of the base theme's, and how much what glows spills light, 0 to 1. Absent fields keep the
 * theme's.
 */
const SImage = z.strictObject({
	exposure: z.number().min(-3).max(3).optional(),
	bloom: z.number().min(0).max(1).optional()
});

/** A light added with Add Light, a layer in Film; a sun like the Key Light */
const SLight = z.strictObject({ id: SId, name: z.string(), color: SHexColor, ...lightPoseShape });

/**
 * Where something copied from a Pack came from, so a project moved to another Mac still names the Pack. `version` changes
 * nothing yet.
 */
export const SPackOrigin = z.strictObject({
	packId: z.string().min(1),
	packName: z.string().min(1),
	version: z.string(),
	author: z.string().optional(),
	link: z.string().optional()
});

/** Where the theme a film wears came from: the Pack, and the theme's own ID and name in it */
const SThemePack = SPackOrigin.extend({ themeId: SId, themeName: z.string() });

/** A film's Wall: what it changes on its theme. Absent fields keep the base theme's. */
const wallLookShape = {
	color: SHexColor.optional(),
	backgroundColor: SHexColor.optional()
};

const SLights = z.strictObject({
	key: SKeyLightPose.extend({ color: SHexColor.optional() }).optional(),
	added: z.array(SLight)
});

/** A theme's own Wall look on top of its base: a Pack theme's color, background and skin */
const SThemeWall = z.strictObject({ ...wallLookShape, kind: SWallKind.optional() });

/**
 * The one theme a film wears: a built-in base and what changes its skins, and a Pack theme's own Wall and Lights. The
 * project's own changes are on the film's `wall` and `lights`, on top of it, and stay when another theme is chosen.
 */
const SFilmTheme = z.strictObject({
	// Built-in theme the look starts from: `pegboard`, `studio` or `neon`
	base: z.string(),
	parts: SThemeParts.optional(),
	// Replaces the marble-colored glowing edges of a theme that has them (Neon)
	glowColor: SHexColor.optional(),
	wall: SThemeWall.optional(),
	// A Pack theme's Key Light and its own lights, which belong to it like a built-in theme's and leave with it
	lights: SLights.optional(),
	// A Pack theme's Image, which leaves with it too
	image: SImage.optional(),
	pack: SThemePack.optional()
});

/** A theme as a Pack stores it: applying it writes its look into the film's `theme` */
export const SPackTheme = z.strictObject({
	id: SId,
	name: z.string(),
	base: z.string(),
	parts: SThemeParts.optional(),
	glowColor: SHexColor.optional(),
	wall: SThemeWall.optional(),
	lights: SLights.optional(),
	image: SImage.optional()
});

/** How far in front of the lens a Decor following the camera stands, in meters */
export const CAMERA_DECOR_DISTANCE = 0.5;

/** Where a Text Decor's `source` points: it has no file, its `text` is what it shows */
export const TEXT_DECOR_SOURCE = 'text';

/**
 * A decoration of the film, one layer in the Decor group. Decor has no hitbox: the simulation never reads this list, so
 * it can't change a hit. `source` is a built-in item (`decor:bauble-red`), a package asset (`assets/<id>/asset.blend`)
 * or `text`, a Text with its letters in `text`.
 */
/**
 * What a Decor moves with, like a child in Blender's Outliner: a piece (it turns with it), a marble (it moves with it and
 * doesn't roll), or the camera (it stays in the frame). One level: Decor never follows Decor.
 */
const SDecorFollows = z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('piece'), id: SId }), z.strictObject({ kind: z.literal('marble'), id: SId }), z.strictObject({ kind: z.literal('camera') })]);

/**
 * What a reacting Decor reacts to: `body`, the piece or marble it moves with, a marble's notes, or a Marker. Absent, an
 * ordinary item doesn't react and a Burst follows every marble.
 */
const SDecorReactsTo = z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('body') }), z.strictObject({ kind: z.literal('marble'), id: SId }), z.strictObject({ kind: z.literal('marker'), id: SId })]);

const SDecor = z.strictObject({
	id: SId,
	name: z.string(),
	// Organizes Layers; the film never reads it
	labelColor: SHexColor.optional(),
	source: z.string().min(1),
	// What it moves with; absent stays where it is on the wall
	follows: SDecorFollows.optional(),
	// Where it is centered, in meters: a wall point; following a body, from the body's center in the body's frame; following
	// the camera, from the frame's center on a plane `CAMERA_DECOR_DISTANCE` in front of the lens
	position: SVec2,
	// A share of the item's own size; following a body it keeps it, never fitted
	scale: z.number().positive(),
	// Radians, counter-clockwise as seen from the front; following a piece, on top of the piece's angle
	rotation: z.number(),
	// A Snowfall's settings: how many flakes (0..1), their size and fall speed as shares of the usual, and their color
	snowfall: z.strictObject({ density: z.number().min(0).max(1), size: z.number().positive(), speed: z.number().nonnegative(), color: SHexColor }).optional(),
	// What it reacts to. An ordinary item then pulses: it swells by `amount`, a share of its size, and settles within `decay` seconds
	reactsTo: SDecorReactsTo.optional(),
	pulse: z.strictObject({ amount: z.number().min(0).max(1), decay: z.number().min(0.05).max(1) }).optional(),
	// A Burst's settings: sparks on every `every`th hit of its marbles, `count` of them, their size as a share of the usual,
	// the seconds they last, and one color for all instead of each marble's
	burst: z.strictObject({ every: z.number().int().min(1).max(32), count: z.number().int().min(1).max(30), size: z.number().positive().max(5), decay: z.number().min(0.1).max(1), color: SHexColor.optional() }).optional(),
	// A Color Wash's settings: its color, how strong it is, and the seconds it takes to come and go at its In and Out, 0 a cut
	wash: z.strictObject({ color: SHexColor, intensity: z.number().min(0).max(5), fade: z.number().min(0).max(5) }).optional(),
	// A Text's letters, on the wall or on the screen; its letter height on the wall is `text.size` times `scale`
	text: SDecorText.optional(),
	// Half width and half height of an asset at scale 1, from its manifest; built-in items know their own
	footprint: z.strictObject({ x: z.number().positive(), y: z.number().positive() }).optional(),
	// When it shows; absent means the start and the end of the film
	in: STime.optional(),
	out: STime.optional(),
	hidden: z.boolean().optional()
});

/** The items a Decor Pattern repeats, in turn: built-in items or package assets, as a Decor's `source` */
const SDecorSources = z.array(z.string().min(1)).min(1);

/** Where an Array starts, which way it runs in radians, how many items, their centers apart in meters, and their scale */
const decorLineShape = {
	sources: SDecorSources,
	position: SVec2,
	rotation: z.number(),
	count: z.number().int().min(2).max(60),
	width: z.number().positive(),
	scale: z.number().positive()
};

/**
 * What a Decor Pattern arranges, as Blender's words have it: an Array, like its Array modifier, in the Layout `line` (items
 * in a line) or `zigzag` (a line stepping `height` meters to the side and back), or a `scatter`, which fills the free wall
 * the camera shows beside the run (Density 0 to 1, deterministic for a seed). Its items are ordinary Decor, made again whenever a setting changes; Flatten keeps them as they are.
 */
const SDecorPattern = z.discriminatedUnion('kind', [
	z.strictObject({ kind: z.literal('scatter'), sources: SDecorSources, density: z.number().min(0).max(1), seed: z.number().int().min(0) }),
	z.strictObject({ kind: z.literal('line'), ...decorLineShape }),
	z.strictObject({ kind: z.literal('zigzag'), ...decorLineShape, height: z.number().positive() })
]);

/** Decor kept together, a row in Layers: with a Pattern, what it made; without one, a plain Group, by hand or left by a Flatten */
const SDecorGroup = z.strictObject({
	id: SId,
	name: z.string(),
	decorIds: z.array(SId),
	pattern: SDecorPattern.optional()
});

/** What the project sets on an object added directly in Blender, by its Blender name. The app never moves or deletes it. */
const SMadeInBlender = z.strictObject({
	name: z.string().min(1),
	in: STime.optional(),
	out: STime.optional(),
	hidden: z.boolean().optional()
});

export const SFilm = z.strictObject({
	// The one theme the film wears
	theme: SFilmTheme,
	// The Wall layer's values on top of the base theme, like a piece's skin
	wall: z.strictObject({
		...wallLookShape,
		kind: z.union([SWallKind, z.literal('none')]).optional(),
		// The plain Pegboard wall's color in Track, and in Film under the skin None; like a piece's label color
		labelColor: SHexColor.optional()
	}),
	// The Key Light's values on top of the base theme, and the added lights
	lights: SLights,
	// The Image's values on top of the theme's; absent keeps the theme's
	image: SImage.optional(),
	// What bodies and Groups wear over the theme, at most one entry per target; nothing here changes a run
	skins: z.array(SFilmSkin).refine((skins) => new Set(skins.map((entry) => `${entry.target.kind}:${entry.target.id}`)).size === skins.length, 'A body or Group has one skin entry.'),
	// The Decor layers, and the Groups and Patterns that hold some of them
	decor: z.array(SDecor),
	decorGroups: z.array(SDecorGroup),
	madeInBlender: z.array(SMadeInBlender),
	quality: z.enum(['draft', 'final']),
	camera: z.strictObject({
		// Follow Marbles: on, the app moves the camera; off, it's moved in Blender
		auto: z.boolean(),
		distance: z.number().positive(),
		// Downward angle in radians
		tilt: z.number(),
		// The camera's side angle around what it follows in radians, 0 to 2π; absent is `DEFAULT_CAMERA_TURN`, 95°
		turn: z.number().min(0).max(2 * Math.PI).optional(),
		// How much the view turns and rolls on its own, 0 to 1
		sway: z.number().min(0).max(1),
		shots: z.array(SShot),
		// Marble the camera keeps when several marbles do not fit a readable frame; absent means the first marble
		focusMarbleId: SId.optional()
	})
});

/**
 * Marble ID that addresses Backing in hit commands and hit selection keys. Marble IDs are created with a prefix
 * and a random part, so no marble has this ID.
 */
export const BACKING_ID = 'backing';

/**
 * What a Pattern made: an ordinary list of ordinary pieces, one Undo step, named after the Pattern. `hitIds` are
 * the hits it plays, in time order; a Long Rail's are the notes around its silence, or the one note it opens the track for.
 * Its settings let it run again; hand edits to its pieces stay until it does.
 */
const SPattern = z.strictObject({
	// A name from `PATTERNS`, which only the app's building layer knows
	kind: z.string(),
	hitIds: z.array(SId),
	width: z.number().positive(),
	bounce: z.number().min(0).max(1),
	// The steepest a bar may tilt, in degrees, when asked for; absent is the usual limit
	maxTilt: z.number().positive().optional()
});

// Pieces kept together. `marbleId` while they are one marble's. Without a Pattern it's a plain Group, by hand or left by a
// Flatten.
export const SGroup = z.strictObject({
	id: SId,
	name: z.string(),
	marbleId: SId.optional(),
	pieceIds: z.array(SId),
	pattern: SPattern.optional()
});

export const SProject = z.strictObject({
	$schema: z.literal('marble-project@7'),
	id: SId,
	title: z.string(),
	revision: z.number().int().nonnegative(),
	format: z.strictObject({ width: z.number().positive(), height: z.number().positive() }),
	// The film's length in seconds; the user decides where the run ends
	length: z.number().positive(),
	// Multiplies Earth's 9.81 m/s² for every marble, so a run plays slower and hops lower at the same rhythm; hits stay on
	// time because pieces are placed where the marble is
	gravity: z.number().min(0.05).max(2),
	songs: z.array(SSong),
	// In time order
	markers: z.array(SMarker),
	marbles: z.array(SMarble),
	track: z.strictObject({ pieces: z.array(SPiece), groups: z.array(SGroup) }),
	// Nothing in here can change how a marble runs
	film: SFilm
});

export const projectDefinition = defineSchema({
	family: 'marble-project',
	version: 7,
	schema: SProject
});

export type TProject = TSchemaValue<typeof projectDefinition>;
export type TVec2 = z.infer<typeof SVec2>;
export type THit = z.infer<typeof SHit>;
export type TSong = z.infer<typeof SSong>;
export type TMarker = z.infer<typeof SMarker>;
export type TSongPart = z.infer<typeof SSongPart>;
export type TPartNote = z.infer<typeof SPartNote>;
export type TMarble = z.infer<typeof SMarble>;
export type TPiece = z.infer<typeof SPiece>;
export type TPlace = z.infer<typeof SPlace>;
export type TPlays = z.infer<typeof SPlays>;
export type TFollows = z.infer<typeof SFollows>;
export type THandOver = z.infer<typeof SHandOver>;
export type TTime = z.infer<typeof STime>;
export type TTimeAnchor = Exclude<TTime, number>;
export type TScreenTextStyle = (typeof SCREEN_TEXT_STYLES)[number];
export type TFilm = z.infer<typeof SFilm>;
export type TFilmTheme = z.infer<typeof SFilmTheme>;
export type TPackTheme = z.infer<typeof SPackTheme>;
export type TPackOrigin = z.infer<typeof SPackOrigin>;
export type TSkin = z.infer<typeof SSkin>;
export type TSkinFit = NonNullable<TSkin['fit']>;
export type TSkinTarget = z.infer<typeof SSkinTarget>;
export type TFilmSkin = z.infer<typeof SFilmSkin>;
export type TDecorFollows = z.infer<typeof SDecorFollows>;
export type TThemePart = z.infer<typeof SThemePart>;
export type TThemeParts = z.infer<typeof SThemeParts>;
export type TWallKind = z.infer<typeof SWallKind>;
/** What the Wall layer can wear: a wall kind, or None, the plain Pegboard wall in the layer's color */
export type TWallSkin = TWallKind | 'none';
export type TLight = z.infer<typeof SLight>;
export type TDecor = z.infer<typeof SDecor>;
export type TSnowfall = NonNullable<TDecor['snowfall']>;
export type TDecorReactsTo = z.infer<typeof SDecorReactsTo>;
export type TDecorPulse = NonNullable<TDecor['pulse']>;
export type TDecorBurst = NonNullable<TDecor['burst']>;
export type TDecorWash = NonNullable<TDecor['wash']>;
export type TDecorText = z.infer<typeof SDecorText>;
export type TDecorPattern = z.infer<typeof SDecorPattern>;
export type TDecorGroup = z.infer<typeof SDecorGroup>;
export type TDecorPatternGroup = TDecorGroup & { pattern: TDecorPattern };

export function isDecorPatternGroup(group: TDecorGroup): group is TDecorPatternGroup {
	return group.pattern != null;
}
export type TMadeInBlender = z.infer<typeof SMadeInBlender>;
export type TKeyLightPose = z.infer<typeof SKeyLightPose>;
export type TShot = z.infer<typeof SShot>;
export type TGroup = z.infer<typeof SGroup>;
export type TPatternGroup = TGroup & { marbleId: string; pattern: z.infer<typeof SPattern> };
export type TPathNode = z.infer<typeof SPathNode>;

export function isPatternGroup(group: TGroup): group is TPatternGroup {
	return group.pattern != null;
}

/** The hit a piece plays or follows, or null when it's free */
export function tieOf(piece: Pick<TPiece, 'place'> | null | undefined): TPlays | TFollows | null {
	return piece == null || piece.place.kind === 'free' ? null : piece.place;
}

/** Where a free piece stands; a tied piece's place comes from the run */
export function freePosition(piece: Pick<TPiece, 'place'> | null | undefined): TVec2 | undefined {
	return piece?.place.kind === 'free' ? piece.place.position : undefined;
}
