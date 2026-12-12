import React from 'react';
import {
	Badge,
	Button,
	Select,
	SettingLinkRow,
	SettingRow,
	SettingsGroup,
	tryOrTell
} from '@/components';
import { commands, type AppInfo, type AppUses, type JobInfo } from '@/environment';
import { useNow } from '@/hooks';
import { relativeTime } from '@/lib';
import { APP_PART_ICONS, type TAppPartKind } from '@/ui';
import { useWorkspace } from '../workspace';
import { useApps, useDatabases, useFitting, useJobs } from './AppsProvider';
import { newJobs } from './permissions';
import { SettingsFields } from './SettingsFields';

/*
 * What an app adds, on its page in Settings › Apps: one list of its parts, blocks, then database layouts, then jobs,
 * each in its manifest's order, with its kind's glyph and where it shows. A part opens a page of its own, deeper in the
 * section, so Back returns to the app: a block's lists the pages it is on, a layout's the views that show it, both set
 * up where they live; a job's is where it is set up, with how it runs, Run now and Turn off. Rust says what each job
 * needs and decides when it runs; this only shows it. See docs/apps.md.
 */

/** A part of an app as its page's address names it, `job:pull` */
export interface TAppPart {
	kind: TAppPartKind;
	name: string;
}

/** The part `text` names, `null` for one that isn't a part's */
export function parsePart(text: string | null | undefined): TAppPart | null {
	const [kind, name] = (text ?? '').split(':');
	return (kind === 'block' || kind === 'layout' || kind === 'job') && name != null && name !== ''
		? { kind, name }
		: null;
}

interface TPartRow {
	part: TAppPart;
	label: string;
	where: string;
}

/** The app's parts in their list's order, each with where it shows */
function partRows(app: AppInfo): TPartRow[] {
	const manifest = app.manifest;
	return [
		...(manifest?.blocks ?? []).map((block) => ({
			part: { kind: 'block' as const, name: block.name },
			label: block.label,
			where: 'In the / menu'
		})),
		...(manifest?.views ?? []).map((view) => ({
			part: { kind: 'layout' as const, name: view.name },
			label: view.label,
			where: 'In a database’s Layout'
		})),
		...app.jobs.map((job) => ({
			part: { kind: 'job' as const, name: job.name },
			label: job.label,
			where: job.when
		}))
	];
}

/** The label of the app's part, for its page's title */
export function partLabel(app: AppInfo, part: TAppPart): string | null {
	return (
		partRows(app).find((row) => row.part.kind === part.kind && row.part.name === part.name)
			?.label ?? null
	);
}

/** What the app adds, one row per part, which opens the part's page */
export const AddsGroup: React.FC<{ app: AppInfo }> = (props) => {
	const { app } = props;
	const { tabs } = useWorkspace();
	const rows = partRows(app);
	if (rows.length === 0) {
		return null;
	}
	return (
		<SettingsGroup title="Adds">
			{rows.map((row) => {
				const Icon = APP_PART_ICONS[row.part.kind];
				const job = row.part.kind === 'job' ? app.jobs.find((j) => j.name === row.part.name) : null;
				return (
					<SettingLinkRow
						key={`${row.part.kind}:${row.part.name}`}
						data-app-part={`${row.part.kind}:${row.part.name}`}
						data-job={job?.name}
						data-job-state={job?.state}
						label={row.label}
						description={row.where}
						leading={<Icon aria-hidden className="size-icon-base text-muted shrink-0" />}
						trailing={job != null ? <JobBadge app={app} job={job} /> : null}
						onClick={() =>
							tabs.openSettings('apps', { part: `${app.id}/${row.part.kind}:${row.part.name}` })
						}
					/>
				);
			})}
		</SettingsGroup>
	);
};

/** A part's page: where a block or layout is used, or a job's status, actions and own settings */
export const PartPage: React.FC<{ app: AppInfo; part: TAppPart }> = (props) => {
	const { app, part } = props;
	const Icon = APP_PART_ICONS[part.kind];
	const row = partRows(app).find((r) => r.part.kind === part.kind && r.part.name === part.name);
	if (row == null) {
		return (
			<SettingsGroup>
				<SettingRow
					label="This part isn't in the app"
					description="Its app.yaml no longer has it."
				/>
			</SettingsGroup>
		);
	}
	const description =
		part.kind === 'block'
			? app.manifest?.blocks.find((b) => b.name === part.name)?.description
			: part.kind === 'layout'
				? app.manifest?.views.find((v) => v.name === part.name)?.description
				: app.manifest?.jobs.find((j) => j.name === part.name)?.description;
	return (
		<>
			<header
				data-app-part-page={`${part.kind}:${part.name}`}
				className="flex items-start gap-3 px-2.5"
			>
				<Icon aria-hidden className="size-icon-lg text-muted mt-0.5 shrink-0" />
				<div className="flex min-w-0 flex-col gap-1">
					<p className="text-muted text-xs">
						{app.name} · {row.where}
					</p>
					{description != null ? (
						<p className="text-base-content text-sm text-pretty">{capitalized(description)}</p>
					) : null}
				</div>
			</header>
			{part.kind === 'job' ? (
				<JobPart app={app} name={part.name} />
			) : (
				<Uses app={app} part={part} />
			)}
		</>
	);
};

