// The guided tour's progress and targets.
// Progress is local, and the last task saves locally.

export type TourTask = 'cable' | 'fuse' | 'checks' | 'save';
export type TourLevel = 'diy' | 'pro';

export const TOUR_TASKS: { id: TourTask; title: string; topic: string }[] = [
	{ id: 'cable', title: 'See why a cable is the size it is', topic: 'Cables' },
	{ id: 'fuse', title: 'Find the fuse that protects the battery cable', topic: 'Fuses' },
	{ id: 'checks', title: 'Open System Checks', topic: 'System Checks' },
	{ id: 'save', title: 'Save your diagram', topic: 'Save' }
];
export const TOUR_ORDER = TOUR_TASKS.map((task) => task.id);

export interface TourRecord {
	v: 1;
	diagramId: string | null;
	startedAt: number;
	done: TourTask[];
	started: boolean;
	skipped: boolean;
	/** Someone said no: the tour stays out of the way until they ask for it from the menu. */
	dismissed: boolean;
	finishedAt: number | null;
}

const RECORD_KEY = 'wireframe.learn-tour.v1:local';
const LEVEL_KEY = 'wireframe.learn-level.v1';
const CANDIDATE_KEY = 'wireframe.learn-tour.candidate.v1';

export function newTourRecord(diagramId: string | null, now = Date.now()): TourRecord {
	return { v: 1, diagramId, startedAt: now, done: [], started: false, skipped: false, dismissed: false, finishedAt: null };
}

export function readTourRecord(): TourRecord | null {
	try {
		const text = localStorage.getItem(RECORD_KEY);
		if (!text) return null;
		const parsed = JSON.parse(text) as Partial<TourRecord> | null;
		if (parsed?.v !== 1) return null;
		return { ...newTourRecord(parsed.diagramId ?? null, parsed.startedAt), ...parsed, done: (parsed.done ?? []).filter((task) => TOUR_ORDER.includes(task)) };
	} catch {
		return null;
	}
}

export function writeTourRecord(record: TourRecord): void {
	try {
		localStorage.setItem(RECORD_KEY, JSON.stringify(record));
	} catch {
		// The tour just starts over next time.
	}
}

export function readTourLevel(): TourLevel | null {
	try {
		const level = localStorage.getItem(LEVEL_KEY);
		return level === 'diy' || level === 'pro' ? level : null;
	} catch {
		return null;
	}
}

export function writeTourLevel(level: TourLevel | null): void {
	try {
		if (level) localStorage.setItem(LEVEL_KEY, level);
		else localStorage.removeItem(LEVEL_KEY);
	} catch {
		// Asked again next time.
	}
}

/** A diagram someone has just had built for them is the one the tour is about. */
export function offerTourOn(diagramId: string): void {
	try {
		if (!localStorage.getItem(RECORD_KEY)) localStorage.setItem(CANDIDATE_KEY, diagramId);
	} catch {
		// No tour, then.
	}
}

/**
 * The tour is for someone new with no diagrams yet, on the first design they have built for them.
 * "New" is having drawn nothing else.
 */
export function offerTourOnFirstDiagram(diagramId: string, diagrams: { id: string; doc: { nodes: unknown[] } }[]): void {
	if (diagrams.some((diagram) => diagram.id !== diagramId && diagram.doc.nodes.length > 0)) return;
	offerTourOn(diagramId);
}

/** Someone started drawing by hand or closed the new-diagram choices, so the tour won't be offered later. */
export function forgoTour(): void {
	if (!readTourRecord()) writeTourRecord({ ...newTourRecord(null), dismissed: true });
}

export function isTourOffered(diagramId: string): boolean {
	try {
		return localStorage.getItem(CANDIDATE_KEY) === diagramId;
	} catch {
		return false;
	}
}

export function clearTourOffer(): void {
	try {
		localStorage.removeItem(CANDIDATE_KEY);
	} catch {
		// Nothing to clear.
	}
}

export const nextTask = (done: TourTask[]): TourTask | null => TOUR_ORDER.find((task) => !done.includes(task)) ?? null;

/** Marks a task done. Doing them out of order still counts each once. */
export function markDone(record: TourRecord, task: TourTask, now = Date.now()): TourRecord {
	if (record.done.includes(task) || record.finishedAt) return record;
	const done = TOUR_ORDER.filter((candidate) => candidate === task || record.done.includes(candidate));
	return { ...record, done, started: true, finishedAt: done.length === TOUR_ORDER.length ? now : null };
}
