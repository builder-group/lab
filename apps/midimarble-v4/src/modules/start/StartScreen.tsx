import { useFeatureState } from 'feature-react/state';
import { FileMusic, FolderOpen, LayoutTemplate, Music, Plus } from 'lucide-react';
import React from 'react';
import { WindowHeader } from '@/components';
import { copyExampleFiles, exampleGroups, loadExample, type TExample } from './examples';
import { host, newProjectTitle } from '@/environment';
import { useFileDropped } from '@/hooks';
import type { StartCx } from './StartCx';

/** Welcome window modeled on Logic's Project Chooser and Figma's start: actions in a sidebar, recent projects and examples across the rest */
export const StartScreen: React.FC<TStartScreenProps> = (props) => {
	const { cx, extraActions } = props;
	const recent = useFeatureState(cx.$recent);
	// A song dropped here starts a project named after it, as Import Song… does
	const isDropping = useFileDropped((file) => void cx.newProjectFromFile(file));
	const [showAllRecent, setShowAllRecent] = React.useState(false);
	const mainRef = React.useRef<HTMLElement>(null);
	const galleryRef = React.useRef<HTMLDivElement>(null);
	const columns = useGalleryColumns(mainRef, galleryRef, exampleGroups.reduce((count, group) => count + group.examples.length, 0));

	// ⌘N and ⌘O work here as in the studio
	React.useEffect(() => {
		function onKeyDown(event: KeyboardEvent): void {
			if (!event.metaKey || event.shiftKey || event.ctrlKey || event.altKey) return;
			const key = event.key.toLowerCase();
			if (key === 'n') {
				event.preventDefault();
				void cx.newProject();
			} else if (key === 'o') {
				event.preventDefault();
				void cx.openProject();
			}
		}
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [cx]);

	async function openExample(example: TExample): Promise<void> {
		const [isExampleOk, exampleErr, loaded] = await loadExample(example);
		if (!isExampleOk) {
			void cx.notify(exampleErr.message, 'error');
			return;
		}
		// An example opens unsaved, like a macOS untitled document, so Recent does not fill with copies
		await cx.openTemporary(loaded.project, (packagePath) => copyExampleFiles(packagePath, loaded.files));
	}

	return (
		<div className="relative flex h-full">
			<WindowHeader floating />
			<section className="relative flex w-[280px] shrink-0 flex-col gap-6 bg-[var(--chrome)] px-4 pt-14 pb-10">
				<div className="flex flex-col gap-1.5 px-2">
					<img alt="" src="/app-icon.svg" className="h-14 w-14" draggable={false} />
					<h1 className="m-0 mt-1 text-[20px] font-semibold tracking-tight">MidiMarble</h1>
					<p className="m-0 text-[12px] text-[var(--text-secondary)]">Build a marble track that plays a song, then make the film</p>
				</div>
				<div className="flex flex-col gap-1">
					<StartAction
						icon={<Plus size={18} strokeWidth={1.7} />}
						title={newProjectTitle()}
						detail="Start with an empty wall"
						onClick={() => void cx.newProject()}
					/>
					<StartAction
						icon={<FileMusic size={18} strokeWidth={1.7} />}
						title="Import Song…"
						detail="Start from a MIDI file or a recording"
						onClick={() => void cx.newProjectFromSong()}
					/>
					{extraActions}
					<StartAction
						icon={<FolderOpen size={18} strokeWidth={1.7} />}
						title="Open Project…"
						detail="Continue a saved project"
						onClick={() => void cx.openProject()}
					/>
				</div>
				<p className="absolute bottom-3 left-6 m-0 text-[11px] text-[var(--text-tertiary)] tabular-nums select-text" data-testid="build-version">
					Version {__APP_VERSION__} · {__APP_COMMIT__}
				</p>
			</section>
			{/* The window's width goes to what's opened, like Logic's Project Chooser and Figma's file browser */}
			<main ref={mainRef} className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-[var(--content)] px-5 pt-12 pb-6" aria-label="Recent projects and examples">
				<div className="mm-section-title">Recent</div>
				{!recent.length ? (
					<p className="m-0 px-4 pt-1 pb-2 text-[12px] text-[var(--text-tertiary)]">No recent projects. Open an example below to see how a track is built.</p>
				) : (
					<div className="grid shrink-0 grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-x-2">
					{(showAllRecent ? recent : recent.slice(0, RECENT_LIMIT)).map((item) => (
						<button
							key={item.path}
							className="mm-row !mx-0 !h-11 min-w-0 shrink-0 text-left"
							onClick={() => void cx.openProject(item.path)}
							// The browser's stored path (/browser/…) means nothing to a user; the name does
							title={host.isDesktop() ? item.path : item.name}
							type="button"
						>
							<FileMusic size={20} strokeWidth={1.4} className="shrink-0 text-[var(--text-secondary)]" />
							<span className="flex min-w-0 flex-col leading-tight">
								<span className="truncate font-medium">{item.name}</span>
								<span className="truncate text-[11px] text-[var(--text-secondary)]">
									{[shortenPath(item.path), formatOpened(item.openedAt)].filter(Boolean).join(' · ')}
								</span>
							</span>
						</button>
					))}
					</div>
				)}
				{recent.length > RECENT_LIMIT ? (
					<button
						className="mm-row !mx-0 !h-7 w-fit shrink-0 text-left text-[12px] text-[var(--text-secondary)]"
						onClick={() => setShowAllRecent(!showAllRecent)}
						type="button"
					>
						{showAllRecent ? 'Show Less' : `Show All ${recent.length}`}
					</button>
				) : null}
				<div className="mm-section-title mt-4">Examples</div>
				{/* One gallery of stills like GarageBand's project templates, songs first, as large as the window lets every one show */}
				<div ref={galleryRef} className="grid shrink-0 gap-x-2 gap-y-3 pt-1" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, maxWidth: columns * (GALLERY_TILE.max + GALLERY_GAP.x) }}>
					{exampleGroups.flatMap((group) =>
						group.examples.map((example) => (
							<button
								key={example.id}
								className="group flex min-w-0 flex-col gap-1 rounded-lg p-1 text-left hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]"
								onClick={() => void openExample(example)}
								title={example.detail}
								type="button"
							>
								<ExampleThumbnail id={example.id} icon={group.hasSong ? <Music size={22} strokeWidth={1.4} /> : <LayoutTemplate size={22} strokeWidth={1.4} />} />
								<span className="truncate px-0.5 text-[12px] font-medium leading-tight">{example.title}</span>
							</button>
						))
					)}
				</div>
				{/* The rest of the height is where a song is dropped: quiet words, like an empty state, and a box only once a file is over the window */}
				<div className="mm-start-drop-room mt-5" aria-hidden>
					<div className="mm-start-drop" data-over={isDropping}>
						<FileMusic size={26} strokeWidth={1.3} />
						<span className="text-[13px] font-medium text-[var(--text-secondary)]">New from Song</span>
						<span className="text-[12px]">Drop a MIDI file or a recording here to start a project from it</span>
					</div>
				</div>
			</main>
		</div>
	);
};

