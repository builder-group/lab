import { useFeatureState } from 'feature-react/state';
import { Bookmark, Plus, RotateCcw, Sparkles, Type, Video } from 'lucide-react';
import React from 'react';
import { HelpTip, InspectorHeader, LinkRow, MenuButton, Panel, ScrubField, SelectField, StateRow, StatusGlyph, SubPanel, TextField } from '@/components';
import { framingFixCommands, shotHold, shotPresetDistance, shotPresetOf, shotPresets, defaultTitleColor, SKIN_HELP, themeOriginLabel, skinElement, updateShotCommands, songDisplayName, titleSpan, withTitleTime, followingDecor, ownSkin, skinOf, type TSkinned } from '@/modules/scene';
import { PieceIcon, cameraAngles, MAX_TILT_DEGREES } from '@/modules/canvas';
import { toDecorKey, type TFilm, type TGroup, type TProject, type TShot } from '@/modules/project';
import { getPieceDefinition } from '@/modules/simulation';
import type { StudioCx } from '@/modules/studio';
import { formatTime, parseTime, type TTitle } from '@/modules/project';
import { cameraCommands } from '@/modules/camera';
import { builtInSkinCommands, commonPieceType, pieceCountLabel, titleStyles, withTitleStyle, type TTitleStyle } from './film-commands';
import type { TFilmLink } from './FilmCx';
import { SkinPicker } from './SkinPickers';
import { addFollowingDecor, followingItems } from './decor-actions';
import { SkinPropertyRows } from './SkinProperties';
import { framingProblemAt, type TExportPreflight } from '@/modules/building';

// Inspectors of the Film layers on the inspector grid: a piece's skin, a title, a shot and the
// Camera. The studio's Inspector picks one for the selection.

/** Camera distance in the inspector, in cm: closer than this it stands among the bars, further a marble is under 2 % of the frame */
const MIN_CAMERA_CM = 15;
const MAX_CAMERA_CM = 200;

/**
 * The Camera layer's inspector, in Track and in Film: Follow Marbles with the rig's distance, turn, tilt and sway and the framing
 * problem at the playhead; off, the camera is the user's, moved in Blender
 */
export const CameraInspector: React.FC<{ cx: StudioCx; project: TProject }> = (props) => {
	const { cx, project } = props;
	const camera = project.film.camera;
	const shots = camera.shots.length;
	return (
		<>
			<InspectorHeader
				icon={<Video size={16} strokeWidth={1.7} />}
				title="Camera"
				subtitle={`${camera.auto ? 'Follows Marbles' : 'In Blender'} · ${shots === 1 ? '1 shot' : `${shots} shots`}`}
			/>
			<CameraPanel cx={cx} project={project} />
		</>
	);
};

/** The shape of the film, in Film's Scene */
export const FormatField: React.FC<{ cx: StudioCx; project: TProject }> = ({ cx, project }) => {
	const aspect = frameAspects.find((item) => item.width === project.format.width && item.height === project.format.height);
	return (
		<SelectField
			id="project-format"
			label="Format"
			value={aspect?.label ?? 'custom'}
			options={[...frameAspects.map((item) => ({ value: item.label, label: item.label })), ...(aspect == null ? [{ value: 'custom', label: 'Custom' }] : [])]}
			onChange={(value) => {
				const next = frameAspects.find((item) => item.label === value);
				if (next != null) cx.execute([{ type: 'updateProject', patch: { format: { width: next.width, height: next.height } } }]);
			}}
		/>
	);
};

const frameAspects = [
	{ label: '9:16 Portrait', width: 9, height: 16 },
	{ label: '1:1 Square', width: 1, height: 1 },
	{ label: '4:5 Portrait', width: 4, height: 5 },
	{ label: '16:9 Landscape', width: 16, height: 9 }
];

function radiansToDegrees(radians: number): number {
	return (radians * 180) / Math.PI;
}

function degreesToRadians(degrees: number): number {
	return (degrees * Math.PI) / 180;
}

