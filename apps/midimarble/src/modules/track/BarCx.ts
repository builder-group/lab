import { createState } from 'feature-state';
import { acceptProposal, BUILD_STEP, displayPiece, PatternCanceledError, patternOfKind, patternOfPiece, propose, refusedProposal, workspaceProblems, type TExportPreflight, type TProposal, type TProposeDeps, isSuperseded, pieceForHit } from '@/modules/building';
import { type TProject, tieOf, toHitKey } from '@/modules/project';
import { type THitResult, type TResolvedPiece, type TSimulationResult } from '@/modules/simulation';
import type { StudioCx, TNotice } from '@/modules/studio';
import { acceptWords, askOf, barRows, barTargetOf, BUILD_ENTIRE, BUILD_UP_TO, defaultChoice, effectWords, frontierStop, isBadProposal, isOverBuilt, REBUILD, selectionOfStop, stopAfterAccept, stopBeside, targetContextKeys, targetHitKeys, targetKey, targetPatternIds, targetRevealIds, type TBarChoice, type TBarRow, type TBarStop, type TBarTarget } from './bar';
import { pastBuiltMark } from './past-built';

/** What a kind answered for the target and the track on show */
export interface TBarAnswer {
	kind: TBarChoice;
	/** Drawn at once from the note, or as soon as a Pattern's first fit says */
	shape: TResolvedPiece[];
	/** Null while it's asked */
	proposal: TProposal | null;
	/** From asking to the shape and to the answer, in milliseconds */
	shapeMs: number | null;
	answerMs: number | null;
}

export interface TBarState {
	target: TBarTarget | null;
	/** What a press lands; null when nothing is chosen */
	choice: TBarChoice | null;
	answers: Readonly<Record<string, TBarAnswer>>;
	/** The open dropdown, with the row the pointer or the arrows are on, -1 for none; that row's ghost shows */
	menu: { rows: TBarRow[]; index: number } | null;
	/** Presses made while the answer was on its way */
	queued: number;
	/** The status mark's popover is open: what's wrong, why, and what to do */
	isDetailsOpen: boolean;
}

/** Choices that change what stands here and are over once landed: the bar goes back to its default */
const DONE_ONCE: ReadonlySet<TBarChoice> = new Set(['flip', 'fix', 'remove']);

const EMPTY: TBarState = { target: null, choice: null, answers: {}, menu: null, queued: 0, isDetailsOpen: false };

/**
 * Where a kind is asked: a Pattern in the Pattern worker, which takes one at a time, everything else in the assists
 * workers. The lanes ask side by side, so a Platform never waits for a Curved Rail, and the dropdown's rows never wait
 * for Build Entire Track's step, which can take seconds. Each lane is its own line in the assists workers, whose newest
 * question of a kind replaces only a waiting one of the same line
 */
type TBarLane = 'step' | 'pattern' | 'quick';
const LANES: readonly TBarLane[] = ['step', 'quick', 'pattern'];

function laneOf(kind: TBarChoice): TBarLane {
	return kind === BUILD_STEP ? 'step' : patternOfKind(kind) != null ? 'pattern' : 'quick';
}

/**
 * The dropdown's rows are asked cheapest first, so the quick ones fill in first and the slow ones after. Measured on
 * two-marble Jingle Bells' open rests: a Switchback answers in 0.25 to 0.5 s, a Curved Rail in 0.55 to 0.85 s and up to
 * 2.8 s when it refuses, nearly all of it the fit's short trial runs
 */
const SLOWEST_LAST: readonly TBarChoice[] = ['switchback', 'zigzag', 'staircase', 'longRail'];

function askCost(kind: TBarChoice): number {
	return SLOWEST_LAST.indexOf(kind) + 1;
}

/**
 * The questions for one target on one track, one at a time in each lane: moving on or an edit makes a new one, and
 * what it answered stays kept for that note and track
 */
interface TBarSession {
	project: TProject;
	key: string;
	waiting: TBarChoice[];
	/** The lanes asking now */
	asking: Set<TBarLane>;
	/** The view has gone to it, once its run said where it is */
	isRevealed: boolean;
	/** Asked and given up on, as the dropdown closed: what's still on its way comes to nothing */
	stopped: Set<TBarChoice>;
}

