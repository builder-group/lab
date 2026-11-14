import { isTauri } from '@tauri-apps/api/core';
import { Err, Ok, type TResult } from 'tuple-result';
import { z } from 'zod';
import { host, songFileKind, specta } from '@/environment';
import { addScreenTextCommands, addTextDecorCommands, CLIP_MAX_FRAMES, frameHeightOnWall, notOwnRefusal, previewPointToWall, screenTextContext } from '@/modules/film';
import type { TReadyPackTheme } from './project-commands';
import { BUILT_IN_THEMES, bundledPackOf, isBundledPack, packOrigin, packOriginOf, filmFileName, addShotCommands, checkFilmRange, exportTimeLeft, formatEstimate, rangeFileName, toItemId, songDisplayName, type TExportEstimate, type TPack } from '@/modules/scene';
import { BUILD_STEP, framingProblemAt, PATTERN_KINDS, PATTERNS, patternSpan, reasonWords, type TProposal } from '@/modules/building';
import { packsOnThisMac, library } from '@/modules/library';
// Outside the library's index: its Markdown imports only load in Vite, and scripts run through tsx read the library
import { packNotes, type TPackNotes } from '@/modules/library/pack-notes';
import { canSplitSong, hasParts, namedPart, partCountWords, partNoteKeys, partNotesTakenBy, splitFailureWords, takenCount, type TMidiFile } from '@/modules/music';
import { createProject, formatTime, isPatternGroup, SCREEN_TEXT_STYLES, STime, CAMERA_KEY, parseHitKey, parseSongKey, shownSongs, tieOf, WALL_KEY, toDecorKey, toShotKey, type TSong } from '@/modules/project';
import type { StudioCx, TAgentStepNotice, TCommand, TCommandId } from '@/modules/studio';
import { editPresenceLabel } from './agent-presence';
import { decorItemsState, hitReport, piecesState, projectState, resolveSelection } from './mcp-state';
import { builtInSkins, expandCommands, screenTextOverlapNotes, type TAgentCommand } from './project-commands';

// What each MCP tool does in the app. Edits go through the same `execute` a person's do, inside one named Undo step.

export interface TToolReply {
	content: ({ type: 'text'; text: string } | { type: 'imagePath'; path: string })[];
	isError: boolean;
	/** The project whose `agent/runs/` logs this call */
	packagePath: string | null;
}

const WAIT_FOR_PERSON_MS = 2000;
const PERMISSION_WAIT_MS = 5000;
const SETTLE_MS = 300;
const SETTLE_LIMIT_MS = 8000;
const EXPORT_WAIT_MS = 15_000;
const DRAFT_WIDTH = 540;
const BLENDER_WIDTH = 1280;
const PROJECT_EXECUTE = 'project.execute';
const BUILD_PROPOSE = 'build.propose';
const BUILD_ACCEPT = 'build.accept';
const EDIT_SELECT = 'edit.select';
const REMOVE_PACK = 'film.removePack';
const NEW_PACK = 'film.newPack';
const ADD_TO_PACK = 'film.addToPack';
const REMOVE_FROM_PACK = 'film.removeFromPack';
const PLAY_RANGE = 'play.range';
const SET_REFERENCES = 'agent.setReferences';
const IMPORT_SONG = 'file.importMidi';
const SPLIT_PARTS = 'song.splitParts';
const EXPORT_FILM = 'file.export';
const EXPORT_STATUS = 'export.status';
const BUILD_STATUS = 'build.status';
const RUN_SCRIPT = 'blender.runScript';
/** How long a build call waits for its build: under the 5 minutes after which the MCP host gives up on a call */
const BUILD_WAIT_MS = 240_000;
const NO_PROJECT = 'No project is open. Run file.importMidi with args.path, or file.new or file.open.';

/** Commands that ask a person through a panel, with what they need instead */
const PANEL_COMMANDS: Partial<Record<TCommandId, string>> = {
	'file.open': 'args.path, the .marble package to open',
	'file.saveAs': 'args.path, where to save',
	'file.importMidi': "args.path, the absolute path of a MIDI file or a recording (a video's sound counts), and for a MIDI file args.parts if wanted, the parts that each get a marble such as ['Melody', 'Bass']; it makes a project when none is open, and with args.newProject: true when one is, else it adds the song beside the project's songs. A recording comes in whole; song.splitParts then finds its parts",
	'file.replaceSong': 'removeSong, then file.importMidi with args.path',
	'song.splitParts': "args.songId, a recording's, or the selected or only song. It answers once the split is done, about 15 s a minute of song",
	'song.removeParts': 'args.songId, or the selected or only song',
	'song.giveMarble': "args.part, such as 'Bass', and args.songId, or the selected or only song; args.from and args.to in seconds for a stretch of it. A new marble plays the part's notes, or args.marbleId's marble does; a part's note belongs to one marble at most, so it moves off the marble that played it, and a note too close to the marble's notes stays. args.marbleId null frees the notes. The part keeps its notes",
	'file.export': 'args.quality, draft or final; args.from and args.to in seconds for a stretch of the film; args.path, an absolute .mp4 path, if wanted. It answers within seconds with the estimate; export.status then says how far it is',
	'film.importPack': 'args.path, a .marblepack folder',
	'film.addText': "args.text, and if wanted place ('wall', the default, or 'screen'), color, in and out; on the wall at and size, on the screen style (caption, songName, endCard) and plate",
	'camera.addShot': 'args.time (seconds, { markerId, offset } or { hitId, offset }), distance and hold if wanted',
	'marble.speed': 'args.value, Gravity from 0.05 to 2',
	'film.theme': "project.execute with { type: 'applyTheme', theme }",
	'film.format': "project.execute with { type: 'updateProject', patch: { format } }",
	'decor.scatter': "project.execute with { type: 'placeDecor', source, at }, or the person, whose panel this opens",
	'decor.add': "project.execute with { type: 'placeDecor', source, at }, or the person, whose panel this opens"
};

/**
 * Rows for the person, with why: the Agent menu's change or copy how agents reach the app, and an agent could cut itself
 * off with one. Next is the bar's accept; an agent asks `build.propose` for the same answer and lands it with `build.accept`
 */
const PERSON_COMMANDS: Partial<Record<TCommandId, string>> = {
	'help.connectClaude': 'is for the person, in the Agent menu.',
	'help.connectCodex': 'is for the person, in the Agent menu.',
	'help.copyMcpCommand': 'is for the person, in the Agent menu.',
	'help.enableMcp': 'is for the person, in the Agent menu: an agent never switches its own connection off.',
	'build.next': "is the person's bar. Use build.propose without a kind for what Next would place, then build.accept."
};

/** Commands an agent can start while nothing else may run */
const WHILE_BUSY = new Set<string>(['build.stop']);

const SPath = z.string().regex(/^\//, 'Use an absolute path');

/** What `get_state` takes: `only` names the sections to answer with, and the rest pages the notes and pieces (`TStateRange`) */
const SGetState = z.strictObject({
	only: z.array(z.string()).min(1).optional(),
	marbleId: z.string().optional(),
	from: z.number().optional(),
	to: z.number().optional(),
	offset: z.number().int().min(0).optional(),
	limit: z.number().int().positive().optional()
});

/** Every section `get_state({ only })` answers with; `pieces` and `decorItems` come only when named */
const STATE_SECTIONS = ['project', 'song', 'markers', 'marbles', 'hits', 'isCurrent', 'problems', 'tips', 'building', 'lastBuild', 'selection', 'playhead', 'isPlaying', 'workspace', 'gravity', 'patterns', 'layers', 'pieces', 'decorItems', 'camera', 'wall', 'lights', 'theme', 'skins', 'image', 'themes', 'packs', 'decor', 'quality', 'agentFolder', 'agentFolderNote', 'references', 'agentScript'];

/** Names `only` takes for several sections at once */
const STATE_GROUPS: Record<string, string[]> = {
	problems: ['hits', 'isCurrent', 'problems', 'tips'],
	build: ['building', 'lastBuild'],
	songs: ['song'],
	film: ['theme', 'skins', 'wall', 'lights', 'image', 'camera', 'decor', 'quality']
};

/** What `preview_clip` takes: a stretch of the film in seconds and, if wanted, frames per second */
const SPreviewClip = z.strictObject({ from: z.number().min(0), to: z.number(), fps: z.number().positive().max(30).optional() });

const SRunCommand = z.object({ id: z.string().min(1), args: z.record(z.string(), z.unknown()).optional() });

export async function runTool(cx: StudioCx, tool: string, args: unknown): Promise<TToolReply> {
	try {
		const handler = TOOLS[tool];
		if (handler == null) return fail(cx, `There is no tool called ${tool}`);
		return await handler(cx, args);
	} catch (error) {
		return fail(cx, error instanceof z.ZodError ? `Those arguments don't fit: ${error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`).join('; ')}` : `That didn't work: ${(error as Error).message}`);
	}
}

