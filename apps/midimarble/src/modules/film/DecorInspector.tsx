import { useFeatureState } from 'feature-react/state';
import { Box, ExternalLink, Sparkles, Type } from 'lucide-react';
import React from 'react';
import { HelpTip, InspectorHeader, Panel, ReadoutField, ScrubField, SelectField, SliderField, StatusPill, SubPanel, TextField } from '@/components';
import { BURST_DEFAULTS, burstOf, decorReaction, washOf, pulseOf, reactsToOf, reactsToOptions, reactsToValue } from '@/modules/scene';
import { TimeField } from './TimeField';
import { frameHeightOnWall, previewPointToWall, screenTextContext, screenTextStyles, textPlaces, withScreenStyle, withTextPlace, type TTextDecor, type TTextPlace } from './film-commands';
import type { TDecor, TDecorBurst, TDecorWash, TDecorPulse, TDecorReactsTo, TDecorText, TProject, TProjectCommand, TScreenTextStyle, TSnowfall, TTime } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { timedSpan, toDecorKey, toMadeInBlenderKey, withTimedField } from '@/modules/project';
import { followCommands, madeInBlenderCommands, madeInBlenderLayer, updateDecorCommands, decorItem, setDecorList, SNOWFALL_DEFAULTS, snowfallOf, songDisplayName } from '@/modules/scene';
import { getPieceDefinition } from '@/modules/simulation';
import { moveDecorClearAction, revealMadeInBlender } from './decor-actions';
import { ColorWell } from './SceneLayerInspector';
import { TextColorField, useTypeAtOnce } from './FilmInspector';
import { decorTips } from '@/modules/building';

// Inspectors of the Decor group: Position, Scale, Rotation and In and Out. Decor has no hitbox. Made in Blender objects keep their place in Blender, so they show only In, Out and their tip.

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
	const tip = useDecorTip(cx, toDecorKey(decor.id));
	const item = decorItem(decor.source);
	const span = timedSpan(project, decor);
	const update = (patch: Parameters<typeof updateDecorCommands>[2]): void => void cx.execute(updateDecorCommands(requireProject(cx), [decor.id], patch));

	/** False when it would end before it starts, so the field shows the time it had */
	function setTime(field: 'in' | 'out', time: TTime): boolean {
		const current = requireProject(cx);
		const value = withTimedField(current, decor, field, time);
		return value != null && cx.execute(setDecorList(current.film.decor.map((entry) => (entry.id === decor.id ? value : entry))));
	}

	const text = decor.text;
	const isOnScreen = text?.screen != null;
	const kind = text != null ? 'Text' : (item?.label ?? 'Decor');
	// The kind under a name that isn't already it; a name that is, as it is when new, says where the item comes from instead
	const followed = followsName(project, decor);
	// Moving with something, the tie is the subtitle, as a piece's is
	// A Text's subtitle is its place, since its name is its words
	const subtitle = followed != null ? `Moves with ${followed}` : text != null ? (isOnScreen ? 'Text on the Screen' : 'Text on the Wall') : !decor.name.startsWith(kind) ? kind : (item?.origin ?? 'Decor');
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
			{item?.effect === 'burst' ? <BurstPanel cx={cx} project={project} decor={decor} /> : null}
			{item?.effect === 'wash' ? <WashPanel cx={cx} decor={decor} /> : null}
			{tip != null ? (
				<DecorTip tip={tip} detail="A marble passes over it while it shows. Decor has no hitbox, so every note stays the same.">
					<button className="mm-fix-it mm-fix-it-label" onClick={() => moveDecorClearAction(cx, decor.id)} title="Moves it the shortest way to a spot clear of every marble's path" type="button">
						Move Clear
					</button>
				</DecorTip>
			) : null}
			{item?.effect == null && !isOnScreen ? (
			<Panel id="film.decor.place" title="Position">
				{text == null ? <FollowsField cx={cx} project={project} decor={decor} /> : null}
				<ScrubField id="decor-x" label="X" name="X" value={decor.position.x * 100} unit="cm" step={0.1} precision={1} onCommit={(value) => update({ position: { ...decor.position, x: value / 100 } })} />
				<ScrubField id="decor-y" label="Y" name="Y" value={decor.position.y * 100} unit="cm" step={0.1} precision={1} onCommit={(value) => update({ position: { ...decor.position, y: value / 100 } })} />
				{/* A Text's size is its letter height, under Text */}
				{text == null ? <ScrubField id="decor-scale" label="Scale" name="Scale" value={decor.scale * 100} unit="%" step={1} min={10} max={1000} onCommit={(value) => update({ scale: value / 100 })} /> : null}
				<ScrubField id="decor-rotation" label="Rotation" name="Rotation" value={(decor.rotation * 180) / Math.PI} unit="°" step={1} onCommit={(value) => update({ rotation: (value * Math.PI) / 180 })} />
			</Panel>
			) : null}
			{decorReaction(decor) === 'pulse' ? <OnHitPanel cx={cx} project={project} decor={decor} /> : null}
			<Panel id="film.decor.timing" title="Timing">
				<TimeField cx={cx} project={project} id="decor-in" label="In" name="Time it appears" value={decor.in} seconds={span.start} onChange={(time) => setTime('in', time)} />
				<TimeField cx={cx} project={project} id="decor-out" label="Out" name="Time it disappears" value={decor.out} seconds={span.end} onChange={(time) => setTime('out', time)} />
			</Panel>
		</>
	);
};

