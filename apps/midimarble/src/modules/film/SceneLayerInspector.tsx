import { BrickWall, Lightbulb, RotateCcw, Sun } from 'lucide-react';
import React from 'react';
import { HelpTip, InspectorHeader, Panel, SliderField } from '@/components';
import type { TLight, TProject, TProjectCommand } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { parseHexColor } from '@/modules/project';
import { WallPicker } from './SkinPickers';
import { wallSkinLabel } from './skin-tiles';

/** What Track draws as the wall, and what the Skin None shows in Film */
const PLAIN_PEGBOARD = 'Plain Pegboard';
import { noneWallColor, resolveTheme, imageCommands, imageLayer, keyLightCommands, keyLightLayer, MAX_LIGHT_STRENGTH, resetKeyLightCommands, themeOriginLabel, updateLightCommands, wallCommands, wallLayer } from '@/modules/scene';

// Inspectors of the Wall and Lights layers of Film. Values the theme sets read "From Studio"; a value the project sets
// keeps its reset, like a piece's skin.

/**
 * The Wall layer. Track draws the plain Pegboard and shows only what it is; in Film its Skin, which under None takes the
 * Color here, the plain Pegboard's unless changed, and otherwise brings its own Wall color. The Background behind it is
 * the Scene's, under its Theme.
 */
export const WallInspector: React.FC<{ cx: StudioCx; project: TProject; isFilm: boolean }> = (props) => {
	const { cx, project, isFilm } = props;
	const { film } = project;
	const wall = wallLayer(film);
	const origin = themeOriginLabel(film);
	const themeName = resolveTheme(film).name;
	const labelWell = (
		<ColorWell
			cx={cx}
			id="wall-label-color"
			label="Color"
			name="Wall color"
			own={wall.own.labelColor ?? null}
			shown={noneWallColor(wall.own.labelColor)}
			origin="Pegboard"
			resetTitle="Use the plain Pegboard color again"
			commandsFor={(labelColor) => wallCommands(requireProject(cx), { labelColor })}
		/>
	);

	// Track draws the plain Pegboard: the wall has one color, Film's, so there is nothing of its look to set here
	if (!isFilm) return <InspectorHeader icon={<BrickWall size={16} strokeWidth={1.7} />} title="Wall" subtitle={PLAIN_PEGBOARD} subtitleHelp="Track draws the plain Pegboard. The Wall's Skin and color are in Film." />;

	return (
		<>
			{/* Its skin, as Track's header says what Track draws; where it comes from reads on the Skin row */}
			<InspectorHeader icon={<BrickWall size={16} strokeWidth={1.7} />} title="Wall" subtitle={wall.kind === 'none' ? PLAIN_PEGBOARD : wallSkinLabel(wall.kind)} />
			<Panel id="film.wall" title="Appearance" accessory={<HelpTip text="The wall always fills the frame. Its Skin and color follow the theme until you set them here." />}>
				<WallPicker cx={cx} project={project} />
				{wall.own.kind === 'none' ? (
					labelWell
				) : (
					<ColorWell
						cx={cx}
						id="wall-color"
						label="Wall"
						name="Wall color"
						own={wall.own.color ?? null}
						shown={wall.color}
						origin={origin}
						resetTitle={`Use ${themeName}'s wall color again`}
						commandsFor={(color) => wallCommands(requireProject(cx), { color })}
					/>
				)}
			</Panel>
		</>
	);
};

/**
 * The Scene's Background, first in Image: Blender's world color, the room around the wall. It never shows behind the
 * wall but tints the fill light and reflections, so it belongs to the film's look, not the Wall. The project keeps it
 * with the Wall's values.
 */
export const ThemeBackground: React.FC<{ cx: StudioCx; project: TProject }> = (props) => {
	const { cx, project } = props;
	const wall = wallLayer(project.film);
	return (
		<ColorWell
			cx={cx}
			id="theme-background"
			label="Background"
			name="Background color"
			own={wall.own.backgroundColor ?? null}
			shown={wall.backgroundColor}
			origin={themeOriginLabel(project.film)}
			resetTitle={`Use ${resolveTheme(project.film).name}'s background color again`}
			commandsFor={(backgroundColor) => wallCommands(requireProject(cx), { backgroundColor })}
		/>
	);
};

