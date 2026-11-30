import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useFeatureState } from 'feature-react/state';
import { Cloud, Folder, Info, SlidersHorizontal, X, type LucideIcon } from 'lucide-react';
import React from 'react';
import {
	Button,
	copyText,
	Dialog,
	DialogContent,
	IconButton,
	Input,
	SegmentedControl,
	Switch,
	tryOrTell,
	useTheme,
	useWeekStart,
	type TTheme
} from '@/components';
import { commands, openLink } from '@/environment';
import { BUILD, cn } from '@/lib';
import { useCodeWrap } from '../editor';
import { useWorkspace } from '../workspace';
import type { ShellCx, TSettingsSection } from './ShellCx';
import { useOpenOnStart, type TOpenOnStart } from './start-folders';
import { SyncSettings } from './SyncSettings';

/**
 * Settings, like Notion's: a large dialog with its sections listed on the left, opened by ⌘,, the app menu's
 * Settings… and ⌘K. What is the person's on this Mac, such as the theme, is kept on the device; what belongs to
 * the workspace, such as its name, goes into kioku.yaml. See docs/decisions/personal-settings-on-the-device.md.
 */
export const SettingsDialog: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const isOpen = useFeatureState(shell.$isSettingsOpen);
	return (
		<Dialog open={isOpen} onOpenChange={(open) => shell.$isSettingsOpen.set(open)}>
			<DialogContent size="wide" aria-label="Settings" className="flex-row">
				<SettingsBody shell={shell} />
			</DialogContent>
		</Dialog>
	);
};

const SECTIONS: { id: TSettingsSection; label: string; icon: LucideIcon }[] = [
	{ id: 'preferences', label: 'Preferences', icon: SlidersHorizontal },
	{ id: 'workspace', label: 'Workspace', icon: Folder },
	{ id: 'sync', label: 'Sync', icon: Cloud },
	{ id: 'about', label: 'About', icon: Info }
];

const SettingsBody: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const section = useFeatureState(shell.$settingsSection);
	const setSection = (next: TSettingsSection): void => shell.$settingsSection.set(next);
	return (
		<>
			<nav
				aria-label="Settings sections"
				className="bg-chrome border-border-1 flex w-52 shrink-0 flex-col gap-px border-r-[0.5px] p-2"
			>
				<div className="text-muted-foreground-2 flex h-7 items-center px-2 text-xs font-medium">
					Settings
				</div>
				{SECTIONS.map((item) => (
					<button
						key={item.id}
						type="button"
						aria-current={item.id === section ? 'page' : undefined}
						onClick={() => setSection(item.id)}
						className={cn(
							'focus-visible:outline-ring-inset flex h-7 items-center gap-2 rounded px-2 text-left text-sm font-medium transition-colors duration-100 outline-none select-none',
							item.id === section
								? 'bg-secondary-hover text-foreground'
								: 'text-muted-foreground-1 hover:bg-section hover:text-foreground'
						)}
					>
						<item.icon className="size-(--icon-row) shrink-0" />
						{item.label}
					</button>
				))}
			</nav>
			<div className="relative min-w-0 flex-1 overflow-y-auto">
				<DialogPrimitive.Close
					render={<IconButton label="Close" className="text-icon-muted absolute top-3 right-3" />}
				>
					<X />
				</DialogPrimitive.Close>
				<div className="mx-auto flex max-w-[640px] flex-col gap-8 px-10 pt-10 pb-12">
					{section === 'preferences' ? <PreferencesSection /> : null}
					{section === 'workspace' ? <WorkspaceSection shell={shell} /> : null}
					{section === 'sync' ? <SyncSection /> : null}
					{section === 'about' ? <AboutSection /> : null}
				</div>
			</div>
		</>
	);
};

