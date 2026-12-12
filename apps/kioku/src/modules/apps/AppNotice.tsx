import React from 'react';
import { AppWindowIcon, Button, Card, cn, type TIcon } from '@/components';
import type { AppInfo, Database, DatabaseShape } from '@/environment';
import { useWorkspace } from '../workspace';
import { AppMark } from './AppMark';
import type { TReviewedDatabase } from './AppsCx';
import { useApps } from './AppsProvider';

/*
 * What an app's block or view shows in its place while the app doesn't run: one card, the app's mark beside what is
 * missing and the action that fixes it, the same for every state, as Notion's embeds wait for a click.
 */

export const AppNotice: React.FC<TAppNoticeProps> = (props) => {
	const { icon: Icon = AppWindowIcon, mark, title, why, tone = 'neutral', children, label } = props;
	const { isInline = false } = props;
	return (
		<Card
			role="group"
			aria-label={label ?? title}
			data-app-notice={tone}
			className={cn('kioku-app-notice my-1', isInline ? 'px-3 py-2.5' : 'gap-3 p-4')}
			contentEditable={false}
		>
			<div className={cn('flex gap-3', isInline ? 'items-center' : 'items-start')}>
				{mark ?? (
					<span
						aria-hidden
						// size: the app's mark on a tile, as a waiting embed shows its site's
						className={cn(
							'bg-base-200 text-muted grid size-9 shrink-0 place-items-center rounded-(--radius-card) [&>svg]:size-5',
							tone === 'error' && 'text-error'
						)}
					>
						<Icon />
					</span>
				)}
				<div className="flex min-w-0 flex-1 flex-col gap-0.5">
					<span className="text-base-content text-sm font-medium">{title}</span>
					{why != null ? <div className="text-muted text-sm">{why}</div> : null}
				</div>
				{isInline && children != null ? (
					<div className="flex shrink-0 items-center gap-2">{children}</div>
				) : null}
			</div>
			{!isInline && children != null ? (
				<div className="flex flex-wrap items-center gap-2 pl-12">{children}</div>
			) : null}
		</Card>
	);
};

interface TAppNoticeProps {
	/** The mark on its tile, an app window by default */
	icon?: TIcon;
	/** The app's own mark in place of `icon` */
	mark?: React.ReactNode;
	/** Its action at the line's end rather than under it, for a short line */
	isInline?: boolean;
	title: string;
	why?: React.ReactNode;
	tone?: 'neutral' | 'error';
	/** Its name for assistive tech and tests, the title by default */
	label?: string;
	/** What fixes it, buttons */
	children?: React.ReactNode;
}

/**
 * An app's block or view while the app waits on this device, for the person's OK or because they turned it off: one
 * compact line, the app's mark and name and why it waits, with Review app, which opens the app's page in Settings ›
 * Apps, where it is allowed. Nothing in the block allows anything, so the OK is given where the app is managed, as
 * Shopify's and Notion's are. The database the block or view is connected to goes along, so Allow there covers it.
 */
export const AppWaits: React.FC<TAppWaitsProps> = (props) => {
	const { app, database } = props;
	const apps = useApps();
	const { tabs } = useWorkspace();
	const isOff = app.approval.state === 'off';
	return (
		<AppNotice
			mark={<AppMark app={app} size="large" />}
			title={app.name}
			label={`${app.name} waits`}
			why={isOff ? 'Turned off on this device' : 'Needs your OK on this device'}
			isInline
		>
			<Button
				variant="default"
				onClick={() => {
					apps.review(app.id, database);
					tabs.openSettings('apps', { part: app.id });
				}}
			>
				Review app
			</Button>
		</AppNotice>
	);
};

interface TAppWaitsProps {
	app: AppInfo;
	/** The database the block or view is connected to, which Allow on the app's page covers too */
	database: TReviewedDatabase | null;
}

/**
 * A block not connected to a database yet: the workspace's databases with every property type its shape needs, one
 * click each, as Notion's linked view asks for its source. Connecting allows the app that database.
 */
export const ConnectDatabase: React.FC<TConnectDatabaseProps> = (props) => {
	const { app, shape, databases, onConnect, isReadOnly } = props;
	const fitting = databases ?? [];
	const needs =
		shape.properties.length <= 1
			? (shape.properties[0] ?? '')
			: `${shape.properties.slice(0, -1).join(', ')} and ${shape.properties.at(-1) ?? ''}`;
	return (
		<AppNotice
			mark={<AppMark app={app} size="large" />}
			title={`Connect ${app.name} to a database`}
			label={`Connect ${app.name}`}
			why={
				databases == null
					? 'Looking for databases…'
					: fitting.length === 0
						? `It needs ${shape.label.toLowerCase()}: a database with ${needs} properties. Add one, then connect it here.`
						: `It shows ${shape.label.toLowerCase()}: a database with ${needs} properties. Pick one.`
			}
		>
			{isReadOnly
				? null
				: fitting.map((database) => (
						<Button key={database.folder} variant="default" onClick={() => onConnect(database)}>
							{database.title}
						</Button>
					))}
		</AppNotice>
	);
};

interface TConnectDatabaseProps {
	app: AppInfo;
	shape: DatabaseShape;
	/** The databases that fit the shape, `null` while they load */
	databases: readonly Database[] | null;
	onConnect: (database: Database) => void;
	isReadOnly: boolean;
}

/**
 * A block or view that names a database the app isn't connected to on this device, as an agent or a sync wrote it:
 * Connect, the person's click, is the consent, as picking the database is
 */
export const ConnectNamed: React.FC<TConnectNamedProps> = (props) => {
	const { app, database, onConnect, isReadOnly } = props;
	return (
		<AppNotice
			mark={<AppMark app={app} size="large" />}
			title={`Connect ${app.name} to ${database.title}?`}
			label={`Connect ${app.name}`}
			why={`This names ${database.title}, which ${app.name} isn't connected to on this device yet.`}
		>
			{isReadOnly ? null : (
				<Button variant="default" intent="primary" onClick={onConnect}>
					Connect
				</Button>
			)}
		</AppNotice>
	);
};

interface TConnectNamedProps {
	app: AppInfo;
	database: Pick<Database, 'folder' | 'title'>;
	onConnect: () => void;
	isReadOnly: boolean;
}