/**
 * The floating bar: what it's about, what's chosen, and the hint from `propose`. Only moving between notes and choosing
 * happen here without an accept; every change to the track is an accepted proposal, one Undo step, exactly what the wall showed.
 */
export class BarCx {
	readonly $state = createState<TBarState>(EMPTY);
	/**
	 * When an accept last landed a new problem, anywhere on the track, so the status mark pulses once as the timeline's
	 * summary takes the new count; it outlives moving on, and is 0 again once the pulse is over
	 */
	readonly $pulsedAt = createState(0);
	/** The problems before the last accept, until its run is checked: more after it pulses the mark */
	private watching: { before: number; isBad: boolean } | null = null;

	private session: TBarSession | null = null;
	/** Projects whose first note the bar already went to, so it opens on a new track's first note once */
	private opened = new Set<string>();
	/** Where the bar stood for each Undo step it landed */
	private landedFrom = new Map<number, readonly string[]>();
	/** Every answer per track, target and kind: a track never changes, so coming back to a note or its dropdown answers at once */
	private kept = new WeakMap<TProject, Map<string, TProposal>>();

	constructor(private readonly studio: StudioCx) {}

	mount(): () => void {
		let future = this.studio.$history.get()?.future.length ?? 0;
		const unlisten = [
			this.studio.$selection.listen(() => this.sync()),
			this.studio.$history.listen(({ value }) => {
				const isUndo = (value?.future.length ?? 0) > future;
				future = value?.future.length ?? 0;
				this.sync();
				if (isUndo && value != null) this.backAfterUndo(value.groups.future[0]);
			}),
			this.studio.simulation.$result.listen(() => this.sync()),
			this.studio.$workspace.listen(() => this.sync()),
			this.studio.simulation.$problems.listen(({ value }) => this.pulseOnNewProblems(value))
		];
		this.sync();
		return () => {
			for (const stop of unlisten) stop();
			this.end();
		};
	}

	/** Whether a notice is about the note on show, so the bar says it: the report of an edit made right here */
	carriesNotice(notice: TNotice): boolean {
		return this.isShown && notice.progress == null && notice.revision != null && notice.revision === this.studio.project?.revision && notice.selection === this.studio.$selection.get();
	}

	/** Whether the bar has something to say and may show */
	get isShown(): boolean {
		return this.$state.get().target != null && this.studio.$workspace.get() === 'track' && !this.studio.$playing.get() && !this.studio.assist.isBuilding;
	}

	get answerOfChoice(): TBarAnswer | null {
		const { choice, answers } = this.$state.get();
		return choice != null ? (answers[choice] ?? null) : null;
	}

	/** The answer the wall shows: the row under the pointer's, or else what's chosen */
	get shownAnswer(): TBarAnswer | null {
		const { menu, answers } = this.$state.get();
		const row = menu?.rows[menu.index];
		if (row?.isChoice === true) return answers[row.id] ?? null;
		return this.answerOfChoice;
	}

	// MARK: - Where

	/** ◀ ▶: only moves. Nothing changes on the track */
	move(direction: 1 | -1): boolean {
		const project = this.studio.project;
		const { target } = this.$state.get();
		if (project == null || target == null) return false;
		const stop = stopBeside(project, target, direction);
		if (stop == null) return true;
		this.goTo(project, stop);
		return true;
	}

	/** Goes to a stop the bar names, such as the piece that sends the marble here */
	goToStop(stop: TBarStop): void {
		const project = this.studio.project;
		if (project != null) this.goTo(project, stop);
	}

	private goTo(project: TProject, stop: TBarStop): void {
		const selection = selectionOfStop(project, stop);
		this.studio.$selection.set(selection);
		const time = stop.kind === 'note' ? stop.time : stop.gap.from;
		if (!this.studio.$playing.get()) this.studio.seek(time);
	}

	/** An Undo of what the bar landed goes back to where it stood. Any other may leave it past what's built, and it goes back to where building goes on */
	private backAfterUndo(undoneStep: number | undefined): void {
		const project = this.studio.project;
		const { target } = this.$state.get();
		if (project == null) return;
		const stood = undoneStep != null ? this.landedFrom.get(undoneStep) : null;
		if (stood != null) {
			this.landedFrom.delete(undoneStep as number);
			this.studio.$selection.set([...stood]);
			return;
		}
		if (target == null || target.kind === 'notes' || target.stage !== 'pastBuilt') return;
		const stop = frontierStop(project, target.marbleId);
		if (stop != null) this.goTo(project, stop);
	}

