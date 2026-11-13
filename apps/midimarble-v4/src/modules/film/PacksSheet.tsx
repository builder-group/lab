import { useFeatureState } from 'feature-react/state';
import { ChevronLeft, Package } from 'lucide-react';
import React from 'react';
import { host } from '@/environment';
import { addedPacks } from '@/modules/library';
import { packOriginOf, STARTER_PACK_ID, type TPack, decorItem } from '@/modules/scene';
import type { TPackOrigin } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { themePresets } from './film-commands';
import { libraryItemLabel, packContents } from './FilmLibraryCx';

/**
 * Packs…, the one place for Packs like Figma's Libraries and Blender's asset libraries: the Packs added on this Mac,
 * Starter first and included like Blender's Essentials, then the ones that ship inside the app and aren't added, each
 * with a detail view. An added Pack stays on this Mac for every project. Import from File… takes any `.marblepack`;
 * Export This Look… makes one from this project.
 */
export const PacksSheet: React.FC<{ cx: StudioCx }> = ({ cx }) => {
	const isOpen = useFeatureState(cx.library.$isPacksOpen);
	const isExporting = useFeatureState(cx.library.$exportPack) != null;
	const hasProject = useFeatureState(cx.$history)?.present != null;
	const bundled = useFeatureState(cx.library.$bundledPacks);
	const added = useFeatureState(addedPacks);
	const card = useFeatureState(cx.library.$packCard);

	const installed = React.useMemo(() => byName(added), [added]);
	const available = React.useMemo(() => byName(bundled.filter((pack) => !added.some((item) => item.id === pack.id))), [bundled, added]);
	const packs = [...installed, ...available];
	const detail = card != null ? (packs.find((pack) => pack.id === card.packId) ?? null) : null;
	const setDetail = (pack: TPack | null): void => cx.library.$packCard.set(pack != null ? packOriginOf(pack) : null);
	const close = React.useCallback(() => {
		cx.library.$packCard.set(null);
		cx.library.$isPacksOpen.set(false);
	}, [cx]);

	React.useEffect(() => {
		if (!isOpen || isExporting) return;
		void cx.library.refresh();
		function onKeyDown(event: KeyboardEvent): void {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			event.stopPropagation();
			close();
		}
		window.addEventListener('keydown', onKeyDown, true);
		return () => window.removeEventListener('keydown', onKeyDown, true);
	}, [cx, isOpen, isExporting, close]);

	// Export This Look… takes the sheet's place, and Cancel comes back to it
	if (!isOpen || isExporting) return null;
	const isAdded = (pack: TPack): boolean => added.some((item) => item.id === pack.id);

	const action = (pack: TPack): React.ReactElement =>
		pack.id === STARTER_PACK_ID ? (
			<span className="shrink-0 text-[11px] text-[var(--text-tertiary)]" title="Every Mac has the Starter Pack">
				Included
			</span>
		) : (
			<button
				className="mm-button"
				data-variant={isAdded(pack) ? undefined : 'primary'}
				onClick={(event) => {
					event.stopPropagation();
					void (isAdded(pack) ? cx.library.removePack(pack) : cx.library.addPack(pack.path));
				}}
				title={isAdded(pack) ? 'Take it off this Mac. Projects keep what they use from it.' : 'Add it to this Mac, for every project'}
				type="button"
			>
				{isAdded(pack) ? 'Remove' : 'Add'}
			</button>
		);

	return (
		<div className="absolute inset-0 z-50 flex justify-center bg-black/10" onPointerDown={(event) => event.stopPropagation()}>
			<div role="dialog" aria-modal aria-label="Packs" className="mm-sheet flex max-h-[70vh] w-[520px] flex-col">
				{card != null && detail == null ? (
					<MissingPackCard origin={card} onBack={() => setDetail(null)} />
				) : detail != null ? (
					<>
						<div className="flex items-center gap-2">
							<button className="mm-icon-button !h-6 !w-6" onClick={() => setDetail(null)} title="Back to Packs" aria-label="Back to Packs" type="button">
								<ChevronLeft size={14} strokeWidth={1.8} />
							</button>
							<span className="flex-1 truncate font-semibold">{detail.name}</span>
							{action(detail)}
						</div>
						<div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
							<PackPicture pack={detail} size="large" />
							{detail.description != null ? <p className="text-[12px]">{detail.description}</p> : null}
							<p className="mm-caption">
								{packContents(detail)}
								{detail.author != null ? ` · ${detail.author}` : ''}
								{` · Version ${detail.version}`}
							</p>
							<ul className="flex flex-col rounded-[8px] border border-[var(--separator)] bg-[var(--content)]">
								{[...new Set(packItemLabels(detail))].map((label) => (
									<li key={label} className="flex h-7 items-center border-b border-[var(--separator)] px-3 last:border-b-0">
										<span className="flex-1 truncate">{label}</span>
									</li>
								))}
							</ul>
						</div>
					</>
				) : (
					<>
						<div className="font-semibold">Packs</div>
						<div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
							<PackList title="Added" packs={installed} onOpen={setDetail} action={action} />
							{available.length > 0 ? <PackList title="Available" packs={available} onOpen={setDetail} action={action} /> : null}
						</div>
					</>
				)}
				<div className="flex items-center gap-2">
					<button className="mm-button" data-size="dialog" onClick={() => void cx.library.addPack()} type="button">
						Import from File…
					</button>
					<button className="mm-button mr-auto" data-size="dialog" disabled={!hasProject} onClick={() => cx.library.openExportPack()} title="Keep this project's look as a theme in a Pack, with chosen skins and decor" type="button">
						Export This Look…
					</button>
					<button className="mm-button" data-size="dialog" onClick={close} title="Close (Esc)" type="button">
						Done
					</button>
				</div>
			</div>
		</div>
	);
};

