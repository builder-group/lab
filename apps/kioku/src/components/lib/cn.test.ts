import { describe, expect, it } from 'vitest';
import { cn } from './cn';

describe('cn', () => {
	it('should keep a line height beside a size of its own, and let a size of the scale replace it', () => {
		expect(cn('text-[20px] leading-[1.2]', 'text-[17px]')).toBe('leading-[1.2] text-[17px]');
		expect(cn('text-[20px] leading-[1.2]', 'text-sm')).toBe('text-sm');
		expect(cn('text-sm', 'text-[20px]')).toBe('text-[20px]');
	});

	it('should tell a size from a color', () => {
		expect(cn('text-muted text-[20px]', 'text-faint')).toBe('text-[20px] text-faint');
	});
});
