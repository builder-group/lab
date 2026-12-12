import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, PlusIcon } from '@/components';
import { commands, type CardPreview, type CardSize, type Row, type RowGroup } from '@/environment';
import { useWhileShown } from '@/hooks';
import { cn } from '@/lib';
import { coverStyle, useWorkspace, type TOpenPress, type TTypedTitle } from '../../../workspace';
import type { TProperty } from '../../database';
import { isImageFile } from '../../properties/FilesField';
import { readList } from '../../properties/format';
import { useIsViewReadOnly } from '../../read-only';
import { GroupHeader, groupKey } from '../../rows/GroupHeader';
import { SELECTED_CARD, useCardPick } from '../../rows/row-selection';
import type { TRowSection } from '../../use-database';
import { CardTitle } from '../parts/CardTitle';
import { CardTools } from '../parts/CardTools';
import { RowName } from '../parts/RowName';
import { RowProperties } from '../parts/RowProperties';
import { CardContentContext, type TCardContentRender } from './card-content';

/**
 * Rows as cards with a preview, the title and the shown properties, like Notion's gallery. The preview is the view's
 * Card preview: the page's content, its first image or else its start drawn as the page draws it, the page's cover, the
 * first image of a files property, or none; without one, the cover where a row has one and its content where not. As in
 * Notion, every card has the preview's band unless it is None, empty where a row has nothing to show, so the titles of
 * a row line up. Card size sets how wide the cards are at least and how tall their preview; where less room is left,
 * such as in a narrow column, one card takes the width there is, never wider. Each section ends in a "New page" card.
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
		onRename,
		onRowMenu,
		onAddRow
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
									<GalleryCard
										key={workspace.paths.pageKey(row.path)}
										folder={folder}
										row={row}
										// The group already says it
										columns={columns.filter((p) => p !== groupProperty)}
										picture={
											<CardPicture
												row={row}
												mode={preview}
												filesProperty={filesProperty}
												preview={previews.get(row.path)}
												height={size.height}
											/>
										}
										onOpen={onOpenRow}
										onSetValue={onSetValue}
										onRename={onRename}
										onMenu={(x, y, owner) => onRowMenu([row.path], x, y, owner)}
									/>
								))}
								<NewPageCard onAdd={() => onAddRow(section.group)} />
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
	onOpenRow: (path: string, press?: TOpenPress) => void;
	onSetValue: (row: Row, name: string, value: unknown) => void;
	onRename: (row: Row, title: TTypedTitle) => void;
	/** Opens a row's menu at a point, see `TLayoutProps.onRowMenu` */
	onRowMenu: (paths: string[], x: number, y: number, owner: Element) => void;
	/** Adds a row in a section's group, from its "New page" card, see `TLayoutProps.onAddRow` */
	onAddRow: (group: RowGroup | null) => void;
}

/** A row as a card, which a click or Enter opens, with Notion's pencil and ⋯ in its corner on hover */
const GalleryCard: React.FC<TGalleryCardProps> = (props) => {
	const { folder, row, columns, picture, onOpen, onSetValue, onRename, onMenu } = props;
	const workspace = useWorkspace();
	const [isRenaming, setIsRenaming] = React.useState(false);
	const pick = useCardPick(row.path);
	return (
		<div
			data-row-path={row.path}
			data-selected={pick.isSelected ? '' : undefined}
			// Not a button: url properties inside have their own open button
			role="link"
			tabIndex={0}
			aria-label={workspace.tree.pageTitle(row.path)}
			// The page is read as the button goes down, so it shows as the click opens it
			onPointerDown={() => isRenaming || workspace.readAhead(row.path)}
			onClick={(e) => isRenaming || pick.onPick(e) || onOpen(row.path, e)}
			onAuxClick={(e) => isRenaming || e.button !== 1 || onOpen(row.path, e)}
			onKeyDown={(e) => {
				if (e.key === 'Enter' && !isRenaming) {
					onOpen(row.path);
				}
			}}
			className={cn(
				'group/card bg-base-100 shadow-card hover:bg-surface-hover relative flex min-h-20 flex-col items-stretch overflow-hidden rounded-(--radius-card) border-[0.5px] border-(--card-edge) text-left transition-colors duration-100',
				pick.isSelected && SELECTED_CARD
			)}
		>
			{picture}
			{/* The title and properties spaced as a board's card, as Notion's are */}
			<div className="flex flex-col items-start gap-2.5 px-2.5 py-2">
				<CardTitle
					row={row}
					lines={2}
					isRenaming={isRenaming}
					onRename={onRename}
					onRenamed={() => setIsRenaming(false)}
				>
					<RowName path={row.path} />
				</CardTitle>
				<RowProperties
					folder={folder}
					row={row}
					columns={columns}
					isStacked
					onSetValue={onSetValue}
				/>
			</div>
			{isRenaming ? null : (
				<CardTools place="corner" onRename={() => setIsRenaming(true)} onMenu={onMenu} />
			)}
		</div>
	);
};

interface TGalleryCardProps {
	folder: string;
	row: Row;
	columns: TProperty[];
	/** The card's preview, see `CardPicture` */
	picture: React.ReactNode;
	onOpen: (path: string, press?: TOpenPress) => void;
	onSetValue: (row: Row, name: string, value: unknown) => void;
	onRename: (row: Row, title: TTypedTitle) => void;
	onMenu: (x: number, y: number, owner: Element) => void;
}

