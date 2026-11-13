import React from 'react';
import { assignCableTags, type DiagramDoc } from '@/modules/diagram';
import { tables, type StandardId } from '@/modules/electrical';
import { standardOf, useEngineStatus, validateDiagram } from '@/modules/engine';
import { generateSystem, listPartChoices, type PartChoices } from '../generate';
import { describeAdvisory, type DesignPlan, type PartRole, type PinnedPart, type SystemSpec } from '../plan';
import { changedAppliances } from './changedAppliances';
import { planFrom, type AnswerAction, type Design } from './design';
import { questionScope, type QuestionScope } from './framing';
import { ROLE_WORDS } from './parts';
import {
	buildQueue,
	currentQuestion,
	isFinished,
	isUnbuilt,
	leave,
	forgetOldSession,
	loadOldSession,
	sessionOf,
	withSession,
	markAnswered,
	reopen,
	resume,
	startSession,
	stepsOf,
	withAction,
	type Origin,
	type Question,
	type Session,
	type Step
} from './session';

/** A diagram still called what it was given, by default or by an earlier build, takes the new system's name. */
const AUTO_NAMED = /^(untitled diagram|\d+ V (lithium|AGM),|(campervan|boat|off-grid cabin|home backup) \d+ V )/i;
const CHECKS_RUN = 59;

export interface QuestionsEditor {
	doc: DiagramDoc;
	getDoc: () => DiagramDoc;
	apply: (update: (current: DiagramDoc) => DiagramDoc) => void;
	amend: (update: (current: DiagramDoc) => DiagramDoc) => void;
	historyEpoch?: number;
	name: string;
	setName: (name: string) => void;
	setSelection: (selection: { nodeIds: string[]; wireIds: string[] }) => void;
}

/** Whether what's on the canvas is still what the answers built. Sizes follow the wires, so they don't count. */
export function docSignature(doc: DiagramDoc): string {
	return JSON.stringify([
		doc.nodes.map((node) => [node.id, node.componentId, node.x, node.y, node.width, node.height, node.label]),
		doc.wires.map((wire) => [wire.id, wire.sourceNodeId, wire.sourcePortId, wire.targetNodeId, wire.targetPortId, wire.routingMode])
	]);
}

/** The role a pin-ignored advisory is about, by the plan's name for it. */
const ADVISORY_ROLES: Record<string, PartRole> = { bank: 'bank', inverter: 'inverter', acdc: 'acdc', dcdc: 'dcdc', mppt: 'mppt', array: 'panel', distributor: 'distributor', distributorFeed: 'feed' };

export interface Findings {
	safety: number;
	review: number;
	cables: number;
	protection: number;
	checks: number;
}

function findingsOf(doc: DiagramDoc): Findings {
	const issues = validateDiagram(doc);
	const isProtection = (type: string): boolean => type === 'fuse' || type === 'mcb';
	const slotted = doc.nodes.reduce((total, node) => total + ((node.data['fuses'] as { amp?: string }[] | undefined)?.filter((fuse) => fuse.amp && fuse.amp.trim() !== '').length ?? 0), 0);
	return {
		safety: issues.filter((issue) => issue.severity === 'safety').length,
		review: issues.filter((issue) => issue.severity === 'review').length,
		cables: doc.wires.filter((wire) => wire.wireSize != null && String(wire.wireSize).trim() !== '').length,
		protection: doc.nodes.filter((node) => isProtection(node.type)).length + slotted,
		checks: CHECKS_RUN
	};
}

export interface DesignQuestions {
	session: Session | null;
	isOpen: boolean;
	engineReady: boolean;
	design: Design | null;
	blockers: string[];
	spec: SystemSpec | null;
	systemName: string | null;
	steps: Step[];
	current: Question | null;
	/** What the current question is about on the canvas. */
	scope: QuestionScope | null;
	focusPart: (role: PartRole | null) => void;
	isBuilding: boolean;
	choices: PartChoices | null;
	findings: Findings | null;
	notes: { id: string; text: string; tone?: 'error' }[];
	advisories: string[];
	start: (origin?: Origin) => void;
	open: () => void;
	hide: () => void;
	update: (action: AnswerAction, options?: { answer?: Question; rebuild?: 'now' | 'later' }) => void;
	rebuildNow: () => void;
	answer: (question: Question) => void;
	reopen: (question: Question) => void;
	rebuild: () => void;
	exit: () => void;
	resume: () => void;
	forget: () => void;
	pin: (role: PartRole, part: PinnedPart | null, combo?: boolean, rebuild?: 'now' | 'later') => void;
	clearNote: (id: string) => void;
}