/** The person's own settings on this Mac, grouped as Notion's Preferences are */
const PreferencesSection: React.FC = () => {
	const { theme, setTheme } = useTheme();
	const codeWrap = useCodeWrap();
	const weekStart = useWeekStart();
	const openOnStart = useOpenOnStart();
	return (
		<>
			<SectionTitle title="Preferences" description="How Kioku looks and behaves on this Mac" />
			<SettingsGroup title="Appearance">
				<SettingRow label="Theme" description="Light, dark, or as macOS is set">
					<SegmentedControl<TTheme>
						value={theme}
						onValueChange={setTheme}
						options={[
							{ value: 'light', label: 'Light' },
							{ value: 'dark', label: 'Dark' },
							{ value: 'system', label: 'System' }
						]}
					/>
				</SettingRow>
				<SettingRow
					label="Wrap code"
					description="Long lines in code blocks wrap instead of scrolling"
				>
					<Switch
						aria-label="Wrap code"
						checked={codeWrap.isWrapped}
						onCheckedChange={() => codeWrap.toggle()}
					/>
				</SettingRow>
			</SettingsGroup>
			<SettingsGroup title="Dates">
				<SettingRow
					label="Start week on Monday"
					description="Calendars and new weekly repeats start their week on Monday, else on Sunday"
				>
					<Switch
						aria-label="Start week on Monday"
						checked={weekStart.isMonday}
						onCheckedChange={(checked) => weekStart.set(checked)}
					/>
				</SettingRow>
			</SettingsGroup>
			<SettingsGroup title="Starting Kioku">
				<SettingRow label="Open on start" description="Choose what opens when you start Kioku">
					<SegmentedControl<TOpenOnStart>
						value={openOnStart.value}
						onValueChange={openOnStart.set}
						options={[
							{ value: 'last', label: 'Last workspace' },
							{ value: 'choose', label: 'Choose a workspace' }
						]}
					/>
				</SettingRow>
			</SettingsGroup>
		</>
	);
};

const WorkspaceSection: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const name = useFeatureState(workspace.$name);
	const [user, setUser] = React.useState(workspace.info.user);
	return (
		<>
			<SectionTitle
				title="Workspace"
				description="This folder of pages, and your name on the versions you save"
			/>
			<SettingsGroup>
				<SettingRow
					label="Name"
					description="Shown in the sidebar. Saved in the workspace, so it goes wherever the workspace goes."
					isStacked
				>
					<TextSetting
						key={name}
						label="Workspace name"
						value={name}
						placeholder={workspace.info.name}
						onCommit={(next) =>
							tryOrTell("Couldn't rename the workspace", () => workspace.setName(next))
						}
					/>
				</SettingRow>
				<SettingRow label="Folder" description={workspace.root} isPath>
					<Button
						variant="outline"
						size="sm"
						onClick={() =>
							void tryOrTell("Couldn't show the folder", () =>
								commands.revealInFinder(workspace.root, '')
							)
						}
					>
						Reveal in Finder
					</Button>
				</SettingRow>
				<SettingRow
					label="Your name on versions"
					description="History shows it on the versions you save. Kept on this Mac, for this workspace."
					isStacked
				>
					<TextSetting
						key={user}
						label="Your name on versions"
						value={user}
						onCommit={(next) =>
							tryOrTell("Couldn't change your name", async () =>
								setUser(await workspace.setAuthorName(next))
							)
						}
					/>
				</SettingRow>
				<SettingRow
					label="Agents"
					description="Let Claude Code or another app read and edit this workspace, with every change credited"
				>
					<Button
						variant="outline"
						size="sm"
						onClick={() => {
							shell.$isSettingsOpen.set(false);
							shell.$isConnectOpen.set(true);
						}}
					>
						Connect an agent…
					</Button>
				</SettingRow>
			</SettingsGroup>
		</>
	);
};

/** Backing up to a git repository and syncing through it, see `SyncSettings` */
const SyncSection: React.FC = () => {
	return (
		<>
			<SectionTitle
				title="Sync"
				description="Back up this workspace and sync it between your devices"
			/>
			<SyncSettings />
		</>
	);
};

const AboutSection: React.FC = () => {
	return (
		<>
			<SectionTitle
				title="About"
				description="Notes in plain files you own, with every version kept"
			/>
			<SettingsGroup>
				<SettingRow label="Version" description={`Kioku ${BUILD}`}>
					<Button variant="outline" size="sm" onClick={() => copyText(`Kioku ${BUILD}`, 'version')}>
						Copy
					</Button>
				</SettingRow>
				<SettingRow label="Licence" description="GNU Affero General Public License v3.0">
					<LinkButton url={LINKS.license}>Read</LinkButton>
				</SettingRow>
				<SettingRow label="Source code" description="Kioku is open source, built in the open">
					<LinkButton url={LINKS.source}>Open</LinkButton>
				</SettingRow>
				<SettingRow label="Report a problem" description="Issues and ideas are welcome">
					<LinkButton url={LINKS.issues}>Open</LinkButton>
				</SettingRow>
			</SettingsGroup>
		</>
	);
};

