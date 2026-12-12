import React from 'react';
import { AppWindowIcon, Button, Card, cn, type TIcon } from '@/components';
import type { AppBlock, AppInfo, Database, DatabaseShape } from '@/environment';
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
	const { app, databases } = props;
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
					apps.review(app.id, databases);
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
	/** The databases the block or view is connected to, which Allow on the app's page covers too */
	databases: readonly TReviewedDatabase[];
}

/**
 * A block not connected to a database it needs yet: the workspace's databases that fit its shape, one click each, as
 * Notion's linked view asks for its source, and Create, which makes one from the app's template, the button to press
 * when none fits.
 * Connecting allows the app that database. A block of several databases asks for each in turn.
 */
export const ConnectDatabase: React.FC<TConnectDatabaseProps> = (props) => {
	const { app, shape, gone, databases, onConnect, onCreate, isReadOnly } = props;
	const fitting = databases ?? [];
	const types = shape.properties.map((p) => p.type.replace('_', '-'));
	const needs =
		types.length <= 1
			? (types[0] ?? '')
			: `${types.slice(0, -1).join(', ')} and ${types.at(-1) ?? ''}`;
	const what = `${shape.label.toLowerCase()}, a database with ${needs} properties`;
	return (
		<AppNotice
			mark={<AppMark app={app} size="large" />}
			title={`Connect ${app.name} to a database`}
			label={`Connect ${app.name}`}
			why={
				databases == null
					? 'Looking for databases…'
					: gone != null
						? `${gone} isn't there any more. Pick another ${what}, or make one.`
						: fitting.length === 0
							? `It needs ${what}. None fits yet, so Kioku can make one.`
							: `Pick your ${what}, or make one.`
			}
		>
			{isReadOnly || databases == null ? null : (
				<>
					{fitting.map((database) => (
						<Button key={database.folder} variant="default" onClick={() => onConnect(database)}>
							{database.title}
						</Button>
					))}
					<Button
						variant="default"
						intent={fitting.length === 0 ? 'primary' : undefined}
						onClick={onCreate}
					>
						Create “{shape.label}”
					</Button>
				</>
			)}
		</AppNotice>
	);
};

interface TConnectDatabaseProps {
	app: AppInfo;
	shape: DatabaseShape;
	/** The folder the block names that isn't a database any more, `null` for a block that names none */
	gone: string | null;
	/** The databases that fit the shape, `null` while they load */
	databases: readonly Database[] | null;
	onConnect: (database: Database) => void;
	/** Makes a database from the shape's template and connects it */
	onCreate: () => void;
	isReadOnly: boolean;
}

/**
 * A block with a required setting the person hasn't set: one line saying what it waits for, with Set up, which opens
 * its Settings ›, or the app's page for a setting the app's parts share, rather than an error from its page
 */
export const SetUp: React.FC<TSetUpProps> = (props) => {
	const { app, block, missing, shared = [], onSetUp } = props;
	const labels =
		shared.length > 0
			? shared.map((label) => label.toLowerCase())
			: missing.map(
					(key) => block.settings.find((setting) => setting.key === key)?.label.toLowerCase() ?? key
				);
	const list =
		labels.length <= 1
			? (labels[0] ?? '')
			: `${labels.slice(0, -1).join(', ')} and ${labels.at(-1) ?? ''}`;
	return (
		<AppNotice
			mark={<AppMark app={app} size="large" />}
			title={block.label}
			label={`Set up ${block.label}`}
			why={
				shared.length > 0
					? `Set ${app.name}'s ${list} on its page to show it.`
					: `Choose its ${list} to show it.`
			}
			isInline
		>
			{onSetUp != null ? (
				<Button variant="default" onClick={onSetUp}>
					Set up
				</Button>
			) : null}
		</AppNotice>
	);
};

interface TSetUpProps {
	app: AppInfo;
	block: AppBlock;
	/** The keys of the required settings without a value */
	missing: readonly string[];
	/** The labels of the required settings the app's parts share without a value, which the app's page sets */
	shared?: readonly string[];
	/** Opens its Settings, `null` where the page can't be changed */
	onSetUp: (() => void) | null;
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
