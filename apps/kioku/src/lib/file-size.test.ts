import { describe, expect, it } from 'vitest';
import { fileSize } from './file-size';

describe('fileSize', () => {
	it('should write sizes as Finder does, in decimal units', () => {
		expect(fileSize(0)).toBe('0 bytes');
		expect(fileSize(1)).toBe('1 byte');
		expect(fileSize(512)).toBe('512 bytes');
		expect(fileSize(18_400)).toBe('18 KB');
		expect(fileSize(4_200_000)).toBe('4.2 MB');
		expect(fileSize(5_000_000)).toBe('5 MB');
		expect(fileSize(73_000_000)).toBe('73 MB');
		expect(fileSize(999_700)).toBe('1 MB');
		expect(fileSize(1_300_000_000)).toBe('1.3 GB');
	});
});