const CameraPanel: React.FC<{ cx: StudioCx; project: TProject }> = (props) => {
	const { cx, project } = props;
	const camera = project.film.camera;
	const status = useFeatureState(cx.film.$status);
	// A drag in the preview shows here as it goes
	const angles = useFeatureState(cx.film.$orbit) ?? cameraAngles(camera);

	function set(patch: Partial<TFilm['camera']>): void {
		cx.execute(cameraCommands(project, patch));
	}

	return (
		<>
		<Panel
			id="film.camera"
			title="Camera"
			accessory={<HelpTip text="Follow Marbles: the camera follows the marbles, shaped by the shots; drag in Track's Camera view or Film's preview to orbit it. Off: the camera stays where it is, and you move and animate it in Blender." />}
		>
			<span className="mm-ifield" data-span="2">
				<label htmlFor="camera-follow" className="mm-ifield-label">
					Follow Marbles
				</label>
				<input id="camera-follow" type="checkbox" className="mm-checkbox" checked={camera.auto} onChange={(event) => set({ auto: event.target.checked })} />
			</span>
			{camera.auto ? (
				<>
					{cx.$workspace.get() === 'film' ? <FramingProblem cx={cx} /> : null}
					<ScrubField id="camera-distance" label="Distance" name="Distance" value={camera.distance * 100} unit="cm" step={0.5} precision={1} min={MIN_CAMERA_CM} max={MAX_CAMERA_CM} span={2} onCommit={(value) => set({ distance: value / 100 })} />
					{/* As in Blender, dragging the preview orbits; the numbers stay one click away */}
					<SubPanel id="film.camera.orbit" title="Orbit">
						<ScrubField id="camera-turn" label="Turn" name="How far around the marbles the camera stands; drag in the preview to orbit" value={radiansToDegrees(angles.turn)} unit="°" step={0.5} min={0} max={360} onCommit={(value) => set({ turn: degreesToRadians(value) })} />
						<ScrubField id="camera-pitch" label="Tilt" name="Downward angle; drag in the preview to orbit" value={radiansToDegrees(angles.tilt)} unit="°" step={0.5} min={0} max={MAX_TILT_DEGREES} onCommit={(value) => set({ tilt: degreesToRadians(value) })} />
						<ScrubField id="camera-sway" label="Sway" name="How much the view turns and rolls on its own; 0 holds the Turn and keeps the wall upright" value={Math.round(camera.sway * 100)} unit="%" step={1} min={0} max={100} onCommit={(value) => set({ sway: value / 100 })} />
					</SubPanel>
				</>
			) : (
				<>
					<p className="mm-caption" data-span="2">
						The camera is yours: move it in Blender.
					</p>
					<button className="mm-button" data-span="2" disabled={status === 'unavailable' || status === 'missing'} onClick={() => void cx.film.openInBlender()} type="button">
						Open in Blender
					</button>
				</>
			)}
		</Panel>
		</>
	);
};

/**
 * The framing problem at the playhead, which a jump from the hit summary, the export sheet or the Camera track lands
 * on: "Bass out of frame from 0:12.00 for 6 notes"
 */
const FramingProblem: React.FC<{ cx: StudioCx }> = (props) => {
	const { cx } = props;
	const problems = useFeatureState(cx.simulation.$problems);
	const playhead = useFeatureState(cx.$playhead);
	const issue = framingProblemAt(problems, playhead);
	const span = issue?.span;
	if (issue == null || span == null) return null;

	// Like an Xcode Fix-it: the suggested change, applied and one Undo away; one that doesn't clear it is taken back and says so
	async function fix(): Promise<void> {
		const project = cx.project;
		if (project == null || span == null || issue == null) return;
		const { commands, time } = framingFixCommands(project, span);
		if (!cx.execute(commands)) return;
		const fixed = cx.project;
		const checked = await checkedProblems(cx);
		if (cx.project !== fixed) return;
		const still = checked != null && framingProblemAt(checked, (span.from + span.to) / 2)?.marbleId === issue.marbleId;
		if (!still) {
			cx.notifyEdit(`Added a Wide shot at ${formatTime(time)}`);
			return;
		}
		cx.undo();
		const name = project.marbles.find((marble) => marble.id === issue.marbleId)?.name ?? 'The marble';
		cx.notify(`A Wide shot doesn't keep ${name} in frame there, so nothing changed. Its track at ${formatTime(span.from)} needs a look in Track.`);
	}

	// The mark Layers and the Camera track show: red for a Problem, amber for a short miss
	return (
		<div className="mm-insp-row" data-span="2" data-state>
			<span className="inline-flex shrink-0" role="img" aria-label={issue.severity === 'info' ? 'Tip' : 'Problem'}>
				<StatusGlyph tone={issue.severity === 'info' ? 'warn' : 'bad'} size={12} />
			</span>
			<span className="mm-insp-link-text">{issue.title}</span>
			{issue.detail != null ? <HelpTip text={issue.detail} /> : null}
			<button className="mm-notice-action" onClick={() => void fix()} title="Add a Wide shot over it, so the camera stands back while the marble is away" type="button">
				Fix
			</button>
		</div>
	);
};

