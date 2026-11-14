import { useFeatureState } from 'feature-react/state';
import { AudioLines, ChevronDown, ChevronUp, FileMusic, Globe, Sparkles } from 'lucide-react';
import React from 'react';
import { InspectorHeader, InspectorMenuContext, FileField, LinkRow, Panel, ReadoutField, ResetButton, ScrubField, SelectField, SubPanel, TextField, type TMenuEntry } from '@/components';
import { PieceIcon, useRunPreflight } from '@/modules/canvas';
import { causeActions, unreachableActions, GroupInspector, PatternRangeInspector, InspectorStatus, markStatus, PieceInspector, PieceStatus, pieceWarnings, StatusGlyph, timingStatus, warningStatus, auditionNote, handNotes } from '@/modules/track';
import { BUILD_DEFAULTS, canMakeBacking, hitReach, isUnreachable, OUTSIDE_SONG_LABEL, releaseFixFor, unreachableStatus, type TBuildSettings } from '@/modules/building';
import { CameraInspector, commonPieceType, skinActionItems, FollowingDecor, FormatField, ImagePanel, GroupSkin, PieceSkin, ShotInspector, MarbleSkin, ThemeRow, DecorInspector, DecorGroupInspector,MadeInBlenderInspector, KeyLightInspector, LightInspector, WallInspector } from '@/modules/film';
import { THEME_HELP, type TSkinned } from '@/modules/scene';
import { autoLevelLabel, DEFAULT_BACKING_INSTRUMENT, DEFAULT_HIT_VELOCITY, findMarbleConflicts, formatLevel, instruments, LEVEL_CHOICES, marbleSounds, melodyMarbleId, MIN_HIT_GAP, BACKING_COLOR, partCountWords, partNotePlayers, partNoteTime, selectedPartNotes, type TSelectedPartNotes } from '@/modules/music';
import { BACKING_ID, timedShots, type THit, type TMarble, type TMarbleSong, type TProject, type TVec2, formatSignedTime, formatTime, parseSignedTime, noteName, parseNoteName, stepPitch, KEY_LIGHT_ID, parseHitKey, toHitKey, parseTime, backingSong, backingOf, isTrimmed, marbleSong, MIN_SONG_LENGTH, shownSongs, songFileSpan, songPlayedPart, tiedToSong, tieLabel, tieOf, toSongKey } from '@/modules/project';
import { getPieceDefinition } from '@/modules/simulation';
import { inspectorTarget, type TInspectorTarget } from './inspector-target';
import { getCommand, isCommandEnabled } from './commands';
import { blenderItems } from './menus';
import { moveMarbleStart, withMarbleStart } from './marble-start';
import { SONG_LAYER_LABEL } from './song-layer';
import { REMOVE_OUTSIDE_LABEL } from './SourcesCx';
import type { StudioCx, TWorkspace } from './StudioCx';

/**
 * Properties of the selection, like Figma UI3's properties panel: a header row and sections for the selected layer, or the Scene without one. Each layer owns its settings: the
 * Song its file and Backing, the Camera its frame and rig, a marble, a piece, a hit, a shot or a Decor layer their own.
 */
export const Inspector: React.FC<TInspectorProps> = (props) => {
	const { cx } = props;
	const history = useFeatureState(cx.$history);
	const selection = useFeatureState(cx.$selection);
	const workspace = useFeatureState(cx.$workspace);
	const project = history?.present;
	if (project == null) return null;
	const target = inspectorTarget(project, selection, workspace);

	return (
		<aside className="mm-inspector" aria-label="Inspector" data-quick-help="inspector">
			<div className="mm-insp-scroll">
				<InspectorMenuContext value={workspace === 'film' ? headerMenu(cx, project, target) : null}>
					<TargetInspector cx={cx} project={project} target={target} workspace={workspace} />
				</InspectorMenuContext>
			</div>
		</aside>
	);
};

