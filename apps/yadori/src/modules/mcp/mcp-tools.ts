import * as z from 'zod';
import { Err, Ok, type TResult } from 'tuple-result';
import type { TCore } from '@/environment/core';
import type { TAgentBridge, TAgentContent, TAgentToolReply } from '@/environment/host/types';
import { applyCommand, describeCommands, projectCommands, type TCommandCall, type TCommandError } from '@/modules/project/commands';
import { SId } from '@/modules/project/commands/schemas';
import { isPacksOwnPart, originOf, pinnedDefinition } from '@/modules/project/catalog';
import type { ProjectCx } from '@/modules/project/ProjectCx';
import type { TMeasure } from '@/modules/canvas/board-layout';
import { rerouteCommands } from '@/modules/canvas/edits';
import { buildScene } from '@/modules/canvas/scene';
import { describeChanges, diffProjects, type TProjectChanges } from './changes';
import { checkPageGuard } from './guard-check';
import { checkLayout } from './layout-check';

/** What only the window knows. Selection and the canvas in front never enter a document. */
export interface TAgentView {
	selection(): TSelectionRef[];
	setSelection(items: TSelectionRef[]): void;
	activeCanvasId(): string | null;
}

export interface TSelectionRef {
	kind: 'placement' | 'run' | 'joint' | 'frame' | 'note' | 'part';
	id: string;
}

/** Turns SVG into an image. In the app it's the real browser engine, in unit tests a stand-in. */
export interface TAgentRenderer {
	rasterize(svg: string, width: number): Promise<{ data: string; width: number; height: number }>;
	/** The canvas on screen, as standalone SVG. Null when it isn't on screen. */
	canvasSvg(canvasId: string, frame: TBox | null, project: TCore.Project, pixelWidth: number): string | null;
	/** How wide text is on the board, where there's a browser to ask */
	measure?: TMeasure;
}

export interface TBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface TToolContext {
	project: ProjectCx;
	view: TAgentView;
	renderer: TAgentRenderer;
	bridge: TAgentBridge | null;
	/** Labels of the agent's own edits, by the document they led to, so its Undo can name them */
	labels: WeakMap<TCore.Project, string>;
	/** What each connected agent calls itself */
	clients: readonly string[];
}

export interface TToolOutcome {
	reply: TAgentToolReply;
	/** What to show the person, when the call edited something */
	edit?: { label: string; changes: TProjectChanges; document: TCore.Project };
	/** A reversal, which lights up what came back but offers no Undo */
	reversal?: { label: string; changes: TProjectChanges };
}

const DEFAULT_PREVIEW_WIDTH = 1024;
const MAX_PREVIEW_WIDTH = 2048;
const FRAME_PADDING_MM = 60;
const UNKNOWN_SIZE_MM = 120;
/** Routes keep off names and notes as they take up room at this zoom, where a whole system still reads */
const REROUTE_ZOOM = 0.3;

// MARK: - App commands

const SPlaceInput = z.strictObject({
	id: SId,
	canvasId: SId.optional(),
	x: z.number(),
	y: z.number(),
	rotation: z.number().int().min(0).max(3).optional(),
	frameId: SId.nullable().optional(),
	groupId: SId.nullable().optional(),
	label: z.string().nullable().optional()
});

const SCatalogAddInput = z.strictObject({
	partId: SId,
	id: SId.optional(),
	extraQuantity: z.number().min(0).optional(),
	place: SPlaceInput.optional()
});

const SRerouteInput = z.strictObject({
	ids: z.array(SId).optional(),
	canvasId: SId.optional()
});

const SLayoutCheckInput = z.strictObject({
	zoom: z.number().min(0.05).max(4).optional(),
	canvasId: SId.optional()
});

const SSelectionInput = z.strictObject({
	items: z.array(z.strictObject({ kind: z.enum(['placement', 'run', 'joint', 'frame', 'note', 'part']), id: SId }))
});

const SUndoInput = z.strictObject({ isPersonsEdit: z.boolean().optional() });
const SEmptyInput = z.strictObject({});
const SDiscardInput = z.strictObject({ discardChanges: z.boolean().optional() });
const SOpenInput = z.strictObject({ path: z.string().min(1), discardChanges: z.boolean().optional() });
const SSaveAsInput = z.strictObject({ path: z.string().min(1) });
const SRestoreInput = z.strictObject({ id: z.string().min(1) });

