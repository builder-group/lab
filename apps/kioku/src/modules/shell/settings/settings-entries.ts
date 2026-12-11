import { sectionInfo, type TAnySection, type TSettingsScope } from './settings-sections';

/**
 * Every setting by its row in Kioku settings or a workspace's, so ⌘K finds it by its name or what it is about, "dark",
 * "week" or "backup", and lands on that row, and its preview says what the setting does. Settings' rows take their
 * `id` and the line under their label from here, see `Setting`. Its scope is its section's.
 */
const ENTRIES: TEntryData[] = [
	{
		id: 'theme',
		label: 'Theme',
		section: 'appearance',
		description: 'Light, dark, or as macOS is set',
		keywords: ['appearance', 'dark', 'light', 'mode', 'colour', 'color'],
		isCommon: true
	},
	{
		id: 'interface-size',
		label: 'Interface size',
		section: 'appearance',
		description: 'The sidebar, bars, menus and Settings',
		keywords: ['zoom', 'scale', 'bigger', 'smaller', 'text size', 'font size', 'accessibility']
	},
	{
		id: 'page-text-size',
		label: 'Page text size',
		section: 'appearance',
		description: 'Text in pages and databases',
		keywords: ['zoom', 'font size', 'text size', 'bigger', 'smaller', 'reading', 'accessibility']
	},
	{
		id: 'wrap-code',
		label: 'Wrap code',
		section: 'general',
		description: 'Long lines in code blocks wrap instead of scrolling',
		keywords: ['code', 'lines']
	},
	{
		id: 'smart-quotes',
		label: 'Smart quotes',
		section: 'general',
		description: 'Typed quotes and apostrophes curl, except in code and equations',
		keywords: ['quotes', 'apostrophe', 'typography', 'curly']
	},
	{
		id: 'week-start',
		label: 'Start week on Monday',
		section: 'general',
		description: 'Calendars and new weekly repeats start their week on Monday, else on Sunday',
		keywords: ['week', 'sunday', 'calendar', 'dates'],
		isCommon: true
	},
	{
		id: 'load-embeds',
		label: 'Load embeds',
		section: 'general',
		description:
			'Videos, maps, playlists and other pages load as they come into view, or each on a click',
		keywords: [
			'embed',
			'iframe',
			'video',
			'youtube',
			'maps',
			'spotify',
			'privacy',
			'click',
			'network'
		]
	},
	{
		id: 'open-on-start',
		label: 'Open on start',
		section: 'general',
		description: 'What opens when you start Kioku',
		keywords: ['startup', 'launch', 'last workspace']
	},
	{
		id: 'developer-tools',
		label: 'Developer tools',
		section: 'general',
		description:
			"Kioku settings lists Components, the app's parts in their states, for people who build Kioku",
		keywords: ['components', 'design system', 'developer', 'debug']
	},
	{
		id: 'workspace-name',
		label: 'Workspace name',
		section: 'workspace',
		description:
			'Shown in the sidebar. Saved in the workspace, so it goes wherever the workspace goes.',
		keywords: ['rename']
	},
	{
		id: 'folder',
		label: 'Folder',
		section: 'workspace',
		description: "Where the workspace's files are, to show in Finder",
		keywords: ['finder', 'path', 'reveal']
	},
	{
		id: 'agents',
		label: 'Agents',
		section: 'connections',
		description:
			'Let Claude Code or another app read and edit this workspace, with every change credited',
		keywords: ['mcp', 'claude', 'connect an agent']
	},
	{
		id: 'apps',
		label: 'Apps',
		section: 'apps',
		description: "The workspace's apps, what each may do on this device, and Revoke",
		keywords: ['app', 'apps', 'blocks', 'permissions', 'revoke', 'allow']
	},
	{
		id: 'backup',
		label: 'Backup',
		section: 'sync',
		description: "A copy of the workspace's versions in a git repository, such as one on GitHub",
		keywords: ['back up', 'sync', 'github', 'git', 'remote', 'repository'],
		isCommon: true
	},
	{
		id: 'backup-after-version',
		label: 'Back up after each version',
		section: 'sync',
		description: 'Once the workspace is backed up',
		keywords: ['backup', 'sync', 'push', 'versions']
	},
	{
		id: 'versions',
		label: 'Make versions',
		section: 'sync',
		description:
			'Also when you close Kioku, and at midnight. Your edits are saved on disk either way.',
		keywords: ['versions', 'automatic', 'save', 'commit', 'history', 'break', 'idle', 'minutes']
	},
	{
		id: 'author',
		label: 'Your name on versions',
		section: 'sync',
		description: 'History shows it on the versions you save',
		keywords: ['author', 'user', 'git name']
	},
	{
		id: 'shortcuts',
		label: 'Shortcuts',
		section: 'shortcuts',
		description: "The keys for Kioku's actions",
		keywords: ['keyboard shortcuts', 'keys', 'hotkeys', 'keybindings']
	},
	{
		id: 'version',
		label: 'Version',
		section: 'about',
		description: 'Which Kioku this is, to copy into a report',
		keywords: ['build', 'about kioku']
	},
	{
		id: 'license',
		label: 'License',
		section: 'about',
		description: 'GNU Affero General Public License v3.0',
		keywords: ['licence', 'agpl']
	},
	{
		id: 'notices',
		label: 'Third-party software',
		section: 'about',
		description: 'The open-source libraries and fonts Kioku is built with, and their licenses',
		keywords: ['notices', 'acknowledgements', 'credits', 'fonts']
	},
	{
		id: 'source',
		label: 'Source code',
		section: 'about',
		description: 'Kioku is open source, built in the open',
		keywords: ['github', 'open source']
	},
	{
		id: 'issues',
		label: 'Report a problem',
		section: 'about',
		description: 'Issues and ideas are welcome',
		keywords: ['bug', 'feedback']
	}
];

export const SETTINGS_ENTRIES: TSettingsEntry[] = ENTRIES.map((entry) => ({
	...entry,
	scope: sectionInfo(entry.section).scope
}));

interface TEntryData {
	id: string;
	label: string;
	section: TAnySection;
	/**
	 * The line under its label in Settings, which ⌘K's preview shows too; a row that shows a value instead, such as the
	 * folder's path, gives its own
	 */
	description?: string;
	/** Other words it is found by */
	keywords: string[];
	/** Listed in ⌘K before typing while settings show */
	isCommon?: boolean;
}

export interface TSettingsEntry extends TEntryData {
	/** Whose it is, its section's: Kioku settings' or the workspace's */
	scope: TSettingsScope;
}

/** A setting's entry by its `id` */
export function settingsEntry(id: string): TSettingsEntry | undefined {
	return SETTINGS_ENTRIES.find((entry) => entry.id === id);
}
