import React from 'react';
import { ToastProvider } from '../display/Toast';
import { TooltipProvider } from '../overlay/Tooltip';
import { ThemeProvider, type TTheme } from './ThemeProvider';

/**
 * What the library takes from the app that uses it, so no part of it reaches into the app: the words its parts say,
 * where it keeps the person's settings and what they chose lately on this device, how the app writes a day, the day its
 * weeks start on, and what follows the theme outside the page, such as a native window's. The library's own parts read
 * it with `useLibrary`. It also provides the theme, the tooltips' shared delay and the toasts to everything below, and
 * marks <html> with `data-window-inactive` while the window is in the background, so parts dim as macOS's do, and
 * has every text field take what is typed as it is.
 */
export const LibraryProvider: React.FC<TLibraryProviderProps> = (props) => {
	const { labels, storage, dates, weekStartsOn, onThemeChange, children } = props;
	const library = React.useMemo(
		() => ({ labels, storage, dates, weekStartsOn, onThemeChange }),
		[labels, storage, dates, weekStartsOn, onThemeChange]
	);
	useWindowActivity();
	usePointerRest();
	useTypingAsIs();
	return (
		<LibraryContext value={library}>
			<ThemeProvider>
				<TooltipProvider>
					<ToastProvider>{children}</ToastProvider>
				</TooltipProvider>
			</ThemeProvider>
		</LibraryContext>
	);
};

export type TLibraryProviderProps = TLibrary & { children: React.ReactNode };

/** Keeps `data-window-inactive` on <html> while the window is in the background, from the page's own focus events */
function useWindowActivity(): void {
	React.useEffect(() => {
		const root = document.documentElement;
		const update = (): void => {
			root.toggleAttribute('data-window-inactive', !document.hasFocus());
		};
		update();
		window.addEventListener('focus', update);
		window.addEventListener('blur', update);
		return () => {
			window.removeEventListener('focus', update);
			window.removeEventListener('blur', update);
			root.removeAttribute('data-window-inactive');
		};
	}, []);
}

/**
 * Keeps `data-pointer-still` on <html> from an Escape until the pointer moves or presses, so a popup's trigger closed
 * by Escape, or what else sits under the pointer then, shows no hover plate it would keep only because the pointer
 * happens to rest there, as a native control shows none after a key; see the `hover` variant. And a move to the same
 * spot, such as WebKit's after a layout change, isn't the pointer moving: it reaches nothing, so a menu that opens or
 * scrolls under a still pointer keeps its highlighted row.
 */
function usePointerRest(): void {
	React.useEffect(() => {
		const root = document.documentElement;
		let at = { x: -1, y: -1 };
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.key === 'Escape') {
				root.setAttribute('data-pointer-still', '');
			}
		};
		const onPointerMove = (e: PointerEvent): void => {
			if (e.clientX === at.x && e.clientY === at.y && e.buttons === 0) {
				e.stopPropagation();
				return;
			}
			at = { x: e.clientX, y: e.clientY };
			wake();
		};
		const wake = (): void => {
			root.removeAttribute('data-pointer-still');
		};
		window.addEventListener('keydown', onKeyDown, { capture: true });
		window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });
		window.addEventListener('pointerdown', wake, { capture: true });
		return () => {
			window.removeEventListener('keydown', onKeyDown, { capture: true });
			window.removeEventListener('pointermove', onPointerMove, { capture: true });
			window.removeEventListener('pointerdown', wake, { capture: true });
			root.removeAttribute('data-pointer-still');
		};
	}, []);
}

/**
 * Has every text field take what is typed as it is, without macOS's autocorrect and capitals, which a filter, a name
 * or an address never wants and a desktop app's fields don't have. A field that says otherwise keeps its own.
 */
function useTypingAsIs(): void {
	React.useEffect(() => {
		const onFocus = ({ target }: FocusEvent): void => {
			if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
				return;
			}
			for (const name of ['autocorrect', 'autocapitalize']) {
				if (!target.hasAttribute(name)) {
					target.setAttribute(name, 'off');
				}
			}
		};
		document.addEventListener('focusin', onFocus);
		return () => document.removeEventListener('focusin', onFocus);
	}, []);
}

export interface TLibrary {
	labels: TLibraryLabels;
	storage: TLibraryStorage;
	dates: TLibraryDates;
	/** The first day of a calendar's weeks */
	weekStartsOn: 'monday' | 'sunday';
	/** Called as the theme applies, such as to set a native window's theme and background to match */
	onThemeChange?: (theme: TTheme, isDark: boolean) => void;
}

