import { useFeatureState } from 'feature-react/state';
import { Anchor, FlipHorizontal2, Unplug } from 'lucide-react';
import React from 'react';
import { InspectorHeader, LinkRow, Panel, ScrubField, SelectField, SubPanel } from '@/components';
import { type TPiece, type TPlace, type TProject, type TProjectCommand, type TVec2, formatTime, freePosition, noteName, toHitKey, tieOf } from '@/modules/project';
import { bowlCatch, getPieceDefinition, isMusicalPiece, isPathPieceType, PIECE_TYPES, RAIL_LAYOUTS, type TPathPieceType, railLayoutInfo, resolvePiecePath, soundsHit, type TRailLayout, type TResolvedPiece, type TSimulationResult } from '@/modules/simulation';
import { unanchorPiece, unlinkPiece, attachState, patternLockWords, patternOfPiece, withPathType, withRailLayout } from '@/modules/building';
import { InspectorStatus, markStatus, type TStatusAction } from './StatusMark';
import { pieceWarnings, warningStatus } from './warnings';
import { useRunPreflight, PieceIcon } from '@/modules/canvas';
import type { StudioCx } from '@/modules/studio';
import { normalizeSurfaceAngle, toDegrees, toRadians } from './angles';
import { pieceParamPanels, showsLinkPanel, type TShapeSubPanel } from './piece-panels';
import { pathRide, pathRun, pieceKind, pieceTime, turnPathRun, withPathRun, worldRunSlope } from '@/modules/scene';
import { selectedPlainGroup } from './group-commands';
import { GroupIcon } from '@/modules/canvas';
import { plainGroupNotes } from './PatternInspector';
import { pieceAngle } from './step-loop';
import { timingStatus, type TTimingStatus } from './timing-status';

const pathPieceTypes = PIECE_TYPES.filter(isPathPieceType);

/**
 * Inspector for selected pieces like Figma UI3: a header with the tie and the status mark, then Position, Shape, the
 * collapsed Physics panel and the link panel of a linked piece (Plays or Moves With). A skin is Film's Appearance. A live
 * Pattern's piece reached inside it shows what it plays with its place and shape locked, like a Figma instance's child
 */
