import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { PlusIcon } from '@/components';
import { commands, type CardPreview, type CardSize, type Row, type RowGroup } from '@/environment';
import { cn } from '@/lib';
import { coverStyle, ShownTitle, useWorkspace } from '../../../workspace';
import type { TProperty } from '../../database';
import { isImageFile } from '../../properties/FilesField';
import { readList } from '../../properties/format';
import { GroupHeader, groupKey } from '../../rows/GroupHeader';
import type { TRowSection } from '../../use-database';
import { CardTitle } from '../parts/CardTitle';
import { NewCard } from '../parts/NewCard';
import { RowProperties } from '../parts/RowProperties';

/**
 * Rows as cards with a preview, the title and the shown properties, like Notion's gallery. The preview is the view's
 * Card preview: the page's content, its first image or else its first lines, the page's cover, the first image of a
 * files property, or none; without one, the cover where a row has one and its content where not. As in Notion, every
 * card has the preview's band unless it is None, empty where a row has nothing to show, so the titles of a row line
 * up. Card size sets how wide the cards are and how tall their preview. Each section ends in a "New page" card.
 */
export const GalleryView: React.FC<TGalleryViewProps> = (props) => {
	const {
		folder,
		sections,
		columns,
		properties,
		cardSize,
		groupProperty,
		groupName,
		collapsed,
		onToggleGroup,
		onOpenRow,
		onSetValue,
		onCreateIn
	} = props;
	const workspace = useWorkspace();
	// Without a setting, the cover where a row has one, else its content: an import can't tell which Notion's view
	// showed, and galleries of covers are as common as of pictures in the page
	const preview = props.preview ?? AUTO;
	const filesProperty = PAGE_PREVIEWS.has(preview)
		? null
		: (properties.find((p) => p.name === preview && p.type === 'files') ?? null);
	const readsFiles = preview === 'cover' || preview === 'content' || preview === AUTO;
	const paths = React.useMemo(
		() => (readsFiles ? sections.flatMap((s) => s.rows.map((row) => row.path)) : []),
		[sections, readsFiles]
	);
	const previews = useCardPreviews(paths);
	const size = SIZES[cardSize ?? 'medium'];
	return (
		<div className="flex flex-col gap-2 py-3">
			{sections.map((section) => {
				const key = section.group == null ? 'all' : groupKey(section.group.value);
				const isCollapsed = section.group != null && collapsed.has(key);
				return (
					<section key={key} className="flex flex-col gap-2">
						{section.group != null ? (
							<GroupHeader
								group={section.group}
								property={groupProperty}
								name={groupName}
								isCollapsed={isCollapsed}
								onToggle={() => onToggleGroup(key)}
								className="self-start"
							/>
						) : null}
						{isCollapsed ? null : (
							<div role="list" aria-label="Pages" className={cn('grid gap-3', size.grid)}>
								{section.rows.map((row) => (
									<div
										key={row.path}
										data-row-path={row.path}
										// Not a button: url properties inside have their own open button
										role="link"
										tabIndex={0}
										aria-label={workspace.tree.pageTitle(row.path)}
										onClick={(e) => onOpenRow(row.path, e)}
										onKeyDown={(e) => {
											if (e.key === 'Enter') {
												onOpenRow(row.path);
											}
										}}
										className="bg-base-100 shadow-card flex min-h-20 flex-col items-stretch overflow-hidden rounded-(--radius-card) border-[0.5px] border-(--card-edge) text-left transition-colors duration-100 hover:bg-[color:color-mix(in_oklab,var(--base-content)_3%,var(--base-100))]"
									>
										<CardPicture
											row={row}
											mode={preview}
											filesProperty={filesProperty}
											preview={previews.get(row.path)}
											height={size.height}
										/>
										{/* The title and properties spaced as a board's card, as Notion's are */}
										<div className="flex flex-col items-start gap-2.5 px-2.5 py-2">
											<CardTitle path={row.path} lines={2}>
												<ShownTitle path={row.path} />
											</CardTitle>
											<RowProperties
												folder={folder}
												row={row}
												// The group already says it
												columns={columns.filter((p) => p !== groupProperty)}
												isStacked
												onSetValue={onSetValue}
											/>
										</div>
									</div>
								))}
								<NewPageCard onCreate={(title) => onCreateIn(section.group, title)} />
							</div>
						)}
					</section>
				);
			})}
		</div>
	);
};

