import { useFeatureState } from 'feature-react/state';
import { ChevronDown, ChevronLeft, ChevronRight, CornerDownLeft, LoaderCircle } from 'lucide-react';
import React from 'react';
import { hitReach, isUnreachable, patternOfPiece, releaseFixFor } from '@/modules/building';
import { toHitKey, type TPatternGroup, type TProject, type TVec2 } from '@/modules/project';
import type { TSimulationResult } from '@/modules/simulation';
import type { StudioCx } from '@/modules/studio';
import { toPoints, useRunPreflight } from '@/modules/canvas';
import { distanceToSegment, pieceOutline } from '@/modules/scene';
import { acceptWords, barTargetOf, causeWords, CHECKING_WORDS, effectWords, hasStopBeside, isBadProposal, isOverBuilt, plainGroupOf, rowWords, senderOf, standingWords, targetKey, targetRevealIds, whereTitle, whereWords, BUILD_UP_TO, type TBarRow, type TBarTarget } from './bar';
import { isRowRefused } from './BarCx';
import { GhostPiece } from './GhostLayer';
import { GroupIcon, KindIcon } from '@/modules/canvas';
import { pastBuiltMark } from './past-built';
import { FLATTEN_HELP, FLATTEN_KEY } from './PatternsCx';
import { pieceStatus } from './PieceInspector';
import { pieceWarnings, warningStatus } from './warnings';
import { timingStatus, type TTimingStatus } from './timing-status';
import type { TrackCx } from './TrackCx';
import { unreachableActions } from './unreachable-fixes';
import { StatusDetails, StatusGlyph, StatusMark, type TMarkStatus, type TStatusAction } from './StatusMark';

/**
 * The bar: where you are, what's there or would go there, and its status at the end, floating over the wall's bottom.
 * It's about building the track: one platform's Tilt and Flip are in the inspector, on the canvas and on M
 */
export const FloatingBar: React.FC<{ cx: StudioCx }> = (props) => {
	const { cx } = props;
	const state = useFeatureState(cx.bar.$state);
	const trackCx = useFeatureState(cx.$trackCx);
	const project = useFeatureState(cx.$history)?.present;
	const isPlaying = useFeatureState(cx.$playing);
	const building = useFeatureState(cx.assist.$building);
	const trackView = useFeatureState(cx.$trackView);
	const workspace = useFeatureState(cx.$workspace);
	const isStripDragging = useFeatureState(cx.$isStripDragging);
	// A drag, on the wall or in the strip, or a drawn rail has the wall to itself until release
	const { target } = state;
	if (target == null || project == null || trackCx == null || workspace !== 'track' || trackView !== '2d' || isPlaying || building != null || isStripDragging) return null;
	return <BarBody cx={cx} trackCx={trackCx} project={project} target={target} />;
};

