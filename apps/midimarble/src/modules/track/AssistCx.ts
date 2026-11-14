import { createState } from 'feature-state';
import { Err, Ok, type TResult } from 'tuple-result';
import { applyProjectCommands, createId, type TPiece, type TProject, type TProjectCommand, formatTime, parseHitKey, toHitKey, tieOf } from '@/modules/project';
import { layoutOf, type THitResult, type TSimulationResult } from '@/modules/simulation';
import { acceptProposal, findStepTarget, propose, type TPatternKind, type TProposal, type TProposeAsk, type TProposeDeps, hitOwners, release, changedPieces, editCommands, withEditAnswer, attentionOf, checkRun, problemSummary, buildTrack, type TBuildGapPreference, type TBuildOutcome, type TBuildProgress, type TBuildTrackDeps, addedProblems, brokenHits, fixHelps, fixMessage, fixWorseWords, fixPiece, fixTrack, hasFixes, type TFixDeps, type TFixOutcome, findBowl, createEstimate, newlyBroken, isSuperseded, pieceForHit, createPatternClient, type TPatternClient } from '@/modules/building';
import type { StudioCx } from '@/modules/studio';
import { unreachableActions } from './unreachable-fixes';
import { commitAtHit, selectedPieceIds } from './step-loop';

/** How long Fix tries to bring a marble back to pieces waiting behind a break, before it says it can't */
const FIX_HELD_BUDGET_MS = 10000;

const DEGREE = Math.PI / 180;
/** Proposals kept for an agent to accept */
const KEPT_PROPOSALS = 16;

/**
 * Owns the assists: placing a piece at a clicked dot, an agent's proposals, Build Entire Track, Fix and Add Bowl. Every
 * question goes to the assist worker with the newest project, so the canvas never waits on a search, and answers for an
 * older revision are dropped.
 */
export class AssistCx {
	/** What an agent was offered, which it may accept while the track stands */
	private readonly proposals = new Map<string, TProposal>();

	constructor(private readonly studio: StudioCx) {}

	mount(): () => void {
		this.forget();
		let projectId = this.studio.project?.id;
		const unlisten = [
			this.studio.simulation.$result.listen(() => this.reportBroken()),
			this.studio.$history.listen(({ value }) => {
				// What was offered belongs to the project that asked, whatever its revision
				if (value?.present.id !== projectId) {
					projectId = value?.present.id;
					this.forget();
				}
			})
		];
		// The run shown at mount is what the first edit is compared with
		this.reportBroken();
		return () => {
			for (const stop of unlisten) stop();
			this.forget();
		};
	}

	/** What the canvas's edits built up, which the next time Track opens starts without. A run under way goes on */
	private forget(): void {
		this.$lastBuild.set(null);
		this.baseline = null;
		this.lastGood.clear();
		this.lastGoodProjectId = null;
		this.lastFixRevision = null;
	}

	// MARK: - Placing

	/** Places a piece at an open hit, as one undo step. Platforms and windmills wait for Auto place's angle; with none it says why and places nothing. */
	async place(hit: THitResult, type: string): Promise<void> {
		this.isPlacing = true;
		try {
			await this.placeNow(hit, type);
		} finally {
			this.isPlacing = false;
		}
	}

	private isPlacing = false;

	private async placeNow(hit: THitResult, type: string): Promise<void> {
		const project = this.studio.project;
		const client = this.studio.simulation.assists;
		if (project == null || hit.dot == null) return;
		const layout = layoutOf(type);
		const id = createId('piece');
		if (client == null || layout === 'path' || layout === 'tube') {
			commitAtHit(this.studio, hit, pieceForHit(project, hit, type, id));
			return;
		}
		const deps = this.proposeDeps();
		if (deps == null) return;
		const ask = { marbleId: hit.marbleId, hitIds: [hit.hitId], kind: type, settings: { pieceId: id } };
		const known = this.currentResult();
		const options = { isAnyDot: true, ...(known != null ? { result: known } : {}) };
		const asked = (): Promise<TProposal | { failed: unknown }> => propose(project, ask, deps, options).catch((error: unknown) => ({ failed: error }));
		let answer = await asked();
		// A newer request replaced this one in the queue, not an answer about this hit
		if ('failed' in answer && isSuperseded(answer.failed)) answer = await asked();
		// Another edit since: this answer is about a track that no longer stands
		if (this.studio.project !== project) return;
		if ('failed' in answer) {
			this.explainNoTilt(hit, type, answer.failed);
			return;
		}
		const piece = answer.pieces[0];
		if (piece == null) {
			this.explainNoTilt(hit, type, new Error(answer.words ?? ''));
			return;
		}
		const [isAccepted, , commands] = acceptProposal(project, answer);
		if (!isAccepted || !commitAtHit(this.studio, hit, piece, commands)) return;
		// It stays placed, as a person may want it: nothing lands without saying so
		if (answer.status === 'problems' && answer.words != null) this.studio.notifyEdit(`Placed. ${answer.words}`);
	}

	/** `propose` for an agent: its answer stays to be accepted */
	async proposeFor(ask: TProposeAsk): Promise<TProposal | null> {
		const project = this.studio.project;
		const deps = this.proposeDeps();
		if (project == null || deps == null) return null;
		const proposal = await propose(project, ask, deps, this.currentResult() != null ? { result: this.currentResult() as TSimulationResult } : {});
		this.proposals.set(proposal.id, proposal);
		// The newest are what an agent is comparing
		for (const id of [...this.proposals.keys()].slice(0, Math.max(0, this.proposals.size - KEPT_PROPOSALS))) this.proposals.delete(id);
		return proposal;
	}

