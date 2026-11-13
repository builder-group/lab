import { Err, Ok, type TResult } from 'tuple-result';
import { assignNotesCommands, createFreePiece, flattenCommands, moveSongCommands, patternLockWords, patternOfPiece, pieceForHit, trimSongCommands } from '@/modules/building';
import { deleteHitCommands } from '@/modules/track/hand-notes';
import { addDecorCommands, assetDecorSource, BUILT_IN_THEMES, builtInSource, bundledPackOf, deleteDecorCommands, newDecor, setDecorList, STARTER_PACK_ID, type TBlenderObject, type TDecorSource, decorItem, packThemeCommands, isBuiltInTheme, themeCommands, catalogSkin, namedSkins, elementLabel, skinElementOf, SKIN_ELEMENTS, skinElement, type TSkinElement } from '@/modules/scene';
import { readScatterChoice } from '@/modules/film/decor-actions';
import { DEFAULT_SCATTER_DENSITY } from '@/modules/film/decor-scatter';
import { applyDecorPatternCommands, decorPatternPlacements, flattenDecorPatternCommands, lineWidth } from '@/modules/film/decor-patterns';
import { commonPieceType, skinCommands } from '@/modules/film/film-commands';
import { filmCamera } from '@/modules/camera';
import type { TLibraryItem } from '@/modules/scene';
import { z } from 'zod';
import { applyProjectCommands, BACKING_ID, createId, type TDecor, type TDecorPattern, backingOf, formatTime, hitsToRemove, longestFilmLength, patched, patchOf, PROJECT_COMMAND_EXAMPLES, songPlayedPart, SFilm, SProjectCommand, TEXT_DECOR_SOURCE, type THit, type TSkinTarget, type TMarble, type TPackOrigin, type TPackTheme, type TPiece, type TProject, type TProjectCommand, type TSkin, type TTitle, tieOf, toHitKey } from '@/modules/project';
import { getPieceDefinition, isSameRunInput, PIECE_TYPES, RAIL_LAYOUTS, railLayoutInfo, type TSimulationResult } from '@/modules/simulation';

// `project.execute` takes the project's own commands plus a few that say what an agent means, so it needs not know a
// piece's every field. Each expands here into project commands, against the project as the earlier ones left it.

const SVec = z.strictObject({ x: z.number(), y: z.number() });

const SPlacePiece = z.strictObject({
	type: z.literal('placePiece'),
	pieceType: z.string(),
	/** Tied to a hit, as a click on its dot ties a platform */
	hit: z.strictObject({ marbleId: z.string(), hitId: z.string() }).optional(),
	/** A free piece at this wall point */
	position: SVec.optional(),
	/** Surface angle in radians; the app picks one for a hit without it */
	angle: z.number().optional(),
	params: z.record(z.string(), z.number()).optional(),
	name: z.string().optional(),
	/** A rail's or tunnel's points on the wall */
	path: z.array(SVec).optional(),
	/** A Rail's further paths, in the same coordinates as `path` */
	paths: z.array(z.array(SVec)).optional(),
	/** How a Rail gets its paths: `path` (drawn, the default), `curve`, `c`, `chain` or `switchback`, shaped by `params` such as `turns`, `width` and `drop` */
	layout: z.enum(RAIL_LAYOUTS).optional()
});
/**
 * A skin on a piece type, or on pieces, marbles and Groups by ID, keeping what each has set for its properties; `fit` too
 * when given. A Group's skin dresses its pieces of the skin's kind, the ones a refit makes later too, unless they have their own
 */
const SApplySkin = z.strictObject({ type: z.literal('applySkin'), assetId: z.string(), pieceType: z.string().optional(), ids: z.array(z.string()).optional(), fit: z.enum(['stretch', 'keep']).optional() });
/** A decoration at a wall point: `source` is a built-in `decor:` id or `assets/<id>/asset.blend` */
const SPlaceDecor = z.strictObject({ type: z.literal('placeDecor'), source: z.string(), at: SVec });
/**
 * A Decor Pattern, made or changed: `groupId` names one to change, else it's new. `layout` is `row`, `zigzag` or `scatter`;
 * what isn't given keeps the Pattern's value, or a usual one
 */
const SDecorPatternCommand = z.strictObject({
	type: z.literal('decorPattern'),
	groupId: z.string().optional(),
	layout: z.enum(['row', 'zigzag', 'scatter']).optional(),
	sources: z.array(z.string()).min(1).optional(),
	at: SVec.optional(),
	rotation: z.number().optional(),
	count: z.number().int().min(2).max(60).optional(),
	width: z.number().positive().optional(),
	height: z.number().positive().optional(),
	scale: z.number().positive().optional(),
	density: z.number().min(0).max(1).optional(),
	seed: z.number().int().min(0).optional()
});
/** Wears a theme by its ID: a built-in one or an added Pack's, as the Theme picker does */
const SApplyTheme = z.strictObject({ type: z.literal('applyTheme'), theme: z.string() });
/** Flatten a live Pattern, Track's or Decor's: its pieces or items stay as they are, to edit one by one, and the Pattern is gone */
const SFlattenPattern = z.strictObject({ type: z.literal('flattenPattern'), groupId: z.string() });

/** One Decor item of `film.decor`, as get_state's `decorItems` lists it */
const SDecorItem = SFilm.shape.decor.element;
/**
 * A Decor item by its ID, as `add` takes one: it replaces the item with that ID in its place, or comes last. A name,
 * scale and rotation left out are what placeDecor gives, an ID left out a new one
 */
const SAddDecor = z.strictObject({ type: z.literal('addDecor'), decor: SDecorItem.partial({ id: true, name: true, scale: true, rotation: true }) });
/** One Decor item's fields; `position`, `text` and `snowfall` change only the fields named */
const SUpdateDecor = z.strictObject({ type: z.literal('updateDecor'), decorId: z.string(), patch: patchOf(SDecorItem) });
/** Decor items by ID, out of their Groups and Patterns too, as Delete does */
const SRemoveDecor = z.strictObject({ type: z.literal('removeDecor'), decorIds: z.array(z.string()).min(1) });

export const SAgentCommand = z.discriminatedUnion('type', [...SProjectCommand.options, SPlacePiece, SApplySkin, SApplyTheme, SPlaceDecor, SDecorPatternCommand, SFlattenPattern, SAddDecor, SUpdateDecor, SRemoveDecor]);

export type TAgentCommand = z.infer<typeof SAgentCommand>;

/** What each command looks like: an error shows it to an agent, and the guides list every one */
export const AGENT_COMMAND_EXAMPLES: Record<TAgentCommand['type'], string> = {
	...PROJECT_COMMAND_EXAMPLES,
	placePiece: "{ type: 'placePiece', pieceType: 'platform', hit: { marbleId, hitId }, angle }",
	applySkin: "{ type: 'applySkin', assetId, pieceType } or { type: 'applySkin', assetId, ids: [groupId] }",
	applyTheme: "{ type: 'applyTheme', theme: 'studio' }",
	placeDecor: "{ type: 'placeDecor', source: 'decor:snowfall', at: { x, y } }",
	decorPattern: "{ type: 'decorPattern', layout: 'row', sources: ['decor:star'], at: { x, y }, count: 5 }",
	flattenPattern: "{ type: 'flattenPattern', groupId: 'group-h1' }",
	addDecor: "{ type: 'addDecor', decor: { id: 'vine-lit', source: 'assets/vine/asset.blend', position: { x, y }, in: 4.2, out: 4.6 } }",
	updateDecor: "{ type: 'updateDecor', decorId, patch: { position: { y: 0.4 }, scale: 1.5, out: null } }",
	removeDecor: "{ type: 'removeDecor', decorIds: [] }"
};

