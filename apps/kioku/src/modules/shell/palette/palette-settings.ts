import React from 'react';
import { DESIGN_CATEGORIES, DESIGN_GROUPS } from '../../design';
import { useDeveloperTools } from '../settings/developer-tools';
import { useKiokuSettingValues } from '../settings/setting-values';
import { SETTINGS_ENTRIES } from '../settings/settings-entries';
import {
	sectionInfo,
	useKiokuSections,
	WORKSPACE_SECTIONS,
	type TAnySection,
	type TSectionInfo
} from '../settings/settings-sections';
import type { TItem } from './palette-model';

/**
 * ⌘K's rows for settings: each section, and each setting with where it lives and its current value, "Kioku settings
 * › General" for the app's and "<workspace> › Versions and backup" for the open workspace's. Without a workspace
 * only Kioku settings are there.
 */
export function useSettingItems(input: TSettingItemsInput): {
	sections: TItem[];
	settings: TItem[];
} {
	const { workspace, onOpenSetting, onOpenSection, onOpenComponents } = input;
	const kiokuValues = useKiokuSettingValues();
	const isDeveloper = useDeveloperTools().isOn;
	const kiokuSections = useKiokuSections();
	const workspaceName = workspace?.name ?? null;
	const workspaceValues = workspace?.values;
	return React.useMemo(() => {
		const sections: TSectionInfo[] = [
			...kiokuSections,
			...(workspaceName != null ? WORKSPACE_SECTIONS : [])
		];
		const placeOf = (section: TSectionInfo): string =>
			section.scope === 'kioku' ? 'Kioku settings' : (workspaceName ?? '');
		const sectionItems = sections.map((section): TItem => ({
			id: `section:${section.id}`,
			kind: 'setting',
			icon: section.icon,
			label: section.label,
			trail: placeOf(section),
			description: SECTION_DESCRIPTIONS[section.id],
			run: () => onOpenSection(section.id)
		}));
		const settings = [
			...SETTINGS_ENTRIES.filter((entry) => entry.scope === 'kioku' || workspaceName != null).map(
				(entry): TItem => {
					const section = sectionInfo(entry.section);
					return {
						id: `setting:${entry.id}`,
						kind: 'setting',
						icon: section.icon,
						label: entry.label,
						trail: `${placeOf(section)} › ${section.label}`,
						value: (entry.scope === 'kioku' ? kiokuValues : workspaceValues)?.[entry.id],
						description: entry.description,
						keywords: entry.keywords,
						run: () => onOpenSetting(entry.id)
					};
				}
			),
			// Each category of Components, while Developer tools lists it
			...(isDeveloper
				? DESIGN_CATEGORIES.map((category): TItem => ({
						id: `components:${category.id}`,
						kind: 'setting',
						icon: category.icon,
						label: `Components: ${category.label}`,
						trail: `Kioku settings › Components › ${DESIGN_GROUPS[category.group]}`,
						description: 'The UI library in its states, with the rule each part follows',
						keywords: ['design system', 'components', 'library'],
						run: () => onOpenComponents(category.id)
					}))
				: [])
		];
		return { sections: sectionItems, settings };
	}, [
		kiokuSections,
		workspaceName,
		workspaceValues,
		kiokuValues,
		isDeveloper,
		onOpenSetting,
		onOpenSection,
		onOpenComponents
	]);
}

/** The settings ⌘K suggests before typing in either scope of settings, those changed most */
export function commonSettings(settings: TItem[]): TItem[] {
	const common = new Set(
		SETTINGS_ENTRIES.filter((entry) => entry.isCommon === true).map(
			(entry) => `setting:${entry.id}`
		)
	);
	return settings.filter((item) => common.has(item.id));
}

interface TSettingItemsInput {
	/** The open workspace's name and its settings' values, `null` without one */
	workspace: { name: string; values: Partial<Record<string, string>> } | null;
	onOpenSetting: (id: string) => void;
	onOpenSection: (section: TAnySection) => void;
	onOpenComponents: (part: string) => void;
}

// What each section holds, for its preview in ⌘K
const SECTION_DESCRIPTIONS: Record<TAnySection, string> = {
	general:
		'How Kioku starts and how pages behave on this Mac: weeks, quotes, embeds, code and developer tools',
	appearance: 'How Kioku looks on this Mac: the theme, the interface size and the page text size',
	shortcuts: 'Every keyboard shortcut of the window and the editor',
	about: "Kioku's version, license and where to report an issue",
	components: 'The UI library in its states, with the rule each part follows',
	workspace: "This workspace's name and its folder",
	connections: 'The agents connected to this workspace, and importing from Notion into it',
	apps: "The workspace's apps, what each may do on this device, and Revoke",
	sync: 'Backing this workspace up, and when its versions are made'
};