/** The theme's Key Light: can't be deleted, only given back to the theme */
export const KeyLightInspector: React.FC<{ cx: StudioCx; project: TProject }> = (props) => {
	const { cx, project } = props;
	const { film } = project;
	const key = keyLightLayer(film);
	const origin = themeOriginLabel(film);
	const themeName = resolveTheme(film).name;
	const isOwn = Object.keys(key.own).length > 0;

	return (
		<>
			<InspectorHeader icon={<Sun size={16} strokeWidth={1.7} />} title="Key Light" subtitle="Light" />
			<Panel
				id="film.keyLight.position"
				title="Position"
				accessory={
					<>
						{isOwn ? (
							<button className="mm-icon-button" onClick={() => cx.execute(resetKeyLightCommands(requireProject(cx)))} title={`Use ${themeName}'s Key Light again`} aria-label="Use the theme's Key Light" type="button">
								<RotateCcw size={12} strokeWidth={1.9} />
							</button>
						) : null}
					</>
				}
			>
				<LightPosition idPrefix="key-light" side={key.side} height={key.height} onChange={(patch) => cx.execute(keyLightCommands(requireProject(cx), patch))} />
			</Panel>
			<Panel id="film.keyLight" title="Appearance">
				<ColorWell
					cx={cx}
					id="key-light-color"
					label="Color"
					name="Key Light color"
					own={key.own.color ?? null}
					shown={key.color}
					origin={origin}
					resetTitle={`Use ${themeName}'s light color again`}
					commandsFor={(color) => keyLightCommands(requireProject(cx), { color })}
				/>
				<LightStrength idPrefix="key-light" strength={key.strength} onChange={(patch) => cx.execute(keyLightCommands(requireProject(cx), patch))} />
			</Panel>
		</>
	);
};

/**
 * The Scene's Image in Film: the whole frame after the render, like Blender's Color Management Exposure and its
 * compositor's Bloom glare, Photoshop's Image › Adjustments › Exposure. Both follow the theme until set here.
 */
export const ImagePanel: React.FC<{ cx: StudioCx; project: TProject }> = (props) => {
	const { cx, project } = props;
	const image = imageLayer(project.film);
	const themeName = resolveTheme(project.film).name;
	const isOwn = Object.keys(image.own).length > 0;
	const signed = (value: number): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}`;
	return (
		<Panel
			id="scene.image"
			title="Image"
			defaultCollapsed
			accessory={
				<>
					<HelpTip text="Background is the room around the wall: it never shows, but tints the fill light and reflections. Exposure brightens or darkens the whole frame, in stops on top of the theme's. Bloom lets what glows spill soft light around it." />
					{isOwn ? (
						<button className="mm-icon-button" onClick={() => cx.execute(imageCommands(requireProject(cx), { exposure: null, bloom: null }))} title={`Use ${themeName}'s Exposure and Bloom again`} aria-label="Use the theme's Exposure and Bloom" type="button">
							<RotateCcw size={12} strokeWidth={1.9} />
						</button>
					) : null}
				</>
			}
		>
			<ThemeBackground cx={cx} project={project} />
			<SliderField id="image-exposure" label="Exposure" value={image.exposure} min={-3} max={3} step={0.05} format={signed} unit="" onCommit={(value) => cx.execute(imageCommands(requireProject(cx), { exposure: value }))} />
			<SliderField id="image-bloom" label="Bloom" value={image.bloom * 100} min={0} max={100} step={1} format={(value) => String(Math.round(value))} unit="%" onCommit={(value) => cx.execute(imageCommands(requireProject(cx), { bloom: Math.round(value) / 100 }))} />
		</Panel>
	);
};

/** A light added through Insert */
export const LightInspector: React.FC<{ cx: StudioCx; project: TProject; light: TLight }> = (props) => {
	const { cx, light } = props;
	return (
		<>
			<InspectorHeader
				icon={<Lightbulb size={16} strokeWidth={1.7} />}
				title={light.name}
				subtitle="Light"
				onRename={(name) => cx.execute(updateLightCommands(requireProject(cx), light.id, { name }))}
			/>
			<Panel id="film.light.position" title="Position">
				<LightPosition idPrefix="light" side={light.side} height={light.height} onChange={(patch) => cx.execute(updateLightCommands(requireProject(cx), light.id, patch))} />
			</Panel>
			<Panel id="film.light" title="Appearance">
				<ColorWell cx={cx} id="light-color" label="Color" name={`${light.name} color`} own={light.color} shown={light.color} commandsFor={(color) => (color != null ? updateLightCommands(requireProject(cx), light.id, { color }) : [])} />
				<LightStrength idPrefix="light" strength={light.strength} onChange={(patch) => cx.execute(updateLightCommands(requireProject(cx), light.id, patch))} />
			</Panel>
		</>
	);
};

