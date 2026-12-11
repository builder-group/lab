import { describe, expect, it, vi } from 'vitest';

const invoke = vi.fn(async () => ({ path: 'trip/photo.png', link: 'trip/photo.png' }));
vi.mock('@tauri-apps/api/core', () => ({
	convertFileSrc: (path: string) => path,
	invoke,
	isTauri: () => true
}));

describe('addFileBytes', () => {
	// Only the app sends a file this way, which the e2e suites in a browser never reach
	it('should send the headers add_file_bytes reads in Rust', async () => {
		const { addFileBytes } = await import('./index');
		await addFileBytes('/Work space', 'Trip.md', 'pho to.png', new Uint8Array([1]), 'markdown');

		const [command, , options] = invoke.mock.calls[0] as unknown as [
			string,
			Uint8Array,
			{ headers: Record<string, string> }
		];
		expect(command).toBe('add_file_bytes');
		expect(options.headers).toEqual({
			'Kioku-Root': '%2FWork%20space',
			'Kioku-Page': 'Trip.md',
			'Kioku-Name': 'pho%20to.png',
			'Kioku-LinkForm': 'markdown'
		});
	});
});
