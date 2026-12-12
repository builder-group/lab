import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Badge,
	Button,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	SettingLinkRow,
	SettingRow,
	SettingsGroup,
	SidebarRow,
	toasts,
	tryOrTell,
	type TBadgeColor
} from '@/components';
import { commands, isNative, type AppInfo } from '@/environment';
import { BlockIcon, isBlockIcon } from '../editor';
import { useWorkspace } from '../workspace';
import { PACKAGE_EXTENSION } from './AddAppSheet';
import { AppMark } from './AppMark';
import { useApp, useApps, useDatabases } from './AppsProvider';
import { JobsGroup, SecretsGroup } from './JobsGroup';
import { newPermissionLines, permissionLines, type TPermissionLine } from './permissions';

/**
 * Settings › Apps, where a person manages the workspace's apps, as Shopify's and Obsidian's app settings: the list,
 * each app with its icon, name, one line and how it stands on this device, and, opened from it, the app's own page,
 * a part of the section, so Back returns to the list. Apps come with the workspace's files; what this device allows
 * them is the person's, here and nowhere else: a block of an app waiting for an OK leads here. See docs/apps.md.
 */
export const AppsSettings: React.FC = () => {
	const { tabs } = useWorkspace();
	const part = useFeatureState(tabs.$settingsPart);
	return part != null ? <AppPage id={part} /> : <AppList />;
};

/** The title of Settings › Apps as it shows `part`: the app's name on its page, else Apps */
export function useAppsTitle(part: string | null): string {
	const app = useApp(part ?? '');
	return part != null ? (app?.name ?? 'App') : 'Apps';
}

/**
 * The workspace's apps as rows under Apps in the settings sidebar, each with its mark, the one whose page shows
 * selected, as Components' categories are under Components
 */
export const AppsNavRows: React.FC<{ current: string | null }> = (props) => {
	const { current } = props;
	const apps = useApps();
	const list = useFeatureState(apps.$apps);
	const { tabs } = useWorkspace();
	return list.map((app) => (
		<SidebarRow
			key={app.id}
			type="button"
			isCurrent={app.id === current}
			aria-current={app.id === current ? 'page' : undefined}
			onClick={() => tabs.openSettings('apps', { part: app.id })}
			className="pl-7"
		>
			<AppMark app={app} size="mini" />
			<span className="label-fade flex-1">{app.name}</span>
		</SidebarRow>
	));
};

const AppList: React.FC = () => {
	const apps = useApps();
	const list = useFeatureState(apps.$apps);
	const { tabs } = useWorkspace();
	return (
		<SettingsGroup
			title="Installed apps"
			description="Apps add blocks and views to this workspace, from its .kioku/apps folder. What you allow them is kept on this device only."
		>
			{list.length === 0 ? (
				<SettingRow
					label="No apps yet"
					description="Ask an agent connected to Kioku to make one with create_app, or run kioku app new in a terminal."
				/>
			) : (
				list.map((app) => {
					const status = appStatus(app);
					return (
						<SettingLinkRow
							key={app.id}
							data-app={app.id}
							aria-label={`${app.name}, ${status.label}`}
							label={app.name}
							description={app.manifest?.description ?? app.id}
							leading={<AppMark app={app} size="large" />}
							trailing={<StatusBadge status={status} />}
							onClick={() => tabs.openSettings('apps', { part: app.id })}
						/>
					);
				})
			)}
			<SettingRow
				label="Add from file"
				description="A .kiokuapp file someone shared with you. You can also drop one on the window."
			>
				<AddFromFile />
			</SettingRow>
		</SettingsGroup>
	);
};

/**
 * Add from file…, which picks a `.kiokuapp` file and opens the Add app sheet for it, as dropping one on the window does:
 * the app's own dialog, or a file input where the window runs in a browser
 */
const AddFromFile: React.FC = () => {
	const apps = useApps();
	const inputRef = React.useRef<HTMLInputElement>(null);
	const pick = async (): Promise<void> => {
		if (!isNative) {
			inputRef.current?.click();
			return;
		}
		const { open } = await import('@tauri-apps/plugin-dialog');
		const path = await open({
			multiple: false,
			filters: [{ name: 'Kioku app', extensions: [PACKAGE_EXTENSION.slice(1)] }]
		});
		if (typeof path === 'string') {
			await apps.openPackage({ path, bytes: null }, path.split('/').at(-1) ?? path);
		}
	};
	return (
		<>
			<Button variant="default" onClick={() => void tryOrTell("Couldn't open the file", pick)}>
				Add from file…
			</Button>
			<input
				ref={inputRef}
				type="file"
				accept={PACKAGE_EXTENSION}
				hidden
				data-add-app-file=""
				onChange={(event) => {
					const file = event.currentTarget.files?.[0];
					event.currentTarget.value = '';
					if (file == null) {
						return;
					}
					void file
						.arrayBuffer()
						.then((buffer) =>
							apps.openPackage({ path: null, bytes: [...new Uint8Array(buffer)] }, file.name)
						);
				}}
			/>
		</>
	);
};

