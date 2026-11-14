import { useFeatureState } from 'feature-react/state';
import { ChevronRight, RotateCcw } from 'lucide-react';
import React from 'react';
import { packsOnThisMac } from '@/modules/library';
import { applyProjectCommands, type TFilm, type TProject, type TProjectCommand } from '@/modules/project';
import { appliedColors, isBundledPack, packOriginOf, packThemeCommands, resolveTheme, THEME_COLOR_FIELDS, themeAssetIds, themeCommands, themeMarble, themePackOf, themePlatformColor, themeWall, type TPack, type TResolvedTheme, type TThemeColors } from '@/modules/scene';
import type { StudioCx } from '@/modules/studio';
import { handChangeCount, resetHandChangesCommands, themePresets } from './film-commands';

/**
 * The Scene inspector's Theme in Film: one row, the theme's picture and name, which opens the Themes browser, as
 * Keynote's Change Theme sits in its Document inspector. A theme has nothing to edit: changes are made on the layers, and the row
 * counts them with a Reset that clears them.
 */
export const ThemeRow: React.FC<{ cx: StudioCx; project: TProject }> = (props) => {
	const { cx, project } = props;
	const theme = resolveTheme(project.film);
	const changes = handChangeCount(project);

	function resetChanges(): void {
		if (cx.execute(resetHandChangesCommands(project))) cx.notifyEdit(`${changesLabel(changes)} cleared`);
	}

	return (
		<div className="mm-picker-row-wrap" data-span="2">
			<button id="scene-theme" className="mm-picker-row" aria-haspopup="dialog" title="Every theme, shown on this film" onClick={() => cx.library.$isThemesOpen.set(true)} type="button">
				<span className="mm-picker-row-thumb">
					<ThemePicture theme={theme} colors={appliedColors(project.film)} />
				</span>
				<span className="min-w-0 flex-1 truncate text-left font-medium">
					{theme.name}
					{changes > 0 ? <span className="font-normal text-[var(--text-tertiary)]"> · {changesLabel(changes)}</span> : null}
				</span>
				<ChevronRight size={12} strokeWidth={2} className="shrink-0 text-[var(--text-tertiary)]" />
			</button>
			{changes > 0 ? (
				<button className="mm-icon-button shrink-0" onClick={resetChanges} title={`Clear ${changesLabel(changes)} and show ${theme.name} as it is`} aria-label={`Reset ${changesLabel(changes)}`} type="button">
					<RotateCcw size={12} strokeWidth={1.9} />
				</button>
			) : null}
		</div>
	);
};

function changesLabel(count: number): string {
	return `${count} ${count === 1 ? 'change' : 'changes'}`;
}

/** One theme the Themes browser offers, under its Pack */
export interface TThemeChoice {
	/** Stable across edits: `theme:studio` or `<packId>:<themeId>` */
	key: string;
	name: string;
	description: string | null;
	isCurrent: boolean;
	/** The theme as a tile draws it until Blender's still of this film is there */
	resolved: TResolvedTheme;
	colors: TThemeColors;
	/** This film in the theme, for Blender's still; null for a Pack theme whose own skins aren't in the project yet */
	preview: TProject | null;
	apply: (cx: StudioCx) => void;
}

export interface TThemeGroup {
	pack: TPack;
	choices: TThemeChoice[];
}

/**
 * Every theme of every Pack on this Mac, by Pack in `packs`' order, the one the film wears marked. A theme the film wears
 * from a Pack this Mac doesn't have comes last under that Pack's name, so the current theme always shows.
 */