// eslint-disable-next-line turbo/no-undeclared-env-vars
const IS_DEBUG_BUILD = import.meta.env.DEV || import.meta.env['TAURI_ENV_DEBUG'] === 'true';

/** Commands that aren't pure edits of the document. They go through `run_command` all the same, so a tool isn't needed. */
const APP_COMMANDS: { name: string; description: string; schema: z.ZodType }[] = [
	{ name: 'catalog.add', description: "Add a Catalog part to the parts list, and place it when `place` is given. `id` is its name in this project and defaults to the Catalog's ID. Without `canvasId`, `place` uses the canvas in front of the person.", schema: SCatalogAddInput },
	{ name: 'run.reroute', description: "Work out new routes around the parts, their names and the notes, as Reroute does for a person. `ids` picks connections, and without it every connection on the canvas gets one, so bends someone placed by hand go too. It can follow run.add and placement.move in the same list, and sees what they did. A run left with no route has no length until it gets one.", schema: SRerouteInput },
	{ name: 'layout.check', description: 'Changes nothing. Says what reads badly at a zoom, 0.3 unless given: parts and notes on each other, frames overlapping, things outside their frame, connections over parts or notes, and parts with no room for a name. A small part whose name shows close by counts too, as on a map. Run it before saying a layout is done, then look with preview.', schema: SLayoutCheckInput },
	{ name: 'edit.undo', description: "Take back the last Undo step. It refuses a step that's the person's own unless `isPersonsEdit` is true: ask them first.", schema: SUndoInput },
	{ name: 'edit.redo', description: 'Bring back what Undo took.', schema: SEmptyInput },
	{ name: 'selection.set', description: 'Select things, so the person sees what you mean. Selection never enters Undo.', schema: SSelectionInput },
	{ name: 'project.new', description: 'Start an empty project. Refuses to drop unsaved edits unless `discardChanges` is true: ask the person first.', schema: SDiscardInput },
	{ name: 'project.open', description: 'Open a .yadori file by its path. Refuses to drop unsaved edits unless `discardChanges` is true: ask the person first.', schema: SOpenInput },
	{ name: 'project.save', description: 'Save to the current file. A project with no file yet needs project.saveAs.', schema: SEmptyInput },
	{ name: 'project.saveAs', description: 'Save to a path, which becomes the current file. Replacing another file asks the person, in a dialog of the app\'s own, and refuses if they say no.', schema: SSaveAsInput },
	{ name: 'project.listRecovered', description: 'What an earlier run left unsaved, on offer to the person: id, name, path and when. It never replaces a file by itself.', schema: SEmptyInput },
	{ name: 'project.restoreRecovered', description: 'Bring a copy from project.listRecovered back as unsaved changes. Asks the person first if this window has unsaved work.', schema: SRestoreInput },
	...(IS_DEBUG_BUILD ? [{ name: 'window.checkGuard', description: 'Debug builds only. Hands the page a harmless inline script and handler and a request outside, and says what it refused.', schema: SEmptyInput }] : []),
	{ name: 'catalog.reload', description: 'Read the packs from disk again, after their files changed outside the app.', schema: SEmptyInput }
];

const BATCHABLE_APP_COMMANDS = new Set(['catalog.add', 'run.reroute']);

const PROPOSAL_NOTE = "An agent can't close an error. It stays open, showing your reason, until the person accepts or rejects it. Tell them why.";

// MARK: - Tools

export async function runTool(context: TToolContext, tool: string, args: unknown): Promise<TToolOutcome> {
	switch (tool) {
		case '__snapshot':
			return { reply: json(snapshot(context)) };
		case '__catalog_changed':
			return catalogChanged(context, args);
		case 'list_commands':
			return listCommands(args);
		case 'run_command':
			return runCommand(context, args);
		case 'preview':
			return preview(context, args);
		default:
			return { reply: failed(`The app doesn't answer the tool \`${tool}\`.`) };
	}
}

