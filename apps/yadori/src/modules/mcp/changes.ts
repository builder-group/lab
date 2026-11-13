import type { TCore } from '@/environment/core';

/** What one edit did, section by section. Only sections with a change are present. */
export interface TProjectChanges {
	parts?: TEntryChanges;
	placements?: TEntryChanges;
	frames?: TEntryChanges;
	groups?: TEntryChanges;
	runs?: TEntryChanges;
	joints?: TEntryChanges;
	notes?: TEntryChanges;
	canvases?: TEntryChanges;
	scenario?: true;
	conditions?: true;
	dismissed?: true;
}

export interface TEntryChanges {
	added: string[];
	removed: string[];
	changed: string[];
}

const KEYED_SECTIONS = ['parts', 'placements', 'frames', 'groups', 'runs', 'joints', 'notes'] as const;

/** Null when the two are the same project. Commands share what they don't touch, so identity settles most entries. */
export function diffProjects(before: TCore.Project, after: TCore.Project): TProjectChanges | null {
	if (before === after) {
		return null;
	}
	const changes: TProjectChanges = {};
	for (const section of KEYED_SECTIONS) {
		const entries = diffEntries(before[section], after[section]);
		if (entries != null) {
			changes[section] = entries;
		}
	}
	const canvases = diffEntries(Object.fromEntries(before.canvases.map((canvas) => [canvas.id, canvas])), Object.fromEntries(after.canvases.map((canvas) => [canvas.id, canvas])));
	if (canvases != null) {
		changes.canvases = canvases;
	}
	if (JSON.stringify(before.scenario) !== JSON.stringify(after.scenario)) {
		changes.scenario = true;
	}
	if (JSON.stringify(before.conditions) !== JSON.stringify(after.conditions)) {
		changes.conditions = true;
	}
	if (JSON.stringify(before.dismissed) !== JSON.stringify(after.dismissed)) {
		changes.dismissed = true;
	}
	return Object.keys(changes).length > 0 ? changes : null;
}

function diffEntries(before: Record<string, unknown>, after: Record<string, unknown>): TEntryChanges | null {
	if (before === after) {
		return null;
	}
	const added = Object.keys(after).filter((id) => !(id in before));
	const removed = Object.keys(before).filter((id) => !(id in after));
	const changed = Object.keys(after).filter((id) => id in before && before[id] !== after[id] && JSON.stringify(before[id]) !== JSON.stringify(after[id]));
	return added.length > 0 || removed.length > 0 || changed.length > 0 ? { added, removed, changed } : null;
}

const SECTION_NAMES: Record<string, [string, string]> = {
	parts: ['part', 'parts'],
	placements: ['placed part', 'placed parts'],
	frames: ['frame', 'frames'],
	groups: ['group', 'groups'],
	runs: ['connection', 'connections'],
	joints: ['joint', 'joints'],
	notes: ['note', 'notes'],
	canvases: ['canvas', 'canvases']
};

/** Plain words for a person, when the agent gave no label */
export function describeChanges(changes: TProjectChanges): string {
	const added: string[] = [];
	const edited: string[] = [];
	const removed: string[] = [];
	for (const [section, names] of Object.entries(SECTION_NAMES)) {
		const entries = changes[section as keyof TProjectChanges];
		if (entries == null || entries === true) {
			continue;
		}
		const count = (amount: number): string => `${amount} ${amount === 1 ? names[0] : names[1]}`;
		if (entries.added.length > 0) {
			added.push(count(entries.added.length));
		}
		if (entries.changed.length > 0) {
			edited.push(count(entries.changed.length));
		}
		if (entries.removed.length > 0) {
			removed.push(count(entries.removed.length));
		}
	}
	const clauses = [added.length > 0 ? `Added ${added.join(', ')}` : '', edited.length > 0 ? `Changed ${edited.join(', ')}` : '', removed.length > 0 ? `Removed ${removed.join(', ')}` : ''].filter(Boolean);
	if (clauses.length > 0) {
		return clauses.join('. ');
	}
	if (changes.conditions != null) {
		return 'Changed the conditions';
	}
	return changes.scenario != null ? 'Changed the simulation' : 'Changed the checks';
}