const BarBody: React.FC<{ cx: StudioCx; trackCx: TrackCx; project: TProject; target: TBarTarget }> = (props) => {
	const { cx, trackCx, project, target } = props;
	const drag = useFeatureState(trackCx.$drag);
	const pen = useFeatureState(trackCx.$pen);
	const tool = useFeatureState(trackCx.$tool);
	const { menu, isDetailsOpen } = useFeatureState(cx.bar.$state);
	const status = useBarStatus(cx, project, target);
	if (drag != null || pen != null || tool === 'path') return null;
	// A rest filled by a Pattern, such as a Curved Rail, flattens from the bar like a note's Zigzag
	const group = target.kind === 'rest' ? restPattern(project, target) : target.group;
	return (
		<div className="mm-bar mm-ghost-in" role="toolbar" aria-label="Note" onPointerDown={(event) => event.stopPropagation()}>
			<div className="mm-bar-row">
				<button className="mm-bar-arrow" aria-label="Previous Note or Rest" disabled={!hasStopBeside(project, target, -1)} onClick={() => cx.bar.move(-1)} title="Go to the previous note or rest (←)" type="button">
					<ChevronLeft size={14} strokeWidth={1.8} />
				</button>
				<span className="mm-bar-where mm-tabular" aria-label={whereTitle(target)} title={whereTitle(target)}>
					<span>{whereWords(target)}</span>
					{/* The widest a marble's note number gets, unseen, so the bar holds its width from note to note */}
					{target.kind === 'note' ? <span aria-hidden>{`${target.total} / ${target.total}`}</span> : null}
				</span>
				<button className="mm-bar-arrow" aria-label="Next Note or Rest" disabled={!hasStopBeside(project, target, 1)} onClick={() => cx.bar.move(1)} title="Go to the next note or rest (→)" type="button">
					<ChevronRight size={14} strokeWidth={1.8} />
				</button>
				<span className="mm-bar-divider" />
				<span className="mm-bar-what">
					<BarWhat cx={cx} project={project} target={target} />
				</span>
				{group != null ? (
					<>
						<span className="mm-bar-divider" />
						{/* A word, as Blender's Apply is: it needs no glyph to learn, so its tooltip is the native one with the key */}
						<button className="mm-bar-flatten" aria-label={`Flatten ${group.name}`} onClick={() => cx.patterns.flatten(group)} title={`${FLATTEN_HELP} (${FLATTEN_KEY})`} type="button">
							Flatten
						</button>
					</>
				) : null}
				<span className="mm-bar-divider" />
				<BarMark cx={cx} status={status} isOpen={isDetailsOpen} />
			</div>
			{menu != null ? <BarMenu cx={cx} trackCx={trackCx} target={target} rows={menu.rows} index={menu.index} /> : null}
			{isDetailsOpen && status.hasDetails ? <BarDetails cx={cx} trackCx={trackCx} target={target} status={status} /> : null}
		</div>
	);
};

/** "Go to Platform 9": the piece that sends the marble here, the second action of a problem's popover after Fix */
function goToSenderActions(cx: StudioCx, sender: ReturnType<typeof senderOf>): TStatusAction[] {
	if (sender == null) return [];
	const name = sender.piece.name ?? 'the piece before';
	return [{ label: `Go to ${name}`, title: `${name} sends the marble here. Change it there.`, run: () => cx.bar.goToStop(sender.stop) }];
}

/**
 * The same Go to for the inspector header's mark on a note or piece with a problem, so its popover offers what the bar's
 * does. Several notes or a rest have no one cause, so they get none
 */
export function causeActions(cx: StudioCx, project: TProject, result: TSimulationResult | null, selection: readonly string[]): TStatusAction[] {
	const target = barTargetOf(project, selection);
	return target != null && target.kind === 'note' ? goToSenderActions(cx, senderOf(project, result, target)) : [];
}

/** Kinds that change what stands here rather than place something new: the marble's way here doesn't decide them */
const EDITS: ReadonlySet<string> = new Set(['remove', 'flip', 'fix']);

/**
 * The one status of the bar, first what applies: the report of an edit made right here, then what the choice would do,
 * then how what stands here is doing, from the same problems as the inspector header's mark
 */