/** The inspector of the selected layer; Track and Film differ only in what a piece shows (shape or skin) */
const TargetInspector: React.FC<{ cx: StudioCx; project: TProject; target: TInspectorTarget; workspace: TWorkspace }> = (props) => {
	const { cx, project, target, workspace } = props;
	const isFilm = workspace === 'film';
	switch (target.kind) {
		case 'pieces': {
			if (!isFilm) return <PieceInspector cx={cx} project={project} ids={target.ids} />;
			const pieces = project.track.pieces.filter((piece) => target.ids.includes(piece.id));
			return <PieceSkin cx={cx} project={project} pieces={pieces} />;
		}
		case 'hits': {
			const fromPart = selectedPartNotes(project, target.keys);
			return fromPart != null ? <PartNoteInspector cx={cx} project={project} selected={fromPart} /> : <HitInspector cx={cx} project={project} hitKeys={target.keys} />;
		}
		case 'group': {
			const group = project.track.groups.find((item) => item.id === target.id);
			if (isFilm && group != null) return <GroupSkin cx={cx} project={project} group={group} />;
			return <GroupInspector cx={cx} project={project} groupId={target.id} />;
		}
		case 'patternRange':
			return <PatternRangeInspector cx={cx} project={project} target={target} />;
		case 'shot': {
			const shot = timedShots(project).find((item) => item.id === target.id);
			return shot == null ? null : <ShotInspector cx={cx} project={project} shot={shot} />;
		}
		case 'marble': {
			const marble = project.marbles.find((item) => item.id === target.marbleId);
			if (marble == null) return null;
			return (
				<>
					<MarbleInspector cx={cx} project={project} marble={marble} isFilm={isFilm} appearance={isFilm ? <MarbleSkin cx={cx} project={project} marble={marble} /> : null} />
					{isFilm ? <FollowingDecor cx={cx} project={project} body={{ kind: 'marble', id: marble.id }} /> : null}
				</>
			);
		}
		case 'song':
			return <SongInspector cx={cx} project={project} songId={target.id} />;
		case 'camera':
			return <CameraInspector cx={cx} project={project} />;
		// Lights and Decor belong to Film; inspectorTarget shows the Scene for them in Track
		case 'wall':
			return <WallInspector cx={cx} project={project} isFilm={isFilm} />;
		case 'light': {
			if (target.id === KEY_LIGHT_ID) return <KeyLightInspector cx={cx} project={project} />;
			const light = project.film.lights.added.find((item) => item.id === target.id);
			return light == null ? null : <LightInspector cx={cx} project={project} light={light} />;
		}
		case 'decor': {
			const decor = project.film.decor.find((item) => item.id === target.id);
			return decor == null ? null : <DecorInspector key={decor.id} cx={cx} project={project} decor={decor} />;
		}
		case 'decorItems':
			return <InspectorHeader icon={<Sparkles size={16} strokeWidth={1.7} />} title={`${target.ids.length} Decor Items`} subtitle="Multiple selection" />;
		case 'decorGroup': {
			const group = project.film.decorGroups.find((item) => item.id === target.id);
			return group == null ? null : <DecorGroupInspector key={group.id} cx={cx} project={project} group={group} />;
		}
		case 'madeInBlender':
			return <MadeInBlenderInspector key={target.name} cx={cx} project={project} name={target.name} />;
		case 'scene':
			return <SceneInspector cx={cx} project={project} isFilm={isFilm} />;
	}
};

interface TInspectorProps {
	cx: StudioCx;
}

/**
 * The header ⋯ in Film, one place for what opens in Blender, as Paper and Figma keep a layer's actions in its header:
 * a body's or Pattern's skin with Make a Copy for a Pack's, and Decor, a Made in Blender object or the Camera in the
 * scene, the same as their right-click. The Scene, the wall, lights and the song have none.
 */
function headerMenu(cx: StudioCx, project: TProject, target: TInspectorTarget): TMenuEntry[] | null {
	const skinItems = (bodies: readonly TSkinned[]): TMenuEntry[] => skinActionItems(cx, project, bodies, isCommandEnabled(cx, getCommand('film.editInBlender')));
	switch (target.kind) {
		case 'pieces':
			return skinItems(project.track.pieces.filter((piece) => target.ids.includes(piece.id)));
		case 'marble':
			return skinItems(project.marbles.filter((marble) => marble.id === target.marbleId));
		case 'group': {
			const members = project.track.pieces.filter((piece) => project.track.groups.find((group) => group.id === target.id)?.pieceIds.includes(piece.id) === true);
			const type = commonPieceType(members) ?? 'platform';
			return skinItems(members.filter((piece) => piece.type === type));
		}
		case 'decor':
		case 'decorItems':
		case 'madeInBlender':
		case 'camera':
			return blenderItems(cx);
		default:
			return null;
	}
}

// MARK: - Marble