/** An added Pack's theme with its items in the project, ready to wear */
export interface TReadyPackTheme {
	theme: TPackTheme;
	origin: TPackOrigin;
}

export interface TExpandedCommands {
	commands: TProjectCommand[];
	/** Pieces made by `placePiece`, which the window then selects */
	createdIds: string[];
	/** What the edit did when it can be said in a word, for its Undo step: "Place Platform" */
	summary: string | null;
	/** False when the commands leave the project as it was, which makes no Undo step */
	isChange: boolean;
	/** What the edit does beyond what it says, for the reply */
	notices: string[];
}

/** What `updateFilm` takes, field by field: an error shows the field that went wrong, not the same line every time */
const FILM_EXAMPLES: Record<string, string> = {
	theme: "To wear a theme use { type: 'applyTheme', theme: 'studio' }. updateFilm's theme changes the one worn: { type: 'updateFilm', film: { theme: { base: 'studio', parts: { platform: { skin: 'platform:copper' } }, glowColor: '#00ff88' } } }",
	wall: "{ type: 'updateFilm', film: { wall: { color: '#f6e3b8', backgroundColor: '#fff2d2', kind: 'plain' } } }, with kind plain, plaster, pegboard, grid or none, the plain Pegboard wall in wall.labelColor, the color it has in Track",
	lights: "{ type: 'updateFilm', film: { lights: { key: { color: '#ffd08a', strength: 4, side: 0.4, height: 0.3, softness: 0.2, exposure: 0, bloom: 0.2, pool: 0.5 } } } }; lights has key and added, a film has one Key Light, and pool puts its light in a soft spot around the camera's view",
	camera: "{ type: 'updateFilm', film: { camera: { distance: 0.55, tilt: 0.56, turn: 1.66, sway: 0, auto: true } } }; name only what changes. A shot looks like { id, time, distance: 1.1, hold: 2 }",
	quality: "{ type: 'updateFilm', film: { quality: 'final' } }, with draft or final",
	titles: "{ type: 'updateFilm', film: { titles: [...] } } with every title as get_state.layers.titles lists it, each { id, name?, text, font, size, style, color?, in?, out?, plate? }; run_command('film.addTitle', { text, style, in, out }) adds one",
	decor: 'Decor is easier with placeDecor and decorPattern; a Text is a Decor item with source text and text: { body, font, size, color }',
	decorGroups: "Decor Patterns are easier with decorPattern; a Group is { id, name, decorIds }, and flattenPattern turns a Pattern into one"
};

function filmExample(issues: readonly { path: PropertyKey[] }[]): string {
	const field = issues.map((issue) => issue.path[1]).find((name) => typeof name === 'string' && name in FILM_EXAMPLES);
	return typeof field === 'string' ? (FILM_EXAMPLES[field] ?? '') : `film takes ${Object.keys(FILM_EXAMPLES).join(', ')}. The film-look guide lists their fields`;
}

/** A library's words as a sentence's: its first letter low, and names such as wallText as they are */
function issueWords(message: string): string {
	return `${message.charAt(0).toLowerCase()}${message.slice(1)}`;
}

/** Why a command's fields don't fit, in words that show the shape it takes; null when they fit */
export function commandProblem(command: { type: string }): string | null {
	const shape = SAgentCommand.options.find((option) => option.shape.type.value === command.type);
	if (command.type === 'undo' || command.type === 'redo') return `Undo and Redo aren't project commands: run_command('edit.${command.type}') takes back the last Undo step, or redoes it, and an agent's call is one step.`;
	if (shape == null) return `There is no project command called ${command.type}. They are: ${Object.keys(AGENT_COMMAND_EXAMPLES).join(', ')}.`;
	const checked = shape.safeParse(command);
	if (checked.success) return null;
	const type = command.type as TAgentCommand['type'];
	const fieldExample = (field: string | null | undefined): string => (type === 'updateFilm' ? (field != null ? FILM_EXAMPLES[field] : null) : (field != null ? FIELD_EXAMPLES[`${type}.${field}`] : null)) ?? `It looks like ${AGENT_COMMAND_EXAMPLES[type]}`;
	// `{ type: 'updateFilm', wall }` or `{ type: 'updateMarble', marbleId, skin }`: the field is right, its place isn't
	const misplaced = misplacedFields(shape as unknown as z.ZodObject, checked.error.issues);
	if (misplaced != null) return `${command.type} doesn't fit: ${misplaced.words}. ${fieldExample(misplaced.field)}.`;
	const issues = checked.error.issues.map((issue) => {
		const where = issue.path.join('.');
		if (issue.code === 'unrecognized_keys') return `${where !== '' ? `${where} has ` : ''}unknown ${issue.keys.length === 1 ? 'field' : 'fields'} ${issue.keys.join(', ')}`;
		return `${where !== '' ? `${where}: ` : ''}${issueWords(issue.message)}`;
	});
	const example = type === 'updateFilm' ? filmExample(checked.error.issues) : fieldExample(patchField(checked.error.issues));
	return `${command.type} doesn't fit: ${issues.join('; ')}. ${example}.`;
}

/**
 * What an agent means by a part of a value: `updateFilm` changes only the named fields of the camera, wall, lights and
 * theme, down to one part of a theme and one field of that part, and an update only those of a skin, a piece's `params`
 * and `place`, a marble's `start` and `build`, a song's `tempo` and a Decor item's `position`, `text` and `snowfall`, so
 * nothing has to be read back first or guessed. `null` clears a field. A command without the object it changes is left
 * for `commandProblem` to name.
 */
