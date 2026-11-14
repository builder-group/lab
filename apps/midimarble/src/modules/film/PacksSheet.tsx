import { useFeatureState } from 'feature-react/state';
import { Box, Check } from 'lucide-react';
import React from 'react';
import { packsOnThisMac } from '@/modules/library';
import { packNotes } from '@/modules/library/pack-notes';
import { isBundledPack, packOrigin, type TPack } from '@/modules/scene';
import type { StudioCx } from '@/modules/studio';
import { packContents } from './FilmLibraryCx';
import { packTiles, type TPackTile } from './pack-tiles';
import { isRemovablePack, ThemePicture, ThemeSwatches, useThemeChoices, type TThemeChoice } from './ThemePanel';

/**
 * Packs, from Film's title bar: what this Mac has and what each Pack holds, like Figma's Libraries and Ableton's Packs.
 * The Packs on the left, the chosen one's Themes, Skins, Decor and Text on the right with its notes for agents. It shows
 * and manages; things are worn and placed where they're used: the Theme row, a skin picker, Insert. Its foot holds Import
 * Pack… and Export This Look…; an imported Pack has Remove.
 */
export const PacksSheet: React.FC<{ cx: StudioCx }> = ({ cx }) => {
	const isOpen = useFeatureState(cx.library.$isPacksOpen);
	const isExporting = useFeatureState(cx.library.$exportPack) != null;
	const project = useFeatureState(cx.$history)?.present ?? null;
	const packs = useFeatureState(packsOnThisMac);
	const themeGroups = useThemeChoices(isOpen ? project : null);
	const chosenId = useFeatureState(cx.library.$packsFocus);
	const isShown = isOpen && !isExporting && project != null;

	const close = React.useCallback(() => cx.library.$isPacksOpen.set(false), [cx]);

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

	if (!isShown) return null;
	// The chosen Pack, else the first, as a removed one falls back
	const pack = packs.find((item) => item.id === chosenId) ?? packs[0] ?? null;
	const aspect = project.format.width / project.format.height;

	return (
		<div className="absolute inset-0 z-50 flex justify-center bg-black/10" onPointerDown={(event) => event.stopPropagation()}>
			<div role="dialog" aria-modal aria-label="Packs" className="mm-sheet mm-themes-sheet">
				<div className="flex items-baseline gap-2">
					<span className="font-semibold">Packs</span>
					<span className="mm-caption">On this Mac, for every project</span>
				</div>
				<div className="mm-themes-body">
					<div className="mm-packs-list" role="listbox" aria-label="Packs">
						{packs.map((item) => (
							<button key={item.id} role="option" aria-selected={item.id === pack?.id} className="mm-packs-row" onClick={() => cx.library.$packsFocus.set(item.id)} type="button">
								<span className="truncate font-medium">{packOrigin(item.name)}</span>
								<span className="mm-caption truncate">{isBundledPack(item.id) ? 'Comes with MidiMarble' : 'Imported'}</span>
							</button>
						))}
					</div>
					{pack != null ? <PackDetail cx={cx} pack={pack} aspect={aspect} themes={themeGroups.find((group) => group.pack.id === pack.id)?.choices ?? []} /> : null}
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

/** One Pack: its name, who made it and what it holds, then its contents by kind and its notes for agents */
const PackDetail: React.FC<{ cx: StudioCx; pack: TPack; aspect: number; themes: TThemeChoice[] }> = (props) => {
	const { cx, pack, aspect, themes } = props;
	const tiles = React.useMemo(() => packTiles(pack), [pack]);
	const notes = packNotes(pack);
	const byline = [`Version ${pack.version}`, ...(pack.author != null ? [pack.author] : [])].join(' · ');

	return (
		<div className="mm-packs-detail" aria-label={packOrigin(pack.name)}>
			<div className="flex items-start gap-3">
				<div className="flex min-w-0 flex-1 flex-col gap-0.5">
					<span className="font-semibold">{packOrigin(pack.name)}</span>
					<span className="mm-caption">
						{byline} · {packContents(pack)}
					</span>
					{pack.description != null ? <span className="mm-caption">{pack.description}</span> : null}
				</div>
				{isRemovablePack(pack) ? (
					<button className="mm-button shrink-0" onClick={() => void cx.library.removePack(pack)} title="Take this Pack off this Mac. Projects keep what they use from it." type="button">
						Remove
					</button>
				) : null}
			</div>
			{themes.length > 0 ? (
				<PackSection title="Themes" hint="Wear one from the Theme row in Scene">
					{themes.map((choice) => (
						<div key={choice.key} className="mm-library-tile mm-themes-tile" data-film data-armed={choice.isCurrent} title={choice.isCurrent ? `${choice.name}, the film's theme` : choice.name}>
							<span className="mm-library-preview relative" style={{ aspectRatio: aspect }}>
								<ThemePicture theme={choice.resolved} colors={choice.colors} />
								<ThemeSwatches colors={choice.colors} />
								{choice.isCurrent ? (
									<span className="mm-themes-current" aria-hidden>
										<Check size={10} strokeWidth={3} />
									</span>
								) : null}
							</span>
							<span className="mm-library-label">
								<span className="line-clamp-2">{choice.name}</span>
							</span>
						</div>
					))}
				</PackSection>
			) : null}
			<PackTileSection title="Skins" hint="Give one to a body from its Skin in the inspector" tiles={tiles.skins} />
			<PackTileSection title="Decor" hint="Place one from Insert" tiles={tiles.decor} />
			<PackTileSection title="Text" hint="Text styles for Text on the wall or the screen" tiles={tiles.text} />
			{notes != null ? (
				<details className="mm-packs-notes">
					<summary>Notes for Agents</summary>
					<p className="mm-caption">Its AGENTS.md: the look in words, which agents read before they dress a film{'notesFromPack' in notes && notes.notesFromPack.author != null ? `. Written by ${notes.notesFromPack.author}` : ''}.</p>
					<pre>{'notes' in notes ? notes.notes : notes.notesFromPack.text}</pre>
				</details>
			) : null}
		</div>
	);
};

const PackSection: React.FC<{ title: string; hint: string; children: React.ReactNode }> = ({ title, hint, children }) => (
	<section className="mm-library-group" aria-label={title}>
		<div className="mm-library-group-title">
			<span>{title}</span>
			<span className="truncate">{hint}</span>
		</div>
		<div className="mm-themes-grid">{children}</div>
	</section>
);

const PackTileSection: React.FC<{ title: string; hint: string; tiles: TPackTile[] }> = ({ title, hint, tiles }) =>
	tiles.length > 0 ? (
		<PackSection title={title} hint={hint}>
			{tiles.map((tile) => (
				<div key={tile.key} className="mm-library-tile mm-packs-tile" data-film title={tile.detail != null ? `${tile.label} · ${tile.detail}` : tile.label}>
					<span className="mm-library-preview">{tile.previewUrl != null ? <img alt="" src={tile.previewUrl} draggable={false} /> : <Box size={22} strokeWidth={1.4} />}</span>
					<span className="mm-library-label flex-col !items-start">
						<span className="line-clamp-2">{tile.label}</span>
						{tile.detail != null ? <span className="mm-caption font-normal">{tile.detail}</span> : null}
					</span>
				</div>
			))}
		</PackSection>
	) : null;
