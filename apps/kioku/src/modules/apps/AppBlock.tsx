import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, CircleAlertIcon, ShapesIcon, tryOrTell } from '@/components';
import {
	commands,
	type AppBlockData,
	type AppBlock as AppBlockEntry,
	type AppData,
	type AppInfo,
	type Database,
	type DatabaseShape
} from '@/environment';
import {
	APP_SETTINGS_ID,
	useBlockAction,
	type BlockRegistry,
	type TAppBlockProps
} from '../editor';
import { useWorkspace } from '../workspace';
import { AppFrame } from './AppFrame';
import { AppNotice, AppWaits, ConnectDatabase, ConnectNamed, SetUp } from './AppNotice';
import { useApp, useApps, useDatabases, useFitting } from './AppsProvider';
import { BlockSettings } from './BlockSettings';
import { blockId, type TFrameEnv } from './host-api';

/**
 * An app's block on a page, what the editor shows in a ` ```owner.app.block@1 ` fence's place: the app's page in its
 * frame once the app is there, set up and allowed, else the one card that says what is missing and fixes it. The
 * fence's YAML is the block's data; its `database:` the person's choice of database, which only their click sets.
 */
export const AppBlock: React.FC<TAppBlockProps> = (props) => {
	const { identity, onEdit, settingsPanel } = props;
	const apps = useApps();
	const { appId, block } = apps.blockOf(identity);
	const app = useApp(appId);
	const rootRef = React.useRef<HTMLDivElement>(null);
	const isRunnable = app?.manifest != null && app.problems.length === 0 && block != null;
	// The block menu's “<App> settings…”
	useBlockAction(rootRef, (id) => {
		if (id !== APP_SETTINGS_ID || app == null) {
			return false;
		}
		apps.openPage(app.id);
		return true;
	});
	return (
		<div ref={rootRef}>
			<BlockBody {...props} />
			{/* A block that isn't running yet still has Edit YAML in its Settings › */}
			{settingsPanel != null && !isRunnable ? (
				<BlockSettings panel={settingsPanel} fields={null} onEditYaml={onEdit} />
			) : null}
		</div>
	);
};

/** What the block shows: the app's page, or the card that says what is missing */
const BlockBody: React.FC<TAppBlockProps> = (props) => {
	const { identity, source, readOnly, onEdit, settingsPanel } = props;
	const apps = useApps();
	const { appId } = apps.blockOf(identity);
	const app = useApp(appId);
	const workspace = useWorkspace();
	const [read, setRead] = React.useState<{ source: string; data: AppBlockData } | null>(null);
	React.useEffect(() => {
		let isLive = true;
		void commands
			.readAppBlock(workspace.root, identity, source)
			.then((data) => isLive && setRead({ source, data }))
			.catch(() => {});
		return () => {
			isLive = false;
		};
		// The app's manifest changes what its settings' defaults and the block's keys are, so it is read again then
	}, [workspace.root, identity, source, app?.hash]);

	if (app == null) {
		return (
			<AppNotice
				icon={ShapesIcon}
				title={`Needs the ${appName(appId)} app`}
				why={
					<>
						This block comes from <code>{appId}</code>, which this workspace doesn't have. Add the
						app to <code>.kioku/apps/{appId}/</code> to show it.
					</>
				}
			>
				{readOnly ? null : (
					<Button variant="default" onClick={onEdit}>
						Edit YAML
					</Button>
				)}
			</AppNotice>
		);
	}
	const { block } = apps.blockOf(identity);
	if (app.manifest == null || app.problems.length > 0 || block == null) {
		const problem =
			app.problems[0]?.message ??
			(block == null
				? `It has no block "${identity.replace(/@\d+$/, '').split('.').at(-1) ?? ''}" in this version.`
				: "Its app.yaml doesn't read.");
		return (
			<AppNotice
				icon={CircleAlertIcon}
				tone="error"
				title={`${app.name} can't show this block`}
				why={problem}
			>
				<Button
					variant="default"
					onClick={() =>
						void tryOrTell("Couldn't show the app", () =>
							commands.revealInFinder(workspace.root, app.folder)
						)
					}
				>
					Show the app's folder
				</Button>
			</AppNotice>
		);
	}
	// The last read shows while the next one loads, so a change of the block's data never blanks its frame
	if (read == null) {
		return (
			<>
				<div
					className="kioku-app-frame"
					style={{ height: block.height ?? DEFAULT_HEIGHT }}
					aria-busy
				/>
				{settingsPanel != null ? (
					<BlockSettings panel={settingsPanel} fields={null} onEditYaml={onEdit} />
				) : null}
			</>
		);
	}
	return <ConnectedBlock {...props} app={app} block={block} read={read.data} />;
};

