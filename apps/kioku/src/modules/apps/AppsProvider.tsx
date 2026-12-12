import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import React from 'react';
import { commands, type AppInfo, type Database } from '@/environment';
import { useFilesChanged, useWorkspace } from '../workspace';
import { AddAppSheet, useAppFileDrop } from './AddAppSheet';
import { AppJobs } from './AppJobs';
import { AppsCx } from './AppsCx';
import { JobsCx } from './JobsCx';

const AppsContext = React.createContext<AppsCx | null>(null);
const JobsContext = React.createContext<JobsCx | null>(null);

/**
 * The open workspace's apps, for every block and view below, listed while it is mounted. What is below shows once
 * they are listed, one quick read, so pages open with the apps' blocks rather than open again when they arrive.
 */
export const AppsProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const workspace = useWorkspace();
	const { root, tabs } = workspace;
	const apps = React.useMemo(
		() => new AppsCx(root, (id) => tabs.openSettings('apps', { part: id })),
		[root, tabs]
	);
	const jobs = React.useMemo(() => new JobsCx(workspace), [workspace]);
	React.useEffect(() => apps.mount(), [apps]);
	const isListed = useFeatureState(apps.$isListed);
	// Jobs start once the apps are listed, so a job's frame finds its app
	React.useEffect(() => (isListed ? jobs.mount() : undefined), [jobs, isListed]);
	return (
		<AppsContext value={apps}>
			<JobsContext value={jobs}>
				{isListed ? props.children : null}
				{isListed ? <AppJobs jobs={jobs} /> : null}
				<AppFiles />
			</JobsContext>
		</AppsContext>
	);
};

/** The Add app sheet, for a `.kiokuapp` file dropped on the window or picked in Settings › Apps */
const AppFiles: React.FC = () => {
	useAppFileDrop();
	return <AddAppSheet />;
};

/** The open workspace's jobs, which the app's page runs now */
export function useJobs(): JobsCx {
	const jobs = React.use(JobsContext);
	if (jobs == null) {
		throw new Error('useJobs needs an AppsProvider');
	}
	return jobs;
}

export function useApps(): AppsCx {
	const apps = React.use(AppsContext);
	if (apps == null) {
		throw new Error('useApps needs an AppsProvider');
	}
	return apps;
}

/**
 * The app an agent's write is credited to: by its session, `app:<id>`, which the app's writes carry, else by its name,
 * as a saved version's trailer keeps only the name; `null` for an agent that isn't an app of the workspace
 */
export function useCreditedApp(name: string, session: string | undefined): AppInfo | null {
	const apps = React.use(AppsContext);
	const list = useFeatureState(apps?.$apps ?? NO_APPS);
	const id = session?.startsWith(APP_SESSION) === true ? session.slice(APP_SESSION.length) : null;
	return list.find((app) => (id != null ? app.id === id : app.name === name)) ?? null;
}

/** The session an app's writes are credited under, before its id, as Rust's `app_writes` names it */
const APP_SESSION = 'app:';

const NO_APPS = createState<readonly AppInfo[]>([]);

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