	// MARK: - What

	/** Enter: lands what's chosen and moves on, or just moves on when nothing is. A press before the answer waits for it */
	enter(): void {
		const project = this.studio.project;
		const state = this.$state.get();
		const { target, choice, menu } = state;
		if (project == null) return;
		if (menu != null) {
			this.runRow(menu.rows[menu.index]);
			return;
		}
		if (target == null) {
			this.startBuilding(project);
			return;
		}
		if (choice == null) {
			this.move(1);
			return;
		}
		if (choice === BUILD_UP_TO) {
			void this.buildUpToHere();
			return;
		}
		const answer = state.answers[choice];
		if (answer?.proposal == null) {
			this.$state.set({ ...state, queued: state.queued + 1 });
			return;
		}
		this.acceptAnswer(answer.proposal);
	}

	/** With nothing selected Enter and N open the bar where building goes on */
	private startBuilding(project: TProject): void {
		for (const marble of project.marbles) {
			const stop = frontierStop(project, marble.id);
			if (stop != null) {
				this.goTo(project, stop);
				return;
			}
		}
		this.studio.notify('Every note already has a piece');
	}

	/** Lands exactly this proposal as one Undo step and goes on to the next stop */
	private acceptAnswer(proposal: TProposal): void {
		const project = this.studio.project;
		const { target, choice } = this.$state.get();
		if (project == null || target == null || choice == null) return;
		if (!proposal.commands.length) {
			// What's chosen doesn't fit this rest: what does is in the dropdown, and ▶ goes on without any
			if (target.kind === 'rest') this.openMenu();
			return;
		}
		const [isAccepted, , commands] = acceptProposal(project, proposal);
		if (!isAccepted) return;
		const label = acceptWords(project, target, choice, false, proposal).replace(/ · .*$/, '');
		const stood = this.studio.$selection.get();
		const before = problemCount(this.studio.simulation.$problems.get());
		if (!this.studio.simulation.landWorkedOut(commands, { label })) return;
		this.watching = before != null ? { before, isBad: isBadProposal(proposal) } : null;
		const step = this.studio.$history.get()?.groups.present;
		if (step != null) this.landedFrom.set(step, stood);
		if (target.kind === 'note' && choice !== 'remove') this.studio.audition(target.marbleId, project.marbles.find((marble) => marble.id === target.marbleId)?.hits.find((hit) => hit.id === target.hitId)?.pitch);
		const now = this.studio.project;
		if (now == null) return;
		this.goOnAfter(now, target, choice, proposal);
		// What was accepted anyway is said where the bar now stands: its mark turns red, the words in its popover. It pulses
		// once its run is checked, with the summary
		if (!isBadProposal(proposal)) return;
		this.studio.notify(effectWords(target, proposal) ?? proposal.words ?? 'This has a problem.', 'error', { revision: now.revision });
	}

	/**
	 * Once the run of an accept is checked: more problems than before it, anywhere, or one accepted anyway, pulse the mark
	 * once, the moment the timeline's summary shows the new count. One quiet place, no notice or popover of its own
	 */
	private pulseOnNewProblems(preflight: TExportPreflight): void {
		const watching = this.watching;
		const count = problemCount(preflight);
		if (watching == null || count == null) return;
		this.watching = null;
		if (count <= watching.before && !watching.isBad) return;
		this.pulse();
	}

	/** The mark and the timeline summary's dot pulse once: a new problem landed, by an accept or any edit */
	pulse(): void {
		const at = performance.now();
		this.$pulsedAt.set(at);
		setTimeout(() => {
			if (this.$pulsedAt.get() === at) this.$pulsedAt.set(0);
		}, PULSE_MS);
	}