interface TGalleryViewProps {
	folder: string;
	/** Rows fetched from the first on, in their groups */
	sections: TRowSection[];
	columns: TProperty[];
	/** Every property, for a files property the preview names */
	properties: TProperty[];
	/** The view's `preview`: `content`, `cover`, `none` or a files property's name; `null` for the cover, else content */
	preview?: string | null;
	cardSize?: CardSize | null;
	groupProperty: TProperty | undefined;
	groupName: string;
	collapsed: ReadonlySet<string>;
	onToggleGroup: (key: string) => void;
	onOpenRow: (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void;
	onSetValue: (row: Row, name: string, value: unknown) => void;
	/** Adds a row named `title` in a section's group, from its "New page" card */
	onCreateIn: (group: RowGroup | null, title: string) => Promise<void>;
}

/** Notion's "New page" card at the end of a gallery: a click names the new page in place, as a board's new card */
const NewPageCard: React.FC<{ onCreate: (title: string) => Promise<void> }> = (props) => {
	const { onCreate } = props;
	const [isAdding, setIsAdding] = React.useState(false);
	if (isAdding) {
		return (
			<div className="self-start">
				<NewCard onCreate={(title) => void onCreate(title)} onDone={() => setIsAdding(false)} />
			</div>
		);
	}
	return (
		<button
			type="button"
			onClick={() => setIsAdding(true)}
			className="text-subtle hover:bg-base-content/5 hover:text-muted border-base-content/11 flex min-h-20 items-center justify-center gap-1.5 rounded-(--radius-card) border-[0.5px] text-sm transition-colors duration-100"
		>
			<PlusIcon className="size-(--icon-sm)" />
			New page
		</button>
	);
};

const AUTO = '';
const PAGE_PREVIEWS = new Set([AUTO, 'cover', 'content', 'none']);

const SIZES: Record<CardSize, { grid: string; height: string }> = {
	small: {
		grid: 'grid-cols-[repeat(auto-fill,minmax(var(--w-card-sm),1fr))]',
		height: 'h-(--h-card-preview-sm)'
	},
	medium: {
		grid: 'grid-cols-[repeat(auto-fill,minmax(var(--w-card),1fr))]',
		height: 'h-(--h-card-preview)'
	},
	large: {
		grid: 'grid-cols-[repeat(auto-fill,minmax(var(--w-card-lg),1fr))]',
		height: 'h-(--h-card-preview-lg)'
	}
};

/**
 * A card's preview, at the top of the card as in Notion, in a band every card of the gallery has, so the titles of a
 * row line up: a page with no picture and no text has the band empty, and a files property without an image leaves it
 * blank, as Notion's do.
 */
const CardPicture: React.FC<{
	row: Row;
	mode: string;
	filesProperty: TProperty | null;
	preview: CardPreview | undefined;
	height: string;
}> = (props) => {
	const { row, mode, filesProperty, preview, height } = props;
	const workspace = useWorkspace();
	if (mode === 'none' || (!PAGE_PREVIEWS.has(mode) && filesProperty == null)) {
		return null;
	}
	const url = (src: string): string => workspace.media.url(row.path, src) ?? src;
	const box = cn(
		'bg-base-content/4 border-base-content/8 w-full shrink-0 border-b-[0.5px]',
		height
	);
	if (filesProperty != null) {
		const image = readList(row.properties[filesProperty.name]).find(isImageFile);
		return image != null ? (
			<img alt="" src={url(image)} className={cn(box, 'object-cover')} />
		) : (
			<div aria-hidden className={cn('w-full shrink-0', height)} />
		);
	}
	if (mode === 'cover' || (mode === AUTO && preview?.cover != null)) {
		const cover = preview?.cover ?? null;
		const style = cover == null ? null : coverStyle(cover);
		if (cover == null) {
			return <div aria-hidden className={box} />;
		}
		return style != null ? (
			<div aria-hidden className={box} style={style} />
		) : (
			<img alt="" src={url(cover)} className={cn(box, 'object-cover')} />
		);
	}
	if (preview?.image != null) {
		return <img alt="" src={url(preview.image)} className={cn(box, 'object-cover')} />;
	}
	// The page's first lines, as Notion's card shows text content, small and clipped
	const text = preview?.text ?? null;
	return (
		<div aria-hidden className={cn(box, 'overflow-hidden px-3 pt-2.5')}>
			{text != null ? (
				<p className="text-muted line-clamp-5 text-xs whitespace-pre-line">{text}</p>
			) : null}
		</div>
	);
};

/** The previews of these rows' cards, read in one call each time the rows change */
function useCardPreviews(paths: string[]): ReadonlyMap<string, CardPreview> {
	const workspace = useWorkspace();
	// Read again as the pages change, such as an image added to one
	const changes = useFeatureState(workspace.versions.$changes);
	const [previews, setPreviews] = React.useState<ReadonlyMap<string, CardPreview>>(() => new Map());
	const key = paths.join('\n');
	React.useEffect(() => {
		if (key === '') {
			return;
		}
		let isCurrent = true;
		void commands
			.cardPreviews(workspace.root, key.split('\n'))
			.then((list) => {
				if (isCurrent) {
					setPreviews(new Map(list.map((p) => [p.path, p])));
				}
			})
			.catch((error: unknown) => console.error(error));
		return () => {
			isCurrent = false;
		};
	}, [workspace, key, changes]);
	return previews;
}
