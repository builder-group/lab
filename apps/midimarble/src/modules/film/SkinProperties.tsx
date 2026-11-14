import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Panel, ScrubField, SelectField, SubPanel } from '@/components';
import type { TAssetProperty } from '@/modules/scene';
import type { TGroup, TMarble, TProject, TSkin, TSkinTarget } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { skinPropertyCommands, type TSkinPropertyPatch } from './film-commands';
import { resolveElementLook, themeOriginLabel, catalogSkin, COLOR_SOURCE_LABELS, ownSkin, skinElementOf, skinOf, targetOf, ON_HIT_DEFAULTS, ON_HIT_LABELS, sharedSkinProperties, type TSkinLook, type TSkinned } from '@/modules/scene';
import { SkinPicker } from './SkinPickers';
import { ColorWell } from './SceneLayerInspector';

// The standard skin properties in the Skin panel, the same rows for pieces and marbles.

const MIXED = '__mixed__';
const FROM_THEME = '__theme__';

/**
 * Fit, Color, On Hit, Variant and a library skin's extra properties for the selected pieces, or for a Group, which its
 * pieces wear: what their skins share, each with its theme's value as the first choice, then `children` and a sub-panel
 * named for the On Hit with its settings (a Flash's, a Light Up's, a marble's Squash), or Glow with the Glow Color of a
 * skin that always glows. Every change is one undo step.
 */
