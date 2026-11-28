import { FolderOpen, LoaderCircle } from 'lucide-react';
import React from 'react';
import { Button, cardVariants } from '@/components';
import { cn } from '@/lib';
import { SIDEBAR_WIDTH } from './ShellCx';

/**
 * The window while a workspace opens: the shell's outline and the folder's name, so it is never blank. When
 * opening takes long, such as git waiting for macOS to allow reading the folder, or fails, it says so plainly
 * with a way to choose another folder.
 */
export const Opening: React.FC<TOpeningProps> = (props) => {
	const { path, error, onChoose, onBack } = props;
	const [isSlow, setIsSlow] = React.useState(false);
	const name = path?.split('/').filter(Boolean).pop() ?? null;

	React.useEffect(() => {
		const timer = window.setTimeout(() => setIsSlow(true), SLOW_MS);
		return () => window.clearTimeout(timer);
	}, [path]);

	const isStuck = error != null || (isSlow && name != null);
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
							{name == null ? 'Opening…' : `Opening ${name}…`}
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

// Opening a big workspace takes a moment, longer than this something waits
const SLOW_MS = 8000;
