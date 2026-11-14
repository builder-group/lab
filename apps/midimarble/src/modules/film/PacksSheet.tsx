import { useFeatureState } from 'feature-react/state';
import { Box, Check, Ellipsis, Plus } from 'lucide-react';
import React from 'react';
import { openContextMenu, useIsContextMenuOpen, type TMenuEntry } from '@/components/Menu';
import { packsOnThisMac } from '@/modules/library';
import { packNotes } from '@/modules/library/pack-notes';
import { packItemsToOffer, packOrigin, type TPack } from '@/modules/scene';
import type { StudioCx } from '@/modules/studio';
import { libraryItemLabel } from './FilmLibraryCx';
import { packTiles, type TPackTile } from './pack-tiles';
import { isRemovablePack, ThemePicture, ThemeSwatches, useThemeChoices, type TThemeChoice } from './ThemePanel';

/**
 * Packs, from Film's title bar: what this Mac has and what each Pack holds, like Figma's Libraries and Blender's Asset
 * Browser. The Packs on the left with New Pack… under them, the chosen one's Themes, Skins, Decor and Text on the right
 * with its notes for agents. It shows and manages; things are worn and placed where they're used: the Theme row, a skin
 * picker, Insert. A Pack made here with New Pack… is yours to fill from this film; the others are read-only.
 */
export const PacksSheet: React.FC<{ cx: StudioCx }> = ({ cx }) => {
	const isOpen = useFeatureState(cx.library.$isPacksOpen);
	const project = useFeatureState(cx.$history)?.present ?? null;
	const packagePath = useFeatureState(cx.$path);
	const packs = useFeatureState(packsOnThisMac);
	const themeGroups = useThemeChoices(isOpen ? project : null);
	const chosenId = useFeatureState(cx.library.$packsFocus);
	const isMenuOpen = useIsContextMenuOpen();
	const isConfirming = useFeatureState(cx.$confirmPrompt) != null;
	const [isNaming, setIsNaming] = React.useState(false);
	const isShown = isOpen && project != null;

	const close = React.useCallback(() => cx.library.$isPacksOpen.set(false), [cx]);

	React.useEffect(() => {
		if (isShown) void cx.library.refresh();
	}, [cx, isShown]);

	React.useEffect(() => {
		// A menu, a name field and Remove's question take their own Esc
		if (!isShown || isMenuOpen || isConfirming) return;
		function onKeyDown(event: KeyboardEvent): void {
			if (event.key !== 'Escape' || isTextField(event.target)) return;
			event.preventDefault();
			event.stopPropagation();
			close();
		}
		window.addEventListener('keydown', onKeyDown, true);
		return () => window.removeEventListener('keydown', onKeyDown, true);
	}, [isShown, isMenuOpen, isConfirming, close]);

	if (!isShown) return null;
	// The chosen Pack, else the first, as a removed one falls back
	const pack = packs.find((item) => item.id === chosenId) ?? packs[0] ?? null;
	const aspect = project.format.width / project.format.height;

	async function createPack(name: string): Promise<void> {
		const [isMadeOk] = await cx.library.newPack(name);
		if (isMadeOk) setIsNaming(false);
	}

	return (
		<div className="absolute inset-0 z-50 flex justify-center bg-black/10" onPointerDown={(event) => event.stopPropagation()}>
			<div role="dialog" aria-modal aria-label="Packs" className="mm-sheet mm-themes-sheet">
				<span className="font-semibold">Packs</span>
				<div className="mm-themes-body">
					<div className="mm-packs-list">
						<div role="listbox" aria-label="Packs" className="flex flex-col gap-0.5">
							{packs.map((item) => (
								<button key={item.id} role="option" aria-selected={item.id === pack?.id} className="mm-packs-row" onClick={() => cx.library.$packsFocus.set(item.id)} type="button">
									<span className="truncate font-medium">{packOrigin(item.name)}</span>
								</button>
							))}
						</div>
						{isNaming ? (
							<div className="px-1 py-0.5">
								<NameField initial="" label="New Pack name" placeholder="Pack name" onCommit={(name) => void createPack(name)} onCancel={() => setIsNaming(false)} />
							</div>
						) : (
							<button
								className="mm-packs-row mm-packs-new"
								disabled={packagePath == null}
								onClick={() => setIsNaming(true)}
								title={packagePath == null ? 'Save the project first: a new Pack is filled from it' : "A Pack of your own on this Mac, with this film's look, its own skins and Decor"}
								type="button"
							>
								<span className="flex items-center gap-1.5">
									<Plus size={12} strokeWidth={2} aria-hidden />
									New Pack…
								</span>
							</button>
						)}
					</div>
					{pack != null ? <PackDetail key={pack.id} cx={cx} pack={pack} aspect={aspect} title={project.title} themes={themeGroups.find((group) => group.pack.id === pack.id)?.choices ?? []} /> : null}
				</div>
				<div className="flex items-center gap-2">
					<button className="mm-button mr-auto" data-size="dialog" onClick={() => void cx.library.importPack()} title="Add a .marblepack's themes, skins and decor to this Mac, for every project" type="button">
						Import Pack…
					</button>
					<button className="mm-button" data-size="dialog" data-variant="primary" onClick={close} title="Close (Esc)" type="button">
						Done
					</button>
				</div>
			</div>
		</div>
	);
};

