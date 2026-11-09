import { createState } from 'feature-state';
import { canSplitSong, hasParts } from '@/modules/music';
import type { TProject } from '@/modules/project';
import type { TSimulationResult } from '@/modules/simulation';
import type { StudioCx, TWorkspace } from './StudioCx';

/**
 * First-run hints: at most three one-line hints, each shown once, where the next step is. A hint opens when its
 * step becomes possible, counts as seen once it is on screen, and closes by itself when its step is done.
 */
export class HintsCx {
	/** The hint that should show now; the hint layer draws it once its anchor is on screen */
	readonly $open = createState<THintId | null>(null);
	/** Hints that were shown or whose step was done, remembered across launches */
	readonly $seen = createState<THintId[]>(readSeen());

	constructor(private readonly studio: StudioCx) {}

	mount(): () => void {
		const { studio } = this;
		const evaluate = (): void => this.evaluate();
		const stops = [
			studio.$history.listen(evaluate),
			studio.simulation.$result.listen(evaluate),
			studio.$workspace.listen(evaluate),
			// A hint belongs to the project it was opened for
			studio.$path.listen(() => {
				this.$open.set(null);
				evaluate();
			}),
			this.$seen.listen(({ value }) => writeSeen(value))
		];
		return () => {
			for (const stop of stops) stop();
		};
	}

	/** Called by the hint layer when the hint is on screen */
	markSeen(id: THintId): void {
		if (!this.$seen.get().includes(id)) this.$seen.set([...this.$seen.get(), id]);
	}

	/** Reset Hints: every hint can show again */
	reset(): void {
		this.$open.set(null);
		this.$seen.set([]);
		this.evaluate();
	}

	private evaluate(): void {
		const project = this.studio.project;
		if (project == null) {
			this.$open.set(null);
			return;
		}
		const facts = hintFacts(project, this.studio.$history.get()?.past.length ?? 0, this.studio.simulation.$result.get(), this.studio.$workspace.get());
		const next = stepHints({ open: this.$open.get(), seen: this.$seen.get() }, facts);
		if (next.seen !== this.$seen.get()) this.$seen.set(next.seen);
		if (next.open !== this.$open.get()) this.$open.set(next.open);
	}
}

export type THintId = 'split' | 'tap' | 'film';

/** One line each, in the words of `docs/words.md` (sentence case, no period) */
export const hintTexts: Record<THintId, string> = {
	split: 'Right-click the song to split it into parts',
	tap: 'Press T to add a note at the playhead, or play and tap along with T',
	film: 'Switch to Film to choose a theme and export'
};

/** What the hints depend on, read from the open project and its latest run */
export interface THintFacts {
	hasSong: boolean;
	// A recording that could be split into parts: one with its file, not split yet
	hasRecordingToSplit: boolean;
	// A song is split into parts
	hasParts: boolean;
	// Any marble has a hit
	hasHits: boolean;
	workspace: TWorkspace;
	// Edits made since the project opened
	editCount: number;
	// Every hit has a platform and is on time
	isAllOnTime: boolean;
}

export interface THintState {
	open: THintId | null;
	seen: THintId[];
}

function hintFacts(project: TProject, editCount: number, result: TSimulationResult | null, workspace: TWorkspace): THintFacts {
	const isCurrent = result != null && result.revision === project.revision;
	const hits = isCurrent ? result.hits : [];
	return {
		hasSong: project.songs.some((song) => song.path != null),
		hasRecordingToSplit: project.songs.some(canSplitSong),
		hasParts: project.songs.some(hasParts),
		hasHits: project.marbles.some((marble) => marble.hits.length > 0),
		workspace,
		editCount,
		isAllOnTime: hits.length > 0 && hits.every((hit) => hit.status === 'onTime')
	};
}

/**
 * The next hint state. The open hint closes when its step is done: splitting once a song has parts or a marble has a hit,
 * tapping once a marble has a hit or a song is split, Film once Film is open. Then the next unseen hint whose step is possible opens:
 * splitting while a fresh recording has no notes on a marble yet, tapping while a song has no hits yet and isn't split,
 * Film after the first edit that leaves every hit on time. An imported MIDI file needs none: its first note opens
 * selected, and the bar says the next step.
 */
export function stepHints(state: THintState, facts: THintFacts): THintState {
	let { open, seen } = state;
	if (open != null && isStepDone(open, facts)) {
		seen = seen.includes(open) ? seen : [...seen, open];
		open = null;
	}
	if (open != null) return { open, seen };
	return { open: hintOrder.find((id) => !seen.includes(id) && canOpen(id, facts)) ?? null, seen };
}

const hintOrder: THintId[] = ['split', 'tap', 'film'];

function isStepDone(id: THintId, facts: THintFacts): boolean {
	switch (id) {
		case 'split':
			return facts.hasParts || facts.hasHits;
		// A split song's next step is handing its notes over
		case 'tap':
			return facts.hasHits || facts.hasParts;
		case 'film':
			return facts.workspace === 'film';
	}
}

function canOpen(id: THintId, facts: THintFacts): boolean {
	if (facts.workspace !== 'track') return false;
	switch (id) {
		case 'split':
			return facts.hasRecordingToSplit && !facts.hasHits;
		case 'tap':
			return facts.hasSong && !facts.hasHits && !facts.hasParts;
		case 'film':
			return facts.isAllOnTime && facts.editCount > 0;
	}
}

const HINTS_KEY = 'midimarble-v4:hints-seen';

function readSeen(): THintId[] {
	try {
		const stored = JSON.parse(localStorage.getItem(HINTS_KEY) ?? '[]') as unknown;
		return Array.isArray(stored) ? hintOrder.filter((id) => stored.includes(id)) : [];
	} catch {
		return [];
	}
}

function writeSeen(seen: THintId[]): void {
	try {
		localStorage.setItem(HINTS_KEY, JSON.stringify(seen));
	} catch {
		// Storage can be unavailable; hints then show again on the next launch
	}
}
