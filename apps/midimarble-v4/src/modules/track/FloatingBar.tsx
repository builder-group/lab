import { useFeatureState } from 'feature-react/state';
import { ChevronDown, ChevronLeft, ChevronRight, CornerDownLeft } from 'lucide-react';
import React from 'react';
import { hitReach, isUnreachable, patternOfPiece, releaseFixFor } from '@/modules/building';
import { toHitKey, type TPatternGroup, type TProject, type TVec2 } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { toPoints, useRunPreflight } from '@/modules/canvas';
import { pieceOutline } from '@/modules/scene';
import { acceptWords, causeWords, defaultChoice, effectWords, hasStopBeside, isBadProposal, isOverBuilt, passedWords, plainGroupOf, rowWords, senderOf, standingWords, targetKey, targetRevealIds, whereTitle, whereWords, BUILD_UP_TO, type TBarRow, type TBarTarget } from './bar';
import { isRowRefused } from './BarCx';
import { GhostPiece } from './GhostLayer';
import { GroupIcon, KindIcon } from './GroupIcon';
import { pastBuiltMark } from './past-built';
import { FLATTEN_HELP, FLATTEN_KEY } from './PatternsCx';
import { pieceStatus } from './PieceInspector';
import { pieceWarnings, warningStatus } from './warnings';
import { timingStatus, type TTimingStatus } from './timing-status';
import type { TrackCx } from './TrackCx';
import { unreachableActions } from './unreachable-fixes';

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
				<button className="mm-bar-arrow" aria-label="Previous Stop" disabled={!hasStopBeside(project, target, -1)} onClick={() => cx.bar.move(-1)} title="Go to the previous note or rest (←)" type="button">
					<ChevronLeft size={14} strokeWidth={1.8} />
				</button>
				<span className="mm-bar-where mm-tabular" aria-label={whereTitle(target)} title={whereTitle(target)}>
					{whereWords(target)}
				</span>
				<button className="mm-bar-arrow" aria-label="Next Stop" disabled={!hasStopBeside(project, target, 1)} onClick={() => cx.bar.move(1)} title="Go to the next note or rest (→)" type="button">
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
				<StatusMark cx={cx} status={status} isOpen={isDetailsOpen} />
			</div>
			{menu != null ? <BarMenu cx={cx} trackCx={trackCx} target={target} rows={menu.rows} index={menu.index} /> : null}
			{isDetailsOpen && status.hasDetails ? <BarDetails cx={cx} trackCx={trackCx} target={target} status={status} /> : null}
		</div>
	);
};

interface TBarAction {
	label: string;
	title?: string;
	run: () => void;
}

/** What the status mark says: its tone and name, what's wrong and why in a sentence, and what to do about it */
interface TBarStatus {
	tone: TTimingStatus['tone'];
	label: string;
	words: string | null;
	actions: TBarAction[];
	/** Whether the mark opens a popover: only when there's more to say than its color, so On Time is just the mark */
	hasDetails: boolean;
	/** A tip, drawn as the amber triangle Layers shows for the same tip */
	isTip?: boolean | undefined;
}

/** Kinds that change what stands here rather than place something new: the marble's way here doesn't decide them */
const EDITS: ReadonlySet<string> = new Set(['remove', 'flip', 'fix']);

/**
 * The one status of the bar, first what applies: the report of an edit made right here, then what the choice would do,
 * then how what stands here is doing, from the same problems as the inspector's pill
 */