function withCurrentValues(project: TProject, command: TAgentCommand): TAgentCommand {
	if (command.type === 'updateFilm') {
		if (!isObject(command.film)) return command;
		const { film } = project;
		const patch = command.film as Record<string, unknown>;
		const merged = { ...patch };
		const theme = patch['theme'];
		if (isObject(theme)) {
			const parts = theme['parts'];
			merged['theme'] = withoutNulls({ ...film.theme, ...theme, ...(isObject(parts) ? { parts: withNamedParts(film.theme.parts ?? {}, parts) } : {}) });
		}
		// A Decor item written without a name keeps the one it has, or is named after what it shows, as Add Decor names it
		if (Array.isArray(patch['decor'])) merged['decor'] = patch['decor'].map((item: unknown) => (isObject(item) && item['name'] == null ? { ...item, name: film.decor.find((was) => was.id === item['id'])?.name ?? decorLabel(item) } : item));
		if (isObject(patch['camera'])) merged['camera'] = withoutNulls({ ...film.camera, ...patch['camera'] });
		if (isObject(patch['wall'])) merged['wall'] = withoutNulls({ ...film.wall, ...patch['wall'] });
		if (isObject(patch['lights'])) {
			const key = patch['lights']['key'];
			merged['lights'] = withoutNulls({ ...film.lights, ...patch['lights'], ...(isObject(key) ? { key: { ...film.lights.key, ...key } } : {}) });
		}
		return { ...command, film: merged } as TAgentCommand;
	}
	if (command.type === 'updatePiece' && isObject(command.patch)) {
		const current = project.track.pieces.find((item) => item.id === command.pieceId);
		const next = command;
		if (current == null) return next;
		// A place of another kind replaces the one there; the same kind, or none named, changes only the fields given
		const place = (next.patch as Record<string, unknown>)['place'];
		const isSamePlace = isObject(place) && (place['kind'] == null || place['kind'] === current.place.kind);
		return { ...next, patch: { ...next.patch, ...withNamedFields(next.patch, 'params', current.params), ...(isSamePlace ? withNamedFields(next.patch, 'place', current.place) : {}) } } as TAgentCommand;
	}
	if (command.type === 'updateMarble' && isObject(command.patch)) {
		const current = project.marbles.find((item) => item.id === command.marbleId);
		const next = command;
		if (current == null) return next;
		return { ...next, patch: { ...next.patch, ...withNamedFields(next.patch, 'start', current.start), ...withNamedFields(next.patch, 'build', current.build) } } as TAgentCommand;
	}
	if (command.type === 'updateSong' && isObject(command.patch)) {
		const current = project.songs.find((item) => item.id === command.songId);
		return current == null ? command : ({ ...command, patch: { ...command.patch, ...withNamedFields(command.patch, 'tempo', current.tempo) } } as TAgentCommand);
	}
	if (command.type === 'updateDecor' && isObject(command.patch)) {
		const current = project.film.decor.find((item) => item.id === command.decorId);
		if (current == null) return command;
		return { ...command, patch: { ...command.patch, ...withNamedFields(command.patch, 'position', current.position), ...withNamedFields(command.patch, 'text', current.text), ...withNamedFields(command.patch, 'snowfall', current.snowfall) } } as TAgentCommand;
	}
	return command;
}

/** What a Decor item shows, as its name: a Text's words, a built-in item's label, an asset's ID */
function decorLabel(item: Record<string, unknown>): string {
	const text = item['text'];
	if (isObject(text) && typeof text['body'] === 'string' && text['body'].trim() !== '') return text['body'];
	const source = typeof item['source'] === 'string' ? item['source'] : '';
	return decorItem(source)?.label ?? /^assets\/(.+)\/asset\.blend$/.exec(source)?.[1] ?? 'Decor';
}

/** `patch[name]` merged over the current value, field by field, when both are objects; nothing to change otherwise */
function withNamedFields(patch: object, name: string, current: object | undefined): Record<string, unknown> {
	const given = (patch as Record<string, unknown>)[name];
	return isObject(given) && current != null ? { [name]: withoutNulls({ ...current, ...given }) } : {};
}

/** A theme's parts with the ones `given` names changed field by field; the parts it doesn't name keep their skins */
function withNamedParts(current: Record<string, unknown>, given: Record<string, unknown>): Record<string, unknown> {
	const parts = { ...current };
	for (const [element, part] of Object.entries(given)) {
		const was = parts[element];
		parts[element] = isObject(part) && isObject(was) ? { ...was, ...part } : part;
	}
	return parts;
}

/** What a wrong field of an update looks like when right, by command and field: an error shows this one, not the command's */
const FIELD_EXAMPLES: Record<string, string> = {
	'updateMarble.skin': "A body's skin is the film's: { type: 'setSkin', target: { kind: 'marble', id }, skin: { assetId: 'marble:glass', colorSource: 'marble' } }, or applySkin for several",
	'updatePiece.skin': "A body's skin is the film's: { type: 'setSkin', target: { kind: 'piece', id }, skin: { assetId: 'platform:copper', onHit: 'glow' } }, or applySkin for several. A skin is { assetId?, colorSource?, onHit?, glowColor?, variant?, properties?, fit? }",
	'updateMarble.start': "{ type: 'updateMarble', marbleId, patch: { start: { position: { x, y }, time: 0 } } }, naming only what changes",
	'updateMarble.level': "{ type: 'updateMarble', marbleId, patch: { level: -6 } }, in dB; null is automatic and -120 is silent",
	'updateMarble.build': "{ type: 'updateMarble', marbleId, patch: { build: { tolerance: 0.05, lookAhead: 4, variety: 3 } } }, naming only what changes",
	'updateMarble.labelColor': "{ type: 'updateMarble', marbleId, patch: { labelColor: '#ff1a2e' } }",
	'updatePiece.params': "{ type: 'updatePiece', pieceId, patch: { params: { length: 0.08 } } }: numbers by name, and the params it doesn't name stay; null removes one",
	'updatePiece.place': "{ type: 'updatePiece', pieceId, patch: { place: { contactAt: 0.4 } } }, naming only what changes; a place is { kind: 'free', position: { x, y } }, { kind: 'plays', marbleId, hitId, contactAt } or { kind: 'follows', marbleId, hitId, contactAt?, offset? }",
	'updateSong.backingLevel': "{ type: 'updateSong', songId, patch: { backingLevel: -10 } }, in dB; null is automatic and -120 is silent",
	'updateSong.backingSound': "{ type: 'updateSong', songId, patch: { backingSound: 0 } }, a General MIDI program from 0 to 127",
	'updateSong.tempo': "{ type: 'updateSong', songId, patch: { tempo: { bpm: 120, beatsPerBar: 4 } } }"
};

/** The field of an update's `patch` that went wrong, or an unknown one in it */
function patchField(issues: readonly { path: PropertyKey[]; code: string; keys?: string[] }[]): string | null {
	for (const issue of issues) {
		if (issue.path[0] !== 'patch') continue;
		if (typeof issue.path[1] === 'string') return issue.path[1];
		if (issue.code === 'unrecognized_keys' && issue.keys?.[0] != null) return issue.keys[0];
	}
	return null;
}

/**
 * Fields given beside `patch` or `film` that belong inside it, such as `{ type: 'updateFilm', wall }`: the words that say
 * where they go, or null
 */
function misplacedFields(shape: z.ZodObject, issues: readonly { path: PropertyKey[]; code: string; keys?: string[] }[]): { words: string; field: string } | null {
	const unknown = issues.flatMap((issue) => (issue.path.length === 0 && issue.code === 'unrecognized_keys' ? (issue.keys ?? []) : []));
	for (const holder of ['patch', 'film']) {
		const inner = shape.shape[holder];
		if (!(inner instanceof z.ZodObject)) continue;
		const belong = unknown.filter((key) => key in inner.shape);
		const [field] = belong;
		if (field != null) return { words: `${belong.join(', ')} ${belong.length === 1 ? 'goes' : 'go'} inside ${holder}`, field };
	}
	return null;
}

/** A merged value without the fields named `null`, at any depth of its objects, so its schema judges what's left */
function withoutNulls(value: Record<string, unknown>): Record<string, unknown> {
	return Object.fromEntries(Object.entries(value).flatMap(([name, field]) => (field === null ? [] : [[name, isObject(field) ? withoutNulls(field) : field]])));
}