/** A marble's header and settings; in Film its Appearance comes right after the header, before Sound */
const MarbleInspector: React.FC<{ cx: StudioCx; project: TProject; marble: TMarble; isFilm: boolean; appearance: React.ReactNode }> = (props) => {
	const { cx, project, marble, isFilm, appearance } = props;
	const conflicts = findMarbleConflicts(marble).size;

	const release = marble.start;
	const releaseAt = (patch: Partial<TVec2>): TMarble['start'] => ({ ...release, position: { ...release.position, ...patch } });
	function previewRelease(patch: Partial<TVec2>): void {
		cx.simulation.startPreview({ ...project, marbles: project.marbles.map((item) => (item.id === marble.id ? { ...item, start: releaseAt(patch) } : item)) });
	}
	function commitRelease(patch: Partial<TVec2>): void {
		cx.execute([{ type: 'updateMarble', marbleId: marble.id, patch: { start: releaseAt(patch) } }]);
		cx.simulation.endPreview();
	}

	return (
		<>
			<InspectorHeader
				icon={<span className="h-3 w-3 rounded-full" style={{ background: marble.labelColor }} />}
				title={marble.name}
				subtitle={`Marble · ${marble.hits.length} ${marble.hits.length === 1 ? 'note' : 'notes'}`}
				onRename={(name) => cx.execute([{ type: 'updateMarble', marbleId: marble.id, patch: { name } }])}
				status={
					conflicts > 0 ? (
						<InspectorStatus subject={marble.id} status={markStatus({ tone: 'bad', label: `${conflicts} Too Close`, detail: `${conflicts === 1 ? 'A note is' : `${conflicts} notes are`} less than ${MIN_HIT_GAP * 1000} ms from the next one. Drag them apart or move them to another marble.` })} />
					) : null
				}
			/>
			{appearance}
			{marbleSounds(project, marble) ? (
				<Panel id="marble.sound" title="Sound">
					<SoundField
						id="marble-sound"
						value={marble.sound}
						onChange={(sound) => {
							if (cx.execute([{ type: 'updateMarble', marbleId: marble.id, patch: { sound } }])) auditionNote(cx, marble.id, firstPitch(marble.hits));
						}}
					/>
					<LevelField id="marble-level" value={marble.level} autoLabel={autoLevelLabel(marble.id, melodyMarbleId(project))} onChange={(level) => cx.execute([{ type: 'updateMarble', marbleId: marble.id, patch: { level } }])} />
				</Panel>
			) : null}
			{!isFilm ? (
				<Panel id="marble.timing" title="Timing" help="Release: when the marble is let go. Song Tie: notes tied to a song move with it; None keeps them where they are, on the marble's own.">
					<ScrubField
						id="marble-start"
						label="Release"
						name="Release Time"
						span={2}
						value={release.time}
						unit=""
						step={0.01}
						precision={2}
						min={0}
						max={project.length}
						format={formatTime}
						parse={parseTime}
						onPreview={(time) => cx.simulation.startPreview(withMarbleStart(project, marble.id, time))}
						onCommit={(time) => {
							moveMarbleStart(cx, marble, time);
							cx.simulation.endPreview();
						}}
						onCancel={() => cx.simulation.endPreview()}
					/>
					{/* What its notes move with, set once per song and rarely after; Detach from Song on its row is the same as None */}
					{marble.hits.length > 0 && shownSongs(project).length > 0 ? (
						<SubPanel id="marble.songTie" title="Song Tie">
							<SongField
								cx={cx}
								project={project}
								id="marble-song"
								value={songValue(marbleSong(marble))}
								onChange={(songId) => cx.execute([{ type: 'upsertHits', marbleId: marble.id, hits: tiedToSong(marble.hits, songId) }], { label: tieLabel(songId) })}
							/>
						</SubPanel>
					) : null}
				</Panel>
			) : null}
			{!isFilm ? (
				<Panel id="marble.release" title="Position" help="Position: where the marble is released on the wall.">
					<ScrubField id="release-x" label="X" name="Release Position X" value={round1(release.position.x * 100)} unit="cm" step={0.1} precision={1} onPreview={(value) => previewRelease({ x: value / 100 })} onCommit={(value) => commitRelease({ x: value / 100 })} onCancel={() => cx.simulation.endPreview()} />
					<ScrubField id="release-y" label="Y" name="Release Position Y" value={round1(release.position.y * 100)} unit="cm" step={0.1} precision={1} onPreview={(value) => previewRelease({ y: value / 100 })} onCommit={(value) => commitRelease({ y: value / 100 })} onCancel={() => cx.simulation.endPreview()} />
				</Panel>
			) : null}
			{!isFilm && marble.hits.length > 0 ? <BuildPanel cx={cx} marble={marble} /> : null}
		</>
	);
};

/** How Next and Build Entire Track place this marble's pieces, for someone who wants to steer them; the defaults measure best */
const BuildPanel: React.FC<{ cx: StudioCx; marble: TMarble }> = (props) => {
	const { cx, marble } = props;
	const settings = { ...BUILD_DEFAULTS, ...marble.build };
	function commit(patch: Partial<TBuildSettings>): void {
		cx.execute([{ type: 'updateMarble', marbleId: marble.id, patch: { build: { ...marble.build, ...patch } } }], { label: 'Build Settings' });
	}
	return (
		<Panel
			id="marble.build"
			title="Build"
			defaultCollapsed
			help="How Next and Build Entire Track place this marble's pieces. Tolerance: how close a Zigzag or Staircase keeps the marble to its line to be placed. Look Ahead: notes built on trial past a Pattern, so one that leaves no way on isn't placed. Variety: 0 places a Zigzag before a Staircase; another number picks between them by that seed."
		>
			<ScrubField id="build-tolerance" label="Tolerance" name="Line Tolerance" value={round1(settings.tolerance * 100)} unit="cm" step={0.1} precision={1} min={1} max={30} onCommit={(value) => commit({ tolerance: value / 100 })} />
			<ScrubField id="build-ahead" label="Look Ahead" name="Look Ahead" value={settings.lookAhead} unit={settings.lookAhead === 1 ? 'note' : 'notes'} step={0.05} precision={0} min={0} max={8} onCommit={(value) => commit({ lookAhead: Math.round(value) })} />
			<ScrubField id="build-variety" label="Variety" name="Variety Seed" value={settings.variety} unit="" step={0.05} precision={0} min={0} format={(value) => (value === 0 ? 'Off' : String(value))} parse={(text) => (/^off$/i.test(text.trim()) ? 0 : Number.isFinite(Number(text)) ? Math.max(0, Math.round(Number(text))) : null)} onCommit={(value) => commit({ variety: Math.round(value) })} />
		</Panel>
	);
};

/** The General MIDI program a marble's notes or a song's Backing play with */
const SoundField: React.FC<{ id: string; value: number; onChange: (value: number) => void }> = (props) => {
	const { id, value, onChange } = props;
	return <SelectField id={id} label="Sound" value={String(value)} options={instruments.map((item) => ({ value: String(item.program), label: item.name }))} onChange={(next) => onChange(Number(next))} />;
};