	/** Lands a proposal exactly as proposed, as one Undo step. Its commands already have later pieces taking up the change */
	acceptProposalById(id: string): TResult<TProposal, Error> {
		const project = this.studio.project;
		const proposal = this.proposals.get(id);
		if (project == null || proposal == null) return Err(new Error(`There is no proposal ${id}. Propose again.`));
		const [isAccepted, refusal, commands] = acceptProposal(project, proposal);
		if (!isAccepted) return Err(refusal);
		if (!this.studio.simulation.landWorkedOut(commands, { label: 'Accept Proposal' })) return Err(new Error('That proposal could not be applied.'));
		this.proposals.delete(id);
		const [first] = proposal.pieces;
		if (first != null) this.studio.$selection.set(proposal.pieces.map((piece) => piece.id));
		return Ok(proposal);
	}

	/**
	 * The worker calls a proposal needs; `isCanceled` ends a search nobody waits for any more, and `line` keeps the runs of
	 * one asker apart from another's that asks at the same time
	 */
	proposeDeps({ line, ...options }: { isCanceled?: () => boolean; line?: string } = {}): TProposeDeps | null {
		const client = this.studio.simulation.assists;
		if (client == null) return null;
		// A Pattern asked of another track or of a Group already there, as moving one asks, fits on that track
		const pattern: TProposeDeps['pattern'] = (project, ask) =>
			project !== this.studio.project || ask.groupId != null ? this.studio.patterns.fitOn(project, ask) : this.studio.patterns.dryRun({ marbleId: ask.marbleId, from: ask.from, to: ask.to }, ask.kind as TPatternKind, { ...(ask.width != null ? { width: ask.width } : {}), ...(ask.bounce != null ? { bounce: ask.bounce } : {}), ...(ask.maxTilt != null ? { maxTilt: ask.maxTilt } : {}) });
		const search = { ...options, ...(line != null ? { line } : {}) };
		return { simulate: (project) => client.simulateAssist(project, line), autoPlace: (request) => client.autoPlace(request, search), gapPiece: (request) => client.gapPiece(request, search), pattern, settle: (request) => client.settle(request, 'propose'), continueRun: (request) => client.continueRun(request), ...(options.isCanceled != null ? { isCanceled: options.isCanceled } : {}) };
	}

	/** No tilt plays this note, so placing leaves the track as it is, says why and offers what to do */
	private explainNoTilt(hit: THitResult, type: string, refused: unknown): void {
		const project = this.studio.project;
		if (project == null) return;
		const why = refused instanceof Error && !isSuperseded(refused) ? refused.message : 'No tilt plays this note.';
		this.studio.$selection.set([toHitKey(hit.marbleId, hit.hitId)]);
		if (!this.studio.$playing.get()) this.studio.$playhead.set(hit.targetTime);
		const anyway = {
			label: 'Place Anyway',
			title: 'A platform at the default tilt, which may not play this note',
			run: () => {
				this.studio.dismissNotice();
				const present = this.studio.project;
				if (present != null) commitAtHit(this.studio, hit, pieceForHit(present, hit, type));
			}
		};
		this.studio.notify(`${why} Turn the platform before it, or:`, 'info', { actions: [anyway, ...unreachableActions(this.studio, hit, null)] });
	}

	// MARK: - Build Track

	/** How far the running Build Track is, null when none runs */
	readonly $building = createState<TBuildProgress | null>(null);
	/** What the latest Build Track of this session left, for `get_state` */
	readonly $lastBuild = createState<TBuildReport | null>(null);
	private buildRun: { isCanceled: boolean } | null = null;
	/** The Pattern worker Build Entire Track asks, its own so the bar's previews never cancel it */
	private buildPatterns: TPatternClient | null = null;

	get isBuilding(): boolean {
		return this.buildRun != null;
	}

	/** Some hit has no platform yet, so Build Track has work to do */
	get hasOpenHits(): boolean {
		const project = this.studio.project;
		if (project == null) return false;
		return project.marbles.some((marble) => {
			const owners = hitOwners(project, marble.id);
			return marble.hits.some((hit) => !owners.has(hit.id));
		});
	}

	/** `build.stop` and Stop on an agent's pill: ends a running Build Track or Fix; what it did stays */
	stopBuild(): void {
		if (this.buildRun != null) this.buildRun.isCanceled = true;
		if (this.fixRun != null) this.fixRun.isCanceled = true;
		this.buildPatterns?.cancel();
	}

	/** The worker calls a build needs. Searches stop between their stages once `isCanceled` says so. */
	private buildDeps(isCanceled: () => boolean): TBuildTrackDeps | null {
		const client = this.studio.simulation.assists;
		if (client == null) return null;
		return {
			// The assists worker, so its runs resume from the snapshots of the run before
			simulate: (project) => client.simulateAssist(project),
			autoPlace: (request) => client.autoPlace(request, { isCanceled }),
			gapPiece: (request) => client.gapPiece(request, { isCanceled }),
			continueRun: (request) => client.continueRun(request),
			pattern: (project, ask) => (this.buildPatterns ??= createPatternClient()).run(project, ask),
			isCanceled
		};
	}