const TOOLS: Record<string, (cx: StudioCx, args: unknown) => Promise<TToolReply>> = {
	get_state: async (cx, args) => {
		const { only, ...range } = SGetState.parse(args ?? {});
		const project = cx.project;
		if (project == null) return text(cx, { project: null, note: NO_PROJECT });
		if (range.marbleId != null && !project.marbles.some((marble) => marble.id === range.marbleId)) return fail(cx, `There is no marble ${range.marbleId}. Marbles: ${project.marbles.map((marble) => `${marble.name} (${marble.id})`).join(', ')}.`);
		const references = cx.$references.get();
		const result = cx.simulation.$result.get();
		const agentScript = cx.film.$agentScript.get();
		const state = projectState(project, result, {
				path: cx.$path.get(),
				workspace: cx.$workspace.get(),
				selection: resolveSelection(project, cx.simulation.$result.get(), cx.$selection.get()),
				building: cx.assist.$building.get(),
				lastBuild: cx.assist.$lastBuild.get(),
				problems: cx.simulation.$problems.get(),
				playhead: cx.$playhead.get(),
				isPlaying: cx.$playing.get(),
				...(await agentFolder(cx)),
				themes: themesState().flatMap((pack) => pack.themes.map((theme) => ({ ...theme, pack: pack.pack }))),
				packs: packsOnThisMac.get().map((pack) => pack.name),
				references: { images: references.images.length, text: references.text }
			}, range);
		// The last run of agent/scene.py, from the sync that ran it
		if (agentScript != null) state['agentScript'] = agentScript;
		if (only == null) return text(cx, state);
		const unknown = only.filter((name) => !STATE_SECTIONS.includes(name) && STATE_GROUPS[name] == null);
		if (unknown.length > 0) return fail(cx, `get_state has no ${unknown.join(', ')}. only takes ${[...Object.keys(STATE_GROUPS), ...STATE_SECTIONS.filter((name) => STATE_GROUPS[name] == null)].join(', ')}.`);
		// Sections only `only` gives, worked out only when asked
		const extra: Record<string, () => unknown> = { pieces: () => piecesState(project, result, range), decorItems: () => decorItemsState(project) };
		const keys = [...new Set(only.flatMap((name) => STATE_GROUPS[name] ?? [name]))];
		// A section with nothing to say, such as lastBuild before any build, answers null
		return text(cx, Object.fromEntries(keys.map((key) => [key, extra[key]?.() ?? state[key] ?? null])));
	},

	list_commands: async (cx, args) => {
		const { filter } = z.object({ filter: z.string().optional() }).parse(args);
		const words = (filter ?? '').toLowerCase().split(/\s+/).filter(Boolean);
		const listed = cx.commands.all
			.filter((command) => PERSON_COMMANDS[command.id] == null)
			.filter((command) => words.every((word) => `${command.id} ${command.title} ${command.keywords ?? ''}`.toLowerCase().includes(word)))
			.map((command) => ({
				id: command.id,
				title: command.title,
				section: command.section,
				// Import Song with a path makes the project it needs
				canRun: command.id === IMPORT_SONG || canRun(cx, command),
				...(!canRun(cx, command) && command.id !== IMPORT_SONG && command.whyDisabled != null ? { why: command.whyDisabled } : {}),
				...(command.isChecked != null ? { isOn: command.isChecked(cx) === true } : {}),
				...(PANEL_COMMANDS[command.id] != null ? { needs: PANEL_COMMANDS[command.id] } : {})
			}));
		const libraryItems = cx.library.$projectItems.get().flatMap((item) => (item.manifest?.role === 'skin' ? [{ id: item.id, label: item.manifest.label, fits: item.manifest.pieceType ?? 'any piece' }] : []));
		// The agents' own commands say whether they can run, and why not, like the palette's
		const project = cx.project;
		const withoutProject = project == null ? NO_PROJECT : null;
		const withoutNotes = project?.marbles.some((marble) => marble.hits.length > 0) === true ? null : 'There are no notes yet. Run file.importMidi with args.path.';
		const withoutPack = packsOnThisMac.get().some((pack) => !isBundledPack(pack.id)) ? null : 'No Pack is imported; the ones MidiMarble comes with are always there.';
		const withoutOwnPack = packsOnThisMac.get().some((pack) => pack.isOwn === true) ? null : `No Pack was made on this Mac. ${NEW_PACK} makes one.`;
		const withoutPackage = cx.$path.get() == null ? 'The project has no package yet. Run file.save with args.path.' : null;
		const agentCommand = (id: string, title: string, why: string | null): { id: string; title: string; canRun: boolean; why?: string } => ({ id, title, canRun: why == null, ...(why != null ? { why } : {}) });
		return text(cx, {
			commands: [
				...[
					agentCommand(PROJECT_EXECUTE, 'Project commands with parameters: see the building-a-track guide', withoutProject),
					agentCommand(BUILD_PROPOSE, "What would be placed for a note or notes, changing nothing: args.marbleId, args.hitIds, args.kind. Without a kind it's Next, Build Entire Track's step there", withoutProject ?? withoutNotes),
					agentCommand(BUILD_ACCEPT, 'Lands a proposal exactly as proposed, as one Undo step: args.proposalId', withoutProject ?? withoutNotes),
					agentCommand(BUILD_STATUS, 'How Build Entire Track is going, small and at once, even while build.track waits: running, done of total notes and at, the time of the note it works on; once it ends, lastBuild and the hit summary', withoutProject),
					agentCommand(EXPORT_STATUS, "How the film export is going, small and at once, the person's or an agent's: running, phase, frame of frames, secondsPerFrame, elapsedSeconds, leftSeconds and the estimate it started with; once it ends, the film's path and its secondsPerFrame, or the error", withoutProject),
					agentCommand(EDIT_SELECT, 'Select by keys: args.select, such as hit keys, piece IDs, wall or light:key', withoutProject),
					agentCommand(NEW_PACK, "New Pack: a Pack of the person's own on this Mac, args.name, with this film's look as a theme of that name, the film's own worn skins and placed Decor, and args.notes as its AGENTS.md (else a start from what the film wears)", withoutProject ?? withoutPackage),
					agentCommand(ADD_TO_PACK, "Add to a Pack made on this Mac: args.pack, its name, and args.theme, a name for this film's look as a new theme, and/or args.items, project item IDs (skins and Decor)", withoutProject ?? withoutPackage ?? withoutOwnPack),
					agentCommand(REMOVE_FROM_PACK, 'Remove from a Pack made on this Mac: args.pack, its name, and args.id, a theme ID or item ID from list_commands.themes or get_state', withoutOwnPack),
					agentCommand(REMOVE_PACK, 'Remove an imported Pack, or one made on this Mac after the person confirms, from this Mac: args.name. Projects keep what they use from it', withoutPack),
					agentCommand(PLAY_RANGE, 'Play for the person watching from args.from to args.to, in seconds; answers at once', withoutProject),
					agentCommand(RUN_SCRIPT, "Syncs the film and runs agent/scene.py in Blender now: ok and objects, or the error with file, line and traceback, what it changed of MidiMarble's (put back) or the expressions that need Python; a failed run keeps the last good result. get_state's agentScript holds the last run, after every sync", withoutProject ?? withoutPackage),
					agentCommand(SET_REFERENCES, "Store the film's look references: args.paths, absolute image paths, and args.text, replacing earlier ones in agent/references", withoutProject ?? withoutPackage)
				].filter((command) => words.every((word) => `${command.id} ${command.title}`.toLowerCase().includes(word))),
				...listed
			],
			// What applySkin and a theme's parts take: built-in skins by part with the Pack each comes from, and the project's own
			skins: { builtIn: builtInSkins(), library: libraryItems },
			// Every Pack on this Mac with its themes for applyTheme and its AGENTS.md: the look's mood, palette, which skin on what and what to avoid
			themes: themesState()
		});
	},

	run_command: async (cx, args) => {
		const { id, args: commandArgs = {} } = SRunCommand.parse(args);
		// These leave the project as it is, so they don't wait for the person
		if (id === PLAY_RANGE) return runPlayRange(cx, commandArgs);
		if (id === SET_REFERENCES) return runSetReferences(cx, commandArgs);
		if (id === EXPORT_FILM) return runExport(cx, commandArgs);
		if (id === BUILD_STATUS) return cx.project == null ? noProject(cx) : text(cx, buildStatus(cx));
		if (id === EXPORT_STATUS) return cx.project == null ? noProject(cx) : text(cx, exportStatus(cx));
		if (id === RUN_SCRIPT) return runAgentScript(cx);
		const busy = WHILE_BUSY.has(id) ? null : await waitUntilFree(cx);
		if (busy != null) return fail(cx, busy);
		// An agent stops its own build; one a person started is theirs, as Stop on the pill leaves it
		if (id === 'build.stop' && cx.assist.isBuilding && !cx.isInAgentStep) return fail(cx, "The person's own Build Entire Track is running, and it's theirs to stop. build.status shows how far it is.");
		if (id === PROJECT_EXECUTE) return runProjectCommands(cx, commandArgs);
		if (id === BUILD_PROPOSE) return runPropose(cx, commandArgs);
		if (id === BUILD_ACCEPT) return runAccept(cx, commandArgs);
		const badKeys = unknownSelection(cx, commandArgs);
		if (badKeys != null) return fail(cx, badKeys);
		if (id === EDIT_SELECT) {
			if (!Array.isArray(commandArgs['select'])) return fail(cx, `${EDIT_SELECT} needs args.select, a list of keys`);
			applySelection(cx, commandArgs);
			return text(cx, { selection: cx.$selection.get(), changed: false });
		}
		if (id === REMOVE_PACK) return removePack(cx, commandArgs);
		if (id === NEW_PACK || id === ADD_TO_PACK || id === REMOVE_FROM_PACK) return runPackEdit(cx, id, commandArgs);
		if (id === IMPORT_SONG) return runImportSong(cx, commandArgs);
		const command = cx.commands.all.find((item) => item.id === id);
		if (command == null) {
			// "undo" for edit.undo: the last part of an id, or a title, said alone
			const meant = cx.commands.all.filter((item) => item.id.split('.').pop()?.toLowerCase() === id.toLowerCase() || item.title.toLowerCase() === id.toLowerCase()).map((item) => item.id);
			return fail(cx, `There is no command called ${id}.${meant.length > 0 ? ` Did you mean ${meant.join(' or ')}?` : ''} Use list_commands to find one.`);
		}
		const forPerson = PERSON_COMMANDS[command.id];
		if (forPerson != null) return fail(cx, `${command.title} ${forPerson}`);
		const special = ARGUMENT_COMMANDS[command.id];
		if (special == null && PANEL_COMMANDS[command.id] != null) return fail(cx, `${command.title} asks a person through a panel. Use ${PANEL_COMMANDS[command.id] ?? ''}.`);
		const from = command.id === 'build.track' ? buildFrom(cx, commandArgs) : null;
		if (typeof from === 'string') return fail(cx, from);
		if (command.id === 'build.track' && commandArgs['gapPiece'] != null && gapPreference(commandArgs) == null) return fail(cx, `gapPiece is rail, switchback or chain, not ${String(commandArgs['gapPiece'])}.`);
		// Filled while the step runs; editStep reads its notices once the work is done
		const said: string[] = [];
		if (command.id === 'build.track' || command.id === 'build.rebuildFrom') {
			if (command.id === 'build.track' && from == null && !canRun(cx, command)) return fail(cx, buildRefusal(cx));
			return runBuild(cx, command.title, commandArgs['wait'] !== false, said, async () => {
				applySelection(cx, commandArgs);
				if (special != null) said.push(...(await runWithArgs(command, special, cx, commandArgs)));
				else await startBuild(cx, command, from ?? undefined, gapPreference(commandArgs));
			});
		}
		// What Undo and Redo take back, named beforehand since the step is gone afterward
		const undoName = command.id === 'edit.undo' ? (cx.undoLabel ?? 'a step of your own') : command.id === 'edit.redo' ? (cx.redoLabel ?? 'a step of your own') : null;
		const history = cx.$history.get();
		const canStep = command.id === 'edit.undo' ? (history?.past.length ?? 0) > 0 : command.id === 'edit.redo' ? (history?.future.length ?? 0) > 0 : false;
		return editStep(
			cx,
			command.title,
			async () => {
				applySelection(cx, commandArgs);
				if (special != null) {
					said.push(...(await runWithArgs(command, special, cx, commandArgs)));
					return;
				}
				return invoke(cx, command);
			},
			undoName != null ? (canStep ? { [command.id === 'edit.undo' ? 'undid' : 'redid']: undoName } : { notices: [`Nothing to ${command.id === 'edit.undo' ? 'undo' : 'redo'}.`] }) : { notices: said },
			command.id === 'file.save' || command.id === 'file.saveAs' ? () => ({ saved: cx.$path.get(), title: cx.project?.title ?? null }) : undefined
		);
	},

	preview_frame: async (cx, args) => {
		const { time, quality } = z.object({ time: z.number().min(0), quality: z.enum(['draft', 'blender']).optional() }).parse(args);
		if (cx.project == null) return noProject(cx);
		await settled(cx);
		const [isFrameOk, frameErr, frame] = await cx.film.renderStill(time, quality === 'blender' ? BLENDER_WIDTH : DRAFT_WIDTH);
		if (!isFrameOk) return fail(cx, frameErr.message);
		const framing = framingProblemAt(cx.simulation.$problems.get(), time);
		const words = `${frame.width} × ${frame.height} at ${time} s, ${Math.round(frame.renderMs)} ms${framing != null ? `. ${framing.title} here: this frame may not show it` : ''}`;
		return { content: [{ type: 'imagePath', path: frame.path }, { type: 'text', text: words }], isError: false, packagePath: cx.$path.get() };
	},

	preview_clip: async (cx, args) => {
		const { from, to, fps } = SPreviewClip.parse(args);
		if (cx.project == null) return noProject(cx);
		await settled(cx);
		const [isRangeOk, rangeErr, range] = checkFilmRange({ from, to }, cx.filmExport.filmDuration());
		if (!isRangeOk) return fail(cx, rangeErr.message);
		const started = Date.now();
		const [isClipOk, clipErr, clip] = await cx.film.renderClip(range ?? { from, to: cx.filmExport.filmDuration() }, fps);
		if (!isClipOk) return fail(cx, clipErr.message);
		const notes = [
			...(clip.isLowered ? [`fps lowered to ${round2(clip.fps)} so the ${clip.times.length} frames fit one sheet of ${CLIP_MAX_FRAMES} at most; a shorter range shows more of them.`] : []),
			...(clip.missing > 0 ? [`${clip.missing} frames hadn't rendered in time and are left out; preview_clip again shows them once they have.`] : []),
			...(clip.moviePath == null ? [clip.movieError != null ? `No movie: ${clip.movieError}` : 'No movie: FFmpeg isn\'t installed on this Mac, so the contact sheet stands alone.'] : [])
		];
		const words = { frames: clip.times.length, fps: round2(clip.fps), from: round2(clip.times[0] ?? from), to: round2(clip.times.at(-1) ?? to), sheet: clip.sheetPath, movie: clip.moviePath, ms: Date.now() - started, ...(notes.length > 0 ? { notes } : {}) };
		return { content: [{ type: 'imagePath', path: clip.sheetPath }, { type: 'text', text: JSON.stringify(words) }], isError: false, packagePath: cx.$path.get() };
	},

	add_asset: async (cx, args) => {
		const given = z.object({ path: SPath, role: z.enum(['skin', 'decor', 'decoration']).optional(), name: z.string().regex(/\S/).optional(), pieceType: z.string().optional(), pack: z.string().regex(/\S/).optional() }).parse(args);
		const { path, pack } = given;
		const packagePath = cx.$path.get();
		if (packagePath == null) return noProject(cx);
		const isBlendFile = path.toLowerCase().endsWith('.blend');
		const folder = isBlendFile ? path.slice(0, path.lastIndexOf('/')) : path;
		const manifestUrl = host.pickedFileUrl({ name: 'manifest.json', path: `${folder}/manifest.json` });
		const [isReadOk, , bytes] = manifestUrl != null ? await host.readFile(manifestUrl) : ([false, null, null] as const);
		const written = isReadOk ? parseObject(new TextDecoder().decode(bytes)) : {};
		// What isn't given comes from the manifest
		const name = given.name ?? (typeof written['label'] === 'string' ? written['label'] : null);
		const writtenRole = written['role'] === 'skin' || written['role'] === 'decoration' ? written['role'] : null;
		const role = given.role === 'decor' ? 'decoration' : (given.role ?? writtenRole);
		const pieceType = given.pieceType ?? (typeof written['pieceType'] === 'string' ? written['pieceType'] : undefined);
		if (name == null) return fail(cx, 'add_asset needs a name, or a manifest.json beside the file with a label.');
		if (role == null) return fail(cx, "add_asset needs a role, skin or decor, or a manifest.json beside the file with a role.");
		if (role === 'skin' && pieceType == null) return fail(cx, 'A skin needs a pieceType, the piece it fits, such as platform or marble.');
		const manifest = { $schema: 'marble-asset@1', id: toItemId(name), ...written, label: name, role, ...(pieceType != null ? { pieceType } : {}) };
		const [isAddedOk, addedErr, item] = await library.addAsset(packagePath, path, JSON.stringify(manifest), pack != null ? { packId: toItemId(pack), packName: pack, version: '1.0' } : undefined);
		if (!isAddedOk) return fail(cx, addedErr.message);
		await cx.library.refresh();
		cx.notify(`Agent: ${name} added to the project`);
		return text(cx, { id: item.id, how: role === 'skin' ? `project.execute with { type: 'applySkin', assetId: '${item.id}', pieceType: '${pieceType ?? ''}' }` : `project.execute with { type: 'placeDecor', source: 'assets/${item.id}/asset.blend', at: { x, y } } or in a decorPattern's sources` });
	}
};