/** How loud a marble or Backing plays. Auto puts the marble whose notes sit highest on top; a chosen level wins */
const LevelField: React.FC<{ id: string; value: number | undefined; autoLabel: string; onChange: (value: number | null) => void }> = (props) => {
	const { id, value, autoLabel, onChange } = props;
	const levels = value == null || (LEVEL_CHOICES as readonly number[]).includes(value) ? LEVEL_CHOICES : [...LEVEL_CHOICES, value];
	return (
		<SelectField
			id={id}
			label="Level"
			value={value == null ? AUTO_LEVEL : String(value)}
			options={[{ value: AUTO_LEVEL, label: autoLabel }, ...levels.map((level) => ({ value: String(level), label: formatLevel(level) }))]}
			onChange={(next) => onChange(next === AUTO_LEVEL ? null : Number(next))}
		/>
	);
};

const AUTO_LEVEL = 'auto';

/** The pitch of the earliest note, played when the Sound changes */
function firstPitch(hits: readonly THit[]): number | undefined {
	return hits.reduce<THit | undefined>((first, hit) => (hit.pitch != null && (first == null || hit.time < first.time) ? hit : first), undefined)?.pitch;
}

// MARK: - Hits

/** Which song the selected hits move with: None for the marble's own, like Blender's parent field */
const HitSongField: React.FC<{ cx: StudioCx; project: TProject; hits: { marble: THitOwner; hit: THit }[] }> = (props) => {
	const { cx, project, hits } = props;
	if (hits.some((item) => item.marble.id === BACKING_ID)) return null;
	const tied = new Set(hits.map((item) => item.hit.songId ?? NO_SONG));
	return (
		<SongField
			cx={cx}
			project={project}
			id="hit-song"
			value={tied.size === 1 ? ([...tied][0] ?? '') : ''}
			onChange={(songId) => {
				const marbleIds = [...new Set(hits.map((item) => item.marble.id))];
				cx.execute(
					marbleIds.map((marbleId) => ({
						type: 'upsertHits' as const,
						marbleId,
						hits: tiedToSong(hits.filter((item) => item.marble.id === marbleId).map((item) => item.hit), songId)
					})),
					{ label: tieLabel(songId) }
				);
			}}
		/>
	);
};

/** One Song field for a marble and for hits: a song, None, or Mixed. Choosing changes only the tie, as one Undo step. */
const SongField: React.FC<{ cx: StudioCx; project: TProject; id: string; value: string; onChange: (songId: string | null) => void }> = (props) => {
	const { project, id, value, onChange } = props;
	const songs = shownSongs(project);
	if (!songs.length) return null;
	return (
		<SelectField
			id={id}
			label="Song"
			value={value}
			options={[...(value === '' ? [{ value: '', label: 'Mixed' }] : []), { value: NO_SONG, label: 'None' }, ...songs.map((song) => ({ value: song.id, label: song.name === '' ? 'Backing' : song.name }))]}
			onChange={(next) => {
				if (next !== '') onChange(next === NO_SONG ? null : next);
			}}
		/>
	);
};

const NO_SONG = 'none';

function songValue(song: TMarbleSong): string {
	if (song.kind === 'song') return song.songId;
	return song.kind === 'none' ? NO_SONG : '';
}

type THitOwner = Pick<TMarble, 'id' | 'name' | 'labelColor' | 'sound' | 'hits'>;