	/**
	 * Build Track: builds every open hit of every marble in time order and ends each marble in a Bowl, as one undo
	 * step. Each piece shows on the wall as it is found, with progress and Stop in the notice. Another edit stops it,
	 * like Fix, and what it built so far stays.
	 */
	async buildTrack(from?: { marbleId: string; hitId: string }, gapPiece?: TBuildGapPreference): Promise<TBuildOutcome | null> {
		const project = this.studio.project;
		if (project == null || this.buildRun != null || this.fixRun != null) return null;
		if (!project.marbles.some((marble) => marble.hits.length > 0)) {
			this.studio.notify('Build Entire Track needs notes. Import a song, or press T and tap along.');
			return null;
		}
		if (from == null && !this.hasOpenHits) {
			this.studio.notify('Every note already has a platform');
			return null;
		}
		const run = { isCanceled: false };
		let expected = project;
		const isCanceled = (): boolean => run.isCanceled || this.studio.project !== expected;
		const deps = this.buildDeps(isCanceled);
		if (deps == null) return null;
		this.buildRun = run;
		this.studio.$selection.set([]);
		const startedAt = performance.now();
		// A build's first hits come fast and say little about the stuck ones to come
		const estimate = createEstimate({ minElapsedMs: 10000 });
		const stop = { label: 'Stop', title: 'Stop building; the pieces built so far stay', run: () => (run.isCanceled = true) };
		// A back-up undoes steps; what the bar and the count show never goes back with it
		let furthest = { done: 0, fraction: 0 };
		// Hits a rebuild keeps were done from the start: the rate counts only what this build plays
		let doneAtStart: number | null = null;
		const progressText = (progress: TBuildProgress): string => {
			furthest = { done: Math.max(furthest.done, progress.done), fraction: Math.max(furthest.fraction, progress.fraction) };
			if (progress !== firstProgress) doneAtStart ??= progress.done;
			const kept = doneAtStart ?? 0;
			const left = estimate.update(performance.now() - startedAt, furthest.fraction, furthest.done - kept, progress.total - kept);
			return ['Building track', `${furthest.done} of ${progress.total} ${progress.total === 1 ? 'note' : 'notes'}`, progress.restarts > 0 ? 'trying another start' : '', left].filter(Boolean).join(' · ');
		};
		const total = project.marbles.reduce((sum, marble) => sum + marble.hits.length, 0);
		const firstProgress: TBuildProgress = { done: 0, total, at: 0, fraction: 0, restarts: 0 };
		this.$building.set(firstProgress);
		const progressId = this.studio.notify(progressText(firstProgress), 'info', { progress: 0, actions: [stop] });
		// The wall follows the newest pieces as they land, at a zoom that reads (`TrackCx.catchUpBuild`)
		let outcome: TBuildOutcome | null = null;
		const land = this.buildStep('Build Entire Track');
		try {
			outcome = await buildTrack(project, {
				...deps,
				commit: (commands, hit) => {
					// Another edit since the last step stops the build rather than folding into it
					if (this.studio.project !== expected || !land(commands)) return false;
					expected = this.studio.project ?? expected;
					if (hit != null && !this.studio.$playing.get()) this.studio.$playhead.set(hit.targetTime);
					return true;
				},
				onProgress: (progress) => {
					this.$building.set(progress);
					this.studio.updateNotice(progressId, { message: progressText(progress), progress: progress.fraction });
				}
			}, { ...(from != null ? { from } : {}), ...(gapPiece != null ? { gapPiece } : {}) });
		} catch (error: unknown) {
			this.studio.notifyFailed('Build Entire Track stopped. What it built stays; press ⇧N to go on.', error);
		} finally {
			this.buildRun = null;
			this.$building.set(null);
		}
		this.studio.updateNotice(progressId, { progress: undefined, actions: [] });
		if (outcome == null) return null;
		// With another project open, nothing of this build is about it
		if (this.studio.project?.id !== project.id) return null;
		// Refused before placing anything: the words say why and what to change
		if (outcome.refusal != null) {
			this.$lastBuild.set(buildReport(project, outcome, '', 0, Math.round(performance.now() - startedAt), from));
			this.studio.notify(outcome.refusal, 'error');
			return outcome;
		}
		// The build's last run is about the project it built, so what an edit since then broke still offers Fix
		this.baseline = { projectId: project.id, revision: expected.revision, hits: outcome.result.hits };
		this.lastFixRevision = expected.revision;
		// An edit stopped it, so its last run isn't this project's: the report reads the run as it stands now
		const standing = this.studio.project === expected ? null : await this.runAsItStands(deps);
		if (this.studio.project?.id !== project.id) return null;
		const present = standing?.project ?? this.studio.project;
		const shownResult = standing?.result ?? outcome.result;
		const summary = problemSummary(checkRun(present ?? outcome.project, shownResult, this.studio.film.$blenderObjects.get()));
		// The hit count alone, which the summary in the timeline reads the same however the camera's problems settle afterward
		const hitsLabel = `${summary.onTime} of ${summary.total} ${summary.total === 1 ? 'note' : 'notes'} on time`;
		await this.studio.lengthenForCatch();
		if (this.studio.project?.id !== project.id) return null;
		const reported = standing != null ? { ...outcome, isStopped: true, attention: attentionOf(standing.project, standing.result) } : outcome;
		const built = buildReport(project, reported, hitsLabel, summary.problems.length, Math.round(performance.now() - startedAt), from);
		const end = this.studio.project?.length ?? project.length;
		const lengthened = end !== project.length ? `The film now runs to ${formatTime(end)}, to show the catch.` : '';
		const report = lengthened !== '' ? { ...built, message: `${built.message} ${lengthened}` } : built;
		this.$lastBuild.set(report);
		const changed = present?.revision !== project.revision;
		// Fix lives on each problem, in the inspector's status mark and the bar's popover, and in the Track menu for the whole run.
		// The notice is one line, like Logic's bounce report; the rest is behind Details
		const more = [built.message.slice(built.headline.length).trim(), lengthened, report.details].filter(Boolean).join('\n');
		if (changed) this.studio.notifyEdit(report.headline, [], { details: more });
		else this.studio.notify(report.message);
		// A build, a person's or an agent's, ends at 0:00 on the start of the track at a zoom that reads, as a project opens.
		// A person's rebuild keeps the zoom, back at the hit it started from; an agent's leaves the view alone
		if (!this.studio.$playing.get()) {
			if (from == null) {
				this.studio.$playhead.set(0);
				this.studio.$trackCx.get()?.showBuilt();
			} else if (!this.studio.isInAgentStep) {
				const at = project.marbles.find((marble) => marble.id === from.marbleId)?.hits.find((hit) => hit.id === from.hitId)?.time;
				if (at != null) this.studio.$playhead.set(at);
				this.studio.$reveal.set({ ids: [toHitKey(from.marbleId, from.hitId)], isZoomKept: true });
			}
		}
		return outcome;
	}

