import React from 'react';
import {
	Avatar,
	Badge,
	Button,
	Card,
	CompassIcon,
	ContextMenu,
	ContextMenuContent,
	ContextMenuTrigger,
	EllipsisIcon,
	FileInputIcon,
	FileTextIcon,
	FolderOpenIcon,
	FolderXIcon,
	IconButton,
	Menu,
	MenuContent,
	MenuItem,
	MenuSeparator,
	MenuTrigger,
	PAGE_TITLE,
	PageFrame,
	PlusIcon,
	Table2Icon,
	Tile,
	tryOrTell,
	XIcon
} from '@/components';
import { commands, deviceRecord, isBoolean, type Icon, type PageCard } from '@/environment';
import { cn, relativeTime } from '@/lib';
import { recentPages } from '../../workspace';
import { homeRecents, previewPage, shortPath, type TGlimpseState } from './home-view';
import { useGlimpses } from './use-glimpses';

/**
 * Home, the place above workspaces, as Figma's file browser is above files: the pages visited last across them first,
 * since getting back to one is what Home is mostly for, then the workspaces this device remembers as cards with one of
 * their pages in small, starting one beside them, and the tour as a card to put away. Its top is clean, no title bar.
 * Everything shows from the workspaces' files and this device's records, so it is as fresh as the folders, and nothing
 * of it is written to a workspace. See docs/decisions/home.md.
 */
export const Home: React.FC<THomeProps> = (props) => {
	const { home, here } = props;
	const glimpses = useGlimpses(home.workspaces, here?.flush);
	const [isTourDismissed, setIsTourDismissed] = React.useState(() => TOUR_DISMISSED.read());
	const recents = homeRecents(recentPages(), home.workspaces, glimpses, RECENT_LIMIT);
	const isFirstStart = !home.workspaces.length;

	const open = (path: string): void => {
		if (here?.path === path) {
			here.onReturn();
		} else {
			home.onOpen(path);
		}
	};
	const openPage = (workspace: string, page: string): void => {
		if (here?.path === workspace) {
			here.onOpenPage(page);
		} else {
			home.onOpenPage(workspace, page);
		}
	};
	const tour = isTourDismissed ? null : (
		<Tile
			key="tour"
			variant="dashed"
			preview={<CompassIcon className="size-(--icon-xl)" />}
			title="Take the tour"
			meta={['Sample workspace']}
			onClick={home.onTour}
			actions={
				<IconButton
					label="Dismiss tour"
					size="regular"
					onClick={() => {
						TOUR_DISMISSED.write(true);
						setIsTourDismissed(true);
					}}
				>
					<XIcon />
				</IconButton>
			}
		/>
	);
	// The open workspace leads, the way back to its tabs
	const listed =
		here == null || !home.workspaces.includes(here.path)
			? home.workspaces
			: [here.path, ...home.workspaces.filter((path) => path !== here.path)];
	const workspaces = listed.map((path) => (
		<WorkspaceTile
			key={path}
			path={path}
			state={glimpses[path] ?? LOADING}
			isHere={here?.path === path}
			onOpen={() => open(path)}
			onRemove={() => home.onRemove(path)}
		/>
	));

	return (
		<Card variant="panel" className="min-w-0 flex-1">
			<div className="min-h-0 flex-1 overflow-y-auto">
				<PageFrame width="wide" className="pt-2">
					{recents.length > 0 ? (
						<HomeSection
							label="Recently visited"
							grid="grid-cols-[repeat(auto-fill,minmax(var(--w-card-sm),1fr))]"
						>
							{recents.map(({ workspace, card }) => (
								<PageTile
									key={`${workspace}\n${card.path}`}
									card={card}
									workspace={glimpseName(glimpses[workspace], workspace)}
									onOpen={() => openPage(workspace, card.path)}
								/>
							))}
						</HomeSection>
					) : null}
					<HomeSection
						label="Workspaces"
						grid="grid-cols-[repeat(auto-fill,minmax(var(--w-card),1fr))]"
						actions={
							<div role="group" aria-label="Start a workspace" className="flex flex-wrap gap-1">
								<Button variant="ghost" onClick={home.onNewWorkspace}>
									<PlusIcon />
									New workspace…
								</Button>
								<Button variant="ghost" onClick={home.onOpenFolder}>
									<FolderOpenIcon />
									Open folder…
								</Button>
								<Button variant="ghost" onClick={home.onImport}>
									<FileInputIcon />
									Import from Notion…
								</Button>
							</div>
						}
					>
						{/* The tour leads on a first start, when there is no workspace yet */}
						{isFirstStart ? [tour, ...workspaces] : [...workspaces, tour]}
					</HomeSection>
				</PageFrame>
			</div>
		</Card>
	);
};