/**
 * `file.importMidi` with `args.path`: a song file as a Song of the project, as the import sheet does for a person. A MIDI
 * file gets one marble for the melody and the rest as Backing, as the sheet opens, or a marble for each part `args.parts`
 * names, as checking them on the sheet does. The reply lists the file's parts and what each became
 */
async function runImportSong(cx: StudioCx, args: Record<string, unknown>): Promise<TToolReply> {
	if (args['split'] != null) return fail(cx, `file.importMidi has no args.split: import the recording, then run ${SPLIT_PARTS}.`);
	const parsed = z.object({ path: SPath, parts: z.array(z.string().regex(/\S/)).min(1).optional(), newProject: z.boolean().optional() }).safeParse(args);
	if (!parsed.success) return fail(cx, `Import Song needs ${PANEL_COMMANDS[IMPORT_SONG] ?? 'args.path'}.`);
	const { path, parts, newProject } = parsed.data;
	const name = path.split('/').pop() ?? path;
	const kind = songFileKind(name);
	if (kind == null) return fail(cx, `${name} isn't a song. Use a MIDI file or a recording.`);
	if (parts != null && kind !== 'midi') return fail(cx, `${name} is a recording, which comes in whole: args.parts is for a MIDI file. Import it, then run ${SPLIT_PARTS} to find its parts.`);
	const open = cx.project;
	// An unsaved project would ask the person whether to keep it, and an agent's call can't wait on them
	if (newProject === true && open != null && cx.hasUnsavedChanges()) return fail(cx, `${open.title} has unsaved changes, so a new project can't open over it. file.save with args.path keeps them, or file.close with args.discard: true drops them; then import again.`);
	const isNew = open == null || newProject === true;
	if (isNew && !(await cx.openTemporary(createProject({ title: name.replace(/\.[^.]+$/, '') })))) return fail(cx, "A new project couldn't be made for the song.");
	// Beside other songs, the reply says so, since a project of its own may have been meant
	const beside = !isNew && shownSongs(open).length > 0 ? `${name} is a song of ${open.title} beside its other songs. For a project of its own, import with args.newProject: true.` : null;
	// The import stops without a word at either of these, so the reply says it
	if (cx.$path.get() == null) return fail(cx, `${name} wasn't imported: the project has no package to copy it into. Run file.save with args.path first.`);
	if (host.pickedFileUrl({ name, path }) == null) return fail(cx, `${name} wasn't imported: MidiMarble can't read ${path}. Outside the desktop app it reads only a file the person picked.`);
	const revision = cx.project?.revision;
	// A file in a protected folder can wait on a macOS dialog, and nothing else says so
	const stalled = setTimeout(() => cx.notify(`Still reading ${name}. macOS may be asking for permission; check for a dialog.`), PERMISSION_WAIT_MS);
	let imported: { tracks: TMidiFile['tracks']; trackIds: string[] } | null = null;
	const reply = await editStep(
		cx,
		'Import Song',
		async () => {
			try {
				await cx.importSongFile({ name, path });
			} finally {
				clearTimeout(stalled);
			}
			const pending = cx.sources.$midiImport.get();
			if (pending == null) return;
			if (parts != null) {
				const [isPartsOk, partsErr, trackIds] = partTrackIds(pending.midi, parts);
				if (!isPartsOk) {
					cx.sources.cancelMidiImport();
					throw partsErr;
				}
				cx.sources.chooseMidiTracks(trackIds);
			}
			// Without parts the sheet's choices stay at what it opens with, as a person's do
			const chosen = cx.sources.$midiImport.get() ?? pending;
			imported = { tracks: chosen.midi.tracks, trackIds: chosen.trackIds };
			await cx.sources.confirmMidiImport();
		},
		{ notices: beside != null ? [beside] : [] },
		() => ({ ...(isNew ? { newProject: cx.project?.title ?? null } : {}), ...(imported != null ? partsReply(imported.tracks, imported.trackIds) : kind === 'audio' ? { note: `The recording plays as the song. ${SPLIT_PARTS} finds its parts and the notes each plays.` } : {}) })
	);
	if (reply.isError || cx.project?.revision !== revision) return reply;
	return fail(cx, `${name} wasn't imported and the project is as it was: it brought in no song. Check that ${path} is a MIDI file with notes or a recording.`);
}