function isObject(value: unknown): value is Record<string, unknown> {
	return value != null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Every built-in skin by part, as `list_commands` gives them: its id, its name and the Pack it comes from, Gift and Candy
 * Rail and the theme-only `marble:contrast` too
 */
export function builtInSkins(): Record<TSkinElement, { id: string; label: string; from: string }[]> {
	return Object.fromEntries(SKIN_ELEMENTS.map((element) => [element, namedSkins(element).map((skin) => ({ id: skin.id, label: skin.label, from: skin.origin }))])) as Record<TSkinElement, { id: string; label: string; from: string }[]>;
}

/**
 * The bundled Packs the commands wear a theme or skin of, or place Decor from, while this Mac doesn't have them, each
 * once, with the first item that needs it, such as `{ origin: Neon, label: 'the Neon theme' }`. Using one adds its Pack,
 * as Blender appends an asset dragged in from a library.
 */
export function packsToAdd(commands: readonly { type: string }[], isPackAdded: (packId: string) => boolean): { origin: TPackOrigin; label: string }[] {
	const sources: { source: string; label: string }[] = [];
	const theme = (base: unknown): void => {
		if (typeof base === 'string' && isBuiltInTheme(base)) sources.push({ source: `theme:${base}`, label: `the ${BUILT_IN_THEMES.find((item) => item.id === base)?.label ?? base} theme` });
	};
	const skin = (id: unknown): void => {
		const found = typeof id === 'string' ? catalogSkin(id) : null;
		if (found != null) sources.push({ source: found.id, label: `the ${found.label} skin` });
	};
	const decor = (source: unknown): void => {
		const found = typeof source === 'string' ? decorItem(source) : null;
		if (found != null) sources.push({ source: found.id, label: `the ${found.label}` });
	};
	for (const command of commands as readonly Record<string, unknown>[]) {
		if (command['type'] === 'applyTheme') theme(command['theme']);
		if (command['type'] === 'applySkin') skin(command['assetId']);
		const film = command['type'] === 'updateFilm' ? command['film'] : null;
		const filmTheme = isObject(film) ? film['theme'] : null;
		if (isObject(filmTheme)) {
			theme(filmTheme['base']);
			const parts = filmTheme['parts'];
			if (isObject(parts)) for (const part of Object.values(parts)) if (isObject(part)) skin(part['skin']);
		}
		const patch = command['type'] === 'updatePiece' || command['type'] === 'updateMarble' ? command['patch'] : null;
		if (isObject(patch) && isObject(patch['skin'])) skin(patch['skin']['assetId']);
		if (command['type'] === 'placeDecor') decor(command['source']);
		const decorFields = command['type'] === 'addDecor' ? command['decor'] : command['type'] === 'updateDecor' ? command['patch'] : null;
		if (isObject(decorFields)) decor(decorFields['source']);
		if (command['type'] === 'decorPattern' && Array.isArray(command['sources'])) for (const source of command['sources']) decor(source);
		const decorList = isObject(film) ? film['decor'] : null;
		if (Array.isArray(decorList)) for (const item of decorList) if (isObject(item)) decor(item['source']);
	}
	const packs = new Map<string, { origin: TPackOrigin; label: string }>();
	for (const { source, label } of sources) {
		const origin = bundledPackOf(source);
		if (origin != null && origin.packId !== STARTER_PACK_ID && !isPackAdded(origin.packId) && !packs.has(origin.packId)) packs.set(origin.packId, { origin, label });
	}
	return [...packs.values()];
}

/** Why a skin can't dress an element, or null: an unknown built-in id, another element's, or something not in the library */
function skinProblem(assetId: string, element: TSkinElement, items: readonly TLibraryItem[]): string | null {
	const label = elementLabel(element);
	if (assetId.includes(':')) {
		const skin = catalogSkin(assetId);
		const named = namedSkins(element).map((item) => item.id).join(', ');
		if (skin == null) return `There is no skin called ${assetId}. ${label} skins are ${named}; list_commands.skins lists every part's.`;
		if (skin.element !== element) return `${assetId} is a ${elementLabel(skin.element)} skin, so it can't dress a ${label}. ${label} skins are ${named}.`;
		return null;
	}
	const item = items.find((candidate) => candidate.id === assetId);
	if (item == null) return `${assetId} isn't in this project's library. Add it with add_asset first; list_commands lists what is there.`;
	if (item.manifest?.role !== 'skin') return `${assetId} isn't a skin. It's Decor: place it with placeDecor.`;
	const fit = item.manifest.pieceType;
	if (fit != null ? fit !== element : element === 'marble') return `${item.manifest.label} is a ${fit != null ? fit : 'piece'} skin, so it can't dress a ${label}.`;
	return null;
}

const KNOWN_FONT = /\.(ttf|otf|ttc)$/i;
const BUILT_IN_FONT = 'Bfont Regular';
const MARBLE_RADIUS = { min: 0.004, max: 0.04 };

/** A title's or a Text's font that Blender can't draw */
function fontProblem(text: Pick<TTitle, 'font'>): string | null {
	if (text.font === BUILT_IN_FONT || KNOWN_FONT.test(text.font)) return null;
	return `${text.font} isn't a font a title or Text can use, and it would show in the built-in one. Use '${BUILT_IN_FONT}' or a .ttf or .otf file in the project, such as assets/fonts/name.ttf.`;
}

function marbleProblem(marble: Pick<TMarble, 'radius'>): string | null {
	if (marble.radius < MARBLE_RADIUS.min || marble.radius > MARBLE_RADIUS.max) return `A marble's radius is in meters, from ${MARBLE_RADIUS.min} to ${MARBLE_RADIUS.max}; ${marble.radius} is outside that. get_state.marbles[].radius has the current one.`;
	return null;
}

/** How a piece stands and plays: a live Pattern owns all of it. A Skin and its Depth are only how it looks */
function physicalOf(piece: TPiece): string {
	const { depth: _depth, ...params } = piece.params;
	return JSON.stringify([piece.place, piece.angle, piece.path, piece.type, piece.layout, params]);
}

/** The same answer a person gets dragging a piece of a live Pattern, naming the command that frees it */
function livePatternProblem(project: TProject, pieceId: string, next: TPiece | null): string | null {
	const group = patternOfPiece(project, pieceId);
	const piece = project.track.pieces.find((item) => item.id === pieceId);
	if (group == null || piece == null || (next != null && physicalOf(next) === physicalOf(piece))) return null;
	return `${patternLockWords(group)} { type: 'flattenPattern', groupId: '${group.id}' } does, or applyPattern fits it again.`;
}

const NOTHING_THERE = 'get_state lists them: marbles[].marbleId, layers.pieces[].id, layers.titles[].id.';
const NO_SUCH_HIT = 'get_state.marbles[].hitList lists them.';
const NO_SUCH_DECOR = "get_state({ only: ['decorItems'] }) lists them.";

/** Why a piece can't stand: a type there is no such thing as, or a tie to a marble or hit that isn't there */
function pieceReferenceProblem(project: TProject, piece: Pick<TPiece, 'type' | 'place'>): string | null {
	if (getPieceDefinition(piece.type) == null) return `There is no piece type ${piece.type}. Types are ${PIECE_TYPES.join(', ')}.`;
	const tie = tieOf(piece);
	if (tie == null) return null;
	const marble = project.marbles.find((item) => item.id === tie.marbleId);
	if (marble == null) return `There is no marble ${tie.marbleId}. get_state.marbles[].marbleId lists them.`;
	return marble.hits.some((hit) => hit.id === tie.hitId) ? null : `There is no note ${tie.hitId} on ${marble.name}. ${NO_SUCH_HIT}`;
}

/** Why a Group's marble or pieces can't be named: the ones given that aren't there */
function groupReferenceProblem(project: TProject, group: { marbleId?: string | null; pieceIds?: string[] | null }): string | null {
	if (group.marbleId != null && !project.marbles.some((marble) => marble.id === group.marbleId)) return `There is no marble ${group.marbleId}. get_state.marbles[].marbleId lists them.`;
	const missing = group.pieceIds?.find((id) => !project.track.pieces.some((piece) => piece.id === id));
	return missing != null ? `There is nothing called ${missing}. ${NOTHING_THERE}` : null;
}

/** Why hits can't be tied: a song that isn't there */
function hitsReferenceProblem(project: TProject, hits: readonly THit[] | null | undefined): string | null {
	const missing = hits?.find((hit) => hit.songId != null && !project.songs.some((song) => song.id === hit.songId));
	return missing != null ? `There is no song ${missing.songId}. get_state.song.songs lists them.` : null;
}

/** Why a command that fits its shape still can't run on this project: an id or value it names isn't there */
function valueProblem(project: TProject, items: readonly TLibraryItem[], packThemes: readonly TReadyPackTheme[], command: TAgentCommand): string | null {
	const missingMarble = (marbleId: string): string | null => (marbleId === BACKING_ID || project.marbles.some((marble) => marble.id === marbleId) ? null : `There is no marble ${marbleId}. get_state.marbles[].marbleId lists them.`);
	const missingPiece = (pieceId: string): string | null => (project.track.pieces.some((piece) => piece.id === pieceId) ? null : `There is nothing called ${pieceId}. ${NOTHING_THERE}`);
	switch (command.type) {
		case 'updatePiece': {
			const piece = project.track.pieces.find((item) => item.id === command.pieceId);
			if (piece == null) return missingPiece(command.pieceId);
			const next = patched(piece, command.patch);
			// Only what this edit names: a piece a file left tied to nothing can still be renamed
			const reference = command.patch.place != null || command.patch.type != null ? pieceReferenceProblem(project, next) : null;
			return reference ?? livePatternProblem(project, piece.id, next);
		}
		case 'addPiece':
			return pieceReferenceProblem(project, command.piece) ?? livePatternProblem(project, command.piece.id, command.piece);
		case 'addGroup':
			return groupReferenceProblem(project, command.group);
		case 'updateGroup':
			return project.track.groups.some((group) => group.id === command.groupId) ? groupReferenceProblem(project, command.patch) : `There is no Group ${command.groupId}. get_state lists them.`;
		case 'removePieces': {
			const missing = command.pieceIds.map(missingPiece).find((problem) => problem != null);
			if (missing != null) return missing;
			// A whole Pattern goes at once, like deleting its Group; one piece of it doesn't
			const partOf = command.pieceIds.find((id) => patternOfPiece(project, id)?.pieceIds.some((piece) => !command.pieceIds.includes(piece)) === true);
			return partOf != null ? livePatternProblem(project, partOf, null) : null;
		}
		case 'addMarble':
			return marbleProblem(command.marble) ?? hitsReferenceProblem(project, command.marble.hits);
		case 'updateMarble': {
			const marble = project.marbles.find((item) => item.id === command.marbleId);
			if (marble == null) return missingMarble(command.marbleId);
			return marbleProblem(patched(marble, command.patch)) ?? hitsReferenceProblem(project, command.patch.hits);
		}
		case 'updateProject': {
			const { length } = command.patch;
			const longest = longestFilmLength(project.length);
			return length != null && length > longest ? `A film's length is in seconds, up to ${longest}; ${length} is past that.` : null;
		}
		case 'flattenPattern':
			return [...project.track.groups, ...project.film.decorGroups].some((group) => group.id === command.groupId) ? null : `There is no Group ${command.groupId}. get_state lists them, and Decor's in decor.patterns.`;
		case 'updateSong':
		case 'moveSong':
		case 'trimSong':
		case 'removeSong':
			return project.songs.some((song) => song.id === command.songId) ? null : `There is no song ${command.songId}. get_state.song.songs lists them.`;
		case 'removeMarble':
			return missingMarble(command.marbleId);
		case 'upsertHits':
			return missingMarble(command.marbleId) ?? hitsReferenceProblem(project, command.hits);
		case 'assignHits': {
			const known = new Set([...project.marbles.flatMap((marble) => marble.hits), ...backingOf(project)].map((hit) => hit.id));
			const missing = command.hitIds.find((id) => !known.has(id));
			return missingMarble(command.marbleId) ?? (missing != null ? `There is no note ${missing}. ${NO_SUCH_HIT}` : null);
		}
		case 'removeHits': {
			const marble = missingMarble(command.marbleId);
			if (marble != null) return marble;
			const owner = project.marbles.find((item) => item.id === command.marbleId);
			const [isNamedOk, namedErr] = hitsToRemove(owner?.hits ?? [], command);
			if (!isNamedOk) return `${namedErr.message}. It looks like ${AGENT_COMMAND_EXAMPLES.removeHits}.`;
			const missing = owner == null ? undefined : command.hitIds?.find((id) => !owner.hits.some((hit) => hit.id === id));
			return missing != null ? `There is no note ${missing} on that marble. ${NO_SUCH_HIT}` : null;
		}
		case 'addDecor':
			return followsProblem(project, command.decor.follows) ?? (command.decor.text != null ? fontProblem(command.decor.text) : null);
		case 'updateDecor': {
			if (!project.film.decor.some((item) => item.id === command.decorId)) return `There is no Decor item ${command.decorId}. ${NO_SUCH_DECOR}`;
			return followsProblem(project, command.patch.follows) ?? (command.patch.text != null ? fontProblem(command.patch.text) : null);
		}
		case 'setSkin': {
			const element = targetElement(project, command.target);
			if (element == null) return `There is no ${command.target.kind} ${command.target.id}. ${NOTHING_THERE}`;
			return command.skin?.assetId != null ? skinProblem(command.skin.assetId, element, items) : null;
		}
		case 'removeDecor': {
			const missing = command.decorIds.find((id) => !project.film.decor.some((item) => item.id === id));
			return missing != null ? `There is no Decor item ${missing}. ${NO_SUCH_DECOR}` : null;
		}
		case 'updateFilm':
			return filmProblem(project, items, command.film);
		case 'applyTheme': {
			if (isBuiltInTheme(command.theme) || packThemes.some((item) => item.theme.id === command.theme)) return null;
			return `There is no theme ${command.theme}. Themes are ${[...BUILT_IN_THEMES.map((theme) => theme.id), ...packThemes.map((item) => item.theme.id)].join(', ')}.`;
		}
		case 'applySkin': {
			if (command.pieceType != null && command.pieceType !== 'marble' && getPieceDefinition(command.pieceType) == null) return `There is no piece type ${command.pieceType}. Use one from ${SKIN_ELEMENTS.join(', ')}.`;
			const skinned = [...project.marbles, ...project.track.pieces];
			for (const id of command.ids ?? []) {
				if (skinned.some((item) => item.id === id)) continue;
				const group = project.track.groups.find((item) => item.id === id);
				if (group != null) {
					const element = targetElement(project, { kind: 'group', id });
					const problem = element != null ? skinProblem(command.assetId, element, items) : null;
					if (problem != null) return problem;
					continue;
				}
				const title = project.film.titles.find((item) => item.id === id);
				return title != null ? `${title.name ?? id} is neither a piece nor a marble, so it wears no skin.` : `There is nothing called ${id}. ${NOTHING_THERE}`;
			}
			const targets = skinned.filter((item) => command.ids?.includes(item.id) ?? ('type' in item ? item.type : 'marble') === command.pieceType);
			for (const item of targets) {
				const problem = skinProblem(command.assetId, skinElementOf(item), items);
				if (problem != null) return problem;
			}
			// With nothing of that type yet, the skin itself can still be wrong
			if (targets.length === 0 && command.pieceType != null) return skinProblem(command.assetId, skinElement(command.pieceType), items);
			return null;
		}
		default:
			return null;
	}
}

function filmProblem(project: TProject, items: readonly TLibraryItem[], film: Partial<Omit<TProject['film'], 'start'>>): string | null {
	if (film.theme != null) {
		if (!isBuiltInTheme(film.theme.base)) return `A theme's base is pegboard, studio or neon, not ${film.theme.base}.`;
		for (const [element, part] of Object.entries(film.theme.parts ?? {})) {
			const problem = part.skin != null ? skinProblem(part.skin, element as TSkinElement, items) : null;
			if (problem != null) return problem;
		}
	}
	for (const text of [...(film.titles ?? []), ...(film.decor ?? []).flatMap((item) => item.text ?? [])]) {
		const problem = fontProblem(text);
		if (problem != null) return problem;
	}
	const focus = film.camera?.focusMarbleId;
	if (focus != null && !project.marbles.some((marble) => marble.id === focus)) return `There is no marble ${focus}. get_state.marbles[].marbleId lists them.`;
	return null;
}

/** `songDurations` are the recordings' lengths in seconds by song ID, as decoded, which a trim can't reach past */
export function expandCommands(project: TProject, result: TSimulationResult | null, items: readonly TLibraryItem[], input: readonly TAgentCommand[], packThemes: readonly TReadyPackTheme[] = [], blenderObjects: readonly TBlenderObject[] = [], songDurations: Readonly<Record<string, number>> = {}): TResult<TExpandedCommands, Error> {
	const commands: TProjectCommand[] = [];
	const createdIds: string[] = [];
	const notices: string[] = [];
	let running = project;
	for (const given of input) {
		const command = withCurrentValues(running, given);
		const problem = commandProblem(command) ?? valueProblem(running, items, packThemes, command);
		if (problem != null) return Err(new Error(problem));
		// The run answers the batch's starting project, and stays right for a later command while the earlier ones left
		// it as it was, as the look, colors, skins, Decor and titles do
		const currentRun = command.type === 'decorPattern' && result != null && result.revision === project.revision && runsAlike(project, running) ? result : null;
		const [isExpandedOk, expandedErr, expanded] = expandOne(running, result, currentRun, items, packThemes, blenderObjects, songDurations, command);
		if (!isExpandedOk) return Err(expandedErr);
		const [isAppliedOk, appliedErr, applied] = applyProjectCommands(running, expanded.commands);
		const fix = command.type === 'moveSong' && !isAppliedOk ? moveSongFix(running, command.songId, command.start) : null;
		if (!isAppliedOk) return Err(fix != null ? new Error(`${appliedErr.message.replace(/\.$/, '')}. ${fix}`) : appliedErr);
		if (expanded.notice != null) notices.push(expanded.notice);
		if (changesRadius(running, command)) notices.push('A marble\'s radius changes the run, so notes can move. Read notes in this reply; 0.012 is the usual radius, and Undo takes it back.');
		if (command.type === 'updateFilm' && command.film.titles != null) notices.push(...titleOverlapNotes(running.film.titles, applied.film.titles, applied.length));
		running = applied;
		commands.push(...expanded.commands);
		if (expanded.piece != null) createdIds.push(expanded.piece.id);
	}
	return Ok({ commands, createdIds, summary: summaryOf(input), isChange: JSON.stringify({ ...running, revision: 0 }) !== JSON.stringify({ ...project, revision: 0 }), notices });
}

/**
 * What to do when a song can't move as early as asked: trim its start by as much, which moves it as far earlier and
 * cuts what would fall before 0:00. Null when it isn't moving earlier
 */
function moveSongFix(project: TProject, songId: string, start: number): string | null {
	const song = project.songs.find((item) => item.id === songId);
	const earlier = song == null ? 0 : song.start - start;
	if (song == null || earlier <= 0) return null;
	// A start trim moves the song by how far it lies past where the song plays from now, a MIDI song's first note in its file
	const playsFrom = songPlayedPart(project, song)?.from ?? song.trimStart ?? 0;
	return `To open later in the song instead, trim its start: { type: 'trimSong', songId: '${songId}', start: ${seconds(playsFrom + earlier)}, end: ${song.trimEnd ?? null} } moves it ${seconds(earlier)} s earlier with what is tied to it, and cuts what would fall before 0:00.`;
}

/**
 * Titles a change puts on the screen at the same time as another, in words for the reply: a caption running into the
 * End Card's last seconds, say. Pairs that already met before the change aren't said again
 */
export function titleOverlapNotes(before: readonly TTitle[], after: readonly TTitle[], length: number): string[] {
	const together = (a: TTitle, b: TTitle): { from: number; to: number } | null => {
		const from = Math.max(a.in ?? 0, b.in ?? 0);
		const to = Math.min(a.out ?? length, b.out ?? length);
		return to > from ? { from, to } : null;
	};
	const was = new Map(before.map((title) => [title.id, title]));
	const notes: string[] = [];
	const said = new Set<string>();
	for (const title of after.filter((item) => JSON.stringify(was.get(item.id)) !== JSON.stringify(item))) {
		for (const other of after) {
			const pair = [title.id, other.id].sort().join(' ');
			const span = other.id !== title.id && !said.has(pair) ? together(title, other) : null;
			if (span == null) continue;
			said.add(pair);
			const [earlierTitle, earlierOther] = [was.get(title.id), was.get(other.id)];
			if (earlierTitle != null && earlierOther != null && together(earlierTitle, earlierOther) != null) continue;
			notes.push(`"${title.text}" is on the screen with "${other.text}" from ${seconds(span.from)} to ${seconds(span.to)} s. To show one at a time, change one's in or out in film.titles.`);
		}
	}
	return notes;
}

function seconds(value: number): number {
	return Math.round(value * 100) / 100;
}

/** Whether two projects run the same: what marbles, pieces, Gravity and length hold for the run, not names, colors or skins */
function runsAlike(a: TProject, b: TProject): boolean {
	if (isSameRunInput(a, b)) return true;
	const runOf = (project: TProject): string =>
		JSON.stringify([project.gravity, project.length, project.marbles.map((marble) => [marble.id, marble.radius, marble.start, marble.hits]), project.track.pieces.map((piece) => [piece.id, physicalOf(piece)])]);
	return runOf(a) === runOf(b);
}

function changesRadius(project: TProject, command: TAgentCommand): boolean {
	if (command.type !== 'updateMarble' || command.patch.radius == null) return false;
	return project.marbles.find((marble) => marble.id === command.marbleId)?.radius !== command.patch.radius;
}

/** `currentRun` is `result` while it still answers `project`, which a Scatter needs to know the wall the camera shows */
function expandOne(project: TProject, result: TSimulationResult | null, currentRun: TSimulationResult | null, items: readonly TLibraryItem[], packThemes: readonly TReadyPackTheme[], blenderObjects: readonly TBlenderObject[], songDurations: Readonly<Record<string, number>>, command: TAgentCommand): TResult<{ commands: TProjectCommand[]; piece?: TPiece; notice?: string }, Error> {
	switch (command.type) {
		case 'moveSong':
			return Ok({ commands: moveSongCommands(project, result, command.songId, command.start) });
		// As a person drags the song's ends: a start trim moves the song and what is tied to it, so the film opens on the music
		case 'trimSong':
			return Ok({ commands: trimSongCommands(project, result, command.songId, { start: command.start, end: command.end }, songDurations[command.songId]) });
		// A platform goes with its hit, as when a person hands a hit over or deletes it
		case 'assignHits':
			return Ok({ commands: assignNotesCommands(project, result, command.hitIds, command.marbleId) });
		case 'removeHits': {
			if (command.marbleId === BACKING_ID) return Ok({ commands: [command] });
			const marble = project.marbles.find((item) => item.id === command.marbleId);
			const [isNamedOk, namedErr, hitIds] = hitsToRemove(marble?.hits ?? [], command);
			if (!isNamedOk) return Err(namedErr);
			// A range says what it took, since its notes weren't named
			const range = command.hitIds == null ? `${command.from != null ? ` from ${formatTime(command.from)}` : ''}${command.to != null ? ` to ${formatTime(command.to)}` : ' on'}` : null;
			const notice = range != null ? `Removed ${hitIds.length} of ${marble?.name ?? 'the marble'}'s notes${range}${hitIds.length > 0 ? ', with their platforms' : ''}.` : undefined;
			return Ok({ commands: hitIds.length > 0 ? deleteHitCommands(project, result, hitIds.map((id) => toHitKey(command.marbleId, id))) : [], ...(notice != null ? { notice } : {}) });
		}
		case 'addDecor':
			return addDecorExpansion(project, items, command);
		case 'updateDecor':
			return Ok({ commands: setDecorList(project.film.decor.map((item) => (item.id === command.decorId ? patched(item, command.patch) : item))) });
		case 'removeDecor':
			return Ok({ commands: deleteDecorCommands(project, command.decorIds) });
		case 'flattenPattern': {
			const group = project.track.groups.find((item) => item.id === command.groupId);
			if (group != null) return Ok({ commands: flattenCommands(project, group) });
			const decor = project.film.decorGroups.find((item) => item.id === command.groupId);
			if (decor?.pattern != null) return Ok({ commands: flattenDecorPatternCommands(project, decor.id) });
			return Err(new Error(`There is no Pattern ${command.groupId}. get_state lists them, in layers and decor.patterns.`));
		}
		case 'placePiece': {
			const [isPieceOk, pieceErr, piece] = placedPiece(project, result, command);
			return isPieceOk ? Ok({ commands: [{ type: 'addPiece', piece }], piece }) : Err(pieceErr);
		}
		case 'applySkin': {
			const target = command.ids != null ? { kind: 'targets' as const, targets: command.ids.map((id) => targetById(project, id)) } : command.pieceType != null ? { kind: 'pieceType' as const, pieceType: command.pieceType } : null;
			if (target == null) return Err(new Error('applySkin needs a pieceType or ids'));
			const commands = skinCommands(project, target, command.assetId).map((item) => (command.fit != null && item.type === 'setSkin' && item.skin != null ? { ...item, skin: command.fit === 'keep' ? { ...item.skin, fit: 'keep' as const } : withoutFit(item.skin) } : item));
			return commands.length > 0 ? Ok({ commands }) : Err(new Error(`Nothing is a ${command.pieceType ?? 'target'} in this project yet, so ${command.assetId} has nothing to dress.`));
		}
		case 'applyTheme': {
			const ready = packThemes.find((item) => item.theme.id === command.theme);
			return Ok({ commands: ready != null ? packThemeCommands(project, ready.theme, ready.origin) : themeCommands(project, command.theme) });
		}
		case 'placeDecor': {
			const source = decorSource(items, command.source);
			if (source == null) return Err(new Error(`${command.source} isn't a Decor item of this project`));
			return Ok({ commands: addDecorCommands(project, source, command.at).commands });
		}
		case 'decorPattern':
			return decorPatternExpansion(project, result, currentRun, items, blenderObjects, command);
		default:
			return Ok({ commands: [command] });
	}
}

function placedPiece(project: TProject, result: TSimulationResult | null, command: Extract<TAgentCommand, { type: 'placePiece' }>): TResult<TPiece, Error> {
	const definition = getPieceDefinition(command.pieceType);
	if (definition == null) return Err(new Error(`There is no piece called ${command.pieceType}`));
	let piece: TPiece;
	if (command.hit != null) {
		const hit = command.hit;
		const target = result?.hits.find((item) => item.marbleId === hit.marbleId && item.hitId === hit.hitId);
		if (target?.dot == null) return Err(new Error(`Note ${hit.hitId} has no dot yet. Place the notes before it first.`));
		piece = pieceForHit(project, target, command.pieceType);
	} else if (command.position != null) {
		piece = createFreePiece(command.pieceType, { position: command.position, angle: command.angle ?? 0 }, project.track.pieces, command.path != null ? { points: command.path } : undefined);
	} else {
		return Err(new Error('placePiece needs a note or a position'));
	}
	if (command.params != null) piece.params = { ...piece.params, ...command.params };
	if (command.angle != null) piece.angle = command.angle;
	if (command.path != null && command.hit != null) piece.path = { points: command.path };
	if (command.paths != null && piece.path != null) piece.path = { ...piece.path, paths: command.paths };
	if (command.layout != null && piece.type === 'rail') {
		piece.layout = command.layout;
		piece.params = { ...piece.params, ...railLayoutInfo[command.layout].defaults, ...command.params };
	}
	if (command.name != null) piece.name = command.name;
	return Ok(piece);
}

/** A Decor Pattern made or changed by an agent, as its inspector would: the settings given, the rest kept or usual */
function decorPatternExpansion(project: TProject, result: TSimulationResult | null, currentRun: TSimulationResult | null, items: readonly TLibraryItem[], blenderObjects: readonly TBlenderObject[], command: Extract<TAgentCommand, { type: 'decorPattern' }>): TResult<{ commands: TProjectCommand[] }, Error> {
	const existing = command.groupId != null ? project.film.decorGroups.find((group) => group.id === command.groupId) : undefined;
	if (command.groupId != null && existing?.pattern == null) return Err(new Error(`There is no Decor Pattern ${command.groupId}. get_state.decor.patterns lists them.`));
	const was = existing?.pattern;
	const sourceIds = command.sources ?? was?.sources ?? readScatterChoice();
	const sources = sourceIds.flatMap((source) => decorSource(items, source) ?? []);
	if (sources.length === 0 || sources.length !== sourceIds.length) return Err(new Error(`A Decor Pattern needs Decor sources of this project, such as 'decor:star' or 'assets/<id>/asset.blend'; ${sourceIds.join(', ') || 'none'} ${sourceIds.length === 1 ? "isn't" : "aren't"} all there.`));
	const sourcesField = sources.map((item) => item.source);
	const layout = command.layout ?? was?.kind ?? 'scatter';
	let pattern: TDecorPattern;
	if (layout === 'scatter') {
		pattern = { kind: 'scatter', sources: sourcesField, density: command.density ?? (was?.kind === 'scatter' ? was.density : DEFAULT_SCATTER_DENSITY), seed: command.seed ?? (was?.kind === 'scatter' ? was.seed : 1) };
	} else {
		const line = was != null && was.kind !== 'scatter' ? was : null;
		const at = command.at ?? line?.position;
		if (at == null) return Err(new Error(`A ${layout} needs at: { x, y }, where it starts on the wall.`));
		const scale = command.scale ?? line?.scale ?? 1;
		const width = command.width ?? line?.width ?? lineWidth(sources, scale);
		const shared = { sources: sourcesField, position: { x: at.x, y: at.y }, rotation: command.rotation ?? line?.rotation ?? 0, count: command.count ?? line?.count ?? 5, width, scale };
		pattern = layout === 'row' ? { kind: 'row', ...shared } : { kind: 'zigzag', ...shared, height: command.height ?? (line?.kind === 'zigzag' ? line.height : Math.round(width * 0.6 * 10000) / 10000) };
	}
	const track = pattern.kind === 'scatter' && currentRun != null ? filmCamera(project, currentRun).track : null;
	if (pattern.kind === 'scatter' && track == null) return Err(new Error('The run is still updating, so a Scatter has no wall to fill yet. After a change to marbles, pieces, Gravity or length, send the Scatter in its own project.execute; otherwise try again in a moment.'));
	const placements = decorPatternPlacements(project, pattern, { result: currentRun ?? result, track, blenderObjects, resolve: (source) => decorSource(items, source) }, existing?.decorIds ?? []);
	if (placements == null) return Err(new Error('The run is still updating. Try again in a moment.'));
	return Ok({ commands: applyDecorPatternCommands(project, { id: existing?.id ?? createId('group') }, pattern, placements).commands });
}

/** A skin target by its ID: a Group, a marble or a piece */
function targetById(project: TProject, id: string): TSkinTarget {
	if (project.track.groups.some((group) => group.id === id)) return { kind: 'group', id };
	return project.marbles.some((marble) => marble.id === id) ? { kind: 'marble', id } : { kind: 'piece', id };
}

/** The element a target wears: a piece's, a marble's, or the kind most of a Group's pieces are; null when it isn't there */
function targetElement(project: TProject, target: TSkinTarget): TSkinElement | null {
	if (target.kind === 'marble') return project.marbles.some((marble) => marble.id === target.id) ? 'marble' : null;
	if (target.kind === 'piece') {
		const piece = project.track.pieces.find((item) => item.id === target.id);
		return piece != null ? skinElement(piece.type) : null;
	}
	const group = project.track.groups.find((item) => item.id === target.id);
	if (group == null) return null;
	return skinElement(commonPieceType(project.track.pieces.filter((piece) => group.pieceIds.includes(piece.id))) ?? 'platform');
}

function withoutFit(skin: TSkin): TSkin {
	const { fit: _fit, ...rest } = skin;
	return rest;
}

/** Why a Decor can't follow what it names: a piece or marble that isn't there */
function followsProblem(project: TProject, follows: TDecor['follows'] | null | undefined): string | null {
	if (follows == null || follows.kind === 'camera') return null;
	const list = follows.kind === 'piece' ? project.track.pieces : project.marbles;
	return list.some((item) => item.id === follows.id) ? null : `There is no ${follows.kind} ${follows.id} to follow. ${NOTHING_THERE}`;
}

/** `addDecor`: the item as given, with what it leaves out as placeDecor makes it, replacing the one with its ID in place */
function addDecorExpansion(project: TProject, items: readonly TLibraryItem[], command: Extract<TAgentCommand, { type: 'addDecor' }>): TResult<{ commands: TProjectCommand[] }, Error> {
	const given = command.decor;
	const isText = given.source === TEXT_DECOR_SOURCE;
	if (isText && given.text == null) return Err(new Error(`A Text needs its letters: text: { body: 'Hello', font: 'Bfont Regular', size: 0.04 }. run_command('film.addText', { text }) makes one with the usual size.`));
	const source: TDecorSource | null = isText ? { source: TEXT_DECOR_SOURCE, label: given.text?.body ?? 'Text' } : decorSource(items, given.source);
	if (source == null) return Err(new Error(`${given.source} isn't a Decor item of this project. A source is a built-in id such as 'decor:star', 'assets/<id>/asset.blend' for one add_asset added, or 'text' with text: { body, font, size }.`));
	const existing = given.id != null ? project.film.decor.find((item) => item.id === given.id) : undefined;
	const made = newDecor(source, given.position, project.film.decor.filter((item) => item !== existing).map((item) => item.name));
	const decor = { ...made, ...(existing != null ? { name: existing.name } : {}), ...given, id: given.id ?? made.id } as TDecor;
	const list = existing != null ? project.film.decor.map((item) => (item === existing ? decor : item)) : [...project.film.decor, decor];
	return Ok({ commands: setDecorList(list) });
}

function decorSource(items: readonly TLibraryItem[], source: string): ReturnType<typeof builtInSource> | null {
	if (decorItem(source) != null) return builtInSource(source);
	const id = /^assets\/(.+)\/asset\.blend$/.exec(source)?.[1] ?? source;
	const item = items.find((candidate) => candidate.id === id);
	return item?.manifest != null ? assetDecorSource(item.id, item.manifest.label, item.manifest.fittedParams) : null;
}

function summaryOf(input: readonly TAgentCommand[]): string | null {
	const [first] = input;
	if (first == null) return null;
	const isSame = input.every((command) => command.type === first.type);
	if (!isSame) return null;
	const count = input.length > 1 ? ` (${input.length})` : '';
	switch (first.type) {
		case 'flattenPattern':
			return 'Flatten Pattern';
		case 'placePiece':
			return `Place ${getPieceDefinition(first.pieceType)?.label ?? 'Piece'}${count}`;
		case 'applySkin':
			return `Apply Skin${count}`;
		case 'applyTheme':
			return 'Change Theme';
		case 'placeDecor':
			return `Place Decor${count}`;
		case 'decorPattern':
			return first.groupId != null ? 'Change Pattern' : 'Make Pattern';
		case 'addDecor':
			return `Add Decor${count}`;
		case 'updateDecor':
			return `Change Decor${count}`;
		case 'removeDecor':
			return 'Delete Decor';
		default:
			return null;
	}
}