export const SkinPropertyRows: React.FC<{ cx: StudioCx; project: TProject; pieces: TSkinned[]; group?: TGroup; children?: React.ReactNode }> = (props) => {
	const { cx, project, pieces, group, children } = props;
	const projectItems = useFeatureState(cx.library.$projectItems);
	const groupSkin = group != null ? ownSkin(project.film, { kind: 'group', id: group.id }) : undefined;
	// What each row reads: the Group's own skin, or each body's own over its Group's
	const skins: (TSkin | undefined)[] = group != null ? [groupSkin] : pieces.map((piece) => skinOf(project, piece));
	const looks = pieces.map((piece, index) => {
		const element = skinElementOf(piece);
		return { piece, element, look: resolveElementLook(project.film, element, group != null ? groupSkin : skins[index]) };
	});
	const shared = sharedSkinProperties(looks);
	const targets: TSkinTarget[] = group != null ? [{ kind: 'group', id: group.id }] : pieces.map(targetOf);
	const extras = sharedExtras(project, pieces, skins, projectItems);
	// Fit chooses how a library skin takes a platform's size; a built-in skin is drawn for the shape itself
	const isFitted = looks.length > 0 && looks.every(({ element }, index) => element === 'platform' && isLibrarySkin(skins[group != null ? 0 : index]));

	function set(patch: TSkinPropertyPatch): void {
		cx.execute(skinPropertyCommands(project, targets, patch));
	}

	/** The row's value: the one override, the theme's when nothing is overridden, or Mixed */
	function valueOf(field: 'colorSource' | 'onHit' | 'variant'): string {
		const values = new Set(skins.map((skin) => skin?.[field] ?? FROM_THEME));
		return values.size > 1 ? MIXED : ([...values][0] ?? FROM_THEME);
	}
	const fit = new Set(skins.map((skin) => skin?.fit ?? 'stretch'));

	const options = (value: string, fromTheme: string, choices: readonly { value: string; label: string }[]): { value: string; label: string }[] => [
		...(value === MIXED ? [{ value: MIXED, label: 'Mixed' }] : []),
		{ value: FROM_THEME, label: fromTheme },
		...choices
	];
	const first = looks[0];
	const firstSkin = first != null ? catalogSkin(first.look.skin) : null;
	// The first row's look without the values set here: what each row reads while it isn't set
	const inherited = first != null ? resolveElementLook(project.film, first.element, withoutOverrides(skins[0])) : null;
	// Showing the theme's skin, a value not set here comes from the theme: "From Studio"; on a skin of its own, it is that skin's
	const origin = first?.look.isThemeSkin === false ? 'Default' : themeOriginLabel(project.film);
	const inheritedFrom = (field: 'colorSource' | 'onHit' | 'variant'): string | undefined => (valueOf(field) === FROM_THEME ? origin : undefined);
	// What a Flash or a Light Up shines in: the skin's own color, its marble's, or a Glow Color
	const glowFroms = new Set(looks.map(({ look }) => (look.glowFrom === 'marble' ? 'marble' : look.glowColor != null ? 'custom' : 'skin')));
	const glowFrom = glowFroms.size > 1 ? MIXED : ([...glowFroms][0] ?? 'skin');

	return (
		<>
			{isFitted ? (
				<SelectField
					id="skin-fit"
					label="Fit"
					value={fit.size > 1 ? MIXED : ([...fit][0] ?? 'stretch')}
					options={[...(fit.size > 1 ? [{ value: MIXED, label: 'Mixed' }] : []), { value: 'stretch', label: 'Stretch' }, { value: 'keep', label: 'Keep Proportions' }]}
					onChange={(value) => {
						// Stretch is how a skin takes its body by default, so it stores nothing
						if (value !== MIXED) set({ fit: value === 'keep' ? 'keep' : null });
					}}
				/>
			) : null}
			{shared.colorSources.length > 1 ? (
				<SelectField
					id="skin-color"
					label="Color"
					value={valueOf('colorSource')}
					inheritedFrom={inheritedFrom('colorSource')}
					options={options(valueOf('colorSource'), inherited != null ? COLOR_SOURCE_LABELS[inherited.colorSource] : origin, shared.colorSources.map((colorSource) => ({ value: colorSource, label: COLOR_SOURCE_LABELS[colorSource] })))}
					onChange={(value) => {
						if (value !== MIXED) set({ colorSource: value === FROM_THEME ? null : (value as NonNullable<TSkinPropertyPatch['colorSource']>) });
					}}
				/>
			) : null}
			{shared.onHit.length > 0 ? (
				<SelectField
					id="skin-on-hit"
					label="On Hit"
					value={valueOf('onHit')}
					inheritedFrom={inheritedFrom('onHit')}
					options={options(valueOf('onHit'), ON_HIT_LABELS[inherited?.onHit ?? firstSkin?.reacts ?? 'none'], shared.onHit.map((onHit) => ({ value: onHit, label: ON_HIT_LABELS[onHit] })))}
					onChange={(value) => {
						if (value !== MIXED) set({ onHit: value === FROM_THEME ? null : (value as NonNullable<TSkinPropertyPatch['onHit']>) });
					}}
				/>
			) : null}
			{shared.variants.length > 0 ? (
				<SelectField
					id="skin-variant"
					label="Variant"
					value={valueOf('variant')}
					inheritedFrom={inheritedFrom('variant')}
					options={options(valueOf('variant'), shared.variants.find((item) => item.id === (inherited?.variant ?? firstSkin?.variant))?.label ?? origin, shared.variants.map((item) => ({ value: item.id, label: item.label })))}
					onChange={(value) => {
						if (value !== MIXED) set({ variant: value === FROM_THEME ? null : value });
					}}
				/>
			) : null}
			{extras.map((extra) =>
				extra.type === 'color' ? (
					<SkinColor
						key={extra.name}
						cx={cx}
						id={`skin-extra-${extra.name}`}
						label={extra.name}
						value={sameOf(skins.map((skin) => skin?.properties?.[extra.name])) as string | null}
						fallback={typeof extra.default === 'string' ? extra.default : '#ffffff'}
							origin={origin}
						patch={(color) => skinPropertyCommands(cx.project ?? project, targets, { property: { name: extra.name, value: color } })}
					/>
				) : (
					<ScrubField
						key={extra.name}
						id={`skin-extra-${extra.name}`}
						label={extra.name}
						name={extra.name}
						value={Number(sameOf(skins.map((skin) => skin?.properties?.[extra.name])) ?? extra.default ?? 0)}
						unit=""
						step={0.01}
						precision={2}
						{...(extra.min != null ? { min: extra.min } : {})}
						{...(extra.max != null ? { max: extra.max } : {})}
						onCommit={(value) => set({ property: { name: extra.name, value } })}
					/>
				)
			)}
			{children}
			{shared.glowColor || shared.settled != null ? (
				<SubPanel id="skin.glow" title={shared.settled != null ? ON_HIT_LABELS[shared.settled] : 'Glow'}>
					{shared.glowColor && shared.settled != null ? (
						<SelectField
							id="skin-glow-from"
							label="Glow Color"
							value={glowFrom}
							options={[...(glowFrom === MIXED ? [{ value: MIXED, label: 'Mixed' }] : []), { value: 'skin', label: 'Skin' }, { value: 'marble', label: 'Marble' }, { value: 'custom', label: 'Custom' }]}
							onChange={(value) => {
								if (value === 'skin') set({ glowFrom: null, glowColor: null });
								if (value === 'marble') set({ glowFrom: 'marble', glowColor: null });
								if (value === 'custom') set({ glowFrom: null, glowColor: first?.look.glowColor ?? CUSTOM_GLOW });
							}}
						/>
					) : null}
					{shared.glowColor && (shared.settled == null || glowFrom === 'custom') ? (
						<SkinColor
							cx={cx}
							id="skin-glow"
							label={shared.settled != null ? 'Custom' : 'Glow Color'}
							value={sameOf(skins.map((skin) => skin?.glowColor))}
							fallback={first?.look.glowColor ?? '#ffffff'}
							origin={origin}
							patch={(color) => skinPropertyCommands(cx.project ?? project, targets, { glowColor: color })}
						/>
					) : null}
					{shared.settled != null && first != null ? <HitSettings onHit={shared.settled} look={first.look} set={set} /> : null}
				</SubPanel>
			) : null}
		</>
	);
};

/** The Glow Color a Custom starts with, a warm white */
const CUSTOM_GLOW = '#ffd9a0';

