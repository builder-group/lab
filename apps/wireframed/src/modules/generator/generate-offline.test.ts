import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateSystem } from './generate';
import type { SystemSpec } from './index';

const spec = { systemVoltage: 24, chemistry: 'lithium', brand: 'victron', acVoltage: 230, standard: 'iec' } as unknown as SystemSpec;

describe('generating a system with no connection', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('says what to do rather than showing the browser error', async () => {
		vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
		await expect(generateSystem(spec)).rejects.toThrow("They aren't saved on this device yet");
	});

	it('still reports a parts list that does not exist', async () => {
		vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));
		await expect(generateSystem(spec)).rejects.toThrow("There's no");
	});
});