/**
 * One Pack: its name and description, then its contents by kind and its notes for agents. A Pack of your own adds this
 * film's look and items with ＋, takes them out with Remove from Pack and has notes you write.
 */
const PackDetail: React.FC<{ cx: StudioCx; pack: TPack; aspect: number; title: string; themes: TThemeChoice[] }> = (props) => {
	const { cx, pack, aspect, title, themes } = props;
	const projectItems = useFeatureState(cx.library.$projectItems);
	const tiles = React.useMemo(() => packTiles(pack), [pack]);
	const isOwn = pack.isOwn === true;
	const notes = packNotes(pack);
	// The theme being named: a new one from this film's look, or one being renamed
	const [naming, setNaming] = React.useState<{ themeId: string | null } | null>(null);

	async function addLook(name: string): Promise<void> {
		const [isAddedOk] = await cx.library.addToPack(pack, { themeName: name });
		if (isAddedOk) setNaming(null);
	}

	async function renameTheme(themeId: string, name: string): Promise<void> {
		setNaming(null);
		if (name.trim() !== '') await cx.library.renamePackTheme(pack, themeId, name);
	}

	function offerItems(event: React.MouseEvent, role: 'skin' | 'decoration'): void {
		const offered = packItemsToOffer(projectItems, pack, role);
		const nothing = role === 'skin' ? 'This film has no skins of its own to add' : 'This film has no Decor of its own to add';
		const entries: TMenuEntry[] = offered.length > 0 ? offered.map((item) => ({ label: libraryItemLabel(item), onSelect: () => void cx.library.addToPack(pack, { assetIds: [item.id] }) })) : [{ label: nothing, disabled: true, onSelect: () => undefined }];
		openContextMenu(event, entries);
	}

	function themeMenu(event: React.MouseEvent, themeId: string): void {
		if (!isOwn) return;
		openContextMenu(event, [
			{ label: 'Rename', onSelect: () => setNaming({ themeId }) },
			{ label: 'Remove from Pack', onSelect: () => void cx.library.removeFromPack(pack, themeId) }
		]);
	}

	function itemMenu(event: React.MouseEvent, tile: TPackTile): void {
		const itemId = tile.itemId;
		if (!isOwn || itemId == null) return;
		openContextMenu(event, [{ label: 'Remove from Pack', onSelect: () => void cx.library.removeFromPack(pack, itemId) }]);
	}

	return (
		<div className="mm-packs-detail" aria-label={packOrigin(pack.name)}>
			<div className="flex items-center gap-2">
				<div className="flex min-w-0 flex-1 flex-col gap-0.5">
					<span className="truncate font-semibold">{packOrigin(pack.name)}</span>
					{pack.description != null ? <span className="mm-caption truncate">{pack.description}</span> : null}
				</div>
				{isOwn ? (
					<button className="mm-button shrink-0" onClick={() => void cx.library.showPackInFinder(pack)} title="Show this Pack's folder, to share it or back it up" type="button">
						Show in Finder
					</button>
				) : null}
				{isRemovablePack(pack) ? (
					<button className="mm-button shrink-0" onClick={() => void cx.library.removePack(pack)} title="Take this Pack off this Mac. Projects keep what they use from it." type="button">
						Remove
					</button>
				) : null}
			</div>
			{isOwn || themes.length > 0 ? (
				<PackSection title="Themes">
					{themes.map((choice) => {
						const themeId = choice.key.slice(pack.id.length + 1);
						const isRenaming = naming?.themeId === themeId;
						return (
							<div key={choice.key} className="mm-library-tile mm-themes-tile" data-film data-armed={choice.isCurrent} title={choice.isCurrent ? `${choice.name}, the film's theme` : choice.name} onContextMenu={(event) => themeMenu(event, themeId)}>
								<span className="mm-library-preview relative" style={{ aspectRatio: aspect }}>
									<ThemePicture theme={choice.resolved} colors={choice.colors} />
									<ThemeSwatches colors={choice.colors} />
									{choice.isCurrent ? (
										<span className="mm-themes-current" aria-hidden>
											<Check size={10} strokeWidth={3} />
										</span>
									) : null}
									{isOwn ? <TileMenuButton label={`${choice.name} actions`} onOpen={(event) => themeMenu(event, themeId)} /> : null}
								</span>
								<span className="mm-library-label">{isRenaming ? <NameField initial={choice.name} label="Theme name" isCommittedOnBlur onCommit={(name) => void renameTheme(themeId, name)} onCancel={() => setNaming(null)} /> : <span className="line-clamp-2">{choice.name}</span>}</span>
							</div>
						);
					})}
					{isOwn ? (
						naming?.themeId === null ? (
							<div className="mm-library-tile mm-themes-tile" data-film>
								<span className="mm-library-preview mm-packs-add" style={{ aspectRatio: aspect }}>
									<Plus size={18} strokeWidth={1.5} aria-hidden />
								</span>
								<span className="mm-library-label">
									<NameField initial={title} label="Theme name" onCommit={(name) => void addLook(name)} onCancel={() => setNaming(null)} />
								</span>
							</div>
						) : (
							<button className="mm-library-tile mm-themes-tile" data-film onClick={() => setNaming({ themeId: null })} title="Add this film's look to the Pack as a theme" type="button">
								<span className="mm-library-preview mm-packs-add" style={{ aspectRatio: aspect }}>
									<Plus size={18} strokeWidth={1.5} aria-hidden />
								</span>
								<span className="mm-library-label">
									<span className="line-clamp-2">This Film's Look</span>
								</span>
							</button>
						)
					) : null}
				</PackSection>
			) : null}
			<PackTileSection title="Skins" tiles={tiles.skins} isOwn={isOwn} onAdd={(event) => offerItems(event, 'skin')} onTileMenu={itemMenu} />
			<PackTileSection title="Decor" tiles={tiles.decor} isOwn={isOwn} onAdd={(event) => offerItems(event, 'decoration')} onTileMenu={itemMenu} />
			<PackTileSection title="Text" tiles={tiles.text} isOwn={false} onTileMenu={itemMenu} />
			{isOwn ? (
				<details className="mm-packs-notes">
					<summary>Notes for Agents</summary>
					<textarea
						key={pack.agentNotes ?? ''}
						className="mm-input mm-packs-notes-field"
						aria-label="Notes for Agents"
						title="Saved as the Pack's AGENTS.md: the mood, which skin goes on what and what to avoid, so an agent can wear this look or make one like it"
						defaultValue={pack.agentNotes ?? ''}
						onBlur={(event) => void cx.library.setPackNotes(pack, event.target.value)}
						onKeyDown={(event) => event.stopPropagation()}
					/>
				</details>
			) : notes != null ? (
				<details className="mm-packs-notes">
					<summary>Notes for Agents</summary>
					<pre>{'notes' in notes ? notes.notes : notes.notesFromPack.text}</pre>
				</details>
			) : null}
		</div>
	);
};