function useBarStatus(cx: StudioCx, project: TProject, target: TBarTarget): TMarkStatus {
	const notice = useFeatureState(cx.$notice);
	const result = useFeatureState(cx.simulation.$result);
	const state = useFeatureState(cx.bar.$state);
	const standing = useStanding(cx, target);
	const sender = senderOf(project, result, target);
	const goToSender = goToSenderActions(cx, sender);
	const base: TTimingStatus = standing ?? { tone: 'neutral', label: target.kind === 'rest' ? 'Rest' : 'Open', detail: target.kind === 'rest' ? 'Nothing fills this rest yet' : 'No platform plays this note yet' };
	const fix: TStatusAction[] = isOverBuilt(target) ? [{ label: 'Fix', title: 'Show what Fix would change (A)', run: () => cx.bar.fix() }] : [];
	if (notice != null && cx.bar.carriesNotice(notice)) {
		const tone = notice.tone === 'error' ? 'bad' : base.tone;
		const actions = (notice.actions ?? []).map((action) => ({ label: action.label, ...(action.title != null ? { title: action.title } : {}), run: () => { cx.dismissNotice(notice.id); action.run(); } }));
		// The problem's Fix is here, never on the notice
		return { tone, label: notice.tone === 'error' ? 'Problem' : base.label, words: notice.message, actions: tone === 'bad' || tone === 'warn' ? [...fix, ...actions] : actions, hasDetails: true };
	}
	const proposal = state.choice != null ? state.answers[state.choice]?.proposal : undefined;
	if (state.choice != null && proposal != null) {
		const words = effectWords(target, proposal);
		const isRefused = proposal.status === 'refused';
		const isBad = isRefused || isBadProposal(proposal);
		const hit = target.kind === 'note' && isRefused ? result?.hits.find((item) => item.marbleId === target.marbleId && item.hitId === target.hitId) : undefined;
		const reach = hit != null ? hitReach(project, result, hit) : null;
		const fixes = hit != null && reach != null && isUnreachable(reach) ? unreachableActions(cx, hit, releaseFixFor(project, hit, reach)) : [];
		if (isBad) return { tone: 'bad', label: isRefused ? "Doesn't Fit" : 'Problem', words, actions: [...fixes, ...(EDITS.has(proposal.ask.kind) ? [] : goToSender)], hasDetails: true };
		if (words != null) return { tone: base.tone, label: base.label, words, actions: [], hasDetails: true, isTip: base.isTip };
	}
	if (base.tone === 'bad' || base.tone === 'warn') return { tone: base.tone, label: base.label, words: causeWords(project, target, sender, base), actions: [...fix, ...goToSender], hasDetails: true, isTip: base.isTip };
	// On time, a click confirms it in a short popover: "Melody hits B4 on time". What's open says so in its tooltip
	return { tone: base.tone, label: base.label, words: base.detail ?? null, actions: [], hasDetails: base.tone === 'good' && base.detail != null };
}

/** How what stands here is doing, in the words of the inspector header's mark and from the same problems */
function useStanding(cx: StudioCx, target: TBarTarget): TTimingStatus | null {
	const result = useFeatureState(cx.simulation.$result);
	const preflight = useRunPreflight(cx);
	const project = cx.project;
	const warnings = React.useMemo(() => pieceWarnings(preflight), [preflight]);
	if (project == null) return null;
	if (target.kind === 'notes') {
		const hits = result?.hits.filter((hit) => hit.marbleId === target.marbleId && target.hitIds.includes(hit.hitId)) ?? [];
		// Each note's status with its piece's Problem or tip, as the inspector lists them, and the worst of them
		const statuses = hits.map((hit) => warningStatus(timingStatus(undefined, hit), hit.pieceId != null ? warnings.get(hit.pieceId) : undefined));
		const worst = statuses.find((status) => status?.tone === 'bad') ?? statuses.find((status) => status?.tone === 'warn');
		return worst ?? (hits.every((hit) => hit.status === 'onTime') ? { tone: 'good', label: 'On Time', detail: `${hits.length} notes on time` } : null);
	}
	const { piece } = target;
	if (piece == null) return null;
	const resolved = result?.pieces.find((item) => item.pieceId === piece.id);
	const status = warningStatus(pieceStatus(project, piece, resolved, result), warnings.get(piece.id));
	// A filled rest that carries the marble on is fine, a green mark, never the hollow ring of what's still open
	return target.kind === 'rest' && status?.tone === 'neutral' ? { ...status, tone: 'good' } : status;
}

/** The status mark at the bar's end, which pulses when an accept lands a new problem anywhere */
const BarMark: React.FC<{ cx: StudioCx; status: TMarkStatus; isOpen: boolean }> = (props) => {
	const { cx, status, isOpen } = props;
	const pulsedAt = useFeatureState(cx.bar.$pulsedAt);
	return <StatusMark status={status} isOpen={isOpen} onToggle={() => cx.bar.toggleDetails()} pulsedAt={pulsedAt} />;
};

/**
 * The status mark's popover above the bar's end, so the bar never grows. The wall glides up from under it, so it never
 * covers what it's about
 */