export const PieceInspector: React.FC<TPieceInspectorProps> = (props) => {
	const { cx, project, ids } = props;
	const result = useFeatureState(cx.simulation.$result);
	const selection = useFeatureState(cx.$selection);
	// Flip sits by the angle on the platform at the end of what's built
	const barTarget = useFeatureState(cx.bar.$state).target;
	// A piece's Problems and tips, from the one source the bar, Layers and the hit summary read
	const preflight = useRunPreflight(cx);
	const warnings = React.useMemo(() => pieceWarnings(preflight), [preflight]);
	const pieces = project.track.pieces.filter((piece) => ids.includes(piece.id));
	const first = pieces[0];
	if (first == null) return null;
	const type = first.type ?? 'platform';
	const definition = getPieceDefinition(type);
	const isSingle = pieces.length === 1;
	const label = definition?.label ?? type;
	const isSameType = pieces.every((piece) => piece.type === type);
	const kind = pieceKind(first);
	const isPath = kind === 'path' || kind === 'tube';
	const resolved = result?.pieces.find((item) => item.pieceId === first.id);
	const attach = attachState(project, first);
	const isFree = pieces.every((piece) => tieOf(piece) == null);
	// The Pattern fits its pieces' place and shape, so they change only through it or after Flatten
	const pattern = pieces.map((piece) => patternOfPiece(project, piece.id)).find((group) => group != null) ?? null;
	const lockReason = pattern != null ? patternLockWords(pattern) : null;
	const isLocked = lockReason != null;

	const angles = pieces.map(pieceAngle);
	const sharedAngle = angles.length > 0 && angles.every((angle) => Math.abs(angle - (angles[0] ?? 0)) < 1e-9) ? (angles[0] ?? null) : null;
	const link = isSingle ? tieOf(first) : undefined;
	const free = isSingle ? freePosition(first) : undefined;

	// Scrubs preview through the simulation without history; a release commits one edit
	function preview(edit: TPieceEdit): void {
		cx.simulation.startPreview(applyPieceEdit(project, pieces, edit).project);
	}
	// Lands only if the notes after it keep playing, or says which one stops first
	function commit(edit: TPieceEdit): void {
		const label = 'angle' in edit ? 'Tilt' : 'position' in edit ? 'Move' : 'Edit';
		void cx.simulation.landChecked(applyPieceEdit(project, pieces, edit).commands, { label, anyway: `${label} Anyway` });
		cx.simulation.endPreview();
	}
	const cancel = (): void => cx.simulation.endPreview();

	const angleEdit = (degrees: number): TPieceEdit => ({ angle: toRadians(degrees) });
	const contactEdit = (percent: number): TPieceEdit => ({ contactAt: percent / 100 });
	const positionEdit = (axis: 'x' | 'y', centimeters: number): TPieceEdit => ({ position: { [axis]: centimeters / 100 } });

	// A plain Group selected as a whole reads by its name, with its tiles below
	const group = selectedPlainGroup(project, selection);
	const groupNotes = group != null ? plainGroupNotes(project, group) : null;
	const title = group?.name ?? (isSingle ? (first.name ?? label) : isSameType ? `${pieces.length} ${label.toLowerCase()}s` : `${pieces.length} pieces`);
	// The same as a Pattern's, so Flatten changes only the icon: what it plays, else how many pieces it holds
	const ownSubtitle = group != null ? (groupNotes != null ? `${groupNotes.count} notes` : `${pieces.length} ${pieces.length === 1 ? 'piece' : 'pieces'}`) : isSingle ? tieLabel(project, first) : isSameType ? 'Multiple selection' : 'Different piece types';
	const subtitle = pattern != null ? `Part of ${pattern.name} · ${ownSubtitle}` : ownSubtitle;
	const position = free ?? resolved?.position ?? null;
	const warned = isSingle ? warnings.get(first.id) : undefined;
	const status = isSingle ? warningStatus(pieceStatus(project, first, resolved, result), warned) : null;
	const isBowl = kind === 'catcher';
	const isBowlMissed = isBowl && status?.tone === 'bad';
	// How long a rail is ridden is a fact, not a status: it reads in the subtitle, so only a status wears a mark
	const ride = rideWords(status);
	// What Fix can mend: a note it plays off time, a piece in the way, a tip or a Bowl that misses
	const isFixable = status != null && link != null && (((status.tone === 'bad' || status.tone === 'warn') && soundsHit(type, link)) || (resolved?.status === 'blocked' && !soundsHit(type, link)) || warned != null || isBowlMissed);

	return (
		<>
			<InspectorHeader
				icon={group != null ? <GroupIcon group={group} size={16} /> : <PieceIcon type={isSameType ? type : 'platform'} size={16} />}
				title={title}
				subtitle={ride != null ? `${subtitle} · ${ride}` : subtitle}
				onRename={isSingle ? (name) => cx.execute([{ type: 'addPiece', piece: { ...first, name } }]) : undefined}
				status={status == null || ride != null ? null : <PieceStatus cx={cx} status={status} subject={first.id} fixes={isFixable ? first.id : null} />}
			/>
			{/* A press on a locked field says why, with Flatten, as tilting the piece on the wall does */}
			<div
				className="contents"
				onPointerDownCapture={(event) => {
					if (pattern != null && event.target instanceof Element && event.target.closest('[data-disabled="true"], button:disabled') != null) cx.patterns.tellLocked(pattern, first.id, { isAlways: true });
				}}
			>
			{/* Several pieces at different angles have nothing in common to show here, so a lone "Mixed" never stands in for a section */}
			{isSingle || (sharedAngle != null && (!isPath || isFree) && !isBowl) ? (
			<Panel id="piece.position" title="Position">
				{isSingle && position != null ? (
					<>
						<ScrubField
							id="piece-x"
							label="X"
							name="X"
							value={Math.round(position.x * 1000) / 10}
							unit="cm"
							step={0.1}
							precision={1}
							disabled={!isFree || isLocked}
							disabledReason={lockReason ?? FOLLOWS_REASON}
							onPreview={(value) => preview(positionEdit('x', value))}
							onCommit={(value) => commit(positionEdit('x', value))}
							onCancel={cancel}
						/>
						<ScrubField
							id="piece-y"
							label="Y"
							name="Y"
							value={Math.round(position.y * 1000) / 10}
							unit="cm"
							step={0.1}
							precision={1}
							disabled={!isFree || isLocked}
							disabledReason={lockReason ?? FOLLOWS_REASON}
							onPreview={(value) => preview(positionEdit('y', value))}
							onCommit={(value) => commit(positionEdit('y', value))}
							onCancel={cancel}
						/>
					</>
				) : null}
				{(!isPath || isFree) && !isBowl ? (
					<ScrubField
						id="piece-angle"
						label="∠"
						name="Angle"
						value={sharedAngle == null ? null : Math.round(toDegrees(kind === 'box' ? normalizeSurfaceAngle(sharedAngle) : sharedAngle) * 10) / 10}
						unit="°"
						step={0.5}
						precision={1}
						min={kind === 'box' ? -90 : -360}
						max={kind === 'box' ? 90 : 360}
						disabled={isLocked}
						disabledReason={lockReason ?? undefined}
						onPreview={(value) => preview(angleEdit(value))}
						onCommit={(value) => commit(angleEdit(value))}
						onCancel={cancel}
					/>
				) : null}
				{isSingle && barTarget?.kind === 'note' && barTarget.piece?.id === first.id && cx.bar.canFlip ? (
					<button className="mm-icon-button self-center" data-size="medium" aria-label="Flip" onClick={() => cx.bar.flip()} title="Flip: tilt it the other way, as a hint in the bar (M)" type="button">
						<FlipHorizontal2 size={14} strokeWidth={1.7} />
					</button>
				) : null}
				{isPath && isSingle && resolved != null && first.path?.nodes == null ? <PathRunFields cx={cx} project={project} piece={first} resolved={resolved} lockReason={lockReason} /> : null}
				{link != null && attach.kind === 'linked' && kind === 'box' ? (
					<ScrubField
						id="piece-contact"
						label="Lands At"
						name="Where along the platform the marble lands"
						value={Math.round((link.contactAt ?? 0.5) * 100)}
						unit="%"
						step={0.5}
						min={0}
						max={100}
						disabled={isLocked}
						disabledReason={lockReason ?? undefined}
						onPreview={(value) => preview(contactEdit(value))}
						onCommit={(value) => commit(contactEdit(value))}
						onCancel={cancel}
					/>
				) : null}
			</Panel>
			) : null}
			{isSameType && definition != null ? <ParamsSections cx={cx} project={project} pieces={pieces} type={type} railLayout={sharedRailLayout(pieces)} lockReason={lockReason} /> : null}
			{showsLinkPanel(pieces) ? <AttachSection cx={cx} project={project} piece={first} lockReason={lockReason} /> : null}
			</div>
		</>
	);
};

