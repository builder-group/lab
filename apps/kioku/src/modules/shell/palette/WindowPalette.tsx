import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { FileTextIcon, FolderIcon, Table2Icon, useTheme } from '@/components';
import { recentPages } from '../../workspace';
import type { THomeActions, THomeHere } from '../home/Home';
import { HOME_ACTIONS } from '../home/home-actions';
import { glimpseName, homeRecents } from '../home/home-view';
import { useGlimpses } from '../home/use-glimpses';
import { settingsEntry } from '../settings/settings-entries';
import {
	isKiokuSection,
	type TAnySection,
	type TKiokuSection
} from '../settings/settings-sections';
import type { WindowCx } from '../window/WindowCx';
import { menuShortcut, runAppCommand, WINDOW_COMMANDS, type TWindowContext } from './app-commands';
import { PaletteView, usePaletteQuery, type TPaletteClose } from './CommandPalette';
import { rankNamed, shownGroups, typedOrder, type TGroup, type TItem } from './palette-model';
import type { TPaletteScreen } from './palette-screen';
import { commonSettings, useSettingItems } from './palette-settings';

/**
 * ⌘K above the workspaces, on Home and in Kioku settings opened from it: the remembered workspaces, the pages visited
 * last in each, the window's actions, Home's ways to start a workspace and Kioku settings. It needs no workspace open,
 * and goes back to the open one rather than opening it again, as Home does.
 */
export const WindowPalette: React.FC<TWindowPaletteProps> = (props) => {
	const { window: place, home, here, close } = props;
	const { setTheme } = useTheme();
	const [screen] = React.useState((): TPaletteScreen =>
		place.$place.get() === 'settings' ? { kind: 'settings' } : { kind: 'home' }
	);
	const { query, setQuery, shownQuery, scope, removeScope } = usePaletteQuery(place, screen);
	const glimpses = useGlimpses(home.workspaces, here?.flush);
	useFeatureState(place.$place);

	const workspaces = React.useMemo(
		(): TItem[] =>
			home.workspaces.map((path) => ({
				id: `workspace:${path}`,
				kind: 'workspace',
				icon: FolderIcon,
				label: glimpseName(glimpses[path], path),
				trail: here?.path === path ? 'Open' : undefined,
				description: path,
				run: () => (here?.path === path ? here.onReturn() : home.onOpen(path))
			})),
		[home, here, glimpses]
	);
	const recents = React.useMemo(
		(): TItem[] =>
			homeRecents(recentPages(), home.workspaces, glimpses, RECENT_LIMIT).map(
				({ workspace, card }) => {
					const name = glimpseName(glimpses[workspace], workspace);
					return {
						id: `recent:${workspace}\n${card.path}`,
						kind: 'page',
						icon: card.isDatabase ? Table2Icon : FileTextIcon,
						label: card.title || 'Untitled',
						trail: name,
						description: [name, ...card.crumbs].join(' › '),
						run: () =>
							here?.path === workspace
								? here.onOpenPage(card.path)
								: home.onOpenPage(workspace, card.path)
					};
				}
			),
		[home, here, glimpses]
	);
	const context = React.useMemo(
		(): TWindowContext => ({ window: place, setTheme }),
		[place, setTheme]
	);
	const actions = React.useMemo(
		(): TItem[] => [
			...HOME_ACTIONS.map((action): TItem => ({
				id: action.id,
				kind: 'action',
				icon: action.icon,
				label: action.title,
				description: action.detail,
				run: () => action.run(home)
			})),
			...WINDOW_COMMANDS.map((command): TItem => ({
				id: command.id,
				kind: 'action',
				icon: command.icon,
				label: command.label,
				hint: command.menu != null ? menuShortcut(command.menu) : undefined,
				keywords: command.keywords,
				isSearchOnly: command.isSearchOnly,
				description: command.description,
				run: () => runAppCommand(command, context)
			}))
		],
		[home, context]
	);
	const { sections, settings } = useSettingItems({
		workspace: null,
		onOpenSetting: React.useCallback(
			(id: string) => place.openSettings(sectionOfSetting(id), { focus: id }),
			[place]
		),
		onOpenSection: React.useCallback(
			(section: TAnySection) => {
				if (isKiokuSection(section)) {
					place.openSettings(section);
				}
			},
			[place]
		),
		onOpenComponents: React.useCallback(
			(part: string) => place.openSettings('components', { part }),
			[place]
		)
	});

	const groups = React.useMemo((): TGroup[] => {
		if (shownQuery.trim() === '') {
			return shownGroups(
				screen.kind === 'settings'
					? [
							{ label: 'Sections', items: sections },
							{ label: 'Common settings', items: commonSettings(settings) }
						]
					: [
							{ label: 'Workspaces', items: workspaces },
							{ label: 'Recent', items: recents.slice(0, RECENT_SHOWN) }
						],
				''
			);
		}
		const isSettingsOnly = scope?.kind === 'settings';
		const matchingActions = rankNamed(actions, shownQuery);
		return shownGroups(
			typedOrder({
				pages: isSettingsOnly ? [] : rankNamed(recents, shownQuery).items,
				workspaces: isSettingsOnly ? [] : rankNamed(workspaces, shownQuery).items,
				actions: isSettingsOnly ? [] : matchingActions.items,
				isActionNamed: matchingActions.isNamed,
				settings: rankNamed([...sections, ...settings], shownQuery).items,
				changes: [],
				versions: [],
				byText: [],
				partial: []
			}),
			shownQuery
		);
	}, [shownQuery, scope, screen, sections, settings, workspaces, recents, actions]);

	return (
		<PaletteView
			query={query}
			onQuery={setQuery}
			shownQuery={shownQuery}
			scope={scope}
			onRemoveScope={removeScope}
			groups={groups}
			isSearching={false}
			onRun={(item) => {
				if (item.kind === 'page' || item.kind === 'workspace') {
					close(true);
					item.run();
				} else {
					close(false, () => item.run());
				}
			}}
		/>
	);
};

interface TWindowPaletteProps {
	window: WindowCx;
	home: THomeActions;
	/** The workspace open in the window, `null` while none is */
	here: THomeHere | null;
	close: TPaletteClose;
}

// Pages visited last across the workspaces: suggested before typing, Notion's handful, and searched by their titles
const RECENT_SHOWN = 6;
const RECENT_LIMIT = 50;

/** The Kioku section a setting of Kioku settings is in; without a workspace ⌘K lists only those */
function sectionOfSetting(id: string): TKiokuSection {
	const entry = settingsEntry(id);
	return entry != null && isKiokuSection(entry.section) ? entry.section : 'preferences';
}