const BarDetails: React.FC<{ cx: StudioCx; trackCx: TrackCx; target: TBarTarget; status: TMarkStatus }> = (props) => {
	const { cx, trackCx, target, status } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const key = targetKey(target);
	React.useEffect(() => {
		// After the frame the bar's own reveal is asked in, so this glide ends where that one does
		const frame = requestAnimationFrame(() => {
			const rect = ref.current?.getBoundingClientRect();
			const current = cx.bar.$state.get().target;
			// What it's about, the next note built after it, where the marble goes, and every other note that needs attention, as
			// a problem it covers would be missed
			const hits = cx.simulation.$result.get()?.hits ?? [];
			const attention = hits.filter((hit) => hit.status !== 'onTime' && hit.status !== 'open').map((hit) => toHitKey(hit.marbleId, hit.hitId));
			const about = current != null ? targetRevealIds(current) : [];
			const latest = Math.max(-Infinity, ...hits.filter((hit) => about.includes(toHitKey(hit.marbleId, hit.hitId))).map((hit) => hit.targetTime));
			const next = current != null ? hits.filter((hit) => hit.marbleId === current.marbleId && hit.targetTime > latest && hit.pieceId != null).sort((a, b) => a.targetTime - b.targetTime)[0] : undefined;
			const onward = next != null ? [toHitKey(next.marbleId, next.hitId), ...(next.pieceId != null ? [next.pieceId] : [])] : [];
			if (rect != null && current != null) trackCx.keepClearOf([...about, ...onward, ...attention], rect);
		});
		return () => cancelAnimationFrame(frame);
	}, [cx, trackCx, key]);
	return <StatusDetails ref={ref} status={status} onAction={() => cx.bar.closeDetails()} />;
};

const BarWhat: React.FC<{ cx: StudioCx; project: TProject; target: TBarTarget }> = (props) => {
	const { cx, project, target } = props;
	const state = useFeatureState(cx.bar.$state);
	const { choice, answers, queued } = state;
	useFeatureState(cx.simulation.$result);
	const group = target.kind === 'rest' ? null : target.group;
	const isOpen = state.menu != null;
	if (group != null && choice == null) {
		return (
			<span className="mm-bar-what-text" title={`Part of ${group.name}, a live Pattern`}>
				<GroupIcon group={group} />
				<span className="mm-bar-label">{group.name}</span>
			</span>
		);
	}
	if (choice != null) {
		const answer = answers[choice];
		const proposal = answer?.proposal ?? null;
		const isRefused = proposal?.status === 'refused' || proposal?.status === 'buildUpTo';
		const isProblem = proposal != null && isBadProposal(proposal);
		const label = acceptWords(project, target, choice, isProblem, proposal);
		const isChecking = choice !== BUILD_UP_TO && proposal == null;
		const tone = isRefused ? 'none' : isProblem ? 'bad' : 'go';
		// Next names only what Build chose, so until then it reads Checking… with the app's spinner, as the summary does
		const isWorkingOut = isChecking && label === CHECKING_WORDS;
		return (
			<span className="mm-bar-split" data-tone={tone}>
				<button className="mm-bar-accept" data-tone={tone} aria-busy={isChecking} disabled={isRefused && target.kind !== 'rest'} onClick={() => cx.bar.enter()} title={isWorkingOut ? 'Working out what Build Entire Track places here. A press takes it once it plays, or choose another with ▾' : isChecking ? 'Checking it. A press takes it once it plays' : `${label} and go on (⏎)`} type="button">
					{isWorkingOut ? <LoaderCircle className="mm-bar-spinner animate-spin" size={12} strokeWidth={2} aria-hidden /> : null}
					<span className="mm-bar-label">{queued > 0 ? `${label} ×${queued}` : label}</span>
					{/* The Return key's own ⏎, drawn so no font turns it into Undo's ↩ */}
					<kbd className="mm-keycap" aria-label="Return">
						<CornerDownLeft size={11} strokeWidth={2} aria-hidden />
					</kbd>
				</button>
				{/* The split button's second segment, in the accept's own color a step darker, as a macOS pull-down's arrow is.
				    Past what's built, building up to it is all there is to choose */}
				{choice === BUILD_UP_TO ? null : (
					<button className="mm-bar-chevron" data-tone={tone} aria-label="Choose" aria-haspopup="menu" aria-expanded={isOpen} data-open={isOpen} onClick={() => cx.bar.toggleMenu()} title="Choose what goes here (⇥)" type="button">
						<ChevronDown size={13} strokeWidth={2} />
					</button>
				)}
			</span>
		);
	}
	// A plain Group's folder, or the shape of the Pattern that fills a rest, as in Layers
	const shown = plainGroupOf(project, target) ?? (target.kind === 'rest' ? restPattern(project, target) : null);
	return (
		<button className="mm-bar-type" aria-haspopup="menu" aria-expanded={isOpen} data-open={isOpen} onClick={() => cx.bar.toggleMenu()} title="Change what stands here (⇥)" type="button">
			{shown != null ? <GroupIcon group={shown} /> : null}
			<span className="mm-bar-label">{standingWords(project, target)}</span>
			<ChevronDown size={13} strokeWidth={1.8} />
		</button>
	);
};

