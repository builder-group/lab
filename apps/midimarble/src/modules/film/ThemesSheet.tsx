import { useFeatureState } from 'feature-react/state';
import { Check } from 'lucide-react';
import React from 'react';
import { formatTime } from '@/modules/project';
import { packOrigin } from '@/modules/scene';
import type { StudioCx } from '@/modules/studio';
import { isRemovablePack, ThemePicture, ThemeSwatches, useThemeChoices, type TThemeChoice } from './ThemePanel';

/**
 * Themes, like Keynote's theme chooser and Final Cut's effects browser skimmed on your own clip: every theme of every
 * Pack, by Pack, each tile showing this film at the playhead in that theme. Blender's stills arrive one by one in the
 * background, each theme's still image standing in until then. Hovering a tile shows it large on the left; a click wears
 * it as one Undo step and the browser stays, so another can be tried; Esc or Done closes. Its foot is the only place for
 * Import Pack… and Export This Look…; an imported Pack's heading has Remove.
 */
export const ThemesSheet: React.FC<{ cx: StudioCx }> = ({ cx }) => {
	const isOpen = useFeatureState(cx.library.$isThemesOpen);
	const isExporting = useFeatureState(cx.library.$exportPack) != null;
	const project = useFeatureState(cx.$history)?.present ?? null;
	const playhead = useFeatureState(cx.$playhead);
	const stills = useFeatureState(cx.film.$themeStills);
	const preview = useFeatureState(cx.film.$preview);
	const groups = useThemeChoices(project);
	const [hovered, setHovered] = React.useState<string | null>(null);
	const isShown = isOpen && !isExporting && project != null;
	// The playhead's time when the browser opened, so the tiles stay comparable while it's open
	const [openedAt, setOpenedAt] = React.useState<number | null>(null);
	if (isShown && openedAt == null) setOpenedAt(playhead);
	if (!isShown && openedAt != null) setOpenedAt(null);
	const time = openedAt ?? playhead;

	const close = React.useCallback(() => {
		cx.film.stopThemeStills();
		cx.library.$isThemesOpen.set(false);
	}, [cx]);

	React.useEffect(() => {
		if (!isShown) return;
		void cx.library.refresh();
		function onKeyDown(event: KeyboardEvent): void {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			event.stopPropagation();
			close();
		}
		window.addEventListener('keydown', onKeyDown, true);
		return () => window.removeEventListener('keydown', onKeyDown, true);
	}, [cx, isShown, close]);

	// Blender's stills of the themes not worn, after each edit too, as the film changed
	React.useEffect(() => {
		if (!isShown || project == null) return;
		const variants = groups.flatMap((group) => group.choices.flatMap((choice) => (!choice.isCurrent && choice.preview != null ? [{ key: choice.key, project: choice.preview }] : [])));
		void cx.film.renderThemeStills(project, variants, time);
	}, [cx, isShown, project, groups, time]);

	if (!isShown) return null;
	const aspect = project.format.width / project.format.height;
	const choices = groups.flatMap((group) => group.choices);
	const current = choices.find((choice) => choice.isCurrent) ?? null;
	const shown = choices.find((choice) => choice.key === hovered) ?? current;
	// The worn theme's still is Film's own preview, rendered at the playhead
	const stillOf = (choice: TThemeChoice): string | null => (choice.isCurrent ? (preview != null && Math.abs(preview.time - time) < 0.05 ? preview.url : null) : stills?.project === project && stills.time === time ? (stills.urls[choice.key] ?? null) : null);

	return (
		<div className="absolute inset-0 z-50 flex justify-center bg-black/10" onPointerDown={(event) => event.stopPropagation()}>
			<div role="dialog" aria-modal aria-label="Themes" className="mm-sheet mm-themes-sheet">
				<div className="flex items-baseline gap-2">
					<span className="font-semibold">Themes</span>
					<span className="mm-caption">This film at {formatTime(time)}</span>
				</div>
				<div className="mm-themes-body">
					<figure className="mm-themes-preview" aria-live="polite">
						<span className="mm-themes-frame" style={{ aspectRatio: aspect }}>
							{shown != null ? <ThemeStill choice={shown} url={stillOf(shown)} /> : null}
						</span>
						{shown != null ? (
							<figcaption className="flex flex-col gap-0.5">
								<span className="font-medium">{shown.name}</span>
								{shown.description != null ? <span className="mm-caption">{shown.description}</span> : null}
							</figcaption>
						) : null}
					</figure>
					<div className="mm-themes-list" role="listbox" aria-label="Themes">
						{groups.map(({ pack, choices: packChoices }) => (
							<section key={pack.id} role="group" aria-label={packOrigin(pack.name)} className="mm-library-group">
								<div className="mm-library-group-title">
									<span className="min-w-0 truncate">{packOrigin(pack.name)}</span>
									{isRemovablePack(pack) ? (
										<button className="mm-link shrink-0" onClick={() => void cx.library.removePack(pack)} title="Take this Pack off this Mac. Projects keep what they use from it." type="button">
											Remove
										</button>
									) : null}
								</div>
								<div className="mm-themes-grid">
									{packChoices.map((choice) => (
										<button
											key={choice.key}
											role="option"
											aria-selected={choice.isCurrent}
											className="mm-library-tile mm-themes-tile"
											data-film
											data-armed={choice.isCurrent}
											title={choice.isCurrent ? `${choice.name}, the film's theme` : `Wear ${choice.name}`}
											onMouseEnter={() => setHovered(choice.key)}
											onMouseLeave={() => setHovered((key) => (key === choice.key ? null : key))}
											onFocus={() => setHovered(choice.key)}
											onBlur={() => setHovered((key) => (key === choice.key ? null : key))}
											onClick={() => choice.apply(cx)}
											type="button"
										>
											<span className="mm-library-preview relative" style={{ aspectRatio: aspect }}>
												<ThemeStill choice={choice} url={stillOf(choice)} />
												{choice.isCurrent ? (
													<span className="mm-themes-current" aria-hidden>
														<Check size={10} strokeWidth={3} />
													</span>
												) : null}
											</span>
											<span className="mm-library-label">
												<span className="line-clamp-2">{choice.name}</span>
											</span>
										</button>
									))}
								</div>
							</section>
						))}
					</div>
				</div>
				<div className="flex items-center gap-2">
					<button className="mm-button" data-size="dialog" onClick={() => void cx.library.importPack()} title="Add a .marblepack's themes, skins and decor to this Mac, for every project" type="button">
						Import Pack…
					</button>
					<button className="mm-button mr-auto" data-size="dialog" onClick={() => cx.library.openExportPack()} title="Keep this film's look as a theme in a Pack, with chosen skins and decor" type="button">
						Export This Look…
					</button>
					<button className="mm-button" data-size="dialog" data-variant="primary" onClick={close} title="Close (Esc)" type="button">
						Done
					</button>
				</div>
			</div>
		</div>
	);
};

/** Blender's still of this film in the theme once it's there, else the theme's own picture */
const ThemeStill: React.FC<{ choice: TThemeChoice; url: string | null }> = ({ choice, url }) =>
	url != null ? (
		<img alt="" src={url} className="h-full w-full object-cover" draggable={false} />
	) : (
		<>
			<ThemePicture theme={choice.resolved} colors={choice.colors} />
			<ThemeSwatches colors={choice.colors} />
		</>
	);
