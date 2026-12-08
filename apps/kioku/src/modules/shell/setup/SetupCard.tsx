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
	EyeOffIcon,
	Menu,
	MenuContent,
	MenuItem,
	MenuSeparator,
	MenuTrigger,
	ProgressRing,
	SidebarRow,
	StarIcon,
	tryOrTell
} from '@/components';
import { useWorkspace } from '../../workspace';
import type { ShellCx } from '../ShellCx';
import { SETUP_LABELS, type TSetupStep } from './setup-steps';

/**
 * "Finish setting up", one row of the sidebar's above its bottom bar, as System Settings lists "Finish setting up your
 * Mac": a ring of the steps done, the name and the count. A click lists the open steps in Notion's words, each opening
 * its own step, the one place for it, and Hide puts the row away until the workspace menu's "Finish setting up". It goes
 * once every step is done.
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
		<section aria-label="Finish setting up" className="shrink-0 px-2 pb-1">
			<Menu>
				<MenuTrigger render={<SidebarRow className="data-popup-open:bg-fill-sidebar-selected" />}>
					<ProgressRing value={state.done} max={total} label="Steps done" />
					<span className="min-w-0 flex-1 truncate">Finish setting up</span>
					<span className="text-subtle shrink-0 text-xs tabular-nums">
						{state.done} of {total}
					</span>
				</MenuTrigger>
				<MenuContent side="top" align="start" className="w-(--w-menu-sm)">
					{state.open.map((step) => (
						<MenuItem key={step} onClick={() => run(step)}>
							<CircleDashedIcon />
							{SETUP_LABELS[step]}
						</MenuItem>
					))}
					<MenuSeparator />
					<MenuItem onClick={() => setup.dismiss()}>
						<EyeOffIcon />
						Hide setup
					</MenuItem>
				</MenuContent>
			</Menu>
			<StarDialog isOpen={isStarring} onOpenChange={setIsStarring} />
		</section>
	);
};

/** The favorites step: what starring does, and a star for the page that is open */
const StarDialog: React.FC<{ isOpen: boolean; onOpenChange: (isOpen: boolean) => void }> = (
	props
) => {
	const { isOpen, onOpenChange } = props;
	const workspace = useWorkspace();
	const openPath = useFeatureState(workspace.tabs.$path);
	return (
		<Dialog open={isOpen} onOpenChange={onOpenChange}>
			<DialogContent aria-label="Add a favorite">
				<DialogHeader>
					<DialogTitle>Add a favorite</DialogTitle>
					<DialogDescription>
						Pages and databases you add to Favorites show at the top of the sidebar, on every device
						with this workspace.
					</DialogDescription>
				</DialogHeader>
				<DialogBody>
					<p className="text-muted text-sm">
						Add a page with <StarIcon className="inline size-(--icon-sm) align-[-2px]" /> at the top
						right of the page, or drag its row into Favorites.
					</p>
				</DialogBody>
				<DialogFooter>
					<Button variant="ghost" onClick={() => onOpenChange(false)}>
						Close
					</Button>
					{openPath != null ? (
						<Button
							intent="primary"
							onClick={() => {
								onOpenChange(false);
								void tryOrTell("Couldn't change Favorites", () =>
									workspace.settings.setFavorite(openPath, true)
								);
							}}
						>
							Add “{workspace.tree.pageTitle(openPath)}” to Favorites
						</Button>
					) : null}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
};
