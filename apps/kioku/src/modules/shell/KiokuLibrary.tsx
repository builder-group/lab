import { getCurrentWindow } from '@tauri-apps/api/window';
import React from 'react';
import {
	LibraryProvider,
	type TLibraryDates,
	type TLibraryLabels,
	type TLibraryStorage,
	type TTheme
} from '@/components';
import { deviceRecord, deviceSetting, isNative } from '@/environment';
import { useWeekStart } from '@/hooks';
import { fullDay, monthTitle } from '@/lib';

/**
 * The UI library as Kioku uses it: its words from Kioku's glossary, see docs/writing-ui.md, what it keeps on this
 * device through the window's one store, Kioku's way of writing a day, the week start set in Settings, and the
 * native window's theme and background in step with the page's
 */
export const KiokuLibrary: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;
	const weekStart = useWeekStart();
	return (
		<LibraryProvider
			labels={LABELS}
			storage={STORAGE}
			dates={DATES}
			weekStartsOn={weekStart.isMonday ? 'monday' : 'sunday'}
			onThemeChange={isNative ? applyNativeTheme : undefined}
		>
			{children}
		</LibraryProvider>
	);
};

const LABELS: TLibraryLabels = {
	back: 'Back',
	cancel: 'Cancel',
	close: 'Close',
	clear: 'Clear',
	dismiss: 'Dismiss',
	loading: 'Loading',
	remove: 'Remove',
	search: 'Search',
	create: 'Create',
	noResults: 'No results',
	noOptions: 'No options',
	searchActions: 'Search actions',
	searchActionsPlaceholder: 'Search actions…',
	noActions: 'No actions',
	today: 'Today',
	previousMonth: 'Previous month',
	nextMonth: 'Next month',
	date: 'Date',
	startDate: 'Start date',
	endDate: 'End date',
	time: 'Time',
	endTime: 'End time',
	typeDate: 'Type a date',
	includeTime: 'Include time',
	weekdays: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
	emoji: {
		filter: 'Filter emoji',
		filterPlaceholder: 'Filter…',
		skinTone: 'Skin tone',
		random: 'Random',
		randomLabel: 'Random emoji',
		recent: 'Recent',
		categories: 'Emoji categories',
		noResults: 'No emoji found',
		emojiTab: 'Emoji',
		uploadTab: 'Upload',
		groups: [
			'People',
			'Animals & nature',
			'Food & drink',
			'Activities',
			'Travel & places',
			'Objects',
			'Symbols',
			'Flags'
		]
	},
	sortable: {
		handle: (name) => `Move ${name}`,
		instructions:
			'Press Space to pick it up, the arrow keys to move it, Space to drop it, or Escape to put it back.',
		itemInstructions: 'Press Option and an arrow key to move it.',
		pickedUp: (name, position, count) => `Picked up ${name}, at ${position} of ${count}.`,
		moved: (name, position, count) => `${name} moved to ${position} of ${count}.`,
		dropped: (name, position, count) => `${name} dropped at ${position} of ${count}.`,
		canceled: (name) => `${name} put back.`
	}
};

// Note: index.html reads the theme's setting too, to apply it before the first paint, and Rust reads it for the window's
// background as it makes the window
const STORAGE: TLibraryStorage = { setting: deviceSetting, record: deviceRecord };

const DATES: TLibraryDates = { day: fullDay, month: monthTitle };

// The window's background behind the page, the chrome's `--base-300`, see src-tauri/src/app/window.rs
const WINDOW_BACKGROUND = { light: '#F6F6F6', dark: '#202020' } as const;

/** Native menus, the title bar and the window's background follow the page's theme */
function applyNativeTheme(theme: TTheme, isDark: boolean): void {
	const win = getCurrentWindow();
	void win.setTheme(theme === 'system' ? null : theme).catch(console.error);
	void win
		.setBackgroundColor(isDark ? WINDOW_BACKGROUND.dark : WINDOW_BACKGROUND.light)
		.catch(console.error);
}