/** The live Pattern that fills a rest, or null */
function restPattern(project: TProject, target: TBarTarget): TPatternGroup | null {
	return target.kind === 'rest' && target.piece != null ? patternOfPiece(project, target.piece.id) : null;
}

const BarMenu: React.FC<{ cx: StudioCx; trackCx: TrackCx; target: TBarTarget; rows: TBarRow[]; index: number }> = (props) => {
	const { cx, trackCx, target, rows, index } = props;
	const { answers, choice } = useFeatureState(cx.bar.$state);
	const ref = React.useRef<HTMLDivElement>(null);
	const key = targetKey(target);
	React.useEffect(() => {
		// As the status popover does: the wall glides up from under the menu, so the hint it chooses for stays in view
		const frame = requestAnimationFrame(() => {
			const rect = ref.current?.getBoundingClientRect();
			const current = cx.bar.$state.get().target;
			const answer = cx.bar.shownAnswer;
			const hint = [...(answer?.shape.flatMap(pieceOutline) ?? []), ...(answer?.proposal?.flight ?? []), ...(answer?.proposal?.nextDot != null ? [answer.proposal.nextDot] : [])];
			if (rect != null && current != null) trackCx.keepClearOf(targetRevealIds(current), rect, hint);
		});
		return () => cancelAnimationFrame(frame);
	}, [cx, trackCx, key, choice]);
	return (
		<div ref={ref} className="mm-menu mm-bar-menu" role="menu" onPointerLeave={() => cx.bar.hoverRow(rows.findIndex((row) => row.id === choice))}>
			{rows.map((row, rowIndex) => {
				const answer = row.isChoice ? answers[row.id] : undefined;
				const words = row.note ?? (answer?.proposal != null ? rowWords(target, answer.proposal) : row.isChoice && row.id !== BUILD_UP_TO ? 'Checking…' : '');
				// Every sentence of the reason, where the row shows its first
				const whole = answer?.proposal != null && row.note == null ? rowWords(target, answer.proposal, true) : words;
				// What doesn't fit is greyed out with its reason, as macOS and Figma menus do: no ✓ that reads as the current choice
				const isDisabled = isRowRefused(answer);
				// One it can still take that would land a Problem says so in red, never greyed: greyed means it can't
				const isProblem = !isDisabled && answer?.proposal != null && isBadProposal(answer.proposal);
				return (
					<React.Fragment key={row.id}>
						{row.isSplit === true && rowIndex > 0 ? <div className="mm-menu-separator" role="separator" /> : null}
						<button
							className="mm-menu-item"
							role="menuitem"
							aria-disabled={isDisabled}
							data-highlighted={rowIndex === index && !isDisabled}
							onPointerEnter={() => cx.bar.hoverRow(rowIndex)}
							onClick={() => {
								if (!isDisabled) cx.bar.runRow(row);
							}}
							title={isDisabled ? `${row.label}: ${whole}` : undefined}
							type="button"
						>
							{/* Patterns by their shape, the Platform by its icon, commands with an empty slot so labels line up */}
							<span className="mm-bar-row-icon">{row.isChoice ? <KindIcon kind={row.id} /> : null}</span>
							{row.label}
							<span className="mm-bar-row-note" data-tone={isProblem ? 'bad' : undefined} title={whole}>
								{isProblem ? <StatusGlyph tone="bad" /> : null}
								{words}
							</span>
						</button>
					</React.Fragment>
				);
			})}
		</div>
	);
};


