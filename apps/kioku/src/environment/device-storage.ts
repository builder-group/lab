/*
 * What the window keeps on this device, in its `localStorage`: personal state and settings, never a workspace's,
 * see docs/decisions/personal-state-stays-on-the-device.md. Every value is a record defined once by its owner with
 * `deviceRecord`, and nothing else touches the storage, which lint holds.
 *
 * A record is stored under `kioku:<name>`, or `kioku:<name>:<scope>` for one workspace, page or database, as
 * `{"$schema": "<name>@<version>", "value": …}`. Reading checks the tag, runs the migrations of an older version and
 * validates the result. Anything else, such as a value from a newer build, one that doesn't validate or storage that
 * is blocked, reads as the record's fallback. Writing stores the current version's tag with the value.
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
	/** The current version, a positive integer, raised whenever the value's shape changes */
	version: number;
	/** Whether a stored value, after any migration, is a value of the current version */
	is: (value: unknown) => value is T;
	/** What reading gives when nothing valid is stored */
	fallback: T;
	/**
	 * Migrations keyed by the version they read, each giving the value of the next version, so version 1's runs
	 * first for a value stored at version 1. A version without a path to the current one reads as the fallback.
	 */
	migrations?: Readonly<Record<number, (value: unknown) => unknown>>;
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
				// Storage blocked, or a migration that failed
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
	if (stored == null || typeof stored !== 'object' || !('$schema' in stored)) {
		return undefined;
	}
	const storedVersion = versionOf(stored.$schema, definition.name);
	if (storedVersion == null || storedVersion > definition.version) {
		return undefined;
	}
	let value = 'value' in stored ? stored.value : undefined;
	for (let at = storedVersion; at < definition.version; at++) {
		const migrate = definition.migrations?.[at];
		if (migrate == null) {
			return undefined;
		}
		value = migrate(value);
	}
	return definition.is(value) ? value : undefined;
}

/** The version of a `<name>@<version>` tag of the record `name`, `null` for another record's or none */
function versionOf(tag: unknown, name: string): number | null {
	if (typeof tag !== 'string' || !tag.startsWith(`${name}@`)) {
		return null;
	}
	const version = tag.slice(name.length + 1);
	return /^[1-9]\d*$/.test(version) ? Number(version) : null;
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