/** The tracks of a MIDI file that `parts` names, by name or id, or why one isn't there with the parts there are */
function partTrackIds(midi: TMidiFile, parts: readonly string[]): TResult<string[], Error> {
	const named = (part: string): TMidiFile['tracks'] => midi.tracks.filter((track) => track.id === part || track.name.toLowerCase() === part.trim().toLowerCase());
	const missing = parts.find((part) => named(part).length === 0);
	if (missing != null) return Err(new Error(`${midi.name} has no part called ${missing}. Its parts are ${midi.tracks.map((track) => `${track.name} (${track.notes.length} notes${track.isDrums ? ', drums' : ''})`).join(', ')}.`));
	return Ok([...new Set(parts.flatMap((part) => named(part).map((track) => track.id)))]);
}

/** The song `args.songId` names, else the selected or only one, as a person's song commands take it */
function songOfArgs(cx: StudioCx, args: Record<string, unknown>): TSong {
	const project = cx.project;
	if (project == null) throw new Error(NO_PROJECT);
	const { songId } = z.object({ songId: z.string().optional() }).parse(args);
	const songs = shownSongs(project);
	if (songId != null) {
		const named = project.songs.find((song) => song.id === songId);
		if (named == null) throw new Error(`There is no song ${songId}. get_state.song.songs lists them: ${songs.map((song) => `${song.id} (${song.name})`).join(', ')}.`);
		return named;
	}
	const selected = cx.$selection.get().flatMap((key) => parseSongKey(key) ?? []);
	const song = songs.find((item) => selected.includes(item.id)) ?? (songs.length === 1 ? songs[0] : undefined);
	if (song == null) throw new Error(songs.length === 0 ? 'The project has no song. Run file.importMidi with args.path.' : `Name the song with args.songId: ${songs.map((item) => `${item.id} (${item.name})`).join(', ')}.`);
	return song;
}

/** A split song's parts with their notes, for agents' replies */
function partsWords(cx: StudioCx, songId: string): string {
	const project = cx.project;
	const song = project?.songs.find((item) => item.id === songId);
	if (project == null || song == null || !hasParts(song)) return '';
	const counts = song.parts.map((part) => `${part.name} (${partCountWords(part, part.notes.length)}, ${takenCount(partNotesTakenBy(project, song, part))} played by marbles)`);
	return `${song.name}'s parts: ${counts.join(', ')}. A part's notes are suggestions that stay on the part, read-only, each played by one marble at most; song.giveMarble with args.part moves them to a new marble, or with args.marbleId to that one, and args.marbleId null frees them. The recording plays the music, so part notes never sound on their own.`;
}

/** What each part of an imported MIDI file became, and how to give a Backing part a marble of its own */
function partsReply(tracks: TMidiFile['tracks'], trackIds: readonly string[]): Record<string, unknown> {
	const became = (track: TMidiFile['tracks'][number]): 'marble' | 'backing' | 'left out' => (trackIds.includes(track.id) ? 'marble' : track.isDrums ? 'left out' : 'backing');
	const backing = tracks.filter((track) => became(track) === 'backing' && track.notes.length > 0);
	const asMarbles = [...tracks.filter((track) => trackIds.includes(track.id)), ...backing].map((track) => `'${track.name}'`).join(', ');
	return {
		parts: tracks.map((track) => ({ name: track.name, notes: track.notes.length, as: became(track) })),
		...(backing.length > 0 ? { partsNote: `${backing.map((track) => track.name).join(' and ')} ${backing.length === 1 ? 'plays' : 'play'} as Backing. For a marble each: edit.undo, then file.importMidi with args.parts: [${asMarbles}].` } : {})
	};
}

/** `agent.setReferences`: the images and words for the film's look, copied into `agent/references` */
async function runSetReferences(cx: StudioCx, args: Record<string, unknown>): Promise<TToolReply> {
	const { paths, text: words } = z.object({ paths: z.array(SPath), text: z.string() }).parse(args);
	const project = cx.project;
	const packagePath = cx.$path.get();
	if (project == null || packagePath == null) return noProject(cx);
	const result = await specta.commands.agentReferencesSet(packagePath, project.title, paths, words);
	if (result.status === 'error') return fail(cx, result.error);
	cx.$references.set(result.data);
	cx.notify(`Agent: References set, ${result.data.images.length} ${result.data.images.length === 1 ? 'image' : 'images'}`);
	return text(cx, { folder: `${packagePath}/agent/references`, images: result.data.images, text: result.data.text });
}

/** `play.range`: plays for the person watching and answers at once */
async function runPlayRange(cx: StudioCx, args: Record<string, unknown>): Promise<TToolReply> {
	const { from, to } = z.object({ from: z.number().min(0), to: z.number() }).parse(args);
	if (cx.project == null) return noProject(cx);
	if (to <= from) return fail(cx, `${PLAY_RANGE} needs args.to after args.from`);
	playRange(cx, from, to);
	return text(cx, { playing: { from, to } });
}

/**
 * `file.export` with `args.quality`: starts the film export, of the whole film or `from` to `to`, and answers within
 * seconds with its estimate, or with the film when it's done by then; `export.status` follows it
 */
async function runExport(cx: StudioCx, args: Record<string, unknown>): Promise<TToolReply> {
	const parsed = z.object({ quality: z.enum(['draft', 'final']), path: SPath.optional(), from: z.number().optional(), to: z.number().optional() }).safeParse(args);
	if (!parsed.success) return fail(cx, `${EXPORT_FILM} needs ${PANEL_COMMANDS[EXPORT_FILM] ?? 'args.quality'}.`);
	const { quality, path, from, to } = parsed.data;
	if (cx.project == null) return noProject(cx);
	if (cx.filmExport.isRunning) return fail(cx, `A film is exporting already. ${EXPORT_STATUS} says how far it is; film.cancelExport stops it.`);
	await settled(cx);
	const [isRangeOk, rangeErr, range] = checkFilmRange({ from, to }, cx.filmExport.filmDuration());
	if (!isRangeOk) return fail(cx, `${rangeErr.message} Nothing was exported.`);
	// A path is taken as given; without one a stretch gets a name of its own, so it never replaces the film
	const fileName = path != null ? filmFileName(path) : rangeFileName(filmFileName(cx.project.title), range);
	cx.filmExport.updateSettings({ preset: quality, range, fileName, chosenPath: path ?? null });
	void cx.filmExport.start();
	await sleep(50);
	const deadline = Date.now() + EXPORT_WAIT_MS;
	while (cx.filmExport.isRunning && Date.now() < deadline) await sleep(250);
	const job = cx.filmExport.$job.get();
	if (job.phase === 'failed') return fail(cx, job.error ?? 'The export failed');
	return text(cx, { ...exportStatus(cx), ...(cx.filmExport.isRunning ? { note: `Still exporting. ${EXPORT_STATUS} says how far it is, small and at once.` } : {}) });
}

/**
 * How the film export is going, the person's or an agent's: the frames done of all, the time gone and left, and the
 * estimate it started with. The time left comes from the render's own pace once its first frames are done
 */
export function exportStatus(cx: StudioCx): Record<string, unknown> {
	const job = cx.filmExport.$job.get();
	const running = cx.filmExport.isRunning;
	const elapsed = job.startedAt == null ? null : ((job.finishedAt ?? Date.now()) - job.startedAt) / 1000;
	const left = running && elapsed != null ? exportTimeLeft({ frame: job.frame, frames: job.frames, msPerFrame: job.msPerFrame, estimateSeconds: job.estimateSeconds, elapsedSeconds: elapsed }) : null;
	const estimate = job.estimateSeconds != null ? { seconds: Math.round(job.estimateSeconds), words: formatEstimate(job.estimateSeconds), from: estimateWords(job.estimateBasis) } : null;
	return {
		running,
		phase: job.phase,
		...(job.preset != null ? { quality: job.preset } : {}),
		...(job.range != null ? { from: job.range.from, to: job.range.to } : {}),
		...(job.frames != null ? { frame: job.frame ?? 0, frames: job.frames } : {}),
		// The pace so far, so an agent can tell a slow scene from a long film and choose a Draft or a stretch knowingly
		...(running && job.msPerFrame != null && job.msPerFrame > 0 ? { secondsPerFrame: Math.round(job.msPerFrame / 10) / 100 } : {}),
		...(elapsed != null ? { elapsedSeconds: Math.round(elapsed) } : {}),
		...(left != null ? { leftSeconds: Math.round(left.seconds), left: formatEstimate(left.seconds), leftFrom: left.basis === 'pace' ? "this render's pace" : 'the estimate' } : {}),
		...(job.preset != null ? { estimate } : {}),
		...(job.result != null ? { result: { path: job.result.path, duration: job.result.duration, width: job.result.width, height: job.result.height, renderSeconds: job.result.renderSeconds, secondsPerFrame: Math.round(job.result.msPerFrame / 10) / 100 } } : {}),
		...(job.error != null ? { error: job.error } : {})
	};
}