/** Where a block or layout is used: the pages a block is on, the views that show a layout, each a link */
const Uses: React.FC<{ app: AppInfo; part: TAppPart }> = (props) => {
	const { app, part } = props;
	const workspace = useWorkspace();
	const [uses, setUses] = React.useState<AppUses | null>(null);
	React.useEffect(() => {
		let isLive = true;
		void commands.appUses(workspace.root, app.id).then(
			(read) => {
				if (isLive) {
					setUses(read);
				}
			},
			() => undefined
		);
		return () => {
			isLive = false;
		};
	}, [workspace.root, app.id]);
	if (part.kind === 'block') {
		const pages = uses?.blocks[part.name] ?? [];
		return (
			<SettingsGroup
				title="Used on"
				description="Set a block up in its page, from its block menu’s Settings."
			>
				{uses != null && pages.length === 0 ? (
					<SettingRow label="No page yet" description="Type / and its name on a page to add one." />
				) : null}
				{pages.map((path) => (
					<SettingLinkRow
						key={path}
						data-app-use={path}
						label={workspace.tree.titleOf(path)}
						description={path}
						onClick={() => workspace.tabs.open(path)}
					/>
				))}
			</SettingsGroup>
		);
	}
	const views = uses?.layouts[part.name] ?? [];
	return (
		<SettingsGroup
			title="Used by"
			description="Set a layout up in its view, under View settings › Layout."
		>
			{uses != null && views.length === 0 ? (
				<SettingRow
					label="No view yet"
					description="Pick it under Layout in a database view’s settings."
				/>
			) : null}
			{views.map((view) => (
				<SettingLinkRow
					key={`${view.folder}:${view.view}`}
					data-app-use={`${view.folder}:${view.view}`}
					label={`${view.title} › ${view.view}`}
					description={view.folder}
					onClick={() => workspace.tabs.open(view.folder)}
				/>
			))}
		</SettingsGroup>
	);
};

/** A job's page: how it runs with Run now and Turn off, a database of its own to connect, and its own settings */
const JobPart: React.FC<{ app: AppInfo; name: string }> = (props) => {
	const { app, name } = props;
	const job = app.jobs.find((entry) => entry.name === name);
	if (job == null) {
		return null;
	}
	const isAllowed = app.approval.state === 'allowed' || app.approval.state === 'needsNothing';
	const unconnected = job.databases.find(
		(database) => database.folder == null && !database.isShared
	);
	const settings = app.manifest?.jobs.find((entry) => entry.name === job.name)?.settings ?? [];
	return (
		<>
			<SettingsGroup
				title="Runs"
				description="Jobs run in the background while Kioku is open, never while it is closed. Their changes wait in Changes under the app's name."
			>
				<JobRow app={app} job={job} isAllowed={isAllowed} />
				{isAllowed && unconnected != null ? (
					<JobDatabaseRow app={app} job={job} database={unconnected} />
				) : null}
			</SettingsGroup>
			{settings.length > 0 ? (
				<SettingsGroup title="Settings">
					<JobSettings app={app} job={job} isReadOnly={!isAllowed} />
				</SettingsGroup>
			) : null}
		</>
	);
};

const JobRow: React.FC<{ app: AppInfo; job: JobInfo; isAllowed: boolean }> = (props) => {
	const { app, job, isAllowed } = props;
	const apps = useApps();
	const jobs = useJobs();
	const [isRunning, setIsRunning] = React.useState(false);
	const running = isRunning || job.running;
	const runNow = (): void => {
		setIsRunning(true);
		void tryOrTell(`Couldn't run ${job.label}`, () => jobs.runNow(app.id, job.name)).finally(() =>
			setIsRunning(false)
		);
	};
	const setOn = (on: boolean): void =>
		void tryOrTell(`Couldn't turn ${job.label} ${on ? 'on' : 'off'}`, () =>
			apps.setJobOn(app.id, job.name, on)
		);
	const control = (() => {
		if (!isAllowed) {
			return null;
		}
		if (job.state === 'off' || job.state === 'stopped') {
			return (
				<Button variant="default" onClick={() => setOn(true)}>
					Turn on
				</Button>
			);
		}
		return (
			<>
				{job.manual && job.state === 'ready' ? (
					<Button variant="default" isDisabled={running} onClick={runNow}>
						{running ? 'Running…' : 'Run now'}
					</Button>
				) : null}
				<Button variant="ghost" onClick={() => setOn(false)}>
					Turn off
				</Button>
			</>
		);
	})();
	return (
		<SettingRow
			data-job={job.name}
			data-job-state={job.state}
			label={job.label}
			description={<JobLine job={job} isAllowed={isAllowed} />}
		>
			<JobBadge app={app} job={job} />
			{control}
		</SettingRow>
	);
};