/**
 * An app's page: who it is, how it stands on this device with the action that changes it, what it adds and what it
 * can do, each permission with the developer's reason, and the app's folder and Remove at the end
 */
const AppPage: React.FC<{ id: string }> = (props) => {
	const { id } = props;
	const app = useApp(id);
	if (app == null) {
		return (
			<SettingsGroup>
				<SettingRow
					label="This app isn't in the workspace"
					description="It was removed, or its folder renamed."
				/>
			</SettingsGroup>
		);
	}
	const manifest = app.manifest;
	const meta = [app.id, manifest != null ? `Version ${manifest.version}` : null, manifest?.author]
		.filter((part) => part != null && part !== '')
		.join(' · ');
	return (
		<>
			<header data-app-page={app.id} className="flex items-start gap-4 px-2.5">
				<AppMark app={app} size="xl" />
				<div className="flex min-w-0 flex-col gap-1 pt-1">
					<h2 className="text-base-content text-base font-bold">{app.name}</h2>
					<p className="text-muted text-xs select-text">{meta}</p>
					{manifest != null ? (
						<p className="text-base-content text-sm text-pretty">{manifest.description}</p>
					) : null}
				</div>
			</header>
			<StateGroup app={app} />
			<AddsGroup app={app} />
			<SecretsGroup app={app} />
			<JobsGroup app={app} />
			<CanGroup app={app} />
			<FolderGroup app={app} />
		</>
	);
};

/** How the app stands on this device, and the one action that changes it */
const StateGroup: React.FC<{ app: AppInfo }> = (props) => {
	const { app } = props;
	const apps = useApps();
	const [isBusy, setIsBusy] = React.useState(false);
	const run = (failure: string, action: () => Promise<unknown>): void => {
		setIsBusy(true);
		void tryOrTell(failure, action).finally(() => setIsBusy(false));
	};
	const status = appStatus(app);
	const allow = (
		<Button
			variant="default"
			intent="primary"
			isDisabled={isBusy}
			onClick={() =>
				run(`Couldn't allow ${app.name}`, () => apps.allow(app.id, app.approval.databases))
			}
		>
			Allow on this device
		</Button>
	);
	const control =
		status.kind === 'problems' ? null : status.kind === 'asks' ? (
			allow
		) : status.kind === 'off' ? (
			<Button
				variant="default"
				isDisabled={isBusy}
				onClick={() => run(`Couldn't turn ${app.name} on`, () => apps.setOn(app.id, true))}
			>
				Turn on
			</Button>
		) : (
			<Button
				variant="default"
				isDisabled={isBusy}
				onClick={() => run(`Couldn't turn ${app.name} off`, () => apps.setOn(app.id, false))}
			>
				Turn off
			</Button>
		);
	return (
		<SettingsGroup title="On this device">
			<SettingRow data-app-state={status.kind} label={status.title} description={status.detail}>
				{control}
			</SettingRow>
			{app.problems.map((problem) => (
				<SettingRow
					key={`${problem.field}:${problem.message}`}
					label={problem.field}
					description={problem.message}
				/>
			))}
		</SettingsGroup>
	);
};

/** The blocks and views the app adds, each with the name the `/` menu or the view's layouts know it by */
const AddsGroup: React.FC<{ app: AppInfo }> = (props) => {
	const { app } = props;
	const blocks = app.manifest?.blocks ?? [];
	const views = app.manifest?.views ?? [];
	if (blocks.length === 0 && views.length === 0) {
		return null;
	}
	return (
		<SettingsGroup title="Adds">
			{blocks.map((block) => {
				return (
					<SettingRow
						key={`block:${block.name}`}
						label={block.label}
						description={block.description}
					>
						<span className="text-muted flex items-center gap-1.5 text-sm">
							<BlockIcon
								name={isBlockIcon(block.icon) ? block.icon : 'shapes'}
								className="size-icon-base"
							/>
							<span className="font-mono">/{block.label.toLowerCase()}</span>
						</span>
					</SettingRow>
				);
			})}
			{views.map((view) => {
				return (
					<SettingRow
						key={`view:${view.name}`}
						label={view.label}
						description={view.description ?? undefined}
					>
						<span className="text-muted flex items-center gap-1.5 text-sm">
							<BlockIcon
								name={isBlockIcon(view.icon) ? view.icon : 'layout-grid'}
								className="size-icon-base"
							/>
							Database layout
						</span>
					</SettingRow>
				);
			})}
		</SettingsGroup>
	);
};

/**
 * What the app can do, in the person's words, each with the developer's reason, the databases by the names of those
 * it is connected to on this device; what an update asks for beyond what was allowed is marked New
 */