	/** Where the bar goes once something landed: the same stop for what's done once, else the stop after what landed */
	private goOnAfter(now: TProject, target: TBarTarget, choice: TBarChoice, proposal: TProposal): void {
		// The bar stays where it was, back to its default; several notes whose pieces went send it to where building goes on,
		// so N and Return build from there rather than past the notes just cleared
		if (DONE_ONCE.has(choice)) {
			if (choice === 'remove' && target.kind === 'note') this.studio.$selection.set(selectionOfStop(now, target));
			if (choice === 'remove' && target.kind === 'notes') {
				const stop = frontierStop(now, target.marbleId);
				if (stop != null) this.goTo(now, stop);
				else this.studio.$selection.set(targetHitKeys(target));
			}
			return;
		}
		const stop = stopAfterAccept(now, target, proposal);
		if (stop != null) this.goTo(now, stop);
		else this.studio.$selection.set(selectionOfLast(now, proposal));
	}

	/**
	 * Build Up to Here: everything up to this note, and to the note before this rest, as one Undo step. The bar goes on
	 * to the next open note, past a Pattern that runs on beyond this one, or stays where building stopped
	 */
	private async buildUpToHere(): Promise<void> {
		const { target } = this.$state.get();
		const project = this.studio.project;
		if (target == null || project == null || target.kind === 'notes') return;
		const time = target.kind === 'note' ? target.time : target.gap.from;
		await this.studio.assist.buildUpTo(time);
		const now = this.studio.project;
		if (now == null) return;
		const stop = frontierStop(now, target.marbleId);
		if (stop != null) this.goTo(now, stop);
		else this.sync();
	}

	/**
	 * Chooses a kind: its hint shows, and the next press lands it. Build Entire Track's step, still being worked out when
	 * another kind is chosen, stops, so what was chosen never waits for it, and is asked again if it's chosen again
	 */
	choose(kind: TBarChoice): void {
		const state = this.$state.get();
		const step = state.answers[BUILD_STEP];
		const isStepDropped = kind !== BUILD_STEP && step != null && step.proposal == null;
		const answers = isStepDropped ? Object.fromEntries(Object.entries(state.answers).filter(([asked]) => asked !== BUILD_STEP)) : state.answers;
		this.$state.set({ ...state, choice: kind, answers, menu: null, queued: 0 });
		if (isStepDropped && this.session != null) {
			this.session.waiting = this.session.waiting.filter((asked) => asked !== BUILD_STEP);
			this.session.stopped.add(BUILD_STEP);
		}
		this.ask(kind, true);
	}

	/** Whether Flip applies: a plain platform at the end of what's built, where no later note depends on its direction */
	get canFlip(): boolean {
		const { target } = this.$state.get();
		return target?.kind === 'note' && target.isLastBuilt && target.group == null && target.piece?.type === 'platform';
	}

	/** Flip, from M, the right-click menu or the inspector: a hint in the bar like any other choice, landed on accept */
	flip(): boolean {
		if (!this.canFlip) return false;
		this.choose('flip');
		return true;
	}

	/** ⌫ while the bar shows: its Remove, a hint first, landed by Enter or a second ⌫. False when nothing stands here */
	remove(): boolean {
		const { target, choice } = this.$state.get();
		if (!this.isShown || target == null || !isOverBuilt(target)) return false;
		if (choice === 'remove') this.enter();
		else this.choose('remove');
		return true;
	}

	/** Fix and A on what stands here: a hint of what Fix would change, landed on accept. False when nothing stands here */
	fix(): boolean {
		const { target } = this.$state.get();
		if (!this.isShown || target == null || !isOverBuilt(target)) return false;
		this.choose('fix');
		return true;
	}

	/** The status mark's popover, opened and closed by a click on the mark; the dropdown closes for it */
	toggleDetails(): void {
		const state = this.$state.get();
		if (state.menu != null) this.closeMenu();
		this.$state.set({ ...this.$state.get(), isDetailsOpen: !state.isDetailsOpen });
	}

	/**
	 * What going to a problem selects: a live Pattern's piece by its note, as stepping onto it in the bar does, so Layers,
	 * the bar and the inspector all stand on that note rather than on the piece, its note and its Pattern at once
	 */
	issueSelection(ids: readonly string[]): string[] {
		const project = this.studio.project;
		const piece = ids.length === 1 ? project?.track.pieces.find((item) => item.id === ids[0]) : undefined;
		const tie = tieOf(piece);
		if (project == null || piece == null || tie?.kind !== 'plays' || patternOfPiece(project, piece.id) == null) return [...ids];
		return [toHitKey(tie.marbleId, tie.hitId)];
	}