/**
 * How the job stands, a word where it doesn't run as it should, or New where an update made it run at times the person
 * didn't allow yet
 */
const JobBadge: React.FC<{ app: AppInfo; job: JobInfo }> = (props) => {
	const { app, job } = props;
	const isAllowed = app.approval.state === 'allowed' || app.approval.state === 'needsNothing';
	if (newJobs(app).includes(job.name)) {
		return (
			<Badge variant="tint" color="warning">
				New
			</Badge>
		);
	}
	if (!isAllowed) {
		return null;
	}
	switch (job.state) {
		case 'needsSetup':
			return (
				<Badge variant="tint" color="warning">
					Set up
				</Badge>
			);
		case 'stopped':
			return (
				<Badge variant="tint" color="error">
					Turned off
				</Badge>
			);
		case 'off':
			return <Badge variant="tint">Off</Badge>;
		default:
			return null;
	}
};

/** When the job runs, then how its last run went, or what it waits for */
const JobLine: React.FC<{ job: JobInfo; isAllowed: boolean }> = (props) => {
	const { job, isAllowed } = props;
	const now = useNow(30_000);
	const last =
		job.last == null
			? 'It hasn’t run yet.'
			: `${job.last.ok ? 'Last ran' : 'Last run failed'} ${relativeTime(job.last.at ?? now, now)}: ${job.last.message}`;
	const waits = !isAllowed
		? 'It runs once you allow the app.'
		: job.state === 'needsSetup'
			? `It waits for ${listWords(job.missing.map((label) => label.toLowerCase()))}.`
			: null;
	return (
		<span className="flex flex-col">
			<span>{job.when}.</span>
			<span data-job-last="" className={job.last?.ok === false ? 'text-error' : undefined}>
				{waits ?? last}
			</span>
		</span>
	);
};

/** A database of the job's own, until the person connects one: those that fit, or one made from the app's template */
const JobDatabaseRow: React.FC<{
	app: AppInfo;
	job: JobInfo;
	database: JobInfo['databases'][number];
}> = (props) => {
	const { app, job, database } = props;
	const apps = useApps();
	const workspace = useWorkspace();
	const databases = useDatabases();
	const fitting = useFitting(app.id);
	const options = (fitting?.[database.key] ?? []).map((folder) => ({
		value: folder,
		label: databases?.find((entry) => entry.folder === folder)?.title ?? folder
	}));
	const connect = (folder: string): void =>
		void tryOrTell(`Couldn't connect ${app.name}`, () =>
			apps.connectJob(app.id, job.name, database.key, folder)
		);
	const create = (): void =>
		void tryOrTell(`Couldn't make “${database.label}”`, async () => {
			const folder = await commands.createAppDatabase(workspace.root, app.id, database.key);
			await apps.connectJob(app.id, job.name, database.key, folder);
		});
	return (
		<SettingRow
			data-job-database={database.key}
			label={database.label}
			description={`The database ${job.label} works with`}
		>
			{options.length > 0 ? (
				<Select
					kind="dropdown"
					label={database.label}
					value={null}
					placeholder="Choose a database"
					options={options}
					onValueChange={connect}
				/>
			) : null}
			<Button variant="default" onClick={create}>
				New database
			</Button>
		</SettingRow>
	);
};

/** The job's own settings, as the app's shared ones and a block's show theirs */
const JobSettings: React.FC<{ app: AppInfo; job: JobInfo; isReadOnly: boolean }> = (props) => {
	const { app, job, isReadOnly } = props;
	const apps = useApps();
	const databases = useDatabases();
	const settings = app.manifest?.jobs.find((entry) => entry.name === job.name)?.settings ?? [];
	const values = (job.settings ?? {}) as Record<string, unknown>;
	const own = Object.fromEntries(
		Object.entries(values).filter(([key]) => settings.some((setting) => setting.key === key))
	);
	const setSetting = (key: string, value: unknown): void => {
		const rest = Object.fromEntries(Object.entries(own).filter(([known]) => known !== key));
		void tryOrTell("Couldn't change the setting", () =>
			apps.setJobSettings(app.id, job.name, value == null ? rest : { ...rest, [key]: value })
		);
	};
	return (
		<SettingsFields
			look="form"
			settings={settings}
			values={values}
			databaseOf={(setting) => {
				const key = setting.database ?? job.databases[0]?.key;
				const folder = job.databases.find((entry) => entry.key === key)?.folder;
				return databases?.find((entry) => entry.folder === folder) ?? null;
			}}
			onChange={setSetting}
			isReadOnly={isReadOnly}
			missing={settings
				.filter((setting) => job.missing.includes(setting.label))
				.map((setting) => setting.key)}
		/>
	);
};

/** "a", "a and b", "a, b and c" */
function listWords(words: readonly string[]): string {
	return words.length <= 1
		? (words[0] ?? '')
		: `${words.slice(0, -1).join(', ')} and ${words.at(-1) ?? ''}`;
}

function capitalized(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}