/** The hint on the wall: what's chosen, or the row under the pointer. Nothing here is on the track yet */
export const BarHint: React.FC<{ trackCx: TrackCx }> = (props) => {
	const { trackCx } = props;
	const cx = trackCx.studio;
	const state = useFeatureState(cx.bar.$state);
	const camera = useFeatureState(trackCx.$camera);
	useFeatureState(trackCx.$viewport);
	const override = useFeatureState(trackCx.$override);
	const drag = useFeatureState(trackCx.$drag);
	const isStripDragging = useFeatureState(cx.$isStripDragging);
	// Any drag has the wall to itself: the hint of what's selected waits for the release
	const isDragging = override != null || (drag != null && drag.kind !== 'pan') || isStripDragging;
	const result = useFeatureState(cx.simulation.$result);
	const answer = cx.bar.shownAnswer;
	if (answer == null || isDragging || state.target == null) return null;
	const { proposal, shape } = answer;
	const isOk = proposal == null || proposal.status === 'fits';
	const color = cx.project?.marbles.find((marble) => marble.id === state.target?.marbleId)?.labelColor ?? 'var(--text)';
	const flight: TVec2[] = proposal?.flight ?? [];
	// A rest's hint is one dashed curve: from the note before it into the piece, along it, and on to the next note
	const way = state.target.kind === 'rest' && isOk && result != null ? restWay(result, state.target.marbleId, state.target.gap, shape, proposal?.nextDot ?? null) : null;
	const flightStyle = { '--flight': color } as React.CSSProperties;
	return (
		<g className="mm-ghost-in" data-bar-hint={answer.kind} data-shape-ms={answer.shapeMs != null ? Math.round(answer.shapeMs) : undefined} data-answer-ms={answer.answerMs != null ? Math.round(answer.answerMs) : undefined}>
			{way != null
				? [way.lead, way.fall].map((part) => <polyline key={part === way.lead ? 'lead' : 'fall'} className="mm-hint-flight" data-way style={flightStyle} points={toPoints(part.map((point) => trackCx.toScreen(point)))} fill="none" strokeWidth={1.5} strokeDasharray="5 4" strokeLinecap="round" strokeLinejoin="round" />)
				: null}
			{way == null && flight.length > 1 ? <polyline className="mm-hint-flight" style={flightStyle} points={toPoints(flight.map((point) => trackCx.toScreen(point)))} fill="none" strokeWidth={1.25} strokeDasharray="2 4" strokeLinecap="round" /> : null}
			{shape.map((piece) => (
				<GhostPiece key={piece.pieceId} trackCx={trackCx} piece={piece} scale={camera.view.scale} isOk={isOk && answer.kind !== 'remove'} color={color} />
			))}
			{proposal?.nextDot != null && way == null ? <NextDot position={trackCx.toScreen(proposal.nextDot)} color={color} /> : null}
		</g>
	);
};

/** How near the run comes to a hint's piece, in meters, where the marble meets it */
const MEETS_PIECE = 0.012;

/**
 * The way the marble goes over a rest with a hint's pieces: the run from the note before the rest until it meets them, as
 * nothing before that changes, and from the end of them nearest the next note down to its dot, falling from rest as it
 * leaves; null when the run doesn't meet them. The pieces themselves draw the middle
 */