const LINKS = {
	source: 'https://github.com/builder-group/lab/tree/develop/apps/kioku',
	license: 'https://github.com/builder-group/lab/blob/develop/apps/kioku/LICENSE',
	issues: 'https://github.com/builder-group/lab/issues'
} as const;

const LinkButton: React.FC<{ url: string; children: string }> = (props) => {
	const { url, children } = props;
	return (
		<Button variant="outline" size="sm" onClick={() => openLink('url', url)}>
			{children}
		</Button>
	);
};

const SectionTitle: React.FC<{ title: string; description: string }> = (props) => {
	const { title, description } = props;
	return (
		<header className="flex flex-col gap-1">
			<h2 className="text-foreground text-lg font-semibold">{title}</h2>
			<p className="text-muted-foreground-2 text-sm">{description}</p>
		</header>
	);
};

/** Rows under a section's title, divided by hairlines like Notion's, with a heading of their own when given */
const SettingsGroup: React.FC<{ title?: string; children: React.ReactNode }> = (props) => {
	const { title, children } = props;
	const rows = (
		<div className="border-border-1 divide-border-1 flex flex-col divide-y-[0.5px] border-t-[0.5px]">
			{children}
		</div>
	);
	if (title == null) {
		return rows;
	}
	return (
		<section aria-label={title} className="flex flex-col gap-2">
			<h3 className="text-foreground text-sm font-semibold">{title}</h3>
			{rows}
		</section>
	);
};

/** A setting's name and what it does on the left, its control on the right, or below it for a text field */
const SettingRow: React.FC<TSettingRowProps> = (props) => {
	const { label, description, isStacked = false, isPath = false, children } = props;
	return (
		<div
			className={cn(
				'flex gap-x-6 gap-y-2 py-4',
				isStacked ? 'flex-col' : 'items-center justify-between'
			)}
		>
			<div className="flex min-w-0 flex-col gap-0.5">
				<span className="text-foreground text-sm font-medium">{label}</span>
				<span
					className={cn(
						'text-muted-foreground-2 text-xs text-pretty',
						isPath && 'font-mono break-all select-text'
					)}
				>
					{description}
				</span>
			</div>
			{children != null ? <div className="shrink-0">{children}</div> : null}
		</div>
	);
};

interface TSettingRowProps {
	label: string;
	description: string;
	/** The control goes below the text, for a field that needs the width */
	isStacked?: boolean;
	/** The description is a path, shown in full */
	isPath?: boolean;
	children?: React.ReactNode;
}

/**
 * A text field saved when it loses focus or on Return, like Notion's workspace name. Escape puts back what is saved;
 * a failed save puts it back too. Keyed by its value where it is used, so a value changed elsewhere starts it again.
 */
const TextSetting: React.FC<TTextSettingProps> = (props) => {
	const { label, value, placeholder, onCommit } = props;
	const [draft, setDraft] = React.useState(value);
	const commit = async (): Promise<void> => {
		if (draft.trim() === value.trim()) {
			return;
		}
		const ok = await onCommit(draft);
		if (!ok) {
			setDraft(value);
		}
	};
	return (
		<Input
			aria-label={label}
			value={draft}
			placeholder={placeholder}
			className="max-w-80"
			onChange={(e) => setDraft(e.target.value)}
			onBlur={() => void commit()}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					e.currentTarget.blur();
				} else if (e.key === 'Escape' && draft !== value) {
					// Escape only undoes the typing; a second one closes Settings
					e.stopPropagation();
					setDraft(value);
				}
			}}
		/>
	);
};

interface TTextSettingProps {
	label: string;
	value: string;
	placeholder?: string;
	/** Saves the text, resolving to whether it worked */
	onCommit: (value: string) => Promise<boolean>;
}