const HitInspector: React.FC<{ cx: StudioCx; project: TProject; hitKeys: string[] }> = (props) => {
	const { cx, project, hitKeys } = props;
	const result = useFeatureState(cx.simulation.$result);
	// What the run says of pieces beyond timing, struck twice, rolled on or touching, so the header's mark says what the bar's does
	const preflight = useRunPreflight(cx);
	const warnings = React.useMemo(() => pieceWarnings(preflight), [preflight]);
	// Backing joins the marbles so a Backing note shows like a hit without a marble
	const backing: THitOwner = { id: BACKING_ID, name: 'Backing', labelColor: BACKING_COLOR, sound: backingSong(project)?.backingSound ?? 0, hits: backingOf(project) };
	// Without a song Backing is not offered: its notes show only in the Song track (see canMakeBacking)
	const owners: THitOwner[] = canMakeBacking(project) || backingOf(project).length > 0 ? [...project.marbles, backing] : project.marbles;
	const hits = hitKeys.flatMap((key) => {
		const parsed = parseHitKey(key);
		const marble = owners.find((item) => item.id === parsed?.marbleId);
		const hit = marble?.hits.find((item) => item.id === parsed?.hitId);
		return marble == null || hit == null ? [] : [{ marble, hit }];
	});
	const single = hits.length === 1 ? hits[0] : undefined;
	const ownerIds = new Set(hits.map((item) => item.marble.id));
	const playedBy = <MarbleField cx={cx} project={project} keys={hitKeys} owner={ownerIds.size === 1 ? [...ownerIds][0] : undefined} hasNone={owners.includes(backing)} />;

	if (single == null) {
		// Each note with what stands on it and how it plays, the worst status in the header, as the bar's mark says it
		const rows = hits.map(({ marble, hit }) => {
			const number = marble.hits.indexOf(hit) + 1;
			const piece = project.track.pieces.find((item) => tieOf(item)?.marbleId === marble.id && tieOf(item)?.hitId === hit.id);
			const found = result?.hits.find((item) => item.marbleId === marble.id && item.hitId === hit.id);
			// A piece's Problem or tip shows here as everywhere, from the one source
			const status = piece != null ? warningStatus(timingStatus(undefined, found), warnings.get(piece.id)) : null;
			return { key: `${marble.id}:${hit.id}`, marble, hit, number, piece, status };
		});
		const worst = rows.find((row) => row.status?.tone === 'bad') ?? rows.find((row) => row.status?.tone === 'warn');
		const isAllOnTime = rows.every((row) => row.status?.tone === 'good');
		const pill = worst?.status ?? (isAllOnTime ? { tone: 'good' as const, label: 'On Time', detail: `${rows.length} notes on time` } : null);
		const numbers = rows.map((row) => row.number);
		const isOneRun = ownerIds.size === 1 && Math.max(...numbers) - Math.min(...numbers) + 1 === rows.length;
		const subtitle = isOneRun ? `${hits[0]?.marble.name ?? ''} · Notes ${Math.min(...numbers)} to ${Math.max(...numbers)}` : [...ownerIds].map((id) => owners.find((owner) => owner.id === id)?.name).join(', ');
		return (
			<>
				<InspectorHeader icon={<HitGlyph />} title={`${hits.length} notes`} subtitle={subtitle} status={pill != null ? <InspectorStatus subject={hitKeys.join(' ')} status={markStatus(pill)} /> : null} />
				<Panel id="hit.notes" title="Notes">
					{rows.map((row) => (
						<LinkRow key={row.key} title={`Select Note ${row.number}`} onOpen={() => cx.$selection.set([toHitKey(row.marble.id, row.hit.id)])}>
							<span className="inline-flex min-w-0 items-center gap-2">
								{/* The status mark, small, as the header and Layers show it */}
								<span className="inline-flex shrink-0" aria-label={row.status?.label}>
									<StatusGlyph tone={row.status?.tone ?? 'neutral'} isTip={row.status != null && 'isTip' in row.status && row.status.isTip === true} size={12} />
								</span>
								<span className="truncate">
									Note {row.number}
									<span className="mm-insp-secondary">
										{row.hit.pitch != null ? ` · ${noteName(row.hit.pitch)}` : ''}
										{/* What's wrong takes the piece's name's place, so it is never cut off */}
										{row.status != null && row.status.tone !== 'good' ? ` · ${row.status.label}` : ` · ${row.piece != null ? (row.piece.name ?? getPieceDefinition(row.piece.type)?.label ?? 'Piece') : 'Open'}`}
									</span>
								</span>
							</span>
						</LinkRow>
					))}
				</Panel>
				<Panel id="hit.playedBy" title="Played By">
					{playedBy}
					<HitSongField cx={cx} project={project} hits={hits} />
				</Panel>
			</>
		);
	}

	const { marble, hit } = single;
	const isBacking = marble.id === BACKING_ID;
	const index = marble.hits.indexOf(hit);
	const piece = project.track.pieces.find((piece) => tieOf(piece)?.marbleId === marble.id && tieOf(piece)?.hitId === hit.id);
	const hitResult = result?.hits.find((item) => item.marbleId === marble.id && item.hitId === hit.id);
	// An open hit no platform can play yet says why (Can't Reach) and offers the fixes in the status mark's popover
	const reach = !isBacking && piece == null && hitResult?.status === 'open' ? hitReach(project, result, hitResult) : null;
	const unreachable = reach != null && hitResult != null && isUnreachable(reach) ? unreachableStatus(project, result, hitResult) : null;
	const fixes = unreachable != null && reach != null && hitResult != null ? unreachableActions(cx, hitResult, releaseFixFor(project, hitResult, reach)) : [];
	const pieceLabel = piece == null ? '' : (piece.name ?? getPieceDefinition(piece.type)?.label ?? 'Piece');
	const timing =
		piece == null
			? unreachable != null
				? { tone: 'bad' as const, label: unreachable.label, detail: unreachable.detail }
				: // An open note says so, as the bar's hollow mark does
					isBacking
					? null
					: { tone: 'neutral' as const, label: 'Open', detail: 'No platform plays this note yet' }
			: warningStatus(timingStatus(result?.pieces.find((item) => item.pieceId === piece.id), hitResult, { marble: marble.name, piece: pieceLabel }), warnings.get(piece.id));

	function setHit(patch: Partial<THit>): void {
		cx.execute([{ type: 'upsertHits', marbleId: marble.id, hits: [{ ...hit, ...patch }] }]);
	}

	function setPitch(pitch: number | null): void {
		setHit({ pitch: pitch ?? undefined });
		if (pitch != null) auditionNote(cx, marble.id, pitch);
	}

	return (
		<>
			<InspectorHeader
				icon={<HitGlyph color={marble.labelColor} />}
				title={isBacking ? `Note ${index + 1}` : `Note ${index + 1}`}
				subtitle={`${marble.name} · ${formatTime(hit.time)}`}
				status={timing == null ? null : <PieceStatus cx={cx} status={timing} subject={hitKeys.join(' ')} fixes={(timing.tone === 'bad' || timing.tone === 'warn') && piece != null && !isBacking ? piece.id : null} actions={[...fixes, ...(timing.tone === 'bad' ? causeActions(cx, project, result, hitKeys) : [])]} />}
			/>
			<Panel
				id="hit.note"
				title={hit.pitch != null ? 'Note' : 'Note'}
			>
				{hit.pitch != null ? (
					<>
						<PitchField pitch={hit.pitch} onChange={setPitch} />
						<ScrubField
							id="hit-velocity"
							label="Velocity"
							name="Velocity: how hard the note plays"
							value={Math.round((hit.velocity ?? DEFAULT_HIT_VELOCITY) * 100)}
							unit="%"
							step={0.5}
							min={0}
							max={100}
							onCommit={(value) => setHit({ velocity: value / 100 })}
						/>
					</>
				) : null}
				<ScrubField
					id="hit-time"
					label="Time"
					name="Time: moves the note in the song"
					value={hit.time}
					unit=""
					step={0.005}
					precision={3}
					format={formatTime}
					parse={parseTime}
					min={0}
					max={project.length}
					onCommit={(time) => setHit({ time })}
				/>
			</Panel>
			<Panel id="hit.playedBy" title="Played By" help={NOTE_PLAYED_BY_HELP}>
				{playedBy}
				<HitSongField cx={cx} project={project} hits={hits} />
				{!isBacking && piece != null ? (
					<LinkRow icon={<PieceIcon type={piece.type} size={14} />} title={`Select ${pieceLabel}`} onOpen={() => cx.reveal([piece.id])}>
						{pieceLabel}
					</LinkRow>
				) : null}
			</Panel>
		</>
	);
};