interface THomeProps {
	home: THomeActions;
	/** The workspace open in the window, `null` while none is */
	here: THomeHere | null;
}

/** What Home starts, opens and forgets, from the app's flows */
export interface THomeActions {
	/** The workspaces this device remembers, newest first, the open one too */
	workspaces: string[];
	onOpen: (path: string) => void;
	/** Opens the workspace at `workspace` on its page `page` */
	onOpenPage: (workspace: string, page: string) => void;
	onNewWorkspace: () => void;
	onOpenFolder: () => void;
	onImport: () => void;
	/** Makes a new sample workspace, the tour of Kioku */
	onTour: () => void;
	/** Forgets a workspace on this device; its files stay as they are */
	onRemove: (path: string) => void;
}

/** The workspace open in the window, which Home goes back to rather than opens again */
export interface THomeHere {
	path: string;
	/** Writes the open pages' typing, so the workspace reads as it shows */
	flush: () => Promise<void>;
	onReturn: () => void;
	onOpenPage: (page: string) => void;
}

/** A section of Home, its label, with its actions at the end of its line, over a grid of cards */
const HomeSection: React.FC<{
	label: string;
	grid: string;
	actions?: React.ReactNode;
	children: React.ReactNode;
}> = (props) => {
	const { label, grid, actions, children } = props;
	return (
		<section aria-label={label} className="mt-10">
			<div className="flex min-h-(--h-row) flex-wrap items-center justify-between gap-2">
				<h2 className="text-subtle text-xs font-semibold">{label}</h2>
				{actions}
			</div>
			<div className={cn('mt-1 grid gap-3', grid)}>{children}</div>
		</section>
	);
};

/**
 * A workspace's card: one of its pages in small, its name, folder and last edit. A click opens it, or goes back to
 * it while it is open; ⋯ and right-click give Reveal in Finder and Remove from list, which forgets it here only.
 */
const WorkspaceTile: React.FC<TWorkspaceTileProps> = (props) => {
	const { path, state, isHere, onOpen, onRemove } = props;
	const name = glimpseName(state, path);
	const edited = state.status === 'ready' ? state.glimpse.edited : null;
	const items = (
		<>
			<MenuItem onClick={onOpen}>Open</MenuItem>
			<MenuItem
				onClick={() =>
					void tryOrTell("Couldn't show the folder in Finder", () => commands.revealWorkspace(path))
				}
			>
				Reveal in Finder
			</MenuItem>
			<MenuSeparator />
			{/* The open workspace would be remembered again at once */}
			<MenuItem disabled={isHere} onClick={onRemove}>
				Remove from list
			</MenuItem>
		</>
	);
	return (
		<ContextMenu>
			{/* Rounded as the card, so the ring that marks it while its menu is open follows its corners */}
			<ContextMenuTrigger render={<div className="min-w-0 rounded-(--radius-card)" />}>
				<Tile
					aria-label={name}
					aria-current={isHere ? 'page' : undefined}
					preview={<WorkspacePreview state={state} name={name} />}
					leading={<Avatar name={name} size="xs" />}
					title={name}
					badge={
						isHere ? (
							<Badge size="xs" className="ml-auto">
								Open
							</Badge>
						) : null
					}
					meta={[
						shortPath(path),
						state.status === 'gone'
							? 'Folder not found'
							: edited != null
								? `Edited ${relativeTime(edited)}`
								: ''
					].filter(Boolean)}
					onClick={onOpen}
					actions={
						<Menu>
							<MenuTrigger
								render={<IconButton label="Workspace actions" size="regular" variant="solid" />}
							>
								<EllipsisIcon />
							</MenuTrigger>
							<MenuContent align="end" className="w-(--w-menu-sm)">
								{items}
							</MenuContent>
						</Menu>
					}
				/>
			</ContextMenuTrigger>
			<ContextMenuContent className="w-(--w-menu-sm)">{items}</ContextMenuContent>
		</ContextMenu>
	);
};

