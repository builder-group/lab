import { useFeatureState } from 'feature-react/state';
import { Box, ExternalLink, Sparkles, Type } from 'lucide-react';
import React from 'react';
import { HelpTip, InspectorHeader, Panel, ReadoutField, ScrubField, SelectField, SliderField, StatusPill, SubPanel, TextField } from '@/components';
import type { TDecor, TDecorText, TProject, TProjectCommand, TSnowfall } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { formatTime, toDecorKey, toMadeInBlenderKey } from '@/modules/project';
import { followCommands, madeInBlenderCommands, madeInBlenderLayer, updateDecorCommands, decorItem, SNOWFALL_DEFAULTS, snowfallOf, titleSpan, withTitleTime } from '@/modules/scene';
import { getPieceDefinition } from '@/modules/simulation';
import { moveDecorClearAction, revealMadeInBlender } from './decor-actions';
import { ColorWell } from './SceneLayerInspector';
import { TextColorField, useTypeAtOnce } from './FilmInspector';
import { decorTips } from '@/modules/building';

// Inspectors of the Decor group: Position, Scale, Rotation and In and Out
// with the title pattern. Decor has no hitbox. Made in Blender objects keep their place in Blender, so they show only In, Out and their tip.

/** What a Decor follows, by name; null on the wall */
function followsName(project: TProject, decor: TDecor): string | null {
	const follows = decor.follows;
	if (follows == null) return null;
	if (follows.kind === 'camera') return 'the Camera';
	if (follows.kind === 'marble') return project.marbles.find((marble) => marble.id === follows.id)?.name ?? 'a marble';
	const piece = project.track.pieces.find((item) => item.id === follows.id);
	return piece?.name ?? getPieceDefinition(piece?.type ?? '')?.label ?? 'a piece';
}

/**
 * Moves With: nothing, the camera, a marble, or the piece it follows, which a piece's own Decor panel adds it to. Choosing
 * one keeps where it shows at the playhead; its Position then reads from what it follows, like a child in Blender's Outliner.
 */
const FollowsField: React.FC<{ cx: StudioCx; project: TProject; decor: TDecor }> = (props) => {
	const { cx, project, decor } = props;
	const follows = decor.follows;
	const value = follows == null ? 'wall' : follows.kind === 'camera' ? 'camera' : `${follows.kind}:${follows.id}`;
	const options = [
		{ value: 'wall', label: 'None' },
		{ value: 'camera', label: 'Camera' },
		...project.marbles.map((marble) => ({ value: `marble:${marble.id}`, label: marble.name })),
		...(follows?.kind === 'piece' ? [{ value, label: followsName(project, decor) ?? 'Piece' }] : [])
	];
	function choose(choice: string): void {
		if (choice === value) return;
		const current = requireProject(cx);
		if (choice === 'camera') {
			void cx.execute(updateDecorCommands(current, [decor.id], { follows: { kind: 'camera' }, position: { x: 0, y: 0 } }));
			return;
		}
		const [kind, id] = choice.split(':');
		const body = (kind === 'piece' || kind === 'marble') && id != null ? { kind: kind as 'piece' | 'marble', id } : null;
		void cx.execute(followCommands(current, cx.simulation.$result.get(), cx.$playhead.get(), [decor.id], body));
	}
	return <SelectField id="decor-follows" label="Moves With" value={value} options={options} onChange={choose} />;
};

/** The amber tip on a layer a marble's path crosses, from the one problem model */
function useDecorTip(cx: StudioCx, key: string): string | null {
	const problems = useFeatureState(cx.simulation.$problems);
	return React.useMemo(() => decorTips(problems).get(key)?.label ?? null, [problems, key]);
}

