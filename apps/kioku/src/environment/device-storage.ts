/*
 * What the window keeps on this device, in its `localStorage`: the person's view state, such as tabs, open toggles and
 * widths, never a workspace's, see docs/decisions/personal-state-stays-on-the-device.md. Settings, what the person
 * sets on purpose and expects to keep, are in ./device-settings.ts instead. Every value is a record defined once by its owner with
 * `deviceRecord`, and nothing else touches the storage, which lint holds.
 *
 * A record is stored under `kioku:<name>`, or `kioku:<name>:<scope>` for one workspace, page or database, as
 * `{"$schema": "<name>@<version>", "value": …}`. Reading checks the tag and validates the value. Anything else, such
 * as a value of another version, one that doesn't validate or storage that is blocked, reads as the record's
 * fallback. Writing stores the current version's tag with the value.
 */

/** A value kept on this device, read and written by the code that owns it */
export interface TDeviceRecord<T> {
	/** The stored value at the current version, or the fallback */
	read: () => T;
	/** Keeps `value` with the current version, or nothing when storage is full or blocked */
	write: (value: T) => void;
	remove: () => void;
	/** The same record for one workspace, page or database, stored under its own key */
	at: (scope: string) => TDeviceRecord<T>;
}

export interface TDeviceRecordDefinition<T> {
	/** Names the key, `kioku:<name>`, and the tag, `<name>@<version>` */
	name: string;
	/**
	 * The current version, a positive integer, raised whenever the value's shape changes, so a value of another
	 * version reads as the fallback
	 */
	version: number;
	/** Whether a stored value is a value of the current version */
	is: (value: unknown) => value is T;
	/** What reading gives when nothing valid is stored */
	fallback: T;
}

export function deviceRecord<T>(definition: TDeviceRecordDefinition<T>): TDeviceRecord<T> {
	return recordAt(definition, `kioku:${definition.name}`);
}

function recordAt<T>(definition: TDeviceRecordDefinition<T>, key: string): TDeviceRecord<T> {
	const { name, version, fallback } = definition;
	return {
		read: () => {
			try {
				return readValue(definition, localStorage.getItem(key)) ?? fallback;
			} catch {
				// Storage blocked
				return fallback;
			}
		},
		write: (value) => {
			try {
				localStorage.setItem(key, JSON.stringify({ $schema: `${name}@${version}`, value }));
			} catch {
				// Storage can be full or blocked; the value then lasts in memory until the window closes
			}
		},
		remove: () => {
			try {
				localStorage.removeItem(key);
			} catch {
				// Nothing kept to remove
			}
		},
		at: (scope) => recordAt(definition, `${key}:${scope}`)
	};
}

/** The current version's value of the text stored, `undefined` when there is none */
function readValue<T>(definition: TDeviceRecordDefinition<T>, text: string | null): T | undefined {
	if (text == null) {
		return undefined;
	}
	const stored: unknown = JSON.parse(text);
	if (
		stored == null ||
		typeof stored !== 'object' ||
		!('$schema' in stored) ||
		stored.$schema !== `${definition.name}@${definition.version}` ||
		!('value' in stored)
	) {
		return undefined;
	}
	return definition.is(stored.value) ? stored.value : undefined;
}

// MARK: - Validators

export function isBoolean(value: unknown): value is boolean {
	return typeof value === 'boolean';
}

export function isString(value: unknown): value is string {
	return typeof value === 'string';
}

export function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

/** A validator of one of `values`, such as a setting's choices */
export function isOneOf<const T extends string>(
	values: readonly T[]
): (value: unknown) => value is T {
	return (value): value is T => values.some((v) => v === value);
}

/** A validator of a list whose every item passes `is` */
export function isListOf<T>(is: (value: unknown) => value is T): (value: unknown) => value is T[] {
	return (value): value is T[] => Array.isArray(value) && value.every((item) => is(item));
}

/** A validator of `null` or a value that passes `is` */
export function isNullOr<T>(
	is: (value: unknown) => value is T
): (value: unknown) => value is T | null {
	return (value): value is T | null => value === null || is(value);
}

/** Whether `value` is a plain object, for a record's own validator */
export function isObject(value: unknown): value is Record<string, unknown> {
	return value != null && typeof value === 'object' && !Array.isArray(value);
}