	/**
	 * Build Up to Here: builds every marble's notes up to this time as one Undo step and leaves the rest open, with
	 * progress and Stop in the notice like Build Track, ending on the start of the track.
	 */
	async buildUpTo(time: number): Promise<void> {
		const project = this.studio.project;
		if (project == null || this.buildRun != null || this.fixRun != null) return;
		const run = { isCanceled: false };
		let expected = project;
		const deps = this.buildDeps(() => run.isCanceled || this.studio.project !== expected);
		if (deps == null) return;
		this.buildRun = run;
		const total = project.marbles.reduce((sum, marble) => sum + marble.hits.filter((hit) => hit.time <= time).length, 0);
		const progress: TBuildProgress = { done: 0, total, at: 0, fraction: 0, restarts: 0 };
		this.$building.set(progress);
		const noticeId = this.studio.notify(`Building up to here · 0 of ${total} notes`, 'info', { progress: 0, actions: [{ label: 'Stop', title: 'Stop building; the pieces built so far stay', run: () => (run.isCanceled = true) }] });
		const land = this.buildStep('Build Up to Here');
		try {
			const outcome = await buildTrack(project, {
				...deps,
				commit: (commands) => {
					if (this.studio.project !== expected || !land(commands)) return false;
					expected = this.studio.project ?? expected;
					return true;
				},
				onProgress: (next) => {
					this.$building.set(next);
					this.studio.updateNotice(noticeId, { message: `Building up to here · ${next.done} of ${total} notes`, progress: next.fraction });
				}
			}, { until: time });
			this.studio.dismissNotice(noticeId);
			if (outcome.refusal != null) this.studio.notify(outcome.refusal, 'error');
			if (!this.studio.$playing.get() && !this.studio.isInAgentStep) this.studio.$trackCx.get()?.showBuilt();
		} catch (error) {
			this.studio.notifyFailed('Building stopped. What it built stays.', error);
		} finally {
			this.buildRun = null;
			this.$building.set(null);
		}
	}

	/**
	 * Lands a build's steps as one Undo step of their own: each joins the first only while it is still the latest, so the
	 * build never takes in an edit made meanwhile
	 */
	private buildStep(label: string): (commands: TProjectCommand[]) => boolean {
		let group: number | null = null;
		return (commands) => {
			if (!this.studio.simulation.landWorkedOut(commands, { ...(group != null ? { group } : {}), label })) return false;
			group ??= this.studio.editGroup;
			return true;
		};
	}

	/** The project once what's settling has landed, with its own run */
	private async runAsItStands(deps: TBuildTrackDeps): Promise<{ project: TProject; result: TSimulationResult } | null> {
		await this.studio.simulation.whenSettled();
		const project = this.studio.project;
		return project != null ? { project, result: await deps.simulate(project) } : null;
	}

	/** The hit Rebuild From Here starts at: the selected hit, or the one the selected piece belongs to */
	get rebuildTarget(): { marbleId: string; hitId: string } | null {
		const project = this.studio.project;
		const [key] = this.studio.$selection.get();
		if (project == null || key == null) return null;
		const hit = parseHitKey(key);
		if (hit != null) return hit;
		const link = tieOf(project.track.pieces.find((piece) => piece.id === key));
		return link != null ? { marbleId: link.marbleId, hitId: link.hitId } : null;
	}

	// MARK: - Fix

	/** How far the running Fix is, null when none runs */
	readonly $fixing = createState<{ done: number; total: number } | null>(null);
	private fixRun: { isCanceled: boolean } | null = null;
	/** Hits of the latest current result, to tell which hits an edit broke */
	private baseline: { projectId: string; revision: number; hits: THitResult[] } | null = null;
	/** Per marble, its hits from the latest result in which none of them was broken, for moving a release back */
	private lastGood = new Map<string, THitResult[]>();
	private lastGoodProjectId: string | null = null;
	private lastFixRevision: number | null = null;