function useBarStatus(cx: StudioCx, project: TProject, target: TBarTarget): TBarStatus {
	const notice = useFeatureState(cx.$notice);
	const result = useFeatureState(cx.simulation.$result);
	const state = useFeatureState(cx.bar.$state);
	const standing = useStanding(cx, target);
	const sender = senderOf(project, result, target);
	const name = sender?.piece.name ?? 'the piece before';
	const goToSender: TBarAction[] = sender != null ? [{ label: `Go to ${name}`, title: `${name} sends the marble here. Change it there`, run: () => cx.bar.goToStop(sender.stop) }] : [];
	const base: TTimingStatus = standing ?? { tone: 'neutral', label: target.kind === 'rest' ? 'Rest' : 'Open', detail: target.kind === 'rest' ? 'Nothing fills this rest yet' : 'No platform plays this note yet' };
	const fix: TBarAction[] = isOverBuilt(target) ? [{ label: 'Fix', title: 'Show what Fix would change (A)', run: () => cx.bar.fix() }] : [];
	if (notice != null && cx.bar.carriesNotice(notice)) {
		const tone = notice.tone === 'error' ? 'bad' : base.tone;
		const actions = (notice.actions ?? []).map((action) => ({ label: action.label, ...(action.title != null ? { title: action.title } : {}), run: () => { cx.dismissNotice(notice.id); action.run(); } }));
		// The problem's Fix is here, never on the notice
		return { tone, label: notice.tone === 'error' ? 'Problem' : base.label, words: notice.message, actions: tone === 'bad' || tone === 'warn' ? [...fix, ...actions] : actions, hasDetails: true };
	}
	const proposal = state.choice != null ? state.answers[state.choice]?.proposal : undefined;
	if (state.choice != null && proposal != null) {
		const isPassed = state.passed.length > 0 && state.choice === defaultChoice(target, state.passed);
		const passed = isPassed ? passedWords(state.passed.map((kind) => ({ kind, proposal: state.answers[kind]?.proposal })), state.choice) : null;
		const words = [passed, effectWords(target, proposal)].filter((part) => part != null).join(' ') || null;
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

/** How what stands here is doing, in the words of the inspector's pill and from the same problems */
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

/** The status at the bar's end, in the shapes and colors of the notes in the timeline; a click opens what's wrong */
const StatusMark: React.FC<{ cx: StudioCx; status: TBarStatus; isOpen: boolean }> = (props) => {
	const { cx, status, isOpen } = props;
	const pulsedAt = useFeatureState(cx.bar.$pulsedAt);
	// A new problem anywhere: a ring in the problem colors goes out from the mark once, whatever this note's own status
	const isPulsing = pulsedAt > 0;
	const title = status.words != null ? `${status.label}: ${status.words}` : status.label;
	// Nothing more to say than its color: just the mark, its words in the tooltip
	if (!status.hasDetails) {
		return (
			<span key={isPulsing ? pulsedAt : 'still'} className="mm-bar-mark" data-tone={status.tone} data-pulse={isPulsing} role="img" aria-label={title} title={title}>
				<StatusGlyph tone={status.tone} isTip={status.isTip === true} />
			</span>
		);
	}
	return (
		<button key={isPulsing ? pulsedAt : 'still'} className="mm-bar-mark" data-tone={status.tone} data-open={isOpen} data-pulse={isPulsing} aria-label={title} aria-haspopup="dialog" aria-expanded={isOpen} onClick={() => cx.bar.toggleDetails()} title={title} type="button">
			<StatusGlyph tone={status.tone} isTip={status.isTip === true} />
		</button>
	);
};

function toneColor(tone: TTimingStatus['tone']): string {
	return tone === 'good' ? 'var(--good)' : tone === 'warn' ? 'var(--warn)' : tone === 'bad' ? 'var(--bad)' : 'var(--text-tertiary)';
}

/**
 * A filled circle in the status color, with "!" when it needs attention, like a macOS status light, so a red one never
 * reads as Stop or Record above the transport; a hollow ring for what's open. The timeline keeps its keyframe shapes
 */
const StatusGlyph: React.FC<{ tone: TTimingStatus['tone']; isTip?: boolean }> = (props) => {
	const { tone, isTip = false } = props;
	const color = toneColor(tone);
	const isAttention = tone === 'bad' || tone === 'warn';
	if (isTip) {
		// The same tip as Layers shows: an amber triangle with !, set low where it is widest
		return (
			<svg width={14} height={14} viewBox="-7 -7 14 14" aria-hidden>
				<path d="M 0 -5.6 L 6.2 5 L -6.2 5 Z" fill={color} stroke={color} strokeWidth={1} strokeLinejoin="round" />
				<path d="M 0 -1.6 L 0 1.3 M 0 3.2 L 0 3.3" stroke="white" strokeWidth={1.6} strokeLinecap="round" />
			</svg>
		);
	}
	return (
		<svg width={14} height={14} viewBox="-7 -7 14 14" aria-hidden>
			{tone === 'neutral' ? <circle r={4.4} fill="none" stroke={color} strokeWidth={1.3} /> : <circle r={tone === 'good' ? 4.5 : 6} fill={color} />}
			{isAttention ? <path d="M 0 -3.3 L 0 0.9 M 0 3.1 L 0 3.2" stroke="white" strokeWidth={1.7} strokeLinecap="round" /> : null}
		</svg>
	);
};

/**
 * The status mark's popover: what's wrong, why, and what to do, above the bar's end so the bar never grows, its arrow on
 * the mark like a macOS popover's. The wall glides up from under it, so it never covers what it's about
 */
const BarDetails: React.FC<{ cx: StudioCx; trackCx: TrackCx; target: TBarTarget; status: TBarStatus }> = (props) => {
	const { cx, trackCx, target, status } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const key = targetKey(target);
	React.useEffect(() => {
		// After the frame the bar's own reveal is asked in, so this glide ends where that one does
		const frame = requestAnimationFrame(() => {
			const rect = ref.current?.getBoundingClientRect();
			const current = cx.bar.$state.get().target;
			// What it's about, and every other note that needs attention, as a problem it covers would be missed
			const attention = (cx.simulation.$result.get()?.hits ?? []).filter((hit) => hit.status !== 'onTime' && hit.status !== 'open').map((hit) => toHitKey(hit.marbleId, hit.hitId));
			if (rect != null && current != null) trackCx.keepClearOf([...targetRevealIds(current), ...attention], rect);
		});
		return () => cancelAnimationFrame(frame);
	}, [cx, trackCx, key]);
	return (
		<div ref={ref} className="mm-menu mm-bar-details" role="dialog" aria-label={status.label}>
			<span className="mm-bar-details-arrow" aria-hidden />
			<div className="mm-bar-details-title" style={{ color: status.tone === 'neutral' ? undefined : toneColor(status.tone) }}>
				<StatusGlyph tone={status.tone} isTip={status.isTip === true} />
				{status.label}
			</div>
			{status.words != null ? <p className="mm-bar-details-words">{status.words}</p> : null}
			{status.actions.length > 0 ? (
				<div className="mm-bar-details-actions">
					{status.actions.map((action, index) => (
						<button
							key={action.label}
							className="mm-notice-action"
							// What to do first, like a dialog's default button; the rest go elsewhere
							data-variant={index === 0 && status.tone !== 'neutral' ? 'primary' : undefined}
							onClick={() => {
								cx.bar.closeDetails();
								action.run();
							}}
							title={action.title}
							type="button"
						>
							{action.label}
						</button>
					))}
				</div>
			) : null}
		</div>
	);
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
	const toggle = (
		<button className="mm-bar-chevron" aria-label="Choose" aria-haspopup="menu" aria-expanded={isOpen} data-open={isOpen} onClick={() => cx.bar.toggleMenu()} title="Choose what goes here (⇥)" type="button">
			<ChevronDown size={13} strokeWidth={1.8} />
		</button>
	);
	if (choice != null) {
		const answer = answers[choice];
		const proposal = answer?.proposal ?? null;
		const isRefused = proposal?.status === 'refused' || proposal?.status === 'buildUpTo';
		const isProblem = proposal != null && isBadProposal(proposal);
		const label = acceptWords(project, target, choice, isProblem);
		const isChecking = choice !== BUILD_UP_TO && proposal == null;
		return (
			<span className="mm-bar-split">
				<button className="mm-bar-accept" data-tone={isRefused ? 'none' : isProblem ? 'bad' : 'go'} aria-busy={isChecking} disabled={isRefused && target.kind !== 'rest'} onClick={() => cx.bar.enter()} title={isChecking ? 'Checking it. A press takes it once it plays' : `${label} and go on (⏎)`} type="button">
					<span className="mm-bar-label">{queued > 0 ? `${label} ×${queued}` : label}</span>
					{/* The Return key's own ⏎, drawn so no font turns it into Undo's ↩ */}
					<kbd className="mm-keycap" aria-label="Return">
						<CornerDownLeft size={11} strokeWidth={2} aria-hidden />
					</kbd>
				</button>
				{/* Past what's built, building up to it is all there is to choose */}
				{choice === BUILD_UP_TO ? null : toggle}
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
	const answer = cx.bar.shownAnswer;
	if (answer == null || isDragging || state.target == null) return null;
	const { proposal, shape } = answer;
	const isOk = proposal == null || proposal.status === 'fits';
	const color = cx.project?.marbles.find((marble) => marble.id === state.target?.marbleId)?.labelColor ?? 'var(--text)';
	const flight: TVec2[] = proposal?.flight ?? [];
	return (
		<g className="mm-ghost-in" data-bar-hint={answer.kind} data-shape-ms={answer.shapeMs != null ? Math.round(answer.shapeMs) : undefined} data-answer-ms={answer.answerMs != null ? Math.round(answer.answerMs) : undefined}>
			{flight.length > 1 ? <polyline className="mm-hint-flight" style={{ '--flight': color } as React.CSSProperties} points={toPoints(flight.map((point) => trackCx.toScreen(point)))} fill="none" strokeWidth={1.25} strokeDasharray="2 4" strokeLinecap="round" /> : null}
			{shape.map((piece) => (
				<GhostPiece key={piece.pieceId} trackCx={trackCx} piece={piece} scale={camera.view.scale} isOk={isOk && answer.kind !== 'remove'} color={color} />
			))}
			{proposal?.nextDot != null ? <NextDot position={trackCx.toScreen(proposal.nextDot)} color={color} /> : null}
		</g>
	);
};

const NextDot: React.FC<{ position: TVec2; color: string }> = (props) => {
	const { position, color } = props;
	return <circle className="mm-hint-flight" style={{ '--flight': color } as React.CSSProperties} cx={position.x} cy={position.y} r={4} fill="var(--canvas)" fillOpacity={0.7} strokeWidth={1.25} strokeDasharray="2 2" />;
};

/** A note past what's built, on the wall: a quiet mark on the guide line where it would be, saying what the bar offers */
export const PastBuiltMarkLayer: React.FC<{ trackCx: TrackCx }> = (props) => {
	const { trackCx } = props;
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
	const at = trackCx.toScreen(mark.point);
	return (
		<g className="mm-ghost-in" data-past-built>
			{/* Dashed, as nothing stands there yet, but bold enough to find on the dark wall too */}
			<circle cx={at.x} cy={at.y} r={5.5} fill="var(--track-wall)" stroke={color} strokeWidth={1.75} strokeDasharray="3 2" />
			<text className="mm-wall-mark" x={at.x + 11} y={at.y} dominantBaseline="central">
				{mark.words}
			</text>
		</g>
	);
};
