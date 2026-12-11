import React from 'react';
import { AppWindowIcon, Button, Card, cn, tryOrTell, type TIcon } from '@/components';
import type { AppInfo, Database, DatabaseShape } from '@/environment';
import { blockIcon, isBlockIcon } from '../editor';
import { useApps } from './AppsProvider';
import { newPermissionLines, type TPermissionLine } from './permissions';

/*
 * What an app's block or view shows in its place while the app doesn't run: one card, the app's mark beside what is
 * missing and the action that fixes it, the same for every state, as Notion's embeds wait for a click.
 */

/** An app's mark: its icon from the editor's set, else an app window */
export function appIcon(icon: string | null | undefined): TIcon {
	return icon != null && isBlockIcon(icon) ? blockIcon(icon) : AppWindowIcon;
}

export const AppNotice: React.FC<TAppNoticeProps> = (props) => {
	const { icon: Icon, title, why, tone = 'neutral', children, label } = props;
	return (
		<Card
			role="group"
			aria-label={label ?? title}
			data-app-notice={tone}
			className="kioku-app-notice my-1 gap-3 p-4"
			contentEditable={false}
		>
			<div className="flex items-start gap-3">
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
				<div className="flex min-w-0 flex-col gap-0.5">
					<span className="text-base-content text-sm font-medium">{title}</span>
					{why != null ? <div className="text-muted text-sm">{why}</div> : null}
				</div>
			</div>
			{children != null ? (
				<div className="flex flex-wrap items-center gap-2 pl-12">{children}</div>
			) : null}
		</Card>
	);
};

interface TAppNoticeProps {
	icon: TIcon;
	title: string;
	why?: React.ReactNode;
	tone?: 'neutral' | 'error';
	/** Its name for assistive tech and tests, the title by default */
	label?: string;
	/** What fixes it, buttons */
	children?: React.ReactNode;
}

/**
 * The card that asks to allow an app on this device, in its block's or view's place: what it will do, one line per
 * permission with the developer's reason, and Allow or Not now. It asks the first time, when an update widens what the
 * app may do or its code arrives from outside this device, and when a block is connected to a database it wasn't
 * allowed. Allow keeps the database it is connected to with the app's approval.
 */
export const ApprovalCard: React.FC<TApprovalCardProps> = (props) => {
	const { app, database, onNotNow } = props;
	const apps = useApps();
	const [isAllowing, setIsAllowing] = React.useState(false);
	const shapeOf = (key: string): DatabaseShape | undefined =>
		app.manifest?.databases.find((shape) => shape.key === key);
	const isNewDatabase =
		app.approval.state !== 'asks' &&
		database != null &&
		!app.approval.databases.includes(database.folder);
	const lines = isNewDatabase
		? databaseLines(app, database)
		: newPermissionLines(app, (key) =>
				database != null && database.key === key ? database.name : (shapeOf(key)?.label ?? null)
			);
	const title =
		app.approval.why === 'widened'
			? `${app.name} was updated and asks for more`
			: app.approval.why === 'updated'
				? `${app.name} changed since you allowed it`
				: isNewDatabase
					? `Let ${app.name} use ${database.name}?`
					: `Allow ${app.name} on this device?`;
	const allow = (): void => {
		setIsAllowing(true);
		const databases = [
			...new Set([...app.approval.databases, ...(database != null ? [database.folder] : [])])
		];
		void tryOrTell(`Couldn't allow ${app.name}`, () => apps.allow(app.id, databases)).finally(() =>
			setIsAllowing(false)
		);
	};
	return (
		<AppNotice
			icon={appIcon(app.manifest?.icon)}
			title={title}
			label={`Allow ${app.name}`}
			why={
				<div className="flex flex-col gap-2 pt-1">
					{lines.length > 0 ? (
						<ul className="flex flex-col gap-1.5">
							{lines.map((line) => (
								<PermissionItem key={`${line.kind}:${line.keys.join(',')}`} line={line} />
							))}
						</ul>
					) : (
						<span>Its files changed outside Kioku. Allow it to run them.</span>
					)}
					<span className="text-faint text-xs">
						Only on this device. You can revoke it in Settings › Apps.
					</span>
				</div>
			}
		>
			<Button variant="default" intent="primary" isDisabled={isAllowing} onClick={allow}>
				Allow
			</Button>
			<Button variant="default" onClick={onNotNow}>
				Not now
			</Button>
		</AppNotice>
	);
};

interface TApprovalCardProps {
	app: AppInfo;
	/** The database the block or view is connected to, with the shape's key it fills */
	database: { folder: string; key: string; name: string } | null;
	onNotNow: () => void;
}

/** One permission: what it does, bold where it reaches, and why, under it */
export const PermissionItem: React.FC<{ line: TPermissionLine }> = (props) => {
	const { line } = props;
	return (
		<li className="flex flex-col">
			<span className="text-base-content">
				{line.text} <strong className="font-medium">{line.subject}</strong>
			</span>
			{line.reason !== '' ? <span className="text-muted text-xs">{line.reason}</span> : null}
		</li>
	);
};

/** The lines for a database the app wasn't allowed yet: its permissions on that database's key */
function databaseLines(
	app: AppInfo,
	database: { folder: string; key: string; name: string }
): TPermissionLine[] {
	return (app.manifest?.permissions ?? [])
		.filter((permission) => permission.kind === 'database' && permission.database === database.key)
		.map((permission) => ({
			keys: permission.can.map((access) => `database:${database.key}:${access}`),
			text: `${permission.can.includes('update') || permission.can.includes('create') ? 'Reads and changes' : 'Reads'} rows in`,
			subject: database.name,
			reason: permission.reason,
			kind: 'database' as const
		}));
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
			icon={appIcon(app.manifest?.icon)}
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
