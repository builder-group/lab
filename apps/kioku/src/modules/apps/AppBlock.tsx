import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, CircleAlertIcon, ShapesIcon, tryOrTell } from '@/components';
import { commands, type AppBlockData, type AppInfo, type Database } from '@/environment';
import type { BlockRegistry, TAppBlockProps } from '../editor';
import { useWorkspace } from '../workspace';
import { AppFrame } from './AppFrame';
import { AppNotice, AppWaits, ConnectDatabase, ConnectNamed } from './AppNotice';
import { fitsShape, useApp, useApps, useDatabases } from './AppsProvider';
import { blockId, type TFrameEnv } from './host-api';

/**
 * An app's block on a page, what the editor shows in a ` ```owner.app.block@1 ` fence's place: the app's page in its
 * frame once the app is there, set up and allowed, else the one card that says what is missing and fixes it. The
 * fence's YAML is the block's data; its `database:` the person's choice of database, which only their click sets.
 */
export const AppBlock: React.FC<TAppBlockProps> = (props) => {
	const { identity, source, readOnly, onEdit } = props;
	const apps = useApps();
	const { appId } = apps.blockOf(identity);
	const app = useApp(appId);
	const workspace = useWorkspace();
	const [read, setRead] = React.useState<{ source: string; data: AppBlockData } | null>(null);
	React.useEffect(() => {
		let isLive = true;
		void commands
			.readAppBlock(workspace.root, source)
			.then((data) => isLive && setRead({ source, data }))
			.catch(() => {});
		return () => {
			isLive = false;
		};
	}, [workspace.root, source]);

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
	if (read == null || read.source !== source) {
		return (
			<div
				className="kioku-app-frame"
				style={{ height: block.height ?? DEFAULT_HEIGHT }}
				aria-busy
			/>
		);
	}
	return <ConnectedBlock {...props} app={app} block={block} read={read.data} />;
};

/** A block whose app is there and reads: connected, allowed, then running */
const ConnectedBlock: React.FC<
	TAppBlockProps & {
		app: AppInfo;
		block: NonNullable<ReturnType<ReturnType<typeof useApps>['blockOf']>['block']>;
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
		anchored
	} = props;
	const workspace = useWorkspace();
	const apps = useApps();
	const databases = useDatabases();
	const shape = app.manifest?.databases.find((entry) => entry.key === block.database) ?? null;
	const database =
		read.database != null
			? (databases?.find((entry) => entry.folder === read.database) ?? null)
			: null;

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

	const connect = (picked: Database): void => {
		void tryOrTell(`Couldn't connect ${app.name}`, async () => {
			await apps.connect(app.id, picked.folder);
			setSource(
				await commands.withAppBlock(workspace.root, sourceRef.current, picked.folder, read.data)
			);
		});
	};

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
	if (shape != null && read.database == null) {
		return (
			<ConnectDatabase
				app={app}
				shape={shape}
				databases={databases?.filter((entry) => fitsShape(entry, shape)) ?? null}
				onConnect={connect}
				isReadOnly={readOnly}
			/>
		);
	}
	if (shape != null && databases != null && database == null) {
		return (
			<ConnectDatabase
				app={app}
				shape={{ ...shape, label: `${shape.label} (${read.database ?? ''} isn't there)` }}
				databases={databases.filter((entry) => fitsShape(entry, shape))}
				onConnect={connect}
				isReadOnly={readOnly}
			/>
		);
	}
	const bound =
		shape != null && database != null
			? { folder: database.folder, key: shape.key, name: database.title }
			: null;

	// The app runs once it is allowed or asks for nothing, and isn't off; its OK is given on its page in Settings
	if (app.approval.state === 'asks' || app.approval.state === 'off') {
		return <AppWaits app={app} database={bound} />;
	}
	// A database the block names but this device hasn't connected the app to, as an agent or a sync wrote it
	if (
		bound != null &&
		database != null &&
		app.approval.state !== 'needsNothing' &&
		!app.approval.databases.includes(bound.folder)
	) {
		return (
			<ConnectNamed
				app={app}
				database={database}
				onConnect={() =>
					void tryOrTell(`Couldn't connect ${app.name}`, () => apps.connect(app.id, bound.folder))
				}
				isReadOnly={readOnly}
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
		database: bound != null ? { folder: bound.folder, key: bound.key } : null,
		readOnly,
		block: { source: () => sourceRef.current, setSource, anchored },
		viewQuery: null,
		pagePath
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