interface TWorkspaceTileProps {
	path: string;
	state: TGlimpseState;
	isHere: boolean;
	onOpen: () => void;
	onRemove: () => void;
}

/**
 * A workspace in small: the page visited last there, else the one edited last, as a page of paper on the window's
 * background, its icon, title and first lines at half their size; the workspace's mark without a page
 */
const WorkspacePreview: React.FC<{ state: TGlimpseState; name: string }> = (props) => {
	const { state, name } = props;
	if (state.status === 'loading') {
		return null;
	}
	if (state.status === 'gone') {
		return (
			<span className="text-faint flex flex-1 items-center justify-center">
				<FolderXIcon className="size-(--icon-xl)" />
			</span>
		);
	}
	const page = previewPage(state.glimpse);
	if (page == null) {
		return (
			<span className="flex flex-1 items-center justify-center">
				<Avatar name={name} size="lg" />
			</span>
		);
	}
	return (
		<span className="bg-base-200 shadow-card absolute inset-x-4 top-4 bottom-0 overflow-hidden rounded-t-(--radius-card)">
			<span className="flex w-[200%] origin-top-left scale-50 flex-col items-start px-12 pt-10">
				{page.icon != null ? <CardIcon card={page} className="mb-2 size-(--icon-header)" /> : null}
				<span className={cn(PAGE_TITLE, 'line-clamp-2')}>{page.title || 'Untitled'}</span>
				<span className="text-base-content/80 mt-3 line-clamp-6 w-full text-(length:--content-body) leading-(--content-line) whitespace-pre-line">
					{page.lines.join('\n')}
				</span>
			</span>
		</span>
	);
};

/** A page's card in Recent: its icon over a short band, title, where it is and when it was edited */
const PageTile: React.FC<{ card: PageCard; workspace: string; onOpen: () => void }> = (props) => {
	const { card, workspace, onOpen } = props;
	const title = card.title || 'Untitled';
	return (
		<Tile
			size="sm"
			aria-label={title}
			preview={<CardIcon card={card} className="absolute bottom-2 left-3 size-(--icon-xl)" />}
			title={title}
			meta={[
				[workspace, ...card.crumbs].join(' / '),
				card.edited != null ? `Edited ${relativeTime(card.edited)}` : ''
			].filter(Boolean)}
			onClick={onOpen}
		/>
	);
};

/**
 * A card's page or database icon: its emoji, else the page or table glyph. An image icon shows the glyph too, since
 * only an open workspace's files are served to the window.
 */
const CardIcon: React.FC<{ card: PageCard; className?: string }> = (props) => {
	const { card, className } = props;
	const emoji = emojiOf(card.icon);
	if (emoji != null) {
		return (
			<span aria-hidden className={cn('icon-glyph', className)}>
				<span>{emoji}</span>
			</span>
		);
	}
	const Glyph = card.isDatabase ? Table2Icon : FileTextIcon;
	return (
		<span aria-hidden className={cn('icon-glyph text-faint', className)}>
			<Glyph className="size-full [--icon-stroke:var(--icon-stroke-large)]" />
		</span>
	);
};

function emojiOf(icon: Icon | null): string | null {
	return icon != null && !icon.isFile ? icon.value : null;
}

/** A workspace's name: as its glimpse read it, else its folder's */
function glimpseName(state: TGlimpseState | undefined, path: string): string {
	return state?.status === 'ready'
		? state.glimpse.name
		: (path.split('/').findLast(Boolean) ?? path);
}

const LOADING: TGlimpseState = { status: 'loading' };

// Pages in Recent at most, two rows of a wide window
const RECENT_LIMIT = 12;

/** Whether the tour's card was put away on this device */
const TOUR_DISMISSED = deviceRecord({
	name: 'home-tour-dismissed',
	version: 1,
	is: isBoolean,
	fallback: false
});