export const DecorInspector: React.FC<{ cx: StudioCx; project: TProject; decor: TDecor }> = (props) => {
	const { cx, project, decor } = props;
	const [timingKey, setTimingKey] = React.useState(0);
	const tip = useDecorTip(cx, toDecorKey(decor.id));
	const item = decorItem(decor.source);
	const span = titleSpan(decor, project.length);
	const update = (patch: Parameters<typeof updateDecorCommands>[2]): void => void cx.execute(updateDecorCommands(requireProject(cx), [decor.id], patch));

	function setTime(field: 'in' | 'out', typed: string): void {
		const value = withTitleTime(decor, field, typed, project.length);
		if (value == null) {
			// Not a time, or it would end before it starts: the field shows the time it had
			setTimingKey((key) => key + 1);
			return;
		}
		update({ in: value.in, out: value.out });
	}

	const text = decor.text;
	const kind = text != null ? 'Text' : (item?.label ?? 'Decor');
	// The kind under a name that isn't already it; a name that is, as it is when new, says where the item comes from instead
	const followed = followsName(project, decor);
	// Moving with something, the tie is the subtitle, as a piece's is
	const subtitle = followed != null ? `Moves with ${followed}` : !decor.name.startsWith(kind) ? kind : text != null ? 'Text on the wall' : (item?.origin ?? 'Decor');
	return (
		<>
			<InspectorHeader
				icon={text != null ? <Type size={16} strokeWidth={1.7} /> : <Sparkles size={16} strokeWidth={1.7} />}
				title={decor.name}
				subtitle={subtitle}
				onRename={(name) => update({ name })}
			/>
			{text != null ? <TextPanel cx={cx} project={project} decor={decor} text={text} /> : null}
			{item?.effect === 'snowfall' ? <SnowfallPanel cx={cx} decor={decor} /> : null}
			{tip != null ? (
				<DecorTip tip={tip} detail="A marble passes over it while it shows. Decor has no hitbox, so every note stays the same.">
					<button className="mm-fix-it mm-fix-it-label" onClick={() => moveDecorClearAction(cx, decor.id)} title="Moves it the shortest way to a spot clear of every marble's path" type="button">
						Move Clear
					</button>
				</DecorTip>
			) : null}
			{item?.effect == null ? (
			<Panel id="film.decor.place" title="Position">
				{text == null ? <FollowsField cx={cx} project={project} decor={decor} /> : null}
				<ScrubField id="decor-x" label="X" name="X" value={decor.position.x * 100} unit="cm" step={0.1} precision={1} onCommit={(value) => update({ position: { ...decor.position, x: value / 100 } })} />
				<ScrubField id="decor-y" label="Y" name="Y" value={decor.position.y * 100} unit="cm" step={0.1} precision={1} onCommit={(value) => update({ position: { ...decor.position, y: value / 100 } })} />
				{/* A Text's size is its letter height, under Text */}
				{text == null ? <ScrubField id="decor-scale" label="Scale" name="Scale" value={decor.scale * 100} unit="%" step={1} min={10} max={1000} onCommit={(value) => update({ scale: value / 100 })} /> : null}
				<SubPanel id="film.decor.rotation" title="Rotation">
					<ScrubField id="decor-rotation" label="Rotation" name="Rotation" value={(decor.rotation * 180) / Math.PI} unit="°" step={1} onCommit={(value) => update({ rotation: (value * Math.PI) / 180 })} />
				</SubPanel>
			</Panel>
			) : null}
			<Panel id="film.decor.timing" title="Timing">
				<TextField key={`in-${timingKey}`} id="decor-in" label="In" name="Time it appears" value={formatTime(span.start)} onCommit={(value) => setTime('in', value)} />
				<TextField key={`out-${timingKey}`} id="decor-out" label="Out" name="Time it disappears" value={formatTime(span.end)} onCommit={(value) => setTime('out', value)} />
			</Panel>
		</>
	);
};

/** A Text's letters: what it says and its letter height, then its color. Its font is Blender's bold one, or an agent's choice */
const TextPanel: React.FC<{ cx: StudioCx; project: TProject; decor: TDecor; text: TDecorText }> = (props) => {
	const { cx, project, decor, text } = props;
	useTypeAtOnce(cx, toDecorKey(decor.id));
	const write = (patch: Partial<TDecorText>, extra: Partial<TDecor> = {}): void => {
		const next = { ...text, ...patch };
		if (next.color == null) delete next.color;
		cx.execute(updateDecorCommands(requireProject(cx), [decor.id], { ...extra, text: next }));
	};
	return (
		<>
			<Panel id="film.decor.text" title="Text">
				{/* The name follows the text so Layers reads the same, as a title's does */}
				<TextField id="text-content" label="Text" name="Text" value={text.body} span={2} allowEmpty={false} onCommit={(body) => write({ body }, { name: body })} />
				<ScrubField id="text-size" label="Size" name="Letter height" value={text.size * decor.scale * 100} unit="cm" step={0.05} precision={1} min={0.2} max={50} onCommit={(value) => write({ size: value / 100 }, { scale: 1 })} />
			</Panel>
			<Panel id="film.decor.text.appearance" title="Appearance">
				<TextColorField project={project} color={text.color} onChange={(color) => write({ color })} onClear={() => write({ color: undefined })} />
			</Panel>
		</>
	);
};