/** Where an estimate comes from, in words */
function estimateWords(basis: TExportEstimate['basis']): string {
	switch (basis) {
		case 'scene':
			return "the last film of this quality on this Mac, scaled by this scene's background frames";
		case 'measured':
			return 'the last film of this quality on this Mac';
		case 'preview':
			return "the playhead's Blender frame scaled to the film, rough";
		case 'none':
			return 'nothing yet: no film of this quality has rendered on this Mac';
	}
}

/** A command's own reading of its arguments, whose failure names what the command needs rather than the parser's report */
async function runWithArgs(command: { id: TCommandId; title: string }, special: NonNullable<(typeof ARGUMENT_COMMANDS)[TCommandId]>, cx: StudioCx, args: Record<string, unknown>): Promise<string[]> {
	try {
		return (await special(cx, args)) ?? [];
	} catch (error) {
		if (!(error instanceof z.ZodError)) throw error;
		const needs = PANEL_COMMANDS[command.id];
		throw new Error(needs != null ? `${command.title} needs ${needs}.` : `${command.title} can't use these arguments: ${error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`).join('; ')}`, { cause: error });
	}
}

/** What Rust's `tools/list` offers and forwards here */
export const TOOL_NAMES = Object.keys(TOOLS);

/**
 * Commands that take their panel's answers as arguments, or that answer only when their work is done. What one returns
 * is said in the reply's notices
 */
const ARGUMENT_COMMANDS: Partial<Record<TCommandId, (cx: StudioCx, args: Record<string, unknown>) => Promise<string[] | void>>> = {
	// Like build.track, this answers when the build is done, so the reply reports the finished track
	'build.rebuildFrom': async (cx) => {
		const stopEpoch = cx.mcp.presence.stopEpoch;
		openTrack(cx);
		const from = cx.assist.rebuildTarget;
		if (from == null) throw new Error('Rebuild From Here needs a note, or a piece that plays one: select it with args.select.');
		if (cx.mcp.presence.stopEpoch === stopEpoch) await cx.assist.buildTrack(from);
	},
	// Like build.track, this answers when the split is done, with the parts and their notes
	'song.splitParts': async (cx, args) => {
		const song = songOfArgs(cx, args);
		if (!canSplitSong(song)) throw new Error(hasParts(song) ? `${song.name} is split into parts already: ${partsWords(cx, song.id)}` : `${song.name} is a MIDI file, whose tracks are its parts already. Split into Parts is for a recording.`);
		const outcome = await cx.sources.splitSong(song.id);
		if (outcome.status === 'stopped') throw new Error(`Splitting ${song.name} was stopped, so the song is as it was.`);
		if (outcome.status === 'failed') {
			const words = splitFailureWords(outcome.kind, song.name, outcome.details);
			throw new Error(outcome.kind === 'start' || outcome.details === '' ? words : `${words} (${outcome.details})`);
		}
		return [partsWords(cx, song.id)];
	},
	'song.removeParts': async (cx, args) => {
		const song = songOfArgs(cx, args);
		if (!hasParts(song)) throw new Error(`${song.name} has no parts to remove.`);
		cx.sources.removeParts(song.id);
	},
	'song.giveMarble': async (cx, args) => {
		const { part, from, to, marbleId } = z.object({ part: z.string().regex(/\S/), from: z.number().optional(), to: z.number().optional(), marbleId: z.string().nullable().optional() }).parse(args);
		const song = songOfArgs(cx, args);
		if (!hasParts(song)) throw new Error(`${song.name} has no parts yet. Run ${SPLIT_PARTS} first.`);
		const found = namedPart(song.parts, part);
		if (found == null) throw new Error(`${song.name} has no part called ${part}. ${partsWords(cx, song.id)}`);
		const marble = marbleId == null ? null : cx.project?.marbles.find((item) => item.id === marbleId || item.name.toLowerCase() === marbleId.toLowerCase());
		if (marbleId != null && marble == null) throw new Error(`There is no marble ${marbleId}. Marbles: ${cx.project?.marbles.map((item) => `${item.name} (${item.id})`).join(', ') ?? 'none'}.`);
		const stretch = from != null || to != null ? ` from ${formatTime(from ?? 0)} to ${to != null ? formatTime(to) : 'the end'}` : '';
		if (partNoteKeys(song, found, from, to).length === 0) throw new Error(`${found.name} has no notes${stretch}.`);
		const given = cx.sources.givePartMarble(song.id, found.id, { ...(from != null ? { from } : {}), ...(to != null ? { to } : {}), ...(marbleId !== undefined ? { marbleId: marble?.id ?? null } : {}) });
		if (given == null) throw new Error(marbleId === null ? `No marble plays ${found.name}'s notes${stretch}.` : `${marble?.name ?? 'The marble'} plays ${found.name}'s notes${stretch} already, or they are too close to its notes.`);
	},
	'film.addText': async (cx, args) => addText(cx, args),
	'camera.addShot': async (cx, args) => {
		const { time, distance, hold } = SShotArgs.parse(args);
		const project = cx.project;
		if (project == null) return;
		const { commands, shotId } = addShotCommands(project, time ?? cx.$playhead.get(), undefined, { ...(distance != null ? { distance } : {}), ...(hold != null ? { hold } : {}) });
		cx.$workspace.set('film');
		if (cx.execute(commands)) cx.$selection.set([toShotKey(shotId)]);
	},
	'file.new': async (cx, args) => {
		const { title, path } = z.object({ title: z.string().optional(), path: SPath.optional() }).parse(args);
		if (path != null) await cx.newProject({ ...(title != null ? { title } : {}), path });
		else await cx.openTemporary(createProject({ title: title ?? 'Untitled' }));
	},
	'file.open': async (cx, args) => {
		await cx.openProject(z.object({ path: SPath }).parse(args).path);
	},
	'file.save': async (cx, args) => {
		const { path } = z.object({ path: SPath.optional() }).parse(args);
		// Without a path a never-saved project would ask the person in a save panel
		if (path == null && cx.$isTemporary.get()) throw new Error(`${cx.project?.title ?? 'This project'} has never been saved, so file.save needs args.path: an absolute path ending in .marble, such as /Users/name/Movies/${cx.project?.title ?? 'Song'}.marble.`);
		await cx.save(path);
	},
	'file.close': async (cx, args) => {
		const { discard } = z.object({ discard: z.boolean().optional() }).parse(args);
		await cx.closeProject({ discard: discard === true });
	},
	'file.saveAs': async (cx, args) => {
		await cx.saveAs(z.object({ path: SPath }).parse(args).path);
	},
	'film.importPack': async (cx, args) => {
		const { path } = z.object({ path: SPath }).parse(args);
		const [isAddedOk, addedErr, pack] = await cx.library.importPack(path);
		if (!isAddedOk) throw addedErr;
		if (pack != null && pack.themes.length > 0) cx.notify(`Its themes are ${pack.themes.map((theme) => `${theme.name} (${theme.id})`).join(', ')}. Wear one with { type: 'applyTheme', theme: id }; list_commands.themes has its notes.`);
	},
	'film.restartBlender': async (cx) => {
		await cx.film.restart();
		const error = cx.film.$error.get();
		if (error != null) throw new Error(`Blender did not come back: ${error}`);
		cx.notify(cx.film.$status.get() === 'idle' ? 'Blender stopped; it starts again with the next preview' : 'Blender restarted');
	},
	'marble.speed': async (cx, args) => {
		const { value } = z.object({ value: z.number().min(0.05).max(2) }).parse(args);
		// As the Scene inspector does: live Patterns fit again, and a change that breaks notes or adds Problems stays out
		await cx.patterns.setGravity(value);
		if (cx.project?.gravity !== value) throw new Error(cx.$notice.get()?.message ?? `Gravity stays ${cx.project?.gravity.toFixed(2)}.`);
	}
};

const SShotArgs = z.strictObject({
	time: STime.optional(),
	distance: z.number().positive().optional(),
	hold: z.number().nonnegative().optional()
});

const SColorArg = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'A color is like #1d1d1f');

const STextArgs = z.strictObject({
	text: z.string().regex(/\S/, 'A Text needs words').optional(),
	place: z.enum(['wall', 'screen']).optional(),
	color: SColorArg.optional(),
	in: STime.optional(),
	out: STime.optional(),
	// On the wall
	at: z.strictObject({ x: z.number(), y: z.number() }).optional(),
	size: z.number().positive().max(0.5).optional(),
	// On the screen
	style: z.enum(SCREEN_TEXT_STYLES).optional(),
	plate: z.boolean().optional()
});

/**
 * A Text with its words, as Add Text makes one. On the wall it stands at the frame's middle at the playhead unless `at`
 * says. On the screen it is a Caption from the playhead unless `style` says, and the reply names the Texts it shares the
 * screen with. Either is a Decor item, which `updateDecor` changes.
 */
function addText(cx: StudioCx, args: Record<string, unknown>): string[] {
	const { text, place = 'wall', at, size, color, in: start, out, style, plate } = STextArgs.parse(args);
	const project = cx.project;
	if (project == null) throw new Error('No project is open.');
	if (place === 'wall' && (style != null || plate != null)) throw new Error("style and plate are for a Text on the screen. Add place: 'screen'.");
	if (place === 'screen' && (at != null || size != null)) throw new Error("at and size are for a Text on the wall. On the screen its style places it; updateDecor's text.size changes its size, a share of the frame height.");
	const result = cx.simulation.$result.get();
	const playhead = cx.$playhead.get();
	const body = text != null ? { body: text } : {};
	const { decor } =
		place === 'screen'
			? addScreenTextCommands(project, style ?? 'caption', screenTextContext(project, playhead, songDisplayName(project)), body)
			: addTextDecorCommands(project, at ?? previewPointToWall(project, result, playhead, 0.5, 0.5), { frameHeight: frameHeightOnWall(project, result, playhead), ...body });
	const letters = { ...decor.text, ...(size != null ? { size } : {}), ...(color != null ? { color } : {}), ...(decor.text.screen != null && plate === true ? { screen: { ...decor.text.screen, plate } } : {}) };
	const added = { ...decor, text: letters, ...(start != null ? { in: start } : {}), ...(out != null ? { out } : {}) };
	cx.$workspace.set('film');
	if (!cx.execute([{ type: 'updateFilm', film: { decor: [...project.film.decor, added] } }])) return [];
	cx.$selection.set([toDecorKey(added.id)]);
	const after = cx.project;
	return after != null ? screenTextOverlapNotes(project, after) : [];
}

/**
 * Every Pack on this Mac, the ones the app comes with first, each with its themes, which applyTheme wears by id, and its
 * look notes for agents: `notes` for the app's own, `notesFromPack` for an imported Pack's AGENTS.md
 */
function themesState(): ({ pack: string; isOwn?: true; items?: { id: string; label: string; role: string }[]; themes: { id: string; name: string; description: string | null }[] } & Partial<TPackNotes>)[] {
	return packsOnThisMac.get().map((pack) => ({
		pack: pack.name,
		// A Pack made on this Mac, which film.addToPack and film.removeFromPack change, with what it holds
		...(pack.isOwn === true ? { isOwn: true as const, items: pack.items.map((item) => ({ id: item.id, label: item.manifest?.label ?? item.id, role: item.manifest?.role ?? 'unknown' })) } : {}),
		...packNotes(pack),
		themes: [
			...BUILT_IN_THEMES.filter((theme) => bundledPackOf(`theme:${theme.id}`)?.packId === pack.id).map((theme) => ({ id: theme.id, name: theme.label, description: theme.description })),
			...pack.themes.map((theme) => ({ id: theme.id, name: theme.name, description: pack.description }))
		]
	}));
}

/** Remove Pack by name, which a Pack's Remove in Packs does for a person */
async function removePack(cx: StudioCx, args: Record<string, unknown>): Promise<TToolReply> {
	const { name } = z.object({ name: z.string() }).parse(args);
	const pack = packNamed(name);
	if (pack != null && isBundledPack(pack.id)) return fail(cx, `The ${packOrigin(pack.name)} comes with MidiMarble and is always there.`);
	if (pack == null) return fail(cx, `No Pack called ${name} is on this Mac. Imported or made here: ${packsOnThisMac.get().flatMap((item) => (isBundledPack(item.id) ? [] : [item.name])).join(', ') || 'none'}.`);
	if (!(await cx.library.removePack(pack))) return fail(cx, `${packOrigin(pack.name)} stays: the person kept it.`);
	return text(cx, { removed: pack.name, changed: false });
}

/** New Pack, and adding to or removing from a Pack made on this Mac. A Pack the app comes with or an imported one refuses. */
async function runPackEdit(cx: StudioCx, id: string, args: Record<string, unknown>): Promise<TToolReply> {
	if (id === NEW_PACK) {
		const parsed = z.strictObject({ name: z.string(), notes: z.string().optional() }).safeParse(args);
		if (!parsed.success) return fail(cx, `${NEW_PACK} needs args.name, and args.notes if wanted.`);
		const [isMadeOk, madeErr, pack] = await cx.library.newPack(parsed.data.name, parsed.data.notes);
		return isMadeOk ? text(cx, packReply(pack)) : fail(cx, madeErr.message);
	}
	const parsed = z.strictObject({ pack: z.string(), theme: z.string().optional(), items: z.array(z.string()).optional(), id: z.string().optional() }).safeParse(args);
	if (!parsed.success) return fail(cx, id === ADD_TO_PACK ? `${ADD_TO_PACK} needs args.pack and args.theme or args.items.` : `${REMOVE_FROM_PACK} needs args.pack and args.id.`);
	const { pack: name, theme, items, id: itemId } = parsed.data;
	const pack = packNamed(name);
	if (pack == null) return fail(cx, `No Pack called ${name} is on this Mac. Made here: ${packsOnThisMac.get().flatMap((item) => (item.isOwn === true ? [item.name] : [])).join(', ') || `none; ${NEW_PACK} makes one`}.`);
	const refusal = notOwnRefusal(pack);
	if (refusal != null) return fail(cx, refusal);
	if (id === ADD_TO_PACK) {
		if (theme == null && !items?.length) return fail(cx, `${ADD_TO_PACK} needs args.theme, a name for this film's look, or args.items, project item IDs.`);
		const [isAddedOk, addedErr, added] = await cx.library.addToPack(pack, { ...(theme != null ? { themeName: theme } : {}), ...(items != null ? { assetIds: items } : {}) });
		return isAddedOk ? text(cx, packReply(added)) : fail(cx, addedErr.message);
	}
	if (itemId == null) return fail(cx, `${REMOVE_FROM_PACK} needs args.id, a theme ID or item ID of ${pack.name}.`);
	const [isRemovedOk, removedErr, removed] = await cx.library.removeFromPack(pack, itemId);
	return isRemovedOk ? text(cx, packReply(removed)) : fail(cx, removedErr.message);
}