/** The problems once they are checked for the project as it stands, or null when that takes over 15 s */
function checkedProblems(cx: StudioCx): Promise<TExportPreflight | null> {
	return new Promise((resolve) => {
		const problems = cx.simulation.$problems;
		let unlisten: (() => void) | null = null;
		const done = (value: TExportPreflight | null): void => {
			window.clearTimeout(timer);
			unlisten?.();
			resolve(value);
		};
		const timer = window.setTimeout(() => done(null), 15000);
		const check = (): void => {
			const value = problems.get();
			if (value.state === 'checked') done(value);
		};
		unlisten = problems.listen(check);
		check();
	});
}

// MARK: - Shot

/** Seconds from the Hold field; "next" or 0 keeps the shot until the next one */
function parseHold(text: string): number | null {
	if (/next/i.test(text)) return 0;
	const value = Number.parseFloat(text);
	return Number.isFinite(value) && value >= 0 ? value : null;
}

const CUSTOM_SHOT = 'custom';

export const ShotInspector: React.FC<{ cx: StudioCx; project: TProject; shot: TShot }> = (props) => {
	const { cx, project, shot } = props;
	const preset = shotPresetOf(shot, project.film.camera.distance);

	function set(patch: Partial<Omit<TShot, 'id'>>): void {
		cx.execute(updateShotCommands(project, shot.id, patch));
	}

	return (
		<>
			<InspectorHeader icon={<Bookmark size={16} strokeWidth={1.7} />} title="Shot" subtitle={formatTime(shot.time)} />
			<Panel
				id="film.shot"
				title="Shot"
				accessory={
					<HelpTip text="When the shot starts, the camera eases to its distance over 0.8 s. After its hold it eases back to the automatic camera; a hold of 0 keeps the shot until the next one. Drag the shot on the timeline to move it." />
				}
			>
				{/* One framing choice; a distance of the shot's own reads Custom */}
				<SelectField
					id="shot-framing"
					label="Framing"
					value={preset?.id ?? CUSTOM_SHOT}
					options={[...shotPresets.map((item) => ({ value: item.id, label: item.label })), ...(preset == null ? [{ value: CUSTOM_SHOT, label: 'Custom' }] : [])]}
					onChange={(value) => {
						const chosen = shotPresets.find((item) => item.id === value);
						if (chosen != null) set({ distance: shotPresetDistance(chosen.scale, project.film.camera.distance) });
					}}
				/>
				<ScrubField id="shot-time" label="Time" name="Time" value={shot.time} unit="" step={0.01} precision={2} min={0} max={project.length} format={formatTime} parse={parseTime} onCommit={(value) => set({ time: value })} />
				<ScrubField
					id="shot-hold"
					label="Hold"
					name="Hold"
					value={shotHold(shot) ?? 0}
					// The value carries its unit, "2.0 s" or "To Next Shot", so the field shows none of its own
					unit=""
					step={0.05}
					precision={1}
					min={0}
					max={project.length}
					format={(value) => (value <= 0 ? 'To Next Shot' : `${value.toFixed(1)} s`)}
					parse={parseHold}
					onCommit={(value) => set({ hold: value })}
				/>
				<SubPanel id="film.shot.distance" title="Distance">
					<ScrubField id="shot-distance" label="Distance" name="Distance from the marbles; a value of its own makes the Framing Custom" value={shot.distance * 100} unit="cm" step={0.5} precision={1} min={MIN_CAMERA_CM} max={MAX_CAMERA_CM} span={2} onCommit={(value) => set({ distance: value / 100 })} />
				</SubPanel>
			</Panel>
		</>
	);
};

// MARK: - Title