export function themeChoices(project: TProject, packs: readonly TPack[]): TThemeGroup[] {
	const worn = resolveTheme(project.film);
	const variant = (commands: TProjectCommand[]): TProject => {
		const [isApplied, , next] = applyProjectCommands(project, commands);
		return isApplied ? next : project;
	};
	const groups = packs.map((pack): TThemeGroup => {
		const builtIn = themePresets.filter((preset) => themePackOf({ base: preset.id })?.packId === pack.id);
		const choices: TThemeChoice[] = [
			...builtIn.map((preset) => {
				const isCurrent = worn.pack == null && worn.base === preset.id;
				return { key: `theme:${preset.id}`, name: preset.label, description: preset.description, isCurrent, resolved: resolveTheme({ theme: { base: preset.id } }), colors: {}, preview: isCurrent ? project : variant(themeCommands(project, preset.id)), apply: (cx: StudioCx) => void cx.execute(themeCommands(project, preset.id)) };
			}),
			...pack.themes.map((theme) => {
				const isCurrent = worn.pack?.packId === pack.id && worn.pack.themeId === theme.id;
				const commands = packThemeCommands(project, theme, packOriginOf(pack));
				const [command] = commands;
				const look: Pick<TFilm, 'theme' | 'wall' | 'lights'> = { theme: command?.type === 'updateFilm' && command.film.theme != null ? command.film.theme : { base: theme.base }, wall: {}, lights: { added: [] } };
				return {
					key: `${pack.id}:${theme.id}`,
					name: theme.name,
					description: pack.description,
					isCurrent,
					resolved: resolveTheme(look),
					colors: appliedColors(look),
					// Its own skins are copied in only when it's worn, so Blender can't draw it before
					preview: isCurrent ? project : themeAssetIds(theme).length === 0 ? variant(commands) : null,
					// Picking the theme the film already wears changes nothing, as with a built-in one
					apply: (cx: StudioCx) => (isCurrent ? undefined : void cx.library.applyPackTheme(pack, theme))
				};
			})
		];
		return { pack, choices };
	});
	if (worn.pack != null && !groups.some((group) => group.choices.some((choice) => choice.isCurrent))) {
		const pack: TPack = { id: worn.pack.packId, path: '', name: worn.pack.packName, version: worn.pack.version, description: null, author: worn.pack.author ?? null, link: worn.pack.link ?? null, pictureUrl: null, themes: [], items: [], builtInDecor: [], agentNotes: null, referenceUrls: [] };
		groups.push({ pack, choices: [{ key: `${pack.id}:${worn.pack.themeId}`, name: worn.name, description: null, isCurrent: true, resolved: worn, colors: appliedColors(project.film), preview: project, apply: () => undefined }] });
	}
	return groups.filter((group) => group.choices.length > 0);
}

/** `themeChoices` for the open project, following the Packs on this Mac */
export function useThemeChoices(project: TProject | null): TThemeGroup[] {
	const packs = useFeatureState(packsOnThisMac);
	return React.useMemo(() => (project != null ? themeChoices(project, packs) : []), [project, packs]);
}

/** Only an imported Pack on this Mac can be removed; the ones the app comes with are always there */
export function isRemovablePack(pack: TPack): boolean {
	return !isBundledPack(pack.id) && pack.path !== '';
}

/** The colors a Pack's theme changes, as dots in a tile's corner */
export const ThemeSwatches: React.FC<{ colors: TThemeColors }> = ({ colors }) => {
	const swatches = THEME_COLOR_FIELDS.flatMap((field) => {
		const color = colors[field.name];
		return color != null ? [{ name: field.label, color }] : [];
	});
	if (swatches.length === 0) return null;
	return (
		<span className="absolute top-1.5 left-1.5 flex gap-0.5" aria-label={swatches.map((swatch) => `${swatch.name} ${swatch.color}`).join(', ')}>
			{swatches.map((swatch) => (
				<span key={swatch.name} className="h-2.5 w-2.5 rounded-full shadow-[0_0_0_1px_rgb(255_255_255/0.8)]" style={{ background: swatch.color }} />
			))}
		</span>
	);
};

/** A theme's rendered still of its base, the Color by Note still when its platforms take their note's color */
export const ThemePicture: React.FC<{ theme: TResolvedTheme; colors: TThemeColors }> = ({ theme, colors }) => {
	const preset = themePresets.find((item) => item.id === theme.base);
	if (preset == null) return null;
	if (theme.ownParts != null || (theme.pack != null && colors.wallColor != null)) return <ThemeSketch theme={theme} colors={colors} />;
	return <img alt="" src={theme.parts.platform.colorSource === 'note' ? preset.notePreviewUrl : preset.previewUrl} draggable={false} />;
};

/** A Pack's theme has no rendered still of its own, so its base's would lie: a sketch of its wall, bars and marble in flat colors */
const ThemeSketch: React.FC<{ theme: TResolvedTheme; colors: TThemeColors }> = ({ theme, colors }) => {
	const wall = themeWall(theme.base, colors).color;
	const bar = themePlatformColor(theme.base, { color: SKETCH_BLUE, skin: null }, colors, theme.ownParts);
	const marble = themeMarble(theme.base, SKETCH_BLUE, colors, theme.parts.marble);
	return (
		<svg viewBox="0 0 48 36" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden>
			<rect width="48" height="36" fill={wall} />
			{SKETCH_BARS.map(([x, y, angle]) => (
				<rect key={y} x={x - 7} y={y - 1.25} width="14" height="2.5" rx="0.5" fill={bar} transform={`rotate(${angle} ${x} ${y})`} />
			))}
			<circle cx="24" cy="11" r="2.5" fill={marble.body} stroke={marble.rim ?? 'none'} strokeWidth="0.5" />
		</svg>
	);
};

const SKETCH_BLUE = '#3478f6';
const SKETCH_BARS = [
	[15, 9, 14],
	[33, 19, -14],
	[15, 29, 14]
] as const;