/** Why X and Y are greyed out on a tied piece */
const FOLLOWS_REASON = 'Plays its note: drag it on the wall to move it, or Detach it to place it freely';

interface TPieceInspectorProps {
	cx: StudioCx;
	project: TProject;
	ids: string[];
}

/**
 * The inspector header's status mark for a piece or a note, with Fix first among its popover's actions when `fixes` names
 * the piece to fix. Fix says in the notice what it did or why it couldn't, as one undo step; while it works it isn't offered
 */
export const PieceStatus: React.FC<{ cx: StudioCx; status: TTimingStatus; subject: string; fixes?: string | null; actions?: TStatusAction[] }> = (props) => {
	const { cx, status, subject, fixes = null, actions = [] } = props;
	const trackCx = useFeatureState(cx.$trackCx);
	const fixing = useFeatureState(cx.assist.$fixing);
	const fix: TStatusAction[] = fixes != null && trackCx != null && fixing == null ? [{ label: 'Fix', title: 'Try to clear this problem without breaking a note (A)', run: () => void cx.assist.fix(fixes) }] : [];
	return <InspectorStatus status={markStatus(status, [...fix, ...actions])} subject={subject} />;
};


/** The header subtitle, the piece's tie as words.md names it: `Plays C4 · 0:03.2`, `Moves with Marble 1 at 0:03.2` or `None` */
function tieLabel(project: TProject, piece: TPiece): string {
	const attach = attachState(project, piece);
	if (attach.kind === 'free') return 'None';
	const marble = project.marbles.find((item) => item.id === attach.marbleId);
	if (attach.kind === 'anchored') return `Moves with ${marble?.name ?? 'a marble'} at ${formatTime(attach.time)}`;
	const index = marble?.hits.findIndex((item) => item.id === attach.hitId) ?? -1;
	const hit = marble?.hits[index];
	const note = hit?.pitch != null ? noteName(hit.pitch) : `Note ${index + 1}`;
	return hit == null ? 'Plays a note' : `Plays ${note} · ${formatTime(hit.time)}`;
}

