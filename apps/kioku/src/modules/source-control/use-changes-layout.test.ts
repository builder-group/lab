import { describe, expect, it } from 'vitest';
import { SECTION_MIN, versionsHeight } from './use-changes-layout';

describe('versionsHeight function', () => {
	it('should fit a few versions and leave the rest to Changes', () => {
		expect(versionsHeight({ available: 800, versions: 100 }, null)).toBe(100);
	});

	it('should give many versions their share until the rail sets a height', () => {
		expect(versionsHeight({ available: 800, versions: 2000 }, null)).toBe(320);
	});

	it('should take what the rail set, taller than its rows too', () => {
		expect(versionsHeight({ available: 800, versions: 2000 }, 600)).toBe(600);
		expect(versionsHeight({ available: 800, versions: 100 }, 500)).toBe(500);
	});

	it('should keep both sections at their smallest in a short sidebar', () => {
		expect(versionsHeight({ available: 800, versions: 2000 }, 10)).toBe(SECTION_MIN);
		expect(versionsHeight({ available: 800, versions: 2000 }, 790)).toBe(800 - SECTION_MIN);
		expect(versionsHeight({ available: 80, versions: 2000 }, null)).toBe(SECTION_MIN);
	});
});