/** The words the library's parts say: names for screen readers, tooltips, placeholders and empty lists */
export interface TLibraryLabels {
	back: string;
	/** An alert's Cancel */
	cancel: string;
	close: string;
	clear: string;
	dismiss: string;
	loading: string;
	remove: string;
	search: string;
	create: string;
	noResults: string;
	noOptions: string;
	/** An action menu's search field, its name and its placeholder, and its list with nothing found */
	searchActions: string;
	searchActionsPlaceholder: string;
	noActions: string;
	today: string;
	previousMonth: string;
	nextMonth: string;
	date: string;
	startDate: string;
	endDate: string;
	time: string;
	endTime: string;
	typeDate: string;
	includeTime: string;
	/** A calendar's columns from Monday to Sunday, such as "Mo" */
	weekdays: readonly [string, string, string, string, string, string, string];
	emoji: TEmojiLabels;
	sortable: TSortableLabels;
}

/** What a `SortableList` says: its handles' names, how to move with the keys, and each step, read by screen readers */
export interface TSortableLabels {
	/** A handle's name for its item's, such as "Move Done" */
	handle: (name: string) => string;
	/** How to move an item from the keys, from its handle and from an item that is its own handle */
	instructions: string;
	itemInstructions: string;
	/** Each step, with the item's name, the place it is at from 1 and how many there are */
	pickedUp: (name: string, position: number, count: number) => string;
	moved: (name: string, position: number, count: number) => string;
	dropped: (name: string, position: number, count: number) => string;
	canceled: (name: string, position: number, count: number) => string;
}

export interface TEmojiLabels {
	filter: string;
	filterPlaceholder: string;
	skinTone: string;
	random: string;
	randomLabel: string;
	recent: string;
	categories: string;
	noResults: string;
	emojiTab: string;
	uploadTab: string;
	/** The emoji categories in the picker's order: people, nature, food, activities, travel, objects, symbols, flags */
	groups: readonly [string, string, string, string, string, string, string, string];
}

/**
 * Where the library keeps what a person chose on this device: `setting` for a setting they expect to keep, such as
 * the theme, which other windows follow, and `record` for view state, such as the emoji picked last
 */
export interface TLibraryStorage {
	setting: <GValue>(spec: TSettingSpec<GValue>) => TStoredSetting<GValue>;
	record: <GValue>(spec: TStoredSpec<GValue>) => TStoredValue<GValue>;
}

export interface TSettingSpec<GValue> {
	/** Names the setting, unique among the app's settings */
	name: string;
	is: (value: unknown) => value is GValue;
	fallback: GValue;
}

export interface TStoredSetting<GValue> extends TStoredValue<GValue> {
	/** Calls `listener` with the value another window changed it to; returns how to stop */
	listen: (listener: (value: GValue) => void) => () => void;
}

export interface TStoredSpec<GValue> {
	/** Names the value, unique among the library's */
	name: string;
	/** Goes up when the value's shape changes, so an older one reads as `fallback` */
	version: number;
	is: (value: unknown) => value is GValue;
	fallback: GValue;
}

export interface TStoredValue<GValue> {
	read: () => GValue;
	write: (value: GValue) => void;
}

/** How the app writes a day, `YYYY-MM-DD`: in full, as a date picker's field shows it, and a calendar's month */
export interface TLibraryDates {
	day: (day: string) => string;
	month: (day: string) => string;
}

const LibraryContext = React.createContext<TLibrary | null>(null);

/** What the app gave the library, for the library's own parts */
export function useLibrary(): TLibrary {
	const library = React.use(LibraryContext);
	if (library == null) {
		throw new Error('The UI library is used inside a LibraryProvider');
	}
	return library;
}

/** A value kept on this device through the library's storage, as React state */
export function useStoredState<GValue>(
	spec: TStoredSpec<GValue>
): [GValue, (value: GValue) => void] {
	const { storage } = useLibrary();
	// The spec is a constant of the part that keeps it
	// eslint-disable-next-line react-hooks/exhaustive-deps
	const record = React.useMemo(() => storage.record(spec), [storage]);
	const [value, setValue] = React.useState(record.read);
	const set = React.useCallback(
		(next: GValue) => {
			record.write(next);
			setValue(() => next);
		},
		[record]
	);
	return [value, set];
}

/** A setting of the person's through the library's storage, as React state that follows other windows */
export function useStoredSetting<GValue>(
	spec: TSettingSpec<GValue>
): [GValue, (value: GValue) => void] {
	const { storage } = useLibrary();
	// The spec is a constant of the part that keeps it
	// eslint-disable-next-line react-hooks/exhaustive-deps
	const setting = React.useMemo(() => storage.setting(spec), [storage]);
	const [value, setValue] = React.useState(setting.read);
	React.useEffect(() => setting.listen((next) => setValue(() => next)), [setting]);
	const set = React.useCallback(
		(next: GValue) => {
			setting.write(next);
			setValue(() => next);
		},
		[setting]
	);
	return [value, set];
}