/** The header status mark: the hit's timing for a platform that plays a note, what the marble does for a rail or tunnel */
export function pieceStatus(project: TProject, piece: TPiece, resolved: TResolvedPiece | undefined, result: TSimulationResult | null): TTimingStatus | null {
	const link = tieOf(piece);
	const type = piece.type ?? '';
	if (link == null) return null;
	const attach = attachState(project, piece);
	if (attach.kind === 'linked' && isMusicalPiece(type)) {
		const hit = result?.hits.find((item) => item.pieceId === piece.id || (item.marbleId === link.marbleId && item.hitId === link.hitId));
		const marble = project.marbles.find((item) => item.id === link.marbleId);
		const pitch = marble?.hits.find((item) => item.id === link.hitId)?.pitch;
		return timingStatus(resolved, hit, { marble: marble?.name, note: pitch == null ? undefined : noteName(pitch), piece: piece.name ?? undefined });
	}
	const kind = pieceKind(piece);
	if ((kind === 'path' || kind === 'tube' || kind === 'generated') && resolved != null && result != null) return rideStatus(project, resolved, result, link.marbleId);
	if (kind === 'catcher' && resolved != null && result != null) return bowlStatus(project, piece, resolved, result, link.marbleId);
	if (resolved?.status === 'blocked') return timingStatus(resolved, undefined, { marble: project.marbles.find((item) => item.id === link.marbleId)?.name });
	return null;
}

/** Whether the Bowl catches its marble: Catches, Missed, Bounces Out or Blocked, read from the simulation */
function bowlStatus(project: TProject, piece: TPiece, resolvedPiece: TResolvedPiece, result: TSimulationResult, marbleId: string): TTimingStatus {
	const marble = project.marbles.find((item) => item.id === marbleId)?.name ?? 'The marble';
	const caught = bowlCatch(result, piece);
	const enters = resolvedPiece.entryTime != null ? `Opens at ${formatTime(resolvedPiece.entryTime)}.\n` : '';
	switch (caught.status) {
		case 'caught':
			return {
				tone: 'good',
				label: 'Catches',
				detail: `${enters}${marble} lands in it at ${formatTime(caught.enterTime ?? 0)}.`
			};
		case 'escaped':
			return { tone: 'bad', label: 'Bounces Out', detail: `${enters}${marble} lands in it and bounces out.` };
		case 'blocked':
			return { tone: 'bad', label: 'Blocked', detail: `${marble} already passes through this spot earlier in its run` };
		case 'missed':
			return { tone: 'bad', label: 'Missed', detail: `${enters}${marble} falls past it without landing in it, or the film ends first.` };
	}
}

/** What the marble does on a rail or tunnel, read from the simulation */
/** "rides 0.6 s" for a rail ridden as it should be, said in a subtitle; null for a status that needs its mark */
export function rideWords(status: TTimingStatus | null): string | null {
	return status != null && status.tone === 'neutral' && status.label.startsWith('Rides') ? status.label.toLowerCase() : null;
}