	/** Opens the status popover on what the bar now stands on, as going to a problem from the summary does */
	openDetails(): void {
		const state = this.$state.get();
		if (state.target != null && !state.isDetailsOpen) this.$state.set({ ...state, menu: null, isDetailsOpen: true });
	}

	closeDetails(): void {
		const state = this.$state.get();
		if (state.isDetailsOpen) this.$state.set({ ...state, isDetailsOpen: false });
	}

	/** Esc: closes the popover or the dropdown, takes back what was chosen, drops waiting presses. False when there was nothing of the kind */
	escape(): boolean {
		const state = this.$state.get();
		if (state.isDetailsOpen) {
			this.closeDetails();
			return true;
		}
		if (state.menu != null) {
			this.closeMenu();
			return true;
		}
		if (state.queued > 0) {
			this.$state.set({ ...state, queued: 0 });
			return true;
		}
		const fallback = state.target != null ? defaultChoice(state.target) : null;
		if (state.choice === fallback) return false;
		this.$state.set({ ...state, choice: fallback });
		// Build Entire Track's step stopped when another kind was chosen, and is asked again
		if (fallback != null) this.ask(fallback, true);
		return true;
	}

	// MARK: - Dropdown

	toggleMenu(): void {
		if (this.$state.get().menu != null) this.closeMenu();
		else this.openMenu();
	}

	/** Opening it asks every other kind, one by one; they fill in as they finish */
	openMenu(): void {
		const project = this.studio.project;
		const state = this.$state.get();
		if (project == null || state.target == null) return;
		const openNotes = this.openNotes(project);
		const rows = barRows(project, state.target, openNotes);
		if (!rows.length) return;
		this.$state.set({ ...state, isDetailsOpen: false, menu: { rows, index: rows.findIndex((row) => row.id === state.choice) } });
		const kinds = rows.filter((row) => row.isChoice).map((row) => row.id);
		for (const kind of [...kinds].sort((a, b) => askCost(a) - askCost(b))) this.ask(kind, false);
	}

	closeMenu(): void {
		const state = this.$state.get();
		if (state.menu == null) return;
		const session = this.session;
		// What nobody is looking at stops, and is asked again if they look; the choice's own answer goes on
		const stopped = Object.values(state.answers).filter((answer) => answer.proposal == null && answer.kind !== state.choice);
		const answers = Object.fromEntries(Object.entries(state.answers).filter(([kind]) => !stopped.some((answer) => answer.kind === kind)));
		this.$state.set({ ...state, answers, menu: null });
		if (session == null) return;
		session.waiting = session.waiting.filter((kind) => kind === state.choice);
		for (const answer of stopped) session.stopped.add(answer.kind);
		if (stopped.length > 0) this.studio.patterns.cancelAsk();
	}

	/** The pointer or the arrows on a row: its ghost shows, and it's asked next */
	hoverRow(index: number): void {
		const state = this.$state.get();
		if (state.menu == null || state.menu.index === index) return;
		this.$state.set({ ...state, menu: { ...state.menu, index } });
		const row = state.menu.rows[index];
		const session = this.session;
		if (row?.isChoice === true && session?.waiting.includes(row.id) === true) session.waiting = [row.id, ...session.waiting.filter((kind) => kind !== row.id)];
	}

	runRow(row: TBarRow | undefined): void {
		if (row == null) return;
		// A row that doesn't fit is greyed out: it says why and does nothing
		if (row.isChoice && isRowRefused(this.$state.get().answers[row.id])) return;
		if (row.isChoice) {
			this.choose(row.id);
			return;
		}
		this.closeMenu();
		const { target } = this.$state.get();
		if (row.id === BUILD_ENTIRE) void this.studio.assist.buildTrack();
		if (row.id === REBUILD && target != null && target.kind !== 'rest') {
			const hitId = target.kind === 'note' ? target.hitId : target.hitIds[0];
			if (hitId != null) void this.studio.assist.buildTrack({ marbleId: target.marbleId, hitId });
		}
	}

