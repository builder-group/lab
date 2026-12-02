import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deviceRecord, isListOf, isObject, isOneOf, isString } from './device-storage';

const stored = new Map<string, string>();

beforeEach(() => {
	stored.clear();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => stored.get(key) ?? null,
		setItem: (key: string, value: string) => void stored.set(key, value),
		removeItem: (key: string) => void stored.delete(key)
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
});

const theme = deviceRecord({
	name: 'theme',
	version: 1,
	is: isOneOf(['system', 'light', 'dark']),
	fallback: 'system'
});

describe('deviceRecord function', () => {
	it('should read back what it wrote, tagged with its version', () => {
		theme.write('dark');

		expect(theme.read()).toBe('dark');
		expect(JSON.parse(stored.get('kioku:theme') ?? '')).toEqual({
			$schema: 'theme@1',
			value: 'dark'
		});
	});

	it('should keep a scoped record under its own key', () => {
		const recent = deviceRecord({
			name: 'recent',
			version: 1,
			is: isListOf(isString),
			fallback: []
		});
		recent.at('/notes').write(['a.md']);

		expect(recent.at('/notes').read()).toEqual(['a.md']);
		expect(recent.at('/other').read()).toEqual([]);
		expect(recent.read()).toEqual([]);
		expect(stored.has('kioku:recent:/notes')).toBe(true);
	});

	it('should read the fallback for nothing stored, a value that does not validate or text that is not JSON', () => {
		expect(theme.read()).toBe('system');

		stored.set('kioku:theme', JSON.stringify({ $schema: 'theme@1', value: 'sepia' }));
		expect(theme.read()).toBe('system');

		stored.set('kioku:theme', 'dark');
		expect(theme.read()).toBe('system');
	});

	it('should read the fallback for a newer version, an untagged value or another record tag', () => {
		stored.set('kioku:theme', JSON.stringify({ $schema: 'theme@2', value: 'dark' }));
		expect(theme.read()).toBe('system');

		stored.set('kioku:theme', JSON.stringify({ value: 'dark' }));
		expect(theme.read()).toBe('system');

		stored.set('kioku:theme', JSON.stringify({ $schema: 'tabs@1', value: 'dark' }));
		expect(theme.read()).toBe('system');
	});

	it('should migrate an older version step by step and validate the result', () => {
		const panel = deviceRecord({
			name: 'panel',
			version: 3,
			is: (value: unknown): value is { isOpen: boolean; width: number } =>
				isObject(value) &&
				typeof value['isOpen'] === 'boolean' &&
				typeof value['width'] === 'number',
			fallback: { isOpen: false, width: 320 },
			migrations: {
				// 1 kept only whether it was open
				1: (value) => ({ isOpen: value }),
				// 2 added the width
				2: (value) => ({ ...(value as object), width: 280 })
			}
		});

		stored.set('kioku:panel', JSON.stringify({ $schema: 'panel@1', value: true }));
		expect(panel.read()).toEqual({ isOpen: true, width: 280 });

		stored.set('kioku:panel', JSON.stringify({ $schema: 'panel@2', value: { isOpen: true } }));
		expect(panel.read()).toEqual({ isOpen: true, width: 280 });

		// A migration whose result doesn't validate falls back
		stored.set('kioku:panel', JSON.stringify({ $schema: 'panel@1', value: 'open' }));
		expect(panel.read()).toEqual({ isOpen: false, width: 320 });
	});

	it('should read the fallback for an older version without a migration', () => {
		const record = deviceRecord({ name: 'mode', version: 2, is: isString, fallback: 'page' });
		stored.set('kioku:mode', JSON.stringify({ $schema: 'mode@1', value: 'markdown' }));

		expect(record.read()).toBe('page');
	});

	it('should read the fallback and keep nothing when storage is blocked', () => {
		vi.stubGlobal('localStorage', {
			getItem: () => {
				throw new Error('blocked');
			},
			setItem: () => {
				throw new Error('blocked');
			}
		});

		expect(() => theme.write('dark')).not.toThrow();
		expect(theme.read()).toBe('system');
	});

	it('should forget a removed value', () => {
		theme.write('light');
		theme.remove();

		expect(theme.read()).toBe('system');
	});
});