	/**
	 * After an edit, compares the new run with the one before it. When later hits became Blocked, Missed or Rolls, the
	 * bar's mark and the timeline summary's dot pulse once, as an accept that lands a problem does: the edit's what-if said
	 * it before, so no notice follows. Fix lives on the problem itself, in the inspector's status mark and the bar's popover.
	 * Undo, redo and Fix itself say nothing.
	 */
	private reportBroken(): void {
		const project = this.studio.project;
		const result = this.currentResult();
		if (project == null || result == null || this.studio.simulation.isSettling) return;
		const previous = this.baseline;
		if (previous?.projectId === project.id && previous.revision === result.revision) return;
		this.baseline = { projectId: project.id, revision: result.revision, hits: result.hits };
		// A run Fix made is not a reference for the next one: its release came from the reference itself
		if (this.fixRun == null && this.buildRun == null && result.revision !== this.lastFixRevision) this.rememberGood(project, result);
		if (previous == null || previous.projectId !== project.id || previous.revision > result.revision || this.fixRun != null || this.buildRun != null) return;
		if (this.studio.$historyReveal.get()?.revision === result.revision) return;
		// A note past the film's end has nothing Fix could do: it's the length, which the move that did this says
		const broken = newlyBroken(previous.hits, result.hits).filter((hit) => hit.targetTime <= result.duration);
		if (!broken.length) return;
		const notice = this.studio.$notice.get();
		// A run under way, such as Gravity's re-fit, keeps its progress and Stop; the edit's own notice already speaks for it
		if (notice?.progress != null || (notice != null && notice.revision === result.revision)) return;
		this.studio.bar.pulse();
	}

	private rememberGood(project: TProject, result: TSimulationResult): void {
		if (this.lastGoodProjectId !== project.id) this.lastGood.clear();
		this.lastGoodProjectId = project.id;
		for (const marble of project.marbles) {
			const hits = result.hits.filter((hit) => hit.marbleId === marble.id);
			if (hits.some((hit) => hit.pieceId != null) && !brokenHits(hits).length) this.lastGood.set(marble.id, hits);
		}
	}

	get isFixing(): boolean {
		return this.fixRun != null;
	}

	/** An assist is still working on the latest edit: what it answers next can change the project */
	get isAnswering(): boolean {
		return this.studio.simulation.isSettling || this.isPlacing || this.fixRun != null || this.buildRun != null;
	}

	/** The worker calls Fix and Add Bowl need: runs, Auto place and a new bridge for a long gap */
	private fixDeps(isCanceled?: () => boolean): Pick<TFixDeps, 'simulate' | 'autoPlace' | 'gapPiece' | 'settle'> | null {
		const client = this.studio.simulation.assists;
		if (client == null) return null;
		const options = isCanceled != null ? { isCanceled } : undefined;
		return {
			// The assists worker, so Auto place resumes from the run Fix just simulated
			simulate: async (next) => client.simulateAssist(next),
			autoPlace: async (next, hit, piece) => (await client.autoPlace({ project: next, marbleId: hit.marbleId, hitId: hit.hitId, type: piece.type ?? 'platform', pieceId: piece.id }, options)).piece,
			gapPiece: async (next, gap, type, pieceId) => (await client.gapPiece({ type, project: next, marbleId: gap.marbleId, fromHitId: gap.fromHitId, toHitId: gap.toHitId, pieceId }, options)).piece,
			settle: async (before, after) => editCommands(await client.settle({ before, after }, 'fix'))
		};
	}

	/**
	 * A, and Fix on the Track menu: the one selected piece, or the whole run. Fix tries on a copy where it can, says why
	 * when it can't and is one undo step. Pieces waiting behind a break come first, whatever is selected.
	 */
	fixSelection(): void {
		const project = this.studio.project;
		if (project == null) return;
		const selected = this.studio.$selection.get();
		const hit = selected.length === 1 && selected[0] != null ? parseHitKey(selected[0]) : null;
		const ids = selectedPieceIds(project, selected);
		const piece = hit != null ? pieceForHitKey(project, hit) : ids.length === 1 ? ids[0] : undefined;
		void this.fix(piece);
	}

	/** Fix for one piece, or the whole run */
	async fix(pieceId?: string): Promise<void> {
		const project = this.studio.project;
		const result = this.currentResult();
		if (project == null || this.fixRun != null || this.buildRun != null) return;
		if (result == null) {
			this.studio.notify('The run is still being checked. Press Fix again in a moment.');
			return;
		}
		if (project.marbles.some((marble) => marble.waitsFrom != null)) await this.fixHeld(project, result);
		else if (pieceId != null) await this.fixOnePiece(project, result, pieceId);
		else if (hasFixes(project, result)) await this.fixWholeRun(project, result);
		else this.studio.notify(this.nothingToFixWords(project, result));
	}

	/** With problems Fix doesn't mend left, says which needs a hand instead of "Nothing to fix" */
	private nothingToFixWords(project: TProject, result: TSimulationResult): string {
		const [first] = problemSummary(checkRun(project, result, this.studio.film.$blenderObjects.get())).problems;
		return first != null ? `Fix mends broken notes, double notes, rolls and touching pieces. ${first.title} needs moving by hand.` : 'Nothing to fix';
	}

	private async fixOnePiece(project: TProject, result: TSimulationResult, pieceId: string): Promise<void> {
		const deps = this.fixDeps();
		if (deps == null) return;
		this.fixRun = { isCanceled: false };
		this.$fixing.set({ done: 0, total: 1 });
		try {
			const fix = await fixPiece(project, result, pieceId, deps);
			// Another edit while the what-if ran makes it stale
			if (this.studio.project !== project) return;
			const { rebuildFrom } = fix;
			if (fix.commands != null) {
				if (this.studio.simulation.landWorkedOut(fix.commands, {})) this.studio.notifyEdit(fix.message);
			} else if (rebuildFrom != null) {
				this.studio.notify(fix.message, 'info', { actions: [{ label: 'Rebuild From Here', title: 'Keep the track before this note and build the rest again', run: () => void this.buildTrack(rebuildFrom) }] });
			} else this.studio.notify(fix.message);
		} catch (error) {
			if (!isSuperseded(error)) this.studio.notifyFailed('Fix stopped, so nothing changed. Press Fix to try again.', error);
		} finally {
			this.fixRun = null;
			this.$fixing.set(null);
		}
	}

