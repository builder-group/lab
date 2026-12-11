import { createState, type TState } from 'feature-state';
import { commands, events, type SettingChange } from './host';

/*
 * The person's settings on this device: what they set on purpose and expect to keep, such as the theme, wrapping
 * code or how versions are made, see docs/decisions/personal-state-stays-on-the-device.md. Rust owns the file they are
 * kept in, `settings.json` in the app's folder, see src-tauri/src/modules/device_settings; the window asks it and
 * never writes the file. View state, such as open toggles, tabs and widths, is a record of ./device-storage.ts instead.
 *
 * Every setting is defined once by the code that owns it with `deviceSetting`: its key in the file, a validator and a
 * fallback. A value that doesn't validate, from an older shape or a hand edit, reads as the fallback; a setting whose
 * meaning changes while its old values still validate takes a new key. The window has the settings before any module
 * reads one, as several do when they load: a new app window from Rust before its first paint, and after a reload or
 * in the browser build from Rust's answer, which this module awaits as it loads. ES modules wait for the modules they
 * import, so every module that reads a setting waits too, while the browser still fetches them all at once.
 */

/** A setting of the person's on this device, read and written by the code that owns it */
export interface TDeviceSetting<T> {
	/** The setting's value, or the fallback when it has none that validates */
	read: () => T;
	/** Keeps `value`; the window has it at once, and Rust writes it and tells the other windows */
	write: (value: T) => void;
	/** Calls `listener` with the value another window changed it to; returns how to stop */
	listen: (listener: (value: T) => void) => () => void;
	/** The same setting for one workspace, kept under the setting's key by the workspace's path */
	at: (scope: string) => TDeviceSetting<T>;
}

export interface TDeviceSettingDefinition<T> {
	/** Its key in `settings.json`, in camelCase */
	name: string;
	/** Whether a kept value is one of this setting's */
	is: (value: unknown) => value is T;
	/** What reading gives when no valid value is kept */
	fallback: T;
}

export function deviceSetting<T>(definition: TDeviceSettingDefinition<T>): TDeviceSetting<T> {
	return settingAt(definition, null);
}

/** A setting as state the window shows, which follows another window's change of it */
export interface TSettingState<T> {
	$value: TState<T>;
	/** Shows `value` and keeps it */
	set: (value: T) => void;
}

export function settingState<T>(definition: TDeviceSettingDefinition<T>): TSettingState<T> {
	const setting = deviceSetting(definition);
	const $value = createState(setting.read());
	setting.listen((value) => $value.set(value));
	return {
		$value,
		set: (value) => {
			$value.set(value);
			setting.write(value);
		}
	};
}

type TSettings = Record<string, unknown>;

let values: TSettings = {};
const listeners = new Map<string, Set<() => void>>();
// This window, whose own changes come back as events it already shows
const SOURCE = crypto.randomUUID();
// The window's changes so far. Each goes to Rust at once, so a reload or close right after it keeps it, and Rust drops
// one that arrives after a later one of the same setting.
let serial = 0;

function settingAt<T>(
	definition: TDeviceSettingDefinition<T>,
	scope: string | null
): TDeviceSetting<T> {
	const { name, is, fallback } = definition;
	const read = (): T => {
		const value = scope == null ? values[name] : scopedValues(name)?.[scope];
		return value !== undefined && is(value) ? value : fallback;
	};
	return {
		read,
		write: (value) => {
			serial += 1;
			const change: SettingChange = { key: name, scope, value, source: SOURCE, serial };
			take(change);
			// The value lasts in memory until the window closes
			commands.setDeviceSetting(change).catch((error: unknown) => console.error(error));
		},
		listen: (listener) => {
			const key = listenerKey(name, scope);
			const call = (): void => listener(read());
			const set = listeners.get(key) ?? new Set();
			set.add(call);
			listeners.set(key, set);
			return () => set.delete(call);
		},
		at: (next) => settingAt(definition, next)
	};
}

function take(change: SettingChange): void {
	const { key, scope, value } = change;
	values =
		scope == null
			? { ...values, [key]: value }
			: { ...values, [key]: { ...scopedValues(key), [scope]: value } };
}

function scopedValues(name: string): TSettings | undefined {
	const value = values[name];
	return value != null && typeof value === 'object' && !Array.isArray(value)
		? (value as TSettings)
		: undefined;
}

function listenerKey(name: string, scope: string | null): string {
	return scope == null ? name : `${name}\n${scope}`;
}

/**
 * Takes the settings Rust gave the window as it made it, or Rust's answer after a reload, since a reload keeps the
 * window's first ones, and in the browser build. Then follows other windows' changes.
 */
async function load(): Promise<void> {
	const given = (window as { __KIOKU_SETTINGS__?: TSettings }).__KIOKU_SETTINGS__;
	const navigation = performance.getEntriesByType('navigation')[0] as
		PerformanceNavigationTiming | undefined;
	if (given != null && navigation?.type !== 'reload') {
		values = given;
	} else {
		try {
			values = await commands.deviceSettings();
		} catch (error) {
			// The fallbacks, and what the window was given if anything
			console.error(error);
			values = given ?? {};
		}
	}
	void events.deviceSettingChanged.listen(({ payload }) => {
		if (payload.source !== SOURCE) {
			take(payload);
			for (const listener of listeners.get(listenerKey(payload.key, payload.scope)) ?? []) {
				listener();
			}
		}
	});
}

// Unit tests read the fallbacks, also those with a window of happy-dom, which has no Rust to ask
if (typeof window !== 'undefined' && import.meta.env.MODE !== 'test') {
	await load();
}
