import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	CircleDashedIcon,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	IconButton,
	StarIcon,
	tryOrTell,
	XIcon
} from '@/components';
import { pageTitle, useWorkspace } from '../workspace';
import { SETUP_LABELS, type TSetupStep } from './setup-steps';
import type { ShellCx } from './ShellCx';

/**
 * Capy's "Finish setting up" card above the sidebar's bottom bar, with Kioku's steps in Notion's words. It lists the
 * open steps only, while its bar and count cover all of them; its button runs the first open step and each row opens
 * its own. It goes once every step is done, and × puts it away until the workspace menu's "Finish setting up".
 */
export const SetupCard: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const { setup } = shell;
	const state = useFeatureState(setup.$state);
	const isDismissed = useFeatureState(setup.$isDismissed);
	const [isStarring, setIsStarring] = React.useState(false);
	if (!setup.isShown(state, isDismissed)) {
		return null;
	}
	const total = state.steps.length;
	const first = state.open[0];
	const run = (step: TSetupStep): void => {
		switch (step) {
			case 'import':
				shell.$isImportOpen.set(true);
				return;
			case 'backup':
				shell.openSettings('sync');
				return;
			case 'agent':
				shell.$isConnectOpen.set(true);
				return;
			case 'favorites':
				setIsStarring(true);
				return;
		}
	};

	return (
		<div className="shrink-0 px-2 pb-2">
			<section
				aria-label="Finish setting up"
				className="bg-card shadow-card rounded-(--radius-card) border-[0.5px] border-(--card-hairline) px-2.5 pt-2 pb-2.5"
			>
				<div className="flex items-center gap-2">
					<h2 className="text-foreground min-w-0 flex-1 truncate text-sm font-medium">
						Finish setting up
					</h2>
					<IconButton
						label="Dismiss setup"
						size="xs"
						onClick={() => setup.dismiss()}
						className="-mr-1"
					>
						<XIcon />
					</IconButton>
				</div>
				<div className="mt-1.5 flex min-w-0 items-center gap-2">
					<span
						role="progressbar"
						aria-label="Steps done"
						aria-valuemin={0}
						aria-valuemax={total}
						aria-valuenow={state.done}
						className="bg-border-2 flex h-1 flex-1 overflow-hidden rounded-full"
					>
						<span
							className="bg-primary duration-base h-full rounded-full transition-[width]"
							style={{ width: `${(state.done / total) * 100}%` }}
						/>
					</span>
					<span className="text-muted-foreground-2 text-2xs shrink-0 tabular-nums">
						{state.done} of {total}
					</span>
				</div>
				<ul className="-mx-1 mt-1.5 flex flex-col">
					{state.open.slice(0, MAX_ROWS).map((step) => (
						<li key={step}>
							<button
								type="button"
								onClick={() => run(step)}
								className="hover:bg-secondary focus-visible:outline-ring-inset flex h-6 w-full min-w-0 cursor-pointer items-center gap-2 rounded px-1 text-left text-xs transition-colors duration-100 outline-none select-none"
							>
								<CircleDashedIcon
									aria-label="To do"
									className="text-muted-foreground-2 size-(--icon-sm) shrink-0"
								/>
								<span className="text-foreground label-fade flex-1 font-medium">
									{SETUP_LABELS[step]}
								</span>
							</button>
						</li>
					))}
				</ul>
				{first != null ? (
					<Button size="sm" onClick={() => run(first)} className="mt-2 w-full">
						{SETUP_LABELS[first]}
					</Button>
				) : null}
			</section>
			<StarDialog isOpen={isStarring} onOpenChange={setIsStarring} />
		</div>
	);
};

// Capy lists at most four open steps
const MAX_ROWS = 4;

/** The favourites step: what starring does, and a star for the page that is open */
const StarDialog: React.FC<{ isOpen: boolean; onOpenChange: (isOpen: boolean) => void }> = (
	props
) => {
	const { isOpen, onOpenChange } = props;
	const workspace = useWorkspace();
	const openPath = useFeatureState(workspace.$openPath);
	return (
		<Dialog open={isOpen} onOpenChange={onOpenChange}>
			<DialogContent aria-label="Star your favourites">
				<DialogHeader>
					<DialogTitle>Star your favourites</DialogTitle>
					<DialogDescription>
						Pages and databases you star show under Favorites at the top of the sidebar, on every
						device with this workspace.
					</DialogDescription>
				</DialogHeader>
				<DialogBody>
					<p className="text-muted-foreground-1 text-sm">
						Star a page with <StarIcon className="inline size-(--icon-sm) align-[-2px]" /> at the
						top right of the page, or drag its row into Favorites.
					</p>
				</DialogBody>
				<DialogFooter>
					<Button variant="ghost" onClick={() => onOpenChange(false)}>
						Close
					</Button>
					{openPath != null ? (
						<Button
							intent="accent"
							onClick={() => {
								onOpenChange(false);
								void tryOrTell("Couldn't change Favorites", () =>
									workspace.setFavorite(openPath, true)
								);
							}}
						>
							Star “{pageTitle(openPath)}”
						</Button>
					) : null}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
};