const PackSection: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
	<section className="mm-library-group" aria-label={title}>
		<div className="mm-library-group-title">
			<span>{title}</span>
		</div>
		<div className="mm-themes-grid">{children}</div>
	</section>
);

/** Skins, Decor or Text: shown when the Pack holds some, and always on a Pack of your own, whose ＋ adds this film's */
const PackTileSection: React.FC<{ title: string; tiles: TPackTile[]; isOwn: boolean; onAdd?: (event: React.MouseEvent) => void; onTileMenu: (event: React.MouseEvent, tile: TPackTile) => void }> = (props) => {
	const { title, tiles, isOwn, onAdd, onTileMenu } = props;
	if (tiles.length === 0 && !(isOwn && onAdd != null)) return null;
	return (
		<PackSection title={title}>
			{tiles.map((tile) => (
				<div key={tile.key} className="mm-library-tile mm-packs-tile" data-film title={tile.label} onContextMenu={(event) => onTileMenu(event, tile)}>
					<span className="mm-library-preview">
						{tile.previewUrl != null ? <img alt="" src={tile.previewUrl} draggable={false} /> : <Box size={22} strokeWidth={1.4} />}
						{isOwn && tile.itemId != null ? <TileMenuButton label={`${tile.label} actions`} onOpen={(event) => onTileMenu(event, tile)} /> : null}
					</span>
					<span className="mm-library-label">
						<span className="line-clamp-2">{tile.label}</span>
					</span>
				</div>
			))}
			{isOwn && onAdd != null ? (
				<button className="mm-library-tile mm-packs-tile" data-film onClick={onAdd} title={`Add ${title === 'Skins' ? 'a skin' : 'Decor'} of this film's own to the Pack`} type="button">
					<span className="mm-library-preview mm-packs-add">
						<Plus size={18} strokeWidth={1.5} aria-hidden />
					</span>
				</button>
			) : null}
		</PackSection>
	);
};

