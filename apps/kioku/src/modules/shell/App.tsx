import { open } from '@tauri-apps/plugin-dialog';
import React from 'react';
import { tellError } from '@/components';
import { commands, errorMessage, onAppClosing } from '@/environment';
import { VersionsCx } from '../source-control';
import { WorkspaceCx, WorkspaceProvider } from '../workspace';
import { Opening } from './Opening';
import { TabsCx } from './TabsCx';
import { Welcome } from './Welcome';
import { Workbench } from './Workbench';

const LAST_KEY = 'kioku:last-workspace';
const RECENT_KEY = 'kioku:recent-workspaces';

export const App: React.FC = () => {
	const [workspace, setWorkspace] = React.useState<WorkspaceCx | null>(null);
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
	React.useEffect(() => onAppClosing(async () => workspaceRef.current?.flushAll()), []);

	const openPath = React.useCallback(async (path: string): Promise<WorkspaceCx | null> => {
		const attempt = ++attemptRef.current;
		setOpening({ path, error: null });
		try {
			const cx = await WorkspaceCx.open(path, { Versions: VersionsCx, Tabs: TabsCx });
			if (attempt !== attemptRef.current) {
				return null;
			}
			// Leaving a workspace is a natural break, so its edits become a version
			const previous = workspaceRef.current;
			if (previous != null && previous.root !== cx.root) {
				await previous.versions.close();
			}
			localStorage.setItem(LAST_KEY, path);
			const recent = [path, ...readRecent().filter((p) => p !== path)].slice(0, 5);
			localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
			setWorkspace(cx);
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
	}, []);

	const choose = React.useCallback(async () => {
		const path = await open({ directory: true, title: 'Choose a folder for your workspace' });
		if (typeof path === 'string') {
			await openPath(path);
		}
	}, [openPath]);

	const importNew = React.useCallback(async () => {
		const path = await open({
			directory: true,
			title: 'Choose a folder for the workspace to import into'
		});
		if (typeof path !== 'string') {
			return;
		}
		const cx = await openPath(path);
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
			const path = (await commands.launchWorkspace()) ?? localStorage.getItem(LAST_KEY);
			if (path != null) {
				await openPath(path);
			} else {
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
					onSwitch={() => void choose()}
					onClose={() => {
						// Closing is a natural break, so its edits become a version first
						void workspace.versions.close().then(() => {
							localStorage.removeItem(LAST_KEY);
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
			recent={readRecent()}
			onChoose={() => void choose()}
			onImport={() => void importNew()}
			onOpen={(p) => void openPath(p)}
		/>
	);
};

interface TOpeningState {
	path: string | null;
	error: string | null;
}

function readRecent(): string[] {
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
		return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string') : [];
	} catch {
		return [];
	}
}