function snapshot({ project, view, clients }: TToolContext): unknown {
	return {
		connectedAgents: clients,
		project: project.$document.value,
		file: project.$filePath.value,
		selection: view.selection(),
		activeCanvasId: view.activeCanvasId(),
		isDirty: project.$isDirty.value,
		canUndo: project.$canUndo.value,
		canRedo: project.$canRedo.value
	};
}

async function catalogChanged({ project }: TToolContext, args: unknown): Promise<TToolOutcome> {
	const [isReloadOk, reloadErr] = await project.reloadPacks();
	if (!isReloadOk) {
		return { reply: failed(`The part was written, but the Catalog couldn't reload: ${reloadErr.message}`) };
	}
	const partId = (args as { partId?: unknown } | null)?.partId;
	const isInCatalog = project.$catalog.value.some((pack) => pack.parts.some((part) => part.id === partId));
	return { reply: isInCatalog ? json({ inCatalog: true }) : failed(`The part was written, but \`${String(partId)}\` isn't in the loaded packs.`) };
}

function listCommands(args: unknown): TToolOutcome {
	const parsed = z.strictObject({ names: z.array(z.string()).optional(), prefix: z.string().optional() }).safeParse(args ?? {});
	if (!parsed.success) {
		return { reply: failed(z.prettifyError(parsed.error)) };
	}
	const { names, prefix } = parsed.data;
	const all = [...describeCommands(), ...APP_COMMANDS.map(({ name, description, schema }) => ({ name, description, inputSchema: z.toJSONSchema(schema, { io: 'input' }) }))];
	if (names == null && prefix == null) {
		return { reply: json({ commands: all.map(({ name, description }) => ({ name, description })), next: 'Pass `names` or a `prefix` for input schemas.' }) };
	}
	const chosen = all.filter(({ name }) => (names?.includes(name) ?? false) || (prefix != null && name.startsWith(prefix)));
	const unknown = (names ?? []).filter((name) => !all.some((command) => command.name === name));
	return { reply: json({ commands: chosen, ...(unknown.length > 0 ? { unknown } : {}) }) };
}

const SRunCommandInput = z
	.strictObject({
		name: z.string().min(1).optional(),
		input: z.unknown().optional(),
		commands: z.array(z.strictObject({ name: z.string().min(1), input: z.unknown().optional() })).min(1).optional(),
		label: z.string().trim().min(1).optional()
	})
	.refine(({ name, commands }) => (name != null) !== (commands != null), 'Pass either `name` with `input`, or `commands`');

async function runCommand(context: TToolContext, args: unknown): Promise<TToolOutcome> {
	const parsed = SRunCommandInput.safeParse(args ?? {});
	if (!parsed.success) {
		return { reply: failedJson({ code: 'invalid-call', message: z.prettifyError(parsed.error), shape: '{ name, input, label } or { commands: [{ name, input }], label }' }) };
	}
	const { name, input, commands, label } = parsed.data;
	const calls: { name: string; input?: unknown }[] = commands ?? [{ name: name as string, input }];

	const alone = calls.find((call) => isAppCommand(call.name) && !BATCHABLE_APP_COMMANDS.has(call.name));
	if (alone != null) {
		if (calls.length > 1) {
			return { reply: failedJson({ code: 'invalid-call', command: alone.name, message: `\`${alone.name}\` runs by itself, not in a list of commands` }) };
		}
		return runAppCommand(context, alone.name, alone.input);
	}
	return runEdit(context, calls, label);
}

function isAppCommand(name: string): boolean {
	return APP_COMMANDS.some((command) => command.name === name);
}

