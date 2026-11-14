import { useFeatureState } from 'feature-react/state';
import { FileMusic, FolderOpen, LayoutTemplate, Plus } from 'lucide-react';
import React from 'react';
import { WindowHeader } from '@/components';
import { copyExampleFiles, examples, loadExample, type TExample } from './examples';
import { host, newProjectTitle } from '@/environment';
import { useFileDropped } from '@/hooks';
import type { StartCx } from './StartCx';

/** Welcome window modeled on Logic's Project Chooser and Figma's start: actions in a sidebar, then recent projects and examples as rows */
export const StartScreen: React.FC<TStartScreenProps> = (props) => {
	const { cx, extraActions } = props;
	const recent = useFeatureState(cx.$recent);
	// A song dropped here starts a project named after it, as Import Song… does
	const isDropping = useFileDropped((file) => void cx.newProjectFromFile(file));
	const [showAllRecent, setShowAllRecent] = React.useState(false);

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
			<main className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-[var(--content)] px-5 pt-12 pb-6" aria-label="Recent projects and examples">
				<div className="mm-section-title">Recent</div>
				{!recent.length ? (
					<p className="m-0 px-4 pt-1 pb-2 text-[12px] text-[var(--text-tertiary)]">No recent projects. Open an example below to see how a track is built.</p>
				) : (
					<div className="grid shrink-0 grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-x-2">
					{(showAllRecent ? recent : recent.slice(0, RECENT_LIMIT)).map((item) => (
						<StartRow
							key={item.path}
							icon={<FileMusic size={20} strokeWidth={1.4} className="shrink-0 text-[var(--text-secondary)]" />}
							title={item.name}
							detail={[shortenPath(item.path), formatOpened(item.openedAt)].filter(Boolean).join(' · ')}
							// The browser's stored path (/browser/…) means nothing to a user; the name does
							help={host.isDesktop() ? item.path : item.name}
							onClick={() => void cx.openProject(item.path)}
						/>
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
				{/* The same rows as Recent, each with a small still of its run, so the examples stay in reach without taking the window */}
				<div className="grid shrink-0 grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-x-2">
					{examples.map((example) => (
						<StartRow key={example.id} icon={<ExampleThumbnail id={example.id} />} title={example.title} detail={example.detail} help={example.detail} onClick={() => void openExample(example)} />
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

// Enough recent projects to resume work, with the examples below
const RECENT_LIMIT = 6;

interface TStartScreenProps {
	cx: StartCx;
	extraActions?: React.ReactNode;
}

/** A small still of the example's run rendered in Blender, at the film's 9:16; an icon stands in when it is missing */
const ExampleThumbnail: React.FC<{ id: string }> = ({ id }) => {
	const [hasImage, setHasImage] = React.useState(true);
	return (
		<span className="flex h-8 w-[18px] shrink-0 items-center justify-center overflow-hidden rounded-[3px] bg-[var(--hover)] text-[var(--text-secondary)] shadow-[inset_0_0_0_0.5px_var(--separator)]" aria-hidden>
			{hasImage ? <img alt="" src={`/examples/${id}.jpg`} loading="lazy" draggable={false} onError={() => setHasImage(false)} className="h-full w-full object-cover" /> : <LayoutTemplate size={14} strokeWidth={1.4} />}
		</span>
	);
};

/** A recent project or an example: its icon, name and one quiet line, as Finder lists files */
const StartRow: React.FC<{ icon: React.ReactNode; title: string; detail: string; help: string; onClick: () => void }> = (props) => {
	const { icon, title, detail, help, onClick } = props;
	return (
		<button className="mm-row !mx-0 !h-11 min-w-0 shrink-0 text-left" onClick={onClick} title={help} type="button">
			{icon}
			<span className="flex min-w-0 flex-col leading-tight">
				<span className="truncate font-medium">{title}</span>
				<span className="truncate text-[11px] text-[var(--text-secondary)]">{detail}</span>
			</span>
		</button>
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
