import { useFeatureState } from 'feature-react/state';
import { Spline } from 'lucide-react';
import React from 'react';
import { InspectorHeader, LinkRow, Panel, ScrubField, SubPanel } from '@/components';
import { isPatternGroup, type TGroup, type TMarble, type TPiece, type TPatternGroup, type TProject, type TProjectCommand, tieOf } from '@/modules/project';
import { findLongGaps, groupProblems, hitsInRange, isPatternKind, MAX_TILT, patternOfKind, patternOfPiece, patternSpan } from '@/modules/building';
import { useRunPreflight } from '@/modules/canvas';
import { getPieceDefinition } from '@/modules/simulation';
import type { StudioCx } from '@/modules/studio';
import { acceptWords, isBadProposal, restWords } from './bar';
import { GroupIcon } from '@/modules/canvas';
import { InspectorStatus, markStatus, type TStatusAction } from './StatusMark';
import { pieceWarnings, warningsOf, warningStatus } from './warnings';
import { pieceStatus, rideWords } from './PieceInspector';
import { FLATTEN_HELP, groupSelection, type TPatternTarget } from './PatternsCx';
import type { TTimingStatus } from './timing-status';

/**
 * A rest, from the bar or dragged out in the strip: "Rest · 2.0 s" before its note, as the bar says it, and what fills it,
 * or Empty with what the bar would add, which is the bar's own accept
 */
export const PatternRangeInspector: React.FC<{ cx: StudioCx; project: TProject; target: { marbleId: string; from: number; to: number } }> = (props) => {
	const { cx, project, target } = props;
	const bar = useFeatureState(cx.bar.$state);
	const marble = project.marbles.find((item) => item.id === target.marbleId);
	const filler = project.track.pieces.find((piece) => piece.id === findLongGaps(project, target.marbleId).find((gap) => gap.from <= target.from + 1e-3 && gap.to >= target.to - 1e-3)?.bridgedBy);
	const fillerGroup = filler != null ? patternOfPiece(project, filler.id) : null;
	const isBarHere = bar.target?.kind === 'rest' && bar.target.marbleId === target.marbleId && Math.abs(bar.target.gap.to - target.to) < 1e-3;
	const proposal = bar.choice != null ? bar.answers[bar.choice]?.proposal : undefined;
	const add = isBarHere && bar.target != null && bar.choice != null && filler == null ? acceptWords(project, bar.target, bar.choice, proposal != null && isBadProposal(proposal), proposal) : null;
	return (
		<>
			<InspectorHeader icon={<Spline size={16} strokeWidth={1.7} />} title={restWords(target.to - target.from)} subtitle={restSubtitle(marble, target.to)} />
			<Panel id="rest.filledBy" title="Filled By">
				{filler != null ? (
					<LinkRow icon={fillerGroup != null ? <GroupIcon group={fillerGroup} /> : undefined} title={`Select ${fillerGroup?.name ?? filler.name ?? 'it'}`} onOpen={() => cx.$selection.set(fillerGroup != null ? groupSelection(fillerGroup) : [filler.id])}>
						{fillerGroup?.name ?? filler.name ?? getPieceDefinition(filler.type)?.label ?? 'Piece'}
					</LinkRow>
				) : (
					<div className="mm-insp-row mm-rest-empty" data-span="2">
						<span className="mm-insp-secondary">Empty</span>
						{add != null ? (
							<button className="mm-notice-action" disabled={proposal?.status === 'refused'} onClick={() => cx.bar.enter()} title={`${add}, as the bar's ⏎ does`} type="button">
								{add}
							</button>
						) : null}
					</div>
				)}
			</Panel>
		</>
	);
};

/** "Before Note 12 · Melody": which note a rest leads to, as the bar's ◀ ▶ count them */
function restSubtitle(marble: Pick<TMarble, 'name' | 'hits'> | undefined, to: number): string {
	const number = noteAfterRest(marble, to);
	return number != null ? `Before Note ${number} · ${marble?.name ?? ''}` : (marble?.name ?? '');
}

/** The number of the note a rest ending at `to` leads to, or null */
function noteAfterRest(marble: Pick<TMarble, 'hits'> | undefined, to: number): number | null {
	const index = marble?.hits.findIndex((hit) => hit.time >= to - 1e-3) ?? -1;
	return index >= 0 ? index + 1 : null;
}