/** Note name field with a semitone stepper; Up and Down step a semitone, Shift an octave */
const PitchField: React.FC<{ pitch: number | undefined; onChange: (pitch: number | null) => void }> = (props) => {
	const { pitch, onChange } = props;
	const step = (semitones: number): void => onChange(stepPitch(pitch ?? 60, semitones));
	return (
		<TextField
			id="hit-pitch"
			label="Pitch"
			name="Pitch"
			value={pitch == null ? '' : noteName(pitch)}
			onCommit={(value) => {
				const next = parseNoteName(value);
				if (next !== undefined) onChange(next);
			}}
			onKeyDown={(event) => {
				if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
				event.preventDefault();
				step((event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 12 : 1));
			}}
		>
			<span className="mm-ifield-stepper">
				<button aria-label="Semitone Up" onClick={() => step(1)} tabIndex={-1} type="button">
					<ChevronUp size={10} strokeWidth={2.2} />
				</button>
				<button aria-label="Semitone Down" onClick={() => step(-1)} tabIndex={-1} type="button">
					<ChevronDown size={10} strokeWidth={2.2} />
				</button>
			</span>
		</TextField>
	);
};

/**
 * The note inspector, read-only, for a part's notes: they are the part's suggestions, so nothing here edits them. Where a
 * note is and how long, its part, and the one marble that plays it as a link to that marble's note, or None. Handing
 * notes over is Played By on their right-click menu and 1 to 9.
 */
const PartNoteInspector: React.FC<{ cx: StudioCx; project: TProject; selected: TSelectedPartNotes }> = (props) => {
	const { cx, project, selected } = props;
	const { song, part, notes } = selected;
	const keys = useFeatureState(cx.$selection);
	const takenBy = React.useMemo(() => partNotePlayers(project, song, part).map((players) => players[0] ?? null), [project, song, part]);
	const help = "A part's notes are read-only: they stay the part's. Each is played by one marble at most; choosing another marble moves it there, and None frees it.";
	const ownerIds = new Set(notes.map((item) => takenBy[item.index]?.marble.id ?? BACKING_ID));
	const marbleField = <MarbleField cx={cx} project={project} keys={keys} owner={ownerIds.size === 1 ? [...ownerIds][0] : undefined} hasNone />;
	const partField = (
		<ReadoutField label="Part" name="The part the notes come from" span={2}>
			{part.name}
		</ReadoutField>
	);
	const single = notes.length === 1 ? notes[0] : undefined;
	if (single == null) {
		const numbers = notes.map((item) => item.index + 1);
		const isOneRun = Math.max(...numbers) - Math.min(...numbers) + 1 === notes.length;
		return (
			<>
				<InspectorHeader icon={<HitGlyph />} title={partCountWords(part, notes.length)} subtitle={isOneRun ? `${part.name} · Notes ${Math.min(...numbers)} to ${Math.max(...numbers)}` : part.name} />
				<Panel id="hit.playedBy" title="Played By" help={help}>
					{marbleField}
					{partField}
				</Panel>
			</>
		);
	}
	const { note, index } = single;
	const time = partNoteTime(song, note);
	const owner = takenBy[index];
	return (
		<>
			<InspectorHeader icon={<HitGlyph color={owner?.marble.labelColor} />} title={`Note ${index + 1}`} subtitle={`${part.name} · ${formatTime(time)}`} />
			<Panel id="hit.note" title="Note">
				{note.pitch != null ? (
					<ReadoutField label="Pitch" name="Pitch">
						{noteName(note.pitch)}
					</ReadoutField>
				) : null}
				<ReadoutField label="Time" name="Time: where the note is in the song">
					{formatTime(time)}
				</ReadoutField>
				{note.duration != null ? (
					<ReadoutField label="Length" name="Length: how long the note lasts">
						{`${note.duration.toFixed(2)} s`}
					</ReadoutField>
				) : null}
			</Panel>
			<Panel id="hit.playedBy" title="Played By" help={help}>
				{marbleField}
				{partField}
				{owner != null ? (
					<LinkRow icon={<HitGlyph color={owner.marble.labelColor} />} title={`Select ${owner.marble.name}'s Note ${owner.marble.hits.indexOf(owner.hit) + 1}`} onOpen={() => cx.$selection.set([toHitKey(owner.marble.id, owner.hit.id)])}>
						{`${owner.marble.name}'s Note ${owner.marble.hits.indexOf(owner.hit) + 1}`}
					</LinkRow>
				) : null}
			</Panel>
		</>
	);
};

