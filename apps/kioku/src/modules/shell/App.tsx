import { open } from '@tauri-apps/plugin-dialog';
import React from 'react';
import { host } from '@/environment';
import { WorkspaceCx, WorkspaceProvider } from '../workspace';
import { importFromNotion } from './import-notion';
import { Welcome } from './Welcome';
import { Workbench } from './Workbench';

const LAST_KEY = 'kioku:last-workspace';
const RECENT_KEY = 'kioku:recent-workspaces';

export const App: React.FC = () => {
	const [workspace, setWorkspace] = React.useState<WorkspaceCx | null>(null);
	const [error, setError] = React.useState<string | null>(null);
	const [isLoading, setIsLoading] = React.useState(true);
	const hasStartedRef = React.useRef(false);

	const openPath = React.useCallback(async (path: string): Promise<WorkspaceCx | null> => {
		setError(null);
		try {
			const cx = await WorkspaceCx.open(path);
			localStorage.setItem(LAST_KEY, path);
			const recent = [path, ...readRecent().filter((p) => p !== path)].slice(0, 5);
			localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
			setWorkspace(cx);
			return cx;
		} catch (e) {
			setError(String(e));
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
			await importFromNotion(cx);
		}
	}, [openPath]);

	React.useEffect(() => {
		// Strict mode runs effects twice, and opening twice would set up a new workspace twice
		if (hasStartedRef.current) {
			return;
		}
		hasStartedRef.current = true;
		const start = async (): Promise<void> => {
			const path = (await host.launchWorkspace()) ?? localStorage.getItem(LAST_KEY);
			if (path != null) {
				await openPath(path);
			}
		};
		void start().finally(() => setIsLoading(false));
	}, [openPath]);

	if (isLoading) {
		return null;
	}
	if (workspace == null) {
		return (
			<Welcome
				recent={readRecent()}
				error={error}
				onChoose={() => void choose()}
				onImport={() => void importNew()}
				onOpen={(p) => void openPath(p)}
			/>
		);
	}
	return (
		<WorkspaceProvider key={workspace.root} workspace={workspace}>
			<Workbench
				onSwitch={() => void choose()}
				onClose={() => {
					localStorage.removeItem(LAST_KEY);
					setWorkspace(null);
				}}
			/>
		</WorkspaceProvider>
	);
};

function readRecent(): string[] {
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
		return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string') : [];
	} catch {
		return [];
	}
}