export function restWay(result: TSimulationResult, marbleId: string, gap: { fromHitId: string; toHitId: string }, shape: readonly { path?: readonly TVec2[] | undefined }[], nextDot: TVec2 | null): { lead: TVec2[]; fall: TVec2[] } | null {
	const from = result.hits.find((hit) => hit.marbleId === marbleId && hit.hitId === gap.fromHitId);
	const to = result.hits.find((hit) => hit.marbleId === marbleId && hit.hitId === gap.toHitId);
	const paths = shape.map((piece) => piece.path ?? []).filter((path) => path.length > 1);
	const samples = result.marbles.find((marble) => marble.marbleId === marbleId)?.samples ?? [];
	const target = nextDot ?? to?.dot ?? null;
	if (from?.dot == null || target == null || paths.length === 0) return null;
	const until = to?.targetTime ?? Infinity;
	const lead: TVec2[] = [from.dot];
	let isMet = false;
	for (const sample of samples) {
		if (sample.time <= from.targetTime || sample.time > until) continue;
		lead.push(sample.position);
		if (paths.some((path) => distanceToPolyline(sample.position, path) < MEETS_PIECE)) {
			isMet = true;
			break;
		}
	}
	if (!isMet) return null;
	const ends = paths.flatMap((path) => [path[0], path[path.length - 1]]).filter((point) => point != null);
	const exit = ends.reduce((best, point) => (Math.hypot(point.x - target.x, point.y - target.y) < Math.hypot(best.x - target.x, best.y - target.y) ? point : best));
	// A fall from rest: a parabola level as it leaves the piece, down to the dot
	const fall = Array.from({ length: 13 }, (_, index) => {
		const t = index / 12;
		return { x: exit.x + (target.x - exit.x) * t, y: exit.y + (target.y - exit.y) * t * t };
	});
	return { lead, fall };
}

function distanceToPolyline(point: TVec2, path: readonly TVec2[]): number {
	let best = Infinity;
	for (let index = 1; index < path.length; index++) best = Math.min(best, distanceToSegment(point, path[index - 1] as TVec2, path[index] as TVec2));
	return best;
}

const NextDot: React.FC<{ position: TVec2; color: string }> = (props) => {
	const { position, color } = props;
	return <circle className="mm-hint-flight" style={{ '--flight': color } as React.CSSProperties} cx={position.x} cy={position.y} r={4} fill="var(--canvas)" fillOpacity={0.7} strokeWidth={1.25} strokeDasharray="2 2" />;
};

/** Where a note past what's built would be, while the wall shows it: null while playing or building, or for anything else */
function usePastBuiltMark(trackCx: TrackCx): { at: TVec2; words: string; color: string } | null {
	const cx = trackCx.studio;
	const { target } = useFeatureState(cx.bar.$state);
	const result = useFeatureState(cx.simulation.$result);
	const isPlaying = useFeatureState(cx.$playing);
	const building = useFeatureState(cx.assist.$building);
	useFeatureState(trackCx.$camera);
	useFeatureState(trackCx.$viewport);
	const project = cx.project;
	const mark = project != null && target != null && !isPlaying && building == null ? pastBuiltMark(project, result, target) : null;
	if (mark == null || project == null || target == null) return null;
	const color = project.marbles.find((marble) => marble.id === target.marbleId)?.labelColor ?? 'var(--text)';
	// Only ever where the note would be, which the wall frames on selecting it, so it never reads as where building stops
	return { at: trackCx.toScreen(mark.point), words: mark.words, color };
}

/** A note past what's built, on the wall: a dashed dot on the guide line where it would be */
export const PastBuiltMarkLayer: React.FC<{ trackCx: TrackCx }> = (props) => {
	const mark = usePastBuiltMark(props.trackCx);
	if (mark == null) return null;
	return (
		<g className="mm-ghost-in" data-past-built>
			{/* Dashed, as nothing stands there yet, but bold enough to find at a glance */}
			<circle cx={mark.at.x} cy={mark.at.y} r={5.5} fill="var(--track-wall)" stroke={mark.color} strokeWidth={1.75} strokeDasharray="3 2" />
		</g>
	);
};

/**
 * What the bar offers there, in a chip beside the dashed dot like the drag chips, so it reads as the app talking rather than
 * something on the wall: "Note 31 · build up to here". Clear of the dot and the guide line through it
 */
export const PastBuiltChip: React.FC<{ trackCx: TrackCx }> = (props) => {
	const mark = usePastBuiltMark(props.trackCx);
	if (mark == null) return null;
	const [where, offer] = mark.words.split(' · ');
	return (
		<div className="mm-snap-chip mm-wall-chip mm-ghost-in" data-past-built-chip style={{ left: mark.at.x + 13, top: mark.at.y }}>
			<span className="font-medium">{where}</span>
			{offer != null ? <span className="mm-wall-chip-detail">· {offer}</span> : null}
		</div>
	);
};