	/**
	 * Runs Auto place again from the first broken hit onward, on a copy so nothing shows until it's known to help: as one
	 * undo step when the run ends with fewer problems, or not at all, and the notice says so. Progress and Stop in the notice.
	 */
	private async fixWholeRun(project: TProject, result: TSimulationResult): Promise<void> {
		const run = { isCanceled: false };
		const isCanceled = (): boolean => run.isCanceled || this.studio.project !== project;
		const deps = this.fixDeps(isCanceled);
		if (deps == null) return;
		this.fixRun = run;
		const stop = { label: 'Stop', title: 'Stop fixing; the notes fixed so far stay', run: () => (run.isCanceled = true) };
		const progressId = this.studio.notify('Fixing', 'info', { progress: 0, actions: [stop] });
		const commands: TProjectCommand[] = [];
		let furthest = 0;
		let outcome: TFixOutcome | null = null;
		try {
			outcome = await fixTrack(
				project,
				result,
				{
					...deps,
					commit: (next, step) => {
						const [isOk, , applied] = applyProjectCommands(next, step);
						if (!isOk) return null;
						commands.push(...step);
						return applied;
					},
					onProgress: (done, total, fraction) => {
						this.$fixing.set({ done, total });
						// A try that backs up never moves the bar back
						furthest = Math.max(furthest, Math.min(1, Math.max(0, fraction)));
						this.studio.updateNotice(progressId, { message: `Fixing · ${done} of ${total} notes`, progress: furthest });
					},
					isCanceled
				},
				[...this.lastGood.values()].flat()
			);
			this.studio.updateNotice(progressId, { progress: undefined, actions: [] });
			// Another edit while it ran makes the copy stale
			if (outcome != null && this.studio.project === project) this.landWholeRun(project, result, outcome, commands, run.isCanceled);
		} catch (error: unknown) {
			this.studio.updateNotice(progressId, { progress: undefined, actions: [] });
			this.studio.notifyFailed('Fix stopped, so nothing changed. Press Fix to try again.', error);
		} finally {
			this.fixRun = null;
			this.$fixing.set(null);
		}
	}

	/** Lands what Fix found on its copy if it leaves the run better, and says how the run stands */
	private landWholeRun(project: TProject, result: TSimulationResult, outcome: TFixOutcome, commands: TProjectCommand[], isStopped: boolean): void {
		if (!commands.length) {
			this.studio.notify('No new tilt helps these pieces without adding a problem. Turn them by hand, or undo the edit that broke them.');
			return;
		}
		// How the run stands comes from the one problem model, the same as the hit summary and the export sheet
		const before = problemSummary(checkRun(project, result, this.studio.film.$blenderObjects.get()));
		const summary = problemSummary(checkRun(outcome.project, outcome.result, this.studio.film.$blenderObjects.get()));
		if (!fixHelps(before, summary)) {
			this.studio.notifyEdit(fixWorseWords(before, summary), [], { isUndoFirst: true });
			return;
		}
		const added = addedProblems(project, result, outcome.project, outcome.result, this.studio.film.$blenderObjects.get());
		if (!this.studio.simulation.landWorkedOut(commands, {})) return;
		const revision = this.studio.project?.revision ?? outcome.result.revision;
		this.baseline = { projectId: project.id, revision, hits: outcome.result.hits };
		this.lastFixRevision = revision;
		const message = fixMessage(project, result.hits, outcome, { label: summary.label, hitProblems: summary.hitProblems, added });
		this.studio.notifyEdit(outcome.isStopped && !isStopped ? `${message} · stopped by another edit` : message);
	}

