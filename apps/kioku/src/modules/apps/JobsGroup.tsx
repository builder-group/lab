import React from 'react';
import { Badge, Button, Input, Select, SettingRow, SettingsGroup, tryOrTell } from '@/components';
import { commands, openLink, type AppInfo, type JobInfo } from '@/environment';
import { useNow } from '@/hooks';
import { relativeTime } from '@/lib';
import { useWorkspace } from '../workspace';
import { useApps, useDatabases, useFitting, useJobs } from './AppsProvider';
import { SettingsFields } from './SettingsFields';
import { SettingsPopover } from './SettingsPopover';

/*
 * The app's jobs and secrets on its page, the one place a person sets them up and sees how they run, as a Mac app's
 * Login Items and a browser extension's options are: each job with when it runs, how its last run went, Run now and
 * Turn off; each secret with a field whose value stays on this device. Rust says what each job needs and decides
 * when it runs; this only shows it. See docs/apps.md.
 */

/** Each job of the app with when it runs, its last run, and what sets it up or runs it */
export const JobsGroup: React.FC<{ app: AppInfo }> = (props) => {
	const { app } = props;
	if (app.jobs.length === 0) {
		return null;
	}
	return (
		<SettingsGroup
			title="Jobs"
			description="Jobs run in the background while Kioku is open, never while it is closed. Their changes wait in Changes under the app's name."
		>
			{app.jobs.map((job) => (
				<JobRow key={job.name} app={app} job={job} />
			))}
		</SettingsGroup>
	);
};

const JobRow: React.FC<{ app: AppInfo; job: JobInfo }> = (props) => {
	const { app, job } = props;
	const apps = useApps();
	const jobs = useJobs();
	const [isRunning, setIsRunning] = React.useState(false);
	const [isSettingsOpen, setIsSettingsOpen] = React.useState(false);
	const settingsRef = React.useRef<HTMLDivElement>(null);
	const manifestJob = app.manifest?.jobs.find((entry) => entry.name === job.name);
	const isAllowed = app.approval.state === 'allowed' || app.approval.state === 'needsNothing';
	const unconnected = job.databases.find((database) => database.folder == null);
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
		<>
			<SettingRow
				data-job={job.name}
				data-job-state={job.state}
				label={job.label}
				description={<JobLine job={job} isAllowed={isAllowed} />}
			>
				<div className="flex items-center gap-2">
					<JobBadge job={job} isAllowed={isAllowed} />
					{control}
				</div>
			</SettingRow>
			{isAllowed && unconnected != null ? (
				<JobDatabaseRow app={app} job={job} database={unconnected} />
			) : null}
			{isAllowed && manifestJob != null && manifestJob.settings.length > 0 ? (
				<SettingRow label="Settings" description={`What ${job.label} works with`}>
					<div ref={settingsRef}>
						<Button variant="default" onClick={() => setIsSettingsOpen(true)}>
							{job.missing.length > 0 ? 'Set up' : 'Change'}
						</Button>
					</div>
					<SettingsPopover
						anchor={settingsRef}
						label={`${job.label} settings`}
						isOpen={isSettingsOpen}
						onOpenChange={setIsSettingsOpen}
					>
						<JobSettings app={app} job={job} />
					</SettingsPopover>
				</SettingRow>
			) : null}
		</>
	);
};

/** How the job stands, a word beside its name where it doesn't run as it should */
const JobBadge: React.FC<{ job: JobInfo; isAllowed: boolean }> = (props) => {
	const { job, isAllowed } = props;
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

/** The database a job writes to, until the person connects one: those that fit, or one made from the app's template */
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
			<div className="flex items-center gap-2">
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
			</div>
		</SettingRow>
	);
};

