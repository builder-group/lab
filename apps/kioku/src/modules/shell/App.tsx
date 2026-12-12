import { open, save } from '@tauri-apps/plugin-dialog';
import React from 'react';
import { ErrorBoundary, tellError, toasts } from '@/components';
import { commands, onAppClosing, type WorkspaceStart } from '@/environment';
import { blurActive, errorMessage, folderName } from '@/lib';
import { AppsProvider } from '../apps';
import { WorkspaceCx, WorkspaceProvider } from '../workspace';
import type { THomeActions } from './home/Home';
import { HomeWindow } from './home/HomeWindow';
import { followSidebarSize } from './sidebar/sidebar-size';
import { Opening } from './start/Opening';
import {
	forgetFolder,
	forgetLastFolder,
	recentFolders,
	rememberFolder,
	startFolder
} from './start/start-folders';
import { warnIfSynced } from './start/synced-folder';
import { WindowFailed } from './start/WindowFailed';
import { followSystemMenu } from './window/system-menu';
import { WindowCx } from './window/WindowCx';
import { Workbench } from './Workbench';

export const App: React.FC = () => {
	// The window outlives the workspaces it opens: Home, Kioku settings and ⌘K work with none open
	const [place] = React.useState(() => new WindowCx());
	React.useEffect(() => place.mount(), [place]);
	const [workspace, setWorkspace] = React.useState<WorkspaceCx | null>(null);
	// A workspace that opens shows, from Home or Kioku settings too
	React.useEffect(() => place.setWorkspaceOpen(workspace != null), [place, workspace]);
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
	React.useEffect(() => followSidebarSize(), []);
	React.useEffect(() => followSystemMenu(), []);
	// Closing the window or quitting leaves the field being typed in, which keeps what it was given as it is left, and
	// writes the open pages' typing first, also without a workspace open
	React.useEffect(
		() =>
			onAppClosing(async () => {
				blurActive();
				await workspaceRef.current?.openPages.flushBelow('');
			}),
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
				setOpening(null);
				warnIfSynced(cx);
				return cx;
			} catch (e) {
				if (attempt === attemptRef.current) {
					setOpening({ path, error: errorMessage(e) });
					// While another workspace shows, the window keeps it and tells
					if (workspaceRef.current != null) {
						tellError(`Couldn't open ${folderName(path)}`, e);
					}
				}
				return null;
			}
		},
		[]
	);

	// A recent folder may have moved since; it leaves the list instead of being made again where it was
	const openRecent = React.useCallback(
		async (path: string): Promise<WorkspaceCx | null> => {
			if (await commands.folderExists(path)) {
				return openPath(path);
			}
			forgetFolder(path);
			setRecent(recentFolders());
			toasts.add({
				title: `${folderName(path)} isn't there any more`,
				description: 'It may have been moved or deleted. Open it from where it is now.',
				type: 'error'
			});
			return null;
		},
		[openPath]
	);

	// A folder with files opens as it is, and an empty one starts bare, since the tour is Home's card of its own
	const choose = React.useCallback(async () => {
		const path = await open({ directory: true, title: 'Choose a folder for your workspace' });
		if (typeof path === 'string') {
			await openPath(path, 'bare');
		}
	}, [openPath]);

	// A new folder, named in the save panel as any new document is, which opening sets up bare
	const newFolder = React.useCallback(async () => {
		const path = await save({ title: 'New workspace', defaultPath: 'Notes' });
		if (path == null) {
			return;
		}
		// Only a new folder is set up, so a folder chosen again in the panel is left as it is
		if (await commands.folderExists(path)) {
			toasts.add({
				title: `“${folderName(path)}” is already there`,
				description: 'Choose a new name for the workspace.',
				type: 'error'
			});
			return;
		}
		await openPath(path, 'bare');
	}, [openPath]);

	// The tour asks nothing, as a sample shouldn't: it opens in Kioku's own folder for it, set up as the example the
	// first time and as it was left after that
	const takeTour = React.useCallback(async () => {
		await openPath(await commands.tourFolder(), 'sample');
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

	// The same while one workspace is open, since its shell takes it once, for the File menu and ⌘K
	const closeWorkspace = React.useCallback(() => {
		// Closing is a natural break, so its edits become a version first
		void workspace?.versions.close().then(() => {
			forgetLastFolder();
			setOpening(null);
			setWorkspace(null);
		});
	}, [workspace]);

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

	// Home's actions are the app's flows, the same with a workspace open or not
	const home: THomeActions = {
		workspaces: recent,
		onOpen: (path) => void openRecent(path),
		onOpenPage: (folder, page) =>
			void openRecent(folder).then((cx) => {
				cx?.tabs.open(page);
			}),
		onNewWorkspace: () => void newFolder(),
		onOpenFolder: () => void choose(),
		onImport: () => void importNew(),
		onTour: () => void takeTour().catch((e: unknown) => tellError("Couldn't start the tour", e)),
		onRemove: (path) => {
			forgetFolder(path);
			setRecent(recentFolders());
		},
		onOpenSettings: (path) =>
			void openRecent(path).then((cx) => {
				cx?.tabs.openSettings('workspace');
			})
	};

	// Switching workspaces shows the new one opening instead of leaving the old one on screen without a sign
	const isSwitching = workspace != null && opening != null && opening.path != null;
	if (workspace != null && !isSwitching) {
		return (
			<ErrorBoundary fallback={windowFailed}>
				<WorkspaceProvider key={workspace.root} workspace={workspace}>
					<AppsProvider>
						<Workbench
							window={place}
							isImportPending={isImportPending}
							onImportShown={() => setIsImportPending(false)}
							onImportNew={() => void importNew()}
							home={home}
							onClose={closeWorkspace}
						/>
					</AppsProvider>
				</WorkspaceProvider>
			</ErrorBoundary>
		);
	}
	// Home and Opening keep the window's frame when a part of them fails, as a workspace does
	if (opening != null) {
		return (
			<ErrorBoundary fallback={windowFailed}>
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
			</ErrorBoundary>
		);
	}
	return (
		<ErrorBoundary fallback={windowFailed}>
			<HomeWindow window={place} home={home} />
		</ErrorBoundary>
	);
};

function windowFailed(message: string): React.ReactNode {
	return <WindowFailed message={message} />;
}

interface TOpeningState {
	path: string | null;
	error: string | null;
}