/**
 * A Text's letters and where it is: On the Wall among the pieces, lit like them, its Size a letter height in centimeters;
 * or On the Screen, flat over the film in a Style's place, its Size a share of the frame height. Its font is Blender's bold
 * one, or an agent's choice.
 */
const TextPanel: React.FC<{ cx: StudioCx; project: TProject; decor: TDecor; text: TDecorText }> = (props) => {
	const { cx, project, decor, text } = props;
	useTypeAtOnce(cx, toDecorKey(decor.id));
	const screen = text.screen;
	const replace = (next: TDecor): void => {
		const current = requireProject(cx);
		cx.execute(setDecorList(current.film.decor.map((entry) => (entry.id === decor.id ? next : entry))));
	};
	const write = (patch: Partial<TDecorText>, extra: Partial<TDecor> = {}): void => {
		const next = { ...text, ...patch };
		if (next.color == null) delete next.color;
		cx.execute(updateDecorCommands(requireProject(cx), [decor.id], { ...extra, text: next }));
	};
	const context = (): ReturnType<typeof screenTextContext> => screenTextContext(requireProject(cx), cx.$playhead.get(), songDisplayName(requireProject(cx)));

	function setPlace(place: TTextPlace): void {
		const current = requireProject(cx);
		const result = cx.simulation.$result.get();
		const time = cx.$playhead.get();
		// Onto the wall it lands in the middle of the frame, where it was on the screen
		replace(withTextPlace({ ...decor, text } as TTextDecor, place, context(), { point: previewPointToWall(current, result, time, 0.5, 0.5), frameHeight: frameHeightOnWall(current, result, time) }));
	}

	return (
		<>
			<Panel
				id="film.decor.text"
				title="Text"
				accessory={<HelpTip text="On the Wall, a Text stands among the pieces and takes their light. On the Screen, it lies flat over the film and stays sharp and in place while the camera moves: a Caption near the top, a Song Name in the upper third, an End Card in the middle." />}
			>
				{/* The name follows the text so Layers reads the same */}
				<TextField id="text-content" label="Text" name="Text" value={text.body} span={2} allowEmpty={false} onCommit={(body) => write({ body }, { name: body })} />
				<SelectField id="text-place" label="Place" value={screen != null ? 'screen' : 'wall'} options={textPlaces.map((item) => ({ value: item.place, label: item.label }))} onChange={(value) => setPlace(value as TTextPlace)} />
				{screen != null ? (
					<>
						<SelectField id="text-style" label="Style" value={screen.style} options={screenTextStyles.map((item) => ({ value: item.style, label: item.label }))} onChange={(value) => replace(withScreenStyle({ ...decor, text } as TTextDecor, value as TScreenTextStyle, context()))} />
						<ScrubField id="text-size" label="Size" name="Letter height as a share of the frame height" value={text.size * 100} unit="%" step={0.05} precision={1} min={1} max={40} onCommit={(value) => write({ size: value / 100 })} />
					</>
				) : (
					<ScrubField id="text-size" label="Size" name="Letter height" value={text.size * decor.scale * 100} unit="cm" step={0.05} precision={1} min={0.2} max={50} onCommit={(value) => write({ size: value / 100 }, { scale: 1 })} />
				)}
			</Panel>
			<Panel id="film.decor.text.appearance" title="Appearance">
				<TextColorField project={project} color={text.color} onChange={(color) => write({ color })} onClear={() => write({ color: undefined })} />
				{screen != null ? (
					<span className="mm-ifield" data-span="2">
						<label htmlFor="text-plate" className="mm-ifield-label">
							Plate
						</label>
						<input id="text-plate" type="checkbox" className="mm-checkbox" checked={screen.plate === true} onChange={(event) => write({ screen: { style: screen.style, ...(event.target.checked ? { plate: true } : {}) } })} title="A soft dark plate and shadow behind the text" />
					</span>
				) : null}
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

/** What a Decor reacts to, its source by name: the piece or marble it moves with, a marble's notes or a Marker */
function reactsToChoices(project: TProject, decor: TDecor): { value: string; label: string }[] {
	return reactsToOptions(project, decor).map((option) => (option.value === 'body' ? { ...option, label: followsName(project, decor) ?? option.label } : option));
}

/** Sets or clears what a Decor reacts to, keeping the rest of it */
function setReactsTo(cx: StudioCx, decor: TDecor, reactsTo: TDecorReactsTo | undefined): void {
	const current = requireProject(cx);
	const { reactsTo: _reactsTo, ...rest } = decor;
	void cx.execute(setDecorList(current.film.decor.map((entry) => (entry.id === decor.id ? { ...rest, ...(reactsTo != null ? { reactsTo } : {}) } : entry))));
}

/** Reacts To, the row that says what a Decor reacts to. A source that is gone reads as the first choice. */
const ReactsToField: React.FC<{ cx: StudioCx; options: { value: string; label: string }[]; decor: TDecor }> = (props) => {
	const { cx, options, decor } = props;
	const value = reactsToValue(decor.reactsTo);
	return <SelectField id="decor-reacts-to" label="Reacts To" value={options.some((option) => option.value === value) ? value : (options[0]?.value ?? 'none')} options={options} onChange={(choice) => setReactsTo(cx, decor, reactsToOf(choice))} />;
};

/**
 * An ordinary Decor's On Hit, as a skin's: its Reaction first, None or Pulse, then what it reacts to, which starts at what
 * it moves with. The notes time it: it swells on each hit of its source, or once at a Marker, and settles over Decay.
 */
const OnHitPanel: React.FC<{ cx: StudioCx; project: TProject; decor: TDecor }> = (props) => {
	const { cx, project, decor } = props;
	const pulse = pulseOf(decor);
	const sources = reactsToChoices(project, decor).filter((option) => option.value !== 'none');
	const isPulsing = decor.reactsTo != null;
	const set = (patch: Partial<TDecorPulse>): void => void cx.execute(updateDecorCommands(requireProject(cx), [decor.id], { pulse: { ...pulse, ...patch } }));
	return (
		<Panel id="film.decor.onHit" title="On Hit" accessory={<HelpTip text="Pulse: it swells on each note of what it reacts to, or once at a Marker, then settles. The notes set the timing." />}>
			<SelectField
				id="decor-reaction"
				label="Reaction"
				value={isPulsing ? 'pulse' : 'none'}
				options={[{ value: 'none', label: 'None' }, ...(sources.length > 0 ? [{ value: 'pulse', label: 'Pulse' }] : [])]}
				onChange={(choice) => setReactsTo(cx, decor, choice === 'pulse' ? reactsToOf(sources[0]?.value ?? '') : undefined)}
			/>
			{isPulsing ? (
				<>
					<ReactsToField cx={cx} options={sources} decor={decor} />
					<ScrubField id="pulse-amount" label="Amount" name="How much it grows on a hit" value={pulse.amount * 100} unit="%" step={1} min={0} max={100} format={(value) => `+${Math.round(value)}`} onCommit={(value) => set({ amount: value / 100 })} />
					<ScrubField id="pulse-decay" label="Decay" name="Seconds until it is back to its size" value={pulse.decay} unit="s" step={0.01} precision={2} min={0.05} max={1} onCommit={(value) => set({ decay: value })} />
				</>
			) : null}
		</Panel>
	);
};

/** A Burst's settings: which hits it fires on, and its sparks. It has no place: the sparks start where the marbles hit. */
const BurstPanel: React.FC<{ cx: StudioCx; project: TProject; decor: TDecor }> = (props) => {
	const { cx, project, decor } = props;
	const burst = burstOf(decor);
	const commands = (patch: Partial<TDecorBurst>): TProjectCommand[] => updateDecorCommands(requireProject(cx), [decor.id], { burst: { ...burst, ...patch } });
	const set = (patch: Partial<TDecorBurst>): void => void cx.execute(commands(patch));
	return (
		<Panel id="film.decor.burst" title="On Hit" accessory={<HelpTip text="A Burst: a few sparks where a marble hits. Keep it to accents, every fourth hit or a Marker: on every hit they fill a fast run." />}>
			<ReactsToField cx={cx} options={reactsToChoices(project, decor)} decor={decor} />
			{decor.reactsTo?.kind !== 'marker' ? <ScrubField id="burst-every" label="Every" name="Fires on every so many hits" value={burst.every} unit="hits" step={1} min={1} max={32} onCommit={(value) => set({ every: Math.round(value) })} /> : null}
			<ScrubField id="burst-count" label="Count" name="Sparks in a burst" value={burst.count} unit="" step={1} min={1} max={30} onCommit={(value) => set({ count: Math.round(value) })} />
			<ColorWell
				cx={cx}
				id="burst-color"
				label="Color"
				name="Burst color"
				own={burst.color ?? null}
				shown={burst.color ?? BURST_DEFAULTS.color ?? '#ffffff'}
				origin="Marble"
				resetTitle="Use each marble's color again"
				commandsFor={(color) => {
					const { color: _color, ...rest } = burst;
					return updateDecorCommands(requireProject(cx), [decor.id], { burst: { ...rest, ...(color != null ? { color } : {}) } });
				}}
			/>
			<SubPanel id="film.decor.burst.sparks" title="Sparks">
				<SliderField id="burst-size" label="Size" value={burst.size * 100} min={25} max={300} step={5} format={(value) => String(Math.round(value))} unit="%" onCommit={(value) => set({ size: value / 100 })} />
				<ScrubField id="burst-decay" label="Decay" name="Seconds until a spark is gone" value={burst.decay} unit="s" step={0.05} precision={2} min={0.1} max={1} onCommit={(value) => set({ decay: value })} />
			</SubPanel>
		</Panel>
	);
};

/** A Color Wash's settings. Its Timing says when: In and Out at two Markers wash the stretch between them. */
const WashPanel: React.FC<{ cx: StudioCx; decor: TDecor }> = (props) => {
	const { cx, decor } = props;
	const wash = washOf(decor);
	const commands = (patch: Partial<TDecorWash>): TProjectCommand[] => updateDecorCommands(requireProject(cx), [decor.id], { wash: { ...wash, ...patch } });
	return (
		<Panel id="film.decor.wash" title="Color Wash" accessory={<HelpTip text="A colored light over the whole picture, from its In to its Out. Set them to two Markers to wash the stretch between them. It shows in the Blender frames." />}>
			<ColorWell cx={cx} id="wash-color" label="Color" name="Wash color" own={wash.color} shown={wash.color} commandsFor={(color) => commands({ color: color ?? wash.color })} />
			<SliderField id="wash-intensity" label="Intensity" value={wash.intensity * 100} min={0} max={300} step={5} format={(value) => String(Math.round(value))} unit="%" onCommit={(value) => void cx.execute(commands({ intensity: value / 100 }))} />
			<ScrubField id="wash-fade" label="Fade" name="Seconds it takes to come and go, 0 for a cut" value={wash.fade} unit="s" step={0.05} precision={2} min={0} max={5} onCommit={(value) => void cx.execute(commands({ fade: value }))} />
		</Panel>
	);
};

/** An object added directly in Blender: it stays where Blender has it, and the app only hides and times it */
export const MadeInBlenderInspector: React.FC<{ cx: StudioCx; project: TProject; name: string }> = (props) => {
	const { cx, project, name } = props;
	const tip = useDecorTip(cx, toMadeInBlenderKey(name));
	const layer = madeInBlenderLayer(project.film, name);
	const span = timedSpan(project, layer);

	function setTime(field: 'in' | 'out', time: TTime): boolean {
		const value = withTimedField(requireProject(cx), layer, field, time);
		return value != null && cx.execute(madeInBlenderCommands(requireProject(cx), name, { in: value.in ?? null, out: value.out ?? null }));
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
				<TimeField cx={cx} project={project} id="blender-in" label="In" name="Time it appears" value={layer.in} seconds={span.start} onChange={(time) => setTime('in', time)} />
				<TimeField cx={cx} project={project} id="blender-out" label="Out" name="Time it disappears" value={layer.out} seconds={span.end} onChange={(time) => setTime('out', time)} />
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