function rideStatus(project: TProject, piece: TResolvedPiece, result: TSimulationResult, marbleId: string): TTimingStatus {
	const marble = project.marbles.find((item) => item.id === marbleId);
	const start = pieceTime(piece) ?? 0;
	const next = marble?.hits.find((hit) => hit.time > start + 1e-3);
	const nextIndex = next != null ? (marble?.hits.indexOf(next) ?? -1) : -1;
	const ride = pathRide(result, piece, marbleId, next?.time ?? result.duration);
	const label = getPieceDefinition(piece.type)?.label.toLowerCase() ?? 'piece';
	const marbleName = marble?.name ?? 'The marble';
	const starts = `Starts at ${formatTime(start)}.`;
	if (piece.status === 'blocked') return { tone: 'bad', label: 'Blocked', detail: `${marbleName} already passes through this spot earlier in its run` };
	if (ride.enter == null) return { tone: 'bad', label: 'Missed', detail: `${starts}\n${marbleName} passes the ${label} without touching it.` };
	if (ride.leave == null) {
		return next != null
			? { tone: 'bad', label: 'Still Riding', detail: `${starts}\n${marbleName} is still on the ${label} at note ${nextIndex + 1}.` }
			: { tone: 'neutral', label: 'Rides to End', detail: `${starts}\n${marbleName} stays on the ${label} to the end.` };
	}
	const rides = ride.leave - ride.enter;
	const flight = next == null ? '' : `, then falls ${(next.time - ride.leave).toFixed(2)} s to note ${nextIndex + 1}`;
	return { tone: 'neutral', label: `Rides ${rides.toFixed(1)} s`, detail: `${starts}\n${marbleName} leaves the ${label} after ${rides.toFixed(1)} s${flight}.` };
}

/**
 * The piece's tie, as one row that selects what it is tied to: the note a platform plays, or the marble and
 * moment a piece follows. The icon button detaches it in place.
 */
const AttachSection: React.FC<{ cx: StudioCx; project: TProject; piece: TPiece; lockReason: string | null }> = (props) => {
	const { cx, project, piece, lockReason } = props;
	const attach = attachState(project, piece);
	if (attach.kind === 'free') return null;
	const marble = project.marbles.find((item) => item.id === attach.marbleId);
	const hitIndex = marble?.hits.findIndex((item) => item.id === attach.hitId) ?? -1;
	const hit = marble?.hits[hitIndex];

	function detach(): void {
		const result = cx.simulation.$result.get();
		if (result == null) return;
		const [isOk, error, value] = attach.kind === 'linked' ? unlinkPiece(project, result, piece.id) : unanchorPiece(project, result, piece.id);
		if (!isOk) {
			cx.notify(error.message);
			return;
		}
		cx.execute(value.commands);
	}

	function openHit(): void {
		if (attach.kind === 'free') return;
		cx.$selection.set([toHitKey(attach.marbleId, attach.hitId)]);
		if (!cx.$playing.get() && hit != null) cx.$playhead.set(hit.time);
	}

	function openMarble(): void {
		if (attach.kind !== 'anchored') return;
		const marble = project.marbles.find((item) => item.id === attach.marbleId);
		if (marble != null) cx.$selection.set([marble.id]);
		if (!cx.$playing.get()) cx.$playhead.set(attach.time);
	}

	const marbleDot = <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: marble?.labelColor }} />;

	return (
		<Panel
			id="piece.attach"
			title={attach.kind === 'linked' ? 'Plays' : 'Moves With'}
			help="Drop a platform on a note's dot to play it, or any piece near a marble's line to move with it; Detach or ⌥-drag leaves it tied to nothing."
		>
			{attach.kind === 'linked' ? (
				<LinkRow
					title={`Select Note ${hitIndex + 1}`}
					onOpen={openHit}
					action={
						<button className="mm-icon-button" onClick={detach} disabled={lockReason != null} title={lockReason ?? 'Detach: keep it where it is, tied to nothing'} aria-label="Detach" type="button">
							<Unplug size={13} strokeWidth={1.9} />
						</button>
					}
				>
					<span className="inline-flex items-center gap-2">
						{marbleDot}
						<span>
							Note {hitIndex + 1}
							<span className="mm-insp-secondary">
								{hit?.pitch != null ? ` · ${noteName(hit.pitch)}` : ''} · {formatTime(hit?.time ?? 0)}
							</span>
						</span>
					</span>
				</LinkRow>
			) : (
				<LinkRow
					icon={<Anchor size={13} strokeWidth={1.9} className="shrink-0 text-[var(--text-secondary)]" />}
					title={`Select ${marble?.name ?? 'the marble'}`}
					onOpen={openMarble}
					action={
						<button className="mm-icon-button" onClick={detach} disabled={lockReason != null} title={lockReason ?? 'Detach: keep it where it is, tied to nothing'} aria-label="Detach" type="button">
							<Unplug size={13} strokeWidth={1.9} />
						</button>
					}
				>
					<span className="inline-flex items-center gap-2">
						{marbleDot}
						<span>
							{marble?.name ?? 'Marble'}
							<span className="mm-insp-secondary"> · {formatTime(attach.time)}</span>
						</span>
					</span>
				</LinkRow>
			)}
		</Panel>
	);
};