	/**
	 * Fix for pieces waiting behind a break. A note with no piece gets an auto placed platform first. Then the marble is
	 * brought back to the pieces, which moves nothing else. When no tilt reaches them, Fix tries on a copy from where they
	 * wait, a limited time. Either way it lands only if the total of broken hits and problems falls, over every marble:
	 * otherwise the pieces go on waiting, the notice gives the real counts and offers Rebuild From Here.
	 */
	private async fixHeld(project: TProject, result: TSimulationResult): Promise<void> {
		const client = this.studio.simulation.assists;
		if (client == null) return;
		const open = findStepTarget(project, result, []);
		const firstHeld = heldHit(project);
		if (open?.dot != null && firstHeld != null && open.targetTime <= firstHeld.time) {
			await this.place(open, this.studio.$trackCx.get()?.placementType() ?? 'platform');
			const marble = project.marbles.find((item) => item.id === open.marbleId);
			const number = (marble?.hits.findIndex((hit) => hit.id === open.hitId) ?? -1) + 1;
			if (this.studio.project?.id === project.id && this.studio.project !== project) this.studio.notifyEdit(`Placed a platform at Note ${number}. Fix again for the pieces still waiting.`);
			return;
		}
		const run = { isCanceled: false };
		const startedAt = performance.now();
		const isCanceled = (): boolean => run.isCanceled || this.studio.project !== project || performance.now() - startedAt > FIX_HELD_BUDGET_MS;
		const deps = this.fixDeps(isCanceled);
		if (deps == null) return;
		this.fixRun = run;
		const stop = { label: 'Stop', title: 'Stop trying; the pieces go on waiting', run: () => (run.isCanceled = true) };
		const progressId = this.studio.notify('Fixing the break', 'info', { progress: 0, actions: [stop] });
		const verdict: { fixed: TProject | null; label: string; worse: string | null } = { fixed: null, label: '', worse: null };
		const before = problemSummary(checkRun(project, result, this.studio.film.$blenderObjects.get()));
		// Every way is tried on a copy and judged on the whole run, every marble's, by what the hit summary will say
		const judge = (next: TProject, nextResult: TSimulationResult): void => {
			const after = problemSummary(checkRun(next, nextResult, this.studio.film.$blenderObjects.get()));
			if (fixHelps(before, after)) Object.assign(verdict, { fixed: next, label: after.label });
			else verdict.worse = fixWorseWords(before, after);
		};
		try {
			const back = await client.reconnect(project);
			if (back != null) {
				const next = withEditAnswer(project, back);
				judge(next, await client.simulateAssist(next));
			} else {
				const released = release(project);
				const outcome = await fixTrack(released, await client.simulateAssist(released), {
					...deps,
					commit: (next, commands) => {
						const [isOk, , applied] = applyProjectCommands(next, commands);
						return isOk ? applied : null;
					},
					onProgress: (done, total, fraction) => {
						this.studio.updateNotice(progressId, { message: `Fixing the break · ${done} of ${total} notes`, progress: Math.min(1, Math.max(0, fraction)) });
					},
					isCanceled
				});
				if (!outcome.isStopped) {
					if (!brokenHits(outcome.result.hits).length) judge(outcome.project, outcome.result);
					// Hits still broken are no fix, whatever else got better: the notice gives the counts
					else verdict.worse = fixWorseWords(before, problemSummary(checkRun(outcome.project, outcome.result, this.studio.film.$blenderObjects.get())));
				}
			}
		} catch (error) {
			if (!isSuperseded(error)) this.studio.notifyFailed('Fix stopped, so nothing changed. Press Fix to try again.', error);
		} finally {
			this.fixRun = null;
		}
		this.studio.updateNotice(progressId, { progress: undefined, actions: [] });
		if (this.studio.project !== project) return;
		// Stop wins over whatever was found meanwhile, the marble's way back too
		const fixed = run.isCanceled ? null : verdict.fixed;
		if (fixed == null) {
			const from = firstHeld != null ? { marbleId: firstHeld.marbleId, hitId: firstHeld.hitId } : null;
			const rebuild = from != null ? [{ label: 'Rebuild From Here', title: 'Keep the track before this note and build the rest again', run: () => void this.buildTrack(from) }] : [];
			const words = run.isCanceled ? 'The pieces go on waiting where they were.' : (verdict.worse ?? 'No tilt brings the marble back to the pieces waiting for it. Undo the edit, or rebuild from the break.');
			this.studio.notifyEdit(words, rebuild, { isUndoFirst: true });
			return;
		}
		const changed = changedPieces(project, fixed);
		// Fix may move a release too
		const released = fixed.marbles.flatMap((marble): TProjectCommand[] => {
			const was = project.marbles.find((item) => item.id === marble.id);
			if (was == null || (JSON.stringify(was.start) === JSON.stringify(marble.start) && was.waitsFrom === marble.waitsFrom && was.handOvers === marble.handOvers)) return [];
			return [{ type: 'updateMarble', marbleId: marble.id, patch: { start: marble.start, waitsFrom: marble.waitsFrom ?? null, handOvers: marble.handOvers ?? null } }];
		});
		if (!this.studio.simulation.landWorkedOut([...changed.map((piece): TProjectCommand => ({ type: 'addPiece', piece })), ...released], { amend: false })) return;
		this.studio.notifyEdit(`${tiltChange(project, changed)}The marble is back on its run · ${verdict.label}`);
	}

	/** The marble Add Bowl is searching a Bowl for, while it runs */
	readonly $addingBowl = createState<string | null>(null);

	/**
	 * Add Bowl: a Bowl on the marble's fall after its last note, which what-if runs found to catch it, break no
	 * hit and touch no other marble or its pieces, as one undo step. A film that would end before the catch is lengthened.
	 */
	async addBowl(marbleId: string): Promise<void> {
		const project = this.studio.project;
		const deps = this.fixDeps();
		if (project == null || deps == null || this.$addingBowl.get() != null) return;
		this.$addingBowl.set(marbleId);
		try {
			const placed = await findBowl(project, marbleId, { simulate: deps.simulate });
			// Another edit while the what-ifs ran makes them stale
			if (this.studio.project !== project) return;
			if ('error' in placed) {
				this.studio.notify(placed.error);
				return;
			}
			if (!this.studio.execute(placed.commands)) return;
			this.studio.$selection.set([placed.piece.id]);
			const lengthened = await this.studio.lengthenForCatch();
			this.studio.notifyEdit(lengthened != null ? `${placed.message} The film now runs to ${formatTime(lengthened)}, to show the catch.` : placed.message);
		} catch (error) {
			this.studio.notify(error instanceof Error ? error.message : String(error), 'error');
		} finally {
			this.$addingBowl.set(null);
		}
	}

	/** The result for the project as it is now, outside drag previews */
	private currentResult(): TSimulationResult | null {
		const simulation = this.studio.simulation;
		const result = simulation.$result.get();
		const project: TProject | null = this.studio.project;
		if (result == null || project == null || simulation.isPreviewing || result.revision !== project.revision) return null;
		return result;
	}

}

/** The earliest hit whose piece waits behind a break */
function heldHit(project: TProject): { marbleId: string; hitId: string; time: number } | null {
	const held = project.marbles.flatMap((marble) => {
		const time = marble.hits.find((hit) => hit.id === marble.waitsFrom)?.time;
		return marble.waitsFrom != null && time != null ? [{ marbleId: marble.id, hitId: marble.waitsFrom, time }] : [];
	});
	return held.sort((a, b) => a.time - b.time)[0] ?? null;
}

