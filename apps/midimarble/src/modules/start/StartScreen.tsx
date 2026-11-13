import { useFeatureState } from 'feature-react/state';
import { FileMusic, FolderOpen, LayoutTemplate, Plus } from 'lucide-react';
import React from 'react';
import { WindowHeader } from '@/components';
import { copyExampleFiles, examples, loadExample, type TExample } from './examples';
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
	const layout = useGalleryLayout(mainRef, galleryRef, examples.length);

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
						help="Or drop one on this window"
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
				{/* One gallery of stills like GarageBand's project templates, in full rows as large as the window lets them */}
				<div ref={galleryRef} className="grid shrink-0 gap-x-2 gap-y-3 pt-1" style={{ gridTemplateColumns: layout.tileWidth != null ? `repeat(${layout.columns}, ${layout.tileWidth}px)` : `repeat(${layout.columns}, minmax(0, 1fr))` }}>
					{examples.map((example) => (
						<button
							key={example.id}
							className="group flex min-w-0 flex-col gap-1 rounded-lg p-1 text-left hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]"
							onClick={() => void openExample(example)}
							title={example.detail}
							type="button"
						>
							<ExampleThumbnail id={example.id} height={layout.stillHeight} />
							<span className="truncate px-0.5 text-[12px] font-medium leading-tight">{example.title}</span>
						</button>
					))}
				</div>
			</main>
			{/* A song dropped anywhere on the window starts a project, as on a macOS document window: no words at rest, a box while a file is over it */}
			{isDropping ? (
				<div className="mm-start-drop" aria-hidden>
					<FileMusic size={26} strokeWidth={1.3} />
					<span className="text-[13px] font-medium">New from Song</span>
				</div>
			) : null}
		</div>
	);
};

// Enough recent projects to resume work while the examples stay in view
const RECENT_LIMIT = 6;

/** An example tile's least width in CSS pixels, what still reads */
const GALLERY_TILE_MIN = 132;
const GALLERY_GAP = { x: 8, y: 12 };
/** A tile's padding round its still, and its name below it */
const TILE_PAD = 8;
const TILE_EXTRA = 26;
/** The main area's bottom padding, which the gallery leaves */
const MAIN_BOTTOM = 24;
/** A still is the film's 9:16 at most and square at least, cropped from the middle as the window's shape asks */
const STILL_ASPECT = { tallest: 16 / 9, squarest: 1 };

export interface TGalleryLayout {
	columns: number;
	/** The still's height in CSS pixels, or null for the film's 9:16 at the tile's width */
	stillHeight: number | null;
	/** A tile's width in CSS pixels when full rows would be too tall to show; absent, the tiles share the width */
	tileWidth?: number;
}

/**
 * How the examples fill the room below Recent, as Logic's Project Chooser fills its window: full rows across the whole
 * width, as large as the height lets every row show, a still cropped from 9:16 toward square to fill both; of the
 * column counts that leave no half-empty row, the one with the largest tiles. When even square stills across the width
 * are too tall, full rows of squares as large as the height lets them, narrower than the width. With too little room
 * for those, as many as fit across at the smallest tile at 9:16
 */
export function galleryLayout(count: number, width: number, height: number): TGalleryLayout {
	let best: (TGalleryLayout & { area: number }) | null = null;
	let bestSquare: { columns: number; side: number } | null = null;
	for (let columns = 1; columns <= count; columns++) {
		if (count % columns !== 0) continue;
		const tile = (width - GALLERY_GAP.x * (columns - 1)) / columns;
		if (tile < GALLERY_TILE_MIN) continue;
		const rows = count / columns;
		const still = tile - TILE_PAD;
		const room = (height - (rows - 1) * GALLERY_GAP.y) / rows - TILE_EXTRA;
		const stillHeight = Math.min(still * STILL_ASPECT.tallest, room);
		if (stillHeight < still * STILL_ASPECT.squarest) {
			const side = room / STILL_ASPECT.squarest;
			if (side + TILE_PAD >= GALLERY_TILE_MIN && (bestSquare == null || side > bestSquare.side)) bestSquare = { columns, side };
			continue;
		}
		const area = still * stillHeight;
		if (best == null || area > best.area) best = { columns, stillHeight: Math.floor(stillHeight), area };
	}
	if (best != null) return { columns: best.columns, stillHeight: best.stillHeight };
	if (bestSquare != null) return { columns: bestSquare.columns, stillHeight: Math.floor(bestSquare.side * STILL_ASPECT.squarest), tileWidth: Math.floor(bestSquare.side + TILE_PAD) };
	return { columns: Math.max(1, Math.min(count, Math.floor((width + GALLERY_GAP.x) / (GALLERY_TILE_MIN + GALLERY_GAP.x)))), stillHeight: null };
}

/** The gallery's layout for the room the window leaves it below Recent, kept as the window resizes */
function useGalleryLayout(mainRef: React.RefObject<HTMLElement | null>, galleryRef: React.RefObject<HTMLElement | null>, count: number): TGalleryLayout {
	const [layout, setLayout] = React.useState<TGalleryLayout>(() => ({ columns: Math.min(count, 4), stillHeight: null }));
	React.useLayoutEffect(() => {
		const main = mainRef.current;
		const gallery = galleryRef.current;
		if (main == null || gallery == null || typeof ResizeObserver === 'undefined') return undefined;
		const measure = (): void => {
			const height = main.clientHeight - (gallery.offsetTop - main.offsetTop) - MAIN_BOTTOM;
			// The gallery's own width: the main area's less its padding
			const next = galleryLayout(count, gallery.clientWidth, height);
			setLayout((last) => (last.columns === next.columns && last.stillHeight === next.stillHeight && last.tileWidth === next.tileWidth ? last : next));
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(main);
		return () => observer.disconnect();
	}, [mainRef, galleryRef, count]);
	return layout;
}

interface TStartScreenProps {
	cx: StartCx;
	extraActions?: React.ReactNode;
}

/**
 * A still of the example's run rendered in Blender at the film's 9:16, like the template previews in Xcode and
 * GarageBand; an icon stands in until it loads or when it is missing
 */
const ExampleThumbnail: React.FC<{ id: string; height: number | null }> = (props) => {
	const { id, height } = props;
	const [hasImage, setHasImage] = React.useState(true);
	return (
		<span
			className={`flex w-full items-center justify-center overflow-hidden rounded-md bg-[var(--hover)] text-[var(--text-secondary)] shadow-[inset_0_0_0_0.5px_var(--separator)] ${height == null ? 'aspect-[9/16]' : ''}`}
			style={height != null ? { height } : undefined}
			aria-hidden
		>
			{hasImage ? (
				<img alt="" src={`/examples/${id}.jpg`} loading="lazy" draggable={false} onError={() => setHasImage(false)} className="h-full w-full object-cover" />
			) : (
				<LayoutTemplate size={22} strokeWidth={1.4} />
			)}
		</span>
	);
};

const StartAction: React.FC<TStartActionProps> = (props) => {
	const { icon, title, detail, help, onClick } = props;
	return (
		<button className="mm-row !mx-0 !h-12 text-left" onClick={onClick} title={help} type="button">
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
	/** The native tooltip, for what the detail has no room for */
	help?: string;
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