const CanGroup: React.FC<{ app: AppInfo }> = (props) => {
	const { app } = props;
	const apps = useApps();
	const databases = useDatabases();
	const reviewed = useFeatureState(apps.$reviewed).get(app.id) ?? [];
	const connected = [
		...app.approval.databases.map(
			(folder) => databases?.find((database) => database.folder === folder)?.title ?? folder
		),
		...reviewed
			.filter((entry) => !app.approval.databases.includes(entry.folder))
			.map((entry) => entry.name)
	].join(', ');
	const name = (): string | null => (connected !== '' ? connected : null);
	const lines = permissionLines(app, name);
	const fresh =
		app.approval.why === 'widened'
			? new Set(newPermissionLines(app, name).map(lineKey))
			: new Set<string>();
	return (
		<SettingsGroup title="Can">
			{lines.length === 0 ? (
				<SettingRow
					label="Nothing beyond its own blocks"
					description="It reads no database and reaches no site."
				/>
			) : (
				lines.map((line) => (
					<SettingRow
						key={lineKey(line)}
						data-permission={line.kind}
						label={`${line.text} ${line.subject}`}
						description={line.reason !== '' ? line.reason : undefined}
					>
						{fresh.has(lineKey(line)) ? (
							<Badge variant="tint" color="warning">
								New
							</Badge>
						) : null}
					</SettingRow>
				))
			)}
		</SettingsGroup>
	);
};

/** The app's folder, and Remove, which deletes it as the person's change, so Changes can bring it back */
const FolderGroup: React.FC<{ app: AppInfo }> = (props) => {
	const { app } = props;
	const apps = useApps();
	const workspace = useWorkspace();
	const [isConfirming, setIsConfirming] = React.useState(false);
	const remove = (): void => {
		setIsConfirming(false);
		void tryOrTell(`Couldn't remove ${app.name}`, async () => {
			await apps.remove(app);
			workspace.tabs.openSettings('apps');
			toasts.add({
				title: `Removed ${app.name}`,
				description: 'Discard its removal in Changes to bring it back.',
				type: 'success'
			});
		});
	};
	return (
		<SettingsGroup>
			<SettingRow label="Folder" description={`${app.folder}/`} isPath>
				<Button
					variant="default"
					onClick={() =>
						void tryOrTell("Couldn't show the app", () =>
							commands.revealInFinder(workspace.root, app.folder)
						)
					}
				>
					Show in Finder
				</Button>
			</SettingRow>
			<SettingRow
				label="Remove app"
				description="Deletes its folder from the workspace. Pages keep its blocks, which then say they need it."
			>
				<Button variant="default" intent="error" onClick={() => setIsConfirming(true)}>
					Remove app…
				</Button>
			</SettingRow>
			<Dialog open={isConfirming} onOpenChange={setIsConfirming}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>Remove {app.name}?</DialogTitle>
						<DialogDescription>
							Its folder is deleted from the workspace, and what you allowed it on this device is
							forgotten. Until the next version, Changes can bring it back.
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button variant="ghost" onClick={() => setIsConfirming(false)}>
							Cancel
						</Button>
						<Button variant="default" intent="error" onClick={remove}>
							Remove
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</SettingsGroup>
	);
};

const StatusBadge: React.FC<{ status: TAppStatus }> = (props) => {
	const { status } = props;
	if (status.color == null) {
		return <span className="text-muted shrink-0 text-sm">{status.label}</span>;
	}
	return (
		<Badge variant="tint" color={status.color}>
			{status.label}
		</Badge>
	);
};

/** How an app stands on this device, in a word for the list and a line for its page */
export interface TAppStatus {
	kind: 'problems' | 'asks' | 'off' | 'on';
	/** The list's word */
	label: string;
	/** The page's line, and the one under it */
	title: string;
	detail: string;
	color: TBadgeColor | null;
}

/** How `app` stands on this device: its problems first, since it can't run with them, then off, waiting, or on */
export function appStatus(app: AppInfo): TAppStatus {
	if (app.problems.length > 0) {
		return {
			kind: 'problems',
			label: 'Has problems',
			title: 'It has problems',
			detail:
				'Its blocks show what is wrong until its files are fixed. An agent can fix them with check_app.',
			color: 'error'
		};
	}
	if (app.approval.state === 'off') {
		return {
			kind: 'off',
			label: 'Off',
			title: 'Off',
			detail:
				'You turned it off on this device. Its blocks wait in their places until you turn it on.',
			color: null
		};
	}
	if (app.approval.state === 'asks') {
		const why = app.approval.why;
		return {
			kind: 'asks',
			label: 'Needs your OK',
			title:
				why === 'widened'
					? 'Updated, and asks for more'
					: why === 'updated'
						? 'Changed outside Kioku'
						: 'Needs your OK',
			detail:
				why === 'widened'
					? 'It stays off until you allow what is new below.'
					: why === 'updated'
						? 'Its files changed by a sync or another app, so it waits until you allow it again.'
						: 'It runs once you allow it. Read what it can do below.',
			color: 'warning'
		};
	}
	return {
		kind: 'on',
		label: 'On',
		title: 'On',
		detail:
			app.approval.state === 'needsNothing'
				? 'It asks for nothing, so it runs without your OK.'
				: 'You allowed it on this device.',
		color: null
	};
}

function lineKey(line: TPermissionLine): string {
	return `${line.kind}:${line.keys.join(',')}`;
}
