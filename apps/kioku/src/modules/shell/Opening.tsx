import { FolderOpen, LoaderCircle } from 'lucide-react';
import React from 'react';
import { Button, cardVariants } from '@/components';
import { onIndexProgress, type IndexProgress } from '@/environment';
import { cn } from '@/lib';
import { SIDEBAR_WIDTH } from './ShellCx';

/**
 * The window while a workspace opens: the shell's outline and the folder's name, so it is never blank. A big
 * workspace's first open reads every page into the index, and says how far it got. When nothing moves for a
 * while, such as git waiting for macOS to allow reading the folder, or opening fails, it says so plainly with a
 * way to choose another folder.
 */
export const Opening: React.FC<TOpeningProps> = (props) => {
	const { path, error, onChoose, onBack } = props;
	// Only one workspace opens at a time, so the index's progress is this one's
	const [reading, setReading] = React.useState<IndexProgress | null>(null);
	// The step that waited too long; waiting starts again with each step the index makes, so a long read never
	// reads as stuck
	const step = `${path ?? ''}:${reading?.done ?? -1}`;
	const [slowStep, setSlowStep] = React.useState<string | null>(null);
	const name = path?.split('/').filter(Boolean).pop() ?? null;

	React.useEffect(() => onIndexProgress(setReading), []);

	React.useEffect(() => {
		const timer = window.setTimeout(() => setSlowStep(step), SLOW_MS);
		return () => window.clearTimeout(timer);
	}, [step]);

	const isStuck = error != null || (slowStep === step && name != null);
	const isReading = reading != null && reading.done < reading.total;
	return (
		<div className="flex h-full">
			<div data-tauri-drag-region className="shrink-0" style={{ width: SIDEBAR_WIDTH.initial }} />
			<main className="flex min-w-0 flex-1 py-2 pr-2">
				<div
					data-tauri-drag-region
					className={cn(
						cardVariants({ variant: 'panel' }),
						'min-w-0 flex-1 items-center justify-center p-8'
					)}
				>
					{!isStuck ? (
						// Shown after a moment, so a quick open doesn't flash
						<p
							role="status"
							className="text-muted-foreground-2 animate-delayed-in flex items-center gap-2 text-sm"
						>
							<LoaderCircle
								aria-hidden
								className="text-icon-muted size-3.5 shrink-0 animate-spin"
							/>
							{isReading
								? `Reading ${COUNT.format(reading.total)} pages… ${COUNT.format(reading.done)} done`
								: name == null
									? 'Opening…'
									: `Opening ${name}…`}
						</p>
					) : (
						<div role="alert" className="flex max-w-sm flex-col items-start gap-1">
							<p className="text-foreground text-sm font-medium">
								{error == null
									? `Opening “${name}” is taking long`
									: name == null
										? 'Couldn’t open the workspace'
										: `Couldn’t open “${name}”`}
							</p>
							<p className="text-muted-foreground-1 text-sm">
								{error ??
									'Git may be waiting for permission to read this folder, or another app is using it.'}
							</p>
							<div className="mt-3 flex gap-1">
								<Button variant="solid" intent="accent" size="base" onClick={onChoose}>
									<FolderOpen />
									Choose another folder
								</Button>
								<Button variant="ghost" size="base" onClick={onBack}>
									Back
								</Button>
							</div>
						</div>
					)}
				</div>
			</main>
		</div>
	);
};

interface TOpeningProps {
	/** The folder being opened, `null` while the app still looks up which one */
	path: string | null;
	error: string | null;
	onChoose: () => void;
	/** Stops waiting and shows the welcome screen with recent workspaces */
	onBack: () => void;
}

// Opening a big workspace takes a moment; this long without a step forward, something waits
const SLOW_MS = 8000;

const COUNT = new Intl.NumberFormat('en');