// MARK: - Rails and tunnels

/** Rail or Tunnel for a drawn path, switched in one edit that keeps the path and where it sits */
const PathTypeFields: React.FC<{ cx: StudioCx; project: TProject; pieces: TPiece[] }> = (props) => {
	const { cx, project, pieces } = props;
	const types = new Set(pieces.map((piece) => piece.type));
	const current = types.size === 1 ? [...types][0] : null;
	const layouts = new Set(pieces.map((piece) => piece.layout ?? 'path'));
	const layout = layouts.size === 1 ? [...layouts][0] : null;

	function switchTo(type: TPathPieceType): void {
		const switched: TPiece[] = [];
		for (const piece of pieces) switched.push(withPathType(piece, type, [...project.track.pieces, ...switched]));
		const commands = switched.filter((piece, index) => piece !== pieces[index]).map((piece): TProjectCommand => ({ type: 'addPiece', piece }));
		if (commands.length > 0) cx.execute(commands);
	}

	function setLayout(value: TRailLayout): void {
		if (cx.execute(pieces.map((piece): TProjectCommand => ({ type: 'addPiece', piece: withRailLayout(piece, value) })))) cx.$trackCx.get()?.revealOnceSimulated(pieces.map((piece) => piece.id));
	}

	return (
		<>
			<div className="mm-segmented" data-span="2" role="radiogroup" aria-label="Rail or tunnel">
				{pathPieceTypes.map((type) => (
					<button
						key={type}
						className="inline-flex items-center justify-center gap-1.5"
						role="radio"
						aria-checked={current === type}
						data-active={current === type}
						onClick={() => switchTo(type)}
						type="button"
					>
						<PieceIcon type={type} size={14} />
						{getPieceDefinition(type)?.label ?? type}
					</button>
				))}
			</div>
			{current === 'rail' ? (
				<SelectField
					id="rail-layout"
					label="Layout"
					span={2}
					value={layout ?? ''}
					options={RAIL_LAYOUTS.map((value) => ({ value, label: railLayoutInfo[value].label }))}
					onChange={(value) => setLayout(value as TRailLayout)}
				/>
			) : null}
		</>
	);
};

/** Length and slope of a rail or tunnel run, edited by scaling and turning it around the entry */
const PathRunFields: React.FC<{ cx: StudioCx; project: TProject; piece: TPiece; resolved: TResolvedPiece; lockReason: string | null }> = (props) => {
	const { cx, project, piece, resolved: resolvedPiece, lockReason } = props;
	const type = piece.type ?? 'rail';
	const controls = resolvePiecePath(type, piece.path?.points);
	const run = pathRun(controls);
	const world = worldRunSlope(resolvedPiece, controls);

	const withLength = (centimeters: number): TVec2[] => withPathRun(controls, centimeters / 100, run.slope);
	const withSlope = (degrees: number): TVec2[] => turnPathRun(controls, -(toRadians(degrees) - world.slope) * world.direction);
	const pathProject = (points: TVec2[]): TProject => ({
		...project,
		track: { ...project.track, pieces: project.track.pieces.map((item) => (item.id === piece.id ? { ...item, path: { points } } : item)) }
	});
	const commitPath = (points: TVec2[]): void => {
		cx.execute([{ type: 'updatePiece', pieceId: piece.id, patch: { path: { points } } }]);
		cx.simulation.endPreview();
	};

	return (
		<>
			<ScrubField
				id="path-length"
				label="Length"
				name="Length"
				value={Math.round(run.length * 1000) / 10}
				unit="cm"
				step={0.2}
				precision={1}
				min={3}
				max={60}
				disabled={lockReason != null}
				disabledReason={lockReason ?? undefined}
				onPreview={(value) => cx.simulation.startPreview(pathProject(withLength(value)))}
				onCommit={(value) => commitPath(withLength(value))}
				onCancel={() => cx.simulation.endPreview()}
			/>
			<ScrubField
				id="path-slope"
				label="Slope"
				name="Slope"
				value={Math.round(toDegrees(world.slope) * 10) / 10}
				unit="°"
				step={0.25}
				precision={1}
				min={-30}
				max={60}
				disabled={lockReason != null}
				disabledReason={lockReason ?? undefined}
				onPreview={(value) => cx.simulation.startPreview(pathProject(withSlope(value)))}
				onCommit={(value) => commitPath(withSlope(value))}
				onCancel={() => cx.simulation.endPreview()}
			/>
		</>
	);
};

