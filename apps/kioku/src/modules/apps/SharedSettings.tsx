import React from 'react';
import {
	Button,
	Input,
	LockIcon,
	Select,
	SettingRow,
	SettingsGroup,
	tryOrTell
} from '@/components';
import { commands, openLink, type AppInfo, type AppSetting } from '@/environment';
import { useWorkspace } from '../workspace';
import { useApps, useDatabases, useFitting } from './AppsProvider';
import { SettingsFields } from './SettingsFields';

/*
 * The settings an app's parts share, set once on its page for every block and job: the databases it works with,
 * values its manifest declares, and its secrets, such as an API token, whose value stays on this Mac. A part's own
 * settings are set where the part lives. Rust keeps the values on the device and says what is missing; this only
 * draws them, with the one settings editor. See docs/apps.md.
 */

export const SharedSettings: React.FC<{ app: AppInfo }> = (props) => {
	const { app } = props;
	const apps = useApps();
	const databases = useDatabases();
	const settings = app.manifest?.settings ?? [];
	if (settings.length === 0) {
		return null;
	}
	const values = (app.settings ?? {}) as Record<string, unknown>;
	const isAllowed = app.approval.state !== 'asks' && app.problems.length === 0;
	return (
		<SettingsGroup title="Settings">
			<SettingsFields
				look="form"
				settings={settings}
				values={values}
				databaseOf={(setting) => {
					const folder = values[setting.database ?? ''];
					return databases?.find((entry) => entry.folder === folder) ?? null;
				}}
				onChange={(key, value) =>
					void tryOrTell("Couldn't change the setting", () => apps.setSetting(app.id, key, value))
				}
				isReadOnly={!isAllowed}
				missing={settings
					.filter((setting) => app.missingSettings.includes(setting.label))
					.map((setting) => setting.key)}
				custom={(setting) => {
					if (setting.type === 'database') {
						return (
							<DatabaseRow
								app={app}
								setting={setting}
								folder={
									typeof values[setting.key] === 'string' ? (values[setting.key] as string) : null
								}
								isReadOnly={!isAllowed}
							/>
						);
					}
					if (setting.type === 'secret') {
						return <SecretRow app={app} setting={setting} />;
					}
					return null;
				}}
			/>
		</SettingsGroup>
	);
};

/** A database the app's parts share: those of its shape to pick from, or one made from the app's template */
const DatabaseRow: React.FC<{
	app: AppInfo;
	setting: AppSetting;
	folder: string | null;
	isReadOnly: boolean;
}> = (props) => {
	const { app, setting, folder, isReadOnly } = props;
	const apps = useApps();
	const workspace = useWorkspace();
	const databases = useDatabases();
	const fitting = useFitting(app.id);
	const titleOf = (at: string): string =>
		databases?.find((entry) => entry.folder === at)?.title ?? at;
	const options = [
		...new Set([...(folder != null ? [folder] : []), ...(fitting?.[setting.key] ?? [])])
	].map((at) => ({ value: at, label: titleOf(at) }));
	const set = (picked: string): void =>
		void tryOrTell(`Couldn't connect ${app.name}`, () =>
			apps.setSetting(app.id, setting.key, picked)
		);
	const create = (): void =>
		void tryOrTell(`Couldn't make “${setting.label}”`, async () => {
			const made = await commands.createAppDatabase(workspace.root, app.id, setting.key);
			await apps.setSetting(app.id, setting.key, made);
		});
	return (
		<SettingRow
			data-setting-row={setting.key}
			data-missing={folder == null ? '' : undefined}
			label={setting.label}
			help={setting.description ?? undefined}
		>
			{options.length > 0 ? (
				<Select
					kind="dropdown"
					label={setting.label}
					value={folder}
					placeholder="Choose a database"
					options={options}
					onValueChange={set}
					isDisabled={isReadOnly}
				/>
			) : null}
			{folder == null ? (
				<Button variant="default" isDisabled={isReadOnly} onClick={create}>
					New database
				</Button>
			) : null}
		</SettingRow>
	);
};

/**
 * A secret, such as an API token: a password field with a lock, whose value is kept in the app's state in Kioku's own
 * folder on this Mac, never in the workspace, its versions or sync. Rust puts it into the app's requests to the
 * secret's own site; the app never sees it, and the field never shows it again.
 */
const SecretRow: React.FC<{ app: AppInfo; setting: AppSetting }> = (props) => {
	const { app, setting } = props;
	const apps = useApps();
	const [draft, setDraft] = React.useState('');
	const secret = app.secrets.find((entry) => entry.name === setting.key);
	const host = hostOf(setting.origin ?? '');
	const save = (): void => {
		const value = draft.trim();
		if (value === '') {
			return;
		}
		void tryOrTell(`Couldn't keep the ${setting.label.toLowerCase()}`, async () => {
			await apps.setSecret(app.id, setting.key, value);
			setDraft('');
		});
	};
	const clear = (): void =>
		void tryOrTell(`Couldn't clear the ${setting.label.toLowerCase()}`, () =>
			apps.setSecret(app.id, setting.key, null)
		);
	const isSet = secret?.isSet === true;
	return (
		<SettingRow
			data-secret={setting.key}
			data-secret-set={isSet ? '' : undefined}
			label={setting.label}
			help={`Kept on this Mac only, never in the workspace or its sync. ${app.name} sends it to ${host} and can't read it.${setting.description != null ? ` ${setting.description}` : ''}`}
			description={
				!isSet && setting.help != null ? (
					<Button
						variant="link"
						className="h-auto px-0"
						onClick={() => openLink('url', setting.help ?? '')}
					>
						How to get one
					</Button>
				) : undefined
			}
		>
			<LockIcon aria-hidden className="size-icon-xs text-muted" />
			{isSet ? (
				<>
					<span className="text-muted text-sm">Set</span>
					<Button variant="default" onClick={clear}>
						Clear
					</Button>
				</>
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
						aria-label={setting.label}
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