/** A title on the screen: its text, Style and Size in the frame, color and Plate, and In and Out */
export const TitleInspector: React.FC<{ cx: StudioCx; project: TProject; title: TTitle }> = (props) => {
	const { cx, project, title } = props;
	const filmEnd = project.length;
	const [timingKey, setTimingKey] = React.useState(0);
	useTypeAtOnce(cx, title.id);

	const span = titleSpan(title, filmEnd);

	function write(value: TTitle): void {
		cx.execute([{ type: 'updateFilm', film: { titles: project.film.titles.map((item) => (item.id === value.id ? value : item)) } }]);
	}

	function setText(patch: Partial<TTitle>): void {
		const value = { ...title, ...patch };
		// The name follows the text so lists and the outliner read the same
		write({ ...value, name: value.text });
	}

	/** The title reads in the color that stands apart from the wall, whatever the wall becomes */
	function clearColor(): void {
		const { color: _color, ...value } = title;
		write(value);
	}

	function setStyle(next: TTitleStyle): void {
		if (next === title.style) return;
		const value = withTitleStyle(title, next, { playhead: cx.$playhead.get(), end: filmEnd, songName: songDisplayName(project), aspect: project.format.width / project.format.height });
		write({ ...value, name: value.text });
	}

	function setTime(field: 'in' | 'out', typed: string): void {
		const value = withTitleTime(title, field, typed, filmEnd);
		if (value == null) {
			// Not a time, or the title would end before it starts: the field shows the time it had
			setTimingKey((key) => key + 1);
			return;
		}
		write(value);
	}

	return (
		<>
			<InspectorHeader icon={<Type size={16} strokeWidth={1.7} />} title={title.text || 'Title'} subtitle={titleStyles.find((item) => item.style === title.style)?.label ?? 'Title'} />
			<Panel
				id="film.title"
				title="Text"
				accessory={<HelpTip text="A title sits on the screen and stays put while the camera moves; its size is a share of the frame height. Song Name opens the film, Caption shows for 3 s from the playhead and End Card covers the last 3 s. For text on the wall, add a Text from Insert's Decor." />}
			>
				<TextField id="text-content" label="Text" name="Text" value={title.text} span={2} allowEmpty={false} onCommit={(value) => setText({ text: value })} />
				<SelectField id="text-style" label="Style" value={title.style} options={titleStyles.map((item) => ({ value: item.style, label: item.label }))} onChange={(value) => setStyle(value as TTitleStyle)} />
				<ScrubField id="text-size" label="Size" name="Letter height as a share of the frame height" value={title.size * 100} unit="%" step={0.05} precision={1} min={1} max={40} onCommit={(value) => setText({ size: value / 100 })} />
			</Panel>
			<Panel id="film.title.appearance" title="Appearance">
				<TextColorField project={project} color={title.color} onChange={(color) => setText({ color })} onClear={clearColor} />
				<span className="mm-ifield" data-span="2">
					<label htmlFor="text-plate" className="mm-ifield-label">
						Plate
					</label>
					<input id="text-plate" type="checkbox" className="mm-checkbox" checked={title.plate === true} onChange={(event) => setText({ plate: event.target.checked ? true : undefined })} title="A soft dark plate and shadow behind the text" />
				</span>
			</Panel>
			<Panel id="film.title.timing" title="Timing">
				<TextField key={`in-${timingKey}`} id="text-in" label="In" name="Time the title appears" value={formatTime(span.start)} onCommit={(value) => setTime('in', value)} />
				<TextField key={`out-${timingKey}`} id="text-out" label="Out" name="Time the title disappears" value={formatTime(span.end)} onCommit={(value) => setTime('out', value)} />
			</Panel>
		</>
	);
};

/** A title's or a Text's Color: its own, or the color that stands apart from the wall, which follows the wall */
export const TextColorField: React.FC<{ project: TProject; color: string | undefined; onChange: (color: string) => void; onClear: () => void }> = (props) => {
	const { project, color, onChange, onClear } = props;
	const shown = defaultTitleColor(project.film);
	return (
		<span className="mm-ifield" data-span="2">
			<label htmlFor="text-color" className="mm-ifield-label">
				Color
			</label>
			<input id="text-color" type="color" className="mm-color" aria-label="Text color" style={{ boxShadow: 'inset 0 0 0 1px var(--control-border)', borderRadius: 4 }} value={color ?? shown} onChange={(event) => onChange(event.target.value)} />
			{color != null ? <span className="mm-ifield-value text-[11px] text-[var(--text-secondary)] uppercase">{color}</span> : <span className="mm-ifield-value text-[11px] text-[var(--text-tertiary)]">{themeOriginLabel(project.film)}</span>}
			{color != null && color.toLowerCase() !== shown ? (
				<button className="mm-icon-button" onClick={onClear} title="Use the color that reads on the wall" aria-label="Reset Color" type="button">
					<RotateCcw size={12} strokeWidth={1.9} />
				</button>
			) : null}
		</span>
	);
};