// MARK: - Shape and Physics

/** The piece type's parameters in two panels: its size, open like Position, its fine values in named sub-panels, and how it behaves, collapsed */
const ParamsSections: React.FC<{ cx: StudioCx; project: TProject; pieces: TPiece[]; type: string; railLayout: TRailLayout | undefined; lockReason: string | null }> = (props) => {
	const { type, railLayout, cx, project, pieces, lockReason } = props;
	const panels = pieceParamPanels(type, railLayout);
	const isPath = pieces.every((piece) => isPathPieceType(piece.type));
	return (
		<>
			{panels.shape.length > 0 || panels.subPanels.length > 0 || isPath ? (
				<ParamsPanel {...props} id="piece.shape" title="Shape" help="The piece's hitbox, what a marble touches and what skins in Film follow; Depth only sets how far it stands out of the wall." names={panels.shape} subPanels={panels.subPanels} isOpen>
					{isPath && lockReason == null ? <PathTypeFields cx={cx} project={project} pieces={pieces} /> : null}
				</ParamsPanel>
			) : null}
			{panels.physics.length > 0 ? <ParamsPanel {...props} id="piece.physics" title="Physics" names={panels.physics} /> : null}
		</>
	);
};

/** One panel of parameters, collapsed unless `isOpen`, its fine values in named sub-panels after the rest */
const ParamsPanel: React.FC<{ cx: StudioCx; project: TProject; pieces: TPiece[]; type: string; id: string; title: string; help?: string; names: string[]; subPanels?: TShapeSubPanel[]; isOpen?: boolean; lockReason: string | null; children?: React.ReactNode }> = (props) => {
	const { cx, project, pieces, type, id, title, help, names, subPanels = [], isOpen = false, lockReason, children } = props;
	return (
		<Panel id={id} title={title} {...(help != null ? { help } : {})} defaultCollapsed={!isOpen} isDense>
			{children}
			<ParamFields cx={cx} project={project} pieces={pieces} type={type} names={names} lockReason={lockReason} />
			{subPanels.map((panel) => (
				<SubPanel key={panel.id} id={panel.id} title={panel.title}>
					<ParamFields cx={cx} project={project} pieces={pieces} type={type} names={panel.names} lockReason={lockReason} />
				</SubPanel>
			))}
		</Panel>
	);
};

/** A piece type's parameter fields, with units people read: cm, mm, ms, rpm */
const ParamFields: React.FC<{ cx: StudioCx; project: TProject; pieces: TPiece[]; type: string; names: string[]; lockReason: string | null }> = (props) => {
	const { cx, project, pieces, type, names, lockReason } = props;
	const definition = getPieceDefinition(type);
	if (definition == null) return null;

	return (
		<>
			{names.map((name) => {
				const spec = definition.params[name];
				if (spec == null) return null;
				const label = spec.short ?? spec.label;
				const display = displayUnit(name, spec.unit, spec.integer === true);
				const values = pieces.map((piece) => resolvedParam(piece, name));
				const shared = values.every((value) => Math.abs(value - (values[0] ?? 0)) < 1e-12) ? (values[0] ?? null) : null;
				const edit = (value: number): TPieceEdit => ({ params: { [name]: value / display.factor } });
				return (
					<ScrubField
						key={name}
						id={`piece-param-${name}`}
						label={label}
						name={spec.label}
						// A name as long as Thickness takes the whole row, so its value and unit show beside it at 1024
						span={label.length >= 9 ? 2 : undefined}
						value={shared == null ? null : Math.round(shared * display.factor * 10 ** display.precision) / 10 ** display.precision}
						unit={display.unit}
						step={display.step}
						precision={display.precision}
						min={spec.min * display.factor}
						max={spec.max * display.factor}
						disabled={lockReason != null}
						disabledReason={lockReason ?? undefined}
						onPreview={(value) => cx.simulation.startPreview(applyPieceEdit(project, pieces, edit(value)).project)}
						onCommit={(value) => {
							cx.execute(applyPieceEdit(project, pieces, edit(value)).commands);
							cx.simulation.endPreview();
						}}
						onCancel={() => cx.simulation.endPreview()}
					/>
				);
			})}
		</>
	);
};