/** What a plain Group plays, when that's a run of a marble's notes: a Pattern can then take its place */
export function plainGroupNotes(project: TProject, group: TGroup): { marbleId: string; from: number; to: number; count: number } | null {
	const ties = project.track.pieces.filter((piece) => group.pieceIds.includes(piece.id)).flatMap((piece) => tieOf(piece) ?? []);
	const marbleId = ties[0]?.marbleId;
	const marble = project.marbles.find((item) => item.id === marbleId);
	if (marble == null || marbleId == null || ties.some((tie) => tie.marbleId !== marbleId)) return null;
	const hitIds = new Set(ties.map((tie) => tie.hitId));
	const times = marble.hits.filter((hit) => hitIds.has(hit.id)).map((hit) => hit.time);
	return times.length > 1 ? { marbleId, from: Math.min(...times), to: Math.max(...times), count: times.length } : null;
}

/** A Group: Width and Hop Height, like Blender's Adjust Last Operation. Using them fits it again */
export const GroupInspector: React.FC<{ cx: StudioCx; project: TProject; groupId: string }> = (props) => {
	const { cx, project, groupId } = props;
	const trackCx = useFeatureState(cx.$trackCx);
	const result = useFeatureState(cx.simulation.$result);
	// Its pieces' Problems and tips, from the one source the bar, Layers and the hit summary read
	const preflight = useRunPreflight(cx);
	const warnings = React.useMemo(() => pieceWarnings(preflight), [preflight]);
	const group = project.track.groups.filter(isPatternGroup).find((item) => item.id === groupId);
	const marble = project.marbles.find((item) => item.id === group?.marbleId);
	const span = group != null && marble != null ? patternSpan(marble, group) : null;
	if (group == null || marble == null || trackCx == null || span == null) return null;
	const target: TPatternTarget = { marbleId: group.marbleId, from: span.from, to: span.to, group };
	const { kind } = group.pattern;
	const pattern = patternOfKind(kind);
	const isRail = pattern?.takes === 'silence';
	const problems = groupProblems(project, result, group);
	const count = hitsInRange(marble, span.from, span.to).length;
	// One line: the times are on its block in the strip and in its tooltip
	const before = isRail ? noteAfterRest(marble, span.to) : null;
	// A rest's rail by the note it leads to, short enough to stay one line beside its mark; its length is on its block
	const subtitle = isRail ? (before != null ? `Before Note ${before}` : restWords(span.to - span.from)) : `${count} ${count === 1 ? 'note' : 'notes'}`;
	const widthRange = pattern?.widthRange;
	const hasFields = isPatternKind(kind) && widthRange != null;
	// A Curved Rail has nothing to set in its Pattern: no empty Pattern section under it, only its Shape's Spread
	const hasPanel = hasFields || !isRail;
	// A Curved Rail has nothing to set, so its header says what the marble does on it, as a piece's does: rides 1.0 s
	const rail = isRail ? project.track.pieces.find((piece) => group.pieceIds.includes(piece.id)) : undefined;
	const railStatus = rail != null ? pieceStatus(project, rail, result?.pieces.find((item) => item.pieceId === rail.id), result) : null;
	// A ride that goes as it should is a fact beside its note, not a mark that reads as a status
	const ride = rideWords(railStatus);
	// The worst warning on any of its pieces wears the mark its piece would, so a warning folded inside it still shows
	const warned = warningStatus(ride == null ? railStatus : null, warningsOf(warnings, group.pieceIds));
	// A note the Pattern doesn't play is its Problem, in the mark's popover with what to do, as every other layer says it
	const status: TTimingStatus | null = problems.length > 0 ? { tone: 'bad', label: problems.length === 1 ? "A Note Doesn't Play" : `${problems.length} Notes Don't Play`, detail: [...problems.map((problem) => problem.words), ...(warned?.tone === 'bad' && warned.detail != null ? [warned.detail] : [])].join('\n') } : warned;
	const fitAgain: TStatusAction[] = isPatternKind(kind) ? [{ label: `Fit ${group.name} Again`, title: 'Fit the Pattern to its notes again with its settings', run: () => void trackCx.studio.patterns.apply(target, kind) }] : [];
	const actions: TStatusAction[] = problems.length > 0 ? [...fitAgain, { label: 'Flatten', title: FLATTEN_HELP, run: () => trackCx.studio.patterns.flatten(group) }] : [];
	return (
		<>
			<InspectorHeader icon={<GroupIcon group={group} size={16} />} title={group.name} subtitle={ride != null ? `${subtitle} · ${ride}` : subtitle} status={status != null ? <InspectorStatus status={markStatus(status, actions)} subject={group.id} /> : null} />
			{hasPanel ? (
				<Panel id="pattern" title="Pattern" isGrid={false}>
					{hasFields && widthRange != null ? (
						<div className="mm-insp-grid mm-pattern-fields">
							{/* One field per setting that scrubs from its label, like a Blender modifier's and Figma's fields: no slider beside it */}
							<ScrubField
								id="pattern-width"
								label="Width"
								name="Width"
								value={Math.round(group.pattern.width * 100)}
								unit="cm"
								step={0.1}
								min={Math.round(widthRange.min * 100)}
								max={Math.round(widthRange.max * 100)}
								span={2}
								onCommit={(value) => void trackCx.studio.patterns.apply(target, kind, { width: value / 100 })}
							/>
							{/* The share of its landing speed the marble keeps on each bar, as a percent like a Blender factor shown in %. Each
							    field takes a row, so Hop Height and its unit read whole in a 1024 window */}
							<ScrubField span={2} id="pattern-bounce" label="Hop Height" name="Hop Height: how high the marble hops between platforms, as the share of its landing speed it keeps" value={Math.round(group.pattern.bounce * 1000) / 10} unit="%" step={1} precision={0} min={30} max={70} onCommit={(value) => void trackCx.studio.patterns.apply(target, kind, { bounce: value / 100 })} />
							{/* The steepest a bar may tilt: 40° suits most Patterns, so it waits one click away for one it doesn't */}
							<SubPanel id="pattern.limits" title="Limits">
								<ScrubField id="pattern-tilt" label="Tilt Limit" name="Tilt Limit: the steepest a platform may tilt" value={group.pattern.maxTilt ?? MAX_TILT} unit="°" step={0.25} min={20} max={70} span={2} onCommit={(maxTilt) => void trackCx.studio.patterns.apply(target, kind, { maxTilt })} />
							</SubPanel>
						</div>
					) : null}
					<TiltNote project={project} group={group} />
				</Panel>
			) : null}
			<FreeShapePanel cx={cx} project={project} group={group} isRail={isRail} />
		</>
	);
};