/** What a fix did to a person's tilts, so it never rewrites an edit quietly: "Platform 8 went from 22.9° to 40°. " */
function tiltChange(project: TProject, changed: TPiece[]): string {
	const tilts = changed.flatMap((piece) => {
		const was = project.track.pieces.find((item) => item.id === piece.id);
		const before = tieOf(was) != null ? was?.angle : undefined;
		const after = tieOf(piece) != null ? piece.angle : undefined;
		return before != null && after != null && Math.abs(after - before) > DEGREE / 10 && piece.type === 'platform' ? [{ name: piece.name ?? 'A platform', before, after }] : [];
	});
	const degrees = (angle: number): string => `${Math.round((angle / DEGREE) * 10) / 10}°`;
	const [first] = tilts;
	if (first == null) return '';
	if (tilts.length === 1) return `${first.name} went from ${degrees(first.before)} to ${degrees(first.after)}. `;
	return `Tilted ${tilts.length} platforms again, from ${first.name}. `;
}

/** The piece that plays this hit, if any */
function pieceForHitKey(project: TProject, hit: { marbleId: string; hitId: string }): string | undefined {
	return project.track.pieces.find((piece) => tieOf(piece)?.marbleId === hit.marbleId && tieOf(piece)?.hitId === hit.hitId)?.id;
}

/** What a Build Track left, in the words of its notice and for `get_state` */
export interface TBuildReport {
	/** The two-line notice */
	message: string;
	/** The first sentence of `message`, the notice's one line */
	headline: string;
	/** Everything it did, behind Details */
	details: string;
	isStopped: boolean;
	seconds: number;
	added: number;
	turned: string[];
	releaseShift: number;
	bowls: string[];
	/** Hits that are not on time, as `marble`, 1-based `hit`, `time` and `status` */
	attention: { marble: string; marbleId: string; hitId: string; hit: number; time: number; status: string }[];
	/** Set when it stopped because no new note came for 30 s: the note it was working on, 1-based, and why that note failed */
	stall: { marble: string; marbleId: string; hitId: string; hit: number; time: number; why: string } | null;
	/** Set when it placed nothing because the frame can't hold the releases: why, and the fix */
	refusal: string | null;
}

function buildReport(project: TProject, outcome: TBuildOutcome, label: string, problems: number, ms: number, from?: { marbleId: string; hitId: string }): TBuildReport {
	const nameOf = (marbleId: string): string => project.marbles.find((marble) => marble.id === marbleId)?.name ?? 'The marble';
	const attention = outcome.attention.map((hit) => ({ marble: nameOf(hit.marbleId), marbleId: hit.marbleId, hitId: hit.hitId, hit: hit.index + 1, time: hit.time, status: hit.status }));
	const pieces = `${outcome.added} ${outcome.added === 1 ? 'piece' : 'pieces'}`;
	const named = attention.slice(0, 3).map((hit) => `${hit.marble} note ${hit.hit}`);
	const needs = attention.length > 0 ? `${attention.length === 1 ? '1 note needs' : `${attention.length} notes need`} attention: ${named.join(', ')}${attention.length > named.length ? ' and more' : ''}.` : '';
	const turned = outcome.turned.length > 0 ? `Turned ${outcome.turned.length} of your ${outcome.turned.length === 1 ? 'platform' : 'platforms'}.` : '';
	const moved = outcome.releaseShift !== 0 ? `Moved the releases ${Math.abs(outcome.releaseShift * 100).toFixed(1)} cm.` : '';
	const fromMarble = from != null ? project.marbles.find((marble) => marble.id === from.marbleId) : undefined;
	const rebuilt = from != null ? `Rebuilt after Note ${(fromMarble?.hits.findIndex((hit) => hit.id === from.hitId) ?? 0) + 1} of ${fromMarble?.name ?? 'the marble'}` : null;
	const stall = outcome.stall != null ? { marble: nameOf(outcome.stall.marbleId), marbleId: outcome.stall.marbleId, hitId: outcome.stall.hitId, hit: outcome.stall.index + 1, time: outcome.stall.time, why: outcome.stall.why } : null;
	const stalled = stall != null ? `Stopped building at Note ${stall.hit} of ${stall.marble} (${formatTime(stall.time)}): no new note for 30 s.${stall.why !== '' ? ` ${stall.why}` : ''} ${label}. The pieces so far stay.` : null;
	const first = outcome.refusal != null ? outcome.refusal : stalled != null ? stalled : outcome.isStopped ? `Stopped building: ${label}. The pieces so far stay.` : problems === 0 ? `${rebuilt ?? 'Built the track'}: ${label}, ${pieces}.` : `${rebuilt ?? 'Built what fits'}: ${label}, ${pieces}.`;
	const message = [first, ...outcome.risks, turned, moved, outcome.isStopped || outcome.refusal != null ? '' : needs].filter(Boolean).join(' ');
	const details = [...outcome.bowls, `Took ${Math.max(1, Math.round(ms / 1000))} s.`, ...attention.map((hit) => `${hit.marble} note ${hit.hit} at ${formatTime(hit.time)}: ${hit.status}.`)].join('\n');
	return { message, headline: first, details, isStopped: outcome.isStopped, seconds: Math.round(ms / 100) / 10, added: outcome.added, turned: outcome.turned, releaseShift: outcome.releaseShift, bowls: outcome.bowls, attention, stall, refusal: outcome.refusal };
}
