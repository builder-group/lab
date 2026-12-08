import type { TSettingsSection } from '../../workspace';

/**
 * Every setting by its row in Settings, so ⌘K finds it by its name or what it is about, "dark", "week" or "backup",
 * and lands on that row. Settings' rows take their `id` from here, see `SettingRow`.
 */
export const SETTINGS_ENTRIES: TSettingsEntry[] = [
	{
		id: 'theme',
		label: 'Theme',
		section: 'preferences',
		keywords: ['appearance', 'dark', 'light', 'mode', 'colour', 'color'],
		isCommon: true
	},
	{
		id: 'interface-size',
		label: 'Interface size',
		section: 'preferences',
		keywords: ['zoom', 'scale', 'bigger', 'smaller', 'text size', 'font size', 'accessibility']
	},
	{
		id: 'page-text-size',
		label: 'Page text size',
		section: 'preferences',
		keywords: ['zoom', 'font size', 'text size', 'bigger', 'smaller', 'reading', 'accessibility']
	},
	{ id: 'wrap-code', label: 'Wrap code', section: 'preferences', keywords: ['code', 'lines'] },
	{
		id: 'smart-quotes',
		label: 'Smart quotes',
		section: 'preferences',
		keywords: ['quotes', 'apostrophe', 'typography', 'curly']
	},
	{
		id: 'week-start',
		label: 'Start week on Monday',
		section: 'preferences',
		keywords: ['week', 'sunday', 'calendar', 'dates'],
		isCommon: true
	},
	{
		id: 'load-embeds',
		label: 'Load embeds',
		section: 'preferences',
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
		section: 'preferences',
		keywords: ['startup', 'launch', 'last workspace']
	},
	{
		id: 'developer-tools',
		label: 'Developer tools',
		section: 'preferences',
		keywords: ['components', 'design system', 'developer', 'debug']
	},
	{ id: 'workspace-name', label: 'Workspace name', section: 'workspace', keywords: ['rename'] },
	{ id: 'folder', label: 'Folder', section: 'workspace', keywords: ['finder', 'path', 'reveal'] },
	{
		id: 'agents',
		label: 'Agents',
		section: 'workspace',
		keywords: ['mcp', 'claude', 'connect an agent']
	},
	{
		id: 'backup',
		label: 'Backup',
		section: 'sync',
		keywords: ['back up', 'sync', 'github', 'git', 'remote', 'repository'],
		isCommon: true
	},
	{
		id: 'backup-after-version',
		label: 'Back up after each version',
		section: 'sync',
		keywords: ['backup', 'sync', 'push', 'versions']
	},
	{
		id: 'versions',
		label: 'Make versions',
		section: 'sync',
		keywords: ['versions', 'automatic', 'save', 'commit', 'history', 'break', 'idle', 'minutes']
	},
	{
		id: 'author',
		label: 'Your name on versions',
		section: 'sync',
		keywords: ['author', 'user', 'git name']
	},
	{
		id: 'shortcuts',
		label: 'Shortcuts',
		section: 'shortcuts',
		keywords: ['keyboard shortcuts', 'keys', 'hotkeys', 'keybindings']
	},
	{ id: 'version', label: 'Version', section: 'about', keywords: ['build', 'about kioku'] },
	{ id: 'license', label: 'License', section: 'about', keywords: ['licence', 'agpl'] },
	{
		id: 'notices',
		label: 'Third-party software',
		section: 'about',
		keywords: ['notices', 'acknowledgements', 'credits', 'fonts']
	},
	{ id: 'source', label: 'Source code', section: 'about', keywords: ['github', 'open source'] },
	{ id: 'issues', label: 'Report a problem', section: 'about', keywords: ['bug', 'feedback'] }
];

export interface TSettingsEntry {
	id: string;
	label: string;
	section: TSettingsSection;
	/** Other words it is found by */
	keywords: string[];
	/** Listed in ⌘K before typing while Settings shows */
	isCommon?: boolean;
}