	/** Arrow keys and Enter go to the open dropdown before anything else */
	handleMenuKey(event: KeyboardEvent): boolean {
		const { menu, answers } = this.$state.get();
		if (menu == null) return false;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			const step = event.key === 'ArrowDown' ? 1 : -1;
			const count = menu.rows.length;
			// Arrows pass over greyed-out rows, as in a macOS menu
			let index = menu.index;
			for (let tried = 0; tried < count; tried++) {
				index = (index + step + count) % count;
				const row = menu.rows[index];
				if (row != null && !(row.isChoice && isRowRefused(answers[row.id]))) break;
			}
			this.hoverRow(index);
			return true;
		}
		if (event.key === 'Enter') {
			this.runRow(menu.rows[menu.index]);
			return true;
		}
		if (event.key === 'Escape' || event.key === 'Tab') {
			this.closeMenu();
			return true;
		}
		return false;
	}

	/** Notes with no piece yet, on every marble */
	private openNotes(project: TProject): number {
		const tied = new Set(project.track.pieces.flatMap((piece) => {
			const tie = tieOf(piece);
			return tie?.kind === 'plays' ? [`${tie.marbleId}/${tie.hitId}`] : [];
		}));
		return project.marbles.reduce((sum, marble) => sum + marble.hits.filter((hit) => !tied.has(`${marble.id}/${hit.id}`)).length, 0);
	}

	// MARK: - The answers

	/** Keeps the bar on the selection and the track on show: a new target or an edit starts over, nothing else does */
	private sync(): void {
		const project = this.studio.project;
		if (project == null || this.studio.$workspace.get() !== 'track') {
			this.end();
			return;
		}
		this.openOnFirstNote(project);
		const target = barTargetOf(project, this.studio.$selection.get());
		const key = target != null ? targetKey(target) : null;
		const session = this.session;
		if (target == null || key == null) {
			this.end();
			return;
		}
		if (session?.project === project && session.key === key) {
			this.revealOnce(session, target);
			this.askChoice();
			return;
		}
		const state = this.$state.get();
		// An amend that lands the same pieces keeps a press waiting
		const isSameTarget = session?.key === key;
		this.studio.patterns.cancelAsk();
		const next: TBarSession = { project, key, waiting: [], asking: new Set(), isRevealed: isSameTarget, stopped: new Set() };
		this.session = next;
		// What was chosen by hand stays through an edit; the default follows the track, so past the built notes it's no more
		// once they're built. Flip, Fix and Remove are done once landed
		const isChosenByHand = state.target != null && state.choice !== defaultChoice(state.target) && !DONE_ONCE.has(state.choice ?? '');
		const choice = isSameTarget && isChosenByHand ? state.choice : defaultChoice(target);
		this.$state.set({ target, choice, answers: {}, menu: null, queued: isSameTarget ? state.queued : 0, isDetailsOpen: isSameTarget && state.isDetailsOpen });
		this.revealOnce(next, target);
		this.askChoice();
	}

	private end(): void {
		if (this.session == null && this.$state.get() === EMPTY) return;
		this.session = null;
		this.studio.patterns.cancelAsk();
		this.$state.set(EMPTY);
	}

	/**
	 * Brings the note above the bar, as soon as this track's run says where it is. Past what's built, the last built piece,
	 * with the note's mark when both fit. A press never pans again
	 */
	private revealOnce(session: TBarSession, target: TBarTarget): void {
		const result = this.currentResult(session.project);
		if (session.isRevealed || result == null) return;
		session.isRevealed = true;
		const mark = pastBuiltMark(session.project, result, target);
		// With nothing built yet, where building starts is the marble's release
		if (mark != null) this.studio.$reveal.set({ ids: [], point: mark.point, alsoIds: [mark.lastPieceId ?? target.marbleId], isReadable: true });
		// A note or a rest with the notes built around it and its Pattern as far as a readable zoom allows; several notes or a whole Pattern zoom out to fit, down to a floor
		else this.studio.$reveal.set({ ids: targetRevealIds(target), alsoIds: [...targetPatternIds(target), ...targetContextKeys(session.project, target)], isReadable: true, isWhole: target.kind === 'notes', isPattern: isWholePattern(target) });
	}

	/** A new track with nothing built starts on its first note, so the bar is there at once */
	private openOnFirstNote(project: TProject): void {
		if (this.opened.has(project.id) || this.studio.$selection.get().length > 0) return;
		const marble = project.marbles.find((item) => item.hits.length > 0);
		if (marble == null) return;
		this.opened.add(project.id);
		if (project.track.pieces.length > 0) return;
		const stop = frontierStop(project, marble.id);
		if (stop != null) this.studio.$selection.set(selectionOfStop(project, stop));
	}

	/** What's chosen is asked as soon as this track's run is there */
	private askChoice(): void {
		const { choice } = this.$state.get();
		if (choice != null && choice !== BUILD_UP_TO) this.ask(choice, true);
	}

	private currentResult(project: TProject): TSimulationResult | null {
		const simulation = this.studio.simulation;
		const result = simulation.$result.get();
		return result != null && !simulation.isPreviewing && result.revision === project.revision ? result : null;
	}

	private ask(kind: TBarChoice, isFirst: boolean): void {
		const session = this.session;
		const project = this.studio.project;
		const state = this.$state.get();
		if (session == null || project == null || state.answers[kind] != null || kind === BUILD_UP_TO) return;
		// An agent's own questions go first, as the workers keep only the newest of a kind
		if (this.studio.assist.isBuilding || this.studio.isInAgentStep) return;
		if (!session.waiting.includes(kind)) session.waiting = isFirst ? [kind, ...session.waiting] : [...session.waiting, kind];
		this.pump(session);
	}

	/** One question at a time in each lane, as the workers keep only the newest of a kind */
	private pump(session: TBarSession): void {
		const result = this.currentResult(session.project);
		if (result == null) return;
		for (const lane of LANES) void this.pumpLane(session, lane, result);
	}

	private async pumpLane(session: TBarSession, lane: TBarLane, result: TSimulationResult): Promise<void> {
		if (session.asking.has(lane)) return;
		session.asking.add(lane);
		while (session === this.session) {
			const kind = session.waiting.find((item) => laneOf(item) === lane);
			if (kind == null) break;
			session.waiting = session.waiting.filter((item) => item !== kind);
			await this.askOne(session, kind, result);
		}
		session.asking.delete(lane);
	}

	private async askOne(session: TBarSession, kind: TBarChoice, result: TSimulationResult): Promise<void> {
		const { target } = this.$state.get();
		const startedAt = performance.now();
		if (target == null) return;
		const write = (patch: Partial<TBarAnswer>): void => {
			// A question given up on writes nothing, so it's asked afresh when it's wanted again
			if (session !== this.session || session.stopped.has(kind)) return;
			const state = this.$state.get();
			const answer: TBarAnswer = { kind, shape: [], proposal: null, shapeMs: null, answerMs: null, ...state.answers[kind], ...patch };
			this.$state.set({ ...state, answers: { ...state.answers, [kind]: answer } });
		};
		const keptHere = this.kept.get(session.project) ?? new Map<string, TProposal>();
		this.kept.set(session.project, keptHere);
		const keptKey = `${session.key}/${kind}`;
		const known = keptHere.get(keptKey);
		const shape = known?.shown ?? shapeNow(session.project, result, target, kind);
		write({ shape, shapeMs: shape.length > 0 ? performance.now() - startedAt : null });
		const proposal =
			known ??
			(await this.answerOf(session, kind, target, result, (pieces) => {
				write({ shape: pieces, ...(this.$state.get().answers[kind]?.shapeMs == null ? { shapeMs: performance.now() - startedAt } : {}) });
			}));
		if (proposal == null) return;
		keptHere.set(keptKey, proposal);
		write({ proposal, answerMs: performance.now() - startedAt, ...(proposal.shown.length > 0 ? { shape: proposal.shown } : {}) });
		// The hint whole and where it sends the marble stay above the bar with the note
		if (session === this.session && this.$state.get().choice === kind && (proposal.nextDot != null || proposal.shown.length > 0)) this.studio.$reveal.set({ ids: targetRevealIds(target), ...(proposal.nextDot != null ? { point: proposal.nextDot } : {}), shape: proposal.shown, alsoIds: targetContextKeys(session.project, target), isReadable: true, isWhole: target.kind === 'notes', isPattern: isWholePattern(target) });
		const state = this.$state.get();
		if (session !== this.session || state.choice !== kind || state.queued === 0) return;
		// A press made before the answer takes it only if there's nothing it should have read first
		this.$state.set({ ...state, queued: proposal.status === 'fits' ? state.queued - 1 : 0 });
		if (proposal.status === 'fits') this.acceptAnswer(proposal);
	}

	private async answerOf(session: TBarSession, kind: TBarChoice, target: TBarTarget, result: TSimulationResult, onShape: (pieces: TResolvedPiece[]) => void): Promise<TProposal | null> {
		const { project } = session;
		// Each lane has its own line in the assists worker, so one lane's run never takes the place of the other's
		const base = this.studio.assist.proposeDeps({ isCanceled: () => session !== this.session || session.stopped.has(kind), line: `bar-${laneOf(kind)}` });
		if (base == null) return null;
		const deps: TProposeDeps = { ...base, pattern: (asked, ask) => this.studio.patterns.ask(asked, ask, onShape) };
		const ask = { ...askOf(project, target, kind) };
		// A note with an empty rest before it gets what a note gets: the rest was its own stop, with its own answer. So
		// does the plain piece at an empty rest, the marble falling through the silence
		const isAnyDot = (target.kind === 'note' && target.stage === 'open') || (target.kind === 'rest' && (kind === 'platform' || kind === BUILD_STEP));
		const options = { result, ...(isAnyDot ? { isAnyDot: true } : {}) };
		for (let isRetry = false; ; isRetry = true) {
			try {
				const proposal = await propose(project, ask, deps, options);
				return session.stopped.delete(kind) ? null : proposal;
			} catch (error) {
				if (session !== this.session || session.stopped.delete(kind)) return null;
				// Anything else is said as the answer, so the bar stops asking and presses made meanwhile are dropped
				if (!isSuperseded(error) && !(error instanceof PatternCanceledError)) {
					console.warn(error);
					return refusedProposal(project, result, ask, error instanceof Error ? error.message : String(error));
				}
				// Asked again once: what took its place was someone else's, and the note is still waiting for its answer
				if (isRetry) return null;
			}
		}
	}
}