function runEdit(context: TToolContext, calls: { name: string; input?: unknown }[], label: string | undefined): TToolOutcome {
	const { project: cx, labels } = context;
	const before = cx.$document.value;
	const checksBefore = cx.$analysis.value;

	// Worked out first: a batch fails as a whole, and one that changes nothing leaves no Undo step
	let next = before;
	const expanded: TCommandCall[] = [];
	for (const call of calls) {
		const [isExpandOk, expandErr, steps] = expandCall(context, next, call);
		if (!isExpandOk) {
			return { reply: commandFailure(expandErr) };
		}
		for (const step of steps) {
			const [isStepOk, stepErr, value] = applyCommand(next, step.name, step.input, step.by ?? 'agent');
			if (!isStepOk) {
				return { reply: commandFailure(stepErr) };
			}
			next = value;
			expanded.push(step);
		}
	}

	const changes = diffProjects(before, next);
	if (changes == null) {
		return { reply: json({ changed: null, undo: null, note: 'Nothing changed, so there is no Undo step.' }) };
	}

	const [isRunOk, runErr, after] = cx.runAll(expanded, 'agent');
	if (!isRunOk) {
		return { reply: commandFailure(runErr) };
	}
	const proposed = (cx.$analysis.value?.findings ?? []).filter((finding) => isProposal(finding) && JSON.stringify(before.dismissed[finding.instanceKey]) !== JSON.stringify(after.dismissed[finding.instanceKey]));
	const proposing = proposed.length > 0 ? `Proposed dismissing ${String(proposed.length)} ${proposed.length === 1 ? 'check' : 'checks'}` : null;
	const words = proposing != null ? (label != null ? `${label}. ${proposing}` : proposing) : (label ?? describeChanges(changes));
	labels.set(after, words);
	return {
		reply: json({
			changed: changes,
			undo: { label: words, command: 'edit.undo' },
			checks: checksAfter(checksBefore, cx.$analysis.value),
			...(proposed.length > 0 ? { proposed: proposed.map(({ instanceKey, title }) => ({ instanceKey, title })), note: PROPOSAL_NOTE } : {})
		}),
		edit: { label: words, changes, document: after }
	};
}