function displayUnit(name: string, unit: string, isInteger: boolean): { unit: string; factor: number; step: number; precision: number } {
	if (isInteger) return { unit: '', factor: 1, step: 0.05, precision: 0 };
	switch (unit) {
		case 'm':
			// A piece's Shape reads in one unit, centimeters; only the wires' fine sizes are millimeters
			return name === 'radius' || name === 'gap' || name === 'bore'
				? { unit: 'mm', factor: 1000, step: 0.05, precision: 1 }
				: { unit: 'cm', factor: 100, step: 0.1, precision: 1 };
		case 's':
			return { unit: 'ms', factor: 1000, step: 2, precision: 0 };
		case 'rad':
			return { unit: '°', factor: 180 / Math.PI, step: 0.5, precision: 1 };
		case 'rad/s':
			return { unit: 'rpm', factor: 60 / (2 * Math.PI), step: 0.5, precision: 0 };
		case '°':
			return { unit: '°', factor: 1, step: 0.5, precision: 0 };
		default:
			return { unit: '', factor: 1, step: 0.02, precision: 2 };
	}
}

// MARK: - Edits

interface TPieceEdit {
	/** Where a tied piece's marble lands along it */
	contactAt?: number;
	params?: Record<string, number>;
	angle?: number;
	/** Free position, ignored for tied pieces */
	position?: Partial<TVec2>;
}

/**
 * The same edit for every piece, as a preview project and as the commands that commit it. An edited tie drops a pin,
 * so the piece follows its hit.
 */
function applyPieceEdit(project: TProject, pieces: TPiece[], edit: TPieceEdit): { project: TProject; commands: TProjectCommand[] } {
	const commands: TProjectCommand[] = [];
	const edited = new Map<string, TPiece>();
	for (const piece of pieces) {
		const patch: { angle?: number; place?: TPlace; params?: Record<string, number> } = {};
		const link = tieOf(piece);
		if (link != null && (edit.contactAt != null || edit.angle != null)) {
			if (edit.contactAt != null) patch.place = { ...link, contactAt: edit.contactAt };
			if (edit.angle != null) patch.angle = edit.angle;
		} else if (piece.place.kind === 'free' && (edit.angle != null || edit.position != null)) {
			if (edit.position != null) patch.place = { kind: 'free', position: { ...piece.place.position, ...edit.position } };
			if (edit.angle != null) patch.angle = edit.angle;
		}
		if (edit.params != null) patch.params = { ...piece.params, ...edit.params };
		if (Object.keys(patch).length > 0) commands.push({ type: 'updatePiece', pieceId: piece.id, patch });
		edited.set(piece.id, { ...piece, ...patch });
	}
	return { project: { ...project, track: { ...project.track, pieces: project.track.pieces.map((piece) => edited.get(piece.id) ?? piece) } }, commands };
}

/** The layout all these rails share, Drawn when none is set, or undefined when they differ */
function sharedRailLayout(pieces: TPiece[]): TRailLayout | undefined {
	const layouts = new Set(pieces.map((piece) => piece.layout ?? 'path'));
	return layouts.size === 1 ? [...layouts][0] : undefined;
}

function resolvedParam(piece: TPiece, name: string): number {
	return piece.params[name] ?? getPieceDefinition(piece.type)?.params[name]?.default ?? 0;
}