/** The job's settings, the fields its manifest declares, as a block's Settings shows them */
const JobSettings: React.FC<{ app: AppInfo; job: JobInfo }> = (props) => {
	const { app, job } = props;
	const apps = useApps();
	const databases = useDatabases();
	const settings = app.manifest?.jobs.find((entry) => entry.name === job.name)?.settings ?? [];
	const values = (job.settings ?? {}) as Record<string, unknown>;
	const setSetting = (key: string, value: unknown): void => {
		const rest = Object.fromEntries(Object.entries(values).filter(([known]) => known !== key));
		void tryOrTell("Couldn't change the setting", () =>
			apps.setJobSettings(app.id, job.name, value == null ? rest : { ...rest, [key]: value })
		);
	};
	return (
		<SettingsFields
			settings={settings}
			values={values}
			databaseOf={(setting) => {
				const key = setting.database ?? job.databases[0]?.key;
				const folder = job.databases.find((entry) => entry.key === key)?.folder;
				return databases?.find((entry) => entry.folder === folder) ?? null;
			}}
			onChange={setSetting}
			isReadOnly={false}
			missing={settings
				.filter((setting) => job.missing.includes(setting.label))
				.map((setting) => setting.key)}
		/>
	);
};

/**
 * The app's secrets, such as an API token, each a field whose value stays on this device: in the app's state in
 * Kioku's own folder, never in the workspace, its versions or sync. Rust puts it into the app's requests to the
 * secret's own site; the app never sees it.
 */
export const SecretsGroup: React.FC<{ app: AppInfo }> = (props) => {
	const { app } = props;
	if (app.secrets.length === 0) {
		return null;
	}
	return (
		<SettingsGroup
			title="Secrets"
			description={`Kept on this device only. ${app.name} sends them to their site but can't read them.`}
		>
			{app.secrets.map((secret) => (
				<SecretRow key={secret.name} app={app} secret={secret} />
			))}
		</SettingsGroup>
	);
};

const SecretRow: React.FC<{ app: AppInfo; secret: AppInfo['secrets'][number] }> = (props) => {
	const { app, secret } = props;
	const apps = useApps();
	const [draft, setDraft] = React.useState('');
	const host = hostOf(secret.origin);
	const save = (): void => {
		const value = draft.trim();
		if (value === '') {
			return;
		}
		void tryOrTell(`Couldn't keep the ${secret.label.toLowerCase()}`, async () => {
			await apps.setSecret(app.id, secret.name, value);
			setDraft('');
		});
	};
	const clear = (): void =>
		void tryOrTell(`Couldn't clear the ${secret.label.toLowerCase()}`, () =>
			apps.setSecret(app.id, secret.name, null)
		);
	return (
		<SettingRow
			data-secret={secret.name}
			data-secret-set={secret.isSet ? '' : undefined}
			label={secret.label}
			description={
				<span className="flex flex-col items-start">
					<span>Sent only to {host}.</span>
					{secret.help != null ? (
						<Button
							variant="link"
							className="h-auto px-0"
							onClick={() => openLink('url', secret.help ?? '')}
						>
							How to get one
						</Button>
					) : null}
				</span>
			}
		>
			{secret.isSet ? (
				<div className="flex items-center gap-2">
					<span className="text-muted text-sm">Set</span>
					<Button variant="default" onClick={clear}>
						Clear
					</Button>
				</div>
			) : (
				<form
					className="flex items-center gap-2"
					onSubmit={(event) => {
						event.preventDefault();
						save();
					}}
				>
					<Input
						type="password"
						autoComplete="off"
						aria-label={secret.label}
						placeholder="Paste here"
						font="mono"
						className="w-48"
						value={draft}
						onChange={(event) => setDraft(event.target.value)}
					/>
					<Button type="submit" variant="default" isDisabled={draft.trim() === ''}>
						Save
					</Button>
				</form>
			)}
		</SettingRow>
	);
};

function hostOf(origin: string): string {
	try {
		return new URL(origin).host;
	} catch {
		return origin;
	}
}

/** "a", "a and b", "a, b and c" */
function listWords(words: readonly string[]): string {
	return words.length <= 1
		? (words[0] ?? '')
		: `${words.slice(0, -1).join(', ')} and ${words.at(-1) ?? ''}`;
}
