import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { commands, type AppInfo, type Database } from '@/environment';
import { useFilesChanged, useWorkspace } from '../workspace';
import { AppsCx } from './AppsCx';

const AppsContext = React.createContext<AppsCx | null>(null);

/**
 * The open workspace's apps, for every block and view below, listed while it is mounted. What is below shows once
 * they are listed, one quick read, so pages open with the apps' blocks rather than open again when they arrive.
 */
export const AppsProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const { root, tabs } = useWorkspace();
	const apps = React.useMemo(
		() => new AppsCx(root, (id) => tabs.openSettings('apps', { part: id })),
		[root, tabs]
	);
	React.useEffect(() => apps.mount(), [apps]);
	const isListed = useFeatureState(apps.$isListed);
	return <AppsContext value={apps}>{isListed ? props.children : null}</AppsContext>;
};

export function useApps(): AppsCx {
	const apps = React.use(AppsContext);
	if (apps == null) {
		throw new Error('useApps needs an AppsProvider');
	}
	return apps;
}

/** The app of `id` as it is now, `null` while the workspace has none */
export function useApp(id: string): AppInfo | null {
	const apps = useApps();
	const list = useFeatureState(apps.$apps);
	return list.find((app) => app.id === id) ?? null;
}

/** The workspace's databases, read again when a `database.yaml` changes; `null` while they load */
export function useDatabases(): readonly Database[] | null {
	const workspace = useWorkspace();
	const [databases, setDatabases] = React.useState<readonly Database[] | null>(null);
	const [revision, setRevision] = React.useState(0);
	React.useEffect(() => {
		let isLive = true;
		commands
			.readDatabases(workspace.root)
			.then((read) => isLive && setDatabases(read))
			.catch(() => isLive && setDatabases([]));
		return () => {
			isLive = false;
		};
	}, [workspace.root, revision]);
	useFilesChanged((change) => {
		if (change.paths.some((path) => path === '' || path.endsWith('database.yaml'))) {
			setRevision((count) => count + 1);
		}
	});
	return databases;
}

/**
 * The workspace's databases that fit each of the app's database shapes, by key, as Rust tells them, read again when a
 * `database.yaml` changes; `null` while they load
 */
export function useFitting(id: string): Readonly<Record<string, string[]>> | null {
	const workspace = useWorkspace();
	const [fitting, setFitting] = React.useState<Readonly<Record<string, string[]>> | null>(null);
	const [revision, setRevision] = React.useState(0);
	React.useEffect(() => {
		let isLive = true;
		commands
			.fittingDatabases(workspace.root, id)
			.then((read) => isLive && setFitting(read))
			.catch(() => isLive && setFitting({}));
		return () => {
			isLive = false;
		};
	}, [workspace.root, id, revision]);
	useFilesChanged((change) => {
		if (change.paths.some((path) => path === '' || path.endsWith('database.yaml'))) {
			setRevision((count) => count + 1);
		}
	});
	return fitting;
}
