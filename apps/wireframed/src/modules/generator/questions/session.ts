import type { DiagramDoc } from '@/modules/diagram/types';
import { initialAnswers, reduceAnswers, type AnswerAction, type Answers, type BuildType } from './design';

export type Question = 'build' | 'appliances' | 'charging' | 'sizing' | 'brand';
export const QUESTIONS: Question[] = ['build', 'appliances', 'charging', 'sizing', 'brand'];
export const QUESTION_LABELS: Record<Question, string> = { build: 'Build', appliances: 'Appliances', charging: 'Charging', sizing: 'System', brand: 'Parts' };
export const QUESTION_PROMPTS: Record<Question, string> = {
	build: 'What are you building?',
	appliances: 'What will you run? Your appliances size the batteries, the solar and the inverter.',
	charging: 'How will you charge the batteries?',
	sizing: 'Your system, sized from your appliances with the calculators. Change anything you like.',
	brand: 'Which parts should it be built from?'
};

export type Origin = { kind: 'build'; buildType: BuildType } | { kind: 'scratch' };

export interface Session {
	id: string;
	origin: Origin;
	answers: Answers;
	answered: Question[];
	reopened: Question[];
	settled: boolean;
	/** `paused` stops following the answers, because the diagram was changed by hand. */
	regen: 'auto' | 'paused';
	exited: boolean;
	pausedAt: Question | null;
	headline: string | null;
	buildError: string | null;
	baseline: string | null;
}

export function startSession(id: string, origin: Origin, acVoltage: number): Session {
	const initial = initialAnswers(acVoltage);
	return {
		id,
		origin,
		answers: origin.kind === 'build' ? reduceAnswers(initial, { type: 'buildType', buildType: origin.buildType }) : initial,
		answered: [],
		reopened: [],
		settled: false,
		regen: 'auto',
		exited: false,
		pausedAt: null,
		headline: null,
		buildError: null,
		baseline: null
	};
}

const isAnsweredAtStart = (session: Session, question: Question): boolean => question === 'build' && session.origin.kind === 'build';

/** What's still to ask. */
export function remaining(session: Session): Question[] {
	return QUESTIONS.filter((question) => {
		if (session.answered.includes(question)) return false;
		if (session.reopened.includes(question)) return true;
		return !session.settled && !isAnsweredAtStart(session, question);
	});
}

export const currentQuestion = (session: Session): Question | null => (session.exited ? null : (remaining(session)[0] ?? null));
export const isFinished = (session: Session): boolean => remaining(session).length === 0;
export const isUnbuilt = (session: Session): boolean => session.regen !== 'paused' && (!!session.buildError || session.headline === null);

export interface Step {
	question: Question;
	label: string;
	state: 'current' | 'todo' | 'done';
}

export function stepsOf(session: Session): Step[] {
	const todo = remaining(session);
	const current = currentQuestion(session);
	return QUESTIONS.map((question) => ({ question, label: QUESTION_LABELS[question], state: question === current ? 'current' : todo.includes(question) ? 'todo' : 'done' }));
}

const without = <T,>(list: T[], item: T): T[] => list.filter((other) => other !== item);

export const markAnswered = (session: Session, question: Question): Session => ({
	...session,
	answered: session.answered.includes(question) ? session.answered : [...session.answered, question],
	reopened: without(session.reopened, question)
});

/** Goes back to a question, keeping what's answered after it. */
export const reopen = (session: Session, question: Question): Session => ({
	...session,
	exited: false,
	answered: QUESTIONS.filter((other) => other !== question && (session.answered.includes(other) || session.reopened.includes(other))),
	reopened: [question]
});

export const withAction = (session: Session, action: AnswerAction): Session => ({ ...session, answers: reduceAnswers(session.answers, action) });

export const leave = (session: Session): Session => ({ ...session, exited: true, pausedAt: currentQuestion(session) });

export const resume = (session: Session): Session => ({ ...session, exited: false, pausedAt: null });

/** How many of the questions are settled, counting a build type chosen before they started. */
export const answeredCount = (session: Session): number => QUESTIONS.length - remaining(session).length;

/** The session kept on a diagram, so JSON, versions and copies carry it. */
export function sessionOf(doc: DiagramDoc): Session | null {
	const stored = doc.designSession as Partial<Session> | undefined;
	return stored && Array.isArray(stored.answered) && stored.answers ? (stored as Session) : null;
}

export function withSession(doc: DiagramDoc, session: Session | null): DiagramDoc {
	const { designSession: _old, ...rest } = doc;
	return session ? { ...rest, designSession: session } : rest;
}

const STORE_PREFIX = 'wireframe-design-questions:';

/** Where sessions were kept before they moved onto the diagram. Read once and moved across. */
export function loadOldSession(diagramId: string): Session | null {
	try {
		const raw = localStorage.getItem(`${STORE_PREFIX}${diagramId}`);
		return raw ? (JSON.parse(raw) as Session) : null;
	} catch {
		return null;
	}
}

export function forgetOldSession(diagramId: string): void {
	try {
		localStorage.removeItem(`${STORE_PREFIX}${diagramId}`);
	} catch {
		// Nothing reads it once the diagram has its own copy.
	}
}

export interface BuildQueue {
	request: (key: string, options?: { force?: boolean }) => void;
	idle: () => Promise<void>;
	reset: () => void;
}

/**
 * Runs one build at a time. Asking during a build keeps only the newest ask, so typing doesn't
 * queue a build per key, and a key already built is skipped unless forced.
 */
export function buildQueue(run: (key: string) => Promise<boolean>, onBusy?: (busy: boolean) => void): BuildQueue {
	let running = false;
	let next: { key: string; force: boolean } | null = null;
	let built: string | null = null;
	let waiting: (() => void)[] = [];
	let epoch = 0;
	const go = async (key: string): Promise<void> => {
		const started = epoch;
		running = true;
		onBusy?.(true);
		let ok = false;
		try {
			ok = await run(key);
		} catch {
			ok = true;
		}
		if (started !== epoch) {
			onBusy?.(false);
			return;
		}
		if (ok) built = key;
		running = false;
		const queued = next;
		next = null;
		if (queued && (queued.force || queued.key !== built)) {
			void go(queued.key);
			return;
		}
		onBusy?.(false);
		const done = waiting;
		waiting = [];
		for (const resolve of done) resolve();
	};
	return {
		request(key, options) {
			const force = options?.force === true;
			if (running) {
				next = { key, force: force || (next?.force ?? false) };
				return;
			}
			if (force || key !== built) void go(key);
		},
		idle() {
			return running ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve();
		},
		reset() {
			epoch += 1;
			running = false;
			built = null;
			next = null;
			const done = waiting;
			waiting = [];
			for (const resolve of done) resolve();
		}
	};
}