/** A Pack by its name, or its name as Packs shows it ("Autumn Pack") */
function packNamed(name: string): TPack | null {
	const wanted = name.trim().toLowerCase();
	return packsOnThisMac.get().find((item) => item.name.toLowerCase() === wanted || packOrigin(item.name).toLowerCase() === wanted) ?? null;
}

/** What a Pack of this Mac's own holds now, as an agent's reply says it. Packs aren't the project, so nothing changed there */
function packReply(pack: TPack): Record<string, unknown> {
	return {
		pack: pack.name,
		themes: pack.themes.map((theme) => ({ id: theme.id, name: theme.name })),
		items: pack.items.map((item) => ({ id: item.id, label: item.manifest?.label ?? item.id, role: item.manifest?.role ?? 'unknown' })),
		changed: false
	};
}

/** The themes of the Packs on this Mac that `commands` apply, with their items copied in */
async function packThemesToApply(cx: StudioCx, commands: readonly { type: string }[]): Promise<TReadyPackTheme[]> {
	const wanted = commands.flatMap((command) => (command.type === 'applyTheme' ? [(command as { theme?: unknown }).theme] : []));
	const themes: TReadyPackTheme[] = [];
	for (const pack of packsOnThisMac.get()) {
		for (const theme of pack.themes) {
			if (!wanted.includes(theme.id)) continue;
			const ready = await cx.library.packThemeInProject(pack, theme);
			if (ready != null) themes.push({ theme: ready, origin: packOriginOf(pack) });
		}
	}
	return themes;
}

const SApplyPattern = z.strictObject({
	type: z.literal('applyPattern'),
	marbleId: z.string(),
	from: z.number(),
	to: z.number(),
	kind: z.enum(PATTERN_KINDS),
	width: z.number().positive().optional(),
	bounce: z.number().min(0).max(1).optional(),
	maxTilt: z.number().positive().optional(),
	dryRun: z.boolean().optional()
});

const SPropose = z.strictObject({
	marbleId: z.string(),
	/** The note, or the notes of a stretch */
	hitIds: z.array(z.string()).min(1),
	/** Left out, Next: Build Entire Track's step there (`BUILD_STEP`) */
	kind: z.string().default(BUILD_STEP),
	width: z.number().positive().optional(),
	bounce: z.number().min(0).max(1).optional(),
	maxTilt: z.number().positive().optional(),
	/** `movePattern`: the live Pattern, and its first note's new dot on the wall or how many notes along the row */
	groupId: z.string().optional(),
	dot: z.strictObject({ x: z.number(), y: z.number() }).optional(),
	shift: z.number().int().optional()
});

/** What an agent reads of a proposal: everything but the track it's about */
function proposalReply(proposal: TProposal): Record<string, unknown> {
	const { id, ask, status, words, notes, changes, facts, reasons, pieces, measures, step } = proposal;
	return {
		proposalId: id,
		kind: ask.kind,
		...(step != null ? { chose: step.kind } : {}),
		status,
		...(words != null ? { words } : {}),
		notes,
		changes,
		facts,
		reasons: reasons.map((reason) => reasonWords(proposal.base, reason)),
		pieces: pieces.map((piece) => ({ id: piece.id, name: piece.name, type: piece.type, ...(piece.layout != null ? { layout: piece.layout } : {}), angle: piece.angle, ...(tieOf(piece) != null ? { hitId: tieOf(piece)?.hitId } : {}) })),
		...(measures != null ? { measures } : {})
	};
}

/** `propose`: what would be placed and what would come of it. Nothing changes and no Undo step comes of it */
async function runPropose(cx: StudioCx, args: Record<string, unknown>): Promise<TToolReply> {
	const { marbleId, hitIds, kind, width, bounce, maxTilt, groupId, dot, shift } = SPropose.parse(args);
	if (cx.project == null) return noProject(cx);
	await settled(cx);
	if (!cx.project.marbles.some((marble) => marble.id === marbleId)) return fail(cx, `There is no marble ${marbleId}. get_state lists them.`);
	let proposal: TProposal | null = null;
	await cx.runAgentStep('Agent: Propose', async () => {
		proposal = await cx.assist.proposeFor({ marbleId, hitIds, kind, settings: { ...(width != null ? { width } : {}), ...(bounce != null ? { bounce } : {}), ...(maxTilt != null ? { maxTilt } : {}), ...(groupId != null ? { groupId } : {}), ...(dot != null ? { dot } : {}), ...(shift != null ? { shift } : {}) } });
	});
	if (proposal == null) return fail(cx, "The app can't answer that yet. Try again in a moment.");
	return text(cx, { changed: false, ...proposalReply(proposal) });
}

/** `accept`: lands a proposal exactly as proposed, as one Undo step, and refuses one for a track that has changed since */
async function runAccept(cx: StudioCx, args: Record<string, unknown>): Promise<TToolReply> {
	const { proposalId } = z.strictObject({ proposalId: z.string() }).parse(args);
	if (cx.project == null) return noProject(cx);
	await settled(cx);
	let refusal: string | null = null;
	return editStep(cx, 'Accept Proposal', () => {
		const [isAccepted, error] = cx.assist.acceptProposalById(proposalId);
		if (!isAccepted) refusal = error.message;
	}, {}, () => (refusal != null ? { refused: refusal } : {}));
}