/** How strong a light is, committing one edit on release */
const LightStrength: React.FC<{ idPrefix: string; strength: number; onChange: (patch: { strength: number }) => void }> = (props) => {
	const { idPrefix, strength, onChange } = props;
	return <SliderField id={`${idPrefix}-strength`} label="Strength" value={strength} min={0} max={MAX_LIGHT_STRENGTH} step={0.1} format={(value) => value.toFixed(1)} unit="" onCommit={(value) => onChange({ strength: value })} />;
};

/** The two direction sliders, each committing one edit on release */
const LightPosition: React.FC<{ idPrefix: string; side: number; height: number; onChange: (patch: { side?: number; height?: number }) => void }> = (props) => {
	const { idPrefix, side, height, onChange } = props;
	const asPercent = (value: number): string => String(Math.round(value));
	return (
		<>
			<SliderField id={`${idPrefix}-side`} label="Side" value={side * 100} min={-100} max={100} step={1} format={asPercent} unit="%" onCommit={(value) => onChange({ side: value / 100 })} />
			<SliderField id={`${idPrefix}-height`} label="Height" value={height * 100} min={-100} max={100} step={1} format={asPercent} unit="%" onCommit={(value) => onChange({ height: value / 100 })} />
		</>
	);
};

/** A hex color typed by hand; what isn't one stays out of the project and goes back to the color on leaving */
const HexInput: React.FC<{ name: string; value: string; onCommit: (color: string) => void }> = (props) => {
	const { name, value, onCommit } = props;
	const [draft, setDraft] = React.useState(value.toUpperCase());
	const parsed = parseHexColor(draft);

	function leave(): void {
		if (parsed == null) setDraft(value.toUpperCase());
		else if (parsed !== value.toLowerCase()) onCommit(parsed);
	}

	return (
		<input
			className="mm-ifield-value text-[11px] uppercase"
			aria-label={name}
			aria-invalid={parsed == null}
			title={parsed == null ? 'A color has six hex digits, like #3478F6' : undefined}
			spellCheck={false}
			value={draft}
			onChange={(event) => setDraft(event.target.value)}
			onBlur={leave}
			onKeyDown={(event) => {
				if (event.key === 'Enter') event.currentTarget.blur();
			}}
		/>
	);
};

/**
 * One color well of a layer. An inherited color names where it comes from, a set one shows its hex with a reset.
 * Dragging in the color picker is one undo step: changes fold into the first while it is still the latest edit, until
 * the well loses focus.
 */
export const ColorWell: React.FC<{
	cx: StudioCx;
	id: string;
	label: string;
	name: string;
	/** The color the project set; null reads as `origin` */
	own: string | null;
	shown: string;
	origin?: string;
	resetTitle?: string;
	/** The hex can be typed, not only read */
	isHexEditable?: boolean;
	commandsFor: (color: string | null) => TProjectCommand[];
}> = (props) => {
	const { cx, id, label, name, own, shown, origin, resetTitle, isHexEditable = false, commandsFor } = props;
	const groupRef = React.useRef<number | null>(null);

	function set(color: string | null): void {
		const commands = commandsFor(color);
		if (!commands.length) return;
		if (color != null && groupRef.current != null && cx.editGroup === groupRef.current) {
			cx.execute(commands, { group: groupRef.current });
			return;
		}
		if (cx.execute(commands)) groupRef.current = color != null ? cx.editGroup : null;
	}

	return (
		<span className="mm-ifield" data-span="2">
			<label htmlFor={id} className="mm-ifield-label">
				{label}
			</label>
			<input
				id={id}
				type="color"
				className="mm-color"
				aria-label={name}
				// An outline keeps a light color visible on the white panel
				style={{ boxShadow: 'inset 0 0 0 1px var(--control-border)', borderRadius: 4 }}
				value={shown}
				onChange={(event) => set(event.target.value)}
				onBlur={() => {
					groupRef.current = null;
				}}
			/>
			{isHexEditable ? <HexInput key={shown} name={`${name} in hex`} value={shown} onCommit={set} /> : own != null || origin == null ? <span className="mm-ifield-value text-[11px] text-[var(--text-secondary)] uppercase">{shown}</span> : <span className="mm-ifield-value text-[11px] text-[var(--text-tertiary)]">{origin}</span>}
			{own != null && origin != null ? (
				<button className="mm-icon-button" onClick={() => set(null)} title={resetTitle} aria-label={`Reset ${label}`} type="button">
					<RotateCcw size={12} strokeWidth={1.9} />
				</button>
			) : null}
		</span>
	);
};

/** Edits read the latest project, so the commands of a drag fold onto what the drag already changed */
function requireProject(cx: StudioCx): TProject {
	return cx.project as TProject;
}