/** One section of the sheet: its quiet heading, then a card per Pack */
const PackList: React.FC<{ title: string; packs: readonly TPack[]; onOpen: (pack: TPack) => void; action: (pack: TPack) => React.ReactElement }> = ({ title, packs, onOpen, action }) => (
	<section aria-label={title} className="flex flex-col gap-1.5">
		<div className="mm-library-group-title !px-0 !pb-0">{title}</div>
		{packs.map((pack) => (
			<div key={pack.id} role="button" tabIndex={0} className="flex cursor-default items-center gap-3 rounded-[8px] border border-[var(--separator)] bg-[var(--content)] p-2" onClick={() => onOpen(pack)} onKeyDown={(event) => (event.key === 'Enter' ? onOpen(pack) : undefined)}>
				<PackPicture pack={pack} size="small" />
				<span className="flex min-w-0 flex-1 flex-col">
					<span className="truncate font-medium">{pack.name}</span>
					{pack.description != null ? <span className="truncate text-[11px] text-[var(--text-secondary)]">{pack.description}</span> : null}
					<span className="truncate text-[11px] text-[var(--text-tertiary)]">{packContents(pack)}</span>
				</span>
				{action(pack)}
			</div>
		))}
	</section>
);

/** A Pack a project names that is neither on this Mac nor in the app: only its origin is known */
const MissingPackCard: React.FC<{ origin: TPackOrigin; onBack: () => void }> = ({ origin, onBack }) => (
	<>
		<div className="flex items-center gap-2">
			<button className="mm-icon-button !h-6 !w-6" onClick={onBack} title="Back to Packs" aria-label="Back to Packs" type="button">
				<ChevronLeft size={14} strokeWidth={1.8} />
			</button>
			<span className="flex-1 truncate font-semibold">{origin.packName}</span>
		</div>
		<p className="text-[12px]">This project uses items from this Pack, which isn't on this Mac. They keep working; to use more of it, import its file.</p>
		<p className="mm-caption">
			Version {origin.version}
			{origin.author != null ? ` · ${origin.author}` : ''}
		</p>
		{origin.link != null ? (
			<button className="mm-link self-start" onClick={() => void host.openLink(origin.link ?? '')} title={origin.link} type="button">
				Open Link
			</button>
		) : null}
	</>
);

/** Packs by name, the Starter Pack first */
function byName(packs: readonly TPack[]): TPack[] {
	return [...packs].sort((a, b) => Number(b.id === STARTER_PACK_ID) - Number(a.id === STARTER_PACK_ID) || a.name.localeCompare(b.name));
}

/** A Pack's items in words, themes first */
function packItemLabels(pack: TPack): string[] {
	const builtIn = pack.builtIn ?? [];
	return [...pack.themes.map((theme) => `${theme.name} (theme)`), ...builtIn.filter((item) => item.kind === 'theme').map((item) => `${item.label} (theme)`), ...builtIn.filter((item) => item.kind === 'skin').map((item) => item.label), ...pack.items.map(libraryItemLabel), ...pack.builtInDecor.map((source) => decorItem(source)?.label ?? source)];
}

/** The Pack's own picture, else the still of a theme the app draws for it, else its items' pictures side by side */
const PackPicture: React.FC<{ pack: TPack; size: 'small' | 'large' }> = ({ pack, size }) => {
	const box = size === 'large' ? 'h-[140px] w-full' : 'h-[56px] w-[80px] shrink-0';
	const theme = (pack.builtIn ?? []).find((item) => item.kind === 'theme');
	const picture = pack.pictureUrl ?? themePresets.find((preset) => theme?.source === `theme:${preset.id}`)?.previewUrl ?? null;
	const previews = [...pack.items.flatMap((item) => item.previewUrl ?? []), ...pack.builtInDecor.flatMap((source) => decorItem(source)?.previewUrl ?? [])].slice(0, size === 'large' ? 8 : 4);
	return (
		<span className={`${box} flex items-center justify-center overflow-hidden rounded-[6px] bg-[var(--control)]`}>
			{picture != null ? (
				<img alt="" src={picture} className="h-full w-full object-cover" draggable={false} />
			) : previews.length > 0 ? (
				<span className="grid h-full w-full grid-cols-4 gap-px">
					{[...new Set(previews)].map((url) => (
						<img key={url} alt="" src={url} className="h-full min-h-0 w-full object-cover" draggable={false} />
					))}
				</span>
			) : (
				<Package size={22} strokeWidth={1.4} className="text-[var(--text-tertiary)]" />
			)}
		</span>
	);
};