// Enough recent projects to resume work while the examples stay in view
const RECENT_LIMIT = 6;

/** An example tile's width in CSS pixels: at least what reads, at most what its 160 px still stands without blurring much */
const GALLERY_TILE = { min: 132, max: 200 };
const GALLERY_GAP = { x: 8, y: 12 };
/** A tile's padding round its still, and its name below it */
const TILE_PAD = 8;
const TILE_EXTRA = 26;
/** The main area's bottom padding, which the gallery leaves */
const MAIN_BOTTOM = 24;

/**
 * How many columns the examples take: the fewest, so the largest tiles, with which every tile still shows in `height`
 * and the last row is full, as Logic's Project Chooser fills its window with no half-empty row; then the fewest with
 * which every tile shows; with too little room, as many as fit across at the smallest tile
 */
export function galleryColumns(count: number, width: number, height: number): number {
	const fits = (columns: number): boolean => {
		const tile = Math.min(GALLERY_TILE.max, (width - GALLERY_GAP.x * (columns - 1)) / columns);
		if (tile < GALLERY_TILE.min) return false;
		const rows = Math.ceil(count / columns);
		return rows * ((tile - TILE_PAD) * (16 / 9) + TILE_EXTRA) + (rows - 1) * GALLERY_GAP.y <= height;
	};
	const columns = Array.from({ length: count }, (_, index) => index + 1);
	return columns.find((item) => count % item === 0 && fits(item)) ?? columns.find(fits) ?? Math.max(1, Math.min(count, Math.floor((width + GALLERY_GAP.x) / (GALLERY_TILE.min + GALLERY_GAP.x))));
}