/** A title or Text just placed starts in its Text field with the text selected, like Figma's text tool */
export function useTypeAtOnce(cx: StudioCx, key: string): void {
	const editing = useFeatureState(cx.film.$editingTitle);
	React.useEffect(() => {
		if (editing !== key) return;
		cx.film.$editingTitle.set(null);
		const field = document.getElementById('text-content');
		if (field instanceof HTMLInputElement) {
			field.focus();
			field.select();
		}
	}, [cx, editing, key]);
}

// MARK: - Piece skin

export const PieceSkin: React.FC<{ cx: StudioCx; project: TProject; pieces: TSkinned[] }> = (props) => {
	const { cx, project, pieces } = props;
	const projectItems = useFeatureState(cx.library.$projectItems);
	const links = useFeatureState(cx.film.$links);

	const first = pieces[0] as TSkinned;
	// Skins fit one piece type: with several types selected they go on the most common one
	const type = commonPieceType(pieces) ?? ('type' in first ? first.type : 'platform');
	const typeLabel = getPieceDefinition(type)?.label ?? type;
	const ids = pieces.map((piece) => piece.id);
	const skinned = pieces.filter((piece) => 'type' in piece && piece.type === type);
	const isMixedTypes = skinned.length < pieces.length;
	const isSingle = pieces.length === 1;
	const skinIds = [...new Set(skinned.map((piece) => skinOf(project, piece)?.assetId ?? ''))];
	const shownSkin = skinIds.length === 1 && skinIds[0] !== '' ? (skinIds[0] as string) : null;
	const link = mergedLink(ids.map((id) => links[id]));
	const unlinked = ids.filter((id) => links[id]?.link === 'unlinked');
	const name = isSingle ? (first.name ?? typeLabel) : pieceCountLabel(pieces);

	function applyToAll(assetId: string): void {
		const item = projectItems.find((candidate) => candidate.id === assetId);
		if (item != null) void cx.library.applySkin(item, { kind: 'pieceType', pieceType: type });
		else cx.execute(builtInSkinCommands(project, { kind: 'pieceType', pieceType: type }, assetId));
	}

	return (
		<>
			<InspectorHeader
				icon={<PieceIcon type={type} size={16} />}
				title={name}
				subtitle={isSingle ? typeLabel : isMixedTypes ? 'Track Pieces' : `${typeLabel}s`}
				onRename={isSingle ? (value) => cx.execute(['type' in first ? { type: 'updatePiece', pieceId: first.id, patch: { name: value } } : { type: 'updateMarble', marbleId: first.id, patch: { name: value } }]) : undefined}
			/>
			<Panel
				id="film.skin"
				title="Appearance"
				accessory={
					<HelpTip
						text={`${SKIN_HELP} A click applies to the selection, ⌥-click to all ${typeLabel.toLowerCase()}s; a skin your agent makes shows here. On Hit moves or lights the skin on every hit; a skin never changes how the marble bounces.${isMixedTypes ? ` With several kinds of piece selected, a skin goes on the ${typeLabel.toLowerCase()}s and the others keep theirs.` : ''}`}
					/>
				}
			>
				<SkinPicker cx={cx} project={project} element={skinElement(type)} pieceType={type} pieces={skinned} selected={pieces} />
				<SkinPropertyRows cx={cx} project={project} pieces={pieces}>
					{shownSkin != null ? (
						<button className="mm-button" data-span="2" onClick={() => applyToAll(shownSkin)} type="button">
							Apply to All {typeLabel}s
						</button>
					) : null}
					<LinkState cx={cx} link={link} unlinked={unlinked} />
				</SkinPropertyRows>
			</Panel>
			{isSingle ? <FollowingDecor cx={cx} project={project} body={{ kind: 'type' in first ? 'piece' : 'marble', id: first.id }} /> : null}
		</>
	);
};

