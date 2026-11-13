import { Err, Ok, type TResult } from 'tuple-result';
import type * as TCore from './core.gen';
import initWasm, * as wasm from './wasm/core.js';

/** Loads the WebAssembly module. Every other function here is synchronous after this. */
export async function initCore(): Promise<void> {
	await initWasm();
}

/** The same for tests, where the bytes come from the file system */
export function initCoreSync(bytes: BufferSource): void {
	wasm.initSync({ module: bytes });
}

export type TCoreResult<T> = TResult<T, TCore.ValidationIssue[]>;

type TEnvelope<T> = { ok: true; value: T } | { ok: false; issues: TCore.ValidationIssue[] };

function unwrap<T>(text: string): TCoreResult<T> {
	const envelope = JSON.parse(text) as TEnvelope<T>;
	return envelope.ok ? Ok(envelope.value) : Err(envelope.issues);
}

/** A new project with one canvas */
export function emptyProject(): TCore.Project {
	const [isProjectOk, projectErr, project] = unwrap<TCore.Project>(wasm.emptyProject());
	if (!isProjectOk) {
		throw new Error(`The core can't make an empty project: ${JSON.stringify(projectErr)}`);
	}
	return project;
}

export function parseProject(text: string): TCoreResult<TCore.Project> {
	return unwrap(wasm.parseProject(text));
}

/** The text to save, in a stable order */
export function serializeProject(project: TCore.Project): TCoreResult<string> {
	return unwrap(wasm.serializeProject(JSON.stringify(project)));
}

/** A pure function of the project and the loaded packs */
export function analyzeProject(project: TCore.Project, packs: TCore.Pack[]): TCoreResult<TCore.Analysis> {
	const result = unwrap<TCore.Analysis>(wasm.analyze(JSON.stringify(project), JSON.stringify(packs)));
	const [isOk, , analysis] = result;
	if (isOk) {
		handFixPartsOver(analysis);
	}
	return result;
}

/** Writes what these checks read now on their dismissals, so each can reopen when that has materially changed */
export function recordDismissals(project: TCore.Project, packs: TCore.Pack[], keys: string[]): TCoreResult<TCore.Project> {
	return unwrap<TCore.Project>(wasm.recordDismissals(JSON.stringify(project), JSON.stringify(packs), JSON.stringify(keys)));
}

/** A part many fixes bring comes once in `fixParts`, and each of those `part.add` commands gets it here */
function handFixPartsOver(analysis: TCore.Analysis): void {
	const fixes = [...analysis.findings.flatMap((finding) => [finding.fix, ...(finding.choices ?? [])]), ...analysis.suggestions.map((suggestion) => suggestion.fix)];
	for (const fix of fixes) {
		for (const command of fix?.commands ?? []) {
			const part = command.name === 'part.add' ? analysis.fixParts[String(command.input['id'])] : undefined;
			if (part != null) {
				Object.assign(command.input, part);
			}
		}
	}
}

export function buildPack(files: TCore.PackFiles): TCoreResult<TCore.Pack> {
	return unwrap(wasm.buildPack(JSON.stringify(files)));
}

export function settlePackLoads(loads: TCore.PackLoad[]): TCoreResult<TCore.PackLoad[]> {
	return unwrap(wasm.settlePackLoads(JSON.stringify(loads)));
}

/** What's wrong with a definition going onto the parts list */
export function validatePart(definition: TCore.PartDefinition): TCoreResult<null> {
	return unwrap(wasm.validatePart(JSON.stringify(definition)));
}

const partLooks = new WeakMap<TCore.PartDefinition, TCore.PartLook>();

/**
 * A part's look and whether it is true scale, for a catalog part or one on the parts list. The core decides, so the
 * canvas and the checks share one answer. Cached per definition object, as definitions are immutable.
 */
export function partLook(definition: TCore.PartDefinition): TCore.PartLook {
	const cached = partLooks.get(definition);
	if (cached != null) {
		return cached;
	}
	const [isLookOk, lookErr, look] = unwrap<TCore.PartLook>(wasm.partLook(JSON.stringify(definition)));
	if (!isLookOk) {
		throw new Error(`Not a part definition: ${JSON.stringify(lookErr)}`);
	}
	partLooks.set(definition, look);
	return look;
}
