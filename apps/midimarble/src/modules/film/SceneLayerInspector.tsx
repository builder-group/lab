import { BrickWall, Lightbulb, RotateCcw, Sun } from 'lucide-react';
import React from 'react';
import { HelpTip, InspectorHeader, Panel, ScrubField, SliderField } from '@/components';
import type { TLight, TProject, TProjectCommand } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { noneWallColor, resolveTheme, imageCommands, imageLayer, keyLightCommands, keyLightLayer, MAX_LIGHT_STRENGTH, themeOriginLabel, updateLightCommands, wallCommands, wallLayer } from '@/modules/scene';
import { WallPicker } from './SkinPickers';
import { wallSkinLabel } from './skin-tiles';

// Inspectors of the Wall and Lights layers of Film. A value the theme sets reads gray; a value the project sets keeps
// its reset, like a piece's skin.

/** What Track draws as the wall, and what the Skin None shows in Film */
const PLAIN_PEGBOARD = 'Plain Pegboard';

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
			origin={`From ${PLAIN_PEGBOARD}`}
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
			<Panel id="film.wall" title="Appearance">
				<WallPicker cx={cx} project={project} />
				{wall.own.kind === 'none' ? (
					labelWell
				) : (
					<ColorWell
						cx={cx}
						id="wall-color"
						label="Color"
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
	// Each section's reset gives back the theme's values in it; Position holds Side and Height, Appearance the rest
	const isOwnPosition = key.own.side != null || key.own.height != null;
	const ownLook = Object.keys(key.own).filter((name) => name !== 'side' && name !== 'height');

	return (
		<>
			<InspectorHeader icon={<Sun size={16} strokeWidth={1.7} />} title="Key Light" subtitle="Light" />
			<Panel
				id="film.keyLight.position"
				title="Position"
				accessory={
					isOwnPosition ? (
						<button className="mm-icon-button" onClick={() => cx.execute(keyLightCommands(requireProject(cx), { side: null, height: null }))} title={`Use ${themeName}'s Key Light position again`} aria-label="Reset Position" type="button">
							<RotateCcw size={12} strokeWidth={1.9} />
						</button>
					) : null
				}
			>
				<LightPosition idPrefix="key-light" side={key.side} height={key.height} onChange={(patch) => cx.execute(keyLightCommands(requireProject(cx), patch))} />
			</Panel>
			<Panel
				id="film.keyLight"
				title="Appearance"
				accessory={
					ownLook.length > 0 ? (
						<button className="mm-icon-button" onClick={() => cx.execute(keyLightCommands(requireProject(cx), Object.fromEntries(ownLook.map((name) => [name, null]))))} title={`Use ${themeName}'s Key Light color and strength again`} aria-label="Reset Appearance" type="button">
							<RotateCcw size={12} strokeWidth={1.9} />
						</button>
					) : null
				}
			>
				<ColorWell
					cx={cx}
					id="key-light-color"
					label="Color"
					name="Key Light color"
					own={key.own.color ?? null}
					shown={key.color}
					origin={origin}
					hasReset={false}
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
	const isOwn = Object.keys(image.own).length > 0 || project.film.wall.backgroundColor != null;
	const signed = (value: number): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}`;
	return (
		<Panel
			id="scene.image"
			title="Image"
			defaultCollapsed
			accessory={
				<>
					<HelpTip text="Background is the room around the wall: it never shows, but tints the light and reflections." />
					{isOwn ? (
						<button className="mm-icon-button" onClick={() => cx.execute(resetImageCommands(requireProject(cx)))} title={`Use ${themeName}'s Background, Exposure and Bloom again`} aria-label="Reset Image" type="button">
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

/** Background, Exposure and Bloom back to the theme's, as one edit */
function resetImageCommands(project: TProject): TProjectCommand[] {
	return [...wallCommands(project, { backgroundColor: null }), ...imageCommands(project, { exposure: null, bloom: null })];
}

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

/** Where the light stands, a place rather than an amount, so two fields that scrub from their labels */
const LightPosition: React.FC<{ idPrefix: string; side: number; height: number; onChange: (patch: { side?: number; height?: number }) => void }> = (props) => {
	const { idPrefix, side, height, onChange } = props;
	return (
		<>
			<ScrubField id={`${idPrefix}-side`} label="Side" name="Side: left to right of the wall" value={Math.round(side * 100)} unit="%" step={1} min={-100} max={100} onCommit={(value) => onChange({ side: value / 100 })} />
			<ScrubField id={`${idPrefix}-height`} label="Height" name="Height: below to above the wall" value={Math.round(height * 100)} unit="%" step={1} min={-100} max={100} onCommit={(value) => onChange({ height: value / 100 })} />
		</>
	);
};

/**
 * One color well of a layer: its hex, gray while it comes from `origin` (named in its tooltip), and a reset at the row's end
 * once set, unless its section resets it.
 * Dragging in the color picker is one undo step: changes fold into the first while it is still the latest edit, until
 * the well loses focus.
 */
export const ColorWell: React.FC<{
	cx: StudioCx;
	id: string;
	label: string;
	name: string;
	/** The color the project set; null comes from `origin` */
	own: string | null;
	shown: string;
	origin?: string;
	resetTitle?: string;
	/** False where the section's own reset gives the color back, as the Key Light's does */
	hasReset?: boolean;
	commandsFor: (color: string | null) => TProjectCommand[];
}> = (props) => {
	const { cx, id, label, name, own, shown, origin, resetTitle, hasReset = true, commandsFor } = props;
	const isInherited = own == null && origin != null;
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
		<span className="mm-insp-action-row" data-span="2">
			<span className="mm-ifield">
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
				<span className={`mm-ifield-value text-small uppercase ${isInherited ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-secondary)]'}`} title={isInherited ? origin : undefined}>
					{shown}
				</span>
			</span>
			{hasReset && own != null && origin != null ? (
				<button className="mm-icon-button shrink-0" onClick={() => set(null)} title={resetTitle} aria-label={`Reset ${label}`} type="button">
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