const NOTE_PLAYED_BY_HELP = 'The marble that plays the note. With None, a MIDI song’s note is Backing, heard in the film with no platform. Choosing another marble takes its platform along; None removes it.';

/**
 * Which marble plays the selected notes, the same for a song's notes and a part's: every marble with its number key and
 * None (0), Several while they differ. Choosing one is the hand-over, as Played By on the right-click menu and 1 to 9.
 * `owner` is a marble's id or BACKING_ID for None.
 */
const MarbleField: React.FC<{ cx: StudioCx; project: TProject; keys: string[]; owner: string | undefined; hasNone: boolean }> = (props) => {
	const { cx, project, keys, owner, hasNone } = props;
	return (
		<SelectField
			id="hit-played-by"
			label="Marble"
			value={owner ?? ''}
			options={[
				...(owner == null ? [{ value: '', label: 'Several' }] : []),
				...project.marbles.map((marble, index) => ({ value: marble.id, label: marble.name, shortcut: index < 9 ? String(index + 1) : undefined })),
				...(hasNone ? [{ value: BACKING_ID, label: 'None', shortcut: '0' }] : [])
			]}
			onChange={(value) => {
				if (value !== '') handNotes(cx, keys, value);
			}}
		/>
	);
};

const HitGlyph: React.FC<{ color?: string }> = (props) => {
	const { color } = props;
	return <span className="h-2.5 w-2.5 rotate-45 rounded-[1.5px]" style={{ background: color ?? 'currentColor' }} />;
};

// MARK: - Song

/**
 * The Song layer's inspector: the file and its kind, when it starts, its Trim Start and Trim End in the file's seconds with
 * a reset to the whole file, tempo and meter, and Replace Song…, then Backing with its note count and Sound. A trim that
 * leaves a marble's notes outside the song puts its tip on the header, with Remove Notes Outside the Song. The layer exists
 * only while the project has a song file or Backing notes.
 */