/**
 * A Pattern's or plain Group's skin in Film, which its pieces of that kind wear unless they have their own, like a
 * Figma component's property set on the instance: so a refit that makes new pieces keeps it
 */
export const GroupSkin: React.FC<{ cx: StudioCx; project: TProject; group: TGroup }> = (props) => {
	const { cx, project, group } = props;
	const members = project.track.pieces.filter((piece) => group.pieceIds.includes(piece.id));
	const type = commonPieceType(members) ?? 'platform';
	const typeLabel = getPieceDefinition(type)?.label ?? type;
	const pieces = members.filter((piece) => piece.type === type);
	const hasOwn = ownSkin(project.film, { kind: 'group', id: group.id }) != null;
	return (
		<>
			<InspectorHeader icon={<PieceIcon type={type} size={16} />} title={group.name} subtitle={group.pattern != null ? 'Pattern' : 'Group'} />
			<Panel id="film.group-skin" title="Appearance" accessory={<HelpTip text={`${SKIN_HELP} A skin given here dresses the ${typeLabel.toLowerCase()}s of ${group.name}, the ones it makes later too; a piece given its own skin keeps it.`} />}>
				<SkinPicker cx={cx} project={project} element={skinElement(type)} pieceType={type} pieces={pieces} group={group} />
				{hasOwn ? <SkinPropertyRows cx={cx} project={project} pieces={pieces} group={group} /> : null}
			</Panel>
		</>
	);
};

/** The Decor that moves with a piece or a marble, each opening its own inspector, and + to add one from what Insert's Decor offers */
export const FollowingDecor: React.FC<{ cx: StudioCx; project: TProject; body: { kind: 'piece' | 'marble'; id: string } }> = (props) => {
	const { cx, project, body } = props;
	const items = followingDecor(project.film, body);
	const add = (
		<MenuButton
			className="mm-icon-button"
			title="Add Decor that moves with it"
			label={<Plus size={12} strokeWidth={1.9} />}
			align="right"
			items={followingItems(cx).map((source) => ({ label: source.label, onSelect: () => void addFollowingDecor(cx, source, body) }))}
		/>
	);
	return (
		<Panel id="film.following" title="Decor" accessory={add}>
			{items.length === 0 ? (
				<div className="mm-insp-row mm-rest-empty" data-span="2">
					<span className="mm-insp-secondary">None moves with it</span>
				</div>
			) : null}
			{items.map((decor) => (
				<LinkRow key={decor.id} icon={<Sparkles size={12} strokeWidth={1.7} />} title={`Select ${decor.name}`} onOpen={() => cx.$selection.set([toDecorKey(decor.id)])}>
					{decor.name}
				</LinkRow>
			))}
		</Panel>
	);
};

/** A piece changed in Blender, as one row with a reset button; the normal state needs no row */
const LinkState: React.FC<{ cx: StudioCx; link: TFilmLink | 'mixed' | null; unlinked: string[] }> = (props) => {
	const { cx, link, unlinked } = props;
	if (link == null || !unlinked.length) return null;
	const reason = link !== 'mixed' && link.reason != null ? reasonLabel(link.reason) : null;
	return (
		<StateRow
			tone="warn"
			label={link === 'mixed' ? 'Some changed in Blender' : `Changed in Blender${reason != null ? ` · ${reason}` : ''}`}
			detail="Blender owns it now, so the app no longer moves it. The marble still bounces off the Track position."
			action={
				<button className="mm-icon-button" onClick={() => void cx.film.relink(unlinked)} title="Discard Blender Changes: the app moves it again" aria-label="Discard Blender Changes" type="button">
					<RotateCcw size={12} strokeWidth={1.9} />
				</button>
			}
		/>
	);
};

function mergedLink(links: (TFilmLink | undefined)[]): TFilmLink | 'mixed' | null {
	const known = links.filter((link): link is TFilmLink => link != null);
	if (!known.length) return null;
	const first = known[0] as TFilmLink;
	return known.every((link) => link.link === first.link) ? first : 'mixed';
}

function reasonLabel(reason: string): string {
	switch (reason) {
		case 'transform':
			return 'moved';
		case 'keyframes':
			return 'animation edited';
		case 'marked':
			return 'marked in Blender';
		default:
			return reason;
	}
}