/**
 * An On Hit's settings, each starting at the reaction's usual: a Flash's Strength and Decay, a Light Up's Glow, Fade In
 * and Until, a marble's Squash Strength and Decay. A Flash decays in at most 0.4 s, since longer ones blur a fast run.
 */
const HitSettings: React.FC<{ onHit: keyof typeof ON_HIT_DEFAULTS; look: TSkinLook; set: (patch: TSkinPropertyPatch) => void }> = (props) => {
	const { onHit, look, set } = props;
	const defaults: { strength: number; decay?: number; fadeIn?: number } = ON_HIT_DEFAULTS[onHit];
	const strength = look.hit.strength ?? defaults.strength;
	return (
		<>
			<ScrubField
				id="skin-hit-strength"
				label={onHit === 'lightUp' ? 'Glow' : 'Strength'}
				name={onHit === 'lightUp' ? 'How brightly it stays lit' : onHit === 'squash' ? 'How far it flattens' : 'How bright the flash is'}
				value={strength * 100}
				unit="%"
				step={5}
				min={0}
				max={onHit === 'squash' ? 60 : 300}
				onCommit={(value) => set({ hitStrength: value / 100 })}
			/>
			{defaults.decay != null ? (
				<ScrubField
					id="skin-hit-decay"
					label="Decay"
					name="Seconds until it is over"
					value={look.hit.decay ?? defaults.decay}
					unit="s"
					step={0.01}
					precision={2}
					min={0.05}
					max={onHit === 'squash' ? 0.6 : 0.4}
					onCommit={(value) => set({ hitDecay: value })}
				/>
			) : null}
			{defaults.fadeIn != null ? (
				<>
					<ScrubField id="skin-hit-fade-in" label="Fade In" name="Seconds it takes to light" value={look.hit.fadeIn ?? defaults.fadeIn} unit="s" step={0.01} precision={2} min={0} max={1} onCommit={(value) => set({ hitFadeIn: value })} />
					<SelectField
						id="skin-lit-until"
						label="Until"
						value={look.litUntil ?? 'end'}
						options={[
							{ value: 'end', label: 'End of Film' },
							{ value: 'marker', label: 'Next Marker' }
						]}
						onChange={(value) => set({ litUntil: value === 'marker' ? 'marker' : null })}
					/>
				</>
			) : null}
		</>
	);
};

function sameOf<T>(values: readonly (T | undefined)[]): T | null {
	const set = new Set(values);
	return set.size === 1 ? (values[0] ?? null) : null;
}

/** Extra properties every selected piece's skin has: a library skin's manifest declares them, the catalog a built-in skin's */
function sharedExtras(project: TProject, pieces: TSkinned[], skins: readonly (TSkin | undefined)[], items: readonly { id: string; manifest?: { properties?: TAssetProperty[] | undefined } | null }[]): TAssetProperty[] {
	const lists = pieces.map((piece, index) => {
		const skin = skins[Math.min(index, skins.length - 1)];
		const library = items.find((item) => item.id === skin?.assetId)?.manifest?.properties;
		if (library != null) return library;
		return catalogSkin(resolveElementLook(project.film, skinElementOf(piece), skin).skin)?.properties ?? [];
	});
	return (lists[0] ?? []).filter((property) => lists.every((list) => list.some((item) => item.name === property.name && item.type === property.type)));
}

/** A skin without its Color, On Hit and Variant, which then come from the theme or the skin itself */
function withoutOverrides(skin: TSkin | undefined): TSkin | undefined {
	if (skin == null) return undefined;
	const rest = { ...skin };
	delete rest.colorSource;
	delete rest.onHit;
	delete rest.variant;
	return rest;
}

function isLibrarySkin(skin: TSkin | undefined): boolean {
	return skin?.assetId != null && catalogSkin(skin.assetId) == null;
}

/** A skin's color well; without a color of its own it shows what it gets from `origin` */
const SkinColor: React.FC<{ cx: StudioCx; id: string; label: string; value: string | null; fallback: string; origin: string; patch: (color: string | null) => ReturnType<typeof skinPropertyCommands> }> = (props) => {
	const { cx, id, label, value, fallback, origin, patch } = props;
	return <ColorWell cx={cx} id={id} label={label} name={label} own={value} shown={value ?? fallback} origin={origin} resetTitle={`Use ${origin === 'Default' ? 'the default' : "the theme's"} ${label.toLowerCase()} again`} commandsFor={patch} />;
};

/** A marble's Skin section in Film: its skin and properties. Its physics never change with its skin. */
export const MarbleSkin: React.FC<{ cx: StudioCx; project: TProject; marble: TMarble }> = (props) => {
	const { cx, project, marble } = props;

	return (
		<Panel id="marble.skin" title="Appearance">
			<SkinPicker cx={cx} project={project} element="marble" pieceType="marble" pieces={[marble]} />
			<SkinPropertyRows cx={cx} project={project} pieces={[marble]} />
		</Panel>
	);
};