const SongInspector: React.FC<{ cx: StudioCx; project: TProject; songId: string }> = (props) => {
	const { cx, project, songId } = props;
	const duration = useFeatureState(cx.sources.$analysis)[songId]?.duration;
	const problems = useFeatureState(cx.simulation.$problems);
	const song = project.songs.find((item) => item.id === songId);
	if (song == null) return null;
	const tempo = song.tempo;
	const backing = song.backing;
	const kind = song.path == null ? 'Backing' : song.kind === 'audio' ? 'Recording' : 'MIDI';
	const file = songFileSpan(project, song, duration);
	const part = songPlayedPart(project, song, duration);
	const outside = problems.issues.filter((issue) => issue.kind === 'outside' && issue.target?.ids.includes(toSongKey(song.id)) === true);
	const tip =
		outside.length > 0
			? markStatus({ tone: 'warn', isTip: true, label: OUTSIDE_SONG_LABEL, detail: outside.map((issue) => `${issue.title}. ${issue.detail ?? ''}`.trim()).join('\n') }, [
					{ label: REMOVE_OUTSIDE_LABEL, title: 'Delete them with the platforms that play them', run: () => void cx.sources.removeNotesOutside(song.id) }
				])
			: null;

	return (
		<>
			<InspectorHeader
				icon={song.path != null && song.kind === 'audio' ? <AudioLines size={16} strokeWidth={1.7} /> : <FileMusic size={16} strokeWidth={1.7} />}
				title={SONG_LAYER_LABEL}
				subtitle={song.path != null ? `${song.name} · ${kind}` : kind}
				status={tip != null ? <InspectorStatus subject={toSongKey(song.id)} status={tip} /> : null}
			/>
			<Panel
				id="song.file"
				title="Song"
				accessory={
					isTrimmed(song) ? <ResetButton label="Trim" title="Play the whole file again" onReset={() => void cx.sources.trimSong(song.id, { start: null, end: null })} /> : null
				}
			>
				{song.path != null ? (
					<FileField label={song.kind === 'audio' ? 'Recording' : 'MIDI'} name={`${song.name}: choose another file; the marbles keep their notes`} span={2} onChoose={() => void cx.sources.replaceSong(song)}>
						<span className="flex min-w-0 items-center gap-2">
							{song.kind === 'audio' ? <AudioLines size={13} strokeWidth={1.7} className="shrink-0 text-[var(--text-secondary)]" /> : <FileMusic size={13} strokeWidth={1.7} className="shrink-0 text-[var(--text-secondary)]" />}
							<span className="truncate">{song.name}</span>
						</span>
					</FileField>
				) : null}
				{/* Where the song is first heard, like a clip's position in Final Cut: past a trimmed start, not the file's 0:00 */}
				<ScrubField
					id="song-start"
					label="Starts At"
					name="Starts At: when the song begins in the film"
					span={2}
					value={song.start + (song.trimStart ?? 0)}
					unit=""
					step={0.01}
					format={formatSignedTime}
					parse={parseSignedTime}
					onCommit={(value) => cx.sources.moveSong(song.id, value - (song.trimStart ?? 0))}
				/>
				{file != null && part != null ? (
					<>
						<ScrubField
							id="song-trim-start"
							label="Trim Start"
							name="Trim Start: where in the file the song begins playing. The song moves so it still begins where it did"
							value={part.from}
							unit=""
							step={0.025}
							precision={3}
							min={file.from}
							max={part.to - MIN_SONG_LENGTH}
							format={formatTime}
							parse={parseTime}
							onCommit={(value) => void cx.sources.trimSong(song.id, { start: value })}
						/>
						<ScrubField
							id="song-trim-end"
							label="Trim End"
							name="Trim End: where in the file the song stops playing"
							value={Number.isFinite(part.to) ? part.to : null}
							unit=""
							step={0.025}
							precision={3}
							min={part.from + MIN_SONG_LENGTH}
							{...(Number.isFinite(file.to) ? { max: file.to } : {})}
							format={formatTime}
							parse={parseTime}
							onCommit={(value) => void cx.sources.trimSong(song.id, { end: value })}
						/>
					</>
				) : null}
				{tempo != null ? (
					<>
						<ReadoutField label="Tempo" name="Tempo">
							{Math.round(tempo.bpm * 10) / 10} <span className="mm-insp-secondary text-small">BPM</span>
						</ReadoutField>
						<ReadoutField label="Meter" name="Beats per bar">
							{tempo.beatsPerBar}/4
						</ReadoutField>
					</>
				) : null}
				{song.path == null ? (
					<button className="mm-button" data-span="2" onClick={() => void cx.importSong()} title="Choose a MIDI file or recording for these notes" type="button">
						Import Song…
					</button>
				) : null}
			</Panel>
			{backing.length > 0 ? (
				<Panel id="song.backing" title="Backing" help="The notes no marble plays, heard in the film with no platform needed.">
					<ReadoutField label="Notes" name="Backing notes">
						{backing.length}
					</ReadoutField>
					<SoundField
						id="backing-sound"
						value={song.backingSound ?? DEFAULT_BACKING_INSTRUMENT}
						onChange={(backingSound) => {
							if (cx.execute([{ type: 'updateSong', songId: song.id, patch: { backingSound } }])) auditionNote(cx, BACKING_ID, firstPitch(backing), song.id);
						}}
					/>
					<LevelField id="backing-level" value={song.backingLevel} autoLabel={autoLevelLabel(null, melodyMarbleId(project))} onChange={(backingLevel) => cx.execute([{ type: 'updateSong', songId: song.id, patch: { backingLevel } }])} />
				</Panel>
			) : null}
		</>
	);
};

// MARK: - Scene

/**
 * The Scene, selected by its row in Layers or by clearing the selection, like Blender's Scene properties: only what the
 * whole film shares. Film shows the Theme row and Format. Track shows Gravity. The length is the transport's and
 * the ruler's; each layer keeps its own settings.
 */
const SceneInspector: React.FC<{ cx: StudioCx; project: TProject; isFilm: boolean }> = (props) => {
	const { cx, project, isFilm } = props;
	const speed = project.gravity;

	const withSpeed = (gravity: number): TProject => ({ ...project, gravity });

	return (
		<>
			<InspectorHeader icon={<Globe size={16} strokeWidth={1.7} />} title="Scene" subtitle={formatTime(project.length)} />
			{isFilm ? (
				<>
					<Panel
						id="scene.film"
						title="Film"
						help={THEME_HELP}
					>
						<ThemeRow cx={cx} project={project} />
						<FormatField cx={cx} project={project} />
					</Panel>
					<ImagePanel cx={cx} project={project} />
				</>
			) : (
				<Panel id="scene.track" title="Physics" help="Gravity: how fast all marbles fall. Lower gives smaller hops and a denser track; notes stay on time.">
					<ScrubField
						id="world-speed"
						label="Gravity"
						name="Gravity"
						value={speed}
						min={0.05}
						max={2}
						step={0.01}
						precision={2}
						unit=""
						onPreview={(value) => cx.simulation.startPreview(withSpeed(value))}
						onCancel={() => cx.simulation.endPreview()}
						onCommit={(value) => {
							const trackCx = cx.$trackCx.get();
							if (trackCx != null) void cx.patterns.setGravity(value);
							else cx.execute([{ type: 'updateProject', patch: { gravity: value } }]);
							cx.simulation.endPreview();
						}}
					/>
				</Panel>
			)}
		</>
	);
};

function round1(value: number): number {
	return Math.round(value * 10) / 10;
}