function expandCall(context: TToolContext, project: TCore.Project, call: { name: string; input?: unknown }): TResult<TCommandCall[], TCommandError> {
	if (call.name === 'run.reroute') {
		return expandReroute(project, call);
	}
	if (call.name !== 'catalog.add') {
		return Ok([{ name: call.name, input: call.input ?? {}, ...(bringsPacksOwnPart(context, call) ? { by: 'pack' as const } : {}) }]);
	}
	const parsed = SCatalogAddInput.safeParse(call.input ?? {});
	if (!parsed.success) {
		return Err({ code: 'invalid-input', command: call.name, message: z.prettifyError(parsed.error), issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
	}
	const { partId, id, extraQuantity, place } = parsed.data;
	const pack = context.project.$catalog.value.find((candidate) => candidate.parts.some((part) => part.id === partId));
	const definition = pack?.parts.find((part) => part.id === partId);
	if (pack == null || definition == null) {
		return Err({ code: 'not-found', command: call.name, message: `No part \`${partId}\` in the Catalog. search_catalog finds parts, and add_part adds a missing one.` });
	}

	const projectId = id ?? partId;
	const existing = project.parts[projectId];
	if (existing != null && existing.definition.id !== partId) {
		return Err({ code: 'conflict', command: call.name, message: `\`${projectId}\` on the parts list is another part, \`${existing.definition.id}\`. Pass another \`id\`.` });
	}

	const steps: TCommandCall[] = [];
	if (existing == null) {
		steps.push({ name: 'part.add', input: { id: projectId, definition: pinnedDefinition(pack, definition), origin: originOf(pack), extraQuantity: extraQuantity ?? 0 }, by: 'pack' });
	}
	if (place != null) {
		const canvasId = place.canvasId ?? context.view.activeCanvasId() ?? project.canvases[0]?.id;
		steps.push({ name: 'placement.add', input: { ...place, canvasId, partId: projectId } });
	}
	return Ok(steps);
}

/** A fix's `part.add` an agent runs, or a catalog part it passes on, still holds the pack's facts and not the agent's */
function bringsPacksOwnPart(context: TToolContext, call: { name: string; input?: unknown }): boolean {
	if (call.name !== 'part.add' && call.name !== 'part.startFrom') {
		return false;
	}
	const { definition, origin } = (call.input ?? {}) as { definition?: unknown; origin?: TCore.PartOrigin | null };
	return isPacksOwnPart(context.project.$catalog.value, definition, origin);
}

function expandReroute(project: TCore.Project, call: { name: string; input?: unknown }): TResult<TCommandCall[], TCommandError> {
	const parsed = SRerouteInput.safeParse(call.input ?? {});
	if (!parsed.success) {
		return Err({ code: 'invalid-input', command: call.name, message: z.prettifyError(parsed.error), issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
	}
	const { ids, canvasId } = parsed.data;
	const missing = ids?.find((id) => project.runs[id] == null);
	if (missing != null) {
		return Err({ code: 'not-found', command: call.name, message: `No connection \`${missing}\`. get_state with \`include: ["runs"]\` lists them.` });
	}
	const canvases = canvasId != null ? [canvasId] : project.canvases.map((canvas) => canvas.id);
	const wanted = ids != null ? new Set(ids) : null;
	return Ok(canvases.flatMap((canvas) => rerouteCommands(buildScene(project, canvas, new Map(), REROUTE_ZOOM), (run) => wanted?.has(run.id) ?? true)));
}

async function runAppCommand(context: TToolContext, name: string, input: unknown): Promise<TToolOutcome> {
	const { project: cx, view, labels, bridge } = context;
	const command = APP_COMMANDS.find((candidate) => candidate.name === name);
	const parsed = command?.schema.safeParse(input ?? {});
	if (command == null || parsed == null) {
		return { reply: failed(`There is no command \`${name}\``) };
	}
	if (!parsed.success) {
		return { reply: failedJson({ code: 'invalid-input', command: name, message: z.prettifyError(parsed.error), inputSchema: z.toJSONSchema(command.schema, { io: 'input' }) }) };
	}
	const value = parsed.data as Record<string, unknown>;
	const hasUnsaved = cx.$isDirty.value && value['discardChanges'] !== true;
	const refuseUnsaved = (): TToolOutcome => ({ reply: failedJson({ code: 'unsaved-changes', command: name, message: 'The project has unsaved edits. Save them, or ask the person and pass `discardChanges: true`.' }) });

	switch (name) {
		case 'layout.check': {
			const project = cx.$document.value;
			const canvasId = (value['canvasId'] as string | undefined) ?? view.activeCanvasId() ?? project.canvases[0]?.id;
			if (canvasId == null) {
				return { reply: failed('This project has no canvas.') };
			}
			return { reply: json(checkLayout(project, canvasId, (value['zoom'] as number | undefined) ?? REROUTE_ZOOM, context.renderer.measure)) };
		}
		case 'edit.undo': {
			const before = cx.$document.value;
			if (!cx.$canUndo.value) {
				return { reply: json({ changed: null, note: 'Nothing to undo.' }) };
			}
			const label = labels.get(before);
			if (label == null && value['isPersonsEdit'] !== true) {
				return { reply: failedJson({ code: 'persons-edit', command: name, message: "The last Undo step is the person's own edit, not yours. Ask them, and pass `isPersonsEdit: true` to undo it." }) };
			}
			if (label == null && closesForPerson(before, cx.undoTarget)) {
				return { reply: refusePersonsClosure(name) };
			}
			cx.undo();
			const changes = diffProjects(before, cx.$document.value);
			const words = label ?? "the person's edit";
			return { reply: json({ undid: words, changed: changes, canRedo: cx.$canRedo.value, checks: checksAfter(null, cx.$analysis.value) }), ...(changes != null ? { reversal: { label: `Undid: ${words}`, changes } } : {}) };
		}
		case 'edit.redo': {
			const before = cx.$document.value;
			if (!cx.$canRedo.value) {
				return { reply: json({ changed: null, note: 'Nothing to redo.' }) };
			}
			if (cx.redoTarget != null && labels.get(cx.redoTarget) == null && closesForPerson(before, cx.redoTarget)) {
				return { reply: refusePersonsClosure(name) };
			}
			cx.redo();
			const after = cx.$document.value;
			const changes = diffProjects(before, after);
			const words = labels.get(after) ?? "the person's edit";
			return { reply: json({ redid: words, changed: changes, checks: checksAfter(null, cx.$analysis.value) }), ...(changes != null ? { edit: { label: words, changes, document: after } } : {}) };
		}
		case 'selection.set': {
			view.setSelection(value['items'] as TSelectionRef[]);
			return { reply: json({ selection: view.selection() }) };
		}
		case 'project.new': {
			if (hasUnsaved) {
				return refuseUnsaved();
			}
			cx.newProject();
			return { reply: json({ ok: true }) };
		}
		case 'project.open': {
			if (hasUnsaved) {
				return refuseUnsaved();
			}
			if (bridge == null) {
				return { reply: failed('Opening a file by path needs the desktop app.') };
			}
			const [isReadOk, readErr, file] = await bridge.readProject(value['path'] as string);
			if (!isReadOk) {
				return { reply: failedJson({ code: readErr.code, command: name, message: readErr.message }) };
			}
			const [isLoadOk, loadErr] = cx.load(file.text, file.path);
			return { reply: isLoadOk ? json({ ok: true, file: file.path }) : failedJson({ code: loadErr.code, command: name, message: loadErr.message }) };
		}
		case 'project.save':
		case 'project.saveAs': {
			const path = name === 'project.saveAs' ? (value['path'] as string) : cx.$filePath.value;
			if (path == null) {
				return { reply: failedJson({ code: 'no-file', command: name, message: 'This project has no file yet. Use project.saveAs with a path, or ask the person where.' }) };
			}
			const isOtherFile = name === 'project.saveAs' && path !== cx.$filePath.value;
			if (isOtherFile && bridge != null && !(await bridge.confirmReplace(path))) {
				return { reply: failedJson({ code: 'file-exists', command: name, message: `The person kept ${path} rather than have it replaced, so nothing was saved.` }) };
			}
			const [isSaveOk, saveErr] = await cx.saveTo(path);
			return { reply: isSaveOk ? json({ ok: true, file: cx.$filePath.value }) : failedJson({ code: saveErr.code, command: name, message: saveErr.message }) };
		}
		case 'window.checkGuard':
			return { reply: json(await checkPageGuard()) };
		case 'project.listRecovered':
			return { reply: json({ ok: true, offers: cx.recovery?.$offers.value ?? [] }) };
		case 'project.restoreRecovered': {
			const isRestored = (await cx.recovery?.restore(value['id'] as string)) ?? false;
			return { reply: isRestored ? json({ ok: true, file: cx.$filePath.value, isDirty: cx.$isDirty.value }) : failedJson({ code: 'not-restored', command: name, message: 'That copy is gone, or the person kept what this window holds.' }) };
		}
		case 'catalog.reload': {
			const [isReloadOk, reloadErr] = await cx.reloadPacks();
			return { reply: isReloadOk ? json({ ok: true, packs: cx.$catalog.value.length, rejected: cx.$packLoads.value.filter((load) => load.pack == null) }) : failed(reloadErr.message) };
		}
		default:
			return { reply: failed(`There is no command \`${name}\``) };
	}
}

/** Taking a step of the person's back or forward can't bring back their closing a check, as that would sign for them */
function closesForPerson(before: TCore.Project, target: TCore.Project | null): boolean {
	return Object.entries(target?.dismissed ?? {}).some(([key, dismissal]) => dismissal.by === 'person' && before.dismissed[key]?.by !== 'person');
}

function refusePersonsClosure(command: string): TAgentToolReply {
	return failedJson({ code: 'persons-closure', command, message: "That step would close a check as the person's own, so only the person can take it.", changed: null });
}

function isProposal(finding: TCore.Finding): boolean {
	return finding.dismissal != null && !finding.isDismissed;
}

function commandFailure(error: TCommandError): TAgentToolReply {
	const command = projectCommands.get(error.command) ?? APP_COMMANDS.find((candidate) => candidate.name === error.command);
	const shape = error.code === 'invalid-input' && command != null ? { inputSchema: z.toJSONSchema(command.schema, { io: 'input' }) } : {};
	const similar = error.code === 'unknown-command' ? { similar: similarCommands(error.command), next: 'list_commands has them all.' } : {};
	return failedJson({ code: error.code, command: error.command, message: error.message, issues: error.issues, ...shape, ...similar, changed: null });
}

function similarCommands(name: string): string[] {
	const stem = name.split('.')[0] ?? name;
	const all = [...projectCommands.keys(), ...APP_COMMANDS.map((command) => command.name)];
	return all.filter((candidate) => candidate.startsWith(`${stem}.`)).slice(0, 12);
}

function checksAfter(before: TCore.Analysis | null, after: TCore.Analysis | null): unknown {
	if (after == null) {
		return { note: "The checks couldn't run on this project. get_state explains why." };
	}
	const open = after.findings.filter((finding) => !finding.isDismissed);
	const count = (severity: TCore.Severity): number => open.filter((finding) => finding.severity === severity).length;
	const known = new Set(before?.findings.map((finding) => finding.instanceKey));
	const fresh = before == null ? [] : open.filter((finding) => !known.has(finding.instanceKey));
	const now = new Set(after.findings.map((finding) => finding.instanceKey));
	const gone = before == null ? [] : before.findings.filter((finding) => !now.has(finding.instanceKey));
	const proposed = after.findings.filter(isProposal).length;
	return {
		error: count('error'),
		warning: count('warning'),
		notVerified: count('not-verified'),
		...(proposed > 0 ? { proposedDismissals: proposed } : {}),
		...(fresh.length > 0 ? { new: fresh.slice(0, 10).map(({ instanceKey, severity, title }) => ({ instanceKey, severity, title })) } : {}),
		...(gone.length > 0 ? { gone: gone.slice(0, 10).map(({ instanceKey, title }) => ({ instanceKey, title })) } : {})
	};
}

// MARK: - Preview

const SPreviewInput = z.strictObject({
	svg: z.string().min(1).optional(),
	// Loose, so a part's own `ports` can be passed as they are
	ports: z.array(z.looseObject({ x: z.number(), y: z.number() })).optional(),
	partId: SId.optional(),
	canvasId: SId.optional(),
	ids: z.array(SId).optional(),
	width: z.number().int().min(16).max(MAX_PREVIEW_WIDTH).optional()
});

async function preview(context: TToolContext, args: unknown): Promise<TToolOutcome> {
	const parsed = SPreviewInput.safeParse(args ?? {});
	if (!parsed.success) {
		return { reply: failed(z.prettifyError(parsed.error)) };
	}
	const { svg, ports, partId, canvasId, ids, width } = parsed.data;
	const pixelWidth = width ?? DEFAULT_PREVIEW_WIDTH;

	if (svg != null) {
		return previewSvg(context, withPortMarkers(svg, ports ?? []), pixelWidth, 'Your drawing, not saved yet. Ports show as rings, which the saved drawing leaves out.');
	}
	if (partId != null) {
		return previewPart(context, partId, pixelWidth);
	}

	const project = context.project.$document.value;
	const target = canvasId ?? context.view.activeCanvasId() ?? project.canvases[0]?.id;
	if (target == null) {
		return { reply: failed('This project has no canvas.') };
	}
	const frame = frameOf(project, target, ids ?? null);
	const canvas = context.renderer.canvasSvg(target, frame, project, pixelWidth);
	if (canvas == null) {
		return { reply: failed(`Canvas \`${target}\` isn't on screen, so it can't be captured. Ask the person to open it.`) };
	}
	return previewSvg(context, canvas, pixelWidth, `Canvas ${target}. One unit is one millimetre. Names, frames, sizes and notes show as they do at this zoom, so a larger width shows more of them.`);
}

async function previewSvg(context: TToolContext, svg: string, width: number, words: string): Promise<TToolOutcome> {
	const image = await context.renderer.rasterize(svg, width).catch((error: unknown) => String(error));
	if (typeof image === 'string') {
		return { reply: failed(`The drawing didn't render: ${image}`) };
	}
	const content: TAgentContent[] = [
		{ type: 'image', data: image.data, mimeType: 'image/png' },
		{ type: 'text', text: `${words} ${image.width} by ${image.height} pixels.` }
	];
	return { reply: { content, isError: false } };
}

function previewPart(context: TToolContext, partId: string, width: number): Promise<TToolOutcome> | TToolOutcome {
	const { project: cx } = context;
	const onList = cx.$document.value.parts[partId];
	const found = onList != null ? { definition: onList.definition, pack: cx.$catalog.value.find((pack) => pack.manifest.id === onList.origin?.packId) } : findInCatalog(cx.$catalog.value, partId);
	if (found == null) {
		return { reply: failed(`No part \`${partId}\` on the parts list or in the Catalog.`) };
	}
	const { definition, pack } = found;
	const art = definition.art != null ? pack?.art[definition.art] : null;
	if (art == null) {
		return { reply: failed(`\`${partId}\` has no drawing to show, so it draws as ${JSON.stringify(cx.$analysis.value?.looks[partId]?.state ?? 'a box')}.`) };
	}
	return previewSvg(context, withPortMarkers(art, definition.ports ?? []), width, `${definition.name}, with its ports as rings.`);
}

function findInCatalog(packs: TCore.Pack[], partId: string): { definition: TCore.PartDefinition; pack: TCore.Pack } | null {
	for (const pack of packs) {
		const definition = pack.parts.find((part) => part.id === partId);
		if (definition != null) {
			return { definition, pack };
		}
	}
	return null;
}

/** Rings where the ports land, on a copy. A drawing itself holds no port positions. */
export function withPortMarkers(svg: string, ports: { x: number; y: number }[]): string {
	if (ports.length === 0) {
		return svg;
	}
	const [, , width = 100, height = 100] = viewBoxOf(svg) ?? [];
	const radius = Math.max(Math.max(width, height) / 70, 0.5);
	const rings = ports.map(({ x, y }) => `<circle cx="${x}" cy="${y}" r="${radius}" fill="#ffffff" stroke="#cf2e1c" stroke-width="${radius / 2.5}"/>`).join('');
	return svg.replace(/<\/svg>\s*$/, `${rings}</svg>`);
}

function viewBoxOf(svg: string): number[] | null {
	const match = /viewBox\s*=\s*["']([^"']+)["']/.exec(svg);
	const numbers = match?.[1]?.split(/[\s,]+/).map(Number);
	return numbers?.length === 4 && numbers.every(Number.isFinite) ? numbers : null;
}

/** The box around what's on a canvas, or around `ids`, in millimetres. Null when there's nothing to frame. */
export function frameOf(project: TCore.Project, canvasId: string, ids: string[] | null): TBox | null {
	const boxes: TBox[] = [];
	const isChosen = (id: string): boolean => ids == null || ids.includes(id);
	for (const [id, placement] of Object.entries(project.placements)) {
		if (placement.canvasId === canvasId && isChosen(id)) {
			boxes.push(placementBox(project, placement));
		}
	}
	for (const [id, frame] of Object.entries(project.frames)) {
		if (frame.canvasId === canvasId && isChosen(id)) {
			boxes.push({ x: frame.x, y: frame.y, width: frame.width, height: frame.height });
		}
	}
	for (const [id, run] of Object.entries(project.runs)) {
		if (run.canvasId === canvasId && isChosen(id)) {
			boxes.push(...run.route.map(({ x, y }) => ({ x, y, width: 0, height: 0 })));
		}
	}
	for (const [id, note] of Object.entries(project.notes)) {
		if (note.canvasId === canvasId && isChosen(id)) {
			boxes.push({ x: note.x, y: note.y, width: UNKNOWN_SIZE_MM, height: 20 });
		}
	}
	if (boxes.length === 0) {
		return null;
	}
	const left = Math.min(...boxes.map((box) => box.x)) - FRAME_PADDING_MM;
	const top = Math.min(...boxes.map((box) => box.y)) - FRAME_PADDING_MM;
	const right = Math.max(...boxes.map((box) => box.x + box.width)) + FRAME_PADDING_MM;
	const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + FRAME_PADDING_MM;
	return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Where a placement sits. An unknown size gets the dashed box's room, which isn't a real size. */
export function placementBox(project: TCore.Project, placement: TCore.Placement): TBox {
	const body = project.parts[placement.partId]?.definition.body;
	const width = body?.width?.value ?? UNKNOWN_SIZE_MM;
	const height = body?.height?.value ?? UNKNOWN_SIZE_MM;
	const isSideways = placement.rotation % 2 === 1;
	return { x: placement.x, y: placement.y, width: isSideways ? height : width, height: isSideways ? width : height };
}

// MARK: - Replies

function json(value: unknown): TAgentToolReply {
	return { content: [{ type: 'text', text: JSON.stringify(value) }], isError: false };
}

function failed(message: string): TAgentToolReply {
	return { content: [{ type: 'text', text: message }], isError: true };
}

function failedJson(value: unknown): TAgentToolReply {
	return { content: [{ type: 'text', text: JSON.stringify(value) }], isError: true };
}