/** The gallery's columns for the room the window leaves it below Recent, kept as the window resizes */
function useGalleryColumns(mainRef: React.RefObject<HTMLElement | null>, galleryRef: React.RefObject<HTMLElement | null>, count: number): number {
	const [columns, setColumns] = React.useState(() => Math.min(count, 8));
	React.useLayoutEffect(() => {
		const main = mainRef.current;
		const gallery = galleryRef.current;
		if (main == null || gallery == null || typeof ResizeObserver === 'undefined') return undefined;
		const measure = (): void => {
			const height = main.clientHeight - (gallery.offsetTop - main.offsetTop) - MAIN_BOTTOM;
			setColumns(galleryColumns(count, gallery.parentElement?.clientWidth ?? gallery.clientWidth, height));
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(main);
		return () => observer.disconnect();
	}, [mainRef, galleryRef, count]);
	return columns;
}

interface TStartScreenProps {
	cx: StartCx;
	extraActions?: React.ReactNode;
}

/**
 * A still of the example's run rendered in Blender at the film's 9:16, like the template previews in Xcode and
 * GarageBand; the group icon stands in until it loads or when it is missing
 */
const ExampleThumbnail: React.FC<{ id: string; icon: React.ReactNode }> = (props) => {
	const { id, icon } = props;
	const [hasImage, setHasImage] = React.useState(true);
	return (
		<span
			className="flex aspect-[9/16] w-full items-center justify-center overflow-hidden rounded-md bg-[var(--hover)] text-[var(--text-secondary)] shadow-[inset_0_0_0_0.5px_var(--separator)]"
			aria-hidden
		>
			{hasImage ? (
				<img alt="" src={`/examples/${id}.jpg`} loading="lazy" draggable={false} onError={() => setHasImage(false)} className="h-full w-full object-cover" />
			) : (
				icon
			)}
		</span>
	);
};

const StartAction: React.FC<TStartActionProps> = (props) => {
	const { icon, title, detail, onClick } = props;
	return (
		<button className="mm-row !mx-0 !h-12 text-left" onClick={onClick} type="button">
			<span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--hover)] text-[var(--text-secondary)]">
				{icon}
			</span>
			<span className="flex flex-col leading-tight">
				<span className="font-medium">{title}</span>
				<span className="text-[11px] text-[var(--text-secondary)]">{detail}</span>
			</span>
		</button>
	);
};

interface TStartActionProps {
	icon: React.ReactNode;
	title: string;
	detail: string;
	onClick: () => void;
}

/** The folder of a project, home as ~; nothing in the browser, whose packages have no folder */
function shortenPath(path: string): string {
	if (!host.isDesktop()) return '';
	return path.replace(/^\/Users\/[^/]+/, '~').replace(/\/[^/]+$/, '');
}

/** Opened time like Finder's Date Last Opened column: time today, Yesterday, then a short date */
function formatOpened(openedAt: number): string {
	if (!openedAt) return '';
	const date = new Date(openedAt);
	const today = new Date();
	const days = Math.round((new Date(today.toDateString()).getTime() - new Date(date.toDateString()).getTime()) / 86_400_000);
	if (days === 0) return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	if (days === 1) return 'Yesterday';
	return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: days > 300 ? 'numeric' : undefined });
}