/** The ⋯ a tile of your own Pack shows on hover, with the same menu as its right-click */
const TileMenuButton: React.FC<{ label: string; onOpen: (event: React.MouseEvent) => void }> = ({ label, onOpen }) => (
	<button
		className="mm-packs-tile-more"
		aria-label={label}
		onClick={(event) => {
			event.stopPropagation();
			onOpen(event);
		}}
		type="button"
	>
		<Ellipsis size={12} strokeWidth={2} />
	</button>
);

/** A name typed in place, as Finder renames: Return keeps it, Esc leaves it */
const NameField: React.FC<{ initial: string; label: string; placeholder?: string; isCommittedOnBlur?: boolean; onCommit: (name: string) => void; onCancel: () => void }> = (props) => {
	const { initial, label, placeholder, isCommittedOnBlur = false, onCommit, onCancel } = props;
	// Set once Return or Esc has answered, so the blur of the field going away doesn't answer again
	const isAnsweredRef = React.useRef(false);

	function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
		event.stopPropagation();
		const name = event.currentTarget.value.trim();
		if (event.key === 'Enter' && name !== '') {
			// A refused new name, such as one already on this Mac, keeps the field for another try
			isAnsweredRef.current = isCommittedOnBlur;
			onCommit(name);
		} else if (event.key === 'Escape') {
			isAnsweredRef.current = true;
			onCancel();
		}
	}

	function onBlur(event: React.FocusEvent<HTMLInputElement>): void {
		if (isAnsweredRef.current) return;
		const name = event.currentTarget.value.trim();
		if (isCommittedOnBlur && name !== '') onCommit(name);
		else onCancel();
	}

	return <input className="mm-input" autoFocus aria-label={label} placeholder={placeholder} defaultValue={initial} onFocus={(event) => event.currentTarget.select()} onBlur={onBlur} onKeyDown={onKeyDown} />;
};

function isTextField(target: EventTarget | null): boolean {
	return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}