export function useDesignQuestions(props: { diagramId: string; editor: QuestionsEditor; standard: StandardId; loaded: boolean; onBuilt: (doc: DiagramDoc, wasEmpty: boolean) => void; onFinished: () => void; onSystemBuilt?: () => void; onRing?: (nodeIds: string[]) => void }): DesignQuestions {
	const { diagramId, editor, standard, loaded, onBuilt, onFinished, onSystemBuilt, onRing } = props;
	const engine = useEngineStatus();
	const engineReady = engine.state === 'ready';
	const [session, setSessionState] = React.useState<Session | null>(null);
	const [isOpen, setIsOpen] = React.useState(false);
	const [isBuilding, setIsBuilding] = React.useState(false);
	const [choices, setChoices] = React.useState<PartChoices | null>(null);
	const [findings, setFindings] = React.useState<Findings | null>(null);
	const [notes, setNotes] = React.useState<DesignQuestions['notes']>([]);
	const [advisories, setAdvisories] = React.useState<string[]>([]);
	const sessionRef = React.useRef<Session | null>(null);
	const forceRef = React.useRef(false);
	const ringNextRef = React.useRef(false);
	const [focusRole, setFocusRole] = React.useState<PartRole | null>(null);
	const propsRef = React.useRef({ editor, onBuilt, onFinished, onSystemBuilt, onRing });
	propsRef.current = { editor, onBuilt, onFinished, onSystemBuilt, onRing };

	// What's on the diagram is the session as last written from here. Anything else came from outside.
	const writtenRef = React.useRef<unknown>(undefined);

	const setSession = React.useCallback(
		(next: Session | null) => {
			sessionRef.current = next;
			setSessionState(next);
			writtenRef.current = next ?? undefined;
			propsRef.current.editor.amend((doc) => withSession(doc, next));
			forgetOldSession(diagramId);
		},
		[diagramId]
	);

	const addNote = (text: string, tone?: 'error') => setNotes((current) => [...current.filter((note) => note.text !== text), { id: `${Date.now()}-${current.length}`, text, ...(tone ? { tone } : {}) }]);

	const runBuild = React.useCallback(
		async (key: string): Promise<boolean> => {
			const before = sessionRef.current;
			if (!before) return true;
			const { editor: target, onBuilt: landed, onSystemBuilt: built } = propsRef.current;
			const forced = forceRef.current;
			forceRef.current = false;
			if (!forced) {
				if (before.regen === 'paused') return false;
				const doc = target.getDoc();
				const pristine = doc.nodes.length === 0 ? doc.wires.length === 0 : docSignature(doc) === before.baseline;
				if (!pristine) {
					setSession({ ...before, regen: 'paused' });
					addNote("You've changed the diagram, so I've stopped rebuilding it as you answer. Your answers still count.");
					return false;
				}
			}
			const spec = JSON.parse(key) as SystemSpec;
			let plan: DesignPlan;
			try {
				const shouldRing = ringNextRef.current;
				ringNextRef.current = false;
				const system = await generateSystem(spec, undefined, undefined, { zones: true });
				plan = system.plan;
				const current = target.getDoc();
				const { notes: _notes, ...rest } = current;
				const next: DiagramDoc = { ...rest, nodes: system.doc.nodes, wires: assignCableTags(system.doc.wires), settings: { ...current.settings, ...system.doc.settings }, dismissedIssueKeys: [] };
				const changed = shouldRing && current.nodes.length > 0 ? changedAppliances(current.nodes, next.nodes) : [];
				const wasEmpty = current.nodes.length === 0;
				if (wasEmpty || forced) target.apply(() => next);
				else target.amend(() => next);
				const name = sessionRef.current ? planFrom(sessionRef.current.answers, spec.standard).name : system.headline;
				if (AUTO_NAMED.test(target.name)) target.setName(name);
				target.setSelection({ nodeIds: [], wireIds: [] });
				landed(next, wasEmpty);
				if (changed.length > 0) propsRef.current.onRing?.(changed);
				built?.();
				setFindings(findingsOf(next));
				setAdvisories(system.advisories);
				const latest = sessionRef.current;
				if (!latest) return true;
				let updated: Session = { ...latest, headline: system.headline, buildError: null, baseline: docSignature(next), regen: 'auto' };
				const list = await listPartChoices(spec).catch(() => null);
				const fitted = list?.fitted ?? [];
				setChoices(list);
				for (const [role, part] of Object.entries(updated.answers.pins) as [PartRole, PinnedPart][]) {
					const here = fitted.find((candidate) => candidate.role === role);
					if (here && here.componentId === part.componentId && here.modelId === part.modelId) continue;
					if (!here && list) continue;
					const advisory = plan.advisories.find((candidate) => candidate.code === 'pin-ignored' && candidate.role && ADVISORY_ROLES[candidate.role] === role);
					addNote(advisory ? describeAdvisory(advisory, spec.brand) : `The ${ROLE_WORDS[role]} you chose doesn't fit this system, so one that does was fitted instead.`);
					updated = withAction(updated, { type: 'pin', role, part: null });
				}
				setSession({ ...(sessionRef.current ?? updated), headline: updated.headline, buildError: null, baseline: updated.baseline, regen: 'auto', answers: updated.answers });
			} catch (cause) {
				const message = cause instanceof Error ? cause.message : String(cause);
				const latest = sessionRef.current;
				if (latest) setSession({ ...latest, buildError: message });
				addNote(`That combination couldn't be built. ${message.replace(/\.$/, '')}. Change an answer to try another.`, 'error');
			}
			return true;
		},
		[setSession]
	);

	const queueRef = React.useRef<ReturnType<typeof buildQueue> | null>(null);
	queueRef.current ??= buildQueue((key) => runBuild(key), setIsBuilding);
	const queue = queueRef.current;

	const requestBuild = React.useCallback(
		(next: Session | null) => {
			if (!next || next.regen !== 'auto' || !engineReady) return;
			const plan = planFrom(next.answers, standard);
			if (plan.blockers.length === 0) queue.request(plan.key);
		},
		[engineReady, queue, standard]
	);

	// A session left on this diagram comes back as it was, paused if the drawing has moved on.
	const adopt = React.useCallback((saved: Session, doc: DiagramDoc): Session => {
		const drifted = saved.headline !== null && saved.regen === 'auto' && docSignature(doc) !== saved.baseline;
		const restored: Session = { ...saved, ...(drifted ? { regen: 'paused' as const } : {}), ...(isFinished(saved) ? { settled: true } : {}) };
		sessionRef.current = restored;
		setSessionState(restored);
		return restored;
	}, []);

	React.useEffect(() => {
		if (!loaded) return;
		const doc = propsRef.current.editor.getDoc();
		writtenRef.current = doc.designSession;
		const onDiagram = sessionOf(doc);
		const old = onDiagram ? null : loadOldSession(diagramId);
		if (!onDiagram && !old) return;
		const restored = adopt((onDiagram ?? old) as Session, doc);
		if (old) setSession(restored);
		if (!isFinished(restored)) setIsOpen(true);
	}, [adopt, diagramId, loaded, setSession]);

	// Restoring a version or taking another tab's copy brings its own session with it. Undo doesn't
	// take answers back: it changes the drawing, and the answers still stand.
	const storedSession = editor.doc.designSession;
	const historyEpoch = editor.historyEpoch;
	const seenEpochRef = React.useRef(historyEpoch);
	React.useEffect(() => {
		const isUndo = seenEpochRef.current !== historyEpoch;
		seenEpochRef.current = historyEpoch;
		if (!loaded || storedSession === writtenRef.current) return;
		if (isUndo) {
			const current = sessionRef.current;
			propsRef.current.editor.amend((doc) => withSession(doc, current));
			return;
		}
		writtenRef.current = storedSession;
		const doc = propsRef.current.editor.getDoc();
		const incoming = sessionOf(doc);
		if (incoming) adopt(incoming, doc);
		else {
			sessionRef.current = null;
			setSessionState(null);
			setIsOpen(false);
		}
	}, [adopt, historyEpoch, loaded, storedSession]);

	// The parts list isn't kept with the session, so it's worked out again on coming back.
	const specKey = React.useMemo(() => (session && engineReady ? planFrom(session.answers, standard).key : null), [session, engineReady, standard]);
	React.useEffect(() => {
		if (!isOpen || choices || isBuilding || !session?.headline || session.regen !== 'auto' || !specKey) return;
		let isCurrent = true;
		listPartChoices(JSON.parse(specKey) as SystemSpec)
			.then((list) => {
				if (isCurrent) setChoices(list);
			})
			.catch(() => undefined);
		return () => {
			isCurrent = false;
		};
	}, [isOpen, choices, isBuilding, session?.headline, session?.regen, specKey]);

	const finishIfDone = React.useCallback(
		(next: Session) => {
			if (!isFinished(next)) return;
			void queue.idle().then(() => {
				const latest = sessionRef.current;
				if (!latest || !isFinished(latest)) return;
				const { getDoc, amend } = propsRef.current.editor;
				setSession({ ...latest, settled: true });
				if (latest.regen !== 'paused' && latest.headline) {
					setAdvisories((list) => {
						if (list.length > 0) amend((current) => ({ ...current, notes: list }));
						return list;
					});
				}
				setFindings(findingsOf(getDoc()));
				if (latest.regen !== 'paused' && !isUnbuilt(latest)) propsRef.current.onFinished();
			});
		},
		[queue, setSession]
	);

	const start = React.useCallback(
		(origin: Origin = { kind: 'scratch' }) => {
			queue.reset();
			setChoices(null);
			setFindings(null);
			setNotes([]);
			setAdvisories([]);
			const doc = propsRef.current.editor.getDoc();
			const acVoltage = tables.standards[standardOf(doc)].defaultAcVoltage;
			const fresh = startSession(crypto.randomUUID(), origin, acVoltage);
			setSession(doc.nodes.length > 0 ? { ...fresh, regen: 'paused' } : fresh);
			setIsOpen(true);
			if (origin.kind === 'build' && doc.nodes.length === 0) requestBuild(fresh);
		},
		[queue, requestBuild, setSession]
	);

	const update = React.useCallback<DesignQuestions['update']>(
		(action, options = {}) => {
			const before = sessionRef.current;
			if (!before) return;
			if (action.type === 'addAppliance') ringNextRef.current = true;
			let next = withAction(before, action);
			if (options.answer) next = markAnswered(next, options.answer);
			setSession(next);
			if ((options.rebuild ?? 'now') === 'now') requestBuild(next);
			if (options.answer) finishIfDone(next);
		},
		[finishIfDone, requestBuild, setSession]
	);

	const answer = React.useCallback(
		(question: Question) => {
			const before = sessionRef.current;
			if (!before) return;
			const next = markAnswered(before, question);
			setSession(next);
			requestBuild(next);
			finishIfDone(next);
		},
		[finishIfDone, requestBuild, setSession]
	);

	const rebuildNow = React.useCallback(() => requestBuild(sessionRef.current), [requestBuild]);

	const rebuild = React.useCallback(() => {
		const current = sessionRef.current;
		if (!current) return;
		const plan = planFrom(current.answers, standard);
		if (plan.blockers.length > 0) return;
		forceRef.current = true;
		setNotes((list) => list.filter((note) => !note.text.startsWith("You've changed the diagram")));
		queue.request(plan.key, { force: true });
	}, [queue, standard]);

	const pin = React.useCallback<DesignQuestions['pin']>(
		(role, part, combo, rebuildWhen = 'now') => {
			update({ type: 'pin', role, part, ...(combo !== undefined ? { combo } : {}) }, { rebuild: rebuildWhen });
		},
		[update]
	);

	const design = React.useMemo(() => (session && engineReady ? planFrom(session.answers, standard) : null), [session, engineReady, standard]);

	return {
		session,
		isOpen,
		engineReady,
		design: design?.design ?? null,
		blockers: design?.blockers ?? [],
		spec: design?.spec ?? null,
		systemName: design?.name ?? null,
		steps: session ? stepsOf(session) : [],
		current: session ? currentQuestion(session) : null,
		scope: session ? questionScope(currentQuestion(session), choices?.fitted.map((part) => part.componentId) ?? [], focusRole ? (session.answers.pins[focusRole]?.componentId ?? choices?.fitted.find((part) => part.role === focusRole)?.componentId ?? null) : null) : null,
		focusPart: setFocusRole,
		isBuilding,
		choices,
		findings,
		notes,
		advisories,
		start,
		open: () => {
			if (sessionRef.current) setIsOpen(true);
			else start();
		},
		hide: () => setIsOpen(false),
		update,
		rebuildNow,
		answer,
		reopen: (question) => {
			const current = sessionRef.current;
			if (current) setSession(reopen(current, question));
		},
		rebuild,
		exit: () => {
			const current = sessionRef.current;
			if (current) setSession(leave(current));
		},
		resume: () => {
			const current = sessionRef.current;
			if (!current) return;
			const next = resume(current);
			setSession(next);
			finishIfDone(next);
		},
		forget: () => {
			setSession(null);
			setIsOpen(false);
			setChoices(null);
			setFindings(null);
			setNotes([]);
		},
		pin,
		clearNote: (id) => setNotes((list) => list.filter((note) => note.id !== id))
	};
}