/**
 * The one part of a live Pattern's Shape that's free, as no hitbox reads it: a Zigzag's or Staircase's bar Depth, a Curved
 * Rail's Spread between its two rails in the film. Width and the fit own the rest, and fitting again keeps what's set here
 */
const FreeShapePanel: React.FC<{ cx: StudioCx; project: TProject; group: TPatternGroup; isRail: boolean }> = (props) => {
	const { cx, project, group, isRail } = props;
	const type = isRail ? 'rail' : 'platform';
	const key = isRail ? 'gap' : 'depth';
	const spec = getPieceDefinition(type)?.params[key];
	const pieces = project.track.pieces.filter((piece) => piece.type === type && group.pieceIds.includes(piece.id));
	const [first] = pieces;
	if (first == null || spec == null) return null;
	const name = spec.short ?? spec.label;
	const valueOf = (piece: TPiece): number => piece.params[key] ?? spec.default;
	const isShared = pieces.every((piece) => Math.abs(valueOf(piece) - valueOf(first)) < 1e-9);
	const withValue = (piece: TPiece, value: number): TProjectCommand => ({ type: 'updatePiece', pieceId: piece.id, patch: { params: { ...piece.params, [key]: value } } });
	return (
		<Panel id="pattern.shape" title="Shape" isDense>
			<ScrubField
				id={`pattern-${key}`}
				label={name}
				name={name}
				value={isShared ? Math.round(valueOf(first) * 1000) / 10 : null}
				unit="cm"
				step={0.1}
				precision={1}
				min={spec.min * 100}
				max={spec.max * 100}
				onCommit={(value) => cx.execute(pieces.map((piece) => withValue(piece, value / 100)))}
			/>
		</Panel>
	);
};

const TiltNote: React.FC<{ project: TProject; group: TPatternGroup }> = (props) => {
	const { project, group } = props;
	const tilts = project.track.pieces.filter((piece) => group.pieceIds.includes(piece.id) && piece.type === 'platform').map((piece) => Math.abs(tieOf(piece) != null ? piece.angle : 0) * (180 / Math.PI));
	if (!tilts.length) return null;
	const steepest = Math.max(...tilts);
	if (steepest <= MAX_TILT + 0.5) return null;
	return <p className="mm-pattern-note">Platforms tilt up to {steepest.toFixed(0)}°, past the usual {MAX_TILT}°.</p>;
};