/** A Pattern over a range of a marble's row, as one Undo step; `dryRun` changes nothing and answers the same */
async function runApplyPattern(cx: StudioCx, command: unknown, label: string | undefined): Promise<TToolReply> {
	const parsed = SApplyPattern.safeParse(command);
	if (!parsed.success) return fail(cx, `applyPattern: ${parsed.error.issues[0]?.path.join('.') ?? ''} ${parsed.error.issues[0]?.message ?? ''}. Example: { type: 'applyPattern', marbleId, from: 2.1, to: 8.4, kind: 'zigzag', dryRun: true }`);
	const { marbleId, from, to, kind, width, bounce, maxTilt, dryRun } = parsed.data;
	const project = cx.project;
	if (project == null) return noProject(cx);
	if (!project.marbles.some((marble) => marble.id === marbleId)) return fail(cx, `No marble has marble ${marbleId}. get_state lists them.`);
	openTrack(cx);
	const stop = cx.mcp.presence.stopEpoch;
	const settings = { ...(width != null ? { width } : {}), ...(bounce != null ? { bounce } : {}), ...(maxTilt != null ? { maxTilt } : {}) };
	const patternMarble = project.marbles.find((marble) => marble.id === marbleId);
	const existing = project.track.groups.filter(isPatternGroup).find((group) => {
		const span = patternMarble == null ? null : patternSpan(patternMarble, group);
		return group.marbleId === marbleId && group.pattern.kind === kind && span != null && Math.abs(span.from - from) < 1e-3 && Math.abs(span.to - to) < 1e-3;
	});
	const target = { marbleId, from, to, ...(existing != null ? { group: existing } : {}) };
	const report = (answer: Awaited<ReturnType<typeof cx.patterns.apply>>): Record<string, unknown> => {
		if (answer == null) return { stopped: true };
		// What a later Group fitted again says while its notes still play is a note, as the person reads it under Details
		const notes = [...answer.notes, ...answer.later.flatMap((item) => item.problems.filter((problem) => !item.blocking.some((block) => block.hitId === problem.hitId && block.words === problem.words)).map((problem) => `${item.name}: ${problem.words}`))];
		// A refusal always answers what fits instead, an empty list when nothing near does, as the guide says
		// The pieces it placed, once they are in the project, for applySkin's ids
		const placed = answer.groupId != null ? cx.project?.track.groups.find((group) => group.id === answer.groupId)?.pieceIds : undefined;
		return { group: answer.groupId != null ? { id: answer.groupId, name: answer.name, ...(placed != null ? { pieceIds: placed } : {}) } : null, fits: answer.refusal == null, verdicts: answer.verdicts, problems: answer.problems, ...(answer.refusal != null ? { refusal: answer.refusal, offers: answer.offers } : {}), ...(answer.ending != null ? { ending: answer.ending } : {}), ...(answer.movedAfter > 0 ? { movedAfter: answer.movedAfter } : {}), later: answer.later, ...(notes.length > 0 ? { notes } : {}), laterLateHits: answer.laterLateHits, otherMarbleTouches: answer.otherMarbleTouches, measures: answer.measures };
	};
	if (dryRun === true) {
		// A step that edits nothing, so Stop reaches it and no Undo step comes of it
		let answer: Awaited<ReturnType<typeof cx.patterns.dryRun>> = null;
		await cx.runAgentStep('Agent: Try Pattern', async () => {
			answer = await cx.patterns.dryRun(target, kind, settings);
		});
		return text(cx, { changed: false, dryRun: true, ...report(answer) });
	}
	if (cx.mcp.presence.stopEpoch !== stop) return text(cx, { changed: false, selection: cx.$selection.get() });
	cx.mcp.presence.relabel(label ?? `Fitting ${PATTERNS[kind].label}`);
	let reply: Record<string, unknown> = {};
	return editStep(cx, label ?? PATTERNS[kind].label, async () => {
		reply = report(await cx.patterns.apply(target, kind, settings));
	}, {}, () => reply);
}

/** A song command that names a file the project doesn't have, in words; null when every file is there */
async function missingSongFile(cx: StudioCx, commands: readonly { type: string }[]): Promise<string | null> {
	for (const command of commands) {
		const song = command.type === 'addSong' ? (command as { song?: Partial<TSong> }).song : command.type === 'updateSong' ? (command as { patch?: Partial<TSong> }).patch : null;
		if (typeof song?.path !== 'string') continue;
		const url = cx.resolveSourceUrl({ path: song.path } as TSong);
		const [isReadOk] = url != null ? await host.readFile(url) : [false];
		if (!isReadOk) return `There is no file ${song.path} in this project. file.importMidi with args.path brings a file in.`;
	}
	return null;
}

async function runProjectCommands(cx: StudioCx, args: Record<string, unknown>): Promise<TToolReply> {
	const { commands, label } = z.object({ commands: z.array(z.looseObject({ type: z.string() })).min(1), label: z.string().optional() }).parse(args);
	if (commands.some((command) => command.type === 'applyPattern')) {
		if (commands.length > 1) return fail(cx, "applyPattern takes its own project.execute call: it fits against the run as it stands and lands only when every note fits, so in a batch a refusal would leave the commands before it half done. Nothing changed. Send the other commands first, then applyPattern alone; its reply's group.id, in applySkin's ids, dresses what it placed.");
		return runApplyPattern(cx, commands[0], label);
	}
	if (cx.project == null) return noProject(cx);
	const stopEpoch = cx.mcp.presence.stopEpoch;
	await settled(cx);
	const items = cx.library.$projectItems.get();
	const packThemes = await packThemesToApply(cx, commands);
	const noFile = await missingSongFile(cx, commands);
	if (noFile != null) return fail(cx, noFile);
	// Stop came while waiting for the run: this edit never starts, and McpCx's reply says why
	if (cx.mcp.presence.stopEpoch !== stopEpoch) return text(cx, { changed: false, selection: cx.$selection.get(), ...hitReport(cx.simulation.$problems.get()) });
	// Read after the waits, so an edit a person made meanwhile stays
	const project = cx.project;
	if (project == null) return noProject(cx);
	const durations = Object.fromEntries(Object.entries(cx.sources.$analysis.get()).map(([songId, analysis]) => [songId, analysis.duration]));
	const [isExpandedOk, expandedErr, expanded] = expandCommands(project, cx.simulation.$result.get(), items, commands as unknown as TAgentCommand[], packThemes, cx.film.$blenderObjects.get(), durations);
	if (!isExpandedOk) return fail(cx, expandedErr.message);
	if (!expanded.isChange) {
		applySelection(cx, args);
		return text(cx, { changed: false, selection: cx.$selection.get(), ...hitReport(cx.simulation.$problems.get()), notices: ['Those commands leave the project as it was, so there is no Undo step.'] });
	}
	const created = expanded.createdIds.length === 1 ? expanded.commands.find((command) => command.type === 'addPiece' && command.piece.id === expanded.createdIds[0]) : undefined;
	cx.mcp.presence.relabel(editPresenceLabel(label, expanded.summary, created?.type === 'addPiece' ? (created.piece.name ?? null) : null));
	return editStep(cx, label ?? expanded.summary ?? 'Edit', () => {
		if (!cx.execute(expanded.commands)) return;
		if (expanded.createdIds.length > 0) cx.$selection.set(expanded.createdIds);
		applySelection(cx, args);
	}, { notices: expanded.notices });
}

/** Runs `work` as one Undo step named "Agent: …", waits for the run to catch up and answers with the hit summary */
async function editStep(cx: StudioCx, title: string, work: () => Promise<void> | void, extra: { notices?: string[]; undid?: string; redid?: string } = {}, after?: () => Record<string, unknown>): Promise<TToolReply> {
	const label = `Agent: ${title.replace(/…$/, '')}`;
	const outcome = await cx.runAgentStep(label, async () => {
		await work();
		await settled(cx);
	});
	const project = cx.project;
	const errors = outcome.notices.filter((notice: TAgentStepNotice) => notice.tone === 'error').map((notice: TAgentStepNotice) => notice.message);
	const notices = [...outcome.notices.filter((notice: TAgentStepNotice) => notice.tone !== 'error').map((notice: TAgentStepNotice) => notice.message), ...(extra.notices ?? [])];
	const reply = {
		// Whether this call changed the project: an Undo step made, or one taken back or redone. A reply with only a notice changed nothing
		changed: outcome.stepName != null || extra.undid != null || extra.redid != null,
		...(outcome.stepName != null ? { undoStep: outcome.stepName } : {}),
		...(extra.undid != null ? { undid: extra.undid } : {}),
		...(extra.redid != null ? { redid: extra.redid } : {}),
		...after?.(),
		selection: cx.$selection.get(),
		...(project != null ? hitReport(cx.simulation.$problems.get()) : {}),
		...(notices.length > 0 ? { notices } : {}),
		...(errors.length > 0 ? { errors } : {})
	};
	return { ...text(cx, reply), isError: errors.length > 0 };
}

/**
 * Build Entire Track or Rebuild From Here as one Undo step: with `wait`, the reply once it's done, or before the MCP
 * call's 5 minutes run out, a reply saying it's still building; without, a reply at once. Either way the build goes on
 * after the reply, the agent still at work in the window, and `build.status` says how it goes
 */
async function runBuild(cx: StudioCx, title: string, wait: boolean, said: string[], work: () => Promise<void>): Promise<TToolReply> {
	const end = cx.mcp.presence.begin('Building Track');
	const done = editStep(cx, title, work, { notices: said }).finally(end);
	if (!wait) {
		// Work that fails before a build starts, such as Rebuild From Here without a note, answers with its error
		const ended = await Promise.race([done.then((reply) => ({ reply })), waitFor(() => cx.assist.isBuilding, 1500).then(() => null)]);
		if (ended != null) return ended.reply;
		return text(cx, { started: true, note: `Building. ${BUILD_STATUS} says how far it is and, once done, lastBuild; build.stop stops it.` });
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	const deadline = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), BUILD_WAIT_MS)));
	const reply = await Promise.race([done, deadline]);
	clearTimeout(timer);
	return reply ?? text(cx, { ...buildStatus(cx), note: `Still building after ${BUILD_WAIT_MS / 60_000} minutes, so this call answers before the MCP call's own limit. The build goes on: poll ${BUILD_STATUS} until running is false; build.stop stops it and keeps what it built.` });
}

