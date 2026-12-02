import { open, save } from '@tauri-apps/plugin-dialog';
import React from 'react';
import { tellError, toasts } from '@/components';
import { commands, onAppClosing, type WorkspaceStart } from '@/environment';
import { errorMessage } from '@/lib';
import { WorkspaceCx, WorkspaceProvider } from '../workspace';
import { Opening } from './start/Opening';
import {
	forgetFolder,
	forgetLastFolder,
	recentFolders,
	rememberFolder,
	startFolder
} from './start/start-folders';
import { Welcome } from './start/Welcome';
import { Workbench } from './Workbench';

export const App: React.FC = () => {
	const [workspace, setWorkspace] = React.useState<WorkspaceCx | null>(null);
	// The folder the open workspace was opened from, as the recent ones keep it
	const [workspacePath, setWorkspacePath] = React.useState<string | null>(null);
	const [recent, setRecent] = React.useState(recentFolders);
	// The folder being opened, shown while there is no workspace yet, and why it failed
	const [opening, setOpening] = React.useState<TOpeningState | null>({ path: null, error: null });
	const hasStartedRef = React.useRef(false);
	// Only the latest open counts, so a slow one that ends after choosing another folder is dropped
	const attemptRef = React.useRef(0);
	// A workspace made to import into opens with the import dialog
	const [isImportPending, setIsImportPending] = React.useState(false);
	const workspaceRef = React.useRef(workspace);
	React.useEffect(() => {
		workspaceRef.current = workspace;
	}, [workspace]);
	// Closing the window or quitting writes the open pages' typing first, also without a workspace open
	React.useEffect(
		() => onAppClosing(async () => workspaceRef.current?.openPages.flushBelow('')),
		[]
	);

	const openPath = React.useCallback(
		async (path: string, start?: WorkspaceStart): Promise<WorkspaceCx | null> => {
			const attempt = ++attemptRef.current;
			setOpening({ path, error: null });
			try {
				const cx = await WorkspaceCx.open(path, start);
				if (attempt !== attemptRef.current) {
					return null;
				}
				// Leaving a workspace is a natural break, so its edits become a version
				const previous = workspaceRef.current;
				if (previous != null && previous.root !== cx.root) {
					await previous.versions.close();
				}
				rememberFolder(path);
				setRecent(recentFolders());
				setWorkspace(cx);
				setWorkspacePath(path);
				setOpening(null);
				return cx;
			} catch (e) {
				if (attempt === attemptRef.current) {
					setOpening({ path, error: errorMessage(e) });
					// While another workspace shows, the window keeps it and tells
					if (workspaceRef.current != null) {
						tellError(`Couldn't open ${path.split('/').pop() ?? path}`, e);
					}
				}
				return null;
			}
		},
		[]
	);

	// A recent folder may have moved since; it leaves the list instead of being made again where it was
	const openRecent = React.useCallback(
		async (path: string) => {
			if (await commands.folderExists(path)) {
				await openPath(path);
				return;
			}
			forgetFolder(path);
			setRecent(recentFolders());
			toasts.add({
				title: `${path.split('/').pop() ?? path} isn't there any more`,
				description: 'It may have been moved or deleted. Open it from where it is now.'
			});
		},
		[openPath]
	);

	const choose = React.useCallback(async () => {
		const path = await open({ directory: true, title: 'Choose a folder for your workspace' });
		if (typeof path === 'string') {
			await openPath(path);
		}
	}, [openPath]);

	// A new folder, named in the save panel as any new document is, which opening sets up as the example workspace
	const newSample = React.useCallback(async () => {
		const path = await save({ title: 'New sample workspace', defaultPath: 'Sample workspace' });
		if (path == null) {
			return;
		}
		// Only a new folder gets the example, so a folder chosen again in the panel is left as it is
		if (await commands.folderExists(path)) {
			toasts.add({
				title: `“${path.split('/').pop() ?? path}” is already there`,
				description: 'Choose a new name for the sample workspace.'
			});
			return;
		}
		await openPath(path);
	}, [openPath]);

	const importNew = React.useCallback(async () => {
		const path = await open({
			directory: true,
			title: 'Choose a folder for the workspace to import into'
		});
		if (typeof path !== 'string') {
			return;
		}
		// An empty folder starts bare, without the sample's tour and databases, for the import to fill
		const cx = await openPath(path, 'bare');
		if (cx != null) {
			setIsImportPending(true);
		}
	}, [openPath]);

	React.useEffect(() => {
		// Strict mode runs effects twice, and opening twice would set up a new workspace twice
		if (hasStartedRef.current) {
			return;
		}
		hasStartedRef.current = true;
		const start = async (): Promise<void> => {
			const launched = await commands.launchWorkspace();
			if (launched != null) {
				await openPath(launched);
				return;
			}
			const last = await startFolder();
			if (last != null) {
				await openPath(last);
			} else {
				// A gone folder was forgotten from the recent ones too
				setRecent(recentFolders());
				setOpening(null);
			}
		};
		void start().catch((e: unknown) => setOpening({ path: null, error: errorMessage(e) }));
	}, [openPath]);

	// Switching workspaces shows the new one opening instead of leaving the old one on screen without a sign
	const isSwitching = workspace != null && opening != null && opening.path != null;
	if (workspace != null && !isSwitching) {
		return (
			<WorkspaceProvider key={workspace.root} workspace={workspace}>
				<Workbench
					isImportPending={isImportPending}
					onImportShown={() => setIsImportPending(false)}
					onImportNew={() => void importNew()}
					recent={recent.filter((path) => path !== workspacePath)}
					onOpen={(path) => void openRecent(path)}
					onSwitch={() => void choose()}
					onClose={() => {
						// Closing is a natural break, so its edits become a version first
						void workspace.versions.close().then(() => {
							forgetLastFolder();
							setOpening(null);
							setWorkspace(null);
						});
					}}
				/>
			</WorkspaceProvider>
		);
	}
	if (opening != null) {
		return (
			<Opening
				path={opening.path}
				error={opening.error}
				onChoose={() => void choose()}
				onBack={() => {
					// A slow open that finishes later is dropped, and the workspace that was open shows again
					attemptRef.current++;
					setOpening(null);
				}}
			/>
		);
	}
	return (
		<Welcome
			recent={recent}
			onChoose={() => void choose()}
			onNewSample={() => void newSample()}
			onImport={() => void importNew()}
			onOpen={(p) => void openRecent(p)}
		/>
	);
};

interface TOpeningState {
	path: string | null;
	error: string | null;
}