/** Snowfall's settings. It fills the frame, so it has no place on the wall. */
const SnowfallPanel: React.FC<{ cx: StudioCx; decor: TDecor }> = (props) => {
	const { cx, decor } = props;
	const snow = snowfallOf(decor);
	const commands = (patch: Partial<TSnowfall>): TProjectCommand[] => updateDecorCommands(requireProject(cx), [decor.id], { snowfall: { ...snow, ...patch } });
	const asPercent = (value: number): string => String(Math.round(value));
	return (
		<Panel id="film.decor.snowfall" title="Particles">
			<SliderField id="snowfall-density" label="Density" value={snow.density * 100} min={0} max={100} step={1} format={asPercent} unit="%" onCommit={(value) => void cx.execute(commands({ density: value / 100 }))} />
			<ColorWell cx={cx} id="snowfall-color" label="Color" name="Particles color" own={snow.color} shown={snow.color} commandsFor={(color) => commands({ color: color ?? SNOWFALL_DEFAULTS.color })} />
			<SubPanel id="film.decor.snowfall.motion" title="Motion">
				<SliderField id="snowfall-size" label="Size" value={snow.size * 100} min={25} max={300} step={5} format={asPercent} unit="%" onCommit={(value) => void cx.execute(commands({ size: value / 100 }))} />
				<SliderField id="snowfall-speed" label="Speed" value={snow.speed * 100} min={0} max={300} step={5} format={asPercent} unit="%" onCommit={(value) => void cx.execute(commands({ speed: value / 100 }))} />
			</SubPanel>
		</Panel>
	);
};

/** An object added directly in Blender: it stays where Blender has it, and the app only hides and times it */
export const MadeInBlenderInspector: React.FC<{ cx: StudioCx; project: TProject; name: string }> = (props) => {
	const { cx, project, name } = props;
	const [timingKey, setTimingKey] = React.useState(0);
	const tip = useDecorTip(cx, toMadeInBlenderKey(name));
	const layer = madeInBlenderLayer(project.film, name);
	const span = titleSpan(layer, project.length);

	function setTime(field: 'in' | 'out', typed: string): void {
		const value = withTitleTime(layer, field, typed, project.length);
		if (value == null) {
			setTimingKey((key) => key + 1);
			return;
		}
		cx.execute(madeInBlenderCommands(requireProject(cx), name, { in: value.in ?? null, out: value.out ?? null }));
	}

	return (
		<>
			<InspectorHeader
				icon={<Box size={16} strokeWidth={1.7} />}
				title={name}
				subtitle="Made in Blender"
			/>
			{tip != null ? <DecorTip tip={tip} detail="A marble passes over it while it shows. Move it in Blender if that isn't what you want." /> : null}
			<Panel id="film.madeInBlender" title="Blender" accessory={<HelpTip text="You added this in the Blender file. MidiMarble never moves or deletes it, and it has no hitbox." />}>
				<ReadoutField label="Preview" name="Where it shows" span={2}>
					Shows in the Blender preview
				</ReadoutField>
				<button className="mm-button" data-span="2" onClick={() => revealMadeInBlender(cx, name)} title="Opens Blender with this object selected" type="button">
					<ExternalLink size={12} strokeWidth={1.8} />
					Open in Blender
				</button>
			</Panel>
			<Panel id="film.madeInBlender.timing" title="Timing">
				<TextField key={`in-${timingKey}`} id="blender-in" label="In" name="Time it appears" value={formatTime(span.start)} onCommit={(value) => setTime('in', value)} />
				<TextField key={`out-${timingKey}`} id="blender-out" label="Out" name="Time it disappears" value={formatTime(span.end)} onCommit={(value) => setTime('out', value)} />
			</Panel>
		</>
	);
};

/** The amber words on a layer a marble's path crosses, on their own line: they run longer than a name */
const DecorTip: React.FC<{ tip: string; detail: string; children?: React.ReactNode }> = (props) => {
	const { tip, detail, children } = props;
	return (
		<div className="flex flex-wrap items-center gap-1.5 px-3 pb-2" role="status">
			<StatusPill tone="warn" label={tip} detail={detail} />
			{children}
		</div>
	);
};

function requireProject(cx: StudioCx): TProject {
	return cx.project as TProject;
}