/** Notion's "New page" card at the end of a gallery, which opens the new page */
const NewPageCard: React.FC<{ onAdd: () => void }> = (props) => {
	const { onAdd } = props;
	if (useIsViewReadOnly()) {
		return null;
	}
	return (
		<Button
			variant="bare"
			size="auto"
			onClick={onAdd}
			// As wide as its cell of the grid, as the cards beside it
			className="text-subtle hover:bg-fill-hover hover:text-muted border-separator flex min-h-20 w-auto gap-1.5 rounded-(--radius-card) text-sm"
		>
			<PlusIcon className="size-icon-sm" />
			New page
		</Button>
	);
};

const AUTO = '';
const PAGE_PREVIEWS = new Set([AUTO, 'cover', 'content', 'none']);

const SIZES: Record<CardSize, { grid: string; height: string }> = {
	small: {
		grid: 'grid-cols-[repeat(auto-fill,minmax(min(var(--w-card-sm),100%),1fr))]',
		height: 'h-(--h-card-preview-sm)'
	},
	medium: {
		grid: 'grid-cols-[repeat(auto-fill,minmax(min(var(--w-card),100%),1fr))]',
		height: 'h-(--h-card-preview)'
	},
	large: {
		grid: 'grid-cols-[repeat(auto-fill,minmax(min(var(--w-card-lg),100%),1fr))]',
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
	const render = React.use(CardContentContext);
	if (mode === 'none' || (!PAGE_PREVIEWS.has(mode) && filesProperty == null)) {
		return null;
	}
	const url = (src: string): string => workspace.media.url(row.path, src) ?? src;
	const box = cn('bg-fill-subtle border-separator w-full shrink-0 border-b-[0.5px]', height);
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
	// The page's start, as Notion's card shows its content: drawn as the page draws it where the app gives a renderer
	const text = preview?.text ?? null;
	// On the card's own ground, as a page is on the page's, with the band's line under it
	const content = cn(box, 'bg-transparent');
	if (text != null && render != null) {
		return <CardContent path={row.path} render={render} className={content} />;
	}
	return (
		<div aria-hidden className={cn(content, 'overflow-hidden px-3 pt-2.5')}>
			{text != null ? (
				<p className="text-muted line-clamp-5 text-xs whitespace-pre-line">{text}</p>
			) : null}
		</div>
	);
};

/**
 * A card's preview of its page's start through the page's renderer, a little smaller than the page and clipped by the
 * band, as Notion's card shows a page in small. It reads and draws only while the card is near the view, so a long
 * gallery draws only what shows; nothing in it takes the pointer, the keys or focus from the card, and a gallery in
 * a page it shows draws its own cards' previews as text, so a page that holds its own database never draws itself
 * again and again.
 */
const CardContent: React.FC<{ path: string; render: TCardContentRender; className: string }> = (
	props
) => {
	const { path, render, className } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const isNear = useIsNearView(ref);
	const start = usePageStart(path, isNear);
	return (
		<div ref={ref} aria-hidden inert className={cn(className, 'overflow-hidden')}>
			{isNear && start != null && start.body.trim() !== '' ? (
				// Faded where the band cuts it, as ⌘K's preview of a page is
				<div className="pointer-events-none h-full overflow-hidden mask-b-from-80% select-none">
					<div className="w-[calc(100%/0.6)] origin-top-left scale-60 px-5 pt-4">
						<CardContentContext value={null}>
							{render(path, start.body, { isHeadingTitle: start.isHeadingTitle })}
						</CardContentContext>
					</div>
				</div>
			) : null}
		</div>
	);
};

/** Whether `ref`'s element is in its scroll view or within a view's height of it, while its pane shows */
function useIsNearView(ref: React.RefObject<HTMLElement | null>): boolean {
	const [isNear, setIsNear] = React.useState(false);
	useWhileShown(() => {
		const element = ref.current;
		if (element == null) {
			return undefined;
		}
		const observer = new IntersectionObserver(
			(entries) => setIsNear(entries.some((entry) => entry.isIntersecting)),
			{ root: element.closest('[data-page-scroll]'), rootMargin: '100% 0px' }
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [ref]);
	return isNear;
}

/**
 * The start of the page at `path`'s body, read once the card is first near the view and again as pages change, as
 * much as fills a card's largest preview: whole blocks up to about `START_CHARS`, with whether its leading heading
 * is the page's title
 */
function usePageStart(path: string, isWanted: boolean): TPageStart | null {
	const workspace = useWorkspace();
	const changes = useFeatureState(workspace.versions.$changes);
	const [hasBeenWanted, setHasBeenWanted] = React.useState(isWanted);
	const [start, setStart] = React.useState<TPageStart | null>(null);
	if (isWanted && !hasBeenWanted) {
		setHasBeenWanted(true);
	}
	React.useEffect(() => {
		if (!hasBeenWanted) {
			return;
		}
		let isCurrent = true;
		workspace
			.read(path)
			.then((text) => commands.readPageFile(text))
			.then(
				(file) =>
					isCurrent &&
					setStart({ body: pageStart(file.body), isHeadingTitle: file.isHeadingTitle }),
				() => isCurrent && setStart(NO_START)
			);
		return () => {
			isCurrent = false;
		};
	}, [workspace, path, hasBeenWanted, changes]);
	return start;
}

interface TPageStart {
	body: string;
	isHeadingTitle: boolean;
}

const NO_START: TPageStart = { body: '', isHeadingTitle: false };

/** A body's first blocks, ending on a blank line past `START_CHARS`, so a long page never draws whole for a card */
function pageStart(body: string): string {
	if (body.length <= START_CHARS) {
		return body;
	}
	const cut = body.indexOf('\n\n', START_CHARS);
	return cut < 0 ? body : body.slice(0, cut);
}

// About what a large card's preview shows at its scale
const START_CHARS = 800;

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