/** How long the mark and the summary's dot pulse after an accept landed a new problem, in milliseconds */
const PULSE_MS = 900;

/** The problems the summary and the workspace counts read, once checked; null while the run is pending */
function problemCount(preflight: TExportPreflight): number | null {
	if (preflight.state !== 'checked') return null;
	const counts = workspaceProblems(preflight);
	return counts.track + counts.film;
}

/** A Pattern selected whole, which the wall frames with the hops between its notes */
function isWholePattern(target: TBarTarget): boolean {
	return target.kind === 'notes' && target.group != null;
}

/** Whether a dropdown row's answer says it doesn't fit here, so the row is greyed out with its reason */
export function isRowRefused(answer: TBarAnswer | undefined): boolean {
	return answer?.proposal?.status === 'refused';
}

/** The selection after the very last stop: what landed, so its Adjust is there */
function selectionOfLast(project: TProject, proposal: TProposal): string[] {
	const ids = proposal.pieces.map((piece) => piece.id).filter((id) => project.track.pieces.some((piece) => piece.id === id));
	return ids.length > 0 ? ids.slice(-1) : [];
}

/**
 * A platform's shape from the note alone, before any answer. Build Entire Track's step shows nothing until it says what
 * it chose, as its button reads Checking… until then
 */
function shapeNow(project: TProject, result: TSimulationResult, target: TBarTarget, kind: TBarChoice): TResolvedPiece[] {
	if (kind !== 'platform' || target.kind !== 'note') return [];
	const hit: THitResult | undefined = result.hits.find((item) => item.marbleId === target.marbleId && item.hitId === target.hitId);
	if (hit?.dot == null) return [];
	const guess = pieceForHit(project, hit, kind, 'bar-shape');
	const radius = project.marbles.find((marble) => marble.id === target.marbleId)?.radius;
	return [displayPiece(guess, { pose: { position: hit.dot, angle: guess.angle }, dot: hit.dot, velocity: hit.velocity }, radius)];
}