/**
 * A block whose app is there and reads: connected to each database it needs, allowed, set up, then running, with its
 * block menu's Settings › while it shows, which its Set up opens too
 */
const ConnectedBlock: React.FC<
	TAppBlockProps & {
		app: AppInfo;
		block: AppBlockEntry;
		read: AppBlockData;
	}
> = (props) => {
	const {
		app,
		block,
		read,
		source,
		onSourceChange,
		readOnly,
		identity,
		pagePath,
		anchor,
		anchored,
		settingsPanel,
		onOpenSettings,
		onEdit
	} = props;
	const workspace = useWorkspace();
	const apps = useApps();
	const databases = useDatabases();
	const fitting = useFitting(app.id);

	// Reads the source at each call, so a write right after another builds on it
	const sourceRef = React.useRef(source);
	React.useEffect(() => {
		sourceRef.current = source;
	});
	const setSource = React.useCallback(
		(written: string) => {
			// The fence closes on the next line, so the YAML ends without a blank line of its own
			const next = written.replace(/\n+$/, '');
			sourceRef.current = next;
			onSourceChange(next);
		},
		[onSourceChange]
	);
	const write = async (connections: Record<string, string>, data: unknown): Promise<void> => {
		setSource(
			await commands.withAppBlock(
				workspace.root,
				identity,
				sourceRef.current,
				connections,
				data as AppData
			)
		);
	};

	const connect = (key: string, folder: string): void => {
		void tryOrTell(`Couldn't connect ${app.name}`, async () => {
			await apps.connect(app.id, folder);
			await write({ ...read.databases, [key]: folder }, read.data);
		});
	};
	const create = (shape: DatabaseShape): void => {
		void tryOrTell(`Couldn't make “${shape.label}”`, async () => {
			const folder = await commands.createAppDatabase(workspace.root, app.id, shape.key);
			await apps.connect(app.id, folder);
			await write({ ...read.databases, [shape.key]: folder }, read.data);
		});
	};
	const setSetting = (key: string, value: unknown): void => {
		void tryOrTell("Couldn't change the setting", async () => {
			const data = Object.fromEntries(
				Object.entries(read.data as Record<string, unknown>).filter(([known]) => known !== key)
			);
			await write(read.databases, value == null ? data : { ...data, [key]: value });
		});
	};

	const shapes = block.databases.flatMap(
		(key) => app.manifest?.databases.find((entry) => entry.key === key) ?? []
	);
	const databaseAt = (folder: string | undefined): Database | null =>
		folder != null ? (databases?.find((entry) => entry.folder === folder) ?? null) : null;
	// The first database the block needs that it isn't connected to, or whose folder isn't there any more
	const unconnected = shapes.find((shape) => {
		const folder = read.databases[shape.key];
		return folder == null || (databases != null && databaseAt(folder) == null);
	});
	const bound = shapes.flatMap((shape) => {
		const folder = read.databases[shape.key];
		return folder != null
			? [{ key: shape.key, folder, name: databaseAt(folder)?.title ?? folder }]
			: [];
	});

	const content = ((): React.ReactNode => {
		if (read.problem != null) {
			return (
				<AppNotice
					icon={CircleAlertIcon}
					tone="error"
					title={`${app.name}'s block doesn't read`}
					why={read.problem}
				>
					{readOnly ? null : (
						<Button variant="default" onClick={props.onEdit}>
							Edit YAML
						</Button>
					)}
				</AppNotice>
			);
		}
		// What the app's parts share, its databases and secrets among them, is set once on its page
		if (app.missingSettings.length > 0) {
			return (
				<SetUp
					app={app}
					block={block}
					missing={[]}
					shared={app.missingSettings}
					onSetUp={() => apps.openPage(app.id)}
				/>
			);
		}
		if (unconnected != null) {
			const folder = read.databases[unconnected.key];
			return (
				<ConnectDatabase
					app={app}
					shape={unconnected}
					gone={folder ?? null}
					databases={
						fitting == null || databases == null
							? null
							: (fitting[unconnected.key] ?? []).flatMap((at) => databaseAt(at) ?? [])
					}
					onConnect={(picked) => connect(unconnected.key, picked.folder)}
					onCreate={() => create(unconnected)}
					isReadOnly={readOnly}
				/>
			);
		}
		// The app runs once it is allowed or asks for nothing, and isn't off; its OK is given on its page in Settings
		if (app.approval.state === 'asks' || app.approval.state === 'off') {
			return <AppWaits app={app} databases={bound} />;
		}
		// A database the block names but this device hasn't connected the app to, as an agent or a sync wrote it
		const named = bound.find(
			(entry) =>
				app.approval.state !== 'needsNothing' && !app.approval.databases.includes(entry.folder)
		);
		if (named != null) {
			return (
				<ConnectNamed
					app={app}
					database={{ folder: named.folder, title: named.name }}
					onConnect={() =>
						void tryOrTell(`Couldn't connect ${app.name}`, () => apps.connect(app.id, named.folder))
					}
					isReadOnly={readOnly}
				/>
			);
		}
		if (read.missing.length > 0) {
			return (
				<SetUp
					app={app}
					block={block}
					missing={read.missing}
					onSetUp={readOnly ? null : onOpenSettings}
				/>
			);
		}
		const env: TFrameEnv = {
			workspace,
			app,
			instance: {
				kind: 'block',
				name: block.name,
				identity,
				id: anchor != null ? blockId(pagePath, anchor) : null
			},
			databases: bound.map((entry) => ({ key: entry.key, folder: entry.folder })),
			readOnly,
			block: { identity, source: () => sourceRef.current, setSource, anchored },
			viewQuery: null,
			view: null,
			pagePath,
			job: null,
			label: block.label
		};
		return (
			<AppFrame
				env={env}
				entry={block.entry}
				fitsContent
				initialHeight={props.height ?? block.height ?? DEFAULT_HEIGHT}
				title={`${app.name}: ${block.label}`}
				changeKey={source}
			/>
		);
	})();

	return (
		<>
			{content}
			{settingsPanel != null ? (
				<BlockSettings
					panel={settingsPanel}
					fields={{
						label: `${block.label} settings`,
						settings: block.settings,
						values: read.values as Record<string, unknown>,
						missing: read.missing,
						databaseOf: (setting) =>
							databaseAt(read.databases[setting.database ?? block.databases[0] ?? '']),
						onChange: setSetting,
						isReadOnly: readOnly
					}}
					onEditYaml={onEdit}
				/>
			) : null}
		</>
	);
};

/**
 * What an editor takes to show the apps' blocks: the registry, the block part, and a key that starts the editor again
 * when the apps' blocks change, since an editor keeps the registry it started with
 */
export function useAppBlocks(): {
	registry: BlockRegistry;
	AppBlock: React.FC<TAppBlockProps>;
	key: string;
} {
	const apps = useApps();
	const { registry, version } = useFeatureState(apps.$registry);
	return { registry, AppBlock, key: `apps-${version}` };
}

const DEFAULT_HEIGHT = 120;

/** "Habits" for `example.habits`, the name a missing app is known by */
function appName(id: string): string {
	const last = id.split('.').at(-1) ?? id;
	return last.charAt(0).toUpperCase() + last.slice(1);
}