/** How Build Entire Track is going: the notes done of all and the one it works on, or once it ends its report and the hit summary */
function buildStatus(cx: StudioCx): Record<string, unknown> {
	const building = cx.assist.$building.get();
	if (building != null) {
		return { running: true, done: building.done, total: building.total, at: Math.round(building.at * 1000) / 1000, fraction: Math.round(building.fraction * 100) / 100, ...(building.restarts > 0 ? { restarts: building.restarts } : {}) };
	}
	return { running: false, lastBuild: cx.assist.$lastBuild.get(), ...hitReport(cx.simulation.$problems.get()) };
}

/** Build Track, which answers when it is done: opens Track first, as `invoke` does */
async function startBuild(cx: StudioCx, command: TCommand, from?: { marbleId: string; hitId: string }, gapPiece?: 'rail' | 'switchback' | 'chain'): Promise<void> {
	const stopEpoch = cx.mcp.presence.stopEpoch;
	openTrack(cx);
	if (cx.mcp.presence.stopEpoch === stopEpoch) await cx.assist.buildTrack(from, gapPiece);
}

/** Shows Track, for the person watching; Assist and Patterns don't wait for its canvas */
function openTrack(cx: StudioCx): void {
	cx.$workspace.set('track');
}

/** `gapPiece` of `build.track`: the piece tried first across a long gap */
function gapPreference(args: Record<string, unknown>): 'rail' | 'switchback' | 'chain' | undefined {
	const piece = args['gapPiece'];
	return piece === 'rail' || piece === 'switchback' || piece === 'chain' ? piece : undefined;
}

/** `from` of `build.track`: the hit Rebuild From Here starts at, null without one, or why it can't */
function buildFrom(cx: StudioCx, args: Record<string, unknown>): { marbleId: string; hitId: string } | string | null {
	const hitId = args['from'];
	if (hitId == null) return null;
	const marble = cx.project?.marbles.find((item) => item.hits.some((hit) => hit.id === hitId));
	if (marble == null || typeof hitId !== 'string') return `There is no note called ${String(hitId)}. get_state lists every marble's notes.`;
	if (cx.assist.isBuilding) return buildRefusal(cx);
	return { marbleId: marble.id, hitId };
}

function buildRefusal(cx: StudioCx): string {
	if (cx.assist.isBuilding) return 'Build Entire Track is already running. build.status shows how far it is; build.stop stops it.';
	if (cx.project?.marbles.some((marble) => marble.hits.length > 0) !== true) return 'Build Entire Track needs notes. Run file.importMidi with args.path first.';
	return 'Every hit already has a platform.';
}

/** Runs a registered command in its workspace, opening that first as the palette does */
async function invoke(cx: StudioCx, command: TCommand): Promise<void> {
	const target = cx.commands.workspaceOf(command);
	if (target != null && cx.$workspace.get() !== target && cx.project != null) {
		cx.$workspace.set(target);
		await waitFor(() => target === 'film' || cx.$trackCx.get() != null, 1500);
		await sleep(50);
	}
	if (!cx.commands.isEnabled(command)) throw new Error(`${command.title} can't run right now. ${command.whyDisabled ?? 'get_state shows the project and selection it would act on.'}`);
	// One whose work goes on, such as Fit to Song or Add Bowl, ends inside this call's step, so its notice reaches the reply
	await command.run(cx);
}

function canRun(cx: StudioCx, command: TCommand): boolean {
	const target = cx.commands.workspaceOf(command);
	// A command of the other workspace opens it first; only then can it say whether it applies
	return target != null && target !== cx.$workspace.get() ? cx.project != null : cx.commands.isEnabled(command);
}

/** `args.select`'s keys the project doesn't know, in words, so a bad key is never a silent success */
function unknownSelection(cx: StudioCx, args: Record<string, unknown>): string | null {
	const select = args['select'];
	const project = cx.project;
	if (!Array.isArray(select) || project == null) return null;
	const isKnown = (key: unknown): boolean => {
		if (typeof key !== 'string') return false;
		if ([...project.marbles, ...project.track.pieces].some((piece) => piece.id === key)) return true;
		const hit = parseHitKey(key);
		if (hit != null) return project.marbles.some((marble) => marble.id === hit.marbleId && marble.hits.some((item) => item.id === hit.hitId));
		return key === WALL_KEY || key === CAMERA_KEY || key.includes(':');
	};
	const bad = select.filter((key) => !isKnown(key));
	return bad.length > 0 ? `Nothing can be selected as ${bad.join(', ')}. Use a piece or marble ID from get_state, a note key such as hit:marbleId:hitId, wall, light:key, camera or song.` : null;
}

function applySelection(cx: StudioCx, args: Record<string, unknown>): void {
	const select = args['select'];
	if (Array.isArray(select) && select.every((key) => typeof key === 'string')) cx.$selection.set(select as string[]);
}

/** The range playing for an agent, per studio, ended by the next one */
const playingRanges = new WeakMap<StudioCx, () => void>();

/**
 * Plays from `from` and stops at `to`, unless the person stops it first. A pause or the next range ends it, so the
 * person's own Play later isn't stopped at its end
 */
function playRange(cx: StudioCx, from: number, to: number): void {
	playingRanges.get(cx)?.();
	cx.seek(from);
	cx.$playing.set(true);
	const end = (): void => {
		stopAtEnd();
		stopOnPause();
		if (playingRanges.get(cx) === end) playingRanges.delete(cx);
	};
	const stopAtEnd = cx.$playhead.listen(({ value }) => {
		if (value < to) return;
		end();
		cx.$playing.set(false);
	});
	const stopOnPause = cx.$playing.listen(({ value }) => {
		if (!value) end();
	});
	playingRanges.set(cx, end);
}

/** What keeps an edit from starting: a null once the person is done, or why not after a brief wait */
async function waitUntilFree(cx: StudioCx): Promise<string | null> {
	const deadline = Date.now() + WAIT_FOR_PERSON_MS;
	let reason = busyReason(cx);
	while (reason != null && Date.now() < deadline) {
		await sleep(50);
		reason = busyReason(cx);
	}
	return reason;
}

export function busyReason(cx: StudioCx): string | null {
	if (cx.assist.isBuilding) return 'Build Entire Track is running. build.status shows how far it is; build.stop stops it.';
	if (cx.mcp.isPointerDown) return 'The person is in the middle of a drag in MidiMarble. Try again in a moment.';
	if (cx.$confirmPrompt.get() != null || cx.$closePrompt.get() != null) return 'MidiMarble is waiting for the person to answer a question. Try again in a moment.';
	if (cx.sources.$midiImport.get() != null) return 'The person has the Import Song sheet open. Try again in a moment.';
	return null;
}

/** Waits until the project stopped changing and the run matches it, so a reply reports the edit it answers */
async function settled(cx: StudioCx): Promise<void> {
	const deadline = Date.now() + SETTLE_LIMIT_MS;
	let revision = cx.project?.revision;
	let since = Date.now();
	while (Date.now() < deadline) {
		await sleep(25);
		const current = cx.project?.revision;
		if (current !== revision) {
			revision = current;
			since = Date.now();
		}
		const isRunCurrent = cx.project == null || cx.simulation.$result.get()?.revision === current;
		const isAssistFree = !cx.simulation.isSettling && !cx.assist.isAnswering;
		if (isRunCurrent && isAssistFree && Date.now() - since >= SETTLE_MS) return;
		if (cx.$confirmPrompt.get() != null || cx.$closePrompt.get() != null) return;
	}
}

/** Creates the package's agent folder on first agent use, or says why there is none */
/** `blender.runScript`: the film synced with agent/scene.py run, and how the run went */
async function runAgentScript(cx: StudioCx): Promise<TToolReply> {
	if (cx.project == null) return noProject(cx);
	if (cx.$path.get() == null) return fail(cx, 'The project has no package yet, so no agent folder. Run file.save with args.path.');
	const report = await cx.film.runAgentScript();
	if (report == null) return fail(cx, cx.film.$error.get() ?? "Blender isn't ready. Wait for the film to update, then try again.");
	if (!report.ran) return fail(cx, 'There is no agent/scene.py in the agent folder. Write it there, then run blender.runScript again.');
	return text(cx, { agentScript: report });
}

async function agentFolder(cx: StudioCx): Promise<{ agentFolder: string | null; agentFolderNote?: string }> {
	const path = cx.$path.get();
	const project = cx.project;
	if (project == null) return { agentFolder: null };
	if (path == null) return { agentFolder: null, agentFolderNote: 'This project has no package yet, so no agent folder. Run file.save with args.path to make one.' };
	if (!isTauri()) return { agentFolder: `${path}/agent` };
	const result = await specta.commands.agentFolderEnsure(path, project.title);
	return result.status === 'ok' ? { agentFolder: result.data } : { agentFolder: null, agentFolderNote: `The agent folder couldn't be made: ${result.error}` };
}

function parseObject(json: string): Record<string, unknown> {
	try {
		const value: unknown = JSON.parse(json);
		return value != null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
	} catch {
		throw new Error('manifest.json is not valid JSON');
	}
}

function text(cx: StudioCx, value: unknown): TToolReply {
	return { content: [{ type: 'text', text: JSON.stringify(value) }], isError: false, packagePath: cx.$path.get() };
}

function fail(cx: StudioCx, message: string): TToolReply {
	return { content: [{ type: 'text', text: message }], isError: true, packagePath: cx.$path.get() };
}

function noProject(cx: StudioCx): TToolReply {
	return fail(cx, NO_PROJECT);
}

function round2(value: number): number {
	return Math.round(value * 100) / 100;
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(isDone: () => boolean, limitMs: number): Promise<void> {
	const deadline = Date.now() + limitMs;
	while (!isDone() && Date.now() < deadline) await sleep(25);
}
